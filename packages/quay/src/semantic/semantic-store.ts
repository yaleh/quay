// semantic-store.ts — the content-addressed extraction object store + its REBUILDABLE index
// (task gap-quay-semantic-section-contract-cache, GOAL-920 S1).
//
// ── THE THREE FILES, AND WHY THE INDEX IS NOT ONE OF THE FACTS ──────────────────────────────────
//   .quay/semantic-cache/objects/<64 hex>.json      ← the FACT: one extraction object
//   .quay/semantic-cache/tombstones/<64 hex>.json   ← the FACT: one deletion record
//   .quay/semantic-cache/index.json                 ← a DERIVED VIEW of the two dirs above
//
// The index is an accelerator and is REBUILDABLE from the two fact dirs (`rebuildIndex()`), so
// deleting or corrupting it is a recoverable event, not data loss. That is why tombstones are their
// own files rather than index entries: if a tombstone lived only in the index, rebuilding the index
// would silently resurrect every deleted section (a cache HIT on content the task no longer has) —
// the exact 「读不懂 ⇒ 伪装成合格」 shape this repo forbids. A deletion is a fact and is stored as one.
//
// ── CONTENT ADDRESSING ──────────────────────────────────────────────────────────────────────────
// `objectId` is the sha256 of the object's own canonical content, so:
//   · the same extraction for the same section under the same contract DEDUPES to one file;
//   · `rebuildIndex()` can verify integrity — a file whose bytes no longer hash to its own name is
//     REJECTED (`rejectedCorrupt`), never silently indexed as if it were the extraction it claims;
//   · citations survive deletion: a report cites `objectId`, and `readCitation()` still reads the
//     object after the section was tombstoned. Old reports are never made unreadable by new work.
//
// ── ATOMIC WRITES ──────────────────────────────────────────────────────────────────────────────
// Every write is `<path>.tmp-<pid>-<rand>` + `renameSync` inside the SAME directory (rename is atomic
// only within a filesystem), so a reader never observes half a JSON document. A crashed writer
// leaves a `.tmp-…` file behind; `rebuildIndex()` IGNORES those by name and reports how many it saw,
// so the debris is visible (`ignoredTemporary`) rather than mistaken for an object.

import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  CANONICALIZATION_VERSION,
  SEMANTIC_INDEX_SCHEMA,
  SEMANTIC_OBJECT_SCHEMA,
} from "./section-contract.ts";
import { stableStringify, workspaceScopeFor } from "./semantic-fingerprint.ts";

/** The cache layout under a workspace root — ONE definition every consumer imports. */
export const SEMANTIC_CACHE_LAYOUT = {
  dir: path.join(".quay", "semantic-cache"),
  objectsDir: path.join(".quay", "semantic-cache", "objects"),
  tombstonesDir: path.join(".quay", "semantic-cache", "tombstones"),
  indexFile: path.join(".quay", "semantic-cache", "index.json"),
} as const;

const OBJECT_ID_RE = /^sha256:[a-f0-9]{64}$/;
const FILE_RE = /^([a-f0-9]{64})\.json$/;

function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}

/** `sha256:<hex>` → `<hex>` (the on-disk file stem). A malformed id is a hard error: silently
 *  sanitizing it would let a bad id read or write a different file than it names. */
export function fileStemOf(objectId: string): string {
  if (!OBJECT_ID_RE.test(objectId)) throw new Error(`semantic-store: malformed object id ${JSON.stringify(objectId)}`);
  return objectId.slice("sha256:".length);
}

/** One extraction object — everything needed to (a) verify a citation and (b) know which input it
 *  was produced from, WITHOUT re-reading the task. */
export interface ExtractionObject {
  schema: typeof SEMANTIC_OBJECT_SCHEMA;
  /** Content address: `sha256:` + sha256 of this object's canonical JSON minus `objectId`. */
  objectId: string;
  /** The semantic key this object answers (`fp1:…`). */
  fingerprint: string;
  workspaceScope: string;
  taskId: string;
  shape: string;
  slot: string;
  occurrence: number;
  sourceHash: string;
  canonicalizationVersion: string;
  extractionContract: string;
  promptSchema: string;
  servedModel: string;
  extractedAt: string;
  /** The extraction result. Opaque to this module — it is a cache, not a judge of semantics. */
  payload: unknown;
}

/** The caller supplies everything but the two computed fields. */
export type ExtractionObjectInput = Omit<ExtractionObject, "schema" | "objectId">;

/** The content address of an object (its own canonical content, minus the id it carries).
 *  The field list is EXPLICIT rather than a spread: a caller that hands in a whole previous object
 *  (`{ ...old, payload: newPayload }`) must not smuggle `schema`/`objectId` into the hashed body,
 *  which would make the address depend on the id it is supposed to replace. */
export function objectContentAddress(input: ExtractionObjectInput): string {
  const body: ExtractionObjectInput = {
    fingerprint: input.fingerprint,
    workspaceScope: input.workspaceScope,
    taskId: input.taskId,
    shape: input.shape,
    slot: input.slot,
    occurrence: input.occurrence,
    sourceHash: input.sourceHash,
    canonicalizationVersion: input.canonicalizationVersion,
    extractionContract: input.extractionContract,
    promptSchema: input.promptSchema,
    servedModel: input.servedModel,
    extractedAt: input.extractedAt,
    payload: input.payload,
  };
  return "sha256:" + sha256Hex(stableStringify(body));
}

export interface SemanticIndexEntry {
  fingerprint: string;
  objectId: string;
  taskId: string;
  slot: string;
  occurrence: number;
  sourceHash: string;
  recordedAt: string;
}

/** A deletion FACT. Append-only: it is never rewritten, only superseded by a new extraction under a
 *  new fingerprint (which lands in `objects/` and in `entries`). */
export interface SemanticTombstone {
  schema: "quay-semantic-tombstone/v1";
  tombstoneId: string;
  fingerprint: string;
  objectId: string | null;
  taskId: string;
  slot: string;
  occurrence: number;
  tombstonedAt: string;
  reason: string;
}

export interface SemanticIndex {
  schema: typeof SEMANTIC_INDEX_SCHEMA;
  workspaceScope: string;
  canonicalizationVersion: string;
  builtAt: string;
  entries: SemanticIndexEntry[];
  tombstones: SemanticTombstone[];
}

/** `ok` / `absent` (nothing written yet — a REAL reading) / `unreadable` (a file exists that will
 *  not parse — 硬规则 3b: never the same value as `absent`). */
export type IndexState = "ok" | "absent" | "unreadable";

export interface IndexReading {
  state: IndexState;
  index: SemanticIndex | null;
  reason: string | null;
}

/** `hit` — an entry whose object is readable and intact.
 *  `miss` — no entry (nothing was extracted for this key).
 *  `tombstoned` — the section/object was deleted; the object may still be readable for citations.
 *  `dangling` — an entry exists but its object is missing/unreadable: NOT a hit (an index that
 *  points at nothing must never be reported as a cache hit). */
export type ResolveState = "hit" | "miss" | "tombstoned" | "dangling";

export interface ResolveResult {
  state: ResolveState;
  objectId: string | null;
  object: ExtractionObject | null;
  reason: string | null;
}

export interface SemanticStore {
  root: string;
  scope: string;
  layout: { dir: string; objectsDir: string; tombstonesDir: string; indexFile: string };
  readObject(objectId: string): ExtractionObject | null;
  writeObject(input: ExtractionObjectInput): { objectId: string; path: string; created: boolean };
  readIndex(): IndexReading;
  writeIndex(index: SemanticIndex): { path: string };
  rebuildIndex(options?: { dryRun?: boolean }): {
    index: SemanticIndex;
    objectCount: number;
    tombstoneCount: number;
    ignoredTemporary: number;
    rejectedCorrupt: number;
  };
  tombstone(record: { fingerprint: string; objectId?: string | null; taskId: string; slot: string; occurrence: number; reason?: string }): { index: SemanticIndex; tombstone: SemanticTombstone; path: string };
  resolve(fingerprint: string, index?: SemanticIndex | null): ResolveResult;
  /** A REUSABLE lookup over one index: the plan resolves thousands of keys against one index, and a
   *  `find()` per key would make the plan quadratic in the store's size. Same verdicts as
   *  `resolve()`. */
  createResolver(index?: SemanticIndex | null): (fingerprint: string) => ResolveResult;
  /** Citation read — deliberately independent of the index and of tombstones. */
  readCitation(objectId: string): ExtractionObject | null;
  stats(): { objects: number; tombstones: number; indexState: IndexState };
}

export interface SemanticStoreOptions {
  root: string;
  /** Defaults to `workspaceScopeFor(root)`. */
  scope?: string;
  /** Clock injection for deterministic tests; defaults to the real clock. */
  now?: () => Date;
}

function readJsonFile(file: string): { value: unknown; error: string | null } {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    return { value: null, error: (err as Error)?.message ?? String(err) };
  }
  try {
    return { value: JSON.parse(raw), error: null };
  } catch (err) {
    return { value: null, error: `unparseable JSON: ${(err as Error)?.message ?? String(err)}` };
  }
}

/** Atomic JSON write: temp file in the SAME directory, then rename. */
function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  try {
    fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
    fs.renameSync(tmp, file);
  } catch (err) {
    try { fs.unlinkSync(tmp); } catch { /* debris may already be gone */ }
    throw err;
  }
}

/** Is `value` an on-disk extraction object whose bytes hash to its own `objectId`? */
function isIntactObject(value: unknown): value is ExtractionObject {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (rec.schema !== SEMANTIC_OBJECT_SCHEMA) return false;
  if (typeof rec.objectId !== "string" || !OBJECT_ID_RE.test(rec.objectId)) return false;
  if (typeof rec.fingerprint !== "string" || rec.fingerprint === "") return false;
  if (typeof rec.taskId !== "string" || typeof rec.slot !== "string") return false;
  const { schema: _s, objectId: claimed, ...rest } = rec as unknown as ExtractionObject;
  return objectContentAddress(rest as ExtractionObjectInput) === claimed;
}

export function createSemanticStore(options: SemanticStoreOptions): SemanticStore {
  const root = options.root;
  const scope = options.scope ?? workspaceScopeFor(root);
  const now = options.now ?? (() => new Date());
  const layout = {
    dir: path.join(root, SEMANTIC_CACHE_LAYOUT.dir),
    objectsDir: path.join(root, SEMANTIC_CACHE_LAYOUT.objectsDir),
    tombstonesDir: path.join(root, SEMANTIC_CACHE_LAYOUT.tombstonesDir),
    indexFile: path.join(root, SEMANTIC_CACHE_LAYOUT.indexFile),
  };

  function objectPath(objectId: string): string {
    return path.join(layout.objectsDir, `${fileStemOf(objectId)}.json`);
  }

  function tombstonePath(tombstoneId: string): string {
    return path.join(layout.tombstonesDir, `${fileStemOf(tombstoneId)}.json`);
  }

  function readObject(objectId: string): ExtractionObject | null {
    if (!OBJECT_ID_RE.test(String(objectId))) return null;
    const { value } = readJsonFile(objectPath(objectId));
    return isIntactObject(value) ? value : null;
  }

  function writeObject(input: ExtractionObjectInput): { objectId: string; path: string; created: boolean } {
    const objectId = objectContentAddress(input);
    const file = objectPath(objectId);
    const exists = fs.existsSync(file);
    if (!exists) writeJsonAtomic(file, { schema: SEMANTIC_OBJECT_SCHEMA, objectId, ...input });
    return { objectId, path: file, created: !exists };
  }

  function readIndex(): IndexReading {
    if (!fs.existsSync(layout.indexFile)) {
      return { state: "absent", index: null, reason: "no semantic index has been written yet" };
    }
    const { value, error } = readJsonFile(layout.indexFile);
    if (error) return { state: "unreadable", index: null, reason: error };
    if (!value || typeof value !== "object" || (value as Record<string, unknown>).schema !== SEMANTIC_INDEX_SCHEMA) {
      return { state: "unreadable", index: null, reason: `index is not a ${SEMANTIC_INDEX_SCHEMA} document` };
    }
    const rec = value as Record<string, unknown>;
    if (!Array.isArray(rec.entries) || !Array.isArray(rec.tombstones)) {
      return { state: "unreadable", index: null, reason: "index lacks entries[]/tombstones[]" };
    }
    return { state: "ok", index: value as SemanticIndex, reason: null };
  }

  function writeIndex(index: SemanticIndex): { path: string } {
    writeJsonAtomic(layout.indexFile, index);
    return { path: layout.indexFile };
  }

  function listFactFiles(dir: string): { stems: string[]; ignoredTemporary: number; ignoredOther: number } {
    let names: string[] = [];
    try {
      names = fs.readdirSync(dir);
    } catch {
      return { stems: [], ignoredTemporary: 0, ignoredOther: 0 };
    }
    const stems: string[] = [];
    let ignoredTemporary = 0;
    let ignoredOther = 0;
    for (const name of names) {
      if (name.includes(".tmp-")) { ignoredTemporary += 1; continue; }
      const m = FILE_RE.exec(name);
      if (!m) { ignoredOther += 1; continue; }
      stems.push(m[1]);
    }
    return { stems, ignoredTemporary, ignoredOther };
  }

  function rebuildIndex(options?: { dryRun?: boolean }): {
    index: SemanticIndex;
    objectCount: number;
    tombstoneCount: number;
    ignoredTemporary: number;
    rejectedCorrupt: number;
  } {
    const objects = listFactFiles(layout.objectsDir);
    const tombstones = listFactFiles(layout.tombstonesDir);
    const entries: SemanticIndexEntry[] = [];
    let rejectedCorrupt = 0;
    for (const stem of objects.stems.sort()) {
      const objectId = `sha256:${stem}`;
      const { value } = readJsonFile(objectPath(objectId));
      if (!isIntactObject(value)) { rejectedCorrupt += 1; continue; }
      entries.push({
        fingerprint: value.fingerprint,
        objectId: value.objectId,
        taskId: value.taskId,
        slot: value.slot,
        occurrence: value.occurrence,
        sourceHash: value.sourceHash,
        recordedAt: value.extractedAt,
      });
    }
    const tombstoneRecords: SemanticTombstone[] = [];
    for (const stem of tombstones.stems.sort()) {
      const { value } = readJsonFile(tombstonePath(`sha256:${stem}`));
      const rec = value as SemanticTombstone | null;
      if (!rec || typeof rec !== "object" || typeof rec.fingerprint !== "string") { rejectedCorrupt += 1; continue; }
      tombstoneRecords.push(rec);
    }
    const index: SemanticIndex = {
      schema: SEMANTIC_INDEX_SCHEMA,
      workspaceScope: scope,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      builtAt: now().toISOString(),
      entries,
      tombstones: tombstoneRecords,
    };
    // `dryRun` computes the SAME document without writing it — how `report plan` proves the cache is
    // rebuildable without turning a read-only plan into a writer of the derived index.
    if (options?.dryRun !== true) writeIndex(index);
    return {
      index,
      objectCount: entries.length,
      tombstoneCount: tombstoneRecords.length,
      ignoredTemporary: objects.ignoredTemporary + tombstones.ignoredTemporary,
      rejectedCorrupt,
    };
  }

  function tombstone(record: {
    fingerprint: string;
    objectId?: string | null;
    taskId: string;
    slot: string;
    occurrence: number;
    reason?: string;
  }): { index: SemanticIndex; tombstone: SemanticTombstone; path: string } {
    const tombstoneId =
      "sha256:" +
      sha256Hex(stableStringify({ fingerprint: record.fingerprint, taskId: record.taskId, slot: record.slot, occurrence: record.occurrence }));
    const value: SemanticTombstone = {
      schema: "quay-semantic-tombstone/v1",
      tombstoneId,
      fingerprint: record.fingerprint,
      objectId: typeof record.objectId === "string" ? record.objectId : null,
      taskId: record.taskId,
      slot: record.slot,
      occurrence: record.occurrence,
      tombstonedAt: now().toISOString(),
      reason: record.reason ?? "section deleted",
    };
    const file = tombstonePath(tombstoneId);
    // Append-only FACT: an existing identical tombstone is not rewritten (its first timestamp wins).
    if (!fs.existsSync(file)) writeJsonAtomic(file, value);
    // A tombstone is a fact; the derived index is reconstructed from the fact dirs so it can never
    // disagree with them (an in-place `entries.push` here would be a second writer of the same
    // truth, and the two would drift the first time a write failed halfway).
    const rebuilt = rebuildIndex();
    return { index: rebuilt.index, tombstone: value, path: file };
  }

  function createResolver(index?: SemanticIndex | null): (fingerprint: string) => ResolveResult {
    const loaded = index === undefined ? readIndex().index : index;
    if (!loaded) return () => ({ state: "miss", objectId: null, object: null, reason: null });
    const tombByFp = new Map(loaded.tombstones.map((t) => [t.fingerprint, t]));
    const entryByFp = new Map(loaded.entries.map((e) => [e.fingerprint, e]));
    return (fingerprint: string): ResolveResult => {
      const tomb = tombByFp.get(fingerprint);
      if (tomb) {
        return {
          state: "tombstoned",
          objectId: tomb.objectId,
          object: tomb.objectId ? readObject(tomb.objectId) : null,
          reason: tomb.reason,
        };
      }
      const entry = entryByFp.get(fingerprint);
      if (!entry) return { state: "miss", objectId: null, object: null, reason: null };
      const object = readObject(entry.objectId);
      if (!object) {
        return {
          state: "dangling",
          objectId: entry.objectId,
          object: null,
          reason: "index entry points at an unreadable object",
        };
      }
      return { state: "hit", objectId: entry.objectId, object, reason: null };
    };
  }

  function resolve(fingerprint: string, index?: SemanticIndex | null): ResolveResult {
    return createResolver(index)(fingerprint);
  }

  function readCitation(objectId: string): ExtractionObject | null {
    return readObject(objectId);
  }

  function stats(): { objects: number; tombstones: number; indexState: IndexState } {
    return {
      objects: listFactFiles(layout.objectsDir).stems.length,
      tombstones: listFactFiles(layout.tombstonesDir).stems.length,
      indexState: readIndex().state,
    };
  }

  return {
    root,
    scope,
    layout,
    readObject,
    writeObject,
    readIndex,
    writeIndex,
    rebuildIndex,
    tombstone,
    resolve,
    createResolver,
    readCitation,
    stats,
  };
}
