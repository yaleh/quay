// report-snapshot.ts — the FROZEN, content-addressed input of one full-history report run
// (task gap-quay-full-history-report-generation, GOAL-920 S3).
//
// ── WHAT A SNAPSHOT IS (and why it is a separate FACT, not the live store) ─────────────────────
// A report run must answer 「what does the WHOLE task store say at ONE instant」. Reading the store
// lazily while the generator runs would let a body edited mid-run appear in the map phase and
// disappear in the reduce phase — a report that mixes two instants and can never be re-derived.
// So `report run` reads the store ONCE, freezes every task (title, status, labels, depends_on and
// the FULL body), and every later phase (scan → plan → map → reduce) reads ONLY this document.
//
// The snapshot is named by its own content: `snapshotId` = sha256 over the canonical, task-id-sorted
// record set. Consequences, all load-bearing:
//   · the same store read twice yields the SAME id (frozenAt is metadata, never hashed);
//   · one changed byte of one body yields a DIFFERENT id, so a stale report can never be mistaken
//     for a fresh one by name;
//   · the on-disk file is IMMUTABLE: re-writing an existing id is a no-op only when the bytes agree.
//     A differing document under an existing id is a hash collision / a hand-write, and it THROWS
//     rather than silently replacing the input an old report cites.
//
// ── THE THREE READINGS THAT MUST NOT COLLAPSE (硬规则 3b) ─────────────────────────────────────
//   · `complete` false ⇔ at least one task file could not be parsed. The snapshot still carries
//     every task it COULD read, but the incomplete state is stated; a report over it must not be
//     read as 「the whole store」 by a consumer that ignores the flag.
//   · `absent` (no snapshot file) is not `unreadable` (a file exists that does not parse or whose
//     content no longer hashes to its name). `readFrozenSnapshot` returns the state separately.
//   · a `stale` diff is not a failed diff: `current`/`stale` are two evaluated verdicts; an
//     unreadable current store is `unknown`, which shares no value with `current`.
//
// ── WHY `title`/`status`/`labels`/`depends_on` ARE FROZEN TOO ──────────────────────────────────
// The report publishes mechanical facts beside every semantic reading (`semantic-fingerprint.ts`
// deliberately excludes them from the CACHE key, but a report is a product snapshot, not a cache
// key). Freezing them is what makes 「this report describes that instant」 true for the whole row.

import fs from "node:fs";
import path from "node:path";
import { sha256Hex } from "../kernel/sha256.ts";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import { stableStringify, workspaceScopeFor, type TaskLike } from "../semantic/semantic-fingerprint.ts";
import { REPORT_LAYOUT } from "./run-store/layout.ts";
import { isPlainRecord } from "../kernel/plain-record.ts";
import { asStringArray, frontmatterDependsOnOrNull, parseFrontmatterCompletely } from "../kernel/frontmatter.ts";
import { resolveReadAuthority, readTaskFilesAtRef } from "../kernel/task-read-authority.ts";
import { FRONTMATTER_RE } from "../core/frontmatter-store-base.ts";

/** The published snapshot schema id — bump on a breaking shape change. */
export const REPORT_SNAPSHOT_SCHEMA = "quay-report-snapshot/v1";

/** Every runtime carrier of the report service, relative to a workspace root. ONE definition — it
 *  now lives in `run-store/layout.ts` (the layout's single writer, task gap-routine-architecture-
 *  analysis-god-package-report-run-store-1559-lines-87-expor) and is re-exported here so every
 *  existing reader of this module keeps the SAME binding (⛔ not a second copy — a copy would drift
 *  the moment a path moves). The whole `.quay/reports/` tree is a runtime artifact (gitignored,
 *  never checked in). */
export { REPORT_LAYOUT };

/** One frozen task row. `body` is the source text every later phase reads — never the live store. */
export interface SnapshotTask {
  taskId: string;
  title: string;
  /** null ⇔ the source carried no status field (缺值 ≠ 空, 硬规则 6). */
  status: string | null;
  labels: string[];
  /** null ⇔ no depends_on edge was declared (distinct from `[]`). */
  dependsOn: string[] | null;
  /** sha256 of `body` — the cheap equality probe; the body itself is kept for the scan. */
  bodyHash: string;
  body: string;
  /** sha256 over the whole row (mechanical facts included): the STALENESS unit. */
  recordHash: string;
}

export interface FrozenSnapshot {
  schema: typeof REPORT_SNAPSHOT_SCHEMA;
  /** `snap:<64 hex>` — the content address of the frozen reading. */
  snapshotId: string;
  frozenAt: string;
  workspaceScope: string;
  provider: string | null;
  tasks: SnapshotTask[];
  malformed: Array<{ file: string; error: string }>;
  /** false ⇔ at least one task file could not be parsed: the reading is INCOMPLETE (stated). */
  complete: boolean;
  taskCount: number;
}

export type SnapshotReadState = "ok" | "absent" | "unreadable";

export interface SnapshotRead {
  state: SnapshotReadState;
  snapshot: FrozenSnapshot | null;
  reason: string | null;
}

/** sha256 hex — the ONE hash helper the report carriers share (snapshot id, record hash, report id).
 *  The implementation is the kernel leaf `kernel/sha256.ts` (finding
 *  `sha256hex-triplication`: this module used to declare its own copy); it is RE-EXPORTED here
 *  because `report-run-store.ts` / `report-preview.ts` import the binding from THIS module, and
 *  moving a public name is not part of a dedup fix. */
export { sha256Hex };

export function bodyHashOf(body: unknown): string {
  return sha256Hex(typeof body === "string" ? body : "");
}

function normalizedTask(task: TaskLike): SnapshotTask {
  const taskId = String(task.id);
  const title = typeof task.title === "string" ? task.title : "";
  const status = typeof task.status === "string" ? task.status : null;
  const labels = Array.isArray(task.labels) ? [...task.labels] : [];
  const dependsOn = Array.isArray(task.depends_on) ? [...task.depends_on] : null;
  const body = typeof task.body === "string" ? task.body : "";
  const bodyHash = bodyHashOf(body);
  const recordHash = sha256Hex(
    stableStringify({ taskId, title, status, labels, dependsOn, bodyHash }),
  );
  return { taskId, title, status, labels, dependsOn, bodyHash, body, recordHash };
}

/** The identity of a reading: the task rows + the malformed list + the provider. `frozenAt` and the
 *  workspace path are NOT hashed — the same store read twice in two processes must agree by name,
 *  and the scope already namespaces different workspaces. */
export function computeSnapshotId(input: {
  provider: string | null;
  tasks: readonly SnapshotTask[];
  malformed: ReadonlyArray<{ file: string; error: string }>;
}): string {
  const rows = [...input.tasks]
    .sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0))
    .map((t) => ({
      taskId: t.taskId,
      title: t.title,
      status: t.status,
      labels: t.labels,
      dependsOn: t.dependsOn,
      bodyHash: t.bodyHash,
      recordHash: t.recordHash,
    }));
  return "snap:" + sha256Hex(stableStringify({ provider: input.provider, tasks: rows, malformed: input.malformed }));
}

/** Freeze an ALREADY-READ store reading. Pure w.r.t. the provider (the caller did the read) and the
 *  clock (`now` is injected), so a test drives the exact document the CLI persists. */
export function freezeTaskReading(
  reading: { tasks: TaskLike[]; malformed?: Array<{ file: string; error: string }>; provider: string | null },
  options: { root: string; now?: () => Date },
): FrozenSnapshot {
  const now = options.now ?? (() => new Date());
  const tasks = reading.tasks.map(normalizedTask).sort((a, b) => (a.taskId < b.taskId ? -1 : a.taskId > b.taskId ? 1 : 0));
  const malformed = Array.isArray(reading.malformed) ? [...reading.malformed] : [];
  const snapshotId = computeSnapshotId({ provider: reading.provider, tasks, malformed });
  return {
    schema: REPORT_SNAPSHOT_SCHEMA,
    snapshotId,
    frozenAt: now().toISOString(),
    workspaceScope: workspaceScopeFor(options.root),
    provider: reading.provider,
    tasks,
    malformed,
    complete: malformed.length === 0,
    taskCount: tasks.length,
  };
}

export function snapshotFilePath(root: string, snapshotId: string): string {
  const stem = snapshotId.startsWith("snap:") ? snapshotId.slice("snap:".length) : snapshotId;
  return path.join(root, REPORT_LAYOUT.snapshotsDir, `${stem}.json`);
}

/** Does `value` shape-check AS a snapshot whose content still hashes to its own id? */
export function isIntactSnapshot(value: unknown): value is FrozenSnapshot {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  if (rec.schema !== REPORT_SNAPSHOT_SCHEMA) return false;
  if (typeof rec.snapshotId !== "string" || !/^snap:[a-f0-9]{64}$/.test(rec.snapshotId)) return false;
  if (!Array.isArray(rec.tasks) || !Array.isArray(rec.malformed)) return false;
  for (const t of rec.tasks as Array<Record<string, unknown>>) {
    if (!t || typeof t !== "object") return false;
    if (typeof t.taskId !== "string" || typeof t.body !== "string" || typeof t.bodyHash !== "string") return false;
    if (bodyHashOf(t.body) !== t.bodyHash) return false;
  }
  const recomputed = computeSnapshotId({
    provider: typeof rec.provider === "string" ? rec.provider : null,
    tasks: rec.tasks as SnapshotTask[],
    malformed: rec.malformed as Array<{ file: string; error: string }>,
  });
  return recomputed === rec.snapshotId;
}

/**
 * Persist a frozen snapshot IMMUTABLY.
 *
 * - absent ⇒ write it, `created:true`;
 * - present and byte-equal in content ⇒ `created:false` (a re-run of the same reading costs one
 *   read, not a rewrite);
 * - present and DIFFERENT ⇒ THROW. Two different documents under one content address means the
 *   address is not being honoured; silently replacing it would change the input an already-written
 *   report cites.
 */
export function writeFrozenSnapshot(root: string, snapshot: FrozenSnapshot): { path: string; created: boolean } {
  if (!isIntactSnapshot(snapshot)) {
    throw new Error("report snapshot: refusing to write a snapshot whose own content does not hash to its snapshotId");
  }
  const file = snapshotFilePath(root, snapshot.snapshotId);
  if (fs.existsSync(file)) {
    const { state, snapshot: existing, reason } = readFrozenSnapshot(root, snapshot.snapshotId);
    if (state !== "ok" || !existing) {
      throw new Error(`report snapshot: ${snapshot.snapshotId} exists on disk but is not readable (${reason ?? state})`);
    }
    if (stableStringify(existing.tasks) !== stableStringify(snapshot.tasks) || stableStringify(existing.malformed) !== stableStringify(snapshot.malformed)) {
      throw new Error(
        `report snapshot: ${snapshot.snapshotId} already names a DIFFERENT document (content-address collision or a hand-written file) — refusing to overwrite the installed input`,
      );
    }
    return { path: file, created: false };
  }
  writeJsonAtomic(file, snapshot);
  return { path: file, created: true };
}

/** Read a snapshot and verify its integrity. Three states, never conflated. */
export function readFrozenSnapshot(root: string, snapshotId: string): SnapshotRead {
  const file = snapshotFilePath(root, snapshotId);
  if (!fs.existsSync(file)) {
    return { state: "absent", snapshot: null, reason: `no frozen snapshot ${snapshotId} in this workspace` };
  }
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "unreadable", snapshot: null, reason: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", snapshot: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  if (!isIntactSnapshot(parsed)) {
    return { state: "unreadable", snapshot: null, reason: "the file is not a snapshot whose content hashes to its own id" };
  }
  if (parsed.snapshotId !== snapshotId) {
    return { state: "unreadable", snapshot: null, reason: `file content names ${parsed.snapshotId}, not ${snapshotId}` };
  }
  return { state: "ok", snapshot: parsed, reason: null };
}

/** The ABI body a snapshot row exposes to the section scanner (same field names as `TaskLike`). */
export function snapshotTaskLike(task: SnapshotTask): TaskLike {
  return {
    id: task.taskId,
    title: task.title,
    status: task.status,
    labels: task.labels,
    depends_on: task.dependsOn,
    body: task.body,
  };
}

export interface TaskChange {
  taskId: string;
  titleChanged: boolean;
  bodyChanged: boolean;
  mechanicalChanged: boolean;
  beforeHash: string;
  afterHash: string;
}

export interface SnapshotDiff {
  /** `current` ⇔ every frozen row still matches the live store and no task was added/removed. */
  state: "current" | "stale";
  changed: TaskChange[];
  addedTaskIds: string[];
  removedTaskIds: string[];
  frozenTasks: number;
  currentTasks: number;
}

/**
 * Compare a frozen snapshot with the CURRENT store reading (the caller supplies the tasks it just
 * read; this function never reads the store itself).
 *
 * A change of TITLE or BODY is semantic; a change of status/labels/depends_on is mechanical. Both
 * make the report stale (it describes an instant), but they are reported separately so a consumer
 * can tell a display-only drift from a semantic one.
 */
export function diffSnapshotToTasks(frozen: FrozenSnapshot, currentTasks: readonly TaskLike[]): SnapshotDiff {
  const frozenById = new Map(frozen.tasks.map((t) => [t.taskId, t]));
  const currentById = new Map(currentTasks.map((t) => [String(t.id), normalizedTask(t)]));
  const changed: TaskChange[] = [];
  for (const [taskId, before] of frozenById) {
    const after = currentById.get(taskId);
    if (!after) continue;
    const titleChanged = before.title !== after.title;
    const bodyChanged = before.bodyHash !== after.bodyHash;
    const mechanicalChanged =
      before.status !== after.status ||
      stableStringify(before.labels) !== stableStringify(after.labels) ||
      stableStringify(before.dependsOn) !== stableStringify(after.dependsOn);
    if (titleChanged || bodyChanged || mechanicalChanged) {
      changed.push({ taskId, titleChanged, bodyChanged, mechanicalChanged, beforeHash: before.recordHash, afterHash: after.recordHash });
    }
  }
  const addedTaskIds = [...currentById.keys()].filter((id) => !frozenById.has(id)).sort();
  const removedTaskIds = [...frozenById.keys()].filter((id) => !currentById.has(id)).sort();
  const state = changed.length === 0 && addedTaskIds.length === 0 && removedTaskIds.length === 0 ? "current" : "stale";
  return {
    state,
    changed: changed.sort((a, b) => (a.taskId < b.taskId ? -1 : 1)),
    addedTaskIds,
    removedTaskIds,
    frozenTasks: frozenById.size,
    currentTasks: currentById.size,
  };
}

// ── AUTHORITY-AWARE CARRIER READING (GOAL-932 / AC-1102) ────────────────────────────────────────
//
// ── THE DEFECT THIS PREVENTS ───────────────────────────────────────────────────────────────────
// The native store's read face (packages/quay-native/src/store.ts, the 2026-12-15 read-authority
// ruling) serves `status` from the merge-target ref and EVERY other field (title/labels/goal_ac/
// depends_on/body) from the working tree, marking the status provenance with `readFrom` /
// `readFromRef`. That marker is a fact about ONE FIELD, not about the row: a consumer that reads
// `readFrom: "merge-target:develop"` and then freezes 「this task row as of develop」 has silently
// attributed the working tree's body to the ref. A secondary snapshot must therefore record WHERE
// EACH FIELD CAME FROM, which is exactly what this reader makes possible and what
// `semantic/domain-history/snapshot.ts` freezes per field.
//
// ── WHY IT LIVES HERE (report layer) AND NOT IN THE DOMAIN MODULE ──────────────────────────────
// Reading the carriers needs `fs`, git plumbing (kernel `task-read-authority`) and the ONE
// frontmatter parser (kernel) plus the ONE leading-block regex (core `frontmatter-store-base`). The
// domain module is a sibling of the contract, which deliberately imports kernel leaves only; putting
// a filesystem/git reader there would either duplicate the parser (硬规则 5b) or invert that
// direction. This module is the report layer's carrier face already, so the reader is an EXTENSION
// of it — not a parallel store, and not a second provider reader (the same `tasks/*.md` bytes the
// native store reads, parsed by the same parser).
//
// ── FOUR STATES, NONE COLLAPSING (硬规则 3b) ───────────────────────────────────────────────────
//   inactive       the workspace declares NO merge target ⇒ there is no ref carrier. Not an error:
//                  it is the 「本工作区没有权威载体」 reading, and a snapshot must say so rather
//                  than call the working tree "the ref".
//   ok             the declared ref resolved and every requested id was looked up; an id MISSING
//                  from `refFiles` is `absent-on-merge-target` (stated per id, never a fallback).
//   not-evaluated  the ref was declared but could not be read (unresolvable, IO/git failure) ⇒
//                  `refFiles:null` + a reason. ⛔ NEVER filled in with the working tree.
//   (a per-file parse failure is a FOURTH reading, carried per id as `parseError`, so one broken
//    file can neither poison the batch nor masquerade as an empty one.)

/** One carrier's parse of one task file. `null` on every ABSENT field is load-bearing: a missing
 *  `depends_on` is NOT `[]`, and a missing `labels` is NOT `[]` (硬规则 6 / 缺值 ≠ 空). */
export interface CarrierTaskFields {
  status: string | null;
  title: string | null;
  labels: string[] | null;
  dependsOn: string[] | null;
  goalAc: string | null;
  body: string | null;
  bodyHash: string | null;
  /** Named parse failure for THIS file (`null` ⇔ parsed). Never silently emptied. */
  parseError: string | null;
}

export interface AuthorityCarrier {
  /** See the four states above. */
  state: "inactive" | "ok" | "not-evaluated";
  reason: string | null;
  /** The declared merge-target ref name (null ⇔ inactive / not-a-git-root). */
  ref: string | null;
  /** The ref's resolved commit. ⛔ A REF SHA IS NOT A CLOCK and NOT a content identity for the
   *  whole row — it names only the commit the REF carrier was read at. */
  refSha: string | null;
  /** The ref carrier: only ids PRESENT on the ref appear; `null` ⇔ not-evaluated. */
  refFiles: Record<string, CarrierTaskFields> | null;
  /** The working-tree carrier for the SAME ids, read from `tasks/<id>.md`. Always present. */
  worktreeFiles: Record<string, CarrierTaskFields>;
  diagnostics: string[];
}

/** Parse ONE task file's text into carrier fields. Never throws: a malformed file is a named
 *  `parseError`, because a throw here would turn one bad file into a failed whole-store reading. */
export function parseCarrierTaskText(raw: string): CarrierTaskFields {
  const empty: CarrierTaskFields = {
    status: null, title: null, labels: null, dependsOn: null, goalAc: null, body: null, bodyHash: null, parseError: null,
  };
  const m = FRONTMATTER_RE.exec(typeof raw === "string" ? raw : "");
  if (!m) return { ...empty, parseError: "missing-frontmatter-block" };
  let frontmatter: unknown;
  try {
    frontmatter = parseFrontmatterCompletely(m[1]);
  } catch (err) {
    return { ...empty, parseError: `frontmatter-unparseable: ${(err as Error)?.message ?? String(err)}` };
  }
  const fm = isPlainRecord(frontmatter) ? frontmatter : {};
  const body = m[2] ?? "";
  return {
    status: typeof fm.status === "string" ? fm.status : null,
    title: typeof fm.title === "string" ? fm.title : null,
    labels: Array.isArray(fm.labels) ? asStringArray(fm.labels) : null,
    dependsOn: frontmatterDependsOnOrNull(fm),
    goalAc: typeof fm.goal_ac === "string" ? fm.goal_ac : null,
    body,
    bodyHash: sha256Hex(body),
    parseError: null,
  };
}

function readWorktreeCarrier(tasksDir: string, taskId: string): CarrierTaskFields {
  const file = path.join(tasksDir, `${taskId}.md`);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (err) {
    return {
      status: null, title: null, labels: null, dependsOn: null, goalAc: null, body: null, bodyHash: null,
      parseError: `worktree-unreadable: ${(err as Error)?.message ?? String(err)}`,
    };
  }
  return parseCarrierTaskText(raw);
}

/**
 * Read BOTH carriers for the given ids.
 *
 * Cost: one batched ref read (`ls-tree` + one `cat-file`, content-addressed — kernel
 * `readTaskFilesAtRef`) plus ONE frontmatter read per id from the working tree. The working-tree
 * read is not redundant with the ABI rows: the ABI serves `status` FROM THE REF, so the disk status
 * exists nowhere else, and without it 「ref 与工作树对同一字段是否一致」 is unanswerable.
 *
 * `tasksDir` must be the native store's task directory (the caller knows it). A non-filesystem
 * provider has no carrier to read here — the caller passes `null` and the domain freeze records the
 * file-surface predicates as not-applicable instead of pretending they passed.
 */
export function readAuthorityCarrier(tasksDir: string, taskIds: readonly string[]): AuthorityCarrier {
  const ids = [...new Set(taskIds.map((id) => String(id)))].sort();
  const worktreeFiles: Record<string, CarrierTaskFields> = {};
  for (const id of ids) worktreeFiles[id] = readWorktreeCarrier(tasksDir, id);

  const authority = resolveReadAuthority(tasksDir);
  if (!authority.active) {
    return {
      state: "inactive",
      reason: authority.inactiveReason,
      ref: authority.ref,
      refSha: null,
      refFiles: null,
      worktreeFiles,
      diagnostics: [
        `authority:no-merge-target-declared (${authority.inactiveReason ?? "inactive"}) — the working tree is the only carrier this snapshot can name`,
      ],
    };
  }
  const batch = readTaskFilesAtRef(authority);
  if (batch.kind !== "ok") {
    return {
      state: "not-evaluated",
      reason: batch.reason,
      ref: authority.ref,
      refSha: null,
      refFiles: null,
      worktreeFiles,
      diagnostics: [
        `authority:ref-not-evaluated (${batch.reason}) — the declared merge target could not be read; ⛔ the working tree is NOT substituted for it`,
      ],
    };
  }
  const refFiles: Record<string, CarrierTaskFields> = {};
  for (const id of ids) {
    const text = batch.files.get(id);
    // Absent from the ref is an ABSENCE, not a copy of the disk row: the id simply has no ref
    // reading (a freshly filed task, not yet propagated).
    if (typeof text === "string") refFiles[id] = parseCarrierTaskText(text);
  }
  const missing = ids.filter((id) => !(id in refFiles));
  const diagnostics = [
    `authority:ref=${authority.ref}@${batch.refSha ?? "unknown-sha"} — read for ${Object.keys(refFiles).length}/${ids.length} id(s)`,
  ];
  if (missing.length > 0) {
    diagnostics.push(`authority:absent-on-merge-target=${missing.length} (${missing.slice(0, 3).join(",")}${missing.length > 3 ? ",…" : ""})`);
  }
  const unparseable = ids.filter((id) => refFiles[id]?.parseError);
  if (unparseable.length > 0) {
    diagnostics.push(`authority:ref-parse-failed=${unparseable.length} (${unparseable.slice(0, 3).join(",")}${unparseable.length > 3 ? ",…" : ""})`);
  }
  return {
    state: "ok",
    reason: null,
    ref: authority.ref,
    refSha: batch.refSha,
    refFiles,
    worktreeFiles,
    diagnostics,
  };
}
