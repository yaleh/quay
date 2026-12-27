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
//                               [--transport <claude-code|http-anthropic>] [--prompt-variant <v>]
//   quay semantic warmup start  [--root <path>] [--batch-size N] [--max-concurrency N]
//                               [--served-model <m>] [--json]
//                               [--transport <claude-code|http-anthropic>] [--prompt-variant <v>]
//   quay semantic warmup status <runId> [--root <path>] [--json]
//   quay semantic warmup pause  <runId> [--root <path>] [--json]
//   quay semantic warmup resume <runId> [--root <path>] [--json] [--detach]
//   quay semantic warmup cancel <runId> [--root <path>] [--reason <text>] [--json]
//
// The CARRIER and the PROMPT VARIANT are OPT-IN (task gap-model-batch-transport-rollout): absent
// both the flag and the workspace declaration (`loop.semantic_warmup.transport` /
// `.prompt_variant` in `.quay/config.yml`), the run uses `claude-code` and the production prompt.
// A malformed declaration refuses the command by name; a prompt variant additionally needs the
// quality judge to have PASSED that exact variant (see `resolvePromptVariantRollout`).
//
// Exit codes: 0 = an evaluated reading; 1 = a refused/failed operation (cancelled-resume refusal,
// unresolved runner, store read failure, unreadable rollout config); 2 = usage error; 3 =
// not-evaluated (no such run).

import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";
import type { CliCtx } from "./context.ts";
import { resolvePluginScriptExec } from "../core/plugin-root.ts";
import { pidAlive } from "../kernel/pid-alive.ts";
import {
  CANONICALIZATION_VERSION,
  DEFAULT_EXTRACTION_PROMPT_VARIANT,
  EXTRACTION_CONTRACT_VERSION,
  EXTRACTION_PROMPT_SCHEMA,
  EXTRACTION_PROMPT_VARIANTS,
  promptSchemaForVariant,
  type ExtractionPromptVariant,
} from "../semantic/section-contract.ts";
import {
  DEFAULT_CANONICAL_SERVED_MODEL,
  parseCanonicalServedModel,
} from "../semantic/canonical-namespace.ts";
import { type TaskLike } from "../semantic/semantic-fingerprint.ts";
import {
  SEMANTIC_TRANSPORT_CLAUDE_CODE,
  SEMANTIC_TRANSPORT_HTTP_ANTHROPIC,
  semanticJobProvenance,
  type SemanticJobProvenance,
  type SemanticTransport,
} from "../core/profile-roles.ts";
import {
  applyExtraction,
  batchSectionId,
  buildBatchExtractionPrompt,
  parseBatchExtractionAnswer,
  promptVariantForSchema,
  QUALITY_JUDGE_REPORT_REL,
  readBacklog,
  readQualityJudgeReading,
  resolvePromptVariantRollout,
  selectWarmupTargets,
  TASK_SEMANTIC_PROMPT_SCHEMA,
  type PromptVariantRolloutDecision,
  type QualityJudgeReading,
  type ScanCounts,
  type WarmupTarget,
} from "../semantic/task-semantic-service.ts";
import { createSemanticStore } from "../semantic/semantic-store.ts";
// ── the carrier layer lives BELOW `cli/` (routine `architecture-analysis` finding
//    `directory-cycle-src-root-report-cli-11-dirs`): `report/report-service.ts` reads the same
//    snapshot/journal/projects carriers, and importing them from this CLI module closed an
//    11-directory SCC (report → cli → "" → fan-in → … → report). The readers/`types` below are the
//    ONE definition; this module re-exports them so its import surface is unchanged.
import {
  addTokenUsage,
  appendProjectsJournal,
  appendWarmupJournal,
  emptyWarmupUsage,
  foldWarmupJournal,
  listProjectsRunIds,
  listWarmupRunIds,
  mergePriceSource,
  mutateProjectsRun,
  mutateWarmupRun,
  priceReasonOf,
  projectsJournalFile,
  projectsRunDir,
  projectsRunFile,
  readProjectsRun,
  readWarmupRun,
  readWarmupSnapshot,
  SEMANTIC_WARMUP_DIR_REL,
  SEMANTIC_WARMUP_PROJECTS_DIR_REL,
  SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA,
  SEMANTIC_WARMUP_RUN_SCHEMA,
  SEMANTIC_WARMUP_SNAPSHOT_SCHEMA,
  tokenReadingOf,
  warmupJournalFile,
  warmupRunDir,
  warmupRunFile,
  warmupSnapshotFile,
  writeJsonAtomic,
  writeProjectsRun,
  writeWarmupRun,
  type ProjectsJournalRecord,
  type ProjectsManifestExclusion,
  type ProjectsNotEvaluatedRow,
  type ProjectsRefusal,
  type ProjectsRunDocument,
  type ProjectsRunRead,
  type ProjectsRunReadings,
  type ProjectsRunWorkspace,
  type WarmupContract,
  type WarmupJournalFold,
  type WarmupJournalRecord,
  type WarmupPriceSource,
  type WarmupPriceUnit,
  type WarmupRoundSummary,
  type WarmupRunConfig,
  type WarmupRunDocument,
  type WarmupRunRead,
  type WarmupRunnerRecord,
  type WarmupSnapshotCounts,
  type WarmupSnapshotDocument,
  type WarmupTokenUsage,
  type WarmupUsage,
} from "../core/semantic-warmup-carriers.ts";
export * from "../core/semantic-warmup-carriers.ts";
// ── the provider-ABI workspace reader lives in `semantic/` (routine `architecture-analysis`
//    finding `dup-semantic-warmup-coordinator-forked-helpers`): the host-level coordinator
//    (`plugin/scripts/semantic-warmup-coordinator.ts`) reads workspaces through the SAME body, so
//    the ONE definition must sit in the product layer both surfaces import. The types are
//    re-exported so this module's import surface is unchanged.
import { readWorkspaceViaProvider, type ProjectsWorkspaceRead, type ProjectsWorkspaceReader } from "../workspace-read.ts";
export type { ProjectsWorkspaceRead, ProjectsWorkspaceReader } from "../workspace-read.ts";

// ── names, carriers, defaults ───────────────────────────────────────────────────────────────────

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

// ── the plan / snapshot builder (ZERO model calls) ────────────────────────────────────────────
export interface WarmupPlanOptions {
  root: string;
  tasks: readonly TaskLike[];
  servedModel?: string;
  batchSize?: number;
  now?: () => Date;
  /** Where the task list came from (a Provider id, or the fixture's own label). */
  snapshotSource?: string;
  /** The prompt variant this plan is computed FOR (the schema the cache namespace is read under).
   *  Absent ⇒ the production prompt's namespace (`default`). The rollout gate — not this option —
   *  decides whether an operator's request is licensed to become this value. */
  promptVariant?: ExtractionPromptVariant;
  /** The rollout reading the plan was produced under (`null` ⇔ the caller has no config surface,
   *  e.g. the per-workspace rows of `projects plan`; ⛔ never rendered as 「default was chosen」). */
  rollout?: WarmupRolloutReading | null;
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
  /** Which carrier and which prompt the corresponding `start` would use, and the reading that
   *  licensed them (see {@link WarmupRolloutReading}). */
  rollout: WarmupRolloutReading | null;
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
  const promptVariant = opts.promptVariant ?? DEFAULT_EXTRACTION_PROMPT_VARIANT;
  const contract: WarmupContract = {
    servedModel: opts.servedModel ?? DEFAULT_CANONICAL_SERVED_MODEL,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    // The variant's own namespace: a plan computed under the production prompt but reported under a
    // variant schema (or the reverse) would count hits/misses against a cache nobody will write.
    promptSchema: promptSchemaForVariant(promptVariant),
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
    rollout: opts.rollout ?? null,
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
  /** Freeze the job/role/model this run is created for (GOAL-923 S2). Omitted ⇒ `null`, i.e.
   *  「no caller recorded it」 — the drain fills it from the argv the first call really runs with. */
  provenance?: SemanticJobProvenance | null;
  /** The prompt variant this run's answers are produced under — inherited from
   *  `WarmupPlanOptions.promptVariant`; omitted ⇒ the production prompt. ⛔ The variant and its cache
   *  namespace are frozen INTO the run's contract, so a later config edit cannot re-key a run that is
   *  already draining: the run head is what the drain and `status` read. */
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
    servedModel: opts.servedModel ?? DEFAULT_CANONICAL_SERVED_MODEL,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    // FROZEN: the variant this run's prompt text and cache namespace both come from. ⛔ `default`
    // renders the base schema unchanged, so a run created without a variant is byte-identical to the
    // pre-rollout one.
    promptSchema: promptSchemaForVariant(opts.promptVariant ?? DEFAULT_EXTRACTION_PROMPT_VARIANT),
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
    provenance: opts.provenance ?? null,
    cursor: null,
    rounds: [],
    totals: { calls: 0, completed: 0, failed: 0, deferred: 0 },
    usage: emptyWarmupUsage(),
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
  /** The job/role/model THIS call was launched as, read off the argv the runner really spawned
   *  (GOAL-923 S2). `null`/absent ⇔ the call never got as far as resolving a launcher (⛔ it does
   *  not mean 「the default role」 — the failure reason says what went wrong). */
  provenance?: SemanticJobProvenance | null;
  /** HOW this call was carried ({@link WarmupTransport}). `null`/absent ⇔ the caller did not say
   *  — ⛔ never filled in as `claude-code` here (缺值 ≠ 假, 硬规则 6). */
  transport?: SemanticTransport | null;
  /** The carrier's EXACT token accounting for this call, when it reported one. ⛔ `null` ⇔ nothing
   *  was reported — never zero-filled, because 「0 tokens」 and 「no reading」 must not share a
   *  shape (硬规则 3b). */
  tokens?: WarmupTokenUsage | null;
  /** WHERE this call's `usage.costUsd` came from. Absent ⇔ the call did not declare it, and then
   *  {@link priceSourceOfCall} derives the only source this plane has (⛔ it never invents a
   *  provider price). */
  priceSource?: WarmupPriceSource | null;
}

/**
 * WHERE a call's money figure came from — the reading that keeps the Claude Code launcher's own
 * `total_cost_usd` from being published AS the served provider's price.
 *
 * A carrier may DECLARE its source (the seam allows it, so a future carrier reporting a real
 * provider price is not mislabelled). When it does not, the derivation is forced: this plane has
 * exactly two carriers, one reports no money at all (`unreported`) and the other reports the
 * launcher's own estimate for the alias it was given (`claude-code-total-cost-usd`).
 */
export function priceSourceOfCall(call: { usage: WarmupCallUsage; priceSource?: WarmupPriceSource | null }): WarmupPriceSource {
  if (call.priceSource !== undefined && call.priceSource !== null) return call.priceSource;
  return call.usage.costUsd === null ? "unreported" : "claude-code-total-cost-usd";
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

// ══════════════════════════════════════════════════════════════════════════════════════════════
// THE TRANSPORT SEAM (task gap-model-batch-direct-transport)
//
// ── WHY A SEAM AT ALL ─────────────────────────────────────────────────────────────────────────
// A warmup batch call is PURE INFERENCE: `--tools ""`, `--max-turns 1`, no session, no MCP. The
// Claude Code carrier therefore spends one PROCESS per call mostly to carry a large fixed system
// prompt. A direct Anthropic-format HTTP request carries the same ask with the same answer shape.
//
// ⛔ WHAT DOES NOT MOVE WITH THE TRANSPORT: the prompt, the per-item answer parser/validation and
// the single-item retry are THIS module's own code (`buildBatchExtractionPrompt` /
// `parseBatchExtractionAnswer` / `validateExtractionPayload`, invoked by `callOnce`). Both carriers
// are therefore measured with the same ruler — a transport swap can change latency and cost, and
// nothing else.
//
// ⛔ AND WHY IT IS OPT-IN: `claude-code` stays the production default (DEFAULT_WARMUP_TRANSPORT).
// A carrier is chosen by an EXPLICIT name, never inferred from the environment: the HTTP carrier
// needs a base URL + credential that a workspace may not have, and a run that silently changed
// carrier because an env var appeared is exactly the 「与一切正常同形」 failure this repo forbids.
// ══════════════════════════════════════════════════════════════════════════════════════════════

/** The carrier names a drain may select. They are the profile-roles' OWN transport strings (one
 *  vocabulary, 硬规则 5b): the value recorded in a carrier and the value an operator types are the
 *  same string, so a reader never has to translate between two spellings. */
export const WARMUP_TRANSPORT_CLAUDE_CODE = SEMANTIC_TRANSPORT_CLAUDE_CODE;
export const WARMUP_TRANSPORT_HTTP_ANTHROPIC = SEMANTIC_TRANSPORT_HTTP_ANTHROPIC;
export const WARMUP_TRANSPORTS = [WARMUP_TRANSPORT_CLAUDE_CODE, WARMUP_TRANSPORT_HTTP_ANTHROPIC] as const;
export type WarmupTransport = (typeof WARMUP_TRANSPORTS)[number];

/**
 * A transport name the ROLLOUT CONFIG vocabulary knows but this build has NO carrier for.
 *
 * ⛔ Why it is enumerated instead of being 「just another unknown name」: the rollout plan names
 * `http-openai` as a value an operator may plausibly write (an OpenAI-format endpoint). Recognising it
 * as a RESERVED-BUT-UNIMPLEMENTED name lets the refusal say exactly that («this name exists, no
 * carrier in this build ships it») instead of «unknown transport», so nobody reads the refusal as a
 * typo and nobody is tempted to alias it onto `http-anthropic` — a different wire format would fail
 * every call, and an alias would make 「what did this run spend」 unanswerable. A carrier may not be
 * conjured by spelling its name: this third state is the honest one until one exists.
 */
export const WARMUP_TRANSPORT_HTTP_OPENAI = "http-openai";

/** Every transport name the CONFIG may declare (the closed vocabulary an operator is told about). */
export const WARMUP_CONFIG_TRANSPORTS = [
  WARMUP_TRANSPORT_CLAUDE_CODE,
  WARMUP_TRANSPORT_HTTP_ANTHROPIC,
  WARMUP_TRANSPORT_HTTP_OPENAI,
] as const;

/** The production carrier. 「Opt-in」 is only measurable if the default is ONE named constant. */
export const DEFAULT_WARMUP_TRANSPORT: WarmupTransport = WARMUP_TRANSPORT_CLAUDE_CODE;

/**
 * Resolve the carrier a drain was asked for. Absent ⇒ {@link DEFAULT_WARMUP_TRANSPORT}.
 *
 * ⛔ An UNRECOGNISED name is an ERROR, not the default: a typo (`--transport http`) that quietly
 * spent a whole cold run over the other carrier would leave a carrier that reads like a successful
 * direct run and a bill that says otherwise. Two shapes, never one (硬规则 3b).
 *
 * ⛔ And a RECOGNISED-but-unimplemented name ({@link WARMUP_TRANSPORT_HTTP_OPENAI}) is its own named
 * refusal — never the default, never the nearest implemented carrier.
 */
export function resolveWarmupTransport(value: unknown): { transport: WarmupTransport; error: null } | { transport: null; error: string } {
  if (value === undefined || value === null || value === "") return { transport: DEFAULT_WARMUP_TRANSPORT, error: null };
  const name = typeof value === "string" ? value.trim() : "";
  if ((WARMUP_TRANSPORTS as readonly string[]).includes(name)) return { transport: name as WarmupTransport, error: null };
  if (name === WARMUP_TRANSPORT_HTTP_OPENAI) {
    return { transport: null, error: `WARMUP_TRANSPORT_NOT_IMPLEMENTED: ${JSON.stringify(name)} is a declared transport name, but no carrier in this build ships it — implemented carriers are ${WARMUP_TRANSPORTS.join(", ")}` };
  }
  return { transport: null, error: `unknown transport ${JSON.stringify(value)} — expected one of ${WARMUP_CONFIG_TRANSPORTS.join(", ")}` };
}

/**
 * The `--transport` a PREVIOUS drain process of this run was launched with, read off the argv the
 * run head recorded (`run.json` → `runner.argv`).
 *
 * ⛔ Why resume reads it: a resumed run would otherwise fall back to the DEFAULT carrier and quietly
 * downgrade an opted-in direct run — its journal would then mix carriers, and the operator's opt-in
 * would look like it had never taken effect. An unparsable argv (`null`, a foreign shape) yields
 * `null` ⇒ the caller keeps its own default rather than guessing.
 */
export function transportFromRunnerArgv(argv: readonly string[] | null | undefined): WarmupTransport | null {
  if (!Array.isArray(argv)) return null;
  const index = argv.indexOf("--transport");
  if (index < 0) return null;
  const resolved = resolveWarmupTransport(argv[index + 1]);
  return resolved.transport;
}

// ══════════════════════════════════════════════════════════════════════════════════════════════
// THE ROLLOUT CONFIG SURFACE (task gap-model-batch-transport-rollout, GOAL-929 T6)
//
// `loop.semantic_warmup` already declares the workspace's canonical served model + concurrency. The
// rollout adds exactly TWO optional declarations and ONE optional licence path:
//
//   transport:            claude-code | http-anthropic | http-openai   (absent ⇒ claude-code)
//   prompt_variant:       default | conservative-granularity/v1 | conservative-granularity/v2
//   prompt_variant_judge: <path of a quality-judge report>            (absent ⇒ the repo default)
//
// ── WHAT THIS SURFACE IS FOR, AND WHAT IT IS NOT ──────────────────────────────────────────────
// It is the OPT-IN: direct transport and the conservative prompt become reachable without an
// operator remembering a flag, and a workspace can roll back with ONE config edit (delete the key).
// It is NOT a switch: `claude-code` + the default prompt remain what a workspace with no declaration
// runs, and the default invocation's runner argv stays byte-identical (no `--transport` token at all).
//
// ── WHY NOTHING HERE FALLS BACK ───────────────────────────────────────────────────────────────
// A value this reader cannot understand is a NAMED error and the caller REFUSES to start. A config
// typo that half-drains a cold workspace over the wrong carrier — or under an experimental prompt
// whose quality gate never ran — leaves a carrier that reads like a successful run and a bill (or a
// cache namespace) that says otherwise. The ONE thing that does not refuse is an ABSENT judge
// reading: it cannot license a prompt variant, so the request stays OFF and the reason is published
// (`resolvePromptVariantRollout`) — a missing licence must keep the prompt that needs none, not block
// a drain. ⛔ 「unreadable config」 and 「no declarations」 never share a shape (硬规则 3b).
// ══════════════════════════════════════════════════════════════════════════════════════════════

export const WARMUP_CONFIG_SECTION = "semantic_warmup";
export const WARMUP_TRANSPORT_CONFIG_KEY = `loop.${WARMUP_CONFIG_SECTION}.transport`;
export const WARMUP_PROMPT_VARIANT_CONFIG_KEY = `loop.${WARMUP_CONFIG_SECTION}.prompt_variant`;
export const WARMUP_PROMPT_VARIANT_JUDGE_CONFIG_KEY = `loop.${WARMUP_CONFIG_SECTION}.prompt_variant_judge`;

export interface WarmupRolloutConfig {
  /** The config file this came from (`null` ⇔ the caller had no path to record). */
  path: string | null;
  /** false ⇔ `loop.semantic_warmup` exists but is not a mapping ⇒ every declaration below is
   *  UNREADABLE, which is an error, not 「no declarations」 (硬规则 3b). */
  evaluated: boolean;
  /** The declared carrier (`null` ⇔ absent). */
  transport: WarmupTransport | null;
  /** The declared `prompt_variant`, verbatim (`undefined` ⇔ absent). Interpreted — and validated —
   *  by `resolvePromptVariantRollout`, so the value is validated in exactly ONE place. */
  promptVariant: unknown;
  /** A declared judge-report path (`null` ⇔ absent ⇒ the repo default). */
  judgeReportPath: string | null;
  /** Every named problem, in one place. Non-empty ⇒ the caller must refuse to start. */
  errors: string[];
}

/**
 * The `loop.semantic_warmup` mapping. ONE reader for the section's SHAPE, shared with
 * `readWorkspaceDeclaration` (硬规则 5b: the same key must not be located by two different spellings
 * of the same walk).
 */
function warmupSectionOf(config: unknown): { section: Record<string, unknown> | null; error: string | null } {
  const cfg = config && typeof config === "object" && !Array.isArray(config) ? (config as Record<string, unknown>) : {};
  const loop = cfg["loop"];
  if (loop === undefined || loop === null) return { section: null, error: null };
  if (typeof loop !== "object" || Array.isArray(loop)) return { section: null, error: "`loop:` must be a mapping — the semantic-warmup rollout declarations cannot be read" };
  const section = (loop as Record<string, unknown>)[WARMUP_CONFIG_SECTION];
  if (section === undefined || section === null) return { section: null, error: null };
  if (typeof section !== "object" || Array.isArray(section)) {
    return { section: null, error: `\`loop.${WARMUP_CONFIG_SECTION}:\` must be a mapping — the semantic-warmup rollout declarations cannot be read` };
  }
  return { section: section as Record<string, unknown>, error: null };
}

/** Read (and validate every value of) the rollout declarations. PURE apart from the shape walk. */
export function readWarmupRolloutConfig(config: unknown, configPath?: string | null): WarmupRolloutConfig {
  const errors: string[] = [];
  const { section, error } = warmupSectionOf(config);
  if (error !== null) errors.push(error);
  let transport: WarmupTransport | null = null;
  let promptVariant: unknown = undefined;
  let judgeReportPath: string | null = null;
  if (section !== null) {
    const rawTransport = section["transport"];
    if (rawTransport !== undefined && rawTransport !== null) {
      if (typeof rawTransport !== "string" || rawTransport.trim() === "") {
        errors.push(`\`${WARMUP_TRANSPORT_CONFIG_KEY}\` must be a non-empty string (got ${JSON.stringify(rawTransport)})`);
      } else {
        const resolved = resolveWarmupTransport(rawTransport);
        if (resolved.error !== null) errors.push(`\`${WARMUP_TRANSPORT_CONFIG_KEY}\`: ${resolved.error}`);
        else transport = resolved.transport;
      }
    }
    const rawVariant = section["prompt_variant"];
    if (rawVariant !== undefined && rawVariant !== null) promptVariant = rawVariant;
    const rawJudge = section["prompt_variant_judge"];
    if (rawJudge !== undefined && rawJudge !== null) {
      if (typeof rawJudge !== "string" || rawJudge.trim() === "") {
        errors.push(`\`${WARMUP_PROMPT_VARIANT_JUDGE_CONFIG_KEY}\` must be a non-empty path string (got ${JSON.stringify(rawJudge)})`);
      } else {
        judgeReportPath = rawJudge.trim();
      }
    }
  }
  return {
    path: typeof configPath === "string" && configPath.trim() !== "" ? configPath : null,
    evaluated: error === null,
    transport,
    promptVariant,
    judgeReportPath,
    errors,
  };
}

/** WHERE the carrier of a start came from — three sources that must not be reported as one. */
export interface WarmupTransportResolution {
  transport: WarmupTransport;
  source: "flag" | "config" | "default";
  reason: string | null;
  error: string | null;
}

/**
 * The carrier a `start`/`plan` really uses: an explicit `--transport` first, then the workspace's
 * declaration, then the production default.
 *
 * ⛔ A config the reader could not understand refuses EVEN WHEN a flag is given: the flag does not
 * repair a broken declaration, and a run started over a half-read config is exactly the ambiguity
 * this function refuses to paper over.
 */
export function resolveConfiguredWarmupTransport(cfg: WarmupRolloutConfig, flag: WarmupTransport | null): WarmupTransportResolution {
  if (!cfg.evaluated || cfg.errors.length > 0) {
    return {
      transport: DEFAULT_WARMUP_TRANSPORT,
      source: "default",
      reason: null,
      error: cfg.errors.length > 0 ? cfg.errors.join("; ") : `\`loop.${WARMUP_CONFIG_SECTION}\` could not be read`,
    };
  }
  if (flag !== null) return { transport: flag, source: "flag", reason: `--transport ${flag}`, error: null };
  if (cfg.transport !== null) return { transport: cfg.transport, source: "config", reason: `${WARMUP_TRANSPORT_CONFIG_KEY}: ${cfg.transport}`, error: null };
  return { transport: DEFAULT_WARMUP_TRANSPORT, source: "default", reason: null, error: null };
}

/** Every rollout reading a `plan`/`start` document carries, so 「why THIS carrier / THIS prompt」 is
 *  answerable from the document alone (and a reader can see the reading that was absent). */
export interface WarmupRolloutReading {
  config: { path: string | null; evaluated: boolean; errors: string[] };
  transport: { value: WarmupTransport; source: "flag" | "config" | "default"; reason: string | null };
  promptVariant: PromptVariantRolloutDecision;
  judge: QualityJudgeReading;
}

/** Assemble the reading once, from the three parts the caller already computed. */
export function warmupRolloutReading(opts: {
  config: WarmupRolloutConfig;
  transport: WarmupTransportResolution;
  promptVariant: PromptVariantRolloutDecision;
  judge: QualityJudgeReading;
}): WarmupRolloutReading {
  return {
    config: { path: opts.config.path, evaluated: opts.config.evaluated, errors: [...opts.config.errors] },
    transport: { value: opts.transport.transport, source: opts.transport.source, reason: opts.transport.reason },
    promptVariant: opts.promptVariant,
    judge: opts.judge,
  };
}

// `WarmupTokenUsage` lives in the carrier layer (`core/semantic-warmup-carriers.ts`), the ONE
// definition both the run/journal documents and this module use — re-exported above, ⛔ not declared
// a second time here (硬规则 5b).

/** The slice of `fetch` the direct carrier uses. A test injects it to replay an answer — the
 *  request is still BUILT for real (URL, headers, body, wall bound); only the socket is a fixture,
 *  exactly as an injected `spawn` keeps the `claude-code` transport reading real. */
export type WarmupFetchLike = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal?: AbortSignal },
) => Promise<{ status: number; ok?: boolean; text: () => Promise<string> }>;

export const WARMUP_HTTP_ANTHROPIC_VERSION = "2023-06-01";
/** Output cap for one batch answer. A ten-section answer at ≤200 chars/summary fits well inside
 *  this; a truncated answer is still SALVAGED item-by-item by `parseBatchExtractionAnswer`. */
export const DEFAULT_WARMUP_HTTP_MAX_TOKENS = 8_192;

export interface HttpAnthropicTransportOptions {
  /** The model the request NAMES. ⛔ Required: the HTTP carrier has no launcher argv to read a
   *  profile's `--model` off, and letting the gateway pick one would make the served model
   *  unreadable from the run's own carriers. */
  model: string | null;
  /** `<base>/v1/messages`. Defaults to `ANTHROPIC_BASE_URL` — the SAME variable the profile plane's
   *  launcher exports, so a workspace configures one base URL, not two that can disagree. */
  baseUrl?: string | null;
  /** Credential. Defaults to `ANTHROPIC_AUTH_TOKEN`, then `ANTHROPIC_API_KEY` (the two auth kinds
   *  `profiles.yml` can declare). */
  authToken?: string | null;
  maxTokens?: number;
  temperature?: number;
  /** Replay seam (tests / development evidence): when injected, NO real socket is opened. */
  fetchFn?: WarmupFetchLike | null;
  env?: Record<string, string | undefined>;
  now?: () => number;
}

/** The carrier's own `usage` object → the four readings, each `null` when it was not reported. */
export function tokenUsageOf(raw: unknown): WarmupTokenUsage {
  const rec = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const read = (key: string): number | null => (typeof rec[key] === "number" && Number.isFinite(rec[key] as number) ? (rec[key] as number) : null);
  return {
    inputTokens: read("input_tokens"),
    outputTokens: read("output_tokens"),
    cacheReadInputTokens: read("cache_read_input_tokens"),
    cacheCreationInputTokens: read("cache_creation_input_tokens"),
  };
}

/**
 * The DIRECT Anthropic-format carrier as a {@link WarmupCallFn}.
 *
 * ── THE FAILURE SHAPES ARE NAMED, AND NONE OF THEM RETRIES ───────────────────────────────────
 *   HTTP_429_RATE_LIMITED   the gateway throttled this call. ⛔ NOT retried here and not slept on:
 *                           the drain already bounds attempts per section (`config.maxAttempts`) and
 *                           journals every attempt, so a throttle is a READING a caller can act on
 *                           instead of a hidden backoff loop that looks like a slow call.
 *   HTTP_TIMEOUT_AFTER_<n>MS the call outlived its own wall bound (`AbortSignal.timeout`). `status`
 *                           stays `null` — no response existed, and a sentinel like 0/500 would read
 *                           like a server reading.
 *   HTTP_<status>           any other non-2xx, with a bounded body snippet.
 *   HTTP_BODY_NOT_JSON      a 2xx whose body was not JSON — ⛔ never an `ok` with an empty answer.
 *   HTTP_EMPTY_ANSWER       a 2xx JSON response carrying no text block.
 *   HTTP_{MODEL,BASE_URL,AUTH}_UNRESOLVED
 *                           configuration is missing. Named BEFORE the request, because 「the model
 *                           said nothing」 and 「we never asked」 must not share a shape.
 */
export function createHttpAnthropicWarmupCallFn(opts: HttpAnthropicTransportOptions): WarmupCallFn {
  const env = opts.env ?? process.env;
  const now = opts.now ?? (() => Date.now());
  const baseUrl = String(opts.baseUrl ?? env.ANTHROPIC_BASE_URL ?? "").trim().replace(/\/+$/, "");
  const authToken = String(opts.authToken ?? env.ANTHROPIC_AUTH_TOKEN ?? env.ANTHROPIC_API_KEY ?? "").trim();
  const model = typeof opts.model === "string" ? opts.model.trim() : "";
  const maxTokens = Math.max(1, Math.trunc(opts.maxTokens ?? DEFAULT_WARMUP_HTTP_MAX_TOKENS));
  const temperature = typeof opts.temperature === "number" && Number.isFinite(opts.temperature) ? opts.temperature : 0;
  const fetchFn: WarmupFetchLike = opts.fetchFn ?? ((url, init) => fetch(url, init));
  const transport = WARMUP_TRANSPORT_HTTP_ANTHROPIC;
  return async (prompt, ctx): Promise<WarmupCallResult> => {
    const startedMs = now();
    const emptyUsage: WarmupCallUsage = { turns: null, durationMs: null, costUsd: null };
    // The provenance is only honest once the job/role/model ARE resolvable: the role is the one whose
    // profile supplied this base URL/model (`semantic-extractor`), and the transport says how the
    // call was carried. ⛔ An unresolved MODEL records `null` — never `declaredModel: ""`, which would
    // read like a model named 「the empty string」 (硬规则 3b).
    const provenance: SemanticJobProvenance | null = model === "" ? null : semanticJobProvenance(model, transport);
    /** Every failure leaves the same explicit shape: ok:false + a NAMED reason + no tokens. */
    const failed = (reason: string, status: number | null): WarmupCallResult => {
      const wallMs = now() - startedMs;
      return { ok: false, body: null, reason, status, usage: { ...emptyUsage, durationMs: wallMs }, argv: null, wallMs, provenance, transport, tokens: null };
    };
    if (model === "") {
      return failed("HTTP_MODEL_UNRESOLVED: the direct transport needs an explicit model (the HTTP carrier has no launcher argv to read --model off)", null);
    }
    if (baseUrl === "") return failed("HTTP_BASE_URL_UNRESOLVED: set ANTHROPIC_BASE_URL (the same variable the launcher's profile exports)", null);
    if (authToken === "") return failed("HTTP_AUTH_UNRESOLVED: set ANTHROPIC_AUTH_TOKEN or ANTHROPIC_API_KEY", null);

    const body = JSON.stringify({
      model,
      max_tokens: maxTokens,
      temperature,
      // These calls are strict-JSON extraction: thinking is pinned OFF, the shape the measured
      // 16/32/64/128-concurrency cold-slice bench ran (scripts/analysis/direct-warmup-bench.mjs).
      thinking: { type: "disabled" },
      messages: [{ role: "user", content: prompt }],
    });
    let response: { status: number; ok?: boolean; text: () => Promise<string> };
    try {
      response = await fetchFn(`${baseUrl}/v1/messages`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "anthropic-version": WARMUP_HTTP_ANTHROPIC_VERSION,
          // Both spellings are sent: the API reads `x-api-key`, the local Anthropic-compatible
          // gateway accepts `authorization: Bearer` — the same pair the validated bench sends.
          "x-api-key": authToken,
          authorization: `Bearer ${authToken}`,
        },
        body,
        signal: AbortSignal.timeout(Math.max(1, Math.trunc(ctx.timeoutMs))),
      });
    } catch (e) {
      const name = (e as { name?: unknown })?.name;
      if (name === "TimeoutError" || name === "AbortError") {
        return failed(`HTTP_TIMEOUT_AFTER_${Math.max(1, Math.trunc(ctx.timeoutMs))}MS: the direct Anthropic call exceeded its own wall bound`, null);
      }
      return failed(`HTTP_CALL_FAILED: ${(e as Error)?.message ?? String(e)}`, null);
    }
    let text: string;
    try {
      text = await response.text();
    } catch (e) {
      return failed(`HTTP_CALL_FAILED: reading the response body threw — ${(e as Error)?.message ?? String(e)}`, response.status);
    }
    const ok = response.ok ?? (response.status >= 200 && response.status < 300);
    if (response.status === 429) {
      // ⛔ No internal retry, no sleep: the caller's attempt bound and the journal are the retry
      // policy, so a throttle is a NAMED reading instead of a silent wait.
      return failed(`HTTP_429_RATE_LIMITED: ${text.slice(0, 200)}`, 429);
    }
    if (!ok) return failed(`HTTP_${response.status}: ${text.slice(0, 200)}`, response.status);
    let json: unknown;
    try {
      json = JSON.parse(text);
    } catch (e) {
      return failed(`HTTP_BODY_NOT_JSON: ${(e as Error).message}`, response.status);
    }
    const rec = (json && typeof json === "object" ? json : {}) as Record<string, unknown>;
    const blocks = Array.isArray(rec.content) ? rec.content : [];
    const answer = blocks
      .filter((block): block is { type?: unknown; text?: unknown } => Boolean(block) && typeof block === "object")
      .filter((block) => block.type === "text" && typeof block.text === "string")
      .map((block) => String(block.text))
      .join("");
    const tokens = tokenUsageOf(rec.usage);
    if (answer.trim() === "") {
      const stop = typeof rec.stop_reason === "string" ? rec.stop_reason : "unknown";
      return failed(`HTTP_EMPTY_ANSWER: the response carried no text block (stop_reason=${stop})`, response.status);
    }
    const wallMs = now() - startedMs;
    return {
      ok: true,
      body: answer,
      reason: null,
      status: response.status,
      // ONE request/one completion ⇒ one turn. The number is comparable to the Claude Code
      // carrier's `num_turns` because both count model turns for one ask.
      usage: { turns: 1, durationMs: wallMs, costUsd: null },
      argv: null,
      wallMs,
      provenance,
      transport,
      tokens,
    };
  };
}

/** Add one usage READING to another. ⛔ Every component is null-aware: a component nobody reported
 *  stays `null` instead of being summed as a 0 (which would publish 「0 tokens」 for 「not read」). */
function addUsage(target: WarmupUsage, add: WarmupUsage): void {
  const sum = (a: number | null, b: number | null): number | null => (a === null && b === null ? null : (a ?? 0) + (b ?? 0));
  target.turns = sum(target.turns, add.turns);
  target.durationMs = sum(target.durationMs, add.durationMs);
  target.costUsd = sum(target.costUsd, add.costUsd);
  target.tokens = addTokenUsage(target.tokens, add.tokens);
  // A run whose calls reported different price sources reads `mixed` (⛔ never the last one seen).
  target.priceSource = mergePriceSource(target.priceSource, add.priceSource);
  // The unit only exists when a figure does: 「no money reading」 must not carry `"usd"`.
  target.priceUnit = target.costUsd === null ? null : "usd";
}

/** One call's readings as a `WarmupUsage` the aggregation can add — the call seam keeps its tokens
 *  and price provenance OUTSIDE `usage` (they belong to the carrier, not to a stopwatch), so this
 *  is where the two halves are joined exactly once. */
function callUsageOf(result: WarmupCallResult): WarmupUsage {
  return {
    turns: result.usage.turns,
    durationMs: result.usage.durationMs,
    costUsd: result.usage.costUsd,
    tokens: result.tokens ?? null,
    priceSource: priceSourceOfCall(result),
    priceUnit: result.usage.costUsd === null ? null : "usd",
    notes: [],
  };
}

// The pid liveness probe is the kernel leaf (routine `architecture-analysis` finding
// `dup-semantic-warmup-coordinator-forked-helpers`): this module's local `isPidAlive` was a forked
// copy of it (EPERM must read as ALIVE — see `kernel/pid-alive.ts`).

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

  // ── the FROZEN prompt variant, read off the run's own contract ───────────────────────────────
  // ⛔ Not re-read from the config: the contract was frozen at `start`, and a config edit mid-run
  // must not change the prompt text under a namespace that was already fixed — that would split one
  // run between two texts while every object still claimed one namespace. The reverse lookup is
  // therefore also a fail-closed check: a schema this build cannot render is a CORRUPT carrier, and
  // the drain refuses rather than caching an answer under a namespace its prompt does not match.
  const promptVariant = promptVariantForSchema(read.run.contract.promptSchema);
  if (promptVariant === null) {
    const reason = `the run's frozen contract carries promptSchema ${JSON.stringify(read.run.contract.promptSchema)}, which this build cannot attribute to a registered prompt variant — refusing to extract (the answer would be cached under a namespace the prompt does not render)`;
    const failed = mutateWarmupRun(root, runId, (r) => { r.state = "failed"; r.terminalReason = "prompt-schema-unrecognized"; }, now);
    return { evaluated: false, state: "failed", terminalReason: "prompt-schema-unrecognized", roundsRun: 0, reason, run: failed };
  }

  // ── the single-drain guard: a LIVE runner for this run is a refusal, reported by name ────────
  const priorPid = read.run.runner?.pid ?? null;
  if (priorPid !== null && priorPid !== process.pid && pidAlive(priorPid)) {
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
  /** The provenance of the last call this drain really spent (GOAL-923 S2). Kept here so the run
   *  head records it even though the CALL SEAM — the only party that can resolve a launcher —
   *  reports it per call. `null` until a call reports one. */
  let observedProvenance: SemanticJobProvenance | null = null;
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
  ): Promise<{ callId: string; calls: number; completed: number; failed: number; retry: Array<{ identity: string; reason: string }>; usage: WarmupUsage; okCall: boolean; reason: string | null }> => {
    const callId = `${kind}-${now().getTime()}-${Math.random().toString(36).slice(2, 8)}`;
    // ATTEMPT-START is durable BEFORE the call (the ordering the manifest discipline fixed).
    const startedAt = at();
    for (const item of items) {
      journal({ t: "attempt-start", identity: item.identity, kind, callId, at: startedAt });
      attemptsByIdentity.set(item.identity, attemptsOf(item.identity) + 1);
    }
    const prompt = buildBatchExtractionPrompt(items, { promptVariant });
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
      // ⛔ Recorded on the LEDGER, not only on `run.json`: a `batch` line is the record that a call
      // was spent, and 「what did we spend it as」 must survive the run head being rewritten.
      provenance: result.provenance ?? null,
      // ── HOW it was carried, WHAT it cost in tokens, and WHERE the money figure came from ──────
      // These are the same four readings the call seam reported, written on the line that proves
      // the call happened — so 「exact token/cache provenance」 is answerable per call, not only as
      // a run-level sum that a later rewrite could blur.
      transport: result.transport ?? null,
      tokens: result.tokens ?? null,
      priceSource: priceSourceOfCall(result),
      priceUnit: result.usage.costUsd === null ? null : "usd",
    });
    if (result.provenance) observedProvenance = result.provenance;
    if (!result.ok) {
      const reason = result.reason ?? "CALL_FAILED";
      endAttempts(items.map((item) => ({ identity: item.identity, callId, outcome: "failed" as const, reason, objectId: null })));
      return { callId, calls: 1, completed: 0, failed: items.length, retry: [], usage: callUsageOf(result), okCall: false, reason };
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
    return { callId, calls: 1, completed, failed, retry, usage: callUsageOf(result), okCall: true, reason: null };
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
      usage: emptyWarmupUsage(),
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
      // ⛔ `??` and not `=`: a frozen value (written at creation) is the run's own declaration and
      // outranks a later observation; an absent one is filled by the first call that reports it.
      r.provenance = r.provenance ?? observedProvenance;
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
      r.provenance = r.provenance ?? observedProvenance;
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
  /** WHICH job/role/model this run spends calls as (`null` ⇔ never recorded — ⛔ not 「default」).
   *  Read from the run head, falling back to the journal's last `batch` record so a run whose head
   *  was written before the field existed still reports what its calls really ran as. */
  provenance: SemanticJobProvenance | null;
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
  /** The four EXACT token/cache readings this run's completed calls reported, summed — the reading
   *  an operator comparing carriers (or reconciling a bill) needs, straight off the ledger.
   *  ⛔ `null` ⇔ nothing was reported; never a zero-filled object. Read the pair together with
   *  `tokensReason`, which names every component that is missing or was reported by only some
   *  calls (in which case the sum is a LOWER BOUND, not a total). */
  tokens: WarmupTokenUsage | null;
  tokensReason: string | null;
  /** Every carrier this run's calls were carried over, sorted. Two entries ⇔ a resume changed the
   *  carrier (⛔ never flattened to whichever ran last). Empty ⇔ no call recorded a transport. */
  transports: SemanticTransport[];
  /** WHERE `usage.costUsd` came from and in what unit — see {@link WarmupPriceSource}. `null` ⇔ no
   *  call has recorded a carrier yet. `priceReason` is the sentence that goes with it, so a reader
   *  cannot mistake the launcher's fallback estimate for the provider's price. */
  priceSource: WarmupPriceSource | null;
  priceUnit: WarmupPriceUnit | null;
  priceReason: string | null;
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
  // The LEDGER's own token reading — not the run head's. A call's exact reading is written ONCE on
  // its `batch` line and never rewritten, so the journal is the authority for 「what did this run
  // really spend」; the head's sum is a convenience that a rewritten head can lose. The reason
  // travels with the reading: a component reported by only some calls makes the sum a LOWER BOUND.
  const ledgerTokens = tokenReadingOf(fold.tokens, fold.tokensReported.calls, fold.tokensReported, {
    completed: Math.max(0, fold.batches - fold.failedUnreportedCalls),
    failedUnreported: fold.failedUnreportedCalls,
  });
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
      // The head's frozen declaration first, else what the ledger says the calls really ran as.
      provenance: run.provenance ?? fold.provenance,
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
      // The run head first (it carries the frozen/observed declaration), then the LEDGER for the
      // readings a head written before these fields existed cannot carry. `tokenReadingOf` turns
      // 「the sum」 into 「the sum, and whether it is a total」 — ⛔ a partial sum is never published
      // bare, and a component nobody reported stays null with the reason naming it.
      usage: {
        turns: run.usage.turns ?? null,
        durationMs: run.usage.durationMs ?? null,
        costUsd: run.usage.costUsd ?? null,
        tokens: run.usage.tokens ?? ledgerTokens.tokens,
        priceSource: run.usage.priceSource ?? fold.priceSource,
        priceUnit: run.usage.priceUnit ?? fold.priceUnit,
        notes: run.usage.notes ?? [],
      },
      tokens: ledgerTokens.tokens,
      tokensReason: ledgerTokens.tokensReason,
      transports: [...fold.transports],
      priceSource: run.usage.priceSource ?? fold.priceSource,
      priceUnit: run.usage.priceUnit ?? fold.priceUnit,
      priceReason: priceReasonOf(run.usage.priceSource ?? fold.priceSource, run.provenance?.declaredModel ?? fold.provenance?.declaredModel ?? null),
      rounds: run.rounds,
      batchSize: run.config.batchSize,
      maxConcurrency: run.config.maxConcurrency,
      cursor: run.cursor,
      runner: { ...run.runner, alive: run.runner.pid !== null && pidAlive(run.runner.pid) },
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

export function buildWarmupRunnerArgv(prefix: readonly string[], root: string, runId: string, opts: { transport?: WarmupTransport | null } = {}): string[] {
  // The root is pinned ABSOLUTE: the child sets its own cwd, but a `--root .` inherited from the
  // operator's command line would then mean 「the child's cwd」 — one flag, two meanings. Resolving
  // here makes the spawned run independent of how the parent spelled it.
  const argv = [...prefix, "--warmup-drain", runId, "--root", path.resolve(root)];
  // ⛔ The flag is emitted ONLY when a carrier was explicitly asked for: the default invocation's
  // argv stays byte-identical (`claude-code` is the absence of the flag, not a flag with a value).
  if (opts.transport) argv.push("--transport", opts.transport);
  return [...argv, "--json"];
}

/** Start the drain process DETACHED and return immediately with its pid — this is what makes
 *  `semantic warmup start` return a persistent runId IMMEDIATELY (AC5) while the run keeps going. */
export function spawnWarmupRunnerDetached(opts: {
  argvPrefix: readonly string[];
  root: string;
  runId: string;
  transport?: WarmupTransport | null;
}): { pid: number | null; argv: string[]; error: string | null } {
  const argv = buildWarmupRunnerArgv(opts.argvPrefix, opts.root, opts.runId, { transport: opts.transport ?? null });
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
  transport?: WarmupTransport | null;
}): Promise<{ pid: number | null; argv: string[]; status: number | null; stdout: string; stderr: string; error: string | null }> {
  const argv = buildWarmupRunnerArgv(opts.argvPrefix, opts.root, opts.runId, { transport: opts.transport ?? null });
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

// ══════════════════════════════════════════════════════════════════════════════════════════════
// MULTI-WORKSPACE COORDINATION (task gap-quay-multi-workspace-warmup-coordinator, GOAL-920)
//
// ── WHAT PROBLEM THIS ANSWERS ──────────────────────────────────────────────────────────────────
// A workspace-local warmup cap does not multiply: four active projects each configured for
// concurrency 16 could launch 64 Claude subprocesses on one host. `semantic warmup projects` takes
// an EXPLICIT workspace manifest and runs ONE host-level coordinated warmup over it:
//
//   · every workspace keeps its OWN carriers — snapshot / run / journal / cache objects all stay
//     under `<that workspace>/.quay/semantic-cache/`; the coordinator adds a HOST-level run carrier
//     (this module's `warmup-projects/<runId>/`) that records only cross-workspace readings;
//   · two HARD ceilings are shared host-wide: `global_max_concurrency` (16) in total and
//     `workspace_max_concurrency` (8) per workspace. A workspace's declared concurrency is its
//     ceiling; the share it is GUARANTEED under contention is
//     `min(ceiling, floor(globalCap / activeWorkspaces))`; slots it does not ask for are LENT to the
//     others (the runtime half of that rule is plugin/scripts/semantic-warmup-global-slot.ts);
//   · the per-workspace warmup run stays AUTHORITATIVE for its own extraction attempts. The
//     coordinator never keeps a second copy of 「which sections are done」: restarting it reads each
//     workspace's own journal, so a resumed coordinated run replays NOTHING it already completed;
//   · a workspace that cannot be read is an independent NOT-EVALUATED row (its own name + reason)
//     and the other workspaces proceed; a DUPLICATE realpath root is refused outright (two names
//     for one store would make per-workspace fairness and per-workspace carriers ambiguous);
//   · a frozen root is pinned by REALPATH. A symlink retargeted between `start` and `resume` is
//     named (`root-retargeted`) and that workspace is isolated — the coordinator never silently
//     warms a different tree under the same name.
//
// ── WHAT IT REFUSES TO DO ─────────────────────────────────────────────────────────────────────
// No billing, tenant, user identity, cost policy or budget ledger. `projects plan` makes ZERO model
// calls and writes NOTHING; `projects start` freezes the host manifest and hands the drain to the
// plugin coordinator process (the launcher boundary — `packages/**` never imports `plugin/**`).
//
// ── THE FOUR STATES THAT MUST NOT COLLAPSE (硬规则 3b) ─────────────────────────────────────────
//   refused          the MANIFEST is unusable (duplicate realpath / duplicate name / no usable
//                    workspace) — nothing is started, and the named cause is the reading.
//   not-evaluated    a workspace could not be READ (missing config, unreadable task store). It is a
//                    NAMED row, never silently absent and never a 0-section success.
//   incomplete       the workspace ran but has unresolved eligible sections (its own coverage is
//                    false, or its post-run eligible count is non-zero, or it was not measured).
//   complete         the run completed AND every frozen target has a cached object AND the
//                    post-run eligible count is EXACTLY zero. Anything else is never rendered so.

// ── names, carriers, defaults ─────────────────────────────────────────────────────────────────
export const SEMANTIC_WARMUP_PROJECTS_MANIFEST_SCHEMA = "quay-semantic-warmup-projects-manifest/v1";
// `SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA` / `SEMANTIC_WARMUP_PROJECTS_DIR_REL` are re-exported from
// the carrier leaf below `cli/` (see the import block at the top).

/** The host-wide ceiling: how many model calls ONE coordinated run may keep in flight. */
export const DEFAULT_PROJECTS_GLOBAL_MAX_CONCURRENCY = 16;
/** The per-workspace ceiling, whatever the global cap still allows. */
export const DEFAULT_PROJECTS_WORKSPACE_MAX_CONCURRENCY = 8;

export const PROJECTS_VERBS = ["plan", "start", "status", "pause", "resume", "cancel"] as const;
export type ProjectsVerb = (typeof PROJECTS_VERBS)[number];

/** The plugin process that owns the launcher for a coordinated run (the same process boundary the
 *  single-workspace drain uses: `packages/**` must not import `plugin/**`). */
export const SEMANTIC_WARMUP_COORDINATOR_SCRIPT = "scripts/semantic-warmup-coordinator.ts";

// ── the manifest ──────────────────────────────────────────────────────────────────────────────
export interface ProjectsManifestEntrySpec {
  index: number;
  name: string | null;
  root: string;
  servedModel: string | null;
  maxConcurrency: number | null;
  enabled: boolean;
}

export interface ProjectsManifestDocument {
  schema: string;
  sourcePath: string;
  globalMaxConcurrency: number;
  workspaceMaxConcurrency: number;
  batchSize: number;
  entries: ProjectsManifestEntrySpec[];
}

export interface ProjectsManifestRead {
  present: boolean;
  document: ProjectsManifestDocument | null;
  error: string | null;
}

function positiveIntField(raw: unknown, name: string): { value: number | null; error: string | null } {
  if (raw === undefined || raw === null) return { value: null, error: null };
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : NaN;
  if (!Number.isFinite(n) || !Number.isInteger(n) || n <= 0) {
    return { value: null, error: `\`${name}\` must be a positive integer (got ${JSON.stringify(raw)})` };
  }
  return { value: n, error: null };
}

/** Accept the two spellings an operator may plausibly write (`global_max_concurrency` in the
 *  config.yml idiom, `globalMaxConcurrency` in the JSON idiom). Both name the SAME field; a
 *  manifest that carries both is a contract error (two values for one number). */
function pairedField(doc: Record<string, unknown>, snake: string, camel: string): unknown {
  const a = doc[snake];
  const b = doc[camel];
  if (a !== undefined && b !== undefined && a !== b) {
    throw new Error(`manifest carries both \`${snake}\` and \`${camel}\` with different values`);
  }
  return a !== undefined ? a : b;
}

/**
 * Read a workspace manifest. JSON is the canonical form; YAML is accepted because a quay operator
 * already lives in `.yml` files and a manifest that cannot be written next to them would be a
 * needless constraint. An unreadable/unparseable manifest is a NAMED error, never an empty list.
 */
export async function readProjectsManifest(manifestPath: string): Promise<ProjectsManifestRead> {
  const file = path.resolve(manifestPath);
  if (!fs.existsSync(file)) return { present: false, document: null, error: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { present: true, document: null, error: `manifest unreadable: ${file} — ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (jsonError) {
    try {
      const { parse: parseYaml } = await import("yaml");
      parsed = parseYaml(raw);
    } catch (yamlError) {
      return {
        present: true,
        document: null,
        error: `manifest is neither valid JSON nor valid YAML: ${file} — JSON: ${(jsonError as Error).message}; YAML: ${(yamlError as Error).message}`,
      };
    }
  }
  try {
    return { present: true, document: normalizeProjectsManifest(parsed, file), error: null };
  } catch (e) {
    return { present: true, document: null, error: `manifest ${file} is malformed: ${(e as Error).message}` };
  }
}

/** Normalise the two accepted manifest spellings into ONE document shape — or throw with a named
 *  cause (the caller turns the throw into a refusal carrying that text). */
export function normalizeProjectsManifest(parsed: unknown, sourcePath: string): ProjectsManifestDocument {
  const rawList = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === "object"
      ? ((parsed as Record<string, unknown>)["workspaces"] ?? (parsed as Record<string, unknown>)["projects"])
      : undefined;
  if (!Array.isArray(rawList) || rawList.length === 0) {
    throw new Error("a workspace manifest must be a non-empty list, or an object carrying a non-empty `workspaces` list");
  }
  const container = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  const globalRaw = pairedField(container, "global_max_concurrency", "globalMaxConcurrency");
  const workspaceRaw = pairedField(container, "workspace_max_concurrency", "workspaceMaxConcurrency");
  const batchRaw = pairedField(container, "batch_size", "batchSize");
  const schemaRaw = container["schema"];
  if (schemaRaw !== undefined && schemaRaw !== SEMANTIC_WARMUP_PROJECTS_MANIFEST_SCHEMA) {
    throw new Error(`unsupported manifest schema ${JSON.stringify(schemaRaw)} (expected ${SEMANTIC_WARMUP_PROJECTS_MANIFEST_SCHEMA})`);
  }
  const globalMax = positiveIntField(globalRaw, "global_max_concurrency");
  if (globalMax.error) throw new Error(globalMax.error);
  const workspaceMax = positiveIntField(workspaceRaw, "workspace_max_concurrency");
  if (workspaceMax.error) throw new Error(workspaceMax.error);
  const batch = positiveIntField(batchRaw, "batch_size");
  if (batch.error) throw new Error(batch.error);
  const entries: ProjectsManifestEntrySpec[] = [];
  rawList.forEach((item, index) => {
    if (typeof item === "string") {
      entries.push({ index, name: null, root: item, servedModel: null, maxConcurrency: null, enabled: true });
      return;
    }
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      throw new Error(`workspace entry #${index} must be a root string or an object {name, root, served_model, max_concurrency, enabled}`);
    }
    const rec = item as Record<string, unknown>;
    const root = rec["root"];
    if (typeof root !== "string" || root.trim() === "") throw new Error(`workspace entry #${index} carries no \`root\` string`);
    const name = rec["name"];
    if (name !== undefined && (typeof name !== "string" || name.trim() === "")) throw new Error(`workspace entry #${index} has an empty \`name\``);
    const modelRaw = pairedField(rec, "served_model", "servedModel");
    if (modelRaw !== undefined && (typeof modelRaw !== "string" || modelRaw.trim() === "")) throw new Error(`workspace entry #${index} has an empty \`served_model\``);
    const concRaw = pairedField(rec, "max_concurrency", "maxConcurrency");
    const conc = positiveIntField(concRaw, `workspaces[${index}].max_concurrency`);
    if (conc.error) throw new Error(conc.error);
    const enabled = rec["enabled"];
    if (enabled !== undefined && typeof enabled !== "boolean") throw new Error(`workspace entry #${index} has a non-boolean \`enabled\``);
    entries.push({
      index,
      name: typeof name === "string" ? name.trim() : null,
      root: root.trim(),
      servedModel: typeof modelRaw === "string" ? modelRaw.trim() : null,
      maxConcurrency: conc.value,
      enabled: enabled !== false,
    });
  });
  return {
    schema: SEMANTIC_WARMUP_PROJECTS_MANIFEST_SCHEMA,
    sourcePath,
    globalMaxConcurrency: globalMax.value ?? DEFAULT_PROJECTS_GLOBAL_MAX_CONCURRENCY,
    workspaceMaxConcurrency: workspaceMax.value ?? DEFAULT_PROJECTS_WORKSPACE_MAX_CONCURRENCY,
    batchSize: batch.value ?? DEFAULT_WARMUP_BATCH_SIZE,
    entries,
  };
}

// ── canonicalisation ─────────────────────────────────────────────────────────────────────────
export interface CanonicalProjectsWorkspace {
  index: number;
  name: string;
  nameSource: "manifest" | "root-basename";
  rootGiven: string;
  realRoot: string;
  /** true when the declared root is a symlink (or a path with one in it) — the pin is the realpath. */
  symlinked: boolean;
  servedModel: string;
  modelSource: "manifest" | "workspace-config" | "unassigned";
  requestedConcurrency: number;
  concurrencySource: "manifest" | "workspace-config" | "default";
  /** The guaranteed share under full contention = min(ceiling, floor(globalCap/active)). */
  effectiveConcurrency: number;
  /** The maximum this workspace may reach when the others are idle (lending). */
  ceiling: number;
  provider: string | null;
}

// `ProjectsNotEvaluatedRow` / `ProjectsRefusal` are re-exported from the carrier leaf below `cli/`.

export interface CanonicalProjectsManifest {
  manifestPath: string;
  globalMaxConcurrency: number;
  workspaceMaxConcurrency: number;
  batchSize: number;
  workspaces: CanonicalProjectsWorkspace[];
  notEvaluated: ProjectsNotEvaluatedRow[];
  excluded: ProjectsManifestExclusion[];
  refusals: ProjectsRefusal[];
  evaluated: boolean;
  reason: string | null;
}

export interface CanonicalizeProjectsOptions {
  manifestPath: string;
  /** The workspace the command runs in (its config resolved the host root). Recorded so a reader
   *  can tell whether the host workspace is itself one of the coordinated projects. */
  now?: () => Date;
}

/** Workspace-local declarations this surface reads from a project's OWN `.quay/config.yml`:
 *  `loop.semantic_warmup.served_model` (the cache namespace) and
 *  `loop.semantic_warmup.max_concurrency` (the concurrency the project asks for). Absent ⇒ the
 *  documented defaults; a present-but-invalid value is a NAMED not-evaluated row, never coerced. */
interface WorkspaceWarmupDeclaration {
  servedModel: string | null;
  maxConcurrency: number | null;
  error: string | null;
}

async function readWorkspaceDeclaration(root: string): Promise<WorkspaceWarmupDeclaration> {
  const { loadConfig } = await import("../config.ts");
  let cfg: { config: Record<string, unknown>; configPath?: string };
  try {
    cfg = loadConfig(root) as unknown as { config: Record<string, unknown>; configPath?: string };
  } catch (e) {
    return { servedModel: null, maxConcurrency: null, error: (e as Error).message };
  }
  // The served model is read by the ONE canonical reader (task gap-semantic-report-namespace-
  // alignment) — this module must not spell the key/default a second time. A present-but-invalid
  // value keeps its named error, which `canonicalizeProjects` turns into an `invalid-workspace-
  // config` row rather than silently defaulting.
  const canonical = parseCanonicalServedModel(cfg.config, cfg.configPath);
  if (canonical.error !== null) return { servedModel: null, maxConcurrency: null, error: canonical.error };
  const loop = (cfg.config as Record<string, unknown>)["loop"];
  const section = loop && typeof loop === "object" ? (loop as Record<string, unknown>)["semantic_warmup"] : undefined;
  if (section === undefined || section === null) return { servedModel: null, maxConcurrency: null, error: null };
  if (typeof section !== "object" || Array.isArray(section)) {
    return { servedModel: null, maxConcurrency: null, error: "`loop.semantic_warmup` must be a mapping" };
  }
  const rec = section as Record<string, unknown>;
  const concurrency = positiveIntField(rec["max_concurrency"], "loop.semantic_warmup.max_concurrency");
  if (concurrency.error) return { servedModel: null, maxConcurrency: null, error: concurrency.error };
  return {
    servedModel: canonical.source === "declared" ? canonical.servedModel : null,
    maxConcurrency: concurrency.value,
    error: null,
  };
}

/**
 * The guaranteed share a workspace gets when every active workspace wants its ceiling.
 *
 * ⛔ This is the ONE definition of the plan document's `effectiveConcurrency`; the runtime
 * scheduler (plugin/scripts/semantic-warmup-global-slot.ts) enforces it by LEVELING (fewest
 * in-flight admitted first), not by reserving a fixed slice — which is exactly what makes lending
 * possible once the others go idle.
 */
export function effectiveWorkspaceConcurrency(
  requested: number,
  opts: { globalCap: number; workspaceCap: number; activeWorkspaces: number },
): { ceiling: number; effective: number; fairShare: number } {
  const ceiling = Math.max(1, Math.min(Math.trunc(requested), Math.trunc(opts.workspaceCap)));
  const active = Math.max(1, Math.trunc(opts.activeWorkspaces));
  const fairShare = Math.max(1, Math.floor(Math.trunc(opts.globalCap) / active));
  return { ceiling, effective: Math.max(1, Math.min(ceiling, fairShare)), fairShare };
}

/** Structural + config-level canonicalisation. PURE apart from filesystem reads (`realpath`,
 *  `stat`, the workspace's own config) — no model call, no write, no provider connection. The
 *  task-store readability reading belongs to the PLAN step (it needs the Provider ABI). */
export async function canonicalizeProjectsManifest(
  document: ProjectsManifestDocument,
  opts: CanonicalizeProjectsOptions,
): Promise<CanonicalProjectsManifest> {
  const refusals: ProjectsRefusal[] = [];
  const notEvaluated: ProjectsNotEvaluatedRow[] = [];
  const excluded: CanonicalProjectsManifest["excluded"] = [];
  const seen = new Map<string, Array<{ index: number; rootGiven: string }>>();
  const byRealRoot = new Map<string, { index: number; name: string; rootGiven: string; realRoot: string; symlinked: boolean }>();

  for (const entry of document.entries) {
    const rootGiven = String(entry.root ?? "").trim();
    const fallbackName = rootGiven === "" ? `entry-${entry.index}` : path.basename(rootGiven);
    if (rootGiven === "") {
      notEvaluated.push({ index: entry.index, name: fallbackName, rootGiven, code: "unreadable-root", reason: "the manifest entry carries no `root`" });
      continue;
    }
    let realRoot: string;
    try {
      realRoot = fs.realpathSync(path.resolve(rootGiven));
    } catch (e) {
      notEvaluated.push({ index: entry.index, name: fallbackName, rootGiven, code: "unreadable-root", reason: `root does not resolve: ${(e as Error).message}` });
      continue;
    }
    let stat: fs.Stats;
    try {
      stat = fs.statSync(realRoot);
    } catch (e) {
      notEvaluated.push({ index: entry.index, name: fallbackName, rootGiven, code: "unreadable-root", reason: `root is unreadable: ${(e as Error).message}` });
      continue;
    }
    if (!stat.isDirectory()) {
      notEvaluated.push({ index: entry.index, name: fallbackName, rootGiven, code: "not-a-directory", reason: `root is not a directory: ${realRoot}` });
      continue;
    }
    if (entry.enabled === false) {
      excluded.push({ index: entry.index, name: entry.name ?? fallbackName, rootGiven, reason: "the manifest marks this workspace enabled:false" });
      continue;
    }
    const group = seen.get(realRoot) ?? [];
    group.push({ index: entry.index, rootGiven });
    seen.set(realRoot, group);
    byRealRoot.set(realRoot, { index: entry.index, name: entry.name ?? fallbackName, rootGiven, realRoot, symlinked: path.resolve(rootGiven) !== realRoot });
  }

  // ── duplicate REALPATHS are refused outright ────────────────────────────────────────────────
  // Two names for one store would (a) let the same section set be counted twice in the slot plan
  // and (b) make 「this workspace's carriers」 ambiguous. This is a manifest defect, not a project
  // that happens to be broken — so no run may start.
  for (const [realRoot, group] of seen) {
    if (group.length > 1) {
      refusals.push({
        code: "duplicate-realpath",
        reason: `${group.length} manifest entries resolve to the same real path ${realRoot} — one workspace may appear once`,
        entries: group.map((g) => g.index),
        roots: group.map((g) => g.rootGiven),
      });
    }
  }

  // ── per-workspace config / declarations ─────────────────────────────────────────────────────
  const accepted: Array<Omit<CanonicalProjectsWorkspace, "effectiveConcurrency" | "ceiling">> = [];
  for (const [realRoot, rec] of byRealRoot) {
    if ((seen.get(realRoot) ?? []).length > 1) continue; // already refused by name
    const configFile = path.join(realRoot, ".quay", "config.yml");
    if (!fs.existsSync(configFile)) {
      notEvaluated.push({ index: rec.index, name: rec.name, rootGiven: rec.rootGiven, code: "no-workspace-config", reason: `no ${configFile} — this root is not a quay workspace` });
      continue;
    }
    const decl = await readWorkspaceDeclaration(realRoot);
    if (decl.error !== null) {
      const code = decl.error.includes("no .quay/config.yml") ? "no-workspace-config" : decl.error.includes("YAML") || decl.error.includes("mapping") || decl.error.includes("must be") ? "invalid-workspace-config" : "unreadable-workspace-config";
      notEvaluated.push({ index: rec.index, name: rec.name, rootGiven: rec.rootGiven, code, reason: decl.error });
      continue;
    }
    const manifestEntry = document.entries.find((e) => e.index === rec.index);
    const servedModel = manifestEntry?.servedModel ?? decl.servedModel ?? DEFAULT_CANONICAL_SERVED_MODEL;
    const modelSource: CanonicalProjectsWorkspace["modelSource"] = manifestEntry?.servedModel ? "manifest" : decl.servedModel ? "workspace-config" : "unassigned";
    const requested = manifestEntry?.maxConcurrency ?? decl.maxConcurrency ?? DEFAULT_WARMUP_MAX_CONCURRENCY;
    const concurrencySource: CanonicalProjectsWorkspace["concurrencySource"] = manifestEntry?.maxConcurrency ? "manifest" : decl.maxConcurrency ? "workspace-config" : "default";
    accepted.push({
      index: rec.index,
      name: rec.name,
      nameSource: manifestEntry?.name ? "manifest" : "root-basename",
      rootGiven: rec.rootGiven,
      realRoot,
      symlinked: rec.symlinked,
      servedModel,
      modelSource,
      requestedConcurrency: requested,
      concurrencySource,
      provider: null,
    });
  }
  accepted.sort((a, b) => a.index - b.index);

  // ── duplicate NAMES (after defaults) are refused too: a row name is the operator's handle ───
  const nameCounts = new Map<string, number[]>();
  for (const ws of accepted) {
    const list = nameCounts.get(ws.name) ?? [];
    list.push(ws.index);
    nameCounts.set(ws.name, list);
  }
  for (const [name, indices] of nameCounts) {
    if (indices.length > 1) {
      refusals.push({
        code: "duplicate-name",
        reason: `${indices.length} manifest entries are named "${name}" — a coordinated run's per-workspace rows must be distinguishable`,
        entries: indices,
        roots: accepted.filter((w) => w.name === name).map((w) => w.rootGiven),
      });
    }
  }

  const activeWorkspaces = accepted.length;
  const workspaces: CanonicalProjectsWorkspace[] = accepted.map((ws) => {
    const { ceiling, effective } = effectiveWorkspaceConcurrency(ws.requestedConcurrency, {
      globalCap: document.globalMaxConcurrency,
      workspaceCap: document.workspaceMaxConcurrency,
      activeWorkspaces,
    });
    return { ...ws, ceiling, effectiveConcurrency: effective };
  });

  const refusedNames = new Set(refusals.flatMap((r) => r.entries));
  const usable = workspaces.filter((w) => !refusedNames.has(w.index));
  const evaluated = refusals.length === 0 && usable.length > 0;
  const reason = refusals.length > 0
    ? refusals.map((r) => `${r.code}: ${r.reason}`).join("; ")
    : usable.length === 0
      ? `no usable workspace: ${notEvaluated.length} not-evaluated row(s) (${notEvaluated.map((r) => `${r.name}: ${r.code}`).join(", ")})`
      : null;
  return {
    manifestPath: opts.manifestPath,
    globalMaxConcurrency: document.globalMaxConcurrency,
    workspaceMaxConcurrency: document.workspaceMaxConcurrency,
    batchSize: document.batchSize,
    workspaces,
    notEvaluated,
    excluded,
    refusals,
    evaluated,
    reason,
  };
}

// ── the plan (ZERO model calls, ZERO writes) ─────────────────────────────────────────────────
// `ProjectsWorkspaceRead` / `ProjectsWorkspaceReader` / `readWorkspaceViaProvider` are imported
// above from `../workspace-read.ts` (ONE body, shared with the host-level coordinator).

export interface ProjectsPlanWorkspaceRow {
  index: number;
  name: string;
  rootGiven: string;
  realRoot: string;
  symlinked: boolean;
  provider: string | null;
  servedModel: string;
  modelSource: CanonicalProjectsWorkspace["modelSource"];
  requestedConcurrency: number;
  concurrencySource: CanonicalProjectsWorkspace["concurrencySource"];
  effectiveConcurrency: number;
  ceiling: number;
  contract: WarmupContract;
  counts: WarmupSnapshotCounts;
  cache: { eligible: number; hit: number; miss: number; coverage: number | null };
  batchSize: number;
  estimatedCalls: number;
  orderPreview: WarmupPlanDocument["orderPreview"];
  evaluated: boolean;
  reason: string | null;
}

export interface ProjectsSlotPlan {
  globalMaxConcurrency: number;
  workspaceMaxConcurrency: number;
  activeWorkspaces: number;
  fairSharePerWorkspace: number;
  sumRequested: number;
  sumEffective: number;
  sumCeiling: number;
  /** What binds the aggregate: the host-wide cap, the per-workspace cap, or nothing. */
  boundBy: "global-cap" | "workspace-cap" | "none";
  note: string;
}

export interface ProjectsPlanDocument {
  command: "semantic warmup projects plan";
  schema: "quay-semantic-warmup-projects-plan/v1";
  generatedAt: string;
  hostRoot: string;
  manifestPath: string;
  globalMaxConcurrency: number;
  workspaceMaxConcurrency: number;
  batchSize: number;
  workspaces: ProjectsPlanWorkspaceRow[];
  notEvaluated: ProjectsNotEvaluatedRow[];
  excluded: CanonicalProjectsManifest["excluded"];
  refusals: ProjectsRefusal[];
  slotPlan: ProjectsSlotPlan;
  totals: { workspaces: number; evaluated: number; notEvaluated: number; eligibleSections: number; cacheHit: number; estimatedCalls: number };
  /** `projects plan` writes NOTHING and calls NO model — both are declared, and the carrier
   *  absence is what a reader can verify (the run directory does not exist after a plan). */
  writes: 0;
  modelCalls: 0;
  /** Whether each workspace's Claude role/model was RESOLVED for this plan. The plugin side owns
   *  `.quay/profiles.yml`, so when the coordinator cannot be run this is explicitly `false` with a
   *  reason — never silently omitted (a plan that did not look must not read as one that did). */
  launcherResolution?: { evaluated: boolean; reason: string | null };
  evaluated: boolean;
  reason: string | null;
}

export interface ProjectsPlanOptions {
  hostRoot: string;
  manifest: CanonicalProjectsManifest;
  readWorkspace?: ProjectsWorkspaceReader;
  now?: () => Date;
}

export async function planWarmupProjects(opts: ProjectsPlanOptions): Promise<ProjectsPlanDocument> {
  const now = opts.now ?? (() => new Date());
  const read = opts.readWorkspace ?? readWorkspaceViaProvider;
  const manifest = opts.manifest;
  const rows: ProjectsPlanWorkspaceRow[] = [];
  const notEvaluated: ProjectsNotEvaluatedRow[] = [...manifest.notEvaluated];
  for (const ws of manifest.workspaces) {
    if (manifest.refusals.some((r) => r.entries.includes(ws.index))) continue;
    const contract: WarmupContract = {
      servedModel: ws.servedModel,
      extractionContract: EXTRACTION_CONTRACT_VERSION,
      promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
      canonicalizationVersion: CANONICALIZATION_VERSION,
    };
    const base = {
      index: ws.index,
      name: ws.name,
      rootGiven: ws.rootGiven,
      realRoot: ws.realRoot,
      symlinked: ws.symlinked,
      provider: ws.provider,
      servedModel: ws.servedModel,
      modelSource: ws.modelSource,
      requestedConcurrency: ws.requestedConcurrency,
      concurrencySource: ws.concurrencySource,
      effectiveConcurrency: ws.effectiveConcurrency,
      ceiling: ws.ceiling,
      contract,
      batchSize: manifest.batchSize,
    };
    const readResult = await read(ws);
    if (!readResult.ok) {
      notEvaluated.push({ index: ws.index, name: ws.name, rootGiven: ws.rootGiven, code: "unreadable-task-store", reason: readResult.reason ?? "the Provider could not be read" });
      rows.push({
        ...base,
        provider: readResult.provider,
        counts: scanCountsOf({ tasks: 0, tasksWithoutShape: 0, sections: 0, hit: 0, miss: 0, dangling: 0, deferred: 0, tombstoned: 0, completedFromManifest: 0, completedFromManifestIdentities: [] }, 0),
        cache: { eligible: 0, hit: 0, miss: 0, coverage: null },
        estimatedCalls: 0,
        orderPreview: [],
        evaluated: false,
        reason: readResult.reason ?? "the Provider could not be read",
      });
      continue;
    }
    const plan = planWarmup({ root: ws.realRoot, tasks: readResult.tasks, servedModel: ws.servedModel, batchSize: manifest.batchSize, snapshotSource: readResult.provider ?? undefined, now });
    const missAndHit = plan.counts.hit + plan.counts.miss;
    rows.push({
      ...base,
      provider: readResult.provider,
      counts: plan.counts,
      cache: { eligible: plan.counts.eligible, hit: plan.counts.hit, miss: plan.counts.miss, coverage: missAndHit === 0 ? null : Number((plan.counts.hit / missAndHit).toFixed(4)) },
      estimatedCalls: plan.estimatedCalls,
      orderPreview: plan.orderPreview,
      evaluated: plan.evaluated,
      reason: plan.reason,
    });
    if (!plan.evaluated) {
      notEvaluated.push({ index: ws.index, name: ws.name, rootGiven: ws.rootGiven, code: "unreadable-task-store", reason: plan.reason ?? "the workspace plan was not evaluated" });
    }
  }
  const active = rows.filter((r) => r.evaluated);
  const fairShare = Math.max(1, Math.floor(manifest.globalMaxConcurrency / Math.max(1, active.length)));
  const sumRequested = active.reduce((n, r) => n + r.requestedConcurrency, 0);
  const sumEffective = active.reduce((n, r) => n + r.effectiveConcurrency, 0);
  const sumCeiling = active.reduce((n, r) => n + r.ceiling, 0);
  const boundBy: ProjectsSlotPlan["boundBy"] = sumEffective > manifest.globalMaxConcurrency
    ? "global-cap"
    : sumCeiling > manifest.globalMaxConcurrency
      ? "global-cap"
      : active.some((r) => r.ceiling < r.requestedConcurrency)
        ? "workspace-cap"
        : "none";
  const slotPlan: ProjectsSlotPlan = {
    globalMaxConcurrency: manifest.globalMaxConcurrency,
    workspaceMaxConcurrency: manifest.workspaceMaxConcurrency,
    activeWorkspaces: active.length,
    fairSharePerWorkspace: fairShare,
    sumRequested,
    sumEffective,
    sumCeiling,
    boundBy,
    note:
      boundBy === "global-cap"
        ? `the ${manifest.globalMaxConcurrency} host-wide cap binds: ${active.length} workspace(s) ask for ${sumRequested} call(s) in flight and may reach ${sumCeiling}; each is guaranteed ${fairShare}, and idle slots are lent up to its own ceiling`
        : boundBy === "workspace-cap"
          ? `the ${manifest.workspaceMaxConcurrency}/workspace cap binds before the ${manifest.globalMaxConcurrency} host-wide one`
          : `no cap binds: the coordinated set asks for ${sumRequested} call(s) in flight, under both ceilings`,
  };
  const eligibleSections = active.reduce((n, r) => n + r.counts.eligible, 0);
  const cacheHit = active.reduce((n, r) => n + r.counts.hit, 0);
  const estimatedCalls = active.reduce((n, r) => n + r.estimatedCalls, 0);
  const evaluated = manifest.refusals.length === 0 && active.length > 0;
  return {
    command: "semantic warmup projects plan",
    schema: "quay-semantic-warmup-projects-plan/v1",
    generatedAt: now().toISOString(),
    hostRoot: opts.hostRoot,
    manifestPath: manifest.manifestPath,
    globalMaxConcurrency: manifest.globalMaxConcurrency,
    workspaceMaxConcurrency: manifest.workspaceMaxConcurrency,
    batchSize: manifest.batchSize,
    workspaces: rows,
    notEvaluated,
    excluded: manifest.excluded,
    refusals: manifest.refusals,
    slotPlan,
    totals: {
      workspaces: rows.length,
      evaluated: active.length,
      // EVERY named not-evaluated row (a root that could not be resolved at all is as much a
      // not-evaluated reading as one whose task store refused to open).
      notEvaluated: notEvaluated.length,
      eligibleSections,
      cacheHit,
      estimatedCalls,
    },
    writes: 0,
    modelCalls: 0,
    evaluated,
    reason: manifest.refusals.length > 0 ? manifest.refusals.map((r) => `${r.code}: ${r.reason}`).join("; ") : active.length === 0 ? "no workspace could be evaluated" : null,
  };
}

export interface CreateProjectsRunOptions {
  hostRoot: string;
  manifest: CanonicalProjectsManifest;
  manifestPath: string;
  runId?: string;
  batchSize?: number;
  maxRounds?: number | null;
  callBudget?: number | null;
  now?: () => Date;
}

/** Freeze the host-level run. ⛔ Nothing is started here: this is the manifest the coordinator and
 *  every later `status` / `resume` reads, and it is written ONCE (roots are pinned by realpath). */
export function createProjectsRun(opts: CreateProjectsRunOptions): { runId: string; run: ProjectsRunDocument } {
  const now = opts.now ?? (() => new Date());
  const createdAt = now().toISOString();
  const runId = opts.runId ?? `wsp-${now().getTime()}-${Math.random().toString(36).slice(2, 8)}`;
  const refusedNames = new Set(opts.manifest.refusals.flatMap((r) => r.entries));
  const workspaces: ProjectsRunWorkspace[] = opts.manifest.workspaces
    .filter((ws) => !refusedNames.has(ws.index))
    .map((ws) => ({
      index: ws.index,
      name: ws.name,
      rootGiven: ws.rootGiven,
      root: ws.realRoot,
      realRoot: ws.realRoot,
      symlinked: ws.symlinked,
      servedModel: ws.servedModel,
      requestedConcurrency: ws.requestedConcurrency,
      effectiveConcurrency: ws.effectiveConcurrency,
      ceiling: ws.ceiling,
      warmupRunId: null,
      state: "pending",
      reason: null,
      launcher: { role: null, model: null, launcher: null, error: null },
      snapshot: null,
      remainingEligible: null,
      progress: null,
      startedAt: null,
      endedAt: null,
    }));
  const run: ProjectsRunDocument = {
    schema: SEMANTIC_WARMUP_PROJECTS_RUN_SCHEMA,
    runId,
    hostRoot: opts.hostRoot,
    manifestPath: opts.manifestPath,
    createdAt,
    updatedAt: createdAt,
    state: "running",
    terminalReason: null,
    config: {
      globalMaxConcurrency: opts.manifest.globalMaxConcurrency,
      workspaceMaxConcurrency: opts.manifest.workspaceMaxConcurrency,
      batchSize: Math.max(1, Math.trunc(opts.batchSize ?? opts.manifest.batchSize)),
      maxRounds: opts.maxRounds ?? null,
      callBudget: opts.callBudget ?? null,
    },
    workspaces,
    notEvaluated: opts.manifest.notEvaluated.map((row) => ({ ...row })),
    excluded: opts.manifest.excluded.map((row) => ({ ...row })),
    refusals: opts.manifest.refusals.map((r) => ({ ...r })),
    readings: {
      peakGlobalInFlight: 0,
      peakPerWorkspace: {},
      admissions: 0,
      maxWaitAdmissions: 0,
      globalMaxConcurrency: opts.manifest.globalMaxConcurrency,
      workspaceMaxConcurrency: opts.manifest.workspaceMaxConcurrency,
    },
    verdict: null,
    summary: null,
    runner: { pid: null, argv: null, startedAt: null, error: null },
    journalRecords: 0,
  };
  fs.mkdirSync(projectsRunDir(opts.hostRoot, runId), { recursive: true });
  writeProjectsRun(opts.hostRoot, run);
  // The journal starts EMPTY — an operator reading a fresh run must not see a previous run's lines.
  fs.writeFileSync(projectsJournalFile(opts.hostRoot, runId), "", "utf8");
  return { runId, run };
}

/**
 * Verify every frozen root still resolves to the realpath it was frozen at. A symlink that now
 * points somewhere else (or a root that no longer resolves) is marked `root-retargeted` for THAT
 * workspace only — the run is never silently pointed at a different tree, and the other
 * workspaces continue.
 */
export function verifyProjectsRunRoots(hostRoot: string, runId: string, opts: { now?: () => Date } = {}): { run: ProjectsRunDocument | null; retargeted: string[] } {
  const now = opts.now ?? (() => new Date());
  const retargeted: string[] = [];
  const run = mutateProjectsRun(hostRoot, runId, (r) => {
    for (const ws of r.workspaces) {
      if (ws.state === "not-evaluated") continue;
      let resolved: string | null = null;
      try {
        resolved = fs.realpathSync(path.resolve(ws.rootGiven));
      } catch {
        resolved = null;
      }
      if (resolved !== ws.realRoot) {
        ws.state = "root-retargeted";
        ws.reason = resolved === null
          ? `the frozen root no longer resolves: ${ws.rootGiven} (frozen realRoot ${ws.realRoot})`
          : `the frozen root now resolves to ${resolved}, not the frozen realRoot ${ws.realRoot} — refusing to retarget`;
        retargeted.push(ws.name);
      }
    }
  }, now);
  return { run, retargeted };
}

export interface ProjectsLifecycleResult {
  changed: boolean;
  refused: string | null;
  run: ProjectsRunDocument | null;
  present: boolean;
  error: string | null;
  retargeted: string[];
}

export function pauseProjectsRun(hostRoot: string, runId: string, opts: { now?: () => Date } = {}): ProjectsLifecycleResult {
  const now = opts.now ?? (() => new Date());
  const read = readProjectsRun(hostRoot, runId);
  if (!read.present) return { changed: false, refused: null, run: null, present: false, error: null, retargeted: [] };
  if (read.error || !read.run) return { changed: false, refused: null, run: null, present: true, error: read.error, retargeted: [] };
  if (read.run.state === "paused") return { changed: false, refused: null, run: read.run, present: true, error: null, retargeted: [] };
  if (read.run.state !== "running") {
    return { changed: false, refused: `a ${read.run.state} coordinated run cannot be paused`, run: read.run, present: true, error: null, retargeted: [] };
  }
  const run = mutateProjectsRun(hostRoot, runId, (r) => { r.state = "paused"; }, now);
  appendProjectsJournal(hostRoot, runId, { t: "lifecycle", state: "paused", reason: "operator pause", at: now().toISOString() });
  return { changed: true, refused: null, run, present: true, error: null, retargeted: [] };
}

export function cancelProjectsRun(hostRoot: string, runId: string, opts: { reason?: string; now?: () => Date } = {}): ProjectsLifecycleResult {
  const now = opts.now ?? (() => new Date());
  const read = readProjectsRun(hostRoot, runId);
  if (!read.present) return { changed: false, refused: null, run: null, present: false, error: null, retargeted: [] };
  if (read.error || !read.run) return { changed: false, refused: null, run: null, present: true, error: read.error, retargeted: [] };
  if (read.run.state === "cancelled") return { changed: false, refused: null, run: read.run, present: true, error: null, retargeted: [] };
  if (read.run.state === "completed" || read.run.state === "failed") {
    return { changed: false, refused: `a ${read.run.state} coordinated run cannot be cancelled`, run: read.run, present: true, error: null, retargeted: [] };
  }
  const reason = opts.reason && opts.reason.trim() !== "" ? opts.reason.trim() : "operator cancel";
  const run = mutateProjectsRun(hostRoot, runId, (r) => {
    r.state = "cancelled";
    r.terminalReason = "cancelled";
    r.runner = { ...r.runner, error: reason };
  }, now);
  appendProjectsJournal(hostRoot, runId, { t: "lifecycle", state: "cancelled", reason, at: now().toISOString() });
  return { changed: true, refused: null, run, present: true, error: null, retargeted: [] };
}

/**
 * `resume` flips a paused/interrupted coordinated run back to running AFTER re-verifying every
 * frozen root, and returns the retargeted names. ⛔ A CANCELLED run is refused by name (the same
 * discipline the single-workspace resume uses): 「cancelled」 and 「still draining」 must not share a
 * carrier.
 */
export function resumeProjectsRun(hostRoot: string, runId: string, opts: { now?: () => Date } = {}): ProjectsLifecycleResult {
  const now = opts.now ?? (() => new Date());
  const read = readProjectsRun(hostRoot, runId);
  if (!read.present) return { changed: false, refused: null, run: null, present: false, error: null, retargeted: [] };
  if (read.error || !read.run) return { changed: false, refused: null, run: null, present: true, error: read.error, retargeted: [] };
  if (read.run.state === "cancelled") {
    return { changed: false, refused: `coordinated run '${runId}' was cancelled — start a new run instead`, run: read.run, present: true, error: null, retargeted: [] };
  }
  if (read.run.state === "completed") {
    return { changed: false, refused: `coordinated run '${runId}' already completed; start a new run instead`, run: read.run, present: true, error: null, retargeted: [] };
  }
  const verified = verifyProjectsRunRoots(hostRoot, runId, { now });
  const retargeted = verified.retargeted;
  if (read.run.state === "running" && retargeted.length === 0) {
    return { changed: false, refused: null, run: verified.run ?? read.run, present: true, error: null, retargeted };
  }
  const run = read.run.state === "running"
    ? verified.run
    : mutateProjectsRun(hostRoot, runId, (r) => { r.state = "running"; }, now);
  appendProjectsJournal(hostRoot, runId, { t: "lifecycle", state: "running", reason: retargeted.length > 0 ? `operator resume (isolated: ${retargeted.join(", ")})` : "operator resume", at: now().toISOString() });
  return { changed: true, refused: null, run, present: true, error: null, retargeted };
}

// ── status: each workspace's OWN carrier is authoritative ────────────────────────────────────
export interface ProjectsStatusWorkspaceRow {
  name: string;
  realRoot: string;
  warmupRunId: string | null;
  state: ProjectsRunWorkspace["state"];
  reason: string | null;
  runState: WarmupRunDocument["state"] | null;
  completed: number | null;
  total: number | null;
  calls: number | null;
  failed: number | null;
  deferred: number | null;
  coverageComplete: boolean;
  coverageReasons: string[];
  /** The coordinator's post-run reading of how many eligible sections remain. null = NOT MEASURED. */
  remainingEligible: number | null;
  launcher: ProjectsRunWorkspace["launcher"];
}

export interface ProjectsStatusDocument {
  command: "semantic warmup projects status";
  schema: "quay-semantic-warmup-projects-status/v1";
  runId: string;
  state: ProjectsRunDocument["state"];
  terminalReason: string | null;
  createdAt: string;
  updatedAt: string;
  config: ProjectsRunDocument["config"];
  readings: ProjectsRunReadings;
  workspaces: ProjectsStatusWorkspaceRow[];
  notEvaluated: ProjectsNotEvaluatedRow[];
  excluded: CanonicalProjectsManifest["excluded"];
  refusals: ProjectsRefusal[];
  verdict: { complete: string[]; incomplete: string[]; failed: string[]; notEvaluated: string[] };
  /** The coordinator's OWN closing sentence (recorded at run end), reported verbatim. */
  coordinatorSummary: string | null;
  runner: WarmupRunnerRecord & { alive: boolean };
  /** true ONLY when every coordinated workspace is COMPLETE and nothing is unmeasured. */
  complete: boolean;
  evaluated: boolean;
  reason: string | null;
}

export function warmupProjectsStatus(hostRoot: string, runId: string, opts: { now?: () => Date } = {}): { document: ProjectsStatusDocument | null; present: boolean; error: string | null } {
  const read = readProjectsRun(hostRoot, runId);
  if (!read.present) return { document: null, present: false, error: null };
  if (read.error || !read.run) return { document: null, present: true, error: read.error };
  const run = read.run;
  const rows: ProjectsStatusWorkspaceRow[] = run.workspaces.map((ws) => {
    const status = ws.warmupRunId === null ? null : warmupStatus(ws.realRoot, ws.warmupRunId);
    const doc = status?.document ?? null;
    const coverageReasons = doc?.coverage.reasons ?? (ws.warmupRunId === null ? ["no workspace warmup run was created for this workspace"] : [status?.error ?? "the workspace warmup run is unreadable"]);
    let coverageComplete = doc?.coverage.complete === true;
    if (coverageComplete && ws.remainingEligible !== 0) {
      coverageComplete = false;
      coverageReasons.push(ws.remainingEligible === null
        ? "the post-run eligible-section count was NOT MEASURED (a workspace is never complete on an unmeasured reading)"
        : `${ws.remainingEligible} eligible section(s) remain in the workspace after the run`);
    }
    return {
      name: ws.name,
      realRoot: ws.realRoot,
      warmupRunId: ws.warmupRunId,
      state: ws.state,
      reason: ws.reason,
      runState: doc?.state ?? null,
      completed: doc?.completed ?? null,
      total: doc?.total ?? null,
      calls: doc?.calls ?? null,
      failed: doc?.failed ?? null,
      deferred: doc?.deferred ?? null,
      coverageComplete,
      coverageReasons,
      remainingEligible: ws.remainingEligible,
      launcher: ws.launcher,
    };
  });
  const complete = rows.filter((r) => r.state !== "root-retargeted" && r.coverageComplete).map((r) => r.name);
  const failed = rows.filter((r) => r.state === "failed" || r.state === "root-retargeted" || r.state === "cancelled").map((r) => r.name);
  const notEvaluatedNames = run.notEvaluated.map((r) => r.name);
  const incomplete = rows
    .filter((r) => !complete.includes(r.name) && !failed.includes(r.name))
    .map((r) => r.name);
  const allComplete = rows.length > 0 && complete.length === rows.length && run.notEvaluated.length === 0;
  return {
    document: {
      command: "semantic warmup projects status",
      schema: "quay-semantic-warmup-projects-status/v1",
      runId,
      state: run.state,
      terminalReason: run.terminalReason,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      config: run.config,
      readings: run.readings,
      workspaces: rows,
      notEvaluated: run.notEvaluated,
      excluded: run.excluded,
      refusals: run.refusals,
      verdict: { complete, incomplete, failed, notEvaluated: notEvaluatedNames },
      coordinatorSummary: run.summary,
      runner: { ...run.runner, alive: run.runner.pid !== null && pidAlive(run.runner.pid) },
      complete: allComplete,
      evaluated: true,
      reason: null,
    },
    present: true,
    error: null,
  };
}

// ── the coordinator boundary (a PROCESS: packages/** never imports plugin/**) ────────────────
export function resolveProjectsRunnerArgv(): { argv: string[] | null; path: string | null; reason: string | null } {
  const resolved = resolvePluginScriptExec(SEMANTIC_WARMUP_COORDINATOR_SCRIPT);
  if (!resolved) {
    return { argv: null, path: null, reason: `the plugin's ${SEMANTIC_WARMUP_COORDINATOR_SCRIPT} was not found (QUAY_PLUGIN_ROOT / plugin checkout missing)` };
  }
  const argv = [process.execPath, "--no-warnings", ...(resolved.stripTypes ? ["--experimental-strip-types"] : []), resolved.path];
  return { argv, path: resolved.path, reason: null };
}

export function buildProjectsRunnerArgv(prefix: readonly string[], hostRoot: string, runId: string): string[] {
  // The host root is pinned ABSOLUTE for the same reason the single-workspace runner pins it: the
  // child sets its own cwd, and a `--root .` inherited from the operator's shell would then mean
  // 「the child's cwd」 — one flag, two meanings.
  return [...prefix, "--run", runId, "--root", path.resolve(hostRoot), "--json"];
}

export function spawnProjectsRunnerDetached(opts: {
  argvPrefix: readonly string[];
  hostRoot: string;
  runId: string;
}): { pid: number | null; argv: string[]; error: string | null } {
  const argv = buildProjectsRunnerArgv(opts.argvPrefix, opts.hostRoot, opts.runId);
  try {
    const child = spawn(argv[0], argv.slice(1), { cwd: opts.hostRoot, stdio: "ignore", detached: true });
    child.unref();
    return { pid: typeof child.pid === "number" ? child.pid : null, argv, error: null };
  } catch (e) {
    return { pid: null, argv, error: (e as Error).message };
  }
}

export function buildProjectsPlanArgv(prefix: readonly string[], manifestPath: string, hostRoot: string): string[] {
  return [...prefix, "--plan", "--manifest", path.resolve(manifestPath), "--root", path.resolve(hostRoot), "--json"];
}

/**
 * Run the plugin-side plan in the FOREGROUND and capture its ONE JSON document. The plugin side is
 * the only side that can resolve each workspace's Claude role/model (`.quay/profiles.yml` is plugin
 * policy), so the product `projects plan` relays that document instead of inventing a second
 * reading. A child that cannot run, exits non-zero or prints unparseable output is reported by the
 * CALLER as a named fallback — never silently rendered as an empty plan (硬规则 3b).
 */
export function runProjectsPlanForeground(opts: {
  argvPrefix: readonly string[];
  manifestPath: string;
  hostRoot: string;
}): Promise<{ argv: string[]; status: number | null; stdout: string; stderr: string; error: string | null }> {
  const argv = buildProjectsPlanArgv(opts.argvPrefix, opts.manifestPath, opts.hostRoot);
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(argv[0], argv.slice(1), { cwd: opts.hostRoot, stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      resolve({ argv, status: null, stdout: "", stderr: "", error: (e as Error).message });
      return;
    }
    let stdout = "";
    let stderr = "";
    child.stdout?.on("data", (d) => { stdout += d; });
    child.stderr?.on("data", (d) => { stderr += d; });
    child.on("error", (e) => resolve({ argv, status: null, stdout, stderr, error: e.message }));
    child.on("close", (code) => resolve({ argv, status: code, stdout, stderr, error: null }));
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
      "  plan   [--root <path>] [--batch-size N] [--served-model <m>]",
      "         [--transport <claude-code|http-anthropic>] [--prompt-variant <variant>] [--json]",
      "  start  [--root <path>] [--batch-size N] [--max-concurrency N] [--served-model <m>]",
      "         [--transport <claude-code|http-anthropic>] [--prompt-variant <variant>] [--json]",
      "  status <runId> [--root <path>] [--json]",
      "  pause  <runId> [--root <path>] [--json]",
      "  resume <runId> [--root <path>] [--json] [--detach]",
      "  cancel <runId> [--root <path>] [--reason <text>] [--json]",
      "",
      "  projects plan|start|status|pause|resume|cancel --manifest <path> [...]  (one host-wide run)",
      "",
      `  The carrier and the prompt variant are OPT-IN: absent --transport / --prompt-variant,`,
      `  ${WARMUP_TRANSPORT_CONFIG_KEY} / ${WARMUP_PROMPT_VARIANT_CONFIG_KEY} in .quay/config.yml`,
      `  apply, and absent BOTH the production default is ${DEFAULT_WARMUP_TRANSPORT} with the ${DEFAULT_EXTRACTION_PROMPT_VARIANT} prompt.`,
      `  A malformed config value refuses the command; a prompt variant additionally needs a PASSING`,
      `  quality-judge reading (${WARMUP_PROMPT_VARIANT_JUDGE_CONFIG_KEY}, default ${QUALITY_JUDGE_REPORT_REL}).`,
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
function printProjectsUsage(io: WarmupIo): void {
  io.err(
    [
      "usage: quay semantic warmup projects <plan|start|status|pause|resume|cancel> --manifest <path> [...]",
      "",
      "  plan   --manifest <path> [--root <path>] [--json]",
      "  start  --manifest <path> [--root <path>] [--batch-size N] [--max-rounds N] [--call-budget N] [--json]",
      "  status <runId> [--root <path>] [--json]",
      "  pause  <runId> [--root <path>] [--json]",
      "  resume <runId> [--root <path>] [--json]",
      "  cancel <runId> [--root <path>] [--reason <text>] [--json]",
    ].join("\n") + "\n",
  );
}

/** Apply the two cap flags as OVERRIDES on the manifest document (before canonicalisation, so the
 *  per-workspace effective/ceiling readings are computed against what will actually run). */
function withProjectsCapOverrides(
  document: ProjectsManifestDocument,
  globals: { globalMax: number | null; workspaceMax: number | null; batch: number | null },
): ProjectsManifestDocument {
  return {
    ...document,
    globalMaxConcurrency: globals.globalMax ?? document.globalMaxConcurrency,
    workspaceMaxConcurrency: globals.workspaceMax ?? document.workspaceMaxConcurrency,
    batchSize: globals.batch ?? document.batchSize,
  };
}

function projectsSummaryLine(row: { name: string; requestedConcurrency: number; effectiveConcurrency: number; ceiling: number }): string {
  return `${row.name}: requested=${row.requestedConcurrency} guaranteed=${row.effectiveConcurrency} ceiling=${row.ceiling}`;
}

async function handleWarmupProjects(ctx: CliCtx, io: WarmupIo): Promise<void> {
  const flags = ctx.flags as Record<string, unknown>;
  const projectsVerb = ctx.positional[1];
  if (projectsVerb === undefined || !(PROJECTS_VERBS as readonly string[]).includes(projectsVerb)) {
    printProjectsUsage(io);
    process.exitCode = 2;
    return;
  }
  const manifestFlag = typeof flags.manifest === "string" ? flags.manifest.trim() : "";
  const globalOverride = positiveInt(flags["global-max-concurrency"], "global-max-concurrency");
  if (globalOverride.error) { io.err(`quay semantic warmup projects: ${globalOverride.error}\n`); process.exitCode = 2; return; }
  const workspaceOverride = positiveInt(flags["workspace-max-concurrency"], "workspace-max-concurrency");
  if (workspaceOverride.error) { io.err(`quay semantic warmup projects: ${workspaceOverride.error}\n`); process.exitCode = 2; return; }
  const batchOverride = positiveInt(flags["batch-size"], "batch-size");
  if (batchOverride.error) { io.err(`quay semantic warmup projects: ${batchOverride.error}\n`); process.exitCode = 2; return; }
  const maxRoundsFlag = positiveInt(flags["max-rounds"], "max-rounds");
  if (maxRoundsFlag.error) { io.err(`quay semantic warmup projects: ${maxRoundsFlag.error}\n`); process.exitCode = 2; return; }
  const callBudgetFlag = positiveInt(flags["call-budget"], "call-budget");
  if (callBudgetFlag.error) { io.err(`quay semantic warmup projects: ${callBudgetFlag.error}\n`); process.exitCode = 2; return; }

  if (projectsVerb === "plan" || projectsVerb === "start") {
    if (manifestFlag === "") { io.err("quay semantic warmup projects: --manifest <path> is required\n"); process.exitCode = 2; return; }
    const manifestPath = path.resolve(manifestFlag);
    const manifestRead = await readProjectsManifest(manifestPath);
    if (!manifestRead.present) {
      if (ctx.wantsJson) io.json({ command: `semantic warmup projects ${projectsVerb}`, manifestPath, evaluated: false, reason: `no manifest at ${manifestPath}` });
      else io.err(`semantic warmup projects ${projectsVerb}: no manifest at ${manifestPath}\n`);
      process.exitCode = 1;
      return;
    }
    if (manifestRead.error !== null || manifestRead.document === null) {
      if (ctx.wantsJson) io.json({ command: `semantic warmup projects ${projectsVerb}`, manifestPath, evaluated: false, reason: manifestRead.error });
      else io.err(`semantic warmup projects ${projectsVerb}: ${manifestRead.error}\n`);
      process.exitCode = 1;
      return;
    }
    const document = withProjectsCapOverrides(manifestRead.document, {
      globalMax: globalOverride.value,
      workspaceMax: workspaceOverride.value,
      batch: batchOverride.value,
    });
    const hostRoot = await resolveRootLazy(flags.root);
    const canonical = await canonicalizeProjectsManifest(document, { manifestPath });

    if (projectsVerb === "plan") {
      // The plugin side is the only side that can resolve each workspace's Claude role/model from
      // ITS OWN .quay/profiles.yml, so `plan` RELAYS the coordinator's one JSON document. When the
      // coordinator is not resolvable (a source tree whose new script has not landed yet, or no
      // plugin checkout) the product-side plan is emitted with `launcherResolution.evaluated:false`
      // — the same snapshot/cache/concurrency readings, and an explicit statement of what was NOT
      // read.
      const planRunner = resolveProjectsRunnerArgv();
      let plan: ProjectsPlanDocument | null = null;
      let launcherFailure: string | null = null;
      if (planRunner.argv) {
        const child = await runProjectsPlanForeground({ argvPrefix: planRunner.argv, manifestPath, hostRoot });
        let relayed: ProjectsPlanDocument | null = null;
        try {
          relayed = JSON.parse(child.stdout) as ProjectsPlanDocument;
        } catch {
          relayed = null;
        }
        if (child.error === null && child.status !== null && relayed !== null && typeof relayed.evaluated === "boolean") {
          plan = relayed;
        } else {
          launcherFailure = child.error !== null
            ? `the coordinator could not be run: ${child.error}`
            : `the coordinator printed no readable plan document (exit ${String(child.status)}${child.stderr.trim() ? `: ${child.stderr.trim().split("\n").slice(-1)[0]}` : ""})`;
        }
      } else {
        launcherFailure = planRunner.reason;
      }
      if (plan === null) {
        plan = await planWarmupProjects({ hostRoot, manifest: canonical });
        plan.launcherResolution = { evaluated: false, reason: launcherFailure };
      }
      if (ctx.wantsJson) io.json(plan);
      else {
        io.out(`semantic warmup projects plan — ${plan.totals.evaluated}/${plan.totals.workspaces} workspace(s) evaluated, ${plan.totals.eligibleSections} eligible section(s), ${plan.totals.estimatedCalls} estimated minimum call(s)\n`);
        for (const row of plan.workspaces) {
          io.out(`  ${projectsSummaryLine(row)} · ${row.evaluated ? `${row.counts.eligible} eligible / cache hit=${row.counts.hit} miss=${row.counts.miss}` : `NOT EVALUATED — ${row.reason}`}\n`);
        }
        for (const row of plan.notEvaluated) io.out(`  NOT EVALUATED ${row.name} (${row.code}): ${row.reason}\n`);
        io.out(`  slot plan: global=${plan.slotPlan.globalMaxConcurrency} workspace=${plan.slotPlan.workspaceMaxConcurrency} fair-share=${plan.slotPlan.fairSharePerWorkspace} boundBy=${plan.slotPlan.boundBy}\n`);
        io.out(`  ${plan.slotPlan.note}\n`);
        if (plan.launcherResolution && !plan.launcherResolution.evaluated) {
          io.out(`  launcher role/model: NOT RESOLVED — ${plan.launcherResolution.reason ?? "unknown"}\n`);
        }
      }
      // 0 = an evaluated plan; 1 = the manifest was refused; 3 = nothing could be evaluated.
      if (plan.evaluated) process.exitCode = 0;
      else process.exitCode = plan.refusals.length > 0 ? 1 : 3;
      return;
    }

    // ── start ─────────────────────────────────────────────────────────────────────────────────
    // A refused manifest starts NOTHING (duplicate realpath / duplicate name / no usable
    // workspace). A partially readable manifest DOES start: the unreadable workspaces are frozen
    // as not-evaluated rows and the readable ones proceed (that isolation is the whole point).
    if (canonical.refusals.length > 0) {
      const reading = { command: "semantic warmup projects start", manifestPath, evaluated: false, started: false, refusals: canonical.refusals, notEvaluated: canonical.notEvaluated, reason: canonical.reason };
      if (ctx.wantsJson) io.json(reading);
      else io.err(`semantic warmup projects start: REFUSED — ${canonical.reason}\n`);
      process.exitCode = 1;
      return;
    }
    if (!canonical.evaluated || canonical.workspaces.length === 0) {
      const reading = { command: "semantic warmup projects start", manifestPath, evaluated: false, started: false, refusals: canonical.refusals, notEvaluated: canonical.notEvaluated, reason: canonical.reason };
      if (ctx.wantsJson) io.json(reading);
      else io.err(`semantic warmup projects start: NOT EVALUATED — ${canonical.reason}\n`);
      process.exitCode = 3;
      return;
    }
    const created = createProjectsRun({
      hostRoot,
      manifest: canonical,
      manifestPath,
      batchSize: document.batchSize,
      maxRounds: maxRoundsFlag.value,
      callBudget: callBudgetFlag.value,
    });
    const runner = resolveProjectsRunnerArgv();
    if (!runner.argv) {
      mutateProjectsRun(hostRoot, created.runId, (r) => {
        r.state = "failed";
        r.terminalReason = "runner-unavailable";
        r.runner = { pid: null, argv: null, startedAt: null, error: runner.reason };
      });
      const read = readProjectsRun(hostRoot, created.runId).run;
      if (ctx.wantsJson) io.json({ command: "semantic warmup projects start", runId: created.runId, state: read?.state ?? "failed", terminalReason: read?.terminalReason ?? null, reason: runner.reason });
      else io.out(`semantic warmup projects start: run ${created.runId} FAILED — ${runner.reason}\n`);
      process.exitCode = 1;
      return;
    }
    const spawned = spawnProjectsRunnerDetached({ argvPrefix: runner.argv, hostRoot, runId: created.runId });
    mutateProjectsRun(hostRoot, created.runId, (r) => {
      r.runner = { pid: spawned.pid, argv: spawned.argv, startedAt: new Date().toISOString(), error: spawned.error };
      if (spawned.error) { r.state = "failed"; r.terminalReason = "runner-spawn-failed"; }
    });
    if (ctx.wantsJson) {
      io.json({
        command: "semantic warmup projects start",
        runId: created.runId,
        state: spawned.error ? "failed" : "running",
        globalMaxConcurrency: created.run.config.globalMaxConcurrency,
        workspaceMaxConcurrency: created.run.config.workspaceMaxConcurrency,
        workspaces: created.run.workspaces.map((ws) => ({ name: ws.name, root: ws.realRoot, servedModel: ws.servedModel, requestedConcurrency: ws.requestedConcurrency, effectiveConcurrency: ws.effectiveConcurrency, ceiling: ws.ceiling })),
        notEvaluated: created.run.notEvaluated,
        runner: { pid: spawned.pid, error: spawned.error, argv: spawned.argv },
        next: `quay semantic warmup projects status ${created.runId} --json`,
      });
    } else {
      io.out(`semantic warmup projects started: ${created.runId} (global=${created.run.config.globalMaxConcurrency}, per-workspace=${created.run.config.workspaceMaxConcurrency})\n`);
      for (const ws of created.run.workspaces) io.out(`  ${projectsSummaryLine(ws)}\n`);
      for (const row of created.run.notEvaluated) io.out(`  NOT EVALUATED ${row.name} (${row.code}): ${row.reason}\n`);
      io.out(`  progress: quay semantic warmup projects status ${created.runId}\n`);
    }
    if (spawned.error) process.exitCode = 1;
    return;
  }

  // ── carrier-only verbs ─────────────────────────────────────────────────────────────────────
  const hostRoot = await resolveRootLazy(flags.root);
  const explicitRunId = typeof ctx.positional[2] === "string" ? ctx.positional[2] : null;
  const runId = explicitRunId ?? listProjectsRunIds(hostRoot).slice(-1)[0] ?? null;
  if (runId === null) {
    if (ctx.wantsJson) io.json({ command: `semantic warmup projects ${projectsVerb}`, evaluated: false, reason: `no coordinated run under ${path.join(hostRoot, SEMANTIC_WARMUP_PROJECTS_DIR_REL)}` });
    else io.err(`semantic warmup projects ${projectsVerb}: no coordinated run under ${path.join(hostRoot, SEMANTIC_WARMUP_PROJECTS_DIR_REL)}\n`);
    process.exitCode = 3;
    return;
  }

  if (projectsVerb === "status") {
    const status = warmupProjectsStatus(hostRoot, runId);
    if (!status.present) {
      if (ctx.wantsJson) io.json({ command: "semantic warmup projects status", runId, evaluated: false, reason: `no coordinated run '${runId}'` });
      else io.err(`semantic warmup projects status: no coordinated run '${runId}'\n`);
      process.exitCode = 3;
      return;
    }
    if (status.error !== null || status.document === null) {
      if (ctx.wantsJson) io.json({ command: "semantic warmup projects status", runId, evaluated: false, reason: status.error });
      else io.err(`semantic warmup projects status: ${status.error}\n`);
      process.exitCode = 1;
      return;
    }
    const doc = status.document;
    if (ctx.wantsJson) io.json(doc);
    else {
      io.out(`semantic warmup projects ${doc.runId}: ${doc.state}${doc.terminalReason ? ` (${doc.terminalReason})` : ""}\n`);
      io.out(`  global peak in-flight ${doc.readings.peakGlobalInFlight}/${doc.readings.globalMaxConcurrency} · per-workspace cap ${doc.readings.workspaceMaxConcurrency} · max wait ${doc.readings.maxWaitAdmissions} admission(s)\n`);
      for (const row of doc.workspaces) {
        const progress = row.total === null ? "no run carrier" : `${row.completed ?? "?"}/${row.total} sections, ${row.calls ?? 0} call(s)`;
        io.out(`  ${row.name}: ${row.coverageComplete ? "COMPLETE" : "INCOMPLETE"} — ${progress}${row.coverageComplete ? "" : ` (${row.coverageReasons.join("; ")})`}\n`);
      }
      for (const row of doc.notEvaluated) io.out(`  NOT EVALUATED ${row.name} (${row.code}): ${row.reason}\n`);
      io.out(`  verdict: complete=[${doc.verdict.complete.join(", ")}] incomplete=[${doc.verdict.incomplete.join(", ")}] failed=[${doc.verdict.failed.join(", ")}] not-evaluated=[${doc.verdict.notEvaluated.join(", ")}]\n`);
      if (doc.coordinatorSummary) io.out(`  coordinator: ${doc.coordinatorSummary}\n`);
    }
    return;
  }

  if (projectsVerb === "pause") {
    const result = pauseProjectsRun(hostRoot, runId);
    if (!result.present) { io.err(`semantic warmup projects pause: no coordinated run '${runId}'\n`); process.exitCode = 3; return; }
    if (result.error) { io.err(`semantic warmup projects pause: ${result.error}\n`); process.exitCode = 1; return; }
    if (result.refused) { io.err(`semantic warmup projects pause: ${result.refused}\n`); process.exitCode = 1; return; }
    if (ctx.wantsJson) io.json({ command: "semantic warmup projects pause", runId, state: result.run?.state, changed: result.changed, idempotent: !result.changed });
    else io.out(`semantic warmup projects pause: ${runId} → ${result.run?.state}${result.changed ? "" : " (already there)"}\n`);
    return;
  }

  if (projectsVerb === "cancel") {
    const result = cancelProjectsRun(hostRoot, runId, { reason: typeof flags.reason === "string" ? flags.reason : undefined });
    if (!result.present) { io.err(`semantic warmup projects cancel: no coordinated run '${runId}'\n`); process.exitCode = 3; return; }
    if (result.error) { io.err(`semantic warmup projects cancel: ${result.error}\n`); process.exitCode = 1; return; }
    if (result.refused) { io.err(`semantic warmup projects cancel: ${result.refused}\n`); process.exitCode = 1; return; }
    if (ctx.wantsJson) io.json({ command: "semantic warmup projects cancel", runId, state: result.run?.state, changed: result.changed, idempotent: !result.changed });
    else io.out(`semantic warmup projects cancel: ${runId} → ${result.run?.state}${result.changed ? "" : " (already there)"}\n`);
    return;
  }

  // projectsVerb === "resume"
  const resumed = resumeProjectsRun(hostRoot, runId);
  if (!resumed.present) { io.err(`semantic warmup projects resume: no coordinated run '${runId}'\n`); process.exitCode = 3; return; }
  if (resumed.error) { io.err(`semantic warmup projects resume: ${resumed.error}\n`); process.exitCode = 1; return; }
  if (resumed.refused) {
    if (ctx.wantsJson) io.json({ command: "semantic warmup projects resume", runId, resumed: false, reason: resumed.refused });
    else io.err(`semantic warmup projects resume: ${resumed.refused}\n`);
    process.exitCode = 1;
    return;
  }
  const runner = resolveProjectsRunnerArgv();
  if (!runner.argv) { io.err(`semantic warmup projects resume: ${runner.reason}\n`); process.exitCode = 1; return; }
  const spawned = spawnProjectsRunnerDetached({ argvPrefix: runner.argv, hostRoot, runId });
  if (spawned.error) { io.err(`semantic warmup projects resume: could not start the coordinator — ${spawned.error}\n`); process.exitCode = 1; return; }
  mutateProjectsRun(hostRoot, runId, (r) => { r.runner = { pid: spawned.pid, argv: spawned.argv, startedAt: new Date().toISOString(), error: null }; });
  if (ctx.wantsJson) io.json({ command: "semantic warmup projects resume", runId, resumed: true, detached: true, retargeted: resumed.retargeted, runner: { pid: spawned.pid, argv: spawned.argv } });
  else io.out(`semantic warmup projects resume: ${runId} coordinating in the background (pid ${String(spawned.pid ?? "?")})${resumed.retargeted.length > 0 ? ` — isolated: ${resumed.retargeted.join(", ")}` : ""}\n`);
}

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
  // `projects` is the HOST-LEVEL coordinated surface (task gap-quay-multi-workspace-warmup-coordinator):
  // it has its own verb list and its own carrier, and it is routed before the single-workspace
  // verb check so 「quay semantic warmup projects …」 never falls through to the single-run usage.
  if (ctx.sub === "warmup" && verb === "projects") {
    await handleWarmupProjects(ctx, io);
    return;
  }
  if (ctx.sub !== "warmup" || verb === undefined || !(WARMUP_VERBS as readonly string[]).includes(verb)) {
    printUsage(io);
    process.exitCode = 2;
    return;
  }
  const batch = positiveInt(flags["batch-size"], "batch-size");
  if (batch.error) { io.err(`quay semantic warmup: ${batch.error}\n`); process.exitCode = 2; return; }
  const concurrency = positiveInt(flags["max-concurrency"], "max-concurrency");
  if (concurrency.error) { io.err(`quay semantic warmup: ${concurrency.error}\n`); process.exitCode = 2; return; }
  const explicitServedModel = typeof flags["served-model"] === "string" && flags["served-model"].trim() !== "" ? flags["served-model"].trim() : undefined;
  // ── the carrier is OPT-IN and FAIL-CLOSED (task gap-model-batch-direct-transport) ────────────
  // `null` ⇔ the operator did not name one: the drain then runs over the DEFAULT carrier and the
  // spawned runner argv keeps its historical shape. An unrecognised name exits 2 rather than
  // quietly draining a cold run over the other carrier.
  const resolvedTransport = resolveWarmupTransport(flags["transport"]);
  if (resolvedTransport.error) { io.err(`quay semantic warmup: ${resolvedTransport.error}\n`); process.exitCode = 2; return; }
  const requestedTransport: WarmupTransport | null = flags["transport"] === undefined ? null : resolvedTransport.transport;
  // ── the PROMPT VARIANT is OPT-IN and GATED (task gap-model-batch-transport-rollout) ───────────
  // `--prompt-variant` is the flag half of `loop.semantic_warmup.prompt_variant`. Both halves go
  // through the SAME judge gate below: a flag is not a way around the quality reading. Only a STRING
  // is accepted — a bare `--prompt-variant` (boolean) is a usage error, because the flag names WHICH
  // text to run and 「the adopted variant」 is not a value an operator can check.
  let promptVariantFlag: string | null = null;
  if (flags["prompt-variant"] !== undefined) {
    if (typeof flags["prompt-variant"] !== "string" || flags["prompt-variant"].trim() === "") {
      io.err(`quay semantic warmup: --prompt-variant requires a variant id (one of ${EXTRACTION_PROMPT_VARIANTS.join(", ")})\n`);
      process.exitCode = 2;
      return;
    }
    promptVariantFlag = flags["prompt-variant"].trim();
  }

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
        // `--served-model` absent ⇒ the workspace's ONE canonical declaration (not a private
        // literal): the warmup drain must write the namespace the routine and report run read.
        const canonical = parseCanonicalServedModel(cfg.config, cfg.configPath);
        if (canonical.error !== null && explicitServedModel === undefined) {
          failed = canonical.error;
          return;
        }
        const servedModel = explicitServedModel ?? canonical.servedModel;
        // ── the ROLLOUT reading: CARRIER + PROMPT VARIANT, both fail-closed ─────────────────────
        // `loop.semantic_warmup.transport` / `.prompt_variant` are the opt-in; this is the ONE place
        // they are resolved for a run. A malformed declaration REFUSES the operation by name (a run
        // must never start over a config the reader could not understand), and the prompt variant is
        // licensed by the quality judge — never by the fact that someone spelled its name.
        const rolloutConfig = readWarmupRolloutConfig(cfg.config, cfg.configPath);
        const transportResolution = resolveConfiguredWarmupTransport(rolloutConfig, requestedTransport);
        if (transportResolution.error !== null) {
          failed = transportResolution.error;
          return;
        }
        const judge = readQualityJudgeReading({ root, reportPath: rolloutConfig.judgeReportPath });
        const variantDecision = resolvePromptVariantRollout({
          requested: promptVariantFlag ?? rolloutConfig.promptVariant,
          judge,
        });
        if (variantDecision.error !== null) {
          failed = `${WARMUP_PROMPT_VARIANT_CONFIG_KEY} / --prompt-variant: ${variantDecision.error}`;
          return;
        }
        const rollout = warmupRolloutReading({ config: rolloutConfig, transport: transportResolution, promptVariant: variantDecision, judge });
        if (verb === "plan") {
          document = planWarmup({
            root,
            tasks: snapshot.tasks,
            servedModel,
            batchSize: batch.value ?? undefined,
            snapshotSource: provider?.id ?? undefined,
            // The plan is computed under the SAME namespace the start would write: a plan that
            // counted hits under the production prompt while the run writes the variant's namespace
            // would promise a warm cache the run cannot hit.
            promptVariant: variantDecision.variant,
            rollout,
          });
          return;
        }
        const created = createWarmupRun({
          root,
          tasks: snapshot.tasks,
          servedModel,
          batchSize: batch.value ?? undefined,
          maxConcurrency: concurrency.value ?? undefined,
          snapshotSource: provider?.id ?? undefined,
          promptVariant: variantDecision.variant,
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
        // ⛔ The runner argv keeps its historical shape when the carrier is the DEFAULT: the flag is
        // the ABSENCE of `--transport`, so 「production default」 and 「a flag that happens to name
        // the default」 stay distinguishable in the recorded argv.
        const spawned = spawnWarmupRunnerDetached({
          argvPrefix: runner.argv,
          root,
          runId: created.runId,
          transport: transportResolution.source === "default" ? null : transportResolution.transport,
        });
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
            // WHICH carrier this run was launched with — the default is a named value here, so
            // 「opted in to http-anthropic」 is readable without parsing the runner argv.
            transport: transportResolution.transport,
            // …and WHERE it came from: 「the production default」 and 「the config declared it」 must
            // not render as the same field (an operator reading a direct run that nobody opted into
            // is exactly the failure this surface exists to prevent).
            transportSource: transportResolution.source,
            promptVariant: variantDecision.variant,
            promptVariantEnabled: variantDecision.enabled,
            promptSchema: created.run.contract.promptSchema,
            rollout,
            runner: { pid: spawned.pid, error: spawned.error, argv: spawned.argv },
            next: `quay semantic warmup status ${created.runId} --json`,
          });
        } else {
          io.out(`semantic warmup started: ${created.runId} (frozen ${created.snapshot.counts.eligible} eligible section(s) across ${created.snapshot.counts.tasks} task(s); batch=${created.run.config.batchSize}, concurrency=${created.run.config.maxConcurrency}, runner pid ${String(spawned.pid ?? "?")})\n`);
          io.out(`  carrier ${transportResolution.transport}${transportResolution.source === "default" ? " (production default)" : ` (${transportResolution.source})`} · prompt ${variantDecision.variant}${variantDecision.enabled ? " (judge pass)" : variantDecision.variant === DEFAULT_EXTRACTION_PROMPT_VARIANT && variantDecision.requested === null ? "" : ` (requested ${String(variantDecision.requested)} not enabled: ${variantDecision.reason ?? "no reason recorded"})`}\n`);
          io.out(`  progress: quay semantic warmup status ${created.runId}\n`);
        }
      },
      { providerId: flags.provider as string | undefined, root: typeof flags.root === "string" ? flags.root : undefined },
    );
    // ── a NAMED refusal is not a silent success ─────────────────────────────────────────────────
    // ⛔ Both plan arms below require a document; without this arm an unreadable rollout config (or
    // an unreadable canonical namespace) printed nothing and exited 0 — a refusal wearing the shape
    // of a completed command (硬规则 3b).
    if (failed !== null) {
      if (ctx.wantsJson) io.json({ command: `semantic warmup ${verb}`, evaluated: false, started: false, reason: failed });
      else io.err(`semantic warmup ${verb}: ${failed}\n`);
      process.exitCode = 1;
      return;
    }
    if (verb === "plan" && document) {
      const doc: WarmupPlanDocument = document;
      if (ctx.wantsJson) io.json(doc);
      else {
        io.out(`semantic warmup plan — ${doc.counts.eligible} eligible of ${doc.counts.sections} section(s) across ${doc.counts.tasks} task(s)\n`);
        io.out(`  hit=${doc.counts.hit} miss=${doc.counts.miss} dangling=${doc.counts.dangling} deferred=${doc.counts.deferred} tombstoned=${doc.counts.tombstoned} no-shape=${doc.counts.tasksWithoutShape}\n`);
        io.out(`  namespace: model=${doc.contract.servedModel} extraction=${doc.contract.extractionContract} prompt=${doc.contract.promptSchema}\n`);
        io.out(`  batch=${doc.batchSize} estimated minimum calls=${doc.estimatedCalls}${doc.evaluated ? "" : ` — NOT EVALUATED: ${doc.reason}`}\n`);
        if (doc.rollout) {
          const variant = doc.rollout.promptVariant;
          io.out(`  rollout: transport=${doc.rollout.transport.value} (source ${doc.rollout.transport.source}) · prompt=${variant.variant}${variant.enabled ? " (judge pass)" : ` (not enabled: ${variant.reason ?? "no reason recorded"})`}\n`);
        }
      }
      if (!doc.evaluated) process.exitCode = 1;
    } else if (verb === "plan" && !document && failed === null) {
      // withProvider already reported the config/connection failure and set the exit code.
      if (process.exitCode === 0) process.exitCode = 1;
    }
    return;
  }

  // ── carrier-only verbs ─────────────────────────────────────────────────────────────────────
  // ⛔ `--prompt-variant` is refused here instead of ignored: a run's prompt and its cache namespace
  // are FROZEN at `start`, so accepting the flag on `resume`/`status` would look like a change that
  // cannot happen (硬规则 9 — a rule whose breach and observance are indistinguishable in the record).
  if (promptVariantFlag !== null) {
    io.err("quay semantic warmup: --prompt-variant applies to plan/start only — a run's prompt variant is frozen at start\n");
    process.exitCode = 2;
    return;
  }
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
      // WHICH job/role/model/transport the run spends calls as (GOAL-923 S4b). ⛔ An absent
      // provenance prints NOTHING — 「no call recorded it」 must not render as a default triple.
      if (doc.provenance) {
        io.out(`  job ${doc.provenance.job} · role ${doc.provenance.role} · model ${doc.provenance.declaredModel ?? "(launcher default)"} · transport ${doc.provenance.transport}\n`);
      }
      // WHAT it spent in EXACT token/cache readings, and WHERE its money figure came from.
      // ⛔ A component nobody reported prints as `null`, never as 0 — and the price line says the
      // launcher's own estimate is a CLIENT-side fallback, not the provider's price.
      const reading = doc.tokens;
      const tokensLine = reading === null
        ? "NOT REPORTED"
        : `in=${String(reading.inputTokens)} out=${String(reading.outputTokens)} cache_read=${String(reading.cacheReadInputTokens)} cache_write=${String(reading.cacheCreationInputTokens)}`;
      io.out(`  tokens ${tokensLine}${doc.tokensReason ? ` — ${doc.tokensReason}` : ""}\n`);
      const transportLine = doc.transports.length === 0 ? "NOT RECORDED" : doc.transports.join(",");
      const priceFigure = doc.usage.costUsd === null ? "no money figure" : `${String(doc.usage.costUsd)} ${doc.priceUnit ?? "(unit not recorded)"}`;
      io.out(`  transport ${transportLine} · price ${doc.priceSource === null ? "NOT RECORDED" : `${priceFigure} (${doc.priceSource})`}${doc.priceReason ? ` — ${doc.priceReason}` : ""}\n`);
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
  // ⛔ Resume INHERITS the carrier the run was last launched with (recorded in `run.json` →
  // `runner.argv`) unless the operator names one now: falling back to the default would silently
  // downgrade an opted-in direct run, and its journal would then mix carriers while the operator's
  // opt-in read as if it never took effect.
  const resumeTransport = requestedTransport ?? transportFromRunnerArgv(resumed.run?.runner?.argv ?? null);
  if (flags.detach === true) {
    const spawned = spawnWarmupRunnerDetached({ argvPrefix: runner.argv, root, runId, transport: resumeTransport });
    if (spawned.error) { io.err(`semantic warmup resume: could not start the drain process — ${spawned.error}\n`); process.exitCode = 1; return; }
    mutateWarmupRun(root, runId, (r) => { r.runner = { pid: spawned.pid, argv: spawned.argv, startedAt: new Date().toISOString(), error: null }; });
    if (ctx.wantsJson) io.json({ command: "semantic warmup resume", runId, resumed: true, detached: true, transport: resumeTransport, runner: { pid: spawned.pid, argv: spawned.argv } });
    else io.out(`semantic warmup resume: ${runId} draining in the background (pid ${String(spawned.pid ?? "?")})\n`);
    return;
  }
  // Foreground: wait for the drain process, then report the run's own reading (ONE document).
  const child = await runWarmupRunnerForeground({ argvPrefix: runner.argv, root, runId, transport: resumeTransport });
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
