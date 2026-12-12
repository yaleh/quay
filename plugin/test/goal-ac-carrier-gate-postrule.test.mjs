// @test-group serial
// goal-ac-carrier-gate-postrule.test.mjs — AC-967 的逃生口只对【历史】记录开放（gap-meta-accarriergate-2）。
//
// 缺陷：`acCarrierGate` 对「零 `goal_ac` link」一律返回 `unlinked`，而 I2 的翻转分支放行
// `backed || unlinked` ⇒ 为「历史 achieved 记录原样不动」留的逃生口，对**规则落地之后**出生的 AC
// 同样生效。AC-971 就是这么来的：0 links、2026-12-12T08:12:07Z 激活、08:16:59Z 被翻 achieved，
// 同一时刻 AC-967 的判据以 `AC-971->no-linked-task` 判红。
//
// 判据口径（本文件逐臂钉死）：
//   · 出生 = `activatedAt` 与 `statusLog` 里**最早**的时间戳（`acBirthMs`），⛔ 不是 mtime/updatedAt；
//   · 出生**不早于**规则纪元 `AC_CARRIER_RULE_EPOCH_MS`（= AC-967 的 `activatedAt`）且零 link
//     ⇒ `unlinked-postrule`：不翻 achieved；已 achieved 的退回 active；
//   · 出生早于规则、或出生时刻不可证（legacy 记录两种时间戳都没有）⇒ `unlinked`：历史行为原样保留。
//
// 臂：
//   ① 真 goal 轮 · 两条臂只差出生时刻：post-rule 零 link 不翻；pre-rule 零 link 照旧翻；
//   ② 真 goal 轮 + 真写：已 achieved 的 post-rule 零 link ⇒ driver 自己退回 active；
//   ③ 真 goal 轮：已 achieved 的 pre-rule 零 link ⇒ 原样不动（⛔ 不是「零 link 即清退」）；
//   ④ 真 goal 轮：出生时刻不可证（无 activatedAt / 无 statusLog）⇒ 仍走历史逃生口（非回溯边界）；
//   ⑤ 真 goal 轮：无 activatedAt 但 statusLog 落在规则之后 ⇒ post-rule（第二出生源真的被读）；
//   ⑥ 防漂移守卫：规则纪元常量 === 仓库里 AC-967 记录的 `activatedAt`；
//   ⑦ 纯判定面：`acBirthMs` 口径 + 五态互不同形 + 纪元边界（`=== epoch` ⇒ post-rule）。
//
// Run: node --test plugin/test/goal-ac-carrier-gate-postrule.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { repoRoot, runGoalRound, writeStandingGoalFile } from "./helpers/goal-driver-harness.mjs";
import { AC_CARRIER_RULE_EPOCH_MS, acBirthMs, acCarrierGate } from "../scripts/goal-driver.ts";

const HOUR_MS = 60 * 60 * 1000;
/** 规则纪元前后的两个出生时刻。⛔ 不手写日期字面量：从规则纪元派生，纪元一改两臂跟着改。 */
const BORN_BEFORE = new Date(AC_CARRIER_RULE_EPOCH_MS - 24 * HOUR_MS).toISOString();
const BORN_AFTER = new Date(AC_CARRIER_RULE_EPOCH_MS + 24 * HOUR_MS).toISOString();

/** 裸数据根（`--store` 方言：goals/ + tasks/，⛔ 不写 .quay/config.yml —— 与 goal-driver-s14 同形）。 */
function mkRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ac-carrier-postrule-"));
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
  return tmp;
}

/** 一个 active GOAL + 一条 AC 记录。`birth` 的三种注入形态：
 *    { activatedAt, statusLogAt } —— 两个时间源都写（生产形态）；
 *    { activatedAt } / { statusLogAt } —— 只写其中一个（用来证明两个源各自被读）；
 *    null —— 两个都不写（legacy 记录：51 条历史 achieved 记录就是这个形状）。 */
function seed(root, { acId = "AC-002", acStatus = "active", criterion = "exit 0", birth = null } = {}) {
  writeStandingGoalFile(root, { id: "GOAL-001", status: "active", kind: "goal" });
  const lines = [
    "---",
    `id: ${acId}`,
    "title: t",
    `status: ${acStatus}`,
    "kind: criterion",
    "goal: GOAL-001",
    "criterion: |",
    `  ${criterion}`,
  ];
  if (birth !== null && birth.activatedAt) lines.push(`activatedAt: ${birth.activatedAt}`);
  if (birth !== null && birth.statusLogAt) {
    lines.push("statusLog:", `  - at: ${birth.statusLogAt}`, "    from: draft", "    to: active", "    actor: goal-driver", '    reason: "triage: activate"');
  }
  lines.push("origin: test fixture", "---", "", "## body", "x", "");
  fs.writeFileSync(path.join(root, "goals", `${acId}-t.md`), lines.join("\n"), "utf8");
  // tasks/ 必须存在（否则 `readTaskFacts` 返回 null ⇒ not-evaluated，和「零 link」不同形）。
  // 本 AC 零 link：这唯一一条任务不声明 goal_ac。
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "tasks", "unrelated-task.md"),
    ["---", "id: unrelated-task", "title: t", "status: todo", "---", "", "body", ""].join("\n"),
    "utf8",
  );
}

/** 一轮真 goal 轮（真 goal-store CLI）。`readyPoolCmd`/`gapWorkerCmd` 固定为 true/0：本文件只量载体闸。 */
async function runRound(root) {
  const { fact } = await runGoalRound(root, {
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

/** goals/<id>-*.md 落盘后的 status（goal-store write 已写入）。 */
function statusOf(root, acId) {
  const name = fs.readdirSync(path.join(root, "goals")).find((n) => n.startsWith(`${acId}-`));
  assert.ok(name, `goals/ 下必须有 ${acId} 的记录`);
  const m = fs.readFileSync(path.join(root, "goals", name), "utf8").match(/^status: (.*)$/m);
  assert.ok(m, `${acId} 记录必须带 status`);
  return m[1];
}

const carrierOf = (value, acId) => (value.acCarriers ?? []).find((c) => c.id === acId) ?? null;

// ── ① 两条臂只差出生时刻（真 goal 轮） ─────────────────────────────────────────────────────────

test("① 真 goal 轮：零 link 的 AC 出生在规则之后 ⇒ 不翻 achieved；出生在规则之前 ⇒ 照旧翻（唯一变量是出生时刻）", async () => {
  // (a) 规则之后出生：AC-971 的形状。
  const post = mkRoot();
  try {
    seed(post, { acStatus: "active", birth: { activatedAt: BORN_AFTER, statusLogAt: BORN_AFTER } });
    const v = await runRound(post);
    assert.equal(statusOf(post, "AC-002"), "active", "post-rule 零 link ⇒ ⛔ 不翻 achieved（AC-971 的缺陷形态）");
    assert.equal(v.flips.some((f) => f.id === "AC-002"), false, "被闸挡住时不发起任何写（⛔ 不是写失败）");
    const c = carrierOf(v, "AC-002");
    assert.equal(c.state, "unlinked-postrule", "读数必须是第五态 unlinked-postrule");
    assert.notEqual(c.state, "unlinked", "⛔ 不得与「历史逃生口」同形");
    assert.deepEqual(c.tasks, [], "零 link ⇒ 无可枚举的关联任务");
  } finally {
    fs.rmSync(post, { recursive: true, force: true });
  }

  // (b) 规则之前出生：改的只有出生时刻，其余（GOAL/AC/criterion/tasks）逐字不变。
  const pre = mkRoot();
  try {
    seed(pre, { acStatus: "active", birth: { activatedAt: BORN_BEFORE, statusLogAt: BORN_BEFORE } });
    const v = await runRound(pre);
    assert.equal(statusOf(pre, "AC-002"), "achieved", "pre-rule 零 link ⇒ 历史逃生口照旧放行（⛔ 不是一刀切拦截）");
    assert.ok(v.flips.some((f) => f.id === "AC-002" && f.to === "achieved" && f.ok === true), "pre-rule 臂必须真的翻");
    assert.equal(carrierOf(v, "AC-002").state, "unlinked", "pre-rule 零 link 的读数仍是 unlinked");
  } finally {
    fs.rmSync(pre, { recursive: true, force: true });
  }
});

// ── ② 已 achieved 的 post-rule 零 link ⇒ 退回 active ───────────────────────────────────────────

test("② 真 goal 轮 + 真写：已 achieved 的 post-rule 零 link ⇒ driver 自己退回 active（理由点名规则纪元）", async () => {
  const root = mkRoot();
  try {
    seed(root, { acStatus: "achieved", birth: { activatedAt: BORN_AFTER, statusLogAt: BORN_AFTER } });
    const v = await runRound(root);
    assert.equal(statusOf(root, "AC-002"), "active", "achieved 但零 link 且出生在规则之后 ⇒ 退回 active（不是人工写入）");
    const flip = v.flips.find((f) => f.id === "AC-002" && f.to === "active");
    assert.ok(flip, "flips 必须记录一条 to=active 的清退");
    assert.equal(flip.ok, true, `清退写必须成功（实际：${flip.reason}）`);
    assert.match(flip.reason, /written/, "goal-store 写成功");
    // 清退的**依据**可在同轮读数里回溯：第五态 + 零 link。
    const c = carrierOf(v, "AC-002");
    assert.equal(c.state, "unlinked-postrule");
    assert.deepEqual(c.tasks, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ③ 已 achieved 的 pre-rule 零 link ⇒ 原样不动（非回溯性） ──────────────────────────────────

test("③ 真 goal 轮：已 achieved 的 pre-rule 零 link ⇒ 保持 achieved（⛔ 不是「零 link 即清退」）", async () => {
  const root = mkRoot();
  try {
    seed(root, { acStatus: "achieved", birth: { activatedAt: BORN_BEFORE, statusLogAt: BORN_BEFORE } });
    const v = await runRound(root);
    assert.equal(statusOf(root, "AC-002"), "achieved", "历史记录原样不动");
    assert.equal(v.flips.some((f) => f.id === "AC-002"), false, "零 link 的 pre-rule 记录不触发任何状态写");
    assert.equal(carrierOf(v, "AC-002").state, "unlinked");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ④ 出生时刻不可证 ⇒ 走历史逃生口（非回溯边界） ──────────────────────────────────────────────

test("④ 真 goal 轮：出生时刻不可证（既无 activatedAt 也无 statusLog）⇒ 仍走历史逃生口（51 条 legacy 记录的形状）", async () => {
  const root = mkRoot();
  try {
    // 为什么这条边界有意留在「放行」一侧：`goal-store write` 只在【转入 active】时写 `activatedAt`，
    // 早于该字段的历史记录永远补不上出生时刻 ⇒ 若把「不可证」判成 post-rule，一次上线就会把全仓
    // 51 条历史 achieved 记录打回 active。这是**声明过的**非回溯边界，⛔ 不是遗漏。
    seed(root, { acStatus: "achieved", birth: null });
    const v = await runRound(root);
    assert.equal(statusOf(root, "AC-002"), "achieved", "不可证的出生时刻不得被当成「出生在规则之后」");
    assert.equal(v.flips.some((f) => f.id === "AC-002"), false, "不发起状态写");
    assert.equal(carrierOf(v, "AC-002").state, "unlinked");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ⑤ statusLog 是第二出生源 ─────────────────────────────────────────────────────────────────

test("⑤ 真 goal 轮：无 activatedAt、但 statusLog 落在规则之后 ⇒ post-rule（出生源不止一个）", async () => {
  const root = mkRoot();
  try {
    seed(root, { acStatus: "achieved", birth: { statusLogAt: BORN_AFTER } });
    assert.equal(acBirthMs({ statusLog: [{ at: BORN_AFTER }] }) !== null, true, "前提：statusLog 可证出生");
    const v = await runRound(root);
    assert.equal(statusOf(root, "AC-002"), "active", "statusLog 证明它出生在规则之后 ⇒ 照 ② 清退");
    const flip = v.flips.find((f) => f.id === "AC-002" && f.to === "active");
    assert.ok(flip && flip.ok === true, `清退写必须成功（实际：${flip?.reason}）`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ⑥ 防漂移守卫：纪元常量 === AC-967 记录的 activatedAt ─────────────────────────────────────

test("⑥ 规则纪元常量必须等于仓库 AC-967 记录的 activatedAt（⛔ 复制了单源事实就要有能取假的对照）", () => {
  const goalsDir = path.join(repoRoot, "goals");
  const name = fs.readdirSync(goalsDir).find((n) => n.startsWith("AC-967-") && n.endsWith(".md"));
  assert.ok(name, "仓库里必须有 AC-967 的记录（本规则的正本）");
  const m = fs.readFileSync(path.join(goalsDir, name), "utf8").match(/^activatedAt: (.*)$/m);
  assert.ok(m, "AC-967 记录必须带 activatedAt（规则纪元的正本）");
  assert.equal(Date.parse(m[1]), AC_CARRIER_RULE_EPOCH_MS, "常量与正本不一致 ⇒ 有人改了纪元的其中一份");
});

// ── ⑦ 纯判定面 ───────────────────────────────────────────────────────────────────────────────

test("⑦ acBirthMs 口径：取最早的时间戳，⛔ 不用 updatedAt，两个源都没有时返回 null（不可证）", () => {
  const t1 = Date.parse(BORN_BEFORE);
  const t2 = Date.parse(BORN_AFTER);
  assert.equal(acBirthMs({ activatedAt: BORN_AFTER }), t2, "只有 activatedAt ⇒ 用它");
  assert.equal(acBirthMs({ statusLog: [{ at: BORN_BEFORE }] }), t1, "只有 statusLog ⇒ 用它");
  assert.equal(
    acBirthMs({ activatedAt: BORN_AFTER, statusLog: [{ at: BORN_BEFORE }, { at: BORN_AFTER }] }),
    t1,
    "两个源都有 ⇒ 取最早者（出生，不是最后触碰）",
  );
  assert.equal(acBirthMs({ updatedAt: 1797063960798, statusLog: [{ at: "not-a-date" }] }), null, "⛔ updatedAt 不是出生；读不懂的时间戳不冒充出生");
  assert.equal(acBirthMs(null), null, "无记录 ⇒ 不可证");
});

test("⑦b acCarrierGate 五态互不同形，且纪元边界是闭区间（出生 === 纪元 ⇒ post-rule）", () => {
  const facts = [
    { id: "t1", status: "ready", goalAc: "AC-9", mtimeMs: null },
    { id: "t2", status: "done", goalAc: "AC-10", mtimeMs: null },
  ];
  const states = [
    acCarrierGate(null, "AC-9", null),
    acCarrierGate(facts, "AC-11", null), // 零 link + 出生不可证 ⇒ 逃生口
    acCarrierGate(facts, "AC-11", AC_CARRIER_RULE_EPOCH_MS - 1), // 纪元前一毫秒
    acCarrierGate(facts, "AC-11", AC_CARRIER_RULE_EPOCH_MS), // 恰好纪元
    acCarrierGate(facts, "AC-9", null),
    acCarrierGate(facts, "AC-10", null),
  ];
  assert.deepEqual(
    states.map((s) => s.state),
    ["not-evaluated", "unlinked", "unlinked", "unlinked-postrule", "not-done", "backed"],
    "放行/拦截的分界必须落在纪元上，且五个取值互不相同",
  );
  assert.equal(new Set(["backed", "not-done", "unlinked", "unlinked-postrule", "not-evaluated"]).size, 5);
  // 有 link 时出生时刻不参与判定：not-done / backed 只看载体。
  assert.equal(acCarrierGate(facts, "AC-9", AC_CARRIER_RULE_EPOCH_MS + 1).state, "not-done", "有 link 的 AC 不受出生口径影响");
  assert.equal(acCarrierGate(facts, "AC-10", AC_CARRIER_RULE_EPOCH_MS + 1).state, "backed");
});
