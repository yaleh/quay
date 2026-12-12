// build-entry-guard.mjs — "was this module RUN, or IMPORTED?" — answered correctly under a
// SYMLINKED path.
//
// ⛔ THE IDIOM THIS REPLACES. The build entries used
//
//     const invokedAsScript = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
//
// which is FALSE whenever ANY component of the invoked path is a symlink: Node's ESM loader realpaths
// the module (`import.meta.url` becomes the physical path) while `process.argv[1]` keeps the spelling
// the caller typed. Measured 2026-12-11 on this host (`/home/yale` → `/data/home/yale`):
//
//   $ node /home/yale/work/quay-worktrees/<wt>/packages/quay/scripts/build-dist.mjs
//   (no output) EXIT=0                       ← main block silently skipped, NOTHING built
//   $ node /data/home/yale/work/quay-worktrees/<wt>/packages/quay/scripts/build-dist.mjs
//   ⚡ Done in 3416ms … dist/quay.js          ← builds
//
// The silent half is what makes it dangerous: `exit 0 with no artifacts` is indistinguishable from a
// build at the call site, and it surfaces three steps later as an unrelated-looking
// `sync-vendor.sh: --sync-dist requires a built Core bundle … (exit 2)`. In the two-layer loop it
// killed every `ensurePrebuiltDist` in a `/home`-spelled fan-in worktree — the task-side prebuild AND
// verify-run/fan-in's baseline A/B tree — so an already-red develop test could never be read as
// baseline-red.
//
// ⛔ SAME DEFECT CLASS as tasks/gap-quay-entry-guard-symlink-broken (hard rule 5b): that fix covered
// `packages/quay/bin/quay.ts`'s entry guard only, and the sibling instances in the build entries were
// never re-tested under the symlink topology. This module is the ONE predicate those entries share,
// so the next build entry does not re-derive it.
//
// ⛔ IDENTITY IS BY REAL PATH, with the repo's established basename fallback when realpath fails:
// `plugin/scripts/gate-script-base.ts`'s `isDirectEntry` judges direct invocation by BASENAME for the
// same reason (URL equality is not a usable identity under symlinks). The fallback only runs when one
// side cannot be realpath'd (e.g. the file vanished mid-run) — never as the primary answer.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** Strip a script extension for the basename comparison. */
const bareName = (p) => path.basename(p).replace(/\.(?:js|ts|mjs|cjs)$/, "");

/**
 * True iff this module was the process's ENTRY POINT.
 *
 * @param {string|undefined} argv1 — the caller's `process.argv[1]` (its own spelling, symlinks intact)
 * @param {string} moduleUrl — the CALLER's `import.meta.url` (⛔ not this module's — pass it explicitly)
 */
export function isInvokedAsScript(argv1, moduleUrl) {
  if (!argv1 || typeof argv1 !== "string") return false;
  const self = fileURLToPath(moduleUrl);
  try {
    if (fs.realpathSync(argv1) === fs.realpathSync(self)) return true;
  } catch {
    // one side is unreadable (deleted mid-run / virtual path) — fall through to the name-based arm
  }
  // ⛔ The symlink arm: the loader realpaths `import.meta.url`, argv[1] does not, so the two strings
  // differ even when they name the same file. Basename identity answers the question that matters
  // here ("is the entry THIS file?") without depending on how the path was spelled.
  return bareName(argv1) === bareName(self);
}
