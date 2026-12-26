// @test-group engine
// quay-report-webui-contract.test.mjs — the Web UI / JSON API uses the SAME run/report documents
// as `quay report status/show/latest/validate`, across every run state
// (task gap-quay-report-webui-delivery, AC1, GOAL-920 S4).
//
// Arms:
//   A  schema identity — for queued / running / succeeded / failed / cancelled / cancel_requested
//      fixture runs, GET /reports/api/status|show|validate returns EXACTLY the documents built by
//      `buildRunStatus` / `showReport` / `validateReport` (deep-equal, same schema ids).
//   B  cancel_requested — a running run with a cancellation FACT is shown as `cancel_requested` on
//      the page (the UI-only derived phase) while the shared status document stays unchanged.
//   C  stale freshness  — after a task changes post-freeze, `/reports/api/latest`,
//      `/reports/api/validate` and the detail page all read `stale`, never `current`.
//   D  honest non-success — failed/queued/running/cancelled runs render no report body
//      (`data-report-present="false"`), and the error text is surfaced verbatim.
//   E  generate attach   — POST /reports/run while a run is active attaches to it (same runId, no
//      new run directory), and POST /reports/cancel is idempotent (second call writes nothing).

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpWorkspace } from "./helpers/tmp-workspace.mjs";
import { QUAY_NATIVE_CLI } from "../../packages/quay/test/helpers/cli-entry.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { createStore } = await import(mod("packages/quay-native/src/store.ts"));
const { startServer } = await import(mod("packages/quay/src/serve/serve.ts"));
const {
  CANONICALIZATION_VERSION,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_PROMPT_SCHEMA,
} = await import(mod("packages/quay/src/semantic/section-contract.ts"));
const { MODEL_NAMESPACE_UNASSIGNED } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { prepareReportRun, executeReportRun } = await import(mod("packages/quay/src/report/report-service.ts"));
const { showReport, latestReport, validateReport } = await import(mod("packages/quay/src/report/report-readings.ts"));
const { buildRunStatus } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { RUN_STEPS } = await import(mod("packages/quay/src/report/run-store/types.ts"));
const { createRunManifest, listRunIds, writeRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));
const { requestCancel } = await import(mod("packages/quay/src/report/run-store/cancel-fact.ts"));
const { MODEL_SYNTHESIS, replayExecuteOptions } = await import("./helpers/report-model-replay.mjs");

const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const CONTRACT_BODY = bodyOf([
  ["Contract", long("contract")],
  ["Acceptance Criteria", `- [ ] ${long("ac")}`],
  ["Definition of Done", long("dod")],
]);
const CONTRACT_BODY_V2 = bodyOf([
  ["Contract", long("contract revised")],
  ["Acceptance Criteria", `- [ ] ${long("ac revised")}`],
  ["Definition of Done", long("dod revised")],
]);

function namespace() {
  return {
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
}

function makeWorkspace(prefix) {
  const { workspaceRoot, tasksDir } = makeTmpWorkspace(prefix, { nativeBin: QUAY_NATIVE_CLI, nativeProviderDir });
  execFileSync("git", ["init", "-q"], { cwd: workspaceRoot });
  fs.writeFileSync(path.join(workspaceRoot, "README.md"), "report webui contract fixture\n");
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "add", "."], { cwd: workspaceRoot });
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "commit", "-q", "-m", "fixture"], { cwd: workspaceRoot });
  return { workspaceRoot, tasksDir };
}

function taskLikesFromStore(tasksDir) {
  return createStore(tasksDir).list().map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    labels: t.labels,
    depends_on: t.depends_on,
    body: t.body,
  }));
}

function seedRun(workspaceRoot, { runId, phase, at, error = null, progress }) {
  const run = createRunManifest({
    runId,
    snapshotId: "snap:" + "a".repeat(64),
    provider: "native",
    namespace: namespace(),
    execution: "inline",
    now: () => new Date(at),
  });
  run.phase = phase;
  run.error = error;
  if (progress) run.progress = { ...run.progress, ...progress };
  writeRun(workspaceRoot, run);
  return run;
}

function getJson(port, urlPath) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: urlPath, headers: { Accept: "application/json" } }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          let json = null;
          try { json = JSON.parse(body); } catch { /* keep null */ }
          resolve({ status: res.statusCode, body, json });
        });
      })
      .on("error", reject);
  });
}

function getHtml(port, urlPath) {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: urlPath }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => resolve({ status: res.statusCode, body }));
      })
      .on("error", reject);
  });
}

function postJson(port, urlPath, payload) {
  return new Promise((resolve, reject) => {
    const data = JSON.stringify(payload ?? {});
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: urlPath,
        method: "POST",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(data),
        },
      },
      (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          let json = null;
          try { json = JSON.parse(body); } catch { /* keep null */ }
          resolve({ status: res.statusCode, body, json });
        });
      },
    );
    req.on("error", reject);
    req.end(data);
  });
}

test("AC1: Web UI/API returns the same status/show/latest/validate documents for every run state", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("repui-contract-");
  const store = createStore(tasksDir);
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: CONTRACT_BODY }, { commit: false });
  store.write("gap-b", { title: "Task B", status: "todo", labels: ["gap"], body: CONTRACT_BODY }, { commit: false });

  const v1 = taskLikesFromStore(tasksDir);
  const ns = { ...namespace() };
  const prepared = prepareReportRun({
    root: workspaceRoot,
    tasks: v1,
    provider: "native",
    namespace: ns,
    execution: "inline",
    runId: "rep-20200101T000000Z-succ01",
    synthesis: MODEL_SYNTHESIS,
  });
  // A MODEL run (production adapter, replayed host): `/reports/api/latest` must resolve the formal
  // pointer, and since AC-1004 only a report with real map/reduce calls may hold it.
  const executed = await executeReportRun({ root: workspaceRoot, runId: prepared.runId, ...replayExecuteOptions() });
  assert.equal(executed.run.phase, "succeeded", "fixture report run must succeed");
  assert.equal(executed.run.latestPromotion?.moved, true, `the fixture run must hold the formal pointer: ${JSON.stringify(executed.run.latestPromotion?.reasons)}`);
  const succeededId = prepared.runId;

  // Fixture run manifests for the remaining shared phases.
  seedRun(workspaceRoot, { runId: "rep-20200101T000001Z-queued", phase: "queued", at: "2020-01-01T00:00:01Z" });
  seedRun(workspaceRoot, { runId: "rep-20200101T000002Z-running", phase: "running", at: "2020-01-01T00:00:02Z", progress: { tasks: 2, sections: 6 } });
  seedRun(workspaceRoot, {
    runId: "rep-20200101T000003Z-failed",
    phase: "failed",
    at: "2020-01-01T00:00:03Z",
    error: "boom: injected fixture failure",
  });
  const cancelledId = "rep-20200101T000004Z-cancelled";
  seedRun(workspaceRoot, { runId: cancelledId, phase: "cancelled", at: "2020-01-01T00:00:04Z" });
  const cancelRequestedId = "rep-20200101T000005Z-cancelreq";
  seedRun(workspaceRoot, { runId: cancelRequestedId, phase: "running", at: "2020-01-01T00:00:05Z" });
  requestCancel(workspaceRoot, cancelRequestedId, "fixture cancel requested");

  // A newest active run for the generate-attach arm (future createdAt ⇒ first in listRunIds).
  const activeId = "rep-20990101T000000Z-active";
  seedRun(workspaceRoot, { runId: activeId, phase: "queued", at: "2099-01-01T00:00:00Z" });

  // Post-freeze live change ⇒ the succeeded report is STALE against the live store.
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: CONTRACT_BODY_V2 }, { commit: false });
  const liveTasks = taskLikesFromStore(tasksDir);

  const cwd0 = process.cwd();
  let server;
  try {
    process.chdir(workspaceRoot);
    server = await startServer({ port: 0 });
    const port = server.address().port;

    const expectedStatus = (id) => buildRunStatus(workspaceRoot, id);
    const expectedShow = (id) => showReport(workspaceRoot, id);
    const expectedValidate = (id) => validateReport(workspaceRoot, { runId: id, currentTasks: liveTasks });
    const expectedLatest = () => latestReport(workspaceRoot, liveTasks);

    // ── A: status / show / validate schema identity for every state ──────────────────────────
    const allRunIds = [
      succeededId,
      "rep-20200101T000001Z-queued",
      "rep-20200101T000002Z-running",
      "rep-20200101T000003Z-failed",
      cancelledId,
      cancelRequestedId,
    ];
    for (const id of allRunIds) {
      const statusRes = await getJson(port, `/reports/api/status?runId=${encodeURIComponent(id)}`);
      assert.equal(statusRes.status, 200);
      assert.deepEqual(statusRes.json, expectedStatus(id), `status API must equal buildRunStatus for ${id}`);
      assert.equal(statusRes.json.schema, "quay-report-status/v1");

      const showRes = await getJson(port, `/reports/api/show?runId=${encodeURIComponent(id)}`);
      assert.equal(showRes.status, 200);
      assert.deepEqual(showRes.json, expectedShow(id), `show API must equal showReport for ${id}`);
      assert.equal(showRes.json.schema, "quay-report-show/v1");

      const validateRes = await getJson(port, `/reports/api/validate?runId=${encodeURIComponent(id)}`);
      assert.equal(validateRes.status, 200);
      assert.deepEqual(validateRes.json, expectedValidate(id), `validate API must equal validateReport for ${id}`);
      assert.equal(validateRes.json.schema, "quay-report-validate/v1");
    }

    // The shared phase vocabulary is covered (queued/running/succeeded/failed/cancelled).
    const phases = new Set();
    for (const id of allRunIds) phases.add((await getJson(port, `/reports/api/status?runId=${encodeURIComponent(id)}`)).json.phase);
    for (const p of ["queued", "running", "succeeded", "failed", "cancelled"]) assert.ok(phases.has(p), `phase ${p} is covered`);

    // The EXECUTION ledger is carried on the same status document (task gap-ac1009): the API must
    // distinguish a phase that only STARTED from one that COMPLETED, and must publish the run-level
    // execution/recovery readings — ⛔ a merely-started phase must not print as completed.
    const succeededStatus = expectedStatus(succeededId);
    assert.equal(succeededStatus.executorPid, null, "a terminal run names no executor");
    assert.equal(succeededStatus.recovery, null, "a plain run carries no recovery record");
    assert.deepEqual(succeededStatus.pendingPhases, [], "a succeeded run has no phase left started-not-completed");
    assert.equal(succeededStatus.completedPhases.length, RUN_STEPS.length,
      "every phase appears once as completed (the write phase included)");
    assert.equal(succeededStatus.phases.length, RUN_STEPS.length * 2,
      "every phase is a started + completed pair on a run that did not die");
    assert.equal(succeededStatus.completedPhases.every((p) => p.status === "completed" && p.attempt === 1), true);
    assert.equal(Number.isInteger(succeededStatus.executionAttempts) && succeededStatus.executionAttempts >= 1, true);
    assert.equal(succeededStatus.refreshIntervalMinutes, null, "a hand-run report declares no cadence");

    // ── B/C: latest + stale freshness via the same schema ────────────────────────────────────
    const latestRes = await getJson(port, "/reports/api/latest");
    assert.equal(latestRes.status, 200);
    assert.equal(latestRes.json.schema, "quay-report-latest/v1");
    assert.deepEqual(latestRes.json, expectedLatest(), "latest API must equal latestReport against the live store");
    assert.equal(latestRes.json.state, "ok");
    assert.equal(latestRes.json.summary.freshness, "stale", "live post-freeze change must read stale");
    assert.ok(latestRes.json.summary.changed >= 1, "the changed task count is reported");

    const staleValidate = await getJson(port, `/reports/api/validate?runId=${encodeURIComponent(succeededId)}`);
    assert.equal(staleValidate.json.freshness.state, "stale", "validate API reads stale, not current");

    // cancel_requested: shared status stays schema-shaped; the UI derives its own phase.
    const cancelReqStatus = await getJson(port, `/reports/api/status?runId=${encodeURIComponent(cancelRequestedId)}`);
    assert.equal(cancelReqStatus.json.phase, "running", "shared phase stays running");
    assert.ok(cancelReqStatus.json.cancelRequestedAt, "cancelRequestedAt is set from the cancel fact");
    assert.equal(cancelReqStatus.json.carriers.cancel, "ok");

    // ── D: HTML pages surface the states honestly ───────────────────────────────────────────
    const listPage = await getHtml(port, "/reports");
    assert.equal(listPage.status, 200);
    for (const id of [...allRunIds, activeId]) assert.ok(listPage.body.includes(id), `list page names run ${id}`);
    assert.ok(listPage.body.includes('data-ui-state="cancel_requested"'), "list page renders cancel_requested");
    assert.ok(listPage.body.includes('data-ui-state="failed"'), "list page renders failed");
    assert.ok(listPage.body.includes("boom: injected fixture failure"), "list page renders the error reason");
    assert.ok(listPage.body.includes('data-freshness="stale"'), "list page renders latest freshness stale");

    const cancelReqPage = await getHtml(port, `/reports/${encodeURIComponent(cancelRequestedId)}`);
    assert.equal(cancelReqPage.status, 200);
    assert.ok(cancelReqPage.body.includes('data-ui-state="cancel_requested"'), "detail page derives cancel_requested");
    assert.ok(cancelReqPage.body.includes('data-report-state="running"'), "detail page keeps the shared phase");
    assert.ok(cancelReqPage.body.includes('data-report-present="false"'), "a running run has no report body");

    const failedPage = await getHtml(port, `/reports/rep-20200101T000003Z-failed`);
    assert.equal(failedPage.status, 200);
    assert.ok(failedPage.body.includes('data-report-state="failed"'));
    assert.ok(failedPage.body.includes('data-report-present="false"'));
    assert.ok(failedPage.body.includes("boom: injected fixture failure"));

    const queuedPage = await getHtml(port, `/reports/rep-20200101T000001Z-queued`);
    assert.ok(queuedPage.body.includes('data-report-state="queued"') && queuedPage.body.includes('data-report-present="false"'));

    const cancelledPage = await getHtml(port, `/reports/${encodeURIComponent(cancelledId)}`);
    assert.ok(cancelledPage.body.includes('data-report-state="cancelled"') && cancelledPage.body.includes('data-report-present="false"'));

    const succeededPage = await getHtml(port, `/reports/${encodeURIComponent(succeededId)}`);
    assert.equal(succeededPage.status, 200);
    assert.ok(succeededPage.body.includes('data-report-present="true"'), "succeeded run renders the report body");
    assert.ok(succeededPage.body.includes('data-freshness="stale"'), "detail page shows stale freshness");
    assert.ok(succeededPage.body.includes(expectedShow(succeededId).report.reportId), "the immutable reportId is rendered");

    // ── E: generate attach + idempotent cancel ──────────────────────────────────────────────
    const before = listRunIds(workspaceRoot);
    const attachRes = await postJson(port, "/reports/api/run?format=json", {});
    assert.equal(attachRes.status, 200);
    assert.equal(attachRes.json.attached, true, "a second generate while a run is active attaches");
    assert.equal(attachRes.json.runId, activeId, "the attached run is the active fixture run");
    assert.deepEqual(listRunIds(workspaceRoot), before, "attach creates no new run directory");

    const cancelTarget = "rep-20200101T000001Z-queued";
    const c1 = await postJson(port, "/reports/api/cancel?format=json", { runId: cancelTarget, reason: "idempotent cancel test" });
    assert.equal(c1.status, 200);
    assert.equal(c1.json.written, true);
    assert.equal(c1.json.schema, "quay-report-cancel-result/v1");
    const c2 = await postJson(port, "/reports/api/cancel?format=json", { runId: cancelTarget, reason: "second request" });
    assert.equal(c2.status, 200);
    assert.equal(c2.json.written, false, "the second cancel is idempotent");
    assert.equal(c2.json.alreadyRequestedAt, c1.json.cancel.requestedAt);
    assert.equal(c2.json.cancel.requestedAt, c1.json.cancel.requestedAt);
    const afterCancelStatus = await getJson(port, `/reports/api/status?runId=${encodeURIComponent(cancelTarget)}`);
    assert.ok(afterCancelStatus.json.cancelRequestedAt, "status carries the cancellation fact");
    const afterCancelPage = await getHtml(port, `/reports/${encodeURIComponent(cancelTarget)}`);
    assert.ok(afterCancelPage.body.includes('data-ui-state="cancel_requested"'), "cancel turns a queued run into cancel_requested in the UI");
  } finally {
    process.chdir(cwd0);
    if (server) {
      server.close();
      if (server.client) await server.client.close().catch(() => undefined);
    }
  }
});
