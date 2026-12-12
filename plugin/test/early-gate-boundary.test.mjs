// @test-group engine
// early-gate-boundary.test.mjs — AC-960 (tasks/gap-early-gate-ratchet-import-boundary):
// the ratchet / import-boundary verdict is a pure read of the checked-in tree, so it must be settled
// at the EARLIEST shared gate instead of after the merge → typecheck → build → scoped-run chain.
//
// THE SHAPE (AC-230's method, reused — see plugin/test/criterion-fidelity-historical-case.test.mjs):
// ONE real historical case, vendored verbatim in TWO PLACEHOLDERS (forms) of the SAME payload:
//   · real-pre.json  — plan.boundaryCheckedAt = "final": the boundary predicate exists only in the
//                      final static stage ⇒ the violation is LATE-detected.
//   · real-post.json — plan.boundaryCheckedAt = "early-gate": run_early_gate checks it FIRST ⇒ the
//                      violation is EARLY-detected; the final stage still runs the same predicate, so
//                      the FINAL VERDICT is unchanged (RED in both).
// ⛔ The case is NOT synthesised: it is the AC-913 provider→Core-gate import that was live in
// `packages/quay-native/src/mcp-server.ts` from 2026-09-23T14:16:37Z to 2026-10-21T08:37:06Z
// (27.8 days, measured from the two commits). The payload is the verbatim pre-fix file content plus
// the two gate shims it resolved to; the fixtures carry its sha256 and the test re-computes it. The
// test NEVER runs `git show` and NEVER uses a commit id as an oracle (AC2 — a criterion must not
// anchor an object whose lifetime is shorter than itself).
//
// WHAT THIS FILE PROVES, ARM BY ARM:
//   AC1 — the same payload is late-detected under `pre` and early-detected under `post`, with the
//         SAME final verdict. Both arms run the REAL checker binary: the import judgment is never
//         re-implemented here (AC3's first half) — it is `plugin/scripts/import-graph-check.ts`.
//   AC2 — provenance: fixtures record contentSha256 + the verbatim payload; no `git show`, no short SHA.
//   AC3 — mutation: (a) a registry whose import-graph line is replaced by a no-op makes the REAL
//         violating payload read GREEN, so the binding is load-bearing (the negative control bites);
//         (b) removing the `# @early-gate` marker makes run_early_gate fail closed instead of
//         silently skipping (硬规则 3b — an empty early set must not look like "checked and clean").
//   AC4 — the replay readings (P50/P95 before vs after, avoided work per class) come from the real
//         carriers via docs/analysis/early-gate-replay.json; with n below the task body's sample
//         floor the recorded conclusion is `maintain` (not a cut-over claim).
//   AC5 — on a green input early+final and the old final agree, and the added wall time is measured
//         live here and checked against the 2s P95 budget. ⛔ An ABSENT cost row is a THIRD state,
//         never a number: run_early_gate legitimately writes no row when a nested invocation's tree
//         was already judged (QUAY_TEST_NESTED + same root) or when QUAY_TEST_SKIP_STATIC_CHECKS=1.
//         Reading that absence as `Infinity` (this test used to do `row?.ms ?? Infinity`) turned a
//         legal skip into a fabricated budget overrun that fan-in's baseline A/B then billed to the
//         task. The declared skip is now recognised, re-run with the ambient skip seams cleared so
//         the budget is MEASURED, and a row-less non-skip run fails as an instrument fault
//         (硬规则 3b — "no reading" must not share the shape of a pass).
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/early-gate-boundary.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE_DIR = path.join(REPO_ROOT, "plugin", "test", "fixtures", "early-gate");
const REPLAY_PATH = path.join(REPO_ROOT, "docs", "analysis", "early-gate-replay.json");

const readJson = (p) => JSON.parse(fs.readFileSync(p, "utf8"));
const PRE = readJson(path.join(FIXTURE_DIR, "real-pre.json"));
const POST = readJson(path.join(FIXTURE_DIR, "real-post.json"));
const REPLAY = readJson(REPLAY_PATH);

const sha256 = (s) => crypto.createHash("sha256").update(s, "utf8").digest("hex");

// run_early_gate's TWO DECLARED skip states. Each prints its own line to stderr and writes NO cost
// row, because the early verdict for this tree was already taken by the outer suite (same-root
// nested invocation) or is deliberately suppressed (0-match/smoke run). The declared message is the
// evidence: an absent row WITHOUT it is an instrument fault, never a skip.
const EARLY_GATE_SKIP_RE = /QUAY_TEST_(?:NESTED|SKIP_STATIC_CHECKS)=[^\n]*skipping the early gate/;

// Re-running with these seams cleared makes the gate take the same code path a direct (non-suite)
// invocation takes — the skip is a property of the AMBIENT invocation, not of the tree. Empty (not
// deleted) values keep the variables "set" while failing the guards' `= 1` comparison.
const CLEAR_SKIP_SEAMS = { QUAY_TEST_NESTED: "", QUAY_TEST_NESTED_ROOT: "", QUAY_TEST_SKIP_STATIC_CHECKS: "" };

const tmpRoots = [];
const mkTmp = (prefix) => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpRoots.push(d);
  return d;
};
process.on("exit", () => {
  for (const d of tmpRoots) {
    try {
      fs.rmSync(d, { recursive: true, force: true });
    } catch {
      /* best-effort */
    }
  }
});

// ── the fixture tree: the verbatim payload + the REAL checker, harness files left UNTRACKED ─────────
// The checker reads its graph from `git ls-files`, so harness files copied into the tree after the
// commit are invisible to the reading — the judged graph is exactly the vendored payload.

/** Relative import specifiers of a source file (`from "./x.ts"`, `import("./x.ts")`). */
const REL_IMPORT_RE = /(?:from|import)\s*\(?\s*["'](\.[^"']+)["']/g;

/**
 * Copy the transport closure of the REAL checker into the fixture tree, preserving repo-relative
 * paths. Recursed over the checker's own relative imports rather than hand-listed: a hand list is
 * the documented failure mode (a new `import "./x.ts"` turns the fixture into a `Cannot find module`
 * red that blames the checker).
 */
function copyHarnessClosure(destRoot) {
  const queue = ["plugin/scripts/import-graph-check.ts"];
  const seen = new Set();
  while (queue.length > 0) {
    const rel = queue.shift();
    if (seen.has(rel)) continue;
    seen.add(rel);
    const src = path.join(REPO_ROOT, rel);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(destRoot, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(src, dst);
    for (const m of fs.readFileSync(src, "utf8").matchAll(REL_IMPORT_RE)) {
      const target = path.posix.normalize(path.posix.join(path.posix.dirname(rel), m[1]));
      if (!seen.has(target) && fs.existsSync(path.join(REPO_ROOT, target))) queue.push(target);
    }
  }
  // The registry (run_early_gate's single source of the early set) and the shared timing recorder.
  for (const rel of ["plugin/scripts/runner-static-gate.ts", "plugin/scripts/checker-cost-lib.sh"]) {
    const dst = path.join(destRoot, rel);
    fs.mkdirSync(path.dirname(dst), { recursive: true });
    fs.copyFileSync(path.join(REPO_ROOT, rel), dst);
  }
  return seen;
}

/** A real git tree carrying the fixture payload; the harness closure is added AFTER the commit. */
function materialize(payload, opts = {}) {
  const root = mkTmp("early-gate-fixture-");
  for (const [rel, body] of Object.entries(payload.files)) {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, body);
  }
  fs.mkdirSync(path.join(root, "plugin"), { recursive: true });
  fs.writeFileSync(path.join(root, "plugin/import-graph-baseline.json"), JSON.stringify(payload.baseline) + "\n");
  const git = (args) =>
    execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "user.name=fixture", "-c", "user.email=fixture@example.invalid", ...args], { cwd: root, stdio: "pipe" });
  git(["init", "-q", "-b", "main"]);
  git(["add", "-A"]);
  git(["commit", "-q", "-m", "fixture: verbatim historical payload"]);
  copyHarnessClosure(root);
  if (opts.mutateRegistry) opts.mutateRegistry(path.join(root, "plugin/scripts/runner-static-gate.ts"));
  return root;
}

// ── the two plans' boundary stages, each running the REAL checker binary ───────────────────────────

/**
 * The FINAL static stage: exactly the command the complete registry runs for this checker
 * (`import-graph-check.ts --root <tree>`), spawned as its own process.
 */
function finalStageVerdict(root) {
  const r = spawnSync(
    process.execPath,
    ["--no-warnings", "--experimental-strip-types", path.join(root, "plugin/scripts/import-graph-check.ts"), "--root", root, "--json"],
    { encoding: "utf8" },
  );
  let reading = null;
  try {
    reading = JSON.parse(r.stdout);
  } catch {
    reading = null;
  }
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "", reading };
}

/**
 * The EARLY stage: `run_early_gate` from the real registry, sourced the way the suite entry sources
 * it. It must settle the boundary verdict before any later stage exists.
 *
 * Three states, never two (硬规则 3b): `evaluated` (a cost row exists), `skipped` (the gate declared
 * one of its legal skips and legitimately wrote no row), and NEITHER — an instrument fault the caller
 * must fail on rather than read as a pass or as a number.
 */
function earlyStageVerdict(root, extraEnv = {}) {
  // A FRESH cost file per invocation. A stable path leaked rows between runs, so a skip looked like
  // an evaluated run whenever an EARLIER invocation had recorded one — the state was unobservable
  // exactly when it mattered (it also littered the worktree's parent directory).
  const costFile = path.join(mkTmp("early-gate-cost-"), "cost.jsonl");
  const r = spawnSync(
    "bash",
    [
      "-c",
      'set -euo pipefail; repo_root="$1"; source "$1/plugin/scripts/checker-cost-lib.sh"; source "$1/plugin/scripts/runner-static-gate.ts"; run_early_gate',
      "_",
      root,
    ],
    { encoding: "utf8", env: { ...process.env, CHECKER_COST_FILE: costFile, ...extraEnv } },
  );
  let cost = [];
  try {
    cost = fs
      .readFileSync(costFile, "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l));
  } catch {
    cost = [];
  }
  const stderr = r.stderr ?? "";
  const row = cost.find((c) => c.name === "early-import-graph-check") ?? null;
  return {
    code: r.status,
    stdout: r.stdout ?? "",
    stderr,
    cost,
    row,
    evaluated: row !== null,
    skipped: EARLY_GATE_SKIP_RE.test(stderr),
  };
}

/** Drive a fixture's PLAN: only the stage its plan names performs the boundary judgment. */
function replayPlan(fixture) {
  const root = materialize(fixture.payload);
  const early = fixture.plan.boundaryCheckedAt === "early-gate" ? earlyStageVerdict(root) : null;
  const final = finalStageVerdict(root);
  const boundaryReading = fixture.plan.boundaryCheckedAt === "early-gate" ? early : final;
  const stages = fixture.plan.stages;
  const boundaryIndex = stages.findIndex((s) => (fixture.plan.boundaryCheckedAt === "early-gate" ? s.stage === "final-static" : s.stage === "final-static"));
  return {
    root,
    early,
    final,
    detectedStage: fixture.plan.boundaryCheckedAt === "early-gate" ? "early-gate" : "final-static",
    verdict: boundaryReading.code === 0 ? "GREEN" : "RED",
    latencyMs:
      fixture.plan.boundaryCheckedAt === "early-gate"
        ? early.cost.reduce((n, row) => n + (row.ms ?? 0), 0)
        : stages.slice(0, boundaryIndex + 1).reduce((n, s) => n + s.ms, 0),
  };
}

// ── AC1 — the same real case, late-detected before the move, early-detected after it ───────────────

test("AC1 — the two fixtures carry the SAME real payload (one case, two placements)", () => {
  const preSha = sha256(JSON.stringify(PRE.payload));
  const postSha = sha256(JSON.stringify(POST.payload));
  assert.equal(preSha, postSha, "the two forms must replay the SAME case — a differing payload would make the pre/post comparison meaningless");
  assert.equal(PRE.plan.boundaryCheckedAt, "final");
  assert.equal(POST.plan.boundaryCheckedAt, "early-gate");
  assert.notEqual(PRE.form, POST.form);
});

test("AC1 — pre: the boundary is only judged at the FINAL static stage (late-detected)", () => {
  const r = replayPlan(PRE);
  assert.equal(r.detectedStage, "final-static");
  assert.equal(r.verdict, "RED", "the real AC-913 payload must be RED");
  assert.equal(r.final.code, 1, "the complete gate's own checker exits 1 on this payload");
  assert.match(r.final.stderr, /provider package imports Core's gate layer/i);
  assert.ok(r.latencyMs > 60_000, `late detection must cost the pre-stage chain; measured ${r.latencyMs}ms`);
});

test("AC1 — post: run_early_gate judges it FIRST, the same payload stays RED (early-detected)", () => {
  const r = replayPlan(POST);
  assert.equal(r.detectedStage, "early-gate");
  assert.equal(r.verdict, "RED");
  assert.equal(r.early.code, 1, "run_early_gate is fail-closed on the violating tree");
  assert.match(r.early.stderr, /EARLY_GATE_FAILED: early-import-graph-check exit=1/);
  assert.match(r.early.stderr, /provider package imports Core's gate layer/i);
  assert.ok(r.latencyMs > 0 && r.latencyMs < 5_000, `early detection must be single-digit seconds; measured ${r.latencyMs}ms`);
});

test("AC1 — the FINAL verdict is the same under both placements (RED, same named edges)", () => {
  const preRun = replayPlan(PRE);
  const postRun = replayPlan(POST);
  assert.equal(preRun.final.reading.gateLayerViolations.length, 2);
  assert.deepEqual(
    postRun.final.reading.gateLayerViolations.map((v) => `${v.from}:${v.line}->${v.to}`),
    preRun.final.reading.gateLayerViolations.map((v) => `${v.from}:${v.line}->${v.to}`),
    "the early placement must not change WHAT the final gate judges",
  );
  assert.equal(preRun.final.code, postRun.final.code, "same input ⇒ same final exit code");
});

test("AC1 — the early verdict is a real reading of the tree, not a constant (green control)", () => {
  // The SAME payload with only the two gate/ specifiers rewritten to core/ — the AC-913 fix's own
  // change — must read GREEN at BOTH stages. Without this arm a gate that always reds would pass.
  const fixed = {};
  for (const [rel, body] of Object.entries(PRE.payload.files)) {
    fixed[rel] = body.replace(/quay\/src\/gate\/shared\/acceptance-runner\.ts/g, "quay/src/core/acceptance-runner.ts").replace(/quay\/src\/gate\/gate-event-store\.ts/g, "quay/src/core/gate-event-store.ts");
  }
  const root = materialize({ ...PRE.payload, files: fixed });
  const early = earlyStageVerdict(root);
  const final = finalStageVerdict(root);
  assert.equal(early.code, 0, `green control must pass the early gate: ${early.stderr}`);
  assert.match(early.stderr, /EARLY_GATE_END: early-import-graph-check verdict=pass/);
  assert.equal(final.code, 0, "…and the final stage agrees");
  assert.deepEqual(final.reading.gateLayerViolations, []);
});

// ── AC2 — provenance (no git show, no short SHA, payload pinned by content sha256) ────────────────

test("AC2 — fixtures record the source commit content sha256 and re-compute it here", () => {
  for (const fx of [PRE, POST]) {
    assert.ok(fx.source.contentSha256 && Object.keys(fx.source.contentSha256).length > 0, "contentSha256 is the pin");
    for (const [rel, want] of Object.entries(fx.source.contentSha256)) {
      assert.equal(sha256(fx.payload.files[rel]), want, `${rel} must match the recorded content sha256`);
    }
    assert.ok(fx.payload.files[fx.source.path].length > 1000, "the payload is the verbatim file, not a stub");
    assert.equal(fx.source.contentSha256[fx.source.path], "61db2d05aefd04172dc6bda8a69985c4d34c587411bedd3f4e1a3eb705cc39e5", "the pre-fix image is pinned by content, not by a lifecycle-short object");
  }
});

test("AC2 — this test never runs `git show` and never anchors a commit id as its oracle", () => {
  const self = fs.readFileSync(fileURLToPath(import.meta.url), "utf8");
  // Position judgment (hard rule 2): a `git show` at COMMAND position, not the word in prose.
  assert.equal(/["']git["']\s*,\s*\[\s*["']show["']/.test(self), false, "no git show at command position");
  assert.equal(/execFileSync\(\s*["']git["']\s*,\s*\[\s*["']show["']/.test(self), false, "no execFileSync git show");
  // No 7–40 char hex literal anywhere in this file (a commit id used as an oracle).
  assert.equal(/\b[0-9a-f]{7,40}\b/.test(self), false, "no short/full commit sha literal in the test");
});

// ── AC3 — the import judgment IS the existing checker; mutating that call must bite ───────────────

test("AC3 — the early stage runs plugin/scripts/import-graph-check.ts itself (the one implementation)", () => {
  const r = replayPlan(POST);
  assert.match(r.early.stderr, /import-graph-check: FAIL — provider package imports Core's gate layer/);
  assert.equal(r.early.cost[0].name, "early-import-graph-check", "the early attempt records a DISTINCT name in the cost carrier");
  assert.equal(r.early.cost[0].verdict, "fail");
  const src = fs.readFileSync(path.join(REPO_ROOT, "plugin/scripts/import-graph-check.ts"), "utf8");
  assert.ok(src.includes("gateLayerViolations"), "the judgment lives in the checker, not here");
  assert.equal(/function\s+\w*[Gg]ateLayer|tarjanSccs\s*=/.test(fs.readFileSync(fileURLToPath(import.meta.url), "utf8")), false, "this test re-implements no import math");
});

test("AC3 — mutation: a registry whose import-graph line is a no-op makes the REAL violation read GREEN", () => {
  const mutate = (registryAbs) => {
    const src = fs.readFileSync(registryAbs, "utf8");
    const mutated = src.replace(
      /^([ \t]*)run_checker "import-graph-check" (.*)$/m,
      '$1run_checker "import-graph-check" true # MUTATED: the call is invalidated, the line is a no-op',
    );
    assert.notEqual(mutated, src, "the mutation must actually rewrite the registry line");
    fs.writeFileSync(registryAbs, mutated);
  };
  const root = materialize(POST.payload, { mutateRegistry: mutate });
  const mutated = earlyStageVerdict(root);
  assert.equal(mutated.code, 0, "with the call invalidated the gate CANNOT see the violation — if this stayed red, the red would not be coming from the call");
  assert.match(mutated.stderr, /EARLY_GATE_END: early-import-graph-check verdict=pass/);
  // ⇒ the historical negative control (RED on this payload) is exactly what the real call buys.
  const real = replayPlan(POST);
  assert.notEqual(real.verdict, mutated.code === 0 ? "GREEN" : "RED", "real call RED vs mutated call GREEN: the binding is load-bearing");
});

test("AC3 — mutation: removing the '# @early-gate' marker fails CLOSED, never a silent skip", () => {
  const mutate = (registryAbs) => {
    const src = fs.readFileSync(registryAbs, "utf8");
    const mutated = src.replace(/^([ \t]*)# @early-gate.*$/m, "$1# (marker removed by the mutation)");
    assert.notEqual(mutated, src);
    fs.writeFileSync(registryAbs, mutated);
  };
  const root = materialize(POST.payload, { mutateRegistry: mutate });
  const r = earlyStageVerdict(root);
  assert.equal(r.code, 1, "an empty early set is NOT a pass (hard rule 3b)");
  assert.match(r.stderr, /EARLY_GATE_FAILED: no run_checker line carries '# @early-gate'/);
});

// ── AC4 — the replay readings (real carriers; maintain when the sample is thin) ───────────────────

test("AC4 — P50/P95 detection latency drops by at least 50% on the replay's own readings", () => {
  const d = REPLAY.failureDetection;
  assert.ok(d.pre.p50Ms > 0 && d.pre.p95Ms > 0 && d.post.p50Ms > 0 && d.post.p95Ms > 0);
  assert.ok(d.pre.samples.length >= 4, "the pre readings are real sampled rounds, not a single anecdote");
  assert.ok(d.post.samples.length >= 5, "the post readings are repeated live runs");
  const p50Drop = ((d.pre.p50Ms - d.post.p50Ms) / d.pre.p50Ms) * 100;
  const p95Drop = ((d.pre.p95Ms - d.post.p95Ms) / d.pre.p95Ms) * 100;
  assert.ok(p50Drop >= 50, `P50 drop ${p50Drop.toFixed(2)}% must be ≥50%`);
  assert.ok(p95Drop >= 50, `P95 drop ${p95Drop.toFixed(2)}% must be ≥50%`);
});

test("AC4 — avoided work is given per class, and the conclusion is maintain while n is thin", () => {
  const a = REPLAY.avoidedWork.perRedRound;
  for (const cls of ["shellInvocations", "testExecutions", "llmCalls", "toolCalls"]) {
    assert.ok(cls in a, `class ${cls} must be reported`);
    assert.ok(a[cls].measured === true || a[cls].value === null, `${cls}: measured value or an explicit null — never a guess`);
  }
  assert.ok(a.shellInvocations.value > 0 && a.testExecutions.value > 0);
  assert.equal(REPLAY.failureDetection.thresholdMet, true);
  const n = REPLAY.failureDetection.pre.samples.length;
  if (n < 5) assert.equal(REPLAY.failureDetection.conclusion, "maintain", "n<5 ⇒ the recorded conclusion must be maintain, not a cut-over claim");
});

// ── AC5 — green equivalence and the added wall-time budget ────────────────────────────────────────

test("AC5 — on a green input early+final and the old final agree, and the added wall time stays under 2s P95", (t) => {
  const runs = [];
  const verdicts = [];
  let skipObserved = 0;
  for (let i = 0; i < 5; i += 1) {
    let r = earlyStageVerdict(REPO_ROOT);
    if (r.skipped && !r.evaluated) {
      // The ambient (suite) invocation declared a legal skip ⇒ NO cost reading exists for it.
      // That is not a number and it is not a budget overrun: re-run with the ambient skip seams
      // cleared so the gate actually evaluates, and measure THAT.
      skipObserved += 1;
      r = earlyStageVerdict(REPO_ROOT, CLEAR_SKIP_SEAMS);
    }
    assert.equal(r.skipped, false, `the early gate must not skip the measurement run — a skip is not a latency reading (stderr: ${r.stderr})`);
    assert.ok(
      r.row,
      `run_early_gate must record an 'early-import-graph-check' cost row on ${REPO_ROOT}: a missing row with NO declared skip is an instrument fault, not a pass (exit=${r.code}, stderr: ${r.stderr})`,
    );
    assert.equal(r.row.verdict, "pass", `the measured row must be a real PASS, not the checker's not-evaluated third state (row: ${JSON.stringify(r.row)})`);
    assert.equal(typeof r.row.ms, "number", `the recorded cost must be a NUMBER, never a substituted sentinel (row: ${JSON.stringify(r.row)})`);
    verdicts.push(r.code);
    runs.push(r.row.ms);
  }
  if (skipObserved > 0) {
    t.diagnostic(`AC5: ${skipObserved}/5 ambient invocations declared a legal early-gate skip; the budget was measured on the skip-cleared re-run instead of fabricating a value`);
  }
  assert.deepEqual(verdicts, [0, 0, 0, 0, 0], "the early gate is GREEN on this all-green tree");
  const final = finalStageVerdict(REPO_ROOT);
  assert.equal(final.code, 0, "the final stage agrees on the same tree");
  assert.equal(final.reading.gateLayerChecked, true, "the boundary axis must be EVALUATED on the real tree (not 'nothing to judge')");
  assert.deepEqual(final.reading.gateLayerViolations, []);
  const sorted = [...runs].sort((a, b) => a - b);
  const p95 = sorted[Math.ceil(0.95 * sorted.length) - 1];
  assert.ok(p95 <= 2000, `added wall time P95 ${p95}ms must stay ≤2000ms`);
  assert.equal(REPLAY.verdictEquivalence.addedWallTimeMs.withinBudget, true);
});
