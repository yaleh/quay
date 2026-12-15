// @test-group product
// goal-policy — the ONE leaf that owns the goal mechanism's policy scalars + duration grammar.
// (tasks/gap-routine-semantic-dedup-scan-parse-stale-ms-duplicated-goal-dashboard, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1797254740574`, finding
// `parse-stale-ms-duplicated-goal-dashboard`: `core/goal-store.ts`'s `parseStaleMs` and
// `serve/view/serve-dashboard.ts`'s `parseGoalStaleMs` were byte-identical, and the dashboard's
// comment justified the copy with "AC3 forbids importing goal-store". AC3 forbids the STORE, not a
// shared leaf — so the pair converged here.)
//
// 两个测试，各防一个敌人：
//   ① 语法表 — 抽取后的 `parseGoalStaleMs` 仍按原契约解析（d/h/m 后缀、裸数字=天、不可解析 ⇒ null，
//      ⛔ 不是 0：不可读的策略不得读成「永远 stale」，硬规则 3b）。
//   ② 单实现 — 仪表盘 re-export 的是 leaf 的**同一个函数对象**。就地重新内联一份 parser/reader
//      （本 finding 的原始形态）会让 identity 断言取假 —— 这是它唯一的职责，不是同义反复。

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_GOAL_CAP,
  DEFAULT_GOAL_STALE_MS,
  parseGoalStaleMs,
  readGoalPolicy,
} from "../src/core/goal-policy.ts";
import { readGoalPolicy as dashboardReadGoalPolicy } from "../src/serve/view/serve-dashboard.ts";

const DAY = 24 * 60 * 60 * 1000;

test("parseGoalStaleMs: suffixed d/h/m, bare number = days, unparseable ⇒ null (never 0)", () => {
  assert.equal(parseGoalStaleMs("7d"), 7 * DAY);
  assert.equal(parseGoalStaleMs("12h"), 12 * 3600_000);
  assert.equal(parseGoalStaleMs("90m"), 90 * 60_000);
  assert.equal(parseGoalStaleMs(" 3D "), 3 * DAY, "trim + case-insensitive suffix");
  assert.equal(parseGoalStaleMs("1.5d"), 1.5 * DAY, "fractional value keeps its unit multiplier");
  assert.equal(parseGoalStaleMs(2), 2 * DAY, "bare number = days");
  assert.equal(parseGoalStaleMs(0), 0, "a real 0 is 0 (only unparseable input is null)");
  for (const bad of ["", "d", "7", "-3", "7x", "0x10", null, undefined, NaN, -1, Infinity, {}, []]) {
    assert.equal(parseGoalStaleMs(bad), null, `unparseable input ${String(bad)} ⇒ null`);
  }
});

test("defaults are the documented pair (cap=3, stale=7d) and a bare root yields them", () => {
  assert.equal(DEFAULT_GOAL_CAP, 3);
  assert.equal(DEFAULT_GOAL_STALE_MS, 7 * DAY);
  assert.deepEqual(readGoalPolicy(undefined), { cap: DEFAULT_GOAL_CAP, staleMs: DEFAULT_GOAL_STALE_MS });
  assert.deepEqual(readGoalPolicy(null), { cap: DEFAULT_GOAL_CAP, staleMs: DEFAULT_GOAL_STALE_MS });
});

test("ONE implementation: the dashboard re-exports the leaf's readGoalPolicy (no local mirror)", () => {
  // 就地重新内联一份 config reader（本 finding 的原始形态）会在此取假。
  assert.equal(
    dashboardReadGoalPolicy,
    readGoalPolicy,
    "serve-dashboard must re-export core/goal-policy's readGoalPolicy, not define a second one",
  );
});
