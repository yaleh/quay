// cli/semantic-warmup.ts — the operator-controlled CONTINUOUS warmup drain for ONE workspace
// (task gap-quay-semantic-warmup-continuous-drain, GOAL-920).
//
// ── WHAT PROBLEM THIS ANSWERS ──────────────────────────────────────────────────────────────────
// The `task-semantic` routine (plugin/scripts/task-semantic-routine.ts) already scans the whole
// store and extracts its dirty sections, but it is a PERIODIC routine: its interval floor is 60
// minutes and one round attempts at most `max_sections` (default 12). On a cold cache that means a
// cold start drains 12 sections an hour — the backlog is measured in thousands. This module is the
// explicit, operator-started run that DRAINS the frozen initial set to completion: bounded rounds,
// each round starting the next one IMMEDIATELY (no interval wait), with batch requests, durable
// progress and resumability.
//
// ── THE SHAPE OF A RUN (three carriers under `.quay/semantic-cache/warmup/<runId>/`) ────────────
//   snapshot.json  the FROZEN inputs, written once at `start`: every eligible section's identity,
//                  fingerprint, priority key and canonical text. ⛔ A task edited after the snapshot
//                  is a DIFFERENT semantic input, so it belongs to a subsequent drain — the run
//                  never mutates its own frozen input (a resumed run reproduces its original ask).
//   run.json       the run's small mutable head: lifecycle state, bounds, counters, round summaries,
//                  runner pid. Rewritten atomically (`temp + rename`).
//   journal.jsonl  APPEND-ONLY attempt ledger: `attempt-start` is written BEFORE the model call and
//                  `attempt-end` AFTER the response, so a crash leaves the honest shape 「this
//                  attempt began and never ended」. It is also the resume witness: the completed set
//                  is read back from it, so a resumed run spends ZERO calls on what it finished.
//
// ── THE FOUR STATES THAT MUST NOT COLLAPSE (硬规则 3b) ──────────────────────────────────────────
//   state        running | paused | completed | failed | cancelled — never rendered as one boolean.
//   terminalReason
//                `snapshot-drained` (every frozen target settled) | `no-progress` (three consecutive
//                rounds settled nothing) | `round-limit` | `snapshot-unreadable` | `cancelled`.
//   coverage.complete
//                true ONLY when the run completed AND every frozen target has a cached object.
//                A partial/failed/cancelled run is EXPLICITLY incomplete — it never claims full
//                semantic coverage.
//   attempt      a started-but-unended attempt is `interrupted`, not 「failed」 and not 「absent」.
//
// ── WHY THE MODEL CALL IS A SEAM, NOT AN IMPORT ────────────────────────────────────────────────
// `packages/**` must not import `plugin/**` (the import-graph reverse-edge ratchet — see
// report/report-model-call.ts's header for the same boundary). The production caller is the plugin
// runner (`task-semantic-routine.ts --warmup-drain <runId>`), which owns `launchArgv` +
// `spawnModelCall` and passes the real `callFn`; this module owns everything else, and tests drive
// the whole drain through a replay `callFn` with zero spawns.
//
// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
//   quay semantic warmup plan   [--root <path>] [--batch-size N] [--served-model <m>] [--json]
//   quay semantic warmup start  [--root <path>] [--batch-size N] [--max-concurrency N]
//                               [--served-model <m>] [--json]
//   quay semantic warmup status <runId> [--root <path>] [--json]
//   quay semantic warmup pause  <runId> [--root <path>] [--json]
//   quay semantic warmup resume <runId> [--root <path>] [--json] [--detach]
//   quay semantic warmup cancel <runId> [--root <path>] [--reason <text>] [--json]
//
// Exit codes: 0 = an evaluated reading; 1 = a refused/failed operation (cancelled-resume refusal,
// unresolved runner, store read failure); 2 = usage error; 3 = not-evaluated (no such run).

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import type { CliCtx } from "./context.ts";
import { resolvePluginScriptExec } from "../core/plugin-root.ts";
import {
  CANONICALIZATION_VERSION,
  EXTRACTION_CONTRACT_VERSION,
} from "../semantic/section-contract.ts";
import { MODEL_NAMESPACE_UNASSIGNED, type TaskLike } from "../semantic/semantic-fingerprint.ts";
import {
  applyExtraction,
  batchSectionId,
  buildBatchExtractionPrompt,
  parseBatchExtractionAnswer,
  readBacklog,
  selectWarmupTargets,
  TASK_SEMANTIC_PROMPT_SCHEMA,
  type ScanCounts,
  type WarmupTarget,
} from "../semantic/task-semantic-service.ts";
import { createSemanticStore } from "../semantic/semantic-store.ts";

// ── names, carriers, defaults ───────────────────────────────────────────────────────────────────
export const SEMANTIC_WARMUP_RUN_SCHEMA = "quay-semantic-warmup-run/v1";
export const SEMANTIC_WARMUP_SNAPSHOT_SCHEMA = "quay-semantic-warmup-snapshot/v1";
export const SEMANTIC_WARMUP_DIR_REL = path.join(".quay", "semantic-cache", "warmup");

/** The batch size the benchmark supports and the task's plan fixes as the initial default: one
 *  request carries up to 10 sections. ⛔ Not a rate policy — the leftover work is the next batch. */
export const DEFAULT_WARMUP_BATCH_SIZE = 10;

/** How many batch calls one round may keep in flight. Read from the run declaration at `start`
 *  (AC5 passes 8 explicitly); it is a per-round cost bound, not a host-capability read. */
export const DEFAULT_WARMUP_MAX_CONCURRENCY = 4;

/** One batch call's own wall bound. A hung call must not hold the round forever. */
export const WARMUP_CALL_TIMEOUT_MS = 120_000;

/** One round's wall bound. A round that hits it DEFERS the batches it did not start (named) and
 *  the next round starts immediately; the run as a whole is not bounded by it. */
export const WARMUP_ROUND_WALL_MS = 600_000;

/** Attempts per section: one batch attempt + one single-section retry. Retrying is bounded by
 *  attempt COUNT, never by time (no window, no backoff loop). */
export const DEFAULT_WARMUP_MAX_ATTEMPTS = 2;

/** A runaway guard on the round loop (a round is minutes; 1000 rounds is days of work). */
export const DEFAULT_WARMUP_MAX_ROUNDS = 1000;

/** Consecutive rounds that settle nothing ⇒ a NAMED terminal (`no-progress`), never a silent spin. */
export const WARMUP_IDLE_ROUND_LIMIT = 3;

/** The plugin runner: the drain process that owns the launcher (`packages/**` must not import
 *  `plugin/**`; the boundary is a PROCESS, exactly as report-model-call.ts does it). */
export const SEMANTIC_WARMUP_RUNNER_SCRIPT = "scripts/task-semantic-routine.ts";

export const WARMUP_VERBS = ["plan", "start", "status", "pause", "resume", "cancel"] as const;
export type WarmupVerb = (typeof WARMUP_VERBS)[number];

// ── types ──────────────────────────────────────────────────────────────────────────────────────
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
  | { t: "batch"; callId: string; kind: "batch" | "single"; items: string[]; ok: boolean; reason: string | null; at: string }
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

function writeJsonAtomic(file: string, value: unknown): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Math.random().toString(36).slice(2, 10)}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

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

// ── the plan / snapshot builder (ZERO model calls) ────────────────────────────────────────────
export interface WarmupPlanOptions {
  root: string;
  tasks: readonly TaskLike[];
  servedModel?: string;
  batchSize?: number;
  now?: () => Date;
  /** Where the task list came from (a Provider id, or the fixture's own label). */
  snapshotSource?: string;
}

export interface WarmupPlanDocument {
  command: "semantic warmup plan";
  schema: "quay-semantic-warmup-plan/v1";
  generatedAt: string;
  root: string;
  workspaceScope: string;
  contract: WarmupContract;
  counts: WarmupSnapshotCounts;
  batchSize: number;
  /** ceil(eligible / batchSize) — the MINIMUM number of model calls a fresh drain spends. */
  estimatedCalls: number;
  /** The frozen order's head, so 「what would be processed first」 is a reading, not a claim. */
  orderPreview: Array<{ identity: string; taskId: string; slot: string; occurrence: number; taskUpdatedAt: number | null }>;
  evaluated: boolean;
  reason: string | null;
}

function scanCountsOf(scan: ScanCounts, eligible: number): WarmupSnapshotCounts {
  return {
    tasks: scan.tasks,
    tasksWithoutShape: scan.tasksWithoutShape,
    sections: scan.sections,
    eligible,
    hit: scan.hit,
    miss: scan.miss,
    dangling: scan.dangling,
    deferred: scan.deferred,
    tombstoned: scan.tombstoned,
    completedFromManifest: scan.completedFromManifest,
  };
}

export function planWarmup(opts: WarmupPlanOptions): WarmupPlanDocument {
  const now = opts.now ?? (() => new Date());
  const contract: WarmupContract = {
    servedModel: opts.servedModel ?? MODEL_NAMESPACE_UNASSIGNED,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
  const store = createSemanticStore({ root: opts.root, now });
  const backlog = readBacklog(opts.root);
  const targets = selectWarmupTargets({
    root: opts.root,
    tasks: opts.tasks,
    store,
    backlog: backlog.error ? null : backlog.state,
    servedModel: contract.servedModel,
    extractionContract: contract.extractionContract,
    promptSchema: contract.promptSchema,
    now,
  });
  const batchSize = Math.max(1, Math.trunc(opts.batchSize ?? DEFAULT_WARMUP_BATCH_SIZE));
  // A Provider that returns tasks but NO bodies makes every task read missing-shape: that is a
  // READ FAILURE, not an empty backlog (see report-plan.ts's identical arm).
  const bodiesMissing = opts.tasks.length > 0 && opts.tasks.every((t) => typeof t.body !== "string" || t.body.trim() === "");
  return {
    command: "semantic warmup plan",
    schema: "quay-semantic-warmup-plan/v1",
    generatedAt: now().toISOString(),
    root: opts.root,
    workspaceScope: targets.scope,
    contract,
    counts: scanCountsOf(targets.scanned, targets.targets.length),
    batchSize,
    estimatedCalls: Math.ceil(targets.targets.length / batchSize),
    orderPreview: targets.targets.slice(0, 20).map((t) => ({
      identity: t.identity,
      taskId: t.taskId,
      slot: t.slot,
      occurrence: t.occurrence,
      taskUpdatedAt: t.taskUpdatedAt,
    })),
    evaluated: !bodiesMissing,
    reason: bodiesMissing ? `the Provider returned ${opts.tasks.length} task(s) with no body text — every task would read missing-shape, which is a READ FAILURE, not an empty drain` : null,
  };
}

// ── create the frozen run ────────────────────────────────────────────────────────────────────
export interface CreateWarmupRunOptions extends WarmupPlanOptions {
  batchSize?: number;
  maxConcurrency?: number;
  callTimeoutMs?: number;
  roundWallMs?: number;
  maxAttempts?: number;
  runId?: string;
}

export interface CreatedWarmupRun {
  runId: string;
  run: WarmupRunDocument;
  snapshot: WarmupSnapshotDocument;
}

export function createWarmupRun(opts: CreateWarmupRunOptions): CreatedWarmupRun {
  const now = opts.now ?? (() => new Date());
  const createdAt = now().toISOString();
  const runId = opts.runId ?? `wsw-${now().getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  const contract: WarmupContract = {
    servedModel: opts.servedModel ?? MODEL_NAMESPACE_UNASSIGNED,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
    canonicalizationVersion: CANONICALIZATION_VERSION,
  };
  const store = createSemanticStore({ root: opts.root, now });
  const backlog = readBacklog(opts.root);
  const targets = selectWarmupTargets({
    root: opts.root,
    tasks: opts.tasks,
    store,
    backlog: backlog.error ? null : backlog.state,
    servedModel: contract.servedModel,
    extractionContract: contract.extractionContract,
    promptSchema: contract.promptSchema,
    now,
  });
  const batchSize = Math.max(1, Math.trunc(opts.batchSize ?? DEFAULT_WARMUP_BATCH_SIZE));
  const snapshot: WarmupSnapshotDocument = {
    schema: SEMANTIC_WARMUP_SNAPSHOT_SCHEMA,
    runId,
    root: opts.root,
    workspaceScope: targets.scope,
    frozenAt: createdAt,
    contract,
    order: targets.order,
    targets: targets.targets,
    counts: scanCountsOf(targets.scanned, targets.targets.length),
    snapshotSource: opts.snapshotSource ?? "provider",
  };
  const run: WarmupRunDocument = {
    schema: SEMANTIC_WARMUP_RUN_SCHEMA,
    runId,
    root: opts.root,
    createdAt,
    updatedAt: createdAt,
    state: "running",
    terminalReason: null,
    config: {
      batchSize,
      maxConcurrency: Math.max(1, Math.trunc(opts.maxConcurrency ?? DEFAULT_WARMUP_MAX_CONCURRENCY)),
      callTimeoutMs: Math.max(1_000, Math.trunc(opts.callTimeoutMs ?? WARMUP_CALL_TIMEOUT_MS)),
      roundWallMs: Math.max(1_000, Math.trunc(opts.roundWallMs ?? WARMUP_ROUND_WALL_MS)),
      maxAttempts: Math.max(1, Math.trunc(opts.maxAttempts ?? DEFAULT_WARMUP_MAX_ATTEMPTS)),
    },
    contract,
    cursor: null,
    rounds: [],
    totals: { calls: 0, completed: 0, failed: 0, deferred: 0 },
    usage: { turns: null, durationMs: null, costUsd: null, notes: [] },
    runner: { pid: null, argv: null, startedAt: null, error: null },
    journalRecords: 0,
  };
  fs.mkdirSync(warmupRunDir(opts.root, runId), { recursive: true });
  writeJsonAtomic(warmupSnapshotFile(opts.root, runId), snapshot);
  writeWarmupRun(opts.root, run);
  // The journal starts EMPTY — an operator reading a fresh run must not see a previous run's lines.
  fs.writeFileSync(warmupJournalFile(opts.root, runId), "", "utf8");
  return { runId, run, snapshot };
}

// ── the call seam ────────────────────────────────────────────────────────────────────────────
export interface WarmupCallUsage {
  turns: number | null;
  durationMs: number | null;
  costUsd: number | null;
}
export interface WarmupCallResult {
  /** `body` is the MODEL'S TEXT answer (not the launcher's stream) when ok. */
  ok: boolean;
  body: string | null;
  reason: string | null;
  status: number | null;
  usage: WarmupCallUsage;
  argv?: string[] | null;
  wallMs?: number | null;
}
export type WarmupCallFn = (prompt: string, ctx: { root: string; timeoutMs: number; runId: string; items: number }) => Promise<WarmupCallResult>;

export interface RunWarmupDrainOptions {
  callFn: WarmupCallFn;
  now?: () => Date;
  /** Test seam: bound the number of rounds this invocation runs (the run stays `running`, i.e. it
   *  reads as an interruption and a later `resume` continues it). */
  maxRounds?: number;
  /** Test seam: a store already opened by the caller. */
  store?: ReturnType<typeof createSemanticStore>;
  /** Recorded in `run.json` so `status` can name the process that is draining. */
  runnerArgv?: string[] | null;
  /** Stop checking between batches (SIGTERM handler in the runner). */
  signal?: AbortSignal;
  onRound?: (summary: WarmupRoundSummary) => void;
}

export interface WarmupDrainOutcome {
  evaluated: boolean;
  state: "running" | "paused" | "completed" | "failed" | "cancelled" | "missing" | "unreadable";
  terminalReason: string | null;
  roundsRun: number;
  reason: string | null;
  run: WarmupRunDocument | null;
}

function addUsage(target: WarmupUsage, add: WarmupCallUsage): void {
  const sum = (a: number | null, b: number | null): number | null => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  target.turns = sum(target.turns, add.turns);
  target.durationMs = sum(target.durationMs, add.durationMs);
  target.costUsd = sum(target.costUsd, add.costUsd);
}

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** The next batch window in the FROZEN order: start AFTER the cursor, wrap, skip settled, take at
 *  most `batchSize × maxConcurrency` identities. Because the cursor advances and the order is
 *  frozen, every remaining identity is reached within ceil(remaining / windowSize) rounds — this is
 *  the aging guarantee for OLD sections even though the order is newest-first. */
export function pickWarmupBatch(order: readonly string[], remaining: ReadonlySet<string>, cursor: string | null, batchSize: number, maxConcurrency: number): string[] {
  const n = order.length;
  if (n === 0) return [];
  const cursorIndex = cursor === null ? -1 : order.indexOf(cursor);
  const start = cursorIndex >= 0 ? (cursorIndex + 1) % n : 0;
  const limit = Math.max(1, batchSize) * Math.max(1, maxConcurrency);
  const picked: string[] = [];
  for (let i = 0; i < n && picked.length < limit; i += 1) {
    const identity = order[(start + i) % n];
    if (remaining.has(identity)) picked.push(identity);
  }
  return picked;
}

function chunk<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
}

/**
 * Drain a frozen run to a NAMED terminal, or stop at a lifecycle change.
 *
 * ⛔ NO SLEEP, NO INTERVAL: a round that ends (drained its window or hit the round wall) is followed
 * immediately by the next round. The only things that stop the loop are the named terminals and an
 * external `pause` / `cancel` (read from `run.json` between batches — the lifecycle commands of
 * another process are the stop channel).
 */
export async function runWarmupDrain(root: string, runId: string, opts: RunWarmupDrainOptions): Promise<WarmupDrainOutcome> {
  const now = opts.now ?? (() => new Date());
  const read = readWarmupRun(root, runId);
  if (!read.present) return { evaluated: false, state: "missing", terminalReason: null, roundsRun: 0, reason: `no warmup run '${runId}' under ${path.join(root, SEMANTIC_WARMUP_DIR_REL)}`, run: null };
  if (read.error || !read.run) return { evaluated: false, state: "unreadable", terminalReason: null, roundsRun: 0, reason: read.error, run: null };
  if (read.run.state === "cancelled") return { evaluated: true, state: "cancelled", terminalReason: read.run.terminalReason, roundsRun: 0, reason: "a cancelled run cannot be resumed under its old runId", run: read.run };
  if (read.run.state === "completed") return { evaluated: true, state: "completed", terminalReason: read.run.terminalReason, roundsRun: 0, reason: "the run already reached its terminal", run: read.run };
  if (read.run.state === "failed") return { evaluated: true, state: "failed", terminalReason: read.run.terminalReason, roundsRun: 0, reason: read.run.terminalReason, run: read.run };
  if (read.run.state === "paused") return { evaluated: true, state: "paused", terminalReason: read.run.terminalReason, roundsRun: 0, reason: "the run is paused — `semantic warmup resume <runId>` continues it", run: read.run };

  const snapRead = readWarmupSnapshot(root, runId);
  if (!snapRead.snapshot) {
    const reason = `snapshot carrier unreadable — ${snapRead.error ?? "absent"}`;
    const failed = mutateWarmupRun(root, runId, (r) => { r.state = "failed"; r.terminalReason = "snapshot-unreadable"; }, now);
    return { evaluated: false, state: "failed", terminalReason: "snapshot-unreadable", roundsRun: 0, reason, run: failed };
  }
  const snapshot = snapRead.snapshot;

  // ── the single-drain guard: a LIVE runner for this run is a refusal, reported by name ────────
  const priorPid = read.run.runner?.pid ?? null;
  if (priorPid !== null && priorPid !== process.pid && isPidAlive(priorPid)) {
    return {
      evaluated: true,
      state: "running",
      terminalReason: null,
      roundsRun: 0,
      reason: `another drain process (pid ${priorPid}) is already running this run`,
      run: read.run,
    };
  }
  const claim = mutateWarmupRun(root, runId, (r) => {
    r.runner = { pid: process.pid, argv: opts.runnerArgv ?? null, startedAt: now().toISOString(), error: null };
  }, now);
  if (!claim) return { evaluated: false, state: "missing", terminalReason: null, roundsRun: 0, reason: `warmup run '${runId}' disappeared before the drain claimed it`, run: null };

  const store = opts.store ?? createSemanticStore({ root, now });
  const config = claim.config;
  const contract = claim.contract;
  const targetById = new Map(snapshot.targets.map((t) => [t.identity, t]));
  const maxRounds = Math.max(1, Math.trunc(opts.maxRounds ?? DEFAULT_WARMUP_MAX_ROUNDS));
  const meta = {
    servedModel: contract.servedModel,
    extractedAt: now().toISOString(),
    workspaceScope: snapshot.workspaceScope,
    canonicalizationVersion: contract.canonicalizationVersion,
    extractionContract: contract.extractionContract,
    promptSchema: contract.promptSchema,
  };

  let roundsRun = 0;
  let idleRounds = 0;
  let terminal: string | null = null;
  let lifecycleStopped: "paused" | "cancelled" | null = null;
  let stopped = false;

  // ── the in-process view of the journal. The fold is read ONCE (it is the resume witness); from
  //    then on every record this process appends is mirrored here, so a round does not re-parse the
  //    whole ledger just to know what it just did. ⛔ The journal stays the authority: `status`
  //    (another process) folds it from disk, and a resumed run starts from the same fold.
  const at = (): string => now().toISOString();
  let journalCount = 0;
  const attemptsByIdentity = new Map<string, number>();
  const completedSet = new Set<string>();
  const lastFailure = new Map<string, string>();
  {
    const fold = foldWarmupJournal(root, runId);
    journalCount = fold.records;
    for (const [identity, count] of fold.attemptsByIdentity) attemptsByIdentity.set(identity, count);
    for (const identity of fold.completed) completedSet.add(identity);
    for (const [identity, reason] of fold.lastFailure) lastFailure.set(identity, reason);
  }
  const journal = (record: WarmupJournalRecord): void => {
    appendWarmupJournal(root, runId, record);
    journalCount += 1;
  };
  const attemptsOf = (identity: string): number => attemptsByIdentity.get(identity) ?? 0;

  const endAttempts = (entries: Array<{ identity: string; callId: string; outcome: "completed" | "failed"; reason: string | null; objectId: string | null }>): void => {
    const endedAt = at();
    for (const entry of entries) {
      journal({ t: "attempt-end", identity: entry.identity, callId: entry.callId, outcome: entry.outcome, reason: entry.reason, objectId: entry.objectId, at: endedAt });
      if (entry.outcome === "completed") {
        completedSet.add(entry.identity);
        lastFailure.delete(entry.identity);
      } else {
        lastFailure.set(entry.identity, entry.reason ?? "FAILED");
      }
    }
  };

  /** One call for `items`; returns the per-item verdicts plus the call's own reading. */
  const callOnce = async (
    items: WarmupTarget[],
    kind: "batch" | "single",
  ): Promise<{ callId: string; calls: number; completed: number; failed: number; retry: Array<{ identity: string; reason: string }>; usage: WarmupCallUsage; okCall: boolean; reason: string | null }> => {
    const callId = `${kind}-${now().getTime()}-${Math.random().toString(36).slice(2, 8)}`;
    // ATTEMPT-START is durable BEFORE the call (the ordering the manifest discipline fixed).
    const startedAt = at();
    for (const item of items) {
      journal({ t: "attempt-start", identity: item.identity, kind, callId, at: startedAt });
      attemptsByIdentity.set(item.identity, attemptsOf(item.identity) + 1);
    }
    const prompt = buildBatchExtractionPrompt(items);
    let result: WarmupCallResult;
    try {
      result = await opts.callFn(prompt, { root, timeoutMs: config.callTimeoutMs, runId, items: items.length });
    } catch (e) {
      result = { ok: false, body: null, reason: `CALL_THREW: ${(e as Error).message}`, status: null, usage: { turns: null, durationMs: null, costUsd: null } };
    }
    journal({
      t: "batch",
      callId,
      kind,
      items: items.map((i) => i.identity),
      ok: result.ok,
      reason: result.reason,
      at: at(),
    });
    if (!result.ok) {
      const reason = result.reason ?? "CALL_FAILED";
      endAttempts(items.map((item) => ({ identity: item.identity, callId, outcome: "failed" as const, reason, objectId: null })));
      return { callId, calls: 1, completed: 0, failed: items.length, retry: [], usage: result.usage, okCall: false, reason };
    }
    // The answer echoes the SHORT per-request ids (`s1`…`sN`); the requested list maps them back
    // by position. An id outside that range is an extra, never a guessed target (see batchSectionId).
    const aliases = items.map((_, index) => batchSectionId(index));
    const answer = parseBatchExtractionAnswer(result.body, aliases);
    const ends: Array<{ identity: string; callId: string; outcome: "completed" | "failed"; reason: string | null; objectId: string | null }> = [];
    const retry: Array<{ identity: string; reason: string }> = [];
    let completed = 0;
    let failed = 0;
    for (const verdict of answer.items) {
      const match = /^s(\d+)$/.exec(verdict.identity);
      const index = match ? Number(match[1]) - 1 : -1;
      const target = index >= 0 && index < items.length ? items[index] : null;
      if (target === null) continue; // cannot happen: the answer was matched against the aliases
      if (verdict.ok) {
        const written = applyExtraction(store, target, verdict.payload, { ...meta, extractedAt: at() }, { rebuildIndex: false });
        ends.push({ identity: target.identity, callId, outcome: "completed", reason: null, objectId: written.objectId });
        completed += 1;
      } else {
        const reason = verdict.reason ?? "ITEM_REJECTED";
        ends.push({ identity: target.identity, callId, outcome: "failed", reason, objectId: null });
        retry.push({ identity: target.identity, reason });
        failed += 1;
      }
    }
    endAttempts(ends);
    // The derived index is rebuilt ONCE after the batch's objects: the facts are already durable
    // (written per item), the view is refreshed here instead of per item.
    store.rebuildIndex();
    return { callId, calls: 1, completed, failed, retry, usage: result.usage, okCall: true, reason: null };
  };

  while (!stopped) {
    const live = readWarmupRun(root, runId);
    if (!live.run) { terminal = "run-unreadable"; break; }
    if (live.run.state === "paused" || live.run.state === "cancelled") { lifecycleStopped = live.run.state; break; }
    if (live.run.state !== "running") { terminal = live.run.terminalReason ?? live.run.state; break; }
    if (roundsRun >= maxRounds) break;

    // A target is DONE when its object is cached, and EXHAUSTED when its attempts are spent. The
    // remaining set is what this round may still attempt; an empty one is the named terminal
    // `snapshot-drained` — which can be reached WITH exhausted failures, and then the run reports
    // itself incomplete rather than pretending the store is covered.
    const remainingSet = new Set<string>();
    for (const identity of snapshot.order) {
      if (completedSet.has(identity)) continue;
      if (attemptsOf(identity) >= config.maxAttempts) continue;
      remainingSet.add(identity);
    }
    if (remainingSet.size === 0) { terminal = "snapshot-drained"; break; }

    const roundStartMs = now().getTime();
    const roundStartIso = now().toISOString();
    const window = pickWarmupBatch(snapshot.order, remainingSet, live.run.cursor, config.batchSize, config.maxConcurrency);
    if (window.length === 0) { terminal = "no-progress"; break; }
    const batches = chunk(window, config.batchSize);
    const summary: WarmupRoundSummary = {
      index: roundsRun,
      startedAt: roundStartIso,
      endedAt: roundStartIso,
      wallMs: 0,
      calls: 0,
      completed: 0,
      failed: 0,
      deferred: 0,
      singlyRetried: 0,
      usage: { turns: null, durationMs: null, costUsd: null, notes: [] },
    };
    let deferredThisRound = 0;
    let settledThisRound = 0;

    // ── the round's batches: up to `maxConcurrency` calls in flight, each batch one call ────────
    // The window (`batch_size × max_concurrency` identities) is split into batches; N workers pull
    // from that queue, so the declared concurrency is a REAL bound on in-flight launcher processes,
    // not just a wider window. A worker re-checks the wall bound, the stop signal and the run's
    // lifecycle BETWEEN batches — an in-flight call always finishes (or is recorded) first.
    const queue = batches.map((ids) => ({ ids, taken: false }));
    let roundStopped = false;
    let globalStop = false;
    const deferRemaining = (reason: string): void => {
      const rest = queue.filter((q) => !q.taken).flatMap((q) => q.ids);
      for (const q of queue) q.taken = true;
      if (rest.length === 0) return;
      journal({ t: "deferred", identities: rest, reason, at: at() });
      deferredThisRound += rest.length;
    };
    const worker = async (): Promise<void> => {
      while (!roundStopped) {
        if (now().getTime() - roundStartMs >= config.roundWallMs) {
          deferRemaining(`wall-limit: round_wall_ms=${config.roundWallMs}`);
          roundStopped = true;
          return;
        }
        if (opts.signal?.aborted) {
          deferRemaining("stopped-mid-round: the drain process received a stop signal");
          globalStop = true;
          return;
        }
        // The lifecycle check BETWEEN batches: a `pause`/`cancel` from another process takes
        // effect here, after the batch already in flight has written its attempt-ends.
        const between = readWarmupRun(root, runId);
        if (between.run && between.run.state !== "running") {
          deferRemaining(`run-${between.run.state}`);
          lifecycleStopped = between.run.state === "paused" ? "paused" : between.run.state === "cancelled" ? "cancelled" : null;
          globalStop = true;
          return;
        }
        const slot = queue.find((q) => !q.taken);
        if (!slot) return;
        slot.taken = true;
        const batch = slot.ids.map((identity) => targetById.get(identity)).filter((t): t is WarmupTarget => t !== undefined);
        if (batch.length === 0) continue;
        const res = await callOnce(batch, "batch");
        summary.calls += res.calls;
        summary.completed += res.completed;
        summary.failed += res.failed;
        addUsage(summary.usage, res.usage);
        settledThisRound += res.completed;

        // ── RETRY ONLY WHAT FAILED, as single-section requests ────────────────────────────────
        // A cancel/pause arriving during the retries stops them: the items already attempted keep
        // their attempts (and are retryable next time), the rest are recorded as deferred. ⛔ The
        // retry loop is a THIRD place a stop can land, so it checks like the other two.
        for (const failedItem of res.retry) {
          if (attemptsOf(failedItem.identity) >= config.maxAttempts) continue;
          const target = targetById.get(failedItem.identity);
          if (!target) continue;
          const live = readWarmupRun(root, runId);
          if (live.run && live.run.state !== "running") {
            const rest = res.retry.slice(res.retry.indexOf(failedItem)).map((r) => r.identity).filter((id) => attemptsOf(id) < config.maxAttempts);
            if (rest.length > 0) {
              journal({ t: "deferred", identities: rest, reason: `run-${live.run.state}`, at: at() });
              deferredThisRound += rest.length;
            }
            lifecycleStopped = live.run.state === "paused" ? "paused" : live.run.state === "cancelled" ? "cancelled" : null;
            globalStop = true;
            return;
          }
          summary.singlyRetried += 1;
          const single = await callOnce([target], "single");
          summary.calls += single.calls;
          summary.completed += single.completed;
          summary.failed += single.failed;
          addUsage(summary.usage, single.usage);
          settledThisRound += single.completed;
        }
      }
    };
    const workers = Math.max(1, Math.min(config.maxConcurrency, queue.length));
    await Promise.all(Array.from({ length: workers }, () => worker()));
    if (globalStop) stopped = true;

    summary.endedAt = at();
    summary.wallMs = Math.max(0, now().getTime() - roundStartMs);
    summary.deferred = deferredThisRound;
    journal({ t: "lifecycle", state: "round-end", reason: null, at: summary.endedAt });
    mutateWarmupRun(root, runId, (r) => {
      r.rounds.push(summary);
      r.cursor = window[window.length - 1] ?? r.cursor;
      r.totals.calls += summary.calls;
      r.totals.completed += summary.completed;
      r.totals.failed += summary.failed;
      r.totals.deferred += summary.deferred;
      addUsage(r.usage, summary.usage);
      r.journalRecords = journalCount;
    }, now);
    opts.onRound?.(summary);
    roundsRun += 1;

    if (settledThisRound === 0) idleRounds += 1;
    else idleRounds = 0;
    if (idleRounds >= WARMUP_IDLE_ROUND_LIMIT) { terminal = "no-progress"; break; }
  }

  // ── settle the run head: a lifecycle stop leaves the operator's state untouched ──────────────
  let finalRun: WarmupRunDocument | null = null;
  if (lifecycleStopped !== null) {
    finalRun = readWarmupRun(root, runId).run;
  } else if (terminal !== null) {
    const state: WarmupRunDocument["state"] = terminal === "snapshot-drained" ? "completed" : "failed";
    finalRun = mutateWarmupRun(root, runId, (r) => {
      if (r.state !== "running") return; // a lifecycle command that landed last wins
      r.state = state;
      r.terminalReason = terminal;
      appendWarmupJournal(root, runId, { t: "lifecycle", state, reason: terminal, at: now().toISOString() });
    }, now);
  } else {
    // Rounds ran out (or a signal stopped us) — the run is still `running`; a later `resume`
    // continues from the journal, so this is an interruption, not a verdict.
    finalRun = readWarmupRun(root, runId).run;
  }

  return {
    evaluated: true,
    state: (finalRun?.state ?? "running") as WarmupDrainOutcome["state"],
    terminalReason: finalRun?.terminalReason ?? null,
    roundsRun,
    reason: lifecycleStopped !== null ? `the run was ${lifecycleStopped} by an operator` : terminal,
    run: finalRun,
  };
}

// ── lifecycle ───────────────────────────────────────────────────────────────────────────────
export interface WarmupLifecycleResult {
  changed: boolean;
  refused: string | null;
  run: WarmupRunDocument | null;
  present: boolean;
  error: string | null;
}

/** `pause` is IDEMPOTENT: pausing a paused run changes nothing and is not an error. */
export function pauseWarmupRun(root: string, runId: string, opts: { now?: () => Date } = {}): WarmupLifecycleResult {
  const now = opts.now ?? (() => new Date());
  const read = readWarmupRun(root, runId);
  if (!read.present) return { changed: false, refused: null, run: null, present: false, error: null };
  if (read.error || !read.run) return { changed: false, refused: null, run: null, present: true, error: read.error };
  if (read.run.state === "paused") return { changed: false, refused: null, run: read.run, present: true, error: null };
  if (read.run.state !== "running") {
    return { changed: false, refused: `a ${read.run.state} run cannot be paused`, run: read.run, present: true, error: null };
  }
  const run = mutateWarmupRun(root, runId, (r) => { r.state = "paused"; }, now);
  appendWarmupJournal(root, runId, { t: "lifecycle", state: "paused", reason: "operator pause", at: now().toISOString() });
  return { changed: true, refused: null, run, present: true, error: null };
}

/** `cancel` is IDEMPOTENT and terminal. A cancelled run can never be resumed under its runId. */
export function cancelWarmupRun(root: string, runId: string, opts: { reason?: string; now?: () => Date } = {}): WarmupLifecycleResult {
  const now = opts.now ?? (() => new Date());
  const read = readWarmupRun(root, runId);
  if (!read.present) return { changed: false, refused: null, run: null, present: false, error: null };
  if (read.error || !read.run) return { changed: false, refused: null, run: null, present: true, error: read.error };
  if (read.run.state === "cancelled") return { changed: false, refused: null, run: read.run, present: true, error: null };
  if (read.run.state === "completed" || read.run.state === "failed") {
    return { changed: false, refused: `a ${read.run.state} run cannot be cancelled`, run: read.run, present: true, error: null };
  }
  const reason = opts.reason && opts.reason.trim() !== "" ? opts.reason.trim() : "operator cancel";
  const run = mutateWarmupRun(root, runId, (r) => {
    r.state = "cancelled";
    r.terminalReason = "cancelled";
    r.runner = { ...r.runner, error: reason };
  }, now);
  appendWarmupJournal(root, runId, { t: "lifecycle", state: "cancelled", reason, at: now().toISOString() });
  return { changed: true, refused: null, run, present: true, error: null };
}

/**
 * `resume` flips a paused run back to running. It is IDEMPOTENT for a running run.
 *
 * ⛔ A CANCELLED run is REFUSED by name: resuming it under its old runId would make 「cancelled」
 * and 「still draining」 share one carrier. A new run is started instead (`semantic warmup start`).
 */
export function resumeWarmupRun(root: string, runId: string, opts: { now?: () => Date } = {}): WarmupLifecycleResult {
  const now = opts.now ?? (() => new Date());
  const read = readWarmupRun(root, runId);
  if (!read.present) return { changed: false, refused: null, run: null, present: false, error: null };
  if (read.error || !read.run) return { changed: false, refused: null, run: null, present: true, error: read.error };
  if (read.run.state === "cancelled") {
    return { changed: false, refused: `run '${runId}' was cancelled — a cancelled run cannot be resumed under its old runId; start a new run`, run: read.run, present: true, error: null };
  }
  if (read.run.state === "completed" || read.run.state === "failed") {
    return { changed: false, refused: `run '${runId}' already reached its terminal (${read.run.state}${read.run.terminalReason ? `: ${read.run.terminalReason}` : ""}); start a new run`, run: read.run, present: true, error: null };
  }
  if (read.run.state === "running") return { changed: false, refused: null, run: read.run, present: true, error: null };
  const run = mutateWarmupRun(root, runId, (r) => { r.state = "running"; }, now);
  appendWarmupJournal(root, runId, { t: "lifecycle", state: "running", reason: "operator resume", at: now().toISOString() });
  return { changed: true, refused: null, run, present: true, error: null };
}

// ── status ──────────────────────────────────────────────────────────────────────────────────
export interface WarmupStatusDocument {
  command: "semantic warmup status";
  schema: "quay-semantic-warmup-status/v1";
  runId: string;
  state: WarmupRunDocument["state"];
  terminalReason: string | null;
  createdAt: string;
  updatedAt: string;
  snapshot: WarmupSnapshotCounts & { frozenAt: string; order: number; snapshotSource: string };
  contract: WarmupContract;
  /** completed / total: the coverage reading. */
  completed: number;
  total: number;
  /** Frozen targets with no cached object yet (completed + failed-final + remaining). */
  dirty: number;
  /** identities whose attempts are exhausted without a completion — NAMED, not just counted. */
  failed: number;
  failedItems: Array<{ identity: string; reason: string | null }>;
  /** Selected sections the last rounds could not attempt (wall/lifecycle), and retryable failures. */
  deferred: number;
  deferredItems: Array<{ identity: string; reason: string }>;
  retryable: number;
  /** attempt-start lines with no matching attempt-end: an interruption, never 「failed」. */
  interrupted: string[];
  /** Model calls that have COMPLETED (each has a `batch` journal record). Read from the journal,
   *  not from the round summaries: a round can be minutes long, and 「0 calls」 while eight are in
   *  flight would be a false reading. */
  calls: number;
  /** Of `calls`: batch requests and single-section retries, reported apart. */
  batches: number;
  singleCalls: number;
  usage: WarmupUsage;
  rounds: WarmupRoundSummary[];
  batchSize: number;
  maxConcurrency: number;
  cursor: string | null;
  runner: WarmupRunnerRecord & { alive: boolean };
  /** true ONLY when the run completed AND every frozen target has a cached object. */
  coverage: { complete: boolean; reasons: string[] };
  evaluated: boolean;
  reason: string | null;
}

export function warmupStatus(root: string, runId: string, opts: { now?: () => Date } = {}): { document: WarmupStatusDocument | null; present: boolean; error: string | null } {
  const read = readWarmupRun(root, runId);
  if (!read.present) return { document: null, present: false, error: null };
  if (read.error || !read.run) return { document: null, present: true, error: read.error };
  const run = read.run;
  const snapRead = readWarmupSnapshot(root, runId);
  if (!snapRead.snapshot) return { document: null, present: true, error: `snapshot carrier unreadable/absent — ${snapRead.error ?? "absent"}` };
  const snapshot = snapRead.snapshot;
  const fold = foldWarmupJournal(root, runId);
  const total = snapshot.order.length;
  const completed = fold.completed.size;
  const failedItems: Array<{ identity: string; reason: string | null }> = [];
  let retryable = 0;
  for (const identity of snapshot.order) {
    if (fold.completed.has(identity)) continue;
    const attempts = fold.attemptsByIdentity.get(identity) ?? 0;
    if (attempts >= run.config.maxAttempts) failedItems.push({ identity, reason: fold.lastFailure.get(identity) ?? null });
    else if (attempts > 0) retryable += 1;
  }
  const reasons: string[] = [];
  if (run.state !== "completed") reasons.push(`run state is '${run.state}'${run.terminalReason ? ` (${run.terminalReason})` : ""}`);
  if (completed !== total) reasons.push(`${total - completed} of ${total} frozen target(s) have no cached object`);
  if (failedItems.length > 0) reasons.push(`${failedItems.length} target(s) exhausted their attempts`);
  return {
    document: {
      command: "semantic warmup status",
      schema: "quay-semantic-warmup-status/v1",
      runId,
      state: run.state,
      terminalReason: run.terminalReason,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      snapshot: { ...snapshot.counts, frozenAt: snapshot.frozenAt, order: total, snapshotSource: snapshot.snapshotSource },
      contract: run.contract,
      completed,
      total,
      dirty: total - completed,
      failed: failedItems.length,
      failedItems,
      deferred: [...fold.deferred].filter(([identity]) => !fold.completed.has(identity)).length,
      deferredItems: [...fold.deferred].filter(([identity]) => !fold.completed.has(identity)).map(([identity, reason]) => ({ identity, reason })),
      retryable,
      interrupted: fold.interrupted,
      calls: fold.batches,
      batches: fold.batchCalls,
      singleCalls: fold.singleCalls,
      usage: run.usage,
      rounds: run.rounds,
      batchSize: run.config.batchSize,
      maxConcurrency: run.config.maxConcurrency,
      cursor: run.cursor,
      runner: { ...run.runner, alive: run.runner.pid !== null && isPidAlive(run.runner.pid) },
      coverage: { complete: run.state === "completed" && completed === total && failedItems.length === 0, reasons },
      evaluated: true,
      reason: null,
    },
    present: true,
    error: null,
  };
}

// ── the plugin runner boundary ───────────────────────────────────────────────────────────────
export function resolveWarmupRunnerArgv(): { argv: string[] | null; path: string | null; reason: string | null } {
  const resolved = resolvePluginScriptExec(SEMANTIC_WARMUP_RUNNER_SCRIPT);
  if (!resolved) {
    return { argv: null, path: null, reason: `the plugin's ${SEMANTIC_WARMUP_RUNNER_SCRIPT} was not found (QUAY_PLUGIN_ROOT / plugin checkout missing)` };
  }
  const argv = [process.execPath, "--no-warnings", ...(resolved.stripTypes ? ["--experimental-strip-types"] : []), resolved.path];
  return { argv, path: resolved.path, reason: null };
}

export function buildWarmupRunnerArgv(prefix: readonly string[], root: string, runId: string): string[] {
  // The root is pinned ABSOLUTE: the child sets its own cwd, but a `--root .` inherited from the
  // operator's command line would then mean 「the child's cwd」 — one flag, two meanings. Resolving
  // here makes the spawned run independent of how the parent spelled it.
  return [...prefix, "--warmup-drain", runId, "--root", path.resolve(root), "--json"];
}

/** Start the drain process DETACHED and return immediately with its pid — this is what makes
 *  `semantic warmup start` return a persistent runId IMMEDIATELY (AC5) while the run keeps going. */
export function spawnWarmupRunnerDetached(opts: {
  argvPrefix: readonly string[];
  root: string;
  runId: string;
}): { pid: number | null; argv: string[]; error: string | null } {
  const argv = buildWarmupRunnerArgv(opts.argvPrefix, opts.root, opts.runId);
  try {
    const child = spawn(argv[0], argv.slice(1), { cwd: opts.root, stdio: "ignore", detached: true });
    child.unref();
    return { pid: typeof child.pid === "number" ? child.pid : null, argv, error: null };
  } catch (e) {
    return { pid: null, argv, error: (e as Error).message };
  }
}

/** Run the drain process in the FOREGROUND and wait for it, capturing its JSON so the caller emits
 *  exactly ONE document (the child's stdout is not passed through: two JSON documents on one stream
 *  is not a machine-readable surface). */
export function runWarmupRunnerForeground(opts: {
  argvPrefix: readonly string[];
  root: string;
  runId: string;
}): Promise<{ pid: number | null; argv: string[]; status: number | null; stdout: string; stderr: string; error: string | null }> {
  const argv = buildWarmupRunnerArgv(opts.argvPrefix, opts.root, opts.runId);
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(argv[0], argv.slice(1), { cwd: opts.root, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      resolve({ pid: null, argv, status: null, stdout: "", stderr: "", error: (e as Error).message });
      return;
    }
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => { stdout += d; });
    child.stderr?.on("data", (d) => { stderr += d; });
    child.on("error", (e) => resolve({ pid: child.pid ?? null, argv, status: null, stdout, stderr, error: e.message }));
    child.on("close", (code) => resolve({ pid: child.pid ?? null, argv, status: code, stdout, stderr, error: null }));
  });
}

// ── CLI handler ─────────────────────────────────────────────────────────────────────────────
interface WarmupIo {
  out: (text: string) => void;
  err: (text: string) => void;
  json: (value: unknown) => void;
}

function printUsage(io: WarmupIo): void {
  io.err(
    [
      "usage: quay semantic warmup <plan|start|status|pause|resume|cancel> [...]",
      "",
      "  plan   [--root <path>] [--batch-size N] [--served-model <m>] [--json]",
      "  start  [--root <path>] [--batch-size N] [--max-concurrency N] [--served-model <m>] [--json]",
      "  status <runId> [--root <path>] [--json]",
      "  pause  <runId> [--root <path>] [--json]",
      "  resume <runId> [--root <path>] [--json] [--detach]",
      "  cancel <runId> [--root <path>] [--reason <text>] [--json]",
    ].join("\n") + "\n",
  );
}

function positiveInt(raw: unknown, name: string): { value: number | null; error: string | null } {
  if (raw === undefined) return { value: null, error: null };
  const n = typeof raw === "string" ? Number(raw) : typeof raw === "number" ? raw : NaN;
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    return { value: null, error: `--${name} requires a positive integer (got ${JSON.stringify(raw)})` };
  }
  return { value: n, error: null };
}

/** The workspace root for the carrier-only verbs. Resolved lazily so this module's import cost
 *  stays off the plugin runner's path. */
async function resolveRootLazy(rootFlag: unknown): Promise<string> {
  const { resolveWorkspaceRootOrThrow } = await import("../gate/config/loader.ts");
  return resolveWorkspaceRootOrThrow(typeof rootFlag === "string" ? rootFlag : process.cwd());
}

export async function handleSemanticWarmup(ctx: CliCtx): Promise<void> {
  const { printJson } = await import("./shared.ts");
  const io: WarmupIo = {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
    json: (value) => printJson(value),
  };
  const flags = ctx.flags as Record<string, unknown>;
  const verb = ctx.positional[0];
  if (ctx.sub !== "warmup" || verb === undefined || !(WARMUP_VERBS as readonly string[]).includes(verb)) {
    printUsage(io);
    process.exitCode = 2;
    return;
  }
  const batch = positiveInt(flags["batch-size"], "batch-size");
  if (batch.error) { io.err(`quay semantic warmup: ${batch.error}\n`); process.exitCode = 2; return; }
  const concurrency = positiveInt(flags["max-concurrency"], "max-concurrency");
  if (concurrency.error) { io.err(`quay semantic warmup: ${concurrency.error}\n`); process.exitCode = 2; return; }
  const servedModel = typeof flags["served-model"] === "string" && flags["served-model"].trim() !== "" ? flags["served-model"].trim() : undefined;

  if (verb === "plan" || verb === "start") {
    // The task read goes through the ONE Provider ABI path (`report plan` uses the same reader),
    // and the provider machinery is imported lazily: this module is also imported by the plugin
    // runner, where dragging the provider graph into every driver process would be pure cost.
    const { withProvider } = await import("./shared.ts");
    const { readTaskSnapshot } = await import("../semantic/report-plan.ts");
    let document: WarmupPlanDocument | null = null;
    let failed: string | null = null;
    await withProvider(
      async (client, cfg, provider) => {
        const snapshot = await readTaskSnapshot(client);
        const root = cfg.workspaceRoot;
        if (!root) { failed = "the resolved workspace has no root path"; return; }
        if (verb === "plan") {
          document = planWarmup({ root, tasks: snapshot.tasks, servedModel, batchSize: batch.value ?? undefined, snapshotSource: provider?.id ?? undefined });
          return;
        }
        const created = createWarmupRun({
          root,
          tasks: snapshot.tasks,
          servedModel,
          batchSize: batch.value ?? undefined,
          maxConcurrency: concurrency.value ?? undefined,
          snapshotSource: provider?.id ?? undefined,
        });
        const runner = resolveWarmupRunnerArgv();
        if (!runner.argv) {
          mutateWarmupRun(root, created.runId, (r) => {
            r.state = "failed";
            r.terminalReason = "runner-unavailable";
            r.runner = { pid: null, argv: null, startedAt: null, error: runner.reason };
          });
          const read = readWarmupRun(root, created.runId).run;
          if (ctx.wantsJson) io.json({ runId: created.runId, state: read?.state ?? "failed", terminalReason: read?.terminalReason ?? null, runner: read?.runner ?? null });
          else io.out(`semantic warmup start: run ${created.runId} FAILED — ${runner.reason}\n`);
          process.exitCode = 1;
          return;
        }
        const spawned = spawnWarmupRunnerDetached({ argvPrefix: runner.argv, root, runId: created.runId });
        mutateWarmupRun(root, created.runId, (r) => {
          r.runner = { pid: spawned.pid, argv: spawned.argv, startedAt: new Date().toISOString(), error: spawned.error };
        });
        if (spawned.error) {
          mutateWarmupRun(root, created.runId, (r) => { r.state = "failed"; r.terminalReason = "runner-spawn-failed"; });
          process.exitCode = 1;
        }
        const read = readWarmupRun(root, created.runId).run;
        if (ctx.wantsJson) {
          io.json({
            command: "semantic warmup start",
            runId: created.runId,
            state: read?.state ?? "running",
            frozen: { tasks: created.snapshot.counts.tasks, sections: created.snapshot.counts.sections, eligible: created.snapshot.counts.eligible },
            batchSize: created.run.config.batchSize,
            maxConcurrency: created.run.config.maxConcurrency,
            runner: { pid: spawned.pid, error: spawned.error, argv: spawned.argv },
            next: `quay semantic warmup status ${created.runId} --json`,
          });
        } else {
          io.out(`semantic warmup started: ${created.runId} (frozen ${created.snapshot.counts.eligible} eligible section(s) across ${created.snapshot.counts.tasks} task(s); batch=${created.run.config.batchSize}, concurrency=${created.run.config.maxConcurrency}, runner pid ${String(spawned.pid ?? "?")})\n`);
          io.out(`  progress: quay semantic warmup status ${created.runId}\n`);
        }
      },
      { providerId: flags.provider as string | undefined, root: typeof flags.root === "string" ? flags.root : undefined },
    );
    if (verb === "plan" && document) {
      const doc: WarmupPlanDocument = document;
      if (ctx.wantsJson) io.json(doc);
      else {
        io.out(`semantic warmup plan — ${doc.counts.eligible} eligible of ${doc.counts.sections} section(s) across ${doc.counts.tasks} task(s)\n`);
        io.out(`  hit=${doc.counts.hit} miss=${doc.counts.miss} dangling=${doc.counts.dangling} deferred=${doc.counts.deferred} tombstoned=${doc.counts.tombstoned} no-shape=${doc.counts.tasksWithoutShape}\n`);
        io.out(`  namespace: model=${doc.contract.servedModel} extraction=${doc.contract.extractionContract} prompt=${doc.contract.promptSchema}\n`);
        io.out(`  batch=${doc.batchSize} estimated minimum calls=${doc.estimatedCalls}${doc.evaluated ? "" : ` — NOT EVALUATED: ${doc.reason}`}\n`);
      }
      if (!doc.evaluated) process.exitCode = 1;
    } else if (verb === "plan" && !document && failed === null) {
      // withProvider already reported the config/connection failure and set the exit code.
      if (process.exitCode === 0) process.exitCode = 1;
    }
    return;
  }

  // ── carrier-only verbs ─────────────────────────────────────────────────────────────────────
  const runId = typeof ctx.positional[1] === "string" ? ctx.positional[1] : null;
  if (!runId) { printUsage(io); process.exitCode = 2; return; }
  const root = await resolveRootLazy(flags.root);

  if (verb === "status") {
    const status = warmupStatus(root, runId);
    if (!status.present) {
      if (ctx.wantsJson) io.json({ command: "semantic warmup status", runId, evaluated: false, reason: `no warmup run '${runId}' under ${path.join(root, SEMANTIC_WARMUP_DIR_REL)}` });
      else io.err(`semantic warmup status: no warmup run '${runId}' under ${path.join(root, SEMANTIC_WARMUP_DIR_REL)}\n`);
      process.exitCode = 3;
      return;
    }
    if (status.error || !status.document) {
      if (ctx.wantsJson) io.json({ command: "semantic warmup status", runId, evaluated: false, reason: status.error });
      else io.err(`semantic warmup status: ${status.error}\n`);
      process.exitCode = 1;
      return;
    }
    const doc = status.document;
    if (ctx.wantsJson) io.json(doc);
    else {
      io.out(`semantic warmup ${doc.runId}: ${doc.state}${doc.terminalReason ? ` (${doc.terminalReason})` : ""}\n`);
      io.out(`  completed ${doc.completed}/${doc.total} · dirty ${doc.dirty} · failed ${doc.failed} · deferred ${doc.deferred} · retryable ${doc.retryable}\n`);
      io.out(`  calls ${doc.calls} (${doc.batches} batch request(s)) · rounds ${doc.rounds.length} · runner ${doc.runner.pid ?? "?"}${doc.runner.alive ? " (alive)" : ""}\n`);
      io.out(`  coverage ${doc.coverage.complete ? "COMPLETE" : "INCOMPLETE"}${doc.coverage.complete ? "" : ` — ${doc.coverage.reasons.join("; ")}`}\n`);
    }
    return;
  }

  if (verb === "pause") {
    const result = pauseWarmupRun(root, runId);
    if (!result.present) { io.err(`semantic warmup pause: no warmup run '${runId}'\n`); process.exitCode = 3; return; }
    if (result.error) { io.err(`semantic warmup pause: ${result.error}\n`); process.exitCode = 1; return; }
    if (result.refused) { io.err(`semantic warmup pause: ${result.refused}\n`); process.exitCode = 1; return; }
    if (ctx.wantsJson) io.json({ command: "semantic warmup pause", runId, state: result.run?.state, changed: result.changed, idempotent: !result.changed });
    else io.out(`semantic warmup pause: ${runId} → ${result.run?.state}${result.changed ? "" : " (already there)"}\n`);
    return;
  }

  if (verb === "cancel") {
    const result = cancelWarmupRun(root, runId, { reason: typeof flags.reason === "string" ? flags.reason : undefined });
    if (!result.present) { io.err(`semantic warmup cancel: no warmup run '${runId}'\n`); process.exitCode = 3; return; }
    if (result.error) { io.err(`semantic warmup cancel: ${result.error}\n`); process.exitCode = 1; return; }
    if (result.refused) { io.err(`semantic warmup cancel: ${result.refused}\n`); process.exitCode = 1; return; }
    if (ctx.wantsJson) io.json({ command: "semantic warmup cancel", runId, state: result.run?.state, changed: result.changed, idempotent: !result.changed });
    else io.out(`semantic warmup cancel: ${runId} → ${result.run?.state}${result.changed ? "" : " (already there)"}\n`);
    return;
  }

  // verb === "resume"
  const resumed = resumeWarmupRun(root, runId);
  if (!resumed.present) { io.err(`semantic warmup resume: no warmup run '${runId}'\n`); process.exitCode = 3; return; }
  if (resumed.error) { io.err(`semantic warmup resume: ${resumed.error}\n`); process.exitCode = 1; return; }
  if (resumed.refused) {
    if (ctx.wantsJson) io.json({ command: "semantic warmup resume", runId, state: resumed.run?.state, resumed: false, reason: resumed.refused });
    else io.err(`semantic warmup resume: ${resumed.refused}\n`);
    process.exitCode = 1;
    return;
  }
  const runner = resolveWarmupRunnerArgv();
  if (!runner.argv) { io.err(`semantic warmup resume: ${runner.reason}\n`); process.exitCode = 1; return; }
  if (flags.detach === true) {
    const spawned = spawnWarmupRunnerDetached({ argvPrefix: runner.argv, root, runId });
    if (spawned.error) { io.err(`semantic warmup resume: could not start the drain process — ${spawned.error}\n`); process.exitCode = 1; return; }
    mutateWarmupRun(root, runId, (r) => { r.runner = { pid: spawned.pid, argv: spawned.argv, startedAt: new Date().toISOString(), error: null }; });
    if (ctx.wantsJson) io.json({ command: "semantic warmup resume", runId, resumed: true, detached: true, runner: { pid: spawned.pid, argv: spawned.argv } });
    else io.out(`semantic warmup resume: ${runId} draining in the background (pid ${String(spawned.pid ?? "?")})\n`);
    return;
  }
  // Foreground: wait for the drain process, then report the run's own reading (ONE document).
  const child = await runWarmupRunnerForeground({ argvPrefix: runner.argv, root, runId });
  const status = warmupStatus(root, runId);
  const childReading = {
    pid: child.pid,
    status: child.status,
    stdoutTail: child.stdout.split("\n").filter((l) => l.trim() !== "").slice(-1)[0] ?? null,
    stderrTail: child.stderr.split("\n").filter((l) => l.trim() !== "").slice(-1)[0] ?? null,
    error: child.error,
  };
  if (ctx.wantsJson) {
    io.json({
      command: "semantic warmup resume",
      runId,
      resumed: true,
      detached: false,
      state: status.document?.state ?? null,
      completed: status.document?.completed ?? null,
      total: status.document?.total ?? null,
      failed: status.document?.failed ?? null,
      deferred: status.document?.deferred ?? null,
      calls: status.document?.calls ?? null,
      coverage: status.document?.coverage ?? null,
      child: childReading,
    });
  } else {
    io.out(`semantic warmup resume: ${runId} → ${status.document?.state ?? "unknown"} (${status.document?.completed ?? "?"}/${status.document?.total ?? "?"} completed)\n`);
    if (child.status !== 0) io.err(`semantic warmup resume: the drain process exited ${String(child.status)}${childReading.stderrTail ? ` — ${childReading.stderrTail}` : ""}\n`);
  }
  if (child.error !== null || (child.status !== null && child.status !== 0)) process.exitCode = 1;
}

// The module is only reached through bin/quay.ts's dispatch; no direct-entry shell here.
