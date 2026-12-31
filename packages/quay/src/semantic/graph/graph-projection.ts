// graph-projection.ts — PEC-008: the ONE read-only projection API over the semantic graph.
//
// ── WHAT THIS FILE IS ─────────────────────────────────────────────────────────────────────────
// PEC-003 stores the graph, PEC-004 assigns stable theme identities, PEC-005 answers time queries,
// PEC-006 types claim/evidence/residual, PEC-007 assesses a subject. This module turns all of that
// into four STABLE, VERSIONED, CONSUMABLE views — it is the authority Quay hands to a consumer
// (ClaudeCodeUI's cockpit, PEC-010's handoff contract, PEC-011's context pack), not a new UI:
//
//   timeline   per-item EVENT time (node.temporal.at / relation.assertedAt) or OBSERVED time
//              (the ingest record that first named the id), widened to the declared precision.
//   themes     the store's theme nodes + PEC-004's stable identity ids and merge/split LINEAGE.
//   relations  every asserted edge with its evidenceType + re-readable evidenceRefs.
//   residuals  every residual with its closure bucket, plus its subject's PEC-007 decision
//              (conflict / accepted / …) WHEN a decision source is supplied.
//
// ── THE FOUR THINGS THIS API MAY NEVER DO (each is a checker arm in
//    scripts/analysis/pec-008-009-projection-scale.mjs) ───────────────────────────────────────
// 1. NO SECOND IDENTITY. Every row's `id` is the store's natural key (`task:X`, `theme:Y`,
//    `belongs_to:a->b`), so a timeline row and a theme row for the same record carry THE SAME
//    string. A view-local id (an ordinal, a hash of the view) would make the four views four
//    graphs that happen to share a topic.
// 2. NO FABRICATED EMPTINESS. `relationCount` is REQUIRED on every view, 0 included, and it is
//    always accompanied by a four-valued `relations` reading. An empty relation table reads
//    `evaluated` only when something was actually ingested; with no ingested source it reads
//    `unknown` + a reason, because 「nothing was asserted」 and 「nobody looked」 are different
//    answers (硬规则 3b). The same discipline governs `coverage`, `unknown` and `datePrecision`:
//    all four are present on all four views, never omitted.
// 3. NO BORROWED TIME. The time basis is DECLARED (`timeBasis`), per-item, and this module does
//    NOT reuse the report display window (`report.frozenAt`), which filters a single immutable
//    instant and carries no per-item timestamps (PEC-001 audit G1/C1/R2). `authority.writes` is
//    empty and the module never writes a store, a ledger or a file.
// 4. NO NEW STORAGE. No external graph database, no cache, no second graph: reads go through
//    PEC-003's store, PEC-004's ledger, PEC-005's query and PEC-007's assessment. This module
//    imports them; none of them imports it.
//
// ── CLI / API ENTRY (DoD: the entry and its version are documented here, the artifact the
//    checker's `doc` arm re-reads) ─────────────────────────────────────────────────────────────
//   API:  projectView(input)  — one view;  projectAll(input) — the four views over one store
//         projectIncremental(input) — PEC-009's dirty query: which sources changed, which ids to
//           recompute. Version: quay-pec-graph-projection-incremental/v1. It derives the delta from
//           PEC-003's per-source watermarks (NOT from the capped ingest journal, whose truncation it
//           reports) and never re-derives an unchanged source.
//   CLI:  node --experimental-strip-types packages/quay/src/semantic/graph/graph-projection.ts \
//           --root <workspaceRoot> --view <timeline|themes|relations|residuals> \
//           [--from <ISO>] [--to <ISO>] [--clock event|observed] [--theme <themeId>] \
//           [--relation-kind <kind>] [--node-kind <kind>] [--include-unknown] \
//           [--limit <n>] [--cursor <token>] [--json]
//   Exit: 0 ok · 2 refused/usage · 3 not-evaluated (no graph yet / store unreadable / no ledger)
//   Version: GRAPH_PROJECTION_SCHEMA_VERSION ("quay-pec-graph-projection/v1") is stamped on every
//   response; it bumps on a MEANING change, not on an additive field (same rule as PEC-002).
//
// ── PAGINATION / INCREMENTAL CURSOR ──────────────────────────────────────────────────────────
// Rows are ordered by `(sortMs, id)` where `sortMs` is the precision-widened interval START of the
// row's time (undated rows last, deterministically). `nextCursor` is an opaque base64url token
// carrying {schema, view, graphId, fingerprint, afterMs, afterId}. Re-presenting it resumes the
// SAME page sequence ONLY while the graph is unchanged: a token minted against a different store
// fingerprint is REFUSED as `PROJECTION_CURSOR_STALE` rather than silently resuming a shifted
// page (silent resumption is how a paginated consumer loses rows and calls it complete).

import * as G from "./contract/graph-contract.ts";
import * as S from "./graph-store.ts";
import * as H from "./history-query.ts";
import * as T from "./theme-identity.ts";
import * as C from "./claim-residual.ts";
import * as A from "./status-assessment.ts";
// The plain-object narrowing lives in ONE kernel leaf — the local alias is the same blessed reading
// label its siblings in this directory use (`theme-identity.ts`, `graph-store.ts`), never a copy
// (kernel-record-narrow ①b: a private declaration fails regardless of its name).
import { isPlainRecord as isPlainObject } from "../../kernel/plain-record.ts";
// The ONE argv parser of this layer (finding `parsecli-nine-divergent`): the CLI's flag TABLE goes
// through it instead of a private token loop. It lives in the ZERO-import kernel leaf — ⛔ NOT in
// `cli/flags.ts`, which re-exports this same function: importing `cli/` from `semantic/graph/` closed a
// fourteen-directory cycle under `packages/quay/src` (directory-cycle.test.mjs arm 1). Read the parseCli
// block below and `kernel/argv-flags.ts`'s header for the full reason.
import { parseFlags } from "../../kernel/argv-flags.ts";

// ── VERSION + CLOSED VOCABULARIES ───────────────────────────────────────────────────────────

export const GRAPH_PROJECTION_SCHEMA_VERSION = "quay-pec-graph-projection/v1";

export const PROJECTION_VIEWS = ["timeline", "themes", "relations", "residuals"] as const;
export type ProjectionView = (typeof PROJECTION_VIEWS)[number];

/** `ok` answered; `refused` the QUERY is not answerable as asked (never answered as if absent);
 *  `not-evaluated` the query is fine but the CARRIER could not be read (no store, unreadable store,
 *  absent ledger). Refusal and not-evaluated never share a value (硬规则 3b). */
export const PROJECTION_STATES = ["ok", "refused", "not-evaluated"] as const;
export type ProjectionState = (typeof PROJECTION_STATES)[number];

export const PROJECTION_REFUSAL_CODES = [
  "PROJECTION_QUERY_INVALID",
  "PROJECTION_UNKNOWN_FIELD",
  "PROJECTION_VIEW_UNKNOWN",
  "PROJECTION_BOUND_INVALID",
  "PROJECTION_RANGE_INVERTED",
  "PROJECTION_SCOPE_MISMATCH",
  "PROJECTION_LIMIT_INVALID",
  "PROJECTION_CURSOR_INVALID",
  "PROJECTION_CURSOR_STALE",
  "PROJECTION_HISTORY_REFUSED",
  "PROJECTION_STORE_ABSENT",
  "PROJECTION_STORE_NOT_READABLE",
  "PROJECTION_LEDGER_NOT_READABLE",
] as const;
export type ProjectionRefusalCode = (typeof PROJECTION_REFUSAL_CODES)[number];

export const PROJECTION_PAGE_DEFAULT_LIMIT = 50;
export const PROJECTION_PAGE_MAX_LIMIT = 200;
export const PROJECTION_MAX_UNKNOWN_ITEMS = 200;

/** What a consumer can rely on about time. `reportDisplayWindow: false` is the load-bearing claim:
 *  the GOAL-920 display window (`report.frozenAt`, `perItemTimestamps: false`) is a DIFFERENT
 *  reading and is deliberately not reused here. */
export const PROJECTION_TIME_BASIS = Object.freeze({
  event: "per-item event time: node.temporal.at / relation.assertedAt, widened to the declared datePrecision",
  observed: "per-item observed time: the ingest record that first named the id",
  perItemTimestamps: true,
  reportDisplayWindow: false,
});

/** The declared authority surface. Empty writes; the checker verifies it BEHAVIOURALLY (store bytes
 *  are identical before and after a projection), not by trusting this declaration. */
export const PROJECTION_AUTHORITY = Object.freeze({
  reads: [
    "graph-store (PEC-003)",
    "theme-identity-ledger (PEC-004)",
    "history-query (PEC-005)",
    "claim-residual (PEC-006)",
    "status-assessment (PEC-007)",
  ],
  writes: [] as string[],
  createsReport: false,
  usesExternalGraphDatabase: false,
  reusesReportDisplayWindow: false,
});

export const PROJECTION_RESPONSE_KEYS = [
  "schema",
  "contractVersion",
  "state",
  "code",
  "reason",
  "view",
  "query",
  "store",
  "timeBasis",
  "coverage",
  "unknown",
  "relationCount",
  "relationScope",
  "relations",
  "datePrecision",
  "rows",
  "page",
  "readings",
  "authority",
] as const;

// ── TYPES ───────────────────────────────────────────────────────────────────────────────────

export interface ProjectionQuery {
  view: ProjectionView;
  /** Project scope. When given it must equal the store's `workspaceScope`, otherwise the query is
   *  REFUSED — answering with another project's rows is the silent cross-project leak. */
  workspaceScope?: string | null;
  from?: string | null;
  to?: string | null;
  clock?: H.HistoryClock;
  themeId?: string | null;
  relationKind?: G.RelationKind | null;
  nodeKind?: G.NodeKind | null;
  includeUnknown?: boolean;
  limit?: number;
  cursor?: string | null;
}

export interface NormalizedProjectionQuery {
  view: ProjectionView;
  workspaceScope: string | null;
  from: string | null;
  to: string | null;
  clock: H.HistoryClock;
  themeId: string | null;
  relationKind: G.RelationKind | null;
  nodeKind: G.NodeKind | null;
  includeUnknown: boolean;
  limit: number;
  cursor: string | null;
}

/** Board / decision inputs for the residuals view. `undefined` (field absent) = NOT LOOKED; `[]` =
 *  looked and found none — the PEC-007 distinction, carried through the projection unchanged. */
export interface ProjectionDecisions {
  /** A PEC-007 task-status reading, optionally carrying `subjectId` so a GOAL subject can be given
   *  its board word directly (the goal→owning-task link is the caller's knowledge, not the graph's). */
  taskStatuses?: Array<A.TaskStatusReading & { subjectId?: string }>;
  acceptances?: A.AcceptanceDecision[];
  adverseSignals?: A.AdverseSignal[];
  /** Which subject a residual speaks about, WHEN no relation asserts it (a residual whose claim edge
   *  was retired, or a producer that grouped residuals without emitting edges). Supplied knowledge,
   *  not an inference: the projection never guesses a subject from a description. */
  subjectOfResidual?: Record<string, string>;
}

export interface ProjectionInput {
  root: string;
  query: ProjectionQuery;
  /** Injected carriers (tests/consumers). Absent = read from `root`. */
  store?: S.GraphStoreFile | S.StoreReading | null;
  themeLedger?: T.ThemeIdentityLedger | T.ThemeIdentityReading | null;
  decisions?: ProjectionDecisions | null;
  /** Verbatim timestamp for the assessment (never a clock read). Default null: two runs over equal
   *  inputs are byte-identical. */
  at?: string | null;
}

export interface ProjectionDatePrecision {
  basis: "node.temporal.datePrecision/relation.datePrecision";
  unit: "declared-precision (interval widened to it)";
  store: { nodes: Record<string, number>; relations: Record<string, number> };
  rows: { nodes: Record<string, number>; relations: Record<string, number> };
  undatedRowCount: number;
}

export interface ProjectionUnknown {
  state: G.UnknownState;
  items: G.UnknownItem[];
  count: number;
  truncated: boolean;
  note: string | null;
}

export interface ProjectionPage {
  limit: number;
  returned: number;
  total: number;
  hasMore: boolean;
  cursor: string | null;
  nextCursor: string | null;
  basis: "(sortMs,id)";
}

export interface ProjectionRowBase {
  id: string;
  view: ProjectionView;
  /** Precision-widened interval start of the row's time; null = undated (sorted last). */
  sortMs: number | null;
  eventAt: string | null;
  datePrecision: G.DatePrecision;
  timeSource: G.TimeSource | "declared" | "unknown";
  observedAt: string | null;
}

export interface TimelineRow extends ProjectionRowBase {
  view: "timeline";
  perspective: "node" | "relation";
  kind: G.NodeKind | G.RelationKind;
  label: string | null;
  from?: string;
  to?: string;
}

export interface ThemeRow extends ProjectionRowBase {
  view: "themes";
  themeId: string;
  title: string | null;
  key: string | null;
  identityId: string | null;
  identityState: "anchored" | "proposed" | "unresolved" | "not-evaluated";
  identityReason: string | null;
  anchors: string[];
  nodeIds: string[];
  relationIds: string[];
  lineage: T.LineageEdge[];
  evidenceRefCount: number;
  unknown: string[];
}

/** ⚠️ The two rows below are TYPE ALIASES over the contract/claim-layer types on purpose: the
 *  projection must not restate the graph's field vocabulary (PEC-002's `findFieldRedefinitions`
 *  scans interface bodies for a second `evidenceRefs`/`evidenceType`/`datePrecision` shape). An
 *  `Omit`/`Pick` of the ORIGINATING type is the honest form — the row literally cannot drift from
 *  the type it projects. */
export type RelationProjectionRow = ProjectionRowBase &
  Omit<G.GraphRelation, "id" | "assertedAt"> & {
    view: "relations";
    /** false ⇔ the stored edge cannot be re-read as evidence (no refs / no legal evidenceType). */
    evidenceOk: boolean;
  };

export type ResidualDecisionKind = "conflict" | "accepted" | "done" | "open" | "blocked" | "unknown" | "not-evaluated";

export type ResidualProjectionRow = ProjectionRowBase &
  Pick<C.ResidualReading, "state" | "description" | "category" | "evidenceRefs"> & {
    view: "residuals";
    /** The closure bucket — `unknown` is its own bucket, never folded into open or closed. */
    closure: "open" | "closed" | "unknown";
    subjectId: string | null;
    decision: {
      kind: ResidualDecisionKind;
      assessmentState: string | null;
      conflict: boolean;
      reason: string;
    };
  };

export type ProjectionRow = TimelineRow | ThemeRow | RelationProjectionRow | ResidualProjectionRow;

export interface ProjectionStoreReading {
  state: S.StoreReadState | "none";
  filePath: string | null;
  graphId: string | null;
  workspaceScope: string | null;
  updatedAt: string | null;
  nodeCount: number;
  relationCount: number;
  sourceCount: number;
  fingerprint: string | null;
}

export interface ProjectionResult {
  schema: typeof GRAPH_PROJECTION_SCHEMA_VERSION;
  contractVersion: typeof G.GRAPH_CONTRACT_VERSION;
  state: ProjectionState;
  code: ProjectionRefusalCode | null;
  reason: string | null;
  view: ProjectionView;
  query: NormalizedProjectionQuery | null;
  store: ProjectionStoreReading;
  timeBasis: {
    clock: H.HistoryClock;
    basis: string;
    perItemTimestamps: true;
    reportDisplayWindow: false;
  };
  coverage: G.Coverage;
  unknown: ProjectionUnknown;
  relationCount: number;
  relationScope: "store";
  relations: G.RelationReading;
  datePrecision: ProjectionDatePrecision;
  rows: ProjectionRow[];
  page: ProjectionPage;
  readings: Record<string, unknown>;
  authority: typeof PROJECTION_AUTHORITY;
}

// ── SMALL HELPERS ───────────────────────────────────────────────────────────────────────────

const QUERY_FIELDS = new Set([
  "view",
  "workspaceScope",
  "from",
  "to",
  "clock",
  "themeId",
  "relationKind",
  "nodeKind",
  "includeUnknown",
  "limit",
  "cursor",
]);

function precisionCounts(): Record<string, number> {
  const counts: Record<string, number> = {};
  for (const precision of G.DATE_PRECISIONS) counts[precision] = 0;
  return counts;
}

function unknownCoverage(scope: string, note: string): G.Coverage {
  return { state: "unknown", scope, includedSources: [], excludedSources: [], note };
}

function emptyStoreReading(): ProjectionStoreReading {
  return {
    state: "none",
    filePath: null,
    graphId: null,
    workspaceScope: null,
    updatedAt: null,
    nodeCount: 0,
    relationCount: 0,
    sourceCount: 0,
    fingerprint: null,
  };
}

function emptyDatePrecision(): ProjectionDatePrecision {
  return {
    basis: "node.temporal.datePrecision/relation.datePrecision",
    unit: "declared-precision (interval widened to it)",
    store: { nodes: precisionCounts(), relations: precisionCounts() },
    rows: { nodes: precisionCounts(), relations: precisionCounts() },
    undatedRowCount: 0,
  };
}

function asStoreReading(store: S.GraphStoreFile | S.StoreReading | null | undefined): S.StoreReading | null {
  if (!store) return null;
  if (isPlainObject(store) && "state" in store && "derivedGraphId" in store) return store as unknown as S.StoreReading;
  return null;
}

function asStoreFile(store: S.GraphStoreFile | S.StoreReading | null | undefined): S.GraphStoreFile | null {
  if (!store) return null;
  if (asStoreReading(store)) return null;
  return store as S.GraphStoreFile;
}

interface ThemeLedgerResolution {
  ledger: T.ThemeIdentityLedger | null;
  state: T.ThemeIdentityReadState | "none";
  reason: string | null;
}

/** Resolve PEC-004's ledger ONCE per projection: the view, the fingerprint and the unknown ledger
 *  must all describe the same ledger read, not three reads that can disagree. */
function resolveThemeLedger(input: ProjectionInput): ThemeLedgerResolution {
  if (!input || !input.themeLedger) {
    const read = T.readThemeIdentityLedger(input ? input.root : "");
    return { ledger: read.state === "ok" ? read.ledger : null, state: read.state, reason: read.reason };
  }
  const injected = input.themeLedger;
  if (isPlainObject(injected) && "ledger" in injected) {
    const reading = injected as T.ThemeIdentityReading;
    return { ledger: reading.state === "ok" ? reading.ledger : null, state: reading.state, reason: reading.reason };
  }
  return { ledger: injected as T.ThemeIdentityLedger, state: "ok", reason: null };
}

/** The store-wide relation reading. The ONLY difference from `snapshotDocument`'s reading is the
 *  no-ingest case: a store nobody has ingested into cannot assert "judged zero". */
function storeRelationReading(store: S.GraphStoreFile): G.RelationReading {
  const relations = Object.values(store.relations ?? {});
  if (relations.length > 0) return { state: "evaluated", relations, reason: null };
  const sources = Object.keys(store.watermarks ?? {});
  if (sources.length > 0) {
    // Something WAS ingested and asserted no edge: a real zero reading.
    return { state: "evaluated", relations: [], reason: null };
  }
  return {
    state: "unknown",
    relations: [],
    reason: "nothing has been ingested into this graph yet — zero relations here is 'not looked', not 'judged zero'",
  };
}

function sortMsOf(eventAt: string | null, precision: G.DatePrecision): number | null {
  const interval = H.eventIntervalOf(eventAt, precision);
  return interval === null ? null : interval.start;
}

function compareRows(left: { sortMs: number | null; id: string }, right: { sortMs: number | null; id: string }): number {
  if (left.sortMs !== right.sortMs) {
    if (left.sortMs === null) return 1;
    if (right.sortMs === null) return -1;
    return left.sortMs - right.sortMs;
  }
  return left.id < right.id ? -1 : left.id > right.id ? 1 : 0;
}

function projectionFingerprint(store: S.GraphStoreFile | null, ledger: T.ThemeIdentityLedger | null): string {
  if (!store) return "unfingerprinted:no-store";
  const ledgerPart = ledger ? `${ledger.updatedAt}|${ledger.events.length}|${ledger.nextSeq}` : "no-ledger";
  return S.fingerprintOfText([S.combinedFingerprint(store), ledgerPart].join("\n"));
}

// ── CURSOR ──────────────────────────────────────────────────────────────────────────────────

interface CursorPayload {
  v: 1;
  schema: string;
  view: ProjectionView;
  graphId: string | null;
  fingerprint: string;
  afterMs: number | null;
  afterId: string;
}

function encodeCursor(payload: CursorPayload): string {
  return Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
}

function decodeCursor(token: unknown): { ok: true; payload: CursorPayload } | { ok: false; reason: string } {
  if (typeof token !== "string" || token === "") return { ok: false, reason: "cursor must be a non-empty string" };
  if (!/^[A-Za-z0-9_-]+$/.test(token)) return { ok: false, reason: "cursor is not base64url text" };
  let text: string;
  try {
    text = Buffer.from(token, "base64url").toString("utf8");
  } catch {
    return { ok: false, reason: "cursor is not decodable" };
  }
  // A lossy decode is not a cursor; the round-trip catches bytes Buffer silently dropped.
  if (Buffer.from(text, "utf8").toString("base64url") !== token) return { ok: false, reason: "cursor does not round-trip" };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, reason: "cursor is not JSON" };
  }
  if (!isPlainObject(parsed)) return { ok: false, reason: "cursor is not an object" };
  if (parsed.v !== 1) return { ok: false, reason: `cursor version ${JSON.stringify(parsed.v)} is not 1` };
  if (typeof parsed.schema !== "string" || parsed.schema !== GRAPH_PROJECTION_SCHEMA_VERSION) {
    return { ok: false, reason: `cursor was minted by ${JSON.stringify(parsed.schema)}, not ${GRAPH_PROJECTION_SCHEMA_VERSION}` };
  }
  if (typeof parsed.view !== "string" || !(PROJECTION_VIEWS as readonly string[]).includes(parsed.view)) {
    return { ok: false, reason: "cursor names an unknown view" };
  }
  if (typeof parsed.afterId !== "string" || parsed.afterId === "") return { ok: false, reason: "cursor carries no afterId" };
  if (parsed.afterMs !== null && typeof parsed.afterMs !== "number") return { ok: false, reason: "cursor afterMs is neither a number nor null" };
  if (typeof parsed.fingerprint !== "string") return { ok: false, reason: "cursor carries no fingerprint" };
  return {
    ok: true,
    payload: {
      v: 1,
      schema: parsed.schema,
      view: parsed.view as ProjectionView,
      graphId: typeof parsed.graphId === "string" ? parsed.graphId : null,
      fingerprint: parsed.fingerprint,
      afterMs: parsed.afterMs as number | null,
      afterId: parsed.afterId,
    },
  };
}

/** Exported for the checker/test so a cursor is built by the SAME encoder the API uses. */
export function mintProjectionCursor(input: {
  view: ProjectionView;
  graphId: string | null;
  fingerprint: string;
  afterMs: number | null;
  afterId: string;
}): string {
  return encodeCursor({ v: 1, schema: GRAPH_PROJECTION_SCHEMA_VERSION, ...input });
}

// ── QUERY NORMALISATION ────────────────────────────────────────────────────────────────────

/**
 * Which query fields each view can actually answer. A field a view cannot answer is REFUSED, not
 * silently ignored: `nodeKind` on `themes` would otherwise look applied while every theme came
 * back, which is the 「answered as if absent」 failure the whole module exists to avoid.
 */
export const VIEW_QUERY_FIELDS: Readonly<Record<ProjectionView, readonly string[]>> = Object.freeze({
  timeline: Object.freeze(["view", "workspaceScope", "from", "to", "clock", "themeId", "relationKind", "nodeKind", "includeUnknown", "limit", "cursor"]),
  themes: Object.freeze(["view", "workspaceScope", "from", "to", "clock", "themeId", "limit", "cursor"]),
  relations: Object.freeze(["view", "workspaceScope", "from", "to", "clock", "themeId", "relationKind", "limit", "cursor"]),
  residuals: Object.freeze(["view", "workspaceScope", "from", "to", "clock", "themeId", "limit", "cursor"]),
});

type Normalized = { ok: true; query: NormalizedProjectionQuery } | { ok: false; code: ProjectionRefusalCode; reason: string };

function normalizeQuery(raw: ProjectionQuery): Normalized {
  if (!isPlainObject(raw)) return { ok: false, code: "PROJECTION_QUERY_INVALID", reason: "query must be a plain object" };
  for (const key of Object.keys(raw)) {
    if (!QUERY_FIELDS.has(key)) {
      return {
        ok: false,
        code: "PROJECTION_UNKNOWN_FIELD",
        reason: `${JSON.stringify(key)} is not a projection-query field — answering it as if it were absent would return rows the caller did not ask for`,
      };
    }
  }
  if (typeof raw.view !== "string" || !(PROJECTION_VIEWS as readonly string[]).includes(raw.view)) {
    return { ok: false, code: "PROJECTION_VIEW_UNKNOWN", reason: `view must be one of ${PROJECTION_VIEWS.join("|")}, got ${JSON.stringify(raw.view)}` };
  }
  const allowed = VIEW_QUERY_FIELDS[raw.view as ProjectionView];
  for (const key of Object.keys(raw)) {
    if (allowed.includes(key)) continue;
    const value = raw[key];
    // A field carried as `null` (or the `includeUnknown: false` default) is NOT a request — an
    // adapter that always emits the full field set is not asking the view to answer it. A non-null
    // value IS a request, and a view that cannot evaluate it must refuse rather than ignore it.
    if (value === null || value === undefined) continue;
    if (key === "includeUnknown" && value === false) continue;
    return {
      ok: false,
      code: "PROJECTION_QUERY_INVALID",
      reason: `${JSON.stringify(key)}=${JSON.stringify(value)} is not a ${raw.view}-view field (a view only answers what it can evaluate)`,
    };
  }
  const clock = raw.clock ?? "event";
  if (!(H.HISTORY_CLOCKS as readonly string[]).includes(clock)) {
    return { ok: false, code: "PROJECTION_QUERY_INVALID", reason: `clock must be one of ${H.HISTORY_CLOCKS.join("|")}, got ${JSON.stringify(clock)}` };
  }
  if (raw.workspaceScope !== undefined && raw.workspaceScope !== null && (typeof raw.workspaceScope !== "string" || raw.workspaceScope.trim() === "")) {
    return { ok: false, code: "PROJECTION_QUERY_INVALID", reason: "workspaceScope must be a non-empty string when given" };
  }
  let fromMs: number | null = null;
  let toMs: number | null = null;
  for (const [field, edge] of [
    ["from", "from"],
    ["to", "to"],
  ] as const) {
    const value = raw[field];
    if (value === undefined || value === null) continue;
    const bound = H.boundInstant(value, edge);
    if (bound === null) return { ok: false, code: "PROJECTION_BOUND_INVALID", reason: `${field} ${JSON.stringify(value)} is not a contract date literal` };
    if (field === "from") fromMs = bound.ms;
    else toMs = bound.ms;
  }
  if (fromMs !== null && toMs !== null && fromMs > toMs) {
    return { ok: false, code: "PROJECTION_RANGE_INVERTED", reason: `from (${raw.from}) is after to (${raw.to})` };
  }
  if (raw.relationKind !== undefined && raw.relationKind !== null && !(G.GRAPH_RELATION_KINDS as readonly string[]).includes(raw.relationKind)) {
    return { ok: false, code: "PROJECTION_QUERY_INVALID", reason: `${JSON.stringify(raw.relationKind)} is not a relation kind` };
  }
  if (raw.nodeKind !== undefined && raw.nodeKind !== null && !(G.GRAPH_NODE_KINDS as readonly string[]).includes(raw.nodeKind)) {
    return { ok: false, code: "PROJECTION_QUERY_INVALID", reason: `${JSON.stringify(raw.nodeKind)} is not a node kind` };
  }
  if (raw.themeId !== undefined && raw.themeId !== null && (typeof raw.themeId !== "string" || raw.themeId.trim() === "")) {
    return { ok: false, code: "PROJECTION_QUERY_INVALID", reason: "themeId must be a non-empty string when given" };
  }
  if (raw.includeUnknown !== undefined && typeof raw.includeUnknown !== "boolean") {
    return { ok: false, code: "PROJECTION_QUERY_INVALID", reason: "includeUnknown must be a boolean" };
  }
  let limit = raw.limit ?? PROJECTION_PAGE_DEFAULT_LIMIT;
  if (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > PROJECTION_PAGE_MAX_LIMIT) {
    return {
      ok: false,
      code: "PROJECTION_LIMIT_INVALID",
      reason: `limit must be an integer in 1..${PROJECTION_PAGE_MAX_LIMIT}, got ${JSON.stringify(raw.limit)}`,
    };
  }
  let cursor: string | null = raw.cursor ?? null;
  if (cursor !== null && typeof cursor !== "string") {
    return { ok: false, code: "PROJECTION_CURSOR_INVALID", reason: "cursor must be a string or null" };
  }
  return {
    ok: true,
    query: {
      view: raw.view as ProjectionView,
      workspaceScope: (raw.workspaceScope as string | null | undefined) ?? null,
      from: (raw.from as string | null | undefined) ?? null,
      to: (raw.to as string | null | undefined) ?? null,
      clock,
      themeId: (raw.themeId as string | null | undefined) ?? null,
      relationKind: (raw.relationKind as G.RelationKind | null | undefined) ?? null,
      nodeKind: (raw.nodeKind as G.NodeKind | null | undefined) ?? null,
      includeUnknown: raw.includeUnknown === true,
      limit,
      cursor,
    },
  };
}

// ── RESULT SCAFFOLDING ─────────────────────────────────────────────────────────────────────

interface Scaffold {
  store: ProjectionStoreReading;
  coverage: G.Coverage;
  unknown: ProjectionUnknown;
  relationCount: number;
  relations: G.RelationReading;
  datePrecision: ProjectionDatePrecision;
  query: NormalizedProjectionQuery | null;
  clock: H.HistoryClock;
}

function scaffold(query: NormalizedProjectionQuery | null, view: ProjectionView, clock: H.HistoryClock, store: ProjectionStoreReading): Scaffold {
  return {
    store,
    coverage: unknownCoverage(store.workspaceScope ?? "no workspace read", "the projection did not reach a readable graph"),
    unknown: { state: "not-evaluated", items: [], count: 0, truncated: false, note: "no graph was read" },
    relationCount: 0,
    relations: { state: "unknown", relations: [], reason: "no graph was read, so no relation reading exists" },
    datePrecision: emptyDatePrecision(),
    query,
    clock,
  };
}

function baseResult(
  view: ProjectionView,
  state: ProjectionState,
  code: ProjectionRefusalCode | null,
  reason: string | null,
  parts: Scaffold,
): ProjectionResult {
  const basis = parts.clock === "observed" ? PROJECTION_TIME_BASIS.observed : PROJECTION_TIME_BASIS.event;
  return {
    schema: GRAPH_PROJECTION_SCHEMA_VERSION,
    contractVersion: G.GRAPH_CONTRACT_VERSION,
    state,
    code,
    reason,
    view,
    query: parts.query,
    store: parts.store,
    timeBasis: { clock: parts.clock, basis, perItemTimestamps: true, reportDisplayWindow: false },
    coverage: parts.coverage,
    unknown: parts.unknown,
    relationCount: parts.relationCount,
    relationScope: "store",
    relations: parts.relations,
    datePrecision: parts.datePrecision,
    rows: [],
    page: {
      limit: parts.query ? parts.query.limit : PROJECTION_PAGE_DEFAULT_LIMIT,
      returned: 0,
      total: 0,
      hasMore: false,
      cursor: parts.query ? parts.query.cursor : null,
      nextCursor: null,
      basis: "(sortMs,id)",
    },
    readings: {},
    authority: PROJECTION_AUTHORITY,
  };
}

/**
 * Read the store (or take the injected one) and run one projection view. Pure with respect to its
 * carriers: it never writes, never reads a clock, and the same inputs yield byte-identical output.
 */
export function projectView(input: ProjectionInput): ProjectionResult {
  const rawQuery = input ? input.query : null;
  const normalized = normalizeQuery(rawQuery as ProjectionQuery);
  const requestedView = isPlainObject(rawQuery) && typeof rawQuery.view === "string" && (PROJECTION_VIEWS as readonly string[]).includes(rawQuery.view)
    ? (rawQuery.view as ProjectionView)
    : "timeline";
  const requestedClock = isPlainObject(rawQuery) && rawQuery.clock === "observed" ? "observed" : "event";
  if (!normalized.ok) {
    const failure = normalized as Extract<Normalized, { ok: false }>;
    return baseResult(requestedView, "refused", failure.code, failure.reason, scaffold(null, requestedView, requestedClock, emptyStoreReading()));
  }
  const query = normalized.query;

  // ── 1. the graph store ──
  let reading: S.StoreReading | null = asStoreReading(input.store);
  const injectedFile = asStoreFile(input.store);
  if (injectedFile) {
    reading = { state: "ok", store: injectedFile, reason: null, issues: [], filePath: S.storeFileFor(input.root), derivedGraphId: injectedFile.graphId, declaredVersion: injectedFile.storeSchemaVersion, migratedFrom: null };
  } else if (!reading) {
    reading = S.readGraphStore(input.root);
  }
  const storeMeta: ProjectionStoreReading = {
    state: reading.state,
    filePath: reading.filePath,
    graphId: reading.store ? reading.store.graphId : null,
    workspaceScope: reading.store ? reading.store.workspaceScope : null,
    updatedAt: reading.store ? reading.store.updatedAt : null,
    nodeCount: reading.store ? Object.keys(reading.store.nodes ?? {}).length : 0,
    relationCount: reading.store ? Object.keys(reading.store.relations ?? {}).length : 0,
    sourceCount: reading.store ? Object.keys(reading.store.watermarks ?? {}).length : 0,
    fingerprint: reading.store ? S.combinedFingerprint(reading.store) : null,
  };
  if (reading.state !== "ok" || !reading.store) {
    const absent = reading.state === "absent";
    const parts = scaffold(query, query.view, query.clock, storeMeta);
    parts.coverage = unknownCoverage(input.root, `${reading.state}: ${reading.reason ?? "no reason recorded"}`);
    return baseResult(
      query.view,
      "not-evaluated",
      absent ? "PROJECTION_STORE_ABSENT" : "PROJECTION_STORE_NOT_READABLE",
      absent ? `no graph store exists at ${reading.filePath} yet — there is nothing to project` : `the graph store at ${reading.filePath} is ${reading.state}: ${reading.reason ?? "no reason recorded"}`,
      parts,
    );
  }
  const store = reading.store;

  // ── 2. the project scope ──
  if (query.workspaceScope !== null && query.workspaceScope !== store.workspaceScope) {
    const parts = scaffold(query, query.view, query.clock, storeMeta);
    parts.coverage = unknownCoverage(query.workspaceScope, "scope refused");
    return baseResult(
      query.view,
      "refused",
      "PROJECTION_SCOPE_MISMATCH",
      `requested workspaceScope ${JSON.stringify(query.workspaceScope)} but the store at ${reading.filePath} is ${JSON.stringify(store.workspaceScope)}`,
      parts,
    );
  }

  // ── 3. the shared readings every view carries ──
  const snapshot = S.snapshotDocument(store);
  const parts = scaffold(query, query.view, query.clock, storeMeta);
  const relations = storeRelationReading(store);
  parts.relations = relations;
  parts.relationCount = relations.relations.length;
  if (relations.state === "evaluated" && relations.relations.length === 0) {
    // 0 IS a reading; the count and the state are both present (they are the AC's pair).
    parts.relationCount = 0;
  }
  parts.coverage = snapshot.state === "ok" ? snapshot.document.coverage : unknownCoverage(store.workspaceScope, `the store could not project a document: ${snapshot.reason ?? "no reason recorded"}`);
  const storeUnknownItems: G.UnknownItem[] = snapshot.state === "ok" ? snapshot.document.unknown.items : [];
  const storeUnknownState: G.UnknownState = snapshot.state === "ok" ? snapshot.document.unknown.state : "not-evaluated";

  // datePrecision over the WHOLE store: the same denominator for every view.
  const storePrecision = emptyDatePrecision();
  for (const node of Object.values(store.nodes ?? {})) storePrecision.store.nodes[node.temporal.datePrecision] = (storePrecision.store.nodes[node.temporal.datePrecision] ?? 0) + 1;
  for (const relation of Object.values(store.relations ?? {})) storePrecision.store.relations[relation.datePrecision] = (storePrecision.store.relations[relation.datePrecision] ?? 0) + 1;

  const viewUnknown: G.UnknownItem[] = [];
  const readings: Record<string, unknown> = {};
  const ledgerResolution = query.view === "themes" ? resolveThemeLedger(input) : { ledger: null, state: "none" as const, reason: null };

  // ── 4. the view ──
  let rows: ProjectionRow[] = [];
  if (query.view === "timeline") rows = buildTimelineRows(store, query, viewUnknown, readings);
  else if (query.view === "themes") rows = buildThemeRows(store, query, ledgerResolution, viewUnknown, readings);
  else if (query.view === "relations") rows = buildRelationRows(store, query, viewUnknown, readings);
  else rows = buildResidualRows(input, store, query, viewUnknown, readings);

  if (rows === null) {
    // A sub-read refused (PEC-005's own refusal). Refusing here is the point: answering a time
    // question the history layer would not answer would be a second, quieter time judgement.
    parts.coverage = unknownCoverage(store.workspaceScope, "the history query refused");
    const result = baseResult(query.view, "refused", "PROJECTION_HISTORY_REFUSED", String(readings.historyRefusal ?? "the history query refused"), parts);
    result.readings = readings;
    return result;
  }

  // ── 5. datePrecision over THIS view's rows ──
  storePrecision.rows = { nodes: precisionCounts(), relations: precisionCounts() };
  for (const row of rows) {
    const bucket = row.view === "relations" ? storePrecision.rows.relations : storePrecision.rows.nodes;
    bucket[row.datePrecision] = (bucket[row.datePrecision] ?? 0) + 1;
    if (row.sortMs === null) storePrecision.undatedRowCount += 1;
  }
  parts.datePrecision = storePrecision;

  // ── 6. paginate ──
  const fingerprint = projectionFingerprint(store, ledgerResolution.ledger);
  let after: { afterMs: number | null; afterId: string } | null = null;
  if (query.cursor) {
    const decoded = decodeCursor(query.cursor);
    if (!decoded.ok) {
      // `strictNullChecks` is off in this repo's tsconfig, so a boolean-literal discriminant does
      // not narrow — the cast states the arm the `!decoded.ok` branch already proves.
      const failure = decoded as Extract<typeof decoded, { ok: false }>;
      parts.coverage = unknownCoverage(store.workspaceScope, "the cursor was refused");
      return baseResult(query.view, "refused", "PROJECTION_CURSOR_INVALID", failure.reason, parts);
    }
    if (decoded.payload.view !== query.view) {
      parts.coverage = unknownCoverage(store.workspaceScope, "the cursor was refused");
      return baseResult(query.view, "refused", "PROJECTION_CURSOR_INVALID", `the cursor was minted for view ${decoded.payload.view}, not ${query.view}`, parts);
    }
    if (decoded.payload.graphId !== null && decoded.payload.graphId !== store.graphId) {
      parts.coverage = unknownCoverage(store.workspaceScope, "the cursor was refused");
      return baseResult(query.view, "refused", "PROJECTION_CURSOR_INVALID", `the cursor was minted against graph ${decoded.payload.graphId}, this store is ${store.graphId}`, parts);
    }
    if (decoded.payload.fingerprint !== fingerprint) {
      parts.coverage = unknownCoverage(store.workspaceScope, "the cursor is stale");
      return baseResult(
        query.view,
        "refused",
        "PROJECTION_CURSOR_STALE",
        "the graph changed after this cursor was minted — resuming would silently skip or repeat rows; restart from the first page",
        parts,
      );
    }
    after = { afterMs: decoded.payload.afterMs, afterId: decoded.payload.afterId };
  }

  const sorted = [...rows].sort(compareRows);
  const start = after === null ? 0 : sorted.findIndex((row) => compareRows(row, { sortMs: after!.afterMs, id: after!.afterId }) > 0);
  const startIndex = start < 0 ? sorted.length : start;
  const pageRows = sorted.slice(startIndex, startIndex + query.limit);
  const hasMore = startIndex + pageRows.length < sorted.length;
  const last = pageRows.length > 0 ? pageRows[pageRows.length - 1] : null;

  // ── 7. assemble ──
  const combinedUnknown = [...storeUnknownItems, ...viewUnknown];
  const truncated = combinedUnknown.length > PROJECTION_MAX_UNKNOWN_ITEMS;
  parts.unknown = {
    state: combinedUnknown.length > 0 ? "recorded" : storeUnknownState,
    items: combinedUnknown.slice(0, PROJECTION_MAX_UNKNOWN_ITEMS),
    count: combinedUnknown.length,
    truncated,
    note: truncated
      ? `unknown items capped at ${PROJECTION_MAX_UNKNOWN_ITEMS}; the count is the true total and this answer is incomplete`
      : storeUnknownState === "none-recorded" && viewUnknown.length === 0
        ? null
        : "every unknown item carries its own reason; none of them means false",
  };
  readings.unknownItemCount = combinedUnknown.length;
  readings.rowCount = pageRows.length;
  readings.totalRowCount = sorted.length;
  readings.relationReadingState = relations.state;
  readings.coverageState = parts.coverage.state;

  const result = baseResult(query.view, "ok", null, null, parts);
  result.rows = pageRows;
  result.page = {
    limit: query.limit,
    returned: pageRows.length,
    total: sorted.length,
    hasMore,
    cursor: query.cursor,
    nextCursor: hasMore && last ? mintProjectionCursor({ view: query.view, graphId: store.graphId, fingerprint, afterMs: last.sortMs, afterId: last.id }) : null,
    basis: "(sortMs,id)",
  };
  result.readings = readings;
  return result;
}

/** Run all four views over ONE store/ledger/decision input (the identity contract's natural
 *  check: the same record must carry the same id in every view). */
export function projectAll(input: Omit<ProjectionInput, "query"> & { query?: Omit<ProjectionQuery, "view"> }): Record<ProjectionView, ProjectionResult> {
  const out = {} as Record<ProjectionView, ProjectionResult>;
  for (const view of PROJECTION_VIEWS) out[view] = projectView({ ...input, query: { ...(input.query ?? {}), view } });
  return out;
}

// ── INCREMENTAL (DIRTY) QUERY ──────────────────────────────────────────────────────────────
//
// A consumer polling a large graph must not re-derive every unchanged source. PEC-003 already
// records a per-source `sourceFingerprint` on every watermark and a dirty ledger; this entry
// ANSWER those two facts — 「which sources changed since the last apply, and which ids must be
// recomputed」 — without touching the rows of a source whose fingerprint is unchanged.
//
// WHAT IT IS NOT: it is not a second store, a cache, or a journal replay. The ingest journal is
// CAPPED (`S.MAX_INGEST_RECORDS`) and therefore cannot answer a delta in general; `journalTruncated`
// says so explicitly instead of returning a short list that looks complete (硬规则 3b). The answer
// is derived from watermarks, which are NOT capped.
//
// COST BASIS (the property PEC-009 measures): the diff is O(presented sources) + O(ids owned by the
// changed sources). It never re-reads or re-derives an unchanged source's rows. Reading the store
// itself is still O(store bytes) — that is the carrier, not this routine, and PEC-009 reports the
// two terms separately rather than presenting their sum as a property of the delta.

export const PROJECTION_INCREMENTAL_SCHEMA_VERSION = "quay-pec-graph-projection-incremental/v1";

/** `unfingerprinted` is its own state on purpose: a source presented WITHOUT a fingerprint cannot
 *  be compared, so it must not borrow `unchanged` (「缺值 = 未查」，not 「为假」). */
export const SOURCE_DIFF_STATES = ["new", "changed", "unchanged", "absent", "unfingerprinted"] as const;
export type SourceDiffState = (typeof SOURCE_DIFF_STATES)[number];

export interface IncrementalSourceInput {
  sourceKey: string;
  /** The run's CURRENT fingerprint for this source. Absent/null = not compared (see state). */
  sourceFingerprint?: string | null;
}

export interface IncrementalSourceDiff {
  sourceKey: string;
  state: SourceDiffState;
  previousFingerprint: string | null;
  currentFingerprint: string | null;
  /** Ids this source contributed at its last apply — what a recompute would rewrite or prune. */
  nodeIds: string[];
  relationIds: string[];
  /** Dirty ledger node ids for this source; `null` inside the list = the WHOLE source is dirty. */
  dirtyNodeIds: (string | null)[];
  /** True when this source must be ingested again (new/changed/unfingerprinted, or dirty). */
  requiresIngest: boolean;
  reason: string | null;
}

export interface IncrementalProjectionReadings {
  basis: "watermark-fingerprint-diff";
  presentedSources: number;
  persistedSources: number;
  unchanged: number;
  changed: number;
  added: number;
  absent: number;
  unfingerprinted: number;
  requiresIngest: number;
  affectedNodeIds: string[];
  affectedRelationIds: string[];
  dirtyKeys: number;
  wholeSourceDirty: number;
  /** The ingest journal reached its cap: a journal-replay delta is NOT sound at this size. */
  journalTruncated: boolean;
  journalRecordCount: number;
  journalCap: number;
}

export interface IncrementalProjectionResult {
  schema: typeof PROJECTION_INCREMENTAL_SCHEMA_VERSION;
  state: ProjectionState;
  code: ProjectionRefusalCode | null;
  reason: string | null;
  graphId: string | null;
  sources: IncrementalSourceDiff[];
  readings: IncrementalProjectionReadings;
  authority: { writes: readonly string[] };
}

export interface IncrementalProjectionInput {
  root: string;
  sources: readonly IncrementalSourceInput[];
  /** Injected carrier (tests/consumers). Absent = read from `root`. */
  store?: S.GraphStoreFile | S.StoreReading | null;
  /** Report persisted sources absent from `sources` (default TRUE — an input that vanished must
   *  not keep contributing rows as if it were still covered). */
  includeAbsent?: boolean;
}

function emptyIncrementalReadings(): IncrementalProjectionReadings {
  return {
    basis: "watermark-fingerprint-diff",
    presentedSources: 0,
    persistedSources: 0,
    unchanged: 0,
    changed: 0,
    added: 0,
    absent: 0,
    unfingerprinted: 0,
    requiresIngest: 0,
    affectedNodeIds: [],
    affectedRelationIds: [],
    dirtyKeys: 0,
    wholeSourceDirty: 0,
    journalTruncated: false,
    journalRecordCount: 0,
    journalCap: S.MAX_INGEST_RECORDS,
  };
}

function incrementalResult(
  state: ProjectionState,
  code: ProjectionRefusalCode | null,
  reason: string | null,
  graphId: string | null,
  sources: IncrementalSourceDiff[],
  readings: IncrementalProjectionReadings,
): IncrementalProjectionResult {
  return { schema: PROJECTION_INCREMENTAL_SCHEMA_VERSION, state, code, reason, graphId, sources, readings, authority: { writes: [] } };
}

/**
 * Answer 「what changed」 for a run's input set. Read-only, clock-free: the same store + the same
 * `sources` yield byte-identical output.
 */
export function projectIncremental(input: IncrementalProjectionInput): IncrementalProjectionResult {
  const sources = input && Array.isArray(input.sources) ? input.sources : null;
  if (!sources) return incrementalResult("refused", "PROJECTION_QUERY_INVALID", "sources must be an array of {sourceKey, sourceFingerprint?}", null, [], emptyIncrementalReadings());
  const seen = new Set<string>();
  for (const source of sources) {
    if (!isPlainObject(source)) return incrementalResult("refused", "PROJECTION_QUERY_INVALID", "every source entry must be an object", null, [], emptyIncrementalReadings());
    if (typeof source.sourceKey !== "string" || source.sourceKey.trim() === "") {
      return incrementalResult("refused", "PROJECTION_QUERY_INVALID", `a source entry carries no sourceKey: ${JSON.stringify(source)}`, null, [], emptyIncrementalReadings());
    }
    if (seen.has(source.sourceKey)) {
      // A duplicate is two answers to one question; refusing beats picking the last one.
      return incrementalResult("refused", "PROJECTION_QUERY_INVALID", `sourceKey ${JSON.stringify(source.sourceKey)} is presented twice`, null, [], emptyIncrementalReadings());
    }
    seen.add(source.sourceKey);
  }

  // ── the graph store ──
  let reading: S.StoreReading | null = asStoreReading(input.store);
  const injectedFile = asStoreFile(input.store);
  if (injectedFile) {
    reading = { state: "ok", store: injectedFile, reason: null, issues: [], filePath: S.storeFileFor(input.root), derivedGraphId: injectedFile.graphId, declaredVersion: injectedFile.storeSchemaVersion, migratedFrom: null };
  } else if (!reading) {
    reading = S.readGraphStore(input.root);
  }
  if (reading.state !== "ok" || !reading.store) {
    const absent = reading.state === "absent";
    return incrementalResult(
      "not-evaluated",
      absent ? "PROJECTION_STORE_ABSENT" : "PROJECTION_STORE_NOT_READABLE",
      absent
        ? `no graph store exists at ${reading.filePath} yet — every source would look "new"; that is not a delta`
        : `the graph store at ${reading.filePath} is ${reading.state}: ${reading.reason ?? "no reason recorded"}`,
      null,
      [],
      emptyIncrementalReadings(),
    );
  }
  const store = reading.store;
  const watermarks = isPlainObject(store.watermarks) ? store.watermarks : {};
  const dirty = Array.isArray(store.dirty) ? store.dirty : [];
  const dirtyBySource = new Map<string, (string | null)[]>();
  for (const key of dirty) {
    if (!isPlainObject(key) || typeof key.sourceKey !== "string") continue;
    const list = dirtyBySource.get(key.sourceKey) ?? [];
    list.push(typeof key.nodeId === "string" ? key.nodeId : null);
    dirtyBySource.set(key.sourceKey, list);
  }

  const diffs: IncrementalSourceDiff[] = [];
  const affectedNodes = new Set<string>();
  const affectedRelations = new Set<string>();
  const readings = emptyIncrementalReadings();
  readings.persistedSources = Object.keys(watermarks).length;
  readings.presentedSources = sources.length;
  readings.dirtyKeys = dirty.length;
  readings.journalRecordCount = Array.isArray(store.ingests) ? store.ingests.length : 0;
  readings.journalTruncated = readings.journalRecordCount >= S.MAX_INGEST_RECORDS;

  const addAffected = (watermark: S.IngestWatermark | null): void => {
    for (const id of watermark?.nodeIds ?? []) affectedNodes.add(id);
    for (const id of watermark?.relationIds ?? []) affectedRelations.add(id);
  };

  for (const source of sources) {
    const watermark = watermarks[source.sourceKey] ?? null;
    const current = typeof source.sourceFingerprint === "string" && source.sourceFingerprint !== "" ? source.sourceFingerprint : null;
    const dirtyNodeIds = dirtyBySource.get(source.sourceKey) ?? [];
    const base = {
      sourceKey: source.sourceKey,
      previousFingerprint: watermark ? watermark.sourceFingerprint : null,
      currentFingerprint: current,
      nodeIds: watermark ? [...watermark.nodeIds] : [],
      relationIds: watermark ? [...watermark.relationIds] : [],
      dirtyNodeIds,
      requiresIngest: false,
      reason: null as string | null,
    };
    if (!watermark) {
      readings.added += 1;
      diffs.push({ ...base, state: "new", requiresIngest: true, reason: "no watermark: this source was never applied" });
    } else if (current === null) {
      readings.unfingerprinted += 1;
      addAffected(watermark);
      diffs.push({ ...base, state: "unfingerprinted", requiresIngest: true, reason: "presented without a fingerprint — equality cannot be judged, so it is NOT read as unchanged" });
    } else if (watermark.sourceFingerprint !== current) {
      readings.changed += 1;
      addAffected(watermark);
      diffs.push({ ...base, state: "changed", requiresIngest: true, reason: "fingerprint differs from the watermark" });
    } else if (dirtyNodeIds.length > 0) {
      // Same rule the store's own ingest short-circuit uses: a dirty source is not skipped even
      // when its fingerprint matches (PEC-003's `unchangedOutcome`).
      readings.unchanged += 1;
      addAffected(watermark);
      diffs.push({ ...base, state: "unchanged", requiresIngest: true, reason: `${dirtyNodeIds.length} dirty key(s) pending despite an unchanged fingerprint` });
    } else {
      readings.unchanged += 1;
      diffs.push({ ...base, state: "unchanged", requiresIngest: false, reason: null });
    }
    if (dirtyNodeIds.length > 0) {
      const whole = dirtyNodeIds.some((id) => id === null);
      if (whole) readings.wholeSourceDirty += 1;
      for (const id of dirtyNodeIds) if (typeof id === "string") affectedNodes.add(id);
    }
  }

  if (input.includeAbsent !== false) {
    for (const [sourceKey, watermark] of Object.entries(watermarks)) {
      if (seen.has(sourceKey)) continue;
      readings.absent += 1;
      addAffected(watermark);
      diffs.push({
        sourceKey,
        state: "absent",
        previousFingerprint: watermark.sourceFingerprint,
        currentFingerprint: null,
        nodeIds: [...watermark.nodeIds],
        relationIds: [...watermark.relationIds],
        dirtyNodeIds: [],
        requiresIngest: false,
        reason: "persisted source is absent from this run's inputs — its rows are STALE, not withdrawn",
      });
    }
  }

  readings.requiresIngest = diffs.filter((diff) => diff.requiresIngest).length;
  readings.affectedNodeIds = [...affectedNodes].sort();
  readings.affectedRelationIds = [...affectedRelations].sort();
  return incrementalResult("ok", null, null, store.graphId, diffs, readings);
}

// ── VIEW BUILDERS ──────────────────────────────────────────────────────────────────────────

function historyQueryOf(query: NormalizedProjectionQuery, extra: Partial<H.HistoryQuery> = {}): H.HistoryQuery {
  return {
    from: query.from,
    to: query.to,
    clock: query.clock,
    nodeKind: query.nodeKind,
    relationKind: query.relationKind,
    themeId: query.themeId,
    includeUnknown: query.includeUnknown,
    ...extra,
  };
}

function pushHistoryRefusal(readings: Record<string, unknown>, result: H.HistoryQueryResult): null {
  readings.historyRefusal = `${result.code ?? "refused"}: ${result.reason ?? "no reason recorded"}`;
  return null;
}

function buildTimelineRows(
  store: S.GraphStoreFile,
  query: NormalizedProjectionQuery,
  unknownItems: G.UnknownItem[],
  readings: Record<string, unknown>,
): ProjectionRow[] | null {
  // UNWINDOWED timeline: an undated row is still a row of the graph, so it is listed with
  // `datePrecision: "unknown"` and ordered last — that is what keeps the same record findable in
  // the timeline and in a theme/relation row (identity across views). WINDOWED timeline: the
  // opposite — an untimed row is never placed inside a window; it is NAMED in the unknown ledger
  // instead (PEC-005's rule, kept).
  const windowed = query.from !== null || query.to !== null;
  const history = H.queryHistory(store, historyQueryOf(query, { includeUnknown: query.includeUnknown || !windowed }));
  if (history.state === "refused") return pushHistoryRefusal(readings, history);
  const rows: ProjectionRow[] = [];
  for (const row of history.rows.nodes) {
    rows.push({
      id: row.id,
      view: "timeline",
      perspective: "node",
      kind: row.kind,
      label: row.label,
      sortMs: sortMsOf(row.eventAt, row.datePrecision),
      eventAt: row.eventAt,
      datePrecision: row.datePrecision,
      timeSource: row.timeSource,
      observedAt: row.observedAt,
    });
  }
  for (const row of history.rows.relations) {
    // `assertedAt` carries the literal "unknown" when the source recorded no instant; the
    // projection spells that as `null` + `datePrecision: "unknown"` rather than a string that a
    // consumer might parse as a date.
    const eventAt = row.eventAt === "unknown" ? null : row.eventAt;
    rows.push({
      id: row.id,
      view: "timeline",
      perspective: "relation",
      kind: row.kind,
      label: null,
      from: row.from,
      to: row.to,
      sortMs: sortMsOf(eventAt, row.datePrecision),
      eventAt,
      datePrecision: row.datePrecision,
      timeSource: "declared",
      observedAt: row.observedAt,
    });
  }
  // Undated rows are NOT dropped: they are named in the unknown ledger (and included as rows only
  // when the caller explicitly asked for that — PEC-005 already made that call).
  for (const item of history.unknown.items) {
    unknownItems.push({
      aspect: `${item.kind}:${item.aspect}`,
      reason: item.reason,
      affectedNodeIds: item.kind === "node" ? [item.id] : [],
    });
  }
  readings.history = {
    nodeCount: history.readings.nodeCount,
    relationCount: history.readings.relationCount,
    unknownCount: history.readings.unknownCount,
    outOfRangeCount: history.readings.outOfRangeCount,
    undecidedCount: history.readings.undecidedCount,
    filteredCount: history.readings.filteredCount,
    bodyNotRetainedCount: history.readings.bodyNotRetainedCount,
    snapshotEntryCount: history.readings.snapshotEntryCount,
    journalTruncated: history.readings.journalTruncated,
  };
  readings.undecidedCount = history.readings.undecidedCount;
  readings.outOfRangeCount = history.readings.outOfRangeCount;
  return rows;
}

function themeNodeOf(store: S.GraphStoreFile, themeNodeId: string): G.GraphNode | null {
  return store.nodes[themeNodeId] ?? null;
}

function buildThemeRows(
  store: S.GraphStoreFile,
  query: NormalizedProjectionQuery,
  ledgerResolution: ThemeLedgerResolution,
  unknownItems: G.UnknownItem[],
  readings: Record<string, unknown>,
): ProjectionRow[] | null {
  // The window (when one is asked for) is decided by PEC-005, not by a second comparison here.
  let inRange: Set<string> | null = null;
  let undated: Set<string> = new Set();
  if (query.from !== null || query.to !== null) {
    const history = H.queryHistory(store, historyQueryOf(query, { nodeKind: "theme", relationKind: null, themeId: null }));
    if (history.state === "refused") return pushHistoryRefusal(readings, history);
    inRange = new Set(history.rows.nodes.map((row) => row.id));
    undated = new Set(history.unknown.items.filter((item) => item.kind === "node").map((item) => item.id));
    readings.window = {
      inRangeThemeCount: inRange.size,
      undatedThemeCount: undated.size,
      outOfRangeCount: history.readings.outOfRangeCount,
      undecidedCount: history.readings.undecidedCount,
    };
  }

  // PEC-004's ledger: absent/not-evaluated states are reported, never papered over.
  const ledger = ledgerResolution.ledger;
  const ledgerState = ledgerResolution.state;
  const ledgerReason = ledgerResolution.reason;
  const identityAvailable = ledgerState === "ok" && ledger !== null;
  if (!identityAvailable) {
    unknownItems.push({
      aspect: "theme-identity-ledger",
      reason: `no readable theme-identity ledger (${ledgerState}${ledgerReason ? `: ${ledgerReason}` : ""}) — a theme's stable identity id is not evaluated; the store's own theme node id is still projected`,
      affectedNodeIds: [],
    });
  }
  const lineage = identityAvailable ? T.replayThemeLineage(ledger as T.ThemeIdentityLedger) : null;
  if (lineage && lineage.state !== "ok") {
    unknownItems.push({
      aspect: "theme-lineage",
      reason: `the ledger's event journal could not be replayed: ${lineage.reason ?? "no reason recorded"} — merge/split edges are not projected`,
      affectedNodeIds: [],
    });
  }
  readings.themeIdentity = {
    state: ledgerState,
    identityCount: identityAvailable ? Object.keys((ledger as T.ThemeIdentityLedger).identities).length : null,
    unresolvedCount: identityAvailable ? (ledger as T.ThemeIdentityLedger).unresolved.length : null,
    lineageState: lineage ? lineage.state : "not-evaluated",
    lineageEdgeCount: lineage && lineage.state === "ok" ? lineage.edges.length : null,
  };

  const projections = S.themeAnchorProjections(store);
  // ONE index for the whole view: `themeScope` used to walk the relation table twice per theme
  // row, so this loop was O(themes × relations) (PEC-009 measured 10.0× for a 3× input).
  const scopeIndex = H.buildThemeScopeIndex(store);
  const observations = T.observationsFromProjections(projections);
  const observationByNode = new Map(observations.map((observation) => [observation.themeNodeId, observation]));
  const rows: ProjectionRow[] = [];
  let filteredOut = 0;
  for (const projection of projections) {
    if (query.themeId !== null && projection.themeId !== query.themeId) {
      filteredOut += 1;
      continue;
    }
    const id = projection.themeNodeId;
    if (inRange !== null) {
      if (undated.has(id)) {
        unknownItems.push({
          aspect: "theme:event-time",
          reason: `theme ${id} carries no event instant, so it cannot be placed inside the requested window`,
          affectedNodeIds: [id],
        });
        continue;
      }
      if (!inRange.has(id)) {
        filteredOut += 1;
        continue;
      }
    }
    const node = themeNodeOf(store, id);
    const observation = observationByNode.get(id) ?? null;
    const identity = identityAvailable && observation
      ? T.identityOfObservation(ledger as T.ThemeIdentityLedger, observation)
      : { state: "not-evaluated" as const, id: null, reason: identityAvailable ? "no observation was derived for this theme node" : "no theme-identity ledger is readable" };
    const scope = H.themeScopeIn(scopeIndex, projection.themeId);
    const identityId = identity.id;
    const rowLineage: T.LineageEdge[] = [];
    if (lineage && lineage.state === "ok" && identityId !== null) {
      for (const edge of lineage.edges) if (edge.from === identityId || edge.to === identityId) rowLineage.push(edge);
    }
    const temporal = node ? node.temporal : { at: null, datePrecision: "unknown" as G.DatePrecision, timeSource: "unknown" as G.TimeSource, reason: null };
    if (temporal.at === null || temporal.datePrecision === "unknown") {
      unknownItems.push({
        aspect: "theme:event-time",
        reason: `theme ${id} carries no event instant — it is projected with datePrecision "unknown", never placed on an invented date`,
        affectedNodeIds: [id],
      });
    }
    rows.push({
      id,
      view: "themes",
      themeId: projection.themeId,
      title: projection.title,
      key: projection.key,
      identityId,
      identityState: identity.state,
      identityReason: identity.reason,
      anchors: observation ? observation.anchors : [],
      nodeIds: scope ? scope.nodeIds : [id],
      relationIds: scope ? scope.relationIds : [],
      lineage: rowLineage.sort((left, right) => (left.at + left.from).localeCompare(right.at + right.from)),
      evidenceRefCount: projection.evidenceRefs.length,
      unknown: observation ? observation.unknown : [],
      sortMs: sortMsOf(temporal.at, temporal.datePrecision),
      eventAt: temporal.at,
      datePrecision: temporal.datePrecision,
      timeSource: temporal.timeSource,
      observedAt: null,
    });
  }
  readings.themeCount = projections.length;
  readings.filteredThemeCount = filteredOut;
  return rows;
}

function buildRelationRows(
  store: S.GraphStoreFile,
  query: NormalizedProjectionQuery,
  unknownItems: G.UnknownItem[],
  readings: Record<string, unknown>,
): ProjectionRow[] | null {
  let scopeRelationIds: Set<string> | null = null;
  if (query.themeId !== null) {
    const scope = H.themeScope(store, query.themeId);
    if (scope === null) {
      unknownItems.push({
        aspect: "theme:absent",
        reason: `no theme node ${JSON.stringify(`theme:${query.themeId}`)} exists in the store — the theme filter matched no relation, which is different from a theme with zero relations`,
        affectedNodeIds: [],
      });
      readings.themeAbsent = true;
      return [];
    }
    scopeRelationIds = new Set(scope.relationIds);
  }

  let inRange: Set<string> | null = null;
  let undated: Set<string> = new Set();
  if (query.from !== null || query.to !== null) {
    const history = H.queryHistory(store, historyQueryOf(query, { nodeKind: null }));
    if (history.state === "refused") return pushHistoryRefusal(readings, history);
    inRange = new Set(history.rows.relations.map((row) => row.id));
    undated = new Set(history.unknown.items.filter((item) => item.kind === "relation").map((item) => item.id));
    readings.window = {
      inRangeRelationCount: inRange.size,
      undatedRelationCount: undated.size,
      outOfRangeCount: history.readings.outOfRangeCount,
      undecidedCount: history.readings.undecidedCount,
    };
  }

  const rows: ProjectionRow[] = [];
  let filteredOut = 0;
  for (const relation of Object.values(store.relations ?? {})) {
    if (query.relationKind !== null && relation.kind !== query.relationKind) {
      filteredOut += 1;
      continue;
    }
    if (scopeRelationIds !== null && !scopeRelationIds.has(relation.id)) {
      filteredOut += 1;
      continue;
    }
    if (inRange !== null) {
      if (undated.has(relation.id)) {
        unknownItems.push({
          aspect: "relation:event-time",
          reason: `relation ${relation.id} records no instant, so it cannot be placed inside the requested window`,
          affectedNodeIds: [relation.from, relation.to],
        });
        continue;
      }
      if (!inRange.has(relation.id)) {
        filteredOut += 1;
        continue;
      }
    }
    const evidenceOk = Array.isArray(relation.evidenceRefs) && relation.evidenceRefs.length > 0 && (G.EVIDENCE_TYPES as readonly string[]).includes(relation.evidenceType);
    if (relation.assertedAt === "unknown" || relation.datePrecision === "unknown") {
      unknownItems.push({
        aspect: "relation:event-time",
        reason: `relation ${relation.id} records no instant — it is projected with datePrecision "unknown", never placed on an invented date`,
        affectedNodeIds: [relation.from, relation.to],
      });
    }
    if (!evidenceOk) {
      unknownItems.push({
        aspect: "relation:evidence",
        reason: `relation ${relation.id} carries no re-readable evidence (evidenceType=${JSON.stringify(relation.evidenceType)}, refs=${Array.isArray(relation.evidenceRefs) ? relation.evidenceRefs.length : "absent"})`,
        affectedNodeIds: [relation.from, relation.to],
      });
    }
    rows.push({
      id: relation.id,
      view: "relations",
      kind: relation.kind,
      from: relation.from,
      to: relation.to,
      evidenceType: relation.evidenceType,
      evidenceRefs: relation.evidenceRefs,
      evidenceOk,
      note: relation.note ?? null,
      sortMs: sortMsOf(relation.assertedAt, relation.datePrecision),
      eventAt: relation.assertedAt === "unknown" ? null : relation.assertedAt,
      datePrecision: relation.datePrecision,
      timeSource: relation.assertedAt === "unknown" ? "unknown" : "declared",
      observedAt: null,
    });
  }
  const byKind: Record<string, number> = {};
  for (const row of rows) if (row.view === "relations") byKind[row.kind] = (byKind[row.kind] ?? 0) + 1;
  readings.storeRelationCount = Object.keys(store.relations ?? {}).length;
  readings.filteredRelationCount = filteredOut;
  readings.byKind = byKind;
  readings.edgesWithoutEvidence = rows.filter((row) => row.view === "relations" && !row.evidenceOk).length;
  return rows;
}

function subjectOfResidual(
  store: S.GraphStoreFile,
  residualId: string,
  decisions: ProjectionDecisions | null,
): { subjectId: string; kind: "goal" | "theme" | "task" | null; source: "relation" | "supplied" } | null {
  const supplied = decisions && decisions.subjectOfResidual ? decisions.subjectOfResidual[residualId] : undefined;
  if (typeof supplied === "string" && supplied !== "") {
    const kind = supplied.startsWith("goal:") ? "goal" : supplied.startsWith("theme:") ? "theme" : supplied.startsWith("task:") ? "task" : null;
    return { subjectId: supplied, kind, source: "supplied" };
  }
  const candidates = Object.values(store.relations ?? {})
    .filter((relation) => relation.from === residualId)
    .map((relation) => relation.to)
    .filter((target) => target.startsWith("goal:") || target.startsWith("theme:") || target.startsWith("task:"))
    .sort();
  if (candidates.length === 0) return null;
  const preferred = candidates.find((target) => target.startsWith("goal:")) ?? candidates[0];
  const kind = preferred.startsWith("goal:") ? "goal" : preferred.startsWith("theme:") ? "theme" : "task";
  return { subjectId: preferred, kind, source: "relation" };
}

function buildResidualRows(
  input: ProjectionInput,
  store: S.GraphStoreFile,
  query: NormalizedProjectionQuery,
  unknownItems: G.UnknownItem[],
  readings: Record<string, unknown>,
): ProjectionRow[] | null {
  let scopeNodeIds: Set<string> | null = null;
  if (query.themeId !== null) {
    const scope = H.themeScope(store, query.themeId);
    if (scope === null) {
      unknownItems.push({
        aspect: "theme:absent",
        reason: `no theme node ${JSON.stringify(`theme:${query.themeId}`)} exists in the store — the theme filter matched no residual, which is different from a theme with zero residuals`,
        affectedNodeIds: [],
      });
      readings.themeAbsent = true;
      return [];
    }
    scopeNodeIds = new Set(scope.nodeIds);
  }

  let inRange: Set<string> | null = null;
  let undated: Set<string> = new Set();
  if (query.from !== null || query.to !== null) {
    const history = H.queryHistory(store, historyQueryOf(query, { nodeKind: "residual", relationKind: null, themeId: null }));
    if (history.state === "refused") return pushHistoryRefusal(readings, history);
    inRange = new Set(history.rows.nodes.map((row) => row.id));
    undated = new Set(history.unknown.items.filter((item) => item.kind === "node").map((item) => item.id));
    readings.window = {
      inRangeResidualCount: inRange.size,
      undatedResidualCount: undated.size,
      outOfRangeCount: history.readings.outOfRangeCount,
      undecidedCount: history.readings.undecidedCount,
    };
  }

  const decisions = input.decisions ?? null;
  const claimLayer = decisions ? C.readClaimLayer(store) : null;
  const allResiduals = decisions ? C.residualReadings(store) : null;
  const at = input.at ?? null;

  const rows: ProjectionRow[] = [];
  const decisionCounts: Record<string, number> = {};
  const closureCounts = { open: 0, closed: 0, unknown: 0 };
  let filteredOut = 0;
  for (const residual of C.residualReadings(store)) {
    if (scopeNodeIds !== null && !scopeNodeIds.has(residual.residualId)) {
      filteredOut += 1;
      continue;
    }
    if (inRange !== null) {
      if (undated.has(residual.residualId)) {
        unknownItems.push({
          aspect: "residual:event-time",
          reason: `residual ${residual.residualId} carries no event instant, so it cannot be placed inside the requested window`,
          affectedNodeIds: [residual.residualId],
        });
        continue;
      }
      if (!inRange.has(residual.residualId)) {
        filteredOut += 1;
        continue;
      }
    }
    const closure = C.residualClosureOf(residual.state);
    closureCounts[closure] += 1;
    if (residual.state === "unknown") {
      unknownItems.push({
        aspect: "residual:state",
        reason: `residual ${residual.residualId} carries a closure word outside ${C.RESIDUAL_STATES.join("|")} — it is neither open nor closed`,
        affectedNodeIds: [residual.residualId],
      });
    }
    if (residual.evidenceRefs.length === 0) {
      unknownItems.push({
        aspect: "residual:evidence",
        reason: `residual ${residual.residualId} carries no re-readable evidenceRefs — its description is not supported by a citation`,
        affectedNodeIds: [residual.residualId],
      });
    }
    const subject = subjectOfResidual(store, residual.residualId, decisions);
    let decision: ResidualProjectionRow["decision"];
    if (!decisions) {
      decision = {
        kind: "not-evaluated",
        assessmentState: null,
        conflict: false,
        reason: "no decision source was supplied (task statuses / acceptances / adverse signals are all 'not looked'); the residual's own closure state is still projected",
      };
    } else if (!subject) {
      decision = {
        kind: "not-evaluated",
        assessmentState: null,
        conflict: false,
        reason: "no relation links this residual to a goal/theme/task, so its subject's decision cannot be read",
      };
    } else if (subject.kind === null) {
      decision = { kind: "not-evaluated", assessmentState: null, conflict: false, reason: "the linked subject kind is not assessable" };
    } else {
      const statuses = decisions.taskStatuses;
      let taskStatus: A.TaskStatusReading | null | undefined;
      if (statuses === undefined) taskStatus = undefined;
      else {
        const match = statuses.find((reading) => (reading.subjectId ?? `task:${reading.taskId}`) === subject.subjectId || `task:${reading.taskId}` === subject.subjectId);
        taskStatus = match ?? null;
      }
      const assessment = A.assessStatus({
        subject: { subjectId: subject.subjectId, kind: subject.kind },
        taskStatus,
        claimLayer: claimLayer as C.ClaimLayerReading,
        residuals: allResiduals as C.ResidualReading[],
        acceptances: decisions.acceptances,
        adverseSignals: decisions.adverseSignals,
        evaluatedAt: at,
      });
      const state = assessment.state;
      const kind: ResidualDecisionKind =
        state === "done_with_open_evidence" ? "conflict" : state === "accepted" ? "accepted" : state === "done" ? "done" : state === "blocked" ? "blocked" : state === "open" ? "open" : "unknown";
      decision = {
        kind,
        assessmentState: state,
        conflict: assessment.conflict,
        reason: `PEC-007 assessment of ${subject.subjectId}: ${state} (done=${assessment.dimensions.done.value}, accepted=${assessment.dimensions.accepted.value}, open=${assessment.dimensions.open.value})`,
      };
    }
    decisionCounts[decision.kind] = (decisionCounts[decision.kind] ?? 0) + 1;
    const node = store.nodes[residual.residualId];
    const temporal = node ? node.temporal : { at: null, datePrecision: "unknown" as G.DatePrecision, timeSource: "unknown" as G.TimeSource, reason: null };
    if (temporal.at === null || temporal.datePrecision === "unknown") {
      unknownItems.push({
        aspect: "residual:event-time",
        reason: `residual ${residual.residualId} carries no event instant — it is projected with datePrecision "unknown", never placed on an invented date`,
        affectedNodeIds: [residual.residualId],
      });
    }
    rows.push({
      id: residual.residualId,
      view: "residuals",
      state: residual.state,
      closure,
      description: residual.description,
      category: residual.category,
      evidenceRefs: residual.evidenceRefs,
      subjectId: subject ? subject.subjectId : null,
      decision,
      sortMs: sortMsOf(temporal.at, temporal.datePrecision),
      eventAt: temporal.at,
      datePrecision: temporal.datePrecision,
      timeSource: temporal.timeSource,
      observedAt: null,
    });
  }
  readings.closureCounts = closureCounts;
  readings.decisionCounts = decisionCounts;
  readings.decisionSource = decisions ? "supplied" : "not-supplied";
  readings.filteredResidualCount = filteredOut;
  readings.claimLayerRelationCount = claimLayer ? claimLayer.relationCount : null;
  return rows;
}

// ── VOCABULARY AS DATA ─────────────────────────────────────────────────────────────────────

export function describeGraphProjection(): {
  version: string;
  views: readonly ProjectionView[];
  states: readonly ProjectionState[];
  refusalCodes: readonly ProjectionRefusalCode[];
  timeBasis: typeof PROJECTION_TIME_BASIS;
  authority: typeof PROJECTION_AUTHORITY;
  responseKeys: readonly string[];
  pageDefaults: { defaultLimit: number; maxLimit: number; maxUnknownItems: number };
  cursor: { encoding: "base64url(JSON)"; fields: string[]; stalePolicy: string };
  incremental: {
    version: string;
    entry: string;
    sourceStates: readonly SourceDiffState[];
    basis: IncrementalProjectionReadings["basis"];
    journalCap: number;
    costBasis: string;
    writes: readonly string[];
  };
  viewsOutsideContract: ProjectionView[];
} {
  return {
    version: GRAPH_PROJECTION_SCHEMA_VERSION,
    views: PROJECTION_VIEWS,
    states: PROJECTION_STATES,
    refusalCodes: PROJECTION_REFUSAL_CODES,
    timeBasis: PROJECTION_TIME_BASIS,
    authority: PROJECTION_AUTHORITY,
    responseKeys: PROJECTION_RESPONSE_KEYS,
    pageDefaults: {
      defaultLimit: PROJECTION_PAGE_DEFAULT_LIMIT,
      maxLimit: PROJECTION_PAGE_MAX_LIMIT,
      maxUnknownItems: PROJECTION_MAX_UNKNOWN_ITEMS,
    },
    cursor: {
      encoding: "base64url(JSON)",
      fields: ["v", "schema", "view", "graphId", "fingerprint", "afterMs", "afterId"],
      stalePolicy: "a cursor minted against a different graph fingerprint is REFUSED (PROJECTION_CURSOR_STALE), never silently resumed",
    },
    incremental: {
      version: PROJECTION_INCREMENTAL_SCHEMA_VERSION,
      entry: "projectIncremental({ root, sources })",
      sourceStates: SOURCE_DIFF_STATES,
      basis: "watermark-fingerprint-diff",
      journalCap: S.MAX_INGEST_RECORDS,
      costBasis: "O(presented sources + ids owned by changed sources); unchanged sources are never re-derived. Reading the store is O(store bytes) and is reported separately.",
      writes: [],
    },
    viewsOutsideContract: PROJECTION_VIEWS.filter((view) => !["timeline", "themes", "relations", "residuals"].includes(view)),
  };
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────

/** The flags that TAKE a value, spelled as the caller writes them — a CODE POSITION literal
 *  (`pec-010-handoff.mjs`'s contract-surface arm reads `"--root"` / `"--view"` out of this file, so the
 *  table spells the flag, not its key) — handed to the parser as DATA. */
const CLI_VALUED_FLAGS = ["--root", "--view", "--from", "--to", "--clock", "--theme", "--relation-kind", "--node-kind", "--limit", "--cursor"] as const;
/** The two pure booleans — a value after them is an input the CLI cannot read, not a value. */
const CLI_BOOLEAN_FLAGS = ["--json", "--include-unknown"] as const;
/** `parseFlags` keys its bag WITHOUT the `--` (it is the generic bag parser every Core verb shares). */
const flagName = (spelling: string): string => spelling.slice(2);

// Finding `parsecli-nine-divergent` (routine `semantic-dedup-scan`, runId
// `semantic-dedup-scan-1798717507069`): the hand-rolled token loop is gone. The flag TABLE above goes
// to this LAYER's one shared parser (`parseFlags`, the bag parser every Core verb uses), with
// `allowedFlags` on, so an unrecognized `--flag` is reported instead of silently accepted.
//
// ⛔ WHY NOT `plugin/scripts/gate-script-base.ts parseArgs`, which is what the other eight carriers of
// this finding now call: Core is the layer BELOW the plugin (the dependency runs plugin → Core, never
// back), and `plugin/scripts/import-graph-check.ts` ratchets `packages/** → plugin/**` edges at ZERO.
// Importing the plugin's parser from here would be exactly that reverse edge. The parser therefore
// lives in the ONE place both layers may import in the legal direction: the zero-import kernel leaf
// `packages/quay/src/kernel/argv-flags.ts`. `cli/flags.ts` re-exports that same function object, so the
// repo still holds exactly ONE `parseFlags`; ⛔ this import must stay pointed at the KERNEL leaf —
// routing it through `cli/flags.ts` re-closes the `semantic/graph → cli → … → semantic/graph`
// directory cycle that `packages/quay/test/directory-cycle.test.mjs` (arm 1, a paid ratchet at `[]`)
// reds on, and that cycle is invisible at the file level because no single file pair loops.
function parseCli(argv: string[]): { ok: true; options: Record<string, unknown> } | { ok: false; reason: string } {
  const allowed = new Set<string>([...CLI_VALUED_FLAGS, ...CLI_BOOLEAN_FLAGS].map(flagName));
  const { flags, positional, unknownFlags } = parseFlags(argv, { allowedFlags: allowed });
  // Both "an undeclared flag" and "a bare token" are input this CLI cannot read; ⛔ neither may fall
  // through to a default (硬规则 3b).
  if (unknownFlags.length > 0) return { ok: false, reason: `unknown argument ${JSON.stringify(`--${unknownFlags[0]}`)}` };
  if (positional.length > 0) return { ok: false, reason: `unknown argument ${JSON.stringify(positional[0])}` };
  for (const spelling of CLI_BOOLEAN_FLAGS) {
    // `parseFlags` reads the token after an UNDECLARED-boolean flag as its value; for these two that
    // means the caller wrote `--json <token>`, which is not a spelling this CLI accepts.
    const value = flags[flagName(spelling)];
    if (value !== undefined && value !== true) return { ok: false, reason: `${spelling} requires no value` };
  }
  const options: Record<string, unknown> = { root: process.cwd(), view: "timeline", clock: "event", json: flags.json === true, includeUnknown: flags["include-unknown"] === true };
  for (const spelling of CLI_VALUED_FLAGS) {
    const name = flagName(spelling);
    if (flags[name] === undefined) continue;
    const value = flags[name];
    if (typeof value !== "string") return { ok: false, reason: `${spelling} requires a value` };
    const key = name.replace(/-([a-z])/g, (_match, letter: string) => letter.toUpperCase());
    options[key] = key === "limit" ? Number(value) : value;
  }
  return { ok: true, options };
}

function main(argv: string[]): void {
  const parsed = parseCli(argv);
  if (!parsed.ok) {
    const failure = parsed as Extract<typeof parsed, { ok: false }>;
    process.stderr.write(`graph-projection: ${failure.reason}\n`);
    process.exit(2);
  }
  const options = parsed.options as Record<string, any>;
  const query: ProjectionQuery = {
    view: options.view,
    from: options.from ?? null,
    to: options.to ?? null,
    clock: options.clock,
    themeId: options.theme ?? null,
    relationKind: options.relationKind ?? null,
    nodeKind: options.nodeKind ?? null,
    includeUnknown: options.includeUnknown === true,
    limit: options.limit,
    cursor: options.cursor ?? null,
  };
  const result = projectView({ root: String(options.root), query });
  process.stdout.write(JSON.stringify(result, null, 2) + "\n");
  if (result.state === "ok") process.exit(0);
  process.exit(result.state === "refused" ? 2 : 3);
}

// Direct-invocation guard — the BUNDLE-SURVIVING pattern (`meta-store.ts`, `goal-store.ts`).
// `.endsWith("graph-projection.ts")` is true only when THIS source file is the entry script. It is
// false under the bundled `dist/quay.js`, where every inlined module shares ONE `import.meta.url`:
// a `path.resolve(argv[1]) === fileURLToPath(import.meta.url)` compare is TRUE there for every
// bundled module, so this CLI would fire on every `quay <verb>` and exit with
// `unknown argument "<verb>"` before the real verb ran (observed: `quay serve` ⇒
// `graph-projection: unknown argument "serve"`).
const isMain = process.argv[1] != null && process.argv[1].endsWith("graph-projection.ts");
if (isMain) {
  main(process.argv.slice(2));
}
