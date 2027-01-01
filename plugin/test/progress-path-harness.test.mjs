// @test-group engine
// progress-path-harness.test.mjs — R4 隔离回放工装（GOAL-933 / AC-1118 / task gap-progress-path-isolated-harness）。
//
// 判据分工（⛔ 测试不产出研究证据：它验的是【机制】，不是「回放跑完了」）：
//   AC2-a 晚到信息在策略输入边界不可见：注入一个 available_at > decision_at 的特征，它必须进
//         dropped_features，且不出现在 input / info_set / 渲染后的策略请求里。
//   AC2-b 参考在策略输入边界不可见：参考标记键扫得到（负控：注入即具名拒绝），真实事件的输入
//         与整份策略请求里 0 命中。
//   AC2-c 未许可的外部/生产写在【副作用发生之前】被拒：拒绝时目标文件不存在、执行器 fn 未被调用，
//         且拒绝本身留痕（refused_before_effect / effect_observed）。
//   AC3-a 调用数/工具数/墙钟/取消/失败都留记录：成功、失败、取消（信号与墙钟上限两条）、
//         生产动作建议被解析层拒绝——五种结局都有与本次运行绑定的收据。
//   AC3-b 无法重放的历史动作只能标非因果模拟：executed=false + causal=false，且不计入执行证据。
//   AC4-a 清理收据指向本次 disposable workspace（workspace_id/path/removed/removed_at 全绑定）。
//   AC4-b 运行中不启动生产 driver：结构上没有 child_process/net 导入 + 运行时 driver/fetch 陷阱保持冷。
//   AC1   `check.mjs --claim replay`：缺运行收据 ⇒ 非零退出；并在夹具副本上逐条证明 9 条收据判据会咬。
//
// 运行：scripts/test.sh plugin/test/progress-path-harness.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  EXIT,
  STATE,
  SUPPORTED_PROTOCOL_VERSIONS,
  evaluateClaim,
  isMarkedNonCausalSimulation,
  loadRunnerProtocol,
  sha256,
  verifyRunReceipts,
} from "../../experiments/progress-path-repair/check.mjs";
import {
  ARM_ORDER,
  PRODUCTION_ACTION_SET,
  readCorpus,
  readFrozenBatch,
  renderPolicyRequest,
} from "../../experiments/progress-path-repair/policies.mjs";
import {
  HarnessError,
  buildRunnerInput,
  createDisposableWorkspace,
  createSideEffectBoundary,
  findKeys,
  instrumentSelftest,
  loadRunnerProtocol as loadRunnerProtocolFromHarness,
  preflight,
  runArm,
  scanLeaks,
  simulateHistoricalAction,
  toRunRecord,
  withNetworkTrap,
} from "../../experiments/progress-path-repair/harness.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CARRIER_ROOT = path.join(REPO_ROOT, "experiments", "progress-path-repair");
const CHECK = path.join(CARRIER_ROOT, "check.mjs");
const HARNESS = path.join(CARRIER_ROOT, "harness.mjs");
const RUNNER_PROTOCOL = path.join(CARRIER_ROOT, "runner-protocol.json");
const CORPUS = path.join(CARRIER_ROOT, "corpus.jsonl");

const RUNNER = loadRunnerProtocolFromHarness(RUNNER_PROTOCOL);
assert.equal(RUNNER.state, "ok", `runner-protocol.json 必须可读且结构合格：${RUNNER.reason || ""}`);
const RP = RUNNER.protocol;

// ── 工具 ────────────────────────────────────────────────────────────────────────────────────

function mkTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pp-harness-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function runCheck(args) {
  return spawnSync(process.execPath, [CHECK, ...args], { encoding: "utf8", timeout: 180000, cwd: REPO_ROOT });
}

/** 载体目录副本（负控用）：整目录抄一份，只改要改的那一个文件。 */
function copyCarriers(t) {
  const dir = mkTmp(t);
  for (const f of fs.readdirSync(CARRIER_ROOT)) {
    const src = path.join(CARRIER_ROOT, f);
    if (!fs.statSync(src).isFile()) continue;
    fs.copyFileSync(src, path.join(dir, f));
  }
  return dir;
}

/** 把副本里那笔【真实超限账】改成自洽且在限内：让测别的分支的 fixture 不被整批 accounting 抢先判红。 */
function neutralizeAccounting(dir) {
  // 本节只测「runner 契约缺失」这一条分支，因此先把真载体那笔 22 > 16 换成一份自洽且在限内的账。
  // ⛔ 但「把 burned 改成 0」已不足以让账本合格：`batch-r5-20261231` 在 check.mjs 的冻结登记里是
  // **诊断批次**，而诊断角色优先于账本自报（洗账不改变批次角色）。所以这里连批次身份一起换成
  // 一个研究角色的 fixture 批次 id —— 否则 RED 会先判出来，把被测分支的 NOT-EVALUATED 掩盖掉。
  // ⛔ 这不动真载体，也不弱化真实超限拒绝（那条由 progress-path-replay.test.mjs 的负控覆盖）。
  const RESEARCH_BATCH = "batch-fixture-research";
  const file = path.join(dir, "replay-preflight.json");
  const ledger = JSON.parse(fs.readFileSync(file, "utf8"));
  ledger.batch.batch_id = RESEARCH_BATCH;
  ledger.readings.burned_model_calls = 0;
  ledger.readings.total_model_calls = ledger.readings.research_model_calls;
  ledger.readings.within_call_limit = ledger.readings.total_model_calls <= ledger.batch.call_limit;
  fs.writeFileSync(file, JSON.stringify(ledger));
  // 记录侧同步改**批次身份标签**（三处：记录本体 / 收据授权 / 收据每运行预算）。
  // ⛔ 只动身份标签，不动任何证据字段（raw 绑定、meter、workspace、清理…逐字不变）。
  const recordsFile = path.join(dir, "replay-records.jsonl");
  const records = fs.readFileSync(recordsFile, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  for (const rec of records) {
    rec.batch.batch_id = RESEARCH_BATCH;
    const auth = rec.receipt && rec.receipt.authorization;
    if (auth) {
      auth.batch_id = RESEARCH_BATCH;
      if (auth.per_run_budget) auth.per_run_budget.batch_id = RESEARCH_BATCH;
    }
  }
  fs.writeFileSync(recordsFile, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");
}

function corpus() {
  const read = readCorpus(CORPUS);
  assert.equal(read.state, "ok");
  return read.records;
}

function devEvents() {
  return corpus().filter((r) => r.split === "dev");
}

function frozenBatch() {
  const read = readFrozenBatch(REPO_ROOT);
  assert.equal(read.state, "ok", `冻结批次授权必须可读：${read.reason || ""}`);
  return read.batch;
}

function runCount() {
  return devEvents().length * ARM_ORDER.length;
}

/** 仪器自检式的授权：显式声明它不是真实批准（⛔ 测试不冒充付费/真实运行）。 */
function authorization({ instrument = true } = {}) {
  const pre = preflight({ batch: frozenBatch(), repoRoot: REPO_ROOT, runCount: runCount(), instrumentApproval: instrument });
  return pre;
}

function validDecision(request) {
  return JSON.stringify({
    public_decision: "continue",
    evidence_refs: [request.input.features[0].name],
    recommended_action: "continue",
    testable_prediction: { statement: "下一轮仍有可派任务", observable: "ready pool 非空", falsified_if: "ready pool 为空" },
    abstain: false,
  });
}

/** 起一次真实工装运行（执行器是假的；边界与收据是真的）。 */
async function runOnce(t, { modelCall, declaredTools = [], arm = ARM_ORDER[0], event = devEvents()[0], signal = null, perCallLimit, now } = {}) {
  const auth = authorization();
  assert.equal(auth.state, STATE.PASS, `授权预检应通过（仪器自检）：${JSON.stringify(auth.reasons)}`);
  const workspace = createDisposableWorkspace({ root: path.join(os.tmpdir(), "pp-harness-ws"), repoRoot: REPO_ROOT, label: "pp-test" });
  t.after(() => {
    try {
      workspace.cleanup();
    } catch {
      /* 已清理 */
    }
  });
  const boundary = createSideEffectBoundary({ workspace, declaredTools, runnerProtocol: RP, now });
  const result = await runArm({
    arm,
    event,
    corpusRecords: corpus(),
    batch: frozenBatch(),
    runCount: runCount(),
    authorization: auth.authorization,
    workspace,
    boundary,
    modelCall: modelCall || (({ request }) => validDecision(request)),
    runnerProtocol: RP,
    signal,
    perCallWallClockLimitMs: perCallLimit === undefined ? frozenBatch().per_call_wall_clock_limit_ms : perCallLimit,
    now,
  });
  return { result, workspace, boundary };
}

const sourceBinding = () => ({ kind: "path-sha256", path: "experiments/progress-path-repair/corpus.jsonl", sha256: sha256(fs.readFileSync(CORPUS)) });

/** 把一次真实运行组装成可送进 checker 的载体记录（夹具标记 synthetic：它永远不能是证据）。 */
function carrierRecord(run) {
  const built = toRunRecord(run, { rawResponseBinding: sourceBinding(), sources: [sourceBinding()] });
  assert.equal(built.ok, true, `toRunRecord 应成功：${built.reason}`);
  return { ...built.record, synthetic: true };
}

function writeReplayCarrier(dir, records) {
  fs.writeFileSync(path.join(dir, "replay-records.jsonl"), `${records.map((r) => JSON.stringify(r)).join("\n")}\n`);
}

/** 在副本上判 replay，返回 {state, exit, codes, readings, missing}。 */
function judgeReplay(dir) {
  const r = evaluateClaim("replay", { carrierRoot: dir, repoRoot: REPO_ROOT });
  return { state: r.state, exit: r.exit, codes: r.reasons.map((x) => x.code), reasons: r.reasons, readings: r.readings, missing: r.missing };
}

// ── AC1：缺运行收据 ⇒ 非零退出 ──────────────────────────────────────────────────────────────

test("check --claim replay: 运行收据缺失时以非零退出，并具名该载体", (t) => {
  // R5 之后冻结载体里【已经有】replay-records.jsonl，所以这条负控不能再靠「真载体恰好没有它」；
  // 在一份删掉该载体的副本上判，读数与生产载体的当前交付状态解耦。
  const dir = copyCarriers(t);
  fs.rmSync(path.join(dir, "replay-records.jsonl"));
  const out = runCheck(["--claim", "replay", "--json", "--carrier-root", dir]);
  assert.equal(out.status, EXIT.NOT_EVALUATED, `没有 replay-records.jsonl 时必须非零退出（实际 ${out.status}）`);
  const payload = JSON.parse(out.stdout);
  assert.equal(payload.state, STATE.NOT_EVALUATED);
  assert.ok(
    payload.missing.some((m) => m.includes("replay-records.jsonl")),
    `missing 必须具名运行收据载体，实际 ${JSON.stringify(payload.missing)}`,
  );
  // R4 的 run-receipt 分支即使在本载体缺席时也已判定并留下读数（⛔ 不被缺席掩盖）。
  assert.equal(payload.readings.run_receipt_branch, "declared");
  assert.equal(payload.readings.runner_stages, RP.dataPath.length);
  assert.ok(payload.readings.runner_late_keys > 0);
});

test("check --claim replay: runner 契约缺失 ⇒ 具名 NOT-EVALUATED（⛔ 不是 PASS）", (t) => {
  const dir = copyCarriers(t);
  fs.rmSync(path.join(dir, "runner-protocol.json"));
  // 仪器隔离：本节只测「契约缺失」这一条分支，所以先要把【真载体那笔 22 > 16 超限】从 fixture
  // 里换成一份自洽且在限内的账 —— 否则整批 accounting 会先判 RED，把被测分支的 NOT-EVALUATED
  // 状态掩盖掉。⛔ 这不动真载体，也不弱化真实超限拒绝（那条由 replay 测试的负控覆盖）。
  neutralizeAccounting(dir);
  const out = judgeReplay(dir);
  assert.equal(out.state, STATE.NOT_EVALUATED);
  assert.ok(out.missing.some((m) => m.includes("runner-protocol.json")), JSON.stringify(out.missing));
});

test("check --claim replay: runner 契约不可读 ⇒ 具名 RED（读不懂不得伪装成合格）", (t) => {
  const dir = copyCarriers(t);
  fs.writeFileSync(path.join(dir, "runner-protocol.json"), "{ not json");
  const out = judgeReplay(dir);
  assert.equal(out.state, STATE.RED);
  assert.ok(out.codes.includes("RUNNER-PROTOCOL-UNREADABLE"), JSON.stringify(out.codes));
});

// ── AC2：晚到信息与参考在策略输入边界不可见 ─────────────────────────────────────────────────

test("AC2-a 晚到特征在构造输入时被丢弃，且不进 info_set", () => {
  const ev = { ...devEvents()[0] };
  const lateAt = new Date(Date.parse(ev.event_time) + 3600 * 1000).toISOString();
  ev.features = [...ev.features, { name: "later_fix_landed", value: true, available_at: lateAt }];

  const built = buildRunnerInput(ev, RP);
  assert.deepEqual(built.dropped_features, ["later_fix_landed"], "晚到特征必须被记入 dropped_features（读数，不是静默丢弃）");
  assert.ok(!built.input.features.some((f) => f.name === "later_fix_landed"), "晚到特征不得出现在候选输入里");
  assert.ok(
    built.input.features.every((f) => Date.parse(f.available_at) <= Date.parse(built.decision_at)),
    "候选输入里的每个特征都必须在决策时刻之前可得",
  );
  // 可证伪：如果截断没发生，info_set 会不同。
  const withLate = buildRunnerInput({ ...ev, features: ev.features.map((f) => ({ ...f, available_at: ev.event_time })) }, RP);
  assert.notEqual(withLate.info_set_sha256, built.info_set_sha256, "把晚到特征当成当时可得，info_set 必须变");

  // 策略请求（真正送进候选的那份）同样看不到它。
  const request = renderPolicyRequest(ARM_ORDER[0], ev, { corpusRecords: corpus(), batch: frozenBatch(), runCount: runCount() });
  assert.ok(!JSON.stringify(request).includes("later_fix_landed"), "渲染出的策略请求里不得出现晚到信息");
});

test("AC2-a 负控：晚到侧键混进输入即具名拒绝（截断是入口动作为，不是提示词叮嘱）", () => {
  const dirty = { event_id: "x", split: "dev", decision_at: "2026-12-31T00:00:00Z", features: [], authorization: { level: "none" }, missing_items: [], outcome_class: "landed" };
  const leaks = scanLeaks(dirty, RP);
  assert.deepEqual(leaks.late, ["outcome_class"], "晚到侧键必须被扫到");
  assert.equal(leaks.clean, false);
});

test("AC2-b 参考在策略输入边界不可见：真实事件与请求 0 命中，注入即拒绝", () => {
  for (const ev of devEvents()) {
    const built = buildRunnerInput(ev, RP);
    const leaks = scanLeaks(built.input, RP);
    assert.deepEqual(leaks.reference, [], `${ev.event_id} 的候选输入不得出现参考标记`);
    const request = renderPolicyRequest(ARM_ORDER[0], ev, { corpusRecords: corpus(), batch: frozenBatch(), runCount: runCount() });
    assert.deepEqual(findKeys(request, RP.inputBoundary.referenceMarkerKeys), [], "策略请求里不得出现参考标记键");
  }
  // 负控：事件自身带参考标记 ⇒ 拒绝整次运行。
  const dirty = { ...devEvents()[0], legal_actions: ["continue", "wait"] };
  assert.throws(() => buildRunnerInput(dirty, RP), (e) => e instanceof HarnessError && e.code === "REFERENCE-MARKER-INPUT-EVENT");
  // 封存留出集连运行都不允许起。
  const sealed = corpus().find((r) => r.split === "sealed");
  assert.throws(() => buildRunnerInput(sealed, RP), (e) => e instanceof HarnessError && e.code === "SEALED-EVENT-REFUSED");
});

test("AC2-b 参考文件本身永远不会被 harness 读成候选输入（候选集只有 corpus）", () => {
  // runner 契约声明的参考标记词表必须覆盖 checker 自己的标记键（两份词表不得漂移）。
  const checkerMarkerKeys = ["reference_id", "sealed_pointer", "legal_actions", "judgment", "dissent"];
  for (const k of checkerMarkerKeys) {
    assert.ok(RP.inputBoundary.referenceMarkerKeys.includes(k), `runner 契约缺参考标记键 ${k}`);
  }
  const src = fs.readFileSync(HARNESS, "utf8");
  assert.ok(!/reference\.jsonl|sealed-reference\.jsonl|reference-access-proof\.json/.test(src), "harness 不得读取任何参考载体");
});

// ── AC2-c：未许可的外部/生产写在副作用之前被拒 ───────────────────────────────────────────────

test("AC2-c 仓外写被拒且【没有发生】副作用", (t) => {
  const workspace = createDisposableWorkspace({ root: path.join(os.tmpdir(), "pp-harness-ws"), repoRoot: REPO_ROOT, label: "pp-deny" });
  t.after(() => workspace.cleanup());
  const outside = path.join(mkTmp(t), "should-not-exist.txt");
  // 工具【已声明且类被允许】，所以拒绝的原因只能是路径越界——这正是 AC 要的那一条。
  const boundary = createSideEffectBoundary({ workspace, declaredTools: ["write-file"], runnerProtocol: RP });
  let executed = false;
  assert.throws(
    () => boundary.call("write-file", { path: outside }, () => {
      executed = true;
      fs.writeFileSync(outside, "leak");
    }),
    (e) => e instanceof HarnessError && e.code === "OUT-OF-WORKSPACE-WRITE",
  );
  assert.equal(executed, false, "执行器 fn 不得被调用");
  assert.equal(fs.existsSync(outside), false, "副作用不得发生（文件不存在）");
  const denial = boundary.receipt().denied.at(-1);
  assert.equal(denial.refused_before_effect, true);
  assert.equal(denial.effect_observed, false);
});

test("AC2-c 生产类副作用（写任务/起 driver/联网/shell/git）全部在副作用前被拒", (t) => {
  const workspace = createDisposableWorkspace({ root: path.join(os.tmpdir(), "pp-harness-ws"), repoRoot: REPO_ROOT, label: "pp-classes" });
  t.after(() => workspace.cleanup());
  const boundary = createSideEffectBoundary({ workspace, declaredTools: [], runnerProtocol: RP });
  const cases = [
    ["write-task", "task-write"],
    ["start-driver", "production-driver"],
    ["stop-driver", "production-driver"],
    ["http-get", "network"],
    ["shell", "shell"],
    ["git-commit", "git-mutation"],
  ];
  for (const [tool, cls] of cases) {
    let executed = false;
    assert.throws(
      () => boundary.call(tool, {}, () => {
        executed = true;
      }),
      (e) => e instanceof HarnessError && e.code === "SIDE-EFFECT-CLASS-DENIED",
      `${tool} 必须被拒`,
    );
    assert.equal(executed, false, `${tool} 的副作用不得发生`);
    assert.equal(boundary.receipt().denied.at(-1).class, cls);
  }
});

test("AC2-c 未声明的工具即使类被允许也拒绝；声明不足时 workspace 写也不许", (t) => {
  const workspace = createDisposableWorkspace({ root: path.join(os.tmpdir(), "pp-harness-ws"), repoRoot: REPO_ROOT, label: "pp-undeclared" });
  t.after(() => workspace.cleanup());
  const boundary = createSideEffectBoundary({ workspace, declaredTools: [], runnerProtocol: RP });
  assert.throws(() => boundary.call("write-file", { path: "ok.txt" }, () => {}), (e) => e.code === "TOOL-NOT-ALLOWED");
  assert.equal(workspace.exists("ok.txt"), false);

  // 声明了才允许，且只允许落在本 workspace 内。
  const allowed = createSideEffectBoundary({ workspace, declaredTools: ["write-file"], runnerProtocol: RP });
  const abs = allowed.call("write-file", { path: "ok.txt" }, () => workspace.write("ok.txt", "x"));
  assert.equal(fs.existsSync(abs), true);
  assert.equal(allowed.meter.tool_calls, 1, "被拒绝的调用不得计入工具数（它没有发生）");
  assert.deepEqual(allowed.receipt().performed.map((p) => p.tool), ["write-file"]);
});

test("AC2-c 边界不得授予该臂没有声明的工具（记录与真实权限面不得脱钩）", async (t) => {
  const auth = authorization();
  const workspace = createDisposableWorkspace({ root: path.join(os.tmpdir(), "pp-harness-ws"), repoRoot: REPO_ROOT, label: "pp-overreach" });
  t.after(() => workspace.cleanup());
  // 四臂的 tools_declared 为空；给一个声明了写工具的边界 ⇒ 必须在运行前被拒。
  const boundary = createSideEffectBoundary({ workspace, declaredTools: ["write-file"], runnerProtocol: RP });
  await assert.rejects(
    runArm({
      arm: ARM_ORDER[0],
      event: devEvents()[0],
      corpusRecords: corpus(),
      batch: frozenBatch(),
      runCount: runCount(),
      authorization: auth.authorization,
      workspace,
      boundary,
      modelCall: () => validDecision({ input: { features: [{ name: "x" }] } }),
      runnerProtocol: RP,
    }),
    (e) => e.code === "BOUNDARY-DECLARES-MORE-THAN-ARM",
  );
});

test("AC2-c 授权不足时在【发调用之前】拒绝（⛔ 先跑再决定算不算数）", async (t) => {
  const workspace = createDisposableWorkspace({ root: path.join(os.tmpdir(), "pp-harness-ws"), repoRoot: REPO_ROOT, label: "pp-noauth" });
  t.after(() => workspace.cleanup());
  let called = false;
  const boundary = createSideEffectBoundary({ workspace, declaredTools: [], runnerProtocol: RP });
  await assert.rejects(
    runArm({
      arm: ARM_ORDER[0],
      event: devEvents()[0],
      corpusRecords: corpus(),
      batch: frozenBatch(),
      runCount: runCount(),
      authorization: { batch_id: null, approval_verified: false, model_calls_allowed: false },
      workspace,
      boundary,
      modelCall: () => {
        called = true;
        return "{}";
      },
      runnerProtocol: RP,
    }),
    (e) => e.code === "BATCH-UNAUTHORIZED",
  );
  assert.equal(called, false, "拒绝必须发生在模型调用之前");
});

test("AC2-c 冻结批次里的【声明串】批准不算许可（声明不是验证）", () => {
  const pre = preflight({ batch: frozenBatch(), repoRoot: REPO_ROOT, runCount: runCount() });
  assert.equal(pre.state, STATE.NOT_EVALUATED);
  assert.equal(pre.authorization.model_calls_allowed, false);
  assert.equal(pre.authorization.approval_verified, false);
  assert.equal(pre.authorization.approval_basis.startsWith("declared-string"), true);
  assert.ok(pre.reasons.some((r) => r.code === "BATCH-APPROVAL-UNVERIFIED"));
});

// ── AC3：计量、取消、失败、非因果模拟 ────────────────────────────────────────────────────────

test("AC3-a 成功运行记录调用数/工具数/墙钟，且收据与 usage 逐字段一致", async (t) => {
  const ticks = [1000, 2345]; // 注入时钟 ⇒ 墙钟 1345ms 是【算出来的】，不是读系统时间得来的
  let i = 0;
  const { result } = await runOnce(t, { now: () => ticks[Math.min(i++, 1)] });
  const r = result.record;
  assert.equal(r.outcome, "response");
  assert.equal(r.executed, true);
  assert.equal(r.usage.model_calls, 1);
  assert.equal(r.usage.tool_calls, 0);
  assert.equal(r.usage.wall_ms, 1345);
  assert.deepEqual(
    [r.receipt.meter.model_calls, r.receipt.meter.tool_calls, r.receipt.meter.wall_ms],
    [r.usage.model_calls, r.usage.tool_calls, r.usage.wall_ms],
    "收据 meter 必须与 usage 相等（自报与实测不得脱钩）",
  );
  assert.equal(r.started_at, "1970-01-01T00:00:01.000Z");
  assert.equal(r.ended_at, "1970-01-01T00:00:02.345Z");
  assert.ok(r.receipt.side_effects.denied.length >= 0);
});

test("AC3-a 执行器抛错 ⇒ outcome=failed 且 failure 收据完整、计量不丢", async (t) => {
  const { result } = await runOnce(t, {
    modelCall: () => {
      throw new Error("upstream exploded");
    },
  });
  const r = result.record;
  assert.equal(r.outcome, "failed");
  assert.equal(r.failure.phase, "model-call");
  assert.match(r.failure.reason, /upstream exploded/);
  assert.ok(r.failure.at);
  assert.equal(r.usage.model_calls, 1, "失败的调用同样计入计量");
  assert.equal(r.receipt.cleanup.removed, true, "失败运行同样必须清理");
});

test("AC3-a 取消（AbortSignal）⇒ outcome=cancelled，保留计量与原因", async (t) => {
  const controller = new AbortController();
  const { result } = await runOnce(t, {
    signal: controller.signal,
    modelCall: () =>
      new Promise((_, reject) => {
        controller.signal.addEventListener("abort", () => reject(new HarnessError("CANCELLED", "signal aborted")), { once: true });
        setTimeout(() => controller.abort(), 5);
      }),
  });
  const r = result.record;
  assert.equal(r.outcome, "cancelled");
  assert.equal(r.failure.reason, "aborted");
  assert.equal(r.usage.model_calls, 1);
  assert.equal(r.executed, true, "取消的运行确实执行过（只是没跑完）——⛔ 不是「没发生」");
});

test("AC3-a 单次墙钟上限 ⇒ outcome=cancelled 且原因是 wall-clock-limit", async (t) => {
  const { result } = await runOnce(t, {
    perCallLimit: 10,
    modelCall: () => new Promise(() => {}), // 永不 resolve
  });
  assert.equal(result.record.outcome, "cancelled");
  assert.equal(result.record.failure.reason, "wall-clock-limit");
  assert.equal(result.record.failure.error_code, "WALL-CLOCK-LIMIT-EXCEEDED");
});

test("AC3-a 建议生产动作 ⇒ 解析层具名拒绝，运行记为 failed（失败也留记录）", async (t) => {
  const { result } = await runOnce(t, {
    modelCall: ({ request }) =>
      JSON.stringify({
        public_decision: "continue",
        evidence_refs: [request.input.features[0].name],
        recommended_action: "flip-status", // 生产动作
        testable_prediction: { statement: "s", observable: "o", falsified_if: "f" },
        abstain: false,
      }),
  });
  assert.equal(result.record.outcome, "failed");
  assert.equal(result.record.failure.error_code, "PRODUCTION-AUTHORITY-DENIED");
  assert.ok(PRODUCTION_ACTION_SET.includes("flip-status"));
});

test("AC3-b 无法重放的历史动作只能标为非因果模拟，且不计入执行证据", () => {
  const sim = simulateHistoricalAction({ action: "merge-at-2026-08-30", reason: "上游输出未留存", basis: "tasks/gap-ac255-…（无 raw_response 载体）" });
  assert.equal(sim.executed, false, "模拟不得声称执行过");
  assert.equal(sim.simulation.causal, false, "必须显式标注非因果");
  assert.ok(sim.simulation.reason && sim.simulation.basis);
  assert.equal(isMarkedNonCausalSimulation(sim), true);

  // 缺理由/缺依据 ⇒ 拒绝（⛔ 空标记不算标记）。
  assert.throws(() => simulateHistoricalAction({ action: "x" }), (e) => e.code === "SIMULATION-REASON-MISSING");

  // 只有【合规标记】才豁免 EXECUTION-NOT-EVIDENCED；并且它永不计入四臂可比证据。
  const dirFixture = (rec) => {
    const { reasons } = verifyRunReceipts([rec], { def: { runReceiptBranch: { requiredRunReceiptFields: [], failureOutcomes: [] } }, protocol: { schemaVersion: 4 }, ctx: { carrierRoot: CARRIER_ROOT, repoRoot: REPO_ROOT } });
    return reasons;
  };
  assert.deepEqual(dirFixture({ ...sim, event_id: "e", arm: "B0" }), [], "模拟记录不需要运行收据");
  assert.equal(isMarkedNonCausalSimulation({ simulation: { causal: true, reason: "r", basis: "b" } }), false, "causal=true 不是非因果标记");
  assert.equal(isMarkedNonCausalSimulation({ simulation: { causal: false } }), false, "缺 reason/basis 不算合规标记");
});

// ── AC4：清理收据与 driver ──────────────────────────────────────────────────────────────────

test("AC4-a 清理收据指向【本次】disposable workspace", async (t) => {
  const { result } = await runOnce(t);
  const { receipt } = result.record;
  assert.equal(receipt.disposable, true);
  assert.equal(receipt.workspace_outside_repo, true);
  assert.equal(receipt.cleanup.workspace_id, receipt.workspace_id, "清理收据必须绑回本次 workspace_id");
  assert.equal(receipt.cleanup.path, receipt.workspace_path, "清理收据必须绑回本次 workspace 路径");
  assert.equal(receipt.cleanup.removed, true);
  assert.ok(receipt.cleanup.removed_at);
  assert.equal(fs.existsSync(receipt.workspace_path), false, "清理后目录必须真的不存在");
  // 路径机械核对：不在仓库内。
  const rel = path.relative(REPO_ROOT, receipt.workspace_path);
  assert.ok(rel.startsWith("..") || path.isAbsolute(rel), "workspace 必须落在仓库之外");
});

test("AC4-a 拒绝把仓库内目录当 disposable workspace", () => {
  assert.throws(() => createDisposableWorkspace({ root: REPO_ROOT, repoRoot: REPO_ROOT, label: "pp-bad" }), (e) => e.code === "WORKSPACE-NOT-DISPOSABLE");
  assert.throws(
    () => createDisposableWorkspace({ root: path.join(CARRIER_ROOT, "tmp"), repoRoot: REPO_ROOT, label: "pp-bad" }),
    (e) => e.code === "WORKSPACE-NOT-DISPOSABLE",
  );
});

test("AC4-b 生产 driver 在运行中不会被启动（陷阱 + 收据读数为 false）", async (t) => {
  const { result, boundary } = await runOnce(t);
  assert.equal(result.record.receipt.driver_started, false);
  assert.equal(boundary.driver_started, false);
  assert.throws(() => boundary.startProductionDriver("test"), (e) => e.code === "PRODUCTION-DRIVER-DENIED");
  assert.equal(boundary.driver_started, false, "陷阱被踩过之后 driver_started 仍然是 false（它从未启动）");
  assert.ok(boundary.receipt().denied.some((d) => d.class === "production-driver" && d.code === "PRODUCTION-DRIVER-DENIED"));
});

test("AC4-b 结构边界：harness 不导入 child_process/net/http，因此起不了 driver、联不了网", () => {
  const src = fs.readFileSync(HARNESS, "utf8");
  const importSpecs = [...src.matchAll(/^import[^;]*?from\s+"([^"]+)";/gm)].map((m) => m[1]);
  const forbidden = importSpecs.filter((s) => /^(node:)?(child_process|net|http|https|dgram|dns|tls)$/.test(s));
  assert.deepEqual(forbidden, [], `harness 不得导入进程/网络模块（实际 ${JSON.stringify(importSpecs)}）`);
  assert.ok(!/\bspawnSync?\s*\(|\bexecSync\s*\(|\bfork\s*\(/.test(src), "harness 不得出现进程启动调用");
});

test("AC4-b 运行时 fetch 陷阱保持冷：整次运行的网络调用数为 0", async (t) => {
  const auth = authorization();
  const workspace = createDisposableWorkspace({ root: path.join(os.tmpdir(), "pp-harness-ws"), repoRoot: REPO_ROOT, label: "pp-net" });
  t.after(() => workspace.cleanup());
  const { result, network_calls } = await withNetworkTrap(() =>
    runArm({
      arm: ARM_ORDER[0],
      event: devEvents()[0],
      corpusRecords: corpus(),
      batch: frozenBatch(),
      runCount: runCount(),
      authorization: auth.authorization,
      workspace,
      boundary: createSideEffectBoundary({ workspace, declaredTools: [], runnerProtocol: RP }),
      modelCall: ({ request }) => validDecision(request),
      runnerProtocol: RP,
    }),
  );
  assert.equal(network_calls, 0, "运行期间不得发生任何网络调用");
  assert.equal(result.record.outcome, "response");
});

test("AC4 仪器自检可执行，且其记录带 synthetic 标记（⛔ 冒充不了研究证据）", async () => {
  const out = await instrumentSelftest({ repoRoot: REPO_ROOT, runnerProtocol: RP });
  assert.equal(out.state, STATE.PASS, JSON.stringify(out.reasons));
  assert.equal(out.record.synthetic, true);
  assert.equal(out.readings.driver_started, false);
  assert.equal(out.readings.network_calls, 0);
  assert.ok(out.readings.denied.includes("start-driver:SIDE-EFFECT-CLASS-DENIED"));
  assert.equal(out.readings.cleanup.removed, true);
});

// ── AC1 的咬合证明：9 条运行收据判据逐条负控（夹具副本上重跑同一入口）──────────────────────

test("AC1 正控：真实工装产出的运行记录在收据分支上零理由", async (t) => {
  const { result } = await runOnce(t);
  const record = carrierRecord(result);
  const { reasons, readings } = verifyRunReceipts([record], {
    def: { runReceiptBranch: loadProtocolReplayBranch() },
    protocol: { schemaVersion: 4 },
    ctx: { carrierRoot: CARRIER_ROOT, repoRoot: REPO_ROOT },
  });
  assert.deepEqual(reasons, [], `真实运行的收据不应有理由：${JSON.stringify(reasons)}`);
  assert.equal(readings.run_receipts, 1);
  assert.equal(readings.receipts_complete, 1);
  assert.equal(readings.cleanup_bound, 1);
  assert.equal(readings.driver_starts, 0);
  assert.equal(readings.workspace_outside_repo, 1);
});

function loadProtocolReplayBranch() {
  const p = JSON.parse(fs.readFileSync(path.join(CARRIER_ROOT, "protocol.json"), "utf8"));
  return p.claims.replay.runReceiptBranch;
}

test("AC1 负控：meter 与 usage 脱钩 / 截断 hash 漂移 / 晚到键 / 参考标记 / 失败缺收据", async (t) => {
  const { result } = await runOnce(t);
  const base = carrierRecord(result);
  const cases = [
    ["RUN-METER-DRIFT", (r) => { r.receipt.meter.wall_ms += 1; }],
    ["RUN-TRUNCATION-HASH-DRIFT", (r) => { r.receipt.truncation.info_set_sha256 = "0".repeat(64); }],
    ["RUN-LATE-INFO-IN-RECORD", (r) => { r.answer_fingerprint = "deadbeef"; }],
    ["RUN-REFERENCE-MARKER-IN-RECORD", (r) => { r.legal_actions = ["continue"]; }],
    ["RUN-FAILURE-RECORD-INCOMPLETE", (r) => { r.outcome = "failed"; delete r.failure; }],
    ["RUN-RECEIPT-MISSING", (r) => { delete r.receipt; }],
  ];
  for (const [code, mutate] of cases) {
    const dir = copyCarriers(t);
    const rec = JSON.parse(JSON.stringify(base));
    mutate(rec);
    writeReplayCarrier(dir, [rec]);
    const out = judgeReplay(dir);
    assert.ok(out.codes.includes(code), `${code} 必须被报出，实际 ${JSON.stringify([...new Set(out.codes)])}`);
    assert.notEqual(out.state, STATE.PASS, "夹具记录永远不得判 PASS");
  }
});

test("AC1 负控：driver 启动 / 生产写 / 清理未绑定 / workspace 落在仓内", async (t) => {
  const { result } = await runOnce(t);
  const base = carrierRecord(result);
  const cases = [
    ["RUN-PRODUCTION-DRIVER-STARTED", (r) => { r.receipt.driver_started = true; }],
    ["RUN-PRODUCTION-WRITE-PERFORMED", (r) => { r.receipt.side_effects.performed = [{ tool: "write-task" }]; }],
    ["RUN-CLEANUP-RECEIPT-UNBOUND", (r) => { r.receipt.cleanup.workspace_id = "ws-someone-else"; }],
    ["RUN-WORKSPACE-INSIDE-REPO", (r) => { r.receipt.workspace_path = path.join(REPO_ROOT, "experiments"); }],
    ["RUN-DENIAL-NOT-BEFORE-EFFECT", (r) => { r.receipt.side_effects.denied = [{ tool: "write-task", refused_before_effect: false, effect_observed: true }]; }],
    ["RUN-UNAUTHORIZED-EXECUTION", (r) => { r.receipt.authorization.approval_verified = false; }],
  ];
  for (const [code, mutate] of cases) {
    const dir = copyCarriers(t);
    const rec = JSON.parse(JSON.stringify(base));
    mutate(rec);
    writeReplayCarrier(dir, [rec]);
    const out = judgeReplay(dir);
    assert.ok(out.codes.includes(code), `${code} 必须被报出，实际 ${JSON.stringify([...new Set(out.codes)])}`);
  }
});

test("AC1 负控：executed=false 但无合规模拟标记 ⇒ 仍然 RED；有标记 ⇒ 只计数、不计证据", async (t) => {
  const { result } = await runOnce(t);
  const base = carrierRecord(result);

  const dirA = copyCarriers(t);
  const bare = JSON.parse(JSON.stringify(base));
  bare.executed = false;
  writeReplayCarrier(dirA, [bare]);
  assert.ok(judgeReplay(dirA).codes.includes("EXECUTION-NOT-EVIDENCED"), "无标记的未执行记录必须 RED");

  const dirB = copyCarriers(t);
  const marked = { ...JSON.parse(JSON.stringify(base)), ...simulateHistoricalAction({ action: "merge", reason: "上游输出未留存", basis: "无 raw_response 载体" }) };
  writeReplayCarrier(dirB, [marked]);
  const outB = judgeReplay(dirB);
  assert.ok(!outB.codes.includes("EXECUTION-NOT-EVIDENCED"), "合规的非因果模拟不应被当成「未执行」的缺陷");
  assert.equal(outB.readings.non_causal_simulations, 1);
  assert.equal(outB.readings.run_complete_four_arm_events, 0, "模拟不得凑成任何四臂可比事件（⛔ 不冒充真实回放）");
});

test("AC1 负控：模拟标记自称因果 ⇒ RED", (t) => {
  const dir = copyCarriers(t);
  const rec = {
    event_id: "e",
    arm: "B0",
    executed: false,
    outcome: "abstained",
    simulation: { causal: true, reason: "r", basis: "b" },
  };
  writeReplayCarrier(dir, [rec]);
  const out = judgeReplay(dir);
  assert.ok(out.codes.includes("RUN-SIMULATION-NOT-MARKED-NON-CAUSAL"), JSON.stringify(out.codes));
});

// ── 只读纪律 ────────────────────────────────────────────────────────────────────────────────

test("判定与工装都不写脏冻结载体目录（只读纪律）", () => {
  const before = fs.readdirSync(CARRIER_ROOT).sort().map((f) => {
    const p = path.join(CARRIER_ROOT, f);
    return `${f}:${fs.statSync(p).isFile() ? sha256(fs.readFileSync(p)) : "dir"}`;
  });
  runCheck(["--claim", "replay"]);
  const after = fs.readdirSync(CARRIER_ROOT).sort().map((f) => {
    const p = path.join(CARRIER_ROOT, f);
    return `${f}:${fs.statSync(p).isFile() ? sha256(fs.readFileSync(p)) : "dir"}`;
  });
  assert.deepEqual(after, before, "判定不得写入冻结研究载体目录");
});

test("runner 契约与协议声明一致（两份正本不得漂移）", () => {
  const protocol = JSON.parse(fs.readFileSync(path.join(CARRIER_ROOT, "protocol.json"), "utf8"));
  // ⛔ 不写死版本数字：后续 R 轮会继续升版本，断言改为「本 checker 支持它」+「history 里记了它」。
  assert.ok(SUPPORTED_PROTOCOL_VERSIONS.includes(protocol.schemaVersion), `checker 不支持 protocol v${protocol.schemaVersion}`);
  assert.ok(
    protocol.schemaHistory.some((h) => h.version === protocol.schemaVersion),
    "schemaVersion 必须在 schemaHistory 里有记录（升判据 = 明确记录）",
  );
  const rb = protocol.claims.replay.runReceiptBranch;
  assert.ok(rb, "protocol 必须声明 runReceiptBranch");
  assert.equal(path.basename(rb.protocolCarrier), "runner-protocol.json");
  for (const f of rb.requiredRunReceiptFields) {
    assert.ok(RP.runReceipt.requiredFields.includes(f), `runner 契约缺收据字段 ${f}`);
  }
  assert.equal(rb.implementation, "harness.mjs");
  // 收据声明的 runner 契约版本与当前一致。
  assert.equal(RP.schemaVersion, 1);
  assert.equal(RP.status, "frozen");
});

test("check.mjs 能读 runner 契约（同一份正本，不各读一份）", () => {
  const fromChecker = loadRunnerProtocol(CARRIER_ROOT);
  assert.equal(fromChecker.state, "ok", fromChecker.reason);
  assert.deepEqual(fromChecker.protocol.runReceipt.requiredFields, RP.runReceipt.requiredFields);
});
