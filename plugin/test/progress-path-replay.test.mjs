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
import { spawnSync } from "node:child_process";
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
  // Positive control: a consistent, within-limit fixture **of a research-role batch** is admissible to
  // this budget check. ⛔ 它必须换成一个非诊断批次：把历史批次的账本改成 burned=0/total=16 不算正控，
  // 那正是要拒绝的洗账（诊断角色优先于账本自报，见 check.mjs 的 batchRole 优先级）。
  ledger.batch.batch_id = "batch-fixture-research";
  ledger.readings.burned_model_calls = 0;
  ledger.readings.total_model_calls = 16;
  ledger.readings.within_call_limit = true;
  for (const rec of records) rec.batch.batch_id = "batch-fixture-research";
  fs.writeFileSync(file, JSON.stringify(ledger));
  assert.equal(check().state, "PASS");
  delete ledger.readings.within_call_limit;
  fs.writeFileSync(file, JSON.stringify(ledger));
  assert.equal(check().state, "NOT-EVALUATED");
});

// ── R5b（gap-progress-path-replay-compliant-batch-separation）─────────────────────────────────
//
// 三条机制：① 批次作用域（历史批次不可重启 ∧ 新批次不被连带关掉）；② 零模型离线预飞（渲染/解析
// 缺陷在花第一分钱之前暴露）;③ 批次角色判定（超限批次永不得 PASS，其读数永不被抹掉）。
// ⛔ 这一组同样**不发任何模型调用**：离线预飞的零调用读数就是被测对象之一。

/** 一份冻结批次表的文本（`readFrozenBatch` 认的 `## Frozen Batch Authorization` 段）。 */
function batchTableText({ batchId, callLimit = 48, toolCallLimit = 480, wallClock = 43200000, perCall = 900000, binding = null }) {
  const rows = [
    ["batch_id", `\`${batchId}\``],
    ["approved_at", "待签发"],
    ["model", "`v4.1flash`"],
    ["call_limit", String(callLimit)],
    ["tool_call_limit", String(toolCallLimit)],
    ["wall_clock_limit_ms", String(wallClock)],
    ["stop_rules", `单次调用超 ${perCall}ms 即停；任一臂连续失败 2 次即停`],
    ["retry_rules", "每调用最多重试 2 次"],
  ];
  if (binding) rows.push(["approval_binding", binding]);
  return ["# fixture batch", "", "## Frozen Batch Authorization", "", "| 字段 | 值 |", "|---|---|", ...rows.map(([k, v]) => `| ${k} | ${v} |`), ""].join("\n");
}

/** 批准文本必须与冻结表逐项对账（`crossCheckApprovalText` 认的机器可读形态）。 */
function approvalTextFor({ callLimit = 48, toolCallLimit = 480, wallClock = 43200000 } = {}) {
  return [
    "2027-01-01 用户授权 R5b 的付费模型调用冻结批次（fixture）。",
    `model=v4.1flash; call_limit=${callLimit}; tool_call_limit=${toolCallLimit}; wall_clock_limit_ms=${wallClock}.`,
    "policy_versions: B0/B1/P0/P1。",
    "",
  ].join("\n");
}

/** 一个只装得下一个新批次的 fixture 仓库：批次表在自己的批次目录里，批准文本可有可无。 */
function batchScopedRepo(t, { batchId = "batch-fixture-r5b", approval = false, withRecordedEvidence = false } = {}) {
  const root = mkTmp(t);
  const carrier = path.join(root, "experiments", "progress-path-repair");
  fs.mkdirSync(carrier, { recursive: true });
  fs.copyFileSync(path.join(CARRIER_ROOT, "policy-records.jsonl"), path.join(carrier, "policy-records.jsonl"));
  const dir = path.join(carrier, "batches", batchId);
  fs.mkdirSync(dir, { recursive: true });
  const text = approval ? approvalTextFor() : null;
  const binding = approval ? `sha256:${sha256(Buffer.from(text, "utf8"))}` : null;
  fs.writeFileSync(path.join(dir, "batch.md"), batchTableText({ batchId, binding }), "utf8");
  if (approval) fs.writeFileSync(path.join(dir, "batch-approval.txt"), text, "utf8");
  if (withRecordedEvidence) fs.writeFileSync(path.join(dir, "replay-records.jsonl"), "", "utf8");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  return { root, dir, batchId };
}

test("AC1: 拒绝重启的边界收窄到【同一批次】—— 历史批次仍拒，全新 batch_id 不被连带关掉", async (t) => {
  const run = await import("../../experiments/progress-path-repair/run-replay.mjs");

  // ① 历史批次：载体在历史固定路径上 ⇒ 仍然拒重启（这条不是被放宽的那条）。
  const legacy = evidenceCopy(t);
  const preLegacy = run.preflightReplay({ repoRoot: legacy });
  assert.equal(preLegacy.state, "NOT-EVALUATED");
  assert.equal(preLegacy.authorization.authorization.model_calls_allowed, false);
  assert.ok(preLegacy.reasons.some((r) => r.code === "BATCH-ALREADY-RECORDED"), JSON.stringify(preLegacy.reasons));
  assert.equal(preLegacy.carriers.layout, "legacy");

  // ② 全新 batch_id、没有批准文本（未签发）⇒ 具名 BATCH-APPROVAL-NOT-VERIFIABLE + 不允许调用。
  //    关键：**不是** BATCH-ALREADY-RECORDED —— 证明历史那条闸没有连带把新批次也关掉。
  const fresh = batchScopedRepo(t);
  const preFresh = run.preflightReplay({ repoRoot: fresh.root, batchId: fresh.batchId });
  assert.equal(preFresh.state, "NOT-EVALUATED");
  assert.equal(preFresh.authorization.authorization.model_calls_allowed, false);
  const codes = preFresh.reasons.map((r) => r.code);
  assert.ok(codes.includes("BATCH-APPROVAL-NOT-VERIFIABLE"), `具名原因缺失: ${codes.join(",")}`);
  assert.ok(!codes.includes("BATCH-ALREADY-RECORDED"), `新批次被历史证据连带挡住: ${codes.join(",")}`);
  // 载体按 batch_id 取址：新批次不落在历史固定路径上（否则就是覆盖历史）。
  assert.equal(preFresh.carriers.layout, "batch-dir");
  assert.match(preFresh.carriers.records, new RegExp(`batches/${fresh.batchId}/`));
  assert.notEqual(preFresh.carriers.records, run.REPLAY_RECORDS_REL);
  assert.notEqual(preFresh.carriers.approval, run.APPROVAL_CARRIER_REL);

  // ③ 这一批自己也有了可核批准 + 自己的空载体 ⇒ 预检真的 PASS（⛔ 否则 ① 的「关掉」无法与「全都关掉」区分）。
  const signed = batchScopedRepo(t, { approval: true });
  const preSigned = run.preflightReplay({ repoRoot: signed.root, batchId: signed.batchId });
  assert.equal(preSigned.state, "PASS", JSON.stringify(preSigned.reasons));
  assert.equal(preSigned.authorization.authorization.model_calls_allowed, true);
  assert.equal(preSigned.readings.batch_id, signed.batchId);
});

test("AC1: 同一 batch_id 一旦有了自己的记录，重启照样被拒（作用域不是取消那道闸）", async (t) => {
  const run = await import("../../experiments/progress-path-repair/run-replay.mjs");
  const root = batchScopedRepo(t, { approval: true, withRecordedEvidence: true }).root;
  const pre = run.preflightReplay({ repoRoot: root, batchId: "batch-fixture-r5b" });
  assert.equal(pre.authorization.authorization.model_calls_allowed, false);
  assert.ok(pre.reasons.some((r) => r.code === "BATCH-ALREADY-RECORDED"), JSON.stringify(pre.reasons));
});

test("AC2: 零模型离线预飞在真实仓库上 16/16 过 render+parse，0 调用 / 0 联网 / 0 spawn", async () => {
  const { preflightOffline } = await import("../../experiments/progress-path-repair/run-replay.mjs");
  const r = await preflightOffline({ repoRoot: REPO_ROOT });
  assert.equal(r.state, "PASS", JSON.stringify(r.reasons));
  // 三个读数：launcher 计数与联网是**实测**（唯一 spawn 点 / R4 的联网陷阱），model_calls 是二者的推论。
  assert.equal(r.readings.launcher_spawned, 0);
  assert.equal(r.readings.network_calls, 0);
  assert.equal(r.readings.model_calls, 0);
  // 计划来自真实载体（corpus dev 组 × 四臂），不是 fixture。
  assert.equal(r.readings.plans, 16);
  assert.equal(r.readings.render_vocab_checked, 16);
  assert.equal(r.readings.render_vocab_ok, 16);
  assert.equal(r.readings.parse_checked, 16);
  assert.equal(r.readings.parse_ok, 16);
  assert.deepEqual(r.readings.decision_vocabulary, ["continue", "wait", "stop", "escalate-to-human", "abstain"]);
  // ⛔ 换批次不得让历史超限读数消失：离线预飞也必须把历史账本原样打出来。
  assert.equal(r.readings.historical_batch.total_model_calls, 22);
  assert.equal(r.readings.historical_batch.burned_model_calls, 6);
  assert.equal(r.readings.historical_batch.within_call_limit, false);
  assert.equal(r.readings.historical_batch.role, "diagnostic");
});

test("AC2 负控: 抽掉词表渲染 ⇒ RENDER-VOCAB-MISSING；无 result 字段的 stdout ⇒ PARSE-NO-RESULT，都在发调用之前", async () => {
  const { preflightOffline } = await import("../../experiments/progress-path-repair/run-replay.mjs");
  const { renderPrompt } = await import("../../experiments/progress-path-repair/policies.mjs");

  // ① 复现 R5 真实烧掉 1 次调用的那个缺陷：渲染器只渲染字段名、不渲染已声明的决策词表。
  const noVocab = await preflightOffline({
    repoRoot: REPO_ROOT,
    prompts: (item) => renderPrompt({ ...item.request, action_schema: { ...item.request.action_schema, decision_enum: [] } }),
  });
  assert.equal(noVocab.state, "RED");
  assert.ok(noVocab.reasons.some((x) => x.code === "RENDER-VOCAB-MISSING"), JSON.stringify(noVocab.reasons));
  assert.equal(noVocab.readings.render_vocab_ok, 0);
  assert.equal(noVocab.readings.launcher_spawned, 0, "判红必须发生在发调用之前");
  assert.equal(noVocab.readings.network_calls, 0);

  // ② 复现另一次真实烧掉的缺陷：stdout 里没有 result 字段。
  const noResult = await preflightOffline({
    repoRoot: REPO_ROOT,
    stdouts: () => `${JSON.stringify({ type: "result", output: "没有 result 字段" })}\n`,
  });
  assert.equal(noResult.state, "RED");
  assert.ok(noResult.reasons.some((x) => x.code === "PARSE-NO-RESULT"), JSON.stringify(noResult.reasons));
  assert.equal(noResult.readings.parse_ok, 0);
  assert.equal(noResult.readings.launcher_spawned, 0, "判红必须发生在发调用之前");

  // ③ 正控：默认路径不红（⛔ 否则上面两条可能是恒红）。
  const ok = await preflightOffline({ repoRoot: REPO_ROOT });
  assert.equal(ok.state, "PASS", JSON.stringify(ok.reasons));
});

test("AC3: checker 不得追认 —— 历史批次作研究证据仍 RED，洗账与自声明批次各自具名", async (t) => {
  const { evaluateClaim, verifyReplayAccounting, batchRole, FROZEN_BATCH_ROLES } = await import("../../experiments/progress-path-repair/check.mjs");

  // ① 历史批次的 16 条记录原样当研究批次（合成 carrier-root）⇒ 仍 RED 且含 BATCH-TOTAL-BUDGET-EXCEEDED。
  const root = evidenceCopy(t);
  const carrierRoot = path.join(root, "experiments", "progress-path-repair");
  const asResearch = evaluateClaim("replay", { repoRoot: root, carrierRoot });
  assert.equal(asResearch.state, "RED");
  assert.ok(asResearch.reasons.some((r) => r.code === "BATCH-TOTAL-BUDGET-EXCEEDED"), JSON.stringify(asResearch.reasons));
  // 角色是冻结登记，不是账本自报：诊断批次即便 receipts 齐全也不得 PASS。
  assert.equal(FROZEN_BATCH_ROLES["batch-r5-20261231"].role, "diagnostic");
  assert.equal(batchRole({ batchId: "batch-r5-20261231" }).role, "diagnostic");
  assert.equal(batchRole({ batchId: "batch-r5-20261231", declared: "research" }).role, "diagnostic", "账本自报不得把诊断批次升成研究批次");
  assert.ok(asResearch.reasons.some((r) => r.code === "BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH"), JSON.stringify(asResearch.reasons));

  // 真实仓库的历史读数必须仍然可读（⛔ 换机制不得把 22/16 洗掉）。
  const realLedger = JSON.parse(fs.readFileSync(path.join(CARRIER_ROOT, "replay-preflight.json"), "utf8"));
  assert.equal(realLedger.readings.burned_model_calls, 6);
  assert.equal(realLedger.readings.total_model_calls, 22);

  // ② 把账本 within_call_limit 伪造成 true ⇒ BATCH-ACCOUNTING-INCONSISTENT。
  const ledgerFile = path.join(carrierRoot, "replay-preflight.json");
  const ledger = JSON.parse(fs.readFileSync(ledgerFile, "utf8"));
  ledger.readings.within_call_limit = true;
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger));
  assert.ok(
    evaluateClaim("replay", { repoRoot: root, carrierRoot }).reasons.some((r) => r.code === "BATCH-ACCOUNTING-INCONSISTENT"),
    "伪造 within_call_limit 必须具名拒绝",
  );

  // ③ 无 sha256 绑定批准文本的自声明新 batch_id ⇒ BATCH-APPROVAL-NOT-VERIFIABLE。
  const root2 = evidenceCopy(t);
  const cr2 = path.join(root2, "experiments", "progress-path-repair");
  const f2 = path.join(cr2, "replay-preflight.json");
  const l2 = JSON.parse(fs.readFileSync(f2, "utf8"));
  l2.batch.batch_id = "batch-self-declared-without-approval";
  l2.batch.approval_binding = null;
  fs.writeFileSync(f2, JSON.stringify(l2));
  const recs = fs.readFileSync(path.join(cr2, "replay-records.jsonl"), "utf8").trim().split("\n").map(JSON.parse);
  for (const rec of recs) rec.batch.batch_id = "batch-self-declared-without-approval";
  fs.writeFileSync(path.join(cr2, "replay-records.jsonl"), `${recs.map((x) => JSON.stringify(x)).join("\n")}\n`, "utf8");
  const selfDeclared = verifyReplayAccounting(recs, { repoRoot: root2, carrierRoot: cr2 });
  assert.ok(selfDeclared.reasons.some((r) => r.code === "BATCH-APPROVAL-NOT-VERIFIABLE"), JSON.stringify(selfDeclared.reasons));
  assert.equal(selfDeclared.readings.batch_approval_verified, false);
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
  // ⚠️ 这条判据原先写成「evaluations.jsonl 不存在」。那是一个**交付状态**断言，不是机制断言：
  // 独立评分载体由另一个任务（gap-progress-path-independent-evaluation）交付，它一旦到位，
  // 原断言就会因为「证据来了」而变红。机制要的是「交接完整性不依赖后来的评分」——
  // 因此改成状态无关的强形式：verifyHandoff 既不得**创建**也不得**改写**那个载体。
  const evalsFile = path.join(root, "experiments", "progress-path-repair", "evaluations.jsonl");
  const evalsBefore = fs.existsSync(evalsFile) ? sha256(fs.readFileSync(evalsFile)) : null;
  const result = verifyHandoff({ repoRoot: root });
  assert.equal(result.handoff_integrity, "PASS");
  assert.equal(result.research_admissibility, "rejected");
  assert.equal(result.readings.runs, 16);
  assert.equal(result.readings.judge_inputs_bound, 16);
  assert.equal(
    fs.existsSync(evalsFile) ? sha256(fs.readFileSync(evalsFile)) : null,
    evalsBefore,
    "交接完整性不得创建或改写 evaluations.jsonl（交接 ≠ 后来的独立评分）",
  );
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

// ── R5b 批次作用域的第二半（gap-progress-path-batch-scoped-claim-reads）─────────────────────────
//
// 缺陷形状：`run-replay --batch` 取到了**新批次**的运行记录，但账本与 claim 读取仍指向历史批次的
// 路径 ⇒ 一份 16/32、零烧损、零封存查询的干净批次被历史批次的 22>16 判成违规
// （`BATCH-ACCOUNTING-MISBOUND` + `BATCH-TOTAL-BUDGET-EXCEEDED` + `BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH`）。
// 「机制报了 MISBOUND」这一点原先是对的 —— 所以修复必须是**读对账本**，⛔ 不是删掉比对。
//
// 这一组同时钉住三条负控，缺一条修复就退化成「把红的都调绿」：
//   ① 历史批次的违规读数原样保留（不得因修复而消失）；
//   ② 混淆检测仍会报（换账本不换检测）；
//   ③ 不带 --batch 时输出逐字不变（历史批次仍读顶层）。

const CLEAN_BATCH = "batch-r5b-20270101";
const LEGACY_BATCH = "batch-r5-20261231";
const CHECK_MJS = path.join(REPO_ROOT, "experiments", "progress-path-repair", "check.mjs");
const RUN_REPLAY_MJS = path.join(REPO_ROOT, "experiments", "progress-path-repair", "run-replay.mjs");

/** 跑 check.mjs / run-replay.mjs 的 CLI（与 AC 里那条命令同一入口，含退出码）。 */
function cli(script, args) {
  const res = spawnSync(process.execPath, [script, ...args], { encoding: "utf8", timeout: 180000, cwd: REPO_ROOT });
  return { code: res.status, stdout: res.stdout || "", stderr: res.stderr || "", json: (() => { try { return JSON.parse(res.stdout); } catch { return null; } })() };
}

/** 一份【离线】的载体副本：批次作用域的四个载体与共享冻结依赖都在，可随意篡改（不碰真载体）。 */
function offlineBatchRepo(t, batchId = CLEAN_BATCH) {
  const root = evidenceCopy(t);
  return { root, carrierRoot: path.join(root, "experiments", "progress-path-repair"), batchId, batchDir: path.join(root, "experiments", "progress-path-repair", "batches", batchId) };
}

test("批次作用域 AC1: --batch 用新批次【自己的】账本 —— claim 判「未评估」，⛔ 不是判「违规」", (t) => {
  const fx = offlineBatchRepo(t);
  assert.ok(fs.existsSync(path.join(fx.batchDir, "replay-preflight.json")), "前置：批次目录里有它自己的账本");

  // ⚠️ 「独立评分未交付」是**交付状态**，不是机制态：评价载体由另一个任务
  // （gap-progress-path-independent-evaluation）交付。本用例要验的是「判未评估是因为还没评分，
  // 不是因为载体读错了」，所以把评分载体显式拿掉，让这条分支在任何交付状态下都可复现；
  // 它到位后的绿形态由同一个用例的后半段与 AC5 侧用例覆盖。
  const evalsFile = path.join(fx.batchDir, "evaluations.jsonl");
  const evalsBytes = fs.existsSync(evalsFile) ? fs.readFileSync(evalsFile) : null;
  const hadEvals = evalsBytes !== null;
  if (hadEvals) fs.rmSync(evalsFile);

  const res = cli(CHECK_MJS, ["--claim", "replay", "--batch", CLEAN_BATCH, "--json", "--carrier-root", fx.carrierRoot]);
  assert.equal(res.code, 3, `NOT-EVALUATED 的码必须是 3（读它的两个消费者都只认 3）: ${res.stderr}`);
  assert.equal(res.json.state, "NOT-EVALUATED");
  assert.equal(res.json.exit, 3);

  // 读数：16 条运行、批次研究角色、在限额内 —— 而且**共享冻结依赖仍从父根读到**。
  assert.equal(res.json.readings.runs, 16);
  assert.equal(res.json.readings.batch_id, CLEAN_BATCH);
  assert.equal(res.json.readings.batch_role, "research");
  assert.equal(res.json.readings.within_call_limit, true);
  assert.equal(res.json.dependencies.corpus, "PASS", "corpus 是共享依赖：批次作用域下仍从父根读");

  // 判绿的形态必须干净：不得再出现「事件不在冻结语料里」（那是把 corpus 也搬进批次目录的后果）。
  assert.ok(!JSON.stringify(res.json).includes("EVENT-NOT-IN-FROZEN-CORPUS"), JSON.stringify(res.json.reasons));
  assert.deepEqual(res.json.reasons, [], "新批次不得被判违规");

  // 剩下的缺口只许是「独立评分未交付」这一类 —— 判「未评估」是**因为还没评分**，不是因为载体读错了。
  assert.equal(res.json.missing.length, 1, JSON.stringify(res.json.missing));
  assert.match(res.json.missing[0], /独立 judge 输出未交付/);

  // 作用域被写进输出（读数可核：读者能看出这些载体取自哪个根）。
  assert.equal(res.json.batch_scope.layout, "batch-dir");
  assert.equal(res.json.batch_scope.batch_id, CLEAN_BATCH);

  // ── 交付之后的绿形态（同一机制的另一条分支）────────────────────────────────────────────
  // 独立评分载体一旦到位，这条命令必须判 PASS：判据是「该批是否被独立评价过」，不是「评分永远缺席」。
  // ⛔ 反向的错法（把评分载体留在父根就判绿）由 AC1 末尾的污染用例挡住。
  if (!hadEvals) return; // 交付前的仓库：只有上面那条分支可跑（⛔ 不伪造评价载体）
  fs.writeFileSync(evalsFile, evalsBytes);
  const graded = cli(CHECK_MJS, ["--claim", "replay", "--batch", CLEAN_BATCH, "--json", "--carrier-root", fx.carrierRoot]);
  assert.equal(graded.code, 0, `评分交付后必须判 PASS: ${graded.stderr}`);
  assert.equal(graded.json.state, "PASS");
  assert.deepEqual(graded.json.reasons, []);
  assert.deepEqual(graded.json.missing, []);
  assert.equal(graded.json.readings.judge_outputs_bound, 16, "16 条评价必须绑到本批次的 run 上");
  assert.equal(graded.json.readings.judge_missing_outputs, 0);
  assert.equal(graded.json.readings.judge_self_evaluations, 0);

  // 污染负控：父根里本来就有**历史批次**的 16 条评价（fixture 从真实载体整份拷来），
  // 批次作用域必须只读自己目录里的那 16 条——读到父根的就会给出 16 条 JUDGE-OUTPUT-DANGLING
  // （父根那 16 条指向的 run_id 属于 batch-r5-20261231）。
  const polluted = offlineBatchRepo(t);
  const parentEvals = path.join(polluted.carrierRoot, "evaluations.jsonl");
  assert.ok(fs.existsSync(parentEvals), "前置：父根确实带着历史批次的评价载体（这才构成污染源）");
  const parentRunIds = fs.readFileSync(parentEvals, "utf8").trim().split("\n").map((l) => JSON.parse(l).run_id);
  assert.ok(parentRunIds.every((id) => id.endsWith("::batch-r5-20261231")), "前置：父根那 16 条属于历史批次");
  const scoped = cli(CHECK_MJS, ["--claim", "replay", "--batch", CLEAN_BATCH, "--json", "--carrier-root", polluted.carrierRoot]);
  assert.equal(scoped.code, 0, `批次作用域不得读父根的评价载体: ${scoped.stdout.slice(0, 400)}`);
  assert.equal(scoped.json.readings.judge_outputs_bound, 16);
  assert.equal(scoped.json.readings.judge_missing_outputs, 0);
  assert.ok(!scoped.json.reasons.some((r) => r.code === "JUDGE-OUTPUT-DANGLING"), JSON.stringify(scoped.json.reasons.slice(0, 3)));
});

test("批次作用域 负控一: 历史批次的违规读数原样保留，且 --batch <历史批次> 与缺省逐字相同", (t) => {
  const fx = offlineBatchRepo(t);
  const plain = cli(CHECK_MJS, ["--claim", "replay", "--json", "--carrier-root", fx.carrierRoot]);
  assert.equal(plain.code, 1);
  assert.equal(plain.json.state, "RED");
  const codes = plain.json.reasons.map((r) => r.code);
  assert.ok(codes.includes("BATCH-TOTAL-BUDGET-EXCEEDED"), JSON.stringify(codes));
  assert.ok(codes.includes("BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH"), JSON.stringify(codes));
  assert.equal(plain.json.readings.within_call_limit, false, "22 > 16 的读数不得因修复而消失");

  // 历史批次的四个载体就落在父根 ⇒ 显式点名它必须与缺省**逐字**相同（⛔ 不是「差不多」）。
  const named = cli(CHECK_MJS, ["--claim", "replay", "--batch", LEGACY_BATCH, "--json", "--carrier-root", fx.carrierRoot]);
  assert.equal(named.code, plain.code);
  assert.deepEqual(named.json.readings, plain.json.readings);
  assert.deepEqual(named.json.reasons, plain.json.reasons);
  assert.deepEqual(named.json.missing, plain.json.missing);
  assert.equal(named.json.batch_scope.layout, "legacy");
});

test("批次作用域 负控二: 换账本不换检测 —— 账本身份对不上仍报 BATCH-ACCOUNTING-MISBOUND", async (t) => {
  const fx = offlineBatchRepo(t);
  const { verifyHandoff, batchCarrierRels } = await import("../../experiments/progress-path-repair/run-replay.mjs");
  const carriers = batchCarrierRels(CLEAN_BATCH);
  assert.equal(carriers.layout, "batch-dir", "前置：这个批次是批次目录布局");

  // ① 正控：离线副本本身是干净的（⛔ 否则下面的红可能是恒红）。
  const clean = verifyHandoff({ repoRoot: fx.root, carriers });
  assert.equal(clean.research_admissibility, "not-evaluated");
  assert.deepEqual((clean.research_admission_reasons || []).map((r) => r.code), []);

  // ② 篡改【副本】的账本 batch_id（真载体不动）⇒ 混淆检测必须照样报。
  const ledgerFile = path.join(fx.batchDir, "replay-preflight.json");
  const ledger = JSON.parse(fs.readFileSync(ledgerFile, "utf8"));
  ledger.batch.batch_id = "batch-looks-like-another-one";
  fs.writeFileSync(ledgerFile, JSON.stringify(ledger));
  const misbound = verifyHandoff({ repoRoot: fx.root, carriers });
  assert.ok((misbound.research_admission_reasons || []).some((r) => r.code === "BATCH-ACCOUNTING-MISBOUND"), JSON.stringify(misbound.research_admission_reasons));
  assert.equal(misbound.research_admissibility, "rejected");

  // ③ 缺账本同理：缺值 ⇒ 具名缺失（⛔ 不得与「合格」同形）。
  fs.rmSync(ledgerFile);
  const absent = verifyHandoff({ repoRoot: fx.root, carriers });
  assert.ok((absent.research_admission_reasons || []).some((r) => r.code === "BATCH-ACCOUNTING-MISSING"), JSON.stringify(absent.research_admission_reasons));
  assert.equal(absent.handoff_integrity, "RED", "账本缺失必须让完整性判红，⛔ 不是「没东西可查所以放行」");
  assert.equal(absent.research_admissibility, "not-evaluated", "读不到账本就不能说批次合格（准入是「未评估」，不是「通过」）");
});

test("批次作用域: --batch 认不出的 id 是 USAGE(2)，⛔ 不静默退回顶层", (t) => {
  const fx = offlineBatchRepo(t);
  const res = cli(CHECK_MJS, ["--claim", "replay", "--batch", "batch-does-not-exist", "--json", "--carrier-root", fx.carrierRoot]);
  assert.equal(res.code, 2, "解析不出作用域 ⇒ 调用错误，不是一个判定");
  assert.match(res.stderr, /batch-does-not-exist/);
  assert.equal(res.json, null, "USAGE 不得打印判定载荷");
});

test("批次作用域 AC2: --verify-handoff 对新批次读它自己的账本；缺省/历史批次仍判 rejected", (t) => {
  const fx = offlineBatchRepo(t);
  const clean = cli(RUN_REPLAY_MJS, ["--verify-handoff", "--batch", CLEAN_BATCH, "--json"]);
  assert.equal(clean.code, 0, clean.stderr);
  assert.equal(clean.json.handoff_integrity, "PASS");
  assert.notEqual(clean.json.research_admissibility, "rejected");
  const cleanCodes = (clean.json.research_admission_reasons || []).map((r) => r.code);
  assert.deepEqual(cleanCodes, [], JSON.stringify(cleanCodes));
  assert.equal(clean.json.readings.batch_id, CLEAN_BATCH);
  assert.equal(clean.json.readings.burned_model_calls, 0);
  assert.equal(clean.json.readings.within_call_limit, true);
  assert.equal(clean.json.readings.runs, 16);
  // 准入不是 PASS：工程切换完整性 ≠ 研究可采纳（独立评分仍未交付）。
  assert.equal(clean.json.research_admissibility, "not-evaluated");
  assert.equal(clean.json.independent_evaluation, "required-from-R7-not-certified-here");

  // 负控一：历史批次仍须报两条具名违规，且 within_call_limit=false 可复现。
  for (const args of [["--verify-handoff", "--json"], ["--verify-handoff", "--batch", LEGACY_BATCH, "--json"]]) {
    const legacy = cli(RUN_REPLAY_MJS, args);
    const codes = (legacy.json.research_admission_reasons || []).map((r) => r.code);
    assert.ok(codes.includes("BATCH-TOTAL-BUDGET-EXCEEDED"), `${args.join(" ")}: ${JSON.stringify(codes)}`);
    assert.ok(codes.includes("BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH"), `${args.join(" ")}: ${JSON.stringify(codes)}`);
    assert.equal(legacy.json.research_admissibility, "rejected");
    assert.equal(legacy.json.readings.within_call_limit, false);
    assert.equal(legacy.json.readings.total_model_calls, 22);
  }
});
