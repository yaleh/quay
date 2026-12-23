// @test-group engine
// quay-report-map-reduce-replay.test.mjs — the CJK-aware planner and the replayable map/reduce
// (task gap-quay-full-history-report-generation, AC3, GOAL-920 S3).
//
//   A  CJK-AWARE TOKENS — a CJK code point costs one token; ASCII costs a quarter. A plan that used
//                         chars/4 would under-count a Chinese section by ~4× and overflow the window.
//   B  BATCH BUDGET     — every map batch's input + output reserve fits the context window; an
//                         oversized section is SPLIT into contiguous chunks (reported in `splits`),
//                         never truncated.
//   C  RECURSIVE REDUCE — when the pre-final reduce input would exceed the window, extra levels are
//                         inserted; every level fits and the FINAL reduce is exactly one fitting call.
//   D  REPLAY           — a synthetic, redacted model seam drives map+reduce; every surviving claim
//                         carries a citation that independently re-derives from the snapshot.
//   E  NEGATIVE         — a claim citing an unknown unit/claim is REJECTED by name, and a run whose
//                         model answer has unresolvable provenance FAILS instead of publishing.
//   F  NO REAL MODEL    — the report layer has no process-spawn/model-launcher import; the only model
//                         entry is the injected function, which the test owns.
//
// Run: node --test plugin/test/quay-report-map-reduce-replay.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { estimateTokens, splitTextByTokens, planMapReduce, DEFAULT_PLANNER_BUDGET } = await import(mod("packages/quay/src/report/report-planner.ts"));
const { buildReportUnits, deterministicExecute, executeWithModel, verifyClaims } = await import(mod("packages/quay/src/report/report-map-reduce.ts"));
const { freezeTaskReading } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { readReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));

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

const CJK = "任务语义抽取必须覆盖整个任务库的每一个规范章节，报告生成只能复用已经存在的抽取对象，缺失的部分必须显式记录，绝不能静默截断或伪造结论。";
const cjkText = (chars) => CJK.repeat(Math.ceil(chars / CJK.length)).slice(0, chars);
const asciiLong = (label, chars) => `${label} `.repeat(Math.ceil(chars / (label.length + 1))).slice(0, chars);
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const task = (id, body, extra = {}) => ({ id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body, ...extra });
const nsFor = (root) => ({
  servedModel: "unassigned",
  promptSchema: "quay-section-extract-prompt/v1",
  extractionContract: "quay-section-extraction/v1",
  canonicalizationVersion: "quay-section-canonicalization/v1",
  root,
});

test("A the token estimator charges CJK one token per code point and ASCII a quarter", () => {
  assert.equal(estimateTokens(""), 0);
  assert.equal(estimateTokens("abcd"), 1);
  assert.equal(estimateTokens("abcdefgh"), 2);
  assert.equal(estimateTokens("中文"), 2, "two CJK characters are two tokens");
  assert.equal(estimateTokens("中a"), 2, "1 (CJK) + ceil(0.25) = 2");
  assert.equal(estimateTokens(CJK) >= CJK.length, true, "a CJK string is never under-counted");
  // A char/4 estimate would read ~4× smaller — the failure this estimator exists to prevent.
  assert.equal(estimateTokens(CJK) > Math.ceil(CJK.length / 4), true);
});

test("B every map batch fits, and an oversized section is split (reported, never truncated)", () => {
  const huge = cjkText(9_000);
  const normal = cjkText(400);
  const units = [
    { unitId: "big|contract#0", citation: { taskId: "big", slot: "contract", occurrence: 0, sourceHash: "sha256:big", sectionKey: "fp1:big" }, text: huge },
    ...Array.from({ length: 8 }, (_, i) => ({
      unitId: `n${i}|ac#0`,
      citation: { taskId: `n${i}`, slot: "ac", occurrence: 0, sourceHash: `sha256:n${i}`, sectionKey: `fp1:n${i}` },
      text: normal,
    })),
  ];
  const budget = { contextTokens: 4_000, outputReserveTokens: 300, callOverheadTokens: 100, unitOverheadTokens: 24 };
  const plan = planMapReduce(units, budget);
  assert.equal(plan.evaluated, true, plan.reason);
  assert.equal(plan.truncated, false);
  assert.equal(plan.inputBudgetTokens, 4_000 - 300 - 100);
  assert.equal(plan.splits.length, 1, "the oversized section must be split and reported");
  assert.equal(plan.splits[0].unitId, "big|contract#0");
  assert.equal(plan.splits[0].chunks > 1, true);
  assert.equal(plan.splits[0].chunkTokens.every((n) => n <= plan.inputBudgetTokens), true);
  for (const batch of plan.batches) {
    assert.equal(batch.withinBudget, true, `batch ${batch.batchId} must fit`);
    assert.equal(batch.inputTokens + batch.outputReserveTokens <= batch.contextTokens, true, `batch ${batch.batchId} input+reserve over context`);
  }
  // Every character of the big unit is still present across its chunks — no silent tail cut.
  const chunks = plan.chunks.filter((c) => c.sourceUnitId === "big|contract#0");
  assert.equal(chunks.map((c) => c.text).join(""), huge);
  assert.equal(chunks.every((c) => c.citation.chunk && c.citation.chunk.total === chunks.length), true);
  // Total planned input is a real reading, not a constant.
  assert.equal(plan.totals.mapInputTokens > 0, true);
});

test("C a pre-final reduce over the window recurses; every level fits and the final call is one", () => {
  const units = Array.from({ length: 2_000 }, (_, i) => ({
    unitId: `t${i}|contract#0`,
    citation: { taskId: `t${i}`, slot: "contract", occurrence: 0, sourceHash: `sha256:${i}`, sectionKey: `fp1:${i}` },
    text: asciiLong("x", 40),
  }));
  const budget = { contextTokens: 4_000, outputReserveTokens: 300, callOverheadTokens: 100, unitOverheadTokens: 24 };
  const plan = planMapReduce(units, budget);
  assert.equal(plan.evaluated, true, plan.reason);
  const naiveReduceInput = plan.batches.length * budget.outputReserveTokens;
  assert.equal(naiveReduceInput > budget.contextTokens, true, "fixture must make a single final reduce overflow");
  assert.equal(plan.reduce.depth >= 2, true, "the planner must insert reduce levels instead of overflowing");
  for (const level of plan.reduce.levels) {
    assert.equal(level.withinBudget, true, `reduce level ${level.level} must fit`);
    for (const item of level.items) {
      assert.equal(item.inputTokens + level.outputReserveTokens <= level.contextTokens, true, `reduce item ${item.itemId} over context`);
    }
  }
  const last = plan.reduce.levels[plan.reduce.levels.length - 1];
  assert.equal(last.items.length, 1, "the final level must be exactly ONE reduce call");
  assert.equal(plan.reduce.fits, true);
  assert.equal(plan.reduce.depth, plan.reduce.levels.length);
  assert.equal(plan.totals.modelCalls, plan.batches.length + plan.reduce.levels.reduce((n, l) => n + l.items.length, 0));
});

test("C2 an impossible budget is a NAMED reading, not a silent tail cut", () => {
  const plan = planMapReduce([{ unitId: "u", citation: { taskId: "u", slot: "ac", occurrence: 0, sourceHash: "s", sectionKey: "k" }, text: "some text" }], {
    contextTokens: 2_000,
    outputReserveTokens: 1_900,
    callOverheadTokens: 50,
    unitOverheadTokens: 24,
  });
  assert.equal(plan.evaluated, false);
  assert.match(plan.reason, /output reserve .* exceeds the input budget/);
  assert.equal(plan.truncated, false);
  assert.equal(plan.batches.length, 0, "no batch is planned from an impossible budget");
});

function fixtureRoot() {
  const root = tmp("rep-mr-");
  const tasks = [
    task("gap-a", bodyOf([["Contract", asciiLong("contract", 90)], ["Acceptance Criteria", `- [ ] ${asciiLong("ac", 90)}`], ["Definition of Done", asciiLong("dod", 90)]])),
    task("gap-b", bodyOf([["Finding", asciiLong("finding", 90)], ["AC", `- [ ] ${asciiLong("fac", 90)}`], ["DoD", asciiLong("fdod", 90)]])),
  ];
  return { root, tasks };
}

test("D a replay maps every unit and every surviving claim re-derives from the snapshot", async () => {
  const { root, tasks } = fixtureRoot();
  const snapshot = freezeTaskReading({ tasks, provider: "native" }, { root });
  const built = buildReportUnits({ root, snapshot, ...nsFor(root) });
  const plan = planMapReduce(built.units);
  assert.equal(plan.evaluated, true, plan.reason);
  const unitById = new Map(built.units.map((u) => [u.unitId, u]));

  const calls = [];
  const call = async (request) => {
    calls.push(request);
    if (request.kind === "map") {
      // Replay answer: one claim per unit, citing the unit the prompt named.
      return { claims: request.units.map((u) => ({ text: `replayed claim for ${u.unitId}`, unitId: u.unitId })), usage: { actualTokens: 10 } };
    }
    return { claims: request.claims.map((c) => ({ text: `replayed reduce of ${c.claimId}`, claimId: c.claimId })), usage: { actualTokens: 5 } };
  };
  const result = await executeWithModel(plan, unitById, call);
  assert.equal(result.rejected.length, 0, JSON.stringify(result.rejected));
  assert.equal(calls.length, plan.totals.modelCalls, "the seam must be called once per planned call");
  assert.equal(result.usage.calls, plan.totals.modelCalls);
  assert.equal(result.usage.actualTokens, plan.batches.length * 10 + result.reduceLevels.length * 5);
  assert.equal(result.usage.unavailable, false);
  assert.equal(result.claims.length, built.units.length, "each unit contributes exactly one replayed claim");
  assert.equal(result.claims.every((c) => c.source === "model"), true);

  const verification = verifyClaims(result.claims, { snapshot, root, ...nsFor(root) });
  assert.equal(verification.evaluated, true);
  assert.equal(verification.invalid.length, 0, JSON.stringify(verification.invalid));
  assert.equal(verification.valid, result.claims.length);
});

test("E a claim with fabricated provenance is rejected, and the run FAILS instead of publishing", async () => {
  const { root, tasks } = fixtureRoot();
  const snapshot = freezeTaskReading({ tasks, provider: "native" }, { root });
  const built = buildReportUnits({ root, snapshot, ...nsFor(root) });
  const plan = planMapReduce(built.units);
  const unitById = new Map(built.units.map((u) => [u.unitId, u]));

  let mapCalls = 0;
  const badCall = async (request) => {
    if (request.kind === "map") {
      mapCalls += 1;
      if (mapCalls === 1) {
        return {
          claims: [...request.units.map((u) => ({ text: `ok ${u.unitId}`, unitId: u.unitId })), { text: "a claim with no unit", unitId: "ghost-unit" }],
          usage: { actualTokens: 1 },
        };
      }
      return { claims: request.units.map((u) => ({ text: `ok ${u.unitId}`, unitId: u.unitId })), usage: { actualTokens: 1 } };
    }
    return { claims: request.claims.map((c) => ({ text: `ok ${c.claimId}`, claimId: c.claimId })), usage: { actualTokens: 1 } };
  };
  const direct = await executeWithModel(plan, unitById, badCall);
  assert.equal(direct.rejected.length, 1);
  assert.match(direct.rejected[0].reason, /UNKNOWN_UNIT/);
  assert.equal(direct.claims.length, built.units.length, "the fabricated claim is dropped, not re-pointed");

  mapCalls = 0; // a FRESH replay session: the service must see the fabricated first answer itself
  const prepared = prepareReportRun({ root, tasks, provider: "native", namespace: nsFor(root), runId: "rep-bad-provenance" });
  const run = await executeReportRun({ root, runId: prepared.runId, call: badCall });
  assert.equal(run.run.phase, "failed");
  assert.match(run.run.error, /citation did not resolve/);
  assert.equal(readReport(root, prepared.runId).state, "absent", "a report with unverifiable provenance must never be written");

  // A reduce claim citing an unknown input claim is likewise rejected.
  const reduceBad = async (request) => {
    if (request.kind === "map") return { claims: request.units.map((u) => ({ text: `m ${u.unitId}`, unitId: u.unitId })) };
    return { claims: [{ text: "invented", claimId: "claim:ghost" }] };
  };
  const reduceResult = await executeWithModel(plan, unitById, reduceBad);
  assert.equal(reduceResult.rejected.length > 0, true);
  assert.match(reduceResult.rejected[0].reason, /UNKNOWN_CLAIM/);
  assert.equal(reduceResult.claims.length, 0, "an invented reduce output cannot survive");
});

test("D2 deterministic execution keeps EVERY section covered and invents nothing", async () => {
  const { root, tasks } = fixtureRoot();
  const snapshot = freezeTaskReading({ tasks, provider: "native" }, { root });
  const built = buildReportUnits({ root, snapshot, ...nsFor(root) });
  assert.equal(built.coverage.hit, 0, "fixture has no extraction cache");
  const plan = planMapReduce(built.units);
  const result = deterministicExecute(plan, new Map(built.units.map((u) => [u.unitId, u])));
  assert.equal(result.claims.length, 0, "no cache ⇒ no claims");
  assert.equal(result.sections.length, built.coverage.sections, "every section is carried as a cited item");
  assert.equal(result.reduceLevels.length > 0, true);
  const verification = verifyClaims(result.sections.map((s) => ({ itemId: s.itemId, citation: s.citation })), { snapshot, root, ...nsFor(root) });
  assert.equal(verification.invalid.length, 0, JSON.stringify(verification.invalid));
});

test("F the report layer cannot spawn a model: the only seam is the injected function", () => {
  // The NINE pure report modules are named explicitly rather than discovered with `readdirSync`: a new
  // test that scans a repo directory is an undeclared scan-type test under the scoped gate's
  // scan-scope audit, and this arm does not need discovery to make its claim.
  const dir = path.join(REPO_ROOT, "packages", "quay", "src", "report");
  const files = ["report-snapshot.ts", "report-planner.ts", "report-map-reduce.ts", "report-run-store.ts", "report-service.ts", "report-namespace.ts", "report-goal-carrier.ts", "report-readings.ts", "report-preview.ts", "run-store/layout.ts", "run-store/types.ts", "run-store/run-manifest.ts", "run-store/run-recovery.ts", "run-store/model-shards.ts", "run-store/latest-pointer.ts", "run-store/cancel-fact.ts"];
  for (const file of files) {
    const src = fs.readFileSync(path.join(dir, file), "utf8");
    assert.equal(/from\s+["']node:child_process["']/.test(src), false, `${file} must not import child_process`);
    assert.equal(/from\s+["']\.\.\/\.\.\/plugin\//.test(src), false, `${file} must not import plugin/ (reverse-edge ratchet)`);
    assert.equal(/\bspawn\(/.test(src), false, `${file} must not spawn a process`);
  }
  const planner = fs.readFileSync(path.join(dir, "report-planner.ts"), "utf8");
  assert.equal(planner.includes("Date.now"), false, "the planner must not read the clock");
  assert.equal(planner.includes("ModelCall"), false, "the planner must not name a model-call seam");
});
