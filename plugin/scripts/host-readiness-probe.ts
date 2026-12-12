#!/usr/bin/env node --experimental-strip-types
// host-readiness-probe.ts — the SCHEDULED half of the host-readiness reading.
//
// WHY THIS EXISTS (measured 2026-12-10): the repo-side reading (`host-parity-check`) runs in every
// round's static gate, while the MACHINE-side reading (`host-doctor`) was only ever started BY HAND:
// `grep -rn 'host-doctor' .github/ scripts/test.sh plugin/scripts/runner-static-gate.ts` = 0 hits.
// Same day, `agy plugin list --json` reported installed plugin 0.34.0 while this checkout's
// `plugin/VERSION` was 0.35.0-dev — an install drift that no round could see. This module turns the
// doctor into a PERIODIC READING: every due round it runs `host-doctor --json` once and appends
// `{ts, exit, hosts[], classification}` to `.quay/host-doctor-round.jsonl`.
//
// THE THREE-VALUED CLASSIFICATION (the whole point — 硬规则 3b/6):
//   exit 0 → `healthy`        — the doctor judged every host compatible;
//   exit 1 → `finding`        — a host really is inconsistent (this is the only state that is a finding);
//   exit 3 → `not-evaluated`  — a reading was not taken (CLI absent / unauthenticated / record
//                               unreadable). It is RECORDED with a NON-EMPTY reason and is NEVER
//                               dressed as healthy or as a finding: closure on a missing reading is
//                               exactly the defect hard rule 3b names.
// Anything else is NOT guessed: a usage exit (2), a signal death, unparseable stdout, a report whose
// own `exit`/`verdict`/per-host verdicts DISAGREE with the process status, or a report with no
// `hosts[]` each classify as `not-evaluated` with its own named reason. An exit 0 whose report says a
// host is incompatible is a CONTRADICTORY reading, not a healthy one — the two readings must agree
// before either is believed.
//
// ⛔ NOT a hot-path gate (the `gap-fan-in-remove-archguard-gate` lesson): this module is referenced by
// nothing in `runner-static-gate.ts`, `scripts/test.sh`, `.github/` or fan-in. It reads `$HOME` and
// spawns host CLIs, so it is by construction NOT hermetic and must never gate a task/CI/suite run.
// Its only caller is the quality driver's Layer-1b routine table.
//
// OFF BY DEFAULT + KILL SWITCH: the routine is declared in `.quay/config.yml` `loop.host_readiness:`
// (`enabled: <bool>`, optional `interval: interval:<N>m`, default 1440m, floor 60m). A workspace with
// no such section gets NO routine in the driver's table at all (the table stays exactly what it was).
// A declared section is ALWAYS observable: `enabled: false` records `not-evaluated:disabled` and
// spawns nothing; a malformed section records `failed` and spawns nothing. `.quay/config.yml` is
// gitignored runtime state, so activation is deliberately an OPERATOR act — the plan for this track
// says so, and shipping a default-on routine that reads `$HOME` would make every driver round (and
// every `--once` test) depend on the host machine.
//
// DURABLE WINDOW: the loop's own `lastRun` map is in-memory, so a driver restart would re-fire the
// routine every round; the durable window lives in `.quay/routine-last-run.json` under this routine's
// name (the SAME map the probe track and the sibling tracks use — one file, merge-written per name).
//
// ⛔ REPORT-ONLY: this module files no task and writes no goal. A `finding` round is a Fact the round
// record and the manager carry; turning it into a task is a downstream act.
//
// CLI (the same entry point the routine body uses, so "it ran" and "it was scheduled" share one code
// path — never two implementations of "run the doctor and classify it"):
//   node --experimental-strip-types plugin/scripts/host-readiness-probe.ts \
//     [--root <dir>] [--workspace <dir>] [--home <dir>] [--doctor <path>] [--timeout-ms <n>]
//     [--json] [--no-record]
// exit 0 = the round record was written (its `classification` carries the verdict)
// exit 2 = usage, or the record could NOT be written (an unwritten round is not a round)
// ⛔ The probe never re-uses the doctor's exit codes for itself: the record's `exit` field is the
// doctor's, and the probe's own status says only "the round was recorded".

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import YAML from "yaml";
import { isDue, parseTrigger } from "./routine-scheduler.ts";
import { kernelSiblingArgv, runAsync, stampFactOutcome, type Fact, type RoutineSpec } from "./driver-runtime.ts";
import { ROUTINE_LAST_RUN_REL, readLastRunMap, writeLastRun } from "./probe-routine.ts";
import { appendJsonlRecords, helpExit, isDirectEntry, parseArgs as baseParseArgs } from "./gate-script-base.ts";

/** The routine's name — ONE key in `.quay/routine-last-run.json` (shared map; names never collide). */
export const ROUTINE_NAME = "host-readiness";

/** The ONE carrier this round appends to. Gitignored (`.gitignore`) and declared in
 *  `docs/carrier-registry.json` — a runtime-state carrier, the same family as `quality-round.jsonl`. */
export const PROBE_CARRIER_REL = path.posix.join(".quay", "host-doctor-round.jsonl");

/** The doctor sibling this probe runs (resolved through the kernel's own script dir, ⛔ not as
 *  `<workspace>/plugin/scripts/…` — that path exists only in quay's own checkout). */
export const DOCTOR_SIBLING = "host-doctor.ts";

/** Default cadence: daily. Weekly is expressible (`interval:10080m`); the floor is what stops a
 *  mistyped `interval:1m` from spawning three host CLIs every driver tick. */
export const DEFAULT_INTERVAL_MINUTES = 1440;
export const INTERVAL_FLOOR_MINUTES = 60;

/** The doctor's own worst case is three hosts × 20s CLI probes plus fs reads; this bound is what a
 *  hung CLI can consume before the round is reported as not-evaluated (the routine watchdog covers
 *  the rest — it is derived from the driver, ⛔ not re-spelled here). */
export const DEFAULT_TIMEOUT_MS = 180_000;

/** The classification vocabulary — THREE values, enumerated (硬规则 3: a boolean would make "could
 *  not read" look like "did not match"). */
export const CLASSIFICATIONS = ["healthy", "finding", "not-evaluated"] as const;
export type Classification = (typeof CLASSIFICATIONS)[number];

/** The doctor's per-host verdict vocabulary (plugin/scripts/host-doctor.ts). A verdict outside it is
 *  an unreadable report, ⛔ never coerced into one of the three. */
export const HOST_VERDICTS = ["compatible", "incompatible", "not-evaluated"] as const;
export type HostVerdict = (typeof HOST_VERDICTS)[number];

export interface HostReading {
  host: string;
  verdict: HostVerdict;
  failedChecks: string[];
  notEvaluatedChecks: string[];
}

/** One line of `.quay/host-doctor-round.jsonl`. `exit` is the DOCTOR's exit code (null when it never
 *  produced one); `classification` is this probe's judgment of that exit + report; `reason` is
 *  non-empty on every `not-evaluated` record and null otherwise (a not-evaluated round that cannot
 *  say WHY is the shape this task exists to forbid). */
export interface HostReadinessRecord {
  ts: string;
  exit: number | null;
  classification: Classification;
  reason: string | null;
  hosts: HostReading[];
  durationMs: number;
  home: string;
  workspace: string;
  doctor: string | null;
}

export interface DoctorOutcome {
  status: number | null;
  stdout?: string;
  stderr?: string;
  error?: Error | null;
}

const asText = (v: unknown): string => (v === undefined || v === null ? "" : String(v));
const checkNames = (checks: unknown, state: string): string[] =>
  (Array.isArray(checks) ? checks : [])
    .filter((c) => c && typeof c === "object" && (c as Record<string, unknown>).state === state)
    .map((c) => asText((c as Record<string, unknown>).name))
    .filter(Boolean);

/** Judge ONE doctor run into the three-valued classification.
 *
 *  Every refusal names its own cause, and NOTHING is inferred from a partial reading: the doctor's
 *  process exit, its report's `exit`, its overall `verdict`, and every per-host `verdict` must agree
 *  before the round is allowed to be `healthy`/`finding`. */
export function classifyDoctorOutcome(inp: DoctorOutcome): { classification: Classification; reason: string | null; exit: number | null; hosts: HostReading[] } {
  const notEvaluated = (reason: string, hosts: HostReading[] = [], exit: number | null = inp.status ?? null) =>
    ({ classification: "not-evaluated" as const, reason, exit, hosts });

  if (inp.error) return notEvaluated(`host-doctor could not be executed — ${inp.error.message}`);
  const status = inp.status;
  if (status === null) return notEvaluated("host-doctor produced no exit status (killed by a signal, or the spawn failed without an error object)");
  if (status !== 0 && status !== 1 && status !== 3) {
    // 2 = the doctor's own usage error; anything else is a crash. Neither is a verdict about hosts.
    return notEvaluated(`host-doctor exited ${status} — outside {0 healthy | 1 finding | 3 not-evaluated}, so the run is not classifiable`);
  }

  let report: unknown;
  try {
    report = JSON.parse(asText(inp.stdout));
  } catch (e) {
    return notEvaluated(`host-doctor --json stdout is not parseable JSON (${(e as Error).message}) despite exit ${status} — the reading cannot be judged`);
  }
  if (!report || typeof report !== "object" || Array.isArray(report)) {
    return notEvaluated(`host-doctor --json stdout is not a JSON object despite exit ${status}`);
  }
  const rec = report as Record<string, unknown>;
  if (!Array.isArray(rec.hosts) || rec.hosts.length === 0) {
    return notEvaluated(`host-doctor report carries no hosts[] (got ${Array.isArray(rec.hosts) ? "an empty array" : typeof rec.hosts}) — per-host verdicts ARE the reading`);
  }

  const hosts: HostReading[] = [];
  for (const raw of rec.hosts) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return notEvaluated("host-doctor report carries a hosts[] entry that is not a mapping");
    const h = raw as Record<string, unknown>;
    const host = asText(h.host);
    if (!host) return notEvaluated("host-doctor report carries a hosts[] entry with no host name");
    const verdict = asText(h.verdict);
    if (!(HOST_VERDICTS as readonly string[]).includes(verdict)) {
      return notEvaluated(`host '${host}' carries verdict ${JSON.stringify(h.verdict)} — outside {compatible | incompatible | not-evaluated}`);
    }
    hosts.push({
      host,
      verdict: verdict as HostVerdict,
      failedChecks: checkNames(h.checks, "failed"),
      notEvaluatedChecks: checkNames(h.checks, "not-evaluated"),
    });
  }

  // The two readings must AGREE before either is believed (a report that contradicts its own exit
  // code is an unreadable instrument, not a verdict).
  if (typeof rec.exit === "number" && rec.exit !== status) {
    return notEvaluated(`report.exit=${rec.exit} disagrees with the process exit=${status} — contradictory reading`, hosts);
  }
  const expectedVerdict = status === 0 ? "compatible" : status === 1 ? "incompatible" : "not-evaluated";
  if (typeof rec.verdict === "string" && rec.verdict !== expectedVerdict) {
    return notEvaluated(`report.verdict='${rec.verdict}' disagrees with exit ${status} (expected '${expectedVerdict}') — contradictory reading`, hosts);
  }

  const incompatible = hosts.filter((h) => h.verdict === "incompatible");
  const unevaluated = hosts.filter((h) => h.verdict === "not-evaluated");

  if (status === 0) {
    if (incompatible.length > 0 || unevaluated.length > 0) {
      return notEvaluated(`exit 0 but ${incompatible.length} host(s) incompatible and ${unevaluated.length} not-evaluated — exit 0 is not a healthy reading here`, hosts);
    }
    return { classification: "healthy", reason: null, exit: 0, hosts };
  }
  if (status === 1) {
    if (incompatible.length === 0) {
      return notEvaluated("exit 1 but no host verdict is incompatible — the exit code carries no host to point at", hosts);
    }
    return { classification: "finding", reason: null, exit: 1, hosts };
  }
  // status === 3
  if (unevaluated.length === 0) {
    return notEvaluated("exit 3 but no host verdict is not-evaluated — the exit code carries no missing reading to point at", hosts);
  }
  // NOT-EVALUATED IS NOT A FINDING, and it is not healthy either: the record says what was missing.
  const named = unevaluated
    .map((h) => `${h.host}(${h.notEvaluatedChecks.length > 0 ? h.notEvaluatedChecks.join(",") : "no individual check named"})`)
    .join("; ");
  return {
    classification: "not-evaluated",
    reason: `not evaluated — ${named}; exit 3 means a reading was not taken (absent CLI / unauthenticated / unreadable record), so this round is neither healthy nor a finding`,
    exit: 3,
    hosts,
  };
}

/** Resolve the doctor to a spawnable argv. Order: an explicit argv (tests/embedders) → an explicit
 *  path → the kernel's own sibling (source tree `.ts`, installed artifact `dist/*.js`). Resolvable
 *  nowhere ⇒ null, and the round records a named `not-evaluated` (⛔ never a silent "ran, nothing
 *  found"). `node` in argv[0] is replaced with `process.execPath` so a round is not defeated by a
 *  PATH that has no `node` on it — the very stimulus the negative arm uses. */
export function resolveDoctorArgv(opts: { doctorArgv?: string[] | null; doctorPath?: string | null } = {}): string[] | null {
  if (Array.isArray(opts.doctorArgv) && opts.doctorArgv.length > 0) {
    return opts.doctorArgv.map((a, i) => (i === 0 && a === "node" ? process.execPath : a));
  }
  if (opts.doctorPath) {
    const abs = path.resolve(opts.doctorPath);
    const strip = /\.(?:ts|mts)$/.test(abs);
    return [process.execPath, "--no-warnings", ...(strip ? ["--experimental-strip-types"] : []), abs];
  }
  const sibling = kernelSiblingArgv(DOCTOR_SIBLING);
  if (!sibling) return null;
  return sibling.map((a, i) => (i === 0 && a === "node" ? process.execPath : a));
}

export interface RunProbeOptions {
  /** Workspace root whose `.quay/host-doctor-round.jsonl` receives the round record. */
  root: string;
  /** Explicit doctor argv (tests) — bypasses `doctorPath`/sibling resolution. */
  doctorArgv?: string[] | null;
  /** Explicit doctor path (a fixture or a pinned copy). */
  doctorPath?: string | null;
  /** HOME the doctor reads (default: the doctor's own default = $HOME). */
  home?: string | null;
  /** Workspace the doctor judges (default: `root`). */
  workspace?: string | null;
  timeoutMs?: number;
  /** Append the record to the carrier (default true). `false` = read-only measurement of the doctor. */
  record?: boolean;
  /** Clock override (tests); default Date.now. */
  now?: () => number;
}

export interface ProbeResult {
  record: HostReadinessRecord;
  carrierPath: string;
  written: boolean;
  writeError: string | null;
}

/** Run the doctor ONCE and append the round record. Never throws for a bad reading — a reading we
 *  could not take is a `not-evaluated` RECORD (with a reason), not an exception that would leave the
 *  round silent. Throws only when the carrier itself cannot be written, and the caller (CLI / routine)
 *  reports that as its own state. */
export async function runHostReadinessProbe(opts: RunProbeOptions): Promise<ProbeResult> {
  const now = opts.now ?? Date.now;
  const started = now();
  const root = path.resolve(opts.root);
  const carrierPath = path.join(root, PROBE_CARRIER_REL);
  const home = opts.home ? path.resolve(opts.home) : path.resolve(process.env.HOME || os.homedir());
  const workspace = path.resolve(opts.workspace ?? root);
  const doctorArgv = resolveDoctorArgv({ doctorArgv: opts.doctorArgv, doctorPath: opts.doctorPath });

  let record: HostReadinessRecord;
  if (!doctorArgv) {
    record = {
      ts: new Date(started).toISOString(),
      exit: null,
      classification: "not-evaluated",
      reason: `host-doctor is not resolvable — looked for the kernel sibling ` +
        `'${DOCTOR_SIBLING}' (nor is --doctor <path> given); nothing was spawned`,
      hosts: [],
      durationMs: now() - started,
      home,
      workspace,
      doctor: null,
    };
  } else {
    const argv = [...doctorArgv, "--json", "--workspace", workspace];
    if (opts.home) argv.push("--home", home);
    const out = await runAsync(argv, { timeoutMs: opts.timeoutMs ?? DEFAULT_TIMEOUT_MS, collectStderr: true });
    const judged = classifyDoctorOutcome(out);
    record = {
      ts: new Date(started).toISOString(),
      exit: judged.exit,
      classification: judged.classification,
      reason: judged.reason,
      hosts: judged.hosts,
      durationMs: now() - started,
      home,
      workspace,
      doctor: doctorArgv[doctorArgv.length - 1] ?? doctorArgv[0],
    };
  }

  let written = false;
  let writeError: string | null = null;
  if (opts.record !== false) {
    try {
      appendJsonlRecords(carrierPath, [record as unknown as Record<string, unknown>]);
      written = true;
    } catch (e) {
      writeError = `cannot append to ${carrierPath} — ${(e as Error).message}`;
    }
  }
  return { record, carrierPath, written, writeError };
}

// ── config: `.quay/config.yml` `loop.host_readiness:` ───────────────────────────────────────────────
export interface HostReadinessConfig {
  enabled: boolean;
  /** The cadence the declaration asks for; a DECLARED section always carries one (its default is
   *  materialized here, ⛔ never at the call site — one place decides what "daily" means). */
  intervalMinutes: number;
}
export interface HostReadinessConfigRead {
  present: boolean;
  config: HostReadinessConfig | null;
  error: string | null;
}

const configBad = (why: string): string => `FAIL-CLOSED: loop.host_readiness ${why}`;

/** Parse ONE `loop.host_readiness:` section. `enabled` is REQUIRED and boolean (the sibling tracks'
 *  grammar — a section that cannot say whether it is on is a bad declaration, not a default);
 *  `interval` is OPTIONAL and, when present, must be `interval:<N>m` with N >= the floor. */
export function parseHostReadinessSection(raw: unknown): { config: HostReadinessConfig | null; error: string | null } {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { config: null, error: configBad(`must be a mapping (got ${Array.isArray(raw) ? "array" : raw === null ? "null" : typeof raw})`) };
  }
  const rec = raw as Record<string, unknown>;
  if (typeof rec.enabled !== "boolean") {
    return { config: null, error: configBad(`needs a boolean 'enabled' (got ${rec.enabled === undefined ? "missing" : JSON.stringify(rec.enabled)})`) };
  }
  if (rec.enabled === false) return { config: { enabled: false, intervalMinutes: DEFAULT_INTERVAL_MINUTES }, error: null };
  if (rec.interval === undefined || rec.interval === null) {
    return { config: { enabled: true, intervalMinutes: DEFAULT_INTERVAL_MINUTES }, error: null };
  }
  if (typeof rec.interval !== "string") {
    return { config: null, error: configBad(`'interval' must be a string of the form interval:<N>m (got ${JSON.stringify(rec.interval)})`) };
  }
  let trigger: { kind: string; minutes?: number };
  try {
    trigger = parseTrigger(rec.interval);
  } catch (e) {
    return { config: null, error: configBad(`invalid 'interval' — ${(e as Error).message}`) };
  }
  if (trigger.kind !== "interval" || typeof trigger.minutes !== "number") {
    return { config: null, error: configBad(`'interval' must be interval:<N>m (got kind '${trigger.kind}')`) };
  }
  if (trigger.minutes < INTERVAL_FLOOR_MINUTES) {
    return { config: null, error: configBad(`interval ${trigger.minutes}m is below the ${INTERVAL_FLOOR_MINUTES}m floor — a round spawns three host CLIs and is refused, not silently rounded`) };
  }
  return { config: { enabled: true, intervalMinutes: trigger.minutes }, error: null };
}

/** Read `.quay/config.yml` `loop.host_readiness:`. No config file / no `loop:` / no section ⇒
 *  `present:false` (off by default — the driver's routine table must stay exactly what it was).
 *  Malformed YAML or a bad section ⇒ `present:true` + `error` (fail-closed, and OBSERVABLE). */
export function readHostReadinessConfig(workspaceRoot: string): HostReadinessConfigRead {
  const configPath = path.join(workspaceRoot, ".quay", "config.yml");
  if (!fs.existsSync(configPath)) return { present: false, config: null, error: null };
  let parsed: unknown;
  try {
    parsed = YAML.parse(fs.readFileSync(configPath, "utf8"));
  } catch (e) {
    return { present: true, config: null, error: `FAIL-CLOSED: .quay/config.yml is malformed YAML — ${(e as Error).message}` };
  }
  const loop = parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>).loop : undefined;
  if (loop === undefined || loop === null) return { present: false, config: null, error: null };
  if (typeof loop !== "object" || Array.isArray(loop)) {
    return { present: true, config: null, error: "FAIL-CLOSED: .quay/config.yml 'loop:' must be a mapping" };
  }
  const raw = (loop as Record<string, unknown>).host_readiness;
  if (raw === undefined || raw === null) return { present: false, config: null, error: null };
  const { config, error } = parseHostReadinessSection(raw);
  return { present: true, config, error };
}

// ── the routine ─────────────────────────────────────────────────────────────────────────────────────
export interface HostReadinessRunOptions {
  /** Workspace root: the carrier lives at `<root>/<PROBE_CARRIER_REL>` and the durable window at
   *  `<root>/<ROUTINE_LAST_RUN_REL>` (⛔ never the driver process's cwd — a driver started from
   *  elsewhere would then read/write ANOTHER workspace's window). */
  root: string;
  read: HostReadinessConfigRead;
  /** Round context — `halted` gates the SPAWN, not the routine track (observation continues). */
  halted?: boolean;
  /** Seams for tests: the probe body, the clock, and the durable-window path. */
  probe?: typeof runHostReadinessProbe;
  now?: () => number;
  lastRunPath?: string;
}

const fact = (state: Fact["state"], value: Record<string, unknown>, reason: string): Fact => ({ name: ROUTINE_NAME, value, state, reason });

/** ONE due round. Order is the point: config → kill switch → halt → durable window → the reading.
 *  Every early return names WHICH gate stopped it, so "disabled", "not due", "halted" and "ran"
 *  never share a shape. */
export async function runHostReadiness(opts: HostReadinessRunOptions): Promise<Fact> {
  const now = opts.now ?? Date.now;
  const started = now();
  const read = opts.read;
  const base: Record<string, unknown> = { enabled: read.config?.enabled === true, intervalMinutes: read.config?.intervalMinutes ?? null };

  // ① a bad declaration is `failed` (fail-closed), never a silent default.
  if (read.error) return fact("failed", base, `config invalid — ${read.error} (nothing spawned)`);
  // ② absent/disabled section: the kill switch is OBSERVABLE (it was declared, so it is assembled).
  if (!read.present || !read.config || read.config.enabled === false) {
    return fact("not-evaluated", { ...base, enabled: false }, "disabled: loop.host_readiness section absent or enabled:false — nothing spawned");
  }
  // ③ halt gates the spawn (three host CLIs), not the routine track.
  if (opts.halted) return fact("not-evaluated", base, "halted: host-doctor spawn suppressed (halt gates the spawn, not the routine track) — nothing spawned");

  // ④ durable window: the loop's own lastRun is in-memory ⇒ a driver restart would re-fire every round.
  const lastRunPath = opts.lastRunPath ?? path.join(opts.root, ROUTINE_LAST_RUN_REL);
  const trigger = { kind: "interval" as const, minutes: read.config.intervalMinutes };
  const last = Number(readLastRunMap(lastRunPath)[ROUTINE_NAME]);
  if (!isDue(trigger, { now: started, lastRun: last })) {
    const agoMin = Number.isFinite(last) && last > 0 ? Math.round((started - last) / 60_000) : null;
    return fact(
      "not-evaluated",
      { ...base, minutesSinceLastRun: agoMin },
      `not due: ${agoMin === null ? "never ran (should be due — check the clock)" : `ran ${agoMin}m ago`} within the ${read.config.intervalMinutes}m interval — nothing spawned`,
    );
  }

  // ⑤ the reading.
  const probe = opts.probe ?? runHostReadinessProbe;
  let result: ProbeResult;
  try {
    result = await probe({ root: opts.root, record: true, now });
  } catch (e) {
    // The only throw the probe body raises is an unwritable carrier — that is a failed round, and the
    // window is NOT advanced (a failed round must not consume the interval).
    return fact("failed", base, `probe round failed — ${(e as Error).message} (nothing appended, window not advanced)`);
  }
  if (!result.written) {
    return fact("failed", base, `${result.writeError ?? "record not written"} (window not advanced)`);
  }
  writeLastRun(lastRunPath, ROUTINE_NAME, now());

  const value = { ...base, record: result.record, carrierPath: result.carrierPath };
  if (result.record.classification === "healthy") {
    return stampFactOutcome(fact("verified", value, `healthy: host-doctor exit 0, ${result.record.hosts.length} host(s) compatible — appended 1 round record to ${PROBE_CARRIER_REL}`), "ran-empty");
  }
  if (result.record.classification === "finding") {
    const bad = result.record.hosts.filter((h) => h.verdict === "incompatible").map((h) => `${h.host}(${h.failedChecks.join(",") || "no named check"})`).join("; ");
    return stampFactOutcome(fact("failed", value, `finding: host-doctor exit 1 — ${bad} — appended 1 round record to ${PROBE_CARRIER_REL}`), "ran-with-clusters");
  }
  return stampFactOutcome(fact("not-evaluated", value, `${result.record.reason ?? "not evaluated"} — appended 1 round record to ${PROBE_CARRIER_REL} (not a finding, not healthy)`), "unknown");
}

export interface HostReadinessRoutineOptions extends Omit<HostReadinessRunOptions, "read" | "root"> {}

/** Build the Layer-1b routine from an ALREADY-PARSED config read. A declared-but-disabled section is
 *  still an evaluated routine (it records `not-evaluated:disabled`), it just never spawns. */
export function buildHostReadinessRoutine(root: string, read: HostReadinessConfigRead, opts: HostReadinessRoutineOptions = {}): RoutineSpec {
  const minutes = read.config?.intervalMinutes ?? DEFAULT_INTERVAL_MINUTES;
  return {
    name: ROUTINE_NAME,
    schedule: { kind: "interval", minutes },
    run: async (ctx) => [await runHostReadiness({ ...opts, root, read, halted: ctx?.halted === true })],
  };
}

/** Production entry: read `.quay/config.yml` and build the routine. NEVER throws (an optional routine
 *  track must not take down the host driver's startup) — an unreadable config is reported through
 *  `error` for the caller to surface VISIBLY (hard rules 3b/9).
 *
 *  `routine` is null when NO section is declared: an undeclared workspace keeps the EXACT routine set
 *  it had before. A declared section (even `enabled: false`, even malformed) yields a routine,
 *  because the declaration has to be observable. */
export function hostReadinessRoutineFromConfig(
  root: string,
  opts: HostReadinessRoutineOptions = {},
): { routine: RoutineSpec | null; error: string | null; present: boolean; enabled: boolean } {
  const read = readHostReadinessConfig(root);
  return {
    routine: read.present ? buildHostReadinessRoutine(root, read, opts) : null,
    error: read.error,
    present: read.present,
    enabled: read.config?.enabled === true,
  };
}

/** The assembly line for the driver's startup log, as ONE string (the discovery-method lesson: a
 *  delta confined to a routine module lands INERT because the anchor only watches the kind's driver
 *  file; naming the assembly line is what makes "declared but not driven" visible). */
export function formatHostReadinessAssembly(a: { present: boolean; error: string | null; enabled: boolean; intervalMinutes: number }): string {
  if (a.error) return `host-readiness 例程配置无效 — ${a.error}`;
  if (!a.present) return "未声明 loop.host_readiness — host-readiness 例程未装配（off by default，零 spawn；例程表与未接此轨时逐条一致）";
  if (!a.enabled) return "host-readiness 例程已装配（enabled:false — 每轮记 not-evaluated:disabled，零 spawn）";
  return `host-readiness 例程已装配（enabled，interval ${a.intervalMinutes}m）`;
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────────
const USAGE = [
  "host-readiness-probe — run host-doctor once and append a three-valued round record",
  "",
  "usage: node --experimental-strip-types plugin/scripts/host-readiness-probe.ts [options]",
  "",
  "  --root <dir>         workspace root that receives .quay/host-doctor-round.jsonl (default: cwd)",
  "  --workspace <dir>    project host-doctor judges (default: --root)",
  "  --home <dir>         HOME host-doctor reads (default: $HOME)",
  "  --doctor <path>      doctor to run (default: this kernel's own host-doctor sibling)",
  "  --timeout-ms <n>     bound on the doctor run (default: 180000)",
  "  --json               print the round record as JSON",
  "  --no-record          measure without appending to the carrier",
  "",
  "exit 0 = round recorded (the record's classification carries the verdict)",
  "exit 2 = usage, or the record could not be written",
].join("\n");

async function main(argv: string[]): Promise<number> {
  const parsed = baseParseArgs(argv, {
    minArgs: 0,
    usage: "[--root <dir>] [--workspace <dir>] [--home <dir>] [--doctor <path>] [--timeout-ms <n>] [--json] [--no-record]",
    flags: {
      root: { type: "string" },
      workspace: { type: "string" },
      home: { type: "string" },
      doctor: { type: "string" },
      "timeout-ms": { type: "string" },
      json: { type: "boolean" },
      "no-record": { type: "boolean" },
    },
    help: "return",
    errors: "return",
    unknown: "reject",
  });
  if (parsed.help) helpExit(USAGE);
  if (parsed.error) {
    console.error(parsed.error);
    return 2;
  }
  const root = path.resolve(typeof parsed.flags.root === "string" ? parsed.flags.root : process.cwd());
  const timeoutRaw = typeof parsed.flags["timeout-ms"] === "string" ? Number(parsed.flags["timeout-ms"]) : DEFAULT_TIMEOUT_MS;
  if (!Number.isFinite(timeoutRaw) || timeoutRaw <= 0) {
    console.error(`--timeout-ms must be a positive number (got ${JSON.stringify(parsed.flags["timeout-ms"])})`);
    return 2;
  }
  const result = await runHostReadinessProbe({
    root,
    workspace: typeof parsed.flags.workspace === "string" ? parsed.flags.workspace : null,
    home: typeof parsed.flags.home === "string" ? parsed.flags.home : null,
    doctorPath: typeof parsed.flags.doctor === "string" ? parsed.flags.doctor : null,
    timeoutMs: timeoutRaw,
    record: parsed.flags["no-record"] !== true,
  });
  if (parsed.flags.json === true) {
    process.stdout.write(`${JSON.stringify(result.record)}\n`);
  } else {
    const hosts = result.record.hosts.map((h) => `${h.host}=${h.verdict}`).join(", ") || "no hosts";
    console.log(`host-readiness — ${result.record.classification} (doctor exit ${result.record.exit ?? "none"}): ${hosts}`);
    if (result.record.reason) console.log(`  reason: ${result.record.reason}`);
    console.log(`  record: ${result.written ? result.carrierPath : `NOT written — ${result.writeError ?? "recording disabled"}`}`);
  }
  return result.writeError ? 2 : 0;
}

if (isDirectEntry(import.meta, undefined, "host-readiness-probe")) {
  main(process.argv)
    .then((code) => { process.exitCode = code; })
    .catch((e) => {
      console.error(`host-readiness-probe: ${(e as Error)?.message ?? String(e)}`);
      process.exitCode = 2;
    });
}
