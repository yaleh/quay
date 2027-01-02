// report/run-store/types.ts — the RUN-CARRIER VOCABULARY of the full-history report service
// (task gap-routine-architecture-analysis-god-package-report-run-store-1559-lines-87-expor,
// extracted from report-run-store.ts, GOAL-920 S3).
//
// Everything a carrier under `report/run-store/` persists or reads back lives here: the manifest
// schema/phase vocabulary, the per-call ledger record, the synthesis plan, the token reading, the
// three-valued carrier state. The REPORT document's own schema (`ReportDocument`, `report:` ids)
// stays in `report/report-run-store.ts` — it is the product, not a run carrier.
//
// ── THE INDEPENDENT STATES (硬规则 3b) ───────────────────────────────────────────────────────
//   · `readRun` → state `ok` | `absent` | `unreadable` (a corrupt run.json is NOT "no run").
//   · `readReport` → the same three states, plus `reportId` integrity is verified on read.
//   · `latest.json` ABSENT (nothing succeeded yet) is a separate state from a run that FAILED: the
//     pointer only ever names a succeeded report, and its absence says exactly that.
//   · token usage: `actual` (the launcher reported it) / `estimated` (the planner's reservation) /
//     `unavailable` (no actual reading). `unavailable:true` NEVER carries a fabricated 0.

import type { ReportRunProvenance } from "../../core/profile-roles.ts";
// A TYPE-ONLY edge (erased at runtime) to the analyzer seam's repair lineage: a repaired attempt's
// ledger record must carry the SAME shape the runtime received from the adapter, and a second
// declaration here would be a second place for it to drift (task
// gap-domain-history-corrective-retry-on-refusal).
import type { AnalyzerShardRepairLineage, AnalyzerAnswerProtocol } from "../../semantic/domain-history/analyzer.ts";

/** THE REPAIR LINEAGE a repaired attempt's ledger record carries (see
 *  {@link AnalyzerShardRepairLineage}). `null`/absent ⇔ the attempt sent the shard's own bytes. */
export type ModelCallRepair = AnalyzerShardRepairLineage;

// ── THE PRODUCER-BINDING VOCABULARY LIVES HERE, NOT IN `report/analyzer-execution-binding.ts` ──
//
// `PersistedModelBinding` is a CARRIER type (it is what a manifest writes under `modelBinding`), so
// it belongs in this vocabulary file — and the placement is load-bearing: `analyzer-execution-binding.ts`
// lives one level UP (`report/`), and it imports `./run-store/*`. Declaring the persisted type
// up there and importing it back down here closed a `report` ⇄ `report/run-store` directory cycle
// (caught by `packages/quay/test/directory-cycle.test.mjs`, the AC-916 standing guard). The edge may
// only point report → run-store: this file stays a leaf, the behaviour (probing, identity, drift)
// stays in `analyzer-execution-binding.ts`, which re-exports these names unchanged.
export const ANALYZER_MODEL_BINDING_SCHEMA = "quay-analyzer-model-binding/v1";

/** The closed set of readings. `bound` ⇔ a launcher + its argv were RESOLVED; anything else is a
 *  named non-reading, never an empty identity (硬规则 3b). */
export type AnalyzerModelBindingState = "bound" | "unresolved";

/** WHY a binding could not be evaluated. A closed vocabulary so a reader can tell 「the host is not
 *  installed」 from 「the carrier does not declare this role」 without parsing prose. */
export type AnalyzerModelBindingCode =
  | "binding-not-supplied"
  | "host-unavailable"
  | "host-unreadable"
  | "launcher-unavailable"
  | "argv-unusable"
  | "binding-invalid";

export interface AnalyzerModelBinding {
  schema: typeof ANALYZER_MODEL_BINDING_SCHEMA;
  state: AnalyzerModelBindingState;
  /** The profile ROLE the launcher was resolved through (`report-synthesizer` in production). */
  role: string;
  /** The resolved launcher executable = the argv's own `argv[0]`. `null` ⇔ nothing was resolved. */
  launcher: string | null;
  /** The `--model` ALIAS the resolved argv declares. `null` ⇔ the argv declares none — ⛔ not
   *  「an unknown model」, and never a substituted value. */
  model: string | null;
  /** sha256 over `{schema, role, argv}` — the reproducible address of the WHOLE resolved argv.
   *  `null` ⇔ no argv was resolved. */
  digest: string | null;
  /** The machine reading of a non-`bound` state (`null` ⇔ bound). */
  code: AnalyzerModelBindingCode | null;
  /** Why it is not bound — the host's own words when it had any (a role the carrier does not
   *  declare, a launcher shape with no `-p`, a host that printed nothing). */
  reason: string | null;
}

/** The summary a run persists (⛔ the full argv never enters a carrier: the digest addresses it, so
 *  only the three non-secret fields are written). It IS an `AnalyzerModelBinding` plus the readings
 *  a later execution needs to re-check it. */
export interface PersistedModelBinding extends AnalyzerModelBinding {
  /** `analyzerModelIdentity(binding)` — the string the shard cache's model axis carries. */
  identity: string;
  /** `bindingIsCacheable(binding)`: may this run read/write the analyzer shard cache? */
  cacheable: boolean;
}

export const REPORT_RUN_SCHEMA = "quay-report-run/v1";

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
  /** THE REPAIR LINEAGE of a REPAIRED attempt (task gap-domain-history-corrective-retry-on-refusal):
   *  which refusal this attempt answered, the note's hash/length, the prompt bytes this attempt sent
   *  and the shard's own first-ask bytes it was built from. ABSENT/`null` ⇔ the attempt sent the
   *  shard's own request. The distinction is a reading, not a decoration: 「this spend was a repair」
   *  and 「this spend was the first ask」 must be tellable apart from the ledger alone. */
  repair?: ModelCallRepair | null;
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

// ── THE ANALYZER SEAM'S PERSISTED STATE (GOAL-932 / AC-1103) ────────────────────────────────
//
// ONE report runtime, TWO analyzers. Everything an analyzer-run needs a later reader (or a resumed
// execution) to know is here, on the manifest: WHICH analyzer, WHICH schema/codec/prompt versions,
// the FROZEN INPUT it was accepted against, the ACCEPTED PLAN with its budgets and fingerprint, the
// shard cache identity axes, and the shard reading (replayed vs reused). ⛔ These are READINGS, not
// declarations: `shards.replayed` is written by the execution that actually replayed a shard, and
// `latest.moved` by the write phase that actually moved the pointer.
//
// `RunManifest.analyzer` is OPTIONAL: a manifest written before the seam existed carries none, and
// that absence means 「legacy claims run」 (硬规则 6 — absence is not a value, so nothing here
// back-fills it). A run created by the seam ALWAYS carries the block, including the default kind.
export const ANALYZER_IMPLEMENTATIONS = ["legacy-claims", "replay", "model"] as const;
export type AnalyzerImplementation = (typeof ANALYZER_IMPLEMENTATIONS)[number];

/** HOW a shard's answer is carried (closed vocabulary; see `semantic/domain-history/analyzer.ts`). */
export const ANALYZER_TRANSPORTS = ["none", "replay", "model"] as const;
export type AnalyzerTransport = (typeof ANALYZER_TRANSPORTS)[number];

/** One frozen input family's digest. `hash: null` ⇔ the family was NOT read (the state says why). */
export interface AnalyzerFrozenInputRow {
  source: string;
  state: string;
  hash: string | null;
  records: number | null;
}

export interface AnalyzerFrozenInputState {
  /** sha256 over the frozen rows + the snapshot identity: the INPUT ADDRESS a plan is accepted for. */
  inputHash: string;
  /** The observation cutoff the frozen input was entitled to read to (`snapshot.frozenAt`). */
  observedThrough: string | null;
  rows: AnalyzerFrozenInputRow[];
  /** WHICH artifact the frozen input was built from: the legacy `quay-report-snapshot/v1`
   *  projection, or the APPROVED authority-aware domain snapshot. The two are different inputs and
   *  cannot share an address (case B). */
  source?: "legacy-snapshot" | "domain-snapshot";
  /** The authority-aware snapshot's manifest hash, when `source === "domain-snapshot"` (it is part
   *  of the input address). Omitted for a legacy snapshot — absence is not a fabricated hash. */
  manifestHash?: string | null;
}

/** ONE planned shard of the analyzer's frozen plan. */
export interface AnalyzerShardPlan {
  shardId: string;
  kind: "map" | "reduce";
  level: number;
  /** sha256 of the shard's OWN frozen input (the plan's acceptance binding). */
  inputHash: string;
  /** sha256 of the prompt bytes the analyzer's codec produces for this shard. */
  promptHash: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
}

/** The ACCEPTED plan (persisted BEFORE execution returns — the detached-start requirement). */
export interface AnalyzerPlanState {
  fingerprint: string;
  budget: { contextTokens: number; outputReserveTokens: number; callOverheadTokens: number; unitOverheadTokens: number };
  estimatedTokens: number;
  shards: AnalyzerShardPlan[];
}

/**
 * The shard cache identity axes (GOAL-932 Plan 3). A shard may be reused ONLY when ALL of them
 * match: a hit cannot cross kinds, schemas, codecs/prompts, model configurations, plans or frozen
 * inputs. Kept on the manifest so a reader can re-derive a cache key (or prove why it missed).
 */
export interface AnalyzerCacheIdentityState {
  kind: string;
  schema: string;
  codecVersion: string;
  promptVersion: string;
  /** The model identity/configuration this run's shards were carried under (`replay:<id>` for a
   *  recorded-answer run, ⛔ never a model name it did not use). */
  model: string;
  planFingerprint: string;
}

/** What the execution actually did with its shards. Counts, never booleans (硬规则 3). */
export interface AnalyzerShardReading {
  planned: number;
  /** Shards answered by the analyzer's own codec (a replay invocation — NOT a model call). */
  replayed: number;
  /** Shards served from the persisted analyzer cache (nothing was invoked). */
  reused: number;
  /** CALLER ATTEMPTS the shards cost (a retried shard counts every attempt). `0` ⇔ no shard was
   *  answered in this execution (all reused, or the run failed before the map phase). */
  attempts?: number;
  /** Launcher invocations actually spent (⛔ a replay spends none). */
  invocations?: number;
}

/**
 * The ACCEPTED HANDOFF a run was prepared from (case B): the APPROVED authority-aware snapshot, the
 * plan/budget accepted for it, and the reference/protection values the acceptance was made under.
 * Persisted so a later execution (a detached child, a resume, a reader) re-checks against the SAME
 * acceptance instead of re-freezing a weaker projection or silently swapping a budget.
 */
export interface AnalyzerAcceptedHandoff {
  /** WHICH artifact the frozen input came from. Both are accepted, neither is a fallback. */
  source: "legacy-snapshot" | "domain-snapshot";
  snapshotId: string;
  /** The authority-aware manifest hash (null ⇔ the legacy snapshot route). */
  manifestHash: string | null;
  /** The accepted ANALYZER plan's fingerprint (⛔ never re-planned in place). */
  planFingerprint: string;
  /** The Q2 REPORT plan the snapshot was bound to (`snapshot.planBinding.planFingerprint`) — a
   *  different vocabulary from the analyzer plan above, and the reason both are recorded. `null` ⇔
   *  the legacy-snapshot route, which has no Q2 binding. */
  reportPlanFingerprint: string | null;
  /** The EXACT budget the plan was accepted under, with all four values present. */
  budget: { contextTokens: number; outputReserveTokens: number; callOverheadTokens: number; unitOverheadTokens: number };
  /** The merge-target reference the acceptance was made against (snapshot route only). */
  reference: { ref: string | null; refSha: string | null } | null;
  /** The protection values the acceptance fixed (snapshot route only). */
  protection: { complete: boolean; contractVersion: string | null; producerVersion: string | null; counts: { tasks: number; coverage: number; spans: number } } | null;
}

export interface AnalyzerRunState {
  kind: string;
  registrationId: string;
  schema: string;
  producerVersion: string;
  codecVersion: string;
  promptVersion: string;
  implementation: AnalyzerImplementation;
  /** WHICH ANSWER CONTRACT this run's ACCEPTED plan was built under (task
   *  gap-domain-history-compact-protocol-unreachable-on-run-path). ABSENT ⇔ a manifest written
   *  before this axis existed, which reads as `"v4"` — the only contract such a plan can have been
   *  shaped by (硬规则 6: nothing back-fills it, and the absence is a reading, not a default).
   *  An EXECUTION that would speak a different contract than the one recorded here is refused BY
   *  NAME (`answer-protocol-mismatch`), ⛔ never 「execute wins」: the shard identity this run's cache
   *  keys were minted under (`cacheIdentity.promptVersion`/`codecVersion`) moves WITH this axis. */
  answerProtocol?: AnalyzerAnswerProtocol;
  /** HOW the shard answers are carried. `replay` ⇔ recorded answers (zero model calls);
   *  `model` ⇔ the shared async caller port (the runtime's attempt/retry/usage path). */
  transport: { mode: AnalyzerTransport; reason: string };
  /** WHICH ACCEPTED HANDOFF this run executes, when its input did not come from the runtime's own
   *  in-memory freeze. Present on every analyzer run (both routes), so 「what was accepted」 is a
   *  persisted reading rather than a recomputation. */
  accepted?: AnalyzerAcceptedHandoff | null;
  frozenInput: AnalyzerFrozenInputState | null;
  plan: AnalyzerPlanState | null;
  cacheIdentity: AnalyzerCacheIdentityState | null;
  /** WHICH PRODUCER the cache identity's model axis is bound to (task
   *  gap-domain-history-production-execution-binding): the role, the resolved launcher, the
   *  `--model` alias and the argv digest — ⛔ never a credential, and never the full argv.
   *  ABSENT ⇔ a manifest written before this reading existed (硬规则 6: nothing back-fills it),
   *  which is also why an old run's cache identity is never re-read as "verified". */
  modelBinding?: PersistedModelBinding | null;
  /** WHETHER this run may read OR write the analyzer shard cache. An UNRESOLVED producer binding
   *  (no launcher/model could be resolved) makes a run non-cacheable: its identity would otherwise
   *  be shared by every other unresolved producer, so a hit would be 「another producer's answer」
   *  and a write would poison that shared slot. ABSENT ⇔ predates the reading (⛔ not `cacheable`). */
  cacheability?: { cacheable: boolean; reason: string | null } | null;
  shards: AnalyzerShardReading | null;
  /** The immutable artifact this run installed (kind-isolated; ⛔ never the legacy claims report). */
  publication: { file: string; reportId: string; reportHash: string } | null;
  /** WHAT HAPPENED TO THE KIND-ISOLATED POINTER. `moved:false` + named reasons, or null ⇔ this
   *  execution never reached a write phase. */
  latest: { moved: boolean; reasons: string[] } | null;
  /** A NAMED refusal that stopped the analyzer path before any shard ran. */
  refusal: { code: string; reason: string } | null;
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
  /** WHICH ANALYZER this run executes and everything the seam persisted (see `AnalyzerRunState`).
   *  ABSENT ⇔ the manifest predates the seam ⇒ a legacy claims run (硬规则 6: never back-filled). */
  analyzer?: AnalyzerRunState | null;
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

// ── THE FAILED-RUN REPAIR-HANDOFF VOCABULARY (task gap-report-failed-run-obligation-repair-handoff)
//
// A run that reached `phase: "failed"` is a TERMINAL fact about an evaluation, not about the OBLIGATION
// the evaluation was serving. The handoff vocabulary below is what lets a later reader — a fresh
// process, the meta driver, an auditor — answer four SEPARATE questions about one failed run without
// re-reading prose and without spending a model call:
//
//   ① WHICH failed event       (`runId` + `shardId` + attempt + the raw reply's hash)
//   ② WHICH obligation it left unpaid (a real task/AC pair)
//   ③ WHICH repair owns it, and at what revision
//   ④ WHAT the SAME raw bytes read as under that repair (zero model) and what happens next
//
// ⛔ THE STATES ARE INDEPENDENT (硬规则 3b). 「no link was ever declared」, 「the link is malformed」,
// 「the run carrier is gone」, 「the carrier is there but unparseable」, 「nobody owns the repair」,
// 「the readiness axis could not be MEASURED」, 「the repair is NOT in this tree」, 「the repair IS in
// this tree and the codec moved on past it」, 「the reply was re-judged and refused」, 「re-judged and
// accepted」 and 「a human must rule」 are ELEVEN different facts. Folding any two of them into one
// value would let 「I could not check」 wear the same word as 「it checked out」 — the exact defect this
// family of states exists to refuse.
//
// ⚠️ The three readiness states were ONE value until gap-meta-evaluatereportrepairlink. The predicate
// was 「shipped codec ≠ declared codec ⇒ repair-not-ready」, whose single instruction is
// `land-repair-revision`; a repair that had ALREADY landed while the tree's codec advanced past it
// therefore read `repair-not-ready` forever and the meta driver recommended an action that could not
// possibly change the reading (4 consecutive rounds). The equality itself is untouched — it is still
// what makes a verdict attributable — but the two situations it cannot tell apart now have their own
// states, and 「I could not measure it」 has a third.
export const REPORT_REPAIR_LINK_SCHEMA = "quay-report-repair-link/v1";

export const REPORT_REPAIR_STATES = [
  "link-missing",
  "link-invalid",
  "source-carrier-missing",
  "source-carrier-unreadable",
  "owner-unresolved",
  "repair-readiness-undecidable",
  "repair-not-ready",
  "repair-superseded",
  "rejudge-refused",
  "rejudge-passed",
  "awaiting-human",
] as const;
export type ReportRepairState = (typeof REPORT_REPAIR_STATES)[number];

/** WHAT A HUMAN/DRIVER SHOULD DO NEXT. A closed vocabulary for the same reason the states are one:
 *  「the repair revision must land」 and 「the reply must be re-judged」 are different instructions,
 *  and a free-text `nextAction` would let two different situations share one sentence.
 *  ⚠️ `measure-repair-readiness` and `redeclare-link` exist because `land-repair-revision` was being
 *  issued for a repair that was already in the tree — an instruction that cannot change the reading
 *  is worse than no instruction, since the consumer spends a round on it every round. */
export const REPORT_REPAIR_NEXT_ACTIONS = [
  "declare-link",
  "repair-link",
  "read-source-carrier",
  "resolve-owner",
  "measure-repair-readiness",
  "land-repair-revision",
  "redeclare-link",
  "await-human",
  "rejudge-failed-reply",
  "obligation-rejudged",
] as const;
export type ReportRepairNextAction = (typeof REPORT_REPAIR_NEXT_ACTIONS)[number];

/** WHO OWNS THE REPAIR. Two shapes, both EVIDENCE-BEARING, and ⛔ neither is a guess:
 *  · `abi-task`      — a task in the store, checked to exist at read time;
 *  · `branch-commit` — an executor identity that left a commit touching the repaired codec (the
 *    store may never have carried a task file for it, and ⛔ this reads 「no ABI task」 honestly
 *    instead of inventing one).
 *  `revision` is the commit sha the repair was made at; it is the axis the readiness of the repair is
 *  judged on. */
export const REPORT_REPAIR_OWNER_KINDS = ["abi-task", "branch-commit"] as const;
export type ReportRepairOwnerKind = (typeof REPORT_REPAIR_OWNER_KINDS)[number];

export interface ReportRepairOwner {
  kind: ReportRepairOwnerKind;
  /** A task id (`gap-…`) or a branch name (`task/…`) — ⛔ never a display title. */
  id: string;
  /** The commit the repair was made at. */
  revision: string;
}

/**
 * THE DECLARATION. It lives in ONE place — the obligation carrier task's `extra.report_repair_links` —
 * and it is the ONLY thing that ties a failed run to a repair. ⛔ It is a claim, not a reading: every
 * field below is RE-CHECKED against the carriers when the reading is computed, and a claim that does
 * not hold reads `link-invalid` with the failing field named.
 */
export interface ReportRepairLink {
  schema: typeof REPORT_REPAIR_LINK_SCHEMA;
  /** The failed run this link is about. */
  runId: string;
  /** The shard whose reply was refused (`task:units:u000-…`). */
  shardId: string;
  /** 1-based; `null` ⇒ 「the first recorded attempt of this shard」 (a reader must not guess 1). */
  attempt: number | null;
  /** 1-based run execution; `null` ⇒ 「the first execution」. */
  execution: number | null;
  /** THE OBLIGATION the failed evaluation was serving — a real task and a real AC id. */
  obligation: { taskId: string; ac: string };
  /** WHO owns the repair, and where. */
  owner: ReportRepairOwner;
  /** WHAT the repair promises: the codec version the reply must be re-judged UNDER, and the commit
   *  that moved it. The two are separate on purpose — a commit can land the code without this tree
   *  shipping it (`repair-not-ready`), and this tree's codec can have moved on PAST it
   *  (`repair-superseded`). Both are refusals to attribute; ⛔ neither is 「the repair failed」. */
  repair: { codecVersion: string; revision: string };
  /** The raw reply's sha256 — the identity the re-judgment consumes. Re-judging DIFFERENT bytes is
   *  not a re-judgment of this obligation, so the reading re-derives this from the attempt carrier. */
  rawHash: string;
  /** Why this link exists, in one line (prose is allowed ONLY here — ⛔ never as a state). */
  note: string | null;
}

/** The zero-model re-judgment's own reading. `not-run` is a REAL third value: a reply that was not
 *  judged must never share a word with one that was judged and refused (硬规则 3b). */
export interface ReportRepairRejudgement {
  /** `accepted` / `refused` / `not-run`. */
  outcome: "accepted" | "refused" | "not-run";
  /** The codec's named refusal code when `outcome === "refused"`; `null` otherwise. */
  code: string | null;
  reason: string | null;
  /** The codec version that actually judged (`null` ⇔ nothing judged). */
  codecVersion: string | null;
  /** true ⇔ `codecVersion` IS the version the repair revision declares — i.e. the verdict is
   *  attributable to the repair. ⛔ `false` never means 「the repair failed」: it means 「this tree
   *  cannot answer that question yet」, and the state says WHICH readiness fact applies
   *  (`repair-not-ready` / `repair-superseded` / `repair-readiness-undecidable`). */
  attributable: boolean;
  /** The frozen input hash the judgment was made against (the attempt's own `inputHash`). */
  inputHash: string | null;
  /** The unit's own task count vs the corpus's — the SCOPE the verdict was made at. Both numbers
   *  are counted from the frozen snapshot; a verdict judged at corpus scope is not a verdict about
   *  the unit (that was the rejected run's own defect). */
  unitTaskCount: number | null;
  corpusTaskCount: number | null;
}

/** What a link's owner resolution found. `detail` names the failed check when it did not resolve. */
export interface ReportRepairOwnerResolution {
  state: "ok" | "unresolved";
  /** The kind actually verified (`null` ⇔ unresolved). */
  kind: ReportRepairOwnerKind | null;
  id: string | null;
  revision: string | null;
  /** The evidence the resolution rests on (a task's status, a commit subject), or the reason it
   *  failed. */
  detail: string | null;
}

/** THE FOUR SEGMENTS a handoff binds, each independently readable (硬规则 3). A segment that could
 *  not be read is `null` + the state names why — ⛔ never a filled-in plausible value. */
export interface ReportRepairSegments {
  /** ① The terminal event: the run's phase, its error name, and the shard/attempt it died on. */
  event: {
    runId: string;
    phase: string;
    errorCode: string | null;
    shardId: string;
    attempt: number;
    execution: number;
    inputHash: string | null;
    rawHash: string;
    rawChars: number | null;
  } | null;
  /** ② The unpaid obligation. */
  obligation: { taskId: string; ac: string; status: string | null } | null;
  /** ③ The owner + the revision. */
  owner: ReportRepairOwnerResolution | null;
  /** ④ The re-judgment of the SAME bytes. */
  rejudge: ReportRepairRejudgement | null;
}

/** THE PROJECTION a consumer reads. Never a second source of truth: `state` is DERIVED from the
 *  segments on every read, and nothing here is ever written back onto the run, the attempt, the
 *  task or the pointer. */
export interface ReportRepairReading {
  schema: "quay-report-repair-reading/v1";
  state: ReportRepairState;
  reason: string;
  nextAction: { kind: ReportRepairNextAction; detail: string };
  segments: ReportRepairSegments;
  /** The codec version this TREE ships — the other half of the readiness comparison. */
  shippedCodecVersion: string | null;
  /** The commit of the code that produced this reading (the producer's own identity). ⛔ `null` ⇔
   *  the producer could not resolve it, which a reader must treat as 「not recorded」. */
  implementationRevision: string | null;
  readingAt: string;
}

export type CarrierState = "ok" | "absent" | "unreadable";

export interface RunRead {
  state: CarrierState;
  run: RunManifest | null;
  reason: string | null;
}

/** The zeroed progress block a newly created run carries (and a legacy manifest is read as). */
export function emptyProgress(): RunProgress {
  return { tasks: 0, sections: 0, units: 0, mapBatches: 0, reduceLevels: 0, claims: 0, sectionsCovered: 0, modelCalls: 0, rejectedClaims: 0, reusedShards: 0 };
}
