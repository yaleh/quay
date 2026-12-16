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
//   write    persist the immutable report, then the `latest` pointer, then the run's terminal state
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
import { MODEL_NAMESPACE_UNASSIGNED, workspaceScopeFor } from "../semantic/semantic-fingerprint.ts";
import { createSemanticStore } from "../semantic/semantic-store.ts";
import type { TaskLike } from "../semantic/semantic-fingerprint.ts";
import { diffSnapshotToTasks, freezeTaskReading, readFrozenSnapshot, writeFrozenSnapshot, REPORT_LAYOUT, type FrozenSnapshot, type SnapshotDiff } from "./report-snapshot.ts";
import { planMapReduce, type MapReducePlan, type PlannerBudget } from "./report-planner.ts";
import {
  buildReportUnits,
  deterministicExecute,
  executeWithModel,
  REPORT_CANCELLED_MESSAGE,
  verifyClaims,
  type BuiltUnits,
  type CitationVerification,
  type ModelCall,
  type ReportCoverage,
  type ReportItem,
  type ReportTaskRow,
  type SectionItem,
} from "./report-map-reduce.ts";
import {
  createRunManifest,
  computeReportId,
  emptyProgress,
  isCancelRequested,
  latestRunId,
  makeRunId,
  readLatest,
  readReport,
  readRun,
  tokenReading,
  writeLatest,
  writeReport,
  writeRun,
  type ContractVersions,
  type ReportDocument,
  type RunManifest,
  type RunProgress,
  type RunStep,
  type TokenReading,
} from "./report-run-store.ts";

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
  });
  writeRun(options.root, run);
  return { run, snapshot, runId };
}

export interface ExecuteRunOptions {
  root: string;
  runId: string;
  now?: () => Date;
  /** The model seam. Omitted ⇒ deterministic map/reduce with ZERO model calls. */
  call?: ModelCall;
  /** Test seam; defaults to the workspace's own cancel carrier. */
  cancelCheck?: () => boolean;
  budget?: Partial<PlannerBudget>;
  /** Test seam: fail after this phase (the failure path is then a real run, not a mock). */
  failAt?: RunStep;
  /** Existing store seam (tests). */
  store?: ReturnType<typeof createSemanticStore>;
}

export interface ExecuteRunResult {
  run: RunManifest;
  report: ReportDocument | null;
  error: string | null;
  cancelled: boolean;
}

/** Thrown internally when a cancel fact is observed; the run is then finalised as cancelled. */
class ReportCancelled extends Error {}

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
  if (run.phase === "succeeded" || run.phase === "failed" || run.phase === "cancelled") {
    const existing = readReport(root, run.runId);
    return { run, report: existing.report, error: run.error, cancelled: run.phase === "cancelled" };
  }
  const snapshotRead = readFrozenSnapshot(root, run.snapshotId);
  if (snapshotRead.state !== "ok" || !snapshotRead.snapshot) {
    return finalise(root, run, "failed", { now, error: `frozen snapshot ${run.snapshotId} is ${snapshotRead.state}: ${snapshotRead.reason ?? ""}`, report: null, cancelled: false });
  }
  const snapshot = snapshotRead.snapshot;
  const cancelCheck = options.cancelCheck ?? (() => isCancelRequested(root, run.runId));
  const startedAll = Date.now();
  let stepStarted = startedAll;
  const markRunning = (): void => {
    if (run.phase === "queued") {
      run.phase = "running";
      writeRun(root, run);
    }
  };
  const record = (step: RunStep, tokens: TokenReading, note: string | null): void => {
    const at = now();
    run.phases.push({ phase: step, attempt: run.phases.filter((p) => p.phase === step).length + 1, at: at.toISOString(), wallMs: Date.now() - stepStarted, tokens, versions: { canonicalizationVersion: run.namespace.canonicalizationVersion, extractionContract: run.namespace.extractionContract, promptSchema: run.namespace.promptSchema }, note });
    stepStarted = Date.now();
    run.updatedAt = at.toISOString();
    writeRun(root, run);
  };
  const checkCancel = (): void => {
    if (cancelCheck()) throw new ReportCancelled("a cancellation request was observed at a phase boundary");
  };

  try {
    markRunning();
    const versions: ContractVersions = {
      canonicalizationVersion: run.namespace.canonicalizationVersion,
      extractionContract: run.namespace.extractionContract,
      promptSchema: run.namespace.promptSchema,
    };
    checkCancel();
    record("freeze", phaseTokens("none", null, null, "a store read and an immutable snapshot write; no model call"), `snapshot ${snapshot.snapshotId} froze ${snapshot.taskCount} task(s)`);
    if (options.failAt === "freeze") throw new Error("injected failure at freeze (test seam)");

    checkCancel();
    const built: BuiltUnits = buildReportUnits({
      root,
      snapshot,
      servedModel: run.namespace.servedModel,
      promptSchema: run.namespace.promptSchema,
      extractionContract: run.namespace.extractionContract,
      canonicalizationVersion: run.namespace.canonicalizationVersion,
      ...(options.store ? { store: options.store } : {}),
    });
    run.progress = {
      ...emptyProgress(),
      tasks: built.coverage.tasks,
      sections: built.coverage.sections,
      units: built.units.length,
      sectionsCovered: built.coverage.sections,
    };
    record("scan", phaseTokens("none", null, null, "a cache lookup per canonical section; no model call"), `${built.coverage.sections} section(s): hit=${built.coverage.hit} miss=${built.coverage.miss} deferred=${built.coverage.deferred} tombstoned=${built.coverage.tombstoned} dangling=${built.coverage.dangling}`);
    if (options.failAt === "scan") throw new Error("injected failure at scan (test seam)");

    checkCancel();
    const plan = planMapReduce(built.units, options.budget);
    const estimated = estimatedTokensOf(plan);
    run.progress.mapBatches = plan.batches.length;
    run.progress.reduceLevels = plan.reduce.levels.length;
    record("plan", phaseTokens("estimate", estimated, null, "the planner's reservation; no model call"), `units=${plan.units} chunks=${plan.chunks.length} splits=${plan.splits.length} batches=${plan.batches.length} reduceDepth=${plan.reduce.depth} fits=${plan.evaluated}`);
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
    let modelCalls = 0;
    let usage: TokenReading;
    if (options.call) {
      const result = await executeWithModel(plan, unitById, options.call, { cancelCheck });
      if (result.rejected.length > 0) {
        throw new Error(
          `the model answered with ${result.rejected.length} claim(s) whose citation did not resolve (first: ${result.rejected[0].reason}) — refusing to publish a report with unverifiable provenance`,
        );
      }
      claims = result.claims;
      sections = result.sections;
      reduceLevels = result.reduceLevels;
      rejected = result.rejected.length;
      modelCalls = result.usage.calls;
      usage = tokenReading({ actual: result.usage.actualTokens, estimated, reason: result.usage.unavailable ? "the launcher reported no actual token usage for at least one call" : null });
      record("map", phaseTokens("model", estimated, result.usage.actualTokens, "the injected model seam answered the map/reduce plan"), `${result.mapBatches} map batch(es), ${result.rejected.length} rejected claim(s)`);
      if (options.failAt === "map") throw new Error("injected failure at map (test seam)");
      record("reduce", phaseTokens("model", estimated, result.usage.actualTokens, "the injected model seam ran the planned reduce levels"), `${result.reduceLevels.length} reduce call(s)`);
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
      record("map", phaseTokens("estimate", estimated, null, "deterministic map: the extraction cache's own claims, no model call"), `${result.mapBatches} map batch(es), ${result.stats.claims} claim(s)`);
      if (options.failAt === "map") throw new Error("injected failure at map (test seam)");
      record("reduce", phaseTokens("estimate", estimated, null, "deterministic reduce: provenance-preserving union, no model call"), `${result.reduceLevels.length} reduce level item(s), ${result.claims.length} final claim(s)`);
      if (options.failAt === "reduce") throw new Error("injected failure at reduce (test seam)");
    }

    checkCancel();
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
    record("verify", phaseTokens("none", estimated, null, "citation verification re-derives identities from the frozen snapshot; no model call"), `${verification.valid}/${verification.checked} citation(s) valid`);
    if (options.failAt === "verify") throw new Error("injected failure at verify (test seam)");
    if (!verification.evaluated) throw new Error(`citation verification could not be taken: ${verification.reason ?? "unknown"}`);
    if (verification.invalid.length > 0) {
      throw new Error(`the report carries ${verification.invalid.length} citation(s) that do not resolve (first: ${verification.invalid[0].reason})`);
    }

    run.progress.claims = claims.length;
    run.progress.modelCalls = modelCalls;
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
      evaluated: true,
      reason: null,
    };
    const report: ReportDocument = { ...document, reportId: computeReportId(document) };
    const written = writeReport(root, report);
    run.progress.sectionsCovered = built.coverage.sections;
    record("write", phaseTokens("none", estimated, null, "the immutable report + the latest pointer; no model call"), `report ${report.reportId} (${written.created ? "created" : "already present"})`);
    writeLatest(root, { runId: run.runId, reportId: report.reportId, snapshotId: snapshot.snapshotId }, now);
    return finalise(root, run, "succeeded", { now, error: null, report, cancelled: false, usage, startedAll, reportId: report.reportId });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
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

// ── readings: status / show / latest / validate ──────────────────────────────────────────────

export interface ShowDocument {
  command: "report show";
  schema: "quay-report-show/v1";
  state: "ok" | "absent" | "not-ready" | "unreadable";
  evaluated: boolean;
  runId: string;
  report: ReportDocument | null;
  runPhase: string | null;
  reason: string | null;
}

/** Read one run's report WITHOUT consulting the live store. Distinguishes 「no report because the
 *  run failed / is still queued」 from 「no such run」. */
export function showReport(root: string, runId: string | null): ShowDocument {
  const id = runId ?? readLatest(root).pointer?.runId ?? latestRunId(root);
  if (!id) return { command: "report show", schema: "quay-report-show/v1", state: "absent", evaluated: false, runId: "", report: null, runPhase: null, reason: "no report run exists in this workspace" };
  const run = readRun(root, id);
  const report = readReport(root, id);
  if (report.state === "ok" && report.report) {
    return { command: "report show", schema: "quay-report-show/v1", state: "ok", evaluated: true, runId: id, report: report.report, runPhase: run.state === "ok" ? run.run?.phase ?? null : null, reason: null };
  }
  if (report.state === "unreadable") {
    return { command: "report show", schema: "quay-report-show/v1", state: "unreadable", evaluated: false, runId: id, report: null, runPhase: run.state === "ok" ? run.run?.phase ?? null : null, reason: report.reason };
  }
  if (run.state === "absent") {
    return { command: "report show", schema: "quay-report-show/v1", state: "absent", evaluated: false, runId: id, report: null, runPhase: null, reason: `no run ${id}` };
  }
  if (run.state === "unreadable") {
    return { command: "report show", schema: "quay-report-show/v1", state: "unreadable", evaluated: false, runId: id, report: null, runPhase: null, reason: run.reason };
  }
  return {
    command: "report show",
    schema: "quay-report-show/v1",
    state: "not-ready",
    evaluated: false,
    runId: id,
    report: null,
    runPhase: run.run?.phase ?? null,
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
    /** `current` | `stale` when the live store was supplied; `unknown` when it was not read. */
    freshness: "current" | "stale" | "unknown";
    changed: number;
    added: number;
    removed: number;
  } | null;
  reason: string | null;
}

/** The most recent SUCCEEDED report + its freshness against the live store (if supplied). */
export function latestReport(root: string, currentTasks?: readonly TaskLike[] | null): LatestDocument {
  const latest = readLatest(root);
  if (latest.state === "absent") {
    return { command: "report latest", schema: "quay-report-latest/v1", state: "absent", evaluated: false, pointer: null, summary: null, reason: latest.reason };
  }
  if (latest.state === "unreadable" || !latest.pointer) {
    return { command: "report latest", schema: "quay-report-latest/v1", state: "unreadable", evaluated: false, pointer: null, summary: null, reason: latest.reason };
  }
  const report = readReport(root, latest.pointer.runId);
  if (report.state !== "ok" || !report.report) {
    return { command: "report latest", schema: "quay-report-latest/v1", state: "unreadable", evaluated: false, pointer: latest.pointer, summary: null, reason: `latest names run ${latest.pointer.runId}, whose report is ${report.state}: ${report.reason ?? ""}` };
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
      freshness,
      changed,
      added,
      removed,
    },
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
  reason: string | null;
}

/** Validate a written report against the code's CURRENT contract and (when supplied) the live
 *  store. An old report is never rewritten — it is reported `stale`, which is a reading. */
export function validateReport(root: string, options: { runId?: string | null; currentTasks?: readonly TaskLike[] | null; store?: ReturnType<typeof createSemanticStore> }): ValidateDocument {
  const id = options.runId ?? readLatest(root).pointer?.runId ?? latestRunId(root);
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
    reason,
  };
}

/** Exported for tests and consumers that need the cache layout without reaching into the store. */
export { REPORT_LAYOUT };
