// domain-history/task-analyzer.ts — Quay's OWN task/theme domain synthesis, as ONE analyzer behind
// the shared report runtime (GOAL-932 / AC-1104; task gap-domain-history-task-theme-synthesis).
//
// ── WHAT THIS SHIPS, IN ONE PARAGRAPH ───────────────────────────────────────────────────────────
// A `domain-history` analyzer adapter whose shards are planned from the APPROVED authority-aware
// snapshot, whose prompts print that snapshot's frozen task rows (status / labels / dependsOn /
// sections with excerpt hashes), whose answers are decoded by the strict codec in `task-codec.ts`,
// and whose deterministic reduce produces the contract's FIVE collections plus the mechanical
// comparison — taskSemantics, themes (many-label members), relations (original kind/direction,
// multi-evidence), developments and openItems — with every semantic payload in a NAMED field and
// ⛔ never in a claims string.
//
// ── TASK-ONLY, SAID OUT LOUD ────────────────────────────────────────────────────────────────────
// THIS IS AN INTERIM SLICE. It reads ONE source family (`task`). `goal`, `commit`, `event`,
// `attempt` and `session-ref` are NOT collected; their coverage rows carry `unimported` with a named
// diagnostic and ⛔ may never be counted as `evaluated-zero`, and a task-only success cannot
// establish GOAL-932. `TASK_ONLY_SCOPE` / `describeTaskOnlyScope()` is that statement as data, so a
// consumer reads the boundary from the producer instead of inferring it from an absence.
//
// ── THE INPUT IS THE APPROVED ARTIFACT, NEVER A HASH OF IT ────────────────────────────────────
// The adapter is CONSTRUCTED from a `DomainHistorySnapshot` (the Q2 artifact: selection, per-field
// authority, frozen spans, coverage). `buildFrozenInput` refuses (`accepted-source-drift`) when the
// runtime hands it a source whose `snapshotId`/`manifestHash` is not this artifact's — so the prompt
// material can never come from a legacy projection, a re-read of a moving store, or a hash alone.
// The artifact's own integrity is re-derived at construction (`verifyDomainHistorySnapshot`): a
// tampered body / swapped root / relabelled authority is `snapshot-invalid`, never a corpus.
//
// ── WHAT THE ITEMS' AUTHORITY SAYS ────────────────────────────────────────────────────────────
// Themes / relations / developments / open items are `proposed`: Quay's analysis of the frozen rows,
// which the rows themselves do not assert. ⛔ They are NOT marked `model` — the contract reserves
// that word for a payload whose COMPLETE reply this document cites, and in a REPLAY this run made
// zero model calls (`analysis.modelCalls = 0`); calling the payload `model` would put two histories
// of one document in the same artifact (the contract's `model-provenance-without-model-calls`). The
// raw replies stay byte-exact in the recording fixture and in the runtime's shard store, which is
// what makes the replay deterministic. Mechanical readings (taskSemantics, the status comparison, the
// unfinished-task open items) are `mechanical` with NO producer — a field delta read from the source.
//
// ── NO SECOND EXECUTOR ───────────────────────────────────────────────────────────────────────
// ⛔ There is no loop, no retry, no cache and no store in this file: `call` answers from the recorded
// replies (or the caller's own port), the runtime owns attempts/cancel/recovery/publication, and the
// report's identity is stamped the same way the reference adapter stamps it. The SHIPPING adapter
// registry still carries no domain generator (`capabilities` still says `run: unsupported`): this
// adapter is registered by the caller that has the approved artifact — that is the seam, not a
// capability.

import {
  DOMAIN_HISTORY_CONTRACT_VERSION,
  DOMAIN_HISTORY_PRODUCER_VERSION,
  DOMAIN_HISTORY_SCHEMA,
  canonicalJson,
  computeReportHash,
  domainReportIdFor,
  validateDomainReport,
  type DomainCollection,
  type DomainDevelopment,
  type DomainHistoryReport,
  type DomainOpenItem,
  type DomainRelation,
  type DomainTheme,
  type EvidenceRef,
  type MechanicalComparison,
  type ComparisonField,
  type ComparisonState,
  type DomainField,
  type FieldAuthority,
  type SourceCoverage,
  type SourceKind,
  type SubjectRef,
  type TemporalReading,
  type ValidationIssue,
} from "./contract.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { isPlainRecord } from "../../kernel/plain-record.ts";
import {
  DOMAIN_PLANNER_BUDGET,
  buildDomainFrozenInput,
  estimatePromptTokens,
  fingerprintPlan,
  isAnalyzerRefusal,
  plannerCapacityTokens,
  refuseAnalyzer,
  validatePlannerBudget,
  type AnalyzerAdapter,
  type AnalyzerCall,
  type AnalyzerFactoryRunOptions,
  type AnalyzerFrozenInput,
  type AnalyzerFrozenSource,
  type AnalyzerOk,
  type AnalyzerPlan,
  type AnalyzerPlannerBudget,
  type AnalyzerRefusal,
  type AnalyzerShard,
  type AnalyzerShardAnswer,
  type AnalyzerShardContext,
  type AnalyzerShardRepair,
  type AnalyzerShardRepairInput,
  type AnalyzerShardRequest,
  type AnalyzerStampedIdentity,
} from "./analyzer.ts";
import { taskOnlyScopeReading, type TaskOnlyScopeReading as CapabilityTaskOnlyReading, type TaskOnlyScopeResult } from "./capabilities.ts";
import {
  DOMAIN_HISTORY_SNAPSHOT_SCHEMA,
  snapshotTaskSemantics,
  verifyDomainHistorySnapshot,
  type DomainHistorySnapshot,
  type DomainSnapshotTask,
} from "./snapshot.ts";
import type { AttemptFact, CommitFact, DomainFact, DomainFactsBundle, EventFact, GoalFact } from "./facts.ts";
import {
  TASK_PROMPT_VERSION,
  TASK_SYNTHESIS_SHARD_ID,
  buildTaskCorpus,
  factSummaryOf,
  planTaskUnits,
  taskSynthesisPrompt,
  taskUnitPrompt,
  unitIdOfShard,
  type SynthesisUnitInput,
  type TaskCorpus,
  type TaskUnit,
} from "./task-prompts.ts";
import {
  decodeSynthesisAnswer,
  decodeUnitAnswer,
  checkSynthesisReduce,
  payloadDigest,
  taskSubject,
  themeIdOf as themeIdOfFromCodec,
  themeSubject,
  type DecodedSynthesisAnswer,
  type DecodedUnitAnswer,
  type RawRelation,
  type RawTheme,
} from "./task-codec.ts";
import { evidenceRefOfFact } from "./fact-evidence.ts";
import {
  COMPACT_CODEC_VERSION,
  COMPACT_PROMPT_VERSION,
  compactSynthesisPrompt,
  compactUnitPrompt,
  decodeCompactSynthesisAnswer,
  decodeCompactUnitAnswer,
  renderQuantitativeClaims,
  synthesisCatalogOf,
  unitCatalogOf,
} from "./compact-answer.ts";
import type { ReferenceCatalog } from "./reference-catalog.ts";
import { repairLineageOf } from "./refusal-repair.ts";

// ── identity of this producer ──────────────────────────────────────────────────────────────

export const TASK_DOMAIN_ANALYZER_KIND = "domain-history" as const;
export const TASK_DOMAIN_ANALYZER_REGISTRATION_ID = "analyzer/domain-history-task-replay/v1";
/** The producer id carried on every `proposed` item this adapter emits. */
export const TASK_DOMAIN_PRODUCER_ID = "analyzer/domain-history-task/v1";
export const TASK_DOMAIN_CODEC_VERSION = "quay-domain-history-task-codec/v2";
export const TASK_DOMAIN_PROMPT_VERSION = TASK_PROMPT_VERSION;
/** The SAME two axes under the compact (v5) contract. They move TOGETHER with `answerProtocol`, so a
 *  v4 shard and a v5 shard never share a cache identity — 「the reply answered a different contract」
 *  is a cache MISS, not a silently reused answer (硬规则 3b: 读不懂 ≠ 合格). */
export const TASK_DOMAIN_CODEC_VERSION_COMPACT = COMPACT_CODEC_VERSION;
export const TASK_DOMAIN_PROMPT_VERSION_COMPACT = COMPACT_PROMPT_VERSION;

/** Every family this analysis does NOT read. The list is the boundary, not a to-do: each one is a
 *  coverage row that must stay `unimported` here (a fabricated `evaluated-zero` is refused by the
 *  codec before it can reach a document). */
export const TASK_ONLY_UNCOLLECTED_FAMILIES = ["goal", "commit", "event", "attempt", "session-ref"] as const;

export const TASK_ONLY_SCOPE = {
  scope: "task-only-interim",
  /** The ONE source family this analyzer reads. */
  evaluatedFamilies: ["task"] as SourceKind[],
  uncollectedFamilies: [...TASK_ONLY_UNCOLLECTED_FAMILIES] as SourceKind[],
  /** ⛔ A task-only report is NOT evidence of full GOAL-932 closure. */
  fullGoalEstablished: false,
} as const;
// NB: the human-readable `reason` lives in `capabilities.ts#taskOnlyScopeReading` — the ONE place the
// boundary sentence is written (硬规则 5b). This module carries the DATA (which families), not a
// second copy of the prose.

/** The ONE task-only declaration, built by the capability probe's own function
 *  (`capabilities.ts#taskOnlyScopeReading`) so the analyzer and the capability surface cannot tell two
 *  stories about the same boundary (硬规则 5b: one statement, one home). */
export type TaskOnlyScopeReading = CapabilityTaskOnlyReading;

/** A boolean discriminant does not narrow a union under this repo's tsconfig (strict:false), so a
 *  refusal is read through a PREDICATE (the same discipline `isAnalyzerRefusal` carries for the
 *  analyzer seam). */
function isScopeRefusal(result: TaskOnlyScopeResult): result is Extract<TaskOnlyScopeResult, { ok: false }> {
  return result.ok === false;
}

/** The task-only declaration AS A READING (for a CLI / capability surface). A caller may NARROW the
 *  evaluated set, but a caller that claims another family is a NAMED refusal — ⛔ never a wider
 *  advertisement (that is exactly how 「未采集」 would turn into a capability). */
export function describeTaskOnlyScope(
  claimed: { evaluatedFamilies?: readonly string[] } = {},
): AnalyzerOk<TaskOnlyScopeReading> | AnalyzerRefusal {
  const claimedFamilies = Array.isArray(claimed.evaluatedFamilies) ? claimed.evaluatedFamilies : TASK_ONLY_SCOPE.evaluatedFamilies;
  for (const family of claimedFamilies) {
    if (!TASK_ONLY_SCOPE.evaluatedFamilies.includes(family as SourceKind)) {
      return refuseAnalyzer(
        "answer-fabricated-coverage",
        "task-only-scope",
        `this analyzer reads ${JSON.stringify(TASK_ONLY_SCOPE.evaluatedFamilies)}; ${JSON.stringify(family)} is not collected here and may not be advertised as evaluated`,
      );
    }
  }
  const reading = taskOnlyScopeReading({ evaluatedFamilies: TASK_ONLY_SCOPE.evaluatedFamilies });
  if (isScopeRefusal(reading)) {
    return refuseAnalyzer("answer-fabricated-coverage", "task-only-scope", reading.reason);
  }
  return { ok: true, value: reading.reading };
}

// ── the adapter's own numbers ─────────────────────────────────────────────────────────────

/** The smallest output reservation a shard is planned for (and may ask its caller for). */
const TASK_SHARD_OUTPUT_FLOOR = 1_024;

export function taskShardOutputReservation(plannedOutputTokens: number, promptTokens: number, contextTokens: number): number {
  const perCall = Number.isFinite(plannedOutputTokens) && plannedOutputTokens > 0 ? plannedOutputTokens : 0;
  const context = Number.isFinite(contextTokens) && contextTokens > 0 ? contextTokens : 0;
  const input = Number.isFinite(promptTokens) && promptTokens > 0 ? promptTokens : 0;
  const room = context > 0 ? Math.max(0, context - input) : perCall;
  return Math.max(TASK_SHARD_OUTPUT_FLOOR, Math.min(perCall, room));
}

/** Recorded replies, keyed by `<inputHash>:<shardId>`. A `string` value is the COMPLETE raw reply
 *  exactly as it was recorded (byte-for-byte replay); an object value is a reply that was recorded
 *  parsed and is re-serialized deterministically. */
export interface TaskDomainResponses {
  readonly [key: string]: string | unknown;
}

export interface TaskDomainAnalyzerOptions {
  /** The APPROVED authority-aware artifact this analysis reads. */
  snapshot: DomainHistorySnapshot;
  /** REPLAY: recorded replies keyed by `<inputHash>:<shardId>`. A `string` value is the COMPLETE raw
   *  reply exactly as it was recorded (byte-for-byte replay). */
  responses?: TaskDomainResponses;
  /** MODEL: the shared async caller port — a production launcher (the configured role's model host)
   *  OR a fake/recorded caller. Passing it is what makes this a MODEL-transport adapter; `responses`
   *  is then unused. ⛔ A replay is a RECORDING; a model transport is a GENERATION, and the two are
   *  never the same reading (`analysis.modelCalls` says which one happened). */
  call?: AnalyzerCall | null;
  /** WHICH transport this adapter is. Defaults to `model` when a caller is supplied, `replay`
   *  otherwise — but it is stated EXPLICITLY wherever the two could disagree (a factory-built
   *  generator is a model transport that carries no caller of its own, so the runtime supplies the
   *  configured role's launcher). ⛔ The mode is never inferred from whether a call happened to be
   *  made: it is what the manifest's `transport` and the document's `analysis.modelCalls` read. */
  transport?: "replay" | "model";
  recordedAt?: string;
  /** The model/provenance axis a MODEL transport records (e.g. `model:report-synthesizer`). A replay
   *  names the replay and ⛔ never a model it did not call. */
  modelIdentity?: string;
  /** How many task units one map shard carries. */
  batchSize?: number;
  /**
   * WHICH ANSWER CONTRACT this adapter asks for and reads back (AC-1104, task
   * gap-domain-history-compact-answer-contract).
   *
   *   "legacy"  (default) — the v4 contract: the reply TRANSCRIBES `{taskId, section, excerptHash}`
   *                       for every citation. Every recorded artifact, every replayed reply and every
   *                       stored cache shard in this workspace was produced under it, so it stays the
   *                       default and old material keeps replaying under the contract it declared.
   *   "compact"           — the v5 contract: the prompt freezes a short-reference catalog and the
   *                       reply SELECTS tokens. New generation uses it; it cannot read a v4 reply
   *                       (`answer-contract-mismatch`) and a v4 adapter cannot read a v5 reply.
   *
   * ⛔ The protocol is a DECLARED axis, never inferred from the bytes: an adapter that guessed from
   * the reply would serve one contract's cache to the other's request.
   */
  answerProtocol?: "legacy" | "compact";
}

export function taskDomainReplayKey(inputHash: string, shardId: string): string {
  return `${inputHash}:${shardId}`;
}

/**
 * The identity a MODEL-transport adapter records when the runtime resolved NO producer binding.
 *
 * It is a NAMED non-reading, ⛔ never a shared `model:unstated`: the run is marked non-cacheable by
 * the runtime (`AnalyzerRunState.cacheability`), so this string addresses 「nothing was resolved
 * here」 rather than 「everyone's producer」. Its spelling is the binding module's own
 * `analyzerModelIdentity(null)` — pinned by an equality assertion in
 * `plugin/test/domain-history-execution-binding.test.mjs` so the two cannot drift.
 */
export const TASK_MODEL_IDENTITY_UNRESOLVED = "model:unresolved:binding-not-supplied";

// ── the analyzer ─────────────────────────────────────────────────────────────────────────

export function createTaskDomainAnalyzer(options: TaskDomainAnalyzerOptions): AnalyzerOk<AnalyzerAdapter> | AnalyzerRefusal {
  const snapshot = options?.snapshot;
  const verified = verifyDomainHistorySnapshot(snapshot);
  if (verified.state === "not-evaluated") {
    return refuseAnalyzer(
      "snapshot-not-evaluated",
      "task-domain-analyzer",
      "no authority-aware snapshot was supplied — the prompt material must come from the APPROVED artifact, ⛔ never from a hash of it or a re-read of the store",
    );
  }
  if (verified.state !== "ok") {
    return refuseAnalyzer(
      "snapshot-invalid",
      "task-domain-analyzer",
      `the supplied snapshot does not re-derive (${verified.issues.slice(0, 3).map((issue) => `${issue.code}@${issue.path || "<root>"}`).join(", ")}${verified.issues.length > 3 ? ", …" : ""}) — a tampered/relabelled artifact is not a corpus`,
    );
  }
  const approved = verified.snapshot as DomainHistorySnapshot;
  const observedAt: TemporalReading = approved.frozenAt && typeof approved.frozenAt === "string"
    ? { basis: "observed", precision: "second", at: approved.frozenAt, interval: null }
    : { basis: "observed", precision: "unknown", at: null, interval: null };
  const corpus = buildTaskCorpus(approved, observedAt);
  const responses = options?.responses ?? {};
  const batchSize = Number.isInteger(options?.batchSize) && (options?.batchSize as number) > 0 ? (options?.batchSize as number) : undefined;
  const units = planTaskUnits(corpus.tasks.map((task) => task.taskId), batchSize);
  const tasksById = new Map<string, DomainSnapshotTask>();
  for (const task of approved.tasks) tasksById.set(task.taskId, task);
  // ── WHICH TRANSPORT THIS ADAPTER IS ─────────────────────────────────────────────────────────
  // A supplied caller port makes this a MODEL-transport GENERATOR (the same awaited seam the runtime
  // uses for `ExecuteRunOptions.call`, so a production launcher and a fake/recorded caller are the
  // same seam). With no caller, the adapter is a REPLAY of recorded replies. ⛔ Neither is a default
  // for the other: a replay that silently became a model call (or vice versa) would make
  // `analysis.modelCalls` unreadable.
  const injectedCall: AnalyzerCall | null = typeof options?.call === "function" ? options.call : null;
  const transportMode: "replay" | "model" = options?.transport === "model" || options?.transport === "replay"
    ? options.transport
    : injectedCall !== null ? "model" : "replay";
  // ── THE MODEL/CONFIGURATION AXIS IS RESOLVED BY THE RUNTIME, ⛔ NEVER DEFAULTED HERE ────────
  // A factory-built generator carries no caller of its own, so the RUNTIME resolves the producer this
  // run will really use (the configured role's launcher argv → a digest) and hands it down
  // (`AnalyzerFactoryRunOptions.modelIdentity`, backed by `report/analyzer-execution-binding.ts`).
  // ⛔ The old fallback here was the literal `model:unstated`, which made EVERY configured producer
  // share one cache identity — a changed model/launcher then reused the previous producer's shards
  // (independently reproduced: 3 reused under `model:unstated` after changing only the profile model).
  // A model transport that reaches this constructor WITHOUT a resolved identity therefore says so by
  // NAME, and the runtime marks such a run non-cacheable (it may not read another producer's shards
  // and may not write into a slot every unresolved producer shares).
  const modelIdentity = transportMode === "model"
    ? (typeof options?.modelIdentity === "string" && options.modelIdentity.trim() !== "" ? options.modelIdentity : TASK_MODEL_IDENTITY_UNRESOLVED)
    : `replay:${TASK_DOMAIN_ANALYZER_REGISTRATION_ID}`;

  const unitOfShard = (shardId: string): TaskUnit | null => {
    const unitId = unitIdOfShard(shardId);
    if (unitId === null) return null;
    return units.find((unit) => unit.unitId === unitId) ?? null;
  };

  /** The reduce's OWN INPUT: every planned unit bound to the answer this execution has for it.
   *  `null` ⇔ not answered yet (a plan-time estimate) — ⛔ never 「an empty answer」. */
  const synthesisUnitsOf = (context?: AnalyzerShardContext): SynthesisUnitInput[] =>
    units.map((unit) => {
      const answered = context?.answers?.get(unit.shardId);
      return { unitId: unit.unitId, taskIds: [...unit.taskIds], answer: answered === undefined ? null : answered };
    });

  // ── WHICH ANSWER CONTRACT ────────────────────────────────────────────────────────────────
  // A DECLARED axis on the analyzer, not a per-reply guess (see `answerProtocol` above). It moves the
  // prompt bytes, the answer schema and the codec version TOGETHER, so the shard cache the runtime
  // keys on those axes can never hand a v4 reply to a v5 request.
  const answerProtocol: "legacy" | "compact" = options?.answerProtocol === "compact" ? "compact" : "legacy";

  /** The frozen reference catalog for ONE shard of THIS run. Memoized per (inputHash, shardId)
   *  because the prompt and the decoder must resolve the SAME table — deriving it twice would make
   *  「the token the prompt printed」 and 「the token the codec accepts」 two different catalogs.
   *
   *  ⚠️ The SYNTHESIS catalog's fact selection depends on the ANSWERED units (the family prefix ∪
   *  every fact a unit cited — task gap-domain-history-synthesis-catalog-must-cover-unit-citations),
   *  so its derivation must see the same `context` the prompt did, and it is NOT memoized on
   *  (inputHash, shardId): a catalog built from a prefix-only selection would carry a different
   *  `digest`, and the reply echoing the prompt's own `catalogDigest` would then be refused
   *  `answer-catalog-drift` — a refusal this runtime caused, not the model. */
  const catalogs = new Map<string, ReferenceCatalog>();
  const catalogForShard = (shardId: string, inputHash: string, context?: AnalyzerShardContext): ReferenceCatalog | null => {
    const unit = unitOfShard(shardId);
    if (unit === null) {
      return shardId === TASK_SYNTHESIS_SHARD_ID ? synthesisCatalogOf(corpus, inputHash, synthesisUnitsOf(context)) : null;
    }
    const key = `${inputHash}\u0000${shardId}`;
    const cached = catalogs.get(key);
    if (cached !== undefined) return cached;
    const built = unitCatalogOf(corpus, unit, inputHash);
    if (built !== null) catalogs.set(key, built);
    return built;
  };

  const promptForShard = (shardId: string, inputHash: string, context?: AnalyzerShardContext): string => {
    const unit = unitOfShard(shardId);
    if (unit !== null) {
      return answerProtocol === "compact"
        ? compactUnitPrompt({ unit, corpus, inputHash })
        : taskUnitPrompt({ unit, corpus, inputHash });
    }
    if (shardId === TASK_SYNTHESIS_SHARD_ID) {
      return answerProtocol === "compact"
        ? compactSynthesisPrompt({ corpus, inputHash, units: synthesisUnitsOf(context) })
        : taskSynthesisPrompt({ corpus, inputHash, units: synthesisUnitsOf(context) });
    }
    // ⛔ An unknown shard gets a prompt that can only be refused by the codec (wrong-shard): it never
    // produces an answer that could be read as a reading.
    return `${JSON.stringify({ schema: "quay-domain-history-task-prompt/v1", unknownShard: shardId, inputHash }, null, 2)}\n`;
  };

  const plannedShards = (inputHash: string, budget: AnalyzerPlannerBudget): AnalyzerShard[] => {
    const ids = units.map((unit) => unit.shardId);
    const shardIds = [...ids, TASK_SYNTHESIS_SHARD_ID];
    return shardIds.map((shardId, index) => {
      const prompt = promptForShard(shardId, inputHash);
      const isUnit = index < ids.length;
      const estimatedInputTokens = estimatePromptTokens(prompt);
      return {
        shardId,
        kind: isUnit ? "map" : "reduce",
        level: isUnit ? 0 : 1,
        inputHash,
        promptHash: sha256Hex(prompt),
        estimatedInputTokens,
        estimatedOutputTokens: taskShardOutputReservation(budget.outputReserveTokens, estimatedInputTokens, budget.contextTokens),
      };
    });
  };

  // ── THE ONE BOUNDED CORRECTIVE RETRY (task gap-domain-history-corrective-retry-on-refusal) ────
  // The reuse the repair buys is only available to the contract that PRINTS A CATALOG: a compact
  // shard's reply selects tokens, so 「your last reply named a token this prompt never printed」 is a
  // defect the model can correct by re-reading the SAME material. Under the legacy v4 contract no
  // token was ever printed, so there is nothing bounded to say — the method is therefore ABSENT
  // there, and the runtime falls back to today's behaviour byte for byte.
  const repairOf = (request: AnalyzerShardRepairInput): AnalyzerOk<AnalyzerShardRepair> | AnalyzerRefusal => {
    const catalog = catalogForShard(request.shard.shardId, request.input.inputHash, request.context);
    if (catalog === null) {
      return refuseAnalyzer(
        "repair-lineage-unrebuildable",
        request.shard.shardId,
        "this shard's prompt printed no reference catalog, so a bounded repair note has no token ranges to name — the reply cannot be helped by re-reading the material it was given",
      );
    }
    const built = repairLineageOf({
      basePrompt: request.request.prompt,
      refusal: request.refusal,
      catalog,
      refusedAttempt: request.refusedAttempt,
    });
    if (built.lineage.promptHash === built.lineage.basePromptHash) {
      // A repair whose prompt is the refused prompt is the blind re-ask this task exists to replace:
      // the second attempt could not differ, so it is refused by NAME instead of spent.
      return refuseAnalyzer(
        "repair-lineage-unrebuildable",
        request.shard.shardId,
        `the built repair prompt is byte-identical to the refused one (${built.lineage.promptHash.slice(0, 12)}…) — a second attempt with the same bytes could not differ`,
      );
    }
    return {
      ok: true,
      value: {
        // ⛔ The material is unchanged: only `prompt` moves (the note is appended behind a rule).
        request: { ...request.request, prompt: built.prompt },
        lineage: built.lineage,
      },
    };
  };

  const adapter: AnalyzerAdapter = {
    kind: TASK_DOMAIN_ANALYZER_KIND,
    registrationId: TASK_DOMAIN_ANALYZER_REGISTRATION_ID,
    schema: DOMAIN_HISTORY_SCHEMA,
    producerVersion: DOMAIN_HISTORY_PRODUCER_VERSION,
    ...(answerProtocol === "compact" ? { repairRequest: repairOf } : {}),
    codecVersion: answerProtocol === "compact" ? TASK_DOMAIN_CODEC_VERSION_COMPACT : TASK_DOMAIN_CODEC_VERSION,
    promptVersion: answerProtocol === "compact" ? TASK_DOMAIN_PROMPT_VERSION_COMPACT : TASK_DOMAIN_PROMPT_VERSION,
    // THE DECLARED AXIS, on the adapter object itself: consumers read WHICH contract this generator
    // speaks instead of comparing `promptVersion` against a constant (which made a lower layer import
    // the task-layer compact module and broke the domain layering, and which would silently read
    // 「v4」 for any future contract that shares a prompt version).
    answerProtocol: answerProtocol === "compact" ? "compact" : "v4",
    implementation: transportMode,
    transport: transportMode === "model"
      ? {
          mode: "model",
          reason: `the shards go through the shared async caller port (${modelIdentity}); a caller that injects its own port makes zero live calls, and the production launcher is the configured role's model host`,
        }
      : {
          mode: "replay",
          reason: `the shards are answered from recorded replies (${options?.recordedAt ?? "recording instant not stated"}); zero model calls were made — a replay is NOT a model invocation`,
        },
    modelIdentity: () => modelIdentity,
    buildFrozenInput: (source: AnalyzerFrozenSource) => {
      const snapshotId = source && typeof source.snapshotId === "string" ? source.snapshotId : null;
      const manifestHash = source && typeof source.manifestHash === "string" ? source.manifestHash : null;
      if (snapshotId !== approved.snapshotId || manifestHash !== approved.manifestHash) {
        return refuseAnalyzer(
          "accepted-source-drift",
          "task-domain-analyzer",
          `the handed-over source is snapshot ${JSON.stringify(snapshotId)} / manifest ${JSON.stringify(manifestHash)}; this analyzer was constructed from ${JSON.stringify(approved.snapshotId)} / ${JSON.stringify(approved.manifestHash)} — the prompt material must be the APPROVED artifact, ⛔ never a projection of it`,
        );
      }
      // The frozen FACT families travel as input rows, so a family removed from the model-input
      // path changes the accepted plan's address (AC-1105's negative control).
      const factRows = (approved.facts?.families ?? []).map((family) => ({
        source: family.source,
        state: family.state,
        hash: family.familyDigest,
        records: family.recordCount,
      }));
      return buildDomainFrozenInput({ ...source, factRows });
    },
    plan: (input: AnalyzerFrozenInput, budgetOverride?: Partial<AnalyzerPlannerBudget>) => {
      const budget: AnalyzerPlannerBudget = { ...DOMAIN_PLANNER_BUDGET, ...(budgetOverride ?? {}) };
      const budgetProblem = validatePlannerBudget(budget);
      if (budgetProblem !== null) return budgetProblem;
      const shards = plannedShards(input.inputHash, budget);
      const capacity = plannerCapacityTokens(budget);
      const tooBig = shards.filter((shard) => shard.estimatedInputTokens + shard.estimatedOutputTokens > capacity);
      if (tooBig.length > 0) {
        return refuseAnalyzer(
          "plan-unbuildable",
          tooBig[0].shardId,
          `the shard needs ${tooBig[0].estimatedInputTokens + tooBig[0].estimatedOutputTokens} token(s) but the budget allows ${capacity} — a plan that does not fit is refused by name, ⛔ never truncated`,
        );
      }
      const estimatedTokens = shards.reduce((sum, shard) => sum + shard.estimatedInputTokens + shard.estimatedOutputTokens, 0);
      return { ok: true, value: { fingerprint: fingerprintPlan(input.inputHash, budget, shards), budget, estimatedTokens, shards } };
    },
    promptFor: (shard: AnalyzerShard, input: AnalyzerFrozenInput, context?: AnalyzerShardContext) => promptForShard(shard.shardId, input.inputHash, context),
    requestFor: (shard: AnalyzerShard, input: AnalyzerFrozenInput, context?: AnalyzerShardContext): AnalyzerShardRequest => ({
      kind: "analyzer-shard",
      // The HOST's own kind vocabulary (map ⇔ a unit pass, reduce ⇔ the global synthesis) — see
      // `AnalyzerShardRequest.shardKind`: the analyzer's kind token is not the host's.
      shardKind: shard.kind,
      shardLevel: shard.level,
      id: taskDomainReplayKey(input.inputHash, shard.shardId),
      shardId: shard.shardId,
      inputHash: input.inputHash,
      prompt: promptForShard(shard.shardId, input.inputHash, context),
      // ⛔ The ACCEPTED plan's own reservation, never this module's default.
      maxOutputTokens: Math.max(TASK_SHARD_OUTPUT_FLOOR, Math.trunc(shard.estimatedOutputTokens) || 0),
    }),
    // ⛔ A REPLAY's caller answers with the RECORDED bytes (`invocations: 0`). A MODEL adapter with NO
    // caller of its own answers `null` here: the runtime then supplies the production caller built
    // from the configured role, or the run refuses `caller-absent` by name — ⛔ never a shard that
    // 「answers itself」.
    call: transportMode === "model"
      ? injectedCall
      : async (request: AnalyzerShardRequest): Promise<AnalyzerShardAnswer> => {
          const recorded = Object.prototype.hasOwnProperty.call(responses, request.id) ? responses[request.id] : null;
          if (recorded === null || recorded === undefined) {
            return { text: null, attempts: 1, invocations: 0, reused: false, servedModel: null, terminal: "ok" };
          }
          // A recorded STRING is the raw reply verbatim (byte-exact replay); an object is re-serialized
          // deterministically so a parsed recording still decodes to the same payload.
          const text = typeof recorded === "string" ? recorded : JSON.stringify(recorded);
          return { text, attempts: 1, invocations: 0, reused: false, servedModel: null, terminal: "ok" };
        },
    decode: (shard: AnalyzerShard, input: AnalyzerFrozenInput, text: string | null | undefined, context?: AnalyzerShardContext) => {
      const key = taskDomainReplayKey(input.inputHash, shard.shardId);
      if (typeof text !== "string" || text === "") {
        return refuseAnalyzer(
          "answer-absent",
          key,
          `no recorded reply exists for frozen input ${input.inputHash.slice(0, 12)}… shard ${JSON.stringify(shard.shardId)} — a run without an answer is refused by name (⛔ never an empty successful report)`,
        );
      }
      const unit = unitOfShard(shard.shardId);
      if (unit !== null) {
        const decoded = answerProtocol === "compact"
          ? decodeCompactUnitAnswer({ shardId: shard.shardId, unit, corpus, catalog: catalogForShard(shard.shardId, input.inputHash), text })
          : decodeUnitAnswer({ shardId: shard.shardId, unit, corpus, text });
        if (isAnalyzerRefusal(decoded)) return decoded;
        return { ok: true, value: { payload: decoded.value, digest: payloadDigest(decoded.value) } };
      }
      if (shard.shardId === TASK_SYNTHESIS_SHARD_ID) {
        // The reduce's cross-unit checks (omitted relations) need the OTHER shards' answers. The
        // runtime hands them through the shard context, so the digest the reply echoes is re-derived
        // over the SAME unit material the prompt printed; `assemble` re-judges the payload against
        // the answers it actually received.
        const decoded = answerProtocol === "compact"
          ? decodeCompactSynthesisAnswer({
              shardId: shard.shardId,
              corpus,
              catalog: catalogForShard(shard.shardId, input.inputHash, context),
              units: synthesisUnitsOf(context),
              text,
            })
          : decodeSynthesisAnswer({ shardId: shard.shardId, corpus, units: synthesisUnitsOf(context), text });
        if (isAnalyzerRefusal(decoded)) return decoded;
        return { ok: true, value: { payload: decoded.value, digest: payloadDigest(decoded.value) } };
      }
      return refuseAnalyzer("answer-wrong-shard", key, `shard ${JSON.stringify(shard.shardId)} is not part of this analyzer's plan`);
    },
    assemble: (input: AnalyzerFrozenInput, plan: AnalyzerPlan, answers: ReadonlyMap<string, unknown>) => {
      const unitAnswers: DecodedUnitAnswer[] = [];
      const byUnitId = new Map<string, DecodedUnitAnswer>();
      for (const shard of plan.shards) {
        const payload = answers.get(shard.shardId);
        if (payload === undefined) {
          return refuseAnalyzer("answer-absent", shard.shardId, `the reduce has no answer for planned shard ${JSON.stringify(shard.shardId)} — a deterministic reduce over a partial plan would publish a partial document`);
        }
        if (!isPlainRecord(payload)) return refuseAnalyzer("answer-shape-invalid", shard.shardId, "a shard payload must be an object");
        const unit = unitOfShard(shard.shardId);
        if (unit !== null) {
          const decoded = payload as unknown as DecodedUnitAnswer;
          if (decoded.unitId !== unit.unitId || !Array.isArray(decoded.tasks)) {
            return refuseAnalyzer("answer-wrong-shard", shard.shardId, `the stored payload is not unit ${JSON.stringify(unit.unitId)}'s answer`);
          }
          unitAnswers.push(decoded);
          byUnitId.set(decoded.unitId, decoded);
          continue;
        }
        if (shard.shardId === TASK_SYNTHESIS_SHARD_ID) continue;
        return refuseAnalyzer("unit-not-planned", shard.shardId, "the plan carries a shard this analyzer cannot place");
      }
      const rawSynthesis = answers.get(TASK_SYNTHESIS_SHARD_ID);
      if (rawSynthesis === undefined) {
        return refuseAnalyzer("answer-absent", TASK_SYNTHESIS_SHARD_ID, "the global synthesis shard was planned but not answered");
      }
      if (!isPlainRecord(rawSynthesis)) return refuseAnalyzer("answer-shape-invalid", TASK_SYNTHESIS_SHARD_ID, "the synthesis payload must be an object");
      // THE REDUCE'S OWN VERDICT: re-judge the global payload against the units that were actually
      // answered, so a dropped unit relation is `answer-omitted-relation` (⛔ never a lossy report).
      const synthesis = rawSynthesis as unknown as DecodedSynthesisAnswer;
      const reduceProblem = checkSynthesisReduce(synthesis, {
        shardId: TASK_SYNTHESIS_SHARD_ID,
        corpus,
        units: unitAnswers.map((unit) => {
          const planned = units.find((entry) => entry.unitId === unit.unitId);
          return { unitId: unit.unitId, taskIds: planned ? planned.taskIds : unit.tasks.map((entry) => entry.taskId), answer: unit };
        }),
      });
      if (reduceProblem !== null) return reduceProblem;

      // ── taskSemantics: the frozen rows, projected by the snapshot's OWN projection ─────────
      const semanticsItems = corpus.tasks
        .slice()
        .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))
        .map((task) => {
          const frozen = tasksById.get(task.taskId);
          if (frozen === undefined) return null;
          return snapshotTaskSemantics(frozen, { workspaceScope: corpus.scope, observedAt });
        })
        .filter((item): item is NonNullable<typeof item> => item !== null);

      // ── per-task readings from the unit answers ───────────────────────────────────────────
      const taskAnswerById = new Map<string, DecodedUnitAnswer["tasks"][number]>();
      for (const unit of unitAnswers) for (const task of unit.tasks) taskAnswerById.set(task.taskId, task);

      const themes: DomainTheme[] = synthesis.themes
        .slice()
        .sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
        .map((theme) => taskThemeOf(theme, corpus));

      const relations: DomainRelation[] = synthesis.relations
        .slice()
        .sort((a, b) => relationSortKey(a).localeCompare(relationSortKey(b)))
        .map((relation, index) => taskRelationOf(relation, index, synthesis.themes, corpus));

      const developments: DomainDevelopment[] = [];
      for (const task of semanticsItems) {
        const answer = taskAnswerById.get(task.taskId);
        if (!answer || answer.development === null) continue;
        developments.push({
          developmentId: `dev:${task.taskId}:expectation`,
          subject: taskSubject(task.taskId),
          field: "expectation",
          from: null,
          to: answer.development.expectation,
          change: "added",
          explanation: `${answer.development.interpretation} Boundary: ${answer.development.currentBoundary}`,
          at: observedAt,
          evidenceType: "proposed",
          provenance: proposedProvenance(),
          evidence: answer.development.evidence,
        });
      }

      const openItems: DomainOpenItem[] = [];
      // MECHANICAL open items: a task that is not done is open, whatever a synthesis says.
      for (const task of semanticsItems) {
        const status = task.status.value;
        if (status === null || status === "done") continue;
        openItems.push({
          openItemId: `open:mechanical:${task.taskId}`,
          subject: taskSubject(task.taskId),
          kind: "unfinished-task",
          question: `Task ${task.taskId} reads ${JSON.stringify(status)}, not done; this report must not present it as completed.`,
          reason: status,
          category: "mechanical",
          status: "open",
          openedAt: { basis: "event", precision: "unknown", at: null, interval: null },
          closedAt: null,
          observedThrough: String(corpus.observedThrough ?? approved.frozenAt),
          evidenceType: "mechanical",
          provenance: { evidenceType: "mechanical", producerId: null, sourceKind: "task", rawReplyHash: null },
          evidence: [],
        });
      }
      // PROPOSED open items: what the reply raises, with the sections it cites.
      for (const task of semanticsItems) {
        const answer = taskAnswerById.get(task.taskId);
        if (!answer) continue;
        for (const [index, item] of answer.openItems.entries()) {
          openItems.push({
            openItemId: `open:proposed:${task.taskId}#${index}`,
            subject: taskSubject(task.taskId),
            kind: item.kind,
            question: item.question,
            reason: item.reason,
            category: item.category,
            status: item.status,
            openedAt: { basis: "event", precision: "unknown", at: null, interval: null },
            closedAt: null,
            observedThrough: String(corpus.observedThrough ?? approved.frozenAt),
            evidenceType: "proposed",
            provenance: proposedProvenance(),
            evidence: item.evidence,
          });
        }
      }

      const comparison = buildMechanicalComparison(semanticsItems, taskAnswerById, corpus);

      // ── THE FROZEN FACTS AS FIRST-CLASS ITEMS (AC-1105) ────────────────────────────────────
      // A fact enters the report where a reader can CITE it, not only into the manifest: every
      // relation/open item below carries an evidence reference whose locator names the fact's own
      // id and whose span re-derives the fact's raw bytes. ⛔ These are MECHANICAL items — a commit
      // is not an acceptance, an attempt's exit is not a task's done, and a goal's own status is
      // not the task's status; each is stated with its OWN source family.
      const factItems = factMechanicalItems(approved.facts ?? null, corpus.scope, corpus.observedAt);
      for (const relation of factItems.relations) relations.push(relation);
      for (const item of factItems.openItems) openItems.push(item);

      // ── WHAT THIS REPORT COUNTED, RENDERED FROM THE STRUCTURED CLAIMS ONLY (task
      //    gap-domain-history-structured-quantitative-claims, Plan 3) ────────────────────────────
      // ⛔ `renderQuantitativeClaims` reads `counts`/`scope` and nothing else, so a number or a
      // membership the reply wrote into a sentence NEVER reaches this field: that is the whole point
      // of moving the assertion into a field (the published report's 「五个文件」-then-six,
      // 「两次 attempt」-for-one and 「两个任务在本 unit 之外」-for-zero were all prose). Union of the
      // map passes and the reduce, deduplicated because the same claim seen twice is one claim, and
      // OMITTED entirely when empty — a report that stated no count is not a report that counted 0.
      const quantitativeClaims = [...new Set([
        ...unitAnswers.flatMap((answer) => renderQuantitativeClaims(answer)),
        ...renderQuantitativeClaims(synthesis),
      ])].sort();

      const body: Record<string, unknown> = {
        schema: DOMAIN_HISTORY_SCHEMA,
        contractVersion: DOMAIN_HISTORY_CONTRACT_VERSION,
        producerVersion: DOMAIN_HISTORY_PRODUCER_VERSION,
        selection: approved.manifest.selection,
        coverage: taskOnlyCoverage(approved.manifest.sources, corpus),
        taskSemantics: collectionOf(semanticsItems),
        themes: collectionOf(themes),
        relations: collectionOfCapped(relations, factItems.relationTotal, factItems.relations.length),
        developments: collectionOf(developments),
        openItems: collectionOfCapped(openItems, factItems.openItemTotal, factItems.openItems.length),
        ...(quantitativeClaims.length > 0 ? { quantitativeClaims } : {}),
        comparison,
      };
      return { ok: true, value: body };
    },
    stamp: (body: unknown, identity: AnalyzerStampedIdentity) => {
      if (!isPlainRecord(body)) return refuseAnalyzer("answer-invalid", "report-body", "the assembled body must be an object");
      if (typeof identity.workspaceScope !== "string" || identity.workspaceScope === "") {
        return refuseAnalyzer("input-unreadable", "identity", "the report identity carries no workspace scope");
      }
      const modelCalls = Number.isInteger(identity.modelCalls) && (identity.modelCalls as number) > 0 ? (identity.modelCalls as number) : 0;
      const document: Record<string, unknown> = JSON.parse(JSON.stringify({
        ...body,
        identity: {
          workspaceScope: identity.workspaceScope,
          analysisId: identity.analysisId,
          runId: identity.runId,
          reportId: "",
          sourceHash: identity.sourceHash,
          reportHash: "",
          observedThrough: identity.observedThrough,
          clocks: {
            event: { basis: "event", precision: "unknown", at: null, interval: null },
            observed: identity.observedThrough === null
              ? { basis: "observed", precision: "unknown", at: null, interval: null }
              : { basis: "observed", precision: "second", at: identity.observedThrough, interval: null },
            generated: { basis: "generated", precision: "second", at: identity.generatedAt, interval: null },
          },
        },
        analysis: { kind: TASK_DOMAIN_ANALYZER_KIND, synthesis: modelCalls > 0 ? "model" : "none", modelCalls },
      }));
      const reportHash = computeReportHash(document as never);
      const identityBlock = document.identity as Record<string, unknown>;
      identityBlock.reportHash = reportHash;
      identityBlock.reportId = domainReportIdFor(reportHash);
      return { ok: true, value: { report: document, reportId: domainReportIdFor(reportHash), reportHash } };
    },
    validate: (report: unknown) => {
      const result = validateDomainReport(report);
      if (result.ok) return { ok: true };
      return { ok: false, code: result.issues[0]?.code ?? "domain-report-invalid", issues: result.issues };
    },
  };
  return { ok: true, value: adapter };
}

/** The adapter's default planner budget is the SHARED seam budget (⛔ a second declaration would let
 *  the two drift); kept as a named re-export so a caller can read what the plan used. */
export const TASK_DOMAIN_PLANNER_BUDGET: AnalyzerPlannerBudget = DOMAIN_PLANNER_BUDGET;

// ── assembly helpers ────────────────────────────────────────────────────────────────────

function proposedProvenance() {
  return { evidenceType: "proposed" as const, producerId: TASK_DOMAIN_PRODUCER_ID, sourceKind: "task" as SourceKind, rawReplyHash: null };
}

function collectionOf<T>(items: T[]): DomainCollection<T> {
  return { state: items.length === 0 ? "evaluated-zero" : "evaluated-nonzero", reason: null, items, omitted: null };
}

/** The fact-derived items are CAPPED, and the cap is STATED: a collection that had to drop items
 *  reads `truncated` with `omitted > 0` (the contract's own partial state), ⛔ never an
 *  `evaluated-nonzero` whose item list quietly became the whole reading.
 *
 *  ⛔ `omitted` IS `available − publishedFactDerived`, ⛔ NEVER `available − items.length`
 *  (task gap-domain-history-counts-drop-refs, found by the independent review of
 *  `rep-20270101T160821Z-640c67`). The published list also carries items that are NOT fact-derived
 *  (a `depends_on` edge read from the corpus, a status-derived development, a proposed open item),
 *  so subtracting the whole merged list understates the loss by exactly those items: the review
 *  measured a report claiming 「20 omitted」 where 30 fact-derived rows had been dropped, and
 *  「33 omitted」 where 49 had. The declaration `truncated` stayed honest in both cases — the NUMBER
 *  beside it was the lie, and a number rendered from a structure is what this contract exists for. */
export function collectionOfCapped<T>(items: T[], available: number, publishedFactDerived: number): DomainCollection<T> {
  if (available <= publishedFactDerived) return collectionOf(items);
  const omitted = available - publishedFactDerived;
  return {
    state: "truncated",
    reason: `${omitted} fact-derived item(s) beyond the cap of ${MECHANICAL_FACT_CAP} are counted as omitted (${publishedFactDerived} of ${available} kept) — a capped list is not a complete reading; the list also carries item(s) that are NOT fact-derived and are not part of this count`,
    items,
    omitted,
  };
}

// ── the frozen facts → mechanical report items ───────────────────────────────────────────

/** How many fact-derived items ONE collection may carry. A REAL bound with a stated consequence:
 *  the excess is `omitted` on the collection (see `collectionOfCapped`). */
export const MECHANICAL_FACT_CAP = 60;

/** ONE frozen fact as an evidence reference. The locator names the fact's own SAFE id and the span
 *  is the fact's frozen `raw` bytes, so `rawHash` re-derives from the excerpt and a reader can check
 *  the citation without trusting this module. ⛔ The BUILDER lives in `fact-evidence.ts` because a
 *  MODEL reply can now select the same fact (`f…` token): one fact must produce ONE citation, or the
 *  mechanical projection and the answer codec would publish two addresses for one object. */
function factEvidence(fact: DomainFact, scope: string, observedAt: TemporalReading): EvidenceRef {
  return evidenceRefOfFact(fact, { scope, observedAt });
}

function factSubject(fact: DomainFact): SubjectRef {
  return { localId: `${fact.source}:${fact.factId}`, state: "resolved", subjectId: `${fact.source}:${fact.factId}`, label: factSummaryOf(fact) };
}

function mechanicalProvenance(source: SourceKind) {
  return { evidenceType: "mechanical" as const, producerId: null, sourceKind: source, rawReplyHash: null };
}

/** Project the frozen facts into the report's mechanical items. Deterministic (id-ordered) and
 *  driven ONLY by the frozen bundle, so a run's fact items never depend on a reply. Each item names
 *  its OWN source family and states, in its own words, that the fact is not an acceptance. */
function factMechanicalItems(facts: DomainFactsBundle | null, scope: string, observedAt: TemporalReading): {
  relations: DomainRelation[];
  openItems: DomainOpenItem[];
  relationTotal: number;
  openItemTotal: number;
} {
  const relationsAll: DomainRelation[] = [];
  const openAll: DomainOpenItem[] = [];
  if (facts === null) return { relations: [], openItems: [], relationTotal: 0, openItemTotal: 0 };
  const factsById = new Map<string, DomainFact>();
  for (const family of facts.families) for (const item of family.items) factsById.set(`${family.source}:${item.factId}`, item);

  for (const family of facts.families) {
    if (family.state !== "evaluated-zero" && family.state !== "evaluated-nonzero" && family.state !== "truncated") continue;
    for (const item of family.items) {
      if (item.source === "goal") {
        const goal = item as GoalFact;
        for (const link of goal.taskLinks) {
          relationsAll.push({
            relationId: `rel:fact:goal:${goal.factId}:${link.taskId}`,
            kind: "goal-ac-link",
            direction: "forward",
            from: factSubject(goal),
            to: taskSubject(link.taskId),
            labels: [],
            note: `the task row's own goal_ac field names ${goal.factId} (basis ${link.basis}); a RECORDED LINK, ⛔ not evidence that the criterion passed`,
            evidenceType: "mechanical",
            provenance: mechanicalProvenance("goal"),
            evidence: [factEvidence(goal, scope, observedAt)],
          });
        }
        if ((goal.status ?? "").toLowerCase() !== "achieved") {
          openAll.push({
            openItemId: `open:fact:goal:${goal.factId}`,
            subject: factSubject(goal),
            kind: goal.recordKind === "criterion" ? "unachieved-criterion" : "unachieved-goal",
            question: `${goal.factId} reads status=${JSON.stringify(goal.status)}; its OWN state is not achieved, whatever its tasks read.`,
            reason: goal.status,
            category: "mechanical",
            status: "open",
            openedAt: observedAt,
            closedAt: null,
            observedThrough: facts.observedThrough,
            evidenceType: "mechanical",
            provenance: mechanicalProvenance("goal"),
            evidence: [factEvidence(goal, scope, observedAt)],
          });
        }
      } else if (item.source === "commit") {
        const commit = item as CommitFact;
        for (const link of commit.links) {
          if (link.targetKind !== "task") continue;
          relationsAll.push({
            relationId: `rel:fact:commit:${commit.sha}:${link.targetId}`,
            kind: "commit-references-task",
            direction: "forward",
            from: factSubject(commit),
            to: taskSubject(link.targetId),
            labels: [],
            note: `the commit message matches ${link.targetId} by ${link.basis} (${JSON.stringify(link.matchedText)}); a message mention is ⛔ NOT a verified implementation commit`,
            evidenceType: "mechanical",
            provenance: mechanicalProvenance("commit"),
            evidence: [factEvidence(commit, scope, observedAt)],
          });
        }
      } else if (item.source === "event") {
        const event = item as EventFact;
        if (event.carrier === "task-status-events") {
          // A LIFECYCLE TRANSITION is a recorded fact about a status write — ⛔ not an open problem
          // (a task that moved todo→ready is not 「something went wrong」) and ⛔ not an acceptance.
          // It is reported as the relation it is: this event's own bytes are the evidence.
          for (const taskId of event.association.taskIds) {
            relationsAll.push({
              relationId: `rel:fact:event:${event.eventId}:${taskId}`,
              kind: "task-lifecycle-transition",
              direction: "forward",
              from: factSubject(event),
              to: taskSubject(taskId),
              labels: [],
              note: `the lifecycle carrier records ${event.from ?? "unknown"}→${event.to ?? "unknown"} (kind ${event.kind ?? "unknown"}) at ${event.at ?? "an unstated instant"} source=${event.recordSource}${event.inferred ? " (INFERRED from the status line a commit carries)" : ""}; ⛔ a recorded transition is NOT an acceptance and does not make the task done`,
              evidenceType: "mechanical",
              provenance: mechanicalProvenance("event"),
              evidence: [factEvidence(event, scope, observedAt)],
            });
          }
          continue;
        }
        if ((event.verdict ?? "").toLowerCase() !== "pass") {
          openAll.push({
            openItemId: `open:fact:event:${event.eventId}`,
            subject: factSubject(event),
            kind: "gate-event-not-pass",
            question: `gate ${event.gate} on ${event.association.targetId} (association ${event.association.basis}) recorded verdict=${JSON.stringify(event.verdict)} at ${event.at ?? "an unstated instant"}.`,
            reason: event.reason,
            category: "mechanical",
            status: "open",
            openedAt: event.at === null ? observedAt : { basis: "event", precision: "second", at: event.at, interval: null },
            closedAt: null,
            observedThrough: facts.observedThrough,
            evidenceType: "mechanical",
            provenance: mechanicalProvenance("event"),
            evidence: [factEvidence(event, scope, observedAt)],
          });
        }
      } else if (item.source === "attempt") {
        const attempt = item as AttemptFact;
        const processOk = (attempt.process.finalState ?? "") === "completed";
        const fanInOk = (attempt.fanIn.outcome ?? "") === "landed";
        if (!processOk || !fanInOk) {
          const sessionRef = attempt.sessionRefId === null ? null : factsById.get(`session-ref:${attempt.sessionRefId}`) ?? null;
          openAll.push({
            openItemId: `open:fact:attempt:${attempt.attemptId}`,
            subject: factSubject(attempt),
            kind: "worker-attempt-not-landed",
            question: `attempt ${attempt.attemptId} on ${attempt.taskId ?? "an unnamed task"} reads process=${JSON.stringify(attempt.process.finalState)} and fanIn=${JSON.stringify(attempt.fanIn.outcome)} — a PROCESS reading, ⛔ not a task status and not an acceptance.`,
            reason: attempt.process.failureReason ?? attempt.fanIn.reason,
            category: "mechanical",
            status: "open",
            openedAt: attempt.observedAt,
            closedAt: null,
            observedThrough: attempt.observedThrough ?? facts.observedThrough,
            evidenceType: "mechanical",
            provenance: mechanicalProvenance("attempt"),
            evidence: [factEvidence(attempt, scope, observedAt), ...(sessionRef ? [factEvidence(sessionRef, scope, observedAt)] : [])],
          });
        }
      }
      // A `session-ref` item is cited WHERE IT BELONGS (attached to its attempt above) and never
      // becomes an item of its own: it carries no content to report.
    }
  }
  relationsAll.sort((a, b) => a.relationId.localeCompare(b.relationId));
  openAll.sort((a, b) => a.openItemId.localeCompare(b.openItemId));
  return {
    relations: relationsAll.slice(0, MECHANICAL_FACT_CAP),
    openItems: openAll.slice(0, MECHANICAL_FACT_CAP),
    relationTotal: relationsAll.length,
    openItemTotal: openAll.length,
  };
}
function relationSortKey(relation: RawRelation): string {
  return [relation.kind, relation.fromRef, relation.toRef, relation.direction].join("\u0000");
}

/** The report-local id of a theme key. ONE derivation (the codec's `themeIdOf`), used by BOTH the
 *  theme record and every relation endpoint, so a relation can always JOIN the theme it names (S6:
 *  naming an endpoint by its reply-local KEY while the theme published a hashed id left
 *  `theme:<key>` pointing at nothing). Re-exported here because this module is where the theme
 *  records are built. */
export const themeIdOf = themeIdOfFromCodec;

function taskThemeOf(theme: RawTheme, corpus: TaskCorpus): DomainTheme {
  return {
    themeId: themeIdOf(theme.key),
    title: theme.title,
    summary: theme.summary,
    labels: [...theme.labels],
    // ── A MEMBER'S LABELS ARE THE FROZEN ROW'S, IN THE FROZEN ROW'S ORDER ─────────────────────
    // (task gap-domain-history-counts-drop-refs, found by the independent review of
    // `rep-20270101T172736Z-ba80bd`.) The contract promises 「source order, duplicates preserved」
    // for a member's label set, and the reply only SELECTS a subset — it does not own the order. The
    // projection used to publish the reply's order, so a theme member read
    // `["gap","domain-history","defect"]` while the SAME task's own row in the SAME report read
    // `["gap","defect","domain-history"]`: one document, two orders for one frozen array. The subset
    // is still the reply's (the judge checked every label against the row); the ORDER is the source's.
    members: theme.members.map((member) => ({
      subject: taskSubject(member.taskId),
      labels: (corpus.byId.get(member.taskId)?.labels ?? member.labels).filter((label) => member.labels.includes(label)),
    })),
    evidenceType: "proposed",
    provenance: proposedProvenance(),
    evidence: theme.evidence,
  };
}

function endpointSubject(ref: string, themes: readonly RawTheme[], corpus: TaskCorpus): SubjectRef {
  const theme = themes.find((candidate) => candidate.key === ref);
  // A theme endpoint resolves to the THEME'S OWN report-local id (`themeIdOf`), ⛔ never to
  // `theme:<reply key>` — the reply's key is not an id any theme record carries.
  if (theme) return themeSubject(theme.key, theme.title);
  const task = corpus.byId.get(ref);
  if (task) return taskSubject(task.taskId);
  // Unreachable: the codec resolved every endpoint before assembly. Kept as a total function.
  return { localId: ref, state: "unresolved", subjectId: null, label: null };
}

function taskRelationOf(relation: RawRelation, index: number, themes: readonly RawTheme[], corpus: TaskCorpus): DomainRelation {
  return {
    relationId: `rel:${sha256Hex([relation.kind, relation.fromRef, relation.toRef, String(index)].join("|")).slice(0, 16)}`,
    kind: relation.kind,
    direction: relation.direction,
    from: endpointSubject(relation.fromRef, themes, corpus),
    to: endpointSubject(relation.toRef, themes, corpus),
    labels: [...relation.labels],
    note: relation.note,
    evidenceType: "proposed",
    provenance: proposedProvenance(),
    evidence: relation.evidence,
  };
}

/** The mechanical comparison this slice CAN make: each task's frozen status vs the status the reply
 *  claims to have read. Two sides, three-valued (`agree`/`disagree`/`not-evaluated`) — a missing
 *  claim is NOT agreement (硬规则 6). */
function buildMechanicalComparison(
  semantics: ReadonlyArray<{ taskId: string; status: { value: string | null; authority: string } }>,
  answers: ReadonlyMap<string, DecodedUnitAnswer["tasks"][number]>,
  corpus: TaskCorpus,
): MechanicalComparison | null {
  if (semantics.length === 0) return null;
  const fields: ComparisonField[] = semantics.map((task) => {
    const claimed: string | null = answers.get(task.taskId)?.claimedStatus ?? null;
    const left: DomainField<unknown> = { value: task.status.value, authority: task.status.authority as FieldAuthority };
    const right: DomainField<unknown> = {
      value: claimed,
      authority: claimed === null ? "unknown" : "collector",
    };
    const derived: ComparisonState = left.value === null || right.value === null
      ? "not-evaluated"
      : canonicalJson(left.value) === canonicalJson(right.value) ? "agree" : "disagree";
    return { field: `status:${task.taskId}`, left, right, state: derived };
  });
  const overall = fields.some((entry) => entry.state === "disagree")
    ? "disagree"
    : fields.some((entry) => entry.state === "not-evaluated")
      ? "not-evaluated"
      : "agree";
  return {
    subject: { localId: "corpus", state: "resolved", subjectId: `corpus:${corpus.scope}`, label: null },
    basis: "the model pass's claimedStatus per task vs the frozen task row's status (the frozen row wins)",
    fields,
    state: overall,
  };
}

/** The report's coverage: the APPROVED artifact's own table, with the task-only boundary stated on
 *  every row. ⛔ The state is never rewritten here — a family the artifact read as `unimported` stays
 *  `unimported` (it may not be counted as evaluated-zero), and the task row keeps its own count. */
export function taskOnlyCoverage(sources: readonly SourceCoverage[], corpus: TaskCorpus): SourceCoverage[] {
  const rows = Array.isArray(sources) && sources.length > 0 ? sources : [];
  return rows.map((entry) => ({
    ...entry,
    authorityByField: Array.isArray(entry.authorityByField) ? entry.authorityByField.map((field) => ({ ...field })) : [],
    diagnostics: [
      ...(Array.isArray(entry.diagnostics) ? entry.diagnostics : []),
      entry.source === "task"
        ? `${corpus.facts ? "facts-interim" : TASK_ONLY_SCOPE.scope}: ${TASK_DOMAIN_PRODUCER_ID} read ${corpus.tasks.length} frozen task(s)${corpus.facts ? ` plus ${corpus.facts.families.length} collected fact family/families (${corpus.facts.families.map((family) => `${family.source}=${family.state}`).join(", ")})` : ""}; ⛔ this is a RECORD-based reading and not full-goal acceptance evidence`
        : `${corpus.facts?.families.some((family) => family.source === entry.source) ? "facts-interim" : TASK_ONLY_SCOPE.scope}: ${TASK_DOMAIN_PRODUCER_ID} ${corpus.facts?.families.some((family) => family.source === entry.source) ? "collected" : "does not collect"} ${entry.source} (state ${entry.state}${entry.recordCount === null ? ", no count" : `, ${entry.recordCount} record(s)`}); a fact family's reading is NEVER evidence that acceptance passed`,
    ],
  }));
}

/** Where the analyzer's own identity lives, so a caller can check the registration it expects. */
export const TASK_DOMAIN_ANALYZER = {
  kind: TASK_DOMAIN_ANALYZER_KIND,
  registrationId: TASK_DOMAIN_ANALYZER_REGISTRATION_ID,
  producerId: TASK_DOMAIN_PRODUCER_ID,
  codecVersion: TASK_DOMAIN_CODEC_VERSION,
  promptVersion: TASK_DOMAIN_PROMPT_VERSION,
  snapshotSchema: DOMAIN_HISTORY_SNAPSHOT_SCHEMA,
} as const;

// ── THE SHIPPING GENERATOR, BOUND PER RUN ─────────────────────────────────────────────────
//
// A domain analysis reads ONE approved authority-aware artifact. The artifact is not a module-global
// fact and ⛔ must never be re-read from the store behind the runtime's back, so the generator is
// REGISTERED AS A PER-RUN FACTORY: the runtime hands it the run's frozen source, and `create` returns
// the adapter bound to that source's `domainSnapshot`.
//
// ⛔ This is NOT 「a registration stub」: the adapter it returns is the same one the recorded replay
// uses — same plan, same prompts, same codec, same reduce — with a MODEL transport (the run supplies
// the caller: the configured role's launcher in production, a fake/recorded caller in a test, in
// which case zero model calls are made). ⛔ It is also not a capability claim about the WHOLE domain
// analysis: it reads the `task` family only, and the report says so (task-only interim).
export const TASK_DOMAIN_ANALYZER_FACTORY = {
  kind: TASK_DOMAIN_ANALYZER_KIND,
  registrationId: TASK_DOMAIN_ANALYZER_REGISTRATION_ID,
  create(source: AnalyzerFrozenSource, options?: AnalyzerFactoryRunOptions): AnalyzerOk<AnalyzerAdapter> | AnalyzerRefusal {
    const artifact = source && typeof source === "object" ? source.domainSnapshot : null;
    if (artifact === null || artifact === undefined || typeof artifact !== "object") {
      return refuseAnalyzer(
        "source-required",
        "task-domain-analyzer",
        "the frozen source carries no approved authority-aware artifact — this generator binds its corpus to that artifact, ⛔ never to a re-read of the moving store",
      );
    }
    // The producer binding the RUNTIME resolved for this run travels into the adapter here, so the
    // shard-cache model axis is the launcher/model this run will really use (⛔ never a shared
    // `model:unstated`). An omitted value leaves the adapter's own NAMED unresolved identity.
    const modelIdentity = typeof options?.modelIdentity === "string" && options.modelIdentity.trim() !== "" ? options.modelIdentity : null;
    // ── WHICH ANSWER CONTRACT (task gap-domain-history-compact-protocol-unreachable-on-run-path) ──
    // The runtime's protocol axis reaches the SHIPPING constructor here. ⛔ `"v4"`/absent is passed as
    // NOTHING (the constructor's own default), so the pre-change bytes, schemas and cache axes are
    // untouched; only an explicit `"compact"` moves the prompt, the codec and the two version axes
    // together. Without this line the compact protocol shipped but no run could ever reach it.
    const answerProtocol = options?.answerProtocol === "compact" ? "compact" : null;
    const built = createTaskDomainAnalyzer({
      snapshot: artifact as DomainHistorySnapshot,
      transport: "model",
      ...(answerProtocol === null ? {} : { answerProtocol }),
      ...(modelIdentity === null ? {} : { modelIdentity }),
    });
    if (isAnalyzerRefusal(built)) return built;
    return built;
  },
} as const;

export type { DomainHistoryReport, ValidationIssue, EvidenceRef, DecodedUnitAnswer };
