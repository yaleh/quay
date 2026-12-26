// @test-group serial
// plugin/test/goal-driver.test.mjs — tasks/gap-goal-criteria-parallel-admission-stop-safety 的判据。
//
// 回答的问题：**判据的「准入」与「停机」是不是一条被测过的生产契约。**
//
// 缺陷形态（立案时的三条，全部是「两条路径各自自洽、合起来错」）：
//   ① 池由**全部** AC 建成，pre-merge 排除只发生在池**外**的消费循环里 ⇒ `take(i + width)` 会把后面
//      几条被排除的判据**先发起来**（一条永远没人消费的 gate：花了 20s、写了台账、读数是 0 条）。
//   ② 停机时消费方只 `take` 到一半就 `continue`/`break`，**已经发起**的那几条没人挂 handler ⇒ 一条
//      迟到的 rejection 升级成进程级 `unhandledRejection`（anchor 的 crash 兜底会把整个进程打掉）。
//   ③ 生产 pass 1 与受控对照（A/B 两臂）各写一份「哪些 AC 参与评估」的谓词 ⇒ 一旦漂移，「两臂测到的
//      判据集」就不再是「生产真会跑的判据集」，而两臂各自都自洽（读数上不可见）。
//
// 判据的形态（缺一条就只是回声）：
//   · AC1 正臂：排除之后**后面那条合格的判据回填**那个槽（回填仍在准入内，⛔ 不是「池变窄了」）。
//   · AC2 排除臂：被排除的条目在**首 / 中 / 尾**三个位置都不启动任何 gate（三个位置都跑，⛔ 不是抽一个）。
//   · AC3 停机臂：多条在飞 + 一条**迟到拒绝** ⇒ 拒绝被观测并记进轨迹（静默丢弃 ⇒ 本文件变红）。
//   · AC4 同源臂：生产轮与 A/B 两臂的选择/回填来自**同一份实现**，同一夹具上有序 id 逐字相同。
//   · AC5 载体臂：机器可读轨迹五列齐全，两条不变量由五列**重算**（⛔ 不是一句声明）。
//
// ⛔ 夹具私有（本文件自建；共享 harness 不在本任务的 ## Touches 里）——同 goal-driver-s10 自带
// `mkLaggingRootFixture` 的先例。
//
// Run: node --test plugin/test/goal-driver.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

import {
  CRITERION_ADMISSION_TRACE_SCHEMA,
  createOrderedGatePool,
  criterionAdmissionInvariants,
  goalRoundCriteriaOf,
  NOT_GATED_CRITERION_STATUSES,
  runGoalCriteriaParallelAb,
  runGoalRound,
  selectCriterionSet,
  stopAware,
  STOPPED,
} from "../scripts/goal-driver.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const GOAL = "GOAL-950";
const BRANCH = `goal/${GOAL}`;
const AC = (i) => `AC-95${i}`;
const _created = [];

after(() => {
  for (const root of _created) fs.rmSync(root, { recursive: true, force: true });
});

// ── 夹具 ─────────────────────────────────────────────────────────────────────────────────────

/** 真 git 运行器（身份走**子进程 env**，⛔ 不写 repo config）。非零退出即抛。 */
function gitRunner(root) {
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: "fixture",
    GIT_AUTHOR_EMAIL: "fixture@example.invalid",
    GIT_COMMITTER_NAME: "fixture",
    GIT_COMMITTER_EMAIL: "fixture@example.invalid",
  };
  return (args) => {
    const r = spawnSync("git", ["-C", root, ...args], { encoding: "utf8", env });
    if (r.error) throw new Error(`git ${args.join(" ")}: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`git ${args.join(" ")} exit ${r.status}: ${String(r.stderr || "").trim().slice(0, 300)}`);
    return String(r.stdout ?? "").trim();
  };
}

/** 一条 GOAL/AC 记录（frontmatter 形状与 goal-store 读回的一致）。 */
function goalRecord({ id, status, branch }) {
  return { id, title: `${id} fixture`, status, kind: "goal", ...(branch !== undefined ? { branch } : {}) };
}

function acRecord({ id, goal, status = "active", phase, criterion }) {
  return {
    id,
    title: `${id} fixture`,
    status,
    kind: "criterion",
    goal,
    criterion: criterion ?? `test -f ${id}.txt`,
    ...(phase !== undefined ? { phase } : {}),
  };
}

/**
 * 真 git 仓库夹具根：`goal/<GOAL>` 存在 ⇒ 该 goal 是 **branch-mode** ⇒ 其 `phase: post-merge` 的 AC
 * 进入 pre-merge 排除集（`preMergePhaseExcludedAcIds`）。⛔ 排除**不是**夹具直接塞进一个集合里的——
 * 它由生产的同一段代码从「分支存在 + 相位声明」推出，否则本文件测的只是自己的假设。
 *
 * `loop.worktree_root` 显式落在临时目录：判据 worktree 绝不写进 `/tmp/quay-worktrees`（共享约定目录）。
 */
function mkFixture({ acCount = 4, postMerge = [], statuses = {} } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-admission-"));
  const ns = fs.mkdtempSync(path.join(os.tmpdir(), "goal-admission-ns-"));
  _created.push(tmp);
  _created.push(ns);
  fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
  fs.mkdirSync(path.join(tmp, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(tmp, ".gitignore"), ".quay/\n", "utf8");
  fs.writeFileSync(path.join(tmp, ".quay", "config.yml"), `loop:\n  worktree_root: ${ns}\n`, "utf8");
  const git = gitRunner(tmp);
  git(["init", "-b", "main"]);
  fs.writeFileSync(path.join(tmp, "README.md"), "fixture\n", "utf8");
  git(["add", "-A"]);
  git(["commit", "-m", "base"]);
  git(["branch", "develop"]);
  git(["branch", BRANCH]);
  const records = [
    goalRecord({ id: GOAL, status: "active", branch: true }),
    ...Array.from({ length: acCount }, (_, k) => acRecord({
      id: AC(k + 1),
      goal: GOAL,
      // 1-based 位置：`postMerge: [2]` ⇒ 第 2 条 AC（AC-952）是 post-merge；
      // `statuses: {3: "superseded"}` ⇒ 第 3 条 AC（AC-953）已退役。
      ...(statuses[k + 1] !== undefined ? { status: statuses[k + 1] } : {}),
      phase: postMerge.includes(k + 1) ? "post-merge" : "pre-merge",
    })),
  ];
  return { tmp, ns, git, records };
}

/** 一轮的测试缝：⛔ 每个可能 spawn LLM / 全池的出口都堵死（空数组 / `true` ⇒ 无进程、判 not-evaluated）。 */
function roundOpts(extra = {}) {
  return {
    scriptRoot: REPO_ROOT,
    gapWorkerCmd: "true",
    resourceGateArgv: ["true"],
    spawnCap: 0,
    readyPoolCmd: ["true"],
    sufficiencyCmd: [],
    objectiveCmd: [],
    sufficiencyFollowupCmd: "true",
    ciRunsCollect: false,
    ...extra,
  };
}

/** 受控 gate：**永不 reject**，只按 id 记一条 fail（本文件测的是准入/停机，⛔ 不是判据语义）。 */
function recordingGate(calls) {
  return async (_scriptRoot, id) => {
    calls.push(id);
    return { verdict: "fail", reason: "fixture: controlled gate", cause: null };
  };
}

const tick = (ms = 5) => new Promise((r) => setTimeout(r, ms));

// ── AC1 正臂：排除之后，后面那条合格的判据回填槽位 ────────────────────────────────────────────────

test("AC1: an eligible later criterion FILLS the slot an excluded one vacated (backfill stays admitted)", async () => {
  const { records } = mkFixture({ acCount: 4, postMerge: [2] }); // AC-952 被排除
  const goal = records[0];
  const excluded = new Set([AC(2)]);
  const selection = selectCriterionSet(records, [goal], excluded);

  assert.deepEqual(selection.selected.map((e) => e.id), [AC(1), AC(3), AC(4)], "准入序 = 原序减排除（⛔ 不是截断）");
  assert.deepEqual(selection.excluded.map((e) => e.id), [AC(2)], "被排除的那条单独成列（⛔ 不静默消失）");
  assert.deepEqual(selection.ordered.map((e) => e.id), [AC(1), AC(2), AC(3), AC(4)], "ordered 保留原顺序（生产读数的顺序源）");

  // 池只看准入子集：宽度 2 ⇒ take(0) 同时发起前两条**准入**判据 = AC-951 与 AC-953（AC-952 不占槽）。
  const started = [];
  const settled = [];
  const pool = createOrderedGatePool(selection.selected, 2, async (entry) => {
    await tick(1);
    return entry.id;
  }, { onStart: (e) => started.push(e.id), onSettled: (s) => settled.push(s) });
  assert.ok(pool.take(0), "take(0) 必须有 promise（没有停机要求）");
  assert.deepEqual(started, [AC(1), AC(3)], "AC-953 回填了 AC-952 让出的那个槽（正臂：回填仍被准入）");
  assert.ok(!started.includes(AC(2)), "被排除的判据从未发起（回填⛔不是「池变窄了」）");

  const drained = await pool.drain();
  assert.deepEqual(drained.map((s) => s.item.id), started, "drain 之后 started 与 settled 一一对应");
  assert.equal(settled.length, started.length);
  assert.deepEqual(
    criterionAdmissionInvariants({ started, excluded: [AC(2)], settled, drain: { completed: true } }),
    { premerge_excluded_never_starts: true, started_outcomes_are_observed: true },
  );
});

// ── AC2 排除臂：首 / 中 / 尾三个位置都零启动 ──────────────────────────────────────────────────────

for (const [label, position] of [["first", 1], ["middle", 2], ["last", 4]]) {
  test(`AC2: a pre-merge exclusion at the ${label} position starts ZERO gates (production path, width 2)`, async () => {
    const { tmp, records } = mkFixture({ acCount: 4, postMerge: [position] });
    const excludedId = AC(position);
    const admittedIds = records.filter((r) => r.kind === "criterion" && r.id !== excludedId).map((r) => r.id);
    const gateCalls = [];

    const { fact } = await runGoalRound(tmp, roundOpts({
      // 生产路径：真 goal-driver pass 1（池 + 消费循环），只把**传输层**换成受控 gate。
      listGoalRecordsFn: async () => records,
      gateCriterionFn: recordingGate(gateCalls),
      criteriaConcurrency: 2,
    }));

    const trace = fact.value.criteriaAdmission;
    assert.deepEqual(trace.excluded, [excludedId], `位置 ${position}：排除集恰为该条`);
    assert.deepEqual(trace.selected, admittedIds, `位置 ${position}：准入序 = 原序减排除`);
    // 断言的对象是【真发起过的 id】 vs【排除集】，⛔ 不是「实现说它没启动」。
    assert.deepEqual(trace.started, admittedIds, `位置 ${position}：发起集逐字等于准入集`);
    assert.ok(!trace.started.includes(excludedId), `位置 ${position}：被排除的条目零启动`);
    assert.ok(!gateCalls.includes(excludedId), `位置 ${position}：受控 gate 也没收到它（第二处独立读数）`);
    // 被排除的那条仍**有读数**（not-evaluated / pre-merge-phase），⛔ 不是被静默丢掉。
    const reading = fact.value.criteria.find((c) => c.id === excludedId);
    assert.deepEqual(
      { verdict: reading?.verdict, reason: reading?.reason },
      { verdict: "not-evaluated", reason: "pre-merge-phase" },
      `位置 ${position}：排除的读数形态`,
    );
    assert.equal(trace.invariants.premerge_excluded_never_starts, true);
    assert.equal(trace.invariants.started_outcomes_are_observed, true);
  });
}

// ── AC3 停机臂：多条在飞 + 一条迟到拒绝 ────────────────────────────────────────────────────────────

test("AC3: abort with several gates in flight observes every started promise, including a LATER rejection", async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  try {
    const ctrl = new AbortController();
    const started = [];
    const settled = [];
    const gates = new Map();
    const items = [AC(1), AC(2), AC(3)];
    const pool = createOrderedGatePool(items, 3, (item) => new Promise((resolve, reject) => {
      gates.set(item, { resolve, reject });
    }), {
      shouldStart: () => !ctrl.signal.aborted,
      onStart: (i) => started.push(i),
      onSettled: (s) => settled.push(s),
    });

    const first = pool.take(0); // 宽度 3 ⇒ 三条同时在飞
    assert.deepEqual(started, [AC(1), AC(2), AC(3)], "三条同时在飞（多飞是这条判据的前提）");
    ctrl.abort();
    assert.equal(await stopAware(first, ctrl.signal), STOPPED, "停机 ⇒ 消费方不再等（stopAware 的契约）");

    // 迟到的结局：一条拒绝 + 两条兑现。旧实现里这条拒绝**没有任何 handler** ⇒ 进程级 unhandledRejection。
    gates.get(AC(2)).reject(new Error("late gate failure"));
    gates.get(AC(1)).resolve({ verdict: "pass" });
    gates.get(AC(3)).resolve({ verdict: "pass" });
    await pool.drain();
    await tick(20); // 让 unhandledRejection 的派发窗口过去

    assert.deepEqual(settled.map((s) => s.item).sort(), [...items].sort(), "每条已发起的都观测到终态（含拒绝）");
    // ⚠️ 观测顺序是**结算**顺序（迟到的那条先结算），⛔ 不是发起顺序——按 id 取终态再断言。
    const outcomeOf = new Map(settled.map((s) => [s.item, s.outcome]));
    assert.deepEqual(
      items.map((id) => outcomeOf.get(id)),
      ["fulfilled", "rejected", "fulfilled"],
      "拒绝有自己的终态取值（⛔ 不折成 fulfilled/静默丢弃）",
    );
    assert.equal(settled.find((s) => s.item === AC(2)).reason, "late gate failure", "拒因原样保留");
    assert.deepEqual(unhandled, [], `迟到的拒绝⛔不得升级成进程级 unhandledRejection（实测 ${unhandled.length} 条）`);
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

test("AC3: the ROUND settles after stop and still records the late rejection (production path)", async () => {
  const unhandled = [];
  const onUnhandled = (e) => unhandled.push(e);
  process.on("unhandledRejection", onUnhandled);
  try {
    const ctrl = new AbortController();
    const { tmp, records } = mkFixture({ acCount: 4, postMerge: [] });
    const gateCalls = [];
    // 第 2 条判据一进入就停机 ⇒ 池里已经有 2 条在飞（take(0) 的 width=3 预取）。
    const gateCriterionFn = async (_sr, id) => {
      gateCalls.push(id);
      if (gateCalls.length === 2) ctrl.abort();
      await tick(30);
      if (id === AC(2)) throw new Error("late gate failure");
      return { verdict: "fail", reason: "fixture: controlled gate", cause: null };
    };

    const { fact } = await runGoalRound(tmp, roundOpts({
      listGoalRecordsFn: async () => records,
      gateCriterionFn,
      criteriaConcurrency: 3,
      signal: ctrl.signal,
    }));

    const trace = fact.value.criteriaAdmission;
    assert.ok(trace.started.length >= 2, `停机时有多条在飞（实测 ${trace.started.length}）`);
    assert.equal(trace.abort.requested, true, "停机读数必须可读（⛔ 不与「没收到停机要求」同形）");
    assert.ok(trace.abort.at, "停机时刻必须留痕");

    // 轮**已经**返回（停机不再等）；迟到的终态继续记进活列表 ⇒ 稍后每一条都已观测。
    await tick(60);
    const settledIds = trace.settled.map((s) => s.id);
    assert.deepEqual([...settledIds].sort(), [...trace.started].sort(), "started 的每一条都观测到终态（含拒绝）");
    const rejected = trace.settled.filter((s) => s.outcome === "rejected");
    assert.equal(rejected.length, 1, "迟到的那条拒绝被记下（静默丢弃 ⇒ 这里 0 条 ⇒ 本判据变红）");
    assert.equal(rejected[0].id, AC(2));
    assert.equal(rejected[0].reason, "late gate failure");
    assert.deepEqual(unhandled, [], "轮退出后不得留下未观测的拒绝");
  } finally {
    process.off("unhandledRejection", onUnhandled);
  }
});

// ── AC4 同源臂：生产轮与 A/B 两臂的选择/回填逐字相同 ──────────────────────────────────────────────

test("AC4: production round and the A/B arms select the SAME ordered ids on an exclusion+backfill fixture", async () => {
  const { tmp, records } = mkFixture({ acCount: 5, postMerge: [2, 4] }); // 排除 + 回填候选并存
  const expectedSelected = [AC(1), AC(3), AC(5)];
  const expectedExcluded = [AC(2), AC(4)];

  const roundGateCalls = [];
  const { fact } = await runGoalRound(tmp, roundOpts({
    listGoalRecordsFn: async () => records,
    gateCriterionFn: recordingGate(roundGateCalls),
    criteriaConcurrency: 2,
  }));
  const trace = fact.value.criteriaAdmission;

  const abGateCalls = [];
  const ab = await runGoalCriteriaParallelAb(tmp, {
    scriptRoot: REPO_ROOT,
    dataRoot: tmp,
    widths: [1, 2],
    carrierPath: path.join(tmp, ".quay", "goal-criteria-parallel-ab.json"),
    sampleIntervalMs: 5,
    listGoalRecordsFn: async () => records,
    gateCriterionFn: recordingGate(abGateCalls),
  });

  assert.deepEqual(trace.selected, expectedSelected, "生产：准入序（排除先于准入）");
  assert.deepEqual(trace.excluded, expectedExcluded, "生产：排除集");
  assert.deepEqual(ab.carrier.criteria_set, expectedSelected, "A/B：判据集（同一份选择源 ⇒ 同一序）");
  assert.deepEqual(ab.carrier.criteria_set, trace.selected, "两条路径的有序 id 逐字相同（同源的可核形态）");
  // 负控制：排除条目在两条路径上都**没有**被发起过。
  for (const id of expectedExcluded) {
    assert.ok(!trace.started.includes(id), `生产⛔不得发起 ${id}`);
    assert.ok(!roundGateCalls.includes(id), `生产 gate 调用⛔不得收到 ${id}`);
    assert.ok(!abGateCalls.includes(id), `A/B gate 调用⛔不得收到 ${id}`);
  }

  // 同源的**结构**半边：两个调用点都指向同一个选择函数（⛔ 两份实现各自自洽正是本缺陷的形态）。
  const src = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "goal-driver.ts"), "utf8");
  const abSrc = src.slice(src.indexOf("export async function runGoalCriteriaParallelAb"), src.indexOf("export interface GoalRoundOptions"));
  const roundSrc = src.slice(src.indexOf("export async function runGoalRound"));
  assert.ok(abSrc.includes("selectCriterionSet("), "A/B 臂必须调 selectCriterionSet（选择/回填的唯一实现）");
  assert.ok(roundSrc.includes("selectCriterionSet("), "生产 pass 1 必须调同一个 selectCriterionSet");
});

// ── AC5 载体臂：机器可读轨迹五列齐全 + 两条不变量由五列重算 ────────────────────────────────────────

test("AC5: the trace records selected/excluded/started/settled/abort+drain, and both invariants recompute true", async () => {
  const { tmp, records } = mkFixture({ acCount: 4, postMerge: [3] });
  const { fact } = await runGoalRound(tmp, roundOpts({
    listGoalRecordsFn: async () => records,
    gateCriterionFn: recordingGate([]),
    criteriaConcurrency: 2,
  }));
  const trace = fact.value.criteriaAdmission;

  // ① 五列齐全（⛔ 缺列即判假——硬规则 3b）。
  assert.equal(trace.schema, CRITERION_ADMISSION_TRACE_SCHEMA);
  for (const key of ["selected", "excluded", "started", "settled"]) {
    assert.ok(Array.isArray(trace[key]), `${key} 必须是数组`);
  }
  assert.deepEqual(Object.keys(trace.abort).sort(), ["at", "requested"]);
  assert.deepEqual(Object.keys(trace.drain).sort(), ["completed", "pending", "settled", "started"]);
  assert.deepEqual(Object.keys(trace.invariants).sort(), ["premerge_excluded_never_starts", "started_outcomes_are_observed"]);

  // ② 两条不变量由五列**重算**：⛔ 不是读一个实现自己写下的 true。
  const excluded = new Set(trace.excluded);
  for (const id of trace.started) {
    assert.ok(!excluded.has(id), `被排除的 ${id} 不得出现在 started 里`);
  }
  assert.deepEqual(
    trace.settled.map((s) => s.id).sort(),
    [...trace.started].sort(),
    "started 的每一条都恰有一个已观测的终态",
  );
  assert.deepEqual(criterionAdmissionInvariants(trace), trace.invariants, "重算结果必须与字段一致");
  assert.equal(trace.drain.completed, true, "非停机路径 ⇒ 排空完成");
  assert.deepEqual(trace.drain.pending, [], "排空完成后没有在飞条目");
  assert.equal(trace.abort.requested, false, "没收到停机要求（⛔ 与「收到但没截断」同形）");

  // ③ 机器可读的**证据载体**：落盘后 JSON 往返仍是同一份五列（⛔ 不是只活在内存里的对象）。
  const tracePath = path.join(tmp, ".quay", "criteria-admission-trace.json");
  fs.writeFileSync(tracePath, `${JSON.stringify(trace, null, 2)}\n`, "utf8");
  const reread = JSON.parse(fs.readFileSync(tracePath, "utf8"));
  assert.equal(reread.schema, CRITERION_ADMISSION_TRACE_SCHEMA);
  assert.deepEqual(reread.excluded, [AC(3)]);
  assert.deepEqual(reread.started, [AC(1), AC(2), AC(4)]);
  assert.equal(reread.invariants.premerge_excluded_never_starts, true);
  assert.equal(reread.invariants.started_outcomes_are_observed, true);
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// gate POPULATION excludes retired criteria (gap-goal-supersede-mirror-and-gate-population AC2)
//
// THE DEFECT. `selectCriterionSet` filtered by PHASE only (pre-merge) and never by status, so a
// criterion whose record said `superseded` kept being gated every round. Measured on the production
// ledger: AC-1057 collected 3 gate events AFTER its supersede write. A retired criterion's truth
// value has no meaning — re-evaluating it is pure noise, and a red verdict on it can file a gap
// against a guarantee nobody holds any more.
//
// WHAT IS PINNED (three independent readings, ⛔ no single one of them is the verdict):
//   1. the SELECTION itself — `selected` drops the retired ids into their OWN column `notGated`
//      (⛔ never into `excluded`, whose meaning is "not evaluated this round because of its phase");
//   2. TWO production-path rounds — the controlled gate receives zero retired ids and still receives
//      active/achieved ones (the negative control against "everything was turned off");
//   3. the WATCHDOG population (`goalRoundCriteriaOf`) — the derived bound must count the same
//      population, or it budgets for criteria that can never run.
// ══════════════════════════════════════════════════════════════════════════════════════════════════

test("AC2 population: selectCriterionSet drops superseded/retired into `notGated`, keeps active/achieved/draft", () => {
  const { records } = mkFixture({ acCount: 5, statuses: { 2: "achieved", 3: "superseded", 4: "retired" } });
  const goal = records[0];
  const selection = selectCriterionSet(records, [goal]);

  assert.deepEqual(selection.selected.map((e) => e.id), [AC(1), AC(2), AC(5)],
    "人口 = active/achieved/draft（AC-951 active、AC-952 achieved、AC-955 draft）");
  assert.deepEqual(selection.notGated.map((e) => e.id), [AC(3), AC(4)],
    "已作废的两条单独成列（⛔ 不静默消失，也 ⛔ 不冒充相位排除）");
  assert.deepEqual(selection.excluded.map((e) => e.id), [],
    "相位排除集为空：作废 ⛔ 不是「本轮不评估」");
  assert.deepEqual(selection.ordered.map((e) => e.id), [AC(1), AC(2), AC(5)],
    "ordered（生产读数的顺序源）也不含作废条目");
  assert.deepEqual([...NOT_GATED_CRITERION_STATUSES].sort(), ["retired", "superseded"],
    "人口排除集合就是这两个取值（draft ⛔ 不在其中——它仍被 gate）");
});

test("AC2 population: TWO production rounds start zero gates for retired criteria and still start the live ones", async () => {
  const { tmp, records } = mkFixture({ acCount: 5, statuses: { 2: "achieved", 3: "superseded", 4: "retired" } });
  const live = [AC(1), AC(2), AC(5)].sort();
  const dead = [AC(3), AC(4)];
  const gateCalls = [];
  const perRound = [];

  for (let round = 1; round <= 2; round++) {
    gateCalls.length = 0;
    const { fact } = await runGoalRound(tmp, roundOpts({
      listGoalRecordsFn: async () => records,
      gateCriterionFn: recordingGate(gateCalls),
      criteriaConcurrency: 2,
    }));
    // 每一轮都独立记：⛔ 不把两轮并成一个集合，否则「第二轮还在 gate」会被第一轮的读数掩盖。
    perRound.push({
      round,
      started: [...fact.value.criteriaAdmission.started].sort(),
      gateCalls: [...gateCalls].sort(),
      retiredReadings: fact.value.criteria.filter((c) => dead.includes(c.id)),
    });
  }

  for (const r of perRound) {
    assert.deepEqual(r.started, live, `第 ${r.round} 轮：发起集 = 人口内的三条`);
    assert.deepEqual(r.gateCalls, live, `第 ${r.round} 轮：受控 gate 只收到人口内的三条（第二处独立读数）`);
    for (const id of dead) {
      assert.ok(!r.gateCalls.includes(id), `第 ${r.round} 轮：${id} 零启动（已作废）`);
    }
    assert.deepEqual(r.retiredReadings, [],
      `第 ${r.round} 轮：作废条目连读数都没有（它们不在人口里，⛔ 不是「跑了但空」）`);
  }
  const eventCount = (id) => perRound.reduce((n, r) => n + r.gateCalls.filter((c) => c === id).length, 0);
  assert.deepEqual(dead.map(eventCount), [0, 0], "两轮合计：作废判据的事件数 = 0 / 0");
  assert.deepEqual(live.map(eventCount), [2, 2, 2], "负控：活的判据两轮各一次（人口没有整体变窄）");
});

test("AC2 population: the derived watchdog population counts the SAME set (no budget for dead criteria)", () => {
  const { tmp, records } = mkFixture({ acCount: 5, statuses: { 3: "superseded", 4: "retired" } });
  const roundIds = goalRoundCriteriaOf(tmp, records, () => true).map((r) => String(r.id));
  assert.deepEqual(roundIds.sort(), [AC(1), AC(2), AC(5)], "派生看门狗与 pass 1 同一个口径（作废的不计预算）");
});
