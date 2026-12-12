// @test-group serial
// goal-driver-s16.test.mjs — spawn pass 真跑 + 轮 fact 的 `filing-throttled` 行
// （tasks/gap-goal-driver-filing-throttle）：
//   ⑤ 负控：冷却已过且未超日上限 ⇒ **仍可立案**（真跑 runGapSpawnPass）；
//   ⑥ 与 `spawn_cap` 的叠加：**先节流、后切名额**（被节流的 AC ⛔ 不得占名额再空转）；
//   ⑦ 负控：节流**不改变** `goal-gaps` 的状态取值；⑧ 轮 fact 里出现 `filing-throttled` 行。
//
// Split out of the former monolithic goal-driver test by
// tasks/gap-suite-goal-driver-monolith-recreated — split by MEASURED MECHANISM, not by line count.
// Shared fixtures: ./helpers/goal-driver-harness.mjs (single source).
//
// Run: node --test plugin/test/goal-driver-s16.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  gapViewEntries,
  goalFilingLedgerPath,
  readGoalFilingLedger,
  runGoalRound,
} from "../scripts/goal-driver.ts";
import { DEFAULT_GOAL_FILING_COOLDOWN_MS } from "../scripts/driver-config.ts";
import {
  FILING_CFG as CFG,
  HOUR,
  T0,
  gapOf,
  repoRoot,
  seededSpawn,
  spawnPass,
  tmpdir,
  writeStandingGoalFile,
} from "./helpers/goal-driver-harness.mjs";

// ── ⑤ 负控：冷却已过 ⇒ 仍可立案（真跑 spawn pass） ─────────────────────────────

test("⑤ 负控：冷却已过且未超日上限 ⇒ **仍可立案**（spawn pass 真跑，台账真的多一行意图行）", () => {
  const tmp = tmpdir("negative");
  try {
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
    const ledgerPath = goalFilingLedgerPath(tmp);
    const nowMs = T0 + 7 * HOUR; // > 6h 冷却
    seededSpawn(ledgerPath, { requestId: "old", ac: "AC-1", atMs: T0 });

    const r = spawnPass(tmp, gapOf(["AC-1"]), {
      filingLedgerPath: ledgerPath,
      filingThrottle: CFG,
      now: () => new Date(nowMs),
    });
    assert.equal(r.spawned, 1, "冷却已过 ⇒ 必须真的立案（⛔ 节流把一切都挡住）");
    assert.deepEqual(r.throttle.throttled, [], "本轮零条被节流");
    assert.equal(r.throttle.evaluated, true);
    assert.equal(r.throttle.candidates, 1);
    const after = readGoalFilingLedger(ledgerPath);
    assert.equal(after.rows.filter((x) => x.state === "spawned").length, 2, "台账真的多了第二行意图（可核）");

    // 同一 fixture、只把时钟拨回冷却内 ⇒ 本次必须被挡住（同一份数据的两个方向）
    const blocked = spawnPass(tmp, gapOf(["AC-1"]), {
      filingLedgerPath: ledgerPath,
      filingThrottle: CFG,
      now: () => new Date(nowMs + 60 * 1000),
    });
    assert.equal(blocked.spawned, 0, "刚立过案 ⇒ 本轮不立案");
    assert.equal(blocked.throttle.throttled[0].reason, "cooldown");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑥ 与 spawn_cap 的叠加：先节流、后切名额 ───────────────────────────────────

test("⑥ 与 spawn_cap 叠加：被节流的 AC ⛔ 不占名额（先节流、后切名额）", () => {
  const tmp = tmpdir("cap");
  try {
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
    const ledgerPath = goalFilingLedgerPath(tmp);
    const nowMs = T0 + 60 * 1000;
    seededSpawn(ledgerPath, { requestId: "r1", ac: "AC-1", atMs: T0 }); // 冷却内
    const gaps = gapOf(["AC-1", "AC-2", "AC-3"]); // AC-1 排在第一位

    const r = spawnPass(tmp, gaps, {
      filingLedgerPath: ledgerPath,
      filingThrottle: CFG,
      now: () => new Date(nowMs),
      spawnCap: 1,
    });
    assert.equal(r.spawned, 1, "名额 1 ⇒ 只派一条");
    assert.deepEqual(r.outcomes.map((o) => o.ac), ["AC-2"], "派的是**第一条可立案的**（AC-1 在冷却里，⛔ 不占名额）");
    assert.deepEqual(r.throttle.throttled.map((t) => t.ac), ["AC-1"], "被节流的只有 AC-1");
    assert.equal(r.throttle.eligible, 2);

    // 名额 0 ⇒ 一条都不派，但**节流读数照常产出**（读数不依赖名额：读数与「能不能派」是两件事）
    const zero = spawnPass(tmp, gaps, {
      filingLedgerPath: ledgerPath, filingThrottle: CFG, now: () => new Date(nowMs), spawnCap: 0,
    });
    assert.equal(zero.spawned, 0);
    assert.equal(zero.throttle.candidates, 3, "候选数照常报（⛔ 被名额挡住 ≠ 没有候选）");
    // AC-2 也被节流了 —— 因为上面那次真 spawn **自己写进台账**了一行意图（这正是「节流读的是台账、
    // ⛔ 不是进程内存」的直接量：上一轮自己立的案，下一轮自己就被它挡住）。
    assert.deepEqual(zero.throttle.throttled.map((t) => t.ac), ["AC-1", "AC-2"], "读数与名额无关，且来自台账本身");
    assert.ok(zero.throttle.throttled.every((t) => t.reason === "cooldown"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑦ 负控：节流不改变 goal-gaps 的状态取值 ───────────────────────────────────

test("⑦ 负控：节流只改变「本轮是否立案」，**不改变任何缺口态取值**（入参逐字节不变）", () => {
  const tmp = tmpdir("nogapschange");
  try {
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
    const ledgerPath = goalFilingLedgerPath(tmp);
    seededSpawn(ledgerPath, { requestId: "r1", ac: "AC-1", atMs: T0 });
    const gaps = [...gapOf(["AC-1"]), { goal: "GOAL-001", ac: "AC-9", state: "world-gated", taskCount: 2 }];
    const before = JSON.stringify(gaps);
    const viewBefore = JSON.stringify(gapViewEntries(gaps));

    const r = spawnPass(tmp, gaps, {
      filingLedgerPath: ledgerPath, filingThrottle: CFG, now: () => new Date(T0 + 60 * 1000),
    });
    assert.equal(r.spawned, 0, "AC-1 被节流");
    assert.equal(JSON.stringify(gaps), before, "缺口数组逐字节不变（⛔ 原地改态）");
    assert.equal(JSON.stringify(gapViewEntries(gaps)), viewBefore, "派生视图也不变");
    assert.equal(gaps[0].state, "gap", "被节流的 AC 仍是 gap —— 节流不是「缺口消失」");

    // 对照：同一份 gaps、台账换成一个「没有该 AC 的历史」的台账 ⇒ 本轮会立案，而缺口态仍然一样
    const fresh = goalFilingLedgerPath(tmpdir("nogapschange2"));
    const r2 = spawnPass(tmp, gaps, {
      filingLedgerPath: fresh, filingThrottle: CFG, now: () => new Date(T0 + 60 * 1000),
    });
    assert.equal(r2.spawned, 1, "对照臂：没有历史的台账 ⇒ 立案");
    assert.equal(JSON.stringify(gaps), before, "对照臂同样不改缺口态");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑧ 轮 fact：filing-throttled 行（含 nextEligibleAt） ────────────────────────

test("⑧ 轮 fact 出现 `filing-throttled` 行（含 nextEligibleAt），且该轮的 goal-gaps 仍报原态", async () => {
  const tmp = tmpdir("round");
  try {
    fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
    writeStandingGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
    // 判据恒假 + 零关联任务 ⇒ GapState = `gap`（可立案）
    writeStandingGoalFile(tmp, { id: "AC-002", status: "active", kind: "criterion", goal: "GOAL-001", criterion: "exit 1" });
    const ledgerPath = goalFilingLedgerPath(tmp);
    const nowMs = Date.parse("2026-11-06T07:50:45.867Z");
    seededSpawn(ledgerPath, { requestId: "r1", ac: "AC-002", atMs: T0 }); // 1 分钟前立过案

    const r = await runGoalRound(tmp, {
      scriptRoot: repoRoot,
      gapWorkerCmd: "true",
      resourceGateArgv: ["true"],
      now: () => new Date(nowMs),
    });
    const v = r.fact.value;
    assert.equal(v.spawned, 0, "冷却内的 AC ⇒ 本轮零 spawn");
    assert.equal(v.filing_throttled.evaluated, true);
    assert.equal(v.filing_throttled.candidates, 1, "一条缺口候选");
    assert.equal(v.filing_throttled.throttled.length, 1, "轮 fact 里逐条可读（⛔ 只给计数）");
    const entry = v.filing_throttled.throttled[0];
    assert.equal(entry.ac, "AC-002");
    assert.equal(entry.reason, "cooldown");
    assert.equal(entry.nextEligibleAt, new Date(T0 + DEFAULT_GOAL_FILING_COOLDOWN_MS).toISOString(), "nextEligibleAt 由台账时刻 + 配置冷却算出");
    assert.ok(r.fact.reason.includes("filing-throttled=1/1"), `reason 里逐字带出（实测：${r.fact.reason}）`);

    // 负控（AC4 的另一半）：节流**没有**改变缺口读数 —— goal-gaps fact 照常报 AC-002 = gap
    const gf = r.gapFacts[0];
    const g = gf.value.gaps.find((x) => x.ac === "AC-002");
    assert.equal(g?.state, "gap", "被节流的 AC 在缺口视图里仍是 gap（⛔ 被节流 ≠ 缺口消失）");
    assert.equal(v.gaps.find((x) => x.ac === "AC-002")?.state, "gap", "goal-ring 的原读数同样不变");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
