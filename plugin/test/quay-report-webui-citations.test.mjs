// @test-group engine
// quay-report-webui-citations.test.mjs — a report claim citation navigates to the exact task,
// canonical section and occurrence, and a sourceHash mismatch is reported as stale/invalid rather
// than success (task gap-quay-report-webui-delivery, AC3, GOAL-920 S4).
//
// Arms:
//   A  ok navigation   — a claim (generated from a seeded extraction) resolves through
//                        /reports/api/citation and the HTML citation page to taskId + canonical
//                        slot `ac` + occurrence 1, its task link answers 200 on /task/<id>.
//   B  live stale      — editing the cited section after the freeze makes the citation `stale`
//                        (live sourceHash differs), never `ok`.
//   C  invalid fixture — a report whose claim citation carries a mismatched sourceHash (a valid
//                        content-addressed report, tampered citation) resolves `invalid`, never `ok`.
//   D  absent item     — an unknown itemId is `absent` / evaluated:false.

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
const {
  buildTaskSemanticKeys,
  workspaceScopeFor,
  MODEL_NAMESPACE_UNASSIGNED,
} = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));
const { createSemanticStore } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { computeReportId, writeReport } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { createRunManifest, writeRun } = await import(mod("packages/quay/src/report/run-store/run-manifest.ts"));

const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
// Two AC-slot headings ⇒ the second section's canonical occurrence is 1.
const BODY_A = bodyOf([
  ["Contract", long("contract alpha")],
  ["AC", `- [ ] ${long("ac alpha occurrence zero")}`],
  ["Acceptance Criteria", `- [ ] ${long("ac alpha occurrence one")}`],
  ["DoD", long("dod alpha")],
]);
const BODY_A_EDITED = bodyOf([
  ["Contract", long("contract alpha")],
  ["AC", `- [ ] ${long("ac alpha occurrence zero")}`],
  ["Acceptance Criteria", `- [ ] ${long("ac alpha occurrence one edited after freeze")}`],
  ["DoD", long("dod alpha")],
]);
const BODY_B = bodyOf([
  ["Contract", long("contract beta")],
  ["Acceptance Criteria", `- [ ] ${long("ac beta")}`],
  ["Definition of Done", long("dod beta")],
]);

function seedCache(root, tasks) {
  const scope = workspaceScopeFor(root);
  const store = createSemanticStore({ root, scope });
  for (const t of tasks) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: scope,
      task: t,
      servedModel: MODEL_NAMESPACE_UNASSIGNED,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      extractionContract: EXTRACTION_CONTRACT_VERSION,
      promptSchema: EXTRACTION_PROMPT_SCHEMA,
    });
    for (const { section, fingerprint } of keys.sections) {
      store.writeObject({
        fingerprint: fingerprint.key,
        workspaceScope: scope,
        taskId: keys.taskId,
        shape: keys.shape,
        slot: section.slot,
        occurrence: section.occurrence,
        sourceHash: section.sourceHash,
        canonicalizationVersion: CANONICALIZATION_VERSION,
        extractionContract: EXTRACTION_CONTRACT_VERSION,
        promptSchema: EXTRACTION_PROMPT_SCHEMA,
        servedModel: MODEL_NAMESPACE_UNASSIGNED,
        extractedAt: "2026-12-16T00:00:00.000Z",
        payload: {
          summary: `summary of ${keys.taskId} ${section.slot}#${section.occurrence}`,
          claims: [`claim about ${keys.taskId} ${section.slot}#${section.occurrence}`],
          entities: [],
          openQuestions: [],
          version: "quay-task-semantic-extract/v1",
        },
      });
    }
  }
  store.rebuildIndex();
}

function makeWorkspace(prefix) {
  const { workspaceRoot, tasksDir } = makeTmpWorkspace(prefix, { nativeBin: QUAY_NATIVE_CLI, nativeProviderDir });
  execFileSync("git", ["init", "-q"], { cwd: workspaceRoot });
  fs.writeFileSync(path.join(workspaceRoot, "README.md"), "report webui citation fixture\n");
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "add", "."], { cwd: workspaceRoot });
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "commit", "-q", "-m", "fixture"], { cwd: workspaceRoot });
  return { workspaceRoot, tasksDir };
}

function httpJson(port, method, urlPath, payload) {
  return new Promise((resolve, reject) => {
    const data = payload === undefined ? null : JSON.stringify(payload);
    const req = http.request(
      {
        host: "127.0.0.1",
        port,
        path: urlPath,
        method,
        headers: {
          Accept: "application/json",
          ...(data !== null ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(data) } : {}),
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
    if (data !== null) req.end(data);
    else req.end();
  });
}

function httpHtml(port, urlPath) {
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

const delay = (ms) => new Promise((r) => setTimeout(r, ms));

async function pollTerminal(port, runId, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    const r = await httpJson(port, "GET", `/reports/api/status?runId=${encodeURIComponent(runId)}`);
    last = r.json;
    if (last && ["succeeded", "failed", "cancelled"].includes(last.phase)) return last;
    await delay(25);
  }
  throw new Error(`run ${runId} did not reach a terminal phase in ${timeoutMs}ms (last=${JSON.stringify(last)})`);
}

test("AC3: report claim citations resolve to task/section/occurrence and mismatches are stale/invalid", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("repui-cite-");
  const store = createStore(tasksDir);
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: BODY_A }, { commit: false });
  store.write("gap-b", { title: "Task B", status: "todo", labels: ["gap"], body: BODY_B }, { commit: false });
  const taskLikes = store.list().map((t) => ({
    id: t.id,
    title: t.title,
    status: t.status,
    labels: t.labels,
    depends_on: t.depends_on,
    body: t.body,
  }));
  seedCache(workspaceRoot, taskLikes);

  const cwd0 = process.cwd();
  let server;
  try {
    process.chdir(workspaceRoot);
    server = await startServer({ port: 0 });
    const port = server.address().port;

    const started = await httpJson(port, "POST", "/reports/api/run?format=json", {});
    assert.equal(started.status, 202);
    const runId = started.json.runId;
    const terminal = await pollTerminal(port, runId);
    assert.equal(terminal.phase, "succeeded", `report run failed: ${terminal.error ?? ""}`);

    const showRes = await httpJson(port, "GET", `/reports/api/show?runId=${encodeURIComponent(runId)}`);
    assert.equal(showRes.json.state, "ok");
    const report = showRes.json.report;
    assert.ok(report.claims.length > 0, "the seeded extraction must produce claims");

    // Pick a claim citing the SECOND AC occurrence (occurrence=1) of gap-a — proves occurrence is
    // carried end to end, not collapsed to 0.
    const claim = report.claims.find(
      (c) => c.citation.taskId === "gap-a" && c.citation.slot === "ac" && c.citation.occurrence === 1,
    );
    assert.ok(claim, "fixture must carry a claim citing gap-a ac#1 (occurrence 1)");

    // ── A: ok navigation ───────────────────────────────────────────────────────────────────
    const cite = await httpJson(
      port,
      "GET",
      `/reports/api/citation?runId=${encodeURIComponent(runId)}&itemId=${encodeURIComponent(claim.itemId)}`,
    );
    assert.equal(cite.status, 200);
    assert.equal(cite.json.schema, "quay-report-citation/v1");
    assert.equal(cite.json.evaluated, true);
    assert.equal(cite.json.state, "ok");
    assert.equal(cite.json.taskId, "gap-a");
    assert.equal(cite.json.taskHref, "/task/gap-a");
    assert.deepEqual(cite.json.section, { slot: "ac", occurrence: 1 });
    assert.equal(cite.json.occurrence, 1);
    assert.equal(cite.json.sourceHash.claimed, claim.citation.sourceHash);
    assert.equal(cite.json.sourceHash.reportRow, claim.citation.sourceHash);
    assert.equal(cite.json.sourceHash.snapshot, claim.citation.sourceHash);
    assert.equal(cite.json.sourceHash.live, claim.citation.sourceHash);
    assert.equal(cite.json.sourceHash.matches, true);

    const citePage = await httpHtml(
      port,
      `/reports/${encodeURIComponent(runId)}/citation/${encodeURIComponent(claim.itemId)}`,
    );
    assert.equal(citePage.status, 200);
    assert.ok(citePage.body.includes('data-citation-state="ok"'), "citation page renders ok state");
    assert.ok(citePage.body.includes('href="/task/gap-a"'), "citation page links to the task");
    assert.ok(citePage.body.includes(">ac<"), "citation page names the canonical section slot");
    assert.ok(citePage.body.includes(">1<"), "citation page names the occurrence");
    assert.ok(citePage.body.includes(claim.citation.sourceHash), "citation page shows the claimed sourceHash");

    const taskPage = await httpHtml(port, "/task/gap-a");
    assert.equal(taskPage.status, 200, "the citation's task link lands on the task page");
    assert.ok(taskPage.body.includes("gap-a"), "task page shows the cited task");

    // ── B: live drift ⇒ stale, never ok ────────────────────────────────────────────────────
    store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: BODY_A_EDITED }, { commit: false });
    const staleCite = await httpJson(
      port,
      "GET",
      `/reports/api/citation?runId=${encodeURIComponent(runId)}&itemId=${encodeURIComponent(claim.itemId)}`,
    );
    assert.equal(staleCite.json.evaluated, true);
    assert.equal(staleCite.json.state, "stale", "a live sourceHash change must read stale, not ok");
    assert.equal(staleCite.json.sourceHash.matches, false);
    assert.notEqual(staleCite.json.sourceHash.live, claim.citation.sourceHash);
    assert.ok(staleCite.json.reasons.length > 0 && /sourceHash/i.test(staleCite.json.reasons.join(" ")));

    const stalePage = await httpHtml(
      port,
      `/reports/${encodeURIComponent(runId)}/citation/${encodeURIComponent(claim.itemId)}`,
    );
    assert.ok(stalePage.body.includes('data-citation-state="stale"'));
    assert.ok(!stalePage.body.includes("citation ok"), "the stale page must not claim success");

    // ── C: an internally mismatched sourceHash (tampered but content-addressed report) ─────
    const tamperedRunId = "rep-20200101T000001Z-tampered";
    const tampered = JSON.parse(JSON.stringify(report));
    const wrong = "f".repeat(64);
    const itemHit = tampered.items.find((i) => i.itemId === claim.itemId);
    assert.ok(itemHit, "the tampered fixture must find the claim item");
    itemHit.citation.sourceHash = wrong;
    const claimCopy = tampered.claims.find((i) => i.itemId === claim.itemId);
    if (claimCopy) claimCopy.citation.sourceHash = wrong;
    tampered.runId = tamperedRunId;
    tampered.generatedAt = new Date().toISOString();
    delete tampered.reportId;
    tampered.reportId = computeReportId(tampered);
    writeReport(workspaceRoot, tampered);
    const manifest = createRunManifest({
      runId: tamperedRunId,
      snapshotId: tampered.snapshotId,
      provider: "native",
      namespace: tampered.namespace,
      execution: "inline",
      now: () => new Date("2020-01-01T00:00:01Z"),
    });
    manifest.phase = "succeeded";
    manifest.reportId = tampered.reportId;
    writeRun(workspaceRoot, manifest);

    const invalidCite = await httpJson(
      port,
      "GET",
      `/reports/api/citation?runId=${encodeURIComponent(tamperedRunId)}&itemId=${encodeURIComponent(claim.itemId)}`,
    );
    assert.equal(invalidCite.json.evaluated, true);
    assert.equal(invalidCite.json.state, "invalid", "a sourceHash mismatch against report row/snapshot is invalid");
    assert.equal(invalidCite.json.sourceHash.matches, false);
    assert.equal(invalidCite.json.sourceHash.claimed, wrong);
    assert.notEqual(invalidCite.json.sourceHash.reportRow, wrong);
    assert.ok(invalidCite.json.reasons.length > 0 && /sourceHash/i.test(invalidCite.json.reasons.join(" ")));

    const invalidPage = await httpHtml(
      port,
      `/reports/${encodeURIComponent(tamperedRunId)}/citation/${encodeURIComponent(claim.itemId)}`,
    );
    assert.ok(invalidPage.body.includes('data-citation-state="invalid"'));
    assert.ok(!invalidPage.body.includes("citation ok"), "the invalid page must not claim success");

    // ── D: absent item ─────────────────────────────────────────────────────────────────────
    const missing = await httpJson(
      port,
      "GET",
      `/reports/api/citation?runId=${encodeURIComponent(runId)}&itemId=item-does-not-exist`,
    );
    assert.equal(missing.json.evaluated, false);
    assert.equal(missing.json.state, "absent");
    assert.equal(missing.json.sourceHash.matches, null);
  } finally {
    process.chdir(cwd0);
    if (server) {
      server.close();
      if (server.client) await server.client.close().catch(() => undefined);
    }
  }
});
