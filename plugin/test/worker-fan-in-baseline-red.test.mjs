// @test-group serial
// worker-fan-in-baseline-red.test.mjs — gap-fanin-suite-gate-no-baseline-equivalent-exception
//
// WHAT IS UNDER TEST: the **baseline-equivalence exemption** of fan-in's suite step
// (`plugin/scripts/worker-fan-in.ts`) plus its circuit breaker (consumed by `worker-driver.ts`).
//
// THE DEFECT (quay-fleet, 2026-10-12): fan-in's suite step had exactly two outcomes — all-green / red.
// There was no third档 "this red set is verbatim-equal to the develop baseline red set ⇒ pre-existing,
// not introduced by this task, allowed to continue". Three tasks each fixed one of three pre-existing
// reds on the same develop, each independently verified with zero regression — and none could make its
// own `node --test` exit 0, because the other two reds were still there. They were mutually landing
// gates: whoever landed first was blocked by the other two.
//
// THE MECHANISM: on a red suite, fan-in starts a detached worktree @ mergeTarget, reruns the SAME
// failing test files there, and compares the two failure-signature sets verbatim:
//   task ⊆ baseline            ⇒ exempt (continue to typecheck/ff);
//   task-only red / changed text ⇒ hard red (⛔ no gate relaxed).
//
// FALSIFIABILITY: the negative controls below are the "能取假" halves — a task-introduced red and a
// changed assertion text must BOTH stay hard-red; if the exemption were a blanket "ignore reds" they
// would pass. The e2e tests drive the REAL `runMechanicalFanIn` against a real temp git repo (worktree
// creation, merge, anti-drift, ac-gate, flip, ff all run for real) — only the suite/rerun commands are
// stubbed, because those are the seam the mechanism reads.
//
// Run:
//   node --test plugin/test/worker-fan-in-baseline-red.test.mjs
//   bash scripts/test.sh --for-task gap-fanin-suite-gate-no-baseline-equivalent-exception --allow-thin

import { test } from "node:test";
import { FIXTURE_SUITE_SILENCE_MS } from "./helpers/fixture-silence-budget.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import {
  runMechanicalFanIn,
  parseFailureSignatures,
  compareFailureSignatures,
  failureSignatureSetKey,
  decideBaselineRedCircuitBreaker,
  readBaselineRedRounds,
  baselineRedDeadlockReading,
  probeBlockedRedPoints,
  BASELINE_RED_ROUNDS_REL,
  readStaticGateFailure,
  staticGateReason,
  staticGateNextStep,
} from "../scripts/worker-fan-in.ts";
import {
  judgeRetryExemption,
  decideExitedNotLandedAction,
  exitedNotLandedStopNote,
  buildBlockerSection,
} from "../scripts/worker-driver.ts";
// gap-ac8-production-surface-billed-per-task — the registry + splitter live in the red-parsing leaf.
import { splitAttributableFailures } from "../scripts/runner-red-parse.ts";
import { formatExitedNotLandedReason } from "../scripts/driver-filters.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const FF_MERGE_MODULE = path.join(REPO, "packages", "quay", "src", "fan-in", "ff-merge.ts");
const SLOT_LIB = path.join(REPO, "plugin", "scripts", "suite-slot-lib.sh");

const CODE_FILE = "src/feature.js";

// ── 失败日志夹具的构造（与生产 `__PERFILE__ … passed=false` + 紧随其后的 AssertionError 同形）───────
/** A suite-log body for one failing file: `__PERFILE__ … passed=false` + an AssertionError line. */
function redLog(file, assertion) {
  return `__PERFILE__ duration_ms=1 ${file} passed=false end_ms=1\n  AssertionError [ERR_ASSERTION]: ${assertion}\n`;
}
/** A `bash -c` argv that prints `log` (each line verbatim, real newlines) on stdout and exits `code`. */
function emit(log, code) {
  const args = log.split("\n").map((l) => `'${l.replace(/'/g, `'\\''`)}'`).join(" ");
  return ["bash", "-c", `printf '%s\\n' ${args}; exit ${code}`];
}

// ── 单元：签名解析（绝对路径按各自 root 归一 ⇒ 两棵树上的同一红点逐字相同）─────────────────────────
test("unit — parseFailureSignatures normalizes absolute paths by their own root (the same red point on two trees)", () => {
  const onTask = parseFailureSignatures(redLog("/wt/repo/plugin/test/a.test.mjs", "a is broken"), "/wt/repo");
  const onBase = parseFailureSignatures(redLog("/base/worktrees/x/plugin/test/a.test.mjs", "a is broken"), "/base/worktrees/x");
  assert.equal(onTask.evaluated, true);
  assert.equal(onBase.evaluated, true);
  assert.deepEqual(onTask.signatures, [{ file: "plugin/test/a.test.mjs", text: "a is broken" }]);
  assert.deepEqual(onBase.signatures, onTask.signatures);
});

test("unit — parseFailureSignatures is three-valued: a failure line with no resolvable identity is NOT 'evaluated, zero signatures'", () => {
  const empty = parseFailureSignatures("", "/wt");
  assert.equal(empty.evaluated, false);
  assert.equal(empty.reason, "empty-suite-log");
  const noFailure = parseFailureSignatures("all good\n# fail 0\n", "/wt");
  assert.equal(noFailure.evaluated, false);
  assert.equal(noFailure.reason, "no-failure-signature-lines");
  // A __PERFILE__ passed=false whose absolute path is NOT under the given root ⇒ identity unresolvable
  // ⇒ the WHOLE parse is not-evaluated (a partially-resolved set would silently drop that red point and
  // produce a false exemption).
  const unresolvable = parseFailureSignatures(redLog("/somewhere/else/a.test.mjs", "x"), "/wt/repo");
  assert.equal(unresolvable.evaluated, false);
  assert.match(unresolvable.reason, /identity unresolvable/);
  // …and the strictness is whole-parse: one unresolvable line next to a resolvable one is still not-evaluated.
  const mixed = parseFailureSignatures(
    redLog("plugin/test/ok.test.mjs", "fine") + redLog("/somewhere/else/a.test.mjs", "x"), "/wt/repo",
  );
  assert.equal(mixed.evaluated, false, "a mixed log must not silently drop the unresolvable red point");
});

// ── AC1 正控：两个任务分支各修一个既存红 ⇒ 两者都判 exempt（既存红点集合逐字不变）──────────────────
test("AC1 (positive control) — two task branches each fixing ONE pre-existing red both read exempt: each task's red set is a subset of the develop baseline red set", () => {
  // develop's red set (the same baseline for both):
  const baseline = parseFailureSignatures(
    redLog("plugin/test/r1.test.mjs", "r1 is broken") + redLog("plugin/test/r2.test.mjs", "r2 is broken"),
    "/wt/repo",
  );
  assert.equal(baseline.evaluated, true);
  // task A fixed R1 ⇒ its merged tree still shows R2 red. Rerunning R2's file on develop reproduces R2.
  const taskA = parseFailureSignatures(redLog("plugin/test/r2.test.mjs", "r2 is broken"), "/wt/repo");
  const vA = compareFailureSignatures(taskA.signatures, baseline.signatures);
  assert.equal(vA.kind, "exempt", `task A must be exempt, got ${JSON.stringify(vA)}`);
  // task B fixed R2 ⇒ its merged tree still shows R1 red.
  const taskB = parseFailureSignatures(redLog("plugin/test/r1.test.mjs", "r1 is broken"), "/wt/repo");
  const vB = compareFailureSignatures(taskB.signatures, baseline.signatures);
  assert.equal(vB.kind, "exempt", `task B must be exempt, got ${JSON.stringify(vB)}`);
  // The A/B is verbatim: a changed number inside the text changes the signature.
  const taskB2 = parseFailureSignatures(redLog("plugin/test/r1.test.mjs", "r1 is broken in 3 places"), "/wt/repo");
  assert.equal(compareFailureSignatures(taskB2.signatures, baseline.signatures).kind, "hard-red");
});

// ── AC2 负控：任务分支自己新增了一个不在既存红点集合里的失败 ⇒ 不得被豁免 ─────────────────────────
test("AC2 (negative control) — a failure the task branch itself introduced is NOT exempt (task-introduced-red)", () => {
  const baseline = parseFailureSignatures(redLog("plugin/test/r2.test.mjs", "r2 is broken"), "/wt/repo");
  const task = parseFailureSignatures(
    redLog("plugin/test/r2.test.mjs", "r2 is broken") + redLog("plugin/test/mine.test.mjs", "my new test fails"),
    "/wt/repo",
  );
  const v = compareFailureSignatures(task.signatures, baseline.signatures);
  assert.equal(v.kind, "hard-red");
  assert.equal(v.reason, "task-introduced-red");
  assert.deepEqual(v.added.map((a) => a.file), ["plugin/test/mine.test.mjs"]);
  assert.deepEqual(v.changed, []);
});

// ── AC3 负控：既存红点的断言文本变化（测试 id 相同）⇒ 不得被当成「同一个」──────────────────────────
test("AC3 (negative control) — the SAME test id with a CHANGED assertion text is NOT the same red point (changed-assertion)", () => {
  const baseline = parseFailureSignatures(redLog("plugin/test/r2.test.mjs", "r2 is broken"), "/wt/repo");
  const task = parseFailureSignatures(redLog("plugin/test/r2.test.mjs", "r2 is broken — now with detail"), "/wt/repo");
  const v = compareFailureSignatures(task.signatures, baseline.signatures);
  assert.equal(v.kind, "hard-red");
  assert.equal(v.reason, "changed-assertion");
  assert.deepEqual(v.changed, [{ file: "plugin/test/r2.test.mjs", baselineText: "r2 is broken", taskText: "r2 is broken — now with detail" }]);
  assert.deepEqual(v.added, [], "a changed text must be reported as `changed`, NOT folded into `added`");
});

// ── AC4 正控：连续 N 轮同一签名 ⇒ 停止自动重派 + 可读的「循环死锁」诊断 ─────────────────────────────
test("AC4 (circuit breaker) — N consecutive rounds with the SAME signature stop the redispatch and produce a readable loop-deadlock diagnostic naming the peer tasks", () => {
  const sig = failureSignatureSetKey([{ file: "plugin/test/r2.test.mjs", text: "r2 is broken" }]);
  const prior = [
    { task: "T", signature: sig, ts: 100, blocked: ["plugin/test/r2.test.mjs"] },
    { task: "T", signature: sig, ts: 200, blocked: ["plugin/test/r2.test.mjs"] },
  ];
  const current = { task: "T", signature: sig, ts: 300, blocked: ["plugin/test/r2.test.mjs"] };
  const peers = [{ task: "U", signature: sig, ts: 250, blocked: ["plugin/test/r2.test.mjs"] }];
  // cap 3: three consecutive identical-signature rounds ⇒ stop. The probes are the measurement the
  // caller made at decision time — here every blocked red point still exits non-zero (still red).
  const stop = decideBaselineRedCircuitBreaker(prior, current, 3, peers, [{ point: "plugin/test/r2.test.mjs", exit: 1 }]);
  assert.equal(stop.kind, "stop-terminal");
  assert.equal(stop.basis, "confirmed-deadlock");
  assert.equal(stop.consecutive, 3);
  assert.deepEqual(stop.peers, ["U"]);
  assert.match(stop.diagnostic, /LOOP DEADLOCK/);
  assert.match(stop.diagnostic, /task T/);
  assert.match(stop.diagnostic, /\bU\b/, "the diagnostic must name the peer task sharing the signature");
  assert.match(stop.diagnostic, /Suggested resolution/, "a suggested landing order must be present");
  assert.match(stop.diagnostic, /NOT relaxed/, "the diagnostic must state the gates were not relaxed");
  // Below the cap ⇒ continue (a DIFFERENT signature also resets the streak).
  assert.equal(decideBaselineRedCircuitBreaker([prior[1]], current, 3, []).kind, "continue");
  const otherSig = failureSignatureSetKey([{ file: "plugin/test/other.test.mjs", text: "x" }]);
  const reset = decideBaselineRedCircuitBreaker(
    [{ task: "T", signature: otherSig, ts: 250, blocked: [] }],
    current, 2, [],
  );
  assert.equal(reset.kind, "continue", "a changed signature is a different wall — the streak must reset");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-baseline-red-breaker-cannot-distinguish-reanchor —— 断路器必须区分「陈旧红集（欠 re-anchor）」与
// 「确认死锁」。三个臂各自一条测试（AC1 正臂 + 多点聚合 / AC2 null+空 / AC3 新鲜测量 + 有界超时）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════
const CB_SIG = failureSignatureSetKey([{ file: "plugin/test/r2.test.mjs", text: "r2 is broken" }]);
const CB_PRIOR = [
  { task: "T", signature: CB_SIG, ts: 100, blocked: ["plugin/test/r2.test.mjs"] },
  { task: "T", signature: CB_SIG, ts: 200, blocked: ["plugin/test/r2.test.mjs"] },
];
const CB_CURRENT = { task: "T", signature: CB_SIG, ts: 300, blocked: ["plugin/test/r2.test.mjs"] };

// ── AC1 正臂①：任一被挡 point 此刻 exit 0 ⇒ re-anchor（不是死锁），诊断点名该 point ─────────────────
test("AC1/① — a blocked red point whose checker now exits 0 is a STALE red set: verdict re-anchor, diagnostic says 欠 re-anchor and names the point", () => {
  const v = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], [{ point: "plugin/test/r2.test.mjs", exit: 0 }]);
  assert.equal(v.kind, "re-anchor", "exit 0 means the recorded red set is stale — it must NOT be reported as a deadlock");
  assert.deepEqual(v.stalePoints, ["plugin/test/r2.test.mjs"]);
  assert.match(v.diagnostic, /欠 re-anchor/);
  assert.match(v.diagnostic, /不是死锁/);
  assert.match(v.diagnostic, /plugin\/test\/r2\.test\.mjs/, "the stale point must be named verbatim");
  assert.equal(v.diagnostic.includes("LOOP DEADLOCK"), false, "a stale red set must never carry the deadlock verdict token");
  const literal = `kind=${v.kind} basis=(none) stalePoints=${JSON.stringify(v.stalePoints)}`;
  console.log(`[AC1/①] ${literal}`);
});

// ── AC1 正臂（多点混合，单独一条）：一个 0 + 一个非 0 ⇒ 仍是 re-anchor（0 压过非 0）────────────────
test("AC1/① multi-point aggregation — one point exit 0 mixed with one point exit 1 STILL yields re-anchor (0 outranks non-zero), and both points are reported", () => {
  const prior = [
    { task: "T2", signature: CB_SIG, ts: 100, blocked: ["plugin/test/r2.test.mjs", "plugin/test/r3.test.mjs"] },
    { task: "T2", signature: CB_SIG, ts: 200, blocked: ["plugin/test/r2.test.mjs", "plugin/test/r3.test.mjs"] },
  ];
  const current = { task: "T2", signature: CB_SIG, ts: 300, blocked: ["plugin/test/r2.test.mjs", "plugin/test/r3.test.mjs"] };
  const probes = [
    { point: "plugin/test/r2.test.mjs", exit: 0 },
    { point: "plugin/test/r3.test.mjs", exit: 1 },
  ];
  const v = decideBaselineRedCircuitBreaker(prior, current, 3, [], probes);
  assert.equal(v.kind, "re-anchor", "ONE stale red point is enough: the red set is no longer the same set");
  assert.deepEqual(v.stalePoints, ["plugin/test/r2.test.mjs"]);
  assert.deepEqual(v.probes, probes, "per-point results are carried verbatim (no folding into one value)");
  assert.match(v.diagnostic, /plugin\/test\/r2\.test\.mjs/, "the stale point is named");
  assert.match(v.diagnostic, /plugin\/test\/r3\.test\.mjs=exit 1/, "the still-red point is named with its own exit");
  // Negative control on the aggregation order: flip it so BOTH are non-zero ⇒ confirmed deadlock (③).
  const bothRed = decideBaselineRedCircuitBreaker(prior, current, 3, [], [
    { point: "plugin/test/r2.test.mjs", exit: 1 },
    { point: "plugin/test/r3.test.mjs", exit: 2 },
  ]);
  assert.equal(bothRed.kind, "stop-terminal");
  assert.equal(bothRed.basis, "confirmed-deadlock");
  assert.match(bothRed.diagnostic, /LOOP DEADLOCK/);
  console.log(`[AC1/① multi] mixed kind=${v.kind} stale=${JSON.stringify(v.stalePoints)} | both-nonzero kind=${bothRed.kind} basis=${bothRed.basis}`);
});

// ── AC1 正臂③：全部非 0 ⇒ stop-terminal + 现有 LOOP DEADLOCK 诊断（逐字读数与②对比用）──────────────
test("AC1/③ — every blocked point still exits non-zero ⇒ stop-terminal with the existing LOOP DEADLOCK diagnostic", () => {
  const v = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], [{ point: "plugin/test/r2.test.mjs", exit: 1 }]);
  assert.equal(v.kind, "stop-terminal");
  assert.equal(v.basis, "confirmed-deadlock");
  assert.match(v.diagnostic, /LOOP DEADLOCK/);
  assert.equal(v.diagnostic.includes("未评估"), false, "a measured deadlock must not also claim 未评估");
  console.log(`[AC1/③] kind=${v.kind} basis=${v.basis} diagnostic=${JSON.stringify(v.diagnostic)}`);
});

// ── AC2 负臂（单独一条）：probes 为空 / 含 exit null 且无 0 ⇒ stop-terminal + 未评估，⛔ 无死锁判词 ────
test("AC2 — an empty probe list or an unevaluable (null) probe stops WITHOUT claiming a deadlock: diagnostic says 未评估 and never LOOP DEADLOCK, and is verbatim-different from both the exit-0 and the all-non-zero arms", () => {
  const empty = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], []);
  const nullProbe = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], [{ point: "plugin/test/r2.test.mjs", exit: null }]);
  const mixedNull = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], [
    { point: "plugin/test/r2.test.mjs", exit: 1 },
    { point: "plugin/test/r3.test.mjs", exit: null },
  ]);
  for (const [label, v] of [["empty", empty], ["null", nullProbe], ["mixed-null", mixedNull]]) {
    assert.equal(v.kind, "stop-terminal", `${label}: stop (no redispatch) but do NOT claim a deadlock`);
    assert.equal(v.basis, "not-evaluated", `${label}: the reading basis must be a distinct value, not a string sniff`);
    assert.match(v.diagnostic, /未评估/, `${label}: the diagnostic must say 未评估`);
    assert.equal(v.diagnostic.includes("LOOP DEADLOCK"), false, `${label}: an unmeasured breaker must never print the deadlock verdict`);
  }
  // ⛔ 优先级：0 压过 null（陈旧已被证实 ⇒ 重锚是安全动作），空数组按 null 处理、不回落成 ③。
  const zeroBeatsNull = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], [
    { point: "plugin/test/r2.test.mjs", exit: 0 },
    { point: "plugin/test/r3.test.mjs", exit: null },
  ]);
  assert.equal(zeroBeatsNull.kind, "re-anchor", "0 must outrank null");
  // 三侧逐字读数（不同形是断言，不是印象）：
  const zeroArm = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], [{ point: "plugin/test/r2.test.mjs", exit: 0 }]);
  const nonzeroArm = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], [{ point: "plugin/test/r2.test.mjs", exit: 1 }]);
  assert.notEqual(nullProbe.diagnostic, zeroArm.diagnostic, "null arm must differ verbatim from the exit-0 arm");
  assert.notEqual(nullProbe.diagnostic, nonzeroArm.diagnostic, "null arm must differ verbatim from the all-non-zero arm");
  assert.notEqual(empty.diagnostic, nullProbe.diagnostic, "empty vs null-probe: the cause must stay distinguishable");
  console.log(`[AC2] zero-exit     : ${JSON.stringify(zeroArm.diagnostic)}`);
  console.log(`[AC2] null-probe    : ${JSON.stringify(nullProbe.diagnostic)}`);
  console.log(`[AC2] empty-probes  : ${JSON.stringify(empty.diagnostic)}`);
  console.log(`[AC2] all-non-zero  : ${JSON.stringify(nonzeroArm.diagnostic)}`);
});

// ── AC3：新鲜测量 + 有界超时 —— 注入一个必然超时的 checker ⇒ exit null（⛔ 不抛、⛔ 不当成仍然红）────
test("AC3 — the decision-time probe runs the point's own checker with a wall-clock bound; a checker that never returns yields exit:null (未评估), never an exception and never 'still red'", () => {
  const t0 = Date.now();
  const probes = probeBlockedRedPoints(
    process.cwd(),
    ["plugin/test/r2.test.mjs", "plugin/test/r3.test.mjs"],
    // 必然超时的 checker：sleep 30 远超 200ms 上限。没有 {files} ⇒ 每个 point 跑同一条命令。
    { probeCommand: ["bash", "-c", "sleep 30"], probeTimeoutMs: 200 },
  );
  const wall = Date.now() - t0;
  assert.equal(probes.length, 2);
  for (const p of probes) assert.equal(p.exit, null, "a timed-out checker is 未评估 — NOT 0 (green) and NOT 1 (still red)");
  assert.ok(wall < 10_000, `the probe must be bounded by its wall-clock limit (took ${wall}ms)`);
  // …and that reading is what the breaker consumes: stop, but without a deadlock claim.
  const v = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], probes);
  assert.equal(v.kind, "stop-terminal");
  assert.equal(v.basis, "not-evaluated");
  assert.match(v.diagnostic, /未评估/);
  assert.equal(v.diagnostic.includes("LOOP DEADLOCK"), false);
  // Positive control on the SAME seam: a checker that exits non-zero ⇒ a real measured exit (not null).
  const red = probeBlockedRedPoints(process.cwd(), ["plugin/test/r2.test.mjs"], { probeCommand: ["bash", "-c", "exit 7"], probeTimeoutMs: 5_000 });
  assert.deepEqual(red, [{ point: "plugin/test/r2.test.mjs", exit: 7 }]);
  // …and a checker that exits 0 ⇒ re-anchor (the whole point of this task, measured end-to-end through the seam).
  const green = probeBlockedRedPoints(process.cwd(), ["plugin/test/r2.test.mjs"], { probeCommand: ["bash", "-c", "exit 0"], probeTimeoutMs: 5_000 });
  const reV = decideBaselineRedCircuitBreaker(CB_PRIOR, CB_CURRENT, 3, [], green);
  assert.equal(reV.kind, "re-anchor");
  // The point-selection is bounded too: points beyond the cap stay `null` (未评估), they never become 0.
  const capped = probeBlockedRedPoints(process.cwd(), ["a.test.mjs", "b.test.mjs", "c.test.mjs"], { probeCommand: ["bash", "-c", "exit 0"], maxProbePoints: 1 });
  assert.deepEqual(capped.map((p) => p.exit), [0, null, null]);
  console.log(`[AC3] timeout-injected: ${JSON.stringify(probes)} wall=${wall}ms verdict=${v.kind}/${v.basis} | exit7=${JSON.stringify(red)} | capped=${JSON.stringify(capped.map((p) => p.exit))} | re-anchor-on-exit0=${reV.kind}`);
});

// ── e2e 夹具：真实 git 仓库（worktree/merge/anti-drift/ac-gate/flip/ff 全真跑）───────────────────────
function git(cwd, args) {
  return execFileSync("git", ["-C", cwd, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}
function write(cwd, rel, body) {
  const p = path.join(cwd, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, body, "utf8");
}

function taskBody(task) {
  return [
    "---",
    `id: ${task}`,
    "title: baseline-red fixture",
    "status: ready",
    "labels: []",
    "extra: {}",
    "---",
    "## Proposal",
    "fixture",
    "## Plan",
    "fixture",
    "## Touches",
    `- ${CODE_FILE}`,
    `- tasks/${task}.md`,
    "## Acceptance Criteria",
    "- [x] AC1 fixture",
    "## Definition of Done",
    "- [x] landed",
    "",
  ].join("\n");
}

/** A real repo with `develop` + an `author` main checkout + one task branch that committed a code file. */
function makeFixture(tag, task) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `baselinered-${tag}-`));
  const repo = path.join(base, "repo");
  const worktree = path.join(base, "wt");
  fs.mkdirSync(repo, { recursive: true });
  git(repo, ["init", "-q"]);
  git(repo, ["config", "user.name", "baseline-red-test"]);
  git(repo, ["config", "user.email", "baseline-red@example.com"]);
  git(repo, ["branch", "-M", "develop"]);
  write(repo, "scripts/test.sh", "#!/usr/bin/env bash\nexit 0\n");
  write(repo, "plugin/scripts/runner-static-gate.ts", "// hermetic registry stub — empty registry\n");
  write(repo, `tasks/${task}.md`, taskBody(task));
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "base"]);
  git(repo, ["checkout", "-q", "-b", "author"]);
  git(repo, ["worktree", "add", "-q", worktree, "-b", `task/${task}`, "develop"]);
  write(worktree, CODE_FILE, "export const feature = 1;\n");
  git(worktree, ["add", "-A"]);
  git(worktree, ["commit", "-q", "-m", "implement feature"]);
  return { base, repo, worktree, task, slotBase: path.join(base, "full-suite.lock"), capture: path.join(base, "suite.env") };
}

function fanInOpts(fx, runId, { suiteLog, rerunLog, baselineRerunCommand, rerunCommand }) {
  return {
    task: fx.task,
    worktree: fx.worktree,
    root: fx.repo,
    runId,
    mergeTarget: "develop",
    forceSuite: true,
    scriptsDir: path.join(REPO, "plugin", "scripts"),
    slotBase: fx.slotBase,
    slotLib: SLOT_LIB,
    silenceMs: FIXTURE_SUITE_SILENCE_MS,
    ffMergeModule: FF_MERGE_MODULE,
    suiteCapture: fx.capture,
    suiteLogFile: path.join(fx.base, "suite.log"),
    suiteCommand: emit(suiteLog, 1),
    // `rerunCommand` is overridable so a test can also OBSERVE the rerun child's own environment
    // (the flag below is only observable from inside the spawned command, not from this process).
    rerunCommand: rerunCommand === undefined ? emit(rerunLog, 1) : rerunCommand,
    // gap-ac8-production-surface-billed-per-task — the BASELINE rerun can be a different command than
    // the in-round rerun: the AC1 fixture needs the task-side red set to survive the in-round rerun
    // while the develop baseline is clean, so the A/B is the gate that would (pre-fix) bill the global
    // reading to the task.
    ...(baselineRerunCommand === undefined ? {} : { baselineRerunCommand }),
    // hermetic: the baseline worktree inherits the fixture's own scripts/test.sh ⇒ no node_modules copy.
    baselineProvisionCommand: null,
    scopedGateCommand: ["true"],
    docCheckCommand: ["true"],
  };
}

function traceSteps(fx, runId) {
  const f = path.join(fx.repo, ".quay", `fan-in-${fx.task}-${runId}.log`);
  return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)).map((r) => r.step);
}
function cleanup(fx) {
  try { fs.rmSync(fx.base, { recursive: true, force: true }); } catch { /* best-effort */ }
}

// ── AC5 真实验证：双任务死锁形态 —— 两个任务各修一个既存红，各自都能被解放 ──────────────────────────
test("AC5 (real reproduction) — two tasks, each fixing ONE pre-existing red, are BOTH released: real fan-in lands each on develop while the other's red remains", async (t) => {
  // Task A fixes R1 ⇒ after merging develop its tree still shows R2 red; rerunning R2 on develop shows R2 red.
  const fixA = makeFixture("fixA", "gap-baselinered-fixture-a");
  const fixB = makeFixture("fixB", "gap-baselinered-fixture-b");
  t.after(() => { cleanup(fixA); cleanup(fixB); });

  const rA = await runMechanicalFanIn(fanInOpts(fixA, "baselinered-a", {
    suiteLog: redLog("plugin/test/r2.test.mjs", "r2 is broken"),
    rerunLog: redLog("plugin/test/r2.test.mjs", "r2 is broken"),
  }));
  assert.equal(rA.outcome, "landed", `task A must be released by the exemption (step=${rA.step} reason=${rA.reason})`);
  assert.equal(rA.baselineEquivalence?.verdict?.kind, "exempt", `task A must report an exempt A/B, got ${JSON.stringify(rA.baselineEquivalence)}`);
  assert.ok(traceSteps(fixA, "baselinered-a").includes("baseline-red-exempt"), "the fan-in trace must carry baseline-red-exempt");
  // It really landed on develop: the task's own code commit is an ancestor of develop, and the
  // exemption did not skip any downstream gate (anti-drift / ac-gate / flip all ran and passed).
  const codeCommitA = git(fixA.repo, ["log", "--format=%H", "--grep=implement feature", "develop"]).split("\n")[0];
  assert.notEqual(codeCommitA, "", "task A's implementation commit must be reachable from develop");
  assert.doesNotThrow(() => git(fixA.repo, ["merge-base", "--is-ancestor", codeCommitA, "develop"]));
  assert.ok(traceSteps(fixA, "baselinered-a").includes("anti-drift-land"), "the anti-drift gate must still run on the exemption path");
  assert.ok(traceSteps(fixA, "baselinered-a").includes("ac-gate"), "the AC-completion gate must still run on the exemption path");
  assert.ok(traceSteps(fixA, "baselinered-a").includes("ff"), "the ff step must still run on the exemption path");

  const rB = await runMechanicalFanIn(fanInOpts(fixB, "baselinered-b", {
    suiteLog: redLog("plugin/test/r1.test.mjs", "r1 is broken"),
    rerunLog: redLog("plugin/test/r1.test.mjs", "r1 is broken"),
  }));
  assert.equal(rB.outcome, "landed", `task B must ALSO be released (step=${rB.step} reason=${rB.reason})`);
  assert.equal(rB.baselineEquivalence?.verdict?.kind, "exempt");
  assert.ok(traceSteps(fixB, "baselinered-b").includes("baseline-red-exempt"));
});

// ── AC2 e2e 负控：任务自己新增的红 —— 真实 fan-in 仍然红，且不写 exempt ─────────────────────────────
test("AC2 (e2e negative control) — a task-introduced red is NOT exempt: the real fan-in stays red and the trace carries no baseline-red-exempt", async (t) => {
  const fx = makeFixture("neg", "gap-baselinered-fixture-neg");
  t.after(() => cleanup(fx));
  const r = await runMechanicalFanIn(fanInOpts(fx, "baselinered-neg", {
    // The merged tree shows R2 (pre-existing) AND a red the task itself introduced (mine.test.mjs).
    suiteLog: redLog("plugin/test/r2.test.mjs", "r2 is broken") + redLog("plugin/test/mine.test.mjs", "my new test fails"),
    // Rerunning those files on develop reproduces ONLY the pre-existing R2 — mine.test.mjs is green there.
    rerunLog: redLog("plugin/test/r2.test.mjs", "r2 is broken"),
  }));
  assert.equal(r.outcome, "red", `a task-introduced red must stay red (got ${r.outcome})`);
  assert.equal(r.step, "suite");
  assert.equal(r.baselineEquivalence?.verdict?.kind, "hard-red");
  assert.equal(r.baselineEquivalence?.verdict?.reason, "task-introduced-red");
  assert.match(String(r.reason), /task-introduced-red/, "the red reason must name WHY the exemption was refused");
  const steps = traceSteps(fx, "baselinered-neg");
  assert.ok(!steps.includes("baseline-red-exempt"), "the exemption step must NOT be traced");
  assert.ok(steps.includes("baseline-red"), "the A/B itself must be traced (as hard-red)");
  // The blocked round is recorded on the durable carrier — the circuit breaker's input.
  const rounds = readBaselineRedRounds(fx.repo);
  assert.equal(rounds.length, 1);
  assert.equal(rounds[0].task, fx.task);
  assert.deepEqual(rounds[0].blocked, ["plugin/test/mine.test.mjs"]);
  // …and the driver-side reader turns three consecutive identical-signature rounds into stop-terminal.
  const now = Date.now();
  fs.appendFileSync(path.join(fx.repo, BASELINE_RED_ROUNDS_REL), [
    JSON.stringify({ task: fx.task, signature: rounds[0].signature, ts: now + 1, blocked: rounds[0].blocked }),
    JSON.stringify({ task: fx.task, signature: rounds[0].signature, ts: now + 2, blocked: rounds[0].blocked }),
  ].join("\n") + "\n", "utf8");
  // The fixture repo declares no `loop.rerun_command` ⇒ there is no checker to run ⇒ the reading is
  // 未评估 (stop, but NO deadlock claim). This is the honest production behaviour for a workspace that
  // never declared how to rerun a single red point (hard rule 3b), and it is the arm this fixture is in.
  const breaker = baselineRedDeadlockReading(fx.repo, fx.task, 3);
  assert.equal(breaker.kind, "stop-terminal");
  assert.equal(breaker.basis, "not-evaluated");
  assert.match(breaker.diagnostic, /未评估/);
  assert.equal(breaker.diagnostic.includes("LOOP DEADLOCK"), false);
  // The SAME reader, with the point's checker actually measured at decision time:
  //   still red (exit 1) ⇒ the original LOOP DEADLOCK diagnostic;
  //   now green (exit 0) ⇒ re-anchor instead of a deadlock.
  const stillRed = baselineRedDeadlockReading(fx.repo, fx.task, 3, Date.now(), { probeCommand: ["bash", "-c", "exit 1"] });
  assert.equal(stillRed.kind, "stop-terminal");
  assert.equal(stillRed.basis, "confirmed-deadlock");
  assert.match(stillRed.diagnostic, /LOOP DEADLOCK/);
  const stale = baselineRedDeadlockReading(fx.repo, fx.task, 3, Date.now(), { probeCommand: ["bash", "-c", "exit 0"] });
  assert.equal(stale.kind, "re-anchor", "a red point that now exits 0 means the recorded set is stale, not a deadlock");
  assert.deepEqual(stale.stalePoints, ["plugin/test/mine.test.mjs"]);
  assert.match(stale.diagnostic, /欠 re-anchor/);
  assert.equal(stale.diagnostic.includes("LOOP DEADLOCK"), false);
});

// ── 未评估面：Rerun 命令读不懂 / 基线跑不起来 ⇒ 维持硬红（⛔ 任何 A/B 失败都退回改动前行为）──────────
test("fail-closed — an unevaluable A/B is not-evaluated and the suite stays red (the exemption never fires on 'could not check')", async (t) => {
  const fx = makeFixture("notcl", "gap-baselinered-fixture-notcl");
  t.after(() => cleanup(fx));
  // The baseline rerun produces NO parsable failure signature (empty output, exit 1).
  const r = await runMechanicalFanIn(fanInOpts(fx, "baselinered-notcl", {
    suiteLog: redLog("plugin/test/r2.test.mjs", "r2 is broken"),
    rerunLog: "",
  }));
  assert.equal(r.outcome, "red");
  assert.equal(r.baselineEquivalence?.verdict?.kind, "not-evaluated");
  assert.ok(!traceSteps(fx, "baselinered-notcl").includes("baseline-red-exempt"));
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-fan-in-static-check-failure-names-not-propagated
//
// 缺陷（2026-12-10 14:19–14:40，两个任务各中一次）：静态门 fail-closed 时，失败的 checker 名只存在
// 于 suite 日志里（`STATIC_CHECK_FAILED: <checker> exit=<rc>`），**不进** `suite-end` /
// `suite-incomplete` 步记录，也不进 `## Blocker`。后果可核：Blocker 与下一次派发 prompt 把 unlanded
// 原因写成「incomplete suite … recovery exhausted at floor concurrency 16 … needs a code/config fix」，
// 把 worker 引向**并发调参**，而真因是三条确定性静态检查（降并发结构上不可能改变它们）。
//
// ⛔ 这些用例驱动**真** `runMechanicalFanIn`（worktree/merge/anti-drift/ac-gate/flip/ff 全真跑），
// 只有 suite 命令是桩——它就是判据读取的那条缝合线。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

const STATIC_CHECKER_A = "checker-mutation-check";
const STATIC_CHECKER_B = "kernel-sibling-resolution-check";
/** 生产日志（`.quay/fan-in-suite-*` 静态门中止轮）的逐字形态：机器行 + 违规明细 + 收尾行。 */
const STATIC_GATE_LOG = [
  `${STATIC_CHECKER_A} — 133 checker(s), 1 violation(s), 0 exempted`,
  "FAIL: 1 unexempted violation(s):",
  "  - checker-mutation-check.ts (json): --json claimed but no JSON primitive",
  `STATIC_CHECK_FAILED: ${STATIC_CHECKER_A} exit=1`,
  `STATIC_CHECK_FAILED: ${STATIC_CHECKER_B} exit=1`,
  "# tests 0",
  "# pass 0",
  "# fail 10",
  "# cancelled 0",
  "# suite red static-check",
  "",
].join("\n");
/** runner 的完整性标记行（静态门中止 ⇒ 0 个终态文件 / 全部计划文件缺结论）。 */
const STATIC_GATE_INCOMPLETE_MARKER =
  "[full-suite-runner] SUITE-INCOMPLETE reason=incomplete planned=682 terminal=0 missing=682 oomKill=unknown files=";
/** runner 的并发档位读数（恢复梯的输入；⛔ 不写死一个「刚好地板」的值靠猜）。 */
const runnerPlanLine = (laneCount) =>
  `[full-suite-runner] SUITE-PLAN planned=682 terminal=0 missing=682 completeness=incomplete oomKill=unknown laneCount=${laneCount}`;

const EXPECTED_CHECKERS = [
  { name: STATIC_CHECKER_A, exitCode: 1 },
  { name: STATIC_CHECKER_B, exitCode: 1 },
];

/** 共享载体 `.quay/fan-in-step-trace.jsonl`（跨任务/跨时间聚合的读者）。 */
function sharedTrace(repo) {
  return fs.readFileSync(path.join(repo, ".quay", "fan-in-step-trace.jsonl"), "utf8")
    .split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

test("unit — readStaticGateFailure is three-valued: named fail-closed checkers / red-without-names / not-a-static-red", () => {
  const named = readStaticGateFailure(STATIC_GATE_LOG);
  assert.equal(named.red, true);
  assert.deepEqual(named.failedCheckers, EXPECTED_CHECKERS, "name + exit code, in first-appearance order");
  assert.equal(named.tests, 0, "the tail `# tests 0` reading (0 tests executed)");
  // 去重：同一 checker 的重复机器行不得变成两条读数。
  assert.deepEqual(readStaticGateFailure(`STATIC_CHECK_FAILED: a exit=1\nSTATIC_CHECK_FAILED: a exit=1\n`).failedCheckers, [{ name: "a", exitCode: 1 }]);
  // 红但读不出名字：收尾行在、机器行不在 ⇒ 独立取值（⛔ 不是「不是静态门红」）。
  const nameless = readStaticGateFailure("# tests 0\n# suite red static-check\n");
  assert.equal(nameless.red, true);
  assert.deepEqual(nameless.failedCheckers, []);
  assert.match(staticGateReason(nameless), /names no checker/, "the verdict must SAY it could not read a name");
  // 普通测试红 ⇒ red=false（负控制的一半；另一半是 e2e 断言记录里没有 failedCheckers 键）。
  const plain = readStaticGateFailure(`__PERFILE__ duration_ms=1 plugin/test/a.test.mjs passed=false end_ms=1\n# tests 512\n# fail 1\n`);
  assert.equal(plain.red, false);
  assert.deepEqual(plain.failedCheckers, []);
  // 判词必须点名名字 + 退出码，且⛔ 不提「floor concurrency」。
  assert.match(staticGateReason(named), new RegExp(`${STATIC_CHECKER_A}\\(exit=1\\)`));
  assert.equal(staticGateNextStep(named, "/tmp/x.log").includes("floor concurrency"), false);
});

test("AC1/AC2/AC3/AC4 — a static-gate abort names its failed checkers in suite-end, suite-incomplete, the `suite-never-started` step AND the `## Blocker` text", async (t) => {
  const fx = makeFixture("staticgate", "gap-staticgate-fixture");
  t.after(() => cleanup(fx));
  // 模板日志：runner 的 SUITE-INCOMPLETE 标记 + 静态门机器行 + 收尾行。
  const suiteLog = `${STATIC_GATE_LOG}\n${STATIC_GATE_INCOMPLETE_MARKER}\n`;
  const r = await runMechanicalFanIn(fanInOpts(fx, "staticgate", { suiteLog, rerunLog: "" }));
  assert.equal(r.outcome, "red", `a static-gate abort must never land (step=${r.step})`);
  assert.equal(r.step, "suite");

  const trace = sharedTrace(fx.repo);

  // ── AC1：suite-end 与 suite-incomplete 都带名字 + 退出码，且 reason 点名 ─────────────────────────
  const end = trace.find((e) => e.step === "suite-end" && e.runId === "staticgate");
  assert.ok(end, "the suite-end decision event is traced durably");
  assert.equal(end.ok, false);
  assert.deepEqual(end.failedCheckers, EXPECTED_CHECKERS, "suite-end carries the failed checkers (name + exit code)");
  assert.equal(end.staticCheck, true, "the static phase is an INDEPENDENT value (⛔ not a plain test red)");
  assert.equal(end.tests, 0, "0 tests executed is recorded as the reading");
  assert.match(end.reason, /static-check red/);
  assert.match(end.reason, new RegExp(`${STATIC_CHECKER_A}\\(exit=1\\)`), "the reason NAMES the checker");
  assert.match(end.reason, new RegExp(`${STATIC_CHECKER_B}\\(exit=1\\)`));

  const inc = trace.find((e) => e.step === "suite-incomplete" && e.runId === "staticgate");
  assert.ok(inc, "the incomplete marker is still handled (it is the OOM/incomplete channel)");
  assert.deepEqual(inc.failedCheckers, EXPECTED_CHECKERS);
  assert.equal(inc.tests, 0);
  assert.equal(inc.terminalFiles, 0, "0 terminal files — the suite never reached the test phase");
  assert.match(inc.reason, new RegExp(`${STATIC_CHECKER_A}\\(exit=1\\)`), "suite-incomplete names the checker too");
  assert.match(inc.reason, /static-check red/);

  // ── AC4（P4 并入 gap-suite-incomplete-zero-terminal-not-recovery）：确定性静态门 + 0 终态 ⇒
  //    **不进恢复梯**（降并发结构上不可能改变一条静态检查失败）。名字改由主路径的
  //    `suite-never-started` 一步承载（⛔ 白跑 1–4 档）。
  const never = trace.find((e) => e.step === "suite-never-started" && e.runId === "staticgate");
  assert.ok(never, "a deterministic abort is traced as its own `suite-never-started` step (⛔ no ladder)");
  assert.deepEqual(never.failedCheckers, EXPECTED_CHECKERS, "the abort step carries the names (name + exit code)");
  assert.equal(never.staticCheck, true);
  assert.equal(never.terminal, 0, "0 terminal files is carried verbatim from the runner marker");
  assert.match(never.reason, new RegExp(`${STATIC_CHECKER_A}\\(exit=1\\)`));
  assert.equal(never.reason.includes("floor concurrency"), false, "⛔ the misleading concurrency sentence is gone");
  assert.equal(trace.filter((e) => e.step === "suite-recovery" && e.runId === "staticgate").length, 0,
    "⛔ a static-gate abort must not burn a single recovery rung");
  assert.equal(trace.filter((e) => e.step === "suite-recovery-blocked" && e.runId === "staticgate").length, 0);

  // ── durable 载体：mechanical_fan_in.failedCheckers ────────────────────────────────────────────
  assert.deepEqual(r.failedCheckers, EXPECTED_CHECKERS, "the outcome carrier has the names (⛔ not only the reason string)");

  // ── AC2：`## Blocker` 文本点名 checker，且不再出现「floor concurrency」──────────────────────────
  const landReason = formatExitedNotLandedReason("worker exited 0 but task did not land", {
    step: r.step, reason: r.reason, suiteLog: r.suiteLog, failedCheckers: r.failedCheckers,
  });
  assert.equal(typeof landReason, "string");
  const blocker = buildBlockerSection(landReason, { ts: "2026-12-10T00:00:00.000Z", runId: "staticgate" });
  assert.equal((blocker.match(/floor concurrency/g) ?? []).length, 0, `the Blocker must NOT misdirect to concurrency:\n${blocker}`);
  assert.ok((blocker.match(new RegExp(STATIC_CHECKER_A, "g")) ?? []).length >= 1, `the Blocker names the failing checker:\n${blocker}`);
  assert.ok((blocker.match(new RegExp(STATIC_CHECKER_B, "g")) ?? []).length >= 1);
  console.log(`[AC2] ## Blocker text:\n${blocker}`);
});

test("AC3 (negative control) — a plain TEST red (tests>0) is still `suite red`, carries NO failedCheckers, and its Blocker names no static checker", async (t) => {
  const fx = makeFixture("staticneg", "gap-staticgate-neg");
  t.after(() => cleanup(fx));
  const r = await runMechanicalFanIn(fanInOpts(fx, "staticneg", {
    suiteLog: redLog("plugin/test/mine.test.mjs", "my new test fails") + "# tests 512\n# fail 1\n# cancelled 0\n",
    rerunLog: "",
  }));
  assert.equal(r.outcome, "red");
  const end = sharedTrace(fx.repo).find((e) => e.step === "suite-end" && e.runId === "staticneg");
  assert.ok(end);
  assert.equal(end.reason, "suite red", "a plain test red keeps its verbatim reason (⛔ no static token)");
  assert.equal("failedCheckers" in end, false, "缺键 = 不是静态门红 (⛔ not an empty array pretending 「checked, none」)");
  assert.equal("staticCheck" in end, false);
  assert.equal(r.failedCheckers, undefined, "the outcome carrier has no failedCheckers key either");
  const blocker = buildBlockerSection(
    formatExitedNotLandedReason("worker exited 0 but task did not land", { step: r.step, reason: r.reason, suiteLog: r.suiteLog }),
    { ts: "2026-12-10T00:00:00.000Z", runId: "staticneg" },
  );
  assert.equal(blocker.includes(STATIC_CHECKER_A), false, "a plain test red must not be dressed up as a static-gate red");
  assert.equal(blocker.includes(STATIC_CHECKER_B), false);
});

test("AC4 (P4) — a deterministic static-gate abort at terminal=0 never enters the recovery ladder, while a GENUINE partial run still does (the ladder is live — otherwise this test measures nothing)", async (t) => {
  // ── 臂 A：确定性静态门 + terminal=0 ⇒ 零档（P4：降并发不可能改变一条静态检查失败）──────────────
  const staticFx = makeFixture("staticladder", "gap-staticgate-ladder");
  // ── 臂 B：真·部分完成（terminal>0, missing>0，且非静态门）⇒ 至少一档（负控制：新态不得吞真恢复）──
  const partialFx = makeFixture("partialladder", "gap-partial-ladder");
  t.after(() => { cleanup(staticFx); cleanup(partialFx); });
  // 一条**有已知并发旋钮**的 runner 形态命令（`full-suite-runner.ts` token + `--lane-count`），原轮档位
  // 64 ⇒ 梯子是 [48,32,16]。
  const staticLog = `${STATIC_GATE_LOG}\n${STATIC_GATE_INCOMPLETE_MARKER}\n${runnerPlanLine(64)}\n`;
  const rs = await runMechanicalFanIn({
    ...fanInOpts(staticFx, "staticladder", { suiteLog: staticLog, rerunLog: "" }),
    suiteCommand: [...emit(staticLog, 1), "full-suite-runner.ts", "--lane-count", "64"],
  });
  assert.equal(rs.outcome, "red");
  const staticTrace = sharedTrace(staticFx.repo);
  assert.equal(staticTrace.filter((e) => e.step === "suite-recovery" && e.runId === "staticladder").length, 0,
    "⛔ a static-gate abort must not run any recovery rung");
  const never = staticTrace.find((e) => e.step === "suite-never-started" && e.runId === "staticladder");
  assert.ok(never, "the deterministic abort is recorded as its own step");
  assert.deepEqual(never.failedCheckers, EXPECTED_CHECKERS, "the abort step names the failed checkers");
  assert.equal(never.reason.includes("floor concurrency"), false, "⛔ the abort verdict never misdirects to concurrency");

  // ── 臂 B：真·部分完成 ⇒ 梯子照常跑（⛔ `never-started` 不得吞掉部分完成的真恢复）──────────────────
  const PARTIAL_INCOMPLETE_MARKER =
    "[full-suite-runner] SUITE-INCOMPLETE reason=incomplete planned=100 terminal=90 missing=10 oomKill=0 files=";
  const partialLog = `${PARTIAL_INCOMPLETE_MARKER}\n${runnerPlanLine(64)}\n`;
  const rp = await runMechanicalFanIn({
    ...fanInOpts(partialFx, "partialladder", { suiteLog: partialLog, rerunLog: "" }),
    suiteCommand: [...emit(partialLog, 1), "full-suite-runner.ts", "--lane-count", "64"],
  });
  assert.equal(rp.outcome, "red");
  const partialTrace = sharedTrace(partialFx.repo);
  assert.ok(partialTrace.filter((e) => e.step === "suite-recovery" && e.runId === "partialladder").length >= 1,
    "at least one recovery rung actually ran (a genuine partial run must still recover)");
  assert.equal(partialTrace.filter((e) => e.step === "suite-never-started" && e.runId === "partialladder").length, 0,
    "⛔ a genuine partial run must NOT be relabelled never-started");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-fan-in-baseline-ab-worktree-lacks-prebuilt-dist
//
// 缺陷：`dispatch-worktree-setup.sh` 的头注释明写 **"No dist build"**（只复制 `.quay/config.yml` 与
// 已存在的 `plugin/vendor/*/dist`），任务侧在 step 5.7 有 `ensurePrebuiltDist`，**基线侧没有对应调用**。
// 于是基线 `scripts/test.sh` 以 `PREBUILT_DIST_MISSING` + `# tests 0` + exit 3 结束：一条失败签名行
// 都没有、exit≠0 ⇒ 「exit 0 且无失败行 = 干净」那条臂不成立 ⇒ `not-evaluated` ⇒ 既存红永远无法被豁免
// （2026-12-10 12:27–14:18 的每一份 `fan-in-suite-*~baseline-*.log` 都这样结束）。
//
// 本节夹具**不是桩日志**：基线 `scripts/test.sh` 是真脚本，源的是**真**
// `plugin/scripts/prebuilt-dist-preflight.sh`（四 bundle + stale 判据），三个 build 命令也是真的
// `node`/`bash` 子进程；`git worktree add` / merge / anti-drift / ac-gate / flip / ff 全真跑。
// ⛔ 基线侧重跑用 `emit()` 桩替代就正好绕开了本缺陷（桩不看 dist）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

const R2 = "plugin/test/r2.test.mjs";
const MINE = "plugin/test/mine.test.mjs";
/** 一条红点的日志体（两侧同一条红点的断言文本必须逐字相同才判「同一个红点」）。 */
const redFor = (f) => redLog(f, `${f} is broken`);

/** 夹具的 `scripts/test.sh`：**真消费** prebuilt-dist 契约（四 bundle 齐全才开跑），随后按本棵树
 *  `fixture-red.txt` 点名的文件吐 `__PERFILE__ … passed=false` + AssertionError（与生产 runner 同形）。
 *  ⇒ dist 缺席时它 exit 3 且**没有任何失败签名行**，正是本缺陷的逐字形态。 */
const FIXTURE_TEST_SH = [
  "#!/usr/bin/env bash",
  "set -uo pipefail",
  'TREE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd -P)"',
  'source "${TREE}/plugin/scripts/prebuilt-dist-preflight.sh"',
  'PREBUILT_DIST_ROOT="${TREE}" require_prebuilt_dist',
  'red="${TREE}/fixture-red.txt"',
  '[ -f "${red}" ] || exit 0',
  'while IFS= read -r f; do',
  '  [ -n "${f}" ] || continue',
  '  printf \'__PERFILE__ duration_ms=1 %s passed=false end_ms=1\\n  AssertionError [ERR_ASSERTION]: %s is broken\\n\' "${f}" "${f}"',
  'done < "${red}"',
  "exit 1",
  "",
].join("\n");

/** 夹具的三个 build 命令（与生产**同序同名**）：core dist、native dist、`sync-vendor --sync-dist`。
 *  `mode:"fail"` ⇒ 只对 `$FIXTURE_FAIL_BUILD_FOR` 点名的那棵树退出 1（⛔ 不是「所有树都失败」：任务侧
 *  step 5.7 会先构建任务树并先失败，那样根本走不到基线侧，AC1 的 fail-closed 臂就没被测到）。
 *  每跑一次往 `$FIXTURE_BUILD_LOG` 追加一行「本棵树的绝对路径」——「同一 tree 不重复构建」因此是**直接量**
 *  （数一数基线路径的行数），⛔ 不是从 `prebuiltSource` 这个自报标签反推。 */
function writeBuildEntry(repo, mode) {
  const trace = (treeExpr) => `const log = process.env.FIXTURE_BUILD_LOG; if (log) fs.appendFileSync(log, ${treeExpr} + "\\n");`;
  const fail = mode === "fail"
    ? 'if (process.env.FIXTURE_FAIL_BUILD_FOR === TREE) { console.error("fixture build failed"); process.exit(1); }\n'
    : "";
  write(repo, "packages/quay/scripts/build-dist.mjs", [
    'import fs from "node:fs";',
    'import path from "node:path";',
    'const TREE = path.resolve(import.meta.dirname, "..", "..", "..");',
    trace("TREE"),
    fail + 'const out = path.join(TREE, "packages/quay/dist");',
    'fs.mkdirSync(out, { recursive: true });',
    'fs.writeFileSync(path.join(out, "quay.js"), "export const value = 1;\\n");',
    "",
  ].join("\n"));
  write(repo, "packages/quay-native/scripts/build-dist.mjs", [
    'import fs from "node:fs";',
    'import path from "node:path";',
    'const TREE = path.resolve(import.meta.dirname, "..", "..", "..");',
    'const out = path.join(TREE, "packages/quay-native/dist");',
    'fs.mkdirSync(out, { recursive: true });',
    'fs.writeFileSync(path.join(out, "quay-native.js"), "export const value = 1;\\n");',
    "",
  ].join("\n"));
  write(repo, "plugin/scripts/sync-vendor.sh", [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    'TREE="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd -P)"',
    'for p in quay quay-native; do',
    '  mkdir -p "${TREE}/plugin/vendor/${p}/dist"',
    '  echo "export const value = 1;" > "${TREE}/plugin/vendor/${p}/dist/${p}.js"',
    "done",
    "",
  ].join("\n"));
}

/** 真仓库 + 真 `scripts/test.sh`（消费 prebuilt-dist 契约）+ 可选的真 build 入口。
 *  `build:"absent"` ⇒ `ensurePrebuiltDist` 读成 `not-applicable`（**不改动前行为**：一棵被 provisioning
 *  过、但从不构建的基线树）——本缺陷的对照组。 */
function makePrebuildFixture(tag, task, { build }) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), `baselinered-dist-${tag}-`));
  const repo = path.join(base, "repo");
  const worktree = path.join(base, "wt");
  fs.mkdirSync(path.join(repo, "plugin/scripts"), { recursive: true });
  git(repo, ["init", "-q"]);
  git(repo, ["config", "user.name", "baseline-red-test"]);
  git(repo, ["config", "user.email", "baseline-red@example.com"]);
  git(repo, ["branch", "-M", "develop"]);
  // 真 preflight：夹具的 test.sh 源的就是它（四 bundle 的词表与 stale 判据都来自生产）。
  fs.copyFileSync(
    path.join(REPO, "plugin", "scripts", "prebuilt-dist-preflight.sh"),
    path.join(repo, "plugin", "scripts", "prebuilt-dist-preflight.sh"),
  );
  write(repo, "scripts/test.sh", FIXTURE_TEST_SH);
  fs.chmodSync(path.join(repo, "scripts/test.sh"), 0o755);
  write(repo, "plugin/scripts/runner-static-gate.ts", "// hermetic registry stub — empty registry\n");
  write(repo, "fixture-red.txt", `${R2}\n`);
  write(repo, `tasks/${task}.md`, taskBody(task));
  if (build !== "absent") writeBuildEntry(repo, build);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", "base"]);
  git(repo, ["checkout", "-q", "-b", "author"]);
  git(repo, ["worktree", "add", "-q", worktree, "-b", `task/${task}`, "develop"]);
  return { base, repo, worktree, task, slotBase: path.join(base, "full-suite.lock"), capture: path.join(base, "suite.env") };
}

/** 任务分支上的真实代码提交（`CODE_FILE` 在任务体 Touches 里）。 */
function commitTaskChange(fx) {
  write(fx.worktree, CODE_FILE, "export const feature = 1;\n");
  git(fx.worktree, ["add", "-A"]);
  git(fx.worktree, ["commit", "-q", "-m", "implement feature"]);
}

/** 基线侧重跑 = **真脚本**（⛔ 不用 `emit()` 桩替代）——它跑在真 `git worktree add` 出来的基线树上。 */
function distFanInOpts(fx, runId, { suiteLog, rerunLog }) {
  return {
    ...fanInOpts(fx, runId, { suiteLog, rerunLog }),
    baselineWorktree: path.join(fx.base, "baseline"),
    baselineRerunCommand: ["bash", path.join(fx.base, "baseline", "scripts", "test.sh")],
  };
}

/** 共享 step trace 里本任务的 `baseline-red` 事件（AC3 的读数面）。 */
function baselineRedEvents(fx) {
  const f = path.join(fx.repo, ".quay", "fan-in-step-trace.jsonl");
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean)
    .map((l) => JSON.parse(l)).filter((r) => r.step === "baseline-red" && r.task === fx.task);
}

/** `.quay/` 下最新的基线重跑日志（`fan-in-suite-<task>~<runId>~baseline-*.log`）。
 *  ⚠️ 只能用在不落地的轮上：落地会 `pruneTaskSuiteLogs` 把同族的日志轮转掉（落地轮的读法是 verdict /
 *  共享 step trace，⛔ 不是日志文件）。 */
function newestBaselineLog(fx) {
  const dir = path.join(fx.repo, ".quay");
  const files = fs.readdirSync(dir).filter((f) => f.includes("~baseline-") && f.endsWith(".log")).sort();
  assert.ok(files.length > 0, "a baseline rerun log must have been written");
  return fs.readFileSync(path.join(dir, files[files.length - 1]), "utf8");
}

// ── AC1 对照组：一棵被 provisioning 过、但从不构建的基线树 ⇒ PREBUILT_DIST_MISSING ⇒ 未评估 ──────────
test("AC1 (pre-fix control) — a provisioned-but-never-built baseline worktree dies on PREBUILT_DIST_MISSING: the A/B is not-evaluated and the pre-existing red can never be exempted", async (t) => {
  const fx = makePrebuildFixture("nobuild", "gap-baselinered-dist-nobuild", { build: "absent" });
  t.after(() => cleanup(fx));
  commitTaskChange(fx);
  const r = await runMechanicalFanIn(distFanInOpts(fx, "dist-nobuild", {
    suiteLog: redFor(R2), rerunLog: redFor(R2),
  }));
  assert.equal(r.outcome, "red", `the pre-fix state must block the task (got ${r.outcome}/${r.step})`);
  assert.equal(r.baselineEquivalence?.verdict?.kind, "not-evaluated");
  assert.match(String(r.baselineEquivalence.verdict.reason), /baseline-side signatures unevaluable/);
  // ── gap-baseline-red-unevaluable-reason-carries-rerun-status AC1：同一夹具的正臂读数 ──────────────
  // 病：not-evaluated 只说「读不懂」，⛔ 不说**为什么**（退出码）/ 日志在哪 / 尾部长什么样。
  const reason = String(r.baselineEquivalence.verdict.reason);
  assert.match(reason, /exit=3/, "AC1(a) — reason 必须带基线重跑的退出码（PREBUILT_DIST_MISSING ⇒ exit 3）");
  assert.match(reason, /log=fan-in-suite-.+~baseline-.+\.log/, "AC1(b) — reason 必须点名基线日志落点");
  assert.ok(typeof r.baselineEquivalence.log === "string" && r.baselineEquivalence.log.length > 0,
    "AC1(c) — 读数上的 log 字段不得再是 null");
  const logged = path.join(fx.repo, ".quay", r.baselineEquivalence.log);
  assert.ok(fs.existsSync(logged), `AC1(c) — 点名的日志必须真实存在：${logged}`);
  assert.match(fs.readFileSync(logged, "utf8"), /PREBUILT_DIST_MISSING/, "AC1(c) — 日志正文就是退出成因");
  assert.equal(r.baselineEquivalence.baselineWorktree, path.join(fx.base, "baseline"),
    "AC1(d) — 读数上的 baselineWorktree 必须点回本轮真正用的基线树");
  assert.ok(reason.length <= 600, `AC3 — reason 有界（实测 ${reason.length}）`);
  // 逐字形态：基线重跑日志以 PREBUILT_DIST_MISSING 结束（没有失败签名行 ⇒ 判不出等价）。
  assert.match(newestBaselineLog(fx), /PREBUILT_DIST_MISSING/);
  assert.equal(r.baselineEquivalence.prebuild?.prebuiltSource, "not-applicable");
  assert.ok(!traceSteps(fx, "dist-nobuild").includes("baseline-red-exempt"));
  console.log(`[AC1 pre-fix control] verdict=${r.baselineEquivalence.verdict.kind} prebuiltSource=${r.baselineEquivalence.prebuild?.prebuiltSource} reason=${r.baselineEquivalence.verdict.reason}`);
});

// ── AC1 正臂 / AC2 正臂：基线树拿到 dist ⇒ 真重跑 ⇒ 既存红判 exempt 并落地 ─────────────────────────
test("AC1+AC2 (positive arm) — the baseline worktree IS prebuilt before the rerun (fresh-build, real build commands) and the pre-existing red reads exempt: baseline log carries the preflight provenance line and NO PREBUILT_DIST_MISSING", async (t) => {
  const fx = makePrebuildFixture("built", "gap-baselinered-dist-built", { build: "ok" });
  const buildLog = path.join(fx.base, "builds.txt");
  const prevEnv = process.env.FIXTURE_BUILD_LOG;
  process.env.FIXTURE_BUILD_LOG = buildLog;
  t.after(() => { if (prevEnv === undefined) delete process.env.FIXTURE_BUILD_LOG; else process.env.FIXTURE_BUILD_LOG = prevEnv; cleanup(fx); });
  commitTaskChange(fx);
  const r = await runMechanicalFanIn(distFanInOpts(fx, "dist-built", {
    suiteLog: redFor(R2), rerunLog: redFor(R2),
  }));
  assert.equal(r.outcome, "landed", `the pre-existing red must be exempted (step=${r.step} reason=${r.reason})`);
  assert.equal(r.baselineEquivalence?.verdict?.kind, "exempt");
  // AC2 负控制（gap-baseline-red-unevaluable-reason-carries-rerun-status）：字段不是恒量 —— 基线重跑
  // 真跑通了这一臂就**不**该出现未评估判词，证明 AC1(a)-(d) 的取值随基线读数变化。
  assert.ok(!JSON.stringify(r.baselineEquivalence).includes("baseline-side signatures unevaluable"),
    "AC2 — 绿基线臂不得出现未评估判词（字段必须随读数变化）");
  // ⚠️ 落地会轮转掉套件日志族（`pruneTaskSuiteLogs`）⇒ 这一臂的读法只能是 verdict / 共享 step trace /
  // build 计数。`exempt` 本身要求基线侧解析出**签名**，而签名行只可能出现在 `require_prebuilt_dist`
  // 通过之后 ⇒ `PREBUILT_DIST_MISSING` 在这一轮结构上不可能与 `exempt` 共存（日志正文由下面那条不落地的
  // 负控臂直接给出）。
  // AC3 读数：真构建的墙钟 + 出处；不是从缓存复用。
  assert.equal(r.baselineEquivalence.prebuild?.prebuiltSource, "fresh-build");
  assert.equal(typeof r.baselineEquivalence.prebuild?.buildDistMs, "number");
  assert.equal(r.baselineEquivalence.prebuild?.treeKeyedReuse, false);
  const ev = baselineRedEvents(fx).filter((e) => e.task === fx.task);
  assert.equal(ev.length, 1);
  assert.equal(ev[0].prebuiltSource, "fresh-build");
  assert.equal(typeof ev[0].build_dist_ms, "number");
  assert.equal(ev[0].treeKeyedReuse, false);
  // 基线树真的被构建过一次（build 脚本的自报行 = 基线路径）。
  assert.equal(fs.readFileSync(buildLog, "utf8").split("\n").filter((l) => l === path.join(fx.base, "baseline")).length, 1);
  console.log(`[AC1/AC2 positive] verdict=${r.baselineEquivalence.verdict.kind} build_dist_ms=${r.baselineEquivalence.prebuild.buildDistMs} prebuiltSource=${r.baselineEquivalence.prebuild.prebuiltSource}`);
});

// ── AC1 fail-closed：构建失败 ⇒ 仍 not-evaluated，且 reason **点名构建失败**（⛔ 不退化成 exempt/干净）──
test("AC1 (fail-closed) — a FAILED baseline build stays not-evaluated with reasonKind baseline-prebuild-failed and a reason naming the build; it never degrades into exempt/clean", async (t) => {
  const fx = makePrebuildFixture("buildfail", "gap-baselinered-dist-buildfail", { build: "fail" });
  const baselineDir = path.join(fx.base, "baseline");
  const prevFailFor = process.env.FIXTURE_FAIL_BUILD_FOR;
  process.env.FIXTURE_FAIL_BUILD_FOR = baselineDir; // 只让**基线树**的构建失败（任务树照常构建）
  t.after(() => {
    if (prevFailFor === undefined) delete process.env.FIXTURE_FAIL_BUILD_FOR; else process.env.FIXTURE_FAIL_BUILD_FOR = prevFailFor;
    cleanup(fx);
  });
  commitTaskChange(fx);
  const r = await runMechanicalFanIn(distFanInOpts(fx, "dist-buildfail", {
    suiteLog: redFor(R2), rerunLog: redFor(R2),
  }));
  assert.equal(r.outcome, "red");
  assert.equal(r.baselineEquivalence?.verdict?.kind, "not-evaluated", "a failed build is 'could not check', never an exemption");
  const reason = String(r.baselineEquivalence.verdict.reason);
  assert.match(reason, /baseline prebuild failed/);
  assert.match(reason, /build-dist\.mjs/, "the reason must name the build command that failed");
  const obs = r.baselineEquivalence.developRedObservation;
  assert.equal(obs.state, "not-evaluated");
  assert.equal(obs.reasonKind, "baseline-prebuild-failed");
  assert.equal(r.baselineEquivalence.prebuild?.prebuiltSource, "build-failed");
  assert.equal(typeof r.baselineEquivalence.prebuild?.buildDistMs, "number", "the failed build still reports the wall clock it burned");
  assert.ok(!traceSteps(fx, "dist-buildfail").includes("baseline-red-exempt"));
  // 基线重跑**根本没跑**（构建先失败）⇒ 这一轮没有基线重跑日志（⛔ 不是「跑了但读不懂」）。
  const baselineLogs = fs.readdirSync(path.join(fx.repo, ".quay")).filter((f) => f.includes("~baseline-") && f.endsWith(".log"));
  assert.deepEqual(baselineLogs, [], "the rerun must not even start when the build failed");
  console.log(`[AC1 fail-closed] verdict=${r.baselineEquivalence.verdict.kind} reasonKind=${obs.reasonKind} reason=${reason}`);
});

// ── AC2 负臂（真基线树 + 真 dist）：任务自己引入的红仍不豁免 ─────────────────────────────────────────
test("AC2 (negative control, real baseline) — with a built baseline worktree, a red the task introduced is STILL hard-red (task-introduced-red)", async (t) => {
  const fx = makePrebuildFixture("negdist", "gap-baselinered-dist-neg", { build: "ok" });
  t.after(() => cleanup(fx));
  commitTaskChange(fx);
  const r = await runMechanicalFanIn(distFanInOpts(fx, "dist-neg", {
    // 合并树上是既存红 R2 **和**任务自己引入的 mine；基线树上只有 R2。
    suiteLog: redFor(R2) + redFor(MINE), rerunLog: redFor(R2) + redFor(MINE),
  }));
  assert.equal(r.outcome, "red", `a task-introduced red must stay red (got ${r.outcome}/${r.step})`);
  assert.equal(r.baselineEquivalence?.verdict?.kind, "hard-red");
  assert.equal(r.baselineEquivalence.verdict.reason, "task-introduced-red");
  // 基线这一次**真的跑成了**（非 PREBUILT_DIST_MISSING）：判词来自真签名比较，不是「读不懂」的兜底。
  const log = newestBaselineLog(fx);
  assert.doesNotMatch(log, /PREBUILT_DIST_MISSING/);
  // 基线日志的 provenance 行说出**基线自己**的 source（⛔ 不是沿用任务树那个）。
  assert.match(log, /prebuilt-dist source=fresh-build fresh/);
  assert.match(log, /plugin\/test\/r2\.test\.mjs/);
  assert.ok(!log.includes(MINE), "the baseline tree must NOT produce the task-introduced red");
  assert.ok(!traceSteps(fx, "dist-neg").includes("baseline-red-exempt"));
  console.log(`[AC2 negative] verdict=${r.baselineEquivalence.verdict.kind}/${r.baselineEquivalence.verdict.reason} prebuiltSource=${r.baselineEquivalence.prebuild?.prebuiltSource}`);
});

// ── AC3：同一 tree 不重复构建（第二轮的基线预构建命中 tree 缓存）────────────────────────────────────
test("AC3 — the SAME develop tree is not rebuilt: a second A/B on an unchanged baseline reads prebuiltSource=tree-cache with build_dist_ms=null, and the build log shows the baseline was built exactly once", async (t) => {
  const fx = makePrebuildFixture("reuse", "gap-baselinered-dist-reuse", { build: "ok" });
  const buildLog = path.join(fx.base, "builds.txt");
  const prevEnv = process.env.FIXTURE_BUILD_LOG;
  process.env.FIXTURE_BUILD_LOG = buildLog;
  t.after(() => { if (prevEnv === undefined) delete process.env.FIXTURE_BUILD_LOG; else process.env.FIXTURE_BUILD_LOG = prevEnv; cleanup(fx); });
  commitTaskChange(fx);
  const suiteLog = redFor(R2) + redFor(MINE);
  const rerunLog = redFor(R2) + redFor(MINE);
  // 两轮都判 hard-red ⇒ develop **不动** ⇒ 第二轮的基线树是同一棵 tree。
  const r1 = await runMechanicalFanIn(distFanInOpts(fx, "dist-reuse-1", { suiteLog, rerunLog }));
  const r2 = await runMechanicalFanIn(distFanInOpts(fx, "dist-reuse-2", { suiteLog, rerunLog }));
  assert.equal(r1.baselineEquivalence?.prebuild?.prebuiltSource, "fresh-build");
  assert.equal(typeof r1.baselineEquivalence.prebuild.buildDistMs, "number");
  assert.equal(r2.baselineEquivalence?.prebuild?.prebuiltSource, "tree-cache", "the second A/B must reuse the tree-keyed prebuild");
  assert.equal(r2.baselineEquivalence.prebuild.buildDistMs, null, "no build ran ⇒ 0 would be a lie (缺值 = 未查)");
  assert.equal(r2.baselineEquivalence.prebuild.treeKeyedReuse, true);
  // 直接量：build 脚本自报的行里，基线路径只出现一次（⛔ 不靠 prebuiltSource 这个自报标签反推）。
  const baselineRuns = fs.readFileSync(buildLog, "utf8").split("\n")
    .filter((l) => l === path.join(fx.base, "baseline")).length;
  assert.equal(baselineRuns, 1, "one tree ⇒ one build (the second round restored the prebuild instead)");
  const ev = baselineRedEvents(fx).filter((e) => e.task === fx.task);
  assert.equal(ev.length, 2);
  assert.deepEqual(ev.map((e) => e.prebuiltSource), ["fresh-build", "tree-cache"]);
  assert.equal(ev[1].build_dist_ms, null);
  assert.equal(ev[1].treeKeyedReuse, true);
  console.log(`[AC3] round1=${ev[0].prebuiltSource}/${ev[0].build_dist_ms}ms round2=${ev[1].prebuiltSource}/${ev[1].build_dist_ms} baselineBuilds=${baselineRuns}`);
});


// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-fan-in-baseline-comparison-blind-to-spec-reporter-misparks-develop-wide-red
//
// 缺陷：真实 suite 日志是 node **spec reporter**（`✖ <test name> (<ms>)` + `test at <file>:<line>:<col>`），
// 一个 `^not ok` 都没有 ⇒ 旧解析器在【基线侧】恒 `no-failure-signature-lines` ⇒ A/B `not-evaluated`
// ⇒ 一份 develop 本来就红的日志被当「归因不出的基建之谜」，健康的任务被停派（2026-10-13 生产读数）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** 生产日志（`.quay/fan-in-suite-gap-discovery-…~wk-prod-anchor~1791828953643-00613d.log` 6005-6056 行）
 *  里 `✖ failing tests:` 块的**逐字**摘录：两条 `test at …prod-data-audit.test.mjs:N:1` + `✖` 配对。
 *  ⛔ 只把 `:line` 之外的内容原样保留——栈帧里的 worktree 绝对路径与耗时都是【易变量】，正是要证明
 *  「不靠它们也能在两棵树之间对齐」的那部分。 */
const PROD_SPEC_BLOCK = [
  "✖ failing tests:",
  "",
  "test at plugin/test/prod-data-audit.test.mjs:227:1",
  "✖ AC1/AC2/AC3/AC5/AC6 REAL-CARRIER — audit against production reproduces manager re-checks (15439.958259ms)",
  "  Error: Cannot create a string longer than 0x1fffffe8 characters",
  "      at Object.readFileSync (node:fs:483:20)",
  "      at classifyCarrier (file:///data/home/yale/work/quay-worktrees/gap-discovery-method-per-round-quota-verify-reserve-deep-reflection/plugin/scripts/prod-data-audit.ts:426:18)",
  "      at buildAudit (file:///data/home/yale/work/quay-worktrees/gap-discovery-method-per-round-quota-verify-reserve-deep-reflection/plugin/scripts/prod-data-audit.ts:658:17)",
  "      at getAudit (file:///data/home/yale/work/quay-worktrees/gap-discovery-method-per-round-quota-verify-reserve-deep-reflection/plugin/test/prod-data-audit.test.mjs:50:35)",
  "      at TestContext.<anonymous> (file:///data/home/yale/work/quay-worktrees/gap-discovery-method-per-round-quota-verify-reserve-deep-reflection/plugin/test/prod-data-audit.test.mjs:228:17)",
  "      at Test.runInAsyncScope (node:async_hooks:227:14)",
  "      at Test.run (node:internal/test_runner/test:1402:25)",
  "      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)",
  "      at Test.postRun (node:internal/test_runner/test:1542:19)",
  "      at Test.run (node:internal/test_runner/test:1467:12) {",
  "    code: 'ERR_STRING_TOO_LONG'",
  "  }",
  "",
  "test at plugin/test/prod-data-audit.test.mjs:309:1",
  "✖ AC1 explicit carriers are always reported even at zero position-based refs (17136.819347ms)",
  "  Error: Cannot create a string longer than 0x1fffffe8 characters",
  "      at Object.readFileSync (node:fs:483:20)",
  "      at classifyCarrier (file:///data/home/yale/work/quay-worktrees/gap-discovery-method-per-round-quota-verify-reserve-deep-reflection/plugin/scripts/prod-data-audit.ts:426:18)",
  "      at buildAudit (file:///data/home/yale/work/quay-worktrees/gap-discovery-method-per-round-quota-verify-reserve-deep-reflection/plugin/scripts/prod-data-audit.ts:658:17)",
  "      at getAudit (file:///data/home/yale/work/quay-worktrees/gap-discovery-method-per-round-quota-verify-reserve-deep-reflection/plugin/test/prod-data-audit.test.mjs:50:35)",
  "      at TestContext.<anonymous> (file:///data/home/yale/work/quay-worktrees/gap-discovery-method-per-round-quota-verify-reserve-deep-reflection/plugin/test/prod-data-audit.test.mjs:311:17)",
  "      at Test.runInAsyncScope (node:async_hooks:227:14)",
  "      at Test.run (node:internal/test_runner/test:1402:25)",
  "      at Test.processPendingSubtests (node:internal/test_runner/test:974:18)",
  "      at Test.postRun (node:internal/test_runner/test:1542:19)",
  "      at Test.run (node:internal/test_runner/test:1467:12) {",
  "    code: 'ERR_STRING_TOO_LONG'",
  "  }",
  "",
].join("\n");
/** 该摘录在【任务树】上的完整形态：整份 suite 日志还带文件级 `__PERFILE__ … passed=false`（基线侧那份
 *  重跑日志没有——这是**记录粒度差**，不是红点集合差）。 */
const PROD_TASK_LOG = `__PERFILE__ duration_ms=32924 plugin/test/prod-data-audit.test.mjs passed=false end_ms=1 cpu_ms=1 mem_peak_kb=1\n${PROD_SPEC_BLOCK}__PERFILE__ duration_ms=32924 plugin/test/prod-data-audit.test.mjs passed=false end_ms=2 cpu_ms=1 mem_peak_kb=1\n`;

/** AC1 的正控：生产 spec 块（两对 `test at` + `✖`）⇒ evaluated:true 且【两条】签名；同一摘录在两侧
 *  ⇒ 判为 develop-wide（逐字相同 ⇒ exempt，⛔ 不是「读不懂」）。 */
test("AC1 (spec positive control) — the verbatim production spec-reporter block parses to 2 signatures, and the SAME block on both sides reads develop-wide (exempt)", () => {
  const task = parseFailureSignatures(PROD_SPEC_BLOCK, "/wt/repo");
  assert.equal(task.evaluated, true, `spec block must be evaluable, got ${JSON.stringify(task)}`);
  assert.equal(task.signatures.length, 2, `exactly 2 signatures, got ${JSON.stringify(task.signatures)}`);
  // 身份 = (file, test name)；`:line` 与耗时都【不】入身份（行号跨分支漂移、耗时每次不同）。
  assert.deepEqual(task.signatures.map((s) => s.file), [
    "plugin/test/prod-data-audit.test.mjs",
    "plugin/test/prod-data-audit.test.mjs",
  ]);
  assert.match(task.signatures[0].text, /^AC1\/AC2\/AC3\/AC5\/AC6 REAL-CARRIER — audit against production reproduces manager re-checks \[code: ERR_STRING_TOO_LONG\]$/);
  assert.match(task.signatures[1].text, /^AC1 explicit carriers are always reported even at zero position-based refs \[code: ERR_STRING_TOO_LONG\]$/);
  assert.doesNotMatch(task.signatures[0].text, /15439/, "the duration must be stripped (it differs run to run)");
  assert.doesNotMatch(task.signatures[0].text, /:227/, "the :line must not enter the identity (it drifts between branches)");

  // 同一摘录、两侧各自的 root（绝对路径按各自 root 归一）⇒ 逐字相同 ⇒ develop-wide。
  const base = parseFailureSignatures(PROD_SPEC_BLOCK, "/wt/base");
  const v = compareFailureSignatures(task.signatures, base.signatures);
  assert.equal(v.kind, "exempt", `identical on both sides ⇒ develop-wide, got ${JSON.stringify(v)}`);
  assert.equal(v.unchanged, 2);

  // 真实形态：任务侧是整份 suite 日志（多一条文件级 `__PERFILE__`），基线侧是失败文件重跑（没有它）
  // ⇒ 文件级标记被 [相同文件的] 测试级签名**吸收**，两棵树仍判据相同（⛔ 记录粒度差不得读成新红）。
  const realTask = parseFailureSignatures(PROD_TASK_LOG, "/wt/repo");
  assert.equal(realTask.evaluated, true);
  assert.deepEqual(realTask.signatures, task.signatures, "the file-level __PERFILE__ marker is subsumed by the file's test-level spec signatures");
  assert.equal(compareFailureSignatures(realTask.signatures, base.signatures).kind, "exempt");
});

/** AC2(a)：spec 形态的日志里【没有】**✖** 也没有 `test at` ⇒ 仍然 not-evaluated（⛔ 一个「没有信号」的
 *  日志绝不能被读成「两侧相同」——那正是本缺陷的反方向：把「没读到」伪装成「一致」）。 */
test("AC2(a) (negative control) — a spec-shaped log with no ✖ and no `test at` stays not-evaluated (an absent signal is never read as 'identical')", () => {
  const clean = parseFailureSignatures("ℹ tests 10\nℹ pass 10\nℹ fail 0\nℹ duration_ms 100\n", "/wt/repo");
  assert.equal(clean.evaluated, false);
  assert.equal(clean.reason, "no-failure-signature-lines");
  // 连汇总行 `✖ <name>`（没有 `test at` 配对）也不得被当成失败点——它不带文件身份。
  const unpaired = parseFailureSignatures("✖ failing tests:\n\n✖ some failing name (12.5ms)\n", "/wt/repo");
  assert.equal(unpaired.evaluated, false, "an unpaired ✖ line carries no file identity ⇒ not a signature");
  assert.equal(unpaired.reason, "no-failure-signature-lines");
});

/** AC2(b)：分支侧独有的一条 spec 失败 ⇒ ⛔ 不得被豁免（豁免只覆盖「不变差」的方向）。 */
test("AC2(b) (negative control) — a branch-side spec failure the baseline lacks is NOT exempt (task-introduced-red)", () => {
  const branchOnly = `${PROD_SPEC_BLOCK}test at plugin/test/mine.test.mjs:12:1\n✖ my brand new test fails (3.5ms)\n\n      at x (x.js:1:1) {\n    code: 'ERR_ASSERTION'\n  }\n`;
  const task = parseFailureSignatures(branchOnly, "/wt/repo");
  const base = parseFailureSignatures(PROD_SPEC_BLOCK, "/wt/repo");
  assert.equal(task.evaluated, true);
  const v = compareFailureSignatures(task.signatures, base.signatures);
  assert.equal(v.kind, "hard-red");
  assert.equal(v.reason, "task-introduced-red");
  assert.deepEqual(v.added.map((a) => a.file), ["plugin/test/mine.test.mjs"]);
  // 同一 spec id 但错误码变了 ⇒ changed-assertion（⛔ 不折成新 id）。
  const changedCode = PROD_SPEC_BLOCK.replace(/ERR_STRING_TOO_LONG/g, "ERR_OUT_OF_MEMORY");
  const vc = compareFailureSignatures(parseFailureSignatures(changedCode, "/wt/repo").signatures, base.signatures);
  assert.equal(vc.kind, "hard-red");
  assert.equal(vc.reason, "changed-assertion");
  assert.deepEqual(vc.changed.map((c) => c.file), ["plugin/test/prod-data-audit.test.mjs", "plugin/test/prod-data-audit.test.mjs"]);
});

/** AC2(c)：既有 TAP / `__PERFILE__` 夹具的解析结果**逐字不变**（spec 分支只是并列的第三条通路）。
 *  ⛔ 本用例【不】依赖 spec 分支：把 spec 识别整体删掉，它仍须全绿——这正是「TAP 面没被动过」的判据。 */
test("AC2(c) (negative control) — the existing TAP/__PERFILE__ fixtures give byte-identical results (independent of the spec branch)", () => {
  assert.deepEqual(parseFailureSignatures(redLog("/wt/repo/plugin/test/a.test.mjs", "a is broken"), "/wt/repo").signatures,
    [{ file: "plugin/test/a.test.mjs", text: "a is broken" }]);
  const tap = "not ok 1 - plugin/test/b.test.mjs: b is broken\nnot ok 2 - plugin/test/c.test.mjs: c is broken\n";
  assert.deepEqual(parseFailureSignatures(tap, "/wt/repo").signatures, [
    { file: "plugin/test/b.test.mjs", text: "b is broken" },
    { file: "plugin/test/c.test.mjs", text: "c is broken" },
  ]);
  // 行序不变（`failureSignatureSetKey` 会排序，但 signatures 数组本身是行序——夹具/诊断都读它）。
  const mixed = redLog("plugin/test/a.test.mjs", "a is broken") + tap;
  assert.deepEqual(parseFailureSignatures(mixed, "/wt/repo").signatures.map((s) => s.file),
    ["plugin/test/a.test.mjs", "plugin/test/b.test.mjs", "plugin/test/c.test.mjs"]);
  // 三态取值也不变。
  assert.equal(parseFailureSignatures("", "/wt").reason, "empty-suite-log");
  assert.equal(parseFailureSignatures("all good\n# fail 0\n", "/wt").reason, "no-failure-signature-lines");
});

/** Plan 第 2 条：混合输出（TAP + spec）取**并集**，按 (file, text) 去重。 */
test("Plan-2 (mixed output) — a TAP + spec log yields the deduplicated union of both extractors", () => {
  const tap = "not ok 1 - plugin/test/b.test.mjs: b is broken\nnot ok 2 - plugin/test/c.test.mjs: c is broken\n";
  const union = parseFailureSignatures(tap + PROD_SPEC_BLOCK, "/wt/repo");
  assert.equal(union.evaluated, true);
  assert.deepEqual(union.signatures.map((s) => s.file), [
    "plugin/test/b.test.mjs", "plugin/test/c.test.mjs",
    "plugin/test/prod-data-audit.test.mjs", "plugin/test/prod-data-audit.test.mjs",
  ], "union, in line order");
  // 逐字重复的一行 ⇒ 不产生第二条签名（去重身份 = (file, text)）。
  const twice = parseFailureSignatures(PROD_SPEC_BLOCK + PROD_SPEC_BLOCK, "/wt/repo");
  assert.equal(twice.signatures.length, 2, "the same red point twice is still ONE signature");
});

/** AC4：判词不得在解析器**已归因到 ≥1 个失败文件**时说「无法归因」。生产读数（2026-10-12T18:21Z 那条
 *  needs-human）里同一句话一边写「失败无法归因」、一边在括号里写 `parser attributed 1 failing file(s)`
 *  ——本用例用【同一形状】的夹具把渲染文本取出来，并给出 files 为空的反向控制臂。 */
test("AC4 — the needs-human/stop wording never says 「无法归因」 while the parser attributed ≥1 failing file", (t) => {
  const NOW = Date.parse("2026-10-13T02:21:00.000Z");
  const FILE = "plugin/test/prod-data-audit.test.mjs";
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "fanin-ac4-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "test"), { recursive: true });
  fs.writeFileSync(path.join(root, FILE), "", "utf8");
  // ⛔ 不写 tasks/gap-a.md ⇒ delta 读不懂 ⇒ insufficient-data-fallback（生产形状），但 failingTestFiles 非空。
  const twoRoundsApart = (ms) => `__PERFILE__ duration_ms=${ms} ${FILE} passed=false end_ms=1\n${PROD_SPEC_BLOCK}`;
  fs.writeFileSync(path.join(root, ".quay", "fan-in-suite-gap-a-1.log"), twoRoundsApart(32924), "utf8");
  fs.writeFileSync(path.join(root, ".quay", "fan-in-suite-gap-a-2.log"), twoRoundsApart(32925), "utf8");
  fs.writeFileSync(path.join(root, ".quay", "worker-outcome.jsonl"),
    JSON.stringify({
      ts: new Date(NOW - 3600_000).toISOString(), task: "gap-a", final_state: "exited-not-landed",
      mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: "fan-in-suite-gap-a-1.log" },
    }) + "\n", "utf8");
  // 生产那条 outcome 的逐字读数：基线比较 not-evaluated（本缺陷之前，spec 日志在基线侧恒读不懂）。
  const outcome = {
    ts: new Date(NOW).toISOString(), final_state: "exited-not-landed",
    mechanical_fan_in: {
      outcome: "red", step: "suite", suiteLog: "fan-in-suite-gap-a-2.log",
      baselineEquivalence: {
        verdict: { kind: "not-evaluated", reason: "baseline-side signatures unevaluable: no-failure-signature-lines" },
        baselineWorktree: null, log: null,
      },
    },
  };
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.equal(j.verdict, "insufficient-data-fallback", `夹具必须落在归因不出的路径上：${j.reason}`);
  assert.deepEqual(j.failingTestFiles, [FILE], "判定器【读到了】失败文件——这正是旧判词说反话的那条路径");
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "stop-terminal", "两次归因不出 ⇒ 停（动作语义逐字不变）");
  assert.doesNotMatch(d.reason, /could not be attributed to any failing test file/, "⛔ 判词不得与判定器自己的读数相反");
  assert.match(d.reason, /baseline comparison not evaluated: baseline-side signatures unevaluable/, "判词必须点名【真态】：基线比较未评估");

  const note = exitedNotLandedStopNote(d, j);
  assert.doesNotMatch(note, /无法归因/, `归因到 ≥1 个文件时不得说「无法归因」：${note}`);
  assert.match(note, /suite 红已归因到 1 个失败文件/, "如实报出已归因的条数");
  assert.match(note, new RegExp(FILE.replace(/[.]/g, "\\.")), "点名那个文件");
  // 两臂输出必须不同（否则该读数与字段无关 ⇒ 恒真量，硬规则 4）。对照臂给【确实一个也没归因出】的形状：
  // 判词与判据同源复算，故对照臂自己那条 reason 也取旧措辞（⛔ 不把非空臂的 reason 拼到空臂上）。
  const noteEmpty = exitedNotLandedStopNote(
    { ...d, reason: "suite red could not be attributed to any failing test file in 2 consecutive rounds (bounded to at most one retry) — infra/contract suspected, not an implementable defect; stopping instead of spending another worker session" },
    { ...j, failingTestFiles: [] },
  );
  assert.match(noteEmpty, /无法归因/, `files 为空 ⇒ 如实说「无法归因」：${noteEmpty}`);
  assert.doesNotMatch(noteEmpty, /已归因到/, "对照臂不得凭空报出归因条数");
  assert.notEqual(note, noteEmpty, "两臂输出必须可区分");
  // AC4 要求「贴渲染文本」——入测试输出（证据取自真实运行，⛔ 不是手抄）。
  console.log(`AC4 arm A (failingTestFiles 非空): ${note}`);
  console.log(`AC4 arm B (failingTestFiles 为空): ${noteEmpty}`);
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════
// gap-ac8-production-surface-billed-per-task — GLOBAL production-surface readings
//
// THE DEFECT (production, rounds 68/71/84/85): `packages/quay/test/goal-store.test.mjs`'s
// "能力闸 AC8(生产面) — 本仓库真 goals 树零误报" reads this workspace's LIVE `goals/` tree — a BASELINE
// property — yet its red was billed to every task's red set (and, with a second task-level red in the
// same round, pushed the set to 4). Four rounds were baseline-A/B-exempted and landed, so no task was
// closed wrongly, but the billing polluted every task's red set and the attribution named sibling
// files.
//
// THE MECHANISM: an explicit registry (runner-red-parse.ts GLOBAL_SURFACE_TESTS) names the failure
// point (`file` + exact spec-reporter test name) and the SURFACE whose change makes it attributable
// (`goals/` + the judge implementation + the test file itself). A signature is split OUT of the
// task-attributable red set only when (a) it matches the registry AND (b) the task's own committed
// delta does not touch that surface. The verdict (and therefore `.quay/baseline-red-rounds.jsonl`'s
// signature) is derived from the attributable set only.
//
// FALSIFIABILITY: AC1's e2e uses a clean develop baseline — without the split the AC8 point is
// `task-introduced-red` and the task cannot land; with it the task lands. AC2's e2e is the same
// fixture with a `goals/` change in the task's delta — it must stay hard-red and the durable red-set
// signature must name it.
// ═══════════════════════════════════════════════════════════════════════════════════════════════════
const AC8_TEST_NAME = "能力闸 AC8(生产面) — 本仓库真 goals 树零误报：这把闸不是无差别拒绝";
const AC8_TEST_FILE = "packages/quay/test/goal-store.test.mjs";
/** The verbatim round-68 spec-reporter block (assertion text abbreviated after the AssertionError line). */
function ac8SpecRedLog() {
  return [
    "✖ failing tests:",
    "",
    `test at ${AC8_TEST_FILE}:2381:1`,
    `✖ ${AC8_TEST_NAME} (83.239163ms)`,
    "  AssertionError [ERR_ASSERTION]: 1 条现存判据被误判为非只读 —— 这把闸在生产上会开始拒绝真判据",
    "ℹ fail 1",
    "",
  ].join("\n");
}
const CLEAN_BASELINE_LOG = ["ℹ tests 0", "ℹ pass 0", "ℹ fail 0", "ℹ cancelled 0", ""].join("\n");
function ac8Signature() {
  return { file: AC8_TEST_FILE, text: AC8_TEST_NAME, name: AC8_TEST_NAME };
}
function sharedStepTrace(root) {
  const f = path.join(root, ".quay", "fan-in-step-trace.jsonl");
  if (!fs.existsSync(f)) return [];
  return fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
}

test("unit (gap-ac8) — splitAttributableFailures: a registered global reading is split out iff the task delta does NOT touch its surface", () => {
  const sig = ac8Signature();
  // (a) task delta unrelated to goals/ ⇒ GLOBAL (not attributable).
  const unrelated = splitAttributableFailures([sig], [CODE_FILE]);
  assert.deepEqual(unrelated.attributable, [], "an unrelated delta must not be billed for a global reading");
  assert.deepEqual(unrelated.global, [sig]);
  assert.deepEqual(unrelated.globalDeclarations.map((d) => d.id), ["goal-store-ac8-production-face"]);
  // (b) the input surface itself changed ⇒ ATTRIBUTABLE (the gate is being broken, not observed).
  for (const d of ["goals/AC-999-fixture.md", "packages/quay/src/core/criterion-capability.ts", "packages/quay/src/core/goal-store.ts", AC8_TEST_FILE]) {
    const s = splitAttributableFailures([sig], [d]);
    assert.deepEqual(s.attributable, [sig], `a delta touching ${d} must stay task-attributable`);
    assert.deepEqual(s.global, []);
  }
  // (c) unknown delta ⇒ nothing split (fail-closed: "unknown" must not buy an exemption).
  assert.deepEqual(splitAttributableFailures([sig], null).attributable, [sig]);
  // (d) no test NAME (a file-level __PERFILE__ marker / TAP line) ⇒ not tied to the declared test.
  const unnamed = { file: AC8_TEST_FILE, text: "some assertion text" };
  assert.deepEqual(splitAttributableFailures([unnamed], [CODE_FILE]).attributable, [unnamed]);
  // (e) the registry is keyed by (file AND exact name): another test in the SAME file stays attributable.
  const siblingTest = { file: AC8_TEST_FILE, text: "能力闸 AC9 — another test", name: "能力闸 AC9 — another test" };
  assert.deepEqual(splitAttributableFailures([siblingTest], [CODE_FILE]).attributable, [siblingTest]);
  // (f) the same NAME in a DIFFERENT file stays attributable.
  const otherFile = { file: "plugin/test/other.test.mjs", text: AC8_TEST_NAME, name: AC8_TEST_NAME };
  assert.deepEqual(splitAttributableFailures([otherFile], [CODE_FILE]).attributable, [otherFile]);
});

test("AC1 e2e (gap-ac8) — a task that does not touch goals/ is NOT billed for the global AC8(生产面) reading: the real fan-in lands it on a CLEAN develop baseline", async (t) => {
  const fx = makeFixture("ac8global", "gap-ac8-fixture-global");
  t.after(() => cleanup(fx));
  const r = await runMechanicalFanIn(fanInOpts(fx, "ac8-global", {
    suiteLog: ac8SpecRedLog(),
    rerunLog: ac8SpecRedLog(),
    // develop is CLEAN on this reading ⇒ pre-fix the A/B reads the AC8 point as task-introduced.
    baselineRerunCommand: emit(CLEAN_BASELINE_LOG, 0),
  }));
  assert.equal(r.outcome, "landed", `a task unrelated to goals/ must land despite the global red (step=${r.step} reason=${r.reason})`);
  assert.equal(r.baselineEquivalence?.verdict?.kind, "exempt");
  assert.equal(r.baselineEquivalence?.verdict?.unchanged, 0, "zero attributable red points reach the A/B (the global one was split out)");
  assert.equal(r.baselineEquivalence?.verdict?.signature, "", "the red-set signature is derived from ATTRIBUTABLE reds only (empty here)");
  assert.deepEqual((r.baselineEquivalence?.globalSurface ?? []).map((s) => s.file), [AC8_TEST_FILE]);
  assert.deepEqual(r.baselineEquivalence?.globalSurfaceDeclarations?.map((d) => d.id), ["goal-store-ac8-production-face"]);
  // Production carrier: the shared step trace records the classification (not prose).
  const trace = sharedStepTrace(fx.repo).filter((e) => e.step === "baseline-red" && e.runId === "ac8-global");
  assert.equal(trace.length, 1, `the baseline-red trace must be recorded once; got ${JSON.stringify(trace)}`);
  assert.equal(trace[0].globalSurfaceRed, 1);
  assert.deepEqual(trace[0].globalSurfaceTests, ["goal-store-ac8-production-face"]);
  // …and the durable red-set carrier has NO row for a landed round.
  assert.deepEqual(readBaselineRedRounds(fx.repo), []);
});

test("AC2 e2e (gap-ac8) — a task whose OWN delta changes the reading's input surface (goals/) stays task-attributable hard-red", async (t) => {
  const fx = makeFixture("ac8attr", "gap-ac8-fixture-attributable");
  t.after(() => cleanup(fx));
  // The task itself adds a goal criterion (the "新增一条会误拒的 goal criterion" arm) and declares it.
  write(fx.worktree, "goals/AC-999-fixture.md", "---\nid: AC-999\nkind: criterion\nstatus: achieved\ngoal: GOAL-999\ncriterion: exit 0\n---\n");
  const taskFile = path.join(fx.worktree, "tasks", `${fx.task}.md`);
  const bodyText = fs.readFileSync(taskFile, "utf8").replace(`- tasks/${fx.task}.md`, `- goals/AC-999-fixture.md\n- tasks/${fx.task}.md`);
  fs.writeFileSync(taskFile, bodyText, "utf8");
  git(fx.worktree, ["add", "-A"]);
  git(fx.worktree, ["commit", "-q", "-m", "add a goal criterion (touches the reading's input surface)"]);
  const r = await runMechanicalFanIn(fanInOpts(fx, "ac8-attr", {
    suiteLog: ac8SpecRedLog(),
    rerunLog: ac8SpecRedLog(),
    baselineRerunCommand: emit(CLEAN_BASELINE_LOG, 0),
  }));
  assert.equal(r.outcome, "red", `a task that changed goals/ must stay red (got ${r.outcome})`);
  assert.equal(r.baselineEquivalence?.verdict?.kind, "hard-red");
  assert.equal(r.baselineEquivalence?.verdict?.reason, "task-introduced-red");
  assert.deepEqual(r.baselineEquivalence?.verdict?.added.map((a) => a.file), [AC8_TEST_FILE]);
  assert.deepEqual(r.baselineEquivalence?.globalSurface ?? [], [], "no global split when the delta touches the surface");
  // The durable red-set carrier DOES name it here — classification is not a blanket pass.
  const rounds = readBaselineRedRounds(fx.repo);
  assert.equal(rounds.length, 1);
  assert.deepEqual(rounds[0].blocked, [AC8_TEST_FILE]);
  assert.match(rounds[0].signature, /能力闸 AC8\(生产面\)/);
});

test("AC4 guard — the AC8(生产面) test still runs in the real file with the same predicate, and the file's test count has not shrunk", () => {
  const src = fs.readFileSync(path.join(REPO, AC8_TEST_FILE), "utf8");
  // The declared test still exists, by its exact name…
  assert.ok(src.includes(`test("${AC8_TEST_NAME}"`), "the registered test name must exist verbatim in the real file (⛔ registry drift)");
  // …still reads the workspace's LIVE goals/ tree (the global input the registry names)…
  assert.match(src, /const goalsDir = path\.resolve\([\s\S]*?"goals"\)/, "the production-face test must still read the live goals/ tree");
  // …and the file still carries at least the tests it carried when this mechanism landed (ratchet: ⛔ no
  // test may be deleted or skipped to make the global red disappear).
  const count = (src.match(/^\s*test\(/gm) ?? []).length;
  assert.ok(count >= 103, `goal-store.test.mjs must keep >= 103 tests (got ${count}) — ⛔ the gate is not weakened by removing tests`);
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-fan-in-failure-signature-empty-marker-absorbs-tap — 空 marker 对 TAP 盲 + 双路径文本不同源
//
// 生产读数（claudecodeui 2026-12-14 22:58–23:32，连续 6 轮、跨 3 个任务）：每轮 suite 的唯一红都是
// develop 自带的同一个红点，而 baseline-red 读数逐字同形地写 `{"verdict":"hard-red",
// "hardReason":"changed-assertion","added":0,"changed":1}` —— 同一个红点被判成「任务改了断言」。
// 根因两条：① `__PERFILE__ … passed=false` 的断言文本只在前 8 行里找，找不到就 push 空串（而真实
// repoter 的 `__PERFILE__` 行**本来就不带**失败文本）；② 「吸收」只认 spec 形态，TAP 文本签名不置位
// ⇒ 同一文件既有 TAP 文本签名又有空 marker 时，空 marker 存活；③ marker 分支用正则**剥掉**
// `AssertionError [ERR_ASSERTION]: ` 前缀、TAP 分支把整段原文当 text ⇒ 同一断言在两条解析路径上
// **永不逐字相等**。下面四条用例就是这三条修法的可证伪面（⛔ 不是「读一遍代码觉得对」）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** 生产形态的合成日志：`__PERFILE__ … passed=false`，TAP 文本行在 **40 行之后**（远超 8 行前瞻窗口）。 */
function markerThenDistantTap(file, assertion, gapLines = 40) {
  return `__PERFILE__ duration_ms=1 ${file} passed=false end_ms=1\n`
    + `${"filler line (no failure text here)\n".repeat(gapLines)}`
    + `not ok - ${file}: AssertionError [ERR_ASSERTION]: ${assertion}\n`;
}

test("AC1 (absorption generalization, positive arm) — a marker whose assertion sits 40 lines away is absorbed by the file's TAP text signature ⇒ exactly ONE text-bearing signature", () => {
  const log = markerThenDistantTap("plugin/test/ratchet.test.mjs", "ratchet: ChatMessagesPane 855 > 853");
  const p = parseFailureSignatures(log, "/wt/repo");
  assert.equal(p.evaluated, true, `must be evaluable, got ${JSON.stringify(p)}`);
  assert.equal(p.signatures.length, 1, `ONE signature for the red point (the empty marker must be absorbed), got ${JSON.stringify(p.signatures)}`);
  assert.deepEqual(p.signatures, [{ file: "plugin/test/ratchet.test.mjs", text: "ratchet: ChatMessagesPane 855 > 853" }]);
  assert.notEqual(p.signatures[0].text, "", "the surviving signature must carry text");
});

test("AC2 (negative control) — a marker-only log (NO text signature anywhere) keeps its empty signature and still reads task-introduced-red (⛔ never exempt)", () => {
  // 无条件丢弃空 marker 会让「只有 __PERFILE__ 的 develop 红」变成 exempt ⇒ 放行真红。本臂就是那条负控。
  const log = "__PERFILE__ duration_ms=1 plugin/test/only-marker.test.mjs passed=false end_ms=1\n" + "filler line\n".repeat(40);
  const p = parseFailureSignatures(log, "/wt/repo");
  assert.equal(p.evaluated, true);
  assert.deepEqual(p.signatures, [{ file: "plugin/test/only-marker.test.mjs", text: "" }],
    "with no text signature in the file, the empty marker IS the only identity — it must survive");
  const v = compareFailureSignatures(p.signatures, []);
  assert.equal(v.kind, "hard-red");
  assert.equal(v.reason, "task-introduced-red", `a marker-only red must read task-introduced-red, got ${JSON.stringify(v)}`);
});

test("AC3 (text normalization) — the same assertion yields BYTE-IDENTICAL text from a marker window and from a TAP line, and compares exempt", () => {
  const assertion = "ratchet: ChatMessagesPane 855 > 853";
  const fromMarker = parseFailureSignatures(redLog("plugin/test/ratchet.test.mjs", assertion), "/wt/repo");
  const fromTap = parseFailureSignatures(`not ok 1 - plugin/test/ratchet.test.mjs: AssertionError [ERR_ASSERTION]: ${assertion}\n`, "/wt/repo");
  assert.equal(fromMarker.evaluated, true);
  assert.equal(fromTap.evaluated, true);
  assert.equal(fromMarker.signatures[0].text, assertion, `marker text: ${JSON.stringify(fromMarker.signatures[0].text)}`);
  assert.equal(fromTap.signatures[0].text, assertion, `TAP text: ${JSON.stringify(fromTap.signatures[0].text)}`);
  assert.equal(fromMarker.signatures[0].text, fromTap.signatures[0].text, "the two parse paths must agree verbatim on the same assertion");
  const v = compareFailureSignatures(fromTap.signatures, fromMarker.signatures);
  assert.equal(v.kind, "exempt", `the same red point on two record shapes is a develop-wide red, got ${JSON.stringify(v)}`);
});

test("AC5 (parser prefers the reporter's token) — a token-carrying marker whose TAP line sits 1000 lines away still yields the token's text; without the token the AC1 fallback takes over", () => {
  const file = "plugin/test/crash.test.mjs";
  const token = "cannot open fixture .quay/fixture.json";
  const filler = "filler line (no failure text here)\n".repeat(1000);
  const withToken = `__PERFILE__ duration_ms=1 ${file} passed=false end_ms=1\n`
    + `__PERFILE_FAILURE__ ${file} failure=${token}\n`
    + `${filler}not ok - ${file}: AssertionError [ERR_ASSERTION]: late detail\n`;
  const p = parseFailureSignatures(withToken, "/wt/repo");
  assert.equal(p.evaluated, true, `must be evaluable, got ${JSON.stringify(p)}`);
  assert.ok(p.signatures.some((s) => s.file === file && s.text === token),
    `the token's text must be a signature (the parser must READ the token, not only fall back to log text): got ${JSON.stringify(p.signatures)}`);
  // fallback 臂：同一份日志去掉 token ⇒ AC1 的吸收仍然给出【带文本】的签名（TAP 行在 1000 行外也一样）。
  const noToken = withToken.replace(/^__PERFILE_FAILURE__ .*\n/m, "");
  const q = parseFailureSignatures(noToken, "/wt/repo");
  assert.equal(q.evaluated, true);
  assert.deepEqual(q.signatures, [{ file, text: "late detail" }],
    `without a token the log-text fallback must still produce one text-bearing signature, got ${JSON.stringify(q.signatures)}`);
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-routine-semantic-dedup-scan-judge-facade-pair — 两臂的失败记录【粒度不同】⇒ 同一个红点被判成
// changed-assertion
//
// 生产读数（2026-12-29，quay 本仓，`fan-in-suite-…judge-facade-pair~wk-prod-anchor~*-{baseline,}.log`，
// 两个**都是 develop 自带**的红点）：task 臂日志 = full-suite reporter 形态 ⇒ 每个红点**两条**签名
// （spec 的 `test at` + `✖ <name>` 给**测试级**；`__PERFILE_FAILURE__ … failure=<token>` 给**文件级**、
// 带断言文本）；baseline 臂日志 = `loop.rerun_command`（`scripts/test.sh <file…>`）⇒ **只有** spec 形态的
// **测试级**签名（那条窄路径不加载 measure-suite-reporter，⛔ 没有 sidecar）。于是同一红点在两侧是
// 「文件级文本 vs 测试级名字」——永不可能逐字相等 ⇒ `changed-assertion` ⇒ 硬红。
// 判词原文：`{"verdict":"hard-red","hardReason":"changed-assertion","added":0,"changed":1}`（×2 文件）。
//
// 修法（比较侧，⛔ 不动解析侧：token 是任务侧货真价实的信息）：只按**两边都提供了的粒度**比——基线侧
// 对该文件没有任何文件级签名时，任务侧的文件级签名不被读成「断言变了」，而是记进 `uncompared`；
// 前提是该文件的**测试级**签名逐字相等（否则测试级已证明变差，文件级签名不得替它开脱）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** task 臂形态：spec 块（测试级）+ `__PERFILE_FAILURE__` sidecar（文件级 token）。 */
function fullSuiteRedLog(file, testName, assertion) {
  return `__PERFILE__ duration_ms=1 ${file} passed=false end_ms=1\n`
    + `__PERFILE_FAILURE__ ${file} failure=${assertion}\n`
    + `\n✖ failing tests:\n\ntest at ${file}:1:1\n✖ ${testName} (1.5ms)\n`
    + `  AssertionError [ERR_ASSERTION]: ${assertion}\n`;
}

/** baseline 臂形态：窄重跑 —— 只有 spec 块，没有 sidecar（`scripts/test.sh <file…>` 的真实输出形态）。 */
function narrowRerunRedLog(file, testName, assertion) {
  return `\n✖ failing tests:\n\ntest at ${file}:1:1\n✖ ${testName} (1.5ms)\n`
    + `  AssertionError [ERR_ASSERTION]: ${assertion}\n`;
}

const GRAN_FILE = "plugin/test/rework-predictors.test.mjs";
const GRAN_TEST = "AC1: the real corpus yields ≥600 analysable tasks with the full field set";
const GRAN_ASSERTION = "every line of the production carrier parses";

test("granularity (positive arm) — a file-level token on the task side vs a test-level-only baseline is `uncompared`, NOT `changed-assertion` (the pre-existing develop red is exempt)", () => {
  const task = parseFailureSignatures(fullSuiteRedLog(GRAN_FILE, GRAN_TEST, GRAN_ASSERTION), "/wt/repo");
  const base = parseFailureSignatures(narrowRerunRedLog(GRAN_FILE, GRAN_TEST, GRAN_ASSERTION), "/wt/base");
  assert.equal(task.evaluated, true, `task side must parse, got ${JSON.stringify(task)}`);
  assert.equal(base.evaluated, true, `baseline side must parse, got ${JSON.stringify(base)}`);
  // 前提读数（⛔ 不是巧合）：task 侧每个红点两条签名，baseline 侧一条 —— 这正是粒度差。
  assert.equal(task.signatures.length, 2, `task side carries the test-level AND file-level signature, got ${JSON.stringify(task.signatures)}`);
  assert.equal(base.signatures.length, 1, `the narrow rerun carries only the test-level signature, got ${JSON.stringify(base.signatures)}`);
  const v = compareFailureSignatures(task.signatures, base.signatures);
  assert.equal(v.kind, "exempt", `the same pre-existing red on two record granularities must be exempt, got ${JSON.stringify(v)}`);
  assert.equal(v.unchanged, 1, "the test-level point was compared verbatim");
  assert.equal(v.uncompared.length, 1, "the file-level point's text was NOT compared — it must be visible, ⛔ folded into 'equal'");
  assert.deepEqual(v.uncompared[0], { file: GRAN_FILE, text: GRAN_ASSERTION }, "the uncompared point keeps its identity (file + token text)");
});

test("granularity (negative control a) — when the BASELINE also carries file-level text, different text is still `changed-assertion` (⛔ the absorption is not a blanket exemption)", () => {
  const task = parseFailureSignatures(fullSuiteRedLog(GRAN_FILE, GRAN_TEST, GRAN_ASSERTION), "/wt/repo");
  const base = parseFailureSignatures(fullSuiteRedLog(GRAN_FILE, GRAN_TEST, "a DIFFERENT assertion"), "/wt/base");
  const v = compareFailureSignatures(task.signatures, base.signatures);
  assert.equal(v.kind, "hard-red", `a text change must stay hard-red, got ${JSON.stringify(v)}`);
  assert.equal(v.reason, "changed-assertion");
  assert.ok(v.changed.some((c) => c.taskText === GRAN_ASSERTION), `the changed point must be named: ${JSON.stringify(v.changed)}`);
});

test("granularity (negative control b) — a file-level red on a file the baseline never names is `task-introduced-red` (⛔ not exempt)", () => {
  const task = parseFailureSignatures(fullSuiteRedLog(GRAN_FILE, GRAN_TEST, GRAN_ASSERTION), "/wt/repo");
  const base = parseFailureSignatures(narrowRerunRedLog("plugin/test/other.test.mjs", "other breaks", "boom"), "/wt/base");
  const v = compareFailureSignatures(task.signatures, base.signatures);
  assert.equal(v.kind, "hard-red", `a red point absent from the baseline must stay hard-red, got ${JSON.stringify(v)}`);
  assert.equal(v.reason, "task-introduced-red");
  assert.ok(v.added.some((a) => a.file === GRAN_FILE), `the new red must be named: ${JSON.stringify(v.added)}`);
});

test("granularity (negative control c) — a file-level-ONLY task red (no test-level signature) is never matched against a test-level baseline", () => {
  // task 侧只有 sidecar（没有 spec 块）：无从证明「与基线那个测试级签名是同一个点」⇒ 仍硬红。
  const onlyFileLevel = `__PERFILE__ duration_ms=1 ${GRAN_FILE} passed=false end_ms=1\n`
    + `__PERFILE_FAILURE__ ${GRAN_FILE} failure=${GRAN_ASSERTION}\n`;
  const task = parseFailureSignatures(onlyFileLevel, "/wt/repo");
  const base = parseFailureSignatures(narrowRerunRedLog(GRAN_FILE, GRAN_TEST, GRAN_ASSERTION), "/wt/base");
  assert.equal(task.evaluated, true, `must parse, got ${JSON.stringify(task)}`);
  const v = compareFailureSignatures(task.signatures, base.signatures);
  assert.equal(v.kind, "hard-red", `a file-level-only red cannot be proven pre-existing, got ${JSON.stringify(v)}`);
  assert.deepEqual(v.uncompared, [], "nothing may be absorbed without a matching test-level point");
});

test("granularity (negative control d) — a CHANGED test-level assertion keeps the file-level token out of the absorption (still hard-red)", () => {
  const task = parseFailureSignatures(fullSuiteRedLog(GRAN_FILE, GRAN_TEST, GRAN_ASSERTION), "/wt/repo");
  const base = parseFailureSignatures(narrowRerunRedLog(GRAN_FILE, "a renamed test", GRAN_ASSERTION), "/wt/base");
  const v = compareFailureSignatures(task.signatures, base.signatures);
  assert.equal(v.kind, "hard-red", `an unmatched test-level point must not be laundered by the file-level token, got ${JSON.stringify(v)}`);
  assert.deepEqual(v.uncompared, [], "no absorption while the test-level evidence disagrees");
});

// ── 重跑臂的静态检查开关（gap-develop-baseline-fix-20261224t1338z）────────────────────────────────
//
// 载体里那次 `not-evaluated / watchdog-killed` 的成因是**两臂**都被 300s 组 kill：重跑命令
// `test.sh {files}` 在显式文件形态下先跑完整 `run_static_checks()`（本机实测 63.9s/次），而这套静态
// 检查**不是按文件**的判据、本轮已由 scoped 门 + 全量 suite 跑过。修法 = 两臂的 rerun 子进程都带
// `QUAY_TEST_SKIP_STATIC_CHECKS=1`（`runner-static-gate.ts` 早已尊重的既有取值）。
//
// 这条测试**能取假**：开关只在被 spawn 的命令自己的环境里可观测，取不到时桩会写 `<unset>` ⇒ 断言红。
// 并且它同时检查**两臂**——只给一侧加正是硬规则 4b 说的「两臂环境不同 ⇒ 这不是测量」。
test("rerun-env e2e — BOTH A/B arms' rerun child carries QUAY_TEST_SKIP_STATIC_CHECKS=1", async (t) => {
  const fx = makeFixture("rerunenv", "gap-develop-baseline-fix-rerun-env");
  t.after(() => cleanup(fx));
  const taskArmOut = path.join(fx.base, "rerun-env.task");
  const baseArmOut = path.join(fx.base, "rerun-env.baseline");
  // 桩：把**子进程**看到的开关值写盘，然后照常吐出一模一样的红签名（A/B 仍然要真的比较）。
  const RED = redLog("plugin/test/fixture-red.test.mjs", "fixture red");
  const redArgs = RED.split("\n").map((l) => `'${l.replace(/'/g, `'\\''`)}'`).join(" ");
  const dumpEnvThenRed = (out) => [
    "bash", "-c",
    `printf '%s' "\${QUAY_TEST_SKIP_STATIC_CHECKS:-<unset>}" > '${out}'; printf '%s\\n' ${redArgs}; exit 1`,
  ];
  const r = await runMechanicalFanIn(fanInOpts(fx, "rerun-env", {
    suiteLog: RED,
    rerunLog: RED,
    rerunCommand: dumpEnvThenRed(taskArmOut),
    baselineRerunCommand: dumpEnvThenRed(baseArmOut),
  }));
  // 同签名两臂 ⇒ exempt（真的是跑到了两臂，不是被前置门提前挡掉的）。
  assert.equal(r.outcome, "landed", `verbatim-equal reds must stay exempt (step=${r.step} reason=${r.reason})`);
  assert.equal(r.baselineEquivalence?.verdict?.kind, "exempt");
  // ① 任务臂
  assert.equal(fs.readFileSync(taskArmOut, "utf8"), "1",
    "the TASK-arm rerun child must carry QUAY_TEST_SKIP_STATIC_CHECKS=1 (the full static tier already ran this round)");
  // ② 基线臂（同一份 env：⛔ 两臂不得一侧跳过一侧不跳）
  assert.equal(fs.readFileSync(baseArmOut, "utf8"), "1",
    "the BASELINE-arm rerun child must carry the same flag — an asymmetric pair is not a measurement (硬规则 4b)");
});
