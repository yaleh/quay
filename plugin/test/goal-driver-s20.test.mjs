// @test-group serial
// goal-driver-s20.test.mjs — tasks/gap-goal-ring-round-never-completes-under-flat-watchdog
//
// ⚠️ 本文件是 goal-driver 测试家族的**第 20 个分片**（家族名 `goal-driver-sNN.test.mjs`，见 s01..s19）：
// ⛔ 不得叫回 `goal-driver.test.mjs` —— 那是家族的 monolithic base 路径，`test-framework-policy-check`
// 会把「复活单体路径」判成违规（它会重跑分片、并把慢文件合回来；该检查器明确说「AC 里字面写着旧路径
// 也不授权重建它」）。
//
// 缺陷（立案读数，2026-12-07 主检出实测）：goal 轮被**扁平的 30min caller 侧看门狗**按 wall-clock 杀掉
// ⇒ `.quay/goal-round.jsonl` 的最近每一条「非 stopped-mid-round」轮都是 `goal-ring:failed`
// （`routine timed out after 1800000ms (caller-side watchdog)`），AC-950（「机械环活性必须要求【完成的
// 轮】」）的两条非年龄臂结构上无法同时成立。
//
// 修法是**两条**，本文件各测一条（硬规则 4：依赖外生 N 的量不能用扁平字面量当界）：
//   ① 看门狗从**本轮声明预算**派生（`deriveGoalRoundWatchdogMs` / `goalRoundWatchdogMs`），每轮重新求值；
//   ② 轮内的阶段各自计时并落进轮记录（`value.phases`），使「哪一段吃掉了 20 分钟」可回答
//      —— ⛔ 不用轮总时长去归因它自己（硬规则 4b）。
//
// 覆盖的 AC（逐条 → 用例）：
//   AC「正臂/负臂」        → 用例 1（派生 ⇒ verified）与用例 2（同一 fixture、换成注入缺省 ⇒ failed）
//   AC「派生界的形状」      → 用例 3（3→6 条 criteria 的增量 = 3×per-criterion deadline；goal-driver 内
//                             `ROUTINE_WATCHDOG_MS_DEFAULT` 计数为 0；main 传给循环的是**函数**）
//   AC「负臂（负控制）」    → 用例 4（永不 settle 的 criterion 越过派生界 ⇒ 这一轮不被记成完成的一轮；
//                             把派生函数改成 Infinity ⇒ 判据必须红）
//   AC「阶段计时读数」      → 用例 1（phases 是数组、每项有 name+数值 durationMs、覆盖四段）
//                             + 用例 5（取不到时**不是**空数组，而是 `{evaluated:false, cause}`）
//   AC「轮工时界」          → 用例 1（3 轮相邻 verified 轮间隔 ≤ p50 + activeAcs×120s，打印读数）

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { runResidentQualityGateLoop } from "../scripts/quality-gate-driver.ts";
import {
  deriveGoalRoundWatchdogMs,
  goalDriverRoutines,
  goalLoopWatchdogOption,
  goalRoundWatchdogMs,
  GOAL_CONTROL_STATE_REL,
  GOAL_PHASE_NAMES,
} from "../scripts/goal-driver.ts";

// 代码根：quay CLI 从这里解析（`goalStoreArgv`）。⛔ 数据根（临时 workspace）与它分离——夹具里
// goals/ 是临时目录，而跑判据/读 store 用的是本检出自己的 CLI。
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** AC-950 的**同一个算式**（判据正本 = goals/AC-950-*.md 的 criterion）：轮工时界 =
 *  p50(相邻轮时间戳间隔) + max(activeAcs,1)×120s。夹具按它判 AC「轮工时界」，⛔ 不另造一个界。 */
const AC950_PER_AC_MS = 120_000;
function ac950Bound(tsMs, activeAcs) {
  const gaps = [];
  const sorted = [...tsMs].sort((a, b) => a - b);
  for (let i = 1; i < sorted.length; i++) gaps.push(sorted[i] - sorted[i - 1]);
  gaps.sort((a, b) => a - b);
  const p50 = gaps[Math.floor(gaps.length / 2)];
  return { p50, bound: p50 + Math.max(activeAcs, 1) * AC950_PER_AC_MS };
}

/** 把一个 GOAL/AC 记录写成 goals/ 下真实的 frontmatter 文件（⛔ 不注入 seam，真跑 goal-store CLI）。
 *  ⚠️ 与 `./helpers/goal-driver-harness.mjs` 的同名助手同形，但本文件需要 `timeoutMs`（声明预算）这一
 *  额外字段，而 harness 的签名没有它——改 harness 会把本任务的 Touches 扩进一个共享夹具（会牵动 19 个
 *  分片），故在**本文件**内联这一份最小夹具。 */
function writeGoalFile(tmp, { id, status, kind, goal, criterion, timeoutMs }) {
  const lines = ["---", `id: ${id}`, "title: t", `status: ${status}`, `kind: ${kind}`];
  if (goal) lines.push(`goal: ${goal}`);
  if (criterion !== undefined) lines.push("criterion: |", `  ${criterion}`);
  if (timeoutMs !== undefined) lines.push(`timeoutMs: ${timeoutMs}`);
  lines.push("origin: test fixture", "---", "", "## body", "x", "");
  fs.writeFileSync(path.join(tmp, "goals", `${id}-t.md`), lines.join("\n"), "utf8");
}

const CRITERION_SLEEP_SEC = 0.5;
const CRITERION_TIMEOUT_MS = 1500; // 声明预算（每条 criterion 自己的内层截止）

/** 夹具：1 条 active GOAL + N 条 active AC，每条 criterion `sleep 0.5`、声明 `timeoutMs:1500`。
 *  ⇒ 一轮的 criteria 段合法工时 ≈ N×0.5s，而**声明预算** = N×1500ms —— 这就是「合法慢轮」的定义：
 *  真实工时低于自己声明的预算，但高于一个被注入的扁平缺省（2s）。 */
function makeFixture(t, tag, criterionCount = 3) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), `goal-ring-${tag}-`));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
  writeGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
  for (let i = 1; i <= criterionCount; i++) {
    writeGoalFile(tmp, {
      id: `AC-${String(i).padStart(3, "0")}`,
      status: "active",
      kind: "criterion",
      goal: "GOAL-001",
      criterion: `sleep ${CRITERION_SLEEP_SEC}`,
      timeoutMs: CRITERION_TIMEOUT_MS,
    });
  }
  const roundLog = path.join(tmp, "goal-round.jsonl");
  const roundOpts = {
    scriptRoot: repoRoot,
    gapWorkerCmd: "true",
    resourceGateArgv: ["true"],
    spawnCap: 0, // ⛔ 夹具不立案
    goalRoundCarrierPath: roundLog,
  };
  return { tmp, roundLog, roundOpts };
}

function readRounds(file) {
  return fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "").map((l) => JSON.parse(l));
}

function ringFact(rec) {
  return (rec.facts ?? []).find((f) => f?.name === "goal-ring");
}

// ── 用例 1：正臂 + 阶段计时 + 轮工时界（AC 正臂 / 阶段计时读数 / 轮工时界）────────────────────
test("AC 正臂+工时界 — 派生看门狗让合法慢轮跑完（3 轮 verified+evaluated），相邻间隔 ≤ p50+activeAcs×120s", async (t) => {
  const { tmp, roundLog, roundOpts } = makeFixture(t, "positive", 3);

  // 派生界：从**本轮声明预算**读出（3 × 1500ms + 固定阶段预算）。⛔ 测试不自己拼一个数字——
  // 走生产入口（`goalLoopWatchdogOption` 就是 main() 传给循环的那一个）。
  const derived = await goalRoundWatchdogMs(tmp, roundOpts);
  assert.ok(Number.isFinite(derived) && derived > 0, `派生界必须是有限正数（得到 ${derived}）`);
  assert.ok(
    derived >= 3 * CRITERION_TIMEOUT_MS,
    `派生界必须覆盖 3 条 criteria 的声明预算（3×${CRITERION_TIMEOUT_MS}ms），得到 ${derived}ms`,
  );
  const flatDefault = 2000; // 注入的「扁平缺省」：2s < 3×1500ms=4.5s 的声明预算（用例 2 用它）
  assert.ok(flatDefault < 3 * CRITERION_TIMEOUT_MS, "夹具自检：注入的扁平缺省必须低于声明预算");

  const code = await runResidentQualityGateLoop({
    root: tmp, intervalMs: 1, once: false, maxRounds: 3, roundLogFile: roundLog, runId: "goal-ring-positive",
    json: false, routines: goalDriverRoutines(tmp, roundOpts), controlStateRel: GOAL_CONTROL_STATE_REL,
    routineWatchdogMs: goalLoopWatchdogOption(tmp, roundOpts),
  });
  assert.equal(code, 0, "常驻循环跑满 3 轮应退出 0");
  const recs = readRounds(roundLog);
  assert.equal(recs.length, 3, "maxRounds:3 ⇒ 三条轮记录");

  for (const rec of recs) {
    assert.equal(rec.stopped_mid_round, false, `第 ${rec.round} 轮跑完了（⛔ 被看门狗放弃）`);
    const ring = ringFact(rec);
    assert.ok(ring, `第 ${rec.round} 轮带 goal-ring fact`);
    assert.equal(ring.state, "verified", `第 ${rec.round} 轮 goal-ring.state=verified（得到 ${ring.state}：${String(ring.reason).slice(0, 200)}）`);
    const next = (rec.facts ?? []).find((f) => f?.name === "goal-next");
    assert.ok(next && next.value && next.value.evaluated === true, `第 ${rec.round} 轮带 evaluated 的 goal-next`);
    // 看门狗读数可查（DoD：「这次的界是多少」）：派生的、有限的、逐例程落痕。
    assert.equal(rec.watchdogs?.[0]?.routine, "goal-ring");
    assert.equal(rec.watchdogs[0].bounded, true, "派生出来的界必须是有限正数（⛔ Infinity/0）");
    assert.equal(rec.watchdogs[0].source, "derived", "界来自派生函数，⛔ 不是回落缺省");
    assert.ok(Number.isFinite(rec.watchdogMs) && rec.watchdogMs > 0, `轮级 watchdogMs 可查（得到 ${rec.watchdogMs}）`);

    // AC「阶段计时读数」：数组、每项 {name, 数值 durationMs}，且覆盖四个必须可归因的阶段。
    const phases = ring.value?.phases;
    assert.ok(Array.isArray(phases), "完成一轮后 value.phases 是数组");
    assert.ok(phases.length > 0, "⛔ 空数组不能冒充「零耗时」");
    for (const p of phases) {
      assert.equal(typeof p.name, "string");
      assert.equal(typeof p.durationMs, "number", `阶段 ${p.name} 的 durationMs 必须是数值`);
      assert.ok(Number.isFinite(p.durationMs) && p.durationMs >= 0, `阶段 ${p.name} 的 durationMs 必须有限且非负`);
      // 名表是**单一真相源**：轮记录里出现的每个阶段名都必须在 `GOAL_PHASE_NAMES` 里 —— 新增一个
      // `clock.add(...)` 却忘了登记名字，这条会立刻红（⛔ 不许出现「表外的阶段」）。
      assert.ok(GOAL_PHASE_NAMES.includes(p.name), `阶段 '${p.name}' 必须登记在 GOAL_PHASE_NAMES 里`);
    }
    const names = new Set(phases.map((p) => p.name));
    for (const required of ["criteria", "sufficiency", "standingRecheck", "ciRuns"]) {
      assert.ok(names.has(required), `阶段读数必须覆盖 '${required}'（实际：${[...names].join(",")}）`);
    }
    // 计时必须真的量到了东西：criteria 段跑了 3 条 `sleep 0.5` ⇒ 明显 > 0。
    const criteriaMs = phases.find((p) => p.name === "criteria").durationMs;
    assert.ok(
      criteriaMs >= 3 * CRITERION_SLEEP_SEC * 1000 * 0.8,
      `criteria 段必须真的量到 3 条判据的工时（得到 ${criteriaMs}ms）`,
    );
  }

  // AC「轮工时界」：任意相邻两条 verified 轮的 ts 间隔 ≤ 该 workspace 载体按 AC-950 同一算式得到的界。
  const verified = recs.filter((r) => ringFact(r)?.state === "verified");
  assert.equal(verified.length, 3, "3 轮全部 verified");
  const ts = verified.map((r) => Date.parse(r.ts));
  const activeAcs = 3; // 夹具：3 条 kind=criterion ∧ goal=GOAL-001（active）
  const { p50, bound } = ac950Bound(ts, activeAcs);
  for (let i = 1; i < verified.length; i++) {
    const interval = ts[i] - ts[i - 1];
    console.log(
      `[AC 轮工时界] round ${verified[i - 1].round}→${verified[i].round} ts=${verified[i].ts} ` +
      `interval=${Math.round(interval / 1000)}s bound=${Math.round(bound / 1000)}s (p50=${Math.round(p50 / 1000)}s, activeAcs=${activeAcs})`,
    );
    assert.ok(
      interval <= bound,
      `相邻 verified 轮间隔 ${Math.round(interval / 1000)}s 必须 ≤ 界 ${Math.round(bound / 1000)}s`,
    );
  }
});

// ── 用例 2：负臂 —— 同一 fixture，把派生函数换成「返回注入缺省」（AC 负臂 ①）──────────────
test("AC 负臂 — 同一 fixture 把派生函数换成返回注入缺省（2s < 声明预算 4.5s）⇒ 该轮 failed + stopped_mid_round:true", async (t) => {
  const { tmp, roundLog, roundOpts } = makeFixture(t, "negative", 3);
  const flatDefault = 2000;

  const code = await runResidentQualityGateLoop({
    root: tmp, intervalMs: 1, once: true, maxRounds: null, roundLogFile: roundLog, runId: "goal-ring-negative",
    json: false, routines: goalDriverRoutines(tmp, roundOpts), controlStateRel: GOAL_CONTROL_STATE_REL,
    // ⛔ 这一臂**不换 fixture、不换 criterion**：唯一差别就是看门狗的值。
    routineWatchdogMs: () => flatDefault,
  });
  assert.equal(code, 0, "被放弃的一轮仍要写心跳并退出 0");
  const recs = readRounds(roundLog);
  assert.equal(recs.length, 1, "once ⇒ 一条轮记录");
  const ring = ringFact(recs[0]);
  assert.ok(ring, "被放弃的一轮仍带 goal-ring fact（看门狗交出的那条 failed）");
  assert.notEqual(ring.state, "verified", `注入缺省低于声明预算 ⇒ 该轮不得被记成完成（得到 ${ring.state}）`);
  assert.equal(ring.state, "failed", "看门狗超界 ⇒ failed（⛔ 与 verified 同形）");
  assert.match(String(ring.reason), /timed out/i, "reason 载明 timeout");
  assert.equal(recs[0].stopped_mid_round, true, "被放弃的一轮必须记 stopped_mid_round:true");
  const next = (recs[0].facts ?? []).find((f) => f?.name === "goal-next");
  assert.equal(next, undefined, "被放弃的一轮没有 goal-next（它没跑到投影）");
});

// ── 用例 3：派生界的形状（AC「派生界的形状」）────────────────────────────────────────────────
test("AC 派生界形状 — criteria 3→6 按 per-criterion deadline 线性上升；goal-driver 内零扁平字面量；main 传的是函数", () => {
  const activeCriterion = () => ({ timeoutMs: 2000, status: "active" });
  const three = deriveGoalRoundWatchdogMs({
    criteria: Array.from({ length: 3 }, activeCriterion),
    activeGoals: 1,
  });
  const six = deriveGoalRoundWatchdogMs({
    criteria: Array.from({ length: 6 }, activeCriterion),
    activeGoals: 1,
  });
  assert.equal(
    six - three,
    3 * 2000,
    `criteria 从 3 条增到 6 条时派生值必须按 per-criterion deadline 增量上升（3×2000ms）；得到 ${three} → ${six}`,
  );

  // 未声明 timeoutMs 的 AC 用 CRITERION_TIMEOUT_MS（store 的缺省内层截止）——同一个派生口径。
  const undeclared = deriveGoalRoundWatchdogMs({ criteria: [{ status: "active" }, { status: "active" }], activeGoals: 1 });
  const declared = deriveGoalRoundWatchdogMs({ criteria: [{ timeoutMs: 120_000, status: "active" }, { timeoutMs: 120_000, status: "active" }], activeGoals: 1 });
  assert.equal(undeclared, declared, "缺省 timeoutMs 的 AC 与声明 CRITERION_TIMEOUT_MS 的 AC 同价");

  // achieved 的 AC 一轮里最多被判**三次**：pass 1/1b + **I5 复验域那一遍**（aggregate
  // `check --achieved-failing`，上限按域内条数 × 声明期限派生）+ 一次立案前复核（两个复核
  // population 互斥）⇒ 派生界必须把这两趟都算进去，⛔ 否则「合法慢轮」在全判据都跑到自己截止时
  // 会被误杀（tasks/gap-goal-i5-scope-reading-killed-at-fixed-120s-cap）。
  const achievedTwin = deriveGoalRoundWatchdogMs({
    criteria: [{ timeoutMs: 2000, status: "achieved" }],
    activeGoals: 1,
  });
  const activeTwin = deriveGoalRoundWatchdogMs({
    criteria: [{ timeoutMs: 2000, status: "active" }],
    activeGoals: 1,
  });
  assert.equal(achievedTwin - activeTwin, 4000, "一条 achieved AC 的两趟（I5 复验域 + 立案前复核）各 = 它自己的 per-criterion deadline");

  // ⛔ goal-driver 里不得出现扁平看门狗字面量（判据原文：`grep -c "ROUTINE_WATCHDOG_MS_DEFAULT"` 为 0）。
  const src = fs.readFileSync(path.join(repoRoot, "plugin", "scripts", "goal-driver.ts"), "utf8");
  const hits = src.split("ROUTINE_WATCHDOG_MS_DEFAULT").length - 1;
  assert.equal(hits, 0, `goal-driver.ts 不得抄进扁平看门狗字面量（命中 ${hits} 次）`);

  // main() 传给通用常驻循环的必须是一个**函数**（每轮重新求值），⛔ 不是一个数字。
  assert.equal(typeof goalLoopWatchdogOption("/nonexistent-workspace", {}), "function");
});

// ── 用例 4：负控制 —— 永不 settle 的 criterion 越过【派生】界 ⇒ 这一轮不被记成完成的一轮 ─────────
test("AC 负臂（负控制）— 永不 settle 的 criterion 越过派生界 ⇒ 该轮不完成；派生界有限非 0；改成 Infinity 必须红", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ring-hang-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const roundLog = path.join(tmp, "goal-round.jsonl");

  // 「一条永不 settle 的 criterion」：例程的 await 永不返回（正是 caller 侧看门狗存在的理由——
  // 判据子进程挂死后其 promise 永不 settle）。本例程叫 goal-ring，故放弃 Fact 与生产同形。
  const hungCriterion = (name) => ({
    name: "goal-ring",
    schedule: { kind: "interval", minutes: 0 },
    run: () => new Promise(() => {}),
  });
  // 派生界：1 条声明 200ms 的 criterion + 0 固定预算（夹具缝，让负控制毫秒级跑完）= 200ms。
  const derived = deriveGoalRoundWatchdogMs({ criteria: [{ timeoutMs: 200 }], activeGoals: 1, fixedStageMs: 0 });
  assert.equal(derived, 200, "负控制的派生界 = 1×200ms");
  assert.ok(Number.isFinite(derived) && derived > 0, "派生界必须有限且非 0（⛔ Infinity/0 会让这条判据恒真）");

  const code = await runResidentQualityGateLoop({
    root: tmp, intervalMs: 1, once: true, maxRounds: null, roundLogFile: roundLog, runId: "goal-ring-hang",
    json: false, routines: [hungCriterion("goal-ring")], controlStateRel: GOAL_CONTROL_STATE_REL,
    stopGraceMs: 0,
    routineWatchdogMs: () => derived,
  });
  assert.equal(code, 0, "派生界到期后循环必须写完心跳退出 0（⛔ 冻结）");
  const recs = readRounds(roundLog);
  assert.equal(recs.length, 1, "once ⇒ 一条轮记录（⛔ 冻结 ⇒ 0 条）");
  const ring = ringFact(recs[0]);
  assert.ok(ring, "轮记录带 goal-ring（看门狗交出的 failed）");
  assert.notEqual(ring.state, "verified", "越过派生界的一轮不得被记成完成的一轮");
  assert.equal(recs[0].stopped_mid_round, true, "被看门狗放弃 ⇒ stopped_mid_round:true");
  assert.equal(recs[0].watchdogMs, derived, `轮记录必须带出这次生效的派生界（得到 ${recs[0].watchdogMs}）`);
  assert.equal(recs[0].watchdogs[0].bounded, true, "派生界必须是有限的（⛔ Infinity ⇒ bounded:false）");

  // 变异臂：把派生函数改成 Infinity（= 坏实现）⇒ 同一例程不再被放弃 ⇒ 有限时间内**不写心跳**。
  // ⛔ 这条臂是判据能取假的那一半：它证明上面那条绿测的是「派生界」而不是「永远写一条 failed」。
  const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ring-hang-inf-"));
  t.after(() => fs.rmSync(tmp2, { recursive: true, force: true }));
  const roundLog2 = path.join(tmp2, "goal-round.jsonl");
  const loopP = runResidentQualityGateLoop({
    root: tmp2, intervalMs: 1, once: true, maxRounds: null, roundLogFile: roundLog2, runId: "goal-ring-hang-inf",
    json: false, routines: [hungCriterion("goal-ring")], controlStateRel: GOAL_CONTROL_STATE_REL,
    routineWatchdogMs: () => Infinity,
  });
  const winner = await Promise.race([
    loopP.then(() => "loop-exited"),
    new Promise((resolve) => setTimeout(() => resolve("timeout"), 300)),
  ]);
  assert.equal(winner, "timeout", "派生成 Infinity ⇒ 循环冻结（300ms 内既没退出也没写心跳）——判据能取假");
  assert.ok(!fs.existsSync(roundLog2), "派生成 Infinity ⇒ 没有心跳（⛔ 写了 = 判据恒真，与合格同形）");
});

// ── 用例 5：取不到阶段工时时不得落成空数组（AC「阶段计时读数」的独立取值半边）──────────────────
test("AC 阶段计时 — 这一轮到不了计时点 ⇒ value.phases 是 {evaluated:false, cause}，⛔ 不是空数组", async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ring-nophases-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });

  // CLI 解析不出（不存在的代码根）⇒ 整轮在构造阶段读数之前就返回。
  const { fact } = await (await import("../scripts/goal-driver.ts")).runGoalRound(tmp, {
    scriptRoot: path.join(tmp, "no-such-code-root"),
  });
  const phases = fact.value?.phases;
  assert.ok(phases && typeof phases === "object", "value.phases 必须出现（⛔ 缺键会与旧格式同形）");
  assert.equal(Array.isArray(phases), false, "取不到工时 ⛔ 不得落成数组（空数组 = 冒充「零耗时」）");
  assert.equal(phases.evaluated, false, "独立取值：evaluated:false");
  assert.equal(typeof phases.cause, "string", "独立取值必须带 cause（读法要能说出「为什么没测到」）");
  assert.equal(fact.state, "failed", "CLI 解析不出 ⇒ 该轮 failed（既有语义不变）");
});

// ── 用例 7：CI 采集段的每段日志预算（Plan 步 3 的收口；⛔ 只靠条数界时上界 = 25×120s）─────────
test("Plan 步 3 — CI 采集段的日志拉取有【时间】界：每段预算用尽即停并留痕（⛔ 只靠 25 条数界）", async () => {
  const { collect } = await import("../scripts/ci-runs-collect.ts");
  const calls = [];
  const run = (args) => {
    calls.push(args.join(" "));
    return "__GROUP__ test files=631\n__PREREQ__ pyyaml=already-present\n";
  };
  const base = {
    repo: "o/n", run, limit: 1,
    runs: [{
      id: 1001, name: "CI", head_branch: "develop", status: "completed", conclusion: "failure",
      created_at: "2026-09-15T02:38:35Z", run_started_at: "2026-09-15T02:38:36Z",
      updated_at: "2026-09-15T02:56:47Z", html_url: "https://example.invalid/1001",
    }],
    jobsByRun: { 1001: [{ id: 55, name: "test", conclusion: "failure", steps: [{ name: "Run tests", conclusion: "failure", number: 5 }] }] },
  };

  // 预算 0 ⇒ 第一轮就已在界外 ⇒ **零**下载，且必须落 `log-budget-deadline:` 警告（⛔ 静默少拉）。
  const bounded = collect({ ...base, logFetchBudgetMs: 0 });
  assert.equal(bounded.logRunsFetched, 0, "预算用尽 ⇒ 这一段不再拉日志");
  assert.ok(
    bounded.warnings.some((w) => w.startsWith("log-budget-deadline:")),
    `预算用尽必须留痕（warnings: ${bounded.warnings.join(" | ")}）`,
  );

  // 对照（判据能取假）：同一个夹具、不设时间界 ⇒ 真拉一次。
  calls.length = 0;
  const unlimited = collect({ ...base, logFetchBudgetMs: Infinity });
  assert.equal(unlimited.logRunsFetched, 1, "不设时间界 ⇒ 同一夹具会真拉日志（证明上一臂测的是预算）");
  assert.ok(!unlimited.warnings.some((w) => w.startsWith("log-budget-deadline:")), "不设界时不得报预算用尽");
});

// ── 用例 6：阶段名清单是单一真相源，四段必须在其中（防止改名把判据悄悄改空）───────────────────
test("GOAL_PHASE_NAMES — 四个必须可归因的阶段都在名表里（判据按名字读数，⛔ 改名即漂移）", () => {
  for (const required of ["criteria", "sufficiency", "standingRecheck", "ciRuns"]) {
    assert.ok(GOAL_PHASE_NAMES.includes(required), `名表必须包含 '${required}'`);
  }
  assert.equal(new Set(GOAL_PHASE_NAMES).size, GOAL_PHASE_NAMES.length, "阶段名不得重复");
});
