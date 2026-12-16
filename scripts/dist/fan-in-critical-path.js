#!/usr/bin/env node
import { createRequire } from "node:module"; const require = createRequire(import.meta.url);

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/fan-in-critical-path.ts
import fs2 from "node:fs";
import path3 from "node:path";

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/dist-stats.ts
var NOT_EVALUATED = "NOT-EVALUATED";
function nearestRankIndex(n, p) {
  return Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1));
}
function percentileOrNull(sorted, p) {
  if (sorted.length === 0) return null;
  return sorted[nearestRankIndex(sorted.length, p)];
}
function percentile(sorted, p) {
  return percentileOrNull(sorted, p) ?? NOT_EVALUATED;
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/gate-script-base.ts
import path from "node:path";
function helpExit(usage) {
  process.stdout.write(usage.endsWith("\n") ? usage : usage + "\n");
  process.exit(0);
}
function isDirectEntry(importMeta, argv1, expectedBase) {
  void importMeta;
  const entry = argv1 || process.argv[1];
  if (!entry) return false;
  return path.basename(entry).replace(/\.(?:js|ts|mjs)$/, "") === expectedBase;
}
function isDirectEntrySafe(expectedBase) {
  try {
    return isDirectEntry(void 0, void 0, expectedBase);
  } catch {
    return false;
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/repo-root.ts
import fs from "node:fs";
import path2 from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
var MAX_DEPTH = 16;
function isProviderRootShape(dir) {
  if (fs.existsSync(path2.join(dir, ".quay", "config.yml"))) return true;
  return fs.existsSync(path2.join(dir, "package.json")) && fs.existsSync(path2.join(dir, "plugin")) && fs.existsSync(path2.join(dir, "scripts", "test.sh"));
}
function repoRoot(startDir = path2.dirname(fileURLToPath(import.meta.url)), opts = {}) {
  let dir = path2.resolve(startDir);
  for (let i = 0; i < MAX_DEPTH; i++) {
    if (opts.strict) {
      if (isProviderRootShape(dir)) return dir;
    } else {
      const hasPkg = fs.existsSync(path2.join(dir, "package.json"));
      if (hasPkg && fs.existsSync(path2.join(dir, "plugin")) && fs.existsSync(path2.join(dir, "scripts", "test.sh"))) {
        return dir;
      }
      if (hasPkg && fs.existsSync(path2.join(dir, ".quay", "config.yml"))) {
        return dir;
      }
      if (fs.existsSync(path2.join(dir, ".git"))) {
        return dir;
      }
    }
    const parent = path2.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (opts.strict) return "";
  try {
    return execFileSync("git", ["rev-parse", "--show-toplevel"], {
      encoding: "utf8",
      timeout: 5e3,
      stdio: ["ignore", "pipe", "ignore"]
    }).trim();
  } catch {
    return process.cwd();
  }
}

// .tmp-dist-publish-worktrees/publish-5xBrmt/scripts/fan-in-critical-path.ts
var STEP_TRACE_REL = path3.join(".quay", "fan-in-step-trace.jsonl");
var WORKER_OUTCOME_REL = path3.join(".quay", "worker-outcome.jsonl");
function readJsonl(file) {
  let text;
  try {
    text = fs2.readFileSync(file, "utf8");
  } catch (e) {
    const present = fs2.existsSync(file);
    return {
      records: [],
      present,
      error: `${present ? "unreadable" : "missing"}: ${e?.message ?? String(e)}`,
      malformed: 0
    };
  }
  const records = [];
  let malformed = 0;
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (t === "") continue;
    try {
      const o = JSON.parse(t);
      if (o && typeof o === "object" && !Array.isArray(o)) records.push(o);
      else malformed++;
    } catch {
      malformed++;
    }
  }
  return { records, present: true, error: null, malformed };
}
function num(v) {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function summarize(samples, counts) {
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
    meanMs: total === null ? NOT_EVALUATED : total / n
  };
}
var EMPTY_SAMPLE = {
  n: 0,
  absent: 0,
  nonNumeric: 0,
  p50: NOT_EVALUATED,
  p95: NOT_EVALUATED,
  max: NOT_EVALUATED,
  totalMs: NOT_EVALUATED,
  meanMs: NOT_EVALUATED
};
var STEP_ACTIONS = [
  [
    /^suite/,
    "suite*: \u5148\u8DD1 plugin/scripts/suite-evidence-report.ts \u53D6\u672C\u8F6E __PERFILE__ \u7684\u6700\u6162\u6587\u4EF6\uFF0C\u628A\u6700\u6162\u7684 2-3 \u4E2A\u6587\u4EF6\u4ECE\u672C\u4EFB\u52A1 scoped \u9762\u79FB\u51FA\u6216\u6362\u6CF3\u9053\uFF1Bsuite-recovery* \u8FDB top \u8BF4\u660E\u7EA2\u540E\u91CD\u8DD1\u5728\u5403\u9884\u7B97\uFF0C\u5148\u770B baseline-red \u5206\u7C7B"
  ],
  [
    /^scoped-gate/,
    "scoped-gate: \u5148\u6838\u672C\u8BFB\u6570\u91CC reason=cache-hit \u7684\u5360\u6BD4\uFF1B\u672A\u547D\u4E2D\u65F6\u5728 worktree \u9884\u8DD1 scripts/test.sh --for-task <id>\uFF0C\u8BA9 fan-in \u76F4\u63A5\u547D\u4E2D worker-premerge \u7F13\u5B58"
  ],
  [
    /^merge-develop/,
    "merge-develop: \u6838 worktree \u843D\u540E develop \u7684\u63D0\u4EA4\u6570\uFF08git -C <wt> rev-list --count HEAD..develop\uFF09\u4E0E\u51B2\u7A81\u9762\uFF1B\u843D\u540E\u8D8A\u591A\u8FD9\u4E00\u6B65\u8D8A\u6162"
  ],
  [
    /^typecheck/,
    "typecheck: \u6838\u662F\u5426\u5BF9\u6574\u4ED3\u91CD\u590D\u8DD1 tsc --noEmit\uFF1B\u82E5 scoped \u95E8\u5DF2\u8986\u76D6 diff \u9762\uFF0C\u6539\u6210\u53EA\u5BF9 diff \u9762\u8DD1"
  ],
  [
    /^doc-check/,
    "doc-check: \u8BFB precommit-guard \u94FE\u91CC\u7684 doc-check \u89E6\u53D1\u6761\u4EF6\uFF08\u591A\u6570\u8017\u65F6\u5728\u6574\u4ED3\u6587\u6863\u94FE\u63A5\u626B\u63CF\uFF09\uFF0C\u6838\u5B83\u662F\u5426\u6309 diff \u589E\u91CF\u8DF3\u8FC7"
  ],
  [
    /^anti-drift/,
    "anti-drift*: \u5224\u5B9A\u9762\u53D6\u81EA\u4EFB\u52A1 Touches\uFF1B\u5148\u6838 Touches \u662F\u5426\u58F0\u660E\u8FC7\u5BBD\uFF08develop...HEAD \u7684\u6587\u4EF6\u8D8A\u591A\u8D8A\u6162\uFF09"
  ],
  [
    /^ff/,
    "ff: fan-in-ff-merge.sh \u7684\u9501\u7ADE\u4E89\u2014\u2014\u628A\u672C\u6B65\u4E0E locks.waitMs \u5BF9\u7167\uFF1Bff \u6162\u800C wait \u4E5F\u6162 = \u6392\u961F\uFF0C\u4E0D\u662F\u5408\u5E76\u672C\u8EAB"
  ],
  [
    /^ac-(gate|precheck)/,
    "ac-gate/ac-precheck: ac-precheck \u8BFB\u7684\u662F worktree \u5185\u7684 tasks/<id>.md\uFF1B\u672A\u52FE\u9009\u7684 AC \u4F1A\u8BA9\u5B83\u91CD\u8DD1\uFF0C\u5148\u5728\u672C\u8F6E\u628A AC \u52FE\u5B8C\u518D\u6D3E fan-in"
  ],
  [
    /^(delta-shadow|dark-axis|baseline-red|develop-red-set|slice-readings)/,
    "in-process \u6B65\uFF08\u4E0D spawn \u5B50\u8FDB\u7A0B\uFF09\uFF1A\u6210\u672C\u4E0A\u9650\u662F\u4E00\u6B21 git diff \u89E3\u6790\uFF1B\u8FDB top \u8BF4\u660E diff \u9762/\u57FA\u7EBF\u96C6\u5F02\u5E38\u5927\uFF0C\u5148\u6838\u8BE5\u4EFB\u52A1\u7684 diff \u9762"
  ],
  [
    /^(worktree-add|branch-delete|quay-snapshot|read-develop|acquire-|merge$|catch-up-develop)/,
    "fan-in \u9AA8\u67B6\u6B65\uFF08worktree/lock/\u5FEB\u7167\uFF09\uFF1A\u5355\u9879\u6210\u672C\u5E94\u8FDC\u5C0F\u4E8E\u5DE5\u4F5C\u6B65\uFF1B\u8FDB top \u8BF4\u660E git worktree \u6216\u9501\u5728\u7B49\u5BBF\u4E3B IO"
  ]
];
var DEFAULT_STEP_ACTION = "\u8BE5\u6B65\u4E0D\u5728\u5DF2\u77E5\u52A8\u4F5C\u8868\uFF1A\u5148\u8BFB\u540C\u4E00 (task, runId) \u7684 .quay/fan-in-<task>-<runId>.log \u4E2D\u8BE5\u6B65\u7684\u8F93\u51FA\uFF0C\u518D\u51B3\u5B9A\u662F\u5426\u503C\u5F97\u4F18\u5316";
function actionFor(step) {
  for (const [re, action] of STEP_ACTIONS) if (re.test(step)) return action;
  return DEFAULT_STEP_ACTION;
}
function describeBasis(r) {
  const p95 = r.p95 === NOT_EVALUATED ? "NOT-EVALUATED" : `${r.p95}ms`;
  const share = r.shareOfSteps === NOT_EVALUATED ? "NOT-EVALUATED" : `${r.shareOfSteps.toFixed(1)}%`;
  return `\uFF08\u4F9D\u636E\uFF1An=${r.n}\uFF0Cp95=${p95}\uFF0C\u5360\u5DF2\u6D4B\u6B65\u65F6 ${share}\uFF0Cfail=${r.fail}\uFF09`;
}
function buildSteps(read) {
  const empty = {
    evaluated: false,
    reason: null,
    nCounts: "step-end",
    byStep: {},
    order: [],
    totalMeasuredMs: NOT_EVALUATED,
    fails: 0,
    notEvaluated: 0,
    openRuns: 0
  };
  if (!read.present || read.error) {
    return { ...empty, reason: `step-trace-unreadable: ${read.error}` };
  }
  const accs = /* @__PURE__ */ new Map();
  const accOf = (step) => {
    let a = accs.get(step);
    if (!a) {
      a = { durations: [], begins: 0, n: 0, notEvaluated: 0, fail: 0, okNotEvaluated: 0 };
      accs.set(step, a);
    }
    return a;
  };
  for (const rec of read.records) {
    const step = rec.step;
    if (typeof step !== "string" || step === "") continue;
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
      reason: `step-trace-empty: ${read.records.length} record(s) parsed, 0 carrying a step field and event step-begin/step-end`
    };
  }
  const measuredTotals = /* @__PURE__ */ new Map();
  for (const [step, a] of accs) measuredTotals.set(step, a.durations.reduce((x, y) => x + y, 0));
  const grandTotal = [...measuredTotals.values()].reduce((x, y) => x + y, 0);
  const byStep = {};
  let fails = 0;
  let notEvaluated = 0;
  let openRuns = 0;
  for (const step of [...accs.keys()].sort()) {
    const a = accs.get(step);
    const total = a.durations.reduce((x, y) => x + y, 0);
    const rd = summarize(a.durations, { absent: 0, nonNumeric: a.notEvaluated });
    const share = a.durations.length === 0 || grandTotal <= 0 ? NOT_EVALUATED : total / grandTotal * 100;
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
      shareOfSteps: share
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
    openRuns
  };
}
function buildLocks(read) {
  if (!read.present || read.error) {
    return {
      evaluated: false,
      reason: `worker-outcome-unreadable: ${read.error}`,
      waitMs: { ...EMPTY_SAMPLE },
      holdMs: { ...EMPTY_SAMPLE },
      join: { records: 0, both: 0, waitOnly: 0, holdOnly: 0, neither: 0 },
      joinedSpanMs: { ...EMPTY_SAMPLE },
      dominatedBy: "not-evaluated",
      nextAction: "worker-outcome \u8F7D\u4F53\u8BFB\u4E0D\u5230 \u21D2 \u9501\u7684\u6392\u961F/\u6301\u6709\u4E24\u534A\u90FD\u65E0\u6CD5\u8BC4\u4F30\uFF08\u26D4 \u4E0D\u8865\u96F6\uFF09\uFF1B\u5148\u6838 .quay/worker-outcome.jsonl \u662F\u5426\u5B58\u5728\u4E14\u53EF\u8BFB"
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
      nextAction: "worker-outcome \u6CA1\u6709\u8BB0\u5F55 \u21D2 \u9501\u6BB5\u65E0\u8BFB\u6570\uFF08\u26D4 \u4E0D\u8865\u96F6\uFF09\uFF1B\u5148\u786E\u8BA4 driver \u662F\u5426\u5728\u5199\u8BE5\u8F7D\u4F53"
    };
  }
  const waits = [];
  const holds = [];
  const spans = [];
  let waitAbsent = 0;
  let waitNonNumeric = 0;
  let holdAbsent = 0;
  let holdNonNumeric = 0;
  const join = { records: read.records.length, both: 0, waitOnly: 0, holdOnly: 0, neither: 0 };
  for (const rec of read.records) {
    const rawWait = rec.fan_in_lock_wait_ms;
    const wait = num(rawWait);
    if (rawWait === void 0) waitAbsent++;
    else if (wait === null) waitNonNumeric++;
    const mf = rec.mechanical_fan_in;
    const rawHold = mf && typeof mf === "object" ? mf.lockHoldSecs : void 0;
    const holdSecs = num(rawHold);
    const holdMs2 = holdSecs === null ? null : holdSecs * 1e3;
    if (rawHold === void 0) holdAbsent++;
    else if (holdMs2 === null) holdNonNumeric++;
    if (wait !== null) waits.push(wait);
    if (holdMs2 !== null) holds.push(holdMs2);
    if (wait !== null && holdMs2 !== null) {
      join.both++;
      spans.push(wait + holdMs2);
    } else if (wait !== null) join.waitOnly++;
    else if (holdMs2 !== null) join.holdOnly++;
    else join.neither++;
  }
  const waitRead = waitAbsent === read.records.length;
  const holdRead = holdAbsent === read.records.length;
  const evaluated = waits.length > 0 || holds.length > 0;
  const reasonParts = [];
  if (!evaluated) reasonParts.push("no numeric lock sample on any record");
  if (waitRead) reasonParts.push("fan_in_lock_wait_ms absent on every record");
  if (holdRead) reasonParts.push("mechanical_fan_in.lockHoldSecs absent on every record");
  const waitMs = summarize(waits, { absent: waitAbsent, nonNumeric: waitNonNumeric });
  const holdMs = summarize(holds, { absent: holdAbsent, nonNumeric: holdNonNumeric });
  const joinedSpanMs = summarize(spans, { absent: 0, nonNumeric: 0 });
  const waitMean = typeof waitMs.meanMs === "number" ? waitMs.meanMs : null;
  const holdMean = typeof holdMs.meanMs === "number" ? holdMs.meanMs : null;
  let dominatedBy = "not-evaluated";
  if (waitMean !== null && holdMean !== null) {
    if (waitMean > holdMean * 10) dominatedBy = "wait";
    else if (holdMean > waitMean * 10) dominatedBy = "hold";
    else dominatedBy = "comparable";
  }
  const nextAction = dominatedBy === "wait" ? "\u9501\u7B49\u5F85\u4E3B\u5BFC \u21D2 \u8FD9\u4E9B\u65F6\u95F4\u4E0D\u662F\u5E72\u6D3B\u800C\u662F\u6392\u961F\uFF1A\u52A0 worker \u5E76\u53D1\u53EA\u4F1A\u52A0\u957F\u961F\u5217\uFF08\u5148\u8DD1 fan-in-queueing-model.ts \u8BFB \u03C1/\u03BB\uFF0C\u518D\u8C08\u5E76\u53D1\uFF09" : dominatedBy === "hold" ? "\u9501\u6301\u6709\u4E3B\u5BFC \u21D2 \u9501\u88AB\u957F fan-in \u6301\u6709\uFF1A\u5148\u628A\u6301\u9501\u6BB5\u5185\u7684 suite/scoped-gate \u538B\u4E0B\u6765\uFF08\u90A3\u662F\u672C\u62A5\u544A topCosts \u7684\u5BF9\u8C61\uFF09\uFF0C\u4E0D\u662F\u52A0\u5E76\u53D1" : dominatedBy === "comparable" ? "\u7B49\u5F85\u4E0E\u6301\u6709\u540C\u91CF\u7EA7 \u21D2 \u4E24\u534A\u90FD\u8981\u5904\u7406\uFF1A\u5148\u6309 topCosts \u538B\u7F29\u6301\u9501\u6BB5\uFF0C\u518D\u6309 fan-in-queueing-model.ts \u7684 \u03C1 \u51B3\u5B9A\u5E76\u53D1" : "\u9501\u6BB5\u8BFB\u4E0D\u5230\uFF08wait \u6216 hold \u6709\u4E00\u534A\u65E0\u6837\u672C\uFF09\u21D2 \u26D4 \u4E0D\u63A8\u65AD\u4E3B\u5BFC\u9879\uFF1B\u5148\u8865\u9F50\u8F7D\u4F53\u518D\u5224";
  return {
    evaluated,
    reason: evaluated && reasonParts.length === 0 ? null : `lock-reading-partial: ${reasonParts.join("; ")}`,
    waitMs,
    holdMs,
    join,
    joinedSpanMs,
    dominatedBy,
    nextAction
  };
}
function topCostsOf(steps, topN) {
  if (!steps.evaluated) return [];
  const rows = [];
  for (const step of steps.order) {
    const r = steps.byStep[step];
    if (r.samples === 0) continue;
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
      nextAction: `${actionFor(step)}${describeBasis(r)}`
    });
  }
  rows.sort((a, b) => b.totalMs - a.totalMs || a.step.localeCompare(b.step));
  return rows.slice(0, Math.max(0, topN)).map((r, i) => ({ ...r, rank: i + 1 }));
}
function buildReport(opts) {
  const root = path3.resolve(opts.root);
  const topN = opts.topN ?? 3;
  const stepTracePath = path3.join(root, STEP_TRACE_REL);
  const workerOutcomePath = path3.join(root, WORKER_OUTCOME_REL);
  const traceRead = readJsonl(stepTracePath);
  const outcomeRead = readJsonl(workerOutcomePath);
  const steps = buildSteps(traceRead);
  const locks = buildLocks(outcomeRead);
  const topCosts = topCostsOf(steps, topN);
  const nextActions = [];
  for (const t of topCosts) nextActions.push(`#${t.rank} ${t.step}: ${t.nextAction}`);
  nextActions.push(`locks: ${locks.nextAction}`);
  const reasons = [];
  if (!steps.evaluated && steps.reason) reasons.push(steps.reason);
  if (!locks.evaluated && locks.reason) reasons.push(locks.reason);
  const notes = [
    "n \u8BA1\u7684\u662F step-end \u8BB0\u5F55\uFF08\u4E0D\u662F step-begin\uFF09\uFF1BopenRuns>0 \u8868\u793A\u6709\u5F00\u59CB\u5374\u6CA1\u7ED3\u675F\u7684 run\uFF0C\u65F6\u957F\u672A\u77E5\u800C\u975E 0\u3002",
    "steps.totalMeasuredMs \u662F\u5404\u6B65 durationMs \u4E4B\u548C\uFF0C\u26D4 \u4E0D\u662F\u4E00\u6B21 fan-in \u7684\u5899\u949F\u8DE8\u5EA6\uFF1Atypecheck \u4E0E doc-check \u4F1A\u5E76\u53D1\u3002",
    "locks \u7684\u4E24\u534A\u6765\u81EA\u540C\u4E00\u6761 worker-outcome \u8BB0\u5F55\uFF08\u4E00\u884C = \u4E00\u6B21\u5C1D\u8BD5\uFF09\uFF0C\u26D4 \u4E0D\u6309 (task, runId) \u914D\u5BF9\u2014\u2014\u5E38\u9A7B anchor \u7684 runId \u662F\u8FDB\u7A0B\u7EA7\u5E38\u91CF\uFF0C\u90A3\u6837\u914D\u4F1A\u8DE8\u8F6E\u3002"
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
        malformed: traceRead.malformed
      },
      workerOutcome: {
        path: workerOutcomePath,
        present: outcomeRead.present,
        records: outcomeRead.records.length,
        malformed: outcomeRead.malformed
      }
    },
    steps,
    locks,
    topCosts,
    nextActions,
    notes
  };
}
var ms = (v) => v === NOT_EVALUATED ? "NOT-EVALUATED" : `${Math.round(v)}ms`;
function renderHuman(r) {
  const out = [];
  out.push(`fan-in-critical-path: ${r.root}`);
  out.push(
    `  evaluated=${r.evaluated}${r.reason ? ` reason=${r.reason}` : ""}  step-trace=${r.sources.stepTrace.records} rec (malformed=${r.sources.stepTrace.malformed})  worker-outcome=${r.sources.workerOutcome.records} rec (malformed=${r.sources.workerOutcome.malformed})`
  );
  if (r.steps.evaluated) {
    out.push(
      `  steps: ${Object.keys(r.steps.byStep).length} step(s)  measured=${ms(r.steps.totalMeasuredMs)}  fail=${r.steps.fails}  not-evaluated=${r.steps.notEvaluated}  open-runs=${r.steps.openRuns}`
    );
    for (const step of r.steps.order) {
      const s = r.steps.byStep[step];
      out.push(
        `    ${step.padEnd(28)} n=${String(s.n).padStart(5)} samples=${String(s.samples).padStart(5)} p50=${ms(s.p50).padStart(11)} p95=${ms(s.p95).padStart(11)} max=${ms(s.max).padStart(11)} fail=${s.fail} ne=${s.notEvaluated}`
      );
    }
  } else {
    out.push(`  steps: NOT-EVALUATED \u2014 ${r.steps.reason}`);
  }
  const l = r.locks;
  if (l.evaluated) {
    out.push(
      `  locks: wait n=${l.waitMs.n} p50=${ms(l.waitMs.p50)} p95=${ms(l.waitMs.p95)} max=${ms(l.waitMs.max)} | hold n=${l.holdMs.n} p50=${ms(l.holdMs.p50)} p95=${ms(l.holdMs.p95)} max=${ms(l.holdMs.max)} | join both=${l.join.both} waitOnly=${l.join.waitOnly} holdOnly=${l.join.holdOnly} | dominatedBy=${l.dominatedBy}`
    );
  } else {
    out.push(`  locks: NOT-EVALUATED \u2014 ${l.reason}`);
  }
  if (l.reason && l.evaluated) out.push(`  locks note: ${l.reason}`);
  for (const t of r.topCosts) {
    const share = t.shareOfSteps === NOT_EVALUATED ? "NOT-EVALUATED" : `${t.shareOfSteps.toFixed(1)}%`;
    out.push(`  #${t.rank} ${t.step}: ${ms(t.totalMs)} (${share})`);
  }
  for (const a of r.nextActions) out.push(`  \u2192 ${a}`);
  return out.join("\n");
}
var USAGE = `fan-in-critical-path.ts \u2014 read-only per-step + lock critical-path reading of the fan-in.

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
  3  NOT-EVALUATED (a carrier missing/unreadable/empty \u2014 the JSON says which, \u26D4 no zeros)`;
function main(argv) {
  let root = null;
  let topN = 3;
  let json = false;
  let rootMissingValue = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--help" || a === "-h") helpExit(USAGE);
    else if (a === "--json") json = true;
    else if (a === "--root") {
      const v = argv[++i];
      if (v === void 0 || v.startsWith("--")) rootMissingValue = true;
      else root = v;
    } else if (a.startsWith("--root=")) root = a.slice("--root=".length);
    else if (a === "--top") topN = Number(argv[++i]);
    else if (a.startsWith("--top=")) topN = Number(a.slice("--top=".length));
    else {
      process.stderr.write(`fan-in-critical-path: unknown argument: ${a}

${USAGE}
`);
      return 2;
    }
  }
  if (rootMissingValue) {
    process.stderr.write(`fan-in-critical-path: --root needs a value

${USAGE}
`);
    return 2;
  }
  if (!Number.isInteger(topN) || topN < 0) {
    process.stderr.write(`fan-in-critical-path: --top must be a non-negative integer

${USAGE}
`);
    return 2;
  }
  const report = buildReport({ root: root ?? repoRoot(), topN });
  process.stdout.write(`${json ? JSON.stringify(report, null, 2) : renderHuman(report)}
`);
  return report.evaluated ? 0 : 3;
}
if (isDirectEntrySafe("fan-in-critical-path")) process.exit(main(process.argv.slice(2)));
export {
  NOT_EVALUATED,
  STEP_ACTIONS,
  STEP_TRACE_REL,
  WORKER_OUTCOME_REL,
  actionFor,
  buildLocks,
  buildReport,
  buildSteps,
  main,
  percentile,
  readJsonl,
  renderHuman,
  summarize
};
