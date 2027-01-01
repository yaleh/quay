// status-assessment.ts — PEC-007: what is DONE, what is ACCEPTED, what is still OPEN — with both
// polarities of evidence kept, and with nothing ever closed on the strength of a judgement.
//
// ── WHY THIS IS NOT `task.status === "done"` ────────────────────────────────────────────────────
// A task board records that a task was marked complete. It does not record that the user accepted
// the result, that every acceptance criterion was actually satisfied, or that no refuting reading
// exists. The first real regression (ClaudeCodeUI, 2026-12-13 → 2026-12-27) is exactly that shape:
// the original requirement was "open the Architecture tab on a function-only session and SEE the
// graph"; `architecture-empty-state-scope-causes` shipped with status `done`, every AC checked — and
// its ACs never mentioned the default view (its `## Plan` §非目标 says verbatim `不改默认 filter
// （functions 仍默认关闭）`). The user therefore still had to click a button, and the next task opens
// by saying so. A completion bit read alone would have called that finished. So completion and
// acceptance are DIFFERENT readings, taken from different carriers, and this module keeps both.
//
// ── 状态词汇 (closed; every word has exactly ONE meaning) ──────────────────────────────────────
//   done                      the task store reports `status=done`. A BOARD FACT — nothing more.
//   accepted                  done ∧ an explicit acceptance decision WITH re-readable evidence ∧
//                             the negative side was actually evaluated (claim layer + full coverage)
//                             ∧ zero opposing evidence ∧ zero open residual. NEVER inferred from
//                             `done`, and never inferred from the mere absence of opposing evidence
//                             (硬规则 5: absence only counts where the source is complete).
//   open                      there is unclosed work: the task is not done, or the claim layer
//                             carries an open residual / an unresolved edge.
//   blocked                   the task store reports `needs-human`: progress waits on a human act.
//   unknown                   the assessment COULD NOT BE MADE (no task-status reading, or a status
//                             word this module does not know). Not a synonym for "fine" and not a
//                             synonym for "not done" (硬规则 3b: "could not look" must not share an
//                             output with "looked and it passed").
//   done_with_open_evidence   CONFLICT: done, and AT THE SAME TIME opposing evidence or an open
//                             residual exists. Its own value, because resolving it by picking a side
//                             is precisely the failure this task exists to prevent.
//
//   The five lowercase words above the line are the DIMENSIONS (each read separately, `yes` / `no` /
//   `not-evaluated`); `done_with_open_evidence` is the only COMPOSITE terminal state. One assessment
//   can therefore read `done=yes` and `accepted=no` at the same time — that pair is the reading.
//
// ── NOT-AUTO-CLOSE ─────────────────────────────────────────────────────────────────────────────
//   `assessStatus()` is a pure, read-only derivation: it never writes a residual's state, never
//   flips a task's status, and never emits a residual marked `closed`. Closing a residual is an
//   explicit act recorded in the claim layer (PEC-006 owns `RESIDUAL_STATES`); an assessment that
//   closed what it judged would be witness, judge and executioner in one object. The function is
//   total over frozen inputs and side-effect free, and the PEC-007 checker asserts both behaviourally
//   (frozen input unchanged, residual states copied through verbatim, fixed output key set).
//
// ── WHAT THIS MODULE DOES NOT DO ───────────────────────────────────────────────────────────────
// · It does not judge whether a CLAIM is true. It records the claim layer's stance edges as evidence
//   with the polarity PEC-006 gave them, and it refuses to read `supports` as acceptance.
// · It does not create tasks, todos, or proposals (PEC-006 gates that path; nothing here can mint a
//   `task_todo`).
// · It does not own the task store. The task status arrives as a READING (`TaskStatusReading`), the
//   caller says where it was read from, and this module has no writer to hand.
// · It does not define the graph vocabulary. Classes/edges/residual states come from
//   `claim-residual.ts` + `graph-contract.ts`; the stance→polarity table below is exhaustive over
//   `CLAIM_EDGE_KINDS` (the checker fails if a new kind appears unmapped).

import { validateEvidenceRef } from "./contract/graph-contract.ts";
import type { ContractIssue, Coverage, GraphEvidenceRef, GraphRelation } from "./contract/graph-contract.ts";
import { CLAIM_EDGE_KINDS, residualClosureOf, readClaimLayer, residualReadings } from "./claim-residual.ts";
import type { ClaimEdgeKind, ClaimLayerReading, ResidualReading } from "./claim-residual.ts";
import type { GraphStoreFile, IncompleteItem } from "./graph-store.ts";

// ── VERSION + CLOSED VOCABULARY ───────────────────────────────────────────────────────────────

/** The assessment's schema word, persisted next to whatever projection consumes it (PEC-008). */
export const STATUS_ASSESSMENT_VERSION = "quay-pec-status-assessment/v1";

/** The five words that are read INDEPENDENTLY of each other. */
export const ASSESSMENT_DIMENSIONS = ["done", "accepted", "open", "blocked", "unknown"] as const;
export type AssessmentDimension = (typeof ASSESSMENT_DIMENSIONS)[number];

/** The terminal state. Six values: the five dimensions can also be a terminal state on their own,
 *  plus the composite conflict state, which is deliberately NOT one of the dimensions. */
export const ASSESSMENT_STATES = ["done", "accepted", "open", "blocked", "unknown", "done_with_open_evidence"] as const;
export type AssessmentState = (typeof ASSESSMENT_STATES)[number];

/** Named so "the conflict has its own value" cannot be re-read as "one of the five wins". */
export const ASSESSMENT_CONFLICT_STATE = "done_with_open_evidence";

export const ASSESSMENT_POLARITIES = ["supporting", "opposing", "neutral"] as const;
export type AssessmentPolarity = (typeof ASSESSMENT_POLARITIES)[number];

export const ASSESSMENT_EVIDENCE_SOURCES = ["task-status", "claim-edge", "residual", "acceptance", "adverse-signal"] as const;
export type AssessmentEvidenceSource = (typeof ASSESSMENT_EVIDENCE_SOURCES)[number];

/** What an adverse signal can be about. `ac-omission` is the ClaudeCodeUI shape: the completed
 *  task's acceptance criteria never mentioned the requirement it was supposed to satisfy. */
export const ADVERSE_SIGNAL_KINDS = ["user-dissatisfaction", "ac-omission", "contrary-reading"] as const;
export type AdverseSignalKind = (typeof ADVERSE_SIGNAL_KINDS)[number];

/** The task-status words this module understands. An unknown word is reported as `unknown`, never
 *  coerced into `done` or `open` (a status this reader does not understand is not a status it can
 *  judge). */
export const KNOWN_TASK_STATUSES = ["todo", "ready", "done", "needs-human", "superseded"] as const;

/** The output's key set, frozen as data so a consumer (PEC-008) can rely on the shape and so
 *  nothing writable can be added without this list changing. */
export const ASSESSMENT_OUTPUT_KEYS = [
  "schema",
  "subject",
  "state",
  "conflict",
  "dimensions",
  "evidence",
  "residuals",
  "unevaluated",
  "coverage",
  "readings",
  "evaluatedAt",
] as const;

/** How each claim-layer stance bears on the assessment. EXHAUSTIVE over `CLAIM_EDGE_KINDS` (the
 *  checker fails if a kind is added without a row): a stance word that silently stopped being
 *  counted would make "no opposing evidence" unfalsifiable.
 *
 *  `qualifies` and `undetermined` are NEUTRAL on purpose — the first says the claim holds only in
 *  part (neither support nor opposition), and the second says nobody judged the stance at all. Put
 *  either of them in `supporting` and a stance nobody took would read as agreement. */
export const CLAIM_STANCE_BEARING: Readonly<Record<ClaimEdgeKind, { polarity: AssessmentPolarity; dimension: AssessmentDimension; note: string }>> = {
  supports: { polarity: "supporting", dimension: "accepted", note: "the layer asserts this advances the goal — it is NOT the user's acceptance" },
  opposes: { polarity: "opposing", dimension: "accepted", note: "the layer asserts this works against the goal" },
  refutes: { polarity: "opposing", dimension: "accepted", note: "the layer asserts the target is refuted" },
  qualifies: { polarity: "neutral", dimension: "accepted", note: "a qualified claim is neither support nor opposition" },
  undetermined: { polarity: "neutral", dimension: "accepted", note: "nobody judged the stance — it cannot stand in for support" },
  unresolved: { polarity: "opposing", dimension: "open", note: "the gap is still unresolved" },
  partially_resolved: { polarity: "opposing", dimension: "open", note: "partially closed is still open" },
};

// ── INPUTS ────────────────────────────────────────────────────────────────────────────────────

/** A task status as the store reported it, with provenance. `readFrom` is a STRING on purpose: the
 *  assessment should not need a provider handle (and must not be able to reach one to write with). */
export interface TaskStatusReading {
  taskId: string;
  /** Exactly the store's word. Never normalised here. */
  status: string;
  /** Where it was read (`provider:native merge-target:develop`, `tasks/PEC-007.md`, …). */
  readFrom: string;
  /** Re-readable citation for the status (e.g. a task-section ref to the frontmatter line). */
  evidenceRefs?: GraphEvidenceRef[];
}

/** An explicit acceptance act. `evidenceRefs` must be non-empty AND validate against the contract's
 *  own evidence validator — an acceptance nobody can re-read is not an acceptance (硬规则 3b). */
export interface AcceptanceDecision {
  decisionId: string;
  acceptedBy: string;
  acceptedAt: string;
  evidenceRefs: GraphEvidenceRef[];
}

/** A signal FROM the source that the work is not accepted. It is evidence, not a verdict: it is
 *  recorded with its polarity and its refs, and it never closes or opens anything by itself. */
export interface AdverseSignal {
  signalId: string;
  kind: AdverseSignalKind;
  detail: string;
  evidenceRefs: GraphEvidenceRef[];
  /** Which reading it pulls against; `accepted` unless the signal is about unclosed work. */
  dimension?: AssessmentDimension;
}

export interface AssessmentSubject {
  subjectId: string;
  kind: "goal" | "theme" | "task";
  label?: string;
  /** The ORIGINAL requirement, as re-readable refs. Kept in the output so "done but not accepted"
   *  can always be traced back to what was actually asked for (AC4). */
  requirementRefs?: GraphEvidenceRef[];
}

export interface StatusAssessmentInput {
  subject: AssessmentSubject;
  /** `undefined` = nobody looked; `null` = looked, there is no such task. The two are reported as
   *  different reasons, and both leave `done` not-evaluated. */
  taskStatus?: TaskStatusReading | null;
  /** PEC-006's reading. `null` = looked, no claim layer; `undefined` = not looked. */
  claimLayer?: ClaimLayerReading | null;
  /** PEC-006's residual readings (`residualReadings(store)`). */
  residuals?: readonly ResidualReading[] | null;
  /** `undefined` = never looked for acceptance records (⇒ accepted is not-evaluated); `[]` = looked,
   *  none exists (⇒ accepted is `no`). The distinction is the whole point of 硬规则 6. */
  acceptances?: readonly AcceptanceDecision[] | null;
  adverseSignals?: readonly AdverseSignal[] | null;
  /** Override the claim layer's coverage (rarely needed; the reading's own coverage wins). */
  coverage?: Coverage | null;
  /** Caller-supplied instant. NOT stamped from the clock: the function stays pure, and two runs on
   *  the same input must be byte-identical. */
  evaluatedAt?: string | null;
}

// ── OUTPUTS ──────────────────────────────────────────────────────────────────────────────────

export type DimensionValue = "yes" | "no" | "not-evaluated";

export interface DimensionReading {
  value: DimensionValue;
  reason: string;
}

export interface AssessmentEvidence {
  dimension: AssessmentDimension;
  polarity: AssessmentPolarity;
  source: AssessmentEvidenceSource;
  /** Human-readable statement of WHAT this is (the stance word, the residual state, the signal kind). */
  detail: string;
  refs: GraphEvidenceRef[];
  /** Set for `claim-edge` items: the claim layer's relation id. */
  edgeId?: string;
  /** Set for `claim-edge` items: the stance word, so a consumer never has to parse `detail`. */
  kind?: string;
  /** Set for `residual` items and `adverse-signal` items: the id it came from. */
  sourceId?: string;
}

export interface ResidualBuckets {
  open: ResidualReading[];
  closed: ResidualReading[];
  unknown: ResidualReading[];
  counts: { open: number; closed: number; unknown: number; total: number };
}

export interface StatusAssessment {
  schema: typeof STATUS_ASSESSMENT_VERSION;
  subject: AssessmentSubject;
  state: AssessmentState;
  /** `true` iff `state === done_with_open_evidence` — spelled out so no consumer has to remember. */
  conflict: boolean;
  dimensions: Record<AssessmentDimension, DimensionReading>;
  evidence: {
    supporting: AssessmentEvidence[];
    opposing: AssessmentEvidence[];
    neutral: AssessmentEvidence[];
  };
  residuals: ResidualBuckets;
  /** Everything the assessment could NOT evaluate, named. Never empty when the assessment had to
   *  fall back to `not-evaluated` anywhere — that is the invariant a consumer can rely on. */
  unevaluated: IncompleteItem[];
  coverage: Coverage;
  readings: {
    taskStatus: string | null;
    taskStatusReadFrom: string | null;
    claimLayerGraphId: string | null;
    relationState: string;
    relationCount: number | null;
    acceptanceRecords: number | null;
    adverseSignals: number;
  };
  evaluatedAt: string | null;
}

// ── SMALL HELPERS ────────────────────────────────────────────────────────────────────────────

function emptyDimensions(): Record<AssessmentDimension, DimensionReading> {
  return {
    done: { value: "not-evaluated", reason: "not computed" },
    accepted: { value: "not-evaluated", reason: "not computed" },
    open: { value: "not-evaluated", reason: "not computed" },
    blocked: { value: "not-evaluated", reason: "not computed" },
    unknown: { value: "not-evaluated", reason: "not computed" },
  };
}

function unknownCoverage(note: string): Coverage {
  return { state: "unknown", scope: "unknown", includedSources: [], excludedSources: [], note };
}

/** A ref is usable only if the CONTRACT's own validator accepts it AND it names an excerpt hash that
 *  can be re-computed. One judge (the contract), not a local opinion about ref shape. */
function usableRefs(refs: unknown): { refs: GraphEvidenceRef[]; rejected: number } {
  const accepted: GraphEvidenceRef[] = [];
  let rejected = 0;
  if (!Array.isArray(refs)) return { refs: accepted, rejected };
  for (const [index, raw] of refs.entries()) {
    const issues: ContractIssue[] = [];
    const validated = validateEvidenceRef(raw, issues, `evidenceRefs[${index}]`);
    if (validated === null || issues.length > 0) {
      rejected += 1;
      continue;
    }
    accepted.push(validated);
  }
  return { refs: accepted, rejected };
}

// ── THE ASSESSMENT ───────────────────────────────────────────────────────────────────────────

/**
 * Assess one subject. Read-only and pure: the input is never written to, the output is plain JSON,
 * and running it twice on equal inputs yields deep-equal results (the checker asserts all three).
 *
 * Precedence of the terminal state (first match wins, written down because a precedence that lives
 * only in `if` order changes silently):
 *   1. blocked                  — the store says `needs-human`
 *   2. unknown                  — completion was never read
 *   3. done_with_open_evidence  — done ∧ (opposing evidence ∨ open residual)
 *   4. accepted                 — done ∧ accepted=yes
 *   5. done                     — done, nothing opposed it, nothing accepted it
 *   6. open                     — the store read a non-done status
 */
export function assessStatus(input: StatusAssessmentInput): StatusAssessment {
  const problems: IncompleteItem[] = [];
  const supporting: AssessmentEvidence[] = [];
  const opposing: AssessmentEvidence[] = [];
  const neutral: AssessmentEvidence[] = [];

  // ── 1. the task status: the ONLY source of `done` / `blocked` ──
  const taskStatus = input ? input.taskStatus : undefined;
  const statusWord = taskStatus && typeof taskStatus.status === "string" ? taskStatus.status : null;
  const statusKnown = statusWord !== null && (KNOWN_TASK_STATUSES as readonly string[]).includes(statusWord);
  let doneReading: DimensionReading;
  let blockedReading: DimensionReading;

  if (taskStatus === undefined) {
    doneReading = { value: "not-evaluated", reason: "no task-status reading was supplied — `done` was not looked at" };
    problems.push({ aspect: "taskStatus", reason: "no task-status reading was supplied; a missing reading is 'not looked', not 'not done'", affectedNodeIds: [] });
  } else if (taskStatus === null) {
    doneReading = { value: "not-evaluated", reason: "the caller looked and found no task for this subject — completion is undefined, not false" };
    problems.push({ aspect: "taskStatus", reason: "no task exists for the subject, so `done` has no reading", affectedNodeIds: [] });
  } else if (!statusKnown) {
    doneReading = { value: "not-evaluated", reason: `the store reports status=${JSON.stringify(statusWord)}, which this assessment does not know — not coerced into done/open` };
    problems.push({ aspect: "taskStatus.status", reason: `unknown task-status word ${JSON.stringify(statusWord)} — the assessment refuses to guess`, affectedNodeIds: [] });
  } else {
    doneReading = statusWord === "done" ? { value: "yes", reason: `the store reports status=done (read from ${taskStatus.readFrom})` } : { value: "no", reason: `the store reports status=${statusWord} (read from ${taskStatus.readFrom})` };
  }

  if (statusKnown) {
    blockedReading = statusWord === "needs-human" ? { value: "yes", reason: `the store reports status=needs-human (read from ${taskStatus.readFrom})` } : { value: "no", reason: `the store reports status=${statusWord}, which is not needs-human` };
  } else {
    blockedReading = { value: "not-evaluated", reason: statusWord === null ? "no task-status reading — `blocked` was not looked at" : `unknown task-status word ${JSON.stringify(statusWord)}` };
  }

  if (taskStatus && typeof taskStatus === "object" && statusKnown) {
    const statusRefs = usableRefs(taskStatus.evidenceRefs);
    if (statusRefs.rejected > 0) {
      problems.push({ aspect: "taskStatus.evidenceRefs", reason: `${statusRefs.rejected} task-status ref(s) did not validate against the contract — the status is recorded without them`, affectedNodeIds: [] });
    }
    if (statusWord === "done" || statusWord === "needs-human") {
      supporting.push({
        dimension: statusWord === "done" ? "done" : "blocked",
        polarity: "supporting",
        source: "task-status",
        detail: `status=${statusWord} read from ${taskStatus.readFrom}`,
        refs: statusRefs.refs,
        sourceId: taskStatus.taskId,
      });
    }
  }

  // ── 2. the claim layer: supporting / opposing / neutral, with the polarity PEC-006 gave it ──
  const claimLayer = input ? input.claimLayer : undefined;
  const relationReading = claimLayer && claimLayer.relations ? claimLayer.relations : null;
  const relations: GraphRelation[] = relationReading && Array.isArray(relationReading.relations) ? relationReading.relations : [];
  const relationState = relationReading ? String(relationReading.state) : "unknown";
  const negativeSideEvaluated = claimLayer !== undefined && claimLayer !== null && relationState === "evaluated";

  if (claimLayer === undefined) {
    problems.push({ aspect: "claimLayer", reason: "no claim layer was supplied — opposing and open evidence were not looked at", affectedNodeIds: [] });
  } else if (claimLayer === null) {
    problems.push({ aspect: "claimLayer", reason: "the caller looked and found no claim layer — the absence of opposing evidence is not a finding", affectedNodeIds: [] });
  } else if (relationState !== "evaluated") {
    problems.push({
      aspect: "claimLayer.relations",
      reason: `the claim layer's relation reading is ${JSON.stringify(relationState)} (${relationReading.reason ?? "no reason recorded"}) — "no opposing evidence" cannot be concluded from an unread relation set`,
      affectedNodeIds: [],
    });
  }

  for (const relation of relations) {
    const kind = typeof relation.kind === "string" ? relation.kind : null;
    if (kind === null || !(CLAIM_EDGE_KINDS as readonly string[]).includes(kind)) continue;
    const bearing = CLAIM_STANCE_BEARING[kind as ClaimEdgeKind];
    const refs = usableRefs(relation.evidenceRefs);
    if (refs.rejected > 0) {
      problems.push({ aspect: `claim-edge:${relation.id}`, reason: `${refs.rejected} ref(s) on the edge did not validate against the contract`, affectedNodeIds: [] });
    }
    if (refs.refs.length === 0) {
      problems.push({ aspect: `claim-edge:${relation.id}`, reason: `the ${kind} edge carries no re-readable evidence — it is recorded with its stance and NO citation`, affectedNodeIds: [] });
    }
    const item: AssessmentEvidence = {
      dimension: bearing.dimension,
      polarity: bearing.polarity,
      source: "claim-edge",
      detail: `${kind} edge ${relation.id} (${bearing.note})`,
      refs: refs.refs,
      edgeId: typeof relation.id === "string" ? relation.id : "",
      kind,
    };
    if (bearing.polarity === "supporting") supporting.push(item);
    else if (bearing.polarity === "opposing") opposing.push(item);
    else neutral.push(item);
  }

  // ── 3. residuals: open / closed / unreadable, counted separately ──
  const buckets: ResidualBuckets = { open: [], closed: [], unknown: [], counts: { open: 0, closed: 0, unknown: 0, total: 0 } };
  const residualInput = input ? input.residuals : undefined;
  if (Array.isArray(residualInput)) {
    for (const residual of residualInput) {
      if (!residual || typeof residual !== "object") {
        problems.push({ aspect: "residuals", reason: "a residual reading that is not an object was skipped", affectedNodeIds: [] });
        continue;
      }
      const closure = residualClosureOf(residual.state);
      const residualRefs = usableRefs(residual.evidenceRefs);
      if (residualRefs.rejected > 0) {
        problems.push({ aspect: `residual:${String(residual.residualId ?? "")}`, reason: `${residualRefs.rejected} ref(s) on the residual did not validate against the contract`, affectedNodeIds: [] });
      }
      const reading: ResidualReading = {
        residualId: String(residual.residualId ?? ""),
        state: residual.state,
        description: String(residual.description ?? ""),
        category: residual.category ?? null,
        evidenceRefs: residualRefs.refs,
      };
      buckets[closure].push(reading);
      if (closure === "open") {
        if (residualRefs.refs.length === 0) {
          problems.push({ aspect: `residual:${reading.residualId}`, reason: "the open residual cites no re-readable evidence — it still counts as open, but it cannot be audited", affectedNodeIds: [] });
        }
        opposing.push({
          dimension: "open",
          polarity: "opposing",
          source: "residual",
          detail: `residual ${reading.residualId} is ${reading.state}: ${reading.description}`.trim(),
          refs: reading.evidenceRefs,
          sourceId: reading.residualId,
        });
      } else if (closure === "unknown") {
        problems.push({
          aspect: `residual:${reading.residualId}`,
          reason: `the residual's closure state is unreadable (${JSON.stringify(residual.state)}) — it is neither open nor closed, so no closure can be concluded`,
          affectedNodeIds: [],
        });
        neutral.push({ dimension: "open", polarity: "neutral", source: "residual", detail: `residual ${reading.residualId} closure state unreadable`, refs: reading.evidenceRefs, sourceId: reading.residualId });
      } else {
        neutral.push({ dimension: "open", polarity: "neutral", source: "residual", detail: `residual ${reading.residualId} is closed`, refs: reading.evidenceRefs, sourceId: reading.residualId });
      }
    }
    buckets.counts = { open: buckets.open.length, closed: buckets.closed.length, unknown: buckets.unknown.length, total: buckets.open.length + buckets.closed.length + buckets.unknown.length };
  } else {
    problems.push({ aspect: "residuals", reason: "no residual readings were supplied — the residual graph was not looked at", affectedNodeIds: [] });
  }

  // ── 4. adverse signals: the user's "still not right" is EVIDENCE, never a verdict ──
  const signals = Array.isArray(input ? input.adverseSignals : undefined) ? input.adverseSignals : [];
  if (input && input.adverseSignals === undefined) {
    problems.push({ aspect: "adverseSignals", reason: "adverse signals were not looked for — their absence is not a finding", affectedNodeIds: [] });
  }
  for (const signal of signals) {
    if (!signal || typeof signal !== "object") continue;
    const refs = usableRefs(signal.evidenceRefs);
    if (refs.rejected > 0) {
      problems.push({ aspect: `adverse-signal:${signal.signalId}`, reason: `${refs.rejected} ref(s) did not validate against the contract`, affectedNodeIds: [] });
    }
    if (refs.refs.length === 0) {
      problems.push({ aspect: `adverse-signal:${signal.signalId}`, reason: "the signal carries no re-readable evidence — it still counts against acceptance (an uncited complaint is not silence), but it cannot be audited", affectedNodeIds: [] });
    }
    opposing.push({
      dimension: signal.dimension && (ASSESSMENT_DIMENSIONS as readonly string[]).includes(signal.dimension) ? signal.dimension : "accepted",
      polarity: "opposing",
      source: "adverse-signal",
      detail: `${signal.kind ?? "adverse-signal"}: ${String(signal.detail ?? "").trim()}`,
      refs: refs.refs,
      sourceId: typeof signal.signalId === "string" ? signal.signalId : "",
    });
  }

  // ── 5. acceptances: explicit act + re-readable evidence, or it is not acceptance ──
  // The coverage used here is the RESOLVED one (explicit override, else the claim layer's own):
  // "no opposing evidence" is a finding about the source's completeness, so an incomplete source
  // cannot support it (硬规则 5).
  const coverage = input && input.coverage ? input.coverage : claimLayer && claimLayer.coverage ? claimLayer.coverage : unknownCoverage("no claim layer was supplied, so the assessment has no coverage reading of its own");
  const acceptanceInput = input ? input.acceptances : undefined;
  const acceptanceRecords: readonly AcceptanceDecision[] = Array.isArray(acceptanceInput) ? acceptanceInput : [];
  let acceptedReading: DimensionReading;
  if (acceptanceInput === undefined || acceptanceInput === null) {
    acceptedReading = { value: "not-evaluated", reason: "acceptance records were never looked for — an unrecorded acceptance is not an inferred one (硬规则 6)" };
    if (acceptanceInput === undefined) problems.push({ aspect: "acceptances", reason: "acceptance records were not looked for", affectedNodeIds: [] });
  } else {
    const usable: AcceptanceDecision[] = [];
    for (const record of acceptanceRecords) {
      if (!record || typeof record !== "object") continue;
      const hasIdentity = typeof record.decisionId === "string" && record.decisionId !== "" && typeof record.acceptedBy === "string" && record.acceptedBy !== "";
      const refs = usableRefs(record.evidenceRefs);
      if (!hasIdentity || refs.refs.length === 0 || refs.rejected > 0) {
        problems.push({
          aspect: `acceptance:${typeof record.decisionId === "string" ? record.decisionId : "?"}`,
          reason: `an acceptance record needs a decisionId + acceptedBy and at least one contract-valid evidence ref (got ${refs.refs.length} usable, ${refs.rejected} rejected) — it is not counted as acceptance`,
          affectedNodeIds: [],
        });
        continue;
      }
      usable.push({ ...record, evidenceRefs: refs.refs });
      supporting.push({
        dimension: "accepted",
        polarity: "supporting",
        source: "acceptance",
        detail: `acceptance ${record.decisionId} by ${record.acceptedBy}${record.acceptedAt ? ` at ${record.acceptedAt}` : ""}`,
        refs: refs.refs,
        sourceId: record.decisionId,
      });
    }
    if (usable.length === 0) {
      acceptedReading = { value: "no", reason: `acceptance was looked for and ${acceptanceRecords.length} record(s) exist, none of them usable as acceptance` };
    } else if (!negativeSideEvaluated) {
      acceptedReading = { value: "not-evaluated", reason: "an acceptance is recorded, but the negative side was not evaluated (no evaluated claim layer) — 'no opposing evidence' cannot be concluded" };
    } else if (coverage.state !== "full") {
      acceptedReading = { value: "not-evaluated", reason: `an acceptance is recorded, but coverage is ${JSON.stringify(coverage.state)} — absence of opposing evidence only counts where the source is complete (硬规则 5)` };
    } else if (opposing.length > 0) {
      acceptedReading = { value: "no", reason: `${opposing.length} opposing evidence item(s) coexist with the acceptance record — the acceptance is contested, not granted` };
    } else if (buckets.counts.open > 0) {
      acceptedReading = { value: "no", reason: `${buckets.counts.open} residual(s) are still open — a goal with open gaps is not accepted` };
    } else if (buckets.counts.unknown > 0) {
      acceptedReading = { value: "not-evaluated", reason: `${buckets.counts.unknown} residual(s) have an unreadable closure state — 'no open gap' cannot be concluded` };
    } else {
      acceptedReading = { value: "yes", reason: `acceptance ${usable.map((record) => record.decisionId).join(", ")} with re-readable evidence; claim layer evaluated with 0 opposing items and 0 open residuals` };
    }
  }

  // ── 6. open ──
  let openReading: DimensionReading;
  if (buckets.counts.open > 0 || opposing.length > 0) {
    openReading = { value: "yes", reason: `${buckets.counts.open} open residual(s) and ${opposing.length} opposing evidence item(s)` };
  } else if (doneReading.value === "no") {
    openReading = { value: "yes", reason: `the store reports a non-done status (${statusWord}); the work itself is unclosed` };
  } else if (!negativeSideEvaluated) {
    openReading = { value: "not-evaluated", reason: "no evaluated claim layer — whether an open gap exists was not looked at" };
  } else if (buckets.counts.unknown > 0) {
    openReading = { value: "not-evaluated", reason: `${buckets.counts.unknown} residual(s) unreadable` };
  } else {
    openReading = { value: "no", reason: "the claim layer is evaluated with 0 open residuals and 0 opposing evidence items" };
  }

  // ── 7. terminal state (the documented precedence) ──
  let state: AssessmentState;
  if (blockedReading.value === "yes") state = "blocked";
  else if (doneReading.value === "not-evaluated") state = "unknown";
  else if (doneReading.value === "yes") {
    if (opposing.length > 0 || buckets.counts.open > 0) state = ASSESSMENT_CONFLICT_STATE;
    else if (acceptedReading.value === "yes") state = "accepted";
    else state = "done";
  } else state = "open";

  // ── 8. the `unknown` dimension is the reading of the READING: "could not assess" ──
  const dimensions = emptyDimensions();
  dimensions.done = doneReading;
  dimensions.accepted = acceptedReading;
  dimensions.open = openReading;
  dimensions.blocked = blockedReading;
  dimensions.unknown = state === "unknown"
    ? { value: "yes", reason: doneReading.reason }
    : { value: "no", reason: `the assessment was made (${state}): completion was read and the precedence resolved` };

  // The subject's own requirement refs are carried through only when they are re-readable, and a
  // rejected one is RECORDED rather than dropped: the link back to what was actually asked for must
  // not disappear because its citation broke (硬规则 3b / 5).
  const requirementRefs: GraphEvidenceRef[] = [];
  if (input && input.subject && Array.isArray(input.subject.requirementRefs)) {
    const usableRequirements = usableRefs(input.subject.requirementRefs);
    requirementRefs.push(...usableRequirements.refs);
    if (usableRequirements.rejected > 0) {
      problems.push({ aspect: "subject.requirementRefs", reason: `${usableRequirements.rejected} requirement ref(s) did not validate against the contract — the original requirement is under-cited`, affectedNodeIds: [] });
    }
  }

  return {
    schema: STATUS_ASSESSMENT_VERSION,
    subject: {
      subjectId: String(input && input.subject ? input.subject.subjectId : ""),
      kind: input && input.subject ? input.subject.kind : "goal",
      ...(input && input.subject && input.subject.label ? { label: input.subject.label } : {}),
      ...(requirementRefs.length > 0 ? { requirementRefs } : {}),
    },
    state,
    conflict: state === ASSESSMENT_CONFLICT_STATE,
    dimensions,
    evidence: { supporting, opposing, neutral },
    residuals: buckets,
    unevaluated: problems,
    coverage,
    readings: {
      taskStatus: statusWord,
      taskStatusReadFrom: taskStatus && typeof taskStatus.readFrom === "string" ? taskStatus.readFrom : null,
      claimLayerGraphId: claimLayer && typeof claimLayer.graphId === "string" ? claimLayer.graphId : null,
      relationState,
      relationCount: claimLayer && typeof claimLayer.relationCount === "number" ? claimLayer.relationCount : null,
      acceptanceRecords: acceptanceInput === undefined || acceptanceInput === null ? null : acceptanceRecords.length,
      adverseSignals: signals.length,
    },
    evaluatedAt: input && typeof input.evaluatedAt === "string" ? input.evaluatedAt : null,
  };
}

/**
 * Convenience for the common case: read the claim layer AND the residuals out of ONE store through
 * PEC-006, then assess. Both reads are the claim layer's own (one judge); this function adds no
 * semantics of its own, which is why the two paths cannot disagree.
 */
export function assessStatusOfStore(input: Omit<StatusAssessmentInput, "claimLayer" | "residuals"> & { store: GraphStoreFile }): StatusAssessment {
  const store = input.store;
  const claimLayer = readClaimLayer(store);
  const residuals = residualReadings(store);
  const { store: _store, ...rest } = input;
  return assessStatus({ ...rest, claimLayer, residuals });
}

/** The vocabulary as DATA, so a checker compares tables instead of paraphrasing prose (and so a
 *  consumer can render the legend without importing the implementation). `authority.writes` is the
 *  declared side-effect surface — empty, and the checker verifies it behaviourally rather than
 *  trusting the declaration. */
export function describeStatusAssessment(): {
  version: string;
  dimensions: readonly AssessmentDimension[];
  states: readonly AssessmentState[];
  conflictState: AssessmentState;
  polarities: readonly AssessmentPolarity[];
  evidenceSources: readonly AssessmentEvidenceSource[];
  adverseSignalKinds: readonly AdverseSignalKind[];
  knownTaskStatuses: readonly string[];
  outputKeys: readonly string[];
  claimStanceBearing: typeof CLAIM_STANCE_BEARING;
  authority: { reads: string[]; writes: string[]; closesResiduals: boolean };
  unmappedClaimEdgeKinds: string[];
} {
  return {
    version: STATUS_ASSESSMENT_VERSION,
    dimensions: ASSESSMENT_DIMENSIONS,
    states: ASSESSMENT_STATES,
    conflictState: ASSESSMENT_CONFLICT_STATE,
    polarities: ASSESSMENT_POLARITIES,
    evidenceSources: ASSESSMENT_EVIDENCE_SOURCES,
    adverseSignalKinds: ADVERSE_SIGNAL_KINDS,
    knownTaskStatuses: KNOWN_TASK_STATUSES,
    outputKeys: ASSESSMENT_OUTPUT_KEYS,
    claimStanceBearing: CLAIM_STANCE_BEARING,
    authority: {
      reads: ["task-status-reading", "claim-layer-reading", "residual-readings", "acceptance-records", "adverse-signals"],
      writes: [],
      closesResiduals: false,
    },
    unmappedClaimEdgeKinds: CLAIM_EDGE_KINDS.filter((kind) => !Object.prototype.hasOwnProperty.call(CLAIM_STANCE_BEARING, kind)),
  };
}
