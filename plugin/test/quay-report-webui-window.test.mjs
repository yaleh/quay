// @test-group engine
// quay-report-webui-window.test.mjs — the display window only filters an ALREADY-GENERATED full
// report view; it never changes snapshotHash, reportHash, the extraction cache or the generation
// call plan, and clearing it restores the complete report
// (task gap-quay-report-webui-delivery, AC2, GOAL-920 S4).
//
// Arms:
//   A  default = full    — no window returns every task/section/item/claim of the immutable report.
//   B  narrow excludes   — a window outside report.frozenAt hides all rows while the document keeps
//                          the SAME reportHash / snapshotHash / generationPlan.
//   C  clearing restores — `window=all` (and omitting params) returns the exact full item set.
//   D  invalid window    — a malformed window is `evaluated:false` with a reason, never silently all.
//   E  no side effects   — across every window request the report bytes, snapshot bytes, extraction
//                          cache tree and run directory list are byte-identical, and modelCalls=0.
//   F  HTML honours it   — the detail page renders visible/hidden counts and restores the body.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import crypto from "node:crypto";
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
const { createSemanticStore, SEMANTIC_CACHE_LAYOUT } = await import(mod("packages/quay/src/semantic/semantic-store.ts"));
const { reportFilePath } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { snapshotFilePath } = await import(mod("packages/quay/src/report/report-snapshot.ts"));

const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");

const long = (label) => `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;
const bodyOf = (sections) => sections.map(([heading, text]) => `## ${heading}\n${text}\n`).join("\n");
const BODY_A = bodyOf([
  ["Contract", long("contract alpha")],
  ["Acceptance Criteria", `- [ ] ${long("ac alpha")}`],
  ["Definition of Done", long("dod alpha")],
]);
const BODY_B = bodyOf([
  ["Contract", long("contract beta")],
  ["Acceptance Criteria", `- [ ] ${long("ac beta")}`],
  ["Definition of Done", long("dod beta")],
]);

function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function treeHash(dir) {
  const entries = [];
  const walk = (d) => {
    if (!fs.existsSync(d)) return;
    for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) walk(full);
      else entries.push(`${path.relative(dir, full)}:${sha256(fs.readFileSync(full))}`);
    }
  };
  walk(dir);
  return entries.join("\n");
}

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
          summary: `summary of ${keys.taskId} ${section.slot}`,
          claims: [`claim about ${keys.taskId} ${section.slot}`],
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
  fs.writeFileSync(path.join(workspaceRoot, "README.md"), "report webui window fixture\n");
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

test("AC2: display window filters only the generated full-report view and leaves every carrier untouched", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("repui-window-");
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

    // Real generation through the Web UI route (async run + polling).
    const started = await httpJson(port, "POST", "/reports/api/run?format=json", {});
    assert.equal(started.status, 202);
    assert.equal(started.json.evaluated, true);
    assert.equal(started.json.attached, false);
    const runId = started.json.runId;
    const terminal = await pollTerminal(port, runId);
    assert.equal(terminal.phase, "succeeded", `generated run must succeed: ${terminal.error ?? ""}`);
    assert.equal(terminal.progress.modelCalls, 0, "deterministic generation makes zero model calls");

    const showRes = await httpJson(port, "GET", `/reports/api/show?runId=${encodeURIComponent(runId)}`);
    assert.equal(showRes.json.state, "ok");
    const report = showRes.json.report;
    assert.ok(report.items.length > 0, "the generated report carries items");
    assert.ok(report.claims.length > 0, "the generated report carries claims from the seeded cache");

    const reportFile = reportFilePath(workspaceRoot, runId);
    const snapshotFile = snapshotFilePath(workspaceRoot, report.snapshotId);
    const reportBytesBefore = fs.readFileSync(reportFile);
    const snapshotBytesBefore = fs.readFileSync(snapshotFile);
    const cacheBefore = treeHash(path.join(workspaceRoot, SEMANTIC_CACHE_LAYOUT.dir));
    assert.notEqual(cacheBefore, "", "the extraction cache fixture must exist (negative control for the tree hash)");
    const runsBefore = fs.readdirSync(path.join(workspaceRoot, ".quay", "reports", "runs")).sort();
    const planHashBefore = sha256(Buffer.from(JSON.stringify(report.mapReduce)));
    const itemIds = report.items.map((i) => i.itemId);
    const fullItems = report.items.length;
    const fullTasks = report.tasks.length;
    const fullClaims = report.claims.length;

    // ── A: default (no window) = the complete report ──────────────────────────────────────
    const viewAllDefault = await httpJson(port, "GET", `/reports/api/view?runId=${encodeURIComponent(runId)}`);
    assert.equal(viewAllDefault.status, 200);
    assert.equal(viewAllDefault.json.schema, "quay-report-view/v1");
    assert.equal(viewAllDefault.json.evaluated, true);
    assert.equal(viewAllDefault.json.window.kind, "all");
    assert.equal(viewAllDefault.json.perItemTimestamps, false, "no fabricated per-item times");
    assert.equal(viewAllDefault.json.timeBasis, "report.frozenAt");
    assert.deepEqual(viewAllDefault.json.visible, viewAllDefault.json.full);
    assert.deepEqual(viewAllDefault.json.items.map((i) => i.itemId), itemIds, "default shows every item");
    assert.equal(viewAllDefault.json.reportHash, report.reportId);
    assert.equal(viewAllDefault.json.snapshotHash, report.snapshotId);
    assert.deepEqual(viewAllDefault.json.generationPlan, report.mapReduce);

    // ── B: narrow window excluding report.frozenAt hides everything, same identities ──────
    const narrow = await httpJson(
      port,
      "GET",
      `/reports/api/view?runId=${encodeURIComponent(runId)}&from=2000-01-01T00:00:00Z&to=2000-01-02T00:00:00Z`,
    );
    assert.equal(narrow.json.evaluated, true);
    assert.equal(narrow.json.window.kind, "between");
    assert.equal(narrow.json.items.length, 0, "all items are filtered out by the narrow window");
    assert.equal(narrow.json.visible.items, 0);
    assert.equal(narrow.json.hidden.items, fullItems);
    assert.equal(narrow.json.visible.tasks, 0);
    assert.equal(narrow.json.hidden.tasks, fullTasks);
    assert.equal(narrow.json.hidden.claims, fullClaims);
    assert.equal(narrow.json.reportHash, report.reportId, "reportHash is unchanged by the window");
    assert.equal(narrow.json.snapshotHash, report.snapshotId, "snapshotHash is unchanged by the window");
    assert.deepEqual(narrow.json.generationPlan, report.mapReduce, "generation call plan is unchanged");

    // ── C: a window containing report.frozenAt shows all; clearing restores the full set ──
    const wide = await httpJson(
      port,
      "GET",
      `/reports/api/view?runId=${encodeURIComponent(runId)}&from=2000-01-01T00:00:00Z&to=2099-01-01T00:00:00Z`,
    );
    assert.deepEqual(wide.json.items.map((i) => i.itemId), itemIds);
    assert.deepEqual(wide.json.visible, wide.json.full);

    const cleared = await httpJson(port, "GET", `/reports/api/view?runId=${encodeURIComponent(runId)}&window=all`);
    assert.equal(cleared.json.window.kind, "all");
    assert.deepEqual(cleared.json.items.map((i) => i.itemId), itemIds, "clearing the window restores the full report");
    assert.deepEqual(cleared.json.visible, cleared.json.full);

    // ── D: malformed window is not evaluated, never silently 「all」 ────────────────────────
    const invalid = await httpJson(port, "GET", `/reports/api/view?runId=${encodeURIComponent(runId)}&window=bogus`);
    assert.equal(invalid.json.evaluated, false);
    assert.ok(typeof invalid.json.reason === "string" && invalid.json.reason.length > 0);
    assert.equal(invalid.json.items.length, 0);
    assert.equal(invalid.json.visible, null);
    assert.equal(invalid.json.reportHash, report.reportId);

    const badFrom = await httpJson(port, "GET", `/reports/api/view?runId=${encodeURIComponent(runId)}&from=not-an-instant`);
    assert.equal(badFrom.json.evaluated, false);

    // ── F: the HTML detail page honours the window and restores on clear ───────────────────
    const narrowPage = await httpHtml(
      port,
      `/reports/${encodeURIComponent(runId)}?from=2000-01-01T00%3A00%3A00Z&to=2000-01-02T00%3A00%3A00Z`,
    );
    assert.equal(narrowPage.status, 200);
    assert.ok(narrowPage.body.includes('data-visible-items="0"'), "narrow page shows 0 visible items");
    assert.ok(narrowPage.body.includes(`data-hidden-items="${fullItems}"`), "narrow page reports every item hidden");
    assert.ok(narrowPage.body.includes("data-window-state=\"between\""));
    const probeText = report.items[0].text.slice(0, 40);
    assert.ok(!narrowPage.body.includes(escapeForProbe(probeText)), "narrow page does not render the filtered-out item");

    const fullPage = await httpHtml(port, `/reports/${encodeURIComponent(runId)}?window=all`);
    assert.equal(fullPage.status, 200);
    assert.ok(fullPage.body.includes(`data-visible-items="${fullItems}"`), "cleared page shows the full item count");
    assert.ok(fullPage.body.includes("data-window-state=\"all\""));
    assert.ok(fullPage.body.includes(escapeForProbe(probeText)), "cleared page renders the full report body");

    // ── E: nothing was written or regenerated by any window operation ──────────────────────
    assert.deepEqual(fs.readFileSync(reportFile), reportBytesBefore, "report.json bytes are unchanged");
    assert.deepEqual(fs.readFileSync(snapshotFile), snapshotBytesBefore, "snapshot bytes are unchanged");
    assert.equal(treeHash(path.join(workspaceRoot, SEMANTIC_CACHE_LAYOUT.dir)), cacheBefore, "extraction cache tree is unchanged");
    assert.deepEqual(fs.readdirSync(path.join(workspaceRoot, ".quay", "reports", "runs")).sort(), runsBefore, "no run was created by window operations");
    const afterShow = await httpJson(port, "GET", `/reports/api/show?runId=${encodeURIComponent(runId)}`);
    assert.equal(afterShow.json.report.reportId, report.reportId);
    assert.equal(sha256(Buffer.from(JSON.stringify(afterShow.json.report.mapReduce))), planHashBefore, "generation plan is unchanged");
    assert.equal(afterShow.json.report.usage.unavailable, true, "no model call was made (actual tokens unavailable)");
  } finally {
    process.chdir(cwd0);
    if (server) {
      server.close();
      if (server.client) await server.client.close().catch(() => undefined);
    }
  }
});

function escapeForProbe(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] || c));
}
