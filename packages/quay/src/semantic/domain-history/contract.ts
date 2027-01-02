// domain-history/contract.ts — THE domain-history report contract: schema, types and the ONE
// runtime validator (GOAL-932 / AC-1101; task gap-domain-history-contract-capabilities).
//
// ── WHAT THIS FILE IS, AND WHY IT IS ONE FILE ────────────────────────────────────────────────────
// Quay owns task / goal / commit / event / attempt analysis itself. A *domain-history report* is
// the product of that analysis: a versioned, LOSSLESS document about a workspace's domain over
// time. "Lossless" is a checkable property here, not an aspiration:
//
//   · the document has a CLOSED field set — an unknown key is a named validation error rather than
//     a field a canonical round-trip silently drops;
//   · every reading carries its own state, so "we could not collect this" and "we collected and
//     found zero" are two different documents (they hash differently and validate differently);
//   · a report is content-addressed by its OWN bytes (`identity.reportHash`), so a tampered copy is
//     a named `report-hash-mismatch`, never a silently accepted variant.
//
// This module is the single authority: types AND the runtime validator live together, because two
// declarations of one contract drift the moment one of them is edited (硬规则 5b). It imports only
// two leaves (`kernel/sha256.ts`, `semantic/semantic-fingerprint.ts` for canonical JSON) and no
// report/run-store module — the analyzer and collector cohorts build ON it, not the reverse.
//
// ── ONE-WAY DEPENDENCY (the reason the contract is Quay-owned) ──────────────────────────────────
// A consumer may join its own session content to a report LOCALY, keyed by the opaque, scope-qualified
// `session-ref` locators this contract permits. ⛔ Quay never depends on a consumer's services,
// profiles, UI, callbacks or session content: no field here is a callback, a URL to someone's API,
// or a foreign DTO. The whole immutable report is authoritative; a graph projection of it is an
// optional DERIVATIVE and never a precondition for publication.
//
// ── THE STATES THAT MUST NEVER COLLAPSE (硬规则 3 / 3b) ───────────────────────────────────────
//   SOURCE_STATES = absent | unsupported | unimported | read-failed | rotation
//                 | truncated | evaluated-zero | evaluated-nonzero
//
// Eight values, in THREE groups that mean three different things:
//   UNEVALUATED (absent, unsupported, unimported, read-failed, rotation) — NO measurement was
//       taken. `recordCount: null`, no items, a named reason/diagnostic. `read-failed` says a
//       registered collector TRIED and could not read its source (permission denied, I/O error):
//       it is not 「没有这一族」 (absent) and not 「采集器未接入」 (unimported), and ⛔ it may not be
//       reported as a zero count. `rotation` says the source's own history window rotated the
//       material out of reach.
//   PARTIAL (truncated) — a measurement WAS taken and then stopped: the records read are KEPT
//       (items are not discarded) and `omitted > 0` states how many were not. A partial reading
//       that throws away what it read is a LOSSY reading, which is exactly the defect this
//       contract exists to prevent — so `truncated` is NOT in the empty-collection group.
//   EVALUATED (evaluated-zero, evaluated-nonzero) — a COMPLETE measurement: `evaluated-zero`
//       REQUIRES `recordCount === 0`, `evaluated-nonzero` requires `recordCount > 0`.
// Consequences enforced below:
//   · every UNEVALUATED state REQUIRES `recordCount === null` (⛔ never `0` — a zero count is a
//     measurement and an absent source is not one) plus a named diagnostic;
//   · every UNEVALUATED collection carries NO items; a `truncated` collection carries NO `omitted`
//     other than a positive count, and keeps whatever it read;
//   · a report that read ANYTHING (evaluated or truncated) must name `identity.observedThrough` —
//     a reading without an observation cutoff cannot be re-read later.
//
// ── PER-ITEM AUTHORITY: mechanical ≠ model ≠ proposed (Plan 2/4) ──────────────────────────────
// Every semantic item (relation, theme, development, open item) carries an `evidenceType` AND a
// `provenance` block. This is what makes the document LOSSLESS rather than merely reduced:
//   · `mechanical` — the payload is a field delta read from the source; no producer, no reply.
//   · `model`      — the payload was decoded from a model reply. The COMPLETE raw reply is bound
//                    by `provenance.rawReplyHash` and must be CITED by an evidence span whose
//                    `rawHash` equals it and which carries the reply text (`excerpt`), so the
//                    payload can be replayed byte-for-byte. A report with model items must declare
//                    `analysis.modelCalls > 0` — a zero-model report cannot carry model payload.
//   · `proposed`   — Quay's own proposal (the source does not assert it); it names its producer and
//                    has no reply.
// The semantic payload itself is kept in NAMED FIELDS (a theme's `title`/`summary`, an open item's
// `question`/`reason`/`category`/`status`, a development's `explanation`, a relation's `note`) —
// ⛔ never encoded into `labels`, `kind` or a claims string, where it would be unqueryable. A
// model/proposed item that carries NO payload is refused by name: 「模型说的」 with nothing said.
//
// ── THREE CLOCKS, TWO ORTHOGONAL AXES (Plan 3) ──────────────────────────────────────────────────
// A temporal reading carries (a) WHICH clock it came from — `basis`: `event` (when the world did it),
// `observed` (when a collector read it), `generated` (when the report was written) — and (b) HOW
// PRECISELY it is known — `precision`: an instant/second/minute/hour stamp, a day/month/year bucket,
// an `interval`, or `unknown`. Basis and precision are separate on purpose: 「the task became ready
// on 2026-12-01 (day precision, event clock)」 and 「we read the store at 2026-12-30T10:00Z (observed
// clock)」 are different facts, and folding day-precision into an invented midnight instant is how a
// report starts asserting seconds it never had. An open interval (`openEnded: true`, `end: null`)
// is a reading, not a missing value: it says "still open as of `observedThrough`".
//
// ── RELATIONS ARE FIRST-CLASS, NOT CLAIMS STRINGS (Plan 2) ─────────────────────────────────────
// `relations` keeps the ORIGINAL `kind` verbatim, an explicit `direction`, both endpoints as
// `SubjectRef`s (resolved stable subject OR explicitly unresolved lineage) and one-or-more
// `evidence` references. Domain structure encoded into a `claims` string is unqueryable and
// unverifiable, so a domain report carrying a non-empty `claims` array is REFUSED by name
// (`domain-structure-encoded-in-claims`) rather than read as either shape.
//
// ── SAFE, WORKSPACE-SCOPED EVIDENCE LOCATORS (Plan 3) ──────────────────────────────────────────
// Every evidence reference points at a source through `EvidenceLocator`:
// `{workspaceScope, source, ref, selector}`. `ref` may not be absolute, may not traverse (`..`),
// may not be a `file:` URL and may not carry a scheme — a locator is a workspace-relative handle,
// never a filesystem escape. `workspaceScope` must equal the report's own scope, so a report can
// never cite another workspace's bytes (`evidence-scope-mismatch`).
//
// ── VERSIONING ─────────────────────────────────────────────────────────────────────────────────
// Three independent version strings, because three different changes invalidate different things:
//   `DOMAIN_HISTORY_SCHEMA`             the document SHAPE (bump on any breaking field change);
//   `DOMAIN_HISTORY_CONTRACT_VERSION`   the SEMANTICS of validation (which states mean what);
//   `DOMAIN_HISTORY_PRODUCER_VERSION`   the producer that wrote the document (reproducibility).
// A reader refuses a document whose schema/contract it does not know (named, never "best effort").

import { isPlainRecord as isRecord } from "../../kernel/plain-record.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { EVIDENCE_TYPES } from "../evidence-types.ts";
import type { EvidenceType } from "../evidence-types.ts";
import { stableStringify } from "../semantic-fingerprint.ts";

export { isRecord };
export { EVIDENCE_TYPES };
export type { EvidenceType };

// ── identity of the contract itself ───────────────────────────────────────────────────────────

/** The domain-history REPORT document schema. Bump on ANY breaking shape change.
 *  v2: per-item semantic payload + provenance (`evidenceType`), `read-failed`/`rotation` source
 *  states, and partial (`truncated`) collections that KEEP what they read. */
export const DOMAIN_HISTORY_SCHEMA = "quay-domain-history-report/v2";

/** The validation SEMANTICS version (what each state means, which invariants must hold).
 *  v2: `truncated` is a PARTIAL measurement (retains items) instead of an empty one; a read
 *  failure has its own state; model payload must be replayable and may not appear in a
 *  zero-model report. */
export const DOMAIN_HISTORY_CONTRACT_VERSION = "quay-domain-history-contract/v2";

/** The producer that wrote the document — part of the reading, so a replay can name who wrote it. */
export const DOMAIN_HISTORY_PRODUCER_VERSION = "quay-domain-history-producer/v2";

/** The zero-model capability probe's document schema (`quay report capabilities --json`).
 *  v2: the contract block advertises the per-item `evidenceTypes` vocabulary too. */
export const DOMAIN_HISTORY_CAPABILITIES_SCHEMA = "quay-report-capabilities/v2";

/** The committed representative fixture bundle's schema (`plugin/test/fixtures/...`). */
export const DOMAIN_HISTORY_FIXTURE_SCHEMA = "quay-domain-history-fixture/v1";

/** The domain-history PAGING CURSOR schema. A cursor is bound to (scope, analysis, report, query). */
export const DOMAIN_HISTORY_CURSOR_SCHEMA = "quay-domain-history-cursor/v1";

// ── closed vocabularies (each is the ONE declaration its consumers import) ────────────────────

/** The analysis kinds the report service can be addressed by. `report-claims` is the DEFAULT: the
 *  GOAL-920 claims report that already ships. `domain-history` is this contract's kind. ⛔ Adding a
 *  kind here is not enough to "implement" it — the capability document is derived from the
 *  registered analyzers (`registry.ts`), so an unregistered kind is advertised as unsupported. */
export const ANALYSIS_KINDS = ["report-claims", "domain-history"] as const;
export type AnalysisKind = (typeof ANALYSIS_KINDS)[number];

/** The default kind when a caller names none — the legacy claims report, unchanged (anti-rollback). */
export const DEFAULT_ANALYSIS_KIND: AnalysisKind = "report-claims";

/** The source families a domain report can be built from. `session-ref` is the ONE permitted
 *  consumer-facing handle: an OPAQUE, scope-qualified reference (⛔ never session content). */
export const SOURCE_KINDS = ["task", "goal", "commit", "event", "attempt", "session-ref"] as const;
export type SourceKind = (typeof SOURCE_KINDS)[number];

/** The eight per-source states. See the header: these do not collapse. */
export const SOURCE_STATES = [
  "absent",
  "unsupported",
  "unimported",
  "read-failed",
  "rotation",
  "truncated",
  "evaluated-zero",
  "evaluated-nonzero",
] as const;
export type SourceState = (typeof SOURCE_STATES)[number];

/** The two states that mean "a COMPLETE measurement was taken". */
export const EVALUATED_STATES = ["evaluated-zero", "evaluated-nonzero"] as const;
/** The states that mean "NO measurement was taken" — each names WHY (diagnostic required).
 *  `read-failed` is the collector-that-could-not-read case; `rotation` is the source-window-went-
 *  out-of-reach case. Neither is `absent`, and ⛔ neither carries a zero count. */
export const UNEVALUATED_STATES = ["absent", "unsupported", "unimported", "read-failed", "rotation"] as const;
/** The PARTIAL measurement: records WERE read, and the rest is declared omitted. Items are kept. */
export const PARTIAL_STATES = ["truncated"] as const;

/** How one item's semantic payload was produced. See the header's per-item authority block.
 *  The vocabulary is NOT declared here: `mechanical | model | proposed` is shared with PEC-002's graph
 *  contract, so it is declared once in the neutral `semantic/evidence-types.ts` leaf and both
 *  contracts import it. Re-exported on this module's surface for the consumers that already read
 *  `C.EVIDENCE_TYPES` / `C.EvidenceType`. */

/** WHERE a field's value came from. `ref` (a committed merge-target ref) and `worktree` (the working
 *  copy) are DIFFERENT authorities and are never merged into one "task row" blob. `collector` is a
 *  derived source (e.g. a commit walk), `mixed` says the row combines authorities field-by-field,
 *  `unknown` says the value is missing (硬规则 6: 缺值 = 未查, not 为假). */
export const FIELD_AUTHORITIES = ["ref", "worktree", "collector", "mixed", "unknown"] as const;
export type FieldAuthority = (typeof FIELD_AUTHORITIES)[number];

/** Which clock a temporal reading came from. */
export const CLOCK_BASES = ["event", "observed", "generated"] as const;
export type ClockBasis = (typeof CLOCK_BASES)[number];

/** How precisely a temporal reading is known — an orthogonal axis to `basis`. */
export const CLOCK_PRECISIONS = [
  "instant",
  "second",
  "minute",
  "hour",
  "day",
  "month",
  "year",
  "interval",
  "unknown",
] as const;
export type ClockPrecision = (typeof CLOCK_PRECISIONS)[number];

/** A relation's direction, as its source stated it (⛔ never normalized to "related to"). */
export const RELATION_DIRECTIONS = ["forward", "reverse", "bidirectional", "undirected"] as const;
export type RelationDirection = (typeof RELATION_DIRECTIONS)[number];

/** How the corpus was selected. A DISPLAY WINDOW is never one of them (see `DisplayWindow`). */
export const SELECTION_MODES = ["all-tasks", "roots", "closure"] as const;
export type SelectionMode = (typeof SELECTION_MODES)[number];

/** Whether a subject reference names a STABLE subject or leaves lineage unresolved. */
export const SUBJECT_STATES = ["resolved", "unresolved"] as const;
export type SubjectState = (typeof SUBJECT_STATES)[number];

/** What a development did to a field, mechanically (no prose, no inference). */
export const DEVELOPMENT_CHANGES = ["added", "removed", "changed", "unchanged"] as const;
export type DevelopmentChange = (typeof DEVELOPMENT_CHANGES)[number];

/** The three states of one canonical task section instance. */
export const SECTION_STATES = ["present", "absent", "unrecognized"] as const;
export type SectionState = (typeof SECTION_STATES)[number];

/** The three-valued outcome of a mechanical comparison (⛔ no boolean: 缺值 != 不一致). */
export const COMPARISON_STATES = ["agree", "disagree", "not-evaluated"] as const;
export type ComparisonState = (typeof COMPARISON_STATES)[number];

/** The cursor verification outcomes. `ok` is the only pass state. */
export const CURSOR_STATES = [
  "ok",
  "cross-scope",
  "foreign-analysis",
  "foreign-report",
  "foreign-query",
  "malformed",
] as const;
export type CursorState = (typeof CURSOR_STATES)[number];

/** The five collections a domain report carries. Their names are part of the schema. */
export const DOMAIN_COLLECTIONS = [
  "taskSemantics",
  "themes",
  "relations",
  "developments",
  "openItems",
] as const;
export type DomainCollectionName = (typeof DOMAIN_COLLECTIONS)[number];

/** How a report's readings were produced. `none` is the contract/fixture stage (zero model calls). */
export const SYNTHESIS_MODES = ["none", "deterministic", "model"] as const;
export type SynthesisMode = (typeof SYNTHESIS_MODES)[number];

// ── types ────────────────────────────────────────────────────────────────────────────────────

/** An interval known as a range rather than an instant. `null` + `open*` says which end is open. */
export interface TemporalInterval {
  start: string | null;
  end: string | null;
  openStart: boolean;
  openEnded: boolean;
}

/** One temporal reading: WHICH clock (`basis`) × HOW precisely (`precision`). */
export interface TemporalReading {
  basis: ClockBasis;
  precision: ClockPrecision;
  /** The instant/bucket, or `null` when `precision` is `interval` or `unknown`. */
  at: string | null;
  /** Present ⇔ `precision === "interval"`. */
  interval: TemporalInterval | null;
}

/** A workspace-scoped, safe handle to one evidence source. */
export interface EvidenceLocator {
  workspaceScope: string;
  source: SourceKind;
  /** A workspace-RELATIVE handle (task id, commit sha, goal id, opaque session ref) — ⛔ never a
   *  path escape, an absolute path or a URL. */
  ref: string;
  /** Narrower address inside the source (a section slot, a goal id, a file in a commit…). */
  selector: string | null;
}

/** One raw span of a source, cited by hash. `excerpt` is the readable text when carried; when it is
 *  present its sha256 MUST equal `excerptHash` (a hash that does not match its text is refused). */
export interface EvidenceSpan {
  start: number;
  end: number;
  /** sha256 of the raw source bytes of `[start, end)` — the frozen-source binding. */
  rawHash: string;
  /** The readable excerpt, or `null` when the report cites the span by hash only. ⛔ `""` (present
   *  but empty) is a different fact from `null` (not carried). */
  excerpt: string | null;
  excerptHash: string | null;
}

/** HOW MUCH of the cited section the PRODUCER was shown (task
 *  gap-domain-history-truncated-citation-must-declare-prefix).
 *
 *  The prompt prints a section as a PREFIX (`task-prompts.ts#TASK_SECTION_EXCERPT_CHARS`), while a
 *  citation resolves to the WHOLE frozen span. So a reply can cite a section and assert something only
 *  its prefix supports, and the citation then looks complete — measured three times (plantuml
 *  `open:gap-compound-layout-proportion#0`, `open:gap-placement-strategy-encapsulation#0`, wesep
 *  `dev:wesep-web-runtime`) on reports whose every validator was green.
 *
 *  This block is the DECLARATION that the reply read only a prefix. It is not decoration: the codec
 *  REFUSES a citation of an over-window section that omits it
 *  (`answer-truncated-citation-undeclared`), and the report PRINTS the qualifier beside the claim so a
 *  reader sees the boundary. The numbers are the frozen ones taken at decode time — ⛔ never the reply's
 *  own claim — so a report cannot print a softer boundary than the material has. */
export interface PrefixReading {
  /** The characters the prompt actually showed (the window), taken from the shipping constant. */
  shownChars: number;
  /** The frozen section's own length — `> shownChars` by construction of the refusal. */
  sectionChars: number;
}

/** One evidence reference: a locator plus the spans read from it (at least one).
 *  ⛔ NOT the same contract as `semantic/graph/contract/graph-contract.ts`'s `GraphEvidenceRef`
 *  (a different field set: `{kind, locator: string, excerptHash, …}`, no spans, no `observedAt`).
 *  The `Graph` prefix there names the owner; this unprefixed name is the domain-history one. */
export interface EvidenceRef {
  evidenceId: string;
  locator: EvidenceLocator;
  spans: EvidenceSpan[];
  observedAt: TemporalReading;
  /** Present ⇔ the reply DECLARED it read only the section's prefix, and the frozen section is longer
   *  than the prompt's window. ⛔ Absent is not 「a complete read」 in general: it means either that the
   *  section was at or under the window (the complete case), or that these bytes are a HISTORICAL
   *  REPLAY, which is decoded to the same answer its earlier codec produced and is therefore not
   *  annotated (`task-codec.ts#CitationContractMode`). */
  readPrefix?: PrefixReading;
}

/** A subject reference. `localId` is the report-local identity (always present); `subjectId` is the
 *  STABLE subject and is `null` exactly when `state === "unresolved"` (unresolved lineage keeps its
 *  local identity — dropping it would make two unresolved subjects indistinguishable). */
export interface SubjectRef {
  localId: string;
  state: SubjectState;
  subjectId: string | null;
  label: string | null;
}

/** HOW one item's semantic payload was produced, and the frozen reply it can be replayed from. */
export interface ItemProvenance {
  /** `mechanical` (a field delta read from the source) · `model` (decoded from a model reply) ·
   *  `proposed` (Quay's own proposal — the source does not assert it). */
  evidenceType: EvidenceType;
  /** The producer registration that produced the payload. Required for `model`/`proposed`;
   *  ⛔ `null` for `mechanical` (a field delta has no producer to name). */
  producerId: string | null;
  /** The source FAMILY the payload's raw material came from. */
  sourceKind: SourceKind;
  /** sha256 of the COMPLETE raw producer reply the payload was decoded from. Required for `model`;
   *  ⛔ `null` otherwise. A model item must CITE this reply (an evidence span whose `rawHash`
   *  equals it and whose `excerpt` carries the text), so the payload is replayable. */
  rawReplyHash: string | null;
}

/** A collection whose EMPTY-ness carries a state. See the header's state rules.
 *  · UNEVALUATED states  ⇒ no items, `reason` names WHY, `omitted` null;
 *  · `truncated`         ⇒ items ARE retained (the partial reading is not discarded), `reason`
 *                          names what stopped the read, `omitted > 0`;
 *  · EVALUATED states    ⇒ items follow from the count rule, `reason`/`omitted` null. */
export interface DomainCollection<T> {
  state: SourceState;
  /** Non-null ⇔ the state is NOT evaluated (an evaluated collection carries no reason). */
  reason: string | null;
  items: T[];
  /** How many records the source held but the collector did not include (⇔ `truncated`). */
  omitted: number | null;
}

/** One first-class relation: original kind + direction + endpoints + one-or-more evidence refs. */
export interface DomainRelation {
  relationId: string;
  /** The ORIGINAL kind, verbatim (e.g. `plantuml.arrow`, `depends_on`). ⛔ Not normalized. */
  kind: string;
  direction: RelationDirection;
  from: SubjectRef;
  to: SubjectRef;
  /** The source's own labels on this relation, verbatim (may be empty). */
  labels: string[];
  /** The model's/proposer's interpretation of this relation, verbatim. Required when the relation
   *  was not read mechanically (a non-mechanical relation with no note says nothing). */
  note: string | null;
  evidenceType: EvidenceType;
  provenance: ItemProvenance;
  evidence: EvidenceRef[];
}

/** One theme: a MANY-label cluster with its members. Labels and member label sets are preserved
 *  verbatim in source order — a multi-label member is not reduced to one label. */
export interface ThemeMember {
  subject: SubjectRef;
  /** The member's ORIGINAL label set for this theme (source order, duplicates preserved). */
  labels: string[];
}

export interface DomainTheme {
  themeId: string;
  /** The theme's semantic payload, verbatim (model/proposed themes MUST carry a title or a
   *  summary — 「模型命名的主题」 with no name is an empty claim). */
  title: string | null;
  summary: string | null;
  labels: string[];
  members: ThemeMember[];
  evidenceType: EvidenceType;
  provenance: ItemProvenance;
  evidence: EvidenceRef[];
}

/** One development: a field moved from `from` to `to`, at a clocked instant, optionally explained. */
export interface DomainDevelopment {
  developmentId: string;
  subject: SubjectRef;
  field: string;
  from: string | null;
  to: string | null;
  change: DevelopmentChange;
  /** WHAT the change meant, in the producer's own words (required for model/proposed
   *  developments; ⛔ never folded into `field`/`from`/`to`). */
  explanation: string | null;
  at: TemporalReading;
  evidenceType: EvidenceType;
  provenance: ItemProvenance;
  evidence: EvidenceRef[];
}

/** One open item: opened by its own clock, optionally closed, read against `observedThrough`. */
export interface DomainOpenItem {
  openItemId: string;
  subject: SubjectRef;
  kind: string;
  /** The source's own question, reason, category and status, verbatim (⛔ never merged into `kind`).
   *  A model/proposed open item MUST carry its `question` — an open item nobody can state is not one. */
  question: string | null;
  reason: string | null;
  category: string | null;
  status: string | null;
  openedAt: TemporalReading;
  closedAt: TemporalReading | null;
  observedThrough: string;
  evidenceType: EvidenceType;
  provenance: ItemProvenance;
  evidence: EvidenceRef[];
}

/** A per-field value with its authority. `value === null` REQUIRES `authority === "unknown"`. */
export interface DomainField<T> {
  value: T | null;
  authority: FieldAuthority;
}

/** One canonical task section instance frozen into the report. */
export interface DomainTaskSection {
  slot: string;
  heading: string;
  state: SectionState;
  /** sha256 of the canonicalized section content — present ⇔ `state === "present"`. */
  contentHash: string | null;
}

/** The task-level semantics: the mechanical facts, each with field-level authority. */
export interface DomainTaskSemantics {
  taskId: string;
  subject: SubjectRef;
  status: DomainField<string>;
  labels: DomainField<string[]>;
  bodyHash: DomainField<string>;
  sections: DomainTaskSection[];
  evidence: EvidenceRef[];
}

/** One field compared mechanically between two sides. */
export interface ComparisonField {
  field: string;
  left: DomainField<unknown>;
  right: DomainField<unknown>;
  /** Derived, never asserted: `agree` ⇔ both sides present and canonically equal; `not-evaluated`
   *  ⇔ either side is absent (缺值 != 不一致, 硬规则 6). */
  state: ComparisonState;
}

/** The mechanical comparison block — a three-valued reading, never one boolean. */
export interface MechanicalComparison {
  subject: SubjectRef;
  basis: string;
  fields: ComparisonField[];
  state: ComparisonState;
}

/** One per-source coverage reading. */
export interface SourceCoverage {
  source: SourceKind;
  state: SourceState;
  /** The field authority this source read under. */
  authority: FieldAuthority;
  /** Field-level authority inside this source (e.g. `status`→ref, `body`→worktree). */
  authorityByField: Array<{ field: string; authority: FieldAuthority }>;
  /** The records RETAINED by this reading: `0`/`> 0` for the evaluated states, `>= 0` for
   *  `truncated`, ⛔ `null` for every UNEVALUATED state (未采集 不得携带计数值). */
  recordCount: number | null;
  /** How many records this reading KNOWS it did not include (⇔ `truncated`, and then `> 0`). */
  omitted: number | null;
  /** The observation cutoff of THIS source's reading. Required whenever something was read
   *  (evaluated or truncated): a reading that does not name its cutoff cannot be re-read. */
  observedThrough: string | null;
  /** Named facts about this reading (required for every non-complete state). */
  diagnostics: string[];
}

/** The corpus selection — an ANALYSIS input. A display window is NOT part of it. */
export interface DisplayWindow {
  /** A display preference only. `false` is the ONLY legal value: a window that filters the corpus
   *  is a selection, and must be declared in `mode`/`roots`/`exclusions` instead. */
  affectsCorpus: false;
  from: string | null;
  to: string | null;
  basis: string;
}

export interface CorpusSelection {
  mode: SelectionMode;
  roots: string[];
  closure: { includeDependencies: boolean; depth: number | null } | null;
  resolvedIds: string[];
  exclusions: Array<{ id: string; reason: string }>;
  /** A DISPLAY preference, carried here so a reader can see it exists and can see it does NOT
   *  filter. `null` ⇔ no display window was requested. */
  displayWindow: DisplayWindow | null;
}

/** The three clocks of one report, keyed by basis (a mislabeled clock fails validation). */
export interface ReportClocks {
  event: TemporalReading;
  observed: TemporalReading;
  generated: TemporalReading;
}

/** The report's identity: what scope, which analysis, which run, WHICH BYTES. */
export interface ReportIdentity {
  workspaceScope: string;
  analysisId: string;
  /** `null` ⇔ no durable run underlies this document (a contract/fixture-stage report). */
  runId: string | null;
  reportId: string;
  /** sha256 over the frozen source inputs (selection + authority + readings). */
  sourceHash: string;
  /** sha256 over this document's canonical bytes with `reportHash` itself excluded. */
  reportHash: string;
  /** The observation cutoff: what the report is entitled to say "as of". Required whenever any
   *  source was evaluated (an evaluated reading with no cutoff cannot be re-read later). */
  observedThrough: string | null;
  clocks: ReportClocks;
}

/** How the readings were produced. `synthesis: "none"` ⇔ `modelCalls === 0`. */
export interface ReportAnalysis {
  kind: AnalysisKind;
  synthesis: SynthesisMode;
  modelCalls: number;
}

/** THE domain-history report. */
export interface DomainHistoryReport {
  schema: typeof DOMAIN_HISTORY_SCHEMA;
  contractVersion: string;
  producerVersion: string;
  identity: ReportIdentity;
  analysis: ReportAnalysis;
  selection: CorpusSelection;
  coverage: SourceCoverage[];
  taskSemantics: DomainCollection<DomainTaskSemantics>;
  themes: DomainCollection<DomainTheme>;
  relations: DomainCollection<DomainRelation>;
  developments: DomainCollection<DomainDevelopment>;
  openItems: DomainCollection<DomainOpenItem>;
  /** The COUNT and UNIT-MEMBERSHIP sentences the report states, rendered from the reply's structured
   *  `counts`/`scope` and ⛔ never copied from its prose (task
   *  gap-domain-history-structured-quantitative-claims). Kept apart from every other collection
   *  because it is not a cluster, a relation or a reading of a task: it is the report saying what it
   *  COUNTED, in the one form the codec could check before it was written. Absent on reports produced
   *  before the field existed — a report with no quantitative claims states none, which is a
   *  different reading from stating zero (硬规则 6). */
  quantitativeClaims?: string[];
}

/** The paging cursor: bound to scope + analysis + report bytes + the query snapshot. */
export interface DomainCursor {
  schema: typeof DOMAIN_HISTORY_CURSOR_SCHEMA;
  workspaceScope: string;
  analysisId: string;
  reportHash: string;
  querySnapshot: string;
  position: string;
}

/** One operation a capability document advertises. `implemented` requires a real code path; a
 *  planned/unsupported operation is advertised as such and REFUSES at dispatch time. */
export interface CapabilityOperation {
  operation: string;
  state: "implemented" | "planned" | "unsupported";
  note: string;
}

/** One advertised source in a capability document, derived from the registered fact sources. */
export interface CapabilitySource {
  source: SourceKind;
  state: SourceState;
  registrationId: string | null;
  note: string;
}

/** One advertised analysis kind, derived from the registered analyzers. */
export interface CapabilityKind {
  kind: AnalysisKind;
  schema: string;
  isDefault: boolean;
  state: "implemented" | "planned" | "unsupported";
  registrationId: string | null;
  operations: CapabilityOperation[];
  sources: CapabilitySource[];
}

/** The machine-readable capability document (`quay report capabilities --json`). */
export interface CapabilityDocument {
  schema: typeof DOMAIN_HISTORY_CAPABILITIES_SCHEMA;
  command: "report capabilities";
  contractVersion: string;
  producerVersion: string;
  evaluated: true;
  defaultKind: AnalysisKind;
  /** The kind the caller addressed (`--kind`), or `null` when the probe was unaddressed. `--kind`
   *  ADDRESSES a kind — it does not narrow the advertisement (a probe that hid the other kinds
   *  would make 「这个 kind 可用吗」 unanswerable). */
  requestedKind: AnalysisKind | null;
  kinds: CapabilityKind[];
  /** The contract surface, read FROM this module (⛔ not retyped here): a consumer compares its own
   *  vocabulary to the shipping one without parsing prose. */
  contract: {
    reportSchema: string;
    contractVersion: string;
    sourceKinds: readonly string[];
    sourceStates: readonly string[];
    /** The per-item authority vocabulary (mechanical | model | proposed). */
    evidenceTypes: readonly string[];
    fieldAuthorities: readonly string[];
    clockBases: readonly string[];
    clockPrecisions: readonly string[];
    relationDirections: readonly string[];
    selectionModes: readonly string[];
    collections: readonly string[];
    comparisonStates: readonly string[];
    cursorStates: readonly string[];
  };
  /** Declared side effects. ⛔ This is a DECLARATION compared against an independent observation
   *  (the capability probe's own subprocess arm: an empty PATH + sentinel binaries that never fire,
   *  and no write under `.quay/reports/`), never evidence by itself (硬规则 4). */
  sideEffects: { modelCalls: "none"; runWrites: "none"; latestWrites: "none" };
}

// ── validation result shape ─────────────────────────────────────────────────────────────────

export interface ValidationIssue {
  code: string;
  path: string;
  message: string;
}

export type ValidationResult<T> =
  | { ok: true; value: T; issues: [] }
  | { ok: false; value: null; issues: ValidationIssue[] };

// ── primitives ──────────────────────────────────────────────────────────────────────────────
// `isRecord` is the kernel's plain-object narrowing (`kernel/plain-record.ts`), imported and
// re-exported above — NOT re-declared. Its three halves (`!== null`, `typeof "object"`,
// `!Array.isArray`) are load-bearing and already have exactly one home; a private copy here is the
// `asrecord-pair` duplication that `packages/quay/test/kernel-record-narrow.test.mjs` refuses.

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "";
}

const SHA256_RE = /^[0-9a-f]{64}$/;

export function isSha256Hex(value: unknown): value is string {
  return typeof value === "string" && SHA256_RE.test(value);
}

const FULL_INSTANT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,6})?(Z|[+-]\d{2}:\d{2})$/;

export function isFullIsoInstant(value: unknown): value is string {
  return typeof value === "string" && FULL_INSTANT_RE.test(value) && Number.isFinite(Date.parse(value));
}

/** The canonical JSON a hash covers: key-sorted, no incidental whitespace. */
export function canonicalJson(value: unknown): string {
  return stableStringify(value);
}

/** The `reportHash` of a document: sha256 over its canonical bytes with the TWO DERIVED identity
 *  fields (`reportHash` itself and `reportId`, which is a function of it) blanked. Blanking (rather
 *  than deleting) keeps the covered shape identical to the published shape, so a reader never has
 *  to guess which fields the hash covered. A tampered `reportId` is still caught — by
 *  `report-id-mismatch`, which re-derives the id from the hash. */
export function computeReportHash(report: Omit<DomainHistoryReport, "identity"> & {
  identity: Omit<ReportIdentity, "reportHash"> & { reportHash?: string | null; reportId?: string | null };
}): string {
  const blanked = JSON.parse(canonicalJson(report)) as Record<string, any>;
  if (isRecord(blanked.identity)) {
    blanked.identity.reportHash = null;
    blanked.identity.reportId = null;
  }
  return sha256Hex(canonicalJson(blanked));
}

/** The content address of a report (a readable function of its hash). */
export function domainReportIdFor(reportHash: string): string {
  return "domain-report:" + reportHash.slice(0, 16);
}

function issue(list: ValidationIssue[], code: string, path: string, message: string): void {
  list.push({ code, path, message });
}

function checkClosedKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
  path: string,
  issues: ValidationIssue[],
): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      issue(issues, "unknown-field", path === "" ? key : `${path}.${key}`, `unknown field ${JSON.stringify(key)} — the contract's field set is CLOSED (an unlisted field would be dropped by a canonical round-trip)`);
    }
  }
}

function checkClosedEnum(
  value: unknown,
  allowed: readonly string[],
  code: string,
  path: string,
  issues: ValidationIssue[],
): void {
  if (typeof value !== "string" || !allowed.includes(value)) {
    issue(issues, code, path, `expected one of ${JSON.stringify(allowed)} (got ${JSON.stringify(value)})`);
  }
}

// ── temporal reading ────────────────────────────────────────────────────────────────────────

const TEMPORAL_KEYS = ["basis", "precision", "at", "interval"] as const;
const INTERVAL_KEYS = ["start", "end", "openStart", "openEnded"] as const;

function validateTemporal(value: unknown, path: string, issues: ValidationIssue[]): TemporalReading | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a temporal reading must be an object {basis, precision, at, interval}");
    return null;
  }
  checkClosedKeys(value, TEMPORAL_KEYS, path, issues);
  const basisOk = typeof value.basis === "string" && (CLOCK_BASES as readonly string[]).includes(value.basis);
  checkClosedEnum(value.basis, CLOCK_BASES, "clock-basis-unknown", `${path}.basis`, issues);
  checkClosedEnum(value.precision, CLOCK_PRECISIONS, "clock-precision-unknown", `${path}.precision`, issues);
  if (!basisOk) return null;
  const precision = value.precision as ClockPrecision;

  if (precision === "interval") {
    if (value.at !== null) issue(issues, "interval-requires-range", `${path}.at`, "an interval reading carries NO single instant (at must be null)");
    if (!isRecord(value.interval)) {
      issue(issues, "interval-requires-range", `${path}.interval`, "precision=interval requires an interval object");
      return value as unknown as TemporalReading;
    }
    checkClosedKeys(value.interval, INTERVAL_KEYS, `${path}.interval`, issues);
    const start = value.interval.start;
    const end = value.interval.end;
    const openStart = value.interval.openStart;
    const openEnded = value.interval.openEnded;
    if (typeof openStart !== "boolean") issue(issues, "interval-flag-missing", `${path}.interval.openStart`, "openStart must be a boolean (an open start is a stated fact, not a missing one)");
    if (typeof openEnded !== "boolean") issue(issues, "interval-flag-missing", `${path}.interval.openEnded`, "openEnded must be a boolean");
    if (start !== null && !isFullIsoInstant(start)) issue(issues, "interval-end-not-instant", `${path}.interval.start`, `interval start must be an ISO instant or null (got ${JSON.stringify(start)})`);
    if (end !== null && !isFullIsoInstant(end)) issue(issues, "interval-end-not-instant", `${path}.interval.end`, `interval end must be an ISO instant or null (got ${JSON.stringify(end)})`);
    if ((start === null) !== (openStart === true)) issue(issues, "open-interval-inconsistent", `${path}.interval`, "start===null must exactly match openStart===true (an open end is stated, never implied)");
    if ((end === null) !== (openEnded === true)) issue(issues, "open-interval-inconsistent", `${path}.interval`, "end===null must exactly match openEnded===true");
    if (typeof start === "string" && typeof end === "string" && Date.parse(start) > Date.parse(end)) issue(issues, "interval-inverted", `${path}.interval`, "interval start is after its end");
    return value as unknown as TemporalReading;
  }

  if (value.interval !== null) issue(issues, "interval-on-instant-reading", `${path}.interval`, "only precision=interval may carry an interval");
  if (precision === "unknown") {
    if (value.at !== null) issue(issues, "unknown-clock-carries-instant", `${path}.at`, "an unknown-precision reading carries NO instant (at must be null) — 未查 != 一个具体时刻");
    return value as unknown as TemporalReading;
  }
  const at = value.at;
  const bucket = precision === "year" ? /^\d{4}$/ : precision === "month" ? /^\d{4}-\d{2}$/ : precision === "day" ? /^\d{4}-\d{2}-\d{2}$/ : null;
  if (bucket) {
    if (typeof at !== "string" || !bucket.test(at)) {
      issue(issues, "clock-precision-mismatch", `${path}.at`, `precision=${precision} requires a matching date bucket (got ${JSON.stringify(at)}) — a coarse reading must not be widened into an instant`);
    }
    return value as unknown as TemporalReading;
  }
  if (!isFullIsoInstant(at)) {
    issue(issues, "clock-precision-mismatch", `${path}.at`, `precision=${precision} requires a full ISO instant with an offset (got ${JSON.stringify(at)})`);
  }
  return value as unknown as TemporalReading;
}

// ── evidence ────────────────────────────────────────────────────────────────────────────────

const LOCATOR_KEYS = ["workspaceScope", "source", "ref", "selector"] as const;
const SPAN_KEYS = ["start", "end", "rawHash", "excerpt", "excerptHash"] as const;
/** ⛔ `readPrefix` IS part of the closed set (task gap-domain-history-counts-drop-refs). The interface
 *  above declared it and this list did not, so the CLOSED-field validator refused every assembled
 *  document carrying a declared prefix — measured end to end on `rep-20270101T151821Z-f5f459`:
 *  `artifact-invalid: … unknown-field@themes.items[0].evidence[2].readPrefix`. The two halves of one
 *  contract disagreed, and the half that runs LAST (assembly) won. */
const EVIDENCE_KEYS = ["evidenceId", "locator", "spans", "observedAt", "readPrefix"] as const;
const PREFIX_READING_KEYS = ["shownChars", "sectionChars"] as const;

/** Locator refs are workspace-relative handles. This refuses every escape shape BY NAME. */
export function locatorRefProblem(ref: string): string | null {
  if (!isNonEmptyString(ref)) return "locator-ref-empty";
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(ref)) return "locator-scheme";
  if (ref.startsWith("/") || ref.startsWith("\\") || /^[a-zA-Z]:[\\/]/.test(ref)) return "locator-absolute";
  const segments = ref.split(/[\\/]+/);
  if (segments.includes("..")) return "locator-traversal";
  if (segments.includes("~")) return "locator-home";
  if (ref.includes("\u0000")) return "locator-nul";
  return null;
}

function validateLocator(
  value: unknown,
  path: string,
  scope: string | null,
  issues: ValidationIssue[],
): EvidenceLocator | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a locator must be an object {workspaceScope, source, ref, selector}");
    return null;
  }
  checkClosedKeys(value, LOCATOR_KEYS, path, issues);
  checkClosedEnum(value.source, SOURCE_KINDS, "unknown-source", `${path}.source`, issues);
  if (!isNonEmptyString(value.workspaceScope)) issue(issues, "missing-field", `${path}.workspaceScope`, "workspaceScope is required (an unscoped locator is not workspace-safe)");
  if (scope !== null && value.workspaceScope !== scope) {
    issue(issues, "evidence-scope-mismatch", `${path}.workspaceScope`, `locator scope ${JSON.stringify(value.workspaceScope)} is not this report's scope ${JSON.stringify(scope)} — a report may not cite another workspace's bytes`);
  }
  if (typeof value.ref !== "string") {
    issue(issues, "missing-field", `${path}.ref`, "ref is required");
  } else {
    const problem = locatorRefProblem(value.ref);
    if (problem) issue(issues, problem, `${path}.ref`, `unsafe locator ref ${JSON.stringify(value.ref)} — a locator is a workspace-relative handle (no scheme, no absolute path, no "..", no "~")`);
  }
  if (value.selector !== null && !isNonEmptyString(value.selector)) issue(issues, "wrong-type", `${path}.selector`, "selector must be a non-empty string or null");
  return value as unknown as EvidenceLocator;
}

function validateSpan(value: unknown, path: string, issues: ValidationIssue[]): EvidenceSpan | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a span must be an object {start, end, rawHash, excerpt, excerptHash}");
    return null;
  }
  checkClosedKeys(value, SPAN_KEYS, path, issues);
  const start = value.start;
  const end = value.end;
  if (typeof start !== "number" || !Number.isInteger(start) || start < 0) issue(issues, "span-offset-invalid", `${path}.start`, "start must be a non-negative integer offset");
  if (typeof end !== "number" || !Number.isInteger(end) || end < 0) issue(issues, "span-offset-invalid", `${path}.end`, "end must be a non-negative integer offset");
  if (typeof start === "number" && typeof end === "number" && end < start) issue(issues, "span-offset-invalid", `${path}`, `end (${end}) is before start (${start}) — an empty/inverted span is not a citation`);
  if (!isSha256Hex(value.rawHash)) issue(issues, "hash-malformed", `${path}.rawHash`, "rawHash must be 64 lowercase hex characters");
  // excerpt / excerptHash pairing (3b: 「by hash only」 and 「empty excerpt」 are different facts).
  const hasExcerpt = value.excerpt !== null && value.excerpt !== undefined;
  const hasExcerptHash = value.excerptHash !== null && value.excerptHash !== undefined;
  if (hasExcerpt !== hasExcerptHash) {
    issue(issues, "excerpt-hash-pairing", `${path}`, "excerpt and excerptHash must be present together or absent together (a hash with no text cannot be checked; text with no hash cannot be compared)");
    return value as unknown as EvidenceSpan;
  }
  if (hasExcerpt) {
    if (typeof value.excerpt !== "string") issue(issues, "wrong-type", `${path}.excerpt`, "excerpt must be a string");
    if (!isSha256Hex(value.excerptHash)) issue(issues, "hash-malformed", `${path}.excerptHash`, "excerptHash must be 64 lowercase hex characters");
    if (typeof value.excerpt === "string" && isSha256Hex(value.excerptHash) && sha256Hex(value.excerpt) !== value.excerptHash) {
      issue(issues, "excerpt-hash-mismatch", `${path}.excerptHash`, "excerptHash does not hash the excerpt it is attached to — a cited excerpt must be byte-checkable");
    }
  }
  return value as unknown as EvidenceSpan;
}

function validateEvidence(
  value: unknown,
  path: string,
  scope: string | null,
  issues: ValidationIssue[],
): EvidenceRef | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "an evidence reference must be an object {evidenceId, locator, spans, observedAt}");
    return null;
  }
  checkClosedKeys(value, EVIDENCE_KEYS, path, issues);
  if (!isNonEmptyString(value.evidenceId)) issue(issues, "missing-field", `${path}.evidenceId`, "evidenceId is required (report-local identity)");
  validateLocator(value.locator, `${path}.locator`, scope, issues);
  if (!Array.isArray(value.spans) || value.spans.length === 0) {
    issue(issues, "evidence-span-missing", `${path}.spans`, "at least ONE span is required — an evidence reference with no span cites nothing");
  } else {
    value.spans.forEach((span, i) => validateSpan(span, `${path}.spans[${i}]`, issues));
  }
  validateTemporal(value.observedAt, `${path}.observedAt`, issues);
  if (value.readPrefix !== undefined) validatePrefixReading(value.readPrefix, `${path}.readPrefix`, issues);
  return value as unknown as EvidenceRef;
}

/** The declared boundary: `shownChars` is what the prompt printed, `sectionChars` is the frozen
 *  section's own length. The DECLARATION is only meaningful when the section really is longer, so a
 *  boundary that claims a shorter section is refused BY NAME rather than printed — a report may not
 *  state a softer boundary than the material has (the numbers come from the codec, ⛔ never from the
 *  reply's own claim). */
function validatePrefixReading(value: unknown, path: string, issues: ValidationIssue[]): void {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "readPrefix must be an object {shownChars, sectionChars}");
    return;
  }
  checkClosedKeys(value, PREFIX_READING_KEYS, path, issues);
  for (const key of PREFIX_READING_KEYS) {
    const number = value[key];
    if (typeof number !== "number" || !Number.isInteger(number) || number < 0) {
      issue(issues, "wrong-type", `${path}.${key}`, `${key} must be a non-negative integer character count`);
    }
  }
  if (typeof value.shownChars === "number" && typeof value.sectionChars === "number" && !(value.sectionChars > value.shownChars)) {
    issue(issues, "prefix-declaration-unfounded", path, `the declared boundary (${value.shownChars} shown of ${value.sectionChars}) describes no truncation — a complete read carries no qualifier and a truncated one shows strictly fewer characters than the section holds`);
  }
}

function validateEvidenceList(
  value: unknown,
  path: string,
  scope: string | null,
  issues: ValidationIssue[],
  min: number,
): void {
  if (!Array.isArray(value)) {
    issue(issues, "wrong-type", path, "evidence must be an array");
    return;
  }
  if (value.length < min) issue(issues, "evidence-missing", path, `${path} requires at least ${min} evidence reference(s) (got ${value.length}) — a reading with no reference is an assertion`);
  value.forEach((ref, i) => validateEvidence(ref, `${path}[${i}]`, scope, issues));
}

// ── subjects ────────────────────────────────────────────────────────────────────────────────

const SUBJECT_KEYS = ["localId", "state", "subjectId", "label"] as const;

function validateSubject(value: unknown, path: string, issues: ValidationIssue[]): SubjectRef | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a subject reference must be an object {localId, state, subjectId, label}");
    return null;
  }
  checkClosedKeys(value, SUBJECT_KEYS, path, issues);
  if (!isNonEmptyString(value.localId)) issue(issues, "missing-field", `${path}.localId`, "localId is required — every subject keeps a report-local identity");
  checkClosedEnum(value.state, SUBJECT_STATES, "subject-state-unknown", `${path}.state`, issues);
  if (value.state === "resolved") {
    if (!isNonEmptyString(value.subjectId)) issue(issues, "subject-resolved-without-id", `${path}.subjectId`, "state=resolved requires a stable subjectId — 「resolved」 with no stable id is not a resolution");
  } else if (value.state === "unresolved") {
    if (value.subjectId !== null) issue(issues, "subject-unresolved-with-id", `${path}.subjectId`, "state=unresolved must carry subjectId=null — an unresolved lineage may not claim a stable subject");
  }
  if (value.label !== null && typeof value.label !== "string") issue(issues, "wrong-type", `${path}.label`, "label must be a string or null");
  return value as unknown as SubjectRef;
}

// ── collections ─────────────────────────────────────────────────────────────────────────────

const COLLECTION_KEYS = ["state", "reason", "items", "omitted"] as const;

/**
 * Validate one state-carrying collection.
 *
 * `validateItem` is the item validator; the collection-level invariants are the three-GROUP state
 * rule from the header (unread: no items · partial/truncated: keeps its items + `omitted > 0` ·
 * evaluated: count follows), and they are checked here ONCE so no collection can grow its own
 * private reading of what `evaluated-zero` — or `truncated` — means.
 */
function validateCollection<T>(
  value: unknown,
  name: DomainCollectionName,
  path: string,
  issues: ValidationIssue[],
  validateItem: (item: unknown, itemPath: string) => void,
): DomainCollection<T> | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, `collection ${name} must be an object {state, reason, items, omitted}`);
    return null;
  }
  checkClosedKeys(value, COLLECTION_KEYS, path, issues);
  const stateOk = typeof value.state === "string" && (SOURCE_STATES as readonly string[]).includes(value.state);
  checkClosedEnum(value.state, SOURCE_STATES, "source-state-unknown", `${path}.state`, issues);
  if (!Array.isArray(value.items)) {
    issue(issues, "wrong-type", `${path}.items`, "items must be an array");
    return null;
  }
  value.items.forEach((item, i) => validateItem(item, `${path}.items[${i}]`));
  const state = value.state as SourceState;
  const count = value.items.length;
  const reason = value.reason;
  const omitted = value.omitted;

  const evaluated = (EVALUATED_STATES as readonly string[]).includes(state);
  if (evaluated) {
    if (state === "evaluated-zero" && count !== 0) {
      issue(issues, "collection-state-mismatch", `${path}`, `state=evaluated-zero requires ZERO items (got ${count}) — a non-empty collection is evaluated-nonzero`);
    }
    if (state === "evaluated-nonzero" && count === 0) {
      issue(issues, "collection-state-mismatch", `${path}`, "state=evaluated-nonzero requires at least one item (an evaluated empty collection is evaluated-zero)");
    }
    if (reason !== null) issue(issues, "collection-state-mismatch", `${path}.reason`, "an EVALUATED collection carries reason=null (a reason describes why nothing was collected)");
    if (omitted !== null) issue(issues, "collection-state-mismatch", `${path}.omitted`, "an EVALUATED collection carries omitted=null (omission count belongs to truncated)");
  } else if (stateOk) {
    // Every NON-evaluated state names WHY. ⛔ An evaluated collection never carries a reason.
    if (!isNonEmptyString(reason)) {
      issue(issues, "collection-state-missing-reason", `${path}.reason`, `state=${state} requires a named reason — 「没有收集」 must say WHY`);
    }
    if (state === "truncated") {
      // A PARTIAL reading: what was read is KEPT (items are allowed, and expected), and the
      // omission is stated. Discarding known items to satisfy an "empty" rule is a lossy reading.
      if (typeof omitted !== "number" || !Number.isInteger(omitted) || omitted <= 0) {
        issue(issues, "truncated-without-omission", `${path}.omitted`, "state=truncated requires omitted > 0 — a truncation that omitted nothing is not a truncation");
      }
    } else {
      if (count !== 0) {
        issue(issues, "collection-state-mismatch", `${path}.items`, `state=${state} requires an EMPTY items array (got ${count}) — UNEVALUATED and evaluated are different documents, not the same document with a flag`);
      }
      if (omitted !== null) {
        issue(issues, "collection-state-mismatch", `${path}.omitted`, `state=${state} carries omitted=null (only truncated counts omissions)`);
      }
    }
  }
  return value as unknown as DomainCollection<T>;
}

// ── collection items ────────────────────────────────────────────────────────────────────────

const RELATION_KEYS = ["relationId", "kind", "direction", "from", "to", "labels", "note", "evidenceType", "provenance", "evidence"] as const;
const THEME_KEYS = ["themeId", "title", "summary", "labels", "members", "evidenceType", "provenance", "evidence"] as const;
const THEME_MEMBER_KEYS = ["subject", "labels"] as const;
const DEVELOPMENT_KEYS = ["developmentId", "subject", "field", "from", "to", "change", "explanation", "at", "evidenceType", "provenance", "evidence"] as const;
const OPEN_ITEM_KEYS = ["openItemId", "subject", "kind", "question", "reason", "category", "status", "openedAt", "closedAt", "observedThrough", "evidenceType", "provenance", "evidence"] as const;
const TASK_SEMANTICS_KEYS = ["taskId", "subject", "status", "labels", "bodyHash", "sections", "evidence"] as const;
const TASK_SECTION_KEYS = ["slot", "heading", "state", "contentHash"] as const;
const FIELD_KEYS = ["value", "authority"] as const;
const ITEM_PROVENANCE_KEYS = ["evidenceType", "producerId", "sourceKind", "rawReplyHash"] as const;

function validateDomainField(
  value: unknown,
  path: string,
  issues: ValidationIssue[],
  validateValue: (v: unknown, p: string) => void,
): DomainField<unknown> | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a field reading must be an object {value, authority}");
    return null;
  }
  checkClosedKeys(value, FIELD_KEYS, path, issues);
  checkClosedEnum(value.authority, FIELD_AUTHORITIES, "field-authority-unknown", `${path}.authority`, issues);
  if (value.value === null) {
    if (value.authority !== "unknown") {
      issue(issues, "missing-value-with-authority", `${path}.authority`, `value=null requires authority="unknown" (got ${JSON.stringify(value.authority)}) — 缺值 是 未查, 不是一个 ref 权威的空值`);
    }
  } else if (value.authority === "unknown") {
    issue(issues, "missing-value-with-authority", `${path}.authority`, "authority=unknown requires value=null (an unknown authority cannot carry a value)");
  }
  if (value.value !== null) validateValue(value.value, `${path}.value`);
  return value as unknown as DomainField<unknown>;
}

function validateStringArray(value: unknown, path: string, issues: ValidationIssue[]): void {
  if (!Array.isArray(value) || value.some((v) => typeof v !== "string")) {
    issue(issues, "wrong-type", path, "expected an array of strings");
  }
}

/**
 * Validate one item's PER-ITEM AUTHORITY: the item-level `evidenceType` must agree with its
 * `provenance`, a `model`/`proposed` item must actually CARRY a payload (otherwise 「模型说的」 with
 * nothing said), and a `model` item must cite the COMPLETE raw reply it was decoded from (a span
 * whose `rawHash` equals `provenance.rawReplyHash` and whose `excerpt` carries the text) — that
 * citation is what makes the payload replayable instead of merely asserted.
 */
function validateSemanticItem(
  value: Record<string, unknown>,
  path: string,
  issues: ValidationIssue[],
  payloadFields: readonly string[],
  payloadCode: string,
  payloadMessage: string,
): void {
  checkClosedEnum(value.evidenceType, EVIDENCE_TYPES, "evidence-type-unknown", `${path}.evidenceType`, issues);
  const provenance = validateProvenance(value.provenance, `${path}.provenance`, issues);
  if (provenance && isNonEmptyString(provenance.evidenceType) && value.evidenceType !== provenance.evidenceType) {
    issue(issues, "provenance-mismatch", `${path}.evidenceType`, `evidenceType ${JSON.stringify(value.evidenceType)} != provenance.evidenceType ${JSON.stringify(provenance.evidenceType)} — one item has ONE authority`);
  }
  const type = value.evidenceType;
  if (type === "model" || type === "proposed") {
    const carried = payloadFields.some((field) => isNonEmptyString(value[field]));
    if (!carried) issue(issues, payloadCode, path, payloadMessage);
  }
  if (type === "model" && provenance && isSha256Hex(provenance.rawReplyHash)) {
    const evidence = Array.isArray(value.evidence) ? value.evidence : [];
    const cited = evidence.some((ref) =>
      isRecord(ref) && Array.isArray(ref.spans) && ref.spans.some((span) =>
        isRecord(span) && span.rawHash === provenance.rawReplyHash && isNonEmptyString(span.excerpt)));
    if (!cited) {
      issue(issues, "raw-reply-not-cited", `${path}.provenance.rawReplyHash`, "a MODEL item must cite its COMPLETE raw reply — one evidence span whose rawHash equals rawReplyHash and whose excerpt carries the reply text — otherwise the payload cannot be replayed");
    }
  }
}

function validateProvenance(value: unknown, path: string, issues: ValidationIssue[]): ItemProvenance | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a provenance block must be an object {evidenceType, producerId, sourceKind, rawReplyHash}");
    return null;
  }
  checkClosedKeys(value, ITEM_PROVENANCE_KEYS, path, issues);
  checkClosedEnum(value.evidenceType, EVIDENCE_TYPES, "evidence-type-unknown", `${path}.evidenceType`, issues);
  checkClosedEnum(value.sourceKind, SOURCE_KINDS, "unknown-source", `${path}.sourceKind`, issues);
  if (value.producerId !== null && !isNonEmptyString(value.producerId)) {
    issue(issues, "wrong-type", `${path}.producerId`, "producerId must be a non-empty string or null");
  }
  if (value.rawReplyHash !== null && !isSha256Hex(value.rawReplyHash)) {
    issue(issues, "hash-malformed", `${path}.rawReplyHash`, "rawReplyHash must be 64 lowercase hex characters (the sha256 of the COMPLETE raw reply)");
  }
  const type = value.evidenceType;
  if (type === "mechanical") {
    if (value.producerId !== null) issue(issues, "provenance-mismatch", `${path}.producerId`, "a MECHANICAL reading names no producer — the field delta read from the source IS the reading");
    if (value.rawReplyHash !== null) issue(issues, "provenance-mismatch", `${path}.rawReplyHash`, "a MECHANICAL reading has no producer reply to replay, so it may not bind one");
  } else if (type === "model") {
    if (!isNonEmptyString(value.producerId)) issue(issues, "model-provenance-incomplete", `${path}.producerId`, "a MODEL reading names the producer/synthesis registration that wrote it");
    if (!isSha256Hex(value.rawReplyHash)) issue(issues, "model-provenance-incomplete", `${path}.rawReplyHash`, "a MODEL reading binds the COMPLETE raw reply by sha256 — an unbound model claim cannot be replayed");
  } else if (type === "proposed") {
    if (!isNonEmptyString(value.producerId)) issue(issues, "provenance-mismatch", `${path}.producerId`, "a PROPOSED reading names who proposed it");
    if (value.rawReplyHash !== null) issue(issues, "provenance-mismatch", `${path}.rawReplyHash`, "a PROPOSED reading is not decoded from a producer reply, so it binds none");
  }
  return value as unknown as ItemProvenance;
}

/** A nullable semantic text field: absent (`null`) or a non-empty string. `""` is neither. */
function validateNullableText(value: unknown, path: string, issues: ValidationIssue[], what: string): void {
  if (value === undefined) {
    issue(issues, "missing-field", path, `${what} is required (null when the source carries none) — the field set is CLOSED, so a semantic slot is never simply absent`);
  } else if (value !== null && !isNonEmptyString(value)) {
    issue(issues, "wrong-type", path, `${what} must be a non-empty string or null (⛔ an empty string is not 「没有」)`);
  }
}

export function validateRelationItem(value: unknown, path: string, scope: string | null, issues: ValidationIssue[]): DomainRelation | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a relation must be an object");
    return null;
  }
  checkClosedKeys(value, RELATION_KEYS, path, issues);
  if (!isNonEmptyString(value.relationId)) issue(issues, "missing-field", `${path}.relationId`, "relationId is required (report-local identity)");
  if (!isNonEmptyString(value.kind)) issue(issues, "relation-kind-empty", `${path}.kind`, "kind is required and must be the source's ORIGINAL kind (⛔ not a normalized placeholder)");
  checkClosedEnum(value.direction, RELATION_DIRECTIONS, "relation-direction-unknown", `${path}.direction`, issues);
  validateSubject(value.from, `${path}.from`, issues);
  validateSubject(value.to, `${path}.to`, issues);
  validateStringArray(value.labels, `${path}.labels`, issues);
  validateNullableText(value.note, `${path}.note`, issues, "note");
  validateSemanticItem(value, path, issues, ["note"], "relation-payload-missing", "a MODEL/PROPOSED relation must state its interpretation in `note` — ⛔ an inferred relation with nothing stated is an empty claim");
  validateEvidenceList(value.evidence, `${path}.evidence`, scope, issues, 1);
  return value as unknown as DomainRelation;
}

export function validateThemeItem(value: unknown, path: string, scope: string | null, issues: ValidationIssue[]): DomainTheme | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a theme must be an object");
    return null;
  }
  checkClosedKeys(value, THEME_KEYS, path, issues);
  if (!isNonEmptyString(value.themeId)) issue(issues, "missing-field", `${path}.themeId`, "themeId is required");
  validateNullableText(value.title, `${path}.title`, issues, "title");
  validateNullableText(value.summary, `${path}.summary`, issues, "summary");
  validateSemanticItem(value, path, issues, ["title", "summary"], "theme-payload-missing", "a MODEL/PROPOSED theme must carry a `title` or a `summary` — a theme with no name is an empty claim (⛔ and it may not be smuggled into `labels`)");
  if (!Array.isArray(value.labels) || value.labels.length === 0) {
    issue(issues, "theme-labels-missing", `${path}.labels`, "a theme carries at least one label (a label cluster with no label is not a theme)");
  } else {
    validateStringArray(value.labels, `${path}.labels`, issues);
    const seen = new Set<string>();
    for (const label of value.labels as string[]) {
      if (seen.has(label)) issue(issues, "theme-duplicate-label", `${path}.labels`, `duplicate label ${JSON.stringify(label)} — a multi-label theme keeps each label ONCE (a duplicate is a silent merge)`);
      seen.add(label);
    }
  }
  if (!Array.isArray(value.members)) {
    issue(issues, "wrong-type", `${path}.members`, "members must be an array");
  } else {
    const memberIds = new Set<string>();
    value.members.forEach((member, i) => {
      const memberPath = `${path}.members[${i}]`;
      if (!isRecord(member)) {
        issue(issues, "wrong-type", memberPath, "a theme member must be an object {subject, labels}");
        return;
      }
      checkClosedKeys(member, THEME_MEMBER_KEYS, memberPath, issues);
      validateSubject(member.subject, `${memberPath}.subject`, issues);
      validateStringArray(member.labels, `${memberPath}.labels`, issues);
      if (isRecord(member.subject) && typeof member.subject.localId === "string") {
        if (memberIds.has(member.subject.localId)) issue(issues, "theme-duplicate-member", `${memberPath}.subject.localId`, `duplicate member ${JSON.stringify(member.subject.localId)} inside one theme`);
        memberIds.add(member.subject.localId);
      }
    });
  }
  validateEvidenceList(value.evidence, `${path}.evidence`, scope, issues, 0);
  return value as unknown as DomainTheme;
}

export function validateDevelopmentItem(value: unknown, path: string, scope: string | null, issues: ValidationIssue[]): DomainDevelopment | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a development must be an object");
    return null;
  }
  checkClosedKeys(value, DEVELOPMENT_KEYS, path, issues);
  if (!isNonEmptyString(value.developmentId)) issue(issues, "missing-field", `${path}.developmentId`, "developmentId is required");
  validateSubject(value.subject, `${path}.subject`, issues);
  if (!isNonEmptyString(value.field)) issue(issues, "missing-field", `${path}.field`, "field is required (which facet developed)");
  checkClosedEnum(value.change, DEVELOPMENT_CHANGES, "development-change-unknown", `${path}.change`, issues);
  const from = value.from;
  const to = value.to;
  if (from !== null && typeof from !== "string") issue(issues, "wrong-type", `${path}.from`, "from must be a string or null");
  if (to !== null && typeof to !== "string") issue(issues, "wrong-type", `${path}.to`, "to must be a string or null");
  if (typeof from === "string" || from === null) {
    if (typeof to === "string" || to === null) {
      const derived = from === null && to === null ? "invalid" : from === null ? "added" : to === null ? "removed" : from === to ? "unchanged" : "changed";
      if (value.change !== derived) {
        issue(issues, "development-change-mismatch", `${path}.change`, `change=${JSON.stringify(value.change)} does not follow from from/to (${derived}) — the change classification is DERIVED, never asserted`);
      }
    }
  }
  validateNullableText(value.explanation, `${path}.explanation`, issues, "explanation");
  validateSemanticItem(value, path, issues, ["explanation"], "development-payload-missing", "a MODEL/PROPOSED development must say WHAT the change meant in `explanation` — a machine delta with no interpretation is a mechanical item, and must be labelled `mechanical`");
  validateTemporal(value.at, `${path}.at`, issues);
  validateEvidenceList(value.evidence, `${path}.evidence`, scope, issues, 0);
  return value as unknown as DomainDevelopment;
}

export function validateOpenItemItem(value: unknown, path: string, scope: string | null, issues: ValidationIssue[]): DomainOpenItem | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "an open item must be an object");
    return null;
  }
  checkClosedKeys(value, OPEN_ITEM_KEYS, path, issues);
  if (!isNonEmptyString(value.openItemId)) issue(issues, "missing-field", `${path}.openItemId`, "openItemId is required");
  validateSubject(value.subject, `${path}.subject`, issues);
  if (!isNonEmptyString(value.kind)) issue(issues, "missing-field", `${path}.kind`, "kind is required (the source's ORIGINAL kind)");
  validateNullableText(value.question, `${path}.question`, issues, "question");
  validateNullableText(value.reason, `${path}.reason`, issues, "reason");
  validateNullableText(value.category, `${path}.category`, issues, "category");
  validateNullableText(value.status, `${path}.status`, issues, "status");
  validateSemanticItem(value, path, issues, ["question"], "open-item-payload-missing", "a MODEL/PROPOSED open item must state the `question` it raises — an open item nobody can put into words is an empty claim (⛔ and it may not be smuggled into `kind`)");
  validateTemporal(value.openedAt, `${path}.openedAt`, issues);
  if (value.closedAt !== null) {
    const closed = validateTemporal(value.closedAt, `${path}.closedAt`, issues);
    if (!isFullIsoInstant(value.observedThrough)) {
      issue(issues, "observed-through-missing", `${path}.observedThrough`, "a CLOSED open item still names the observation cutoff it was read against");
    } else if (closed && closed.precision !== "interval" && closed.precision !== "unknown" && isFullIsoInstant(closed.at)) {
      if (Date.parse(closed.at) > Date.parse(value.observedThrough)) {
        issue(issues, "closed-after-observation-cutoff", `${path}`, `closedAt ${closed.at} is AFTER observedThrough ${value.observedThrough} — a report may not describe a closure it could not have observed`);
      }
    }
  } else if (!isFullIsoInstant(value.observedThrough)) {
    issue(issues, "observed-through-missing", `${path}.observedThrough`, "an OPEN item requires observedThrough — 「still open」 is only meaningful as 「not closed by THIS instant」");
  }
  validateEvidenceList(value.evidence, `${path}.evidence`, scope, issues, 0);
  return value as unknown as DomainOpenItem;
}

export function validateTaskSemanticsItem(value: unknown, path: string, scope: string | null, issues: ValidationIssue[]): DomainTaskSemantics | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "task semantics must be an object");
    return null;
  }
  checkClosedKeys(value, TASK_SEMANTICS_KEYS, path, issues);
  if (!isNonEmptyString(value.taskId)) issue(issues, "missing-field", `${path}.taskId`, "taskId is required");
  validateSubject(value.subject, `${path}.subject`, issues);
  validateDomainField(value.status, `${path}.status`, issues, (v, p) => {
    if (typeof v !== "string") issue(issues, "wrong-type", p, "status must be a string");
  });
  validateDomainField(value.labels, `${path}.labels`, issues, (v, p) => validateStringArray(v, p, issues));
  validateDomainField(value.bodyHash, `${path}.bodyHash`, issues, (v, p) => {
    if (!isSha256Hex(v)) issue(issues, "hash-malformed", p, "bodyHash must be 64 lowercase hex characters");
  });
  if (!Array.isArray(value.sections)) {
    issue(issues, "wrong-type", `${path}.sections`, "sections must be an array");
  } else {
    const seen = new Set<string>();
    value.sections.forEach((section, i) => {
      const sectionPath = `${path}.sections[${i}]`;
      if (!isRecord(section)) {
        issue(issues, "wrong-type", sectionPath, "a section must be an object {slot, heading, state, contentHash}");
        return;
      }
      checkClosedKeys(section, TASK_SECTION_KEYS, sectionPath, issues);
      if (!isNonEmptyString(section.slot)) issue(issues, "missing-field", `${sectionPath}.slot`, "slot is required");
      if (!isNonEmptyString(section.heading)) issue(issues, "missing-field", `${sectionPath}.heading`, "heading is required (the heading AS WRITTEN, not the canonical one)");
      checkClosedEnum(section.state, SECTION_STATES, "section-state-unknown", `${sectionPath}.state`, issues);
      const key = String(section.slot) + "#" + String(section.heading);
      if (seen.has(key)) issue(issues, "section-duplicate-occurrence", sectionPath, `duplicate slot+heading ${JSON.stringify(key)} — repeated occurrences must be distinguishable`);
      seen.add(key);
      if (section.state === "present") {
        if (!isSha256Hex(section.contentHash)) issue(issues, "hash-malformed", `${sectionPath}.contentHash`, "state=present requires the sha256 of the canonicalized content");
      } else if (section.contentHash !== null) {
        issue(issues, "section-state-mismatch", `${sectionPath}.contentHash`, `state=${JSON.stringify(section.state)} requires contentHash=null (nothing present was hashed)`);
      }
    });
  }
  validateEvidenceList(value.evidence, `${path}.evidence`, scope, issues, 0);
  return value as unknown as DomainTaskSemantics;
}

// ── comparison ─────────────────────────────────────────────────────────────────────────────

const COMPARISON_KEYS = ["subject", "basis", "fields", "state"] as const;
const COMPARISON_FIELD_KEYS = ["field", "left", "right", "state"] as const;

function comparisonStateOf(left: DomainField<unknown>, right: DomainField<unknown>): ComparisonState {
  if (left.value === null || right.value === null) return "not-evaluated";
  return canonicalJson(left.value) === canonicalJson(right.value) ? "agree" : "disagree";
}

export function validateMechanicalComparison(value: unknown, path: string, issues: ValidationIssue[]): MechanicalComparison | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "comparison must be an object");
    return null;
  }
  checkClosedKeys(value, COMPARISON_KEYS, path, issues);
  validateSubject(value.subject, `${path}.subject`, issues);
  if (!isNonEmptyString(value.basis)) issue(issues, "missing-field", `${path}.basis`, "basis is required (what is being compared, and where each side came from)");
  if (!Array.isArray(value.fields) || value.fields.length === 0) {
    issue(issues, "comparison-fields-empty", `${path}.fields`, "a mechanical comparison carries at least one field (an empty comparison is not a reading)");
    return value as unknown as MechanicalComparison;
  }
  const derivedStates: ComparisonState[] = [];
  value.fields.forEach((field, i) => {
    const fieldPath = `${path}.fields[${i}]`;
    if (!isRecord(field)) {
      issue(issues, "wrong-type", fieldPath, "a comparison field must be an object");
      derivedStates.push("not-evaluated");
      return;
    }
    checkClosedKeys(field, COMPARISON_FIELD_KEYS, fieldPath, issues);
    if (!isNonEmptyString(field.field)) issue(issues, "missing-field", `${fieldPath}.field`, "field is required");
    const left = validateDomainField(field.left, `${fieldPath}.left`, issues, () => {});
    const right = validateDomainField(field.right, `${fieldPath}.right`, issues, () => {});
    if (!left || !right) {
      derivedStates.push("not-evaluated");
      return;
    }
    const derived = comparisonStateOf(left, right);
    derivedStates.push(derived);
    checkClosedEnum(field.state, COMPARISON_STATES, "comparison-state-unknown", `${fieldPath}.state`, issues);
    if (field.state !== derived) {
      issue(issues, "comparison-state-mismatch", `${fieldPath}.state`, `state=${JSON.stringify(field.state)} does not follow from the two sides (${derived}) — a comparison is DERIVED from its values, never asserted`);
    }
  });
  checkClosedEnum(value.state, COMPARISON_STATES, "comparison-state-unknown", `${path}.state`, issues);
  const derivedOverall: ComparisonState = derivedStates.some((s) => s === "disagree")
    ? "disagree"
    : derivedStates.some((s) => s === "not-evaluated")
      ? "not-evaluated"
      : "agree";
  if (value.state !== derivedOverall) {
    issue(issues, "comparison-state-mismatch", `${path}.state`, `state=${JSON.stringify(value.state)} does not follow from the per-field states (${derivedOverall})`);
  }
  return value as unknown as MechanicalComparison;
}

// ── selection + coverage + identity ────────────────────────────────────────────────────────

const SELECTION_KEYS = ["mode", "roots", "closure", "resolvedIds", "exclusions", "displayWindow"] as const;
const DISPLAY_WINDOW_KEYS = ["affectsCorpus", "from", "to", "basis"] as const;
const CLOSURE_KEYS = ["includeDependencies", "depth"] as const;
const EXCLUSION_KEYS = ["id", "reason"] as const;

export function validateCorpusSelection(value: unknown, path: string, issues: ValidationIssue[]): CorpusSelection | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "selection must be an object");
    return null;
  }
  checkClosedKeys(value, SELECTION_KEYS, path, issues);
  checkClosedEnum(value.mode, SELECTION_MODES, "selection-mode-unknown", `${path}.mode`, issues);
  validateStringArray(value.roots, `${path}.roots`, issues);
  validateStringArray(value.resolvedIds, `${path}.resolvedIds`, issues);
  const roots = Array.isArray(value.roots) ? (value.roots as string[]) : [];
  if (value.mode === "roots" && roots.length === 0) issue(issues, "selection-roots-missing", `${path}.roots`, "mode=roots requires at least one declared root");
  if (value.mode === "closure" && roots.length === 0) issue(issues, "selection-roots-missing", `${path}.roots`, "mode=closure requires at least one declared root");
  if (value.mode === "all-tasks" && roots.length !== 0) issue(issues, "selection-mode-mismatch", `${path}.roots`, "mode=all-tasks carries NO roots (roots would narrow the corpus the mode just declared complete)");
  if (value.mode === "closure") {
    if (!isRecord(value.closure)) issue(issues, "selection-closure-missing", `${path}.closure`, "mode=closure requires the closure rule that was applied");
    else {
      checkClosedKeys(value.closure, CLOSURE_KEYS, `${path}.closure`, issues);
      if (typeof value.closure.includeDependencies !== "boolean") issue(issues, "wrong-type", `${path}.closure.includeDependencies`, "includeDependencies must be a boolean");
      if (value.closure.depth !== null && (typeof value.closure.depth !== "number" || !Number.isInteger(value.closure.depth) || value.closure.depth < 0)) {
        issue(issues, "wrong-type", `${path}.closure.depth`, "depth must be a non-negative integer or null (unbounded)");
      }
    }
  } else if (value.closure !== null && value.mode === "all-tasks") {
    issue(issues, "selection-mode-mismatch", `${path}.closure`, "mode=all-tasks carries closure=null (there is no root to close over)");
  }
  if (Array.isArray(value.resolvedIds)) {
    const ids = value.resolvedIds as string[];
    if (new Set(ids).size !== ids.length) issue(issues, "selection-duplicate-id", `${path}.resolvedIds`, "resolvedIds must be unique");
  }
  if (!Array.isArray(value.exclusions)) {
    issue(issues, "wrong-type", `${path}.exclusions`, "exclusions must be an array");
  } else {
    const resolved = new Set(Array.isArray(value.resolvedIds) ? (value.resolvedIds as string[]) : []);
    value.exclusions.forEach((exclusion, i) => {
      const exclusionPath = `${path}.exclusions[${i}]`;
      if (!isRecord(exclusion)) {
        issue(issues, "wrong-type", exclusionPath, "an exclusion must be an object {id, reason}");
        return;
      }
      checkClosedKeys(exclusion, EXCLUSION_KEYS, exclusionPath, issues);
      if (!isNonEmptyString(exclusion.id)) issue(issues, "missing-field", `${exclusionPath}.id`, "an exclusion names the id it excludes");
      if (!isNonEmptyString(exclusion.reason)) issue(issues, "missing-field", `${exclusionPath}.reason`, "an exclusion names WHY (an unexplained exclusion is an invisible cut)");
      if (typeof exclusion.id === "string" && resolved.has(exclusion.id)) {
        issue(issues, "exclusion-also-resolved", `${exclusionPath}.id`, `id ${JSON.stringify(exclusion.id)} is BOTH resolved and excluded — the selection must say one thing per id`);
      }
    });
  }
  if (value.displayWindow !== null) {
    if (!isRecord(value.displayWindow)) {
      issue(issues, "wrong-type", `${path}.displayWindow`, "displayWindow must be an object or null");
    } else {
      const window = value.displayWindow;
      checkClosedKeys(window, DISPLAY_WINDOW_KEYS, `${path}.displayWindow`, issues);
      if (window.affectsCorpus !== false) {
        issue(issues, "display-window-affects-corpus", `${path}.displayWindow.affectsCorpus`, "a display window must declare affectsCorpus=false — a window that filters the corpus is a SELECTION and belongs in mode/roots/exclusions");
      }
      for (const forbidden of ["mode", "roots", "resolvedIds"] as const) {
        if (forbidden in window) {
          issue(issues, "display-window-affects-corpus", `${path}.displayWindow.${forbidden}`, `displayWindow carries ${forbidden} — a display preference may not restate the corpus selection`);
        }
      }
      if (window.from !== null && !isFullIsoInstant(window.from)) issue(issues, "clock-precision-mismatch", `${path}.displayWindow.from`, "from must be an ISO instant or null");
      if (window.to !== null && !isFullIsoInstant(window.to)) issue(issues, "clock-precision-mismatch", `${path}.displayWindow.to`, "to must be an ISO instant or null");
      if (!isNonEmptyString(window.basis)) issue(issues, "missing-field", `${path}.displayWindow.basis`, "basis is required (what the window is applied to on the DISPLAY side)");
    }
  }
  return value as unknown as CorpusSelection;
}

const COVERAGE_KEYS = ["source", "state", "authority", "authorityByField", "recordCount", "omitted", "observedThrough", "diagnostics"] as const;
const AUTHORITY_FIELD_KEYS = ["field", "authority"] as const;

export function validateSourceCoverage(value: unknown, path: string, issues: ValidationIssue[]): SourceCoverage | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "a coverage reading must be an object");
    return null;
  }
  checkClosedKeys(value, COVERAGE_KEYS, path, issues);
  checkClosedEnum(value.source, SOURCE_KINDS, "unknown-source", `${path}.source`, issues);
  const stateOk = typeof value.state === "string" && (SOURCE_STATES as readonly string[]).includes(value.state);
  checkClosedEnum(value.state, SOURCE_STATES, "source-state-unknown", `${path}.state`, issues);
  checkClosedEnum(value.authority, FIELD_AUTHORITIES, "field-authority-unknown", `${path}.authority`, issues);
  if (!Array.isArray(value.authorityByField)) {
    issue(issues, "wrong-type", `${path}.authorityByField`, "authorityByField must be an array");
  } else {
    value.authorityByField.forEach((entry, i) => {
      const entryPath = `${path}.authorityByField[${i}]`;
      if (!isRecord(entry)) {
        issue(issues, "wrong-type", entryPath, "an authority entry must be an object {field, authority}");
        return;
      }
      checkClosedKeys(entry, AUTHORITY_FIELD_KEYS, entryPath, issues);
      if (!isNonEmptyString(entry.field)) issue(issues, "missing-field", `${entryPath}.field`, "field is required");
      checkClosedEnum(entry.authority, FIELD_AUTHORITIES, "field-authority-unknown", `${entryPath}.authority`, issues);
    });
  }
  if (!Array.isArray(value.diagnostics) || (value.diagnostics as unknown[]).some((d) => typeof d !== "string")) {
    issue(issues, "wrong-type", `${path}.diagnostics`, "diagnostics must be an array of strings");
  }
  if (value.observedThrough !== null && !isFullIsoInstant(value.observedThrough)) {
    issue(issues, "clock-precision-mismatch", `${path}.observedThrough`, "observedThrough must be an ISO instant or null");
  }
  if (stateOk) {
    const state = value.state as SourceState;
    const count = value.recordCount;
    const omitted = value.omitted;
    const diagnostics = Array.isArray(value.diagnostics) ? (value.diagnostics as string[]) : [];
    if (state === "evaluated-zero") {
      if (count !== 0) issue(issues, "coverage-state-mismatch", `${path}.recordCount`, `state=evaluated-zero requires recordCount === 0 (got ${JSON.stringify(count)}) — a zero record count IS the measurement`);
      if (omitted !== null) issue(issues, "coverage-state-mismatch", `${path}.omitted`, "an EVALUATED reading omitted nothing (omitted belongs to truncated)");
    } else if (state === "evaluated-nonzero") {
      if (typeof count !== "number" || !Number.isInteger(count) || count <= 0) {
        issue(issues, "coverage-state-mismatch", `${path}.recordCount`, `state=evaluated-nonzero requires a positive integer recordCount (got ${JSON.stringify(count)})`);
      }
      if (omitted !== null) issue(issues, "coverage-state-mismatch", `${path}.omitted`, "an EVALUATED reading omitted nothing (omitted belongs to truncated)");
    } else if (state === "truncated") {
      // A PARTIAL reading: the records ARE retained, and the omission is stated. The old rule
      // (`recordCount: null`) discarded the honest count of what the collector actually read.
      if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
        issue(issues, "coverage-state-mismatch", `${path}.recordCount`, `state=truncated requires the integer count of RETAINED records (got ${JSON.stringify(count)}) — a partial reading keeps what it read`);
      }
      if (typeof omitted !== "number" || !Number.isInteger(omitted) || omitted <= 0) {
        issue(issues, "truncated-without-omission", `${path}.omitted`, "state=truncated requires omitted > 0 — a truncation that omitted nothing is not a truncation");
      }
      if (diagnostics.length === 0) {
        issue(issues, "coverage-state-missing-diagnostic", `${path}.diagnostics`, "state=truncated requires at least one named diagnostic (what stopped the read)");
      }
    } else {
      // UNEVALUATED: no measurement was taken, so NO count — especially not `0`.
      if (count !== null) {
        issue(issues, "coverage-state-mismatch", `${path}.recordCount`, `state=${state} requires recordCount=null (got ${JSON.stringify(count)}) — 未被测量 的源 不得携带一个计数值，尤其不得是 0`);
      }
      if (omitted !== null) {
        issue(issues, "coverage-state-mismatch", `${path}.omitted`, `state=${state} carries omitted=null (only truncated counts omissions)`);
      }
      if (diagnostics.length === 0) {
        issue(issues, "coverage-state-missing-diagnostic", `${path}.diagnostics`, `state=${state} requires at least one named diagnostic — 「没有数据」 must say WHY`);
      }
    }
    // A source that READ something (completely or partially) must name the cutoff it read to.
    const readSomething = (EVALUATED_STATES as readonly string[]).includes(state) || state === "truncated";
    if (readSomething && !isFullIsoInstant(value.observedThrough)) {
      issue(issues, "coverage-observed-through-missing", `${path}.observedThrough`, `state=${state} read the source, so this coverage entry MUST name the instant it was entitled to read to`);
    }
  }
  return value as unknown as SourceCoverage;
}

const IDENTITY_KEYS = ["workspaceScope", "analysisId", "runId", "reportId", "sourceHash", "reportHash", "observedThrough", "clocks"] as const;
const CLOCKS_KEYS = ["event", "observed", "generated"] as const;

export function validateReportIdentity(value: unknown, path: string, issues: ValidationIssue[]): ReportIdentity | null {
  if (!isRecord(value)) {
    issue(issues, "wrong-type", path, "identity must be an object");
    return null;
  }
  checkClosedKeys(value, IDENTITY_KEYS, path, issues);
  if (!isNonEmptyString(value.workspaceScope)) issue(issues, "missing-field", `${path}.workspaceScope`, "workspaceScope is required (a report is always scoped to one workspace)");
  if (!isNonEmptyString(value.analysisId)) issue(issues, "missing-field", `${path}.analysisId`, "analysisId is required (the analysis identity, distinct from the run and the report)");
  if (value.runId !== null && !isNonEmptyString(value.runId)) issue(issues, "wrong-type", `${path}.runId`, "runId must be a non-empty string or null (null ⇔ no durable run underlies this document)");
  if (!isNonEmptyString(value.reportId)) issue(issues, "missing-field", `${path}.reportId`, "reportId is required");
  if (!isSha256Hex(value.sourceHash)) issue(issues, "hash-malformed", `${path}.sourceHash`, "sourceHash must be 64 lowercase hex characters");
  if (!isSha256Hex(value.reportHash)) issue(issues, "hash-malformed", `${path}.reportHash`, "reportHash must be 64 lowercase hex characters");
  if (value.observedThrough !== null && !isFullIsoInstant(value.observedThrough)) issue(issues, "clock-precision-mismatch", `${path}.observedThrough`, "observedThrough must be an ISO instant or null");
  if (!isRecord(value.clocks)) {
    issue(issues, "clock-set-incomplete", `${path}.clocks`, "clocks must carry exactly the three readings {event, observed, generated}");
  } else {
    checkClosedKeys(value.clocks, CLOCKS_KEYS, `${path}.clocks`, issues);
    for (const basis of CLOCK_BASES) {
      const reading = value.clocks[basis];
      const validated = validateTemporal(reading, `${path}.clocks.${basis}`, issues);
      if (validated && validated.basis !== basis) {
        issue(issues, "clock-basis-mismatch", `${path}.clocks.${basis}.basis`, `the reading stored under ${basis} declares basis=${JSON.stringify(validated.basis)} — a clock may not be relabeled`);
      }
      if (reading === null || reading === undefined) {
        issue(issues, "clock-set-incomplete", `${path}.clocks.${basis}`, `the ${basis} clock is missing (all three clocks are part of the identity)`);
      }
    }
    const observed = value.clocks.observed;
    if (isRecord(observed) && value.observedThrough !== null && observed.at !== value.observedThrough) {
      issue(issues, "observed-through-mismatch", `${path}.clocks.observed.at`, `identity.observedThrough (${JSON.stringify(value.observedThrough)}) must equal the observed clock's instant (${JSON.stringify(observed.at)}) — one cutoff, one value`);
    }
  }
  return value as unknown as ReportIdentity;
}

// ── the report ──────────────────────────────────────────────────────────────────────────────

const REPORT_KEYS = [
  "schema",
  "contractVersion",
  "producerVersion",
  "identity",
  "analysis",
  "selection",
  "coverage",
  "taskSemantics",
  "themes",
  "relations",
  "developments",
  "openItems",
  // Optional: a report produced before the quantitative-claims field existed carries no such key,
  // and one that states no count/membership omits it too (⛔ never an empty array standing in for
  // 「not asked」).
  "quantitativeClaims",
  "comparison",
] as const;
const ANALYSIS_KEYS = ["kind", "synthesis", "modelCalls"] as const;

/** A field a domain report may not carry: domain structure belongs to `relations`/`themes`, not to
 *  a `claims` string array (a claim is prose the registry cannot query or verify). */
const CLAIMS_FIELDS = ["claims", "claimStrings"] as const;

/**
 * Validate a domain-history report.
 *
 * Returns the THREE-STATE result the rest of this repo uses: `ok` with the typed document, or
 * `ok:false` with named issues. ⛔ It never returns an empty document on unreadable input (硬规则
 * 3b) — a caller that ignores `ok` still cannot mistake the failure for an empty report.
 */
export function validateDomainReport(input: unknown): ValidationResult<DomainHistoryReport> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, value: null, issues: [{ code: "not-an-object", path: "", message: "a domain-history report must be a JSON object" }] };
  }
  checkClosedKeys(input, REPORT_KEYS, "", issues);
  for (const claimsField of CLAIMS_FIELDS) {
    if (claimsField in input) {
      const value = input[claimsField];
      if (Array.isArray(value) && value.length > 0) {
        issue(issues, "domain-structure-encoded-in-claims", claimsField, `${claimsField} carries ${value.length} entr(ies) in a DOMAIN report — relations/themes/developments/openItems are first-class and must not be encoded as claim strings`);
      }
    }
  }
  if (input.schema !== DOMAIN_HISTORY_SCHEMA) {
    issue(issues, "schema-mismatch", "schema", `expected ${JSON.stringify(DOMAIN_HISTORY_SCHEMA)} (got ${JSON.stringify(input.schema)})`);
  }
  if (input.contractVersion !== DOMAIN_HISTORY_CONTRACT_VERSION) {
    issue(issues, "contract-version-mismatch", "contractVersion", `expected ${JSON.stringify(DOMAIN_HISTORY_CONTRACT_VERSION)} (got ${JSON.stringify(input.contractVersion)}) — a validator never reads a document under semantics it does not know`);
  }
  if (input.producerVersion !== DOMAIN_HISTORY_PRODUCER_VERSION) {
    issue(issues, "producer-version-mismatch", "producerVersion", `expected ${JSON.stringify(DOMAIN_HISTORY_PRODUCER_VERSION)} (got ${JSON.stringify(input.producerVersion)})`);
  }
  const identity = validateReportIdentity(input.identity, "identity", issues);
  const scope = identity && isNonEmptyString(identity.workspaceScope) ? identity.workspaceScope : null;

  if (!isRecord(input.analysis)) {
    issue(issues, "wrong-type", "analysis", "analysis must be an object {kind, synthesis, modelCalls}");
  } else {
    checkClosedKeys(input.analysis, ANALYSIS_KEYS, "analysis", issues);
    checkClosedEnum(input.analysis.kind, ANALYSIS_KINDS, "analysis-kind-unknown", "analysis.kind", issues);
    checkClosedEnum(input.analysis.synthesis, SYNTHESIS_MODES, "synthesis-mode-unknown", "analysis.synthesis", issues);
    const calls = input.analysis.modelCalls;
    if (typeof calls !== "number" || !Number.isInteger(calls) || calls < 0) {
      issue(issues, "wrong-type", "analysis.modelCalls", "modelCalls must be a non-negative integer");
    } else if ((input.analysis.synthesis === "none") !== (calls === 0)) {
      issue(issues, "synthesis-calls-mismatch", "analysis", `synthesis=${JSON.stringify(input.analysis.synthesis)} with modelCalls=${calls} — 「零模型」 and 「没有模型调用」 must be the same statement`);
    }
  }

  validateCorpusSelection(input.selection, "selection", issues);

  if (!Array.isArray(input.coverage)) {
    issue(issues, "wrong-type", "coverage", "coverage must be an array of per-source readings");
  } else if (input.coverage.length === 0) {
    issue(issues, "coverage-missing", "coverage", "coverage must name every source family that was considered — an empty coverage list claims nothing was considered, which no report may say while carrying readings");
  } else {
    const seenSources = new Set<string>();
    input.coverage.forEach((entry, i) => {
      const coverage = validateSourceCoverage(entry, `coverage[${i}]`, issues);
      if (coverage && typeof coverage.source === "string") {
        if (seenSources.has(coverage.source)) issue(issues, "duplicate-source-coverage", `coverage[${i}].source`, `source ${JSON.stringify(coverage.source)} appears twice — one source has ONE reading in a report`);
        seenSources.add(coverage.source);
      }
    });
  }

  const collections: Record<string, DomainCollection<unknown> | null> = {
    taskSemantics: validateCollection<DomainTaskSemantics>(input.taskSemantics, "taskSemantics", "taskSemantics", issues, (item, itemPath) => validateTaskSemanticsItem(item, itemPath, scope, issues)),
    themes: validateCollection<DomainTheme>(input.themes, "themes", "themes", issues, (item, itemPath) => validateThemeItem(item, itemPath, scope, issues)),
    relations: validateCollection<DomainRelation>(input.relations, "relations", "relations", issues, (item, itemPath) => validateRelationItem(item, itemPath, scope, issues)),
    developments: validateCollection<DomainDevelopment>(input.developments, "developments", "developments", issues, (item, itemPath) => validateDevelopmentItem(item, itemPath, scope, issues)),
    openItems: validateCollection<DomainOpenItem>(input.openItems, "openItems", "openItems", issues, (item, itemPath) => validateOpenItemItem(item, itemPath, scope, issues)),
  };

  // ── THE RENDERED QUANTITATIVE SENTENCES (task
  //    gap-domain-history-structured-quantitative-claims) ──────────────────────────────────────────
  // A LIST OF STRINGS, and ⛔ not a `DomainCollection`: this field is not a reading of a subject (it
  // has no state, no reason and no items-with-a-subject), it is what the report SAYS it counted. The
  // codec refused any `counts`/`scope` entry that disagreed with the frozen material, so the only
  // defect left here is a malformed carrier — which is a shape reading, not a truth reading.
  if ("quantitativeClaims" in input && input.quantitativeClaims !== null && input.quantitativeClaims !== undefined) {
    const claims = input.quantitativeClaims;
    if (!Array.isArray(claims)) {
      issue(issues, "wrong-type", "quantitativeClaims", "quantitativeClaims must be an array of rendered sentences");
    } else {
      claims.forEach((sentence, index) => {
        if (typeof sentence !== "string" || sentence.trim() === "") {
          issue(issues, "wrong-type", `quantitativeClaims[${index}]`, "a quantitative-claim sentence must be a non-empty string");
        }
      });
    }
  }

  if (input.comparison !== null) validateMechanicalComparison(input.comparison, "comparison", issues);

  // ── per-item MODEL authority must agree with the analysis it claims (Plan 2/4) ─────────────
  // A zero-model report cannot contain model-authored payload: the payload's provenance and the
  // analysis block would state two different histories of the same document.
  const modelItems: string[] = [];
  for (const [name, collection] of Object.entries(collections)) {
    if (!collection || !Array.isArray(collection.items)) continue;
    collection.items.forEach((item, i) => {
      if (isRecord(item) && isRecord(item.provenance) && item.provenance.evidenceType === "model") modelItems.push(`${name}.items[${i}]`);
    });
  }
  if (modelItems.length > 0) {
    const calls = isRecord(input.analysis) ? input.analysis.modelCalls : null;
    if (typeof calls !== "number" || calls <= 0) {
      issue(issues, "model-provenance-without-model-calls", "analysis.modelCalls", `${modelItems.length} item(s) carry MODEL provenance (${modelItems.slice(0, 3).join(", ")}${modelItems.length > 3 ? ", …" : ""}) but the analysis declares modelCalls=${JSON.stringify(calls)} — a zero-model report cannot carry model payload`);
    }
  }

  // ── cross-field invariants (a reading cannot be true in one place and false in another) ────
  const coverageEntries = Array.isArray(input.coverage) ? (input.coverage as unknown[]).filter(isRecord) : [];
  const evaluatedSources = coverageEntries.filter((c) => typeof c.state === "string" && (EVALUATED_STATES as readonly string[]).includes(c.state));
  const truncatedSources = coverageEntries.filter((c) => c.state === "truncated");
  // 「这个报告读过东西吗」 is about EVALUATED readings only: an `unimported`/`absent` collection is
  // not a reading, so a report that only says 「尚未接入」 is not required to invent a cutoff.
  const anyCollected = evaluatedSources.length > 0 || truncatedSources.length > 0 ||
    Object.values(collections).some((collection) =>
      collection !== null && ((EVALUATED_STATES as readonly string[]).includes(collection.state) || collection.state === "truncated"));
  const openItemsCollection = collections.openItems;
  const openCount = openItemsCollection && Array.isArray(openItemsCollection.items)
    ? openItemsCollection.items.filter((item) => isRecord(item) && item.closedAt === null).length
    : 0;

  if (identity) {
    if ((anyCollected || openCount > 0) && identity.observedThrough === null) {
      issue(issues, "observed-through-missing", "identity.observedThrough", "this report took at least one reading, so it MUST name the instant it was entitled to read to (without a cutoff the reading cannot be re-read later)");
    }
    if (isSha256Hex(identity.reportHash) && isSha256Hex(identity.sourceHash)) {
      const recomputed = computeReportHash(input as unknown as DomainHistoryReport);
      if (recomputed !== identity.reportHash) {
        issue(issues, "report-hash-mismatch", "identity.reportHash", `reportHash ${identity.reportHash} does not cover these bytes (recomputed ${recomputed}) — a report is content-addressed by ITS OWN content`);
      }
      const expectedId = domainReportIdFor(identity.reportHash);
      if (identity.reportId !== expectedId) {
        issue(issues, "report-id-mismatch", "identity.reportId", `reportId ${JSON.stringify(identity.reportId)} is not the content address of reportHash (expected ${JSON.stringify(expectedId)})`);
      }
    }
  }

  // Every source an evidence locator names must have a coverage entry: an evidence reference to a
  // source the report never assessed would be a citation into unmeasured territory. And a source the
  // report read as `absent` has no bytes to cite at all (`absent` ⇔ nothing is there), so citing it
  // is a self-contradiction, named.
  const coverageStateBySource = new Map<string, string>();
  for (const entry of coverageEntries) {
    if (typeof entry.source === "string" && typeof entry.state === "string") coverageStateBySource.set(entry.source, entry.state);
  }
  const referenced: Array<{ source: string; path: string }> = [];
  for (const [name, collection] of Object.entries(collections)) {
    if (!collection || !Array.isArray(collection.items)) continue;
    collection.items.forEach((item, i) => {
      if (!isRecord(item) || !Array.isArray(item.evidence)) return;
      item.evidence.forEach((ref, j) => {
        if (!isRecord(ref) || !isRecord(ref.locator) || typeof ref.locator.source !== "string") return;
        referenced.push({ source: ref.locator.source, path: `${name}.items[${i}].evidence[${j}].locator.source` });
      });
    });
  }
  for (const ref of referenced) {
    const citedState = coverageStateBySource.get(ref.source);
    if (!coverageStateBySource.has(ref.source)) {
      issue(issues, "coverage-missing-for-source", ref.path, `evidence cites source ${JSON.stringify(ref.source)} but coverage has no entry for it — a citation must sit inside an assessed source`);
    } else if (citedState === "absent") {
      issue(issues, "evidence-cites-absent-source", ref.path, `evidence cites source ${JSON.stringify(ref.source)} whose coverage reads \`absent\` — a source that is not there has no bytes to cite`);
    } else if (typeof citedState === "string" && (UNEVALUATED_STATES as readonly string[]).includes(citedState)) {
      issue(issues, "evidence-cites-unread-source", ref.path, `evidence cites source ${JSON.stringify(ref.source)} whose coverage reads ${JSON.stringify(citedState)} — a source that was never READ (${citedState}) has no bytes to cite; only evaluated or truncated readings carry bytes`);
    }
  }

  if (issues.length > 0) return { ok: false, value: null, issues };
  return { ok: true, value: input as unknown as DomainHistoryReport, issues: [] };
}

/** Parse + validate a report from JSON text. A parse failure and a validation failure are named
 *  differently (`parse-error` vs the validator's own codes) — 「读不懂」 is not 「不合格」. */
export function parseDomainReport(text: string): ValidationResult<DomainHistoryReport> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return { ok: false, value: null, issues: [{ code: "parse-error", path: "", message: `not JSON: ${(err as Error).message}` }] };
  }
  return validateDomainReport(parsed);
}

/** The canonical bytes a report is spelled as. Two documents are the same report iff these agree. */
export function canonicalDomainReport(report: DomainHistoryReport): string {
  return canonicalJson(report);
}

// ── cursors ────────────────────────────────────────────────────────────────────────────────

const CURSOR_KEYS = ["schema", "workspaceScope", "analysisId", "reportHash", "querySnapshot", "position"] as const;

/** Issue a paging cursor for `querySnapshot` (the caller's own query-shape + page identity). The
 *  cursor carries the REPORT HASH, so paging across a different report is refused by name. */
export function issueCursor(
  report: Pick<DomainHistoryReport, "identity">,
  options: { querySnapshot: string; position: string },
): DomainCursor {
  return {
    schema: DOMAIN_HISTORY_CURSOR_SCHEMA,
    workspaceScope: report.identity.workspaceScope,
    analysisId: report.identity.analysisId,
    reportHash: report.identity.reportHash,
    querySnapshot: options.querySnapshot,
    position: options.position,
  };
}

/** Verify a cursor against the report it claims to page. Every mismatch is NAMED — a reader can
 *  tell 「another workspace」 from 「another report of the same workspace」. */
export function verifyCursor(
  report: Pick<DomainHistoryReport, "identity">,
  cursor: unknown,
): { state: CursorState; reason: string | null; cursor: DomainCursor | null } {
  if (!isRecord(cursor)) return { state: "malformed", reason: "a cursor must be an object", cursor: null };
  const issues: ValidationIssue[] = [];
  checkClosedKeys(cursor, CURSOR_KEYS, "", issues);
  if (cursor.schema !== DOMAIN_HISTORY_CURSOR_SCHEMA) issue(issues, "cursor-schema-mismatch", "schema", `expected ${JSON.stringify(DOMAIN_HISTORY_CURSOR_SCHEMA)}`);
  for (const key of ["workspaceScope", "analysisId", "querySnapshot", "position"] as const) {
    if (!isNonEmptyString(cursor[key])) issue(issues, "cursor-field-missing", key, `${key} must be a non-empty string`);
  }
  if (!isSha256Hex(cursor.reportHash)) issue(issues, "cursor-field-missing", "reportHash", "reportHash must be 64 lowercase hex characters");
  if (issues.length > 0) return { state: "malformed", reason: issues.map((i) => `${i.code}: ${i.message}`).join("; "), cursor: null };
  const typed = cursor as unknown as DomainCursor;
  if (typed.workspaceScope !== report.identity.workspaceScope) {
    return { state: "cross-scope", reason: `cursor scope ${typed.workspaceScope} != report scope ${report.identity.workspaceScope}`, cursor: typed };
  }
  if (typed.analysisId !== report.identity.analysisId) {
    return { state: "foreign-analysis", reason: `cursor analysisId ${typed.analysisId} != report analysisId ${report.identity.analysisId}`, cursor: typed };
  }
  if (typed.reportHash !== report.identity.reportHash) {
    return { state: "foreign-report", reason: `cursor reportHash ${typed.reportHash} != report reportHash ${report.identity.reportHash}`, cursor: typed };
  }
  return { state: "ok", reason: null, cursor: typed };
}

/** A cursor is bound to the query snapshot it was issued for. Paging the SAME report with a
 *  DIFFERENT query shape is refused (`foreign-query`) rather than silently re-interpreted. */
export function verifyCursorQuery(cursor: DomainCursor, querySnapshot: string): { state: CursorState; reason: string | null } {
  if (cursor.querySnapshot !== querySnapshot) {
    return { state: "foreign-query", reason: `cursor querySnapshot ${cursor.querySnapshot} != requested ${querySnapshot}` };
  }
  return { state: "ok", reason: null };
}

// ── capabilities document ──────────────────────────────────────────────────────────────────

const CAPABILITY_KEYS = ["schema", "command", "contractVersion", "producerVersion", "evaluated", "defaultKind", "requestedKind", "kinds", "contract", "sideEffects"] as const;
const CAPABILITY_KIND_KEYS = ["kind", "schema", "isDefault", "state", "registrationId", "operations", "sources"] as const;
const CAPABILITY_OPERATION_KEYS = ["operation", "state", "note"] as const;
const CAPABILITY_SOURCE_KEYS = ["source", "state", "registrationId", "note"] as const;
const CAPABILITY_CONTRACT_KEYS = [
  "reportSchema",
  "contractVersion",
  "sourceKinds",
  "sourceStates",
  "evidenceTypes",
  "fieldAuthorities",
  "clockBases",
  "clockPrecisions",
  "relationDirections",
  "selectionModes",
  "collections",
  "comparisonStates",
  "cursorStates",
] as const;
const SIDE_EFFECT_KEYS = ["modelCalls", "runWrites", "latestWrites"] as const;
const OPERATION_STATES = ["implemented", "planned", "unsupported"] as const;

export function validateCapabilitiesDocument(input: unknown): ValidationResult<CapabilityDocument> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, value: null, issues: [{ code: "not-an-object", path: "", message: "a capability document must be a JSON object" }] };
  }
  checkClosedKeys(input, CAPABILITY_KEYS, "", issues);
  if (input.schema !== DOMAIN_HISTORY_CAPABILITIES_SCHEMA) issue(issues, "schema-mismatch", "schema", `expected ${JSON.stringify(DOMAIN_HISTORY_CAPABILITIES_SCHEMA)}`);
  if (input.command !== "report capabilities") issue(issues, "schema-mismatch", "command", "expected command=\"report capabilities\"");
  if (input.contractVersion !== DOMAIN_HISTORY_CONTRACT_VERSION) issue(issues, "contract-version-mismatch", "contractVersion", `expected ${JSON.stringify(DOMAIN_HISTORY_CONTRACT_VERSION)}`);
  if (input.evaluated !== true) issue(issues, "capability-not-evaluated", "evaluated", "a published capability document is an EVALUATED reading (a not-evaluated probe must fail loudly instead)");
  checkClosedEnum(input.defaultKind, ANALYSIS_KINDS, "analysis-kind-unknown", "defaultKind", issues);
  if (!Array.isArray(input.kinds) || input.kinds.length === 0) {
    issue(issues, "capability-kinds-missing", "kinds", "at least one kind must be advertised");
  } else {
    const seen = new Set<string>();
    input.kinds.forEach((entry, i) => {
      const kindPath = `kinds[${i}]`;
      if (!isRecord(entry)) {
        issue(issues, "wrong-type", kindPath, "a kind must be an object");
        return;
      }
      checkClosedKeys(entry, CAPABILITY_KIND_KEYS, kindPath, issues);
      checkClosedEnum(entry.kind, ANALYSIS_KINDS, "analysis-kind-unknown", `${kindPath}.kind`, issues);
      if (typeof entry.kind === "string") {
        if (seen.has(entry.kind)) issue(issues, "duplicate-kind", `${kindPath}.kind`, `kind ${JSON.stringify(entry.kind)} advertised twice`);
        seen.add(entry.kind);
        if ((entry.kind === input.defaultKind) !== (entry.isDefault === true)) {
          issue(issues, "capability-default-mismatch", `${kindPath}.isDefault`, `isDefault must be true exactly for defaultKind ${JSON.stringify(input.defaultKind)}`);
        }
      }
      checkClosedEnum(entry.state, OPERATION_STATES, "capability-state-unknown", `${kindPath}.state`, issues);
      if (!isNonEmptyString(entry.schema)) issue(issues, "missing-field", `${kindPath}.schema`, "schema is required");
      if (!Array.isArray(entry.operations) || entry.operations.length === 0) {
        issue(issues, "capability-operations-missing", `${kindPath}.operations`, "a kind advertises at least one operation");
      } else {
        entry.operations.forEach((operation, j) => {
          const operationPath = `${kindPath}.operations[${j}]`;
          if (!isRecord(operation)) {
            issue(issues, "wrong-type", operationPath, "an operation must be an object");
            return;
          }
          checkClosedKeys(operation, CAPABILITY_OPERATION_KEYS, operationPath, issues);
          if (!isNonEmptyString(operation.operation)) issue(issues, "missing-field", `${operationPath}.operation`, "operation is required");
          checkClosedEnum(operation.state, OPERATION_STATES, "capability-state-unknown", `${operationPath}.state`, issues);
          if (!isNonEmptyString(operation.note)) issue(issues, "missing-field", `${operationPath}.note`, "every advertised operation states what it means (an unannotated state is a claim without a reading)");
        });
        if (entry.state === "implemented" && !entry.operations.some((operation) => isRecord(operation) && operation.state === "implemented")) {
          issue(issues, "capability-state-mismatch", `${kindPath}.state`, "a kind whose every operation is planned/unsupported cannot be advertised as implemented");
        }
        if (entry.state === "unsupported" && entry.operations.some((operation) => isRecord(operation) && operation.state === "implemented")) {
          issue(issues, "capability-state-mismatch", `${kindPath}.state`, "a kind with an implemented operation cannot be advertised as unsupported");
        }
      }
      if (!Array.isArray(entry.sources)) {
        issue(issues, "wrong-type", `${kindPath}.sources`, "sources must be an array");
      } else {
        entry.sources.forEach((source, j) => {
          const sourcePath = `${kindPath}.sources[${j}]`;
          if (!isRecord(source)) {
            issue(issues, "wrong-type", sourcePath, "a source entry must be an object");
            return;
          }
          checkClosedKeys(source, CAPABILITY_SOURCE_KEYS, sourcePath, issues);
          checkClosedEnum(source.source, SOURCE_KINDS, "unknown-source", `${sourcePath}.source`, issues);
          checkClosedEnum(source.state, SOURCE_STATES, "source-state-unknown", `${sourcePath}.state`, issues);
          if (!isNonEmptyString(source.note)) issue(issues, "missing-field", `${sourcePath}.note`, "every advertised source states what it can produce");
          // A source advertised as evaluated must have a REGISTRATION to point at: the capability
          // document is derived from the registry, so an implemented source with no registration is
          // an advertisement, not a capability.
          const evaluated = typeof source.state === "string" && (EVALUATED_STATES as readonly string[]).includes(source.state);
          if (evaluated && typeof source.registrationId !== "string") {
            issue(issues, "capability-source-unregistered", `${sourcePath}.registrationId`, `source ${JSON.stringify(source.source)} is advertised as ${source.state} with no registrationId — an implemented collector must be the registered one, never a hardcoded claim`);
          }
        });
      }
    });
    const defaultAdvertised = isRecord(input.kinds[0]) ? (input.kinds[0] as Record<string, unknown>).kind === input.defaultKind : false;
    if (!defaultAdvertised) issue(issues, "capability-default-mismatch", "kinds[0]", `kinds[0] must be the default kind ${JSON.stringify(input.defaultKind)} — the legacy claims kind leads the document`);
  }
  if (input.requestedKind !== null) {
    checkClosedEnum(input.requestedKind, ANALYSIS_KINDS, "analysis-kind-unknown", "requestedKind", issues);
    const advertised = Array.isArray(input.kinds) ? input.kinds.some((entry) => isRecord(entry) && entry.kind === input.requestedKind) : false;
    if (typeof input.requestedKind === "string" && (ANALYSIS_KINDS as readonly string[]).includes(input.requestedKind) && !advertised) {
      issue(issues, "capability-requested-kind-not-advertised", "requestedKind", `the addressed kind ${JSON.stringify(input.requestedKind)} is not among the advertised kinds — an addressed probe must report a kind it actually lists`);
    }
  }
  if (!isRecord(input.contract)) {
    issue(issues, "wrong-type", "contract", "the contract block must be an object");
  } else {
    checkClosedKeys(input.contract, CAPABILITY_CONTRACT_KEYS, "contract", issues);
    for (const listKey of ["sourceKinds", "sourceStates", "evidenceTypes", "fieldAuthorities", "clockBases", "clockPrecisions", "relationDirections", "selectionModes", "collections", "comparisonStates", "cursorStates"] as const) {
      const value = input.contract[listKey];
      if (!Array.isArray(value) || value.length === 0 || value.some((v) => typeof v !== "string")) {
        issue(issues, "wrong-type", `contract.${listKey}`, `contract.${listKey} must be a non-empty string array (read from the contract module, ⛔ not retyped)`);
      }
    }
    if (input.contract.reportSchema !== DOMAIN_HISTORY_SCHEMA) issue(issues, "schema-mismatch", "contract.reportSchema", `expected ${JSON.stringify(DOMAIN_HISTORY_SCHEMA)}`);
    if (input.contract.contractVersion !== DOMAIN_HISTORY_CONTRACT_VERSION) issue(issues, "contract-version-mismatch", "contract.contractVersion", `expected ${JSON.stringify(DOMAIN_HISTORY_CONTRACT_VERSION)}`);
  }
  if (!isRecord(input.sideEffects)) {
    issue(issues, "wrong-type", "sideEffects", "sideEffects must be an object");
  } else {
    checkClosedKeys(input.sideEffects, SIDE_EFFECT_KEYS, "sideEffects", issues);
    for (const key of SIDE_EFFECT_KEYS) {
      const value = input.sideEffects[key];
      if (value !== "none") issue(issues, "side-effect-declared", `sideEffects.${key}`, `${key} must be "none" — the capability probe initializes no run, moves no latest pointer and calls no model`);
    }
  }
  if (issues.length > 0) return { ok: false, value: null, issues };
  return { ok: true, value: input as unknown as CapabilityDocument, issues: [] };
}

// ── the committed fixture bundle ───────────────────────────────────────────────────────────

/** One fixture case: a document plus what the SHIPPING validator must say about it. */
export interface FixtureCase {
  description: string;
  /** What the case's `document` is: a domain report, a capability document, or a
   *  `{report, cursor}` pair whose CURSOR verification outcome is the reading. */
  target: "report" | "capabilities" | "cursor";
  /** `valid` ⇔ the shipping validator must accept the document; `invalid` ⇔ it must refuse it
   *  with EXACTLY `errorCode` (a case that only says 「invalid」 cannot fail when the validator
   *  refuses for the wrong reason); `state` ⇔ a cursor verification must return `expectedState`. */
  expect: "valid" | "invalid" | "state";
  errorCode: string | null;
  expectedState: string | null;
  /** The case's input. For `target: "cursor"` it is `{reportRef | report, cursor, querySnapshot}`
   *  (`reportRef` names a report case — the pointer is resolved by the SHIPPING materializer, and a
   *  dangling ref is a named refusal, ⛔ not a silently skipped case). */
  document: unknown;
}

export interface ContractFixtureBundle {
  schema: typeof DOMAIN_HISTORY_FIXTURE_SCHEMA;
  contractVersion: string;
  producerVersion: string;
  /** Provenance of the committed sample: where the shapes came from, and that identifiers are
   *  de-identified when a replay of a real workspace was used. */
  provenance: { source: string; deidentified: boolean; notes: string };
  cases: Record<string, FixtureCase>;
}

const FIXTURE_KEYS = ["schema", "contractVersion", "producerVersion", "provenance", "cases"] as const;
const FIXTURE_CASE_KEYS = ["description", "target", "expect", "errorCode", "expectedState", "document"] as const;
const PROVENANCE_KEYS = ["source", "deidentified", "notes"] as const;

export function validateContractFixture(input: unknown): ValidationResult<ContractFixtureBundle> {
  const issues: ValidationIssue[] = [];
  if (!isRecord(input)) {
    return { ok: false, value: null, issues: [{ code: "not-an-object", path: "", message: "a fixture bundle must be a JSON object" }] };
  }
  checkClosedKeys(input, FIXTURE_KEYS, "", issues);
  if (input.schema !== DOMAIN_HISTORY_FIXTURE_SCHEMA) issue(issues, "schema-mismatch", "schema", `expected ${JSON.stringify(DOMAIN_HISTORY_FIXTURE_SCHEMA)}`);
  if (input.contractVersion !== DOMAIN_HISTORY_CONTRACT_VERSION) issue(issues, "contract-version-mismatch", "contractVersion", "the fixture must be written against the shipping contract version");
  if (input.producerVersion !== DOMAIN_HISTORY_PRODUCER_VERSION) issue(issues, "producer-version-mismatch", "producerVersion", "the fixture must name the shipping producer version");
  if (!isRecord(input.provenance)) {
    issue(issues, "wrong-type", "provenance", "provenance is required (a committed sample names where it came from and whether it was de-identified)");
  } else {
    checkClosedKeys(input.provenance, PROVENANCE_KEYS, "provenance", issues);
    if (!isNonEmptyString(input.provenance.source)) issue(issues, "missing-field", "provenance.source", "source is required");
    if (typeof input.provenance.deidentified !== "boolean") issue(issues, "wrong-type", "provenance.deidentified", "deidentified must be a boolean");
    if (!isNonEmptyString(input.provenance.notes)) issue(issues, "missing-field", "provenance.notes", "notes is required");
  }
  if (!isRecord(input.cases) || Object.keys(input.cases).length === 0) {
    issue(issues, "fixture-cases-missing", "cases", "the bundle carries at least one named case");
  } else {
    for (const [name, rawCase] of Object.entries(input.cases)) {
      const casePath = `cases.${name}`;
      if (!isRecord(rawCase)) {
        issue(issues, "wrong-type", casePath, "a case must be an object");
        continue;
      }
      checkClosedKeys(rawCase, FIXTURE_CASE_KEYS, casePath, issues);
      if (!isNonEmptyString(rawCase.description)) issue(issues, "missing-field", `${casePath}.description`, "description is required");
      checkClosedEnum(rawCase.target, ["report", "capabilities", "cursor"], "fixture-target-unknown", `${casePath}.target`, issues);
      checkClosedEnum(rawCase.expect, ["valid", "invalid", "state"], "fixture-expectation-unknown", `${casePath}.expect`, issues);
      if (rawCase.expect === "invalid") {
        if (!isNonEmptyString(rawCase.errorCode)) issue(issues, "fixture-error-code-missing", `${casePath}.errorCode`, "an invalid case MUST name the error code it expects — otherwise the case passes on any refusal");
      } else if (rawCase.errorCode !== null) {
        issue(issues, "fixture-error-code-unexpected", `${casePath}.errorCode`, "a non-invalid case carries errorCode=null");
      }
      if (rawCase.expect === "state") {
        if (!isNonEmptyString(rawCase.expectedState)) issue(issues, "fixture-expected-state-missing", `${casePath}.expectedState`, "a state case names the cursor verification outcome it expects");
        if (rawCase.target !== "cursor") issue(issues, "fixture-target-mismatch", `${casePath}.target`, "only a cursor case may expect a verification STATE");
      } else if (rawCase.expectedState !== null) {
        issue(issues, "fixture-expected-state-unexpected", `${casePath}.expectedState`, "only a state case carries expectedState");
      }
      if (rawCase.document === undefined) issue(issues, "missing-field", `${casePath}.document`, "document is required");
      if (rawCase.target === "cursor" && rawCase.document !== undefined) {
        const document = rawCase.document;
        if (!isRecord(document)) issue(issues, "wrong-type", `${casePath}.document`, "a cursor case's document must be an object");
        else {
          checkClosedKeys(document, ["report", "reportRef", "cursor", "querySnapshot"], `${casePath}.document`, issues);
          const hasReport = document.report !== undefined;
          const hasRef = document.reportRef !== undefined;
          if (hasReport === hasRef) issue(issues, "fixture-cursor-document-invalid", `${casePath}.document`, "a cursor case names EXACTLY ONE of report (inline) or reportRef (a report case's name)");
          if (!isNonEmptyString(document.querySnapshot)) issue(issues, "fixture-cursor-document-invalid", `${casePath}.document.querySnapshot`, "querySnapshot must be a non-empty string");
          if (document.cursor === undefined) issue(issues, "missing-field", `${casePath}.document.cursor`, "cursor is required");
        }
      }
    }
  }
  if (issues.length > 0) return { ok: false, value: null, issues };
  return { ok: true, value: input as unknown as ContractFixtureBundle, issues: [] };
}

// ── readable contract description (for help / capabilities / docs parity) ──────────────────

/** The contract's machine-readable surface. ONE declaration — the capability document and the
 *  reference doc both read it, so neither can advertise a vocabulary the validator does not have. */
export function describeDomainContract(): CapabilityDocument["contract"] {
  return {
    reportSchema: DOMAIN_HISTORY_SCHEMA,
    contractVersion: DOMAIN_HISTORY_CONTRACT_VERSION,
    sourceKinds: SOURCE_KINDS,
    sourceStates: SOURCE_STATES,
    evidenceTypes: EVIDENCE_TYPES,
    fieldAuthorities: FIELD_AUTHORITIES,
    clockBases: CLOCK_BASES,
    clockPrecisions: CLOCK_PRECISIONS,
    relationDirections: RELATION_DIRECTIONS,
    selectionModes: SELECTION_MODES,
    collections: DOMAIN_COLLECTIONS,
    comparisonStates: COMPARISON_STATES,
    cursorStates: CURSOR_STATES,
  };
}

/** Build the content-addressed identity of a document a producer just assembled. */
export function sealReportIdentity(
  report: Omit<DomainHistoryReport, "identity"> & { identity: Omit<ReportIdentity, "reportId" | "reportHash"> },
): DomainHistoryReport {
  const hash = computeReportHash(report as any);
  return {
    ...(report as any),
    identity: { ...report.identity, reportHash: hash, reportId: domainReportIdFor(hash) },
  } as DomainHistoryReport;
}

// ── evaluating one committed fixture case through the SHIPPING code ────────────────────────
// The check script and the test file BOTH call this ONE evaluator (硬规则 5b): a second copy of
// 「what does this case expect」 would drift from the fixture's own declarations the first time an
// expectation changed, and then two judges would disagree about the same committed sample.

export interface FixtureCaseEvaluation {
  name: string;
  target: FixtureCase["target"];
  expect: FixtureCase["expect"];
  /** true ⇔ the shipping code produced EXACTLY the declared reading for this case. */
  pass: boolean;
  /** Every validation code the shipping validator emitted (empty for a valid case). */
  codes: string[];
  /** The cursor verification outcome, for `target: "cursor"` (null otherwise). */
  cursorState: string | null;
  /** sha256 of the case's canonical input — the value the `absent` vs `evaluated-zero` contrast
   *  compares, so 「两份不同的文件」 is measured, not asserted. */
  documentHash: string;
  reason: string | null;
}

export type FixtureEvaluation =
  | { ok: true; evaluation: FixtureCaseEvaluation }
  | { ok: false; code: "fixture-case-missing" | "fixture-report-ref-missing" | "fixture-report-ref-unresolved" | "fixture-cursor-document-invalid"; reason: string };

export function evaluateFixtureCase(bundle: ContractFixtureBundle, name: string): FixtureEvaluation {
  const fixtureCase = bundle.cases[name];
  if (!fixtureCase) return { ok: false, code: "fixture-case-missing", reason: `the bundle has no case named ${JSON.stringify(name)} — a named case cannot be silently absent` };
  const declaration = { name, target: fixtureCase.target, expect: fixtureCase.expect };
  const passWith = (pass: boolean, codes: string[], cursorState: string | null, documentHash: string, reason: string | null): FixtureEvaluation => ({
    ok: true,
    evaluation: { ...declaration, pass, codes, cursorState, documentHash, reason },
  });

  if (fixtureCase.target === "report") {
    const result = validateDomainReport(fixtureCase.document);
    const codes = result.ok ? [] : result.issues.map((i) => i.code);
    const hash = sha256Hex(canonicalJson(fixtureCase.document));
    if (fixtureCase.expect === "valid") return passWith(result.ok, codes, null, hash, result.ok ? null : codes.join(","));
    if (fixtureCase.expect === "invalid") {
      const hit = result.ok ? false : codes.includes(String(fixtureCase.errorCode));
      return passWith(hit, codes, null, hash, hit ? null : `expected error ${JSON.stringify(fixtureCase.errorCode)}; got ${JSON.stringify(codes)}`);
    }
    return passWith(false, codes, null, hash, "a report case cannot expect a cursor state");
  }

  if (fixtureCase.target === "capabilities") {
    const result = validateCapabilitiesDocument(fixtureCase.document);
    const codes = result.ok ? [] : result.issues.map((i) => i.code);
    const hash = sha256Hex(canonicalJson(fixtureCase.document));
    if (fixtureCase.expect === "valid") return passWith(result.ok, codes, null, hash, result.ok ? null : codes.join(","));
    if (fixtureCase.expect === "invalid") {
      const hit = result.ok ? false : codes.includes(String(fixtureCase.errorCode));
      return passWith(hit, codes, null, hash, hit ? null : `expected error ${JSON.stringify(fixtureCase.errorCode)}; got ${JSON.stringify(codes)}`);
    }
    return passWith(false, codes, null, hash, "a capabilities case cannot expect a cursor state");
  }

  // ── cursor ────────────────────────────────────────────────────────────────────────────────
  const doc = fixtureCase.document;
  if (!isRecord(doc)) return { ok: false, code: "fixture-cursor-document-invalid", reason: "a cursor case's document must be an object {reportRef|report, cursor, querySnapshot}" };
  let report = doc.report;
  if (doc.reportRef !== undefined) {
    if (typeof doc.reportRef !== "string") return { ok: false, code: "fixture-report-ref-missing", reason: "reportRef must be a case name" };
    const refCase = bundle.cases[doc.reportRef];
    if (!refCase) return { ok: false, code: "fixture-report-ref-unresolved", reason: `reportRef ${JSON.stringify(doc.reportRef)} names no case` };
    if (refCase.target !== "report") return { ok: false, code: "fixture-report-ref-unresolved", reason: `reportRef ${JSON.stringify(doc.reportRef)} names a ${refCase.target} case, not a report` };
    report = refCase.document;
  }
  const reportValidated = validateDomainReport(report);
  if (!reportValidated.ok) {
    return { ok: false, code: "fixture-cursor-document-invalid", reason: `the cursor case's report is not a valid domain report: ${reportValidated.issues.map((i) => i.code).join(",")}` };
  }
  if (typeof doc.querySnapshot !== "string" || doc.querySnapshot === "") {
    return { ok: false, code: "fixture-cursor-document-invalid", reason: "querySnapshot must be a non-empty string" };
  }
  const verified = verifyCursor(reportValidated.value, doc.cursor);
  const queryChecked = verified.cursor ? verifyCursorQuery(verified.cursor, doc.querySnapshot) : { state: "malformed" as CursorState, reason: "cursor could not be parsed" };
  const state = verified.state === "ok" ? queryChecked.state : verified.state;
  const hash = sha256Hex(canonicalJson(doc.cursor));
  if (fixtureCase.expect === "valid") {
    return passWith(state === "ok", state === "ok" ? [] : [state], state, hash, state === "ok" ? null : `expected ok, got ${state}: ${verified.reason ?? queryChecked.reason ?? ""}`);
  }
  if (fixtureCase.expect === "state") {
    const hit = state === fixtureCase.expectedState;
    return passWith(hit, [state], state, hash, hit ? null : `expected ${JSON.stringify(fixtureCase.expectedState)}, got ${state}`);
  }
  return passWith(false, [state], state, hash, "a cursor case must expect `valid` or a named `state`");
}
