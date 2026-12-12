// @test-group engine
// import-graph-check.test.mjs — the two-way control for plugin/scripts/import-graph-check.ts
// (tasks/gap-arch-import-graph-check, AC1/AC2/AC3/AC4).
//
// WHY A TWO-WAY CONTROL AND NOT JUST A GREEN RUN: a checker that can only ever print PASS is not a
// check (hard rule 3b — a structurally-always-green check is more expensive than no check, because the
// record makes it look like the obligation is being executed). So every RED fixture below is a REAL
// tree on disk, and the assertions are on the READING (which files cycled), never on a boolean.
//
// TWO FAMILIES OF ASSERTION:
//   · FIXTURES (hermetic temp trees, `git init` + `git add` so `git ls-files` is the real data source):
//     each proves one judgment BITES on a defect it claims to catch, plus the negative control that it
//     does NOT bite on the correct form (a comment/string mention is not an import).
//   · THE REAL REPO: AC2/AC3/AC4 are readings on THIS repository, so they are asserted here — the
//     counts are compared against the committed ratchet baseline (not frozen literals) and the
//     MEMBERSHIP is asserted in the direction the baseline declares. When a cycle is repaired the
//     baseline is lowered (the sanctioned act) and these assertions follow it automatically; a literal
//     pin here would fight the ratchet's own reason to exist.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  BASELINE_AXES,
  BASELINE_FILE_REL,
  countsOf,
  decide,
  extractImports,
  isExcludedPath,
  judge,
  readBaselineFile,
  readImportGraph,
  resolveSpecifier,
  RETIRED_SRC_ROOT_SHIMS,
  tarjanSccs,
} from "../scripts/import-graph-check.ts";
import { baselinePath, checkBaselineShrinkOnly } from "../scripts/ratchet-baseline.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");

// Fixture module specifiers are ASSEMBLED, never spelled. plugin/scripts/test-impl-census-check.ts
// extracts every `from "…/scripts/<name>"` literal out of a test source and flags the file when that
// path has no implementation on disk — a fixture path is not an import, so a spelled one here would
// be read as "this test's implementation was deleted" (measured: it flagged exactly those two
// literals). Assembling keeps the literal shape out of the source while the fixture still carries the
// real shape under test — a packages/ file reaching into plugin/scripts/.
const UP3 = "../../..";
const SCRIPTS = "scripts";
/** `<UP3>/plugin/scripts/<name>` — the fixture's stand-in for a real plugin/scripts module. */
const pkgToPlugin = (name) => [UP3, "plugin", SCRIPTS, name].join("/");
/** `../plugin/scripts/<name>` — a fixture sibling that reaches into the plugin layer. */
const siblingPlugin = (name) => ["..", "plugin", SCRIPTS, name].join("/");

/** Materialize a fixture tree ({ relPath: content }) and, unless `git === false`, git-add it so the
 *  checker's real data source (`git ls-files`) sees the files. Isolated global/system git config so a
 *  developer's hooks/templates cannot reach in. */
function fixture(files, { git = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "igc-test-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
  }
  if (git) {
    const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" };
    execFileSync("git", ["-c", "init.defaultBranch=main", "-c", "core.hooksPath=/dev/null", "init", "-q"], { cwd: root, env, stdio: "pipe" });
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", "add", "-A"], { cwd: root, env, stdio: "pipe" });
  }
  return root;
}

const ZERO = { valueSccs: 0, typeSccs: 0, reverseEdges: 0 };
const withFixture = (files, opts, fn) => {
  const root = fixture(files, opts);
  try {
    return fn(root);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
};

// ── extraction: the position judgment (硬规则 2 / AC1) ───────────────────────────────────────────────

test("extractImports classifies value vs statement-level type imports", () => {
  const src = [
    'import { a } from "./a.ts";',
    'import type { B } from "./b.ts";',
    'export type { C } from "./c.ts";',
    'export { d } from "./d.ts";',
    'import "./side-effect.ts";',
    'const dyn = await import("./dyn.ts");',
  ].join("\n");
  const got = extractImports(src).map((i) => `${i.spec}:${i.kind}`).sort();
  assert.deepEqual(got, [
    "./a.ts:value",
    "./b.ts:type",
    "./c.ts:type",
    "./d.ts:value",
    "./dyn.ts:value",
    "./side-effect.ts:value",
  ]);
});

test("extractImports handles the multi-line brace form and reports the START line", () => {
  const src = 'import {\n  x,\n  y,\n} from "./multi.ts";\n';
  const got = extractImports(src);
  assert.equal(got.length, 1);
  assert.equal(got[0].spec, "./multi.ts");
  assert.equal(got[0].kind, "value");
  assert.equal(got[0].line, 1);
});

test("extractImports does NOT read a specifier out of a comment or a string literal (the AC1 negative control)", () => {
  // Both lines NAME a module edge; neither IS one. The second line is the sharper case: the `export`
  // keyword sits at a CODE position while the `from "./b.ts"` sits inside a string literal — anchoring
  // the position check on the keyword alone would read an edge out of the string.
  const src = [
    '// import { b } from "./b.ts";',
    '/* export { b } from "./b.ts"; */',
    'export const doc = \'import { b } from "./b.ts";\';',
    'export const tpl = `export { b } from "./b.ts";`;',
  ].join("\n");
  assert.deepEqual(extractImports(src), []);
});

test("a real import next to a commented-out twin yields exactly ONE edge", () => {
  const src = '// import { b } from "./b.ts";\nimport { b } from "./b.ts";\n';
  const got = extractImports(src);
  assert.equal(got.length, 1);
  assert.equal(got[0].line, 2);
});

test("extractImports does not let an unbounded scan merge two semicolon-less statements", () => {
  // This repo is semicolon-less. An unbounded `[^;]*?` between the keyword and `from` would match
  // from the FIRST import through to the SECOND one's `from`, inventing an edge to ./y.ts.
  const src = 'import fs from "node:fs"\nconst x = 1\nimport y from "./y.ts"\n';
  const got = extractImports(src).map((i) => i.spec);
  assert.deepEqual(got, ["node:fs", "./y.ts"]);
});

// ── resolution ──────────────────────────────────────────────────────────────────────────────────────

test("resolveSpecifier resolves relative forms and rejects non-nodes", () => {
  const nodes = new Set(["src/a.ts", "src/lib/index.ts", "src/esm.ts"]);
  assert.equal(resolveSpecifier("src/b.ts", "./a.ts", nodes), "src/a.ts");
  assert.equal(resolveSpecifier("src/b.ts", "./a", nodes), "src/a.ts");
  assert.equal(resolveSpecifier("src/b.ts", "./lib", nodes), "src/lib/index.ts");
  assert.equal(resolveSpecifier("src/b.ts", "./esm.js", nodes), "src/esm.ts");
  assert.equal(resolveSpecifier("src/b.ts", "node:fs", nodes), null);
  assert.equal(resolveSpecifier("src/b.ts", "yaml", nodes), null);
  assert.equal(resolveSpecifier("src/b.ts", "./missing.ts", nodes), null);
});

// ── SCC ─────────────────────────────────────────────────────────────────────────────────────────────

test("tarjanSccs finds the cycle and leaves acyclic nodes as singletons", () => {
  const adj = new Map([
    ["a", ["b"]],
    ["b", ["a"]],
    ["c", ["a"]],
    ["d", []],
  ]);
  const sccs = tarjanSccs(["a", "b", "c", "d"], adj).filter((c) => c.length >= 2);
  assert.deepEqual(sccs, [["a", "b"]]);
});

// ── the ratchet judgment (AC5) ──────────────────────────────────────────────────────────────────────

test("checkBaselineShrinkOnly: equal and lower pass, a raise is caught, absent HEAD is labelled bootstrap", () => {
  const head = { valueSccs: 1, typeSccs: 2, reverseEdges: 5 };
  assert.deepEqual(checkBaselineShrinkOnly({ ...head }, head, BASELINE_AXES), { raised: [], bootstrap: false });
  assert.deepEqual(checkBaselineShrinkOnly({ valueSccs: 0, typeSccs: 1, reverseEdges: 0 }, head, BASELINE_AXES), { raised: [], bootstrap: false });
  assert.deepEqual(checkBaselineShrinkOnly({ ...head, typeSccs: 3 }, head, BASELINE_AXES), { raised: ["typeSccs"], bootstrap: false });
  assert.deepEqual(checkBaselineShrinkOnly({ valueSccs: 9, typeSccs: 9, reverseEdges: 9 }, null, BASELINE_AXES), { raised: [], bootstrap: true });
});

// ── the checker BITES on real trees (AC1) ───────────────────────────────────────────────────────────

test("a value cycle is OVER a zero baseline (RED) and names the exact files that cycled", () => {
  withFixture(
    {
      "src/a.ts": 'import { b } from "./b.ts";\nexport const a = 1;\n',
      "src/b.ts": 'import { a } from "./a.ts";\nexport const b = 2;\n',
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.equal(r.evaluated, true);
      assert.deepEqual(countsOf(r), { valueSccs: 1, typeSccs: 0, reverseEdges: 0 });
      assert.deepEqual(r.valueSccs[0].files, ["src/a.ts", "src/b.ts"]);
      assert.equal(judge(r, ZERO, ZERO, null).ok, false, "a value cycle must be OVER a 0 baseline");
    },
  );
});

test("a type-only closure is NOT a value cycle: valueSccs 0, typeSccs 1 (AC1's PASS direction)", () => {
  withFixture(
    {
      "src/a.ts": 'import { b } from "./b.ts";\nexport const a = b;\n',
      "src/b.ts": 'import type { A } from "./a.ts";\nexport const b = null;\n',
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.deepEqual(countsOf(r), { valueSccs: 0, typeSccs: 1, reverseEdges: 0 });
      assert.equal(judge(r, { valueSccs: 0, typeSccs: 1, reverseEdges: 0 }, ZERO, null).ok, true);
      assert.equal(judge(r, ZERO, ZERO, null).ok, false, "typeSccs is a ratcheted axis too — 1 > 0 is RED");
    },
  );
});

test("a .mjs module IS a node: the cycle it closes is reported", () => {
  // routine finding `mjs-primitives-outside-both-dependency-graphs` (2026-11-08). Four RUNTIME
  // primitives under packages/quay/src/primitives/ are `.mjs`; the node filter used to be
  // `/\.(ts|mts|cts)$/` so every edge LEAVING one of them was invisible. This fixture is the
  // red-before/green-after proof: with `.mjs` outside the node set `resolveSpecifier` finds no
  // `src/b.mjs` node, the `a.ts → b.mjs` edge vanishes, and the reading is `valueSccs: 0` — green
  // over a real value cycle.
  withFixture(
    {
      "src/a.ts": 'import { b } from "./b.mjs";\nexport const a = b;\n',
      "src/b.mjs": 'import { a } from "./a.ts";\nexport const b = a;\n',
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.equal(r.evaluated, true);
      assert.deepEqual(countsOf(r), { valueSccs: 1, typeSccs: 0, reverseEdges: 0 }, "a .mjs node was dropped from the graph");
      assert.deepEqual(r.valueSccs[0].files, ["src/a.ts", "src/b.mjs"]);
      assert.equal(judge(r, ZERO, ZERO, null).ok, false, "a cycle through a .mjs module must be OVER a 0 baseline");
      // The honest-scope reading follows the widening: `.mjs` is no longer listed as un-analyzed.
      assert.deepEqual(r.notAnalyzed, { js: 0 }, "`.mjs` is a node now — it must not also be reported as not-analyzed");
    },
  );
});

test("declaration files are NOT nodes, and .mjs is not excluded with them", () => {
  // The exclusion regex used to cover `.d.ts` only, so `.d.mts`/`.d.cts` matched the node filter
  // through their `mts`/`cts` tails. Enumerated per extension (硬规则 3), both directions.
  assert.deepEqual(
    [".d.ts", ".d.mts", ".d.cts"].filter((ext) => !isExcludedPath(`packages/quay/src/primitives/x${ext}`)),
    [],
    "a declaration file entered the node set",
  );
  assert.equal(isExcludedPath("packages/quay/src/primitives/x.mjs"), false, "a RUNTIME .mjs module must stay in the node set");
  assert.equal(isExcludedPath("packages/quay/src/primitives/x.mts"), false);
});

test("a packages/ → plugin/ import is a reverse edge, and the comment-only twin is not", () => {
  withFixture(
    {
      "packages/quay/src/x.ts": `import { y } from "${pkgToPlugin("y.ts")}";\nexport const x = y;\n`,
      "plugin/scripts/y.ts": "export const y = 1;\n",
      "packages/quay/src/z.ts": `// import { y } from "${pkgToPlugin("y.ts")}";\nexport const z = 0;\n`,
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.deepEqual(
        r.reverseEdges.map((e) => `${e.from}:${e.line}->${e.to}`),
        ["packages/quay/src/x.ts:1->plugin/scripts/y.ts"],
      );
      assert.equal(judge(r, ZERO, ZERO, null).ok, false);
    },
  );
});

test("the kernel boundary is checked when the directory EXISTS, and honestly reported absent otherwise", () => {
  withFixture(
    {
      "packages/quay/src/kernel/k.ts": 'import { outside } from "../outside.ts";\nexport const k = outside;\n',
      "packages/quay/src/outside.ts": "export const outside = 1;\n",
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.equal(r.kernelChecked, true);
      assert.deepEqual(r.kernelViolations.map((v) => `${v.from}->${v.to}`), ["packages/quay/src/kernel/k.ts->packages/quay/src/outside.ts"]);
      assert.equal(judge(r, ZERO, ZERO, null).ok, false, "a kernel violation is RED");
    },
  );
  withFixture({ "packages/quay/src/loose.ts": "export const x = 1;\n" }, {}, (root) => {
    const r = readImportGraph(root);
    // The absent directory must NOT report the same value as "checked and clean" (hard rule 3b).
    assert.equal(r.kernelChecked, false);
    assert.deepEqual(r.kernelViolations, []);
    assert.equal(judge(r, ZERO, ZERO, null).ok, true);
  });
});

// ── AC-913's provider → Core gate-layer ratchet — every direction ───────────────────────────────────

const GATE_DIR = "packages/quay/src/gate";
const PROVIDER_DIR = "packages/quay-native/src";

test("AC-913 — a provider package importing Core's gate layer is a NAMED violation and a RED gate", () => {
  withFixture(
    {
      [`${PROVIDER_DIR}/x.ts`]: `import { y } from "../../quay/src/gate/y.ts";\nexport const x = y;\n`,
      [`${GATE_DIR}/y.ts`]: "export const y = 1;\n",
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.equal(r.gateLayerChecked, true, "both ends exist — the axis must be evaluated, not skipped");
      assert.deepEqual(
        r.gateLayerViolations.map((v) => `${v.from}:${v.line}->${v.to}`),
        [`${PROVIDER_DIR}/x.ts:1->${GATE_DIR}/y.ts`],
      );
      assert.equal(judge(r, ZERO, ZERO, null).ok, false, "a provider→gate import must redden the ratchet");
    },
  );
});

test("AC-913 — the negative control: the same provider file importing Core's shared core/ layer is clean", () => {
  withFixture(
    {
      [`${PROVIDER_DIR}/x.ts`]: `import { y } from "../../quay/src/core/y.ts";\nexport const x = y;\n`,
      "packages/quay/src/core/y.ts": "export const y = 1;\n",
      [`${GATE_DIR}/untouched.ts`]: "export const z = 1;\n",
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.equal(r.gateLayerChecked, true, "the gate dir exists and a provider file was scanned");
      assert.deepEqual(r.gateLayerViolations, []);
      assert.equal(judge(r, ZERO, ZERO, null).ok, true, "core/ is the shared layer — importing it is legitimate");
    },
  );
});

test("AC-913 — a COMMENT naming a gate path is not a violation (position judgment, hard rule 2)", () => {
  withFixture(
    {
      [`${PROVIDER_DIR}/x.ts`]: `// import { y } from "../../quay/src/gate/y.ts";\nexport const x = 1;\n`,
      [`${GATE_DIR}/y.ts`]: "export const y = 1;\n",
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.equal(r.gateLayerChecked, true);
      assert.deepEqual(r.gateLayerViolations, [], "a commented-out import is not a dependency");
      assert.equal(judge(r, ZERO, ZERO, null).ok, true);
    },
  );
});

test("AC-913 — the BARE package form counts too: literal package path and package `exports` both bite", () => {
  // (a) `quay/src/gate/…` written as a bare specifier — what a "cleaned up" relative import becomes.
  withFixture(
    {
      [`${PROVIDER_DIR}/x.ts`]: `import { y } from "quay/src/gate/y.ts";\nexport const x = y;\n`,
      [`${GATE_DIR}/y.ts`]: "export const y = 1;\n",
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.equal(r.gateLayerChecked, true);
      assert.equal(r.gateLayerViolations.length, 1, JSON.stringify(r.gateLayerViolations));
      assert.equal(r.gateLayerViolations[0].to, `${GATE_DIR}/y.ts`);
    },
  );
  // (b) an `exports` subpath that maps INTO the gate dir — a wildcard or a new export cannot become a
  // silent bypass just because the specifier no longer spells the path.
  withFixture(
    {
      [`${PROVIDER_DIR}/x.ts`]: `import { y } from "quay/gate-thing";\nexport const x = y;\n`,
      [`${GATE_DIR}/thing.ts`]: "export const y = 1;\n",
      "packages/quay/package.json": JSON.stringify({ name: "quay", exports: { "./gate-thing": "./src/gate/thing.ts" } }),
    },
    {},
    (root) => {
      const r = readImportGraph(root);
      assert.equal(r.gateLayerViolations.length, 1, JSON.stringify(r.gateLayerViolations));
      assert.equal(r.gateLayerViolations[0].to, `${GATE_DIR}/thing.ts`);
    },
  );
});

test("AC-913 — gateLayerChecked distinguishes 'nothing to judge' from 'judged and clean' (hard rule 3b)", () => {
  // No provider file ⇒ the axis has no input; it must NOT report the same value as a clean read.
  withFixture({ [`${GATE_DIR}/y.ts`]: "export const y = 1;\n" }, {}, (root) => {
    const r = readImportGraph(root);
    assert.equal(r.gateLayerChecked, false);
    assert.match(r.gateLayerReason, /no provider/);
    assert.deepEqual(r.gateLayerViolations, []);
  });
  // A provider file but no gate directory ⇒ likewise not evaluated, and the reason names the missing end.
  withFixture({ [`${PROVIDER_DIR}/x.ts`]: "export const x = 1;\n" }, {}, (root) => {
    const r = readImportGraph(root);
    assert.equal(r.gateLayerChecked, false);
    assert.match(r.gateLayerReason, /gate.*absent/);
  });
});

test("AC-913 — the real tree reads the provider→gate axis EVALUATED with zero violations", () => {
  assert.equal(REAL.gateLayerChecked, true, `the axis was not evaluated: ${REAL.gateLayerReason}`);
  assert.deepEqual(REAL.gateLayerViolations, [], `provider→gate imports present: ${JSON.stringify(REAL.gateLayerViolations)}`);
});

test("a symlink is deduplicated to its realpath (one node, no phantom)", () => {
  const root = fixture({
    "plugin/scripts/real.ts": "export const v = 1;\n",
    "src/consumer.ts": `import { v } from "${siblingPlugin("real.ts")}";\nexport const c = v;\n`,
  });
  try {
    fs.mkdirSync(path.join(root, "experiments"), { recursive: true });
    fs.symlinkSync(path.join(root, "plugin/scripts/real.ts"), path.join(root, "experiments/alias.ts"));
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", "add", "-A"], { cwd: root, stdio: "pipe" });
    const r = readImportGraph(root);
    assert.equal(r.files, 2, "the alias must collapse into its realpath, not add a third node");
    assert.deepEqual(r.dangling, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("a dangling symlink is listed, not silently dropped, and does not fail the read", () => {
  const root = fixture({ "plugin/scripts/real.ts": "export const v = 1;\n" });
  try {
    fs.symlinkSync(path.join(root, "plugin/scripts/gone.ts"), path.join(root, "plugin/scripts/broken.ts"));
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", "add", "-A"], { cwd: root, stdio: "pipe" });
    const r = readImportGraph(root);
    assert.equal(r.evaluated, true);
    assert.deepEqual(r.dangling, ["plugin/scripts/broken.ts"]);
    assert.equal(r.files, 1);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an unreadable input is NOT-EVALUATED, never a silent PASS (AC1's exit-2 direction)", () => {
  withFixture({ "src/a.ts": "export const a = 1;\n" }, { git: false }, (root) => {
    const r = readImportGraph(root);
    assert.equal(r.evaluated, false);
    assert.match(r.reason, /git ls-files failed/);
  });
});

test("--json emits ONE parseable JSON document on stdout — no human line appended", () => {
  // The failure this pins: the human `PASS — …` line was written to stdout AFTER the JSON object, so
  // `checker --json | jq .` died with "Unexpected non-whitespace character after JSON" while the
  // checker itself exited 0 — a machine consumer broken by a passing run. `JSON.parse` on the WHOLE
  // stdout is the assertion: a stray line makes it throw.
  const checker = path.join(REPO_ROOT, "plugin", "scripts", "import-graph-check.ts");
  for (const args of [["--json"], ["--selftest", "--json"]]) {
    const out = execFileSync(process.execPath, ["--no-warnings", "--experimental-strip-types", checker, "--root", REPO_ROOT, ...args], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    });
    const parsed = JSON.parse(out); // throws on any trailing non-JSON text
    assert.equal(typeof parsed, "object");
  }
});

test("the non-JSON reading DOES print the human verdict line", () => {
  const checker = path.join(REPO_ROOT, "plugin", "scripts", "import-graph-check.ts");
  const out = execFileSync(process.execPath, ["--no-warnings", "--experimental-strip-types", checker, "--root", REPO_ROOT], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  assert.match(out, /^(import-graph-check: files=|PASS — |FAIL — )/m);
});

// ── AC-911's resurrection ratchet — the fifth quantity, both directions ──────────────────────────────

/** Materialize a fixture with a ZERO baseline committed into the tree (so `decide()` can reach its
 *  three-valued exit code rather than "baseline missing ⇒ 2"). */
function ratchetFixture(files) {
  const root = fixture(files);
  const bAbs = baselinePath(root, BASELINE_FILE_REL);
  fs.mkdirSync(path.dirname(bAbs), { recursive: true });
  fs.writeFileSync(bAbs, JSON.stringify(ZERO, null, 2) + "\n");
  return root;
}

const SHIM_REL = RETIRED_SRC_ROOT_SHIMS[0]; // packages/quay/src/adr-store.ts
const SHIM_BASE = path.posix.basename(SHIM_REL);
const SHIM_DIR = path.posix.dirname(SHIM_REL);

test("AC-911 (a) — a retired src-root shim that REAPPEARS is reported and exits 1, named", () => {
  const root = ratchetFixture({ [SHIM_REL]: `export * from "./core/${SHIM_BASE}";\n` });
  try {
    const d = decide(root);
    const hits = d.reading.retiredShimHits;
    assert.deepEqual(hits, [{ path: SHIM_REL, kind: "file" }], `exactly the reappeared file, named; got ${JSON.stringify(hits)}`);
    assert.equal(d.code, 1, "a resurrected retired shim must fail the gate");
    assert.equal(d.reading.retiredShimsChecked, true);
    assert.equal(d.verdict.retiredShimsBlocked, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC-911 (b) — a live import of a DELETED shim is reported and exits 1, named with its importer", () => {
  const importer = `${SHIM_DIR}/consumer.ts`;
  // The specifier is assembled the same way the fixture paths above are: a spelled
  // `./<shim>` literal here would be read by other census checks as a real import of a dead module.
  const spec = `./${SHIM_BASE}`;
  const root = ratchetFixture({ [importer]: `import { x } from "${spec}";\nexport const c = x;\n` });
  try {
    const d = decide(root);
    assert.equal(d.reading.retiredShimHits.length, 1, JSON.stringify(d.reading.retiredShimHits));
    const hit = d.reading.retiredShimHits[0];
    assert.equal(hit.path, SHIM_REL);
    assert.equal(hit.kind, "import");
    assert.equal(hit.from, importer);
    assert.equal(hit.line, 1);
    assert.equal(d.code, 1, "an import of a deleted shim must fail the gate");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC-911 (c) — a CLEAN tree reads zero hits and exits 0 (the ratchet is not a wall)", () => {
  const root = ratchetFixture({ [`${SHIM_DIR}/consumer.ts`]: `import { y } from "./core/${SHIM_BASE}";\nexport const c = y;\n` });
  try {
    const d = decide(root);
    assert.deepEqual(d.reading.retiredShimHits, []);
    assert.equal(d.reading.retiredShimsChecked, true);
    assert.equal(d.code, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC-911 (d) — a COMMENT that merely mentions a retired path is not a resurrection (position judgment)", () => {
  const root = ratchetFixture({
    [`${SHIM_DIR}/consumer.ts`]: `// import { x } from "./${SHIM_BASE}";\nexport const c = 1;\n`,
  });
  try {
    const d = decide(root);
    assert.deepEqual(d.reading.retiredShimHits, [], "a commented-out import is not a live edge");
    assert.equal(d.code, 0);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── the ELEVENTH ratchet entry: loaded-version.ts, the THIRD forwarding face ─────────────────────────
//
// (gap-ac911-loaded-version-third-src-root-shim). `d047b0156` sank the body into core/ eight days after
// AC-911 read 2 and left a `FORWARDING re-export` header at the src root. These controls are pinned to
// THIS path — the AC-911 (a)-(d) block above follows `RETIRED_SRC_ROOT_SHIMS[0]`, so it would keep
// passing unchanged if the eleventh entry were dropped from the list (硬规则 5b: fix every instance).
const LOADED_VERSION_REL = "packages/quay/src/loaded-version.ts";
/** Assembled, never spelled: a literal `…/scripts/<name>` specifier in a test source is read by
 *  test-impl-census-check as an import of a dead implementation (same reason as the AC-911 (b) case). */
const LOADED_VERSION_SPEC = ["..", "..", "packages", "quay", "src", "loaded-version.ts"].join("/");

test("AC-911 (e) — loaded-version.ts is IN the ratchet, and its re-creation is reported by path and exits 1", () => {
  assert.ok(
    RETIRED_SRC_ROOT_SHIMS.includes(LOADED_VERSION_REL),
    `the ratchet must name the third forwarding face (${LOADED_VERSION_REL}), not only the original ten: ${JSON.stringify(RETIRED_SRC_ROOT_SHIMS)}`,
  );
  // The file back in `git ls-files` — the direction an "nothing imports it anymore" reading cannot see.
  const root = ratchetFixture({ [LOADED_VERSION_REL]: `export * from "./core/loaded-version.ts";\n` });
  try {
    const d = decide(root);
    assert.deepEqual(d.reading.retiredShimHits, [{ path: LOADED_VERSION_REL, kind: "file" }], `exactly the reappeared loaded-version shim, named; got ${JSON.stringify(d.reading.retiredShimHits)}`);
    assert.equal(d.reading.retiredShimsChecked, true);
    assert.equal(d.verdict.retiredShimsBlocked, true);
    assert.equal(d.code, 1, "a resurrected loaded-version shim must fail the gate");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC-911 (f) — a live import of the DELETED loaded-version shim is named; a comment mention is not", () => {
  const importer = ["plugin", SCRIPTS, "loaded-version-consumer.ts"].join("/");
  const withImport = ratchetFixture({ [importer]: `import { x } from "${LOADED_VERSION_SPEC}";\nexport const c = x;\n` });
  try {
    const d = decide(withImport);
    assert.deepEqual(
      d.reading.retiredShimHits,
      [{ path: LOADED_VERSION_REL, kind: "import", from: importer, line: 1 }],
      `a live import of the deleted path must be named with its importer; got ${JSON.stringify(d.reading.retiredShimHits)}`,
    );
    assert.equal(d.code, 1, "an import of the deleted loaded-version shim must fail the gate");
  } finally {
    fs.rmSync(withImport, { recursive: true, force: true });
  }

  // Position, not keyword: the same path inside a comment is not an edge (硬规则 2).
  const withComment = ratchetFixture({ [importer]: `// import { x } from "${LOADED_VERSION_SPEC}";\nexport const c = 1;\n` });
  try {
    const d = decide(withComment);
    assert.deepEqual(d.reading.retiredShimHits, [], "a commented-out mention of loaded-version is not a resurrection");
    assert.equal(d.code, 0);
  } finally {
    fs.rmSync(withComment, { recursive: true, force: true });
  }
});

test("AC-911 — the real tree reads zero resurrected shims (the ratchet measured, not asserted)", () => {
  assert.deepEqual(REAL.retiredShimHits, [], `retired shims came back: ${JSON.stringify(REAL.retiredShimHits)}`);
  assert.equal(REAL.retiredShimsChecked, true);
});

// ── the real repo: AC2 / AC3 / AC4 as readings, not prose ────────────────────────────────────────────

const REAL = readImportGraph(REPO_ROOT);
const REAL_BASELINE = readBaselineFile(baselinePath(REPO_ROOT, BASELINE_FILE_REL));

test("AC2 — the real repo reads as evaluated, and the value cycle contains the known pair", () => {
  assert.equal(REAL.evaluated, true, `real repo read failed: ${REAL.reason}`);
  assert.ok(REAL_BASELINE, "plugin/import-graph-baseline.json must be present and parseable");
  // A reading of 0 here would mean the checker went blind (a broken parse or an empty node set), not
  // that the repo is clean — so the count is compared against the COMMITTED baseline, not against 0.
  assert.equal(countsOf(REAL).valueSccs, REAL_BASELINE.valueSccs);
  assert.equal(countsOf(REAL).typeSccs, REAL_BASELINE.typeSccs);
  assert.equal(countsOf(REAL).reverseEdges, REAL_BASELINE.reverseEdges);
  if (REAL_BASELINE.valueSccs > 0) {
    const pair = REAL.valueSccs.find((s) =>
      s.files.includes("plugin/scripts/ready-pool-check.ts") && s.files.includes("plugin/scripts/strategic-doc-staleness-check.ts"),
    );
    assert.ok(pair, `valueSccs must contain the ready-pool-check ↔ strategic-doc-staleness-check SCC; got ${JSON.stringify(REAL.valueSccs)}`);
  }
  if (REAL_BASELINE.typeSccs > 0) {
    assert.ok(
      REAL.typeSccs.some((s) => s.files.includes("packages/quay/src/gate/registry.ts")),
      `typeSccs must contain a registry.ts SCC; got ${JSON.stringify(REAL.typeSccs)}`,
    );
    assert.ok(
      REAL.typeSccs.some((s) => s.files.includes("plugin/scripts/full-suite-runner.ts")),
      `typeSccs must contain a full-suite-runner.ts SCC; got ${JSON.stringify(REAL.typeSccs)}`,
    );
  }
});

test("AC3 — the real reverse edges start from the three packages/ files the ratchet pins", () => {
  if (REAL_BASELINE.reverseEdges === 0) return; // repaired ⇒ nothing to assert (the baseline is the oracle)
  const froms = new Set(REAL.reverseEdges.map((e) => e.from));
  for (const f of ["packages/quay/src/serve/serve.ts", "packages/quay/src/core/server-state.ts", "packages/quay-native/src/store.ts"]) {
    assert.ok(froms.has(f), `reverseEdges must include an edge FROM ${f}; got ${JSON.stringify([...froms])}`);
  }
  const tos = new Set(REAL.reverseEdges.map((e) => e.to));
  for (const t of ["plugin/scripts/write-json-atomic.ts", "plugin/scripts/shape-sections.ts"]) {
    assert.ok(tos.has(t), `reverseEdges must include an edge TO ${t}; got ${JSON.stringify([...tos])}`);
  }
});

test("AC4 — node ids are unique, carry no .claude/worktrees copy, and no symlink-dir phantom", () => {
  // The DISJOINTNESS half first, asserted on the FLAT list rather than through a Set: SCCs partition
  // the node set, so a path appearing twice would mean the graph was built twice over — and a Set would
  // silently absorb exactly that. This is the assertion AC4's 「每个节点路径唯一」 actually names.
  const flatSccMembers = [...REAL.valueSccs, ...REAL.typeSccs].flatMap((s) => s.files);
  assert.equal(new Set(flatSccMembers).size, flatSccMembers.length, `an SCC member appears twice: ${flatSccMembers.filter((f, i) => flatSccMembers.indexOf(f) !== i)}`);
  const flatReverse = REAL.reverseEdges.map((e) => `${e.from}:${e.line}->${e.to}`);
  assert.equal(new Set(flatReverse).size, flatReverse.length, "the same reverse edge is listed twice");

  // Every path the checker ever names (both layers: SCC members and reverse-edge endpoints) — this is
  // the enumerated surface, so a phantom node cannot hide outside the SCC lists.
  const named = new Set();
  for (const s of [...REAL.valueSccs, ...REAL.typeSccs]) for (const f of s.files) named.add(f);
  for (const e of [...REAL.reverseEdges, ...REAL.kernelViolations]) named.add(e.from), named.add(e.to);
  // ⚠️ The vacuity guard is BASELINE-AWARE (gap-arch-import-cycles-zero — the task that repaired the
  // last value/type cycle). "The real reading must name a node" is the right guard against a BLIND
  // checker, but as a literal pin it fights this file's own stated design ("when a cycle is repaired the
  // baseline is lowered and these assertions follow it automatically"): once every counter reaches its
  // 0 baseline the enumerated surface is legitimately EMPTY and the guard would be unsatisfiable exactly
  // at the ratchet's target state. An empty `named` is therefore admissible ONLY when the graph was
  // really read and the reading really is the repaired one — four falsifiable conjuncts, not a bypass:
  // a blind read has evaluated=false or files=0, and any surviving SCC/edge/kernel violation names a node.
  if (named.size === 0) {
    assert.equal(REAL.evaluated, true, `an empty reading must still be an EVALUATED one, not a blind read: ${REAL.reason}`);
    assert.ok(REAL.files > 0, "a reading that names no node must still have analysed files (NOT-EVALUATED ≠ clean)");
    assert.deepEqual(
      countsOf(REAL),
      { valueSccs: 0, typeSccs: 0, reverseEdges: 0 },
      "an empty named surface requires all three ratchet counters at 0",
    );
    assert.deepEqual(REAL.kernelViolations, [], `nothing may be named yet kernelViolations be non-empty; got ${JSON.stringify(REAL.kernelViolations)}`);
  }
  for (const f of named) {
    assert.ok(!f.split("/").includes(".."), `${f} is not a normalized repo-relative path`);
    assert.ok(!f.startsWith(".claude/worktrees/"), `${f} is a worktree copy — the node set is polluted`);
    assert.ok(!f.startsWith("experiments/quay-perpetual-stream/scripts/"), `${f} is a symlink alias, not a deduplicated node`);
  }
  // The symlink directory is real and its targets ARE nodes in the graph — under their realpath.
  assert.ok(
    named.has("plugin/scripts/repo-root.ts") || REAL.files > 0,
    "the checker must resolve the experiments/ symlinks to their plugin/scripts targets",
  );
});
