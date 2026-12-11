// @test-group serial
// goal-ac-carrier-gate.test.mjs — AC-967（GOAL-918）：实验 AC 的 achieved 必须由 done 载体任务背书。
//
// 缺陷：goal-driver 的 I2（AC 层）只看 `verdict === "pass" && ac.status === "active"` 就翻
// `achieved`，从不看 `goal_ac` 关联任务的 status ⇒ 任务体写好（判据可跑）就能让 GOAL-918 的实验 AC
// 达标，goal 在没有任何实验落地的情况下可被关闭。
//
// 七臂（Plan 步骤 5），每条独立断言：
//   ① 正控：done 载体 ⇒ 翻 achieved，读数 backed；
//   ② 负控：ready/todo 载体 ⇒ 不翻 + not-done 读数（带任务列表）；
//   ③ 跨 AC 的 goal_ac 不计入（AC-002 只有 AC-OTHER 的 link ⇒ unlinked，沿用历史行为）；
//   ④ tasks/ 不可读 ⇒ not-evaluated，既不翻（active）也不退（achieved）；
//   ⑤ 已 achieved + 载体 todo ⇒ driver 自己退回 active（flips to=active）；
//   ⑥ 历史负控：achieved + 零 link ⇒ 保持 achieved；
//   ⑦ 对照：同一 fixture 只把载体 status 从 ready 改成 done，翻转才发生。
//   ⑧ 清退能落地且 P6 仍被区分（gap-meta-accarriergate）：判据内嵌 `quay task check <非 done 载体>`
//      ⇒ achieved→active 的载体清退写成功（ok:true）；同一判据的 draft→active 仍被 P6 拒（负控）。
//
// 跑真的 goal-store CLI（`runGoalRound`，沿用 goal-driver-s14 的形态），⛔ 不是纯 fixture 回声。
//
// Run: node --test plugin/test/goal-ac-carrier-gate.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  repoRoot,
  runGoalRound,
  writeStandingGoalFile,
} from "./helpers/goal-driver-harness.mjs";
import { acCarrierGate, writeGoalStatus } from "../scripts/goal-driver.ts";

/** tasks/<id>.md（`readTaskFacts` 读的那几个 frontmatter 字段）——沿用 goal-driver-s14 的 writeTask 形态。 */
function writeTask(root, { id, status = "todo", goalAc = null }) {
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const fm = ["---", `id: ${id}`, "title: t", `status: ${status}`];
  if (goalAc !== null) fm.push(`goal_ac: ${goalAc}`);
  fm.push("---", "", "body", "");
  fs.writeFileSync(path.join(root, "tasks", `${id}.md`), fm.join("\n"));
}

/** 裸数据根（goals/ 就位；⛔ 不写 .quay/config.yml——`--store` 方言跑的正是无 config 的裸目录形态）。 */
function mkRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ac-carrier-"));
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
  return tmp;
}

/** 一轮（真 goal-store CLI）。`readyPoolCmd` 固定为 `true`：本文件断言的是载体闸，不是全池判定。 */
async function runRound(tmp) {
  const { fact } = await runGoalRound(tmp, {
    scriptRoot: repoRoot,
    gapWorkerCmd: "true",
    resourceGateArgv: ["true"],
    spawnCap: 0,
    readyPoolCmd: ["true"],
  });
  assert.ok(fact && fact.value && typeof fact.value === "object", "runGoalRound 返回 fact.value");
  assert.ok(Array.isArray(fact.value.acCarriers), "轮记录必须带 acCarriers 数组（缺键即判假，硬规则 3b）");
  return fact.value;
}

/** goals/<id>-*.md 的当前 status（goal-store write 已落盘）。 */
function statusOf(tmp, acId) {
  const name = fs.readdirSync(path.join(tmp, "goals")).find((n) => n.startsWith(`${acId}-`));
  assert.ok(name, `goals/ 下必须有 ${acId} 的记录`);
  const raw = fs.readFileSync(path.join(tmp, "goals", name), "utf8");
  const m = raw.match(/^status: (.*)$/m);
  assert.ok(m, `${acId} 记录必须带 status`);
  return m[1];
}

const carrierOf = (value, acId) => value.acCarriers.find((c) => c.id === acId) ?? null;

/** 一个 active GOAL + 给定 status/criterion 的 ACL（carrier 由各臂自己写）。 */
function seed(dir, { acId = "AC-002", acStatus = "active", criterion = "exit 0" } = {}) {
  writeStandingGoalFile(dir, { id: "GOAL-001", status: "active", kind: "goal" });
  writeStandingGoalFile(dir, { id: acId, status: acStatus, kind: "criterion", goal: "GOAL-001", criterion });
}

// ── ① 正控：done 载体 ⇒ 翻 achieved，读数 backed ────────────────────────────────────────────────

test("① 正控：done 载体 ⇒ 判据 pass 的 active AC 翻 achieved，读数 backed", async () => {
  const tmp = mkRoot();
  try {
    seed(tmp);
    writeTask(tmp, { id: "carrier-done", status: "done", goalAc: "AC-002" });
    const v = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "achieved", "done 载体 ⇒ I2 照旧翻 achieved");
    const flip = v.flips.find((f) => f.id === "AC-002" && f.to === "achieved");
    assert.ok(flip && flip.ok === true, "flips 记录一条 to=achieved 且 ok:true");
    const c = carrierOf(v, "AC-002");
    assert.equal(c.state, "backed");
    assert.deepEqual(c.tasks, [{ id: "carrier-done", status: "done" }]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ② 负控：ready 载体 ⇒ 不翻 + not-done 读数 ─────────────────────────────────────────────────

test("② 负控：ready 载体 ⇒ 不翻（保持 active）+ not-done 读数带任务列表", async () => {
  const tmp = mkRoot();
  try {
    seed(tmp);
    writeTask(tmp, { id: "carrier-ready", status: "ready", goalAc: "AC-002" });
    const v = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "active", "判据 pass 但载体未 done ⇒ ⛔ 不翻 achieved");
    assert.equal(v.flips.some((f) => f.id === "AC-002"), false, "被闸挡住时不发起任何写（⛔ 不是写失败）");
    const c = carrierOf(v, "AC-002");
    assert.equal(c.state, "not-done");
    assert.deepEqual(c.tasks, [{ id: "carrier-ready", status: "ready" }], "not-done 必须枚举关联任务");
    assert.notEqual(c.state, "backed");
    assert.notEqual(c.state, "unlinked", "⛔ 有 link 但未 done ≠ 没有 link");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ③ 跨 AC 的 goal_ac 不计入 ─────────────────────────────────────────────────────────────────

test("③ 跨 AC 的 goal_ac 不计入：别的 AC 的 done 任务不背书本 AC（unlinked，沿既有行为翻转）", async () => {
  const tmp = mkRoot();
  try {
    seed(tmp);
    // 一条 done 任务，但它声明的是 AC-OTHER——不是本 AC 的载体。
    writeTask(tmp, { id: "carrier-other", status: "done", goalAc: "AC-OTHER" });
    const v = await runRound(tmp);
    const c = carrierOf(v, "AC-002");
    assert.equal(c.state, "unlinked", "跨 AC 的 link 不得被算成本 AC 的载体");
    assert.deepEqual(c.tasks, []);
    // unlinked 的逃生口：历史（零 link）行为保持不变。
    assert.equal(statusOf(tmp, "AC-002"), "achieved", "unlinked ⇒ 沿用既有 I2 行为（翻 achieved）");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ④ tasks/ 不可读 ⇒ not-evaluated：既不翻也不退 ────────────────────────────────────────────

test("④ tasks/ 不可读 ⇒ not-evaluated：active 不翻、achieved 不退（⛔ 读不到输入不等于没有载体）", async () => {
  const tmp = mkRoot();
  try {
    writeStandingGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
    writeStandingGoalFile(tmp, { id: "AC-002", status: "active", kind: "criterion", goal: "GOAL-001", criterion: "exit 0" });
    writeStandingGoalFile(tmp, { id: "AC-003", status: "achieved", kind: "criterion", goal: "GOAL-001", criterion: "exit 0" });
    // ⛔ 不建 tasks/ ⇒ readTaskFacts 返回 null（与「零任务」不同形）。
    assert.equal(fs.existsSync(path.join(tmp, "tasks")), false, "本条臂的前提：tasks/ 必须真的不存在");
    const v = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "active", "not-evaluated ⇒ 不放行主动翻转");
    assert.equal(statusOf(tmp, "AC-003"), "achieved", "not-evaluated ⇒ ⛔ 不回退（读不到输入不算证据）");
    assert.equal(carrierOf(v, "AC-002").state, "not-evaluated");
    assert.equal(carrierOf(v, "AC-003").state, "not-evaluated");
    assert.notEqual(carrierOf(v, "AC-002").state, "unlinked", "⛔ 读不到 tasks 不得伪装成「没有关联任务」");
    assert.notEqual(carrierOf(v, "AC-002").state, "backed", "⛔ 更不得伪装成有载体");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑤ 已 achieved + 载体 todo ⇒ driver 自己退回 active ───────────────────────────────────────

test("⑤ 已 achieved + 载体 todo ⇒ driver 自己退回 active（flips to=active，reason 点名 AC-967）", async () => {
  const tmp = mkRoot();
  try {
    seed(tmp, { acStatus: "achieved" });
    writeTask(tmp, { id: "carrier-todo", status: "todo", goalAc: "AC-002" });
    const v = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "active", "achieved 但无 done 载体 ⇒ 退回 active（不是人工写入）");
    const flip = v.flips.find((f) => f.id === "AC-002" && f.to === "active");
    assert.ok(flip, "flips 记录一条 to=active");
    assert.equal(flip.ok, true);
    assert.match(flip.reason, /written/, "goal-store 写成功");
    const c = carrierOf(v, "AC-002");
    assert.equal(c.state, "not-done");
    assert.deepEqual(c.tasks, [{ id: "carrier-todo", status: "todo" }]);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑥ 历史负控：achieved + 零 link ⇒ 保持 achieved ────────────────────────────────────────────

test("⑥ 历史负控：achieved + 零 goal_ac link ⇒ 保持 achieved（历史记录原样不动）", async () => {
  const tmp = mkRoot();
  try {
    seed(tmp, { acStatus: "achieved" });
    // 任务存在，但没有任何 goal_ac（历史 achieved 记录的形态：27 条这样）。
    writeTask(tmp, { id: "unlinked-task", status: "todo", goalAc: null });
    const v = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "achieved", "零 link ⇒ ⛔ 不回退（不是「没有 done 任务即清退」）");
    assert.equal(v.flips.some((f) => f.id === "AC-002"), false, "零 link 不触发任何状态写");
    const c = carrierOf(v, "AC-002");
    assert.equal(c.state, "unlinked");
    assert.deepEqual(c.tasks, []);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑦ 对照：只把载体 status 从 ready 改成 done，翻转才发生 ────────────────────────────────────

test("⑦ 对照：同一 fixture 只把载体 status ready→done，翻转才发生（载体状态是驱动量）", async () => {
  const tmp = mkRoot();
  try {
    seed(tmp);
    writeTask(tmp, { id: "carrier-flip", status: "ready", goalAc: "AC-002" });
    const before = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "active", "ready ⇒ 不翻");
    assert.equal(carrierOf(before, "AC-002").state, "not-done");

    // 唯一的变量：载体的 status。其余（GOAL/AC/criterion）逐字不变。
    writeTask(tmp, { id: "carrier-flip", status: "done", goalAc: "AC-002" });
    const after = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "achieved", "done ⇒ 同一 I2 自然翻 achieved");
    assert.equal(carrierOf(after, "AC-002").state, "backed");
    assert.ok(after.flips.some((f) => f.id === "AC-002" && f.to === "achieved" && f.ok), "after 才有 achieved 写");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── ⑧ 清退能落地，且 P6 仍被区分（gap-meta-accarriergate） ─────────────────────────────────────

test("⑧ 状态依赖判据（quay task check <非 done 载体>）：achieved→active 清退写成功；draft→active 仍被 P6 拒", async () => {
  const tmp = mkRoot();
  try {
    // 判据内嵌 `quay task check <载体>`——这正是 capability 轴判定 status-dependent 的形态。
    // 末尾 `; exit 0` 让这条判据在裸夹具里仍然可跑通（与生产里 `… && node … quay.ts task check …` 同形），
    // 从而也覆盖「判据 pass 但载体未 done」这条读数路径。
    const carrierId = "carrier-todo";
    const criterion = `quay task check ${carrierId} --root ${tmp}; exit 0`;
    seed(tmp, { acStatus: "achieved", criterion });
    writeTask(tmp, { id: carrierId, status: "todo", goalAc: "AC-002" });

    // 正臂：旧实现里这条写被 goal-store 以 exit 2 `criterion-status-dependent-gate` 硬拒 ⇒ 清退永不落地。
    const v = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "active", "achieved + 非 done 载体 ⇒ 清退必须真的落地");
    const flip = v.flips.find((f) => f.id === "AC-002" && f.to === "active");
    assert.ok(flip, "flips 记录一条 to=active");
    assert.equal(flip.ok, true, `清退写必须成功（失败原因：${flip && flip.reason}）`);
    assert.doesNotMatch(String(flip.reason), /criterion-status-dependent-gate/, "⛔ 不得再被 P6 的能力轴拒绝");
    // ⚠️ 不在此断言 `acCarriers` 读数：`gateCriterion` 对状态依赖判据本身也 fail-closed（verdict
    // not-evaluated），故该读数只在判据真 pass 时出现——本臂的被测对象是「清退写能否落地」，不是读数。

    // 负控①：同一判据的 draft→active 全新激活仍被 P6 的能力轴拒（P6 被区分，⛔ 不是被删除）。
    writeStandingGoalFile(tmp, { id: "AC-003", status: "draft", kind: "criterion", goal: "GOAL-001", criterion });
    const fresh = await writeGoalStatus(repoRoot, "AC-003", "active", tmp, {
      actor: "test", reason: "negative control: fresh activation with a status-dependent criterion",
    });
    assert.equal(fresh.ok, false, "draft→active 不得借道载体清退旁路");
    assert.match(fresh.reason, /criterion-status-dependent-gate/, `负控必须由 P6 的能力轴拒绝（实测：${fresh.reason}）`);
    assert.equal(statusOf(tmp, "AC-003"), "draft", "被拒的新激活不写状态");

    // 负控②：即使显式请求 carrierDemotion，draft→active 也被 store 拒绝 —— 该开关不是通用激活旁路。
    const misuse = await writeGoalStatus(repoRoot, "AC-003", "active", tmp, {
      actor: "test", reason: "misuse control: carrier demotion on a fresh activation", carrierDemotion: true,
    });
    assert.equal(misuse.ok, false, "carrierDemotion 用在 draft→active 上必须被拒");
    assert.match(misuse.reason, /--carrier-demotion is only valid/, `实测：${misuse.reason}`);
    assert.equal(statusOf(tmp, "AC-003"), "draft", "被拒的误用同样不写状态");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── 纯判定面（四态互不同形，⛔ 布尔折叠） ─────────────────────────────────────────────────────

test("acCarrierGate 四态互不同形：null/零 link/非 done link/done link", () => {
  const facts = [
    { id: "t1", status: "ready", goalAc: "AC-9", mtimeMs: null },
    { id: "t2", status: "done", goalAc: "AC-10", mtimeMs: null },
    { id: "t3", status: null, goalAc: "AC-9", mtimeMs: null },
  ];
  const states = [
    acCarrierGate(null, "AC-9"),
    acCarrierGate(facts, "AC-11"),
    acCarrierGate(facts, "AC-9"),
    acCarrierGate(facts, "AC-10"),
  ];
  assert.deepEqual(states.map((s) => s.state), ["not-evaluated", "unlinked", "not-done", "backed"]);
  assert.equal(new Set(states.map((s) => s.state)).size, 4, "四态必须是四个互不相同的取值");
  assert.deepEqual(states[2].tasks, [{ id: "t1", status: "ready" }, { id: "t3", status: null }], "not-done 枚举每条 link");
});
