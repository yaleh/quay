#!/usr/bin/env node --experimental-strip-types
// ready-pool-apply-overhead-ab-refresh-routine.ts — AC-1000: give the ready-pool A/B carrier a
// STANDING producer instead of a one-shot task run.
//
// THE DEFECT (measured 2026-12-19T14:03:37Z, main checkout). Three ACTIVE goal criteria
// (AC-995 / AC-996 read the numbers, AC-1000 reads the producer binding) evaluate
// `.quay/ready-pool-apply-overhead-ab.json` every round. The re-runnable generator exists
// (`scripts/ready-pool-apply-overhead-ab.mjs`, task gap-ready-pool-apply-overhead-ab-rerunnable-
// carrier) — but NOTHING invokes it periodically: both producer tasks were already `done`, so no
// future dispatch re-runs it either, and the file is gitignored runtime state that a later checkout
// or a cleanup simply removes. Result: the criteria read `not-evaluated` (exit 3) forever, with two
// `done` tasks standing where a mechanism should be.
//
// THIS MODULE is that standing producer: a Layer-1b routine of the quality driver — the same
// declarative track as `throughput-ab-refresh` / `report-refresh` / `arch_coverage_report`, one Fact
// per round into `.quay/quality-round.jsonl`.
//
// ── TWO CLOCKS, ON PURPOSE (⛔ not one) ─────────────────────────────────────────────────────────
//   · SCHEDULE (how often a ROUND runs) — `CHECK_INTERVAL_MINUTES` (60m). A round is cheap: it reads
//     one JSON file and at most runs `git rev-parse`. This is the failure-recovery clock.
//   · FRESHNESS (`producerBinding.intervalMinutes` — what AC-1000 ages the carrier against) —
//     `DEFAULT_INTERVAL_MINUTES` (720m). This is the A/B re-measurement budget: one run extracts two
//     revisions (`git archive`, ~350 MB) and executes the same 3582-task input 3× per arm
//     (measured 2026-12-19: 2m01s end-to-end on this host). Paying that every round would be a duty
//     cycle; paying it every 12h keeps AC-1000's 2× window (24h) comfortably satisfied.
//   ⇒ A single clock would either re-measure every hour (cost) or recover from a failed run only
//     every 12h (a criterion red for half a day after one loaded-box miss). Two clocks, and the Fact
//     names both.
//
// ── THE ROUND, IN ORDER (every early return names WHICH gate stopped it) ────────────────────────
//   ① malformed `loop.ready_pool_apply_overhead_ab_refresh:` section ⇒ `failed` (fail-closed), zero spawn
//   ② `enabled:false` (kill switch)                               ⇒ `not-evaluated:disabled`, zero spawn
//   ③ halt (`ctx.halted`)                                         ⇒ `not-evaluated`, zero spawn (halt
//      gates the SPAWN — the iteration this routine was invoked on keeps its reading path intact)
//   ④ stop signal already aborted                                 ⇒ `not-evaluated: stopped-mid-round`
//   ⑤ the tracked witness `plugin/probes/<producesBy>.md` is absent ⇒ `failed:probe-spec-absent`,
//      zero spawn. AC-1000 refuses a carrier whose producer has no tracked spec, and re-measuring a
//      carrier that the criterion would reject anyway spends 2 minutes to publish a document nobody
//      can accept. ⛔ Not folded into 「carrier stale」 — it is a repository-state failure, not an age.
//   ⑥ carrier ABSENT / UNREADABLE / `producerBinding` missing-or-malformed / bound to ANOTHER
//      producer / bound to a DIFFERENT cadence                ⇒ a spawn is due (each named separately
//      as `trigger`), because 「current」 must be a positive reading, ⛔ never the default
//   ⑦ carrier is a real measurement: `producerBinding.producedBy` is THIS producer,
//      `intervalMinutes` is THIS routine's cadence, `producedAt` parses, and
//      `now − producedAt <= interval`                        ⇒ verified, `action:"current"`, zero spawn
//   ⑧ the durable spawn floor (`RETRY_FLOOR_MINUTES`)          ⇒ `not-evaluated`, `action:"not-due"`,
//      zero spawn (⛔ per-attempt, not per-interval: a FAILED round must be retryable on the schedule
//      clock without turning a persistent failure into a 2-minute duty cycle)
//   ⑨ spawn the generator ONCE (`--out <staging>`, so a refused run never touches the carrier):
//        · non-zero exit / timeout / spawn error              ⇒ `failed:<named reason>`, carrier untouched
//        · staging unparseable / foreign schema               ⇒ `failed:staging-*`, carrier untouched
//        · binding invalid or bound to another producer/cadence ⇒ `failed:staging-binding-*` (a
//          measurement that would not satisfy AC-1000 must not be promoted onto the carrier)
//        · stop signal observed after the spawn settled       ⇒ `not-evaluated: stopped-mid-round`,
//          staging removed, ⛔ no rename
//        · otherwise: atomic rename staging → carrier, then RE-READ the bytes that landed
//          ⇒ verified, `action:"refreshed"`
//
// ── WHAT THIS ROUTINE IS NOT ────────────────────────────────────────────────────────────────────
// ⛔ REPORT-ONLY / NOT A JUDGE. It files no task and adjudicates no goal criterion: whether the
// carrier's A/B readings satisfy AC-995/996/AC-1000 stays the goal driver's question. The round
// records what it found (and the generator's own exit code already encodes its judged
// preconditions — the routine does not re-judge them, and does NOT invent a second threshold).
// ⛔ NOT on the fan-in / scoped-gate / suite hot path: it extracts two revision trees and executes
// the producer 6+ times, so it belongs on a cadence, never in a per-task gate.
// ⛔ It never writes `tasks/` or `goals/`. The only disk writes are the carrier (via atomic rename),
// the staging file it removes, and the durable last-run map.
//
// CLI (the same code path the routine body uses, so "it ran" and "it was scheduled" never diverge):
//   node --experimental-strip-types plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts \
//     [--root <workspace>] [--json] [--no-run]
// exit 0 = the carrier is a verified measurement (refreshed or already current)
// exit 1 = the round failed (named reason; the carrier was not touched)
// exit 2 = usage error
// exit 3 = NOT-EVALUATED (disabled / halted / not due / stopped-mid-round) — ⛔ never folded into 0

import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { isDue } from "./routine-scheduler.ts";
import { stampFactOutcome, STOPPED_MID_ROUND, type Fact, type RoutineSpec } from "./driver-runtime.ts";
import { ROUTINE_LAST_RUN_REL, readLastRunMap, writeLastRun } from "./probe-routine.ts";
import { isDirectEntry, parseArgs as baseParseArgs, helpExit } from "./gate-script-base.ts";
import { readLoopSectionConfig, parseDeclaredRoutineSection } from "./loop-section-config.ts";
import { parse as parseYaml } from "yaml";

/** The routine's name — one key in `.quay/routine-last-run.json` (a shared map; names never collide). */
export const ROUTINE_NAME = "ready-pool-apply-overhead-ab-refresh";

/** The `loop.<section>:` key this routine reads (the tuning surface + kill switch). */
export const SECTION_KEY = "ready_pool_apply_overhead_ab_refresh";

/** The producer identity declared in the carrier's `producerBinding.producedBy`. It is ALSO the probe
 *  spec's basename (AC-1000 resolves `plugin/probes/<producedBy>.md`). The generator owns the same
 *  constant (`scripts/ready-pool-apply-overhead-ab.mjs` `PRODUCED_BY`) and
 *  `plugin/test/ready-pool-apply-overhead-ab-refresh-routine.test.mjs` PINS the two — a mirror with a
 *  test, not a second drifting literal (⛔ the kernel/plugin twin rule). */
export const PRODUCED_BY = "ready-pool-apply-overhead-ab";

/** The tracked witness spec (the file AC-1000 requires to exist, workspace-relative). */
export const PROBE_SPEC_REL = path.posix.join("plugin", "probes", `${PRODUCED_BY}.md`);

/** The producer this routine spawns — repo/workspace-relative, NOT a plugin/scripts sibling: the
 *  generator lives at the workspace root by design (it extracts revisions of THIS repo). */
export const PRODUCER_REPO_REL = "scripts/ready-pool-apply-overhead-ab.mjs";

/** The carrier AC-995 / AC-996 / AC-1000 evaluate. Runtime state, gitignored. */
export const CARRIER_REL = path.posix.join(".quay", "ready-pool-apply-overhead-ab.json");

/** Where a round writes its measurement BEFORE promotion (never the carrier path: a refused run
 *  must leave the published bytes untouched). */
export const STAGING_REL = path.posix.join(".quay", "ready-pool-apply-overhead-ab.staging.json");

/** The document's schema (the generator's `SCHEMA`; pinned by the test, ⛔ not re-derived). */
export const CARRIER_SCHEMA = "quay.ready-pool-apply-overhead-ab";

/** Default FRESHNESS cadence (minutes) — what the carrier declares and AC-1000 ages against. */
export const DEFAULT_INTERVAL_MINUTES = 720;
/** Floor for a declared freshness cadence: below it the routine would re-run the whole A/B as a duty
 *  cycle (measured cost 2m01s per run). */
export const INTERVAL_FLOOR_MINUTES = 60;
/** How often a ROUND runs (cheap: one JSON read). This is the failure-recovery clock — see the
 *  two-clocks note in the header. */
export const CHECK_INTERVAL_MINUTES = 60;
/** Minimum gap between two producer SPAWNS, whatever the outcome. Bounds a persistent failure (e.g.
 *  AC-995's `after.wall_ms <= 1000` under a loaded box) to one 2-minute run per hour instead of one
 *  per round. */
export const RETRY_FLOOR_MINUTES = 60;
/** The `--before-rev` this routine's A/B compares against. The fix that removed the zero-promotion
 *  overhead is `d8f64415f`; this is its parent `6984e4a5e` — the pre-fix tree. It is a historical
 *  DEFINITION of the comparison, not a tunable threshold: a carrier whose `before` leg silently
 *  drifts to "whatever was HEAD at refresh time" would stop being the same A/B. It is validated at
 *  every round (`git rev-parse --verify`), so a history rewrite fails LOUDLY (`before-rev-
 *  unresolvable`) instead of measuring against a different tree. `loop.<section>.before_rev:` may
 *  override it (e.g. after a re-anchor). */
export const DEFAULT_BEFORE_REV = "6984e4a5e";
/** Spawn ceiling. The generator's own per-CLI-run ceiling is 900s and a full run measured 121s;
 *  this is the whole-generator ceiling, kept above the generator's own so it never cuts a live run. */
export const PRODUCER_TIMEOUT_MS = 900_000;

const MINUTE_MS = 60_000;

// ── config: `.quay/config.yml` `loop.<SECTION_KEY>:` (the OPTIONAL tuning/kill-switch face) ──────

export interface ReadyPoolApplyOverheadAbRefreshConfig {
  enabled: boolean;
  /** The FRESHNESS cadence the carrier declares (and AC-1000 ages against). */
  intervalMinutes: number;
  /** The A/B's pre-fix leg. */
  beforeRev: string;
}
export interface ReadyPoolApplyOverheadAbRefreshConfigRead {
  present: boolean;
  config: ReadyPoolApplyOverheadAbRefreshConfig | null;
  error: string | null;
}

/** Parse ONE `loop.<SECTION_KEY>:` section. The shared declaration grammar (enabled / interval /
 *  floor / fail-closed) is `parseDeclaredRoutineSection` — ⛔ this call site keeps only what is
 *  genuinely its own: its section key, its floor, its `before_rev` field, and the config object. */
export function parseReadyPoolApplyOverheadAbRefreshSection(raw: unknown): {
  config: ReadyPoolApplyOverheadAbRefreshConfig | null;
  error: string | null;
} {
  const declared = parseDeclaredRoutineSection(raw, {
    sectionName: SECTION_KEY,
    floorMinutes: INTERVAL_FLOOR_MINUTES,
    floorReason: "each round extracts two revisions and executes the 3582-task input 3× per arm (measured 2m01s) — below the floor is a duty cycle, not an observation",
    defaultMinutes: DEFAULT_INTERVAL_MINUTES,
    failClosed: true,
  });
  if (declared.state === "refused") return { config: null, error: declared.error };
  const rec = raw as Record<string, unknown>;
  const beforeRaw = rec.before_rev;
  if (beforeRaw !== undefined && (typeof beforeRaw !== "string" || beforeRaw.trim() === "")) {
    return { config: null, error: `FAIL-CLOSED: loop.${SECTION_KEY} 'before_rev' must be a non-empty string (got ${JSON.stringify(beforeRaw)})` };
  }
  const beforeRev = typeof beforeRaw === "string" ? beforeRaw.trim() : DEFAULT_BEFORE_REV;
  // A DISABLED section still carries a cadence: "off" is a declaration an operator made, ⛔ not the
  // same shape as "declared but unusable" (硬规则 3b).
  if (declared.state === "disabled") {
    return { config: { enabled: false, intervalMinutes: DEFAULT_INTERVAL_MINUTES, beforeRev }, error: null };
  }
  return { config: { enabled: true, intervalMinutes: declared.minutes, beforeRev }, error: null };
}

/** Read `.quay/config.yml` `loop.<SECTION_KEY>:`. No config file / no `loop:` / no section ⇒
 *  `present:false` (NOT "off" — a tracked demand below may still assemble the routine). Malformed
 *  YAML or a bad section ⇒ `present:true` + `error` (fail-closed, and OBSERVABLE). */
export function readReadyPoolApplyOverheadAbRefreshConfig(workspaceRoot: string): ReadyPoolApplyOverheadAbRefreshConfigRead {
  return readLoopSectionConfig(workspaceRoot, SECTION_KEY, parseReadyPoolApplyOverheadAbRefreshSection);
}

// ── demand: a tracked goal criterion that READS the carrier ──────────────────────────────────────

export type CarrierDemandState = "present" | "absent" | "unreadable";
export interface CarrierDemandRead {
  state: CarrierDemandState;
  /** The goal records whose criterion names the carrier (file names, workspace-relative). */
  files: string[];
  reason: string | null;
}

/** Does any TRACKED goal criterion evaluate the carrier this routine produces?
 *
 *  Three states, ⛔ never collapsed: a `goals/` directory that could not be read must not read as
 *  "nobody needs the carrier" (硬规则 3b). The path must appear in the CRITERION the goal store
 *  runs, not in an origin/expect paragraph — a prose mention is not a reader (硬规则 2). */
export function readCarrierDemand(root: string): CarrierDemandRead {
  const goalsDir = path.join(root, "goals");
  let names: string[];
  try {
    names = fs.readdirSync(goalsDir).filter((n) => n.endsWith(".md")).sort();
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") return { state: "absent", files: [], reason: `no goals/ directory under ${root}` };
    return { state: "unreadable", files: [], reason: `goals/ could not be read — ${(e as Error).message}` };
  }
  if (names.length === 0) return { state: "absent", files: [], reason: "goals/ holds no .md records" };
  const hits: string[] = [];
  for (const name of names) {
    let text: string;
    try {
      text = fs.readFileSync(path.join(goalsDir, name), "utf8");
    } catch (e) {
      return { state: "unreadable", files: [], reason: `${name} could not be read — ${(e as Error).message}` };
    }
    if (!text.includes(CARRIER_REL)) continue;
    let criterion: unknown;
    try {
      if (!text.startsWith("---")) continue;
      const end = text.indexOf("\n---", 3);
      if (end < 0) continue;
      criterion = (parseYaml(text.slice(3, end)) as Record<string, unknown> | null)?.criterion;
    } catch (e) {
      return { state: "unreadable", files: [], reason: `${name}: frontmatter is unparseable — ${(e as Error).message}` };
    }
    if (typeof criterion === "string" && criterion.includes(CARRIER_REL)) hits.push(name);
  }
  if (hits.length === 0) return { state: "absent", files: [], reason: `no goals/*.md criterion reads ${CARRIER_REL}` };
  return { state: "present", files: hits, reason: null };
}

// ── the carrier reading (three states, and the binding as its OWN state) ─────────────────────────

export type CarrierState = "ok" | "absent" | "unreadable";

/** The `producerBinding` block read as a STATE, ⛔ never as a boolean: AC-1000 distinguishes
 *  「no producer identity at all」 (a one-shot artifact) from 「a binding that is present but
 *  malformed」 (a declaration nobody can act on) — collapsing them would make the routine's own
 *  Fact unable to say which one it is about to replace. */
export type ProducerBindingState = "bound" | "unbound" | "malformed";
export interface ProducerBindingRead {
  state: ProducerBindingState;
  producedBy: string | null;
  producedAt: string | null;
  producedAtMs: number | null;
  intervalMinutes: number | null;
  reason: string | null;
}
export interface CarrierReading {
  state: CarrierState;
  doc: Record<string, unknown> | null;
  schema: string | null;
  binding: ProducerBindingRead;
  /** The document's own write time (`at`), kept apart from `producedAt`: a document's write time is
   *  not a declared producer timestamp (only the latter is what AC-1000 ages). */
  writeTime: string | null;
  reason: string | null;
}

const unboundBinding = (reason: string): ProducerBindingRead => ({
  state: "unbound", producedBy: null, producedAt: null, producedAtMs: null, intervalMinutes: null, reason,
});

/** Read `producerBinding` from a parsed document. `unbound` = nothing was declared; `malformed` = a
 *  declaration that cannot be used (a field is present and wrong). ⛔ The two never share a value. */
export function readProducerBinding(doc: Record<string, unknown> | null | undefined): ProducerBindingRead {
  const raw = doc?.producerBinding;
  if (raw === undefined || raw === null) return unboundBinding("producerBinding absent — the carrier does not say which mechanism produced it");
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { ...unboundBinding(`producerBinding is not a mapping (${JSON.stringify(raw)})`), state: "malformed" };
  }
  const rec = raw as Record<string, unknown>;
  const producedBy = typeof rec.producedBy === "string" ? rec.producedBy.trim() : "";
  if (producedBy === "") {
    return { ...unboundBinding("producerBinding.producedBy is missing or empty"), state: "malformed" };
  }
  const intervalMinutes = typeof rec.intervalMinutes === "number" && Number.isFinite(rec.intervalMinutes) && rec.intervalMinutes > 0
    ? rec.intervalMinutes
    : null;
  const producedAt = typeof rec.producedAt === "string" ? rec.producedAt : null;
  const producedAtMs = producedAt === null ? null : Date.parse(producedAt);
  if (intervalMinutes === null) {
    return { state: "malformed", producedBy, producedAt, producedAtMs: Number.isFinite(producedAtMs as number) ? producedAtMs : null, intervalMinutes: null, reason: `producerBinding.intervalMinutes=${JSON.stringify(rec.intervalMinutes)} cannot declare a refresh cadence` };
  }
  if (producedAtMs === null || !Number.isFinite(producedAtMs)) {
    return { state: "malformed", producedBy, producedAt, producedAtMs: null, intervalMinutes, reason: "producerBinding.producedAt is not a parseable timestamp" };
  }
  return { state: "bound", producedBy, producedAt, producedAtMs, intervalMinutes, reason: null };
}

/** Read the carrier from disk. Three states stay apart: `absent` ("no carrier yet") is NOT
 *  `unreadable` ("a carrier nothing can parse"). */
export function readCarrier(root: string): CarrierReading {
  const file = path.join(root, CARRIER_REL);
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT") {
      return { state: "absent", doc: null, schema: null, binding: unboundBinding(`no carrier at ${CARRIER_REL}`), writeTime: null, reason: `no carrier at ${CARRIER_REL}` };
    }
    return { state: "unreadable", doc: null, schema: null, binding: unboundBinding(`carrier unreadable — ${(e as Error).message}`), writeTime: null, reason: `carrier unreadable — ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { state: "unreadable", doc: null, schema: null, binding: unboundBinding(`carrier is not JSON — ${(e as Error).message}`), writeTime: null, reason: `carrier is not JSON — ${(e as Error).message}` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { state: "unreadable", doc: null, schema: null, binding: unboundBinding("carrier is not a JSON object"), writeTime: null, reason: "carrier is not a JSON object" };
  }
  const doc = parsed as Record<string, unknown>;
  return {
    state: "ok",
    doc,
    schema: typeof doc.schema === "string" ? doc.schema : null,
    binding: readProducerBinding(doc),
    writeTime: typeof doc.at === "string" ? doc.at : null,
    reason: null,
  };
}

// ── the spawn ───────────────────────────────────────────────────────────────────────────────────

export interface ProducerRunResult {
  exitCode: number | null;
  signal: NodeJS.Signals | null;
  error: string | null;
  stdout: string;
  stderr: string;
  elapsedMs: number;
}

export interface ProducerRunRequest {
  root: string;
  beforeRev: string;
  intervalMinutes: number;
  outPath: string;
}

/** Spawn the generator ONCE, writing to `outPath` (the STAGING path — never the carrier). */
export function runProducer(request: ProducerRunRequest, timeoutMs = PRODUCER_TIMEOUT_MS): ProducerRunResult {
  const started = process.hrtime.bigint();
  const res = spawnSync(
    process.execPath,
    [
      path.join(request.root, PRODUCER_REPO_REL),
      "--before-rev", request.beforeRev,
      "--after-rev", "develop",
      "--root", request.root,
      "--out", request.outPath,
      "--interval-minutes", String(request.intervalMinutes),
    ],
    { cwd: request.root, encoding: "utf8", timeout: timeoutMs, maxBuffer: 64 * 1024 * 1024 },
  );
  const elapsedMs = Number(process.hrtime.bigint() - started) / 1e6;
  return {
    exitCode: res.status,
    signal: res.signal ?? null,
    error: res.error ? (res.error as Error).message : null,
    stdout: String(res.stdout ?? ""),
    stderr: String(res.stderr ?? ""),
    elapsedMs: Math.round(elapsedMs),
  };
}

/** Resolve a revision to a commit sha, or `null` when it does not resolve. ⛔ `null` is its own
 *  value ("could not be read"), never an empty success. */
export function resolveRev(root: string, rev: string): string | null {
  const res = spawnSync("git", ["-C", root, "rev-parse", "--verify", `${rev}^{commit}`], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  if (res.status !== 0) return null;
  const sha = String(res.stdout ?? "").trim();
  return sha === "" ? null : sha;
}

/** Does the tracked witness spec exist in the WORKSPACE? AC-1000 resolves it as a workspace-relative
 *  path, so this routine must read the same path (⛔ not the kernel's plugin root — a different file
 *  would satisfy the routine and not the criterion). */
export function probeSpecExists(root: string): boolean {
  try {
    return fs.statSync(path.join(root, PROBE_SPEC_REL)).isFile();
  } catch {
    return false;
  }
}

// ── the round ────────────────────────────────────────────────────────────────────────────────────

export interface ReadyPoolApplyOverheadAbRefreshRunOptions {
  /** Workspace root: the carrier lives at `<root>/<CARRIER_REL>` and the durable window at
   *  `<root>/<ROUTINE_LAST_RUN_REL>` (⛔ never the driver process's cwd). */
  root: string;
  read: ReadyPoolApplyOverheadAbRefreshConfigRead;
  /** Round context — `halted` gates the SPAWN, not the routine track. */
  halted?: boolean;
  /** Cooperative cancellation (`RoutineRunContext.signal`). Observed at the round head and after the
   *  producer settles, BEFORE the promotion — a stopped round writes nothing. */
  signal?: AbortSignal;
  /** Seams: the clock, the durable-window path, the producer, the carrier reader, the spec probe. */
  now?: () => number;
  lastRunPath?: string;
  runProducer?: (request: ProducerRunRequest) => ProducerRunResult;
  readCarrier?: (root: string) => CarrierReading;
  probeSpecExists?: (root: string) => boolean;
  resolveRev?: (root: string, rev: string) => string | null;
}

/** Durable key holding the timestamp of the last PRODUCER SPAWN (success or failure). Separate from
 *  the routine's own last-run key: the schedule clock and the spend floor answer different
 *  questions (see the two-clocks note). */
export const ATTEMPT_KEY = `${ROUTINE_NAME}@attempt`;

const fact = (state: Fact["state"], value: Record<string, unknown>, reason: string): Fact => ({ name: ROUTINE_NAME, value, state, reason });

function recordAttempt(lastRunPath: string, ts: number): void {
  const map = readLastRunMap(lastRunPath) as Record<string, unknown>;
  map[ATTEMPT_KEY] = ts;
  fs.mkdirSync(path.dirname(lastRunPath), { recursive: true });
  fs.writeFileSync(lastRunPath, JSON.stringify(map, null, 1), "utf8");
}

const lastAttemptOf = (lastRunPath: string): number | null => {
  const v = (readLastRunMap(lastRunPath) as Record<string, unknown>)[ATTEMPT_KEY];
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
};

/** Why the incumbent carrier is not current — the `trigger` the Fact reports. `null` = current. */
export type RefreshTrigger =
  | "carrier-absent"
  | "carrier-unreadable"
  | "binding-absent"
  | "binding-malformed"
  | "producer-mismatch"
  | "cadence-mismatch"
  | "stale";

export interface CurrentJudgment {
  current: boolean;
  trigger: RefreshTrigger | null;
  ageMs: number | null;
  reason: string;
}

/** Judge the incumbent carrier against the round's own cadence. ⛔ `current` requires a POSITIVE
 *  reading of every field — an unreadable timestamp is not "fresh". */
export function judgeCarrier(reading: CarrierReading, now: number, intervalMinutes: number): CurrentJudgment {
  if (reading.state === "absent") return { current: false, trigger: "carrier-absent", ageMs: null, reason: reading.reason ?? "carrier absent" };
  if (reading.state === "unreadable") return { current: false, trigger: "carrier-unreadable", ageMs: null, reason: reading.reason ?? "carrier unreadable" };
  const b = reading.binding;
  if (b.state === "unbound") return { current: false, trigger: "binding-absent", ageMs: null, reason: b.reason ?? "producerBinding absent" };
  if (b.state === "malformed") return { current: false, trigger: "binding-malformed", ageMs: null, reason: b.reason ?? "producerBinding malformed" };
  if (b.producedBy !== PRODUCED_BY) {
    return { current: false, trigger: "producer-mismatch", ageMs: null, reason: `the carrier says it was produced by ${JSON.stringify(b.producedBy)}, not ${JSON.stringify(PRODUCED_BY)}` };
  }
  if (b.intervalMinutes !== intervalMinutes) {
    return { current: false, trigger: "cadence-mismatch", ageMs: null, reason: `the carrier declares a ${String(b.intervalMinutes)}m cadence, this workspace's routine declares ${intervalMinutes}m` };
  }
  const ageMs = b.producedAtMs === null ? null : Math.max(0, now - b.producedAtMs);
  if (ageMs === null) return { current: false, trigger: "binding-malformed", ageMs: null, reason: "producerBinding.producedAt could not be aged" };
  if (ageMs > intervalMinutes * MINUTE_MS) {
    return { current: false, trigger: "stale", ageMs, reason: `the carrier was produced ${Math.round(ageMs / MINUTE_MS)}m ago, beyond its declared ${intervalMinutes}m cadence` };
  }
  return { current: true, trigger: null, ageMs, reason: `a real measurement ${Math.round(ageMs / MINUTE_MS)}m old (< ${intervalMinutes}m) that declares this routine's own cadence` };
}

/** Validate the staging document BEFORE it may replace the carrier. The generator's exit 0 already
 *  encodes its judged preconditions; what is checked HERE is that the bytes about to be published
 *  carry a binding AC-1000 can read, bound to THIS producer at THIS cadence — a measurement that
 *  would be refused by the criterion must not be promoted (硬规则 3b: 「写过了」 ≠ 「可被读取」). */
export type StagingVerdict =
  | { ok: true; producedAt: string }
  | { ok: false; reason: string };

export function validateStaging(stagingPath: string, intervalMinutes: number): StagingVerdict {
  let text: string;
  try {
    text = fs.readFileSync(stagingPath, "utf8");
  } catch (e) {
    return { ok: false, reason: `staging-unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (e) {
    return { ok: false, reason: `staging-not-json: ${(e as Error).message}` };
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "staging-not-object: the measured document is not a JSON object" };
  }
  const doc = parsed as Record<string, unknown>;
  if (doc.schema !== CARRIER_SCHEMA) {
    return { ok: false, reason: `staging-foreign-schema: ${JSON.stringify(doc.schema)}, expected ${JSON.stringify(CARRIER_SCHEMA)}` };
  }
  const binding = readProducerBinding(doc);
  if (binding.state !== "bound") return { ok: false, reason: `staging-binding-${binding.state}: ${binding.reason ?? "no reason"}` };
  if (binding.producedBy !== PRODUCED_BY) {
    return { ok: false, reason: `staging-binding-mismatch: producedBy ${JSON.stringify(binding.producedBy)} ≠ ${JSON.stringify(PRODUCED_BY)}` };
  }
  if (binding.intervalMinutes !== intervalMinutes) {
    return { ok: false, reason: `staging-binding-cadence: intervalMinutes ${String(binding.intervalMinutes)} ≠ the ${intervalMinutes}m this round declared` };
  }
  const before = doc.before;
  const after = doc.after;
  const parity = doc.parity;
  if (!before || typeof before !== "object" || !after || typeof after !== "object") {
    return { ok: false, reason: "staging-incomplete: the document does not carry both A/B arms" };
  }
  if (!parity || typeof parity !== "object") {
    return { ok: false, reason: "staging-incomplete: the document does not carry the parity block" };
  }
  return { ok: true, producedAt: binding.producedAt as string };
}

/** ONE round. Order is the point: config → kill switch → halt → stop → witness → current → spend
 *  floor → spawn → validate → promote. Every early return names WHICH gate stopped it, so
 *  "disabled", "halted", "stopped", "not due", "current", "refreshed" and "failed" never share a
 *  shape. */
export async function runReadyPoolApplyOverheadAbRefresh(
  opts: ReadyPoolApplyOverheadAbRefreshRunOptions,
): Promise<Fact> {
  const now = opts.now ?? Date.now;
  const started = now();
  const root = opts.root;
  const read = opts.read;
  const readCarrierFn = opts.readCarrier ?? readCarrier;
  const specExists = opts.probeSpecExists ?? probeSpecExists;
  const resolveRevFn = opts.resolveRev ?? resolveRev;
  const runProducerFn = opts.runProducer ?? ((req: ProducerRunRequest) => runProducer(req));
  const lastRunPath = opts.lastRunPath ?? path.join(root, ROUTINE_LAST_RUN_REL);
  const intervalMinutes = read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  const beforeRev = read.config?.beforeRev ?? DEFAULT_BEFORE_REV;

  const base: Record<string, unknown> = {
    mode: "ready-pool-apply-overhead-ab-refresh-round",
    enabled: read.config?.enabled === true,
    carrier: CARRIER_REL,
    producer: PRODUCED_BY,
    probeSpec: PROBE_SPEC_REL,
    intervalMinutes,
    checkIntervalMinutes: CHECK_INTERVAL_MINUTES,
    retryFloorMinutes: RETRY_FLOOR_MINUTES,
    beforeRev,
  };

  // ① a bad declaration is `failed` (fail-closed), never a silent default.
  if (read.error) {
    return stampFactOutcome(fact("failed", { ...base, action: "failed" }, `config invalid — ${read.error} (nothing ran)`), "failed");
  }
  // ② absent/disabled section: the kill switch is OBSERVABLE (the routine was assembled).
  if (!read.present || !read.config || read.config.enabled === false) {
    return stampFactOutcome(fact("not-evaluated", { ...base, enabled: false, action: "disabled" }, `disabled: loop.${SECTION_KEY} is absent without a demand or says enabled:false — nothing ran`), "disabled");
  }
  // ③ halt gates the SPAWN, not the reading.
  if (opts.halted) {
    return stampFactOutcome(fact("not-evaluated", { ...base, action: "halted" }, "halted: the A/B re-measurement is suppressed (halt gates the spawn, not the routine track) — nothing ran"), "unknown");
  }
  // ④ a stop already requested at the round head: nothing was attempted, the next round is free.
  if (opts.signal?.aborted === true) {
    return stampFactOutcome(fact("not-evaluated", { ...base, action: "stopped" }, `${STOPPED_MID_ROUND}: the round was abandoned before any attempt — nothing ran`), "unknown");
  }
  // ⑤ the tracked witness. AC-1000 refuses a carrier whose producer has no spec, so a re-measurement
  //    nobody can accept is not attempted (⛔ and this is NOT folded into 「stale」).
  if (!specExists(root)) {
    return stampFactOutcome(
      fact("failed", { ...base, action: "failed", probeSpecPresent: false }, `probe-spec-absent: ${PROBE_SPEC_REL} does not exist — AC-1000 refuses any carrier whose producer has no tracked spec, so nothing was measured`),
      "failed",
    );
  }

  // ⑥/⑦ is the incumbent current?
  const before = readCarrierFn(root);
  const judgment = judgeCarrier(before, started, intervalMinutes);
  const windowFact: Record<string, unknown> = {
    ...base,
    probeSpecPresent: true,
    carrierState: before.state,
    carrierSchema: before.schema,
    carrierProducedBy: before.binding.producedBy,
    carrierProducedAt: before.binding.producedAt,
    carrierAgeMinutes: judgment.ageMs === null ? null : Math.round(judgment.ageMs / MINUTE_MS),
    trigger: judgment.trigger,
  };
  if (judgment.current) {
    writeLastRun(lastRunPath, ROUTINE_NAME, started);
    return stampFactOutcome(fact("verified", { ...windowFact, action: "current" }, `current: ${judgment.reason} — zero runs`), "ran-empty");
  }

  // ⑧ before-rev resolvability: a rewritten history must fail LOUDLY, not measure another tree.
  const beforeSha = resolveRevFn(root, beforeRev);
  if (beforeSha === null) {
    return stampFactOutcome(
      fact("failed", { ...windowFact, action: "failed", beforeRevSha: null }, `before-rev-unresolvable: ${JSON.stringify(beforeRev)} does not resolve in ${root} — re-anchor loop.${SECTION_KEY}.before_rev or DEFAULT_BEFORE_REV (nothing was measured)`),
      "failed",
    );
  }
  windowFact.beforeRevSha = beforeSha;

  // ⑨ the durable spend floor: at most one SPAWN per RETRY_FLOOR_MINUTES, whatever the last outcome.
  //    ⛔ It rate-limits the SPAWN only — the reading above still ran, so 「current」 is never
  //    suppressed by it.
  const lastAttempt = lastAttemptOf(lastRunPath);
  const floorMs = RETRY_FLOOR_MINUTES * MINUTE_MS;
  if (lastAttempt !== null && started - lastAttempt < floorMs) {
    const agoMin = Math.round((started - lastAttempt) / MINUTE_MS);
    return stampFactOutcome(
      fact("not-evaluated", { ...windowFact, action: "not-due", minutesSinceLastAttempt: agoMin }, `not due: the last producer attempt was ${agoMin}m ago, inside the ${RETRY_FLOOR_MINUTES}m spend floor (the carrier is NOT current — trigger ${String(judgment.trigger)}) — nothing ran`),
      "not-due",
    );
  }

  // ⑩ the spawn. The staging file is removed FIRST so a stale partial document can never be mistaken
  //    for this run's measurement.
  const stagingPath = path.join(root, STAGING_REL);
  try {
    fs.rmSync(stagingPath, { force: true });
  } catch {
    /* a leftover that cannot be removed surfaces through the producer's own failure below */
  }
  recordAttempt(lastRunPath, started);
  const produced = runProducerFn({ root, beforeRev, intervalMinutes, outPath: stagingPath });
  windowFact.producerExitCode = produced.exitCode;
  windowFact.producerSignal = produced.signal;
  windowFact.producerElapsedMs = produced.elapsedMs;

  // A stop observed after the producer settled: write NOTHING (no promotion), but the spend stands.
  if (opts.signal?.aborted === true) {
    try { fs.rmSync(stagingPath, { force: true }); } catch { /* best effort */ }
    return stampFactOutcome(
      fact("not-evaluated", { ...windowFact, action: "stopped", producerElapsedMs: produced.elapsedMs }, `${STOPPED_MID_ROUND}: the round was abandoned after the producer settled — the carrier was NOT touched (the attempt is recorded; the spend is real)`),
      "unknown",
    );
  }

  if (produced.error !== null || produced.exitCode !== 0) {
    const tail = (produced.stderr.trim() || produced.stdout.trim()).split("\n").filter(Boolean).slice(-3).join(" | ") || "no output";
    const named = produced.error !== null
      ? `producer-spawn-error: ${produced.error}`
      : `producer-exit-${String(produced.exitCode)}${produced.signal ? ` (signal ${produced.signal})` : ""}`;
    try { fs.rmSync(stagingPath, { force: true }); } catch { /* best effort */ }
    return stampFactOutcome(
      fact("failed", { ...windowFact, action: "failed" }, `${named} — ${tail} (the carrier was NOT touched; the attempt is recorded)`),
      "failed",
    );
  }

  // ⑪ validate the bytes BEFORE they may replace the carrier.
  const verdict = validateStaging(stagingPath, intervalMinutes);
  if (!verdict.ok) {
    try { fs.rmSync(stagingPath, { force: true }); } catch { /* best effort */ }
    return stampFactOutcome(
      fact("failed", { ...windowFact, action: "failed" }, `${verdict.reason} (the carrier was NOT touched; the attempt is recorded)`),
      "failed",
    );
  }

  // ⑫ promote atomically, then take the reading on the BYTES THAT LANDED (硬规则 4c).
  try {
    fs.renameSync(stagingPath, path.join(root, CARRIER_REL));
  } catch (e) {
    try { fs.rmSync(stagingPath, { force: true }); } catch { /* best effort */ }
    return stampFactOutcome(
      fact("failed", { ...windowFact, action: "failed" }, `promotion-failed: could not rename the staging document onto ${CARRIER_REL} — ${(e as Error).message} (the incumbent carrier is unchanged)`),
      "failed",
    );
  }
  const after = readCarrierFn(root);
  const afterJudgment = judgeCarrier(after, now(), intervalMinutes);
  const value = {
    ...windowFact,
    carrierState: after.state,
    carrierSchema: after.schema,
    carrierProducedBy: after.binding.producedBy,
    carrierProducedAt: after.binding.producedAt,
    carrierAgeMinutes: afterJudgment.ageMs === null ? null : Math.round(afterJudgment.ageMs / MINUTE_MS),
    trigger: judgment.trigger,
    producedAt: verdict.producedAt,
  };
  if (!afterJudgment.current) {
    return stampFactOutcome(
      fact("failed", { ...value, action: "failed" }, `the producer exited 0 and the document was promoted, but the carrier re-read from disk is still not current — ${afterJudgment.reason} (the attempt is recorded)`),
      "failed",
    );
  }
  return stampFactOutcome(
    fact("verified", { ...value, action: "refreshed" }, `refreshed: the build-time-sampled A/B was re-measured (trigger ${String(judgment.trigger)}) and ${CARRIER_REL} now declares producerBinding {producedBy:${PRODUCED_BY}, intervalMinutes:${intervalMinutes}} stamped ${verdict.producedAt}`),
    "ran-with-clusters",
  );
}

// ── the routine (Layer 1b) ──────────────────────────────────────────────────────────────────────

export interface ReadyPoolApplyOverheadAbRefreshRoutineOptions
  extends Omit<ReadyPoolApplyOverheadAbRefreshRunOptions, "root" | "read"> {}

/** Build the Layer-1b routine from an ALREADY-PARSED config read (the injection discipline: the
 *  driver's routine table must not read workspace state itself). The SCHEDULE is the check clock
 *  (`CHECK_INTERVAL_MINUTES`), ⛔ not the declared freshness cadence — see the header's two clocks. */
export function buildReadyPoolApplyOverheadAbRefreshRoutine(
  root: string,
  read: ReadyPoolApplyOverheadAbRefreshConfigRead,
  opts: ReadyPoolApplyOverheadAbRefreshRoutineOptions = {},
): RoutineSpec {
  return {
    name: ROUTINE_NAME,
    schedule: { kind: "interval", minutes: CHECK_INTERVAL_MINUTES },
    run: async (ctx) => [
      await runReadyPoolApplyOverheadAbRefresh({ ...opts, root, read, halted: ctx?.halted === true, signal: ctx?.signal }),
    ],
  };
}

export interface ReadyPoolApplyOverheadAbRefreshAssemblyRead {
  present: boolean;
  error: string | null;
  enabled: boolean;
  demand: CarrierDemandState;
  demandFiles: string[];
}

/** Production entry: read the section + the demand, and build the routine. NEVER throws (an optional
 *  routine track must not take down the driver's startup) — an unreadable config or goal store is
 *  reported through `error` for the caller to surface VISIBLY (硬规则 3b/9).
 *
 *  `routine` is null ONLY when neither a declared section nor a tracked demand exists: a workspace
 *  whose goals never read `CARRIER_REL` keeps the EXACT routine set it had before. Everything else
 *  (a declared section, even `enabled:false`, even malformed; a demand; an unreadable demand) yields
 *  a routine, because the declaration has to be observable. */
export function readyPoolApplyOverheadAbRefreshRoutineFromConfig(
  root: string,
  opts: ReadyPoolApplyOverheadAbRefreshRoutineOptions = {},
): { routine: RoutineSpec | null; error: string | null; present: boolean; enabled: boolean; demand: CarrierDemandState; demandFiles: string[]; intervalMinutes: number } {
  const read = readReadyPoolApplyOverheadAbRefreshConfig(root);
  const demand = readCarrierDemand(root);
  // An explicit section wins. With no section: a tracked demand assembles the routine at the default
  // cadence; an UNREADABLE demand also assembles it (recording `failed`) so the outage is visible.
  let effective: ReadyPoolApplyOverheadAbRefreshConfigRead = read;
  if (!read.present) {
    if (demand.state === "present") {
      effective = { present: true, config: { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES, beforeRev: DEFAULT_BEFORE_REV }, error: null };
    } else if (demand.state === "unreadable") {
      effective = { present: true, config: null, error: `the carrier demand could not be read — ${demand.reason ?? "no reason recorded"}` };
    }
  }
  const assemble = effective.present;
  return {
    routine: assemble ? buildReadyPoolApplyOverheadAbRefreshRoutine(root, effective, opts) : null,
    error: effective.error,
    present: read.present || demand.state === "present",
    enabled: assemble && effective.config?.enabled !== false && effective.error === null,
    demand: demand.state,
    demandFiles: demand.files,
    /** The FRESHNESS cadence the carrier declares (⛔ not the round's check clock — the assembly
     *  line must not print one and mean the other). */
    intervalMinutes: effective.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES,
  };
}

/** The assembly line for the driver's startup log, as ONE string (硬规则 3b/9: absent / disabled /
 *  malformed / running must not look the same, and the cadence actually assembled must be readable). */
export function formatReadyPoolApplyOverheadAbRefreshAssembly(
  a: ReadyPoolApplyOverheadAbRefreshAssemblyRead & { intervalMinutes: number },
): string {
  if (a.error !== null) return `ready-pool-apply-overhead-ab-refresh 例程已装配（${a.error} — 每轮记 failed、零 spawn）`;
  if (!a.present && a.demand === "absent") {
    return `未声明 loop.${SECTION_KEY} 且无 goals/*.md 判据读 ${CARRIER_REL} — ready-pool-apply-overhead-ab-refresh 例程未装配（例程表与未接此轨时逐条一致）`;
  }
  if (!a.enabled) return "ready-pool-apply-overhead-ab-refresh 例程已装配（enabled:false — 每轮记 not-evaluated:disabled，零 spawn）";
  const declared = a.present ? "声明的节奏" : `未声明 loop.${SECTION_KEY} ⇒ 缺省节奏（default-on：${a.demandFiles.join(", ") || "一个 goal 判据"} 读 ${CARRIER_REL}）`;
  return `ready-pool-apply-overhead-ab-refresh 例程已装配（enabled, interval=${a.intervalMinutes}m 新鲜度 / 每 ${CHECK_INTERVAL_MINUTES}m 检查一次，${declared}；report-only：只在过期时 spawn ${PRODUCER_REPO_REL} 一次（staging → 校验 → 原子 rename），⛔ 不当判据）`;
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────
const USAGE = [
  "Usage: node --experimental-strip-types plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts [options]",
  "",
  "  --root <dir>   workspace root (default: cwd)",
  "  --json         emit the round Fact as JSON",
  "  --no-run       assemble + read the carrier, but never spawn the producer (kill switch for manual use)",
  "",
  "Exit: 0 = the carrier is a verified measurement (refreshed or already current)",
  "      1 = the round FAILED (named reason; the carrier was not touched)",
  "      2 = usage error",
  "      3 = NOT-EVALUATED (disabled / halted / not due / stopped-mid-round)",
].join("\n");

export async function main(argv: string[]): Promise<number> {
  const parsed = baseParseArgs(argv, {
    minArgs: 0,
    usage: "[--root <dir>] [--json] [--no-run]",
    flags: {
      root: { type: "string" },
      json: { type: "boolean" },
      "no-run": { type: "boolean" },
    },
    help: "return",
    errors: "return",
    unknown: "reject",
  });
  if (parsed.help) return helpExit(USAGE);
  if (parsed.error) {
    process.stderr.write(`${parsed.error}\n`);
    return 2;
  }
  const flags = parsed.flags;
  const root = path.resolve(typeof flags.root === "string" && flags.root !== "" ? flags.root : process.cwd());
  const assembled = readyPoolApplyOverheadAbRefreshRoutineFromConfig(root);
  const section = readReadyPoolApplyOverheadAbRefreshConfig(root);
  const read: ReadyPoolApplyOverheadAbRefreshConfigRead = section.present
    ? section
    : assembled.routine
      ? { present: true, config: { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES, beforeRev: DEFAULT_BEFORE_REV }, error: assembled.error }
      : { present: false, config: null, error: assembled.error };
  const round = flags["no-run"] === true
    ? fact("not-evaluated", { mode: "ready-pool-apply-overhead-ab-refresh-round", carrier: CARRIER_REL, action: "no-run" }, "no-run: the producer was not spawned by request")
    : await runReadyPoolApplyOverheadAbRefresh({ root, read });
  if (flags.json === true) process.stdout.write(JSON.stringify(round, null, 2) + "\n");
  else process.stdout.write(`${round.name}: ${round.state} — ${round.reason ?? ""}\n`);
  if (round.state === "verified") return 0;
  if (round.state === "failed") return 1;
  return 3;
}

if (isDirectEntry(import.meta, undefined, "ready-pool-apply-overhead-ab-refresh-routine")) {
  main(process.argv).then((code) => { process.exitCode = code; });
}
