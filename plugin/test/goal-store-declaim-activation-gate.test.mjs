// @test-group serial
// goal-store-declaim-activation-gate.test.mjs — 纯状态清退（achieved→active）不是「激活」
// （tasks/gap-meta-capabilityrefusalreason）。
//
// 缺陷：goal-driver 的确定性载体清退（AC-967：一条 AC 已 achieved 而它的 `goal_ac` 关联任务无一 done
// ⇒ 写回 active，见 goal-driver.ts 的「唯一受控的反向翻转」）经 `goal-store write` 落盘，而
// `activating = nextStatus === "active" && prevStatus !== "active"` 把 achieved→active 也算成激活 ⇒
// 非可覆写的**能力臂**（criterion-capability 的 `criterion-status-dependent-gate`）拒绝执行。
// 于是一个死锁：凡是 criterion 里嵌 `quay task check <非 done 任务>` 的 AC（GOAL-918 的
// AC-961/962/964/965/966 全是）就永远退不回 active，而 AC-967 —— 那条**禁止**「achieved 却无 done 载体」
// 的判据 —— 因此永远过不了。2026-12-11T03:37:14Z 的生产读数（divergences.AC-967.reason）逐条点名了它们。
//
// 修法（⛔ 不新建并行机制）：把「准入」judge 的输入改对——准入闸问的是「有没有**新东西**被准入」。
// achieved→active 且 criterion 与 expect 都未改写 ⇒ 什么都没新准入（同一条判据当初正是过 P6 才进的
// active，且 achieved 的 AC 每轮本来就被 `check --achieved-failing` / 冻结轮转重跑）⇒ 不是激活。
// 负臂原样保留：draft→active，以及任何**改写了** criterion/expect 的 reopen，照旧过全部闸。
//
// ⚠️ 豁免的边界（2026-12-11 语义合并）：**只到 P6（能力/可评估性臂），不到 P6b（保真性臂）**。
// 本分支最初的写法是「从 `activating` 整体豁免」，那会连 P6b 与 `--force` 留痕一起关掉；develop
// 221b0de17 已裁定收窄到 P6 并落地，本文件按该裁定对齐（详见 A8 臂头注释）。
//
// 九臂，各自独立取假：
//   A1 正臂   —— achieved + criterion 嵌 `quay task check <非 done>` ⇒ 写 active **被接受**（statusLog 留痕）；
//   A2 负臂   —— 同一判据 draft→active ⇒ **被拒**，code = criterion-status-dependent-gate，盘上仍是 draft；
//   A3 负臂   —— achieved→active 但**改写 criterion**（仍嵌 task check）⇒ **被拒**，盘上仍是 achieved；
//   A4 负控制 —— 同一写入面 draft→active + 只读判据 ⇒ **被接受**（证明 A2 的红来自能力臂，⛔ 不是「激活恒被拒」）；
//   A5 值相等 —— achieved→active 且**显式重传逐字相同的** criterion/expect ⇒ 仍被接受（豁免按内容，
//                ⛔ 不是按「argv 里有没有这个参数」——后者会让一次幂等回传意外关掉豁免）；
//   A6 输入边界 —— achieved→active 只改写 `expect` ⇒ **被拒**（豁免窄到「两道闸的输入都没变」）；
//   A7 负臂   —— 遗留 achieved 记录**无 criterion** ⇒ 清退仍被拒（not-evaluated：它从未被准入过）；
//   A8 边界   —— 纯清退豁免 P6 但**照旧过 P6b**：vacuous 判官仍拒 / faithful 放行并落 fidelity，
//                且 draft→active 同判同拒（豁免没有扩到保真性臂，也没有顺带削弱准入面）；
//   B1 端到端 —— 真 goal 轮（`runGoalRound`）：achieved AC + 非 done 载体 + 上述判据 ⇒ flips 记
//                `to=active, ok:true` 且盘上读 active（AC-967 的那条路真的通了，⛔ 不是 store 单测的回声）。
//
// Run: node --test plugin/test/goal-store-declaim-activation-gate.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { createGoalStore } from "../../packages/quay/src/core/goal-store.ts";
import { runGoalRound, repoRoot } from "../test/helpers/goal-driver-harness.mjs";

const tmpDirs = [];
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

/** 一个临时 workspace 根：`goals/`（store 的数据根）+ `tasks/`（能力臂读 status 的载体）。 */
function mkRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "declaim-gate-"));
  tmpDirs.push(root);
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  return root;
}

/**
 * 一条**嵌了 `quay task check <非 done 任务>`** 的判据。`quay` 用 basename 形态（⛔ 不写
 * `node …/quay.ts`：那会让 artifact 轴额外报 uncertifiable，遮盖本文件要断言的那一条轴），
 * `--root` 给字面绝对路径 ⇒ 能力臂读的是**本夹具**的 tasks/，与宿主仓库无关。
 */
function taskCheckCriterion(root, taskId = "carrier-todo") {
  return `quay task check ${taskId} --json --root ${root}`;
}

/** 手写一条 AC 记录（已成/草稿是「写入前的状态」，⛔ 不用 store 自己造——闸不能是它自己的输入源）。 */
function seedAc(root, { id = "AC-002", status = "achieved", criterion, expect = "exits 0", goal = "GOAL-001" }) {
  const lines = [
    "---",
    `id: ${id}`,
    "title: t",
    `status: ${status}`,
    "kind: criterion",
    `goal: ${goal}`,
    "criterion: |",
    ...String(criterion).split("\n").map((l) => `  ${l}`),
    `expect: ${expect}`,
    "origin: test fixture",
    "---",
    "",
    "## body",
    "x",
    "",
  ];
  fs.writeFileSync(path.join(root, "goals", `${id}-t.md`), lines.join("\n"), "utf8");
}

function seedTask(root, { id = "carrier-todo", status = "todo", goalAc = "AC-002" } = {}) {
  const fm = ["---", `id: ${id}`, "title: t", `status: ${status}`];
  if (goalAc !== null) fm.push(`goal_ac: ${goalAc}`);
  fm.push("---", "", "body", "");
  fs.writeFileSync(path.join(root, "tasks", `${id}.md`), fm.join("\n"), "utf8");
}

const storeFor = (root) => createGoalStore(path.join(root, "goals"));

/** 盘上这条记录的 status（⛔ 不用 store.get 读：本条要断言的是「写入是否落盘」，不是内存视图）。 */
function diskStatus(root, id) {
  const raw = fs.readFileSync(path.join(root, "goals", `${id}-t.md`), "utf8");
  const m = /^status: (.*)$/m.exec(raw);
  assert.ok(m, `${id} 记录必须带 status`);
  return m[1];
}

function diskStatusLog(root, id) {
  const raw = fs.readFileSync(path.join(root, "goals", `${id}-t.md`), "utf8");
  return raw.includes("statusLog:") ? raw : "";
}

/** 断言一次写被**拒绝**，且拒绝原因是能力臂（⛔ 不是任何其他错误都能算通过）。 */
function assertRefusedByCapability(fn, id) {
  assert.throws(
    fn,
    (err) => {
      assert.match(String(err.message), new RegExp(`cannot activate ${id}: criterion-status-dependent-gate`), "拒绝必须来自能力臂的稳定 code");
      assert.match(String(err.message), /status-dependent-task-check: carrier-todo/, "拒绝必须枚举是哪条 task check 触发的（硬规则 3）");
      return true;
    },
    "该写必须被拒",
  );
}

// ── A1 正臂：纯状态清退被接受 ─────────────────────────────────────────────────────────────────

test("A1 正臂：achieved 的 AC 写回 active（criterion 嵌 `quay task check <非 done>`）被接受，statusLog 留痕", () => {
  const root = mkRoot();
  const criterion = taskCheckCriterion(root);
  seedAc(root, { criterion, status: "achieved" });
  seedTask(root, { status: "todo" });

  const store = storeFor(root);
  const vm = store.write("AC-002", { status: "active", actor: "goal-driver", reason: "AC-967: achieved without a done goal_ac carrier (carrier-todo:todo)" });

  assert.equal(vm.status, "active", "写必须被接受（返回值就是落盘后的视图）");
  assert.equal(diskStatus(root, "AC-002"), "active", "盘上读 active");
  const log = diskStatusLog(root, "AC-002");
  assert.match(log, /from: achieved/, "statusLog 必须记 from: achieved");
  assert.match(log, /to: active/, "statusLog 必须记 to: active");
  assert.match(log, /AC-967/, "reason 原样留痕（清退依据可回溯）");
});

// ── A2 负臂：draft→active 仍被拒 ────────────────────────────────────────────────────────────

test("A2 负臂：同一条判据 draft→active 仍被拒（code=criterion-status-dependent-gate），盘上仍是 draft", () => {
  const root = mkRoot();
  const criterion = taskCheckCriterion(root);
  seedAc(root, { criterion, status: "draft" });
  seedTask(root, { status: "todo" });

  const store = storeFor(root);
  assertRefusedByCapability(() => store.write("AC-002", { status: "active", actor: "t", reason: "arm A2" }), "AC-002");
  assert.equal(diskStatus(root, "AC-002"), "draft", "被拒的写不得留下任何改动");
});

// ── A3 负臂：改写了 criterion 的 reopen 仍被拒 ──────────────────────────────────────────────

test("A3 负臂：achieved→active 但改写了 criterion（仍嵌 task check）⇒ 被拒，盘上仍是 achieved", () => {
  const root = mkRoot();
  seedAc(root, { criterion: "true", status: "achieved" });
  seedTask(root, { status: "todo" });

  const store = storeFor(root);
  const rewritten = taskCheckCriterion(root);
  assertRefusedByCapability(
    () => store.write("AC-002", { status: "active", criterion: rewritten, actor: "t", reason: "arm A3" }),
    "AC-002",
  );
  assert.equal(diskStatus(root, "AC-002"), "achieved", "被拒的写不得留下任何改动");
  assert.equal(
    fs.readFileSync(path.join(root, "goals", "AC-002-t.md"), "utf8").includes("criterion: |\n  true"),
    true,
    "criterion 保持原值（⛔ 改写被静默落盘）",
  );
});

// ── A4 负控制：激活本身没有被一律拒绝 ───────────────────────────────────────────────────────

test("A4 负控制：同一写入面 draft→active + 只读判据 ⇒ 被接受（A2 的红来自能力臂，⛔ 不是激活恒被拒）", () => {
  const root = mkRoot();
  seedAc(root, { criterion: "true", status: "draft" });
  seedTask(root, { status: "todo" });

  const store = storeFor(root);
  const vm = store.write("AC-002", { status: "active", actor: "t", reason: "arm A4" });
  assert.equal(vm.status, "active", "只读判据的激活必须照常被接受");
  assert.equal(diskStatus(root, "AC-002"), "active");
});

// ── A5 值相等：豁免按内容，不按 argv 是否出现 ───────────────────────────────────────────────

test("A5 值相等：显式重传逐字相同的 criterion/expect 的清退仍被接受（豁免按内容，不按参数是否存在）", () => {
  const root = mkRoot();
  const criterion = taskCheckCriterion(root);
  seedAc(root, { criterion, status: "achieved", expect: "exits 0" });
  seedTask(root, { status: "todo" });

  const store = storeFor(root);
  // 取**解析后的存量值**（YAML block scalar 会带尾换行：`get()` 读到的就是 write() 里 `priorCriterion`
  // 的同一份值）。⛔ 不拿本文件的原始字符串冒充——那测的是「序列化是否逐字节幂等」，不是本臂要问的问题。
  const stored = store.get("AC-002");
  const vm = store.write("AC-002", {
    status: "active",
    criterion: stored.criterion,
    expect: stored.expect,
    actor: "goal-driver",
    reason: "arm A5",
  });
  assert.equal(vm.status, "active", "逐字相同的回传不是「新准入」");
  assert.equal(diskStatus(root, "AC-002"), "active");
});

// ── A6 输入边界：expect 也是这两道闸的输入 ──────────────────────────────────────────────────

test("A6 输入边界：清退只改写 expect ⇒ 仍被拒（豁免窄到「两道闸的输入一个都没变」）", () => {
  const root = mkRoot();
  const criterion = taskCheckCriterion(root);
  seedAc(root, { criterion, status: "achieved", expect: "exits 0" });
  seedTask(root, { status: "todo" });

  const store = storeFor(root);
  assertRefusedByCapability(
    () => store.write("AC-002", { status: "active", expect: "exits 0 and prints ok", actor: "t", reason: "arm A6" }),
    "AC-002",
  );
  assert.equal(diskStatus(root, "AC-002"), "achieved");
});

// ── A7 负臂：无 criterion 的遗留 achieved 记录不是纯状态清退 ────────────────────────────────

test("A7 负臂：遗留 achieved 记录无 criterion 字段 ⇒ 清退仍被拒（not-evaluated），盘上仍是 achieved", () => {
  const root = mkRoot();
  // 手写一条**没有 criterion** 的遗留记录（这是该形态唯一能存在的方式：写入面不会造出它）。
  fs.writeFileSync(
    path.join(root, "goals", "AC-002-t.md"),
    ["---", "id: AC-002", "title: t", "status: achieved", "kind: criterion", "goal: GOAL-001", "origin: test fixture", "---", "", "## body", "x", ""].join("\n"),
    "utf8",
  );
  seedTask(root, { status: "todo" });

  const store = storeFor(root);
  assert.throws(
    () => store.write("AC-002", { status: "active", actor: "goal-driver", reason: "arm A7" }),
    (err) => {
      assert.match(String(err.message), /cannot activate AC-002: criterion not-evaluated \(no criterion defined\)/);
      return true;
    },
    "空 criterion 的记录不得因「纯状态清退」豁免而被重新武装进热循环",
  );
  assert.equal(diskStatus(root, "AC-002"), "achieved", "被拒的写不得留下任何改动");
});

// ── A8 负控制：豁免的边界 = P6（能力臂），⛔ 不到 P6b（保真性臂） ───────────────────────────
//
// 本臂的判据在语义合并时改过一次，理由要留在这里（硬规则 8：同一编号不复用，但同一臂的
// 判据可以随已落地的裁定收窄——必须写明是谁裁的）：
//   develop 221b0de17（2026-12-11T16:55+0800，晚于本任务分支的 11d91d5e8）明确裁定
//   「pure retreat skips ONLY the P6 capability block, not the fidelity gate」，理由是整体豁免
//   activating 会连带关掉 P6b 与 --force 留痕，三条既有保真性闸臂（⑦/⑦b/⑨）变红。
//   ⇒ 本任务分支原先「连 P6b 一起豁免」的写法是对该裁定的反转，语义合并时以 develop 为准。
// 于是本臂要守的**不是**「不咨询判官」，而是「豁免的边界就在 P6」：
//   · 纯清退 + vacuous 判官 ⇒ 仍被 P6b 拒（豁免没有扩到保真性臂）；
//   · 纯清退 + faithful 判官 ⇒ 放行且 fidelity 落记录（P6b 真的跑过，⛔ 不是字段缺失）；
//   · 负控制：draft→active 同判同拒（P6b 不是 retreat-only，收窄没有顺带削弱准入面）。

test("A8 边界：纯状态清退豁免 P6（能力臂）但照旧过 P6b（保真性臂）——vacuous 仍拒 / faithful 放行并落 fidelity", () => {
  const vacuous = (() => {
    const root = mkRoot();
    seedAc(root, { criterion: taskCheckCriterion(root), status: "achieved" });
    seedTask(root, { status: "todo" });
    let judgeCalls = 0;
    const store = createGoalStore(path.join(root, "goals"), {
      fidelityJudge: () => {
        judgeCalls += 1;
        return { stdout: '{"verdict":"vacuous"}', exitCode: 0 };
      },
    });
    assert.throws(
      () => store.write("AC-002", { status: "active", actor: "goal-driver", reason: "AC-967 carrier retreat" }),
      (err) => {
        assert.match(String(err.message), /cannot activate AC-002/);
        return true;
      },
      "纯清退仍须过 P6b：vacuous 判官拒它（豁免若扩到 P6b，这条会变绿 ⇒ 判据能取假）",
    );
    assert.equal(judgeCalls, 1, "P6b 被咨询了一次（直接量：判官调用计数）");
    assert.equal(diskStatus(root, "AC-002"), "achieved", "被拒的清退不得留下任何改动");
  })();

  const faithful = (() => {
    const root = mkRoot();
    seedAc(root, { criterion: taskCheckCriterion(root), status: "achieved" });
    seedTask(root, { status: "todo" });
    let judgeCalls = 0;
    const store = createGoalStore(path.join(root, "goals"), {
      fidelityJudge: () => {
        judgeCalls += 1;
        return { stdout: '{"verdict":"faithful"}', exitCode: 0 };
      },
    });
    const vm = store.write("AC-002", { status: "active", actor: "goal-driver", reason: "AC-967 carrier retreat" });
    assert.equal(vm.status, "active", "P6 豁免 ⇒ 能力臂不再拒这条清退（这是 A1 的同一路径，此处重述其边界）");
    assert.equal(judgeCalls, 1, "P6b 跑过（⛔ 不是「没人问过」）");
    assert.equal(vm.fidelity?.verdict, "faithful", "P6b 的判定落记录（⛔ 字段缺失不算通过）");
    assert.equal(diskStatus(root, "AC-002"), "active");
  })();

  const draftNegative = (() => {
    const root = mkRoot();
    seedAc(root, { criterion: taskCheckCriterion(root), status: "draft" });
    seedTask(root, { status: "todo" });
    const store = createGoalStore(path.join(root, "goals"), {
      fidelityJudge: () => ({ stdout: '{"verdict":"vacuous"}', exitCode: 0 }),
    });
    assert.throws(
      () => store.write("AC-002", { status: "active" }),
      (err) => {
        assert.match(String(err.message), /cannot activate AC-002/);
        return true;
      },
      "负控制：draft→active 同样过 P6b——收窄没有把准入面一起削弱",
    );
    assert.equal(diskStatus(root, "AC-002"), "draft");
  })();

  void vacuous; void faithful; void draftNegative;
});

// ── B1 端到端：AC-967 的清退路径真的通了 ────────────────────────────────────────────────────

test("B1 端到端（真 goal 轮）：achieved AC + 非 done 载体 ⇒ flips 记 to=active ok:true，盘上读 active", async () => {
  const root = mkRoot();
  const criterion = taskCheckCriterion(root);
  // GOAL 记录由本臂手写（runGoalRound 只读它，不改它）。
  fs.writeFileSync(
    path.join(root, "goals", "GOAL-001-t.md"),
    ["---", "id: GOAL-001", "title: t", "status: active", "kind: goal", "origin: test fixture", "---", "", "## body", "x", ""].join("\n"),
    "utf8",
  );
  seedAc(root, { criterion, status: "achieved" });
  seedTask(root, { id: "carrier-todo", status: "todo", goalAc: "AC-002" });

  const { fact } = await runGoalRound(root, {
    scriptRoot: repoRoot,
    gapWorkerCmd: "true",
    resourceGateArgv: ["true"],
    spawnCap: 0,
    readyPoolCmd: ["true"],
  });
  const value = fact?.value ?? {};
  assert.ok(Array.isArray(value.flips), "轮记录必须带 flips 数组（缺键即判假，硬规则 3b）");
  const flip = value.flips.find((f) => f.id === "AC-002" && f.to === "active");
  assert.ok(flip, "driver 必须发起一次 AC-002→active 的清退（AC-967 的载体闸）");
  assert.equal(flip.ok, true, `清退写必须成功（实际：${flip.reason}）——被能力臂拒绝就是本缺陷本身`);
  assert.equal(diskStatus(root, "AC-002"), "active", "盘上读 active（⛔ 不是只在 flips 里说成功）");
  const carrier = (value.acCarriers ?? []).find((c) => c.id === "AC-002");
  if (carrier) assert.equal(carrier.state, "not-done", "载体读数仍是 not-done（清退的依据可回溯）");
});
