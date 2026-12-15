// repo-root.ts — single source of truth for resolving the quay repo/workspace root in the
// methodology layer (SPEC §2.4 B2: `findRepoRoot`(14)+`findWorkspaceRoot`(4) unified to one).
//
// Recognized root shapes, walking upward from `startDir` (checked at each level, in order):
//   - BUNDLE root   (quay's own repo or a task worktree): `package.json` + `plugin/` + `scripts/test.sh`
//   - CONSUMER root (a quay-init --loop target):          `package.json` + `.quay/config.yml`
//   - plain git root (any repo without quay's layout):    `.git` (directory OR worktree file)
// Fallbacks (in order): `git rev-parse --show-toplevel`, then `process.cwd()`.
//
// Why one function: `findRepoRoot`/`findWorkspaceRoot` were the same upward walk under two names
// with three coexisting strategies (`.git` walk / `.quay/config.yml` walk / bundle+consumer shape).
// Under a task worktree `plugin/` is a REAL directory (not a symlink), so
// `path.resolve(__dirname, "..", "..")` already reaches the worktree root — this is a
// maintainability problem (one concept, three strategies), not a correctness defect.
//
// Usage:
//   import { repoRoot } from "./repo-root.ts";
//   const root = repoRoot();                       // from this file's directory
//   const root = repoRoot(process.cwd());          // from an arbitrary start dir
//   import { mainCheckoutRoot } from "./repo-root.ts";
//   const main = mainCheckoutRoot();               // the MAIN checkout (order-independent)
//   const main = mainCheckoutRoot(someWorktree);   // from a linked/detached worktree

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Max upward steps before falling back (matches the deepest prior walker, prod-data-audit's 16). */
const MAX_DEPTH = 16;

/**
 * PROVIDER-root shape — the shape a caller that must anchor on the workspace carrying a provider map
 * (`.quay/config.yml`) recognizes. Two forms:
 *   - `.quay/config.yml` alone: that file IS the provider map; quay's Provider ABI reads it and
 *     nothing in it depends on npm metadata, so a config-only workspace is a real provider root
 *     even without `package.json` (the driver/selector fixtures build exactly that shape);
 *   - bundle: `package.json` + `plugin/` + `scripts/test.sh` (this repo / a task worktree).
 * ⛔ Not the plain-`.git` shape: any git subdirectory would then pass as a "root" that has no
 * provider — a resolution that succeeded and still cannot dispatch.
 *
 * This is deliberately NOT the default `repoRoot()` consumer shape (which additionally requires
 * `package.json`): `repoRoot()` answers "which repo root am I in" and must not mistake a stray
 * config file for one, while a provider-root caller must accept the config as the marker.
 */
function isProviderRootShape(dir: string): boolean {
  if (fs.existsSync(path.join(dir, ".quay", "config.yml"))) return true;
  return (
    fs.existsSync(path.join(dir, "package.json")) &&
    fs.existsSync(path.join(dir, "plugin")) &&
    fs.existsSync(path.join(dir, "scripts", "test.sh"))
  );
}

export interface RepoRootOptions {
  /** strict — accept ONLY the provider-root shapes (`isProviderRootShape`: `.quay/config.yml`, or
   *  bundle `package.json` + `plugin/` + `scripts/test.sh`) and return `""` when the upward walk
   *  finds none. It refuses all three non-workspace shortcuts: the plain-`.git` shape,
   *  `git rev-parse --show-toplevel`, and `process.cwd()`.
   *
   *  Why an explicit mode and not a separate function: the shape knowledge must live in ONE place
   *  (the same reason `resolveKernelSibling` exists for kernel siblings). Callers that need a
   *  fail-closed root — a selector's read/write root, say — cannot use the default fallbacks,
   *  because a "looks like a path" value there is indistinguishable from a successful resolution
   *  (hard rule 3b). `""` is the miss value, distinct from any resolved path. */
  strict?: boolean;
}

/**
 * Resolve the quay repo/workspace root by walking upward from `startDir` (default: this file's
 * directory). Returns the first ancestor that is a recognized root shape (bundle → consumer →
 * plain-git), else `git rev-parse --show-toplevel`, else `process.cwd()`.
 *
 * With `{ strict: true }` only the provider-root shapes count (see `isProviderRootShape`) and the
 * miss value is `""` — no `.git`, no git invocation, no `process.cwd()` fallback.
 */
export function repoRoot(
  startDir: string = path.dirname(fileURLToPath(import.meta.url)),
  opts: RepoRootOptions = {},
): string {
  let dir = path.resolve(startDir);
  for (let i = 0; i < MAX_DEPTH; i++) {
    if (opts.strict) {
      if (isProviderRootShape(dir)) return dir;
    } else {
      const hasPkg = fs.existsSync(path.join(dir, "package.json"));
      if (hasPkg && fs.existsSync(path.join(dir, "plugin")) && fs.existsSync(path.join(dir, "scripts", "test.sh"))) {
        return dir;
      }
      if (hasPkg && fs.existsSync(path.join(dir, ".quay", "config.yml"))) {
        return dir;
      }
      if (fs.existsSync(path.join(dir, ".git"))) {
        return dir;
      }
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (opts.strict) return "";
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      timeout: 5_000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    return process.cwd();
  }
}

/**
 * mainCheckoutRoot — the order-independent main-checkout derivation
 * (gap-refresh-worktree-quay-main-derive + gap-main-checkout-root-derivation-recurs-three-sites).
 * The main checkout is the PARENT of the repo's shared `.git` dir (`git rev-parse
 * --git-common-dir`), NOT the first `git worktree list --porcelain` entry — that list's order is
 * NOT guaranteed to place the main working tree first (a linked/detached worktree can be listed
 * before it). Returns the absolute main-checkout path, or "" when `startDir` is not a git repo /
 * unresolvable (callers apply their own fallback — fail-open, never abort).
 *
 * ⛔ MIRROR: `packages/quay/src/core/plugin-root.ts::mainCheckoutRoot` — SAME derivation (parent of
 * the shared `.git` dir), different guard: that one is CONDITIONAL (it answers "must I relocate, and
 * to where?" and returns null unless `startDir` is inside a linked worktree), and it also exposes
 * `isLinkedWorktreeRoot`. The two CANNOT share an implementation: this file is laid into CONSUMER
 * workspaces (`packages/quay/src/init/provider-maintenance.ts`) where no `packages/quay/src` tree
 * exists, so it must stay standalone (node builtins only). They carried the same concept under one
 * name with two algorithms once, and the Core half trusted `worktrees[0]` — semantic-dedup-scan
 * finding `main-checkout-root-two-algorithms`, verdict `divergent-implementation`, runId
 * `semantic-dedup-scan-1797348992009`. Change both; `plugin/test/repo-root.test.mjs` pins them to
 * agree on one set of fixtures.
 */
export function mainCheckoutRoot(startDir: string = path.dirname(fileURLToPath(import.meta.url))): string {
  const dir = path.resolve(startDir);
  let commonDir = "";
  try {
    // git >= 2.31: --path-format=absolute returns an absolute common-dir.
    commonDir = execFileSync("git", ["-C", dir, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
      encoding: "utf8",
      timeout: 5_000,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  } catch {
    commonDir = "";
  }
  if (!commonDir) {
    // Older git has no --path-format: --git-common-dir may return a path RELATIVE to `dir`.
    try {
      commonDir = execFileSync("git", ["-C", dir, "rev-parse", "--git-common-dir"], {
        encoding: "utf8",
        timeout: 5_000,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      return "";
    }
    if (commonDir && !path.isAbsolute(commonDir)) commonDir = path.resolve(dir, commonDir);
  }
  if (!commonDir) return "";
  const main = path.dirname(commonDir);
  try {
    return fs.realpathSync(main);
  } catch {
    return main;
  }
}
