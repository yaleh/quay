// report-routes.ts — the `/reports` Web UI + JSON API routes (GOAL-920 S4,
// task gap-quay-report-webui-delivery).
//
// ── ONE CARRIER, ONE SCHEMA ────────────────────────────────────────────────────────────────────
// Every JSON endpoint calls the SAME functions the CLI/MCP call (`buildRunStatus`, `showReport`,
// `latestReport`, `validateReport` in `report/report-service.ts` + `report/report-run-store.ts`) and
// returns their documents UNCHANGED — the Web UI cannot answer 「what is the run's state」 或者
// 「what does the report say」 differently from `quay report status/show/latest/validate`.
// The two presentation-only documents are layered ON TOP of those reads:
//   · `/reports/api/view`     — the display-windowed view of an immutable report (`report-ui.ts`)
//   · `/reports/api/citation` — a citation resolved to task / canonical section / occurrence
//
// ── GENERATION IS THE REPORT SERVICE, NOT A COPY ───────────────────────────────────────────────
// POST `/reports/run` resolves the extraction namespace with `resolveExtractionNamespace`, reads
// the store ONCE through the Provider ABI (`readTaskSnapshot`), freezes it with `prepareReportRun`
// and executes it with `executeReportRun` — the exact path `quay report run` uses. The run is
// queued first and executed on the next turn of the event loop, so the page can poll
// `/reports/api/status` and a repeated POST while a run is queued/running ATTACHES to that run
// instead of creating a second one. Cancellation writes the same write-once `cancel.json` fact via
// `requestCancel`; a second cancel request is idempotent (`written:false`).
//
// ── WINDOW OPERATIONS DO NOT WRITE ────────────────────────────────────────────────────────────
// The view is computed in memory from `readReport`/`showReport`; no endpoint under a window filter
// writes a file, calls a model, creates a run or touches the extraction cache.

import type { IncomingMessage, ServerResponse } from "node:http";
import type { ProviderClient } from "../provider-client.ts";
import type { Manifest, ServePageCfg } from "./view/serve-render.ts";
import { readTaskSnapshot } from "../semantic/report-plan.ts";
import { executeReportRun, prepareReportRun } from "../report/report-service.ts";
import { resolveExtractionNamespace } from "../report/report-namespace.ts";
import { readCanonicalServedModel } from "../semantic/canonical-namespace.ts";
import { latestReport, showReport, validateReport } from "../report/report-readings.ts";
import {
  buildReportPreview,
  listPreviewRuns,
  previewStaleness,
  resolvePreviewWorkspace,
  showReportPreview,
} from "../report/report-preview.ts";
import { listPreviewRevisionIds, readPreview } from "../report/report-run-store.ts";
import { buildRunStatus } from "../report/report-run-store.ts";
import { latestRunId, listRunIds, readRun } from "../report/run-store/run-manifest.ts";
import { requestCancel } from "../report/run-store/cancel-fact.ts";
import type { TaskLike } from "../semantic/semantic-fingerprint.ts";
import {
  buildPreviewView,
  buildReportView,
  citationHref,
  freshnessForReport,
  isActiveUiPhase,
  parseDisplayWindow,
  projectionQueryOf,
  readGraphProjection,
  renderCitationPage,
  renderReportDetailPage,
  renderReportPreviewPage,
  renderReportsListPage,
  renderGraphProjectionPage,
  resolveCitation,
  uiPhaseOf,
  unavailableReportView,
  type CitationResolution,
  type DisplayWindow,
  type FreshnessReading,
  type PreviewRevisionRow,
} from "./report-ui.ts";

function sendJson(res: ServerResponse, status: number, doc: unknown): void {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8" });
  res.end(JSON.stringify(doc, null, 2) + "\n");
}

function sendHtml(res: ServerResponse, status: number, body: string): void {
  res.writeHead(status, { "Content-Type": "text/html; charset=utf-8" });
  res.end(body);
}

function sendHtmlError(res: ServerResponse, status: number, title: string, reason: string): void {
  sendHtml(
    res,
    status,
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${escapeForHtml(title)}</title></head>` +
      `<body><main id="main"><h1>${escapeForHtml(title)}</h1><p>${escapeForHtml(reason)}</p><p><a href="/reports">← Reports</a></p></main></body></html>`,
  );
}

function escapeForHtml(s: unknown): string {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c] as string));
}

function wantsJson(req: IncomingMessage, url: URL): boolean {
  if (url.searchParams.get("format") === "json") return true;
  const accept = String(req.headers.accept ?? "");
  if (accept.includes("application/json")) return true;
  const ct = String(req.headers["content-type"] ?? "");
  return ct.includes("application/json");
}

async function readBody(req: IncomingMessage): Promise<string> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
    total += buf.length;
    if (total > 1_000_000) throw new Error("request body too large");
    chunks.push(buf);
  }
  return Buffer.concat(chunks).toString("utf8");
}

async function readFields(req: IncomingMessage): Promise<Record<string, string>> {
  const raw = await readBody(req);
  if (raw.trim() === "") return {};
  const ct = String(req.headers["content-type"] ?? "");
  if (ct.includes("application/json")) {
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const out: Record<string, string> = {};
      for (const [k, v] of Object.entries(parsed ?? {})) {
        if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
      }
      return out;
    } catch {
      return {};
    }
  }
  const params = new URLSearchParams(raw);
  const out: Record<string, string> = {};
  for (const [k, v] of params.entries()) out[k] = v;
  return out;
}

function providerIdOf(manifest: Manifest | null | undefined): string | null {
  const id = manifest && typeof (manifest as Record<string, unknown>).id === "string" ? (manifest as Record<string, unknown>).id : null;
  return typeof id === "string" && id.trim() !== "" ? id : null;
}

async function readLiveTasks(client: ProviderClient): Promise<{ tasks: TaskLike[] | null; reason: string | null }> {
  try {
    const snapshot = await readTaskSnapshot(client);
    return { tasks: snapshot.tasks, reason: null };
  } catch (err) {
    return { tasks: null, reason: (err as Error)?.message ?? String(err) };
  }
}

function unavailableCitation(runId: string, itemId: string, state: "absent" | "unreadable", reason: string | null): CitationResolution {
  return {
    command: "report citation",
    schema: "quay-report-citation/v1",
    evaluated: false,
    state,
    runId,
    reportId: null,
    itemId,
    taskId: null,
    taskHref: null,
    section: null,
    occurrence: null,
    citation: null,
    sourceHash: { claimed: null, reportRow: null, snapshot: null, live: null, matches: null },
    snapshot: { state: "absent", id: "", reason: null },
    live: { evaluated: false, reason: null },
    reasons: [reason ?? "no readable report for this citation"],
    reason: reason ?? "no readable report for this citation",
  };
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

// ── generation (POST /reports/run) ─────────────────────────────────────────────────────────────

async function handleGenerate(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  client: ProviderClient,
  manifest: Manifest,
  cfg: ServePageCfg,
): Promise<void> {
  const root = cfg.workspaceRoot;
  const json = wantsJson(req, url);

  // A repeated generate while a run is queued/running ATTACHES to that run (no second run).
  for (const id of listRunIds(root)) {
    const read = readRun(root, id);
    if (read.state === "ok" && read.run && (read.run.phase === "queued" || read.run.phase === "running")) {
      const status = buildRunStatus(root, id);
      const doc = {
        command: "report run",
        schema: "quay-report-run-start/v1",
        evaluated: true,
        attached: true,
        runId: id,
        snapshotId: read.run.snapshotId,
        namespace: read.run.namespace,
        status,
        reason: "an active run already exists; attached to it",
      };
      if (json) sendJson(res, 200, doc);
      else {
        res.writeHead(303, { Location: `/reports/${encodeURIComponent(id)}` });
        res.end();
      }
      return;
    }
  }

  let resolution: ReturnType<typeof resolveExtractionNamespace>;
  try {
    // The Web UI takes no namespace flag: the workspace's canonical declaration wins (one
    // declaration point — task gap-semantic-report-namespace-alignment). Absent ⇒ the resolver's
    // own detection, which reads the namespace the extraction objects were actually written under.
    const canonical = readCanonicalServedModel(root);
    if (canonical.error !== null) {
      const doc = { command: "report run", schema: "quay-report-run-start/v1", evaluated: false, runId: null, reason: `report run: ${canonical.error}`, namespace: [] };
      if (json) sendJson(res, 500, doc);
      else sendHtmlError(res, 500, "Report generation failed", doc.reason);
      return;
    }
    resolution = resolveExtractionNamespace(root, canonical.source === "declared" ? { servedModel: canonical.servedModel } : undefined);
  } catch (err) {
    const reason = (err as Error)?.message ?? String(err);
    const doc = { command: "report run", schema: "quay-report-run-start/v1", evaluated: false, runId: null, reason, namespace: [] };
    if (json) sendJson(res, 500, doc);
    else sendHtmlError(res, 500, "Report generation failed", reason);
    return;
  }
  if (resolution.state === "ambiguous" || resolution.state === "unreadable") {
    const doc = {
      command: "report run",
      schema: "quay-report-run-start/v1",
      evaluated: false,
      runId: null,
      reason: resolution.reason ?? resolution.state,
      namespace: resolution.pairs,
    };
    if (json) sendJson(res, 409, doc);
    else sendHtmlError(res, 409, "Report generation refused", doc.reason);
    return;
  }

  let snapshot: Awaited<ReturnType<typeof readTaskSnapshot>>;
  try {
    snapshot = await readTaskSnapshot(client);
  } catch (err) {
    const reason = (err as Error)?.message ?? String(err);
    const doc = { command: "report run", schema: "quay-report-run-start/v1", evaluated: false, runId: null, reason, namespace: [] };
    if (json) sendJson(res, 500, doc);
    else sendHtmlError(res, 500, "Report generation failed", reason);
    return;
  }

  let prepared: ReturnType<typeof prepareReportRun>;
  try {
    prepared = prepareReportRun({
      root,
      tasks: snapshot.tasks,
      malformed: snapshot.malformed,
      provider: providerIdOf(manifest),
      namespace: resolution.namespace,
      execution: "inline",
    });
  } catch (err) {
    const reason = (err as Error)?.message ?? String(err);
    const doc = { command: "report run", schema: "quay-report-run-start/v1", evaluated: false, runId: null, reason, namespace: [] };
    if (json) sendJson(res, 500, doc);
    else sendHtmlError(res, 500, "Report generation failed", reason);
    return;
  }

  const runId = prepared.runId;
  // Execute AFTER this response is sent: the run is visible as `queued` to a poller / a second
  // POST, which therefore attaches instead of racing a second snapshot+report.
  const timer = setTimeout(() => {
    void executeReportRun({ root, runId }).catch((err) => {
      console.error(`[quay serve] report run ${runId} execution error:`, (err as Error)?.stack ?? String(err));
    });
  }, 5);
  if (typeof timer.unref === "function") timer.unref();

  const status = buildRunStatus(root, runId);
  const doc = {
    command: "report run",
    schema: "quay-report-run-start/v1",
    evaluated: true,
    attached: false,
    runId,
    snapshotId: prepared.snapshot.snapshotId,
    namespace: resolution.namespace,
    status,
    reason: null,
  };
  if (json) sendJson(res, 202, doc);
  else {
    res.writeHead(303, { Location: `/reports/${encodeURIComponent(runId)}` });
    res.end();
  }
}

// ── cancellation (POST /reports/cancel) ────────────────────────────────────────────────────────

async function handleCancel(req: IncomingMessage, res: ServerResponse, url: URL, cfg: ServePageCfg): Promise<void> {
  const root = cfg.workspaceRoot;
  const json = wantsJson(req, url);
  let fields: Record<string, string> = {};
  try {
    fields = await readFields(req);
  } catch {
    fields = {};
  }
  const requestedId = (fields.runId ?? url.searchParams.get("runId") ?? url.searchParams.get("run") ?? "").trim();
  const id = requestedId !== "" ? requestedId : latestRunId(root);
  const reason = (fields.reason ?? url.searchParams.get("reason") ?? "").trim() || "cancelled from Quay Web UI";
  if (!id) {
    const doc = { command: "report cancel", schema: "quay-report-cancel-result/v1", evaluated: false, runId: null, reason: "no report run exists in this workspace" };
    if (json) sendJson(res, 404, doc);
    else sendHtmlError(res, 404, "Cancel refused", doc.reason);
    return;
  }
  const run = readRun(root, id);
  if (run.state !== "ok" || !run.run) {
    const doc = { command: "report cancel", schema: "quay-report-cancel-result/v1", evaluated: false, runId: id, reason: `run ${id} is ${run.state}: ${run.reason ?? ""}` };
    if (json) sendJson(res, 404, doc);
    else sendHtmlError(res, 404, "Cancel refused", doc.reason);
    return;
  }
  const result = requestCancel(root, id, reason);
  const doc = {
    command: "report cancel",
    schema: "quay-report-cancel-result/v1",
    runId: id,
    phase: run.run.phase,
    written: result.written,
    alreadyRequestedAt: result.written ? null : result.record.requestedAt,
    cancel: result.record,
    terminal: ["succeeded", "failed", "cancelled"].includes(run.run.phase),
    evaluated: true,
  };
  if (json) sendJson(res, 200, doc);
  else {
    res.writeHead(303, { Location: `/reports/${encodeURIComponent(id)}` });
    res.end();
  }
}

// ── provisional previews (task gap-quay-partial-report-during-warmup) ────────────────────────
//
// GET never writes: the API/page builds the preview IN MEMORY (`write:false`) so reloading a page
// cannot accrete revisions. Persisting a revision is the explicit POST below (the same
// `buildReportPreview` call the CLI makes with its default `write:true`).
//
// Nothing here touches `latest.json`: the preview document has no latest field and the only writer
// of the pointer is the formal run's write phase.

interface PreviewRoutePayload {
  document: unknown;
  preview: Awaited<ReturnType<typeof showReportPreview>>["preview"];
  state: "ok" | "absent" | "unreadable";
  reason: string | null;
  staleness: ReturnType<typeof previewStaleness> | null;
  window: DisplayWindow;
  view: ReturnType<typeof buildPreviewView> | null;
  latest: { state: string; runId: string | null };
  runs: ReturnType<typeof listPreviewRuns>["runs"];
  revisions: PreviewRevisionRow[];
  effectiveRoot: string;
}

async function previewPayload(
  root: string,
  url: URL,
  client: ProviderClient,
  window: DisplayWindow,
  opts: { write: boolean },
): Promise<PreviewRoutePayload> {
  const revision = url.searchParams.get("revision");
  const requestedRun = url.searchParams.get("warmupRun") ?? url.searchParams.get("warmup-run");
  const workspace = url.searchParams.get("workspace");
  let effectiveRoot = root;
  let warmupRunId = requestedRun;
  let workspaceResolution: ReturnType<typeof resolvePreviewWorkspace> | null = null;
  if (workspace !== null && workspace !== "") {
    workspaceResolution = resolvePreviewWorkspace(root, workspace);
    if (workspaceResolution.ok && workspaceResolution.root) {
      effectiveRoot = workspaceResolution.root;
      warmupRunId = warmupRunId ?? workspaceResolution.warmupRunId;
    }
  }

  let preview: PreviewRoutePayload["preview"] = null;
  let state: PreviewRoutePayload["state"] = "ok";
  let reason: string | null = null;
  let document: unknown;
  if (workspaceResolution !== null && !workspaceResolution.ok) {
    state = "absent";
    reason = workspaceResolution.reason;
    document = { command: "report preview", schema: "quay-report-preview-result/v1", evaluated: false, state, warmupRunId, workspace, reason };
  } else if (revision !== null && revision !== "") {
    const shown = showReportPreview(effectiveRoot, { revisionId: revision });
    preview = shown.preview;
    state = shown.state;
    reason = shown.reason;
    document = shown;
  } else if (warmupRunId !== null && warmupRunId !== "") {
    const built = buildReportPreview({ root: effectiveRoot, warmupRunId, write: opts.write });
    preview = built.preview;
    state = built.state;
    reason = built.reason;
    document = built;
  } else {
    const shown = showReportPreview(effectiveRoot, {});
    preview = shown.preview;
    state = shown.state;
    reason = shown.reason;
    document = shown;
  }

  // Freshness is only measurable for the SERVED workspace: another workspace's live store needs its
  // own provider client, and reading the wrong store would be a false 「current」.
  const sameWorkspace = effectiveRoot === root;
  const live = preview && sameWorkspace ? await readLiveTasks(client) : { tasks: null, reason: preview ? "the preview belongs to another workspace; its live store is not the served one" : null };
  const staleness = preview ? previewStaleness(preview, live.tasks) : null;
  const latest = latestReport(effectiveRoot, null);
  const runs = listPreviewRuns(effectiveRoot).runs;
  const revisions: PreviewRevisionRow[] = [];
  for (const id of listPreviewRevisionIds(effectiveRoot)) {
    const read = readPreview(effectiveRoot, id);
    if (read.state !== "ok" || !read.preview) continue;
    if (warmupRunId && read.preview.warmupRunId !== warmupRunId) continue;
    revisions.push({
      revisionId: read.preview.revisionId,
      warmupRunId: read.preview.warmupRunId,
      state: read.preview.state,
      covered: read.preview.coverage.covered,
      eligible: read.preview.coverage.eligible,
      generatedAt: read.preview.generatedAt,
      predecessorRevisionId: read.preview.predecessorRevisionId,
    });
  }
  const view = preview ? buildPreviewView(preview, window) : null;
  return {
    document,
    preview,
    state,
    reason,
    staleness,
    window,
    view,
    latest: { state: latest.state, runId: latest.pointer?.runId ?? null },
    runs,
    revisions,
    effectiveRoot,
  };
}

// ── route dispatch ─────────────────────────────────────────────────────────────────────────────

export async function handleReportRoutes(
  req: IncomingMessage,
  res: ServerResponse,
  url: URL,
  client: ProviderClient,
  manifest: Manifest,
  cfg: ServePageCfg,
): Promise<boolean> {
  const p = url.pathname;
  if (p !== "/reports" && !p.startsWith("/reports/")) return false;
  const root = cfg.workspaceRoot;
  const lang = cfg.lang;
  const identity = cfg.identity ?? null;

  if (req.method === "POST") {
    if (p === "/reports/run" || p === "/reports/api/run") {
      await handleGenerate(req, res, url, client, manifest, cfg);
      return true;
    }
    if (p === "/reports/cancel" || p === "/reports/api/cancel") {
      await handleCancel(req, res, url, cfg);
      return true;
    }
    if (p === "/reports/preview/build" || p === "/reports/api/preview") {
      // The ONLY write path of the preview feature: persist one immutable revision. It cannot move
      // `latest.json` (buildReportPreview has no access to the pointer's writer).
      const payload = await previewPayload(root, url, client, parseDisplayWindow(url.searchParams), { write: true });
      if (wantsJson(req, url)) sendJson(res, 200, payload.document);
      else {
        const rev = payload.preview?.revisionId;
        res.writeHead(303, { Location: rev ? `/reports/preview?revision=${encodeURIComponent(rev)}` : "/reports/preview" });
        res.end();
      }
      return true;
    }
    sendJson(res, 405, { evaluated: false, reason: `method ${req.method} is not supported on ${p}` });
    return true;
  }

  if (req.method !== "GET" && req.method !== "HEAD") {
    sendJson(res, 405, { evaluated: false, reason: `method ${req.method} is not supported on ${p}` });
    return true;
  }

  // ── JSON API ────────────────────────────────────────────────────────────────────────────────
  if (p === "/reports/api/runs") {
    const runs: unknown[] = [];
    const uiStates: Record<string, string> = {};
    for (const id of listRunIds(root)) {
      const status = buildRunStatus(root, id);
      if (!status) continue;
      runs.push(status);
      uiStates[id] = uiPhaseOf(status);
    }
    sendJson(res, 200, { command: "report runs", schema: "quay-report-runs/v1", evaluated: true, runs, uiStates });
    return true;
  }

  if (p === "/reports/api/status") {
    const requested = url.searchParams.get("runId") ?? url.searchParams.get("run");
    const id = requested ?? latestRunId(root);
    const doc = id ? buildRunStatus(root, id) : null;
    if (!doc) {
      sendJson(res, 200, {
        command: "report status",
        schema: "quay-report-status/v1",
        evaluated: false,
        runId: id ?? null,
        reason: id ? `run ${id} is absent or unreadable` : "no report run exists in this workspace",
      });
      return true;
    }
    sendJson(res, 200, doc);
    return true;
  }

  if (p === "/reports/api/show") {
    sendJson(res, 200, showReport(root, url.searchParams.get("runId") ?? url.searchParams.get("run") ?? null));
    return true;
  }

  if (p === "/reports/api/latest") {
    const live = await readLiveTasks(client);
    const doc = latestReport(root, live.tasks);
    sendJson(res, 200, live.reason ? { ...doc, storeRead: { evaluated: false, reason: live.reason } } : doc);
    return true;
  }

  if (p === "/reports/api/validate") {
    const live = await readLiveTasks(client);
    const runId = url.searchParams.get("runId") ?? url.searchParams.get("run") ?? null;
    const doc = validateReport(root, { runId, currentTasks: live.tasks });
    sendJson(res, 200, live.reason ? { ...doc, storeRead: { evaluated: false, reason: live.reason } } : doc);
    return true;
  }

  if (p === "/reports/api/view") {
    const requested = url.searchParams.get("runId") ?? url.searchParams.get("run");
    const window = parseDisplayWindow(url.searchParams);
    const show = showReport(root, requested ?? null);
    if (show.state === "ok" && show.report) {
      sendJson(res, 200, buildReportView(show.report, window));
    } else {
      sendJson(res, 200, unavailableReportView(show.runId || requested || "", window, show.state === "unreadable" ? "unreadable" : "absent", show.reason));
    }
    return true;
  }

  if (p === "/reports/api/preview") {
    const payload = await previewPayload(root, url, client, parseDisplayWindow(url.searchParams), { write: false });
    sendJson(res, 200, {
      command: "report preview",
      schema: "quay-report-preview-api/v1",
      evaluated: payload.preview !== null,
      state: payload.state,
      reason: payload.reason,
      result: payload.document,
      revisionId: payload.preview?.revisionId ?? null,
      provisional: true,
      preview: payload.preview,
      view: payload.view,
      staleness: payload.staleness,
      latest: payload.latest,
      runs: payload.runs,
      revisions: payload.revisions,
      workspaceRoot: payload.effectiveRoot,
    });
    return true;
  }

  if (p === "/reports/api/previews") {
    sendJson(res, 200, listPreviewRuns(root));
    return true;
  }

  if (p === "/reports/api/citation") {
    const requested = url.searchParams.get("runId") ?? url.searchParams.get("run");
    const itemId = url.searchParams.get("itemId") ?? url.searchParams.get("item") ?? "";
    const show = showReport(root, requested ?? null);
    if (itemId === "") {
      sendJson(res, 400, unavailableCitation(show.runId || requested || "", "", "absent", "itemId is required"));
      return true;
    }
    if (show.state !== "ok" || !show.report) {
      const state = show.state === "unreadable" ? "unreadable" : "absent";
      sendJson(res, 200, unavailableCitation(show.runId || requested || "", itemId, state, show.reason));
      return true;
    }
    const live = await readLiveTasks(client);
    sendJson(res, 200, resolveCitation({ root, report: show.report, itemId, liveTasks: live.tasks }));
    return true;
  }

  // ── PEC-008: the semantic-graph projection (read-only; additive — no existing route changes) ──
  // Both endpoints call the SAME `projectView` the CLI calls; neither writes, generates a report or
  // touches the report carriers. `state: refused` is a 400, `not-evaluated` a 200 whose document
  // SAYS it could not look (a 404 would read as 「nothing there」, which is a different claim).
  if (p === "/reports/api/projection") {
    const result = readGraphProjection(root, projectionQueryOf(url.searchParams));
    sendJson(res, result.state === "refused" ? 400 : 200, result);
    return true;
  }

  if (p === "/reports/graph-projection") {
    const result = readGraphProjection(root, projectionQueryOf(url.searchParams));
    sendHtml(res, result.state === "refused" ? 400 : 200, renderGraphProjectionPage({ result, identity, lang }));
    return true;
  }

  // ── HTML pages ──────────────────────────────────────────────────────────────────────────────
  if (p === "/reports") {
    const live = await readLiveTasks(client);
    const latest = latestReport(root, live.tasks);
    const runs: Array<{ status: NonNullable<ReturnType<typeof buildRunStatus>>; uiPhase: ReturnType<typeof uiPhaseOf> }> = [];
    for (const id of listRunIds(root)) {
      const status = buildRunStatus(root, id);
      if (status) runs.push({ status, uiPhase: uiPhaseOf(status) });
    }
    sendHtml(res, 200, renderReportsListPage({ runs, latest, identity, lang }));
    return true;
  }

  // ⛔ BEFORE the `/reports/<id>` detail matcher: `preview` would otherwise be read as a run id.
  if (p === "/reports/preview") {
    const payload = await previewPayload(root, url, client, parseDisplayWindow(url.searchParams), { write: false });
    const preview = payload.preview;
    sendHtml(
      res,
      200,
      renderReportPreviewPage({
        preview,
        state: payload.state,
        reason: payload.reason,
        staleness: payload.staleness,
        view: preview && payload.view ? payload.view : null,
        latest: payload.latest,
        runs: payload.runs,
        revisions: payload.revisions,
        identity,
        window: payload.window,
        lang,
      }),
    );
    return true;
  }

  const citationM = /^\/reports\/([^/]+)\/citation\/([^/]+)$/.exec(p);
  if (citationM) {
    const runId = decodeSegment(citationM[1]);
    const itemId = decodeSegment(citationM[2]);
    const show = showReport(root, runId);
    let resolution: CitationResolution;
    if (show.state === "ok" && show.report) {
      const live = await readLiveTasks(client);
      resolution = resolveCitation({ root, report: show.report, itemId, liveTasks: live.tasks });
    } else {
      const state = show.state === "unreadable" ? "unreadable" : "absent";
      resolution = unavailableCitation(runId, itemId, state, show.reason);
    }
    sendHtml(res, resolution.evaluated ? 200 : 404, renderCitationPage({ runId, resolution, identity, lang }));
    return true;
  }

  const detailM = /^\/reports\/([^/]+)$/.exec(p);
  if (detailM) {
    const runId = decodeSegment(detailM[1]);
    const status = buildRunStatus(root, runId);
    if (!status) {
      sendHtmlError(res, 404, "Report run not found", `no report run ${runId} in this workspace`);
      return true;
    }
    const show = showReport(root, runId);
    const window: DisplayWindow = parseDisplayWindow(url.searchParams);
    const live = await readLiveTasks(client);
    const freshness: FreshnessReading =
      show.state === "ok" && show.report
        ? freshnessForReport(root, show.report, live.tasks)
        : { state: "unknown", evaluated: false, changed: 0, added: 0, removed: 0, reason: `no readable report: ${show.reason ?? show.state}` };
    const view = show.state === "ok" && show.report ? buildReportView(show.report, window) : null;
    sendHtml(
      res,
      200,
      renderReportDetailPage({
        status,
        uiPhase: uiPhaseOf(status),
        show,
        view,
        freshness,
        identity,
        window,
        lang,
      }),
    );
    return true;
  }

  sendHtmlError(res, 404, "Not found", `no route for ${p}`);
  return true;
}

/** Re-exported for the contract test to assert the same helper the page uses. */
export { citationHref, isActiveUiPhase };
