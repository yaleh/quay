// @test-group engine
// quay-report-claude-map-reduce-replay.test.mjs — the REPLAY contract of the report's Claude
// map/reduce (task gap-quay-report-claude-map-reduce-execution, AC2; GOAL-920 S3).
//
//   A  MANY BATCHES + RECURSIVE REDUCE — a small planner budget forces 9 map batches and a
//      three-level reduce; a recorded synthetic answer drives every level, and EVERY surviving
//      claim's citation is independently re-derived from the frozen snapshot (a claim that cannot be
//      traced to a section of the snapshot fails the arm).
//   B  ONE FAILING SHARD PUBLISHES NOTHING — a replayed failure on the second shard leaves no
//      report for that run, does not move the formal `latest` pointer, keeps the phase attempts that
//      did complete, and leaves the frozen snapshot and the extraction cache untouched (resume).
//   C  NO REAL MODEL — every arm here injects its model seam; the production adapter is the ONLY
//      process-spawning file in `report/`, it reaches the launcher through a process boundary
//      (`plugin/scripts/report-model-host.ts`, never an import), and no test in this repo calls it
//      without an injected `spawn`.
//
// WHY A SEPARATE FILE FROM quay-report-map-reduce-replay.test.mjs: that file is the PLANNER +
// deterministic/replay contract of the original report task (GOAL-920 S3, gap-quay-full-history-
// report-generation) and its claims are pinned by that task's ACs. This file carries the arms the
// CLAUDE-EXECUTION task adds (multi-batch recursion, shard-failure non-publication, single spawn
// site) so neither task's evidence is carried by a file the other one owns.
//
// Run: node --test plugin/test/quay-report-claude-map-reduce-replay.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { planMapReduce } = await import(mod("packages/quay/src/report/report-planner.ts"));
const { buildReportUnits, executeWithModel, verifyClaims } = await import(mod("packages/quay/src/report/report-map-reduce.ts"));
const { freezeTaskReading } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { readReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { readRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { readLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));
const { MODEL_SYNTHESIS, replayExecuteOptions } = await import("./helpers/report-model-replay.mjs");

const createdDirs = [];
const tmp = (prefix) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  createdDirs.push(dir);
  return dir;
};
process.on("exit", () => {
  for (const dir of createdDirs) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* already gone */ }
  }
});

const long = (label, chars) => `${label} `.repeat(Math.ceil(chars / (label.length + 1))).slice(0, chars);
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const task = (id, body) => ({ id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body });
const nsFor = (root) => ({
  servedModel: "unassigned",
  promptSchema: "quay-section-extract-prompt/v1",
  extractionContract: "quay-section-extraction/v1",
  canonicalizationVersion: "quay-section-canonicalization/v1",
  root,
});

test("A a multi-batch / recursive-reduce replay answers every planned call and every claim re-derives", async () => {
  const root = tmp("rep-claude-deep-");
  // 72 tasks × 3 canonical sections, ~180 chars each. With this budget the planner produces
  // 9 map batches and a THREE-level reduce (levels 2/2/1) — a shape the fixture cannot fake.
  const tasks = Array.from({ length: 72 }, (_, i) =>
    task(`gap-t${i}`, bodyOf([
      ["Contract", long(`contract ${i}`, 180)],
      ["Acceptance Criteria", `- [ ] ${long(`ac ${i}`, 180)}`],
      ["Definition of Done", long(`dod ${i}`, 180)],
    ])),
  );
  const snapshot = freezeTaskReading({ tasks, provider: "native" }, { root });
  const built = buildReportUnits({ root, snapshot, ...nsFor(root) });
  const plan = planMapReduce(built.units, { contextTokens: 2_000, outputReserveTokens: 200, callOverheadTokens: 100, unitOverheadTokens: 24 });
  assert.equal(plan.evaluated, true, plan.reason);
  assert.equal(plan.batches.length > 1, true, "the fixture must span multiple map batches");
  assert.equal(plan.reduce.depth >= 2, true, "the fixture must force a recursive reduce");
  const unitById = new Map(built.units.map((u) => [u.unitId, u]));

  // RECORDED synthetic answers — the shape a launcher's result event is parsed into. ⛔ No model.
  const calls = [];
  const call = async (request) => {
    calls.push({ kind: request.kind, id: request.id, level: request.kind === "reduce" ? request.level : 0 });
    if (request.kind === "map") {
      return { claims: request.units.map((u) => ({ text: `replay map ${u.unitId}`, unitId: u.unitId })), usage: { actualTokens: 3 } };
    }
    return { claims: request.claims.map((c) => ({ text: `replay reduce ${c.claimId}`, claimId: c.claimId })), usage: { actualTokens: 2 } };
  };
  const result = await executeWithModel(plan, unitById, call, { concurrency: 3 });
  assert.equal(result.rejected.length, 0, JSON.stringify(result.rejected));
  assert.equal(calls.length, plan.totals.modelCalls, "one replayed answer per planned call, at every level");
  assert.equal(calls.filter((c) => c.kind === "map").length, plan.batches.length, "every map batch was answered");
  assert.equal(calls.filter((c) => c.kind === "reduce").length, plan.reduce.levels.reduce((n, l) => n + l.items.length, 0));
  assert.equal(new Set(calls.filter((c) => c.kind === "reduce").map((c) => c.level)).size >= 2, true, "at least two reduce levels ran");
  assert.equal(result.execution.seamCalls, plan.totals.modelCalls);
  assert.equal(result.execution.reusedShards, 0);

  // Each claim's citation is checked against the FROZEN snapshot (not against the answers).
  const verification = verifyClaims(result.claims, { snapshot, root, ...nsFor(root) });
  assert.equal(verification.evaluated, true, verification.reason);
  assert.equal(verification.invalid.length, 0, JSON.stringify(verification.invalid.slice(0, 3)));
  assert.equal(verification.checked, result.claims.length, "every claim was checked, not a sample");
});

test("B one failing shard publishes no report, leaves `latest` alone and preserves the resume inputs", async () => {
  const root = tmp("rep-claude-fail-");
  const tasks = [
    task("gap-a", bodyOf([["Contract", long("contract", 160)], ["Acceptance Criteria", `- [ ] ${long("ac", 160)}`], ["Definition of Done", long("dod", 160)]])),
    task("gap-b", bodyOf([["Finding", long("finding", 160)], ["AC", `- [ ] ${long("fac", 160)}`], ["DoD", long("fdod", 160)]])),
  ];
  const ns = nsFor(root);
  const snapshot = freezeTaskReading({ tasks, provider: "native" }, { root });
  const built = buildReportUnits({ root, snapshot, ...ns });
  const plan = planMapReduce(built.units, { contextTokens: 2_000, outputReserveTokens: 200, callOverheadTokens: 100, unitOverheadTokens: 24 });
  assert.equal(plan.evaluated, true, plan.reason);

  // ① a first run that succeeds — this is what `latest` will name.
  const good = async (request) =>
    request.kind === "map"
      ? { claims: request.units.map((u) => ({ text: `ok ${u.unitId}`, unitId: u.unitId })) }
      : { claims: request.claims.map((c) => ({ text: `ok ${c.claimId}`, claimId: c.claimId })) };
  // The baseline run must be one the promotion gate (AC-1004) ACCEPTS: `call:`-injected seams record
  // `modelSynthesis.modelCalls:0`, so it runs the production adapter with a REPLAYED host instead
  // (still no model process — see plugin/test/helpers/report-model-replay.mjs).
  const prepared1 = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-replay-good", synthesis: MODEL_SYNTHESIS });
  const first = await executeReportRun({ root, runId: prepared1.runId, ...replayExecuteOptions() });
  assert.equal(first.run.phase, "succeeded", first.error);
  assert.equal(first.run.latestPromotion?.moved, true, `the baseline model run holds the pointer: ${JSON.stringify(first.run.latestPromotion?.reasons)}`);
  const pointer = readLatest(root);
  assert.equal(pointer.state, "ok");
  assert.equal(pointer.pointer.runId, "rep-replay-good");

  // ② a second run whose SECOND shard fails.
  let shard = 0;
  const flaky = async (request) => {
    shard += 1;
    if (shard === 2) throw new Error(`shard ${request.id} answered 429 (replay fault injection)`);
    return good(request);
  };
  const prepared2 = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-replay-bad" });
  const second = await executeReportRun({ root, runId: prepared2.runId, call: flaky });
  assert.equal(second.run.phase, "failed");
  assert.match(second.run.error, /429/);
  assert.equal(readReport(root, prepared2.runId).state, "absent", "a failed run writes NO report");
  assert.equal(readLatest(root).pointer.runId, "rep-replay-good", "the formal latest pointer did not move");
  assert.equal(readLatest(root).pointer.reportId, pointer.pointer.reportId, "nor did its reportId");

  // The phase ledger survives for resume — and it is a STARTED/COMPLETED PAIR per phase: the phase
  // the model call died in is recorded as started but NOT completed (that dangling record is exactly
  // what a resume continues from), while every phase before it is complete.
  const failedRun = readRun(root, prepared2.runId).run;
  assert.equal(failedRun.phase, "failed");
  assert.deepEqual(
    failedRun.phases.map((p) => `${p.phase}:${p.status ?? "completed"}`),
    ["freeze:started", "freeze:completed", "scan:started", "scan:completed", "plan:started", "plan:completed", "map:started"],
    "each phase is a started/completed pair; the phase the run died in has no completed record",
  );
  assert.equal(failedRun.phases.every((p) => p.attempt === 1), true, "a first (never resumed) execution is attempt 1 throughout");
  assert.equal(failedRun.phases.every((p) => p.attempt >= 1 && typeof p.at === "string" && typeof p.wallMs === "number"), true);

  // …and so do the frozen snapshot and every extraction object the run read.
  const again = buildReportUnits({ root, snapshot, ...ns });
  assert.equal(again.coverage.sections, built.coverage.sections, "no canonical section was lost");
  assert.equal(again.coverage.hit, built.coverage.hit, "no extraction object was lost");
});

test("C no real model is called: every seam here is injected, and report/ has ONE gated spawn site", () => {
  // The module set is NAMED, not discovered: a test that scans a repo directory is an undeclared
  // scan-type test under the scoped gate's scan-scope audit.
  const dir = path.join(REPO_ROOT, "packages", "quay", "src", "report");
  const pure = ["report-snapshot.ts", "report-planner.ts", "report-map-reduce.ts", "report-run-store.ts", "report-service.ts", "report-namespace.ts", "report-goal-carrier.ts", "report-readings.ts", "report-preview.ts", "run-store/layout.ts", "run-store/types.ts", "run-store/run-manifest.ts", "run-store/run-recovery.ts", "run-store/model-shards.ts", "run-store/latest-pointer.ts", "run-store/cancel-fact.ts"];
  for (const file of pure) {
    const src = fs.readFileSync(path.join(dir, file), "utf8");
    assert.equal(/from\s+["']node:child_process["']/.test(src), false, `${file} must not import child_process`);
    assert.equal(/from\s+["']\.\.\/\.\.\/plugin\//.test(src), false, `${file} must not import plugin/ (reverse-edge ratchet)`);
    assert.equal(/\bspawn\(/.test(src), false, `${file} must not spawn a process`);
  }
  const adapter = fs.readFileSync(path.join(dir, "report-model-call.ts"), "utf8");
  assert.equal(/from\s+["']node:child_process["']/.test(adapter), true, "the production adapter is the ONE spawn site");
  assert.equal(/from\s+["']\.\.\/\.\.\/plugin\//.test(adapter), false, "even the adapter reaches the launcher through a PROCESS, never an import");
  assert.equal(/["']scripts\/report-model-host\.ts["']/.test(adapter), true, "the spawned host is named as a plugin-root-relative script");
  // Both arms above drive `executeWithModel`/`executeReportRun` with a `call` the test owns; the
  // production `spawnReportModelHost` is never reached by this file.
});
