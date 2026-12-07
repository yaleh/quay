// @test-group engine
// worker-pool.test.mjs — `WorkerPool` 拥有 retry/backoff 状态 (AC-914 / GOAL-909).
//
// WHY（本文件的取假面）：AC-914 把「把同样的闭包变量换个文件继续以模块级变量存在」判为**不达成**。
// 所以这里判的不是「grep 变绿」，而是两件事：
//   ① 结构面 —— 状态不可从外部持有（`Object.keys(new WorkerPool())` 里没有任何状态字段）；
//   ② 行为面 —— 转移确实经类的方法完成且可用（计数 / needs-human 落盘 / 退避窗口 / 排除集）。
// ⛔ 直接 import 生产模块（不复制一份实现到 fixture 里——那只能证明 fixture 自己会算）。
//
// 断言 ①-⑤ 逐条对应 tasks/gap-worker-pool-owns-retry-backoff-state 的 Plan 第 3 步。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { WorkerPool } from "../scripts/worker-pool.ts";
import { applyNeedsHumanTransition } from "../scripts/driver-filters.ts";
import { makeGitRoot, rmSafe, writeTaskFile } from "./helpers/worker-driver-harness.mjs";

/** 夹具退避配置：显式给出四个量，⛔ 不依赖宿主/默认值的当前取值（否则断言会随默认值漂移）。 */
const CFG = { quickDeathMs: 60_000, backoffThreshold: 2, baseBackoffMs: 1_000, maxBackoffMs: 10_000 };

test("① 状态由类私有拥有 — Object.keys(new WorkerPool()) 看不到 retryState/backoffState", () => {
  const pool = new WorkerPool();
  const keys = Object.keys(pool);
  assert.deepEqual(keys, [], `实例上不得有自有可枚举字段（实测 ${JSON.stringify(keys)}）`);
  // `in` 也看不到：私有字段（#）结构性不可从外部命名。这两条合起来才是「不是搬家」的判据。
  assert.equal("retryState" in pool, false);
  assert.equal("backoffState" in pool, false);
});

test("② advanceRetryCap — 连续失败达 maxRetries 才返回该 id，且去重", () => {
  const pool = new WorkerPool();
  assert.deepEqual(pool.advanceRetryCap(["gap-a"], 3), [], "第 1 次未达上限 ⇒ 不返回");
  assert.deepEqual(pool.advanceRetryCap(["gap-a"], 3), [], "第 2 次未达上限 ⇒ 不返回");
  assert.deepEqual(pool.advanceRetryCap(["gap-a"], 3), ["gap-a"], "第 3 次达上限 ⇒ 返回该 id");
  assert.equal(pool.needsHuman("gap-a"), true, "达上限即 latch");
  assert.deepEqual(pool.advanceRetryCap(["gap-a"], 3), [], "已标记 ⇒ 去重，不重复返回");
});

test("③ applyNeedsHumanTransition — 返回 committed，且 needs-human 在磁盘上生效", () => {
  const root = makeGitRoot("worker-pool-apply");
  try {
    writeTaskFile(root, "gap-wp-nh", "ready");
    const pool = new WorkerPool();
    const res = pool.applyNeedsHumanTransition(root, {
      id: "gap-wp-nh",
      reason: "worker-pool.test: 验证内存 latch 与磁盘落盘在同一处配对",
      kind: "retry-cap",
    });
    assert.equal(res.id, "gap-wp-nh");
    assert.equal(res.ok, true, "task 存在且状态可翻转 ⇒ ok");
    assert.equal(res.committed, true, "翻转必须落盘并提交（committed）");
    const body = fs.readFileSync(path.join(root, "tasks", "gap-wp-nh.md"), "utf8");
    assert.match(body, /^status: needs-human$/m, "磁盘 frontmatter 已翻为 needs-human");
    assert.equal(pool.needsHuman("gap-wp-nh"), true, "内存 latch 与磁盘落盘配对");
  } finally {
    rmSafe(root);
  }
});

test("④ recordQuickDeath + isBackedOff — 阈值后设退避、窗口内 true/窗口外 false、非快速死亡复位", () => {
  const pool = new WorkerPool();
  const t0 = 1_000_000;

  // 连续快速死亡 1 次：未达 backoffThreshold(2) ⇒ 不退避。
  const r1 = pool.recordQuickDeath("gap-qd", "failed", 5_000, t0, 3, CFG);
  assert.equal(r1.quickDeath, true, "failed + <quickDeathMs ⇒ 快速死亡");
  assert.equal(r1.backedOff, false, "未达阈值 ⇒ 不退避");
  assert.equal(pool.isBackedOff("gap-qd", t0), false);

  // 第 2 次：达阈值 ⇒ 设 backoffUntil = now + baseBackoffMs。
  const t1 = t0 + 1;
  const r2 = pool.recordQuickDeath("gap-qd", "failed", 5_000, t1, 3, CFG);
  assert.equal(r2.backedOff, true, "达阈值 ⇒ 退避");
  assert.equal(r2.backoffUntil, t1 + CFG.baseBackoffMs, "退避时刻 = now + baseBackoffMs");
  assert.equal(pool.isBackedOff("gap-qd", t1), true, "窗口内 ⇒ true");
  assert.equal(pool.isBackedOff("gap-qd", t1 + CFG.baseBackoffMs - 1), true, "到期前仍 true");
  assert.equal(pool.isBackedOff("gap-qd", t1 + CFG.baseBackoffMs), false, "到期 ⇒ false（可重新派发）");
  assert.equal(pool.consecutiveQuickDeaths("gap-qd"), 2, "读面能看到连续计数");

  // 非快速死亡（活过 quickDeathMs）⇒ 连续计数复位 + 退避清除（「连续」断链）。
  const t2 = t1 + 5_000;
  const reset = pool.recordQuickDeath("gap-qd", "failed", CFG.quickDeathMs + 1, t2, 3, CFG);
  assert.equal(reset.quickDeath, false, "活过 quickDeathMs ⇒ 不是快速死亡");
  assert.equal(pool.consecutiveQuickDeaths("gap-qd"), undefined, "非快速死亡 ⇒ 连续计数复位");
  assert.equal(pool.isBackedOff("gap-qd", t2), false, "非快速死亡 ⇒ 退避清除");
});

test("⑤ dispatchExclusion — inFlight 合并 running+coldInflight，needs-human 进 retryExhausted", () => {
  const root = makeGitRoot("worker-pool-excl");
  try {
    writeTaskFile(root, "gap-wp-ex", "ready");
    const pool = new WorkerPool();
    pool.applyNeedsHumanTransition(root, {
      id: "gap-wp-ex",
      reason: "worker-pool.test: 验证排除集读面",
      kind: "retry-cap",
    });
    const ex = pool.dispatchExclusion([{ task: "gap-running" }], new Set(["gap-cold"]));
    assert.deepEqual(ex.inFlight, ["gap-running", "gap-cold"], "在飞 = running ∪ coldInflight");
    assert.equal(ex.retryExhausted.has("gap-wp-ex"), true, "needs-human 的任务进入排除集");
    assert.equal(ex.retryExhausted.has("gap-running"), false, "无关任务不被误排除");
  } finally {
    rmSafe(root);
  }
});

test("⑥ memory-only 契约 — applyNeedsHumanTransition(state, null, …) 与无 root 的 dispatchOutcome 走同一 mutator", () => {
  // WHY（AC-356）：`WorkerPool` 可无盘构造 ⇒ 存在「要 latch 但没有 root」的调用方。若那条路径自己写
  // needsHuman/counts，`applyNeedsHumanTransition` 就不再是唯一 mutator（判据在内存路径上为假）。
  // 所以这条测试同时钉住两件事：mutator 自己拥有 memory-only 分支；调用方【经它】而不是复制它。

  // (a) mutator 的 memory-only 分支：latch + countsOverride 照常生效，committed 必须为 false。
  const state = { counts: new Map(), needsHuman: new Set() };
  const res = applyNeedsHumanTransition(
    state,
    null,
    { id: "gap-mem", reason: "worker-pool.test: memory-only 分支", kind: "stop-terminal" },
    { countsOverride: 3 },
  );
  assert.deepEqual(
    res,
    { id: "gap-mem", ok: true, reason: "worker-pool.test: memory-only 分支", committed: false },
    "无 root ⇒ committed:false（⛔ 不伪装成已提交），且返回值形状与有 root 时一致",
  );
  assert.equal(state.needsHuman.has("gap-mem"), true, "memory-only 也要落 latch（无 root ≠ 不生效）");
  assert.equal(state.counts.get("gap-mem"), 3, "countsOverride 在 memory-only 分支照常生效");

  // (b) 调用方一侧：不给 root 的 dispatchOutcome 必须把 mutator 的返回值记进 needsHumanResults
  //     （⛔ 手搓同形对象——那正是 AC-356 要收口的第二份实现）。
  const pool = new WorkerPool();
  const reports = pool.dispatchOutcome({
    taskId: "gap-mem-qd",
    finalState: "failed",
    exitedNotLanded: null,
    quickDeath: {
      quickDeath: true,
      backedOff: true,
      newlyNeedsHuman: true,
      cause: "unclassifiable",
      backoffUntil: null,
      signature: "sig-mem",
      evidence: null,
    },
    maxRetries: 3,
    quickDeathMs: 60_000,
  });
  const nh = reports.flatMap((r) => r.needsHumanResults);
  assert.equal(nh.length, 1, "恰一条 needs-human 转移结果（只命中 needs-human-terminal 一个单元）");
  assert.deepEqual(
    { id: nh[0].id, ok: nh[0].ok, committed: nh[0].committed },
    { id: "gap-mem-qd", ok: true, committed: false },
    "无 root 的调用方得到与 mutator memory-only 分支同形的结果",
  );
  assert.match(nh[0].reason, /快速死亡/, "reason 由 mutator 的声明回传（不是调用方手搓的字面量）");
  assert.equal(pool.needsHuman("gap-mem-qd"), true, "latch 生效（无 root 不等于不生效）");
});
