// claim-residual.ts — PEC-006: Goal / Claim / Evidence / Residual as ONE typed claim graph.
//
// ── WHY A SEPARATE LAYER, WHEN THE CONTRACT ALREADY HAS goal/claim/residual NODE KINDS ─────────
// PEC-002 fixed the *vocabulary* of a node ("`goal` is a node kind, it needs `goalId`") but said
// nothing about which of those nodes may be joined to which, with what stance, or on what evidence.
// Without that layer every producer would invent its own edge semantics, and the four frozen words
// would mean four different things in four projections. So this module is the ONE place that owns:
//
//   1. the four CLASSES and the edge MATRIX between them (`CLAIM_EDGE_MATRIX`);
//   2. the rule that an edge without a stance word is `undetermined` and never `supports`
//      (硬规则 3b: "we did not judge the stance" must not share a representation with "it supports");
//   3. the rule that an edge without re-readable evidence is refused, not stored;
//   4. the separation of MODEL OPEN ITEM / RESIDUAL / TASK TODO as three types, because the whole
//      path from "the model noticed something" to "a Quay task exists" must cross an EXPLICIT
//      DECISION. 11 open items are 11 open items; turning them into 11 todos automatically is the
//      failure this task exists to prevent.
//
// ── WHAT THIS MODULE DELIBERATELY DOES NOT DO ────────────────────────────────────────────────
// · It does not judge whether a claim is TRUE. It records the claim, its stance edges and their
//   evidence. Assessment (`done` / `accepted` / `open` / `blocked` / `unknown`) is PEC-007's
//   `status-assessment.ts`, and it is read-only there too — nothing here closes a residual.
// · It does not write tasks. `proposalToTaskTodoRef()` produces a typed *reference*; creating the
//   Quay task is PEC-012's job, through the task ABI, after the confirmation this module demands.
// · It does not re-declare graph vocabulary. Every node kind / relation kind / evidence enum is
//   imported from `graph-contract.ts`; the claim-edge kinds are a SUBSET of
//   `GRAPH_RELATION_KINDS` and the checker compares the two.
//
// ── ZERO RELATIONS IS A READING (the plantuml-js lesson, carried forward) ────────────────────
// `readClaimLayer()` ALWAYS returns `relationCount` (0 included) plus a contract `RelationReading`
// and a `coverage`. A project with no claim layer and a project whose claim layer was judged to have
// zero edges are then distinguishable by `relations.state` (`missing`/`unknown` vs `evaluated`), and
// neither of them is spelled "field omitted". Omitting the field is not an option anywhere: that is
// exactly the inference PEC-002's `RELATIONS_OMITTED` refuses.

import {
  EVIDENCE_TYPES,
  GRAPH_NODE_KINDS,
  GRAPH_RELATION_KINDS,
  evaluatedZeroRelations,
  unknownRelations,
  locatorFor,
  precisionOfDateLiteral,
  validateEvidenceRef,
  validateGraphRelation,
} from "./contract/graph-contract.ts";
import type {
  ContractIssue,
  Coverage,
  DatePrecision,
  EvidenceType,
  GraphEvidenceRef,
  GraphNode,
  GraphRelation,
  NodeTemporal,
  RelationKind,
  RelationReading,
} from "./contract/graph-contract.ts";
import {
  fingerprintOfText,
  parseTaskFileText,
  sectionSpan,
  snapshotDocument,
} from "./graph-store.ts";
import { isPlainRecord as isPlainObject } from "../../kernel/plain-record.ts";
import type { GraphSlice, GraphStoreFile, IncompleteItem } from "./graph-store.ts";

// ── VERSION + CLOSED VOCABULARY ──────────────────────────────────────────────────────────────

/** The layer's own schema word, persisted next to the contract version by whoever serializes a
 *  reading. Separate from `GRAPH_CONTRACT_VERSION` on purpose: the graph can gain vocabulary
 *  without this layer changing, and this layer can change without the graph contract moving. */
export const CLAIM_LAYER_VERSION = "quay-pec-claim-residual/v1";

/** The four classes PEC-006 defines. Every one of them is also a `GRAPH_NODE_KINDS` member — the
 *  checker asserts the subset relation rather than trusting this comment, because a class that the
 *  contract does not know would be rejected by the store at write time, after the caller believed
 *  it had recorded something. */
export const CLAIM_ENTITY_CLASSES = ["goal", "claim", "evidence", "residual"] as const;
export type ClaimEntityClass = (typeof CLAIM_ENTITY_CLASSES)[number];

/** The claim-graph edge vocabulary. Every member is a `GRAPH_RELATION_KINDS` member. */
export const CLAIM_EDGE_KINDS = [
  "supports",
  "opposes",
  "qualifies",
  "refutes",
  "undetermined",
  "unresolved",
  "partially_resolved",
] as const;
export type ClaimEdgeKind = (typeof CLAIM_EDGE_KINDS)[number];

/**
 * WHICH edge kind may join WHICH pair of classes. This table — not the prose in the contract — is
 * the judge: `buildClaimEdge()` refuses an edge whose (from-class, to-class, kind) triple is absent.
 *
 * The pairs are written `"<from-class>-><to-class>"`. Deliberately absent:
 *   · `claim->claim`, `goal->goal` — two claims contradicting each other is expressed by giving both
 *     the same goal an `opposes` edge; a claim-vs-claim edge would need its own polarity word and
 *     nobody has asked that question yet.
 *   · `goal->claim` — the stance belongs to the claim ("this claim supports the goal"), and putting
 *     the same assertion in both directions is two representations of one fact.
 *   · `residual->evidence` — a residual is a gap; it cites the evidence that leaves the gap open on
 *     the NODE's `evidenceRefs`, and the edges out of a residual are statements about closure.
 */
export const CLAIM_EDGE_MATRIX: Readonly<Record<string, readonly ClaimEdgeKind[]>> = Object.freeze({
  "claim->goal": ["supports", "opposes", "qualifies"],
  "evidence->claim": ["supports", "refutes", "undetermined"],
  "evidence->residual": ["supports", "refutes", "undetermined"],
  "residual->claim": ["unresolved", "partially_resolved"],
  "residual->goal": ["unresolved", "partially_resolved"],
});

/** A residual's lifecycle. `candidate` is what a MODEL OPEN ITEM becomes when it enters the graph;
 *  the other three are reached only by an explicit act (a decision confirming it, a proposal being
 *  filed, a closure being recorded). There is no automatic transition into any of them, which is
 *  why `candidate` is a state and not a comment. */
export const RESIDUAL_STATES = ["candidate", "confirmed", "task-proposed", "closed"] as const;
export type ResidualState = (typeof RESIDUAL_STATES)[number];

/** The three entities that must never be confused. The words are the types' `itemClass`
 *  discriminant, so a JSON consumer that only sees the object still knows which of the three it has
 *  (a TypeScript-only distinction would vanish at the boundary — 硬规则 9). */
export const OPEN_ITEM_CLASSES = ["model_open_item", "residual_candidate", "task_proposal", "task_todo"] as const;
export type OpenItemClass = (typeof OPEN_ITEM_CLASSES)[number];

/** The layer's failure vocabulary. Deliberately DISJOINT from `CONTRACT_ERROR_CODES` and
 *  `STORE_ERROR_CODES`: "your edge is not in the matrix" is a claim-layer refusal, and a caller
 *  should be able to tell it apart from "the whole document is invalid". */
export const CLAIM_LAYER_ERROR_CODES = [
  "CLAIM_EDGE_KIND_UNKNOWN",
  "CLAIM_EDGE_PAIR_ILLEGAL",
  "CLAIM_EDGE_EVIDENCE_REQUIRED",
  "CLAIM_EDGE_EVIDENCE_INVALID",
  "CLAIM_EDGE_EVIDENCE_TYPE_REQUIRED",
  "CLAIM_EDGE_ENDPOINT_INVALID",
  "CLAIM_NODE_ATTR_MISSING",
  "CLAIM_SECTION_MISSING",
  "CLAIM_NO_CONFIRMATION",
  "CLAIM_CONFIRMATION_INCOMPLETE",
  "CLAIM_CONFIRMATION_WRONG_RESIDUAL",
  "CLAIM_NOT_A_PROPOSAL",
  "CLAIM_GOAL_NODE_MISSING",
] as const;
export type ClaimLayerErrorCode = (typeof CLAIM_LAYER_ERROR_CODES)[number];

// ── TYPES ────────────────────────────────────────────────────────────────────────────────────

/** What a caller hands `buildClaimEdge()`: everything a `GraphRelation` needs except the natural
 *  key, which is derived from (kind, from, to) so two assertions of the same triple CANNOT become
 *  two rows (that is what makes a repeated ingest idempotent — see PEC-003's merge). */
export type EdgeDraft = Omit<GraphRelation, "id">;

/** A string discriminant, not a boolean: under this repo's `strict: false` a boolean literal does
 *  not narrow a union, so `if (!result.ok)` would leave `code`/`detail` unreadable to the type
 *  checker — and the whole point of these refusals is that the caller can READ the reason. */
export type ClaimEdgeResult =
  | { state: "built"; relation: GraphRelation }
  | { state: "refused"; code: ClaimLayerErrorCode; detail: string };

/** A model's open question, EXACTLY as the source states it. Not a residual (no closure state), not
 *  a task (no owner, no AC). It is the input to everything below, and by itself it changes nothing. */
export interface ModelOpenItem {
  itemClass: "model_open_item";
  openItemId: string;
  question: string;
  reason: string;
  category: string;
  status: string;
  taskIds: string[];
  evidenceRefs: GraphEvidenceRef[];
}

/** A model open item that has entered the graph as a residual NODE. It is still not a task: the
 *  `node` is the graph row (it carries the evidence pointer), `state` is `candidate`, and no task
 *  exists anywhere for it. */
export interface ResidualCandidate {
  itemClass: "residual_candidate";
  residualId: string;
  description: string;
  sourceOpenItemId: string;
  state: ResidualState;
  taskIds: string[];
  node: GraphNode;
}

/** An explicit human/model decision. It names the residuals it covers — a blanket "confirm
 *  everything" is exactly the automatic conversion this task forbids, so the ids are required and a
 *  decision that does not name a residual cannot confirm it. */
export interface DecisionConfirmation {
  decisionId: string;
  decidedBy: string;
  decidedAt: string;
  residualIds: string[];
  evidenceRefs: GraphEvidenceRef[];
}

/** A residual set a decision has promoted to "this should become a task". Still not a task: it is a
 *  typed PROPOSAL, and `confirmation` is a required field, so a proposal without a decision cannot be
 *  constructed through this module. */
export interface TaskProposal {
  itemClass: "task_proposal";
  proposalId: string;
  title: string;
  residualIds: string[];
  confirmation: DecisionConfirmation;
}

/** A reference to an ACTUAL Quay task. Constructible only from a `TaskProposal`
 *  (`proposalToTaskTodoRef`), so "a model open item became a todo" is not representable. */
export interface TaskTodoRef {
  itemClass: "task_todo";
  taskId: string;
  fromProposalId: string;
}

export type ClaimLayerRefusal = { state: "refused"; code: ClaimLayerErrorCode; detail: string };

/** What the adapters report alongside their slice: what was derived, what was dropped and why, and
 *  — for the readings the DoD asks for — how many of each class the source actually carried. */
export interface ClaimLayerLedger {
  sourceKey: string;
  counts: Record<ClaimEntityClass, number>;
  edgeCounts: Record<string, number>;
  /** Things the source did not let us express. Recorded, never silently dropped. */
  incomplete: IncompleteItem[];
  /** Set when a class is empty because the SOURCE has no such layer (not because we skipped it).
   *  The difference between "0 goals" and "goals were not looked for" must be readable. */
  absentClasses: { class: ClaimEntityClass; reason: string }[];
}

export interface ClaimLayerSliceResult {
  slice: GraphSlice;
  ledger: ClaimLayerLedger;
}

/** The reading every consumer (and the DoD evidence) quotes. `relationCount` and `coverage` are
 *  ALWAYS present: a 0-relation project is a reading, never an omitted key. */
export interface ClaimLayerReading {
  schema: typeof CLAIM_LAYER_VERSION;
  graphId: string;
  workspaceScope: string;
  nodeCounts: Record<ClaimEntityClass, number>;
  /** Claim-graph edges only (the store may hold other relation families). */
  relationCount: number;
  /** Same number, spelled as the contract's four-valued reading so "0 edges" and "no claim layer"
   *  are distinguishable instead of both being `[]`. */
  relations: RelationReading;
  coverage: Coverage;
  /** Every claim-edge kind is a key, `0` included — so a kind that stopped being produced shows up
   *  as a zero instead of vanishing from the report. */
  edgeCountsByKind: Record<string, number>;
  /** Counted invariant, not a promise: edges whose `evidenceRefs` are empty or whose `evidenceType`
   *  is not one of `EVIDENCE_TYPES`. Must be 0 for a healthy layer; a non-zero value names a bug. */
  edgesWithoutEvidence: number;
  /** Edges the CONTRACT's own validator rejects — the claim layer never gets its own opinion about
   *  whether a `GraphRelation` is legal (one judge). */
  contractInvalidEdges: number;
}

// ── CLASSES AND EDGES ────────────────────────────────────────────────────────────────────────

/** The class of a node, from its natural key's `"<kind>:<key>"` prefix. `null` for a node outside
 *  the claim layer (a `task`/`theme`/`commit` node), which is normal: a graph holds more than the
 *  claim layer, and a consumer must be able to tell "not my layer" from "unknown". */
export function nodeClassOf(nodeId: string): ClaimEntityClass | null {
  if (typeof nodeId !== "string") return null;
  const colon = nodeId.indexOf(":");
  if (colon <= 0) return null;
  const kind = nodeId.slice(0, colon);
  return (CLAIM_ENTITY_CLASSES as readonly string[]).includes(kind) ? (kind as ClaimEntityClass) : null;
}

export function isClaimEdgeKind(kind: string): kind is ClaimEdgeKind {
  return (CLAIM_EDGE_KINDS as readonly string[]).includes(kind);
}

/** The natural key of a claim edge. Derived, never supplied: two rows with the same (kind, from,
 *  to) would be the same assertion, and the contract refuses duplicates (`DUPLICATE_RELATION_ID`). */
export function claimEdgeId(kind: string, from: string, to: string): string {
  return `${kind}:${from}->${to}`;
}

export interface ClaimEdgeVerdict {
  legal: boolean;
  /** Why not, in words the caller can log. `null` when legal. */
  reason: string | null;
  pair: string | null;
}

/**
 * Is `kind` a legal edge from node `from` to node `to`? Judged by CLASS (matrix) and by node-ness
 * (an endpoint that is not a claim-layer node cannot carry a claim edge — otherwise a typo turns a
 * claim into a chain of nodes that exist in no consumer's filter).
 */
export function claimEdgeVerdict(kind: string, from: string, to: string): ClaimEdgeVerdict {
  const fromClass = nodeClassOf(from);
  const toClass = nodeClassOf(to);
  if (fromClass === null || toClass === null) {
    return {
      legal: false,
      reason: `endpoint is not a claim-layer node (from=${JSON.stringify(from)} class=${fromClass}, to=${JSON.stringify(to)} class=${toClass})`,
      pair: null,
    };
  }
  const pair = `${fromClass}->${toClass}`;
  const allowed = CLAIM_EDGE_MATRIX[pair];
  if (!allowed) {
    return { legal: false, reason: `${pair} is not an edge the claim layer defines`, pair };
  }
  if (!(allowed as readonly string[]).includes(kind)) {
    return { legal: false, reason: `${pair} allows ${allowed.join("|")} — ${JSON.stringify(kind)} is not one of them`, pair };
  }
  return { legal: true, reason: null, pair };
}

/**
 * Build ONE claim edge, refusing it rather than storing something a consumer will mis-read.
 *
 * Three refusals, in the order the reader hits them:
 *   1. the kind must be a claim-edge kind (else the caller is using the wrong builder);
 *   2. the (class, class) pair must admit it (the matrix);
 *   3. `evidenceType` and a NON-EMPTY `evidenceRefs` are required, and every ref is validated by the
 *      CONTRACT's `validateEvidenceRef` — a claim edge that cannot be re-read is not an assertion,
 *      it is a guess with a citation-shaped hole in it.
 */
export function buildClaimEdge(draft: EdgeDraft): ClaimEdgeResult {
  const kind = typeof draft?.kind === "string" ? draft.kind : "";
  if (!isClaimEdgeKind(kind)) {
    return { state: "refused", code: "CLAIM_EDGE_KIND_UNKNOWN", detail: `${JSON.stringify(kind)} is not a claim-edge kind (known: ${CLAIM_EDGE_KINDS.join(", ")})` };
  }
  const verdict = claimEdgeVerdict(kind, draft.from, draft.to);
  if (!verdict.legal) {
    return { state: "refused", code: "CLAIM_EDGE_PAIR_ILLEGAL", detail: verdict.reason ?? "illegal pair" };
  }
  if (typeof draft.evidenceType !== "string" || !(EVIDENCE_TYPES as readonly string[]).includes(draft.evidenceType)) {
    return {
      state: "refused",
      code: "CLAIM_EDGE_EVIDENCE_TYPE_REQUIRED",
      detail: `evidenceType must be one of ${EVIDENCE_TYPES.join("|")}, got ${JSON.stringify(draft.evidenceType)}`,
    };
  }
  const refs = Array.isArray(draft.evidenceRefs) ? draft.evidenceRefs : [];
  if (refs.length === 0) {
    return { state: "refused", code: "CLAIM_EDGE_EVIDENCE_REQUIRED", detail: "a claim edge needs at least one re-readable evidence ref" };
  }
  const issues: ContractIssue[] = [];
  refs.forEach((ref, index) => validateEvidenceRef(ref, issues, `evidenceRefs[${index}]`));
  if (issues.length > 0) {
    return {
      state: "refused",
      code: "CLAIM_EDGE_EVIDENCE_INVALID",
      detail: `${issues.length} invalid evidence ref(s); first: ${issues[0].code}@${issues[0].path}`,
    };
  }
  const relation: GraphRelation = {
    id: claimEdgeId(kind, draft.from, draft.to),
    kind: kind as RelationKind,
    from: draft.from,
    to: draft.to,
    evidenceType: draft.evidenceType as EvidenceType,
    evidenceRefs: refs,
    assertedAt: typeof draft.assertedAt === "string" && draft.assertedAt !== "" ? draft.assertedAt : "unknown",
    datePrecision: (typeof draft.datePrecision === "string" ? draft.datePrecision : "unknown") as DatePrecision,
    note: typeof draft.note === "string" && draft.note !== "" ? draft.note : null,
  };
  if (relation.datePrecision === "unknown" && relation.assertedAt !== "unknown") {
    // A literal plus "we do not know how precise it is" is a contradiction; the contract's own
    // validator accepts the pair, so the refusal has to happen here (where we know which field the
    // caller got wrong) instead of relying on a message they will never see.
    return { state: "refused", code: "CLAIM_EDGE_ENDPOINT_INVALID", detail: "datePrecision=unknown requires assertedAt=\"unknown\"" };
  }
  return { state: "built", relation };
}

/** Push a built edge into a slice, merging evidence when the triple repeats (one assertion, not two
 *  rows). Returns whether it was new — a caller counting "how many edges did this source add" needs
 *  that number to be falsifiable. */
function addEdge(slice: GraphSlice, built: GraphRelation): boolean {
  const existing = slice.relations.find((relation) => relation.id === built.id);
  if (!existing) {
    slice.relations.push(built);
    return true;
  }
  for (const ref of built.evidenceRefs) {
    if (!existing.evidenceRefs.some((candidate) => candidate.locator === ref.locator)) existing.evidenceRefs.push(ref);
  }
  return false;
}

// ── SHARED HELPERS ──────────────────────────────────────────────────────────────────────────

function observed(text: string, at: DatePrecision, timeSource: NodeTemporal["timeSource"]): NodeTemporal {
  return { at: text, datePrecision: at, timeSource, reason: null };
}

function unknownTemporal(reason: string): NodeTemporal {
  return { at: null, datePrecision: "unknown", timeSource: "unknown", reason };
}

/** Derive an evidence ref's locator through the CONTRACT's derivation (never a local copy of the
 *  format string) and refuse the ref if the derivation fails. */
function taskSectionRef(taskId: string, section: string, startLine: number, endLine: number, excerptHash: string): GraphEvidenceRef | null {
  const ref: GraphEvidenceRef = { kind: "task-section", taskId, section, startLine, endLine, excerptHash, locator: "" };
  const derived = locatorFor(ref as unknown as Pick<GraphEvidenceRef, "kind"> & Record<string, unknown>);
  if (derived === null) return null;
  ref.locator = derived;
  return ref;
}

function emptyCounts(): Record<ClaimEntityClass, number> {
  return { goal: 0, claim: 0, evidence: 0, residual: 0 };
}

function emptyEdgeCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const kind of CLAIM_EDGE_KINDS) counts[kind] = 0;
  return counts;
}

function countNodes(slice: GraphSlice): Record<ClaimEntityClass, number> {
  const counts = emptyCounts();
  for (const node of slice.nodes) {
    const entityClass = nodeClassOf(node.id);
    if (entityClass !== null) counts[entityClass] += 1;
  }
  return counts;
}

function countEdges(slice: GraphSlice): Record<string, number> {
  const counts = emptyEdgeCounts();
  for (const relation of slice.relations) if (isClaimEdgeKind(relation.kind)) counts[relation.kind] += 1;
  return counts;
}

// ── ADAPTER 1: a task-history report → the claim layer ──────────────────────────────────────

/**
 * Map a real task-history report (`report.json`) onto the claim layer. Every field read here exists
 * in the report — nothing is invented, and a field that is missing produces an `incomplete` entry
 * rather than a fabricated blank:
 *
 *   report.developments[].interpretation → claim node   (the report's own claim about the development)
 *   report.developments[].evidence[]     → evidence node (one node per DISTINCT cited section)
 *   report.openItems[]                   → residual node in state `candidate`  (never a task)
 *
 * Edges derived, both `mechanical` because both are facts the report itself states:
 *   evidence → claim   `undetermined`   the report cites the section for its interpretation but
 *                                       states no stance; `supports` would be a judgement we made up
 *   residual → claim   `unresolved`     the open item's own `status` (e.g. `pending-verification`)
 *                                       says the development's claim is not settled
 *
 * There is no `goal` in a task-history report, and this adapter says so in `absentClasses` instead of
 * leaving the reader to notice a 0. Goals are supplied by a task's `goal_ac` (adapter 2) or by the
 * goal store; inventing them from themes would make a theme and a goal the same thing, which is the
 * boundary PEC-001's audit already flagged.
 */
export function sliceFromReportClaimLayer(input: { report: unknown; reportRunId: string }): ClaimLayerSliceResult {
  const report = input.report;
  const slice: GraphSlice = { nodes: [], relations: [], incomplete: [] };
  const sourceKey = `claim-layer:report:${input.reportRunId}`;
  const nodeIds = new Set<string>();
  const addNode = (node: GraphNode): void => {
    if (nodeIds.has(node.id)) return;
    nodeIds.add(node.id);
    slice.nodes.push(node);
  };
  const dropped = (aspect: string, reason: string, affectedNodeIds: string[] = []): void => {
    slice.incomplete.push({ aspect, reason, affectedNodeIds });
  };

  if (!isPlainObject(report)) {
    dropped("report", "source is not an object — nothing could be derived");
    return {
      slice,
      ledger: {
        sourceKey,
        counts: countNodes(slice),
        edgeCounts: countEdges(slice),
        incomplete: slice.incomplete,
        absentClasses: CLAIM_ENTITY_CLASSES.map((entityClass) => ({ class: entityClass, reason: "the source could not be read at all" })),
      },
    };
  }

  const runId = input.reportRunId;

  // ── evidence refs, deduped by LOCATOR ──
  // One node per distinct cited section. The locator is the natural key: two developments citing the
  // same `verification@L51-L62` is ONE piece of evidence bearing on two claims, and storing it twice
  // would double every count that follows.
  const evidenceByLocator = new Map<string, GraphNode>();
  const evidenceNodeFor = (raw: unknown, aspect: string): GraphNode | null => {
    if (!isPlainObject(raw)) {
      dropped(aspect, "evidence ref is not an object");
      return null;
    }
    const taskId = typeof raw.taskId === "string" ? raw.taskId : null;
    const section = typeof raw.section === "string" ? raw.section : null;
    const startLine = typeof raw.startLine === "number" ? raw.startLine : null;
    const endLine = typeof raw.endLine === "number" ? raw.endLine : null;
    const excerptHash = typeof raw.excerptHash === "string" ? raw.excerptHash : null;
    const missing = [
      !taskId && "taskId",
      !section && "section",
      startLine === null && "startLine",
      endLine === null && "endLine",
      !excerptHash && "excerptHash",
    ].filter(Boolean);
    if (missing.length > 0 || !taskId || !section || startLine === null || endLine === null || !excerptHash) {
      dropped(aspect, `evidence ref dropped: ${missing.join(", ")} missing (the contract requires a re-readable ref)`);
      return null;
    }
    const ref = taskSectionRef(taskId, section, startLine, endLine, excerptHash);
    if (!ref) {
      dropped(aspect, "evidence ref dropped: the contract's locator derivation refused it");
      return null;
    }
    const existing = evidenceByLocator.get(ref.locator);
    if (existing) return existing;
    const node: GraphNode = {
      id: `evidence:${ref.locator}`,
      kind: "evidence",
      label: `${taskId} § ${section} (L${startLine}-L${endLine})`,
      attrs: { evidenceId: ref.locator, summary: `${taskId}#${section} lines ${startLine}-${endLine}`, evidenceKind: "task-section" },
      evidenceRefs: [ref],
      temporal: unknownTemporal(`evidence:${ref.locator} is a SPAN in a task file; the span is the citation, not an instant (PEC-005's rule: never invent a time)`),
    };
    evidenceByLocator.set(ref.locator, node);
    addNode(node);
    return node;
  };

  // ── claims + evidence→claim edges ──
  const developments = Array.isArray(report.developments) ? report.developments : null;
  /** taskId → the claim node ids derived from that task's development. Used by the residual edges. */
  const claimsByTaskId = new Map<string, string[]>();
  if (developments === null) {
    dropped("report.developments", "the report has no developments[] — claim nodes and their evidence edges were not derived");
  } else {
    developments.forEach((raw, index) => {
      if (!isPlainObject(raw)) {
        dropped(`report.developments[${index}]`, "development entry is not an object");
        return;
      }
      const developmentId = typeof raw.id === "string" && raw.id !== "" ? raw.id : null;
      const taskId = typeof raw.taskId === "string" && raw.taskId !== "" ? raw.taskId : null;
      const text = typeof raw.interpretation === "string" && raw.interpretation.trim() !== "" ? raw.interpretation : null;
      if (!developmentId || !text) {
        dropped(
          `report.developments[${index}]`,
          `claim node not emitted: ${[!developmentId && "id", !text && "interpretation"].filter(Boolean).join(", ")} missing (a claim needs a stable id and its own text)`,
        );
        return;
      }
      const claimId = `claim:${developmentId}`;
      const at = typeof raw.at === "string" ? raw.at : null;
      const precision = at ? precisionOfDateLiteral(at) : null;
      const evidenceNodes: GraphNode[] = [];
      for (const [refIndex, rawRef] of (Array.isArray(raw.evidence) ? raw.evidence : []).entries()) {
        const node = evidenceNodeFor(rawRef, `report.developments[${index}].evidence[${refIndex}]`);
        if (node) evidenceNodes.push(node);
      }
      addNode({
        id: claimId,
        kind: "claim",
        label: text.length > 120 ? `${text.slice(0, 117)}…` : text,
        attrs: {
          claimId: developmentId,
          text,
          // NOT `present`/`absent`: a checkbox or a development record is a DECLARATION, not an
          // assessment. PEC-007 owns the verdict and this layer must not pre-empt it (the exact
          // "done ≠ accepted" confusion PEC-007 exists to remove).
          verdict: "not-evaluated",
        },
        evidenceRefs: evidenceNodes.flatMap((node) => node.evidenceRefs),
        temporal:
          at && precision && precision !== "unknown"
            ? observed(at, precision, "declared")
            : unknownTemporal(`${claimId} carries no readable instant; the report's development record is when the interpretation was WRITTEN, and this adapter will not pass that off as the claim's own time`),
      });
      if (taskId) {
        claimsByTaskId.set(taskId, [...(claimsByTaskId.get(taskId) ?? []), claimId]);
      }
      for (const node of evidenceNodes) {
        const built = buildClaimEdge({
          kind: "undetermined",
          from: node.id,
          to: claimId,
          evidenceType: "mechanical",
          evidenceRefs: node.evidenceRefs,
          assertedAt: "unknown",
          datePrecision: "unknown",
          note: `the report cites ${node.attrs.evidenceId} for this development without stating a stance — recorded as undetermined rather than guessed`,
        });
        if (built.state === "refused") {
          dropped(`${node.id}->${claimId}`, `edge not emitted: ${built.code} — ${built.detail}`);
          continue;
        }
        addEdge(slice, built.relation);
      }
    });
  }

  // ── residuals (+ unresolved edges to the claims they leave open) ──
  const openItems = Array.isArray(report.openItems) ? report.openItems : null;
  if (openItems === null) {
    dropped("report.openItems", "the report has no openItems[] — residual candidates were not derived");
  } else {
    for (const [index, raw] of openItems.entries()) {
      if (!isPlainObject(raw)) {
        dropped(`report.openItems[${index}]`, "open item is not an object");
        continue;
      }
      const openItemId = typeof raw.id === "string" && raw.id !== "" ? raw.id : null;
      const question = typeof raw.question === "string" && raw.question.trim() !== "" ? raw.question : null;
      const reason = typeof raw.reason === "string" && raw.reason !== "" ? raw.reason : null;
      if (!openItemId || !question) {
        dropped(
          `report.openItems[${index}]`,
          `residual node not emitted: ${[!openItemId && "id", !question && "question"].filter(Boolean).join(", ")} missing`,
        );
        continue;
      }
      const refs: GraphEvidenceRef[] = [];
      for (const [refIndex, rawRef] of (Array.isArray(raw.evidenceRefs) ? raw.evidenceRefs : []).entries()) {
        const node = evidenceNodeFor(rawRef, `report.openItems[${index}].evidenceRefs[${refIndex}]`);
        if (node) refs.push(node.evidenceRefs[0]);
      }
      const residualId = `residual:${openItemId}`;
      addNode({
        id: residualId,
        kind: "residual",
        label: question.length > 120 ? `${question.slice(0, 117)}…` : question,
        attrs: {
          description: question,
          // A model open item ENTERS the graph as a candidate. Nothing here promotes it: promotion
          // needs a `DecisionConfirmation`, and `residualToTaskProposal()` is the only door.
          status: "candidate" satisfies ResidualState,
          // `category` is an EXTRA attr (the contract tolerates extra keys). It must not be written
          // as `owner`: a source category ("needs-human-verification") is not an owner, and
          // overloading that word would make every consumer read a question-kind as an assignee.
          ...(typeof raw.category === "string" ? { category: raw.category } : {}),
        },
        evidenceRefs: refs,
        temporal: unknownTemporal(`${residualId} is an open question; the report records no instant for open items`),
      });

      const taskIds = Array.isArray(raw.taskIds) ? raw.taskIds.filter((value): value is string => typeof value === "string") : [];
      const targetClaims = taskIds.flatMap((taskId) => claimsByTaskId.get(taskId) ?? []);
      if (targetClaims.length === 0) {
        dropped(
          `report.openItems[${index}]`,
          "no unresolved edge emitted: the open item names no task whose development this report also claims about",
          [residualId],
        );
        continue;
      }
      for (const claimId of targetClaims) {
        const built = buildClaimEdge({
          kind: "unresolved",
          from: residualId,
          to: claimId,
          evidenceType: "mechanical",
          // The refs the source cites. When an open item cites nothing, the edge is refused rather
          // than given a bare marker: an unresolved gap with no evidence pointer is hearsay.
          evidenceRefs: refs,
          assertedAt: "unknown",
          datePrecision: "unknown",
          note: `open item status=${typeof raw.status === "string" ? raw.status : "unknown"}${reason ? ` — ${reason}` : ""}`,
        });
        if (built.state === "refused") {
          dropped(`${residualId}->${claimId}`, `edge not emitted: ${built.code} — ${built.detail}`, [residualId]);
          continue;
        }
        addEdge(slice, built.relation);
      }
    }
  }

  const counts = countNodes(slice);
  const absentClasses: { class: ClaimEntityClass; reason: string }[] = [];
  if (counts.goal === 0) {
    absentClasses.push({
      class: "goal",
      reason: "a task-history report carries themes and tasks but no GOALS — goals come from a task's goal_ac or the goal store, and deriving them from themes would equate two different objects",
    });
  }
  for (const entityClass of CLAIM_ENTITY_CLASSES) {
    if (counts[entityClass] === 0 && entityClass !== "goal") {
      absentClasses.push({ class: entityClass, reason: `the report carried no ${entityClass} content this adapter could derive` });
    }
  }
  return {
    slice,
    ledger: {
      sourceKey,
      counts,
      edgeCounts: countEdges(slice),
      incomplete: slice.incomplete,
      absentClasses,
    },
  };
}

// ── ADAPTER 2: a task file → the claim layer (goal + claims, ZERO relations by default) ─────

const AC_ITEM_RE = /^\s*[-*]\s*\[( |x|X)\]\s+(.+)$/;

/**
 * Map ONE real task file onto the claim layer:
 *
 *   frontmatter.goal_ac              → goal node      (`goal:AC-1091`)
 *   `## Acceptance Criteria` items   → claim nodes    (`claim:PEC-006#ac3`), one per checkbox line
 *
 * NO RELATIONS ARE EMITTED. A task file states its ACs and its goal, and it does NOT state "this AC
 * supports that goal" — that link is an inference, so `linkClaimsToGoal()` is a separate, explicit
 * call with an `evidenceType` the caller chooses (`model` by default, because the inference is the
 * caller's). This is also where the 0-relation reading comes from: a real project slice whose claim
 * layer has no asserted edges returns `relationCount: 0` + `relations.state: "evaluated"` +
 * `coverage`, instead of dropping the field and letting a consumer read "no edges" into an omission.
 *
 * Each claim's evidence pointer is the AC LINE ITSELF (`task-section`, `startLine == endLine`, hash
 * over that line), so the claim's text can be re-read and re-hashed from the file — a claim whose
 * text cannot be found again is a claim nobody can contest.
 */
export function sliceFromTaskClaimLayer(input: {
  text: string;
  taskId?: string;
  filePath?: string;
  /** Override the AC heading (the canonical one is `Acceptance Criteria`). */
  section?: string;
}): ClaimLayerSliceResult {
  const text = String(input.text ?? "");
  const parsed = parseTaskFileText(text);
  const frontmatter = parsed.frontmatter;
  const taskId =
    input.taskId ??
    (typeof frontmatter.id === "string" && frontmatter.id !== "" ? frontmatter.id : null) ??
    (input.filePath ? String(input.filePath).replace(/^.*\//, "").replace(/\.md$/, "") : null);

  const slice: GraphSlice = { nodes: [], relations: [], incomplete: [] };
  const dropped = (aspect: string, reason: string, affectedNodeIds: string[] = []): void => {
    slice.incomplete.push({ aspect, reason, affectedNodeIds });
  };
  const sourceKey = `claim-layer:task:${taskId ?? input.filePath ?? "unknown"}`;
  const absentClasses: { class: ClaimEntityClass; reason: string }[] = [];

  if (!taskId) {
    dropped("task", "cannot determine a task id (no frontmatter id, no taskId, no filePath)");
    return {
      slice,
      ledger: {
        sourceKey,
        counts: countNodes(slice),
        edgeCounts: countEdges(slice),
        incomplete: slice.incomplete,
        absentClasses: CLAIM_ENTITY_CLASSES.map((entityClass) => ({ class: entityClass, reason: "the task file could not be identified" })),
      },
    };
  }

  // ── goal ──
  const goalAc = typeof frontmatter.goal_ac === "string" && frontmatter.goal_ac !== "" ? frontmatter.goal_ac : null;
  if (goalAc) {
    const fileRef: GraphEvidenceRef | null = input.filePath
      ? (() => {
          const ref: GraphEvidenceRef = { kind: "file", path: String(input.filePath), excerptHash: fingerprintOfText(text), locator: "" };
          const derived = locatorFor(ref as unknown as Pick<GraphEvidenceRef, "kind"> & Record<string, unknown>);
          if (derived === null) return null;
          ref.locator = derived;
          return ref;
        })()
      : null;
    slice.nodes.push({
      id: `goal:${goalAc}`,
      kind: "goal",
      label: goalAc,
      attrs: { goalId: goalAc, status: "declared-in-task-frontmatter" },
      evidenceRefs: fileRef ? [fileRef] : [],
      temporal: unknownTemporal(`goal:${goalAc} is declared by task ${taskId}'s frontmatter; the declaration carries no instant`),
    });
  } else {
    absentClasses.push({ class: "goal", reason: `task ${taskId} declares no goal_ac in its frontmatter` });
  }

  // ── claims (one per AC checkbox line) ──
  const section = input.section ?? "Acceptance Criteria";
  const span = sectionSpan(parsed.body, section);
  if (!span) {
    absentClasses.push({ class: "claim", reason: `task ${taskId} has no "## ${section}" section — no claim can be derived from it` });
    dropped(`task:${taskId}#${section}`, `no "## ${section}" section; claims were not derived`);
  } else {
    const bodyLines = parsed.body.split(/\r?\n/);
    const offset = parsed.bodyStartLine;
    let ordinal = 0;
    for (let i = span.startLine - 1; i <= span.endLine - 1; i += 1) {
      const line = bodyLines[i] ?? "";
      const match = AC_ITEM_RE.exec(line);
      if (!match) continue;
      ordinal += 1;
      const claimText = match[2].trim();
      const absoluteLine = i + 1 + offset;
      const claimId = `${taskId}#ac${ordinal}`;
      const ref = taskSectionRef(taskId, section, absoluteLine, absoluteLine, fingerprintOfText(line));
      if (!ref) {
        dropped(`task:${taskId}#ac${ordinal}`, "claim dropped: the AC line could not be turned into a re-readable ref");
        continue;
      }
      slice.nodes.push({
        id: `claim:${claimId}`,
        kind: "claim",
        label: claimText.length > 120 ? `${claimText.slice(0, 117)}…` : claimText,
        attrs: {
          claimId,
          text: claimText,
          // The checkbox says DECLARED, not JUDGED: a `[x]` is the author's claim that the condition
          // holds, and PEC-007's assessment is what decides whether it does. Recording `present`
          // here would make the checkbox its own judge.
          verdict: "not-evaluated",
        },
        evidenceRefs: [ref],
        temporal: unknownTemporal(`claim:${claimId} is a line of a task file; the file's mtime is when it was written, not when the claim was made`),
      });
    }
    if (ordinal === 0) {
      absentClasses.push({ class: "claim", reason: `task ${taskId}'s "## ${section}" section carries no \`- [ ]\` items` });
      dropped(`task:${taskId}#${section}`, "the AC section carries no checkbox items");
    }
  }

  for (const entityClass of ["evidence", "residual"] as const) {
    absentClasses.push({
      class: entityClass,
      reason: `a task file declares neither evidence NODES nor residuals: its evidence lives in the report carriers this adapter does not read, and its open questions are the model's (PEC-007), not the file's`,
    });
  }

  return {
    slice,
    ledger: { sourceKey, counts: countNodes(slice), edgeCounts: countEdges(slice), incomplete: slice.incomplete, absentClasses },
  };
}

/**
 * Assert, EXPLICITLY, that each claim in the slice supports the named goal. Separate from the
 * adapter on purpose (see above): the caller supplies the `evidenceType`, and the default is
 * `model` — "satisfying this AC advances that goal" is an inference, and calling it `mechanical`
 * would launder a judgement into a fact.
 *
 * The goal node must already be in the slice: an edge to a node that exists nowhere is dangling
 * (`RELATION_ENDPOINT_DANGLING` at document validation), and catching it here names the file.
 */
export function linkClaimsToGoal(
  sliceResult: ClaimLayerSliceResult,
  input: { goalId: string; evidenceType?: EvidenceType; assertedAt?: string; datePrecision?: DatePrecision; note?: string },
): ClaimLayerSliceResult {
  // A COPY, never the caller's slice: the same slice is what a "this project has 0 asserted edges"
  // reading is taken from, and a function that silently added edges to it would make the zero
  // unfalsifiable (call it twice, count twice, believe both).
  const slice: GraphSlice = { nodes: sliceResult.slice.nodes, relations: [...sliceResult.slice.relations], incomplete: [...sliceResult.slice.incomplete] };
  const ledger = sliceResult.ledger;
  const goalNodeId = `goal:${input.goalId}`;
  if (!slice.nodes.some((node) => node.id === goalNodeId)) {
    slice.incomplete.push({
      aspect: `linkClaimsToGoal(${goalNodeId})`,
      reason: `no ${goalNodeId} node in the slice — no claim→goal edge was asserted (an edge to a node that exists nowhere is dangling)`,
      affectedNodeIds: [],
    });
    return { slice, ledger: { ...ledger, incomplete: slice.incomplete } };
  }
  for (const node of slice.nodes) {
    const entityClass = nodeClassOf(node.id);
    if (entityClass !== "claim") continue;
    const built = buildClaimEdge({
      kind: "supports",
      from: node.id,
      to: goalNodeId,
      evidenceType: input.evidenceType ?? "model",
      evidenceRefs: node.evidenceRefs,
      assertedAt: input.assertedAt ?? "unknown",
      datePrecision: input.datePrecision ?? "unknown",
      note: input.note ?? `asserted by linkClaimsToGoal: the claim is treated as advancing ${input.goalId}`,
    });
    if (built.state === "refused") {
      slice.incomplete.push({
        aspect: `${node.id}->${goalNodeId}`,
        reason: `edge not emitted: ${built.code} — ${built.detail}`,
        affectedNodeIds: [node.id],
      });
      continue;
    }
    addEdge(slice, built.relation);
  }
  return {
    slice,
    ledger: { ...ledger, counts: countNodes(slice), edgeCounts: countEdges(slice), incomplete: slice.incomplete },
  };
}

// ── OPEN ITEM / RESIDUAL / TASK: three types, one gated path ────────────────────────────────

/**
 * Read a report's `openItems[]` as MODEL OPEN ITEMS — the source's own words, nothing promoted.
 * This is the whole function: it does not create residuals, and it certainly does not create tasks.
 */
export function modelOpenItemsOfReport(report: unknown): { items: ModelOpenItem[]; dropped: IncompleteItem[] } {
  const items: ModelOpenItem[] = [];
  const dropped: IncompleteItem[] = [];
  if (!isPlainObject(report)) {
    dropped.push({ aspect: "report", reason: "source is not an object — no open items could be read", affectedNodeIds: [] });
    return { items, dropped };
  }
  const openItems = Array.isArray(report.openItems) ? report.openItems : null;
  if (openItems === null) {
    dropped.push({ aspect: "report.openItems", reason: "the report has no openItems[] — the model raised no open items (or the field is absent, which is not the same claim)", affectedNodeIds: [] });
    return { items, dropped };
  }
  for (const [index, raw] of openItems.entries()) {
    if (!isPlainObject(raw)) {
      dropped.push({ aspect: `report.openItems[${index}]`, reason: "open item is not an object", affectedNodeIds: [] });
      continue;
    }
    const openItemId = typeof raw.id === "string" && raw.id !== "" ? raw.id : null;
    const question = typeof raw.question === "string" && raw.question.trim() !== "" ? raw.question : null;
    if (!openItemId || !question) {
      dropped.push({
        aspect: `report.openItems[${index}]`,
        reason: `dropped: ${[!openItemId && "id", !question && "question"].filter(Boolean).join(", ")} missing`,
        affectedNodeIds: [],
      });
      continue;
    }
    const evidenceRefs: GraphEvidenceRef[] = [];
    for (const [refIndex, rawRef] of (Array.isArray(raw.evidenceRefs) ? raw.evidenceRefs : []).entries()) {
      if (!isPlainObject(rawRef)) {
        dropped.push({ aspect: `report.openItems[${index}].evidenceRefs[${refIndex}]`, reason: "evidence ref is not an object", affectedNodeIds: [] });
        continue;
      }
      const ref = taskSectionRef(
        typeof rawRef.taskId === "string" ? rawRef.taskId : "",
        typeof rawRef.section === "string" ? rawRef.section : "",
        typeof rawRef.startLine === "number" ? rawRef.startLine : 0,
        typeof rawRef.endLine === "number" ? rawRef.endLine : 0,
        typeof rawRef.excerptHash === "string" ? rawRef.excerptHash : "",
      );
      if (!ref) {
        // ⛔ No placeholder locator (`task:-#-@L0-L0`): a citation-shaped string built out of missing
        // fields is exactly the "evidence-shaped, not evidence" ref the contract refuses elsewhere.
        dropped.push({ aspect: `report.openItems[${index}].evidenceRefs[${refIndex}]`, reason: "evidence ref dropped: not re-readable", affectedNodeIds: [] });
        continue;
      }
      evidenceRefs.push(ref);
    }
    items.push({
      itemClass: "model_open_item",
      openItemId,
      question,
      reason: typeof raw.reason === "string" ? raw.reason : "",
      category: typeof raw.category === "string" ? raw.category : "unknown",
      status: typeof raw.status === "string" ? raw.status : "unknown",
      taskIds: Array.isArray(raw.taskIds) ? raw.taskIds.filter((value): value is string => typeof value === "string") : [],
      evidenceRefs,
    });
  }
  return { items, dropped };
}

/**
 * Enter ONE open item into the graph as a residual candidate.
 *
 * This is the maximal automatic step, and it is deliberately small: the item keeps its open-item id
 * in the node's natural key, its state is `candidate`, and NO task exists. The caller still cannot
 * get a todo out of the return value — that requires `residualToTaskProposal()` and a decision.
 */
export function residualCandidateOf(item: ModelOpenItem): ResidualCandidate {
  const node: GraphNode = {
    id: `residual:${item.openItemId}`,
    kind: "residual",
    label: item.question.length > 120 ? `${item.question.slice(0, 117)}…` : item.question,
    attrs: {
      description: item.question,
      status: "candidate" satisfies ResidualState,
      ...(item.category !== "unknown" ? { category: item.category } : {}),
    },
    evidenceRefs: item.evidenceRefs,
    temporal: unknownTemporal(`residual:${item.openItemId} is a model open item; the report records no instant for it`),
  };
  return {
    itemClass: "residual_candidate",
    residualId: node.id,
    description: item.question,
    sourceOpenItemId: item.openItemId,
    state: "candidate",
    taskIds: item.taskIds,
    node,
  };
}

/**
 * The ONLY door from a residual to a task proposal. Refuses unless a decision exists, names THIS
 * residual, and carries at least one evidence ref of its own:
 *
 *   · no decision            → `CLAIM_NO_CONFIRMATION`   (a model open item is not a decision)
 *   · decision names nothing → `CLAIM_CONFIRMATION_INCOMPLETE`
 *   · decision names others  → `CLAIM_CONFIRMATION_WRONG_RESIDUAL` (no blanket confirmations)
 *
 * With all three satisfied, the return value is a typed PROPOSAL. It is still not a task: see
 * `proposalToTaskTodoRef()` and, in the product, PEC-012.
 */
export function residualToTaskProposal(
  candidate: ResidualCandidate,
  decision: DecisionConfirmation | null | undefined,
): { state: "proposed"; proposal: TaskProposal } | ClaimLayerRefusal {
  if (!decision || typeof decision !== "object") {
    return {
      state: "refused",
      code: "CLAIM_NO_CONFIRMATION",
      detail: `residual ${candidate.residualId} cannot become a task proposal without an explicit DecisionConfirmation (model open items are candidates, not todos)`,
    };
  }
  if (typeof decision.decisionId !== "string" || decision.decisionId.trim() === "" || typeof decision.decidedBy !== "string" || decision.decidedBy.trim() === "") {
    return { state: "refused", code: "CLAIM_CONFIRMATION_INCOMPLETE", detail: "the decision needs a decisionId and a decidedBy" };
  }
  const residualIds = Array.isArray(decision.residualIds) ? decision.residualIds : [];
  if (residualIds.length === 0) {
    return {
      state: "refused",
      code: "CLAIM_CONFIRMATION_INCOMPLETE",
      detail: "the decision names no residuals — a blanket confirmation is the automatic conversion this gate exists to stop",
    };
  }
  if (!residualIds.includes(candidate.residualId)) {
    return {
      state: "refused",
      code: "CLAIM_CONFIRMATION_WRONG_RESIDUAL",
      detail: `decision ${decision.decisionId} covers ${residualIds.join(", ")} — not ${candidate.residualId}`,
    };
  }
  const refs = Array.isArray(decision.evidenceRefs) ? decision.evidenceRefs : [];
  if (refs.length === 0) {
    return { state: "refused", code: "CLAIM_CONFIRMATION_INCOMPLETE", detail: "the decision must cite at least one evidence ref (where the decision was recorded)" };
  }
  return {
    state: "proposed",
    proposal: {
      itemClass: "task_proposal",
      proposalId: `proposal:${decision.decisionId}:${candidate.residualId}`,
      title: `[residual] ${candidate.description}`.slice(0, 200),
      residualIds: [candidate.residualId],
      confirmation: decision,
    },
  };
}

/**
 * The last step this module may take: a PROPOSAL (which by construction carries a confirmation) may
 * be turned into a typed reference to a task that does not exist yet.
 *
 * The parameter type is `TaskProposal` but the guard is RUNTIME: a caller in plain JS can hand over
 * an open item or a candidate, and `itemClass !== "task_proposal"` then refuses with
 * `CLAIM_NOT_A_PROPOSAL`. That is the difference between a type-level promise and a check — and only
 * the second one survives a JSON boundary.
 */
export function proposalToTaskTodoRef(proposal: unknown, taskId: string): { state: "todo"; todo: TaskTodoRef } | ClaimLayerRefusal {
  if (!isPlainObject(proposal) || proposal.itemClass !== "task_proposal") {
    return {
      state: "refused",
      code: "CLAIM_NOT_A_PROPOSAL",
      detail: `expected a task_proposal (which carries a DecisionConfirmation), got itemClass=${JSON.stringify(isPlainObject(proposal) ? proposal.itemClass : typeof proposal)}`,
    };
  }
  const confirmation = proposal.confirmation;
  if (!isPlainObject(confirmation) || typeof confirmation.decisionId !== "string" || confirmation.decisionId === "") {
    return { state: "refused", code: "CLAIM_NO_CONFIRMATION", detail: "the proposal carries no usable DecisionConfirmation" };
  }
  if (typeof taskId !== "string" || taskId.trim() === "") {
    return { state: "refused", code: "CLAIM_CONFIRMATION_INCOMPLETE", detail: "a todo reference needs the id of the task that was actually created" };
  }
  return {
    state: "todo",
    todo: { itemClass: "task_todo", taskId, fromProposalId: typeof proposal.proposalId === "string" ? proposal.proposalId : "" },
  };
}

// ── READING THE LAYER BACK OUT OF A STORE ──────────────────────────────────────────────────

/**
 * Read the claim layer out of a PEC-003 store. Everything a consumer needs to answer "what does this
 * project claim, and on what evidence?" is counted here, and the two fields that make the answer
 * honest are always present:
 *
 *   · `relationCount` — 0 for a project whose claim layer was judged to have no edges. It is
 *     accompanied by `relations` (a contract `RelationReading`) so "judged zero" (`evaluated`) and
 *     "no claim layer was ever ingested" (`unknown`) are DIFFERENT readings rather than both `[]`.
 *   · `coverage` — taken from PEC-003's own document projection when available (one judge: the
 *     store decides what it covered), and spelled `unknown` with a reason when the store cannot
 *     project a document at all.
 */
export function readClaimLayer(store: GraphStoreFile): ClaimLayerReading {
  const nodeCounts = emptyCounts();
  const edgeCountsByKind = emptyEdgeCounts();
  const claimEdges: GraphRelation[] = [];
  let edgesWithoutEvidence = 0;
  let contractInvalidEdges = 0;

  for (const node of Object.values(store.nodes ?? {})) {
    const entityClass = nodeClassOf(node.id);
    if (entityClass !== null) nodeCounts[entityClass] += 1;
  }
  for (const relation of Object.values(store.relations ?? {})) {
    if (!isClaimEdgeKind(relation.kind)) continue;
    claimEdges.push(relation);
    edgeCountsByKind[relation.kind] = (edgeCountsByKind[relation.kind] ?? 0) + 1;
    const refs = Array.isArray(relation.evidenceRefs) ? relation.evidenceRefs : [];
    if (refs.length === 0 || !(EVIDENCE_TYPES as readonly string[]).includes(relation.evidenceType)) edgesWithoutEvidence += 1;
    const issues: ContractIssue[] = [];
    validateGraphRelation(relation, issues, `relations.${relation.id}`);
    if (issues.length > 0) contractInvalidEdges += 1;
  }

  // "Judged zero" vs "never looked": a claim-layer watermark is the evidence that SOMEONE ingested a
  // claim layer into this store. Without one, an empty relation table is not a zero reading.
  const claimSources = Object.keys(store.watermarks ?? {}).filter((sourceKey) => sourceKey.startsWith("claim-layer:"));
  let relations: RelationReading;
  if (claimEdges.length > 0) {
    relations = { state: "evaluated", relations: claimEdges, reason: null };
  } else if (claimSources.length > 0) {
    relations = evaluatedZeroRelations();
  } else {
    relations = unknownRelations("no claim-layer source has been ingested into this store — zero edges here is 'not looked', not 'judged zero'");
  }

  const snapshot = snapshotDocument(store);
  const coverage: Coverage =
    snapshot.state === "ok"
      ? snapshot.document.coverage
      : {
          state: "unknown",
          scope: store.workspaceScope ?? "unknown",
          includedSources: [],
          excludedSources: [],
          note: `the store could not project a document (${snapshot.reason ?? "no reason recorded"}), so its coverage is not known`,
        };

  return {
    schema: CLAIM_LAYER_VERSION,
    graphId: store.graphId ?? "unknown",
    workspaceScope: store.workspaceScope ?? "unknown",
    nodeCounts,
    relationCount: claimEdges.length,
    relations,
    coverage,
    edgeCountsByKind,
    edgesWithoutEvidence,
    contractInvalidEdges,
  };
}

// ── RESIDUAL CLOSURE: read out, never written by a reader ──────────────────────────────────

/** A residual as a READER sees it: its closure state, its own evidence, and nothing it could be
 *  turned into. PEC-007's assessment consumes exactly this — which is why it is a separate type and
 *  not just `GraphNode`: a node carries writers' fields (`id`/`kind`/`temporal`), and handing those to
 *  an assessor invites it to "just fix one". */
export interface ResidualReading {
  residualId: string;
  /** `unknown` when the node's `attrs.status` is absent or is not one of `RESIDUAL_STATES` — a
   *  residual whose closure state cannot be read is NOT closed and is NOT open; it is unreadable, and
   *  the difference matters to anyone deciding whether a goal may be called accepted. */
  state: ResidualState | "unknown";
  description: string;
  category: string | null;
  evidenceRefs: GraphEvidenceRef[];
}

/**
 * Normalise a raw closure word into the closed vocabulary. A word outside `RESIDUAL_STATES` is
 * `unknown` — never `candidate` (which would invent an open gap) and never `closed`.
 */
export function residualStateOf(value: unknown): ResidualState | "unknown" {
  return typeof value === "string" && (RESIDUAL_STATES as readonly string[]).includes(value) ? (value as ResidualState) : "unknown";
}

/**
 * Which of the three closure buckets a residual state falls in — the ONE place that decides what
 * "closed" means. `unknown` gets its own bucket because collapsing it into `open` would report a
 * fabricated gap, and collapsing it into `closed` would report a fabrication of the dangerous kind
 * (硬规则 3b: "could not read" must not share an output with "passed").
 *
 * A word outside `RESIDUAL_STATES` is `unknown`, NOT `open`: an unreadable state is not a member of
 * the open set either, and treating every unrecognised word as "open" would let a typo in a producer
 * become a fabricated gap (硬规则 3: enumerate, do not boolean).
 */
export function residualClosureOf(state: ResidualState | "unknown" | unknown): "open" | "closed" | "unknown" {
  const normalised = residualStateOf(state);
  if (normalised === "closed") return "closed";
  if (normalised === "unknown") return "unknown";
  return "open";
}

/** Read every residual node out of a store, in a stable (id-sorted) order so two runs over the same
 *  store produce byte-identical assessments. Read-only: it takes `GraphStoreFile` and returns plain
 *  data. */
export function residualReadings(store: GraphStoreFile): ResidualReading[] {
  const readings: ResidualReading[] = [];
  for (const node of Object.values((store && store.nodes) || {})) {
    if (nodeClassOf(node.id) !== "residual") continue;
    const attrs = isPlainObject(node.attrs) ? node.attrs : {};
    readings.push({
      residualId: node.id,
      state: residualStateOf(attrs.status),
      description: typeof attrs.description === "string" && attrs.description !== "" ? attrs.description : String(node.label ?? ""),
      category: typeof attrs.category === "string" && attrs.category !== "" ? attrs.category : null,
      evidenceRefs: Array.isArray(node.evidenceRefs) ? node.evidenceRefs : [],
    });
  }
  return readings.sort((left, right) => left.residualId.localeCompare(right.residualId));
}

/** The layer's own vocabulary, as data — the checker compares it against the CONTRACT's lists
 *  instead of restating it in prose (a subset relation, so the claim layer can never mint a
 *  relation kind the store would reject at write time). */
export function describeClaimLayer(): {
  version: string;
  entityClasses: readonly ClaimEntityClass[];
  edgeKinds: readonly ClaimEdgeKind[];
  matrix: Readonly<Record<string, readonly ClaimEdgeKind[]>>;
  residualStates: readonly ResidualState[];
  openItemClasses: readonly OpenItemClass[];
  errorCodes: readonly ClaimLayerErrorCode[];
  nodeKindsOutsideContract: ClaimEntityClass[];
  edgeKindsOutsideContract: ClaimEdgeKind[];
} {
  return {
    version: CLAIM_LAYER_VERSION,
    entityClasses: CLAIM_ENTITY_CLASSES,
    edgeKinds: CLAIM_EDGE_KINDS,
    matrix: CLAIM_EDGE_MATRIX,
    residualStates: RESIDUAL_STATES,
    openItemClasses: OPEN_ITEM_CLASSES,
    errorCodes: CLAIM_LAYER_ERROR_CODES,
    nodeKindsOutsideContract: CLAIM_ENTITY_CLASSES.filter((entityClass) => !(GRAPH_NODE_KINDS as readonly string[]).includes(entityClass)),
    edgeKindsOutsideContract: CLAIM_EDGE_KINDS.filter((kind) => !(GRAPH_RELATION_KINDS as readonly string[]).includes(kind)),
  };
}
