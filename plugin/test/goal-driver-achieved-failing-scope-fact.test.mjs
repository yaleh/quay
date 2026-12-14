// @test-group serial
// goal-driver-achieved-failing-scope-fact.test.mjs — tasks/gap-goal-i5-scope-reading-killed-at-fixed-120s-cap
//
// 缺陷：I5 的 `inScope` 枚举与「跑 61 条判据」绑在**同一次** `spawn` 里，外层上限是写死的
// `CRITERION_TIMEOUT_MS = 120_000`。判据总耗时一越过上限（作用域变大 / 宿主负载升高），**枚举与判决
// 一起被杀** ⇒ 轮 fact 落裸 null ⇒ AC-216 的生产半边结构性为假。
//
// 本文件钉的是修法的两个可证伪面（每条都带「改坏 ⇒ 红」的路径）：
//   ① 负控制：**真实** spawn 一条 `sleep 5` 判据并用小上限 SIGKILL —— 被杀的是判据执行那条读数
//      （它自己拿不到枚举），而**纯读枚举**（`check --reverify-scope`，零判据执行）照常给出非空
//      `inScope`；合成后的轮 fact 因此仍带非空 `inScope`。
//      （把 inScope 改回取自被判据执行那条 ⇒ 本用例红）
//   ② 负控制：被杀时落**独立 `cause`（spawn-timeout）**，与「本轮停机没跑」（整字段 null）以及
//      「查成了」（cause:null）三者互不同形。
//      （把 cause 写成恒 null / 恒值 ⇒ 本用例红）
//   ③ 上限**随工作量派生**（域内条数 × 声明期限 + grace），⛔ 不是把 120s 换个更大的字面量。
//   ④ 真实 `runGoalRound` 端到端：轮 fact 的 `value.achievedFailing` 带 `inScope` + `cause:null`
//      + `scopeCause:null`，且常设 AC 在 `gaps` 里读成 standing-ok（读数被真的消费）。
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-achieved-failing-scope-fact.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  achievedFailingSpawnBoundMs,
  checkAchievedFailing,
  composeAchievedFailingReading,
  readReverifyScope,
  runGoalRound,
} from "../scripts/goal-driver.ts";
import { GOAL_DRIVER_SPAWN_GRACE_MS } from "../scripts/driver-runtime.ts";

// 代码根 = 本文件自身位置（plugin/test/ → ../..），⛔ 不拼一条会随拆分失效的兄弟路径。
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** 写一个 GOAL/AC 记录成 goals/ 下的真实 frontmatter 文件（跑真 goal-store CLI，⛔ 不注入 seam）。 */
function writeGoalFile(tmp, { id, status, kind, goal, criterion, longTerm = false }) {
  const lines = ["---", `id: ${id}`, "title: t", `status: ${status}`, `kind: ${kind}`];
  if (goal) lines.push(`goal: ${goal}`);
  if (criterion !== undefined) lines.push("criterion: |", `  ${criterion}`);
  if (longTerm) lines.push("long-term: true");
  lines.push("origin: test fixture", "---", "");
  fs.writeFileSync(path.join(tmp, "goals", `${id}-t.md`), lines.join("\n"), "utf8");
}

function mkGoals() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-i5-scope-fact-"));
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
  return tmp;
}

/** 一条「GOAL 已 achieved 的 long-term achieved AC」= 复验域（AC-216）的标准形状。 */
function writeStandingAc(tmp, criterion) {
  writeGoalFile(tmp, { id: "GOAL-007", status: "achieved", kind: "goal" });
  writeGoalFile(tmp, { id: "AC-188", status: "achieved", kind: "criterion", goal: "GOAL-007", criterion, longTerm: true });
}

// ── ① 负控制：判据执行被杀，纯读枚举仍给出非空 inScope ─────────────────────────────────────────

test("① 判据执行子进程被 SIGKILL ⇒ 合成后的轮 fact 仍带非空 inScope", async () => {
  const tmp = mkGoals();
  try {
    // `sleep 5` ≫ 300ms 上限 ⇒ 判据执行那条一定被杀（真实 spawn，⛔ 不是注入一个 fake 错误）。
    writeStandingAc(tmp, "sleep 5");

    const verdict = await checkAchievedFailing(repoRoot, tmp, { spawnTimeoutMs: 300 });
    assert.equal(verdict.cause, "spawn-timeout", `被杀要如实报成因（实测 ${JSON.stringify(verdict)}）`);
    assert.equal(verdict.evaluated, false, "被杀 ⇒ evaluated:false（⛔ 不是空桶冒充「查过且零违反」）");
    assert.deepEqual(verdict.inScope, [], "前提：被杀的那条读数**自己**拿不到枚举——这正是旧形态 inScope 的唯一来源");

    // 纯读枚举（零判据执行）不受判据执行被杀影响。
    const scope = await readReverifyScope(repoRoot, tmp);
    assert.equal(scope.cause, null, `纯读枚举不该失败（实测 ${JSON.stringify(scope)}）`);
    assert.ok(scope.inScope.includes("AC-188"), `纯读枚举给出在域清单（实测 ${JSON.stringify(scope.inScope)}）`);
    assert.equal(scope.scopeSize, 1, "scopeSize 与 inScope 同源");

    const fact = composeAchievedFailingReading(scope, verdict);
    assert.ok(
      Array.isArray(fact.inScope) && fact.inScope.includes("AC-188"),
      `负控制①：判据执行被杀时轮 fact 的 inScope 仍非空（实测 ${JSON.stringify(fact)}）`,
    );
    assert.equal(fact.cause, "spawn-timeout", "轮 fact 带独立成因");
    assert.deepEqual(fact.achievedButFailing, [], "判决桶为空——⛔ 空桶在 cause 非 null 时不得被读成 standing-ok");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ② 负控制：超时成因与「停机没跑」/「查成了」互不同形 ─────────────────────────────────────────

test("② 超时落独立 cause；与「本轮停机没跑」(整字段 null)、「查成了」(cause:null) 三者不同形", async () => {
  const tmpKilled = mkGoals();
  const tmpOk = mkGoals();
  try {
    writeStandingAc(tmpKilled, "sleep 5");
    writeStandingAc(tmpOk, "true");

    const killedVerdict = await checkAchievedFailing(repoRoot, tmpKilled, { spawnTimeoutMs: 300 });
    const killedScope = await readReverifyScope(repoRoot, tmpKilled);
    const killedFact = composeAchievedFailingReading(killedScope, killedVerdict);
    assert.equal(killedFact.cause, "spawn-timeout", "被杀 ⇒ 成因 spawn-timeout");

    // 正控制（可取假方向）：真跑成的读数是 cause:null。若 cause 被写成恒值，这里红。
    const okVerdict = await checkAchievedFailing(repoRoot, tmpOk);
    assert.equal(okVerdict.cause, null, `查成了 ⇒ cause:null（实测 ${JSON.stringify(okVerdict)}）`);
    const okScope = await readReverifyScope(repoRoot, tmpOk);
    assert.equal(okScope.cause, null, "纯读枚举查成了");
    const okFact = composeAchievedFailingReading(okScope, okVerdict);
    assert.equal(okFact.cause, null, "查成了的轮 fact 不带成因");
    assert.deepEqual(okFact.achievedButFailing, [], "criterion `true` 的常设 AC 不进 fail 桶");

    // 停机形态 = 整字段 null（round 侧 `sideReadingsStopped` 分支），⛔ 不是任何一个 cause 字符串。
    assert.notEqual(killedFact.cause, okFact.cause, "超时与查成不同形");
    assert.ok(killedFact !== null && typeof killedFact === "object", "超时是一个读数对象，不是裸 null（= 停机形态）");
  } finally {
    fs.rmSync(tmpKilled, { recursive: true, force: true });
    fs.rmSync(tmpOk, { recursive: true, force: true });
  }
});

// ── ③ 上限随工作量派生（⛔ 不是把 120s 换成更大的字面量）────────────────────────────────────────

test("③ 上限 = 域内条数 × 声明期限 + grace（随作用域线性派生）", () => {
  // 注入 env 钉住 inner（否则本用例断言的是缺省值，而不是「派生」这条性质）。
  const env = { QUAY_ACCEPTANCE_TIMEOUT_MS: "1000" };
  const one = achievedFailingSpawnBoundMs({ inScope: ["AC-188"], scopeSize: 1 }, [{ id: "AC-188" }], env);
  const manyIds = Array.from({ length: 61 }, (_, i) => `AC-${500 + i}`);
  const many = achievedFailingSpawnBoundMs(
    { inScope: manyIds, scopeSize: 61 },
    manyIds.map((id) => ({ id })),
    env,
  );
  assert.equal(one, 1000 * 1 + GOAL_DRIVER_SPAWN_GRACE_MS, `单条 = inner + grace（实测 ${one}）`);
  assert.equal(many, 1000 * 61 + GOAL_DRIVER_SPAWN_GRACE_MS, `61 条 = 61 × inner + grace（实测 ${many}）`);
  assert.ok(many > one, "上限必须随作用域增长（⛔ 固定字面量在这里会红）");
  assert.equal(many - GOAL_DRIVER_SPAWN_GRACE_MS, 61 * (one - GOAL_DRIVER_SPAWN_GRACE_MS), "增长的是「条数 × 单条期限」这一项");

  // 记录自己声明的期限优先（与 goal-store 的 resolveAcceptanceTimeout 同一条链）。
  const declared = achievedFailingSpawnBoundMs({ inScope: ["AC-188"], scopeSize: 1 }, [{ id: "AC-188", timeoutMs: 2000 }], env);
  assert.equal(declared, 2000 + GOAL_DRIVER_SPAWN_GRACE_MS, `记录声明的 timeoutMs 优先（实测 ${declared}）`);

  // 作用域读不成（inScope 空 / scopeSize -1）⇒ 退回单条上限，⛔ 不把「不知道」当「零条」。
  const unknown = achievedFailingSpawnBoundMs({ inScope: [], scopeSize: -1 }, [], env);
  assert.equal(unknown, 1000 + GOAL_DRIVER_SPAWN_GRACE_MS, `读不成作用域 ⇒ 单条 envelope（实测 ${unknown}）`);
});

// ── ④ 端到端：轮 fact 带 inScope + cause:null，且读数被 gaps 消费 ──────────────────────────────

test("④ runGoalRound 落 value.achievedFailing{inScope,cause,scopeCause} 且常设 AC 读成 standing-ok", async () => {
  const tmp = mkGoals();
  try {
    writeStandingAc(tmp, "true");
    const { fact } = await runGoalRound(tmp, { scriptRoot: repoRoot, gapWorkerCmd: "true", resourceGateArgv: ["true"] });
    const af = fact.value.achievedFailing;
    assert.ok(af, `轮 fact 必须带 attained 读数（实测 ${JSON.stringify(af)}）`);
    assert.ok(af.inScope.includes("AC-188"), `inScope 含 GOAL 已 achieved 的 long-term AC（实测 ${JSON.stringify(af.inScope)}）`);
    assert.equal(af.cause, null, "本轮判据执行查成了 ⇒ cause:null");
    assert.equal(af.scopeCause, null, "本轮纯读枚举查成了 ⇒ scopeCause:null");
    assert.deepEqual(af.achievedButFailing, [], "criterion `true` ⇒ 无违反");
    assert.equal(
      fact.value.gaps.find((g) => g.ac === "AC-188")?.state,
      "standing-ok",
      `读数被 gaps 真的消费（实测 ${JSON.stringify(fact.value.gaps)}）`,
    );
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
