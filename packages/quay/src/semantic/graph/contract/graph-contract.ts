// graph-contract.ts — PEC-002: the ONE typed semantic-graph contract every later PEC task consumes.
//
// ── WHY THIS FILE EXISTS BEFORE ANY STORAGE OR PROJECTION ──────────────────────────────────────
// PEC-003 (store), PEC-004 (theme identity), PEC-005 (history), PEC-006 (goal/claim/residual),
// PEC-007 (assessment), PEC-008 (projection) all read and write the same object. If each of them
// invents its own field names and its own "no data" spelling, the graph stops being one graph and
// starts being N incompatible projections that happen to share a topic. So the vocabulary is fixed
// HERE, once, as types + a runtime validator, and the doc (`docs/references/pec-graph-contract.md`)
// is checked against this module by `scripts/analysis/pec-002-graph-contract.mjs` rather than
// trusted to stay in sync by discipline (硬规则: prose alone gets paraphrased away).
//
// ── THE THREE RULES THIS FILE ENFORCES (they are the whole point) ──────────────────────────────
// 1. NO OMITTED FIELD MAY MEAN "NONE".  `relations` is REQUIRED and its emptiness is carried by an
//    explicit state word. The real plantuml-js report (`run-20261227T232252Z-a03121/report.json`)
//    has themes/developments/openItems but NO `relations` key at all — an omitted field. Reading
//    that omission as "0 relations" is an inference the source never made. `RELATIONS_OMITTED`
//    exists to refuse that inference (see the fixture set in the checker).
// 2. "NOT JUDGED" IS A VALUE, NOT A FALSY.  `unknown` and `not-evaluated` never share a
//    representation with `false`/absent (硬规则 3b). Every state position in this contract is a
//    STRING WORD from a closed enum; the validator rejects a boolean with
//    `BOOLEAN_STATE_NOT_ALLOWED` so `false` can never quietly stand in for "unknown".
// 3. A RELATION WITHOUT RE-READABLE EVIDENCE IS NOT A RELATION.  `evidenceRefs` must be non-empty
//    and each ref must carry an `excerptHash` + a locator derived from its own structured fields,
//    so a consumer can re-read the cited carrier (PEC-007 needs both directions of evidence).
//
// ── WHAT THIS FILE DELIBERATELY DOES NOT DO ────────────────────────────────────────────────────
// · No persistence, no file layout, no dirty tracking (PEC-003's `graph-store.ts`).
// · No theme merging (PEC-004), no time-series queries (PEC-005), no projection (PEC-008).
// · No external graph database, no new runtime dependency — pure types + pure functions so the
//   package dependency direction (`semantic/` depends on `kernel/`, nothing depends on `semantic/`
//   in a cycle) is unchanged. That is why the ADR-007 dark axis stays dark for this task.
//
// ── VOCABULARY INVARIANT (checked by the checker, not by eyeball) ──────────────────────────────
// `CONTRACT_ERROR_CODES` is the single source of the failure vocabulary: the validator may only
// push a code from it, and the doc may only document a code from it. The checker compares BOTH
// directions, so adding a code without documenting it (or documenting one that no longer exists)
// turns the checker red.

// `mechanical | model | proposed` is ONE vocabulary shared with the domain-history contract, so it
// is DECLARED once in the neutral leaf and imported here — not re-typed. This module keeps it on its
// public surface by re-export (`G.EVIDENCE_TYPES` / `G.EvidenceType` are unchanged for every
// consumer), while PEC-002's AC4 scanner can still tell a re-export from a second declaration: the
// leaf is `EVIDENCE_TYPES`'s one home, and a `const EVIDENCE_TYPES` anywhere else is a finding.
import { EVIDENCE_TYPES } from "../../evidence-types.ts";
import type { EvidenceType } from "../../evidence-types.ts";

export { EVIDENCE_TYPES };
export type { EvidenceType };

// ── VERSION ────────────────────────────────────────────────────────────────────────────────────

/**
 * The contract version. Bumped whenever a field's MEANING changes; additive fields that older
 * readers may ignore do not bump it. PEC-003 persists this string with every document so a store
 * read by a newer build can refuse (`CONTRACT_VERSION_UNSUPPORTED`) instead of mis-reading.
 *
 * ── ADDITIVE CLOSED-ENUM MEMBERS DO NOT BUMP (rule refined by PEC-006, 2026-12-28) ─────────────
 * The version's purpose is to prevent a SILENT mis-read. Adding a member to a closed enum cannot
 * produce one: an older reader meets the new value and refuses it loudly (`UNKNOWN_NODE_KIND` /
 * `UNKNOWN_RELATION_KIND` — the store re-validates rows on read, so such a file reads as
 * `unreadable`, never as a graph with a quietly-ignored edge). Bumping would instead *guarantee* the
 * bad outcome — every store persisted under v1 becomes `contract-mismatch` — and would cost the
 * negative-control fixtures a placeholder version literal (`pec-002`'s `unsupported-contract-version`
 * arm pins an arbitrary unsupported string). So: MEANING changes and REMOVALS bump; additive members
 * of a closed enum do not. PEC-006 added `evidence` + the claim-edge kinds under this rule; the
 * human-readable doc (`docs/references/pec-graph-contract.md`) is checked against the module in both
 * directions, so those members are documented there in the same change.
 */
export const GRAPH_CONTRACT_VERSION = "quay-pec-graph/v1";

// ── CLOSED ENUMERATIONS ────────────────────────────────────────────────────────────────────────
// Every one of these is a closed set. An unlisted value is a hard failure, never a "carried
// through" unknown, because a value nobody declared is a value nobody can render (硬规则 3).

/** Node categories the graph can carry. Chosen to cover the cockpit's questions, not to be
 *  extensible-by-accident: a new category is a meaning-level addition (see the additive-member rule
 *  on GRAPH_CONTRACT_VERSION above).
 *
 *  `goal` / `claim` / `evidence` / `residual` are PEC-006's four claim-graph classes; the legal
 *  edges between them are NOT free — they live in one table, `claim-residual.ts`'s
 *  `CLAIM_EDGE_MATRIX`, and each member of that table is a subset of this list (the checker compares
 *  the two, so a claim edge can never introduce a relation kind the contract does not know).
 *  `evidence` is a NODE and not a `GraphEvidenceRef`: a ref is a pointer to a re-readable carrier
 *  (`task:PEC-002#Acceptance Criteria@L40-L44`), while an evidence node is an entity in the claim
 *  graph that carries a stance toward a claim and can itself be cited. Collapsing the two would make
 *  "the evidence for X" and "the pointer to where X's text lives" the same value, and PEC-007 needs
 *  to count them separately. */
export const GRAPH_NODE_KINDS = [
  "task",
  "commit",
  "session",
  "report-section",
  "theme",
  "goal",
  "claim",
  "evidence",
  "residual",
] as const;
export type NodeKind = (typeof GRAPH_NODE_KINDS)[number];

/** Relation categories. Each answers a distinct question, which is why they are not collapsed:
 *  `derived_from` (provenance) / `evidenced_by` (support) / `belongs_to` (composition) /
 *  `relates_to` (association) / `supersedes` (replacement) / `blocks` (ordering).
 *
 *  The last seven are PEC-006's claim-graph vocabulary, and they exist as KINDS rather than as a
 *  free-text `note` on a generic edge because PEC-007/PEC-008 must FILTER by stance ("show me the
 *  evidence that opposes this goal"); a stance carried in prose is a stance nobody can query.
 *  `undetermined` is the load-bearing one: an edge whose stance the source states but does not
 *  judge is a real edge, and it must not be reported as `supports` (that would be a judgement
 *  nobody made — 硬规则 3b). It is a closed word, not a missing one.
 *
 *    claim    → goal      supports | opposes | qualifies
 *    evidence → claim     supports | refutes  | undetermined
 *    evidence → residual  supports | refutes  | undetermined
 *    residual → claim     unresolved | partially_resolved
 *    residual → goal      unresolved | partially_resolved
 *
 *  The matrix above is prose here for the reader; `CLAIM_EDGE_MATRIX` is the machine form and the
 *  only judge. */
export const GRAPH_RELATION_KINDS = [
  "derived_from",
  "evidenced_by",
  "belongs_to",
  "relates_to",
  "supersedes",
  "blocks",
  "supports",
  "opposes",
  "qualifies",
  "refutes",
  "undetermined",
  "unresolved",
  "partially_resolved",
] as const;
export type RelationKind = (typeof GRAPH_RELATION_KINDS)[number];

/**
 * HOW a relation came to be asserted. This is the single most load-bearing field in the contract:
 * a `mechanical` edge may be re-derived and trusted, a `model` edge is an inference that must be
 * shown with its evidence, and a `proposed` edge is a hypothesis that must never be rendered as a
 * fact (PEC-007's 正反证据 split, PEC-008's projection filter).
 *
 * The vocabulary itself is DECLARED in `semantic/evidence-types.ts` (one home, shared with the
 * domain-history contract) and re-exported at the top of this file — this position documents it and
 * never re-spells it. `scripts/analysis/pec-002-graph-contract.mjs` refuses a second literal.
 */

/** What kind of carrier a `GraphEvidenceRef` points at. Each kind has its own required locator parts
 *  (see `EVIDENCE_LOCATOR_SPECS`) so a consumer knows how to re-read it. */
export const EVIDENCE_KINDS = [
  "task-section",
  "git-commit",
  "session-message",
  "report-section",
  "file",
  "gate-event",
] as const;
export type EvidenceKind = (typeof EVIDENCE_KINDS)[number];

/**
 * Declared precision of an OBSERVED date literal. Not cosmetic: task frontmatter often carries a
 * day (`2026-12-27`), git commits carry a second, session records carry milliseconds. Flattening
 * them all to a millisecond timestamp invents precision the source did not have, and PEC-005
 * orders history by these. `unknown` is for a date that exists in no carrier at all — and it
 * requires a `reason`, so "unknown" is never an empty string or a 1970 epoch.
 */
export const DATE_PRECISIONS = ["millisecond", "second", "minute", "hour", "day", "unknown"] as const;
export type DatePrecision = (typeof DATE_PRECISIONS)[number];

/** Where the date came from. `declared` = written by a human/model in a carrier; the others are
 *  the mechanical carriers this repo actually has. Kept separate from precision because "precise
 *  but of unclear provenance" and "imprecise but authoritative" are different readings. */
export const TIME_SOURCES = [
  "status-event",
  "git-commit",
  "session-transcript",
  "file-mtime",
  "declared",
  "unknown",
] as const;
export type TimeSource = (typeof TIME_SOURCES)[number];

/**
 * The four-valued state of "what relations do we have?".
 *   · `evaluated`       — the source was covered and judged. `relations` may be EMPTY and that
 *                        empty array is then a real reading (explicit zero).
 *   · `missing`        — the source has no relation layer to read (the real plantuml-js report:
 *                        the key does not exist). NOT the same as zero.
 *   · `unknown`        — a judgement was attempted and could not be made.
 *   · `out-of-coverage`— the declared coverage excluded this question.
 * Only `evaluated` may carry a non-empty array; the other three must carry `[]` AND a `reason`.
 */
export const RELATION_STATES = ["evaluated", "missing", "unknown", "out-of-coverage"] as const;
export type RelationState = (typeof RELATION_STATES)[number];

/** What the document's declared coverage actually covered. `full` and `partial` are claims that
 *  must agree with `includedSources`/`excludedSources` (a `full` claim with exclusions is the
 *  classic coverage lie, and is rejected). */
export const COVERAGE_STATES = ["full", "partial", "none", "unknown"] as const;
export type CoverageState = (typeof COVERAGE_STATES)[number];

/** The document's explicit unknown ledger. `none-recorded` is a CLAIM that the producer looked and
 *  found nothing unknown; `not-evaluated` says it did not look. They are different values on
 *  purpose — collapsing them is how "we never checked" becomes "we checked and it was fine". */
export const UNKNOWN_STATES = ["none-recorded", "recorded", "not-evaluated"] as const;
export type UnknownState = (typeof UNKNOWN_STATES)[number];

/**
 * The general four-valued judgement word, for any field that asks "is X present?".
 * `absent` is a JUDGED absence; `unknown` is the ABSENCE OF A JUDGEMENT. `false` cannot express
 * the difference, which is why no state position in this contract accepts a boolean.
 */
export const VERDICTS = ["present", "absent", "unknown", "not-evaluated"] as const;
export type Verdict = (typeof VERDICTS)[number];

// ── FAILURE VOCABULARY (single source; doc + validator are checked against this) ───────────────

export const CONTRACT_ERROR_CODES = [
  "DOCUMENT_NOT_JSON",
  "DOCUMENT_NOT_OBJECT",
  "CONTRACT_VERSION_UNSUPPORTED",
  "MISSING_FIELD",
  "FIELD_WRONG_TYPE",
  "BOOLEAN_STATE_NOT_ALLOWED",
  "UNKNOWN_NODE_KIND",
  "UNKNOWN_RELATION_KIND",
  "UNKNOWN_EVIDENCE_KIND",
  "UNKNOWN_EVIDENCE_TYPE",
  "UNKNOWN_DATE_PRECISION",
  "UNKNOWN_TIME_SOURCE",
  "UNKNOWN_RELATION_STATE",
  "UNKNOWN_COVERAGE_STATE",
  "UNKNOWN_UNKNOWN_STATE",
  "RELATIONS_OMITTED",
  "RELATIONS_NOT_EVALUATED_NONEMPTY",
  "RELATION_REASON_REQUIRED",
  "RELATION_EVIDENCE_REQUIRED",
  "RELATION_ENDPOINT_DANGLING",
  "RELATION_ID_MISMATCH",
  "NODE_ID_KIND_MISMATCH",
  "DUPLICATE_NODE_ID",
  "DUPLICATE_RELATION_ID",
  "NODE_ATTR_REQUIRED",
  "PRECISION_MISMATCH",
  "DATE_UNPARSEABLE",
  "TEMPORAL_UNKNOWN_REASON_REQUIRED",
  "EVIDENCE_EXCERPT_HASH_INVALID",
  "EVIDENCE_LOCATOR_MISMATCH",
  "COVERAGE_FULL_WITH_EXCLUSIONS",
  "COVERAGE_PARTIAL_WITHOUT_EXCLUSIONS",
  "UNKNOWN_ITEMS_REQUIRED",
  "UNKNOWN_NOTE_REQUIRED",
  "UNKNOWN_ITEM_REASON_REQUIRED",
  "SOURCE_FINGERPRINT_INVALID",
] as const;
export type ContractErrorCode = (typeof CONTRACT_ERROR_CODES)[number];

// ── PER-KIND REQUIRED ATTRS (the node's typed payload, all in ONE table) ──────────────────────

export interface NodeAttrRequirements {
  required: readonly string[];
  optional: readonly string[];
}

/**
 * Each node kind's `attrs` payload. `required` keys must be present as NON-EMPTY STRINGS; extra
 * keys are tolerated (forward compatibility for downstream producers) but a required key that is
 * absent or empty is `NODE_ATTR_REQUIRED` — a `task` node with no `status` cannot be projected, so
 * it must be rejected at the boundary rather than rendered as blank.
 */
export const NODE_ATTR_REQUIREMENTS: Readonly<Record<NodeKind, NodeAttrRequirements>> = {
  task: { required: ["title", "status"], optional: ["labels", "shape", "touches"] },
  commit: { required: ["sha"], optional: ["subject", "branch"] },
  session: { required: ["sessionId"], optional: ["projectHash", "turnCount"] },
  "report-section": { required: ["reportRunId", "section"], optional: ["index", "excerptHash"] },
  theme: { required: ["key", "title"], optional: ["summary", "taskIds"] },
  goal: { required: ["goalId"], optional: ["status", "statement"] },
  claim: { required: ["claimId", "text"], optional: ["verdict"] },
  /** `evidenceId` + `summary` are required because an evidence node with no id cannot be an edge
   *  endpoint and one with no summary renders as a blank row. `evidenceKind` (which carrier family)
   *  and `stance` (the node's own declared posture) stay optional: the authoritative stance of an
   *  evidence item is the KIND of its edge, and requiring it here would create a second truth. */
  evidence: { required: ["evidenceId", "summary"], optional: ["evidenceKind", "stance"] },
  residual: { required: ["description"], optional: ["status", "owner"] },
};

/**
 * How each evidence kind's `locator` is DERIVED from its own structured fields. The validator
 * re-derives it and compares (`EVIDENCE_LOCATOR_MISMATCH`), so a locator is never free text that
 * can drift from the fields next to it — the failure that makes a citation un-re-readable
 * (BRANCH: one fact, one representation; the derived string is a convenience, not a second truth).
 */
export const EVIDENCE_LOCATOR_SPECS: Readonly<Record<EvidenceKind, { required: readonly string[]; locator: string }>> = {
  "task-section": { required: ["taskId", "section", "startLine", "endLine"], locator: "task:<taskId>#<section>@L<startLine>-L<endLine>" },
  "git-commit": { required: ["commit"], locator: "git:<commit>" },
  "session-message": { required: ["sessionId", "messageId"], locator: "session:<sessionId>#<messageId>" },
  "report-section": { required: ["reportRunId", "section"], locator: "report:<reportRunId>#<section>" },
  file: { required: ["path"], locator: "file:<path>" },
  "gate-event": { required: ["taskId", "eventId"], locator: "gate:<eventId>@<taskId>" },
};

// ── THE DOCUMENT ──────────────────────────────────────────────────────────────────────────────

/**
 * A pointer to re-readable evidence. `excerptHash` is REQUIRED for every kind: an evidence ref
 * whose text cannot be re-read and re-hashed is an assertion about evidence, not evidence. The
 * shape mirrors what the real task-history report already emits
 * (`{taskId, section, startLine, endLine, excerptHash}` in `developments[].evidence[]`), so PEC-003
 * ingests by mapping, not by inventing.
 *
 * ── WHY THE `Graph` PREFIX (gap-routine-architecture-analysis-cross-package-type-name-collisions-
 * semantic-sibl) ────────────────────────────────────────────────────────────────────────────────
 * `packages/quay/src/semantic/domain-history/contract.ts` declares a DIFFERENT `EvidenceRef`
 * (`{evidenceId, locator: EvidenceLocator, spans, observedAt, readPrefix?}`). The two field sets are
 * disjoint — this is a NAME collision, not a duplicate — so neither import is wrong and no compiler
 * ever complained: with two sibling subpackages exporting the same top-level name, `import type
 * { EvidenceRef }` binds to a different contract depending on WHICH FILE the reader opened. A future
 * cross-package import could not be wrong loudly, only silently. The prefix names the owner in the
 * one place a reader cannot avoid reading it. The check that keeps it 0 is
 * `plugin/scripts/semantic-cross-package-name-collision-check.ts`.
 */
export interface GraphEvidenceRef {
  kind: EvidenceKind;
  /** Derived from the kind's required fields — validated, not trusted. */
  locator: string;
  excerptHash: string;
  taskId?: string;
  section?: string;
  startLine?: number;
  endLine?: number;
  commit?: string;
  sessionId?: string;
  messageId?: string;
  reportRunId?: string;
  path?: string;
  eventId?: string;
  capturedAt?: string;
  datePrecision?: DatePrecision;
}

/** An observed instant plus how precisely it was actually known. */
export interface NodeTemporal {
  /** The literal as declared, or `null` IFF `datePrecision === "unknown"`. */
  at: string | null;
  datePrecision: DatePrecision;
  timeSource: TimeSource;
  /** Required IFF `datePrecision === "unknown"`: WHY the instant is unknown. */
  reason: string | null;
}

export interface GraphNode {
  /** Natural key `"<kind>:<stable-key>"` (e.g. `task:PEC-002`). The `kind` prefix is enforced so
   *  PEC-003 can dedupe on `id` alone without carrying a second table. */
  id: string;
  kind: NodeKind;
  label: string;
  attrs: Record<string, unknown>;
  evidenceRefs: GraphEvidenceRef[];
  temporal: NodeTemporal;
}

/**
 * A typed edge. Three fields are load-bearing:
 *   · `evidenceType` — mechanical | model | proposed (see EVIDENCE_TYPES);
 *   · `evidenceRefs` — REQUIRED and NON-EMPTY (`RELATION_EVIDENCE_REQUIRED`);
 *   · `id`           — the natural dedupe key `"<kind>:<from>-><to>"`. Two assertions of the same
 *                      (kind, from, to) must be MERGED (evidence unioned, earliest `assertedAt`
 *                      wins), never appended as two rows — that is what makes PEC-003's repeated
 *                      ingest idempotent instead of duplicating the graph on every run.
 */
export interface GraphRelation {
  id: string;
  kind: RelationKind;
  /** Node ids. Both must exist in `document.nodes` (`RELATION_ENDPOINT_DANGLING`). */
  from: string;
  to: string;
  evidenceType: EvidenceType;
  evidenceRefs: GraphEvidenceRef[];
  assertedAt: string;
  datePrecision: DatePrecision;
  note: string | null;
}

/** The only carrier of relation emptiness. See RELATION_STATES for why this is four-valued. */
export interface RelationReading {
  state: RelationState;
  relations: GraphRelation[];
  /** Required unless `state === "evaluated"`; must be `null` when evaluated. */
  reason: string | null;
}

export interface Coverage {
  state: CoverageState;
  scope: string;
  includedSources: string[];
  excludedSources: string[];
  note: string | null;
}

export interface UnknownItem {
  aspect: string;
  reason: string;
  affectedNodeIds: string[];
}

export interface UnknownRecord {
  state: UnknownState;
  items: UnknownItem[];
  note: string | null;
}

export interface GraphDocument {
  contractVersion: typeof GRAPH_CONTRACT_VERSION;
  graphId: string;
  workspaceScope: string;
  /** GENERATED timestamp of the document itself — always millisecond ISO-8601 `Z`. Observed dates
   *  carry `datePrecision`; this one does not need to because we produced it. */
  createdAt: string;
  /** Which inputs produced this graph: `sha256:<64 hex>` or `unfingerprinted:<reason>`. The
   *  explicit `unfingerprinted:` prefix exists so "we could not fingerprint" is never the empty
   *  string masquerading as a value. */
  sourceFingerprint: string;
  coverage: Coverage;
  unknown: UnknownRecord;
  nodes: GraphNode[];
  relations: RelationReading;
}

/** Everything a producer supplies; the document adds `contractVersion` (one source of it). */
export type GraphDocumentInput = Omit<GraphDocument, "contractVersion">;

// ── ISSUES + RESULT ──────────────────────────────────────────────────────────────────────────

export interface ContractIssue {
  code: ContractErrorCode;
  /** Dotted path into the document (`relations.relations[2].evidenceRefs`), so a caller can name
   *  the offending row instead of printing "invalid graph". */
  path: string;
  message: string;
}

export type GraphValidationResult =
  | { ok: true; document: GraphDocument; issues: [] }
  | { ok: false; issues: ContractIssue[] };

// ── THE FOUR-VALUED VERDICT HELPER (the "unknown ≠ false" rule, as an API) ────────────────────

export interface VerdictReading {
  /** `null` when the input could not express a verdict at all (a boolean, a number, junk). */
  value: Verdict | null;
  reason: string | null;
  /** True IFF the input was a boolean. Exposed so a caller can distinguish "you sent false" from
   *  "you sent something unparseable" without re-implementing the type check. */
  rejectedBoolean: boolean;
}

/**
 * Read a four-valued verdict. A BOOLEAN is explicitly refused rather than coerced: `false` is not
 * `absent` (a judged absence) and it is certainly not `unknown` (an absence of judgement). This is
 * the one place that decision is made, so no caller has to remember it (硬规则 3b).
 */
export function verdictOf(raw: unknown): VerdictReading {
  if (typeof raw === "boolean") {
    return {
      value: null,
      rejectedBoolean: true,
      reason: `a boolean (${String(raw)}) cannot express a verdict: "absent" is a judged absence and "unknown" is an absence of judgement`,
    };
  }
  if (typeof raw === "string" && (VERDICTS as readonly string[]).includes(raw)) {
    return { value: raw as Verdict, rejectedBoolean: false, reason: null };
  }
  return { value: null, rejectedBoolean: false, reason: "not a verdict word" };
}

// ── DATE PRECISION (no false precision) ──────────────────────────────────────────────────────

const ISO_MS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})\.(\d{3})Z$/;
const ISO_SECOND_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/;
const ISO_MINUTE_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})Z$/;
const ISO_HOUR_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2})Z$/;
const ISO_DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

/** A calendar-valid date? (`Date.UTC` normalizes 2026-02-30 to 2026-03-02, so it must round-trip.) */
function isCalendarDate(year: string, month: string, day: string): boolean {
  const y = Number(year);
  const mo = Number(month);
  const d = Number(day);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const probe = new Date(Date.UTC(y, mo - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === mo - 1 && probe.getUTCDate() === d;
}

function validTimeParts(hh: string, mm: string, ss: string): boolean {
  return Number(hh) <= 23 && Number(mm) <= 59 && Number(ss) <= 60;
}

/**
 * The precision a literal actually CARRIES. `null` means unparseable (reported as
 * `DATE_UNPARSEABLE`). Only `Z`-suffixed UTC forms and bare `YYYY-MM-DD` are accepted in v1:
 * accepting offsets would make two literals denote the same instant while comparing unequal as
 * strings, which PEC-003 would then treat as two different events.
 */
export function precisionOfDateLiteral(literal: unknown): DatePrecision | null {
  if (typeof literal !== "string") return null;
  let m = ISO_MS_RE.exec(literal);
  if (m && isCalendarDate(m[1], m[2], m[3]) && validTimeParts(m[4], m[5], m[6])) return "millisecond";
  m = ISO_SECOND_RE.exec(literal);
  if (m && isCalendarDate(m[1], m[2], m[3]) && validTimeParts(m[4], m[5], m[6])) return "second";
  m = ISO_MINUTE_RE.exec(literal);
  if (m && isCalendarDate(m[1], m[2], m[3]) && validTimeParts(m[4], m[5], "00")) return "minute";
  m = ISO_HOUR_RE.exec(literal);
  if (m && isCalendarDate(m[1], m[2], m[3]) && Number(m[4]) <= 23) return "hour";
  m = ISO_DAY_RE.exec(literal);
  if (m && isCalendarDate(m[1], m[2], m[3])) return "day";
  return null;
}

/** Precision rank, for "declared must not be MORE precise than the literal". */
const PRECISION_RANK: Readonly<Record<DatePrecision, number>> = {
  millisecond: 4,
  second: 3,
  minute: 2,
  hour: 1,
  day: 0,
  unknown: -1,
};

// ── SMALL READ HELPERS ───────────────────────────────────────────────────────────────────────

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function push(issues: ContractIssue[], code: ContractErrorCode, path: string, message: string): void {
  issues.push({ code, path, message });
}

function hasOwn(rec: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(rec, key);
}

/**
 * Read a state word from a closed enum. Centralised so the boolean refusal and the "unknown value"
 * code are spelled the same way everywhere — this is the mechanism behind AC2's
 * "`unknown`/`not-evaluated` and `false` do not share a value".
 */
function stateWord<T extends string>(
  rec: Record<string, unknown>,
  key: string,
  allowed: readonly T[],
  path: string,
  issues: ContractIssue[],
  unknownCode: ContractErrorCode,
): T | null {
  const fieldPath = path === "" ? key : `${path}.${key}`;
  if (!hasOwn(rec, key)) {
    push(issues, "MISSING_FIELD", fieldPath, `required field "${key}" is absent`);
    return null;
  }
  const raw = rec[key];
  if (typeof raw === "boolean") {
    const reading = verdictOf(raw);
    push(issues, "BOOLEAN_STATE_NOT_ALLOWED", fieldPath, reading.reason ?? "boolean state");
    return null;
  }
  if (typeof raw !== "string") {
    push(issues, "FIELD_WRONG_TYPE", fieldPath, `expected one of ${allowed.join("|")}, got ${raw === null ? "null" : typeof raw}`);
    return null;
  }
  if (!(allowed as readonly string[]).includes(raw)) {
    push(issues, unknownCode, fieldPath, `"${raw}" is not one of ${allowed.join("|")}`);
    return null;
  }
  return raw as T;
}

function requiredString(rec: Record<string, unknown>, key: string, path: string, issues: ContractIssue[]): string | null {
  const fieldPath = path === "" ? key : `${path}.${key}`;
  if (!hasOwn(rec, key)) {
    push(issues, "MISSING_FIELD", fieldPath, `required field "${key}" is absent`);
    return null;
  }
  const raw = rec[key];
  if (typeof raw !== "string" || raw.trim() === "") {
    push(issues, "FIELD_WRONG_TYPE", fieldPath, `expected a non-empty string, got ${raw === null ? "null" : typeof raw}`);
    return null;
  }
  return raw;
}

function nullableString(rec: Record<string, unknown>, key: string, path: string, issues: ContractIssue[]): string | null {
  const fieldPath = path === "" ? key : `${path}.${key}`;
  if (!hasOwn(rec, key)) {
    push(issues, "MISSING_FIELD", fieldPath, `required field "${key}" is absent (use null to say "not applicable")`);
    return null;
  }
  const raw = rec[key];
  if (raw === null) return null;
  if (typeof raw !== "string") {
    push(issues, "FIELD_WRONG_TYPE", fieldPath, `expected string|null, got ${typeof raw}`);
    return null;
  }
  return raw;
}

function stringArray(rec: Record<string, unknown>, key: string, path: string, issues: ContractIssue[]): string[] | null {
  const fieldPath = path === "" ? key : `${path}.${key}`;
  if (!hasOwn(rec, key)) {
    push(issues, "MISSING_FIELD", fieldPath, `required field "${key}" is absent`);
    return null;
  }
  const raw = rec[key];
  if (!Array.isArray(raw) || raw.some((v) => typeof v !== "string")) {
    push(issues, "FIELD_WRONG_TYPE", fieldPath, "expected string[]");
    return null;
  }
  return raw as string[];
}

const EXCERPT_HASH_RE = /^sha256:[a-f0-9]{64}$/;
const SOURCE_FINGERPRINT_RE = /^sha256:[a-f0-9]{64}$/;

// ── EVIDENCE REF ────────────────────────────────────────────────────────────────────────────

/** Re-derive a ref's canonical locator from its own structured fields (see EVIDENCE_LOCATOR_SPECS). */
export function locatorFor(ref: Pick<GraphEvidenceRef, "kind"> & Record<string, unknown>): string | null {
  const pick = (key: string): string | null => {
    const v = (ref as Record<string, unknown>)[key];
    if (typeof v === "string" && v !== "") return v;
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
    return null;
  };
  switch (ref.kind) {
    case "task-section": {
      const taskId = pick("taskId");
      const section = pick("section");
      const startLine = pick("startLine");
      const endLine = pick("endLine");
      return taskId && section && startLine && endLine ? `task:${taskId}#${section}@L${startLine}-L${endLine}` : null;
    }
    case "git-commit": {
      const commit = pick("commit");
      return commit ? `git:${commit}` : null;
    }
    case "session-message": {
      const sessionId = pick("sessionId");
      const messageId = pick("messageId");
      return sessionId && messageId ? `session:${sessionId}#${messageId}` : null;
    }
    case "report-section": {
      const reportRunId = pick("reportRunId");
      const section = pick("section");
      return reportRunId && section ? `report:${reportRunId}#${section}` : null;
    }
    case "file": {
      const filePath = pick("path");
      return filePath ? `file:${filePath}` : null;
    }
    case "gate-event": {
      const taskId = pick("taskId");
      const eventId = pick("eventId");
      return taskId && eventId ? `gate:${eventId}@${taskId}` : null;
    }
    default:
      return null;
  }
}

/** Validate ONE evidence ref. Exported because PEC-003 validates incrementally (per node/relation)
 *  rather than re-validating a whole document on every ingest. */
export function validateEvidenceRef(value: unknown, issues: ContractIssue[], path: string): GraphEvidenceRef | null {
  const rec = asRecord(value);
  if (!rec) {
    push(issues, "FIELD_WRONG_TYPE", path, "evidence ref must be an object");
    return null;
  }
  const kind = stateWord(rec, "kind", EVIDENCE_KINDS, path, issues, "UNKNOWN_EVIDENCE_KIND");
  if (!kind) return null;

  for (const key of EVIDENCE_LOCATOR_SPECS[kind].required) {
    if (!hasOwn(rec, key)) {
      push(issues, "MISSING_FIELD", `${path}.${key}`, `evidence kind "${kind}" requires "${key}"`);
    }
  }

  const excerptHash = requiredString(rec, "excerptHash", path, issues);
  if (excerptHash && !EXCERPT_HASH_RE.test(excerptHash)) {
    push(
      issues,
      "EVIDENCE_EXCERPT_HASH_INVALID",
      `${path}.excerptHash`,
      `expected "sha256:<64 lowercase hex>", got ${JSON.stringify(excerptHash)} — an evidence ref whose excerpt cannot be re-hashed is not evidence`,
    );
  }

  const declaredLocator = requiredString(rec, "locator", path, issues);
  const derived = locatorFor({ ...rec, kind });
  if (derived === null) {
    push(issues, "EVIDENCE_LOCATOR_MISMATCH", path, `cannot derive a locator for kind "${kind}" from the fields supplied`);
  } else if (declaredLocator !== null && declaredLocator !== derived) {
    push(
      issues,
      "EVIDENCE_LOCATOR_MISMATCH",
      `${path}.locator`,
      `declared ${JSON.stringify(declaredLocator)} but the fields derive ${JSON.stringify(derived)} — a locator that disagrees with its own fields cites nothing`,
    );
  }

  if (hasOwn(rec, "datePrecision")) {
    const precision = stateWord(rec, "datePrecision", DATE_PRECISIONS, path, issues, "UNKNOWN_DATE_PRECISION");
    const capturedAt = rec.capturedAt;
    if (precision && precision !== "unknown" && typeof capturedAt === "string") {
      const actual = precisionOfDateLiteral(capturedAt);
      if (actual === null) {
        push(issues, "DATE_UNPARSEABLE", `${path}.capturedAt`, `cannot read ${JSON.stringify(capturedAt)} as an ISO-8601 UTC literal`);
      } else if (PRECISION_RANK[precision] > PRECISION_RANK[actual]) {
        push(
          issues,
          "PRECISION_MISMATCH",
          `${path}.datePrecision`,
          `declared "${precision}" but ${JSON.stringify(capturedAt)} only carries "${actual}"`,
        );
      }
    }
  }

  return rec as unknown as GraphEvidenceRef;
}

// ── TEMPORAL ────────────────────────────────────────────────────────────────────────────────

export function validateNodeTemporal(value: unknown, issues: ContractIssue[], path: string): NodeTemporal | null {
  const rec = asRecord(value);
  if (!rec) {
    push(issues, "FIELD_WRONG_TYPE", path, "temporal must be an object (use {datePrecision:\"unknown\", reason:…} — there is no boolean form)");
    return null;
  }
  const precision = stateWord(rec, "datePrecision", DATE_PRECISIONS, path, issues, "UNKNOWN_DATE_PRECISION");
  stateWord(rec, "timeSource", TIME_SOURCES, path, issues, "UNKNOWN_TIME_SOURCE");
  const reason = nullableString(rec, "reason", path, issues);

  if (!hasOwn(rec, "at")) {
    push(issues, "MISSING_FIELD", `${path}.at`, "required field \"at\" is absent (use null with datePrecision:\"unknown\")");
    return null;
  }
  const at = rec.at;
  if (!precision) return null;

  if (precision === "unknown") {
    if (at !== null) {
      push(issues, "PRECISION_MISMATCH", `${path}.at`, `datePrecision is "unknown" but "at" is ${JSON.stringify(at)} — an unknown instant must be null, never an epoch or empty string`);
    }
    if (reason === null || reason.trim() === "") {
      push(issues, "TEMPORAL_UNKNOWN_REASON_REQUIRED", `${path}.reason`, "datePrecision \"unknown\" must say WHY the instant is unknown");
    }
    return rec as unknown as NodeTemporal;
  }

  if (typeof at !== "string" || at === "") {
    push(issues, "PRECISION_MISMATCH", `${path}.at`, `datePrecision "${precision}" requires a literal "at", got ${at === null ? "null" : typeof at}`);
    return rec as unknown as NodeTemporal;
  }
  const actual = precisionOfDateLiteral(at);
  if (actual === null) {
    push(issues, "DATE_UNPARSEABLE", `${path}.at`, `cannot read ${JSON.stringify(at)} as an ISO-8601 UTC literal`);
    return rec as unknown as NodeTemporal;
  }
  if (PRECISION_RANK[precision] > PRECISION_RANK[actual]) {
    push(
      issues,
      "PRECISION_MISMATCH",
      `${path}.datePrecision`,
      `declared "${precision}" but ${JSON.stringify(at)} only carries "${actual}" — precision may be under-claimed, never invented`,
    );
  }
  return rec as unknown as NodeTemporal;
}

// ── NODE ────────────────────────────────────────────────────────────────────────────────────

export function validateGraphNode(value: unknown, issues: ContractIssue[], path: string): GraphNode | null {
  const rec = asRecord(value);
  if (!rec) {
    push(issues, "FIELD_WRONG_TYPE", path, "node must be an object");
    return null;
  }
  const kind = stateWord(rec, "kind", GRAPH_NODE_KINDS, path, issues, "UNKNOWN_NODE_KIND");
  requiredString(rec, "label", path, issues);
  const id = requiredString(rec, "id", path, issues);
  if (id && kind && !id.startsWith(`${kind}:`)) {
    push(
      issues,
      "NODE_ID_KIND_MISMATCH",
      `${path}.id`,
      `id ${JSON.stringify(id)} must start with "${kind}:" so the natural key alone identifies the kind`,
    );
  }

  const attrs = asRecord(rec.attrs);
  if (!attrs) {
    push(issues, "FIELD_WRONG_TYPE", `${path}.attrs`, "attrs must be an object");
  } else if (kind) {
    for (const key of NODE_ATTR_REQUIREMENTS[kind].required) {
      const v = attrs[key];
      if (!hasOwn(attrs, key) || typeof v !== "string" || v.trim() === "") {
        push(issues, "NODE_ATTR_REQUIRED", `${path}.attrs.${key}`, `node kind "${kind}" requires a non-empty string attr "${key}"`);
      }
    }
  }

  const refs = rec.evidenceRefs;
  if (!Array.isArray(refs)) {
    push(issues, "FIELD_WRONG_TYPE", `${path}.evidenceRefs`, "evidenceRefs must be an array (use [] only when the node itself came from the covered source)");
  } else {
    refs.forEach((ref, i) => validateEvidenceRef(ref, issues, `${path}.evidenceRefs[${i}]`));
  }

  validateNodeTemporal(rec.temporal, issues, `${path}.temporal`);

  return rec as unknown as GraphNode;
}

// ── RELATION ────────────────────────────────────────────────────────────────────────────────

export function validateGraphRelation(value: unknown, issues: ContractIssue[], path: string): GraphRelation | null {
  const rec = asRecord(value);
  if (!rec) {
    push(issues, "FIELD_WRONG_TYPE", path, "relation must be an object");
    return null;
  }
  const kind = stateWord(rec, "kind", GRAPH_RELATION_KINDS, path, issues, "UNKNOWN_RELATION_KIND");
  const id = requiredString(rec, "id", path, issues);
  const from = requiredString(rec, "from", path, issues);
  const to = requiredString(rec, "to", path, issues);
  stateWord(rec, "evidenceType", EVIDENCE_TYPES, path, issues, "UNKNOWN_EVIDENCE_TYPE");
  nullableString(rec, "note", path, issues);

  if (id && kind && from && to) {
    const derived = `${kind}:${from}->${to}`;
    if (id !== derived) {
      push(
        issues,
        "RELATION_ID_MISMATCH",
        `${path}.id`,
        `declared ${JSON.stringify(id)} but this relation's natural key is ${JSON.stringify(derived)} — the id is the dedupe key, not a label`,
      );
    }
  }

  // AC2: a relation with no evidence is refused. An empty array is the same refusal as a missing
  // key — "we have no evidence for this edge" is what makes it a proposal, not a relation.
  const refs = rec.evidenceRefs;
  if (!hasOwn(rec, "evidenceRefs")) {
    push(
      issues,
      "RELATION_EVIDENCE_REQUIRED",
      `${path}.evidenceRefs`,
      "every relation must carry evidenceRefs[] — an edge with no re-readable evidence cannot be asserted",
    );
  } else if (!Array.isArray(refs)) {
    push(issues, "FIELD_WRONG_TYPE", `${path}.evidenceRefs`, "evidenceRefs must be an array");
  } else if (refs.length === 0) {
    push(
      issues,
      "RELATION_EVIDENCE_REQUIRED",
      `${path}.evidenceRefs`,
      "evidenceRefs must be non-empty — an empty array is the placeholder this contract exists to refuse",
    );
  } else {
    refs.forEach((ref, i) => validateEvidenceRef(ref, issues, `${path}.evidenceRefs[${i}]`));
  }

  const assertedAt = requiredString(rec, "assertedAt", path, issues);
  const precision = stateWord(rec, "datePrecision", DATE_PRECISIONS, path, issues, "UNKNOWN_DATE_PRECISION");
  if (assertedAt && precision && precision !== "unknown") {
    const actual = precisionOfDateLiteral(assertedAt);
    if (actual === null) {
      push(issues, "DATE_UNPARSEABLE", `${path}.assertedAt`, `cannot read ${JSON.stringify(assertedAt)} as an ISO-8601 UTC literal`);
    } else if (PRECISION_RANK[precision] > PRECISION_RANK[actual]) {
      push(issues, "PRECISION_MISMATCH", `${path}.datePrecision`, `declared "${precision}" but ${JSON.stringify(assertedAt)} only carries "${actual}"`);
    }
  }

  return rec as unknown as GraphRelation;
}

// ── RELATION READING (the explicit-empty carrier) ───────────────────────────────────────────

/**
 * Validate the relation reading. This is the AC2 core: three independent refusals —
 * omitted field, boolean state, and (state ≠ evaluated with a non-empty array).
 */
export function validateRelationReading(value: unknown, issues: ContractIssue[], path: string): RelationReading | null {
  const rec = asRecord(value);
  if (!rec) {
    push(issues, "FIELD_WRONG_TYPE", path, "relations must be an object {state, relations, reason}");
    return null;
  }
  const state = stateWord(rec, "state", RELATION_STATES, path, issues, "UNKNOWN_RELATION_STATE");
  const reason = nullableString(rec, "reason", path, issues);
  const rows = rec.relations;
  if (!hasOwn(rec, "relations")) {
    push(
      issues,
      "RELATIONS_OMITTED",
      `${path}.relations`,
      "the relations ARRAY is required even when there are none — omission is not \"zero\" (see the real plantuml-js report, which has no relations key at all)",
    );
    return null;
  }
  if (!Array.isArray(rows)) {
    push(issues, "FIELD_WRONG_TYPE", `${path}.relations`, "relations must be an array");
    return null;
  }
  rows.forEach((row, i) => validateGraphRelation(row, issues, `${path}.relations[${i}]`));

  if (state && state !== "evaluated") {
    if (rows.length > 0) {
      push(
        issues,
        "RELATIONS_NOT_EVALUATED_NONEMPTY",
        `${path}.relations`,
        `state "${state}" means the question was NOT judged, so it cannot carry ${rows.length} relation(s)`,
      );
    }
    if (reason === null || reason.trim() === "") {
      push(issues, "RELATION_REASON_REQUIRED", `${path}.reason`, `state "${state}" must say WHY the relations are not evaluated`);
    }
  }
  if (state === "evaluated" && reason !== null) {
    push(issues, "RELATION_REASON_REQUIRED", `${path}.reason`, "state \"evaluated\" must carry a null reason (an evaluated reading has no excuse to record)");
  }
  return rec as unknown as RelationReading;
}

/** The ONLY way to say "judged, and there are none". */
export function evaluatedZeroRelations(): RelationReading {
  return { state: "evaluated", relations: [], reason: null };
}

/** The source has no relation layer at all (not zero — unread). */
export function missingRelations(reason: string): RelationReading {
  return { state: "missing", relations: [], reason };
}

/** A judgement was attempted and could not be made. */
export function unknownRelations(reason: string): RelationReading {
  return { state: "unknown", relations: [], reason };
}

/** The declared coverage excluded the question. */
export function outOfCoverageRelations(reason: string): RelationReading {
  return { state: "out-of-coverage", relations: [], reason };
}

// ── COVERAGE + UNKNOWN ──────────────────────────────────────────────────────────────────────

export function validateCoverage(value: unknown, issues: ContractIssue[], path: string): Coverage | null {
  const rec = asRecord(value);
  if (!rec) {
    push(issues, "FIELD_WRONG_TYPE", path, "coverage must be an object");
    return null;
  }
  const state = stateWord(rec, "state", COVERAGE_STATES, path, issues, "UNKNOWN_COVERAGE_STATE");
  requiredString(rec, "scope", path, issues);
  const included = stringArray(rec, "includedSources", path, issues);
  const excluded = stringArray(rec, "excludedSources", path, issues);
  const note = nullableString(rec, "note", path, issues);

  if (state && included && excluded) {
    if (state === "full" && excluded.length > 0) {
      push(issues, "COVERAGE_FULL_WITH_EXCLUSIONS", `${path}.excludedSources`, `state "full" cannot exclude ${excluded.length} source(s)`);
    }
    if (state === "full" && included.length === 0) {
      push(issues, "COVERAGE_FULL_WITH_EXCLUSIONS", `${path}.includedSources`, 'state "full" with an empty includedSources covers nothing');
    }
    if (state === "partial" && excluded.length === 0) {
      push(issues, "COVERAGE_PARTIAL_WITHOUT_EXCLUSIONS", `${path}.excludedSources`, 'state "partial" must NAME what it excluded (otherwise use "full")');
    }
    if (state === "none" && included.length > 0) {
      push(issues, "FIELD_WRONG_TYPE", `${path}.includedSources`, 'state "none" cannot include sources');
    }
    if (state === "unknown" && (note === null || note.trim() === "")) {
      push(issues, "UNKNOWN_NOTE_REQUIRED", `${path}.note`, 'state "unknown" must record what could not be determined');
    }
  }
  return rec as unknown as Coverage;
}

export function validateUnknownRecord(
  value: unknown,
  issues: ContractIssue[],
  path: string,
  nodeIds?: Set<string>,
): UnknownRecord | null {
  const rec = asRecord(value);
  if (!rec) {
    push(issues, "FIELD_WRONG_TYPE", path, "unknown must be an object");
    return null;
  }
  const state = stateWord(rec, "state", UNKNOWN_STATES, path, issues, "UNKNOWN_UNKNOWN_STATE");
  const note = nullableString(rec, "note", path, issues);
  const items = rec.items;
  if (!Array.isArray(items)) {
    push(issues, "FIELD_WRONG_TYPE", `${path}.items`, "items must be an array (use [] with state \"none-recorded\")");
    return rec as unknown as UnknownRecord;
  }
  if (state === "recorded" && items.length === 0) {
    push(issues, "UNKNOWN_ITEMS_REQUIRED", `${path}.items`, 'state "recorded" requires at least one unknown item');
  }
  if (state && state !== "recorded" && items.length > 0) {
    push(issues, "FIELD_WRONG_TYPE", `${path}.items`, `state "${state}" cannot carry items`);
  }
  if (state === "not-evaluated" && (note === null || note.trim() === "")) {
    push(issues, "UNKNOWN_NOTE_REQUIRED", `${path}.note`, 'state "not-evaluated" must say which unknowns were not looked for');
  }
  items.forEach((item, i) => {
    const itemRec = asRecord(item);
    const itemPath = `${path}.items[${i}]`;
    if (!itemRec) {
      push(issues, "FIELD_WRONG_TYPE", itemPath, "unknown item must be an object");
      return;
    }
    requiredString(itemRec, "aspect", itemPath, issues);
    const reason = requiredString(itemRec, "reason", itemPath, issues);
    if (reason === null) {
      push(issues, "UNKNOWN_ITEM_REASON_REQUIRED", `${itemPath}.reason`, "an unknown item must say what is unknown and why");
    }
    const affected = stringArray(itemRec, "affectedNodeIds", itemPath, issues);
    if (affected && nodeIds) {
      for (const nodeId of affected) {
        if (!nodeIds.has(nodeId)) {
          push(issues, "RELATION_ENDPOINT_DANGLING", `${itemPath}.affectedNodeIds`, `unknown item names ${JSON.stringify(nodeId)}, which is not a node in this document`);
        }
      }
    }
  });
  return rec as unknown as UnknownRecord;
}

// ── THE DOCUMENT VALIDATOR ─────────────────────────────────────────────────────────────────

/**
 * Validate a whole graph document. Returns EVERY issue found (not just the first) so a consumer
 * sees the whole repair list in one pass — PEC-003 ingests many sources and needs to report all of
 * them, not the leftmost one.
 */
export function validateGraphDocument(value: unknown): GraphValidationResult {
  const issues: ContractIssue[] = [];
  const rec = asRecord(value);
  if (!rec) {
    push(issues, "DOCUMENT_NOT_OBJECT", "", `expected an object, got ${value === null ? "null" : typeof value}`);
    return { ok: false, issues };
  }

  // `contractVersion` is a state word over a ONE-member enum, so the same reader that refuses a
  // boolean in every other state position also refuses one here, and an unknown version gets
  // CONTRACT_VERSION_UNSUPPORTED rather than a generic type error.
  stateWord(rec, "contractVersion", [GRAPH_CONTRACT_VERSION] as const, "", issues, "CONTRACT_VERSION_UNSUPPORTED");
  requiredString(rec, "graphId", "", issues);
  requiredString(rec, "workspaceScope", "", issues);

  const createdAt = requiredString(rec, "createdAt", "", issues);
  if (createdAt && precisionOfDateLiteral(createdAt) !== "millisecond") {
    push(
      issues,
      "DATE_UNPARSEABLE",
      "createdAt",
      `${JSON.stringify(createdAt)} is not a millisecond ISO-8601 UTC literal — a GENERATED timestamp must be fully specified`,
    );
  }

  // `sourceFingerprint` is read WITHOUT requiredString on purpose: an empty string must reach its
  // own code (SOURCE_FINGERPRINT_INVALID), not the generic "expected a non-empty string". The whole
  // point is that `""` is a real failure mode here — "we could not fingerprint the inputs" — and it
  // has a legal spelling (`unfingerprinted:<reason>`); a blank field is the illegal one.
  if (!hasOwn(rec, "sourceFingerprint")) {
    push(issues, "MISSING_FIELD", "sourceFingerprint", "required field \"sourceFingerprint\" is absent");
  } else if (typeof rec.sourceFingerprint !== "string") {
    push(issues, "FIELD_WRONG_TYPE", "sourceFingerprint", `expected a string, got ${typeof rec.sourceFingerprint}`);
  } else if (!SOURCE_FINGERPRINT_RE.test(rec.sourceFingerprint) && !/^unfingerprinted:\S/.test(rec.sourceFingerprint)) {
    push(
      issues,
      "SOURCE_FINGERPRINT_INVALID",
      "sourceFingerprint",
      `expected "sha256:<64 hex>" or "unfingerprinted:<reason>", got ${JSON.stringify(rec.sourceFingerprint)}`,
    );
  }

  // Each top-level required field is checked for ABSENCE first, so an absent one reports
  // MISSING_FIELD (what the doc's table says it means) rather than the generic "must be an object"
  // a validator only sees once it is handed `undefined`.
  if (!hasOwn(rec, "coverage")) {
    push(issues, "MISSING_FIELD", "coverage", "required field \"coverage\" is absent");
  } else {
    validateCoverage(rec.coverage, issues, "coverage");
  }

  const nodes = rec.nodes;
  const nodeIds = new Set<string>();
  if (!hasOwn(rec, "nodes")) {
    push(issues, "MISSING_FIELD", "nodes", "required field \"nodes\" is absent (an empty graph is [])");
  } else if (!Array.isArray(nodes)) {
    push(issues, "FIELD_WRONG_TYPE", "nodes", "nodes must be an array");
  } else {
    nodes.forEach((node, i) => {
      const parsed = validateGraphNode(node, issues, `nodes[${i}]`);
      if (parsed && typeof parsed.id === "string") {
        if (nodeIds.has(parsed.id)) {
          push(issues, "DUPLICATE_NODE_ID", `nodes[${i}].id`, `${JSON.stringify(parsed.id)} appears more than once — node ids are natural keys`);
        }
        nodeIds.add(parsed.id);
      }
    });
  }

  // The relation/omission distinction is read BEFORE the generic validator so a missing key gets
  // its own code (RELATIONS_OMITTED) instead of the generic MISSING_FIELD.
  if (!hasOwn(rec, "relations")) {
    push(
      issues,
      "RELATIONS_OMITTED",
      "relations",
      "the document has no relations field — \"no relations\" must be written as {state:\"evaluated\", relations:[], reason:null}",
    );
  } else {
    const reading = validateRelationReading(rec.relations, issues, "relations");
    if (reading) {
      const ids = new Set<string>();
      reading.relations.forEach((relation, i) => {
        if (!relation) return;
        if (typeof relation.from === "string" && !nodeIds.has(relation.from)) {
          push(issues, "RELATION_ENDPOINT_DANGLING", `relations.relations[${i}].from`, `${JSON.stringify(relation.from)} is not a node in this document`);
        }
        if (typeof relation.to === "string" && !nodeIds.has(relation.to)) {
          push(issues, "RELATION_ENDPOINT_DANGLING", `relations.relations[${i}].to`, `${JSON.stringify(relation.to)} is not a node in this document`);
        }
        if (typeof relation.id === "string") {
          if (ids.has(relation.id)) {
            push(
              issues,
              "DUPLICATE_RELATION_ID",
              `relations.relations[${i}].id`,
              `${JSON.stringify(relation.id)} appears more than once — merge the evidence instead of appending a second row`,
            );
          }
          ids.add(relation.id);
        }
      });
    }
  }

  if (!hasOwn(rec, "unknown")) {
    push(issues, "MISSING_FIELD", "unknown", 'required field "unknown" is absent — say {state:"none-recorded", items:[], note:null} to claim nothing is unknown');
  } else {
    validateUnknownRecord(rec.unknown, issues, "unknown", nodeIds);
  }

  if (issues.length > 0) return { ok: false, issues };
  return { ok: true, document: rec as unknown as GraphDocument, issues: [] };
}

/** Parse + validate. A non-JSON string is `DOCUMENT_NOT_JSON`, never an empty document. */
export function parseGraphDocument(json: string): GraphValidationResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch (err) {
    return {
      ok: false,
      issues: [{ code: "DOCUMENT_NOT_JSON", path: "", message: `unparseable JSON: ${(err as Error)?.message ?? String(err)}` }],
    };
  }
  return validateGraphDocument(parsed);
}

export function isGraphDocument(value: unknown): value is GraphDocument {
  return validateGraphDocument(value).ok;
}

/**
 * Assemble a document from a producer's parts. The `contractVersion` is stamped HERE (one source
 * of it) and the result is validated, so a consumer that builds through this function cannot emit
 * an unchecked document.
 */
export function createGraphDocument(input: GraphDocumentInput): GraphValidationResult {
  return validateGraphDocument({ contractVersion: GRAPH_CONTRACT_VERSION, ...input });
}

/**
 * How much weight a consumer may put on a relation. Exported so the distinction lives in ONE place
 * instead of being re-derived at every projection site (PEC-007 needs it, PEC-008 filters on it).
 */
export function relationAssertionLevel(evidenceType: EvidenceType): "mechanical-fact" | "model-inference" | "proposal" {
  switch (evidenceType) {
    case "mechanical":
      return "mechanical-fact";
    case "model":
      return "model-inference";
    case "proposed":
      return "proposal";
    default:
      // Unreachable for a validated document; a caller that bypassed the validator gets the
      // weakest level, never the strongest (fail-closed on trust, not on parse).
      return "proposal";
  }
}

/** Human/machine-readable summary of the vocabulary — used by the checker and by the doc's
 *  self-description, so neither can drift from the module. */
export function describeContract(): {
  contractVersion: string;
  nodeKinds: readonly string[];
  relationKinds: readonly string[];
  evidenceTypes: readonly string[];
  evidenceKinds: readonly string[];
  datePrecisions: readonly string[];
  timeSources: readonly string[];
  relationStates: readonly string[];
  coverageStates: readonly string[];
  unknownStates: readonly string[];
  verdicts: readonly string[];
  errorCodes: readonly string[];
} {
  return {
    contractVersion: GRAPH_CONTRACT_VERSION,
    nodeKinds: GRAPH_NODE_KINDS,
    relationKinds: GRAPH_RELATION_KINDS,
    evidenceTypes: EVIDENCE_TYPES,
    evidenceKinds: EVIDENCE_KINDS,
    datePrecisions: DATE_PRECISIONS,
    timeSources: TIME_SOURCES,
    relationStates: RELATION_STATES,
    coverageStates: COVERAGE_STATES,
    unknownStates: UNKNOWN_STATES,
    verdicts: VERDICTS,
    errorCodes: CONTRACT_ERROR_CODES,
  };
}
