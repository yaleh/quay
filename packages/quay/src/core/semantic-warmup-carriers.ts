// core/semantic-warmup-carriers.ts — the semantic-warmup CARRIER layer (disk shapes + readers +
// writers), extracted out of `cli/semantic-warmup.ts` so a NON-cli consumer can read the carriers
// without importing the CLI.
//
// ── WHY THIS FILE EXISTS (routine `architecture-analysis`, finding
//    `directory-cycle-src-root-report-cli-11-dirs`, runId `architecture-analysis-1797679467587`) ──
// `report/report-service.ts` needs to read what a warmup run froze (snapshot + journal) and what a
// coordinated projects run did. It used to import those readers from `cli/semantic-warmup.ts`,
// which closed an 11-directory module cycle (report → cli → "" (src root) → fan-in → … → report).
// The readers themselves never needed the CLI surface: they are fs/path over
// `.quay/semantic-cache/warmup*/<runId>/`. Moving them to this leaf (a layer BELOW both `cli/` and
// `report/`) lets each consumer import the single definition without pointing at the other
// (硬规则 5b: one definition, not a copy).
//
// ── WHAT LIVES HERE, AND WHAT DOES NOT ─────────────────────────────────────────────────────────
// HERE: the on-disk document shapes (run / snapshot / projects-run), the path helpers, and the
// read/write/fold functions over them. ⛔ No planning, no model calls, no CLI verbs, no config
// parsing — a caller of this module cannot trigger work, only read or persist state.
// NOT HERE: `cli/semantic-warmup.ts` keeps the planner, the drain loop, the lifecycle verbs and the
// manifest canonicalizer; it re-exports everything below so its existing import surface (tests,
// `plugin/scripts/*`) is unchanged.
//
// ── READERS ARE TRI-STATE, NEVER BOOLEAN (硬规则 3/3b) ─────────────────────────────────────────
// Every `read*` returns `{ <doc>: null, present, error }` so 「absent」, 「present but unreadable」
// and 「present and readable」 stay three distinct readings; a caller that treated a missing file as
// an empty document would silently report 「nothing was frozen」.

import fs from "node:fs";
import path from "node:path";
import { writeJsonAtomic } from "../kernel/write-json-atomic.ts";
import type { WarmupTarget } from "../semantic/task-semantic-service.ts";
import type { SemanticJobProvenance } from "./profile-roles.ts";

// ── names, carriers ───────────────────────────────────────────────────────────────────────────
export const SEMANTIC_WARMUP_RUN_SCHEMA = "quay-semantic-warmup-run/v1";
export const SEMANTIC_WARMUP_SNAPSHOT_SCHEMA = "quay-semantic-warmup-snapshot/v1";
export const SEMANTIC_WARMUP_DIR_REL = path.join(".quay", "semantic-cache", "warmup");

// ── types ─────────────────────────────────────────────────────────────────────────────────────
export interface WarmupContract {
  servedModel: string;
  extractionContract: string;
  promptSchema: string;
  canonicalizationVersion: string;
}

export interface WarmupSnapshotCounts {
  tasks: number;
  tasksWithoutShape: number;
  sections: number;
  eligible: number;
  hit: number;
  miss: number;
  dangling: number;
  deferred: number;
  tombstoned: number;
  /** Sections a PREVIOUS manifest already completed (the routine's second witness). */
  completedFromManifest: number;
}

export interface WarmupSnapshotDocument {
  schema: typeof SEMANTIC_WARMUP_SNAPSHOT_SCHEMA;
  runId: string;
  root: string;
  workspaceScope: string;
  frozenAt: string;
  contract: WarmupContract;
  /** The run's priority order: task `updatedAt` newest-first, then aging, then identity. */
  order: string[];
  targets: WarmupTarget[];
  counts: WarmupSnapshotCounts;
  snapshotSource: string;
}

export interface WarmupRunConfig {
  batchSize: number;
  maxConcurrency: number;
  callTimeoutMs: number;
  roundWallMs: number;
  maxAttempts: number;
}

export interface WarmupUsage {
  turns: number | null;
  durationMs: number | null;
  costUsd: number | null;
  notes: string[];
}

export interface WarmupRoundSummary {
  index: number;
  startedAt: string;
  endedAt: string;
  wallMs: number;
  /** Batch calls + single-section retry calls this round. */
  calls: number;
  completed: number;
  /** Attempts that ended failed THIS round (retryable or permanent). */
  failed: number;
  /** Selected sections this round did not attempt (wall bound / lifecycle stop), each named. */
  deferred: number;
  singlyRetried: number;
  usage: WarmupUsage;
}

export interface WarmupRunnerRecord {
  pid: number | null;
  argv: string[] | null;
  startedAt: string | null;
  error: string | null;
}

export interface WarmupRunDocument {
  schema: typeof SEMANTIC_WARMUP_RUN_SCHEMA;
  runId: string;
  root: string;
  createdAt: string;
  updatedAt: string;
  /** running | paused | completed | failed | cancelled — five distinct readings. */
  state: "running" | "paused" | "completed" | "failed" | "cancelled";
  terminalReason: string | null;
  config: WarmupRunConfig;
  contract: WarmupContract;
  /**
   * WHICH JOB this drain is and WHICH role/model it spends its calls as (GOAL-923 S2).
   *
   * `null` ⇔ no drain has recorded it yet (a run created but never drained, or one written before
   * the field existed). ⛔ It is NOT 「the default role」: the value is written from the ARGV a call
   * really ran with, so a run that spent calls always carries it, and a run that could not resolve
   * its role records the named `LAUNCHER_UNRESOLVED` reason instead of a fabricated triple.
   */
  provenance: SemanticJobProvenance | null;
  /** The identity the last started batch stopped after (the frozen order's cursor). */
  cursor: string | null;
  rounds: WarmupRoundSummary[];
  totals: { calls: number; completed: number; failed: number; deferred: number };
  usage: WarmupUsage;
  runner: WarmupRunnerRecord;
  /** The journal's record count at the last round boundary; lets a reader see the ledger advancing
   *  without folding it. */
  journalRecords: number;
}

export interface WarmupRunRead {
  run: WarmupRunDocument | null;
  present: boolean;
  /** Non-null ⇔ the file exists but is not a readable run document (⛔ not 「absent」). */
  error: string | null;
}

// ── journal ───────────────────────────────────────────────────────────────────────────────────
export type WarmupJournalRecord =
  | { t: "attempt-start"; identity: string; kind: "batch" | "single"; callId: string; at: string }
  | { t: "attempt-end"; identity: string; callId: string; outcome: "completed" | "failed"; reason: string | null; objectId: string | null; at: string }
  | { t: "batch"; callId: string; kind: "batch" | "single"; items: string[]; ok: boolean; reason: string | null; at: string; provenance: SemanticJobProvenance | null }
  | { t: "deferred"; identities: string[]; reason: string; at: string }
  | { t: "lifecycle"; state: string; reason: string | null; at: string };

export interface WarmupJournalFold {
  records: number;
  attemptsByIdentity: Map<string, number>;
  completed: Set<string>;
  /** identities whose attempts are exhausted and that never completed. */
  failedFinal: Map<string, string>;
  /** Last attempt-end failure reason per identity (a retryable failure still carries it). */
  lastFailure: Map<string, string>;
  interrupted: string[];
  deferred: Map<string, string>;
  /** Every completed model call (batch + single-section retry) — one `batch` record each. */
  batches: number;
  batchCalls: number;
  singleCalls: number;
  callIds: string[];
  /** The provenance of the LAST `batch` record that carried one (`null` ⇔ no call recorded it —
   *  ⛔ not 「the default role」). Read off the ledger, so 「what job did this run spend calls as」
   *  is answerable from the journal alone, without trusting `run.json`. */
  provenance: SemanticJobProvenance | null;
}

export function warmupRunDir(root: string, runId: string): string {
  return path.join(root, SEMANTIC_WARMUP_DIR_REL, runId);
}
export function warmupRunFile(root: string, runId: string): string {
  return path.join(warmupRunDir(root, runId), "run.json");
}
export function warmupSnapshotFile(root: string, runId: string): string {
  return path.join(warmupRunDir(root, runId), "snapshot.json");
}
export function warmupJournalFile(root: string, runId: string): string {
  return path.join(warmupRunDir(root, runId), "journal.jsonl");
}

/** Snapshot/run documents are rewritten at a phase boundary, so a torn file must never be
 *  observable — they go through the kernel's ONE atomic JSON write (hard rule 5b; finding
 *  `semantic-dedup-scan|packages-writejsonatomic-x3`). Re-exported, not re-implemented: this
 *  module's import surface (and `cli/semantic-warmup.ts`'s `export *`) stays unchanged, while the
 *  body — including the temp-file cleanup on failure — has exactly one home. */
export { writeJsonAtomic };

export function appendWarmupJournal(root: string, runId: string, record: WarmupJournalRecord): void {
  const file = warmupJournalFile(root, runId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
}

/** Fold the append-only journal into the resume witness. An unparseable line is COUNTED (it is a
 *  torn write, not 「no record」) and skipped; everything it may have carried is then honestly
 *  un-proven, and the caller re-attempts those identities (never skips them). */
export function foldWarmupJournal(root: string, runId: string): WarmupJournalFold {
  const fold: WarmupJournalFold = {
    records: 0,
    attemptsByIdentity: new Map(),
    completed: new Set(),
    failedFinal: new Map(),
    lastFailure: new Map(),
    interrupted: [],
    deferred: new Map(),
    batches: 0,
    batchCalls: 0,
    singleCalls: 0,
    callIds: [],
    provenance: null,
  };
  const file = warmupJournalFile(root, runId);
  let raw = "";
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return fold;
  }
  const open = new Map<string, number>();
  for (const line of raw.split("\n")) {
    const text = line.trim();
    if (text === "") continue;
    let rec: WarmupJournalRecord;
    try {
      rec = JSON.parse(text) as WarmupJournalRecord;
    } catch {
      fold.records += 1;
      continue;
    }
    fold.records += 1;
    if (rec.t === "attempt-start") {
      fold.attemptsByIdentity.set(rec.identity, (fold.attemptsByIdentity.get(rec.identity) ?? 0) + 1);
      open.set(rec.identity, (open.get(rec.identity) ?? 0) + 1);
    } else if (rec.t === "attempt-end") {
      open.set(rec.identity, Math.max(0, (open.get(rec.identity) ?? 0) - 1));
      if (rec.outcome === "completed") {
        fold.completed.add(rec.identity);
        fold.failedFinal.delete(rec.identity);
        fold.lastFailure.delete(rec.identity);
      } else {
        fold.lastFailure.set(rec.identity, rec.reason ?? "FAILED");
      }
    } else if (rec.t === "batch") {
      fold.batches += 1;
      if (rec.kind === "single") fold.singleCalls += 1;
      else fold.batchCalls += 1;
      fold.callIds.push(rec.callId);
      // A record written before this field existed carries `undefined` — keep the LAST recorded
      // triple rather than letting an older line erase a newer reading.
      if (rec.provenance) fold.provenance = rec.provenance;
    } else if (rec.t === "deferred") {
      for (const id of rec.identities) fold.deferred.set(id, rec.reason);
    }
  }
  for (const [identity, count] of open) {
    // An open attempt on a section that was LATER cached is a historical crash record, not work
    // left in limbo: the section is settled, so it is not reported as interrupted. ⛔ Only a
    // section that is still owed work AND has an attempt that never ended is `interrupted`.
    if (count > 0 && !fold.completed.has(identity)) fold.interrupted.push(identity);
  }
  return fold;
}

// ── run / snapshot carriers ───────────────────────────────────────────────────────────────────
function isRunDocument(value: unknown): value is WarmupRunDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const rec = value as Record<string, unknown>;
  return rec.schema === SEMANTIC_WARMUP_RUN_SCHEMA && typeof rec.runId === "string" && typeof rec.state === "string";
}

export function readWarmupRun(root: string, runId: string): WarmupRunRead {
  const file = warmupRunFile(root, runId);
  if (!fs.existsSync(file)) return { run: null, present: false, error: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { run: null, present: true, error: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { run: null, present: true, error: `unparseable JSON: ${(e as Error).message}` };
  }
  if (!isRunDocument(parsed)) return { run: null, present: true, error: `not a ${SEMANTIC_WARMUP_RUN_SCHEMA} document` };
  return { run: parsed, present: true, error: null };
}

export function writeWarmupRun(root: string, run: WarmupRunDocument): void {
  writeJsonAtomic(warmupRunFile(root, run.runId), run);
}

/** Read-modify-write on the run head. Every caller re-reads first, so a lifecycle command from
 *  ANOTHER process (`pause` / `cancel`) is never overwritten by a stale in-memory copy. */
export function mutateWarmupRun(root: string, runId: string, fn: (run: WarmupRunDocument) => void, now: () => Date = () => new Date()): WarmupRunDocument | null {
  const read = readWarmupRun(root, runId);
  if (!read.run) return null;
  fn(read.run);
  read.run.updatedAt = now().toISOString();
  writeWarmupRun(root, read.run);
  return read.run;
}

export function readWarmupSnapshot(root: string, runId: string): { snapshot: WarmupSnapshotDocument | null; present: boolean; error: string | null } {
  const file = warmupSnapshotFile(root, runId);
  if (!fs.existsSync(file)) return { snapshot: null, present: false, error: null };
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as WarmupSnapshotDocument;
    if (!parsed || parsed.schema !== SEMANTIC_WARMUP_SNAPSHOT_SCHEMA || !Array.isArray(parsed.targets) || !Array.isArray(parsed.order)) {
      return { snapshot: null, present: true, error: `not a ${SEMANTIC_WARMUP_SNAPSHOT_SCHEMA} document` };
    }
    return { snapshot: parsed, present: true, error: null };
  } catch (e) {
    return { snapshot: null, present: true, error: `unreadable: ${(e as Error).message}` };
  }
}

export function listWarmupRunIds(root: string): string[] {
  const dir = path.join(root, SEMANTIC_WARMUP_DIR_REL);
  try {
    return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, "run.json"))).sort();
  } catch {
    return [];
  }
}

// ── the host-level (multi-workspace) run carrier ─────────────────────────────────────────────
export const SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA = "quay-semantic-warmup-projects-run/v1";
export const SEMANTIC_WARMUP_PROJECTS_DIR_REL = path.join(".quay", "semantic-cache", "warmup-projects");

/** One coordinated-manifest row excluded during canonicalization (a workspace that cannot be run).
 *  Declared here because `ProjectsRunDocument` carries the canonical manifest's exclusions. */
export interface ProjectsManifestExclusion {
  index: number;
  name: string;
  rootGiven: string;
  reason: string;
}

export interface ProjectsNotEvaluatedRow {
  index: number;
  name: string;
  rootGiven: string;
  code: "unreadable-root" | "not-a-directory" | "no-workspace-config" | "unreadable-workspace-config" | "invalid-workspace-config" | "unreadable-task-store";
  reason: string;
}

export interface ProjectsRefusal {
  code: "duplicate-realpath" | "duplicate-name" | "unusable-manifest";
  reason: string;
  entries: number[];
  roots: string[];
}

export interface ProjectsRunWorkspace {
  index: number;
  name: string;
  rootGiven: string;
  root: string;
  realRoot: string;
  symlinked: boolean;
  servedModel: string;
  requestedConcurrency: number;
  effectiveConcurrency: number;
  ceiling: number;
  warmupRunId: string | null;
  state: "pending" | "running" | "completed" | "incomplete" | "failed" | "cancelled" | "not-evaluated" | "root-retargeted";
  reason: string | null;
  launcher: { role: string | null; model: string | null; launcher: string | null; error: string | null };
  snapshot: { tasks: number; sections: number; eligible: number; workspaceScope: string; frozenAt: string } | null;
  /** Post-run reading: how many frozen-eligible sections remain. null = NOT MEASURED (never 0). */
  remainingEligible: number | null;
  progress: { calls: number; completed: number; total: number; failed: number; deferred: number; coverageComplete: boolean } | null;
  startedAt: string | null;
  endedAt: string | null;
}

export interface ProjectsRunReadings {
  peakGlobalInFlight: number;
  peakPerWorkspace: Record<string, number>;
  admissions: number;
  maxWaitAdmissions: number;
  globalMaxConcurrency: number;
  workspaceMaxConcurrency: number;
}

export interface ProjectsRunDocument {
  schema: typeof SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA;
  runId: string;
  hostRoot: string;
  manifestPath: string;
  createdAt: string;
  updatedAt: string;
  state: "running" | "paused" | "completed" | "failed" | "cancelled";
  terminalReason: string | null;
  config: {
    globalMaxConcurrency: number;
    workspaceMaxConcurrency: number;
    batchSize: number;
    maxRounds: number | null;
    callBudget: number | null;
  };
  workspaces: ProjectsRunWorkspace[];
  notEvaluated: ProjectsNotEvaluatedRow[];
  excluded: ProjectsManifestExclusion[];
  refusals: ProjectsRefusal[];
  readings: ProjectsRunReadings;
  verdict: { complete: string[]; incomplete: string[]; failed: string[]; notEvaluated: string[] } | null;
  summary: string | null;
  runner: WarmupRunnerRecord;
  journalRecords: number;
}

export type ProjectsJournalRecord =
  | { t: "workspace-start"; name: string; warmupRunId: string | null; at: string }
  | { t: "workspace-end"; name: string; state: string; calls: number; completed: number; at: string }
  | { t: "workspace-error"; name: string; reason: string; at: string }
  | { t: "lifecycle"; state: string; reason: string | null; at: string }
  | { t: "run-end"; state: string; terminalReason: string | null; at: string };

export function projectsRunDir(hostRoot: string, runId: string): string {
  return path.join(hostRoot, SEMANTIC_WARMUP_PROJECTS_DIR_REL, runId);
}
export function projectsRunFile(hostRoot: string, runId: string): string {
  return path.join(projectsRunDir(hostRoot, runId), "run.json");
}
export function projectsJournalFile(hostRoot: string, runId: string): string {
  return path.join(projectsRunDir(hostRoot, runId), "journal.jsonl");
}

export interface ProjectsRunRead {
  run: ProjectsRunDocument | null;
  present: boolean;
  error: string | null;
}

export function readProjectsRun(hostRoot: string, runId: string): ProjectsRunRead {
  const file = projectsRunFile(hostRoot, runId);
  if (!fs.existsSync(file)) return { run: null, present: false, error: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { run: null, present: true, error: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { run: null, present: true, error: `unparseable JSON: ${(e as Error).message}` };
  }
  const rec = parsed as Record<string, unknown> | null;
  if (!rec || typeof rec !== "object" || rec["schema"] !== SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA || typeof rec["runId"] !== "string") {
    return { run: null, present: true, error: `not a ${SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA} document` };
  }
  return { run: parsed as ProjectsRunDocument, present: true, error: null };
}

export function writeProjectsRun(hostRoot: string, run: ProjectsRunDocument): void {
  writeJsonAtomic(projectsRunFile(hostRoot, run.runId), run);
}

export function appendProjectsJournal(hostRoot: string, runId: string, record: ProjectsJournalRecord): void {
  const file = projectsJournalFile(hostRoot, runId);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
}

/** Read-modify-write on the host run head: every caller re-reads first, so a lifecycle command from
 *  ANOTHER process (`pause` / `cancel`) is never overwritten by a stale in-memory copy. */
export function mutateProjectsRun(
  hostRoot: string,
  runId: string,
  fn: (run: ProjectsRunDocument) => void,
  now: () => Date = () => new Date(),
): ProjectsRunDocument | null {
  const read = readProjectsRun(hostRoot, runId);
  if (!read.run) return null;
  fn(read.run);
  read.run.updatedAt = now().toISOString();
  writeProjectsRun(hostRoot, read.run);
  return read.run;
}

export function listProjectsRunIds(hostRoot: string): string[] {
  const dir = path.join(hostRoot, SEMANTIC_WARMUP_PROJECTS_DIR_REL);
  try {
    return fs.readdirSync(dir).filter((name) => fs.existsSync(path.join(dir, name, "run.json"))).sort();
  } catch {
    return [];
  }
}
