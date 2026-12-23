// @test-group engine
// quay-report-snapshot.test.mjs — the FROZEN input of a full-history report run
// (task gap-quay-full-history-report-generation, AC1, GOAL-920 S3).
//
// Each arm names the claim it settles:
//   A  the snapshot id is the CONTENT: the same reading is the same id (frozenAt is metadata), and
//      one changed body/title byte is a DIFFERENT id.
//   B  the snapshot file is IMMUTABLE: re-writing the same reading is a no-op; a different document
//      under an existing id THROWS instead of replacing the input an old report cites.
//   C  NO MIXED INSTANT: a run prepared from v1 and executed while v2 is the live reading produces
//      a report whose section sourceHash values are v1's; `validate` against v2 says `stale`.
//   D  OLD REPORTS ARE RETAINED: a second run over v2 yields `current`; the first run's report is
//      still readable and `validate` still says `stale` — never overwritten.
//   E  INCOMPLETE READING IS STATED: a malformed task file makes `snapshot.complete:false` (the
//      tasks that DID parse are still frozen) instead of silently reading as a whole store.
//   F  FAILURE / CANCELLATION / UNAVAILABLE-TOKENS are three INDEPENDENT states: a failed run writes
//      no report and leaves `latest` at the previous success; a cancelled run writes no report; a
//      succeeded deterministic run carries `usage.actual:null, unavailable:true` (not a failure).
//   G  the frozen snapshot survives a cache wipe: the report input is not the semantic cache.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA, scanTaskSections } = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { buildTaskSemanticKeys, workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { createSemanticStore } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { freezeTaskReading, readFrozenSnapshot, writeFrozenSnapshot, snapshotFilePath } = await import(mod("packages/quay/src/report/report-snapshot.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { validateReport, latestReport, showReport } = await import(mod("packages/quay/src/report/report-readings.ts"));
const { readReport, buildRunStatus } = await import(mod("packages/quay/src/report/report-run-store.ts"));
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

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const CONTRACT_BODY = bodyOf([
  ["Contract", long("contract")],
  ["Acceptance Criteria", `- [ ] ${long("ac")}`],
  ["Definition of Done", long("dod")],
]);
const FINDING_BODY = bodyOf([
  ["Finding", long("finding")],
  ["AC", `- [ ] ${long("finding ac")}`],
  ["DoD", long("finding dod")],
]);

function task(id, body, extra = {}) {
  return { id, title: `task ${id}`, status: "ready", labels: ["gap"], depends_on: [], body, ...extra };
}

/** The S1 namespace (what a cache with no routine written under it is read as). */
function namespaceOf(root, servedModel = "unassigned") {
  return {
    servedModel,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    scope: workspaceScopeFor(root),
  };
}

/** Seed one extraction object per canonical section — the cache HIT path. */
function seedCache(root, tasks, ns) {
  const store = createSemanticStore({ root, scope: ns.scope });
  let written = 0;
  for (const t of tasks) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: ns.scope,
      task: t,
      servedModel: ns.servedModel,
      canonicalizationVersion: ns.canonicalizationVersion,
      extractionContract: ns.extractionContract,
      promptSchema: ns.promptSchema,
    });
    for (const { section, fingerprint } of keys.sections) {
      store.writeObject({
        fingerprint: fingerprint.key,
        workspaceScope: ns.scope,
        taskId: keys.taskId,
        shape: keys.shape,
        slot: section.slot,
        occurrence: section.occurrence,
        sourceHash: section.sourceHash,
        canonicalizationVersion: ns.canonicalizationVersion,
        extractionContract: ns.extractionContract,
        promptSchema: ns.promptSchema,
        servedModel: ns.servedModel,
        extractedAt: "2026-12-16T00:00:00.000Z",
        payload: { summary: `summary of ${keys.taskId} ${section.slot}`, claims: [`claim about ${keys.taskId} ${section.slot}`], entities: [], openQuestions: [], version: "quay-task-semantic-extract/v1" },
      });
      written += 1;
    }
  }
  store.rebuildIndex();
  return written;
}

function sourceHashesOf(taskLike) {
  return scanTaskSections(taskLike.body).sections.map((s) => `${s.slot}#${s.occurrence}:${s.sourceHash}`);
}

function reportHashesOf(report, taskId) {
  const row = report.tasks.find((t) => t.taskId === taskId);
  assert.ok(row, `report must carry task ${taskId}`);
  return row.sections.map((s) => `${s.slot}#${s.occurrence}:${s.sourceHash}`);
}

test("A snapshot id is the content, not the clock", async () => {
  const root = tmp("rep-snap-id-");
  const v1 = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  const first = freezeTaskReading({ tasks: v1, provider: "native" }, { root, now: () => new Date("2026-12-16T00:00:00Z") });
  const again = freezeTaskReading({ tasks: v1, provider: "native" }, { root, now: () => new Date("2027-01-01T00:00:00Z") });
  assert.equal(first.snapshotId, again.snapshotId, "the same reading must be the same snapshot id");
  assert.notEqual(first.frozenAt, again.frozenAt, "frozenAt is metadata and must differ");
  assert.match(first.snapshotId, /^snap:[a-f0-9]{64}$/);

  const retitled = freezeTaskReading({ tasks: [task("gap-a", CONTRACT_BODY, { title: "a different title" })], provider: "native" }, { root });
  assert.notEqual(retitled.snapshotId, first.snapshotId, "a title change changes the frozen reading's identity");

  const edited = freezeTaskReading({ tasks: [task("gap-a", CONTRACT_BODY.replace("contract:", "contract, revised:")), task("gap-b", FINDING_BODY)], provider: "native" }, { root });
  assert.notEqual(edited.snapshotId, first.snapshotId, "one body byte must change the snapshot id");
});

test("B the snapshot file is immutable (same reading no-op; different document throws)", async () => {
  const root = tmp("rep-snap-imm-");
  const snap = freezeTaskReading({ tasks: [task("gap-a", CONTRACT_BODY)], provider: "native" }, { root });
  const first = writeFrozenSnapshot(root, snap);
  assert.equal(first.created, true);
  const second = writeFrozenSnapshot(root, snap);
  assert.equal(second.created, false, "re-writing the same frozen reading must not rewrite the file");
  assert.equal(readFrozenSnapshot(root, snap.snapshotId).state, "ok");

  const tampered = { ...snap, tasks: snap.tasks.map((t) => ({ ...t, body: t.body + "\n## Contract\nappended after the freeze\n" })) };
  // The tampered document no longer hashes to its own id: refuse it by name, in both directions.
  assert.throws(() => writeFrozenSnapshot(root, tampered), /hash|content|refus/i);
  const onDisk = JSON.parse(fs.readFileSync(snapshotFilePath(root, snap.snapshotId), "utf8"));
  assert.equal(onDisk.tasks[0].body, snap.tasks[0].body, "the installed snapshot must not be replaced");
});

test("C a run reads the FROZEN snapshot: a live edit cannot mix instants, and validate says stale", async () => {
  const root = tmp("rep-snap-mix-");
  const ns = namespaceOf(root);
  const v1 = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  seedCache(root, v1, ns);
  const prepared = prepareReportRun({ root, tasks: v1, provider: "native", namespace: ns, runId: "rep-mix-1" });
  assert.equal(prepared.snapshot.taskCount, 2);

  // The live store changes BETWEEN prepare and execute. execute() is not given the tasks at all; the
  // only input it can read is the frozen snapshot.
  const v2 = [task("gap-a", CONTRACT_BODY.replace("contract:", "contract, live edit:")), task("gap-b", FINDING_BODY), task("gap-c", CONTRACT_BODY)];
  const result = await executeReportRun({ root, runId: prepared.runId });
  assert.equal(result.run.phase, "succeeded", "the deterministic run must succeed: " + result.error);
  assert.ok(result.report, "a succeeded run must carry its report");
  assert.deepEqual(reportHashesOf(result.report, "gap-a"), sourceHashesOf(v1[0]), "the report must carry the FROZEN source hashes");
  assert.notDeepEqual(reportHashesOf(result.report, "gap-a"), sourceHashesOf(v2[0]), "the live edit must not appear in the report");
  assert.equal(result.report.tasks.some((t) => t.taskId === "gap-c"), false, "a task added after the freeze must not appear");

  const stale = validateReport(root, { runId: prepared.runId, currentTasks: v2 });
  assert.equal(stale.evaluated, true, "a stale report is still an evaluated report: " + stale.reason);
  assert.equal(stale.freshness.state, "stale");
  assert.equal(stale.freshness.diff.changed.some((c) => c.taskId === "gap-a" && c.bodyChanged), true);
  assert.deepEqual(stale.freshness.diff.addedTaskIds, ["gap-c"]);
  assert.equal(stale.citations.invalid.length, 0, "every claim must still cite the frozen snapshot");

  const current = validateReport(root, { runId: prepared.runId, currentTasks: v1 });
  assert.equal(current.freshness.state, "current");
});

test("D old reports are retained: a second run over v2 is current, the first stays stale", async () => {
  const root = tmp("rep-snap-retain-");
  const ns = namespaceOf(root);
  const v1 = [task("gap-a", CONTRACT_BODY)];
  seedCache(root, v1, ns);
  // Both runs are MODEL runs (production adapter, replayed host): since AC-1004 only a report with
  // `modelSynthesis.modelCalls > 0` may move `latest`, so this arm's 「latest names the newest run」
  // assertion is exercised on runs that are genuinely eligible — not by weakening the assertion.
  const first = await (async () => {
    const prepared = prepareReportRun({ root, tasks: v1, provider: "native", namespace: ns, runId: "rep-retain-1", synthesis: MODEL_SYNTHESIS });
    return executeReportRun({ root, runId: prepared.runId, ...replayExecuteOptions() });
  })();
  assert.equal(first.run.phase, "succeeded", first.error);
  assert.equal(first.run.latestPromotion?.moved, true, `the first model run holds latest: ${JSON.stringify(first.run.latestPromotion?.reasons)}`);

  const v2 = [task("gap-a", CONTRACT_BODY.replace("contract:", "contract, second version:"))];
  const second = await (async () => {
    const prepared = prepareReportRun({ root, tasks: v2, provider: "native", namespace: ns, runId: "rep-retain-2", synthesis: MODEL_SYNTHESIS });
    return executeReportRun({ root, runId: prepared.runId, ...replayExecuteOptions() });
  })();
  assert.equal(second.run.phase, "succeeded", second.error);
  assert.notEqual(second.report.reportId, first.report.reportId);

  const firstAfter = readReport(root, "rep-retain-1");
  assert.equal(firstAfter.state, "ok", "the first report must still be on disk");
  assert.equal(firstAfter.report.reportId, first.report.reportId);
  assert.equal(validateReport(root, { runId: "rep-retain-1", currentTasks: v2 }).freshness.state, "stale");
  assert.equal(validateReport(root, { runId: "rep-retain-2", currentTasks: v2 }).freshness.state, "current");

  const latest = readLatest(root);
  assert.equal(latest.state, "ok");
  assert.equal(latest.pointer.runId, "rep-retain-2", "latest must point at the newest ELIGIBLE report");
  const latestDoc = latestReport(root, v2);
  assert.equal(latestDoc.summary.freshness, "current");
});

test("E an incomplete store reading is stated, never a silent whole-store claim", async () => {
  const root = tmp("rep-snap-incomplete-");
  const snap = freezeTaskReading(
    { tasks: [task("gap-a", CONTRACT_BODY)], malformed: [{ file: "tasks/broken.md", error: "unparseable frontmatter" }], provider: "native" },
    { root },
  );
  assert.equal(snap.complete, false);
  assert.equal(snap.taskCount, 1, "the task that did parse is still frozen");
  const ns = namespaceOf(root);
  const prepared = prepareReportRun({ root, tasks: [task("gap-a", CONTRACT_BODY)], malformed: [{ file: "tasks/broken.md", error: "unparseable frontmatter" }], provider: "native", namespace: ns, runId: "rep-incomplete-1" });
  const result = await executeReportRun({ root, runId: prepared.runId });
  assert.equal(result.run.phase, "succeeded", result.error);
  assert.equal(result.report.snapshot.complete, false, "the report must carry the incomplete reading");
});

test("F failure / cancellation / unavailable tokens are independent states", async () => {
  const root = tmp("rep-snap-states-");
  const ns = namespaceOf(root);
  const tasks = [task("gap-a", CONTRACT_BODY)];
  seedCache(root, tasks, ns);

  // A MODEL run first, so 「a failed run must not move latest」 has a pointer to leave alone
  // (AC-1004: a deterministic run is never eligible, so it could not provide that baseline).
  const modelPrepared = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-state-model", synthesis: MODEL_SYNTHESIS });
  const modelRun = await executeReportRun({ root, runId: modelPrepared.runId, ...replayExecuteOptions() });
  assert.equal(modelRun.run.phase, "succeeded", modelRun.error);
  assert.equal(readLatest(root).pointer.runId, "rep-state-model", "a model run holds the formal pointer");

  const okPrepared = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-state-ok" });
  const ok = await executeReportRun({ root, runId: okPrepared.runId });
  assert.equal(ok.run.phase, "succeeded", ok.error);
  assert.equal(ok.report.usage.actual, null, "a deterministic run reports no actual tokens");
  assert.equal(ok.report.usage.unavailable, true, "unavailable usage is its own state");
  assert.equal(ok.report.usage.source, "estimate");
  assert.equal(ok.report.usage.estimated > 0, true, "the planner's estimate is still published");
  // …and, since AC-1004, it writes its report WITHOUT taking the pointer.
  assert.equal(readReport(root, "rep-state-ok").state, "ok", "the deterministic report is still written");
  assert.equal(ok.run.latestPromotion?.moved, false, "a deterministic run does not move the formal pointer");
  assert.ok(
    ok.run.latestPromotion.reasons.some((r) => r.includes("modelSynthesis")),
    `the refusal is named: ${JSON.stringify(ok.run.latestPromotion.reasons)}`,
  );
  assert.equal(readLatest(root).pointer.runId, "rep-state-model", "the pointer still names the model run");

  // FAILURE: a real injected phase failure — no report, latest untouched.
  const failPrepared = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-state-fail" });
  const failed = await executeReportRun({ root, runId: failPrepared.runId, failAt: "map" });
  assert.equal(failed.run.phase, "failed");
  assert.match(failed.run.error, /injected failure at map/);
  assert.equal(readReport(root, "rep-state-fail").state, "absent", "a failed run must write NO report");
  assert.equal(readLatest(root).pointer.runId, "rep-state-model", "a failed run must not move latest");
  assert.equal(failed.run.latestPromotion, undefined, "a run that wrote no report took no promotion verdict");
  const failedShow = showReport(root, "rep-state-fail");
  assert.equal(failedShow.state, "not-ready", "a failed run is NOT 「absent」 — the run exists");
  assert.equal(failedShow.runPhase, "failed");
  assert.equal(buildRunStatus(root, "rep-state-fail").carriers.report, "absent");

  // CANCELLATION: observed at a phase boundary; no report; its own terminal state.
  const cancelPrepared = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-state-cancel" });
  let checks = 0;
  const cancelled = await executeReportRun({ root, runId: cancelPrepared.runId, cancelCheck: () => { checks += 1; return checks >= 3; } });
  assert.equal(cancelled.run.phase, "cancelled");
  assert.equal(cancelled.error, null, "cancellation is not a failure");
  assert.equal(readReport(root, "rep-state-cancel").state, "absent");
  const status = buildRunStatus(root, "rep-state-cancel");
  assert.equal(status.phase, "cancelled");
  assert.equal(status.reportReady, false);
  assert.equal(status.carriers.cancel, "absent", "an in-process cancel check writes no cancel fact");

  // The cancel FACT path (the CLI/MCP surface) is write-once and readable independently.
  const { requestCancel, readCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
  const firstCancel = requestCancel(root, "rep-state-cancel", "operator request");
  const secondCancel = requestCancel(root, "rep-state-cancel", "operator request again");
  assert.equal(firstCancel.written, true);
  assert.equal(secondCancel.written, false, "the cancellation fact is write-once");
  assert.equal(readCancel(root, "rep-state-cancel").state, "ok");
});

test("G the report input survives a cache wipe (the snapshot, not the cache, is the input)", async () => {
  const root = tmp("rep-snap-wipe-");
  const ns = namespaceOf(root);
  const tasks = [task("gap-a", CONTRACT_BODY), task("gap-b", FINDING_BODY)];
  const seeded = seedCache(root, tasks, ns);
  assert.equal(seeded > 0, true, "fixture must seed a real cache");
  const prepared = prepareReportRun({ root, tasks, provider: "native", namespace: ns, runId: "rep-wipe-1" });
  fs.rmSync(path.join(root, ".quay", "semantic-cache"), { recursive: true, force: true });
  const result = await executeReportRun({ root, runId: prepared.runId });
  assert.equal(result.run.phase, "succeeded", result.error);
  assert.equal(result.report.coverage.sections > 0, true);
  assert.equal(result.report.items.length >= result.report.coverage.sections, true, "every section must still be covered by an item");
  assert.equal(result.report.claims.length, 0, "no cache ⇒ no semantic claims, and none invented");
  assert.equal(readFrozenSnapshot(root, prepared.snapshot.snapshotId).state, "ok");
  assert.equal(readRun(root, prepared.runId).state, "ok");
});
