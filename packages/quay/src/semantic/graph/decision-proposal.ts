// decision-proposal.ts — PEC-012: a residual becomes a Goal/Task DECISION PROPOSAL, and nothing else.
//
// ── THE PROBLEM THIS FILE EXISTS FOR ─────────────────────────────────────────────────────────
// "There is still a gap here" is a finding. A finding is not work. The shortest path from a residual
// to a queued task is also the one that poisons the board: an agent concludes "we should do X",
// writes a task, and the ready pool now contains a copy of the agent's opinion — with no record of
// who decided it, on what evidence, or why now. The residual, the proposal and the task are three
// different objects (claim-residual.ts's `OPEN_ITEM_CLASSES`), and this module is the seam between
// the second and the third. It is built so that the seam CANNOT be crossed silently:
//
//   1. A DRAFT IS NOT WORK. `draftProposals()` turns open residuals into typed proposals carrying
//      source residual, evidence (re-read, not asserted), priority WITH ITS BASIS, risks, unknowns
//      and a state machine (`draft` → `confirmed` | `rejected`). It writes nothing at all: no task,
//      no goal, not even the proposal store. The tasks/goals on disk are byte-identical after a
//      draft, which is the negative arm the checker measures rather than takes on faith.
//   2. CONFIRMATION NAMES A PERSON, A TIME, A REASON AND AN ACTION — all four, or it is refused.
//      A missing field is a distinct refusal code per field, so "you forgot the reason" and "the
//      action is not in the vocabulary" are different readings (硬规则 3: enumerate, do not boolean).
//   3. THE MODULE NEVER SUBMITS THE ABI CALL. `executionRequestOf()` produces the exact request an
//      operator (or an agent acting for one) hands to the EXISTING task ABI — `task_write` for
//      create, `lifecycle_promote` for activate. This module has no client and cannot call it. That
//      is deliberate: a proposal engine that can write tasks is an auto-promotion pipeline with a
//      confirmation field in its log.
//   4. FEEDBACK FLOWS BACK TO THE RESIDUAL, AND NEVER CLOSES IT. `recordExecutionFeedback()` records
//      what happened to the task and emits the residual writeback (`task-proposed`, closure still
//      `open`); `task-completed` marks the residual a closure CANDIDATE. Closing a residual is a
//      separate, explicit act — this module has no code path that produces `closed`, and a caller
//      asking for it is refused by name.
//
// ── WHERE THIS FILE LIVES (a dependency-direction fact, not a preference) ────────────────────
// In `graph/`, beside the store / claim / context modules it composes — NOT at the `semantic/`
// path the task's Plan sketched. It reads `agent-context` (which reads `graph-store`,
// `history-query`, `claim-residual`, `contract`) and those files already import
// `../semantic-fingerprint.ts`; a `semantic/decision-proposal.ts` importing `graph/*` would close a
// `semantic ↔ semantic/graph` directory SCC and turn
// `packages/quay/test/directory-cycle.test.mjs` arm 1 red. Same fact, same conclusion as PEC-010 and
// PEC-011; the checker's `DECISION_REL` names the real path.
//
// ── ONE JUDGE, NOT TWO ───────────────────────────────────────────────────────────────────────
// Residuals, their closure reading, their evidence and the unknown ledger are NOT re-derived here:
// they come from `buildAgentContext()` (PEC-011). A second reader of the store would be a second
// opinion about what a residual is, and the two would drift silently. Priority and risk ARE this
// module's own judgement, so every one of them carries the rule that produced it.
//
// ── WHAT THIS MODULE DELIBERATELY DOES NOT DO ────────────────────────────────────────────────
// · No `task_write` / `goal_write` / `lifecycle_promote` invocation — it emits a request, never
//   performs one (see `EXECUTION_ABI`).
// · No closing of residuals, no "confirmed ⇒ closed" shortcut.
// · No proposal that exists only in a return value: `writeProposalStore()` is the single write and
//   it may only touch `PROPOSAL_STORE_LAYOUT.file` under the workspace root.
//
// ── ENTRY ────────────────────────────────────────────────────────────────────────────────────
//   API:      draftProposals(input) · confirmProposal(store, id, confirmation) ·
//             rejectProposal(store, id, rejection) · executionRequestOf(store, id, opts) ·
//             recordExecutionFeedback(store, input) · validateProposalStore(value) ·
//             parseProposalStore(text) · readProposalStore(root) · writeProposalStore(root, store) ·
//             describeDecisionProposal()
//   Checker:  node scripts/analysis/pec-011-012-agent-decision.mjs --check --segment pec-012
//   Test:     scripts/test.sh plugin/test/pec-decision-proposal.test.mjs

import fs from "node:fs";
import path from "node:path";

import * as G from "./contract/graph-contract.ts";
import * as S from "./graph-store.ts";
import * as C from "./claim-residual.ts";
import * as A from "./agent-context.ts";
import { isPlainRecord } from "../../kernel/plain-record.ts";

// ── VERSION AND VOCABULARIES ────────────────────────────────────────────────────────────────

/** The proposal document's own version. Pointers to the layers it reads are re-exported below so a
 *  consumer can attribute a change instead of guessing which layer moved. */
export const DECISION_PROPOSAL_VERSION = "quay-pec-decision-proposal/v1";

/** `draft` is where every proposal starts and is the ONLY state in which nothing has been decided.
 *  `confirmed` and `rejected` are terminal for this proposal id: a residual that needs a second
 *  attempt gets a second proposal (a new id), never a re-opened one. */
export const PROPOSAL_STATES = ["draft", "confirmed", "rejected"] as const;
export type ProposalState = (typeof PROPOSAL_STATES)[number];

/** What a confirmation authorises. A closed list, because "action: whatever" would make the field
 *  decorative: `create-task` is the ABI's `task_write`, `activate-task` is `lifecycle_promote`. */
export const PROPOSAL_ACTIONS = ["create-task", "activate-task"] as const;
export type ProposalAction = (typeof PROPOSAL_ACTIONS)[number];

/** The four fields a confirmation MUST carry. Each has its own refusal code so a caller learns which
 *  one is missing rather than "invalid confirmation" (硬规则 3: an enumerated failure). */
export const CONFIRMATION_FIELDS = ["operator", "decidedAt", "reason", "action"] as const;
export type ConfirmationField = (typeof CONFIRMATION_FIELDS)[number];

/** Execution events the feedback loop understands. `task-completed` does NOT close the residual. */
export const EXECUTION_EVENTS = ["task-created", "task-activated", "task-completed", "task-failed"] as const;
export type ExecutionEvent = (typeof EXECUTION_EVENTS)[number];

/** Priority is a closed three-value vocabulary plus the BASIS that produced it. A priority without a
 *  basis is exactly the "an agent felt this was important" reading this module must not emit. */
export const PRIORITY_VALUES = ["P1", "P2", "P3"] as const;
export type PriorityValue = (typeof PRIORITY_VALUES)[number];

/** The ONE file this module may write. Resolved through `proposalStoreFileFor()`; callers must not
 *  hand-build the path (same rule as `graph-store`'s `storeFileFor`). */
export const PROPOSAL_STORE_LAYOUT = {
  dir: path.join(".quay", "decision-proposals"),
  file: path.join(".quay", "decision-proposals", "proposals.json"),
} as const;

/** The ABI verbs an execution request may name — the EXISTING task surface (PEC-012 Plan §3: after a
 *  confirmation the write goes through the current ABI, not through this module). */
export const EXECUTION_ABI = Object.freeze({
  "create-task": "task_write",
  "activate-task": "lifecycle_promote",
});

/** Closed refusal vocabulary. Disjoint from `CLAIM_LAYER_ERROR_CODES` and `AGENT_CONTEXT_ERROR_CODES`
 *  on purpose: "this confirmation is missing a reason" is a proposal-layer refusal, and a caller must
 *  be able to tell it apart from "this graph edge is illegal". */
export const PROPOSAL_ERROR_CODES = [
  "PROPOSAL_GENERATED_AT_REQUIRED",
  "PROPOSAL_GENERATED_AT_INVALID",
  "PROPOSAL_UNKNOWN",
  "PROPOSAL_STATE_TRANSITION_INVALID",
  "PROPOSAL_CONFIRMATION_MISSING",
  "PROPOSAL_CONFIRMATION_MISSING_OPERATOR",
  "PROPOSAL_CONFIRMATION_MISSING_TIME",
  "PROPOSAL_CONFIRMATION_MISSING_REASON",
  "PROPOSAL_CONFIRMATION_MISSING_ACTION",
  "PROPOSAL_CONFIRMATION_ACTION_UNKNOWN",
  "PROPOSAL_RESIDUAL_NOT_OPEN",
  "PROPOSAL_EXECUTION_REQUIRES_CONFIRMATION",
  "PROPOSAL_EXECUTION_TARGET_REQUIRED",
  "PROPOSAL_FEEDBACK_NOT_CONFIRMED",
  "PROPOSAL_FEEDBACK_EVENT_UNKNOWN",
  "PROPOSAL_RESIDUAL_AUTO_CLOSE_REFUSED",
  "PROPOSAL_STORE_WRITE_OUTSIDE_LAYOUT",
  "PROPOSAL_STORE_NOT_OBJECT",
  "PROPOSAL_STORE_SCHEMA_UNSUPPORTED",
  "PROPOSAL_STORE_INVALID",
  "PROPOSAL_MISSING_FIELD",
  "PROPOSAL_STATE_UNKNOWN",
  "PROPOSAL_STATE_CONFIRMATION_MISMATCH",
  "PROPOSAL_BOOLEAN_STATE_NOT_ALLOWED",
  "PROPOSAL_DUPLICATE_ID",
  "PROPOSAL_EXECUTION_WITHOUT_CONFIRMATION",
  "PROPOSAL_RESIDUAL_AUTO_CLOSED",
  "PROPOSAL_AUTHORITY_OVERCLAIM",
] as const;
export type ProposalErrorCode = (typeof PROPOSAL_ERROR_CODES)[number];

/** A reason is not a placeholder. Eight non-whitespace characters is the same floor the dispatch
 *  record uses (`dispatch-record.ts`): enough to refuse "", "ok" and "-", not a prose test. */
export const MIN_REASON_CHARS = 8;

/** The largest number of drafts one call will produce. A residual flood must not become a proposal
 *  flood (the cap is reported in the readings, never enforced silently). */
export const MAX_PROPOSALS = 200;

const MS_ISO_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

/** Category → priority. Only categories the reports actually emit are listed; anything else is P3
 *  with an explicit "not declared" basis. A residual with NO category is NOT silently a P1. */
const PRIORITY_BY_CATEGORY: Readonly<Record<string, PriorityValue>> = Object.freeze({
  correctness: "P1",
  safety: "P1",
  blocking: "P1",
  coverage: "P2",
  completeness: "P2",
  maintainability: "P3",
  style: "P3",
  performance: "P2",
});

const AUTHORITY_REFUSED: ProposalAuthority = Object.freeze({
  createsGoals: false,
  createsTasks: false,
  activatesTasks: false,
  closesResiduals: false,
});

// ── TYPES ────────────────────────────────────────────────────────────────────────────────────

/** An explicit decision, recorded verbatim. Built by `confirmProposal()` and by nothing else; a
 *  caller cannot inject one of these into a draft. */
export interface ConfirmationRecord {
  operator: string;
  decidedAt: string;
  reason: string;
  action: ProposalAction;
}

/** A rejection is a decision too — it carries who/ when/ why, but no action: rejecting authorises
 *  nothing, which is why the field is absent rather than an action value meaning "do nothing". */
export interface RejectionRecord {
  operator: string;
  decidedAt: string;
  reason: string;
}

/** The residual writeback after an execution event. `closureAfter` is typed `"open"` — not the
 *  three-valued closure — so "this function closed a residual" is not representable. */
export interface ResidualWriteback {
  residualId: string;
  stateBefore: C.ResidualState | "unknown";
  stateAfter: C.ResidualState;
  closureBefore: "open" | "closed" | "unknown";
  closureAfter: "open";
  autoClosed: false;
  /** `task-completed` makes the residual a closure CANDIDATE. Closing it is a later explicit act. */
  closureCandidate: boolean;
  reason: string;
}

export interface FeedbackRecord {
  event: ExecutionEvent;
  at: string;
  taskId: string | null;
  note: string | null;
  residual: ResidualWriteback;
}

export interface ProposalEvidence {
  refs: G.GraphEvidenceRef[];
  /** Covered by PEC-011's own re-read; this module never re-implements it. */
  reachable: string[];
  unreachable: string[];
  notEvaluated: string[];
  summary: string;
}

export interface ProposalPriority {
  value: PriorityValue;
  /** Which rule produced `value`. Never empty: an unexplained priority is an opinion. */
  basis: string;
}

export interface ProposalUnknown {
  aspect: string;
  item: string;
  reason: string;
}

export interface ProposalSuggestion {
  kind: "goal" | "task";
  title: string;
  rationale: string;
}

/** What a proposal authorises, as literal `false`s: the type is the claim, and `validateProposalStore`
 *  re-checks it at runtime because a JSON document can say anything. */
export interface ProposalAuthority {
  createsGoals: false;
  createsTasks: false;
  activatesTasks: false;
  closesResiduals: false;
}

export interface DecisionProposal {
  itemClass: "decision_proposal";
  proposalId: string;
  state: ProposalState;
  createdAt: string;
  residual: {
    id: string;
    description: string;
    state: C.ResidualState | "unknown";
    closure: "open" | "closed" | "unknown";
  };
  suggestion: ProposalSuggestion;
  evidence: ProposalEvidence;
  priority: ProposalPriority;
  risks: string[];
  unknowns: ProposalUnknown[];
  confirmation: ConfirmationRecord | null;
  rejection: RejectionRecord | null;
  feedback: FeedbackRecord[];
  authority: ProposalAuthority;
}

export interface ProposalStore {
  schema: typeof DECISION_PROPOSAL_VERSION;
  generatedAt: string;
  proposals: DecisionProposal[];
  authority: {
    /** Files this document authorises the engine to write. Always empty: the proposal store itself
     *  is written by `writeProposalStore()`, which is not a task/goal authority. */
    writes: string[];
    createsGoals: false;
    createsTasks: false;
    activatesTasks: false;
    closesResiduals: false;
  };
}

export interface DraftInput {
  root: string;
  evidenceRoot?: string;
  /** Verbatim; required. This module never reads a clock (two runs over equal inputs are equal). */
  generatedAt: string;
  /** Restrict the draft to these residuals (unknown ids are reported in `skipped`). */
  residualIds?: readonly string[];
  /** Caller-declared priority by residual id. Recorded as `caller-declared`, never silently applied. */
  priorities?: Readonly<Record<string, PriorityValue>>;
  /** Caller-declared suggestion kind by residual id (`task` is the default). */
  suggestKinds?: Readonly<Record<string, "goal" | "task">>;
  maxProposals?: number;
}

export interface DraftSkip {
  residualId: string;
  reason: string;
  state: C.ResidualState | "unknown";
}

export interface DraftReadings {
  storeState: string;
  coverage: string;
  residuals: number;
  open: number;
  closed: number;
  unknownClosure: number;
  drafted: number;
  skipped: number;
  truncated: boolean;
  evidence: { total: number; reachable: number; unreachable: number; notEvaluated: number };
}

export interface DraftOutcome {
  store: ProposalStore;
  readings: DraftReadings;
  skipped: DraftSkip[];
  unknown: ProposalUnknown[];
  /** Nothing was written: this is the negative arm the caller (and the checker) can measure. */
  authority: {
    writes: string[];
    createsGoals: false;
    createsTasks: false;
    activatesTasks: false;
    closesResiduals: false;
  };
}

export type ProposalRefusal = { state: "refused"; code: ProposalErrorCode; detail: string };

export interface ExecutionRequest {
  state: "ready-to-execute";
  proposalId: string;
  residualId: string;
  action: ProposalAction;
  confirmation: ConfirmationRecord;
  /** The EXISTING task ABI verb and the payload an operator submits. This module never submits it. */
  abi: { verb: string; payload: Record<string, unknown> };
  submittedByModule: false;
}

// ── SMALL HELPERS ───────────────────────────────────────────────────────────────────────────

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

function reasonIsSubstantive(value: unknown): boolean {
  return typeof value === "string" && value.replace(/\s+/g, "").length >= MIN_REASON_CHARS;
}

function uniqueSorted(values: readonly string[]): string[] {
  return [...new Set(values)].sort();
}

function sortedEvidence(refs: readonly G.GraphEvidenceRef[]): G.GraphEvidenceRef[] {
  return [...refs].sort((left, right) => left.locator.localeCompare(right.locator));
}

/** Resolve the one path this module may write. Refuses anything not under the workspace's
 *  proposal-store directory — a caller-supplied "path" cannot redirect the write. */
export function proposalStoreFileFor(root: string): string {
  const resolvedRoot = path.resolve(root);
  const file = path.resolve(resolvedRoot, PROPOSAL_STORE_LAYOUT.file);
  const expectedDir = path.resolve(resolvedRoot, PROPOSAL_STORE_LAYOUT.dir);
  if (path.dirname(file) !== expectedDir) {
    throw new Error(`PROPOSAL_STORE_WRITE_OUTSIDE_LAYOUT: ${file} is not inside ${expectedDir}`);
  }
  return file;
}

// ── DRAFTING (read-only: no store write, no task, no goal) ─────────────────────────────────

function priorityOf(residual: A.ContextResidual, category: string | null, declared: PriorityValue | undefined): ProposalPriority {
  if (declared !== undefined) return { value: declared, basis: "caller-declared" };
  if (category !== null && Object.prototype.hasOwnProperty.call(PRIORITY_BY_CATEGORY, category)) {
    return { value: PRIORITY_BY_CATEGORY[category], basis: `category:${category}` };
  }
  return {
    value: "P3",
    basis: category === null ? "no category declared and no caller priority — an unprioritised residual is not silently urgent" : `category:${category} has no priority rule`,
  };
}

function risksOf(residual: A.ContextResidual, evidence: ProposalEvidence, priority: ProposalPriority): string[] {
  const risks: string[] = [];
  if (residual.evidenceRefs.length === 0) {
    risks.push("no-evidence: the residual carries no evidence pointer, so the proposal rests on a model statement rather than a finding");
  } else if (evidence.reachable.length === 0) {
    risks.push(`unreachable-evidence: none of the ${residual.evidenceRefs.length} cited refs could be re-read, so the gap is asserted rather than observed`);
  } else if (evidence.unreachable.length + evidence.notEvaluated.length > 0) {
    risks.push(`partial-evidence: ${evidence.unreachable.length} cited ref(s) are unreachable and ${evidence.notEvaluated.length} could not be judged`);
  }
  if (residual.state === "unknown") {
    risks.push("closure-unknown: the residual's closure word is not in the vocabulary, so 'still open' is an inference here");
  }
  if (priority.basis !== "caller-declared") {
    risks.push(`derived-priority: ${priority.value} comes from ${priority.basis}, not from a declared plan`);
  }
  risks.push("queue-cost: confirming this proposal authorises one more task in the store; the work behind it is not estimated here");
  return risks.sort();
}

function unknownsOf(residual: A.ContextResidual, pack: A.AgentContextPack): ProposalUnknown[] {
  const ownLocators = new Set(residual.evidenceRefs.map((ref) => ref.locator));
  const unknowns: ProposalUnknown[] = [];
  for (const item of pack.unknown) {
    const isOwnEvidence = (item.aspect === "evidence:missing" || item.aspect === "evidence:unreachable") && ownLocators.has(item.item);
    const isOwnResidual = item.aspect === "residual:state-unknown" && item.item === residual.id;
    if (isOwnEvidence || isOwnResidual) unknowns.push({ aspect: item.aspect, item: item.item, reason: item.reason });
  }
  if (residual.closure === "unknown" && !unknowns.some((item) => item.aspect === "residual:state-unknown")) {
    unknowns.push({ aspect: "residual:state-unknown", item: residual.id, reason: "the residual's attrs.status is not one of the closure words, so no closure reading exists" });
  }
  return unknowns.sort((left, right) => `${left.aspect}|${left.item}`.localeCompare(`${right.aspect}|${right.item}`));
}

function evidenceOf(residual: A.ContextResidual, pack: A.AgentContextPack): ProposalEvidence {
  const byLocator = new Map(pack.evidence.map((check) => [check.locator, check.state]));
  const reachable: string[] = [];
  const unreachable: string[] = [];
  const notEvaluated: string[] = [];
  const missing: string[] = [];
  for (const ref of residual.evidenceRefs) {
    const state = byLocator.get(ref.locator);
    if (state === "reachable") reachable.push(ref.locator);
    else if (state === "unreachable") unreachable.push(ref.locator);
    else if (state === "not-evaluated") notEvaluated.push(ref.locator);
    else missing.push(ref.locator);
  }
  const summary =
    residual.evidenceRefs.length === 0
      ? "no cited refs (a model statement)"
      : `total=${residual.evidenceRefs.length} reachable=${reachable.length} unreachable=${unreachable.length} not-evaluated=${notEvaluated.length}${missing.length === 0 ? "" : ` no-check-row=${missing.length}`}`;
  return { refs: sortedEvidence(residual.evidenceRefs), reachable: uniqueSorted(reachable), unreachable: uniqueSorted(unreachable), notEvaluated: uniqueSorted(notEvaluated), summary };
}

function suggestionOf(residual: A.ContextResidual, kind: "goal" | "task"): ProposalSuggestion {
  const trimmed = residual.description.trim();
  const title = trimmed.length > 160 ? `${trimmed.slice(0, 157)}…` : trimmed;
  return {
    kind,
    title: `[residual] ${title}`.slice(0, 200),
    rationale:
      kind === "goal"
        ? "the caller declared this residual a goal-level subject; a Goal is still created only through an explicit confirmation and the existing ABI"
        : "a residual names a gap in one subject; the smallest unit that can close it is a task, and a task is created only after an explicit confirmation",
  };
}

/**
 * Turn open residuals into draft proposals. Pure with respect to the workspace: the semantic graph
 * store is read (never written), no task or goal file is touched, and the proposal store is NOT
 * persisted — `writeProposalStore()` is the caller's separate, explicit step.
 *
 * Which residuals become drafts, and which do not, is a RECORDED decision:
 *   · `open`      → a draft.
 *   · `closed`    → skipped, reason `residual-closed` (a closed gap is not work).
 *   · `unknown`   → skipped, reason `closure-unknown` (drafting from an unreadable closure would
 *                   invent a gap — 硬规则 3b: "could not read" must not share an output with "open").
 */
export function draftProposals(input: DraftInput): DraftOutcome {
  if (!nonEmpty(input?.generatedAt)) {
    throw new Error("PROPOSAL_GENERATED_AT_REQUIRED: generatedAt is required (this module never reads a clock)");
  }
  if (!MS_ISO_UTC.test(input.generatedAt)) {
    throw new Error(`PROPOSAL_GENERATED_AT_INVALID: generatedAt must be a millisecond ISO-8601 UTC literal, got ${JSON.stringify(input.generatedAt)}`);
  }
  if (!nonEmpty(input?.root)) throw new Error("PROPOSAL_GENERATED_AT_REQUIRED: root is required");

  const pack = A.buildAgentContext({ root: input.root, evidenceRoot: input.evidenceRoot, generatedAt: input.generatedAt });
  const wanted = input.residualIds === undefined ? null : new Set(input.residualIds);
  const maxProposals = Number.isInteger(input.maxProposals) && (input.maxProposals ?? 0) > 0 ? Math.min(input.maxProposals as number, MAX_PROPOSALS) : MAX_PROPOSALS;

  const drafts: DecisionProposal[] = [];
  const skipped: DraftSkip[] = [];
  const seen = new Set<string>();
  let open = 0;
  let closed = 0;
  let unknownClosure = 0;

  for (const residual of pack.residuals) {
    seen.add(residual.id);
    if (residual.closure === "closed") {
      closed += 1;
      skipped.push({ residualId: residual.id, reason: "residual-closed", state: residual.state });
      continue;
    }
    if (residual.closure === "unknown") {
      unknownClosure += 1;
      skipped.push({ residualId: residual.id, reason: "closure-unknown", state: residual.state });
      continue;
    }
    open += 1;
    if (wanted !== null && !wanted.has(residual.id)) {
      skipped.push({ residualId: residual.id, reason: "not-requested", state: residual.state });
      continue;
    }
    if (drafts.length >= maxProposals) {
      skipped.push({ residualId: residual.id, reason: "proposal-cap", state: residual.state });
      continue;
    }
    const category = categoryOfNode(pack, residual.id);
    const declaredKind = input.suggestKinds?.[residual.id];
    const suggestedKind = declaredKind === "goal" || declaredKind === "task" ? declaredKind : "task";
    const evidence = evidenceOf(residual, pack);
    const priority = priorityOf(residual, category, input.priorities?.[residual.id]);
    drafts.push({
      itemClass: "decision_proposal",
      proposalId: `proposal:${residual.id}`,
      state: "draft",
      createdAt: input.generatedAt,
      residual: { id: residual.id, description: residual.description, state: residual.state, closure: residual.closure },
      suggestion: suggestionOf(residual, suggestedKind),
      evidence,
      priority,
      risks: risksOf(residual, evidence, priority),
      unknowns: unknownsOf(residual, pack),
      confirmation: null,
      rejection: null,
      feedback: [],
      authority: { ...AUTHORITY_REFUSED },
    });
  }
  if (wanted !== null) {
    for (const residualId of wanted) {
      if (!seen.has(residualId)) skipped.push({ residualId, reason: "residual-absent-from-store", state: "unknown" });
    }
  }

  drafts.sort((left, right) => left.residual.id.localeCompare(right.residual.id));
  skipped.sort((left, right) => `${left.residualId}|${left.reason}`.localeCompare(`${right.residualId}|${right.reason}`));

  const store: ProposalStore = {
    schema: DECISION_PROPOSAL_VERSION,
    generatedAt: input.generatedAt,
    proposals: drafts,
    authority: { writes: [], ...AUTHORITY_REFUSED },
  };
  return {
    store,
    readings: {
      storeState: pack.unknown.some((item) => item.aspect === "store") ? "not-ok" : "ok",
      coverage: pack.coverage.state,
      residuals: pack.residuals.length,
      open,
      closed,
      unknownClosure,
      drafted: drafts.length,
      skipped: skipped.length,
      truncated: drafts.length >= maxProposals,
      evidence: { total: pack.referenceSummary.total, reachable: pack.referenceSummary.reachable, unreachable: pack.referenceSummary.unreachable, notEvaluated: pack.referenceSummary.notEvaluated },
    },
    skipped,
    unknown: pack.unknown.map((item) => ({ aspect: item.aspect, item: item.item, reason: item.reason })),
    authority: { writes: [], ...AUTHORITY_REFUSED },
  };
}

/** The residual's declared category is an attr on its node. The pack does not carry residual attrs
 *  beyond the reading, so this reads the pack's node view — the SAME store read, not a second one. */
function categoryOfNode(pack: A.AgentContextPack, residualId: string): string | null {
  const node = pack.nodes.find((entry) => entry.id === residualId);
  const category = node?.attributes?.category;
  return typeof category === "string" && category !== "" ? category : null;
}

// ── DECISIONS (explicit, complete, immutable) ──────────────────────────────────────────────

function findProposal(store: ProposalStore, proposalId: unknown): DecisionProposal | null {
  if (!nonEmpty(proposalId)) return null;
  return store.proposals.find((proposal) => proposal.proposalId === proposalId) ?? null;
}

/** Validate a confirmation in the FIXED order the fields are declared, so the refusal names the
 *  first missing field rather than a set of them (a caller fixes one thing at a time). */
export function validateConfirmation(confirmation: unknown): ProposalRefusal | { state: "ok"; record: ConfirmationRecord } {
  if (!isPlainRecord(confirmation)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING", detail: `a confirmation object is required; got ${typeof confirmation}` };
  }
  if (!nonEmpty(confirmation.operator)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING_OPERATOR", detail: "the confirmation must name the operator who decided (a proposal cannot approve itself)" };
  }
  if (typeof confirmation.decidedAt !== "string" || !MS_ISO_UTC.test(confirmation.decidedAt)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING_TIME", detail: `the confirmation must carry decidedAt as a millisecond ISO-8601 UTC literal; got ${JSON.stringify(confirmation.decidedAt)}` };
  }
  if (!reasonIsSubstantive(confirmation.reason)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING_REASON", detail: `the confirmation must carry a reason of at least ${MIN_REASON_CHARS} non-whitespace characters; got ${JSON.stringify(confirmation.reason)}` };
  }
  if (!nonEmpty(confirmation.action)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING_ACTION", detail: "the confirmation must name the action it authorises (create-task | activate-task)" };
  }
  if (!(PROPOSAL_ACTIONS as readonly string[]).includes(confirmation.action)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_ACTION_UNKNOWN", detail: `action ${JSON.stringify(confirmation.action)} is not one of ${PROPOSAL_ACTIONS.join("/")}` };
  }
  return {
    state: "ok",
    record: {
      operator: (confirmation.operator as string).trim(),
      decidedAt: confirmation.decidedAt,
      reason: (confirmation.reason as string).trim(),
      action: confirmation.action as ProposalAction,
    },
  };
}

function transitionRefusal(proposal: DecisionProposal, wanted: ProposalState): ProposalRefusal {
  return {
    state: "refused",
    code: "PROPOSAL_STATE_TRANSITION_INVALID",
    detail: `proposal ${proposal.proposalId} is ${proposal.state}; ${wanted} is only reachable from draft (a terminated proposal is not re-opened — file a new proposal)`,
  };
}

/**
 * Record an EXPLICIT confirmation. Nothing is created here: the return value is a new store whose
 * proposal is `confirmed`, and the caller persists it with `writeProposalStore()`. The ABI call is
 * `executionRequestOf()`'s job to DESCRIBE — this module never submits it.
 */
export function confirmProposal(store: ProposalStore, proposalId: unknown, confirmation: unknown): ProposalRefusal | { state: "confirmed"; store: ProposalStore; proposal: DecisionProposal } {
  const proposal = findProposal(store, proposalId);
  if (proposal === null) {
    return { state: "refused", code: "PROPOSAL_UNKNOWN", detail: `no proposal ${JSON.stringify(proposalId)} in this store` };
  }
  if (proposal.state !== "draft") return transitionRefusal(proposal, "confirmed");
  if (proposal.residual.closure !== "open") {
    return { state: "refused", code: "PROPOSAL_RESIDUAL_NOT_OPEN", detail: `residual ${proposal.residual.id} is ${proposal.residual.closure}; a residual that is not open cannot be turned into work by confirming a proposal` };
  }
  const validated = validateConfirmation(confirmation);
  if (validated.state === "refused") return validated;
  const updated: DecisionProposal = { ...proposal, state: "confirmed", confirmation: validated.record };
  return { state: "confirmed", store: replaceProposal(store, updated), proposal: updated };
}

/** Reject a draft. A rejection carries who/ when/ why and authorises no action. */
export function rejectProposal(store: ProposalStore, proposalId: unknown, rejection: unknown): ProposalRefusal | { state: "rejected"; store: ProposalStore; proposal: DecisionProposal } {
  const proposal = findProposal(store, proposalId);
  if (proposal === null) {
    return { state: "refused", code: "PROPOSAL_UNKNOWN", detail: `no proposal ${JSON.stringify(proposalId)} in this store` };
  }
  if (proposal.state !== "draft") return transitionRefusal(proposal, "rejected");
  if (!isPlainRecord(rejection)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING", detail: "a rejection object is required" };
  }
  if (!nonEmpty(rejection.operator)) return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING_OPERATOR", detail: "the rejection must name the operator" };
  if (typeof rejection.decidedAt !== "string" || !MS_ISO_UTC.test(rejection.decidedAt)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING_TIME", detail: "the rejection must carry decidedAt as a millisecond ISO-8601 UTC literal" };
  }
  if (!reasonIsSubstantive(rejection.reason)) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING_REASON", detail: `the rejection must carry a reason of at least ${MIN_REASON_CHARS} non-whitespace characters` };
  }
  const record: RejectionRecord = { operator: (rejection.operator as string).trim(), decidedAt: rejection.decidedAt, reason: (rejection.reason as string).trim() };
  const updated: DecisionProposal = { ...proposal, state: "rejected", rejection: record };
  return { state: "rejected", store: replaceProposal(store, updated), proposal: updated };
}

function replaceProposal(store: ProposalStore, updated: DecisionProposal): ProposalStore {
  return { ...store, proposals: store.proposals.map((proposal) => (proposal.proposalId === updated.proposalId ? updated : proposal)) };
}

/**
 * The EXECUTION REQUEST a confirmation produces — a description of the ABI call an operator submits,
 * never the call itself. Refused for anything that is not confirmed, which is what makes
 * "unconfirmed proposal ⇒ no Goal/Task" a property of the code rather than of the caller's discipline.
 */
export function executionRequestOf(store: ProposalStore, proposalId: unknown, options: { taskId?: string } = {}): ProposalRefusal | ExecutionRequest {
  const proposal = findProposal(store, proposalId);
  if (proposal === null) return { state: "refused", code: "PROPOSAL_UNKNOWN", detail: `no proposal ${JSON.stringify(proposalId)} in this store` };
  if (proposal.state !== "confirmed" || proposal.confirmation === null) {
    return {
      state: "refused",
      code: "PROPOSAL_EXECUTION_REQUIRES_CONFIRMATION",
      detail: `proposal ${proposal.proposalId} is ${proposal.state}; an execution request exists only after an explicit confirmation`,
    };
  }
  const action = proposal.confirmation.action;
  if (action === "activate-task" && !nonEmpty(options.taskId)) {
    return { state: "refused", code: "PROPOSAL_EXECUTION_TARGET_REQUIRED", detail: "activating a task needs the taskId of the task that already exists" };
  }
  const payload: Record<string, unknown> =
    action === "create-task"
      ? {
          title: proposal.suggestion.title,
          status: "todo",
          labels: proposal.suggestion.kind === "goal" ? ["goal-candidate", "residual-proposal"] : ["residual-proposal"],
          body: [
            "## Proposal",
            "",
            `Derived from residual \`${proposal.residual.id}\`: ${proposal.residual.description}`,
            "",
            `Confirmed by ${proposal.confirmation.operator} at ${proposal.confirmation.decidedAt}: ${proposal.confirmation.reason}`,
            "",
            `Evidence: ${proposal.evidence.summary}`,
            `Priority: ${proposal.priority.value} (${proposal.priority.basis})`,
            "",
            "## Risks",
            "",
            ...proposal.risks.map((risk) => `- ${risk}`),
            "",
            "## Unknowns",
            "",
            ...(proposal.unknowns.length === 0 ? ["- (none recorded)"] : []),
            ...proposal.unknowns.map((item) => `- ${item.aspect}: ${item.item} — ${item.reason}`),
          ].join("\n"),
        }
      : { taskId: options.taskId, from: "todo", to: "ready" };
  return {
    state: "ready-to-execute",
    proposalId: proposal.proposalId,
    residualId: proposal.residual.id,
    action,
    confirmation: proposal.confirmation,
    abi: { verb: EXECUTION_ABI[action], payload },
    submittedByModule: false,
  };
}

/**
 * Record what happened after the ABI call, and write the residual back — WITHOUT closing it.
 *
 * `task-completed` is the interesting case: the natural next thought is "so the residual is closed".
 * It is not, and this module cannot make it so: `closureAfter` is the literal `"open"`, and a caller
 * passing `closeResidual: true` is refused by name (`PROPOSAL_RESIDUAL_AUTO_CLOSE_REFUSED`) rather
 * than silently downgraded. `closureCandidate` records that a closure decision is now due.
 */
export function recordExecutionFeedback(
  store: ProposalStore,
  input: { proposalId?: unknown; event?: unknown; at?: unknown; taskId?: unknown; note?: unknown; closeResidual?: unknown },
): ProposalRefusal | { state: "recorded"; store: ProposalStore; proposal: DecisionProposal; writeback: ResidualWriteback } {
  const proposal = findProposal(store, input?.proposalId);
  if (proposal === null) return { state: "refused", code: "PROPOSAL_UNKNOWN", detail: `no proposal ${JSON.stringify(input?.proposalId)} in this store` };
  if (proposal.state !== "confirmed") {
    return {
      state: "refused",
      code: "PROPOSAL_FEEDBACK_NOT_CONFIRMED",
      detail: `proposal ${proposal.proposalId} is ${proposal.state}; executing an unconfirmed proposal is exactly what this module exists to make unrepresentable`,
    };
  }
  if (input.closeResidual === true) {
    return {
      state: "refused",
      code: "PROPOSAL_RESIDUAL_AUTO_CLOSE_REFUSED",
      detail: `proposal ${proposal.proposalId}: execution feedback never closes a residual; closure is a separate explicit act on ${proposal.residual.id}`,
    };
  }
  const event = input.event;
  if (typeof event !== "string" || !(EXECUTION_EVENTS as readonly string[]).includes(event)) {
    return { state: "refused", code: "PROPOSAL_FEEDBACK_EVENT_UNKNOWN", detail: `event ${JSON.stringify(event)} is not one of ${EXECUTION_EVENTS.join("/")}` };
  }
  if (input.at !== undefined && (typeof input.at !== "string" || !MS_ISO_UTC.test(input.at))) {
    return { state: "refused", code: "PROPOSAL_CONFIRMATION_MISSING_TIME", detail: `at must be a millisecond ISO-8601 UTC literal when supplied; got ${JSON.stringify(input.at)}` };
  }
  const writeback: ResidualWriteback = {
    residualId: proposal.residual.id,
    stateBefore: proposal.residual.state,
    stateAfter: "task-proposed",
    closureBefore: proposal.residual.closure,
    closureAfter: "open",
    autoClosed: false,
    closureCandidate: event === "task-completed",
    reason:
      event === "task-completed"
        ? "the task finished, so the residual is a CLOSURE CANDIDATE — closing it is an explicit, separate act and is never a side effect of execution feedback"
        : `execution event ${event} moved the residual to task-proposed; its closure is unchanged`,
  };
  const record: FeedbackRecord = {
    event: event as ExecutionEvent,
    at: typeof input.at === "string" ? input.at : (proposal.confirmation as ConfirmationRecord).decidedAt,
    taskId: nonEmpty(input.taskId) ? (input.taskId as string) : null,
    note: nonEmpty(input.note) ? (input.note as string) : null,
    residual: writeback,
  };
  const updated: DecisionProposal = {
    ...proposal,
    feedback: [...proposal.feedback, record],
    residual: { ...proposal.residual, state: writeback.stateAfter, closure: writeback.closureAfter },
  };
  return { state: "recorded", store: replaceProposal(store, updated), proposal: updated, writeback };
}

// ── THE PROPOSAL STORE (the one file, and the only write) ──────────────────────────────────

export interface ProposalStoreIssue {
  code: ProposalErrorCode;
  path: string;
  detail: string;
}

/** Structural validation. This is where "a proposal is not a task" is ENFORCED on a document that
 *  came from disk: a store that claims task/goal authority, that carries execution feedback on an
 *  unconfirmed proposal, or whose writeback closed a residual, is refused rather than trusted. */
export function validateProposalStore(value: unknown): { ok: boolean; issues: ProposalStoreIssue[] } {
  const issues: ProposalStoreIssue[] = [];
  const push = (code: ProposalErrorCode, at: string, detail: string): void => {
    issues.push({ code, path: at, detail });
  };
  if (!isPlainRecord(value)) {
    push("PROPOSAL_STORE_NOT_OBJECT", "$", `expected an object, got ${value === null ? "null" : typeof value}`);
    return { ok: false, issues };
  }
  if (value.schema !== DECISION_PROPOSAL_VERSION) {
    push("PROPOSAL_STORE_SCHEMA_UNSUPPORTED", "$.schema", `expected ${DECISION_PROPOSAL_VERSION}, got ${JSON.stringify(value.schema)}`);
    return { ok: false, issues };
  }
  for (const field of ["generatedAt", "proposals", "authority"]) {
    if (!Object.prototype.hasOwnProperty.call(value, field)) push("PROPOSAL_MISSING_FIELD", `$.${field}`, `the store is missing "${field}"`);
  }
  if (!Array.isArray(value.proposals)) {
    if (Object.prototype.hasOwnProperty.call(value, "proposals")) push("PROPOSAL_MISSING_FIELD", "$.proposals", "proposals must be an array");
    return { ok: issues.length === 0, issues };
  }
  const authority = isPlainRecord(value.authority) ? value.authority : {};
  for (const claim of ["createsGoals", "createsTasks", "activatesTasks", "closesResiduals"] as const) {
    if (authority[claim] !== false) push("PROPOSAL_AUTHORITY_OVERCLAIM", `$.authority.${claim}`, `a proposal store must declare ${claim}: false, got ${JSON.stringify(authority[claim])}`);
  }
  if (!Array.isArray(authority.writes) || authority.writes.length !== 0) {
    push("PROPOSAL_AUTHORITY_OVERCLAIM", "$.authority.writes", `a proposal store writes nothing itself, got ${JSON.stringify(authority.writes)}`);
  }

  const ids = new Set<string>();
  value.proposals.forEach((proposal, index) => {
    const at = `$.proposals[${index}]`;
    if (!isPlainRecord(proposal)) {
      push("PROPOSAL_MISSING_FIELD", at, "a proposal must be an object");
      return;
    }
    if (proposal.itemClass !== "decision_proposal") push("PROPOSAL_MISSING_FIELD", `${at}.itemClass`, `expected "decision_proposal", got ${JSON.stringify(proposal.itemClass)}`);
    const id = typeof proposal.proposalId === "string" ? proposal.proposalId : "";
    if (id === "") push("PROPOSAL_MISSING_FIELD", `${at}.proposalId`, "a proposal needs a proposalId");
    else if (ids.has(id)) push("PROPOSAL_DUPLICATE_ID", `${at}.proposalId`, `duplicate proposalId ${JSON.stringify(id)}`);
    else ids.add(id);
    if (typeof proposal.state === "boolean") push("PROPOSAL_BOOLEAN_STATE_NOT_ALLOWED", `${at}.state`, "a boolean is not a state (硬规则 3: enumerate, do not boolean)");
    else if (!(PROPOSAL_STATES as readonly string[]).includes(String(proposal.state))) push("PROPOSAL_STATE_UNKNOWN", `${at}.state`, `state ${JSON.stringify(proposal.state)} is not one of ${PROPOSAL_STATES.join("/")}`);
    const residual = isPlainRecord(proposal.residual) ? proposal.residual : {};
    if (!nonEmpty(residual.id)) push("PROPOSAL_MISSING_FIELD", `${at}.residual.id`, "a proposal must name the residual it came from");
    const priority = isPlainRecord(proposal.priority) ? proposal.priority : {};
    if (!(PRIORITY_VALUES as readonly string[]).includes(String(priority.value))) push("PROPOSAL_MISSING_FIELD", `${at}.priority.value`, `priority ${JSON.stringify(priority.value)} is not one of ${PRIORITY_VALUES.join("/")}`);
    if (!nonEmpty(priority.basis)) push("PROPOSAL_MISSING_FIELD", `${at}.priority.basis`, "a priority without a basis is an opinion");
    for (const list of ["risks", "unknowns", "feedback"] as const) {
      if (!Array.isArray(proposal[list])) push("PROPOSAL_MISSING_FIELD", `${at}.${list}`, `${list} must be an array (an omitted list is not an empty one)`);
    }
    const evidence = isPlainRecord(proposal.evidence) ? proposal.evidence : {};
    if (!Array.isArray(evidence.refs)) push("PROPOSAL_MISSING_FIELD", `${at}.evidence.refs`, "evidence.refs must be an array");
    if (proposal.state === "confirmed") {
      const checked = validateConfirmation(proposal.confirmation);
      if (checked.state === "refused") push("PROPOSAL_STATE_CONFIRMATION_MISMATCH", `${at}.confirmation`, `a confirmed proposal needs a complete confirmation (${checked.code}: ${checked.detail})`);
    } else if (proposal.confirmation !== null) {
      push("PROPOSAL_STATE_CONFIRMATION_MISMATCH", `${at}.confirmation`, `a ${String(proposal.state)} proposal must carry confirmation: null (only a confirmation can make one)`);
    }
    if (proposal.state === "rejected" && !isPlainRecord(proposal.rejection)) {
      push("PROPOSAL_STATE_CONFIRMATION_MISMATCH", `${at}.rejection`, "a rejected proposal must record who rejected it and why");
    }
    const feedback = Array.isArray(proposal.feedback) ? proposal.feedback : [];
    if (feedback.length > 0 && proposal.state !== "confirmed") {
      push("PROPOSAL_EXECUTION_WITHOUT_CONFIRMATION", `${at}.feedback`, `a ${String(proposal.state)} proposal carries ${feedback.length} execution record(s) — execution without a confirmation is the transition this layer forbids`);
    }
    feedback.forEach((entry, feedbackIndex) => {
      const writeback = isPlainRecord(entry) && isPlainRecord(entry.residual) ? entry.residual : {};
      if (writeback.closureAfter === "closed" || writeback.stateAfter === "closed") {
        push("PROPOSAL_RESIDUAL_AUTO_CLOSED", `${at}.feedback[${feedbackIndex}].residual`, "execution feedback closed a residual; closure is a separate explicit act");
      }
    });
  });
  return { ok: issues.length === 0, issues };
}

export function parseProposalStore(text: unknown): { ok: boolean; issues: ProposalStoreIssue[]; store: ProposalStore | null } {
  if (typeof text !== "string") {
    return { ok: false, issues: [{ code: "PROPOSAL_STORE_NOT_OBJECT", path: "$", detail: "expected a JSON string" }], store: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, issues: [{ code: "PROPOSAL_STORE_NOT_OBJECT", path: "$", detail: `input is not parseable JSON: ${(err as Error)?.message ?? "unknown"}` }], store: null };
  }
  const validation = validateProposalStore(parsed);
  return { ...validation, store: validation.ok ? (parsed as ProposalStore) : null };
}

/** Four-valued read, because "no proposal store yet" and "the store is corrupt" are different facts
 *  and must not share an output (硬规则 3b). */
export function readProposalStore(root: string): { state: "ok" | "absent" | "unreadable" | "invalid"; store: ProposalStore | null; reason: string | null; filePath: string } {
  const filePath = proposalStoreFileFor(root);
  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") return { state: "absent", store: null, reason: "no proposal store in this workspace yet (nothing has been drafted)", filePath };
    return { state: "unreadable", store: null, reason: `${code ?? "unknown"}: ${(err as Error)?.message ?? ""}`.trim(), filePath };
  }
  const parsed = parseProposalStore(text);
  if (parsed.store === null) {
    return { state: "invalid", store: null, reason: parsed.issues.map((issue) => `${issue.code}@${issue.path}`).join(","), filePath };
  }
  return { state: "ok", store: parsed.store, reason: null, filePath };
}

/**
 * Persist the proposal store. The ONLY write in this module, and its target is derived — never
 * supplied. An invalid store is refused (writing a corrupt document would make the next reader's
 * failure look like a missing file).
 */
export function writeProposalStore(root: string, store: unknown, at?: string): ProposalRefusal | { state: "written"; filePath: string; bytes: number } {
  const validation = validateProposalStore(store);
  if (!validation.ok) {
    return { state: "refused", code: "PROPOSAL_STORE_INVALID", detail: validation.issues.map((issue) => `${issue.code}@${issue.path}: ${issue.detail}`).join("; ") };
  }
  const filePath = proposalStoreFileFor(root);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const document = { ...(store as ProposalStore), ...(at === undefined ? {} : { generatedAt: at }) };
  const text = `${JSON.stringify(document, null, 2)}\n`;
  fs.writeFileSync(filePath, text, "utf8");
  return { state: "written", filePath, bytes: Buffer.byteLength(text) };
}

// ── VOCABULARY AS DATA (the doc's facts block is compared against this) ────────────────────

export const DECISION_PROPOSAL_DOC_FACTS = Object.freeze({
  proposal: DECISION_PROPOSAL_VERSION,
  context: A.AGENT_CONTEXT_SCHEMA_VERSION,
  claimLayer: C.CLAIM_LAYER_VERSION,
  contract: G.GRAPH_CONTRACT_VERSION,
  store: S.GRAPH_STORE_SCHEMA_VERSION,
  states: PROPOSAL_STATES.join("|"),
  actions: PROPOSAL_ACTIONS.join("|"),
  confirmationFields: CONFIRMATION_FIELDS.join("|"),
  events: EXECUTION_EVENTS.join("|"),
  priorities: PRIORITY_VALUES.join("|"),
  residualStates: C.RESIDUAL_STATES.join("|"),
  errorCodes: String(PROPOSAL_ERROR_CODES.length),
  minReasonChars: String(MIN_REASON_CHARS),
  maxProposals: String(MAX_PROPOSALS),
  storeFile: PROPOSAL_STORE_LAYOUT.file,
  createsTasks: "false",
  createsGoals: "false",
  closesResiduals: "false",
});

/** The three boundary statements this layer must never blur, kept as DATA so the doc is compared
 *  against the module instead of against a paraphrase (the same trick as PEC-011's
 *  `AGENT_CONTEXT_CONSUMER`). */
export const DECISION_PROPOSAL_BOUNDARY = Object.freeze({
  proposalIsNotATask: "A decision proposal is not a task: it lives in the proposal store, never in tasks/, and no driver selects it.",
  confirmationThenAbi: "A task or Goal is created only by the existing task ABI, after an explicit confirmation naming operator, time, reason and action.",
  feedbackNeverCloses: "Execution feedback writes the residual back to task-proposed and never closes it; closure is a separate explicit act.",
});

export function describeDecisionProposal(): {
  version: string;
  states: readonly ProposalState[];
  actions: readonly ProposalAction[];
  confirmationFields: readonly ConfirmationField[];
  events: readonly ExecutionEvent[];
  priorities: readonly PriorityValue[];
  residualStates: readonly C.ResidualState[];
  errorCodes: readonly ProposalErrorCode[];
  abi: typeof EXECUTION_ABI;
  authority: ProposalAuthority;
} {
  return {
    version: DECISION_PROPOSAL_VERSION,
    states: PROPOSAL_STATES,
    actions: PROPOSAL_ACTIONS,
    confirmationFields: CONFIRMATION_FIELDS,
    events: EXECUTION_EVENTS,
    priorities: PRIORITY_VALUES,
    residualStates: C.RESIDUAL_STATES,
    errorCodes: PROPOSAL_ERROR_CODES,
    abi: EXECUTION_ABI,
    authority: { ...AUTHORITY_REFUSED },
  };
}
