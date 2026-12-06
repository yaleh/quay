// fs-path.ts — package-kernel implementation of the non-throwing realpath-or-resolve predicate.
//
// The same predicate also has a canonical implementation in `plugin/scripts/fs-path.ts` for raw
// plugin installs, where `packages/` is absent. These are separate shipping surfaces: the package
// kernel cannot import from the plugin tree, and plugin scripts cannot depend on the package tree.
// `plugin/test/fs-path.test.mjs` asserts exactly one implementation at each boundary and no other
// copies, so behavior changes must be kept in sync.

import fs from "node:fs";
import path from "node:path";

/** Resolve an existing path through symlinks; otherwise return its absolute path.resolve spelling. */
export function realpathOrResolve(p: string): string {
  try {
    return fs.realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}
