#!/usr/bin/env node
// run-replay.mjs — R5 冻结四臂回放的【执行端】（GOAL-933 / AC-1118 / task gap-progress-path-replay-experiment）。
//
// 回答的问题：四个策略臂在**冻结的开发语料**上到底产出了什么——每一条运行的原始输出、耗时、错误、弃答、
// 实际成本与输入摘要——以及这些记录能不能交给一个**独立评价者**而不让策略自评？
//
// 分工（⛔ 不重复造判据，与 R0–R4 同一口径）：
//   · 验收态（PASS / RED / NOT-EVALUATED）只由冻结的 `check.mjs --claim replay` 产出；
//     本文件**从不**产出验收态，也不写任何 "status/verdict/pass" 字段（checker 的合成与自报守卫会具名拒绝）。
//   · 输入构造 / 截断 / 参考隔离 / 预算派生 / 运行收据：R3 `policies.mjs` + R4 `harness.mjs`（直接复用，
//     ⛔ 不另写一份截断或哈希实现——两份实现会对同一份可见快照给出不同答案）。
//   · 本文件只做前三者做不到的事：
//       ① **让冻结批次的批准可核**——R4 交付时明确留了这一条给 R5（`approval_binding` 当时只是一串
//          `sha256:f531…` 声明，重算不出载体）。这里把已批准文本原样落成一个可重算的载体
//          (`batch-approval.txt`)，于是同一条哈希既是「声明」也是「可当场重算的 path-sha256 绑定」。
//       ② **真的执行** —— 经 R4 `harness.runArm` 的注入缝发起受限模型调用，逐臂落盘完整记录。
//       ③ **独立评价的交接面** —— 产出 `judge-inputs.jsonl`（盲的、无参考、绑定回 run_id），
//          评价者（R7）读它，而不是读策略自己的输出。
//
// 三条边界是【机制】而不是叮嘱：
//   · 封存留出集：`renderPolicyRequest` 对 `split!=="dev"` 直接抛 `HOLDOUT-EVENT-REFUSED`，
//     本文件的计划里也**只**从 `split==="dev"` 的事件生成 run（读数 `sealed_queried=0`）。
//   · 参考隔离：候选输入载体只有 `corpus.jsonl`（protocol.referenceIsolation.candidateInputCarriers）；
//     每条策略请求在发出前被扫一遍参考标记键，0 命中才允许执行。
//   · 子进程受限：子进程以 `--tools ""`（无任何内置工具）+ 空 MCP + cwd=可丢弃 workspace 启动 ⇒
//     它**结构上**没有执行副作用的能力。运行收据里 `side_effects.performed=[]` 因此是**测量**而不是声明
//     （硬规则 4：一个结构上不可能取假的量不是测量——这里的修法是让「不可能」本身可核：argv 原样入记录）。
//
// 用法：
//   node experiments/progress-path-repair/run-replay.mjs --preflight [--batch <id>] [--batch-table <rel>] [--json]
//       只读预检：批准可核性 / 预算可派生 / 数据组 / 参考隔离。不写盘、不发调用。
//       批次作用域：载体按 `batch_id` 取址 —— 历史批次不可重启，新批次不被历史证据连带关掉。
//   node experiments/progress-path-repair/run-replay.mjs --preflight-offline [--batch <id>] [--json]
//       零模型离线预飞：真实计划 16/16 过 renderPrompt（冻结决策词表全文）+ 装饰行 stdout 解析。
//       全程 0 调用 / 0 联网 / 不 spawn launcher；⛔ 不判授权（未签发的新批次也能自检）。
//   node experiments/progress-path-repair/run-replay.mjs --run [--write] [--json]
//       执行 16 条（4 开发事件 × 4 臂）。没有 `--write` 就是 dry-run（只打印计划与执行器 argv）。
//   node experiments/progress-path-repair/run-replay.mjs --judge-input [--json]
//       由 `replay-records.jsonl` 派生盲评价输入（不读 reference，不产出评分）。
//   node experiments/progress-path-repair/run-replay.mjs --write-stop
//       把本次预检/停止事实写成具名记录 `replay-preflight.json`（未获授权或执行中止时的可复核交付）。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  ARM_ORDER,
  POLICY_ADAPTERS,
  derivePerRunBudget,
  extractActionJson,
  loadPolicySchema,
  parsePolicyAction,
  readCorpus,
  readFrozenBatch,
  renderPolicyRequest,
  renderPrompt,
} from "./policies.mjs";
import {
  CARRIER_ROOT,
  EXIT,
  GENERATOR_ID as HARNESS_GENERATOR_ID,
  REPO_ROOT,
  STATE,
  buildRunnerInput,
  createDisposableWorkspace,
  loadRunnerProtocol,
  preflight as harnessPreflight,
  runArm,
  scanLeaks,
  toRunRecord,
  withNetworkTrap,
} from "./harness.mjs";
import { sha256, verifyBinding, visibleSnapshotHash, verifyReplayAccounting, verifyRunReceipts, loadProtocol, batchRole } from "./check.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const TASK_ID = "gap-progress-path-replay-experiment";
export const BATCH_TASK_REL = `tasks/${TASK_ID}.md`;

export const APPROVAL_CARRIER_REL = "experiments/progress-path-repair/batch-approval.txt";
export const REPLAY_RECORDS_REL = "experiments/progress-path-repair/replay-records.jsonl";
export const JUDGE_INPUTS_REL = "experiments/progress-path-repair/judge-inputs.jsonl";
export const RAW_DIR_REL = "experiments/progress-path-repair/replay-raw";
export const PREFLIGHT_RECORD_REL = "experiments/progress-path-repair/replay-preflight.json";

// ── 批次作用域（R5b / task gap-progress-path-replay-compliant-batch-separation）────────────────
//
// R5 的执行端把「历史证据是否已存在」写成四个**固定路径**上的存在性检查，于是任何一个新批次都会被
// 判成 `BATCH-ALREADY-RECORDED`——「解释为什么不能重跑历史批次」的那道闸，连带把「跑一个**新**批次」
// 也关掉了。批次作用域修的就是这层：载体按 `batch_id` 取址，重启拒绝收窄为「**同一** batch_id 的重启」。
//
// ⛔ 历史批次 `batch-r5-20261231` 继续占着历史路径（records / preflight / judge-inputs / replay-raw 原地不动）：
// 它的 22/16 与 `burned_reason` 原文是诊断事实，改路径或删文件都等于抹账。
export const LEGACY_BATCH_ID = "batch-r5-20261231";
export const BATCH_DIR_REL = "experiments/progress-path-repair/batches";

export function isLegacyBatch(batchId) {
  return !batchId || batchId === LEGACY_BATCH_ID;
}

/**
 * 一个批次自己的四个载体路径（相对仓库根）。
 *
 *   legacy  —— 历史批次：沿用历史固定路径（只读，⛔ 不覆盖、不重写、不迁移）。
 *   batch-dir —— 新批次：`batches/<batch_id>/` 下自成一份，与历史批次互不取址。
 *
 * 返回 `{layout, batch_id, records, preflight, judge, raw, approval}`。
 */
export function batchCarrierRels(batchId = null) {
  if (isLegacyBatch(batchId)) {
    return {
      layout: "legacy",
      batch_id: LEGACY_BATCH_ID,
      records: REPLAY_RECORDS_REL,
      preflight: PREFLIGHT_RECORD_REL,
      judge: JUDGE_INPUTS_REL,
      raw: RAW_DIR_REL,
      approval: APPROVAL_CARRIER_REL,
    };
  }
  const dir = `${BATCH_DIR_REL}/${batchId}`;
  return {
    layout: "batch-dir",
    batch_id: batchId,
    records: `${dir}/replay-records.jsonl`,
    preflight: `${dir}/replay-preflight.json`,
    judge: `${dir}/judge-inputs.jsonl`,
    raw: `${dir}/replay-raw`,
    approval: `${dir}/batch-approval.txt`,
  };
}

/** 一个批次的冻结批次表在哪里（legacy 在任务体里；新批次在自己的批次目录里）。 */
export function batchTableRelFor(batchId = null) {
  return isLegacyBatch(batchId) ? BATCH_TASK_REL : `${BATCH_DIR_REL}/${batchId}/batch.md`;
}

/**
 * 解析「本次以哪个批次的名义跑」：显式 `--batch` 优先，否则取批次表自报的 batch_id，再否则历史批次。
 * `--batch-table` 可显式指定批次表载体（未签发的新批次用它的请求文本当表——那张表没有 approval_binding，
 * 于是机制上就是「无授权」）。
 */
export function resolveBatch({ repoRoot = REPO_ROOT, batchId = null, batchTableRel = null } = {}) {
  const rel = batchTableRel || batchTableRelFor(batchId);
  const batchRead = readFrozenBatch(repoRoot, rel);
  const resolved = batchId || batchRead.batch?.batch_id || LEGACY_BATCH_ID;
  return { batchId: resolved, batchTableRel: rel, batchRead, carriers: batchCarrierRels(resolved) };
}


export const GENERATOR_ID = `worker:${TASK_ID}`;
export const RUNNER_VERSION = "replay-runner-v1";

/** 子进程受限参数（⛔ 不是可选项：没有它们，收据里的 `performed: []` 就只是一句自报）。 */
export const CONFINEMENT_ARGS = Object.freeze([
  "--tools",
  "",
  "--strict-mcp-config",
  "--mcp-config",
  JSON.stringify({ mcpServers: {} }),
  "--max-turns",
  "1",
  "--output-format",
  "json",
]);

// 子进程环境里必须被摘掉的本会话标识：继承下去会让子会话以为自己是一棵更大会话树的一部分。
const ENV_DROP_PREFIXES = ["CLAUDE_CODE_", "CLAUDECODE", "CLAUDE_EFFORT", "CLAUDE_PID", "AI_AGENT", "CLAUDE_CLI_PATH"];

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";
const iso = (ms) => new Date(ms).toISOString();

// ── ① 让批准可核：把已批准文本落成可重算载体 ─────────────────────────────────────────────────

/**
 * 冻结批次的可核批准绑定。
 *
 * R4 交付时 `tasks/…replay-experiment.md#Frozen Batch Authorization` 的 `approval_binding` 只是
 * `sha256:<hex>` 的一串**声明**——harness 按 `protocol.authorization.unknownIsNotPermission` 把它判成
 * UNVERIFIED（`model_calls_allowed=false`）。R4 把「让批准可核」显式留给 R5。
 *
 * 本函数的做法**不新增任何授权、不改动任何数值**：把已批准文本（任务体 fenced block 里的原文，
 * 含各行换行、末尾一个换行）原样读成 `batch-approval.txt`，于是
 *   · `sha256(文件字节)` 应当**恰好等于**任务体声明的那串 hex（声明 ⇒ 可重算），
 *   · 同一个文件又直接构成 `{kind:"path-sha256", path, sha256}` 绑定（checker 当场重算）。
 * 两侧任一漂移都具名报错：这是「同一件事的两处载体」能被机械对账的最小形态。
 *
 * 返回 {state:"ok"|"missing"|"drift", binding?, reason?}。⛔ 不落回任何字面量、不猜规范化。
 */
export function loadApprovalBinding({ repoRoot = REPO_ROOT, declared = null, rel = APPROVAL_CARRIER_REL } = {}) {
  const abs = path.join(repoRoot, rel);
  let buf;
  try {
    buf = fs.readFileSync(abs);
  } catch (e) {
    return { state: "missing", reason: `${rel} (${e.code || e.message})` };
  }
  const actual = sha256(buf);
  const declaredHex = String(declared || "").replace(/^sha256:/i, "").toLowerCase();
  if (!declaredHex) {
    return { state: "drift", actual, reason: "冻结批次表没有 approval_binding 声明（缺值 = 未查，⛔ 不是「已批准」）" };
  }
  if (declaredHex !== actual) {
    return {
      state: "drift",
      actual,
      declared: declaredHex,
      reason: `${rel} 的字节摘要 ${actual} ≠ 冻结批次声明 ${declaredHex} ⇒ 批准文本与它声称的批准已脱钩`,
    };
  }
  return {
    state: "ok",
    actual,
    declared: declaredHex,
    binding: { kind: "path-sha256", path: rel, sha256: actual },
    text: buf.toString("utf8"),
  };
}

/** 已批准文本里声明的数值，与冻结批次表的数值逐项比对（两处载体必须说同一件事）。 */
export function crossCheckApprovalText(text, batch) {
  const reasons = [];
  const pick = (re) => {
    const m = re.exec(String(text || ""));
    return m ? m[1].trim() : null;
  };
  const pairs = [
    ["model", pick(/model=([^;\n]+)/), batch?.model],
    ["call_limit", pick(/call_limit=(\d+)/), batch?.call_limit],
    ["tool_call_limit", pick(/tool_call_limit=(\d+)/), batch?.tool_call_limit],
    ["wall_clock_limit_ms", pick(/wall_clock_limit_ms=(\d+)/), batch?.wall_clock_limit_ms],
  ];
  for (const [key, fromText, fromTable] of pairs) {
    if (fromText === null) {
      reasons.push({ code: "APPROVAL-TEXT-FIELD-MISSING", detail: `批准文本里没有 ${key}=…` });
      continue;
    }
    if (String(fromText) !== String(fromTable)) {
      reasons.push({ code: "APPROVAL-TEXT-TABLE-MISMATCH", detail: `${key}: 批准文本=${fromText} 冻结表=${fromTable}` });
    }
  }
  for (const arm of ARM_ORDER) {
    if (!new RegExp(`\\b${arm}\\b`).test(String(text || ""))) {
      reasons.push({ code: "APPROVAL-TEXT-ARM-MISSING", detail: `批准文本没有包含策略臂 ${arm}` });
    }
  }
  return reasons;
}

// ── ② 计划：4 开发事件 × 4 臂，封存一条都不查 ──────────────────────────────────────────────────

/**
 * 生成回放计划。只吃真实载体（corpus.jsonl 的 dev 组 + policy-schema.json 的四臂声明 + 冻结批次授权）。
 *
 * 每条计划条目带三样可核读数：
 *   · `request`  —— R3 渲染出的策略请求（预算、工具声明、info_set_sha256、参考标记 0 命中）；
 *   · `policy_record_id` —— 必须能在 R3 的 `policy-records.jsonl` 里找到同 (event, arm) 的记录
 *     （策略先行、运行其后：没有策略记录的运行会是「凭空跑」。缺 ⇒ NOT-EVALUATED）。
 *   · `run_id` —— R4 `runArm` 会产出的同一个 id（`<event>::<arm>::<batch>`），计划与记录据此对齐。
 */
export function planReplay({ repoRoot = REPO_ROOT, batchRead, corpusRead, schemaLoad, policyRecords, runnerProtocol } = {}) {
  const reasons = [];
  const corpus = corpusRead && corpusRead.state === "ok" ? corpusRead.records : null;
  if (!corpus) {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "CORPUS-UNAVAILABLE", detail: String(corpusRead?.reason || corpusRead?.state) }], plan: [] };
  }
  if (!isObj(batchRead) || batchRead.state !== "ok") {
    return {
      state: STATE.NOT_EVALUATED,
      reasons: [{ code: "BATCH-AUTHORIZATION-UNAVAILABLE", detail: String(batchRead?.reason || batchRead?.state) }],
      plan: [],
    };
  }
  if (!runnerProtocol) {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "RUNNER-PROTOCOL-UNAVAILABLE", detail: "runner-protocol.json 不可用" }], plan: [] };
  }
  if (schemaLoad?.state !== "ok") {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "POLICY-SCHEMA-UNAVAILABLE", detail: String(schemaLoad?.reason || schemaLoad?.state) }], plan: [] };
  }
  const batch = batchRead.batch;
  const devEvents = corpus.filter((r) => isObj(r) && r.split === "dev");
  const sealedEvents = corpus.filter((r) => isObj(r) && r.split === "sealed");
  if (!devEvents.length) {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "NO-DEV-EVENTS", detail: "corpus.jsonl 没有 dev 事件" }], plan: [] };
  }
  const runCount = devEvents.length * ARM_ORDER.length;
  const budget = derivePerRunBudget(batch, runCount);
  if (budget.state !== "ok") {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "BUDGET-NOT-DERIVABLE", detail: String(budget.reason || budget.state) }], plan: [] };
  }
  const policyById = new Map((Array.isArray(policyRecords) ? policyRecords : []).filter(isObj).map((r) => [`${r.event_id}::${r.arm}`, r]));
  const plan = [];
  for (const event of devEvents) {
    for (const arm of ARM_ORDER) {
      let request;
      try {
        request = renderPolicyRequest(arm, event, { corpusRecords: corpus, batch, runCount });
      } catch (e) {
        reasons.push({ code: e.code || "POLICY-RENDER-FAILED", detail: `${event.event_id}/${arm}: ${e.message}` });
        continue;
      }
      // 扫什么、不扫什么（这条分界是【契约】划的，不是为了让哪一轮变绿）：
      //   · 参考标记键：整条请求都不许有（参考隔离是全局的）。
      //   · 晚到键：只对【本事件的候选输入】判——那由 harness.buildRunnerInput 在构造输入时逐键扫并具名拒绝。
      //     而 P1 的 `feedback.entries[].outcome_class` 是协议声明的**效果反馈通道**
      //     （protocol.claims.replay.policyBranch：只用 observed_at <= decision_at 的【其它】开发组结果），
      //     拿全局晚到键扫它会把「协议明确允许的通道」判成泄漏。所以这里对它改判**时间**而不判键名。
      const leaks = scanLeaks(request, runnerProtocol);
      if (leaks.reference.length) {
        reasons.push({
          code: "REFERENCE-MARKER-IN-POLICY-REQUEST",
          detail: `${event.event_id}/${arm}: ${leaks.reference.slice(0, 3).join(",")}`,
        });
      }
      for (const [i, entry] of ((request.feedback && request.feedback.entries) || []).entries()) {
        const observed = Date.parse(entry.observed_at);
        if (!Number.isFinite(observed) || observed > Date.parse(request.decision_at)) {
          reasons.push({
            code: "FEEDBACK-FROM-FUTURE",
            detail: `${event.event_id}/${arm}: feedback.entries[${i}] observed_at=${entry.observed_at} > decision_at=${request.decision_at}`,
          });
        }
        if (entry.event_id === event.event_id) {
          reasons.push({ code: "FEEDBACK-INCLUDES-SELF", detail: `${event.event_id}/${arm}: 本事件自己的结果不得进入反馈` });
        }
      }
      const pol = policyById.get(`${event.event_id}::${arm}`);
      if (!pol) {
        reasons.push({ code: "POLICY-RECORD-MISSING", detail: `${event.event_id}/${arm} 没有 R3 的实际策略记录（策略先行，运行其后）` });
      } else {
        if (pol.policy_version !== request.policy_version) {
          reasons.push({ code: "POLICY-VERSION-DRIFT", detail: `${event.event_id}/${arm}: 记录=${pol.policy_version} 计划=${request.policy_version}` });
        }
        if (pol.info_set_sha256 !== request.info_set_sha256) {
          reasons.push({ code: "INFO-SET-DRIFT", detail: `${event.event_id}/${arm}` });
        }
      }
      plan.push({
        event_id: event.event_id,
        arm,
        policy_version: request.policy_version,
        policy_record_id: pol ? pol.record_id : null,
        run_id: `${event.event_id}::${arm}::${batch.batch_id}`,
        info_set_sha256: request.info_set_sha256,
        request_sha256: request.input_sha256,
        prompt_sha256: request.prompt_sha256,
        tools_declared: [...(request.tools_declared || [])],
        event_split: event.split,
        request,
        event,
      });
    }
  }
  return {
    state: reasons.length ? STATE.RED : STATE.PASS,
    reasons,
    plan,
    readings: {
      dev_events: devEvents.length,
      sealed_events_in_corpus: sealedEvents.length,
      sealed_queried: plan.filter((p) => p.event_split !== "dev").length,
      arms: [...ARM_ORDER],
      expected_runs: runCount,
      per_run_budget: budget.budget,
    },
  };
}

// ── ③ 预检：授权 / 预算 / 数据组 / 参考隔离，一样不够就不发调用 ───────────────────────────────

/**
 * 执行前预检。⛔ 任何一项不成立 ⇒ `model_calls_allowed=false`，执行端在【发调用之前】拒绝
 * （不是因为跑完之后结果不好看而不算数）。
 *
 * 返回 {state, reasons, plan, readings, authorization, batch, executor}。
 * `state==="PASS"` 是**允许发调用**的必要条件；它本身不是任何 AC 证据。
 */
/**
 * Existing evidence closes **this batch** across process restarts; never overwrite it to retry.
 *
 * ⛔ 作用域是 [carriers]（= 一个 batch_id）而不是「仓库里任何地方有证据」：历史批次占着历史路径，
 * 新批次落在自己的批次目录，两者互不取址 ⇒ 「历史批次不可重启」不再连带把「新批次可准备」也关掉。
 */
function recordedReplayFiles(repoRoot, carriers = batchCarrierRels(null)) {
  return [carriers.records, carriers.preflight, carriers.judge, carriers.raw].filter((rel) => {
    try { fs.lstatSync(path.join(repoRoot, rel)); return true; }
    catch (e) { return e.code !== "ENOENT"; }
  });
}

export function preflightReplay({
  repoRoot = REPO_ROOT,
  batchRead,
  approvalBinding = null,
  overrideApproval = null,
  batchId = null,
  batchTableRel = null,
} = {}) {
  const reasons = [];
  const bRead = batchRead || readFrozenBatch(repoRoot, batchTableRel || batchTableRelFor(batchId));
  const effectiveBatchId = batchId || bRead.batch?.batch_id || LEGACY_BATCH_ID;
  const carriers = batchCarrierRels(effectiveBatchId);
  const recorded = recordedReplayFiles(repoRoot, carriers);
  if (recorded.length) reasons.push({ code: "BATCH-ALREADY-RECORDED", detail: `closed evidence for ${carriers.batch_id}: ${recorded.join(", ")}; a restart of the SAME batch is not a new budget` });
  const corpusRead = readCorpus();
  const schemaLoad = loadPolicySchema();
  const runnerLoad = loadRunnerProtocol();

  let approval = null;
  if (overrideApproval) {
    // 测试/仪器缝：调用方显式给出「这次以什么名义跑」。⛔ 研究运行时它必须是 null。
    approval = overrideApproval;
  } else if (bRead.state === "ok") {
    approval = loadApprovalBinding({ repoRoot, declared: bRead.batch.approval_binding, rel: carriers.approval });
  }

  if (approval && approval.state !== "ok") {
    reasons.push({ code: "BATCH-APPROVAL-NOT-VERIFIABLE", detail: approval.reason });
  }
  if (bRead.state === "ok" && approval && approval.state === "ok") {
    reasons.push(...crossCheckApprovalText(approval.text, bRead.batch));
  }

  const planResult = planReplay({
    repoRoot,
    batchRead: bRead,
    corpusRead,
    schemaLoad,
    policyRecords: readJsonlFile(path.join(repoRoot, "experiments/progress-path-repair/policy-records.jsonl")).records,
    runnerProtocol: runnerLoad.state === "ok" ? runnerLoad.protocol : null,
  });
  reasons.push(...(planResult.reasons || []));

  // 预算/授权的最终判定交给 R4 的 preflight（唯一实现：审批绑定重算 + 预算整除 + 单次上限）。
  const authorization = harnessPreflight({
    batch: bRead.state === "ok" ? { ...bRead.batch, approval_binding: approval && approval.state === "ok" ? approval.binding : bRead.batch.approval_binding } : null,
    batchRel: bRead.reason,
    repoRoot,
    runCount: planResult.readings?.expected_runs ?? 0,
    approvalBinding: approval && approval.state === "ok" ? approval.binding : null,
    instrumentApproval: Boolean(overrideApproval && overrideApproval.instrumentApproval),
  });
  reasons.push(...authorization.reasons.filter((r) => !reasons.some((x) => x.code === r.code && x.detail === r.detail)));

  // 账本/记录也按批次取址：历史批次读历史路径，新批次读它自己的账本。
  const accounting = recorded.length
    ? verifyReplayAccounting(readJsonlFile(path.join(repoRoot, carriers.records)).records, {
        repoRoot,
        carrierRoot: path.join(repoRoot, path.dirname(carriers.preflight)),
        ledgerFile: path.join(repoRoot, carriers.preflight),
      })
    : null;
  if (accounting) reasons.push(...accounting.reasons);
  const ok = reasons.length === 0 && authorization.state === STATE.PASS;
  authorization.authorization.model_calls_allowed = ok;
  return {
    repoRoot,
    // ⛔ 预检只有两态：PASS（可执行）/ NOT-EVALUATED（不可执行，具名原因）。RED 留给 checker。
    state: ok ? STATE.PASS : STATE.NOT_EVALUATED,
    reasons,
    plan: planResult.plan || [],
    authorization,
    batch: bRead.state === "ok" ? bRead.batch : null,
    batch_id: effectiveBatchId,
    batch_table: batchTableRel || batchTableRelFor(batchId),
    carriers,
    approval,
    readings: {
      ...(planResult.readings || {}),
      batch_id: effectiveBatchId,
      batch_state: bRead.state,
      approval_state: approval ? approval.state : "not-loaded",
      approval_sha256: approval && approval.actual ? approval.actual : null,
      ...(accounting?.readings || {}),
      model_calls_allowed: authorization.authorization?.model_calls_allowed === true,
    },
  };
}

// ── ④ 执行器：受限子进程（唯一会花钱的那一段）────────────────────────────────────────────────

function scrubbedEnv(base = process.env) {
  const out = {};
  for (const [k, v] of Object.entries(base)) {
    if (v === undefined) continue;
    if (ENV_DROP_PREFIXES.some((p) => k === p || k.startsWith(p))) continue;
    out[k] = v;
  }
  return out;
}

/** 一次调用要发的 argv（⛔ 不含 prompt：prompt 单独传递，测试据此断言受限参数在先）。 */
export function executorArgv({ model, launcher = "claude" } = {}) {
  return [launcher, "--model", String(model), ...CONFINEMENT_ARGS];
}

/**
 * 唯一会 spawn 执行器的地方的计数表。
 *
 * 为什么要有它：`--preflight-offline` 声称「0 次模型调用」，但「0」在一个从不 spawn 的函数里是自证的
 * （硬规则 4：结构上不可能取假的量不是测量）。把计数放在【唯一 spawn 点】上，离线预飞报告的就是
 * 「本次运行期间 spawn 点被进过几次」——如果哪天离线路径悄悄接上执行器，这个数会动。
 */
export const SPAWN_COUNTER = { count: 0 };

/** 具名错误（⛔ 不静默降级：每条拒绝都必须带一个可检索的 code）。 */
function namedError(code, detail) {
  const e = new Error(`${code}${detail ? `: ${detail}` : ""}`);
  e.code = code;
  return e;
}

/**
 * 把 launcher 的 stdout 解成结果对象（`{result: string, ...}`）。**唯一实现**，执行器与离线预飞共用。
 *
 * ⛔ 这里修的是 R5 真实烧过的那个缺陷：launcher 会在结果 JSON **之前**打一行非结果装饰
 * （如 `[claude-code:unrecognized_model] {...}`），整段 `JSON.parse` 因此失败，2+2 次调用就这么没了。
 * 修法不是「再猜一次」，而是：整段解析不成就逐行从后往前找**带字符串 `result` 的对象**；
 * 一个都找不到 ⇒ 具名 `PARSE-NO-RESULT`（⛔ 不猜、不截断字符串、不把半行当结果）。
 *
 * 关键点是这个函数**不花钱就能跑**：离线预飞把同形的 stdout 喂进来，于是这类缺陷在发第一次调用
 * 之前就暴露，而不是靠烧调用去发现。
 */
export function decodeLauncherStdout(stdout) {
  const text = String(stdout ?? "");
  const accept = (doc) => isObj(doc) && typeof doc.result === "string";
  try {
    const whole = JSON.parse(text.trim());
    if (accept(whole)) return whole;
  } catch {
    /* 装饰行 ⇒ 落到逐行回退 */
  }
  for (const line of text.trim().split("\n").reverse()) {
    const t = line.trim();
    if (!t.startsWith("{")) continue;
    try {
      const candidate = JSON.parse(t);
      if (accept(candidate)) return candidate;
    } catch {
      /* 装饰行/半行：继续往前找 */
    }
  }
  throw namedError("PARSE-NO-RESULT", `stdout 里找不到带字符串 result 的对象（前 800 字节：${text.slice(0, 800)}）`);
}

/**
 * 真执行器：spawn 一个**没有工具**的受限会话，问它一个公开决策面。
 *
 * 关键性质（都是可核的，不是承诺）：
 *   · `--tools ""` ⇒ 子进程没有任何内置工具（Bash/Write/网络全无）⇒ 它**不可能**产生副作用；
 *   · 空 MCP + `--strict-mcp-config` ⇒ 不继承本仓的 MCP 服务器；
 *   · cwd = 本次 disposable workspace（仓库之外），收据里绑回同一个 workspace；
 *   · 本会话的 CLAUDE_CODE_* 环境被摘掉，子会话不知道自己在一棵更大的会话树里。
 * 返回 `{execute(prompt) -> {text, meta}}`；`meta` 是子进程自报的计量与成本（⛔ 不当成证据：
 * 证据是落盘的 raw 文本 + 收据，meta 只进 cost 字段）。
 */
export function createClaudeExecutor({ model, launcher = "claude", cwd, timeoutMs, env = null } = {}) {
  return {
    kind: "confined-claude",
    argv_prefix: executorArgv({ model, launcher }),
    execute(prompt, ctx = {}) {
      const argv = [...executorArgv({ model, launcher }).slice(1), "-p", prompt];
      // cwd 优先取【本次运行的 disposable workspace】——收据里说「子进程在可丢弃副本里跑」才是真的；
      // 没有 workspace 时才退到显式给定的临时目录（两者都必须在仓库之外）。
      const workdir = ctx.workspace && ctx.workspace.path ? ctx.workspace.path : cwd;
      const startedMs = Date.now();
      SPAWN_COUNTER.count += 1;
      const res = spawnSync(launcher, argv, {
        cwd: workdir,
        env: env || scrubbedEnv(),
        encoding: "utf8",
        timeout: timeoutMs,
        maxBuffer: 64 * 1024 * 1024,
      });
      const durationMs = Date.now() - startedMs;
      const stdout = String(res.stdout || "");
      const stderr = String(res.stderr || "");
      if (res.error) {
        const err = new Error(`${res.error.code || "SPAWN-FAILED"}: ${res.error.message}`);
        err.code = res.error.code === "ETIMEDOUT" ? "WALL-CLOCK-LIMIT-EXCEEDED" : "EXECUTOR-SPAWN-FAILED";
        err.meta = { duration_ms: durationMs, argv_prefix: executorArgv({ model, launcher }), cwd: workdir, stderr_tail: stderr.slice(-2000) };
        throw err;
      }
      if (res.status !== 0) {
        const err = new Error(`EXECUTOR-EXIT-${res.status}: ${(stderr || stdout).slice(-1500).trim()}`);
        err.code = "EXECUTOR-NONZERO-EXIT";
        err.meta = { duration_ms: durationMs, exit_status: res.status, cwd: workdir, stderr_tail: stderr.slice(-2000) };
        throw err;
      }
      // stdout 的解码是**唯一实现**（decodeLauncherStdout）：装饰行在前时逐行回退，找不到 result 就具名
      // `PARSE-NO-RESULT`。同一条路径被 `--preflight-offline` 在【零调用】下跑一遍。
      let doc;
      try {
        doc = decodeLauncherStdout(stdout);
      } catch (e) {
        const err = new Error(e.message);
        err.code = e.code || "PARSE-NO-RESULT";
        err.meta = { duration_ms: durationMs, argv_prefix: executorArgv({ model, launcher }), cwd: workdir };
        throw err;
      }
      if (doc.is_error === true) {
        const err = new Error(`EXECUTOR-IS-ERROR: ${String(doc.result).slice(0, 800)}`);
        err.code = "EXECUTOR-IS-ERROR";
        err.meta = { duration_ms: durationMs, usage: doc.usage || null, total_cost_usd: doc.total_cost_usd ?? null };
        throw err;
      }
      return {
        text: doc.result,
        meta: {
          duration_ms: Number.isFinite(doc.duration_ms) ? doc.duration_ms : durationMs,
          duration_api_ms: Number.isFinite(doc.duration_api_ms) ? doc.duration_api_ms : null,
          num_turns: Number.isFinite(doc.num_turns) ? doc.num_turns : null,
          session_id: isNonEmptyString(doc.session_id) ? doc.session_id : null,
          total_cost_usd: Number.isFinite(doc.total_cost_usd) ? doc.total_cost_usd : null,
          usage: isObj(doc.usage) ? doc.usage : null,
          model_requested: model,
          model_reported: isNonEmptyString(doc.model) ? doc.model : null,
        },
      };
    },
  };
}

/**
 * 仪器的桩执行器：**不发起任何模型调用**，只回一条合规的公开决策面。
 * 它产出的记录**必须**带 `synthetic: true`（checker 的合成守卫会具名拒绝），因此不能被当成研究证据。
 */
export function createStubExecutor({ text = null } = {}) {
  let n = 0;
  return {
    kind: "stub",
    argv_prefix: null,
    execute(prompt, ctx = {}) {
      n += 1;
      const features = (ctx.request?.input?.features || []).map((f) => f.name);
      const body =
        text ||
        JSON.stringify({
          public_decision: "continue",
          evidence_refs: features.slice(0, 2),
          recommended_action: "continue",
          testable_prediction: { statement: "下一轮仍有可派任务", observable: "ready pool 非空", falsified_if: "ready pool 为空" },
          abstain: false,
        });
      return {
        text: body,
        meta: { duration_ms: 7, num_turns: 1, total_cost_usd: 0, usage: { input_tokens: 0, output_tokens: 0 }, model_requested: "stub", model_reported: "stub", calls: n },
      };
    },
  };
}

// ── ⑤ 执行：逐（事件 × 臂）跑一条，落盘完整记录 ──────────────────────────────────────────────

/**
 * 记录信封的三件事（⛔ 与「运行发生了什么」无关，是**装配**，因此可以脱离运行重算）：
 *   ① `batch.policy_versions` —— 协议 `budget.experimentBatches.requiredFields` 要的十项之一，
 *      取值是**冻结批次里声明的四臂版本**（`{arm: policy_version}`），不是运行时猜的；
 *   ② `batch.approval_binding` —— 必须是**可核的 path-sha256 绑定**（不是声明串），
 *      否则 checker 的 `verifyBinding(batch.approval_binding)` 判未核 ⇒ `BATCH-APPROVAL-UNVERIFIED`；
 *   ③ `judge_input` —— 每条已执行记录指向它在 judge-inputs.jsonl 里的交接条目
 *      （id 由 run_id 派生，因此先写记录、后写交接面也不会错位）。
 *
 * 为什么单独拎出来：首轮真实批次里这三项被装配漏了（记录本体、raw 绑定、计量、收据都对），
 * 于是 `--claim replay` 报 RED。修法是**重算信封**而不是重跑调用——用掉的 16 次调用不可重来，
 * 也不该为了一个字段再花一批钱。本函数同时是「重新装配」的唯一实现（⛔ 不另写一份）。
 */
export function finalizeEnvelope(record, { approvalSource = null, carriers = null } = {}) {
  if (!isObj(record)) return record;
  const judgeCarrier = (carriers && carriers.judge) || JUDGE_INPUTS_REL;
  const batch = isObj(record.batch)
    ? {
        ...record.batch,
        // ① 四臂版本来自实现侧注册表（与 policy-schema.json 由 R3 的 assertRegistryMatchesSchema 对账）。
        policy_versions: Object.fromEntries(ARM_ORDER.map((a) => [a, POLICY_ADAPTERS[a].policy_version])),
        // ② 可核绑定优先；没有就原样保留（让 checker 具名报未核，⛔ 不伪造一个能过的绑定）。
        approval_binding: approvalSource || record.batch.approval_binding,
      }
    : record.batch;
  return {
    ...record,
    batch,
    // ③ 交接条目的 id 只由 run_id 决定 ⇒ 记录与 judge-inputs.jsonl 必然对齐。
    judge_input: { kind: "carrier-record", carrier: judgeCarrier, id: `ji:${record.run_id}` },
  };
}

/** 重新装配已落盘记录的信封（⛔ 不重新调用模型）：只重算上面三项，逐字段比对并报出改了什么。 */
export function reassembleCarrier({ repoRoot = REPO_ROOT, carriers = null } = {}) {
  const rels = carriers || batchCarrierRels(null);
  const read = readJsonlFile(path.join(repoRoot, rels.records));
  if (read.state !== "ok") return { state: "NOT-EVALUATED", reason: `${rels.records}: ${read.reason || read.state}`, changes: [] };
  const approval = loadApprovalBinding({ repoRoot, declared: readFrozenBatch(repoRoot, batchTableRelFor(rels.batch_id)).batch?.approval_binding ?? null, rel: rels.approval });
  const approvalSource = approval.state === "ok" ? approval.binding : null;
  const changes = [];
  const next = [];
  for (const rec of read.records) {
    if (!isObj(rec)) {
      next.push(rec);
      continue;
    }
    const rebuilt = finalizeEnvelope(rec, { approvalSource, carriers: rels });
    const diff = [];
    for (const key of new Set([...Object.keys(rec), ...Object.keys(rebuilt)])) {
      const a = JSON.stringify(rec[key] ?? null);
      const b = JSON.stringify(rebuilt[key] ?? null);
      if (a !== b) diff.push(key);
    }
    if (diff.length) changes.push({ run_id: rec.run_id, changed_keys: diff.sort() });
    // 原始响应绑定必须仍然可核（⛔ 重新装配不得动证据侧字段）。
    if (isObj(rec.raw_response)) {
      const v = verifyBinding(rec.raw_response, { repoRoot });
      if (!v.ok || v.verified !== true) {
        return { state: "RED", reason: `raw_response 不可核: ${rec.run_id} ${v.code || ""}`, changes };
      }
    }
    next.push(rebuilt);
  }
  // 证据字段一律拒绝被重算改动：只允许这三个信封键出现在差异里。
  const allowed = new Set(["batch", "judge_input"]);
  const illegal = changes.flatMap((c) => c.changed_keys.filter((k) => !allowed.has(k)));
  if (illegal.length) return { state: "RED", reason: `重算越界: ${[...new Set(illegal)].join(",")}`, changes };
  return { state: "PASS", records: next, changes, approval_state: approval.state };
}

export const STOP_RULES = Object.freeze({
  armConsecutiveFailures: 2,
  // 单次调用上限来自冻结批次（stop_rules 里的 900000ms），⛔ 不在此处写死。
});

/**
 * 跑完计划里的全部运行。
 *
 * 与冻结契约的关系（⛔ 不发明规则，只执行它们）：
 *   · 每条运行经 R4 `runArm`：授权 → 截断 → 参考隔离 → 路由 → 副作用边界 → 计量 → 取消/失败 → 清理；
 *   · 每条运行一个 disposable workspace，收据绑回同一个 workspace_id；
 *   · 原始输出去写 `replay-raw/<event>__<arm>.txt`，记录里的 `raw_response` 是它的 path-sha256 绑定；
 *   · 失败/取消照样落盘（`outcome` + `failure{reason,phase,at}`）——「没成功」不是「没发生」；
 *   · 停止规则：单次调用超批次上限 ⇒ 停；同一臂连续失败 2 次 ⇒ 停；调用数触到 call_limit ⇒ 停。
 *     停下时**已跑完的记录照样保留**，`stop` 字段写清在哪一步、为什么（⛔ 不删掉半批)。
 *
 * @returns {{state, records, runs, stop, readings, executor_meta}} state ∈ {PASS, NOT-EVALUATED}
 */
export async function executeReplay({
  repoRoot = REPO_ROOT,
  preflight,
  executor,
  now = () => Date.now(),
  onRun = null,
  synthetic = false,
  // 原始响应落盘的目录与「绑定路径相对谁计算」是**两个**参数（默认同一处 = 仓库内的 replay-raw/）。
  // 测试必须能把它们一起指到临时目录：否则跑一次测试就会覆盖已落盘的研究原始输出。
  rawRoot = null,
  bindingBase = null,
} = {}) {
  const plan = preflight?.plan || [];
  const batch = preflight?.batch || null;
  // 批次作用域：默认取本次预检解析出的载体布局；直接调用（测试/仪器）时按 batch_id 重算。
  const carriers = preflight?.carriers || batchCarrierRels(batch?.batch_id ?? null);
  const authorization = preflight?.authorization?.authorization || null;
  const reasons = [];
  if (preflight?.state !== STATE.PASS) {
    return {
      state: STATE.NOT_EVALUATED,
      records: [],
      runs: 0,
      stop: { code: "PREFLIGHT-NOT-PASS", detail: "预检未通过 ⇒ 一条调用都不发", preflight_state: preflight?.state ?? null },
      readings: { runs_executed: 0, model_calls: 0 },
      reasons: preflight?.reasons || [{ code: "PREFLIGHT-NOT-PASS", detail: "no preflight" }],
    };
  }
  if (recordedReplayFiles(repoRoot, carriers).length) {
    return { state: STATE.NOT_EVALUATED, records: [], runs: 0,
      stop: { code: "BATCH-ALREADY-RECORDED", detail: "persisted evidence cannot be rerun or reset" },
      readings: { runs_executed: 0, model_calls: 0 }, reasons: [{ code: "BATCH-ALREADY-RECORDED", detail: repoRoot }] };
  }
  if (!executor) {
    return {
      state: STATE.NOT_EVALUATED,
      records: [],
      runs: 0,
      stop: { code: "EXECUTOR-MISSING", detail: "没有注入执行器" },
      readings: { runs_executed: 0, model_calls: 0 },
      reasons: [{ code: "EXECUTOR-MISSING", detail: "没有注入执行器" }],
    };
  }

  const runnerLoad = loadRunnerProtocol();
  if (runnerLoad.state !== "ok") {
    return {
      state: STATE.NOT_EVALUATED,
      records: [],
      runs: 0,
      stop: { code: "RUNNER-PROTOCOL-UNAVAILABLE", detail: runnerLoad.reason },
      readings: { runs_executed: 0, model_calls: 0 },
      reasons: [{ code: "RUNNER-PROTOCOL-UNAVAILABLE", detail: runnerLoad.reason }],
    };
  }
  const runnerProtocol = runnerLoad.protocol;
  const corpusRead = readCorpus();
  const corpusRecords = corpusRead.state === "ok" ? corpusRead.records : [];
  const corpusBinding = corpusRead.state === "ok" ? { kind: "path-sha256", path: "experiments/progress-path-repair/corpus.jsonl", sha256: sha256(corpusRead.bytes) } : null;
  const policyBinding = (() => {
    const f = path.join(repoRoot, "experiments/progress-path-repair/policy-records.jsonl");
    try {
      return { kind: "path-sha256", path: "experiments/progress-path-repair/policy-records.jsonl", sha256: sha256(fs.readFileSync(f)) };
    } catch {
      return null;
    }
  })();
  const approvalSource = preflight.approval && preflight.approval.state === "ok" ? preflight.approval.binding : null;

  const records = [];
  const executorMeta = [];
  const callLimit = Number(batch?.call_limit);
  let modelCalls = 0;
  let stop = null;
  let consecutive = { arm: null, count: 0 };

  for (const item of plan) {
    if (Number.isFinite(callLimit) && modelCalls >= callLimit) {
      stop = { code: "BUDGET-CALL-LIMIT-REACHED", detail: `已用 ${modelCalls} / 上限 ${callLimit}`, at: iso(now()) };
      break;
    }
    const workspace = createDisposableWorkspace({ root: os.tmpdir(), repoRoot, label: `pp-replay-${item.arm}` });
    const startedMs = now();
    let run;
    let callMeta = null;
    try {
      const wrapped = async (args) => {
        const out = executor.execute(args.prompt, args);
        callMeta = out.meta || null;
        executorMeta.push({ run_id: item.run_id, ...(out.meta || {}) });
        return out.text;
      };
      const { result, network_calls } = await withNetworkTrap(() =>
        runArm({
          arm: item.arm,
          event: item.event,
          corpusRecords,
          batch,
          runCount: plan.length,
          authorization,
          workspace,
          modelCall: wrapped,
          runnerProtocol,
          perCallWallClockLimitMs: batch?.per_call_wall_clock_limit_ms ?? batch?.wall_clock_limit_ms ?? null,
          now,
          generatorId: GENERATOR_ID,
          cleanup: true,
        }),
      );
      if (network_calls !== 0) reasons.push({ code: "NETWORK-CALL-OBSERVED", detail: `${item.run_id}: ${network_calls}` });
      modelCalls += 1;
      run = result;
    } catch (e) {
      // 运行在 harness 内部就失败了（授权/输入/路由/边界/执行器抛错）——照样落一条记录，不吞。
      modelCalls += 1;
      const at = iso(now());
      run = {
        record: {
          run_id: item.run_id,
          event_id: item.event_id,
          arm: item.arm,
          policy_version: item.policy_version,
          generator_id: GENERATOR_ID,
          batch: batch
            ? {
                batch_id: batch.batch_id,
                approval_binding: approvalSource,
                approved_at: batch.approved_at,
                model: batch.model,
                call_limit: batch.call_limit,
                tool_call_limit: batch.tool_call_limit,
                wall_clock_limit_ms: batch.wall_clock_limit_ms,
                stop_rules: batch.stop_rules,
                retry_rules: batch.retry_rules,
                policy_versions: Object.fromEntries(ARM_ORDER.map((a) => [a, POLICY_ADAPTERS[a].policy_version])),
                source: batch.source || null,
              }
            : null,
          model: { id: batch?.model || "unbound", params_sha256: sha256(Buffer.from(JSON.stringify({ model: batch?.model || null, policy_version: item.policy_version }), "utf8")) },
          info_set_sha256: item.info_set_sha256,
          tools_declared: [...item.tools_declared],
          executed: true,
          outcome: "failed",
          raw_response: null,
          usage: { model_calls: 1, tool_calls: 0, wall_ms: Math.max(0, now() - startedMs) },
          holdout_consumed_after_freeze: false,
          started_at: iso(startedMs),
          ended_at: at,
          decision_at: item.request?.decision_at ?? null,
          sources: [],
          failure: { reason: String(e.message || e).slice(0, 600), phase: "runner", at, error_code: e.code || "RUNNER-ERROR" },
          receipt: null,
        },
        raw: null,
      };
      if (callMeta) executorMeta.push({ run_id: item.run_id, ...callMeta });
      workspace.cleanup();
    }

    // 原始输出去写盘（只有拿到 raw 时才写）；绑定当场重算。
    let rawBinding = null;
    if (run.raw !== null && isNonEmptyString(run.raw)) {
      const rootDir = rawRoot ? path.resolve(rawRoot) : path.join(repoRoot, carriers.raw);
      const abs = path.join(rootDir, `${item.event_id}__${item.arm}.txt`);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, run.raw, "utf8");
      // 绑定路径是【相对 bindingBase】的：生产下 = 仓库根（checker 能当场重算）；
      // 测试下可指到临时目录（同一份重算逻辑，不另写一条「测试专用」的校验）。
      const rel = path.relative(path.resolve(bindingBase || repoRoot), abs).split(path.sep).join("/");
      rawBinding = { kind: "path-sha256", path: rel, sha256: sha256(Buffer.from(run.raw, "utf8")) };
    }
    const sources = [corpusBinding, policyBinding, approvalSource].filter(Boolean);
    const assembled = toRunRecord(run, {
      rawResponseBinding: rawBinding,
      bindingRoot: bindingBase || repoRoot,
      sources,
      apply: {
        decision_at: run.record.decision_at ?? item.request?.decision_at ?? null,
        batch: run.record.batch,
        runner: { runner_version: RUNNER_VERSION, executor: executor.kind, argv_prefix: executor.argv_prefix, confinement: CONFINEMENT_ARGS },
        cost: callMeta
          ? {
              total_cost_usd: callMeta.total_cost_usd,
              duration_api_ms: callMeta.duration_api_ms,
              num_turns: callMeta.num_turns,
              usage: callMeta.usage,
              model_requested: callMeta.model_requested,
              model_reported: callMeta.model_reported,
              session_id: callMeta.session_id,
            }
          : null,
        executor_duration_ms: callMeta && Number.isFinite(callMeta.duration_ms) ? callMeta.duration_ms : null,
        dry_run: false,
      },
    });
    const record = finalizeEnvelope(synthetic ? { ...assembled.record, synthetic: true } : assembled.record, { approvalSource });
    if (!assembled.ok) {
      reasons.push({ code: "RAW-RESPONSE-UNBOUND", detail: `${item.run_id}: ${assembled.reason}` });
    }
    records.push(record);
    if (onRun) onRun(record, item);

    // 停止规则：同一臂连续失败 2 次 ⇒ 停。
    if (record.outcome === "failed" || record.outcome === "cancelled") {
      consecutive = consecutive.arm === item.arm ? { arm: item.arm, count: consecutive.count + 1 } : { arm: item.arm, count: 1 };
      if (consecutive.count >= STOP_RULES.armConsecutiveFailures) {
        stop = {
          code: "STOP-RULE-ARM-CONSECUTIVE-FAILURES",
          detail: `臂 ${item.arm} 连续失败 ${consecutive.count} 次`,
          at: iso(now()),
        };
        break;
      }
      if (record.failure?.error_code === "WALL-CLOCK-LIMIT-EXCEEDED") {
        stop = { code: "STOP-RULE-CALL-WALL-CLOCK", detail: `${item.run_id} 超过单次调用上限`, at: iso(now()) };
        break;
      }
    } else {
      consecutive = { arm: null, count: 0 };
    }
  }

  const executed = records.filter((r) => r.executed === true);
  const fourArm = new Map();
  for (const r of executed) fourArm.set(r.event_id, (fourArm.get(r.event_id) || new Set()).add(r.arm));
  const completeEvents = [...fourArm.values()].filter((s) => ARM_ORDER.every((a) => s.has(a))).length;

  return {
    state: reasons.length ? STATE.NOT_EVALUATED : STATE.PASS,
    records,
    runs: records.length,
    stop,
    reasons,
    readings: {
      planned_runs: plan.length,
      runs_executed: records.length,
      model_calls: modelCalls,
      arm_complete_events: completeEvents,
      outcomes: records.reduce((acc, r) => ({ ...acc, [r.outcome]: (acc[r.outcome] || 0) + 1 }), {}),
      // 计划里一条 sealed 都没有 ⇒ 「留出集未查询」是构造性的，不是自报的。
      sealed_queried: plan.filter((p) => p.event_split !== "dev").length,
      total_cost_usd: executorMeta.reduce((n, m) => n + (Number.isFinite(m.total_cost_usd) ? m.total_cost_usd : 0), 0),
      wall_ms_total: records.reduce((n, r) => n + (Number.isFinite(r.usage?.wall_ms) ? r.usage.wall_ms : 0), 0),
    },
  };
}

// ── ⑥ 独立评价的交接面：盲输入，只从 run 记录派生 ─────────────────────────────────────────────

/**
 * 由**已落盘**的运行记录派生独立评价者的输入。
 *
 * 三条性质（AC4 要的正是它们）：
 *   ① **不读参考**：本函数只读 `replay-records.jsonl`（以及它绑定的 raw 文件），不打开
 *      `reference.jsonl` / `sealed-reference.jsonl`，也不把它们的内容放进任何字段；
 *   ② **可追溯**：每条输入带 `run_id` + `response_binding`（raw 文件的 path-sha256），评价结论可以
 *      一路回到某一臂的某一次真实运行；
 *   ③ **不让策略自评**：输入里带 `generator_id`（禁止同身份的评分者），不带任何「哪一臂更好」的提示。
 *
 * ⛔ 本函数不产出任何评分：评分是 R7 的事（`evaluations.jsonl`）。这里只交输入。
 */
export function buildJudgeInputs({ repoRoot = REPO_ROOT, records = null, runnerProtocol = null, carriers = null } = {}) {
  const judgeCarrier = (carriers && carriers.judge) || JUDGE_INPUTS_REL;
  const load = runnerProtocol ? { state: "ok", protocol: runnerProtocol } : loadRunnerProtocol();
  if (load.state !== "ok") {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "RUNNER-PROTOCOL-UNAVAILABLE", detail: load.reason }], inputs: [] };
  }
  let recs = records;
  if (!recs) {
    const read = readJsonlFile(path.join(repoRoot, (carriers && carriers.records) || REPLAY_RECORDS_REL));
    if (read.state !== "ok") {
      return {
        state: STATE.NOT_EVALUATED,
        reasons: [{ code: "REPLAY-RECORDS-UNAVAILABLE", detail: `${(carriers && carriers.records) || REPLAY_RECORDS_REL}: ${read.reason || read.state}` }],
        inputs: [],
      };
    }
    recs = read.records;
  }
  const reasons = [];
  const inputs = [];
  for (const r of recs) {
    if (!isObj(r) || r.executed !== true) continue;
    if (!isObj(r.raw_response)) {
      // 失败/取消的运行没有响应体：评价者拿不到可比输入，如实跳过并计数（⛔ 不伪造一份空输出）。
      continue;
    }
    const leaks = scanLeaks(r.raw_response, load.protocol);
    if (!leaks.clean) reasons.push({ code: "JUDGE-INPUT-REFERENCE-LEAK", detail: `${r.run_id}` });
    const input = {
      judge_input_id: `ji:${r.run_id}`,
      run_id: r.run_id,
      event_id: r.event_id,
      arm: r.arm,
      policy_version: r.policy_version,
      decision_at: r.decision_at ?? null,
      info_set_sha256: r.info_set_sha256,
      response_binding: r.raw_response,
      outcome: r.outcome,
      usage: r.usage,
      cost: r.cost ?? null,
      generator_id: r.generator_id,
      // 评价者必须与生成者不同身份（R4/协议既有的 generator≠evaluator 口径），输入里显式带上禁止身份。
      evaluator_must_differ_from: [r.generator_id],
      arm_token: sha256(Buffer.from(`${r.run_id}`, "utf8")).slice(0, 12),
      blindable: { arm_field: "arm", token_field: "arm_token", label_visible_to_evaluator: true },
      reference_visible: false,
      reference_marker_hits: leaks.reference.length,
      sources: [r.raw_response],
    };
    inputs.push(input);
  }
  return {
    state: reasons.length ? STATE.RED : inputs.length ? STATE.PASS : STATE.NOT_EVALUATED,
    reasons,
    inputs,
    readings: { judge_inputs: inputs.length, skipped_without_response: recs.filter((r) => isObj(r) && r.executed === true && !isObj(r.raw_response)).length },
  };
}

// ── ⑦ 具名 preflight/stop 记录 ────────────────────────────────────────────────────────────────

/**
 * 把预检/停止事实写成可复核记录。**这是「未获授权」这条分支的交付物**：
 * 它明说「一条调用都没发、封存集一条都没查、为什么停」，而不是让缺失与「还没做」同形
 * （硬规则 3b：读不懂/没做必须与合格可区分）。
 */
export function buildPreflightRecord({ preflight, execution = null, burned = null, at = new Date().toISOString(), carriers = null } = {}) {
  const plan = preflight?.plan || [];
  const rels = carriers || preflight?.carriers || batchCarrierRels(preflight?.batch?.batch_id ?? null);
  const researchCalls = execution?.readings?.model_calls ?? 0;
  const burnedCalls = burned && Number.isFinite(burned.calls) ? burned.calls : 0;
  return {
    record_id: `preflight:${TASK_ID}`,
    task_id: TASK_ID,
    generated_at: at,
    generator_id: GENERATOR_ID,
    runner_version: RUNNER_VERSION,
    state: execution && execution.records && execution.records.length ? "EXECUTED" : "NOT-EVALUATED",
    preflight_state: preflight?.state ?? null,
    reasons: [...(preflight?.reasons || []), ...((execution && execution.reasons) || [])],
    stop: execution ? execution.stop : { code: "NO-EXECUTION-ATTEMPTED", detail: "本轮只做预检" },
    authorization: preflight?.authorization?.authorization ?? null,
    // 批次身份随账本一起落盘：checker 按它判角色（诊断批次永不得判 PASS）与批准可核性。
    batch: preflight?.batch ?? null,
    role: batchRole({ batchId: rels.batch_id }).role,
    carrier_layout: rels.layout,
    approval: preflight?.approval ? { state: preflight.approval.state, sha256: preflight.approval.actual ?? null, carrier: rels.approval } : null,
    plan_summary: {
      planned_runs: plan.length,
      run_ids: plan.map((p) => p.run_id),
      arms: [...ARM_ORDER],
      dev_events: plan.filter((p) => p.arm === ARM_ORDER[0]).map((p) => p.event_id),
    },
    readings: {
      model_calls_made: researchCalls,
      sealed_queried: 0,
      reference_visible_to_candidate: false,
      ...(execution?.readings || {}),
      // 批次账：研究运行消耗的调用 **加** 执行器缺陷烧掉的调用。⛔ 两个数都写出来，
      // 不把「烧掉的」并进「研究用的」，也不假装总调用数等于研究运行数（硬规则 4b：别让一个和值遮住两个不同的量）。
      research_model_calls: researchCalls,
      burned_model_calls: burnedCalls,
      burned_reason: burned && burned.reason ? String(burned.reason) : null,
      total_model_calls: researchCalls + burnedCalls,
      batch_call_limit: preflight?.batch?.call_limit ?? null,
      within_call_limit: preflight?.batch?.call_limit
        ? researchCalls + burnedCalls <= preflight.batch.call_limit
        : null,
    },
    // ⛔ 这张纸不是验收态：判定仍由 check.mjs 重算。
    note: "本记录是执行端自报的预检/停止事实，不是验收态；`check.mjs --claim replay` 才是判定入口。",
  };
}

// ── ⑧ 小工具 ──────────────────────────────────────────────────────────────────────────────────

/**
 * 读一个**整份 JSON 对象**的账本（`replay-preflight.json` 是 `JSON.stringify(…, null, 2)` 的单个对象，
 * ⛔ 不是 jsonl）。三态：ok / missing / unreadable —— 「读不懂」不得与「没有超限」同形（硬规则 3b）。
 */
export function readLedgerFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: e.code === "ENOENT" ? "missing" : "unreadable", reason: `${path.basename(file)} (${e.code || e.message})`, ledger: null };
  }
  try {
    const ledger = JSON.parse(text);
    if (!isObj(ledger)) return { state: "unreadable", reason: `${path.basename(file)}: 根不是对象`, ledger: null };
    return { state: "ok", ledger };
  } catch (e) {
    return { state: "unreadable", reason: `${path.basename(file)}: ${e.message}`, ledger: null };
  }
}

export function readJsonlFile(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "missing", reason: `${path.basename(file)} (${e.code || e.message})`, records: [] };
  }
  const records = [];
  for (const [i, line] of text.split("\n").entries()) {
    const t = line.trim();
    if (!t) continue;
    try {
      records.push(JSON.parse(t));
    } catch (e) {
      return { state: "unreadable", reason: `line ${i + 1}: ${e.message}`, records: [] };
    }
  }
  return records.length ? { state: "ok", records } : { state: "empty", reason: "零记录", records: [] };
}

export function serializeRecords(records) {
  return `${records.map((r) => JSON.stringify(r)).join("\n")}\n`;
}

export function writeCarrier(repoRoot, rel, records) {
  const abs = path.join(repoRoot, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, serializeRecords(records), "utf8");
  return { path: abs, sha256: sha256(fs.readFileSync(abs)) };
}

/**
 * Read-only engineering handoff. Integrity PASS explicitly does not certify the research.
 *
 * 载体取址（批次作用域）：`carriers` 决定**运行记录 / judge 输入**在哪；账本与批准文本必须跟着
 * **同一个批次**走 —— 否则会出现「记录取自新批次、账本取自历史批次」的错位，机制报
 * `BATCH-ACCOUNTING-MISBOUND`（报得对），但一份干净的新批次会被历史批次的 22>16 判成脏批次。
 * 因此账本/批准的根由 `rels.preflight` 推导，而**共享且冻结**的依赖（protocol / corpus）仍读父根。
 */
export function verifyHandoff({ repoRoot = REPO_ROOT, carriers = null } = {}) {
  const rels = carriers || batchCarrierRels(null);
  const sharedRoot = path.join(repoRoot, "experiments/progress-path-repair");
  // 批次作用域根：历史批次的账本就落在 sharedRoot 上 ⇒ 与修复前逐字节相同。
  const carrierRoot = path.dirname(path.join(repoRoot, rels.preflight));
  const runRead = readJsonlFile(path.join(repoRoot, rels.records));
  const judgeRead = readJsonlFile(path.join(repoRoot, rels.judge));
  const protocolRead = loadProtocol(path.join(sharedRoot, "protocol.json"));
  if (runRead.state !== "ok" || judgeRead.state !== "ok" || protocolRead.state !== "ok") {
    const invalid = [runRead.state, judgeRead.state, protocolRead.state].some((s) => s === "unreadable" || s === "empty" || s === "invalid");
    return { handoff_integrity: invalid ? STATE.RED : STATE.NOT_EVALUATED, research_admissibility: "not-evaluated", reasons: [{ code: "HANDOFF-CARRIER-UNAVAILABLE", detail: `${runRead.state}/${judgeRead.state}/${protocolRead.state}` }], readings: {} };
  }
  const records = runRead.records;
  const protocol = protocolRead.protocol;
  const reasons = [];
  const ctx = { repoRoot, carrierRoot, sharedRoot, batchRoot: carrierRoot === sharedRoot ? null : carrierRoot, instrumentOnly: false };
  const expected = buildJudgeInputs({ repoRoot, records });
  reasons.push(...expected.reasons);
  const byId = new Map(judgeRead.records.map((x) => [x?.judge_input_id, x]));
  if (byId.size !== judgeRead.records.length || judgeRead.records.length !== expected.inputs.length) reasons.push({ code: "HANDOFF-INPUT-CARDINALITY", detail: "duplicate or missing judge inputs" });
  let bound = 0;
  for (const input of expected.inputs) {
    if (JSON.stringify(byId.get(input.judge_input_id)) !== JSON.stringify(input)) reasons.push({ code: "HANDOFF-INPUT-DRIFT", detail: input.judge_input_id });
    else bound += 1;
  }
  const corpus = readJsonlFile(path.join(sharedRoot, "corpus.jsonl"));
  const dev = corpus.records.filter((x) => x.split === "dev");
  const ids = new Set();
  const slots = new Set();
  for (const rec of records) {
    const event = dev.find((x) => x.event_id === rec?.event_id);
    const slot = `${rec?.event_id}::${rec?.arm}`;
    if (!event || !ARM_ORDER.includes(rec?.arm) || ids.has(rec?.run_id) || slots.has(slot) || rec?.executed !== true || rec.info_set_sha256 !== visibleSnapshotHash(event.features)) reasons.push({ code: "HANDOFF-RUN-INVALID", detail: String(rec?.run_id) });
    ids.add(rec?.run_id); slots.add(slot);
    const raw = verifyBinding(rec?.raw_response, ctx);
    if (!raw.ok || raw.verified !== true) reasons.push({ code: "HANDOFF-RAW-UNVERIFIED", detail: String(rec?.run_id) });
    if (!isObj(rec?.usage) || !Number.isFinite(rec?.usage?.wall_ms) || !isObj(rec?.cost)) reasons.push({ code: "HANDOFF-COST-MISSING", detail: String(rec?.run_id) });
  }
  if (!dev.length || records.length !== dev.length * ARM_ORDER.length) reasons.push({ code: "HANDOFF-ARMS-INCOMPLETE", detail: `${records.length} records for ${dev.length} events` });
  const receipts = verifyRunReceipts(records, { def: protocol.claims.replay, protocol, ctx });
  reasons.push(...receipts.reasons);
  const accounting = verifyReplayAccounting(records, ctx);
  // Budget rejection belongs to admission, not to byte-integrity; corrupt/missing accounts do not.
  // 准入判定不属于字节完整性：预算、批次角色、批准可核性都是 **admission** 的判断，
  // 它们是 `research_admissibility` / `research_admission_reasons` 的内容，⛔ 不在这里二次判。
  // （一条记录可以是字节完整的，同时**不可**作为研究证据 —— 两者必须可区分。）
  const ADMISSION_CODES = new Set(["BATCH-TOTAL-BUDGET-EXCEEDED", "BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH", "BATCH-APPROVAL-NOT-VERIFIABLE"]);
  reasons.push(...accounting.reasons.filter((r) => !ADMISSION_CODES.has(r.code)));
  return { handoff_integrity: reasons.length ? STATE.RED : STATE.PASS,
    research_admissibility: accounting.state === STATE.RED ? "rejected" : "not-evaluated",
    research_admission_reasons: accounting.reasons, independent_evaluation: "required-from-R7-not-certified-here",
    reasons, readings: { runs: records.length, judge_inputs_bound: bound, ...accounting.readings, ...receipts.readings } };
}

// ── ⑧b 零模型离线预飞：渲染/解析缺陷必须在花第一分钱之前暴露 ──────────────────────────────────
//
// R5 烧掉的 6 次调用里，有 5 次是**执行端自身缺陷**（launcher 装饰行导致整段 JSON.parse 失败 ×4、
// 渲染器没渲染决策词表 ×1）。这 5 次都是「事后修的」：没有任何机制能在花钱之前发现它们。
// 本函数就是那个机制 —— 它对**真实计划**（corpus.jsonl 的 dev 组 × 四臂，由 R3 真实策略记录对账）
// 做两件事，全程 0 模型调用、0 网络、不 spawn launcher：
//
//   ① 渲染判据：`renderPrompt(request)` 必须把**冻结决策词表全文**渲染出来（正本 = policy-schema.json
//      的 output.decisionVocabulary）。缺 ⇒ 具名 `RENDER-VOCAB-MISSING`。
//   ② 解析判据：把「result 之前带一行装饰」的同形 stdout 过 `decodeLauncherStdout` → `extractActionJson`
//      → `parsePolicyAction`。没有 result 字段 ⇒ 具名 `PARSE-NO-RESULT`；解析出的动作不合规 ⇒ 具名。
//
// ⛔ 这两条只证明「渲染器/解析器对这批真实请求成立」，不证明任何模型行为：第 ② 步喂进去的动作是
// 按请求的 action_schema **合成**的（readings 里 `parse_input_provenance` 明写这一点），因此它不是
// 研究证据，也⛔ 不得拿去顶替任何运行记录。

/** launcher 在结果 JSON 之前打的那行装饰（R5 实测形状，逐字取自 profile 记录）。 */
export const LAUNCHER_DECORATION_LINE = '[claude-code:unrecognized_model] {"query_source":"sdk","severity":"warning"}';

/** 冻结决策词表（正本 = policy-schema.json 的 output.decisionVocabulary；⛔ 不在此处另写一份）。 */
export function frozenDecisionVocabulary(schemaLoad) {
  const out = schemaLoad && schemaLoad.state === "ok" ? schemaLoad.schema?.output : null;
  const vocab = out?.decisionVocabulary ?? out?.decisionEnum ?? null;
  return Array.isArray(vocab) && vocab.length ? [...vocab] : null;
}

/**
 * 按请求自己声明的 action_schema 合成一个**形状合法**的公开决策面（只为走通解析路径）。
 * ⛔ 它不是任何策略的输出，也不进入任何记录：只作为「解析器能否接受它自己声明的形状」的输入。
 */
export function syntheticActionFor(request) {
  const features = ((request?.input && request.input.features) || []).map((f) => String(f.name));
  const vocab = Array.isArray(request?.action_schema?.decision_enum) ? request.action_schema.decision_enum : [];
  const pick = vocab.includes("continue") ? "continue" : vocab[0] || "continue";
  return {
    public_decision: pick,
    evidence_refs: features.slice(0, 2),
    recommended_action: pick,
    testable_prediction: { statement: "渲染/解析路径可复现", observable: "同形 stdout 解析出合法动作", falsified_if: "解析器拒绝该形状" },
    abstain: false,
  };
}

/** 「result 之前带一行装饰」的同形 launcher stdout。 */
export function decoratedLauncherStdout(resultText) {
  return `${LAUNCHER_DECORATION_LINE}\n${JSON.stringify({ type: "result", result: resultText, is_error: false })}\n`;
}

/**
 * 零模型离线预飞。返回 {state, reasons, readings}。
 *
 * state: PASS（渲染+解析两项在全部计划上成立）/ RED（具名缺陷）。
 * 它**不**判授权、不判预算、不判批次角色 —— 那是 `--preflight` 与 `check.mjs` 的事（⛔ 一个判据只管一件事）。
 */
export async function preflightOffline({
  repoRoot = REPO_ROOT,
  batchId = null,
  batchTableRel = null,
  resolved = null,
  planResult = null,
  schemaLoad = null,
  prompts = null,
  stdouts = null,
} = {}) {
  const spawnBefore = SPAWN_COUNTER.count;
  const batch = resolved || resolveBatch({ repoRoot, batchId, batchTableRel });
  const reasons = [];
  const plan =
    planResult ||
    planReplay({
      repoRoot,
      batchRead: batch.batchRead,
      corpusRead: readCorpus(),
      schemaLoad: schemaLoad || loadPolicySchema(),
      policyRecords: readJsonlFile(path.join(repoRoot, "experiments/progress-path-repair/policy-records.jsonl")).records,
      runnerProtocol: loadRunnerProtocol().protocol ?? null,
    });
  if (plan.state !== STATE.PASS && plan.reasons) reasons.push(...plan.reasons);
  const items = plan.plan || [];
  if (!items.length) reasons.push({ code: "OFFLINE-NO-PLAN", detail: "没有可预飞的计划（计划本身就是空 ⇒ 判据无从成立）" });

  const schema = schemaLoad || loadPolicySchema();
  const vocab = frozenDecisionVocabulary(schema);
  if (!vocab) {
    reasons.push({
      code: "RENDER-VOCAB-UNREADABLE",
      detail: `冻结决策词表读不出来（policy-schema.json: ${schema?.state || "missing"} ${schema?.reason || ""}）`.trim(),
    });
  }

  // withNetworkTrap 是 R4 判「本次运行有没有联网」的那个仪器（唯一实现，⛔ 不另写一份）。
  const { result, network_calls } = await withNetworkTrap(async () => {
    let renderOk = 0;
    let parseOk = 0;
    for (const [idx, item] of items.entries()) {
      const rid = item.run_id || `#${idx}`;
      // ① 渲染：决策词表必须全文出现在 prompt 里。
      const prompt = typeof prompts === "function" ? prompts(item, idx) : renderPrompt(item.request);
      if (vocab) {
        const missing = vocab.filter((t) => !prompt.includes(t));
        const wholeLine = vocab.join(" | ");
        if (missing.length || !prompt.includes(wholeLine)) {
          reasons.push({
            code: "RENDER-VOCAB-MISSING",
            detail: `${rid}: prompt 缺冻结决策词表（缺 ${missing.join(",") || `整行 "${wholeLine}"`}）`,
          });
        } else {
          renderOk += 1;
        }
      }
      // ② 解析：同形的「装饰行 + result」stdout 必须解析成合法动作。
      const stdout =
        typeof stdouts === "function" ? stdouts(item, idx) : decoratedLauncherStdout(JSON.stringify(syntheticActionFor(item.request)));
      try {
        const doc = decodeLauncherStdout(stdout);
        const action = parsePolicyAction(extractActionJson(doc.result), item.request);
        if (action) parseOk += 1;
      } catch (e) {
        reasons.push({ code: e.code || "PARSE-FAILED", detail: `${rid}: ${e.message}` });
      }
    }
    return { renderOk, parseOk };
  });

  const launcherSpawned = SPAWN_COUNTER.count - spawnBefore;
  // 历史账本是**一整个 JSON 对象**（不是 jsonl）——⛔ 用错读法会让「读不懂」伪装成「历史没超限」。
  const historical = readLedgerFile(path.join(repoRoot, PREFLIGHT_RECORD_REL));
  const readings = {
    // 零调用的三种读法：两个是**实测**（唯一 spawn 点的计数、R4 的联网陷阱），一个是它们的推论。
    launcher_spawned: launcherSpawned,
    network_calls,
    model_calls: launcherSpawned,
    plans: items.length,
    render_vocab_checked: vocab ? items.length : 0,
    render_vocab_ok: result.renderOk,
    parse_checked: items.length,
    parse_ok: result.parseOk,
    decision_vocabulary: vocab,
    parse_input_provenance: "synthetic-action-shaped-by-request-schema",
    batch_id: batch.batchId,
    batch_table: batch.batchTableRel,
    carriers: batch.carriers,
    // ⛔ 换批次不得让历史超限读数消失：无论本次预飞哪个批次，历史账本的 burned/total 都照样打出来。
    historical_batch: historical.state === "ok"
      ? {
          batch_id: historical.ledger.batch?.batch_id ?? null,
          role: batchRole({ batchId: historical.ledger.batch?.batch_id ?? null }).role,
          research_model_calls: historical.ledger.readings?.research_model_calls ?? null,
          burned_model_calls: historical.ledger.readings?.burned_model_calls ?? null,
          total_model_calls: historical.ledger.readings?.total_model_calls ?? null,
          batch_call_limit: historical.ledger.readings?.batch_call_limit ?? null,
          within_call_limit: historical.ledger.readings?.within_call_limit ?? null,
          burned_reason: historical.ledger.readings?.burned_reason ?? null,
        }
      : { state: historical.state, detail: `历史账本读不出来（⛔ 缺值 = 未查，不是「历史没超限」）：${historical.reason || ""}`.trim() },
  };
  return {
    state: reasons.length ? STATE.RED : STATE.PASS,
    reasons,
    readings,
    // 明白写清它不判什么，免得被当成预检或验收态。
    note: "离线预飞只判渲染/解析两项；它不判授权、不判预算、不判批次角色，也不是验收态。",
  };
}

// ── ⑨ CLI ────────────────────────────────────────────────────────────────────────────────────

const USAGE = `usage: node experiments/progress-path-repair/run-replay.mjs --preflight [--batch <id>] [--batch-table <rel>] [--json]
       node experiments/progress-path-repair/run-replay.mjs --preflight-offline [--batch <id>] [--batch-table <rel>] [--json]
       node experiments/progress-path-repair/run-replay.mjs --run [--write] [--batch <id>] [--json]
       node experiments/progress-path-repair/run-replay.mjs --judge-input [--write] [--batch <id>] [--json]
       node experiments/progress-path-repair/run-replay.mjs --write-stop [--batch <id>] [--json]
       node experiments/progress-path-repair/run-replay.mjs --rebuild-carrier [--write] [--batch <id>] [--json]
       node experiments/progress-path-repair/run-replay.mjs --verify-handoff [--batch <id>] --json

--verify-handoff: 只读核验交接完整性；研究准入另列，完整性 PASS 不代表研究 PASS
--preflight   : 批准可核性 / 预算可派生 / 数据组 / 参考隔离 / 策略记录齐备（只读，不发调用）
--preflight-offline: 零模型离线预飞——真实计划 16/16 过 renderPrompt（决策词表全文）+ 装饰行 stdout 解析；
                 ⛔ 0 调用 / 0 联网 / 不 spawn launcher；不判授权（未签发的新批次也能自检）
--run         : 执行 4 开发事件 × 4 臂；缺 --write 时是 dry-run（打印计划与受限 argv）
--judge-input : 由 replay-records.jsonl 派生盲评价输入（不读 reference）
--write-stop  : 把预检/停止事实写成 replay-preflight.json（可复核的 not-evaluated 交付）
--rebuild-carrier: 只重算记录的信封（batch.policy_versions / 可核 approval_binding / judge_input），⛔ 不重新调用模型
--batch <id>  : 批次作用域。历史批次 ${LEGACY_BATCH_ID} 占历史固定路径（只读）；其它 id 落在
                ${BATCH_DIR_REL}/<id>/ 下，四个载体与历史批次互不取址
--batch-table : 批次的冻结批次表载体（默认：历史批次 = ${BATCH_TASK_REL}；新批次 = ${BATCH_DIR_REL}/<id>/batch.md）`;

function parseArgs(argv) {
  const opts = { mode: null, json: false, write: false, launcher: "claude", burnedCalls: 0, burnedReason: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--preflight" || a === "--preflight-offline" || a === "--run" || a === "--judge-input" || a === "--write-stop" || a === "--rebuild-carrier" || a === "--verify-handoff") opts.mode = a.slice(2);
    else if (a === "--json") opts.json = true;
    else if (a === "--write") opts.write = true;
    else if (a === "--launcher") opts.launcher = argv[++i];
    // 批次作用域：哪个批次（决定四个载体的取址）、它的冻结批次表在哪（未签发的新批次用它自己的请求文本）。
    else if (a === "--batch") opts.batchId = argv[++i];
    else if (a === "--batch-table") opts.batchTableRel = argv[++i];
    // 批次账：执行器缺陷烧掉的调用数。⛔ 显式参数而不是常数——烧了几次是事实，不是配置。
    else if (a === "--burned-calls") opts.burnedCalls = Number(argv[++i]);
    else if (a === "--burned-reason") opts.burnedReason = argv[++i];
    else if (a === "--help" || a === "-h") opts.help = true;
    else return { error: `unknown argument ${a}` };
  }
  return { opts };
}

export async function main(argv = process.argv.slice(2), { repoRoot = REPO_ROOT } = {}) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    process.stderr.write(`USAGE: ${parsed.error}\n${USAGE}\n`);
    return EXIT.NOT_EVALUATED;
  }
  const opts = parsed.opts;
  if (opts.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  const batchOpts = { batchId: opts.batchId ?? null, batchTableRel: opts.batchTableRel ?? null };
  // 先解析「这次以哪个批次的名义跑」——载体的取址由 batch_id 决定，因此它必须先于任何读/写判定。
  const resolved = resolveBatch({ repoRoot, ...batchOpts });
  const carriers = resolved.carriers;
  // 离线预飞：零调用、零网络，⛔ 不看授权（否则「新批次还没签」会连带把「能不能自检」也关掉）。
  if (opts.mode === "preflight-offline") {
    if (opts.write) return EXIT.USAGE;
    const offline = await preflightOffline({ repoRoot, ...batchOpts, resolved });
    process.stdout.write(`${JSON.stringify(offline, null, 2)}\n`);
    return offline.state === STATE.PASS ? EXIT.PASS : EXIT.RED;
  }
  if (opts.mode === "verify-handoff") {
    if (opts.write) return EXIT.USAGE;
    const result = verifyHandoff({ repoRoot, carriers });
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    return result.handoff_integrity === STATE.PASS ? EXIT.PASS : result.handoff_integrity === STATE.RED ? EXIT.RED : EXIT.NOT_EVALUATED;
  }
  const mutating = opts.write || opts.mode === "write-stop";
  if (mutating && recordedReplayFiles(repoRoot, carriers).length) {
    process.stdout.write(`${JSON.stringify({ state: STATE.NOT_EVALUATED, model_calls: 0, batch_id: carriers.batch_id, reasons: [{ code: "BATCH-ALREADY-RECORDED", detail: "read-only batch: refusing execution and evidence overwrite" }] })}\n`);
    return EXIT.NOT_EVALUATED;
  }
  const pre = preflightReplay({ repoRoot, batchRead: resolved.batchRead, batchId: resolved.batchId, batchTableRel: resolved.batchTableRel });
  const rels = pre.carriers || carriers;

  if (opts.mode === "preflight") {
    const payload = {
      state: pre.state,
      reasons: pre.reasons,
      authorization: pre.authorization.authorization,
      approval: pre.approval ? { state: pre.approval.state, sha256: pre.approval.actual, carrier: rels.approval } : null,
      batch: pre.batch,
      batch_id: rels.batch_id,
      carriers: rels,
      readings: pre.readings,
      planned_runs: pre.plan.map((p) => p.run_id),
    };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return pre.state === STATE.PASS ? EXIT.PASS : EXIT.NOT_EVALUATED;
  }

  if (opts.mode === "run") {
    if (opts.write && pre.state !== STATE.PASS) {
      process.stdout.write(`${JSON.stringify({ state: pre.state, reasons: pre.reasons, model_calls: 0 })}\n`);
      return EXIT.NOT_EVALUATED;
    }
    const executor = opts.write ? createClaudeExecutor({ model: pre.batch?.model, launcher: opts.launcher, cwd: os.tmpdir(), timeoutMs: pre.batch?.per_call_wall_clock_limit_ms || 900000 }) : null;
    if (!opts.write) {
      const payload = {
        dry_run: true,
        state: pre.state,
        reasons: pre.reasons,
        planned_runs: pre.plan.length,
        executor_argv_prefix: executorArgv({ model: pre.batch?.model, launcher: opts.launcher }),
        confinement: CONFINEMENT_ARGS,
        per_call_wall_clock_limit_ms: pre.batch?.per_call_wall_clock_limit_ms ?? null,
      };
      process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
      return pre.state === STATE.PASS ? EXIT.PASS : EXIT.NOT_EVALUATED;
    }
    const execution = await executeReplay({ repoRoot, preflight: pre, executor, onRun: (r) => process.stderr.write(`[replay] ${r.run_id} → ${r.outcome}\n`) });
    writeCarrier(repoRoot, rels.records, execution.records);
    const burned = { calls: opts.burnedCalls, reason: opts.burnedReason };
    const stop = buildPreflightRecord({ preflight: pre, execution, burned, carriers: rels });
    fs.writeFileSync(path.join(repoRoot, rels.preflight), `${JSON.stringify(stop, null, 2)}\n`, "utf8");
    const judge = buildJudgeInputs({ repoRoot, records: execution.records, carriers: rels });
    if (judge.inputs.length) writeCarrier(repoRoot, rels.judge, judge.inputs);
    const payload = { state: execution.state, stop: execution.stop, reasons: execution.reasons, readings: execution.readings, judge_inputs: judge.readings };
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    return execution.records.length ? EXIT.PASS : EXIT.NOT_EVALUATED;
  }

  if (opts.mode === "judge-input") {
    const judge = buildJudgeInputs({ repoRoot, carriers: rels });
    if (opts.write && judge.inputs.length) writeCarrier(repoRoot, rels.judge, judge.inputs);
    process.stdout.write(`${JSON.stringify({ state: judge.state, reasons: judge.reasons, readings: judge.readings, inputs: opts.write ? undefined : judge.inputs }, null, 2)}\n`);
    return judge.state === STATE.PASS ? EXIT.PASS : EXIT.NOT_EVALUATED;
  }

  if (opts.mode === "write-stop") {
    const record = buildPreflightRecord({ preflight: pre, burned: { calls: opts.burnedCalls, reason: opts.burnedReason }, carriers: rels });
    fs.writeFileSync(path.join(repoRoot, rels.preflight), `${JSON.stringify(record, null, 2)}\n`, "utf8");
    process.stdout.write(`${JSON.stringify({ written: rels.preflight, state: record.state, reasons: record.reasons, readings: record.readings }, null, 2)}\n`);
    return EXIT.PASS;
  }

  if (opts.mode === "rebuild-carrier") {
    const rebuilt = reassembleCarrier({ repoRoot, carriers: rels });
    if (rebuilt.state !== "PASS") {
      process.stdout.write(`${JSON.stringify({ state: rebuilt.state, reason: rebuilt.reason, changes: rebuilt.changes }, null, 2)}\n`);
      return EXIT.RED;
    }
    let written = null;
    if (opts.write) {
      written = writeCarrier(repoRoot, rels.records, rebuilt.records);
      const judge = buildJudgeInputs({ repoRoot, records: rebuilt.records, carriers: rels });
      if (judge.inputs.length) writeCarrier(repoRoot, rels.judge, judge.inputs);
    }
    process.stdout.write(
      `${JSON.stringify(
        {
          state: rebuilt.state,
          written: written ? { path: rels.records, sha256: written.sha256 } : "dry-run",
          approval_state: rebuilt.approval_state,
          changed: rebuilt.changes,
          model_calls_made: 0,
        },
        null,
        2,
      )}\n`,
    );
    return EXIT.PASS;
  }

  process.stderr.write(`USAGE: one of --preflight / --preflight-offline / --run / --judge-input / --write-stop / --rebuild-carrier is required\n${USAGE}\n`);
  return EXIT.NOT_EVALUATED;
}

const invokedDirectly = (() => {
  try {
    return fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();

if (invokedDirectly) {
  main().then((c) => {
    process.exitCode = c;
  });
}

// 本模块**必须**能 spawn 子进程（它就是执行端），但同样有三条自我约束，写在导出常量里供测试断言：
//   ① 只有 createClaudeExecutor 会 spawn，且 argv 恒含 CONFINEMENT_ARGS（无工具 / 空 MCP / JSON 输出）；
//   ② spawn 恒带 timeout（来自冻结批次的单次上限），⛔ 不用无限等待；
//   ③ cwd 恒是仓库之外的 disposable 或临时目录。
export const SPAWN_USERS = ["createClaudeExecutor"];
export const HARNESS_GENERATOR = HARNESS_GENERATOR_ID;
export { visibleSnapshotHash };
