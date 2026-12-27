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
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import {
  CANONICALIZATION_VERSION,
  DEFAULT_EXTRACTION_PROMPT_VARIANT,
  EXTRACTION_PROMPT_SCHEMA,
  CONSERVATIVE_GRANULARITY_PROMPT_VARIANT,
  CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT,
  isExtractionPromptVariant,
  promptSchemaForVariant,
  selectExtractionPromptVariant,
  SECTION_EXTRACTION_MIN_CHARS,
  type ExtractionPromptVariant,
} from "./section-contract.ts";
import {
  buildTaskSemanticKeys,
  workspaceScopeFor,
  type TaskLike,
} from "./semantic-fingerprint.ts";
import { DEFAULT_CANONICAL_SERVED_MODEL } from "./canonical-namespace.ts";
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

/** The prompt/schema namespace EVERY extraction produced by this repo is cached under: the routine's
 *  one-section-per-call path and the warmup's batched path ask the SAME question of the same
 *  canonical section, so they share ONE namespace — an answer produced by a batch is a valid cache
 *  hit for a later single-section round, and vice versa. It is versioned: a prompt change must bump
 *  it, and every cached key then misses by construction.
 *
 *  ⛔ NOT a second literal (硬规则 5b, task gap-meta-extraction-prompt-schema): the value IS
 *  `EXTRACTION_PROMPT_SCHEMA` from `section-contract.ts`, so the extraction plane's namespace, the
 *  fingerprint default and `validateReport`'s current-contract arm are ONE value. The former second
 *  literal here (`quay-task-semantic-extract-prompt/v1` vs the contract's
 *  `quay-section-extract-prompt/v1`) made a report built from the production cache permanently
 *  inconsistent with the validator. This alias keeps the name the routine/warmup importers use.
 *
 *  ⛔ ONE definition point (硬规则 5b): the routine (`plugin/scripts/task-semantic-routine.ts`)
 *  re-exports this constant rather than spelling a literal a second time. */
export const TASK_SEMANTIC_PROMPT_SCHEMA = EXTRACTION_PROMPT_SCHEMA;

/** The per-item payload version every extraction answer must carry (the store caches it verbatim). */
export const EXTRACTION_PAYLOAD_VERSION = "quay-task-semantic-extract/v1";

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

/** Write the round's backlog state through the kernel's ONE atomic JSON write (temp + rename in the
 *  same directory), so a reader never sees half a backlog. Hard rule 5b: this was the third copy of
 *  the idiom in `packages/quay` (finding `semantic-dedup-scan|packages-writejsonatomic-x3`), which
 *  is why it delegates instead of serializing its own temp file. */
export function writeBacklog(root: string, state: BacklogState): { path: string } {
  const file = path.join(root, TASK_SEMANTIC_BACKLOG_REL);
  writeJsonAtomic(file, state);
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
 * The scan HALF of `selectDirtySections`, extracted so the continuous warmup run uses the SAME
 * dirty-detection definition (硬规则 5b: one answer to 「which sections are dirty」, never a second
 * copy). It returns the dirty items in DETECTION order (task order, section order); ordering and
 * bounding belong to the callers, which answer different questions:
 *   · a routine round orders by `firstDirtyAt`/cursor (fairness across rounds);
 *   · a warmup run orders by the task's `updatedAt` newest-first, then aging, over a FROZEN set.
 */
export interface DirtyScan {
  /** Dirty items in detection order (deduped by identity). */
  dirty: SemanticWorkItem[];
  scanned: ScanCounts;
  scope: string;
  nowIso: string;
  /** Durable backlog entries by identity (for callers that persist/age them). */
  previous: Map<string, BacklogEntry>;
}

export function scanDirtySections(opts: Omit<SelectDirtyOptions, "maxSections" | "completedIdentities"> & { completedIdentities?: ReadonlyMap<string, string> }): DirtyScan {
  const scope = opts.backlog?.workspaceScope && opts.backlog.workspaceScope !== "" ? opts.backlog.workspaceScope : workspaceScopeFor(opts.root);
  const now = opts.now();
  const nowIso = now.toISOString();
  const servedModel = opts.servedModel ?? DEFAULT_CANONICAL_SERVED_MODEL;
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

  return { dirty: [...dirtyByIdentity.values()], scanned: counts, scope, nowIso, previous };
}

/**
 * FULL scan → dirty backlog → this round's bounded selection.
 *
 * The scan is over EVERY task handed in (no filter, no window): `hit` sections are counted and
 * dropped, `deferred` sections are counted and dropped, `tombstoned` are counted and dropped, and
 * `miss`/`dangling` become dirty work items.
 */
export function selectDirtySections(opts: SelectDirtyOptions): RoundSelection {
  const scan = scanDirtySections(opts);
  const counts = scan.scanned;
  const previous = scan.previous;
  const nowIso = scan.nowIso;
  const scope = scan.scope;
  const maxSections = Math.max(0, Math.trunc(opts.maxSections ?? DEFAULT_MAX_SECTIONS_PER_ROUND));

  // ── order: firstDirtyAt ascending, identity as the deterministic tie-break ────────────────────
  const dirty = [...scan.dirty].sort((a, b) =>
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

// ── the continuous warmup run's frozen target set ─────────────────────────────────────────────
/** One frozen unit of work for a warmup run: the routine's work item PLUS the priority key. The
 *  canonical CONTENT is frozen with it — an edit after the snapshot is a DIFFERENT semantic input
 *  (new fingerprint) and therefore belongs to a SUBSEQUENT drain, never to this run's inputs. */
export interface WarmupTarget extends SemanticWorkItem {
  /** The task's own `updatedAt` in epoch ms, or `null` when the store did not publish one
   *  (缺值 ≠ 0: a task with no timestamp is ordered AFTER every task that has one). */
  taskUpdatedAt: number | null;
}

/** The store's `updatedAt` field is not part of the ABI's required view-model, so it is read
 *  structurally and normalised: an ISO string or a finite number (seconds when < 1e11, ms
 *  otherwise, mirroring `quay suite`'s unit rule). Anything else is `null`, never 0. */
export function taskUpdatedAtMs(task: unknown): number | null {
  if (!task || typeof task !== "object") return null;
  const raw = (task as Record<string, unknown>).updatedAt;
  if (typeof raw === "number" && Number.isFinite(raw)) return raw < 1e11 ? raw * 1000 : raw;
  if (typeof raw === "string" && raw.trim() !== "") {
    const asNumber = Number(raw);
    if (Number.isFinite(asNumber) && raw.trim() !== "") return asNumber < 1e11 ? asNumber * 1000 : asNumber;
    const ms = Date.parse(raw);
    if (Number.isFinite(ms)) return ms;
  }
  return null;
}

export interface WarmupTargetPlan {
  /** The eligible targets in the run's OWN order: task `updatedAt` newest-first, then the durable
   *  aging key (`firstDirtyAt` ascending), then the stable identity. */
  targets: WarmupTarget[];
  order: string[];
  scanned: ScanCounts;
  scope: string;
}

/**
 * Freeze the eligible section set of a whole workspace, in the warmup run's priority order.
 *
 * ORDER, and why BOTH keys exist:
 *   · `task updatedAt` DESC — a section of a task somebody just edited is the reading most likely
 *     to be asked for next, so a continuous run answers recent work first;
 *   · `firstDirtyAt` ASC — among equally-recent tasks, the identity that has been dirty longest
 *     goes first (the same aging key the routine's fair backlog uses), so 「newest-first」 can never
 *     become 「newest-only」: the run's cursor walks the FROZEN list once and wraps, so every
 *     remaining identity is attempted within ceil(remaining / (batchSize × concurrency)) rounds.
 *
 * The scan itself is `scanDirtySections` — the ONE dirty-detection definition (硬规则 5b).
 */
export function selectWarmupTargets(opts: SelectDirtyOptions): WarmupTargetPlan {
  const scan = scanDirtySections(opts);
  const updatedById = new Map<string, number | null>();
  for (const task of opts.tasks) updatedById.set(String(task.id), taskUpdatedAtMs(task));
  const targets: WarmupTarget[] = scan.dirty.map((item) => ({
    ...item,
    taskUpdatedAt: updatedById.get(item.taskId) ?? null,
  }));
  targets.sort((a, b) => {
    if (a.taskUpdatedAt !== b.taskUpdatedAt) {
      if (a.taskUpdatedAt === null) return 1;
      if (b.taskUpdatedAt === null) return -1;
      return b.taskUpdatedAt - a.taskUpdatedAt;
    }
    if (a.firstDirtyAt !== b.firstDirtyAt) {
      if (a.firstDirtyAt === "") return 1;
      if (b.firstDirtyAt === "") return -1;
      return a.firstDirtyAt < b.firstDirtyAt ? -1 : 1;
    }
    return a.identity < b.identity ? -1 : a.identity > b.identity ? 1 : 0;
  });
  return { targets, order: targets.map((t) => t.identity), scanned: scan.scanned, scope: scan.scope };
}

// ── batching: ONE request for N sections, matched and validated PER ITEM ──────────────────────
/** The first balanced `{…}` slice of a text (a model that wrapped its JSON in prose still yields
 *  its own object; nothing is synthesised or repaired).
 *
 *  ⛔ MIRROR: `plugin/scripts/report-model-host.ts::firstJsonObject` — SAME algorithm, separate
 *  home. Core cannot share an import with the plugin tree (the plugin is vendored/laid into
 *  consumer workspaces where `packages/quay/src` need not exist), so this copy is a DECLARED twin,
 *  not a duplicate to delete. Change one and the other MUST follow:
 *  `plugin/test/first-json-object-mirror.test.mjs` pins both homes to one fixture set and arms a
 *  negative control (a retired divergent implementation must go red), so a drift between them is a
 *  failing test rather than a silent fork. */
export function firstJsonObject(text: string): string | null {
  const s = String(text ?? "");
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = start; i < s.length; i += 1) {
    const ch = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) return s.slice(start, i + 1);
    }
  }
  return null;
}

/** The id ONE section carries in a batched request: `s1`, `s2`, … (1-based, request order).
 *
 *  WHY A SHORT ALIAS AND NOT THE FULL IDENTITY: a semantic identity is ~90 characters
 *  (`taskId|slot#occurrence|fp1:<64 hex>`). Measured on a real 10-section batch (3582-task
 *  workspace, 2026-12-18): the model omitted or mis-copied ids for 30 of 80 items, which forced
 *  per-item single retries — the batching existed to avoid exactly that. The alias is the ONLY
 *  thing the answer has to echo; the full identity stays in the request as context and the caller
 *  maps `s3` → the third requested section by POSITION. ⛔ The mapping is exact and guarded: an
 *  alias that does not match `s<1..N>` is an extra id, never a guessed target. */
export function batchSectionId(index: number): string {
  return `s${index + 1}`;
}

/**
 * The SHORT user prefix of the conservative-granularity variant (task
 * gap-model-batch-prompt-granularity). Three instructions, one line each, and nothing else:
 *
 *  - independent bullets/requirements stay independent CLAIMS (the base prompt lets a model merge
 *    them into one summary-level claim, which is the measured quality gap),
 *  - one assertion keeps its own examples/qualifiers instead of being split (the opposite failure),
 *  - named artifacts are ENUMERATED, because the base prompt's `entities` rule only says 「names」 and
 *    the model drops file paths/fields/test filenames it does not consider symbols.
 *
 * ⛔ NOT a system prompt and NOT an open-question appendix. Both were rejected as the fix: a long
 * system instruction changes behaviour far beyond granularity and cannot be rolled back by one flag
 * value, and an openQuestions expansion would change the PAYLOAD contract, not just the reading.
 * The test pins the length and forbids either shape, so "the prefix grew into a system prompt" is a
 * failing assertion rather than a review finding.
 */
export const CONSERVATIVE_GRANULARITY_PREFIX_LINES: readonly string[] = [
  "Granularity rules (apply in addition to the Rules above; each is a claim, not a summary):",
  "- Preserve separate bullets/requirements as separate claims — one bullet is one claim even when neighbouring bullets concern the same file or symbol.",
  "- Do not split one assertion's examples/qualifiers: keep them in the claim of the assertion they qualify.",
  "- Enumerate named file paths/symbols/fields/methods/metrics/test filenames in `entities`, each exactly as written in the section.",
];

/**
 * The EXTRA instruction `conservative-granularity/v2` adds on top of v1 (task
 * gap-model-batch-conservative-omission-close). Two lines, and the specification is the measurement:
 * the GOAL-929 judge's 508 missed reference-grounded entities decompose into 196 ids, 163
 * prose-named things, 110 symbols and 38 paths, i.e. v1's rule covers the smallest part of the
 * deficit. The examples are the actual misses (`task list`, `QN-033`, `DIR-026 Reading A`,
 * `Validation §4`), not invented ones.
 *
 * ⛔ Still a USER PREFIX with no system prompt and no open-question appendix, and the v1 lines above
 * are NOT edited: v1's failing reading must stay attributable to the text that produced it.
 */
export const CONSERVATIVE_GRANULARITY_V2_ADDITION_LINES: readonly string[] = [
  "- Enumerate EVERY name the section writes, verbatim — not only artifacts:",
  "  ids and qualified ids (`AC5`, `QN-033`, `DIR-026 Reading A`), command phrases (`task list`), gate/phase/metric names, headings.",
];

/** v2's whole prefix: v1's four lines, byte-identical, then {@link CONSERVATIVE_GRANULARITY_V2_ADDITION_LINES}. */
export const CONSERVATIVE_GRANULARITY_V2_PREFIX_LINES: readonly string[] = [
  ...CONSERVATIVE_GRANULARITY_PREFIX_LINES,
  ...CONSERVATIVE_GRANULARITY_V2_ADDITION_LINES,
];

/** How a caller selects a prompt variant for one batched call. Absent ⇒ `default`. */
export interface BatchExtractionPromptOptions {
  /** ⛔ Only `promptVariant` decides the TEXT. The matching cache namespace is
   *  {@link promptSchemaForVariant} — a caller that selects a variant MUST write the answer under
   *  that schema, or a variant answer lands on a default-prompt key (see
   *  {@link extractionPromptSelection}, which returns both). */
  promptVariant?: ExtractionPromptVariant;
}

/**
 * The variant and its cache namespace IN ONE VALUE, so a caller cannot select one without the
 * other. `flag` is the rollout flag (`undefined`/`false` ⇒ production default).
 */
export function extractionPromptSelection(flag?: unknown): { variant: ExtractionPromptVariant; promptSchema: string } {
  const variant = selectExtractionPromptVariant(flag);
  return { variant, promptSchema: promptSchemaForVariant(variant) };
}

/**
 * The INVERSE of {@link promptSchemaForVariant}: which registered variant a FROZEN run's contract
 * schema names.
 *
 * `null` ⇔ the schema is not one this build can render. ⛔ The caller must then REFUSE, not fall back:
 * a prompt whose text cannot be attributed would be cached under a namespace it does not match, which
 * is exactly the 「a variant answer lands on a default-prompt key」 failure the forward function exists
 * to prevent. (A base schema and a registered `+variant` suffix are both readable; anything else is
 * not a variant selection, it is a corrupt carrier.)
 */
export function promptVariantForSchema(schema: unknown): ExtractionPromptVariant | null {
  if (typeof schema !== "string") return null;
  if (schema === EXTRACTION_PROMPT_SCHEMA) return DEFAULT_EXTRACTION_PROMPT_VARIANT;
  const prefix = `${EXTRACTION_PROMPT_SCHEMA}+`;
  if (!schema.startsWith(prefix)) return null;
  const id = schema.slice(prefix.length);
  return isExtractionPromptVariant(id) ? id : null;
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// THE PROMPT-VARIANT ROLLOUT GATE (task gap-model-batch-transport-rollout, GOAL-929 T6)
//
// ── WHY A FLAG IS NOT ENOUGH ───────────────────────────────────────────────────────────────────
// `selectExtractionPromptVariant` answers 「what did the operator ask for」. It cannot answer 「may
// this workspace run it」: a variant is an EXPERIMENT whose licence is a quality judge's PASS on that
// variant's exact text (GOAL-929 AC-1084). A rollout flag that switched the production prompt because
// someone spelled a string correctly would be the 「与一切正常同形」 failure — the drain would read as
// a successful extraction and the quality reading it was supposed to wait for would never enter the
// decision. So the selection is gated on the judge's own report, read from ONE declared path, and
// every outcome that is not 「exactly THAT variant passed」 keeps the production prompt.
//
// ── THE ANSWERS THAT MUST NOT COLLAPSE (硬规则 3b) ──────────────────────────────────────────────
//   off (default)     requested absent / `default`                ⇒ production prompt, evaluated:true
//   not-evaluated     the judge reading is absent / unreadable     ⇒ production prompt, evaluated:FALSE
//                     ⛔ Not a refusal: a missing reading must not block a drain, it must keep the
//                     prompt that needs no licence.
//   refused (judged)  the judge says fail, or its pass names a  ⇒ production prompt, evaluated:true
//                     DIFFERENT variant (a pass is attributable + the named reason
//                     to the text it measured)
//   enabled           the judge passed exactly the requested      ⇒ that variant + the schema its
//                     variant                                         answers must be cached under
// A malformed REQUEST is a separate answer — `error`, never silently 「off」 and never 「on」.
// ══════════════════════════════════════════════════════════════════════════════════════════════

/** Where the quality judge's report lives, relative to a workspace root. ⛔ ONE default, overridable
 *  by `loop.semantic_warmup.prompt_variant_judge` — a workspace whose licence lives elsewhere must
 *  not need a code change to say so. */
export const QUALITY_JUDGE_REPORT_REL = path.join("docs", "analysis", "goal929-quality-judge.json");

/** What a judge report says, in the four values the rollout needs — plus what it did NOT say. */
export interface QualityJudgeReading {
  /** The report this reading came from (as resolved by the caller; ⛔ never guessed). */
  path: string;
  present: boolean;
  /** true ⇔ a decision verdict AND the candidate arm's prompt variant were both readable. */
  evaluated: boolean;
  verdict: string | null;
  /** The variant the verdict is ATTRIBUTED to (the report's rollout candidate arm's prompt variant).
   *  A pass for one text cannot license another, so the rollout compares this to the request. */
  candidateVariant: string | null;
  reason: string | null;
}

/** Read a judge report DOCUMENT (no filesystem access — the file readers below call this). */
export function qualityJudgeReadingOf(document: unknown, opts: { path: string }): QualityJudgeReading {
  const base: QualityJudgeReading = { path: opts.path, present: true, evaluated: false, verdict: null, candidateVariant: null, reason: null };
  if (!document || typeof document !== "object" || Array.isArray(document)) {
    return { ...base, reason: `the quality-judge report at ${opts.path} is not a JSON object — its verdict cannot be read` };
  }
  const rec = document as Record<string, unknown>;
  const decision = rec["decision"];
  const verdictRaw = decision && typeof decision === "object" && !Array.isArray(decision) ? (decision as Record<string, unknown>)["verdict"] : undefined;
  const verdict = typeof verdictRaw === "string" && verdictRaw.trim() !== "" ? verdictRaw.trim() : null;
  const candidateArm = typeof rec["rolloutCandidateArm"] === "string" && (rec["rolloutCandidateArm"] as string).trim() !== "" ? (rec["rolloutCandidateArm"] as string).trim() : null;
  const armsRaw = rec["arms"];
  const arms = armsRaw && typeof armsRaw === "object" && !Array.isArray(armsRaw) ? (armsRaw as Record<string, unknown>) : null;
  const armRaw = arms !== null && candidateArm !== null ? arms[candidateArm] : undefined;
  const promptRaw = armRaw && typeof armRaw === "object" && !Array.isArray(armRaw) ? (armRaw as Record<string, unknown>)["prompt"] : undefined;
  const variantRaw = promptRaw && typeof promptRaw === "object" && !Array.isArray(promptRaw) ? (promptRaw as Record<string, unknown>)["variant"] : undefined;
  const candidateVariant = typeof variantRaw === "string" && variantRaw.trim() !== "" ? variantRaw.trim() : null;
  const missing: string[] = [];
  if (verdict === null) missing.push("no `decision.verdict`");
  if (candidateVariant === null) {
    missing.push(candidateArm === null
      ? "no `rolloutCandidateArm` naming the judged arm"
      : `no cue for the judged prompt text (\`arms[${JSON.stringify(candidateArm)}].prompt.variant\`)`);
  }
  if (missing.length > 0) {
    return { ...base, verdict, candidateVariant, reason: `the quality-judge report at ${opts.path} carries ${missing.join(" and ")} — it cannot license a prompt variant` };
  }
  return { ...base, evaluated: true, verdict, candidateVariant, reason: null };
}

/** Read the judge report FILE. Absence / unreadability is a NAMED reading, ⛔ never a pass. */
export function readQualityJudgeReading(opts: { root: string; reportPath?: string | null }): QualityJudgeReading {
  const declared = typeof opts.reportPath === "string" && opts.reportPath.trim() !== "" ? opts.reportPath.trim() : null;
  const file = declared === null ? path.resolve(opts.root, QUALITY_JUDGE_REPORT_REL) : path.resolve(opts.root, declared);
  const absent: QualityJudgeReading = { path: file, present: false, evaluated: false, verdict: null, candidateVariant: null, reason: `no quality-judge report at ${file} — enabling a prompt variant needs a judge PASS that names it` };
  if (!fs.existsSync(file)) return absent;
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { ...absent, present: true, reason: `the quality-judge report at ${file} is unreadable — ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { ...absent, present: true, reason: `the quality-judge report at ${file} is not JSON — ${(e as Error).message}` };
  }
  return qualityJudgeReadingOf(parsed, { path: file });
}

/** The prompt the next extraction really runs under, and the reading that licensed it. */
export interface PromptVariantRolloutDecision {
  /** The variant ASKED for (`null` ⇔ nothing was asked ⇒ the production prompt; ⛔ not 「default was
   *  requested」 and not 「the request was unreadable」 — that is `error`). */
  requested: ExtractionPromptVariant | null;
  /** The variant the next extraction actually runs under. */
  variant: ExtractionPromptVariant;
  /** The cache namespace that variant's answers must be written under (the pair travels together). */
  promptSchema: string;
  enabled: boolean;
  evaluated: boolean;
  reason: string | null;
  /** A malformed REQUEST: the declared value could not be understood (⛔ never read as 「off」). */
  error: string | null;
}

/**
 * Resolve a requested prompt variant against the judge reading.
 *
 * The production prompt is the answer for every outcome except one: a judge PASS whose
 * `candidateVariant` IS the requested variant.
 */
export function resolvePromptVariantRollout(opts: { requested?: unknown; judge: QualityJudgeReading }): PromptVariantRolloutDecision {
  const production = (requested: ExtractionPromptVariant | null, evaluated: boolean, reason: string | null): PromptVariantRolloutDecision => ({
    requested,
    variant: DEFAULT_EXTRACTION_PROMPT_VARIANT,
    promptSchema: promptSchemaForVariant(DEFAULT_EXTRACTION_PROMPT_VARIANT),
    enabled: false,
    evaluated,
    reason,
    error: null,
  });
  let requested: ExtractionPromptVariant;
  try {
    requested = selectExtractionPromptVariant(opts.requested);
  } catch (e) {
    // ⛔ Fail closed: a value nobody understood must not share a shape with 「off」 (which is a
    // decision) nor with 「on」 (which would switch the production prompt on a typo).
    return { requested: null, variant: DEFAULT_EXTRACTION_PROMPT_VARIANT, promptSchema: promptSchemaForVariant(DEFAULT_EXTRACTION_PROMPT_VARIANT), enabled: false, evaluated: false, reason: null, error: (e as Error).message };
  }
  if (requested === DEFAULT_EXTRACTION_PROMPT_VARIANT) return production(null, true, null);
  const judge = opts.judge;
  if (!judge.evaluated) {
    return production(requested, false, judge.reason ?? `the quality-judge reading at ${judge.path} was not evaluated — the prompt stays the production one`);
  }
  if (judge.verdict !== "pass") {
    return production(requested, true, `the quality judge at ${judge.path} says ${JSON.stringify(judge.verdict)} — a variant that did not pass keeps the production prompt`);
  }
  if (judge.candidateVariant !== requested) {
    return production(requested, true, `the quality judge at ${judge.path} passed ${JSON.stringify(judge.candidateVariant)}, not ${JSON.stringify(requested)} — a pass is attributable to the prompt text it measured and licenses no other`);
  }
  return {
    requested,
    variant: requested,
    promptSchema: promptSchemaForVariant(requested),
    enabled: true,
    evaluated: true,
    reason: `the quality judge at ${judge.path} passed ${JSON.stringify(requested)} on its fixed section set (verdict ${JSON.stringify(judge.verdict)})`,
    error: null,
  };
}

/**
 * The prompt for ONE batched extraction call.
 *
 * Every section carries its own short `id=` header — the id the answer MUST echo, which is what
 * makes per-item matching possible (a positional order would silently bind a reading to the wrong
 * section the first time a model reorders or drops one).
 *
 * OUTPUT BUDGET: summaries are capped at 200 characters (the single-section prompt's 400 does not
 * fit ten items in one answer — a real batch answer was truncated mid-JSON at ~3.5 KB). The cap is
 * part of the prompt contract, and `parseBatchExtractionAnswer` additionally SALVAGES every complete
 * item from a truncated answer instead of discarding the whole call.
 *
 * VARIANT: with no `opts.promptVariant` the returned text is byte-identical to the pre-variant
 * prompt (the production default, and a test asserts it against a frozen baseline). The
 * conservative variant is the SAME prompt plus {@link CONSERVATIVE_GRANULARITY_PREFIX_LINES}
 * spliced in after `Rules:` — nothing is removed, no role/system preamble is added.
 */
export function buildBatchExtractionPrompt(
  items: readonly SemanticWorkItem[],
  opts?: BatchExtractionPromptOptions,
): string {
  const variant = opts?.promptVariant ?? DEFAULT_EXTRACTION_PROMPT_VARIANT;
  // Fail-closed on a variant this builder does not implement: silently rendering the default text
  // under a variant selection would cache a default-prompt answer under the variant's namespace.
  promptSchemaForVariant(variant);
  const lines: string[] = [
    `You extract ${items.length} canonical section(s) of quay tasks in ONE reply. Reply with STRICT JSON only — no prose, no markdown fence.`,
    'The JSON object must have exactly one key: {"items": [...]} with ONE item per requested section.',
    `Each item must be {"id": string, "summary": string, "claims": string[], "entities": string[], "openQuestions": string[], "version": ${JSON.stringify(EXTRACTION_PAYLOAD_VERSION)}}.`,
    "Rules:",
    "- id: copy the SECTION id VERBATIM (`s1`, `s2`, … — the short id in that section's header). It is the only way an answer is matched to a section.",
    "- Emit exactly one item per section. Never merge two sections, never omit one, never invent an id.",
    "- summary: at most 200 characters, in the section's own language, stating what the section commits to. Keep it short: the WHOLE reply must stay valid JSON.",
    "- claims: each falsifiable statement the section makes (may be empty; omit items you have nothing to add for).",
    "- entities: file paths, task ids, goal ids or symbols the section names (may be empty).",
    "- openQuestions: what the section leaves undecided or unverified (may be empty).",
  ];
  if (variant === CONSERVATIVE_GRANULARITY_PROMPT_VARIANT) {
    // The prefix goes immediately after the Rules block's LAST line, i.e. at the end of the rules
    // the item shape refers to — never before them (the entity/claim keys must be defined first).
    lines.push(...CONSERVATIVE_GRANULARITY_PREFIX_LINES);
  } else if (variant === CONSERVATIVE_GRANULARITY_V2_PROMPT_VARIANT) {
    // Same splice point. v2 = v1's lines + its own addition, so the v1 pieces of the text are
    // literally the same strings (not a re-typed copy that could drift).
    lines.push(...CONSERVATIVE_GRANULARITY_V2_PREFIX_LINES);
  }
  lines.push("");
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    lines.push(`=== SECTION id=${batchSectionId(i)} task=${item.taskId} slot=${item.slot}#${item.occurrence} (begin) ===`);
    lines.push(`TASK TITLE: ${item.title}`);
    lines.push(item.canonicalContent);
    lines.push("=== SECTION (end) ===");
    lines.push("");
  }
  return lines.join("\n");
}

export interface BatchAnswerItem {
  identity: string;
  ok: boolean;
  payload: unknown;
  reason: string | null;
}

export interface BatchAnswer {
  /** false ⇔ the answer as a whole was unusable (no JSON object / no `items` array). Per-item
   *  verdicts are still reported: an unusable container settles EVERY requested item as failed. */
  ok: boolean;
  reason: string | null;
  /** One entry per REQUESTED identity, in request order — never one per answer item: an answer that
   *  omitted a section must yield a `MISSING_ITEM` verdict for it, not a shorter list. */
  items: BatchAnswerItem[];
  /** Requested identities the answer did not name. */
  missing: string[];
  /** Ids the answer named that were NOT requested (recorded, never cached). */
  extra: string[];
}

/** Validate ONE answer item's payload against the extraction contract. Returns the canonical
 *  payload (missing optional arrays are defaulted to `[]`) or a named reason. */
export function validateExtractionPayload(raw: unknown): { ok: boolean; payload: unknown; reason: string | null } {
  const rec = raw as Record<string, unknown> | null;
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) return { ok: false, payload: null, reason: "PAYLOAD_NOT_AN_OBJECT" };
  if (typeof rec.summary !== "string" || rec.summary.trim() === "") return { ok: false, payload: null, reason: "PAYLOAD_MISSING_SUMMARY" };
  const arr = (v: unknown, key: string): { ok: boolean; value: string[]; reason: string | null } => {
    if (v === undefined) return { ok: true, value: [], reason: null };
    if (!Array.isArray(v) || v.some((x) => typeof x !== "string")) return { ok: false, value: [], reason: `${key} must be an array of strings` };
    return { ok: true, value: v as string[], reason: null };
  };
  const claims = arr(rec.claims, "claims");
  if (!claims.ok) return { ok: false, payload: null, reason: `PAYLOAD_INVALID: ${claims.reason}` };
  const entities = arr(rec.entities, "entities");
  if (!entities.ok) return { ok: false, payload: null, reason: `PAYLOAD_INVALID: ${entities.reason}` };
  const openQuestions = arr(rec.openQuestions, "openQuestions");
  if (!openQuestions.ok) return { ok: false, payload: null, reason: `PAYLOAD_INVALID: ${openQuestions.reason}` };
  if (rec.version !== undefined && rec.version !== EXTRACTION_PAYLOAD_VERSION) {
    return { ok: false, payload: null, reason: `PAYLOAD_VERSION_MISMATCH: ${JSON.stringify(rec.version)}` };
  }
  return {
    ok: true,
    payload: {
      summary: rec.summary,
      claims: claims.value,
      entities: entities.value,
      openQuestions: openQuestions.value,
      version: EXTRACTION_PAYLOAD_VERSION,
    },
    reason: null,
  };
}

/**
 * Parse ONE answer to a batched request into PER-ITEM verdicts.
 *
 * ⛔ The unit of success is the ITEM, not the call: a reply that got 8 of 10 sections right must
 * cache those 8 and re-ask ONLY the two that were malformed or missing. Folding the call into a
 * single pass/fail would either discard 8 good readings or cache 2 unusable ones — both are the
 * 「读不懂 ⇒ 伪装成合格/全败」 shape 硬规则 3b forbids.
 */
/**
 * Every COMPLETE object inside the `items` array of a possibly TRUNCATED answer.
 *
 * A model that runs out of output budget stops mid-JSON; the items it already finished are still
 * valid readings. Discarding them would make one truncation cost the whole batch (ten single
 * retries), which is the cost the batching exists to avoid. This scans the array element by
 * element, brace-balanced and string-aware, and returns only the slices that parse — a partially
 * written element is dropped, never repaired. ⛔ It never invents an item and never accepts one
 * with an incomplete body.
 */
export function salvageCompleteAnswerItems(text: string): Array<Record<string, unknown>> {
  const s = String(text ?? "");
  const key = s.indexOf('"items"');
  if (key < 0) return [];
  const open = s.indexOf("[", key);
  if (open < 0) return [];
  const out: Array<Record<string, unknown>> = [];
  let depth = 0;
  let inString = false;
  let escaped = false;
  let start = -1;
  for (let i = open + 1; i < s.length; i += 1) {
    const ch = s[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === "\\") escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') { inString = true; continue; }
    if (ch === "{") {
      if (depth === 0) start = i;
      depth += 1;
      continue;
    }
    if (ch === "}") {
      depth -= 1;
      if (depth === 0 && start >= 0) {
        const slice = s.slice(start, i + 1);
        start = -1;
        try {
          const value = JSON.parse(slice);
          if (value && typeof value === "object" && !Array.isArray(value)) out.push(value as Record<string, unknown>);
        } catch {
          // an element that does not parse on its own is dropped, never repaired
        }
      }
      continue;
    }
    if (ch === "]" && depth === 0) break;
  }
  return out;
}

export function parseBatchExtractionAnswer(body: string | null, requested: readonly string[]): BatchAnswer {
  if (typeof body !== "string" || body.trim() === "") {
    return { ok: false, reason: "NO_ANSWER_TEXT", items: requested.map((identity) => ({ identity, ok: false, payload: null, reason: "NO_ANSWER_TEXT" })), missing: [...requested], extra: [] };
  }
  const slice = firstJsonObject(body);
  let list: unknown;
  let containerReason: string | null = null;
  if (slice === null) {
    containerReason = "ANSWER_NOT_JSON";
  } else {
    let parsed: unknown = null;
    let parseError: string | null = null;
    try {
      parsed = JSON.parse(slice);
    } catch (e) {
      parseError = `ANSWER_UNPARSEABLE: ${(e as Error).message}`;
    }
    const rec = parsed as Record<string, unknown> | null;
    list = rec && typeof rec === "object" && !Array.isArray(rec) ? (rec as Record<string, unknown>).items : undefined;
    if (parseError !== null) containerReason = parseError;
  }
  // TRUNCATED / malformed container (a cut-off answer has no balanced outer object at all):
  // salvage every complete item it already wrote. The requested ids it did not carry are
  // `MISSING_ITEM` and are retried singly — the per-item contract holds even when the call was cut
  // off. ⛔ Nothing is repaired and nothing is invented.
  const entries: unknown[] = Array.isArray(list) ? list : salvageCompleteAnswerItems(body);
  if (entries.length === 0) {
    const reason = containerReason ?? "ANSWER_MISSING_ITEMS_ARRAY";
    return { ok: false, reason, items: requested.map((identity) => ({ identity, ok: false, payload: null, reason })), missing: [...requested], extra: [] };
  }
  // ONE map from id → the FIRST item naming it. A duplicate id is not silently merged into a later
  // item: the first answer is the one a model committed to.
  const byId = new Map<string, Record<string, unknown>>();
  const extra: string[] = [];
  const requestedSet = new Set(requested);
  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    const id = typeof item.id === "string" ? item.id : null;
    if (id === null) continue;
    if (!requestedSet.has(id)) { if (!extra.includes(id)) extra.push(id); continue; }
    if (!byId.has(id)) byId.set(id, item);
  }
  const items: BatchAnswerItem[] = [];
  const missing: string[] = [];
  for (const identity of requested) {
    const found = byId.get(identity);
    if (!found) {
      missing.push(identity);
      items.push({ identity, ok: false, payload: null, reason: "MISSING_ITEM" });
      continue;
    }
    const validated = validateExtractionPayload(found);
    items.push({ identity, ok: validated.ok, payload: validated.payload, reason: validated.reason });
  }
  return { ok: true, reason: null, items, missing, extra };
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
  /** `rebuildIndex:false` is for the BATCHED caller: the object is still written immediately (the
   *  fact), but the derived index is rebuilt ONCE after the batch instead of per item — a batched
   *  round would otherwise re-read every object file 10× per call. The default is the routine's
   *  proven write-through behaviour, unchanged. */
  options?: { rebuildIndex?: boolean },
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
  if (options?.rebuildIndex === false) {
    const stats = store.stats();
    return { objectId: written.objectId, created: written.created, entries: stats.objects, tombstones: stats.tombstones };
  }
  const rebuilt = store.rebuildIndex();
  return { objectId: written.objectId, created: written.created, entries: rebuilt.objectCount, tombstones: rebuilt.tombstoneCount };
}
