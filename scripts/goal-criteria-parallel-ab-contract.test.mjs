// @test-group engine
// scripts/goal-criteria-parallel-ab-contract.test.mjs — 判据并行**采纳契约**的判决面
// (tasks/gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence).
//
// WHAT THIS PINS（六件，每条都带负控制——⛔ 正臂单跑会让负臂恒真而空转，硬规则 4c）：
//   ① 宽度闸（AC1）：只有 1 与 4 被接受；2/3（以及 `[4,1]`/单臂）在任何 gate 执行或台账写入**之前**
//      被拒，`reason` 点名被拒的宽度 —— 用**注入的 gate 计数器 + 台账文件不存在**证明「先于」。
//   ② 输入冻结（AC2）：两臂绑到同一份 `(判据原文, timeout)` 快照；快照之后改原文或改 timeout
//      都判红；证据载体记录逐条原文的 sha256 与 timeout。
//   ③ 逐 AC 一致（AC3）：每条 AC 的 `verdict` 与 `cause` 跨臂比对；改一个 verdict 或一个 cause
//      即判红（正臂一起跑）。
//   ④ 身份绑定（AC4）：实现修订 / 生效配置 / goal store 快照三件身份；改任一件即令采纳作废。
//   ⑤ 台账隔离（AC5）：实验记录只落 `.quay/experiment/` 下并带命名空间标签；生产台账逐字节不变；
//      把落点直接指向生产台账必须被拒（零写入）。
//   ⑥ 生产观测（AC6）：采纳之后的第一条生产 goal-round 读数；没有就落 `evaluated:false`，
//      ⛔ 不以「没读到」冒充「通过」。
//
// ⛔ 本测试**不跑**真判据：两臂的 gate 是注入的受控 promise（与 `gap-goal-criteria-parallel-admission-
// stop-safety` 同一纪律），选择/回填仍走 goal-driver 的**唯一**实现。真实产出物是
// `.quay/goal-criteria-parallel-ab-contract-evidence.json`（由 `--contract-evidence` 生成），最后
// 一条测试读它并检查形状完整。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import {
  CONTRACT_EVIDENCE_REL,
  PRODUCTION_GATE_LEDGER_REL,
  SCRIPT_REPO_ROOT,
  SUPPORTED_WIDTHS,
  checkLedgerIsolation,
  collectContractIdentity,
  compareArmParity,
  createExperimentLedger,
  decideContractAdoption,
  identityGaps,
  identityMismatches,
  readProductionGoalRound,
  resolveContractWidths,
  runAbContract,
  snapshotArmInputs,
  verifyArmInputsSnapshot,
} from "./goal-criteria-parallel-ab.mjs";

// ── 夹具 ────────────────────────────────────────────────────────────────────────────────────────

/** 一个**冻结的** goal store 读数：一个 active GOAL + 三条 AC（原文与 timeout 都是真实输入位）。 */
function fixtureStore() {
  return [
    { id: "GOAL-1", status: "active" },
    { id: "AC-1", goal: "GOAL-1", status: "active", criterion: "exit 0", timeoutMs: 1000 },
    { id: "AC-2", goal: "GOAL-1", status: "active", criterion: "exit 1", timeoutMs: 2000 },
    { id: "AC-3", goal: "GOAL-1", status: "active", criterion: "test -f marker" },
  ];
}

/** 两臂的受控判决（与真实判据无关：本条测的是契约，不是判据）。 */
const BASE_OUTCOMES = {
  "AC-1": { verdict: "pass", reason: "", cause: null },
  "AC-2": { verdict: "fail", reason: "exit 1", cause: null },
  "AC-3": { verdict: "pass", reason: "", cause: null },
};

function tmpRoot(prefix = "ab-contract-") {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

/** 一条受控 gate：按调用序前 N 条属于 N=1 臂，之后属于 N=4 臂（两臂在同一进程里顺序执行）。 */
function controlledGate({ perArm = 3, outcomes = BASE_OUTCOMES, secondArm = null, onCall = null } = {}) {
  let call = 0;
  return async (_scriptRoot, id) => {
    call++;
    onCall?.(call, id);
    const arm = call <= perArm ? 1 : 2;
    const table = arm === 1 ? outcomes : secondArm ?? outcomes;
    const o = table[id];
    if (o === undefined) return { verdict: "not-evaluated", reason: "no fixture outcome", cause: "unreadable" };
    return { ...o };
  };
}

/** 一条默认成功的契约运行（测试逐项覆盖它的一部分）。 */
async function runContract(root, overrides = {}) {
  return runAbContract({
    root,
    out: path.join(root, "contract-evidence.json"),
    widths: [...SUPPORTED_WIDTHS],
    runId: "test-run",
    listGoalRecordsFn: async () => fixtureStore(),
    gateCriterionFn: controlledGate(),
    identitySourcesFn: () => ({
      implementationRevision: "rev-1",
      configSources: [{ path: "plugin/scripts/drivers.yml", content: "goal:\n  criteria_concurrency: 4\n" }],
    }),
    collectMainCheckoutRoot: () => null,
    ...overrides,
  });
}

// ── ① 宽度闸（AC1）──────────────────────────────────────────────────────────────────────────────

test("AC1 widths: only 1 and 4 are accepted", () => {
  assert.deepEqual(resolveContractWidths([1, 4]), { ok: true, widths: [1, 4], reason: null });
  for (const bad of [[2, 3], [1, 2], [3, 4], [4, 1], [1], [1, 4, 8]]) {
    const r = resolveContractWidths(bad);
    assert.equal(r.ok, false, `${JSON.stringify(bad)} must be rejected`);
    assert.equal(r.widths, null, "rejected widths never come back as an arm list");
    assert.ok(typeof r.reason === "string" && r.reason.trim() !== "", "rejection must carry a reason");
  }
});

test("AC1 widths are rejected BEFORE any gate evaluation or ledger write", async () => {
  const root = tmpRoot();
  try {
    let gateCalls = 0;
    const r = await runContract(root, {
      widths: [2, 3],
      gateCriterionFn: async () => {
        gateCalls++;
        return { verdict: "pass", reason: "", cause: null };
      },
    });
    assert.equal(gateCalls, 0, "no gate may run when the widths are unsupported");
    assert.equal(r.evidence.adoption.verdict, "blocked");
    assert.ok(
      r.evidence.adoption.reasons.some((x) => /unsupported width 2/.test(x)),
      `reason must name the rejected width: ${r.evidence.adoption.reasons.join(" | ")}`,
    );
    assert.equal(r.evidence.ledger, null, "no experiment ledger may be created before the width gate passes");
    assert.equal(fs.existsSync(path.join(root, ".quay", "experiment")), false, "the experiment directory must not exist");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ② 输入冻结（AC2）────────────────────────────────────────────────────────────────────────────

test("AC2 snapshot binds criterion text and timeout; changing either afterwards fails", () => {
  const store = fixtureStore();
  const snapshot = snapshotArmInputs(store.filter((r) => r.id.startsWith("AC-")));
  assert.equal(snapshot.count, 3);
  assert.equal(snapshot.fingerprint.length, 64, "the snapshot fingerprint is a sha256");
  for (const row of snapshot.criteria) {
    assert.equal(row.criterion_sha256.length, 64, `${row.id}: criterion text is hashed`);
    assert.ok(row.criterion_chars > 0, `${row.id}: text length is recorded`);
  }
  const ac2 = snapshot.criteria.find((r) => r.id === "AC-2");
  assert.equal(ac2.timeout_ms, 2000, "the timeout input is recorded verbatim");
  const ac3 = snapshot.criteria.find((r) => r.id === "AC-3");
  assert.equal(ac3.timeout_ms, null, "an undeclared timeout is recorded as null (⛔ not 0)");

  // 正臂：同一份读数 ⇒ 通过。
  assert.equal(verifyArmInputsSnapshot(snapshot, store.filter((r) => r.id.startsWith("AC-"))).ok, true);

  // 负臂一：改判据原文。
  const textChanged = store.map((r) => (r.id === "AC-1" ? { ...r, criterion: "exit 1" } : r));
  const textFailures = verifyArmInputsSnapshot(snapshot, textChanged.filter((r) => r.id.startsWith("AC-")));
  assert.equal(textFailures.ok, false, "changing the criterion text must fail");
  assert.ok(textFailures.failures.some((f) => f.startsWith("AC-1:") && /criterion text changed/.test(f)), textFailures.failures.join("\n"));

  // 负臂二：改 timeout 输入。
  const timeoutChanged = store.map((r) => (r.id === "AC-2" ? { ...r, timeoutMs: 3000 } : r));
  const timeoutFailures = verifyArmInputsSnapshot(snapshot, timeoutChanged.filter((r) => r.id.startsWith("AC-")));
  assert.equal(timeoutFailures.ok, false, "changing the timeout input must fail");
  assert.ok(timeoutFailures.failures.some((f) => f.startsWith("AC-2:") && /timeout input changed/.test(f)), timeoutFailures.failures.join("\n"));

  // 负臂三：快照之后判据消失（缺值 = 未查，⛔ 不是「没改」）。
  const dropped = store.filter((r) => r.id !== "AC-3");
  const droppedResult = verifyArmInputsSnapshot(snapshot, dropped.filter((r) => r.id.startsWith("AC-")));
  assert.equal(droppedResult.ok, false, "a criterion that vanished after the snapshot must fail");
});

test("AC2 the evidence records the frozen inputs; a post-run text change blocks adoption", async () => {
  const root = tmpRoot();
  try {
    // 第一次读 = 冻结；第二次读 = 快照之后被改动（模拟 store 在实验期间被改）。
    let reads = 0;
    const listGoalRecordsFn = async () => {
      reads++;
      const store = fixtureStore();
      return reads === 1 ? store : store.map((r) => (r.id === "AC-2" ? { ...r, criterion: "exit 0" } : r));
    };
    const r = await runContract(root, { listGoalRecordsFn });
    assert.equal(reads, 2, "the contract reads the store twice: freeze, then re-verify");
    assert.equal(r.evidence.inputs.count, 3);
    assert.equal(r.evidence.inputs.used_count, 3);
    assert.ok(r.evidence.inputs.fingerprint.length === 64 && r.evidence.inputs.used_fingerprint.length === 64);
    for (const row of r.evidence.inputs.criteria) {
      assert.equal(row.criterion_sha256.length, 64);
      assert.ok(Object.prototype.hasOwnProperty.call(row, "timeout_ms"), `${row.id}: timeout input recorded`);
    }
    assert.equal(r.evidence.adoption.verdict, "blocked");
    assert.ok(
      r.evidence.adoption.reasons.some((x) => /AC-2: criterion text changed after the snapshot/.test(x)),
      r.evidence.adoption.reasons.join("\n"),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ③ 逐 AC 一致（AC3）──────────────────────────────────────────────────────────────────────────

test("AC3 parity compares every AC's verdict and cause; one changed verdict/cause fails", () => {
  const arm = (n, criteria) => ({ n, criteria });
  const same = [arm(1, [{ id: "AC-1", verdict: "pass", cause: null }, { id: "AC-2", verdict: "fail", cause: null }]),
    arm(4, [{ id: "AC-1", verdict: "pass", cause: null }, { id: "AC-2", verdict: "fail", cause: null }])];
  const positive = compareArmParity(same);
  assert.equal(positive.ok, true);
  assert.equal(positive.compared, 2, "every AC is compared (⛔ not the first three numbers)");

  const verdictDrift = compareArmParity([
    arm(1, [{ id: "AC-1", verdict: "pass", cause: null }]),
    arm(4, [{ id: "AC-1", verdict: "fail", cause: null }]),
  ]);
  assert.equal(verdictDrift.ok, false, "a changed verdict must fail parity");
  assert.ok(verdictDrift.failures.some((f) => /AC-1: verdict differs across arms/.test(f)), verdictDrift.failures.join("\n"));

  const causeDrift = compareArmParity([
    arm(1, [{ id: "AC-1", verdict: "not-evaluated", cause: "timeout" }]),
    arm(4, [{ id: "AC-1", verdict: "not-evaluated", cause: "spawn" }]),
  ]);
  assert.equal(causeDrift.ok, false, "a changed cause must fail parity");
  assert.ok(causeDrift.failures.some((f) => /AC-1: cause differs across arms/.test(f)), causeDrift.failures.join("\n"));
});

test("AC3 an arm that disagrees on one AC blocks adoption with the AC named", async () => {
  const root = tmpRoot();
  try {
    const secondArm = { ...BASE_OUTCOMES, "AC-2": { verdict: "pass", reason: "flaked", cause: null } };
    const r = await runContract(root, { gateCriterionFn: controlledGate({ secondArm }) });
    assert.equal(r.evidence.parity.ok, false);
    assert.equal(r.evidence.parity.compared, 3);
    assert.equal(r.evidence.adoption.verdict, "blocked");
    assert.ok(
      r.evidence.adoption.reasons.some((x) => /per-AC parity failed: AC-2: verdict differs across arms/.test(x)),
      r.evidence.adoption.reasons.join("\n"),
    );
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ④ 身份绑定（AC4）────────────────────────────────────────────────────────────────────────────

test("AC4 identity binds implementation revision, config identity AND goal-store snapshot", () => {
  const sources = { implementationRevision: "rev-1", configSources: [{ path: "plugin/scripts/drivers.yml", content: "a: 1\n" }] };
  const base = collectContractIdentity({ ...sources, goalRecords: fixtureStore() });
  assert.equal(base.implementation_revision, "rev-1");
  assert.equal(base.config_identity.length, 64);
  assert.equal(base.goal_store_snapshot.length, 64);
  assert.equal(identityMismatches(base, base).length, 0, "identical identities have no mismatch");
  assert.deepEqual(identityGaps(base), [], "a complete identity has no gaps");

  // 三件身份**各**有一把负控制（⛔ 只测一件：另两件会静默通过）。
  const revChanged = collectContractIdentity({ ...sources, implementationRevision: "rev-2", goalRecords: fixtureStore() });
  assert.ok(identityMismatches(base, revChanged).some((m) => /implementation_revision/.test(m)), "implementation revision drift must be named");

  const configChanged = collectContractIdentity({
    ...sources,
    configSources: [{ path: "plugin/scripts/drivers.yml", content: "a: 2\n" }],
    goalRecords: fixtureStore(),
  });
  assert.ok(identityMismatches(base, configChanged).some((m) => /config_identity/.test(m)), "config identity drift must be named");

  const storeChanged = collectContractIdentity({
    ...sources,
    goalRecords: fixtureStore().map((r) => (r.id === "AC-1" ? { ...r, criterion: "exit 9" } : r)),
  });
  assert.ok(identityMismatches(base, storeChanged).some((m) => /goal_store_snapshot/.test(m)), "goal-store snapshot drift must be named");

  // 「读不到」是独立取值：没有实现修订 ⇒ 未评估，⛔ 不与「一致」同形。
  const missingRev = collectContractIdentity({ implementationRevision: null, configSources: sources.configSources, goalRecords: fixtureStore() });
  assert.ok(identityGaps(missingRev).some((g) => /implementation revision is unreadable/.test(g)));
});

test("AC4 an identity that changes between the two arms invalidates adoption", async () => {
  const root = tmpRoot();
  try {
    let calls = 0;
    const r = await runContract(root, {
      identitySourcesFn: () => {
        calls++;
        return {
          implementationRevision: calls <= 1 ? "rev-1" : "rev-2",
          configSources: [{ path: "plugin/scripts/drivers.yml", content: "goal:\n  criteria_concurrency: 4\n" }],
        };
      },
    });
    assert.equal(calls, 2, "identity is read once before and once after the arms");
    assert.equal(r.evidence.adoption.verdict, "blocked");
    assert.ok(
      r.evidence.adoption.reasons.some((x) => /identity mismatch: identity field implementation_revision differs across arms/.test(x)),
      r.evidence.adoption.reasons.join("\n"),
    );
    assert.equal(r.evidence.identity.arm_identities.length, 2, "both arms carry their identity");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ⑤ 台账隔离（AC5）────────────────────────────────────────────────────────────────────────────

test("AC5 experiment ledger is isolated by construction; a production destination is refused", () => {
  const root = tmpRoot();
  try {
    const ok = checkLedgerIsolation({ root, experimentPath: path.join(root, ".quay", "experiment", "x.jsonl") });
    assert.equal(ok.ok, true);
    assert.equal(ok.production_path, path.join(root, PRODUCTION_GATE_LEDGER_REL));

    // 负控制一：直接指向生产台账。
    const direct = checkLedgerIsolation({ root, experimentPath: path.join(root, PRODUCTION_GATE_LEDGER_REL) });
    assert.equal(direct.ok, false, "writing experiment records to the production ledger must be refused");
    assert.ok(/PRODUCTION ledger/.test(direct.reason), direct.reason);

    // 负控制二：不在实验命名空间下（这里用相邻目录，防止「只要不是生产台账就放行」）。
    const outside = checkLedgerIsolation({ root, experimentPath: path.join(root, ".quay", "elsewhere", "x.jsonl") });
    assert.equal(outside.ok, false, "a destination outside the experiment namespace must be refused");
    assert.ok(/outside the experiment namespace/.test(outside.reason), outside.reason);

    // 负控制三：没有落点。
    const unset = checkLedgerIsolation({ root, experimentPath: null });
    assert.equal(unset.ok, false, "an unset destination is refused (⛔ not treated as 'nothing to check')");

    // 写入器被拒时**不创建任何文件**。
    assert.throws(() => createExperimentLedger({ root, runId: "r", path: path.join(root, PRODUCTION_GATE_LEDGER_REL) }), /PRODUCTION ledger/);
    assert.equal(fs.existsSync(path.join(root, PRODUCTION_GATE_LEDGER_REL)), false, "a refused ledger must not create the production file");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC5 a full contract run leaves the production ledger byte-identical and names the isolated destination", async () => {
  const root = tmpRoot();
  try {
    const productionLedger = path.join(root, PRODUCTION_GATE_LEDGER_REL);
    fs.mkdirSync(path.dirname(productionLedger), { recursive: true });
    const productionLines = Array.from({ length: 5 }, (_, i) => JSON.stringify({ item_id: `AC-${i}`, verdict: "pass" })).join("\n") + "\n";
    fs.writeFileSync(productionLedger, productionLines, "utf8");
    const before = fs.readFileSync(productionLedger);

    const r = await runContract(root);
    assert.equal(r.evidence.adoption.verdict, "adopted", r.evidence.adoption.reasons.join("\n"));

    // 生产台账逐字节不变。
    assert.deepEqual(fs.readFileSync(productionLedger), before, "the production ledger must be byte-identical after the experiment");
    assert.equal(r.evidence.ledger.production_gate_ledger.prefix_unchanged, true);
    assert.equal(r.evidence.ledger.production_gate_ledger.size_delta, 0, "the experiment wrote nothing into the production ledger");

    // 实验台账是一个**具名**、**带命名空间标签**的落点，且真的写了记录。
    const experiment = r.evidence.ledger.experiment;
    assert.ok(experiment.path.startsWith(path.join(root, ".quay", "experiment") + path.sep), `isolated destination: ${experiment.path}`);
    assert.ok(/^experiment:goal-criteria-parallel-ab-contract:/.test(experiment.namespace), `namespace tag: ${experiment.namespace}`);
    assert.ok(experiment.records > 0, "the experiment must have written its own records");
    const lines = fs.readFileSync(experiment.path, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    assert.equal(lines.length, experiment.records);
    for (const rec of lines) assert.equal(rec.namespace, experiment.namespace, "every experiment record is namespace-tagged");
    assert.ok(lines.some((x) => x.stage === "gate-evaluation"), "per-criterion outcomes are recorded in the experiment ledger");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("AC5 directing the experiment at the production ledger blocks adoption and writes nothing", async () => {
  const root = tmpRoot();
  try {
    const productionLedger = path.join(root, PRODUCTION_GATE_LEDGER_REL);
    fs.mkdirSync(path.dirname(productionLedger), { recursive: true });
    fs.writeFileSync(productionLedger, '{"sentinel":true}\n', "utf8");
    const before = fs.readFileSync(productionLedger);

    let gateCalls = 0;
    const r = await runContract(root, {
      experimentLedgerPath: productionLedger,
      gateCriterionFn: async () => {
        gateCalls++;
        return { verdict: "pass", reason: "", cause: null };
      },
    });
    assert.equal(gateCalls, 0, "a contaminated ledger destination stops the run before any gate");
    assert.equal(r.evidence.adoption.verdict, "blocked");
    assert.ok(
      r.evidence.adoption.reasons.some((x) => /production-ledger contamination/.test(x)),
      r.evidence.adoption.reasons.join("\n"),
    );
    assert.deepEqual(fs.readFileSync(productionLedger), before, "the production ledger must not gain a single byte");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── ⑥ 生产观测（AC6）────────────────────────────────────────────────────────────────────────────

test("AC6 the post-adoption reading is the FIRST production goal-round after adoption", () => {
  const logPath = path.join(tmpRoot("ab-round-"), "goal-round.jsonl");
  try {
    const rounds = [
      { ts: "2026-12-19T10:00:00.000Z", round: 1, run_id: "gl-prod", facts: [{ name: "goal-ring", value: { goalCount: 2, criterionCount: 40, stop: null } }] },
      { ts: "2026-12-19T11:00:00.000Z", round: 2, run_id: "gl-prod", facts: [{ name: "goal-ring", value: { goalCount: 2, criterionCount: 41, stop: null } }] },
      { ts: "2026-12-19T12:00:00.000Z", round: 3, run_id: "gl-prod", facts: [{ name: "goal-gaps", value: {} }] },
      { ts: "2026-12-19T13:00:00.000Z", round: 4, run_id: "gl-prod", facts: [{ name: "goal-ring", value: { goalCount: 3, criterionCount: 43, stop: null } }] },
    ];
    fs.writeFileSync(logPath, rounds.map((r) => JSON.stringify(r)).join("\n") + "\n", "utf8");

    const afterAdoption = readProductionGoalRound({ logPath, afterIso: "2026-12-19T10:30:00.000Z" });
    assert.equal(afterAdoption.evaluated, true);
    assert.equal(afterAdoption.round, 2, "the FIRST post-adoption round with a goal-ring fact is chosen (⛔ not the latest)");
    assert.equal(afterAdoption.ts, rounds[1].ts);
    assert.equal(afterAdoption.result.criterion_count, 41);
    assert.equal(afterAdoption.run_id, "gl-prod");

    // 采纳前的轮一律不算。
    const beforeOnly = readProductionGoalRound({ logPath, afterIso: "2026-12-19T14:00:00.000Z" });
    assert.equal(beforeOnly.evaluated, false, "no post-adoption round ⇒ not-evaluated");
    assert.ok(/no production goal-round record after the adoption timestamp/.test(beforeOnly.reason), beforeOnly.reason);

    // 只有截断的轮（没有 goal-ring）也不是一条读数。
    fs.writeFileSync(logPath, JSON.stringify(rounds[2]) + "\n", "utf8");
    const truncated = readProductionGoalRound({ logPath, afterIso: "2026-12-19T10:30:00.000Z" });
    assert.equal(truncated.evaluated, false, "a truncated round is not a reading");
    assert.ok(/none carried a goal-ring fact/.test(truncated.reason), truncated.reason);

    // 载体读不到同样是 not-evaluated（⛔ 不是「没有违反」）。
    const missing = readProductionGoalRound({ logPath: path.join(path.dirname(logPath), "absent.jsonl"), afterIso: "2026-12-19T10:30:00.000Z" });
    assert.equal(missing.evaluated, false);
    assert.ok(/unreadable/.test(missing.reason), missing.reason);
  } finally {
    fs.rmSync(path.dirname(logPath), { recursive: true, force: true });
  }
});

test("AC6 adoption is only complete once a production round exists; absent ⇒ evaluated:false", async () => {
  const root = tmpRoot();
  try {
    const roundLog = path.join(root, "goal-round.jsonl");
    fs.writeFileSync(roundLog, JSON.stringify({ ts: "2000-01-01T00:00:00.000Z", round: 1, run_id: "gl", facts: [{ name: "goal-ring", value: { goalCount: 1, criterionCount: 1 } }] }) + "\n", "utf8");
    const r = await runContract(root, { productionRoundLog: roundLog });
    assert.equal(r.evidence.adoption.verdict, "adopted", r.evidence.adoption.reasons.join("\n"));
    assert.equal(r.evidence.production_reading.evaluated, false, "a pre-adoption round is not a post-adoption observation");
    assert.equal(r.evidence.adoption_complete, false, "adoption without a production observation is NOT complete");

    // 采纳之后的一轮 ⇒ evaluated + complete。
    fs.appendFileSync(
      roundLog,
      JSON.stringify({ ts: "2999-01-01T00:00:00.000Z", round: 2, run_id: "gl", facts: [{ name: "goal-ring", value: { goalCount: 1, criterionCount: 2, stop: null } }] }) + "\n",
      "utf8",
    );
    const r2 = await runContract(root, { productionRoundLog: roundLog });
    assert.equal(r2.evidence.production_reading.evaluated, true);
    assert.equal(r2.evidence.production_reading.round, 2);
    assert.equal(r2.evidence.adoption_complete, true);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── 判决三态互不同形 ───────────────────────────────────────────────────────────────────────────

test("decideContractAdoption: blocked and not-evaluated never share a shape", () => {
  const blocked = decideContractAdoption({
    widthGate: { ok: false, reason: "unsupported width 2" },
    ledgerIsolation: { ok: true },
    inputFailures: [],
    parity: { ok: true, compared: 3, failures: [] },
    identity: { recorded: { implementation_revision: "r", config_sources: [] }, mismatches: [] },
    arms: [{ n: 1, criteria_count: 3, input_count: 3 }, { n: 4, criteria_count: 3, input_count: 3 }],
  });
  assert.equal(blocked.verdict, "blocked");
  assert.ok(blocked.reasons.length > 0);

  const notEvaluated = decideContractAdoption({
    widthGate: { ok: true },
    ledgerIsolation: { ok: true },
    inputFailures: [],
    parity: { ok: true, compared: 0, failures: [] },
    identity: { recorded: { implementation_revision: null, config_sources: [] }, mismatches: [] },
    arms: [{ n: 1, criteria_count: 0, input_count: 3 }, { n: 4, criteria_count: 3, input_count: 3 }],
  });
  assert.equal(notEvaluated.verdict, "not-evaluated");
  assert.ok(notEvaluated.reasons.length > 0, "not-evaluated must say WHAT is missing");
  assert.notEqual(notEvaluated.verdict, blocked.verdict);
});

// ── 产出物：已提交的契约证据载体形状完整 ───────────────────────────────────────────────────────

test("the committed contract evidence carrier is complete and machine-readable", () => {
  const evidencePath = path.join(SCRIPT_REPO_ROOT, CONTRACT_EVIDENCE_REL);
  let evidence;
  try {
    evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8"));
  } catch (e) {
    assert.fail(`contract evidence missing at ${evidencePath}: ${e.message}`);
  }
  assert.equal(evidence.schema, "quay-goal-criteria-parallel-ab-contract/v1");
  assert.deepEqual(evidence.widths, [1, 4], "only the supported widths are recorded");
  assert.ok(evidence.inputs && evidence.inputs.count > 0, "both-arm inputs are recorded");
  assert.equal(evidence.inputs.criteria.length, evidence.inputs.used_count, "the frozen inputs list every used criterion");
  for (const row of evidence.inputs.criteria) {
    assert.equal(row.criterion_sha256.length, 64, `${row.id}: input text is bound by a lossless sha256`);
    assert.ok(Object.prototype.hasOwnProperty.call(row, "timeout_ms"), `${row.id}: timeout input recorded`);
  }
  assert.equal(evidence.arms.length, 2, "both arms recorded");
  for (const arm of evidence.arms) {
    assert.ok(arm.input_fingerprint.length === 64, `N=${arm.n}: arm bound to the frozen input fingerprint`);
    assert.ok(arm.outcomes.length === arm.criteria_count, `N=${arm.n}: per-criterion outcomes recorded`);
  }
  assert.ok(evidence.parity && evidence.parity.compared > 0, "per-AC parity was actually computed");
  assert.ok(evidence.identity?.recorded?.implementation_revision, "implementation revision recorded");
  assert.equal(evidence.identity.recorded.config_identity.length, 64);
  assert.equal(evidence.identity.recorded.goal_store_snapshot.length, 64);
  assert.ok(evidence.ledger?.experiment?.path, "the isolated ledger destination is named");
  assert.ok(/^experiment:/.test(evidence.ledger.experiment.namespace), "the namespace tag is named");
  assert.ok(typeof evidence.ledger.production_gate_ledger.path === "string");
  assert.ok(["adopted", "blocked", "not-evaluated"].includes(evidence.adoption.verdict));
  if (evidence.adoption.verdict !== "adopted") assert.ok(evidence.adoption.reasons.length > 0);
  assert.equal(typeof evidence.production_reading.evaluated, "boolean", "the production reading has an explicit evaluated state");
  if (evidence.production_reading.evaluated === false) {
    assert.ok(String(evidence.production_reading.reason ?? "").trim() !== "", "a not-evaluated production reading says why");
  } else {
    assert.ok(typeof evidence.production_reading.ts === "string", "an evaluated reading carries its round timestamp");
    assert.ok(evidence.production_reading.result !== null);
  }
  assert.equal(
    evidence.adoption_complete,
    evidence.adoption.verdict === "adopted" && evidence.production_reading.evaluated === true,
    "adoption_complete is derived, not declared",
  );
});
