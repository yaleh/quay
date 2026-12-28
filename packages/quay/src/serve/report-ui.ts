// report-ui.ts — the Web UI's PRESENTATION-ONLY model for full-history reports (GOAL-920 S4,
// task gap-quay-report-webui-delivery).
//
// ── WHAT THIS FILE IS, AND IS NOT ───────────────────────────────────────────────────────────────
// It READS the same carriers the CLI/MCP read (`report/report-run-store.ts` +
// `report/report-service.ts`) and builds display-only documents on top of them:
//
//   · `uiPhaseOf(status)`     — the UI state vocabulary, adding `cancel_requested` as a DERIVED
//                               phase (a queued/running run with a cancellation fact) without
//                               changing the shared `RunStatusDocument` schema.
//   · `parseDisplayWindow` /  — a DISPLAY-ONLY time window. It filters the view of an already
//     `buildReportView`        generated, immutable report; it never touches the report file, the
//                               frozen snapshot, the extraction cache or a generation plan.
//   · `resolveCitation`       — resolves one report item's citation to task / canonical section /
//                               occurrence and judges `sourceHash` against the report row, the
//                               frozen snapshot and (when supplied) the live store. A mismatch is
//                               `invalid` or `stale`, NEVER `ok` (硬规则 3b).
//   · `render*Page`           — the three HTML views.
//
// ⛔ NO second report generator, cache reader or citation verifier lives here: the documents the
// API returns are the SAME documents `report status/show/latest/validate` produce (`report-routes`
// calls the service directly), and this file only adds presentation-layer readings.
//
// ── THE DISPLAY WINDOW'S TIME BASIS (honest reading) ───────────────────────────────────────────
// The immutable `ReportDocument` carries ONE time coordinate for the whole snapshot: `frozenAt`
// (plus `generatedAt`). Tasks/sections/items carry NO per-item timestamps in the v1 report schema
// (`ReportTaskRow` / `ReportSectionRow` / `ReportItem` have none). A display window therefore
// compares that one instant: a window containing `frozenAt` shows the full report, a window
// excluding it hides every row. The view states `timeBasis: "report.frozenAt"` and
// `perItemTimestamps: false` rather than inventing per-item times. Clearing the window
// (`window=all`, or omitting the params) restores the complete report by construction.

import type { ReportDocument, ReportPreviewDocument, RunStatusDocument } from "../report/report-run-store.ts";
import * as GraphProjection from "../semantic/graph/graph-projection.ts";
import type { TokenReading } from "../report/run-store/types.ts";
import type { LatestDocument, ShowDocument, ValidateDocument } from "../report/report-readings.ts";
import type { PreviewStalenessReading } from "../report/report-preview.ts";
import type { CitationRef } from "../report/report-planner.ts";
import type { ReportItem, ReportTaskRow } from "../report/report-map-reduce.ts";
import {
  readFrozenSnapshot,
  snapshotTaskLike,
  diffSnapshotToTasks,
  type FrozenSnapshot,
} from "../report/report-snapshot.ts";
import { buildTaskSemanticKeys, workspaceScopeFor, type TaskLike } from "../semantic/semantic-fingerprint.ts";
import {
  html,
  escapeHtml,
  pageStyles,
  modernistStyles,
  renderSiteNav,
  renderMobileChrome,
  pageTitle,
  htmlLangTag,
  tableWrap,
  DEFAULT_LANG,
  type Lang,
  type ServeIdentity,
} from "./view/serve-render.ts";

// ── UI state vocabulary ────────────────────────────────────────────────────────────────────────

export type UiPhase = "queued" | "running" | "cancel_requested" | "succeeded" | "failed" | "cancelled";

/** The presentation state of a run. `cancel_requested` is DERIVED — the shared status schema has
 *  no such phase (the cancellation is a separate FACT + `cancelRequestedAt`); folding it into the
 *  UI vocabulary here keeps the shared document untouched while still showing the user a distinct
 *  state (a run that is still winding down after a cancel request is neither plain `running` nor
 *  `cancelled`). A terminal phase always wins over a late cancellation fact. */
export function uiPhaseOf(status: RunStatusDocument): UiPhase {
  if (status.phase === "queued" || status.phase === "running") {
    if (status.cancelRequestedAt !== null || status.carriers.cancel === "ok") return "cancel_requested";
    return status.phase;
  }
  return status.phase;
}

export function isActiveUiPhase(phase: UiPhase): boolean {
  return phase === "queued" || phase === "running" || phase === "cancel_requested";
}

// ── display-only window ────────────────────────────────────────────────────────────────────────

export interface DisplayWindow {
  kind: "all" | "between";
  /** The raw `window` query value, or null when absent. */
  raw: string | null;
  label: string;
  from: string | null;
  to: string | null;
  fromMs: number | null;
  toMs: number | null;
  /** false ⇔ the window could not be parsed/validated; the view must not be silently 「all」. */
  evaluated: boolean;
  reason: string | null;
  timeBasis: "report.frozenAt";
}

function parseInstant(raw: string, name: string): { ms: number | null; iso: string | null; error: string | null } {
  const text = raw.trim();
  if (text === "") return { ms: null, iso: null, error: null };
  // A date-only value is read as UTC midnight. A full ISO timestamp keeps its own instant.
  const normalized = /^\d{4}-\d{2}-\d{2}$/.test(text) ? `${text}T00:00:00.000Z` : text;
  const ms = Date.parse(normalized);
  if (!Number.isFinite(ms)) return { ms: null, iso: null, error: `${name} is not a parseable ISO instant: ${JSON.stringify(raw)}` };
  return { ms, iso: new Date(ms).toISOString(), error: null };
}

/**
 * Parse the display window from request query params.
 *
 * Accepted forms:
 *   · absent / `window=all` / `window=full`     → the complete report (default)
 *   · `window=<N>h` or `window=<N>d`            → a relative window ending at `nowMs`
 *   · `from=<ISO>&to=<ISO>` (either open-ended) → an explicit interval, `to` inclusive
 *   · `window=<ISO>..<ISO>`                     → the same interval in one token
 *
 * A malformed value returns `evaluated:false` + the named reason; it is never treated as `all`.
 */
export function parseDisplayWindow(params: URLSearchParams, nowMs: number = Date.now()): DisplayWindow {
  const rawWindow = params.get("window");
  const rawFrom = params.get("from");
  const rawTo = params.get("to");
  const base: DisplayWindow = {
    kind: "all",
    raw: rawWindow,
    label: "full report (no display window)",
    from: null,
    to: null,
    fromMs: null,
    toMs: null,
    evaluated: true,
    reason: null,
    timeBasis: "report.frozenAt",
  };
  let fromRaw = rawFrom;
  let toRaw = rawTo;
  let windowLabel: string | null = null;

  if (rawWindow !== null) {
    const w = rawWindow.trim();
    if (w === "" || w.toLowerCase() === "all" || w.toLowerCase() === "full") {
      // Explicit full view; explicit from/to (if any) still apply below.
    } else {
      const rel = /^(\d+)([hd])$/i.exec(w);
      if (rel) {
        const n = Number(rel[1]);
        if (!Number.isInteger(n) || n <= 0) {
          return { ...base, evaluated: false, reason: `window ${JSON.stringify(rawWindow)} must be a positive duration (e.g. 24h, 7d)` };
        }
        const unitMs = rel[2].toLowerCase() === "d" ? 86_400_000 : 3_600_000;
        const fromMs = nowMs - n * unitMs;
        fromRaw = new Date(fromMs).toISOString();
        toRaw = new Date(nowMs).toISOString();
        windowLabel = `last ${n}${rel[2].toLowerCase()}`;
      } else if (w.includes("..")) {
        const [a, b] = w.split("..");
        fromRaw = a ?? "";
        toRaw = b ?? "";
        windowLabel = null;
      } else {
        return { ...base, evaluated: false, reason: `unsupported window ${JSON.stringify(rawWindow)} — use all, <N>h, <N>d, or <ISO>..<ISO>` };
      }
    }
  }

  const from = fromRaw !== null ? parseInstant(fromRaw, "from") : { ms: null, iso: null, error: null };
  if (from.error) return { ...base, evaluated: false, reason: from.error };
  const to = toRaw !== null ? parseInstant(toRaw, "to") : { ms: null, iso: null, error: null };
  if (to.error) return { ...base, evaluated: false, reason: to.error };
  if (from.ms !== null && to.ms !== null && from.ms > to.ms) {
    return { ...base, evaluated: false, reason: "the display window's from instant is after its to instant" };
  }
  if (from.ms === null && to.ms === null) {
    return { ...base, label: rawWindow === null ? base.label : "full report (window=all)" };
  }
  const kind = "between";
  const label =
    windowLabel ??
    `${from.iso ?? "—"} .. ${to.iso ?? "—"} (inclusive, ${"report.frozenAt"} time basis)`;
  return {
    kind,
    raw: rawWindow,
    label,
    from: from.iso,
    to: to.iso,
    fromMs: from.ms,
    toMs: to.ms,
    evaluated: true,
    reason: null,
    timeBasis: "report.frozenAt",
  };
}

/** Does `ms` fall inside the window? Returns null when the window did not evaluate. */
export function instantInWindow(ms: number, window: DisplayWindow): boolean | null {
  if (!window.evaluated) return null;
  if (!Number.isFinite(ms)) return null;
  if (window.kind === "all") return true;
  if (window.fromMs !== null && ms < window.fromMs) return false;
  if (window.toMs !== null && ms > window.toMs) return false;
  return true;
}

// ── the windowed report view (presentation-only document) ──────────────────────────────────────

export interface ReportCounts {
  tasks: number;
  sections: number;
  items: number;
  claims: number;
}

export interface ReportViewDocument {
  command: "report view";
  schema: "quay-report-view/v1";
  /** true ⇔ the window parsed and the report's time coordinate was readable. */
  evaluated: boolean;
  state: "ok" | "absent" | "unreadable";
  runId: string;
  reportHash: string | null;
  snapshotHash: string | null;
  generatedAt: string | null;
  frozenAt: string | null;
  timeBasis: "report.frozenAt";
  perItemTimestamps: false;
  window: DisplayWindow;
  full: ReportCounts | null;
  visible: ReportCounts | null;
  hidden: ReportCounts | null;
  items: ReportItem[];
  claims: ReportItem[];
  tasks: ReportTaskRow[];
  /** The generation call plan recorded on the immutable report — identical across windows. */
  generationPlan: ReportDocument["mapReduce"] | null;
  usage: TokenReading | null;
  reason: string | null;
}

function countsOf(report: ReportDocument): ReportCounts {
  const sections = report.tasks.reduce((sum, t) => sum + t.sections.length, 0);
  return { tasks: report.tasks.length, sections, items: report.items.length, claims: report.claims.length };
}

function subtractCounts(a: ReportCounts, b: ReportCounts): ReportCounts {
  return {
    tasks: a.tasks - b.tasks,
    sections: a.sections - b.sections,
    items: a.items - b.items,
    claims: a.claims - b.claims,
  };
}

/**
 * Filter an ALREADY-GENERATED report into a display view. PURE: it never mutates `report`, never
 * writes a file and never reads the extraction cache. The returned `reportHash`/`snapshotHash`/
 * `generationPlan` are copied verbatim from the immutable report, so any window produces the same
 * product identity.
 */
export function buildReportView(report: ReportDocument, window: DisplayWindow): ReportViewDocument {
  const full = countsOf(report);
  const frozenMs = Date.parse(report.frozenAt);
  const base: ReportViewDocument = {
    command: "report view",
    schema: "quay-report-view/v1",
    evaluated: false,
    state: "ok",
    runId: report.runId,
    reportHash: report.reportId,
    snapshotHash: report.snapshotId,
    generatedAt: report.generatedAt,
    frozenAt: report.frozenAt,
    timeBasis: "report.frozenAt",
    perItemTimestamps: false,
    window,
    full,
    visible: null,
    hidden: null,
    items: [],
    claims: [],
    tasks: [],
    generationPlan: report.mapReduce,
    usage: report.usage,
    reason: null,
  };
  if (!window.evaluated) {
    return { ...base, reason: window.reason ?? "the display window could not be evaluated" };
  }
  if (!Number.isFinite(frozenMs)) {
    return { ...base, reason: `the report's frozenAt ${JSON.stringify(report.frozenAt)} is not a parseable instant` };
  }
  const included = instantInWindow(frozenMs, window);
  if (included === null) {
    return { ...base, reason: "the display window could not be evaluated against report.frozenAt" };
  }
  if (!included) {
    const none: ReportCounts = { tasks: 0, sections: 0, items: 0, claims: 0 };
    return { ...base, evaluated: true, visible: none, hidden: full };
  }
  return {
    ...base,
    evaluated: true,
    visible: full,
    hidden: { tasks: 0, sections: 0, items: 0, claims: 0 },
    items: report.items.slice(),
    claims: report.claims.slice(),
    tasks: report.tasks.slice(),
  };
}

/** A view document for a run with no readable report (absent / not-ready / unreadable). */
export function unavailableReportView(runId: string, window: DisplayWindow, state: "absent" | "unreadable", reason: string | null): ReportViewDocument {
  return {
    command: "report view",
    schema: "quay-report-view/v1",
    evaluated: false,
    state,
    runId,
    reportHash: null,
    snapshotHash: null,
    generatedAt: null,
    frozenAt: null,
    timeBasis: "report.frozenAt",
    perItemTimestamps: false,
    window,
    full: null,
    visible: null,
    hidden: null,
    items: [],
    claims: [],
    tasks: [],
    generationPlan: null,
    usage: null,
    reason: reason ?? `run ${runId} has no readable report`,
  };
}

// ── freshness (display-side reading of the report vs the live store) ───────────────────────────

export interface FreshnessReading {
  state: "current" | "stale" | "unknown";
  evaluated: boolean;
  changed: number;
  added: number;
  removed: number;
  reason: string | null;
}

/**
 * Compare a report's frozen snapshot with the live store reading. `current`/`stale` are evaluated
 * verdicts; a missing snapshot or an unread live store is `unknown` — never folded into `current`.
 */
export function freshnessForReport(
  root: string,
  report: ReportDocument,
  liveTasks: readonly TaskLike[] | null,
): FreshnessReading {
  if (!liveTasks) {
    return { state: "unknown", evaluated: false, changed: 0, added: 0, removed: 0, reason: "the live store was not read, so freshness could not be evaluated" };
  }
  const snap = readFrozenSnapshot(root, report.snapshotId);
  if (snap.state !== "ok" || !snap.snapshot) {
    return { state: "unknown", evaluated: false, changed: 0, added: 0, removed: 0, reason: `frozen snapshot ${report.snapshotId} is ${snap.state}: ${snap.reason ?? ""}` };
  }
  const diff = diffSnapshotToTasks(snap.snapshot, liveTasks);
  return {
    state: diff.state,
    evaluated: true,
    changed: diff.changed.length,
    added: diff.addedTaskIds.length,
    removed: diff.removedTaskIds.length,
    reason: diff.state === "stale" ? "the live task store changed after this report's frozen snapshot" : null,
  };
}

// ── citation resolution ────────────────────────────────────────────────────────────────────────

export type CitationState = "ok" | "stale" | "invalid" | "absent" | "unreadable";

export interface CitationHashReading {
  claimed: string | null;
  reportRow: string | null;
  snapshot: string | null;
  live: string | null;
  matches: boolean | null;
}

export interface CitationResolution {
  command: "report citation";
  schema: "quay-report-citation/v1";
  evaluated: boolean;
  state: CitationState;
  runId: string;
  reportId: string | null;
  itemId: string;
  taskId: string | null;
  taskHref: string | null;
  section: { slot: string; occurrence: number } | null;
  occurrence: number | null;
  citation: CitationRef | null;
  sourceHash: CitationHashReading;
  snapshot: { state: "ok" | "absent" | "unreadable"; id: string; reason: string | null };
  live: { evaluated: boolean; reason: string | null };
  reasons: string[];
  reason: string | null;
}

function sectionHashInTask(
  task: TaskLike,
  input: { workspaceScope: string; report: ReportDocument; slot: string; occurrence: number },
): { found: boolean; sourceHash: string | null; sectionKey: string | null } {
  const keys = buildTaskSemanticKeys({
    workspaceScope: input.workspaceScope,
    task,
    servedModel: input.report.namespace.servedModel,
    canonicalizationVersion: input.report.namespace.canonicalizationVersion,
    extractionContract: input.report.namespace.extractionContract,
    promptSchema: input.report.namespace.promptSchema,
  });
  const hit = keys.sections.find(
    (s) => s.section.slot === input.slot && s.section.occurrence === input.occurrence,
  );
  if (!hit) return { found: false, sourceHash: null, sectionKey: null };
  return { found: true, sourceHash: hit.section.sourceHash, sectionKey: hit.fingerprint.key };
}

export interface ResolveCitationOptions {
  root: string;
  report: ReportDocument;
  itemId: string;
  liveTasks?: readonly TaskLike[] | null;
  snapshot?: FrozenSnapshot | null;
}

/**
 * Resolve one report item's citation. Verdicts (枚举，不布尔):
 *   · `ok`        — the citation names an existing task/section/occurrence AND its sourceHash
 *                   matches the report row, the frozen snapshot (when readable) and the live store
 *                   (when supplied);
 *   · `invalid`   — the citation contradicts the report's own rows or the frozen snapshot
 *                   (missing task/section, or a sourceHash mismatch);
 *   · `stale`     — the report's citation is internally consistent, but the LIVE store's section
 *                   changed/vanished since the freeze (`sourceHash` mismatch against live);
 *   · `absent`    — no item with that id exists in the report;
 *   · `unreadable`— reserved for an unreadable report carrier (the route maps one before calling).
 */
export function resolveCitation(options: ResolveCitationOptions): CitationResolution {
  const { root, report, itemId } = options;
  const snapshotRead = options.snapshot
    ? { state: "ok" as const, snapshot: options.snapshot, reason: null }
    : readFrozenSnapshot(root, report.snapshotId);
  const snapshotInfo = {
    state: snapshotRead.state,
    id: report.snapshotId,
    reason: snapshotRead.reason,
  };
  const emptyHash: CitationHashReading = { claimed: null, reportRow: null, snapshot: null, live: null, matches: null };
  const base: Omit<CitationResolution, "state" | "evaluated"> = {
    command: "report citation",
    schema: "quay-report-citation/v1",
    runId: report.runId,
    reportId: report.reportId,
    itemId,
    taskId: null,
    taskHref: null,
    section: null,
    occurrence: null,
    citation: null,
    sourceHash: emptyHash,
    snapshot: snapshotInfo,
    live: { evaluated: false, reason: "the live store was not supplied" },
    reasons: [],
    reason: null,
  };
  const item = report.items.find((i) => i.itemId === itemId);
  if (!item) {
    return {
      ...base,
      evaluated: false,
      state: "absent",
      reasons: [`no item ${JSON.stringify(itemId)} exists in report ${report.reportId}`],
      reason: `no item ${JSON.stringify(itemId)} exists in report ${report.reportId}`,
    };
  }
  const citation = item.citation;
  const claimed = typeof citation?.sourceHash === "string" && citation.sourceHash !== "" ? citation.sourceHash : null;
  const taskId = typeof citation?.taskId === "string" ? citation.taskId : null;
  const slot = typeof citation?.slot === "string" ? citation.slot : null;
  const occurrence = Number.isInteger(citation?.occurrence) ? citation.occurrence : null;
  const reasons: string[] = [];

  if (!citation || taskId === null || slot === null || occurrence === null || claimed === null) {
    reasons.push("the item's citation is missing taskId/slot/occurrence/sourceHash");
  }

  const taskRow = taskId !== null ? report.tasks.find((t) => t.taskId === taskId) : undefined;
  const sectionRow =
    taskRow && slot !== null && occurrence !== null
      ? taskRow.sections.find((s) => s.slot === slot && s.occurrence === occurrence)
      : undefined;
  const reportRowHash = sectionRow?.sourceHash ?? null;
  if (taskId !== null && !taskRow) reasons.push(`task ${taskId} is not in the report's task rows`);
  if (taskRow && !sectionRow && slot !== null && occurrence !== null) {
    reasons.push(`canonical section ${slot}#${occurrence} is not in report task ${taskId}`);
  }
  if (reportRowHash !== null && claimed !== null && reportRowHash !== claimed) {
    reasons.push(`citation sourceHash ${claimed} does not match the report's section row ${reportRowHash}`);
  }

  let snapshotHash: string | null = null;
  if (snapshotRead.state === "ok" && snapshotRead.snapshot && taskId !== null && slot !== null && occurrence !== null) {
    const snapTask = snapshotRead.snapshot.tasks.find((t) => t.taskId === taskId);
    if (!snapTask) {
      reasons.push(`task ${taskId} is not in the frozen snapshot ${report.snapshotId}`);
    } else {
      const found = sectionHashInTask(snapshotTaskLike(snapTask), {
        workspaceScope: snapshotRead.snapshot.workspaceScope,
        report,
        slot,
        occurrence,
      });
      if (!found.found) {
        reasons.push(`canonical section ${slot}#${occurrence} is not in the frozen snapshot for task ${taskId}`);
      } else {
        snapshotHash = found.sourceHash;
        if (claimed !== null && snapshotHash !== claimed) {
          reasons.push(`citation sourceHash ${claimed} does not match the frozen snapshot ${snapshotHash}`);
        }
      }
    }
  }

  let liveHash: string | null = null;
  let liveEvaluated = false;
  let liveReason: string | null = "the live store was not supplied";
  if (options.liveTasks) {
    liveEvaluated = true;
    liveReason = null;
    if (taskId !== null && slot !== null && occurrence !== null) {
      const liveTask = options.liveTasks.find((t) => String(t.id) === taskId);
      if (!liveTask) {
        liveReason = `task ${taskId} is absent from the live store`;
      } else {
        const found = sectionHashInTask(liveTask, {
          workspaceScope: workspaceScopeFor(root),
          report,
          slot,
          occurrence,
        });
        if (!found.found) {
          liveReason = `canonical section ${slot}#${occurrence} is absent from live task ${taskId}`;
        } else {
          liveHash = found.sourceHash;
          if (claimed !== null && liveHash !== claimed) {
            liveReason = `live section sourceHash ${liveHash} differs from citation sourceHash ${claimed}`;
          }
        }
      }
    } else {
      liveReason = "the citation has no resolvable task/section identity";
    }
  } else if (options.liveTasks === null) {
    liveReason = "the live store could not be read";
  }

  const structuralInvalid = reasons.length > 0;
  const liveMismatch = liveEvaluated && liveHash !== claimed;
  const state: CitationState = structuralInvalid ? "invalid" : liveMismatch ? "stale" : "ok";
  if (!structuralInvalid && liveMismatch && liveReason) reasons.push(liveReason);
  const reason = reasons.length > 0 ? reasons.join("; ") : null;
  return {
    ...base,
    evaluated: true,
    state,
    taskId,
    taskHref: taskId !== null ? `/task/${encodeURIComponent(taskId)}` : null,
    section: slot !== null && occurrence !== null ? { slot, occurrence } : null,
    occurrence,
    citation: citation ?? null,
    sourceHash: {
      claimed,
      reportRow: reportRowHash,
      snapshot: snapshotHash,
      live: liveHash,
      matches: state === "ok",
    },
    live: { evaluated: liveEvaluated, reason: liveReason },
    reasons,
    reason,
  };
}

export function citationHref(runId: string, itemId: string): string {
  return `/reports/${encodeURIComponent(runId)}/citation/${encodeURIComponent(itemId)}`;
}

// ── HTML rendering ─────────────────────────────────────────────────────────────────────────────

function docHead(titleToken: string, identity: ServeIdentity | null, lang: Lang): string {
  return `${htmlLangTag(lang)}<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="description" content="Quay full-history report delivery"><title>${pageTitle(titleToken, identity, lang)}</title>${modernistStyles()}${pageStyles()}</head>`;
}

function freshnessBadge(f: { state: "current" | "stale" | "unknown"; evaluated?: boolean }): string {
  return `<span class="report-freshness" data-freshness="${escapeHtml(f.state)}">${escapeHtml(f.state)}</span>`;
}

export interface ReportsListInput {
  runs: Array<{ status: RunStatusDocument; uiPhase: UiPhase }>;
  latest: LatestDocument;
  identity: ServeIdentity | null;
  lang?: Lang;
}

export function renderReportsListPage(input: ReportsListInput): string {
  const lang = input.lang ?? DEFAULT_LANG;
  const { runs, latest, identity } = input;
  const activeIds = runs.filter((r) => isActiveUiPhase(r.uiPhase)).map((r) => r.status.runId);

  let latestHtml: string;
  if (latest.state === "ok" && latest.summary) {
    const s = latest.summary;
    latestHtml = html`<section data-latest-report data-freshness="${escapeHtml(s.freshness)}">
      <h2>Latest succeeded report</h2>
      <p>Report <code>${escapeHtml(s.reportId)}</code> from run
        <a href="/reports/${encodeURIComponent(s.runId)}">${escapeHtml(s.runId)}</a>
        — freshness ${freshnessBadge({ state: s.freshness, evaluated: true })}
        (changed=${s.changed} added=${s.added} removed=${s.removed})</p>
      <p class="meta">tasks=${s.tasks} sections=${s.sections} claims=${s.claims} · usage actual=${
        s.usage.actual === null ? "unavailable" : s.usage.actual
      } estimated=${s.usage.estimated ?? "none"}</p>
    </section>`;
  } else {
    latestHtml = html`<section data-latest-report data-freshness="unknown">
      <h2>Latest succeeded report</h2>
      <p><span data-latest-state="${escapeHtml(latest.state)}">${escapeHtml(latest.state)}</span>: ${escapeHtml(latest.reason ?? "no succeeded report is available")}</p>
    </section>`;
  }

  const rows =
    runs.length === 0
      ? html`<tr><td colspan="6">No report runs yet in this workspace.</td></tr>`
      : runs
          .map(({ status, uiPhase }) => {
            const active = isActiveUiPhase(uiPhase);
            const cancelForm = active
              ? html`<form method="post" action="/reports/cancel" class="report-cancel-form"><input type="hidden" name="runId" value="${escapeHtml(status.runId)}"><button type="submit">Cancel</button></form>`
              : "";
            return html`<tr data-run-id="${escapeHtml(status.runId)}" data-ui-state="${escapeHtml(uiPhase)}" data-poll-run="${active ? escapeHtml(status.runId) : ""}">
              <td><a href="/reports/${encodeURIComponent(status.runId)}">${escapeHtml(status.runId)}</a></td>
              <td><span data-ui-phase>${escapeHtml(uiPhase)}</span></td>
              <td>${status.phases.map((p) => escapeHtml(p.phase)).join(" → ") || "—"}</td>
              <td>tasks=${status.progress.tasks} sections=${status.progress.sections} claims=${status.progress.claims} modelCalls=${status.progress.modelCalls}</td>
              <td data-ui-error>${status.error !== null ? escapeHtml(status.error) : "—"}</td>
              <td>${status.reportId !== null ? html`<code>${escapeHtml(status.reportId)}</code>` : "—"} ${cancelForm}</td>
            </tr>`;
          })
          .join("\n");

  return html`<!doctype html>
    ${docHead("Reports", identity, lang)}
    <body>${renderMobileChrome("reports", "reports", lang)}${renderSiteNav("reports", lang)}<main id="main" data-report-list>
      <h1>Reports — Quay full-history reports</h1>
      <p class="meta">Runs and reports are read from the same <code>.quay/reports</code> carriers as <code>quay report status/show/latest/validate</code>. A full report is shown by default; a display window only filters the rendered view.</p>
      ${latestHtml}
      <section>
        <h2>Generate</h2>
        <form method="post" action="/reports/run" data-report-generate>
          <button type="submit">Generate full-history report</button>
        </form>
        <p class="meta">Repeated generation while a run is queued/running attaches to that run instead of starting a second one.</p>
      </section>
      <section>
        <h2>Report runs</h2>
        ${tableWrap(html`<table>
          <tr><th>run</th><th>state</th><th>phases</th><th>progress</th><th>error</th><th>report</th></tr>
          ${rows}
        </table>`)}
      </section>
    </main>
    ${pollScript(activeIds)}
    </body></html>`;
}

export interface ReportDetailInput {
  status: RunStatusDocument;
  uiPhase: UiPhase;
  show: ShowDocument;
  view: ReportViewDocument | null;
  freshness: FreshnessReading;
  identity: ServeIdentity | null;
  window: DisplayWindow;
  lang?: Lang;
}

export function renderReportDetailPage(input: ReportDetailInput): string {
  const lang = input.lang ?? DEFAULT_LANG;
  const { status, uiPhase, show, view, freshness, identity, window } = input;
  const active = isActiveUiPhase(uiPhase);
  const base = `/reports/${encodeURIComponent(status.runId)}`;

  const phasesHtml = status.phases.length
    ? html`<ol data-run-phases>${status.phases
        .map(
          (p) =>
            html`<li data-phase="${escapeHtml(p.phase)}">${escapeHtml(p.phase)} (attempt ${p.attempt}, wallMs=${p.wallMs}, tokens actual=${
              p.tokens.actual === null ? "unavailable" : p.tokens.actual
            })</li>`,
        )
        .join("")}</ol>`
    : html`<p class="meta">No phase has been recorded yet.</p>`;

  const statusSection = html`<section data-run-status data-run-id="${escapeHtml(status.runId)}" data-ui-state="${escapeHtml(uiPhase)}" data-report-state="${escapeHtml(status.phase)}" data-poll-run="${active ? escapeHtml(status.runId) : ""}">
    <h2>Run status</h2>
    <p>phase <span data-ui-phase>${escapeHtml(uiPhase)}</span> · shared phase <code>${escapeHtml(status.phase)}</code> · execution ${escapeHtml(status.execution)}</p>
    <p class="meta">created ${escapeHtml(status.createdAt)} · updated ${escapeHtml(status.updatedAt)} · durationMs=${status.durationMs ?? "—"} · snapshot ${escapeHtml(status.snapshotId)}</p>
    <p class="meta">progress: tasks=${status.progress.tasks} sections=${status.progress.sections} units=${status.progress.units} mapBatches=${status.progress.mapBatches} reduceLevels=${status.progress.reduceLevels} claims=${status.progress.claims} modelCalls=${status.progress.modelCalls}</p>
    <p class="meta">tokens: actual=${status.usage.actual === null ? "unavailable" : status.usage.actual} estimated=${status.usage.estimated ?? "none"} unavailable=${status.usage.unavailable}</p>
    <p data-ui-error>${status.error !== null ? html`<strong>error:</strong> ${escapeHtml(status.error)}` : "error: none"}</p>
    <p class="meta">carriers: run=${status.carriers.run} report=${status.carriers.report} cancel=${status.carriers.cancel} latest=${status.carriers.latest}${status.cancelRequestedAt ? ` · cancel requested at ${escapeHtml(status.cancelRequestedAt)}` : ""}</p>
    ${phasesHtml}
    ${active ? html`<form method="post" action="/reports/cancel"><input type="hidden" name="runId" value="${escapeHtml(status.runId)}"><button type="submit">Cancel run</button></form>` : ""}
  </section>`;

  const freshnessSection = html`<section data-report-freshness data-freshness="${escapeHtml(freshness.state)}">
    <h2>Freshness</h2>
    <p>${freshnessBadge(freshness)}${freshness.evaluated
      ? html` — changed=${freshness.changed} added=${freshness.added} removed=${freshness.removed}`
      : html` — not evaluated${freshness.reason ? `: ${escapeHtml(freshness.reason)}` : ""}`}</p>
    ${freshness.reason ? html`<p class="meta">${escapeHtml(freshness.reason)}</p>` : ""}
  </section>`;

  let reportSection: string;
  if (show.state !== "ok" || !show.report || !view) {
    reportSection = html`<section data-report-view data-report-present="false">
      <h2>Report</h2>
      <p><strong>no report is available</strong> — state <code>${escapeHtml(show.state)}</code>${
        show.runPhase ? ` (run phase ${escapeHtml(show.runPhase)})` : ""
      }: ${escapeHtml(show.reason ?? view?.reason ?? "no report was written")}</p>
    </section>`;
  } else {
    const report = show.report;
    const counts = view.visible;
    const viewMeta = view.evaluated
      ? html`<p data-view-counts data-full-items="${view.full?.items ?? 0}" data-visible-items="${view.visible?.items ?? 0}" data-hidden-items="${view.hidden?.items ?? 0}" data-full-tasks="${view.full?.tasks ?? 0}" data-visible-tasks="${view.visible?.tasks ?? 0}">
          display window: <span data-window-state="${escapeHtml(window.evaluated ? window.kind : "not-evaluated")}">${escapeHtml(window.label)}</span>
          · showing ${counts?.items ?? 0} of ${view.full?.items ?? 0} items,
          ${counts?.tasks ?? 0} of ${view.full?.tasks ?? 0} tasks,
          ${counts?.claims ?? 0} of ${view.full?.claims ?? 0} claims
        </p>`
      : html`<p data-window-error><strong>display window not evaluated</strong>: ${escapeHtml(view.reason ?? window.reason ?? "invalid window")}</p>`;

    const itemsHtml =
      view.items.length === 0
        ? html`<p data-report-items-empty>${view.evaluated ? "No report items fall inside this display window." : "The display window could not be evaluated."}</p>`
        : view.items
            .map((item) => {
              const c = item.citation;
              return html`<article class="report-item" data-item-id="${escapeHtml(item.itemId)}" data-item-kind="${escapeHtml(item.kind)}">
                <p class="report-item-text">${escapeHtml(item.text)}</p>
                <p class="meta">${escapeHtml(item.kind)} · state ${escapeHtml(item.state)} · source ${escapeHtml(item.source)} · citation:
                  task <a href="/task/${encodeURIComponent(c.taskId)}">${escapeHtml(c.taskId)}</a>
                  section <code>${escapeHtml(c.slot)}#${c.occurrence}</code>
                  sourceHash <code>${escapeHtml(c.sourceHash.slice(0, 12))}…</code>
                  · <a data-citation-link href="${citationHref(status.runId, item.itemId)}">open citation</a>
                </p>
              </article>`;
            })
            .join("\n");

    const taskRows = view.tasks
      .map((t) => {
        const sections = t.sections
          .map(
            (s) =>
              html`<li data-section="${escapeHtml(s.slot)}#${s.occurrence}">section <code>${escapeHtml(s.slot)}#${s.occurrence}</code> · state ${escapeHtml(s.state)} · sourceHash <code>${escapeHtml(s.sourceHash.slice(0, 12))}…</code></li>`,
          )
          .join("");
        return html`<tr data-task-row="${escapeHtml(t.taskId)}">
          <td><a href="/task/${encodeURIComponent(t.taskId)}">${escapeHtml(t.taskId)}</a></td>
          <td>${escapeHtml(t.title)}</td>
          <td>${escapeHtml(t.shape)} (${escapeHtml(t.shapeState)})</td>
          <td>${t.sectionCount}<ul>${sections}</ul></td>
        </tr>`;
      })
      .join("\n");

    reportSection = html`<section data-report-view data-report-present="true" data-report-hash="${escapeHtml(report.reportId)}" data-snapshot-hash="${escapeHtml(report.snapshotId)}">
      <h2>Report</h2>
      <p>reportId <code data-report-id>${escapeHtml(report.reportId)}</code> · snapshotId <code data-snapshot-id>${escapeHtml(report.snapshotId)}</code></p>
      <p class="meta">generatedAt ${escapeHtml(report.generatedAt)} · frozenAt ${escapeHtml(report.frozenAt)} · provider ${escapeHtml(report.provider ?? "—")}</p>
      <p class="meta">coverage: tasks=${report.coverage.tasks} sections=${report.coverage.sections} hit=${report.coverage.hit} miss=${report.coverage.miss} deferred=${report.coverage.deferred} tombstoned=${report.coverage.tombstoned} dangling=${report.coverage.dangling}</p>
      <p class="meta">usage: actual=${report.usage.actual === null ? "unavailable" : report.usage.actual} estimated=${report.usage.estimated ?? "none"} unavailable=${report.usage.unavailable}</p>
      <form method="get" action="${base}" data-window-form>
        <label>from <input type="text" name="from" value="${escapeHtml(window.from ?? "")}" placeholder="ISO instant"></label>
        <label>to <input type="text" name="to" value="${escapeHtml(window.to ?? "")}" placeholder="ISO instant"></label>
        <button type="submit">Apply display window</button>
        <a href="${base}?window=all" data-window-clear>Clear window (full report)</a>
        <a href="${base}?window=1h">last 1h</a>
        <a href="${base}?window=24h">last 24h</a>
      </form>
      <p class="meta">The window is presentation-only: it filters the already-generated full report view and does not change the report hash, snapshot hash, extraction cache or generation plan.</p>
      ${viewMeta}
      <h3>Report body</h3>
      ${itemsHtml}
      <h3>Tasks and canonical sections</h3>
      ${tableWrap(html`<table>
        <tr><th>task</th><th>title</th><th>shape</th><th>sections</th></tr>
        ${taskRows || html`<tr><td colspan="4">No tasks fall inside this display window.</td></tr>`}
      </table>`)}
    </section>`;
  }

  return html`<!doctype html>
    ${docHead("Reports", identity, lang)}
    <body>${renderMobileChrome("reports", "reports", lang)}${renderSiteNav("reports", lang)}<main id="main" data-report-detail>
      <p class="meta"><a href="/reports">← Reports</a></p>
      <h1>Report run ${escapeHtml(status.runId)}</h1>
      ${statusSection}
      ${freshnessSection}
      ${reportSection}
    </main>
    ${pollScript(active ? [status.runId] : [])}
    </body></html>`;
}

export interface CitationPageInput {
  runId: string;
  resolution: CitationResolution;
  identity: ServeIdentity | null;
  lang?: Lang;
}

export function renderCitationPage(input: CitationPageInput): string {
  const lang = input.lang ?? DEFAULT_LANG;
  const r = input.resolution;
  const state = r.state;
  const stateText =
    state === "ok"
      ? "citation ok — task, canonical section, occurrence and sourceHash all resolve"
      : state === "stale"
        ? "citation stale — the live section no longer matches the cited sourceHash"
        : state === "invalid"
          ? "citation invalid — the citation does not resolve against the report/snapshot"
          : state === "absent"
            ? "citation absent — no such report item"
            : "citation unreadable";
  const taskLink =
    r.taskHref !== null && r.taskId !== null
      ? html`<a href="${r.taskHref}" data-citation-task-link>${escapeHtml(r.taskId)}</a>`
      : html`<span data-citation-task-link>—</span>`;
  const reasons =
    r.reasons.length > 0
      ? html`<ul data-citation-reasons>${r.reasons.map((x) => html`<li>${escapeHtml(x)}</li>`).join("")}</ul>`
      : html`<p class="meta">no mismatch was found</p>`;

  return html`<!doctype html>
    ${docHead("Reports", input.identity, lang)}
    <body>${renderMobileChrome("reports", "reports", lang)}${renderSiteNav("reports", lang)}<main id="main" data-citation-page data-citation-state="${escapeHtml(state)}" data-item-id="${escapeHtml(r.itemId)}">
      <p class="meta"><a href="/reports/${encodeURIComponent(input.runId)}">← Report</a></p>
      <h1>Citation target</h1>
      <p data-citation-verdict="${escapeHtml(state)}"><strong>${escapeHtml(stateText)}</strong></p>
      <p class="meta">report <code>${escapeHtml(r.reportId ?? "—")}</code> · item <code>${escapeHtml(r.itemId)}</code></p>
      <table>
        <tr><th>task</th><td>${taskLink}</td></tr>
        <tr><th>canonical section</th><td><code data-citation-slot>${escapeHtml(r.section?.slot ?? "—")}</code></td></tr>
        <tr><th>occurrence</th><td><code data-citation-occurrence>${r.occurrence ?? "—"}</code></td></tr>
        <tr><th>sourceHash (claimed)</th><td><code data-citation-source-hash>${escapeHtml(r.sourceHash.claimed ?? "—")}</code></td></tr>
        <tr><th>sourceHash (report row)</th><td><code>${escapeHtml(r.sourceHash.reportRow ?? "—")}</code></td></tr>
        <tr><th>sourceHash (frozen snapshot)</th><td><code>${escapeHtml(r.sourceHash.snapshot ?? "—")}</code></td></tr>
        <tr><th>sourceHash (live store)</th><td><code>${escapeHtml(r.sourceHash.live ?? "—")}</code></td></tr>
        <tr><th>snapshot carrier</th><td>${escapeHtml(r.snapshot.state)} (${escapeHtml(r.snapshot.id)})${r.snapshot.reason ? ` — ${escapeHtml(r.snapshot.reason)}` : ""}</td></tr>
        <tr><th>live reading</th><td>${r.live.evaluated ? "evaluated" : "not evaluated"}${r.live.reason ? ` — ${escapeHtml(r.live.reason)}` : ""}</td></tr>
      </table>
      ${reasons}
    </main></body></html>`;
}

function pollScript(activeRunIds: string[]): string {
  if (activeRunIds.length === 0) return "";
  const ids = JSON.stringify(activeRunIds).replace(/</g, "\\u003c");
  return `<script>
(function(){
  var ACTIVE_IDS = ${ids};
  var ACTIVE_STATES = ["queued","running","cancel_requested"];
  function uiState(s) {
    if (s.phase === "queued" || s.phase === "running") {
      return (s.cancelRequestedAt !== null || (s.carriers && s.carriers.cancel === "ok")) ? "cancel_requested" : s.phase;
    }
    return s.phase;
  }
  async function tick() {
    var still = false;
    var nodes = document.querySelectorAll("[data-poll-run]");
    for (var i = 0; i < nodes.length; i++) {
      var el = nodes[i];
      var id = el.getAttribute("data-poll-run");
      if (!id || ACTIVE_IDS.indexOf(id) === -1) continue;
      try {
        var res = await fetch("/reports/api/status?runId=" + encodeURIComponent(id), { headers: { "Accept": "application/json" } });
        if (!res.ok) { still = true; continue; }
        var s = await res.json();
        var ui = uiState(s);
        el.setAttribute("data-ui-state", ui);
        var p = el.querySelector("[data-ui-phase]");
        if (p) p.textContent = ui;
        var e = el.querySelector("[data-ui-error]");
        if (e) e.textContent = s.error || "—";
        if (ACTIVE_STATES.indexOf(ui) !== -1) still = true;
      } catch (err) { still = true; }
    }
    if (still) setTimeout(tick, 1000);
    else window.location.reload();
  }
  setTimeout(tick, 250);
})();
</script>`;
}

// ── PROVISIONAL PREVIEW (task gap-quay-partial-report-during-warmup) ─────────────────────────
//
// The preview page renders a DIFFERENT document from the report page, and the two are kept apart on
// purpose: a reader must be able to tell 「this is provisional coverage」 from 「this is the formal
// latest report」 without reading prose. The separation is carried by markup attributes a test can
// assert (`data-preview-provisional`, `data-preview-state`, `data-formal-latest`,
// `data-preview-moves-latest="false"`), not by styling alone.
//
// ⛔ The display window is applied HERE, in memory. Applying it can neither rewrite the revision nor
// move `latest` — `buildPreviewView` is pure and the route never writes on a GET.

export interface PreviewCounts {
  tasks: number;
  sections: number;
  items: number;
  claims: number;
}

export interface PreviewViewDocument {
  command: "report preview view";
  schema: "quay-report-preview-view/v1";
  evaluated: boolean;
  /** Copied verbatim from the immutable revision — a window cannot change the product identity. */
  revisionId: string;
  warmupRunId: string;
  warmupSnapshotId: string;
  provisional: true;
  complete: boolean;
  state: string;
  frozenAt: string;
  timeBasis: "preview.frozenAt";
  window: DisplayWindow;
  full: PreviewCounts | null;
  visible: PreviewCounts | null;
  hidden: PreviewCounts | null;
  items: ReportItem[];
  coverage: ReportPreviewDocument["coverage"];
  omissions: ReportPreviewDocument["omissions"];
  reason: string | null;
}

function previewCountsOf(preview: ReportPreviewDocument): PreviewCounts {
  const tasks = new Set<string>([
    ...preview.included.map((i) => i.taskId),
    ...preview.omissions.map((o) => o.taskId),
  ]).size;
  return {
    tasks,
    sections: preview.coverage.eligible,
    items: preview.items.length,
    claims: preview.items.filter((i) => i.kind !== "section").length,
  };
}

/** PURE windowing of a preview revision (same time basis as the report view: the freeze instant). */
export function buildPreviewView(preview: ReportPreviewDocument, window: DisplayWindow): PreviewViewDocument {
  const full = previewCountsOf(preview);
  const base: PreviewViewDocument = {
    command: "report preview view",
    schema: "quay-report-preview-view/v1",
    evaluated: false,
    revisionId: preview.revisionId,
    warmupRunId: preview.warmupRunId,
    warmupSnapshotId: preview.warmupSnapshotId,
    provisional: true,
    complete: preview.complete,
    state: preview.state,
    frozenAt: preview.frozenAt,
    timeBasis: "preview.frozenAt",
    window,
    full,
    visible: null,
    hidden: null,
    items: [],
    coverage: preview.coverage,
    omissions: preview.omissions,
    reason: null,
  };
  if (!window.evaluated) return { ...base, reason: window.reason ?? "the display window could not be evaluated" };
  const frozenMs = Date.parse(preview.frozenAt);
  if (!Number.isFinite(frozenMs)) return { ...base, reason: `the preview's frozenAt ${JSON.stringify(preview.frozenAt)} is not a parseable instant` };
  const included = instantInWindow(frozenMs, window);
  if (included === null) return { ...base, reason: "the display window could not be evaluated against preview.frozenAt" };
  if (!included) {
    return { ...base, evaluated: true, visible: { tasks: 0, sections: 0, items: 0, claims: 0 }, hidden: full };
  }
  return {
    ...base,
    evaluated: true,
    visible: full,
    hidden: { tasks: 0, sections: 0, items: 0, claims: 0 },
    items: preview.items.slice(),
  };
}

export interface PreviewRevisionRow {
  revisionId: string;
  warmupRunId: string;
  state: string;
  covered: number;
  eligible: number;
  generatedAt: string;
  predecessorRevisionId: string | null;
}

export interface PreviewPageInput {
  preview: ReportPreviewDocument | null;
  /** Why there is no preview (`absent` / `unreadable` + reason) — never an empty page. */
  state: "ok" | "absent" | "unreadable";
  reason: string | null;
  staleness: PreviewStalenessReading | null;
  view: PreviewViewDocument | null;
  latest: { state: string; runId: string | null };
  /** The previewable runs (workspace/run selection) and the stored revisions of this run. */
  runs: Array<{ warmupRunId: string; state: string; eligible: number; covered: number; revisions: number }>;
  revisions: PreviewRevisionRow[];
  identity: ServeIdentity | null;
  window: DisplayWindow;
  lang?: Lang;
}

function causeCounts(preview: ReportPreviewDocument): Array<[string, number]> {
  return [
    ["pending", preview.coverage.pending],
    ["deferred", preview.coverage.deferred],
    ["failed", preview.coverage.failed],
    ["tombstoned", preview.coverage.tombstoned],
    ["dangling", preview.coverage.dangling],
  ];
}

export function renderReportPreviewPage(input: PreviewPageInput): string {
  const lang = input.lang ?? DEFAULT_LANG;
  const { preview, staleness, view, latest, runs, revisions, identity, window } = input;

  const runOptions = runs
    .map((r) => {
      const selected = preview?.warmupRunId === r.warmupRunId;
      return html`<li data-preview-run-option="${escapeHtml(r.warmupRunId)}" data-selected="${selected ? "true" : "false"}">
        <a href="/reports/preview?warmupRun=${encodeURIComponent(r.warmupRunId)}">${escapeHtml(r.warmupRunId)}</a>
        — warmup ${escapeHtml(r.state)} · extracted ${r.covered}/${r.eligible} · revisions ${r.revisions}${selected ? " · shown above" : ""}
      </li>`;
    })
    .join("");
  const revisionOptions = revisions
    .map(
      (r) =>
        html`<li data-preview-revision-option="${escapeHtml(r.revisionId)}"><a href="/reports/preview?revision=${encodeURIComponent(r.revisionId)}"><code>${escapeHtml(r.revisionId)}</code></a>
          — ${r.covered}/${r.eligible} · ${escapeHtml(r.state)} · predecessor ${r.predecessorRevisionId ? html`<code>${escapeHtml(r.predecessorRevisionId)}</code>` : "none"}</li>`,
    )
    .join("");

  const latestSection = html`<section data-formal-latest data-formal-latest-state="${escapeHtml(latest.state)}" data-formal-latest-run="${escapeHtml(latest.runId ?? "")}">
    <h2>Formal latest report</h2>
    <p>${latest.state === "ok" && latest.runId
      ? html`latest is <a href="/reports/${encodeURIComponent(latest.runId)}">${escapeHtml(latest.runId)}</a> — published by a complete formal report run.`
      : html`<span data-latest-state="${escapeHtml(latest.state)}">${escapeHtml(latest.state)}</span>: no formal report has been published in this workspace yet.`}</p>
    <p class="meta" data-preview-moves-latest="false">A provisional preview never moves this pointer: publishing latest is the formal report run's write phase, after model synthesis and citation validation.</p>
  </section>`;

  let body: string;
  if (!preview || !view) {
    body = html`<section data-preview-note data-preview-state="${escapeHtml(input.state)}">
      <h2>No provisional preview</h2>
      <p><strong>${escapeHtml(input.state)}</strong>: ${escapeHtml(input.reason ?? "no warmup run has a frozen snapshot to preview")}</p>
      <p class="meta">Start a warmup (<code>quay semantic warmup start</code>) and reload; a preview covers whatever the drain has extracted so far.</p>
    </section>`;
  } else {
    const p = preview;
    const causes = causeCounts(p);
    const omissionsHtml =
      p.omissions.length === 0
        ? html`<p data-omissions-empty>No eligible section is missing an extraction.</p>`
        : tableWrap(html`<table data-preview-omissions>
            <tr><th>identity</th><th>task</th><th>section</th><th>cause</th><th>detail</th></tr>
            ${p.omissions
              .map(
                (o) =>
                  html`<tr data-omission-identity="${escapeHtml(o.identity)}" data-omission-cause="${escapeHtml(o.cause)}">
                    <td><code>${escapeHtml(o.identity)}</code></td>
                    <td><a href="/task/${encodeURIComponent(o.taskId)}">${escapeHtml(o.taskId)}</a></td>
                    <td><code>${escapeHtml(o.slot)}#${o.occurrence}</code></td>
                    <td><span data-omission-cause-label>${escapeHtml(o.cause)}</span></td>
                    <td>${escapeHtml(o.detail ?? "—")}</td>
                  </tr>`,
              )
              .join("")}
          </table>`);

    const itemsHtml =
      view.items.length === 0
        ? html`<p data-preview-items-empty>${view.evaluated ? "No preview item falls inside this display window." : "The display window could not be evaluated."}</p>`
        : view.items
            .map((item) => {
              const c = item.citation;
              return html`<article class="report-item" data-preview-item-id="${escapeHtml(item.itemId)}" data-item-kind="${escapeHtml(item.kind)}">
                <p class="report-item-text">${escapeHtml(item.text)}</p>
                <p class="meta">${escapeHtml(item.kind)} · citation:
                  task <a href="/task/${encodeURIComponent(c.taskId)}" data-preview-citation-task>${escapeHtml(c.taskId)}</a>
                  section <code data-preview-citation-section>${escapeHtml(c.slot)}#${c.occurrence}</code>
                  sourceHash <code data-preview-citation-source-hash>${escapeHtml(c.sourceHash.slice(0, 12))}…</code>
                  object <code data-preview-citation-object>${escapeHtml(c.objectId ?? "—")}</code>
                </p>
              </article>`;
            })
            .join("\n");

    body = html`<section data-preview-view data-preview-provisional="true" data-preview-state="${escapeHtml(p.state)}"
        data-preview-complete="${p.complete ? "true" : "false"}" data-preview-revision="${escapeHtml(p.revisionId)}" data-preview-snapshot="${escapeHtml(p.warmupSnapshotId)}">
      <h2>Provisional preview</h2>
      <p data-preview-badge><strong>PROVISIONAL</strong> — coverage of a frozen warmup snapshot. This is NOT the formal report and it never publishes latest.</p>
      <p class="meta">revision <code data-preview-revision-id>${escapeHtml(p.revisionId)}</code> · predecessor ${p.predecessorRevisionId ? html`<code>${escapeHtml(p.predecessorRevisionId)}</code>` : "none"} · warmup run <code>${escapeHtml(p.warmupRunId)}</code> (${escapeHtml(p.warmupState)}) · snapshot <code>${escapeHtml(p.warmupSnapshotId)}</code></p>
      <p class="meta" data-preview-coverage data-covered="${p.coverage.covered}" data-eligible="${p.coverage.eligible}" data-ratio="${p.coverage.ratio}">
        coverage ${p.coverage.covered}/${p.coverage.eligible} = ${(p.coverage.ratio * 100).toFixed(1)}% · complete=${p.complete} · state=${escapeHtml(p.state)}
      </p>
      <p class="meta" data-preview-omission-counts>${causes.map(([k, v]) => html`<span data-omission-count="${escapeHtml(k)}">${escapeHtml(k)}=${v}</span> `)}</p>
      <p class="meta" data-preview-citations>citations ${p.citations.valid}/${p.citations.checked} valid · items ${p.items.length} · synthesis ${escapeHtml(p.synthesis.source)} (model calls ${p.synthesis.modelCalls})</p>
      <p class="meta" data-staleness-state="${escapeHtml(staleness?.state ?? "unknown")}">freshness against the live store: ${escapeHtml(staleness?.state ?? "unknown")}${staleness?.reason ? ` — ${escapeHtml(staleness.reason)}` : ""}</p>
      <p class="meta">formal publication — coverageComplete=${p.formalPublication.coverageComplete} · requires model synthesis=${String(p.formalPublication.requiresModelSynthesis)} · requires citation validation=${String(p.formalPublication.requiresCitationValidation)}</p>
      <ul data-preview-required-before-latest>${p.formalPublication.requiredBeforeLatest.map((r) => html`<li>${escapeHtml(r)}</li>`).join("")}</ul>
      <form method="get" action="/reports/preview" data-preview-window-form>
        <input type="hidden" name="warmupRun" value="${escapeHtml(p.warmupRunId)}">
        <label>from <input type="text" name="from" value="${escapeHtml(window.from ?? "")}" placeholder="ISO instant"></label>
        <label>to <input type="text" name="to" value="${escapeHtml(window.to ?? "")}" placeholder="ISO instant"></label>
        <button type="submit">Apply display window</button>
        <a href="/reports/preview?warmupRun=${encodeURIComponent(p.warmupRunId)}&window=all" data-preview-window-clear>Clear window</a>
      </form>
      <p data-preview-view-counts data-full-items="${view.full?.items ?? 0}" data-visible-items="${view.visible?.items ?? 0}" data-hidden-items="${view.hidden?.items ?? 0}">
        window ${escapeHtml(window.evaluated ? window.label : "not evaluated")} · showing ${view.visible?.items ?? 0} of ${view.full?.items ?? 0} items
      </p>
      ${view.evaluated ? "" : html`<p data-preview-window-error><strong>display window not evaluated</strong>: ${escapeHtml(view.reason ?? window.reason ?? "invalid window")}</p>`}
      <h3>Covered items</h3>
      ${itemsHtml}
      <h3>Omitted sections (and why)</h3>
      ${omissionsHtml}
    </section>`;
  }

  return html`<!doctype html>
    ${docHead("Reports", identity, lang)}
    <body>${renderMobileChrome("reports", "reports", lang)}${renderSiteNav("reports", lang)}<main id="main" data-report-preview>
      <p class="meta"><a href="/reports">← Reports</a></p>
      <h1>Provisional preview</h1>
      ${body}
      ${latestSection}
      <section>
        <h2>Warmup runs (preview selection)</h2>
        ${runs.length === 0 ? html`<p>No semantic warmup run exists in this workspace.</p>` : html`<ul data-preview-run-list>${runOptions}</ul>`}
      </section>
      <section>
        <h2>Stored preview revisions</h2>
        ${revisions.length === 0 ? html`<p>No preview revision has been persisted yet.</p>` : html`<ul data-preview-revision-list>${revisionOptions}</ul>`}
      </section>
    </main></body></html>`;
}

/** Re-exported so a caller can type a freshness reading without importing report-service. */
export type { LatestDocument, ShowDocument, ValidateDocument };

// ── PEC-008: the semantic-graph projection READER ───────────────────────────────────────────
// This is Quay's OWN read position for the projection API (`graph-projection.ts`, PEC-008). It adds
// NO report generator and NO second time window: the documents it renders are the projection
// responses verbatim, and it only decides how to SAY them.
//
// The one job the display layer must never get wrong: an unevaluated reading is never rendered as
// an empty one. `relationCount: 0` with `relations.state: "evaluated"` is 「judged zero」 and says
// so; `relations.state: "unknown"` renders as 「not evaluated」 + the reason, never as 「no
// relations」 (PEC-002/PEC-006's rule, carried to the screen).

export interface GraphProjectionDisplayRow {
  id: string;
  kind: string;
  summary: string;
  when: string;
  precision: string;
}

export interface GraphProjectionDisplay {
  view: GraphProjection.ProjectionView;
  state: GraphProjection.ProjectionState;
  code: string | null;
  reason: string | null;
  title: string;
  relationLine: string;
  coverageLine: string;
  unknownLine: string;
  pageLine: string;
  notices: string[];
  rows: GraphProjectionDisplayRow[];
}

function presentationRowOf(row: GraphProjection.ProjectionRow): GraphProjectionDisplayRow {
  const when = row.eventAt === null ? "undated" : row.eventAt;
  if (row.view === "timeline") {
    return {
      id: row.id,
      kind: `${row.perspective}:${row.kind}`,
      summary: row.perspective === "relation" ? `${row.from} → ${row.to}` : row.label ?? "—",
      when,
      precision: row.datePrecision,
    };
  }
  if (row.view === "themes") {
    return {
      id: row.id,
      kind: `theme (${row.identityState})`,
      summary: `${row.title ?? row.key ?? "—"} · identity=${row.identityId ?? "none"} · nodes=${row.nodeIds.length} relations=${row.relationIds.length} lineage=${row.lineage.length}`,
      when,
      precision: row.datePrecision,
    };
  }
  if (row.view === "relations") {
    return {
      id: row.id,
      kind: row.kind,
      summary: `${row.from} → ${row.to} · ${row.evidenceType} · evidenceRefs=${row.evidenceRefs.length}${row.evidenceOk ? "" : " (NOT re-readable)"}`,
      when,
      precision: row.datePrecision,
    };
  }
  return {
    id: row.id,
    kind: `residual (${row.closure})`,
    summary: `${row.description} · decision=${row.decision.kind}${row.decision.assessmentState ? ` (${row.decision.assessmentState})` : ""} · subject=${row.subjectId ?? "none"}`,
    when,
    precision: row.datePrecision,
  };
}

/** Turn one projection response into what the page renders — including the sentences that keep an
 *  unevaluated reading from reading as an empty one. */
export function graphProjectionDisplayOf(result: GraphProjection.ProjectionResult): GraphProjectionDisplay {
  const notices: string[] = [];
  const relationLine =
    result.relations.state === "evaluated"
      ? `${result.relationCount} relation(s) — judged over the store (0 means the ingested sources asserted none)`
      : `relations NOT evaluated (${result.relations.state})${result.relations.reason ? `: ${result.relations.reason}` : ""} — this is not "no relations"`;
  if (result.relations.state !== "evaluated") notices.push("relation reading is not evaluated; the page must not present it as zero");
  const coverageLine = `coverage=${result.coverage.state}${result.coverage.note ? ` (${result.coverage.note})` : ""} · included=${result.coverage.includedSources.length} excluded=${result.coverage.excludedSources.length}`;
  const unknownLine = `unknown=${result.unknown.count} (${result.unknown.state})${result.unknown.truncated ? " — truncated, the list is incomplete" : ""}`;
  const pageLine = `rows ${result.page.returned}/${result.page.total} · limit=${result.page.limit}${result.page.hasMore ? " · more pages available" : ""}`;
  if (result.state !== "ok") notices.push(`projection state=${result.state}${result.code ? ` (${result.code})` : ""}: ${result.reason ?? "no reason recorded"}`);
  if (result.datePrecision.undatedRowCount > 0) notices.push(`${result.datePrecision.undatedRowCount} row(s) carry NO event instant (datePrecision=unknown) and are ordered last, never placed on an invented date`);
  if (result.timeBasis.reportDisplayWindow !== false) notices.push("the projection reports that it reuses the report display window — it must not");
  return {
    view: result.view,
    state: result.state,
    code: result.code,
    reason: result.reason,
    title: `Semantic graph — ${result.view}`,
    relationLine,
    coverageLine,
    unknownLine,
    pageLine,
    notices,
    rows: result.rows.map(presentationRowOf),
  };
}

/** The query an HTTP request asks the projection API for. Only the projection's own field names are
 *  mapped; a parameter the API does not know is simply not part of the query (the API's own
 *  unknown-field refusal applies to the query OBJECT, which this adapter builds, not to a URL). */
export function projectionQueryOf(params: URLSearchParams): GraphProjection.ProjectionQuery {
  const value = (name: string): string | null => {
    const raw = params.get(name);
    return raw === null || raw === "" ? null : raw;
  };
  const limitRaw = params.get("limit");
  const view = value("view") ?? "timeline";
  return {
    view: view as GraphProjection.ProjectionView,
    workspaceScope: value("workspace-scope") ?? value("scope"),
    from: value("from"),
    to: value("to"),
    clock: (value("clock") ?? "event") as GraphProjection.ProjectionQuery["clock"],
    themeId: value("theme"),
    relationKind: value("relation-kind") as GraphProjection.ProjectionQuery["relationKind"],
    nodeKind: value("node-kind") as GraphProjection.ProjectionQuery["nodeKind"],
    includeUnknown: params.get("include-unknown") === "1" || params.get("include-unknown") === "true",
    limit: limitRaw === null ? undefined : Number(limitRaw),
    cursor: value("cursor"),
  };
}

/** The ONE read call the routes make: the projection API itself, over the served workspace. No
 *  cache, no copy, no report generation. */
export function readGraphProjection(root: string, query: GraphProjection.ProjectionQuery): GraphProjection.ProjectionResult {
  return GraphProjection.projectView({ root, query });
}

export interface GraphProjectionPageInput {
  result: GraphProjection.ProjectionResult;
  identity: ServeIdentity | null;
  lang?: Lang;
}

/** The read-only page for one projection view. Paging links carry the opaque cursor the API minted;
 *  a stale cursor is rendered as the API's refusal, never as an empty page. */
export function renderGraphProjectionPage(input: GraphProjectionPageInput): string {
  const lang = input.lang ?? DEFAULT_LANG;
  const display = graphProjectionDisplayOf(input.result);
  const query = input.result.query;
  const nextLink =
    input.result.page.nextCursor && query
      ? html`<p><a data-projection-next href="/reports/graph-projection?view=${encodeURIComponent(query.view)}&limit=${query.limit}&cursor=${encodeURIComponent(input.result.page.nextCursor)}">Next page →</a></p>`
      : "";
  const rowsHtml =
    display.rows.length === 0
      ? html`<tr><td colspan="5">${escapeHtml(display.state === "ok" ? "No rows in this view." : `No rows: the projection is ${display.state}.`)}</td></tr>`
      : display.rows
          .map(
            (row) => html`<tr data-projection-row-id="${escapeHtml(row.id)}">
              <td><code>${escapeHtml(row.id)}</code></td>
              <td>${escapeHtml(row.kind)}</td>
              <td>${escapeHtml(row.summary)}</td>
              <td>${escapeHtml(row.when)}</td>
              <td>${escapeHtml(row.precision)}</td>
            </tr>`,
          )
          .join("\n");
  const notices = display.notices.length === 0 ? "" : html`<ul data-projection-notices>${display.notices.map((note) => html`<li>${escapeHtml(note)}</li>`).join("")}</ul>`;
  return html`<!doctype html>
    ${docHead("Graph projection", input.identity, lang)}
    <body>${renderMobileChrome("reports", "reports", lang)}${renderSiteNav("reports", lang)}<main id="main" data-graph-projection data-projection-view="${escapeHtml(display.view)}" data-projection-state="${escapeHtml(display.state)}" data-relation-count="${input.result.relationCount}" data-relation-state="${escapeHtml(input.result.relations.state)}" data-coverage-state="${escapeHtml(input.result.coverage.state)}" data-unknown-count="${input.result.unknown.count}" data-page-total="${input.result.page.total}">
      <p class="meta"><a href="/reports">← Reports</a> · read-only projection (<code>${escapeHtml(input.result.schema)}</code>)</p>
      <h1>${escapeHtml(display.title)}</h1>
      <p data-projection-relation-reading>${escapeHtml(display.relationLine)}</p>
      <p data-projection-coverage>${escapeHtml(display.coverageLine)}</p>
      <p data-projection-unknown>${escapeHtml(display.unknownLine)}</p>
      <p data-projection-page>${escapeHtml(display.pageLine)}</p>
      ${notices}
      <section>
        <h2>Rows</h2>
        ${tableWrap(html`<table>
          <tr><th>id</th><th>kind</th><th>summary</th><th>event time</th><th>date precision</th></tr>
          ${rowsHtml}
        </table>`)}
      </section>
      ${nextLink}
      <p class="meta">Time basis: ${escapeHtml(input.result.timeBasis.basis)} · report display window reused: ${input.result.timeBasis.reportDisplayWindow ? "yes" : "no"}</p>
    </main></body></html>`;
}

