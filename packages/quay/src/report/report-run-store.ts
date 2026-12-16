// report-run-store.ts — the PERSISTENT carriers of the full-history report service
// (task gap-quay-full-history-report-generation, GOAL-920 S3).
//
// ── THE LAYOUT (one definition, imported by every reader) ─────────────────────────────────────
//   .quay/reports/snapshots/<snap>.json          ← the frozen input (IMMUTABLE, report-snapshot.ts)
//   .quay/reports/runs/<runId>/run.json          ← the run manifest (single writer, atomic rewrite)
//   .quay/reports/runs/<runId>/report.json       ← the report (IMMUTABLE once written)
//   .quay/reports/runs/<runId>/cancel.json       ← a cancellation FACT (write-once, append-only)
//   .quay/reports/latest.json                    ← pointer to the most recent SUCCEEDED report
//
// ── WHY CANCELLATION IS A SEPARATE FILE ───────────────────────────────────────────────────────
// The executor rewrites `run.json` at every phase boundary; `report cancel` may run in another
// process at any moment. If cancellation were a field in `run.json`, the two writers would race and
// one would erase the other's write. As its own write-once file, `cancel.json` is a FACT the
// executor CHECKS between phases: no lock, no lost update, and the request is visible to `status`
// immediately. A cancelled run keeps `phase:"cancelled"` and writes no report — it never degrades
// into a silent success.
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
import { createHash, randomBytes } from "node:crypto";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import { stableStringify } from "../semantic/semantic-fingerprint.ts";
import { REPORT_LAYOUT } from "./report-snapshot.ts";
import type { ReportCoverage, ReportItem, ReportSectionRow, ReportTaskRow, SectionState } from "./report-map-reduce.ts";
import type { PlannerBudget, ReduceLevel, UnitSplit } from "./report-planner.ts";

export const REPORT_RUN_SCHEMA = "quay-report-run/v1";
export const REPORT_DOC_SCHEMA = "quay-report/v1";
export const REPORT_LATEST_SCHEMA = "quay-report-latest/v1";

export type RunPhase = "queued" | "running" | "succeeded" | "failed" | "cancelled";
export type RunStep = "freeze" | "scan" | "plan" | "map" | "reduce" | "verify" | "write";

/** What the run knows about token usage. The three shapes are independent readings. */
export interface TokenReading {
  /** Tokens the launcher actually reported (sum over calls), or null when it reported none. */
  actual: number | null;
  /** The planner's reservation / estimate — a bound, not a measurement. */
  estimated: number | null;
  /** true ⇔ `actual` is null: no actual reading exists. NEVER a fabricated 0. */
  unavailable: boolean;
  reason: string | null;
  source: "launcher" | "estimate" | "none";
}

export function tokenReading(input: { actual?: number | null; estimated?: number | null; reason?: string | null }): TokenReading {
  const actual = typeof input.actual === "number" && Number.isFinite(input.actual) ? input.actual : null;
  const estimated = typeof input.estimated === "number" && Number.isFinite(input.estimated) ? input.estimated : null;
  const unavailable = actual === null;
  return {
    actual,
    estimated,
    unavailable,
    reason: input.reason ?? (unavailable ? "no actual token reading was reported" : null),
    source: actual !== null ? "launcher" : estimated !== null ? "estimate" : "none",
  };
}

export interface ContractVersions {
  canonicalizationVersion: string;
  extractionContract: string;
  promptSchema: string;
}

export interface RunPhaseRecord {
  phase: RunStep;
  attempt: number;
  at: string;
  wallMs: number;
  tokens: TokenReading;
  versions: ContractVersions | null;
  note: string | null;
}

export interface RunProgress {
  tasks: number;
  sections: number;
  units: number;
  mapBatches: number;
  reduceLevels: number;
  claims: number;
  sectionsCovered: number;
  modelCalls: number;
  rejectedClaims: number;
}

export interface RunManifest {
  schema: typeof REPORT_RUN_SCHEMA;
  runId: string;
  snapshotId: string;
  provider: string | null;
  /** The extraction namespace the run read the cache under (never widened to 「any model」). */
  namespace: { servedModel: string; promptSchema: string; extractionContract: string; canonicalizationVersion: string };
  createdAt: string;
  updatedAt: string;
  phase: RunPhase;
  execution: "inline" | "detached";
  cancelRequestedAt: string | null;
  reportId: string | null;
  phases: RunPhaseRecord[];
  progress: RunProgress;
  usage: TokenReading;
  error: string | null;
  durationMs: number | null;
}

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
  namespace: RunManifest["namespace"];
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
  evaluated: boolean;
  reason: string | null;
}

export type CarrierState = "ok" | "absent" | "unreadable";

export interface RunRead {
  state: CarrierState;
  run: RunManifest | null;
  reason: string | null;
}

export interface ReportRead {
  state: CarrierState;
  report: ReportDocument | null;
  /** recomputed content address matches the stored one */
  intact: boolean;
  reason: string | null;
}

export interface LatestPointer {
  schema: typeof REPORT_LATEST_SCHEMA;
  runId: string;
  reportId: string;
  snapshotId: string;
  updatedAt: string;
}

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

export function runDir(root: string, runId: string): string {
  return path.join(root, REPORT_LAYOUT.runsDir, runId);
}

export function runFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), "run.json");
}

export function reportFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), "report.json");
}

export function cancelFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), "cancel.json");
}

/** A run id that is unique per invocation and readable: `rep-<ISO compact>-<6 hex>`. */
export function makeRunId(now: () => Date = () => new Date(), rand: () => string = () => randomBytes(3).toString("hex")): string {
  const iso = now().toISOString().replace(/[-:]/g, "").replace(/\..*$/, "Z");
  return `rep-${iso}-${rand()}`;
}

export function emptyProgress(): RunProgress {
  return { tasks: 0, sections: 0, units: 0, mapBatches: 0, reduceLevels: 0, claims: 0, sectionsCovered: 0, modelCalls: 0, rejectedClaims: 0 };
}

export function createRunManifest(input: {
  runId: string;
  snapshotId: string;
  provider: string | null;
  namespace: RunManifest["namespace"];
  execution: "inline" | "detached";
  now: () => Date;
}): RunManifest {
  const at = input.now().toISOString();
  return {
    schema: REPORT_RUN_SCHEMA,
    runId: input.runId,
    snapshotId: input.snapshotId,
    provider: input.provider,
    namespace: input.namespace,
    createdAt: at,
    updatedAt: at,
    phase: "queued",
    execution: input.execution,
    cancelRequestedAt: null,
    reportId: null,
    phases: [],
    progress: emptyProgress(),
    usage: tokenReading({ estimated: null, reason: "the run has not reached a phase that estimates tokens yet" }),
    error: null,
    durationMs: null,
  };
}

/** Write the manifest (atomic). The executor is its ONLY writer; cancellation is a separate fact. */
export function writeRun(root: string, run: RunManifest): { path: string } {
  const file = runFilePath(root, run.runId);
  writeJsonAtomic(file, { ...run, updatedAt: new Date().toISOString() });
  return { path: file };
}

function isRunManifest(value: unknown): value is RunManifest {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    rec.schema === REPORT_RUN_SCHEMA &&
    typeof rec.runId === "string" &&
    typeof rec.snapshotId === "string" &&
    typeof rec.phase === "string" &&
    ["queued", "running", "succeeded", "failed", "cancelled"].includes(rec.phase as string) &&
    Array.isArray(rec.phases)
  );
}

export function readRun(root: string, runId: string): RunRead {
  const file = runFilePath(root, runId);
  if (!fs.existsSync(file)) return { state: "absent", run: null, reason: `no run ${runId}` };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "unreadable", run: null, reason: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", run: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  if (!isRunManifest(parsed)) return { state: "unreadable", run: null, reason: `not a ${REPORT_RUN_SCHEMA} document` };
  if (parsed.runId !== runId) return { state: "unreadable", run: null, reason: `file names run ${parsed.runId}, not ${runId}` };
  return { state: "ok", run: parsed, reason: null };
}

/** Run ids under the workspace, newest first (by manifest createdAt when readable, else name). */
export function listRunIds(root: string): string[] {
  const dir = path.join(root, REPORT_LAYOUT.runsDir);
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names
    .filter((name) => name.startsWith("rep-"))
    .map((name) => {
      const read = readRun(root, name);
      return { name, at: read.state === "ok" && read.run ? read.run.createdAt : name };
    })
    .sort((a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : a.name < b.name ? 1 : -1))
    .map((x) => x.name);
}

export function latestRunId(root: string): string | null {
  return listRunIds(root)[0] ?? null;
}

// ── cancellation (a write-once FACT) ──────────────────────────────────────────────────────────

export interface CancelRecord {
  schema: "quay-report-cancel/v1";
  runId: string;
  requestedAt: string;
  reason: string;
}

export function requestCancel(root: string, runId: string, reason: string, now: () => Date = () => new Date()): { written: boolean; record: CancelRecord } {
  const file = cancelFilePath(root, runId);
  if (fs.existsSync(file)) {
    try {
      const existing = JSON.parse(fs.readFileSync(file, "utf8")) as CancelRecord;
      if (existing && existing.schema === "quay-report-cancel/v1") return { written: false, record: existing };
    } catch {
      // An unreadable cancel file is overwritten by this explicit request; the new fact is at least
      // well-formed. (The old bytes are not a fact this service can honour.)
    }
  }
  const record: CancelRecord = { schema: "quay-report-cancel/v1", runId, requestedAt: now().toISOString(), reason };
  writeJsonAtomic(file, record);
  return { written: true, record };
}

export function readCancel(root: string, runId: string): { state: CarrierState; record: CancelRecord | null; reason: string | null } {
  const file = cancelFilePath(root, runId);
  if (!fs.existsSync(file)) return { state: "absent", record: null, reason: null };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as CancelRecord;
    if (!parsed || parsed.schema !== "quay-report-cancel/v1") {
      return { state: "unreadable", record: null, reason: "not a quay-report-cancel/v1 document" };
    }
    return { state: "ok", record: parsed, reason: null };
  } catch (e) {
    return { state: "unreadable", record: null, reason: (e as Error).message };
  }
}

export function isCancelRequested(root: string, runId: string): boolean {
  return readCancel(root, runId).state === "ok";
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

// ── latest (a pointer to the most recent SUCCEEDED report, never to a failure) ──────────────

export function latestFilePath(root: string): string {
  return path.join(root, REPORT_LAYOUT.latestFile);
}

export function writeLatest(root: string, pointer: Omit<LatestPointer, "schema" | "updatedAt">, now: () => Date = () => new Date()): { path: string } {
  const value: LatestPointer = { schema: REPORT_LATEST_SCHEMA, ...pointer, updatedAt: now().toISOString() };
  const file = latestFilePath(root);
  writeJsonAtomic(file, value);
  return { path: file };
}

export function readLatest(root: string): { state: CarrierState; pointer: LatestPointer | null; reason: string | null } {
  const file = latestFilePath(root);
  if (!fs.existsSync(file)) return { state: "absent", pointer: null, reason: "no report has succeeded in this workspace yet" };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as LatestPointer;
    if (!parsed || parsed.schema !== REPORT_LATEST_SCHEMA || typeof parsed.runId !== "string") {
      return { state: "unreadable", pointer: null, reason: "not a quay-report-latest/v1 document" };
    }
    return { state: "ok", pointer: parsed, reason: null };
  } catch (e) {
    return { state: "unreadable", pointer: null, reason: (e as Error).message };
  }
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
  phases: RunPhaseRecord[];
  /** Independent readings, never folded into `phase`. */
  carriers: {
    run: CarrierState;
    report: CarrierState;
    cancel: CarrierState;
    latest: CarrierState;
  };
  /** A succeeded run whose report is present and intact. */
  reportReady: boolean;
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
    carriers: { run: read.state, report: report.state, cancel: cancel.state, latest: latest.state },
    reportReady,
    evaluated: run.phase !== "queued",
    reason: run.error,
  };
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
