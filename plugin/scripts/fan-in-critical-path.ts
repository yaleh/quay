#!/usr/bin/env node
// fan-in-critical-path.ts — ONE read-only critical-path reading of the fan-in
// (tasks/gap-fan-in-critical-path-readings).
//
// ── THE DEFECT THIS CLOSES ────────────────────────────────────────────────────────────────────────
// "fan-in is slow" was a SINGLE number — P95 7217.158s, 37.6% of the three-component path. Which
// STEP inside fan-in carries that, and whether the time is WORK or QUEUEING, was obtainable only by
// hand-reading `.quay/fan-in-step-trace.jsonl` (33k lines), `.quay/worker-outcome.jsonl` (4k lines)
// and then re-deriving percentiles in a throwaway `node -e`. Three carriers each held one half:
//   · `fan-in-step-trace.jsonl` step-end `durationMs`        → per-STEP work distribution
//   · `worker-outcome.jsonl` `fan_in_lock_wait_ms`           → the QUEUEING half (request → acquire)
//   · `worker-outcome.jsonl` `mechanical_fan_in.lockHoldSecs` → the HOLDING half (acquire → release)
// This script joins them into one reading: per-step P50/P95/n/fail/not-evaluated, the lock wait/hold
// distributions joined PER ATTEMPT, the top-N cost steps each with a NAMED next action, and whether
// the lock segment is queueing or holding.
//
// ── THE ATTRIBUTION TRAP THIS AVOIDS (why the join is per ATTEMPT record) ───────────────────────
// The resident anchor's `runId` is a PROCESS-level constant (`wk-prod-anchor` covers ~1150 attempts
// across ~635 tasks), so joining wait and hold by `(task, runId)` pairs across ROUNDS and reads a
// wait longer than the whole attempt (duration-report.ts documents the measured 264-minute P90
// against an 18-minute median attempt). Here both halves come from the SAME `worker-outcome` row —
// one row IS one attempt — so the join cannot cross rounds by construction.
//
// ── HARD RULES THIS IMPLEMENTS (not slogans in a comment) ───────────────────────────────────────
// · 3b/6 (缺值 ≠ 合格): every sub-reading that cannot be read is `NOT-EVALUATED`, ⛔ never 0. A step
//   whose step-end carries no numeric `durationMs` increments `notEvaluated` and is NOT a 0ms
//   sample; a step with no numeric sample has NO share (not 0%). A carrier that is
//   missing/unreadable/empty makes its SECTION `evaluated:false` with a NAMED reason, and the
//   section is then empty — ⛔ not a zero-filled table that reads like "all fast".
// · 2 (按位置判定): steps are keyed by the `step` FIELD value of a `step-end` record; durations come
//   from the `durationMs` FIELD. ⛔ No grep of the JSON line's text.
// · 4b (直接量优先): the reading IS the carrier — no derived heartbeat, no "last write time".
// · 5b (一个修法不止一处): percentiles have ONE definition — `percentile` (nearest-rank) from
//   dist-stats.ts. ⛔ No second nearest-rank implementation here.
//
// ── READ-ONLY, BY CONSTRUCTION ───────────────────────────────────────────────────────────────────
// It opens two carriers for reading and writes nothing: no `.quay/` carrier, no task status, no
// lock file, no worktree, no process signal. It changes no scheduling (DoD: 真正的 fan-in 优化
// 另立任务并需 A/B).
//
// ── EXIT CODES ──────────────────────────────────────────────────────────────────────────────────
//   0  evaluated      — both halves (steps + locks) read
//   2  usage error    — unknown argument / bad --top / --root without a value
//   3  NOT-EVALUATED  — either half unreadable; the JSON is still printed with `evaluated:false`
//                       and a NAMED reason (⛔ never zeros)
//
// Usage:
//   node --experimental-strip-types plugin/scripts/fan-in-critical-path.ts [--root <workspace>]
//        [--top <N>] [--json] [--help]
//   Default root = the repo this script lives in; default top-N = 3.
import fs from "node:fs";
import path from "node:path";
// THE percentile definition (nearest-rank) — shared, never re-derived here (hard rule 5b).
import { NOT_EVALUATED, percentile, type MaybeNum } from "./dist-stats.ts";
// Re-export the sentinel + the statistic so a consumer (and the test) takes them from the reader it
// is testing rather than reaching past it (the same surface duration-report.ts / fan-in-queueing-model.ts keep).
export { NOT_EVALUATED, percentile, type MaybeNum } from "./dist-stats.ts";
import { helpExit, isDirectEntrySafe } from "./gate-script-base.ts";
import { repoRoot } from "./repo-root.ts";
// The ONE "finite number, else null" narrowing (kernel leaf, finding `number-narrower-fifteen-sites`).
// ⛔ never re-declare the body here — `num` is only the local reading name.
import { finiteNumberOrNull as num } from "../../packages/quay/src/kernel/finite-number.ts";

/** Carrier paths, repo-relative. These two names have no single-source helper yet (only the
 *  full-suite-state / verification-round pair does — quay-state-paths.ts); the constants here are
 *  the ONE place this reader names them, so a rename is a one-line change. */
export const STEP_TRACE_REL = path.join(".quay", "fan-in-step-trace.jsonl");
export const WORKER_OUTCOME_REL = path.join(".quay", "worker-outcome.jsonl");

/** One distribution reading. `absent` (the field never existed on the row — the legacy shape) and
 *  `nonNumeric` (the field exists but carries null / a string) are counted SEPARATELY: they are
 *  different facts about the carrier, and neither is a 0ms sample (hard rule 3b). */
export interface Sample {
  n: number;
  absent: number;
  nonNumeric: number;
  p50: MaybeNum;
  p95: MaybeNum;
  max: MaybeNum;
  totalMs: MaybeNum;
  meanMs: MaybeNum;
}

export interface StepReading {
  step: string;
  /** `n` counts `step-end` records for this step — the invariant the Contract names. */
  n: number;
  /** `step-begin` count, so "开始过但没结束" is visible instead of silently shortening the sample. */
  begins: number;
  /** `begins > n` ⇒ attempts that opened and never closed. Duration unknown, ⛔ not 0. */
  openRuns: number;
  /** step-end without a numeric `durationMs` — counted, ⛔ not a sample. */
  notEvaluated: number;
  /** n − notEvaluated. */
  samples: number;
  /** `ok === false`. */
  fail: number;
  /** `ok` absent or non-boolean. */
  okNotEvaluated: number;
  p50: MaybeNum;
  p95: MaybeNum;
  max: MaybeNum;
  meanMs: MaybeNum;
  totalMs: MaybeNum;
  /** Share of the summed measured step time (all steps). NOT-EVALUATED when nothing was measured. */
  shareOfSteps: MaybeNum;
}

export interface TopCost {
  rank: number;
  step: string;
  totalMs: number;
  shareOfSteps: MaybeNum;
  n: number;
  p95: MaybeNum;
  fail: number;
  /** The NAMED next action for this step, with the reading that justifies it appended. */
  nextAction: string;
}

export interface LockJoin {
  records: number;
  both: number;
  waitOnly: number;
  holdOnly: number;
  neither: number;
}

export interface LockSegment {
  evaluated: boolean;
  reason: string | null;
  /** `fan_in_lock_wait_ms` — request → acquire (the QUEUEING half). */
  waitMs: Sample;
  /** `mechanical_fan_in.lockHoldSecs` converted to ms (the HOLDING half). */
  holdMs: Sample;
  join: LockJoin;
  /** wait + hold on the rows where BOTH exist (one row = one attempt). */
  joinedSpanMs: Sample;
  /** Which half dominates the lock segment, and the named consequence. */
  dominatedBy: "wait" | "hold" | "comparable" | "not-evaluated";
  nextAction: string;
}

export interface CriticalPathReport {
  evaluated: boolean;
  reason: string | null;
  root: string;
  sources: {
    stepTrace: { path: string; present: boolean; records: number; malformed: number };
    workerOutcome: { path: string; present: boolean; records: number; malformed: number };
  };
  steps: {
    evaluated: boolean;
    reason: string | null;
    /** What `n` counts (a reading whose unit is unstated invites the wrong comparison). */
    nCounts: "step-end";
    byStep: Record<string, StepReading>;
    /** Step names, costliest measured total first. */
    order: string[];
    totalMeasuredMs: MaybeNum;
    fails: number;
    notEvaluated: number;
    openRuns: number;
  };
  locks: LockSegment;
  topCosts: TopCost[];
  /** Named actions, one per top-cost entry plus the lock verdict. */
  nextActions: string[];
  notes: string[];
}

// ── JSONL reading ───────────────────────────────────────────────────────────────────────────────

interface JsonlRead {
  records: Array<Record<string, unknown>>;
  present: boolean;
  error: string | null;
  malformed: number;
}

/** Read a JSONL carrier. A malformed line is COUNTED, not dropped silently and not fatal: one
 *  truncated tail line must not void 33k good readings, but it must also not vanish from the report. */
export function readJsonl(file: string): JsonlRead {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    const present = fs.existsSync(file);
    return {
      records: [],
      present,
      error: `${present ? "unreadable" : "missing"}: ${(e as Error)?.message ?? String(e)}`,
      malformed: 0,
    };
  }
  const records: Array<Record<string, unknown>> = [];
  let malformed = 0;
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t === "") continue;
    try {
      const o: unknown = JSON.parse(t);
      if (o && typeof o === "object" && !Array.isArray(o)) records.push(o as Record<string, unknown>);
      else malformed++;
    } catch {
      malformed++;
    }
  }
  return { records, present: true, error: null, malformed };
}

// `num` IMPORTED from the kernel leaf (finding `number-narrower-fifteen-sites`).

/** Build one distribution reading from already-classified inputs (the caller owns the classification
 *  because `absent` vs `nonNumeric` is a fact about the CARRIER, not about a number list). */
export function summarize(samples: number[], counts: { absent: number; nonNumeric: number }): Sample {
  const n = samples.length;
  const s = [...samples].sort((a, b) => a - b);
  const total = n > 0 ? s.reduce((a, b) => a + b, 0) : null;
  return {
    n,
    absent: counts.absent,
    nonNumeric: counts.nonNumeric,
    p50: percentile(s, 0.5),
    p95: percentile(s, 0.95),
    max: n > 0 ? s[n - 1] : NOT_EVALUATED,
    totalMs: total === null ? NOT_EVALUATED : total,
    meanMs: total === null ? NOT_EVALUATED : total / n,
  };
}

const EMPTY_SAMPLE: Sample = {
  n: 0,
  absent: 0,
  nonNumeric: 0,
  p50: NOT_EVALUATED,
  p95: NOT_EVALUATED,
  max: NOT_EVALUATED,
  totalMs: NOT_EVALUATED,
  meanMs: NOT_EVALUATED,
};

// ── named next actions ──────────────────────────────────────────────────────────────────────────
// One row per step FAMILY (prefix match, first hit wins). Each action names a concrete artifact to
// open or command to run — "look at the suite" is not an action. The reading that justifies it is
// appended by `describeBasis`, so the action can never be read as an unbacked recommendation.
export const STEP_ACTIONS: ReadonlyArray<readonly [RegExp, string]> = [
  [
    /^suite/,
    "suite*: 先跑 plugin/scripts/suite-evidence-report.ts 取本轮 __PERFILE__ 的最慢文件，把最慢的 2-3 个文件从本任务 scoped 面移出或换泳道；suite-recovery* 进 top 说明红后重跑在吃预算，先看 baseline-red 分类",
  ],
  [
    /^scoped-gate/,
    "scoped-gate: 先核本读数里 reason=cache-hit 的占比；未命中时在 worktree 预跑 scripts/test.sh --for-task <id>，让 fan-in 直接命中 worker-premerge 缓存",
  ],
  [
    /^merge-develop/,
    "merge-develop: 核 worktree 落后 develop 的提交数（git -C <wt> rev-list --count HEAD..develop）与冲突面；落后越多这一步越慢",
  ],
  [
    /^typecheck/,
    "typecheck: 核是否对整仓重复跑 tsc --noEmit；若 scoped 门已覆盖 diff 面，改成只对 diff 面跑",
  ],
  [
    /^doc-check/,
    "doc-check: 读 precommit-guard 链里的 doc-check 触发条件（多数耗时在整仓文档链接扫描），核它是否按 diff 增量跳过",
  ],
  [
    /^anti-drift/,
    "anti-drift*: 判定面取自任务 Touches；先核 Touches 是否声明过宽（develop...HEAD 的文件越多越慢）",
  ],
  [
    /^ff/,
    "ff: fan-in-ff-merge.sh 的锁竞争——把本步与 locks.waitMs 对照；ff 慢而 wait 也慢 = 排队，不是合并本身",
  ],
  [
    /^ac-(gate|precheck)/,
    "ac-gate/ac-precheck: ac-precheck 读的是 worktree 内的 tasks/<id>.md；未勾选的 AC 会让它重跑，先在本轮把 AC 勾完再派 fan-in",
  ],
  [
    /^(delta-shadow|dark-axis|baseline-red|develop-red-set|slice-readings)/,
    "in-process 步（不 spawn 子进程）：成本上限是一次 git diff 解析；进 top 说明 diff 面/基线集异常大，先核该任务的 diff 面",
  ],
  [
    /^(worktree-add|branch-delete|quay-snapshot|read-develop|acquire-|merge$|catch-up-develop)/,
    "fan-in 骨架步（worktree/lock/快照）：单项成本应远小于工作步；进 top 说明 git worktree 或锁在等宿主 IO",
  ],
];

const DEFAULT_STEP_ACTION =
  "该步不在已知动作表：先读同一 (task, runId) 的 .quay/fan-in-<task>-<runId>.log 中该步的输出，再决定是否值得优化";

export function actionFor(step: string): string {
  for (const [re, action] of STEP_ACTIONS) if (re.test(step)) return action;
  return DEFAULT_STEP_ACTION;
}

function describeBasis(r: { n: number; p95: MaybeNum; shareOfSteps: MaybeNum; fail: number }): string {
  const p95 = r.p95 === NOT_EVALUATED ? "NOT-EVALUATED" : `${r.p95}ms`;
  const share = r.shareOfSteps === NOT_EVALUATED ? "NOT-EVALUATED" : `${r.shareOfSteps.toFixed(1)}%`;
  return `（依据：n=${r.n}，p95=${p95}，占已测步时 ${share}，fail=${r.fail}）`;
}

// ── steps ──────────────────────────────────────────────────────────────────────────────────────

interface StepAcc {
  durations: number[];
  begins: number;
  n: number;
  notEvaluated: number;
  fail: number;
  okNotEvaluated: number;
}

export function buildSteps(read: JsonlRead): CriticalPathReport["steps"] {
  const empty: CriticalPathReport["steps"] = {
    evaluated: false,
    reason: null,
    nCounts: "step-end",
    byStep: {},
    order: [],
    totalMeasuredMs: NOT_EVALUATED,
    fails: 0,
    notEvaluated: 0,
    openRuns: 0,
  };
  if (!read.present || read.error) {
    return { ...empty, reason: `step-trace-unreadable: ${read.error}` };
  }
  const accs = new Map<string, StepAcc>();
  const accOf = (step: string): StepAcc => {
    let a = accs.get(step);
    if (!a) {
      a = { durations: [], begins: 0, n: 0, notEvaluated: 0, fail: 0, okNotEvaluated: 0 };
      accs.set(step, a);
    }
    return a;
  };
  for (const rec of read.records) {
    const step = rec.step;
    if (typeof step !== "string" || step === "") continue; // not a step record: owned by another reader
    if (rec.event === "step-begin") {
      accOf(step).begins++;
      continue;
    }
    if (rec.event !== "step-end") continue;
    const a = accOf(step);
    a.n++;
    if (rec.ok === false) a.fail++;
    else if (typeof rec.ok !== "boolean") a.okNotEvaluated++;
    const d = num(rec.durationMs);
    if (d === null) a.notEvaluated++;
    else a.durations.push(d);
  }
  if (accs.size === 0) {
    return {
      ...empty,
      reason: `step-trace-empty: ${read.records.length} record(s) parsed, 0 carrying a step field and event step-begin/step-end`,
    };
  }

  const measuredTotals = new Map<string, number>();
  for (const [step, a] of accs) measuredTotals.set(step, a.durations.reduce((x, y) => x + y, 0));
  const grandTotal = [...measuredTotals.values()].reduce((x, y) => x + y, 0);

  const byStep: Record<string, StepReading> = {};
  let fails = 0;
  let notEvaluated = 0;
  let openRuns = 0;
  for (const step of [...accs.keys()].sort()) {
    const a = accs.get(step) as StepAcc;
    const total = a.durations.reduce((x, y) => x + y, 0);
    const rd = summarize(a.durations, { absent: 0, nonNumeric: a.notEvaluated });
    // `absent`/`nonNumeric` are not both meaningful for steps: every step-end row has the field's
    // slot, so the only classification that exists is "numeric or not" — absent stays 0 and
    // nonNumeric is the count of step-end records lacking a numeric durationMs.
    // A step with NO numeric sample has NO share — ⛔ not 0% (hard rule 3b).
    const share =
      a.durations.length === 0 || grandTotal <= 0 ? NOT_EVALUATED : (total / grandTotal) * 100;
    byStep[step] = {
      step,
      n: a.n,
      begins: a.begins,
      openRuns: Math.max(0, a.begins - a.n),
      notEvaluated: a.notEvaluated,
      samples: a.durations.length,
      fail: a.fail,
      okNotEvaluated: a.okNotEvaluated,
      p50: rd.p50,
      p95: rd.p95,
      max: rd.max,
      meanMs: rd.meanMs,
      totalMs: rd.totalMs,
      shareOfSteps: share,
    };
    fails += a.fail;
    notEvaluated += a.notEvaluated;
    openRuns += Math.max(0, a.begins - a.n);
  }
  const order = [...accs.keys()].sort((x, y) => {
    const tx = measuredTotals.get(x) ?? 0;
    const ty = measuredTotals.get(y) ?? 0;
    if (ty !== tx) return ty - tx;
    return x.localeCompare(y);
  });
  return {
    evaluated: true,
    reason: null,
    nCounts: "step-end",
    byStep,
    order,
    totalMeasuredMs: grandTotal > 0 ? grandTotal : NOT_EVALUATED,
    fails,
    notEvaluated,
    openRuns,
  };
}

// ── locks ──────────────────────────────────────────────────────────────────────────────────────

export function buildLocks(read: JsonlRead): LockSegment {
  if (!read.present || read.error) {
    return {
      evaluated: false,
      reason: `worker-outcome-unreadable: ${read.error}`,
      waitMs: { ...EMPTY_SAMPLE },
      holdMs: { ...EMPTY_SAMPLE },
      join: { records: 0, both: 0, waitOnly: 0, holdOnly: 0, neither: 0 },
      joinedSpanMs: { ...EMPTY_SAMPLE },
      dominatedBy: "not-evaluated",
      nextAction:
        "worker-outcome 载体读不到 ⇒ 锁的排队/持有两半都无法评估（⛔ 不补零）；先核 .quay/worker-outcome.jsonl 是否存在且可读",
    };
  }
  if (read.records.length === 0) {
    return {
      evaluated: false,
      reason: `worker-outcome-empty: ${read.present ? "file present but 0 parsed records" : "file missing"}`,
      waitMs: { ...EMPTY_SAMPLE },
      holdMs: { ...EMPTY_SAMPLE },
      join: { records: 0, both: 0, waitOnly: 0, holdOnly: 0, neither: 0 },
      joinedSpanMs: { ...EMPTY_SAMPLE },
      dominatedBy: "not-evaluated",
      nextAction: "worker-outcome 没有记录 ⇒ 锁段无读数（⛔ 不补零）；先确认 driver 是否在写该载体",
    };
  }
  const waits: number[] = [];
  const holds: number[] = [];
  const spans: number[] = [];
  let waitAbsent = 0;
  let waitNonNumeric = 0;
  let holdAbsent = 0;
  let holdNonNumeric = 0;
  const join: LockJoin = { records: read.records.length, both: 0, waitOnly: 0, holdOnly: 0, neither: 0 };
  for (const rec of read.records) {
    const rawWait = rec.fan_in_lock_wait_ms;
    const wait = num(rawWait);
    if (rawWait === undefined) waitAbsent++;
    else if (wait === null) waitNonNumeric++;

    const mf = rec.mechanical_fan_in;
    const rawHold = mf && typeof mf === "object" ? (mf as Record<string, unknown>).lockHoldSecs : undefined;
    const holdSecs = num(rawHold);
    const holdMs = holdSecs === null ? null : holdSecs * 1000;
    if (rawHold === undefined) holdAbsent++;
    else if (holdMs === null) holdNonNumeric++;

    if (wait !== null) waits.push(wait);
    if (holdMs !== null) holds.push(holdMs);

    if (wait !== null && holdMs !== null) {
      join.both++;
      spans.push(wait + holdMs);
    } else if (wait !== null) join.waitOnly++;
    else if (holdMs !== null) join.holdOnly++;
    else join.neither++;
  }
  const waitRead = waitAbsent === read.records.length;
  const holdRead = holdAbsent === read.records.length;
  const evaluated = waits.length > 0 || holds.length > 0;
  const reasonParts: string[] = [];
  if (!evaluated) reasonParts.push("no numeric lock sample on any record");
  if (waitRead) reasonParts.push("fan_in_lock_wait_ms absent on every record");
  if (holdRead) reasonParts.push("mechanical_fan_in.lockHoldSecs absent on every record");

  const waitMs = summarize(waits, { absent: waitAbsent, nonNumeric: waitNonNumeric });
  const holdMs = summarize(holds, { absent: holdAbsent, nonNumeric: holdNonNumeric });
  const joinedSpanMs = summarize(spans, { absent: 0, nonNumeric: 0 });

  const waitMean = typeof waitMs.meanMs === "number" ? waitMs.meanMs : null;
  const holdMean = typeof holdMs.meanMs === "number" ? holdMs.meanMs : null;
  let dominatedBy: LockSegment["dominatedBy"] = "not-evaluated";
  if (waitMean !== null && holdMean !== null) {
    // 10× is the separation at which "one half dominates" is worth acting on; inside 10× the two are
    // comparable and BOTH have to be addressed. A stated policy, not a fitted threshold (hard rule 4).
    if (waitMean > holdMean * 10) dominatedBy = "wait";
    else if (holdMean > waitMean * 10) dominatedBy = "hold";
    else dominatedBy = "comparable";
  }
  const nextAction =
    dominatedBy === "wait"
      ? "锁等待主导 ⇒ 这些时间不是干活而是排队：加 worker 并发只会加长队列（先跑 fan-in-queueing-model.ts 读 ρ/λ，再谈并发）"
      : dominatedBy === "hold"
        ? "锁持有主导 ⇒ 锁被长 fan-in 持有：先把持锁段内的 suite/scoped-gate 压下来（那是本报告 topCosts 的对象），不是加并发"
        : dominatedBy === "comparable"
          ? "等待与持有同量级 ⇒ 两半都要处理：先按 topCosts 压缩持锁段，再按 fan-in-queueing-model.ts 的 ρ 决定并发"
          : "锁段读不到（wait 或 hold 有一半无样本）⇒ ⛔ 不推断主导项；先补齐载体再判";

  return {
    evaluated,
    reason: evaluated && reasonParts.length === 0 ? null : `lock-reading-partial: ${reasonParts.join("; ")}`,
    waitMs,
    holdMs,
    join,
    joinedSpanMs,
    dominatedBy,
    nextAction,
  };
}

// ── report ────────────────────────────────────────────────────────────────────────────────────

function topCostsOf(steps: CriticalPathReport["steps"], topN: number): TopCost[] {
  if (!steps.evaluated) return [];
  const rows: TopCost[] = [];
  for (const step of steps.order) {
    const r = steps.byStep[step];
    if (r.samples === 0) continue; // nothing measured ⇒ cannot be a cost entry (⛔ not 0ms)
    const totalMs = typeof r.totalMs === "number" ? r.totalMs : 0;
    if (totalMs <= 0) continue;
    rows.push({
      rank: 0,
      step,
      totalMs,
      shareOfSteps: r.shareOfSteps,
      n: r.n,
      p95: r.p95,
      fail: r.fail,
      nextAction: `${actionFor(step)}${describeBasis(r)}`,
    });
  }
  rows.sort((a, b) => b.totalMs - a.totalMs || a.step.localeCompare(b.step));
  return rows.slice(0, Math.max(0, topN)).map((r, i) => ({ ...r, rank: i + 1 }));
}

export function buildReport(opts: { root: string; topN?: number }): CriticalPathReport {
  const root = path.resolve(opts.root);
  const topN = opts.topN ?? 3;
  const stepTracePath = path.join(root, STEP_TRACE_REL);
  const workerOutcomePath = path.join(root, WORKER_OUTCOME_REL);
  const traceRead = readJsonl(stepTracePath);
  const outcomeRead = readJsonl(workerOutcomePath);

  const steps = buildSteps(traceRead);
  const locks = buildLocks(outcomeRead);
  const topCosts = topCostsOf(steps, topN);

  const nextActions: string[] = [];
  for (const t of topCosts) nextActions.push(`#${t.rank} ${t.step}: ${t.nextAction}`);
  nextActions.push(`locks: ${locks.nextAction}`);

  const reasons: string[] = [];
  if (!steps.evaluated && steps.reason) reasons.push(steps.reason);
  if (!locks.evaluated && locks.reason) reasons.push(locks.reason);

  const notes: string[] = [
    "n 计的是 step-end 记录（不是 step-begin）；openRuns>0 表示有开始却没结束的 run，时长未知而非 0。",
    "steps.totalMeasuredMs 是各步 durationMs 之和，⛔ 不是一次 fan-in 的墙钟跨度：typecheck 与 doc-check 会并发。",
    "locks 的两半来自同一条 worker-outcome 记录（一行 = 一次尝试），⛔ 不按 (task, runId) 配对——常驻 anchor 的 runId 是进程级常量，那样配会跨轮。",
  ];

  return {
    evaluated: steps.evaluated && locks.evaluated,
    reason: reasons.length === 0 ? null : reasons.join(" | "),
    root,
    sources: {
      stepTrace: {
        path: stepTracePath,
        present: traceRead.present,
        records: traceRead.records.length,
        malformed: traceRead.malformed,
      },
      workerOutcome: {
        path: workerOutcomePath,
        present: outcomeRead.present,
        records: outcomeRead.records.length,
        malformed: outcomeRead.malformed,
      },
    },
    steps,
    locks,
    topCosts,
    nextActions,
    notes,
  };
}

const ms = (v: MaybeNum): string => (v === NOT_EVALUATED ? "NOT-EVALUATED" : `${Math.round(v)}ms`);

export function renderHuman(r: CriticalPathReport): string {
  const out: string[] = [];
  out.push(`fan-in-critical-path: ${r.root}`);
  out.push(
    `  evaluated=${r.evaluated}${r.reason ? ` reason=${r.reason}` : ""}  step-trace=${r.sources.stepTrace.records} rec (malformed=${r.sources.stepTrace.malformed})  worker-outcome=${r.sources.workerOutcome.records} rec (malformed=${r.sources.workerOutcome.malformed})`,
  );
  if (r.steps.evaluated) {
    out.push(
      `  steps: ${Object.keys(r.steps.byStep).length} step(s)  measured=${ms(r.steps.totalMeasuredMs)}  fail=${r.steps.fails}  not-evaluated=${r.steps.notEvaluated}  open-runs=${r.steps.openRuns}`,
    );
    for (const step of r.steps.order) {
      const s = r.steps.byStep[step];
      out.push(
        `    ${step.padEnd(28)} n=${String(s.n).padStart(5)} samples=${String(s.samples).padStart(5)} p50=${ms(s.p50).padStart(11)} p95=${ms(s.p95).padStart(11)} max=${ms(s.max).padStart(11)} fail=${s.fail} ne=${s.notEvaluated}`,
      );
    }
  } else {
    out.push(`  steps: NOT-EVALUATED — ${r.steps.reason}`);
  }
  const l = r.locks;
  if (l.evaluated) {
    out.push(
      `  locks: wait n=${l.waitMs.n} p50=${ms(l.waitMs.p50)} p95=${ms(l.waitMs.p95)} max=${ms(l.waitMs.max)} | hold n=${l.holdMs.n} p50=${ms(l.holdMs.p50)} p95=${ms(l.holdMs.p95)} max=${ms(l.holdMs.max)} | join both=${l.join.both} waitOnly=${l.join.waitOnly} holdOnly=${l.join.holdOnly} | dominatedBy=${l.dominatedBy}`,
    );
  } else {
    out.push(`  locks: NOT-EVALUATED — ${l.reason}`);
  }
  if (l.reason && l.evaluated) out.push(`  locks note: ${l.reason}`);
  for (const t of r.topCosts) {
    const share = t.shareOfSteps === NOT_EVALUATED ? "NOT-EVALUATED" : `${t.shareOfSteps.toFixed(1)}%`;
    out.push(`  #${t.rank} ${t.step}: ${ms(t.totalMs)} (${share})`);
  }
  for (const a of r.nextActions) out.push(`  → ${a}`);
  return out.join("\n");
}

const USAGE = `fan-in-critical-path.ts — read-only per-step + lock critical-path reading of the fan-in.

Usage:
  node --experimental-strip-types plugin/scripts/fan-in-critical-path.ts [--root <workspace>]
       [--top <N>] [--json] [--help]

  --root <dir>   workspace root holding .quay/ (default: this script's repo)
  --top <N>      how many costliest steps to name (default 3)
  --json         machine reading instead of the human table

Carriers (read-only):
  <root>/.quay/fan-in-step-trace.jsonl   step-begin / step-end (durationMs, ok)
  <root>/.quay/worker-outcome.jsonl      fan_in_lock_wait_ms + mechanical_fan_in.lockHoldSecs

Exit codes:
  0  evaluated (both halves read)
  2  usage error
  3  NOT-EVALUATED (a carrier missing/unreadable/empty — the JSON says which, ⛔ no zeros)`;

export function main(argv: string[]): number {
  let root: string | null = null;
  let topN = 3;
  let json = false;
  let rootMissingValue = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") helpExit(USAGE);
    else if (a === "--json") json = true;
    else if (a === "--root") {
      const v = argv[++i];
      if (v === undefined || v.startsWith("--")) rootMissingValue = true;
      else root = v;
    } else if (a.startsWith("--root=")) root = a.slice("--root=".length);
    else if (a === "--top") topN = Number(argv[++i]);
    else if (a.startsWith("--top=")) topN = Number(a.slice("--top=".length));
    else {
      process.stderr.write(`fan-in-critical-path: unknown argument: ${a}\n\n${USAGE}\n`);
      return 2;
    }
  }
  if (rootMissingValue) {
    process.stderr.write(`fan-in-critical-path: --root needs a value\n\n${USAGE}\n`);
    return 2;
  }
  if (!Number.isInteger(topN) || topN < 0) {
    process.stderr.write(`fan-in-critical-path: --top must be a non-negative integer\n\n${USAGE}\n`);
    return 2;
  }
  const report = buildReport({ root: root ?? repoRoot(), topN });
  process.stdout.write(`${json ? JSON.stringify(report, null, 2) : renderHuman(report)}\n`);
  return report.evaluated ? 0 : 3;
}

if (isDirectEntrySafe("fan-in-critical-path")) process.exit(main(process.argv.slice(2)));
