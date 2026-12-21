// report-service.ts — the orchestration of ONE full-history report run
// (task gap-quay-full-history-report-generation, GOAL-920 S3).
//
// ── THE PHASES, AND WHAT EACH ONE IS ALLOWED TO READ ─────────────────────────────────────────
//   freeze   read the WHOLE task store ONCE through the Provider ABI → immutable snapshot
//   scan     scan the FROZEN bodies, build section rows/units, ask the extraction cache
//   plan     CJK-aware map/reduce budget plan over those units (no model)
//   map      deterministic aggregation, or the injected model seam, per planned batch
//   reduce   the planned reduce levels (each consumes the PREVIOUS level's output only)
//   verify   re-derive every citation from the frozen snapshot + store
//   write    persist the immutable report, THEN move the `latest` pointer only if the report
//            passes `assessLatestEligibility` (AC-1004), then the run's terminal state
//
// No phase after `freeze` reads the live store. That is the mechanical guarantee behind 「task
// changes during generation cannot produce a mixed-instant report」: the store is read exactly once.
//
// ── FAILURE, CANCELLATION, AND 「NO ACTUAL TOKENS」 ARE THREE DIFFERENT READINGS ───────────────
//   · failed     — a phase threw; `error` names it; NO report is written; `latest` is untouched.
//   · cancelled  — a `cancel.json` fact was observed at a phase boundary; NO report is written.
//   · tokens.unavailable — the run made no model calls (deterministic map/reduce) or the launcher
//                  reported no usage. `actual` is null and `unavailable` is true; it is NOT 0 and
//                  it is NOT a failure. A succeeded run can carry `unavailable` usage.
//
// ── WHY THE NAMESPACE IS RESOLVED, NOT ASSUMED ────────────────────────────────────────────────
// An extraction object is keyed by (canonicalization, extraction contract, prompt schema, served
// model). Reading the cache under a different namespace yields 100% misses while LOOKING like a
// working cache — the exact 「读不懂 ⇒ 伪装成空」 shape. The namespace is therefore detected from
// the objects themselves when unambiguous, accepted explicitly when overridden, and REFUSED as
// `ambiguous` when the cache holds more than one namespace and the caller did not choose one.

import { CANONICALIZATION_VERSION, EXTRACTION_CONTRACT_VERSION, EXTRACTION_PROMPT_SCHEMA } from "../semantic/section-contract.ts";
import { MODEL_NAMESPACE_UNASSIGNED, buildTaskSemanticKeys, stableStringify, workspaceScopeFor } from "../semantic/semantic-fingerprint.ts";
import { semanticIdentity } from "../semantic/task-semantic-service.ts";
import { createSemanticStore } from "../semantic/semantic-store.ts";
import type { TaskLike } from "../semantic/semantic-fingerprint.ts";
// The warmup carriers live in the shared leaf BELOW both `cli/` and `report/`
// (`core/semantic-warmup-carriers.ts`); this service only READS them. Importing the readers (rather
// than re-implementing the snapshot/journal shapes here) is what keeps 「which sections did the
// warmup freeze」 a single definition (硬规则 5b). ⛔ Never import `../cli/semantic-warmup.ts` from
// here — that edge closed an 11-directory module cycle (routine `architecture-analysis` finding
// `directory-cycle-src-root-report-cli-11-dirs`).
import {
  foldWarmupJournal,
  listProjectsRunIds,
  listWarmupRunIds,
  readProjectsRun,
  readWarmupRun,
  readWarmupSnapshot,
} from "../core/semantic-warmup-carriers.ts";
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import { diffSnapshotToTasks, freezeTaskReading, readFrozenSnapshot, writeFrozenSnapshot, sha256Hex, REPORT_LAYOUT, type FrozenSnapshot, type SnapshotDiff, type SnapshotReadState } from "./report-snapshot.ts";
import { planMapReduce, type MapReducePlan, type PlannerBudget } from "./report-planner.ts";
import {
  buildPreviewUnits,
  buildReportUnits,
  deterministicExecute,
  executeWithModel,
  REPORT_CANCELLED_MESSAGE,
  verifyClaims,
  type BuiltUnits,
  type CitationVerification,
  type ModelCall,
  type PreviewCause,
  type PreviewCoverage,
  type ReportCoverage,
  type ReportItem,
  type ReportTaskRow,
  type SectionItem,
} from "./report-map-reduce.ts";
import {
  assessLatestEligibility,
  computePreviewRevisionId,
  createRunManifest,
  computeReportId,
  DETERMINISTIC_SYNTHESIS,
  danglingStartedPhase,
  emptyProgress,
  executorAlive,
  isCancelRequested,
  latestPreview,
  latestRunId,
  listPreviewRevisionIds,
  makeRunId,
  readLatest,
  readPreview,
  readReport,
  readRun,
  REPORT_PREVIEW_SCHEMA,
  resumedFromPhaseOf,
  RUN_STEPS,
  tokenReading,
  writeLatest,
  writePreview,
  writeReport,
  writeRun,
  type ContractVersions,
  type ModelCallRecord,
  type PreviewCitationReading,
  type PreviewState,
  type ReportDocument,
  type ReportPreviewDocument,
  type RunManifest,
  type RunProgress,
  type RunRecovery,
  type RunStep,
  type SynthesisPlan,
  type TokenReading,
} from "./report-run-store.ts";
import { createReportModelCall, resolveReportModelHostArgv } from "./report-model-call.ts";
import { REPORT_MAP_REDUCE_JOB, REPORT_SYNTHESIZER_ROLE } from "../core/profile-roles.ts";

export const REPORT_HISTORY_COMMAND = "report run";

/** The extraction namespace a report run reads the cache under. */
export interface ExtractionNamespace {
  servedModel: string;
  promptSchema: string;
  extractionContract: string;
  canonicalizationVersion: string;
}

export interface NamespacePairReading extends ExtractionNamespace {
  objects: number;
}

export interface NamespaceResolution {
  /** `explicit` (the caller chose) / `detected` (exactly one in the cache) / `empty` (no objects;
   *  the S1 defaults are used) / `ambiguous` (more than one; a caller must choose) / `unreadable`. */
  state: "explicit" | "detected" | "empty" | "ambiguous" | "unreadable";
  namespace: ExtractionNamespace;
  pairs: NamespacePairReading[];
  reason: string | null;
}

/**
 * Resolve which extraction namespace this workspace's cache was written under.
 *
 * `requested` fields override the detected ones one by one (so a caller can pin only served model).
 * More than one namespace and no matching explicit choice ⇒ `ambiguous` — the run refuses rather
 * than silently mixing objects from two contracts in one report.
 */
export function resolveExtractionNamespace(
  root: string,
  requested?: Partial<Pick<ExtractionNamespace, "servedModel" | "promptSchema" | "extractionContract" | "canonicalizationVersion">>,
): NamespaceResolution {
  const scope = workspaceScopeFor(root);
  const defaults: ExtractionNamespace = {
    servedModel: MODEL_NAMESPACE_UNASSIGNED,
    promptSchema: EXTRACTION_PROMPT_SCHEMA,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
  const store = createSemanticStore({ root, scope });
  const rebuilt = store.rebuildIndex({ dryRun: true });
  if (rebuilt.rejectedCorrupt > 0 && rebuilt.objectCount === 0) {
    return { state: "unreadable", namespace: { ...defaults, ...clean(requested) }, pairs: [], reason: "every extraction object in the cache is corrupt; the namespace cannot be read" };
  }
  const byPair = new Map<string, NamespacePairReading>();
  for (const entry of rebuilt.index.entries) {
    const object = store.readObject(entry.objectId);
    if (!object) continue;
    const pair: NamespacePairReading = {
      servedModel: object.servedModel,
      promptSchema: object.promptSchema,
      extractionContract: object.extractionContract,
      canonicalizationVersion: object.canonicalizationVersion,
      objects: 0,
    };
    const key = `${pair.servedModel}\u0000${pair.promptSchema}\u0000${pair.extractionContract}\u0000${pair.canonicalizationVersion}`;
    const prev = byPair.get(key);
    if (prev) prev.objects += 1;
    else byPair.set(key, { ...pair, objects: 1 });
  }
  const pairs = [...byPair.values()].sort((a, b) => b.objects - a.objects);
  const chosen = clean(requested);
  if (Object.keys(chosen).length > 0) {
    const base = pairs.length === 1 ? stripCount(pairs[0]) : defaults;
    return { state: "explicit", namespace: { ...base, ...chosen }, pairs, reason: null };
  }
  if (pairs.length === 0) return { state: "empty", namespace: defaults, pairs, reason: null };
  if (pairs.length === 1) return { state: "detected", namespace: stripCount(pairs[0]), pairs, reason: null };
  return {
    state: "ambiguous",
    namespace: defaults,
    pairs,
    reason: `the cache holds ${pairs.length} extraction namespaces (${pairs.map((p) => `${p.servedModel}/${p.promptSchema}`).join(", ")}) — pass --model and --prompt-schema to choose one; a report never mixes namespaces`,
  };
}

function clean(requested?: Partial<ExtractionNamespace>): Partial<ExtractionNamespace> {
  const out: Partial<ExtractionNamespace> = {};
  if (!requested) return out;
  for (const key of ["servedModel", "promptSchema", "extractionContract", "canonicalizationVersion"] as const) {
    const value = requested[key];
    if (typeof value === "string" && value.trim() !== "") out[key] = value.trim();
  }
  return out;
}

function stripCount(pair: NamespacePairReading): ExtractionNamespace {
  const { objects: _objects, ...rest } = pair;
  return rest;
}

export interface PrepareRunOptions {
  root: string;
  tasks: TaskLike[];
  malformed?: Array<{ file: string; error: string }>;
  provider: string | null;
  namespace: ExtractionNamespace;
  execution?: "inline" | "detached";
  runId?: string;
  now?: () => Date;
  /** HOW this run synthesises. Omitted ⇒ deterministic (zero model calls). Recorded on the manifest
   *  so the detached child executes under the SAME plan the caller asked for. */
  synthesis?: SynthesisPlan;
}

export interface PreparedRun {
  run: RunManifest;
  snapshot: FrozenSnapshot;
  runId: string;
}

/** Freeze the store ONCE and persist the run in `queued` — the step every execution path shares. */
export function prepareReportRun(options: PrepareRunOptions): PreparedRun {
  const now = options.now ?? (() => new Date());
  const snapshot = freezeTaskReading(
    { tasks: options.tasks, malformed: options.malformed, provider: options.provider },
    { root: options.root, now },
  );
  writeFrozenSnapshot(options.root, snapshot);
  const runId = options.runId ?? makeRunId(now);
  const run = createRunManifest({
    runId,
    snapshotId: snapshot.snapshotId,
    provider: options.provider,
    namespace: options.namespace,
    execution: options.execution ?? "inline",
    now,
    synthesis: options.synthesis ?? DETERMINISTIC_SYNTHESIS,
  });
  writeRun(options.root, run);
  return { run, snapshot, runId };
}

export interface ExecuteRunOptions {
  root: string;
  runId: string;
  now?: () => Date;
  /** The model seam. Omitted ⇒ the run executes the synthesis plan recorded on its manifest
   *  (`model` ⇒ the production Claude launcher adapter; `deterministic` ⇒ zero model calls). */
  call?: ModelCall;
  /** Test seam; defaults to the workspace's own cancel carrier. */
  cancelCheck?: () => boolean;
  budget?: Partial<PlannerBudget>;
  /** Test seam: fail after this phase (the failure path is then a real run, not a mock). */
  failAt?: RunStep;
  /** Existing store seam (tests). */
  store?: ReturnType<typeof createSemanticStore>;
  /** Per-call in-flight cap for the model path (default 4; the manifest's limits win when present). */
  concurrency?: number;
  /** Test seam: the adapter's spawn (the replay tests inject a canned one — ⛔ no test spawns a
   *  model). Omitted ⇒ the production `spawnReportModelHost`. */
  spawn?: ReportModelSpawn | null;
  /** Test seam: the adapter's retry backoff (no test waits on wall clock). */
  sleep?: ((ms: number) => Promise<void>) | null;
  /** Test seam: the host argv prefix. Omitted ⇒ the PRODUCTION resolution
   *  (`resolveReportModelHostArgv`). `null` ⇒ predictably unavailable (the negative arm). */
  hostArgv?: string[] | null;
  /** The CADENCE of the producer that triggered this run, in minutes — recorded on the AC-989
   *  carrier as `refreshIntervalMinutes`. Omitted/null ⇒ the carrier declares `null`, because a run
   *  nobody scheduled is not a cadence: AC-991 refuses to read such a carrier as live evidence
   *  (`goals/AC-991-*`), which is exactly the difference between 「a file exists」 and 「a mechanism
   *  keeps it current」. The value comes from the CALLER that knows the schedule (the report-refresh
   *  routine passes its own interval); the service never invents one. */
  refreshIntervalMinutes?: number | null;
}

export type ReportModelSpawn = NonNullable<Parameters<typeof createReportModelCall>[0]["spawn"]>;

export interface ExecuteRunResult {
  run: RunManifest;
  report: ReportDocument | null;
  error: string | null;
  cancelled: boolean;
}

/** Thrown internally when a cancel fact is observed; the run is then finalised as cancelled. */
class ReportCancelled extends Error {}

/**
 * THE PRODUCER'S CHECKPOINT SEAM (task gap-ac1009-report-run-recovery-production-carrier).
 *
 * The standing producer must execute every round as TWO processes: a first segment that reaches a
 * named phase's START, persists the `started` record + the executor pid, and EXITS; then the
 * recovery entry resumes the run to `succeeded`. `map` is the documented checkpoint because it is
 * the first phase that is expensive in BOTH synthesis paths (deterministic aggregation and the
 * model map/reduce), so the interrupted shape is the same for either.
 *
 * A helper process that EXITS at a checkpoint models the interruption structurally (its pid is
 * really gone), and a drill can instead hold the checkpoint open and be `kill -9`'d. ⛔ This is not
 * a test-only branch that production never takes: the producer below sets it on every round.
 */
export const REPORT_CHECKPOINT_PHASE_ENV = "QUAY_REPORT_CHECKPOINT_PHASE";
export const REPORT_CHECKPOINT_PAUSE_ENV = "QUAY_REPORT_CHECKPOINT_PAUSE_MS";
export const DEFAULT_REPORT_CHECKPOINT_PHASE: RunStep = "map";

/**
 * WHY A RUN'S WRITE PHASE DID NOT INSTALL THE PRODUCTION CARRIER (AC-1009).
 *
 * The carrier is installed only by an execution that RESUMED an interrupted run — i.e. one whose
 * persisted manifest carries a `recovery` record. Exported so the reason a carrier was NOT written
 * is the same string in the manifest, in the write phase's note and in the witness test; a named
 * reason that only exists in a comment is not a reading (硬规则 3b).
 */
export const CARRIER_INSTALL_GATE_REASON =
  "the production carrier is installed only by an execution that resumed an interrupted run (this run's manifest carries recovery:null)";

class ReportCheckpointStop extends Error {
  readonly step: RunStep;
  constructor(step: RunStep) {
    super(`checkpoint: stopped at the ${step} phase start (the run is left running; the recovery entry is the next step)`);
    this.step = step;
  }
}

const TERMINAL_PHASES = new Set<RunManifest["phase"]>(["succeeded", "failed", "cancelled"]);

function phaseTokens(kind: "none" | "estimate" | "model", estimated: number | null, actual: number | null, reason: string): TokenReading {
  if (kind === "model") return tokenReading({ actual, estimated, reason });
  return tokenReading({ actual: null, estimated: kind === "estimate" ? estimated : null, reason });
}

function estimatedTokensOf(plan: MapReducePlan): number {
  return plan.totals.mapInputTokens + plan.totals.reservedOutputTokens + plan.reduce.levels.reduce((sum, l) => sum + l.inputTokens, 0);
}

/**
 * Execute a prepared run over its FROZEN snapshot.
 *
 * Returns the terminal manifest; a failure/cancel is a returned reading (`phase`, `error`), not a
 * thrown exception, so `report status` and the CLI exit code agree about what happened.
 */
export async function executeReportRun(options: ExecuteRunOptions): Promise<ExecuteRunResult> {
  const root = options.root;
  const now = options.now ?? (() => new Date());
  const read = readRun(root, options.runId);
  if (read.state !== "ok" || !read.run) {
    return {
      run: createRunManifest({ runId: options.runId, snapshotId: "", provider: null, namespace: resolveExtractionNamespace(root).namespace, execution: "inline", now }),
      report: null,
      error: `run ${options.runId} could not be read (${read.reason ?? read.state})`,
      cancelled: false,
    };
  }
  const run = read.run;
  if (TERMINAL_PHASES.has(run.phase)) {
    const existing = readReport(root, run.runId);
    return { run, report: existing.report, error: run.error, cancelled: run.phase === "cancelled" };
  }
  // A RUNNING run whose executor is still alive is OWNED by that executor: a second writer would
  // race the manifest (one would erase the other's phase records). Refuse by name — ⛔ never return
  // a shape that could be read as 「this run succeeded」.
  if (run.phase === "running") {
    const liveness = executorAlive(run.executorPid, run.runId);
    if (liveness.alive && liveness.pid !== process.pid) {
      return {
        run,
        report: readReport(root, run.runId).report,
        error: `executor-alive: pid ${liveness.pid} still owns run ${run.runId} (${liveness.reason ?? "a live executor"})`,
        cancelled: false,
      };
    }
  }
  // ── THE EXECUTION START ────────────────────────────────────────────────────────────────────
  // A run entering as `phase:"running"` was interrupted (its session is not terminal). The recovery
  // fact is derived from the manifest that is ON DISK (the dangling started record names the phase
  // it died in); ⛔ never from this process's intent. `executionAttempts` and the executor pid are
  // persisted BEFORE any phase runs, so a kill at any later point leaves a resolvable state.
  const resuming = run.phase === "running";
  const resumedFromPhase: RunStep | null = resuming ? resumedFromPhaseOf(run) : null;
  const resumeIndex = resumedFromPhase ? RUN_STEPS.indexOf(resumedFromPhase) : -1;
  run.executionAttempts = (run.executionAttempts ?? 1) + 1;
  run.executorPid = process.pid;
  if (typeof options.refreshIntervalMinutes === "number" && Number.isFinite(options.refreshIntervalMinutes)) {
    run.refreshIntervalMinutes = options.refreshIntervalMinutes;
  }
  if (resuming && resumedFromPhase) {
    run.recovery = {
      state: "recovered",
      attempts: run.executionAttempts,
      resumedFromPhase,
      recoveredAt: now().toISOString(),
      interruptedAt: danglingStartedPhase(run)?.at ?? null,
    };
  }
  run.phase = "running";
  run.updatedAt = now().toISOString();
  writeRun(root, run);
  const snapshotRead = readFrozenSnapshot(root, run.snapshotId);
  if (snapshotRead.state !== "ok" || !snapshotRead.snapshot) {
    return finalise(root, run, "failed", { now, error: `frozen snapshot ${run.snapshotId} is ${snapshotRead.state}: ${snapshotRead.reason ?? ""}`, report: null, cancelled: false });
  }
  const snapshot = snapshotRead.snapshot;
  const cancelCheck = options.cancelCheck ?? (() => isCancelRequested(root, run.runId));
  const startedAll = Date.now();
  const versions: ContractVersions = {
    canonicalizationVersion: run.namespace.canonicalizationVersion,
    extractionContract: run.namespace.extractionContract,
    promptSchema: run.namespace.promptSchema,
  };
  // A phase is RECORDED (as a started/completed pair) when it is at or after the resumed phase.
  // Phases before it were already completed by the interrupted execution and are recomputed only as
  // in-memory prerequisites (freeze/scan/plan). `map`/`reduce` are the exception: resuming at a
  // LATER phase still needs their outputs, so re-executing them records an attempt+1 with the reason.
  const recordsPhase = (step: RunStep): boolean => {
    if (!resuming) return true;
    if (RUN_STEPS.indexOf(step) >= resumeIndex) return true;
    return step === "map" || step === "reduce";
  };
  const isRedoPrerequisite = (step: RunStep): boolean =>
    resuming && RUN_STEPS.indexOf(step) < resumeIndex && (step === "map" || step === "reduce");
  let recordedStart = startedAll;
  const begin = (step: RunStep): number | null => {
    if (!recordsPhase(step)) return null;
    const at = now();
    // DISTINCT attempts already recorded for this phase (a started+completed pair is ONE attempt).
    const attempt = new Set(run.phases.filter((p) => p.phase === step).map((p) => p.attempt)).size + 1;
    const why = isRedoPrerequisite(step) ? ` (re-executed as an in-memory prerequisite for resuming at ${resumedFromPhase ?? "?"})` : "";
    run.phases.push({
      phase: step,
      attempt,
      at: at.toISOString(),
      wallMs: 0,
      tokens: tokenReading({ actual: null, reason: `${step} phase started${why}; no reading yet` }),
      versions,
      note: `${step} phase started${why}`,
      status: "started",
    });
    run.updatedAt = at.toISOString();
    writeRun(root, run);
    recordedStart = Date.now();
    return attempt;
  };
  const finish = (step: RunStep, attempt: number | null, tokens: TokenReading, note: string | null): void => {
    if (attempt === null) return;
    const at = now();
    const why = isRedoPrerequisite(step) ? ` — re-executed as an in-memory prerequisite for resuming at ${resumedFromPhase ?? "?"}` : "";
    run.phases.push({
      phase: step,
      attempt,
      at: at.toISOString(),
      wallMs: Date.now() - recordedStart,
      tokens,
      versions,
      note: note === null ? null : `${note}${why}`,
      status: "completed",
    });
    run.updatedAt = at.toISOString();
    writeRun(root, run);
  };
  const checkpoint = (step: RunStep): void => {
    if (process.env[REPORT_CHECKPOINT_PHASE_ENV] !== step) return;
    const pause = Number(process.env[REPORT_CHECKPOINT_PAUSE_ENV] ?? "");
    if (Number.isFinite(pause) && pause > 0) {
      // Hold the started record open with the executor genuinely alive (a drill can kill -9 it).
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, pause);
      return;
    }
    throw new ReportCheckpointStop(step);
  };
  const checkCancel = (): void => {
    if (cancelCheck()) throw new ReportCancelled("a cancellation request was observed at a phase boundary");
  };

  try {
    checkCancel();
    const freezeAttempt = begin("freeze");
    finish("freeze", freezeAttempt, phaseTokens("none", null, null, "a store read and an immutable snapshot write; no model call"), `snapshot ${snapshot.snapshotId} froze ${snapshot.taskCount} task(s)`);
    if (options.failAt === "freeze") throw new Error("injected failure at freeze (test seam)");

    checkCancel();
    const scanAttempt = begin("scan");
    const built: BuiltUnits = buildReportUnits({
      root,
      snapshot,
      servedModel: run.namespace.servedModel,
      promptSchema: run.namespace.promptSchema,
      extractionContract: run.namespace.extractionContract,
      canonicalizationVersion: run.namespace.canonicalizationVersion,
      ...(options.store ? { store: options.store } : {}),
    });
    // Preserve the accumulated ledger on a RESUMED execution: the interrupted attempt's model calls
    // and reuse count are history, not scratch state (overwriting them would make a recovered run
    // read as if it had done no work). Fresh runs start from the empty reading.
    run.progress = {
      ...(resuming ? run.progress : emptyProgress()),
      tasks: built.coverage.tasks,
      sections: built.coverage.sections,
      units: built.units.length,
      sectionsCovered: built.coverage.sections,
    };
    finish("scan", scanAttempt, phaseTokens("none", null, null, "a cache lookup per canonical section; no model call"), `${built.coverage.sections} section(s): hit=${built.coverage.hit} miss=${built.coverage.miss} deferred=${built.coverage.deferred} tombstoned=${built.coverage.tombstoned} dangling=${built.coverage.dangling}`);
    if (options.failAt === "scan") throw new Error("injected failure at scan (test seam)");

    checkCancel();
    const planAttempt = begin("plan");
    const plan = planMapReduce(built.units, options.budget);
    const estimated = estimatedTokensOf(plan);
    run.progress.mapBatches = plan.batches.length;
    run.progress.reduceLevels = plan.reduce.levels.length;
    finish("plan", planAttempt, phaseTokens("estimate", estimated, null, "the planner's reservation; no model call"), `units=${plan.units} chunks=${plan.chunks.length} splits=${plan.splits.length} batches=${plan.batches.length} reduceDepth=${plan.reduce.depth} fits=${plan.evaluated}`);
    if (options.failAt === "plan") throw new Error("injected failure at plan (test seam)");
    if (!plan.evaluated) {
      // A plan that cannot fit is NOT a report with a silently cut tail: the run fails by name.
      throw new Error(`the map/reduce plan does not fit: ${plan.reason ?? "unknown"}`);
    }

    checkCancel();
    const unitById = new Map(built.units.map((u) => [u.unitId, u]));
    let items: ReportItem[];
    let claims: ReportItem[];
    let sections: SectionItem[];
    let reduceLevels: Array<{ level: number; itemId: string; inputs: string[]; inputClaims: number; outputClaims: number }>;
    let rejected = 0;
    let usage: TokenReading;
    // ── WHICH SYNTHESIS PATH RUNS IS THE MANIFEST'S DECISION, NOT A DEFAULT ────────────────────
    // `run.synthesis` was frozen at prepare time (and is what a detached child inherits). A caller
    // that injects its own seam (`options.call`) overrides it for replay tests and for callers that
    // own a launcher. Otherwise a `model` plan gets THIS module's production adapter — the gap this
    // task closes: before it, `options.call` was the ONLY model entry and no production caller ever
    // passed one, so every real report was `modelCalls=0`.
    const synthesisPlan: SynthesisPlan = run.synthesis ?? DETERMINISTIC_SYNTHESIS;
    const wantModel = Boolean(options.call) || synthesisPlan.source === "model";
    // ── A MODEL RUN THAT CANNOT NAME ITS ROLE FAILS CLOSED, BY NAME (GOAL-923 S2) ──────────────
    // The role is WHO the launcher is invoked as. Before this guard the adapter filled a missing
    // role with `task-worker` — silently borrowing the TASK-EXECUTION profile for a synthesis job,
    // which is exactly the provenance the report could not state. Now: a `source:"model"` plan must
    // carry the role it wants, and a plan that lost it stops the run with a named error instead of
    // running under someone else's identity. An INJECTED seam (`options.call`) resolves no profile
    // at all, so it neither needs nor is judged by this guard.
    if (!options.call && synthesisPlan.source === "model" && (synthesisPlan.role === null || String(synthesisPlan.role).trim() === "")) {
      throw new Error(
        `ROLE_UNDECLARED: the report map/reduce job "${REPORT_MAP_REDUCE_JOB}" has no profile role declared on its synthesis plan (role=${JSON.stringify(synthesisPlan.role ?? null)}) — refusing to fall back to a shared default profile; name the role (e.g. "${REPORT_SYNTHESIZER_ROLE}") when the model run is prepared`,
      );
    }
    let modelCall: ModelCall | null = options.call ?? null;
    if (!modelCall) {
      const host = options.hostArgv !== undefined ? { argv: options.hostArgv, reason: options.hostArgv === null ? "the report model host is not available (explicit null)" : null } : resolveReportModelHostArgv();
      // A record is flushed to the manifest IMMEDIATELY when it is a failure/reuse (the two states a
      // resume reader needs) and every 20 ok-records (so a long run does not rewrite a growing
      // manifest thousands of times). Phase boundaries always flush.
      let okSinceFlush = 0;
      const created = createReportModelCall({
        root,
        snapshotId: snapshot.snapshotId,
        hostArgv: host.argv,
        hostUnavailableReason: host.reason,
        // The plan's OWN declaration is passed through unchanged (⛔ no `?? default` here: that is
        // the substitution the guard above exists to reject). `null` is impossible past the guard.
        role: synthesisPlan.role ?? REPORT_SYNTHESIZER_ROLE,
        ...(synthesisPlan.limits ? { limits: synthesisPlan.limits } : {}),
        ...(options.spawn !== undefined ? { spawn: options.spawn } : {}),
        ...(options.sleep !== undefined ? { sleep: options.sleep } : {}),
        cancelCheck,
        shardCache: true,
        onRecord: (record: ModelCallRecord) => {
          run.modelCalls.push(record);
          // The counters are bumped HERE (not from the returned execution reading) so a run that
          // FAILS still reports the calls it actually made — a failed run that did real work must
          // not read as `modelCalls:0` (硬规则 3b).
          if (record.status === "reused") run.progress.reusedShards = (run.progress.reusedShards ?? 0) + 1;
          else run.progress.modelCalls += 1;
          if (record.status !== "ok" || okSinceFlush >= 20) {
            okSinceFlush = 0;
            writeRun(root, run);
          } else {
            okSinceFlush += 1;
          }
        },
      });
      modelCall = created.call;
    }
    let execution: { seamCalls: number; launcherCalls: number; reusedShards: number; attempts: number; servedModel: string | null; servedModels: string[]; promptChars: number; wallMs: number; planCalls: number } = {
      seamCalls: 0,
      launcherCalls: 0,
      reusedShards: 0,
      attempts: 0,
      servedModel: null,
      servedModels: [],
      promptChars: 0,
      wallMs: 0,
      planCalls: plan.totals.modelCalls,
    };
    const mapAttempt = begin("map");
    // The producer's checkpoint is the MAP phase start: the started record + the executor pid are
    // already on disk, so a process that stops/dies HERE leaves the exact interrupted shape the
    // recovery entry resumes (see `REPORT_CHECKPOINT_PHASE_ENV`).
    checkpoint("map");
    if (wantModel) {
      const concurrency = options.concurrency ?? synthesisPlan.limits?.concurrency;
      const result = await executeWithModel(plan, unitById, modelCall!, {
        cancelCheck,
        ...(typeof concurrency === "number" && concurrency > 0 ? { concurrency } : {}),
      });
      if (result.rejected.length > 0) {
        throw new Error(
          `the model answered with ${result.rejected.length} claim(s) whose citation did not resolve (first: ${result.rejected[0].reason}) — refusing to publish a report with unverifiable provenance`,
        );
      }
      execution = result.execution;
      // EVERY planned shard must have been answered. A plan that was only partly executed can
      // never publish a report (AC3/AC4: 完整覆盖 is a precondition, not a hope).
      if (execution.seamCalls !== plan.totals.modelCalls) {
        throw new Error(`the model answered ${execution.seamCalls} of ${plan.totals.modelCalls} planned shard(s) — refusing to publish a partial report`);
      }
      claims = result.claims;
      sections = result.sections;
      reduceLevels = result.reduceLevels;
      rejected = result.rejected.length;
      usage = tokenReading({ actual: result.usage.actualTokens, estimated, reason: result.usage.unavailable ? "the launcher reported no actual token usage for at least one call" : null });
      finish(
        "map",
        mapAttempt,
        phaseTokens("model", estimated, result.usage.actualTokens, "the injected model seam answered the map/reduce plan"),
        `${result.mapBatches} map batch(es), ${execution.launcherCalls} launcher call(s), ${execution.reusedShards} reused shard(s), ${result.rejected.length} rejected claim(s)`,
      );
      if (options.failAt === "map") throw new Error("injected failure at map (test seam)");
      const reduceAttempt = begin("reduce");
      finish(
        "reduce",
        reduceAttempt,
        phaseTokens("model", estimated, result.usage.actualTokens, "the model seam ran the planned reduce levels"),
        `${result.reduceLevels.length} reduce call(s) across ${plan.reduce.levels.length} level(s), served by ${execution.servedModel ?? "(unreported model)"}`,
      );
      if (options.failAt === "reduce") throw new Error("injected failure at reduce (test seam)");
    } else {
      const result = deterministicExecute(plan, unitById);
      claims = result.claims;
      sections = result.sections;
      reduceLevels = result.reduceLevels;
      usage = tokenReading({
        actual: null,
        estimated,
        reason: "deterministic map/reduce (no model was called); no actual token reading exists",
      });
      finish("map", mapAttempt, phaseTokens("estimate", estimated, null, "deterministic map: the extraction cache's own claims, no model call"), `${result.mapBatches} map batch(es), ${result.stats.claims} claim(s)`);
      if (options.failAt === "map") throw new Error("injected failure at map (test seam)");
      const reduceAttempt = begin("reduce");
      finish("reduce", reduceAttempt, phaseTokens("estimate", estimated, null, "deterministic reduce: provenance-preserving union, no model call"), `${result.reduceLevels.length} reduce level item(s), ${result.claims.length} final claim(s)`);
      if (options.failAt === "reduce") throw new Error("injected failure at reduce (test seam)");
    }

    checkCancel();
    const verifyAttempt = begin("verify");
    const allItems: ReportItem[] = [...claims, ...sections.map((s) => ({
      schema: "quay-report-item/v1" as const,
      itemId: s.itemId,
      kind: "section" as const,
      text: s.text,
      citation: s.citation,
      state: s.state,
      level: 0,
      source: "section" as const,
    }))].sort((a, b) => (a.itemId < b.itemId ? -1 : 1));
    const verification: CitationVerification = verifyClaims(allItems, {
      snapshot,
      root,
      servedModel: run.namespace.servedModel,
      promptSchema: run.namespace.promptSchema,
      extractionContract: run.namespace.extractionContract,
      canonicalizationVersion: run.namespace.canonicalizationVersion,
      ...(options.store ? { store: options.store } : {}),
    });
    finish("verify", verifyAttempt, phaseTokens("none", estimated, null, "citation verification re-derives identities from the frozen snapshot; no model call"), `${verification.valid}/${verification.checked} citation(s) valid`);
    if (options.failAt === "verify") throw new Error("injected failure at verify (test seam)");
    if (!verification.evaluated) throw new Error(`citation verification could not be taken: ${verification.reason ?? "unknown"}`);
    if (verification.invalid.length > 0) {
      throw new Error(`the report carries ${verification.invalid.length} citation(s) that do not resolve (first: ${verification.invalid[0].reason})`);
    }

    run.progress.claims = claims.length;
    run.progress.rejectedClaims = rejected;
    run.progress.sectionsCovered = built.coverage.sections;

    const document: Omit<ReportDocument, "reportId"> = {
      schema: "quay-report/v1",
      runId: run.runId,
      snapshotId: snapshot.snapshotId,
      generatedAt: now().toISOString(),
      frozenAt: snapshot.frozenAt,
      workspaceScope: snapshot.workspaceScope,
      provider: run.provider,
      namespace: run.namespace,
      contract: versions,
      snapshot: { taskCount: snapshot.taskCount, complete: snapshot.complete, malformed: snapshot.malformed },
      coverage: built.coverage as ReportCoverage,
      tasks: built.tasks as ReportTaskRow[],
      items: allItems,
      claims,
      mapReduce: {
        plannerBudget: plan.budget,
        inputBudgetTokens: plan.inputBudgetTokens,
        units: plan.units,
        chunks: plan.chunks.length,
        splits: plan.splits,
        mapBatches: plan.batches.length,
        reduceLevels: plan.reduce.levels,
        finalReduce: {
          level: plan.reduce.finalLevel,
          depth: plan.reduce.depth,
          inputTokens: plan.reduce.inputTokens,
          outputReserveTokens: plan.reduce.outputReserveTokens,
          fits: plan.reduce.fits,
        },
        truncated: false,
        estimatedModelCalls: plan.totals.modelCalls,
      },
      usage,
      modelSynthesis: {
        // Derived from what RAN, never from what was asked for: a run with no model path is
        // `deterministic` and a deterministic report can never read as Claude synthesis (AC3).
        source: wantModel ? "model" : "deterministic",
        modelCalls: run.progress.modelCalls,
        reusedShards: execution.reusedShards,
        planCalls: plan.totals.modelCalls,
        servedModel: execution.servedModel,
        servedModels: execution.servedModels,
        actualTokens: usage.actual,
        limits: synthesisPlan.limits,
      },
      evaluated: true,
      reason: null,
    };
    const report: ReportDocument = { ...document, reportId: computeReportId(document) };
    const writeAttempt = begin("write");
    const written = writeReport(root, report);
    run.progress.sectionsCovered = built.coverage.sections;
    // ── THE FORMAL POINTER IS GATED ON THE REPORT DOCUMENT (AC-1004) ────────────────────────────
    // `assessLatestEligibility` reads the PERSISTED report (the very document `writeReport` just
    // installed), never `wantModel`/`synthesisPlan`: the criterion is about what the report CARRIES,
    // and an in-memory intention does not survive into the carrier a reader opens. A report that
    // fails the gate is still a LEGAL PRODUCT — the run stays `succeeded` and its `report.json` is on
    // disk — it simply is not the formal latest. The verdict (and every named reason) is recorded on
    // the manifest so 「the pointer did not move」 is distinguishable from 「this run never ran」
    // (硬规则 3b): `latestPromotion.moved:false` + named reasons, not a silent no-op.
    const promotion = assessLatestEligibility(report);
    if (promotion.eligible) {
      writeLatest(root, { runId: run.runId, reportId: report.reportId, snapshotId: snapshot.snapshotId }, now);
    }
    run.latestPromotion = { moved: promotion.eligible, reasons: promotion.reasons };
    const promotionNote = promotion.eligible
      ? "latest moved"
      : `latest NOT moved: ${promotion.reasons.join("; ")}`;
    // ── THE RUN IS FINALISED BEFORE THE CARRIER IS PROJECTED FROM IT ───────────────────────────
    // The carrier's `states` block (AC-1006) is a CROSS-READ against THIS run's manifest: its
    // `failure` must agree with `phase`, its `cancellation` with `cancelRequestedAt`, its `usage`
    // with `usage`/`progress.modelCalls`. `buildGoalCarrier` reads that manifest BACK FROM DISK, so
    // the manifest must already carry its TERMINAL phase — projecting it first would publish
    // `not-evaluated` for a run that is about to succeed, i.e. a false reading (硬规则 3b). Only the
    // ORDER of the terminal manifest write and the carrier projection is swapped; the report, its
    // `latest` pointer, the write-phase record and the returned manifest are unchanged.
    //
    // The GOAL-920 production carrier (AC-989) is projected from THIS run's readings, AFTER the
    // report is installed and the promotion verdict is on the manifest (`delivery` resolves the
    // report carrier by runId; `delivery.latestPointer` is its OWN reading — see the decoupling note
    // on `buildGoalCarrier`). Since AC-1009 the projection is GATED on WHO this execution is (see
    // the carrier-install gate below); a carrier write that fails does NOT un-succeed a report that
    // was produced — but it is RECORDED in the write phase's note and on the manifest, never
    // swallowed (硬规则 3b): an absent carrier then reads not-evaluated (exit 3) downstream, which is
    // the honest state, while this run manifest names why it is absent.
    const terminal = finalise(root, run, "succeeded", { now, error: null, report, cancelled: false, usage, startedAll, reportId: report.reportId });
    // ── WHO MAY INSTALL THE PRODUCTION CARRIER (AC-1009) ───────────────────────────────────────
    // (task gap-ac1009-carrier-install-gated-to-recovered-execution.) Before this gate EVERY
    // succeeded execution installed `.quay/report-goal-920.json`, so any PLAIN run — a hand model
    // run, a verification drill, an MCP/Web-UI trigger — REPLACED a carrier that a RESUMED
    // execution had published, and AC-1009 read red again the moment one of them succeeded (the
    // criterion requires the run the carrier POINTS AT to carry a recovery record).
    //
    // The gate is a reading of the PERSISTED manifest, ⛔ never of the caller's options: `recovery`
    // is written at execution start ONLY when the run ENTERED as `phase:"running"` (see
    // `const resuming = run.phase === "running"` above), so no argument, flag or options field can
    // produce it. A manifest that cannot be re-read installs nothing and names that — 「could not
    // check」 must never read as 「checked, and it was not recovered」 (硬规则 3b).
    const carrierGateRead = readRun(root, run.runId);
    const recoveryOnDisk: RunRecovery | null = carrierGateRead.state === "ok" ? carrierGateRead.run?.recovery ?? null : null;
    const carrierGateReason =
      carrierGateRead.state === "ok"
        ? CARRIER_INSTALL_GATE_REASON
        : `${CARRIER_INSTALL_GATE_REASON} (and this run's manifest could not be re-read: ${carrierGateRead.state} — ${carrierGateRead.reason ?? "no reason"})`;
    let carrierNote: string;
    if (recoveryOnDisk === null) {
      // ⛔ The carrier is left EXACTLY as it is: not deleted, not nulled, not half-written. The
      // verdict goes on the manifest so 「skipped」 is distinguishable from 「installed」 and from a
      // manifest that predates this field (`not-recorded` in `report status`).
      run.goalCarrier = { state: "skipped", reason: carrierGateReason };
      carrierNote = `goal carrier ${REPORT_LAYOUT.goalCarrierFile} NOT installed: ${carrierGateReason}`;
    } else {
      try {
        // The cadence is the CALLER's (persisted on the manifest at execution start): a resumed
        // execution in another process still projects a non-null interval (AC-991 — a report nobody
        // scheduled must not read as a live mechanism).
        const carrier = buildGoalCarrier({ root, snapshot, report, coverage: built.coverage, verification, verifiedItems: allItems.length, refreshIntervalMinutes: options.refreshIntervalMinutes ?? run.refreshIntervalMinutes ?? null, now });
        writeGoalCarrier(root, carrier);
        run.goalCarrier = { state: "installed", reason: null };
        carrierNote = carrier.evaluated
          ? `goal carrier ${REPORT_LAYOUT.goalCarrierFile} written (all AC-989 readings hold)`
          : `goal carrier ${REPORT_LAYOUT.goalCarrierFile} written with FALSE readings: ${carrier.reason ?? ""}`;
      } catch (err) {
        const message = (err as Error).message;
        // `failed` is its OWN value: 「the write threw」 is not 「the gate declined」.
        run.goalCarrier = { state: "failed", reason: message };
        carrierNote = `goal carrier ${REPORT_LAYOUT.goalCarrierFile} NOT written: ${message}`;
      }
    }
    finish(
      "write",
      writeAttempt,
      phaseTokens("none", estimated, null, "the immutable report + the gated latest pointer + the AC-989 carrier; no model call"),
      `report ${report.reportId} (${written.created ? "created" : "already present"}); ${promotionNote}; ${carrierNote}`,
    );
    return terminal;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof ReportCheckpointStop) {
      // NOT a failure and NOT a finalise: the manifest is left `phase:"running"` with a dangling
      // started record and the executor pid on it — the exact interrupted shape the recovery entry
      // reads. The caller (the producer's segment 1) is about to exit.
      return { run, report: null, error: err.message, cancelled: false };
    }
    if (err instanceof ReportCancelled || message === REPORT_CANCELLED_MESSAGE) {
      return finalise(root, run, "cancelled", { now, error: null, report: null, cancelled: true, usage: run.usage, startedAll, note: err instanceof ReportCancelled ? message : "cancellation was observed between model calls" });
    }
    return finalise(root, run, "failed", { now, error: message, report: null, cancelled: false, usage: run.usage, startedAll });
  }
}

function finalise(
  root: string,
  run: RunManifest,
  phase: "succeeded" | "failed" | "cancelled",
  options: {
    now: () => Date;
    error: string | null;
    report: ReportDocument | null;
    cancelled: boolean;
    usage?: TokenReading;
    startedAll?: number;
    reportId?: string;
    note?: string;
  },
): ExecuteRunResult {
  const at = options.now().toISOString();
  run.phase = phase;
  run.updatedAt = at;
  // A terminal run has no executor: clearing the pid is what makes 「still running」 falsifiable
  // (a resumed manifest keeps `recovery`, so a SUCCEEDED run can still show it was recovered).
  run.executorPid = null;
  run.error = options.error;
  run.durationMs = options.startedAll === undefined ? run.durationMs : Date.now() - options.startedAll;
  if (options.reportId) run.reportId = options.reportId;
  if (options.usage) run.usage = options.usage;
  if (phase === "cancelled") {
    run.cancelRequestedAt = run.cancelRequestedAt ?? at;
    run.phases.push({
      phase: "write",
      attempt: 1,
      at,
      wallMs: 0,
      tokens: tokenReading({ actual: null, reason: "the run was cancelled before a report was written" }),
      versions: { canonicalizationVersion: run.namespace.canonicalizationVersion, extractionContract: run.namespace.extractionContract, promptSchema: run.namespace.promptSchema },
      note: options.note ?? "cancelled",
      status: "completed",
    });
  }
  writeRun(root, run);
  return { run, report: options.report, error: options.error, cancelled: options.cancelled };
}

/** Prepare + execute in one call (the CLI's inline path; tests use it directly). */
export async function runReportInline(
  prepare: PrepareRunOptions,
  execute: Omit<ExecuteRunOptions, "root" | "runId">,
): Promise<ExecuteRunResult & { snapshot: FrozenSnapshot }> {
  const prepared = prepareReportRun(prepare);
  const result = await executeReportRun({ ...execute, root: prepare.root, runId: prepared.runId });
  return { ...result, snapshot: prepared.snapshot };
}

// ── THE RECOVERY ENTRY (task gap-ac1009-report-run-recovery-production-carrier) ───────────────
//
// The one way a NON-TERMINAL run is continued. Its four refusals are NAMED and independent (硬规则
// 3b) — 「no such run」, 「unreadable」, 「already terminal」 and 「a LIVE executor owns it」 must never
// share a shape with 「resumed」:
//    absent           → exit 3 downstream (not-evaluated: nothing to resume)
//    unreadable       → exit 1 (a corrupt manifest is NOT 「no run」)
//    terminal         → exit 1 (a terminal run is NEVER resumed; ⛔ 「already succeeded」 is not a
//                       green resume reading — the entry's success means THIS call terminalised it)
//    executor-alive   → exit 1, with the pid + why (never a second writer on one manifest)
export interface ResumeRunResult {
  outcome: "resumed" | "terminal" | "absent" | "unreadable" | "executor-alive";
  result: ExecuteRunResult;
}

export async function resumeReportRun(options: ExecuteRunOptions): Promise<ResumeRunResult> {
  const now = options.now ?? (() => new Date());
  const read = readRun(options.root, options.runId);
  if (read.state !== "ok" || !read.run) {
    const empty = createRunManifest({
      runId: options.runId,
      snapshotId: "",
      provider: null,
      namespace: resolveExtractionNamespace(options.root).namespace,
      execution: "inline",
      now,
    });
    return {
      outcome: read.state === "unreadable" ? "unreadable" : "absent",
      result: { run: empty, report: null, error: `run ${options.runId} is ${read.state}: ${read.reason ?? ""}`, cancelled: false },
    };
  }
  const run = read.run;
  if (TERMINAL_PHASES.has(run.phase)) {
    return {
      outcome: "terminal",
      result: {
        run,
        report: readReport(options.root, run.runId).report,
        error: `terminal-run: run ${run.runId} is already ${run.phase} — a terminal run is never resumed`,
        cancelled: run.phase === "cancelled",
      },
    };
  }
  if (run.phase === "running") {
    const liveness = executorAlive(run.executorPid, run.runId);
    if (liveness.alive) {
      return {
        outcome: "executor-alive",
        result: {
          run,
          report: null,
          error: `executor-alive: pid ${liveness.pid} still owns run ${run.runId} (${liveness.reason ?? "a live executor"})`,
          cancelled: false,
        },
      };
    }
  }
  return { outcome: "resumed", result: await executeReportRun(options) };
}

// ── THE GOAL-920 PRODUCTION CARRIER (AC-989) ─────────────────────────────────────────────────
// AC-989 (`goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md`) evaluates
// `.quay/report-goal-920.json` every round. Until this block existed NOTHING in the repo wrote that
// path — grep found it only in the goal record and one task body — so the criterion exited 3
// (not-evaluated) forever no matter how much of GOAL-920 landed (task gap-meta-report-layout).
// The carrier is therefore a PROJECTION of a real report run, installed by the SAME write phase that
// publishes the immutable report and moves `latest`. It is NOT a second generator and NOT a claim
// sheet: every boolean below is derived, and each derivation has an input that makes it false.
//
//   allTasks                  complete frozen snapshot ∧ its task ids ≡ the report's task ids ∧ the
//                             snapshot re-read FROM DISK still hashes to its own id
//   incrementalDirtySections  the coverage block's `miss` equals an INDEPENDENT recount over the
//                             report's own task rows, and every canonical section carries a cache
//                             state (hit/miss/deferred/tombstoned/dangling sums to the section count)
//   fullHistory               the report names THIS snapshot id and frozenAt, covers every frozen
//                             task, and the frozen store is non-empty
//   snapshotHash              the frozen snapshot id, after the read-back above (never a copy alone)
//   citationsValidated        verification was EVALUATED, checked EXACTLY the items handed to it, and
//                             reported zero invalid citations
// A run over an empty store therefore writes a carrier whose `fullHistory` and `citationsValidated`
// are FALSE — the criterion reads that as a failure, never as a pass (硬规则 3b).
//
// DELIVERY is the one block that is a DECLARATION, not a live measurement: the three surfaces are a
// CLI process, an MCP server and the Web UI, and the write phase cannot observe them from inside.
// The declaration is pinned to reality by `plugin/test/goal920-report-carrier.test.mjs`, which
// asserts each declared surface module actually calls the shared readers and that all three resolve
// the same reportId for the same workspace; its runtime half (`reportReadable`, `latestPointer`) is
// measured here. A surface that stops reading the shared carrier reds that test instead of silently
// flipping a boolean (硬规则 4 — a value that cannot fail is not a measurement).
//
// ⚠️ `delivery.{cli,mcp,webUi}` and `delivery.latestPointer` are TWO readings and must stay apart
// (AC-1004). The first three say 「the three surfaces resolve this run's report carrier」 (by runId);
// `latestPointer` says 「this report is the FORMAL latest」. They used to be folded together, which
// worked only while every succeeded run moved the pointer. Once the promotion gate stopped
// deterministic runs from moving it, that fold would have made every refresh-run carrier read
// `delivery.*=false` — i.e. the standing `report-refresh-routine` would have reported `failed`
// forever for doing exactly the right thing. The delivery criterion was never 「it holds the
// pointer」; it was 「CLI, MCP and Web UI read the same carrier」.

export const REPORT_GOAL_CARRIER_SCHEMA = "quay-report-goal-carrier/v1";
export const REPORT_GOAL_CARRIER_GOAL = "GOAL-920";

/** The delivery contract: WHICH surface module reads the shared report carriers, and through which
 *  readers. One declaration; the carrier carries it verbatim so a consumer can see what 「delivery」
 *  means, and the test checks each module against it. */
export interface ReportDeliverySurface {
  module: string;
  readers: readonly string[];
}

export const REPORT_DELIVERY_SURFACES: Record<"cli" | "mcp" | "webUi", ReportDeliverySurface> = {
  cli: { module: "packages/quay/src/cli/report.ts", readers: ["showReport", "latestReport", "validateReport"] },
  mcp: { module: "packages/quay/src/mcp-handlers.ts", readers: ["showReport", "latestReport", "validateReport"] },
  webUi: { module: "packages/quay/src/serve/report-routes.ts", readers: ["showReport", "latestReport", "validateReport"] },
};

export const DELIVERY_SURFACE_NAMES = ["cli", "mcp", "webUi"] as const;

export interface GoalCarrierMaintenance {
  allTasks: boolean;
  tasksScanned: number;
  tasksMalformed: number;
  tasksWithoutShape: number;
  incrementalDirtySections: boolean;
  sections: number;
  /** The DIRTY sections: a cache miss is the only state a model call would be needed for. */
  miss: number;
  hit: number;
  deferred: number;
  tombstoned: number;
  dangling: number;
  semanticCoverage: number;
}

export interface GoalCarrierReport {
  fullHistory: boolean;
  /** The frozen snapshot id — verified by a read-back, never merely copied. */
  snapshotHash: string;
  snapshotRead: SnapshotReadState;
  frozenAt: string;
  citationsValidated: boolean;
  citationsEvaluated: boolean;
  citationsChecked: number;
  citationsInvalid: number;
  reportSchema: string;
  contract: { canonicalizationVersion: string; extractionContract: string; promptSchema: string };
  /** AC-1007: the SINGLE extraction namespace this report was produced under, PROJECTED from the
   *  referenced `report.json`'s own `namespace` (⛔ never re-derived from today's constants). A
   *  reader can therefore bind the carrier to one complete namespace — and the four-field
   *  consistency with `contract` below is a FAILED reading, not an assumption. */
  namespace: { servedModel: string; promptSchema: string; extractionContract: string; canonicalizationVersion: string };
}

export interface GoalCarrierDelivery {
  cli: boolean;
  mcp: boolean;
  webUi: boolean;
  /** Workspace-relative path of the carrier all three surfaces resolve. */
  carrier: string;
  readPath: string;
  reportReadable: boolean;
  latestPointer: boolean;
  surfaces: typeof REPORT_DELIVERY_SURFACES;
}

// ── THE FOUR RUN STATES (GOAL-920 exit condition ③, AC-1006) ────────────────────────────────
// A carrier that publishes ONLY counts cannot express four facts a reader must be able to check:
// the run FAILED, a cancellation was REQUESTED, the token usage was never actually measured, and
// WHICH sections are dirty-but-deferred. Each is a separate ENUMERATED reading here (硬规则 3), and
// every one of them has a `not-evaluated` value DISTINCT from its 「fine」 value (硬规则 3b): a
// reading that could not be taken must never render as `none`.
export type GoalFailureState = "none" | "failed" | "not-evaluated";
export type GoalCancellationState = "none" | "requested" | "observed" | "not-evaluated";
export type GoalUsageState = "actual" | "estimate-only" | "not-evaluated";
export type GoalDeferredState = "none" | "listed" | "not-evaluated";

/** The closed vocabulary of each state (the criterion re-states it; this is the producer's copy). */
export const GOAL_STATE_VOCABULARY: Readonly<Record<keyof GoalCarrierStates, readonly string[]>> = {
  failure: ["none", "failed", "not-evaluated"],
  cancellation: ["none", "requested", "observed", "not-evaluated"],
  usage: ["actual", "estimate-only", "not-evaluated"],
  deferred: ["none", "listed", "not-evaluated"],
};

export interface GoalFailureReading {
  state: GoalFailureState;
  /** The manifest phase this reading was taken from (`null` ⇔ the manifest could not be read). */
  phase: string | null;
  reason: string | null;
}

export interface GoalCancellationReading {
  state: GoalCancellationState;
  requestedAt: string | null;
  phase: string | null;
  reason: string | null;
}

export interface GoalUsageReading {
  state: GoalUsageState;
  /** The measured token count, or `null`. NEVER 0 as a stand-in for 「not measured」. */
  actual: number | null;
  estimated: number | null;
  modelCalls: number | null;
  reason: string | null;
}

/** One dirty-but-deferred section: the report row it came from, named — not a placeholder. */
export interface GoalDeferredSection {
  taskId: string;
  slot: string;
  occurrence: number;
}

export interface GoalDeferredReading {
  state: GoalDeferredState;
  count: number | null;
  sections: GoalDeferredSection[];
  reason: string | null;
}

export interface GoalCarrierStates {
  failure: GoalFailureReading;
  cancellation: GoalCancellationReading;
  usage: GoalUsageReading;
  deferred: GoalDeferredReading;
}

/** A four-state block that asserts NOTHING: every entry is `not-evaluated` and names why. This is
 *  what an absent/mismatched/states-less carrier reads as — ⛔ never four `none`s. */
export function notEvaluatedGoalStates(reason: string): GoalCarrierStates {
  return {
    failure: { state: "not-evaluated", phase: null, reason },
    cancellation: { state: "not-evaluated", requestedAt: null, phase: null, reason },
    usage: { state: "not-evaluated", actual: null, estimated: null, modelCalls: null, reason },
    deferred: { state: "not-evaluated", count: null, sections: [], reason },
  };
}

export interface GoalCarrierStatesOptions {
  runId: string;
  /** The run manifest as READ BACK from disk, or null when it could not be read. */
  run: RunManifest | null;
  runState: "ok" | "absent" | "unreadable";
  runReason: string | null;
  /** The report's own task rows — the deferred list is enumerated from these, never from a count. */
  tasks: readonly ReportTaskRow[];
  /** `maintenance.deferred` — the count the enumerated list is checked AGAINST. */
  deferredCount: number;
}

/**
 * Derive the four run states from the run manifest + the report's own section rows.
 *
 * Every branch that cannot take its reading returns `not-evaluated` WITH a reason; none of them
 * falls back to the 「fine」 value. The one cross-check that can invalidate an otherwise complete
 * reading is the deferred list: a count with no matching enumeration is EXACTLY the defect this
 * block exists to expose (「15 dirty sections」 with no names), so a mismatch reads not-evaluated.
 */
export function buildGoalCarrierStates(options: GoalCarrierStatesOptions): GoalCarrierStates {
  const run = options.run;
  const unavailable = (why: string): string => `run ${options.runId}: ${why}`;

  let failure: GoalFailureReading;
  let cancellation: GoalCancellationReading;
  let usage: GoalUsageReading;
  if (!run) {
    const why = unavailable(`the run manifest is ${options.runState}${options.runReason ? ` (${options.runReason})` : ""}; its phase, cancellation and usage could not be read`);
    failure = { state: "not-evaluated", phase: null, reason: why };
    cancellation = { state: "not-evaluated", requestedAt: null, phase: null, reason: why };
    usage = { state: "not-evaluated", actual: null, estimated: null, modelCalls: null, reason: why };
  } else {
    const phase = typeof run.phase === "string" ? run.phase : null;
    if (phase === "failed") failure = { state: "failed", phase, reason: null };
    else if (phase === "succeeded" || phase === "cancelled") failure = { state: "none", phase, reason: null };
    else failure = { state: "not-evaluated", phase, reason: unavailable(`the run has not reached a terminal phase (phase=${String(phase)}), so 「did it fail」 has no reading yet`) };

    const requestedAt = run.cancelRequestedAt ?? null;
    if (requestedAt === null) cancellation = { state: "none", requestedAt: null, phase, reason: null };
    else if (phase === "cancelled") cancellation = { state: "observed", requestedAt, phase, reason: null };
    else cancellation = { state: "requested", requestedAt, phase, reason: null };

    const tokenReading = run.usage ?? null;
    const modelCalls = typeof run.progress?.modelCalls === "number" ? run.progress.modelCalls : null;
    const estimated = typeof tokenReading?.estimated === "number" && Number.isFinite(tokenReading.estimated) ? tokenReading.estimated : null;
    if (tokenReading && tokenReading.unavailable === true) {
      // A run that made no model call (or whose launcher reported nothing) has NO actual reading.
      // `actual` is null — 0 would be a fabricated measurement.
      usage = { state: "estimate-only", actual: null, estimated, modelCalls, reason: tokenReading.reason ?? null };
    } else if (tokenReading && tokenReading.unavailable === false && typeof tokenReading.actual === "number" && Number.isFinite(tokenReading.actual) && tokenReading.actual > 0 && modelCalls !== null && modelCalls > 0) {
      usage = { state: "actual", actual: tokenReading.actual, estimated, modelCalls, reason: null };
    } else {
      usage = {
        state: "not-evaluated",
        actual: null,
        estimated,
        modelCalls,
        reason: unavailable(`usage.actual=${JSON.stringify(tokenReading?.actual ?? null)} with usage.unavailable=${JSON.stringify(tokenReading?.unavailable ?? null)} and progress.modelCalls=${JSON.stringify(modelCalls)} is neither a measured count nor a declared estimate-only run`),
      };
    }
  }

  const listed: GoalDeferredSection[] = [];
  for (const row of options.tasks) {
    for (const section of row.sections) {
      if (section.state !== "deferred") continue;
      listed.push({ taskId: row.taskId, slot: section.slot, occurrence: section.occurrence });
    }
  }
  const count = typeof options.deferredCount === "number" && Number.isFinite(options.deferredCount) ? options.deferredCount : null;
  let deferred: GoalDeferredReading;
  if (count === null) {
    deferred = { state: "not-evaluated", count: null, sections: listed, reason: `maintenance.deferred is ${JSON.stringify(options.deferredCount)}, so the deferred list cannot be checked against it` };
  } else if (count === 0 && listed.length === 0) {
    deferred = { state: "none", count: 0, sections: [], reason: null };
  } else if (listed.length === count) {
    deferred = { state: "listed", count, sections: listed, reason: null };
  } else {
    deferred = {
      state: "not-evaluated",
      count,
      sections: listed,
      reason: `maintenance.deferred=${count} but the report's own rows name ${listed.length} deferred section(s) — a count with no matching list is not a reading`,
    };
  }

  return { failure, cancellation, usage, deferred };
}

/** AC-1012: the ONE source that writes the GOAL-920 carrier. Named here (not re-derived by a
 *  reader) so 「who produced this carrier」 has a single definition. */
export const GOAL_CARRIER_PRODUCER_REL = "packages/quay/src/report/report-service.ts";

/** AC-1012: WHICH source blob wrote this carrier. Same shape as the sibling invariant on
 *  `.quay/throughput-ab.json` (AC-977/AC-982, `plugin/scripts/throughput-ab.ts`): the block is
 *  NEVER omitted, and `producerSha` is READ at each build (⛔ never a constant). Two states, and only
 *  two, on the write side:
 *    bound    ⇒ `producerSha` is a 40-hex blob id read from `<root>/report-service.ts`
 *    unbound  ⇒ `producerSha: null` + `reason: "producer-identity-unavailable"`
 *  ⛔ `null` never becomes 40 zeros: an unreadable identity stays unreadable, and the READER
 *  (`readGoalCarrier`) distinguishes it from a legacy carrier that carries no block at all
 *  (`absent` — 硬规则 3b). */
export interface ProducerBinding {
  producerPath: string;
  producerSha: string | null;
  /** `null` when bound; the named token when the identity could not be read. */
  reason: string | null;
  rule: string;
}

/** Read the carrier producer's identity from the carrier's own `root`. Never throws: an absent file
 *  or an unusable reading becomes `null` + the named reason, with the block intact
 *  （「读不到」 ≠ 「没有这个块」—— the omission is exactly the legacy shape AC-1012 forbids). */
export function buildGoalCarrierProducerBinding(root: string): ProducerBinding {
  let producerSha: string | null = null;
  let reason: string | null = null;
  try {
    // ⛔ NOT `execFileSync("git", ["hash-object", …])`. The report layer is SPAWN-FREE by standing
    // invariant: `plugin/test/quay-report-map-reduce-replay.test.mjs` arm F and
    // `plugin/test/quay-report-claude-map-reduce-replay.test.mjs` arm C assert that these five
    // modules (this one included) import no `node:child_process` and make no process-launch call —
    // `report/` has exactly ONE gated process site, `report-model-call.ts`, and it launches the
    // MODEL, not git.
    // The side suite caught the earlier `execFileSync` here as a task-introduced red, and it was
    // right: a producer identity that only a spawn can read makes the report layer depend on a
    // process it promised not to own. But the identity does not NEED a process — a git blob id is a
    // pure function of the bytes: `sha1("blob <len>" NUL + content)`, bit-for-bit what
    // `git hash-object <file>` prints for an unfiltered path. So it is still READ at each build from
    // the carrier's own root (⛔ never a constant), and the test's ORACLE stays real `git
    // hash-object`: the arms assert strict equality against it, also after the producer's bytes
    // change. A filter-converted checkout (CRLF) would diverge — and on such a host the honest
    // answer is this same named `null`+reason, not a silently different id.
    const bytes = fs.readFileSync(path.join(root, GOAL_CARRIER_PRODUCER_REL));
    producerSha = createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
  } catch {
    reason = "producer-identity-unavailable";
  }
  return {
    producerPath: GOAL_CARRIER_PRODUCER_REL,
    producerSha,
    reason,
    rule:
      `producerSha is the git blob id of <root>/` + GOAL_CARRIER_PRODUCER_REL + ` (sha1 of the on-disk bytes, the same id ` +
      "`git hash-object` answers) read at each build; " +
      "it is the blob identity of the source that wrote this carrier, not a constant — a carrier " +
      "whose producer changed since it was written must not read as current",
  };
}

export interface GoalReportCarrier {
  schema: typeof REPORT_GOAL_CARRIER_SCHEMA;
  goal: typeof REPORT_GOAL_CARRIER_GOAL;
  generatedAt: string;
  runId: string;
  reportId: string;
  /** true ⇔ every boolean AC-989 requires is true. The criterion does not read this field — it is
   *  the honest single verdict beside the enumerated readings (硬规则 3). */
  evaluated: boolean;
  /** Named false readings, or null. NEVER a bare 「failed」. */
  reason: string | null;
  /** The CADENCE of the producer that wrote this carrier, in minutes, or `null` when the run was
   *  not scheduled by anything. AC-991 (`goals/AC-991-*`) reads it: a carrier with no usable
   *  interval, or one older than 2× its own declared cadence, is NOT live evidence. The service
   *  records what its caller declares — it never invents a cadence (硬规则 4: a value that cannot
   *  fail is not a measurement; a self-declared default would be exactly that). */
  refreshIntervalMinutes: number | null;
  /** AC-1012: the identity of the source that WROTE this carrier (`report-service.ts`). Always
   *  present in documents written from here on — a reader can therefore tell a current carrier from
   *  one written before the writer changed (`producerSha` differs) and from a legacy carrier that
   *  predates the block entirely (`producerBindingState: "absent"`). */
  producerBinding: ProducerBinding;
  maintenance: GoalCarrierMaintenance;
  report: GoalCarrierReport;
  delivery: GoalCarrierDelivery;
  /** GOAL-920 exit condition ③ (AC-1006): failure / cancellation / usage / deferred, each with its
   *  own closed vocabulary and its own `not-evaluated` value. A carrier written before this block
   *  existed is read as `not-evaluated` (see `readGoalCarrier`) — the block's ABSENCE must never
   *  render as 「all four are fine」. It is deliberately NOT a required key of
   *  `isGoalCarrierDocument`: a legacy carrier that is otherwise intact stays readable, and the
   *  missing block is stated by the four-state reading instead of by condemning the document. */
  states: GoalCarrierStates;
}

export interface GoalCarrierOptions {
  root: string;
  snapshot: FrozenSnapshot;
  report: ReportDocument;
  coverage: ReportCoverage;
  verification: CitationVerification;
  /** How many items were handed to verification — the independent denominator for `citationsChecked`. */
  verifiedItems: number;
  /** The caller's declared cadence (see `GoalReportCarrier.refreshIntervalMinutes`). Omitted ⇒ null. */
  refreshIntervalMinutes?: number | null;
  now?: () => Date;
}

function sameIdList(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const left = [...a].sort();
  const right = [...b].sort();
  return left.every((id, index) => id === right[index]);
}

/** Read ONE namespace field as text; an absent/non-string value becomes `""`, which the caller then
 *  NAMES as a missing reading. ⛔ Never a `current` default — that would make the carrier's
 *  「one complete namespace」 claim unfalsifiable (硬规则 4: a value that cannot fail is not a
 *  measurement). */
function namespaceText(value: unknown): string {
  return typeof value === "string" ? value : "";
}

/** Project a succeeded run's own readings onto the AC-989 carrier. Pure w.r.t. the clock (`now` is
 *  injected); it re-reads the frozen snapshot, the report and the `latest` pointer from disk because
 *  the values it publishes are claims about what is CARRIED, not about what was in memory. */
export function buildGoalCarrier(options: GoalCarrierOptions): GoalReportCarrier {
  const now = options.now ?? (() => new Date());
  const { root, snapshot, report, coverage, verification } = options;

  const snapshotRead = readFrozenSnapshot(root, snapshot.snapshotId);
  const snapshotVerified = snapshotRead.state === "ok" && snapshotRead.snapshot?.snapshotId === snapshot.snapshotId;

  const frozenIds = snapshot.tasks.map((t) => t.taskId);
  const reportIds = report.tasks.map((t) => t.taskId);
  const sameTaskSet = sameIdList(frozenIds, reportIds);

  const allTasks =
    snapshot.complete &&
    snapshotVerified &&
    sameTaskSet &&
    coverage.tasks === snapshot.tasks.length &&
    snapshot.taskCount === report.snapshot.taskCount;

  // An INDEPENDENT recount: the report's task rows carry their own per-section cache state, so a
  // coverage block that stopped counting misses is caught here rather than trusted.
  let rowSections = 0;
  let rowDirty = 0;
  for (const row of report.tasks) {
    for (const section of row.sections) {
      rowSections += 1;
      if (section.state === "miss") rowDirty += 1;
    }
  }
  const classified = coverage.hit + coverage.miss + coverage.deferred + coverage.tombstoned + coverage.dangling;
  const incrementalDirtySections =
    coverage.sections > 0 &&
    rowSections === coverage.sections &&
    rowDirty === coverage.miss &&
    classified === coverage.sections;

  const fullHistory =
    snapshotVerified &&
    snapshot.complete &&
    snapshot.taskCount > 0 &&
    sameTaskSet &&
    report.snapshotId === snapshot.snapshotId &&
    report.frozenAt === snapshot.frozenAt &&
    report.snapshot.taskCount === snapshot.taskCount;

  const citationsValidated =
    verification.evaluated &&
    verification.checked > 0 &&
    verification.checked === options.verifiedItems &&
    verification.invalid.length === 0;

  const reportRead = readReport(root, report.runId);
  const latest = readLatest(root);
  const reportReadable = reportRead.state === "ok" && reportRead.report?.reportId === report.reportId;
  const latestPointer = latest.pointer?.reportId === report.reportId && latest.pointer?.runId === report.runId;
  const declared = (surface: (typeof DELIVERY_SURFACE_NAMES)[number]): boolean => {
    const entry = REPORT_DELIVERY_SURFACES[surface];
    return Boolean(entry) && typeof entry.module === "string" && entry.module !== "" && entry.readers.includes("showReport");
  };
  const delivery: GoalCarrierDelivery = {
    // ── TWO INDEPENDENT READINGS, DELIBERATELY NOT FOLDED INTO ONE (AC-1004 decoupling) ────────
    // `delivery.{cli,mcp,webUi}` answers AC-989's question: do the three surfaces read the SAME
    // report carrier (by runId, through the shared readers)? That is true for ANY readable report —
    // including a deterministic refresh run, whose carrier must stay `evaluated:true` so the
    // standing `report-refresh-routine` keeps reporting a live carrier.
    // `delivery.latestPointer` answers a DIFFERENT question: does this report hold the FORMAL
    // pointer? Since the promotion gate (AC-1004) a deterministic run writes its report WITHOUT
    // moving `latest`, so this reading is genuinely `false` on such a run — folding it back into the
    // three surfaces would make the refresh chain read `failed` forever. Neither reading is loosened:
    // `reportReadable` still fails on a missing/hash-mismatched report.
    cli: declared("cli") && reportReadable,
    mcp: declared("mcp") && reportReadable,
    webUi: declared("webUi") && reportReadable,
    carrier: reportReadable ? `${REPORT_LAYOUT.runsDir.split(path.sep).join("/")}/${report.runId}/report.json` : "",
    readPath: "report-service.showReport",
    reportReadable,
    latestPointer,
    surfaces: REPORT_DELIVERY_SURFACES,
  };

  const maintenance: GoalCarrierMaintenance = {
    allTasks,
    tasksScanned: coverage.tasks,
    tasksMalformed: snapshot.malformed.length,
    tasksWithoutShape: coverage.tasksWithoutShape,
    incrementalDirtySections,
    sections: coverage.sections,
    miss: coverage.miss,
    hit: coverage.hit,
    deferred: coverage.deferred,
    tombstoned: coverage.tombstoned,
    dangling: coverage.dangling,
    semanticCoverage: coverage.semanticCoverage,
  };

  const reportBlock: GoalCarrierReport = {
    fullHistory,
    snapshotHash: snapshot.snapshotId,
    snapshotRead: snapshotRead.state,
    frozenAt: snapshot.frozenAt,
    citationsValidated,
    citationsEvaluated: verification.evaluated,
    citationsChecked: verification.checked,
    citationsInvalid: verification.invalid.length,
    reportSchema: report.schema,
    contract: {
      canonicalizationVersion: report.contract.canonicalizationVersion,
      extractionContract: report.contract.extractionContract,
      promptSchema: report.contract.promptSchema,
    },
    // AC-1007: FIELD-BY-FIELD from the referenced report document's OWN namespace. ⛔ Not `current`
    // constants and not defaults — a projection that silently substituted today's versions would
    // make 「this carrier declares its single namespace」 unfalsifiable (硬规则 4). An absent key is
    // projected as the empty string and NAMED as a failed reading below, never filled in.
    namespace: {
      servedModel: namespaceText(report.namespace?.servedModel),
      promptSchema: namespaceText(report.namespace?.promptSchema),
      extractionContract: namespaceText(report.namespace?.extractionContract),
      canonicalizationVersion: namespaceText(report.namespace?.canonicalizationVersion),
    },
  };
  const namespaceMissing = (Object.keys(reportBlock.namespace) as Array<keyof GoalCarrierReport["namespace"]>)
    .filter((key) => reportBlock.namespace[key] === "");
  // The three contract fields are the SAME SOURCE read twice (report.namespace vs report.contract):
  // a disagreement here means the report itself was written under a mixed namespace and must not
  // read as evaluated.
  const namespaceContractMismatch = (["promptSchema", "extractionContract", "canonicalizationVersion"] as const)
    .filter((key) => reportBlock.namespace[key] !== reportBlock.contract[key]);

  const failures: string[] = [];
  if (!allTasks) failures.push(`allTasks=false (scanned ${coverage.tasks}/${snapshot.taskCount} task(s), malformed ${snapshot.malformed.length}, sameTaskSet ${sameTaskSet})`);
  if (!incrementalDirtySections) failures.push(`incrementalDirtySections=false (sections ${coverage.sections}, classified ${classified}, rowSections ${rowSections}, dirty ${rowDirty}/${coverage.miss})`);
  if (!fullHistory) failures.push(`fullHistory=false (frozen tasks ${snapshot.taskCount}, complete ${snapshot.complete}, snapshot ${snapshotRead.state})`);
  if (!reportBlock.snapshotHash) failures.push("snapshotHash is empty");
  if (namespaceMissing.length > 0) failures.push(`report.namespace.${namespaceMissing.join("/")} missing/empty (projected from report.json, not filled in)`);
  if (namespaceContractMismatch.length > 0) failures.push(`report.namespace disagrees with report.contract on ${namespaceContractMismatch.map((k) => `${k} (${JSON.stringify(reportBlock.namespace[k])} != ${JSON.stringify(reportBlock.contract[k])})`).join(", ")}`);
  if (!citationsValidated) failures.push(`citationsValidated=false (evaluated ${verification.evaluated}, checked ${verification.checked}/${options.verifiedItems}, invalid ${verification.invalid.length})`);
  for (const surface of DELIVERY_SURFACE_NAMES) {
    if (!delivery[surface]) failures.push(`delivery.${surface}=false (reportReadable ${reportReadable}, declared ${declared(surface)}) — the surface cannot resolve this run's report carrier`);
  }

  // ── THE FOUR RUN STATES, READ BACK FROM THE TERMINAL MANIFEST ────────────────────────────────
  // `readRun` (not the in-memory `run`) is the source: the carrier's claim is about what is CARRIED,
  // and the criterion cross-reads `phase`/`cancelRequestedAt`/`usage` from that same file. When the
  // manifest cannot be read, every entry reads `not-evaluated` with the reason — never `none`.
  const runRead = readRun(root, report.runId);
  const states = buildGoalCarrierStates({
    runId: report.runId,
    run: runRead.state === "ok" ? runRead.run : null,
    runState: runRead.state,
    runReason: runRead.reason,
    tasks: report.tasks,
    deferredCount: maintenance.deferred,
  });
  // A state that could not be read is a FAILED READING of this carrier, exactly like a false
  // boolean above: without this, 「四态缺席」 and 「四态合格」 would be the same document (硬规则 3b).
  for (const key of Object.keys(GOAL_STATE_VOCABULARY) as Array<keyof GoalCarrierStates>) {
    const entry = states[key];
    if (entry.state === "not-evaluated") failures.push(`states.${key}=not-evaluated (${entry.reason ?? "no reason recorded"})`);
  }

  return {
    schema: REPORT_GOAL_CARRIER_SCHEMA,
    goal: REPORT_GOAL_CARRIER_GOAL,
    generatedAt: now().toISOString(),
    runId: report.runId,
    reportId: report.reportId,
    evaluated: failures.length === 0,
    reason: failures.length === 0 ? null : `not evaluated: ${failures.join("; ")}`,
    // Recorded as DECLARED, never normalized: a non-positive/number-less declaration is a bad
    // declaration and stays visible as `null` (AC-991 then refuses it as a cadence).
    refreshIntervalMinutes: typeof options.refreshIntervalMinutes === "number" && Number.isFinite(options.refreshIntervalMinutes) && options.refreshIntervalMinutes > 0
      ? options.refreshIntervalMinutes
      : null,
    // AC-1012: read (not declared, not constant) from the producer in THIS carrier's root — the
    // block is written unconditionally, so its absence always means 「an older writer」.
    producerBinding: buildGoalCarrierProducerBinding(root),
    maintenance,
    report: reportBlock,
    delivery,
    states,
  };
}

/** Install the carrier atomically. ONE writer: the report service's write phase — and SINCE AC-1009
 *  only for a run that resumed an interrupted one (see the install gate in `executeReportRun`). This
 *  function itself is gate-free on purpose: it is the primitive, and callers that are not an
 *  execution (tests, a projection drill) must be able to install a carrier without pretending to be
 *  a recovered run. */
export function writeGoalCarrier(root: string, carrier: GoalReportCarrier): { path: string; written: boolean } {
  if (carrier.schema !== REPORT_GOAL_CARRIER_SCHEMA || carrier.goal !== REPORT_GOAL_CARRIER_GOAL) {
    throw new Error(`report goal carrier: refusing to write a ${String(carrier.schema)} document for goal ${String(carrier.goal)}`);
  }
  const file = path.join(root, REPORT_LAYOUT.goalCarrierFile);
  writeJsonAtomic(file, carrier);
  return { path: file, written: true };
}

export function isGoalCarrierDocument(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return (
    rec.schema === REPORT_GOAL_CARRIER_SCHEMA &&
    rec.goal === REPORT_GOAL_CARRIER_GOAL &&
    Boolean(rec.maintenance) && typeof rec.maintenance === "object" &&
    Boolean(rec.report) && typeof rec.report === "object" &&
    Boolean(rec.delivery) && typeof rec.delivery === "object"
  );
}

export type GoalCarrierReadState = "ok" | "absent" | "unreadable";

/** AC-1012: the producer-binding reading. THREE values, ⛔ never a boolean (硬规则 3b):
 *    bound    ⇒ the carrier names a 40-hex producer blob
 *    unbound  ⇒ the carrier HAS the block but its `producerSha` is not a readable blob id
 *    absent   ⇒ the carrier carries no block at all (written before AC-1012, or no carrier)
 * 「block absent」 and 「identity unreadable」 are different facts about different writers, and
 * neither is 「current」: only `bound` + a sha equal to the on-disk producer is. */
export type ProducerBindingState = "bound" | "unbound" | "absent";

/** A carrier that is absent / unreadable / not a carrier document has no producer block to read:
 *  `absent` with the file-level reason (⛔ never silently 「bound」). */
function absentProducerBinding(reason: string): { producerSha: null; producerBindingState: ProducerBindingState; producerBindingReason: string } {
  return { producerSha: null, producerBindingState: "absent", producerBindingReason: reason };
}

/** Read a carrier's `producerBinding` block without trusting it blindly: a missing block is
 *  `absent` (legacy writer), a block whose `producerSha` is not 40-hex is `unbound`, and only a
 *  40-hex sha is `bound`. Every non-`bound` state carries a NAMED reason — a reader must be able to
 *  say WHY the identity is unusable without re-parsing the document. */
function readProducerBinding(
  value: unknown,
  where: string,
): { producerSha: string | null; producerBindingState: ProducerBindingState; producerBindingReason: string | null } {
  if (value === undefined || value === null) {
    return absentProducerBinding(
      `${where} carries no producerBinding — a carrier written by an older ${GOAL_CARRIER_PRODUCER_REL} is indistinguishable from a current one`,
    );
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    return {
      producerSha: null,
      producerBindingState: "unbound",
      producerBindingReason: `${where} has producerBinding=${JSON.stringify(value)}, which is not an object`,
    };
  }
  const rec = value as Record<string, unknown>;
  if (typeof rec.producerSha === "string" && /^[0-9a-f]{40}$/.test(rec.producerSha)) {
    return { producerSha: rec.producerSha, producerBindingState: "bound", producerBindingReason: null };
  }
  const named = typeof rec.reason === "string" && rec.reason.trim() !== "" ? rec.reason : null;
  return {
    producerSha: null,
    producerBindingState: "unbound",
    producerBindingReason:
      named ?? `${where} has producerBinding.producerSha=${JSON.stringify(rec.producerSha ?? null)} — the producer identity is unreadable`,
  };
}

/** The carrier read, WITH its four-state block. `states` is never null: a carrier that is absent,
 *  unreadable, or written before the block existed reads as four `not-evaluated` entries with the
 *  reason — ⛔ never as four `none`s (「块缺席」 and 「四态皆正常」 must not be the same value). */
export interface GoalCarrierRead {
  state: GoalCarrierReadState;
  carrier: GoalReportCarrier | null;
  reason: string | null;
  states: GoalCarrierStates;
  /** AC-1012: the carrier's own `producerBinding.producerSha` when it is a readable blob id. */
  producerSha: string | null;
  producerBindingState: ProducerBindingState;
  /** Why the binding is absent/unbound (null ⇔ bound). */
  producerBindingReason: string | null;
}

/** Read a carrier's `states` block WITHOUT trusting it blindly: a malformed/missing block reads as
 *  four `not-evaluated`. A well-formed block is returned AS STORED (so a reader and the file agree
 *  byte-for-byte — the three delivery surfaces deep-equal this object against the carrier's own). */
function readStatesBlock(value: unknown, where: string): GoalCarrierStates {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return notEvaluatedGoalStates(`${where} carries no states block — failed / cancelled / not-evaluated usage / deferred sections cannot be read from it`);
  }
  const rec = value as Record<string, unknown>;
  for (const [key, vocabulary] of Object.entries(GOAL_STATE_VOCABULARY)) {
    const entry = rec[key];
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      return notEvaluatedGoalStates(`${where} has no states.${key}`);
    }
    const state = (entry as Record<string, unknown>).state;
    if (typeof state !== "string" || !vocabulary.includes(state)) {
      return notEvaluatedGoalStates(`${where} has states.${key}.state=${JSON.stringify(state ?? null)}, which is not one of ${vocabulary.join("|")}`);
    }
    if (state === "not-evaluated") {
      const reason = (entry as Record<string, unknown>).reason;
      if (typeof reason !== "string" || reason.trim() === "") {
        return notEvaluatedGoalStates(`${where} has states.${key}=not-evaluated with no reason`);
      }
    }
  }
  return value as GoalCarrierStates;
}

/** Read the carrier. Three states, never conflated (硬规则 3b): a malformed document is
 *  `unreadable`, NOT `absent` — 「no carrier yet」 and 「a carrier nothing can parse」 are different
 *  facts, and only the first one is the honest not-evaluated state. */
export function readGoalCarrier(root: string): GoalCarrierRead {
  const file = path.join(root, REPORT_LAYOUT.goalCarrierFile);
  if (!fs.existsSync(file)) {
    const reason = `no report goal carrier at ${REPORT_LAYOUT.goalCarrierFile}`;
    return { state: "absent", carrier: null, reason, states: notEvaluatedGoalStates(reason), ...absentProducerBinding(reason) };
  }
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    const reason = `unreadable: ${(e as Error).message}`;
    return { state: "unreadable", carrier: null, reason, states: notEvaluatedGoalStates(reason), ...absentProducerBinding(reason) };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    const reason = `unparseable JSON: ${(e as Error).message}`;
    return { state: "unreadable", carrier: null, reason, states: notEvaluatedGoalStates(reason), ...absentProducerBinding(reason) };
  }
  if (!isGoalCarrierDocument(parsed)) {
    const reason = `not a ${REPORT_GOAL_CARRIER_SCHEMA} document for ${REPORT_GOAL_CARRIER_GOAL}`;
    return { state: "unreadable", carrier: null, reason, states: notEvaluatedGoalStates(reason), ...absentProducerBinding(reason) };
  }
  const carrier = parsed as GoalReportCarrier;
  return {
    state: "ok",
    carrier,
    reason: null,
    states: readStatesBlock(carrier.states, REPORT_LAYOUT.goalCarrierFile),
    ...readProducerBinding(carrier.producerBinding, REPORT_LAYOUT.goalCarrierFile),
  };
}

/**
 * The four states a delivery surface publishes for ONE report run: the carrier's own block, when
 * that carrier describes the same run. Any other situation (no carrier, unreadable carrier, a
 * carrier for a DIFFERENT run, a carrier with no states block) reads as four `not-evaluated`
 * entries — the surfaces never fall back to a report-derived guess, because the whole point of the
 * block is that it is the carrier's claim about its own run.
 */
export function readGoalStates(root: string, docRunId: string): GoalCarrierStates {
  const read = readGoalCarrier(root);
  if (read.state !== "ok" || !read.carrier) return read.states;
  if (read.carrier.runId !== docRunId) {
    return notEvaluatedGoalStates(`the carrier at ${REPORT_LAYOUT.goalCarrierFile} describes run ${read.carrier.runId}, not ${docRunId || "(no run)"}`);
  }
  return read.states;
}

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
  const goalStates = readGoalStates(root, id);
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
  const goalStates = readGoalStates(root, latest.pointer.runId);
  const report = readReport(root, latest.pointer.runId);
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
    goalStates: readGoalStates(root, id),
    reason,
  };
}

// ── PROVISIONAL PREVIEWS OVER A WARMUP SNAPSHOT ──────────────────────────────────────────────
//
// (task gap-quay-partial-report-during-warmup, GOAL-920)
//
// ── WHAT THIS ANSWERS ────────────────────────────────────────────────────────────────────────
// On a multi-project cold start the extraction cache is filled section-by-section over hours. Until
// every section has an extraction the formal full-history report cannot be produced (its map phase
// requires complete coverage). An operator still needs a useful, citeable reading NOW — so a preview
// covers exactly what the warmup has already extracted, names everything it does NOT cover and why,
// and carries `provisional:true` so it can never be read as the formal report.
//
// ── THE ONE BOUNDARY THIS FILE ENFORCES (mechanism, not discipline) ───────────────────────────
// `buildReportPreview` never calls `writeLatest` / `writeReport`, and the preview document has NO
// latest field. The formal pointer can only move in `executeReportRun`'s write phase — after the
// real map/reduce (model synthesis when `--model`) AND `verifyClaims` succeeded. A preview that
// covers 100% of its snapshot therefore reads `complete:true` and STILL leaves latest untouched: the
// two readings (`coverageComplete`, `formalPublication.requiredBeforeLatest`) are separate fields.
//
// ── WHY A PREVIEW MAKES ZERO MODEL CALLS ────────────────────────────────────────────────────
// A preview is produced WHILE a warmup drain is calling a launcher; adding launcher calls per preview
// revision would contend with the drain and make 「provisional」 cost as much as the formal report.
// The map/reduce over the already-extracted objects is deterministic (the cache's own claims plus
// cited section text), and `synthesis.modelCalls:0` states that reading on every preview. The MODEL
// half of the formal report is untouched: `formalPublication` names it as a missing precondition.

export const PREVIEW_COMMAND = "report preview";

export interface PreviewBuildOptions {
  root: string;
  warmupRunId: string;
  now?: () => Date;
  /** Test seam: an already-open cache store. */
  store?: ReturnType<typeof createSemanticStore>;
  /** Persist the revision (default true). A read-only build still returns the document. */
  write?: boolean;
}

export interface PreviewLatestReading {
  state: "ok" | "absent" | "unreadable";
  runId: string | null;
  /** true ⇔ this build moved the formal pointer. Structurally always false — it is RETURNED (not
   *  asserted in prose) so a regression that moved it would show up in every caller's output. */
  movedByPreview: false;
}

export interface PreviewBuildResult {
  command: typeof PREVIEW_COMMAND;
  schema: "quay-report-preview-result/v1";
  evaluated: boolean;
  /** Why the build could not produce a document: `absent` (no such warmup run) ≠ `unreadable`. */
  state: "ok" | "absent" | "unreadable";
  warmupRunId: string;
  revisionId: string | null;
  predecessorRevisionId: string | null;
  /** true ⇔ this call CREATED the revision (false ⇔ the same coverage was already on disk). */
  written: boolean;
  preview: ReportPreviewDocument | null;
  latest: PreviewLatestReading;
  reason: string | null;
}

function previewLatestReading(root: string): PreviewLatestReading {
  const latest = readLatest(root);
  return { state: latest.state, runId: latest.pointer?.runId ?? null, movedByPreview: false };
}

/** The preview's state, DERIVED from the warmup run + its journal + its coverage. ⛔ Never passed
 *  in: a caller that could set 「complete」 could publish a partial reading as a whole one. */
function previewStateOf(warmupState: string, coverage: PreviewCoverage, attempted: number): PreviewState {
  const complete = coverage.covered === coverage.eligible;
  switch (warmupState) {
    case "running":
      // `queued` is not a guess: it is 「the drain has not started an attempt yet」, read from the
      // journal's attempt-start ledger (zero attempts ⇒ nothing is in flight).
      if (attempted === 0 && coverage.covered === 0) return "queued";
      return complete ? "complete" : "running";
    case "paused":
      return complete ? "complete" : "partial";
    case "completed":
      return complete ? "complete" : "partial";
    case "failed":
      return "failed";
    case "cancelled":
      return "cancelled";
    default:
      return "partial";
  }
}

/**
 * The revision this one grew out of — computed so a REBUILD lands on the same answer (an immutable
 * carrier whose id moved on every rebuild would make 「immutable revision」 unobservable):
 *
 *   1. the newest revision of the SAME warmup snapshot with STRICTLY SMALLER coverage — the
 *      「extraction kept arriving」 chain. (Strictly smaller, not 「different」: a later rebuild of an
 *      older revision must not suddenly point FORWARD at a bigger one.)
 *   2. otherwise the newest revision of the PREVIOUS warmup run (greatest `createdAt` below this
 *      run's) — the 「a later snapshot supersedes the earlier preview」 link. Both halves are read
 *      from immutable carriers, so re-running a build reproduces the same predecessor.
 */
function previewPredecessor(
  root: string,
  warmupSnapshotId: string,
  coverage: PreviewCoverage,
  warmupRunId: string,
  warmupRunCreatedAt: string,
): string | null {
  let bestWithinSnapshot: ReportPreviewDocument | null = null;
  for (const id of listPreviewRevisionIds(root)) {
    const read = readPreview(root, id);
    if (read.state !== "ok" || !read.preview) continue;
    if (read.preview.warmupSnapshotId !== warmupSnapshotId) continue;
    if (read.preview.coverage.covered >= coverage.covered) continue;
    if (bestWithinSnapshot === null || read.preview.generatedAt > bestWithinSnapshot.generatedAt) bestWithinSnapshot = read.preview;
  }
  if (bestWithinSnapshot) return bestWithinSnapshot.revisionId;

  const priorRuns = listWarmupRunIds(root)
    .map((id) => readWarmupRun(root, id))
    .filter((r) => r.run !== null && r.run.runId !== warmupRunId && r.run.createdAt < warmupRunCreatedAt)
    .map((r) => r.run!)
    .sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  for (const prior of priorRuns) {
    let newest: ReportPreviewDocument | null = null;
    for (const id of listPreviewRevisionIds(root)) {
      const read = readPreview(root, id);
      if (read.state !== "ok" || !read.preview || read.preview.warmupRunId !== prior.runId) continue;
      if (newest === null || read.preview.generatedAt > newest.generatedAt) newest = read.preview;
    }
    if (newest) return newest.revisionId;
  }
  return null;
}

/** Re-derive every citation of a preview from the FROZEN warmup targets + the cache. A citation is
 *  valid ⇔ (a) its identity is one of the snapshot's frozen targets, (b) the target's `sourceHash`
 *  and fingerprint are the ones the citation carries, and (c) the cache still resolves that
 *  fingerprint to the SAME object id, whose object exists on disk. */
function verifyPreviewCitations(
  items: readonly ReportItem[],
  targetsByIdentity: ReadonlyMap<string, { taskId: string; slot: string; occurrence: number; sourceHash: string; fingerprint: string }>,
  resolve: (fingerprint: string) => { state: string; objectId?: string },
  readObject: (objectId: string) => { objectId: string } | null,
): PreviewCitationReading {
  const invalid: Array<{ itemId: string; reason: string }> = [];
  let checked = 0;
  for (const item of items) {
    checked += 1;
    const c = item.citation;
    const key = [...targetsByIdentity.entries()].find(
      ([, t]) => t.taskId === c.taskId && t.slot === c.slot && t.occurrence === c.occurrence,
    )?.[1];
    if (!key) {
      invalid.push({ itemId: item.itemId, reason: `no frozen warmup target for ${c.taskId} ${c.slot}#${c.occurrence}` });
      continue;
    }
    if (key.fingerprint !== c.sectionKey) {
      invalid.push({ itemId: item.itemId, reason: `sectionKey ${c.sectionKey} is not the frozen fingerprint ${key.fingerprint}` });
      continue;
    }
    if (key.sourceHash !== c.sourceHash) {
      invalid.push({ itemId: item.itemId, reason: `sourceHash ${c.sourceHash} is not the frozen sourceHash ${key.sourceHash}` });
      continue;
    }
    if (!c.objectId) {
      invalid.push({ itemId: item.itemId, reason: "the citation names no extraction object" });
      continue;
    }
    const resolved = resolve(c.sectionKey);
    if (resolved.state !== "hit" || resolved.objectId !== c.objectId) {
      invalid.push({ itemId: item.itemId, reason: `the cache resolves ${c.sectionKey} to ${resolved.state}${resolved.objectId ? ` (${resolved.objectId})` : ""}, not to ${c.objectId}` });
      continue;
    }
    if (!readObject(c.objectId)) {
      invalid.push({ itemId: item.itemId, reason: `object ${c.objectId} is not readable from the cache` });
    }
  }
  return { evaluated: true, checked, valid: checked - invalid.length, invalid, reason: null };
}

/**
 * Build (and, by default, persist) ONE provisional preview revision over a warmup run's FROZEN
 * snapshot. The only input that decides coverage is the warmup snapshot + the extraction cache —
 * never the live store (a preview built from a live re-read would mix instants; AC3).
 */
export function buildReportPreview(options: PreviewBuildOptions): PreviewBuildResult {
  const root = options.root;
  const now = options.now ?? (() => new Date());
  const latest = previewLatestReading(root);
  const runRead = readWarmupRun(root, options.warmupRunId);
  if (!runRead.present) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-result/v1",
      evaluated: false,
      state: "absent",
      warmupRunId: options.warmupRunId,
      revisionId: null,
      predecessorRevisionId: null,
      written: false,
      preview: null,
      latest,
      reason: `no warmup run '${options.warmupRunId}' exists in this workspace`,
    };
  }
  if (runRead.error || !runRead.run) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-result/v1",
      evaluated: false,
      state: "unreadable",
      warmupRunId: options.warmupRunId,
      revisionId: null,
      predecessorRevisionId: null,
      written: false,
      preview: null,
      latest,
      reason: `warmup run '${options.warmupRunId}' is unreadable: ${runRead.error ?? "unknown"}`,
    };
  }
  const warmupRun = runRead.run;
  const snapRead = readWarmupSnapshot(root, options.warmupRunId);
  if (!snapRead.snapshot) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-result/v1",
      evaluated: false,
      state: "unreadable",
      warmupRunId: options.warmupRunId,
      revisionId: null,
      predecessorRevisionId: null,
      written: false,
      preview: null,
      latest,
      reason: `warmup run '${options.warmupRunId}' has no readable frozen snapshot (${snapRead.error ?? "absent"})`,
    };
  }
  const snapshot = snapRead.snapshot;
  const store = options.store ?? createSemanticStore({ root });
  const resolver = store.createResolver();
  const journal = foldWarmupJournal(root, options.warmupRunId);

  // Settlement facts the DRAIN recorded, by identity. A section whose attempts are EXHAUSTED is
  // `failed`, not `pending`: the operator's next action differs (inspect/fix vs. wait). A section
  // with a retryable failure still owed an attempt stays `pending` — but its last reason is carried
  // in `detail` (⛔ folding the two into one bucket would hide 「this keeps failing」).
  const settled = new Map<string, { cause: PreviewCause; detail: string | null }>();
  for (const target of snapshot.targets) {
    const attempts = journal.attemptsByIdentity.get(target.identity) ?? 0;
    const lastFailure = journal.lastFailure.get(target.identity) ?? null;
    const exhaustedFinal = journal.failedFinal.get(target.identity) ?? null;
    if (exhaustedFinal !== null) {
      settled.set(target.identity, { cause: "failed", detail: exhaustedFinal });
    } else if (lastFailure !== null && attempts >= warmupRun.config.maxAttempts) {
      settled.set(target.identity, { cause: "failed", detail: `${lastFailure} (attempt ${attempts}/${warmupRun.config.maxAttempts} — exhausted)` });
    } else if (journal.deferred.has(target.identity)) {
      settled.set(target.identity, { cause: "deferred", detail: journal.deferred.get(target.identity) ?? null });
    } else if (lastFailure !== null) {
      settled.set(target.identity, { cause: "pending", detail: `${lastFailure} (attempt ${attempts}/${warmupRun.config.maxAttempts} — a retry is still owed)` });
    }
  }

  const built = buildPreviewUnits({
    targets: snapshot.targets,
    resolve: (fingerprint) => {
      const resolved = resolver(fingerprint);
      if (resolved.state === "hit" && resolved.objectId) {
        return { state: "hit", objectId: resolved.objectId, payload: resolved.object?.payload ?? null };
      }
      return { state: resolved.state === "tombstoned" ? "tombstoned" : resolved.state === "dangling" ? "dangling" : "miss" };
    },
    settled,
  });

  // The map/reduce over the INCLUDED units only. A plan that cannot fit FAILS the preview by name
  // (it is never silently truncated) — the same rule the formal run applies.
  const plan = planMapReduce(built.units);
  if (!plan.evaluated) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-result/v1",
      evaluated: false,
      state: "unreadable",
      warmupRunId: options.warmupRunId,
      revisionId: null,
      predecessorRevisionId: null,
      written: false,
      preview: null,
      latest,
      reason: `the preview's map/reduce plan does not fit: ${plan.reason ?? "unknown"}`,
    };
  }
  const unitById = new Map(built.units.map((u) => [u.unitId, u]));
  const executed = deterministicExecute(plan, unitById);
  const items: ReportItem[] = [
    ...executed.claims,
    ...executed.sections.map((s) => ({
      schema: "quay-report-item/v1" as const,
      itemId: s.itemId,
      kind: "section" as const,
      text: s.text,
      citation: s.citation,
      state: s.state,
      level: 0,
      source: "section" as const,
    })),
  ].sort((a, b) => (a.itemId < b.itemId ? -1 : 1));

  const targetsByIdentity = new Map(
    snapshot.targets.map((t) => [t.identity, { taskId: t.taskId, slot: t.slot, occurrence: t.occurrence, sourceHash: t.sourceHash, fingerprint: t.fingerprint }]),
  );
  const citations = verifyPreviewCitations(items, targetsByIdentity, resolver, (objectId) => store.readObject(objectId));

  const coverageComplete = built.coverage.covered === built.coverage.eligible;
  const warmupSnapshotId = `warmup-snap:${sha256Hex(stableStringify(snapshot))}`;
  const state = previewStateOf(warmupRun.state, built.coverage, journal.attemptsByIdentity.size);
  const predecessorRevisionId = previewPredecessor(root, warmupSnapshotId, built.coverage, warmupRun.runId, warmupRun.createdAt);
  const contract = {
    servedModel: snapshot.contract.servedModel,
    extractionContract: snapshot.contract.extractionContract,
    promptSchema: snapshot.contract.promptSchema,
    canonicalizationVersion: snapshot.contract.canonicalizationVersion,
  };
  const requiredBeforeLatest: string[] = [];
  if (!coverageComplete) {
    requiredBeforeLatest.push(
      `coverage is ${built.coverage.covered}/${built.coverage.eligible} of the frozen snapshot — the formal report needs every eligible section extracted`,
    );
  }
  requiredBeforeLatest.push(
    "a full `quay report run --model` over a COMPLETE snapshot (Claude map/reduce), whose citation validation must pass — a preview never calls a model and never publishes `latest`",
  );

  const draft: Omit<ReportPreviewDocument, "revisionId"> = {
    schema: REPORT_PREVIEW_SCHEMA,
    predecessorRevisionId,
    warmupRunId: options.warmupRunId,
    warmupSnapshotId,
    warmupState: warmupRun.state,
    workspaceScope: snapshot.workspaceScope,
    frozenAt: snapshot.frozenAt,
    generatedAt: now().toISOString(),
    state,
    provisional: true,
    complete: coverageComplete,
    contract,
    coverage: built.coverage,
    omissions: built.omissions,
    included: built.included,
    includedObjectIds: built.included.map((i) => i.objectId),
    items,
    citations,
    mapReduce: { units: built.units.length, mapBatches: plan.batches.length, reduceLevels: plan.reduce.levels.length, truncated: false },
    synthesis: {
      source: "deterministic",
      modelCalls: 0,
      reason: "a preview covers already-extracted objects without a model call; the formal report is the Claude synthesis",
    },
    formalPublication: {
      coverageComplete,
      requiresModelSynthesis: true,
      requiresCitationValidation: true,
      requiredBeforeLatest,
      reason: coverageComplete
        ? "the frozen snapshot is fully extracted; the FORMAL report still requires a Claude map/reduce run over it plus citation validation — publishing `latest` is that run's write phase, never a preview's"
        : `provisional: ${built.coverage.covered}/${built.coverage.eligible} eligible section(s) extracted`,
    },
  };
  const preview: ReportPreviewDocument = { ...draft, revisionId: computePreviewRevisionId(draft) };
  let written = false;
  if (options.write !== false) {
    written = writePreview(root, preview).created;
  }
  return {
    command: PREVIEW_COMMAND,
    schema: "quay-report-preview-result/v1",
    evaluated: true,
    state: "ok",
    warmupRunId: options.warmupRunId,
    revisionId: preview.revisionId,
    predecessorRevisionId,
    written,
    preview,
    latest: previewLatestReading(root),
    reason: null,
  };
}

// ── reading a preview: revision / latest / staleness ─────────────────────────────────────────

export interface PreviewShowDocument {
  command: typeof PREVIEW_COMMAND;
  schema: "quay-report-preview-show/v1";
  state: "ok" | "absent" | "unreadable";
  evaluated: boolean;
  revisionId: string | null;
  warmupRunId: string | null;
  preview: ReportPreviewDocument | null;
  latest: PreviewLatestReading;
  reason: string | null;
}

/** Read ONE preview revision (`revisionId`), or the newest revision for a warmup run. */
export function showReportPreview(root: string, options: { revisionId?: string | null; warmupRunId?: string | null } = {}): PreviewShowDocument {
  const read = options.revisionId
    ? readPreview(root, options.revisionId)
    : latestPreview(root, { warmupRunId: options.warmupRunId ?? null });
  if (read.state !== "ok" || !read.preview) {
    return {
      command: PREVIEW_COMMAND,
      schema: "quay-report-preview-show/v1",
      state: read.state === "unreadable" ? "unreadable" : "absent",
      evaluated: false,
      revisionId: options.revisionId ?? null,
      warmupRunId: options.warmupRunId ?? null,
      preview: null,
      latest: previewLatestReading(root),
      reason: read.reason,
    };
  }
  return {
    command: PREVIEW_COMMAND,
    schema: "quay-report-preview-show/v1",
    state: "ok",
    evaluated: true,
    revisionId: read.preview.revisionId,
    warmupRunId: read.preview.warmupRunId,
    preview: read.preview,
    latest: previewLatestReading(root),
    reason: null,
  };
}

export interface PreviewStalenessReading {
  state: "current" | "stale" | "unknown";
  evaluated: boolean;
  /** Identities frozen in the preview whose live semantic input no longer matches. */
  changed: string[];
  /** Sections the live store has that the frozen snapshot did not. */
  added: number;
  /** Snapshot tasks that no longer exist in the live store (or lost every section). */
  removed: string[];
  reason: string | null;
}

/**
 * Is a preview still a reading of the LIVE store? A task edit after the warmup snapshot makes the
 * preview STALE — it is never rewritten (the revision is immutable); a later warmup snapshot is the
 * thing that produces a new revision. `currentTasks === null` means the live store could not be
 * read: that is `unknown`, ⛔ never `current` (硬规则 3b).
 */
export function previewStaleness(preview: ReportPreviewDocument, currentTasks: readonly TaskLike[] | null): PreviewStalenessReading {
  if (currentTasks === null) {
    return { state: "unknown", evaluated: false, changed: [], added: 0, removed: [], reason: "the live task store could not be read" };
  }
  const liveByIdentity = new Set<string>();
  const liveTasks = new Set<string>();
  for (const task of currentTasks) {
    liveTasks.add(String(task.id));
    const keys = buildTaskSemanticKeys({
      workspaceScope: preview.workspaceScope,
      task,
      servedModel: preview.contract.servedModel,
      canonicalizationVersion: preview.contract.canonicalizationVersion,
      extractionContract: preview.contract.extractionContract,
      promptSchema: preview.contract.promptSchema,
    });
    for (const { section, fingerprint } of keys.sections) {
      liveByIdentity.add(semanticIdentity(keys.taskId, section.slot, section.occurrence, fingerprint.key));
    }
  }
  const frozen = [
    ...preview.included.map((i) => ({ identity: i.identity, taskId: i.taskId })),
    ...preview.omissions.map((o) => ({ identity: o.identity, taskId: o.taskId })),
  ];
  const frozenIdentities = new Set(frozen.map((f) => f.identity));
  const changed = frozen.filter((f) => !liveByIdentity.has(f.identity)).map((f) => f.identity);
  const frozenTasks = new Set(frozen.map((f) => f.taskId));
  const removed = [...frozenTasks].filter((id) => !liveTasks.has(id));
  const added = [...liveByIdentity].filter((identity) => !frozenIdentities.has(identity) && identity.split("|")[0] !== undefined && frozenTasks.has(identity.split("|")[0])).length;
  const stale = changed.length > 0 || removed.length > 0 || added > 0;
  return {
    state: stale ? "stale" : "current",
    evaluated: true,
    changed,
    added,
    removed,
    reason: stale
      ? `the live store has moved since the warmup snapshot (${changed.length} changed, ${added} added, ${removed.length} removed) — the preview is a retained reading, not a current one`
      : null,
  };
}

// ── selecting WHICH workspace of a multi-workspace warmup a preview covers ──────────────────

export interface PreviewWorkspaceResolution {
  ok: boolean;
  name: string | null;
  root: string | null;
  warmupRunId: string | null;
  projectsRunId: string | null;
  reason: string | null;
}

/**
 * Resolve `--workspace <name|path>` against the newest multi-workspace warmup run under `hostRoot`.
 * A preview is per-workspace (its cache, its snapshot, its formal latest), so a multi-project
 * operator must say WHICH project; a bare path is accepted when it resolves to a listed workspace.
 */
export function resolvePreviewWorkspace(hostRoot: string, selector: string): PreviewWorkspaceResolution {
  const trimmed = String(selector ?? "").trim();
  if (trimmed === "") return { ok: false, name: null, root: null, warmupRunId: null, projectsRunId: null, reason: "--workspace requires a workspace name or path" };
  const runIds = listProjectsRunIds(hostRoot).slice().sort().reverse();
  let seenAny = false;
  const known: string[] = [];
  for (const runId of runIds) {
    const read = readProjectsRun(hostRoot, runId);
    if (read.error || !read.run) continue;
    seenAny = true;
    for (const ws of read.run.workspaces) {
      known.push(ws.name);
      const matches = ws.name === trimmed || ws.realRoot === trimmed || ws.root === trimmed || ws.rootGiven === trimmed;
      if (matches) return { ok: true, name: ws.name, root: ws.realRoot, warmupRunId: ws.warmupRunId, projectsRunId: runId, reason: null };
    }
  }
  return {
    ok: false,
    name: null,
    root: null,
    warmupRunId: null,
    projectsRunId: null,
    reason: seenAny
      ? `no workspace '${trimmed}' in this host's multi-workspace warmup runs (known: ${[...new Set(known)].join(", ") || "none"})`
      : `no readable multi-workspace warmup run exists under ${hostRoot}`,
  };
}

/** The warmup runs a preview can be built over, with the reading each one would produce. */
export interface PreviewRunRow {
  warmupRunId: string;
  state: string;
  frozenAt: string | null;
  eligible: number;
  covered: number;
  revisions: number;
}

export function listPreviewRuns(root: string): { command: typeof PREVIEW_COMMAND; schema: "quay-report-preview-runs/v1"; evaluated: boolean; runs: PreviewRunRow[] } {
  const runs: PreviewRunRow[] = [];
  const store = createSemanticStore({ root });
  const resolver = store.createResolver();
  for (const runId of listWarmupRunIds(root)) {
    const read = readWarmupRun(root, runId);
    if (read.error || !read.run) {
      runs.push({ warmupRunId: runId, state: "unreadable", frozenAt: null, eligible: 0, covered: 0, revisions: 0 });
      continue;
    }
    const snap = readWarmupSnapshot(root, runId).snapshot;
    let covered = 0;
    for (const target of snap?.targets ?? []) if (resolver(target.fingerprint).state === "hit") covered += 1;
    const revisions = listPreviewRevisionIds(root).filter((id) => {
      const p = readPreview(root, id);
      return p.state === "ok" && p.preview?.warmupRunId === runId;
    }).length;
    runs.push({ warmupRunId: runId, state: read.run.state, frozenAt: snap?.frozenAt ?? null, eligible: snap?.targets.length ?? 0, covered, revisions });
  }
  return { command: PREVIEW_COMMAND, schema: "quay-report-preview-runs/v1", evaluated: true, runs };
}

/** Exported for tests and consumers that need the cache layout without reaching into the store. */
export { REPORT_LAYOUT };
