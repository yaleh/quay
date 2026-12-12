// @test-group engine
// fan-in-critical-path.test.mjs — the read-only fan-in critical-path reading
// (tasks/gap-fan-in-critical-path-readings).
//
// WHAT THIS FILE PINS (each case is a "the judgment can be false" shape, not a smoke test):
//   ① AC1 — a fixture with KNOWN step/lock readings reproduces the percentiles EXACTLY, computed by
//      the nearest-rank rule the shared `percentile` implements (⛔ not by calling it in the test:
//      the expected values are literally written out, so a wrong rule cannot agree with itself);
//   ② AC1 invariant — every step's `n` equals the number of `step-end` records carrying that step in
//      the fixture, and every percentile is the positional value of the sorted sample;
//   ③ AC1 control — DELETE one step record from the fixture: that step's `n` AND the top-N list both
//      change; restore it and the whole report reproduces. A reading that cannot move under a
//      deletion is not a reading;
//   ④ AC3 — an unreadable/empty/absent carrier is `evaluated:false` with a NAMED reason and
//      NOT-EVALUATED readings: ⛔ no zero-filled table that reads like "everything is fast". A step
//      whose step-end carries no numeric `durationMs` is counted in `notEvaluated`, is NOT a 0ms
//      sample, and cannot appear in topCosts;
//   ⑤ the lock JOIN — wait (`fan_in_lock_wait_ms`) and hold (`mechanical_fan_in.lockHoldSecs`,
//      SECONDS → ms) are joined on the SAME worker-outcome row, and the four join classes
//      (both / waitOnly / holdOnly / neither) partition the record count;
//   ⑥ the Contract's `measure` — `--json` emits a document with `steps` and `locks`;
//   ⑦ a malformed line is COUNTED, not fatal, and not silently dropped.
import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  NOT_EVALUATED,
  STEP_TRACE_REL,
  WORKER_OUTCOME_REL,
  actionFor,
  buildLocks,
  buildReport,
  buildSteps,
  readJsonl,
} from "../scripts/fan-in-critical-path.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "fan-in-critical-path.ts");

// Every temp root is registered and removed in one top-level `after()` (tmp-leak-pairing-check).
const TMP_ROOTS = [];
after(() => {
  for (const root of TMP_ROOTS) {
    try {
      fs.rmSync(root, { recursive: true, force: true });
    } catch {
      /* best-effort — a cleanup failure must not turn a green test red */
    }
  }
});

function mkRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fan-in-critical-path-"));
  TMP_ROOTS.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  return root;
}

/** Write a carrier as JSONL. `lines` may contain raw strings (to inject a malformed line). */
function writeJsonl(root, rel, lines) {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((l) => (typeof l === "string" ? l : JSON.stringify(l))).join("\n") + "\n");
  return file;
}

const begin = (step, task = "t1", runId = "r1") => ({ event: "step-begin", step, task, runId });
const end = (step, durationMs, ok = true, task = "t1", runId = "r1") => ({
  event: "step-end",
  step,
  task,
  runId,
  ok,
  durationMs,
});

// ── AC1: exact percentiles from a KNOWN fixture ─────────────────────────────────────────────────
//
// merge-develop durations [10,20,30,40,50]; suite-end [100,200,300,400].
// Nearest rank (the rule dist-stats implements) = sorted[ceil(p·n) − 1]:
//   n=5 → p50 ⇒ ceil(2.5)−1 = 2 ⇒ 30 ; p95 ⇒ ceil(4.75)−1 = 4 ⇒ 50
//   n=4 → p50 ⇒ ceil(2.0)−1 = 1 ⇒ 200 ; p95 ⇒ ceil(3.8)−1 = 3 ⇒ 400
// These numbers are written OUT, so a wrong percentile rule cannot agree with itself.
function knownFixture() {
  const root = mkRoot();
  writeJsonl(root, STEP_TRACE_REL, [
    begin("merge-develop"),
    end("merge-develop", 10),
    end("merge-develop", 20),
    end("merge-develop", 30),
    end("merge-develop", 40),
    end("merge-develop", 50),
    begin("suite-end"),
    end("suite-end", 100),
    end("suite-end", 200),
    end("suite-end", 300),
    end("suite-end", 400, false),
    // two cheap steps so the default top-N (3) is actually reached by this fixture
    begin("doc-check"),
    end("doc-check", 7),
    begin("ff"),
    end("ff", 5),
  ]);
  writeJsonl(root, WORKER_OUTCOME_REL, [
    // both halves (one row = one attempt): wait 100ms + hold 2s
    { task: "a", run_id: "r1", fan_in_lock_wait_ms: 100, mechanical_fan_in: { lockHoldSecs: 2 } },
  ]);
  return root;
}

test("AC1 fixture: known step readings reproduce P50/P95 exactly", () => {
  const report = buildReport({ root: knownFixture(), topN: 3 });
  assert.equal(report.evaluated, true, `reason=${report.reason}`);

  const md = report.steps.byStep["merge-develop"];
  assert.equal(md.n, 5);
  assert.equal(md.samples, 5);
  assert.equal(md.notEvaluated, 0);
  assert.equal(md.p50, 30, "nearest-rank p50 of [10,20,30,40,50] is 30");
  assert.equal(md.p95, 50, "nearest-rank p95 of [10,20,30,40,50] is 50");
  assert.equal(md.max, 50);
  assert.equal(md.totalMs, 150);
  assert.equal(md.meanMs, 30);

  const se = report.steps.byStep["suite-end"];
  assert.equal(se.n, 4);
  assert.equal(se.p50, 200, "nearest-rank p50 of [100,200,300,400] is 200");
  assert.equal(se.p95, 400, "nearest-rank p95 of [100,200,300,400] is 400");
  assert.equal(se.fail, 1, "the ok:false record is the one failure");

  // lock readings: wait 100ms (not 0), hold 2s ⇒ 2000ms (the UNIT conversion is a real defect class)
  assert.equal(report.locks.waitMs.n, 1);
  assert.equal(report.locks.waitMs.p50, 100);
  assert.equal(report.locks.holdMs.n, 1);
  assert.equal(report.locks.holdMs.max, 2000, "lockHoldSecs is SECONDS; the reading is ms");
});

// ── AC1 invariant: n == step-end count, percentiles == positional sorted value ───────────────────
test("AC1 invariant: n equals the step-end count and percentiles equal the positional sample value", () => {
  const root = mkRoot();
  const trace = [
    begin("alpha"),
    end("alpha", 7),
    end("alpha", 3),
    begin("alpha"),
    begin("alpha"), // opens without closing: begins 3, ends 2 ⇒ one OPEN run
    begin("beta"),
    end("beta", 0),
    end("beta", 0),
    end("beta", 90),
    end("gamma", 11),
    end("gamma", 12),
  ];
  writeJsonl(root, STEP_TRACE_REL, trace);
  writeJsonl(root, WORKER_OUTCOME_REL, [{ task: "a", fan_in_lock_wait_ms: 5, mechanical_fan_in: { lockHoldSecs: 1 } }]);

  const report = buildReport({ root, topN: 3 });

  // Independent recount from the fixture itself — the invariant, not the implementation's belief.
  const shown = trace.filter((r) => r.event === "step-end");
  for (const step of Object.keys(report.steps.byStep)) {
    const expected = shown.filter((r) => r.step === step).length;
    assert.equal(report.steps.byStep[step].n, expected, `n for ${step} must equal its step-end record count`);
  }
  assert.equal(Object.keys(report.steps.byStep).length, 3);

  // Percentiles are the positional values of the sorted sample (nearest rank, written out).
  const alpha = report.steps.byStep.alpha;
  // sorted [3,7]: p50 ⇒ ceil(1.0)−1 = 0 ⇒ 3 ; p95 ⇒ ceil(1.9)−1 = 1 ⇒ 7
  assert.deepEqual([alpha.p50, alpha.p95, alpha.max], [3, 7, 7], "sorted [3,7]: p50⇒3, p95⇒7, max⇒7");
  assert.equal(alpha.begins, 3);
  assert.equal(alpha.n, 2);
  assert.equal(alpha.openRuns, 1, "begins − ends is the open-run count; an open run is not a 0ms sample");

  const beta = report.steps.byStep.beta;
  assert.deepEqual([beta.n, beta.samples, beta.p50, beta.p95, beta.max], [3, 3, 0, 90, 90], "sorted [0,0,90]: p50⇒idx1=0, p95⇒idx2=90");
  assert.deepEqual([beta.samples, beta.notEvaluated], [3, 0], "a measured 0ms stays a real 0");

  const gamma = report.steps.byStep.gamma;
  // sorted [11,12]: p50 ⇒ ceil(1.0)−1 = 0 ⇒ 11 ; p95 ⇒ ceil(1.9)−1 = 1 ⇒ 12
  assert.deepEqual([gamma.p50, gamma.p95], [11, 12], "sorted [11,12]: p50⇒11, p95⇒12");
});

// ── AC1 control: delete one record ⇒ n and top-N both move; restore ⇒ reproduce ──────────────────
test("AC1 control: deleting a step record moves both n and the top-N; restoring reproduces the report", () => {
  const root = mkRoot();
  const base = [begin("A"), end("A", 3000), begin("B"), end("B", 2500), begin("C"), end("C", 2000), begin("D"), end("D", 1000)];
  writeJsonl(root, STEP_TRACE_REL, base);
  writeJsonl(root, WORKER_OUTCOME_REL, [{ task: "a", fan_in_lock_wait_ms: 1, mechanical_fan_in: { lockHoldSecs: 1 } }]);

  const before = buildReport({ root, topN: 3 });
  assert.deepEqual(before.topCosts.map((t) => t.step), ["A", "B", "C"]);
  assert.equal(before.steps.byStep.B.n, 1);

  // DELETE B's only step-end.
  writeJsonl(root, STEP_TRACE_REL, base.filter((r) => !(r.event === "step-end" && r.step === "B")));
  const afterDelete = buildReport({ root, topN: 3 });
  assert.equal(afterDelete.steps.byStep.B.n, 0, "n must follow the deletion");
  assert.deepEqual(afterDelete.topCosts.map((t) => t.step), ["A", "C", "D"], "the top-N must follow the deletion");
  assert.equal(afterDelete.steps.byStep.B.samples, 0);
  assert.equal(afterDelete.steps.byStep.B.p95, NOT_EVALUATED, "a step with no sample is NOT-EVALUATED, never 0ms");

  // Restore ⇒ the report reproduces exactly (the deletion was the only difference).
  writeJsonl(root, STEP_TRACE_REL, base);
  const restored = buildReport({ root, topN: 3 });
  assert.deepEqual(restored, before);
});

// ── AC3: unreadable / empty / non-step carriers are NOT-EVALUATED, never zero-filled ────────────
test("AC3: absent carriers ⇒ evaluated:false, a NAMED reason, and NOT-EVALUATED readings (no zeros)", () => {
  const root = mkRoot(); // no .quay carriers at all
  const report = buildReport({ root });

  assert.equal(report.evaluated, false);
  assert.match(report.reason, /step-trace-unreadable/);
  assert.match(report.reason, /worker-outcome-unreadable/);
  assert.match(report.reason, /missing/);
  assert.deepEqual(report.steps.byStep, {}, "an unreadable trace must not yield a zero-filled step table");
  assert.deepEqual(report.steps.order, []);
  assert.equal(report.steps.totalMeasuredMs, NOT_EVALUATED);
  assert.deepEqual(report.topCosts, [], "no reading ⇒ no cost ranking (⛔ not three 0ms entries)");
  assert.equal(report.locks.evaluated, false);
  assert.equal(report.locks.waitMs.p50, NOT_EVALUATED);
  assert.equal(report.locks.waitMs.n, 0);
  assert.equal(report.locks.holdMs.totalMs, NOT_EVALUATED, "an unreadable hold reading is not a 0ms total");
  assert.equal(report.locks.dominatedBy, "not-evaluated");
});

test("AC3: a present-but-empty trace is NOT-EVALUATED with its own reason (empty ≠ all-zero)", () => {
  const root = mkRoot();
  writeJsonl(root, STEP_TRACE_REL, []);
  writeJsonl(root, WORKER_OUTCOME_REL, [{ task: "a", fan_in_lock_wait_ms: 1, mechanical_fan_in: { lockHoldSecs: 1 } }]);
  const report = buildReport({ root });
  assert.equal(report.steps.evaluated, false);
  assert.match(report.steps.reason, /step-trace-empty/);
  assert.equal(report.evaluated, false, "the report is not evaluated while one half is unreadable");
});

test("AC3: records with no step field are not steps — the trace reads NOT-EVALUATED, not empty-fast", () => {
  const root = mkRoot();
  writeJsonl(root, STEP_TRACE_REL, [{ event: "step-end", durationMs: 5 }, { event: "step-begin" }]);
  writeJsonl(root, WORKER_OUTCOME_REL, [{ task: "a", fan_in_lock_wait_ms: 1, mechanical_fan_in: { lockHoldSecs: 1 } }]);
  const report = buildReport({ root });
  assert.equal(report.steps.evaluated, false);
  assert.match(report.steps.reason, /step-trace-empty/);
});

test("AC3: a step-end without a numeric durationMs is counted, is not a 0ms sample, and cannot rank", () => {
  const root = mkRoot();
  writeJsonl(root, STEP_TRACE_REL, [
    end("real", 500),
    { event: "step-end", step: "unmeasured" }, // no durationMs at all
    { event: "step-end", step: "unmeasured", durationMs: null },
    { event: "step-end", step: "unmeasured", durationMs: "123" }, // a string is NOT a duration
    end("unmeasured", 999),
  ]);
  writeJsonl(root, WORKER_OUTCOME_REL, [{ task: "a", fan_in_lock_wait_ms: 1, mechanical_fan_in: { lockHoldSecs: 1 } }]);

  const report = buildReport({ root, topN: 3 });
  const u = report.steps.byStep.unmeasured;
  assert.equal(u.n, 4, "every step-end counts toward n");
  assert.equal(u.samples, 1, "only the numeric one is a sample");
  assert.equal(u.notEvaluated, 3, "the three non-numeric ones are counted, not dropped");
  assert.equal(u.p50, 999, "the lone sample is the whole distribution");
  assert.equal(report.steps.notEvaluated, 3);
  assert.deepEqual(
    report.topCosts.map((t) => t.step),
    ["unmeasured", "real"],
    "cost ranking is over MEASURED samples only",
  );

  // A step with ONLY non-numeric durations has no reading at all — ⛔ not 0ms / 0%.
  writeJsonl(root, STEP_TRACE_REL, [{ event: "step-end", step: "ghost" }, end("real", 500)]);
  const r2 = buildReport({ root, topN: 3 });
  const g = r2.steps.byStep.ghost;
  assert.equal(g.samples, 0);
  assert.equal(g.p50, NOT_EVALUATED);
  assert.equal(g.totalMs, NOT_EVALUATED);
  assert.equal(g.shareOfSteps, NOT_EVALUATED, "an unmeasured step has no share — not 0%");
  assert.deepEqual(r2.topCosts.map((t) => t.step), ["real"]);
});

// ── the lock JOIN (per-ATTEMPT row, not per (task,runId)) ────────────────────────────────────────
test("locks: wait/hold are joined on the same row and the four classes partition the records", () => {
  const root = mkRoot();
  writeJsonl(root, STEP_TRACE_REL, [end("A", 1)]);
  writeJsonl(root, WORKER_OUTCOME_REL, [
    { task: "both", fan_in_lock_wait_ms: 100, mechanical_fan_in: { lockHoldSecs: 2 } },
    { task: "wait-only", fan_in_lock_wait_ms: 300, mechanical_fan_in: { lockHoldSecs: null } },
    { task: "hold-only", mechanical_fan_in: { lockHoldSecs: 1 } },
    { task: "neither" },
    { task: "non-numeric", fan_in_lock_wait_ms: null, mechanical_fan_in: { lockHoldSecs: null } },
  ]);
  const read = readJsonl(path.join(root, WORKER_OUTCOME_REL));
  const locks = buildLocks(read);

  assert.equal(locks.evaluated, true);
  assert.deepEqual(locks.join, { records: 5, both: 1, waitOnly: 1, holdOnly: 1, neither: 2 });
  assert.equal(
    locks.join.both + locks.join.waitOnly + locks.join.holdOnly + locks.join.neither,
    locks.join.records,
    "the join classes partition the records",
  );

  // wait: [100, 300] ⇒ p50 idx0 = 100, p95 idx1 = 300
  assert.deepEqual([locks.waitMs.n, locks.waitMs.p50, locks.waitMs.p95, locks.waitMs.max], [2, 100, 300, 300]);
  assert.equal(locks.waitMs.nonNumeric, 1, "fan_in_lock_wait_ms: null is present-but-unreadable");
  assert.equal(locks.waitMs.absent, 2, "hold-only and neither carry no wait field at all");
  // hold: 2s + 1s ⇒ [1000, 2000] ms ⇒ p50 idx0 = 1000, p95 idx1 = 2000
  assert.deepEqual([locks.holdMs.n, locks.holdMs.p50, locks.holdMs.p95, locks.holdMs.max], [2, 1000, 2000, 2000]);
  assert.equal(locks.holdMs.nonNumeric, 2, "lockHoldSecs: null is present-but-unreadable (two rows)");
  assert.equal(locks.holdMs.absent, 1, "neither carries no mechanical_fan_in at all");
  // joined span: only the `both` row ⇒ 100 + 2000 = 2100
  assert.deepEqual([locks.joinedSpanMs.n, locks.joinedSpanMs.p50], [1, 2100]);
  // means 200 vs 1500 ⇒ inside 10× ⇒ comparable (not "one half dominates")
  assert.equal(locks.dominatedBy, "comparable");
});

test("locks: a wait mean far above the hold mean reads as wait-dominated", () => {
  const root = mkRoot();
  writeJsonl(root, STEP_TRACE_REL, [end("A", 1)]);
  writeJsonl(root, WORKER_OUTCOME_REL, [{ task: "a", fan_in_lock_wait_ms: 100000, mechanical_fan_in: { lockHoldSecs: 1 } }]);
  const locks = buildLocks(readJsonl(path.join(root, WORKER_OUTCOME_REL)));
  assert.equal(locks.dominatedBy, "wait");
  assert.match(locks.nextAction, /排队/);
});

test("locks: a missing worker-outcome carrier is NOT-EVALUATED (never 0=clean)", () => {
  const root = mkRoot();
  writeJsonl(root, STEP_TRACE_REL, [end("A", 10)]);
  const report = buildReport({ root });
  assert.equal(report.steps.evaluated, true, "the trace half still reads");
  assert.equal(report.locks.evaluated, false);
  assert.match(report.locks.reason, /worker-outcome-unreadable/);
  assert.equal(report.locks.waitMs.p50, NOT_EVALUATED);
  assert.equal(report.evaluated, false, "the whole report is not evaluated while the lock half is unreadable");
});

// ── malformed lines: counted, not fatal, not silently dropped ───────────────────────────────────
test("a malformed line is counted and does not void the readable records", () => {
  const root = mkRoot();
  writeJsonl(root, STEP_TRACE_REL, [end("A", 10), "{ this is not json", end("A", 30)]);
  writeJsonl(root, WORKER_OUTCOME_REL, [{ task: "a", fan_in_lock_wait_ms: 1, mechanical_fan_in: { lockHoldSecs: 1 } }]);
  const report = buildReport({ root });
  assert.equal(report.sources.stepTrace.malformed, 1);
  assert.equal(report.steps.byStep.A.n, 2, "the two readable records still count");
  assert.equal(report.evaluated, true);
});

// ── named next actions ──────────────────────────────────────────────────────────────────────────
test("top costs carry a NAMED next action with the reading as its basis", () => {
  const report = buildReport({ root: knownFixture(), topN: 3 });
  assert.ok(report.topCosts.length > 0);
  for (const t of report.topCosts) {
    assert.ok(t.nextAction.includes(actionFor(t.step)), "the action text is the step family's action");
    assert.match(t.nextAction, /依据：n=\d+/);
    assert.ok(t.totalMs > 0);
  }
  // shares are a partition of the measured step time (within rounding)
  const share = report.topCosts.reduce((a, t) => a + (typeof t.shareOfSteps === "number" ? t.shareOfSteps : 0), 0);
  assert.ok(share <= 100.0001, `top-cost shares must not exceed 100% (got ${share})`);
  assert.equal(report.nextActions.length, report.topCosts.length + 1, "one action per top cost plus the lock verdict");
  assert.equal(actionFor("some-unknown-step"), actionFor("another-unknown"), "unknown steps share the default action");
  assert.notEqual(actionFor("merge-develop"), actionFor("suite-end"), "different families get different actions");
});

// ── Contract `measure`: the CLI surface ─────────────────────────────────────────────────────────
function runCli(args) {
  try {
    const stdout = execFileSync(process.execPath, ["--no-warnings", "--experimental-strip-types", SCRIPT, ...args], {
      encoding: "utf8",
    });
    return { code: 0, stdout };
  } catch (e) {
    return { code: e.status, stdout: String(e.stdout || ""), stderr: String(e.stderr || "") };
  }
}

test("measure: --root . --json emits steps and locks, exit 0", () => {
  const root = knownFixture();
  const { code, stdout } = runCli(["--root", root, "--json"]);
  assert.equal(code, 0, stdout);
  const doc = JSON.parse(stdout);
  assert.ok("steps" in doc, "the Contract names a `steps` field");
  assert.ok("locks" in doc, "the Contract names a `locks` field");
  assert.equal(doc.evaluated, true);
  assert.equal(doc.steps.byStep["merge-develop"].p50, 30);
  assert.equal(doc.locks.waitMs.p50, 100);
  assert.equal(doc.topCosts.length, 3, "the default top-N is 3");
});

test("measure: --top is honoured and out-of-range values are usage errors", () => {
  const root = knownFixture();
  const one = JSON.parse(runCli(["--root", root, "--json", "--top", "1"]).stdout);
  assert.equal(one.topCosts.length, 1);
  const zero = JSON.parse(runCli(["--root", root, "--json", "--top", "0"]).stdout);
  assert.equal(zero.topCosts.length, 0, "--top 0 is a valid empty ranking, not a crash");
  assert.equal(runCli(["--root", root, "--top", "abc"]).code, 2);
  assert.equal(runCli(["--nope"]).code, 2);
});

test("measure: an unreadable root exits 3 (NOT-EVALUATED), never 0", () => {
  const root = mkRoot(); // no carriers
  const { code, stdout } = runCli(["--root", root, "--json"]);
  assert.equal(code, 3);
  const doc = JSON.parse(stdout);
  assert.equal(doc.evaluated, false);
  assert.ok(doc.reason);
});

// ── read-only by construction ──────────────────────────────────────────────────────────────────
test("read-only: the reported carriers are unchanged by a run", () => {
  const root = knownFixture();
  const trace = path.join(root, STEP_TRACE_REL);
  const outcome = path.join(root, WORKER_OUTCOME_REL);
  const before = [fs.readFileSync(trace, "utf8"), fs.readFileSync(outcome, "utf8")];
  const listing = fs.readdirSync(path.join(root, ".quay")).sort();
  runCli(["--root", root, "--json"]);
  assert.deepEqual([fs.readFileSync(trace, "utf8"), fs.readFileSync(outcome, "utf8")], before);
  assert.deepEqual(fs.readdirSync(path.join(root, ".quay")).sort(), listing, "no carrier is written");
});

test("buildSteps is a pure function of the read records (no ambient clock)", () => {
  const read = {
    records: [begin("A"), end("A", 42)],
    present: true,
    error: null,
    malformed: 0,
  };
  const a = buildSteps(read);
  const b = buildSteps(read);
  assert.deepEqual(a, b);
});
