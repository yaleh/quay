// report/run-store/run-recovery.ts — the executor-liveness, interruption-detection and QUARANTINE
// block of the run-manifest carrier (task gap-routine-architecture-analysis-god-package-report-run-
// store-1559-lines-87-expor, extracted from report-run-store.ts, GOAL-920 S3).
//
// `runs/<runId>/quarantine.json` is a write-once FACT beside the run an abandoned resume gives up
// on; the terminal transition it installs on `run.json` is written through the SAME manifest writer
// (imported here), ⛔ never through a second one.
//
// ⛔ `report-service.ts` is NOT in this module's import surface (nor in any sibling's).

import fs from "node:fs";
import { writeJsonAtomic } from "../../kernel/write-json-atomic.ts";
import { quarantineFilePath } from "./layout.ts";
import { listRunIds, readRun, writeRun } from "./run-manifest.ts";
import { RUN_STEPS, type CarrierState, type RunManifest, type RunPhase, type RunPhaseRecord, type RunStep } from "./types.ts";

// ── executor liveness + interruption detection ─────────────────────────────────────────────
//
// 「Is this run still being executed?」 is a DIRECT reading: the manifest names the executor pid and
// we read `/proc/<pid>` + its cmdline. ⛔ `updatedAt` age is NOT used — a slow phase and a dead
// executor look identical in a timestamp, and resuming under a LIVE executor would give one run two
// writers racing on `run.json` (the exact lost-update shape the cancel-fact design avoids).
//
// The three outcomes stay distinguishable (硬规则 3b): `alive:true` (do NOT resume), `alive:false`
// with a named reason (safe to resume), and `alive:true` with a reason saying liveness could not be
// READ — an unreadable probe must never masquerade as 「the executor is gone」.

export interface ExecutorLiveness {
  alive: boolean;
  /** The pid the manifest carries (null ⇒ no executor was recorded). */
  pid: number | null;
  reason: string | null;
}

/** Read one pid's cmdline from `/proc` (NUL-separated argv) as a single joined string, or null when
 *  it cannot be read. Exported for the recovery decision's own tests. */
export function readProcCmdline(pid: number): string | null {
  try {
    const raw = fs.readFileSync(`/proc/${pid}/cmdline`, "utf8");
    return raw.split("\u0000").filter((part) => part !== "").join(" ");
  } catch {
    return null;
  }
}

/** Is `pid` a live executor OF `runId`? The cmdline must name the run id — a recycled pid is not the
 *  executor (a pid that exists but belongs to another process is the OTHER way this could lie). */
export function executorAlive(pid: number | null | undefined, runId: string): ExecutorLiveness {
  if (typeof pid !== "number" || !Number.isInteger(pid) || pid <= 0) {
    return { alive: false, pid: null, reason: "no executor pid was recorded on the manifest" };
  }
  if (!fs.existsSync("/proc/self/cmdline")) {
    // No /proc on this host: liveness cannot be read. Fail CLOSED against a second executor.
    return { alive: true, pid, reason: `/proc is not readable on this host — executor liveness of pid ${pid} cannot be established` };
  }
  if (!fs.existsSync(`/proc/${pid}`)) return { alive: false, pid, reason: `/proc/${pid} no longer exists (the executor process is gone)` };
  const cmdline = readProcCmdline(pid);
  if (cmdline === null) {
    return { alive: true, pid, reason: `/proc/${pid}/cmdline is unreadable — liveness cannot be established (refusing to resume under a possibly-live executor)` };
  }
  if (!cmdline.includes(runId)) {
    return { alive: false, pid, reason: `pid ${pid} is alive but its cmdline does not name run ${runId} (a reused pid)` };
  }
  return { alive: true, pid, reason: `pid ${pid} is executing run ${runId}` };
}

/** The dangling `started` record of a phase whose attempt never COMPLETED (the phase the process
 *  died in), or null. A record pair is identified by (phase, attempt) — never by count arithmetic. */
export function danglingStartedPhase(run: RunManifest): RunPhaseRecord | null {
  const completed = new Set(
    run.phases.filter((p) => p && p.status !== "started").map((p) => `${p.phase}:${p.attempt}`),
  );
  for (let i = run.phases.length - 1; i >= 0; i -= 1) {
    const p = run.phases[i];
    if (p && p.status === "started" && !completed.has(`${p.phase}:${p.attempt}`)) return p;
  }
  return null;
}

/** The phase a resume must continue from: the dangling started phase, else the phase after the last
 *  COMPLETED step in canonical order (a run killed between phases has no dangling record at all). */
export function resumedFromPhaseOf(run: RunManifest): RunStep {
  const dangling = danglingStartedPhase(run);
  if (dangling) return dangling.phase;
  let last = -1;
  for (const p of run.phases) {
    if (!p || p.status === "started") continue;
    const idx = RUN_STEPS.indexOf(p.phase);
    if (idx > last) last = idx;
  }
  return RUN_STEPS[Math.min(last + 1, RUN_STEPS.length - 1)];
}

export interface InterruptedRun {
  runId: string;
  run: RunManifest;
  /** WHY it is judged interrupted (named: no pid / /proc gone / reused pid). */
  reason: string;
  /** The phase a resume continues from. */
  resumedFromPhase: RunStep;
}

/** Every run in this workspace that is `phase:"running"` with NO live executor of that run. A
 *  running run whose executor is alive is NOT returned (it is still in progress, not interrupted).
 *  A QUARANTINED run is never returned either — see the quarantine block below: it was already
 *  abandoned by name, and re-returning it is exactly the permanent wedge this module removes. */
export function findInterruptedRuns(root: string): InterruptedRun[] {
  const interrupted: InterruptedRun[] = [];
  for (const runId of listRunIds(root)) {
    const read = readRun(root, runId);
    if (read.state !== "ok" || !read.run) continue;
    const run = read.run;
    if (run.phase !== "running") continue;
    if (isQuarantined(root, run.runId)) continue;
    const liveness = executorAlive(run.executorPid, run.runId);
    if (liveness.alive) continue;
    interrupted.push({ runId: run.runId, run, reason: liveness.reason ?? "no live executor", resumedFromPhase: resumedFromPhaseOf(run) });
  }
  return interrupted;
}

// ── QUARANTINE: an interrupted run the producer ABANDONED (write-once FACT) ──────────────────
//
// `findInterruptedRuns` returns every `phase:"running"` run with no live executor. Such a run can be
// un-resumable for a NAMED reason (its frozen snapshot is gone, its last map call is a persistent
// `CITATION_UNKNOWN`, …). Before this block existed the standing producer's ① step threw on the
// FIRST such run, so ONE permanently un-resumable orphan aborted EVERY round before its write phase
// and the AC-989/AC-1012 carrier was never refreshed again
// (`tasks/gap-ac1012-unresumable-interrupted-run-wedges-report-refresh`).
//
// The quarantine is a WRITE-ONCE FACT beside the run it abandons (`quarantine.json`, the same
// discipline as `cancel.json`) PLUS the terminal transition on the manifest. The record is NAMED —
// reason + time + which side's resume failed + the phase it was continuing from — never a boolean
// and never a silent delete (硬规则 3/3b): 「abandoned, for this reason」 must stay readable after
// the fact, and 「no run」 must never be how a run stops being attempted.
//
// ⛔ The quarantine is NOT a judgement that the run is worthless: it is the producer saying 「I
// tried, here is the named reason I stopped」. The carrier's own readings stay the criterion's
// question; this only bounds the producer's recovery loop.

export const REPORT_QUARANTINE_SCHEMA = "quay-report-quarantine/v1";

export interface QuarantineRecord {
  schema: typeof REPORT_QUARANTINE_SCHEMA;
  runId: string;
  /** WHEN the producer stopped trying to resume it (the caller's clock, ISO-8601). */
  quarantinedAt: string;
  /** WHICH resume attempt abandoned it. The standing producer's ① step is `orphan-resume`; the
   *  value is an enum so a second side (a CLI `report run --resume` giving up) stays distinguishable
   *  instead of collapsing into the same string. */
  side: "orphan-resume";
  /** The phase the abandoned resume was continuing from (the manifest's dangling started phase), or
   *  `null` when the manifest recorded none. */
  resumedFromPhase: RunStep | null;
  /** The run's phase AT the moment of abandonment — what the resume left behind. */
  phaseAtQuarantine: RunPhase;
  /** WHY it was abandoned, named. ⛔ Never empty: a record without a reason is a silent delete. */
  reason: string;
  /** The terminal phase this record installs on the manifest. A quarantined run is never left
   *  `running`, so `findInterruptedRuns` cannot return it again. */
  terminalPhase: "failed";
}

/** The terminal phases of a run — ONE definition for this module. `report-service.ts` has the same
 *  set, but importing it here would invert the dependency (the service is this store's consumer). */
const TERMINAL_RUN_PHASES: ReadonlySet<RunPhase> = new Set<RunPhase>(["succeeded", "failed", "cancelled"]);

export interface QuarantineRead {
  state: CarrierState;
  record: QuarantineRecord | null;
  reason: string | null;
}

/** Read the write-once quarantine fact. Three states (硬规则 3b): an unparseable record is NOT
 *  「not quarantined」 — it stays visible instead of silently re-arming a permanent wedge. */
export function readQuarantine(root: string, runId: string): QuarantineRead {
  const file = quarantineFilePath(root, runId);
  if (!fs.existsSync(file)) return { state: "absent", record: null, reason: null };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unreadable: ${(e as Error).message}` };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (e) {
    return { state: "unreadable", record: null, reason: `unparseable JSON: ${(e as Error).message}` };
  }
  const rec = parsed as QuarantineRecord | null;
  if (!rec || rec.schema !== REPORT_QUARANTINE_SCHEMA || typeof rec.runId !== "string" || typeof rec.reason !== "string" || rec.reason.trim() === "") {
    return { state: "unreadable", record: null, reason: "not a quay-report-quarantine/v1 document carrying a named reason" };
  }
  return { state: "ok", record: rec, reason: null };
}

/** Is this run quarantined? A record we cannot parse counts as quarantined too: the alternative
 *  (re-attempting it every round forever) is the permanent wedge this block exists to remove. */
export function isQuarantined(root: string, runId: string): boolean {
  return readQuarantine(root, runId).state !== "absent";
}

export interface QuarantineResult {
  state: "quarantined" | "already-quarantined" | "absent" | "unreadable";
  record: QuarantineRecord | null;
  reason: string | null;
  /** Did THIS call terminalise the manifest? (false ⇔ it was already terminal, or absent.) */
  terminalised: boolean;
}

/** Abandon ONE interrupted run: persist the named fact, then terminalise the manifest.
 *
 *  ORDER MATTERS. The RECORD is written FIRST because it is what `findInterruptedRuns` reads to
 *  stop returning the run — if the manifest write then fails, the run is still not re-attempted
 *  (the safe direction: a run we gave up on must not come back as a fresh duty every round). A run
 *  already terminal on disk keeps its phase (the resume may have finalised it as `failed` /
 *  `cancelled`) and only gains the record.
 *
 *  ⛔ Never throws for an absent/unreadable run: the caller is a producer that must be able to
 *  report 「nothing to abandon」 in its own Fact instead of dying. A blank reason DOES throw — a
 *  quarantine with no reason is the silent delete this record exists to forbid. */
export function quarantineInterruptedRun(
  root: string,
  runId: string,
  input: { reason: string; side?: QuarantineRecord["side"]; now?: () => Date },
): QuarantineResult {
  const reason = String(input.reason ?? "").trim();
  if (reason === "") throw new Error("quarantine: a NAMED reason is required (⛔ a boolean is not a record)");
  const existing = readQuarantine(root, runId);
  if (existing.state === "ok" && existing.record) {
    return { state: "already-quarantined", record: existing.record, reason: null, terminalised: false };
  }
  const read = readRun(root, runId);
  if (read.state !== "ok" || !read.run) {
    return { state: read.state === "unreadable" ? "unreadable" : "absent", record: null, reason: read.reason, terminalised: false };
  }
  const run = read.run;
  const now = input.now ?? (() => new Date());
  const record: QuarantineRecord = {
    schema: REPORT_QUARANTINE_SCHEMA,
    runId,
    quarantinedAt: now().toISOString(),
    side: input.side ?? "orphan-resume",
    resumedFromPhase: danglingStartedPhase(run)?.phase ?? null,
    phaseAtQuarantine: run.phase,
    reason,
    terminalPhase: "failed",
  };
  writeJsonAtomic(quarantineFilePath(root, runId), record);
  let terminalised = false;
  if (!TERMINAL_RUN_PHASES.has(run.phase)) {
    run.phase = "failed";
    run.error = `quarantined: ${reason}`;
    run.executorPid = null;
    run.updatedAt = record.quarantinedAt;
    writeRun(root, run);
    terminalised = true;
  }
  return { state: "quarantined", record, reason: null, terminalised };
}
