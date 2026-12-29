// report/report-run-store.ts — the REPORT DOCUMENT + published-status + PROVISIONAL PREVIEW
// carriers of the full-history report service (task gap-quay-full-history-report-generation,
// GOAL-920 S3).
//
// ── WHAT LIVES WHERE ─────────────────────────────────────────────────────────────────────────
// The RUN-MANIFEST / MODEL-SHARD-CACHE / LATEST-POINTER / CANCEL-FACT carriers were extracted into
// `report/run-store/` siblings (task gap-routine-architecture-analysis-god-package-report-run-store-
// 1559-lines-87-expor): `layout.ts` owns the layout (ONE definition, imported by every reader),
// `run-manifest.ts` / `run-recovery.ts` / `model-shards.ts` / `latest-pointer.ts` / `cancel-fact.ts`
// own the run carriers, and `types.ts` carries their shared vocabulary. This module keeps the
// IMMUTABLE report document (`report.json`, content-addressed), the CLI/MCP status projection, the
// latest-ELIGIBILITY gate (a judgement about the report DOCUMENT, AC-1004), and the preview carrier.
//
// ── THE INDEPENDENT STATES (硬规则 3b) ───────────────────────────────────────────────────────
//   · `readRun` → state `ok` | `absent` | `unreadable` (a corrupt run.json is NOT "no run").
//   · `readReport` → the same three states, plus `reportId` integrity is verified on read.
//   · `latest.json` ABSENT (nothing succeeded yet) is a separate state from a run that FAILED: the
//     pointer only ever names a succeeded report, and its absence says exactly that.
//   · token usage: `actual` (the launcher reported it) / `estimated` (the planner's reservation) /
//     `unavailable` (no actual reading). `unavailable:true` NEVER carries a fabricated 0.

import fs from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import { stableStringify } from "../semantic/semantic-fingerprint.ts";
import { sha256Hex } from "./report-snapshot.ts";
import { REPORT_LAYOUT, analyzerReportFilePath, reportFilePath } from "./run-store/layout.ts";
import { isPlainRecord as isRecord } from "../kernel/plain-record.ts";
import { readRun } from "./run-store/run-manifest.ts";
import { readCancel } from "./run-store/cancel-fact.ts";
import { readLatest } from "./run-store/latest-pointer.ts";
import type {
  AnalyzerRunState,
  CarrierState,
  ContractVersions,
  GoalCarrierInstallState,
  ModelCallLimits,
  ModelCallRecord,
  RunPhase,
  RunPhaseRecord,
  RunProgress,
  RunRecovery,
  SynthesisPlan,
  TokenReading,
} from "./run-store/types.ts";
import type {
  PreviewCoverage,
  PreviewIncludedSection,
  PreviewOmission,
  ReportCoverage,
  ReportItem,
  ReportSectionRow,
  ReportTaskRow,
  SectionState,
} from "./report-map-reduce.ts";
import type { PlannerBudget, ReduceLevel, UnitSplit } from "./report-planner.ts";

export const REPORT_DOC_SCHEMA = "quay-report/v1";

export interface ReportDocument {
  schema: typeof REPORT_DOC_SCHEMA;
  /** `report:<64 hex>` — the content address of the report's own content. */
  reportId: string;
  runId: string;
  snapshotId: string;
  generatedAt: string;
  frozenAt: string;
  workspaceScope: string;
  provider: string | null;
  namespace: { servedModel: string; promptSchema: string; extractionContract: string; canonicalizationVersion: string };
  contract: ContractVersions;
  snapshot: {
    taskCount: number;
    complete: boolean;
    malformed: Array<{ file: string; error: string }>;
  };
  coverage: ReportCoverage;
  tasks: ReportTaskRow[];
  /** Every covered item (claims + section items) — the report's whole cited body. */
  items: ReportItem[];
  /** The subset of `items` that are semantic claims (extraction or model), not raw sections. */
  claims: ReportItem[];
  mapReduce: {
    plannerBudget: PlannerBudget;
    inputBudgetTokens: number;
    units: number;
    chunks: number;
    splits: UnitSplit[];
    mapBatches: number;
    reduceLevels: ReduceLevel[];
    finalReduce: { level: number; depth: number; inputTokens: number; outputReserveTokens: number; fits: boolean };
    /** Always false — an unrepresentable unit fails the run instead of being cut. */
    truncated: false;
    estimatedModelCalls: number;
  };
  usage: TokenReading;
  /** HOW this report was synthesised, and what it cost in launcher calls. A deterministic report
   *  carries `source:"deterministic"` + `modelCalls:0` — it is structurally impossible to read it as
   *  Claude synthesis (AC3). Absent on reports written before this field existed. */
  modelSynthesis: {
    source: "model" | "deterministic";
    /** Launcher processes actually started (retries included) — never the plan's estimate. */
    modelCalls: number;
    /** Shard answers read from the persisted cache (not model calls). */
    reusedShards: number;
    /** The planner's planned shard count. */
    planCalls: number;
    /** The model the launcher reported serving (null ⇔ it reported none). */
    servedModel: string | null;
    servedModels: string[];
    actualTokens: number | null;
    limits: ModelCallLimits | null;
  };
  evaluated: boolean;
  reason: string | null;
}

export interface ReportRead {
  state: CarrierState;
  report: ReportDocument | null;
  /** recomputed content address matches the stored one */
  intact: boolean;
  reason: string | null;
}

// ── the report (content-addressed, immutable) ────────────────────────────────────────────────

/** The report's own content address: sha256 over its canonical content WITHOUT `reportId`. */
export function computeReportId(report: Omit<ReportDocument, "reportId"> | ReportDocument): string {
  const { reportId: _drop, ...body } = report as ReportDocument;
  return "report:" + sha256Hex(stableStringify(body));
}

export function isIntactReport(value: unknown): value is ReportDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (rec.schema !== REPORT_DOC_SCHEMA) return false;
  if (typeof rec.reportId !== "string" || !/^report:[a-f0-9]{64}$/.test(rec.reportId)) return false;
  if (!Array.isArray(rec.items) || !Array.isArray(rec.claims) || !Array.isArray(rec.tasks)) return false;
  return computeReportId(value as ReportDocument) === rec.reportId;
}

/**
 * Persist a report IMMUTABLY. Re-writing the same content is a no-op; a different document under
 * the same run id THROWS (a report is a product, not a mutable cache entry).
 */
export function writeReport(root: string, report: ReportDocument): { path: string; created: boolean } {
  if (!isIntactReport(report)) {
    throw new Error("report store: refusing to write a report whose own content does not hash to its reportId");
  }
  const file = reportFilePath(root, report.runId);
  if (fs.existsSync(file)) {
    const existing = readReport(root, report.runId);
    if (existing.state !== "ok" || !existing.report) {
      throw new Error(`report store: ${file} exists but is not readable (${existing.reason ?? existing.state})`);
    }
    if (existing.report.reportId !== report.reportId) {
      throw new Error(`report store: run ${report.runId} already has a DIFFERENT report (${existing.report.reportId}); reports are immutable`);
    }
    return { path: file, created: false };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJsonAtomic(file, report);
  return { path: file, created: true };
}

export function readReport(root: string, runId: string): ReportRead {
  const file = reportFilePath(root, runId);
  if (!fs.existsSync(file)) return { state: "absent", report: null, intact: false, reason: `run ${runId} has no report` };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "unreadable", report: null, intact: false, reason: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", report: null, intact: false, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  if (!isIntactReport(parsed)) {
    return { state: "unreadable", report: null, intact: false, reason: "the report's content does not hash to its reportId" };
  }
  return { state: "ok", report: parsed, intact: true, reason: null };
}

// ── THE ANALYZER ARTIFACT CARRIER (GOAL-932 / AC-1103) ──────────────────────────────────────
//
// A registered analyzer's product is IMMUTABLE and CONTENT-ADDRESSED by its own contract (the
// domain contract owns `reportHash`/`reportId` and the validator that re-derives them). This carrier
// stays GENERIC — it never spells a domain field and never imports the domain validator — because
// the contract belongs to the analyzer, and a second reader that re-implemented it here would be a
// second definition of the artifact (硬规则 5b). It owns exactly two things:
//   1. the write is IMMUTABLE (same content = no-op, different content = named throw);
//   2. the read takes the analyzer's OWN `verify` and never returns `ok` when it refuses.
export interface AnalyzerArtifactRead {
  state: CarrierState;
  document: unknown;
  reportId: string | null;
  reportHash: string | null;
  reason: string | null;
}

export function writeAnalyzerArtifact(
  root: string,
  runId: string,
  artifact: { document: unknown; reportId: string; reportHash: string },
): { path: string; created: boolean } {
  const file = analyzerReportFilePath(root, runId);
  if (fs.existsSync(file)) {
    let existing: Record<string, unknown>;
    try {
      existing = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    } catch (e) {
      throw new Error(`analyzer store: ${file} exists but is unparseable (${(e as Error).message})`);
    }
    const identity = isRecord(existing?.identity) ? (existing.identity as Record<string, unknown>) : {};
    if (identity.reportId !== artifact.reportId) {
      throw new Error(`analyzer store: run ${runId} already has a DIFFERENT analyzer artifact (${String(identity.reportId)}); artifacts are immutable`);
    }
    return { path: file, created: false };
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  writeJsonAtomic(file, artifact.document);
  return { path: file, created: true };
}

/** Read the run's analyzer artifact and let the ANALYZER judge it. `verify` is required: a carrier
 *  that returned `ok` without the analyzer's own validator would be the 「读不懂 ⇒ 合格」 shape. */
export function readAnalyzerArtifact(
  root: string,
  runId: string,
  verify: (document: unknown) => { ok: boolean; code?: string; issues?: unknown[] },
): AnalyzerArtifactRead {
  const file = analyzerReportFilePath(root, runId);
  if (!fs.existsSync(file)) return { state: "absent", document: null, reportId: null, reportHash: null, reason: `run ${runId} has no analyzer artifact` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return { state: "unreadable", document: null, reportId: null, reportHash: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  const identity = isRecord(parsed) && isRecord((parsed as Record<string, unknown>).identity) ? ((parsed as Record<string, unknown>).identity as Record<string, unknown>) : null;
  const reportId = typeof identity?.reportId === "string" ? identity.reportId : null;
  const reportHash = typeof identity?.reportHash === "string" ? identity.reportHash : null;
  if (reportId === null || reportHash === null) {
    return { state: "unreadable", document: parsed, reportId, reportHash, reason: "the artifact carries no identity.reportId/reportHash" };
  }
  const verdict = verify(parsed);
  if (verdict.ok !== true) {
    return { state: "unreadable", document: parsed, reportId, reportHash, reason: `${verdict.code ?? "artifact-refused"}: the analyzer refused the persisted artifact` };
  }
  return { state: "ok", document: parsed, reportId, reportHash, reason: null };
}

// ── THE LATEST-PROMOTION GATE (AC-1004, task gap-goal920-latest-promotion-model-citation-gate) ──
//
// WHO MAY MOVE `latest.json` is a judgement about a report DOCUMENT — not about the run that
// produced it, and not about what the caller asked for. Before this function existed the write phase
// called `writeLatest` unconditionally for every `succeeded` run, so a deterministic report
// (`modelSynthesis.source:"deterministic"`, `modelCalls:0`) or a report over an EMPTY store silently
// replaced the pointer to a real Claude map/reduce report. `.quay/reports/latest.json` in this
// workspace was exactly that: `source:"deterministic"`, `modelCalls:0`, `usage.actual:null`.
//
// ── IT READS THE PERSISTED DOCUMENT, NOT THE RUN'S INTENT ────────────────────────────────────
// The input is the report document (the same shape `writeReport` persists and `readReport` returns),
// so the call site must run AFTER the report is written. ⛔ Never evaluate `wantModel` /
// `synthesisPlan` / a CLI flag here: those are in-memory intentions, while the criterion this
// function implements is about what the report CARRIES (硬规则 4c — a quantity must survive every
// intermediate layer between its producer and its reader; a caller flag does not survive the write).
//
// ── EVERY CHECK NAMES ITS FIELD (硬规则 3b) ──────────────────────────────────────────────────
// A refusal returns NAMED reasons, one per unmet field, so 「this report is not the formal latest」
// is never the same reading as 「no judgement was taken」. The reasons are capped: a report with
// thousands of unbound items must not turn the run manifest into an unbounded document.

/** The verdict `assessLatestEligibility` returns. `reasons` is empty ⇔ `eligible`. */
export interface LatestEligibility {
  eligible: boolean;
  reasons: string[];
}

/** How many named reasons a refusal carries before it is summarised (keeps `run.json` bounded). */
const LATEST_ELIGIBILITY_REASON_CAP = 25;

/** The section-row identity a citation binds to: `taskId|slot|occurrence`. */
function citationIdentity(citation: { taskId: string; slot: string; occurrence: number }): string {
  return `${citation.taskId}|${citation.slot}|${citation.occurrence}`;
}

/**
 * May THIS report document hold the formal `latest.json` pointer? (AC-1004.)
 *
 * The checks, each aligned with one clause of the acceptance criterion:
 *   · `snapshot.complete === true`, an integer `snapshot.taskCount`, and a non-empty `tasks` list
 *     whose length IS that count — the report covers the whole frozen store, not a prefix of it;
 *   · `coverage`: a positive `sections`, five integer states whose sum IS `sections`, `dangling === 0`;
 *   · `items` non-empty — a report with nothing cited has nothing to publish;
 *   · `modelSynthesis`: `source:"model"`, `modelCalls > 0`, a non-blank `servedModel` — it really was
 *     a Claude map/reduce, not the extraction cache replayed with zero launcher calls;
 *   · `usage.unavailable !== true` and a finite `usage.actual` — the run was measured, not estimated;
 *   · `mapReduce.chunks > 0` — a plan actually ran;
 *   · EVERY item's citation binds field-by-field (`sourceHash`, `sectionKey`, `objectId`) to the
 *     section row named by its `taskId|slot|occurrence` — an item citing a section this report does
 *     not carry, or a citation whose hash/key/object disagrees with that row, is unvalidated.
 */
export function assessLatestEligibility(report: ReportDocument): LatestEligibility {
  const reasons: string[] = [];
  const note = (reason: string): void => {
    if (reasons.length < LATEST_ELIGIBILITY_REASON_CAP) reasons.push(reason);
  };

  // ── the frozen snapshot, and the task rows it must be reproduced by ──────────────────────────
  const snapshot = report.snapshot;
  if (!snapshot || snapshot.complete !== true) {
    note(`snapshot.complete=${JSON.stringify(snapshot?.complete ?? null)} — an incomplete frozen reading cannot be the formal latest`);
  }
  const taskCount = snapshot?.taskCount;
  if (!Number.isInteger(taskCount)) {
    note(`snapshot.taskCount=${JSON.stringify(taskCount ?? null)} is not an integer`);
  }
  const taskRows = Array.isArray(report.tasks) ? report.tasks : [];
  if (taskRows.length === 0) {
    note("tasks is empty — a report over no task cannot be the formal latest");
  } else if (Number.isInteger(taskCount) && taskRows.length !== taskCount) {
    note(`tasks.length=${taskRows.length} ≠ snapshot.taskCount=${String(taskCount)} — the report does not carry every frozen task`);
  }

  // ── coverage: a closed five-state partition with nothing dangling ────────────────────────────
  const coverage = report.coverage;
  const coverageFields = ["sections", "hit", "miss", "deferred", "tombstoned", "dangling"] as const;
  const coverageValues: Record<(typeof coverageFields)[number], unknown> = {
    sections: coverage?.sections,
    hit: coverage?.hit,
    miss: coverage?.miss,
    deferred: coverage?.deferred,
    tombstoned: coverage?.tombstoned,
    dangling: coverage?.dangling,
  };
  let coverageIntegers = true;
  for (const field of coverageFields) {
    if (!Number.isInteger(coverageValues[field])) {
      coverageIntegers = false;
      note(`coverage.${field}=${JSON.stringify(coverageValues[field] ?? null)} is not an integer`);
    }
  }
  const sections = coverageValues.sections;
  if (Number.isInteger(sections) && (sections as number) <= 0) {
    note(`coverage.sections=${String(sections)} — a report with no canonical section cannot be the formal latest`);
  }
  if (coverageIntegers) {
    const classified =
      (coverageValues.hit as number) +
      (coverageValues.miss as number) +
      (coverageValues.deferred as number) +
      (coverageValues.tombstoned as number) +
      (coverageValues.dangling as number);
    if (classified !== (sections as number)) {
      note(`coverage.hit+miss+deferred+tombstoned+dangling=${classified} ≠ coverage.sections=${String(sections)} — the coverage partition is not closed`);
    }
  }
  if (coverageValues.dangling !== 0) {
    note(`coverage.dangling=${JSON.stringify(coverageValues.dangling ?? null)} — a dangling section means the report's own index could not be read`);
  }

  // ── the cited body ──────────────────────────────────────────────────────────────────────────
  const items = Array.isArray(report.items) ? report.items : [];
  if (items.length === 0) {
    note("items is empty — a report with no cited item cannot be the formal latest");
  }

  // ── the synthesis that produced it ──────────────────────────────────────────────────────────
  const synthesis = report.modelSynthesis;
  if (!synthesis || synthesis.source !== "model") {
    note(`modelSynthesis.source=${JSON.stringify(synthesis?.source ?? null)} — only a real Claude map/reduce may hold the formal latest`);
  }
  if (!synthesis || !Number.isInteger(synthesis.modelCalls) || synthesis.modelCalls <= 0) {
    note(`modelSynthesis.modelCalls=${JSON.stringify(synthesis?.modelCalls ?? null)} — zero launcher calls is a deterministic report`);
  }
  if (!synthesis || typeof synthesis.servedModel !== "string" || synthesis.servedModel.trim() === "") {
    note(`modelSynthesis.servedModel=${JSON.stringify(synthesis?.servedModel ?? null)} — the launcher reported no served model`);
  }

  // ── the measured cost ──────────────────────────────────────────────────────────────────────
  const usage = report.usage;
  if (!usage || usage.unavailable === true) {
    note(`usage.unavailable=${JSON.stringify(usage?.unavailable ?? null)} — an unmeasured run cannot be the formal latest`);
  }
  if (!usage || typeof usage.actual !== "number" || !Number.isFinite(usage.actual)) {
    note(`usage.actual=${JSON.stringify(usage?.actual ?? null)} is not a finite number — no actual token reading exists`);
  }

  // ── the plan that ran ──────────────────────────────────────────────────────────────────────
  const chunks = report.mapReduce?.chunks;
  if (!Number.isInteger(chunks) || (chunks as number) <= 0) {
    note(`mapReduce.chunks=${JSON.stringify(chunks ?? null)} — no planned chunk ran`);
  }

  // ── every item's citation binds to ITS section row ─────────────────────────────────────────
  // The index is built from the report's OWN task rows, so a citation can only bind to a section
  // this document carries. A key that appears twice is AMBIGUOUS (null): two rows for one identity
  // means the binding cannot be decided, which is a refusal, not a pass.
  const rowsByIdentity = new Map<string, ReportSectionRow | null>();
  for (const task of taskRows) {
    const sectionsOfTask = Array.isArray(task.sections) ? task.sections : [];
    for (const section of sectionsOfTask) {
      const identity = citationIdentity({ taskId: task.taskId, slot: section.slot, occurrence: section.occurrence });
      rowsByIdentity.set(identity, rowsByIdentity.has(identity) ? null : section);
    }
  }
  for (const item of items) {
    const where = `item ${item.itemId}`;
    const citation = item.citation;
    if (!citation || typeof citation !== "object") {
      note(`${where} carries no citation — an uncited item is unvalidated`);
      continue;
    }
    const identity = citationIdentity(citation);
    if (!rowsByIdentity.has(identity)) {
      note(`${where} cites ${identity}, which is not a section row of this report`);
      continue;
    }
    const row = rowsByIdentity.get(identity);
    if (row === null || row === undefined) {
      note(`${where} cites ${identity}, which appears more than once in tasks[].sections — the binding is ambiguous`);
      continue;
    }
    if (citation.sourceHash !== row.sourceHash) {
      note(`${where} citation.sourceHash=${JSON.stringify(citation.sourceHash)} ≠ the section row's ${JSON.stringify(row.sourceHash)}`);
    }
    if (citation.sectionKey !== row.sectionKey) {
      note(`${where} citation.sectionKey=${JSON.stringify(citation.sectionKey)} ≠ the section row's ${JSON.stringify(row.sectionKey)}`);
    }
    if ((citation.objectId ?? null) !== (row.objectId ?? null)) {
      note(`${where} citation.objectId=${JSON.stringify(citation.objectId ?? null)} ≠ the section row's ${JSON.stringify(row.objectId ?? null)}`);
    }
  }

  if (reasons.length === LATEST_ELIGIBILITY_REASON_CAP) {
    reasons.push(`… and further reasons were not enumerated (capped at ${LATEST_ELIGIBILITY_REASON_CAP})`);
  }
  return { eligible: reasons.length === 0, reasons };
}

// ── the run's published status (one shape for CLI + MCP) ────────────────────────────────────

export interface RunStatusDocument {
  command: "report status";
  schema: "quay-report-status/v1";
  runId: string;
  phase: RunPhase;
  execution: "inline" | "detached";
  createdAt: string;
  updatedAt: string;
  durationMs: number | null;
  snapshotId: string;
  reportId: string | null;
  cancelRequestedAt: string | null;
  error: string | null;
  progress: RunProgress;
  usage: TokenReading;
  /** The raw phase ledger (started and completed records, in write order). */
  phases: RunPhaseRecord[];
  /** STARTED records whose attempt never completed — in-progress phases. Kept APART from the
   *  completed set so a status reader can never print a merely-started phase as finished. */
  pendingPhases: RunPhaseRecord[];
  /** COMPLETED phases (legacy status-less records normalised to completed on read). */
  completedPhases: RunPhaseRecord[];
  /** Run-level execution count (≥2 ⇔ this manifest has been executed more than once). */
  executionAttempts: number;
  /** The live executor pid, or null (terminal / not started). */
  executorPid: number | null;
  /** The recovery fact iff this run was interrupted and resumed; null for a plain run. */
  recovery: RunRecovery | null;
  /** The cadence the producing mechanism declared on the manifest (AC-991); null for a hand run. */
  refreshIntervalMinutes: number | null;
  /** The production-carrier verdict this run's write phase recorded (AC-1009), read from the
   *  manifest. `not-recorded` is its OWN value: a manifest written before the install gate existed
   *  carries no verdict, and reading that absence as `skipped` would fabricate one (硬规则 3b). */
  goalCarrier: { state: GoalCarrierInstallState | "not-recorded"; reason: string | null };
  /** The synthesis plan this run was queued with (carried so a detached child and a status reader
   *  see the same intent as the caller). */
  synthesis: SynthesisPlan;
  /** The per-attempt model-call ledger (empty ⇔ deterministic or not yet started). */
  modelCalls: ModelCallRecord[];
  /** Independent readings, never folded into `phase`. */
  carriers: {
    run: CarrierState;
    report: CarrierState;
    cancel: CarrierState;
    latest: CarrierState;
  };
  /** A succeeded run whose report is present and intact. */
  reportReady: boolean;
  /** WHICH ANALYZER this run is and what the seam persisted (GOAL-932 / AC-1103). `null` ⇔ the
   *  manifest predates the seam (a legacy claims run), ⛔ never a fabricated claims block. */
  analyzer: AnalyzerRunState | null;
  /** The analyzer artifact's carrier state (kind-isolated; ⛔ not `report.json`). */
  analyzerArtifact: CarrierState;
  evaluated: boolean;
  reason: string | null;
}

export function buildRunStatus(root: string, runId: string): RunStatusDocument | null {
  const read = readRun(root, runId);
  if (read.state !== "ok" || !read.run) return null;
  const run = read.run;
  const report = readReport(root, runId);
  const cancel = readCancel(root, runId);
  const latest = readLatest(root);
  const reportReady = run.phase === "succeeded" && report.state === "ok" && report.intact;
  // A started record is PENDING only when its own attempt never completed (the pair is identified
  // by phase+attempt, ⛔ not by counting records).
  const completedPairs = new Set(run.phases.filter((p) => p.status !== "started").map((p) => `${p.phase}:${p.attempt}`));
  return {
    command: "report status",
    schema: "quay-report-status/v1",
    runId: run.runId,
    phase: run.phase,
    execution: run.execution,
    createdAt: run.createdAt,
    updatedAt: run.updatedAt,
    durationMs: run.durationMs,
    snapshotId: run.snapshotId,
    reportId: run.reportId,
    cancelRequestedAt: cancel.state === "ok" ? cancel.record?.requestedAt ?? null : run.cancelRequestedAt,
    error: run.error,
    progress: run.progress,
    usage: run.usage,
    phases: run.phases,
    pendingPhases: run.phases.filter((p) => p.status === "started" && !completedPairs.has(`${p.phase}:${p.attempt}`)),
    completedPhases: run.phases.filter((p) => p.status !== "started"),
    executionAttempts: run.executionAttempts,
    executorPid: run.executorPid,
    recovery: run.recovery,
    refreshIntervalMinutes: run.refreshIntervalMinutes,
    // A legacy manifest (written before AC-1009's gate) carries no verdict: say so by name instead
    // of reusing one of the three recorded states.
    goalCarrier: run.goalCarrier ?? {
      state: "not-recorded",
      reason: `this manifest carries no goalCarrier verdict (it was written before the install gate existed): nothing here says whether ${REPORT_LAYOUT.goalCarrierFile} was installed`,
    },
    synthesis: run.synthesis,
    modelCalls: run.modelCalls,
    carriers: { run: read.state, report: report.state, cancel: cancel.state, latest: latest.state },
    reportReady,
    analyzer: run.analyzer ?? null,
    analyzerArtifact: analyzerArtifactState(root, runId),
    evaluated: run.phase !== "queued",
    reason: run.error,
  };
}

/** The analyzer artifact's carrier state WITHOUT judging its domain content: status is a CARRIER
 *  reading (present / absent / unreadable), while 「is this document valid」 belongs to the analyzer's
 *  own validator (`readAnalyzerArtifact`) and to the checker. A status projection that silently
 *  implied validity would be the 「读不懂 ⇒ 合格」 shape. */
function analyzerArtifactState(root: string, runId: string): CarrierState {
  const file = analyzerReportFilePath(root, runId);
  if (!fs.existsSync(file)) return "absent";
  try {
    JSON.parse(fs.readFileSync(file, "utf8"));
    return "ok";
  } catch {
    return "unreadable";
  }
}

/** A helper for consumers that want the section row of one citation without re-scanning. */
export function findSectionRow(report: ReportDocument, taskId: string, slot: string, occurrence: number): ReportSectionRow | null {
  const task = report.tasks.find((t) => t.taskId === taskId);
  if (!task) return null;
  return task.sections.find((s) => s.slot === slot && s.occurrence === occurrence) ?? null;
}

/** Every section state the report carries — a reader can assert the partition without parsing rows. */
export function sectionStateCounts(report: ReportDocument): Record<SectionState, number> {
  const counts: Record<SectionState, number> = { hit: 0, miss: 0, deferred: 0, tombstoned: 0, dangling: 0 };
  for (const task of report.tasks) for (const section of task.sections) counts[section.state] += 1;
  return counts;
}

// ── PROVISIONAL PREVIEWS (task gap-quay-partial-report-during-warmup, GOAL-920) ────────────────
//
// A preview is the READ-ONLY report an operator can use WHILE a semantic warmup is still filling the
// extraction cache: every section of the warmup's FROZEN snapshot that already has a verified
// extraction is mapped/reduced and cited; every section that does not is named with its cause.
//
// ── THE FOUR STRUCTURAL GUARANTEES (each has a field, not a comment) ──────────────────────────
//   · `complete` is DERIVED from the coverage partition, never set by a caller, and even a
//     `complete:true` preview is `provisional:true` — it is still NOT the formal report.
//   · The document has NO latest pointer and this module never imports/writes `latest.json`. A
//     preview therefore cannot move the formal pointer, by construction (not by discipline).
//   · `revisionId` is the CONTENT ADDRESS of (warmup snapshot, namespace, included objects,
//     predecessor): the same coverage state rebuilds the same revision, and a revision file is
//     never rewritten (⛔ an immutable carrier that can be overwritten is not a revision).
//   · Every later revision names its predecessor, so the chain 「coverage only grew, nothing was
//     re-interpreted」 is readable without replaying the cache.
//
// The carriers live under `.quay/reports/previews/<revision>.json` — a sibling tree of `runs/`, so
// a preview's presence can never be mistaken for a run (a run id names `runs/<runId>/run.json`).

export const REPORT_PREVIEW_SCHEMA = "quay-report-preview/v1";

export const PREVIEW_LAYOUT = {
  dir: path.join(".quay", "reports", "previews"),
} as const;

/** The preview's own state, DERIVED from the warmup run's state + its coverage (never passed in). */
export type PreviewState = "queued" | "running" | "partial" | "complete" | "failed" | "cancelled";

export interface PreviewCitationReading {
  evaluated: boolean;
  checked: number;
  valid: number;
  invalid: Array<{ itemId: string; reason: string }>;
  reason: string | null;
}

export interface ReportPreviewDocument {
  schema: typeof REPORT_PREVIEW_SCHEMA;
  /** `prev:<64 hex>` — the content address of this revision's own reading. */
  revisionId: string;
  /** The revision this one grew out of (same warmup snapshot, smaller coverage), or null. */
  predecessorRevisionId: string | null;
  warmupRunId: string;
  /** `warmup-snap:<64 hex>` — sha256 of the warmup snapshot carrier's own content. */
  warmupSnapshotId: string;
  /** The warmup run's state at build time (the raw reading behind `state`). */
  warmupState: string;
  workspaceScope: string;
  frozenAt: string;
  generatedAt: string;
  state: PreviewState;
  /** ALWAYS true: this document is never the formal report (see `formalPublication`). */
  provisional: true;
  /** true ⇔ the frozen eligible set is FULLY covered by verified extractions. Derived, not passed. */
  complete: boolean;
  contract: { servedModel: string; extractionContract: string; promptSchema: string; canonicalizationVersion: string };
  coverage: PreviewCoverage;
  omissions: PreviewOmission[];
  included: PreviewIncludedSection[];
  includedObjectIds: string[];
  items: ReportItem[];
  citations: PreviewCitationReading;
  mapReduce: { units: number; mapBatches: number; reduceLevels: number; truncated: false };
  /** A preview never calls a model (see report-service.ts's header): zero model calls, stated. */
  synthesis: { source: "deterministic"; modelCalls: 0; reason: string };
  /** What a FORMAL latest publication additionally requires. A preview that satisfies half of it
   *  must not read as ready — hence separate readings instead of one boolean. `requiredBeforeLatest`
   *  is DERIVED and is NEVER empty: 「model synthesis + citation validation, performed by a full
   *  `quay report run --model`」 is always outstanding for a preview (a preview cannot publish). */
  formalPublication: {
    coverageComplete: boolean;
    requiresModelSynthesis: true;
    requiresCitationValidation: true;
    requiredBeforeLatest: string[];
    reason: string;
  };
}

export interface PreviewRead {
  state: CarrierState;
  preview: ReportPreviewDocument | null;
  reason: string | null;
}

/** The canonical content a revision id addresses. Deliberately excludes `generatedAt`/`state`
 *  labels so a rebuild of the SAME coverage is the SAME revision (an id that moved on every
 *  rebuild would make 「immutable revision」 unobservable). */
function previewAddressInput(input: Omit<ReportPreviewDocument, "revisionId">): unknown {
  return {
    schema: input.schema,
    warmupRunId: input.warmupRunId,
    warmupSnapshotId: input.warmupSnapshotId,
    contract: input.contract,
    coverage: input.coverage,
    included: input.included,
    omissions: input.omissions,
    predecessorRevisionId: input.predecessorRevisionId,
  };
}

export function computePreviewRevisionId(preview: Omit<ReportPreviewDocument, "revisionId">): string {
  return `prev:${sha256Hex(stableStringify(previewAddressInput(preview)))}`;
}

export function previewDir(root: string): string {
  return path.join(root, PREVIEW_LAYOUT.dir);
}

export function previewFilePath(root: string, revisionId: string): string {
  // A revision id is `prev:<hex>`; the colon is legal on POSIX and keeps the file name equal to the
  // id an operator read from the CLI (a re-derived name would be a second spelling).
  return path.join(previewDir(root), `${revisionId}.json`);
}

/** Persist one revision. ⛔ IMMUTABLE: an existing file is never rewritten; a content mismatch
 *  between the stored revision and the one being written is a NAMED failure (not a silent no-op). */
export function writePreview(root: string, preview: ReportPreviewDocument): { path: string; created: boolean } {
  const file = previewFilePath(root, preview.revisionId);
  if (fs.existsSync(file)) {
    const existing = readPreview(root, preview.revisionId);
    if (existing.state !== "ok" || !existing.preview) {
      throw new Error(`preview revision ${preview.revisionId} exists but is ${existing.state}: ${existing.reason ?? ""}`);
    }
    const same = stableStringify(previewAddressInput(existing.preview)) === stableStringify(previewAddressInput(preview));
    if (!same) throw new Error(`preview revision ${preview.revisionId} already holds a DIFFERENT reading — a revision is immutable`);
    return { path: file, created: false };
  }
  fs.mkdirSync(previewDir(root), { recursive: true });
  writeJsonAtomic(file, preview);
  return { path: file, created: true };
}

export function readPreview(root: string, revisionId: string): PreviewRead {
  const file = previewFilePath(root, revisionId);
  if (!fs.existsSync(file)) return { state: "absent", preview: null, reason: `no preview revision ${revisionId}` };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as ReportPreviewDocument;
    if (!parsed || parsed.schema !== REPORT_PREVIEW_SCHEMA || typeof parsed.revisionId !== "string") {
      return { state: "unreadable", preview: null, reason: "not a quay-report-preview/v1 document" };
    }
    // The content address is RE-DERIVED on read: a revision file edited on disk is unreadable, not
    // 「a slightly different preview」.
    const { revisionId: storedId, ...rest } = parsed;
    const derived = computePreviewRevisionId(rest);
    if (derived !== storedId) {
      return { state: "unreadable", preview: null, reason: `the preview's content hashes to ${derived}, not its stored id ${storedId}` };
    }
    return { state: "ok", preview: parsed, reason: null };
  } catch (e) {
    return { state: "unreadable", preview: null, reason: (e as Error).message };
  }
}

/** Every preview revision id in this workspace, oldest file name first (revision ids are content
 *  addresses, so ordering is by name — a reader that needs chronology reads `generatedAt`). */
export function listPreviewRevisionIds(root: string): string[] {
  const dir = previewDir(root);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();
}

/** The newest revision (by `generatedAt`, then revision id) — the one a UI shows by default. */
export function latestPreview(root: string, opts: { warmupRunId?: string | null } = {}): PreviewRead {
  const ids = listPreviewRevisionIds(root);
  let best: ReportPreviewDocument | null = null;
  for (const id of ids) {
    const read = readPreview(root, id);
    if (read.state !== "ok" || !read.preview) continue;
    if (opts.warmupRunId && read.preview.warmupRunId !== opts.warmupRunId) continue;
    if (
      best === null ||
      read.preview.generatedAt > best.generatedAt ||
      (read.preview.generatedAt === best.generatedAt && read.preview.revisionId > best.revisionId)
    ) {
      best = read.preview;
    }
  }
  if (!best) {
    return {
      state: "absent",
      preview: null,
      reason: opts.warmupRunId ? `no preview revision exists for warmup run ${opts.warmupRunId}` : `no preview revision exists in this workspace`,
    };
  }
  return { state: "ok", preview: best, reason: null };
}
