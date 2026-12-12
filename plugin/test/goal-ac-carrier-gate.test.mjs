// @test-group serial
// goal-ac-carrier-gate.test.mjs — AC-967（GOAL-918）：实验 AC 的 achieved 必须由 done 载体任务背书。
//
// 缺陷：goal-driver 的 I2（AC 层）只看 `verdict === "pass" && ac.status === "active"` 就翻
// `achieved`，从不看 `goal_ac` 关联任务的 status ⇒ 任务体写好（判据可跑）就能让 GOAL-918 的实验 AC
// 达标，goal 在没有任何实验落地的情况下可被关闭。
//
// 八臂（Plan 步骤 5），每条独立断言：
//   ① 正控：done 载体 ⇒ 翻 achieved，读数 backed；
//   ② 负控：ready/todo 载体 ⇒ 不翻 + not-done 读数（带任务列表）；
//   ③ 跨 AC 的 goal_ac 不计入（AC-002 只有 AC-OTHER 的 link ⇒ unlinked，沿用历史行为）；
//   ④ tasks/ 不可读 ⇒ not-evaluated，既不翻（active）也不退（achieved）；
//   ⑤ 已 achieved + 载体 todo ⇒ driver 自己退回 active（flips to=active），且判据是【生产形状】
//      （`quay task check <非 done 载体>` —— 它 exit 0 正是 AC-967 要禁的「任务体写好即达标」）；
//   ⑥ 历史负控：achieved + 零 link ⇒ 保持 achieved（历史记录原样不动；本夹具没有出生时刻 ⇒ 属
//      「出生不可证」那一支。⛔ 别据此以为零 link 一律放行：第五态 `unlinked-postrule` 见
//      goal-ac-carrier-gate-postrule.test.mjs，gap-meta-accarriergate-2）；
//   ⑦ 对照：同一 fixture 只把载体 status 从 ready 改成 done，翻转才发生；
//   ⑧ 负控（AC-967 的纯清退豁免只放行 no-op 再入）：draft→active、achieved→active 但改写
//      criterion、achieved→active 但改写 expect —— 三条都仍被 capability 闸拒绝。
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
  goalStoreArgv,
  repoRoot,
  runGoalRound,
  spawnSync,
  writeStandingGoalFile,
} from "./helpers/goal-driver-harness.mjs";
import { acCarrierGate } from "../scripts/goal-driver.ts";

/** tasks/<id>.md（`readTaskFacts` 读的那几个 frontmatter 字段）——沿用 goal-driver-s14 的 writeTask 形态。 */
function writeTask(root, { id, status = "todo", goalAc = null, body = "body" }) {
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const fm = ["---", `id: ${id}`, "title: t", `status: ${status}`];
  if (goalAc !== null) fm.push(`goal_ac: ${goalAc}`);
  fm.push("---", "", body, "");
  fs.writeFileSync(path.join(root, "tasks", `${id}.md`), fm.join("\n"));
}

/** 四件产物齐全（每条 ≥40 非空白字符）的 plan-shape 任务体 —— 非 done 载体在 author→ready
 *  形状闸下 exit 0 的形状，即 AC-967 的缺陷形态（「任务体写好即达标」）而不是残缺任务。 */
const COMPLETE_BODY = [
  "## Proposal",
  "",
  "A fixture proposal paragraph that is clearly longer than forty non-whitespace characters.",
  "",
  "## Plan",
  "",
  "A fixture plan paragraph that is clearly longer than forty non-whitespace characters.",
  "",
  "## AC",
  "",
  "- [ ] A fixture acceptance criterion whose text is longer than forty non-whitespace characters.",
  "",
  "## DoD",
  "",
  "1. A fixture definition of done whose text is longer than forty non-whitespace characters.",
  "",
].join("\n");

/** 裸数据根（goals/ 就位；⛔ 不写 .quay/config.yml——`--store` 方言跑的正是无 config 的裸目录形态）。 */
function mkRoot() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ac-carrier-"));
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
  return tmp;
}

/** 生产形状夹具根：`goals/` + 真 `.quay/config.yml`（`quay task check` 要求合法 workspace ——
 *  裸 tasks 目录不是 workspace，config 是 provider map 而非扁平路径）。⑤/⑧ 的判据要真的跑 CLI。 */
function mkProdRoot() {
  const tmp = mkRoot();
  fs.mkdirSync(path.join(tmp, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true });
  fs.writeFileSync(path.join(tmp, ".quay", "config.yml"), [
    "providers:",
    "  native:",
    "    enabled: true",
    `    path: "${path.join(repoRoot, "packages/quay-native")}"`,
    '    tasks_dir: "./tasks"',
    '    mcp_entry: ["node", "./bin/quay-native.ts", "mcp"]',
    "    env:",
    '      QUAY_NATIVE_TASKS_DIR: "./tasks"',
    "",
  ].join("\n"));
  return tmp;
}

/** 生产形状判据（AC-965 / AC-966 的 criterion 形态）：`quay task check` 的闸由载体【当前 status】
 *  选择 —— 非 done 载体走 author→ready 形状闸，任务体四件产物齐全即 exit 0。这正是 AC-967 要禁的
 *  形态，⛔ 不是旧 fixture 的 `exit 0` 替身（那个 read-only 判据永远不会触发生产 capability 闸）。 */
function productionCriterion(tmp, carrierId) {
  return `node --experimental-strip-types ${path.join(repoRoot, "packages/quay/bin/quay.ts")} task check ${carrierId} --root ${tmp}`;
}

/** 真 goal-store CLI 的一次 `goal write`（与 goal-driver 的写路径同一条 ABI：`goalStoreArgv`）。 */
function runGoalWrite(tmp, sub) {
  const argv = goalStoreArgv(repoRoot, sub, tmp);
  const r = spawnSync(argv[0], argv.slice(1), { encoding: "utf8", timeout: 120000 });
  return { status: r.status, stdout: String(r.stdout ?? ""), stderr: String(r.stderr ?? "") };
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

// ── ⑤ 已 achieved + 载体 todo ⇒ driver 自己退回 active（生产形状判据） ───────────────────────────
//
// ⛔ 上一版这一臂用的是 `seed()` 的默认 criterion `exit 0`：read-only、永远不会触发生产 capability
// 闸，于是它断言的效果（flip.ok===true + 磁盘 active）只在 fixture 里成立，生产形状下写以 exit 2 被
// 拒（2026-12-11 AC-965/AC-966 实测：`criterion-status-dependent-gate`）。本臂改用生产形状判据 ——
// 非 done 载体的 `quay task check` 在形状闸下 exit 0，正是假提升的来源；纯清退豁免必须让这条写成功。

test("⑤ 已 achieved + 载体 todo ⇒ driver 自己退回 active（生产形状判据：非 done 载体的 task check 仍 exit 0）", async () => {
  const tmp = mkProdRoot();
  try {
    seed(tmp, { acStatus: "achieved", criterion: productionCriterion(tmp, "carrier-todo") });
    writeTask(tmp, { id: "carrier-todo", status: "todo", goalAc: "AC-002", body: COMPLETE_BODY });
    const v = await runRound(tmp);
    assert.equal(statusOf(tmp, "AC-002"), "active", "achieved 但无 done 载体 ⇒ 退回 active（不是人工写入）");
    const flip = v.flips.find((f) => f.id === "AC-002" && f.to === "active");
    assert.ok(flip, "flips 记录一条 to=active");
    assert.equal(flip.ok, true, `生产形状判据下清退写必须成功（reason: ${flip.reason}）`);
    assert.match(flip.reason, /written/, "goal-store 写成功");
    // ⛔ 这里不再断言 `acCarriers` 的 not-done 读数：生产形状的 status-dependent 判据在 `goal gate`
    // 一面就被 capability 闸拦成 `not-evaluated`（goal-store.ts 的 gate 子命令），而 driver 只对
    // `verdict === "pass"` 的 AC 落载体读数。本臂量的是【清退写本身】是否被同一个 capability 臂挡住 ——
    // 上一次修复的仪器缺陷正是把这条写藏在 `exit 0` 的 fixture 判据后面。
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
    // ⚠️ 本臂的 AC 记录没有 `activatedAt`/`statusLog` ⇒ 出生时刻**不可证**（硬规则 3b 的诚实分支），
    //    所以它走的是「出生不可证」这条放行支。**出生在规则之后**的零 link AC 由第五态拦截 ——
    //    见 goal-ac-carrier-gate-postrule.test.mjs ①②（gap-meta-accarriergate-2）。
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

// ── ⑧ 负控：纯清退豁免只放行「判据/expect 逐字未变」的 achieved→active ──────────────────────────
//
// 步骤 3 的豁免是 `prevStatus === "achieved" && criterion 非空白 && criterion 逐字未变 &&
// expect 逐字未变`。它必须恰好是「no-op 再入」（把已经在效的判据原样放回 active），⛔ 不是
// 「任何 achieved→active 都放行」—— 否则它就成了一条越过 P6 capability 闸的旁路。三条负控各改一个
// 输入，每一条都必须仍以 exit 2 / `criterion-status-dependent-gate` 被拒。

test("⑧ 负控：draft→active 同判据被拒；achieved→active 但改写 criterion / expect 也被拒", () => {
  const tmp = mkProdRoot();
  try {
    const prod = productionCriterion(tmp, "carrier-todo");
    writeStandingGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
    // 这条 AC 是 draft：同一 status-dependent criterion，但它不是清退 —— capability 闸必须照旧拦。
    writeStandingGoalFile(tmp, { id: "AC-002", status: "draft", kind: "criterion", goal: "GOAL-001", criterion: prod });
    writeTask(tmp, { id: "carrier-todo", status: "todo", goalAc: "AC-002", body: COMPLETE_BODY });
    writeTask(tmp, { id: "carrier-other", status: "ready", goalAc: "AC-002", body: COMPLETE_BODY });

    // (a) draft→active，同一 criterion：不是清退，必被拒。
    const a = runGoalWrite(tmp, ["write", "AC-002", "--status", "active"]);
    assert.equal(a.status, 2, `draft→active 必须 exit 2，实际 ${a.status}\n${a.stderr}`);
    assert.match(a.stderr, /criterion-status-dependent-gate/, "拒绝理由必须点名 capability 代码");
    assert.equal(statusOf(tmp, "AC-002"), "draft", "被拒的写不得落盘");

    // 复位为 achieved：下面是两条「形式上是清退、但输入变了」的负控。
    writeStandingGoalFile(tmp, { id: "AC-002", status: "achieved", kind: "criterion", goal: "GOAL-001", criterion: prod });

    // (b) achieved→active 但改写了 criterion ⇒ 新判据必须重新过闸（闸真的重判了新文本，不是放行形状）。
    const rewritten = productionCriterion(tmp, "carrier-other");
    const b = runGoalWrite(tmp, ["write", "AC-002", "--status", "active", "--criterion", rewritten]);
    assert.equal(b.status, 2, `改写 criterion 的清退必须 exit 2，实际 ${b.status}\n${b.stderr}`);
    assert.match(b.stderr, /criterion-status-dependent-gate/, "拒绝理由必须点名 capability 代码");
    assert.match(b.stderr, /carrier-other/, "闸必须判的是【新】判据（carrier-other），不是旧的那条");
    assert.equal(statusOf(tmp, "AC-002"), "achieved", "被拒的写不得落盘");

    // (c) achieved→active 但改写了 expect ⇒ 判据虽未变，也不是 no-op 再入，必被拒。
    const c = runGoalWrite(tmp, ["write", "AC-002", "--status", "active", "--expect", "a different expected outcome"]);
    assert.equal(c.status, 2, `改写 expect 的清退必须 exit 2，实际 ${c.status}\n${c.stderr}`);
    assert.match(c.stderr, /criterion-status-dependent-gate/, "拒绝理由必须点名 capability 代码");
    assert.equal(statusOf(tmp, "AC-002"), "achieved", "被拒的写不得落盘");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── 纯判定面（四态互不同形，⛔ 布尔折叠） ─────────────────────────────────────────────────────
//
// 这里的四次调用都不传 `bornAtMs` ⇒ 走「出生时刻不可证」支（第五态 `unlinked-postrule` 需要出生证据，
// 在本文件的夹具里不存在）。五态互不同形 + 纪元边界由 goal-ac-carrier-gate-postrule.test.mjs ⑦b 钉。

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

// ── AC-343 护栏回归（gap-goal-driver-accarriergate-done-literal-canonicalization） ─────────────
//
// goal 台账的 AC-343 census 子句把 `goal-driver.ts` 的裸生命周期字面量计数钉在
// `todo=2 / ready=2 / done=0`。它是一份【快照】——此后任何在这个文件里新增裸 `"done"` 比较的
// 无关特性都会把它打红（AC-967 的 `acCarrierGate` 就是这么红的）。
// 本护栏把那条外部 grep 搬进仓库 suite：done 比较必须消费 task-status.ts 的正本常量
// （其头注释契约逐字是「Named status constants so consumers never write a raw lifecycle literal」）。

test("AC-343 护栏：goal-driver.ts 的 done 比较消费 TASK_STATUS.DONE，无裸 done 字面量", () => {
  const src = fs.readFileSync(new URL("../scripts/goal-driver.ts", import.meta.url), "utf8");
  const bareDone = src.match(/===\s*"done"/g) ?? [];
  assert.equal(bareDone.length, 0, `裸 \`=== "done"\` 比较必须为 0 处，实际 ${bareDone.length} 处`);
  assert.match(src, /TASK_STATUS\.DONE/, "acCarrierGate 的 done 比较必须消费 TASK_STATUS.DONE 正本常量");
});
