// report-run-store.ts — the PERSISTENT carriers of the full-history report service
// (task gap-quay-full-history-report-generation, GOAL-920 S3).
//
// ── THE LAYOUT (one definition, imported by every reader) ─────────────────────────────────────
//   .quay/reports/snapshots/<snap>.json          ← the frozen input (IMMUTABLE, report-snapshot.ts)
//   .quay/reports/runs/<runId>/run.json          ← the run manifest (single writer, atomic rewrite)
//                                                   incl. the model-call ledger + the synthesis plan
//   .quay/reports/runs/<runId>/report.json       ← the report (IMMUTABLE once written)
//   .quay/reports/runs/<runId>/cancel.json       ← a cancellation FACT (write-once, append-only)
//   .quay/reports/model-shards/<snapshotId>/<key>.json ← answered map/reduce shards (resume cache)
//   .quay/reports/latest.json                    ← pointer to the most recent SUCCEEDED report that
//                                                   ALSO passed `assessLatestEligibility` (AC-1004)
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
import { randomBytes } from "node:crypto";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import { stableStringify } from "../semantic/semantic-fingerprint.ts";
import { REPORT_LAYOUT, sha256Hex } from "./report-snapshot.ts";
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
import {
  REPORT_MAP_REDUCE_JOB,
  REPORT_SYNTHESIZER_ROLE,
  servedModelReading,
  SERVED_MODEL_NOT_READ,
  SERVED_MODEL_NOT_REPORTED,
  type ReportJobProvenance,
  type ReportRunProvenance,
  type ReportTransport,
} from "../core/profile-roles.ts";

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

/** The canonical phase order — ONE definition (the resume computation reads it, never a second list). */
export const RUN_STEPS: readonly RunStep[] = ["freeze", "scan", "plan", "map", "reduce", "verify", "write"];

/**
 * ONE persisted phase record.
 *
 * `status` is what makes 「this phase started」 falsifiable separately from 「this phase completed」:
 * a record is written when the phase STARTS and another when it COMPLETES (same `attempt`). Without
 * the two records a run killed mid-phase leaves NO trace that the phase was running — which is
 * exactly the manifest shape AC-1009 refuses to read as recoverable. A LEGACY record (written
 * before this field existed) carries no `status`; `readRun` normalises it to `"completed"` in
 * memory (⛔ it never rewrites the old file).
 */
export interface RunPhaseRecord {
  phase: RunStep;
  attempt: number;
  at: string;
  wallMs: number;
  tokens: TokenReading;
  versions: ContractVersions | null;
  note: string | null;
  status?: "started" | "completed";
}

/**
 * The RECOVERY FACT of an execution that was interrupted and resumed. It is written by the RESUME
 * execution itself (from the interrupted manifest + the dangling started record), never invented:
 * `attempts` is the run-level execution count at recovery time (≥2 by construction — the first
 * execution plus this one), `resumedFromPhase` is the dangling started phase (or the next phase when
 * none was recorded), and `interruptedAt` is that dangling record's own timestamp (null when the
 * interruption was never recorded at a phase boundary).
 */
export interface RunRecovery {
  state: "recovered";
  attempts: number;
  resumedFromPhase: RunStep;
  recoveredAt: string;
  interruptedAt: string | null;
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
  /** Shard answers reused from the persisted per-snapshot cache (⛔ not model calls). Absent on
   *  manifests written before this field existed — read it as 0, never as 「unknown」. */
  reusedShards?: number;
}

/** The model-call limits a run is executed under. Recorded on the run manifest so the EXECUTOR (a
 *  later inline call, or the detached child) runs under the SAME bounds the caller asked for — the
 *  detached child never re-reads CLI flags. */
export interface ModelCallLimits {
  timeoutMs: number;
  maxTurns: number;
  concurrency: number;
  retries: number;
  maxWallMs: number;
  retryBackoffMs: number;
}

/** HOW this run synthesises its report. `deterministic` = zero model calls (the extraction cache's
 *  own claims + cited sections); `model` = Claude map/reduce through the workspace launcher. The
 *  distinction is a CARRIER, not a comment: `report show/latest/validate` publish it, so a
 *  deterministic report can never be read as Claude synthesis (AC3). */
export interface SynthesisPlan {
  source: "model" | "deterministic";
  /** The profile KIND the launcher resolves through (present ⇔ source === "model"). */
  role: string | null;
  limits: ModelCallLimits | null;
}

export const DETERMINISTIC_SYNTHESIS: SynthesisPlan = { source: "deterministic", role: null, limits: null };

/**
 * ONE attempt of ONE planned shard (map batch / reduce item). This is the manifest's per-call
 * ledger: attempt start/end, prompt size, estimated + actual tokens, wall, the JOB/ROLE it ran as,
 * the launcher/served model and the NAMED terminal. A failed shard leaves its records here AND its
 * answer in the shard cache (when it completed), which is exactly what a retry run resumes from (AC4).
 */
export interface ModelCallRecord {
  callId: string;
  kind: "map" | "reduce";
  level: number;
  /** WHAT this attempt did (`report-map-reduce`) — the batch JOB, ⛔ not the profile role.
   *  OPTIONAL ⇔ a LEGACY record, written before GOAL-923 S2: absent means 「not recorded」 and is
   *  read as absent (硬规则 6), ⛔ never back-filled with a plausible job name. */
  job?: string;
  /** WHO was launched to do it (`report-synthesizer`) — the profile role the argv named.
   *  OPTIONAL for the same legacy reason as {@link ModelCallRecord.job}. */
  role?: string;
  /** 1-based attempt number; 0 for a `reused` cache hit (nothing was invoked). */
  attempt: number;
  status: "ok" | "failed" | "reused";
  /** `ok` / `REUSED` / `TIMEOUT` / `MAX_TURNS` / `SCHEMA_INVALID` / `WALL_BUDGET_EXCEEDED` / … */
  terminal: string;
  /** `sha256(snapshotId ␀ kind ␀ callId ␀ prompt)` — the resume identity. */
  inputKey: string;
  startedAt: string;
  endedAt: string;
  wallMs: number;
  promptChars: number;
  estimatedTokens: number;
  actualTokens: number | null;
  servedModel: string | null;
  /** The `--model` value in the argv the attempt really ran with. `null` ⇔ no `--model` flag. */
  declaredModel: string | null;
  launcher: string | null;
  claims: number;
  reason: string | null;
}

/** One persisted shard answer. The DIRECTORY is the snapshot id, so 「the inputs still match the
 *  snapshot」 is structural: a different snapshot can never read this file. */
export interface ModelShardRecord {
  schema: "quay-report-model-shard/v1";
  snapshotId: string;
  inputKey: string;
  callId: string;
  kind: "map" | "reduce";
  level: number;
  claims: Array<{ text: string; unitId?: string; claimId?: string }>;
  servedModel: string | null;
  declaredModel: string | null;
  actualTokens: number | null;
  recordedAt: string;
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
  /** HOW this run synthesises (see `SynthesisPlan`). Absent on legacy manifests ⇒ deterministic. */
  synthesis: SynthesisPlan;
  /**
   * WHAT JOB THIS RUN IS, WHO WAS LAUNCHED FOR IT, WHICH MODEL THE ARGV DECLARED, HOW THE CALLS
   * WERE CARRIED AND WHO ANSWERED THEM (GOAL-923 / AC-1045 + AC-1046).
   *
   * `null` means **this run carried no batch call** (the deterministic path) — the honest
   * 「nothing recorded」, ⛔ never a block filled with a plausible role/model. ABSENT means the
   * manifest was written before this field existed (硬规则 6: absence is not a value). The
   * `declaredModel`/`transport`/`servedModel` of the live block are PROJECTED from the ledger on
   * every write (`reportRunProvenance`), so 「what the carrier says」 cannot drift from 「what the
   * argv was」 or 「what the launcher answered」. The seam (`transport`) is the ONE field the ledger
   * does not itself record, so it is set by the executor when it chooses the seam and preserved by
   * every projection thereafter.
   *
   *  `servedModel` is the deduplicated reading off the per-call stream (`modelCalls[].servedModel`):
   *  one value when every call agreed, the full deduplicated SET when they disagreed (⛔ never one
   *  value silently), or `null` + a named `servedModelReason`. The per-call records are NOT
   *  rewritten: this block is the summary a reader can reconcile against them.
   */
  provenance?: ReportRunProvenance | null;
  /** Every model-call attempt this run made (empty for a deterministic run). */
  modelCalls: ModelCallRecord[];
  /** How many times an executor has STARTED this run (1 at creation, bumped by every execution
   *  start — including a resume). A resumed run therefore has executionAttempts ≥ 2. */
  executionAttempts: number;
  /** The pid of the executor CURRENTLY driving the run (`null` once terminal / before it starts).
   *  Liveness is read from `/proc/<pid>`, ⛔ never inferred from `updatedAt` age. */
  executorPid: number | null;
  /** The recovery fact when this run was interrupted and resumed; `null` for a plain run. Kept
   *  after the terminal transition (a succeeded resumed run still shows it was resumed). */
  recovery: RunRecovery | null;
  /** The cadence the producer that triggered this run declared (AC-991). Persisted so a resumed
   *  execution's write phase still projects a non-null cadence; `null` for a hand-run report. */
  refreshIntervalMinutes: number | null;
  /** WHAT HAPPENED TO THE FORMAL POINTER IN THIS RUN'S WRITE PHASE (AC-1004). `moved:false` means
   *  the report was written but `latest.json` was NOT repointed, and `reasons` names every field the
   *  report failed to satisfy. ⛔ ABSENT is not `moved:false`: a manifest written before this field
   *  existed says nothing about the pointer, and reading its absence as 「not moved」 would be a
   *  fabricated reading (硬规则 3b). */
  latestPromotion?: { moved: boolean; reasons: string[] };
  /** WHAT HAPPENED TO THE GOAL-920 PRODUCTION CARRIER IN THIS RUN'S WRITE PHASE (AC-1009). The
   *  carrier may be installed ONLY by an execution that resumed an interrupted run, so a plain
   *  succeeded run records `skipped` + a NAMED reason instead of silently leaving the old carrier
   *  in place (硬规则 3b: 「skipped」 must not look like 「installed」). `failed` is kept APART from
   *  `skipped`: 「the gate declined」 and 「the write threw」 are different facts about different
   *  writers. ⛔ ABSENT is not `skipped`: a manifest written before this field existed says nothing
   *  about the carrier, and folding that absence into `skipped` would fabricate a verdict. */
  goalCarrier?: { state: GoalCarrierInstallState; reason: string | null };
}

/** The three states a run's own write phase can record for the production carrier (see
 *  `RunManifest.goalCarrier`). Reading a manifest that carries none of them is 「not recorded」 —
 *  a fourth value, never folded into `skipped` (硬规则 3b). */
export type GoalCarrierInstallState = "installed" | "skipped" | "failed";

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
  return { tasks: 0, sections: 0, units: 0, mapBatches: 0, reduceLevels: 0, claims: 0, sectionsCovered: 0, modelCalls: 0, rejectedClaims: 0, reusedShards: 0 };
}

export function createRunManifest(input: {
  runId: string;
  snapshotId: string;
  provider: string | null;
  namespace: RunManifest["namespace"];
  execution: "inline" | "detached";
  now: () => Date;
  /** Defaults to DETERMINISTIC: a run nobody asked to synthesise makes zero model calls. */
  synthesis?: SynthesisPlan;
  /** The run's provenance block when it will carry batch calls; `null`/omitted ⇔ deterministic. */
  provenance?: ReportJobProvenance | null;
}): RunManifest {
  const at = input.now().toISOString();
  const run: RunManifest = {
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
    synthesis: input.synthesis ?? DETERMINISTIC_SYNTHESIS,
    provenance: null,
    modelCalls: [],
    executionAttempts: 1,
    executorPid: null,
    recovery: null,
    refreshIntervalMinutes: null,
  };
  // A `source:"model"` run carries its provenance block from the FIRST write — with the served
  // reading honestly `null` + 「not read yet」 until a call's stream has been read, and the
  // transport the executor declared (a caller that injected nothing gets the production seam).
  // A deterministic run makes no call, so it carries no block at all (⛔ not a block full of nulls).
  // A caller-supplied seam block is projected through the SAME function, so the two writers cannot
  // disagree about `declaredModel`/`servedModel`.
  const provenance = reportRunProvenance({ ...run, provenance: input.provenance ?? null }, SERVED_MODEL_NOT_READ);
  if (provenance !== null) run.provenance = provenance;
  return run;
}

/**
 * The report run manifest's TOP-LEVEL provenance block, DERIVED FROM ITS OWN LEDGER
 * (GOAL-923 S2: AC-1046 for `servedModel`, AC-1045 for `declaredModel`/`transport`).
 *
 * ⛔ Derived from `run.modelCalls`, not from a second accumulator: the criteria (and any reader)
 * reconcile this block against `modelCalls[]`, so reading the SAME array makes the summary and its
 * detail structurally consistent — a separate tally is a second definition that can disagree
 * (硬规则 5b). This is the ONE projection — `writeRun` and every executor path call it, never a
 * second copy.
 *
 * `declaredModel` is the one field the manifest cannot know when the run is created: it is read by
 * the per-shard host out of the launcher argv, so it only exists once an attempt has run.
 *   · exactly one distinct `--model` value ⇒ that value;
 *   · none (no call yet, or every attempt was a cache hit whose shard recorded none) ⇒ `null` + a
 *     named reason, ⛔ never a substituted default;
 *   · several ⇒ `null` + a reason that NAMES them (the run's attempts really did differ).
 *
 * `transport` is the one field the ledger does not record: the executor states it when it CHOOSES
 * the seam (`report-service.ts`), and this projection preserves it. A block that carries none (a
 * run created before the field existed, or a foreign writer) reads as the production seam the
 * caller would take unless it says otherwise — never as a fabricated `injected`/`replay`.
 *
 * `servedModel` is the deduplicated set of what the launcher reported per call:
 *   · no call reported one → `null` + `servedModelReason`, whose reason keeps apart 「nothing has
 *     been read yet」 from 「a call was read and reported none」 (硬规则 3b);
 *   · exactly one distinct value → that string;
 *   · several distinct values → the deduplicated ARRAY (⛔ never one value silently: the difference
 *     is the reading, and the per-call detail is kept on `modelCalls`).
 *
 * Returns `null` for a deterministic run (no model identity exists to record).
 */
export function reportRunProvenance(
  run: Pick<RunManifest, "synthesis" | "modelCalls"> & { provenance?: ReportJobProvenance | ReportRunProvenance | null },
  emptyReason?: string,
): ReportRunProvenance | null {
  if (!run.synthesis || run.synthesis.source !== "model") return null;
  const carried = run.provenance ?? null;
  const calls = Array.isArray(run.modelCalls) ? run.modelCalls : [];
  const models = declaredModelsOf(calls);
  const declaredModel = models.length === 1 ? models[0] : null;
  const transport: ReportTransport = carried?.transport ?? "claude-code";
  const projectedReason =
    transport === "unknown"
      ? typeof carried?.reason === "string" && carried.reason.trim() !== ""
        ? carried.reason
        : null
      : declaredModel !== null
        ? null
        : models.length === 0
          ? "no attempt of this run has recorded a --model value (a --model-less launcher argv leaves the launcher's own default in force)"
          : `this run's attempts ran with ${models.length} distinct --model values (${models.join(", ")}); no single value is recorded at the top level`;
  const servedReason = emptyReason ?? (calls.length === 0 ? SERVED_MODEL_NOT_READ : SERVED_MODEL_NOT_REPORTED);
  return {
    job: REPORT_MAP_REDUCE_JOB,
    role: carried?.role ?? run.synthesis.role ?? REPORT_SYNTHESIZER_ROLE,
    declaredModel,
    transport,
    reason: projectedReason,
    ...servedModelReading(
      calls.map((call) => call.servedModel),
      servedReason,
    ),
  };
}

/**
 * The `--model` values this run's attempts REALLY ran with, de-duplicated and sorted.
 *
 * ⛔ Read from the attempt ledger, never from the synthesis plan: the plan says what the caller
 * asked for, the ledger says what the launcher argv carried (the host reads it off its own argv —
 * `report-model-host.ts#servedModelOf`'s sibling). A `null`/empty reading is not a model name and
 * is dropped rather than recorded as one (硬规则 3b).
 */
export function declaredModelsOf(records: ReadonlyArray<Pick<ModelCallRecord, "declaredModel">>): string[] {
  const seen = new Set<string>();
  for (const record of records) {
    const value = record?.declaredModel;
    if (typeof value === "string" && value.trim() !== "") seen.add(value);
  }
  return [...seen].sort();
}

/** Write the manifest (atomic). The executor is its ONLY writer; cancellation is a separate fact. */
export function writeRun(root: string, run: RunManifest): { path: string } {
  const file = runFilePath(root, run.runId);
  // A manifest that never had the field keeps not having it (硬规则 6: absence ≠ recorded value) —
  // a run that CARRIES a provenance block re-projects it onto its OWN ledger before every write, so
  // 「what the carrier says」 cannot drift from 「what the argv was / who answered」.
  if (run.provenance !== undefined) run.provenance = reportRunProvenance(run);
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
  // LEGACY NORMALISATION (not a rewrite): a manifest written before `synthesis`/`modelCalls` existed
  // is read as a deterministic run with an empty ledger. The file on disk is NOT touched.
  if (!parsed.synthesis || typeof parsed.synthesis !== "object") parsed.synthesis = { ...DETERMINISTIC_SYNTHESIS };
  if (!Array.isArray(parsed.modelCalls)) parsed.modelCalls = [];
  if (!parsed.progress || typeof parsed.progress !== "object") parsed.progress = emptyProgress();
  if (typeof parsed.progress.reusedShards !== "number") parsed.progress.reusedShards = 0;
  // Same discipline for the execution/recovery fields (硬规则 3b): a manifest written before they
  // existed is a run nobody resumed — `executionAttempts:1`, `executorPid:null`, `recovery:null`.
  // A phase record with no `status` was a COMPLETED phase (the pre-pair writer only appended on
  // completion), never a pending one.
  if (!Number.isInteger(parsed.executionAttempts) || parsed.executionAttempts < 1) parsed.executionAttempts = 1;
  parsed.executorPid = Number.isInteger(parsed.executorPid) ? parsed.executorPid : null;
  if (!parsed.recovery || typeof parsed.recovery !== "object" || Array.isArray(parsed.recovery)) parsed.recovery = null;
  parsed.refreshIntervalMinutes = typeof parsed.refreshIntervalMinutes === "number" && Number.isFinite(parsed.refreshIntervalMinutes) ? parsed.refreshIntervalMinutes : null;
  for (const phase of parsed.phases) {
    if (phase && typeof phase === "object" && phase.status !== "started") phase.status = "completed";
  }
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

// ── executor liveness + interruption detection ─────────────────────────────────────────────
//
// 「Is this run still being executed?」 is a DIRECT reading: the manifest names the executor pid and
// we read `/proc/<pid>` + its cmdline. ⛔ `updatedAt` age is NOT used — a slow phase and a dead
// executor look identical in a timestamp, and resuming under a LIVE executor would give one run two
// writers racing on `run.json` (the exact lost-update shape the cancel-fact design avoids).
//
// The three outcomes stay distinguishable (硬规则 3b): `alive:true` (do NOT resume), `alive:false`
// with a named reason (safe to resume), and `alive:true` with a reason saying liveness could not be
// READ — an unreadable probe must never masquerade as 「the executor is gone」.

export interface ExecutorLiveness {
  alive: boolean;
  /** The pid the manifest carries (null ⇒ no executor was recorded). */
  pid: number | null;
  reason: string | null;
}

/** Read one pid's cmdline from `/proc` (NUL-separated argv) as a single joined string, or null when
 *  it cannot be read. Exported for the recovery decision's own tests. */
export function readProcCmdline(pid: number): string | null {
  try {
    const raw = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8");
    return raw.split("\u0000").filter((part) => part !== "").join(" ");
  } catch {
    return null;
  }
}

/** Is `pid` a live executor OF `runId`? The cmdline must name the run id — a recycled pid is not the
 *  executor (a pid that exists but belongs to another process is the OTHER way this could lie). */
export function executorAlive(pid: number | null | undefined, runId: string): ExecutorLiveness {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) {
    return { alive: false, pid: null, reason: "no executor pid was recorded on the manifest" };
  }
  if (!fs.existsSync("/proc/self/cmdline")) {
    // No /proc on this host: liveness cannot be read. Fail CLOSED against a second executor.
    return { alive: true, pid, reason: `/proc is not readable on this host — executor liveness of pid ${pid} cannot be established` };
  }
  if (!fs.existsSync(`/proc/${pid}`)) return { alive: false, pid, reason: `/proc/${pid} no longer exists (the executor process is gone)` };
  const cmdline = readProcCmdline(pid);
  if (cmdline === null) {
    return { alive: true, pid, reason: `/proc/${pid}/cmdline is unreadable — liveness cannot be established (refusing to resume under a possibly-live executor)` };
  }
  if (!cmdline.includes(runId)) {
    return { alive: false, pid, reason: `pid ${pid} is alive but its cmdline does not name run ${runId} (a reused pid)` };
  }
  return { alive: true, pid, reason: `pid ${pid} is executing run ${runId}` };
}

/** The dangling `started` record of a phase whose attempt never COMPLETED (the phase the process
 *  died in), or null. A record pair is identified by (phase, attempt) — never by count arithmetic. */
export function danglingStartedPhase(run: RunManifest): RunPhaseRecord | null {
  const completed = new Set(
    run.phases.filter((p) => p && p.status !== "started").map((p) => `${p.phase}:${p.attempt}`),
  );
  for (let i = run.phases.length - 1; i >= 0; i -= 1) {
    const p = run.phases[i];
    if (p && p.status === "started" && !completed.has(`${p.phase}:${p.attempt}`)) return p;
  }
  return null;
}

/** The phase a resume must continue from: the dangling started phase, else the phase after the last
 *  COMPLETED step in canonical order (a run killed between phases has no dangling record at all). */
export function resumedFromPhaseOf(run: RunManifest): RunStep {
  const dangling = danglingStartedPhase(run);
  if (dangling) return dangling.phase;
  let last = -1;
  for (const p of run.phases) {
    if (!p || p.status === "started") continue;
    const idx = RUN_STEPS.indexOf(p.phase);
    if (idx > last) last = idx;
  }
  return RUN_STEPS[Math.min(last + 1, RUN_STEPS.length - 1)];
}

export interface InterruptedRun {
  runId: string;
  run: RunManifest;
  /** WHY it is judged interrupted (named: no pid / /proc gone / reused pid). */
  reason: string;
  /** The phase a resume continues from. */
  resumedFromPhase: RunStep;
}

/** Every run in this workspace that is `phase:"running"` with NO live executor of that run. A
 *  running run whose executor is alive is NOT returned (it is still in progress, not interrupted).
 *  A QUARANTINED run is never returned either — see the quarantine block below: it was already
 *  abandoned by name, and re-returning it is exactly the permanent wedge this module removes. */
export function findInterruptedRuns(root: string): InterruptedRun[] {
  const interrupted: InterruptedRun[] = [];
  for (const runId of listRunIds(root)) {
    const read = readRun(root, runId);
    if (read.state !== "ok" || !read.run) continue;
    const run = read.run;
    if (run.phase !== "running") continue;
    if (isQuarantined(root, run.runId)) continue;
    const liveness = executorAlive(run.executorPid, run.runId);
    if (liveness.alive) continue;
    interrupted.push({ runId: run.runId, run, reason: liveness.reason ?? "no live executor", resumedFromPhase: resumedFromPhaseOf(run) });
  }
  return interrupted;
}

// ── QUARANTINE: an interrupted run the producer ABANDONED (write-once FACT) ──────────────────
//
// `findInterruptedRuns` returns every `phase:"running"` run with no live executor. Such a run can be
// un-resumable for a NAMED reason (its frozen snapshot is gone, its last map call is a persistent
// `CITATION_UNKNOWN`, …). Before this block existed the standing producer's ① step threw on the
// FIRST such run, so ONE permanently un-resumable orphan aborted EVERY round before its write phase
// and the AC-989/AC-1012 carrier was never refreshed again
// (`tasks/gap-ac1012-unresumable-interrupted-run-wedges-report-refresh`).
//
// The quarantine is a WRITE-ONCE FACT beside the run it abandons (`quarantine.json`, the same
// discipline as `cancel.json`) PLUS the terminal transition on the manifest. The record is NAMED —
// reason + time + which side's resume failed + the phase it was continuing from — never a boolean
// and never a silent delete (硬规则 3/3b): 「abandoned, for this reason」 must stay readable after
// the fact, and 「no run」 must never be how a run stops being attempted.
//
// ⛔ The quarantine is NOT a judgement that the run is worthless: it is the producer saying 「I
// tried, here is the named reason I stopped」. The carrier's own readings stay the criterion's
// question; this only bounds the producer's recovery loop.

export const REPORT_QUARANTINE_SCHEMA = "quay-report-quarantine/v1";

export interface QuarantineRecord {
  schema: typeof REPORT_QUARANTINE_SCHEMA;
  runId: string;
  /** WHEN the producer stopped trying to resume it (the caller's clock, ISO-8601). */
  quarantinedAt: string;
  /** WHICH resume attempt abandoned it. The standing producer's ① step is `orphan-resume`; the
   *  value is an enum so a second side (a CLI `report run --resume` giving up) stays distinguishable
   *  instead of collapsing into the same string. */
  side: "orphan-resume";
  /** The phase the abandoned resume was continuing from (the manifest's dangling started phase), or
   *  `null` when the manifest recorded none. */
  resumedFromPhase: RunStep | null;
  /** The run's phase AT the moment of abandonment — what the resume left behind. */
  phaseAtQuarantine: RunPhase;
  /** WHY it was abandoned, named. ⛔ Never empty: a record without a reason is a silent delete. */
  reason: string;
  /** The terminal phase this record installs on the manifest. A quarantined run is never left
   *  `running`, so `findInterruptedRuns` cannot return it again. */
  terminalPhase: "failed";
}

/** The terminal phases of a run — ONE definition for this module. `report-service.ts` has the same
 *  set, but importing it here would invert the dependency (the service is this store's consumer). */
const TERMINAL_RUN_PHASES: ReadonlySet<RunPhase> = new Set<RunPhase>(["succeeded", "failed", "cancelled"]);

export function quarantineFilePath(root: string, runId: string): string {
  return path.join(runDir(root, runId), "quarantine.json");
}

export interface QuarantineRead {
  state: CarrierState;
  record: QuarantineRecord | null;
  reason: string | null;
}

/** Read the write-once quarantine fact. Three states (硬规则 3b): an unparseable record is NOT
 *  「not quarantined」 — it stays visible instead of silently re-arming a permanent wedge. */
export function readQuarantine(root: string, runId: string): QuarantineRead {
  const file = quarantineFilePath(root, runId);
  if (!fs.existsSync(file)) return { state: "absent", record: null, reason: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  const rec = parsed as QuarantineRecord | null;
  if (!rec || rec.schema !== REPORT_QUARANTINE_SCHEMA || typeof rec.runId !== "string" || typeof rec.reason !== "string" || rec.reason.trim() === "") {
    return { state: "unreadable", record: null, reason: "not a quay-report-quarantine/v1 document carrying a named reason" };
  }
  return { state: "ok", record: rec, reason: null };
}

/** Is this run quarantined? A record we cannot parse counts as quarantined too: the alternative
 *  (re-attempting it every round forever) is the permanent wedge this block exists to remove. */
export function isQuarantined(root: string, runId: string): boolean {
  return readQuarantine(root, runId).state !== "absent";
}

export interface QuarantineResult {
  state: "quarantined" | "already-quarantined" | "absent" | "unreadable";
  record: QuarantineRecord | null;
  reason: string | null;
  /** Did THIS call terminalise the manifest? (false ⇔ it was already terminal, or absent.) */
  terminalised: boolean;
}

/** Abandon ONE interrupted run: persist the named fact, then terminalise the manifest.
 *
 *  ORDER MATTERS. The RECORD is written FIRST because it is what `findInterruptedRuns` reads to
 *  stop returning the run — if the manifest write then fails, the run is still not re-attempted
 *  (the safe direction: a run we gave up on must not come back as a fresh duty every round). A run
 *  already terminal on disk keeps its phase (the resume may have finalised it as `failed` /
 *  `cancelled`) and only gains the record.
 *
 *  ⛔ Never throws for an absent/unreadable run: the caller is a producer that must be able to
 *  report 「nothing to abandon」 in its own Fact instead of dying. A blank reason DOES throw — a
 *  quarantine with no reason is the silent delete this record exists to forbid. */
export function quarantineInterruptedRun(
  root: string,
  runId: string,
  input: { reason: string; side?: QuarantineRecord["side"]; now?: () => Date },
): QuarantineResult {
  const reason = String(input.reason ?? "").trim();
  if (reason === "") throw new Error("quarantine: a NAMED reason is required (⛔ a boolean is not a record)");
  const existing = readQuarantine(root, runId);
  if (existing.state === "ok" && existing.record) {
    return { state: "already-quarantined", record: existing.record, reason: null, terminalised: false };
  }
  const read = readRun(root, runId);
  if (read.state !== "ok" || !read.run) {
    return { state: read.state === "unreadable" ? "unreadable" : "absent", record: null, reason: read.reason, terminalised: false };
  }
  const run = read.run;
  const now = input.now ?? (() => new Date());
  const record: QuarantineRecord = {
    schema: REPORT_QUARANTINE_SCHEMA,
    runId,
    quarantinedAt: now().toISOString(),
    side: input.side ?? "orphan-resume",
    resumedFromPhase: danglingStartedPhase(run)?.phase ?? null,
    phaseAtQuarantine: run.phase,
    reason,
    terminalPhase: "failed",
  };
  writeJsonAtomic(quarantineFilePath(root, runId), record);
  let terminalised = false;
  if (!TERMINAL_RUN_PHASES.has(run.phase)) {
    run.phase = "failed";
    run.error = `quarantined: ${reason}`;
    run.executorPid = null;
    run.updatedAt = record.quarantinedAt;
    writeRun(root, run);
    terminalised = true;
  }
  return { state: "quarantined", record, reason: null, terminalised };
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

// ── the model shard cache (resume across runs) ──────────────────────────────────────────────
//   .quay/reports/model-shards/<snapshotId>/<inputKey>.json
// One file per answered shard. The DIRECTORY is the snapshot id ⇒ a shard can only ever be read by
// a run over the SAME frozen snapshot (AC4: 「whose inputs still match the snapshot」). Runtime state
// under `.quay/reports/`, which is gitignored wholesale — no new carrier needs registering.

export const MODEL_SHARD_LAYOUT = path.join(".quay", "reports", "model-shards");

export function modelShardDir(root: string, snapshotId: string): string {
  return path.join(root, MODEL_SHARD_LAYOUT, snapshotId.replace(/[^A-Za-z0-9._-]/g, "_"));
}

export function modelShardPath(root: string, snapshotId: string, inputKey: string): string {
  return path.join(modelShardDir(root, snapshotId), `${inputKey}.json`);
}

/** Three states, never two (硬规则 3b): an unreadable shard is NOT a miss — a corrupt cache entry
 *  must stay visible instead of silently becoming 「we never answered this」. */
export function readModelShard(root: string, snapshotId: string, inputKey: string): { state: "ok" | "absent" | "unreadable"; record: ModelShardRecord | null; reason: string | null } {
  const file = modelShardPath(root, snapshotId, inputKey);
  if (!fs.existsSync(file)) return { state: "absent", record: null, reason: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  const rec = parsed as ModelShardRecord | null;
  if (!rec || rec.schema !== "quay-report-model-shard/v1" || !Array.isArray(rec.claims)) {
    return { state: "unreadable", record: null, reason: "not a quay-report-model-shard/v1 document" };
  }
  if (rec.inputKey !== inputKey || rec.snapshotId !== snapshotId) {
    // A shard stored under a key that does not match its own identity cannot be trusted as a hit.
    return { state: "unreadable", record: null, reason: `the shard names ${rec.snapshotId}/${rec.inputKey}, not the requested identity` };
  }
  return { state: "ok", record: rec, reason: null };
}

export function writeModelShard(root: string, record: ModelShardRecord): { path: string } {
  const file = modelShardPath(root, record.snapshotId, record.inputKey);
  writeJsonAtomic(file, record);
  return { path: file };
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

// ── latest (a pointer to the most recent ELIGIBLE succeeded report, never to a failure) ─────
//
// ⛔ `writeLatest` is a LOW-LEVEL pointer write. Its ONLY permitted caller is the report service's
// write phase, and only after `assessLatestEligibility(report).eligible` is true (AC-1004). The gate
// is not re-implemented here on purpose: one definition, read by the writer AND by the criteria that
// judge it (硬规则 4c — the writing judgement and the judging judgement must be the same function).

export function latestFilePath(root: string): string {
  return path.join(root, REPORT_LAYOUT.latestFile);
}

export function writeLatest(root: string, pointer: Omit<LatestPointer, "schema" | "updatedAt">, now: () => Date = () => new Date()): { path: string } {
  const value: LatestPointer = { schema: REPORT_LATEST_SCHEMA, ...pointer, updatedAt: now().toISOString() };
  const file = latestFilePath(root);
  writeJsonAtomic(file, value);
  return { path: file };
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
      reason: opts.warmupRunId ? `no preview revision exists for warmup run ${opts.warmupRunId}` : "no preview revision exists in this workspace",
    };
  }
  return { state: "ok", preview: best, reason: null };
}
