#!/usr/bin/env node
// suite-evidence-report.ts — ONE read-only diagnostic reading of the latest full-suite round.
// (tasks/gap-suite-evidence-report.)
//
// ── THE DEFECT THIS CLOSES ─────────────────────────────────────────────────────────────────────────
// Diagnosing a long session used to take many ad-hoc `grep` / `python` / `ps` calls against
// `.quay/full-suite-state.json`, `fan-in-suite-*.log` (`__PERFILE__`), `suite-load-*.jsonl`,
// `fan-in-step-trace.jsonl`, cgroup `memory.events` and the process table. In one measured 3-hour
// window a session issued 200+ Bash calls and started/observed three full suites in ~11 minutes.
// This script consolidates those readings into ONE command: which round is green/red/not-evaluated,
// the slowest files (wall + CPU), failure attribution, and the current build/lock/OOM/load reading.
//
// ── READ-ONLY, BY CONSTRUCTION ─────────────────────────────────────────────────────────────────────
// It writes nothing. Every carrier is opened for reading; the lock reading is `probeLockHeld`'s
// non-blocking `flock -n` probe (a READ — it releases immediately and never contends with a suite's
// own acquisition). No worktree is created, no state file is touched, no process is signalled.
//
// ── THE THREE-STATE DISCIPLINE (硬规则 3b / 6) ────────────────────────────────────────────────────
// Every sub-reading that cannot be read is `NOT-EVALUATED` (the string sentinel shared with
// duration-report/dist-stats) — ⛔ never `0`, never `null`, never absent. A MEASURED zero (a green
// round with 0 failures; `__PERFILE__` lines that agree on 0 OOM kills) stays a real `0`, so a reader
// can always tell "measured 0" from "never measured".
//
// `verdict` is the three-value judgment the Proposal asks for (green / red / not-evaluated) and it
// is DERIVED from the carrier's own vocabulary, not re-invented:
//   green          — state == "green" ∧ no `void` certificate ∧ no `notEvaluated` completeness token
//   red            — state == "red" ∧ reason ∈ {failed, static-check, <absent legacy red>}
//                    (both are code-failure conclusions that stop dispatch)
//   not-evaluated  — everything else: running (no verdict yet), red+aborted / red+infra-error /
//                    red+crashed (the runner itself says "no correctness conclusion"), a voided
//                    certificate, an incomplete / oom-killed / leaked round, or an absent/corrupt
//                    state carrier.
// `state` still carries the RAW carrier value so nothing is hidden by the projection.
//
// ── EXIT CODES ────────────────────────────────────────────────────────────────────────────────────
//   0  evaluated   — the state carrier parsed AND at least one per-round carrier for THAT round was
//                    readable (the suite log, or `verification-round.jsonl`'s record for the runId).
//   3  not-evaluated — the state file is missing/corrupt, or neither per-round carrier describes the
//                      round. The JSON is still printed with `evaluated:false` and the cause, so a
//                      missing round is never shaped like a green one.
//   2  usage error — unknown argument / bad `--top`.
//
// ── SOURCES (each with its own status; no silent fallback) ─────────────────────────────────────────
//   <root>/.quay/full-suite-state.json                         round state (the authority)
//   <root>/.quay/full-suite.log | fan-in-suite-*.log           the latest suite log (runId-matched;
//                                                              used only when it is THIS round's)
//   <root>/.quay/verification-round.jsonl                      durable per-round record (runId-matched)
//   <root>/.quay/suite-planned-manifest-<runId>.log            planned file set (count + source)
//   <root>/.quay/suite-memory-evidence-<runId>.json            OOM / memory (kernel counters)
//   <root>/.quay/suite-load-<runId>.jsonl                      per-run load sampler
//   `<git-common-dir>/full-suite.lock.*`                       single-flight slots (flock probe)
//   packages/*/dist + plugin/vendor/*/dist                     prebuilt bundles (build precondition)
//
// Reuse (⛔ no second definition):
//   · `__PERFILE__` parsing → measure-trend-check.ts `parsePerFileLines` (the SAME parser the round
//     record + full-suite-runner use; it also slices the current fan-in round at
//     `__FANIN_SUITE_START__`).
//   · distribution/percentile/NOT-EVALUATED → duration-report.ts (re-export of dist-stats.ts).
//   · lock slots + `probeLockHeld` → suite-lock-slots.ts (the S slot single definition point).
//   · the four prebuilt bundles / their source dirs mirror `plugin/scripts/prebuilt-dist-preflight.sh`
//     and `plugin/test/suite-evidence-report.test.mjs` pins the two lists together so they cannot drift.
//
// Usage:
//   node --experimental-strip-types plugin/scripts/suite-evidence-report.ts [--root <workspace>]
//        [--json] [--top <N>] [--help]
//   Default root = cwd; default top-N = 10. `--json` prints the machine reading; otherwise a compact
//   human summary is printed.
import fs from "node:fs";
import path from "node:path";
import { isDirectEntry, flagValue } from "./gate-script-base.ts";
// The ONE distribution summary (n/min/median/p90/max/mean) and its NOT-EVALUATED empty policy live in
// dist-stats.ts; duration-report.ts is its documented re-export surface (the Plan names that module).
import { NOT_EVALUATED, dist, type Dist, type MaybeNum } from "./duration-report.ts";
// The ONE "finite number, else null" narrowing (kernel leaf, finding `number-narrower-fifteen-sites`).
// `asNum` is the local reading name at ~30 call sites; the BODY exists once, in the leaf.
import { finiteNumberOrNull as asNum } from "../../packages/quay/src/kernel/finite-number.ts";
// The ONE "plain record, else null" narrowing (kernel leaf, finding `asrecord-pair`, routine
// `semantic-dedup-scan`). Same placement as `asNum` above: the BODY exists once, in the leaf.
import { recordOrNull as asRecord } from "../../packages/quay/src/kernel/plain-record.ts";
// The ONE `__PERFILE__` parser (full-suite-runner.ts + pre-verified-round-record.ts consume the same).
import { parsePerFileLines, type PerFileRecord } from "./measure-trend-check.ts";
// The ONE suite-slot definition point (paths + the read-only held probe).
import { suiteLockBase, suiteLockSlotCount, suiteLockSlotPaths, probeLockHeld } from "./suite-lock-slots.ts";
// The ONE `.quay` state-path home (the dir plus the two carriers this report reads) — so this reader
// cannot drift from the writers when a carrier name moves (tasks/gap-routine-semantic-dedup-scan-quay-state-path-literals).
import { QUAY_DIR, fullSuiteStatePath, verificationRoundPath } from "./quay-state-paths.ts";

// The NOT-EVALUATED sentinel is part of this report's public vocabulary (tests + any consumer of the
// JSON read the same string).
export { NOT_EVALUATED };

/** The prebuilt bundles `scripts/test.sh` refuses to run without (PREBUILT_DIST_MISSING/STALE).
 *  Mirrors `plugin/scripts/prebuilt-dist-preflight.sh`'s `prebuilt_dist_bundles()`; the test pins the
 *  two lists together (a drift here would make the report's `build` reading describe a different tree
 *  than the gate does). */
export const PREBUILT_DIST_BUNDLES = [
  "packages/quay/dist/quay.js",
  "packages/quay-native/dist/quay-native.js",
  "plugin/vendor/quay/dist/quay.js",
  "plugin/vendor/quay-native/dist/quay-native.js",
] as const;

/** The `.ts` source roots the four bundles are built from — same list as the bash preflight's
 *  `prebuilt_dist_source_dirs()`. */
export const PREBUILT_DIST_SOURCE_DIRS = [
  "packages/quay/src",
  "packages/quay/bin",
  "packages/quay-native/src",
  "packages/quay-native/bin",
] as const;

/** Cap on how much of a suite log is read. Real logs are < 5 MB; the cap only prevents a pathological
 *  file from eating the session. When it trips, `log.truncated` says so (⛔ the reading then never
 *  claims to cover the whole round). */
const MAX_LOG_BYTES = 64 * 1024 * 1024;
const LOG_HEAD_BYTES = 8 * 1024;

export type NotEvaluated = typeof NOT_EVALUATED;
export type CarrierStatus = "present" | "absent" | "unreadable";

export interface CarrierReading {
  path: string | null;
  status: CarrierStatus;
  /** Why the carrier could not be read (only on `unreadable`). */
  error?: string;
}

export interface SuiteStateReading {
  carrier: CarrierReading;
  /** Parsed state object when `carrier.status === "present"` and the JSON parsed. */
  value: Record<string, unknown> | null;
  /** true only when a present carrier parsed as a JSON object. */
  parsed: boolean;
}

export interface SuiteLogReading {
  carrier: CarrierReading;
  /** The fan-in runId the log's own SUITE-RUN-START line carries (null when the line is absent). */
  logRunId: string | null;
  /** true when the log's runId equals the state's runId; null when either side is unknown. */
  runIdMatch: boolean | null;
  /** true when only the tail of an oversized log was read (the per-file counts then cover that tail). */
  truncated: boolean;
  text: string | null;
  /** Candidate logs considered, newest first (for diagnosis when the match falls back). */
  candidates: string[];
}

function errorMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

function readTextFile(file: string): { status: CarrierStatus; text?: string; error?: string } {
  try {
    const text = fs.readFileSync(file, "utf8");
    return { status: "present", text };
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return { status: "absent" };
    return { status: "unreadable", error: errorMessage(e) };
  }
}

/** Read a JSON carrier with the three-valued shape: absent / unreadable / present-but-unparseable are
 *  all distinguishable from a parsed object (硬规则 3b — a corrupt carrier must never read as an
 *  empty one). */
export function readJsonCarrier(file: string): {
  carrier: CarrierReading;
  value: Record<string, unknown> | null;
  parsed: boolean;
  parseError?: string;
} {
  const r = readTextFile(file);
  if (r.status !== "present") return { carrier: { path: file, status: r.status, error: r.error }, value: null, parsed: false };
  try {
    const value = JSON.parse(r.text as string) as unknown;
    if (value === null || typeof value !== "object" || Array.isArray(value)) {
      return { carrier: { path: file, status: "present" }, value: null, parsed: false, parseError: "not a JSON object" };
    }
    return { carrier: { path: file, status: "present" }, value: value as Record<string, unknown>, parsed: true };
  } catch (e) {
    return { carrier: { path: file, status: "present" }, value: null, parsed: false, parseError: errorMessage(e) };
  }
}

export function readSuiteState(stateFile: string): SuiteStateReading {
  const r = readJsonCarrier(stateFile);
  if (r.parsed) return { carrier: r.carrier, value: r.value, parsed: true };
  // A present-but-corrupt carrier is reported as unreadable — "corrupt" and "missing" are different
  // causes (AC2 names both) and both are NOT the same value as a parsed state.
  if (r.carrier.status === "present") {
    return { carrier: { path: stateFile, status: "unreadable", error: `unparseable state JSON: ${r.parseError}` }, value: null, parsed: false };
  }
  return { carrier: r.carrier, value: null, parsed: false };
}

/** The runId inside a log's `[full-suite-runner] SUITE-RUN-START ... runId=<id>` line (the runner and
 *  the fan-in both write it on line 1). null when the head carries no such line. */
export function readLogRunId(file: string): string | null {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(LOG_HEAD_BYTES);
    const n = fs.readSync(fd, buf, 0, LOG_HEAD_BYTES, 0);
    const head = buf.subarray(0, n).toString("utf8");
    const m = /SUITE-RUN-START\b[^\n]*\brunId=(\S+)/.exec(head);
    return m ? m[1] : null;
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* best-effort */
      }
    }
  }
}

/** Locate the suite log that belongs to the state's round: prefer a candidate whose own
 *  SUITE-RUN-START runId equals `runId`; otherwise the newest candidate (with `runIdMatch:false`, so
 *  the substitution is visible rather than silent). */
export function discoverSuiteLog(stateDir: string, runId: string | null): SuiteLogReading {
  let names: string[] = [];
  try {
    names = fs.readdirSync(stateDir);
  } catch {
    names = [];
  }
  const candidates = names
    .filter((n) => n === "full-suite.log" || /^fan-in-suite-.*\.log$/.test(n))
    .map((n) => path.join(stateDir, n))
    .filter((p) => {
      try {
        return fs.statSync(p).isFile();
      } catch {
        return false;
      }
    })
    .sort((a, b) => {
      try {
        return fs.statSync(b).mtimeMs - fs.statSync(a).mtimeMs;
      } catch {
        return 0;
      }
    });

  if (candidates.length === 0) {
    return { carrier: { path: null, status: "absent" }, logRunId: null, runIdMatch: null, truncated: false, text: null, candidates: [] };
  }

  let chosen: string | null = null;
  let chosenRunId: string | null = null;
  for (const p of candidates) {
    const id = readLogRunId(p);
    if (runId !== null && id === runId) {
      chosen = p;
      chosenRunId = id;
      break;
    }
  }
  if (chosen === null) {
    chosen = candidates[0];
    chosenRunId = readLogRunId(chosen);
  }

  let truncated = false;
  let text: string | null = null;
  let error: string | undefined;
  try {
    const size = fs.statSync(chosen).size;
    if (size > MAX_LOG_BYTES) {
      truncated = true;
      const fd = fs.openSync(chosen, "r");
      try {
        const buf = Buffer.alloc(MAX_LOG_BYTES);
        const n = fs.readSync(fd, buf, 0, MAX_LOG_BYTES, size - MAX_LOG_BYTES);
        text = buf.subarray(0, n).toString("utf8");
      } finally {
        fs.closeSync(fd);
      }
    } else {
      text = fs.readFileSync(chosen, "utf8");
    }
  } catch (e) {
    error = errorMessage(e);
  }

  const runIdMatch = runId !== null && chosenRunId !== null ? chosenRunId === runId : null;
  if (text === null) {
    return { carrier: { path: chosen, status: "unreadable", error }, logRunId: chosenRunId, runIdMatch, truncated, text: null, candidates };
  }
  if (text.length === 0) {
    // A zero-byte log is an UNEVALUATED carrier, not an empty round (a refused round writes a
    // SUITE-NOT-RUN line, so a truly empty file means the round never recorded anything).
    return { carrier: { path: chosen, status: "unreadable", error: "empty log" }, logRunId: chosenRunId, runIdMatch, truncated, text, candidates };
  }
  return { carrier: { path: chosen, status: "present" }, logRunId: chosenRunId, runIdMatch, truncated, text, candidates };
}

function asArray(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null;
}
// `asNum` IMPORTED from the kernel leaf (finding `number-narrower-fifteen-sites`).
function asStr(v: unknown): string | null {
  return typeof v === "string" ? v : null;
}

/** One phase's wall-clock from a round record's `phases[]` (`{phase, wall_ms, ...}`). */
function phaseWall(round: Record<string, unknown>, phase: string): number | NotEvaluated {
  const arr = asArray(round.phases);
  if (arr === null) return NOT_EVALUATED;
  for (const raw of arr) {
    const p = asRecord(raw);
    if (p !== null && asStr(p.phase) === phase) return asNum(p.wall_ms) ?? NOT_EVALUATED;
  }
  return NOT_EVALUATED;
}

/** ISO-8601 for a carrier timestamp that may be an ISO string or epoch SECONDS (the runner writes
 *  `finishedAt` as epoch seconds) or epoch MILLISECONDS (settings occasionally differ). */
export function normalizeTimestamp(v: unknown): string | null {
  if (typeof v === "string") {
    const ms = Date.parse(v);
    return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
  }
  if (typeof v === "number" && Number.isFinite(v)) {
    const ms = v > 1e12 ? v : v * 1000;
    return new Date(ms).toISOString();
  }
  return null;
}

export interface FailureRow {
  line: string;
  file: string | null;
  staticCheck: boolean;
  derived: string | null;
}

function toFailureRows(v: unknown, derivedTag: string | null): FailureRow[] {
  const arr = asArray(v);
  if (arr === null) return [];
  const out: FailureRow[] = [];
  for (const raw of arr) {
    const f = asRecord(raw);
    if (f === null) continue;
    const line = asStr(f.line);
    if (line === null) continue;
    out.push({
      line,
      file: asStr(f.file),
      staticCheck: f.staticCheck === true,
      derived: asStr(f.derived) ?? derivedTag,
    });
  }
  return out;
}

export interface BuildBundleReading {
  path: string;
  present: boolean;
  mtimeIso: string | null;
  /** true = older than the newest .ts source; null = NOT-EVALUATED (source roots unreadable). */
  stale: boolean | null;
}

export interface BuildReading {
  status: "ok" | "missing" | "stale" | NotEvaluated;
  bundles: BuildBundleReading[];
  newestSourceMtimeIso: string | null;
  missing: string[];
  stale: string[];
  /** Source dirs that could not be read (staleness for the bundles is then NOT-EVALUATED). */
  unreadableSourceDirs: string[];
}

/** Newest `.ts` mtime under one source root, or null when the root is absent/unreadable. */
function newestTsMtime(dir: string): number | null {
  let newest: number | null = null;
  const walk = (d: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (ent.name === "node_modules" || ent.name === ".git") continue;
      const p = path.join(d, ent.name);
      if (ent.isDirectory()) {
        walk(p);
      } else if (ent.isFile() && ent.name.endsWith(".ts")) {
        try {
          const m = fs.statSync(p).mtimeMs;
          if (newest === null || m > newest) newest = m;
        } catch {
          /* a file that vanished mid-walk is irrelevant to the max */
        }
      }
    }
  };
  walk(dir);
  return newest;
}

/** The prebuilt-dist precondition, read (never built). Same predicate the bash preflight applies:
 *  `bundle mtime >= newest .ts source mtime`. All readings are file stats — nothing executes. */
export function readBuildReading(root: string): BuildReading {
  const sourceMt: number[] = [];
  const unreadableSourceDirs: string[] = [];
  for (const rel of PREBUILT_DIST_SOURCE_DIRS) {
    const m = newestTsMtime(path.join(root, rel));
    if (m === null) unreadableSourceDirs.push(rel);
    else sourceMt.push(m);
  }
  const newestSource = sourceMt.length > 0 ? Math.max(...sourceMt) : null;
  const bundles: BuildBundleReading[] = PREBUILT_DIST_BUNDLES.map((rel) => {
    const p = path.join(root, rel);
    let present = false;
    let mtime: number | null = null;
    try {
      const st = fs.statSync(p);
      present = st.isFile();
      mtime = present ? st.mtimeMs : null;
    } catch {
      present = false;
    }
    return {
      path: rel,
      present,
      mtimeIso: mtime === null ? null : new Date(mtime).toISOString(),
      stale: !present || newestSource === null || mtime === null ? null : mtime < newestSource,
    };
  });
  const missing = bundles.filter((b) => !b.present).map((b) => b.path);
  const stale = bundles.filter((b) => b.stale === true).map((b) => b.path);
  let status: BuildReading["status"];
  if (missing.length > 0) status = "missing";
  else if (stale.length > 0) status = "stale";
  else if (newestSource === null) status = NOT_EVALUATED; // bundles exist but no source root was readable
  else status = "ok";
  return {
    status,
    bundles,
    newestSourceMtimeIso: newestSource === null ? null : new Date(newestSource).toISOString(),
    missing,
    stale,
    unreadableSourceDirs,
  };
}

export interface LockReading {
  status: "ok" | NotEvaluated;
  base: string | null;
  slots: number | NotEvaluated;
  held: number | NotEvaluated;
  /** Per-slot readings: true = held by another suite at probe time. */
  heldSlots: { slot: string; held: boolean }[];
  error?: string;
}

/** The single-flight suite slots, read through the ONE definition point. Unlike
 *  `countHeldSuiteLocks` (which fail-opens to 0), a resolution/probe failure here is reported as
 *  NOT-EVALUATED — "could not probe" must not share a value with "measured: no suite running". */
export function readLockReading(root: string): LockReading {
  try {
    const base = suiteLockBase(root);
    const slots = suiteLockSlotCount(base);
    const paths = suiteLockSlotPaths(base);
    const heldSlots = paths.map((slot) => ({ slot, held: probeLockHeld(slot) }));
    return { status: "ok", base, slots, held: heldSlots.filter((s) => s.held).length, heldSlots };
  } catch (e) {
    return { status: NOT_EVALUATED, base: null, slots: NOT_EVALUATED, held: NOT_EVALUATED, heldSlots: [], error: errorMessage(e) };
  }
}

export interface OomReading {
  status: "ok" | NotEvaluated;
  source: string | null;
  oom: number | "unknown" | NotEvaluated;
  oomKill: number | "unknown" | NotEvaluated;
  peakBytes: number | NotEvaluated;
  memoryMaxBytes: number | NotEvaluated;
  telemetry: string | NotEvaluated;
}

function oomFromValue(v: unknown): number | "unknown" | NotEvaluated {
  if (v === "unknown") return "unknown";
  const n = asNum(v);
  return n === null ? NOT_EVALUATED : n;
}

/** OOM evidence: the round's `suite-memory-evidence-<runId>.json` (kernel counters, the direct
 *  reading) wins; the state's own `oomKill` field is the fallback. Absent both ⇒ NOT-EVALUATED. */
export function readOomReading(stateDir: string, runId: string | null, state: Record<string, unknown> | null): OomReading {
  const empty: OomReading = {
    status: NOT_EVALUATED,
    source: null,
    oom: NOT_EVALUATED,
    oomKill: NOT_EVALUATED,
    peakBytes: NOT_EVALUATED,
    memoryMaxBytes: NOT_EVALUATED,
    telemetry: NOT_EVALUATED,
  };
  if (runId !== null) {
    const file = path.join(stateDir, `suite-memory-evidence-${runId}.json`);
    const r = readJsonCarrier(file);
    if (r.parsed && r.value) {
      return {
        status: "ok",
        source: file,
        oom: oomFromValue(r.value.oom),
        oomKill: oomFromValue(r.value.oomKill),
        peakBytes: asNum(r.value.peakBytes) ?? NOT_EVALUATED,
        memoryMaxBytes: asNum(r.value.memoryMaxBytes) ?? NOT_EVALUATED,
        telemetry: asStr(r.value.telemetry) ?? NOT_EVALUATED,
      };
    }
  }
  if (state !== null && ("oomKill" in state || "telemetry" in state)) {
    return {
      ...empty,
      source: "full-suite-state.json",
      oomKill: oomFromValue(state.oomKill),
      telemetry: asStr(state.telemetry) ?? NOT_EVALUATED,
    };
  }
  return empty;
}

export interface LoadReading {
  status: "ok" | NotEvaluated;
  source: string | null;
  samples: number | NotEvaluated;
  last: { t: number; loadavg: MaybeNum; cpu_stall: MaybeNum; mem_avail: MaybeNum; runq: MaybeNum } | null;
}

/** The per-run load sampler's last sample (`suite-load-<runId>.jsonl`). */
export function readLoadReading(stateDir: string, runId: string | null): LoadReading {
  const empty: LoadReading = { status: NOT_EVALUATED, source: null, samples: NOT_EVALUATED, last: null };
  if (runId === null) return empty;
  const file = path.join(stateDir, `suite-load-${runId}.jsonl`);
  const r = readTextFile(file);
  if (r.status !== "present" || r.text === undefined) return empty;
  const lines = r.text.split("\n").filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { ...empty, source: file, samples: 0 };
  let last: LoadReading["last"] = null;
  try {
    const v = asRecord(JSON.parse(lines[lines.length - 1]));
    if (v !== null) {
      const t = asNum(v.t);
      last = {
        t: t ?? 0,
        loadavg: asNum(v.loadavg) ?? NOT_EVALUATED,
        cpu_stall: asNum(v.cpu_stall) ?? NOT_EVALUATED,
        mem_avail: asNum(v.mem_avail) ?? NOT_EVALUATED,
        runq: asNum(v.runq) ?? NOT_EVALUATED,
      };
    }
  } catch {
    return { ...empty, source: file, samples: lines.length };
  }
  if (last === null) return { ...empty, source: file, samples: lines.length };
  return { status: "ok", source: file, samples: lines.length, last };
}

// ── verification-round.jsonl — the DURABLE per-round carrier ─────────────────────────────────────
//
// WHY THIS CARRIER IS REQUIRED, not an optional extra: after a round LANDS, the fan-in calls
// `pruneTaskSuiteLogs` (worker-fan-in.ts) and deletes every `.quay/fan-in-suite-<task>~*.log` —
// measured 2026-12-06: the round's log existed while it ran and was gone minutes after the landing.
// `verification-round.jsonl` is the append-only record the runner writes at the end of EVERY round
// (planned/terminal counts, perFile[], OOM, phases), so it is what remains for a landed round.
// Reading it ONLY when its `runId` matches the state's runId is what keeps the report from mixing
// two rounds' readings (the proxy-vs-direct trap, 硬规则 4b).
export interface RoundRecordReading {
  carrier: CarrierReading;
  /** true = the chosen record's runId equals the round's runId; false = a different round's record
   *  exists but does not match; null = the round has no runId (the newest record is used, and the
   *  caller must not read the substitution as a match). */
  matched: boolean | null;
  record: Record<string, unknown> | null;
}

const ROUND_RECORD_SCAN_STEPS = [2 * 1024 * 1024, 8 * 1024 * 1024, 32 * 1024 * 1024];

function readJsonlTailLines(file: string, bytes: number): { lines: string[]; fromStart: boolean } | null {
  let size: number;
  try {
    size = fs.statSync(file).size;
  } catch {
    return null;
  }
  if (size === 0) return { lines: [], fromStart: true };
  const start = Math.max(0, size - bytes);
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    const buf = Buffer.alloc(size - start);
    const n = fs.readSync(fd, buf, 0, buf.length, start);
    const text = buf.subarray(0, n).toString("utf8");
    const lines = text.split("\n");
    // A non-zero start almost certainly lands mid-line — drop the leading fragment.
    if (start > 0) lines.shift();
    return { lines, fromStart: start === 0 };
  } catch {
    return null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* best-effort */
      }
    }
  }
}

export function readLatestRoundRecord(file: string, runId: string | null): RoundRecordReading {
  let present = false;
  try {
    present = fs.statSync(file).isFile();
  } catch {
    present = false;
  }
  if (!present) return { carrier: { path: file, status: "absent" }, matched: null, record: null };
  for (const step of ROUND_RECORD_SCAN_STEPS) {
    const tail = readJsonlTailLines(file, step);
    if (tail === null) return { carrier: { path: file, status: "unreadable", error: "read failed" }, matched: null, record: null };
    for (let i = tail.lines.length - 1; i >= 0; i--) {
      const line = tail.lines[i].trim();
      if (line.length === 0) continue;
      let rec: unknown;
      try {
        rec = JSON.parse(line);
      } catch {
        continue; // a torn trailing write is not a record
      }
      const r = asRecord(rec);
      if (r === null) continue;
      const recRun = asStr(r.runId);
      if (runId !== null) {
        if (recRun === runId) return { carrier: { path: file, status: "present" }, matched: true, record: r };
        continue; // a previous round — keep scanning backwards for THIS round
      }
      return { carrier: { path: file, status: "present" }, matched: null, record: r };
    }
    if (tail.fromStart) break; // the whole file was already read
  }
  return { carrier: { path: file, status: "present" }, matched: runId === null ? null : false, record: null };
}

/** Map the round record's `perFile[]` onto the shared PerFileRecord shape (the SAME fields the
 *  `__PERFILE__` parser produces — both writers feed this one shape). */
export function toPerFileRecords(v: unknown): PerFileRecord[] {
  const arr = asArray(v);
  if (arr === null) return [];
  const out: PerFileRecord[] = [];
  for (const raw of arr) {
    const r = asRecord(raw);
    if (r === null) continue;
    const file = asStr(r.file);
    const durationMs = asNum(r.durationMs);
    if (file === null || durationMs === null) continue;
    const rec: PerFileRecord = { file, durationMs, passed: r.passed === true };
    const cpu = asNum(r.cpuMs);
    if (cpu !== null) rec.cpuMs = cpu;
    const mem = asNum(r.memPeakKb);
    if (mem !== null) rec.memPeakKb = mem;
    const ended = asNum(r.endedAtMs);
    if (ended !== null) rec.endedAtMs = ended;
    out.push(rec);
  }
  return out;
}

/** The round's phase segments from the round record (`static` / `main` / `serial` / `lowconc`).
 *  These are the "where did the suite's wall-clock go" reading the Proposal asks for. */
export interface SegmentReading {
  status: "ok" | NotEvaluated;
  source: string | null;
  staticMs: number | NotEvaluated;
  mainMs: number | NotEvaluated;
  serialMs: number | NotEvaluated;
  lowconcMs: number | NotEvaluated;
  cpuTimeS: number | NotEvaluated;
  effectiveParallelism: number | NotEvaluated;
}


export interface PlannedManifestReading {
  carrier: CarrierReading;
  count: number | null;
  source: string | null;
  files: string[];
  parseError?: string;
}

export function readPlannedManifest(stateDir: string, runId: string | null): PlannedManifestReading {
  if (runId === null) return { carrier: { path: null, status: "absent" }, count: null, source: null, files: [] };
  const file = path.join(stateDir, `suite-planned-manifest-${runId}.log`);
  const r = readTextFile(file);
  if (r.status !== "present" || r.text === undefined) {
    return { carrier: { path: file, status: r.status, error: r.error }, count: null, source: null, files: [] };
  }
  try {
    const v = JSON.parse(r.text) as unknown;
    const rec = asRecord(v);
    if (rec === null) throw new Error("not a JSON object");
    const files = (asArray(rec.files) ?? [])
      .map((f) => asStr(asRecord(f)?.file))
      .filter((f): f is string => f !== null);
    return {
      carrier: { path: file, status: "present" },
      count: asNum(rec.count),
      source: asStr(rec.source),
      files,
    };
  } catch (e) {
    return { carrier: { path: file, status: "unreadable", error: errorMessage(e) }, count: null, source: null, files: [], parseError: errorMessage(e) };
  }
}

export interface PerFileTopRow {
  file: string;
  durationMs: number;
  passed: boolean;
  cpuMs: number | NotEvaluated;
}

export interface PerFileReading {
  /** Which carrier supplied the per-file records: the live/kept suite log, the durable round
   *  record, or null (neither). */
  source: "suite-log" | "verification-round" | null;
  /** The carrier was readable, so a zero here is a MEASURED zero, not "not probed". */
  logReadable: boolean;
  count: number;
  passed: number;
  failed: number;
  wall: { dist: Dist; top: PerFileTopRow[] };
  cpu: {
    /** Files whose per-file line carried `cpu_ms=` (a measured CPU reading). */
    evaluatedFiles: number;
    /** Files whose record carried no `cpu_ms=` (legacy / reporter not wired) — NOT 0. */
    notEvaluatedFiles: number;
    dist: Dist;
    top: { file: string; cpuMs: number; durationMs: number }[];
  };
  memPeak: { evaluatedFiles: number; notEvaluatedFiles: number; maxKb: number | NotEvaluated };
}

export function buildPerFileReading(
  records: PerFileRecord[],
  topN: number,
  readable: boolean,
  source: PerFileReading["source"],
): PerFileReading {
  if (!readable) {
    return {
      source: null,
      logReadable: false,
      count: 0,
      passed: 0,
      failed: 0,
      wall: { dist: dist([]), top: [] },
      cpu: { evaluatedFiles: 0, notEvaluatedFiles: 0, dist: dist([]), top: [] },
      memPeak: { evaluatedFiles: 0, notEvaluatedFiles: 0, maxKb: NOT_EVALUATED },
    };
  }
  const wallValues = records.map((r) => r.durationMs);
  const cpuRecords = records.filter((r) => typeof r.cpuMs === "number");
  const memRecords = records.filter((r) => typeof r.memPeakKb === "number");
  const top = [...records]
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, topN)
    .map((r) => ({ file: r.file, durationMs: r.durationMs, passed: r.passed, cpuMs: (r.cpuMs ?? NOT_EVALUATED) as number | NotEvaluated }));
  const cpuTop = [...cpuRecords]
    .sort((a, b) => (b.cpuMs as number) - (a.cpuMs as number))
    .slice(0, topN)
    .map((r) => ({ file: r.file, cpuMs: r.cpuMs as number, durationMs: r.durationMs }));
  const memMax = memRecords.length === 0 ? null : Math.max(...memRecords.map((r) => r.memPeakKb as number));
  return {
    source,
    logReadable: true,
    count: records.length,
    passed: records.filter((r) => r.passed).length,
    failed: records.filter((r) => !r.passed).length,
    wall: { dist: dist(wallValues), top },
    cpu: {
      evaluatedFiles: cpuRecords.length,
      notEvaluatedFiles: records.length - cpuRecords.length,
      dist: dist(cpuRecords.map((r) => r.cpuMs as number)),
      top: cpuTop,
    },
    memPeak: {
      evaluatedFiles: memRecords.length,
      notEvaluatedFiles: records.length - memRecords.length,
      maxKb: memMax === null ? NOT_EVALUATED : memMax,
    },
  };
}

export type Verdict = "green" | "red" | NotEvaluated;

/** The three-value judgment over the carrier's own vocabulary (see the file header for the table). */
export function deriveVerdict(state: Record<string, unknown> | null): { verdict: Verdict; reason: string } {
  if (state === null) return { verdict: NOT_EVALUATED, reason: "state carrier missing or unparseable" };
  // A VOIDED certificate (tests passed, but the tested tree was mutated mid-round) is neither green
  // nor red — the runner writes it as red+void=true, and it must not read as a code failure.
  if (state.void === true) return { verdict: NOT_EVALUATED, reason: "void=true (certificate voided; no verdict)" };
  const raw = asStr(state.state);
  if (raw === "green") {
    if (typeof state.notEvaluated === "string" && state.notEvaluated.length > 0) {
      return { verdict: NOT_EVALUATED, reason: `state=green but notEvaluated=${state.notEvaluated} (no correctness conclusion)` };
    }
    return { verdict: "green", reason: "state=green with no void / notEvaluated marker" };
  }
  if (raw === "red") {
    const reason = asStr(state.reason);
    if (reason === null || reason === "failed" || reason === "static-check") {
      return { verdict: "red", reason: `state=red reason=${reason ?? "<absent legacy red>"}` };
    }
    return { verdict: NOT_EVALUATED, reason: `state=red reason=${reason} (no correctness conclusion; red is not a code verdict)` };
  }
  if (raw === "running") return { verdict: NOT_EVALUATED, reason: "state=running (round has not reached a verdict)" };
  return { verdict: NOT_EVALUATED, reason: `state=${raw ?? "<absent>"} is not a terminal verdict` };
}

export interface SuiteEvidenceReport {
  evaluated: boolean;
  evaluatedReason: string | null;
  verdict: Verdict;
  verdictReason: string;
  state: string | NotEvaluated;
  stateReason: string | NotEvaluated;
  runId: string | NotEvaluated;
  runner: string | NotEvaluated;
  scope: string | NotEvaluated;
  laneCount: number | NotEvaluated;
  pid: number | NotEvaluated;
  pidAlive: boolean | NotEvaluated;
  verifiedCommit: string | NotEvaluated;
  treeDirty: boolean | NotEvaluated;
  duration: { startedAt: string | null; finishedAt: string | null; durationMs: number | NotEvaluated; elapsedMs: number | NotEvaluated };
  source: {
    root: string;
    stateFile: CarrierReading;
    suiteLog: CarrierReading & { logRunId: string | null; runIdMatch: boolean | null; usedForThisRound: boolean; truncated: boolean; candidates: string[] };
    roundRecord: CarrierReading & { matched: boolean | null; round: number | null };
    plannedManifest: CarrierReading & { count: number | null; source: string | null };
    memoryEvidence: { path: string | null; status: CarrierStatus };
    loadSeries: { path: string | null; status: CarrierStatus };
  };
  plannedFiles: number | NotEvaluated;
  terminalFiles: number | NotEvaluated;
  missingFiles: number | NotEvaluated;
  missingFileSample: string[];
  completeness: "complete" | "incomplete" | NotEvaluated;
  completenessSource: string | null;
  failures: {
    count: number | NotEvaluated;
    main: FailureRow[];
    derived: FailureRow[];
    unattributed: FailureRow[];
    staticCheck: unknown;
    notEvaluatedCheckers: unknown;
  };
  perFile: PerFileReading;
  segments: SegmentReading;
  current: { build: BuildReading; lock: LockReading; oom: OomReading; load: LoadReading };
}

export interface BuildOptions {
  root: string;
  topN?: number;
  nowMs?: number;
}

function pidAlive(pid: number | null): boolean | NotEvaluated {
  if (pid === null) return NOT_EVALUATED;
  // `/proc` existence is the LINUX direct reading. On another platform the question is not evaluated
  // (⛔ never "false", which would read as "the runner died").
  if (process.platform !== "linux") return NOT_EVALUATED;
  return fs.existsSync(`/proc/${pid}`);
}

/** Build the whole reading. Pure-ish: all inputs are files under `root` (plus the flock probe). */
export function buildSuiteEvidenceReport(opts: BuildOptions): SuiteEvidenceReport {
  const root = path.resolve(opts.root);
  const topN = opts.topN ?? 10;
  const nowMs = opts.nowMs ?? Date.now();
  const stateDir = path.join(root, QUAY_DIR);
  const stateFile = fullSuiteStatePath(root);

  const stateRead = readSuiteState(stateFile);
  const state = stateRead.parsed ? stateRead.value : null;
  const stateEvaluated = state !== null;

  const stateRunId = state ? asStr(state.runId) : null;
  const logRead = discoverSuiteLog(stateDir, stateRunId);
  // A log found but belonging to a DIFFERENT round is not this round's log: using its per-file lines
  // would mix two rounds (硬规则 4b). It still counts as a log when the round's runId is unknown.
  const logUsable = logRead.carrier.status === "present" && logRead.text !== null && logRead.runIdMatch !== false;
  const roundRecordFile = verificationRoundPath(root);
  const roundRead = readLatestRoundRecord(roundRecordFile, stateRunId ?? logRead.logRunId);
  const runId = stateRunId ?? logRead.logRunId;
  const roundUsable = roundRead.record !== null && roundRead.matched === true;

  const { verdict, reason: verdictReason } = deriveVerdict(state);

  const manifest = readPlannedManifest(stateDir, runId);
  const memoryPath = runId !== null ? path.join(stateDir, `suite-memory-evidence-${runId}.json`) : null;
  const loadPath = runId !== null ? path.join(stateDir, `suite-load-${runId}.jsonl`) : null;
  const memoryStatus: CarrierStatus =
    memoryPath === null ? "absent" : fs.existsSync(memoryPath) ? "present" : "absent";
  const loadStatus: CarrierStatus = loadPath === null ? "absent" : fs.existsSync(loadPath) ? "present" : "absent";

  // Per-file records: the suite log when it belongs to this round (live/kept rounds), otherwise the
  // durable round record (a landed round's log is pruned by fan-in). Never both, never a mix.
  let records: PerFileRecord[] = [];
  let perFileSource: PerFileReading["source"] = null;
  if (logUsable && logRead.text !== null) {
    records = parsePerFileLines(logRead.text);
    perFileSource = "suite-log";
  } else if (roundUsable && roundRead.record) {
    records = toPerFileRecords(roundRead.record.perFile);
    perFileSource = "verification-round";
  }
  const perFile = buildPerFileReading(records, topN, perFileSource !== null, perFileSource);

  // ── planned / terminal counts ─────────────────────────────────────────────────────────────────
  // Priority: the state's own terminal fields (written for an INCOMPLETE round) → the round record
  // (when it is THIS round's) → the planned manifest (written at round start) + the per-file records.
  // ⛔ Nothing is inferred from an absent key: a green round's state omits `plannedFiles` by contract,
  // so the round-record / manifest pair is the honest source there.
  const round = roundUsable ? roundRead.record : null;
  const statePlanned = state ? asNum(state.plannedFiles) : null;
  const stateTerminal = state ? asNum(state.terminalFiles) : null;
  const roundPlanned = round ? asNum(round.plannedFiles) : null;
  const roundTerminal = round ? asNum(round.terminalFiles) : null;
  const plannedFiles: number | NotEvaluated = statePlanned ?? roundPlanned ?? manifest.count ?? NOT_EVALUATED;
  const terminalFiles: number | NotEvaluated =
    stateTerminal ?? roundTerminal ?? (perFileSource !== null ? perFile.count : NOT_EVALUATED);
  const missingCountFromState = state ? asArray(state.missingFiles)?.length ?? null : null;
  let missingFiles: number | NotEvaluated = NOT_EVALUATED;
  if (missingCountFromState !== null) missingFiles = missingCountFromState;
  else if (typeof plannedFiles === "number" && typeof terminalFiles === "number") missingFiles = Math.max(0, plannedFiles - terminalFiles);
  const manifestFiles = manifest.files.length > 0 ? manifest.files : [];
  const perFileSet = new Set(records.map((r) => r.file));
  const missingFileSample =
    manifestFiles.length > 0 && perFileSource !== null
      ? manifestFiles.filter((f) => !perFileSet.has(f) && !perFileSet.has(f.replace(/^.*?quay-worktrees\/[^/]+\//, ""))).slice(0, 10)
      : [];
  let completeness: "complete" | "incomplete" | NotEvaluated = NOT_EVALUATED;
  let completenessSource: string | null = null;
  if (typeof state?.notEvaluated === "string" && state.notEvaluated.length > 0) {
    completeness = "incomplete";
    completenessSource = `full-suite-state.json notEvaluated=${state.notEvaluated}`;
  } else if (round && (asStr(round.completeness) === "complete" || asStr(round.completeness) === "incomplete")) {
    completeness = asStr(round.completeness) === "complete" ? "complete" : "incomplete";
    completenessSource = "verification-round";
  } else if (typeof plannedFiles === "number" && typeof terminalFiles === "number") {
    completeness = terminalFiles >= plannedFiles ? "complete" : "incomplete";
    completenessSource = statePlanned !== null ? "full-suite-state.json" : manifestFiles.length > 0 ? "planned-manifest+per-file" : "per-file records";
  }

  // ── failures ──────────────────────────────────────────────────────────────────────────────────
  // A green round's `failures` key is absent BY CONTRACT (the main set, derived and unattributed are
  // all empty) ⇒ count 0 is a MEASURED zero. A running round has no failure reading yet ⇒
  // NOT-EVALUATED. A red carries the segmented arrays.
  let failures: SuiteEvidenceReport["failures"];
  const rawState = asStr(state?.state);
  if (!stateEvaluated) {
    failures = { count: NOT_EVALUATED, main: [], derived: [], unattributed: [], staticCheck: NOT_EVALUATED, notEvaluatedCheckers: NOT_EVALUATED };
  } else if (rawState === "green") {
    const main = toFailureRows(state?.failures, null);
    const derived = toFailureRows(state?.derived, "cascade");
    const unattributed = toFailureRows(state?.unattributed, null);
    failures = {
      count: main.length + derived.length + unattributed.length,
      main,
      derived,
      unattributed,
      staticCheck: state?.staticCheck ?? NOT_EVALUATED,
      notEvaluatedCheckers: state?.notEvaluatedCheckers ?? [],
    };
  } else if (rawState === "red") {
    const main = toFailureRows(state?.failures, null);
    const derived = toFailureRows(state?.derived, "cascade");
    const unattributed = toFailureRows(state?.unattributed, null);
    failures = {
      count: main.length + derived.length + unattributed.length,
      main,
      derived,
      unattributed,
      staticCheck: state?.staticCheck ?? NOT_EVALUATED,
      notEvaluatedCheckers: state?.notEvaluatedCheckers ?? [],
    };
  } else {
    failures = { count: NOT_EVALUATED, main: [], derived: [], unattributed: [], staticCheck: NOT_EVALUATED, notEvaluatedCheckers: NOT_EVALUATED };
  }

  // ── duration ─────────────────────────────────────────────────────────────────────────────────
  const startedAt = state ? normalizeTimestamp(state.startedAt) : null;
  const finishedAt = state ? normalizeTimestamp(state.finishedAt) : null;
  const stateDuration = state ? asNum(state.durationMs) : null;
  let durationMs: number | NotEvaluated = stateDuration ?? NOT_EVALUATED;
  if (durationMs === NOT_EVALUATED && startedAt !== null && finishedAt !== null) {
    durationMs = Math.max(0, Date.parse(finishedAt) - Date.parse(startedAt));
  }
  const elapsedMs: number | NotEvaluated =
    startedAt === null ? NOT_EVALUATED : Math.max(0, (finishedAt !== null ? Date.parse(finishedAt) : nowMs) - Date.parse(startedAt));

  const pid = state ? asNum(state.pid) : null;
  // The OOM reading: memory evidence (runId-specific) → the state's own field → the round record
  // (only when it is THIS round's). Absent all three ⇒ NOT-EVALUATED.
  const oom = readOomReading(stateDir, runId, state);
  const oomFinal: OomReading =
    oom.status === "ok"
      ? oom
      : round && ("oomKill" in round || "telemetry" in round)
        ? {
            status: "ok",
            source: "verification-round",
            oomKill: oomFromValue(round.oomKill),
            telemetry: asStr(round.telemetry) ?? NOT_EVALUATED,
            peakBytes: asNum(round.mem_peak_mb) !== null ? (asNum(round.mem_peak_mb) as number) * 1024 * 1024 : NOT_EVALUATED,
            oom: oom.oom,
            memoryMaxBytes: oom.memoryMaxBytes,
          }
        : oom;

  const segments: SegmentReading = round
    ? {
        status: "ok",
        source: "verification-round",
        staticMs: phaseWall(round, "static"),
        mainMs: asNum(round.main_phase_ms) ?? NOT_EVALUATED,
        serialMs: asNum(round.serial_phase_ms) ?? NOT_EVALUATED,
        lowconcMs: asNum(round.lowconc_phase_ms) ?? NOT_EVALUATED,
        cpuTimeS: asNum(round.cpu_time_s) ?? NOT_EVALUATED,
        effectiveParallelism: asNum(round.effective_parallelism) ?? NOT_EVALUATED,
      }
    : { status: NOT_EVALUATED, source: null, staticMs: NOT_EVALUATED, mainMs: NOT_EVALUATED, serialMs: NOT_EVALUATED, lowconcMs: NOT_EVALUATED, cpuTimeS: NOT_EVALUATED, effectiveParallelism: NOT_EVALUATED };

  // `evaluated` = the round can actually be described: the state carrier parsed AND at least one
  // per-round carrier for THIS round is readable (the suite log, or — after fan-in prunes a landed
  // round's log — the durable verification-round record). A missing round is never shaped like green.
  const evaluated = stateEvaluated && (logUsable || roundUsable);
  const evaluatedReason = evaluated
    ? null
    : !stateEvaluated
      ? `state carrier ${stateRead.carrier.status === "absent" ? "missing" : "unreadable"}: ${stateFile}${stateRead.carrier.error ? ` (${stateRead.carrier.error})` : ""}`
      : `no suite log and no matching verification-round record for runId=${runId ?? "<unknown>"} under ${stateDir}` +
        `${logRead.carrier.error ? ` (log: ${logRead.carrier.error})` : ""}`;
  // An UNEVALUATED report must never expose a green/red verdict — the raw state stays visible in
  // `state`, but the judgment is not claimable when the round could not be described.
  const finalVerdict: Verdict = evaluated ? verdict : NOT_EVALUATED;
  const finalVerdictReason = evaluated ? verdictReason : `${verdictReason} — ⛔ not evaluable: ${evaluatedReason}`;

  return {
    evaluated,
    evaluatedReason,
    verdict: finalVerdict,
    verdictReason: finalVerdictReason,
    state: stateEvaluated ? rawState ?? NOT_EVALUATED : NOT_EVALUATED,
    stateReason: state ? asStr(state.reason) ?? NOT_EVALUATED : NOT_EVALUATED,
    runId: runId ?? NOT_EVALUATED,
    runner: state ? asStr(state.runner) ?? NOT_EVALUATED : NOT_EVALUATED,
    scope: state ? asStr(state.scope) ?? NOT_EVALUATED : NOT_EVALUATED,
    laneCount: state ? asNum(state.laneCount) ?? NOT_EVALUATED : NOT_EVALUATED,
    pid: pid ?? NOT_EVALUATED,
    pidAlive: pidAlive(pid),
    verifiedCommit: state ? asStr(state.verifiedCommit) ?? NOT_EVALUATED : NOT_EVALUATED,
    treeDirty: state && typeof state.treeDirty === "boolean" ? state.treeDirty : NOT_EVALUATED,
    duration: { startedAt, finishedAt, durationMs, elapsedMs },
    source: {
      root,
      stateFile: stateRead.carrier,
      suiteLog: {
        ...logRead.carrier,
        logRunId: logRead.logRunId,
        runIdMatch: logRead.runIdMatch,
        usedForThisRound: logUsable,
        truncated: logRead.truncated,
        candidates: logRead.candidates.slice(0, 5),
      },
      plannedManifest: { ...manifest.carrier, count: manifest.count, source: manifest.source },
      roundRecord: {
        ...roundRead.carrier,
        matched: roundRead.matched,
        round: round ? asNum(round.round) : null,
      },
      memoryEvidence: { path: memoryPath, status: memoryStatus },
      loadSeries: { path: loadPath, status: loadStatus },
    },
    plannedFiles,
    terminalFiles,
    missingFiles,
    missingFileSample,
    completeness,
    completenessSource,
    failures,
    perFile,
    segments,
    current: {
      build: readBuildReading(root),
      lock: readLockReading(root),
      oom: oomFinal,
      load: readLoadReading(stateDir, runId),
    },
  };
}

// ── human summary ───────────────────────────────────────────────────────────────────────────────
function fmtNum(v: number | NotEvaluated | null): string {
  return v === null || v === NOT_EVALUATED ? NOT_EVALUATED : String(v);
}
function fmtMs(v: MaybeNum): string {
  if (v === NOT_EVALUATED) return NOT_EVALUATED;
  if (v < 1000) return `${Math.round(v)}ms`;
  if (v < 60_000) return `${(v / 1000).toFixed(1)}s`;
  const m = Math.floor(v / 60_000);
  const s = Math.round((v % 60_000) / 1000);
  return `${m}m${s}s`;
}
function fmtDist(d: Dist): string {
  if (d.n === 0) return `n=0 ${NOT_EVALUATED}`;
  return `n=${d.n} min=${fmtMs(d.min)} median=${fmtMs(d.median)} p90=${fmtMs(d.p90)} max=${fmtMs(d.max)}`;
}

export function renderReport(r: SuiteEvidenceReport): string {
  const L: string[] = [];
  L.push(`suite evidence — ${r.source.root}`);
  L.push(`verdict: ${r.verdict}   (${r.verdictReason})`);
  L.push(`state: ${r.state}${r.stateReason !== NOT_EVALUATED ? ` reason=${r.stateReason}` : ""}   runId: ${r.runId}`);
  L.push(
    `  runner=${r.runner} scope=${r.scope} laneCount=${fmtNum(r.laneCount)} pid=${fmtNum(r.pid)}` +
      `${r.pidAlive === NOT_EVALUATED ? "" : ` (${r.pidAlive ? "alive" : "NOT alive"})`}` +
      ` started=${r.duration.startedAt ?? NOT_EVALUATED} finished=${r.duration.finishedAt ?? NOT_EVALUATED}` +
      ` duration=${fmtMs(r.duration.durationMs)} elapsed=${fmtMs(r.duration.elapsedMs)}`,
  );
  if (!r.evaluated) L.push(`⛔ NOT EVALUATED — ${r.evaluatedReason}`);
  L.push("carriers:");
  L.push(`  state    ${r.source.stateFile.status.padEnd(10)} ${r.source.stateFile.path ?? "-"}`);
  L.push(
    `  log      ${r.source.suiteLog.status.padEnd(10)} ${r.source.suiteLog.path ?? "-"}` +
      `  runIdMatch=${r.source.suiteLog.runIdMatch === null ? NOT_EVALUATED : String(r.source.suiteLog.runIdMatch)}` +
      `${r.source.suiteLog.usedForThisRound ? "" : " (NOT this round — not used)"}` +
      `${r.source.suiteLog.truncated ? " (TAIL ONLY)" : ""}`,
  );
  L.push(
    `  round    ${r.source.roundRecord.status.padEnd(10)} ${r.source.roundRecord.path ?? "-"}` +
      `  matched=${r.source.roundRecord.matched === null ? NOT_EVALUATED : String(r.source.roundRecord.matched)}` +
      ` round=${fmtNum(r.source.roundRecord.round)}`,
  );
  L.push(
    `  manifest ${r.source.plannedManifest.status.padEnd(10)} ${r.source.plannedManifest.path ?? "-"}` +
      `  count=${fmtNum(r.source.plannedManifest.count)}`,
  );
  L.push(`  memory   ${r.source.memoryEvidence.status.padEnd(10)} ${r.source.memoryEvidence.path ?? "-"}`);
  L.push(`  load     ${r.source.loadSeries.status.padEnd(10)} ${r.source.loadSeries.path ?? "-"}`);
  L.push("");
  L.push(
    `segments: static=${fmtMs(r.segments.staticMs)} serial=${fmtMs(r.segments.serialMs)}` +
      ` lowconc=${fmtMs(r.segments.lowconcMs)} main=${fmtMs(r.segments.mainMs)}` +
      `  cpu=${fmtNum(r.segments.cpuTimeS)}s parallelism=${fmtNum(r.segments.effectiveParallelism)}`,
  );
  L.push(
    `completeness: ${r.completeness}  planned=${fmtNum(r.plannedFiles)} terminal=${fmtNum(r.terminalFiles)}` +
      ` missing=${fmtNum(r.missingFiles)}${r.completenessSource ? `  (${r.completenessSource})` : ""}`,
  );
  if (r.missingFileSample.length > 0) L.push(`  sample missing: ${r.missingFileSample.join(", ")}`);
  L.push("");
  if (r.failures.count === NOT_EVALUATED) {
    L.push(`failures: ${NOT_EVALUATED}`);
  } else if (r.failures.count === 0) {
    L.push("failures: 0");
  } else {
    L.push(`failures: ${r.failures.count}  (main ${r.failures.main.length} / derived ${r.failures.derived.length} / unattributed ${r.failures.unattributed.length})`);
    for (const f of [...r.failures.main, ...r.failures.derived, ...r.failures.unattributed].slice(0, 20)) {
      L.push(`  ${f.file ?? "<no file>"}: ${f.line}${f.staticCheck ? "  [static-check]" : ""}${f.derived ? `  [${f.derived}]` : ""}`);
    }
  }
  L.push("");
  L.push(
    `per-file (${r.perFile.logReadable ? `${r.perFile.count} records, ${r.perFile.passed} passed / ${r.perFile.failed} failed; source=${r.perFile.source}` : NOT_EVALUATED})`,
  );
  L.push(`  wall  ${fmtDist(r.perFile.wall.dist)}`);
  for (const t of r.perFile.wall.top) L.push(`    ${fmtMs(t.durationMs).padStart(8)}  ${t.passed ? "ok  " : "FAIL"}  ${t.file}`);
  L.push(
    `  cpu   ${fmtDist(r.perFile.cpu.dist)}` +
      `  (no cpu_ms on ${r.perFile.cpu.notEvaluatedFiles} file(s) — ${NOT_EVALUATED}, not 0)`,
  );
  for (const t of r.perFile.cpu.top) L.push(`    ${fmtMs(t.cpuMs).padStart(8)}  ${t.file}`);
  L.push("");
  L.push("current:");
  L.push(
    `  build ${r.current.build.status}` +
      `${r.current.build.missing.length > 0 ? ` missing=[${r.current.build.missing.join(",")}]` : ""}` +
      `${r.current.build.stale.length > 0 ? ` stale=[${r.current.build.stale.join(",")}]` : ""}`,
  );
  L.push(`  lock  ${fmtNum(r.current.lock.held)}/${fmtNum(r.current.lock.slots)} slot(s) held`);
  L.push(
    `  oom   oomKill=${fmtNum(r.current.oom.oomKill as number | NotEvaluated)} oom=${fmtNum(r.current.oom.oom as number | NotEvaluated)}` +
      ` peak=${fmtNum(r.current.oom.peakBytes)}B limit=${fmtNum(r.current.oom.memoryMaxBytes)}B` +
      `${r.current.oom.source ? `  (${r.current.oom.source})` : ""}`,
  );
  if (r.current.load.last) {
    const l = r.current.load.last;
    L.push(
      `  load  loadavg=${fmtNum(l.loadavg)} runq=${fmtNum(l.runq)} cpu_stall=${fmtNum(l.cpu_stall)}` +
        ` mem_avail=${fmtNum(l.mem_avail)}MB  samples=${fmtNum(r.current.load.samples)}`,
    );
  } else {
    L.push(`  load  ${NOT_EVALUATED}`);
  }
  return L.join("\n");
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────
const USAGE = `suite-evidence-report.ts — one read-only diagnostic reading of the latest full-suite round.

Usage:
  node --experimental-strip-types plugin/scripts/suite-evidence-report.ts [--root <workspace>] [--json] [--top <N>] [--help]

  --root <dir>   workspace root (default: cwd); reads <dir>/.quay/* carriers
  --json         print the machine-readable reading
  --top <N>      top-N slowest files by wall-clock and by CPU (default 10)
  --help, -h     this help

Exit codes:
  0  evaluated   — state carrier + suite log both read
  3  NOT EVALUATED — state missing/corrupt, or no readable suite log for the round
  2  usage error`;

function fail(message: string): number {
  process.stderr.write(`suite-evidence-report: ${message}\n${USAGE}\n`);
  return 2;
}

export function main(argv: string[]): number {
  if (argv.includes("--help") || argv.includes("-h")) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const known = new Set(["--root", "--json", "--top"]);
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!known.has(a)) return fail(`unknown argument '${a}'`);
    if (a === "--root" || a === "--top") {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith("--")) return fail(`missing value for ${a}`);
      i++;
    }
  }
  const root = path.resolve(flagValue(argv, "--root") ?? process.cwd());
  const topRaw = flagValue(argv, "--top");
  let topN = 10;
  if (topRaw !== undefined) {
    const n = Number(topRaw);
    if (!Number.isInteger(n) || n < 1) return fail(`invalid --top '${topRaw}' (must be a positive integer)`);
    topN = n;
  }
  const report = buildSuiteEvidenceReport({ root, topN });
  process.stdout.write(`${argv.includes("--json") ? JSON.stringify(report, null, 2) : renderReport(report)}\n`);
  return report.evaluated ? 0 : 3;
}

if (isDirectEntry(import.meta, undefined, "suite-evidence-report")) process.exit(main(process.argv.slice(2)));
