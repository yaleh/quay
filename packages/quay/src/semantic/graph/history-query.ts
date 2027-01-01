// history-query.ts — PEC-005: snapshots and time/theme/relation queries over the PEC-003 store.
//
// ── THE QUESTION THIS ANSWERS ─────────────────────────────────────────────────────────────────
// "At the moment I looked, what did the system KNOW, and what did it NOT know?" Answering that
// requires keeping THREE different things apart, because collapsing any two of them produces a
// confident answer that is simply false:
//
//   EVENT TIME     — when the thing the row describes actually happened. Carried by the row itself
//                    (`node.temporal.at` / `relation.assertedAt`) together with its
//                    `datePrecision`. PEC-002 already refused to flatten a day into a millisecond;
//                    this module is the consumer that would have been tempted to.
//   OBSERVED TIME  — when THIS system came to know the row: the `at` of the ingest-journal entry
//                    that wrote it. Never the same thing as event time (a task done last week may
//                    be ingested today), and the only clock an as-of snapshot may use.
//   DATE PRECISION — how wide the event-time claim is. A `day`-precision row denotes a 24-hour
//                    interval, not an instant; a range boundary that falls INSIDE that interval
//                    cannot be decided, and this module says so (`undecided-precision`) instead of
//                    picking a side.
//
// A row with no event time at all is not assigned one. It goes to the `unknown` ledger with the
// reason the producer recorded. Nothing here reads a file's mtime, the current clock, or the
// document's `createdAt` to fill a hole: those are exactly the fabrications this task exists to
// prevent (`Date.now`, `new Date`, `mtime` and `birthtime` do not appear in this file at all — the
// checker's `no-wall-clock` arm reads this source to prove it).
//
// ── SNAPSHOTS REFERENCE, THEY DO NOT COPY ────────────────────────────────────────────────────
// A snapshot is `{graphVersion, cutoff, journal prefix}` where every prefix entry carries the
// INGEST's metadata and the row IDS it wrote or pruned. No node label, no `attrs`, no evidence ref —
// so a snapshot of a 10 000-row graph costs the same as one of a 10-row graph, and a new ingest
// cannot change an older snapshot (entries after the cutoff are simply not in the prefix; the id is
// a hash of the prefix alone). The consequence is stated rather than hidden: because bodies are not
// copied, a row that a LATER ingest pruned cannot be reconstructed from a snapshot, and one whose
// body changed is rendered with its CURRENT body. Every result therefore carries
// `bodyBasis: "current-store"` plus each row's `observedAt`/`lastObservedAt`, so a reader can see
// that the SET is as-of while the TEXT may postdate the cutoff.
//
// ── WHAT A RESULT ALWAYS CARRIES ─────────────────────────────────────────────────────────────
// `coverage` (was this question answerable at all, and over what), `excluded` (every row that did
// NOT come back, with the row state that kept it out — enumerated words, never a bare boolean) and
// `agePrecision` counts. An empty `rows` array with `coverage.state: "full"` means "judged, nothing
// there"; the same empty array with `coverage.state: "unknown"` means "we could not look". Those two
// must never render alike (硬规则 3b).
//
// ── LAYERING ────────────────────────────────────────────────────────────────────────────────
// `semantic/` siblings only (`graph-contract.ts` = the vocabulary, `graph-store.ts` = the data) plus
// the kernel sha256 leaf. No storage backend, no network, no external graph database: the single
// file the PEC-003 store already owns is the whole substrate.

import * as G from "./contract/graph-contract.ts";
import * as S from "./graph-store.ts";
import { sha256Hex } from "../../kernel/sha256.ts";
import { stableStringify } from "../semantic-fingerprint.ts";

export const HISTORY_QUERY_SCHEMA_VERSION = "quay-pec-history-query/v1";

/** Which clock `from`/`to` are read on. Two clocks, never one (see the header): `event` = when it
 *  happened, `observed` = when we learned it. A query that does not say which clock it means is a
 *  query whose answer nobody can reproduce. */
export const HISTORY_CLOCKS = ["event", "observed"] as const;
export type HistoryClock = (typeof HISTORY_CLOCKS)[number];

/**
 * Every reason a row can be absent from `rows`. Closed set, because "not in the answer" has at least
 * six distinct causes and a single `included: false` would make six different facts one word.
 *   in-range            — present? no: this word is only used on `rows` entries via `rowState`
 *   out-of-range        — decided: its time is outside the requested window
 *   undecided-precision — the window boundary falls INSIDE this row's own precision interval
 *   unknown-time        — no event time was ever recorded (see `unknown` ledger)
 *   unobserved          — did not exist yet at `asOf`, or was withdrawn before it
 *   body-not-retained   — the snapshot knows the id, but the body was pruned later (snapshots
 *                         reference, they do not copy)
 *   filtered-by-theme   — outside the requested theme's scope
 *   filtered-by-kind    — not the requested node/relation kind
 */
export const HISTORY_ROW_STATES = [
  "in-range",
  "out-of-range",
  "undecided-precision",
  "unknown-time",
  "unobserved",
  "body-not-retained",
  "filtered-by-theme",
  "filtered-by-kind",
] as const;
export type HistoryRowState = (typeof HISTORY_ROW_STATES)[number];

/** The three-valued outcome of the QUERY (not of a row). `refused` is a malformed/unsatisfiable
 *  query, `not-evaluated` is a store that could not be read — neither is `ok`-with-empty-rows. */
export const HISTORY_RESULT_STATES = ["ok", "refused", "not-evaluated"] as const;
export type HistoryResultState = (typeof HISTORY_RESULT_STATES)[number];

/** Refusals. A query is refused rather than best-effort-answered when answering it would require
 *  guessing what the caller meant (a misspelled filter key silently returning EVERYTHING is the
 *  classic form of this — 硬规则 3b). */
export const HISTORY_REFUSAL_CODES = [
  "QUERY_UNKNOWN_FIELD",
  "QUERY_AS_OF_INVALID",
  "QUERY_BOUND_INVALID",
  "QUERY_RANGE_INVERTED",
  "QUERY_CLOCK_INVALID",
  "QUERY_THEME_UNKNOWN",
  "QUERY_RELATION_KIND_INVALID",
  "QUERY_NODE_KIND_INVALID",
  "QUERY_FLAG_NOT_BOOLEAN",
  "SNAPSHOT_TIME_INVALID",
  "STORE_NOT_READABLE",
] as const;
export type HistoryRefusalCode = (typeof HISTORY_REFUSAL_CODES)[number];

/** The width of a claim at each precision, in ms. `unknown` has no width, which is why it cannot be
 *  placed on a timeline at all — and why it is never given one. */
export const PRECISION_INTERVAL_MS: Readonly<Record<G.DatePrecision, number | null>> = {
  millisecond: 1,
  second: 1_000,
  minute: 60_000,
  hour: 3_600_000,
  day: 86_400_000,
  unknown: null,
};

/** Where a row's body came from. Stated on every result: the SET is as-of, the TEXT is current. */
export const HISTORY_BODY_BASIS = "current-store";

/** Bound on the enumerated non-result rows, so a pathological graph cannot turn a cockpit query into
 *  a megabyte of JSON. Truncation is itself reported (`excludedTruncated` / `unknown.truncated`) —
 *  a silently shortened list would read as "that is all there was". */
export const MAX_HISTORY_ROWS = 500;

const MS_ISO_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

// ── TIME PRIMITIVES ──────────────────────────────────────────────────────────────────────────

/** ms instant of a literal the contract accepts, or `null`. Bare dates are UTC midnight (the
 *  contract only accepts `Z`-suffixed forms and `YYYY-MM-DD`, so there is no offset ambiguity). */
export function instantOfLiteral(literal: unknown): number | null {
  if (G.precisionOfDateLiteral(literal) === null) return null;
  const ms = Date.parse(literal as string);
  return Number.isFinite(ms) ? ms : null;
}

/** The interval a literal DENOTES: `[start, end]` inclusive, or `null` when the precision is
 *  `unknown` (no width ⇒ no place on the timeline). This is the whole "don't invent precision"
 *  mechanism: a `day` literal denotes a day, not midnight. */
export function eventIntervalOf(literal: unknown, precision: G.DatePrecision): { start: number; end: number } | null {
  const width = PRECISION_INTERVAL_MS[precision];
  if (width === null) return null;
  const start = instantOfLiteral(literal);
  if (start === null) return null;
  return { start, end: start + width - 1 };
}

/** A range bound. `from` resolves to the START of its literal's interval, `to` to its END — so
 *  `to: "2026-12-27"` includes that whole day rather than only its first millisecond. Widening a
 *  caller's bound to the precision they wrote is not inventing precision; narrowing it would be. */
export function boundInstant(literal: unknown, edge: "from" | "to"): { ms: number; precision: G.DatePrecision } | null {
  const precision = G.precisionOfDateLiteral(literal);
  if (precision === null || precision === "unknown") return null;
  const interval = eventIntervalOf(literal, precision);
  if (interval === null) return null;
  return { ms: edge === "from" ? interval.start : interval.end, precision };
}

const ISO = (ms: number): string => new Date(ms).toISOString();

// ── ROW TIMING ───────────────────────────────────────────────────────────────────────────────

/** One row's event-time reading, straight off the row (never invented). */
export interface EventTimeReading {
  at: string | null;
  datePrecision: G.DatePrecision;
  timeSource: G.TimeSource;
  /** Why the instant is unknown; `null` when the row HAS an instant. */
  reason: string | null;
  interval: { start: number; end: number } | null;
}

/** One row's observation history, folded from the ingest journal. `dated: false` means no retained
 *  journal entry names this row — its observation time is UNKNOWN, not "now", and not "whenever the
 *  file was written". */
export interface ObservationReading {
  id: string;
  dated: boolean;
  firstObservedAt: string | null;
  lastObservedAt: string | null;
  firstIngestId: string | null;
  lastIngestId: string | null;
  sourceKey: string | null;
  removedAt: string | null;
  removedByIngestId: string | null;
}

export interface JournalReadings {
  entryCount: number;
  appliedCount: number;
  failedCount: number;
  /** `MAX_INGEST_RECORDS` caps the journal; a capped journal cannot date what fell off the front. */
  truncated: boolean;
  oldestAt: string | null;
  newestAt: string | null;
  /** Applied entries whose `at` is earlier than a previous entry's — legal (a retry may carry an
   *  explicit earlier time) but it means journal ORDER is not time order, so the snapshot selects
   *  by TIME and reports the disorder rather than assuming monotonicity. */
  outOfOrder: number;
  /** Applied entries that do not carry removal information (a store written before removals were
   *  journaled). Their as-of reading is a lower bound on what existed, and is reported as such. */
  entriesWithoutRemovalInfo: number;
}

export interface ObservedTimeline {
  nodes: Record<string, ObservationReading>;
  relations: Record<string, ObservationReading>;
  journal: JournalReadings;
  undatedNodeIds: string[];
  undatedRelationIds: string[];
}

/**
 * Fold the ingest journal into per-row observation readings. This is the ONLY source of observed
 * time: the journal is the store's own record of "this ingest wrote these ids at this instant".
 * For a row the journal does not mention, `dated` is false and every time field is `null` — the
 * caller must route it to `unknown`, not to the current time.
 */
export function observedTimeline(store: S.GraphStoreFile): ObservedTimeline {
  const nodes: Record<string, ObservationReading> = {};
  const relations: Record<string, ObservationReading> = {};
  const journal = store.ingests ?? [];

  const read = (table: Record<string, ObservationReading>, id: string): ObservationReading => {
    const existing = table[id];
    if (existing) return existing;
    const created: ObservationReading = {
      id,
      dated: false,
      firstObservedAt: null,
      lastObservedAt: null,
      firstIngestId: null,
      lastIngestId: null,
      sourceKey: null,
      removedAt: null,
      removedByIngestId: null,
    };
    table[id] = created;
    return created;
  };

  const mark = (table: Record<string, ObservationReading>, id: string, at: string, ingestId: string, sourceKey: string): void => {
    const row = read(table, id);
    row.dated = true;
    if (row.firstObservedAt === null) {
      row.firstObservedAt = at;
      row.firstIngestId = ingestId;
    }
    if (row.lastObservedAt === null || at >= row.lastObservedAt) {
      row.lastObservedAt = at;
      row.lastIngestId = ingestId;
    }
    row.sourceKey = sourceKey;
    // A row that is written again after being pruned is plainly present again.
    if (row.removedAt !== null && at >= row.removedAt) {
      row.removedAt = null;
      row.removedByIngestId = null;
    }
  };

  const markRemoved = (table: Record<string, ObservationReading>, id: string, at: string, ingestId: string): void => {
    const row = read(table, id);
    row.dated = true;
    if (row.removedAt === null || at >= row.removedAt) {
      row.removedAt = at;
      row.removedByIngestId = ingestId;
    }
  };

  let appliedCount = 0;
  let failedCount = 0;
  let outOfOrder = 0;
  let entriesWithoutRemovalInfo = 0;
  let newest: string | null = null;

  for (const entry of journal) {
    const at = typeof entry.at === "string" ? entry.at : null;
    if (at !== null) {
      if (newest !== null && at < newest) outOfOrder += 1;
      else newest = at;
    }
    if (entry.outcome !== "applied") {
      failedCount += 1;
      continue;
    }
    appliedCount += 1;
    if (at === null) continue;
    const ingestId = typeof entry.ingestId === "string" ? entry.ingestId : `ingest@${at}`;
    const sourceKey = typeof entry.sourceKey === "string" ? entry.sourceKey : "";
    for (const id of entry.recomputedNodeIds ?? []) mark(nodes, id, at, ingestId, sourceKey);
    for (const id of entry.recomputedRelationIds ?? []) mark(relations, id, at, ingestId, sourceKey);
    const removedNodes = entry.removedNodeIds;
    const removedRelations = entry.removedRelationIds;
    if (!Array.isArray(removedNodes) || !Array.isArray(removedRelations)) entriesWithoutRemovalInfo += 1;
    for (const id of removedNodes ?? []) markRemoved(nodes, id, at, ingestId);
    for (const id of removedRelations ?? []) markRemoved(relations, id, at, ingestId);
  }

  const oldest = journal.map((entry) => entry.at).filter((at): at is string => typeof at === "string").sort()[0] ?? null;

  const undated = (table: Record<string, ObservationReading>, ids: Iterable<string>): string[] =>
    [...ids].filter((id) => table[id] === undefined || !table[id].dated).sort();

  return {
    nodes,
    relations,
    journal: {
      entryCount: journal.length,
      appliedCount,
      failedCount,
      truncated: journal.length >= S.MAX_INGEST_RECORDS,
      oldestAt: oldest,
      newestAt: newest,
      outOfOrder,
      entriesWithoutRemovalInfo,
    },
    undatedNodeIds: undated(nodes, Object.keys(store.nodes ?? {})),
    undatedRelationIds: undated(relations, Object.keys(store.relations ?? {})),
  };
}

/** Observed time of one row, as an interval (all of its updates), or `null` when undated. */
function observedIntervalOf(row: ObservationReading | undefined): { start: number; end: number } | null {
  if (!row || !row.dated) return null;
  const start = instantOfLiteral(row.firstObservedAt);
  if (start === null) return null;
  const end = instantOfLiteral(row.lastObservedAt);
  return { start, end: end === null ? start : Math.max(end, start) };
}

// ── GRAPH VERSION + SNAPSHOTS ───────────────────────────────────────────────────────────────

/** The identity of the graph state a snapshot refers to. `prefixDigest` hashes the journal PREFIX
 *  only, so appending an ingest does not rewrite the identity of an earlier snapshot. */
export interface GraphVersion {
  graphId: string;
  contractVersion: string;
  storeSchemaVersion: string;
  workspaceScope: string;
  storeUpdatedAt: string;
  journalLength: number;
  prefixDigest: string;
}

/** One journal event, as a REFERENCE: the ids it wrote or pruned, nothing else. */
export interface SnapshotEntry {
  ordinal: number;
  at: string;
  ingestId: string;
  sourceKey: string;
  outcome: string;
  nodeIds: string[];
  relationIds: string[];
  removedNodeIds: string[];
  removedRelationIds: string[];
}

export interface HistorySnapshot {
  snapshotId: string;
  /** The observed-time cutoff this snapshot answers for (inclusive). */
  at: string;
  /** Journal entries in the prefix; 0 = "before anything was ingested". */
  ordinal: number;
  graphVersion: GraphVersion;
  entries: SnapshotEntry[];
  counts: { entryCount: number; nodeRefs: number; relationRefs: number };
  coverage: G.Coverage;
}

export type SnapshotOutcome =
  | { state: "ok"; snapshot: HistorySnapshot }
  | { state: "not-evaluated"; code: HistoryRefusalCode; reason: string };

function sortedRecordCount(record: Record<string, unknown> | undefined): number {
  return record === null || record === undefined ? 0 : Object.keys(record).length;
}

/** The graph version of the whole store (the reference a query result points at). */
export function graphVersionOf(store: S.GraphStoreFile): GraphVersion {
  const entries = (store.ingests ?? []).map((entry) => ({
    at: entry.at,
    ingestId: entry.ingestId,
    outcome: entry.outcome,
    recomputedNodeIds: entry.recomputedNodeIds ?? [],
    recomputedRelationIds: entry.recomputedRelationIds ?? [],
  }));
  return {
    graphId: store.graphId,
    contractVersion: store.contractVersion,
    storeSchemaVersion: store.storeSchemaVersion,
    workspaceScope: store.workspaceScope,
    storeUpdatedAt: store.updatedAt,
    journalLength: (store.ingests ?? []).length,
    prefixDigest: `sha256:${sha256Hex(stableStringify(entries))}`,
  };
}

function nodeRefOf(entry: S.IngestRecord): SnapshotEntry {
  return {
    ordinal: 0,
    at: typeof entry.at === "string" ? entry.at : "",
    ingestId: typeof entry.ingestId === "string" ? entry.ingestId : "",
    sourceKey: typeof entry.sourceKey === "string" ? entry.sourceKey : "",
    outcome: typeof entry.outcome === "string" ? entry.outcome : "failed",
    nodeIds: [...(entry.recomputedNodeIds ?? [])].sort(),
    relationIds: [...(entry.recomputedRelationIds ?? [])].sort(),
    removedNodeIds: [...(entry.removedNodeIds ?? [])].sort(),
    removedRelationIds: [...(entry.removedRelationIds ?? [])].sort(),
  };
}

/**
 * The snapshot index: one entry per journal event, in journal order, each carrying only row IDS.
 * Building it is O(events); it never touches a node body, so the index of a large graph stays small
 * (the `reference-not-copy` arm proves it by searching the serialised index for node labels).
 */
export function buildSnapshotIndex(store: S.GraphStoreFile): {
  state: "ok" | "not-evaluated";
  entries: SnapshotEntry[];
  graphVersion: GraphVersion;
  coverage: G.Coverage;
  reason: string | null;
} {
  const graphVersion = graphVersionOf(store);
  const timeline = observedTimeline(store);
  const entries = (store.ingests ?? []).map((entry, ordinal) => ({ ...nodeRefOf(entry), ordinal }));

  const problems: string[] = [];
  if (timeline.journal.truncated) problems.push(`the ingest journal is at its ${S.MAX_INGEST_RECORDS}-entry cap, so its front has been dropped`);
  if (timeline.journal.entriesWithoutRemovalInfo > 0) {
    problems.push(`${timeline.journal.entriesWithoutRemovalInfo} applied ingest(s) carry no removal information`);
  }
  if (timeline.undatedNodeIds.length + timeline.undatedRelationIds.length > 0) {
    problems.push(
      `${timeline.undatedNodeIds.length + timeline.undatedRelationIds.length} row(s) present in the store are named by no retained ingest`,
    );
  }

  const includedSources = [...new Set(entries.map((entry) => entry.sourceKey).filter((key) => key !== ""))].sort();
  return {
    state: "ok",
    entries,
    graphVersion,
    reason: problems.length === 0 ? null : problems.join("; "),
    coverage: {
      state: problems.length === 0 ? "full" : "partial",
      scope: `journal prefix of graph ${store.graphId}`,
      includedSources,
      excludedSources: [],
      note:
        problems.length === 0
          ? `${entries.length} ingest event(s); every row in the store is dated by a retained entry`
          : problems.join("; "),
    },
  };
}

/**
 * The snapshot that answers "what was observed at or before `at`". With no `at`, the cutoff is the
 * LATEST instant the store itself records — `max(updatedAt, newest journal at)` — never the wall
 * clock, so the same store and query always produce the same snapshot. (Using `updatedAt` alone is
 * not enough: a store mutated in memory has not been re-written, so its `updatedAt` lags its own
 * journal, and "no cutoff" would then answer as if nothing had ever been ingested.)
 */
export function snapshotAt(store: S.GraphStoreFile, at?: string | null): SnapshotOutcome {
  const timelineForDefault = at === undefined || at === null ? observedTimeline(store) : null;
  const journalNewest = timelineForDefault?.journal.newestAt ?? null;
  const defaulted = at === undefined || at === null;
  // Compare by INSTANT, not by string: two ISO literals of different precision do not order
  // lexicographically the way their instants do.
  let cutoffLiteral: string | null = defaulted ? null : (at as string);
  if (defaulted) {
    for (const candidate of [store.updatedAt, journalNewest]) {
      if (typeof candidate !== "string") continue;
      const candidateMs = instantOfLiteral(candidate);
      if (candidateMs === null) continue;
      const chosenMs = cutoffLiteral === null ? null : instantOfLiteral(cutoffLiteral);
      if (chosenMs === null || candidateMs > chosenMs) cutoffLiteral = candidate;
    }
  }
  const cutoff = instantOfLiteral(cutoffLiteral);
  if (cutoff === null) {
    return { state: "not-evaluated", code: "SNAPSHOT_TIME_INVALID", reason: `${JSON.stringify(cutoffLiteral)} is not a contract date literal` };
  }
  const index = buildSnapshotIndex(store);
  const prefix = index.entries.filter((entry) => {
    const ms = instantOfLiteral(entry.at);
    return ms !== null && ms <= cutoff;
  });
  const last = prefix[prefix.length - 1] ?? null;
  const digest = `sha256:${sha256Hex(
    stableStringify({
      graphId: store.graphId,
      at: cutoffLiteral,
      entries: prefix.map((entry) => [entry.ordinal, entry.ingestId, entry.at, entry.nodeIds, entry.relationIds, entry.removedNodeIds, entry.removedRelationIds]),
    }),
  )}`;
  const nodeRefs = prefix.reduce((sum, entry) => sum + entry.nodeIds.length + entry.removedNodeIds.length, 0);
  const relationRefs = prefix.reduce((sum, entry) => sum + entry.relationIds.length + entry.removedRelationIds.length, 0);
  return {
    state: "ok",
    snapshot: {
      snapshotId: `snapshot-${digest.slice("sha256:".length, "sha256:".length + 16)}`,
      at: cutoffLiteral,
      ordinal: last === null ? 0 : last.ordinal + 1,
      graphVersion: index.graphVersion,
      entries: prefix,
      counts: { entryCount: prefix.length, nodeRefs, relationRefs },
      coverage: {
        ...index.coverage,
        scope: `journal prefix up to ${ISO(cutoff)} of graph ${store.graphId}`,
      },
    },
  };
}

/** Which ids the snapshot says existed, and which of those the store can still show a body for. */
export interface VisibleIds {
  /** Existed at the cutoff AND still in the store's tables. */
  nodeIds: string[];
  relationIds: string[];
  /** Withdrawn at or before the cutoff — they did not exist then, so nothing is missing. */
  removedNodeIds: string[];
  removedRelationIds: string[];
  /** Existed at the cutoff, but a LATER ingest pruned the body. The snapshot knows the id and
   *  nothing else: this is the visible price of "reference, don't copy". */
  bodyMissingNodeIds: string[];
  bodyMissingRelationIds: string[];
  /** Present in the store but named by no retained entry — their observed time is unknown. */
  undatedNodeIds: string[];
  undatedRelationIds: string[];
}

export function visibleIdsAt(store: S.GraphStoreFile, snapshot: HistorySnapshot): VisibleIds {
  const existedNodes = new Set<string>();
  const existedRelations = new Set<string>();
  const removedNodes = new Set<string>();
  const removedRelations = new Set<string>();
  for (const entry of snapshot.entries) {
    for (const id of entry.nodeIds) {
      existedNodes.add(id);
      removedNodes.delete(id);
    }
    for (const id of entry.relationIds) {
      existedRelations.add(id);
      removedRelations.delete(id);
    }
    for (const id of entry.removedNodeIds) {
      removedNodes.add(id);
      existedNodes.delete(id);
    }
    for (const id of entry.removedRelationIds) {
      removedRelations.add(id);
      existedRelations.delete(id);
    }
  }
  const timeline = observedTimeline(store);
  const nodes = store.nodes ?? {};
  const relations = store.relations ?? {};
  const existedNodeIds = [...existedNodes].sort();
  const existedRelationIds = [...existedRelations].sort();
  return {
    nodeIds: existedNodeIds.filter((id) => nodes[id] !== undefined),
    relationIds: existedRelationIds.filter((id) => relations[id] !== undefined),
    removedNodeIds: [...removedNodes].filter((id) => !existedNodes.has(id)).sort(),
    removedRelationIds: [...removedRelations].filter((id) => !existedRelations.has(id)).sort(),
    bodyMissingNodeIds: existedNodeIds.filter((id) => nodes[id] === undefined && !removedNodes.has(id)),
    bodyMissingRelationIds: existedRelationIds.filter((id) => relations[id] === undefined && !removedRelations.has(id)),
    undatedNodeIds: timeline.undatedNodeIds,
    undatedRelationIds: timeline.undatedRelationIds,
  };
}

// ── THE QUERY ───────────────────────────────────────────────────────────────────────────────

export interface HistoryQuery {
  /** Observed-time cutoff (inclusive). Defaults to the store's `updatedAt`. */
  asOf?: string | null;
  /** Event-time (or observed-time, see `clock`) window lower bound, inclusive. */
  from?: string | null;
  /** Window upper bound, inclusive, widened to the END of its own precision. */
  to?: string | null;
  clock?: HistoryClock;
  themeId?: string | null;
  relationKind?: G.RelationKind | null;
  nodeKind?: G.NodeKind | null;
  /** Include rows whose event time is unknown in `rows` as well as in the `unknown` ledger.
   *  Default `false`: an untimed row is never silently presented as part of a timed answer. */
  includeUnknown?: boolean;
}

/** ⛔ The `Graph` prefix names the OWNER: `domain-history/query.ts` declares a same-named
 *  `NormalizedQuery` over the domain-history query spec (different fields), so an unprefixed name
 *  would bind to whichever sibling the reader happened to open
 *  (`plugin/scripts/semantic-cross-package-name-collision-check.ts` keeps that at 0). */
export interface GraphHistoryQuery {
  asOf: string | null;
  from: string | null;
  to: string | null;
  fromMs: number | null;
  toMs: number | null;
  clock: HistoryClock;
  themeId: string | null;
  relationKind: G.RelationKind | null;
  nodeKind: G.NodeKind | null;
  includeUnknown: boolean;
}

export interface HistoryNodeRow {
  id: string;
  kind: G.NodeKind;
  label: string;
  rowState: "in-range";
  eventAt: string | null;
  datePrecision: G.DatePrecision;
  timeSource: G.TimeSource;
  observedAt: string | null;
  lastObservedAt: string | null;
  observedSource: string | null;
}

export interface HistoryRelationRow {
  id: string;
  kind: G.RelationKind;
  from: string;
  to: string;
  rowState: "in-range";
  eventAt: string;
  datePrecision: G.DatePrecision;
  observedAt: string | null;
  lastObservedAt: string | null;
  observedSource: string | null;
}

export interface HistoryExcludedRow {
  id: string;
  kind: "node" | "relation";
  rowState: Exclude<HistoryRowState, "in-range" | "unknown-time">;
  reason: string;
}

export interface HistoryUnknownItem {
  id: string;
  kind: "node" | "relation";
  /** Which clock is missing: `event-time` (the row never carried an instant) or `observed-time`
   *  (no retained ingest names the row). Two absences with two different remedies. */
  aspect: "event-time" | "observed-time";
  reason: string;
}

export interface HistoryQueryReadings {
  nodeCount: number;
  relationCount: number;
  unknownCount: number;
  excludedCount: number;
  outOfRangeCount: number;
  undecidedCount: number;
  unobservedCount: number;
  filteredCount: number;
  bodyNotRetainedCount: number;
  snapshotEntryCount: number;
  journalLength: number;
  journalTruncated: boolean;
  coverageState: G.CoverageState;
  precisionNodeCounts: Record<string, number>;
  precisionRelationCounts: Record<string, number>;
}

export interface HistoryQueryResult {
  state: HistoryResultState;
  code: HistoryRefusalCode | null;
  reason: string | null;
  schemaVersion: string;
  query: GraphHistoryQuery;
  graphVersion: GraphVersion | null;
  snapshot: { snapshotId: string; at: string; ordinal: number; entryCount: number } | null;
  bodyBasis: typeof HISTORY_BODY_BASIS;
  rows: { nodes: HistoryNodeRow[]; relations: HistoryRelationRow[] };
  excluded: HistoryExcludedRow[];
  excludedTruncated: boolean;
  unknown: { state: G.UnknownState; items: HistoryUnknownItem[]; nodeCount: number; relationCount: number; truncated: boolean };
  coverage: G.Coverage;
  datePrecision: { nodes: Record<string, number>; relations: Record<string, number> };
  readings: HistoryQueryReadings;
}

const QUERY_FIELDS = new Set(["asOf", "from", "to", "clock", "themeId", "relationKind", "nodeKind", "includeUnknown"]);

const emptyCounts = (): Record<string, number> => {
  const counts: Record<string, number> = {};
  for (const precision of G.DATE_PRECISIONS) counts[precision] = 0;
  return counts;
};

function refusedResult(query: HistoryQuery, code: HistoryRefusalCode, reason: string): HistoryQueryResult {
  return {
    state: "refused",
    code,
    reason,
    schemaVersion: HISTORY_QUERY_SCHEMA_VERSION,
    query: {
      asOf: typeof query?.asOf === "string" ? query.asOf : null,
      from: typeof query?.from === "string" ? query.from : null,
      to: typeof query?.to === "string" ? query.to : null,
      fromMs: null,
      toMs: null,
      clock: "event",
      themeId: typeof query?.themeId === "string" ? query.themeId : null,
      relationKind: null,
      nodeKind: null,
      includeUnknown: query?.includeUnknown === true,
    },
    graphVersion: null,
    snapshot: null,
    bodyBasis: HISTORY_BODY_BASIS,
    rows: { nodes: [], relations: [] },
    excluded: [],
    excludedTruncated: false,
    unknown: { state: "not-evaluated", items: [], nodeCount: 0, relationCount: 0, truncated: false },
    coverage: {
      state: "unknown",
      scope: "query refused before any read",
      includedSources: [],
      excludedSources: [],
      note: `${code}: ${reason}`,
    },
    datePrecision: { nodes: emptyCounts(), relations: emptyCounts() },
    readings: {
      nodeCount: 0,
      relationCount: 0,
      unknownCount: 0,
      excludedCount: 0,
      outOfRangeCount: 0,
      undecidedCount: 0,
      unobservedCount: 0,
      filteredCount: 0,
      bodyNotRetainedCount: 0,
      snapshotEntryCount: 0,
      journalLength: 0,
      journalTruncated: false,
      coverageState: "unknown",
      precisionNodeCounts: emptyCounts(),
      precisionRelationCounts: emptyCounts(),
    },
  };
}

type Normalized = { ok: true; query: GraphHistoryQuery } | { ok: false; code: HistoryRefusalCode; reason: string };

function normalizeQuery(query: HistoryQuery): Normalized {
  if (query === null || typeof query !== "object" || Array.isArray(query)) {
    return { ok: false, code: "QUERY_UNKNOWN_FIELD", reason: "query must be a plain object" };
  }
  for (const key of Object.keys(query)) {
    if (!QUERY_FIELDS.has(key)) {
      return {
        ok: false,
        code: "QUERY_UNKNOWN_FIELD",
        reason: `${JSON.stringify(key)} is not a history-query field — answering it as if it were absent would return rows the caller did not ask for`,
      };
    }
  }
  const clock = query.clock ?? "event";
  if (!(HISTORY_CLOCKS as readonly string[]).includes(clock)) {
    return { ok: false, code: "QUERY_CLOCK_INVALID", reason: `clock must be one of ${HISTORY_CLOCKS.join("|")}, got ${JSON.stringify(clock)}` };
  }
  if (query.includeUnknown !== undefined && typeof query.includeUnknown !== "boolean") {
    return { ok: false, code: "QUERY_FLAG_NOT_BOOLEAN", reason: "includeUnknown must be a boolean" };
  }
  if (query.asOf !== undefined && query.asOf !== null) {
    if (instantOfLiteral(query.asOf) === null) {
      return { ok: false, code: "QUERY_AS_OF_INVALID", reason: `asOf ${JSON.stringify(query.asOf)} is not a contract date literal` };
    }
  }
  let fromMs: number | null = null;
  let toMs: number | null = null;
  if (query.from !== undefined && query.from !== null) {
    const bound = boundInstant(query.from, "from");
    if (bound === null) return { ok: false, code: "QUERY_BOUND_INVALID", reason: `from ${JSON.stringify(query.from)} is not a contract date literal` };
    fromMs = bound.ms;
  }
  if (query.to !== undefined && query.to !== null) {
    const bound = boundInstant(query.to, "to");
    if (bound === null) return { ok: false, code: "QUERY_BOUND_INVALID", reason: `to ${JSON.stringify(query.to)} is not a contract date literal` };
    toMs = bound.ms;
  }
  if (fromMs !== null && toMs !== null && fromMs > toMs) {
    return { ok: false, code: "QUERY_RANGE_INVERTED", reason: `from (${query.from}) is after to (${query.to})` };
  }
  if (query.relationKind !== undefined && query.relationKind !== null && !(G.GRAPH_RELATION_KINDS as readonly string[]).includes(query.relationKind)) {
    return { ok: false, code: "QUERY_RELATION_KIND_INVALID", reason: `${JSON.stringify(query.relationKind)} is not a relation kind` };
  }
  if (query.nodeKind !== undefined && query.nodeKind !== null && !(G.GRAPH_NODE_KINDS as readonly string[]).includes(query.nodeKind)) {
    return { ok: false, code: "QUERY_NODE_KIND_INVALID", reason: `${JSON.stringify(query.nodeKind)} is not a node kind` };
  }
  if (query.themeId !== undefined && query.themeId !== null && (typeof query.themeId !== "string" || query.themeId.trim() === "")) {
    return { ok: false, code: "QUERY_THEME_UNKNOWN", reason: "themeId must be a non-empty string when given" };
  }
  return {
    ok: true,
    query: {
      asOf: query.asOf ?? null,
      from: query.from ?? null,
      to: query.to ?? null,
      fromMs,
      toMs,
      clock,
      themeId: query.themeId ?? null,
      relationKind: (query.relationKind ?? null) as G.RelationKind | null,
      nodeKind: (query.nodeKind ?? null) as G.NodeKind | null,
      includeUnknown: query.includeUnknown === true,
    },
  };
}

/** Node ids in a theme's scope: the theme node itself plus every node an edge connects to it. One
 *  hop, because that is what `belongs_to` asserts; a two-hop closure would quietly pull in a task's
 *  whole neighbourhood and call it "the theme".
 *
 *  ── WHY THE INDEX BELOW EXISTS (gap-theme-projection-quadratic-themescope-relations-scan) ──────
 *  The first shape of this function walked the WHOLE relation table TWICE per theme, so projecting
 *  the theme view was O(themes × relations) and measured 10.0× for a 3× input (PEC-009 bench,
 *  `projection.themes`). The scope only depends on the theme's own 1-hop neighbourhood, so the
 *  table walk is hoisted into `buildThemeScopeIndex` — built ONCE by the caller, read per row.
 *  The walk itself is not avoided, it is paid once: total work becomes O(relations + Σ degree over
 *  each theme's neighbourhood), which is output-sensitive — a theme that reaches k edges already
 *  RETURNS those k edges, so no cheaper answer exists. */
export interface ThemeScopeIndex {
  /** nodeId → every relation with that node at either end. Built in one pass over the table. */
  incident: Map<string, G.GraphRelation[]>;
  /** The store's node table, kept by reference: membership is the only thing scope asks of it. */
  nodes: S.GraphStoreFile["nodes"];
}

/** Build the per-query index `themeScopeIn` reads. One pass over `store.relations`, so N theme rows
 *  cost one table walk in total instead of N. Not a cache: it is built and dropped inside the
 *  projection call that needs it, and never persisted (PEC-008 AC4's no-new-storage constraint). */
export function buildThemeScopeIndex(store: S.GraphStoreFile): ThemeScopeIndex {
  const incident = new Map<string, G.GraphRelation[]>();
  for (const relation of Object.values(store.relations ?? {})) {
    for (const endpoint of [relation.from, relation.to]) {
      const list = incident.get(endpoint);
      if (list === undefined) incident.set(endpoint, [relation]);
      else list.push(relation);
    }
  }
  return { incident, nodes: store.nodes };
}

/** `themeScope` against a prebuilt index. Identical output, by construction: pass one used to add
 *  every edge touching the theme plus the theme itself; pass two used to add every edge whose BOTH
 *  endpoints were already in that set. A relation can only satisfy pass two if it touches a node in
 *  the set, so walking the neighbourhood's `incident` lists visits exactly the candidates pass two
 *  could have accepted — and no relation outside them can have both ends in the set. */
export function themeScopeIn(index: ThemeScopeIndex, themeId: string): { nodeIds: string[]; relationIds: string[] } | null {
  const themeNodeId = `theme:${themeId}`;
  if (!index.nodes || index.nodes[themeNodeId] === undefined) return null;
  const nodeIds = new Set<string>([themeNodeId]);
  const relationIds = new Set<string>();
  for (const relation of index.incident.get(themeNodeId) ?? []) {
    relationIds.add(relation.id);
    nodeIds.add(relation.from);
    nodeIds.add(relation.to);
  }
  for (const nodeId of nodeIds) {
    for (const relation of index.incident.get(nodeId) ?? []) {
      if (nodeIds.has(relation.from) && nodeIds.has(relation.to)) relationIds.add(relation.id);
    }
  }
  return { nodeIds: [...nodeIds].sort(), relationIds: [...relationIds].sort() };
}

/** One theme's scope, for the single-call sites (a query filter, not a per-row loop). A caller that
 *  projects MANY themes must build the index once and use `themeScopeIn` — calling this in a loop is
 *  the quadratic path this file no longer takes. */
export function themeScope(store: S.GraphStoreFile, themeId: string): { nodeIds: string[]; relationIds: string[] } | null {
  return themeScopeIn(buildThemeScopeIndex(store), themeId);
}

interface RangeDecision {
  state: "in-range" | "out-of-range" | "undecided-precision" | "unknown-time";
  detail: string;
}

/** Place one row's interval against the requested window. The `undecided-precision` case is the
 *  whole point: a day-wide claim that straddles the boundary is NOT in and NOT out. */
function decideRange(interval: { start: number; end: number } | null, fromMs: number | null, toMs: number | null, label: string): RangeDecision {
  if (interval === null) return { state: "unknown-time", detail: `${label} carries no instant and no precision to place it on a timeline` };
  if (fromMs === null && toMs === null) return { state: "in-range", detail: "no window requested" };
  const afterLower = fromMs === null || interval.end >= fromMs;
  const beforeUpper = toMs === null || interval.start <= toMs;
  if (!afterLower || !beforeUpper) {
    return {
      state: "out-of-range",
      detail: `${label} interval [${ISO(interval.start)}..${ISO(interval.end)}] does not intersect the requested window`,
    };
  }
  const contained = (fromMs === null || interval.start >= fromMs) && (toMs === null || interval.end <= toMs);
  if (!contained) {
    return {
      state: "undecided-precision",
      detail: `${label} interval [${ISO(interval.start)}..${ISO(interval.end)}] straddles the window boundary — the recorded precision cannot say which side it falls on`,
    };
  }
  return { state: "in-range", detail: `${label} interval [${ISO(interval.start)}..${ISO(interval.end)}] lies inside the window` };
}

/** The event-time reading of a row, straight off the row. */
function eventReadingOfNode(node: G.GraphNode): EventTimeReading {
  const temporal = node.temporal ?? { at: null, datePrecision: "unknown" as G.DatePrecision, timeSource: "unknown" as G.TimeSource, reason: null };
  return {
    at: temporal.at ?? null,
    datePrecision: temporal.datePrecision,
    timeSource: temporal.timeSource,
    reason: temporal.reason ?? null,
    interval: eventIntervalOf(temporal.at, temporal.datePrecision),
  };
}

function eventReadingOfRelation(relation: G.GraphRelation): EventTimeReading {
  return {
    at: relation.assertedAt ?? null,
    datePrecision: relation.datePrecision,
    timeSource: relation.assertedAt === "unknown" ? "unknown" : "declared",
    reason: relation.datePrecision === "unknown" ? "the relation records no instant (assertedAt carries the literal \"unknown\")" : null,
    interval: eventIntervalOf(relation.assertedAt, relation.datePrecision),
  };
}

/** Source key that owns a row, from the source watermarks (ownership, not "who wrote it last"). */
function ownerMaps(store: S.GraphStoreFile): { nodes: Record<string, string>; relations: Record<string, string> } {
  const nodes: Record<string, string> = {};
  const relations: Record<string, string> = {};
  for (const watermark of Object.values(store.watermarks ?? {})) {
    for (const id of watermark.nodeIds ?? []) nodes[id] = watermark.sourceKey;
    for (const id of watermark.relationIds ?? []) relations[id] = watermark.sourceKey;
  }
  return { nodes, relations };
}

/**
 * Run a history query. Deterministic: it reads only the store it is given and the query, never the
 * clock, never the filesystem, never the network.
 */
export function queryHistory(storeOrReading: S.GraphStoreFile | S.StoreReading, query: HistoryQuery): HistoryQueryResult {
  const reading: S.StoreReading | null =
    storeOrReading !== null && typeof storeOrReading === "object" && "state" in storeOrReading && "derivedGraphId" in storeOrReading
      ? (storeOrReading as S.StoreReading)
      : null;
  const store = reading === null ? (storeOrReading as S.GraphStoreFile) : reading.store;

  const normalized = normalizeQuery(query);
  // `strictNullChecks` is off in this repo's tsconfig, so a boolean-literal discriminant does not
  // narrow — the cast states the arm the `ok: false` branch already proves.
  if (!normalized.ok) {
    const failure = normalized as Extract<Normalized, { ok: false }>;
    return refusedResult(query, failure.code, failure.reason);
  }
  const q = normalized.query;

  if (reading !== null && reading.state !== "ok") {
    return refusedResult(query, "STORE_NOT_READABLE", `${reading.state}: ${reading.reason ?? "no reason recorded"} (${reading.filePath})`);
  }
  if (store === null || typeof store !== "object" || !store.nodes || !store.relations) {
    return refusedResult(query, "STORE_NOT_READABLE", "the given store carries no nodes/relations tables");
  }

  const snapshotOutcome = snapshotAt(store, q.asOf);
  if (snapshotOutcome.state !== "ok") return refusedResult(query, snapshotOutcome.code, snapshotOutcome.reason);
  const snapshot = snapshotOutcome.snapshot;

  const theme = q.themeId === null ? null : themeScope(store, q.themeId);
  if (q.themeId !== null && theme === null) {
    return refusedResult(query, "QUERY_THEME_UNKNOWN", `no node theme:${q.themeId} exists in this store — an unknown theme must not read as "an empty theme"`);
  }
  const themeNodes = theme === null ? null : new Set(theme.nodeIds);
  const themeRelations = theme === null ? null : new Set(theme.relationIds);

  const timeline = observedTimeline(store);
  const owners = ownerMaps(store);
  const visible = visibleIdsAt(store, snapshot);
  const asOfMs = instantOfLiteral(snapshot.at);

  const nodes: HistoryNodeRow[] = [];
  const relations: HistoryRelationRow[] = [];
  const excluded: HistoryExcludedRow[] = [];
  const unknownItems: HistoryUnknownItem[] = [];
  const precisionNodes = emptyCounts();
  const precisionRelations = emptyCounts();
  const includedSources = new Set<string>();
  const excludedSources = new Set<string>();
  let excludedTruncated = false;
  let unknownTruncated = false;
  const counts = { outOfRange: 0, undecided: 0, unobserved: 0, filtered: 0, bodyNotRetained: 0, unknownNodes: 0, unknownRelations: 0 };

  const pushExcluded = (row: HistoryExcludedRow): void => {
    excludedSources.add(sourceFor(row.kind, row.id));
    if (excluded.length >= MAX_HISTORY_ROWS) {
      excludedTruncated = true;
      return;
    }
    excluded.push(row);
  };
  const pushUnknown = (item: HistoryUnknownItem): void => {
    excludedSources.add(sourceFor(item.kind, item.id));
    if (item.kind === "node") counts.unknownNodes += 1;
    else counts.unknownRelations += 1;
    if (unknownItems.length >= MAX_HISTORY_ROWS) {
      unknownTruncated = true;
      return;
    }
    unknownItems.push(item);
  };
  const sourceFor = (kind: "node" | "relation", id: string): string => {
    const owner = kind === "node" ? owners.nodes[id] : owners.relations[id];
    if (typeof owner === "string") return owner;
    const observation = kind === "node" ? timeline.nodes[id] : timeline.relations[id];
    return observation?.sourceKey ?? "";
  };

  // ── nodes ──
  for (const node of Object.values(store.nodes)) {
    const id = node.id;
    const event = eventReadingOfNode(node);
    const observation = timeline.nodes[id];
    const source = sourceFor("node", id);

    // 1. observed-time existence at the cutoff.
    if (!observation || !observation.dated) {
      if (q.asOf !== null) {
        pushUnknown({
          id,
          kind: "node",
          aspect: "observed-time",
          reason:
            timeline.journal.truncated || timeline.journal.entriesWithoutRemovalInfo > 0
              ? "no retained ingest entry names this row (the journal is capped or predates removal recording), so WHEN it was observed is unknown — not assumed to be now"
              : "no ingest entry names this row: it was written outside ingestSlice, so its observation time is unknown",
        });
        continue;
      }
    } else {
      const first = instantOfLiteral(observation.firstObservedAt);
      if (asOfMs !== null && first !== null && first > asOfMs) {
        counts.unobserved += 1;
        pushExcluded({ id, kind: "node", rowState: "unobserved", reason: `first observed at ${observation.firstObservedAt}, after asOf ${snapshot.at}` });
        continue;
      }
    }

    // 2. filters.
    if (q.nodeKind !== null && node.kind !== q.nodeKind) {
      counts.filtered += 1;
      pushExcluded({ id, kind: "node", rowState: "filtered-by-kind", reason: `node kind ${node.kind} is not the requested ${q.nodeKind}` });
      continue;
    }
    if (themeNodes !== null && !themeNodes.has(id)) {
      counts.filtered += 1;
      pushExcluded({ id, kind: "node", rowState: "filtered-by-theme", reason: `outside the scope of theme:${q.themeId}` });
      continue;
    }

    // 3. the window, on the requested clock.
    const interval = q.clock === "event" ? event.interval : observedIntervalOf(observation);
    const label = q.clock === "event" ? "event-time" : "observed-time";
    const decision = decideRange(interval, q.fromMs, q.toMs, label);
    if (decision.state === "unknown-time") {
      pushUnknown({
        id,
        kind: "node",
        aspect: q.clock === "event" ? "event-time" : "observed-time",
        reason:
          q.clock === "event"
            ? `${event.reason ?? "the row carries no instant"} (datePrecision=unknown; no window can place it, and inventing one is refused)`
            : "no observed interval: this row's observation time is unknown",
      });
      if (q.includeUnknown) {
        nodes.push({
          id,
          kind: node.kind,
          label: node.label,
          rowState: "in-range",
          eventAt: event.at,
          datePrecision: event.datePrecision,
          timeSource: event.timeSource,
          observedAt: observation?.firstObservedAt ?? null,
          lastObservedAt: observation?.lastObservedAt ?? null,
          observedSource: source === "" ? null : source,
        });
        precisionNodes[event.datePrecision] = (precisionNodes[event.datePrecision] ?? 0) + 1;
      }
      continue;
    }
    if (decision.state === "out-of-range") {
      counts.outOfRange += 1;
      pushExcluded({ id, kind: "node", rowState: "out-of-range", reason: decision.detail });
      continue;
    }
    if (decision.state === "undecided-precision") {
      counts.undecided += 1;
      pushExcluded({ id, kind: "node", rowState: "undecided-precision", reason: decision.detail });
      continue;
    }

    nodes.push({
      id,
      kind: node.kind,
      label: node.label,
      rowState: "in-range",
      eventAt: event.at,
      datePrecision: event.datePrecision,
      timeSource: event.timeSource,
      observedAt: observation?.firstObservedAt ?? null,
      lastObservedAt: observation?.lastObservedAt ?? null,
      observedSource: source === "" ? null : source,
    });
    precisionNodes[event.datePrecision] = (precisionNodes[event.datePrecision] ?? 0) + 1;
    includedSources.add(source);
  }

  // ── relations ──
  for (const relation of Object.values(store.relations)) {
    const id = relation.id;
    const event = eventReadingOfRelation(relation);
    const observation = timeline.relations[id];
    const source = sourceFor("relation", id);

    if (!observation || !observation.dated) {
      if (q.asOf !== null) {
        pushUnknown({
          id,
          kind: "relation",
          aspect: "observed-time",
          reason: "no retained ingest entry names this relation, so WHEN it was observed is unknown — not assumed to be now",
        });
        continue;
      }
    } else {
      const first = instantOfLiteral(observation.firstObservedAt);
      if (asOfMs !== null && first !== null && first > asOfMs) {
        counts.unobserved += 1;
        pushExcluded({ id, kind: "relation", rowState: "unobserved", reason: `first observed at ${observation.firstObservedAt}, after asOf ${snapshot.at}` });
        continue;
      }
    }

    if (q.relationKind !== null && relation.kind !== q.relationKind) {
      counts.filtered += 1;
      pushExcluded({ id, kind: "relation", rowState: "filtered-by-kind", reason: `relation kind ${relation.kind} is not the requested ${q.relationKind}` });
      continue;
    }
    if (themeRelations !== null && !themeRelations.has(id)) {
      counts.filtered += 1;
      pushExcluded({ id, kind: "relation", rowState: "filtered-by-theme", reason: `not incident to theme:${q.themeId} or its members` });
      continue;
    }

    const interval = q.clock === "event" ? event.interval : observedIntervalOf(observation);
    const label = q.clock === "event" ? "asserted-time" : "observed-time";
    const decision = decideRange(interval, q.fromMs, q.toMs, label);
    if (decision.state === "unknown-time") {
      pushUnknown({
        id,
        kind: "relation",
        aspect: q.clock === "event" ? "event-time" : "observed-time",
        reason: q.clock === "event" ? `${event.reason ?? "the relation carries no instant"} (datePrecision=unknown)` : "no observed interval for this relation",
      });
      if (q.includeUnknown) {
        relations.push({
          id,
          kind: relation.kind,
          from: relation.from,
          to: relation.to,
          rowState: "in-range",
          eventAt: relation.assertedAt,
          datePrecision: event.datePrecision,
          observedAt: observation?.firstObservedAt ?? null,
          lastObservedAt: observation?.lastObservedAt ?? null,
          observedSource: source === "" ? null : source,
        });
        precisionRelations[event.datePrecision] = (precisionRelations[event.datePrecision] ?? 0) + 1;
      }
      continue;
    }
    if (decision.state === "out-of-range") {
      counts.outOfRange += 1;
      pushExcluded({ id, kind: "relation", rowState: "out-of-range", reason: decision.detail });
      continue;
    }
    if (decision.state === "undecided-precision") {
      counts.undecided += 1;
      pushExcluded({ id, kind: "relation", rowState: "undecided-precision", reason: decision.detail });
      continue;
    }

    relations.push({
      id,
      kind: relation.kind,
      from: relation.from,
      to: relation.to,
      rowState: "in-range",
      eventAt: relation.assertedAt,
      datePrecision: event.datePrecision,
      observedAt: observation?.firstObservedAt ?? null,
      lastObservedAt: observation?.lastObservedAt ?? null,
      observedSource: source === "" ? null : source,
    });
    precisionRelations[event.datePrecision] = (precisionRelations[event.datePrecision] ?? 0) + 1;
    includedSources.add(source);
  }

  // ── rows the snapshot knows of but the store no longer carries (reference, not copy) ──
  // Two different absences, two different words:
  //   · existed at the cutoff, body pruned by a LATER ingest → `body-not-retained` (the set is
  //     answerable, the text is not — this is the trade-off a referencing snapshot makes);
  //   · withdrawn at or before the cutoff → `unobserved` (it was not there; nothing is missing).
  for (const id of visible.bodyMissingNodeIds) {
    counts.bodyNotRetained += 1;
    pushExcluded({
      id,
      kind: "node",
      rowState: "body-not-retained",
      reason: "the snapshot references this node id and it existed at the cutoff, but a later ingest pruned the body — a snapshot references row ids, it does not copy bodies",
    });
  }
  for (const id of visible.bodyMissingRelationIds) {
    counts.bodyNotRetained += 1;
    pushExcluded({
      id,
      kind: "relation",
      rowState: "body-not-retained",
      reason: "the snapshot references this relation id and it existed at the cutoff, but a later ingest pruned the body — a snapshot references row ids, it does not copy bodies",
    });
  }
  for (const id of visible.removedNodeIds) {
    counts.unobserved += 1;
    pushExcluded({
      id,
      kind: "node",
      rowState: "unobserved",
      reason: `the source withdrew this node at or before asOf ${snapshot.at}, so it did not exist then`,
    });
  }
  for (const id of visible.removedRelationIds) {
    counts.unobserved += 1;
    pushExcluded({
      id,
      kind: "relation",
      rowState: "unobserved",
      reason: `the source withdrew this relation at or before asOf ${snapshot.at}, so it did not exist then`,
    });
  }

  const unknownCount = counts.unknownNodes + counts.unknownRelations;
  const coverageState: G.CoverageState =
    nodes.length + relations.length + unknownCount + excluded.length === 0
      ? "none"
      : unknownCount > 0 || counts.undecided > 0 || timeline.undatedNodeIds.length + timeline.undatedRelationIds.length > 0 || timeline.journal.truncated
        ? "partial"
        : "full";

  const coverageNoteParts: string[] = [];
  coverageNoteParts.push(
    `window=${q.from ?? "-"}..${q.to ?? "-"} on the ${q.clock} clock; asOf=${snapshot.at} (observed clock, journal prefix of ${snapshot.counts.entryCount} event(s))`,
  );
  if (unknownCount > 0) coverageNoteParts.push(`${unknownCount} row(s) have no ${q.clock === "event" ? "event" : "observed"} time and are in the unknown ledger, not in a date`);
  if (counts.undecided > 0) coverageNoteParts.push(`${counts.undecided} row(s) straddle the window boundary at their recorded precision (undecided, not guessed)`);
  if (timeline.journal.truncated) coverageNoteParts.push(`the ingest journal is capped at ${S.MAX_INGEST_RECORDS} entries: the oldest events have been dropped`);
  if (timeline.journal.entriesWithoutRemovalInfo > 0) {
    coverageNoteParts.push(`${timeline.journal.entriesWithoutRemovalInfo} applied ingest(s) carry no removal information, so the as-of set is a lower bound`);
  }
  if (timeline.undatedNodeIds.length + timeline.undatedRelationIds.length > 0) {
    coverageNoteParts.push(`${timeline.undatedNodeIds.length + timeline.undatedRelationIds.length} row(s) in the store are named by no retained ingest`);
  }
  if (q.includeUnknown) coverageNoteParts.push("includeUnknown=true: untimed rows are listed in rows AND counted in the unknown ledger");
  coverageNoteParts.push(`bodyBasis=${HISTORY_BODY_BASIS}: rows carry the CURRENT body; the set is as-of, the text may postdate it`);

  const readings: HistoryQueryReadings = {
    nodeCount: nodes.length,
    relationCount: relations.length,
    unknownCount,
    excludedCount: excluded.length,
    outOfRangeCount: counts.outOfRange,
    undecidedCount: counts.undecided,
    unobservedCount: counts.unobserved,
    filteredCount: counts.filtered,
    bodyNotRetainedCount: counts.bodyNotRetained,
    snapshotEntryCount: snapshot.counts.entryCount,
    journalLength: timeline.journal.entryCount,
    journalTruncated: timeline.journal.truncated,
    coverageState,
    precisionNodeCounts: precisionNodes,
    precisionRelationCounts: precisionRelations,
  };

  return {
    state: "ok",
    code: null,
    reason: null,
    schemaVersion: HISTORY_QUERY_SCHEMA_VERSION,
    query: q,
    graphVersion: snapshot.graphVersion,
    snapshot: { snapshotId: snapshot.snapshotId, at: snapshot.at, ordinal: snapshot.ordinal, entryCount: snapshot.counts.entryCount },
    bodyBasis: HISTORY_BODY_BASIS,
    rows: { nodes, relations },
    excluded,
    excludedTruncated,
    unknown: {
      state: unknownCount > 0 ? "recorded" : "none-recorded",
      items: unknownItems,
      nodeCount: counts.unknownNodes,
      relationCount: counts.unknownRelations,
      truncated: unknownTruncated,
    },
    coverage: {
      state: coverageState,
      scope: `graph ${store.graphId} · ${snapshot.coverage.scope}`,
      includedSources: [...includedSources].filter((source) => source !== "").sort(),
      excludedSources: [...excludedSources].filter((source) => source !== "").sort(),
      note: coverageNoteParts.join(" · "),
    },
    datePrecision: { nodes: precisionNodes, relations: precisionRelations },
    readings,
  };
}

/** Query a workspace's store straight off disk. A store that cannot be read is `refused` with
 *  `STORE_NOT_READABLE` — never an empty result, which is the failure mode PEC-003 already refused. */
export function queryHistoryFromRoot(root: string, query: HistoryQuery): HistoryQueryResult {
  return queryHistory(S.readGraphStore(root), query);
}

/** The one-line reading an Evidence field quotes. */
export function describeHistoryResult(result: HistoryQueryResult): string {
  if (result.state !== "ok") return `${HISTORY_QUERY_SCHEMA_VERSION} ${result.state} ${result.code}: ${result.reason}`;
  const r = result.readings;
  return [
    `snapshot=${result.snapshot?.snapshotId ?? "-"}`,
    `asOf=${result.snapshot?.at ?? "-"}`,
    `entries=${r.snapshotEntryCount}/${r.journalLength}`,
    `nodes=${r.nodeCount}`,
    `relations=${r.relationCount}`,
    `unknown=${r.unknownCount}`,
    `undecided=${r.undecidedCount}`,
    `outOfRange=${r.outOfRangeCount}`,
    `excluded=${r.excludedCount}`,
    `coverage=${r.coverageState}`,
  ].join(" ");
}

/** The vocabulary this module owns, as data — the doc-alignment arm compares the doc to this, so the
 *  documented words and the code's words cannot drift apart. */
export function describeHistoryQuery(): {
  schemaVersion: string;
  clocks: readonly string[];
  rowStates: readonly string[];
  resultStates: readonly string[];
  refusalCodes: readonly string[];
  precisions: readonly string[];
  bodyBasis: string;
  maxRows: number;
  queryFields: string[];
} {
  return {
    schemaVersion: HISTORY_QUERY_SCHEMA_VERSION,
    clocks: HISTORY_CLOCKS,
    rowStates: HISTORY_ROW_STATES,
    resultStates: HISTORY_RESULT_STATES,
    refusalCodes: HISTORY_REFUSAL_CODES,
    precisions: G.DATE_PRECISIONS,
    bodyBasis: HISTORY_BODY_BASIS,
    maxRows: MAX_HISTORY_ROWS,
    queryFields: [...QUERY_FIELDS].sort(),
  };
}

/** True when the literal is a millisecond ISO stamp — exported because the tests assert the
 *  journal's own `at` values are that (an unparseable journal time would date nothing). */
export function isMillisecondIso(literal: unknown): boolean {
  return typeof literal === "string" && MS_ISO_RE.test(literal) && instantOfLiteral(literal) !== null;
}
