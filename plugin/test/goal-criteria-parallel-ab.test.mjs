// plugin/test/goal-criteria-parallel-ab.test.mjs — GOAL-921 / AC-998 的判据（受控对照的机器面）。
//
// WHAT THIS PINS（一句话）：goal 判据并行**只在**「同判据集、N=4 相位时长严格更短、超时条数不增」
// 三条同时成立时才算 `adopt`；`adopt`/`reject`/`not-evaluated` 三态互不同形；且并行**不会**把一条
// verdict 张冠李戴到别的 AC 上（顺序与归属由结构保证）。
//
// WHY 这条判据存在（缺陷形态）：pass 1 的判据是逐条 `await gateCriterion(...)`，相位时长占环周期约
// 七成。并行「看起来」更快，但它同时改变每条判据的超时分布与主机负载画像 ⇒ 若只凭「看起来更快」就
// 启用，代价是**把超时变成静默**：一条被并行压到超时的判据落 `not-evaluated`，而 `not-evaluated` 与
// 「判据为假」在读法上必须分开（硬规则 3b）——`timeout_count` 就是那条分界线。
//
// 判据的四条臂（缺一条就只是回声）：
//   ① 正臂（adopt 成立）：相位严格更短 **且** 超时不增 ⇒ `adopt`，`reason` 为 null。
//   ② 负臂（adopt 不成立）：相位更短但超时增加 / 相位没有严格更短 ⇒ `reject`，`reason` **非空**且
//      点名是哪一条没成立（⛔ 不是一句「不采纳」）。
//   ③ 未评估臂：负载读不到 / 没跑完 / 两臂负载区间不重叠 / 判据集为空 ⇒ `not-evaluated` + 非空
//      `reason`（⛔ 绝不落成 `adopt` 的形态——「没测成」不得穿「测过了且更快」的衣服）。
//   ④ 归属臂：同一判据集在 N=4 下，每条 verdict 仍按原顺序归属它自己的 AC（顺序 + 归属 + 在飞宽度）。
//
// 最后一条测试把**已落地的真载体**（`.quay/goal-criteria-parallel-ab.json`，AC-998 逐字读它）
// 过一遍 AC-998 的同款谓词：载体的形状与判据的口径因此只有一处定义。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CRITERIA_AB_CARRIER_REL,
  createOrderedGatePool,
  criteriaSetFingerprint,
  decideCriteriaAbVerdict,
  runGoalCriteriaParallelAb,
} from "../scripts/goal-driver.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** 一条判据的合成读数（纯判定函数的输入；⛔ 不跑任何判据）。 */
function arm(overrides = {}) {
  const { hostLoad, ...rest } = overrides;
  return {
    n: 1,
    criteria_set_fingerprint: "fp",
    criteria_count: 3,
    criteria_phase_ms: 1000,
    timeout_count: 0,
    window_start: "2026-12-18T00:00:00.000Z",
    window_end: "2026-12-18T00:00:01.000Z",
    host_load: {
      evaluated: true,
      cause: null,
      samples: 3,
      loadavg_1m: { min: 10, mean: 10, max: 10 },
      cpu_psi_avg10: { min: 1, mean: 1, max: 1 },
      parallelism: 8,
      ...(hostLoad ?? {}),
    },
    criteria: [],
    ...rest,
  };
}

/** 一个最小的真 goal store（2 条 AC），供端到端跑一次两臂。 */
function makeStore(criteria) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ab-test-"));
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, "goals", "GOAL-900-ab-fixture.md"), [
    "---", "id: GOAL-900", "title: ab fixture", "status: active", "kind: goal", "---", "", "## 命题", "fixture", "",
  ].join("\n"));
  criteria.forEach((criterion, i) => {
    fs.writeFileSync(path.join(root, "goals", `AC-90${i + 1}-ab-fixture.md`), [
      "---", `id: AC-90${i + 1}`, `title: ab fixture ${i + 1}`, "status: active", "kind: criterion",
      "goal: GOAL-900", `criterion: ${JSON.stringify(criterion)}`, "---", "",
    ].join("\n"));
  });
  return root;
}

// ── ④ 归属臂：顺序 + 归属 + 在飞宽度 ─────────────────────────────────────────────────────────────
test("createOrderedGatePool: N=4 keeps order and attribution, and never exceeds the width", async () => {
  const items = ["a", "b", "c", "d", "e"];
  // 后发先至的延迟：如果实现是「谁先完成谁先返回」，这里会立刻错位。
  const delays = [60, 5, 40, 5, 30];
  let inFlight = 0;
  let maxInFlight = 0;
  const pool = createOrderedGatePool(items, 4, async (item, index) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, delays[index]));
    inFlight -= 1;
    return { item, index };
  });
  const out = [];
  for (let i = 0; i < items.length; i++) {
    const pending = pool.take(i);
    assert.ok(pending, `take(${i}) must start the item (no stop was requested)`);
    out.push(await pending);
  }
  assert.deepEqual(out.map((r) => r.item), items, "结果必须按原顺序返回");
  assert.deepEqual(out.map((r) => r.index), [0, 1, 2, 3, 4], "每条结果仍归它自己的 index（归属不变）");
  assert.equal(maxInFlight, 4, `在飞条数必须被宽度钳住（实测 ${maxInFlight}）`);
});

test("createOrderedGatePool: width 1 is exactly the serial await", async () => {
  const items = ["a", "b", "c"];
  const order = [];
  let maxInFlight = 0;
  let inFlight = 0;
  const pool = createOrderedGatePool(items, 1, async (item) => {
    inFlight += 1;
    maxInFlight = Math.max(maxInFlight, inFlight);
    order.push(item);
    await new Promise((r) => setTimeout(r, 5));
    inFlight -= 1;
    return item;
  });
  for (let i = 0; i < items.length; i++) await pool.take(i);
  assert.equal(maxInFlight, 1, "宽度 1 ⇒ 任何时刻只有一条在飞（与逐条 await 逐字等价）");
  assert.deepEqual(order, items);
});

test("createOrderedGatePool: shouldStart=false stops STARTING and take() answers null (a third state)", async () => {
  let started = 0;
  let allow = true;
  const pool = createOrderedGatePool([1, 2, 3], 1, async (n) => { started += 1; return n; }, {
    shouldStart: () => allow,
  });
  assert.equal(await pool.take(0), 1);
  allow = false;
  assert.equal(pool.take(1), null, "停机之后不再发起 ⇒ 未启动的 index 返回 null（⛔ 不是「跑了但空」）");
  assert.equal(pool.take(2), null);
  assert.equal(started, 1);
});

// ── 指纹：有序 + 按内容 ──────────────────────────────────────────────────────────────────────────
test("criteriaSetFingerprint: ordered over (id, criterion text)", () => {
  const a = [{ id: "AC-1", criterion: "x" }, { id: "AC-2", criterion: "y" }];
  const b = [{ id: "AC-2", criterion: "y" }, { id: "AC-1", criterion: "x" }];
  assert.equal(criteriaSetFingerprint(a), criteriaSetFingerprint([...a]), "同一判据集 ⇒ 同一指纹");
  assert.notEqual(criteriaSetFingerprint(a), criteriaSetFingerprint(b), "顺序不同 ⇒ 指纹不同（有序哈希）");
  assert.notEqual(criteriaSetFingerprint(a), criteriaSetFingerprint([{ id: "AC-1", criterion: "x!" }, a[1]]), "判据文本改了 ⇒ 指纹不同");
});

// ── ① 正臂 / ② 负臂 / ③ 未评估臂：三态互不同形 ────────────────────────────────────────────────────
test("decideCriteriaAbVerdict: adopt only when the phase is STRICTLY shorter and timeouts do not increase", () => {
  const adopt = decideCriteriaAbVerdict([arm({ n: 1 }), arm({ n: 4, criteria_phase_ms: 400 })], 3);
  assert.equal(adopt.verdict, "adopt");
  assert.equal(adopt.reason, null, "adopt 不带 reason —— 与 reject/not-evaluated 不同形");
});

test("decideCriteriaAbVerdict: reject names which of the two readings failed", () => {
  const timeoutsUp = decideCriteriaAbVerdict(
    [arm({ n: 1, timeout_count: 0 }), arm({ n: 4, criteria_phase_ms: 400, timeout_count: 2 })],
    3,
  );
  assert.equal(timeoutsUp.verdict, "reject");
  assert.match(timeoutsUp.reason, /timeouts increased/);

  const notShorter = decideCriteriaAbVerdict([arm({ n: 1 }), arm({ n: 4, criteria_phase_ms: 1000 })], 3);
  assert.equal(notShorter.verdict, "reject");
  assert.match(notShorter.reason, /phase not strictly shorter/, "相位相等不算更短");

  const slower = decideCriteriaAbVerdict([arm({ n: 1 }), arm({ n: 4, criteria_phase_ms: 1500 })], 3);
  assert.equal(slower.verdict, "reject");
});

test("decideCriteriaAbVerdict: not-evaluated is its own state (never adopt-shaped)", () => {
  const cases = [
    ["host load unreadable", [arm({ n: 1, hostLoad: { evaluated: false, cause: "host-load-unreadable: cpu-psi", loadavg_1m: null, cpu_psi_avg10: null } }), arm({ n: 4, criteria_phase_ms: 1 })], 3],
    ["arm incomplete", [arm({ n: 1 }), arm({ n: 4, criteria_phase_ms: 1, criteria_count: 2 })], 3],
    ["load ranges do not overlap", [arm({ n: 1, hostLoad: { loadavg_1m: { min: 1, mean: 1, max: 2 } } }), arm({ n: 4, criteria_phase_ms: 1, hostLoad: { loadavg_1m: { min: 90, mean: 90, max: 95 } } })], 3],
    ["empty criteria set", [arm({ n: 1 }), arm({ n: 4 })], 0],
    ["one arm", [arm({ n: 1 })], 3],
  ];
  for (const [label, arms, size] of cases) {
    const d = decideCriteriaAbVerdict(arms, size);
    assert.equal(d.verdict, "not-evaluated", label);
    assert.ok(typeof d.reason === "string" && d.reason.trim() !== "", `${label}: 必须写明缺什么`);
  }
});

// ── 端到端：真 goal store、真 gateCriterion、两臂同一指纹 ────────────────────────────────────────
test("runGoalCriteriaParallelAb: two arms over the SAME criteria set, attribution intact", async () => {
  const criterion = 'node -e "const t=Date.now();while(Date.now()-t<200){}"';
  const root = makeStore([criterion, criterion, criterion, criterion]);
  try {
    const { carrier, path: carrierPath } = await runGoalCriteriaParallelAb(root, {
      scriptRoot: REPO_ROOT,
      dataRoot: root,
      sampleIntervalMs: 200,
    });
    assert.equal(carrierPath, path.join(root, CRITERIA_AB_CARRIER_REL));
    assert.ok(fs.existsSync(carrierPath), "载体必须落盘");

    const arms = carrier.arms;
    assert.equal(arms.length, 2);
    assert.equal(arms[0].n, 1, "第一臂 = N=1");
    assert.equal(arms[1].n, 4, "第二臂 = N=4");
    for (const a of arms) {
      assert.equal(a.criteria_set_fingerprint, carrier.criteria_set_fingerprint, "两臂与顶层三处指纹必须相等");
      assert.equal(a.criteria_count, 4, "同一判据集 ⇒ 两臂条数相同");
      assert.ok(a.criteria_phase_ms > 0, "相位时长必须被真测到");
      assert.ok(Number.isInteger(a.timeout_count) && a.timeout_count >= 0);
      assert.ok(!Number.isNaN(Date.parse(a.window_start)) && !Number.isNaN(Date.parse(a.window_end)));
      assert.equal(a.host_load.evaluated, true, "本机 /proc 可读 ⇒ 负载读数必须在场");
      // ④ 归属：每条判据仍按原顺序归属它自己的 AC。
      assert.deepEqual(a.criteria.map((c) => c.id), carrier.criteria_set, "判据顺序必须与判据集逐字一致");
      for (const c of a.criteria) assert.equal(c.goal, "GOAL-900", "归属的 GOAL 不得错位");
    }
    assert.ok(["adopt", "reject", "not-evaluated"].includes(carrier.verdict));
    if (carrier.verdict !== "adopt") assert.ok(String(carrier.reason ?? "").trim() !== "", "非 adopt 必须有非空 reason");
    // 4 × 200ms 的判据在 N=4 下应更快；但本测试不要求 adopt（那是读数的事），只要求三态与形状正确。
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("runGoalCriteriaParallelAb: unreadable host load ⇒ not-evaluated (never adopt)", async () => {
  const root = makeStore(['node -e "process.exit(0)"', 'node -e "process.exit(0)"']);
  try {
    const { carrier } = await runGoalCriteriaParallelAb(root, {
      scriptRoot: REPO_ROOT,
      dataRoot: root,
      sampleIntervalMs: 100,
      readHostLoad: () => ({ loadavg1: null, cpuStall: null }),
    });
    assert.equal(carrier.verdict, "not-evaluated");
    assert.match(String(carrier.reason), /host load not readable/);
    for (const a of carrier.arms) assert.equal(a.host_load.evaluated, false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── 轮级归属：真 runGoalRound 在 N=4 下的 criteria 与串行逐字相同 ────────────────────────────────
test("runGoalRound: criteriaConcurrency=4 keeps the SAME criteria order and attribution as the serial round", async () => {
  const { runGoalRound: runRound, writeStandingGoalFile, repoRoot } = await import("./helpers/goal-driver-harness.mjs");
  const makeRoundFixture = () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ab-round-"));
    fs.mkdirSync(path.join(tmp, "goals"), { recursive: true });
    fs.mkdirSync(path.join(tmp, "tasks"), { recursive: true }); // 空 tasks ⇒ taskFacts=[]（⛔ 不是 null）
    writeStandingGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
    // 三条判据的 verdict 各不相同 ⇒ 一旦并行把结果按「谁先完成」排，顺序/归属立刻错位。
    writeStandingGoalFile(tmp, { id: "AC-001", status: "active", kind: "criterion", goal: "GOAL-001", criterion: "exit 0" });
    writeStandingGoalFile(tmp, { id: "AC-002", status: "active", kind: "criterion", goal: "GOAL-001", criterion: "exit 1" });
    writeStandingGoalFile(tmp, { id: "AC-003", status: "active", kind: "criterion", goal: "GOAL-001", criterion: "exit 0" });
    return tmp;
  };
  const readCriteria = async (width) => {
    const tmp = makeRoundFixture();
    try {
      const { fact } = await runRound(tmp, {
        scriptRoot: repoRoot,
        gapWorkerCmd: "true",
        resourceGateArgv: ["true"],
        criteriaConcurrency: width,
      });
      return fact.value.criteria.map((c) => `${c.id}:${c.verdict}`);
    } finally {
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  };
  const serial = await readCriteria(1);
  const parallel = await readCriteria(4);
  assert.deepEqual(serial, ["AC-001:pass", "AC-002:fail", "AC-003:pass"], "串行基线：每条 verdict 归它自己的 AC");
  assert.deepEqual(parallel, serial, "N=4 的判据顺序与归属必须与串行逐字相同");
});

// ── 采纳的落点：并发宽度住在配置真源里（⛔ 不是代码缺省）────────────────────────────────────────
test("goalCriteriaConcurrency: explicit > drivers.yml > 1 (the code default stays serial)", async () => {
  const { goalCriteriaConcurrency } = await import("../scripts/goal-driver.ts");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ab-cfg-"));
  try {
    assert.equal(goalCriteriaConcurrency(root), 1, "drivers.yml 缺失 ⇒ 缺省 1（第三方项目不声明就是串行）");
    fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
    fs.writeFileSync(path.join(root, "plugin", "scripts", "drivers.yml"), "kinds:\n  goal:\n    criteria_concurrency: 4\n", "utf8");
    assert.equal(goalCriteriaConcurrency(root), 4, "drivers.yml goal.criteria_concurrency=4 ⇒ 读配置（解析结果，非字面量）");
    assert.equal(goalCriteriaConcurrency(root, 2), 2, "explicit 优先");
    fs.writeFileSync(path.join(root, "plugin", "scripts", "drivers.yml"), "kinds:\n  goal:\n    criteria_concurrency: 0\n", "utf8");
    assert.equal(goalCriteriaConcurrency(root), 1, "荒谬值（0）⇒ 回退缺省，⛔ 不静默当 0 宽");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── 已落地的真载体必须过 AC-998 的同款谓词 ──────────────────────────────────────────────────────
test("the landed carrier satisfies AC-998's predicate", () => {
  const p = path.join(REPO_ROOT, CRITERIA_AB_CARRIER_REL);
  const d = JSON.parse(fs.readFileSync(p, "utf8"));
  const arms = Array.isArray(d.arms) ? d.arms : [];
  assert.equal(arms.length, 2, "arms 必须恰好两臂");
  const [s1, s4] = arms;
  assert.equal(s1.n, 1);
  assert.equal(s4.n, 4);
  assert.ok(d.criteria_set_fingerprint, "顶层指纹必须在场");
  assert.equal(s1.criteria_set_fingerprint, d.criteria_set_fingerprint);
  assert.equal(s4.criteria_set_fingerprint, d.criteria_set_fingerprint);
  for (const a of arms) {
    assert.ok(a.criteria_count > 0);
    assert.ok(a.criteria_phase_ms > 0);
    assert.ok(typeof a.timeout_count === "number" && a.timeout_count >= 0);
    assert.ok(!Number.isNaN(Date.parse(a.window_start)), "AC3: 两臂的窗口起止必须在场");
    assert.ok(!Number.isNaN(Date.parse(a.window_end)));
    assert.ok(a.host_load && typeof a.host_load.evaluated === "boolean", "AC3: 两臂的 host_load 必须在场");
  }
  assert.ok(["adopt", "reject", "not-evaluated"].includes(d.verdict));
  if (d.verdict !== "adopt") assert.ok(String(d.reason ?? "").trim() !== "");
  if (d.verdict === "adopt") {
    assert.ok(s4.criteria_phase_ms < s1.criteria_phase_ms, "adopt: N=4 相位必须严格更短");
    assert.ok(s4.timeout_count <= s1.timeout_count, "adopt: 超时条数不得增加");
  }
});
