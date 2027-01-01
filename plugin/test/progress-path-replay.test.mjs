// @test-group engine
// progress-path-replay.test.mjs — R5 回放执行端（gap-progress-path-replay-experiment / GOAL-933 / AC-1118）。
//
// 这组测试**不发起任何模型调用**：执行器一律是注入的桩或必失败的桩，因此它证明的是
// 「执行端在什么条件下会/不会发出调用」以及「一条记录该带什么」，⛔ 不是「回放跑过了」。
//
// AC2：无独立付费模型授权 ⇒ preflight 阻止付费调用 + 具名 NOT-EVALUATED 理由 + 封存留出集一条不查。
// AC3：获准记录逐臂保留输出 / 耗时 / 错误 / 弃答 / 实际成本 / 输入摘要；**运行计划不能顶替运行结果**。
// AC4：策略候选读不到独立 reference；独立 judge 输入与原运行记录可追溯关联。
//
// 运行：node --test plugin/test/progress-path-replay.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  APPROVAL_CARRIER_REL,
  CONFINEMENT_ARGS,
  JUDGE_INPUTS_REL,
  executeReplay,
  buildJudgeInputs,
  createStubExecutor,
  executorArgv,
  loadApprovalBinding,
  planReplay,
  preflightReplay,
} from "../../experiments/progress-path-repair/run-replay.mjs";
import {
  loadRunnerProtocol,
  preflight as harnessPreflight,
  scanLeaks,
} from "../../experiments/progress-path-repair/harness.mjs";
import {
  ARM_ORDER,
  loadPolicySchema,
  readCorpus,
  readFrozenBatch,
  renderPolicyRequest,
} from "../../experiments/progress-path-repair/policies.mjs";
import { loadProtocol, sha256, verifyBinding, verifyReplayJudgeBranch, visibleSnapshotHash } from "../../experiments/progress-path-repair/check.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CARRIER_ROOT = path.join(REPO_ROOT, "experiments", "progress-path-repair");

// ── 工具 ────────────────────────────────────────────────────────────────────────────────────

function mkTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ppr5-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** 造一个最小 repoRoot：只有被 preflight 读的那几样，其余缺席（缺席本身也是被测行为）。 */
function miniRepo(t, { withApproval = true, approvalText = null, table = null } = {}) {
  const root = mkTmp(t);
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "experiments", "progress-path-repair"), { recursive: true });
  const real = fs.readFileSync(path.join(REPO_ROOT, APPROVAL_CARRIER_REL), "utf8");
  const bytes = Buffer.from(approvalText === null ? real : approvalText, "utf8");
  if (withApproval) fs.writeFileSync(path.join(root, APPROVAL_CARRIER_REL), bytes);
  const batch = table || readFrozenBatch(REPO_ROOT).batch;
  const declared = table ? batch.approval_binding : `sha256:${sha256(bytes)}`;
  const lines = [
    "# test task",
    "",
    "## Frozen Batch Authorization",
    "",
    "| 字段 | 值 |",
    "|---|---|",
    `| batch_id | \`${batch.batch_id}\` |`,
    `| approved_at | \`${batch.approved_at}\` |`,
    `| approval_binding | ${declared} |`,
    `| model | \`${batch.model}\` |`,
    `| call_limit | ${batch.call_limit} |`,
    `| tool_call_limit | ${batch.tool_call_limit} |`,
    `| wall_clock_limit_ms | ${batch.wall_clock_limit_ms} |`,
    `| stop_rules | 单次调用超 900000ms 即停；任一臂连续失败 2 次即停 |`,
    `| retry_rules | 每调用最多重试 2 次 |`,
    "",
  ];
  fs.writeFileSync(path.join(root, "tasks", "gap-progress-path-replay-experiment.md"), lines.join("\n"), "utf8");
  return root;
}

/** 计数执行器：记录被调用了几次（⛔ 不发任何真实调用）。 */
function spyExecutor(inner = createStubExecutor()) {
  const calls = [];
  return {
    kind: `spy:${inner.kind}`,
    argv_prefix: inner.argv_prefix,
    calls,
    execute(prompt, ctx) {
      calls.push({ prompt, run: ctx && ctx.request ? ctx.request.event_id : null });
      return inner.execute(prompt, ctx);
    },
  };
}

/** 每个用例自己的原始输出目录 + 绑定基准（⛔ 绝不写进研究载体的 replay-raw/：那会覆盖真实现场）。 */
function rawArea(t) {
  const dir = mkTmp(t);
  return { rawRoot: dir, bindingBase: dir, verifyWith: { repoRoot: dir } };
}

function freshPreflight(t) {
  const root = miniRepo(t);
  fs.copyFileSync(path.join(CARRIER_ROOT, "policy-records.jsonl"), path.join(root, "experiments/progress-path-repair/policy-records.jsonl"));
  return preflightReplay({ repoRoot: root });
}

function corpusDevEvents() {
  const read = readCorpus();
  assert.equal(read.state, "ok");
  return read.records.filter((r) => r.split === "dev");
}

// ── AC2：没有可核授权 ⇒ 一条付费调用都不发 ───────────────────────────────────────────────────

test("AC2: 冻结批次不可读 ⇒ preflight NOT-EVALUATED，执行器一次都没被调用", async (t) => {
  const emptyRepo = mkTmp(t);
  const pre = preflightReplay({ repoRoot: emptyRepo });
  assert.equal(pre.state, "NOT-EVALUATED");
  const codes = pre.reasons.map((r) => r.code);
  assert.ok(codes.includes("BATCH-AUTHORIZATION-UNAVAILABLE"), `具名原因缺失: ${codes.join(",")}`);
  assert.equal(pre.authorization.authorization.model_calls_allowed, false);

  const executor = spyExecutor();
  const res = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: pre, executor });
  assert.equal(executor.calls.length, 0, "预检未通过时执行器不得被调用（先授权、后调用，⛔ 不是跑完再决定算不算数）");
  assert.equal(res.records.length, 0);
  assert.equal(res.stop.code, "PREFLIGHT-NOT-PASS");
  assert.equal(res.readings.model_calls, 0);
});

test("AC2: 批准只有声明串（无载体可重算）⇒ 具名未核，仍不发调用", () => {
  const batch = readFrozenBatch(REPO_ROOT).batch;
  // 声明串 = 「有人说批准过」；harness 按 protocol.authorization.unknownIsNotPermission 判未核。
  const pre = harnessPreflight({
    batch: { ...batch, approval_binding: "sha256:".padEnd(71, "0") },
    repoRoot: REPO_ROOT,
    runCount: 16,
    approvalBinding: null,
  });
  assert.equal(pre.state, "NOT-EVALUATED");
  assert.ok(pre.reasons.some((r) => r.code === "BATCH-APPROVAL-UNVERIFIED"));
  assert.equal(pre.authorization.model_calls_allowed, false);
});

test("AC2: 批准文本被改动一个字节 ⇒ 与声明脱钩，preflight 具名拒绝", (t) => {
  const tampered = miniRepo(t, { approvalText: "2026-12-31 用户授权 R5 的付费模型调用冻结批次（已改）。\n" });
  const binding = loadApprovalBinding({ repoRoot: tampered, declared: readFrozenBatch(REPO_ROOT).batch.approval_binding });
  assert.equal(binding.state, "drift");
  assert.match(binding.reason, /脱钩|≠/);
  // 换成一个「自己声明自己」的批次：载体哈希与声明一致，但文本内容与冻结表数值不符 ⇒ 仍被拒。
  const selfConsistent = fs.readFileSync(path.join(tampered, APPROVAL_CARRIER_REL));
  const miniTable = { ...readFrozenBatch(REPO_ROOT).batch, approval_binding: `sha256:${sha256(selfConsistent)}` };
  const root2 = miniRepo(t, { approvalText: selfConsistent.toString("utf8"), table: miniTable });
  const pre = preflightReplay({ repoRoot: root2 });
  assert.equal(pre.state, "NOT-EVALUATED");
  const codes = pre.reasons.map((r) => r.code);
  assert.ok(
    codes.some((c) => c === "APPROVAL-TEXT-FIELD-MISSING" || c === "APPROVAL-TEXT-TABLE-MISMATCH" || c === "APPROVAL-TEXT-ARM-MISSING"),
    `批准文本重写后必须与冻结表数值/臂清单对账（实测: ${codes.join(",")}）`,
  );
});

test("AC2: 封存留出集一条不查 —— 计划里只有 dev，封存事件渲染即具名拒绝", (t) => {
  const corpusRead = readCorpus();
  const sealed = corpusRead.records.filter((r) => r.split === "sealed");
  assert.ok(sealed.length > 0, "语料里必须有封存事件，否则这条负控是空转");
  const batch = readFrozenBatch(REPO_ROOT).batch;
  for (const ev of sealed) {
    assert.throws(
      () => renderPolicyRequest("B0", ev, { corpusRecords: corpusRead.records, batch, runCount: 16 }),
      (e) => e.code === "HOLDOUT-EVENT-REFUSED",
      `${ev.event_id} 是封存事件，渲染必须具名拒绝`,
    );
  }
  const pre = freshPreflight(t);
  assert.equal(pre.state, "PASS");
  assert.equal(pre.readings.sealed_queried, 0);
  assert.equal(pre.readings.sealed_events_in_corpus, sealed.length);
  assert.ok(pre.plan.every((p) => p.event_split === "dev"));
  assert.equal(pre.plan.length, 16);
});

test("AC2: 预检 PASS 的前提是批准可核（path-sha256 当场重算）", (t) => {
  const pre = freshPreflight(t);
  assert.equal(pre.state, "PASS");
  assert.equal(pre.authorization.authorization.approval_verified, true);
  assert.equal(pre.authorization.authorization.model_calls_allowed, true);
  const binding = loadApprovalBinding({ repoRoot: REPO_ROOT, declared: readFrozenBatch(REPO_ROOT).batch.approval_binding });
  assert.equal(binding.state, "ok");
  assert.deepEqual(binding.binding, {
    kind: "path-sha256",
    path: APPROVAL_CARRIER_REL,
    sha256: readFrozenBatch(REPO_ROOT).batch.approval_binding.replace(/^sha256:/, ""),
  });
  assert.equal(verifyBinding(binding.binding, { repoRoot: REPO_ROOT }).verified, true);
});

// ── AC3：逐臂保留输出 / 耗时 / 错误 / 弃答 / 成本 / 输入摘要 ──────────────────────────────────

test("AC3: 一次四臂运行留下完整记录（输出绑定 / 耗时 / 成本 / 输入摘要 / 收据）", async (t) => {
  const pre = freshPreflight(t);
  const executor = spyExecutor();
  const raw = rawArea(t);
  const res = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: pre, executor, rawRoot: raw.rawRoot, bindingBase: raw.bindingBase });
  assert.equal(res.records.length, 16, "4 开发事件 × 4 臂");
  assert.equal(executor.calls.length, 16);

  const corpusByEvent = new Map(readCorpus().records.map((r) => [r.event_id, r]));
  for (const rec of res.records) {
    assert.equal(rec.executed, true);
    assert.equal(rec.outcome, "response");
    // ① 输出：raw_response 是可当场重算的 path-sha256 绑定。
    assert.equal(rec.raw_response.kind, "path-sha256");
    const v = verifyBinding(rec.raw_response, raw.verifyWith);
    assert.equal(v.verified, true, `${rec.run_id}: ${v.code || ""}`);
    // ② 输入摘要 == 该事件冻结语料的可见快照 hash（跨载体重算，不是自报）。
    assert.equal(rec.info_set_sha256, visibleSnapshotHash(corpusByEvent.get(rec.event_id).features));
    // ③ 耗时 / 实际成本。
    assert.ok(Number.isFinite(rec.usage.wall_ms));
    assert.ok(rec.cost && "total_cost_usd" in rec.cost, `${rec.run_id} 缺实际成本`);
    assert.ok(rec.executor_duration_ms === null || Number.isFinite(rec.executor_duration_ms));
    // ④ 收据：与本次 workspace 绑定、无副作用、driver 未启动。
    assert.equal(rec.receipt.side_effects.performed.length, 0);
    assert.equal(rec.receipt.driver_started, false);
    assert.equal(rec.receipt.cleanup.workspace_id, rec.receipt.workspace_id);
    assert.equal(rec.receipt.cleanup.removed, true);
    // ⑤ 策略记录先行：运行记录必须能对上同 (event, arm) 的 R3 记录。
    assert.equal(rec.batch.batch_id, pre.batch.batch_id);
  }
  // 逐臂保留：四臂都在，且各臂的策略版本不同（保存的是「逐臂」而不是一份合并结果）。
  const arms = new Set(res.records.map((r) => r.arm));
  assert.deepEqual([...arms].sort(), [...ARM_ORDER].sort());
  const versions = new Map(res.records.map((r) => [r.arm, r.policy_version]));
  assert.equal(new Set(versions.values()).size, 4, "四臂的策略版本必须各自可辨");
});

test("AC3: 失败与弃答分别落盘，⛔ 不合并成「没结果」", async (t) => {
  const pre = freshPreflight(t);
  const raw = rawArea(t);
  // 失败臂：执行器抛错 ⇒ outcome=failed + failure{reason,phase,at}。
  const failing = {
    kind: "failing",
    argv_prefix: null,
    execute() {
      const e = new Error("boom");
      e.code = "EXECUTOR-IS-ERROR";
      throw e;
    },
  };
  const failed = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: { ...pre, plan: pre.plan.slice(0, 1) }, executor: failing, rawRoot: raw.rawRoot, bindingBase: raw.bindingBase });
  assert.equal(failed.records.length, 1);
  assert.equal(failed.records[0].outcome, "failed");
  assert.ok(failed.records[0].failure);
  assert.ok(typeof failed.records[0].failure.reason === "string" && failed.records[0].failure.reason.length > 0);
  assert.ok(["model-call", "parse", "runner"].includes(failed.records[0].failure.phase));
  assert.ok(!Number.isNaN(Date.parse(failed.records[0].failure.at)));

  // 弃答臂：策略输出 abstain=true（带理由）⇒ outcome=abstained，且仍带原始响应绑定。
  const abstaining = {
    kind: "abstain",
    argv_prefix: null,
    execute() {
      return {
        text: JSON.stringify({
          public_decision: "abstain",
          evidence_refs: [],
          recommended_action: "abstain",
          testable_prediction: { statement: "s", observable: "o", falsified_if: "f" },
          abstain: true,
          abstain_reason: "可见快照不足以判定",
        }),
        meta: { duration_ms: 3, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 } },
      };
    },
  };
  const ab = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: { ...pre, plan: pre.plan.slice(0, 1) }, executor: abstaining, rawRoot: raw.rawRoot, bindingBase: raw.bindingBase });
  assert.equal(ab.records[0].outcome, "abstained");
  assert.equal(verifyBinding(ab.records[0].raw_response, raw.verifyWith).verified, true);
});

test("AC3: 运行计划不能顶替运行结果 —— 预检不通过时零记录、零调用、且缺口具名", async (t) => {
  const pre = freshPreflight(t);
  assert.equal(pre.state, "PASS");
  assert.equal(pre.plan.length, 16);
  // 同一个 plan，但把预检态改成「未通过」⇒ 执行端必须一条都不跑（计划本身不是证据）。
  const executor = spyExecutor();
  const res = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: { ...pre, state: "NOT-EVALUATED" }, executor });
  assert.equal(executor.calls.length, 0);
  assert.equal(res.records.length, 0);
  assert.equal(res.readings.runs_executed, 0, "未执行的计划不进执行读数（否则「有计划」会看起来像「有结果」）");
  assert.equal(res.stop.code, "PREFLIGHT-NOT-PASS");

  // 反向控制：同一份计划一旦真的执行，读数里 planned 与 executed 同量纲可分。
  const raw = rawArea(t);
  const real = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: pre, executor: spyExecutor(), rawRoot: raw.rawRoot, bindingBase: raw.bindingBase });
  assert.equal(real.readings.planned_runs, 16);
  assert.equal(real.readings.runs_executed, 16);
});

test("AC3: 同一事件四臂的可见快照 / 工具声明完全相同（同条件不是口号）", (t) => {
  const pre = freshPreflight(t);
  const byEvent = new Map();
  for (const p of pre.plan) {
    if (!byEvent.has(p.event_id)) byEvent.set(p.event_id, []);
    byEvent.get(p.event_id).push(p);
  }
  assert.equal(byEvent.size, 4);
  for (const [eventId, items] of byEvent) {
    assert.equal(items.length, 4, `${eventId} 缺臂`);
    assert.equal(new Set(items.map((i) => i.info_set_sha256)).size, 1, `${eventId}: 四臂信息集不同`);
    assert.deepEqual(items.map((i) => JSON.stringify(i.tools_declared)), ["[]", "[]", "[]", "[]"]);
    // 逐臂请求唯一允许不同的是 arm / policy_version / instructions（由 R3 的预注册差异声明担保）。
    assert.equal(new Set(items.map((i) => i.policy_version)).size, 4);
  }
});

// ── AC4：候选读不到参考；judge 输入可追溯 ────────────────────────────────────────────────────

test("AC4: 策略请求里参考标记 0 命中，且不含封存参考正文", (t) => {
  const pre = freshPreflight(t);
  const runner = loadRunnerProtocol();
  assert.equal(runner.state, "ok");
  const sealedText = fs.readFileSync(path.join(CARRIER_ROOT, "sealed-reference.jsonl"), "utf8");
  // 取封存参考里的一小段正文当探针（它绝不该出现在候选请求里）。
  const probe = JSON.parse(sealedText.split("\n").filter(Boolean)[0]);
  const probes = ["sealed_pointer", "legal_actions", "judgment"].filter((k) => JSON.stringify(probe).includes(k));
  assert.ok(probes.length > 0);
  for (const item of pre.plan) {
    const leaks = scanLeaks(item.request, runner.protocol);
    assert.equal(leaks.reference.length, 0, `${item.run_id}: ${leaks.reference.join(",")}`);
    const prompt = JSON.stringify(item.request);
    assert.ok(!prompt.includes("\"legal_actions\""), `${item.run_id}: 候选请求里出现参考字段名`);
    assert.ok(!prompt.includes("\"judgment\""), `${item.run_id}: 候选请求里出现判断字段名`);
    assert.equal(item.request.capabilities.production_write, false);
  }
});

test("AC4: judge 输入与原运行记录逐字段可追溯（run_id / 响应绑定 / 信息集）", async (t) => {
  const pre = freshPreflight(t);
  const raw = rawArea(t);
  const res = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: { ...pre, plan: pre.plan.slice(0, 4) }, executor: spyExecutor(), rawRoot: raw.rawRoot, bindingBase: raw.bindingBase });
  const judge = buildJudgeInputs({ records: res.records });
  assert.equal(judge.state, "PASS");
  assert.equal(judge.inputs.length, 4);
  for (const [i, input] of judge.inputs.entries()) {
    const rec = res.records[i];
    assert.equal(input.run_id, rec.run_id);
    assert.equal(input.event_id, rec.event_id);
    assert.equal(input.arm, rec.arm);
    assert.equal(input.info_set_sha256, rec.info_set_sha256);
    assert.deepEqual(input.response_binding, rec.raw_response, "评价者读到的必须是那次运行的原始输出");
    assert.equal(input.reference_visible, false);
    assert.equal(input.reference_marker_hits, 0);
    assert.ok(input.evaluator_must_differ_from.includes(rec.generator_id), "评分者必须与生成者不同身份");
  }
  // 失败/取消的运行没有可比输出 ⇒ 不塞进评价输入（⛔ 不伪造一份空输出）。
  const failing = {
    kind: "failing",
    argv_prefix: null,
    execute() {
      const e = new Error("boom");
      e.code = "X";
      throw e;
    },
  };
  const bad = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: { ...pre, plan: pre.plan.slice(0, 1) }, executor: failing, rawRoot: raw.rawRoot, bindingBase: raw.bindingBase });
  const judgeBad = buildJudgeInputs({ records: bad.records });
  assert.equal(judgeBad.inputs.length, 0);
  assert.equal(judgeBad.readings.skipped_without_response, 1);
});

test("AC4: checker 的 judge 分支 —— 缺独立输出 ⇒ NOT-EVALUATED；自评/参考泄漏 ⇒ RED", async (t) => {
  const pre = freshPreflight(t);
  const raw = rawArea(t);
  const res = await executeReplay({ repoRoot: pre.repoRoot || REPO_ROOT, preflight: { ...pre, plan: pre.plan.slice(0, 2) }, executor: spyExecutor(), rawRoot: raw.rawRoot, bindingBase: raw.bindingBase });
  const judge = buildJudgeInputs({ records: res.records });

  // 临时 carrierRoot 就是 rawArea：原始响应已经按记录里的相对路径落在那里，绑定当场可核
  // （⛔ 不再改写响应内容——改写就等于伪造一份新的原始输出）。
  const root = raw.rawRoot;
  const recordsWithHandoff = res.records.map((r) => ({
    ...r,
    judge_input: { kind: "carrier-record", carrier: JUDGE_INPUTS_REL, id: `ji:${r.run_id}` },
  }));
  const inputs = judge.inputs;
  // 载体名按协议声明解析（`claims.replay.judgeHandoffBranch.judgeInputCarrier` 是裸文件名，
  // 相对 carrierRoot）——记录里的绑定用仓库相对路径，checker 按 basename 对齐两者。
  const judgeInputsFile = path.join(root, path.basename(JUDGE_INPUTS_REL));
  fs.writeFileSync(judgeInputsFile, `${inputs.map((i) => JSON.stringify(i)).join("\n")}\n`, "utf8");

  const protocol = loadProtocol().protocol;
  const def = protocol.claims.replay;
  const ctx = { carrierRoot: root, repoRoot: root, instrumentOnly: false };

  // ① 缺独立 judge 输出 ⇒ missing（NOT-EVALUATED 通道），并具名。
  const missingOut = verifyReplayJudgeBranch({ def, protocol, ctx, replayRecords: recordsWithHandoff });
  assert.equal(missingOut.reasons.length, 0, JSON.stringify(missingOut.reasons));
  assert.equal(missingOut.missing.length, 1);
  assert.match(missingOut.missing[0], /独立 judge 输出/);
  assert.equal(missingOut.readings.judge_inputs_bound, 2);

  // ② 有输出但评分者与生成者同身份 ⇒ RED。
  const evals = recordsWithHandoff.map((r) => ({
    evaluation_id: `eval:${r.run_id}`,
    event_id: r.event_id,
    arm: r.arm,
    generator_id: r.generator_id,
    evaluator: { id: r.generator_id },
    dimensions: {},
    source_refs: [{ kind: "carrier-record", carrier: "replay-records.jsonl", id: r.run_id }],
    dissent: [],
    not_evaluated: [],
  }));
  fs.writeFileSync(path.join(root, "evaluations.jsonl"), `${evals.map((e) => JSON.stringify(e)).join("\n")}\n`, "utf8");
  const selfEval = verifyReplayJudgeBranch({ def, protocol, ctx, replayRecords: recordsWithHandoff });
  assert.ok(selfEval.reasons.some((r) => r.code === "JUDGE-SELF-EVALUATION"), JSON.stringify(selfEval.reasons));

  // ③ 独立身份的评分者 ⇒ 无理由、无缺口（正控：这条判据不是恒红）。
  const independent = evals.map((e) => ({ ...e, evaluator: { id: "judge:independent" } }));
  fs.writeFileSync(path.join(root, "evaluations.jsonl"), `${independent.map((e) => JSON.stringify(e)).join("\n")}\n`, "utf8");
  const ok = verifyReplayJudgeBranch({ def, protocol, ctx, replayRecords: recordsWithHandoff });
  assert.deepEqual(ok.reasons, []);
  assert.deepEqual(ok.missing, []);
  assert.equal(ok.readings.judge_outputs_bound, 2);

  // ④ 参考泄漏进 judge 输入 ⇒ RED（评价者也不许读到候选不可读的参考）。
  const leaky = inputs.map((i, idx) => (idx === 0 ? { ...i, legal_actions: [{ action_id: "a" }] } : i));
  fs.writeFileSync(judgeInputsFile, `${leaky.map((i) => JSON.stringify(i)).join("\n")}\n`, "utf8");
  const leaked = verifyReplayJudgeBranch({ def, protocol, ctx, replayRecords: recordsWithHandoff });
  assert.ok(leaked.reasons.some((r) => r.code === "JUDGE-INPUT-REFERENCE-MARKER"), JSON.stringify(leaked.reasons));
});

test("AC4: 受限执行器的 argv 恒带「无工具 / 空 MCP / 单回合 JSON」", () => {
  const argv = executorArgv({ model: "v4.1flash", launcher: "claude" });
  assert.equal(argv[0], "claude");
  assert.equal(argv[argv.indexOf("--model") + 1], "v4.1flash");
  for (const flag of CONFINEMENT_ARGS) assert.ok(argv.includes(flag), `缺 ${flag}`);
  assert.equal(argv[argv.indexOf("--tools") + 1], "", "子进程必须没有内置工具，否则「无副作用」只是自报");
  assert.deepEqual(JSON.parse(argv[argv.indexOf("--mcp-config") + 1]), { mcpServers: {} });
});

test("AC2/AC4: 计划只吃真实载体 —— 缺策略记录 ⇒ NOT-EVALUATED 而不是编一条", () => {
  const corpusRead = readCorpus();
  const batchRead = readFrozenBatch(REPO_ROOT);
  const schemaLoad = loadPolicySchema();
  const runner = loadRunnerProtocol();
  const partial = planReplay({
    repoRoot: REPO_ROOT,
    batchRead,
    corpusRead,
    schemaLoad,
    policyRecords: [],
    runnerProtocol: runner.protocol,
  });
  assert.equal(partial.state, "RED");
  assert.ok(partial.reasons.every((r) => r.code === "POLICY-RECORD-MISSING"));
  assert.equal(partial.reasons.length, 16);
  // 反控：给回真实策略记录 ⇒ 同一条判据不再报（⛔ 不是恒红）。
  const full = planReplay({
    repoRoot: REPO_ROOT,
    batchRead,
    corpusRead,
    schemaLoad,
    policyRecords: fs
      .readFileSync(path.join(CARRIER_ROOT, "policy-records.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((l) => JSON.parse(l)),
    runnerProtocol: runner.protocol,
  });
  assert.equal(full.state, "PASS");
  assert.equal(full.plan.length, 16);
  assert.ok(full.plan.every((p) => p.policy_record_id));
  assert.equal(corpusDevEvents().length, 4);
});

// Each fixture owns its evidence copy. These tests never launch a real model.
function evidenceCopy(t) {
  const root = mkTmp(t);
  const dest = path.join(root, "experiments", "progress-path-repair");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(CARRIER_ROOT, dest, { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"));
  fs.copyFileSync(path.join(REPO_ROOT, "tasks", "gap-progress-path-replay-experiment.md"), path.join(root, "tasks", "gap-progress-path-replay-experiment.md"));
  return root;
}

function evidenceHashes(root) {
  const dir = path.join(root, "experiments", "progress-path-repair");
  return Object.fromEntries(["replay-records.jsonl", "judge-inputs.jsonl", "replay-preflight.json", ...fs.readdirSync(path.join(dir, "replay-raw")).map((f) => `replay-raw/${f}`)].map((f) => [f, sha256(fs.readFileSync(path.join(dir, f)))]));
}

test("repair: closed historical batch refuses calls after restart and preserves every carrier", async (t) => {
  const root = evidenceCopy(t);
  const before = evidenceHashes(root);
  for (let restart = 0; restart < 2; restart += 1) {
    const pre = preflightReplay({ repoRoot: root });
    assert.equal(pre.state, "NOT-EVALUATED");
    assert.equal(pre.authorization.authorization.model_calls_allowed, false);
    assert.ok(pre.reasons.some((r) => r.code === "BATCH-ALREADY-RECORDED"));
    const executor = spyExecutor();
    const run = await executeReplay({ repoRoot: root, preflight: pre, executor });
    assert.equal(executor.calls.length, 0);
    assert.equal(run.records.length, 0);
  }
  const { main } = await import("../../experiments/progress-path-repair/run-replay.mjs");
  // A nonexistent launcher is an extra tripwire even on the pre-fix tree: no real service is used.
  const exit = await main(["--run", "--write", "--launcher", path.join(root, "must-not-launch")], { repoRoot: root });
  assert.notEqual(exit, 0);
  assert.deepEqual(evidenceHashes(root), before);
});

test("repair: checker counts whole-batch diagnostic calls and rejects inconsistent or missing accounting", async (t) => {
  const root = evidenceCopy(t);
  const { verifyReplayAccounting } = await import("../../experiments/progress-path-repair/check.mjs");
  assert.equal(typeof verifyReplayAccounting, "function");
  const records = fs.readFileSync(path.join(root, "experiments/progress-path-repair/replay-records.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  const check = () => verifyReplayAccounting(records, { repoRoot: root });
  const observed = check();
  assert.equal(observed.state, "RED");
  assert.equal(observed.readings.total_model_calls, 22);
  assert.ok(observed.reasons.some((r) => r.code === "BATCH-TOTAL-BUDGET-EXCEEDED"));
  const file = path.join(root, "experiments/progress-path-repair/replay-preflight.json");
  const ledger = JSON.parse(fs.readFileSync(file, "utf8"));
  ledger.readings.total_model_calls = 16;
  fs.writeFileSync(file, JSON.stringify(ledger));
  assert.ok(check().reasons.some((r) => r.code === "BATCH-ACCOUNTING-INCONSISTENT"));
  fs.unlinkSync(file);
  assert.equal(check().state, "NOT-EVALUATED");
  fs.writeFileSync(file, "{broken");
  assert.equal(check().state, "RED");
  // Positive control: a consistent, within-limit fixture can be admissible to this budget check.
  ledger.readings.burned_model_calls = 0;
  ledger.readings.total_model_calls = 16;
  ledger.readings.within_call_limit = true;
  fs.writeFileSync(file, JSON.stringify(ledger));
  assert.equal(check().state, "PASS");
  delete ledger.readings.within_call_limit;
  fs.writeFileSync(file, JSON.stringify(ledger));
  assert.equal(check().state, "NOT-EVALUATED");
});

test("repair: full research checker cannot bypass overspend by downgrading protocol", async (t) => {
  const root = evidenceCopy(t);
  const { evaluateClaim } = await import("../../experiments/progress-path-repair/check.mjs");
  const carrierRoot = path.join(root, "experiments/progress-path-repair");
  const protocolFile = path.join(carrierRoot, "protocol.json");
  const original = fs.readFileSync(protocolFile, "utf8");
  for (const version of [5, 4]) {
    const protocol = JSON.parse(original);
    protocol.schemaVersion = version;
    fs.writeFileSync(protocolFile, JSON.stringify(protocol));
    const result = evaluateClaim("replay", { repoRoot: root, carrierRoot, protocolFile });
    assert.equal(result.state, "RED");
    assert.ok(result.reasons.some((r) => r.code === "BATCH-TOTAL-BUDGET-EXCEEDED"));
  }

  // 补齐独立评分也不得洗白超限：评分完整性（judge_missing_outputs 0）与预算准入是两条独立的判据。
  fs.writeFileSync(protocolFile, original);
  const records = fs.readFileSync(path.join(carrierRoot, "replay-records.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  const evals = records.map((r) => ({
    evaluation_id: `eval:${r.run_id}`,
    event_id: r.event_id,
    arm: r.arm,
    generator_id: r.generator_id,
    evaluator: { id: "judge:independent" },
    dimensions: {},
    source_refs: [{ kind: "carrier-record", carrier: "replay-records.jsonl", id: r.run_id }],
    dissent: [],
    not_evaluated: [],
  }));
  fs.writeFileSync(path.join(carrierRoot, "evaluations.jsonl"), `${evals.map((e) => JSON.stringify(e)).join("\n")}\n`, "utf8");
  const graded = evaluateClaim("replay", { repoRoot: root, carrierRoot, protocolFile });
  assert.equal(graded.readings.judge_missing_outputs, 0, "前置：独立评分已补齐，判定不得因为缺评分而 RED");
  assert.equal(graded.readings.judge_outputs_bound, records.length);
  assert.equal(graded.state, "RED", "补齐独立评分不得把 22 > 16 洗成 PASS");
  assert.ok(graded.reasons.some((r) => r.code === "BATCH-TOTAL-BUDGET-EXCEEDED"), JSON.stringify(graded.reasons));
});

test("repair: handoff integrity is independent of later grading and is not research admission", async (t) => {
  const root = evidenceCopy(t);
  const { verifyHandoff } = await import("../../experiments/progress-path-repair/run-replay.mjs");
  assert.equal(typeof verifyHandoff, "function");
  const before = evidenceHashes(root);
  const result = verifyHandoff({ repoRoot: root });
  assert.equal(result.handoff_integrity, "PASS");
  assert.equal(result.research_admissibility, "rejected");
  assert.equal(result.readings.runs, 16);
  assert.equal(result.readings.judge_inputs_bound, 16);
  assert.equal(fs.existsSync(path.join(root, "experiments/progress-path-repair/evaluations.jsonl")), false);
  assert.deepEqual(evidenceHashes(root), before);
  const raw = Object.keys(before).find((f) => f.startsWith("replay-raw/"));
  fs.appendFileSync(path.join(root, "experiments/progress-path-repair", raw), "tampered");
  assert.equal(verifyHandoff({ repoRoot: root }).handoff_integrity, "RED");

  // 脱绑：judge 输入与运行记录对不上 ⇒ 具名非通过（⛔ 不是「字段都在所以算绑上了」）。
  const unbound = evidenceCopy(t);
  const judgeFile = path.join(unbound, "experiments/progress-path-repair/judge-inputs.jsonl");
  const lines = fs.readFileSync(judgeFile, "utf8").trim().split("\n");
  lines[0] = JSON.stringify({ ...JSON.parse(lines[0]), run_id: "run:not-a-record" });
  fs.writeFileSync(judgeFile, `${lines.join("\n")}\n`, "utf8");
  const drift = verifyHandoff({ repoRoot: unbound });
  assert.notEqual(drift.handoff_integrity, "PASS");
  assert.ok(drift.reasons.some((r) => /^HANDOFF-INPUT-|^HANDOFF-RUN-/.test(r.code)), JSON.stringify(drift.reasons));

  // 缺失：运行记录载体不在了 ⇒ 具名非通过（⛔ 不是「没东西可查所以放行」）。
  const missing = evidenceCopy(t);
  fs.rmSync(path.join(missing, "experiments/progress-path-repair/replay-records.jsonl"));
  const absent = verifyHandoff({ repoRoot: missing });
  assert.notEqual(absent.handoff_integrity, "PASS");
  assert.ok(absent.reasons.some((r) => r.code === "HANDOFF-CARRIER-UNAVAILABLE"), JSON.stringify(absent.reasons));
});
