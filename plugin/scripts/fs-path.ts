// fs-path.ts — canonical plugin-script implementation of the exact "realpath, else path.resolve" predicate.
//
// WHY this leaf exists (tasks/gap-routine-semantic-dedup-scan-normalize-path-triple, and the eight
// earlier `semantic-dedup-scan` filings of the same body): the six-line body
//
//     try { return fs.realpathSync(p); } catch { return path.resolve(p); }
//
// was re-written under five different names in five kernel files. It now has exactly two canonical
// implementations: this one for raw plugin-script installs and `packages/quay/src/kernel/fs-path.ts`
// for the self-contained Core bundle. Those delivery surfaces cannot import across their boundary;
// `plugin/test/fs-path.test.mjs` checks that the copies stay identical in behavior and that no third
// copy appears.
//
// ⛔ THIS IS NOT `packages/quay/src/core/fs-path.ts#realpathOrSelf` (a DELIBERATELY different,
// strictly wider predicate: it resolves the longest EXISTING ancestor and re-appends the remaining
// segments, so a not-yet-created path still gets its symlinked ancestors resolved).
// `plugin/scripts/resolve-quay-cli.ts` is also a consumer-copyable reference implementation, so this
// helper stays inside the plugin tree for raw `.ts` plugin cache installs with no `packages/` tree.
// Callers whose comparison target is produced by `realpathOrSelf`/archguard (which use the wider
// form) must stay on that side — see the comment in `archguard-runner.ts`.
//
// ⛔ Never throws: an unresolvable path falls back to its `path.resolve` form, so "could not
// resolve" is never conflated with "resolved to a different place" (hard rule 3b).

import fs from "node:fs";
import path from "node:path";

/** `fs.realpathSync(p)`, falling back to `path.resolve(p)` when `p` cannot be resolved.
 *
 *  The fallback is the ABSOLUTE spelling of the given path, not a best-effort ancestor walk — this
 *  is the predicate the kernel tools have always used; the wider `realpathOrSelf` lives in Core. */
export function realpathOrResolve(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}
