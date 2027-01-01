// semantic/domain-history/analyzer.ts — THE ANALYZER SEAM of the ONE report runtime
// (GOAL-932 / AC-1103; task gap-domain-history-shared-report-runtime, Plan 1).
//
// ── WHAT THIS IS ──────────────────────────────────────────────────────────────────────────────
// There is ONE report runtime (`report/report-service.ts`): it owns the durable run, the phases,
// cancellation, recovery, the shard cache, publication and the pointer. This module is the BOUNDED
// seam through which an analyzer plugs into that runtime — it is ⛔ NOT a second driver, a second
// model host, a retry loop or a store:
//
//   FROZEN INPUT   `buildFrozenInput(source)` → the input address a plan is accepted for;
//   PLAN           `plan(input, budget)`       → the frozen shards + budgets (persisted BEFORE
//                                                a start returns, so a detached child runs the
//                                                SAME plan the caller accepted);
//   CODEC          `promptFor` / `decode`      → the prompt bytes and the answer shape;
//   ASSEMBLE       `assemble(input, plan, answers)` → the deterministic reduce (⛔ never a model);
//   STAMP          `stamp(body, identity)`     → the report's own identity (scope, run, hashes);
//   VALIDATE       `validate(report)`          → the contract's OWN validator, never a second one.
//
// ── THE SHARDS GO THROUGH ONE AWAITED PORT ───────────────────────────────────────────────────
// `call` is the adapter's own caller and `ExecuteRunOptions.call` the caller-injected one; the
// RUNTIME owns the attempt loop, the bounded retry, the usage reading and the cancel boundary, and
// the codec decodes the RETURNED TEXT synchronously. A replay's caller answers with recorded bytes
// and `invocations: 0`; a `model` transport answers with the caller's own attempts/usage. ⛔ An
// adapter never answers out of its own state.
//
// ── WHAT SHIPS, AND WHAT DELIBERATELY DOES NOT ───────────────────────────────────────────────
// This module ships the GENERIC seam (registry + refusal vocabulary + the frozen-input/plan/codec
// vocabulary) and a REFERENCE DOMAIN ADAPTER that answers from RECORDED responses
// (`createDomainReplayAnalyzer`). ⛔ It does not ship a domain generator: the replay adapter is
// constructed by a caller who HAS recorded answers (a test, a drill, the runtime checker), and the
// SHIPPING registry carries only the legacy claims analyzer. So 「合同可用」 still cannot be read as
// 「生成器可用」: `quay report capabilities` is unchanged, and `report run --kind domain-history`
// against the shipping registry is a named `unimplemented-kind` refusal — never an empty report.
//
// ── REFUSALS ARE NAMED (硬规则 3b) ────────────────────────────────────────────────────────────
//   unknown-kind          the kind is not in the contract's ANALYSIS_KINDS at all
//   unregistered-kind     a contract kind NOTHING registered in this runtime
//   unimplemented-kind    registered, but its `implementation` is not executable by this runtime
//   malformed-registration / duplicate-registration
//   input-unreadable / plan-unbuildable
//   answer-absent         the replay adapter has NO recorded answer for this frozen input + shard
//   answer-invalid        a recorded answer does not satisfy this adapter's own codec
// ⛔ None of them is a boolean, and none of them is an empty successful report.

import {
  ANALYSIS_KINDS,
  DEFAULT_ANALYSIS_KIND,
  DOMAIN_HISTORY_CONTRACT_VERSION,
  DOMAIN_HISTORY_PRODUCER_VERSION,
  DOMAIN_HISTORY_SCHEMA,
  SOURCE_STATES,
  canonicalJson,
  computeReportHash,
  domainReportIdFor,
  validateDomainReport,
  type AnalysisKind,
  type DomainHistoryReport,
  type ValidationIssue,
} from "./contract.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
// ⛔ This module imports NOTHING from `snapshot.ts` (it is PRIMITIVES; `snapshot.ts` is DERIVE).
// `domainSnapshotFrozenSource` — the one function here that had to read a `DomainHistorySnapshot` —
// lives in `snapshot.ts` instead, so this layer keeps pointing only at `contract.ts`.
// `packages/quay/test/domain-history-layering.test.mjs` L2 is the executable form of that claim.
// The ONE plain-object narrowing (kernel leaf). A private copy in this module was caught by
// `packages/quay/test/kernel-record-narrow.test.mjs` (arm ①b): the leaf is the only home.
import { isPlainRecord } from "../../kernel/plain-record.ts";

// ── the seam's persisted vocabulary (mirrors `report/run-store/types.ts` structurally) ────────
// The run-store OWNS the persisted shapes; this module declares the structural subset it produces,
// so the semantic slice never imports the report layer (the dependency direction is one-way:
// report → semantic/domain-history, never the reverse).

export interface AnalyzerFrozenInput {
  /** sha256 over the frozen rows + the snapshot identity. */
  inputHash: string;
  observedThrough: string | null;
  rows: Array<{ source: string; state: string; hash: string | null; records: number | null }>;
}

export interface AnalyzerPlannerBudget {
  contextTokens: number;
  outputReserveTokens: number;
  callOverheadTokens: number;
  unitOverheadTokens: number;
}

export interface AnalyzerShard {
  shardId: string;
  kind: "map" | "reduce";
  level: number;
  inputHash: string;
  promptHash: string;
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
}

export interface AnalyzerPlan {
  fingerprint: string;
  budget: AnalyzerPlannerBudget;
  estimatedTokens: number;
  shards: AnalyzerShard[];
}

export type AnalyzerImplementation = "legacy-claims" | "replay" | "model";

/** HOW a shard's answer is carried (a closed three-value vocabulary, ⛔ never a boolean):
 *   `none`   — the legacy claims pipeline answers through its own map/reduce, not this seam;
 *   `replay` — a RECORDED answer is decoded: zero model invocations (`invocations:0`);
 *   `model`  — a production-shaped caller port is awaited (the shared attempt/retry/usage path).
 *  The distinction is persisted and gates the usage reading: a replay is NOT a model invocation. */
export type AnalyzerTransportMode = "none" | "replay" | "model";

export type AnalyzerRefusalCode =
  | "unknown-kind"
  | "unregistered-kind"
  | "unimplemented-kind"
  | "malformed-registration"
  | "duplicate-registration"
  | "input-unreadable"
  | "plan-unbuildable"
  // ── THE APPROVED ENVELOPE, CHECKED ON THE REQUEST THAT IS ACTUALLY SENT ────────────────────
  // A plan's `estimatedInputTokens` for a shard whose prompt DEPENDS on answers not yet written is
  // an estimate over a NULL-answer template. When the answers arrive the real request can exceed
  // the accepted `contextTokens` — the boundary where 「a budget was accepted」 stopped being
  // 「a budget was executed」. This code is that reading, BEFORE the caller is invoked.
  | "request-envelope-exceeded"
  | "answer-absent"
  | "answer-invalid"
  | "caller-absent"
  // ── the ACCEPTED HANDOFF (case B). Each refusal is a different reading of 「the approved
  //    artifact/plan/reference you handed over does not authorise this run」, never one merged
  //    "invalid handoff".
  | "handoff-kind-mismatch"
  | "handoff-malformed"
  | "handoff-invalid"
  | "handoff-workspace-mismatch"
  | "handoff-plan-unbound"
  | "handoff-plan-mismatch"
  | "handoff-reference-mismatch"
  | "handoff-protection-mismatch"
  | "accepted-source-drift"
  // ── THE TASK/THEME DOMAIN CODEC (AC-1104; `task-codec.ts`). Each code is a DIFFERENT reading of
  //    「这条回复不能当读数」: a cut-off reply, a reply about another shard, a reply built on other
  //    material, a citation that does not resolve, a claim that the analysis could not have made.
  //    ⛔ None of them is a boolean and none of them degrades into an empty, successful payload.
  | "snapshot-invalid"
  | "snapshot-not-evaluated"
  | "unit-not-planned"
  // ── A REGISTERED GENERATOR THAT IS BOUND PER RUN. `source-required` is a DIFFERENT reading from
  //    `unregistered-kind`: the generator exists and is registered, but it binds its corpus to the
  //    run's APPROVED artifact, so a resolution that names no artifact cannot produce an adapter.
  | "source-required"
  | "answer-raw-reply-lost"
  | "answer-not-an-object"
  | "answer-relation-drift"
  | "answer-malformed-json"
  | "answer-truncated"
  | "answer-wrong-shard"
  | "answer-corpus-drift"
  | "answer-incomplete-unit"
  | "answer-unknown-task"
  | "answer-unknown-unit"
  | "answer-missing-ref"
  | "answer-unresolved-ref"
  | "answer-cross-scope-ref"
  | "answer-unsafe-locator"
  | "answer-excerpt-mismatch"
  // ── A CITATION OF A SECTION THE PROMPT ONLY SHOWED AS A PREFIX (task
  //    gap-domain-history-truncated-citation-must-declare-prefix) ──────────────────────────────────
  // NOT an excerpt mismatch and NOT a missing ref: the hash is right, the section exists, the bytes
  // are the frozen ones. What is missing is the DECLARATION that the reply only saw the first
  // `TASK_SECTION_EXCERPT_CHARS` characters of it, so 「the record never states X」 can be asserted
  // about a record whose X sits one window past where the reply stopped. A prompt rule (v10) forbade
  // that and measurably did not work (three published reports), so the boundary is now a FIELD the
  // judge verifies instead of a rule it hopes was followed.
  //
  // The SECOND code is the mirror half (硬规则 3b): a declaration on a section that fits the window is
  // a FALSE statement about the material. Accepting it silently would let the report print a boundary
  // the section does not have — and would make the field unfalsifiable.
  | "answer-truncated-citation-undeclared"
  | "answer-prefix-declaration-unfounded"
  | "answer-claims-encoding"
  | "answer-shape-invalid"
  | "answer-unknown-endpoint"
  | "answer-self-relation"
  // ── A DECLARED DEPENDENCY EDGE HAS ONE DIRECTION, AND THE FROZEN ROW OWNS IT ─────────────────
  // Not a shape error and not an unknown endpoint: both endpoints are real frozen tasks and the
  // relation is well formed — what is wrong is that the reply's arrow points the OTHER way, so the
  // claim it makes ("A depends on B") contradicts the field it was derived from ("B dependsOn A").
  // Measured (quay-cohort `rep-20261231T172824Z-8b1ed5`): 3 of 9 `depends_on` relations were
  // inverted against the frozen `dependsOn` and every one of them passed, because no validator read
  // the direction at all. A separate code because the repair is separate: the reader must swap the
  // endpoints, ⛔ not re-derive the material or re-cite it. Raised by the GLOBAL pass only (a unit
  // answer's inverted edge reaches the same judge through the reduce's carry-forward rule).
  | "answer-relation-direction-contradicts-frozen"
  | "answer-multi-evidence-missing"
  | "answer-omitted-relation"
  | "answer-fabricated-coverage"
  | "answer-unlabelled-member"
  | "answer-theme-basis-mismatch"
  // ── A NUMBER IS A CLAIM, AND A CLAIM CAN BE COUNTED (task
  //    gap-domain-history-structured-quantitative-claims) ────────────────────────────────────────
  // FIVE codes, because 「the number is wrong」 and 「there is nothing to count it against」 are two
  // different readings (硬规则 3b): a family this run never collected has NO count, so a reply that
  // asserts one is not "mismatched", it is UNVERIFIABLE — a third state that must not share an
  // output word with either PASS or MISMATCH. The fifth names the ONE spelling a count has.
  //   `answer-count-contradicts-frozen` the frozen family's count says a different number; the reason
  //                                    names BOTH numbers and the family.
  //   `answer-count-unverifiable`      the family was not collected — ⛔ never treated as a pass.
  | "answer-count-contradicts-frozen"
  //   `answer-count-refs-not-in-contract` the reply wrote a `refs` list on a count. A count is a
  //                                    FAMILY TOTAL (`{family, value}`); `refs` was the second legal
  //                                    spelling for the same field and is GONE (task
  //                                    gap-domain-history-counts-drop-refs). ⛔ Named, never ignored:
  //                                    a field the validator does not read is a claim nothing checks.
  | "answer-count-refs-not-in-contract"
  | "answer-count-unverifiable"
  // Same split for MEMBERSHIP: 「that task is not the one you think it is」 vs 「is this subject even
  // in the corpus」. Measured (quay-cohort `rep-20270101T061738Z-852dd9`): of 32 re-reviewed claims, 4
  // were numbers or unit membership stated ONLY in prose, and the prose carried no field a validator
  // could read — `rel:c79eff9b93b26135` claimed two tasks sat outside the unit (0 did) and
  // `open:goal-commit-attempt-facts#2` claimed a task was absent from the unit's frozen material (it
  // was one of the ten frozen tasks and reads `done`). Neither was a misreading the reply could be
  // argued out of; both were unwitnessed sentences.
  | "answer-scope-contradicts-frozen"
  | "answer-scope-subject-unfrozen"
  // ── A LABEL BASIS IS THREE READINGS, NOT ONE (task gap-domain-history-compact-theme-basis-idiom) ──
  // The third refusal below is the one the paid pilot's second campaign actually hit: a theme whose
  // members are grouped by SEVERAL labels has no single label to name, and the contract printed no
  // legal spelling for it, so the reply invented the hyphen-join of its own `labels` array
  // (`gap-defect-layout`). Keeping these apart is the whole repair: 「this value is not a label」
  // (format), 「this label is real but does not cover the cluster」 (fact, and a legal spelling
  // exists) and 「no member carries it」 (fact, invented/foreign) are three different repairs.
  | "answer-basis-not-a-label"
  | "answer-basis-partial-label"
  // A SYNTAX reading and a FACT reading are different readings (Q8): a basis value the codec cannot
  // PARSE is not evidence that the corpus lacks the edge. Folding the two made a `A → B` reply report
  // 「the frozen corpus carries no dependency edge」 — blaming the data for the parser (硬规则 3b).
  | "answer-edge-syntax-invalid"
  | "answer-duplicate-theme"
  | "answer-empty-synthesis"
  // ── the COMPACT (short-reference) protocol's four citation readings (AC-1104, v5) ──────────
  // The v4 answer made the model RETYPE each heading/hash; v5 lets it SELECT a frozen token. That
  // moves the failure surface from transcription to REFERENCE RESOLUTION, so resolution has to be
  // four-valued: a token from another shard/run/scope, a token this catalog never bound, a mapping
  // modified after the prompt printed it, and a reply produced against an incompatible catalog are
  // four different defects. One 「bad ref」 code would hide three of them (硬规则 3/3b).
  | "answer-unknown-ref"
  | "answer-foreign-ref"
  | "answer-ref-reassigned"
  | "answer-catalog-drift"
  // The FOURTH kind-of-reference reading (task gap-domain-history-compact-fact-citations): a token
  // that RESOLVES and whose KIND is not one this slot accepts. `answer-unknown-ref` used to answer
  // this, which said 「unknown」 about an id the runtime itself had printed — the paid pilot's
  // `f497486-19` was refused that way although the catalog bound it and the prompt printed it.
  | "answer-ref-kind-mismatch"
  // ── THE FIFTH REFERENCE READING: A TOKEN WRITTEN IN PROSE (task
  //    gap-domain-history-prose-token-resolution) ─────────────────────────────────────────────────
  // Tokens were resolved in the STRUCTURED slots (`evidence[]`, `from`/`to`, `taskRef`, `members[]`,
  // `basis.value`) and NOWHERE ELSE, so prose — the one part of an answer no validator reads — could
  // carry a fabricated referent and be published as a reading. Measured on the independent review of
  // `rep-20270101T061738Z-852dd9` (quay-cohort, v11): 27 of 32 sampled items supported, 5 adverse,
  // one of them a relation note saying 「task tbbd11d-02 consumes … that tbbd11d-01 establishes」
  // where `tbbd11d` occurs ZERO times in the frozen `snapshot.json`/`plan.json`. A separate code
  // because it is a separate repair — re-read the prompt for the token that names the object, or say
  // it in words — and because a token this catalog DOES bind is legal in prose (a note may refer back
  // to a ref the reply cites), so this is not 「prose is forbidden」.
  | "answer-prose-ref-unresolved"
  // ── FACT CITATIONS (task gap-domain-history-compact-fact-citations; AC-1104) ─────────────────
  // A fact is a second admissible evidence KIND, and it fails in ways a section cannot. Each code
  // below is a DIFFERENT repair: a fact the corpus never collected (identity is source+factId, so
  // 「unbound」 and 「no facts at all」 stay apart), a citation of bytes the frozen hash does not
  // re-derive, and a fact whose OWN declared task association does not cover the statement it is
  // attached to. Collapsing them into 「bad fact」 would hide three of them (硬规则 3/3b).
  | "answer-unknown-fact"
  | "answer-fact-hash-mismatch"
  | "answer-fact-unbound-task"
  // The OTHER half of 3b: a decode that was handed NO catalog cannot judge a token at all. It says
  // so by name instead of resolving nothing and passing.
  | "answer-catalog-absent"
  // The reply is internally consistent but declares the OTHER answer contract — a v4 reply replayed
  // into a v5 slot (or the reverse). ⛔ Neither a shape error nor corpus drift: the two contracts
  // share the corpus binding on purpose, so only the DECLARED contract can tell them apart.
  | "answer-contract-mismatch"
  // ── A BUILD-SIDE READING, NOT A REPLY'S (task
  //    gap-domain-history-synthesis-units-printed-in-v4-citation-form) ─────────────────────────────
  // The compact GLOBAL prompt prints each unit's decoded answer, and every citation in it must be
  // printed as the `s…`/`f…` token THIS catalog binds — otherwise 「carry the unit's relation
  // unchanged」 is unsatisfiable (a v4 citation is what the codec refuses). When a unit answer cites
  // an object this prompt's catalog binds no token for (a fact the family print limit kept off the
  // page), there is nothing honest to print: the two available spellings are 「invent a token」 and
  // 「print the v4 form the rules forbid」, and BOTH are the defect. So the prompt is NOT built.
  // ⛔ Never a silent fallback to the v4 form, and ⛔ never a silently dropped citation.
  | "answer-unit-evidence-unprintable"
  // ── THE REPAIR LINEAGE A STORED SHARD CARRIES (task gap-domain-history-corrective-retry-on-
  //    refusal). A repaired acceptance is stored WITH the refusal that caused it, so a replay can
  //    REBUILD the exact repair prompt instead of trusting the payload. A lineage that no longer
  //    rebuilds (the adapter cannot construct it, or the rebuilt bytes differ) is this NAMED
  //    refusal — ⛔ never a silent cache hit (硬规则 3b: 「读不懂」 ≠ 「合格」).
  | "repair-lineage-unrebuildable"
  // ── THE PROTOCOL AXIS ON THE RUN PATH (task
  //    gap-domain-history-compact-protocol-unreachable-on-run-path). A caller named an answer
  //    contract this runtime cannot speak. ⛔ Without this code the only options were 「silently v4」
  //    (a typo becomes a paid run of the wrong contract) — the reading must be its own refusal.
  | "answer-protocol-unknown";

export interface AnalyzerRefusal {
  ok: false;
  code: AnalyzerRefusalCode;
  subject: string;
  reason: string;
}

export interface AnalyzerOk<T> {
  ok: true;
  value: T;
}

export function refuseAnalyzer(code: AnalyzerRefusalCode, subject: string, reason: string): AnalyzerRefusal {
  return { ok: false, code, subject, reason };
}

/** The boolean discriminant does NOT narrow a union under this repo's tsconfig (`strict:false` ⇒
 *  `strictNullChecks:false`), so every caller reads a seam result through this guard rather than a
 *  cast scattered at each call site. `ok:true` is the ONLY accepted state; anything else is a named
 *  refusal (硬规则 3b: 「读不懂」 must not be read as 「合格」). */
export function isAnalyzerRefusal(result: { ok: boolean } | null | undefined): result is AnalyzerRefusal {
  return !result || result.ok !== true;
}

/** The structural source a frozen input is built from (the report snapshot satisfies it). */
export interface AnalyzerFrozenSource {
  snapshotId: string;
  frozenAt: string;
  workspaceScope: string;
  complete: boolean;
  tasks: ReadonlyArray<{ taskId: string; recordHash: string; bodyHash: string }>;
  malformed: ReadonlyArray<{ file: string; error: string }>;
  /** The AUTHORITY-AWARE snapshot's manifest hash (`semantic/domain-history/snapshot.ts`), when the
   *  source IS that artifact. It folds the manifest — selection, per-field authority, coverage, spans —
   *  into the input address, so a plan accepted over an APPROVED corpus cannot be replayed against a
   *  legacy `quay-report-snapshot/v1` projection of the same rows. Omitted/NULL ⇔ the legacy snapshot
   *  route, whose address is (as before) the rows alone: absence is not a fabricated hash (硬规则 6). */
  manifestHash?: string | null;
  /** The approved artifact ITSELF (not a hash of it), when the source IS that artifact. A generator
   *  whose prompt material is the artifact's frozen rows/themes binds its corpus from HERE, per run —
   *  ⛔ never from a module-global holder and ⛔ never by re-reading the store. A source that omits it
   *  leaves a factory-backed analyzer refusing `source-required` by name. Typed `unknown` on purpose:
   *  this seam is generic (it hosts every analyzer kind) and the concrete shape belongs to the
   *  generator that owns the artifact's schema. */
  domainSnapshot?: unknown;
  /** The FROZEN fact families this source carries (AC-1105), each as ONE row of the input address.
   *  A generator that prints facts derives these from its approved artifact, so a family REMOVED
   *  from the model-input path moves `inputHash` — the plan accepted against the old material can
   *  never execute against the new one. Omitted ⇔ this source carries no facts (the task-only
   *  shape), and then the rows — and therefore the address — are exactly what they were. */
  factRows?: ReadonlyArray<{ source: string; state: string; hash: string | null; records: number | null }>;
}

/** What a shard's prompt may additionally depend on BEYOND the frozen input: the answers of the
 *  shards already executed in this plan. A REDUCE prompt that must carry its MAP answers cannot be
 *  a function of the frozen input alone, and a reduce prompt that does not carry them lets a
 *  synthesis contradict the passes it is supposed to reduce. The runtime hands the answers it
 *  already holds; an adapter that needs none ignores the argument (⛔ the parameter is not a
 *  channel for the adapter's own state). */
export interface AnalyzerShardContext {
  /** `shardId → decoded payload` for the shards this execution has already answered/reused. */
  readonly answers?: ReadonlyMap<string, unknown>;
}

/** The frozen source a plan is accepted against. `snapshotId` is the STALENESS anchor: a plan whose
 *  snapshot no longer matches the run's is refused by name (⛔ never executed against a shifted
 *  corpus), while an unchanged source replays to the same `inputHash` (cache hits are possible). */
export interface AnalyzerStampedIdentity {
  workspaceScope: string;
  analysisId: string;
  /** The durable run this document is the product of (`null` ⇔ a contract/fixture-stage report). */
  runId: string | null;
  sourceHash: string;
  observedThrough: string | null;
  generatedAt: string;
  /** Launcher invocations this document's shards cost. `0`/omitted ⇔ a replay (synthesis "none"):
   *  the contract refuses `synthesis:"none"` with a non-zero count, so the two are the SAME reading
   *  and cannot disagree. */
  modelCalls?: number;
}

// ── THE SHARED ASYNC CALLER PORT (Plan 3; independent refutation case A) ────────────────────
//
// ⛔ The adapter NEVER answers a shard synchronously out of its own state and calls that "the run".
// A shard goes through ONE awaited port, and the RUNTIME — not the adapter — owns the attempt loop,
// the bounded retry, the usage reading and the cancel boundary. That is what makes a production
// (model) analyzer and a recorded replay distinguishable BY THEIR ANSWERS while sharing one code
// path: a replay answers with `invocations: 0` and no usage; a model transport answers with the
// caller's own attempt/usage readings.
//
// The request/answer shapes mirror `report-map-reduce.ts#ModelCall`/`ModelAnswer` field for field
// (⛔ this module may not import `report/`: the dependency direction is report → semantic). The
// runtime adapts the EXISTING `ExecuteRunOptions.call` seam onto this port, so a test fake and the
// production launcher are the same seam — not a second one invented for analyzers.
export interface AnalyzerShardRequest {
  readonly kind: "analyzer-shard";
  /** WHICH OF THE HOST'S TWO SCHEMAS this shard is: a unit pass (`map`) or the global synthesis
   *  (`reduce`). The analyzer's own `kind` says 「an analyzer shard」; the launcher host selects its
   *  prompt/citation schema with map|reduce, so both facts travel — ⛔ neither is re-derived from
   *  the other at the boundary (that derivation is what sent the wrong token to the host). */
  readonly shardKind: "map" | "reduce";
  /** The shard's level in the plan (0 for every unit pass of this analyzer, 1 for the synthesis). */
  readonly shardLevel: number;
  /** The recording/cache identity of THIS shard under THIS frozen input (`<inputHash>:<shardId>`). */
  readonly id: string;
  readonly shardId: string;
  readonly inputHash: string;
  readonly prompt: string;
  readonly maxOutputTokens: number;
}

export interface AnalyzerShardAnswer {
  /** The answer TEXT (`null` ⇔ the port produced none — a NAMED refusal downstream, ⛔ never an
   *  empty payload). The codec decodes it synchronously; pure synchronous decoding after the caller
   *  returns text is the contract, not a shortcut. */
  readonly text?: string | null;
  /** What the caller reported about the tokens it spent. Absent ⇒ nothing reported (unavailable). */
  readonly usage?: { readonly actualTokens?: number | null } | null;
  /** Attempts the CALLER took for this shard (`1` ⇔ no internal retry). */
  readonly attempts?: number;
  /** Launcher invocations this answer cost. `0` ⇔ this was a replay (⛔ not a model call). */
  readonly invocations?: number;
  readonly reused?: boolean;
  readonly servedModel?: string | null;
  /** A NAMED terminal. Absent/`"ok"` ⇔ the caller produced an answer; anything else is a failure
   *  the runtime may retry (bounded) or report. */
  readonly terminal?: string | null;
  /** WHY that terminal was reported — the caller's own reading (a host's exit status and stderr
   *  tail, a spawn error). The runtime carries it into the attempt record, so 「failed」 is never
   *  the whole story (⛔ never fabricated when the caller had none). */
  readonly reason?: string | null;
}

export type AnalyzerCall = (request: AnalyzerShardRequest) => Promise<AnalyzerShardAnswer>;

// ── THE REPAIR SEAM (task gap-domain-history-corrective-retry-on-refusal; GOAL-932 / AC-1104) ──
//
// The runtime owns the attempt loop, so it owns the DECISION to spend the next attempt on a repair.
// It does NOT own the repair's CONTENT: only the adapter (whose codec froze the catalog the shard's
// prompt printed) can say which object a refused reference should have named. This is the one
// optional method through which that content is produced, and it is deliberately OPTIONAL: an
// adapter that cannot build a repair request keeps today's behaviour exactly (a blind re-ask inside
// the same budget), so the legacy v4 contract and every recorded/replay adapter are untouched.

/** The validator's own verdict, as a value: the code it refused with, the subject path, and its
 *  reason string. ⛔ Never a summary, never a re-worded explanation — the repair note prints what the
 *  validator actually said (length-capped by the note builder). */
export interface AnalyzerRefusalReading {
  code: string;
  subject: string;
  reason: string;
}

/** WHAT ONE REPAIRED ATTEMPT CARRIES. Every field is a reading, and together they are enough to
 *  REBUILD the repaired prompt offline (the refusal + the shard's frozen catalog rebuild the note
 *  byte for byte), which is what makes a stored repair auditable instead of trusted. */
export interface AnalyzerShardRepairLineage {
  refusal: AnalyzerRefusalReading;
  /** sha256 of the note bytes appended to the shard's own prompt. */
  noteHash: string;
  noteChars: number;
  /** sha256 of the prompt the repaired attempt sends. */
  promptHash: string;
  /** sha256 of the prompt the shard was FIRST asked with (the shard's own planned bytes). */
  basePromptHash: string;
  /** 1-based ordinal of the attempt this repair answers (the refused one). */
  refusedAttempt: number;
}

/** The material one repair decision is made from. `request` is the prompt that was REFUSED — the
 *  repaired prompt is built from it, so a repair can never quietly re-ask a different question. */
export interface AnalyzerShardRepairInput {
  shard: AnalyzerShard;
  input: AnalyzerFrozenInput;
  context?: AnalyzerShardContext;
  refusal: AnalyzerRefusalReading;
  refusedAttempt: number;
  request: AnalyzerShardRequest;
}

/** A built repair: the NEXT request (its prompt carries the note) plus the lineage to record. */
export interface AnalyzerShardRepair {
  request: AnalyzerShardRequest;
  lineage: AnalyzerShardRepairLineage;
}

/** ONE analyzer, as the shared runtime sees it. Every method is a PURE function of its arguments. */
export interface AnalyzerAdapter {
  readonly kind: AnalysisKind;
  readonly registrationId: string;
  readonly schema: string;
  readonly producerVersion: string;
  readonly codecVersion: string;
  readonly promptVersion: string;
  /** The DECLARED answer contract this generator speaks (task
   *  gap-domain-history-compact-protocol-unreachable-on-run-path). ⛔ A reader must take this field
   *  rather than infer the protocol from `promptVersion`: a version string is a different axis that
   *  can move for reasons unrelated to the contract, and 「inferred from a string」 is how a plan gets
   *  recorded under a contract it was not built for. It is optional so an adapter built before this
   *  axis existed still type-checks — its absence MEANS `v4`, exactly as the options default does. */
  readonly answerProtocol?: AnalyzerAnswerProtocol;
  readonly implementation: AnalyzerImplementation;
  /** What the shard answers are carried by. `replay` ⇔ recorded answers ⇒ zero model calls. */
  readonly transport: { mode: AnalyzerTransportMode; reason: string };
  /** The model identity/configuration axis of the shard cache key. A replay adapter names the
   *  replay, ⛔ never a model it did not call. */
  modelIdentity(): string;
  buildFrozenInput(source: AnalyzerFrozenSource): AnalyzerOk<AnalyzerFrozenInput> | AnalyzerRefusal;
  /** The ACCEPTED plan. Deterministic for one frozen input + budget. */
  plan(input: AnalyzerFrozenInput, budget?: Partial<AnalyzerPlannerBudget>): AnalyzerOk<AnalyzerPlan> | AnalyzerRefusal;
  /** The prompt bytes for one shard — the codec's encode half. `context` carries the answers this
   *  execution already holds, for a reduce whose prompt must carry its map outputs. */
  promptFor(shard: AnalyzerShard, input: AnalyzerFrozenInput, context?: AnalyzerShardContext): string;
  /** The port request for one shard (the codec's encode half, request-shaped). */
  requestFor(shard: AnalyzerShard, input: AnalyzerFrozenInput, context?: AnalyzerShardContext): AnalyzerShardRequest;
  /** THE ONE BOUNDED CORRECTIVE RETRY's content (optional; see {@link AnalyzerShardRepairInput}).
   *
   *  The runtime asks this ONLY when the attempt's decode refusal is classified REPAIRABLE, the
   *  transport is a real model, the run's declared `retries` still leave an attempt, and this shard
   *  has not already spent its repair. An adapter that omits it keeps the pre-existing behaviour
   *  (the retry re-sends the same bytes), which is why the legacy contract and every replay adapter
   *  are unaffected. ⛔ Returning a request whose prompt is byte-identical to the refused one is a
   *  repair that can never differ — the runtime refuses it (`repair-lineage-unrebuildable`). */
  repairRequest?(repair: AnalyzerShardRepairInput): AnalyzerOk<AnalyzerShardRepair> | AnalyzerRefusal;
  /** The adapter's OWN caller (a replay's recorded answers, or a production launcher). The runtime
   *  uses `ExecuteRunOptions.call` when the caller supplied one — the SAME seam, never a second. */
  call: AnalyzerCall | null;
  /** The codec's decode half: answer TEXT → the shard payload. `null` text ⇔ nothing recorded (a
   *  NAMED `answer-absent` refusal, never an empty answer). `context` carries the answers of the
   *  shards already executed, so a reduce is judged against the material its prompt printed. */
  decode(
    shard: AnalyzerShard,
    input: AnalyzerFrozenInput,
    text: string | null | undefined,
    context?: AnalyzerShardContext,
  ): AnalyzerOk<{ payload: unknown; digest: string }> | AnalyzerRefusal;
  /** The deterministic reduce: every shard answer → the analyzer's report body. */
  assemble(input: AnalyzerFrozenInput, plan: AnalyzerPlan, answers: ReadonlyMap<string, unknown>): AnalyzerOk<unknown> | AnalyzerRefusal;
  /** Stamp the run's own identity onto the assembled body. */
  stamp(body: unknown, identity: AnalyzerStampedIdentity): AnalyzerOk<{ report: unknown; reportId: string; reportHash: string }> | AnalyzerRefusal;
  /** `ok` is the ONLY verdict; a refusal names a code and the validator's own issues. The shape is
   *  deliberately a flat record (not a discriminated union): this repo's `strict:false` tsconfig does
   *  not narrow a boolean discriminant, and a validator that cannot be read is not a reading. */
  validate(report: unknown): { ok: boolean; code?: string; issues?: ValidationIssue[] };
}

// ── the registry (a map lookup, never a switch) ─────────────────────────────────────────────

export interface AnalyzerAdapterRegistry {
  readonly kind: "quay-report-analyzer-adapters/v1";
  readonly adapters: ReadonlyMap<AnalysisKind, AnalyzerAdapter>;
  /** FACTORY registrations: an analyzer whose corpus is the run's APPROVED artifact is built per
   *  run from the frozen source, ⛔ never held as a static adapter and ⛔ never bound through
   *  module-global state. A factory is what makes such a generator SHIPPED (registered in the
   *  runtime's default registry) without pretending it can run over any corpus it is handed. */
  readonly factories: ReadonlyMap<AnalysisKind, AnalyzerAdapterFactory>;
}

/** A per-run analyzer registration. `create` is handed the frozen source of ONE run and returns the
 *  adapter bound to it (or a NAMED refusal — e.g. a source that carries no approved artifact). */
export interface AnalyzerAdapterFactory {
  kind: AnalysisKind;
  registrationId: string;
  create(source: AnalyzerFrozenSource, options?: AnalyzerFactoryRunOptions): AnalyzerOk<AnalyzerAdapter> | AnalyzerRefusal;
}

/**
 * The closed set of ANSWER CONTRACTS a per-run generator may be asked to speak (two values, never a
 * boolean: 「v4」 and 「compact」 are two DIFFERENT reply shapes with two different cache axes, and a
 * boolean would make 「absent」 indistinguishable from 「v4」 at every seam that reads it).
 */
export type AnalyzerAnswerProtocol = "v4" | "compact";

/**
 * WHAT THE RUNTIME KNOWS ABOUT THIS RUN'S PRODUCER, handed to a PER-RUN factory.
 *
 * A factory-built generator carries no caller of its own: the runtime supplies the configured role's
 * launcher, so the factory cannot name its producer from anything it holds. Without this, every
 * production run declared the same `model:unstated` cache identity and a CHANGED model/launcher
 * reused the previous producer's shards (independently reproduced). The runtime resolves the real
 * binding once (role → launcher argv → digest) and passes it here, so the identity the shard cache
 * keys on is the producer the run will really use. Omitted/`null` ⇔ no binding could be resolved:
 * the adapter must then say so BY NAME and must not share an identity with another producer.
 */
export interface AnalyzerFactoryRunOptions {
  modelIdentity?: string | null;
  /**
   * WHICH ANSWER CONTRACT this run's generator must speak (task
   * gap-domain-history-compact-protocol-unreachable-on-run-path).
   *
   *   `"v4"`      (the ABSENT default) — the legacy contract every recorded artifact, replayed reply
   *               and stored cache shard in this workspace was produced under.
   *   `"compact"` — the v5 contract (frozen reference catalog + token selection).
   *
   * ⛔ An OPTIONAL axis, not a replacement: `undefined` must stay byte-for-byte the v4 behaviour,
   * because the default's bytes are what the whole existing store replays under. The same axis is
   * refused BY NAME when a run's PERSISTED protocol and the one requested at execute time disagree —
   * ⛔ a compact decode over a v4-shaped plan is a lie, never a preference.
   */
  answerProtocol?: AnalyzerAnswerProtocol;
}

export function createAnalyzerAdapterRegistry(): AnalyzerAdapterRegistry {
  return { kind: "quay-report-analyzer-adapters/v1", adapters: new Map(), factories: new Map() };
}

function isKnownKind(value: unknown): value is AnalysisKind {
  return typeof value === "string" && (ANALYSIS_KINDS as readonly string[]).includes(value);
}

export function registerAnalyzerAdapter(registry: AnalyzerAdapterRegistry, adapter: unknown): AnalyzerOk<null> | AnalyzerRefusal {
  if (typeof adapter !== "object" || adapter === null || Array.isArray(adapter)) {
    return refuseAnalyzer("malformed-registration", "analyzer-adapter", "an analyzer adapter must be an object");
  }
  const candidate = adapter as Partial<AnalyzerAdapter>;
  if (!isKnownKind(candidate.kind)) {
    return refuseAnalyzer("unknown-kind", String(candidate.kind ?? "(missing)"), `kind must be one of ${JSON.stringify(ANALYSIS_KINDS)} — an unlisted kind has no report contract`);
  }
  for (const method of ["modelIdentity", "buildFrozenInput", "plan", "promptFor", "requestFor", "decode", "assemble", "stamp", "validate"] as const) {
    if (typeof (candidate as Record<string, unknown>)[method] !== "function") {
      return refuseAnalyzer("malformed-registration", candidate.kind, `${method} must be a function — a registration that cannot do the work advertises a capability it does not have`);
    }
  }
  if (typeof candidate.registrationId !== "string" || candidate.registrationId.trim() === "") {
    return refuseAnalyzer("malformed-registration", candidate.kind, "registrationId must be a non-empty string");
  }
  // ⛔ THREE implementations are executable, and the closed check is about the CONTRACT, not about
  // what ships: `model` is a production-shaped adapter whose shards go through the shared async
  // caller port. Accepting the registration does NOT make a domain generator SHIPPED — the shipping
  // registry still carries none, and `report capabilities` is unchanged.
  if (candidate.implementation !== "legacy-claims" && candidate.implementation !== "replay" && candidate.implementation !== "model") {
    return refuseAnalyzer("unimplemented-kind", candidate.kind, `implementation ${JSON.stringify(candidate.implementation)} is not executable by this runtime (it can run legacy-claims, recorded replay and model-caller analyses)`);
  }
  if (candidate.implementation !== "legacy-claims") {
    const transport = candidate.transport as Partial<AnalyzerAdapter["transport"]> | undefined;
    const modes: readonly AnalyzerTransportMode[] = ["none", "replay", "model"];
    if (!transport || typeof transport !== "object" || !modes.includes(transport.mode as AnalyzerTransportMode) || typeof transport.reason !== "string" || transport.reason.trim() === "") {
      return refuseAnalyzer("malformed-registration", candidate.kind, `transport must name one of ${JSON.stringify(modes)} and a non-empty reason — 「how are the answers carried」 is a reading, never a default`);
    }
    // A shard is answered ONLY through the port; a replay/model adapter that carries no caller is a
    // registration whose runs could never execute (named here, not discovered at map time). A
    // REPLAY has no production caller to fall back on — its recorded bytes ARE its caller. A MODEL
    // transport may leave `call` null: then the runtime supplies the production caller built from
    // the configured role (⛔ that substitution happens in the report layer, never here).
    if (transport.mode !== "model" && typeof candidate.call !== "function") {
      return refuseAnalyzer("malformed-registration", candidate.kind, `call must be a function: a ${transport.mode} adapter answers its shards through the shared async caller port, ⛔ never out of its own state`);
    }
    if (transport.mode === "model" && candidate.call !== null && candidate.call !== undefined && typeof candidate.call !== "function") {
      return refuseAnalyzer("malformed-registration", candidate.kind, "call must be a function or null on a model adapter — null means the runtime supplies the configured-role caller, ⛔ never 「answers itself」");
    }
  }
  const map = registry.adapters as Map<AnalysisKind, AnalyzerAdapter>;
  if (map.has(candidate.kind)) {
    return refuseAnalyzer("duplicate-registration", candidate.kind, `an adapter for ${candidate.kind} is already registered as ${JSON.stringify(map.get(candidate.kind)!.registrationId)}`);
  }
  map.set(candidate.kind, candidate as AnalyzerAdapter);
  return { ok: true, value: null };
}

/** Address one analyzer by kind. The three refusals stay distinguishable: a typo (`unknown-kind`),
 *  a contract kind nothing implements (`unregistered-kind`), and a registered-but-inexecutable
 *  kind (`unimplemented-kind`) are three different things a caller must be able to tell apart. */
/** Register a PER-RUN analyzer: the adapter is built from the run's frozen source, so the registry
 *  can carry a generator whose corpus is an approved artifact without ever holding one globally. */
export function registerAnalyzerAdapterFactory(registry: AnalyzerAdapterRegistry, factory: unknown): AnalyzerOk<null> | AnalyzerRefusal {
  if (typeof factory !== "object" || factory === null || Array.isArray(factory)) {
    return refuseAnalyzer("malformed-registration", "analyzer-adapter-factory", "a factory registration must be an object {kind, registrationId, create}");
  }
  const candidate = factory as Partial<AnalyzerAdapterFactory>;
  if (!isKnownKind(candidate.kind)) {
    return refuseAnalyzer("unknown-kind", String(candidate.kind ?? "(missing)"), `kind must be one of ${JSON.stringify(ANALYSIS_KINDS)} — an unlisted kind has no report contract`);
  }
  if (typeof candidate.registrationId !== "string" || candidate.registrationId.trim() === "") {
    return refuseAnalyzer("malformed-registration", candidate.kind, "registrationId must be a non-empty string");
  }
  if (typeof candidate.create !== "function") {
    return refuseAnalyzer("malformed-registration", candidate.kind, "create must be a function — a factory that cannot build the adapter advertises a generator it does not have");
  }
  const factories = registry.factories as Map<AnalysisKind, AnalyzerAdapterFactory>;
  const adapters = registry.adapters as Map<AnalysisKind, AnalyzerAdapter>;
  if (factories.has(candidate.kind) || adapters.has(candidate.kind)) {
    return refuseAnalyzer("duplicate-registration", candidate.kind, `an analyzer for ${candidate.kind} is already registered in this runtime — one kind, one executable`);
  }
  factories.set(candidate.kind, candidate as AnalyzerAdapterFactory);
  return { ok: true, value: null };
}

/** Address one analyzer by kind, BINDING a factory-backed kind to the run's frozen source. The
 *  three refusals stay distinguishable: a typo (`unknown-kind`), a contract kind nothing implements
 *  (`unregistered-kind`), and a generator that IS registered but needs the run's approved artifact
 *  (`source-required`) are three different things a caller must be able to tell apart. */
export function resolveAnalyzerAdapter(
  registry: AnalyzerAdapterRegistry,
  kind: unknown,
  source?: AnalyzerFrozenSource | null,
  runOptions?: AnalyzerFactoryRunOptions | null,
): AnalyzerOk<AnalyzerAdapter> | AnalyzerRefusal {
  const direct = registry.adapters.get(kind as AnalysisKind);
  if (direct) return dispatchAnalyzerAdapter(registry, kind);
  if (!isKnownKind(kind)) {
    return refuseAnalyzer("unknown-kind", String(kind ?? "(missing)"), `kind must be one of ${JSON.stringify(ANALYSIS_KINDS)}`);
  }
  const factory = registry.factories.get(kind);
  if (!factory) {
    return refuseAnalyzer("unregistered-kind", kind, `no analyzer is registered for kind ${kind} in this runtime — 「尚未实现」 is a named refusal, never an empty successful report`);
  }
  if (!source || typeof source !== "object") {
    return refuseAnalyzer(
      "source-required",
      kind,
      `${factory.registrationId} is registered and binds its corpus to the run's APPROVED artifact — a resolution that names no frozen source cannot build it (⛔既是「已登记」又「无法凭空构造」)`,
    );
  }
  return factory.create(source, runOptions ?? undefined);
}

/** Address one analyzer by kind. The three refusals stay distinguishable: a typo (`unknown-kind`),
 *  a contract kind nothing implements (`unregistered-kind`), and a registered-but-inexecutable
 *  kind (`unimplemented-kind`) are three different things a caller must be able to tell apart. */
export function dispatchAnalyzerAdapter(registry: AnalyzerAdapterRegistry, kind: unknown): AnalyzerOk<AnalyzerAdapter> | AnalyzerRefusal {
  if (!isKnownKind(kind)) {
    return refuseAnalyzer("unknown-kind", String(kind ?? "(missing)"), `kind must be one of ${JSON.stringify(ANALYSIS_KINDS)}`);
  }
  const adapter = registry.adapters.get(kind);
  if (!adapter) {
    const factory = registry.factories.get(kind);
    if (factory) {
      return refuseAnalyzer("source-required", kind, `${factory.registrationId} is registered as a PER-RUN generator: it is built from the run's approved artifact, so addressing the kind alone names no corpus (⛔ this is NOT 「unregistered」)`);
    }
    return refuseAnalyzer("unregistered-kind", kind, `no analyzer is registered for kind ${kind} in this runtime — 「尚未实现」 is a named refusal, never an empty successful report`);
  }
  if (adapter.implementation !== "legacy-claims" && adapter.implementation !== "replay" && adapter.implementation !== "model") {
    return refuseAnalyzer("unimplemented-kind", kind, `the registered ${kind} adapter is ${JSON.stringify(adapter.implementation)} — not executable by this runtime`);
  }
  return { ok: true, value: adapter };
}

// ── the frozen input / plan (shared by every adapter) ───────────────────────────────────────

/** The fixed plan budget. ⛔ NOT a host-dependent literal pretending to be 「unlimited」: it bounds
 *  one shard's prompt, and a budget that cannot hold the frozen input is a named
 *  `plan-unbuildable`, never a silently dropped tail. */
export const DOMAIN_PLANNER_BUDGET: AnalyzerPlannerBudget = {
  contextTokens: 60_000,
  outputReserveTokens: 8_000,
  callOverheadTokens: 900,
  unitOverheadTokens: 0,
};

/** Rough token estimate: the runtime's planner uses the same order of magnitude, and a plan that
 *  does not fit is refused rather than truncated. */
export function estimatePromptTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

/** Frozen input rows → the canonical address. Sorted by source so a reorder cannot change it.
 *  `manifestHash` is folded in when the source IS the authority-aware snapshot: the ADDRESS then
 *  covers selection/authority/coverage/spans, so an approved corpus and a legacy projection of the
 *  same rows are two different inputs (⛔ never one address shared by two readings). */
export function frozenInputHash(input: {
  snapshotId: string;
  workspaceScope: string;
  rows: ReadonlyArray<{ source: string; state: string; hash: string | null; records: number | null }>;
  manifestHash?: string | null;
}): string {
  const manifestHash = typeof input.manifestHash === "string" && input.manifestHash !== "" ? input.manifestHash : null;
  return sha256Hex(
    canonicalJson({
      schema: "quay-analyzer-frozen-input/v1",
      snapshotId: input.snapshotId,
      workspaceScope: input.workspaceScope,
      ...(manifestHash === null ? {} : { manifestHash }),
      rows: [...input.rows].sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0)),
    }),
  );
}

/** A planner budget REFUSED BY NAME when it cannot mean what it says (case B's second half).
 *
 *  The report planner's `contextTokens` is the WHOLE context window and the output reserve lives
 *  INSIDE it — the original service has always read it that way. This seam therefore checks
 *  capacity as `contextTokens`, ⛔ not `contextTokens + outputReserveTokens`: the old sum let
 *  `contextTokens=100, outputReserveTokens=8000` pass while reserving 8000 output tokens in a
 *  100-token window. A budget that cannot be honoured is `plan-unbuildable`, never a durable plan. */
export function validatePlannerBudget(budget: AnalyzerPlannerBudget): AnalyzerRefusal | null {
  const fields = ["contextTokens", "outputReserveTokens", "callOverheadTokens", "unitOverheadTokens"] as const;
  for (const field of fields) {
    const value = budget?.[field];
    if (typeof value !== "number" || !Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
      return refuseAnalyzer("plan-unbuildable", `budget.${field}`, `${field} must be a non-negative integer (got ${JSON.stringify(value)}) — a budget that is not a number bounds nothing`);
    }
  }
  if (budget.outputReserveTokens > budget.contextTokens) {
    return refuseAnalyzer(
      "plan-unbuildable",
      "budget.outputReserveTokens",
      `outputReserveTokens=${budget.outputReserveTokens} does not fit inside contextTokens=${budget.contextTokens} — the reserve lives INSIDE the context window (the report planner's own semantics), so this budget cannot be honoured`,
    );
  }
  return null;
}

/** The per-shard capacity a plan may use: the WHOLE context window (reserve included). */
export function plannerCapacityTokens(budget: AnalyzerPlannerBudget): number {
  return budget.contextTokens;
}

// ── THE APPROVED ENVELOPE OF THE REQUEST THAT IS ACTUALLY SENT ──────────────────────────────
//
// `plan()` can only estimate a shard whose prompt DEPENDS on answers that do not exist yet. The
// domain synthesis prompt is exactly that shape: at plan time every unit answer is `null`, and at
// execution time the real prompt carries them. Measured on the ordinary fixture (no mutation): the
// global shard was PLANNED at 3380 input tokens and ASKED at 8973, so with its 3812-token output
// reservation the real request needed 12785 tokens inside an ACCEPTED `contextTokens=11436` — over
// by 1349, dispatched anyway, and the run published. That is the defect: the accepted envelope
// reached the plan and stopped there.
//
// The check therefore reads the REQUEST, not the plan: its own text (the estimator this seam already
// publishes) plus the output reservation it will ask its caller for. `contextTokens` is the whole
// per-shard window and the reserve lives INSIDE it (`validatePlannerBudget` / `plannerCapacityTokens`
// — the report planner's own documented semantics), so the sum is compared to `contextTokens`
// directly. ⛔ `callOverheadTokens`/`unitOverheadTokens` are the CLAIMS planner's per-unit overhead;
// this seam's plans never reserve them, and folding an estimator the seam does not use into the
// comparison would refuse budgets that were accepted against the seam's own arithmetic.
export interface AnalyzerRequestEnvelope {
  shardId: string;
  /** The ACTUAL request text's estimate (`estimatePromptTokens` — an estimate, ⛔ never a measured
   *  provider token count). */
  inputTokens: number;
  /** The output reservation the request asks its caller for (`request.maxOutputTokens`). */
  outputReservationTokens: number;
  totalTokens: number;
  /** The ACCEPTED per-shard window this request must fit inside. */
  contextTokens: number;
  fits: boolean;
}

export function analyzerRequestEnvelope(budget: AnalyzerPlannerBudget, request: { shardId: string; prompt: string; maxOutputTokens: number }): AnalyzerRequestEnvelope {
  const inputTokens = estimatePromptTokens(typeof request.prompt === "string" ? request.prompt : "");
  const outputReservationTokens = Number.isFinite(request.maxOutputTokens) ? Math.max(0, Math.trunc(request.maxOutputTokens)) : 0;
  const totalTokens = inputTokens + outputReservationTokens;
  const contextTokens = plannerCapacityTokens(budget);
  return { shardId: request.shardId, inputTokens, outputReservationTokens, totalTokens, contextTokens, fits: totalTokens <= contextTokens };
}

/** `null` ⇔ the request fits the accepted envelope. ⛔ A refusal, never a truncation: shrinking the
 *  prompt would silently drop the material a synthesis is supposed to reduce, and shrinking the
 *  output reservation would ask the caller for less than the answer needs. */
export function requestEnvelopeProblem(envelope: AnalyzerRequestEnvelope): AnalyzerRefusal | null {
  if (envelope.fits) return null;
  return refuseAnalyzer(
    "request-envelope-exceeded",
    envelope.shardId,
    `the ACTUAL request for shard ${JSON.stringify(envelope.shardId)} needs ${envelope.totalTokens} token(s) (input estimate ${envelope.inputTokens} + output reservation ${envelope.outputReservationTokens}, estimator ceil(chars/4)) but the ACCEPTED budget allows ${envelope.contextTokens} — this is the late-bound request, not the plan-time null-answer template; it is refused by NAME before any caller is invoked (⛔ never truncated, never silently re-planned)`,
  );
}

export function fingerprintPlan(inputHash: string, budget: AnalyzerPlannerBudget, shards: ReadonlyArray<AnalyzerShard>): string {
  return sha256Hex(
    canonicalJson({
      schema: "quay-analyzer-plan/v1",
      inputHash,
      budget,
      shards: shards.map((s) => ({ shardId: s.shardId, kind: s.kind, level: s.level, inputHash: s.inputHash, promptHash: s.promptHash })),
    }),
  );
}

// ── the DOMAIN analyzer: a bounded adapter to the domain-history CONTRACT ────────────────────
//
// The codec is deliberately narrow and explicit:
//   shard `domain:sources`    answers `{ selection, coverage }`      (the corpus + per-source reads)
//   shard `domain:semantics`  answers the five collections + comparison (the semantic payload)
// and the deterministic reduce merges the two into the contract's document, which the CONTRACT's own
// `validateDomainReport` then judges. There is ⛔ no second validator and no second document shape.

export const DOMAIN_ANALYZER_KIND: AnalysisKind = "domain-history";
export const DOMAIN_ANALYZER_REGISTRATION_ID = "analyzer/domain-history-replay/v1";
export const DOMAIN_ANALYZER_CODEC_VERSION = "quay-domain-history-codec/v1";
export const DOMAIN_ANALYZER_PROMPT_VERSION = "quay-domain-history-prompt/v1";
export const DOMAIN_SHARD_ANSWER_SCHEMA = "quay-domain-history-shard-answer/v1";

/** The two shards' ids — contract-free labels the codec owns (⛔ they are NOT analysis kinds). */
export const DOMAIN_SHARD_IDS = ["domain:sources", "domain:semantics"] as const;
export type DomainShardId = (typeof DOMAIN_SHARD_IDS)[number];

/** The planner's minimum output reservation for ONE shard. */
const DOMAIN_SHARD_OUTPUT_FLOOR = 1_024;

/**
 * The output reservation ONE shard is planned for AND the ceiling it may ask its caller for.
 *
 * ONE function because these two numbers must not disagree: `plan` reserves
 * `ceil(budget.outputReserveTokens / shards)` and `requestFor` asks for it, and a `requestFor` that
 * read the shipping DEFAULT budget instead is exactly how an approved 2500/2000 plan still sent
 * `maxOutputTokens=4000` to the caller (independent refutation case A). A shard that carries no
 * planned reservation (constructed outside a plan) gets the floor — the same number `plan` would
 * have reserved for it.
 */
function domainShardOutputReservation(plannedOutputTokens: number): number {
  const planned = Number.isFinite(plannedOutputTokens) ? Math.trunc(plannedOutputTokens) : 0;
  return Math.max(DOMAIN_SHARD_OUTPUT_FLOOR, planned);
}

export interface DomainReplayResponses {
  /** key = `domainReplayKey(inputHash, shardId)`. */
  readonly [key: string]: unknown;
}

/** The recording key: an answer recorded for a DIFFERENT frozen input can never be read as this
 *  run's answer (the input hash is part of the key, not metadata beside it). */
export function domainReplayKey(inputHash: string, shardId: string): string {
  return `${inputHash}:${shardId}`;
}

const SOURCE_STATE_SET = new Set<string>(SOURCE_STATES);

/** Build the frozen input the domain plan is accepted against: ONE row per task record plus one
 *  row for the malformed-file reading. An UNREAD family is `absent` with `hash:null`, ⛔ never a
 *  zero record count (硬规则 3: 未采集 不得携带计数). */
export function buildDomainFrozenInput(source: AnalyzerFrozenSource): AnalyzerOk<AnalyzerFrozenInput> | AnalyzerRefusal {
  if (!source || typeof source !== "object" || typeof source.snapshotId !== "string" || source.snapshotId === "") {
    return refuseAnalyzer("input-unreadable", "frozen-source", "the frozen snapshot is unreadable (no snapshotId) — a plan cannot be accepted against an input nobody has");
  }
  if (!Array.isArray(source.tasks)) {
    return refuseAnalyzer("input-unreadable", source.snapshotId, "the frozen snapshot carries no task array");
  }
  const rows: AnalyzerFrozenInput["rows"] = source.tasks
    .map((task) => ({
      source: `task:${task.taskId}`,
      state: "evaluated-nonzero",
      hash: typeof task.recordHash === "string" ? task.recordHash : null,
      records: 1,
    }))
    .sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  // ── THE FROZEN FACTS AS INPUT ROWS (AC-1105) ────────────────────────────────────────────────
  // One row per family (its state, its own content digest and its EXACT record count), so the plan
  // is accepted against the facts themselves — ⛔ not against a manifest they merely appear in.
  for (const factRow of Array.isArray(source.factRows) ? source.factRows : []) {
    rows.push({
      source: `fact:${factRow.source}`,
      state: factRow.state,
      hash: typeof factRow.hash === "string" ? factRow.hash : null,
      records: typeof factRow.records === "number" ? factRow.records : null,
    });
  }
  rows.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  const malformed = Array.isArray(source.malformed) ? source.malformed : [];
  rows.push({
    source: "malformed-files",
    state: malformed.length === 0 ? "evaluated-zero" : "truncated",
    hash: malformed.length === 0 ? sha256Hex(canonicalJson([])) : sha256Hex(canonicalJson(malformed.map((m) => ({ file: m.file, error: m.error })))),
    records: malformed.length,
  });
  if (source.complete === false) {
    // An INCOMPLETE snapshot is a stated truncation: the row keeps what was read and counts the
    // rest, so a plan accepted against it can never be mistaken for a complete-corpus plan.
    rows.push({ source: "snapshot-completeness", state: "truncated", hash: sha256Hex(source.snapshotId), records: rows.length });
  }
  const inputHash = frozenInputHash({ snapshotId: source.snapshotId, workspaceScope: source.workspaceScope, rows, manifestHash: source.manifestHash ?? null });
  return {
    ok: true,
    value: { inputHash, observedThrough: typeof source.frozenAt === "string" ? source.frozenAt : null, rows },
  };
}

/** The prompt bytes of one shard. Deterministic: the same frozen input + the same shard yield the
 *  same bytes, which is what makes `promptHash` a real cache axis (and a codec change a real miss). */
export function domainShardPrompt(shard: AnalyzerShard, input: AnalyzerFrozenInput, source?: AnalyzerFrozenSource): string {
  const header = {
    codec: DOMAIN_ANALYZER_CODEC_VERSION,
    prompt: DOMAIN_ANALYZER_PROMPT_VERSION,
    shardId: shard.shardId,
    shardKind: shard.kind,
    answerSchema: DOMAIN_SHARD_ANSWER_SCHEMA,
    inputHash: input.inputHash,
    // The RELEVANT frozen rows (a shard prompt is a function of the input it answers, not of the
    // whole store): `domain:sources` sees the record hashes, `domain:semantics` sees the snapshot.
    rows: shard.shardId === "domain:sources" ? input.rows : input.rows.map((r) => ({ source: r.source, state: r.state })),
  };
  const instruction =
    shard.shardId === "domain:sources"
      ? "Return the corpus selection and one coverage reading per source family. Every UNEVALUATED family carries recordCount=null and a named diagnostic."
      : "Return the five domain collections and the optional mechanical comparison. Keep every reading's own state; never encode a relation as a claim string.";
  return `${JSON.stringify(header, null, 2)}\n\n${instruction}\n`;
}

/** The answers the deterministic reduce consumes. `domain:sources` and `domain:semantics` are the
 *  two halves of ONE document — an adapter that answered only one of them cannot publish. */
function domainShardAnswerShape(shardId: string, payload: unknown): string | null {
  if (!isPlainRecord(payload)) return "the answer must be an object";
  if (payload.schema !== DOMAIN_SHARD_ANSWER_SCHEMA) return `schema must be ${JSON.stringify(DOMAIN_SHARD_ANSWER_SCHEMA)} (got ${JSON.stringify(payload.schema)})`;
  if (payload.shardId !== shardId) return `shardId must be ${JSON.stringify(shardId)} (got ${JSON.stringify(payload.shardId)})`;
  if (shardId === "domain:sources") {
    if (!isPlainRecord(payload.selection)) return "selection must be an object";
    if (!Array.isArray(payload.coverage) || payload.coverage.length === 0) return "coverage must be a non-empty array";
    for (const [i, entry] of payload.coverage.entries()) {
      if (!isPlainRecord(entry)) return `coverage[${i}] must be an object`;
      if (!SOURCE_STATE_SET.has(String(entry.state))) return `coverage[${i}].state ${JSON.stringify(entry.state)} is not a contract source state`;
      if (entry.state === "evaluated-zero") {
        if (entry.recordCount !== 0) return `coverage[${i}] is evaluated-zero, so recordCount must be 0 (got ${JSON.stringify(entry.recordCount)})`;
      } else if (entry.state === "evaluated-nonzero") {
        if (typeof entry.recordCount !== "number" || !Number.isInteger(entry.recordCount) || entry.recordCount <= 0) {
          return `coverage[${i}] is evaluated-nonzero, so recordCount must be a positive integer (got ${JSON.stringify(entry.recordCount)})`;
        }
      } else if (entry.state === "truncated") {
        if (typeof entry.recordCount !== "number" || !Number.isInteger(entry.recordCount) || entry.recordCount < 0) return `coverage[${i}] is truncated, so recordCount must be the integer count it KEPT`;
        if (typeof entry.omitted !== "number" || !Number.isInteger(entry.omitted) || entry.omitted <= 0) return `coverage[${i}] is truncated, so omitted must count what was NOT read`;
      } else if (entry.recordCount !== null) {
        return `coverage[${i}].state=${entry.state} requires recordCount=null (未采集 不得携带计数)`;
      }
    }
    return null;
  }
  for (const name of ["taskSemantics", "themes", "relations", "developments", "openItems"]) {
    const collection = payload[name];
    if (!isPlainRecord(collection)) return `${name} must be a collection object {state, reason, items, omitted}`;
    if (!SOURCE_STATE_SET.has(String(collection.state))) return `${name}.state ${JSON.stringify(collection.state)} is not a contract source state`;
    if (!Array.isArray(collection.items)) return `${name}.items must be an array`;
  }
  if (!("comparison" in payload)) return "comparison must be present (null when no mechanical comparison exists)";
  return null;
}

/** Rewrite every evidence locator's workspace scope to the report's own. A locator may not cite
 *  another workspace's bytes (`evidence-scope-mismatch`), and a recorded answer was produced under
 *  the RECORDING workspace's scope — re-scoping is what makes it a reading of THIS workspace. The
 *  rewrite is confined to `evidence[].locator.workspaceScope`; nothing else is touched. */
function restampScope(node: unknown, scope: string): void {
  if (Array.isArray(node)) {
    for (const child of node) restampScope(child, scope);
    return;
  }
  if (!isPlainRecord(node)) return;
  if (isPlainRecord(node.locator) && typeof node.locator.workspaceScope === "string") {
    node.locator.workspaceScope = scope;
  }
  for (const child of Object.values(node)) restampScope(child, scope);
}

export interface DomainReplayOptions {
  responses: DomainReplayResponses;
  /** Recorded at — carried on the answer so 「when was this replayed」 is a reading, not a guess. */
  recordedAt?: string;
}

/** The REFERENCE domain adapter: it executes the CONTRACT's document shape from RECORDED shard
 *  answers. ⛔ It is not a generator and it is not registered by the shipping runtime: a caller that
 *  has no recorded answers gets a named `answer-absent`, never an empty domain artifact. */
export function createDomainReplayAnalyzer(options: DomainReplayOptions): AnalyzerAdapter {
  const responses = options.responses ?? {};
  const modelIdentity = `replay:${DOMAIN_ANALYZER_REGISTRATION_ID}`;
  return {
    kind: DOMAIN_ANALYZER_KIND,
    registrationId: DOMAIN_ANALYZER_REGISTRATION_ID,
    schema: DOMAIN_HISTORY_SCHEMA,
    producerVersion: DOMAIN_HISTORY_PRODUCER_VERSION,
    codecVersion: DOMAIN_ANALYZER_CODEC_VERSION,
    promptVersion: DOMAIN_ANALYZER_PROMPT_VERSION,
    implementation: "replay",
    transport: {
      mode: "replay",
      reason: `the shards are answered from recorded responses (${options.recordedAt ?? "recording instant not stated"}); zero model calls were made — a replay is NOT a model invocation`,
    },
    modelIdentity: () => modelIdentity,
    buildFrozenInput: (source) => buildDomainFrozenInput(source),
    plan: (input, budgetOverride) => {
      const budget: AnalyzerPlannerBudget = { ...DOMAIN_PLANNER_BUDGET, ...(budgetOverride ?? {}) };
      const budgetProblem = validatePlannerBudget(budget);
      if (budgetProblem !== null) return budgetProblem;
      const shards: AnalyzerShard[] = DOMAIN_SHARD_IDS.map((shardId) => {
        const base: AnalyzerShard = {
          shardId,
          kind: "map",
          level: 0,
          inputHash: input.inputHash,
          promptHash: "",
          estimatedInputTokens: 0,
          estimatedOutputTokens: 0,
        };
        const prompt = domainShardPrompt(base, input);
        return {
          ...base,
          promptHash: sha256Hex(prompt),
          estimatedInputTokens: estimatePromptTokens(prompt),
          estimatedOutputTokens: domainShardOutputReservation(Math.ceil(budget.outputReserveTokens / DOMAIN_SHARD_IDS.length)),
        };
      });
      const estimatedTokens = shards.reduce((sum, s) => sum + s.estimatedInputTokens + s.estimatedOutputTokens, 0);
      // The reserve lives INSIDE the context window (see `validatePlannerBudget`).
      const capacity = plannerCapacityTokens(budget);
      const tooBig = shards.filter((s) => s.estimatedInputTokens + s.estimatedOutputTokens > capacity);
      if (tooBig.length > 0) {
        return refuseAnalyzer(
          "plan-unbuildable",
          tooBig[0].shardId,
          `the shard needs ${tooBig[0].estimatedInputTokens + tooBig[0].estimatedOutputTokens} token(s) but the budget allows ${capacity} — a plan that does not fit is refused by name, ⛔ never truncated`,
        );
      }
      return { ok: true, value: { fingerprint: fingerprintPlan(input.inputHash, budget, shards), budget, estimatedTokens, shards } };
    },
    promptFor: (shard, input) => domainShardPrompt(shard, input),
    requestFor: (shard, input) => ({
      kind: "analyzer-shard",
      shardKind: shard.kind,
      shardLevel: shard.level,
      id: domainReplayKey(input.inputHash, shard.shardId),
      shardId: shard.shardId,
      inputHash: input.inputHash,
      prompt: domainShardPrompt(shard, input),
      // ⛔ THE ACCEPTED PLAN'S OWN RESERVATION, never the shipping default. A handoff approved at
      // `contextTokens=2500 / outputReserveTokens=2000` plans 1024 output tokens per shard; asking
      // the caller for the DEFAULT budget's 4000 meant the accepted budget stopped at the manifest
      // and never reached the actual request (independent refutation case A). `plan` and
      // `requestFor` now read ONE reservation function, so they cannot disagree about it.
      maxOutputTokens: domainShardOutputReservation(shard.estimatedOutputTokens),
    }),
    // ⛔ A REPLAY'S CALLER: it awaits, and it answers with the RECORDED bytes. `invocations: 0` is
    // the reading that keeps 「重放」 and 「模型调用」 apart all the way into the usage block.
    call: async (request) => {
      const recorded = Object.prototype.hasOwnProperty.call(responses, request.id) ? responses[request.id] : null;
      return {
        text: recorded === null ? null : JSON.stringify(recorded),
        attempts: 1,
        invocations: 0,
        reused: false,
        servedModel: null,
        terminal: "ok",
      };
    },
    decode: (shard, input, text) => {
      const key = domainReplayKey(input.inputHash, shard.shardId);
      if (typeof text !== "string" || text === "") {
        return refuseAnalyzer(
          "answer-absent",
          key,
          `no recorded answer exists for frozen input ${input.inputHash.slice(0, 12)}… shard ${JSON.stringify(shard.shardId)} — the domain GENERATOR is not implemented at this stage, so a run without a recorded answer is refused by name (⛔ never an empty successful report)`,
        );
      }
      let payload: unknown;
      try {
        payload = JSON.parse(text);
      } catch (e) {
        return refuseAnalyzer("answer-invalid", key, `the answer is not JSON (${(e as Error).message}) — a malformed answer is refused by name, ⛔ never read as an empty one`);
      }
      const shapeProblem = domainShardAnswerShape(shard.shardId, payload);
      if (shapeProblem !== null) return refuseAnalyzer("answer-invalid", key, shapeProblem);
      return { ok: true, value: { payload, digest: sha256Hex(canonicalJson(payload)) } };
    },
    assemble: (input, plan, answers) => {
      const byShard = new Map<string, Record<string, unknown>>();
      for (const shard of plan.shards) {
        const payload = answers.get(shard.shardId);
        const shapeProblem = domainShardAnswerShape(shard.shardId, payload);
        if (payload === undefined) {
          return refuseAnalyzer("answer-absent", shard.shardId, `the reduce has no answer for planned shard ${JSON.stringify(shard.shardId)} — a deterministic reduce over a partial plan would publish a partial document`);
        }
        if (shapeProblem !== null) return refuseAnalyzer("answer-invalid", shard.shardId, shapeProblem);
        byShard.set(shard.shardId, payload as Record<string, unknown>);
      }
      const sources = byShard.get("domain:sources");
      const semantics = byShard.get("domain:semantics");
      if (!sources || !semantics) {
        return refuseAnalyzer("answer-absent", "domain-report", "the two shard halves are both required to assemble one document");
      }
      return {
        ok: true,
        value: {
          schema: DOMAIN_HISTORY_SCHEMA,
          contractVersion: DOMAIN_HISTORY_CONTRACT_VERSION,
          producerVersion: DOMAIN_HISTORY_PRODUCER_VERSION,
          selection: sources.selection,
          coverage: sources.coverage,
          taskSemantics: semantics.taskSemantics,
          themes: semantics.themes,
          relations: semantics.relations,
          developments: semantics.developments,
          openItems: semantics.openItems,
          comparison: semantics.comparison,
        },
      };
    },
    stamp: (body, identity) => {
      if (!isPlainRecord(body)) return refuseAnalyzer("answer-invalid", "report-body", "the assembled body must be an object");
      const scopeProblem = typeof identity.workspaceScope === "string" && identity.workspaceScope !== "" ? null : "the report identity carries no workspace scope";
      if (scopeProblem !== null) return refuseAnalyzer("input-unreadable", "identity", scopeProblem);
      const modelCalls = Number.isInteger(identity.modelCalls) && identity.modelCalls > 0 ? identity.modelCalls : 0;
      // A CLONE: re-scoping rewrites the evidence locators, and the recorded answer this body came
      // from is the caller's data (and, on a cache hit, the payload the store must keep verbatim).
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
        analysis: { kind: DOMAIN_ANALYZER_KIND, synthesis: modelCalls > 0 ? "model" : "none", modelCalls },
      }));
      // Re-scope the recorded evidence to THIS workspace (see `restampScope`).
      restampScope(document, identity.workspaceScope);
      const reportHash = computeReportHash(document as never);
      const identityBlock = document.identity as Record<string, unknown>;
      identityBlock.reportHash = reportHash;
      identityBlock.reportId = domainReportIdFor(reportHash);
      return {
        ok: true,
        value: { report: document, reportId: domainReportIdFor(reportHash), reportHash },
      };
    },
    validate: (report) => {
      const result = validateDomainReport(report);
      if (result.ok) return { ok: true };
      return { ok: false, code: result.issues[0]?.code ?? "domain-report-invalid", issues: result.issues };
    },
  };
}

/** The LEGACY claims analyzer's registration record. It has NO adapter methods because the runtime
 *  executes the claims pipeline itself (`report-service.ts` owns that path); registering it keeps
 *  the kind resolvable and `--kind report-claims` an explicit, accepted request. */
export const LEGACY_CLAIMS_KIND: AnalysisKind = DEFAULT_ANALYSIS_KIND;

/** The SHIPPING registry: the legacy claims analyzer and NOTHING else. ⛔ The domain replay adapter
 *  is deliberately absent — a recorded-answer adapter in the shipping registry would let a caller
 *  read 「可以运行」 as 「有生成器」, which is exactly the capability lie Q1/Q3 exist to prevent. A
 *  test/drill/checker registers the replay adapter into its OWN registry and passes it in. */
export function shippingAnalyzerAdapters(): AnalyzerAdapterRegistry {
  return createAnalyzerAdapterRegistry();
}

/** Is this report a DOMAIN report the contract accepts? Used by readers that must not guess. */
export function validateDomainArtifact(report: unknown): { ok: true } | { ok: false; code: string; issues: ValidationIssue[] } {
  const result = validateDomainReport(report);
  if (result.ok) return { ok: true };
  return { ok: false, code: result.issues[0]?.code ?? "domain-report-invalid", issues: result.issues };
}

export type { DomainHistoryReport };
