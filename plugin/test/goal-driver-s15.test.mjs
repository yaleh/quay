// @test-group serial
// goal-driver-s15.test.mjs — 立案节流判定面（tasks/gap-goal-driver-filing-throttle）：
//   ① 冷却边界（含边界取值与 `nextEligibleAt`）；② 一次立案（意图行 + 终态行）只计一次；
//   ③ 每日上限（尾随 24h 窗口）+ 负控；③b 台账读不懂的两种仪器故障（ledger-unreadable /
//   ledger-time-unreadable）；④ 配置的缺省回落 / 两种拼写 / 非法值 fail-closed。
//
// Split out of the former monolithic goal-driver test by
// tasks/gap-suite-goal-driver-monolith-recreated — split by MEASURED MECHANISM, not by line count.
// Shared fixtures: ./helpers/goal-driver-harness.mjs (single source).
//
// Run: node --test plugin/test/goal-driver-s15.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  GOAL_FILING_DAY_MS,
  appendGoalFilingRow,
  goalFilingLedgerPath,
  goalFilingThrottle,
  throttleSummary,
} from "../scripts/goal-driver.ts";
import {
  DRIVERS_CONFIG_REL,
  DEFAULT_GOAL_FILING_COOLDOWN_MS,
  DEFAULT_GOAL_FILING_PER_AC_PER_DAY,
  DEFAULT_ROUTINE_QUOTA_K,
  loadDriverConfig,
  mergeGoalFilingConfig,
  defaultGoalFilingConfig,
} from "../scripts/driver-config.ts";
import { FILING_CFG as CFG, HOUR, T0, ledgerAt, seededSpawn, tmpdir } from "./helpers/goal-driver-harness.mjs";

// ── ① 冷却边界 ────────────────────────────────────────────────────────────────

test("① 冷却：未到期 ⇒ 节流并给出 nextEligibleAt；恰好到期 ⇒ 可立案（边界取「到期即可」）", () => {
  const tmp = tmpdir("cooldown");
  try {
    const ledgerPath = goalFilingLedgerPath(tmp);
    seededSpawn(ledgerPath, { requestId: "r1", ac: "AC-1", atMs: T0 });
    const read = ledgerAt(ledgerPath);
    const candidates = [{ ac: "AC-1", goal: "GOAL-001" }];

    // 冷却内 1 秒 ⇒ 节流，且 nextEligibleAt 逐字 = 最近一次立案 + 冷却
    const inside = goalFilingThrottle(candidates, read, CFG, T0 + 1000);
    assert.equal(inside.eligible.length, 0, "冷却内不得可立案");
    assert.equal(inside.reading.throttled.length, 1, "逐条可读（⛔ 只给计数）");
    const e = inside.reading.throttled[0];
    assert.equal(e.reason, "cooldown");
    assert.equal(e.ac, "AC-1");
    assert.equal(e.lastFiledAt, new Date(T0).toISOString(), "lastFiledAt 逐字取自台账");
    assert.equal(e.nextEligibleAt, new Date(T0 + CFG.perAcCooldownMs).toISOString(), "nextEligibleAt = 最近一次 + 冷却");
    assert.equal(e.filingsInWindow, 1);
    assert.equal(throttleSummary(inside.reading), "cooldown=1", "摘要按态名计数");

    // 恰好到期（差 0ms）⇒ 可立案：冷却期的定义是 `now - last < cooldown`（闭区间的另一半）
    const boundary = goalFilingThrottle(candidates, read, CFG, T0 + CFG.perAcCooldownMs);
    assert.equal(boundary.eligible.length, 1, "恰好到期即可立案（⛔ 不得多等一轮）");
    assert.deepEqual(boundary.reading.throttled, [], "到期后不再有节流行");
    assert.equal(boundary.reading.evaluated, true);
    assert.equal(boundary.reading.cause, null);

    // 到期前 1ms ⇒ 仍节流（边界的两侧各测一次 —— 只测一侧的边界等于没测）
    const justBefore = goalFilingThrottle(candidates, read, CFG, T0 + CFG.perAcCooldownMs - 1);
    assert.equal(justBefore.eligible.length, 0, "差 1ms 仍在冷却内");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ② 一次立案只计一次 ────────────────────────────────────────────────────────

test("② 同一次立案的「意图行 + 终态行」只计一次（按 requestId 去重，⛔ 数成两次）", () => {
  const tmp = tmpdir("dedupe");
  try {
    const ledgerPath = goalFilingLedgerPath(tmp);
    seededSpawn(ledgerPath, { requestId: "r1", ac: "AC-1", atMs: T0 });
    appendGoalFilingRow(ledgerPath, {
      state: "filed", requestId: "r1", ac: "AC-1", goal: "GOAL-001",
      at: new Date(T0 + 8 * 60 * 1000).toISOString(),
      spawnedAt: new Date(T0).toISOString(), taskId: "t1", reason: null,
    });
    const read = ledgerAt(ledgerPath);
    assert.equal(read.rows.length, 2, "台账里确实是两行（意图 + 结论）");

    // 冷却关闭、日上限 **2** ⇒ 这是有区分力的夹具：两行若被数成两次立案，`2 >= 2` 会误判 daily-cap；
    // 按 requestId 去重后只有 1 次 ⇒ `1 < 2` ⇒ 可立案。
    const r = goalFilingThrottle([{ ac: "AC-1", goal: "GOAL-001" }], read, { perAcCooldownMs: 0, perAcPerDay: 2 }, T0 + 10 * 60 * 1000);
    assert.equal(r.eligible.length, 1, "一次立案只占一个配额（意图行 + 结论行是同一件事）");
    assert.deepEqual(r.reading.throttled, []);

    // 反过来：真的第二次立案 ⇒ 同一份上限下必须 daily-cap（证明上一句不是恒真）
    seededSpawn(ledgerPath, { requestId: "r2", ac: "AC-1", atMs: T0 + 20 * 60 * 1000 });
    const r2 = goalFilingThrottle([{ ac: "AC-1", goal: "GOAL-001" }], ledgerAt(ledgerPath), { perAcCooldownMs: 0, perAcPerDay: 2 }, T0 + 30 * 60 * 1000);
    assert.equal(r2.eligible.length, 0, "第二次真立案后日上限生效");
    assert.equal(r2.reading.throttled[0].reason, "daily-cap");
    assert.equal(r2.reading.throttled[0].filingsInWindow, 2);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ③ 每日上限（尾随 24h 窗口） ───────────────────────────────────────────────

test("③ 日上限：尾随 24h 内达到上限 ⇒ daily-cap，nextEligibleAt = 窗口内最早那次 + 24h", () => {
  const tmp = tmpdir("daily");
  try {
    const ledgerPath = goalFilingLedgerPath(tmp);
    const times = [T0, T0 + 5 * HOUR, T0 + 10 * HOUR]; // 三次都在 24h 内
    times.forEach((t, i) => seededSpawn(ledgerPath, { requestId: `r${i}`, ac: "AC-1", atMs: t }));
    const cfg = { perAcCooldownMs: 0, perAcPerDay: 3 };
    const now = T0 + 12 * HOUR;

    const r = goalFilingThrottle([{ ac: "AC-1", goal: "GOAL-001" }], ledgerAt(ledgerPath), cfg, now);
    assert.equal(r.eligible.length, 0);
    const e = r.reading.throttled[0];
    assert.equal(e.reason, "daily-cap");
    assert.equal(e.filingsInWindow, 3, "窗口内计数逐条带出（⛔ 只有布尔）");
    assert.equal(e.nextEligibleAt, new Date(times[0] + GOAL_FILING_DAY_MS).toISOString(), "最早那次滑出窗口的时刻");

    // 负控（同一份台账、只把日上限抬到 4）⇒ 不再节流：证明上面的红来自上限而不是别的原因
    const looser = goalFilingThrottle([{ ac: "AC-1", goal: "GOAL-001" }], ledgerAt(ledgerPath), { ...cfg, perAcPerDay: 4 }, now);
    assert.equal(looser.eligible.length, 1, "上限抬到 4 ⇒ 可立案（负控）");

    // 负控（窗口）⇒ 把现在推到最早那次 + 24h + 1ms：窗口内只剩 2 次 ⇒ 低于上限 3 ⇒ 可立案
    const later = goalFilingThrottle([{ ac: "AC-1", goal: "GOAL-001" }], ledgerAt(ledgerPath), cfg, times[0] + GOAL_FILING_DAY_MS + 1);
    assert.equal(later.eligible.length, 1, "最早的立案滑出窗口后计数回落");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("③b 台账读不动 ⇒ 全部候选 ledger-unreadable（fail-closed，⛔ 不冒充「没立过案」）", () => {
  const candidates = [{ ac: "AC-1", goal: "GOAL-001" }, { ac: "AC-2", goal: "GOAL-001" }];
  const r = goalFilingThrottle(candidates, { readable: false, rows: [], cause: "EACCES: permission denied" }, CFG, T0);
  assert.equal(r.eligible.length, 0, "读数不可用时不得 spawn（方向 = 宁可少派，不可重复立）");
  assert.equal(r.reading.evaluated, false, "⛔ 与「判过且零条」同形");
  assert.equal(r.reading.cause, "EACCES: permission denied");
  assert.deepEqual(r.reading.throttled.map((t) => t.reason), ["ledger-unreadable", "ledger-unreadable"]);
  assert.deepEqual(r.reading.throttled.map((t) => t.nextEligibleAt), [null, null], "「不知道」⛔ 不得长得像「已排定」");
  assert.deepEqual(r.reading.throttled.map((t) => t.filingsInWindow), [null, null], "⛔ 折成 0");

  // 第四态的另一半：台账可读但某行时间戳读不懂 ⇒ ledger-time-unreadable（与上面不同形）
  const bad = goalFilingThrottle([{ ac: "AC-1", goal: "GOAL-001" }], {
    readable: true, cause: null,
    rows: [{ state: "spawned", requestId: "r1", ac: "AC-1", goal: "GOAL-001", at: "not-a-date", promptSha: "x", round: "R", taskCount: 0 }],
  }, CFG, T0);
  assert.equal(bad.eligible.length, 0, "时钟读不懂 ⇒ fail-closed（丢掉最晚一行会让节流变松）");
  assert.equal(bad.reading.evaluated, true, "台账本身读得到 ⇒ evaluated:true（仪器故障在条目上，不在整体上）");
  assert.equal(bad.reading.throttled[0].reason, "ledger-time-unreadable");
  assert.notEqual(bad.reading.throttled[0].reason, "ledger-unreadable", "两个仪器故障不同形（硬规则 3b）");
});

// ── ④ 配置：缺省回落 / 两种拼写 / 非法值 fail-closed ────────────────────────────

test("④ drivers.yml kinds.goal.filing：缺失取缺省、两种拼写都认、非法值 fail-closed 并留痕", () => {
  const tmp = tmpdir("cfg");
  try {
    const yml = path.join(tmp, DRIVERS_CONFIG_REL);
    // (a) 文件缺失 ⇒ 缺省，且**无留痕**（「没写这一段」不是一个异常）
    let f = loadDriverConfig(tmp).goal.filing;
    assert.equal(f.perAcCooldownMs, DEFAULT_GOAL_FILING_COOLDOWN_MS);
    assert.equal(f.perAcPerDay, DEFAULT_GOAL_FILING_PER_AC_PER_DAY);
    assert.deepEqual(f.warnings, [], "读不到 ⇒ 无留痕");
    assert.equal(DEFAULT_GOAL_FILING_PER_AC_PER_DAY, DEFAULT_ROUTINE_QUOTA_K, "日上限缺省与 routine 配额缺省同值（同一处取值）");

    fs.mkdirSync(path.dirname(yml), { recursive: true });
    // (b) 段在场、两字段都写（snake_case，本文件的既定拼写）⇒ 读到
    fs.writeFileSync(yml, "kinds:\n  goal:\n    filing:\n      per_ac_cooldown_ms: 3600000\n      per_ac_per_day: 1\n");
    f = loadDriverConfig(tmp).goal.filing;
    assert.equal(f.perAcCooldownMs, 3_600_000);
    assert.equal(f.perAcPerDay, 1);
    assert.deepEqual(f.warnings, []);

    // (c) camelCase 拼写（**任务的 AC 逐字用的就是这两个名字**）⇒ 同样读到
    fs.writeFileSync(yml, "kinds:\n  goal:\n    filing:\n      perAcCooldownMs: 7200000\n      perAcPerDay: 2\n");
    f = loadDriverConfig(tmp).goal.filing;
    assert.equal(f.perAcCooldownMs, 7_200_000);
    assert.equal(f.perAcPerDay, 2);

    // (d) 两种拼写同时给出 ⇒ snake 胜出（确定、可测；⛔ 不猜「哪个更晚」）
    fs.writeFileSync(yml, "kinds:\n  goal:\n    filing:\n      per_ac_cooldown_ms: 1000\n      perAcCooldownMs: 9999\n");
    assert.equal(loadDriverConfig(tmp).goal.filing.perAcCooldownMs, 1000, "snake 优先");

    // (e) 段在场但字段缺席 ⇒ 取缺省且**无留痕**（与「读到但荒谬」不同形）
    fs.writeFileSync(yml, "kinds:\n  goal:\n    filing:\n      per_ac_per_day: 2\n");
    f = loadDriverConfig(tmp).goal.filing;
    assert.equal(f.perAcCooldownMs, DEFAULT_GOAL_FILING_COOLDOWN_MS);
    assert.equal(f.perAcPerDay, 2);
    assert.deepEqual(f.warnings, [], "字段缺席不是异常");

    // (f) 非法值 ⇒ 回退缺省 **并留痕**（fail-closed：读到荒谬值⛔ 不得让节流变松）
    const bad = mergeGoalFilingConfig(
      { per_ac_cooldown_ms: -5, per_ac_per_day: 0, per_ac_per_day_typo: 9 },
      defaultGoalFilingConfig(),
    );
    assert.equal(bad.perAcCooldownMs, DEFAULT_GOAL_FILING_COOLDOWN_MS, "负冷却 ⇒ 缺省");
    assert.equal(bad.perAcPerDay, DEFAULT_GOAL_FILING_PER_AC_PER_DAY, "日上限 0 ⇒ 缺省（⛔ 让整轮永远不 spawn）");
    assert.equal(bad.warnings.length, 2, `两项各一条留痕（实测：${JSON.stringify(bad.warnings)}）`);
    assert.ok(bad.warnings.every((w) => w.startsWith("kinds.goal.filing.")), "留痕点名到字段");

    // (g) 冷却 0 是**合法值**（显式关闭节流），不算荒谬
    const off = mergeGoalFilingConfig({ per_ac_cooldown_ms: 0 }, defaultGoalFilingConfig());
    assert.equal(off.perAcCooldownMs, 0);
    assert.deepEqual(off.warnings, [], "0 是合法取值（⛔ 与非法值同形）");

    // (h) `filing` 段不是映射 ⇒ 缺省、无留痕（同「没写」）
    const notMap = mergeGoalFilingConfig("nope", defaultGoalFilingConfig());
    assert.deepEqual(notMap, { ...defaultGoalFilingConfig(), warnings: [] });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
