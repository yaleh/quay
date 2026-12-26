#!/usr/bin/env node --experimental-strip-types
// report-refresh-routine.ts — GOAL-920 / AC-990: the AC-989 carrier has no standing producer.
//
// THE DEFECT (measured 2026-12-17, task gap-meta-report-refresh-routine). AC-989's criterion reads
// `.quay/report-goal-920.json` every round. Every writer of that path is an ON-DEMAND surface:
// `prepareReportRun` / `executeReportRun` are called by `cli/report.ts`, `mcp-handlers.ts` and
// `serve/report-routes.ts` and by nothing else (comment-masked grep, tests excluded) — the carrier's
// write phase in `report-service.ts` only runs when a human/MCP/Web-UI asks for a report. `plugin/
// probes/` had no report spec and `.quay/config.yml` declared no report routine ⇒ in every round
// where nobody had just run `quay report run` the carrier is ABSENT and the criterion exits 3
// (NOT-EVALUATED). Measured: `divergences[4].repeatCount = 16` (2026-12-16T18:47:53Z). Both
// AC-989-linked tasks are `done`, so no future dispatch re-runs a report either: the carrier is
// gitignored runtime state and a single manual run satisfies the criterion for exactly one round.
//
// WHAT THIS MODULE IS. The standing producer: a Layer-1b routine of the quality driver, the same
// declarative family as `throughput-ab-refresh` / `host-readiness` / `instrument-decay`. Every DUE
// round it runs the report service's OWN pipeline (`prepareReportRun` + `executeReportRun`) over the
// workspace's task store, and the service's existing write phase is what projects the AC-989
// carrier. ⛔ THIS MODULE IS NOT A SECOND GENERATOR: it composes no carrier document and derives no
// reading of its own — it triggers the one write path and then READS THE CARRIER BACK from disk, so
// "the round wrote it" is judged on the bytes that landed, not on the round's own intent (硬规则 4c).
//
// THE ROUND, IN ORDER (every early return names WHICH gate stopped it):
//   ① a malformed `loop.report_refresh:` section               ⇒ `failed`, zero run
//   ② `enabled:false` (kill switch)                            ⇒ `not-evaluated:disabled`, zero run
//   ③ halted                                                   ⇒ `not-evaluated`, zero run (halt gates
//      the spawn, ⛔ not the routine track: the carrier reading above it still happens)
//   ④ the carrier is a real measurement AND younger than the interval ⇒ `verified`, action
//      `current`, zero run (somebody else's report run already refreshed it — a second full-store
//      scan would buy nothing)
//   ⑤ inside the durable window                                ⇒ `not-evaluated:not-due`, zero run
//   ⑥ run the report pipeline once:
//        · the report cannot be executed / the run fails       ⇒ `failed:<named reason>`
//          (a failed run does NOT touch the carrier — the service only installs it in the write phase
//           of a SUCCEEDED run)
//        · carrier absent / unreadable after the run           ⇒ `failed:carrier-absent|carrier-unreadable`
//        · carrier present but `evaluated:false`                ⇒ `failed:<the carrier's own reason>`
//          (the report ran; the AC-989 readings do not hold. ⛔ never 「written ⇒ done」)
//        · carrier present and `evaluated:true`                 ⇒ `verified`, action `refreshed`
//
//      S4 — WHO MAY MOVE THE FORMAL `latest` IS ONE RULE, NOT TWO. This routine's runs are
//      deterministic BY POLICY (`REFRESH_SYNTHESIS_POLICY` below: the standing refresh is a
//      provisional reading), and a manual `report run --model` is the only writer that synthesises
//      with Claude. Neither path carries a promotion rule of its own: both end in the report
//      service's single write-phase gate, which judges the PERSISTED report document. So the
//      periodic round always reads `latestPromotion.moved:false` — because a deterministic report
//      is ineligible for the same reason a manual deterministic run is, not because someone
//      remembered to skip the pointer here. The Fact carries the verdict so the round states it.
//
//      The durable window is advanced on EVERY ATTEMPT, success or failure (the sibling
//      `throughput-ab-refresh` policy, same reason): the window is a RATE LIMITER, not a success
//      ledger. A round that fails (unreadable store, `evaluated:false` carrier) is retried once per
//      interval; advancing only on success would turn a persistent failure into a duty cycle —
//      a ~7s whole-store scan on every driver round. The Fact's `state`/`action` is what keeps
//      「attempted and failed」 apart from 「did not attempt」 (硬规则 3b); the window does not.
//
//      ⚠️ The two STATE-CHANGE BYPASSES (a carrier declaring another/absent cadence ⑤, a carrier
//      written by another producer ⑦) are NOT the window. They are stamped only when the carrier
//      that LANDED shows the observation was addressed (bound to the producer on disk; declaring
//      this routine's interval). Stamping them with the attempt was the defect
//      `tasks/gap-meta-producer-attempt-key.md` names: ONE failed refresh consumed the
//      producer-change bypass, and the pre-fix carrier then read `current` for the whole interval
//      (AC-1012 failing / AC-1007 not-evaluated while AC-991 passed on the stale document). A failed
//      attempt installs nothing ⇒ the bypass stays armed and the next round attempts again.
//
// WHY "THE CARRIER IS ABSENT" IS THE DEFAULT-ON DECLARATION. The sibling `throughput-ab-refresh`
// is default-on when its carrier exists — the carrier's presence is the declaration. That trigger
// CANNOT work here: the carrier's absence IS the defect. So this routine's assembly input is the
// TRACKED WRITER OF THE QUESTION: a `goals/*.md` criterion that reads `CARRIER_REL` (today
// `goals/AC-989-*.md`). That is a tracked declaration (a task branch can carry it, a gitignored
// `.quay/config.yml` cannot), it is workspace-specific (a third-party host's `goals/` never names
// this carrier ⇒ no routine is assembled there, and no GOAL-920 artifact is written into someone
// else's workspace), and it is the exact condition that makes a standing producer necessary: *some
// criterion evaluates this path every round*. `loop.report_refresh:` exists only to tune the
// cadence or to switch it off, and a declared section is ALWAYS observable (disabled / failed
// readings) — `plugin/probes/report-refresh.md` is the tracked witness that names this producer.
//
// ⛔ REPORT-ONLY / NOT A JUDGE: this module files no task, writes no goal and adjudicates no
// criterion. Whether the carrier's readings satisfy AC-989 is the goal driver's question; the round
// only records what it found. ⛔ NOT on the fan-in / scoped-gate / suite hot path — it scans the
// whole task store, so it belongs on a cadence, never in a per-task gate (the
// `gap-fan-in-remove-archguard-gate` lesson).
//
// CLI (the same code path the routine body uses, so "it ran" and "it was scheduled" never diverge):
//   node --experimental-strip-types plugin/scripts/report-refresh-routine.ts \
//     [--root <workspace>] [--json] [--no-run]
// exit 0 = the round finished and the carrier is a verified measurement (or already current)
// exit 1 = the round ran but the carrier is NOT evaluated / absent / unreadable (a named reason)
// exit 2 = usage error
// exit 3 = NOT-EVALUATED (disabled / halted / not due — ⛔ never folded into 0)

import fs from "node:fs";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { isDue, parseTrigger } from "./routine-scheduler.ts";
import { resolveKernelPluginRoot, resolveQuayCodeRoot, resolveQuaySrcModule, stampFactOutcome, type Fact, type RoutineForceDueReading, type RoutineSpec } from "./driver-runtime.ts";
import { resolveTaskCliEntry } from "./routine-file-gate.ts";
import { ROUTINE_LAST_RUN_REL, readLastRunMap, writeLastRun } from "./probe-routine.ts";
import { isDirectEntry, makeRoutineFact, runRoutineRoundCli } from "./gate-script-base.ts";
import { readLoopSectionConfig, readLoopSectionRaw, parseDeclaredRoutineSection } from "./loop-section-config.ts";
import { readGoalCarrierDemand, type CarrierDemandRead, type CarrierDemandState } from "./goal-carrier-demand.ts";

/** The demand-read types keep their historical import surface here (task-semantic-routine.ts and its
 *  test import them from THIS module) — the values themselves live in goal-carrier-demand.ts. */
export type { CarrierDemandRead, CarrierDemandState };

/** The routine's name — ONE key in `.quay/routine-last-run.json` (a shared map; names never collide). */
export const ROUTINE_NAME = "report-refresh";

/** The tracked witness spec (plugin/probes/report-refresh.md is what AC-990 reads). */
export const PROBE_SPEC_NAME = "report-refresh";

/** The producer this spec is the witness for — written ONCE, here, and compared with the spec by
 *  `plugin/test/report-refresh-routine.test.mjs` (a second literal would drift). */
export const PRODUCER_REPO_REL = "plugin/scripts/report-refresh-routine.ts";

/** The carrier AC-989 evaluates. Runtime state, gitignored per-carrier (`.gitignore`); its path is
 *  REPORT_LAYOUT.goalCarrierFile in `packages/quay/src/report/report-snapshot.ts` — this constant is
 *  pinned to it by the test, ⛔ not re-derived at run time (no module import at load time). */
export const CARRIER_REL = path.posix.join(".quay", "report-goal-920.json");

/** Default cadence: 12h. The report is a full-store scan (a deterministic map/reduce over the
 *  extraction cache, ZERO model calls) — cheap enough to be routine, heavy enough not to be a
 *  per-round duty. A declared `interval` may raise or lower it; the floor stops a mistyped
 *  `interval:1m` from rescanning the store on every driver tick. */
export const DEFAULT_INTERVAL_MINUTES = 720;
export const INTERVAL_FLOOR_MINUTES = 60;

/** THE PERIODIC PATH'S SYNTHESIS POLICY — the S4 choice (task gap-report-promotion-single-rule,
 *  GOAL-923), made ONCE here and never re-decided per run.
 *
 *  S4 was open on one question: when the standing producer was first wired (AC-990) its run was
 *  deterministic only because it happened not to pass a model seam, while a manual `report run
 *  --model` DID synthesise with Claude — so the two writers of a report were governed by an
 *  accident, not by a rule. The choice is **B**: the periodic refresh is a PROVISIONAL,
 *  deterministic reading of the store. It keeps the AC-989 carrier live and it never holds the
 *  formal `latest`; only `report run --model` (a real Claude map/reduce whose citations bind)
 *  promotes that pointer.
 *
 *  ⛔ THIS CONSTANT IS A RECORD OF THE CHOICE, NOT A JUDGE. This module adds NO promotion rule:
 *  it never imports or calls `writeLatest`, never runs `assessLatestEligibility` and never asks
 *  "was this the periodic path?". Both writers reach the SAME single judgement — the report
 *  service's write phase, which reads the PERSISTED report document. A second `if` here (「if
 *  periodic then skip」) is exactly the drift this task forbids: it would make the periodic path's
 *  outcome depend on who called it rather than on what the report carries, and the two paths could
 *  silently disagree. The gate already refuses a deterministic report BY THE DOCUMENT IT CARRIES —
 *  this path is ineligible *because it synthesises deterministically*, which is the same sentence
 *  for both paths. `plugin/test/report-promotion-single-rule.test.mjs` pins that: the periodic
 *  round and a manual deterministic round produce the SAME named reasons. */
export const REFRESH_SYNTHESIS_POLICY = "deterministic-provisional";

// ── config: `.quay/config.yml` `loop.report_refresh:` (the OPTIONAL tuning/kill-switch face) ─────

/** The MODEL WINDOW's declaration (GOAL-923 / AC-1048). Tri-state, never a boolean: `auto` means
 *  「assemble it iff a TRACKED goal criterion reads the formal `latest` pointer」 — the same
 *  demand-driven posture the deterministic carrier already uses — while `enabled` / `disabled` are
 *  declarations an operator made. Collapsing `auto` into `disabled` would make 「nobody asked」 and
 *  「somebody switched it off」 the same reading (硬规则 3b). */
export type ReportModelWindowMode = "auto" | "enabled" | "disabled";

export interface ReportRefreshConfig {
  enabled: boolean;
  intervalMinutes: number;
  /** The model window's OWN cadence. Never larger than `intervalMinutes` (a window that is slower
   *  than the declaration it sits in cannot keep a `2×interval` freshness promise). */
  modelIntervalMinutes: number;
  modelWindow: ReportModelWindowMode;
  /** DECLARED model-call limits, merged over `DEFAULT_MODEL_LIMITS` (null ⇔ the adapter's defaults).
   *  A workspace whose store makes the measured call wall exceed a default declares its own —
   *  ⛔ never a hard-coded number in this module (hard rule 4: the value must come from a reading). */
  modelLimits: Record<string, number> | null;
}
export interface ReportRefreshConfigRead {
  present: boolean;
  config: ReportRefreshConfig | null;
  error: string | null;
  /** Resolved at READ time (not parse time): true ⇔ the model window is on for THIS workspace.
   *  `false` with `modelWindowReason` kept apart from a bad declaration. */
  modelWindowEnabled: boolean;
  /** Why the model window is off (null ⇔ on) — a reading, not a silent default. */
  modelWindowReason: string | null;
  /** The TRACKED files whose criteria read the formal latest pointer (the `auto` demand). */
  modelDemandFiles: string[];
}

/** Parse ONE `loop.report_refresh:` section. `enabled` is REQUIRED and boolean (the sibling tracks'
 *  grammar — a section that cannot say whether it is on is a bad declaration, not a default);
 *  `interval` is OPTIONAL and, when present, must be `interval:<N>m` with N >= the floor.
 *  The seven judgements live ONCE in `parseDeclaredRoutineSection`; this call site keeps only its
 *  section key, its floor, and the config object it builds from the resolved cadence.
 *
 *  The MODEL WINDOW's own keys are read from the SAME raw mapping after the shared grammar has
 *  accepted it: `model_window: auto|enabled|disabled` and `model_interval: interval:<N>m`. A bad
 *  value is a REFUSAL naming the key (never silently `auto`): `auto` is a real declaration, and a
 *  typo must not wear its face. */
export function parseReportRefreshSection(raw: unknown): { config: ReportRefreshConfig | null; error: string | null } {
  const declared = parseDeclaredRoutineSection(raw, {
    sectionName: "report_refresh",
    floorMinutes: INTERVAL_FLOOR_MINUTES,
    floorReason: "a round scans the whole task store and is refused, not silently rounded",
    defaultMinutes: DEFAULT_INTERVAL_MINUTES,
    failClosed: true,
  });
  if (declared.state === "refused") return { config: null, error: declared.error };
  const model = parseModelWindowDeclaration(raw, declared.state === "enabled" ? declared.minutes : DEFAULT_INTERVAL_MINUTES);
  if (model.error !== null) return { config: null, error: model.error };
  // A DISABLED section still carries a cadence: "off" is a declaration an operator made, ⛔ not the
  // same shape as "declared but unusable" (硬规则 3b).
  if (declared.state === "disabled") {
    return { config: { enabled: false, intervalMinutes: DEFAULT_INTERVAL_MINUTES, ...model.value }, error: null };
  }
  return { config: { enabled: true, intervalMinutes: declared.minutes, ...model.value }, error: null };
}

/** The model-window keys of a `report_refresh:` mapping. Shape: `{ window, intervalMinutes, limits }`.
 *  `model_interval` must be <= the section's own `interval` — a model window SLOWER than the
 *  declaration it lives in cannot keep the formal pointer inside `2×interval`, so the promise
 *  would be structurally unkeepable (hard rule 4: do not write a criterion the mechanism cannot
 *  meet). Refused by name, never silently clamped.
 *
 *  The LIMIT keys (`model_timeout_ms`, `model_max_turns`, `model_retries`, `model_concurrency`,
 *  `model_max_wall_ms`) are OPTIONAL overrides over `DEFAULT_MODEL_LIMITS`. They exist because the
 *  default is a BASELINE, not a promise about every store: measured on this workspace's own real
 *  model run (`rep-20261221T150526Z-9937f0`, 12,701 sections), the per-call wall was p50 = 253s,
 *  p90 = 414s, max = 766s — above `DEFAULT_MODEL_TIMEOUT_MS` = 300s, i.e. the baseline timeout would
 *  have killed half the calls. ⛔ The module still hard-codes no number: the workspace DECLARES the
 *  values its store measured, and every override is validated like the CLI's own flags. */
export function parseModelWindowDeclaration(
  raw: unknown,
  intervalMinutes: number,
): { value: Pick<ReportRefreshConfig, "modelWindow" | "modelIntervalMinutes" | "modelLimits">; error: string | null } {
  const rec = raw && typeof raw === "object" && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
  const windowRaw = rec["model_window"];
  let modelWindow: ReportModelWindowMode = "auto";
  if (windowRaw !== undefined && windowRaw !== null) {
    if (windowRaw === true || windowRaw === "enabled") modelWindow = "enabled";
    else if (windowRaw === false || windowRaw === "disabled") modelWindow = "disabled";
    else if (windowRaw === "auto") modelWindow = "auto";
    else {
      return {
        value: { modelWindow: "auto", modelIntervalMinutes: DEFAULT_INTERVAL_MINUTES, modelLimits: null },
        error: `FAIL-CLOSED: .quay/config.yml: 'loop.report_refresh.model_window' must be one of "auto" / "enabled" / "disabled" (got ${JSON.stringify(windowRaw)})`,
      };
    }
  }
  const intervalRaw = rec["model_interval"];
  let modelIntervalMinutes = intervalMinutes;
  if (intervalRaw !== undefined && intervalRaw !== null) {
    let minutes: number;
    try {
      const parsed = parseTrigger(intervalRaw as never);
      if (parsed.kind !== "interval") throw new Error("not an interval trigger");
      minutes = parsed.minutes;
    } catch (e) {
      return {
        value: { modelWindow, modelIntervalMinutes: DEFAULT_INTERVAL_MINUTES, modelLimits: null },
        error: `FAIL-CLOSED: .quay/config.yml: 'loop.report_refresh.model_interval' must be "interval:<N>m" (got ${JSON.stringify(intervalRaw)}; ${(e as Error).message})`,
      };
    }
    if (minutes < INTERVAL_FLOOR_MINUTES) {
      return {
        value: { modelWindow, modelIntervalMinutes: DEFAULT_INTERVAL_MINUTES, modelLimits: null },
        error: `FAIL-CLOSED: .quay/config.yml: 'loop.report_refresh.model_interval' is ${minutes}m, below the ${INTERVAL_FLOOR_MINUTES}m floor — a model round spends real launcher calls and is refused, not rounded`,
      };
    }
    if (minutes > intervalMinutes) {
      return {
        value: { modelWindow, modelIntervalMinutes: DEFAULT_INTERVAL_MINUTES, modelLimits: null },
        error: `FAIL-CLOSED: .quay/config.yml: 'loop.report_refresh.model_interval' is ${minutes}m, LARGER than the section's own interval (${intervalMinutes}m) — the formal latest could then fall beyond 2× the declared interval; refuse by name instead of clamping`,
      };
    }
    modelIntervalMinutes = minutes;
  }
  // ── the declared LIMIT overrides (⛔ no defaults invented here: absent ⇒ `modelLimits:null`) ───
  const limits: Record<string, number> = {};
  const limitKeys: Array<[string, number]> = [
    ["model_timeout_ms", 1],
    ["model_max_wall_ms", 0],
    ["model_concurrency", 1],
    ["model_retries", 0],
    ["model_max_turns", 1],
  ];
  for (const [key, min] of limitKeys) {
    const rawLimit = rec[key];
    if (rawLimit === undefined || rawLimit === null) continue;
    const n = typeof rawLimit === "number" ? rawLimit : Number(rawLimit);
    if (!Number.isInteger(n) || n < min) {
      return {
        value: { modelWindow, modelIntervalMinutes, modelLimits: null },
        error: `FAIL-CLOSED: .quay/config.yml: 'loop.report_refresh.${key}' requires an integer >= ${min} (got ${JSON.stringify(rawLimit)})`,
      };
    }
    limits[key] = n;
  }
  const modelLimits = Object.keys(limits).length === 0 ? null : {
    ...(limits.model_timeout_ms !== undefined ? { timeoutMs: limits.model_timeout_ms } : {}),
    ...(limits.model_max_wall_ms !== undefined ? { maxWallMs: limits.model_max_wall_ms } : {}),
    ...(limits.model_concurrency !== undefined ? { concurrency: limits.model_concurrency } : {}),
    ...(limits.model_retries !== undefined ? { retries: limits.model_retries } : {}),
    ...(limits.model_max_turns !== undefined ? { maxTurns: limits.model_max_turns } : {}),
  };
  return { value: { modelWindow, modelIntervalMinutes, modelLimits }, error: null };
}

/** Read `.quay/config.yml` `loop.report_refresh:`. No config file / no `loop:` / no section ⇒
 *  `present:false` (this is NOT "off" — the demand reading below may still assemble the routine).
 *  Malformed YAML or a bad section ⇒ `present:true` + `error` (fail-closed, and OBSERVABLE).
 *
 *  The MODEL WINDOW's enablement is resolved here as well (see `resolveReportModelWindow`), so a
 *  caller that reads this object gets the effective answer in one place instead of re-deriving it. */
export function readReportRefreshConfig(workspaceRoot: string): ReportRefreshConfigRead {
  const section = readLoopSectionConfig(workspaceRoot, "report_refresh", parseReportRefreshSection);
  const model = resolveReportModelWindow(workspaceRoot, section.config);
  return {
    present: section.present,
    config: section.config,
    error: section.error,
    modelWindowEnabled: model.enabled,
    modelWindowReason: model.reason,
    modelDemandFiles: model.demandFiles,
  };
}

/** The FORMAL `latest` pointer (`.quay/reports/latest.json`) — the carrier the model window exists
 *  to keep fresh. Pinned to `REPORT_LAYOUT.latestFile` by the test (⛔ no run-time module import). */
export const LATEST_POINTER_REL = path.posix.join(".quay", "reports", "latest.json");

/** The model window's effective enablement for THIS workspace. Three inputs, never collapsed:
 *    · the section's `model_window:` declaration (`enabled` / `disabled`);
 *    · `auto` (absent) ⇒ the TRACKED demand: does any `goals/*.md` criterion read `latest.json`?
 *      That is the exact condition that makes a periodic model producer necessary — the same
 *      demand-driven posture the deterministic carrier already uses, ⛔ not a second assembly rule;
 *    · a bad `model_window` / `model_interval` value ⇒ REFUSED by name (⛔ never silently `auto`).
 *  The section is re-read from the raw mapping (not taken from the parsed `config`) because the
 *  routine-round CLI template hands an undeclared routine a STATIC `defaultConfig`; deriving the
 *  model keys from that object would make 「declared」 and 「template default」 the same reading. */
export interface ReportModelWindowResolution {
  enabled: boolean;
  reason: string | null;
  mode: ReportModelWindowMode;
  intervalMinutes: number;
  /** Declared model-call limit overrides (null ⇔ the adapter's `DEFAULT_MODEL_LIMITS`). */
  limits: Record<string, number> | null;
  demandFiles: string[];
}

export function resolveReportModelWindow(root: string, config: ReportRefreshConfig | null): ReportModelWindowResolution {
  const raw = readLoopSectionRaw(root, "report_refresh");
  const intervalMinutes = config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  let mode: ReportModelWindowMode = config?.modelWindow ?? "auto";
  let modelIntervalMinutes = config?.modelIntervalMinutes ?? intervalMinutes;
  let limits: Record<string, number> | null = config?.modelLimits ?? null;
  let declarationError: string | null = null;
  if (raw.present && raw.error === null) {
    const parsed = parseModelWindowDeclaration(raw.section, intervalMinutes);
    declarationError = parsed.error;
    if (parsed.error === null) {
      mode = parsed.value.modelWindow;
      modelIntervalMinutes = parsed.value.modelIntervalMinutes;
      limits = parsed.value.modelLimits;
    }
  }
  const demand = readGoalCarrierDemand(root, LATEST_POINTER_REL);
  const base = { mode, intervalMinutes: modelIntervalMinutes, limits, demandFiles: demand.files };
  if (declarationError !== null) return { ...base, enabled: false, reason: declarationError };
  if (mode === "disabled") return { ...base, enabled: false, reason: "disabled: loop.report_refresh.model_window says disabled — zero model runs (the deterministic window is untouched)" };
  if (mode === "enabled") return { ...base, enabled: true, reason: null };
  if (demand.state === "present") return { ...base, enabled: true, reason: null };
  if (demand.state === "unreadable") {
    return { ...base, enabled: false, reason: `the model-window demand could not be read — ${demand.reason ?? "no reason recorded"} (⛔ an unreadable demand is not 「nobody asked」)` };
  }
  return { ...base, enabled: false, reason: `no tracked goal criterion reads ${LATEST_POINTER_REL} — the model window is not assembled (default-off, same demand discipline as the deterministic carrier)` };
}

// ── demand: a tracked goal criterion that READS the carrier ─────────────────────────────────────
//
// NO local reader any more (semantic-dedup-scan finding `carrier-demand-reader-triplicate`): the
// three-state judgement lives ONCE in `goal-carrier-demand.ts#readGoalCarrierDemand(root, carrierRel)`
// and the assembly below (and task-semantic-routine.ts, which is assembled FROM this routine's
// carrier) passes the carrier path it actually evaluates. ⛔ Not a one-argument binder either — a
// per-module binding would keep the symbol declared in N files, which is exactly what the routine
// keeps re-finding (same reading, one owner).

// ── the producer: the report service's OWN pipeline (⛔ no second generator) ──────────────────────

/** What the ① step did with ONE pre-existing interrupted run. `resumed` ⇔ it reached `succeeded`
 *  in this call; the other two are the two ways it did NOT, and they are different facts (硬规则 3b):
 *  `quarantined` = the producer gave up on it by name (a write-once record now sits beside the run),
 *  `executor-alive` = a live executor owns it, so this round must not abandon it. */
export type InterruptedRunDisposition = "resumed" | "quarantined" | "executor-alive";

export interface InterruptedRunReading {
  runId: string;
  disposition: InterruptedRunDisposition;
  /** The NAMED reason the resume did not land (null ⇔ resumed to `succeeded`). */
  reason: string | null;
  /** The write-once quarantine record's path, when this call abandoned the run. */
  quarantinePath: string | null;
}

export interface ReportRunSummary {
  runId: string;
  reportId: string | null;
  phase: string;
  /** Non-null when the run could not produce a report (the carrier is then untouched). */
  error: string | null;
  /** What ① did with the interrupted runs it found BEFORE preparing this run (empty ⇔ there were
   *  none). It is a reading, so a round that abandoned an orphan can say so in its own Fact and
   *  a round that both abandoned an orphan AND failed names BOTH failures (AC1's negative control). */
  interruptedRuns: InterruptedRunReading[];
  /** The report service's OWN promotion verdict for this run, read back from the run manifest on
   *  disk (⛔ never re-derived here — `assessLatestEligibility` has exactly one caller). It makes
   *  the periodic path's policy a READING instead of an untested belief: a round can state「this
   *  refresh did not move the formal pointer, and here is the gate's reason」. `null` ⇔ the manifest
   *  carries no verdict (a legacy run), which is NOT the same fact as `moved:false` (硬规则 3b).
   *  See `REFRESH_SYNTHESIS_POLICY` for why the periodic path always reads `moved:false`. */
  latestPromotion: { moved: boolean; reasons: string[] } | null;
}

/** The phase at which the producer's FIRST segment stops (see `RUN_CHECKPOINT_PHASE_ENV`). `map`
 *  is the checkpoint because it is the first phase that is real work in BOTH synthesis paths. These
 *  two literals are pinned by `plugin/test/report-refresh-routine.test.mjs` to the service's own
 *  constants — a second spelling would make the child stop somewhere the parent does not expect. */
export const RUN_CHECKPOINT_PHASE = "map";
export const RUN_CHECKPOINT_PHASE_ENV = "QUAY_REPORT_CHECKPOINT_PHASE";

/** The quay CLI that the producer's SEGMENT 1 is a child process of. The layout knowledge (source
 *  checkout `packages/quay/bin/quay.ts` vs shipped `bin/` vs the vendored bundle) is confined to
 *  this ONE function. A source checkout ALWAYS wins — running a stale vendored bundle would execute
 *  code that predates the recovery fields this very producer depends on. */
export function resolveQuayCliArgv(): { argv: string[]; reason: string | null } {
  const tried: string[] = [];
  const codeRoot = resolveQuayCodeRoot();
  if (codeRoot) {
    const ts = path.join(codeRoot, "packages", "quay", "bin", "quay.ts");
    if (fs.existsSync(ts)) return { argv: [process.execPath, "--no-warnings", "--experimental-strip-types", ts], reason: null };
    tried.push(ts);
    for (const js of [path.join(codeRoot, "packages", "quay", "bin", "quay.js"), path.join(codeRoot, "bin", "quay.js")]) {
      if (fs.existsSync(js)) return { argv: [process.execPath, js], reason: null };
      tried.push(js);
    }
  }
  const vendored = path.join(resolveKernelPluginRoot(), "vendor", "quay", "dist", "quay.js");
  if (fs.existsSync(vendored)) return { argv: [process.execPath, vendored], reason: null };
  tried.push(vendored);
  return { argv: [], reason: `no quay CLI entry is resolvable (tried ${tried.join(", ")})` };
}

function firstLine(text: string | null | undefined): string {
  return String(text ?? "").trim().split("\n")[0] || "no output";
}

/** Resolve a quay-source module through the ONE layout-aware entry (`resolveQuaySrcModule`: source
 *  checkout ⇒ `packages/quay/src/…`, shipped ⇒ `src/…`), fail-closed with the paths that were tried. */
async function importQuaySrc(rel: string): Promise<Record<string, any>> {
  const file = resolveQuaySrcModule(rel);
  if (!file) {
    const codeRoot = resolveQuayCodeRoot();
    throw new Error(`quay source module ${rel} is unresolvable (code root ${codeRoot === null ? "unresolved" : codeRoot}; tried packages/quay/src/${rel} and src/${rel})`);
  }
  return import(pathToFileURL(file).href);
}

/** The workspace's task store, read through the NATIVE store's own parser (`task list --json` is that
 *  parser's own CLI face — ⛔ never a second frontmatter parser).
 *
 *  WHY A SUBPROCESS AND NOT AN IMPORT. `packages/quay-native/src/store.ts` cannot be anchored on a
 *  root: the shipped plugin carries no `packages/` tree (only the vendored bundle
 *  `<pluginRoot>/vendor/quay-native/dist/quay-native.js`), so an in-process import of ANOTHER
 *  package's SOURCE module is a MODULE_NOT_FOUND waiting for the first non-dev install — that is
 *  exactly what `kernel-sibling-resolution-check` P4 (the AC-203 family) reds on. The layout must be
 *  read from the ONE place that knows both layouts: `resolveTaskCliEntry` (routine-file-gate.ts). Its
 *  source-checkout arm is anchored on quay's CODE root, ⛔ not the workspace root — the kernel's
 *  installation is not the workspace (AC-203); its shipped arm is the vendored bundle.
 *
 *  `tasksDir` comes from the workspace config's active native provider when it can be read, else
 *  `<root>/tasks` — the same fallback `malformed-task-check.ts` uses. It is handed to the child as
 *  `QUAY_NATIVE_TASKS_DIR` (the `fileRoutineTask` discipline): the child's own `resolveTasksDir()`
 *  reads env → repo root from cwd → cwd and never the config's `tasks_dir`, so without this the read
 *  could land on a different directory than the config names.
 *
 *  ⛔ The CLI's plain `task list` is ALL-OR-NOTHING on a malformed file (store.ts `list()` re-throws;
 *  only `listWithMalformed()` is tolerant, and the CLI does not expose it). Reaching this function's
 *  return therefore really means "no malformed task files" — `malformed: []` is a consequence, not a
 *  default. A malformed file surfaces as a NAMED `failed` round instead of a report that silently
 *  omits the row (硬规则 3b: the two states must not look alike). */
export async function readWorkspaceTaskStore(root: string): Promise<{
  tasks: unknown[];
  malformed: Array<{ file: string; error: string }>;
  provider: string | null;
  tasksDir: string;
}> {
  const codeRoot = resolveQuayCodeRoot();
  if (!codeRoot) throw new Error("quay code root is unresolvable — the task store CLI cannot be located");
  const cliArgv = resolveTaskCliEntry(codeRoot, resolveKernelPluginRoot());
  if (!cliArgv) {
    throw new Error(`the task store CLI is unresolvable (code root ${codeRoot}; tried <codeRoot>/packages/quay-native/bin/quay-native.ts and <pluginRoot>/vendor/quay-native/dist/quay-native.js)`);
  }

  let tasksDir = path.join(root, "tasks");
  let provider: string | null = null;
  try {
    const cfg = await importQuaySrc("config.ts");
    const loaded = cfg.loadConfig(root);
    const active = cfg.activeProvider(loaded, "native");
    if (active?.tasks_dir) {
      tasksDir = path.resolve(loaded.workspaceRoot ?? root, active.tasks_dir);
      provider = String(active.id ?? "native");
    }
  } catch {
    // No readable config / no native provider: `<root>/tasks` is the store's own default location.
  }
  // ⛔ A workspace WITHOUT a task store must not have one CREATED as a side effect of a reading (the
  // store's factory mkdirs its tasks dir). An absent store is an empty reading (the report then
  // installs a carrier whose readings are false, which the round records as `failed` — honest).
  if (!fs.existsSync(tasksDir)) return { tasks: [], malformed: [], provider, tasksDir };

  const res = spawnSync(process.execPath, [...cliArgv, "task", "list", "--json"], {
    cwd: root,
    env: { ...process.env, QUAY_NATIVE_TASKS_DIR: path.resolve(tasksDir) },
    encoding: "utf8",
    // The whole store WITH bodies measured 38 MB at 3.5k tasks; the default 1 MB buffer would ENOBUFS
    // this read as a "failed" round on the real workspace.
    maxBuffer: 512 * 1024 * 1024,
    timeout: 300_000,
  });
  if (res.error) throw new Error(`task store read failed: the task CLI could not be spawned (${(res.error as Error).message})`);
  if (res.status !== 0) {
    const first = String(res.stderr ?? "").trim().split("\n")[0] || "no output";
    throw new Error(`task store read failed: task list exit ${String(res.status)} — ${first}`);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(res.stdout);
  } catch (e) {
    throw new Error(`task store read failed: task list printed non-JSON (${(e as Error).message})`);
  }
  if (!Array.isArray(parsed)) throw new Error("task store read failed: task list must print a JSON array of tasks");
  return { tasks: parsed, malformed: [], provider, tasksDir };
}

/** Run the report pipeline ONCE — as TWO PROCESSES and TWO SEGMENTS (task
 *  gap-ac1009-report-run-recovery-production-carrier).
 *
 *  This is the production write path (the same functions the CLI, the MCP tool and the Web UI call).
 *  EVERY round is now 「interrupt → resume」:
 *
 *    ① ORPHANS FIRST — `findInterruptedRuns(root)` is resumed through the recovery entry before a
 *       new run is prepared, so a crashed run cannot accumulate forever. **The recovery is
 *       BOUNDED**: an orphan whose resume does not reach `succeeded` is QUARANTINED by name (a
 *       write-once `quarantine.json` beside it + a terminal phase on its manifest) and this same
 *       call still prepares and executes a new run. ⛔ Throwing here — the pre-fix shape — let ONE
 *       permanently un-resumable orphan abort every round before its write phase, i.e. the
 *       producer's liveness was hostage to its own garbage
 *       (`tasks/gap-ac1012-unresumable-interrupted-run-wedges-report-refresh`).
 *    ② SEGMENT 1 — a REAL child process executes a freshly prepared run to the checkpoint phase's
 *       START (the service persists the `started` record + the child's pid) and then EXITS. The
 *       manifest on disk is therefore `phase:"running"` with a dangling started record and an
 *       executor pid that is really gone.
 *    ③ SEGMENT 2 — the recovery entry resumes THAT run to `succeeded` in this process; its write
 *       phase installs the immutable report, moves `latest`, and projects the AC-989 carrier with
 *       THIS mechanism's cadence.
 *
 *  A round that cannot observe the checkpoint is a NAMED failure — it is never retried as an
 *  uninterrupted run (that would make 「the carrier names a resumed run」 true only by accident).
 *
 *  `refreshIntervalMinutes` is this routine's OWN cadence, handed to the write phase so the carrier
 *  declares it (`GoalReportCarrier.refreshIntervalMinutes`, read by AC-991).
 */
export interface ReportPipelineOptions {
  /** Test seam for the RECOVERY ENTRY (production default: the service's own `resumeReportRun`).
   *  The wedge this task removes is a resume that cannot succeed; a drill needs to make ONE orphan's
   *  resume return a named failure deterministically. ⛔ It is a seam, not a second recovery
   *  implementation — the default IS the service's entry, so a round that injects nothing exercises
   *  the production path. */
  resumeRun?: (args: { root: string; runId: string; refreshIntervalMinutes: number | null; now: () => Date }) => Promise<{
    outcome: string;
    result: { run: { phase: string } | null; error: string | null };
  }>;
}

/** The pipeline's NAMED failure, carrying ① 's readings so the ROUND's Fact can state both facts
 *  (「the new run failed」 AND 「this round abandoned these interrupted runs」) instead of folding the
 *  abandonment into a sentence. ⛔ The message still names both — a structured field is additional,
 *  never a replacement for the operator-readable reason. */
export class ReportPipelineFailure extends Error {
  readonly interruptedRuns: InterruptedRunReading[];
  constructor(message: string, interruptedRuns: InterruptedRunReading[]) {
    super(message);
    this.name = "ReportPipelineFailure";
    this.interruptedRuns = interruptedRuns;
  }
}

export async function runReportPipeline(
  root: string,
  now: () => number,
  refreshIntervalMinutes: number | null = null,
  opts: ReportPipelineOptions = {},
): Promise<ReportRunSummary> {
  const service = await importQuaySrc("report/report-service.ts");
  const namespace = await importQuaySrc("report/report-namespace.ts");
  const runStore = await importQuaySrc("report/run-store/run-recovery.ts");
  const manifestStore = await importQuaySrc("report/run-store/run-manifest.ts");
  const layout = await importQuaySrc("report/run-store/layout.ts");
  const resumeRun: NonNullable<ReportPipelineOptions["resumeRun"]> = opts.resumeRun ?? ((args) => service.resumeReportRun(args));
  const checkpointPhase = RUN_CHECKPOINT_PHASE;
  const checkpointEnv = service.REPORT_CHECKPOINT_PHASE_ENV ?? RUN_CHECKPOINT_PHASE_ENV;

  // ① resume every interrupted run BEFORE preparing a new one (no orphan accumulation) — but
  //    BOUNDED. An orphan whose resume does not reach `succeeded` is ABANDONED BY NAME (a
  //    write-once `quarantine.json` beside it + a terminal phase on its manifest) and the round
  //    CONTINUES to the write phase. Throwing here was the defect
  //    (`tasks/gap-ac1012-unresumable-interrupted-run-wedges-report-refresh`): ONE permanently
  //    un-resumable orphan aborted EVERY round before its write phase, so the carrier this producer
  //    exists to refresh was never rewritten again — the producer's liveness was hostage to its own
  //    garbage. ⛔ A LIVE executor is the one disposition that is NOT abandoned (quarantining a run
  //    someone is still writing would create a second writer); it is skipped and NAMED.
  const interruptedRuns: InterruptedRunReading[] = [];
  const abandon = (interrupted: { runId: string }, reason: string): InterruptedRunReading => {
    const quarantined = runStore.quarantineInterruptedRun(root, interrupted.runId, { reason, side: "orphan-resume", now: () => new Date(now()) });
    return {
      runId: interrupted.runId,
      disposition: "quarantined",
      reason,
      quarantinePath: quarantined.state === "quarantined" ? layout.quarantineFilePath(root, interrupted.runId) : null,
    };
  };
  for (const interrupted of runStore.findInterruptedRuns(root)) {
    // ⛔ A MODEL-sourced interrupted run is NOT this window's to resume (GOAL-923 / AC-1048). The
    // recovery entry runs the WHOLE map/reduce in-process, and one real model run measured ~82
    // minutes — resuming it here would block the quality driver for an hour. The model window owns
    // model runs and resumes them in a DETACHED child; this window's ① stays deterministic-only.
    if (interrupted.run?.synthesis?.source === "model") continue;
    let resumed: Awaited<ReturnType<NonNullable<ReportPipelineOptions["resumeRun"]>>>;
    try {
      resumed = await resumeRun({ root, runId: interrupted.runId, refreshIntervalMinutes, now: () => new Date(now()) });
    } catch (e) {
      interruptedRuns.push(abandon(interrupted, `the recovery entry threw: ${(e as Error)?.message ?? String(e)}`));
      continue;
    }
    if (resumed.outcome === "executor-alive") {
      interruptedRuns.push({
        runId: interrupted.runId,
        disposition: "executor-alive",
        reason: `executor-alive: ${resumed.result.error ?? "a live executor owns it"}`,
        quarantinePath: null,
      });
      continue;
    }
    if (resumed.outcome === "resumed" && !resumed.result.error && resumed.result.run?.phase === "succeeded") {
      interruptedRuns.push({ runId: interrupted.runId, disposition: "resumed", reason: null, quarantinePath: null });
      continue;
    }
    interruptedRuns.push(
      abandon(interrupted, `interrupted run ${interrupted.runId} could not be resumed (${resumed.outcome}): ${resumed.result.error ?? resumed.result.run?.phase ?? "no reading"}`),
    );
  }
  // A round that abandons an orphan AND then fails must name BOTH failures (AC1 negative control):
  // the suffix is attached to every later throw, so the Fact's `report run failed — …` reason carries
  // the abandoned run's own named reason instead of hiding it behind the new run's failure.
  const quarantinedThisRound = interruptedRuns.filter((r) => r.disposition === "quarantined");
  const abandonedSuffix =
    quarantinedThisRound.length === 0
      ? ""
      : ` [abandoned ${quarantinedThisRound.length} un-resumable interrupted run(s): ${quarantinedThisRound.map((r) => `${r.runId} — ${r.reason}`).join("; ")}]`;

  // EVERY remaining failure is wrapped so the abandoned orphans stay named in the Fact's reason
  // (AC1 negative control): 「the new run failed」 must never be the whole story when this round
  // also gave up on an interrupted run.
  try {
    // WHICH NAMESPACE: the workspace's ONE declaration, read the same way every other face reads it
    // (`serve/report-routes.ts`, `cli/report.ts` — via `semantic/canonical-namespace.ts`, the only
    // reader of the key). ⛔ A NO-ARG `resolveExtractionNamespace(root)` here made the ONLY
    // mechanical refresh writer blind to `loop.semantic_warmup.served_model`: once the model window
    // had written objects under the declared namespace, the cache held TWO, the resolver answered
    // `ambiguous`, and this round threw BEFORE the write phase — so the carrier was never rewritten
    // again and the producer-change bypass merely retried the same throw every round
    // (`tasks/gap-ac1012-report-refresh-namespace-ambiguity-locks-carrier.md`; 硬规则 4c).
    // An UNDECLARED workspace keeps the resolver's own detection (⛔ no default is invented here);
    // an unreadable/malformed declaration fails BY NAME; and `ambiguous` stays a NAMED failure
    // below — 「pick the majority pair」 would make 「read it, and it is ambiguous」 look like
    // 「resolved」 (硬规则 3b).
    const canonicalNs = await importQuaySrc("semantic/canonical-namespace.ts");
    const canonical = canonicalNs.readCanonicalServedModel(root);
    if (canonical.error !== null) throw new Error(`the canonical served-model declaration is unusable — ${canonical.error}`);
    const resolved = namespace.resolveExtractionNamespace(
      root,
      canonical.source === "declared" ? { servedModel: canonical.servedModel } : undefined,
    );
    if (resolved.state === "ambiguous" || resolved.state === "unreadable") {
      throw new Error(`the extraction namespace is ${resolved.state} — ${resolved.reason ?? "no reason recorded"} (refusing to generate a report that would mix contracts)`);
    }
    const store = await readWorkspaceTaskStore(root);
    const prepared = service.prepareReportRun({
      root,
      tasks: store.tasks,
      malformed: store.malformed,
      provider: store.provider,
      namespace: resolved.namespace,
      execution: "inline",
      now: () => new Date(now()),
    });

    // ② SEGMENT 1 — the child executes to the checkpoint and exits (its pid is then really gone).
    const cli = resolveQuayCliArgv();
    if (cli.argv.length === 0) throw new Error(cli.reason ?? "the quay CLI is unresolvable");
    const child = spawnSync(
      cli.argv[0],
      [...cli.argv.slice(1), "report", "run", "--execute-run", prepared.runId, "--root", root, "--json"],
      {
        cwd: root,
        env: { ...process.env, [checkpointEnv]: checkpointPhase },
        encoding: "utf8",
        timeout: 600_000,
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    if (child.error) throw new Error(`report run segment 1 could not be spawned (${(child.error as Error).message})`);
    const afterChild = manifestStore.readRun(root, prepared.runId);
    if (afterChild.state !== "ok" || !afterChild.run) {
      throw new Error(`segment 1 left run ${prepared.runId} ${afterChild.state}: ${afterChild.reason ?? ""} (child exit ${child.status})`);
    }
    const dangling = runStore.danglingStartedPhase(afterChild.run);
    if (afterChild.run.phase !== "running" || !dangling || dangling.phase !== checkpointPhase) {
      throw new Error(
        `checkpoint-not-observed: segment 1 (exit ${child.status}) left phase ${afterChild.run.phase}` +
          `${dangling ? ` with ${dangling.phase}#${dangling.attempt} started` : " with no dangling started phase"}` +
          ` — stderr: ${firstLine(child.stderr)}`,
      );
    }

    // ③ SEGMENT 2 — the recovery entry terminalises THAT run (its write phase holds the carrier).
    const resumed = await service.resumeReportRun({ root, runId: prepared.runId, refreshIntervalMinutes, now: () => new Date(now()) });
    if (resumed.outcome === "executor-alive") throw new Error(`executor-alive:${prepared.runId} — ${resumed.result.error ?? "a live executor owns the run"}`);
    if (resumed.outcome !== "resumed" || resumed.result.error || resumed.result.run?.phase !== "succeeded") {
      throw new Error(`report run segment 2 did not succeed (${resumed.outcome}): ${resumed.result.error ?? resumed.result.run?.phase ?? "no reading"}`);
    }
    return {
      runId: prepared.runId,
      reportId: resumed.result.report?.reportId ?? null,
      phase: resumed.result.run.phase,
      error: null,
      // ① 's readings, so the round can state which orphans it abandoned and why (AC1/AC2).
      interruptedRuns,
      // The verdict is READ off the persisted manifest, not derived here: the gate ran inside the
      // service's write phase, and this module must not hold a second opinion about it.
      latestPromotion: resumed.result.run.latestPromotion ?? null,
    };
  } catch (e) {
    const message = (e as Error)?.message ?? String(e);
    throw new ReportPipelineFailure(abandonedSuffix === "" ? message : `${message}${abandonedSuffix}`, interruptedRuns);
  }
}

// ── the carrier reading (three states + the freshness the gate needs) ────────────────────────────

export type CarrierState = "ok" | "absent" | "unreadable";
/** AC-1012: the producer-binding reading, in the service's own three values (⛔ never a boolean —
 *  「块缺席」, 「身份读不懂」 and 「绑定成功」 are three different facts). */
export type CarrierProducerBindingState = "bound" | "unbound" | "absent";
export interface CarrierReading {
  state: CarrierState;
  /** The document's own `evaluated` (⛔ `null` = absent/unreadable, never `false` by default). */
  evaluated: boolean | null;
  reason: string | null;
  generatedAt: string | null;
  runId: string | null;
  reportId: string | null;
  tasksScanned: number | null;
  sections: number | null;
  snapshotHash: string | null;
  /** The cadence the carrier DECLARES (AC-991). `null` = the document declares none — a one-shot
   *  carrier, not a live one. */
  refreshIntervalMinutes: number | null;
  /** AC-1012: the 40-hex blob id of the source that wrote this carrier, or `null` when the carrier
   *  declares none / an unreadable one. */
  producerSha: string | null;
  producerBindingState: CarrierProducerBindingState;
  /** Why the binding is absent/unbound (null ⇔ bound). */
  producerBindingReason: string | null;
}

/** Read the carrier through the SERVICE's own reader (so this module never decides what a valid
 *  carrier document is). Three states stay apart: `absent` ("no carrier yet") is NOT `unreadable`
 *  ("a carrier nothing can parse"). */
export async function readCarrier(root: string): Promise<CarrierReading> {
  const carrier = await importQuaySrc("report/report-goal-carrier.ts");
  const read = carrier.readGoalCarrier(root);
  if (read.state !== "ok" || !read.carrier) {
    return {
      state: read.state === "absent" ? "absent" : "unreadable",
      evaluated: null,
      reason: read.reason,
      generatedAt: null,
      runId: null,
      reportId: null,
      tasksScanned: null,
      sections: null,
      snapshotHash: null,
      refreshIntervalMinutes: null,
      producerSha: null,
      producerBindingState: "absent",
      producerBindingReason: read.producerBindingReason ?? read.reason,
    };
  }
  const c = read.carrier;
  return {
    state: "ok",
    evaluated: c.evaluated === true,
    reason: c.reason ?? null,
    generatedAt: typeof c.generatedAt === "string" ? c.generatedAt : null,
    runId: c.runId ?? null,
    reportId: c.reportId ?? null,
    tasksScanned: c.maintenance?.tasksScanned ?? null,
    sections: c.maintenance?.sections ?? null,
    snapshotHash: c.report?.snapshotHash ?? null,
    refreshIntervalMinutes: typeof c.refreshIntervalMinutes === "number" ? c.refreshIntervalMinutes : null,
    producerSha: read.producerSha ?? null,
    producerBindingState: read.producerBindingState,
    producerBindingReason: read.producerBindingReason ?? null,
  };
}

/** Milliseconds since the carrier was written, or `null` when that cannot be read (absent /
 *  unreadable / no parseable `generatedAt`). ⛔ `null` is NOT 「old」 and NOT 「fresh」 — the caller
 *  records it as an unevaluated freshness, never as a value that happens to compare favourably. */
function carrierAgeMs(reading: CarrierReading, now: number): number | null {
  if (reading.state !== "ok" || !reading.generatedAt) return null;
  const at = Date.parse(reading.generatedAt);
  if (!Number.isFinite(at)) return null;
  return Math.max(0, now - at);
}

// ── THE MODEL WINDOW (GOAL-923 / AC-1048) ───────────────────────────────────────────────────────
//
// WHY IT EXISTS. The deterministic window is a PROVISIONAL reading (`REFRESH_SYNTHESIS_POLICY`):
// it keeps the AC-989 summary carrier live and, by the promotion gate's own judgement (AC-1004), it
// can never hold the FORMAL `latest` pointer — a deterministic report carries no Claude map/reduce.
// Measured 2026-12-23: `.quay/report-goal-920.json` was refreshed every interval while
// `.quay/reports/latest.json` had not advanced since 2026-12-21T16:27Z (2679 min), 19 consecutive
// deterministic runs each recording `latestPromotion.moved:false`. The missing piece was never a
// judge — the judge is correct — it was a PERIODIC CALLER THAT ACTUALLY RUNS THE MODEL.
//
// ONE PRODUCER, TWO WINDOWS. ⛔ This is not a second producer: the same routine round drives both
// windows, and BOTH end in the report service's single write-phase gate. The model window adds no
// promotion rule of its own (it never calls `writeLatest`, never re-decides eligibility); it reads
// the verdict the service recorded on the manifest and cross-checks it against `latest.json` on
// disk. A window that ASSERTS a promotion the pointer does not carry is a named failure, not a
// green reading (硬规则 3b / AC2-①).
//
// ⛔ THE MODEL MAP/REDUCE NEVER RUNS INSIDE A DRIVER ROUND. The one real model run measured in this
// workspace (`rep-20261221T150526Z-9937f0`) spent 45 launcher calls and ~82 minutes; the
// deterministic path is seconds. So the model window is SEPARATED EXECUTION + CROSS-ROUND RESUMABLE:
// this round PREPARES the run (the synthesis plan is frozen on the manifest), spawns a DETACHED
// executor and records `running`; later rounds OBSERVE it (live executor ⇒ zero new runs) and, if
// the executor died, spawn a detached RESUME through the service's recovery entry. The exact-arg
// assertion ACs need is the `prepare` seam, not 「a spawn happened」.
//
// ⛔ THE DETERMINISTIC WINDOW NEVER RESUMES A MODEL RUN (see `runReportPipeline`): a resume runs the
// whole map/reduce in-process, so one dead model run would otherwise block the quality driver for
// an hour. The model window owns model runs; the deterministic window owns deterministic ones.

/** The model window's synthesis plan, built from the SAME role constant and DEFAULT limits the
 *  production adapter uses (⛔ no second spelling of either). */
export const MODEL_WINDOW_SYNTHESIS_POLICY = "model-periodic";
export const MODEL_WINDOW_ROLE = "report-synthesizer";

/** Durable keys in `.quay/routine-last-run.json` (ONE shared map; names never collide). */
export const MODEL_WINDOW_RUN_KEY = `${ROUTINE_NAME}@model@run`;
export const MODEL_WINDOW_PID_KEY = `${ROUTINE_NAME}@model@pid`;
export const MODEL_WINDOW_LAST_KEY = `${ROUTINE_NAME}@model@lastStart`;

/** DRILL-ONLY injection seams (negative controls, AC2). Each one SIMULATES a defect in the
 *  producer; ⛔ none of them changes what the verifier does — the verifier is the same code on the
 *  default path. `scripts/test.sh` and the round's own tests exercise them; production never sets
 *  them. Kept as exported constants so the test and the evidence cite the SAME spelling. */
export const DRILL_CLAIM_MOVED_ENV = "QUAY_REPORT_REFRESH_DRILL_CLAIM_MOVED";
export const DRILL_DETERMINISTIC_PLAN_ENV = "QUAY_REPORT_REFRESH_DRILL_DETERMINISTIC_PLAN";
export const DRILL_NO_TRANSPORT_ENV = "QUAY_REPORT_REFRESH_DRILL_NO_TRANSPORT";

export interface ModelWindowSynthesisPlan {
  source: "model" | "deterministic";
  role: string | null;
  limits: Record<string, number> | null;
}

/** The plan the model window prepares with. `limits` are the adapter's OWN defaults, optionally
 *  merged with the workspace's DECLARED overrides (`loop.report_refresh.model_*`); ⛔ a hand-copied
 *  numeric table would drift from `DEFAULT_MODEL_LIMITS`, and ⛔ an undeclared store gets no
 *  invented number. */
export async function modelWindowSynthesisPlan(overrides: Record<string, number> | null = null): Promise<ModelWindowSynthesisPlan> {
  const adapter = await importQuaySrc("report/report-model-call.ts");
  const limits = adapter.DEFAULT_MODEL_LIMITS;
  return { source: "model", role: MODEL_WINDOW_ROLE, limits: { ...limits, ...(overrides ?? {}) } };
}

/** THE PLAN GUARD (AC1-①, AC2-②). A plan that is not `source:"model"` with this job's role and a
 *  non-empty limit table cannot move the formal pointer — by the promotion gate's OWN definition —
 *  so preparing it would be a window that cannot keep its promise. Returns a NAMED refusal. */
export function assertModelWindowSynthesisPlan(plan: ModelWindowSynthesisPlan | null | undefined): { ok: boolean; reason: string | null } {
  const source = plan?.source ?? null;
  if (source !== "model") {
    return {
      ok: false,
      reason: `model window prepared a deterministic plan (synthesis.source=${JSON.stringify(source)}) — refusing to prepare a run that the promotion gate can never accept as the formal latest`,
    };
  }
  if (typeof plan?.role !== "string" || plan.role.trim() === "" || plan.role !== MODEL_WINDOW_ROLE) {
    return { ok: false, reason: `model window prepared a plan with role=${JSON.stringify(plan?.role ?? null)} — this job runs as ${JSON.stringify(MODEL_WINDOW_ROLE)} (GOAL-923 S2: role is provenance, not a default)` };
  }
  const limits = plan?.limits;
  if (!limits || typeof limits !== "object" || Object.keys(limits).length === 0) {
    return { ok: false, reason: `model window prepared a plan with no limits (${JSON.stringify(limits ?? null)}) — an unbounded model round is refused` };
  }
  return { ok: true, reason: null };
}

/** WHICH namespace the model run reads the extraction cache under (AC1/AC3, GOAL-923 S2). The
 *  value is the workspace's ONE canonical declaration (`loop.semantic_warmup.served_model`); an
 *  ABSENT declaration is refused by NAME (⛔ no `unassigned` substitution): a run under a namespace
 *  nobody declared would publish a serving identity that is not the one the workspace declares. */
export async function resolveModelWindowServedModel(root: string): Promise<{ ok: boolean; servedModel: string | null; reason: string | null }> {
  let canonical: any;
  try {
    const mod = await importQuaySrc("semantic/canonical-namespace.ts");
    canonical = mod.readCanonicalServedModel(root);
  } catch (e) {
    return { ok: false, servedModel: null, reason: `served-model-declaration-unreadable: ${(e as Error).message}` };
  }
  if (canonical?.error) return { ok: false, servedModel: null, reason: `served-model-declaration-unreadable: ${canonical.error}` };
  const servedModel = typeof canonical?.servedModel === "string" ? canonical.servedModel.trim() : "";
  if (canonical?.source !== "declared" || servedModel === "" || servedModel === "unassigned") {
    return {
      ok: false,
      servedModel: null,
      reason:
        `served-model-undeclared: ${canonical?.key ?? "loop.semantic_warmup.served_model"} is not declared in ${canonical?.configPath ?? ".quay/config.yml"} ` +
        `(resolved ${JSON.stringify(canonical?.servedModel ?? null)}) — the model window refuses to run under a namespace nobody declared; ` +
        `declare the real served model (⛔ the window never substitutes a default)`,
    };
  }
  return { ok: true, servedModel, reason: null };
}

export interface ModelWindowPrepareArgs {
  root: string;
  now: () => number;
  synthesis: ModelWindowSynthesisPlan;
  servedModel: string;
  refreshIntervalMinutes: number;
}
export interface ModelWindowPrepared {
  runId: string;
  snapshotId: string;
  servedModel: string;
}
export interface ModelExecutorSpawn {
  pid: number | null;
  logPath: string | null;
  error: string | null;
}

/** PREPARE the model run through the report service's OWN pipeline (⛔ no second generator). The
 *  synthesis plan is frozen on the manifest, which is what the detached executor re-reads — so
 *  「the caller asked for a model plan」 and 「the executor ran one」 are the same reading. */
export async function prepareModelWindowRun(args: ModelWindowPrepareArgs): Promise<ModelWindowPrepared> {
  const service = await importQuaySrc("report/report-service.ts");
  const namespaceMod = await importQuaySrc("report/report-namespace.ts");
  const resolution = namespaceMod.resolveExtractionNamespace(args.root, { servedModel: args.servedModel });
  if (resolution.state === "ambiguous" || resolution.state === "unreadable") {
    throw new Error(`the extraction namespace is ${resolution.state} — ${resolution.reason ?? "no reason recorded"} (refusing a model run that would mix contracts)`);
  }
  const store = await readWorkspaceTaskStore(args.root);
  const prepared = service.prepareReportRun({
    root: args.root,
    tasks: store.tasks,
    malformed: store.malformed,
    provider: store.provider,
    namespace: resolution.namespace,
    execution: "detached",
    synthesis: args.synthesis,
    now: () => new Date(args.now()),
  });
  return { runId: prepared.runId, snapshotId: prepared.snapshot.snapshotId, servedModel: resolution.namespace.servedModel };
}

/** SPAWN the detached executor (`--execute-run` for a first segment, `--resume` for a recovery
 *  segment) through the SAME CLI entry the routine itself resolves. Detached + unref ⇒ the 82-minute
 *  model map/reduce OUTLIVES this round and the driver is never blocked (and no 600s Bash budget is
 *  involved). The child's argv names the run id, which is what makes `executorAlive` able to tell a
 *  live executor from a recycled pid.
 *
 *  `refreshIntervalMinutes` is handed to the RESUME entry so a resumed execution still projects a
 *  carrier that DECLARES this routine's cadence (AC-991). ⛔ Without it a resumed model run would
 *  overwrite the AC-989 carrier with `refreshIntervalMinutes:null` — a one-shot shape — and the
 *  deterministic window would be the only thing keeping that reading alive. */
export function spawnDetachedReportExecutor(args: { root: string; runId: string; resume: boolean; refreshIntervalMinutes?: number | null }): ModelExecutorSpawn {
  const cli = resolveQuayCliArgv();
  if (cli.argv.length === 0) return { pid: null, logPath: null, error: cli.reason ?? "the quay CLI is unresolvable" };
  const runDir = path.join(args.root, ".quay", "reports", "runs", args.runId);
  try {
    fs.mkdirSync(runDir, { recursive: true });
    const logPath = path.join(runDir, args.resume ? "resume.log" : "execute.log");
    const fd = fs.openSync(logPath, "a");
    try {
      const verb = args.resume ? ["report", "run", "--resume", args.runId] : ["report", "run", "--execute-run", args.runId];
      const cadence =
        args.resume && typeof args.refreshIntervalMinutes === "number" && Number.isFinite(args.refreshIntervalMinutes)
          ? ["--refresh-interval-minutes", String(args.refreshIntervalMinutes)]
          : [];
      const child = spawn(process.execPath, [...cli.argv.slice(1), ...verb, "--root", args.root, "--json", ...cadence], {
        cwd: args.root,
        detached: true,
        stdio: ["ignore", fd, fd],
      });
      child.unref();
      return { pid: child.pid ?? null, logPath, error: null };
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    return { pid: null, logPath: null, error: (e as Error).message };
  }
}

export type ModelWindowAction =
  | "fresh"
  | "stale"
  | "running"
  | "resuming"
  | "started"
  | "failed"
  | "refused"
  | "disabled"
  | "not-due";

export interface ModelWindowReading {
  /** The window's own three-state reading (⛔ never folded into the deterministic window's). */
  state: "verified" | "not-evaluated" | "failed";
  action: ModelWindowAction;
  /** The run this window is judging (the one THIS round started, or the one it observed). */
  runId: string | null;
  phase: string | null;
  synthesisSource: string | null;
  modelCalls: number | null;
  servedModel: string | null;
  /** THE FORMAL POINTER'S SERVING IDENTITY (AC-1048): `provenance.transport`, read off the
   *  persisted manifest. `null` ⇔ the manifest carries none — never coerced to a plausible seam. */
  transport: string | null;
  /** `latest.json`'s OWN readback — the pointer, not this window's intent. */
  latestRunId: string | null;
  latestUpdatedAt: string | null;
  latestState: string | null;
  /** The service's verdict, read back from the manifest (`null` ⇔ the manifest carries none). */
  moved: boolean | null;
  reasons: string[];
  /** The manifest's age (same quantity AC-1048 measures: `run.json` mtime) and the promise it must
   *  meet (`2×` this window's declared cadence). */
  ageMinutes: number | null;
  thresholdMinutes: number;
  thresholdMet: boolean | null;
  /** THE VERDICT. `true` ⇔ the formal latest is THIS run, carried by a named transport, inside the
   *  threshold. Everything else is `false` + a named reason — 「frozen」 and 「fresh」 never share a
   *  shape (硬规则 3b). */
  fresh: boolean;
  /** `true` ⇔ a REPLACED run (a later run moved the pointer after this one) — its promotion claim
   *  is history, not an inconsistency. Kept apart from `fresh`, never counted as fresh. */
  superseded: boolean;
  /** When this round STARTED a new run, the assessment of the run it observed before starting it
   *  (so 「the previous run went stale」 and 「a new run started」 are both readable in one Fact). */
  previous?: ModelWindowReading | null;
  intervalMinutes: number;
  reason: string;
}

export interface ModelWindowSeams {
  /** Test seam for the PREPARE step — the AC1-① assertion point (the ACTUAL synthesis argument).
   *  Omitted ⇒ the production `prepareModelWindowRun`. */
  prepare?: (args: ModelWindowPrepareArgs) => Promise<ModelWindowPrepared> | ModelWindowPrepared;
  /** Test/drill seam for the detached spawn. Omitted ⇒ the production spawner. */
  spawnExecutor?: (args: { root: string; runId: string; resume: boolean; refreshIntervalMinutes?: number | null }) => ModelExecutorSpawn;
  /** Test seams for the service's own readers (the defaults import the `report/run-store/` carriers:
   *  `run-manifest.ts` for the manifest, `latest-pointer.ts` for the pointer). */
  readRun?: (root: string, runId: string) => any;
  readLatest?: (root: string) => any;
  /** Test seam for the clock used on the manifest's mtime (⛔ no wall-clock waits in tests). */
  now?: () => number;
  /** Drill seams (default `process.env`). */
  env?: Record<string, string | undefined>;
}

function modelReading(partial: Partial<ModelWindowReading> & Pick<ModelWindowReading, "state" | "action" | "reason">): ModelWindowReading {
  return {
    runId: null,
    phase: null,
    synthesisSource: null,
    modelCalls: null,
    servedModel: null,
    transport: null,
    latestRunId: null,
    latestUpdatedAt: null,
    latestState: null,
    moved: null,
    reasons: [],
    ageMinutes: null,
    thresholdMinutes: 0,
    thresholdMet: null,
    fresh: false,
    superseded: false,
    intervalMinutes: 0,
    ...partial,
  };
}

function stampModelMap(lastRunPath: string, updates: Record<string, unknown>): void {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  Object.assign(map, updates);
  fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
  fs.writeFileSync(lastRunPath, JSON.stringify(map, null, 1), "utf8");
}

/** Read the model window's manifest through the service's own reader (one layout owner). */
async function defaultReadRun(root: string, runId: string): Promise<{ state: string; run: any; reason: string | null }> {
  const store = await importQuaySrc("report/run-store/run-manifest.ts");
  return store.readRun(root, runId);
}
async function defaultReadLatest(root: string): Promise<{ state: string; pointer: any; reason: string | null }> {
  const store = await importQuaySrc("report/run-store/latest-pointer.ts");
  return store.readLatest(root);
}

/** The manifest's mtime — the SAME quantity AC-1048 measures with `fs.statSync`. `null` ⇔ it cannot
 *  be stat'ed (⛔ `null` is neither 「fresh」 nor 「old」). */
export function readRunManifestMtimeMs(root: string, runId: string): number | null {
  try {
    return fs.statSync(path.join(root, ".quay", "reports", "runs", runId, "run.json")).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * JUDGE ONE TERMINAL MODEL RUN. Every field is a READBACK:
 *   · `moved` / `reasons` from the manifest (the service's promotion verdict — ⛔ never re-derived);
 *   · `latestRunId`/`latestUpdatedAt` from `latest.json` on disk;
 *   · `transport`/`modelCalls` from the manifest's provenance/progress;
 *   · `ageMinutes` from `run.json`'s mtime; `thresholdMinutes = 2 × this window's cadence`.
 * AC2-① (drill): a producer that ASSERTS the promotion while the pointer does not name the run is
 * a NAMED failure whose first sentence quotes the pointer readback — `latest.json` is the authority,
 * not the round's claim. The drill seam only supplies the (wrong) claim; the cross-check is the same
 * permanent code that runs with no seam set.
 */
export async function assessModelTerminalRun(args: {
  root: string;
  run: any;
  servesIntervalMinutes: number;
  env: Record<string, string | undefined>;
  now: () => number;
  readLatest: (root: string) => { state: string; pointer: any; reason: string | null };
}): Promise<ModelWindowReading> {
  const { root, run, env } = args;
  const now = args.now;
  const runId = String(run?.runId ?? "");
  const phase = typeof run?.phase === "string" ? run.phase : null;
  const intervalMinutes = args.servesIntervalMinutes;
  const thresholdMinutes = intervalMinutes * 2;
  const synthesisSource = run?.synthesis?.source ?? null;
  const latest = await args.readLatest(root);
  const latestRunId = latest?.state === "ok" && typeof latest.pointer?.runId === "string" ? latest.pointer.runId : null;
  const latestUpdatedAt = latest?.state === "ok" && typeof latest.pointer?.updatedAt === "string" ? latest.pointer.updatedAt : null;
  const moved = typeof run?.latestPromotion?.moved === "boolean" ? run.latestPromotion.moved : null;
  const reasons = Array.isArray(run?.latestPromotion?.reasons) ? run.latestPromotion.reasons.map(String) : [];
  const modelCalls = Number.isInteger(run?.progress?.modelCalls) ? run.progress.modelCalls : null;
  const servedModel = typeof run?.provenance?.servedModel === "string" ? run.provenance.servedModel : null;
  const declaredTransport = typeof run?.provenance?.transport === "string" && run.provenance.transport.trim() !== "" ? run.provenance.transport : null;
  const transport = env[DRILL_NO_TRANSPORT_ENV] === "1" ? null : declaredTransport;
  const mtimeMs = readRunManifestMtimeMs(root, runId);
  const ageMinutes = mtimeMs === null ? null : Math.max(0, (now() - mtimeMs) / MINUTE_MS);
  const thresholdMet = ageMinutes === null ? null : ageMinutes <= thresholdMinutes;
  const pointedAtRun = latestRunId === runId;
  const pointerAfterRun =
    latestUpdatedAt !== null && mtimeMs !== null && Number.isFinite(Date.parse(latestUpdatedAt)) && Date.parse(latestUpdatedAt) >= mtimeMs;

  // ── AC2-②: a run in the MODEL slot that carries a deterministic plan cannot move the pointer ──
  if (synthesisSource !== "model") {
    return modelReading({
      state: "failed",
      action: "failed",
      runId,
      phase,
      synthesisSource,
      latestRunId,
      latestUpdatedAt,
      latestState: latest?.state ?? null,
      moved,
      reasons,
      ageMinutes,
      thresholdMinutes,
      thresholdMet,
      intervalMinutes,
      reason: `model window prepared a deterministic plan (the persisted run ${runId} carries synthesis.source=${JSON.stringify(synthesisSource)}) — a deterministic report can never be the formal latest`,
    });
  }

  // ── AC2-①: a promotion CLAIM the pointer does not carry is a named failure ────────────────────
  // A run whose `moved:true` was superseded by a LATER write (`latest.json` moved after this run's
  // own manifest was written) is history, not a lie — it reads `stale:superseded`. The DRILL makes
  // the producer ASSERT the claim with no freshness basis, so the cross-check must fire even when a
  // later pointer exists: that is the arm the negative control exists for.
  const superseded = moved === true && !pointedAtRun && pointerAfterRun;
  const drillClaim = env[DRILL_CLAIM_MOVED_ENV] === "1";
  const claimedMoved = drillClaim || moved === true;
  if (claimedMoved && !pointedAtRun && (drillClaim || !superseded)) {
    const pointer = latest?.state === "ok" ? `names ${JSON.stringify(latestRunId)}` : `is ${String(latest?.state ?? "unreadable")} (${latest?.reason ?? "no reason recorded"})`;
    return modelReading({
      state: "failed",
      action: "failed",
      runId,
      phase,
      synthesisSource,
      modelCalls,
      servedModel,
      transport,
      latestRunId,
      latestUpdatedAt,
      latestState: latest?.state ?? null,
      moved,
      reasons,
      ageMinutes,
      thresholdMinutes,
      thresholdMet,
      intervalMinutes,
      reason: `latest.json readback ${pointer}, not ${runId} — a promotion claim the pointer does not carry is not fresh (⛔ the pointer is the authority, never this round's claim)`,
    });
  }

  const fresh =
    phase === "succeeded" &&
    moved === true &&
    pointedAtRun &&
    transport !== null &&
    thresholdMet === true;
  if (fresh) {
    return modelReading({
      state: "verified",
      action: "fresh",
      runId,
      phase,
      synthesisSource,
      modelCalls,
      servedModel,
      transport,
      latestRunId,
      latestUpdatedAt,
      latestState: latest?.state ?? null,
      moved,
      reasons,
      ageMinutes,
      thresholdMinutes,
      thresholdMet,
      fresh: true,
      intervalMinutes,
      reason: `fresh: latest.json names ${runId}; transport=${JSON.stringify(transport)}; manifest age ${ageMinutes === null ? "unreadable" : `${Math.round(ageMinutes)}m`} <= ${thresholdMinutes}m (2×${intervalMinutes}m); modelCalls=${String(modelCalls ?? null)}`,
    });
  }
  const stale: string[] = [];
  if (phase !== "succeeded") stale.push(`run phase=${JSON.stringify(phase)}`);
  if (moved === false) stale.push(`latestPromotion.moved=false (${reasons.length > 0 ? reasons.join("; ") : "the service recorded no reason"})`);
  if (moved === null) stale.push("the manifest carries no latestPromotion verdict (⛔ absence is not moved:false)");
  if (!pointedAtRun) stale.push(`latest.json ${latest?.state === "ok" ? `names ${JSON.stringify(latestRunId)}` : `is ${String(latest?.state ?? "missing")}`} — freshness is judged separately by ageMinutes vs thresholdMinutes, never by this pointer alone`);
  if (transport === null) stale.push(`provenance.transport is missing/empty (declared ${JSON.stringify(declaredTransport)}) — the serving identity is invisible`);
  if (thresholdMet !== true) stale.push(`manifest age ${ageMinutes === null ? "unreadable" : `${Math.round(ageMinutes)}m`} exceeds ${thresholdMinutes}m (2×${intervalMinutes}m)`);
  return modelReading({
    state: "not-evaluated",
    action: "stale",
    runId,
    phase,
    synthesisSource,
    modelCalls,
    servedModel,
    transport,
    latestRunId,
    latestUpdatedAt,
    latestState: latest?.state ?? null,
    moved,
    reasons,
    ageMinutes,
    thresholdMinutes,
    thresholdMet,
    superseded,
    intervalMinutes,
    reason: `${superseded ? "superseded: " : "frozen: "}the formally promoted latest is NOT this run — ${stale.join(" | ")}`,
  });
}

/** The `2×` promise threshold this window promises, for the Fact and the evidence. */
export function modelWindowThresholdMinutes(intervalMinutes: number): number {
  return intervalMinutes * 2;
}

/**
 * ONE MODEL-WINDOW STEP. Order is the point:
 *   ① not assembled (auto with no tracked latest demand / declared disabled / bad declaration)
 *      ⇒ no `modelWindow` field at all (the routine's Fact is byte-identical to before);
 *   ② a recorded model run IN FLIGHT ⇒ live executor = `running`, zero new prepares (AC1-②);
 *      dead executor = a DETACHED resume (never inline, never a second run);
 *   ③ a TERMINAL model run ⇒ `assessModelTerminalRun` (AC2-①/③, AC4-①);
 *   ④ nothing in flight + the window is due ⇒ prepare+spawn a new model run (AC1-①/③);
 *   ⑤ nothing in flight + not due + no terminal reading ⇒ `not-due`.
 */
export async function runModelWindow(
  opts: ReportRefreshRunOptions,
  started: number,
  resolution: ReportModelWindowResolution,
): Promise<ModelWindowReading | null> {
  if (!resolution.enabled) return null;
  const root = opts.root;
  const seams = opts.modelWindow ?? {};
  const now = seams.now ?? opts.now ?? Date.now;
  const env = seams.env ?? process.env;
  const lastRunPath = lastRunPathOf(opts);
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  // The THRESHOLD is AC-1048's promise: `2×` the cadence the carrier DECLARES (the section's own
  // `interval:`), ⛔ not `2×` the model sub-cadence. A declared `model_interval` may only be
  // SHORTER, so a stale formal pointer is detected at least as early as AC-1048 requires.
  const intervalMinutes = opts.read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  const cadenceMinutes = resolution.intervalMinutes;
  const readRun = seams.readRun ?? ((r: string, id: string) => defaultReadRun(r, id));
  const readLatest = seams.readLatest ?? ((r: string) => defaultReadLatest(r));
  const spawnExecutor = seams.spawnExecutor ?? spawnDetachedReportExecutor;
  const prepare = seams.prepare ?? prepareModelWindowRun;
  const recordedRunId = typeof map[MODEL_WINDOW_RUN_KEY] === "string" && String(map[MODEL_WINDOW_RUN_KEY]).trim() !== "" ? String(map[MODEL_WINDOW_RUN_KEY]) : null;

  // ② OBSERVE THE RECORDED RUN — in flight or terminal.
  if (recordedRunId !== null) {
    const read = await readRun(root, recordedRunId);
    if (read.state === "ok" && read.run) {
      const run = read.run;
      const phase = typeof run.phase === "string" ? run.phase : "";
      if (phase === "running" || phase === "queued") {
        const runStore = await importQuaySrc("report/run-store/run-recovery.ts");
        const onManifest = runStore.executorAlive(typeof run.executorPid === "number" ? run.executorPid : null, recordedRunId);
        const recordedPid = Number(map[MODEL_WINDOW_PID_KEY]);
        const onSpawn =
          Number.isInteger(recordedPid) && recordedPid > 0 ? runStore.executorAlive(recordedPid, recordedRunId) : { alive: false, reason: "no spawn pid recorded" };
        if (onManifest.alive || onSpawn.alive) {
          const live = onManifest.alive ? onManifest : onSpawn;
          return modelReading({
            state: "not-evaluated",
            action: "running",
            runId: recordedRunId,
            phase,
            synthesisSource: run.synthesis?.source ?? null,
            modelCalls: Number.isInteger(run.progress?.modelCalls) ? run.progress.modelCalls : null,
            intervalMinutes,
            thresholdMinutes: modelWindowThresholdMinutes(intervalMinutes),
            reason: `not-evaluated:running — ${recordedRunId} is ${phase} and its executor is ALIVE (pid ${String(live.pid ?? "?")}: ${live.reason ?? "live"}); zero new runs prepared this round`,
          });
        }
        if (opts.halted) {
          return modelReading({
            state: "not-evaluated",
            action: "running",
            runId: recordedRunId,
            phase,
            intervalMinutes,
            thresholdMinutes: modelWindowThresholdMinutes(intervalMinutes),
            reason: `halted: ${recordedRunId} is ${phase} with NO live executor, but the round is halted — no resume spawned (halt gates the spawn, ⛔ not the reading)`,
          });
        }
        // ⛔ SEPARATED EXECUTION: the resume is a DETACHED child, never this round.
        const spawn = spawnExecutor({ root, runId: recordedRunId, resume: true, refreshIntervalMinutes: intervalMinutes });
        if (spawn.error !== null) {
          return modelReading({
            state: "failed",
            action: "failed",
            runId: recordedRunId,
            phase,
            intervalMinutes,
            thresholdMinutes: modelWindowThresholdMinutes(intervalMinutes),
            reason: `the interrupted model run ${recordedRunId} could not be re-spawned for resume — ${spawn.error}`,
          });
        }
        stampModelMap(lastRunPath, { [MODEL_WINDOW_PID_KEY]: spawn.pid ?? null });
        return modelReading({
          state: "not-evaluated",
          action: "resuming",
          runId: recordedRunId,
          phase,
          intervalMinutes,
          thresholdMinutes: modelWindowThresholdMinutes(intervalMinutes),
          reason: `resuming: ${recordedRunId} is ${phase} with no live executor — spawned a DETACHED resume (pid ${String(spawn.pid ?? "?")}); this round did not run the map/reduce`,
        });
      }
      // TERMINAL — judge it (AC2/AC4) before deciding whether a new run is due.
      const terminal = await assessModelTerminalRun({ root, run, servesIntervalMinutes: intervalMinutes, env, now, readLatest });
      if (terminal.state === "failed") return terminal;
      const lastStart = Number(map[MODEL_WINDOW_LAST_KEY]);
      const due = isDue({ kind: "interval", minutes: cadenceMinutes }, { now: started, lastRun: lastStart });
      if (due && !opts.halted) {
        const startedReading = await startModelWindowRun({ opts, started, resolution, seams, env, prepare, spawnExecutor, lastRunPath });
        return startedReading.state === "failed" ? startedReading : { ...startedReading, previous: terminal } as unknown as ModelWindowReading;
      }
      return { ...terminal, reason: `${terminal.reason}${due && opts.halted ? " | halted: a new model run was NOT started" : ` | not-due: last model window start ${Number.isFinite(lastStart) && lastStart > 0 ? `${Math.round((started - lastStart) / MINUTE_MS)}m ago` : "never"} within the ${cadenceMinutes}m model cadence`}` };
    }
    // The recorded run cannot be read — a named reading, never a silent new run next round.
    return modelReading({
      state: "not-evaluated",
      action: "stale",
      runId: recordedRunId,
      intervalMinutes,
      thresholdMinutes: modelWindowThresholdMinutes(intervalMinutes),
      reason: `the recorded model run ${recordedRunId} is ${read.state} — ${read.reason ?? "no reason recorded"} (⛔ 「the run is gone」 is not 「fresh」; no new run is started from an unreadable record)`,
    });
  }

  // ④ NO RECORDED RUN — start one if due (a window that never ran is due; `isDue` says so).
  const lastStart = Number(map[MODEL_WINDOW_LAST_KEY]);
  if (!isDue({ kind: "interval", minutes: cadenceMinutes }, { now: started, lastRun: lastStart })) {
    return modelReading({
      state: "not-evaluated",
      action: "not-due",
      intervalMinutes,
      thresholdMinutes: modelWindowThresholdMinutes(intervalMinutes),
      reason: `not due: no model run is in flight and the last model window start was ${Math.round((started - lastStart) / MINUTE_MS)}m ago within the ${cadenceMinutes}m cadence — nothing ran`,
    });
  }
  if (opts.halted) {
    return modelReading({
      state: "not-evaluated",
      action: "not-due",
      intervalMinutes,
      thresholdMinutes: modelWindowThresholdMinutes(intervalMinutes),
      reason: "halted: the model window is due but the round is halted — zero runs (halt gates the spawn)",
    });
  }
  return startModelWindowRun({ opts, started, resolution, seams, env, prepare, spawnExecutor, lastRunPath });
}

/** The START half of the model window (AC1-①: the ACTUAL synthesis argument is asserted at the
 *  `prepare` seam; 「a spawn happened」 is not the assertion). The PLAN GUARD and the SERVED-MODEL
 *  GUARD run BEFORE anything is prepared, so a refused window is zero-cost and named. */
async function startModelWindowRun(args: {
  opts: ReportRefreshRunOptions;
  started: number;
  resolution: ReportModelWindowResolution;
  seams: ModelWindowSeams;
  env: Record<string, string | undefined>;
  prepare: (a: ModelWindowPrepareArgs) => Promise<ModelWindowPrepared> | ModelWindowPrepared;
  spawnExecutor: (a: { root: string; runId: string; resume: boolean }) => ModelExecutorSpawn;
  lastRunPath: string;
}): Promise<ModelWindowReading> {
  const { opts, resolution, env, lastRunPath } = args;
  const root = opts.root;
  const now = args.seams.now ?? opts.now ?? Date.now;
  const intervalMinutes = opts.read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  const cadenceMinutes = resolution.intervalMinutes;
  const base = { intervalMinutes, thresholdMinutes: modelWindowThresholdMinutes(intervalMinutes) };
  // AC2-② drill: the deterministic plan is what a REGRESSED builder would hand the prepare path.
  const plan: ModelWindowSynthesisPlan =
    env[DRILL_DETERMINISTIC_PLAN_ENV] === "1"
      ? { source: "deterministic", role: null, limits: null }
      : await modelWindowSynthesisPlan(resolution.limits);
  const planGuard = assertModelWindowSynthesisPlan(plan);
  if (!planGuard.ok) {
    return modelReading({ ...base, state: "failed", action: "failed", synthesisSource: plan.source, reason: planGuard.reason ?? "the model window refused a non-model plan" });
  }
  const served = await resolveModelWindowServedModel(root);
  if (!served.ok) {
    return modelReading({ ...base, state: "not-evaluated", action: "refused", synthesisSource: plan.source, reason: served.reason ?? "the served model could not be resolved" });
  }
  let prepared: ModelWindowPrepared;
  try {
    prepared = await args.prepare({ root, now, synthesis: plan, servedModel: served.servedModel as string, refreshIntervalMinutes: intervalMinutes });
  } catch (e) {
    return modelReading({ ...base, state: "failed", action: "failed", synthesisSource: plan.source, reason: `the model run could not be prepared — ${(e as Error).message}` });
  }
  const spawn = args.spawnExecutor({ root, runId: prepared.runId, resume: false });
  if (spawn.error !== null) {
    return modelReading({
      ...base,
      state: "failed",
      action: "failed",
      runId: prepared.runId,
      phase: "queued",
      synthesisSource: plan.source,
      servedModel: prepared.servedModel,
      reason: `the model run ${prepared.runId} was prepared but its DETACHED executor could not be spawned — ${spawn.error}`,
    });
  }
  stampModelMap(lastRunPath, {
    [MODEL_WINDOW_RUN_KEY]: prepared.runId,
    [MODEL_WINDOW_PID_KEY]: spawn.pid ?? null,
    [MODEL_WINDOW_LAST_KEY]: args.started,
  });
  return modelReading({
    ...base,
    state: "not-evaluated",
    action: "started",
    runId: prepared.runId,
    phase: "queued",
    synthesisSource: plan.source,
    servedModel: prepared.servedModel,
    reason:
      `started: prepared ${prepared.runId} with synthesis.source=model role=${plan.role} limits=${Object.keys(plan.limits ?? {}).length} key(s) and spawned a DETACHED executor ` +
      `(pid ${String(spawn.pid ?? "?")}, log ${spawn.logPath ?? "?"}) on the ${cadenceMinutes}m model cadence — the map/reduce runs OUTSIDE this round and later rounds observe/resume it`,
  });
}

// ── the round ────────────────────────────────────────────────────────────────────────────────────

export interface ReportRefreshRunOptions {
  /** Workspace root: the carrier lives at `<root>/<CARRIER_REL>` and the durable window at
   *  `<root>/<ROUTINE_LAST_RUN_REL>` (⛔ never the driver process's cwd). */
  root: string;
  read: ReportRefreshConfigRead;
  /** Round context — `halted` gates the RUN, not the routine track. */
  halted?: boolean;
  /** Seams: the clock, the durable-window path, the pipeline and the carrier reader. */
  now?: () => number;
  lastRunPath?: string;
  runReport?: (root: string, now: () => number, refreshIntervalMinutes: number | null) => Promise<ReportRunSummary>;
  readCarrier?: (root: string) => Promise<CarrierReading>;
  /** The MODEL WINDOW's seams (GOAL-923 / AC-1048). Omitted in production ⇒ the real prepare /
   *  detached-spawn / service readers. */
  modelWindow?: ModelWindowSeams;
}

const MINUTE_MS = 60_000;

/** The durable key carrying the last cadence signature this routine ACTED on — `<declared cadence>@
 *  <the write that declared it>`, so it says 「the carrier declared no interval」 AND 「on WHICH
 *  overwrite」 (a value-only signature could not tell two successive one-shot writes apart; see
 *  `carrierEventIdentity`). One key pair, the sibling's `@producer_identity@attempt` discipline: the
 *  signature is what makes the bypass once-per-observation — ⛔ never once-per-value, and ⛔ never
 *  once-per-round. */
export const CADENCE_ATTEMPT_KEY = `${ROUTINE_NAME}@cadence@attempt`;

/** AC-1012: the same once-per-observation discipline, keyed on the PRODUCER identity instead of the
 *  cadence. A carrier that names a producer the disk no longer has is a state change this round must
 *  act on; the signature makes that bypass happen once per distinct observation (⛔ never per round). */
export const PRODUCER_ATTEMPT_KEY = `${ROUTINE_NAME}@producer_identity@attempt`;

/** WHICH WRITE produced the carrier we are reading — the EVENT identity a bypass signature needs.
 *
 *  A state-change bypass exists to act ONCE PER OBSERVATION (「this carrier declares another cadence」
 *  / 「this carrier names another producer」), so the signature has to name the OBSERVATION. Keyed on
 *  the VALUE alone it named only the state, and the state repeats: every one-shot run writes
 *  `refreshIntervalMinutes:null`, so `String(null)` was the signature of the FIRST such overwrite and
 *  of every later one. The first consumed the bypass for the whole durable window and every later
 *  one-shot was invisible to this reader — measured 2026-12-21: the stamp held `"null"` (written
 *  2026-12-20T09:36:59Z), the producer kept evaluating with `forceDueRoutines:["report-refresh"]` in
 *  its own Fact, and the undeclared carrier stayed published for the full 720m
 *  (`tasks/gap-ac991-cadence-bypass-consumed-by-value.md`). The same shape applied to the producer
 *  bypass: a repeatedly-declared stale sha was one signature.
 *
 *  The event is the carrier's own `runId` — WHICH run wrote these bytes. ⛔ This does not bind the
 *  carrier's `runId` to anything (that is AC-1007's ruling space: this module only READS it, exactly
 *  as the freshness reading reads `generatedAt`). `<generatedAt>` is the fallback for a carrier that
 *  names no run, and `""` for one that names neither: an unidentifiable observation then degrades to
 *  the OLD once-per-window bound (safe — no per-round duty cycle) and never to 「never armed」. */
function carrierEventIdentity(before: CarrierReading): string {
  return before.runId ?? before.generatedAt ?? "";
}

/** Record the observation this routine ACTED ON (one read-modify-write, both keys).
 *  ⛔ Only ever called with a carrier that LANDED (see `recordSettledBypasses`): the signature claims
 *  「this state change was addressed」, and an attempt that installed nothing addressed nothing. */
function recordAttempt(lastRunPath: string, attemptKey: string, stampKey: string, signature: string, ts: number): void {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  map[attemptKey] = signature;
  map[stampKey] = ts;
  fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
  fs.writeFileSync(lastRunPath, JSON.stringify(map, null, 1), "utf8");
}

/** ⑦ Consume the state-change bypasses — stamped by the CARRIER THAT LANDED, ⛔ never by the attempt.
 *
 *  Each signature says 「this observation was addressed」, and it was only addressed when the bytes on
 *  disk show it: a carrier BOUND to the producer on disk (the producer bypass) that declares THIS
 *  routine's own interval (the cadence bypass). Stamping them with the attempt was the defect
 *  (`gap-meta-producer-attempt-key`): ONE failed refresh consumed the producer-change bypass for a
 *  legacy/unbound carrier, and the pre-fix carrier then read as `current` for the whole interval —
 *  AC-991 passing on it while AC-1012 failed and AC-1007 was not-evaluated.
 *
 *  A failed run / an unbound carrier leaves the signature UNSTAMPED ⇒ the bypass re-arms and the next
 *  round attempts again until a bound carrier is actually installed; the AC-1012 reading never waits
 *  out a full interval after a transient failure. The once-per-observation bound survives unchanged:
 *  once the carrier carries the observation's answer, the next round's `producerForces` /
 *  `cadenceForces` are false, so no `current`-bypassing re-run happens even though the stamp is only
 *  ever written on success. ⛔ The durable WINDOW (`writeLastRun` above) is a DIFFERENT reading and
 *  still advances on every attempt — it is a rate limiter, not a success ledger. A stamp we cannot
 *  persist degrades to 「every round is due」; it must never make this round's reading disappear. */
function recordSettledBypasses(args: {
  lastRunPath: string;
  started: number;
  cadenceSignature: string | null;
  producerSignature: string | null;
  after: CarrierReading;
  onDiskProducerSha: string | null;
  expectedIntervalMinutes: number;
}): void {
  const producerAddressed =
    args.producerSignature !== null &&
    args.after.state === "ok" &&
    args.after.producerBindingState === "bound" &&
    args.after.producerSha === args.onDiskProducerSha;
  const cadenceAddressed =
    args.cadenceSignature !== null && args.after.state === "ok" && args.after.refreshIntervalMinutes === args.expectedIntervalMinutes;
  if (!producerAddressed && !cadenceAddressed) return;
  try {
    if (cadenceAddressed && args.cadenceSignature !== null) {
      recordAttempt(args.lastRunPath, CADENCE_ATTEMPT_KEY, `${ROUTINE_NAME}@cadence`, args.cadenceSignature, args.started);
    }
    if (producerAddressed && args.producerSignature !== null) {
      recordAttempt(args.lastRunPath, PRODUCER_ATTEMPT_KEY, `${ROUTINE_NAME}@producer_identity`, args.producerSignature, args.started);
    }
  } catch {
    /* unpersisted ⇒ the bypass stays armed (the safe direction), reported by the next round's Fact. */
  }
}

const fact = makeRoutineFact(ROUTINE_NAME);

/** ONE due round. Order is the point: config → kill switch → halt → [deterministic window] →
 *  [model window]. Every early return names WHICH gate stopped it, so "disabled", "not due",
 *  "halted", "current" and "ran" never share a shape.
 *
 *  THE TWO WINDOWS ARE INDEPENDENT (GOAL-923 / AC-1048). The deterministic window keeps exactly the
 *  shape it had (AC-989/AC-991 carriers, `REFRESH_SYNTHESIS_POLICY`); the model window's reading is
 *  attached as `value.modelWindow` and NEVER interrupted by — or interrupts — the deterministic
 *  one. ⛔ When the model window is not assembled (`auto` with no tracked latest demand), the Fact
 *  is byte-identical to the pre-AC-1048 shape: a workspace that never asked for a model round pays
 *  nothing and sees nothing new. */
export async function runReportRefresh(opts: ReportRefreshRunOptions): Promise<Fact> {
  const now = opts.now ?? Date.now;
  const started = now();
  const read = opts.read;
  const base: Record<string, unknown> = {
    enabled: read.config?.enabled === true,
    intervalMinutes: read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES,
    carrier: CARRIER_REL,
  };

  // ① a bad declaration is `failed` (fail-closed), never a silent default. BOTH windows are off:
  //    a section that cannot say which cadence it declares cannot schedule either window.
  if (read.error) return stampFactOutcome(fact("failed", base, `config invalid — ${read.error} (nothing ran)`), "failed");
  // ② absent/disabled section: the kill switch is OBSERVABLE (the routine was assembled).
  if (!read.present || !read.config || read.config.enabled === false) {
    return stampFactOutcome(fact("not-evaluated", { ...base, enabled: false }, "disabled: loop.report_refresh is absent without a demand or says enabled:false — nothing ran"), "disabled");
  }
  // ③ halt gates BOTH runs, not the reading below.
  if (opts.halted) {
    return stampFactOutcome(fact("not-evaluated", base, "halted: the report run is suppressed (halt gates the run, not the routine track) — nothing ran"), "unknown");
  }

  // THE DETERMINISTIC WINDOW — unchanged, and FIRST: its carrier is the routine's own contract, so
  // a model-window outcome (running / not-due / stale) can never prevent it from landing.
  const deterministic = await runDeterministicWindow(opts, started);
  const resolution = resolveReportModelWindow(opts.root, read.config);
  if (!resolution.enabled) return deterministic;
  const model = await runModelWindow(opts, started, resolution);
  if (model === null) return deterministic;
  const composed = composeReportRefreshFact(deterministic, model);
  // A HARD model-window failure is a defect of THIS round, so its first sentence also goes to
  // stderr (the Fact stays on stdout). The negative-control arms (AC2) quote this line; a routine
  // that only wrote it into a JSON field would make 「exit 1」 and 「which reading failed」 two
  // separate lookups.
  if (model.state === "failed") process.stderr.write(`${String(model.reason ?? "").split("\n")[0] || "model window failed"}\n`);
  return composed;
}

/** Compose the round's ONE Fact from the two windows. The deterministic window keeps the top-level
 *  `state`/`value.action` (its carrier is what AC-989/AC-991 read), UNLESS the model window hands
 *  back a NAMED hard failure (AC2-①/②): an inconsistent promotion claim or a deterministic plan is
 *  a defect of THIS round and must exit non-zero, not be buried in a sub-object. The model window's
 *  full reading is always `value.modelWindow`. */
export function composeReportRefreshFact(deterministic: Fact, model: ModelWindowReading): Fact {
  const value = deterministic.value !== null && typeof deterministic.value === "object" && !Array.isArray(deterministic.value) ? (deterministic.value as Record<string, unknown>) : {};
  const merged = { ...value, modelWindow: model };
  if (model.state === "failed") {
    const first = String(model.reason ?? "").split("\n")[0] || "no reason recorded";
    return { ...deterministic, state: "failed", value: { ...merged, action: "failed" }, reason: `${first} | deterministic window: ${deterministic.state}/${String(value.action ?? "?")} — ${deterministic.reason}` };
  }
  if (deterministic.state === "verified") return { ...deterministic, value: merged };
  if (model.state === "verified") {
    return { ...deterministic, state: "verified", value: { ...merged, action: model.action }, reason: `model window fresh — ${model.reason} | deterministic window: ${deterministic.state}/${String(value.action ?? "?")} — ${deterministic.reason}` };
  }
  return { ...deterministic, value: merged };
}

/** The DETERMINISTIC window: prepare → two-process execute → the AC-989 carrier, exactly as before
 *  AC-1048 (see the module header). It NEVER resumes a model-sourced run (see `runReportPipeline`). */
async function runDeterministicWindow(opts: ReportRefreshRunOptions, started: number): Promise<Fact> {
  const now = opts.now ?? Date.now;
  const root = opts.root;
  const runReport = opts.runReport ?? runReportPipeline;
  const readCarrierFn = opts.readCarrier ?? readCarrier;
  const read = opts.read;
  const base: Record<string, unknown> = {
    enabled: read.config?.enabled === true,
    intervalMinutes: read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES,
    carrier: CARRIER_REL,
  };

  // ④ someone else's report run already refreshed it — a second full-store scan buys nothing.
  //    ⚠️ `current` ALSO requires the carrier to DECLARE THIS ROUTINE'S CADENCE (AC-991): a fresh
  //    `evaluated:true` carrier that declares no interval (or another one) was produced by something
  //    that is not this standing producer, so it must not be read as 「the mechanism keeps this
  //    current」 — that is the one-shot-vs-live confusion AC-991 exists to forbid. Such a carrier is
  //    a STATE CHANGE, not an interval (see ⑤), so it is acted on in the same round.
  const before = await readCarrierFn(root);
  const carrier = await importQuaySrc("report/report-goal-carrier.ts");
  const onDiskProducer = carrier.buildGoalCarrierProducerBinding(root);
  const ageMs = carrierAgeMs(before, started);
  const intervalMs = read.config.intervalMinutes * MINUTE_MS;
  const windowFact = {
    ...base,
    carrierState: before.state,
    carrierAgeMinutes: ageMs === null ? null : Math.round(ageMs / MINUTE_MS),
    // AC-1012: BOTH sides of the identity comparison are readings (12-hex prefixes), so a round that
    // re-ran because the producer moved says so in its own Fact (⛔ not folded into `current`, ⛔ not
    // a sentence inside `reason` in place of a field).
    carrierProducerSha: before.producerSha === null ? null : before.producerSha.slice(0, 12),
    onDiskProducerSha: onDiskProducer.producerSha === null ? null : onDiskProducer.producerSha.slice(0, 12),
  };
  // AC-1012: 「读不到生产者身份」 is a NAMED failure — ⛔ not `not-evaluated`, and ⛔ not a successful
  // `refreshed`. Without an on-disk identity no carrier can be bound to its writer; a round that
  // reported success anyway would BE the 「旧版生产者」 shape this AC exists to name (硬规则 3b).
  if (onDiskProducer.producerSha === null) {
    return stampFactOutcome(
      fact("failed", { ...windowFact, action: "failed", producerBindingReason: onDiskProducer.reason },
        `producer-identity-unavailable: ${onDiskProducer.producerPath} under ${root} cannot be read as a blob (${onDiskProducer.reason ?? "no reason recorded"}) — no carrier can be bound to its writer, so nothing ran`),
      "failed",
    );
  }
  const cadenceForces = before.state === "ok" && before.evaluated === true && before.refreshIntervalMinutes !== read.config.intervalMinutes;
  // AC-1012: a carrier written by a DIFFERENT producer is a STATE CHANGE, not an interval — it must
  // not read as `current` (the whole defect: the source moved, the carrier did not).
  const producerForces =
    before.state === "ok" && (before.producerBindingState !== "bound" || before.producerSha !== onDiskProducer.producerSha);

  // AC-1049: a BOUND-BUT-STALE carrier gets its bounded re-measure deadline ANCHORED HERE, on the
  // carrier the criterion reads — ⛔ not only in this round's ephemeral Fact (that was the defect:
  // `producerForces` re-measured, but nothing dated the mismatch, so a producer edit parked the
  // criterion in 「producer-stale with no due date」 until some later run happened to rewrite it).
  // It runs BEFORE every early return below (the `current` return and ⑤'s `not-due`) so a round that
  // does not re-run the pipeline still leaves the deadline behind. First observation wins, and only
  // this ONE arm is stamped: an `absent`/`unbound` carrier is the criterion's own not-evaluated arm
  // and is never given half a binding (see `stampGoalCarrierProducerStale`).
  let producerStaleStamp: Awaited<ReturnType<typeof carrier.stampGoalCarrierProducerStale>> | null = null;
  if (
    before.state === "ok" &&
    before.producerBindingState === "bound" &&
    before.producerSha !== null &&
    before.producerSha !== onDiskProducer.producerSha
  ) {
    try {
      producerStaleStamp = carrier.stampGoalCarrierProducerStale(root, {
        now: () => new Date(started),
        intervalMinutes: read.config.intervalMinutes,
      });
    } catch (e) {
      // A refused anchor must be a READING, not an exception that hides the round's verdict.
      producerStaleStamp = { written: false, producerStaleSince: null, intervalMinutes: null, reason: `stamp failed — ${(e as Error).message}` };
    }
  }
  const staleStampField = producerStaleStamp === null ? {} : { producerStaleStamp };
  // Surface the anchor in this round's own Fact as well as on disk: a REFUSED write must be visible
  // beside the verdict, not silently absent (硬规则 3b). The durable record the criterion reads is
  // the carrier, written above.
  Object.assign(windowFact, staleStampField);

  if (before.state === "ok" && before.evaluated === true && !cadenceForces && !producerForces && ageMs !== null && ageMs < intervalMs) {
    writeLastRun(lastRunPathOf(opts), ROUTINE_NAME, started);
    return stampFactOutcome(
      fact("verified", { ...windowFact, action: "current", runId: before.runId, reportId: before.reportId, snapshotHash: before.snapshotHash, tasksScanned: before.tasksScanned, sections: before.sections, refreshIntervalMinutes: before.refreshIntervalMinutes },
        `current: the carrier is a real measurement ${Math.round(ageMs / MINUTE_MS)}m old (< ${read.config.intervalMinutes}m) that declares this routine's own ${read.config.intervalMinutes}m cadence — zero runs (a manual or MCP report run already refreshed it)`),
      "ran-empty",
    );
  }

  // ⑤ the durable window (the loop's own lastRun map is IN-MEMORY ⇒ a driver restart re-fires).
  //    ONE exception, and it is a STATE CHANGE rather than an override: a carrier that declares the
  //    WRONG cadence (or none) bypasses the window ONCE per observed signature — waiting out the
  //    interval would leave a 「not refreshed by this mechanism」 carrier published as live for up to
  //    that whole interval. The signature is stamped next to the carrier that ADDRESSED it (⑦ — ⛔
  //    never with the attempt), so a round that fails to install a carrier declaring this cadence
  //    keeps the bypass armed and is retried, instead of one transient failure buying a whole
  //    interval of a stale carrier.
  const lastRunPath = lastRunPathOf(opts);
  const lastMap = readLastRunMap(lastRunPath);
  const last = Number(lastMap[ROUTINE_NAME]);
  //    ⚠️ The signature is `value@EVENT`, ⛔ NOT the value alone: the value repeats (every one-shot
  //    run writes `null`), so a value-only signature let the FIRST overwrite consume the bypass for
  //    the whole window and every later one-shot was invisible to this reader — the 720m window in
  //    `tasks/gap-ac991-cadence-bypass-consumed-by-value.md`. See `carrierEventIdentity`.
  const cadenceSignature = cadenceForces
    ? `${String(before.refreshIntervalMinutes)}@${carrierEventIdentity(before)}`
    : null;
  const cadenceBypassesWindow =
    cadenceSignature !== null && String(lastMap[CADENCE_ATTEMPT_KEY] ?? "") !== cadenceSignature;
  // AC-1012: the producer identity is the SECOND state-change bypass (same once-per-observation
  // discipline). Waiting out the interval would leave a carrier written by an older producer
  // published as live for up to the whole interval — the exact window AC-1012 closes.
  //    Same event-identity rule as the cadence bypass: a stale producer sha can be declared again
  //    and again by a newer write, and the VALUE alone would let the first observation eat the window.
  const producerSignature = producerForces
    ? `${String(before.producerSha)}@${carrierEventIdentity(before)}`
    : null;
  const producerBypassesWindow =
    producerSignature !== null && String(lastMap[PRODUCER_ATTEMPT_KEY] ?? "") !== producerSignature;
  if (
    !isDue({ kind: "interval", minutes: read.config.intervalMinutes }, { now: started, lastRun: last }) &&
    !cadenceBypassesWindow &&
    !producerBypassesWindow
  ) {
    const agoMin = Number.isFinite(last) && last > 0 ? Math.round((started - last) / MINUTE_MS) : null;
    return stampFactOutcome(
      fact("not-evaluated", { ...windowFact, minutesSinceLastRun: agoMin, action: "not-due" },
        `not due: ${agoMin === null ? "never ran (should be due — check the clock)" : `ran ${agoMin}m ago`} within the ${read.config.intervalMinutes}m interval — nothing ran`),
      "not-due",
    );
  }

  // ⑥ the run. The durable WINDOW is stamped FIRST (the attempt happens either way — see the header:
  //    the window is a rate limiter, and the Fact's state/action is what carries success vs failure).
  //    ⛔ The two state-change bypasses are NOT stamped here: one failed refresh would consume them
  //    and leave the carrier it could not replace published as `current` for the whole interval
  //    (`tasks/gap-meta-producer-attempt-key.md`, AC-1012). They are stamped in ⑦ on the bytes that
  //    landed — see `recordSettledBypasses`.
  let summary: ReportRunSummary;
  try {
    writeLastRun(lastRunPath, ROUTINE_NAME, started);
    summary = await runReport(root, now, read.config.intervalMinutes);
  } catch (e) {
    // ① 's readings survive the failure as a FIELD (硬规则 3): a round that abandoned an orphan and
    // then failed names BOTH — the abandoned run's own reason is never hidden behind the new run's.
    const abandonedReadings = e instanceof ReportPipelineFailure ? e.interruptedRuns : [];
    return stampFactOutcome(
      fact("failed", { ...windowFact, action: "failed", interruptedRuns: abandonedReadings.map((r) => ({ runId: r.runId, disposition: r.disposition, reason: r.reason })) },
        `report run failed — ${(e as Error).message} (the carrier was not touched; the durable window was advanced, the state-change bypass stays ARMED — the next round attempts again)`),
      "failed",
    );
  }
  if (summary.error || summary.phase !== "succeeded") {
    return stampFactOutcome(
      fact("failed", { ...windowFact, action: "failed", runId: summary.runId, phase: summary.phase, interruptedRuns: (summary.interruptedRuns ?? []).map((r) => ({ runId: r.runId, disposition: r.disposition, reason: r.reason })) }, `report run ${summary.phase} — ${summary.error ?? "no reason recorded"} (the carrier was not touched; the durable window was advanced, the state-change bypass stays ARMED — the next round attempts again)`),
      "failed",
    );
  }

  // The reading is taken on the BYTES THAT LANDED, after the run (硬规则 4c) — never on the run's
  // own intent.
  const after = await readCarrierFn(root);
  // ① 's readings: WHICH interrupted runs this round abandoned (and why) and which it resumed. A
  // round that quarantined an orphan is not the same fact as a round that found none (硬规则 3b), so
  // it is a field, not a sentence buried in the reason.
  const interrupted = summary.interruptedRuns ?? [];
  const quarantined = interrupted.filter((r) => r.disposition === "quarantined");
  const value = {
    ...windowFact,
    runId: summary.runId,
    reportId: summary.reportId,
    carrierState: after.state,
    evaluated: after.evaluated,
    snapshotHash: after.snapshotHash,
    tasksScanned: after.tasksScanned,
    sections: after.sections,
    refreshIntervalMinutes: after.refreshIntervalMinutes,
    interruptedRuns: interrupted.map((r) => ({ runId: r.runId, disposition: r.disposition, reason: r.reason })),
    // S4: the round STATES which synthesis policy it ran under and what the service's one gate
    // decided. Without this a periodic round's non-promotion is invisible (the carrier does not
    // carry it) and 「latest did not move」 would be indistinguishable from 「nobody looked」.
    // `null` ⇔ the manifest recorded no verdict (legacy run) — never coerced to `moved:false`.
    synthesisPolicy: REFRESH_SYNTHESIS_POLICY,
    latestPromotion: summary.latestPromotion,
  };
  // ⑦ the state-change bypasses are consumed by the BYTES THAT LANDED, ⛔ never by the attempt (see
  //    `recordSettledBypasses`). A run that installed no bound carrier leaves them armed, so the
  //    reading they exist to protect never waits out a whole interval after a transient failure.
  recordSettledBypasses({
    lastRunPath,
    started,
    cadenceSignature,
    producerSignature,
    after,
    onDiskProducerSha: onDiskProducer.producerSha,
    expectedIntervalMinutes: read.config.intervalMinutes,
  });
  if (after.state !== "ok") {
    return stampFactOutcome(fact("failed", { ...value, action: "failed" }, `the report run succeeded but ${CARRIER_REL} is ${after.state} — ${after.reason ?? "no reason recorded"} (the window was advanced, the state-change bypass stays ARMED — no carrier landed)`), "failed");
  }
  if (after.evaluated !== true) {
    return stampFactOutcome(fact("failed", { ...value, action: "failed" }, `the carrier was written with FALSE readings — ${after.reason ?? "the document names no reason"} (the criterion reads this as a failure, never as a pass; the window was advanced and the addressed bypass consumed)`), "failed");
  }
  return stampFactOutcome(
    fact("verified", { ...value, action: "refreshed" },
      `refreshed: a report run produced ${String(summary.reportId)} and installed ${CARRIER_REL} with every AC-989 reading true (${after.tasksScanned ?? "?"} task(s), snapshot ${after.snapshotHash ?? "?"})` +
        // The abandoned orphans are a READING of this round: a refresh that only happened because
        // the producer gave up on a run must say so, or 「went around a quarantined orphan」 and
        // 「there was nothing to go around」 would look identical.
        (quarantined.length === 0 ? "" : ` — abandoned ${quarantined.length} un-resumable interrupted run(s): ${quarantined.map((r) => `${r.runId} (${r.reason})`).join("; ")}`)),
    "ran-with-clusters",
  );
}

function lastRunPathOf(opts: ReportRefreshRunOptions): string {
  return opts.lastRunPath ?? path.join(opts.root, ROUTINE_LAST_RUN_REL);
}

// ── the routine (Layer 1b) ───────────────────────────────────────────────────────────────────────

export interface ReportRefreshRoutineOptions extends Omit<ReportRefreshRunOptions, "root" | "read"> {}

/** THE SECOND DUE CLOCK (`RoutineSpec.forceDue`) — the state-change reading evaluated BEFORE the
 *  driver decides whether to invoke this routine at all. Cheap (one carrier read + one identity
 *  read, ZERO producer spawn), WRITES NOTHING, never throws.
 *
 *  Why it must exist (task gap-meta-buildreportrefreshroutine): the round body's TWO state-change
 *  bypasses (`cadenceForces` / `producerForces`, ⑤) live INSIDE `runReportRefresh`, and the driver
 *  invokes a routine only when `scheduleIsDue(...)` says yes — a pure interval. So a carrier written
 *  by an OLDER producer / declaring ANOTHER cadence waits out the whole interval (default 720m)
 *  while AC-1007 / AC-1012 stay red, even though the state change was readable on disk in the very
 *  next round. This predicate is the SAME reading moved to the round's head; the sibling routines
 *  `throughput-ab-refresh` and `coldstart-carrier` already declare their second clock this way.
 *
 *  ⛔ It decides WHETHER the routine is invoked, never whether the report runs: the round re-reads
 *  every gate itself (durable window + once-per-observation signatures), so a forced invocation
 *  whose observation was already addressed lands on the round's own `current` / `not-due` answer.
 *
 *  Three shapes, never two (硬规则 3b): an `unbound` carrier whose sha differs from the producer on
 *  disk, or a carrier declaring another cadence ⇒ `forced:true`; a carrier BOUND to the on-disk
 *  producer that declares this routine's cadence ⇒ `forced:false, evaluated:true`; an unreadable
 *  carrier / producer identity ⇒ `evaluated:false` — which is NOT 「judged, no force」 and must
 *  never fabricate a state change. */
export async function evaluateReportRefreshForceDue(
  root: string,
  read: ReportRefreshConfigRead,
  opts: Pick<ReportRefreshRunOptions, "readCarrier"> = {},
): Promise<RoutineForceDueReading> {
  const expectedMinutes = read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  let before: CarrierReading;
  let onDiskProducerSha: string | null;
  let onDiskProducerPath: string;
  let onDiskReason: string | null;
  try {
    before = await (opts.readCarrier ?? readCarrier)(root);
    const carrier = await importQuaySrc("report/report-goal-carrier.ts");
    const onDisk = carrier.buildGoalCarrierProducerBinding(root);
    onDiskProducerSha = onDisk.producerSha ?? null;
    onDiskProducerPath = onDisk.producerPath;
    onDiskReason = onDisk.reason ?? null;
  } catch (e) {
    return { forced: false, evaluated: false, reason: `the carrier state could not be read — ${(e as Error).message}` };
  }
  if (onDiskProducerSha === null) {
    return {
      forced: false,
      evaluated: false,
      reason: `the on-disk producer identity (${onDiskProducerPath}) is unreadable — ${onDiskReason ?? "no reason recorded"}`,
    };
  }
  // The SAME two predicates ⑤ uses, on the same readings — a second definition would let
  // 「forced」 and the round's own verdict disagree.
  const cadenceForces =
    before.state === "ok" && before.evaluated === true && before.refreshIntervalMinutes !== expectedMinutes;
  const producerForces =
    before.state === "ok" && (before.producerBindingState !== "bound" || before.producerSha !== onDiskProducerSha);
  const forced = cadenceForces || producerForces;
  return {
    forced,
    evaluated: true,
    reason: forced
      ? producerForces
        ? `producer identity ${before.producerBindingState} — carrier declares ${String(before.producerSha)}, producer on disk ${onDiskProducerSha}`
        : `carrier declares cadence ${String(before.refreshIntervalMinutes)}m, this routine runs ${expectedMinutes}m`
      : null,
  };
}

/** Build the Layer-1b routine from an ALREADY-PARSED config read (the injection discipline: the
 *  driver's routine table must not read workspace state itself). */
export function buildReportRefreshRoutine(root: string, read: ReportRefreshConfigRead, opts: ReportRefreshRoutineOptions = {}): RoutineSpec {
  const minutes = read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  // The SECOND due clock (see `evaluateReportRefreshForceDue`). ⛔ Absent when the routine is not
  // actually ON: `enabled:false` and a malformed section are OBSERVABLE states (the routine still
  // runs on its interval and records `disabled` / `failed`), but forcing them would emit a Fact per
  // round for a routine that is deliberately off.
  const forceDue =
    read.error !== null || read.config?.enabled === false
      ? undefined
      : () => evaluateReportRefreshForceDue(root, read, opts);
  return {
    name: ROUTINE_NAME,
    schedule: { kind: "interval", minutes },
    ...(forceDue ? { forceDue } : {}),
    run: async (ctx) => [await runReportRefresh({ ...opts, root, read, halted: ctx?.halted === true })],
  };
}

export interface ReportRefreshAssemblyRead {
  present: boolean;
  error: string | null;
  enabled: boolean;
  demand: CarrierDemandState;
  demandFiles: string[];
  /** The MODEL window's assembly reading (GOAL-923 / AC-1048). `enabled:false` with a named reason
   *  is a real value — ⛔ never folded into 「the routine is off」 (the deterministic window is a
   *  DIFFERENT window and stays exactly as it was). */
  modelWindow: { enabled: boolean; reason: string | null; intervalMinutes: number; demandFiles: string[] };
}

/** Production entry: read the section + the demand, and build the routine. NEVER throws (an optional
 *  routine track must not take down the driver's startup) — an unreadable config or goal store is
 *  reported through `error` for the caller to surface VISIBLY (硬规则 3b/9).
 *
 *  `routine` is null ONLY when neither a declared section nor a tracked demand exists: a workspace
 *  whose goals never read `CARRIER_REL` (and never read the formal `latest` pointer either) keeps
 *  the EXACT routine set it had before. Everything else (a declared section, even `enabled:false`,
 *  even malformed; a demand; an unreadable demand) yields a routine, because the declaration has to
 *  be observable.
 *
 *  ⚠️ TWO DEMANDS, TWO WINDOWS. A criterion that reads `CARRIER_REL` assembles the DETERMINISTIC
 *  window (AC-989/AC-990). A criterion that reads `LATEST_POINTER_REL` assembles the MODEL window
 *  (AC-1048) — the same demand discipline, one routine. A workspace with only the latest demand also
 *  gets the routine assembled: the model window is a producer in its own right. */
export function reportRefreshRoutineFromConfig(
  root: string,
  opts: ReportRefreshRoutineOptions = {},
): { routine: RoutineSpec | null; error: string | null; present: boolean; enabled: boolean; demand: CarrierDemandState; demandFiles: string[]; modelWindow: ReportRefreshAssemblyRead["modelWindow"] } {
  const read = readReportRefreshConfig(root);
  const demand = readGoalCarrierDemand(root, CARRIER_REL);
  const modelResolution = resolveReportModelWindow(root, read.config);
  const modelDemandPresent = modelResolution.demandFiles.length > 0 || read.modelDemandFiles.length > 0;
  // An explicit section wins. With no section: a tracked demand assembles the routine at the default
  // cadence; an UNREADABLE demand also assembles it (recording `failed`) so the outage is visible.
  let effective: ReportRefreshConfigRead = read;
  if (!read.present) {
    const defaulted: ReportRefreshConfig = { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES, modelWindow: "auto", modelIntervalMinutes: DEFAULT_INTERVAL_MINUTES, modelLimits: null };
    if (demand.state === "present" || modelDemandPresent) effective = { ...read, present: true, config: defaulted, error: null };
    else if (demand.state === "unreadable") effective = { ...read, present: true, config: null, error: `the carrier demand could not be read — ${demand.reason ?? "no reason recorded"}` };
  }
  const assemble = effective.present;
  return {
    routine: assemble ? buildReportRefreshRoutine(root, effective, opts) : null,
    error: effective.error,
    present: read.present || demand.state === "present" || modelDemandPresent,
    enabled: assemble && effective.config?.enabled !== false && effective.error === null,
    demand: demand.state,
    demandFiles: demand.files,
    modelWindow: { enabled: modelResolution.enabled, reason: modelResolution.reason, intervalMinutes: modelResolution.intervalMinutes, demandFiles: modelResolution.demandFiles },
  };
}

/** The assembly line for the driver's startup log, as ONE string (硬规则 3b/9: absent / disabled /
 *  malformed / running must not look the same, and the cadence actually assembled must be readable).
 *  The MODEL window's line is appended SEPARATELY: it is a second window, and folding it into the
 *  deterministic sentence would make 「the model window is refused」 look like 「the routine is off」. */
export function formatReportRefreshAssembly(a: ReportRefreshAssemblyRead & { intervalMinutes: number }): string {
  const modelLine = `model window: ${a.modelWindow.enabled ? `enabled, interval=${a.modelWindow.intervalMinutes}m` : `off — ${a.modelWindow.reason ?? "no reason recorded"}`}`;
  if (a.error !== null) return `report-refresh 例程已装配（${a.error} — 每轮记 failed、零 run；${modelLine}）`;
  if (!a.present && a.demand === "absent") {
    return `未声明 loop.report_refresh 且无 goals/*.md 判据读 ${CARRIER_REL} — report-refresh 例程未装配（例程表与未接此轨时逐条一致；${modelLine}）`;
  }
  if (!a.enabled) return `report-refresh 例程已装配（enabled:false — 每轮记 not-evaluated:disabled，零 run；${modelLine}）`;
  const declared = a.present ? "声明的节奏" : `未声明 loop.report_refresh ⇒ 缺省节奏（default-on：${a.demandFiles.join(", ") || "一个 goal 判据"} 读 ${CARRIER_REL}）`;
  return `report-refresh 例程已装配（enabled, interval=${a.intervalMinutes}m，${declared}；report-only：每 due 轮跑一次报告流水线（deterministic，零模型调用）并由其写相装 ${CARRIER_REL}，读数回读自盘上字节，⛔ 不当判据；${modelLine}）`;
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────
const USAGE = [
  "Usage: node --experimental-strip-types plugin/scripts/report-refresh-routine.ts [options]",
  "",
  "  --root <dir>   workspace root (default: cwd)",
  "  --json         emit the round Fact as JSON",
  "  --no-run       assemble + read the carrier, but never run the report (kill switch for manual use)",
  "",
  "Exit: 0 = the carrier is a verified measurement (refreshed or already current)",
  "      1 = the round ran but the carrier is absent / unreadable / evaluated:false (named reason)",
  "      2 = usage error",
  "      3 = NOT-EVALUATED (disabled / halted / not due)",
].join("\n");

export async function main(argv: string[]): Promise<number> {
  return runRoutineRoundCli(argv, {
    usage: USAGE,
    defaultConfig: { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES, modelWindow: "auto", modelIntervalMinutes: DEFAULT_INTERVAL_MINUTES, modelLimits: null },
    assemble: reportRefreshRoutineFromConfig,
    readConfig: readReportRefreshConfig,
    noRun: () => fact("not-evaluated", { carrier: CARRIER_REL, action: "no-run" }, "no-run: the report was not run by request"),
    run: ({ root, read }) => runReportRefresh({ root, read }),
  });
}

if (isDirectEntry(import.meta, undefined, "report-refresh-routine")) {
  main(process.argv).then((code) => { process.exitCode = code; });
}
