#!/usr/bin/env node
// task-semantic-routine.ts — the `task-semantic` maintenance routine: EVERY ROUND, scan the whole task
// store, extract only the dirty sections, and leave a readable record of what happened
// (task gap-quay-task-semantic-maintenance-routine, GOAL-920 S2).
//
// ── WHAT IT IS ────────────────────────────────────────────────────────────────────────────────
// A Layer-1b routine (the quality driver's routine table — 硬规则「不为 probe 新造 driver kind」):
//   · INPUT   — this workspace's task store, read through the task CLI the other routines already
//               resolve (routine-file-gate.ts#resolveTaskCliEntry, the single source of the layout).
//   · WORK    — `selectDirtySections` (core, zero model calls) hands back the sections whose
//               fingerprint the cache cannot answer; ONE extraction call per selected section, via
//               the SAME `launchArgv` + `claude -p --output-format stream-json` path the sibling
//               routines use.
//   · OUTPUT  — content-addressed objects + rebuildable index (S1 store), a durable backlog
//               (`.quay/semantic-cache/backlog.json`), a round manifest
//               (`.quay/semantic-cache/routine/manifest.json`), and ONE Fact in quality-round.jsonl.
//
// ⛔ IT NEVER WRITES A TASK. No status flip, no body edit, no `tasks/` write at all: the Plan
//    forbids write-back, and a routine that silently rewrites task bodies would be a semantic
//    maintenance loop with write authority over the board.
//
// ── NO TIME WINDOW, NO COST POLICY ───────────────────────────────────────────────────────────
// Correctness is the fingerprint (see task-semantic-service.ts's header). This module adds three
// BOUNDS, none of which is a filter over age:
//   max_sections    — how many sections one round may attempt (leftovers are DEFERRED, named);
//   max_concurrency — how many extraction subprocesses may be in flight at once;
//   max_wall_ms     — the round's own wall clock; items not reached are DEFERRED with `wall-limit`.
// The "non-binding usage telemetry" the DoD asks for is READ OFF THE STREAM (turns / duration /
// cost when the launcher reports them) and recorded — it is NEVER a gate, a budget or a permission.
//
// ── THE THREE LOCK-WINNERS (single-flight, shared with on-demand) ─────────────────────────────
// Every attempt holds the section owner lock (task-semantic-lock.ts). An on-demand caller uses the
// SAME lock with `ownerId: "on-demand:<pid>"`. A round that finds the section held by a LIVE owner
// records `single-flight` and moves on — it never waits, and it never spawns a second extraction.
//
// ── THE FAILURE VOCABULARY (硬规则 3b — each of these is its own word) ────────────────────────
//   configError      → `failed`  (a declared section that cannot be parsed must not run on defaults)
//   enabled:false    → `not-evaluated` / `disabled`
//   halted           → `not-evaluated` (scan runs, ZERO model calls; the backlog is NOT advanced —
//                       nothing was attempted, so nothing may look attempted)
//   task read failed → `failed`   (a scan that could not read the store is not an empty backlog)
//   round ran        → `verified`, with per-item completed/deferred/failed/single-flight counts and
//                       `outcome` stamped (`ran-with-clusters` when ≥1 object was written, else
//                       `ran-empty`). ⛔ A `deferred` item is not a failure: it is a reading of the
//                       bound that stopped it.
//   every attempt failed → `failed` (the round spent calls and produced nothing usable)
//
// ── CLI ─────────────────────────────────────────────────────────────────────────────────────
//   node --experimental-strip-types task-semantic-routine.ts --run --root <workspace> [--max-sections N]
//        [--served-model <m>] [--max-wall-ms N] [--max-concurrency N] [--json]
//   `--run` is the MANUAL path (development evidence / operator rerun). Production runs it as a
//   routine of the quality driver; both go through the same `runTaskSemanticRound`.

import fs from "node:fs";
import path from "node:path";
import { isDirectEntry, flagValue } from "./gate-script-base.ts";
import { launchArgv, resolveKernelPluginRoot, stampFactOutcome, type Fact, type RoutineSpec } from "./driver-runtime.ts";
import { resolveTaskCliEntry } from "./routine-file-gate.ts";
import { parseTrigger } from "./routine-scheduler.ts";
import { readRoutinesConfig, type RoutineDecl, type RoutineDeclarationSource } from "./probe-routine.ts";
import { CARRIER_REL, type CarrierDemandState } from "./report-refresh-routine.ts";
import { readGoalCarrierDemand } from "./goal-carrier-demand.ts";
import {
  DEFAULT_MAX_SECTIONS_PER_ROUND,
  TASK_SEMANTIC_BACKLOG_REL,
  TASK_SEMANTIC_PROMPT_SCHEMA,
  applyExtraction,
  pruneCompletedFromBacklog,
  readBacklog,
  selectDirtySections,
  writeBacklog,
  type RoundSelection,
  type SemanticWorkItem,
} from "../../packages/quay/src/semantic/task-semantic-service.ts";
import { EXTRACTION_CONTRACT_VERSION } from "../../packages/quay/src/semantic/section-contract.ts";
import {
  stableStringify,
  type TaskLike,
} from "../../packages/quay/src/semantic/semantic-fingerprint.ts";
import {
  canonicalExtractionNamespace,
  DEFAULT_CANONICAL_SERVED_MODEL,
  readCanonicalServedModel,
} from "../../packages/quay/src/semantic/canonical-namespace.ts";
import { CANONICALIZATION_VERSION } from "../../packages/quay/src/semantic/section-contract.ts";
import { createSemanticStore } from "../../packages/quay/src/semantic/semantic-store.ts";
import {
  acquireSectionLock,
  releaseSectionLock,
  TASK_SEMANTIC_LOCK_DIR_REL,
  DEFAULT_LOCK_LEASE_MS,
  type AcquireResult,
} from "./task-semantic-lock.ts";
import {
  createHttpAnthropicWarmupCallFn,
  resolveWarmupTransport,
  runWarmupDrain,
  tokenUsageOf,
  DEFAULT_WARMUP_TRANSPORT,
  WARMUP_TRANSPORT_HTTP_ANTHROPIC,
  type WarmupCallFn,
  type WarmupCallResult,
  type WarmupFetchLike,
  type WarmupPriceSource,
  type WarmupPriceUnit,
  type WarmupTokenUsage,
  type WarmupTransport,
} from "../../packages/quay/src/cli/semantic-warmup.ts";
import {
  beginAttempt,
  closeRoundManifest,
  completedFingerprintMap,
  endAttempt,
  openRoundManifest,
  readManifest,
  recordServedModel,
  recordUsage,
  markItemState,
  TASK_SEMANTIC_MANIFEST_REL,
  type RoundManifest,
} from "./task-semantic-manifest.ts";
import {
  SEMANTIC_EXTRACTOR_ROLE,
  SEMANTIC_TRANSPORT_CLAUDE_CODE,
  SEMANTIC_TRANSPORT_REPLAY,
  semanticJobProvenance,
  type SemanticJobProvenance,
  type SemanticTransport,
} from "../../packages/quay/src/core/profile-roles.ts";

// ── names, carriers, defaults ───────────────────────────────────────────────────────────────────
/** The routine name — the key in `loop.routines`, the Fact name in `quality-round.jsonl`, and the
 *  value of the `routine:` action key. ONE literal, imported everywhere it is needed. */
export const TASK_SEMANTIC_ROUTINE_NAME = "task-semantic";

/** The prompt/schema namespace this routine's extractions are produced under.
 *
 *  ⛔ ONE definition point (硬规则 5b, task gap-meta-extraction-prompt-schema): the constant IS
 *  `EXTRACTION_PROMPT_SCHEMA` from `section-contract.ts`, re-exported (via `task-semantic-service.ts`)
 *  so this module's public surface is unchanged. It is NOT a separate literal from the contract's:
 *  the production cache, the fingerprint default and `validateReport`'s current-versions arm all read
 *  the one value, so a report can actually validate against the extractions it cites. */
export { TASK_SEMANTIC_PROMPT_SCHEMA };

/** Max model turns per extraction. The child has NO tools (`--tools ""`), so one turn is the whole
 *  budget; the value is stated rather than left to the launcher's default. */
export const EXTRACTION_MAX_TURNS = 1;

/** Per-call timeout. A hung call must not hold the section lock past its lease. */
export const EXTRACTION_CALL_TIMEOUT_MS = 120_000;

// concurrency-default-fallback: this is a per-ROUND COST bound (how many extraction subprocesses
// one routine round keeps in flight), not a host-capability read — the host cannot derive it, and
// the operator overrides it from the routine declaration (loop.routines max_concurrency). Kept as
// ONE literal here rather than spread across the round body.
export const DEFAULT_MAX_CONCURRENCY = 2;
export const DEFAULT_MAX_WALL_MS = 600_000;

/** The interval floor. A round reads the whole store and spends real model calls; a cadence shorter
 *  than an hour is refused by name rather than silently rounded (same discipline as the sibling
 *  routines' `MIN_INTERVAL_MINUTES`). */
export const MIN_INTERVAL_MINUTES = 60;

/** Default cadence for the TRACKED-DEMAND default assembly (no `loop.routines` declaration): the
 *  same value the floor allows, so a demand-mounted workspace scans hourly until an operator tunes
 *  it with an explicit declaration. */
export const DEFAULT_INTERVAL_MINUTES = MIN_INTERVAL_MINUTES;

/** The role `launchArgv` resolves for extraction calls. GOAL-923 S2 moved this OFF `meta-driver`:
 *  that role means 「meta review / probe」 and sharing it made 「what is this model call for」 — the
 *  one question a paid call must be able to answer afterwards — unreadable in the carriers. The
 *  name itself lives in `packages/quay/src/core/profile-roles.ts` (the module the coverage checker
 *  and the profile carrier are pinned to), and `semantic-extractor` inherits `llm-default` (Phase 1
 *  is an IDENTITY change: same launcher/model, different provenance).
 *  ⛔ Deleting the role from `.quay/profiles.yml` is a named failure at round start
 *  (`ROLE_UNDECLARED: …`), never a silent fall back to a shared default profile. */
export const EXTRACTION_ROLE = SEMANTIC_EXTRACTOR_ROLE;

// ── the declaration (`.quay/config.yml` `loop.routines:` entry with `routine: task-semantic`) ────
export interface TaskSemanticConfig {
  enabled: boolean;
  /** From the entry's own `trigger` (the ONE trigger grammar, routine-scheduler.parseTrigger). */
  intervalMinutes: number | null;
  maxSectionsPerRound: number;
  maxConcurrency: number;
  maxWallMs: number;
  /** Which model namespace the extraction objects are keyed under. `unassigned` when absent (a real
   *  value: it never hits a real model's objects, and vice versa). */
  servedModel: string;
}

export interface TaskSemanticConfigRead {
  present: boolean;
  config: TaskSemanticConfig | null;
  error: string | null;
}

const cfgBad = (msg: string): string => `loop.routines (routine: ${TASK_SEMANTIC_ROUTINE_NAME}) ${msg}`;

function intOption(
  raw: unknown,
  name: string,
  opts: { min: number; max: number; fallback: number },
): { value: number; error: string | null } {
  if (raw === undefined) return { value: opts.fallback, error: null };
  if (typeof raw !== "number" || !Number.isInteger(raw) || raw < opts.min || raw > opts.max) {
    return { value: opts.fallback, error: cfgBad(`'${name}' must be an integer in [${opts.min}, ${opts.max}] (got ${JSON.stringify(raw)})`) };
  }
  return { value: raw, error: null };
}

/**
 * Parse ONE `loop.routines` entry that declares `routine: task-semantic`.
 *
 * CLOSED SHAPE, FAIL-CLOSED: `enabled` must be a boolean when present; `trigger` must be a
 * two-layer `interval:<N>m` at or above the floor; the three numeric bounds must be integers in
 * range; `served_model` must be a non-empty string. ⛔ An unparsable key is an ERROR, never a
 * silently-ignored default: 「我配了 300 秒墙钟」 and 「缺省 600 秒」 must never look the same.
 *
 * `fallbackServedModel` is the workspace's CANONICAL namespace (`loop.semantic_warmup.served_model`
 * via `canonical-namespace.ts`), not a second literal: an entry that omits `served_model` writes
 * under the same namespace the warmup drain and the report run read (task
 * gap-semantic-report-namespace-alignment). An explicit entry value still wins for that routine.
 */
export function parseTaskSemanticConfig(
  decl: Record<string, unknown> | null | undefined,
  opts: { fallbackServedModel?: string } = {},
): { config: TaskSemanticConfig | null; error: string | null } {
  const fallbackServedModel = opts.fallbackServedModel ?? DEFAULT_CANONICAL_SERVED_MODEL;
  if (!decl || typeof decl !== "object" || Array.isArray(decl)) {
    return { config: null, error: cfgBad("entry must be a mapping") };
  }
  if (decl.enabled !== undefined && typeof decl.enabled !== "boolean") {
    return { config: null, error: cfgBad(`'enabled' must be a boolean (got ${JSON.stringify(decl.enabled)})`) };
  }
  const enabled = decl.enabled !== false;
  if (!enabled) {
    return {
      config: { enabled: false, intervalMinutes: null, maxSectionsPerRound: DEFAULT_MAX_SECTIONS_PER_ROUND, maxConcurrency: DEFAULT_MAX_CONCURRENCY, maxWallMs: DEFAULT_MAX_WALL_MS, servedModel: fallbackServedModel },
      error: null,
    };
  }
  if (typeof decl.trigger !== "string") {
    return { config: null, error: cfgBad(`needs a string 'trigger' of the form interval:<N>m (got ${JSON.stringify(decl.trigger)})`) };
  }
  let trigger: { kind: string; minutes?: number };
  try {
    trigger = parseTrigger(decl.trigger) as { kind: string; minutes?: number };
  } catch (e) {
    return { config: null, error: cfgBad(`invalid 'trigger' — ${(e as Error).message}`) };
  }
  if (trigger.kind !== "interval" || typeof trigger.minutes !== "number") {
    return { config: null, error: cfgBad(`'trigger' must be interval:<N>m (got kind '${trigger.kind}' — the two-layer time quantity)`) };
  }
  if (trigger.minutes < MIN_INTERVAL_MINUTES) {
    return { config: null, error: cfgBad(`interval ${trigger.minutes}m is below the ${MIN_INTERVAL_MINUTES}m floor — refused, not silently rounded`) };
  }
  const sections = intOption(decl.max_sections, "max_sections", { min: 1, max: 500, fallback: DEFAULT_MAX_SECTIONS_PER_ROUND });
  if (sections.error) return { config: null, error: sections.error };
  const concurrency = intOption(decl.max_concurrency, "max_concurrency", { min: 1, max: 16, fallback: DEFAULT_MAX_CONCURRENCY });
  if (concurrency.error) return { config: null, error: concurrency.error };
  const wall = intOption(decl.max_wall_ms, "max_wall_ms", { min: 1_000, max: 6 * 60 * 60 * 1000, fallback: DEFAULT_MAX_WALL_MS });
  if (wall.error) return { config: null, error: wall.error };
  if (decl.served_model !== undefined && (typeof decl.served_model !== "string" || decl.served_model.trim() === "")) {
    return { config: null, error: cfgBad(`'served_model' must be a non-empty string when present (got ${JSON.stringify(decl.served_model)})`) };
  }
  return {
    config: {
      enabled: true,
      intervalMinutes: trigger.minutes,
      maxSectionsPerRound: sections.value,
      maxConcurrency: concurrency.value,
      maxWallMs: wall.value,
      servedModel: typeof decl.served_model === "string" ? decl.served_model.trim() : fallbackServedModel,
    },
    error: null,
  };
}

// ── the task snapshot (the scan's input) ────────────────────────────────────────────────────────
export interface TaskSnapshot {
  tasks: TaskLike[];
  source: string;
  error: string | null;
}

/** Read the WHOLE store through the task CLI (the layout resolved by routine-file-gate — the same
 *  single source the filing path uses). `--json` carries bodies by default: a section scan without
 *  bodies would read every task as 「missing-shape」, which is a READ FAILURE, not a scan result. */
export async function readTaskSnapshotDefault(root: string, kernelPluginRoot: string | null): Promise<TaskSnapshot> {
  const argv = resolveTaskCliEntry(root, kernelPluginRoot);
  if (!argv) {
    return { tasks: [], source: "unresolved", error: "TASK_CLI_UNRESOLVED: neither the source checkout's quay-native entry nor the vendored bundle exists" };
  }
  // `resolveTaskCliEntry` returns the ARGUMENT list for a node invocation (it does NOT include the
  // executable): both layouts it knows are `[node flags…, <entry>]`. Prefixing `process.execPath` is
  // therefore required — a spawn of `--no-warnings` itself is `ENOENT`, which the error path above
  // names explicitly rather than reading as 「no tasks」.
  const res = await spawnModelCall([process.execPath, ...argv, "task", "list", "--json"], { cwd: root, timeoutMs: 300_000, stdinData: undefined });
  if (res.error) return { tasks: [], source: argv.join(" "), error: `TASK_CLI_SPAWN_FAILED: ${res.error.message}` };
  if (res.status !== 0) {
    return { tasks: [], source: argv.join(" "), error: `TASK_CLI_EXIT_${String(res.status)}: ${firstLine(res.stderr) || firstLine(res.stdout) || "no output"}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(res.stdout);
  } catch (e) {
    return { tasks: [], source: argv.join(" "), error: `TASK_CLI_OUTPUT_NOT_JSON: ${(e as Error).message}` };
  }
  if (!Array.isArray(parsed)) return { tasks: [], source: argv.join(" "), error: "TASK_CLI_OUTPUT_NOT_AN_ARRAY: the task list must be a JSON array of tasks" };
  return { tasks: parsed as TaskLike[], source: argv.join(" "), error: null };
}

function firstLine(s: string): string {
  return String(s ?? "").split("\n").map((l) => l.trim()).filter(Boolean)[0] ?? "";
}

// ── one extraction call ────────────────────────────────────────────────────────────────────────
/** The spawn primitive is the SIBLING ROUTINES' OWN, imported rather than copied (硬规则 5b): its
 *  timeout/SIGKILL/error-returning semantics and its stdin transport are exactly what this routine
 *  needs, and a second implementation would drift from them the first time either is fixed.
 *  ⚠️ It must be a real LOCAL binding as well as a re-export: `export { X as Y } from "…"` creates
 *  NO local name, so a bare `spawnCapture(...)` call site inside this module threw
 *  `spawnCapture is not defined` in a real driver round (measured 2026-12-16, twice: the store
 *  read and the extraction call were BOTH bare call sites). */
import { spawnModelCall } from "./open-semantic-discovery-routine.ts";
export { spawnModelCall as spawnCapture };

/** The extraction prompt. Deliberately minimal and STRICT-JSON: a section's semantic reading is a
 *  small fixed shape, so the parser below can refuse anything else instead of storing prose. */
export function buildExtractionPrompt(item: SemanticWorkItem): string {
  return [
    "You extract ONE canonical section of a quay task. Reply with STRICT JSON only — no prose, no markdown fence.",
    'The JSON object must have exactly these keys: {"summary": string, "claims": string[], "entities": string[], "openQuestions": string[], "version": "quay-task-semantic-extract/v1"}.',
    "Rules:",
    "- summary: at most 400 characters, in the section's own language, stating what the section commits to.",
    "- claims: each falsifiable statement the section makes (may be empty).",
    "- entities: file paths, task ids, goal ids or symbols the section names (may be empty).",
    "- openQuestions: what the section leaves undecided or unverified (may be empty).",
    "",
    `TASK ID: ${item.taskId}`,
    `TASK TITLE: ${item.title}`,
    `SECTION SLOT: ${item.slot} (occurrence ${item.occurrence})`,
    "--- SECTION TEXT (begin) ---",
    item.canonicalContent,
    "--- SECTION TEXT (end) ---",
  ].join("\n");
}

/** The argv ONE extraction call runs with. Same hardened shape as the sibling routines: no tools,
 *  no slash commands, no session persistence, stream-json + verbose (the only form that carries the
 *  per-call turn count), prompt over stdin. */
export function buildExtractionArgv(
  launch: typeof launchArgv,
  prompt: string,
  root: string,
): { argv: string[]; stdin: string } {
  const argv = launch(EXTRACTION_ROLE, prompt, root, { promptViaStdin: true } as Parameters<typeof launchArgv>[3]);
  const extra = ["--tools", "", "--disable-slash-commands", "--no-session-persistence", "--strict-mcp-config", "--max-turns", String(EXTRACTION_MAX_TURNS), "--output-format", "stream-json", "--verbose"];
  // The prompt must stay OUT of argv: insert the flags before the trailing `-p`.
  argv.splice(argv.length - 1, 0, ...extra);
  return { argv, stdin: prompt };
}

/**
 * Read the job/role/model provenance OFF THE ARGV THE CALL WILL RUN WITH.
 *
 * ⛔ Why the argv and not a second `loadProfiles` → `resolveRole` walk: that walk is already the
 * launcher's own (`launchArgv` performs it), and a second reading is a second thing that can
 * disagree with what is actually spawned — 硬规则 5b. Reading the built argv makes
 * 「what the carrier records」 and 「what the child is launched as」 the SAME object, so no
 * configuration change can make them drift apart.
 *
 * `declaredModel` is the `--model` VALUE (`null` ⇔ the flag was not emitted ⇒ the launcher's own
 * default applies — ⛔ never 「unknown」: an unresolvable role throws out of the launcher and is
 * reported by {@link resolveExtractionProvenance} as a NAMED failure, not as a null model).
 *
 * `transport` says HOW the call is carried. It is a parameter because the argv alone cannot tell a
 * real launcher from a replay seam: the caller — which is the only party that knows whether it
 * injected `launchFn` — declares it. ⛔ Omitting it means 「a real Claude Code CLI call」; a seam that
 * answers from a fixture must say so, or the carrier claims an invocation that never happened.
 */
export function extractionProvenance(
  argv: readonly string[],
  transport: SemanticTransport = SEMANTIC_TRANSPORT_CLAUDE_CODE,
): SemanticJobProvenance {
  // ⛔ The argv probe is NOT re-implemented here: `flagValue` is the repo's single
  // "give me this flag's string, or nothing" reader (already imported above), and a private
  // `indexOf("--model")` + `[i + 1]` copy is exactly the duplication
  // `gap-routine-semantic-dedup-scan-requested-model-byte-identical` pins to a single home.
  // `undefined` (flag absent, or present with no value) reads as `null`, never as "unknown".
  const declaredModel = flagValue(argv, "--model") ?? null;
  return semanticJobProvenance(declaredModel, transport);
}

/** WHICH transport a call travels over, derived from the ONE fact that distinguishes the two: was
 *  the launcher INJECTED (a replay seam) or is it the real `launchArgv`? A caller that injects only
 *  the spawn primitive still runs a real launcher → `claude-code`; one that injects the launcher
 *  itself is replaying → `replay`. */
export function transportFor(launchFn: typeof launchArgv | null | undefined): SemanticTransport {
  return launchFn === undefined || launchFn === null ? SEMANTIC_TRANSPORT_CLAUDE_CODE : SEMANTIC_TRANSPORT_REPLAY;
}

/**
 * Resolve this round's provenance, fail-closed: a role that is not DECLARED in the workspace's
 * `.quay/profiles.yml` (or a profiles file that is missing/invalid) is a NAMED error, ⛔ never a
 * silent fall back to a shared default profile.
 *
 * The caller must stop BEFORE writing any carrier or spending any call when `provenance === null`:
 * a round that cannot say what job it is must not run, and must not leave a manifest that reads
 * like a round that did.
 */
export function resolveExtractionProvenance(
  launch: typeof launchArgv,
  root: string,
  transport: SemanticTransport = SEMANTIC_TRANSPORT_CLAUDE_CODE,
): { provenance: SemanticJobProvenance | null; error: string | null } {
  try {
    // The prompt is not part of the provenance reading; building with an empty one keeps this a
    // pure argv-construction call (⛔ no spawn, no model call).
    const { argv } = buildExtractionArgv(launch, "", root);
    return { provenance: extractionProvenance(argv, transport), error: null };
  } catch (e) {
    return {
      provenance: null,
      error: `ROLE_UNDECLARED: role "${EXTRACTION_ROLE}" (job "${semanticJobProvenance(null).job}") could not be resolved from .quay/profiles.yml — ${(e as Error).message}`,
    };
  }
}

/** The first balanced `{…}` slice of a text is NOT re-implemented here: its plugin home is
 *  `report-model-host.ts` (the same parse runs on the report host's model answer), and this routine
 *  imports it — 硬规则 5b, a second copy drifts the first time the string/escape scan is fixed
 *  (architecture-analysis finding `first-json-object-byte-identical-in-3-files`).
 *  A real LOCAL binding + re-export, never `export { X as Y } from "…"` (that binds no local name
 *  and a bare call site throws — the failure this file already paid for once, line 292). */
import { firstJsonObject } from "./report-model-host.ts";
export { firstJsonObject };
// The served-model reading comes from the SAME plugin home; kept on its OWN import line because
// `plugin/test/first-json-object-mirror.test.mjs` pins the `firstJsonObject` import verbatim
// (the pin is what proves this file declares no second copy).
import { servedModelOf, streamEvents } from "./report-model-host.ts";

export interface ExtractionParse {
  ok: boolean;
  payload: unknown;
  reason: string | null;
  usage: { turns: number | null; durationMs: number | null; costUsd: number | null; isError: boolean };
  /** The model the launcher reported SERVING this call (`null` ⇔ it reported none). Recorded even
   *  when the payload is rejected: 「what answered」 is a transport fact, not part of the answer —
   *  the round manifest's `provenance.servedModel` is built from exactly these readings (AC-1046). */
  servedModel: string | null;
  /** This call's EXACT token/cache reading, off the same `result` event (`null` ⇔ the launcher
   *  reported none — ⛔ never zeros). Folded into the round manifest so 「what did this round
   *  spend」 is answerable in tokens, not only in a launcher-estimated dollar figure. */
  tokens: WarmupTokenUsage | null;
}

export interface ModelStreamRead {
  /** The model's own TEXT answer (the last `result` event, else the last assistant text). `null`
   *  ⇔ the launcher emitted neither — a transport fact, never an empty answer. */
  body: string | null;
  /** The model the launcher reported SERVING this call — read by the SAME implementation the report
   *  host uses (`report-model-host.ts#servedModelOf`), ⛔ never the argv's `--model` alias. */
  servedModel: string | null;
  usage: { turns: number | null; durationMs: number | null; costUsd: number | null; isError: boolean };
  /** The carrier's EXACT token accounting (the `result` event's own `usage` object), read through
   *  the SAME `tokenUsageOf` the DIRECT carrier uses — so a caller comparing the two transports
   *  compares like with like. `null` ⇔ no event reported one (⛔ never zero-filled). */
  tokens: WarmupTokenUsage | null;
  reason: string | null;
}

/** Read the launcher's stream-json output into the model's TEXT plus the non-binding usage
 *  telemetry. This is the ONE stream reader: the single-section parser below and the warmup's
 *  batched host both consume it, so the two paths cannot disagree about what the launcher said. */
export function readModelStream(stdout: string): ModelStreamRead {
  const usage = { turns: null as number | null, durationMs: null as number | null, costUsd: null as number | null, isError: false };
  let resultText: string | null = null;
  let lastAssistantText: string | null = null;
  // The `result` event's own `usage` object — the launcher's aggregate for the whole call, which is
  // the reading comparable to the direct carrier's. The token shape is parsed by the shared
  // `tokenUsageOf` (semantic-warmup.ts), ⛔ not by a second field-by-field reader.
  let rawTokens: unknown = null;
  // The event list comes from the SAME parser the report host uses (`streamEvents`), so 「what the
  // launcher emitted」 has one definition across the two planes.
  const events = streamEvents(stdout);
  for (const evt of events) {
    if (typeof evt.num_turns === "number" && Number.isFinite(evt.num_turns)) usage.turns = evt.num_turns;
    if (typeof evt.duration_ms === "number" && Number.isFinite(evt.duration_ms)) usage.durationMs = evt.duration_ms;
    if (typeof evt.total_cost_usd === "number" && Number.isFinite(evt.total_cost_usd)) usage.costUsd = evt.total_cost_usd;
    if (evt.type === "result") {
      usage.isError = evt.is_error === true;
      if (typeof evt.result === "string") resultText = evt.result;
      if (evt.usage && typeof evt.usage === "object") rawTokens = evt.usage;
    }
    if (evt.type === "assistant") {
      const message = evt.message as { content?: Array<{ type?: string; text?: string }> } | undefined;
      const texts = (message?.content ?? []).filter((c) => c && c.type === "text" && typeof c.text === "string").map((c) => c.text as string);
      if (texts.length > 0) lastAssistantText = texts.join("\n");
    }
  }
  // ⛔ The served model is read even when the body is absent: 「the launcher answered nothing」 does
  // not mean 「no model was served」, and the manifest records the two facts separately.
  const servedModel = servedModelOf(events);
  const tokens = rawTokens === null ? null : tokenUsageOf(rawTokens);
  const body = resultText ?? lastAssistantText;
  if (body === null) return { body: null, servedModel, usage, tokens, reason: "NO_RESULT_EVENT: the launcher emitted no result event (nor any assistant text)" };
  return { body, servedModel, usage, tokens, reason: null };
}

/** Read + validate ONE single-section extraction answer. ⛔ A missing `result` event is
 *  `NO_RESULT_EVENT` — never an empty payload that would be cached as a real extraction. */
export function parseExtractionStream(stdout: string): ExtractionParse {
  const stream = readModelStream(stdout);
  const usage = stream.usage;
  const servedModel = stream.servedModel;
  if (stream.body === null) return { ok: false, payload: null, reason: stream.reason, usage, servedModel, tokens: stream.tokens };
  if (usage.isError) return { ok: false, payload: null, reason: `RESULT_IS_ERROR: ${firstLine(stream.body).slice(0, 200)}`, usage, servedModel, tokens: stream.tokens };
  const slice = firstJsonObject(stream.body);
  if (slice === null) return { ok: false, payload: null, reason: "PAYLOAD_NOT_JSON: no balanced JSON object in the result text", usage, servedModel, tokens: stream.tokens };
  let payload: unknown;
  try {
    payload = JSON.parse(slice);
  } catch (e) {
    return { ok: false, payload: null, reason: `PAYLOAD_UNPARSEABLE: ${(e as Error).message}`, usage, servedModel, tokens: stream.tokens };
  }
  const rec = payload as Record<string, unknown> | null;
  if (!rec || typeof rec !== "object" || Array.isArray(rec)) {
    return { ok: false, payload: null, reason: "PAYLOAD_NOT_AN_OBJECT", usage, servedModel, tokens: stream.tokens };
  }
  if (typeof rec.summary !== "string" || rec.summary.trim() === "") {
    return { ok: false, payload: null, reason: "PAYLOAD_MISSING_SUMMARY", usage, servedModel, tokens: stream.tokens };
  }
  return { ok: true, payload, reason: null, usage, servedModel, tokens: stream.tokens };
}

// ── the round ─────────────────────────────────────────────────────────────────────────────────
export interface TaskSemanticFactValue {
  mode: "task-semantic-round";
  outcome?: string;
  evaluated: boolean;
  invokedBy: string;
  contract: { canonicalizationVersion: string; extractionContract: string; promptSchema: string; servedModel: string };
  scan: {
    source: string;
    tasks: number;
    tasksWithoutShape: number;
    sections: number;
    hit: number;
    miss: number;
    dangling: number;
    deferred: number;
    tombstoned: number;
    completedFromManifest: number;
    /** true ⇔ the scan ran over EVERY task the store returned (no filter, no window). */
    fullScan: boolean;
    /** The only quantity that could look like a window — stated so it can be checked to be absent
     *  from the selection rule (it is: selection is fingerprint + firstDirtyAt/cursor only). */
    timeWindowFilter: null;
  };
  dirty: number;
  selected: number;
  completed: number;
  deferred: number;
  failed: number;
  singleFlight: number;
  overflow: number;
  /** Named leftovers from THIS round, each with the reason it was not attempted. */
  deferredItems: Array<{ identity: string; reason: string }>;
  failedItems: Array<{ identity: string; reason: string }>;
  /** Named WINNERS from this round — the object each one wrote. A count alone would leave
   *  「which object did this round produce」 answerable only by re-reading the whole index. */
  completedItems: Array<{ identity: string; taskId: string; slot: string; occurrence: number; objectId: string }>;
  modelCalls: number;
  wallMs: number;
  /** The round's non-binding usage telemetry, carrying the SAME reading vocabulary as the warmup
   *  drain's status (`ManifestUsage`): exact tokens + where the money figure came from. */
  usage: {
    turns: number | null;
    durationMs: number | null;
    costUsd: number | null;
    tokens: WarmupTokenUsage | null;
    priceSource: WarmupPriceSource | null;
    priceUnit: WarmupPriceUnit | null;
    notes: string[];
  };
  pass: number;
  shard: number;
  lastAttempt: RoundManifest["last"];
  carriers: { backlog: string; manifest: string; objects: string; index: string };
  locks: { racesReclaimed: number; reclaimedReasons: string[] };
  backlogError: string | null;
  manifestError: string | null;
}

export interface RunTaskSemanticOptions {
  root: string;
  config: TaskSemanticConfig;
  configError?: string | null;
  configPresent?: boolean;
  now?: () => Date;
  /** Test seams. */
  snapshotFn?: () => Promise<TaskSnapshot>;
  spawnFn?: (argv: string[], opts: { cwd: string; timeoutMs: number; stdinData?: string }) => Promise<{ status: number | null; signal: string | null; stdout: string; stderr: string; error: Error | null }>;
  launchFn?: typeof launchArgv;
  backlogFile?: string;
  manifestFile?: string;
  lockDir?: string;
  roundId?: string;
  concurrency?: number;
  wallMs?: number;
  halted?: boolean;
  invokedBy?: string;
  kernelPluginRoot?: string | null;
  signal?: AbortSignal;
  maxSections?: number;
}

/** Run ONE round. Never throws for an expected failure: every one of them is a Fact. */
export async function runTaskSemanticRound(root: string, opts: RunTaskSemanticOptions): Promise<Fact<TaskSemanticFactValue | null>> {
  const name = TASK_SEMANTIC_ROUTINE_NAME;
  const now = opts.now ?? (() => new Date());
  const invokedBy = opts.invokedBy ?? "resident-driver";
  const fail = (reason: string, value: TaskSemanticFactValue | null = null): Fact<TaskSemanticFactValue | null> =>
    stampFactOutcome({ name, value, state: "failed", reason }, "failed");
  const notEvaluated = (reason: string, outcome: "disabled" | "unknown", value: TaskSemanticFactValue | null = null): Fact<TaskSemanticFactValue | null> =>
    stampFactOutcome({ name, value, state: "not-evaluated", reason }, outcome);

  if (opts.configError) return fail(opts.configError);
  if (opts.configPresent === false) return notEvaluated(`not-evaluated:not-declared — no loop.routines entry declares routine: ${name}`, "unknown");
  if (!opts.config.enabled) return notEvaluated(`not-evaluated:disabled — loop.routines '${name}'.enabled=false（kill switch：零扫描零调用）`, "disabled");

  const cfg = opts.config;
  const startedMs = now().getTime();
  const roundId = opts.roundId ?? `tsr-${String(startedMs)}-${Math.random().toString(36).slice(2, 8)}`;
  const maxWallMs = opts.wallMs ?? cfg.maxWallMs;
  const maxSections = opts.maxSections ?? cfg.maxSectionsPerRound;
  const concurrency = Math.max(1, Math.trunc(opts.concurrency ?? cfg.maxConcurrency));
  const manifestFile = opts.manifestFile ?? path.join(root, TASK_SEMANTIC_MANIFEST_REL);
  const backlogFile = opts.backlogFile ?? path.join(root, TASK_SEMANTIC_BACKLOG_REL);
  const lockDir = opts.lockDir ?? path.join(root, TASK_SEMANTIC_LOCK_DIR_REL);

  const snapshot = opts.snapshotFn
    ? await opts.snapshotFn()
    : await readTaskSnapshotDefault(root, opts.kernelPluginRoot ?? resolveKernelPluginRoot());
  if (snapshot.error) return fail(`task store unreadable — ${snapshot.error}`);

  const store = createSemanticStore({ root, now });
  const previousManifest = readManifest(root, manifestFile);
  const backlog = readBacklog(root);
  const selection: RoundSelection = selectDirtySections({
    root,
    tasks: snapshot.tasks,
    store,
    backlog: backlog.error ? null : backlog.state,
    servedModel: cfg.servedModel,
    extractionContract: EXTRACTION_CONTRACT_VERSION,
    promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
    now,
    maxSections,
    completedIdentities: completedFingerprintMap(previousManifest.manifest),
  });

  const baseValue = (): TaskSemanticFactValue => ({
    mode: "task-semantic-round",
    evaluated: true,
    invokedBy,
    contract: {
      canonicalizationVersion: CANONICALIZATION_VERSION,
      extractionContract: EXTRACTION_CONTRACT_VERSION,
      promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
      servedModel: cfg.servedModel,
    },
    scan: {
      source: snapshot.source,
      tasks: selection.scanned.tasks,
      tasksWithoutShape: selection.scanned.tasksWithoutShape,
      sections: selection.scanned.sections,
      hit: selection.scanned.hit,
      miss: selection.scanned.miss,
      dangling: selection.scanned.dangling,
      deferred: selection.scanned.deferred,
      tombstoned: selection.scanned.tombstoned,
      completedFromManifest: selection.scanned.completedFromManifest,
      fullScan: true,
      timeWindowFilter: null,
    },
    dirty: selection.dirty.length,
    selected: selection.selected.length,
    completed: 0,
    deferred: 0,
    failed: 0,
    singleFlight: 0,
    overflow: selection.overflow.length,
    deferredItems: [],
    failedItems: [],
    completedItems: [],
    modelCalls: 0,
    wallMs: 0,
    usage: { turns: null, durationMs: null, costUsd: null, tokens: null, priceSource: null, priceUnit: null, notes: [] },
    pass: previousManifest.manifest ? Math.max(1, previousManifest.manifest.pass) + 1 : 1,
    shard: 0,
    lastAttempt: null,
    carriers: {
      backlog: backlogFile,
      manifest: manifestFile,
      objects: store.layout.objectsDir,
      index: store.layout.indexFile,
    },
    locks: { racesReclaimed: 0, reclaimedReasons: [] },
    backlogError: backlog.error,
    manifestError: previousManifest.error,
  });

  // ── HALTED: scan + select only. ZERO model calls, and the backlog is NOT advanced (nothing was
  //    attempted, so nothing may read as attempted). ────────────────────────────────────────────
  if (opts.halted === true) {
    const value = baseValue();
    value.wallMs = Math.max(0, now().getTime() - startedMs);
    return notEvaluated(`not-evaluated:halted — driver is halted: the scan and the dirty backlog were read (${selection.dirty.length} dirty, ${selection.selected.length} would be attempted) but ZERO extraction calls were made and the backlog was not advanced`, "unknown", value);
  }

  // ── PROVENANCE, FAIL-CLOSED, BEFORE ANY CARRIER OR CALL ─────────────────────────────────────
  // A round that cannot resolve its role must not run: it would either spend calls as some other
  // profile (the silent fallback this task forbids) or leave a manifest that reads like a round
  // that did the work. Resolving here — after the halted/disabled returns, before the manifest is
  // opened — makes 「role undeclared」 a NAMED failure with ZERO model calls and ZERO writes.
  const spawnFn = opts.spawnFn ?? spawnModelCall;
  const launch = opts.launchFn ?? launchArgv;
  // The transport is read off WHICH launcher is in use: an injected launchFn is a replay seam, the
  // real one is a Claude Code CLI invocation. ⛔ Never assume `claude-code` for a seam.
  const provenanceRead = resolveExtractionProvenance(launch, root, transportFor(opts.launchFn));
  if (provenanceRead.provenance === null) return fail(provenanceRead.error ?? `ROLE_UNDECLARED: role "${EXTRACTION_ROLE}" could not be resolved`);
  const provenance = provenanceRead.provenance;

  // Which identities a PREVIOUS round completed and this round does not attempt at all. Derived
  // from the previous manifest ∩ the current snapshot (a task that no longer exists is not
  // 「skipped」 — it is gone), minus whatever this round DID attempt (an edited section carries a new
  // fingerprint and is in `selected`, so it is not a skip).
  const attemptedNow = new Set(selection.selected.map((s) => s.identity));
  const presentTasks = new Set(snapshot.tasks.map((t) => t.id));
  const resumeSkippedIdentities = (previousManifest.manifest?.items ?? [])
    .filter((item) => item.state === "completed" && presentTasks.has(item.taskId) && !attemptedNow.has(item.identity))
    .map((item) => item.identity);
  const manifestOpen = openRoundManifest({
    root,
    roundId,
    now,
    provenance,
    namespace: canonicalExtractionNamespace(cfg.servedModel),
    candidates: selection.selected.map((item) => ({ identity: item.identity, taskId: item.taskId, slot: item.slot, occurrence: item.occurrence, fingerprint: item.fingerprint })),
    resumeFrom: previousManifest.manifest,
    resumeSkippedIdentities,
    manifestFile,
  });
  const manifest = manifestOpen.manifest;
  const save = manifestOpen.save;

  const deferredItems: Array<{ identity: string; reason: string }> = [];
  const failedItems: Array<{ identity: string; reason: string }> = [];
  const completedItems: Array<{ identity: string; taskId: string; slot: string; occurrence: number; objectId: string }> = [];
  const reclaimedReasons: string[] = [];
  let completed = 0;
  let modelCalls = 0;
  let aborted = false;
  let wallExhausted = false;


  /** ONE section: lock → attempt-start → call → object → attempt-end → release. */
  const attemptOne = async (item: SemanticWorkItem, shard: number): Promise<void> => {
    const lockResult: AcquireResult = acquireSectionLock({
      dir: lockDir,
      section: item.identity,
      ownerId: `routine:${roundId}`,
      now,
      leaseMs: Math.max(DEFAULT_LOCK_LEASE_MS, EXTRACTION_CALL_TIMEOUT_MS * 2),
    });
    if (!lockResult.acquired) {
      const owner = "owner" in lockResult ? lockResult.owner : null;
      const reason = lockResult.state === "held-by-live-owner"
        ? `single-flight: held by ${owner?.ownerId ?? "another owner"} (pid ${String(owner?.pid ?? "?")})`
        : `lock reclaim failed: ${lockResult.reason}`;
      // A held lock is a READING, not a failure of this round: the section is being extracted by
      // somebody else and no call is spent. Still recorded in the manifest, so the round says why.
      markItemState(manifest, save, item.identity, "single-flight", reason, { now });
      deferredItems.push({ identity: item.identity, reason });
      return;
    }
    if (lockResult.reclaimed) {
      reclaimedReasons.push(lockResult.reclaimed.reason);
    }
    const handle = beginAttempt(manifest, save, item, { now, shard });
    try {
      if (opts.signal?.aborted) {
        endAttempt(manifest, save, handle, { state: "failed", reason: "stopped-mid-round: the driver's stop signal arrived before the call" }, { now });
        failedItems.push({ identity: item.identity, reason: "stopped-mid-round" });
        aborted = true;
        return;
      }
      const prompt = buildExtractionPrompt(item);
      const { argv, stdin } = buildExtractionArgv(launch, prompt, root);
      modelCalls += 1;
      const res = await spawnFn(argv, { cwd: root, timeoutMs: EXTRACTION_CALL_TIMEOUT_MS, stdinData: stdin });
      if (res.error) {
        const reason = `CALL_FAILED: ${res.error.message}`;
        endAttempt(manifest, save, handle, { state: "failed", reason }, { now });
        failedItems.push({ identity: item.identity, reason });
        recordUsage(manifest, { turns: null, durationMs: null, costUsd: null, note: `${item.identity}: ${reason}` });
        return;
      }
      const parsed = parseExtractionStream(res.stdout);
      // The model the launcher reported serving THIS call — read off the stream, folded into the
      // round head before the attempt's own record saves (⛔ never the argv's `--model` alias).
      recordServedModel(manifest, parsed.servedModel);
      recordUsage(manifest, { ...parsed.usage, tokens: parsed.tokens, note: parsed.ok ? undefined : `${item.identity}: ${parsed.reason ?? "unknown"}` });
      if (!parsed.ok) {
        const reason = res.status === 0 ? (parsed.reason ?? "EXTRACTION_FAILED") : `EXIT_${String(res.status)}: ${firstLine(res.stderr).slice(0, 200) || parsed.reason || "no stderr"}`;
        endAttempt(manifest, save, handle, { state: "failed", reason }, { now });
        failedItems.push({ identity: item.identity, reason });
        return;
      }
      const written = applyExtraction(store, item, parsed.payload, {
        servedModel: cfg.servedModel,
        extractedAt: now().toISOString(),
        workspaceScope: store.scope,
        canonicalizationVersion: CANONICALIZATION_VERSION,
        extractionContract: EXTRACTION_CONTRACT_VERSION,
        promptSchema: TASK_SEMANTIC_PROMPT_SCHEMA,
      });
      completed += 1;
      completedItems.push({ identity: item.identity, taskId: item.taskId, slot: item.slot, occurrence: item.occurrence, objectId: written.objectId });
      endAttempt(manifest, save, handle, { state: "completed", objectId: written.objectId }, { now });
    } finally {
      releaseSectionLock(lockResult.handle);
    }
  };

  // ── the round: bounded concurrency, bounded wall ─────────────────────────────────────────────
  for (let shardStart = 0; shardStart < selection.selected.length; shardStart += concurrency) {
    const shard = Math.floor(shardStart / concurrency);
    const slice = selection.selected.slice(shardStart, shardStart + concurrency);
    const remaining = selection.selected.slice(shardStart);
    if (now().getTime() - startedMs >= maxWallMs) {
      wallExhausted = true;
      for (const item of remaining) {
        const reason = `wall-limit: max_wall_ms=${maxWallMs} reached`;
        markItemState(manifest, save, item.identity, "deferred", reason, { now });
        deferredItems.push({ identity: item.identity, reason });
      }
      break;
    }
    if (opts.signal?.aborted) {
      aborted = true;
      for (const item of remaining) {
        const reason = "stopped-mid-round: the driver's stop signal arrived";
        markItemState(manifest, save, item.identity, "deferred", reason, { now });
        deferredItems.push({ identity: item.identity, reason });
      }
      break;
    }
    await Promise.all(slice.map((item) => attemptOne(item, shard)));
    if (aborted) {
      for (const item of selection.selected.slice(shardStart + slice.length)) {
        const reason = "stopped-mid-round: the driver's stop signal arrived";
        markItemState(manifest, save, item.identity, "deferred", reason, { now });
        deferredItems.push({ identity: item.identity, reason });
      }
      break;
    }
  }

  // ── durable state: the manifest closes FIRST (it is the round's own reading), the backlog second.
  //    ⛔ Attempts are recorded by `beginAttempt` before each call, so a crash leaves the backlog
  //    untouched and the manifest `running` — the honest shape of an interrupted round. ──────────
  const roundState: "completed" | "interrupted" | "failed" =
    aborted ? "interrupted" : wallExhausted ? "interrupted" : selection.selected.length > 0 && completed === 0 && failedItems.length > 0 ? "failed" : "completed";
  const endReason = aborted
    ? "stopped-mid-round"
    : wallExhausted
      ? `wall-limit: max_wall_ms=${maxWallMs}`
      : roundState === "failed"
        ? "every attempted extraction failed"
        : null;
  // ONE final index rebuild, single-threaded. `applyExtraction` rebuilds after every object (the
  // object is the fact; the index is derived), but with concurrent attempts two rebuilds can each
  // read the objects dir before the other's object lands — the LAST writer's index would then lack
  // an entry whose object exists, and the next round would pay for that section again. This one
  // rebuild, after every attempt has finished, sees all of them. ⛔ It is not a cache write: the
  // index is still fully derivable from `objects/` (S1's `rebuildIndex()` contract).
  if (modelCalls > 0) store.rebuildIndex();
  const closed = closeRoundManifest(manifest, save, { now, startedMs, state: roundState, endReason });
  // The backlog is pruned by the round's OWN completion reading (not by a second scan): a completed
  // identity is gone; a failed/deferred/single-flight one keeps its original firstDirtyAt.
  writeBacklog(root, pruneCompletedFromBacklog(selection.nextState, manifest.items.filter((i) => i.state === "completed").map((i) => i.identity)));

  const value = baseValue();
  value.completed = completed;
  value.failed = failedItems.length;
  value.singleFlight = manifest.counts.singleFlight;
  value.deferred = deferredItems.length + manifest.counts.deferred;
  value.deferredItems = deferredItems;
  value.failedItems = failedItems;
  value.completedItems = completedItems;
  value.modelCalls = modelCalls;
  value.wallMs = Math.max(0, now().getTime() - startedMs);
  // The manifest's usage VERBATIM — but legacy-tolerant: a manifest written before the token/price
  // fields existed yields null readings (⛔ not `undefined`, which JSON would drop entirely and a
  // reader would then see as 「the field does not exist」 rather than 「not reported」).
  value.usage = {
    turns: manifest.usage.turns ?? null,
    durationMs: manifest.usage.durationMs ?? null,
    costUsd: manifest.usage.costUsd ?? null,
    tokens: manifest.usage.tokens ?? null,
    priceSource: manifest.usage.priceSource ?? null,
    priceUnit: manifest.usage.priceUnit ?? null,
    notes: manifest.usage.notes ?? [],
  };
  value.pass = manifest.pass;
  value.shard = manifest.shard;
  value.lastAttempt = manifest.last;
  value.locks = { racesReclaimed: reclaimedReasons.length, reclaimedReasons };

  // ── the verdict ──────────────────────────────────────────────────────────────────────────────
  if (roundState === "failed") {
    return stampFactOutcome({ name, value, state: "failed", reason: `every attempted extraction failed (${failedItems.length}) — first: ${failedItems[0]?.reason ?? "?"}` }, "failed");
  }
  if (aborted) {
    return stampFactOutcome(
      { name, value, state: "not-evaluated", reason: `stopped-mid-round: ${completed} completed before the stop; the manifest (${manifestFile}) records the last attempt so the next pass skips them` },
      "unknown",
    );
  }
  const reason = failedItems.length > 0
    ? `${completed} completed, ${value.deferred} deferred, ${failedItems.length} failed — first failure: ${failedItems[0].reason}`
    : `${completed} completed, ${value.deferred} deferred, ${selection.overflow.length} left dirty for later rounds`;
  void closed;
  return stampFactOutcome({ name, value, state: "verified", reason }, completed > 0 ? "ran-with-clusters" : "ran-empty");
}

// ── the declaration site: `loop.routines` (the ONE list, read by the ONE reader) ───────────────
/** Default config for the tracked-demand default assembly (no `loop.routines` declaration): the
 *  same defaults `parseTaskSemanticConfig` gives when only a trigger is present.
 *
 *  `canonicalServedModel` is the workspace's ONE namespace declaration (see
 *  `canonical-namespace.ts`) — the cache the default-assembled round writes MUST be the cache the
 *  warmup drain and the report run read, or a model report is born with `coverage.hit=0`. */
function demandDefaultConfig(intervalMinutes: number, canonicalServedModel: string = DEFAULT_CANONICAL_SERVED_MODEL): TaskSemanticConfig {
  return {
    enabled: true,
    intervalMinutes,
    maxSectionsPerRound: DEFAULT_MAX_SECTIONS_PER_ROUND,
    maxConcurrency: DEFAULT_MAX_CONCURRENCY,
    maxWallMs: DEFAULT_MAX_WALL_MS,
    servedModel: canonicalServedModel,
  };
}

/** Resolve this routine's declaration out of `.quay/config.yml` `loop.routines:`.
 *
 *  WHY `loop.routines` AND NOT A NEW SECTION: the Plan says this routine is registered there, and
 *  that list is already read by exactly one kernel reader (`probe-routine.ts#readRoutinesConfig`,
 *  itself kept in no-drift step with the canonical `readLoopParams`). A second section reader would
 *  be a second place where 「what routines exist」 lives (硬规则 5b).
 *
 *  ASSEMBLY INPUTS — TWO sources, the same rule the sibling `report-refresh` uses
 *  (`report-refresh-routine.ts#reportRefreshRoutineFromConfig`):
 *   - DECLARED: an entry declaring `routine: task-semantic` in `loop.routines` (the explicit face —
 *     it also carries the cadence/bounds/served_model knobs).
 *   - TRACKED DEMAND (default-on): when no such declaration exists, a `goals/*.md` criterion that
 *     reads `CARRIER_REL` (`.quay/report-goal-920.json`) is the tracked writer of the question.
 *     That carrier's maintenance layer is served from THIS routine's extraction cache; its
 *     absence of hits (hit=0/12219, measured 2026-12-17) is the defect, so the carrier's presence
 *     cannot be the signal (it is the thing that is empty). The goal criterion that evaluates it
 *     every round is tracked (a task branch can carry it; the gitignored `.quay/config.yml`
 *     cannot), workspace-specific (a third-party host's `goals/` never names this carrier ⇒ no
 *     routine assembled there) and is exactly the condition that makes a standing writer necessary.
 *     The default assembly uses `DEFAULT_INTERVAL_MINUTES` + the round defaults, no declaration
 *     needed. A declaration still wins over the demand.
 *
 *  Returns `present:false` / `routine:null` ONLY when neither a declaration nor a tracked demand
 *  exists — such a workspace keeps the EXACT routine table it had (the quality driver's own
 *  「恰好四条」 invariant). A DECLARED entry, a demand, or an UNREADABLE demand (`goals/` cannot be
 *  read) always yields either a routine or an `error`, because 「declared/demanded but not running」
 *  must be observable (硬规则 3b).
 *
 *  `unknownRoutineNames` names declarations whose `routine:` value is not THIS built-in. The host
 *  driver logs them: a workspace can declare `routine: something-else` and this module must not
 *  silently ignore it (that is the 「declared but nobody mounts it」 shape). */
export function taskSemanticRoutineFromRoutines(
  root: string,
  opts: Partial<RunTaskSemanticOptions> = {},
): {
  routine: RoutineSpec | null;
  present: boolean;
  error: string | null;
  config: TaskSemanticConfig | null;
  unknownRoutineNames: string[];
  declaration: { name: string; trigger: string } | null;
  demand: CarrierDemandState;
  demandFiles: string[];
  source: RoutineDeclarationSource | null;
} {
  // Read the tracked demand FIRST: an unreadable `goals/` is a reading of its own (硬规则 3b).
  const demand = readGoalCarrierDemand(root, CARRIER_REL);
  // The workspace's ONE namespace declaration. An unreadable config is already failed closed by
  // `readRoutinesConfig` below; the canonical read only supplies the FALLBACK value, so its own
  // error is surfaced through the same `configError` path rather than silently defaulting.
  const canonical = readCanonicalServedModel(root);
  let decls: RoutineDecl[];
  try {
    decls = readRoutinesConfig(root);
  } catch (e) {
    return { routine: null, present: false, error: (e as Error).message, config: null, unknownRoutineNames: [], declaration: null, demand: demand.state, demandFiles: demand.files, source: null };
  }
  const builtinDecls = decls.filter((d) => d.routine !== null);
  const mine = builtinDecls.filter((d) => d.routine === TASK_SEMANTIC_ROUTINE_NAME);
  const unknownRoutineNames = builtinDecls.filter((d) => d.routine !== TASK_SEMANTIC_ROUTINE_NAME).map((d) => `${d.name}→${String(d.routine)}`);
  if (mine.length === 0) {
    if (demand.state === "present") {
      if (canonical.error !== null) {
        return {
          routine: buildTaskSemanticRoutine(root, { present: true, config: null, error: canonical.error }, opts),
          present: true,
          error: canonical.error,
          config: null,
          unknownRoutineNames,
          declaration: null,
          demand: demand.state,
          demandFiles: demand.files,
          source: "default-assembly",
        };
      }
      const config = demandDefaultConfig(DEFAULT_INTERVAL_MINUTES, canonical.servedModel);
      return {
        routine: buildTaskSemanticRoutine(root, { present: true, config, error: null }, opts),
        present: true,
        error: null,
        config,
        unknownRoutineNames,
        declaration: null,
        demand: demand.state,
        demandFiles: demand.files,
        source: "default-assembly",
      };
    }
    if (demand.state === "unreadable") {
      const error = `the carrier demand could not be read — ${demand.reason ?? "no reason recorded"}`;
      return {
        // A broken default assembly must be VISIBLE (every round records `failed`), never an
        // absent routine that looks like 「nobody asked for it」.
        routine: buildTaskSemanticRoutine(root, { present: true, config: null, error }, opts),
        present: true,
        error,
        config: null,
        unknownRoutineNames,
        declaration: null,
        demand: demand.state,
        demandFiles: demand.files,
        source: "default-assembly",
      };
    }
    return { routine: null, present: false, error: null, config: null, unknownRoutineNames, declaration: null, demand: demand.state, demandFiles: demand.files, source: null };
  }
  if (mine.length > 1) {
    return {
      routine: null,
      present: true,
      error: cfgBad(`declared ${mine.length} times (loop.routines names: ${mine.map((d) => d.name).join(", ")}) — a built-in routine is mounted once; exactly one declaration is allowed`),
      config: null,
      unknownRoutineNames,
      declaration: null,
      demand: demand.state,
      demandFiles: demand.files,
      source: "loop.routines",
    };
  }
  const decl = mine[0];
  // A broken canonical declaration must not be silently replaced by the default for a round that
  // does NOT pin its own `served_model`: that would write objects under a namespace the operator
  // never declared (硬规则 3b). An explicit per-routine `served_model` still wins (it IS a value).
  if (canonical.error !== null && decl.options.served_model === undefined) {
    return {
      routine: buildTaskSemanticRoutine(root, { present: true, config: null, error: canonical.error }, opts),
      present: true,
      error: canonical.error,
      config: null,
      unknownRoutineNames,
      declaration: { name: decl.name, trigger: decl.trigger },
      demand: demand.state,
      demandFiles: demand.files,
      source: "loop.routines",
    };
  }
  const parsed = parseTaskSemanticConfig({ ...decl.options, trigger: decl.trigger }, { fallbackServedModel: canonical.servedModel });
  const read: TaskSemanticConfigRead = { present: true, config: parsed.config, error: parsed.error };
  return {
    routine: buildTaskSemanticRoutine(root, read, opts),
    present: true,
    error: parsed.error,
    config: parsed.config,
    unknownRoutineNames,
    declaration: { name: decl.name, trigger: decl.trigger },
    demand: demand.state,
    demandFiles: demand.files,
    source: "loop.routines",
  };
}

// ── the RoutineSpec (Layer 1b) ────────────────────────────────────────────────────────────────
/** Build the routine. Scheduler / watchdog / halt belong to the driver, not to this module. */
export function buildTaskSemanticRoutine(root: string, read: TaskSemanticConfigRead, opts: Partial<RunTaskSemanticOptions> = {}): RoutineSpec {
  const minutes = read.config?.intervalMinutes ?? MIN_INTERVAL_MINUTES;
  return {
    name: TASK_SEMANTIC_ROUTINE_NAME,
    schedule: { kind: "interval", minutes },
    // ctx.halted ⇒ the round still scans (observation is not a gated action) but makes ZERO model
    // calls and does not advance the backlog — `runTaskSemanticRound` owns that boundary.
    run: async (ctx) => {
      const config = read.config ?? {
        enabled: false,
        intervalMinutes: null,
        maxSectionsPerRound: DEFAULT_MAX_SECTIONS_PER_ROUND,
        maxConcurrency: DEFAULT_MAX_CONCURRENCY,
        maxWallMs: DEFAULT_MAX_WALL_MS,
        servedModel: DEFAULT_CANONICAL_SERVED_MODEL,
      };
      return [
        await runTaskSemanticRound(root, {
          ...opts,
          root,
          config,
          configError: read.error,
          configPresent: read.present,
          halted: ctx?.halted === true,
          signal: ctx?.signal,
        }),
      ];
    },
  };
}

/** The assembly line, as ONE string: what the declaration (or the tracked demand) actually carried
 *  (interval, kill switch, bounds, served model) — 「declared but disabled」, 「malformed」,
 *  「default-assembled from demand」 and 「running」 never look the same in the driver's startup log
 *  (硬规则 3b/9). */
export function formatTaskSemanticAssembly(a: {
  present: boolean;
  error: string | null;
  config: TaskSemanticConfig | null;
  demand?: CarrierDemandState;
  demandFiles?: string[];
  source?: RoutineDeclarationSource | null;
}): string {
  if (a.error !== null) return `${TASK_SEMANTIC_ROUTINE_NAME} 例程已装配（${a.error} — 每轮记 failed、零调用零写入；⛔ 不回退到缺省参数照跑）`;
  if (!a.present) {
    const demandNote = a.demand === "absent" ? `，且无 goals/*.md 判据读 ${CARRIER_REL}` : "";
    return `${TASK_SEMANTIC_ROUTINE_NAME} 例程未声明（loop.routines 无 routine: ${TASK_SEMANTIC_ROUTINE_NAME} 条目${demandNote}）`;
  }
  if (!a.config || !a.config.enabled) return `${TASK_SEMANTIC_ROUTINE_NAME} 例程已装配（enabled:false — 每轮记 not-evaluated:disabled，零调用零写入）`;
  const origin = a.source === "default-assembly"
    ? `，未声明 loop.routines ⇒ 缺省节奏（default-on：${(a.demandFiles ?? []).join(", ") || "一个 goal 判据"} 读 ${CARRIER_REL}）`
    : "";
  return `${TASK_SEMANTIC_ROUTINE_NAME} 例程已装配（enabled, interval=${String(a.config.intervalMinutes)}m${origin}, max_sections=${a.config.maxSectionsPerRound}, max_concurrency=${a.config.maxConcurrency}, max_wall_ms=${a.config.maxWallMs}, served_model=${a.config.servedModel} — 每轮全量扫描 task store，只对 dirty section 做 extraction；不写回 tasks；usage 读数非约束）`;
}

// ── the continuous warmup drain runner (the MODEL-calling side of `quay semantic warmup`) ────────
/**
 * The production `WarmupCallFn`: ONE batch call through the SAME hardened launcher argv the routine
 * uses (`--tools "" --disable-slash-commands --no-session-persistence --max-turns 1
 * --output-format stream-json --verbose`, prompt on stdin), with the stream read by
 * `readModelStream` — the one reader, so 「what the launcher said」 cannot differ between the
 * routine's single-section path and the warmup's batched path.
 *
 * ── THE CARRIER IS A PARAMETER (`transport`), AND `claude-code` IS ITS DEFAULT ──────────────────
 * task gap-model-batch-direct-transport adds a DIRECT Anthropic-format HTTP carrier behind this
 * same seam. ⛔ What a transport may NOT change: the prompt (built by `buildBatchExtractionPrompt`),
 * the per-item parser/validation and the single-item retry — all of those are the drain's own code
 * one layer up, so both carriers answer to the same ruler. A transport only decides HOW the ask
 * travels, and it is asked for BY NAME (never inferred from the environment).
 *
 * `directModel` is the model an `http-anthropic` call NAMES: absent ⇒ the `--model` the role's own
 * launcher argv declares (one profile, not a second model setting), and the direct carrier fails
 * closed by name if neither yields one.
 *
 * ⛔ `packages/**` never imports `plugin/**`; this function is why the boundary is a PROCESS: the
 * product-layer drain calls it through `task-semantic-routine.ts --warmup-drain <runId>`.
 */
export function makeWarmupDrainCallFn(
  root: string,
  deps: {
    spawnFn?: typeof spawnModelCall;
    launchFn?: typeof launchArgv;
    transport?: WarmupTransport;
    directModel?: string | null;
    /** Replay seam for the direct carrier: when injected NO socket is opened (tests only). */
    fetchFn?: WarmupFetchLike | null;
    /** The environment the direct carrier reads its base URL/credential from. Omitted ⇒ the drain
     *  process's own env, i.e. exactly what the extraction role's profile exported for the launcher. */
    httpEnv?: Record<string, string | undefined>;
  } = {},
): WarmupCallFn {
  const spawnFn = deps.spawnFn ?? spawnModelCall;
  const launch = deps.launchFn ?? launchArgv;
  const transport = deps.transport ?? DEFAULT_WARMUP_TRANSPORT;
  if (transport === WARMUP_TRANSPORT_HTTP_ANTHROPIC) {
    // The direct carrier has no launcher argv to read `--model` off, but the workspace DOES declare
    // the extraction role's model — so the same `buildExtractionArgv` resolution supplies it. A
    // role that cannot be resolved here is NOT fatal at construction time: the carrier reports
    // `HTTP_MODEL_UNRESOLVED` per call, which leaves a named attempt in the journal instead of a
    // drain that refuses to start and records nothing.
    let roleModel: string | null = null;
    try {
      roleModel = extractionProvenance(buildExtractionArgv(launch, "", root).argv).declaredModel;
    } catch {
      roleModel = null;
    }
    return createHttpAnthropicWarmupCallFn({
      model: deps.directModel ?? roleModel,
      fetchFn: deps.fetchFn ?? null,
      env: deps.httpEnv,
    });
  }
  // Same derivation as the round path: a replayed answer over a REAL launcher is still a Claude Code
  // invocation (only the spawn is faked); an injected launcher is a replay and must say so.
  const transportName = transportFor(deps.launchFn);
  return async (prompt, ctx): Promise<WarmupCallResult> => {
    const startedMs = Date.now();
    const empty = { turns: null, durationMs: null, costUsd: null };
    let argv: string[];
    let stdin: string;
    try {
      ({ argv, stdin } = buildExtractionArgv(launch, prompt, root));
    } catch (e) {
      // A launcher that cannot be resolved is a CONFIGURATION fact, never 「the model said nothing」.
      // ⛔ `provenance: null` here is the honest reading: the role did not resolve, so there is no
      // job/role/model to record — the named reason carries what the carrier cannot.
      return { ok: false, body: null, reason: `LAUNCHER_UNRESOLVED: ${(e as Error).message}`, status: null, usage: empty, argv: null, wallMs: Date.now() - startedMs, provenance: null, transport: transportName, tokens: null };
    }
    // Read from the SAME argv that is about to be spawned — the drain records what the child
    // really runs as, not a second resolution that could disagree (see extractionProvenance).
    const provenance = extractionProvenance(argv, transportName);
    const res = await spawnFn(argv, { cwd: root, timeoutMs: ctx.timeoutMs, stdinData: stdin });
    const wallMs = Date.now() - startedMs;
    if (res.error) {
      return { ok: false, body: null, reason: `CALL_FAILED: ${res.error.message}`, status: res.status, usage: empty, argv, wallMs, provenance, transport: transportName, tokens: null };
    }
    if (res.status !== 0) {
      const tail = firstLine(res.stderr).slice(0, 200);
      return { ok: false, body: null, reason: `EXIT_${String(res.status)}: ${tail || "no stderr"}`, status: res.status, usage: empty, argv, wallMs, provenance, transport: transportName, tokens: null };
    }
    const stream = readModelStream(res.stdout);
    const usage = { turns: stream.usage.turns, durationMs: stream.usage.durationMs, costUsd: stream.usage.costUsd };
    if (stream.body === null) {
      return { ok: false, body: null, reason: stream.reason, status: res.status, usage, argv, wallMs, provenance, transport: transportName, tokens: stream.tokens };
    }
    if (stream.usage.isError) {
      return { ok: false, body: null, reason: `RESULT_IS_ERROR: ${firstLine(stream.body).slice(0, 200)}`, status: res.status, usage, argv, wallMs, provenance, transport: transportName, tokens: stream.tokens };
    }
    return { ok: true, body: stream.body, reason: null, status: res.status, usage, argv, wallMs, provenance, transport: transportName, tokens: stream.tokens };
  };
}

// ── CLI (manual path / development evidence) ────────────────────────────────────────────────
function usage(): void {
  process.stderr.write(
    "Usage: task-semantic-routine.ts --run --root <workspace> [--max-sections N] [--max-concurrency N] [--max-wall-ms N] [--served-model <m>] [--interval <interval:Nm>] [--json]\n" +
      "       task-semantic-routine.ts --warmup-drain <runId> --root <workspace> [--transport claude-code|http-anthropic] [--direct-model <m>] [--json]   (the continuous warmup drain runner; the transport defaults to claude-code)\n",
  );
}

export async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2);
  const rootArg = flagValue(args, "--root");
  const json = args.includes("--json");

  // The continuous warmup drain runner (`quay semantic warmup start|resume` spawns this). It is a
  // SEPARATE mode on purpose: the routine path below is the periodic single-round driver action,
  // while this path owns the launcher for a whole continuous run.
  const drainRunId = flagValue(args, "--warmup-drain");
  if (drainRunId !== undefined && drainRunId !== "") {
    if (!rootArg) { usage(); return 2; }
    const root = path.resolve(rootArg);
    // ── the carrier is OPT-IN and FAIL-CLOSED (task gap-model-batch-direct-transport) ───────────
    // Absent ⇒ `claude-code` (DEFAULT_WARMUP_TRANSPORT). An unrecognised name exits 2 BEFORE any
    // carrier is touched, rather than draining a cold run over the wrong transport by accident.
    const resolvedTransport = resolveWarmupTransport(flagValue(args, "--transport"));
    if (resolvedTransport.error) { process.stderr.write(`task-semantic-routine: ${resolvedTransport.error}\n`); return 2; }
    const directModel = flagValue(args, "--direct-model") ?? null;
    const controller = new AbortController();
    const stop = (): void => controller.abort();
    process.once("SIGTERM", stop);
    process.once("SIGINT", stop);
    const outcome = await runWarmupDrain(root, drainRunId, {
      callFn: makeWarmupDrainCallFn(root, { transport: resolvedTransport.transport, directModel }),
      runnerArgv: [process.execPath, ...process.argv.slice(1)],
      signal: controller.signal,
    });
    const summary = {
      mode: "semantic-warmup-drain",
      runId: drainRunId,
      // WHICH carrier this drain was asked for — readable without re-parsing the argv.
      transport: resolvedTransport.transport,
      evaluated: outcome.evaluated,
      state: outcome.state,
      terminalReason: outcome.terminalReason,
      roundsRun: outcome.roundsRun,
      reason: outcome.reason,
    };
    if (json) process.stdout.write(JSON.stringify(summary, null, 2) + "\n");
    else process.stdout.write(`semantic warmup drain ${drainRunId}: ${outcome.state}${outcome.terminalReason ? ` (${outcome.terminalReason})` : ""} — ${outcome.roundsRun} round(s)${outcome.reason ? `; ${outcome.reason}` : ""}\n`);
    return outcome.evaluated && outcome.state !== "failed" ? 0 : 1;
  }

  const run = args.includes("--run");
  if (!run || !rootArg) { usage(); return 2; }
  const root = path.resolve(rootArg);
  const decl: Record<string, unknown> = {
    name: TASK_SEMANTIC_ROUTINE_NAME,
    trigger: flagValue(args, "--interval") ?? `interval:${MIN_INTERVAL_MINUTES}m`,
    routine: TASK_SEMANTIC_ROUTINE_NAME,
  };
  // ⚠️ `flagValue` returns `undefined` for an absent flag (it does not return null): a `!== null`
  // test would then turn 「flag absent」 into `Number(undefined)` = NaN and the closed-shape parser
  // would reject a run that simply used the defaults. `!= null` is load-bearing here.
  const maxSections = flagValue(args, "--max-sections");
  if (maxSections != null) decl.max_sections = Number(maxSections);
  const maxConcurrency = flagValue(args, "--max-concurrency");
  if (maxConcurrency != null) decl.max_concurrency = Number(maxConcurrency);
  const maxWall = flagValue(args, "--max-wall-ms");
  if (maxWall != null) decl.max_wall_ms = Number(maxWall);
  const servedModel = flagValue(args, "--served-model");
  if (servedModel != null) decl.served_model = servedModel;
  // The manual runner is a production caller of the same round: an absent `--served-model` follows
  // the workspace's ONE canonical declaration, not a private literal (see canonical-namespace.ts).
  const canonical = readCanonicalServedModel(root);
  if (canonical.error !== null && servedModel == null) {
    process.stderr.write(`task-semantic-routine: ${canonical.error}\n`);
    return 2;
  }
  const parsed = parseTaskSemanticConfig(decl, { fallbackServedModel: canonical.servedModel });
  const fact = await runTaskSemanticRound(root, {
    root,
    config: parsed.config ?? {
      enabled: false, intervalMinutes: null, maxSectionsPerRound: DEFAULT_MAX_SECTIONS_PER_ROUND,
      maxConcurrency: DEFAULT_MAX_CONCURRENCY, maxWallMs: DEFAULT_MAX_WALL_MS, servedModel: DEFAULT_CANONICAL_SERVED_MODEL,
    },
    configError: parsed.error,
    invokedBy: "manual",
  });
  if (json) process.stdout.write(JSON.stringify(fact, null, 2) + "\n");
  else process.stdout.write(`${fact.name}: ${fact.state}${fact.reason ? ` — ${fact.reason}` : ""}\n`);
  return fact.state === "failed" ? 1 : 0;
}

if (isDirectEntry(import.meta, undefined, "task-semantic-routine")) {
  main(process.argv).then((code) => { process.exitCode = code; });
}

// `stableStringify` is re-exported so a downstream consumer can compare two extraction payloads in
// the SAME canonical form the fingerprint/store use, instead of inventing a second notion of
// "the same payload" (硬规则 5b).
export { stableStringify };
