// @test-group engine
// directory-cycle.test.mjs — the regression guard for AC-916: `packages/quay/src` must have ZERO
// directory-level dependency cycles.
//
// WHY THIS FILE EXISTS (task gap-arch-directory-cycle-src-observation-serve, GOAL-910 AC-916):
// two pure-relocation commits — e7e84366a (serve* modules into `src/serve/`) and d21a018aa
// (observation.ts split into a root facade + `observation/`) — each looked harmless, and together
// they closed the 3-directory SCC {".", "observation", "serve"}. The criterion was only evaluated
// by AC-916's ad-hoc goal script, so the next relocation could close a cycle with nothing watching.
// This test is the standing guard: it re-derives the SAME directory graph the goal criterion does.
//
// THE GRAPH (same 口径 as AC-916's criterion — and that criterion now reads the same statement forms,
// see the parity arm; it was cross-checked against archguard's package-scoped moduleGraph: 27/27
// directory pairs matched):
//   · nodes  = directories under `packages/quay/src` containing at least one runtime source file
//              (`.ts` / `.mts` / `.mjs`; declaration files excluded — see `walkSources`)
//   · edges  = for every LINE-START `import` / `export … from` statement whose specifier is an
//              in-repo relative path, `dirname(importer)` → `dirname(target)`; self-edges dropped
//   · cycles = strongly connected components with ≥ 2 members (Tarjan)
// Only statement POSITION counts (硬规则 2): a path mentioned in a comment or string is not an edge.
//
// ⛔ THE WALKER MUST SEE `.mjs` (routine finding `mjs-primitives-outside-both-dependency-graphs`,
// 2026-11-08): 4 runtime primitives are `packages/quay/src/primitives/*.mjs` and carry live
// cross-directory imports. While the walk was `/\.ts$/`-only, 3 real edges were invisible to this
// guard — "zero directory cycles" was asserted over a graph missing 4 modules (硬规则 5). Arm 2c
// pins that the class of cycle those edges can close is now reported.
//
// ⛔ THE PARSER READS OVER THE WHOLE STATEMENT, NOT ONE LINE (routine finding
// `ac916-directory-cycle-guard-blind-to-multiline-imports`, architecture-analysis runId
// `architecture-analysis-1797679467587`, 2026-12-19). A `^`-anchored PER-LINE regex cannot see a
// brace form that spans lines:
//     import {
//       a,
//     } from "./x.ts";
// BOTH this guard and the AC-916 criterion applied that same line-wise regex, so 35 cross-directory
// statements on the live tree were invisible to both, and both cycle-closing edges of the tree's
// 11-directory SCC sat in that blind set (`report/report-service.ts` → `cli/semantic-warmup.ts`,
// `mcp-handlers.ts` → `report/report-service.ts`). The guard passed 7/7 while the live graph carried
// a cycle — 硬规则 3b's exact false-green shape. The parser is now `extractImports` (the canonical
// statement reader from `plugin/scripts/import-graph-check.ts`: masked against comments/strings,
// brace form, side-effect and dynamic imports), so the guard and the criterion share ONE form set.
// Arms 1c (live-carrier witness), 2d (adversarial multi-line cycle) and 4 (guard↔criterion parity)
// pin the class; arm 2e is the negative control that a multi-line non-import block is not an edge.
//
// ⛔ THE THIRD ARM IS THE POINT (硬规则 3b): if the parser resolves ZERO cross-directory edges, that
// is an INSTRUMENT FAILURE, not "0 cycles" — the two readings are different facts and must not share
// an output. A regex that silently stopped matching (e.g. `.js` specifiers replacing `.ts`) would
// otherwise turn this guard permanently green while measuring nothing. The same distinction lives in
// the goal criterion (exit 2 vs exit 0).
//
// Run:
//   node --test packages/quay/test/directory-cycle.test.mjs
//   scripts/test.sh packages/quay/test/directory-cycle.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { extractImports } from "../../../plugin/scripts/import-graph-check.ts";
import { parseFrontmatter } from "../src/core/frontmatter-store-base.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Repo root = nearest ancestor carrying `.quay/config.yml` (worktree-safe: never assumes depth). */
function findRepoRoot(startDir) {
  let dir = path.resolve(startDir);
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(dir, ".quay", "config.yml"))) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error("Cannot find repo root: no .quay/config.yml found upward from " + startDir);
}

const REPO_ROOT = findRepoRoot(__dirname);
const SRC_REL = "packages/quay/src";

/**
 * The LINE-START import/export statements of one source file: the SAME 口径 as AC-916's criterion
 * (a statement that begins a line, whose specifier is a `./`/`../` relative path), read through the
 * repo's canonical `extractImports` instead of a per-line regex.
 *
 * `extractImports` already judges BY POSITION (a `import …` inside a comment or string is masked
 * out), sees the brace form across lines, and returns side-effect / dynamic imports too. The two
 * filters below keep this graph's declared scope identical to the criterion:
 *   · `spec.startsWith(".")`     — the criterion captures relative specifiers only;
 *   · the opener line begins with `import`/`export` — a dynamic `await import("./x")` mid-line is
 *     not a line-start statement (the criterion's `^` anchor never saw it either).
 * `opener` is the statement's first line; a brace form carries the specifier on a LATER line, which
 * is how `multiLineEdges` witnesses the blind spot this task closes.
 */
function lineStartSpecifiers(src) {
  const lines = src.split("\n");
  const out = [];
  for (const { spec, line } of extractImports(src)) {
    if (!spec.startsWith(".")) continue;
    const opener = lines[line - 1] ?? "";
    if (!/^[ \t]*(?:import|export)\b/.test(opener)) continue;
    out.push({ spec, line, opener });
  }
  return out;
}

/**
 * Every RUNTIME source file under `dirAbs`: `.ts` / `.mts` / `.mjs`, with declaration files
 * (`.d.ts` / `.d.mts` / `.d.cts`) excluded — decorations carry no runtime edge.
 *
 * ⛔ `.mjs` is NOT optional (routine finding `mjs-primitives-outside-both-dependency-graphs`,
 * 2026-11-08): 4 runtime primitives live at `packages/quay/src/primitives/*.mjs` and carry live
 * cross-directory import edges. A walker that skipped them made this guard's "zero cycles" a claim
 * over a graph missing 4 real modules (硬规则 5: an incomplete source cannot prove absence).
 */
function walkSources(dirAbs, out = []) {
  for (const e of fs.readdirSync(dirAbs, { withFileTypes: true })) {
    const p = path.join(dirAbs, e.name);
    if (e.isDirectory()) walkSources(p, out);
    else if (/\.(ts|mts|mjs)$/.test(e.name) && !/\.d\.(ts|mts|cts)$/.test(e.name)) out.push(p);
  }
  return out;
}

/**
 * Build the directory graph and its SCCs.
 *
 * Returns `{ evaluated, instrumentFailure, edges, multiLineEdges, dirs, sccs }`:
 *   · evaluated:false + instrumentFailure:true  — zero cross-directory edges were parsed
 *   · evaluated:true  + sccs:[]                — the tree was measured and has no cycle
 *   · evaluated:true  + sccs:[[…]]             — cycles, each a sorted member list
 * `multiLineEdges` enumerates the edges whose STATEMENT spans lines (the specifier is on a later
 * line than the `import`/`export` keyword) — the reading that proves the blind spot is closed on
 * whatever tree this is pointed at (arm 1c points it at the production carrier).
 * ⛔ `instrumentFailure` is a SEPARATE value, never folded into `sccs.length === 0`.
 */
export function analyzeDirectoryCycles(root, srcRel = SRC_REL) {
  const srcAbs = path.join(root, srcRel);
  const files = fs.existsSync(srcAbs) ? walkSources(srcAbs) : [];
  const relDir = (absFile) => {
    const rel = path.relative(srcAbs, path.dirname(absFile));
    return rel === "" ? "." : rel;
  };

  const graph = new Map();
  const dirSet = new Set();
  const multiLineEdges = [];
  let edges = 0;
  for (const f of files) {
    for (const { spec, line, opener } of lineStartSpecifiers(fs.readFileSync(f, "utf8"))) {
      const target = path.normalize(path.join(path.dirname(f), spec));
      // In-src only; a specifier escaping `src/` (or pointing at a package) is not a directory edge.
      if (!target.startsWith(srcAbs + path.sep) && target !== srcAbs) continue;
      const from = relDir(f);
      const to = relDir(target);
      if (from === to) continue;
      dirSet.add(from);
      dirSet.add(to);
      if (!graph.has(from)) graph.set(from, new Set());
      graph.get(from).add(to);
      edges++;
      // No quote on the opener line ⇒ the specifier sits on a later line (a brace form). Cosmetic
      // definition: enough to NAME the class, never used as a boolean verdict.
      if (!/['"]/.test(opener)) {
        multiLineEdges.push({ from, to, file: path.relative(root, f).split(path.sep).join("/"), line });
      }
    }
  }

  if (edges === 0) {
    return { evaluated: false, instrumentFailure: true, edges: 0, multiLineEdges: [], dirs: dirSet.size, sccs: [] };
  }

  // Tarjan, iterative-free (small graphs; recursion depth bounded by the directory count).
  let idx = 0;
  const stack = [];
  const onStack = new Set();
  const index = new Map();
  const low = new Map();
  const sccs = [];
  const strongConnect = (v) => {
    index.set(v, idx);
    low.set(v, idx);
    idx++;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) ?? []) {
      if (!index.has(w)) {
        strongConnect(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v), index.get(w)));
      }
    }
    if (low.get(v) === index.get(v)) {
      const members = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        members.push(w);
      } while (w !== v);
      if (members.length > 1) sccs.push(members.sort());
    }
  };
  for (const v of graph.keys()) if (!index.has(v)) strongConnect(v);

  return { evaluated: true, instrumentFailure: false, edges, multiLineEdges, dirs: dirSet.size, sccs };
}

/**
 * The live tree's KNOWN directory SCC — a SHRINK-ONLY ratchet, not a permission.
 *
 * The corrected parser (this task) makes the guard see the 11-directory SCC that the line-wise
 * regex could not; it is closed by `report/report-service.ts` importing the warmup carriers OWNED
 * by `cli/semantic-warmup.ts` (introduced 2026-12-18 by 757814969). AC-916's guarantee is ZERO
 * cycles, and the AC-916 goal criterion stays STRICT (its corrected parser exits 1 on this tree):
 * this guard's job is to NAME and FAIL ON ANY NEW cycle, so a widening of the violation is red
 * here even while the known set is being paid down.
 *
 * ⛔ Adding an entry is the false green this file exists to prevent. The set shrinks when
 * `tasks/gap-routine-architecture-analysis-directory-cycle-src-root-report-cli-11-dirs` lands; the
 * reading becoming `[]` is a PASS (arm 1 is monotone in the fixing direction).
 */
export const KNOWN_DIRECTORY_SCCS = [
  [
    ".",
    "cli",
    "fan-in",
    "report",
    "serve",
    "serve/docs",
    "serve/feat",
    "serve/io",
    "serve/pages",
    "serve/store",
    "serve/view",
  ],
];

const sameSet = (a, b) => a.length === b.length && a.every((x) => b.includes(x));

/** Build a throwaway `<root>/packages/quay/src/...` fixture from `{ relPath: content }`. */
function makeFixture(t, files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "directory-cycle-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  return root;
}

// ── arm 1: the real tree ───────────────────────────────────────────────────────────────────────────

test("arm 1 — the real packages/quay/src reports NO UNKNOWN directory cycle (known SCC tracked by gap-routine-…-11-dirs)", () => {
  const r = analyzeDirectoryCycles(REPO_ROOT);
  assert.equal(r.instrumentFailure, false, "the parser read no cross-directory edges — instrument failure, not 0 cycles");
  assert.equal(r.evaluated, true);
  assert.ok(r.edges > 0, "a measured tree must have edges");
  const unknown = r.sccs.filter((scc) => !KNOWN_DIRECTORY_SCCS.some((known) => sameSet(known, scc)));
  assert.deepEqual(
    unknown,
    [],
    `NEW directory cycle(s) under ${SRC_REL}: ${JSON.stringify(unknown)} — read: ${JSON.stringify(r.sccs)}; ` +
      `known shrink-only set: ${JSON.stringify(KNOWN_DIRECTORY_SCCS)}`,
  );
});

test("arm 1b — the real walker SEES the 4 runtime .mjs primitives (and not the .d.mts decorations)", () => {
  // A reading of the PRODUCTION carrier, not a fixture (硬规则 4 推论三): the walker itself, pointed at
  // the real tree. Before this fix it returned only `.ts` and every one of these four was absent —
  // the exact coverage gap the routine finding names.
  const walked = walkSources(path.join(REPO_ROOT, SRC_REL)).map((abs) =>
    path.relative(REPO_ROOT, abs).split(path.sep).join("/"),
  );
  const witness = [
    "packages/quay/src/primitives/delivery-audit.mjs",
    "packages/quay/src/primitives/pty-frame.mjs",
    "packages/quay/src/primitives/session-liveness.mjs",
    "packages/quay/src/primitives/session-schema.mjs",
  ];
  const missing = witness.filter((p) => !walked.includes(p));
  assert.deepEqual(missing, [], `the walker skips runtime module(s): ${JSON.stringify(missing)}`);
  // Negative arm: a declaration file in the SAME directory must stay out — otherwise the fix traded a
  // blind spot for noise. Enumerated (硬规则 3), not a boolean over "some .d.mts happened to be there".
  const declarations = walked.filter((p) => /\.d\.(ts|mts|cts)$/.test(p));
  assert.deepEqual(declarations, [], `declaration file(s) entered the node set: ${JSON.stringify(declarations)}`);
});

test("arm 1c — the canonical reader SEES multi-line import statements on the REAL tree (the blind spot this task closes)", () => {
  const r = analyzeDirectoryCycles(REPO_ROOT);
  assert.equal(r.instrumentFailure, false);
  const witnesses = r.multiLineEdges.map((e) => `${e.file}:${e.line} ${e.from} -> ${e.to}`);
  // A per-line regex reads ZERO of these; naming them makes "the fix is on the production carrier,
  // not only on a fixture" (硬规则 4 推论三) a reading, not an assertion of intent.
  assert.ok(
    witnesses.length > 0,
    "the parser read ZERO cross-directory statements spanning lines — the line-wise blind spot is back",
  );
  assert.ok(
    witnesses.every((w) => /:\d+ /.test(w)),
    `multi-line witnesses must carry a statement line: ${JSON.stringify(witnesses.slice(0, 3))}`,
  );
});

// ── arm 2: the guard can go red ────────────────────────────────────────────────────────────────────

test("arm 2 — a synthetic two-directory cycle IS reported (the guard takes false)", (t) => {
  const root = makeFixture(t, {
    [`${SRC_REL}/alpha/index.ts`]: 'import { b } from "../beta/index.ts";\nexport const a = b;\n',
    [`${SRC_REL}/beta/index.ts`]: 'import { a } from "../alpha/index.ts";\nexport const b = a;\n',
  });
  const r = analyzeDirectoryCycles(root);
  assert.equal(r.evaluated, true);
  assert.equal(r.instrumentFailure, false);
  assert.deepEqual(r.sccs, [["alpha", "beta"]], `expected exactly the alpha↔beta SCC; got ${JSON.stringify(r.sccs)}`);
});

test("arm 2b — a same-directory import is NOT a cross-directory edge (no false cycle)", (t) => {
  const root = makeFixture(t, {
    [`${SRC_REL}/solo/one.ts`]: 'import { two } from "./two.ts";\nexport const one = two;\n',
    [`${SRC_REL}/solo/two.ts`]: "export const two = 1;\n",
  });
  const r = analyzeDirectoryCycles(root);
  // Zero CROSS-directory edges here — this fixture exists to prove the edge filter, so the reading
  // is the instrument-failure value (arm 3), NOT a silent "0 cycles".
  assert.equal(r.edges, 0);
  assert.equal(r.instrumentFailure, true);
  assert.deepEqual(r.sccs, []);
});

test("arm 2c — a cycle CLOSED THROUGH a .mjs module is reported (the walk must not skip .mjs)", (t) => {
  // alpha/index.ts → primitives/x.mjs → beta/index.ts → alpha/index.ts. The MIDDLE edge leaves the
  // `.mjs` file, so it exists only if the walker visits `.mjs`. While the walk was `/\.ts$/`-only the
  // graph held alpha→primitives and beta→alpha but no primitives→beta, so this fixture read
  // `evaluated:true, sccs:[]` — a silent green over a real three-directory cycle (硬规则 3b's exact
  // failure shape: a walker that measures less reports the same value as a clean tree).
  const root = makeFixture(t, {
    [`${SRC_REL}/alpha/index.ts`]: 'import { x } from "../primitives/x.mjs";\nexport const a = x;\n',
    [`${SRC_REL}/primitives/x.mjs`]: 'import { b } from "../beta/index.ts";\nexport const x = b;\n',
    [`${SRC_REL}/beta/index.ts`]: 'import { a } from "../alpha/index.ts";\nexport const b = a;\n',
  });
  const r = analyzeDirectoryCycles(root);
  assert.equal(r.evaluated, true);
  assert.equal(r.instrumentFailure, false);
  assert.deepEqual(
    r.sccs,
    [["alpha", "beta", "primitives"]],
    `expected the alpha→primitives→beta SCC; got ${JSON.stringify(r.sccs)} — a .mjs edge was dropped`,
  );
});

test("arm 2d — a MULTI-LINE import that closes a two-directory cycle IS reported (the blind spot this task closes)", (t) => {
  // The adversarial arm the finding asks for: arms 2/2b/2c only pin SINGLE-LINE imports. A per-line
  // parser reads this fixture as `evaluated:true, sccs:[]` (both statements' specifiers are on a
  // later line than the keyword) — the guard's false green, reproduced.
  const root = makeFixture(t, {
    [`${SRC_REL}/alpha/index.ts`]: 'import {\n  b1,\n  b2,\n} from "../beta/index.ts";\nexport const a = b1 + b2;\n',
    [`${SRC_REL}/beta/index.ts`]: 'import {\n  a1,\n} from "../alpha/index.ts";\nexport const b1 = a1;\nexport const b2 = 2;\n',
  });
  const r = analyzeDirectoryCycles(root);
  assert.equal(r.evaluated, true);
  assert.equal(r.instrumentFailure, false);
  assert.deepEqual(r.sccs, [["alpha", "beta"]], `expected the alpha↔beta SCC; got ${JSON.stringify(r.sccs)}`);
  assert.equal(r.multiLineEdges.length, 2, "both edges came from a brace form whose specifier is on a later line");
});

test("arm 2e — a multi-line NON-import block naming a path is NOT an edge (position, 硬规则 2)", (t) => {
  // Negative control for the wider parser: the string literal in alpha's function body must not
  // become an alpha→beta edge (it would close the cycle and make arm 2d's green meaningless).
  const root = makeFixture(t, {
    [`${SRC_REL}/alpha/index.ts`]: 'export function f() {\n  return "../beta/index.ts";\n}\nexport const a = f;\n',
    [`${SRC_REL}/beta/index.ts`]: 'import { a } from "../alpha/index.ts";\nexport const b = a;\n',
  });
  const r = analyzeDirectoryCycles(root);
  assert.equal(r.evaluated, true);
  assert.equal(r.edges, 1, `only beta -> alpha is a statement edge; got ${r.edges}`);
  assert.deepEqual(r.sccs, []);
});

// ── arm 3: "read nothing" ≠ "0 cycles" ────────────────────────────────────────────────────────────

test("arm 3 — ZERO parsed cross-directory edges is INSTRUMENT FAILURE, never '0 cycles'", (t) => {
  const root = makeFixture(t, {
    // File present, but only node builtins are imported: nothing in-src to connect.
    [`${SRC_REL}/only/index.ts`]: 'import fs from "node:fs";\nexport const x = fs;\n',
  });
  const r = analyzeDirectoryCycles(root);
  assert.equal(r.evaluated, false, "a parser that read nothing must not claim to have evaluated the tree");
  assert.equal(r.instrumentFailure, true);
  assert.deepEqual(r.sccs, [], "the empty list is not the verdict — instrumentFailure is");
});

test("a comment mentioning a path is not an edge (position judgment, 硬规则 2)", (t) => {
  const root = makeFixture(t, {
    [`${SRC_REL}/alpha/index.ts`]: '// import { b } from "../beta/index.ts";\nexport const a = 1;\n',
    [`${SRC_REL}/beta/index.ts`]: '/* import { a } from "../alpha/index.ts"; */\nimport fs from "node:fs";\nexport const b = fs;\n',
  });
  const r = analyzeDirectoryCycles(root);
  // Comment lines do not start with `import`/`export` as a statement ⇒ zero edges ⇒ instrument
  // failure. If comments were counted this would instead read an alpha↔beta cycle.
  assert.equal(r.instrumentFailure, true);
  assert.deepEqual(r.sccs, []);
});

// ── arm 4: the guard and the AC-916 criterion are ONE judgment ────────────────────────────────────

test("arm 4 — the AC-916 goal criterion reads the SAME tree (zero cycles ⇔ exit 0)", () => {
  // The finding's root cause was two copies of one blind predicate. This arm re-runs the LIVE
  // criterion from `goals/AC-916-*.md` (through the product's own frontmatter parser) and requires
  // it to agree with this guard on the SAME tree: exit 0 ⇔ no SCC, exit 1 ⇔ an SCC, exit 2 ⇔ the
  // criterion could not read the tree. ⛔ It never asserts a particular cycle count — the criterion
  // stays strict (0) while this guard tolerates the declared known set; they agree on "is there any".
  const goalsDir = path.join(REPO_ROOT, "goals");
  const records = fs.readdirSync(goalsDir).filter((f) => /^AC-916-.*\.md$/.test(f));
  assert.equal(records.length, 1, `expected exactly one AC-916 goal record; got ${JSON.stringify(records)}`);
  const { frontmatter } = parseFrontmatter(fs.readFileSync(path.join(goalsDir, records[0]), "utf8"));
  const criterion = frontmatter.criterion;
  assert.equal(typeof criterion, "string", "the AC-916 record carries no criterion string");
  assert.ok(criterion.trim().length > 0, "the AC-916 criterion is empty");

  const run = spawnSync("bash", ["-c", criterion], { cwd: REPO_ROOT, encoding: "utf8", timeout: 120_000 });
  assert.equal(run.error ?? null, null, `cannot execute the AC-916 criterion: ${run.error?.message}`);
  assert.ok(
    run.status === 0 || run.status === 1 || run.status === 2,
    `criterion did not settle a reading: exit ${run.status}; stderr=${(run.stderr ?? "").trim()}`,
  );

  const r = analyzeDirectoryCycles(REPO_ROOT);
  assert.equal(r.instrumentFailure, false);
  assert.equal(
    run.status === 0,
    r.sccs.length === 0,
    `guard and criterion disagree on ${SRC_REL}: criterion exit ${run.status} ` +
      `(stderr: ${(run.stderr ?? "").trim()}), guard sccs ${JSON.stringify(r.sccs)}`,
  );
});
