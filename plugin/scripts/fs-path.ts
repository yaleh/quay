// fs-path.ts — canonical plugin-script implementation of the exact "realpath, else path.resolve"
// predicate, and of the regular-file predicate (`isRegularFile`).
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
//
// Second predicate, same reason (finding `isfile-vs-fileexists`, runId
// semantic-dedup-scan-1797437202012): `try { return fs.statSync(p).isFile(); } catch { return false; }`
// was carried byte-identically by `archguard-runner.ts` (`isFile`) and `capability-catalog.ts`
// (`fileExists`). One implementation here, imported by both; `plugin/test/fs-path.test.mjs` pins that
// position so a third private copy cannot appear.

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

/** `fs.statSync(p).isFile()` — the REGULAR-FILE test, `false` when `p` is absent, unreadable, a
 *  directory, a device, or a symlink whose target is not a regular file.
 *
 *  The name states the predicate on purpose (tasks/gap-routine-semantic-dedup-scan-isfile-vs-fileexists,
 *  finding `isfile-vs-fileexists`): `fileExists` / `existsSync` name an EXISTENCE test, which this is
 *  not — `existsSync` answers true for a directory too. Callers that genuinely ask "does this path
 *  exist?" must say `fs.existsSync`; callers that ask "is this a regular file?" share THIS one.
 *
 *  ⛔ Never throws: an unreadable stat is reported as `false`, matching the private copies it replaces
 *  (archguard-runner `isFile`, capability-catalog `fileExists`). */
export function isRegularFile(p: string): boolean {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}
