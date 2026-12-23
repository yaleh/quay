// report-readings.ts — the read-only documents a report surface publishes: show / latest / validate.
//
// Split out of `report-service.ts` (routine finding `god-package-report-entity-dense-god-file`,
// 2026-12-21). These three readers never run a report and never write one: they read the immutable
// run, the report document and the goal carrier back, and say what state they are in.

import { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } from "../semantic/section-contract.ts";
import { createSemanticStore } from "../semantic/semantic-store.ts";
import type { TaskLike } from "../semantic/semantic-fingerprint.ts";
import { diffSnapshotToTasks, readFrozenSnapshot, type SnapshotDiff } from "./report-snapshot.ts";
import { verifyClaims, type CitationVerification } from "./report-map-reduce.ts";
import { readReport, type ReportDocument } from "./report-run-store.ts";
import { latestRunId, readRun } from "./run-store/run-manifest.ts";
import { readLatest } from "./run-store/latest-pointer.ts";
import type { ContractVersions, TokenReading } from "./run-store/types.ts";
import { notEvaluatedGoalStates, readGoalCarrier, readGoalStates } from "./report-goal-carrier.ts";
import type { GoalCarrierStates } from "./report-goal-carrier.ts";

// ── readings: status / show / latest / validate ──────────────────────────────────────────────

export interface ShowDocument {
  command: "report show";
  schema: "quay-report-show/v1";
  state: "ok" | "absent" | "not-ready" | "unreadable";
  evaluated: boolean;
  runId: string;
  report: ReportDocument | null;
  runPhase: string | null;
  /** The carrier's four run states for THIS run (AC-1006), read from the carrier itself. */
  goalStates: GoalCarrierStates;
  reason: string | null;
}

/** Read one run's report WITHOUT consulting the live store. Distinguishes 「no report because the
 *  run failed / is still queued」 from 「no such run」. */
export function showReport(root: string, runId: string | null): ShowDocument {
  const id = runId ?? readLatest(root).pointer?.runId ?? latestRunId(root);
  if (!id) return { command: "report show", schema: "quay-report-show/v1", state: "absent", evaluated: false, runId: "", report: null, runPhase: null, goalStates: readGoalStates(root, ""), reason: "no report run exists in this workspace" };
  const run = readRun(root, id);
  const report = readReport(root, id);
  // The ALREADY-READ report document is handed over: when the carrier does not describe this run,
  // `readGoalStates` derives the four states from this run's own artifacts and would otherwise
  // re-parse the same multi-MB report (task gap-report-latest-carrier-run-identity).
  const goalStates = readGoalStates(root, id, report.state === "ok" ? report.report : null);
  if (report.state === "ok" && report.report) {
    return { command: "report show", schema: "quay-report-show/v1", state: "ok", evaluated: true, runId: id, report: report.report, runPhase: run.state === "ok" ? run.run?.phase ?? null : null, goalStates, reason: null };
  }
  if (report.state === "unreadable") {
    return { command: "report show", schema: "quay-report-show/v1", state: "unreadable", evaluated: false, runId: id, report: null, runPhase: run.state === "ok" ? run.run?.phase ?? null : null, goalStates, reason: report.reason };
  }
  if (run.state === "absent") {
    return { command: "report show", schema: "quay-report-show/v1", state: "absent", evaluated: false, runId: id, report: null, runPhase: null, goalStates, reason: `no run ${id}` };
  }
  if (run.state === "unreadable") {
    return { command: "report show", schema: "quay-report-show/v1", state: "unreadable", evaluated: false, runId: id, report: null, runPhase: null, goalStates, reason: run.reason };
  }
  return {
    command: "report show",
    schema: "quay-report-show/v1",
    state: "not-ready",
    evaluated: false,
    runId: id,
    report: null,
    runPhase: run.run?.phase ?? null,
    goalStates,
    reason: run.run?.phase === "failed" ? `run failed: ${run.run.error ?? "unknown"}` : `run is ${run.run?.phase ?? "unknown"}; no report has been written`,
  };
}

export interface LatestDocument {
  command: "report latest";
  schema: "quay-report-latest/v1";
  state: "ok" | "absent" | "unreadable";
  evaluated: boolean;
  pointer: { runId: string; reportId: string; snapshotId: string; updatedAt: string } | null;
  summary: {
    runId: string;
    reportId: string;
    snapshotId: string;
    generatedAt: string;
    frozenAt: string;
    tasks: number;
    sections: number;
    hit: number;
    miss: number;
    deferred: number;
    claims: number;
    usage: TokenReading;
    /** HOW the report was synthesised, and what it cost: a deterministic report can never be read
     *  as Claude synthesis (AC3). `null` ⇔ the report predates the field. */
    synthesis: ReportDocument["modelSynthesis"] | null;
    /** `current` | `stale` when the live store was supplied; `unknown` when it was not read. */
    freshness: "current" | "stale" | "unknown";
    changed: number;
    added: number;
    removed: number;
  } | null;
  /** The carrier's four run states for the run this document resolves (AC-1006). */
  goalStates: GoalCarrierStates;
  reason: string | null;
}

/** The most recent SUCCEEDED report + its freshness against the live store (if supplied). */
export function latestReport(root: string, currentTasks?: readonly TaskLike[] | null): LatestDocument {
  const latest = readLatest(root);
  if (latest.state === "absent") {
    return { command: "report latest", schema: "quay-report-latest/v1", state: "absent", evaluated: false, pointer: null, summary: null, goalStates: readGoalStates(root, ""), reason: latest.reason };
  }
  if (latest.state === "unreadable" || !latest.pointer) {
    return { command: "report latest", schema: "quay-report-latest/v1", state: "unreadable", evaluated: false, pointer: null, summary: null, goalStates: readGoalStates(root, ""), reason: latest.reason };
  }
  const report = readReport(root, latest.pointer.runId);
  // Read FIRST, then derive: the four states of the run the POINTER names are read from that run's
  // own manifest + this very document when the carrier describes another (refresh) run.
  const goalStates = readGoalStates(root, latest.pointer.runId, report.state === "ok" ? report.report : null);
  if (report.state !== "ok" || !report.report) {
    return { command: "report latest", schema: "quay-report-latest/v1", state: "unreadable", evaluated: false, pointer: latest.pointer, summary: null, goalStates, reason: `latest names run ${latest.pointer.runId}, whose report is ${report.state}: ${report.reason ?? ""}` };
  }
  const doc = report.report;
  let freshness: "current" | "stale" | "unknown" = "unknown";
  let changed = 0;
  let added = 0;
  let removed = 0;
  if (currentTasks) {
    const snapshotRead = readFrozenSnapshot(root, doc.snapshotId);
    if (snapshotRead.state === "ok" && snapshotRead.snapshot) {
      const diff = diffSnapshotToTasks(snapshotRead.snapshot, currentTasks);
      freshness = diff.state;
      changed = diff.changed.length;
      added = diff.addedTaskIds.length;
      removed = diff.removedTaskIds.length;
    }
  }
  return {
    command: "report latest",
    schema: "quay-report-latest/v1",
    state: "ok",
    evaluated: true,
    pointer: latest.pointer,
    summary: {
      runId: doc.runId,
      reportId: doc.reportId,
      snapshotId: doc.snapshotId,
      generatedAt: doc.generatedAt,
      frozenAt: doc.frozenAt,
      tasks: doc.coverage.tasks,
      sections: doc.coverage.sections,
      hit: doc.coverage.hit,
      miss: doc.coverage.miss,
      deferred: doc.coverage.deferred,
      claims: doc.claims.length,
      usage: doc.usage,
      synthesis: doc.modelSynthesis ?? null,
      freshness,
      changed,
      added,
      removed,
    },
    goalStates,
    reason: freshness === "unknown" ? "the live store was not supplied, so freshness could not be evaluated" : null,
  };
}

export interface ValidateDocument {
  command: "report validate";
  schema: "quay-report-validate/v1";
  runId: string;
  state: "ok" | "absent" | "unreadable";
  evaluated: boolean;
  /** Independent booleans — none of them is folded into another. */
  present: boolean;
  intact: boolean;
  snapshot: { state: "ok" | "absent" | "unreadable"; id: string; matchesReport: boolean; reason: string | null };
  citations: CitationVerification;
  versions: { report: ContractVersions | null; current: ContractVersions; consistent: boolean };
  freshness: { state: "current" | "stale" | "unknown"; diff: SnapshotDiff | null };
  /** The report's own synthesis reading, re-read from the immutable document. `null` ⇔ the report
   *  predates the field (⛔ not 「deterministic」 — that would be an invented reading). */
  synthesis: ReportDocument["modelSynthesis"] | null;
  /** The carrier's four run states for this run (AC-1006). */
  goalStates: GoalCarrierStates;
  reason: string | null;
}

/** Validate a written report against the code's CURRENT contract and (when supplied) the live
 *  store. An old report is never rewritten — it is reported `stale`, which is a reading. */
export function validateReport(root: string, options: { runId?: string | null; currentTasks?: readonly TaskLike[] | null; store?: ReturnType<typeof createSemanticStore> }): ValidateDocument {
  const id = options.runId ?? readLatest(root).pointer?.runId ?? latestRunId(root);
  // `promptSchema` here is the extraction plane's OWN namespace constant (task
  // gap-meta-extraction-prompt-schema): the extraction service / routine / warmup cache objects under
  // `EXTRACTION_PROMPT_SCHEMA` (re-exported as `TASK_SEMANTIC_PROMPT_SCHEMA`), so a report built from
  // the production cache satisfies this arm. While two literals named the same schema,
  // `versionsConsistent` was permanently false for every real report.
  const current: ContractVersions = {
    canonicalizationVersion: CANONICALIZATION_VERSION,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
  };
  if (!id) {
    return {
      command: "report validate",
      schema: "quay-report-validate/v1",
      runId: "",
      state: "absent",
      evaluated: false,
      present: false,
      intact: false,
      snapshot: { state: "absent", id: "", matchesReport: false, reason: "no run" },
      citations: { checked: 0, valid: 0, invalid: [], evaluated: false, reason: "no report" },
      versions: { report: null, current, consistent: false },
      freshness: { state: "unknown", diff: null },
      synthesis: null,
      goalStates: readGoalStates(root, ""),
      reason: "no report run exists in this workspace",
    };
  }
  const read = readReport(root, id);
  if (read.state !== "ok" || !read.report) {
    return {
      command: "report validate",
      schema: "quay-report-validate/v1",
      runId: id,
      state: read.state === "absent" ? "absent" : "unreadable",
      evaluated: false,
      present: false,
      intact: false,
      snapshot: { state: "absent", id: "", matchesReport: false, reason: "no report" },
      citations: { checked: 0, valid: 0, invalid: [], evaluated: false, reason: read.reason },
      versions: { report: null, current, consistent: false },
      freshness: { state: "unknown", diff: null },
      synthesis: null,
      goalStates: readGoalStates(root, id),
      reason: read.reason,
    };
  }
  const report = read.report;
  const snapshotRead = readFrozenSnapshot(root, report.snapshotId);
  const snapshot = {
    state: snapshotRead.state,
    id: report.snapshotId,
    matchesReport: snapshotRead.state === "ok" && snapshotRead.snapshot?.snapshotId === report.snapshotId,
    reason: snapshotRead.reason,
  };
  const citations: CitationVerification =
    snapshotRead.state === "ok" && snapshotRead.snapshot
      ? verifyClaims(report.items, {
          snapshot: snapshotRead.snapshot,
          root,
          servedModel: report.namespace.servedModel,
          promptSchema: report.namespace.promptSchema,
          extractionContract: report.namespace.extractionContract,
          canonicalizationVersion: report.namespace.canonicalizationVersion,
          ...(options.store ? { store: options.store } : {}),
        })
      : { checked: 0, valid: 0, invalid: [], evaluated: false, reason: `the frozen snapshot ${report.snapshotId} is ${snapshotRead.state}: citations cannot be re-derived without it` };
  const versionsConsistent =
    report.contract.canonicalizationVersion === current.canonicalizationVersion &&
    report.contract.extractionContract === current.extractionContract &&
    report.contract.promptSchema === current.promptSchema &&
    report.namespace.promptSchema === report.contract.promptSchema &&
    report.namespace.canonicalizationVersion === report.contract.canonicalizationVersion &&
    report.namespace.extractionContract === report.contract.extractionContract;
  let diff: SnapshotDiff | null = null;
  let freshness: "current" | "stale" | "unknown" = "unknown";
  if (options.currentTasks && snapshotRead.state === "ok" && snapshotRead.snapshot) {
    diff = diffSnapshotToTasks(snapshotRead.snapshot, options.currentTasks);
    freshness = diff.state;
  }
  const evaluated =
    read.intact &&
    snapshot.matchesReport &&
    citations.evaluated &&
    citations.invalid.length === 0 &&
    versionsConsistent &&
    freshness !== "unknown";
  const reason = !read.intact
    ? "the report content does not hash to its reportId"
    : !snapshot.matchesReport
      ? `the frozen snapshot ${report.snapshotId} is ${snapshotRead.state}`
      : !citations.evaluated
        ? citations.reason
        : citations.invalid.length > 0
          ? `${citations.invalid.length} citation(s) do not resolve`
          : !versionsConsistent
            ? "the report was built under a different contract version than this code"
            : freshness === "unknown"
              ? "the live store was not supplied, so freshness could not be evaluated"
              : null;
  return {
    command: "report validate",
    schema: "quay-report-validate/v1",
    runId: id,
    state: "ok",
    evaluated,
    present: true,
    intact: read.intact,
    snapshot,
    citations,
    versions: { report: report.contract, current, consistent: versionsConsistent },
    freshness: { state: freshness, diff },
    synthesis: report.modelSynthesis ?? null,
    goalStates: readGoalStates(root, id, read.report),
    reason,
  };
}
