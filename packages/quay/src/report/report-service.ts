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
import { stableStringify, workspaceScopeFor, type TaskLike } from "../semantic/semantic-fingerprint.ts";
import fs from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import { freezeTaskReading, readFrozenSnapshot, sha256Hex, writeFrozenSnapshot, REPORT_LAYOUT, type FrozenSnapshot } from "./report-snapshot.ts";
import { planMapReduce, type MapReducePlan, type PlannerBudget } from "./report-planner.ts";
import { buildReportUnits, deterministicExecute, executeWithModel, REPORT_CANCELLED_MESSAGE, verifyClaims, type BuiltUnits, type CitationVerification, type ModelCall, type ReportCoverage, type ReportItem, type ReportTaskRow, type SectionItem } from "./report-map-reduce.ts";
import { assessLatestEligibility, computeReportId, readReport, writeAnalyzerArtifact, writeReport, type ReportDocument } from "./report-run-store.ts";
import { makeRunId, createRunManifest, readRun, reportRunProvenance, writeRun } from "./run-store/run-manifest.ts";
import { danglingStartedPhase, executorAlive, resumedFromPhaseOf } from "./run-store/run-recovery.ts";
import { isCancelRequested } from "./run-store/cancel-fact.ts";
import { writeAnalyzerLatest, writeLatest } from "./run-store/latest-pointer.ts";
import { analyzerShardCacheKey, readAnalyzerShard, writeAnalyzerShard, ANALYZER_SHARD_SCHEMA, type AnalyzerShardIdentity } from "./run-store/model-shards.ts";
import { ANALYZER_ATTEMPT_SCHEMA, writeAnalyzerAttempt, type AnalyzerAttemptRecord } from "./run-store/analyzer-attempts.ts";
import { analyzerReportFilePath, domainSnapshotFilePath } from "./run-store/layout.ts";
import {
  LEGACY_CLAIMS_KIND,
  registerAnalyzerAdapterFactory,
  resolveAnalyzerAdapter,
  isAnalyzerRefusal,
  refuseAnalyzer,
  shippingAnalyzerAdapters,
  estimatePromptTokens,
  analyzerRequestEnvelope,
  requestEnvelopeProblem,
  validatePlannerBudget,
  type AnalyzerAdapter,
  type AnalyzerAdapterRegistry,
  type AnalyzerAnswerProtocol,
  type AnalyzerCall,
  type AnalyzerFactoryRunOptions,
  type AnalyzerFrozenInput,
  type AnalyzerFrozenSource,
  type AnalyzerPlan,
  type AnalyzerPlannerBudget,
  type AnalyzerRefusal,
  type AnalyzerShard,
  type AnalyzerShardAnswer,
  type AnalyzerShardContext,
  type AnalyzerShardRepairLineage,
  type AnalyzerShardRequest,
} from "../semantic/domain-history/analyzer.ts";
// ── THE ONE BOUNDED CORRECTIVE RETRY (task gap-domain-history-corrective-retry-on-refusal) ────
// The runtime decides WHETHER a refused decode gets a repair attempt; the TABLE that says which
// refusals are repairable, and the bytes of the note, live in the domain slice (this layer may not
// know what a catalog token is). `isRepairableRefusal` is the whole family decision.
// `isBlindRetryableRefusal` is the SECOND, independent decision: whether a byte-identical re-ask is
// worth its cost at all (task gap-domain-history-refusal-retry-classification).
import { isRepairableRefusal, isBlindRetryableRefusal } from "../semantic/domain-history/refusal-repair.ts";
import { TASK_DOMAIN_ANALYZER_FACTORY } from "../semantic/domain-history/task-analyzer.ts";
import {
  domainSnapshotFrozenSource,
  verifyDomainHistorySnapshot,
  type DomainHistorySnapshot,
} from "../semantic/domain-history/snapshot.ts";
import {
  DETERMINISTIC_SYNTHESIS,
  RUN_STEPS,
  emptyProgress,
  tokenReading,
  type AnalyzerRunState,
  type AnalyzerAcceptedHandoff,
  type AnalyzerShardPlan,
  type ContractVersions,
  type ModelCallRecord,
  type RunManifest,
  type RunRecovery,
  type RunStep,
  type SynthesisPlan,
  type TokenReading,
} from "./run-store/types.ts";
import { createAnalyzerModelCall, createReportModelCall, DEFAULT_MODEL_LIMITS, resolveReportModelHostArgv } from "./report-model-call.ts";
import {
  analyzerModelIdentity,
  bindingDriftProblem,
  bindingIsCacheable,
  isUnresolvedModelIdentity,
  persistedModelBinding,
  probeModelBinding,
  type AnalyzerModelBinding,
  type ModelBindingProbeRunner,
  type PersistedModelBinding,
} from "./analyzer-execution-binding.ts";
import { REPORT_MAP_REDUCE_JOB, REPORT_SYNTHESIZER_ROLE, reportJobProvenance, reportTransportFor, SERVED_MODEL_NOT_READ } from "../core/profile-roles.ts";
import { resolveExtractionNamespace } from "./report-namespace.ts";
import type { ExtractionNamespace, NamespaceResolution } from "./report-namespace.ts";
import { buildGoalCarrier, writeGoalCarrier } from "./report-goal-carrier.ts";

export const REPORT_HISTORY_COMMAND = "report run";

/** The JOB an analyzer shard attempt ran as. ⛔ NOT the claims map/reduce job (`REPORT_MAP_REDUCE_JOB`):
 *  a reader must be able to tell 「a domain shard was asked」 from 「the claims batch ran」. */
export const REPORT_ANALYZER_SHARD_JOB = "report-analyzer-shard";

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
  /** The planner budget the analyzer's accepted plan is BUILT under. Omitted ⇒ the analyzer's own
   *  documented default; ⛔ it is never silently substituted once an accepted plan exists. */
  analyzerBudget?: Partial<AnalyzerPlannerBudget>;
  /** WHICH ANSWER CONTRACT this run's plan is built under (task
   *  gap-domain-history-compact-protocol-unreachable-on-run-path). Omitted ⇒ `"v4"`, the contract
   *  every existing artifact/cache shard replays under — the option is an AXIS, never a new default.
   *  The value is RECORDED on the manifest and an execution that would speak another one is refused
   *  by name. An unreadable value is a named refusal (`answer-protocol-unknown`), ⛔ never v4. */
  answerProtocol?: AnalyzerAnswerProtocol;
  /** The APPROVED handoff (case B): the Q2 authority-aware snapshot + the plan/reference/protection
   *  the acceptance was made under. A domain run that arrives with one is prepared from THAT
   *  artifact — ⛔ the runtime never re-freezes a weaker legacy projection over an approved corpus,
   *  and it never swaps in a default budget the acceptance did not name. */
  domainHandoff?: DomainAcceptedHandoffInput;
  /** The analyzer adapters this process may execute. Omitted ⇒ the SHIPPING registry, which carries
   *  the legacy claims path and NOTHING else: a domain run is therefore only reachable when a caller
   *  registers its own (recorded-answer) adapter — 「不是发货能力」 is the point. */
  analyzerAdapters?: AnalyzerAdapterRegistry;
  /** THE PRODUCER this run's shards are answered by (task
   *  gap-domain-history-production-execution-binding). Omitted ⇒ the runtime resolves it from the
   *  workspace's own carrier through the host that will make the calls (`probeModelBinding`), and
   *  records the result on the manifest. Supplying one is the caller SAYING what the producer is —
   *  ⛔ it is not a way to skip the resolution, because execution re-resolves and refuses a
   *  disagreement. */
  modelBinding?: AnalyzerModelBinding | null;
  /** Test seam: the binding probe's process runner. Omitted ⇒ a real `spawnSync` of the host. */
  modelBindingProbe?: ModelBindingProbeRunner | null;
  /** Test seam: the host argv this run's calls will use (the SAME one the probe must ask, or the
   *  probe would bind one host and the run launch another). Omitted ⇒ the production resolution. */
  hostArgv?: string[] | null;
}

/**
 * THE PRODUCER BINDING A RUN IS PREPARED OR EXECUTED UNDER.
 *
 * `null` ⇔ no producer is asked for: a replay adapter names the replay, and a deterministic
 * synthesis asks for no call at all — neither has a launcher identity to bind. A MODEL run asks the
 * host what it would launch (role → argv → digest) so the shard cache's model axis is the producer
 * that will really answer, ⛔ never a shared `model:unstated` under which every configuration's
 * answers are interchangeable.
 */
function resolveRunModelBinding(args: {
  root: string;
  plan: SynthesisPlan | null | undefined;
  explicit?: AnalyzerModelBinding | null;
  probe?: ModelBindingProbeRunner | null;
  /** The host argv THIS caller will execute with (a test pins it); omitted ⇒ the production
   *  resolution. The probe must ask the SAME host the call will use, or it would bind one producer
   *  and launch another. */
  hostArgv?: string[] | null;
}): AnalyzerModelBinding | null {
  if (args.explicit !== undefined && args.explicit !== null) return args.explicit;
  const plan = args.plan ?? DETERMINISTIC_SYNTHESIS;
  if (plan.source !== "model") return null;
  const host = args.hostArgv === undefined
    ? resolveReportModelHostArgv()
    : args.hostArgv === null
      ? { argv: null, reason: "the report model host is not available (explicit null)" }
      : { argv: args.hostArgv, reason: null };
  return probeModelBinding({
    root: args.root,
    role: plan.role ?? REPORT_SYNTHESIZER_ROLE,
    hostArgv: host.argv,
    hostUnavailableReason: host.reason,
    ...(args.probe === undefined ? {} : { run: args.probe }),
  });
}

/** MAY THIS RUN READ OR WRITE THE ANALYZER SHARD CACHE? A replay names its recording (cacheable); a
 *  model run may only when its producer identity is a resolved one — either the runtime's binding or
 *  an identity the adapter itself declares that is not the NAMED unresolved reading. */
function runIsCacheable(adapter: AnalyzerAdapter, binding: AnalyzerModelBinding | null): boolean {
  if (adapter.transport.mode === "replay") return true;
  if (bindingIsCacheable(binding)) return true;
  return binding === null && !isUnresolvedModelIdentity(adapter.modelIdentity());
}

// ── THE PROTOCOL AXIS (task gap-domain-history-compact-protocol-unreachable-on-run-path) ─────────
//
// The compact answer protocol shipped (catalog prompt, token selection, its own prompt/codec
// versions) and NO run could reach it: `TASK_DOMAIN_ANALYZER_FACTORY.create` received only the
// producer binding, so every production run — and every PLAN the public `report plan` built — took
// the constructor's v4 default. Measured: `.quay/reports/runs/rep-20261231T123401Z-4f7907/
// analyzer-attempts/task_synthesis--e2-a1.json` recorded `producer.promptVersion
// = quay-domain-history-task-prompt/v4` + `/codec/v2`.
//
// The axis below is what makes the protocol REACHABLE without moving the default: absent ⇔ v4, and
// a value only ever names one of TWO contracts. It travels on three seams that must stay the same
// one reading — the plan build (`prepareDomainGeneration`), the accepted run (persisted below), and
// the execution (`AnalyzerFactoryRunOptions.answerProtocol`) — because a compact DECODE over a
// v4-shaped PLAN is a lie, not a preference.

/** Parse a caller-supplied protocol, refusing an unknown value BY NAME (⛔ never 「not compact ⇒ v4」,
 *  which would turn a typo into a paid v4 run). `undefined`/`null` ⇔ absent ⇔ today's behaviour. */
export function parseAnswerProtocol(value: unknown, subject = "answerProtocol"): AnalyzerAnswerProtocol | null {
  if (value === undefined || value === null) return null;
  if (value === "v4" || value === "compact") return value;
  throw new AnalyzerRefusalError(refuseAnalyzer(
    "answer-protocol-unknown",
    subject,
    `${JSON.stringify(value)} is not an answer contract this runtime can speak — the closed set is ["v4","compact"], and an unreadable protocol is never defaulted to v4 (that would spend a paid run on a typo)`,
  ));
}

/** WHAT A PERSISTED MANIFEST SAYS ITS PLAN WAS SHAPED BY. An ABSENT field is not 「unknown」: no
 *  manifest written before this axis existed can carry a compact plan, so it reads as v4 — and the
 *  basis is returned so a refusal can say WHICH of the two it read (硬规则 3b). */
export function recordedAnswerProtocol(state: { answerProtocol?: AnalyzerAnswerProtocol } | null | undefined): {
  protocol: AnalyzerAnswerProtocol;
  basis: "recorded" | "absent-before-the-axis";
} {
  if (state && state.answerProtocol === "compact") return { protocol: "compact", basis: "recorded" };
  if (state && state.answerProtocol === "v4") return { protocol: "v4", basis: "recorded" };
  return { protocol: "v4", basis: "absent-before-the-axis" };
}

/** The factory options ONE run contributes: the resolved producer binding AND the answer contract.
 *  `null` ⇔ neither is known, so the factory keeps its own defaults (⛔ a `{}` would still be
 *  distinguishable from nothing at every call site that tests it). */
export function analyzerFactoryOptions(
  binding: AnalyzerModelBinding | null,
  protocol: AnalyzerAnswerProtocol | null,
): AnalyzerFactoryRunOptions | null {
  const options: AnalyzerFactoryRunOptions = {
    ...(binding === null ? {} : { modelIdentity: analyzerModelIdentity(binding) }),
    ...(protocol === null ? {} : { answerProtocol: protocol }),
  };
  return Object.keys(options).length === 0 ? null : options;
}

/** The merge-target the acceptance was made against (the snapshot's own authority reading). */
export interface DomainHandoffReference {
  ref: string | null;
  refSha: string | null;
}

/** The protection values the acceptance fixed. `counts` are counts, not claims: a handoff whose
 *  snapshot no longer carries them is refused by name, ⛔ never re-read as "close enough". */
export interface DomainHandoffProtection {
  complete: boolean;
  contractVersion: string | null;
  producerVersion: string | null;
  counts: { tasks: number; coverage: number; spans: number };
}

/** The explicitly accepted handoff. Every field is CHECKED before anything is persisted; an
 *  unknown field is a refusal, not something to ignore (case B: 「不能忽略任意额外字段」). */
export interface DomainAcceptedHandoffInput {
  snapshot: DomainHistorySnapshot;
  plan: AnalyzerPlan;
  reference?: DomainHandoffReference | null;
  protection?: DomainHandoffProtection | null;
}

export const DOMAIN_HANDOFF_KEYS = ["snapshot", "plan", "reference", "protection"] as const;
export const DOMAIN_HANDOFF_REFERENCE_KEYS = ["ref", "refSha"] as const;
export const DOMAIN_HANDOFF_PROTECTION_KEYS = ["complete", "contractVersion", "producerVersion", "counts"] as const;
export const DOMAIN_HANDOFF_PROTECTION_COUNT_KEYS = ["tasks", "coverage", "spans"] as const;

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
  /** WHICH frozen input this run was prepared against. A legacy prepare freezes a
   *  `quay-report-snapshot/v1`; an accepted handoff (case B) hands back the Q2 authority-aware
   *  snapshot itself — ⛔ never a legacy projection of it. Both carry `snapshotId`. */
  snapshot: FrozenSnapshot | DomainHistorySnapshot;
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
      accepted: null,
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
    accepted: null,
  };
}

/**
 * Resolve the analyzer a PREPARE (or an execute) must use.
 *
 * The two registries answer two different questions and are both consulted: the CAPABILITY registry
 * says whether the kind is a contract kind at all (`unknown-kind`) and whether this Quay can run it
 * (`unimplemented-kind`), while the ADAPTER registry says whether *this process* has executable code
 * for it (`unregistered-kind`) — or a PER-RUN generator that must be BOUND to the run's frozen source
 * (`source-required` when no source is named).
 */
export function resolveAnalyzerAdapterFor(
  registry: AnalyzerAdapterRegistry,
  kind: string | null | undefined,
  source?: AnalyzerFrozenSource | null,
  runOptions?: AnalyzerFactoryRunOptions | null,
): { ok: true; adapter: AnalyzerAdapter | null } | AnalyzerRefusal {
  const requested = kind ?? LEGACY_CLAIMS_KIND;
  if (requested === LEGACY_CLAIMS_KIND) return { ok: true, adapter: null };
  const dispatched = resolveAnalyzerAdapter(registry, requested, source ?? null, runOptions ?? null);
  if (isAnalyzerRefusal(dispatched)) {
    // A contract kind with no executable adapter is 「本运行时没有可执行的适配器」 — named, and
    // distinct from a typo (which `resolveAnalyzerAdapter` already reports as `unknown-kind`), from
    // a per-run generator that was named without its artifact (`source-required`), and from a
    // generator that IS registered but cannot be built for THIS source (its own refusal, kept).
    if (dispatched.code === "unregistered-kind") {
      return refuseAnalyzer(
        "unimplemented-kind",
        requested,
        `${dispatched.reason}; this runtime executes the legacy claims analyzer plus the analyzers registered in its default adapter registry (a registered domain GENERATOR arrives with a later cohort — recording answers by hand cannot be read as generation)`,
      );
    }
    return dispatched;
  }
  return { ok: true, adapter: dispatched.value };
}

// ── THE ACCEPTED HANDOFF (case B) ────────────────────────────────────────────────────────────
//
// An APPROVED Q2 artifact is a different thing from a re-freeze of the same rows: it carries the
// manifest (selection, per-field authority, coverage, spans) and a plan BINDING. The runtime may
// accept it only by CHECKING it, in this order, before ANY write:
//   1 the artifact verifies (`verifyDomainHistorySnapshot` — the Q2 contract's own verdict);
//   2 the plan the caller accepted is BOUND to that artifact, and its budget is complete;
//   3 the reference/protection values the acceptance named still match the artifact;
//   4 the accepted plan RE-DERIVES from the approved input under the EXACT accepted budget.
// ⛔ Nothing is re-planned silently, no default budget is substituted, and an extra handoff field
// is refused rather than ignored.

// ── THE RUNTIME'S DEFAULT ADAPTER REGISTRY ─────────────────────────────────────────────────
//
// `shippingAnalyzerAdapters()` is the analyzer SEAM's own (empty-of-generators) registry: it carries
// the legacy claims analyzer's absence-by-convention and ⛔ no domain generator, because a domain
// generator is bound to the run's approved artifact rather than to a process.
//
// The RUNTIME therefore composes the registry it actually executes: the seam's registry PLUS the
// task-only domain generator, registered as a PER-RUN FACTORY. That is what makes the generator
// reachable through the SAME `report run` path as the claims analyzer:
//   · a run that carries an approved authority-aware artifact binds it (the artifact travels on the
//     frozen source), and its shards go through the shared caller port — the configured role's model
//     host in production, or the caller's injected seam (a fake/recorded caller) in a test, in which
//     case ZERO live model calls are made;
//   · a run of that kind that carries NO approved artifact is refused by name (`source-required`),
//     ⛔ never answered with an empty — or a legacy-projection — domain report.
// ⛔ This is not a capability claim about the WHOLE domain analysis: the generator reads the `task`
// family only, and every document it produces states that boundary (task-only interim).
let defaultAdapters: AnalyzerAdapterRegistry | null = null;

export function defaultAnalyzerAdapters(): AnalyzerAdapterRegistry {
  if (defaultAdapters) return defaultAdapters;
  const registry = shippingAnalyzerAdapters();
  const registered = registerAnalyzerAdapterFactory(registry, TASK_DOMAIN_ANALYZER_FACTORY);
  if (isAnalyzerRefusal(registered)) {
    throw new Error(`default analyzer registry: ${registered.code}: ${registered.reason}`);
  }
  defaultAdapters = registry;
  return registry;
}

/** The frozen source a MALFORMED handoff can contribute: `null` unless the value is shaped like an
 *  authority-aware artifact. A refused prepare must refuse BY NAME — reading `manifest.workspaceScope`
 *  out of `{}` would turn 「这份交接件不合法」 into a TypeError (硬规则 3b). */
function handoffFrozenSourceFor(snapshot: unknown): AnalyzerFrozenSource | null {
  if (snapshot === null || typeof snapshot !== "object" || Array.isArray(snapshot)) return null;
  const manifest = (snapshot as { manifest?: unknown }).manifest;
  if (manifest === null || typeof manifest !== "object" || Array.isArray(manifest)) return null;
  if (typeof (manifest as { workspaceScope?: unknown }).workspaceScope !== "string") return null;
  if (!Array.isArray((snapshot as { tasks?: unknown }).tasks)) return null;
  return domainSnapshotFrozenSource(snapshot as DomainHistorySnapshot);
}

/** The frozen source an APPROVED domain snapshot contributes — ONE definition, in the artifact's
 *  own module (`semantic/domain-history/snapshot.ts`), so the factful generation service can build a
 *  plan from it without importing this module (which would close a `semantic/domain-history` ⇄
 *  `report` directory cycle). This binding is a RE-EXPORT, ⛔ not a second implementation. */
export { domainSnapshotFrozenSource };

/** The protection values a snapshot actually carries (counts, never claims). */
export function domainSnapshotProtection(snapshot: DomainHistorySnapshot): DomainHandoffProtection {
  const spans = snapshot.tasks.reduce(
    (count, task) =>
      count + task.sections.filter((section) => section.contentSpan !== null || section.headingSpan !== null).length,
    0,
  );
  return {
    complete: snapshot.manifest.complete === true,
    contractVersion: typeof snapshot.contractVersion === "string" ? snapshot.contractVersion : null,
    producerVersion: typeof snapshot.producerVersion === "string" ? snapshot.producerVersion : null,
    counts: {
      tasks: snapshot.tasks.length,
      coverage: Array.isArray(snapshot.manifest.sources) ? snapshot.manifest.sources.length : 0,
      spans,
    },
  };
}

function ownKeysProblem(
  value: unknown,
  required: readonly string[],
  optional: readonly string[],
  code: string,
  subject: string,
): AnalyzerRefusal | null {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return refuseAnalyzer(code as never, subject, "must be an object");
  }
  const actual = Object.keys(value as Record<string, unknown>);
  const unknown = actual.filter((key) => !required.includes(key) && !optional.includes(key)).sort();
  if (unknown.length > 0) {
    return refuseAnalyzer(
      code as never,
      subject,
      `carries the unrecognised field(s) ${JSON.stringify(unknown)}; allowed ${JSON.stringify([...required, ...optional])} — an unrecognised field is a refusal, ⛔ never ignored`,
    );
  }
  const missing = required.filter((key) => !actual.includes(key)).sort();
  if (missing.length > 0) {
    return refuseAnalyzer(code as never, subject, `is missing the required field(s) ${JSON.stringify(missing)}`);
  }
  return null;
}

function isFingerprint(value: unknown): boolean {
  return typeof value === "string" && /^[0-9a-f]{64}$/.test(value);
}

interface ValidatedDomainHandoff {
  snapshot: DomainHistorySnapshot;
  frozen: AnalyzerFrozenInput;
  plan: AnalyzerPlan;
  accepted: AnalyzerAcceptedHandoff;
}

/** Validate the accepted handoff. THROWS an `AnalyzerRefusalError`; never returns a partial accept. */
export function validateDomainHandoff(
  adapter: AnalyzerAdapter,
  handoff: unknown,
  root: string,
): ValidatedDomainHandoff {
  const shapeProblem = ownKeysProblem(handoff, ["snapshot", "plan"], ["reference", "protection"], "handoff-malformed", "domainHandoff");
  if (shapeProblem !== null) throw new AnalyzerRefusalError(shapeProblem);
  const input = handoff as DomainAcceptedHandoffInput & Record<string, unknown>;
  if (!("snapshot" in input) || input.snapshot === null || typeof input.snapshot !== "object") {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-malformed", "domainHandoff.snapshot", "the APPROVED snapshot artifact is required — a handoff without it is not an acceptance"));
  }
  if (!("plan" in input) || input.plan === null || typeof input.plan !== "object") {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-malformed", "domainHandoff.plan", "the ACCEPTED plan is required — the runtime does not re-plan an approved corpus on the caller's behalf"));
  }
  // ── 1. the artifact itself ────────────────────────────────────────────────────────────────
  const verified = verifyDomainHistorySnapshot(input.snapshot);
  if (verified.state !== "ok" || !verified.snapshot) {
    const sample = verified.issues.slice(0, 3).map((issue) => `${issue.code}@${issue.path}`).join(", ");
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-invalid", "domainHandoff.snapshot", `the approved snapshot does not verify (${verified.state})${sample === "" ? "" : `: ${sample}`}`));
  }
  const snapshot = verified.snapshot;
  const scope = workspaceScopeFor(root);
  if (snapshot.manifest.workspaceScope !== scope) {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-workspace-mismatch", "domainHandoff.snapshot", `the snapshot was frozen for ${JSON.stringify(snapshot.manifest.workspaceScope)}, this workspace is ${JSON.stringify(scope)}`));
  }
  // ── 2. the ACCEPTED plan: complete budget, bound to this artifact ─────────────────────────
  const plan = input.plan as AnalyzerPlan;
  if (!isFingerprint(plan.fingerprint)) {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-malformed", "domainHandoff.plan.fingerprint", `must be a 64-hex sha256 (got ${JSON.stringify(plan.fingerprint)})`));
  }
  if (!Array.isArray(plan.shards) || plan.shards.length === 0) {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-malformed", "domainHandoff.plan.shards", "the accepted plan carries no shards — an empty plan is not an acceptance"));
  }
  const budgetProblem = validatePlannerBudget(plan.budget as AnalyzerPlannerBudget);
  if (budgetProblem !== null) throw new AnalyzerRefusalError(budgetProblem);
  const binding = snapshot.planBinding;
  if (!binding || binding.state !== "bound") {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-plan-unbound", "domainHandoff.snapshot", `the snapshot's Q2 plan binding is ${JSON.stringify(binding?.state ?? null)} — an unbound snapshot has no accepted plan (bind it with \`bindPlanToSnapshot\` before handing it over)`));
  }
  if (binding.manifestHash !== snapshot.manifestHash) {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-plan-mismatch", "domainHandoff.snapshot.planBinding", `the plan binding names manifest ${JSON.stringify(binding.manifestHash)}, the snapshot is ${JSON.stringify(snapshot.manifestHash)} — the binding belongs to another artifact`));
  }
  if (typeof binding.planFingerprint !== "string" || binding.planFingerprint !== snapshot.planFingerprint) {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-plan-mismatch", "domainHandoff.snapshot.planBinding", `the binding names plan ${JSON.stringify(binding.planFingerprint)}, the snapshot carries ${JSON.stringify(snapshot.planFingerprint)} — one artifact, two plan readings`));
  }
  // ── 3. the reference / protection the acceptance named ───────────────────────────────────
  if ("reference" in input && input.reference !== null && input.reference !== undefined) {
    const referenceProblem = ownKeysProblem(input.reference, DOMAIN_HANDOFF_REFERENCE_KEYS, [], "handoff-malformed", "domainHandoff.reference");
    if (referenceProblem !== null) throw new AnalyzerRefusalError(referenceProblem);
    const authority = snapshot.manifest.authority;
    if ((authority?.ref ?? null) !== input.reference.ref || (authority?.refSha ?? null) !== input.reference.refSha) {
      throw new AnalyzerRefusalError(refuseAnalyzer("handoff-reference-mismatch", "domainHandoff.reference", `the acceptance names ref=${JSON.stringify(input.reference.ref)}@${JSON.stringify(input.reference.refSha)}, the snapshot was frozen at ${JSON.stringify(authority?.ref ?? null)}@${JSON.stringify(authority?.refSha ?? null)}`));
    }
  }
  if ("protection" in input && input.protection !== null && input.protection !== undefined) {
    const protectionProblem = ownKeysProblem(input.protection, DOMAIN_HANDOFF_PROTECTION_KEYS, [], "handoff-malformed", "domainHandoff.protection");
    if (protectionProblem !== null) throw new AnalyzerRefusalError(protectionProblem);
    const countsProblem = ownKeysProblem(input.protection.counts, DOMAIN_HANDOFF_PROTECTION_COUNT_KEYS, [], "handoff-malformed", "domainHandoff.protection.counts");
    if (countsProblem !== null) throw new AnalyzerRefusalError(countsProblem);
    const actual = domainSnapshotProtection(snapshot);
    const expected = input.protection;
    const mismatched = (["complete", "contractVersion", "producerVersion", "counts"] as const).filter(
      (field) => stableStringify(expected[field] as never) !== stableStringify(actual[field] as never),
    );
    if (mismatched.length > 0) {
      throw new AnalyzerRefusalError(refuseAnalyzer("handoff-protection-mismatch", "domainHandoff.protection", `${mismatched.join(", ")} no longer match(es) the artifact (protection ${stableStringify(expected as never)} vs artifact ${stableStringify(actual as never)})`));
    }
  }
  // ── 4. the accepted plan RE-DERIVES from the APPROVED input under the EXACT budget ───────
  const frozen = adapter.buildFrozenInput(domainSnapshotFrozenSource(snapshot));
  if (isAnalyzerRefusal(frozen)) throw new AnalyzerRefusalError(frozen);
  const replanned = adapter.plan(frozen.value, plan.budget);
  if (isAnalyzerRefusal(replanned)) throw new AnalyzerRefusalError(replanned);
  if (replanned.value.fingerprint !== plan.fingerprint) {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-plan-mismatch", "domainHandoff.plan", `the approved input re-plans to ${replanned.value.fingerprint.slice(0, 16)}… under the accepted budget ${JSON.stringify(plan.budget)}, but the handoff names ${plan.fingerprint.slice(0, 16)}…`));
  }
  if (stableStringify(replanned.value.shards as never) !== stableStringify(plan.shards as never)) {
    throw new AnalyzerRefusalError(refuseAnalyzer("handoff-plan-mismatch", "domainHandoff.plan.shards", "the accepted shard list differs from the one the approved input re-derives — the execution would not run the plan that was reviewed"));
  }
  return {
    snapshot,
    frozen: frozen.value,
    plan: replanned.value,
    accepted: {
      source: "domain-snapshot",
      snapshotId: snapshot.snapshotId,
      manifestHash: snapshot.manifestHash,
      planFingerprint: replanned.value.fingerprint,
      reportPlanFingerprint: typeof snapshot.planBinding?.planFingerprint === "string" ? snapshot.planBinding.planFingerprint : (snapshot.planFingerprint ?? null),
      budget: { ...replanned.value.budget },
      reference: snapshot.manifest.authority
        ? { ref: snapshot.manifest.authority.ref ?? null, refSha: snapshot.manifest.authority.refSha ?? null }
        : null,
      protection: domainSnapshotProtection(snapshot),
    },
  };
}

/** Persist the APPROVED snapshot BY CONTENT ADDRESS. A different document under one id is a
 *  collision, not an overwrite: the installed input of an accepted run is immutable. */
export function writeDomainSnapshot(root: string, snapshot: DomainHistorySnapshot): { path: string; created: boolean } {
  const file = domainSnapshotFilePath(root, snapshot.snapshotId);
  if (fs.existsSync(file)) {
    let existing: unknown = null;
    try {
      existing = JSON.parse(fs.readFileSync(file, "utf8"));
    } catch {
      throw new Error(`approved snapshot ${snapshot.snapshotId}: the installed document is unreadable — refusing to overwrite it`);
    }
    if (stableStringify(existing as never) !== stableStringify(snapshot as never)) {
      throw new Error(`approved snapshot ${snapshot.snapshotId}: a DIFFERENT document is already installed under this address — refusing to overwrite the approved input`);
    }
    return { path: file, created: false };
  }
  writeJsonAtomic(file, snapshot as never);
  return { path: file, created: true };
}

/** Read the APPROVED snapshot a handoff run was prepared from (execution/resume side). */
export function readDomainSnapshot(root: string, snapshotId: string): { state: "ok" | "absent" | "unreadable" | "invalid"; snapshot: DomainHistorySnapshot | null; reason: string | null } {
  const file = domainSnapshotFilePath(root, snapshotId);
  if (!fs.existsSync(file)) return { state: "absent", snapshot: null, reason: `no approved domain snapshot ${snapshotId} in this workspace` };
  let parsed: unknown;
  try {
    parsed = JSON.parse(fs.readFileSync(file, "utf8"));
  } catch (e) {
    return { state: "unreadable", snapshot: null, reason: `unreadable: ${(e as Error).message}` };
  }
  const verified = verifyDomainHistorySnapshot(parsed);
  if (verified.state !== "ok" || !verified.snapshot) {
    return { state: "invalid", snapshot: null, reason: `the installed document does not verify (${verified.state}): ${verified.issues.slice(0, 2).map((i) => `${i.code}@${i.path}`).join(", ")}` };
  }
  return { state: "ok", snapshot: verified.snapshot, reason: null };
}

/** Freeze the store ONCE and persist the run in `queued` — the step every execution path shares. */
export function prepareReportRun(options: PrepareRunOptions): PreparedRun {
  const now = options.now ?? (() => new Date());
  // ── (C) THE ANALYZER IS RESOLVED BEFORE ANYTHING IS PERSISTED ─────────────────────────────
  // This used to happen AFTER the legacy freeze was written, so a named refusal for an unknown or
  // unsupported kind still left `.quay/reports/snapshots/<hash>.json` behind — an orphan input
  // nobody owned (case C). Resolution + validation now run FIRST; the writes below are reached only
  // when every refusal has already been ruled out, so a refused prepare produces a ZERO delta.
  // ── THE FROZEN SOURCE COMES FIRST NOW: a PER-RUN generator is BUILT from it ───────────────
  // A generator whose corpus is the run's approved artifact must be bound before anything can be
  // asked of it (`plan` re-derivation, the handoff validation below), and the artifact travels ON the
  // frozen source — so prepare builds the source from the handoff (when there is one) first.
  const handoffSnapshot = options.domainHandoff !== undefined && options.domainHandoff !== null
    ? ((options.domainHandoff as { snapshot?: unknown }).snapshot ?? null)
    : null;
  // ── WHO WILL ANSWER THIS RUN'S SHARDS (task gap-domain-history-production-execution-binding) ──
  // Resolved BEFORE the adapter is built, because the producer identity is an axis of the shard
  // cache: it must be part of the ACCEPTED plan, ⛔ not discovered after the first answer. A model run
  // asks the host that will make the calls; a replay/deterministic run asks nobody (no producer).
  const modelBinding = resolveRunModelBinding({ root: options.root, plan: options.synthesis, explicit: options.modelBinding, probe: options.modelBindingProbe, hostArgv: options.hostArgv });
  // ── WHICH ANSWER CONTRACT this run's PLAN is built under ─────────────────────────────────────
  // The protocol is an axis of the plan itself (it moves every shard's `promptHash`, hence the
  // fingerprint), so it is resolved BEFORE the adapter and recorded WITH the acceptance. An
  // unreadable value is refused here, by name — ⛔ a typo never becomes a paid v4 run.
  const answerProtocol = parseAnswerProtocol(options.answerProtocol, "answerProtocol");
  const resolved = resolveAnalyzerAdapterFor(
    options.analyzerAdapters ?? defaultAnalyzerAdapters(),
    options.analyzerKind,
    handoffFrozenSourceFor(handoffSnapshot),
    analyzerFactoryOptions(modelBinding, answerProtocol),
  );
  if (isAnalyzerRefusal(resolved)) throw new AnalyzerRefusalError(resolved);
  const adapter = resolved.adapter;
  if (options.domainHandoff !== undefined && adapter === null) {
    throw new AnalyzerRefusalError(refuseAnalyzer(
      "handoff-kind-mismatch",
      String(options.analyzerKind ?? LEGACY_CLAIMS_KIND),
      "an accepted domain handoff was supplied for a run whose analyzer is the legacy claims pipeline — the handoff names a different analyzer",
    ));
  }
  const analyzer = initialAnalyzerState(options.analyzerKind ?? LEGACY_CLAIMS_KIND, adapter);
  // ── THE ACCEPTED PLAN'S OWN PROTOCOL IS RECORDED, ⛔ NEVER RE-DERIVED LATER ────────────────
  // The plan above was BUILT under this contract (its shards' `promptHash`es move with it), so the
  // acceptance names it: an execution that would speak another one is refused by name. Only a
  // CALLER-NAMED value is written — an absent option leaves the field absent (⇔ v4), which is what
  // keeps a default run's manifest byte-identical to the pre-change one.
  if (answerProtocol !== null) analyzer.answerProtocol = answerProtocol;
  // A REPLAY names its recording and is cacheable: the recording IS the producer, and its identity is
  // a real reading. A MODEL run may read/write the cache ONLY when its producer was resolved.
  const cacheable = adapter !== null && runIsCacheable(adapter, modelBinding);
  analyzer.modelBinding = persistedModelBinding(modelBinding);
  analyzer.cacheability = adapter === null
    ? null
    : {
        cacheable,
        reason: cacheable
          ? null
          : `${analyzer.modelBinding?.code ?? "binding-not-supplied"}: the producer of this run was not resolved, so its shard identity would be shared by every unresolved producer — the cache is NOT read or written (a hit could be another producer's answer, and a write would poison that shared slot)`,
      };
  let snapshot: FrozenSnapshot | null = null;
  let domainSnapshot: DomainHistorySnapshot | null = null;
  if (adapter !== null && options.domainHandoff !== undefined) {
    const handoff = validateDomainHandoff(adapter, options.domainHandoff, options.root);
    domainSnapshot = handoff.snapshot;
    analyzer.frozenInput = { inputHash: handoff.frozen.inputHash, observedThrough: handoff.frozen.observedThrough, rows: handoff.frozen.rows, source: "domain-snapshot", manifestHash: handoff.snapshot.manifestHash };
    analyzer.plan = { fingerprint: handoff.plan.fingerprint, budget: handoff.plan.budget, estimatedTokens: handoff.plan.estimatedTokens, shards: handoff.plan.shards };
    analyzer.accepted = handoff.accepted;
    analyzer.cacheIdentity = analyzerCacheIdentityFor(adapter, handoff.plan.fingerprint, modelBinding);
  } else {
    // IN MEMORY FIRST: a freeze that cannot be followed by an accepted plan must leave no file.
    snapshot = freezeTaskReading(
      { tasks: options.tasks, malformed: options.malformed, provider: options.provider },
      { root: options.root, now },
    );
    // ── THE FROZEN PLAN IS ACCEPTED *BEFORE* PREPARE RETURNS (Plan 4) ───────────────────────
    // A detached start must hand back a run whose plan/budgets/frozen-input are already durable, so
    // the child executes what the caller accepted — ⛔ it never re-plans. The BUDGET is part of the
    // acceptance: omitting it means the analyzer's documented default, never a silent swap after a
    // caller-supplied plan was accepted.
    if (adapter !== null) {
      const frozen = adapter.buildFrozenInput(snapshot);
      if (isAnalyzerRefusal(frozen)) throw new AnalyzerRefusalError(frozen);
      const planned = adapter.plan(frozen.value, options.analyzerBudget);
      if (isAnalyzerRefusal(planned)) throw new AnalyzerRefusalError(planned);
      analyzer.frozenInput = { inputHash: frozen.value.inputHash, observedThrough: frozen.value.observedThrough, rows: frozen.value.rows, source: "legacy-snapshot", manifestHash: null };
      analyzer.plan = { fingerprint: planned.value.fingerprint, budget: planned.value.budget, estimatedTokens: planned.value.estimatedTokens, shards: planned.value.shards };
      analyzer.accepted = {
        source: "legacy-snapshot",
        snapshotId: snapshot.snapshotId,
        manifestHash: null,
        planFingerprint: planned.value.fingerprint,
        reportPlanFingerprint: null,
        budget: { ...planned.value.budget },
        reference: null,
        protection: null,
      };
      analyzer.cacheIdentity = analyzerCacheIdentityFor(adapter, planned.value.fingerprint, modelBinding);
    }
  }
  // ── PERSIST (nothing below can refuse) ────────────────────────────────────────────────────
  if (snapshot !== null) writeFrozenSnapshot(options.root, snapshot);
  if (domainSnapshot !== null) writeDomainSnapshot(options.root, domainSnapshot);
  const runId = options.runId ?? makeRunId(now);
  const run = createRunManifest({
    runId,
    snapshotId: snapshot !== null ? snapshot.snapshotId : domainSnapshot!.snapshotId,
    provider: options.provider,
    namespace: options.namespace,
    execution: options.execution ?? "inline",
    now,
    synthesis: options.synthesis ?? DETERMINISTIC_SYNTHESIS,
    analyzer,
  });
  writeRun(options.root, run);
  return { run, snapshot: snapshot !== null ? snapshot : domainSnapshot!, runId };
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

/**
 * THE model axis a run is actually keyed under: the PRODUCER THE RUNTIME RESOLVED, when it resolved
 * one for a model transport (task gap-domain-history-production-execution-binding).
 *
 * An adapter's own `modelIdentity()` is a self-declaration — the factory-built generator has none of
 * its own (that is why it used to read `model:unstated`), and a directly-registered adapter may
 * declare a literal that says nothing about the launcher the runtime will spawn. The runtime's
 * binding is read from the workspace's own carrier through the host that will make the call, so it
 * is the honest axis. A replay keeps its own identity: its recording IS its producer.
 */
export function analyzerCacheIdentityFor(
  adapter: AnalyzerAdapter,
  planFingerprint: string,
  binding: AnalyzerModelBinding | null | undefined,
): AnalyzerRunState["cacheIdentity"] {
  const base = analyzerCacheIdentity(adapter, planFingerprint);
  if (base === null || adapter.transport.mode !== "model" || !binding) return base;
  return { ...base, model: analyzerModelIdentity(binding) };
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
  /** THE PRODUCER this execution expects (task gap-domain-history-production-execution-binding).
   *  Omitted ⇒ the runtime resolves it from the workspace's own carrier. When the persisted
   *  acceptance named a producer and this execution resolves a DIFFERENT one, the run is refused by
   *  name (`producer-drift`) BEFORE any caller is built — ⛔ an answer from B is never stored under
   *  A's key. */
  modelBinding?: AnalyzerModelBinding | null;
  /** Test seam: the binding probe's process runner. Omitted ⇒ a real `spawnSync` of the host. */
  modelBindingProbe?: ModelBindingProbeRunner | null;
  /** WHICH ANSWER CONTRACT the caller believes this run speaks (task
   *  gap-domain-history-compact-protocol-unreachable-on-run-path). ⛔ This is a CHECK, not an
   *  override: the PERSISTED manifest is authoritative (its plan's shard hashes were built under
   *  it), and a request that DISAGREES fails by name (`answer-protocol-mismatch`) before any caller
   *  is built. Omitted ⇔ 「whatever the acceptance recorded」, which is the only sane resume. */
  answerProtocol?: AnalyzerAnswerProtocol;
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
 * The WHOLE-RUN token reading, derived from the DURABLE LEDGER (`RunManifest.modelCalls`).
 *
 * ⛔ NOT this execution's accumulator. A recovery execution answers only the shards the interrupted
 * one left, and a cancel stops before the terminator — in both cases an accumulator holds a
 * FRAGMENT, so a run that durably spent 200 tokens published 100 (recovery) or `null` carrying the
 * stale reason 「the run has not reached a phase that estimates tokens yet」 (cancel). A known cost
 * may not be reported as unavailable, and a fragment may not be reported as the total
 * (independent refutation case A/usage-after-cancel and case B/mid-map-recovery).
 *
 * The ledger is where every attempt's reported usage was written, so the ledger IS the reading:
 * `unknown` means an attempt that invoked and reported nothing — 「没报」 stays unavailable, ⛔ never 0.
 * `invocations`/`attempts` are the whole-run counters (prior executions + this one).
 */
function analyzerLedgerUsage(run: RunManifest, reading: { estimated: number | null; invocations: number; attempts: number }): TokenReading {
  const calls = Array.isArray(run.modelCalls) ? run.modelCalls : [];
  let known = 0;
  let sawKnown = false;
  let unknown = false;
  for (const call of calls) {
    if (typeof call.actualTokens === "number" && Number.isFinite(call.actualTokens)) {
      known += call.actualTokens;
      sawKnown = true;
    } else {
      unknown = true;
    }
  }
  if (unknown) {
    return tokenReading({
      actual: null,
      estimated: reading.estimated,
      reason: `the shared caller port answered ${reading.invocations} invocation(s) across ${reading.attempts} attempt(s); at least one reported no token usage, so the actual reading is unavailable`,
    });
  }
  if (!sawKnown) {
    return tokenReading({ actual: null, estimated: reading.estimated, reason: "no invocation reported a token reading" });
  }
  return tokenReading({
    actual: known,
    estimated: reading.estimated,
    reason: `the shared caller port reported ${known} token(s) across ${reading.invocations} invocation(s) and ${reading.attempts} attempt(s)`,
  });
}

/**
 * The whole-run reading for a NON-succeeded terminal (cancel/failure), taken from the manifest's
 * OWN analyzer block. A run that stops between shard boundaries has already durably recorded every
 * attempt it spent, so its cost is KNOWN; a run that never invoked anything keeps the manifest's
 * existing reading (「no call, nothing to report」 stays distinguishable from 「a known cost」).
 */
function analyzerRunUsageFromManifest(run: RunManifest): TokenReading {
  const calls = Array.isArray(run.modelCalls) ? run.modelCalls : [];
  if (calls.length === 0) return run.usage;
  const state = run.analyzer;
  return analyzerLedgerUsage(run, {
    estimated: state?.plan?.estimatedTokens ?? null,
    invocations: Math.max(0, Math.trunc(state?.shards?.invocations ?? 0)),
    attempts: Math.max(0, Math.trunc(state?.shards?.attempts ?? 0)),
  });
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
  // ── WHICH FROZEN INPUT THIS RUN EXECUTES OVER (case B) ───────────────────────────────────
  // A handoff run's input is the APPROVED Q2 snapshot; every other run reads the legacy
  // `quay-report-snapshot/v1` its manifest names. ⛔ The handoff route never falls back to the
  // legacy path (or the reverse): `accepted.source` is persisted, so 「which artifact was accepted」
  // is a reading, and a drifted/missing artifact is a NAMED failure rather than a re-freeze.
  const accepted = run.analyzer?.accepted ?? null;
  const domainRoute = accepted?.source === "domain-snapshot";
  let snapshot: FrozenSnapshot | null = null;
  let domainSnapshot: DomainHistorySnapshot | null = null;
  if (domainRoute) {
    const approved = readDomainSnapshot(root, run.snapshotId);
    if (approved.state !== "ok" || !approved.snapshot) {
      return finalise(root, run, "failed", { now, error: `accepted-source-drift: the approved domain snapshot ${run.snapshotId} is ${approved.state}: ${approved.reason ?? ""}`, report: null, cancelled: false });
    }
    if (approved.snapshot.snapshotId !== accepted.snapshotId || approved.snapshot.manifestHash !== accepted.manifestHash) {
      return finalise(root, run, "failed", {
        now,
        error: `accepted-source-drift: the installed artifact at ${run.snapshotId} names snapshot ${approved.snapshot.snapshotId} / manifest ${approved.snapshot.manifestHash}, the accepted handoff named ${accepted.snapshotId} / ${accepted.manifestHash} — a run may not execute over an input nobody accepted`,
        report: null,
        cancelled: false,
      });
    }
    domainSnapshot = approved.snapshot;
  } else {
    const snapshotRead = readFrozenSnapshot(root, run.snapshotId);
    if (snapshotRead.state !== "ok" || !snapshotRead.snapshot) {
      return finalise(root, run, "failed", { now, error: `frozen snapshot ${run.snapshotId} is ${snapshotRead.state}: ${snapshotRead.reason ?? ""}`, report: null, cancelled: false });
    }
    snapshot = snapshotRead.snapshot;
  }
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
      domainSnapshot,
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
  /** WHICH frozen input the run executes over: exactly one of these is non-null (the accepted
   *  handoff route yields the Q2 artifact, every other run the legacy snapshot). */
  snapshot: FrozenSnapshot | null;
  domainSnapshot: DomainHistorySnapshot | null;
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

interface AnalyzerShardOutcome {
  payload: unknown;
  digest: string;
  /** The COMPLETE answer bytes this shard produced, byte for byte (⛔ not a re-serialised payload).
   *  They are stored with the shard so a replay is a replay OF THE REPLY, not of the decoder. */
  rawText: string;
  /** Caller attempts this shard cost (`1` ⇔ the first answer decoded). */
  attempts: number;
  /** Launcher invocations (`0` ⇔ a replay's recorded answer). */
  invocations: number;
  /** Tokens the caller reported, or null when it reported none (⛔ never a fabricated 0). */
  actualTokens: number | null;
  /** THE REPAIR LINEAGE of the accepted attempt, or `null` when the shard was accepted on its own
   *  first-ask bytes. A non-null value means the accepted payload came from a REPAIRED prompt and the
   *  shard cache must store this lineage beside it (task gap-domain-history-corrective-retry-on-
   *  refusal): 「this shard needed a second, corrected ask」 is a reading about the producer, not
   *  something the payload can be read to discover. */
  repair: AnalyzerShardRepairLineage | null;
}

/** ONE shard through the SHARED async caller port, with a BOUNDED retry and a cancel boundary.
 *
 *  This is the single place a shard's answer is produced — a replay's recorded bytes and a
 *  production launcher's text take the same path, so 「attempts」, 「usage」, 「retry」 and
 *  「cancellation」 are read off the same loop instead of being re-implemented per adapter.
 *  A decoded answer is terminal: `answer-absent` is a NAMED refusal and is never retried (asking
 *  again for a recording that does not exist cannot produce one).
 */

/** The RUN's own execution controls, resolved ONCE per execution (⛔ never a private ceiling).
 *
 *  ── WHY THIS IS DERIVED, NOT A CONSTANT (2026-12-30 refutation C2/C3) ──────────────────────
 *  The analyzer shard loop used to carry its own ceiling (`MAX_ANALYZER_SHARD_ATTEMPTS = 2`) and no
 *  wall check at all, both of which contradict the SYNTHESIS PLAN the run was ACCEPTED under: a run
 *  prepared with `--model-retries 0` still asked the same shard twice, and one prepared with
 *  `--model-max-wall-ms 1` still ran to completion. 「已接受的保护」 must reach the shards the run is
 *  actually spent on, so both readings are read off `synthesis.limits`:
 *
 *  - `attemptsCap` = `retries + 1`. An ABSENT plan (a replay/legacy manifest — limits `null`) keeps
 *    the documented default, so the legacy `retries: 1` ⇒ 2 attempts behaviour is unchanged.
 *  - `maxWallMs` follows the claims path's identical convention: `0` = UNLIMITED, positive = this
 *    EXECUTION's wall budget. No declared plan ⇒ no declared budget ⇒ unlimited (⛔ never a hidden
 *    default the caller did not ask for). `startedAt` is this execution's clock, so a resumed
 *    execution is measured against its own work rather than wall it did not spend. */
function analyzerExecutionLimits(
  plan: SynthesisPlan,
  startedAt: number,
): { attemptsCap: number; wallBudget: { maxWallMs: number; startedAt: number } } {
  const limits = plan.limits ?? null;
  const retries = limits ? Math.max(0, Math.floor(limits.retries)) : DEFAULT_MODEL_LIMITS.retries;
  return {
    attemptsCap: retries + 1,
    wallBudget: { maxWallMs: limits ? Math.max(0, limits.maxWallMs) : 0, startedAt },
  };
}
const RETRYABLE_ANALYZER_TERMINALS = new Set(["THREW", "SCHEMA_INVALID", "PAYLOAD_NOT_JSON", "PAYLOAD_UNPARSEABLE", "SPAWN_ERROR", "TIMEOUT"]);
/** Terminals a second attempt cannot change: the host was never found, it refused the ARGV it was
 *  given, or the role/profile could not be resolved. Re-sending the identical argv would reproduce
 *  the identical rejection while adding a 「failed attempt」 that never cost a model call. */
const NON_RETRYABLE_ANALYZER_TERMINALS = new Set(["HOST_UNAVAILABLE", "HOST_REJECTED", "LAUNCHER_UNAVAILABLE", "PRODUCER_DRIFT"]);

async function answerAnalyzerShard(args: {
  /** The workspace root the RUN lives under — the attempt carrier is run-scoped. */
  root: string;
  /** The producer identity this attempt is made under (six cache axes). Recorded on the attempt so
   *  a rejected reply can be joined to the plan/model/prompt that produced it without the manifest. */
  identity: AnalyzerShardIdentity;
  adapter: AnalyzerAdapter;
  port: AnalyzerCall;
  shard: AnalyzerShardPlan;
  input: AnalyzerFrozenInput;
  cacheKey: string;
  /** The request THIS execution sends (built with the answers it already holds — a reduce prompt
   *  carries its map outputs, so it is not a function of the frozen input alone). */
  request: AnalyzerShardRequest;
  /** The answers this execution already has; handed to the codec with the same view the prompt was
   *  built from, so the reply is judged against the material it was asked about. */
  answers: ReadonlyMap<string, unknown>;
  checkCancel: () => void;
  now: () => Date;
  run: RunManifest;
  /** The RUN's DECLARED execution controls (`analyzerExecutionLimits`) — the attempt cap and the
   *  wall budget the run was accepted under, ⛔ never an analyzer-private ceiling. */
  limits: { attemptsCap: number; wallBudget: { maxWallMs: number; startedAt: number } };
  /** The ACCEPTED planner budget. A repaired prompt is LONGER than the shard's own bytes (the note is
   *  appended), so the approved envelope is re-checked on the request a repair would send: a repair
   *  that does not fit is refused by the SAME `request-envelope-exceeded` code, ⛔ never truncated. */
  budget: AnalyzerPlannerBudget;
  /** Called after EVERY recorded attempt (failed ones included), so the attempt's ledger record is
   *  on disk BEFORE the next attempt starts. A retry is a separate spend; a kill between the two
   *  must not erase the first. */
  onAttempt?: (reading: { attempts: number; invocations: number }) => void;
}): Promise<AnalyzerShardOutcome> {
  const request = args.request;
  let attempts = 0;
  let invocations = 0;
  let actualTokens: number | null = null;
  let sawUsage = false;
  let lastError: string | null = null;
  const attemptsCap = Math.max(1, Math.floor(args.limits.attemptsCap));
  // ── WHICH REQUEST THIS ATTEMPT SENDS, AND WHY (task gap-domain-history-corrective-retry-on-
  //    refusal) ──────────────────────────────────────────────────────────────────────────────────
  // The shard's OWN request is what attempt 1 sends, and what every non-repair attempt keeps
  // sending. A repair REPLACES the next request with the adapter's corrected one (its prompt carries
  // the validator's verdict back into the ask) and records the lineage on that attempt's ledger
  // record. `repairUsed` makes it 「at most ONE repair per shard」 regardless of how many retries the
  // run declared; a failed repair reverts the loop to today's blind re-ask.
  let activeRequest = args.request;
  let repairLineage: AnalyzerShardRepairLineage | null = null;
  let repairUsed = false;
  for (let attempt = 1; attempt <= attemptsCap; attempt += 1) {
    // A RETRY IS A BOUNDARY: a cancel arriving between attempts stops the shard before it re-asks.
    if (attempt > 1) args.checkCancel();
    /** The request THIS attempt sends (the shard's own, or the repaired one) and its lineage. */
    const attemptRequest = activeRequest;
    const attemptRepair = repairLineage;
    // ── THE RUN'S DECLARED WALL IS CHECKED BEFORE THE INVOCATION, NOT AFTER IT ────────────────
    // Same convention as the claims path (`report-model-call.ts`): `0` = unlimited; a positive
    // budget already spent is a NAMED failure that costs NO invocation. The failed attempt is
    // still LEDGERED (a wall refusal is a real execution fact, ⛔ not an absent attempt).
    const wallUsed = Date.now() - args.limits.wallBudget.startedAt;
    if (args.limits.wallBudget.maxWallMs > 0 && wallUsed > args.limits.wallBudget.maxWallMs) {
      const reason = `WALL_BUDGET_EXCEEDED: ${wallUsed}ms used of ${args.limits.wallBudget.maxWallMs}ms before shard ${JSON.stringify(args.shard.shardId)} (attempt ${attempt})`;
      if (!Array.isArray(args.run.modelCalls)) args.run.modelCalls = [];
      args.run.modelCalls.push({
        callId: `${args.shard.shardId}`,
        kind: "map",
        level: args.shard.level,
        job: REPORT_ANALYZER_SHARD_JOB,
        role: null,
        attempt,
        status: "failed",
        terminal: "WALL_BUDGET_EXCEEDED",
        inputKey: args.cacheKey,
        startedAt: args.now().toISOString(),
        endedAt: args.now().toISOString(),
        wallMs: 0,
        promptChars: attemptRequest.prompt.length,
        estimatedTokens: estimatePromptTokens(attemptRequest.prompt),
        actualTokens: null,
        servedModel: null,
        declaredModel: null,
        launcher: null,
        claims: 0,
        reason,
      });
      args.onAttempt?.({ attempts, invocations });
      throw new Error(reason);
    }
    const startedAt = args.now().toISOString();
    const started = Date.now();
    let answer: AnalyzerShardAnswer = {};
    let threw: string | null = null;
    try {
      answer = await args.port(attemptRequest);
    } catch (err) {
      threw = err instanceof Error ? err.message : String(err);
      answer = { text: null, terminal: "THREW" };
    }
    const terminal = typeof answer.terminal === "string" && answer.terminal !== "" ? answer.terminal : "ok";
    const reused = answer.reused === true;
    const attemptInvocations = reused
      ? 0
      : typeof answer.invocations === "number" && Number.isFinite(answer.invocations)
        ? Math.max(0, Math.trunc(answer.invocations))
        : args.adapter.transport.mode === "replay"
          ? 0
          : 1;
    const attemptAttempts = typeof answer.attempts === "number" && Number.isFinite(answer.attempts) ? Math.max(1, Math.trunc(answer.attempts)) : 1;
    const reported = answer.usage && typeof answer.usage.actualTokens === "number" && Number.isFinite(answer.usage.actualTokens)
      ? answer.usage.actualTokens
      : null;
    if (reported === null) {
      // 「没报」 is not 「0」: one unreported attempt makes the shard's actual reading unavailable.
      if (attemptInvocations > 0) sawUsage = true;
    } else {
      actualTokens = (actualTokens ?? 0) + Math.max(0, reported);
    }
    attempts += attemptAttempts;
    invocations += attemptInvocations;
    const servedModel = typeof answer.servedModel === "string" && answer.servedModel !== "" ? answer.servedModel : null;
    // The ATTEMPT'S OUTCOME is decided BEFORE it is recorded, so a decode refusal is a FAILED
    // attempt on the ledger — ⛔ not an "ok" invocation whose failure only shows up later.
    let failure: string | null = null;
    let failureCode: string | null = null;
    let decoded: ReturnType<AnalyzerAdapter["decode"]> | null = null;
    if (terminal !== "ok") {
      failureCode = threw !== null ? "THREW" : terminal;
      failure = threw !== null
        ? `model-call-failed: shard ${JSON.stringify(args.shard.shardId)}: the caller threw: ${threw}`
        : `model-call-terminal: shard ${JSON.stringify(args.shard.shardId)}: the caller reported terminal ${JSON.stringify(terminal)}${typeof answer.reason === "string" && answer.reason.trim() !== "" ? ` — ${answer.reason}` : ""}`;
    } else {
      decoded = args.adapter.decode(args.shard as unknown as AnalyzerShard, args.input, answer.text ?? null, { answers: args.answers });
      if (isAnalyzerRefusal(decoded)) {
        failureCode = decoded.code;
        failure = `${decoded.code}: ${decoded.subject}: ${decoded.reason}`;
      }
    }

    // The LEDGER is the existing per-attempt carrier (`RunManifest.modelCalls`). A replay's answer
    // records nothing here — it spent no invocation — while a real call (or a FAILED attempt) does.
    if (attemptInvocations > 0 || failure !== null) {
      const record: ModelCallRecord = {
        callId: `${args.shard.shardId}`,
        kind: "map",
        level: args.shard.level,
        job: REPORT_ANALYZER_SHARD_JOB,
        role: null,
        attempt,
        status: failure === null ? "ok" : "failed",
        terminal: threw === null ? (failureCode ?? "ok") : `THREW: ${threw.slice(0, 200)}`,
        inputKey: args.cacheKey,
        startedAt,
        endedAt: args.now().toISOString(),
        wallMs: Date.now() - started,
        promptChars: attemptRequest.prompt.length,
        estimatedTokens: estimatePromptTokens(attemptRequest.prompt),
        actualTokens: reported,
        servedModel,
        declaredModel: null,
        launcher: null,
        claims: 0,
        reason: failure,
        // THE REPAIR LINEAGE rides on the attempt that SPENT it (attempt 2 of a repaired shard), so
        // the ledger alone answers 「was this spend the shard's own ask or a correction of it」. A
        // first ask carries `null` — the absence is a reading (硬规则 6), never a default.
        repair: attemptRepair,
      };
      if (!Array.isArray(args.run.modelCalls)) args.run.modelCalls = [];
      args.run.modelCalls.push(record);
    }
    // ── THE RAW REPLY IS DURABLE FOR *EVERY* ATTEMPT, ACCEPTED OR NOT ────────────────────────
    // This is the Q8 repair. The shared shard cache keeps the bytes of an ACCEPTED answer; a
    // REJECTED one used to survive only as a sentence on the ledger, so 「模型到底回了什么」 was
    // unrecoverable and the format-vs-fact attribution could not be re-derived without paying for
    // another evaluation. The write happens HERE — after this attempt's outcome is fixed, before
    // the retry decision below can start the next attempt or throw out of the loop.
    // ⛔ Not a cache: `readAnalyzerShard` never reads this directory, so a refused reply cannot
    //    become a hit; `writeAnalyzerShard` (below) runs only on success.
    const rawText = typeof answer.text === "string" ? answer.text : null;
    const refusalRecord = decoded !== null && isAnalyzerRefusal(decoded)
      ? { code: decoded.code as string, subject: decoded.subject as string, reason: decoded.reason as string }
      : null;
    const attemptOutcome = failure === null
      ? "accepted"
      : threw !== null
        ? "threw"
        : terminal !== "ok"
          ? "terminal"
          : "refused";
    writeAnalyzerAttempt(args.root, {
      schema: ANALYZER_ATTEMPT_SCHEMA,
      runId: args.run.runId,
      shardId: args.shard.shardId,
      shardKind: args.shard.kind,
      level: args.shard.level,
      // WHICH EXECUTION (a resumed execution restarts the per-shard retry counter, so `attempt`
      // alone would collide with the dead execution's history — see `analyzer-attempts.ts`).
      execution: typeof args.run.executionAttempts === "number" && args.run.executionAttempts > 0 ? args.run.executionAttempts : 1,
      attempt,
      inputHash: args.input.inputHash,
      cacheKey: args.cacheKey,
      producer: {
        kind: args.identity.kind,
        schema: args.identity.schema,
        codecVersion: args.identity.codecVersion,
        promptVersion: args.identity.promptVersion,
        model: args.identity.model,
        planFingerprint: args.identity.planFingerprint,
      },
      transport: String(args.adapter.transport?.mode ?? "unknown"),
      outcome: attemptOutcome as AnalyzerAttemptRecord["outcome"],
      rawText,
      rawHash: rawText === null ? null : sha256Hex(rawText),
      rawChars: rawText === null ? null : rawText.length,
      rawAbsence: rawText !== null
        ? null
        : threw !== null
          ? `the caller threw before returning any text: ${threw.slice(0, 200)}`
          : `the caller reported terminal ${JSON.stringify(terminal)} with no text`,
      refusal: refusalRecord,
      terminal: threw !== null ? `THREW: ${threw.slice(0, 200)}` : terminal !== "ok" ? String(terminal) : null,
      usage: { invocations: attemptInvocations, actualTokens: reported, reported: reported !== null },
      startedAt,
      endedAt: args.now().toISOString(),
      recordedAt: args.now().toISOString(),
    });
    // PERSIST NOW, ⛔ not when the shard finally returns: the record is already on
    // `run.modelCalls`, and the next attempt is a SEPARATE spend. Writing only after the retry
    // loop left a killed run with `ledger=0` and no failed record, so the resumed run looked
    // cheaper than the work it had actually done (independent companion probe, mid-retry exit).
    args.onAttempt?.({ attempts, invocations });

    if (failure === null && decoded !== null && !isAnalyzerRefusal(decoded)) {
      return { payload: decoded.value.payload, digest: decoded.value.digest, rawText: String(answer.text ?? ""), attempts, invocations, actualTokens: sawUsage ? null : actualTokens, repair: attemptRepair };
    }
    lastError = failure;
    // `answer-absent` is TERMINAL: a replay cannot conjure a recording, and a model that returned no
    // text did not answer — asking again would be a second call, not a retry of a malformed one.
    if (failureCode === "answer-absent") throw new Error(lastError);
    // ── THE ONE CORRECTIVE RETRY (task gap-domain-history-corrective-retry-on-refusal) ──────────
    // Four conditions, ALL of them readings — never four independent defaults:
    //   ① the refusal's family is REPAIRABLE (`refusal-repair.ts`'s one table — an unlisted code is
    //     not repairable, so a code added later cannot silently acquire a corrective attempt);
    //   ② the transport is a REAL model (a replay's recorded bytes would decode identically, so a
    //     repair there would be a synthesized reading — ⛔ 「replay never repairs」);
    //   ③ the run's DECLARED budget still holds an attempt (`attempt < retries + 1`) — the repair
    //     spends the SAME budget the run already declared, ⛔ never a widened one;
    //   ④ this shard has not already spent its repair (at most ONE per shard, never a loop).
    // The adapter supplies the CONTENT; an adapter without the capability (the legacy v4 contract,
    // every replay) falls through to today's behaviour byte for byte.
    if (
      attempt < attemptsCap
      && isRepairableRefusal(failureCode)
      && !repairUsed
      && args.adapter.transport.mode === "model"
      && typeof args.adapter.repairRequest === "function"
      && decoded !== null
      && isAnalyzerRefusal(decoded)
    ) {
      const repaired = args.adapter.repairRequest({
        shard: args.shard as unknown as AnalyzerShard,
        input: args.input,
        context: { answers: args.answers },
        refusal: { code: String(decoded.code), subject: String(decoded.subject), reason: String(decoded.reason) },
        refusedAttempt: attempt,
        request: attemptRequest,
      });
      if (!isAnalyzerRefusal(repaired)) {
        // ⛔ The APPROVED ENVELOPE applies to the request that is ACTUALLY sent: the note makes the
        // prompt longer, so a repair that would exceed the accepted budget is refused BEFORE the
        // caller is invoked, by the same named code the first ask is held to.
        const repairEnvelope = requestEnvelopeProblem(analyzerRequestEnvelope(args.budget, repaired.value.request));
        if (repairEnvelope !== null) throw new Error(`${repairEnvelope.code}: ${repairEnvelope.subject}: ${repairEnvelope.reason}`);
        activeRequest = repaired.value.request;
        repairLineage = repaired.value.lineage;
        repairUsed = true;
        continue;
      }
      // A repair that could not be BUILT is not silently downgraded to 「no repair」: the attempt's
      // failure is already on the ledger, and the shard's next attempt is today's blind re-ask.
      // The reason stays in `lastError`'s prefix by being carried on the ledger record's own
      // `repair: null` asymmetry — see the arm in plugin/test/domain-history-corrective-retry.
    }
    // A transport terminal is retryable when it names a transport-class failure. A DECODE refusal is
    // retryable only on a model transport AND only for a FORM defect (`isBlindRetryableRefusal`): a
    // replayed shard's recorded bytes would decode identically, and a semantic refusal re-asked
    // byte-identically is a re-roll until it passes — the thing Plan 6f forbids one layer up. That
    // second condition is not a refinement: the Q8 run `rep-20261231T102225Z-52c050` spent 159,288
    // tokens on a second synthesis attempt whose request hash EQUALLED the first's.
    const retryable = failureCode === "THREW" || RETRYABLE_ANALYZER_TERMINALS.has(failureCode ?? "");
    const decodeRetryable = failureCode !== null
      && !retryable
      && !NON_RETRYABLE_ANALYZER_TERMINALS.has(failureCode)
      && args.adapter.transport.mode === "model"
      && isBlindRetryableRefusal(failureCode);
    // ONCE THE REPAIR IS SPENT, the shard goes back to its OWN request — but only a FORM defect is
    // sent again (`decodeRetryable` above). A spent `reference`/`fidelity` repair leaves no attempt
    // worth its cost: the same question was already asked twice with the same material.
    if (repairUsed) {
      activeRequest = args.request;
      repairLineage = null;
    }
    // The cap is the RUN's declared policy (`retries + 1`): with `--model-retries 0` the first
    // malformed answer is the shard's NAMED failure, ⛔ never a hidden second ask.
    if (attempt < attemptsCap && (retryable || decodeRetryable)) continue;
    throw new Error(lastError ?? "answer-absent: the shard was never answered");
  }
  throw new Error(lastError ?? "answer-absent: the shard was never answered");
}

async function executeAnalyzerRun(context: AnalyzerExecutionContext): Promise<ExecuteRunResult> {
  const { root, run, snapshot, domainSnapshot, now, begin, finish, checkCancel, options, startedAll } = context;
  const state = run.analyzer;
  // THIS EXECUTION's clock: the run's declared wall budget is measured against the work this
  // execution actually does (a resumed execution must not inherit wall it never spent).
  const executionStartedAt = Date.now();
  if (!state) {
    // Structurally unreachable (the branch is guarded by `run.analyzer?.kind`), but if a manifest is
    // edited on disk between the read and here, failing by NAME is the only honest answer.
    return finalise(root, run, "failed", { now, error: "analyzer-state-absent: the manifest named a non-default analyzer kind but carries no analyzer block", report: null, cancelled: false, usage: run.usage, startedAll });
  }
  // ── WHICH ANSWER CONTRACT *THIS EXECUTION* WOULD SPEAK (task
  //    gap-domain-history-compact-protocol-unreachable-on-run-path) ──────────────────────────────
  // The plan this run accepted was BUILT under a contract (every shard's `promptHash`, hence the
  // fingerprint, moves with it) and the acceptance RECORDED which one. ⛔ A request that disagrees
  // is a NAMED refusal BEFORE any host is probed or any caller is built — 「execute wins」 would
  // answer a v4-shaped plan with compact replies (or the reverse), i.e. store one contract's bytes
  // under the other's key. Absent ⇔ 「whatever was accepted」, the only coherent resume.
  const requestedProtocol = parseAnswerProtocol(options.answerProtocol, "answerProtocol");
  const recordedProtocol = recordedAnswerProtocol(state);
  if (requestedProtocol !== null && requestedProtocol !== recordedProtocol.protocol) {
    const reason = `this run's accepted plan was recorded under ${JSON.stringify(recordedProtocol.protocol)} (${recordedProtocol.basis === "recorded" ? "analyzer.answerProtocol" : "no answerProtocol field, and no run written before this axis existed can carry a compact plan"}), and this execution requests ${JSON.stringify(requestedProtocol)} — a run executes under ONE contract, because the accepted plan's shard hashes were built by it; re-file the run to change contracts`;
    run.analyzer = { ...state, refusal: { code: "answer-protocol-mismatch", reason } };
    return finalise(root, run, "failed", {
      now,
      error: `answer-protocol-mismatch: answerProtocol: ${reason}`,
      report: null,
      cancelled: false,
      usage: run.usage,
      startedAll,
    });
  }
  // ── THIS PROCESS MUST HAVE THE EXECUTABLE ADAPTER ─────────────────────────────────────────
  const frozenSource: AnalyzerFrozenSource = snapshot !== null ? snapshot : domainSnapshotFrozenSource(domainSnapshot!);
  // ── WHO WOULD ANSWER THIS RUN'S SHARDS *NOW* (task gap-domain-history-production-execution-binding)
  // The acceptance names a producer (the persisted binding). This execution resolves the producer the
  // workspace would REALLY launch — the same host resolution the call itself uses — and compares the
  // two BEFORE any caller is built. A configuration that changed between acceptance and execution
  // therefore cannot answer under the accepted identity (⛔ B's answers are never stored under A's
  // key). The ACCEPTED identity stays authoritative for the cache keys: this execution re-derives
  // the producer, ⛔ it does not mint a new acceptance.
  const observedBinding = resolveRunModelBinding({
    root,
    plan: run.synthesis ?? DETERMINISTIC_SYNTHESIS,
    explicit: options.modelBinding,
    probe: options.modelBindingProbe,
    hostArgv: options.hostArgv,
  });
  const acceptedIdentity = state.cacheIdentity && typeof state.cacheIdentity.model === "string" ? state.cacheIdentity.model : null;
  // The model axis keeps the pre-existing precedence (the ACCEPTED identity wins when it exists);
  // the contract axis is the RECORDED one, ⛔ never the caller's wish.
  const modelIdentityForFactory = observedBinding !== null
    ? (acceptedIdentity ?? analyzerModelIdentity(observedBinding))
    : acceptedIdentity;
  const bindingRunOptions: AnalyzerFactoryRunOptions = {
    ...(modelIdentityForFactory === null ? {} : { modelIdentity: modelIdentityForFactory }),
    answerProtocol: recordedProtocol.protocol,
  };
  // ── THIS PROCESS MUST HAVE THE EXECUTABLE ADAPTER, BOUND TO THIS RUN'S SOURCE ─────────────
  const resolved = resolveAnalyzerAdapterFor(options.analyzerAdapters ?? defaultAnalyzerAdapters(), state.kind, frozenSource, bindingRunOptions);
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
  // ── THE PERSISTED BINDING MUST ADDRESS THE PERSISTED CACHE IDENTITY ───────────────────────
  // Two carriers say the same thing (the binding and the cache identity's model axis). If a
  // manifest is edited so they disagree — or so a run that could NOT resolve a producer claims to be
  // cacheable — the acceptance is corrupt and may not be executed: ⛔ a forged/constant binding is a
  // NAMED nonpass, never a run that reuses whatever happens to sit in that slot.
  if (state.modelBinding) {
    const bindingIdentity = analyzerModelIdentity(state.modelBinding);
    if (acceptedIdentity !== null && acceptedIdentity !== bindingIdentity) {
      run.analyzer = {
        ...state,
        refusal: {
          code: "model-binding-inconsistent",
          reason: `the persisted binding addresses ${JSON.stringify(bindingIdentity)} but the cache identity's model axis reads ${JSON.stringify(acceptedIdentity)} — one producer, two readings, so nothing may be reused under either`,
        },
      };
      return finalise(root, run, "failed", {
        now,
        error: `model-binding-inconsistent: model-binding: ${run.analyzer.refusal.reason}`,
        report: null,
        cancelled: false,
        usage: run.usage,
        startedAll,
      });
    }
    if (state.modelBinding.cacheable === true && isUnresolvedModelIdentity(bindingIdentity)) {
      run.analyzer = {
        ...state,
        refusal: {
          code: "model-binding-inconsistent",
          reason: `the manifest marks this run cacheable but its binding is the NAMED unresolved identity ${JSON.stringify(bindingIdentity)} — an unresolved producer may not read or write the shared slot`,
        },
      };
      return finalise(root, run, "failed", {
        now,
        error: `model-binding-inconsistent: model-binding: ${run.analyzer.refusal.reason}`,
        report: null,
        cancelled: false,
        usage: run.usage,
        startedAll,
      });
    }
  }
  // ── THE PRODUCER DRIFT REFUSAL ────────────────────────────────────────────────────────────
  // Only when the acceptance NAMED a producer (a manifest written before this reading existed
  // carries none, and 「nothing was recorded」 is not 「they agree」 — 硬规则 6).
  const drift = bindingDriftProblem(state.modelBinding ?? null, observedBinding);
  if (drift !== null) {
    run.analyzer = { ...state, refusal: { code: drift.code, reason: drift.reason } };
    return finalise(root, run, "failed", {
      now,
      error: `${drift.code}: ${drift.subject}: ${drift.reason}`,
      report: null,
      cancelled: false,
      usage: run.usage,
      startedAll,
    });
  }
  // ── THE WHOLE-RUN COUNTERS, CARRIED ACROSS EXECUTIONS ────────────────────────────────────
  // A recovery execution answers ONLY the shards the interrupted one left, so its own counters
  // describe a FRAGMENT. Reporting that fragment as the run's total publishes a run that durably
  // spent two calls as one (independent refutation case B: after a real process exit following the
  // first durable shard, `progress.modelCalls`/`analysis.modelCalls` read 1 while the ledger held
  // 2). The prior execution's counts are on the manifest, so the resume starts FROM them — the
  // values are captured here, BEFORE the block is rewritten, and carried into every later write.
  // ⛔ This is not 「把恢复后的一段读数冒充总量」: the resumed execution's OWN work stays visible as
  // this execution's counters, and the new/reused split is never relabeled as fresh invocations.
  const priorInvocations = context.resuming ? Math.max(0, Math.trunc(state.shards?.invocations ?? 0)) : 0;
  const priorAttempts = context.resuming ? Math.max(0, Math.trunc(state.shards?.attempts ?? 0)) : 0;
  // ── MAY THIS EXECUTION USE THE SHARD CACHE AT ALL? ───────────────────────────────────────
  // The ACCEPTANCE's own reading wins (it was minted with the identity the keys address); a legacy
  // manifest that carried none falls back to what this execution resolved. A replay always may: its
  // recording IS its producer.
  const cacheable = state.cacheability
    ? state.cacheability.cacheable === true
    : runIsCacheable(adapter, observedBinding);

  // ── WHICH FRESHLY-READ INPUT, AND THE SHARED CALLER PORT (cases A + B) ───────────────────
  // The source is the artifact the run ACCEPTED (`accepted.source`), never a guess: the Q2 snapshot
  // route feeds the approved manifest + authority/selection/coverage; the legacy route feeds the
  // legacy snapshot. `frozenSource` was built ABOVE, because a per-run generator is bound from it.
  // The port is `ExecuteRunOptions.call` (the EXISTING seam) when the caller supplied one, else the
  // adapter's own caller, else — for a MODEL-transport adapter that carries none — the production
  // launcher this module builds from the configured role. There is no fourth, analyzer-only port.
  const injectedPort: AnalyzerCall | null = typeof options.call === "function"
    ? async (request: AnalyzerShardRequest) => {
        // ⛔ ONE SEAM: the analyzer's port request is carried through the EXISTING `ModelCall`
        // shape. `id` is the shard's recording/cache identity (`<inputHash>:<shardId>`), so the
        // caller can still address exactly one shard; the claims-only fields describe a non-claims
        // shard honestly (no units, and the answer's `text` — not `claims` — is read back).
        const answer = await options.call!({ kind: "map", id: request.id, prompt: request.prompt, maxOutputTokens: request.maxOutputTokens, units: [] });
        return {
          text: typeof answer.text === "string" ? answer.text : null,
          usage: answer.usage ?? null,
          attempts: answer.attempts,
          invocations: answer.invocations,
          reused: answer.reused,
          servedModel: answer.servedModel ?? null,
          terminal: answer.terminal ?? "ok",
        };
      }
    : null;
  // ── THE PRODUCTION CALLER OF A MODEL-TRANSPORT ANALYZER (the shipping generation path) ────
  // An adapter registered as a GENERATOR (the task-only domain analysis) carries no caller of its
  // own: this process supplies the configured role's launcher through the SAME transport the claims
  // report uses. ⛔ An injected seam always WINS (a fake/recorded caller therefore makes zero live
  // calls), and a host that cannot be resolved becomes a NAMED terminal — never an empty report.
  const probeHost = (): { argv: string[] | null; reason: string | null } =>
    options.hostArgv !== undefined
      ? { argv: options.hostArgv, reason: options.hostArgv === null ? "the report model host is not available (explicit null)" : null }
      : resolveReportModelHostArgv();
  let port: AnalyzerCall | null = injectedPort ?? adapter.call;
  // ── AN EXPLICIT ZERO-MODEL RUN NEVER LAUNCHES A DOMAIN SYNTHESIS (2026-12-30 refutation C1) ──
  // `--no-model-synthesis` freezes `synthesis = deterministic` into the manifest — the carrier that
  // tells every reader this run spent no model call. A model-transport analyzer has no deterministic
  // generator (its body is the model's OWN reading of the frozen corpus), so executing it under that
  // manifest would either launch 3 paid calls (what the refutation measured: `phase=succeeded`,
  // `progressCalls=3` behind `source=deterministic`) or record a synthesis it did not declare.
  // ⇒ A NAMED refusal BEFORE any caller is built or invoked. ⛔ Not a silent zero-model run, and ⛔
  // not a loosened plan: the caller who wants the synthesis asks for it with `--model <ns>`.
  // An INJECTED caller (`options.call`) is an explicit seam that already declares model intent — the
  // claims path reads it the same way (`wantModel = Boolean(options.call) || source === "model"`).
  if (port === null && adapter.transport.mode === "model") {
    const plan: SynthesisPlan = run.synthesis ?? DETERMINISTIC_SYNTHESIS;
    if (plan.source !== "model") {
      return finalise(root, run, "failed", {
        now,
        error: `deterministic-synthesis-unavailable: ${state.kind}: this run was accepted with a ${JSON.stringify(plan.source)} synthesis plan (zero model calls), but the ${state.kind} analyzer has no deterministic generator — its body exists only as model answers. Refusing BEFORE any caller invocation (⛔ no launch behind a deterministic manifest); prepare the run with --model <namespace> to ask for the synthesis.`,
        report: null,
        cancelled: false,
        usage: run.usage,
        startedAll,
      });
    }
  }
  // (The production caller is built lazily below, inside the guarded block, so a run that never
  // reaches a shard never resolves a host.)
  try {
    checkCancel();
    if (port === null && adapter.transport.mode === "model") {
      const host = probeHost();
      // ── THE RUN'S OWN CONFIGURATION REACHES THE SHARDS, ⛔ NEVER A PRIVATE CEILING ─────────────
      // `role` and `limits` are the SAME two values the claims path hands its adapter
      // (`synthesisPlan.role` with the job's own role as the declared fallback, and the plan's
      // limits) — so an analyzer shard and a claims shard of one workspace are launched through the
      // same profile with the same turn/timeout bounds. `options.spawn` is threaded through too, so
      // a caller that injects the transport seam injects it for BOTH families.
      const plan: SynthesisPlan = run.synthesis ?? DETERMINISTIC_SYNTHESIS;
      port = createAnalyzerModelCall({
        root,
        hostArgv: host.argv,
        hostUnavailableReason: host.reason,
        role: plan.role ?? REPORT_SYNTHESIZER_ROLE,
        ...(plan.limits ? { limits: plan.limits } : {}),
        ...(options.spawn !== undefined ? { spawn: options.spawn } : {}),
        cancelCheck: () => { checkCancel(); return false; },
        now,
        // The producer the run was ACCEPTED under: the host's report of the launcher/model it really
        // used is compared against it, so an answer from a different configuration is refused by
        // name (PRODUCER_DRIFT) rather than carried back as this run's reading.
        expectedBinding: state.modelBinding ?? persistedModelBinding(observedBinding),
      });
    }
    if (port === null) throw new Error("caller-absent: this adapter carries no async caller and the execution supplied none — a shard is never answered out of the adapter's own state");
    const freezeAttempt = begin("freeze");
    finish("freeze", freezeAttempt, phaseTokens("none", null, null, "the frozen snapshot is read back; no model call"), `snapshot ${frozenSource.snapshotId} froze ${frozenSource.tasks.length} task(s) (${snapshot !== null ? "legacy-snapshot" : "domain-snapshot"})`);
    if (options.failAt === "freeze") throw new Error("injected failure at freeze (test seam)");

    checkCancel();
    const scanAttempt = begin("scan");
    const frozen = adapter.buildFrozenInput(frozenSource);
    if (isAnalyzerRefusal(frozen)) throw new Error(`${frozen.code}: ${frozen.subject}: ${frozen.reason}`);
    const acceptedPlan = state.plan;
    if (!acceptedPlan || !Array.isArray(acceptedPlan.shards)) {
      throw new Error(`plan-absent: this ${state.kind} run carries no accepted plan — a corpus may not be re-planned in place, so a run without its frozen plan must be filed anew`);
    }
    // ⛔ The ACCEPTED BUDGET, not a fresh default: re-planning under the default was how an approved
    // 12000/2000 plan silently became 60000/8000 (case B).
    const recomputed = adapter.plan(frozen.value, acceptedPlan.budget);
    if (isAnalyzerRefusal(recomputed)) throw new Error(`${recomputed.code}: ${recomputed.subject}: ${recomputed.reason}`);
    if (acceptedPlan.fingerprint !== recomputed.value.fingerprint) {
      throw new Error(
        `plan-fingerprint-mismatch: the accepted plan (${acceptedPlan.fingerprint.slice(0, 16)}…) does not re-derive from the frozen input (${recomputed.value.fingerprint.slice(0, 16)}…) under its own accepted budget — the persisted plan and the corpus disagree, so neither may be executed against the other`,
      );
    }
    const planned: AnalyzerPlan = recomputed.value;
    run.analyzer = {
      ...state,
      frozenInput: {
        inputHash: frozen.value.inputHash,
        observedThrough: frozen.value.observedThrough,
        rows: frozen.value.rows,
        source: snapshot !== null ? "legacy-snapshot" : "domain-snapshot",
        manifestHash: snapshot !== null ? null : (domainSnapshot?.manifestHash ?? null),
      },
      plan: { fingerprint: planned.fingerprint, budget: planned.budget, estimatedTokens: planned.estimatedTokens, shards: planned.shards },
      cacheIdentity: analyzerCacheIdentityFor(adapter, planned.fingerprint, observedBinding ?? state.modelBinding ?? null),
      // The ACCEPTANCE's own producer reading is kept (it is what the cache keys were minted
      // under); a legacy manifest that carried none is filled from THIS execution's resolution so a
      // later reader is not left with 「nothing was recorded」 for a run that did record it.
      modelBinding: state.modelBinding ?? persistedModelBinding(observedBinding),
      cacheability: state.cacheability ?? {
        cacheable,
        reason: cacheable ? null : `${observedBinding?.code ?? "binding-not-supplied"}: no producer was resolved for this run, so its shard identity would be shared — the cache is not used`,
      },
      // `replayed`/`reused` describe THIS execution (an interrupted run's already-answered shards
      // come back as `reused`, ⛔ never as replays), while `attempts`/`invocations` are WHOLE-RUN
      // readings and therefore start from the interrupted execution's counts.
      shards: {
        planned: planned.shards.length,
        replayed: 0,
        reused: 0,
        ...(adapter.transport.mode === "model" ? { attempts: priorAttempts, invocations: priorInvocations } : {}),
      },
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
    const identityBase = state.cacheIdentity ?? analyzerCacheIdentityFor(adapter, planned.fingerprint, observedBinding);
    const answers = new Map<string, unknown>();
    let replayed = 0;
    let reused = 0;
    let attempts = 0;
    let invocations = 0;
    const usage = { tokens: 0 as number | null, unavailable: false };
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
      // ── THE REQUEST IS BUILT FROM WHAT THIS EXECUTION ALREADY HOLDS ──────────────────────
      // A REDUCE prompt carries its map outputs, so the prompt — and therefore the cache axis —
      // is a function of the answers, not of the frozen input alone. The key uses the prompt bytes
      // ACTUALLY SENT (`sha256(request.prompt)`): keying by the PLAN's estimate would let a changed
      // map answer reuse a stale reduce shard, which is exactly the MAP→reduce dependency S2 asks
      // for, silently broken.
      const request = adapter.requestFor(shard as unknown as AnalyzerShard, frozen.value, { answers });
      // ── THE APPROVED ENVELOPE, ON THE REQUEST THAT IS ACTUALLY SENT ──────────────────────
      // `plan()` measured this shard against a prompt built with NO answers (the null-answer
      // template). Now the answers exist and the request carries them, so the request — not the
      // plan — is what must fit the ACCEPTED `contextTokens`. Measured defect this closes: the
      // global shard was planned at 3380 input tokens, asked at 8973, and its 3812-token output
      // reservation made the real request 12785 inside an accepted 11436 — dispatched anyway, and
      // the report published. ⛔ A refusal BEFORE the caller is invoked, never a truncation and
      // never a silent re-plan; the shards already answered keep their bytes and their usage.
      const envelopeProblem = requestEnvelopeProblem(analyzerRequestEnvelope(planned.budget, request));
      if (envelopeProblem !== null) {
        run.analyzer = { ...run.analyzer!, refusal: { code: envelopeProblem.code, reason: envelopeProblem.reason } };
        throw new Error(`${envelopeProblem.code}: ${envelopeProblem.subject}: ${envelopeProblem.reason}`);
      }
      const key = analyzerShardCacheKey(identity, { shardId: shard.shardId, promptHash: sha256Hex(request.prompt) });
      // ── AN UNRESOLVED PRODUCER MAY NOT TOUCH THE SHARD CACHE (task ...execution-binding) ──
      // Its model axis would be the same string for every other unresolved producer, so a hit could
      // be another producer's answer and a write would poison that shared slot. The run says so on
      // the manifest (`analyzer.cacheability`) instead of silently reusing or overwriting.
      const cached = cacheable
        ? readAnalyzerShard(root, identity, key)
        : { state: "absent" as const, record: null, reason: null };
      if (cached.state === "unreadable") {
        // ⛔ Never a silent miss: a corrupt cache entry must stay visible instead of being
        // overwritten by the next answer (that would erase the evidence of the corruption).
        throw new Error(`cache-unreadable: shard ${JSON.stringify(shard.shardId)}: ${cached.reason}`);
      }
      if (cached.state === "ok" && cached.record) {
        // ── A REPAIRED ACCEPTANCE MUST REBUILD, OR IT IS NOT A HIT (task
        //    gap-domain-history-corrective-retry-on-refusal) ──────────────────────────────────────
        // The payload of a repaired shard was produced by a prompt the shard's own first ask does
        // not contain. Serving it is only honest if the repair PROMPT can be rebuilt from the stored
        // lineage with the SAME adapter that built it and re-hash to the same bytes — `readAnalyzerShard`
        // already refused a lineage whose shape cannot be read; this is the re-derivation itself.
        // ⛔ A lineage that no longer rebuilds (the codec/catalog moved, the refusal is no longer
        // repairable, the adapter lost the capability) is a NAMED refusal — never a silent hit
        // (硬规则 3b).
        const storedRepair = cached.record.repair ?? null;
        if (storedRepair !== null) {
          const rebuilt = typeof adapter.repairRequest === "function"
            ? adapter.repairRequest({
                shard: shard as unknown as AnalyzerShard,
                input: frozen.value,
                context: { answers },
                refusal: storedRepair.refusal,
                refusedAttempt: storedRepair.refusedAttempt,
                request,
              })
            : null;
          const problem = rebuilt === null
            ? `the ${adapter.kind} adapter in this process carries no repairRequest capability, so the stored repair prompt cannot be rebuilt`
            : isAnalyzerRefusal(rebuilt)
              ? `the repair lineage does not rebuild: ${rebuilt.code}: ${rebuilt.reason}`
              : rebuilt.value.lineage.promptHash !== storedRepair.promptHash
                ? `the rebuilt repair prompt hashes ${rebuilt.value.lineage.promptHash.slice(0, 12)}… but the stored lineage records ${String(storedRepair.promptHash).slice(0, 12)}… — the repaired prompt this payload came from can no longer be rebuilt`
                : rebuilt.value.lineage.noteHash !== storedRepair.noteHash
                  ? `the rebuilt repair note hashes ${rebuilt.value.lineage.noteHash.slice(0, 12)}… but the stored lineage records ${String(storedRepair.noteHash).slice(0, 12)}…`
                  : null;
          if (problem !== null) {
            throw new Error(`repair-lineage-unrebuildable: shard ${JSON.stringify(shard.shardId)}: ${problem} — a cached answer whose lineage no longer rebuilds is ⛔ never served as this run's reading`);
          }
        }
        answers.set(shard.shardId, cached.record.payload);
        reused += 1;
      } else {
        // THE SHARED ASYNC CALLER PORT — awaited, with bounded retries and a cancel boundary. The
        // adapter decodes the RETURNED TEXT; it never answers out of its own state (case A).
        const attemptsBeforeShard = attempts;
        const invocationsBeforeShard = invocations;
        const outcome = await answerAnalyzerShard({
          root,
          identity,
          adapter,
          port,
          shard,
          input: frozen.value,
          cacheKey: key,
          request,
          answers,
          checkCancel,
          now,
          run,
          // The RUN'S OWN controls (accepted `synthesis.limits`): attempt cap and wall budget.
          limits: analyzerExecutionLimits(run.synthesis ?? DETERMINISTIC_SYNTHESIS, executionStartedAt),
          // The ACCEPTED budget, so a repaired prompt is held to the envelope the run was accepted
          // under (the note makes the request longer — ⛔ never an unchecked second ask).
          budget: planned.budget,
          // ── EVERY ATTEMPT IS DURABLE BEFORE THE NEXT ONE STARTS ────────────────────────────
          // A retry used to be written only when the shard RETURNED, so a process that died
          // between a failed attempt and its retry left `ledger=0` on disk and the failed attempt
          // vanished — the run then looked like it had made fewer (and cheaper) calls than it did.
          // The record is pushed onto `run.modelCalls` before this callback, so persisting here is
          // what makes 「已花掉的调用」 survive a kill, failed attempts included.
          onAttempt: (shardReading) => {
            attempts = attemptsBeforeShard + shardReading.attempts;
            invocations = invocationsBeforeShard + shardReading.invocations;
            run.progress.modelCalls = priorInvocations + invocations;
            if (adapter.transport.mode === "model") {
              run.analyzer = {
                ...run.analyzer!,
                shards: { ...run.analyzer!.shards, attempts: priorAttempts + attempts, invocations: priorInvocations + invocations },
              };
            }
            writeRun(root, run);
          },
        });
        answers.set(shard.shardId, outcome.payload);
        // ABSOLUTE, not additive: `onAttempt` already advanced these to
        // `before + shardReading` on every recorded attempt, and `outcome` carries the SAME
        // shard-local totals — adding them again would count each call twice.
        attempts = attemptsBeforeShard + outcome.attempts;
        invocations = invocationsBeforeShard + outcome.invocations;
        if (outcome.actualTokens === null) usage.unavailable = true;
        else usage.tokens = (usage.tokens ?? 0) + outcome.actualTokens;
        // ⛔ The write half of the cacheability rule: an unresolved producer's answer may not be
        // stored in the slot every unresolved producer shares (see `analyzer.cacheability`).
        if (cacheable) writeAnalyzerShard(root, {
          schema: ANALYZER_SHARD_SCHEMA,
          key,
          identity,
          shardId: shard.shardId,
          shardKind: shard.kind,
          level: shard.level,
          payload: outcome.payload,
          digest: outcome.digest,
          // THE COMPLETE RAW REPLY, byte for byte (S4): the payload is the DECODER's reading, and a
          // replay must be able to re-run the decoder over the original bytes — including the bytes
          // a decoder change might read differently. A shard store that kept only the payload would
          // make 「逐字节重放」 a claim about the fixture, not about the run.
          rawText: outcome.rawText,
          // THE REPAIR LINEAGE of a repaired acceptance. ABSENT when the answer came from the
          // shard's own first ask (硬规则 6: absence is 「no repair happened」, ⛔ not a default
          // value), and stored UNDER THE SAME KEY the shard is asked under: the key's prompt hash
          // is the FIRST-ASK prompt, which is what a later run sends before it is refused — so a
          // repaired shard stays a cache hit, and the lineage is what lets that hit be REBUILT and
          // checked instead of trusted.
          ...(outcome.repair === null ? {} : { repair: outcome.repair }),
          recordedAt: now().toISOString(),
        });
        if (adapter.transport.mode === "replay") replayed += 1;
      }
      // Persist the shard reading as it happens: a kill mid-map leaves the shards it answered, which
      // is exactly what the recovery execution reuses (and what `replayed` then honestly drops to 0).
      run.analyzer = {
        ...run.analyzer!,
        shards: {
          planned: planned.shards.length,
          replayed,
          reused,
          // The attempt/invocation readings are MODEL-transport readings only: a replay's answers
          // are not caller attempts, and adding them here would make 「重放」 read as 「调用」.
          // Both are WHOLE-RUN totals (prior executions + this one), so a durable write mid-recovery
          // never shrinks a count the earlier execution had already recorded.
          ...(adapter.transport.mode === "model" ? { attempts: priorAttempts + attempts, invocations: priorInvocations + invocations } : {}),
        },
      };
      run.progress.reusedShards = reused;
      run.progress.modelCalls = priorInvocations + invocations;
      writeRun(root, run);
    }
    const callCount = priorInvocations + invocations;
    finish(
      "map",
      mapAttempt,
      callCount > 0
        ? phaseTokens("model", planned.estimatedTokens, usage.unavailable ? null : usage.tokens, `the shared async caller port answered the shards (${invocations} invocation(s), ${attempts} attempt(s)); actual usage ${usage.unavailable ? "unavailable" : `${usage.tokens}`}`)
        : phaseTokens("none", planned.estimatedTokens, null, "the analyzer's codec answered every shard from recorded responses; zero model calls"),
      `${planned.shards.length} shard(s): replayed=${replayed} reused=${reused}${adapter.transport.mode === "model" ? ` attempts=${attempts} invocations=${invocations}` : ""}`,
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
      workspaceScope: frozenSource.workspaceScope,
      analysisId,
      runId: run.runId,
      sourceHash: frozen.value.inputHash,
      observedThrough: frozen.value.observedThrough,
      generatedAt: now().toISOString(),
      // A MODEL transport's invocations are the document's own `analysis.modelCalls` (the contract
      // refuses `synthesis:"none"` with a non-zero count, so these two readings are one statement).
      modelCalls: callCount,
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
    if (typeof frozenSource.workspaceScope !== "string" || frozenSource.workspaceScope === "") eligibilityReasons.push("the report carries no workspace scope");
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
    // USAGE IS THE TRANSPORT'S OWN READING (case A): a model transport reports what its caller
    // answered (tokens, or unavailable — ⛔ never a fabricated 0); a replay spent no invocation, so
    // it carries no actual reading at all. The two are never the same statement.
    run.usage = callCount > 0
      ? analyzerLedgerUsage(run, { estimated: planned.estimatedTokens, invocations: callCount, attempts: priorAttempts + attempts })
      : tokenReading({ actual: null, estimated: planned.estimatedTokens, reason: `the ${state.kind} shards were answered from recorded responses (${replayed} replayed, ${reused} reused); no model was invoked, so no usage exists` });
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
      // A cancel stops the RUN, not the accounting: every attempt it spent is already on the ledger,
      // so the terminal reading is that durable cost (case A / usage-after-cancel).
      return finalise(root, run, "cancelled", { now, error: null, report: null, cancelled: true, usage: analyzerRunUsageFromManifest(run), startedAll, note: err instanceof ReportCancelled ? message : "cancellation was observed between analyzer shards" });
    }
    return finalise(root, run, "failed", { now, error: message, report: null, cancelled: false, usage: analyzerRunUsageFromManifest(run), startedAll });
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
): Promise<ExecuteRunResult & { snapshot: FrozenSnapshot | DomainHistorySnapshot }> {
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
