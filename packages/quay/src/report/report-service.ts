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

import { createSemanticStore } from "../semantic/semantic-store.ts";
import type { TaskLike } from "../semantic/semantic-fingerprint.ts";
import path from "node:path";
import { freezeTaskReading, readFrozenSnapshot, sha256Hex, writeFrozenSnapshot, REPORT_LAYOUT, type FrozenSnapshot } from "./report-snapshot.ts";
import { planMapReduce, type MapReducePlan, type PlannerBudget } from "./report-planner.ts";
import { buildReportUnits, deterministicExecute, executeWithModel, REPORT_CANCELLED_MESSAGE, verifyClaims, type BuiltUnits, type CitationVerification, type ModelCall, type ReportCoverage, type ReportItem, type ReportTaskRow, type SectionItem } from "./report-map-reduce.ts";
import { assessLatestEligibility, computeReportId, readReport, writeAnalyzerArtifact, writeReport, type ReportDocument } from "./report-run-store.ts";
import { makeRunId, createRunManifest, readRun, reportRunProvenance, writeRun } from "./run-store/run-manifest.ts";
import { danglingStartedPhase, executorAlive, resumedFromPhaseOf } from "./run-store/run-recovery.ts";
import { isCancelRequested } from "./run-store/cancel-fact.ts";
import { writeAnalyzerLatest, writeLatest } from "./run-store/latest-pointer.ts";
import { analyzerShardCacheKey, readAnalyzerShard, writeAnalyzerShard, ANALYZER_SHARD_SCHEMA, type AnalyzerShardIdentity } from "./run-store/model-shards.ts";
import { analyzerReportFilePath } from "./run-store/layout.ts";
import {
  LEGACY_CLAIMS_KIND,
  dispatchAnalyzerAdapter,
  isAnalyzerRefusal,
  refuseAnalyzer,
  shippingAnalyzerAdapters,
  type AnalyzerAdapter,
  type AnalyzerAdapterRegistry,
  type AnalyzerPlan,
  type AnalyzerRefusal,
} from "../semantic/domain-history/analyzer.ts";
import {
  DETERMINISTIC_SYNTHESIS,
  RUN_STEPS,
  emptyProgress,
  tokenReading,
  type AnalyzerRunState,
  type AnalyzerShardPlan,
  type ContractVersions,
  type ModelCallRecord,
  type RunManifest,
  type RunRecovery,
  type RunStep,
  type SynthesisPlan,
  type TokenReading,
} from "./run-store/types.ts";
import { createReportModelCall, resolveReportModelHostArgv } from "./report-model-call.ts";
import { REPORT_MAP_REDUCE_JOB, REPORT_SYNTHESIZER_ROLE, reportJobProvenance, reportTransportFor, SERVED_MODEL_NOT_READ } from "../core/profile-roles.ts";
import { resolveExtractionNamespace } from "./report-namespace.ts";
import type { ExtractionNamespace, NamespaceResolution } from "./report-namespace.ts";
import { buildGoalCarrier, writeGoalCarrier } from "./report-goal-carrier.ts";

export const REPORT_HISTORY_COMMAND = "report run";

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
  /** WHICH analyzer executes (GOAL-932 / AC-1103). Omitted ⇒ the legacy claims analyzer, whose
   *  behaviour and carriers are unchanged. A kind this runtime has no EXECUTABLE adapter for is a
   *  named refusal at prepare time — ⛔ never a run that would later publish an empty report. */
  analyzerKind?: string;
  /** The analyzer adapters this process may execute. Omitted ⇒ the SHIPPING registry, which carries
   *  the legacy claims path and NOTHING else: a domain run is therefore only reachable when a caller
   *  registers its own (recorded-answer) adapter — 「不是发货能力」 is the point. */
  analyzerAdapters?: AnalyzerAdapterRegistry;
}

/** A NAMED analyzer refusal. It carries the seam's closed `code`, so a caller (and the CLI's exit
 *  code) can tell 「问错了 kind」 from 「这个 kind 还不能运行」 without parsing prose. */
export class AnalyzerRefusalError extends Error {
  readonly code: string;
  readonly subject: string;
  constructor(refusal: AnalyzerRefusal) {
    super(`${refusal.code}: ${refusal.subject}: ${refusal.reason}`);
    this.name = "AnalyzerRefusalError";
    this.code = refusal.code;
    this.subject = refusal.subject;
  }
}

export interface PreparedRun {
  run: RunManifest;
  snapshot: FrozenSnapshot;
  runId: string;
}

/** The legacy claims analyzer's codec identity. It is the report codec the claims pipeline has
 *  always used; recorded on the manifest so an analyzer run and a claims run are distinguishable
 *  (⛔ an omitted field would make the two shapes identical). */
export const CLAIMS_ANALYZER_REGISTRATION_ID = "analyzer/claims-grounded-report/v1";
export const CLAIMS_ANALYZER_SCHEMA = "quay-report/v1";
export const CLAIMS_CODEC_VERSION = "quay-report-codec/v1";
export const CLAIMS_PROMPT_VERSION = "quay-report-prompt/v1";

/** The analyzer block a run is created with. An omitted kind yields the LEGACY claims state, whose
 *  plan/frozen-input slots stay `null` until (and unless) the claims phases fill them: the claims
 *  pipeline plans via `planMapReduce`, not via this seam. */
function initialAnalyzerState(kind: string, adapter: AnalyzerAdapter | null): AnalyzerRunState {
  if (adapter === null) {
    return {
      kind: LEGACY_CLAIMS_KIND,
      registrationId: CLAIMS_ANALYZER_REGISTRATION_ID,
      schema: CLAIMS_ANALYZER_SCHEMA,
      producerVersion: CLAIMS_PROMPT_VERSION,
      codecVersion: CLAIMS_CODEC_VERSION,
      promptVersion: CLAIMS_PROMPT_VERSION,
      implementation: "legacy-claims",
      transport: { mode: "none", reason: "the legacy claims analyzer runs the report service's own map/reduce path; this seam does not carry its shards" },
      frozenInput: null,
      plan: null,
      cacheIdentity: null,
      shards: null,
      publication: null,
      latest: null,
      refusal: null,
    };
  }
  return {
    kind: adapter.kind,
    registrationId: adapter.registrationId,
    schema: adapter.schema,
    producerVersion: adapter.producerVersion,
    codecVersion: adapter.codecVersion,
    promptVersion: adapter.promptVersion,
    implementation: adapter.implementation,
    transport: adapter.transport,
    frozenInput: null,
    plan: null,
    cacheIdentity: null,
    shards: null,
    publication: null,
    latest: null,
    refusal: null,
  };
}

/**
 * Resolve the analyzer a PREPARE (or an execute) must use.
 *
 * The two registries answer two different questions and are both consulted: the CAPABILITY registry
 * says whether the kind is a contract kind at all (`unknown-kind`) and whether this Quay can run it
 * (`unimplemented-kind`), while the ADAPTER registry says whether *this process* has executable code
 * for it (`unregistered-kind`). The shipping adapter registry carries no domain adapter, so the
 * default path refuses a domain run by name — the capability lie this task must not introduce.
 */
export function resolveAnalyzerAdapterFor(
  registry: AnalyzerAdapterRegistry,
  kind: string | null | undefined,
): { ok: true; adapter: AnalyzerAdapter | null } | AnalyzerRefusal {
  const requested = kind ?? LEGACY_CLAIMS_KIND;
  if (requested === LEGACY_CLAIMS_KIND) return { ok: true, adapter: null };
  const dispatched = dispatchAnalyzerAdapter(registry, requested);
  if (isAnalyzerRefusal(dispatched)) {
    // A contract kind with no executable adapter is 「本运行时没有可执行的适配器」 — named, and
    // distinct from a typo (which `dispatchAnalyzerAdapter` already reports as `unknown-kind`).
    if (dispatched.code === "unregistered-kind") {
      return refuseAnalyzer(
        "unimplemented-kind",
        requested,
        `${dispatched.reason}; this runtime executes only the legacy claims analyzer in its shipping registry (a registered domain GENERATOR arrives with a later cohort — recording answers by hand cannot be read as generation)`,
      );
    }
    return dispatched;
  }
  return { ok: true, adapter: dispatched.value };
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
  // ── THE ANALYZER IS RESOLVED BEFORE ANYTHING IS PERSISTED ──────────────────────────────────
  // A refusal here leaves NO run on disk: 「问了一个跑不了的 kind」 does not mint a durable id that a
  // later reader could mistake for a run in progress.
  const resolved = resolveAnalyzerAdapterFor(options.analyzerAdapters ?? shippingAnalyzerAdapters(), options.analyzerKind);
  if (isAnalyzerRefusal(resolved)) throw new AnalyzerRefusalError(resolved);
  const adapter = resolved.adapter;
  const analyzer = initialAnalyzerState(options.analyzerKind ?? LEGACY_CLAIMS_KIND, adapter);
  // ── THE FROZEN PLAN IS ACCEPTED *BEFORE* PREPARE RETURNS (Plan 4) ─────────────────────────
  // A detached start must hand back a run whose plan/budgets/frozen-input are already durable, so
  // the child executes what the caller accepted — ⛔ it never re-plans. A plan that cannot be built
  // (unreadable input, a shard that does not fit the budget) is a named refusal here, too.
  if (adapter !== null) {
    const frozen = adapter.buildFrozenInput(snapshot);
    if (isAnalyzerRefusal(frozen)) throw new AnalyzerRefusalError(frozen);
    const planned = adapter.plan(frozen.value);
    if (isAnalyzerRefusal(planned)) throw new AnalyzerRefusalError(planned);
    analyzer.frozenInput = { inputHash: frozen.value.inputHash, observedThrough: frozen.value.observedThrough, rows: frozen.value.rows };
    analyzer.plan = { fingerprint: planned.value.fingerprint, budget: planned.value.budget, estimatedTokens: planned.value.estimatedTokens, shards: planned.value.shards };
    analyzer.cacheIdentity = analyzerCacheIdentity(adapter, planned.value.fingerprint);
  }
  const run = createRunManifest({
    runId,
    snapshotId: snapshot.snapshotId,
    provider: options.provider,
    namespace: options.namespace,
    execution: options.execution ?? "inline",
    now,
    synthesis: options.synthesis ?? DETERMINISTIC_SYNTHESIS,
    analyzer,
  });
  writeRun(options.root, run);
  return { run, snapshot, runId };
}

/** The shard cache identity axes a run's shards are keyed under (Plan 3). Computed once, persisted
 *  on the manifest, and re-derived on every execution from the SAME inputs. */
export function analyzerCacheIdentity(adapter: AnalyzerAdapter, planFingerprint: string): AnalyzerRunState["cacheIdentity"] {
  return {
    kind: adapter.kind,
    schema: adapter.schema,
    codecVersion: adapter.codecVersion,
    promptVersion: adapter.promptVersion,
    model: adapter.modelIdentity(),
    planFingerprint,
  };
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
  /** The analyzer adapters THIS process may execute. Omitted ⇒ the shipping registry (legacy claims
   *  only), so an analyzer run resumed in a fresh process must be handed its adapter explicitly —
   *  ⛔ a replay adapter is never silently invented from the manifest (an answer the caller did not
   *  record would be a fabricated reading). */
  analyzerAdapters?: AnalyzerAdapterRegistry;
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

  // ── WHICH ANALYZER EXECUTES IS THE MANIFEST'S DECISION (GOAL-932 / AC-1103) ─────────────────
  // ONE runtime: the ownership, executor-liveness, resume bookkeeping, phase records, cancel fact and
  // terminal `finalise` above/below are SHARED. The analyzer branch only supplies the middle of the
  // phase sequence (frozen input → accepted plan → shards → deterministic reduce → contract
  // validation → kind-isolated publication). ⛔ There is no second driver, no second store and no
  // second retry loop: a failure/cancel thrown here lands in the SAME catch below.
  //
  // An analyzer run needs its EXECUTABLE adapter in THIS process. The shipping registry carries only
  // the legacy claims path, so a run whose manifest names another kind without an adapter is refused
  // by name — ⛔ never executed as claims and never published as an empty artifact.
  const manifestAnalyzerKind = run.analyzer?.kind ?? LEGACY_CLAIMS_KIND;
  if (manifestAnalyzerKind !== LEGACY_CLAIMS_KIND) {
    return await executeAnalyzerRun({
      root,
      run,
      snapshot,
      now,
      begin,
      finish,
      checkpoint,
      checkCancel,
      options,
      resuming,
      resumedFromPhase,
      startedAll,
    });
  }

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
    // ── THE RUN'S OWN PROVENANCE IS WRITTEN BEFORE ANY CALL IS SPENT (GOAL-923 / AC-1045) ──────
    // job/role/transport are knowable HERE — the seam is chosen here — so they are persisted before
    // the first call: a run killed mid-map still says what it was and how its calls were carried.
    // `declaredModel`/`servedModel` are the fields that cannot be known yet (the per-shard host
    // reads the former off the launcher argv and the latter off the answer stream), so they start
    // as the honest 「nothing read yet」 and are PROJECTED on every manifest write from the attempt
    // ledger (`report-run-store.ts#reportRunProvenance`) — one reading, no second writer.
    // ⛔ A deterministic run keeps `provenance:null`: it carries no batch call, and minting a block
    // with a plausible role/model would be fabrication (硬规则 3b).
    const injectedCall = options.call !== null && options.call !== undefined;
    const host = injectedCall
      ? null
      : options.hostArgv !== undefined
        ? { argv: options.hostArgv, reason: options.hostArgv === null ? "the report model host is not available (explicit null)" : null }
        : resolveReportModelHostArgv();
    if (wantModel) {
      const transportRead = reportTransportFor({ injected: injectedCall, spawn: options.spawn ?? null, hostArgv: host ? host.argv : undefined });
      // The seam is stated here, then projected together with the ledger readings into the ONE
      // block the manifest carries (`reportRunProvenance`), so a run killed before its first call
      // still says what it was and how its calls were (or were not) carried.
      run.provenance = reportRunProvenance({
        ...run,
        provenance: {
          ...reportJobProvenance({
            declaredModel: null,
            // The plan's OWN declaration is recorded unchanged (⛔ no substitution: the guard above is
            // what refuses a model run that cannot name one; an injected seam records this job's role
            // because that is the identity the job owns, while its `transport:"injected"` says no
            // launcher was ever asked to carry it).
            role: synthesisPlan.role ?? REPORT_SYNTHESIZER_ROLE,
            transport: transportRead.transport,
            reason: transportRead.reason,
          }),
          // Nothing has been read through this carrier yet: the honest 「not read yet」 reading the
          // ledger projection replaces as soon as an attempt reports one (硬规则 3b).
          servedModel: null,
          servedModelReason: SERVED_MODEL_NOT_READ,
        },
      });
      writeRun(root, run);
    }
    if (!modelCall) {
      // `modelCall` is null ⇔ no seam was injected ⇒ the transport read above took the adapter
      // branch and `host` was resolved (a host that could not be resolved is `argv:null`, which the
      // adapter turns into a named failure — it is NOT "no host object").
      const resolvedHost = host ?? { argv: null, reason: "no report model host was resolved for this run" };
      // A record is flushed to the manifest IMMEDIATELY when it is a failure/reuse (the two states a
      // resume reader needs) and every 20 ok-records (so a long run does not rewrite a growing
      // manifest thousands of times). Phase boundaries always flush.
      let okSinceFlush = 0;
      const created = createReportModelCall({
        root,
        snapshotId: snapshot.snapshotId,
        hostArgv: resolvedHost.argv,
        hostUnavailableReason: resolvedHost.reason,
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
          // not read as `modelCalls:0` (硬规则 3b). The top-level provenance block is derived from
          // the SAME ledger at the same instant, so the summary can never lag the per-call rows it
          // summarises (AC-1046).
          if (record.status === "reused") run.progress.reusedShards = (run.progress.reusedShards ?? 0) + 1;
          else run.progress.modelCalls += 1;
          const provenance = reportRunProvenance(run);
          if (provenance !== null) run.provenance = provenance;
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

// ── THE ANALYZER PHASES (GOAL-932 / AC-1103) ─────────────────────────────────────────────────
//
// This is the SAME run, the SAME manifest writer, the SAME cancel fact, the SAME phase recorder and
// the SAME terminal `finalise` as the claims path — only the middle of the phase sequence differs,
// because a registered analyzer owns its codec, its plan and its artifact. The five honesty rules
// this function exists to keep:
//
//   1. THE ACCEPTED PLAN IS THE ONE THAT RUNS. `prepareReportRun` persisted the frozen input + plan
//      (and the detached start returned it), so execution RECOMPUTES the same plan from the same
//      frozen snapshot and refuses by name if it differs (`plan-fingerprint-mismatch`). ⛔ It never
//      silently re-plans against a shifted corpus and never swaps budgets.
//   2. A CACHE HIT IS NOT AN INVOCATION. `reused` and `replayed` are separate counts, written to the
//      shard cache only when a shard was really answered.
//   3. THE CONTRACT JUDGES THE ARTIFACT. Validation is the analyzer's own `validate` (the domain
//      contract's `validateDomainReport`), ⛔ never a second shape check here.
//   4. KIND-ISOLATED PUBLICATION. The artifact lives beside `run.json`; the pointer is
//      `analyzers/<kind>/latest.json`. The legacy claims `latest.json` and the GOAL-920 carrier are
//      NOT touched by this path — a domain success/failure/cancel cannot move them.
//   5. A FAILURE LEAVES EVIDENCE AND THE PREVIOUS LATEST. No artifact on failure, no pointer move.

interface AnalyzerExecutionContext {
  root: string;
  run: RunManifest;
  snapshot: FrozenSnapshot;
  now: () => Date;
  begin: (step: RunStep) => number | null;
  finish: (step: RunStep, attempt: number | null, tokens: TokenReading, note: string | null) => void;
  checkpoint: (step: RunStep) => void;
  checkCancel: () => void;
  options: ExecuteRunOptions;
  resuming: boolean;
  resumedFromPhase: RunStep | null;
  startedAll: number;
}

async function executeAnalyzerRun(context: AnalyzerExecutionContext): Promise<ExecuteRunResult> {
  const { root, run, snapshot, now, begin, finish, checkCancel, options, startedAll } = context;
  const state = run.analyzer;
  if (!state) {
    // Structurally unreachable (the branch is guarded by `run.analyzer?.kind`), but if a manifest is
    // edited on disk between the read and here, failing by NAME is the only honest answer.
    return finalise(root, run, "failed", { now, error: "analyzer-state-absent: the manifest named a non-default analyzer kind but carries no analyzer block", report: null, cancelled: false, usage: run.usage, startedAll });
  }
  // ── THIS PROCESS MUST HAVE THE EXECUTABLE ADAPTER ─────────────────────────────────────────
  const resolved = resolveAnalyzerAdapterFor(options.analyzerAdapters ?? shippingAnalyzerAdapters(), state.kind);
  if (isAnalyzerRefusal(resolved) || resolved.adapter === null) {
    const refusal = isAnalyzerRefusal(resolved) ? resolved : { code: "unimplemented-kind", subject: state.kind, reason: "no executable adapter was resolved in this process" };
    return finalise(root, run, "failed", { now, error: `${refusal.code}: ${refusal.subject}: ${refusal.reason}`, report: null, cancelled: false, usage: run.usage, startedAll });
  }
  const adapter = resolved.adapter;
  if (adapter.registrationId !== state.registrationId || adapter.schema !== state.schema) {
    return finalise(root, run, "failed", {
      now,
      error: `analyzer-identity-drift: this run was accepted for ${state.kind} as ${state.registrationId} (schema ${state.schema}), but this process's registered adapter is ${adapter.registrationId} (schema ${adapter.schema}) — a codec may not be swapped under an accepted plan`,
      report: null,
      cancelled: false,
      usage: run.usage,
      startedAll,
    });
  }
  try {
    checkCancel();
    const freezeAttempt = begin("freeze");
    finish("freeze", freezeAttempt, phaseTokens("none", null, null, "the frozen snapshot is read back; no model call"), `snapshot ${snapshot.snapshotId} froze ${snapshot.taskCount} task(s)`);
    if (options.failAt === "freeze") throw new Error("injected failure at freeze (test seam)");

    checkCancel();
    const scanAttempt = begin("scan");
    const frozen = adapter.buildFrozenInput(snapshot);
    if (isAnalyzerRefusal(frozen)) throw new Error(`${frozen.code}: ${frozen.subject}: ${frozen.reason}`);
    const recomputed = adapter.plan(frozen.value);
    if (isAnalyzerRefusal(recomputed)) throw new Error(`${recomputed.code}: ${recomputed.subject}: ${recomputed.reason}`);
    const accepted = state.plan;
    if (!accepted || !Array.isArray(accepted.shards)) {
      throw new Error(`plan-absent: this ${state.kind} run carries no accepted plan — a corpus may not be re-planned in place, so a run without its frozen plan must be filed anew`);
    }
    if (accepted.fingerprint !== recomputed.value.fingerprint) {
      throw new Error(
        `plan-fingerprint-mismatch: the accepted plan (${accepted.fingerprint.slice(0, 16)}…) does not re-derive from the frozen input (${recomputed.value.fingerprint.slice(0, 16)}…) — the persisted plan and the corpus disagree, so neither may be executed against the other`,
      );
    }
    const planned: AnalyzerPlan = recomputed.value;
    run.analyzer = {
      ...state,
      frozenInput: { inputHash: frozen.value.inputHash, observedThrough: frozen.value.observedThrough, rows: frozen.value.rows },
      plan: { fingerprint: planned.fingerprint, budget: planned.budget, estimatedTokens: planned.estimatedTokens, shards: planned.shards },
      cacheIdentity: analyzerCacheIdentity(adapter, planned.fingerprint),
      shards: { planned: planned.shards.length, replayed: 0, reused: 0 },
    };
    writeRun(root, run);
    finish(
      "scan",
      scanAttempt,
      phaseTokens("none", null, null, "the frozen input is hashed; no model call"),
      `frozen input ${frozen.value.inputHash.slice(0, 16)}… (${frozen.value.rows.length} row(s), ${frozen.value.rows.filter((r) => r.hash !== null).length} hashed)`,
    );
    if (options.failAt === "scan") throw new Error("injected failure at scan (test seam)");

    checkCancel();
    const planAttempt = begin("plan");
    run.progress = {
      ...(context.resuming ? run.progress : emptyProgress()),
      tasks: frozen.value.rows.filter((r) => r.source.startsWith("task:")).length,
      units: planned.shards.length,
      mapBatches: planned.shards.length,
      reduceLevels: 0,
    };
    finish(
      "plan",
      planAttempt,
      phaseTokens("estimate", planned.estimatedTokens, null, "the analyzer planner's reservation; no model call"),
      `plan ${planned.fingerprint.slice(0, 16)}… shards=${planned.shards.length} estimatedTokens=${planned.estimatedTokens} (accepted plan re-derived: the frozen corpus and the persisted plan agree)`,
    );
    if (options.failAt === "plan") throw new Error("injected failure at plan (test seam)");

    checkCancel();
    const mapAttempt = begin("map");
    context.checkpoint("map");
    const identityBase = state.cacheIdentity ?? analyzerCacheIdentity(adapter, planned.fingerprint);
    const answers = new Map<string, unknown>();
    let replayed = 0;
    let reused = 0;
    for (const shard of planned.shards as AnalyzerShardPlan[]) {
      checkCancel();
      const identity: AnalyzerShardIdentity = {
        kind: identityBase.kind,
        schema: identityBase.schema,
        codecVersion: identityBase.codecVersion,
        promptVersion: identityBase.promptVersion,
        model: identityBase.model,
        planFingerprint: identityBase.planFingerprint,
        inputHash: shard.inputHash,
      };
      const key = analyzerShardCacheKey(identity, shard);
      const cached = readAnalyzerShard(root, identity, key);
      if (cached.state === "unreadable") {
        // ⛔ Never a silent miss: a corrupt cache entry must stay visible instead of being
        // overwritten by the next answer (that would erase the evidence of the corruption).
        throw new Error(`cache-unreadable: shard ${JSON.stringify(shard.shardId)}: ${cached.reason}`);
      }
      if (cached.state === "ok" && cached.record) {
        answers.set(shard.shardId, cached.record.payload);
        reused += 1;
      } else {
        const decoded = adapter.decode(shard, frozen.value);
        if (isAnalyzerRefusal(decoded)) throw new Error(`${decoded.code}: ${decoded.subject}: ${decoded.reason}`);
        answers.set(shard.shardId, decoded.value.payload);
        writeAnalyzerShard(root, {
          schema: ANALYZER_SHARD_SCHEMA,
          key,
          identity,
          shardId: shard.shardId,
          shardKind: shard.kind,
          level: shard.level,
          payload: decoded.value.payload,
          digest: decoded.value.digest,
          recordedAt: now().toISOString(),
        });
        replayed += 1;
      }
      // Persist the shard reading as it happens: a kill mid-map leaves the shards it answered, which
      // is exactly what the recovery execution reuses (and what `replayed` then honestly drops to 0).
      run.analyzer = { ...run.analyzer!, shards: { planned: planned.shards.length, replayed, reused } };
      run.progress.reusedShards = reused;
      writeRun(root, run);
    }
    finish(
      "map",
      mapAttempt,
      phaseTokens("none", planned.estimatedTokens, null, "the analyzer's codec answered every shard from recorded responses; zero model calls"),
      `${planned.shards.length} shard(s): replayed=${replayed} reused=${reused}`,
    );
    if (options.failAt === "map") throw new Error("injected failure at map (test seam)");

    checkCancel();
    const reduceAttempt = begin("reduce");
    const assembled = adapter.assemble(frozen.value, planned, answers);
    if (isAnalyzerRefusal(assembled)) throw new Error(`${assembled.code}: ${assembled.subject}: ${assembled.reason}`);
    finish(
      "reduce",
      reduceAttempt,
      phaseTokens("none", planned.estimatedTokens, null, "the deterministic reduce merged the shard answers; no model call"),
      `${planned.shards.length} shard answer(s) merged into ONE ${adapter.schema} body (deterministic reduce)`,
    );
    if (options.failAt === "reduce") throw new Error("injected failure at reduce (test seam)");

    checkCancel();
    const verifyAttempt = begin("verify");
    const analysisId = `domain-analysis:${sha256Hex(`${frozen.value.inputHash}\u0000${planned.fingerprint}`).slice(0, 16)}`;
    const stamped = adapter.stamp(assembled.value, {
      workspaceScope: snapshot.workspaceScope,
      analysisId,
      runId: run.runId,
      sourceHash: frozen.value.inputHash,
      observedThrough: frozen.value.observedThrough,
      generatedAt: now().toISOString(),
    });
    if (isAnalyzerRefusal(stamped)) throw new Error(`${stamped.code}: ${stamped.subject}: ${stamped.reason}`);
    const verdict = adapter.validate(stamped.value.report);
    if (verdict.ok !== true) {
      const sample = (verdict.issues ?? []).slice(0, 3).map((issue) => `${issue.code}@${issue.path}`).join(", ");
      throw new Error(`artifact-invalid: the ${adapter.schema} contract refused the assembled document (${verdict.code})${sample === "" ? "" : `: ${sample}`}`);
    }
    finish(
      "verify",
      verifyAttempt,
      phaseTokens("none", planned.estimatedTokens, null, "the analyzer's own contract validator judged the document; no model call"),
      `contract ${adapter.schema} accepted the document; reportId ${stamped.value.reportId} sourceHash ${frozen.value.inputHash.slice(0, 16)}…`,
    );
    if (options.failAt === "verify") throw new Error("injected failure at verify (test seam)");

    // ── LATE-CANCEL / PUBLICATION ORDERING (Plan 4/5), stated as an order of writes ───────────
    //   1. `checkCancel()` (above, at the verify boundary) — a cancel requested DURING the shard
    //      phase stops the run BEFORE anything is installed: no artifact, no pointer move.
    //   2. the immutable artifact is written by content address (same bytes = no-op, different
    //      bytes under one run id = a named throw);
    //   3. ONLY THEN the kind-isolated pointer is moved, and only when the contract verdict and the
    //      re-derived content address both hold.
    // A cancel observed after (3) is a cancel of a run that ALREADY published — the run is
    // `succeeded`, and the pointer names an eligible document. There is no state in which the
    // pointer names a document that was not fully written, because the pointer is written LAST and
    // its target is immutable. A crash between (2) and (3) leaves a valid artifact and the PREVIOUS
    // pointer: the resumed execution rewrites the same immutable bytes (created:false) and then
    // moves the pointer. ⛔ No partial latest update exists as a shape.
    const writeAttempt = begin("write");
    const artifactFile = analyzerReportFilePath(root, run.runId);
    const written = writeAnalyzerArtifact(root, run.runId, {
      document: stamped.value.report,
      reportId: stamped.value.reportId,
      reportHash: stamped.value.reportHash,
    });
    // ── KIND-ISOLATED POINTER ────────────────────────────────────────────────────────────────
    // The eligibility judgement is the CONTRACT's own verdict (the artifact validated, its content
    // address re-derives, and it was installed at `artifactFile`). A pointer is only moved when all
    // three hold; otherwise the named reasons go on the manifest. ⛔ `latest.json` (the claims
    // pointer) is never written here, and the claims writer has no `kind` to be widened by.
    const eligibilityReasons: string[] = [];
    eligibilityReasons.push(...(verdict.ok === true ? [] : [`contract refused the document (${verdict.code ?? "artifact-invalid"})`]));
    if (typeof stamped.value.reportHash !== "string" || !/^[0-9a-f]{64}$/.test(stamped.value.reportHash)) eligibilityReasons.push("the artifact carries no re-derivable reportHash");
    if (typeof snapshot.workspaceScope !== "string" || snapshot.workspaceScope === "") eligibilityReasons.push("the report carries no workspace scope");
    const moved = eligibilityReasons.length === 0;
    if (moved) {
      writeAnalyzerLatest(root, state.kind, {
        runId: run.runId,
        reportId: stamped.value.reportId,
        reportHash: stamped.value.reportHash,
        artifactSchema: adapter.schema,
      }, now);
    }
    run.analyzer = {
      ...run.analyzer!,
      publication: {
        file: path.relative(root, artifactFile),
        reportId: stamped.value.reportId,
        reportHash: stamped.value.reportHash,
      },
      latest: { moved, reasons: eligibilityReasons },
    };
    run.reportId = stamped.value.reportId;
    run.usage = tokenReading({ actual: null, estimated: planned.estimatedTokens, reason: `the ${state.kind} shards were answered from recorded responses (${replayed} replayed, ${reused} reused); no model was invoked, so no usage exists` });
    run.progress.claims = 0;
    // ⛔ The GOAL-920 production carrier is a CLAIMS projection. An analyzer run records why it did
    // not install it, so 「skipped」 is never confused with 「installed」 (硬规则 3b).
    run.goalCarrier = {
      state: "skipped",
      reason: `an ${state.kind} run publishes a KIND-ISOLATED artifact; ${REPORT_LAYOUT.goalCarrierFile} is projected only by the legacy claims runtime`,
    };
    const terminal = finalise(root, run, "succeeded", { now, error: null, report: null, cancelled: false, usage: run.usage, startedAll, reportId: stamped.value.reportId });
    finish(
      "write",
      writeAttempt,
      phaseTokens("none", planned.estimatedTokens, null, "the immutable artifact + the kind-isolated pointer; no model call"),
      `${state.kind} artifact ${artifactFile.replace(root + path.sep, "")} (${written.created ? "created" : "already present"}); latest ${moved ? "moved" : `NOT moved: ${eligibilityReasons.join("; ")}`}; legacy ${REPORT_LAYOUT.latestFile} untouched`,
    );
    return terminal;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (err instanceof ReportCheckpointStop) {
      return { run, report: null, error: err.message, cancelled: false };
    }
    if (err instanceof ReportCancelled || message === REPORT_CANCELLED_MESSAGE) {
      return finalise(root, run, "cancelled", { now, error: null, report: null, cancelled: true, usage: run.usage, startedAll, note: err instanceof ReportCancelled ? message : "cancellation was observed between analyzer shards" });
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
  // The terminal manifest's provenance is re-derived from its FINAL ledger, so the summary covers
  // every call the run made (a failed run included). A deterministic run has no block.
  const provenance = reportRunProvenance(run);
  if (provenance !== null) run.provenance = provenance;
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
