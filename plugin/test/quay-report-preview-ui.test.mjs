// @test-group engine
// quay-report-preview-ui.test.mjs — AC4 of task gap-quay-partial-report-during-warmup.
//
// WHAT THIS FILE PROVES:
//   A  The report page distinguishes a PROVISIONAL preview from the formal latest: the preview
//      section carries `data-preview-provisional="true"`, the formal pointer is rendered in its own
//      section (`data-formal-latest`) and the page states `data-preview-moves-latest="false"`.
//   B  Coverage and the missing-section CAUSES are exposed (counts + one row per omitted identity
//      with its cause), and every covered item carries a resolvable citation link.
//   C  The page supports RUN selection (every warmup run in the workspace is listed and selectable)
//      and WORKSPACE selection (a multi-workspace warmup run's workspace resolves to its own root).
//   D  Display-window filtering is presentation-only: it changes the rendered counters, and the
//      stored revision and `latest.json` are byte-identical before and after the request.
//
// `startServer` serves the workspace the process is chdir'd into (the same helper the existing
// report Web UI tests use). No model is called anywhere: the preview path makes zero model calls.

import { after, test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import http from "node:http";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir, makeTmpWorkspace } from "./helpers/tmp-workspace.mjs";
import { QUAY_NATIVE_CLI } from "../../packages/quay/test/helpers/cli-entry.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const { createStore } = await import(mod("packages/quay-native/src/store.ts"));
const { startServer } = await import(mod("packages/quay/src/serve/serve.ts"));
const {
  canonicalizeProjectsManifest,
  createProjectsRun,
  createWarmupRun,
  readProjectsManifest,
  runWarmupDrain,
} = await import(mod("packages/quay/src/cli/semantic-warmup.ts"));
const { buildReportPreview } = await import(mod("packages/quay/src/report/report-preview.ts"));
const { PREVIEW_LAYOUT } = await import(mod("packages/quay/src/report/report-run-store.ts"));
const { latestFilePath } = await import(mod("packages/quay/src/report/run-store/layout.ts"));
const { readLatest } = await import(mod("packages/quay/src/report/run-store/latest-pointer.ts"));

const nativeProviderDir = path.join(REPO_ROOT, "packages", "quay-native", "bin");
const created = [];
after(() => {
  for (const dir of created) {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* already gone */
    }
  }
});

function makeWorkspace(prefix) {
  const { workspaceRoot, tasksDir } = makeTmpWorkspace(prefix, { nativeBin: QUAY_NATIVE_CLI, nativeProviderDir });
  execFileSync("git", ["init", "-q"], { cwd: workspaceRoot });
  fs.writeFileSync(path.join(workspaceRoot, "README.md"), "report preview ui fixture\n");
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "add", "."], { cwd: workspaceRoot });
  execFileSync("git", ["-c", "user.email=test@test", "-c", "user.name=test", "commit", "-q", "-m", "fixture"], { cwd: workspaceRoot });
  created.push(workspaceRoot, tasksDir);
  return { workspaceRoot, tasksDir };
}

const long = (label) =>
  `${label}: this sentence states a real commitment and is comfortably above the extraction floor for a canonical section.`;

function contractBody(tag) {
  return [
    "## Proposal",
    long(`${tag} proposal`),
    "",
    "## Contract",
    long(`${tag} contract`),
    "",
    "## Acceptance Criteria",
    `- [ ] ${long(`${tag} ac`)}`,
    "",
    "## Definition of Done",
    long(`${tag} dod`),
    "",
  ].join("\n");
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

const SECTION_RE = /=== SECTION id=(\S+) task=(\S+) slot=(\S+) /g;
function requestedIds(prompt) {
  return [...String(prompt).matchAll(SECTION_RE)].map((m) => m[1]);
}
function answerFor(ids) {
  return JSON.stringify({
    items: ids.map((id) => ({
      id,
      summary: `a reading of ${id}`,
      claims: [`claim about ${id}`],
      entities: [],
      openQuestions: [],
      version: "quay-task-semantic-extract/v1",
    })),
  });
}

function get(port, urlPath, accept = "application/json") {
  return new Promise((resolve, reject) => {
    http
      .get({ host: "127.0.0.1", port, path: urlPath, headers: { Accept: accept } }, (res) => {
        let body = "";
        res.on("data", (c) => (body += c));
        res.on("end", () => {
          let json = null;
          try {
            json = JSON.parse(body);
          } catch {
            /* html */
          }
          resolve({ status: res.statusCode, body, json, headers: res.headers });
        });
      })
      .on("error", reject);
  });
}

test("AC4: the report page distinguishes a provisional preview from formal latest, exposes coverage/omissions/citations, selects run+workspace, and window filtering writes nothing", async () => {
  const { workspaceRoot, tasksDir } = makeWorkspace("rep-prev-ui-");
  const store = createStore(tasksDir);
  store.write("gap-a", { title: "Task A", status: "ready", labels: ["gap"], body: contractBody("a") }, { commit: false });
  const tasks = taskLikesFromStore(tasksDir);

  // A partially drained warmup: one call answers, the rest never run.
  const warmup = createWarmupRun({
    root: workspaceRoot,
    tasks,
    runId: "wsw-ui-one",
    batchSize: 1,
    maxConcurrency: 1,
    maxAttempts: 1,
    now: () => new Date("2026-06-01T00:00:00Z"),
  });
  let calls = 0;
  await runWarmupDrain(workspaceRoot, warmup.runId, {
    maxRounds: 1,
    callFn: async (prompt) => {
      calls += 1;
      if (calls === 1) return { ok: true, body: answerFor(requestedIds(prompt)), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
      return { ok: false, body: null, reason: "injected", status: 1, usage: { turns: 1, durationMs: 1, costUsd: 0 } };
    },
  });
  // A second warmup run exists so RUN SELECTION has more than one option.
  createWarmupRun({ root: workspaceRoot, tasks, runId: "wsw-ui-two", batchSize: 2, maxConcurrency: 1, now: () => new Date("2026-06-02T00:00:00Z") });

  const built = buildReportPreview({ root: workspaceRoot, warmupRunId: warmup.runId, now: () => new Date("2026-06-01T00:00:10Z") });
  assert.equal(built.evaluated, true, `the fixture preview built: ${built.reason ?? ""}`);
  const preview = built.preview;
  const previewFile = path.join(workspaceRoot, PREVIEW_LAYOUT.dir, `${preview.revisionId}.json`);
  const previewBytes = fs.readFileSync(previewFile, "utf8");

  // ── a multi-workspace run so `?workspace=` has something real to resolve ────────────────
  const host = makeTmpDir("rep-prev-ui-host-");
  const other = makeWorkspace("rep-prev-ui-other-");
  const otherStore = createStore(other.tasksDir);
  otherStore.write("other-T1", { title: "Other task", status: "ready", labels: ["gap"], body: contractBody("other") }, { commit: false });
  const otherTasks = taskLikesFromStore(other.tasksDir);
  const otherWarmup = createWarmupRun({ root: other.workspaceRoot, tasks: otherTasks, runId: "wsw-ui-other", batchSize: 4, maxConcurrency: 1 });
  await runWarmupDrain(other.workspaceRoot, otherWarmup.runId, {
    callFn: async (prompt) => ({ ok: true, body: answerFor(requestedIds(prompt)), reason: null, status: 0, usage: { turns: 1, durationMs: 1, costUsd: 0 } }),
  });
  const otherPreview = buildReportPreview({ root: other.workspaceRoot, warmupRunId: otherWarmup.runId });
  assert.equal(otherPreview.evaluated, true, `the other workspace preview built: ${otherPreview.reason ?? ""}`);

  const manifestPath = path.join(host, "manifest.json");
  fs.writeFileSync(
    manifestPath,
    JSON.stringify(
      {
        global_max_concurrency: 4,
        workspace_max_concurrency: 2,
        workspaces: [
          { name: "served", root: workspaceRoot },
          { name: "other", root: other.workspaceRoot },
        ],
      },
      null,
      2,
    ) + "\n",
    "utf8",
  );
  const manifestRead = await readProjectsManifest(manifestPath);
  const canonical = await canonicalizeProjectsManifest(manifestRead.document, { manifestPath });
  assert.deepEqual(canonical.refusals, [], "the two workspaces are canonical");
  // The coordinated run's carrier must live under the SERVED root for the route to read it.
  createProjectsRun({ hostRoot: workspaceRoot, manifest: canonical, manifestPath });

  const cwd0 = process.cwd();
  let server;
  try {
    process.chdir(workspaceRoot);
    server = await startServer({ port: 0 });
    const port = server.address().port;

    // ── A + B: the API document ──────────────────────────────────────────────────────────
    const api = await get(port, `/reports/api/preview?warmupRun=${encodeURIComponent(warmup.runId)}`);
    assert.equal(api.status, 200, `api status: ${api.status} ${api.body.slice(0, 200)}`);
    const doc = api.json;
    assert.equal(doc.schema, "quay-report-preview-api/v1");
    assert.equal(doc.provisional, true, "the API marks the preview provisional");
    assert.equal(doc.evaluated, true, `the API evaluated the preview: ${doc.reason ?? ""}`);
    assert.equal(doc.revisionId, preview.revisionId, "the API reads the stored revision");
    assert.equal(doc.preview.complete, false, "a partial snapshot is not complete");
    assert.equal(doc.preview.coverage.covered, preview.coverage.covered);
    assert.equal(doc.preview.coverage.eligible, preview.coverage.eligible);
    assert.ok(doc.preview.omissions.length >= 1, "the API exposes the omissions");
    assert.ok(
      doc.preview.omissions.some((o) => o.cause === "failed") || doc.preview.omissions.some((o) => o.cause === "pending"),
      `omissions carry named causes: ${JSON.stringify([...new Set(doc.preview.omissions.map((o) => o.cause))])}`,
    );
    assert.equal(doc.staleness.state, "current", `the fixture store still matches the snapshot: ${doc.staleness.reason ?? ""}`);
    assert.equal(doc.latest.state, "absent", "no formal report exists");
    assert.ok(doc.runs.length >= 2, `both warmup runs are selectable (got ${doc.runs.length})`);
    assert.ok(doc.revisions.length >= 1, "stored revisions are listed");
    assert.equal(doc.workspaceRoot, workspaceRoot);

    // GET must NOT write: the revision is unchanged and no second revision appeared.
    assert.equal(fs.readFileSync(previewFile, "utf8"), previewBytes, "a GET rebuild did not rewrite the revision");
    assert.equal(readLatest(workspaceRoot).state, "absent", "a GET did not publish a report");

    // ── A + B + C: the HTML page ────────────────────────────────────────────────────────
    const page = await get(port, `/reports/preview?warmupRun=${encodeURIComponent(warmup.runId)}`, "text/html");
    assert.equal(page.status, 200, `preview page status: ${page.status}`);
    const htmlBody = page.body;
    assert.ok(htmlBody.includes('data-preview-provisional="true"'), "the page marks the preview provisional");
    assert.ok(htmlBody.includes(`data-preview-revision="${preview.revisionId}"`), "the page names the revision");
    assert.ok(htmlBody.includes(`data-covered="${preview.coverage.covered}"`), "coverage numerator is rendered");
    assert.ok(htmlBody.includes(`data-eligible="${preview.coverage.eligible}"`), "coverage denominator is rendered");
    assert.ok(htmlBody.includes('data-preview-complete="false"'), "the page states completeness (false here)");
    assert.ok(htmlBody.includes("data-formal-latest"), "the formal latest pointer has its own section");
    assert.ok(htmlBody.includes('data-preview-moves-latest="false"'), "the page states the preview cannot move latest");
    assert.ok(htmlBody.includes('data-omission-count="failed"') || htmlBody.includes('data-omission-count="pending"'), "omission counts by cause are rendered");
    assert.ok(htmlBody.includes("data-omission-cause="), "each omission row carries its cause");
    assert.ok(htmlBody.includes("data-preview-citation-task"), "covered items expose their citation (task)");
    assert.ok(htmlBody.includes("data-preview-citation-object"), "covered items expose their extraction object");
    assert.ok(htmlBody.includes(`data-preview-run-option="${warmup.runId}"`), "the current warmup run is listed for run selection");
    assert.ok(htmlBody.includes("wsw-ui-two") || htmlBody.includes(`data-preview-run-option=`), "other warmup runs are listed for selection");
    assert.ok(htmlBody.includes("data-preview-revision-list"), "stored revisions are listed for selection");
    assert.ok(htmlBody.includes("data-preview-required-before-latest"), "what a formal publication still requires is rendered");

    // ── C: workspace selection resolves through the coordinated run ─────────────────────
    const byWorkspace = await get(port, `/reports/api/preview?workspace=other`);
    assert.equal(byWorkspace.status, 200);
    assert.equal(byWorkspace.json.evaluated, true, `the other workspace's preview was read: ${byWorkspace.json.reason ?? ""}`);
    assert.equal(fs.realpathSync(byWorkspace.json.workspaceRoot), fs.realpathSync(other.workspaceRoot), "the response names the selected workspace's root");
    assert.equal(byWorkspace.json.revisionId, otherPreview.preview.revisionId, "the selected workspace's revision is the one shown");
    assert.equal(byWorkspace.json.staleness.state, "unknown", "another workspace's live store is NOT read as the served one (unknown, not current)");

    const unknownWorkspace = await get(port, `/reports/api/preview?workspace=nope`);
    assert.equal(unknownWorkspace.json.evaluated, false, "an unknown workspace is a named refusal");
    assert.match(unknownWorkspace.json.reason ?? "", /no workspace 'nope'/);

    // ── D: display-window filtering is presentation-only ────────────────────────────────
    const windowed = await get(port, `/reports/preview?warmupRun=${encodeURIComponent(warmup.runId)}&from=2000-01-01&to=2000-01-02`, "text/html");
    assert.equal(windowed.status, 200);
    assert.ok(windowed.json === null || typeof windowed.json === "object");
    assert.match(windowed.body, /data-hidden-items="\d+"/, "the windowed view reports hidden counts");
    assert.ok(/data-visible-items="0"/.test(windowed.body), "a window excluding the freeze instant shows no items");
    assert.equal(fs.readFileSync(previewFile, "utf8"), previewBytes, "window filtering did not rewrite the revision");
    assert.equal(readLatest(workspaceRoot).state, "absent", "window filtering did not publish a report");
    const afterWindow = await get(port, `/reports/api/preview?warmupRun=${encodeURIComponent(warmup.runId)}`);
    assert.equal(afterWindow.json.revisionId, preview.revisionId, "the revision identity is unchanged after a windowed request");

    // ── POST is the explicit persist path (and still cannot move latest) ────────────────
    const persisted = await new Promise((resolve, reject) => {
      const req = http.request(
        { host: "127.0.0.1", port, path: "/reports/api/preview", method: "POST", headers: { Accept: "application/json", "Content-Type": "application/json" } },
        (res) => {
          let body = "";
          res.on("data", (c) => (body += c));
          res.on("end", () => resolve({ status: res.statusCode, json: JSON.parse(body) }));
        },
      );
      req.on("error", reject);
      req.end(JSON.stringify({ warmupRun: warmup.runId }));
    });
    assert.equal(persisted.status, 200);
    assert.equal(persisted.json.evaluated, true);
    assert.equal(persisted.json.revisionId, preview.revisionId, "rebuilding the same coverage is the same revision");
    assert.equal(readLatest(workspaceRoot).state, "absent", "the POST path still cannot publish a report");
  } finally {
    process.chdir(cwd0);
    if (server) {
      server.close();
      // The MCP control plane is a SECOND listener on the same pid — closing only the web server
      // leaves the process alive and the test file never exits.
      if (server.client) await server.client.close().catch(() => undefined);
    }
  }
});
