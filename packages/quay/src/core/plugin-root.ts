// plugin-root.ts — the SINGLE resolver for locating the quay `plugin/` tree from a non-skill
// entry point (CLI / cron / OS anchor / precommit hook — anything that is NOT loaded through
// Claude Code's skill mechanism, so ${CLAUDE_PLUGIN_ROOT} text expansion never applies).
// (tasks/gap-plugin-root-resolution-non-skill-entrypoints — SPEC §6b's three constraints.)
//
// WHY this module exists: `cli/driver.ts` used to resolve its kernel as
// `path.join(<workspace root>, "plugin/scripts/driver-runtime.ts")`. That only works while
// quay-init copies 117–131 scripts into the consumer workspace. SPEC AC168 removes that copy
// (install = write config only), so the workspace root will have no `plugin/` — and every
// downstream `quay driver start` would die with "kernel not found".
//
// The three constraints (SPEC §6b, one is disqualifying if any fails):
//   ① from a worktree, NEVER hit that worktree's `plugin/` copy — AC139-4's original
//      constraint, backed by one real carrier-death (2026-08-23 resident supervisor hanging
//      on a short-lived worktree). Resolved by mainCheckoutRoot() + early relocation below.
//   ② MUST NOT require the target project to have a local `plugin/` copy — otherwise the
//      install copy was never really abolished. Resolved by walking up from THIS module's
//      own install location (import.meta.url), never from process.cwd() / the workspace root.
//   ③ MUST resolve under BOTH install paths — npm-global (packages/quay/package.json `files`
//      ships `plugin`, so it lands at <pkg>/plugin/) and plugin marketplace (the plugin root
//      IS the dir that directly contains `scripts/`). Resolved by probing both rel shapes
//      `plugin/scripts/…` and `scripts/…` at each walk-up level.
//
// ⛔ This module ships under packages/quay (Core), so it MUST stay dependency-free on the
// plugin layer (engine.ts rule) — it only probes the filesystem and `git rev-parse`.
//
// ⚠️ LOCATION SENSITIVITY (tasks/gap-src-root-gate-cycle-break): the implementation lives in
// `core/`, ONE level deeper than the forwarding `src/plugin-root.ts`. That is deliberate and safe
// because nothing here counts `..` levels: `moduleDir()` only anchors the START of an UNBOUNDED
// walk-up (`resolvePluginRootFrom`), and `mainCheckoutRoot()` asks `git rev-parse
// --git-common-dir` / `--git-dir`, which is indifferent to depth. ⛔ Do not introduce a fixed
// parent-count — that would silently re-anchor the resolver relative to this file's new depth.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

// ⛔ This module's own directory is resolved LAZILY, never at module top level — an evaluation
// TIMING fix, not a value fix (tasks/gap-sea-artifact-plugin-root-toplevel-eval, AC-267).
//
// WHY the timing matters: `packages/quay/scripts/build-sea.sh` bundles ESM → CJS (Node SEA has no
// ESM main module), and esbuild compiles `import.meta` there into a plain `{}` ⇒ at module top
// level `import.meta.url` is `undefined`, so `fileURLToPath(undefined)` throws the moment the
// module is imported. In the SEA binary 0.5.0/0.6.2/0.6.3 that killed EVERY command pulling this
// module in (goal-store → gate/config/loader chain; `quay serve` outright), while `quay --help`
// stayed green precisely because it never loads that chain — the shipped binary's core verb was
// unusable (AC-267 origin).
//
// ⛔ The judge (goals/AC-267-goal.md) is POSITION-based, not runtime-based: a
// `typeof __dirname === "string" ? __dirname : path.dirname(fileURLToPath(import.meta.url))`
// one-liner at indent 0 still counts as a module-top-level evaluation, even though the ternary
// short-circuits to `__dirname` at runtime under CJS. That is the shape gate/registry.ts:15 uses
// and it does NOT satisfy AC-267. The evaluation must live inside a function body — see moduleDir().
declare const __dirname;

/**
 * This module's own directory — the anchor for the walk-up (never process.cwd()).
 *
 * Nothing here runs at import time (moduleDir() is called only from resolvePluginRoot()). The
 * order covers both shipped forms: `__dirname` first (the SEA/CJS bundle, and any CJS load),
 * then the ESM dev form's own URL (`node --experimental-strip-types`, where `__dirname` does not
 * exist — `typeof` on an undeclared name is safe and yields "undefined", it does not throw).
 */
function moduleDir(): string {
  if (typeof __dirname === "string") return __dirname;
  return path.dirname(fileURLToPath(import.meta.url));
}

/** The kernel script that anchors "this dir is the plugin root" (the load-bearing non-skill
 *  consumer is cli/driver.ts). A candidate root must contain `scripts/` with the kernel in EITHER
 *  raw form (`driver-runtime.ts`, the dev tree) or bundled form (`dist/driver-runtime.js` — the
 *  shipped artifact DELETES raw .ts, so an installed package only has the bundle;
 *  gap-plugin-dist-entry-derivation-blind-to-core-and-table-refs). */
const KERNEL_RELS = [
  path.join("scripts", "driver-runtime.ts"),
  path.join("scripts", "dist", "driver-runtime.js"),
];

/** True when `root` directly contains `scripts/` with the kernel in either raw or bundled form. */
function kernelAnchorExists(root: string): boolean {
  return KERNEL_RELS.some((rel) => fs.existsSync(path.join(root, rel)));
}

/**
 * One `git -C dir rev-parse <flag>` reading of a repo path, ABSOLUTE (older git has no
 * `--path-format=absolute` and answers e.g. `.git` relative to the CWD) and resolved against `dir`
 * either way. `""` when git cannot answer at all — git absent, or `dir` not inside a repo. Callers
 * fold that `""` into their own miss value; it is never a path.
 */
function gitRepoPath(dir: string, flag: "--git-dir" | "--git-common-dir" | "--show-toplevel"): string {
  const read = (extra: string[]): string => {
    try {
      return execFileSync("git", ["-C", dir, ...extra, "rev-parse", flag], {
        encoding: "utf8",
        timeout: 5_000,
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
    } catch {
      return "";
    }
  };
  let out = read(["--path-format=absolute"]);
  if (!out) out = read([]); // git < 2.31: no --path-format (its output may then be CWD-relative)
  if (!out) return "";
  return path.isAbsolute(out) ? path.resolve(out) : path.resolve(dir, out);
}

/** Two repo paths are the same dir, tolerating symlinks on either side (`a` is realpath'd by the
 *  caller when it can be; this never throws). */
function sameRepoPath(a: string, b: string): boolean {
  if (a === b) return true;
  return (realpathOrNull(a) ?? a) === (realpathOrNull(b) ?? b);
}

/**
 * If `dir` is inside a NON-main linked git worktree (the literal `git worktree add` kind), return
 * the MAIN checkout's root; otherwise null. Constraint ①: a resolver that walks up from a
 * worktree-loaded module would land on the worktree's `plugin/` copy — this is the single point that
 * redirects to the main checkout instead.
 *
 * The derivation is ORDER-INDEPENDENT: the main checkout is the PARENT of the repo's shared `.git`
 * dir (`git rev-parse --git-common-dir`), and "am I in a linked worktree?" is `--git-dir` differing
 * from `--git-common-dir` (a linked worktree keeps its own administrative dir under
 * `<common>/worktrees/<name>`; the main working tree and a bare repo point both flags at the same
 * dir ⇒ null).
 *
 * ⛔ NEVER from `git worktree list --porcelain`'s first entry. This function used to take
 * `worktrees[0]` under the comment "git always lists the main worktree first" — an assumption the
 * sibling derivation documents as FALSE (the list's order is not guaranteed; a linked or detached
 * worktree can be listed before the main one), so ONE concept carried TWO algorithms under one name
 * (semantic-dedup-scan finding `main-checkout-root-two-algorithms`, verdict
 * `divergent-implementation`, runId `semantic-dedup-scan-1797348992009`).
 *
 * ⛔ MIRROR: `plugin/scripts/repo-root.ts::mainCheckoutRoot` — SAME derivation, different guard: that
 * one is UNCONDITIONAL (it answers "where is main?" and returns it from the main checkout too, `""`
 * on failure); this one answers "must I relocate, and to where?". They cannot share an
 * implementation: that file is laid into CONSUMER workspaces
 * (`packages/quay/src/init/provider-maintenance.ts`), where no `packages/quay/src` tree exists, so it
 * must stay standalone. Change both; `plugin/test/repo-root.test.mjs` pins the two to agree on one
 * set of fixtures.
 */
export function mainCheckoutRoot(dir: string): string | null {
  const commonDir = gitRepoPath(dir, "--git-common-dir");
  if (!commonDir) return null; // not a git repo → no linked-worktree relocation applies
  const ownGitDir = gitRepoPath(dir, "--git-dir");
  if (!ownGitDir) return null;
  if (sameRepoPath(ownGitDir, commonDir)) return null; // main working tree (or bare repo) ⇒ no relocation
  const main = path.dirname(commonDir);
  return realpathOrNull(main) ?? main;
}

/**
 * True when `dir` IS the top-level of a LINKED (non-main) git worktree — the order-independent form
 * of the former "is `dir` one of the `git worktree list` entries after the first?" membership test
 * (the same first-entry assumption `mainCheckoutRoot` carried; `driver-control.ts::isWorktreeRoot`
 * is the consumer). A subdirectory of a linked worktree is NOT a worktree root here.
 */
export function isLinkedWorktreeRoot(dir: string): boolean {
  const target = realpathOrNull(path.resolve(dir)) ?? path.resolve(dir);
  const commonDir = gitRepoPath(dir, "--git-common-dir");
  if (!commonDir) return false;
  const ownGitDir = gitRepoPath(dir, "--git-dir");
  if (!ownGitDir || sameRepoPath(ownGitDir, commonDir)) return false;
  const top = gitRepoPath(dir, "--show-toplevel");
  if (!top) return false; // bare repo / no working tree
  return sameRepoPath(top, target);
}

/**
 * This module's OWN install location's plugin root — the walk-up relocation of constraints ①②③,
 * ⛔ never `process.env.QUAY_PLUGIN_ROOT` and ⛔ never `<workspace>/.quay/plugin`.
 *
 * ⛔ `.quay/plugin` (the project link quay-init maintains) is NEVER an input here: it is a GUIDANCE
 * pointer that may lag, and consulting it would make the pointer its own resolver's input — a cycle
 * in which a stale link silently pins the version it was supposed to merely report
 * (gap-project-quay-pointer-is-init-plugin-root-and-version-records-derive-from-it (C)).
 */
function selfPluginRoot(): string | null {
  const dir = moduleDir();
  const main = mainCheckoutRoot(dir);
  if (main) {
    const cand = path.join(main, "plugin");
    return kernelAnchorExists(cand) ? cand : null;
  }
  return resolvePluginRootFrom(dir);
}

function realpathOrNull(p: string | null): string | null {
  if (!p) return null;
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

/** The plugin-root reading with its WARNINGS. `root` is what `resolvePluginRoot()` returns; the
 *  warnings explain when an explicit env pointer overrode the module's own location. */
export interface PluginRootReading {
  root: string | null;
  warnings: string[];
}

/**
 * Resolve the plugin ROOT — the directory that directly contains `scripts/driver-runtime.ts` — and
 * report any conflict between an explicit `QUAY_PLUGIN_ROOT` and this module's own location.
 *
 * Resolution order:
 *   1. `QUAY_PLUGIN_ROOT` env — explicit pointer (hermetic tests / operator override).
 *   2. If this module was loaded from a linked worktree → the MAIN checkout's `plugin/`
 *      (constraint ①). Fail-closed (null) rather than ever falling back to the worktree copy.
 *   3. Walk up from this module's own location (constraints ②③): probe `plugin/scripts/…`
 *      then `scripts/…` at each level.
 *
 * ⚠️ An env pointer that DIFFERS from the module's own location RAISES A WARNING, never an error: it
 * is a legitimate operator override, but if it is baked into a service unit it freezes the version
 * exactly as a stale PATH entry does (硬规则 4 推论二: a literal that means "whatever the host has"
 * silently becomes a real pin on another host).
 */
export function resolvePluginRootReading(): PluginRootReading {
  const env = process.env.QUAY_PLUGIN_ROOT;
  if (env) {
    const warnings: string[] = [];
    const self = selfPluginRoot();
    const selfReal = realpathOrNull(self);
    const envReal = realpathOrNull(env);
    if (selfReal !== null && envReal !== null && selfReal !== envReal) {
      warnings.push(
        `QUAY_PLUGIN_ROOT (${env}) differs from this module's own plugin root (${self}) — ` +
          `a pinned env pointer freezes the plugin version like a frozen PATH entry`,
      );
    }
    return { root: env, warnings };
  }
  return { root: selfPluginRoot(), warnings: [] };
}

/** The plugin root alone (the historical signature). Callers that also want the env-conflict warning
 *  use `resolvePluginRootReading()`. */
export function resolvePluginRoot(): string | null {
  return resolvePluginRootReading().root;
}

/**
 * Walk-up probe from a start dir (test seam for the installed-artifact layout, where MODULE_DIR is
 * not the source repo). Two install layouts per level: npm-global (`<dir>/plugin` IS the root) and
 * marketplace / vendored (`<dir>` itself is the root) — the kernel anchor matches raw source AND the
 * bundled dist form (installed packages delete raw .ts).
 *
 * ⛔ NEAREST-ANCHOR IS NOT ENOUGH — a SOURCE CHECKOUT candidate WINS over a nearer derived tree.
 *
 * Why (gap-dashboard-driver-status-card-ci-red; measured on a fresh CI-like clone, 5/5 runs):
 * `packages/quay/scripts/package.sh` stages `plugin/` → `packages/quay/plugin/` (`rm -rf` + `mkdir`
 * + `cp -R`) and only afterwards builds `scripts/dist/*.js` and deletes the raw `.ts`. So for the
 * whole staging window the tree `packages/quay/plugin/` carries `scripts/driver-runtime.ts` AND no
 * `scripts/dist/driver-runtime.js`. A walk-up from `packages/quay/src` anchors on it at level 1 —
 * ABOVE the real source `<repo>/plugin` at level 3 — and the staged raw `.ts` cannot be imported
 * (`ERR_MODULE_NOT_FOUND` on the sibling `.mjs` / the `../../packages/quay/src/*.ts` re-exports the
 * staged layout does not carry). `resolvePluginScriptExec` then hands that dead path to every
 * caller, `observation.ts::loadDriverRuntime` catches the throw and reports "no kernel" — so the
 * dashboard silently reads 未接入 while the real kernel sits three levels up, intact.
 *
 * The discriminator is already in this module: `isPluginSourceCheckout(root)` — a derived snapshot
 * is by construction NOT a source checkout (`<root>/../packages/quay/src` does not exist for
 * `packages/quay/plugin`). So: collect anchored candidates up the walk, return the first one that
 * IS a source checkout; when none is (shipped installs: npm-global, marketplace, vendored — no
 * source tree anywhere above), fall back to the NEAREST anchored candidate, i.e. exactly the
 * behaviour before this change.
 */
export function resolvePluginRootFrom(startDir: string): string | null {
  let dir = startDir;
  let nearest: string | null = null;
  for (let i = 0; i < 8; i++) {
    for (const cand of [path.join(dir, "plugin"), dir]) {
      if (!kernelAnchorExists(cand)) continue;
      if (nearest === null) nearest = cand;
      if (isPluginSourceCheckout(cand)) return cand;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return nearest;
}

/**
 * Resolve an absolute path to a script under the plugin root (rel is e.g. `scripts/foo.sh`),
 * or null when the plugin root can't be resolved or the script is absent.
 */
export function resolvePluginScript(rel: string): string | null {
  const root = resolvePluginRoot();
  return root ? resolvePluginScriptUnder(root, rel) : null;
}

/** `resolvePluginScript` against an ALREADY-RESOLVED root — so a caller that needs the root twice
 *  (resolvePluginScriptExec: once for the raw path, once for the source-checkout predicate) pays the
 *  `resolvePluginRoot()` walk exactly once (it can spawn `git rev-parse`). */
function resolvePluginScriptUnder(root: string, rel: string): string | null {
  const abs = path.resolve(root, rel);
  return fs.existsSync(abs) ? abs : null;
}

/**
 * Resolve a file under the `orchestration/` METHODOLOGY tree — the SIBLING of `plugin/` in this
 * repo's layout, deliberately NOT inside it.
 *
 * WHY a sibling resolver instead of `resolvePluginScript`: `orchestration/` is not under the plugin
 * root by construction, so no plugin-root-relative rel can reach it — and the form this replaced
 * (a `../../../orchestration/…` literal resolved against `import.meta.url`) read the WORKTREE's copy
 * of a methodology file (SPEC §6b constraint ①, the failure class that killed a resident supervisor
 * on 2026-08-23) and resolved to a non-existent path in every shipped install (constraint ②).
 *
 * It COMPOSES `resolvePluginRoot()` rather than re-deriving any of the three constraints: the anchor
 * is `plugin/`, so a worktree-loaded module lands on the MAIN checkout's methodology tree, and no
 * local `plugin/` copy is required of the target project.
 *
 * Returns null when the plugin root can't be resolved OR the file is absent — and that null is the
 * EXPECTED value, not an error: a shipped install (npm-pack / marketplace / SEA) carries no
 * `orchestration/` tree at all (it is methodology, not deliverable). Every caller must therefore
 * render its own explicit 「未接入」 reading (硬规则 3b: never shape "absent" like "read").
 */
export function resolveOrchestrationFile(rel: string): string | null {
  const pluginRoot = resolvePluginRoot();
  if (!pluginRoot) return null;
  // pluginRoot is the dir that directly contains `scripts/` — `<repo>/plugin` in this layout — so the
  // methodology tree is its sibling. Any other install layout simply has no such sibling → null.
  const abs = path.resolve(path.dirname(pluginRoot), "orchestration", rel);
  return fs.existsSync(abs) ? abs : null;
}

/**
 * True when `root` (a plugin root — the dir that directly contains `scripts/`) is the quay SOURCE
 * checkout's plugin tree: Core's own source (`packages/quay/src`) sits directly beside it.
 *
 * Only there is the raw `.ts` the form of record — it is what the resident driver's source-respawn
 * watches (`driver-runtime.ts::sourceFilesMaxMtimeMs`) and what edits to `plugin/scripts/*.ts` are
 * meant to reach without a rebuild. Every SHIPPED layout prefers the self-contained `dist/*.js`
 * bundle instead, because a raw `.ts` there cannot load its bare npm imports:
 *   - npm-pack / npm-global (`<pkg>/plugin` + flat `<pkg>/src`) — raw `.ts` deleted outright;
 *   - the plugin MARKETPLACE cache from a `directory` source (`~/.claude/plugins/cache/…`, the install
 *     quay-init's own printed steps produce) — the plugin tree is COPIED verbatim, so raw `.ts` and
 *     `dist/*.js` coexist there and no `node_modules` is installed beside either;
 *   - a third-party vendored copy, and `package.sh`'s staged `packages/quay/plugin/` snapshot.
 *     (The `github`/dist-plugin marketplace channel strips raw `.ts` at publish — commit 018253163 —
 *     so it never reaches this branch; the two channels differ, and only this resolver covers both.)
 *
 * Measured 2026-09-14 (gap-dist-plugin-missing-node-modules-task-schema-yaml) on the real
 * `~/.claude/plugins/cache/quay/quay/0.6.2` install: no `node_modules` anywhere up the tree, and
 * the raw kernel's 23-file import closure needs `yaml` (via `task-schema.ts` / `profile-policy.ts`),
 * `@modelcontextprotocol/sdk/*` and `zod` (via `driver-shared.ts`) ⇒ `quay driver start` died with
 * `ERR_MODULE_NOT_FOUND: Cannot find package 'yaml' imported from <cache>/scripts/task-schema.ts`
 * for EVERY driver kind, while `<cache>/scripts/dist/driver-runtime.js` ran the same verb fine.
 * Choosing raw there buys nothing (a shipped tree is static — there is no source to pick up) and
 * costs a startup crash, so the discriminator is the source checkout, not "which form exists".
 *
 * ⛔ Mirror: `plugin/scripts/driver-runtime.ts::isKernelSourceCheckout` (same predicate, resolved
 * from the kernel's own install location — the kernel cannot import this module). Change both.
 */
export function isPluginSourceCheckout(root: string | null = resolvePluginRoot()): boolean {
  if (!root) return false;
  return fs.existsSync(path.join(path.dirname(root), "packages", "quay", "src"));
}

/**
 * Resolve a plugin script to its RUNNABLE form: the raw source (run with
 * `--experimental-strip-types`) or the shipped dist bundle (a plain ESM `.js`, run without the
 * flag). `gap-shipped-ts-files-are-not-bundled`: the npm-pack artifact carries consumer-referenced
 * plugin `.ts` ONLY as bundled `dist/*.js` (no raw `.ts`), so a `.ts` rel must fall back to the
 * dist bundle — the same dev/dist fallback the pre-migration callsites hand-rolled
 * (`mcp-server.ts`'s `resolvePluginExecutable`, `observation.ts`'s `readBoardLanding`,
 * `serve-send.ts`'s `resolveTranscriptChecker`). Returns null when neither form resolves; the
 * caller decides whether to fail closed. `.sh` rels never fall back (shell scripts ship raw).
 *
 * ⛔ raw WINS only inside the source checkout (`isPluginSourceCheckout`); in a shipped install a
 * `.ts` that has a dist bundle resolves to the BUNDLE even though the raw file is present — the
 * marketplace cache ships both, and the raw form's npm imports are not installed there.
 */
export function resolvePluginScriptExec(rel: string): { path: string; stripTypes: boolean } | null {
  const root = resolvePluginRoot();
  if (!root) return null;
  const isTs = rel.endsWith(".ts");
  const raw = resolvePluginScriptUnder(root, rel);
  if (raw && (!isTs || isPluginSourceCheckout(root))) return { path: raw, stripTypes: isTs };
  if (isTs) {
    // rel is plugin-root-relative (`scripts/…` or `gate-scripts/…`), so the bundled form is
    // `scripts/dist/….js` (NOT `plugin/scripts/dist/…` — that prefix was stripped by the caller).
    const bundledRel = rel.replace(/\.ts$/, ".js").replace(/^(scripts|gate-scripts)\//, "$1/dist/");
    const bundled = resolvePluginScriptUnder(root, bundledRel);
    if (bundled) return { path: bundled, stripTypes: false };
  }
  // No bundle to prefer (e.g. a dev-only tool that the build never bundles): the raw form is all
  // there is — keep today's behaviour rather than turning a resolvable script into null.
  return raw ? { path: raw, stripTypes: isTs } : null;
}

/**
 * The RUNNABLE argv prefix for an already-resolved plugin script:
 * `node [--no-warnings] [--experimental-strip-types] <path>` — the flag present iff the resolved
 * form is raw `.ts`. `--no-warnings` is unconditional on purpose: the only thing it can suppress
 * here is Node's own `ExperimentalWarning: Type Stripping`, which is a property of HOW the child is
 * launched, not a signal any caller reads.
 *
 * ⛔ One definition, not N: `resolveWarmupRunnerArgv` / `resolveProjectsRunnerArgv` /
 * `resolveReportModelHostArgv` each spelled this array out byte-identically (routine finding
 * `plugin-runner-argv-triplet`, `semantic-dedup-scan` run `semantic-dedup-scan-1798803948836`),
 * which meant a change to the launch form — a new flag, a dropped `--no-warnings` — had to be made
 * in three places across two modules or it would silently diverge.
 *
 * It lives HERE, next to `resolvePluginScriptExec`, because `resolved.stripTypes` is the resolver's
 * own output: this function is the other half of that contract, and every caller that resolves a
 * plugin script in order to RUN it needs both halves together (see `resolvePluginScriptRunArgv`).
 */
export function pluginScriptArgv(resolved: { path: string; stripTypes: boolean }): string[] {
  return [process.execPath, "--no-warnings", ...(resolved.stripTypes ? ["--experimental-strip-types"] : []), resolved.path];
}

/**
 * Resolve a plugin script to BOTH its runnable form and the argv that runs it — the
 * `{ argv, path, reason }` triple that three modules used to build by hand.
 *
 * Failure is a NAMED reading, never a silent absence (硬规则 3b): `argv`/`path` are `null` AND
 * `reason` says which script could not be found, so a caller surfacing "the model path is
 * unavailable" quotes the actual script name instead of an empty string.
 */
export function resolvePluginScriptRunArgv(
  rel: string,
): { argv: string[] | null; path: string | null; reason: string | null } {
  const resolved = resolvePluginScriptExec(rel);
  if (!resolved) {
    return { argv: null, path: null, reason: `the plugin's ${rel} was not found (QUAY_PLUGIN_ROOT / plugin checkout missing)` };
  }
  return { argv: pluginScriptArgv(resolved), path: resolved.path, reason: null };
}
