#!/usr/bin/env node
// suite-scheduler.ts — the unified suite scheduler (gap-suite-dynamic-waterline-scheduler; the
// waterline semantics REDEFINED as a RELIABILITY cap by gap-suite-scheduler-reliability-cap-not-speed).
//
// Replaces the static phase-splitting (static → serial → lowconc → main, + PHASE_OVERLAP) with ONE
// event-driven loop: every test file keeps its group
// (serial / lowconc / main), each group has its own concurrency budget (host-derived, reused from
// the existing formulas), and the scheduler dispatches greedily per group under ONE TOTAL CAP.
//
// THE WATERLINE (redefined as a RELIABILITY cap, NOT a speed optimization — 水位语义):
//   - At any instant, the TOTAL concurrency across ALL THREE groups (serial + lowconc + main) must
//     not exceed the MINIMUM budget among the groups that currently have ≥1 file running
//     (currentCap). A group that is not running imposes no cap.
//   - This is a MIN-LOCK OVER THE ACTIVE GROUPS (人 2026-09-04 ruling). The goal is RELIABILITY —
//     never run more files than the lowest concurrency tier that is currently loaded can tolerate.
//     The OLD semantic — "main uses the remaining capacity (main_budget − active_serial −
//     active_lowconc)" — let main balloon to its large budget alongside serial/lowconc and saturate
//     every core (round #985: 92% of wall time pinned at 28–29 concurrent), starving the B-class
//     waiting probes (loadavg 22–26 / cpu_stall 37–62%). SPEED WAS NEVER A VALID AC for this
//     mechanism (人 2026-09-04).
//   - HISTORICAL NOTE: the original gap-suite-dynamic-waterline-scheduler chose "main uses
//     remaining" over a min lock on the strength of a ONE-OFF simulation (706s vs 515s). That
//     comparison was NEVER validated against a real full-suite round (its AC4/AC5 sat unchecked,
//     marked 待外部) and is hereby OVERRULED — it must not be cited as a design basis again.
//
// A STATIC global min lock (cap EVERYTHING at min(S,L,M) even when only main is active) is NOT this
// semantic: currentCap locks only over the groups that are CURRENTLY active, so once serial/lowconc
// drain to zero, main recovers its FULL budget (no permanent slow-down from a tier that has already
// finished — the AC3 regression).
//
// This module is TWO layers:
//   1. PURE scheduling core (currentCap / nextDispatch / simulateSchedule) — no process spawning,
//      unit-tested by plugin/test/suite-scheduler.test.mjs for the reliability-cap invariant
//      (total ≤ min active budget at every event), the low-tier-drain → main-recovers regression,
//      and pass/fail-neutrality.
//   2. The execution entry (runScheduler + CLI) — runs each dispatched file through node:test's
//      run({files:[file], isolation:"process"}) with dropRawDiagnostics→spec→stdout (the outer
//      runner's 判绿 markers) and emits the SAME per-file/group markers the downstream accounting
//      reads (`__PERFILE__` / `__GROUP__` / `__OVERHEAD__ <phase>_ms`).
//
// Pass/fail-neutral (AC3): the scheduler changes SCHEDULING ONLY — every input file is run exactly
// once, the same assertions execute, and the exit code is non-zero iff ≥1 file failed/cancelled
// (node:test's own per-file summary tally, accumulated). A scheduling bug can never DROP a test.
//
// Usage (RAW file paths on stdin, one per line — classification + LPT now live IN this module,
// gap-suite-classification-lpt-scheduler-ts-ization; test.sh no longer pre-classifies or pre-LPTs):
//   printf '%s\n' <file>... \
//     | node --experimental-strip-types suite-scheduler.ts \
//         --root <repo> --main-root <main-checkout> \
//         --serial-concurrency <S> --lowconc-concurrency <L> --main-concurrency <M> \
//         [--groups <product,engine,serial,lowconc>] [--rounds <N>] [--test-name-pattern=<pat> ...]
//
// The INPUT CONTRACT is now the raw deduped file list (build_deduped_files' realpaths). This module:
//   1. CLASSIFIES each file (classifyFile from runner-grouping.ts — product+engine → main, serial →
//      serial, lowconc → lowconc), then applies the optional --groups filter (default = all four).
//   2. LPT-ORDERS each group (suite-lpt-order.ts loadDurationAverages + orderByLpt, off
//      --main-root/.quay/verification-round.jsonl — the EXISTING carrier, no new measurer). LPT is
//      scheduling-only (every file emitted exactly once) and FAIL-OPEN (no history ⇒ unchanged);
//      QUAY_TEST_LPT_ORDER=0 is the one-key rollback.
//   3. SCHEDULES via the reliability cap (runScheduler below).
//
// The only forwarded node --test flag is --test-name-pattern[=X] (mapped to run()'s testNamePatterns,
// the same parse as suite-lpt-runner.mjs); any --test-concurrency[=N] flag is STRIPPED (the scheduler
// owns concurrency — one source, no drift).

import { run } from "node:test";
import { spec } from "node:test/reporters";
import path from "node:path";
import fs from "node:fs";
import { spawn, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { isDirectEntry, parseArgs as baseParseArgs } from "./gate-script-base.ts";
import { sha256OfString } from "./sha256.ts";
import { classifyFile, type DeclaredGroup } from "./runner-grouping.ts";
import { loadDurationAverages, orderByLpt, loadBaselineDurations, type LptReport } from "./suite-lpt-order.ts";
import { dropRawDiagnostics, readPerFileCpuMs, readPerFileMemPeakKb, perFileFailureToken, perFileFailureLine } from "./measure-suite-reporter.mjs";
// gap-suite-parallel-shard-binding — the shard PLAN reads the same rolling carrier the LPT order
// reads; spell it through the canonical module rather than a fourth inline derivation (the
// quay-state-paths ④ ratchet is downward-only and a new inline `path.join(root, ".quay", …)` reds it).
import { verificationRoundPath } from "./quay-state-paths.ts";

export type SuiteGroup = "serial" | "lowconc" | "main";
export const SUITE_GROUPS: SuiteGroup[] = ["serial", "lowconc", "main"];

/** The per-group concurrency budgets. The TOTAL across all three groups is capped at the MINIMUM
 *  budget among the groups that currently have ≥1 file running (see currentCap). */
export interface SchedulerBudgets {
  serial: number;
  lowconc: number;
  main: number;
}

/** The currently-running file count per group. */
export interface ActiveCounts {
  serial: number;
  lowconc: number;
  main: number;
}

export interface GroupQueues {
  serial: string[];
  lowconc: string[];
  main: string[];
}

/** THE reliability cap: the MINIMUM budget among the groups that currently have ≥1 file running
 *  (active[g] > 0). A group with active[g] === 0 imposes NO cap (it does not participate in the
 *  min). When NOTHING is running the cap is +∞ (no total limit — the per-group budgets decide who
 *  starts first). This is a min-lock OVER THE ACTIVE GROUPS (人 2026-09-04), NOT the old
 *  "main uses the remaining capacity" — the three-group total must stay ≤ this cap at every instant. */
export function currentCap(budgets: SchedulerBudgets, active: ActiveCounts): number {
  let cap = Infinity;
  if (active.serial > 0 && budgets.serial < cap) cap = budgets.serial;
  if (active.lowconc > 0 && budgets.lowconc < cap) cap = budgets.lowconc;
  if (active.main > 0 && budgets.main < cap) cap = budgets.main;
  return cap;
}

/** Start queued files under the reliability cap, in serial → lowconc → main priority order.
 *  A FIXED-POINT loop: before starting any file it recomputes currentCap from the would-be active
 *  state (active with that group +1) and refuses the start if the resulting TOTAL concurrency
 *  (serial+lowconc+main) would exceed that cap. The serial→lowconc→main TRY order is preserved (the
 *  low tiers are attempted first, keeping the "low tier starts first / judged red at the boundary"
 *  property). MUTATES queues (shift) and active (increment); returns the started {file, group} pairs. */
export function nextDispatch(
  budgets: SchedulerBudgets,
  queues: GroupQueues,
  active: ActiveCounts,
): Array<{ file: string; group: SuiteGroup }> {
  const started: Array<{ file: string; group: SuiteGroup }> = [];
  const order: SuiteGroup[] = ["serial", "lowconc", "main"];
  for (;;) {
    let startedOne = false;
    for (const g of order) {
      if (active[g] >= budgets[g] || queues[g].length === 0) continue;
      // Would-be state AFTER starting one more file in this group — the invariant must hold at the
      // post-start instant (total ≤ min budget of the groups that are then active), because a low
      // tier becoming active can LOWER the cap below the pre-start total (hard rule: cap at any instant).
      const after: ActiveCounts = { serial: active.serial, lowconc: active.lowconc, main: active.main };
      after[g]++;
      if (after.serial + after.lowconc + after.main > currentCap(budgets, after)) continue;
      started.push({ file: queues[g].shift() as string, group: g });
      active[g]++;
      startedOne = true;
      break; // re-run the fixed-point loop from the updated active state
    }
    if (!startedOne) break;
  }
  return started;
}

export interface SimEvent {
  file: string;
  group: SuiteGroup;
  start: number;
  end: number;
}

export interface SimulationResult {
  makespan: number;
  /** Completion events in time order (every file exactly once — pass/fail-neutral by construction). */
  events: SimEvent[];
  /** Per-completion snapshots of the total concurrency and the reliability cap, in time order —
   *  the AC2 invariant (total ≤ cap at every event). cap is +∞ when nothing is running. */
  trace: Array<{ total: number; cap: number }>;
}

/** A deterministic event-driven simulation of the dispatch loop given per-file durations — the SAME
 *  nextDispatch loop the real runner executes, so the test can prove the reliability-cap invariant
 *  (total ≤ min active budget at every event) and pass/fail-neutrality WITHOUT spawning processes.
 *  Durations are wall units (any scale); a file with no recorded duration is treated as 0. */
export function simulateSchedule(
  budgets: SchedulerBudgets,
  groups: GroupQueues,
  durations: Map<string, number>,
): SimulationResult {
  const queues: GroupQueues = { serial: [...groups.serial], lowconc: [...groups.lowconc], main: [...groups.main] };
  const active: ActiveCounts = { serial: 0, lowconc: 0, main: 0 };
  const running = new Map<string, { group: SuiteGroup; end: number }>();
  const events: SimEvent[] = [];
  const trace: Array<{ total: number; cap: number }> = [];
  let t = 0;

  for (;;) {
    const started = nextDispatch(budgets, queues, active);
    for (const s of started) running.set(s.file, { group: s.group, end: t + (durations.get(s.file) ?? 0) });
    if (running.size === 0) break;
    // Advance to the earliest completion (event-driven — "推进到最早完成").
    let earliest = "";
    let earliestEnd = Infinity;
    for (const [file, ev] of running) {
      if (ev.end < earliestEnd) {
        earliest = file;
        earliestEnd = ev.end;
      }
    }
    t = earliestEnd;
    const ev = running.get(earliest)!;
    running.delete(earliest);
    active[ev.group]--;
    events.push({ file: earliest, group: ev.group, start: t - (durations.get(earliest) ?? 0), end: t });
    trace.push({ total: active.serial + active.lowconc + active.main, cap: currentCap(budgets, active) });
  }
  return { makespan: t, events, trace };
}

// ── classification + LPT layer (gap-suite-classification-lpt-scheduler-ts-ization) ────────────────
// The scheduler's input is now the RAW deduped file list. This layer classifies each file into its
// suite bucket (product+engine → main, serial → serial, lowconc → lowconc), applies the optional
// --groups filter, and LPT-orders each bucket off the EXISTING verification-round carrier. The
// classification semantics are byte-identical to runner-grouping-metadata.mjs (the metadata modes'
// single-pass classifier) — classifyFile here is that same groupOf + binary-detect + fail-closed.

/** Map a declared test group to its three-bucket suite group (product/engine collapse to main). */
export function toSuiteGroup(g: DeclaredGroup): SuiteGroup {
  if (g === "serial") return "serial";
  if (g === "lowconc") return "lowconc";
  return "main";
}

/** Parse a `--groups` csv (product,engine,serial,lowconc) into the set of suite buckets it selects.
 *  product/engine → main; an unrecognized token matches nothing (a bogus --group selects no files —
 *  the same "no test files matched" behavior as the old select_files over an unknown group). */
export function groupsArgToSuiteGroups(csv: string): Set<SuiteGroup> {
  const set = new Set<SuiteGroup>();
  for (const tok of csv.split(",")) {
    const t = tok.trim();
    if (t === "serial") set.add("serial");
    else if (t === "lowconc") set.add("lowconc");
    else if (t === "product" || t === "engine") set.add("main");
  }
  return set;
}

export interface ClassifyOptions {
  /** The LPT carrier root (the MAIN checkout — where .quay/verification-round.jsonl lives) and the
   *  key-normalization root for orderByLpt. ⛔ NOT the root the SELECTED file list lives under: in
   *  production that list is the tested checkout's absolute paths (a task worktree), while `root` is
   *  the MAIN checkout — see `filesRoot`. */
  root: string;
  /** The checkout the SELECTED file list is spelled against (`--root`; the tested worktree). Defaults
   *  to `root`. Declared separately because the two differ in production: the suite runs in a task
   *  worktree while the LPT/memory carriers live in the main checkout. Used ONLY to normalize the
   *  absolute selected paths into the repo-relative spelling the runner's heavy set uses. */
  filesRoot?: string;
  rounds: number;
  lptEnabled: boolean;
  /** Optional `--groups` csv; undefined = all four groups (product,engine,serial,lowconc). */
  groups?: string;
  /** Committed last-resort duration table, consulted ONLY when the live rolling carrier is empty
   *  (a fresh CI checkout has no .quay/verification-round.jsonl — see suite-lpt-order.ts header). */
  baseline?: string;
  /** Receives the LPT provenance + whether the MAIN order actually changed, so the caller can put a
   *  real reading in the log instead of inferring "reordered" from a well-formed output (硬规则 3b). */
  onReport?: (r: LptReport) => void;
  /** The DECLARED heavy set (gap-suite-heavy-files-and-phase-concurrency-under-16g-…): files whose
   *  MEASURED high-water exceeds the project-declared threshold. They are pulled OUT of the three
   *  scheduled buckets (they still run, exactly once, in the heavy tail) — see `onHeavy`. */
  heavyFiles?: ReadonlySet<string>;
  /** Receives the heavy files actually partitioned out of the SELECTED set. ⛔ A callback rather than
   *  a fourth field on `GroupQueues`: the three-group shape IS the reliability-cap core's type, and
   *  widening it would put the heavy tail inside `currentCap`'s min-lock (a heavy file would then
   *  throttle the whole body to the heavy bound — the opposite of a memory bound). */
  onHeavy?: (files: string[]) => void;
}

/** Normalize a file key for set membership. The SAME file reaches this function under TWO spellings
 *  in production, and they must meet:
 *
 *    - the SELECTED file list is `test.sh --list-files`'s output — ABSOLUTE paths
 *      (`/…/<checkout>/plugin/test/x.test.mjs`);
 *    - the DECLARED heavy set is computed by `full-suite-runner.ts` from the round record's
 *      `perFile[].file`, which is REPO-RELATIVE (`plugin/test/x.test.mjs`).
 *
 *  ⛔ 2026-10-16 (measured, this task): with only the `./` strip below, those two never met, so
 *  `classifyAndOrder` partitioned **0** heavy files in EVERY production round while its unit test
 *  (which feeds absolute paths on BOTH sides) stayed green — the fixture-only shape of CLAUDE.md
 *  硬规则 4 推论三. The heavy tail therefore never ran: `scheduler: heavy=0≤1` was printed in every
 *  measured round even where the runner reported `5/1005 planned file(s) exceed it`.
 *
 *  ⇒ Absolute keys are resolved RELATIVE TO `root` (the checkout the suite is running in), which is
 *  the spelling the runner's heavy set already uses. A path outside `root` (or a non-absolute key)
 *  keeps its literal spelling — normalization must never merge two DIFFERENT files. */
export function normFileKey(p: string, root?: string): string {
  const stripped = p.startsWith("./") ? p.slice(2) : p;
  if (root === undefined || root === "" || !path.isAbsolute(stripped)) return stripped;
  const rel = path.relative(root, stripped);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel) ? rel : stripped;
}

/** classify + filter + LPT-order the raw file list into the three per-bucket queues. Scheduling-only:
 *  every retained file appears in exactly one bucket exactly once — a bug here can drop a file only by
 *  the explicit --groups filter (which is the SELECTION, not a scheduling accident). LPT FAIL-OPEN: an
 *  absent/unreadable carrier yields an empty average map and orderByLpt returns the input unchanged —
 *  in which case `onReport` says provenance=none and mainReordered=false, so the caller never mistakes
 *  "no carrier" for "reordered" (the identity list has the same line count either way). */
export function classifyAndOrder(files: string[], opts: ClassifyOptions): GroupQueues {
  const queues: GroupQueues = { serial: [], lowconc: [], main: [] };
  const include = opts.groups ? groupsArgToSuiteGroups(opts.groups) : undefined;
  for (const f of files) {
    const sg = toSuiteGroup(classifyFile(f));
    if (include && !include.has(sg)) continue;
    queues[sg].push(f);
  }
  // Partition the DECLARED heavy files out of the selected set (AFTER the --groups filter, so a
  // filtered run cannot have a heavy file escape the selection). ⛔ They are MOVED, never duplicated:
  // every file still runs exactly once per round — only its bucket changes.
  const heavy: string[] = [];
  if (opts.heavyFiles && opts.heavyFiles.size > 0) {
    const heavyKeys = new Set<string>();
    // ⛔ normalize against the SELECTED list's own root (`filesRoot`), NOT the LPT carrier root:
    // in production the list is the tested worktree's absolute paths while `root` is the main
    // checkout, so anchoring on `root` leaves every absolute key unmatched (measured 2026-10-16).
    const keyRoot = opts.filesRoot ?? opts.root;
    for (const k of opts.heavyFiles) heavyKeys.add(normFileKey(k, keyRoot));
    for (const g of SUITE_GROUPS) {
      queues[g] = queues[g].filter((f) => {
        if (!heavyKeys.has(normFileKey(f, keyRoot))) return true;
        heavy.push(f);
        return false;
      });
    }
  }
  opts.onHeavy?.(heavy);
  if (!opts.lptEnabled) {
    opts.onReport?.({ provenance: "disabled", entries: 0, files: files.length, mainReordered: false });
    return queues;
  }
  let avg = loadDurationAverages(path.join(opts.root, ".quay", "verification-round.jsonl"), opts.root, opts.rounds);
  let provenance: LptReport["provenance"] = avg.size > 0 ? "rolling-carrier" : "none";
  if (avg.size === 0 && opts.baseline) {
    const base = loadBaselineDurations(opts.baseline);
    if (base.size > 0) {
      avg = base;
      provenance = "committed-baseline";
    }
  }
  const mainBefore = [...queues.main];
  queues.serial = orderByLpt(queues.serial, avg, opts.root);
  queues.lowconc = orderByLpt(queues.lowconc, avg, opts.root);
  queues.main = orderByLpt(queues.main, avg, opts.root);
  opts.onReport?.({
    provenance,
    entries: avg.size,
    files: files.length,
    mainReordered: queues.main.some((f, i) => f !== mainBefore[i]),
  });
  return queues;
}

// ── execution layer ──────────────────────────────────────────────────────────────────────────────

interface GroupStats {
  durs: number[];
  failed: number;
  startMs: number | null;
  endMs: number | null;
}

export interface RunResult {
  failed: number;
  /** files that finished with a non-zero exit (or a signal) — the pass/fail-neutral aggregate. */
  failedFiles: string[];
  /** EVERY dispatched file with its verdict, in dispatch order — the shard certificate's result
   *  payload (gap-suite-parallel-shard-binding). `failedFiles` alone cannot prove the result covers
   *  the shard's DECLARED selection; this list can. */
  perFile: Array<{ file: string; passed: boolean }>;
}

// The raw-diagnostic filter (`dropRawDiagnostics`) is IMPORTED from measure-suite-reporter.mjs —
// the same exported function suite-lpt-runner.mjs wires, never a private copy. The two files used
// to carry byte-identical bodies (semantic-dedup-scan finding `suite-lpt-drop-diagnostics`, runId
// `semantic-dedup-scan-1792405443214`, kind `byte-identical-body`, verdict `real-duplication`,
// requested action `extract`); the shared body now lives in the module both already import.

/**
 * Run the suite through the event-driven scheduler. Each dispatched file runs through node:test's
 * `run({files:[file], isolation:"process"})` (the SAME in-process runner suite-lpt-runner.mjs uses)
 * with `dropRawDiagnostics → spec → stdout` composed (spec: the outer runner's 判绿 markers, raw
 * diagnostics dropped) and the per-file verdict read from the ROOT test:summary counts (single
 * source, no driftable exit-code counter). Emits:
 *   __PERFILE__ duration_ms=<d> <path> passed=<bool> end_ms=<epoch> [cpu_ms=] [mem_peak_kb=]   per file (the LPT input carrier)
 *   __GROUP__ concurrency=<budget> files=<n> sum_ms=<sum> floor_ms=<floor> capped=<m>   per group close
 *   __OVERHEAD__ <serial|lowconc|main>_phase_ms=<n>   per group wall  (the AC4/AC5 cost carriers)
 *   __OVERHEAD__ scheduler_ms=<n>                     total wall
 * Returns the failed-file count (exit code = failed>0 ? 1 : 0 — the SAME tally semantics as
 * suite-lpt-runner.mjs's failed+cancelled). The scheduler is ALWAYS a top-level CLI (test.sh's
 * child, never under `node --test`), so `run()`'s isolation children never inherit
 * NODE_TEST_CONTEXT (a nested marker that would make them skip their files and report green).
 */
export function runScheduler(opts: {
  budgets: SchedulerBudgets;
  groups: GroupQueues;
  testNamePatterns: string[];
  /** The DECLARED heavy tail (gap-suite-heavy-files-and-phase-concurrency-under-16g-…): files whose
   *  measured high-water exceeds the project-declared threshold, plus the declared co-run BOUND.
   *  Absent ⇒ no heavy tail (the mechanism is OFF — ⛔ no default bound in code). */
  heavy?: { files: string[]; concurrency: number };
}): Promise<RunResult> {
  const { budgets, groups, testNamePatterns, heavy } = opts;
  const queues: GroupQueues = { serial: [...groups.serial], lowconc: [...groups.lowconc], main: [...groups.main] };
  const active: ActiveCounts = { serial: 0, lowconc: 0, main: 0 };
  const stats: Record<SuiteGroup, GroupStats> = {
    serial: { durs: [], failed: 0, startMs: null, endMs: null },
    lowconc: { durs: [], failed: 0, startMs: null, endMs: null },
    main: { durs: [], failed: 0, startMs: null, endMs: null },
  };
  let nextId = 1;
  const running = new Map<number, { file: string; group: SuiteGroup | "heavy"; startMs: number }>();
  const failedFiles: string[] = [];
  const perFile: Array<{ file: string; passed: boolean }> = [];
  const schedulerStartMs = Date.now();
  // ── the HEAVY tail's own accounting (deliberately OUTSIDE `stats`/`active`) ────────────────────
  // `active` and `stats` are keyed by `SuiteGroup`, i.e. by the reliability-cap core's buckets. The
  // heavy tail must NOT join them: `currentCap` is a min-lock over the ACTIVE groups, so a heavy
  // group with the (small) declared bound would throttle the whole body to that bound whenever a
  // heavy file ran — the bound is a MEMORY ceiling, not a load-tolerance tier, and conflating the
  // two would silently make every round as slow as the heavy bound. So the heavy queue is tracked
  // separately and dispatched only in the tail, when nothing else is running.
  const heavyQueue: string[] = [...(heavy?.files ?? [])];
  // `null` = the bucket was never DECLARED (three-valued, not a 0 that a reader must know to read as
  // "off" — hard rule 3b). It is also what keeps this file free of an undeclared concurrency literal:
  // the bound only ever exists because a project declared it (concurrency-literal-check, gate mode).
  const heavyBound: number | null = heavy ? heavy.concurrency : null;
  let heavyActive = 0;
  const heavyStats: GroupStats = { durs: [], failed: 0, startMs: null, endMs: null };

  return new Promise<RunResult>((resolve) => {
    const finishFile = (id: number, failedCount: number, failureToken?: string) => {
      const rec = running.get(id);
      if (!rec) return;
      running.delete(id);
      const isHeavy = rec.group === "heavy";
      if (isHeavy) heavyActive--;
      else active[rec.group]--;
      const dur = Math.max(0, Date.now() - rec.startMs);
      const st = isHeavy ? heavyStats : stats[rec.group];
      const passed = failedCount === 0;
      st.durs.push(dur);
      perFile.push({ file: rec.file, passed });
      if (!passed) {
        st.failed++;
        failedFiles.push(rec.file);
      }
      st.endMs = Date.now();
      // gap-suite-scheduler-perfile-cpu-emitter-missing — the unified scheduler's __PERFILE__ line
      // must carry the SAME per-file CPU the legacy/LPT path emits. Reuse measure-suite-reporter's
      // single reader (readPerFileCpuMs) — ⛔ NOT a second hand-rolled read: absent = "not measured"
      // (field omitted), never a fabricated 0 (硬规则 3b).
      // gap-perfile-memory-cost-collection-missing — the peak-memory dimension rides the SAME two
      // readers here. This scheduler path is the PRODUCTION DEFAULT since 2026-08-31, so leaving it
      // out would repeat gap-suite-scheduler-perfile-cpu-emitter-missing exactly (field dark in
      // production while the legacy path's tests stay green). ⛔ Both emission points, both fields.
      const cpuMs = readPerFileCpuMs(rec.file);
      const cpuPart = cpuMs !== undefined ? ` cpu_ms=${cpuMs}` : "";
      const memPeakKb = readPerFileMemPeakKb(rec.file);
      const memPart = memPeakKb !== undefined ? ` mem_peak_kb=${memPeakKb}` : "";
      process.stderr.write(`__PERFILE__ duration_ms=${dur} ${rec.file} passed=${passed} end_ms=${st.endMs}${cpuPart}${memPart}\n`);
      // gap-fan-in-failure-signature-empty-marker-absorbs-tap — the FAILURE sidecar (the second of the
      // TWO emission points: measure-suite-reporter.mjs's legacy/LPT path writes the same line from the
      // same shared helpers). WHY: the parser must be able to read the failure TEXT as a structured
      // field instead of re-deriving it from log text — the two log-text parse paths disagreed by
      // construction and turned ONE develop-wide red point into `changed-assertion` for six consecutive
      // production rounds. Failing files ONLY, and only when a real token was read (absent ⇒ no line,
      // ⛔ never a fabricated empty value — 硬规则 3b).
      if (!passed) {
        const line = perFileFailureLine(rec.file, failureToken);
        if (line !== "") process.stderr.write(line);
      }
      // A group closes when its queue is drained AND nothing of it is still running — emit its
      // __GROUP__ + __OVERHEAD__ <group>_phase_ms once, at close (the downstream accounting reads
      // one __GROUP__ per group, same shape as measure-suite-reporter's per-phase line).
      if (isHeavy) {
        if (heavyQueue.length === 0 && heavyActive === 0) emitGroup("heavy", heavyBound, heavyStats);
      } else if (queues[rec.group].length === 0 && active[rec.group] === 0) {
        emitGroup(rec.group, budgets[rec.group], st);
      }
      tick(); // re-dispatch on the freed capacity (event-driven — "推进到最早完成")
    };

    // Run ONE file through node:test run({files:[file]}) and resolve its failed+cancelled tally
    // (read from the ROOT test:summary — data.file === undefined — the single source, same as the
    // legacy runner). A stream "error" (e.g. a missing file) is fail-loud: resolve non-zero so the
    // file is never silently dropped. The failure TOKEN rides along (see the `test:fail` branch).
    const driveFile = (file: string): Promise<{ failed: number; failureToken?: string }> =>
      new Promise<{ failed: number; failureToken?: string }>((resolveFile) => {
        // One file per run() call, so the run-wide `concurrency` knob is irrelevant (node:test's
        // default is host-derived but the queue holds exactly one file) — the GROUP concurrency is
        // owned by nextDispatch above, not by node:test's file-level scheduler.
        const stream = run({
          files: [file],
          isolation: "process",
          ...(testNamePatterns.length > 0 ? { testNamePatterns } : {}),
        });
        stream.compose(dropRawDiagnostics()).compose(spec).pipe(process.stdout);
        let failed = 0;
        // gap-fan-in-failure-signature-empty-marker-absorbs-tap — the failure TOKEN for this file,
        // taken from the FIRST `test:fail` event node hands us (event order inside a file is
        // deterministic). `undefined` = no usable token was carried ⇒ finishFile writes no sidecar
        // (absent ≠ fabricated, 硬规则 3b). Derived by measure-suite-reporter's shared helper, never a
        // private copy of the message-shape knowledge.
        let failureToken: string | undefined;
        stream.on("data", (chunk) => {
          let obj = chunk;
          if (Buffer.isBuffer(obj)) obj = JSON.parse(obj.toString());
          if (typeof obj === "string") obj = JSON.parse(obj);
          if (obj && typeof obj === "object" && obj.type === "test:fail" && obj.data && failureToken === undefined) {
            failureToken = perFileFailureToken(obj.data.details && obj.data.details.error);
          }
          if (obj && typeof obj === "object" && obj.type === "test:summary") {
            const data = obj.data;
            if (data && data.file === undefined && data.counts) {
              failed = (data.counts.failed ?? 0) + (data.counts.cancelled ?? 0);
            }
          }
        });
        stream.on("end", () => resolveFile({ failed, failureToken }));
        stream.on("error", () => resolveFile({ failed: failed + 1, failureToken }));
      });

    const tick = () => {
      // ── the HEAVY tail ────────────────────────────────────────────────────────────────────────
      // Dispatched ONLY when the three scheduled buckets are completely drained (nothing running,
      // every queue empty), up to the DECLARED bound at a time. Two properties fall out of that
      // placement, both load-bearing under a 16 GiB ceiling: (1) "never co-run beyond the declared
      // count" is a property of the SCHEDULE, not of the waterline's arithmetic holding under every
      // group mix; (2) the bucket's peak is (bound × the heaviest file) and can NEVER be additive
      // with the body's — which is the entire reason to bound them separately.
      // ⛔ The gate is "the BODY has fully drained" — nothing running AND all three queues empty —
      // not merely "nothing is running right now": at the very first tick nothing is running yet, so
      // a `running.size === 0` test alone would start the heavy tail BEFORE the body and make the two
      // additive (measured: body1 overlapped heavy1). The three queues empty is what makes this a TAIL.
      if (
        heavyBound !== null &&
        heavyQueue.length > 0 &&
        running.size === 0 &&
        queues.serial.length === 0 &&
        queues.lowconc.length === 0 &&
        queues.main.length === 0
      ) {
        while (heavyActive < heavyBound && heavyQueue.length > 0) {
          const file = heavyQueue.shift() as string;
          heavyActive++;
          heavyStats.startMs ??= Date.now();
          const id = nextId++;
          running.set(id, { file, group: "heavy", startMs: Date.now() });
          driveFile(file).then((r) => finishFile(id, r.failed, r.failureToken));
        }
      }
      const started = nextDispatch(budgets, queues, active);
      for (const s of started) {
        const st = stats[s.group];
        if (st.startMs === null) st.startMs = Date.now();
        const id = nextId++;
        running.set(id, { file: s.file, group: s.group, startMs: Date.now() });
        driveFile(s.file).then((r) => finishFile(id, r.failed, r.failureToken));
      }
      if (
        running.size === 0 &&
        queues.serial.length === 0 &&
        queues.lowconc.length === 0 &&
        queues.main.length === 0 &&
        heavyQueue.length === 0
      ) {
        process.stderr.write(`__OVERHEAD__ scheduler_ms=${Date.now() - schedulerStartMs}\n`);
        resolve({ failed: failedFiles.length, failedFiles, perFile });
      }
    };

    // No custom signal handler: on SIGTERM/SIGINT the default disposition terminates this process
    // (the whole process group — including the isolation children — is killed by the outer runner's
    // tree kill). Matches suite-lpt-runner.mjs, which likewise relies on default signal termination.
    tick();
  });
}

/** Emit the group's __GROUP__ + __OVERHEAD__ <group>_phase_ms lines (measure-suite-reporter's
 *  group-floor shape: floor = max(sum/concurrency, longest) — auto-evaluated, no human arithmetic). */
function emitGroup(group: SuiteGroup | "heavy", concurrency: number, st: GroupStats): void {
  if (st.startMs === null || st.endMs === null || st.durs.length === 0) return; // group never ran
  const sumMs = st.durs.reduce((a, b) => a + b, 0);
  const longestMs = Math.max(...st.durs);
  const floorMs = Math.max(sumMs / Math.max(concurrency, 1), longestMs);
  process.stderr.write(
    `__GROUP__ concurrency=${concurrency} files=${st.durs.length} sum_ms=${sumMs} floor_ms=${floorMs} capped=0\n`,
  );
  process.stderr.write(`__OVERHEAD__ ${group}_phase_ms=${st.endMs - st.startMs}\n`);
}

// ── shard parallel + certificate binding (gap-suite-parallel-shard-binding) ──────────────────────
//
// OPT-IN shard mode. `QUAY_SUITE_SHARDS=<n>` (or --shards <n>) turns the one scheduler into a PARENT
// that: (1) splits the selected file list into n deterministic shards, (2) runs one CHILD scheduler
// per shard in parallel, (3) fan-ins the shards only when every shard certificate binds the same
// base SHA / candidate SHA / config hash AND the shard selections partition the full selection
// exactly (no duplicate, no omission) AND each shard's per-file result covers its declared selection.
//
// Lane budget: the parent DIVIDES its aggregate budget (floor(budget/n), minimum 1 per shard) — the
// shard mode compares SCHEDULING SHAPE at an equal lane budget, it does not manufacture speed by
// multiplying concurrency (which would confound the A/B and risk the memory ceiling).
//
// WHY THE FIVE FIELDS: a parallel suite's verdict is only as trustworthy as the claim that all its
// pieces measured the SAME thing. baseSha/candidateSha bind the code under test, configSha256 binds
// the suite configuration (budgets, groups, LPT, heavy bucket, test patterns, shard count),
// selectionSha256 binds the shard's own test set, resultSha256 binds its per-file verdicts. The
// verifier RECOMPUTES the two hashes from the certificate's own payload, so a spliced certificate
// from another commit/config/test-set is a HARD failure (exit 1). ⛔ A verifier that cannot read its
// inputs returns `evaluated:false` AND `ok:false` — "not evaluated" must never share the shape of
// "passed" (硬规则 3b), and fan-in must not wave it through.
//
// The DEFAULT stays OFF (one scheduler, no certificates). AC5 of the introducing task is explicit:
// the default may only change on a measured wall-P95 improvement ≥20% with the guardrails and PSI
// unchanged; the A/B that adjudicates it is docs/analysis/suite-parallel-ab.json.

export const SHARD_CERT_SCHEMA = "quay-suite-shard-cert/v1";
export const SHARD_FANIN_SCHEMA = "quay-suite-shard-fanin/v1";
export const SHARD_CONFIG_SCHEMA = "quay-suite-shard-config/v1";

const HEX64 = /^[0-9a-f]{64}$/;
const HEX_SHA = /^[0-9a-f]{40,64}$/;

/** SINGLE HOME: the body lives in `./sha256.ts` (routine `architecture-analysis` finding
 *  `sha256-hex-wrapper-five-live-copies-outside-the-declared-leaf`). The name stays because this
 *  module's shard hashes are read by name in the suite tests; the digest is the leaf's, unchanged. */
export const sha256Hex: (text: string) => string = sha256OfString;

/** The ONE canonical spelling a selection/result hash is computed over: repo-relative (when the file
 *  lives under `root`), sorted, de-duplicated. Two spellings of the same file (absolute from
 *  `test.sh --list-files`, repo-relative from a round record) hash identically — otherwise a shard
 *  certificate would be "different" from itself depending on how it was spelled. */
export function canonicalSelection(files: string[], root: string): string[] {
  const out = new Set<string>();
  for (const f of files) out.add(normFileKey(f, root));
  return [...out].sort();
}

export function selectionSha256(files: string[], root: string): string {
  return sha256Hex(`selection/v1\n${canonicalSelection(files, root).join("\n")}\n`);
}

/** The shard-run configuration every shard must share. Fields are supplied by the caller from ITS OWN
 *  state (argv/env); the parent and each child each build this object themselves and hash it — the
 *  hash is therefore DERIVED on both sides, never copied parent→child (a copied hash would be a
 *  value that cannot be false: 硬规则 4). */
export interface ShardSuiteConfig {
  shardCount: number;
  budgetsPerShard: SchedulerBudgets;
  groups: string | null;
  lptEnabled: boolean;
  lptRounds: number;
  baseline: string | null;
  heavyFiles: string[];
  heavyMaxConcurrent: number | null;
  testNamePatterns: string[];
  nodeVersion: string;
}

export function shardConfigCanonical(c: ShardSuiteConfig): string {
  return JSON.stringify({
    schema: SHARD_CONFIG_SCHEMA,
    shardCount: c.shardCount,
    budgetsPerShard: {
      serial: c.budgetsPerShard.serial,
      lowconc: c.budgetsPerShard.lowconc,
      main: c.budgetsPerShard.main,
    },
    groups: c.groups ?? null,
    lptEnabled: c.lptEnabled,
    lptRounds: c.lptRounds,
    baseline: c.baseline ?? null,
    heavyFiles: [...c.heavyFiles].sort(),
    heavyMaxConcurrent: c.heavyMaxConcurrent ?? null,
    testNamePatterns: [...c.testNamePatterns].sort(),
    node: c.nodeVersion,
  });
}

export function shardConfigSha256(c: ShardSuiteConfig): string {
  return sha256Hex(`config/v1\n${shardConfigCanonical(c)}\n`);
}

/** Per-shard group budgets: the parent's aggregate budget DIVIDED across shards (floor, minimum 1).
 *  Sum ≤ the aggregate, so the shard arm never gets more lanes than the serial arm it is compared to. */
export function divideBudgets(b: SchedulerBudgets, shardCount: number): SchedulerBudgets {
  const n = Math.max(1, Math.floor(shardCount));
  const div = (v: number) => Math.max(1, Math.floor(Math.max(1, v) / n));
  return { serial: div(b.serial), lowconc: div(b.lowconc), main: div(b.main) };
}

/** A deterministic, load-balanced shard plan (LPT greedy over the EXISTING duration carrier:
 *  `.quay/verification-round.jsonl` — no new measurer). Files are keyed by canonical repo-relative
 *  spelling for ordering (stable across absolute/relative inputs) but handed back in their ORIGINAL
 *  spelling, because the child feeds them straight into node:test. Ties break on the key, so the
 *  same (files, durations, count) always yields the same plan. */
export function buildShardPlan(
  files: string[],
  count: number,
  durations: Map<string, number>,
  root: string,
): string[][] {
  const n = Math.max(1, Math.floor(count));
  const byKey = new Map<string, string>();
  for (const f of files) {
    const k = normFileKey(f, root);
    if (!byKey.has(k)) byKey.set(k, f);
  }
  const keys = [...byKey.keys()].sort();
  const dur = (k: string) => durations.get(k) ?? 0;
  keys.sort((a, b) => dur(b) - dur(a) || (a < b ? -1 : a > b ? 1 : 0));
  const shards: string[][] = Array.from({ length: n }, () => []);
  const loads = new Array<number>(n).fill(0);
  for (const k of keys) {
    // Least loaded shard; ties break on the FEWER-FILES shard, then on the lowest index. The file
    // count tie-break is load-bearing when no duration is known (a fresh checkout: every load is 0),
    // where a load-only comparison would pile EVERY file onto shard 0 and leave the other shards empty.
    let pick = 0;
    for (let i = 1; i < n; i++) {
      if (loads[i] < loads[pick] || (loads[i] === loads[pick] && shards[i].length < shards[pick].length)) pick = i;
    }
    shards[pick].push(k);
    loads[pick] += dur(k);
  }
  // Deterministic order INSIDE a shard (by key), spelled as the caller handed it in.
  return shards.map((keysOfShard) => keysOfShard.sort().map((k) => byKey.get(k) as string));
}

export interface ShardCertificate {
  schema: typeof SHARD_CERT_SCHEMA;
  shardIndex: number;
  shardCount: number;
  baseSha: string | null;
  candidateSha: string | null;
  configSha256: string | null;
  selectionSha256: string | null;
  resultSha256: string | null;
  /** Canonical (repo-relative where possible, sorted) spelling of this shard's DECLARED selection. */
  files: string[];
  /** Every dispatched file with its verdict — the payload resultSha256 binds. */
  perFile: Array<{ file: string; passed: boolean }>;
  counts: { files: number; failed: number };
  exitCode: number;
  startedAtMs: number;
  endedAtMs: number;
  wallMs: number;
}

/** Hash the per-file verdict payload + exit code. Sorted so dispatch order cannot change the hash. */
export function resultSha256(
  perFile: Array<{ file: string; passed: boolean }>,
  exitCode: number,
  root: string,
): string {
  const rows = perFile
    .map((p) => `${normFileKey(p.file, root)}\t${p.passed ? "pass" : "fail"}`)
    .sort()
    .join("\n");
  return sha256Hex(`result/v1\nexit=${exitCode}\n${rows}\n`);
}

export type ShardMismatchKind =
  | "incomplete"
  | "missing-shard"
  | "duplicate-shard"
  | "base"
  | "candidate"
  | "config"
  | "selection"
  | "overlap"
  | "missing-file"
  | "extra"
  | "result";

export interface ShardMismatch {
  kind: ShardMismatchKind;
  shard: number | null;
  detail: string;
}

export interface ShardExpectations {
  shardCount: number;
  /** The FULL selection the shards must partition, in any spelling. */
  files: string[];
  /** Normalization root for `files` and for recomputing the certificates' hashes. */
  root: string;
  baseSha?: string | null;
  candidateSha?: string | null;
  configSha256?: string | null;
}

export interface ShardVerification {
  evaluated: boolean;
  ok: boolean;
  shardCount: number;
  mismatches: ShardMismatch[];
  /** Aggregated verdicts: canonical file key → passed. A file cannot appear twice (overlap is a
   *  mismatch), so this map IS the fan-in of the shard results. */
  verdicts: Record<string, boolean>;
  failedFiles: string[];
  files: number;
}

/**
 * THE FAN-IN VERIFIER. Takes raw (untrusted) certificates — as parsed from disk — plus the
 * round's expectations, and decides whether the shard set may be accepted.
 *
 * Hard-fail rules (each maps to one of the four negative controls in the AC):
 *   · base      — every certificate's baseSha equals the expectation (cross-version splice rejected);
 *   · candidate — same for candidateSha;
 *   · config    — same for configSha256 (budgets/groups/LPT/heavy/patterns/shard count);
 *   · selection — the union of the shards' declared selections EQUALS the full selection exactly
 *                 (no missing file, no overlap/duplicate, no extra); each certificate's own
 *                 selectionSha256 must recompute from its `files`;
 *   · result    — each certificate's resultSha256 must recompute from its own perFile+exitCode, its
 *                 perFile files must equal its declared selection, and its exitCode must agree with
 *                 its failure count.
 * Missing/unreadable certificates are NOT a pass: `evaluated` says whether the input could be read at
 * all, and `ok` is false whenever anything is incomplete or mismatched (硬规则 3b).
 */
export function verifyShardCertificates(certs: unknown[], exp: ShardExpectations): ShardVerification {
  const mismatches: ShardMismatch[] = [];
  const verdicts: Record<string, boolean> = {};
  const failedFiles: string[] = [];
  const shardCount = Math.max(1, Math.floor(exp.shardCount));
  const expectedKeys = new Set(canonicalSelection(exp.files, exp.root));
  const byIndex = new Map<number, ShardCertificate>();

  if (certs.length === 0) {
    return {
      evaluated: false,
      ok: false,
      shardCount,
      mismatches: [
        { kind: "incomplete", shard: null, detail: "no shard certificates were readable — verdict not evaluated (⛔ not a pass)" },
      ],
      verdicts,
      failedFiles,
      files: 0,
    };
  }

  const asCert = (raw: unknown): ShardCertificate | null => {
    if (typeof raw !== "object" || raw === null) return null;
    const c = raw as Partial<ShardCertificate>;
    if (c.schema !== SHARD_CERT_SCHEMA) return null;
    if (!Number.isInteger(c.shardIndex) || !Number.isInteger(c.shardCount)) return null;
    if (typeof c.shardIndex !== "number" || typeof c.shardCount !== "number") return null;
    if (!Array.isArray(c.files) || !Array.isArray(c.perFile)) return null;
    if (typeof c.counts !== "object" || c.counts === null) return null;
    return c as ShardCertificate;
  };

  for (const raw of certs) {
    const cert = asCert(raw);
    if (cert === null) {
      mismatches.push({ kind: "incomplete", shard: null, detail: "a certificate is unreadable or carries an unknown schema" });
      continue;
    }
    if (cert.shardCount !== shardCount) {
      mismatches.push({
        kind: "incomplete",
        shard: cert.shardIndex,
        detail: `certificate declares shardCount=${cert.shardCount}, the round expects ${shardCount}`,
      });
      continue;
    }
    if (!Number.isInteger(cert.shardIndex) || cert.shardIndex < 0 || cert.shardIndex >= shardCount) {
      mismatches.push({ kind: "incomplete", shard: cert.shardIndex, detail: "shardIndex out of range" });
      continue;
    }
    if (byIndex.has(cert.shardIndex)) {
      mismatches.push({ kind: "duplicate-shard", shard: cert.shardIndex, detail: "two certificates claim the same shardIndex" });
      continue;
    }
    byIndex.set(cert.shardIndex, cert);
  }
  for (let i = 0; i < shardCount; i++) {
    if (!byIndex.has(i)) {
      mismatches.push({ kind: "missing-shard", shard: i, detail: `shard ${i} produced no certificate (it crashed, or never ran)` });
    }
  }

  const firstOf = (pick: (c: ShardCertificate) => string | null): string | null => {
    for (const c of byIndex.values()) {
      const v = pick(c);
      if (typeof v === "string" && v !== "") return v;
    }
    return null;
  };

  // ── identity fields: complete, and identical across every shard ───────────────────────────────
  const identity = (field: "baseSha" | "candidateSha", kind: "base" | "candidate") => {
    for (const [i, c] of byIndex) {
      const v = c[field];
      if (typeof v !== "string" || !HEX_SHA.test(v)) {
        mismatches.push({ kind: "incomplete", shard: i, detail: `${field} is missing or not a git SHA` });
      }
    }
    if (mismatches.some((m) => m.kind === "incomplete")) return;
    const distinct = new Set([...byIndex.values()].map((c) => c[field] as string));
    if (distinct.size > 1) {
      mismatches.push({
        kind,
        shard: null,
        detail: `shards disagree on ${field}: ${[...distinct].join(", ")} (cross-version splice)`,
      });
    }
    const expected = field === "baseSha" ? exp.baseSha : exp.candidateSha;
    if (expected !== undefined && expected !== null) {
      const first = firstOf((c) => c[field]);
      if (first !== expected) {
        mismatches.push({ kind, shard: null, detail: `${field} ${first ?? "<missing>"} ≠ expected ${expected}` });
      }
    }
  };
  identity("baseSha", "base");
  identity("candidateSha", "candidate");

  // ── config: complete, identical, and equal to what the round ran with ──────────────────────────
  const configs = new Set<string>();
  for (const [i, c] of byIndex) {
    if (typeof c.configSha256 !== "string" || !HEX64.test(c.configSha256)) {
      mismatches.push({ kind: "incomplete", shard: i, detail: "configSha256 is missing or malformed" });
      continue;
    }
    configs.add(c.configSha256);
  }
  if (configs.size > 1) {
    mismatches.push({ kind: "config", shard: null, detail: `shards ran with different configs: ${[...configs].join(", ")}` });
  }
  if (exp.configSha256 !== undefined && exp.configSha256 !== null) {
    const first = firstOf((c) => c.configSha256);
    if (first !== exp.configSha256) {
      mismatches.push({ kind: "config", shard: null, detail: `configSha256 ${first ?? "<missing>"} ≠ expected ${exp.configSha256}` });
    }
  }

  // ── selection: each hash recomputes; the union is EXACTLY the full selection ───────────────────
  const seen = new Map<string, number>();
  for (const [i, c] of byIndex) {
    if (typeof c.selectionSha256 !== "string" || !HEX64.test(c.selectionSha256)) {
      mismatches.push({ kind: "incomplete", shard: i, detail: "selectionSha256 is missing or malformed" });
      continue;
    }
    const keys = canonicalSelection(c.files, exp.root);
    const recomputed = selectionSha256(keys, "");
    if (recomputed !== c.selectionSha256) {
      mismatches.push({
        kind: "selection",
        shard: i,
        detail: `selectionSha256 does not match the certificate's own file list (declared ${c.selectionSha256.slice(0, 12)}…, recomputed ${recomputed.slice(0, 12)}…)`,
      });
    }
    for (const k of keys) {
      const prev = seen.get(k);
      if (prev !== undefined) {
        mismatches.push({ kind: "overlap", shard: i, detail: `${k} is claimed by shard ${prev} AND shard ${i} (duplicate execution)` });
      } else {
        seen.set(k, i);
      }
    }
  }
  for (const k of expectedKeys) {
    if (!seen.has(k)) mismatches.push({ kind: "missing-file", shard: null, detail: `${k} is in the full selection but in no shard` });
  }
  for (const k of seen.keys()) {
    if (!expectedKeys.has(k)) mismatches.push({ kind: "extra", shard: null, detail: `${k} was run by a shard but is not in the round's selection` });
  }

  // ── result: recomputes from its own payload, and covers the shard's declared selection ────────
  for (const [i, c] of byIndex) {
    const declared = new Set(canonicalSelection(c.files, exp.root));
    const ran = new Set(canonicalPerFileKeys(c.perFile, exp.root));
    for (const k of declared) {
      if (!ran.has(k)) mismatches.push({ kind: "result", shard: i, detail: `${k} was assigned to shard ${i} but has no result row` });
    }
    for (const k of ran) {
      if (!declared.has(k)) mismatches.push({ kind: "result", shard: i, detail: `${k} has a result row in shard ${i} but is not in its declared selection` });
    }
    if (typeof c.resultSha256 !== "string" || !HEX64.test(c.resultSha256)) {
      mismatches.push({ kind: "incomplete", shard: i, detail: "resultSha256 is missing or malformed" });
    } else {
      const recomputed = resultSha256(c.perFile, c.exitCode, exp.root);
      if (recomputed !== c.resultSha256) {
        mismatches.push({
          kind: "result",
          shard: i,
          detail: `resultSha256 does not match the certificate's own per-file results (declared ${c.resultSha256.slice(0, 12)}…, recomputed ${recomputed.slice(0, 12)}…)`,
        });
      }
    }
    const failedRows = c.perFile.filter((p) => p.passed !== true).length;
    if (c.counts.files !== c.perFile.length) {
      mismatches.push({ kind: "result", shard: i, detail: `counts.files=${c.counts.files} ≠ ${c.perFile.length} result rows` });
    }
    if (c.counts.failed !== failedRows) {
      mismatches.push({ kind: "result", shard: i, detail: `counts.failed=${c.counts.failed} ≠ ${failedRows} failed rows` });
    }
    const expectedExit = failedRows > 0 ? 1 : 0;
    if (c.exitCode !== expectedExit) {
      mismatches.push({ kind: "result", shard: i, detail: `exitCode=${c.exitCode} disagrees with ${failedRows} failed file(s)` });
    }
    for (const p of c.perFile) {
      const k = normFileKey(p.file, exp.root);
      verdicts[k] = p.passed === true;
      if (p.passed !== true) failedFiles.push(k);
    }
  }

  return {
    evaluated: true,
    ok: mismatches.length === 0,
    shardCount,
    mismatches,
    verdicts,
    failedFiles: failedFiles.sort(),
    files: Object.keys(verdicts).length,
  };
}

function canonicalPerFileKeys(perFile: Array<{ file: string; passed: boolean }>, root: string): string[] {
  return [...new Set(perFile.map((p) => normFileKey(p.file, root)))];
}

/** Read a round's shard certificates from disk and verify them against the round's OWN manifest
 *  (`fan-in.json`, written by the parent before verification — it carries the expectations, not the
 *  verdict). A missing/unreadable manifest is `evaluated:false` + `ok:false`: never a pass. */
export function verifyShardCertDir(dir: string): ShardVerification {
  let manifest: {
    schema?: unknown;
    shardCount?: unknown;
    root?: unknown;
    baseSha?: unknown;
    candidateSha?: unknown;
    configSha256?: unknown;
    files?: unknown;
  } | null = null;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(dir, "fan-in.json"), "utf8"));
  } catch {
    manifest = null;
  }
  const empty: ShardVerification = {
    evaluated: false,
    ok: false,
    shardCount: 0,
    mismatches: [{ kind: "incomplete", shard: null, detail: `fan-in.json is missing/unreadable in ${dir} — verdict not evaluated (⛔ not a pass)` }],
    verdicts: {},
    failedFiles: [],
    files: 0,
  };
  if (
    manifest === null ||
    manifest.schema !== SHARD_FANIN_SCHEMA ||
    typeof manifest.shardCount !== "number" ||
    !Array.isArray(manifest.files)
  ) {
    return empty;
  }
  const certs: unknown[] = [];
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir).filter((n) => /^shard-\d+\.json$/.test(n)).sort();
  } catch {
    names = [];
  }
  for (const n of names) {
    try {
      certs.push(JSON.parse(fs.readFileSync(path.join(dir, n), "utf8")));
    } catch {
      certs.push(null); // unreadable certificate → the verifier reports it, never silently drops it
    }
  }
  return verifyShardCertificates(certs, {
    shardCount: manifest.shardCount,
    files: manifest.files as string[],
    root: typeof manifest.root === "string" ? manifest.root : "",
    baseSha: typeof manifest.baseSha === "string" ? manifest.baseSha : null,
    candidateSha: typeof manifest.candidateSha === "string" ? manifest.candidateSha : null,
    configSha256: typeof manifest.configSha256 === "string" ? manifest.configSha256 : null,
  });
}

export function resolveSuiteIdentity(root: string): { baseSha: string | null; candidateSha: string | null } {
  const git = (args: string[]): string | null => {
    try {
      const out = execFileSync("git", ["-C", root, ...args], {
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
      }).trim();
      return out === "" ? null : out;
    } catch {
      return null;
    }
  };
  const candidateSha = git(["rev-parse", "HEAD"]);
  let baseSha: string | null = null;
  for (const ref of ["develop", "origin/develop"]) {
    baseSha = git(["merge-base", "HEAD", ref]);
    if (baseSha !== null) break;
  }
  if (baseSha === null) baseSha = process.env.QUAY_SUITE_BASE_SHA ?? null;
  return { baseSha, candidateSha };
}

export interface ShardRunOptions {
  files: string[];
  budgets: SchedulerBudgets;
  groups?: string;
  rounds: number;
  lptEnabled: boolean;
  baseline?: string;
  heavyFiles: string[];
  heavyMaxConcurrent: number | null;
  testNamePatterns: string[];
  root: string;
  mainRoot: string;
  shardCount: number;
  /** Explicit certificate directory. Default: <root>/.quay/suite-shard-certs/<run-id>. */
  certDir?: string;
  /** The parent's own argv, forwarded to the children (so they see the same flags/env). */
  argv: string[];
}

export interface ShardRunResult {
  verification: ShardVerification;
  certDir: string;
  childExitCodes: number[];
}

/** Spawn one scheduler child per shard, then fan in from the WRITTEN certificates. */
export async function runShardedSuite(opts: ShardRunOptions): Promise<ShardRunResult> {
  const shardCount = Math.max(2, Math.floor(opts.shardCount));
  const budgetsPerShard = divideBudgets(opts.budgets, shardCount);
  const runId = process.env.QUAY_SUITE_RUN_ID || `${Date.now()}-${process.pid}`;
  const certDir = opts.certDir ?? path.join(opts.root, ".quay", "suite-shard-certs", runId);
  fs.mkdirSync(certDir, { recursive: true });

  const config: ShardSuiteConfig = {
    shardCount,
    budgetsPerShard,
    groups: opts.groups ?? null,
    lptEnabled: opts.lptEnabled,
    lptRounds: opts.rounds,
    baseline: opts.baseline ?? null,
    heavyFiles: opts.heavyFiles,
    heavyMaxConcurrent: opts.heavyMaxConcurrent,
    testNamePatterns: opts.testNamePatterns,
    nodeVersion: process.version,
  };
  const configSha256 = shardConfigSha256(config);
  const { baseSha, candidateSha } = resolveSuiteIdentity(opts.root);

  const durations = loadDurationAverages(verificationRoundPath(opts.mainRoot), opts.mainRoot, opts.rounds);
  const plan = buildShardPlan(opts.files, shardCount, durations, opts.root);
  const fullSelection = plan.flatMap((s) => canonicalSelection(s, opts.root));
  const shardHashes = plan.map((s) => selectionSha256(s, opts.root));

  // The manifest carries the EXPECTATIONS (not a verdict) — verification reads it back from disk, so
  // the accept/reject decision is made on the artifacts a later reader/splicer would also see.
  const manifest = {
    schema: SHARD_FANIN_SCHEMA,
    runId,
    root: opts.root,
    shardCount,
    baseSha,
    candidateSha,
    configSha256,
    config,
    files: fullSelection,
    shardSelectionSha256: shardHashes,
    shardFiles: plan.map((s) => canonicalSelection(s, opts.root).length),
    createdAtMs: Date.now(),
  };
  const manifestPath = path.join(certDir, "fan-in.json");
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  process.stderr.write(
    `scheduler: shard mode shards=${shardCount} budgets_per_shard=serial:${budgetsPerShard.serial},lowconc:${budgetsPerShard.lowconc},main:${budgetsPerShard.main} ` +
      `files=${opts.files.length} base=${baseSha ?? "<unresolved>"} candidate=${candidateSha ?? "<unresolved>"} dir=${certDir}\n`,
  );

  const scriptPath = fileURLToPath(import.meta.url);
  const forwarded: string[] = [];
  for (let i = 0; i < opts.argv.length; i++) {
    const a = opts.argv[i];
    if (a === "--shards" || a === "--shard-certs-dir" || a === "--verify-shard-certs") {
      i++; // drop the flag AND its value — the child gets its shard identity from the environment
      continue;
    }
    forwarded.push(a);
  }
  const startedAtMs = Date.now();
  const childExitCodes: number[] = [];
  const children = plan.map((shardFiles, index) => {
    const certPath = path.join(certDir, `shard-${index}.json`);
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      QUAY_SUITE_SHARD_INDEX: String(index),
      QUAY_SUITE_SHARD_COUNT: String(shardCount),
      QUAY_SUITE_SHARD_CERT: certPath,
      QUAY_SUITE_SHARD_BUDGETS: JSON.stringify(budgetsPerShard),
    };
    const child = spawn(process.execPath, [...process.execArgv, scriptPath, ...forwarded], {
      cwd: process.cwd(),
      stdio: ["pipe", "inherit", "inherit"],
      env,
    });
    // A child that exits before draining stdin (it refused an incomplete environment, or crashed
    // during startup) closes the pipe under the write. WITHOUT this handler that EPIPE surfaces as
    // an unhandled 'error' event and kills the PARENT — turning one broken shard into "no verdict at
    // all" instead of the honest "shard N produced no certificate" (which the verifier reports).
    child.stdin.on("error", () => {});
    child.stdin.write(`${shardFiles.join("\n")}\n`);
    child.stdin.end();
    return new Promise<number>((resolve) => {
      child.on("error", () => resolve(126));
      child.on("close", (code, signal) => {
        const exit = code === null ? (signal ? 137 : 1) : code;
        childExitCodes[index] = exit;
        resolve(exit);
      });
    });
  });
  await Promise.all(children);

  const verification = verifyShardCertDir(certDir);
  // Record the fan-in verdict beside the expectations (readers may consume either; the VERDICT is
  // recomputed on every verification, so this copy is convenience, never the source of truth).
  fs.writeFileSync(
    manifestPath,
    `${JSON.stringify(
      {
        ...manifest,
        finishedAtMs: Date.now(),
        wallMs: Date.now() - startedAtMs,
        childExitCodes,
        verdict: { evaluated: verification.evaluated, ok: verification.ok, files: verification.files, failed: verification.failedFiles.length },
        mismatches: verification.mismatches,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
  process.stderr.write(
    `__SHARD_FANIN__ evaluated=${verification.evaluated} ok=${verification.ok} shards=${shardCount} files=${verification.files} ` +
      `failed=${verification.failedFiles.length} mismatches=${verification.mismatches.length} dir=${certDir}\n`,
  );
  for (const m of verification.mismatches) {
    process.stderr.write(`__SHARD_MISMATCH__ kind=${m.kind} shard=${m.shard ?? "null"} ${m.detail}\n`);
  }
  return { verification, certDir, childExitCodes };
}

// ── CLI ──────────────────────────────────────────────────────────────────────────────────────────

// The flag loop is the SHARED spec-driven parser (gate-script-base.ts); this wrapper only maps the
// parsed flags onto this command's typed shape. It used to be a private if/else chain — one of the
// four residual carriers named by semantic-dedup-scan finding `parseargs-handrolled-residuals`
// (runId `semantic-dedup-scan-1791631645924`, suggestedAction `unify`).
//
// THIS ONE IS AN ARGV SINK, and that is what the two unusual spec keys are for: `test.sh` forwards
// its OWN argv straight through to `node --test`, so most tokens here belong to that consumer, not
// to the scheduler. `unknown: "skip"` drops a flag it does not know WITHOUT eating the token after
// it (the base's default, "accept", would consume it as though it were the unknown flag's value);
// `help: "return"` keeps the `--help` TEXT here (the caller owns its multi-line usage) while the
// base owns the detection — the arm below is unchanged in what it writes and what it returns.
// `--test-name-pattern` is the arity-1 `string[]` form: REPEATED, accumulating one value per
// occurrence, which the single-valued `flags` map cannot express (last write would win).
//
// ⛔ `--test-concurrency` is DECLARED but deliberately unread — the scheduler owns concurrency, so
// the value is stripped rather than honored (one source, no drift). An undeclared flag would take
// the `skip` arm and leave its value as a stray positional; declaring it is what makes the stripping
// explicit.
function parseArgs(argv: string[]): {
  budgets: SchedulerBudgets;
  testNamePatterns: string[];
  root: string;
  mainRoot: string;
  baseline: string;
  groups?: string;
  rounds: number;
  help: boolean;
  /** Shard mode (gap-suite-parallel-shard-binding): 0/1 = off (the default), ≥2 = shard count. */
  shards: number;
  shardCertDir?: string;
  verifyShardCerts?: string;
} {
  const { flags, lists, help } = baseParseArgs(argv, {
    minArgs: 0,
    usage: "--root <repo> --main-root <main-checkout> --serial-concurrency <S> --lowconc-concurrency <L> --main-concurrency <M> [--groups <csv>] [--rounds <N>] [--baseline <path>] [--shards <n>] [--shard-certs-dir <dir>] [--verify-shard-certs <dir>] [<node --test flags...>]",
    help: "return",
    unknown: "skip",
    flags: {
      root: { type: "string" },
      "main-root": { type: "string" },
      baseline: { type: "string" },
      groups: { type: "string" },
      rounds: { type: "string" },
      "serial-concurrency": { type: "string" },
      "lowconc-concurrency": { type: "string" },
      "main-concurrency": { type: "string" },
      "test-concurrency": { type: "string" },
      "test-name-pattern": { type: "string[]" },
      // Shard mode flags (gap-suite-parallel-shard-binding). Declared so the parser maps each onto the
      // typed shape; `QUAY_SUITE_SHARDS` is the production entry (test.sh invokes this CLI and the
      // runner cannot add flags to that invocation without editing test.sh).
      shards: { type: "string" },
      "shard-certs-dir": { type: "string" },
      "verify-shard-certs": { type: "string" },
    },
  });
  // A flag that carried no value at all reads as "" from the parser (trailing `--flag`, or an
  // explicit `--flag ""`); neither names a value, so both fall back to the default. The old loop
  // distinguished them only by SKIPPING a valueless trailing flag entirely — same net reading.
  const str = (v: string | boolean | undefined): string | undefined =>
    typeof v === "string" && v !== "" ? v : undefined;
  const budget = (v: string | boolean | undefined): number => Math.max(1, Number(str(v) ?? "") || 1);
  let rounds = Number(process.env.QUAY_TEST_LPT_ROUNDS);
  if (!Number.isInteger(rounds) || rounds < 1) rounds = 3;
  const n = Number(str(flags.rounds) ?? "");
  if (Number.isInteger(n) && n >= 1) rounds = n;
  const root = str(flags.root) ?? process.cwd();
  const mainRoot = str(flags["main-root"]) ?? "";
  // Shard count: the flag wins, else the declared env (`QUAY_SUITE_SHARDS` — the production entry
  // used by test.sh/full-suite-runner). Anything below 2 is "off": the default stays the single
  // scheduler until the A/B in docs/analysis/suite-parallel-ab.json justifies changing it (AC5).
  const shardsRaw = Number(str(flags.shards) ?? process.env.QUAY_SUITE_SHARDS ?? "");
  const shards = Number.isInteger(shardsRaw) && shardsRaw >= 2 ? shardsRaw : 0;
  return {
    budgets: {
      serial: budget(flags["serial-concurrency"]),
      lowconc: budget(flags["lowconc-concurrency"]),
      main: budget(flags["main-concurrency"]),
    },
    testNamePatterns: lists?.["test-name-pattern"] ?? [],
    root,
    mainRoot: mainRoot || root,
    groups: str(flags.groups),
    rounds,
    help: help === true,
    shards,
    shardCertDir: str(flags["shard-certs-dir"]),
    verifyShardCerts: str(flags["verify-shard-certs"]),
  };
}

/** Read the RAW deduped file list from stdin (one path per line — build_deduped_files' realpaths). */
async function readFiles(): Promise<string[]> {
  const raw = await new Promise<string>((resolve) => {
    const chunks: Buffer[] = [];
    process.stdin.on("data", (c) => chunks.push(Buffer.from(c)));
    process.stdin.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
  });
  return raw.split("\n").map((s) => s.trim()).filter((s) => s.length > 0);
}

async function main(argv: string[]): Promise<number> {
  const {
    budgets,
    testNamePatterns,
    root: filesRoot,
    mainRoot,
    baseline,
    groups: groupsArg,
    rounds,
    help,
    shards: shardFlag,
    shardCertDir,
    verifyShardCerts,
  } = parseArgs(argv);
  if (help) {
    // `--help` is DETECTED by the shared parser (`help: "return"`) and PRINTED here — the text stays
    // at the command that owns the contract. Unchanged: stderr, exit 0.
    process.stderr.write(
      "suite-scheduler.ts — unified group-budget suite scheduler (gap-suite-dynamic-waterline-scheduler)\n" +
        "usage: <raw file paths on stdin, one per line> | node suite-scheduler.ts \\\n" +
        "         --root <repo> --main-root <main-checkout> \\\n" +
        "         --serial-concurrency <S> --lowconc-concurrency <L> --main-concurrency <M> \\\n" +
        "         [--groups <csv>] [--rounds <N>] [--baseline <path>] [<node --test flags...>]\n" +
        "       node suite-scheduler.ts --verify-shard-certs <dir>   (re-verify a round's shard certificates)\n" +
        "       QUAY_SUITE_SHARDS=<n> <file list on stdin> | node suite-scheduler.ts ...   (opt-in shard mode)\n",
    );
    return 0;
  }
  // ── verifier mode (gap-suite-parallel-shard-binding) ───────────────────────────────────────────
  // Re-verify a round's certificates from DISK against the round's own manifest. This is the same
  // decision the parent makes at the end of a real shard run, exposed so a later reader (or an
  // auditor replaying a splice) gets the identical verdict. ⛔ exit 1 when not evaluated/not ok.
  if (verifyShardCerts) {
    const v = verifyShardCertDir(verifyShardCerts);
    process.stdout.write(`${JSON.stringify(v, null, 2)}\n`);
    if (!v.evaluated) process.stderr.write("suite-scheduler: shard certificates not evaluated (⛔ not a pass)\n");
    return v.ok ? 0 : 1;
  }
  const files = await readFiles();
  // A shard CHILD may legitimately receive ZERO files (more shards than files, or a small scoped
  // selection): it still writes a certificate with an empty selection, so the fan-in sees a real
  // "this shard ran nothing" fact instead of a missing certificate (which is a hard red).
  const isShardChild = process.env.QUAY_SUITE_SHARD_INDEX !== undefined;
  if (files.length === 0 && !isShardChild) {
    process.stderr.write("suite-scheduler: no test files on stdin\n");
    return 2;
  }
  // ── the DECLARED heavy bucket (gap-suite-heavy-files-and-phase-concurrency-under-16g-…) ────────
  // Both halves come from the environment, put there by the RUNNER (config → env, so a declared
  // value survives a driver restart and an operator can override it per host). ⛔ The runner OWNS
  // the measurement — this module never re-derives the set from a duration/memory carrier, because
  // two derivations of "which files are heavy" would be two answers free to disagree (硬规则 1).
  //
  // The bucket is ON only when BOTH halves are readable. A file list with no readable bound is
  // reported LOUDLY and those files stay in the normal schedule: running them at an undeclared bound
  // would be a schedule nobody asked for, and dropping them would shrink the suite silently
  // (硬规则 3b). A fresh checkout with no measurement history simply has no list at all.
  let heavyFiles: string[] = [];
  let heavyConcurrencyBudget = 0;
  let partitionedHeavy: string[] = [];
  const heavyListRaw = process.env.QUAY_SUITE_HEAVY_FILES ?? "";
  const heavyList = heavyListRaw.split("\n").map((s) => s.trim()).filter((s) => s.length > 0);
  if (heavyList.length > 0) {
    const bound = Number(process.env.QUAY_SUITE_HEAVY_MAX_CONCURRENT ?? "");
    if (Number.isInteger(bound) && bound >= 1) {
      heavyFiles = heavyList;
      heavyConcurrencyBudget = bound;
    } else {
      process.stderr.write(
        `scheduler: ⚠️ QUAY_SUITE_HEAVY_FILES names ${heavyList.length} file(s) but QUAY_SUITE_HEAVY_MAX_CONCURRENT ` +
          `is '${process.env.QUAY_SUITE_HEAVY_MAX_CONCURRENT ?? ""}' (must be an integer ≥ 1) ⇒ the heavy bucket is NOT applied ` +
          `and those files keep their normal schedule (membership preserved; nothing is dropped)\n`,
      );
    }
  }
  const lptEnabled = process.env.QUAY_TEST_LPT_ORDER !== "0";
  const groups = classifyAndOrder(files, {
    root: mainRoot,
    filesRoot,
    rounds,
    lptEnabled,
    groups: groupsArg,
    baseline: baseline || undefined,
    heavyFiles: new Set(heavyFiles),
    onHeavy: (partitioned) => {
      partitionedHeavy = partitioned;
      process.stderr.write(
        `scheduler: heavy=${partitioned.length}≤${heavyConcurrencyBudget} (declared bucket; runs in the tail, alone)\n`,
      );
    },
    onReport: (r) =>
      // The REAL reorder reading — provenance says WHICH carrier supplied durations, so a log reader
      // never has to infer "LPT ran" from the absence of an error (硬规则 3b).
      process.stderr.write(
        `scheduler: lpt provenance=${r.provenance} entries=${r.entries} files=${r.files} main_reordered=${r.mainReordered}\n`,
      ),
  });
  const total = groups.serial.length + groups.lowconc.length + groups.main.length + partitionedHeavy.length;
  if (total === 0 && process.env.QUAY_SUITE_SHARD_INDEX === undefined) {
    process.stderr.write(`suite-scheduler: no test files matched --groups '${groupsArg ?? "all"}' on stdin\n`);
    return 2;
  }
  const heavyForRun =
    partitionedHeavy.length > 0
      ? { files: partitionedHeavy, concurrency: heavyConcurrencyBudget }
      : undefined;
  const sharedConfig = {
    groups: groupsArg ?? null,
    lptEnabled,
    lptRounds: rounds,
    baseline: baseline || null,
    heavyFiles,
    heavyMaxConcurrent: heavyConcurrencyBudget > 0 ? heavyConcurrencyBudget : null,
    testNamePatterns,
  };

  // ── shard CHILD (spawned by a shard parent; its identity comes from the environment) ───────────
  if (process.env.QUAY_SUITE_SHARD_INDEX !== undefined) {
    const index = Number(process.env.QUAY_SUITE_SHARD_INDEX ?? "");
    const shardCount = Number(process.env.QUAY_SUITE_SHARD_COUNT ?? "");
    const certPath = process.env.QUAY_SUITE_SHARD_CERT ?? "";
    let childBudgets: SchedulerBudgets | null = null;
    try {
      const raw = JSON.parse(process.env.QUAY_SUITE_SHARD_BUDGETS ?? "") as Partial<SchedulerBudgets>;
      const pos = (v: unknown): number | null =>
        typeof v === "number" && Number.isFinite(v) && v >= 1 ? Math.floor(v) : null;
      const s = pos(raw?.serial);
      const l = pos(raw?.lowconc);
      const m = pos(raw?.main);
      if (s !== null && l !== null && m !== null) childBudgets = { serial: s, lowconc: l, main: m };
    } catch {
      childBudgets = null;
    }
    if (!Number.isInteger(index) || index < 0 || !Number.isInteger(shardCount) || shardCount < 2 || certPath === "" || childBudgets === null) {
      process.stderr.write(
        `suite-scheduler: shard child environment is incomplete (index='${process.env.QUAY_SUITE_SHARD_INDEX ?? ""}' ` +
          `count='${process.env.QUAY_SUITE_SHARD_COUNT ?? ""}' budgets='${process.env.QUAY_SUITE_SHARD_BUDGETS ?? ""}' ` +
          `cert='${certPath}') — refusing to run without a verifiable identity\n`,
      );
      return 2;
    }
    const startedAtMs = Date.now();
    const result = await runScheduler({
      budgets: childBudgets,
      groups,
      testNamePatterns,
      ...(heavyForRun ? { heavy: heavyForRun } : {}),
    });
    const endedAtMs = Date.now();
    const exitCode = result.failed > 0 ? 1 : 0;
    const identity = resolveSuiteIdentity(filesRoot);
    const assigned = canonicalSelection(files, filesRoot);
    const perFile = result.perFile.map((p) => ({ file: normFileKey(p.file, filesRoot), passed: p.passed }));
    const cert: ShardCertificate = {
      schema: SHARD_CERT_SCHEMA,
      shardIndex: index,
      shardCount,
      baseSha: identity.baseSha,
      candidateSha: identity.candidateSha,
      configSha256: shardConfigSha256({
        shardCount,
        budgetsPerShard: childBudgets,
        nodeVersion: process.version,
        ...sharedConfig,
      }),
      selectionSha256: selectionSha256(assigned, ""),
      resultSha256: resultSha256(perFile, exitCode, filesRoot),
      files: assigned,
      perFile,
      counts: { files: perFile.length, failed: result.failed },
      exitCode,
      startedAtMs,
      endedAtMs,
      wallMs: endedAtMs - startedAtMs,
    };
    const tmp = `${certPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, `${JSON.stringify(cert, null, 2)}\n`, "utf8");
    fs.renameSync(tmp, certPath);
    process.stderr.write(
      `__SHARD__ shard=${index}/${shardCount} files=${perFile.length} failed=${result.failed} wall_ms=${cert.wallMs} cert=${certPath}\n`,
    );
    return exitCode;
  }

  // ── shard PARENT (opt-in via --shards ≥2 / QUAY_SUITE_SHARDS ≥2) ───────────────────────────────
  if (shardFlag >= 2) {
    const { verification } = await runShardedSuite({
      files,
      budgets,
      root: filesRoot,
      mainRoot,
      rounds,
      shardCount: shardFlag,
      argv: argv.slice(2),
      ...sharedConfig,
      ...(shardCertDir ? { certDir: shardCertDir } : {}),
    });
    // Hard fan-in: a mismatch OR any failed file means the round is NOT accepted (no splice, no
    // double-counted verdict), regardless of what individual shards exited with.
    return verification.evaluated && verification.ok && verification.failedFiles.length === 0 ? 0 : 1;
  }

  process.stderr.write(
    `scheduler: serial=${groups.serial.length}≤${budgets.serial} lowconc=${groups.lowconc.length}≤${budgets.lowconc} main=${groups.main.length}≤${budgets.main} (reliability cap: total ≤ min budget of active groups)\n`,
  );
  const result = await runScheduler({
    budgets,
    groups,
    testNamePatterns,
    ...(heavyForRun ? { heavy: heavyForRun } : {}),
  });
  return result.failed > 0 ? 1 : 0;
}

if (isDirectEntry(import.meta, undefined, "suite-scheduler")) {
  main(process.argv).then((code) => process.exit(code));
}
