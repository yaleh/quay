// select-tests-for-touches.ts — gap-test-selection-not-scoped-to-touches: mechanical per-task test
// selection. `scripts/test.sh` runs the full suite (~600s measured 2026-08-02) or an explicitly named
// file; nothing in between. Under the ≤1-hour-per-task target the executor was selecting tests BY HAND
// (undocumented judgment: nothing records which tests were chosen, nothing verifies the choice covered
// the changed surface, and a wrong choice produces a green signal over an untested change). This module
// makes the selection mechanical and checkable: given a task id, emit the test files whose subject
// intersects that task's `## Touches`.
//
// Byte-identical mirror: experiments/quay-perpetual-stream/scripts/select-tests-for-touches.ts
// (symlink → ../../../plugin/scripts/select-tests-for-touches.ts).
//
// Resolution, most-specific first — each rule is deterministic and independently checkable:
//   1. Direct          — a Touches entry that is itself a `*.test.mjs` path → that file
//   2. Basename pair   — `<dir>/foo.ts` → any `*/test/foo.test.mjs` (the repo's dominant convention)
//   3. Mirror fold     — `experiments/quay-perpetual-stream/scripts/X.ts` and `plugin/scripts/X.ts`
//                        resolve to the SAME test set (mirrors are byte-identical by construction)
//   4. Declared extra  — an optional `## Test-Files` section in the task body, for coupling a basename
//                        convention cannot see
//   5. Cross-cut marker — gap-scoped-selection-blind-to-packaging-state-diff: cross-cut checkers
//                        (packaging-state / check-adr / lint) enter the scoped selection when a touch
//                        triggers them, REGARDLESS of basename pairing. A `packages/*/src` change can
//                        break the packaged artifact (npm-pack-e2e/build-dist/plugin-packaging) or ADR
//                        conformance (check-adr) while every src unit test stays green — basename
//                        pairing never selects those cross-cut tests, so a src-touching task used to
//                        go scoped-green and break packaged (archguard TASK-62/64/65/66, same pattern
//                        in three projects). The registry (CROSSCUT_CHECKS) is the single cross-cut
//                        surface — the same principle as "机制在一处做好、下游配置复用".
//   6. Scan scope      — gap-scoped-gate-misses-directory-scan-ratchets: a touch that ADDS a file to
//                        a directory some ratchet test enumerates with `readdirSync` (family-wide
//                        inventory ratchets: capability-catalog / gate-script-base-adoption / …)
//                        selects that ratchet REGARDLESS of basename pairing. The declaration side
//                        is `plugin/scripts/scan-scope-declarations.json`; the completeness side is
//                        `--scan-scope-audit` (every test that directly readdirSyncs a repo
//                        directory must be declared or listed in the frozen exemption table).
//   7. Unresolved      — a Touches entry matching no test is REPORTED, never silently dropped
//
// DESIGN NOTES (adversarial-review findings, kept intentional):
//   * Mirror fold (rule 3) is SUBSUMED by basename pairing — both mirror paths share a basename, so
//     `*/test/X.test.mjs` already folds them to the same set. It is kept as an explicit, tested rule
//     because the spec names it (AC4); it is not a behavior fork.
//   * Test files under `experiments/*/test/` ARE selectable by design — rule 2 is the literal
//     `*/test/foo.test.mjs`, which the spec defines, and those tests run fine in the real checkout
//     where dependencies are installed. The `scripts/test.sh` default glob not covering them is a
//     pre-existing suite-glob matter, out of this selector's scope.
//
// Parsing reuses `extractSection` from task-schema.ts (ADR-004 single-source — no second copy of the
// section-parsing regex). No new task-format surface.
//
// FAIL-LOUD on thin coverage: if a task's Touches resolve tests for fewer than half of the entries,
// the CLI exits non-zero with `test-selection-thin` unless `--allow-thin` is passed. Silent
// under-selection is the one failure mode that produces a false green, so it must be the loud one.
//
// Integration: `scripts/test.sh --for-task <id>` delegates to this selector and runs the resulting
// set (see the `--for-task` branch in scripts/test.sh). The full-suite default and the explicit-file
// form are both unchanged — additive.
//
// Run:
//   node --experimental-strip-types select-tests-for-touches.ts --task <id> [--root <dir>] [--json] [--paths-only] [--allow-thin]

import fs from "node:fs";
import { repoRoot } from "./repo-root.ts";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { extractSection } from "./task-schema.ts";
// getArgValue now lives in gate-script-base.ts as `flagValue` (it was one of the byte-identical
// copies of the indexOf+next-arg idiom in plugin/scripts; .quay/routine-findings.jsonl finding
// `arg-parsing-helper-family`, routine `semantic-dedup-scan`).
import { isDirectEntry, normalizeRel, flagValue } from "./gate-script-base.ts";
// SINGLE-SOURCE (gap-task-body-has-n-parsers-and-no-authority): the ONE Touches bullet parser.
import { parseTouchEntries } from "./touches-parser.ts";
// Comment masking for the scan-scope detector AND for positional (non-comment, non-string) call
// detection. `codeOnlyText` keeps string literals (needed to resolve a directory argument);
// `buildNonCodeMask` blanks literals too (needed so a `readdirSync(` mention inside a comment or a
// string is NOT a call site — 硬规则 2: judge by position, not by keyword). Both are
// length-preserving, so the same offsets address both views of one source.
import { codeOnlyText } from "./source-text-lib.ts";
import { buildNonCodeMask } from "./checker-lib.ts";

// ── Constants ──────────────────────────────────────────────────────────────────────────────────────────

// Directories skipped when scanning the repo for test files (VCS / deps / runtime state).
// `worktrees` is excluded because `milestones/M*/worktrees/` are per-milestone git worktrees
// checked out from the SAME repo — their plugin/test files are byte-identical mirrors of the main
// checkout, so scanning them makes the selector resolve each mirrored test TWICE (observed
// 2026-08-02: an M243 worktree residue made `--for-task gap-test-selection-...` select 2 copies of
// select-tests-for-touches.test.mjs). The main checkout under `milestones/M*/worktrees/` is not a
// distinct test source; skipping it is the mirror-fold rule applied to worktree mirrors.
const SKIP_DIRS = new Set([".git", "node_modules", ".quay", ".workflow-events", "worktrees", "archive"]);
// The two mirror root prefixes (single-source mirror convention: `experiments/…/scripts/X` ↔
// `plugin/scripts/X`). Only these two scripts dirs are mirrors — tests under the experiments test dir
// are NOT folded (they are not in the `scripts/test.sh` default glob).
const EXP_SCRIPTS_PREFIX = "experiments/quay-perpetual-stream/scripts/";
const PLUGIN_SCRIPTS_PREFIX = "plugin/scripts/";
// Thin-coverage threshold: <50% of Touches entries resolving to ≥1 test is treated as under-selection.
export const THIN_COVERAGE_RATIO = 0.5;

// ── Cross-cut registry (gap-scoped-selection-blind-to-packaging-state-diff) ──────────────────────────

/**
 * Cross-cut checks that basename pairing CANNOT see but a change still must satisfy. A task whose
 * touches trigger a cross-cut entry gets that entry's tests ADDED to the scoped selection regardless
 * of basename pairing — the "cross-cut marker" (AC2). The alternative (leaving these to the full-suite
 * gate) is how a src-touching task went scoped-green while breaking the packaged artifact
 * (npm-pack-e2e/build-dist), ADR conformance (check-adr), or lint (the archguard 14-error case —
 * TASK-66). Three projects, three checks, one mechanism — this registry is the single cross-cut
 * surface, reused by whichever project consumes the selector.
 *
 * Each entry: `{ name, trigger(rel) -> boolean, tests: string[] }`.
 *   * `tests` are repo-relative test paths; a path ABSENT from the index is skipped (cross-cut is a
 *     best-effort add-on — the real repo ships them; a minimal test workspace may not).
 *   * `name` is the marker emitted in the default CLI output (`crosscut: <name>…`).
 *   * `trigger` fires on a normalized repo-relative touch.
 */
export const CROSSCUT_CHECKS = [
  {
    // AC3 — a `packages/*/src` change can break the PACKAGED artifact while all src unit tests stay
    // green (basename pairing never matches npm-pack-e2e/build-dist/plugin-packaging to a src file).
    name: "packaging-state",
    trigger: (rel) => /^packages\/[^/]+\/src(\/|$)/.test(rel),
    tests: [
      "packages/quay/test/npm-pack-e2e.test.mjs",
      "packages/quay/test/build-dist.test.mjs",
      "plugin/test/plugin-packaging.test.mjs",
    ],
  },
  {
    // AC4 — a src / new-MCP-tool change must keep ADR conformance (archguard TASK-64/65/66: an MCP
    // tool without a canonical CLI flag passed scoped-green for three recurrences). Same src surface
    // as packaging-state, plus an explicit new-MCP-tool surface (`src/mcp-*.ts`).
    name: "check-adr",
    trigger: (rel) => /^packages\/[^/]+\/src(\/|$)/.test(rel) || /mcp[^/]*\.ts$/.test(rel),
    tests: [
      "packages/quay/test/adr-gate.test.mjs",
      "packages/quay/test/cli-adr.test.mjs",
      "packages/quay/test/mcp-adr.test.mjs",
      "packages/quay/test/adr-store.test.mjs",
    ],
  },
  {
    // AC5 — new code must be lint-clean. quay configures no linter, so `tests` is empty — the
    // cross-cut ENTRY still exists (a downstream project WITH a lint test selects it), and the author
    // SKILL.md template carries `lint-clean` in the cross-cut AC checklist (the in-task leg of AC5).
    name: "lint",
    trigger: (rel) => /\.(ts|js|mjs)$/.test(rel) && !rel.startsWith("tasks/") && !rel.startsWith("docs/"),
    tests: [],
  },
  {
    // gap-github-client-iscompound-sabotaged-uncommitted (AC4): a quay-github src change must run
    // quay-github's OWN gate-correctness tests in scoped mode. Basename pairing never selects them
    // (`github-client.ts` has no `*/test/github-client.test.mjs`), so a task that edits
    // `packages/quay-github/src/*` used to go scoped-green while a checkGate regression went
    // uncaught until the full-suite red window (the 2026-08-09 round-190 sabotage: `isCompound`
    // hardcoded false in an uncommitted working-tree edit). quay-github is the Provider reference
    // implementation; its gate surface (compound-gate / create-mcp / gate / gate-gameability /
    // task-check-passthrough) is the corresponding test set for ANY src change.
    name: "quay-github-src",
    trigger: (rel) => /^packages\/quay-github\/src(\/|$)/.test(rel),
    tests: [
      "packages/quay-github/test/compound-gate.test.mjs",
      "packages/quay-github/test/create-mcp.test.mjs",
      "packages/quay-github/test/gate.test.mjs",
      "packages/quay-github/test/gate-gameability.test.mjs",
      "packages/quay-github/test/task-check-passthrough.test.mjs",
    ],
  },
  {
    // gap-goal-carrier-touch-selects-no-test (2026-12-14). A `goals/AC-NNN-*.md` change has NO
    // same-basename test (`AC-968-….md` → no `*/test/AC-968-….test.mjs`), so basename pairing resolved
    // it to NOTHING and the scoped gate stayed green. Measured cost: `gap-meta-producerbindingguard`
    // rewrote AC-968/973/974/975 `criterion` (adding a `git hash-object` producer guard that fell back
    // to `.`), the pinning test below went RED on develop, and the whole store ran 4.5 h of fan-in
    // against a one-file baseline red (19 exited-not-landed / 8 h). The goal corpus IS the input of the
    // goal-family tests — a change to it must select them, regardless of basename pairing.
    name: "goal-criteria",
    trigger: (rel) => /^goals\//.test(rel),
    tests: [
      "plugin/test/goal918-carrier-criteria-three-state.test.mjs",
      "plugin/test/active-ac-must-have-criterion.test.mjs",
      "plugin/test/ac350-criterion-paths.test.mjs",
    ],
  },
];

/**
 * Apply the cross-cut registry to a task's touches: return the fired entry names (registry order,
 * deduped) and the union of their EXISTING test files. AC6: a pure plugin/doc task touches no entry
 * surface → fires nothing → adds no cross-cut tests (scoped stays sub-second).
 * @param {string[]} touches
 * @param {{byBasename: Map<string, Set<string>>, allPaths: Set<string>}} index
 * @returns {{names: string[], tests: string[]}}
 */
export function applyCrosscut(touches, index) {
  const names = [];
  const tests = new Set();
  for (const c of CROSSCUT_CHECKS) {
    if (touches.some((t) => c.trigger(normalizeRel(t)))) {
      names.push(c.name);
      for (const t of c.tests) {
        const rel = normalizeRel(t);
        if (index.allPaths.has(rel)) tests.add(rel);
      }
    }
  }
  return { names, tests: [...tests].sort() };
}

// ── Scan-scope registry (gap-scoped-gate-misses-directory-scan-ratchets) ─────────────────────────────
//
// THE DEFECT THIS CLOSES: rules 1–5 map a Touch to a test by PATH/basename/import. A "directory-scan
// ratchet" has no such edge — it enumerates a source directory (`readdirSync(plugin/scripts)`) and
// asserts a family-wide property over the inventory, so ADDING a file to that directory reddens it
// while no basename pair ever selects it. Measured 2026-12-11: `--for-task
// gap-oom-fixture-unit-naming-and-classifier` (a task adding `plugin/scripts/oom-classify.ts`)
// selected 5 tests and NOT `gate-script-base-adoption.test.mjs`, which went red at fan-in. Same
// shape twice in six hours (round 74 `shell-exec-bench.ts`, round 91 `oom-classify.ts`); each cost a
// worker session + a full suite round, and the worker's pre-merge scoped gate read GREEN — a false
// "verified" signal.
//
// THE MECHANISM (two halves, both mechanical):
//   * DECLARATION — `plugin/scripts/scan-scope-declarations.json` names, per scanned directory, the
//     tests whose subject is that directory's inventory, plus a FROZEN exemption table for tests
//     that readdirSync a repo directory WITHOUT ratcheting its inventory (fixture copies, archive
//     snapshots). Data, not prose: the selector reads it, so a declaration is authoritative.
//   * COMPLETENESS — `--scan-scope-audit` derives the family from the source (every test file whose
//     CODE — comments/strings/literals masked, 硬规则 2 — calls `readdirSync` with an argument that
//     resolves to an existing repo directory) and asserts declared + exempt = detected, printing
//     both counts and the first three entries. "Neither declared nor exempt" is a hard failure, not
//     a silent skip (硬规则 3/3b) — it reds `plugin/test/select-tests-for-touches.test.mjs`.
//
// NEWNESS, NOT MERE CONTAINMENT (this is what keeps AC4 true): the rule fires only for a touch that
// ADDS a path — the path is ABSENT from the merge baseline (`develop`, falling back to `HEAD`) AND
// present at `<root>/<path>` (it is a member of the tree being gated). A task that merely edits an
// existing `plugin/scripts/foo.ts` adds no inventory member, and a long-done task whose Touches names
// a since-deleted path adds none either, so both keep their rules-1–5 selection byte-identical
// (measured over the whole real store: 3371 tasks compared, 0 changed). The baseline being unreadable
// is a DISTINCT state (`baseline: "unavailable"`) reported in the output — never silently folded into
// "nothing to add" (硬规则 3b).
//
// ⚠️ WHAT THE DETECTOR READS (and does not): direct `readdirSync(<expr>)` calls in `*.test.mjs` files
// under a `test/` directory, where `<expr>` resolves through `__dirname` / repo-root anchors, path
// joiners and up to 5 `const` hops to a directory that exists under the root. A test that delegates
// the enumeration to a helper module (e.g. `listScriptBasenames` from fs-walk.ts) is NOT detected by
// the audit; it can still be DECLARED (the `plugin/scripts` declaration lists one such test), and the
// audit reports declared-but-not-detected entries as an informational count.

/** Repo-relative path of the declaration data (data beside its consumer, same precedent as
 *  capability-catalog-declarations.json beside capability-catalog.ts). */
export const SCAN_SCOPE_DECLARATIONS_REL = "plugin/scripts/scan-scope-declarations.json";

/** Baseline refs tried in order. `develop` is the authoritative baseline (worktree fork point, fan-in
 *  fast-forward target); `HEAD` keeps a minimal git fixture working. */
export const SCAN_SCOPE_BASELINE_REFS = ["develop", "HEAD"];

/** Identifiers that anchor a resolved directory expression to a filesystem base we can compute. */
const ANCHOR_IDS = new Set(["__dirname", "import.meta.url", "import.meta.dirname", "process.cwd()", "process.cwd"]);
/** Path plumbing that contributes no segment of its own. */
const TRANSPARENT_IDS = new Set([
  "path", "path.posix", "path.win32",
  "path.join", "path.resolve", "path.normalize", "path.dirname",
  "path.posix.join", "path.posix.resolve",
  "path.win32.join", "path.win32.resolve",
  "fileURLToPath", "url.fileURLToPath",
  "String", "process", "else",
]);
/** Identifiers that make the expression NOT a repo-relative path (temp dirs, env, runtime data). */
const OPAQUE_ID_RE = /(?:tmpdir|mkdtemp|homedir|env\.|process\.env|argv|readdirSync|readFileSync|execSync|spawnSync)/;
/** A string literal that cannot be a path segment (flags, empty, prose with spaces). */
const NON_SEGMENT_RE = /[\s*()[\]{}<>=+!|&;:]/;

/**
 * Load the scan-scope declaration data.
 *
 * FAIL-CLOSED on a present-but-unreadable file (硬规则 3b): a corrupted declaration store must not
 * read like "no declarations". An ABSENT file is legitimate — minimal fixture workspaces do not ship
 * one — and yields `{ found: false, declarations: [], exemptions: [] }`.
 *
 * @param {string} root
 * @param {string | null} explicitPath  --scan-scope-declarations override (the negative-control seam)
 */
export function loadScanScopeDeclarations(root, explicitPath = null) {
  const file = explicitPath ? path.resolve(explicitPath) : path.join(root, SCAN_SCOPE_DECLARATIONS_REL);
  if (!fs.existsSync(file)) {
    return { found: false, file, declarations: [], exemptions: [], error: null };
  }
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (err) {
    return { found: true, file, declarations: [], exemptions: [], error: `unparseable JSON: ${err.message}` };
  }
  const declarations = Array.isArray(data.declarations) ? data.declarations : [];
  const exemptions = Array.isArray(data.exemptions) ? data.exemptions : [];
  const shape = [];
  for (const d of declarations) {
    if (typeof d.scope !== "string" || !Array.isArray(d.tests)) {
      shape.push(`declaration without {scope, tests[]}: ${JSON.stringify(d).slice(0, 120)}`);
    }
  }
  for (const e of exemptions) {
    if (typeof e.test !== "string") shape.push(`exemption without {test}: ${JSON.stringify(e).slice(0, 120)}`);
  }
  if (shape.length > 0) {
    return { found: true, file, declarations: [], exemptions: [], error: `malformed entries: ${shape.join("; ")}` };
  }
  return { found: true, file, declarations, exemptions, error: null };
}

/**
 * Expand `const NAME = <expr>` aliases (up to `hops`) so a directory argument can be resolved
 * textually. Anchor identifiers are NOT expanded (they are terminal: `__dirname` is the file's dir).
 * @param {string} expr
 * @param {Map<string, string>} consts
 * @param {number} hops
 */
function expandConstAliases(expr, consts, hops = 5) {
  let out = expr;
  const seen = new Set();
  for (let h = 0; h < hops; h++) {
    let changed = false;
    out = out.replace(/(^|[^\w$.])([A-Za-z_$][\w$]*)/g, (mm, pre, id) => {
      if (seen.has(id) || ANCHOR_IDS.has(id) || TRANSPARENT_IDS.has(id)) return mm;
      const init = consts.get(id);
      if (init === undefined) return mm;
      seen.add(id);
      changed = true;
      return `${pre}(${init})`;
    });
    if (!changed) break;
  }
  return out;
}

/**
 * Tokenize a directory expression into ordered string literals and identifiers (strings keep their
 * contents — the caller needs the segments).
 * @param {string} expr
 * @returns {{kind: "str" | "id", value: string}[]}
 */
function tokenizeDirExpr(expr) {
  const out = [];
  let i = 0;
  while (i < expr.length) {
    const c = expr[i];
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      let s = "";
      while (j < expr.length && expr[j] !== c) {
        if (expr[j] === "\\") { s += expr[j + 1] ?? ""; j += 2; continue; }
        s += expr[j]; j++;
      }
      out.push({ kind: "str", value: s });
      i = j + 1;
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < expr.length && /[A-Za-z0-9_$.]/.test(expr[j])) j++;
      out.push({ kind: "id", value: expr.slice(i, j) });
      i = j;
      continue;
    }
    i++;
  }
  return out;
}

/** First argument text of the call whose `(` is at `parenIdx` (balanced, string-aware).
 * @param {string} src
 * @param {number} parenIdx
 * @returns {string | null}
 */
function firstArgText(src, parenIdx) {
  let depth = 0;
  let start = parenIdx + 1;
  let quote = null;
  for (let i = parenIdx; i < src.length; i++) {
    const c = src[i];
    if (quote) {
      if (c === "\\") { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "(" || c === "[" || c === "{") {
      depth++;
      if (depth === 1 && c === "(") start = i + 1;
      continue;
    }
    if (c === ")" || c === "]" || c === "}") {
      depth--;
      if (depth === 0 && c === ")") return src.slice(start, i);
      continue;
    }
    if (c === "," && depth === 1) return src.slice(start, i);
  }
  return null;
}

/**
 * Resolve a `readdirSync(<expr>)` argument to a repo-relative directory, or `null` when it is not a
 * repo directory (temp workspace, function parameter, unreadable expression).
 * @param {string} expr
 * @param {Map<string, string>} consts
 * @param {string} testRel  repo-relative path of the test file (its dir anchors `__dirname`)
 * @param {string} root
 * @returns {string | null}
 */
export function resolveDirExpr(expr, consts, testRel, root) {
  const expanded = expandConstAliases(expr, consts);
  const tokens = tokenizeDirExpr(expanded);
  if (tokens.length === 0) return null;
  const parts = [];
  let anchored = false;
  for (const t of tokens) {
    if (t.kind === "str") {
      if (t.value === "" || NON_SEGMENT_RE.test(t.value) || t.value.startsWith("-")) continue;
      parts.push(t.value);
      continue;
    }
    const id = t.value;
    if (id === "__dirname" || id === "import.meta.dirname") {
      parts.push(path.posix.dirname(testRel));
      anchored = true;
      continue;
    }
    if (ANCHOR_IDS.has(id)) { anchored = true; continue; }
    if (TRANSPARENT_IDS.has(id)) continue;
    if (OPAQUE_ID_RE.test(id)) return null;
    // An unresolved identifier (function parameter, imported value) — not a statically decidable path.
    return null;
  }
  if (!anchored) return null;
  const cand = path.posix.normalize(parts.filter((p) => p !== "").join("/") || ".");
  if (cand.startsWith("..") || path.isAbsolute(cand)) return null;
  try {
    if (!fs.statSync(path.join(root, cand)).isDirectory()) return null;
  } catch {
    return null;
  }
  return cand;
}

/**
 * Derive the scan-type test family from the source: every `*.test.mjs` under a `test/` directory
 * whose CODE calls `readdirSync(...)` with an argument resolving to an existing repo directory.
 *
 * Position-based (硬规则 2): the call site must sit on non-comment, non-string, non-regex characters
 * (`buildNonCodeMask`), so a mention of `readdirSync(` in a comment or a source template is not a
 * call. The argument itself is read from the comment-masked view (`codeOnlyText`), which KEEPS string
 * literals — the segments a path is built from.
 *
 * @param {string} root
 * @returns {{test: string, dirs: string[]}[]} sorted by test path
 */
export function detectRepoDirectoryScans(root) {
  const index = indexTestFiles(root);
  const out = [];
  for (const testRel of [...index.allPaths].sort()) {
    let raw;
    try {
      raw = fs.readFileSync(path.join(root, testRel), "utf8");
    } catch {
      continue;
    }
    const nonCode = buildNonCodeMask(raw);
    const codeKeepingStrings = codeOnlyText(raw);
    const consts = new Map();
    for (const m of codeKeepingStrings.matchAll(/(?:^|\n)\s*(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*([^;\n]+)/g)) {
      consts.set(m[1], m[2].trim());
    }
    const dirs = new Set();
    for (const m of codeKeepingStrings.matchAll(/readdirSync\s*\(/g)) {
      // The whole call head must be code, not a literal/comment occurrence.
      let inCode = true;
      for (let i = m.index; i < m.index + m[0].length; i++) {
        if (nonCode[i] === 1) { inCode = false; break; }
      }
      if (!inCode) continue;
      const arg = firstArgText(codeKeepingStrings, m.index + m[0].length - 1);
      if (!arg) continue;
      const dir = resolveDirExpr(arg, consts, testRel, root);
      if (dir) dirs.add(dir);
    }
    if (dirs.size > 0) out.push({ test: testRel, dirs: [...dirs].sort() });
  }
  return out;
}

/**
 * Classify the detected scan-type family against the declaration data (AC3).
 * `unclassified` is the forbidden third state; `declaredNotDetected` is informational (a test may
 * declare a delegated scan the detector cannot see).
 *
 * @param {string} root
 * @param {string | null} explicitPath
 */
export function auditScanScopes(root, explicitPath = null) {
  const decl = loadScanScopeDeclarations(root, explicitPath);
  const detected = detectRepoDirectoryScans(root);
  const declaredTests = new Set();
  for (const d of decl.declarations) for (const t of d.tests) declaredTests.add(normalizeRel(t));
  const exemptTests = new Map();
  for (const e of decl.exemptions) exemptTests.set(normalizeRel(e.test), e.reason ?? "");
  const declared = [];
  const exempt = [];
  const unclassified = [];
  for (const d of detected) {
    if (declaredTests.has(d.test)) declared.push(d.test);
    else if (exemptTests.has(d.test)) exempt.push(d.test);
    else unclassified.push(d.test);
  }
  const detectedSet = new Set(detected.map((d) => d.test));
  const declaredNotDetected = [...declaredTests].filter((t) => !detectedSet.has(t)).sort();
  return {
    declarationsFile: decl.file,
    declarationsFound: decl.found,
    declarationsError: decl.error,
    scopes: decl.declarations.map((d) => d.scope),
    detected,
    declared,
    exempt,
    unclassified,
    declaredNotDetected,
    counts: {
      declared: declared.length,
      exempt: exempt.length,
      detected: detected.length,
      unclassified: unclassified.length,
      declaredNotDetected: declaredNotDetected.length,
    },
  };
}

/**
 * Resolve the baseline ref used for newness: `develop`, else `HEAD`, else null (unavailable).
 * @param {string} root
 * @returns {{ref: string | null, reason: string}}
 */
export function resolveScanScopeBaseline(root) {
  const tried = [];
  for (const ref of SCAN_SCOPE_BASELINE_REFS) {
    try {
      const sha = execFileSync("git", ["-C", root, "rev-parse", "--verify", "--quiet", `${ref}^{commit}`], {
        encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      if (sha) return { ref, reason: `baseline ${ref} @ ${sha.slice(0, 12)}` };
    } catch (err) {
      tried.push(ref);
    }
  }
  return { ref: null, reason: `no git baseline (tried ${tried.join(", ")}; root=${root})` };
}

/**
 * Build a newness predicate: `true` iff the touch ADDS a path to the tree under test — it is ABSENT
 * from the baseline AND present at `<root>/<rel>`.
 *
 * The second conjunct is load-bearing (AC4): a Touches entry can name a path that no longer exists
 * (a stale reference in a long-done task, a file later renamed or deleted). Such a path is absent
 * from the baseline but is NOT an addition to the gated tree, and selecting 16 inventory ratchets for
 * it would be pure cost. At the moment the answer matters — the worker's pre-merge scoped gate and
 * fan-in, both run AFTER the implementation exists — an added file is on disk by definition.
 *
 * Returns `null` when the baseline is unavailable — a distinct state, never `false` (硬规则 3b).
 * @param {string} root
 */
export function makeBaselineNewness(root) {
  const { ref, reason } = resolveScanScopeBaseline(root);
  if (!ref) return { available: false, ref: null, reason, isNew: () => null };
  return {
    available: true,
    ref,
    reason,
    isNew(rel) {
      const n = normalizeRel(rel);
      if (!n) return null;
      try {
        execFileSync("git", ["-C", root, "cat-file", "-e", `${ref}:${n}`], { stdio: "ignore" });
        return false; // in the baseline — an edit, not an addition
      } catch {
        return fs.existsSync(path.join(root, n)); // absent from baseline; an addition only if present here
      }
    },
  };
}

/**
 * Rule 6 — apply the scan-scope declarations to a task's touches.
 *
 * A touch fires a scope when (a) its normalized path is inside the declared scope prefix and (b) it is
 * NEW relative to the baseline (absent from `develop`/`HEAD`, present in the gated tree). Fired scopes
 * contribute their declared tests that EXIST in the index. Nothing is counted toward coverageRatio
 * (same convention as the cross-cut registry: this is the changed surface's family coverage, not a
 * per-touch resolution).
 *
 * `inScope` counts the touches that fell inside ANY declared scope (fired or not) so the CLI can tell
 * "no in-scope touch at all" apart from "in scope, but the baseline was unreadable" (硬规则 3b).
 *
 * @param {string[]} touches
 * @param {{byBasename: Map<string, Set<string>>, allPaths: Set<string>}} index
 * @param {{declarations: {scope: string, tests: string[], reason?: string}[], isNewPath?: (rel: string) => boolean | null, baseline?: {available: boolean, ref: string | null, reason: string}}} opts
 * @returns {{tests: string[], fired: {scope: string, touch: string, tests: string[]}[], newness: string, added: number, inScope: number}}
 */
export function applyScanScope(touches, index, opts) {
  const declarations = opts?.declarations ?? [];
  const isNewPath = opts?.isNewPath ?? (() => null);
  const baseline = opts?.baseline ?? { available: false, ref: null, reason: "baseline not consulted" };
  const fired = [];
  const tests = new Set();
  let inScope = 0;
  if (declarations.length === 0) {
    return { tests: [], fired, newness: baseline.reason, added: 0, inScope };
  }
  for (const entry of touches) {
    const rel = normalizeRel(entry);
    if (!rel) continue;
    const matching = declarations.filter((d) => {
      const scope = normalizeRel(d.scope);
      return scope && (rel === scope.replace(/\/$/, "") || rel.startsWith(scope));
    });
    if (matching.length === 0) continue;
    inScope++;
    const isNew = isNewPath(rel);
    if (isNew !== true) continue; // false = already in the baseline; null = undecidable (reported below)
    for (const d of matching) {
      const added = [];
      for (const t of d.tests) {
        const testRel = normalizeRel(t);
        if (!index.allPaths.has(testRel)) continue;
        tests.add(testRel);
        added.push(testRel);
      }
      fired.push({ scope: normalizeRel(d.scope), touch: rel, tests: added });
    }
  }
  return { tests: [...tests].sort(), fired, newness: baseline.reason, added: tests.size, inScope };
}



// ── Repo-root detection ──────────────────────────────────────────────────────────────────────────────

// ── Path helpers ──────────────────────────────────────────────────────────────────────────────────────

/**
 * True iff the repo-relative path names a `.test.mjs` file (the runnable-by-`scripts/test.sh` kind).
 * @param {string} rel
 * @returns {boolean}
 */
export function isTestFilePath(rel) {
  return rel.endsWith(".test.mjs");
}

/**
 * Basename-pair rule: `foo.ts` (or `foo.mjs`, `foo.js`, …) → `foo.test.mjs`. Strips ONE trailing
 * extension then appends `.test.mjs`. A `.test.mjs` path is returned unchanged (it IS a test file).
 * @param {string} rel
 * @returns {string}
 */
export function testBasenameFor(rel) {
  const base = path.posix.basename(normalizeRel(rel));
  if (base.endsWith(".test.mjs")) return base;
  // Collapse a `.test.` marker so `foo.test.ts` → `foo.test.mjs` (never `foo.test.test.mjs`).
  const noMarker = base.replace(/\.test\./, ".");
  const noExt = noMarker.replace(/\.[^./]+$/, "");
  return `${noExt}.test.mjs`;
}

/**
 * Mirror-fold sibling: given `experiments/quay-perpetual-stream/scripts/X.ts`, return
 * `plugin/scripts/X.ts` (and vice versa); null for a non-mirror path.
 * @param {string} rel
 * @returns {string | null}
 */
export function siblingMirror(rel) {
  const n = normalizeRel(rel);
  if (n.startsWith(EXP_SCRIPTS_PREFIX)) return PLUGIN_SCRIPTS_PREFIX + n.slice(EXP_SCRIPTS_PREFIX.length);
  if (n.startsWith(PLUGIN_SCRIPTS_PREFIX)) return EXP_SCRIPTS_PREFIX + n.slice(PLUGIN_SCRIPTS_PREFIX.length);
  return null;
}

// ── Test-file index ──────────────────────────────────────────────────────────────────────────────────

/**
 * Scan `root` for every `*.test.mjs` file that lives under a path segment `test` (the repo's
 * `packages/<pkg>/test/`, `plugin/test/`, `experiments/…/test/` convention). Returns:
 *   { byBasename: Map<basename, Set<repoRelPath>>, allPaths: Set<repoRelPath> }
 * `allPaths` powers the DIRECT rule; `byBasename` powers the basename-pair + mirror-fold rules.
 * @param {string} root
 */
export function indexTestFiles(root) {
  const byBasename = new Map();
  const allPaths = new Set();
  const walk = (abs, rel) => {
    let entries;
    try {
      entries = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isDirectory()) {
        if (SKIP_DIRS.has(e.name)) continue;
        walk(path.join(abs, e.name), rel ? `${rel}/${e.name}` : e.name);
      } else if (e.isFile() && e.name.endsWith(".test.mjs")) {
        const relpath = rel ? `${rel}/${e.name}` : e.name;
        if (!relpath.split("/").includes("test")) continue; // must be under a test/ dir
        allPaths.add(relpath);
        if (!byBasename.has(e.name)) byBasename.set(e.name, new Set());
        byBasename.get(e.name).add(relpath);
      }
    }
  };
  walk(root, "");
  return { byBasename, allPaths };
}

// ── Bullet-section parsing ───────────────────────────────────────────────────────────────────────────

/**
 * Parse the bullet lines of a markdown section body (`## Touches` / `## Test-Files`). Accepts `- `
 * and `* ` bullets; strips inline-code backticks, a leading `./`, and trailing `(… )` annotations
 * (e.g. `packages/x.js (rewrite)` → `packages/x.js` — the annotation is not part of the path).
 *
 * SINGLE-SOURCE (gap-task-body-has-n-parsers-and-no-authority): this is a pure delegate to the ONE
 * shared Touches bullet parser (parseTouchEntries in touches-parser.ts). The naive inline copy
 * stripped backticks only at the line's start/end, so `` `x.ts` (new) `` kept a residual trailing
 * backtick after the annotation strip (the exact bug this task kills). No second copy lives here.
 * @param {string} sectionText
 * @returns {string[]}
 */
export function parseBulletList(sectionText) {
  return parseTouchEntries(sectionText);
}

// ── Single-entry resolution ──────────────────────────────────────────────────────────────────────────

/**
 * Resolve ONE Touches entry against the test index, most-specific rule first:
 *   1. direct `*.test.mjs` path, then
 *   2. basename pair, augmented by
 *   3. mirror fold (the sibling mirror's basename pair — identical set, but explicit).
 * Returns `{ matched: true, selected: string[] }` or `{ matched: false, reason: string }`.
 * @param {string} entry
 * @param {{byBasename: Map<string, Set<string>>, allPaths: Set<string>}} index
 */
export function resolveEntry(entry, index) {
  const rel = normalizeRel(entry);
  if (!rel) return { matched: false, reason: `empty Touches entry "${entry}"` };

  // Rule 1 — direct *.test.mjs path.
  if (isTestFilePath(rel)) {
    if (index.allPaths.has(rel)) {
      return { matched: true, selected: [rel] };
    }
    return { matched: false, reason: `"${rel}" is a *.test.mjs path but no such indexed test file exists` };
  }

  // Rules 2 + 3 — basename pair, with the mirror fold adding the sibling's basename pair.
  const candidates = new Set();
  const tb = testBasenameFor(rel);
  for (const p of index.byBasename.get(tb) || []) candidates.add(p);
  const mirror = siblingMirror(rel);
  if (mirror) {
    const tbMirror = testBasenameFor(mirror);
    for (const p of index.byBasename.get(tbMirror) || []) candidates.add(p);
  }
  if (candidates.size > 0) {
    return { matched: true, selected: [...candidates].sort() };
  }
  return { matched: false, reason: `no */test/${tb} found for "${rel}"` };
}

// ── Task-level selection ─────────────────────────────────────────────────────────────────────────────

/**
 * Select test files for one task body. Returns:
 *   { taskId, selected, unresolved, coverageRatio, touchesTotal, resolvedTouches }
 * `selected` is the sorted, de-duplicated set of repo-relative test paths. `unresolved` is the sorted
 * list of `{ entry, reason }` for Touches entries (and declared-but-missing ## Test-Files) that
 * matched no test. `coverageRatio` = resolvedTouches / touchesTotal (0 when the task has no Touches).
 * @param {string} taskBody
 * @param {string} taskId
 * @param {{byBasename: Map<string, Set<string>>, allPaths: Set<string>}} index
 * @param {{scanScope?: {declarations: {scope: string, tests: string[]}[], isNewPath?: (rel: string) => boolean | null, baseline?: {available: boolean, ref: string | null, reason: string}}}} [opts]
 */
export function selectTestsForTask(taskBody, taskId, index, opts = {}) {
  const touchesSec = extractSection(taskBody, "Touches");
  const touches = touchesSec ? parseBulletList(touchesSec) : [];
  const declaredSec = extractSection(taskBody, "Test-Files");
  const declared = declaredSec ? parseBulletList(declaredSec) : [];

  const selected = new Set();
  const unresolved = [];
  let resolvedTouches = 0;

  for (const entry of touches) {
    const r = resolveEntry(entry, index);
    if (r.matched) {
      resolvedTouches++;
      for (const p of r.selected) selected.add(p);
    } else {
      unresolved.push({ entry, reason: r.reason });
    }
  }

  // Rule 4 — declared ## Test-Files: add each existing test path; report a missing one, never drop it.
  for (const t of declared) {
    const rel = normalizeRel(t);
    if (rel && isTestFilePath(rel) && index.allPaths.has(rel)) {
      selected.add(rel);
    } else {
      unresolved.push({ entry: t, reason: `declared ## Test-Files path "${rel}" not found` });
    }
  }

  // Rule 5 — cross-cut marker (gap-scoped-selection-blind-to-packaging-state-diff): cross-cut
  // checkers (packaging-state / check-adr / lint) enter the scoped selection when a touch triggers
  // them, REGARDLESS of basename pairing. Additive — never counts toward coverageRatio (the ratio
  // stays "touches that resolved to their OWN test"; the cross-cut is the changed surface's
  // cross-cutting coverage, not a per-touch resolution).
  const crosscut = applyCrosscut(touches, index);
  for (const p of crosscut.tests) selected.add(p);

  // Rule 6 — scan scope (gap-scoped-gate-misses-directory-scan-ratchets): a touch that ADDS a file to
  // a directory a family-wide ratchet enumerates selects that ratchet. Additive, never counted toward
  // coverageRatio (same convention as rule 5). `scanScope` is absent for callers that have no root /
  // baseline (unit tests of rules 1–5) — then the rule contributes nothing and reports that fact.
  const scanScope = applyScanScope(touches, index, opts?.scanScope ?? { declarations: [] });
  for (const p of scanScope.tests) selected.add(p);

  const touchesTotal = touches.length;
  const coverageRatio = touchesTotal > 0 ? resolvedTouches / touchesTotal : 0;

  return {
    taskId,
    selected: [...selected].sort(),
    unresolved: unresolved.sort((a, b) => a.entry.localeCompare(b.entry)),
    coverageRatio,
    touchesTotal,
    resolvedTouches,
    crosscut: crosscut.names,
    scanScope,
  };
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────────

const usage = `select-tests-for-touches.ts — mechanical per-task test selection (gap-test-selection-not-scoped-to-touches)

Usage:
  node --experimental-strip-types select-tests-for-touches.ts --task <id> [--root <dir>] [--json] [--paths-only] [--allow-thin]
  node --experimental-strip-types select-tests-for-touches.ts --scan-scope-audit [--root <dir>]

Resolution rules (most-specific first):
  1. Direct       — a Touches entry that is itself a *.test.mjs path
  2. Basename pair — <dir>/foo.ts → any */test/foo.test.mjs
  3. Mirror fold   — experiments/quay-perpetual-stream/scripts/X.ts and plugin/scripts/X.ts fold to the same test set
  4. Declared extra — an optional ## Test-Files section in the task body
  5. Cross-cut marker — cross-cut checkers (packaging-state / check-adr / lint) enter the scoped
                        selection when a touch triggers them, regardless of basename pairing
  6. Scan scope    — a touch that ADDS a file (absent from develop/HEAD) inside a directory declared
                     in plugin/scripts/scan-scope-declarations.json selects that directory's
                     family-wide ratchet tests (capability-catalog / gate-script-base-adoption / …)
  7. Unresolved     — a Touches entry matching no test is REPORTED, never silently dropped

Options:
  --scan-scope-declarations <path>  read the declaration data from <path> instead of
                                    <root>/plugin/scripts/scan-scope-declarations.json (the negative-
                                    control seam: removing a declaration must remove its test)
  --scan-scope-audit                derive the scan-type test family from the source and assert
                                    declared + exempt = detected; exit 1 on any unclassified test

Exit codes:
  0  selected set emitted (or thin + --allow-thin; or a clean audit)
  1  test-selection-thin (<50% of Touches resolved) / scan-scope-audit found unclassified tests
  2  usage error / task file not found / unreadable declaration data`;

/**
 * `--scan-scope-audit` — print the AC3 reading: the detected scan-type family, how it splits into
 * declared + exempt, and the forbidden unclassified remainder (with the first entries printed so the
 * counts can be checked against real content, 硬规则 2).
 * @param {string} root
 * @param {string | null} declarationsPath
 * @returns {number} exit code
 */
export function runScanScopeAudit(root, declarationsPath = null) {
  const a = auditScanScopes(root, declarationsPath);
  if (a.declarationsFound && a.declarationsError) {
    process.stderr.write(`scan-scope-audit: ${a.declarationsFile}: ${a.declarationsError}\n`);
    return 2;
  }
  if (!a.declarationsFound) {
    process.stderr.write(`scan-scope-audit: declarations file not found: ${a.declarationsFile}\n`);
    return 2;
  }
  const { counts } = a;
  process.stdout.write(`scan-scope audit — root=${root}\n`);
  process.stdout.write(`declarations: ${a.declarationsFile}\n`);
  process.stdout.write(`detected scan-type tests: ${counts.detected}\n`);
  process.stdout.write(`declared: ${counts.declared}\n`);
  process.stdout.write(`exempt: ${counts.exempt}\n`);
  process.stdout.write(`unclassified: ${counts.unclassified}\n`);
  process.stdout.write(`declared-but-not-detected (informational): ${counts.declaredNotDetected}\n`);
  const first = (label, list) => {
    if (list.length === 0) return;
    process.stdout.write(`${label} (first ${Math.min(3, list.length)}):\n`);
    for (const t of list.slice(0, 3)) process.stdout.write(`  ${t}\n`);
  };
  first("declared", a.declared);
  first("exempt", a.exempt);
  first("unclassified", a.unclassified);
  first("declared-not-detected", a.declaredNotDetected);
  if (counts.declared + counts.exempt !== counts.detected) {
    process.stdout.write(
      `FAIL: declared (${counts.declared}) + exempt (${counts.exempt}) != detected (${counts.detected})\n`,
    );
    return 1;
  }
  if (counts.unclassified > 0) {
    process.stdout.write(`FAIL: ${counts.unclassified} scan-type test(s) are neither declared nor exempt\n`);
    return 1;
  }
  process.stdout.write("OK: every scan-type test is declared or exempt\n");
  return 0;
}

/**
 * CLI main. @param {string[]} argv — process.argv @returns {number} exit code
 */
export function main(argv) {
  const args = argv.slice(2);
  const taskId = flagValue(args, "--task");
  const rootArg = flagValue(args, "--root");
  const asJson = args.includes("--json");
  const pathsOnly = args.includes("--paths-only");
  const allowThin = args.includes("--allow-thin");
  const audit = args.includes("--scan-scope-audit");
  const declarationsPath = flagValue(args, "--scan-scope-declarations");
  const root = path.resolve(rootArg ?? repoRoot());

  if (audit) {
    return runScanScopeAudit(root, declarationsPath);
  }

  if (!taskId) {
    process.stderr.write(`${usage}\n`);
    return 2;
  }
  const taskFile = path.join(root, "tasks", `${taskId}.md`);
  if (!fs.existsSync(taskFile)) {
    process.stderr.write(`select-tests-for-touches: task file not found: ${taskFile}\n`);
    return 2;
  }

  const taskBody = fs.readFileSync(taskFile, "utf8");
  const index = indexTestFiles(root);
  // Rule 6 inputs: the declared scopes and a baseline newness predicate. An unreadable declaration
  // store is FAIL-CLOSED (exit 2) — it must not read like "no declarations" (硬规则 3b).
  const decl = loadScanScopeDeclarations(root, declarationsPath);
  if (decl.found && decl.error) {
    process.stderr.write(`select-tests-for-touches: ${decl.file}: ${decl.error}\n`);
    return 2;
  }
  const newness = makeBaselineNewness(root);
  const result = selectTestsForTask(taskBody, taskId, index, {
    scanScope: {
      declarations: decl.declarations,
      isNewPath: newness.isNew,
      baseline: { available: newness.available, ref: newness.ref, reason: newness.reason },
    },
  });
  const thin = result.coverageRatio < THIN_COVERAGE_RATIO;

  if (asJson) {
    // AC7 contract: exactly {taskId, selected, unresolved, coverageRatio}.
    process.stdout.write(
      JSON.stringify({
        taskId: result.taskId,
        selected: result.selected,
        unresolved: result.unresolved,
        coverageRatio: result.coverageRatio,
      }, null, 2) + "\n",
    );
  } else if (pathsOnly) {
    for (const p of result.selected) process.stdout.write(`${p}\n`);
  } else {
    process.stdout.write(`task ${result.taskId}: ${result.selected.length} test file(s)\n`);
    for (const p of result.selected) process.stdout.write(`  ${p}\n`);
    if (result.crosscut.length > 0) {
      // Cross-cut marker (gap-scoped-selection-blind-to-packaging-state-diff): the fired cross-cut
      // checkers, in registry order — the machine-readable "these tests entered scoped regardless of
      // basename pairing" line (Contract `invoke` greps it for check-adr / lint / crosscut).
      process.stdout.write(`crosscut: ${result.crosscut.join(", ")}\n`);
    }
    // Scan-scope marker (gap-scoped-gate-misses-directory-scan-ratchets): one line per (scope, touch)
    // that fired — "these inventory ratchets entered scoped because <touch> is NEW in <scope>". The
    // baseline state is named unconditionally so "baseline unavailable" cannot look like "nothing to
    // add" (硬规则 3b).
    for (const f of result.scanScope.fired) {
      process.stdout.write(`scan-scope: ${f.scope} <- ${f.touch} (new); +${f.tests.length} test(s)\n`);
      for (const t of f.tests) process.stdout.write(`  scan-scope test: ${t}\n`);
    }
    if (result.scanScope.fired.length > 0) {
      process.stdout.write(
        `scan-scope: ${result.scanScope.tests.length} test file(s) added from ${result.scanScope.fired.length} fired scope(s); ${result.scanScope.newness}\n`,
      );
    } else if (decl.declarations.length > 0 && result.scanScope.inScope > 0 && !newness.available) {
      // The task DOES touch a declared scope but the baseline could not be read: say so, instead of
      // letting "no ratchets were added" masquerade as "nothing to add" (硬规则 3b).
      process.stdout.write(`scan-scope: not applied — ${result.scanScope.newness}\n`);
    }
    if (result.unresolved.length > 0) {
      process.stdout.write(`unresolved (${result.unresolved.length}):\n`);
      for (const u of result.unresolved) process.stdout.write(`  ${u.entry} — ${u.reason}\n`);
    }
    process.stdout.write(
      `coverage: ${result.coverageRatio.toFixed(2)} (${result.resolvedTouches}/${result.touchesTotal} Touches resolved)\n`,
    );
  }

  if (thin) {
    const msg = `test-selection-thin: task ${result.taskId} resolved tests for ${result.resolvedTouches}/${result.touchesTotal} Touches entries (${result.coverageRatio.toFixed(2)}) < ${THIN_COVERAGE_RATIO}; pass --allow-thin to run anyway`;
    if (!allowThin) {
      process.stderr.write(`${msg}\n`);
      return 1;
    }
    // --allow-thin: downgrade to a WARNING on stderr, exit 0 (AC9).
    process.stderr.write(`warning: ${msg}\n`);
  }
  return 0;
}

// ── Direct-entry check ──────────────────────────────────────────────────────────────────────────────

if (isDirectEntry(import.meta, undefined, "select-tests-for-touches")) {
  process.exitCode = main(process.argv);
}
