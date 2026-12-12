// @test-group serial
// goal-driver-s17.test.mjs — `goal-next` 投影的两维（沿革相邻，故同片）：
//   ⑨ 轮 fact 出现 `goal-next` 行：每 active GOAL 一行，且与 `value.next` 逐字等价
//      （tasks/gap-goal-next-projection, AC-935）；
//   ⑫ `goal-next` 行带持久度三字段，连续 ≥8 轮未变的 wait 行升级为人动作
//      （tasks/gap-goal-next-unchanged-rounds-escalation / AC-943）。
//   ⑫ 走的是 driver 的真实读载体 → 投影 → fact 整条链路，⛔ 不是 fixture 直接喂投影函数。
//
// Split out of the former monolithic goal-driver test by
// tasks/gap-suite-goal-driver-monolith-recreated — split by MEASURED MECHANISM, not by line count.
// Shared fixtures: ./helpers/goal-driver-harness.mjs (single source).
//
// Run: node --test plugin/test/goal-driver-s17.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import { runGoalRound } from "../scripts/goal-driver.ts";
import { GAP_STATES, GOAL_NEXT_OWNERS, GOAL_NEXT_ACTION_KINDS } from "../../packages/quay/src/core/goal-analysis.ts";
import {
  T0,
  persistenceRound,
  repoRoot,
  seedHistoryRounds,
  tmpdir,
  writeStandingGoalFile,
} from "./helpers/goal-driver-harness.mjs";

// ── ⑨ 轮 fact：`goal-next` 下一步投影（tasks/gap-goal-next-projection, AC-935）──────────────

test("⑨ 轮 fact 出现 `goal-next` 行：每 active GOAL 一行，且与 `value.next` 逐字等价", async () => {
  const tmp = tmpdir("goal-next");
  try {
    fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
    writeStandingGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
    // 判据恒假 + 零关联任务 ⇒ GapState = `gap` ⇒ 投影 owner=driver / action=file-task
    writeStandingGoalFile(tmp, { id: "AC-002", status: "active", kind: "criterion", goal: "GOAL-001", criterion: "exit 1" });
    // 一条**非** active 的 GOAL：⛔ 不得出现在投影里（「恰好每个 active GOAL 一行」的另一半）
    writeStandingGoalFile(tmp, { id: "GOAL-000", status: "achieved", kind: "goal" });
    writeStandingGoalFile(tmp, { id: "AC-001", status: "achieved", kind: "criterion", goal: "GOAL-000", criterion: "true" });

    const r = await runGoalRound(tmp, {
      scriptRoot: repoRoot,
      gapWorkerCmd: "true",
      resourceGateArgv: ["true"],
      spawnCap: 0, // ⛔ 本用例只读投影，不 spawn（`spawnCap: 0` = 名额为零，不是「读不到名额」）
      now: () => new Date(T0),
    });

    // ① fact 本身：name 是 `goal-next`，恰好一条，state=verified（读数取到了）
    assert.equal(r.nextFacts.length, 1, "恰好一条 goal-next fact");
    const fact = r.nextFacts[0];
    assert.equal(fact.name, "goal-next");
    assert.equal(fact.state, "verified", "读数取到了 ⇒ verified（⛔ 不是 failed）");
    assert.equal(fact.value.evaluated, true);
    assert.equal(fact.value.cause, null);

    // ② 每个 active GOAL 恰好一行；非 active 的 GOAL 没有行
    const rows = fact.value.rows;
    assert.equal(rows.length, 1, `只有 GOAL-001 是 active（实测：${JSON.stringify(rows.map((x) => x.goal))}）`);
    assert.equal(rows[0].goal, "GOAL-001");
    assert.equal(rows[0].ac, "AC-002");
    assert.equal(rows[0].gapState, "gap", "缺口读数原样带出（⛔ 投影不是第二套缺口读数）");
    assert.equal(rows[0].rank, "gap");
    assert.equal(rows[0].owner, "driver");
    assert.equal(rows[0].action.kind, "file-task");

    // ③ 枚举：owner ∈ 四个、action.kind ∈ 六个、gapState ∈ GapState 词表（硬规则 3：不布尔）
    assert.ok(GOAL_NEXT_OWNERS.includes(rows[0].owner), "owner 在枚举内");
    assert.ok(GOAL_NEXT_ACTION_KINDS.includes(rows[0].action.kind), "action.kind 在枚举内");
    assert.ok(GAP_STATES.includes(rows[0].gapState), "gapState 在枚举内");

    // ④ 等价性（AC5）：轮 fact 的 goal-next 与 `value.next` 是**同一份来源**的两处落痕 ⇒ 逐字相等。
    // ⛔ 这不是「自证」：两处分别是 `goal-next` fact 的 value.rows 与 `goal-ring` fact 的 value.next，
    // 由同一个数组分别落进两条 fact（不同写入点）——相等说明两处没有各自重算/截断。
    assert.deepEqual(fact.value.rows, r.fact.value.next, "fact.value.rows ≡ goal-ring.value.next");
    assert.match(fact.reason, /active goal 1 个 ⇒ 1 行/, `reason 里带出分母（实测：${fact.reason}）`);

    // ⑤ 负控：投影是**读面**，不改变任何既有判定 —— spawn 仍然只由 gaps 决定（spawnCap=0 ⇒ 0 次）
    assert.equal(r.fact.value.spawned, 0, "投影存在与否都不改变 spawn");
    assert.equal(r.fact.value.gaps.find((x) => x.ac === "AC-002")?.state, "gap", "原缺口读数不变");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑫ 持久度：`goal-next` 行带 unchangedRounds，连续 ≥8 轮的 wait 行升级为人动作 ────────────────
// (tasks/gap-goal-next-unchanged-rounds-escalation / AC-943)
//
// 单轮快照里没有「持续多久」这一维——`world-gated` 的映射是固定的 `world`/`wait`，于是第 1 轮与第
// 53 轮的行逐字相同（生产 2026-11-06 实测：GOAL-914/AC-936 的等待行连续 6 轮不变）。本用例在**真轮**
// 上钉三件事：①每一行都带持久度三字段；②载体读不到时是 0 + evaluated:false（⛔ 不是 1）；
// ③连续 8 轮相同的等待行，本轮（第 9 轮）升级成 `stuck-wait`/`human`/`ask-human`，而 `gapState` 仍
// 诚实地说 `world-gated`。⛔ 不是 fixture 直接喂投影函数——那已经由 goal-analysis.test.mjs 覆盖；
// 这里走的是 driver 的真实读载体 → 投影 → fact 的整条链路。

test("⑫ goal-next 每行带持久度三字段；载体读不到 ⇒ 0 + evaluated:false；连续 8 轮未变 ⇒ 升级", async () => {
  const tmp = tmpdir("persistence");
  try {
    fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
    fs.mkdirSync(path.join(tmp, ".quay"), { recursive: true });
    writeStandingGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
    // 判据读生产载体（`.quay/<file>`）⇒ 关联任务全非牵引时按 `classifyCriterionKind` 判 `world-gated`
    // ⇒ 投影 owner=world / action.kind=wait——正是「等世界」那一类。
    writeStandingGoalFile(tmp, {
      id: "AC-002", status: "active", kind: "criterion", goal: "GOAL-001",
      criterion: `node -e 'require("fs").readFileSync(".quay/ci-runs.jsonl");process.exit(1)'`,
    });
    fs.writeFileSync(
      path.join(tmp, "tasks", "t-done.md"),
      "---\nid: t-done\nstatus: done\ngoal_ac: AC-002\n---\n## Proposal\n\n已完成的关联任务（非牵引 ⇒ 判据仍红时按载体三分）。\n",
    );
    const carrier = path.join(tmp, ".quay", "goal-round.jsonl");

    // ① 载体不存在 ⇒ history 读不到 ⇒ 每行 0 / evaluated:false（⛔ 不是 1，也不是「没这字段」）
    const r1 = await persistenceRound(tmp, carrier);
    const rows1 = r1.nextFacts[0].value.rows;
    assert.equal(rows1.length, 1);
    assert.equal(rows1[0].gapState, "world-gated", `fixture 前提：判据读生产载体 ⇒ world-gated（实测 ${rows1[0].gapState}）`);
    for (const row of rows1) {
      assert.equal(typeof row.streakKey, "string", "streakKey 落在 fact 里");
      assert.ok(row.streakKey.length > 0);
      assert.equal(typeof row.unchangedRounds, "number");
      assert.equal(typeof row.unchangedRoundsEvaluated, "boolean");
      assert.equal(row.unchangedRounds, 0, "读不到历史 ⇒ 0（⛔ 不冒充「第一轮」）");
      assert.equal(row.unchangedRoundsEvaluated, false);
      assert.equal(row.escalated, false, "历史读不到时 ⛔ 不升级（不制造假卡死）");
    }

    // ② 载体存在但空 ⇒ 读到了、零历史轮 ⇒ 1 / evaluated:true
    // （`runGoalRound` 自己**不写**轮记录——写轮记录的是常驻循环——故这里显式造一个空载体，
    //   这正是「读到了、但还没有历史轮」这一态的入口。）
    fs.writeFileSync(carrier, "", "utf8");
    const r2 = await persistenceRound(tmp, carrier);
    const rows2 = r2.nextFacts[0].value.rows;
    assert.equal(rows2[0].unchangedRounds, 1);
    assert.equal(rows2[0].unchangedRoundsEvaluated, true);
    assert.equal(rows2[0].escalated, false);
    assert.equal(rows2[0].owner, "world");
    assert.equal(rows2[0].action.kind, "wait");

    // ③ 把该行原样写进 8 个历史轮 ⇒ 本轮（第 9 轮）必须升级
    seedHistoryRounds(carrier, rows2[0], 8);
    const r3 = await persistenceRound(tmp, carrier);
    const row3 = r3.nextFacts[0].value.rows[0];
    assert.equal(row3.unchangedRounds, 9, "8 个历史轮 + 本轮");
    assert.equal(row3.escalated, true);
    assert.equal(row3.rank, "stuck-wait");
    assert.equal(row3.owner, "human", "「等世界」等够了就不再是等，而是需要人裁决");
    assert.equal(row3.action.kind, "ask-human");
    assert.equal(row3.gapState, "world-gated", "⛔ reading 仍然是诚实的：升级只改 rank/owner/action");
    assert.equal(row3.streakKey, rows2[0].streakKey, "streakKey 是升级前的签名，升级前后逐字相同");
    // 升级行数落进 fact 的 reason（⛔ 不只在 value 里让人自己数）
    assert.match(r3.nextFacts[0].reason, /升级 1 行/, `实测：${r3.nextFacts[0].reason}`);

    // ④ 负控制：把已有载体换成「只有 1 轮历史」⇒ 同一条判据下 ⛔ 不升级（升级是量出来的，不是写死的）
    seedHistoryRounds(carrier, rows2[0], 1);
    const r4 = await persistenceRound(tmp, carrier);
    const row4 = r4.nextFacts[0].value.rows[0];
    assert.equal(row4.unchangedRounds, 2);
    assert.equal(row4.escalated, false);
    assert.equal(row4.owner, "world");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
