// @test-group serial
// goal-driver-achieved-in-scope-no-owner.test.mjs — gap-meta-computegoalgaps-2。
//
// 缺陷（生产实测 2026-12-14，AC-973 / GOAL-918，连续 15 轮）：AC-216 复验域的定义是
// `achieved ∧ (GOAL active ∨ long-term: true)`（Core `inAchievedReverifyScope`），但 `computeGoalGaps`
// 的三条 population 分支把**「achieved ∧ GOAL 仍 active」**这一臂整个漏掉了：
//   ① 只数 `status === "active"`（achieved 在函数末尾被 `status !== "active"` 跳过）；
//   ② 只取 `standingReverifyAcs`（它**显式排除** active goal，那一臂是 long-term ∧ GOAL 非 active）；
//   ③ 只取域外（`!inAchievedReverifyScope`）。
// ⇒ 这条 AC 每轮都被 pass 1 gate 出 fail、也被 I5 复验，读数却**一条缺口都不产生**：无条目、无任务、
// 无 retreat。本文件的判据就是「这一臂此刻违反 ⇒ 必须有一条可立案的缺口条目」，并配负控制证明修复
// ⛔ 不是「把所有 achieved AC 都立案」。
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-achieved-in-scope-no-owner.test.mjs

import { test } from "node:test";
import { assert, computeGoalGaps, isFilingGapState } from "./helpers/goal-driver-harness.mjs";

/** 一条 ACTIVE GOAL + 其名下的 achieved AC（⛔ 不声明 long-term）——生产形态（AC-973 / GOAL-918）。 */
const activeGoalWithAchievedAc = (ac = {}) => [
  { id: "GOAL-001", status: "active", kind: "goal" },
  { id: "AC-001", status: "achieved", goal: "GOAL-001", criterion: "exit 1", ...ac },
];

const entryOf = (gaps, ac) => gaps.find((g) => g.ac === ac) ?? null;

test("AC（gap-meta-computegoalgaps-2）：achieved ∧ GOAL active ∧ 一刻唔成立 ⇒ 产生可立案条目", () => {
  // 输入 = 修复前那一轮的形态：ACTIVE GOAL、achieved、⛔ 无 long-term、I5 的红桶里有它。
  const records = activeGoalWithAchievedAc();
  const standings = { achievedButFailing: ["AC-001"], evaluated: true };
  const gaps = computeGoalGaps(records, [], null, standings);

  const g = entryOf(gaps, "AC-001");
  // 修复前：这个断言直接失败（g === null）——三条分支都不收这一臂。
  assert.ok(g !== null, `achieved ∧ GOAL active 必须产生一条缺口读数；实测 gaps=${JSON.stringify(gaps)}`);
  assert.ok(isFilingGapState(g.state), `该条目必须可立案（无在飞任务 ⇒ 该 spawn）；实测 state=${g.state}`);
  assert.equal(g.state, "active-goal-violated", "独立取值：⛔ 不与 standing-violated（long-term 臂）同形");
  assert.equal(g.goal, "GOAL-001");
  assert.equal(g.taskCount, 0, "零在飞任务 ⇒ taskCount=0（⛔ 不与 not-evaluated 的 null 同形）");
});

test("负控制①：同一 GOAL 下此刻成立的 achieved AC ⛔ 不产生任何条目（修复不是「全立案」）", () => {
  const records = activeGoalWithAchievedAc();
  // 查过且零违反：I5 这一轮读成了，红桶为空。
  const clean = computeGoalGaps(records, [], null, { achievedButFailing: [], evaluated: true });
  assert.deepEqual(clean, [], "查过且此刻成立 ⇒ 无工作可立（⛔ 不产生读数，与 ③ 的 clean 落点相同）");

  // 同一条记录，本轮 pass 1 的 verdict 为 pass ⇒ 同样零条目（本轮 gate 直接量优先）。
  const passed = computeGoalGaps(records, [], null, null, null, null, null, new Map([["AC-001", "pass"]]));
  assert.deepEqual(passed, [], "本轮 gate 判 pass ⇒ 零条目");
});

test("负控制②：long-term 臂（standing-ok）仍然零可立案条目——两臂互不吞并", () => {
  // 真正的常设不变式：achieved ∧ long-term ∧ GOAL 非 active ⇒ 由 ② 判，此刻成立 ⇒ standing-ok。
  const records = [
    { id: "GOAL-001", status: "achieved", kind: "goal" },
    { id: "AC-001", status: "achieved", goal: "GOAL-001", criterion: "exit 1", longTerm: true },
  ];
  const g = entryOf(computeGoalGaps(records, [], null, { achievedButFailing: [], evaluated: true }), "AC-001");
  assert.ok(g !== null, "② 的 population 仍产生一条读数（⛔ 不被本修复吞掉）");
  assert.equal(g.state, "standing-ok");
  assert.equal(isFilingGapState(g.state), false, "standing-ok ⛔ 不可立案");

  // 而它在违反时走的是 standing-violated（长设臂）——⛔ 不落到本任务新增的取值上。
  const violated = entryOf(computeGoalGaps(records, [], null, { achievedButFailing: ["AC-001"], evaluated: true }), "AC-001");
  assert.equal(violated.state, "standing-violated", "long-term 臂的违反仍是 standing-violated（两臂不同形）");
});

test("三态：读不到 ⇒ not-evaluated（⛔ 不与「此刻成立」同形）；本轮判不了 ⇒ 同样独立取值", () => {
  const records = activeGoalWithAchievedAc();

  // ① I5 整条读不到（standings === null）且本轮没有该 AC 的 verdict ⇒ 独立取值。
  const unreadable = entryOf(computeGoalGaps(records, [], null, null), "AC-001");
  assert.equal(unreadable?.state, "not-evaluated", "读不到 ⇒ not-evaluated（硬规则 3b：⛔ 不读成绿）");
  assert.equal(unreadable.taskCount, null, "not-evaluated 的 taskCount 是 null（⛔ 与 0 同形）");
  assert.equal(isFilingGapState(unreadable.state), false, "not-evaluated ⛔ 不消耗 spawn 名额");

  // ② 本轮 gate 判「判不了」（exit 3 / 超时）⇒ 独立的 not-evaluated。
  const ne = entryOf(computeGoalGaps(records, [], null, null, null, null, null, new Map([["AC-001", "not-evaluated"]])), "AC-001");
  assert.equal(ne?.state, "not-evaluated", "本轮 verdict=not-evaluated ⇒ not-evaluated");
});

test("两次直接量互相矛盾 ⇒ not-evaluated（⛔ 拿其中一次去立案）", () => {
  const records = activeGoalWithAchievedAc();
  // 本轮 gate 判 fail，而 I5 这一轮**读成了**且没把这条 AC 列进任一红桶 ⇒ 两个样本矛盾。
  const disagree = entryOf(
    computeGoalGaps(records, [], null, { achievedButFailing: [], evaluated: true }, null, null, null, new Map([["AC-001", "fail"]])),
    "AC-001",
  );
  assert.equal(disagree?.state, "not-evaluated", "矛盾样本 ⇒ not-evaluated（⛔ 掷硬币立案，也 ⛔ 读成绿）");

  // I5 这一轮**没读成**（evaluated=false，如重入闸拒绝 / 停机）不构成矛盾样本：缺值 = 未查 ≠ 为假。
  const noSecondSample = entryOf(
    computeGoalGaps(records, [], null, { achievedButFailing: [], evaluated: false }, null, null, null, new Map([["AC-001", "fail"]])),
    "AC-001",
  );
  assert.equal(noSecondSample?.state, "active-goal-violated", "无第二样本 ⇒ 照本轮 gate 直接量立案（fail-visible）");
});

test("在飞任务压下立案；done 的关联任务⛔不压下（同 ② 的口径）", () => {
  const records = activeGoalWithAchievedAc();
  const standings = { achievedButFailing: ["AC-001"], evaluated: true };

  const inFlight = entryOf(
    computeGoalGaps(records, [{ id: "t1", status: "ready", goalAc: "AC-001" }], { eligibleTodoIds: new Set(), excludedReadyIds: new Set() }, standings),
    "AC-001",
  );
  assert.equal(inFlight.state, "in-progress", "有牵引任务 ⇒ 不重复立案");
  assert.equal(isFilingGapState(inFlight.state), false);

  const doneOnly = entryOf(
    computeGoalGaps(records, [{ id: "t1", status: "done", goalAc: "AC-001" }], null, standings),
    "AC-001",
  );
  assert.equal(doneOnly.state, "active-goal-violated", "done 的关联任务不覆盖「此刻仍为假」⇒ 仍立案");
  assert.equal(isFilingGapState(doneOnly.state), true);
});
