// task-semantic-service.ts — the ROUTINE's planning half: 「which sections are dirty, in what order,
// and what does one round get to do」 (task gap-quay-task-semantic-maintenance-routine, GOAL-920 S2).
//
// ── WHAT THIS FILE IS NOT ─────────────────────────────────────────────────────────────────────
// There is no model call, no spawn and no clock read in this module. It answers three questions and
// nothing else:
//   ① what does a FULL scan of the task store say about every section (hit / miss / deferred /
//     tombstoned / dangling) — the S1 plan under another name, but computed over an already-read
//     snapshot so the routine can scan and schedule from ONE pass;
//   ② of the dirty ones, WHICH does this round attempt, in what order (`selectDirtySections`);
//   ③ what durable backlog state does the round write back (firstDirtyAt per identity + cursor).
//
// ── NO TIME WINDOW ────────────────────────────────────────────────────────────────────────────
// Correctness comes from the section FINGERPRINT, never from age. A section whose cached extraction
// was written a year ago and whose source has not changed is a HIT (nothing to do); a section whose
// source changed one second ago is dirty. The two age-shaped quantities this module DOES keep are
// bookkeeping, not filters:
//   · `firstDirtyAt` — when this identity first became dirty (durable; survives rounds);
//   · `cursor`       — the identity the previous round stopped after.
// Neither is ever compared against a window to decide 「too old to extract」 or 「too new to bother」.
// ⛔ If a future change makes selection depend on `now − firstDirtyAt`, this module has become a
// time-window scheduler and the AC that forbids it (「不按时间窗口过滤」) is broken.
//
// ── WHY `firstDirtyAt` + `cursor` BOTH EXIST (starvation, and the other starvation) ─────────────
// A round is bounded (`maxSections`), while the dirty backlog may grow without bound — a workspace
// where every task is edited faster than the routine drains is the interesting case, not the exotic
// one. Two orders are therefore needed at once:
//   · `firstDirtyAt` ascending — an identity that has been dirty the longest is the FIRST candidate
//     whenever the round starts from the beginning (new arrivals cannot preempt it);
//   · `cursor` — the round resumes AFTER the identity the previous round stopped at, and wraps. With
//     a bound K and N dirty identities, every identity is visited within ceil(N/K) consecutive
//     rounds: a continuous arrival stream appends at the END of the order, so it can never push an
//     older identity out of the rotation.
// Both are proven by the starvation arm of task-semantic-routine.test.mjs, which keeps adding a NEW
// dirty section every round and asserts the OLDEST one is still processed within a bounded number of
// rounds.
//
// ── THE FOUR STATES THAT MUST NOT COLLAPSE (硬规则 3b) ──────────────────────────────────────────
//   hit        — an extraction exists and its object is intact           → no work
//   miss       — no extraction for this key                              → dirty
//   tombstoned — the section/object was DELETED                          → not dirty (a deletion is a
//                                                                          fact, not an absence; the
//                                                                          store already says why)
//   dangling   — the index points at an unreadable object               → DIRTY (re-extract; an index
//                                                                          that points at nothing must
//                                                                          never read as satisfied)
// A section below the extraction floor is `deferred` — it is not a miss (there is nothing a model
// could extract) and it is not a hit (no reading exists). `deferred` items are reported, never
// scheduled.
//
// ── THE BACKLOG IS DURABLE, THE INDEX IS NOT (they answer different questions) ────────────────
// `.quay/semantic-cache/backlog.json` (this module) answers 「how long has this been dirty, and where
// did the last round stop」 — losing it costs fairness history, never correctness (an item with no
// entry is dirty-since-now). The store's `index.json` answers 「is there a usable extraction」 and is
// rebuildable. Neither is a source of truth for the task body: this module never writes a task.

import fs from "node:fs";
import path from "node:path";
import { CANONICALIZATION_VERSION, SECTION_EXTRACTION_MIN_CHARS } from "./section-contract.ts";
import {
  buildTaskSemanticKeys,
  MODEL_NAMESPACE_UNASSIGNED,
  workspaceScopeFor,
  type TaskLike,
} from "./semantic-fingerprint.ts";
import type { SemanticStore } from "./semantic-store.ts";

/** Where the durable backlog lives, relative to a workspace root. One definition; the routine and
 *  its tests both import it. */
export const TASK_SEMANTIC_BACKLOG_REL = path.join(".quay", "semantic-cache", "backlog.json");

export const TASK_SEMANTIC_BACKLOG_SCHEMA = "quay-task-semantic-backlog/v1";

/** The default per-round section ceiling. A round is bounded because one extraction is one model
 *  call: an unbounded round turns a 3.5k-task store into a 3.5k-call burst the first time the
 *  routine runs. ⛔ NOT a rate/permission policy — the leftover dirty sections are DEFERRED, named,
 *  and picked up by later rounds (see `overflow`). */
export const DEFAULT_MAX_SECTIONS_PER_ROUND = 12;

/** One durable backlog entry — the fairness bookkeeping for one semantic identity. */
export interface BacklogEntry {
  /** `${taskId}|${slot}#${occurrence}|${fingerprint}` — stable while the fingerprint is. */
  identity: string;
  taskId: string;
  slot: string;
  occurrence: number;
  /** The full `fp1:…` semantic key this identity refers to. */
  fingerprint: string;
  sourceHash: string;
  firstDirtyAt: string;
  lastAttemptAt: string | null;
  attempts: number;
}

export interface BacklogState {
  schema: typeof TASK_SEMANTIC_BACKLOG_SCHEMA;
  workspaceScope: string;
  canonicalizationVersion: string;
  updatedAt: string;
  /** The identity the previous round stopped AFTER; `null` = start from the front. */
  cursor: string | null;
  entries: BacklogEntry[];
}

export interface BacklogRead {
  state: BacklogState;
  present: boolean;
  /** Non-null ⇔ the file exists but could not be read as a backlog document. ⛔ NEVER folded into
   *  「absent」: an unreadable backlog is a real fault, an absent one is a first run. */
  error: string | null;
}

export function emptyBacklogState(scope: string, now: Date): BacklogState {
  return {
    schema: TASK_SEMANTIC_BACKLOG_SCHEMA,
    workspaceScope: scope,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    updatedAt: now.toISOString(),
    cursor: null,
    entries: [],
  };
}

/** Read the backlog. A corrupt/foreign document is reported as `error` with an EMPTY state so the
 *  caller can decide (the routine treats it as a fresh backlog but RECORDS the error in its Fact —
 *  a silent reset would erase 「this identity has been dirty for six rounds」 without saying so). */
export function readBacklog(root: string): BacklogRead {
  const file = path.join(root, TASK_SEMANTIC_BACKLOG_REL);
  if (!fs.existsSync(file)) {
    return { state: emptyBacklogState(workspaceScopeFor(root), new Date(0)), present: false, error: null };
  }
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: emptyBacklogState(workspaceScopeFor(root), new Date(0)), present: true, error: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: emptyBacklogState(workspaceScopeFor(root), new Date(0)), present: true, error: `unparseable JSON: ${(e as Error).message}` };
  }
  const rec = parsed as Record<string, unknown> | null;
  if (!rec || typeof rec !== "object" || rec.schema !== TASK_SEMANTIC_BACKLOG_SCHEMA || !Array.isArray(rec.entries)) {
    return { state: emptyBacklogState(workspaceScopeFor(root), new Date(0)), present: true, error: `not a ${TASK_SEMANTIC_BACKLOG_SCHEMA} document` };
  }
  const entries: BacklogEntry[] = [];
  for (const e of rec.entries as Record<string, unknown>[]) {
    if (!e || typeof e !== "object") continue;
    if (typeof e.identity !== "string" || typeof e.fingerprint !== "string") continue;
    entries.push({
      identity: e.identity,
      taskId: typeof e.taskId === "string" ? e.taskId : "",
      slot: typeof e.slot === "string" ? e.slot : "",
      occurrence: typeof e.occurrence === "number" && Number.isFinite(e.occurrence) ? e.occurrence : 0,
      fingerprint: e.fingerprint,
      sourceHash: typeof e.sourceHash === "string" ? e.sourceHash : "",
      firstDirtyAt: typeof e.firstDirtyAt === "string" ? e.firstDirtyAt : "",
      lastAttemptAt: typeof e.lastAttemptAt === "string" ? e.lastAttemptAt : null,
      attempts: typeof e.attempts === "number" && Number.isFinite(e.attempts) ? e.attempts : 0,
    });
  }
  return {
    state: {
      schema: TASK_SEMANTIC_BACKLOG_SCHEMA,
      workspaceScope: typeof rec.workspaceScope === "string" ? rec.workspaceScope : workspaceScopeFor(root),
      canonicalizationVersion: typeof rec.canonicalizationVersion === "string" ? rec.canonicalizationVersion : CANONICALIZATION_VERSION,
      updatedAt: typeof rec.updatedAt === "string" ? rec.updatedAt : "",
      cursor: typeof rec.cursor === "string" ? rec.cursor : null,
      entries,
    },
    present: true,
    error: null,
  };
}

/** Atomic write (temp + rename in the same directory): a reader never sees half a backlog. */
export function writeBacklog(root: string, state: BacklogState): { path: string } {
  const file = path.join(root, TASK_SEMANTIC_BACKLOG_REL);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
  return { path: file };
}

/** The stable identity of one semantic section of one task. The fingerprint is part of it because a
 *  changed source is a DIFFERENT dirty item (its firstDirtyAt starts now); the (taskId, slot,
 *  occurrence) part keeps the identity readable, and the fingerprint keeps it unique across edits. */
export function semanticIdentity(taskId: string, slot: string, occurrence: number, fingerprint: string): string {
  return `${taskId}|${slot}#${occurrence}|${fingerprint}`;
}

/** One unit of work a round may attempt. Carries the canonical source text so the caller does not
 *  have to re-scan the task body (the scan already happened). */
export interface SemanticWorkItem {
  identity: string;
  taskId: string;
  title: string;
  /** The task's detected shape — part of the extraction object's own identity (S1 store). */
  shape: string;
  slot: string;
  occurrence: number;
  canonicalHeading: string;
  canonicalContent: string;
  fingerprint: string;
  sourceHash: string;
  firstDirtyAt: string;
  attempts: number;
}

export interface ScanCounts {
  tasks: number;
  /** Tasks whose shape could not be recognised — never counted as 「0 sections」. */
  tasksWithoutShape: number;
  sections: number;
  hit: number;
  miss: number;
  dangling: number;
  deferred: number;
  tombstoned: number;
  /** Sections skipped from this round because a previous manifest already completed their exact
   *  fingerprint (resume). Distinct from `hit`: the cache may not see them yet if its index write
   *  was interrupted. */
  completedFromManifest: number;
  /** The identities behind `completedFromManifest` — a count alone cannot be checked against the
   *  previous manifest after the fact. */
  completedFromManifestIdentities: string[];
}

export interface RoundSelection {
  /** Every dirty identity, in the round's own order (dedupe/ordering is computed, not asserted). */
  dirty: SemanticWorkItem[];
  /** The subset this round may attempt (bounded by `maxSections`). */
  selected: SemanticWorkItem[];
  /** Dirty but NOT selected this round — each keeps its `firstDirtyAt` and is named, never dropped. */
  overflow: SemanticWorkItem[];
  scanned: ScanCounts;
  /** The backlog to persist after this round (firstDirtyAt preserved, dead identities pruned,
   *  `lastAttemptAt`/`attempts` moved for the selected ones, `cursor` advanced). */
  nextState: BacklogState;
}

export interface SelectDirtyOptions {
  root: string;
  tasks: readonly TaskLike[];
  store: SemanticStore;
  backlog: BacklogState | null;
  servedModel?: string;
  /** The contract namespace the CALLER's extractions are written under. These must be the values
   *  used at write time — a key computed under one prompt-schema can never hit an object written
   *  under another, so a caller that invents its own prompt namespace must pass it here (the
   *  routine does). Omitted ⇒ the S1 defaults. */
  extractionContract?: string;
  promptSchema?: string;
  now: () => Date;
  maxSections?: number;
  /** Identities whose exact fingerprint a PREVIOUS manifest already completed. Used on resume:
   *  the store's index is the primary answer, this is the second one (an interrupted round may have
   *  written the object and not yet rebuilt the index). */
  completedIdentities?: ReadonlyMap<string, string>;
}

/**
 * FULL scan → dirty backlog → this round's bounded selection.
 *
 * The scan is over EVERY task handed in (no filter, no window): `hit` sections are counted and
 * dropped, `deferred` sections are counted and dropped, `tombstoned` are counted and dropped, and
 * `miss`/`dangling` become dirty work items.
 */
export function selectDirtySections(opts: SelectDirtyOptions): RoundSelection {
  const scope = opts.backlog?.workspaceScope && opts.backlog.workspaceScope !== "" ? opts.backlog.workspaceScope : workspaceScopeFor(opts.root);
  const now = opts.now();
  const nowIso = now.toISOString();
  const maxSections = Math.max(0, Math.trunc(opts.maxSections ?? DEFAULT_MAX_SECTIONS_PER_ROUND));
  const servedModel = opts.servedModel ?? MODEL_NAMESPACE_UNASSIGNED;
  const completed = opts.completedIdentities ?? new Map<string, string>();
  const resolver = opts.store.createResolver();

  const previous = new Map<string, BacklogEntry>();
  for (const entry of opts.backlog?.entries ?? []) previous.set(entry.identity, entry);

  const counts: ScanCounts = {
    tasks: opts.tasks.length,
    tasksWithoutShape: 0,
    sections: 0,
    hit: 0,
    miss: 0,
    dangling: 0,
    deferred: 0,
    tombstoned: 0,
    completedFromManifest: 0,
    completedFromManifestIdentities: [],
  };

  const dirtyByIdentity = new Map<string, SemanticWorkItem>();

  for (const task of opts.tasks) {
    const keys = buildTaskSemanticKeys({
      workspaceScope: scope,
      task,
      servedModel,
      canonicalizationVersion: CANONICALIZATION_VERSION,
      ...(opts.extractionContract !== undefined ? { extractionContract: opts.extractionContract } : {}),
      ...(opts.promptSchema !== undefined ? { promptSchema: opts.promptSchema } : {}),
    });
    if (keys.shapeState !== "recognized") {
      counts.tasksWithoutShape += 1;
      continue;
    }
    for (const { section, fingerprint } of keys.sections) {
      counts.sections += 1;
      // A section below the extraction floor is not extractable: counted as deferred, never
      // scheduled. (The S1 plan says the same thing; here it also means 「no model call」.)
      if (section.deferred || section.nonWhitespaceChars < SECTION_EXTRACTION_MIN_CHARS) {
        counts.deferred += 1;
        continue;
      }
      const resolved = resolver(fingerprint.key);
      if (resolved.state === "hit") {
        counts.hit += 1;
        continue;
      }
      if (resolved.state === "tombstoned") {
        counts.tombstoned += 1;
        continue;
      }
      if (resolved.state === "dangling") counts.dangling += 1;
      else counts.miss += 1;

      const identity = semanticIdentity(keys.taskId, section.slot, section.occurrence, fingerprint.key);
      // RESUME: a previous manifest says this EXACT fingerprint was completed. The store should
      // already answer `hit`; when it does not (an interrupted index rebuild), the manifest is the
      // second witness and the round still spends ZERO calls on it.
      if (completed.get(identity) === fingerprint.key) {
        counts.completedFromManifest += 1;
        counts.completedFromManifestIdentities.push(identity);
        continue;
      }
      if (dirtyByIdentity.has(identity)) continue;
      const prior = previous.get(identity);
      dirtyByIdentity.set(identity, {
        identity,
        taskId: keys.taskId,
        title: keys.title,
        shape: keys.shape,
        slot: section.slot,
        occurrence: section.occurrence,
        canonicalHeading: section.canonicalHeading,
        canonicalContent: section.canonicalContent,
        fingerprint: fingerprint.key,
        sourceHash: section.sourceHash,
        firstDirtyAt: prior?.firstDirtyAt && prior.firstDirtyAt !== "" ? prior.firstDirtyAt : nowIso,
        attempts: prior?.attempts ?? 0,
      });
    }
  }

  // ── order: firstDirtyAt ascending, identity as the deterministic tie-break ────────────────────
  const dirty = [...dirtyByIdentity.values()].sort((a, b) =>
    a.firstDirtyAt !== b.firstDirtyAt
      ? a.firstDirtyAt < b.firstDirtyAt ? -1 : 1
      : a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0,
  );

  // ── selection: resume AFTER the cursor, wrap around, take at most `maxSections` ───────────────
  const cursor = opts.backlog?.cursor ?? null;
  const cursorIndex = cursor === null ? -1 : dirty.findIndex((d) => d.identity === cursor);
  const start = dirty.length === 0 ? 0 : cursorIndex >= 0 ? (cursorIndex + 1) % dirty.length : 0;
  const selected: SemanticWorkItem[] = [];
  for (let i = 0; i < dirty.length && selected.length < maxSections; i += 1) {
    selected.push(dirty[(start + i) % dirty.length]);
  }
  const selectedIdentities = new Set(selected.map((s) => s.identity));
  const overflow = dirty.filter((d) => !selectedIdentities.has(d.identity));

  // ── next durable state: prune the identities that are no longer dirty, advance the cursor ────
  const selectedSet = new Set(selected.map((s) => s.identity));
  const nextEntries: BacklogEntry[] = dirty.map((item) => {
    const prior = previous.get(item.identity);
    const attempted = selectedSet.has(item.identity);
    return {
      identity: item.identity,
      taskId: item.taskId,
      slot: item.slot,
      occurrence: item.occurrence,
      fingerprint: item.fingerprint,
      sourceHash: item.sourceHash,
      firstDirtyAt: item.firstDirtyAt,
      lastAttemptAt: attempted ? nowIso : (prior?.lastAttemptAt ?? null),
      attempts: attempted ? (prior?.attempts ?? 0) + 1 : (prior?.attempts ?? 0),
    };
  });
  const nextState: BacklogState = {
    schema: TASK_SEMANTIC_BACKLOG_SCHEMA,
    workspaceScope: scope,
    canonicalizationVersion: CANONICALIZATION_VERSION,
    updatedAt: nowIso,
    cursor: selected.length > 0 ? selected[selected.length - 1].identity : cursor,
    entries: nextEntries,
  };
  return { dirty, selected, overflow, scanned: counts, nextState };
}

/** Drop the identities a round COMPLETED, so the durable backlog only ever describes work that is
 *  still due. Without this the backlog would keep naming a section the store can already answer
 *  until the NEXT round's scan pruned it — a backlog that over-reports 「dirty」 is the mirror of the
 *  defect that hides work, and it would also keep a completed identity's firstDirtyAt alive.
 *
 *  `completed` is the caller's own reading (it wrote the objects). Anything not named stays: a
 *  FAILED or DEFERRED identity must survive into the next round with its original firstDirtyAt. */
export function pruneCompletedFromBacklog(state: BacklogState, completedIdentities: Iterable<string>): BacklogState {
  const done = new Set(completedIdentities);
  return { ...state, entries: state.entries.filter((entry) => !done.has(entry.identity)) };
}

/** Write one extraction into the content-addressed store and rebuild the derived index.
 *
 *  Ordering is deliberate: the OBJECT is the fact and is written first; the index is derived and is
 *  rebuilt from the fact dirs afterwards. A crash between the two leaves a complete object and a
 *  stale index — recoverable, and `rebuildIndex()` (with integrity checks) is the repair path. The
 *  reverse order would leave an index entry pointing at nothing, which reads as `dangling` forever. */
export function applyExtraction(
  store: SemanticStore,
  item: SemanticWorkItem,
  payload: unknown,
  meta: { servedModel: string; extractedAt: string; workspaceScope: string; canonicalizationVersion: string; extractionContract: string; promptSchema: string },
): { objectId: string; created: boolean; entries: number; tombstones: number } {
  const written = store.writeObject({
    fingerprint: item.fingerprint,
    workspaceScope: meta.workspaceScope,
    taskId: item.taskId,
    shape: item.shape,
    slot: item.slot,
    occurrence: item.occurrence,
    sourceHash: item.sourceHash,
    canonicalizationVersion: meta.canonicalizationVersion,
    extractionContract: meta.extractionContract,
    promptSchema: meta.promptSchema,
    servedModel: meta.servedModel,
    extractedAt: meta.extractedAt,
    payload,
  });
  const rebuilt = store.rebuildIndex();
  return { objectId: written.objectId, created: written.created, entries: rebuilt.objectCount, tombstones: rebuilt.tombstoneCount };
}
