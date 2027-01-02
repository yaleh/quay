// domain-history/query.ts — THE SNAPSHOT-BOUND PUBLIC QUERY + FROZEN-EVIDENCE SURFACE
// (GOAL-932 / AC-1107; task gap-domain-history-public-query-evidence).
//
// ── WHAT THIS FILE IS ─────────────────────────────────────────────────────────────────────────
// The read half of a published domain report: typed QUERIES over ONE immutable report document
// (task / theme / member / relation / development / open-item / fact / evidence), paged by a
// cursor that BINDS the report's bytes and the caller's own normalized query, and an EVIDENCE
// reader that returns the FROZEN raw source text with its hashes re-verified.
//
// Every reading here is a PURE function of (report, frozen source, query). ⛔ No store is read, no
// task file is opened, no model is called, nothing is written: 「查的是一份已经定稿的报告」 is a
// structural property of this module, not a promise in prose. The one place a caller could smuggle
// a LIVE reading in — the frozen source — is bound to the report by
// `report/report-readings.ts#readBoundDomainReport`, which re-derives the report's own
// `identity.sourceHash` from the snapshot before handing it over (`frozen-source-mismatch`).
//
// ── THE THREE STATE COLLAPSES THIS FILE REFUSES (硬规则 3) ────────────────────────────────────
//  1. `evaluated-zero` (「采集了，零条」) vs `not-evaluated` (「没采集」/「不支持」) — a collection
//     the report carries as `unimported`/`absent`/`read-failed`/`unsupported`/`rotation` has NO
//     count. Its page says `state:"not-evaluated"`, `total:null` and names the source's own word;
//     ⛔ it never reads `total:0, items:[]`, which is exactly the shape an empty corpus has.
//  2. `truncated` — the report kept what it read and counted the rest. The page keeps those items
//     and says `totalBasis:"lower-bound"`, so its `total` can never be read as the corpus size.
//  3. evidence `not-evaluated` (no frozen bytes) vs `verified` vs `refused` (bad bytes / an unsafe
//     locator / an unknown id) — a read that could not be taken is never a green read.
//
// ── CURSOR IDENTITY (Plan 2) ──────────────────────────────────────────────────────────────────
// Two independent checks, both named, and they are NOT the same check:
//   · `verifyCursor` / `verifyCursorQuery` (contract.ts) decide whether the cursor BELONGS to this
//     report and this query shape — cross-scope / foreign-analysis / foreign-report / foreign-query
//     / malformed.
//   · this module decides whether the cursor's POSITION still resolves inside the selection —
//     `position-drift`. A cursor that verifies but whose anchor item is gone is refused BY NAME
//     rather than silently restarted at page 0 (a silent restart would make an incomplete
//     enumeration indistinguishable from a complete one).
//
// ── WHAT THIS FILE DELIBERATELY DOES NOT DO ────────────────────────────────────────────────────
//  · ⛔ It never paginates by OFFSET alone: a page's continuation is the KEY of its last item, so
//    an insertion/removal between pages shifts nothing silently.
//  · ⛔ It never hides an unknown filter key (a typo would otherwise read as 「0 条」) and never
//    treats a non-integer page size as the default.
//  · ⛔ It never packs the corpus: the page size is bounded, but the SELECTION is not — `total`
//    states the size of the selection the caller asked for.

import { sha256Hex } from "../../kernel/sha256.ts";
import {
  canonicalJson,
  issueCursor,
  locatorRefProblem,
  verifyCursor,
  verifyCursorQuery,
  type CursorState,
  type DomainCollection,
  type DomainHistoryReport,
  type EvidenceRef,
  type EvidenceSpan,
  type SourceState,
} from "./contract.ts";
import type { DomainFact, DomainFactsBundle } from "./facts.ts";

// ── the surface's versioned ids ─────────────────────────────────────────────────────────────

export const DOMAIN_QUERY_SCHEMA = "quay-domain-history-query/v1";
export const DOMAIN_QUERY_PAGE_SCHEMA = "quay-domain-history-query-page/v1";
export const DOMAIN_EVIDENCE_SCHEMA = "quay-domain-history-evidence/v1";

/** The eight queryable families. `member` is a projection of `themes`, `evidence` an index over
 *  every item's evidence refs, `fact` the frozen fact bundle. All eight read ONE report + its
 *  frozen input — ⛔ none of them re-reads the worktree. */
export const QUERY_KINDS = [
  "task",
  "theme",
  "member",
  "relation",
  "development",
  "open-item",
  "fact",
  "evidence",
] as const;
export type QueryKind = (typeof QUERY_KINDS)[number];

/** `source` keeps the report's own frozen order (a reading of THAT document); `key` sorts by the
 *  item's stable key so two reads of the same report agree even if a producer reorders. */
export const QUERY_ORDERS = ["source", "key"] as const;
export type QueryOrder = (typeof QUERY_ORDERS)[number];

/** The query-level state: THREE values, one per shape a page can have. */
export const QUERY_STATES = ["evaluated", "truncated", "not-evaluated"] as const;
export type QueryState = (typeof QUERY_STATES)[number];

export const DEFAULT_QUERY_PAGE_SIZE = 25;
export const MAX_QUERY_PAGE_SIZE = 200;

/** The filter keys each kind accepts. A key outside its kind's list is a NAMED refusal — an
 *  ignored typo would be indistinguishable from 「this report holds none」. */
export const QUERY_FILTER_KEYS: Record<QueryKind, readonly string[]> = {
  task: ["taskId", "status", "label", "slot", "shape"],
  theme: ["themeId", "label", "subjectId"],
  member: ["themeId", "label", "subjectId"],
  relation: ["relationId", "kind", "direction", "fromId", "toId"],
  development: ["developmentId", "subjectId", "field", "change"],
  "open-item": ["openItemId", "subjectId", "kind", "status", "closed"],
  fact: ["factId", "source", "taskId"],
  evidence: ["evidenceId", "source", "ref", "taskId"],
};

const UNEVALUATED = new Set<string>(["absent", "unsupported", "unimported", "read-failed", "rotation"]);

export const QUERY_REFUSAL_CODES = [
  "unknown-query-kind",
  "unknown-filter",
  "unknown-order",
  "filter-value-invalid",
  "page-size-invalid",
  "cursor-malformed",
  "cursor-rejected",
  "position-drift",
] as const;
export type QueryRefusalCode = (typeof QUERY_REFUSAL_CODES)[number];

export interface QueryRefusal {
  ok: false;
  code: QueryRefusalCode;
  reason: string;
  /** The values this surface does accept — a refusal always says what would have worked. */
  supported: readonly string[];
}

// ── the normalized query (what a cursor is bound to) ────────────────────────────────────────

/** ⛔ NOT the same contract as `semantic/graph/history-query.ts`'s `GraphHistoryQuery` (that one is
 *  the graph history window `{asOf, from, to, clock, themeId, …}`; this one is a normalized
 *  domain-history query pinned to a cursor). The `Graph` prefix there names the owner. */
export interface NormalizedQuery {
  schema: typeof DOMAIN_QUERY_SCHEMA;
  kind: QueryKind;
  /** Sorted `key=value` pairs: two spellings of one filter set are ONE query. */
  filters: Array<{ key: string; value: string }>;
  order: QueryOrder;
  pageSize: number;
}

export interface QuerySpecInput {
  kind: unknown;
  filters?: unknown;
  order?: unknown;
  pageSize?: unknown;
}

function refusal(code: QueryRefusalCode, reason: string, supported: readonly string[]): QueryRefusal {
  return { ok: false, code, reason, supported };
}

function isQueryKind(value: unknown): value is QueryKind {
  return typeof value === "string" && (QUERY_KINDS as readonly string[]).includes(value);
}

/** Normalize a raw request into the ONE shape a cursor binds. Every refusal names its field. */
export function normalizeQuery(spec: QuerySpecInput): { ok: true; query: NormalizedQuery } | QueryRefusal {
  const kind = spec ? spec.kind : null;
  if (!isQueryKind(kind)) {
    return refusal("unknown-query-kind", `${JSON.stringify(kind)} is not a query kind — this surface queries ${JSON.stringify(QUERY_KINDS)}`, QUERY_KINDS);
  }
  const allowed = QUERY_FILTER_KEYS[kind];
  const rawFilters = spec.filters === undefined || spec.filters === null ? {} : spec.filters;
  if (typeof rawFilters !== "object" || Array.isArray(rawFilters)) {
    return refusal("filter-value-invalid", `filters must be an object of key→string (got ${JSON.stringify(rawFilters)})`, allowed);
  }
  const filters: Array<{ key: string; value: string }> = [];
  const seen = new Set<string>();
  for (const [key, value] of Object.entries(rawFilters as Record<string, unknown>)) {
    if (!allowed.includes(key)) {
      return refusal("unknown-filter", `query kind ${JSON.stringify(kind)} accepts ${JSON.stringify(allowed)} — ${JSON.stringify(key)} would filter nothing`, allowed);
    }
    if (typeof value !== "string") {
      return refusal("filter-value-invalid", `filter ${JSON.stringify(key)} must be a string (got ${JSON.stringify(value)})`, allowed);
    }
    if (seen.has(key)) {
      return refusal("filter-value-invalid", `filter ${JSON.stringify(key)} was given twice with different values — a conjunctive filter needs one value per key here`, allowed);
    }
    seen.add(key);
    filters.push({ key, value });
  }
  filters.sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const order = spec.order === undefined || spec.order === null ? "source" : spec.order;
  if (typeof order !== "string" || !(QUERY_ORDERS as readonly string[]).includes(order)) {
    return refusal("unknown-order", `${JSON.stringify(order)} is not an order — this surface accepts ${JSON.stringify(QUERY_ORDERS)}`, QUERY_ORDERS);
  }
  const pageSize = spec.pageSize === undefined || spec.pageSize === null ? DEFAULT_QUERY_PAGE_SIZE : spec.pageSize;
  if (typeof pageSize !== "number" || !Number.isInteger(pageSize) || pageSize <= 0 || pageSize > MAX_QUERY_PAGE_SIZE) {
    return refusal("page-size-invalid", `pageSize must be an integer in [1, ${MAX_QUERY_PAGE_SIZE}] (got ${JSON.stringify(pageSize)})`, []);
  }
  return { ok: true, query: { schema: DOMAIN_QUERY_SCHEMA, kind: kind as QueryKind, filters, order: order as QueryOrder, pageSize } };
}

/** The query snapshot a cursor carries: sha256 over the normalized query's canonical bytes. Two
 *  callers that spell the same selection differently (filter order, key order) get the SAME digest;
 *  one changed filter, order or page size gets a different one (`foreign-query`). */
export function querySnapshotOf(query: NormalizedQuery): string {
  return sha256Hex(canonicalJson(query));
}

// ── the frozen source evidence reads against ────────────────────────────────────────────────

/** The frozen artifact a report was generated FROM, narrowed to what an evidence read needs.
 *  Structural on purpose: this module does not import the snapshot builder, and the builder does
 *  not import this module (report → semantic, never the reverse). */
export interface FrozenEvidenceSource {
  snapshotId: string;
  workspaceScope: string;
  tasks: ReadonlyArray<{ taskId: string; body: string | null; bodyHash: string | null }>;
  facts: DomainFactsBundle | null;
}

/** Narrow a frozen domain snapshot to the evidence surface. `body.value`/`body.hash` are the
 *  frozen row's own readings — ⛔ nothing is re-read from the tasks directory. */
export function frozenEvidenceSourceOf(snapshot: {
  snapshotId?: unknown;
  manifest?: { workspaceScope?: unknown } | null;
  tasks?: ReadonlyArray<{ taskId?: unknown; body?: { value?: unknown; hash?: unknown } | null }> | null;
  facts?: DomainFactsBundle | null;
}): FrozenEvidenceSource | null {
  if (!snapshot || typeof snapshot.snapshotId !== "string" || snapshot.snapshotId === "") return null;
  const scope = snapshot.manifest && typeof snapshot.manifest.workspaceScope === "string" ? snapshot.manifest.workspaceScope : "";
  const rows = Array.isArray(snapshot.tasks) ? snapshot.tasks : [];
  return {
    snapshotId: snapshot.snapshotId,
    workspaceScope: scope,
    tasks: rows
      .filter((row) => row && typeof row.taskId === "string")
      .map((row) => ({
        taskId: String(row.taskId),
        body: row.body && typeof row.body.value === "string" ? row.body.value : null,
        bodyHash: row.body && typeof row.body.hash === "string" ? row.body.hash : null,
      })),
    facts: snapshot.facts && typeof snapshot.facts === "object" ? snapshot.facts : null,
  };
}

// ── the selection: one kind → its items, with the source's OWN state ────────────────────────

export interface QueryReading {
  /** What was read: a contract collection, a fact family, or the evidence index. */
  family: string;
  /** The source's own state word (contract vocabulary; ⛔ never normalized away). */
  state: SourceState;
  reason: string | null;
  recordCount: number | null;
  omitted: number | null;
}

export interface QueryItem {
  key: string;
  value: unknown;
}

interface Selection {
  state: QueryState;
  readings: QueryReading[];
  items: QueryItem[];
  omitted: number | null;
  reason: string | null;
}

function selectionOf(reads: QueryReading[], items: QueryItem[], omitted: number | null, reason: string | null): Selection {
  const unevaluated = reads.filter((reading) => UNEVALUATED.has(reading.state));
  if (unevaluated.length === reads.length && reads.length > 0) {
    return {
      state: "not-evaluated",
      readings: reads,
      items: [],
      omitted: null,
      reason: reason ?? unevaluated.map((reading) => `${reading.family}: ${reading.state}${reading.reason ? ` (${reading.reason})` : ""}`).join("; "),
    };
  }
  const truncated = reads.some((reading) => reading.state === "truncated") || omitted !== null;
  return { state: truncated ? "truncated" : "evaluated", readings: reads, items, omitted, reason: truncated ? reason : null };
}

function collectionReading(name: string, collection: DomainCollection<unknown>): QueryReading {
  const evaluated = !UNEVALUATED.has(collection.state) && collection.state !== "truncated";
  return {
    family: name,
    state: collection.state,
    reason: collection.reason,
    recordCount: evaluated ? collection.items.length : null,
    omitted: collection.omitted,
  };
}

function projectCollection(name: string, collection: DomainCollection<unknown>, keyOf: (item: any) => string | null): Selection {
  const reading = collectionReading(name, collection);
  if (UNEVALUATED.has(collection.state)) {
    return selectionOf([reading], [], null, collection.reason);
  }
  const items: QueryItem[] = [];
  for (const item of collection.items) {
    const key = keyOf(item);
    // A row with no stable key cannot be paged by key, and a positional key would make an
    // inserted item shift every later page silently. It is refused BY NAME instead of skipped.
    if (key === null || key === "") {
      return {
        state: "not-evaluated",
        readings: [reading],
        items: [],
        omitted: null,
        reason: `${name}: an item carries no stable key, so a key-anchored page cannot address it (the contract validator should have refused this report)`,
      };
    }
    items.push({ key, value: item });
  }
  return selectionOf([reading], items, collection.omitted, collection.reason);
}

function factSelection(frozen: FrozenEvidenceSource | null, filters: Record<string, string>): Selection {
  const wanted = filters.source;
  if (frozen === null || frozen.facts === null) {
    return {
      state: "not-evaluated",
      readings: [
        {
          family: "facts",
          state: "unimported",
          reason: "no frozen fact bundle is bound to this report — the five non-task families were never collected for it",
          recordCount: null,
          omitted: null,
        },
      ],
      items: [],
      omitted: null,
      reason: "no frozen fact bundle is bound to this report (unimported ⊅ evaluated-zero)",
    };
  }
  const families = Array.isArray(frozen.facts.families) ? frozen.facts.families : [];
  const selected = wanted === undefined ? families : families.filter((family) => family.source === wanted);
  const readings: QueryReading[] = selected.map((family) => ({
    family: `fact:${family.source}`,
    state: family.state,
    reason: family.omitted === null ? null : `${family.omitted} record(s) the read did not include`,
    recordCount: UNEVALUATED.has(family.state) ? null : (family.recordCount ?? family.items.length),
    omitted: family.omitted,
  }));
  if (readings.length === 0) {
    return {
      state: "not-evaluated",
      readings: [
        { family: `fact:${wanted}`, state: "unsupported", reason: `this report's frozen fact bundle carries no ${JSON.stringify(wanted)} family`, recordCount: null, omitted: null },
      ],
      items: [],
      omitted: null,
      reason: `the frozen fact bundle carries no family named ${JSON.stringify(wanted)}`,
    };
  }
  const items: QueryItem[] = [];
  let omitted: number | null = null;
  for (const family of selected) {
    if (UNEVALUATED.has(family.state)) continue;
    if (family.omitted !== null) omitted = (omitted ?? 0) + family.omitted;
    for (const fact of family.items as DomainFact[]) {
      items.push({ key: `${fact.source}:${fact.factId}`, value: fact });
    }
  }
  return selectionOf(readings, items, omitted, null);
}

/** Every evidence reference the report carries, in document order, deduplicated by id. A repeated
 *  id with DIFFERENT content is returned as a collision (two refs cannot share one address). */
export function evidenceRefsOf(report: DomainHistoryReport): {
  refs: EvidenceRef[];
  collisions: string[];
} {
  const collections: Array<[string, unknown]> = [
    ["taskSemantics", report.taskSemantics],
    ["themes", report.themes],
    ["relations", report.relations],
    ["developments", report.developments],
    ["openItems", report.openItems],
  ];
  const byId = new Map<string, EvidenceRef>();
  const collisions: string[] = [];
  for (const [, collection] of collections) {
    const typed = collection as DomainCollection<{ evidence?: EvidenceRef[] }>;
    if (!typed || !Array.isArray(typed.items)) continue;
    for (const item of typed.items) {
      const refs = Array.isArray(item.evidence) ? item.evidence : [];
      for (const ref of refs) {
        const existing = byId.get(ref.evidenceId);
        if (existing === undefined) {
          byId.set(ref.evidenceId, ref);
          continue;
        }
        if (canonicalJson(existing) !== canonicalJson(ref)) collisions.push(ref.evidenceId);
      }
    }
  }
  return { refs: [...byId.values()], collisions: [...new Set(collisions)].sort() };
}

// ── THE EVIDENCE BOUNDARY PRINTED BESIDE A CLAIM (task
//    gap-domain-history-truncated-citation-must-declare-prefix) ────────────────────────────────────
//
// The prompt shows a section as its first `TASK_SECTION_EXCERPT_CHARS` characters, while a citation
// resolves to the WHOLE frozen span — so a reader of the report cannot tell, from the citation alone,
// whether the reply saw the section or only its opening. Three published reports were read that way
// (plantuml `open:gap-compound-layout-proportion#0` / `open:gap-placement-strategy-encapsulation#0`,
// wesep `dev:wesep-web-runtime`). The codec now REFUSES an undeclared prefix-only citation; this is
// the other half — the boundary is PRINTED beside the claim, from the numbers the codec recorded at
// decode time (⛔ never from the reply's own claim about how much it read).
//
// ⛔ It is derived from the recorded `readPrefix` block ALONE. A reference without one is printed with
// NO qualifier — which is the honest reading: it means the section fit the window, ⛔ not 「the reply
// read everything」 about a section that was truncated (that reference could not have been decoded).

/** The qualifier for ONE citation, or `null` when it declares no boundary. */
export function prefixQualifierOf(ref: EvidenceRef): string | null {
  const read = ref?.readPrefix;
  if (!read || typeof read.shownChars !== "number" || typeof read.sectionChars !== "number") return null;
  return `（仅前 ${read.shownChars} / ${read.sectionChars} 字符）`;
}

export interface ClaimBoundaryLine {
  /** The claim's own key in the report collection (the value `report query` pages by). */
  itemKey: string;
  evidenceId: string;
  qualifier: string;
}

/** Every PREFIX-ONLY citation carried by the given items, with the claim that carries it. `[]` ⇔
 *  every citation in these items was a complete read (⛔ not 「no citations at all」 — the reading
 *  that distinction matters is the one this function's own items provide). */
export function claimCitationBoundaries(items: ReadonlyArray<{ key: string; value: unknown }>): ClaimBoundaryLine[] {
  const lines: ClaimBoundaryLine[] = [];
  for (const item of items) {
    const value = item.value as { evidence?: unknown; evidenceId?: unknown; readPrefix?: unknown } | null;
    if (value === null || typeof value !== "object") continue;
    const refs = Array.isArray(value.evidence) ? (value.evidence as EvidenceRef[]) : [value as EvidenceRef];
    for (const ref of refs) {
      if (ref === null || typeof ref !== "object" || typeof ref.evidenceId !== "string") continue;
      const qualifier = prefixQualifierOf(ref);
      if (qualifier === null) continue;
      lines.push({ itemKey: item.key, evidenceId: ref.evidenceId, qualifier });
    }
  }
  return lines;
}

/** The boundary lines a `report query` page prints under its summary: ONE line per prefix-only
 *  citation, naming the claim, the citation and the boundary. `""` ⇔ no citation on this page read a
 *  prefix (so the ordinary page output is unchanged). */
export function renderClaimBoundaryLines(items: ReadonlyArray<{ key: string; value: unknown }>): string {
  return claimCitationBoundaries(items)
    .map((line) => `  readPrefix ${line.itemKey} → ${line.evidenceId} ${line.qualifier}\n`)
    .join("");
}

function evidenceSelection(report: DomainHistoryReport): Selection {
  const { refs, collisions } = evidenceRefsOf(report);
  const reading: QueryReading = {
    family: "evidence",
    state: refs.length === 0 ? "evaluated-zero" : "evaluated-nonzero",
    reason: null,
    recordCount: refs.length,
    omitted: null,
  };
  if (collisions.length > 0) {
    return {
      state: "not-evaluated",
      readings: [{ ...reading, state: "read-failed", reason: `duplicate evidenceId with different content: ${collisions.slice(0, 5).join(", ")}` }],
      items: [],
      omitted: null,
      reason: `${collisions.length} evidence id(s) address two different refs — the index cannot be keyed until the report is re-derived`,
    };
  }
  return selectionOf([reading], refs.map((ref) => ({ key: ref.evidenceId, value: ref })), null, null);
}

// ── filtering + ordering ────────────────────────────────────────────────────────────────────

function subjectIdOf(item: any): string | null {
  const subject = item ? item.subject : null;
  if (!subject || typeof subject !== "object") return null;
  if (subject.state === "resolved" && typeof subject.subjectId === "string") return subject.subjectId;
  return null;
}

function localIdOf(item: any): string | null {
  const subject = item ? item.subject : null;
  return subject && typeof subject.localId === "string" ? subject.localId : null;
}

function labelsOf(item: any): string[] {
  return item && Array.isArray(item.labels) ? item.labels.filter((label: unknown) => typeof label === "string") : [];
}

function matches(kind: QueryKind, item: any, filters: Record<string, string>): boolean {
  for (const [key, value] of Object.entries(filters)) {
    switch (kind) {
      case "task": {
        if (key === "taskId" && item.taskId !== value) return false;
        if (key === "status" && (item.status ? item.status.value : null) !== value) return false;
        if (key === "label" && !labelsOf(item.labels).includes(value)) return false;
        if (key === "shape" && item.shape !== value) return false;
        if (key === "slot" && !(Array.isArray(item.sections) && item.sections.some((section: any) => section.slot === value))) return false;
        break;
      }
      case "theme": {
        if (key === "themeId" && item.themeId !== value) return false;
        if (key === "label" && !labelsOf(item).includes(value)) return false;
        if (key === "subjectId" && subjectIdOf(item) !== value) return false;
        break;
      }
      case "member": {
        // A member row is `{themeId, index, subject, labels}` — it has no identity of its own, so
        // `themeId` addresses the theme it belongs to and `subjectId` its (resolved) subject.
        if (key === "themeId" && item.themeId !== value) return false;
        if (key === "label" && !labelsOf(item).includes(value)) return false;
        if (key === "subjectId" && subjectIdOf(item) !== value) return false;
        break;
      }
      case "relation": {
        if (key === "relationId" && item.relationId !== value) return false;
        if (key === "kind" && item.kind !== value) return false;
        if (key === "direction" && item.direction !== value) return false;
        if (key === "fromId" && !(item.from && (item.from.subjectId === value || item.from.localId === value))) return false;
        if (key === "toId" && !(item.to && (item.to.subjectId === value || item.to.localId === value))) return false;
        break;
      }
      case "development": {
        if (key === "developmentId" && item.developmentId !== value) return false;
        if (key === "subjectId" && !(subjectIdOf(item) === value || localIdOf(item) === value)) return false;
        if (key === "field" && item.field !== value) return false;
        if (key === "change" && item.change !== value) return false;
        break;
      }
      case "open-item": {
        if (key === "openItemId" && item.openItemId !== value) return false;
        if (key === "subjectId" && !(subjectIdOf(item) === value || localIdOf(item) === value)) return false;
        if (key === "kind" && item.kind !== value) return false;
        if (key === "status" && item.status !== value) return false;
        if (key === "closed" && String(item.closedAt !== null) !== value) return false;
        break;
      }
      case "fact": {
        if (key === "factId" && item.factId !== value) return false;
        if (key === "source" && item.source !== value) return false;
        // A fact is bound to the frozen SELECTION, not to one task; `taskId` matches the attempt
        // family's own task link (the only family that carries one) and nothing else.
        if (key === "taskId" && item.taskId !== value) return false;
        break;
      }
      case "evidence": {
        if (key === "evidenceId" && item.evidenceId !== value) return false;
        if (key === "source" && item.locator.source !== value) return false;
        if (key === "ref" && item.locator.ref !== value) return false;
        if (key === "taskId" && !(item.locator.source === "task" && item.locator.ref === value)) return false;
        break;
      }
      default:
        return false;
    }
  }
  return true;
}

function memberSelection(report: DomainHistoryReport): Selection {
  const reading = collectionReading("themes", report.themes);
  if (UNEVALUATED.has(report.themes.state)) {
    return selectionOf([reading], [], null, report.themes.reason);
  }
  const items: QueryItem[] = [];
  for (const theme of report.themes.items as Array<{ themeId: string; members?: Array<{ subject?: unknown }> }>) {
    const members = Array.isArray(theme.members) ? theme.members : [];
    members.forEach((member, index) => {
      const subject = (member && member.subject) || null;
      const localId = subject && typeof (subject as any).localId === "string" ? (subject as any).localId : `member-${index}`;
      items.push({ key: `${theme.themeId}#${index}:${localId}`, value: { themeId: theme.themeId, index, ...member } });
    });
  }
  return selectionOf([reading], items, report.themes.omitted, report.themes.reason);
}

function selectionFor(kind: QueryKind, report: DomainHistoryReport, frozen: FrozenEvidenceSource | null, filters: Record<string, string>): Selection {
  switch (kind) {
    case "task":
      return projectCollection("taskSemantics", report.taskSemantics as DomainCollection<unknown>, (item) => (typeof item.taskId === "string" ? item.taskId : null));
    case "theme":
      return projectCollection("themes", report.themes as DomainCollection<unknown>, (item) => (typeof item.themeId === "string" ? item.themeId : null));
    case "member":
      return memberSelection(report);
    case "relation":
      return projectCollection("relations", report.relations as DomainCollection<unknown>, (item) => (typeof item.relationId === "string" ? item.relationId : null));
    case "development":
      return projectCollection("developments", report.developments as DomainCollection<unknown>, (item) => (typeof item.developmentId === "string" ? item.developmentId : null));
    case "open-item":
      return projectCollection("openItems", report.openItems as DomainCollection<unknown>, (item) => (typeof item.openItemId === "string" ? item.openItemId : null));
    case "fact":
      return factSelection(frozen, filters);
    case "evidence":
      return evidenceSelection(report);
    default:
      return { state: "not-evaluated", readings: [], items: [], omitted: null, reason: `no selection is registered for query kind ${JSON.stringify(kind)}` };
  }
}

// ── the page ────────────────────────────────────────────────────────────────────────────────

export interface DomainQueryPage {
  schema: typeof DOMAIN_QUERY_PAGE_SCHEMA;
  command: "report query";
  kind: QueryKind;
  state: QueryState;
  evaluated: boolean;
  report: {
    workspaceScope: string;
    analysisId: string;
    runId: string | null;
    reportId: string;
    reportHash: string;
  };
  query: NormalizedQuery;
  querySnapshot: string;
  /** The EXACT number of selected items (filter applied), or `null` when nothing was evaluated. */
  total: number | null;
  /** How many items this page carries (`items.length`, stated so a reader need not count). */
  returned: number;
  /** How many selected items precede this page. */
  offset: number;
  /** `exact` ⇔ `total` counts the whole selection; `partial` ⇔ SOME source in the selection was
   *  never evaluated, so the count covers only the families that were (named in `coverage`); 
   *  `lower-bound` ⇔ a source was truncated; `none` ⇔ nothing was evaluated. */
  totalBasis: "exact" | "partial" | "lower-bound" | "none";
  hasMore: boolean;
  cursor: { requested: string | null; state: CursorState | "absent"; next: string | null };
  coverage: { state: QueryState; reason: string | null; omitted: number | null; readings: QueryReading[] };
  items: QueryItem[];
}

export interface DomainQueryInput {
  report: DomainHistoryReport;
  query: NormalizedQuery;
  /** The RAW cursor text a caller supplied (JSON or a bare token), if any. */
  cursor?: unknown;
  frozen?: FrozenEvidenceSource | null;
}

export type DomainQueryResult =
  | { ok: true; page: DomainQueryPage }
  | QueryRefusal;

function parseCursorValue(raw: unknown): { ok: true; cursor: unknown } | { ok: false } {
  if (raw === null || raw === undefined) return { ok: true, cursor: null };
  if (typeof raw === "object") return { ok: true, cursor: raw };
  if (typeof raw !== "string") return { ok: false };
  const text = raw.trim();
  if (text === "") return { ok: false };
  try {
    return { ok: true, cursor: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}

/** Run ONE page of a query against ONE immutable report. Pure. */
export function runDomainQuery(input: DomainQueryInput): DomainQueryResult {
  const { report, query } = input;
  const frozen = input.frozen ?? null;
  const querySnapshot = querySnapshotOf(query);
  const filters: Record<string, string> = {};
  for (const filter of query.filters) filters[filter.key] = filter.value;

  const selection = selectionFor(query.kind, report, frozen, filters);
  const evaluated = selection.state !== "not-evaluated";
  const selected = evaluated ? selection.items.filter((item) => matches(query.kind, item.value, filters)) : [];
  const ordered = query.order === "key" ? [...selected].sort((a, b) => (a.key < b.key ? -1 : a.key > b.key ? 1 : 0)) : selected;
  const total = evaluated ? ordered.length : null;

  // ── cursor: identity first (contract's own verifier), then position ──────────────────────
  let start = 0;
  let cursorState: CursorState | "absent" = "absent";
  const requested = input.cursor === undefined ? null : input.cursor;
  const parsed = parseCursorValue(requested);
  if (!parsed.ok) {
    return refusal("cursor-malformed", `the cursor is not a JSON object (got ${JSON.stringify(requested)}) — a cursor is a token this surface issued`, []);
  }
  if (parsed.cursor !== null) {
    const identity = verifyCursor(report, parsed.cursor);
    if (identity.state !== "ok" || identity.cursor === null) {
      return refusal("cursor-rejected", `cursor ${identity.state}: ${identity.reason ?? ""}`.trim(), []);
    }
    const bound = verifyCursorQuery(identity.cursor, querySnapshot);
    if (bound.state !== "ok") {
      return refusal("cursor-rejected", `cursor ${bound.state}: ${bound.reason ?? ""}`.trim(), []);
    }
    cursorState = "ok";
    const anchor = identity.cursor.position;
    const at = ordered.findIndex((item) => item.key === anchor);
    if (at === -1) {
      return refusal(
        "position-drift",
        `the cursor's position ${JSON.stringify(anchor)} names no item in this selection (${ordered.length} item(s) matched) — the page would silently restart or skip, so it is refused instead`,
        [],
      );
    }
    start = at + 1;
  }

  const pageEnd = Math.min(start + query.pageSize, ordered.length);
  const pageItems = ordered.slice(start, pageEnd);
  const hasMore = pageEnd < ordered.length;
  const next = hasMore ? JSON.stringify(issueCursor(report, { querySnapshot, position: pageItems[pageItems.length - 1].key })) : null;

  return {
    ok: true,
    page: {
      schema: DOMAIN_QUERY_PAGE_SCHEMA,
      command: "report query",
      kind: query.kind,
      state: selection.state,
      evaluated,
      report: {
        workspaceScope: report.identity.workspaceScope,
        analysisId: report.identity.analysisId,
        runId: report.identity.runId,
        reportId: report.identity.reportId,
        reportHash: report.identity.reportHash,
      },
      query,
      querySnapshot,
      total,
      returned: pageItems.length,
      offset: start,
      totalBasis: !evaluated
        ? "none"
        : selection.readings.some((reading) => UNEVALUATED.has(reading.state))
          ? "partial"
          : selection.state === "truncated"
            ? "lower-bound"
            : "exact",
      hasMore,
      cursor: { requested: typeof requested === "string" ? requested : null, state: cursorState, next },
      coverage: { state: selection.state, reason: selection.reason, omitted: selection.omitted, readings: selection.readings },
      items: pageItems,
    },
  };
}

/** Enumerate EVERY page of a query. This is the reading the "full enumeration equals the report"
 *  criterion compares against; it is bounded by `maxPages` so a defect cannot loop forever. */
export function enumerateDomainQuery(
  input: Omit<DomainQueryInput, "cursor"> & { maxPages?: number },
): { ok: true; pages: DomainQueryPage[]; items: QueryItem[] } | QueryRefusal {
  const maxPages = typeof input.maxPages === "number" && input.maxPages > 0 ? input.maxPages : 1000;
  const pages: DomainQueryPage[] = [];
  const items: QueryItem[] = [];
  let cursor: unknown = null;
  for (let index = 0; index < maxPages; index += 1) {
    const result = runDomainQuery({ ...input, cursor });
    // Cast: this repo's tsconfig is `strict:false`, where a boolean discriminant does not narrow.
    if (!result.ok) return result as QueryRefusal;
    pages.push(result.page);
    items.push(...result.page.items);
    if (!result.page.hasMore) return { ok: true, pages, items };
    cursor = result.page.cursor.next;
  }
  return refusal("position-drift", `the enumeration did not terminate in ${maxPages} page(s) — refusing to report a bounded prefix as the corpus`, []);
}

// ── evidence reads: FROZEN bytes, verified, or a named nonpass ──────────────────────────────

export const EVIDENCE_REFUSAL_CODES = [
  "unknown-evidence",
  "locator-refused",
  "frozen-source-missing",
  "frozen-source-mismatch",
  "frozen-source-unverifiable",
  "frozen-subject-missing",
  "corrupt-frozen-bytes",
  "span-out-of-bounds",
] as const;
export type EvidenceRefusalCode = (typeof EVIDENCE_REFUSAL_CODES)[number];

/** Why NO frozen source was bound, when the caller's own binding check already knows. A binding
 *  MISMATCH is not an absence: 「没绑定」 (not-evaluated) and 「绑错了」 (refused) are two different
 *  facts, and only the caller holds the readings that tell them apart. */
export interface FrozenFault {
  code: EvidenceRefusalCode;
  state: "not-evaluated" | "refused";
  reason: string;
}

export interface EvidenceSpanReading {
  start: number;
  end: number;
  rawHash: string;
  excerptHash: string | null;
  /** The FROZEN bytes of `[start, end)`, or `null` when it could not be read. */
  raw: string | null;
  verified: boolean;
  problems: string[];
}

export interface DomainEvidenceRead {
  schema: typeof DOMAIN_EVIDENCE_SCHEMA;
  command: "report evidence";
  /** `verified` (all bytes re-hashed and matched) · `not-evaluated` (no frozen source was bound) ·
   *  `refused` (a NAMED nonpass: unknown id, unsafe locator, missing/corrupt frozen bytes). */
  state: "verified" | "not-evaluated" | "refused";
  evaluated: boolean;
  code: EvidenceRefusalCode | null;
  reason: string | null;
  evidenceId: string;
  report: { workspaceScope: string; analysisId: string; runId: string | null; reportId: string; reportHash: string } | null;
  locator: EvidenceRef["locator"] | null;
  observedAt: EvidenceRef["observedAt"] | null;
  frozen: { snapshotId: string; kind: "task" | "fact"; ref: string; bytes: number; sourceHash: string | null } | null;
  spans: EvidenceSpanReading[];
}

function reportRefOf(report: DomainHistoryReport): DomainEvidenceRead["report"] {
  return {
    workspaceScope: report.identity.workspaceScope,
    analysisId: report.identity.analysisId,
    runId: report.identity.runId,
    reportId: report.identity.reportId,
    reportHash: report.identity.reportHash,
  };
}

/** Resolve the FROZEN bytes one locator names. ⛔ The lookup is a MAP over the frozen artifact —
 *  there is no filesystem path in this function, so a locator can never address a live file. */
function frozenBytesFor(
  frozen: FrozenEvidenceSource | null,
  locator: EvidenceRef["locator"],
  fault: FrozenFault | null = null,
): { ok: true; raw: string; kind: "task" | "fact"; sourceHash: string | null } | { ok: false; code: EvidenceRefusalCode; reason: string } {
  if (frozen === null) {
    if (fault !== null) return { ok: false, code: fault.code, reason: fault.reason };
    return { ok: false, code: "frozen-source-missing", reason: "no frozen source is bound to this report — an evidence read over the live worktree would be a different fact, so it is refused" };
  }
  if (locator.source === "task") {
    const row = frozen.tasks.find((task) => task.taskId === locator.ref);
    if (row === undefined) {
      return { ok: false, code: "frozen-subject-missing", reason: `the frozen snapshot ${frozen.snapshotId} holds no task row ${JSON.stringify(locator.ref)}` };
    }
    if (row.body === null) {
      return { ok: false, code: "frozen-source-missing", reason: `task ${locator.ref} was frozen WITHOUT a body — the report cites spans the frozen input does not carry` };
    }
    return { ok: true, raw: row.body, kind: "task", sourceHash: row.bodyHash };
  }
  const bundle = frozen.facts;
  if (bundle === null) {
    return { ok: false, code: "frozen-source-missing", reason: `the frozen snapshot ${frozen.snapshotId} carries no fact bundle, so ${locator.source} evidence has no frozen bytes to verify` };
  }
  for (const family of Array.isArray(bundle.families) ? bundle.families : []) {
    for (const fact of family.items as DomainFact[]) {
      if (fact.source === locator.source && fact.factId === locator.ref) {
        return { ok: true, raw: fact.raw, kind: "fact", sourceHash: fact.rawHash };
      }
    }
  }
  return { ok: false, code: "frozen-subject-missing", reason: `the frozen fact bundle holds no ${locator.source} fact ${JSON.stringify(locator.ref)}` };
}

function spansOf(frozen: FrozenEvidenceSource | null, ref: EvidenceRef, fault: FrozenFault | null): {
  spans: EvidenceSpanReading[];
  code: EvidenceRefusalCode | null;
  reason: string | null;
  frozenReading: DomainEvidenceRead["frozen"];
} {
  const unsafe = locatorRefProblem(ref.locator.ref);
  if (unsafe !== null) {
    // ⛔ BEFORE any lookup: a locator that names a path/scheme/escape never reaches the store.
    return { spans: [], code: "locator-refused", reason: `${ref.locator.source} locator ref ${JSON.stringify(ref.locator.ref)} is refused (${unsafe}) — evidence handles are workspace-relative identifiers, never paths or URLs`, frozenReading: null };
  }
  const resolved = frozenBytesFor(frozen, ref.locator, fault);
  if (!resolved.ok) {
    const failed = resolved as { ok: false; code: EvidenceRefusalCode; reason: string };
    return {
      spans: (Array.isArray(ref.spans) ? ref.spans : []).map((span) => ({ start: span.start, end: span.end, rawHash: span.rawHash, excerptHash: span.excerptHash, raw: null, verified: false, problems: [failed.code] })),
      code: failed.code,
      reason: failed.reason,
      frozenReading: null,
    };
  }
  const frozenReading = { snapshotId: (frozen as FrozenEvidenceSource).snapshotId, kind: resolved.kind, ref: ref.locator.ref, bytes: resolved.raw.length, sourceHash: resolved.sourceHash };
  // The FROZEN ROW's own hash is the first reading: an edited snapshot file fails here, before any
  // span is even looked at (「冻结的字节变了」 ≠ 「引用错了」).
  const rawWhole = sha256Hex(resolved.raw);
  if (resolved.sourceHash !== null && resolved.sourceHash !== rawWhole) {
    return { spans: [], code: "corrupt-frozen-bytes", reason: `the frozen ${resolved.kind} ${ref.locator.ref} hashes to ${rawWhole.slice(0, 16)}… but its own reading says ${String(resolved.sourceHash).slice(0, 16)}… — the frozen artifact was altered after the report cited it`, frozenReading };
  }
  const spans: EvidenceSpanReading[] = [];
  let failure: { code: EvidenceRefusalCode; reason: string } | null = null;
  for (const span of Array.isArray(ref.spans) ? ref.spans : []) {
    const problems: string[] = [];
    const boundsOk = Number.isInteger(span.start) && Number.isInteger(span.end) && span.start >= 0 && span.end >= span.start && span.end <= resolved.raw.length;
    if (!boundsOk) {
      problems.push("span-out-of-bounds");
      spans.push({ start: span.start, end: span.end, rawHash: span.rawHash, excerptHash: span.excerptHash, raw: null, verified: false, problems });
      failure = failure ?? { code: "span-out-of-bounds", reason: `span [${span.start}, ${span.end}) is not inside the frozen ${resolved.kind} ${ref.locator.ref} (${resolved.raw.length} bytes)` };
      continue;
    }
    const raw = resolved.raw.slice(span.start, span.end);
    if (sha256Hex(raw) !== span.rawHash) problems.push("raw-hash-mismatch");
    if (span.excerpt !== null) {
      if (span.excerptHash === null || sha256Hex(span.excerpt) !== span.excerptHash) problems.push("excerpt-hash-mismatch");
      if (span.excerpt !== raw) problems.push("excerpt-not-frozen-bytes");
    }
    if (problems.length > 0) {
      spans.push({ start: span.start, end: span.end, rawHash: span.rawHash, excerptHash: span.excerptHash, raw, verified: false, problems });
      failure = failure ?? { code: "corrupt-frozen-bytes", reason: `span [${span.start}, ${span.end}) of ${resolved.kind} ${ref.locator.ref}: ${[...new Set(problems)].join(", ")}` };
      continue;
    }
    spans.push({ start: span.start, end: span.end, rawHash: span.rawHash, excerptHash: span.excerptHash, raw, verified: true, problems: [] });
  }
  if (failure !== null) return { spans, code: failure.code, reason: failure.reason, frozenReading };
  if (spans.length === 0) {
    return { spans, code: "corrupt-frozen-bytes", reason: `evidence ${ref.evidenceId} carries no span to verify — an empty citation is not a verified one`, frozenReading };
  }
  return { spans, code: null, reason: null, frozenReading };
}

/** Read ONE evidence ref's frozen raw bytes and RE-VERIFY every hash the report cites. */
export function readDomainEvidence(options: {
  report: DomainHistoryReport;
  evidenceId: string;
  frozen?: FrozenEvidenceSource | null;
  frozenFault?: FrozenFault | null;
}): DomainEvidenceRead {
  const { report, evidenceId } = options;
  const frozen = options.frozen ?? null;
  const base = {
    schema: DOMAIN_EVIDENCE_SCHEMA as typeof DOMAIN_EVIDENCE_SCHEMA,
    command: "report evidence" as const,
    evidenceId,
    report: reportRefOf(report),
  };
  const { refs, collisions } = evidenceRefsOf(report);
  const ref = refs.find((candidate) => candidate.evidenceId === evidenceId);
  if (ref === undefined) {
    const collision = collisions.includes(evidenceId);
    return {
      ...base,
      state: "refused",
      evaluated: false,
      code: "unknown-evidence",
      reason: collision
        ? `${evidenceId} addresses two DIFFERENT refs in this report — the id is ambiguous, so no single frozen source can be returned`
        : `this report carries no evidence id ${JSON.stringify(evidenceId)} (${refs.length} id(s) are addressable)`,
      locator: null,
      observedAt: null,
      frozen: null,
      spans: [],
    };
  }
  const read = spansOf(frozen, ref, options.frozenFault ?? null);
  // ── THE STATE RULE, STATED ONCE ───────────────────────────────────────────────────────────
  // Once a frozen source IS bound, every failure to serve a cited span is a REFUSAL: the report
  // cites bytes the bound artifact does not carry, which is a contradiction, not an absence. Only
  // 「nothing was bound」 (or a binding the caller reports as not-evaluated) is `not-evaluated`.
  const state = read.code === null ? "verified" : frozen !== null ? "refused" : (options.frozenFault ?? null) !== null ? (options.frozenFault as FrozenFault).state : "not-evaluated";
  return {
    ...base,
    state,
    evaluated: state === "verified",
    code: read.code,
    reason: read.reason,
    locator: ref.locator,
    observedAt: ref.observedAt,
    frozen: read.frozenReading,
    spans: read.spans,
  };
}

// ── the surface's machine-readable declaration (consumed by capabilities/help/checker) ─────

/** What this module can do, derived from the constants ABOVE (⛔ never retyped by a consumer). */
export function describeQuerySurface(): {
  schema: "quay-domain-history-query-surface/v1";
  queryKinds: Array<{ kind: QueryKind; filters: readonly string[] }>;
  orders: readonly string[];
  commands: Array<{ command: string; operations: string[] }>;
  defaultPageSize: number;
  maxPageSize: number;
  evidenceRefusalCodes: readonly string[];
  queryRefusalCodes: readonly string[];
} {
  return {
    schema: "quay-domain-history-query-surface/v1",
    queryKinds: QUERY_KINDS.map((kind) => ({ kind, filters: QUERY_FILTER_KEYS[kind] })),
    orders: QUERY_ORDERS,
    commands: [
      { command: "report query", operations: ["query", "page", "count"] },
      { command: "report evidence", operations: ["evidence"] },
    ],
    defaultPageSize: DEFAULT_QUERY_PAGE_SIZE,
    maxPageSize: MAX_QUERY_PAGE_SIZE,
    evidenceRefusalCodes: EVIDENCE_REFUSAL_CODES,
    queryRefusalCodes: QUERY_REFUSAL_CODES,
  };
}

/** Exported for the contract-level checks: the evidence span shape this module verifies. */
export type { EvidenceSpan };
