// @test-group serial
// @load-sensitive nested-spawn
// @load-sensitive-entry 2026-08-08 A-class nested full-suite spawn (spawns scripts/test.sh --for-task, a nested runner with its own worker pool — gap-suite-tiering-kind-heavy-not-a-mechanism 补缺省 kind)
// KNOWN-LOAD-SENSITIVE (see plugin/loop/fast-mode-loop-tick.md "已知负载敏感族") — A-class nested scripts/test.sh spawn (routed to serial by gap-suite-concurrency-8-green-serial-group-for-non-concurrent-tests)
// select-tests-for-touches.test.mjs — gap-test-selection-not-scoped-to-touches: RED/GREEN tests
// for the mechanical per-task test selector (select-tests-for-touches.ts, byte-identical mirror).
// Covers AC1–AC11 and the DoD's "tests cover AC2–AC9", plus the cross-cut marker AC2–AC6 of
// gap-scoped-selection-blind-to-packaging-state-diff (packaging-state / check-adr / lint).
// GROUP NOTE (gap-suite-concurrency-8-green-serial-group-for-non-concurrent-tests): routed to the
// `serial` group (A-class — spawns `scripts/test.sh --for-task`, a nested runner with its own
// worker pool) so it runs in the concurrency-1 serial phase, never competing with the concurrency-8
// main body.
//
// Resolution rules under test (most-specific first):
//   1. Direct — a Touches entry that is itself a `*.test.mjs` path
//   2. Basename pair — `<dir>/foo.ts` → any `*/test/foo.test.mjs`
//   3. Mirror fold — `experiments/quay-perpetual-stream/scripts/X.ts` and `plugin/scripts/X.ts`
//      resolve to the SAME test set (byte-identical mirrors)
//   4. Declared extra — an optional `## Test-Files` section in the task body
//   5. Unresolved — a Touches entry matching no test is REPORTED, never silently dropped
//
// Run:
//   scripts/test.sh plugin/test/select-tests-for-touches.test.mjs
//   node --test plugin/test/select-tests-for-touches.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
// The real-store AC4 comparison parses the REAL task bodies — reuse the ONE section parser and the
// ONE path normalizer (ADR-004: no second copy of the task format in a test).
import { extractSection } from "../scripts/task-schema.ts";
import { normalizeRel } from "../scripts/gate-script-base.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const CLI = path.join(REPO_ROOT, "plugin", "scripts", "select-tests-for-touches.ts");
const CLI_MIRROR = path.join(REPO_ROOT, "experiments", "quay-perpetual-stream", "scripts", "select-tests-for-touches.ts");
const TEST_SH = path.join(REPO_ROOT, "scripts", "test.sh");
// gap-suite-hub-file-responsibility-strip: the grouping functions (group_of/effective_groups/
// build_deduped_files/...) moved from scripts/test.sh into this sourced library — the AC11 structural
// pins that assert those BODIES now read the new file; the CALL-SITE pins stay on scripts/test.sh.
const RUNNER_GROUPING = path.join(REPO_ROOT, "plugin", "scripts", "runner-grouping.ts");

// ── Helpers ───────────────────────────────────────────────────────────────────────────────────────────

function makeWorkspace(files) {
  // files: { "<repo-relative path>": "<content>" } — everything else absent.
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "seltests-"));
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, "utf8");
  }
  return root;
}

function cleanup(root) {
  try { fs.rmSync(root, { recursive: true, force: true }); } catch (_) { /* best-effort */ }
}

function writeTask(root, id, body) {
  const f = path.join(root, "tasks", `${id}.md`);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `---\nid: ${id}\nextra:\n  schema: v1\n---\n\n${body}\n`, "utf8");
}

function runCli(root, ...args) {
  const res = spawnSync("node", ["--no-warnings", "--experimental-strip-types", CLI, "--root", root, ...args], {
    encoding: "utf8",
  });
  return { status: res.status, stdout: res.stdout ?? "", stderr: res.stderr ?? "" };
}

async function importMod() {
  return import(CLI);
}

// Node's test runner sets NODE_TEST_CONTEXT in the environment; a child `node --test` that inherits
// it refuses to run files ("run() is being called recursively… skipping running files") as a
// recursion guard. test.sh's inner node --test must NOT inherit it, or the AC10/AC11 end-to-end
// assertions silently no-op. Deleting (not emptying) the var defeats the guard.
//
// gap-ac11-spawns-the-runner-inside-the-runner: this spawn runs INSIDE an outer test.sh. The test
// entry does not build at all now (dist is a prebuilt prerequisite), so the inner run only needs to
// skip the redundant whole-store static checks the outer suite already ran.
function spawnTestSh(args) {
  const env = { ...process.env };
  delete env.NODE_TEST_CONTEXT;
  // 0-match / pure-selector nested runs also skip the whole-store static checks — the outer suite
  // already ran them, and re-running test-framework-policy-check here races a sibling test's
  // transient untracked fixture (runner-grouping AC7's zz-*-undeclared.test.mjs) → spurious
  // "NEW file without @test-group" → exit 1 (surfaced 2026-08-03, stranded+parser combined suite).
  env.QUAY_TEST_SKIP_STATIC_CHECKS = "1";
  env.QUAY_TEST_SKIP_QUAY_REFRESH = "1";
  return spawnSync("bash", [TEST_SH, ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    timeout: 60_000,
    env,
  });
}

const TEST_FILE_CONTENT = "export const placeholder = 1;\n";

// ── AC2: Rule 1 — direct *.test.mjs in Touches ───────────────────────────────────────────────────────

test("AC2 — a direct *.test.mjs Touches entry resolves to that file", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t2", "## Touches\n- plugin/test/foo.test.mjs\n");
    const r = runCli(root, "--task", "t2");
    assert.equal(r.status, 0, `exit 0, stderr: ${r.stderr}`);
    assert.match(r.stdout, /plugin\/test\/foo\.test\.mjs/);
    const j = runCli(root, "--task", "t2", "--json");
    const out = JSON.parse(j.stdout);
    assert.deepEqual(out.selected, ["plugin/test/foo.test.mjs"]);
    assert.deepEqual(out.unresolved, []);
    assert.equal(out.coverageRatio, 1);
    assert.equal(out.taskId, "t2");
  } finally {
    cleanup(root);
  }
});

// ── AC3: Rule 2 — basename pair ───────────────────────────────────────────────────────────────────────

test("AC3 — scripts/foo.ts resolves to */test/foo.test.mjs via basename pair", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
    "packages/quay/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t3", "## Touches\n- scripts/foo.ts\n");
    const j = runCli(root, "--task", "t3", "--json");
    assert.equal(j.status, 0, j.stderr);
    const out = JSON.parse(j.stdout);
    assert.deepEqual(out.selected, [
      "packages/quay/test/foo.test.mjs",
      "plugin/test/foo.test.mjs",
    ]);
    assert.equal(out.coverageRatio, 1);
  } finally {
    cleanup(root);
  }
});

test("AC3 — a deep source path packages/quay/src/foo.ts still pairs to */test/foo.test.mjs", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t3b", "## Touches\n- packages/quay/src/foo.ts\n");
    const j = runCli(root, "--task", "t3b", "--json");
    const out = JSON.parse(j.stdout);
    assert.deepEqual(out.selected, ["plugin/test/foo.test.mjs"]);
    assert.equal(out.coverageRatio, 1);
  } finally {
    cleanup(root);
  }
});

// ── AC4: Rule 3 — mirror fold ─────────────────────────────────────────────────────────────────────────

test("AC4 — the experiments and plugin paths of one module yield an identical set", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t4exp", "## Touches\n- experiments/quay-perpetual-stream/scripts/foo.ts\n");
    writeTask(root, "t4plug", "## Touches\n- plugin/scripts/foo.ts\n");
    const exp = JSON.parse(runCli(root, "--task", "t4exp", "--json").stdout);
    const plug = JSON.parse(runCli(root, "--task", "t4plug", "--json").stdout);
    assert.deepEqual(exp.selected, plug.selected, "mirror paths must fold to the same test set");
    assert.deepEqual(exp.selected, ["plugin/test/foo.test.mjs"]);
    assert.equal(exp.coverageRatio, plug.coverageRatio);
  } finally {
    cleanup(root);
  }
});

// ── AC5: Rule 4 — declared ## Test-Files section ──────────────────────────────────────────────────────

test("AC5 — an optional ## Test-Files section is honored when present", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
    "plugin/test/extra.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t5", "## Touches\n- scripts/foo.ts\n## Test-Files\n- plugin/test/extra.test.mjs\n");
    const j = runCli(root, "--task", "t5", "--json");
    assert.equal(j.status, 0, j.stderr);
    const out = JSON.parse(j.stdout);
    assert.deepEqual(out.selected, ["plugin/test/extra.test.mjs", "plugin/test/foo.test.mjs"]);
    assert.equal(out.coverageRatio, 1);
  } finally {
    cleanup(root);
  }
});

test("AC5 — a declared-but-missing ## Test-Files entry is surfaced, never silently dropped", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t5b", "## Touches\n- scripts/foo.ts\n## Test-Files\n- plugin/test/ghost.test.mjs\n");
    const j = runCli(root, "--task", "t5b", "--json");
    const out = JSON.parse(j.stdout);
    assert.deepEqual(out.selected, ["plugin/test/foo.test.mjs"]);
    assert.ok(out.unresolved.some((u) => u.entry === "plugin/test/ghost.test.mjs"), `ghost surfaced: ${JSON.stringify(out.unresolved)}`);
  } finally {
    cleanup(root);
  }
});

// ── AC6: Rule 5 — unresolved reported ─────────────────────────────────────────────────────────────────

test("AC6 — a Touches entry resolving to no test appears in the unresolved list", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t6", "## Touches\n- scripts/foo.ts\n- docs/bar.md\n");
    const j = runCli(root, "--task", "t6", "--json");
    assert.equal(j.status, 0, j.stderr);
    const out = JSON.parse(j.stdout);
    assert.deepEqual(out.selected, ["plugin/test/foo.test.mjs"]);
    assert.equal(out.unresolved.length, 1, JSON.stringify(out.unresolved));
    assert.equal(out.unresolved[0].entry, "docs/bar.md");
    assert.equal(out.coverageRatio, 0.5);
  } finally {
    cleanup(root);
  }
});

// ── AC7: --json shape ─────────────────────────────────────────────────────────────────────────────────

test("AC7 — --json emits {taskId, selected, unresolved, coverageRatio}", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t7", "## Touches\n- scripts/foo.ts\n- scripts/test.sh\n");
    const j = runCli(root, "--task", "t7", "--json");
    assert.equal(j.status, 0, j.stderr);
    const out = JSON.parse(j.stdout);
    assert.deepEqual(Object.keys(out).sort(), ["coverageRatio", "selected", "taskId", "unresolved"]);
    assert.ok(Array.isArray(out.selected));
    assert.ok(Array.isArray(out.unresolved));
    assert.equal(typeof out.coverageRatio, "number");
    assert.equal(typeof out.taskId, "string");
  } finally {
    cleanup(root);
  }
});

// ── AC8: thin coverage fails loud ─────────────────────────────────────────────────────────────────────

test("AC8 — thin coverage (<50% of Touches resolved) exits non-zero with test-selection-thin", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    // 1 of 3 resolvable → 0.33 < 0.5
    writeTask(root, "t8", "## Touches\n- scripts/foo.ts\n- docs/a.md\n- docs/b.md\n");
    const j = runCli(root, "--task", "t8", "--json");
    // --json still emits the data shape, but fail-loud is mode-independent: thin → non-zero.
    const out = JSON.parse(j.stdout);
    assert.equal(out.coverageRatio, 1 / 3);
    assert.ok(out.coverageRatio < 0.5);
    assert.notEqual(j.status, 0, "thin must exit non-zero even in --json mode");

    const r = runCli(root, "--task", "t8", "--paths-only");
    assert.notEqual(r.status, 0, `thin must exit non-zero, got ${r.status}`);
    assert.match(r.stderr, /test-selection-thin/, `stderr should name test-selection-thin: ${r.stderr}`);
  } finally {
    cleanup(root);
  }
});

test("AC8 — zero resolved touches is thin (fail-closed)", () => {
  const root = makeWorkspace({});
  try {
    writeTask(root, "t8z", "## Touches\n- docs/a.md\n- docs/b.md\n- scripts/test.sh\n");
    const r = runCli(root, "--task", "t8z", "--paths-only");
    assert.notEqual(r.status, 0);
    assert.match(r.stderr, /test-selection-thin/);
  } finally {
    cleanup(root);
  }
});

test("AC8 — exactly 50% is NOT thin (threshold is <0.5, not <=0.5)", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t8h", "## Touches\n- scripts/foo.ts\n- docs/bar.md\n");
    const r = runCli(root, "--task", "t8h", "--paths-only");
    assert.equal(r.status, 0, `coverage 0.5 must pass, got ${r.status}`);
    assert.match(r.stdout, /plugin\/test\/foo\.test\.mjs/);
  } finally {
    cleanup(root);
  }
});

// ── AC9: --allow-thin downgrades to a warning, exit 0 ─────────────────────────────────────────────────

test("AC9 — --allow-thin downgrades AC8 to a warning and exits 0", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t9", "## Touches\n- scripts/foo.ts\n- docs/a.md\n- docs/b.md\n");
    const r = runCli(root, "--task", "t9", "--paths-only", "--allow-thin");
    assert.equal(r.status, 0, `--allow-thin must exit 0, got ${r.status} stderr: ${r.stderr}`);
    assert.match(r.stderr, /test-selection-thin/, "still warns on stderr");
    const j = runCli(root, "--task", "t9", "--json", "--allow-thin");
    const out = JSON.parse(j.stdout);
    assert.equal(out.coverageRatio, 1 / 3);
  } finally {
    cleanup(root);
  }
});

// ── AC2–AC6: cross-cut marker (gap-scoped-selection-blind-to-packaging-state-diff) ────────────────────
//
// A `packages/*/src` / new-MCP-tool change can break the packaged artifact (npm-pack-e2e /
// build-dist / plugin-packaging), ADR conformance (check-adr), or lint while every src unit test
// stays green — basename pairing never selects those cross-cut tests. The cross-cut registry
// (CROSSCUT_CHECKS in select-tests-for-touches.ts) forces them into the scoped selection when a
// touch triggers the surface, and pure plugin/doc tasks fire nothing (AC6, no bloat).

const CROSSCUT_FILES = {
  "packages/quay/test/npm-pack-e2e.test.mjs": TEST_FILE_CONTENT,
  "packages/quay/test/build-dist.test.mjs": TEST_FILE_CONTENT,
  "plugin/test/plugin-packaging.test.mjs": TEST_FILE_CONTENT,
  "packages/quay/test/adr-gate.test.mjs": TEST_FILE_CONTENT,
  "packages/quay/test/cli-adr.test.mjs": TEST_FILE_CONTENT,
  "packages/quay/test/mcp-adr.test.mjs": TEST_FILE_CONTENT,
  "packages/quay/test/adr-store.test.mjs": TEST_FILE_CONTENT,
};

test("AC2 — a src-touching task selects cross-cut tests it never basename-pairs to", () => {
  const root = makeWorkspace({
    ...CROSSCUT_FILES,
    "packages/quay/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t2c", "## Touches\n- packages/quay/src/foo.ts\n");
    const j = runCli(root, "--task", "t2c", "--json");
    assert.equal(j.status, 0, j.stderr);
    const out = JSON.parse(j.stdout);
    // basename pairing still selects foo.test.mjs; the cross-cut marker adds packaging-state and
    // check-adr regardless of basename.
    assert.ok(out.selected.includes("packages/quay/test/foo.test.mjs"), "basename pair still selected");
    assert.ok(out.selected.includes("packages/quay/test/npm-pack-e2e.test.mjs"), `packaging-state cross-cut in: ${out.selected}`);
    assert.ok(out.selected.includes("packages/quay/test/build-dist.test.mjs"), "packaging-state cross-cut");
    assert.ok(out.selected.includes("plugin/test/plugin-packaging.test.mjs"), "packaging-state cross-cut");
    assert.ok(out.selected.includes("packages/quay/test/adr-gate.test.mjs"), "check-adr cross-cut");
    assert.ok(out.selected.includes("packages/quay/test/mcp-adr.test.mjs"), "check-adr cross-cut");
    // The default output carries the cross-cut marker names (Contract `invoke` grep surface).
    const r = runCli(root, "--task", "t2c");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /crosscut: .*packaging-state/);
    assert.match(r.stdout, /crosscut: .*check-adr/);
  } finally {
    cleanup(root);
  }
});

test("AC3 — src-touching task selects ≥1 packaging-state test", () => {
  const root = makeWorkspace({
    ...CROSSCUT_FILES,
    "packages/quay/test/engine.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t3c", "## Touches\n- packages/quay/src/gate/engine.ts\n");
    const j = runCli(root, "--task", "t3c", "--json");
    assert.equal(j.status, 0, j.stderr);
    const out = JSON.parse(j.stdout);
    const packaging = [
      "packages/quay/test/npm-pack-e2e.test.mjs",
      "packages/quay/test/build-dist.test.mjs",
      "plugin/test/plugin-packaging.test.mjs",
    ];
    assert.ok(packaging.some((p) => out.selected.includes(p)), `≥1 packaging-state test in scoped: ${out.selected}`);
  } finally {
    cleanup(root);
  }
});

test("AC4 — src / new-MCP-tool task selects check-adr (ADR cross-cut)", () => {
  const root = makeWorkspace({
    ...CROSSCUT_FILES,
    "packages/quay/test/mcp-server.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t4c", "## Touches\n- packages/quay/src/mcp-server.ts\n");
    const r = runCli(root, "--task", "t4c");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /crosscut: .*check-adr/, "default output names the check-adr cross-cut");
    const j = runCli(root, "--task", "t4c", "--json");
    const out = JSON.parse(j.stdout);
    assert.ok(out.selected.includes("packages/quay/test/mcp-adr.test.mjs"));
    assert.ok(out.selected.includes("packages/quay/test/cli-adr.test.mjs"));
  } finally {
    cleanup(root);
  }
});

test("AC5 — code-touching task's selection names the lint cross-cut", () => {
  const root = makeWorkspace({
    "plugin/test/foo.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "t5c", "## Touches\n- plugin/scripts/foo.ts\n");
    const r = runCli(root, "--task", "t5c");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /crosscut: .*lint/, "default output names the lint cross-cut");
  } finally {
    cleanup(root);
  }
});

test("AC6 — a pure plugin/doc task selects NO cross-cut tests (no bloat)", () => {
  const root = makeWorkspace({
    ...CROSSCUT_FILES,
  });
  try {
    writeTask(root, "t6c", "## Touches\n- plugin/skills/author/SKILL.md\n- CLAUDE.md\n");
    const r = runCli(root, "--task", "t6c", "--paths-only", "--allow-thin");
    assert.equal(r.status, 0, `--allow-thin pure doc must exit 0, got ${r.status} stderr: ${r.stderr}`);
    for (const p of Object.keys(CROSSCUT_FILES)) {
      assert.ok(!r.stdout.includes(p), `pure plugin/doc task must not select cross-cut ${p}: ${r.stdout}`);
    }
    const d = runCli(root, "--task", "t6c", "--allow-thin");
    assert.doesNotMatch(d.stdout, /crosscut:/, "pure plugin/doc task emits no cross-cut marker");
  } finally {
    cleanup(root);
  }
});

// gap-github-client-iscompound-sabotaged-uncommitted (AC4): a quay-github src change has no
// same-basename test (`github-client.ts` -> no `*/test/github-client.test.mjs`), so the
// `quay-github-src` cross-cut must pull quay-github's own gate-correctness tests into the scoped
// selection. Without it, an isCompound-style checkGate regression in the GitHub Provider would stay
// scoped-green and surface only at the full-suite red window (the 2026-08-09 round-190 sabotage).
test("AC7 — a quay-github src change selects quay-github's own gate tests (quay-github-src cross-cut)", () => {
  const root = makeWorkspace({
    ...CROSSCUT_FILES,
    // A same-basename file exists in the REAL repo only via the cross-cut (there is no
    // `github-client.test.mjs`); the fixture adds one so this test's touch is not thin-coverage,
    // keeping the assertion focused on the cross-cut ADDING the gate-correctness surface.
    "packages/quay-github/test/github-client.test.mjs": TEST_FILE_CONTENT,
    "packages/quay-github/test/compound-gate.test.mjs": TEST_FILE_CONTENT,
    "packages/quay-github/test/create-mcp.test.mjs": TEST_FILE_CONTENT,
    "packages/quay-github/test/gate.test.mjs": TEST_FILE_CONTENT,
    "packages/quay-github/test/gate-gameability.test.mjs": TEST_FILE_CONTENT,
    "packages/quay-github/test/task-check-passthrough.test.mjs": TEST_FILE_CONTENT,
  });
  try {
    writeTask(root, "tqg", "## Touches\n- packages/quay-github/src/github-client.ts\n");
    const j = runCli(root, "--task", "tqg", "--json");
    assert.equal(j.status, 0, j.stderr);
    const out = JSON.parse(j.stdout);
    // basename pairing resolves github-client.test.mjs; the quay-github-src cross-cut must ALSO add
    // the gate-correctness surface (compound-gate / create-mcp / task-check-passthrough / …) that
    // basename pairing alone can never see.
    assert.ok(out.selected.includes("packages/quay-github/test/compound-gate.test.mjs"), `quay-github-src cross-cut in: ${out.selected}`);
    assert.ok(out.selected.includes("packages/quay-github/test/create-mcp.test.mjs"), "quay-github-src cross-cut (create-mcp)");
    assert.ok(out.selected.includes("packages/quay-github/test/task-check-passthrough.test.mjs"), "quay-github-src cross-cut (task-check-passthrough)");
    const r = runCli(root, "--task", "tqg");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /crosscut: .*quay-github-src/, "default output names the quay-github-src cross-cut");
  } finally {
    cleanup(root);
  }
});

// ── Scan scope: gap-scoped-gate-misses-directory-scan-ratchets ──────────────────────────────────────
//
// THE DEFECT: rules 1–5 map a Touch to a test by path/basename/import, so a directory-scan ratchet
// (readdirSync over a source dir + a family-wide assertion over its inventory) is never selected for
// the task that ADDS a member — measured twice in six hours (`shell-exec-bench.ts` round 74,
// `oom-classify.ts` round 91), each time red at fan-in after a GREEN pre-merge scoped gate.
//
// The tests below exercise the two halves separately:
//   * MECHANISM (AC1/AC2): declaration → selection, both arms — a NEW in-scope path selects the
//     declared ratchet; a path outside the scope, or a removed declaration, does not.
//   * COMPLETENESS (AC3): every test that directly readdirSyncs a repo directory is declared or
//     exempt, over the REAL repo, with the counts printed.
//   * NO REGRESSION (AC4): over the REAL task store, a task whose Touches add nothing keeps the
//     rules-1–5 selection byte-identical.

const SCAN_DECL_REL = "plugin/scripts/scan-scope-declarations.json";
const SCAN_FIXTURE_DECL = {
  declarations: [
    { scope: "plugin/scripts/", tests: ["plugin/test/family-ratchet.test.mjs"], reason: "fixture scope" },
  ],
  exemptions: [],
};

/** A workspace that is a real git repo with ONE commit (the baseline), so newness is decidable.
 *  Files given here are the BASELINE; the caller adds new paths afterwards. */
function makeGitWorkspace(files) {
  const root = makeWorkspace(files);
  const git = (...args) => spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
  const init = git("-c", "init.defaultBranch=main", "init", "-q");
  assert.equal(init.status, 0, `git init: ${init.stderr}`);
  const add = git("add", "-A");
  assert.equal(add.status, 0, `git add: ${add.stderr}`);
  const commit = git(
    "-c", "user.email=seltests@example.invalid", "-c", "user.name=seltests",
    "commit", "-q", "-m", "baseline",
  );
  assert.equal(commit.status, 0, `git commit: ${commit.stderr}`);
  return root;
}

test("AC1 — a task ADDING plugin/scripts/<new>.ts selects the declared scan-scope ratchet (listed + counted)", () => {
  const root = makeGitWorkspace({
    "plugin/scripts/existing.ts": "export const x = 1;\n",
    "plugin/test/existing.test.mjs": TEST_FILE_CONTENT,
    "plugin/test/family-ratchet.test.mjs": TEST_FILE_CONTENT,
    [SCAN_DECL_REL]: JSON.stringify(SCAN_FIXTURE_DECL),
  });
  try {
    // The task touches ONE existing file (baseline) and ADDS one script: the added file is ON DISK
    // (that is what the scoped gate sees after implementation) while ABSENT from the baseline commit.
    fs.writeFileSync(path.join(root, "plugin/scripts/brand-new.ts"), "export const y = 2;\n", "utf8");
    writeTask(root, "ts1", "## Touches\n- plugin/scripts/existing.ts\n- plugin/scripts/brand-new.ts\n");
    const r = runCli(root, "--task", "ts1");
    assert.equal(r.status, 0, r.stderr);
    // per-file listing of the declared ratchet (AC1: 逐条列出)
    assert.match(r.stdout, /scan-scope test: plugin\/test\/family-ratchet\.test\.mjs/);
    // the fired (scope, touch) pair, naming the NEW path
    assert.match(r.stdout, /scan-scope: plugin\/scripts <- plugin\/scripts\/brand-new\.ts \(new\)/);
    // the added-file count (AC1: 打印总文件数) and the overall selection count
    assert.match(r.stdout, /scan-scope: 1 test file\(s\) added from 1 fired scope\(s\)/);
    assert.match(r.stdout, /task ts1: 2 test file\(s\)/);
    // the ADDED ratchet is genuinely in the runnable set (not only in the marker text)
    const p = runCli(root, "--task", "ts1", "--paths-only");
    assert.equal(p.status, 0, p.stderr);
    assert.ok(p.stdout.includes("plugin/test/family-ratchet.test.mjs"), p.stdout);
  } finally {
    cleanup(root);
  }
});

test("AC1 — an EDIT-ONLY task (no added path) does NOT fire the scan scope", () => {
  const root = makeGitWorkspace({
    "plugin/scripts/existing.ts": "export const x = 1;\n",
    "plugin/test/existing.test.mjs": TEST_FILE_CONTENT,
    "plugin/test/family-ratchet.test.mjs": TEST_FILE_CONTENT,
    [SCAN_DECL_REL]: JSON.stringify(SCAN_FIXTURE_DECL),
  });
  try {
    writeTask(root, "ts1b", "## Touches\n- plugin/scripts/existing.ts\n");
    const r = runCli(root, "--task", "ts1b");
    assert.equal(r.status, 0, r.stderr);
    assert.doesNotMatch(r.stdout, /scan-scope:/, "an edit inside the scope must not fire the rule");
    const j = runCli(root, "--task", "ts1b", "--json");
    const out = JSON.parse(j.stdout);
    assert.ok(!out.selected.includes("plugin/test/family-ratchet.test.mjs"), out.selected);
  } finally {
    cleanup(root);
  }
});

test("AC1/3b — an UNREADABLE baseline is a distinct state, never 'nothing to add'", () => {
  // A NON-git workspace (the minimal fixtures everywhere else in this file): the scope rule cannot
  // decide newness, and it must SAY SO rather than silently returning the same output as "no
  // additions" (硬规则 3b).
  const root = makeWorkspace({
    "plugin/scripts/brand-new.ts": "export const y = 2;\n",
    "plugin/test/family-ratchet.test.mjs": TEST_FILE_CONTENT,
    [SCAN_DECL_REL]: JSON.stringify(SCAN_FIXTURE_DECL),
  });
  try {
    writeTask(root, "ts1c", "## Touches\n- plugin/scripts/brand-new.ts\n");
    const r = runCli(root, "--task", "ts1c", "--allow-thin");
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /scan-scope: not applied — no git baseline/);
    const j = runCli(root, "--task", "ts1c", "--json", "--allow-thin");
    assert.ok(!JSON.parse(j.stdout).selected.includes("plugin/test/family-ratchet.test.mjs"),
      "an undecidable baseline must not add tests");
  } finally {
    cleanup(root);
  }
});

test("AC2 — a touch OUTSIDE the declared scope does not select the scan-scope ratchet", () => {
  const root = makeGitWorkspace({
    "packages/quay/src/foo.ts": "export const x = 1;\n",
    "plugin/test/family-ratchet.test.mjs": TEST_FILE_CONTENT,
    // A same-basename pair for the src file so the touch is not merely unresolved noise.
    "packages/quay/test/foo.test.mjs": TEST_FILE_CONTENT,
    [SCAN_DECL_REL]: JSON.stringify(SCAN_FIXTURE_DECL),
  });
  try {
    writeTask(root, "ts2a", "## Touches\n- packages/quay/src/foo.ts\n");
    const j = runCli(root, "--task", "ts2a", "--json");
    assert.equal(j.status, 0, j.stderr);
    const out = JSON.parse(j.stdout);
    assert.ok(!out.selected.includes("plugin/test/family-ratchet.test.mjs"), `outside scope must not select it: ${out.selected}`);
    const r = runCli(root, "--task", "ts2a");
    assert.doesNotMatch(r.stdout, /scan-scope:/, "no scope fired for a path outside every declared scope");
  } finally {
    cleanup(root);
  }
});

test("AC2 — removing the declaration removes the test from the SAME task's selection (seam)", () => {
  const root = makeGitWorkspace({
    "plugin/scripts/existing.ts": "export const x = 1;\n",
    "plugin/test/existing.test.mjs": TEST_FILE_CONTENT,
    "plugin/test/family-ratchet.test.mjs": TEST_FILE_CONTENT,
    [SCAN_DECL_REL]: JSON.stringify(SCAN_FIXTURE_DECL),
  });
  try {
    fs.writeFileSync(path.join(root, "plugin/scripts/brand-new.ts"), "export const y = 2;\n", "utf8");
    writeTask(root, "ts2b", "## Touches\n- plugin/scripts/existing.ts\n- plugin/scripts/brand-new.ts\n");
    const withDecl = runCli(root, "--task", "ts2b", "--json");
    assert.ok(JSON.parse(withDecl.stdout).selected.includes("plugin/test/family-ratchet.test.mjs"));
    // The negative-control seam: same root, same task, a declaration store WITHOUT that entry.
    const stripped = path.join(root, "decl-stripped.json");
    fs.writeFileSync(stripped, JSON.stringify({ declarations: [], exemptions: [] }), "utf8");
    const withoutDecl = runCli(root, "--task", "ts2b", "--json", "--scan-scope-declarations", stripped);
    assert.equal(withoutDecl.status, 0, withoutDecl.stderr);
    assert.ok(
      !JSON.parse(withoutDecl.stdout).selected.includes("plugin/test/family-ratchet.test.mjs"),
      "with the declaration removed the ratchet must disappear from the same selection",
    );
  } finally {
    cleanup(root);
  }
});

test("AC1/AC3 — the detector reads POSITION, not keyword (comment/string mentions are not call sites)", async () => {
  // Positive arm: a real code call resolving through `__dirname` + const aliasing is detected.
  const root = makeGitWorkspace({
    "plugin/scripts/existing.ts": "export const x = 1;\n",
    "plugin/test/deep-scan.test.mjs":
      'const SCRIPTS = path.resolve(__dirname, "..", "scripts");\n' +
      'for (const f of fs.readdirSync(SCRIPTS)) { void f; }\n',
    "plugin/test/mention-only.test.mjs":
      "// this file talks about fs.readdirSync(SCRIPTS) but never calls it\n" +
      'const NOTE = "fs.readdirSync(SCRIPTS)";\n' + "void NOTE;\n",
    "plugin/test/tmp-only.test.mjs":
      'const d = fs.mkdtempSync(path.join(os.tmpdir(), "x-"));\n' +
      "for (const f of fs.readdirSync(d)) { void f; }\n",
  });
  try {
    const m = await importMod();
    const detected = m.detectRepoDirectoryScans(root);
    const tests = detected.map((d) => d.test);
    assert.ok(tests.includes("plugin/test/deep-scan.test.mjs"), `code call must be detected: ${tests}`);
    assert.ok(!tests.includes("plugin/test/mention-only.test.mjs"), "a comment/string mention is NOT a call site");
    assert.ok(!tests.includes("plugin/test/tmp-only.test.mjs"), "a temp-dir scan is not a repo-directory scan");
    const deep = detected.find((d) => d.test === "plugin/test/deep-scan.test.mjs");
    assert.deepEqual(deep.dirs, ["plugin/scripts"]);
    // And the other direction of the same predicate: an UNDECLARED detected test is an audit failure.
    const a = m.auditScanScopes(root);
    assert.ok(a.unclassified.includes("plugin/test/deep-scan.test.mjs"), JSON.stringify(a.counts));
    assert.equal(a.counts.declared + a.counts.exempt + a.counts.unclassified, a.counts.detected);
  } finally {
    cleanup(root);
  }
});

test("AC3 — the REAL repo: declared + exempt = detected, 0 unclassified (--scan-scope-audit)", () => {
  const r = spawnSync("node", ["--no-warnings", "--experimental-strip-types", CLI,
    "--scan-scope-audit", "--root", REPO_ROOT], { encoding: "utf8" });
  assert.equal(r.status, 0, `audit must be clean:\n${r.stdout}\n${r.stderr}`);
  const num = (label) => {
    const m = r.stdout.match(new RegExp(`^${label}: (\\d+)$`, "m"));
    assert.ok(m, `audit must print "${label}: <n>":\n${r.stdout}`);
    return Number(m[1]);
  };
  const detected = num("detected scan-type tests");
  const declared = num("declared");
  const exempt = num("exempt");
  const unclassified = num("unclassified");
  assert.equal(unclassified, 0, `every scan-type test must be declared or exempt:\n${r.stdout}`);
  assert.equal(declared + exempt, detected, "declared + exempt must equal the detected family size");
  assert.ok(detected >= 20, `the detector must see a real family, not a degenerate set: ${detected}`);
  // AC3's "print the first 3" requirement — the counts must be checkable against real content.
  assert.match(r.stdout, /declared \(first 3\):\n {2}\S+/);
  assert.match(r.stdout, /exempt \(first 3\):\n {2}\S+/);
  assert.match(r.stdout, /OK: every scan-type test is declared or exempt/);
});

test("AC1 — the REAL plugin/scripts declaration names the eight ratchets the Finding measured", () => {
  const data = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, SCAN_DECL_REL), "utf8"));
  const scope = data.declarations.find((d) => d.scope === "plugin/scripts/");
  assert.ok(scope, "plugin/scripts/ must be a declared scan scope");
  const named = [
    "gate-script-base-adoption",
    "capability-catalog",
    "archive-exclusion-wiring",
    "entry-guard-adoption",
    "list-script-basenames-single-source",
    "path-scope-single-source",
    "repo-root-unification",
    "help-contract-incompatible-behaviors",
  ];
  for (const n of named) {
    assert.ok(
      scope.tests.some((t) => t.endsWith(`/${n}.test.mjs`)),
      `the Finding's ratchet ${n} must be declared for plugin/scripts/: ${JSON.stringify(scope.tests)}`,
    );
  }
});

test("AC4 — no regression: over the REAL store, tasks that add no file keep the rules-1–5 selection", async () => {
  const m = await importMod();
  const root = REPO_ROOT;
  const index = m.indexTestFiles(root);
  const decl = m.loadScanScopeDeclarations(root);
  assert.equal(decl.found, true, "the real workspace must ship the declaration data");
  assert.equal(decl.error, null, decl.error);
  const newness = m.makeBaselineNewness(root);
  assert.equal(newness.available, true, `the real workspace must have a baseline: ${newness.reason}`);
  const tasksDir = path.join(root, "tasks");
  const files = fs.readdirSync(tasksDir).filter((f) => f.endsWith(".md")).sort();
  assert.ok(files.length > 100, `expected a real task store, got ${files.length}`);
  // Sampling: the first SAMPLE task files of the real store. Enough to contain dozens of untouched
  // tasks and a handful of in-flight ones that add a path, without paying 3000 × 2 selections (the
  // FULL-store diff is run as evidence for AC4 and recorded on the task, not on every suite run).
  const SAMPLE = 160;
  const sample = files.slice(0, SAMPLE);
  let compared = 0;
  const changed = [];
  for (const f of sample) {
    const body = fs.readFileSync(path.join(tasksDir, f), "utf8");
    const taskId = f.replace(/\.md$/, "");
    const before = m.selectTestsForTask(body, taskId, index);
    const after = m.selectTestsForTask(body, taskId, index, {
      scanScope: {
        declarations: decl.declarations,
        isNewPath: newness.isNew,
        baseline: { available: newness.available, ref: newness.ref, reason: newness.reason },
      },
    });
    compared++;
    const added = after.selected.filter((p) => !before.selected.includes(p));
    const removed = before.selected.filter((p) => !after.selected.includes(p));
    assert.deepEqual(removed, [], `${taskId}: rule 6 must never REMOVE a test`);
    if (added.length > 0) changed.push({ taskId, added });
  }
  assert.ok(compared >= 100, `expected a real sample, compared ${compared}`);
  // Every difference must be a declared scan-scope addition (never an unrelated set change), and a
  // task with no added path must be byte-identical.
  const declaredTests = new Set(decl.declarations.flatMap((d) => d.tests));
  for (const c of changed) {
    for (const p of c.added) {
      assert.ok(declaredTests.has(p), `${c.taskId}: ${p} was added but is not a declared scan-scope test`);
    }
  }
  // The regression claim proper: sample tasks whose Touches add nothing (all paths in the baseline)
  // and require an IDENTICAL selection. Counted, not asserted on a hardcoded list.
  // Only touches INSIDE a declared scope need the (git-spawning) newness check — the rule cannot fire
  // for any other path, so an out-of-scope task is sampled without touching git at all.
  const scopes = decl.declarations.map((d) => normalizeRel(d.scope));
  const inDeclaredScope = (t) => {
    const n = normalizeRel(t);
    return scopes.some((s) => n === s.replace(/\/$/, "") || n.startsWith(s));
  };
  let unchangedSampled = 0;
  for (const f of sample) {
    const body = fs.readFileSync(path.join(tasksDir, f), "utf8");
    const touches = m.parseBulletList(extractSection(body, "Touches") ?? "");
    if (touches.length === 0) continue;
    if (touches.some((t) => inDeclaredScope(t) && newness.isNew(t) === true)) continue; // adds a path — exempt
    const taskId = f.replace(/\.md$/, "");
    const before = m.selectTestsForTask(body, taskId, index);
    const after = m.selectTestsForTask(body, taskId, index, { scanScope: { declarations: decl.declarations, isNewPath: newness.isNew } });
    assert.deepEqual(after.selected, before.selected, `${taskId}: a task adding no file must be unchanged`);
    unchangedSampled++;
  }
  assert.ok(unchangedSampled >= 20, `expected a real sample of add-nothing tasks, got ${unchangedSampled}`);
});

test("AC2/3b — a PRESENT-but-unreadable declaration store fails closed (never reads as 'no declarations')", () => {
  const root = makeGitWorkspace({
    "plugin/scripts/existing.ts": "export const x = 1;\n",
    "plugin/test/existing.test.mjs": TEST_FILE_CONTENT,
    [SCAN_DECL_REL]: "{ this is not json",
  });
  try {
    writeTask(root, "ts3", "## Touches\n- plugin/scripts/existing.ts\n");
    const r = runCli(root, "--task", "ts3");
    assert.equal(r.status, 2, `a corrupt declaration store must exit 2, got ${r.status}: ${r.stdout}${r.stderr}`);
    assert.match(r.stderr, /scan-scope-declarations\.json/);
    const a = runCli(root, "--scan-scope-audit");
    assert.equal(a.status, 2, "the audit must also refuse to read a corrupt store as an empty one");
  } finally {
    cleanup(root);
  }
});

// ── AC1: byte-identical mirrors ───────────────────────────────────────────────────────────────────────

test("AC1 — experiments and plugin mirrors are byte-identical", () => {
  assert.ok(fs.existsSync(CLI), "plugin/scripts/select-tests-for-touches.ts must exist");
  assert.ok(fs.existsSync(CLI_MIRROR), "experiments/.../scripts/select-tests-for-touches.ts must exist");
  const plug = fs.readFileSync(CLI, "utf8");
  const exp = fs.readFileSync(CLI_MIRROR, "utf8");
  assert.equal(exp, plug, "mirrors must be byte-identical");
});

// ── AC10: scripts/test.sh --for-task runs exactly the selected set ───────────────────────────────────

test("AC10 — scripts/test.sh --for-task <id> runs exactly the selected set (real task, no recursion)", () => {
  // Relationship, not snapshot (tick rule "测试不得硬编码全局计数"): the number of tests the
  // subprocess runs must equal the number of files the selector actually selected — computed at
  // runtime, never pinned to a literal. A snapshot like /ℹ tests 1\b/ breaks the moment anyone
  // adds a test file to the task's Touches set (observed 2026-08-02: B5-1's cli-entry.test.mjs /
  // an M243 worktree residue made the selected set legitimately grow to 2).
  const taskId = "gap-test-selection-not-scoped-to-touches";
  // Compute the selected file count at runtime (paths-only; one file per line).
  const sel = runCli(REPO_ROOT, "--task", taskId, "--paths-only").stdout
    .trim().split("\n").filter(Boolean);
  assert.ok(sel.length >= 1, `selector must select ≥1 file for ${taskId}, got ${sel.length}: ${sel.join(",")}`);
  // Run test.sh --for-task pinned to a single non-recursive AC so each selected file contributes
  // exactly one subprocess test (avoids infinite recursion through this file). The pattern names
  // the ORIGINAL AC2 test exactly — the cross-cut AC2 test added by
  // gap-scoped-selection-blind-to-packaging-state-diff also begins with "AC2", so a bare "AC2"
  // pin would now match two tests in this file and break the one-test-per-selected-file
  // relationship below.
  const res = spawnTestSh(["--for-task", taskId, "--test-name-pattern", "direct.*Touches entry resolves to that file"]);
  assert.equal(res.status, 0, `test.sh --for-task must exit 0, got ${res.status}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
  const combined = `${res.stdout}\n${res.stderr}`;
  // The pinned AC must have run in the subprocess (plumbing proof).
  assert.match(combined, /AC2 — a direct \*\.test\.mjs Touches entry resolves to that file/, "the pinned AC should run in the subprocess");
  // Relationship: subprocess ran one test per selected file (each file's AC2 = 1 test). Parse the
  // reporter's total and compare against the RUNTIME selected count — not a hardcoded literal.
  const m = combined.match(/ℹ tests (\d+)\b/);
  assert.ok(m, `reporter summary missing: ${combined}`);
  assert.equal(Number(m[1]), sel.length, `subprocess must run exactly ${sel.length} test(s) (one per selected file), ran ${m[1]}: ${combined}`);
  assert.doesNotMatch(combined, /AC10 —/, "only the pinned AC subset should run in the subprocess");
});

// ── Adversarial-review regression tests (round 1) ────────────────────────────────────────────────────

test("REGRESSION (round-1 BUG) — test.sh --for-task on a missing task exits 2 and never runs `node --test \"\"`", () => {
  const res = spawnTestSh(["--for-task", "no-such-task-xyz"]);
  assert.equal(res.status, 2, `missing task must exit 2, got ${res.status}`);
  const combined = `${res.stdout}\n${res.stderr}`;
  assert.doesNotMatch(combined, /Could not find ''/, "the empty-file bug must not surface (`mapfile <<< \"\"` → [\"\"])");
  assert.match(res.stderr, /could not resolve the task/, `stderr should explain: ${res.stderr}`);
});

test("REGRESSION (round-1 BUG) — test.sh --for-task <zero-selection task> --allow-thin exits 0, never `node --test \"\"`", () => {
  // DIR-073's Touches resolve to zero tests (0/3) — the exact empty-output path the bug broke.
  const res = spawnTestSh(["--for-task", "DIR-073", "--allow-thin"]);
  const combined = `${res.stdout}\n${res.stderr}`;
  assert.doesNotMatch(combined, /Could not find ''/, "the empty-file bug must not surface");
  assert.equal(res.status, 0, `--allow-thin + zero tests must exit 0, got ${res.status}\n${combined}`);
  assert.match(res.stderr, /selected 0 test files \(thin allowed\)/, `stderr should say nothing-to-run: ${res.stderr}`);
});

test("REGRESSION (round-1 NIT) — testBasenameFor collapses a .test. marker (foo.test.ts → foo.test.mjs)", async () => {
  const cli = await importMod();
  assert.equal(cli.testBasenameFor("scripts/foo.test.ts"), "foo.test.mjs");
  assert.equal(cli.testBasenameFor("scripts/foo.ts"), "foo.test.mjs");
  assert.equal(cli.testBasenameFor("scripts/foo.test.mjs"), "foo.test.mjs");
});

// ── AC11: scripts/test.sh no-args behavior (grouped layer, gap-test-suite-has-no-layer-grouping) ──

test("AC11 — scripts/test.sh no-args branch is the grouped default (structural)", () => {
  const src = fs.readFileSync(TEST_SH, "utf8");
  const grouping = fs.readFileSync(RUNNER_GROUPING, "utf8");
  // The glob now spans ALL three test dirs (AC2); no-args routes through the grouped default
  // (product,engine, AC4); the exec line derives the default concurrency (gap-no-resource-awareness-
  // heavy-ops-run-blind AC5) and (gap-test-sh-flags-only-...) PREPENDS extra flags-only args before
  // the file list so a user --test-concurrency=N wins (node last-flag-wins). effectiveGroups' BODY now
  // lives in the TS module runner-grouping.ts (gap-suite-classification-lpt-scheduler-ts-ization), while the
  // build_deduped_files glob STAYS in test.sh (its `glob=(...)` line is the ADR-004 single-source
  // canonical test glob parsed by four checkers); the CALL-SITE pins stay on test.sh.
  assert.match(src, /local glob=\(packages\/\*\/test\/\*\.test\.mjs plugin\/test\/\*\.test\.mjs experiments\/quay-perpetual-stream\/test\/\*\.test\.mjs\)/);
  assert.match(src, /run_selected "\$\(effective_groups\)"/);
  assert.match(grouping, /export function effectiveGroups\(\): string \{\n  return "product,engine";/);
  assert.match(src, /exec node --test --test-concurrency="\$\(default_test_concurrency\)" "\$@" "\$\{files\[@\]\}"/);
  // The explicit-file branch still runs through the same exec line.
  assert.match(src, /exec node --test --test-concurrency="\$\(default_test_concurrency\)" "\$@"/);
});

test("AC11 — scripts/test.sh explicit-file form still runs (smoke, pinned name pattern)", () => {
  // Pinning --test-name-pattern to nothing means node --test loads the file but runs 0 tests,
  // proving the explicit-file passthrough path works without executing this file's own AC10
  // (which would recurse). Fast and hermetic.
  const res = spawnTestSh(["--test-name-pattern", "ZZZ_NO_MATCH_ZZZ", path.join("plugin", "test", "fast-mode-telemetry.test.mjs")]);
  assert.equal(res.status, 0, `explicit-file form must exit 0, got ${res.status}\nstdout: ${res.stdout}\nstderr: ${res.stderr}`);
});
