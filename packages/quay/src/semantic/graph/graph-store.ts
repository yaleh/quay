// graph-store.ts — PEC-003: the incremental, file-backed semantic-graph store.
//
// ── WHAT THIS IS (and what it is NOT) ───────────────────────────────────────────────────────────
// A single-machine, migratable, checksum-able JSON file that holds the typed nodes/relations PEC-002
// declared, plus the bookkeeping an INCREMENTAL ingest needs: per-source watermarks, dirty keys,
// failure/retry records and an ingest journal. It is NOT a second task system and NOT a graph
// database: `GraphDocument` remains the only graph shape (`graph-contract.ts` is the only module that
// defines those fields), and a model output is stored as evidence-bearing data, never as authority.
//
// ── THE FOUR INVARIANTS THIS MODULE OWNS (each one is measurable, each has a test) ─────────────
// 1. IDEMPOTENT RE-INGEST — a node/relation is keyed by its NATURAL key (`node.id`,
//    `"<kind>:<from>-><to>"`), so ingesting the same slice twice MERGES instead of appending. Two
//    independent mechanisms deliver this: (a) the fingerprint short-circuit (`unchanged`), and
//    (b) id-keyed merge when the fingerprint did change but the content did not. Both are tested;
//    (a) alone would be a tautology (it skips the work), so (b) is the load-bearing one.
// 2. DIRTY IS VISIBLE, NEVER SILENT — a source that fails to derive, or whose fingerprint changed,
//    or which is absent from the current run, leaves `dirty[]` entries (and a failure journal row).
//    A dirty source is NEVER written as an empty graph; its previous nodes stay as they were.
// 3. UNREADABLE ≠ EMPTY (硬规则 3b) — `readGraphStore` returns one of five states; only `ok` yields a
//    store. `unreadable` / `unsupported-version` / `contract-mismatch` are NOT `absent` and NOT an
//    empty graph: `snapshotDocument` turns them into `not-evaluated` carrying the issues.
// 4. THE GRAPH IDENTITY IS READ FROM DISK — `graphId` is persisted and read back verbatim. It is
//    derivable by default (`graphIdFor`), but a store re-rooted to a custom id must survive a
//    restart, so the read path must never recompute it (otherwise "same graphId after restart"
//    would be structurally impossible to falsify — 硬规则 4).
//
// ── WHY ONE FILE (not a directory of node files) ───────────────────────────────────────────────
// The store is small, single-machine and must be migratable with `git`/`scp` in one step. Writes are
// ATOMIC (tmp file + rename) so a crash mid-write cannot leave a half-graph that reads as a smaller
// graph: the previous complete file survives. Corruption is DETECTED (per-node/relation contract
// validation on read), never "repaired" by dropping the bad rows — a store missing a node is exactly
// the fake-empty-graph failure this task exists to prevent.
//
// ── LAYERING ───────────────────────────────────────────────────────────────────────────────────
// `semantic/` sibling modules only (`graph-contract.ts`, `semantic-fingerprint.ts`) plus the kernel
// leaf that owns sha256 — no `plugin/**` import (the product layer may not reach into the mechanism
// layer), no storage backend assumption, no model call.

import fs from "node:fs";
import path from "node:path";

import { sha256Hex } from "../../kernel/sha256.ts";
import { isPlainRecord as isPlainObject } from "../../kernel/plain-record.ts";
import { parseFrontmatterCompletely } from "../../kernel/frontmatter.ts";
import { stableStringify, workspaceScopeFor } from "../semantic-fingerprint.ts";
import {
  GRAPH_CONTRACT_VERSION,
  createGraphDocument,
  evaluatedZeroRelations,
  locatorFor,
  precisionOfDateLiteral,
  validateGraphNode,
  validateGraphRelation,
} from "./contract/graph-contract.ts";
import type {
  ContractIssue,
  Coverage,
  DatePrecision,
  GraphDocument,
  GraphEvidenceRef,
  GraphNode,
  GraphRelation,
  GraphValidationResult,
  TimeSource,
  UnknownItem,
  UnknownRecord,
} from "./contract/graph-contract.ts";

// ── LAYOUT + VERSIONS ────────────────────────────────────────────────────────────────────────────

/** The on-disk shape version. Bumped ONLY when the file layout changes, and accompanied by an entry
 *  in `STORE_MIGRATIONS` that upgrades the previous shape — a bump without its migration strands
 *  every existing store (they read as `unsupported-version`, which is at least honest, not lossy). */
export const GRAPH_STORE_SCHEMA_VERSION = "quay-pec-graph-store/v1";

/** ONE definition of where the store lives, relative to a workspace root. */
export const GRAPH_STORE_LAYOUT = {
  dir: path.join(".quay", "semantic-graph"),
  storeFile: path.join(".quay", "semantic-graph", "graph-store.json"),
} as const;

/** Journal caps. The store is a working index, not an audit archive: without a cap a re-ingested
 *  source grows the file without bound. The newest entries win; the counts in `storeReadings()`
 *  report the RECORDED rows, and `truncated` says whether anything older was dropped (a truncated
 *  journal is a recorded fact, not a silent lie about how many ingests ever happened). */
export const MAX_INGEST_RECORDS = 200;
export const MAX_FAILURE_RECORDS = 200;

/** Resolve the store file for a workspace root. Callers must not hand-build this path. */
export function storeFileFor(root: string): string {
  return path.join(root, GRAPH_STORE_LAYOUT.storeFile);
}

/** The default graph identity for a workspace scope: deterministic (so a fresh checkout of the same
 *  workspace gets the same id) but PERSISTED, so a caller that re-roots it keeps its choice. */
export function graphIdFor(workspaceScope: string): string {
  return "graph:" + sha256Hex(`${GRAPH_CONTRACT_VERSION}|${workspaceScope}`).slice(0, 16);
}

/**
 * The DEFAULT id for a root, without requiring the root to exist. `workspaceScopeFor` realpaths (so a
 * symlinked workspace is one scope), and a realpath on a missing directory throws — but `readGraphStore`
 * must still answer `absent` for a workspace that has not been created yet. The fallback keeps the
 * derivation total instead of letting a missing directory look like a corrupt store.
 */
function derivedGraphIdFor(root: string): string {
  try {
    return graphIdFor(workspaceScopeFor(root));
  } catch {
    return "graph:" + sha256Hex(`${GRAPH_CONTRACT_VERSION}|unrealpath:${path.resolve(root)}`).slice(0, 16);
  }
}

// ── READ STATES (硬规则 3: an enumeration, never a boolean) ──────────────────────────────────────

/**
 * `ok`                  — the file parsed and EVERY stored node/relation re-validated against the
 *                         contract; the reading carries the store.
 * `absent`              — no store file exists yet. A REAL reading (nothing has been ingested).
 * `unreadable`          — a file exists that cannot be read as a store (bad JSON, missing fields, or
 *                         a node/relation that no longer satisfies the contract). NOT "absent".
 * `unsupported-version` — the file declares a `storeSchemaVersion` with no registered migration path
 *                         to the current one. NOT "absent" (the data is there, we cannot read it).
 * `contract-mismatch`   — the file was written under a different `GRAPH_CONTRACT_VERSION`. Its
 *                         nodes/relations may be structurally different; refusing is the only
 *                         non-lossy answer until a migration exists.
 */
export const STORE_READ_STATES = ["ok", "absent", "unreadable", "unsupported-version", "contract-mismatch"] as const;
export type StoreReadState = (typeof STORE_READ_STATES)[number];

/** Store-level failure vocabulary — deliberately DISJOINT from the contract's `CONTRACT_ERROR_CODES`
 *  so a caller can tell "the file is broken" from "a node is broken" without re-parsing messages. */
export const STORE_ERROR_CODES = [
  "STORE_FILE_UNREADABLE",
  "STORE_FILE_NOT_JSON",
  "STORE_NOT_OBJECT",
  "STORE_FIELD_MISSING",
  "STORE_FIELD_WRONG_TYPE",
  "STORE_VERSION_UNSUPPORTED",
  "STORE_MIGRATION_FAILED",
  "STORE_CONTRACT_MISMATCH",
  "STORE_NODE_INVALID",
  "STORE_RELATION_INVALID",
  "STORE_WATERMARK_INVALID",
  "STORE_GRAPH_ID_MISMATCH",
  "STORE_SLICE_INVALID",
  "STORE_SOURCE_FINGERPRINT_INVALID",
  "STORE_SOURCE_KEY_INVALID",
  "STORE_ALREADY_EXISTS",
  "STORE_WRITE_FAILED",
] as const;
export type StoreErrorCode = (typeof STORE_ERROR_CODES)[number];

export interface StoreIssue {
  code: StoreErrorCode;
  /** Dotted path into the store file (`nodes.task:PEC-002.attrs.status`), or `""` for the file. */
  path: string;
  message: string;
}

/** Thrown for CALLER errors (a malformed request, a slice that cannot be built at all). Data
 *  failures — a source that will not parse, a producer that throws — are RETURNED as `failed`
 *  outcomes instead, because those are the retryable case the store exists to record. */
export class GraphStoreError extends Error {
  readonly code: StoreErrorCode;
  readonly detail: string | null;
  constructor(code: StoreErrorCode, message: string, detail: string | null = null) {
    super(`${code}: ${message}`);
    this.name = "GraphStoreError";
    this.code = code;
    this.detail = detail;
  }
}

// ── MIGRATIONS ──────────────────────────────────────────────────────────────────────────────────

/**
 * One registered upgrade step. `migrate` receives the parsed file and returns the upgraded object
 * (it must set `storeSchemaVersion` to `to`); a refusal returns `{ok:false, reason}` and the read
 * surfaces `unsupported-version` carrying that reason.
 *
 * ⚠️ HONEST STATUS: at v1 the registry is EMPTY — v1 is the first shape, so there is no historical
 * version to upgrade from and this repo has never executed a store migration in production. The
 * mechanism (chain resolution + refusal when no chain exists) is real and driven by an INJECTED
 * migration in `plugin/test/pec-graph-store.test.mjs`; that proves the seam executes, NOT that a
 * production migration has ever run. 硬规则 4 推论三: a claim satisfied only by injection is a
 * capability proof, and is reported as such (see the checker's `pec-003:migrations` line).
 */
export interface StoreMigration {
  from: string;
  to: string;
  describe: string;
  migrate(file: Record<string, unknown>): { ok: true; file: Record<string, unknown> } | { ok: false; reason: string };
}

export const STORE_MIGRATIONS: readonly StoreMigration[] = [];

// ── TYPES ──────────────────────────────────────────────────────────────────────────────────────

/** A part of a source that could not be turned into graph content. Recorded, never dropped: it
 *  travels into the document's `unknown` ledger so a consumer sees what the graph is missing. */
export interface IncompleteItem {
  /** What could not be derived (`report.themes[2]`, `relation:belongs_to:task:x`). */
  aspect: string;
  reason: string;
  /** Node ids this incompleteness is ABOUT. Filtered to ids that exist when projected into the
   *  document (an unknown item may not name a non-node — the contract refuses dangling names). */
  affectedNodeIds: string[];
}

/** What an adapter hands the store: graph content plus its own incompleteness report. */
export interface GraphSlice {
  nodes: GraphNode[];
  relations: GraphRelation[];
  incomplete: IncompleteItem[];
}

/** Why a unit needs recompute. `incomplete` is deliberately NOT here: an item the source could not
 *  fully describe is recorded on the WATERMARK (`incomplete[]`) and surfaces in the document's
 *  `unknown` ledger — it is a known gap in the data, not a unit of work a retry could fix. Marking it
 *  dirty would (a) double-report it and (b) clear immediately, since the very ingest that discovered
 *  it just derived it. */
export const DIRTY_REASONS = ["fingerprint-changed", "ingest-failed", "source-absent"] as const;
export type DirtyReason = (typeof DIRTY_REASONS)[number];

/** A unit of "this needs recompute". `nodeId === null` means the WHOLE SOURCE needs re-ingest —
 *  the case where nothing was ever derived from it (a first ingest that failed), so there is no node
 *  id to point at. Collapsing that into "no dirty key" is what makes a failed ingest invisible. */
export interface DirtyKey {
  sourceKey: string;
  nodeId: string | null;
  reason: DirtyReason;
  detail: string;
  firstDirtyAt: string;
  lastAttemptAt: string | null;
  attempts: number;
}

export interface IngestFailure {
  sourceKey: string;
  at: string;
  /** A `StoreErrorCode` for store-side refusals, or `producer-threw` for a caller's producer. */
  code: StoreErrorCode | "producer-threw";
  detail: string;
  attempts: number;
  /** `false` only for refusals a retry cannot fix (a malformed source key). */
  retryable: boolean;
}

/** The per-source watermark. `nodeIds`/`relationIds` are the ids this source CONTRIBUTES — that is
 *  what makes a re-ingest able to recompute exactly the affected rows and prune only its own. */
export interface IngestWatermark {
  sourceKey: string;
  sourceFingerprint: string;
  /** Digest of the slice actually applied (`sha256:`). Recorded so "fingerprint unchanged but the
   *  derived content moved" is detectable instead of being trusted away. */
  sliceHash: string;
  ingestedAt: string;
  coverageScope: string;
  nodeIds: string[];
  relationIds: string[];
  nodeCount: number;
  relationCount: number;
  incomplete: IncompleteItem[];
  /** How many times this source was presented with an unchanged fingerprint (the short-circuit's
   *  own counter — a skip that leaves no trace would be indistinguishable from "never called"). */
  unchangedAttempts: number;
  /** Attempts since the last successful apply; reset to 0 on success. */
  failedAttempts: number;
  lastOutcome: "applied" | "unchanged" | "failed";
}

export interface IngestRecord {
  ingestId: string;
  sourceKey: string;
  at: string;
  outcome: "applied" | "unchanged" | "failed";
  previousFingerprint: string | null;
  sourceFingerprint: string;
  coverageScope: string;
  /** Ids this ingest rewrote. For a changed fingerprint this is the AFFECTED set — ids owned by
   *  another source are never in it, which is what "only recompute what changed" means concretely. */
  recomputedNodeIds: string[];
  recomputedRelationIds: string[];
  /**
   * Ids this ingest PRUNED — the source no longer contributes them and no other source owns them.
   * Journaled for PEC-005's as-of replay, which must be able to tell "not yet ingested" from
   * "ingested and later withdrawn": without this the two are the same absence, and a snapshot taken
   * before the prune would silently keep showing a row the source had retracted.
   *
   * OPTIONAL BY HISTORY, not by intent: a store written before PEC-005 has journal entries without
   * these fields. The replay treats such an entry as "removal information absent" and reports the
   * as-of set as a LOWER BOUND (see `history-query.ts`'s `entriesWithoutRemovalInfo`) rather than
   * reading the missing field as "nothing was removed".
   */
  removedNodeIds?: string[];
  removedRelationIds?: string[];
  /** Ids marked dirty BEFORE being recomputed (the trace AC2 asks for: the store marked, then
   *  cleared). A non-empty list here with `outcome:"applied"` and `dirtyAfter:0` is the whole story. */
  dirtyMarkedNodeIds: string[];
  /** Dirty keys pending when this ingest STARTED. */
  dirtyBefore: number;
  /** Peak size of the dirty ledger during this ingest (after marking, before clearing) — the number
   *  that proves the mark actually happened. `dirtyBefore` alone is 0 on a clean re-ingest, which is
   *  correct but says nothing about the marking step. */
  dirtyPeak: number;
  dirtyAfter: number;
  incomplete: IncompleteItem[];
}

/** The persisted store. `nodes`/`relations` are maps keyed by the natural key so the id IS the
 *  dedupe rule (no second table to keep in sync). */
export interface GraphStoreFile {
  storeSchemaVersion: typeof GRAPH_STORE_SCHEMA_VERSION;
  contractVersion: string;
  graphId: string;
  workspaceScope: string;
  createdAt: string;
  updatedAt: string;
  nodes: Record<string, GraphNode>;
  relations: Record<string, GraphRelation>;
  watermarks: Record<string, IngestWatermark>;
  dirty: DirtyKey[];
  failures: IngestFailure[];
  ingests: IngestRecord[];
}

export interface StoreReading {
  state: StoreReadState;
  store: GraphStoreFile | null;
  /** Non-null IFF `state !== "ok"`. Says what happened in words the caller can log verbatim. */
  reason: string | null;
  issues: StoreIssue[];
  filePath: string;
  /** What `graphIdFor` WOULD produce now. Exposed so a caller can tell a re-rooted graph from a
   *  default one WITHOUT the read path ever recomputing the persisted `graphId` (invariant 4). */
  derivedGraphId: string;
  /** The schema version the file declared, when it declared one (else null). */
  declaredVersion: string | null;
  /** The registered migration chain applied on this read, `from→to` steps in order. */
  migratedFrom: string | null;
}

export type IngestState = "applied" | "unchanged" | "failed" | "not-evaluated";

export interface IngestOutcome {
  state: IngestState;
  sourceKey: string;
  sourceFingerprint: string;
  record: IngestRecord | null;
  issues: StoreIssue[];
  /** `failed`/`not-evaluated` carry the dirty ledger so the caller can log exactly what is pending. */
  dirtyKeys: DirtyKey[];
  recomputedNodeIds: string[];
  recomputedRelationIds: string[];
  dirtyMarkedNodeIds: string[];
  reason: string | null;
}

export interface RetryAttempt {
  sourceKey: string;
  state: "applied" | "failed" | "unresolved" | "not-evaluated";
  reason: string | null;
  recomputedNodeIds: string[];
}

export interface RetryOutcome {
  state: "retried" | "nothing-dirty";
  attempts: RetryAttempt[];
  dirtyAfter: DirtyKey[];
}

/** The readings AC/DoD evidence quotes. One call = node count, relation count, dirty count. */
export interface StoreReadings {
  graphId: string;
  contractVersion: string;
  storeSchemaVersion: string;
  workspaceScope: string;
  createdAt: string;
  updatedAt: string;
  nodeCount: number;
  relationCount: number;
  dirtyCount: number;
  sourceCount: number;
  failureCount: number;
  ingestCount: number;
  lastIngestAt: string | null;
  nodeKinds: Record<string, number>;
  relationKinds: Record<string, number>;
  assertionLevelCounts: Record<string, number>;
  dirtyReasons: Record<string, number>;
  journalTruncated: boolean;
}

export type SnapshotOutcome =
  | { state: "ok"; document: GraphDocument }
  | { state: "not-evaluated"; reason: string; issues: (StoreIssue | ContractIssue)[] };

export type CreateOutcome =
  | { state: "created"; store: GraphStoreFile; filePath: string }
  | { state: "exists"; reading: StoreReading }
  | { state: "not-evaluated"; reason: string; issues: StoreIssue[] };

// ── SMALL HELPERS ─────────────────────────────────────────────────────────────────────────────

const SOURCE_FINGERPRINT_RE = /^sha256:[a-f0-9]{64}$/;
const UNFINGERPRINTED_RE = /^unfingerprinted:\S/;

/** `sha256:<hex>` for a text — the fingerprint form the contract accepts (`SOURCE_FINGERPRINT_RE`). */
export function fingerprintOfText(text: string): string {
  return "sha256:" + sha256Hex(text);
}

/** Fingerprint a FILE by content. Read errors are NOT swallowed: an unreadable source is the
 *  retryable failure the caller must see (`ingestSource` turns the throw into a `failed` outcome). */
export function fingerprintOfFile(filePath: string): string {
  return fingerprintOfText(fs.readFileSync(filePath, "utf8"));
}

/** `"unfingerprinted:<reason>"` — the contract's legal spelling for "we could not fingerprint".
 *  Exists so a caller never reaches for `""` (the illegal blank) when a hash is unavailable. */
export function unfingerprinted(reason: string): string {
  if (reason.trim() === "") throw new GraphStoreError("STORE_SOURCE_FINGERPRINT_INVALID", "unfingerprinted() needs a reason");
  return `unfingerprinted:${reason.trim()}`;
}

function isoNow(at?: string): string {
  return at ?? new Date().toISOString();
}

function sortedRecord<T>(rec: Record<string, T>): Record<string, T> {
  const out: Record<string, T> = {};
  for (const key of Object.keys(rec).sort()) out[key] = rec[key];
  return out;
}

function uniqueStrings(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function issue(code: StoreErrorCode, pathname: string, message: string): StoreIssue {
  return { code, path: pathname, message };
}

/** Evidence union for a merged row: dedupe on the derived locator (the contract's own identity for a
 *  citation), keeping the first-seen order so a re-ingest never reshuffles the array. */
export function unionEvidenceRefs(left: readonly GraphEvidenceRef[], right: readonly GraphEvidenceRef[]): GraphEvidenceRef[] {
  const seen = new Map<string, GraphEvidenceRef>();
  for (const ref of [...left, ...right]) {
    const key = ref.locator || JSON.stringify(ref);
    if (!seen.has(key)) seen.set(key, ref);
  }
  return [...seen.values()];
}

/** `mechanical` > `model` > `proposed`: a merged row may only get STRONGER. A second, weaker
 *  assertion of the same edge must never downgrade evidence that a mechanical carrier already gave. */
export function strongerEvidenceType(
  left: GraphRelation["evidenceType"],
  right: GraphRelation["evidenceType"],
): GraphRelation["evidenceType"] {
  const rank = { mechanical: 3, model: 2, proposed: 1 } as const;
  return rank[left] >= rank[right] ? left : right;
}

function earlierInstant(left: string, right: string): { at: string; from: "left" | "right" } {
  const l = Date.parse(left);
  const r = Date.parse(right);
  if (!Number.isNaN(l) && !Number.isNaN(r)) return r < l ? { at: right, from: "right" } : { at: left, from: "left" };
  // Unparseable instants: keep the incumbent rather than inventing an ordering.
  return { at: left, from: "left" };
}

/** Merge two assertions of the SAME node (same natural key, two sources). `attrs` union with the
 *  incoming value winning, evidence unioned, and the incoming temporal kept — it is the fresher
 *  observation. This is why repeated ingest cannot inflate the node table. */
export function mergeNodeNodes(existing: GraphNode, incoming: GraphNode): GraphNode {
  return {
    ...incoming,
    attrs: { ...existing.attrs, ...incoming.attrs },
    evidenceRefs: unionEvidenceRefs(existing.evidenceRefs, incoming.evidenceRefs),
  };
}

/** Merge two assertions of the same relation: evidence unioned, EARLIEST `assertedAt` wins (the
 *  relation was first asserted then), and the evidence type only strengthens. Contract §Relation:
 *  "Two assertions of the same (kind, from, to) must be MERGED ... never appended as two rows". */
export function mergeRelationRows(existing: GraphRelation, incoming: GraphRelation): GraphRelation {
  const earliest = earlierInstant(existing.assertedAt, incoming.assertedAt);
  return {
    ...incoming,
    evidenceType: strongerEvidenceType(existing.evidenceType, incoming.evidenceType),
    evidenceRefs: unionEvidenceRefs(existing.evidenceRefs, incoming.evidenceRefs),
    assertedAt: earliest.at,
    datePrecision: earliest.from === "left" ? existing.datePrecision : incoming.datePrecision,
  };
}

// ── CREATE / READ / WRITE ─────────────────────────────────────────────────────────────────────

export function createGraphStore(options: {
  root: string;
  workspaceScope?: string;
  graphId?: string;
  at?: string;
  /** Replace an existing store. Refused by default: overwriting a store that holds an ingest
   *  history is a destructive act, and it must be asked for explicitly. */
  overwrite?: boolean;
}): CreateOutcome {
  const root = options.root;
  const filePath = storeFileFor(root);
  const existing = readGraphStore(root);
  if (existing.state === "ok" && !options.overwrite) return { state: "exists", reading: existing };
  if (existing.state !== "ok" && existing.state !== "absent") {
    return { state: "not-evaluated", reason: existing.reason ?? existing.state, issues: existing.issues };
  }

  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const workspaceScope = options.workspaceScope ?? workspaceScopeFor(root);
  const at = isoNow(options.at);
  const store: GraphStoreFile = {
    storeSchemaVersion: GRAPH_STORE_SCHEMA_VERSION,
    contractVersion: GRAPH_CONTRACT_VERSION,
    graphId: options.graphId ?? graphIdFor(workspaceScope),
    workspaceScope,
    createdAt: at,
    updatedAt: at,
    nodes: {},
    relations: {},
    watermarks: {},
    dirty: [],
    failures: [],
    ingests: [],
  };
  writeGraphStore(root, store);
  return { state: "created", store, filePath };
}

/** The canonical file text: keys sorted, 2-space indent, trailing newline. Deterministic bytes make
 *  "the restart read returned the same graph" a byte-level claim instead of a vibe. */
export function serializeGraphStore(store: GraphStoreFile): string {
  const ordered = {
    storeSchemaVersion: store.storeSchemaVersion,
    contractVersion: store.contractVersion,
    graphId: store.graphId,
    workspaceScope: store.workspaceScope,
    createdAt: store.createdAt,
    updatedAt: store.updatedAt,
    nodes: sortedRecord(store.nodes),
    relations: sortedRecord(store.relations),
    watermarks: sortedRecord(store.watermarks),
    dirty: [...store.dirty].sort((a, b) =>
      `${a.sourceKey}|${a.nodeId ?? ""}`.localeCompare(`${b.sourceKey}|${b.nodeId ?? ""}`),
    ),
    failures: store.failures,
    ingests: store.ingests,
  };
  return JSON.stringify(ordered, null, 2) + "\n";
}

/** Atomic write: a reader either sees the previous complete file or the new complete file. */
export function writeGraphStore(root: string, store: GraphStoreFile, at?: string): { filePath: string; bytes: number; digest: string } {
  const filePath = storeFileFor(root);
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  store.updatedAt = isoNow(at ?? store.updatedAt);
  const text = serializeGraphStore(store);
  const tmp = `${filePath}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    fs.writeFileSync(tmp, text, "utf8");
    fs.renameSync(tmp, filePath);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      /* the tmp file is scratch: failing to remove it must not mask the write error */
    }
    throw new GraphStoreError("STORE_WRITE_FAILED", `could not write ${filePath}`, (err as Error)?.message ?? String(err));
  }
  return { filePath, bytes: Buffer.byteLength(text, "utf8"), digest: fingerprintOfText(text) };
}

/** Apply the registered migration chain from `from` to the current schema version. */
function runMigrations(
  file: Record<string, unknown>,
  from: string,
  migrations: readonly StoreMigration[],
): { ok: true; file: Record<string, unknown>; chain: string } | { ok: false; reason: string } {
  let current = file;
  let version = from;
  const chain: string[] = [];
  for (let step = 0; step < 16; step++) {
    if (version === GRAPH_STORE_SCHEMA_VERSION) return { ok: true, file: current, chain: chain.join("→") };
    const next = migrations.find((m) => m.from === version);
    if (!next) {
      return {
        ok: false,
        reason: `no registered migration from "${version}" to "${GRAPH_STORE_SCHEMA_VERSION}" (registry has ${migrations.length} step(s))`,
      };
    }
    const migrated = next.migrate(current);
    // `=== false`, not `!migrated.ok`: this repo typechecks with `strict: false`, and under
    // `strictNullChecks: false` TypeScript does not narrow a boolean-literal discriminant with a bare
    // `!`. The explicit comparison does narrow (verified against the repo's tsc).
    if (migrated.ok === false) return { ok: false, reason: `${next.from}→${next.to}: ${migrated.reason}` };
    current = migrated.file;
    chain.push(`${next.from}→${next.to}`);
    version = next.to;
  }
  return { ok: false, reason: `migration chain exceeded 16 steps from "${from}"` };
}

/**
 * Read (and structurally validate) the store. NEVER creates anything and never repairs by dropping
 * rows. A store whose nodes/relations no longer satisfy the contract is `unreadable` WITH the contract
 * issues attached — because silently returning the surviving rows would hand the caller a graph that
 * looks complete and is not.
 */
export function readGraphStore(
  root: string,
  options: { migrations?: readonly StoreMigration[] } = {},
): StoreReading {
  const filePath = storeFileFor(root);
  const derivedGraphId = derivedGraphIdFor(root);
  const base = { filePath, derivedGraphId, declaredVersion: null as string | null, migratedFrom: null as string | null };

  let text: string;
  try {
    text = fs.readFileSync(filePath, "utf8");
  } catch (err) {
    const code = (err as NodeJS.ErrnoException)?.code;
    if (code === "ENOENT") {
      return { ...base, state: "absent", store: null, reason: `no store at ${filePath}`, issues: [] };
    }
    return {
      ...base,
      state: "unreadable",
      store: null,
      reason: `could not read ${filePath}: ${(err as Error)?.message ?? String(err)}`,
      issues: [issue("STORE_FILE_UNREADABLE", "", String((err as Error)?.message ?? err))],
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    return {
      ...base,
      state: "unreadable",
      store: null,
      reason: `${filePath} is not valid JSON`,
      issues: [issue("STORE_FILE_NOT_JSON", "", (err as Error)?.message ?? String(err))],
    };
  }
  if (!isPlainObject(parsed)) {
    return {
      ...base,
      state: "unreadable",
      store: null,
      reason: `${filePath} does not contain an object`,
      issues: [issue("STORE_NOT_OBJECT", "", `expected an object, got ${parsed === null ? "null" : typeof parsed}`)],
    };
  }

  const declared = parsed.storeSchemaVersion;
  if (typeof declared !== "string" || declared === "") {
    return {
      ...base,
      state: "unreadable",
      store: null,
      reason: `${filePath} declares no storeSchemaVersion`,
      issues: [issue("STORE_FIELD_MISSING", "storeSchemaVersion", "required non-empty string")],
    };
  }
  base.declaredVersion = declared;

  let file = parsed;
  let migratedFrom: string | null = null;
  if (declared !== GRAPH_STORE_SCHEMA_VERSION) {
    const migrated = runMigrations(parsed, declared, options.migrations ?? STORE_MIGRATIONS);
    // `=== false` (not `!migrated.ok`): see the note in `runMigrations` — bare `!` does not narrow a
    // boolean-literal discriminant under this repo's `strict: false` tsc settings.
    if (migrated.ok === false) {
      return {
        ...base,
        state: "unsupported-version",
        store: null,
        reason: `store schema version "${declared}" is not readable: ${migrated.reason}`,
        issues: [issue("STORE_VERSION_UNSUPPORTED", "storeSchemaVersion", migrated.reason)],
      };
    }
    file = migrated.file;
    migratedFrom = declared;
  }

  const contractVersion = file.contractVersion;
  if (contractVersion !== GRAPH_CONTRACT_VERSION) {
    return {
      ...base,
      state: "contract-mismatch",
      store: null,
      migratedFrom,
      reason: `store was written under contractVersion ${JSON.stringify(contractVersion)}, current is ${JSON.stringify(GRAPH_CONTRACT_VERSION)}`,
      issues: [
        issue(
          "STORE_CONTRACT_MISMATCH",
          "contractVersion",
          `no migration registered for contract ${JSON.stringify(contractVersion)} → ${JSON.stringify(GRAPH_CONTRACT_VERSION)}`,
        ),
      ],
    };
  }

  const issues = validateStoreFile(file);
  if (issues.length > 0) {
    return {
      ...base,
      state: "unreadable",
      store: null,
      migratedFrom,
      reason: `${filePath} failed structural validation (${issues.length} issue(s)); first: ${issues[0].code}@${issues[0].path}`,
      issues,
    };
  }

  return {
    ...base,
    state: "ok",
    store: file as unknown as GraphStoreFile,
    reason: null,
    issues: [],
    migratedFrom,
  };
}

/**
 * Structural validation of a parsed store file. Every stored node/relation is re-validated with the
 * CONTRACT's own per-row validators (`validateGraphNode` / `validateGraphRelation`) — the same
 * functions PEC-002 ships — so "the store agrees with the contract" has one judge, not two.
 */
export function validateStoreFile(file: Record<string, unknown>): StoreIssue[] {
  const issues: StoreIssue[] = [];
  const nonEmptyString = (key: string): string | null => {
    const value = file[key];
    if (!(key in file)) {
      issues.push(issue("STORE_FIELD_MISSING", key, "required field is absent"));
      return null;
    }
    if (typeof value !== "string" || value === "") {
      issues.push(issue("STORE_FIELD_WRONG_TYPE", key, "expected a non-empty string"));
      return null;
    }
    return value;
  };

  nonEmptyString("graphId");
  nonEmptyString("workspaceScope");
  nonEmptyString("createdAt");
  nonEmptyString("updatedAt");

  const recordField = (key: string): Record<string, unknown> => {
    const value = file[key];
    if (!(key in file)) {
      issues.push(issue("STORE_FIELD_MISSING", key, "required field is absent"));
      return {};
    }
    if (!isPlainObject(value)) {
      issues.push(issue("STORE_FIELD_WRONG_TYPE", key, "expected an object map"));
      return {};
    }
    return value;
  };
  const arrayField = (key: string): unknown[] => {
    const value = file[key];
    if (!(key in file)) {
      issues.push(issue("STORE_FIELD_MISSING", key, "required field is absent"));
      return [];
    }
    if (!Array.isArray(value)) {
      issues.push(issue("STORE_FIELD_WRONG_TYPE", key, "expected an array"));
      return [];
    }
    return value;
  };

  const nodes = recordField("nodes");
  const relations = recordField("relations");
  const watermarks = recordField("watermarks");
  const dirty = arrayField("dirty");
  const failures = arrayField("failures");
  const ingests = arrayField("ingests");
  if (issues.length > 0) return issues;

  for (const [key, node] of Object.entries(nodes)) {
    const rowIssues: ContractIssue[] = [];
    validateGraphNode(node, rowIssues, `nodes.${key}`);
    if (isPlainObject(node) && node.id !== key) {
      issues.push(issue("STORE_NODE_INVALID", `nodes.${key}.id`, `map key ${JSON.stringify(key)} disagrees with node id ${JSON.stringify(node.id)}`));
    }
    for (const rowIssue of rowIssues) {
      issues.push(issue("STORE_NODE_INVALID", rowIssue.path, `${rowIssue.code}: ${rowIssue.message}`));
    }
  }
  for (const [key, relation] of Object.entries(relations)) {
    const rowIssues: ContractIssue[] = [];
    validateGraphRelation(relation, rowIssues, `relations.${key}`);
    if (isPlainObject(relation) && relation.id !== key) {
      issues.push(issue("STORE_RELATION_INVALID", `relations.${key}.id`, `map key ${JSON.stringify(key)} disagrees with relation id ${JSON.stringify(relation.id)}`));
    }
    for (const rowIssue of rowIssues) {
      issues.push(issue("STORE_RELATION_INVALID", rowIssue.path, `${rowIssue.code}: ${rowIssue.message}`));
    }
  }
  for (const [key, watermark] of Object.entries(watermarks)) {
    if (!isPlainObject(watermark)) {
      issues.push(issue("STORE_WATERMARK_INVALID", `watermarks.${key}`, "expected an object"));
      continue;
    }
    if (watermark.sourceKey !== key) {
      issues.push(issue("STORE_WATERMARK_INVALID", `watermarks.${key}.sourceKey`, "map key disagrees with sourceKey"));
    }
    for (const field of ["sourceFingerprint", "sliceHash", "ingestedAt", "coverageScope", "lastOutcome"]) {
      if (typeof watermark[field] !== "string" || (watermark[field] as string) === "") {
        issues.push(issue("STORE_WATERMARK_INVALID", `watermarks.${key}.${field}`, "expected a non-empty string"));
      }
    }
    for (const field of ["nodeIds", "relationIds", "incomplete"]) {
      if (!Array.isArray(watermark[field])) {
        issues.push(issue("STORE_WATERMARK_INVALID", `watermarks.${key}.${field}`, "expected an array"));
      }
    }
    for (const field of ["unchangedAttempts", "failedAttempts", "nodeCount", "relationCount"]) {
      if (typeof watermark[field] !== "number" || !Number.isFinite(watermark[field])) {
        issues.push(issue("STORE_WATERMARK_INVALID", `watermarks.${key}.${field}`, "expected a finite number"));
      }
    }
  }
  for (const [i, key] of dirty.entries()) {
    if (!isPlainObject(key)) issues.push(issue("STORE_FIELD_WRONG_TYPE", `dirty[${i}]`, "expected an object"));
    else if (typeof key.sourceKey !== "string" || typeof key.reason !== "string") {
      issues.push(issue("STORE_FIELD_WRONG_TYPE", `dirty[${i}]`, "sourceKey and reason must be strings"));
    }
  }
  for (const [i, failure] of failures.entries()) {
    if (!isPlainObject(failure)) issues.push(issue("STORE_FIELD_WRONG_TYPE", `failures[${i}]`, "expected an object"));
    else if (typeof failure.sourceKey !== "string" || typeof failure.code !== "string") {
      issues.push(issue("STORE_FIELD_WRONG_TYPE", `failures[${i}]`, "sourceKey and code must be strings"));
    }
  }
  for (const [i, record] of ingests.entries()) {
    if (!isPlainObject(record)) issues.push(issue("STORE_FIELD_WRONG_TYPE", `ingests[${i}]`, "expected an object"));
    else if (typeof record.sourceKey !== "string" || typeof record.outcome !== "string") {
      issues.push(issue("STORE_FIELD_WRONG_TYPE", `ingests[${i}]`, "sourceKey and outcome must be strings"));
    } else {
      // Removals are optional BY HISTORY (a pre-PEC-005 journal row has no such field) but never by
      // type: a present-but-wrong value would make the as-of replay treat "unreadable" as "nothing
      // removed", which is precisely the lower-bound-vs-empty confusion the replay must avoid.
      for (const key of ["removedNodeIds", "removedRelationIds"]) {
        if (record[key] === undefined) continue;
        if (!Array.isArray(record[key]) || record[key].some((id) => typeof id !== "string")) {
          issues.push(issue("STORE_FIELD_WRONG_TYPE", `ingests[${i}].${key}`, "expected an array of id strings when present"));
        }
      }
    }
  }
  return issues;
}

// ── INGEST ────────────────────────────────────────────────────────────────────────────────────

function validateSlice(slice: GraphSlice): StoreIssue[] {
  const issues: StoreIssue[] = [];
  if (!isPlainObject(slice) || !Array.isArray(slice.nodes) || !Array.isArray(slice.relations) || !Array.isArray(slice.incomplete)) {
    issues.push(issue("STORE_SLICE_INVALID", "", "slice must carry nodes[], relations[] and incomplete[]"));
    return issues;
  }
  const nodeIds = new Set<string>();
  slice.nodes.forEach((node, i) => {
    const rowIssues: ContractIssue[] = [];
    validateGraphNode(node, rowIssues, `nodes[${i}]`);
    for (const rowIssue of rowIssues) {
      issues.push(issue("STORE_SLICE_INVALID", rowIssue.path, `${rowIssue.code}: ${rowIssue.message}`));
    }
    const id = isPlainObject(node) ? node.id : null;
    if (typeof id === "string") {
      if (nodeIds.has(id)) {
        issues.push(issue("STORE_SLICE_INVALID", `nodes[${i}].id`, `${JSON.stringify(id)} appears twice in one slice — node ids are natural keys`));
      }
      nodeIds.add(id);
    }
  });
  const relationIds = new Set<string>();
  slice.relations.forEach((relation, i) => {
    const rowIssues: ContractIssue[] = [];
    validateGraphRelation(relation, rowIssues, `relations[${i}]`);
    for (const rowIssue of rowIssues) {
      issues.push(issue("STORE_SLICE_INVALID", rowIssue.path, `${rowIssue.code}: ${rowIssue.message}`));
    }
    const id = isPlainObject(relation) ? relation.id : null;
    if (typeof id === "string") {
      if (relationIds.has(id)) {
        issues.push(issue("STORE_SLICE_INVALID", `relations[${i}].id`, `${JSON.stringify(id)} appears twice in one slice — merge the evidence instead`));
      }
      relationIds.add(id);
    }
  });
  slice.incomplete.forEach((item, i) => {
    if (!isPlainObject(item) || typeof item.aspect !== "string" || typeof item.reason !== "string" || !Array.isArray(item.affectedNodeIds)) {
      issues.push(issue("STORE_SLICE_INVALID", `incomplete[${i}]`, "incomplete items need aspect, reason and affectedNodeIds[]"));
    }
  });
  return issues;
}

function dirtyFor(store: GraphStoreFile, sourceKey: string): DirtyKey[] {
  return store.dirty.filter((key) => key.sourceKey === sourceKey);
}

function markDirty(store: GraphStoreFile, entry: Omit<DirtyKey, "firstDirtyAt" | "lastAttemptAt" | "attempts">, at: string): DirtyKey {
  const existing = store.dirty.find((key) => key.sourceKey === entry.sourceKey && key.nodeId === entry.nodeId);
  if (existing) {
    // One dirty key per (source, node): a second marking UPDATES the reason instead of stacking rows —
    // otherwise a repeatedly failing source would grow the ledger without bound and the count would
    // stop meaning "how many things need recompute".
    existing.reason = entry.reason;
    existing.detail = entry.detail;
    existing.lastAttemptAt = at;
    existing.attempts += 1;
    return existing;
  }
  const created: DirtyKey = { ...entry, firstDirtyAt: at, lastAttemptAt: at, attempts: 1 };
  store.dirty.push(created);
  return created;
}

function clearDirty(store: GraphStoreFile, sourceKey: string, nodeIds: readonly string[]): void {
  const keep = new Set(nodeIds);
  store.dirty = store.dirty.filter((key) => key.sourceKey !== sourceKey || (key.nodeId !== null && !keep.has(key.nodeId)));
}

function appendRecord(store: GraphStoreFile, record: IngestRecord): void {
  store.ingests.push(record);
  if (store.ingests.length > MAX_INGEST_RECORDS) store.ingests = store.ingests.slice(-MAX_INGEST_RECORDS);
}

function appendFailure(store: GraphStoreFile, failure: IngestFailure): void {
  store.failures.push(failure);
  if (store.failures.length > MAX_FAILURE_RECORDS) store.failures = store.failures.slice(-MAX_FAILURE_RECORDS);
}

function recordFailure(
  store: GraphStoreFile,
  sourceKey: string,
  code: IngestFailure["code"],
  detail: string,
  at: string,
  retryable: boolean,
): IngestFailure {
  const previous = store.failures.filter((f) => f.sourceKey === sourceKey).length;
  const failure: IngestFailure = { sourceKey, at, code, detail, attempts: previous + 1, retryable };
  appendFailure(store, failure);
  return failure;
}

/** How many dirty keys exist before an ingest — the reading an IngestRecord's `dirtyBefore` quotes. */
function dirtyCount(store: GraphStoreFile): number {
  return store.dirty.length;
}

/**
 * The fingerprint short-circuit, as a FUNCTION so `ingestSource` can take it BEFORE it derives.
 *
 * This placement is load-bearing, not cosmetic: if the skip lived only inside `ingestSlice`, a caller
 * that derives through a producer would pay the whole derivation cost on every no-op re-ingest (and a
 * producer that throws on an unchanged source would report `failed` for a source that needs no work
 * at all). Returns `null` when the source must actually be (re)derived.
 */
function unchangedOutcome(store: GraphStoreFile, sourceKey: string, fingerprint: string, at: string): IngestOutcome | null {
  const previous = store.watermarks[sourceKey] ?? null;
  if (!previous || previous.sourceFingerprint !== fingerprint) return null;
  // A dirty source must actually re-derive: reporting "unchanged" there would turn a retry into a
  // silent no-op that reports success — the exact failure the dirty ledger exists to prevent.
  if (dirtyFor(store, sourceKey).length > 0) return null;
  previous.unchangedAttempts += 1;
  previous.lastOutcome = "unchanged";
  const record: IngestRecord = {
    ingestId: `ingest-${sha256Hex(`${sourceKey}|${fingerprint}|${at}|unchanged`).slice(0, 16)}`,
    sourceKey,
    at,
    outcome: "unchanged",
    previousFingerprint: previous.sourceFingerprint,
    sourceFingerprint: fingerprint,
    coverageScope: previous.coverageScope,
    recomputedNodeIds: [],
    recomputedRelationIds: [],
    dirtyMarkedNodeIds: [],
    dirtyBefore: dirtyCount(store),
    dirtyPeak: dirtyCount(store),
    dirtyAfter: dirtyCount(store),
    incomplete: previous.incomplete,
  };
  appendRecord(store, record);
  return {
    state: "unchanged",
    sourceKey,
    sourceFingerprint: fingerprint,
    record,
    issues: [],
    dirtyKeys: [],
    recomputedNodeIds: [],
    recomputedRelationIds: [],
    dirtyMarkedNodeIds: [],
    reason: `fingerprint ${fingerprint} was already applied at ${previous.ingestedAt}`,
  };
}

export interface IngestSliceInput {
  sourceKey: string;
  sourceFingerprint: string;
  slice: GraphSlice;
  coverageScope?: string;
  at?: string;
  /** Bypass the unchanged-fingerprint short-circuit. REQUIRED when retrying a source marked dirty
   *  without a fingerprint change (the retry must actually re-derive, not report "unchanged"). */
  recompute?: boolean;
}

/**
 * Ingest ONE source's slice. Idempotent by natural key; failures leave the node/relation tables
 * UNTOUCHED and record the dirty ledger + a failure row.
 */
export function ingestSlice(store: GraphStoreFile, input: IngestSliceInput): IngestOutcome {
  const at = isoNow(input.at);
  const sourceKey = input.sourceKey;
  const fingerprint = input.sourceFingerprint;
  const emptyOutcome = (state: IngestState, reason: string | null, issues: StoreIssue[]): IngestOutcome => ({
    state,
    sourceKey,
    sourceFingerprint: fingerprint,
    record: null,
    issues,
    dirtyKeys: dirtyFor(store, sourceKey),
    recomputedNodeIds: [],
    recomputedRelationIds: [],
    dirtyMarkedNodeIds: [],
    reason,
  });

  if (typeof sourceKey !== "string" || sourceKey.trim() === "") {
    return emptyOutcome("not-evaluated", "sourceKey must be a non-empty string", [
      issue("STORE_SOURCE_KEY_INVALID", "sourceKey", "expected a non-empty string"),
    ]);
  }
  if (typeof fingerprint !== "string" || !(SOURCE_FINGERPRINT_RE.test(fingerprint) || UNFINGERPRINTED_RE.test(fingerprint))) {
    const detail = `expected "sha256:<64 hex>" or "unfingerprinted:<reason>", got ${JSON.stringify(fingerprint)}`;
    recordFailure(store, sourceKey, "STORE_SOURCE_FINGERPRINT_INVALID", detail, at, true);
    markDirty(store, { sourceKey, nodeId: null, reason: "ingest-failed", detail }, at);
    return emptyOutcome("not-evaluated", detail, [issue("STORE_SOURCE_FINGERPRINT_INVALID", "sourceFingerprint", detail)]);
  }

  const previous = store.watermarks[sourceKey] ?? null;

  // Mechanism (a): the fingerprint short-circuit (shared with `ingestSource`, which takes it before
  // deriving). Skipping is only legal when the source is NOT dirty.
  if (!input.recompute) {
    const skipped = unchangedOutcome(store, sourceKey, fingerprint, at);
    if (skipped) return skipped;
  }

  const issues = validateSlice(input.slice);
  if (issues.length > 0) {
    const detail = `${issues.length} slice issue(s); first: ${issues[0].code}@${issues[0].path}`;
    const dirtyBefore = dirtyCount(store);
    recordFailure(store, sourceKey, "STORE_SLICE_INVALID", detail, at, true);
    for (const nodeId of previous?.nodeIds ?? []) {
      markDirty(store, { sourceKey, nodeId, reason: "ingest-failed", detail }, at);
    }
    if ((previous?.nodeIds ?? []).length === 0) markDirty(store, { sourceKey, nodeId: null, reason: "ingest-failed", detail }, at);
    if (previous) previous.lastOutcome = "failed";
    appendRecord(store, {
      ingestId: `ingest-${sha256Hex(`${sourceKey}|${fingerprint}|${at}|failed`).slice(0, 16)}`,
      sourceKey,
      at,
      outcome: "failed",
      previousFingerprint: previous?.sourceFingerprint ?? null,
      sourceFingerprint: fingerprint,
      coverageScope: input.coverageScope ?? previous?.coverageScope ?? sourceKey,
      recomputedNodeIds: [],
      recomputedRelationIds: [],
      removedNodeIds: [],
      removedRelationIds: [],
      dirtyMarkedNodeIds: dirtyFor(store, sourceKey).map((key) => key.nodeId).filter((id): id is string => id !== null),
      dirtyBefore,
      dirtyPeak: dirtyCount(store),
      dirtyAfter: dirtyCount(store),
      incomplete: input.slice.incomplete,
    });
    return {
      ...emptyOutcome("failed", detail, issues),
      dirtyKeys: dirtyFor(store, sourceKey),
      dirtyMarkedNodeIds: dirtyFor(store, sourceKey).map((key) => key.nodeId).filter((id): id is string => id !== null),
    };
  }

  // ── commit ────────────────────────────────────────────────────────────────────────────────────
  const dirtyBefore = dirtyCount(store);
  const previousNodeIds = previous?.nodeIds ?? [];
  const previousRelationIds = previous?.relationIds ?? [];
  const nextNodeIds = uniqueStrings(input.slice.nodes.map((node) => node.id));
  const nextRelationIds = uniqueStrings(input.slice.relations.map((relation) => relation.id));
  const affected = uniqueStrings([...previousNodeIds, ...nextNodeIds]);
  const removedNodeIds = previousNodeIds.filter((id) => !nextNodeIds.includes(id));
  const removedRelationIds = previousRelationIds.filter((id) => !nextRelationIds.includes(id));
  const fingerprintChanged = previous !== null && previous.sourceFingerprint !== fingerprint;

  // A fingerprint change marks its own rows dirty BEFORE rewriting them. The mark is what a consumer
  // sees if the process dies mid-ingest; the clear below is what makes the retry idempotent.
  // (`incomplete[]` is NOT marked here — see DIRTY_REASONS: it is a recorded gap in the source, carried
  // on the watermark and projected into the document's `unknown`, not a unit of retryable work.)
  const dirtyMarkedNodeIds: string[] = [];
  if (fingerprintChanged) {
    for (const nodeId of affected) {
      markDirty(store, { sourceKey, nodeId, reason: "fingerprint-changed", detail: `${previous?.sourceFingerprint} → ${fingerprint}` }, at);
      dirtyMarkedNodeIds.push(nodeId);
    }
  }
  const dirtyPeak = dirtyCount(store);

  const otherOwner = (id: string, kind: "nodes" | "relations"): boolean =>
    Object.values(store.watermarks).some(
      (watermark) => watermark.sourceKey !== sourceKey && (kind === "nodes" ? watermark.nodeIds : watermark.relationIds).includes(id),
    );

  for (const node of input.slice.nodes) {
    const existing = store.nodes[node.id];
    store.nodes[node.id] = existing ? mergeNodeNodes(existing, node) : node;
  }
  for (const relation of input.slice.relations) {
    const existing = store.relations[relation.id];
    store.relations[relation.id] = existing ? mergeRelationRows(existing, relation) : relation;
  }
  // Prune ONLY ids this source no longer contributes and nobody else owns. The pruned ids are
  // journaled (below) so an as-of replay can date the withdrawal, not merely observe its absence.
  const prunedNodeIds: string[] = [];
  const prunedRelationIds: string[] = [];
  for (const nodeId of removedNodeIds) {
    if (!otherOwner(nodeId, "nodes")) {
      delete store.nodes[nodeId];
      prunedNodeIds.push(nodeId);
    }
  }
  for (const relationId of removedRelationIds) {
    if (!otherOwner(relationId, "relations")) {
      delete store.relations[relationId];
      prunedRelationIds.push(relationId);
    }
  }

  const sliceHash = fingerprintOfText(stableStringify(input.slice));
  store.watermarks[sourceKey] = {
    sourceKey,
    sourceFingerprint: fingerprint,
    sliceHash,
    ingestedAt: at,
    coverageScope: input.coverageScope ?? previous?.coverageScope ?? sourceKey,
    nodeIds: nextNodeIds,
    relationIds: nextRelationIds,
    nodeCount: nextNodeIds.length,
    relationCount: nextRelationIds.length,
    incomplete: input.slice.incomplete,
    unchangedAttempts: previous?.unchangedAttempts ?? 0,
    failedAttempts: 0,
    lastOutcome: "applied",
  };

  // Clear every dirty key this successful apply was responsible for: the source's source-level key,
  // the ids it just rewrote, and (for a fingerprint change) the ids it marked.
  clearDirty(store, sourceKey, uniqueStrings([...nextNodeIds, ...dirtyMarkedNodeIds]));

  const record: IngestRecord = {
    ingestId: `ingest-${sha256Hex(`${sourceKey}|${fingerprint}|${at}|applied`).slice(0, 16)}`,
    sourceKey,
    at,
    outcome: "applied",
    previousFingerprint: previous?.sourceFingerprint ?? null,
    sourceFingerprint: fingerprint,
    coverageScope: store.watermarks[sourceKey].coverageScope,
    recomputedNodeIds: nextNodeIds,
    recomputedRelationIds: nextRelationIds,
    removedNodeIds: prunedNodeIds,
    removedRelationIds: prunedRelationIds,
    dirtyMarkedNodeIds: uniqueStrings(dirtyMarkedNodeIds),
    dirtyBefore,
    dirtyPeak,
    dirtyAfter: dirtyCount(store),
    incomplete: input.slice.incomplete,
  };
  appendRecord(store, record);

  return {
    state: "applied",
    sourceKey,
    sourceFingerprint: fingerprint,
    record,
    issues: [],
    dirtyKeys: dirtyFor(store, sourceKey),
    recomputedNodeIds: nextNodeIds,
    recomputedRelationIds: nextRelationIds,
    dirtyMarkedNodeIds: record.dirtyMarkedNodeIds,
    reason: null,
  };
}

/**
 * Ingest through a PRODUCER. This is the shape a caller uses when deriving the slice can itself fail
 * (read a file, parse a report): a throw becomes a `failed` outcome with the source's previous rows
 * intact and a dirty key pending, never an empty graph with a success state.
 */
export function ingestSource(
  store: GraphStoreFile,
  input: {
    sourceKey: string;
    sourceFingerprint: string;
    produce: () => GraphSlice;
    coverageScope?: string;
    at?: string;
    recompute?: boolean;
  },
): IngestOutcome {
  // The short-circuit comes FIRST, before `produce()`. Deriving an unchanged source would burn the
  // expensive half of the pipeline to learn what the watermark already knew — and a producer that
  // throws on an unchanged source would be reported as `failed` for work that needs no doing.
  if (!input.recompute) {
    const skipped = unchangedOutcome(store, input.sourceKey, input.sourceFingerprint, isoNow(input.at));
    if (skipped) return skipped;
  }
  let slice: GraphSlice;
  try {
    slice = input.produce();
  } catch (err) {
    const at = isoNow(input.at);
    const detail = (err as Error)?.message ?? String(err);
    const dirtyBefore = dirtyCount(store);
    recordFailure(store, input.sourceKey, "producer-threw", detail, at, true);
    const previous = store.watermarks[input.sourceKey] ?? null;
    const nodeIds = previous?.nodeIds ?? [];
    if (nodeIds.length === 0) {
      markDirty(store, { sourceKey: input.sourceKey, nodeId: null, reason: "ingest-failed", detail }, at);
    } else {
      for (const nodeId of nodeIds) {
        markDirty(store, { sourceKey: input.sourceKey, nodeId, reason: "ingest-failed", detail }, at);
      }
    }
    if (previous) previous.lastOutcome = "failed";
    if (previous) previous.failedAttempts += 1;
    const record: IngestRecord = {
      ingestId: `ingest-${sha256Hex(`${input.sourceKey}|${input.sourceFingerprint}|${at}|producer-threw`).slice(0, 16)}`,
      sourceKey: input.sourceKey,
      at,
      outcome: "failed",
      previousFingerprint: previous?.sourceFingerprint ?? null,
      sourceFingerprint: input.sourceFingerprint,
      coverageScope: input.coverageScope ?? previous?.coverageScope ?? input.sourceKey,
      recomputedNodeIds: [],
      recomputedRelationIds: [],
      dirtyMarkedNodeIds: (previous?.nodeIds ?? []).slice(),
      dirtyBefore,
      dirtyPeak: dirtyCount(store),
      dirtyAfter: dirtyCount(store),
      incomplete: [],
    };
    appendRecord(store, record);
    return {
      state: "failed",
      sourceKey: input.sourceKey,
      sourceFingerprint: input.sourceFingerprint,
      record,
      issues: [issue("STORE_SLICE_INVALID", "produce()", detail)],
      dirtyKeys: dirtyFor(store, input.sourceKey),
      recomputedNodeIds: [],
      recomputedRelationIds: [],
      dirtyMarkedNodeIds: record.dirtyMarkedNodeIds,
      reason: `producer threw: ${detail}`,
    };
  }
  return ingestSlice(store, {
    sourceKey: input.sourceKey,
    sourceFingerprint: input.sourceFingerprint,
    slice,
    coverageScope: input.coverageScope,
    at: input.at,
    recompute: input.recompute,
  });
}

/**
 * Retry every dirty source through a resolver. `resolve` returns the fresh slice, or `null` when the
 * source still cannot be derived — in which case its dirty keys STAY (with `attempts` incremented),
 * so "tried and still broken" is recorded rather than reported as done.
 */
export function retryDirtySources(
  store: GraphStoreFile,
  options: {
    resolve: (sourceKey: string) => { sourceFingerprint: string; slice: GraphSlice; coverageScope?: string } | null;
    at?: string;
  },
): RetryOutcome {
  const at = isoNow(options.at);
  const sources = uniqueStrings(store.dirty.map((key) => key.sourceKey));
  if (sources.length === 0) return { state: "nothing-dirty", attempts: [], dirtyAfter: [] };
  const attempts: RetryAttempt[] = [];
  for (const sourceKey of sources) {
    const resolved = options.resolve(sourceKey);
    if (!resolved) {
      for (const key of dirtyFor(store, sourceKey)) {
        key.attempts += 1;
        key.lastAttemptAt = at;
      }
      attempts.push({ sourceKey, state: "unresolved", reason: "resolver returned no slice", recomputedNodeIds: [] });
      continue;
    }
    const outcome = ingestSlice(store, {
      sourceKey,
      sourceFingerprint: resolved.sourceFingerprint,
      slice: resolved.slice,
      coverageScope: resolved.coverageScope,
      at,
      recompute: true,
    });
    attempts.push({
      sourceKey,
      state: outcome.state === "applied" ? "applied" : outcome.state === "failed" ? "failed" : "not-evaluated",
      reason: outcome.reason,
      recomputedNodeIds: outcome.recomputedNodeIds,
    });
  }
  return { state: "retried", attempts, dirtyAfter: [...store.dirty] };
}

/**
 * Mark every source owned by the store but ABSENT from the current run. Called after a run enumerated
 * its inputs: a source that silently disappeared must not silently keep contributing nodes as if it
 * were still covered. Nothing is deleted here — the rows stay and the dirty ledger says they are stale
 * (deleting them on absence is how a transient read failure becomes permanent data loss).
 */
export function markAbsentSourcesDirty(
  store: GraphStoreFile,
  activeSourceKeys: readonly string[],
  options: { at?: string } = {},
): DirtyKey[] {
  const at = isoNow(options.at);
  const active = new Set(activeSourceKeys);
  const marked: DirtyKey[] = [];
  for (const watermark of Object.values(store.watermarks)) {
    if (active.has(watermark.sourceKey)) continue;
    for (const nodeId of watermark.nodeIds) {
      marked.push(markDirty(store, { sourceKey: watermark.sourceKey, nodeId, reason: "source-absent", detail: `not present in the run at ${at}` }, at));
    }
    if (watermark.nodeIds.length === 0) {
      marked.push(markDirty(store, { sourceKey: watermark.sourceKey, nodeId: null, reason: "source-absent", detail: `not present in the run at ${at}` }, at));
    }
  }
  return marked;
}

// ── QUERIES ────────────────────────────────────────────────────────────────────────────────────

export function dirtyKeys(store: GraphStoreFile, filter: { sourceKey?: string; reason?: DirtyReason } = {}): DirtyKey[] {
  return store.dirty.filter(
    (key) => (filter.sourceKey === undefined || key.sourceKey === filter.sourceKey) && (filter.reason === undefined || key.reason === filter.reason),
  );
}

export function storeReadings(store: GraphStoreFile): StoreReadings {
  const nodeKinds: Record<string, number> = {};
  for (const node of Object.values(store.nodes)) nodeKinds[node.kind] = (nodeKinds[node.kind] ?? 0) + 1;
  const relationKinds: Record<string, number> = {};
  const assertionLevelCounts: Record<string, number> = {};
  for (const relation of Object.values(store.relations)) {
    relationKinds[relation.kind] = (relationKinds[relation.kind] ?? 0) + 1;
    assertionLevelCounts[relation.evidenceType] = (assertionLevelCounts[relation.evidenceType] ?? 0) + 1;
  }
  const dirtyReasons: Record<string, number> = {};
  for (const key of store.dirty) dirtyReasons[key.reason] = (dirtyReasons[key.reason] ?? 0) + 1;
  const ingestTimes = store.ingests.map((record) => record.at).sort();
  return {
    graphId: store.graphId,
    contractVersion: store.contractVersion,
    storeSchemaVersion: store.storeSchemaVersion,
    workspaceScope: store.workspaceScope,
    createdAt: store.createdAt,
    updatedAt: store.updatedAt,
    nodeCount: Object.keys(store.nodes).length,
    relationCount: Object.keys(store.relations).length,
    dirtyCount: store.dirty.length,
    sourceCount: Object.keys(store.watermarks).length,
    failureCount: store.failures.length,
    ingestCount: store.ingests.length,
    lastIngestAt: ingestTimes.length > 0 ? ingestTimes[ingestTimes.length - 1] : null,
    nodeKinds,
    relationKinds,
    assertionLevelCounts,
    dirtyReasons,
    journalTruncated: store.ingests.length >= MAX_INGEST_RECORDS || store.failures.length >= MAX_FAILURE_RECORDS,
  };
}

/** How many nodes are owned by `sourceKey` — the "affected set" size an ingest quotes. */
export function ownedIds(store: GraphStoreFile, sourceKey: string): { nodeIds: string[]; relationIds: string[] } {
  const watermark = store.watermarks[sourceKey];
  return watermark ? { nodeIds: [...watermark.nodeIds], relationIds: [...watermark.relationIds] } : { nodeIds: [], relationIds: [] };
}

// ── SNAPSHOT (store → contract document) ────────────────────────────────────────────────────

/**
 * Project the store into a `GraphDocument`. Accepts a `StoreReading` on purpose: a reading that is not
 * `ok` becomes `not-evaluated` HERE, so the "unreadable store" case cannot be turned into an empty
 * document by a caller who forgot to check the state.
 */
export function snapshotDocument(source: GraphStoreFile | StoreReading): SnapshotOutcome {
  if (!("storeSchemaVersion" in source)) {
    if (source.state !== "ok" || source.store === null) {
      return {
        state: "not-evaluated",
        reason: `store is ${source.state}: ${source.reason ?? "no reason recorded"}`,
        issues: source.issues,
      };
    }
    return snapshotDocument(source.store);
  }
  const store = source;

  const nodeIds = Object.keys(store.nodes).sort();
  const nodes = nodeIds.map((id) => store.nodes[id]);
  const nodeIdSet = new Set(nodeIds);
  const relationIds = Object.keys(store.relations).sort();
  const relations = relationIds.map((id) => store.relations[id]);

  // ── COVERAGE: a source is EXCLUDED only while it has PENDING work ────────────────────────────
  // The `failures` journal is HISTORY (a source that failed once and then applied cleanly is still
  // listed there). Deriving coverage from history would leave a store permanently "partial" after a
  // single recovered failure — a green store reporting itself as degraded forever. So "pending" is
  // read from the CURRENT state: a dirty key, a watermark whose last outcome was a failure, or a
  // retryable failure for a source that never produced a watermark at all.
  const dirtySources = uniqueStrings(store.dirty.map((key) => key.sourceKey));
  const failedLastOutcome = Object.values(store.watermarks)
    .filter((watermark) => watermark.lastOutcome === "failed")
    .map((watermark) => watermark.sourceKey);
  const failedNeverApplied = uniqueStrings(store.failures.filter((failure) => failure.retryable).map((failure) => failure.sourceKey)).filter(
    (sourceKey) => !(sourceKey in store.watermarks),
  );
  const pendingSources = uniqueStrings([...dirtySources, ...failedLastOutcome, ...failedNeverApplied]).sort();
  const includedSources = Object.values(store.watermarks)
    .filter((watermark) => watermark.lastOutcome === "applied" || watermark.lastOutcome === "unchanged")
    .map((watermark) => watermark.sourceKey)
    .sort();

  let coverage: Coverage;
  if (includedSources.length === 0 && pendingSources.length === 0) {
    // A brand-new store covered nothing — "none", not "full" (which would claim a full sweep of an
    // empty source list) and not "unknown" (which would claim we tried and could not tell).
    coverage = { state: "none", scope: store.graphId, includedSources: [], excludedSources: [], note: null };
  } else if (pendingSources.length > 0) {
    coverage = {
      state: "partial",
      scope: store.graphId,
      includedSources,
      excludedSources: pendingSources,
      note: `${store.dirty.length} dirty key(s) pending recompute across ${pendingSources.length} source(s)`,
    };
  } else {
    coverage = { state: "full", scope: store.graphId, includedSources, excludedSources: [], note: null };
  }

  const items: UnknownItem[] = [];
  const pushItem = (aspect: string, reason: string, affectedNodeIds: string[]): void => {
    items.push({ aspect, reason, affectedNodeIds: affectedNodeIds.filter((id) => nodeIdSet.has(id)) });
  };
  for (const watermark of Object.values(store.watermarks)) {
    for (const item of watermark.incomplete) pushItem(item.aspect, item.reason, item.affectedNodeIds);
  }
  for (const key of store.dirty) {
    pushItem(`dirty:${key.reason}:${key.sourceKey}`, key.detail, key.nodeId === null ? [] : [key.nodeId]);
  }
  // Only failures that are still PENDING — a recovered source's history is not an open unknown.
  for (const failure of store.failures) {
    if (!pendingSources.includes(failure.sourceKey)) continue;
    pushItem(`ingest-failure:${failure.sourceKey}`, `${failure.code}: ${failure.detail}`, []);
  }
  const unknown: UnknownRecord =
    items.length > 0
      ? { state: "recorded", items, note: null }
      : { state: "none-recorded", items: [], note: null };

  const documentInput = {
    graphId: store.graphId,
    workspaceScope: store.workspaceScope,
    createdAt: store.updatedAt,
    sourceFingerprint: combinedFingerprint(store),
    coverage,
    unknown,
    nodes,
    relations: relations.length > 0 ? { state: "evaluated" as const, relations, reason: null } : evaluatedZeroRelations(),
  };

  const result: GraphValidationResult = createGraphDocument(documentInput);
  if (!result.ok) {
    return {
      state: "not-evaluated",
      reason: `assembled document failed contract validation (${result.issues.length} issue(s)); first: ${result.issues[0].code}@${result.issues[0].path}`,
      issues: result.issues,
    };
  }
  return { state: "ok", document: result.document };
}

/**
 * The document's `sourceFingerprint`: a digest over the SORTED (sourceKey, fingerprint) pairs of every
 * applied source. Deterministic and failable — an empty store has no pairs, and the contract has no
 * legal way to say "digest of nothing", so it reports `unfingerprinted:` instead of a fake hash.
 */
export function combinedFingerprint(store: GraphStoreFile): string {
  const pairs = Object.values(store.watermarks)
    .map((watermark) => `${watermark.sourceKey}=${watermark.sourceFingerprint}`)
    .sort();
  if (pairs.length === 0) return unfingerprinted("no source has been ingested into this store");
  return fingerprintOfText(pairs.join("\n"));
}

// ── ADAPTERS (real carriers → GraphSlice) ───────────────────────────────────────────────────

/**
 * Locate a `## <heading>` section and its 1-based inclusive line span. Evidence refs in this repo are
 * `{taskId, section, startLine, endLine, excerptHash}` — the span is part of the citation, so it must
 * be measured, not assumed.
 */
export function sectionSpan(text: string, heading: string): { startLine: number; endLine: number; body: string } | null {
  const lines = String(text).split(/\r?\n/);
  const wanted = heading.trim();
  let start = -1;
  let depth = 2;
  for (let i = 0; i < lines.length; i++) {
    const match = lines[i].match(/^(#{1,6})\s+(.*)$/);
    if (!match) continue;
    if (match[2].trim() === wanted) {
      start = i;
      depth = match[1].length;
      break;
    }
  }
  if (start < 0) return null;
  let end = lines.length - 1;
  for (let i = start + 1; i < lines.length; i++) {
    const match = lines[i].match(/^(#{1,6})\s+/);
    if (match && match[1].length <= depth) {
      end = i - 1;
      break;
    }
  }
  return { startLine: start + 1, endLine: end + 1, body: lines.slice(start + 1, end + 1).join("\n") };
}

/**
 * Derive a ref's canonical locator through the CONTRACT's derivation (never a local copy of the
 * format string). The cast is only about TypeScript's index-signature complaint: `locatorFor` takes
 * `Pick<GraphEvidenceRef,"kind"> & Record<string, unknown>`, and an interface has no index signature.
 */
function derivedLocatorOf(ref: GraphEvidenceRef): string | null {
  return locatorFor(ref as unknown as Pick<GraphEvidenceRef, "kind"> & Record<string, unknown>);
}

/**
 * Map a task-history report (`report.json`, the real carrier under
 * `.quay/task-history-reports/<runId>/`) onto a slice. This INGESTS BY MAPPING: every field used here
 * already exists in the report, and nothing is invented — a missing required attr omits the node and
 * reports an `IncompleteItem` instead of fabricating a blank.
 */
export function sliceFromTaskHistoryReport(input: {
  report: unknown;
  reportRunId: string;
  workspaceScope?: string;
}): GraphSlice {
  const report = input.report;
  if (!isPlainObject(report)) throw new GraphStoreError("STORE_SLICE_INVALID", "report is not an object");
  const runId = input.reportRunId;
  if (typeof runId !== "string" || runId === "") throw new GraphStoreError("STORE_SLICE_INVALID", "reportRunId is required (evidence refs are keyed by it)");

  const nodes: GraphNode[] = [];
  const relations: GraphRelation[] = [];
  const incomplete: IncompleteItem[] = [];
  const nodeIds = new Set<string>();

  const addNode = (node: GraphNode): void => {
    if (nodeIds.has(node.id)) return;
    nodeIds.add(node.id);
    nodes.push(node);
  };

  const observe = (label: string): NodeTemporalish => ({
    at: null,
    datePrecision: "unknown",
    timeSource: "unknown",
    reason: `${label} carries no per-entity instant; the only time in this carrier is the report's observation time (report.generatedAt=${
      typeof report.generatedAt === "string" ? report.generatedAt : "absent"
    }), which is when the report LOOKED, not when the entity happened`,
  });

  // ── themes ──
  const themes = report.themes;
  if (!Array.isArray(themes)) {
    incomplete.push({ aspect: "report.themes", reason: "report has no themes[] — theme nodes were not derived", affectedNodeIds: [] });
  } else {
    themes.forEach((raw, index) => {
      if (!isPlainObject(raw)) {
        incomplete.push({ aspect: `report.themes[${index}]`, reason: "theme entry is not an object", affectedNodeIds: [] });
        return;
      }
      const themeId = typeof raw.id === "string" && raw.id !== "" ? raw.id : null;
      const key = typeof raw.key === "string" && raw.key !== "" ? raw.key : null;
      const title = typeof raw.title === "string" && raw.title !== "" ? raw.title : null;
      if (!themeId || !key || !title) {
        incomplete.push({
          aspect: `report.themes[${index}]`,
          reason: `theme node not emitted: ${[!themeId && "id", !key && "key", !title && "title"].filter(Boolean).join(", ")} missing (the contract requires non-empty attrs)`,
          affectedNodeIds: [],
        });
        return;
      }
      const evidenceRefs: GraphEvidenceRef[] = [];
      for (const [refIndex, rawRef] of (Array.isArray(raw.evidenceRefs) ? raw.evidenceRefs : []).entries()) {
        const mapped = taskSectionRefFromReportRef(rawRef, `report.themes[${index}].evidenceRefs[${refIndex}]`, incomplete);
        if (mapped) evidenceRefs.push(mapped);
      }
      addNode({
        id: `theme:${themeId}`,
        kind: "theme",
        label: title,
        attrs: {
          key,
          title,
          ...(typeof raw.summary === "string" && raw.summary !== "" ? { summary: raw.summary } : {}),
          ...(Array.isArray(raw.taskIds) ? { taskIds: raw.taskIds.filter((v) => typeof v === "string") } : {}),
        },
        evidenceRefs,
        temporal: observe(`theme:${themeId}`),
      });
    });
  }

  // ── task semantics ──
  const tasks = report.taskSemantics;
  const taskIds = new Set<string>();
  if (!Array.isArray(tasks)) {
    incomplete.push({ aspect: "report.taskSemantics", reason: "report has no taskSemantics[] — task nodes were not derived", affectedNodeIds: [] });
  } else {
    tasks.forEach((raw, index) => {
      if (!isPlainObject(raw)) {
        incomplete.push({ aspect: `report.taskSemantics[${index}]`, reason: "task entry is not an object", affectedNodeIds: [] });
        return;
      }
      const taskId = typeof raw.taskId === "string" && raw.taskId !== "" ? raw.taskId : null;
      const title = typeof raw.title === "string" && raw.title !== "" ? raw.title : null;
      const status = typeof raw.status === "string" && raw.status !== "" ? raw.status : null;
      if (!taskId || !title || !status) {
        incomplete.push({
          aspect: `report.taskSemantics[${index}]`,
          reason: `task node not emitted: ${[!taskId && "taskId", !title && "title", !status && "status"].filter(Boolean).join(", ")} missing (the contract requires non-empty attrs)`,
          affectedNodeIds: [],
        });
        return;
      }
      taskIds.add(taskId);
      addNode({
        id: `task:${taskId}`,
        kind: "task",
        label: title,
        attrs: {
          title,
          status,
          ...(Array.isArray(raw.labels) ? { labels: raw.labels.filter((v) => typeof v === "string") } : {}),
        },
        evidenceRefs: [],
        temporal: temporalFromReportInstant(raw.lastEventAt, raw.timeSource, `task:${taskId}`),
      });
    });
  }

  // ── developments → belongs_to + evidenced_by ──
  const developments = report.developments;
  if (!Array.isArray(developments)) {
    incomplete.push({ aspect: "report.developments", reason: "report has no developments[] — relations were not derived", affectedNodeIds: [] });
  } else {
    developments.forEach((raw, index) => {
      if (!isPlainObject(raw)) {
        incomplete.push({ aspect: `report.developments[${index}]`, reason: "development entry is not an object", affectedNodeIds: [] });
        return;
      }
      const taskId = typeof raw.taskId === "string" && raw.taskId !== "" ? raw.taskId : null;
      const themeId = typeof raw.themeId === "string" && raw.themeId !== "" ? raw.themeId : null;
      const at = typeof raw.at === "string" && precisionOfDateLiteral(raw.at) !== null ? raw.at : null;
      const atPrecision = at ? (precisionOfDateLiteral(at) as DatePrecision) : "unknown";

      const evidenceRefs: GraphEvidenceRef[] = [];
      for (const [refIndex, rawRef] of (Array.isArray(raw.evidence) ? raw.evidence : []).entries()) {
        const mapped = taskSectionRefFromReportRef(rawRef, `report.developments[${index}].evidence[${refIndex}]`, incomplete);
        if (mapped) evidenceRefs.push(mapped);
      }

      if (!taskId) {
        incomplete.push({ aspect: `report.developments[${index}]`, reason: "development has no taskId — its relations were not derived", affectedNodeIds: [] });
        return;
      }
      const fromId = `task:${taskId}`;
      const endpoints = nodeIds.has(fromId) ? [fromId] : [];
      if (!nodeIds.has(fromId)) {
        incomplete.push({
          aspect: `report.developments[${index}]`,
          reason: `development names task ${taskId} which the report's taskSemantics does not contain — relation omitted`,
          affectedNodeIds: [],
        });
        return;
      }

      const assertAt = (): { assertedAt: string; datePrecision: DatePrecision } => {
        if (at) return { assertedAt: at, datePrecision: atPrecision };
        // No instant on the development: the relation still exists, and the contract demands a
        // literal. Using `unknown` precision with an explicit placeholder literal is legal
        // (`assertedAt` is only parsed when precision ≠ unknown) and says the instant is not known —
        // it is NOT a fabricated date.
        return { assertedAt: "unknown", datePrecision: "unknown" };
      };
      const assertion = assertAt();

      if (themeId && evidenceRefs.length > 0) {
        const toId = `theme:${themeId}`;
        if (nodeIds.has(toId)) {
          const relation: GraphRelation = {
            id: `belongs_to:${fromId}->${toId}`,
            kind: "belongs_to",
            from: fromId,
            to: toId,
            evidenceType: "model",
            evidenceRefs,
            assertedAt: assertion.assertedAt,
            datePrecision: assertion.datePrecision,
            note: null,
          };
          relations.push(relation);
        } else {
          incomplete.push({
            aspect: `report.developments[${index}].themeId`,
            reason: `theme ${themeId} is not among the report's themes — belongs_to omitted`,
            affectedNodeIds: endpoints,
          });
        }
      } else if (themeId && evidenceRefs.length === 0) {
        incomplete.push({
          aspect: `relation:belongs_to:${fromId}->theme:${themeId}`,
          reason: "relation omitted: the contract refuses a relation with no evidenceRefs, and this development carries none",
          affectedNodeIds: endpoints,
        });
      }

      for (const ref of evidenceRefs) {
        const sectionId = `report-section:${ref.taskId}#${ref.section}`;
        addNode({
          id: sectionId,
          kind: "report-section",
          label: `${ref.section} @ ${ref.taskId}`,
          attrs: {
            reportRunId: runId,
            section: String(ref.section),
            excerptHash: ref.excerptHash,
          },
          evidenceRefs: [ref],
          temporal: observe(sectionId),
        });
        relations.push({
          id: `evidenced_by:${fromId}->${sectionId}`,
          kind: "evidenced_by",
          from: fromId,
          to: sectionId,
          // The report LITERALLY names taskId+section+line span: re-deriving this edge is mechanical.
          evidenceType: "mechanical",
          evidenceRefs: [ref],
          assertedAt: assertion.assertedAt,
          datePrecision: assertion.datePrecision,
          note: null,
        });
      }
    });
  }

  // themes[].taskIds that no development asserted: keep them, but say where they came from.
  for (const raw of Array.isArray(themes) ? themes : []) {
    if (!isPlainObject(raw) || typeof raw.id !== "string") continue;
    for (const taskId of Array.isArray(raw.taskIds) ? raw.taskIds : []) {
      if (typeof taskId !== "string") continue;
      const fromId = `task:${taskId}`;
      const toId = `theme:${raw.id}`;
      if (!nodeIds.has(fromId) || !nodeIds.has(toId)) continue;
      const id = `belongs_to:${fromId}->${toId}`;
      if (relations.some((relation) => relation.id === id)) continue;
      const themeRef = nodes.find((node) => node.id === toId)?.evidenceRefs ?? [];
      if (themeRef.length === 0) {
        incomplete.push({
          aspect: `relation:belongs_to:${fromId}->${toId}`,
          reason: "relation omitted: themes[].taskIds asserts it but the theme carries no evidenceRefs to cite",
          affectedNodeIds: [fromId, toId],
        });
        continue;
      }
      relations.push({
        id,
        kind: "belongs_to",
        from: fromId,
        to: toId,
        evidenceType: "model",
        evidenceRefs: themeRef,
        assertedAt: "unknown",
        datePrecision: "unknown",
        note: "asserted by themes[].taskIds (no per-association instant in the report)",
      });
    }
  }

  return { nodes, relations, incomplete };
}

type NodeTemporalish = GraphNode["temporal"];

function temporalFromReportInstant(instant: unknown, timeSource: unknown, label: string): NodeTemporalish {
  if (typeof instant === "string" && instant !== "") {
    const precision = precisionOfDateLiteral(instant);
    if (precision !== null) {
      const source: TimeSource = typeof timeSource === "string" && (timeSource === "status-event" || timeSource === "git-commit" || timeSource === "session-transcript" || timeSource === "file-mtime" || timeSource === "declared")
        ? (timeSource as TimeSource)
        : "declared";
      return { at: instant, datePrecision: precision, timeSource: source, reason: null };
    }
  }
  return {
    at: null,
    datePrecision: "unknown",
    timeSource: "unknown",
    reason: `${label} carries no readable instant in the report (lastEventAt=${JSON.stringify(instant ?? null)})`,
  };
}

/** Map one report evidence ref (`{taskId, section, startLine, endLine, excerptHash}`) onto the
 *  contract's `task-section` ref. A ref that cannot be mapped becomes an IncompleteItem — never a
 *  silently shorter evidence list (the contract refuses an empty-evidence relation for this reason). */
function taskSectionRefFromReportRef(raw: unknown, aspect: string, incomplete: IncompleteItem[]): GraphEvidenceRef | null {
  if (!isPlainObject(raw)) {
    incomplete.push({ aspect, reason: "evidence ref is not an object", affectedNodeIds: [] });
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
  if (missing.length > 0) {
    incomplete.push({ aspect, reason: `evidence ref dropped: ${missing.join(", ")} missing`, affectedNodeIds: [] });
    return null;
  }
  const ref: GraphEvidenceRef = {
    kind: "task-section",
    taskId: taskId as string,
    section: section as string,
    startLine: startLine as number,
    endLine: endLine as number,
    excerptHash: excerptHash as string,
    locator: "",
  };
  const derived = derivedLocatorOf(ref);
  if (derived === null) {
    incomplete.push({ aspect, reason: "evidence ref dropped: locator cannot be derived", affectedNodeIds: [] });
    return null;
  }
  ref.locator = derived;
  return ref;
}

/** A minimal, dependency-free frontmatter reader for the task adapter: the fields this adapter needs
 *  (`id`, `title`, `status`, `labels`) are scalars/flow-arrays, and the canonical YAML parser lives in
 *  `kernel/frontmatter.ts` — imported, not re-implemented. */
export function parseTaskFileText(text: string): {
  frontmatter: Record<string, unknown>;
  body: string;
  bodyStartLine: number;
} {
  const normalized = String(text).replace(/^\uFEFF/, "");
  const match = normalized.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
  if (!match) return { frontmatter: {}, body: normalized, bodyStartLine: 1 };
  const frontmatter = parseFrontmatterCompletely(match[1]) as Record<string, unknown>;
  const body = normalized.slice(match[0].length);
  const bodyStartLine = match[0].split(/\r?\n/).length - 1;
  return { frontmatter, body, bodyStartLine };
}

/**
 * Map ONE task markdown file (a real Quay task slice) onto a slice: a `task` node carrying the
 * frontmatter's title/status/labels, plus a `task-section` evidence ref to its AC section. The
 * node's instant is `unknown` ON PURPOSE — a task file mtime is not the task's event time, and
 * inventing one is the failure mode PEC-005 forbids.
 */
export function sliceFromTaskFile(input: {
  taskId?: string;
  text: string;
  section?: string;
  filePath?: string;
}): GraphSlice {
  const parsed = parseTaskFileText(input.text);
  const frontmatter = parsed.frontmatter;
  const taskId =
    input.taskId ??
    (typeof frontmatter.id === "string" && frontmatter.id !== "" ? frontmatter.id : null) ??
    (input.filePath ? path.basename(input.filePath).replace(/\.md$/, "") : null);
  if (!taskId) throw new GraphStoreError("STORE_SLICE_INVALID", "cannot determine a task id (no frontmatter id, no taskId, no filePath)");

  const title = typeof frontmatter.title === "string" && frontmatter.title !== "" ? frontmatter.title : null;
  const status = typeof frontmatter.status === "string" && frontmatter.status !== "" ? frontmatter.status : null;
  const incomplete: IncompleteItem[] = [];
  const nodes: GraphNode[] = [];

  if (!title || !status) {
    incomplete.push({
      aspect: `task:${taskId}`,
      reason: `task node not emitted: ${[!title && "title", !status && "status"].filter(Boolean).join(", ")} missing from frontmatter`,
      affectedNodeIds: [],
    });
  } else {
    const evidenceRefs: GraphEvidenceRef[] = [];
    const section = input.section ?? "Acceptance Criteria";
    const bodyOffset = parsed.bodyStartLine;
    const span = sectionSpan(parsed.body, section);
    if (span) {
      const ref: GraphEvidenceRef = {
        kind: "task-section",
        taskId,
        section,
        startLine: span.startLine + bodyOffset,
        endLine: span.endLine + bodyOffset,
        excerptHash: fingerprintOfText(span.body),
        locator: "",
      };
      const derived = derivedLocatorOf(ref);
      if (derived !== null) {
        ref.locator = derived;
        evidenceRefs.push(ref);
      } else {
        incomplete.push({ aspect: `task:${taskId}#${section}`, reason: "evidence ref dropped: locator cannot be derived", affectedNodeIds: [] });
      }
    } else {
      incomplete.push({
        aspect: `task:${taskId}#${section}`,
        reason: `no "## ${section}" section — the node is emitted with no evidence ref`,
        affectedNodeIds: [`task:${taskId}`],
      });
    }

    const labels = Array.isArray(frontmatter.labels) ? frontmatter.labels.filter((v): v is string => typeof v === "string") : [];
    nodes.push({
      id: `task:${taskId}`,
      kind: "task",
      label: title,
      attrs: { title, status, ...(labels.length > 0 ? { labels } : {}) },
      evidenceRefs,
      temporal: {
        at: null,
        datePrecision: "unknown",
        timeSource: "unknown",
        reason: `task:${taskId} carries no readable event instant in its file; mtime is deliberately NOT used (it is when the file was written, not when the event happened)`,
      },
    });
  }

  return { nodes, relations: [], incomplete };
}

// ── THEME ANCHOR PROJECTION (what PEC-004's identity allocator reads) ───────────────────────

/**
 * One theme as the store ACTUALLY holds it, reduced to what an identity can be anchored to:
 * the task ids that claim it and the sections its evidence cites. This is the ONE definition of
 * "which relations/refs belong to a theme" — `theme-identity.ts` reads it rather than re-deriving
 * the `belongs_to` join, so the store and the identity module cannot disagree about a theme's
 * membership.
 *
 * ⚠️ `sectionKeys` deliberately carries `"<taskId>#<section>"` and NOT the line span: a line span
 * moves whenever the cited body grows, so a span-keyed anchor would make every identity drift the
 * moment anyone edited the section. The span stays in `evidenceRefs` (where it belongs — a citation)
 * and is never an identity input.
 */
export interface ThemeAnchorProjection {
  /** The store node id (`theme:<id>`). */
  themeNodeId: string;
  /** The id without the kind prefix, as the report declared it. */
  themeId: string;
  key: string | null;
  title: string | null;
  /** Union of `belongs_to` relation sources and the node's own `attrs.taskIds`. */
  taskIds: string[];
  /** `"<taskId>#<section>"` for every `task-section` ref cited by the node or its relations. */
  sectionKeys: string[];
  evidenceRefs: GraphEvidenceRef[];
  /** Which sources contributed this theme, and which of them are still PENDING — a theme computed
   *  over a dirty/absent source is not fully covered, and saying so is the point. */
  coverage: Coverage;
  /** Structural gaps found while projecting (a theme with no anchors, a task named but not present). */
  unknown: IncompleteItem[];
}

export function themeAnchorProjections(store: GraphStoreFile): ThemeAnchorProjection[] {
  const sourcesByNode = new Map<string, string[]>();
  const sourcesByRelation = new Map<string, string[]>();
  for (const watermark of Object.values(store.watermarks)) {
    for (const id of watermark.nodeIds) sourcesByNode.set(id, uniqueStrings([...(sourcesByNode.get(id) ?? []), watermark.sourceKey]));
    for (const id of watermark.relationIds) sourcesByRelation.set(id, uniqueStrings([...(sourcesByRelation.get(id) ?? []), watermark.sourceKey]));
  }
  // PENDING = the same rule `snapshotDocument` derives coverage with (current state, not history):
  // a dirty key, or a watermark whose last outcome was a failure.
  const pending = new Set<string>(store.dirty.map((key) => key.sourceKey));
  for (const watermark of Object.values(store.watermarks)) {
    if (watermark.lastOutcome === "failed") pending.add(watermark.sourceKey);
  }

  const belongsToByTheme = new Map<string, GraphRelation[]>();
  for (const relation of Object.values(store.relations)) {
    if (relation.kind !== "belongs_to") continue;
    belongsToByTheme.set(relation.to, [...(belongsToByTheme.get(relation.to) ?? []), relation]);
  }

  const projections: ThemeAnchorProjection[] = [];
  for (const node of Object.values(store.nodes)) {
    if (node.kind !== "theme") continue;
    const themeId = node.id.startsWith("theme:") ? node.id.slice("theme:".length) : node.id;
    const belongsTo = belongsToByTheme.get(node.id) ?? [];
    const declaredTaskIds = Array.isArray(node.attrs.taskIds) ? node.attrs.taskIds.filter((v): v is string => typeof v === "string") : [];
    const relationTaskIds = belongsTo.map((relation) => relation.from).filter((from) => from.startsWith("task:")).map((from) => from.slice("task:".length));
    const taskIds = uniqueStrings([...relationTaskIds, ...declaredTaskIds]).sort();

    const evidenceRefs = belongsTo.reduce(
      (acc, relation) => unionEvidenceRefs(acc, relation.evidenceRefs),
      unionEvidenceRefs([], node.evidenceRefs),
    );
    const sectionKeys = uniqueStrings(
      evidenceRefs
        .filter((ref) => ref.kind === "task-section" && typeof ref.taskId === "string" && typeof ref.section === "string")
        .map((ref) => `${ref.taskId}#${ref.section}`),
    ).sort();

    const contributing = uniqueStrings([...(sourcesByNode.get(node.id) ?? []), ...belongsTo.flatMap((relation) => sourcesByRelation.get(relation.id) ?? [])]).sort();
    const excludedSources = contributing.filter((sourceKey) => pending.has(sourceKey));
    const includedSources = contributing.filter((sourceKey) => !pending.has(sourceKey));
    const coverage: Coverage =
      contributing.length === 0
        ? {
            state: "none",
            scope: node.id,
            includedSources: [],
            excludedSources: [],
            note: "no ingest watermark claims this theme node — it was written into the store by something other than an ingest, so its provenance is unknown",
          }
        : excludedSources.length > 0
          ? { state: "partial", scope: node.id, includedSources, excludedSources, note: `${excludedSources.length} contributing source(s) are still pending` }
          : { state: "full", scope: node.id, includedSources, excludedSources: [], note: null };

    const unknown: IncompleteItem[] = [];
    if (taskIds.length === 0 && sectionKeys.length === 0) {
      unknown.push({
        aspect: node.id,
        reason: "no anchors: this theme has no task id and no cited section, so nothing verifiable ties it to anything (its identity can only be `proposed`)",
        affectedNodeIds: [node.id],
      });
    }
    const missingTaskNodes = taskIds.filter((taskId) => !(`task:${taskId}` in store.nodes));
    if (missingTaskNodes.length > 0) {
      unknown.push({
        aspect: `${node.id}.taskIds`,
        reason: `${missingTaskNodes.length} named task id(s) have no task node in this store: ${missingTaskNodes.join(", ")} (the anchor is kept — the theme's membership is asserted by the report — but it cannot be checked against the graph)`,
        affectedNodeIds: [node.id],
      });
    }

    projections.push({
      themeNodeId: node.id,
      themeId,
      key: typeof node.attrs.key === "string" && node.attrs.key !== "" ? node.attrs.key : null,
      title: typeof node.attrs.title === "string" && node.attrs.title !== "" ? node.attrs.title : node.label ?? null,
      taskIds,
      sectionKeys,
      evidenceRefs,
      coverage,
      unknown,
    });
  }
  return projections.sort((a, b) => a.themeNodeId.localeCompare(b.themeNodeId));
}

