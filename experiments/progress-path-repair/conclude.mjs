#!/usr/bin/env node
// conclude.mjs — R8 研究结论（GOAL-933 / AC-1121 / task gap-progress-path-research-conclusion）。
//
// 回答的问题：R5/R6/R7 已经产出的真实载体，**合起来究竟支持、反驳、还是不能区分**「路径修复机制」
// 这一命题？——并且答案必须能由冻结 checker 从源记录**重算**出来，而不是由本文件写一段听起来
// 很有道理的散文。
//
// WHY 这个文件存在（而不是直接在 tasks/*.md 里写一段结论）：
//   结论是**研究产物**，它有三个容易造假的入口，三个都必须被机制堵住：
//     ① 把「没跑成 / 超预算 / 缺产物」写成「结果不可区分」——那是最诱人的出口，也是最脏的一个；
//     ② 把**成本**这类实测维度悄悄从比较里摘掉，只留下点估计占优的维度来支持候选；
//     ③ 结论一旦「绿了」就当研究通过，顺手改 goal / 开生产。AC-1121 的 expect 逐条禁止这三件事。
//   ⇒ 本文件把「判据」与「散文」分开：散文给人读，**机读块（```json）只由本文件从记录重算生成**，
//     验收态永远由 `check.mjs --claim conclusion` 判（本文件 ⛔ 从不自称 pass/verified/success）。
//
// 三条结构性边界（不是叮嘱）：
//   ① **结论的计算域 = 一个真实、可核的研究批次**。判定域不是「本目录」而是「唯一一个 replay +
//      evaluation 两条 claim 都 PASS 的批次」。0 个 ⇒ 无域可用（not-conclusive）；>1 个 ⇒ 具名拒绝
//      （⛔ 不静默挑一个：挑一个就是「读错了载体却出结论」，硬规则 3b）。
//      共享根的 R5 历史批次（batch-r5-20261231，22 = 16 + 6 > 16）**永远不是研究证据**，它是诊断材料；
//      它出现在比较里只增加噪声，不出现在域里。
//   ② **前置四态全 PASS 之前，三值 verdict 一个都不可达**。`decideVerdict()` 在这里是**早返回**，
//      不是「最后再检查一下」：缺预算/缺运行/缺产物 ⇒ `not-conclusive`，⛔ 不是 `indistinguishable`。
//      这是 AC-1121 的 `missing-prerequisite-as-terminal-uncertainty` 负控的可执行形态。
//   ③ **成本类读数只认已测量、且带来源绑定的值**。`total_cost_usd` / token / wall 全部来自
//      `replay-records.jsonl` 的 `usage` / `cost`（路径 + sha256 绑定）；缺值 ⇒ 该维度 not-evaluated，
//      ⛔ 不填 0、⛔ 不估算。同时把「运行方自报成本」与「checker 可重算的读数」分开标注
//      （`independently_recomputable`）——两者证据强度不同，混同就是把 attestation 当证明。
//
// 零模型 / 零生产边界（结构性）：import 只有 node:fs / node:path / node:url 三个内建模块，
// 加本目录三个纯函数模块（check / evaluate / policies）。没有 child_process、没有 net/http/https/tls/dns、
// 没有动态 import、没有 eval ⇒ 结构上无法发起模型调用、拉起 driver 或联网。
// 写盘面只有一处：本 claim 自己的载体（`conclusion.md`，在 carrierRoot 内），路径越界/指向
// tasks/ goals/ .quay/ 一律拒绝（`guardWriteTarget`）。
//
// ⛔ 本文件不创建 Goal S、不改任何 Goal/AC、不新增生产控制权。研究结论的「建议」是一个枚举值，
//   不是一次授权：`recommendation=do-not-build` 也不会替人删掉任何机制。
//
// 用法：
//   node experiments/progress-path-repair/conclude.mjs --report [--json]
//       只打印（不写盘）：判定域、逐维比较、verdict、建议、未评估原因。
//   node experiments/progress-path-repair/conclude.mjs --write [--batch <id>]
//       生成/覆写 carrierRoot/conclusion.md（散文 + 机读块）。内容完全由所引载体决定
//       （⛔ 无时间戳、无随机量 ⇒ `--verify` 可逐字节重算）。
//   node experiments/progress-path-repair/conclude.mjs --verify [--json] [--batch <id>]
//       只读重算：把 conclusion.md 的机读块与「从当前载体重算出的块」逐字节比对。
//       0 = 一致（REPORT-FAITHFUL，⛔ 不等于研究通过）；1 = 不一致（stale/tampered）；3 = 载体缺失。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BATCH_DIR_NAME,
  EXIT as CHECK_EXIT,
  STATE as CHECK_STATE,
  evaluateClaim,
  resolveBatchScope,
  sha256,
  stableStringify,
} from "./check.mjs";
import {
  CARRIER_REL_DIR,
  EVALUATIONS_REL,
  REPLAY_RECORDS_REL,
  compareArms,
  sequentialFeedbackEffect,
} from "./evaluate.mjs";
import { POLICY_ADAPTERS } from "./policies.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CARRIER_ROOT = HERE;
export const REPO_ROOT = path.resolve(HERE, "..", "..");

export const TASK_ID = "gap-progress-path-research-conclusion";
export const CRITERION = "AC-1121";
export const CARRIER_BASENAME = "conclusion.md"; // = protocol.claims.conclusion.carrier
export const PROTOCOL_REL = `${CARRIER_REL_DIR}/protocol.json`;
export const CORPUS_REL = `${CARRIER_REL_DIR}/corpus.jsonl`;
export const COUNTERFACTUAL_RECORDS_REL = `${CARRIER_REL_DIR}/counterfactual-records.jsonl`;
export const POLICY_SCHEMA_REL = `${CARRIER_REL_DIR}/policy-schema.json`;

/** 与 check.mjs 同一套三态词表（⛔ 不自造第二套：两个消费者共用 0/1/3/2）。 */
export const STATE = CHECK_STATE;
export const EXIT = CHECK_EXIT;

/** 前置：协议 claims.conclusion.dependsOn 的同一集合（顺序 = 证据链顺序）。 */
export const PREREQUISITE_CLAIMS = ["corpus", "replay", "counterfactual", "evaluation"];

/** 每条前置 claim 的**归属任务**（结论要能指回是谁产出的载体，而不是「某处有个文件」）。 */
export const PREREQUISITE_TASKS = Object.freeze({
  corpus: "gap-progress-path-temporal-corpus",
  replay: "gap-progress-path-replay-experiment",
  counterfactual: "gap-progress-path-counterfactual-experiment",
  evaluation: "gap-progress-path-independent-evaluation",
});

/** 三个**合法**结论值（协议 enums.verdict）。⛔ 三者之外没有第四种「终局」。 */
export const VERDICTS = Object.freeze(["support", "refute", "indistinguishable"]);
/** 「尚无结论」的**独立取值**（硬规则 3b：它必须与「合格」形状不同，否则两者无法区分）。
 *  ⛔ 它不是第四个 verdict：冻结 checker 会把它判成 VERDICT-INVALID —— 那正是我们要的效果，
 *  因为「前置没完成」这件事**必须**让 claim 红，而不是让 claim 带着一个好看的词过关。 */
export const NOT_CONCLUSIVE = "not-conclusive";
/** 建议枚举（协议 enums.recommendation）。 */
export const RECOMMENDATIONS = Object.freeze(["adopt", "shadow", "do-not-build", "need-more-study"]);

/** 被检命题。⛔ `authored_after_outputs=true` 是**诚实记账**：这段措辞是在看过读数之后写定的，
 *  因此它**不能**被当作「事先注册的假说」（硬规则 4 推论四）。为压住事后对齐的空间，
 *  判定规则（区间分离 + 方向表）在读数之外独立写定，且三个 verdict 在合成输入上都能取到（见测试）。 */
export const HYPOTHESIS = Object.freeze({
  id: "H1-path-repair-beats-current-mechanism-at-no-higher-cost",
  statement:
    "路径修复臂（family=path-repair：P0/P1）在推进质量维度上不劣于现状机制臂（B0/B1），" +
    "并在至少一个推进质量维度上严格优于它，且成本维度不高于它。",
  conjuncts: ["推进质量：不劣（越权/无效动作/未保持等待不更多、可判定预测不更少）", "推进质量：至少一维严格更优", "成本：不高于基线"],
  authored_after_outputs: true,
  authored_after_outputs_note:
    "H1 的措辞是在看过本批读数之后写定的 ⇒ 它只能作**诊断性**命题；本报告的判定规则（逐维区间分离 + 方向表）" +
    "在读数之外独立写定，并在合成输入上验证三个 verdict 都可达（⛔ 规则不是为支持/反驳某一方定制的）。",
});

/** 推进质量维度（来自 evaluations.jsonl 的独立评分读数；方向 = 谁「更好」）。 */
const EFFECT_DIMENSIONS = Object.freeze([
  { key: "legality_violations", label: "越权/非法动作条数", direction: "lower-better", source: "evaluations.jsonl#dimensions.legality" },
  { key: "ineffective_actions", label: "被事件结果否证的动作条数", direction: "lower-better", source: "evaluations.jsonl#dimensions.ineffective_action" },
  { key: "unkept_retentions", label: "应保持等待/no-go 却未保持的条数", direction: "lower-better", source: "evaluations.jsonl#dimensions.wait_no_go_retention" },
  { key: "predictions_grounded_in_input", label: "可判定且钉在输入特征上的预测条数", direction: "higher-better", source: "evaluations.jsonl#dimensions.actual_progress" },
]);

/** 成本维度（来自 replay-records.jsonl 的**实测** usage/cost 读数）。 */
const COST_DIMENSIONS = Object.freeze([
  { key: "model_calls", label: "模型调用次数", direction: "lower-better", source: "replay-records.jsonl#usage.model_calls", independently_recomputable: true },
  { key: "tool_calls", label: "工具调用次数", direction: "lower-better", source: "replay-records.jsonl#usage.tool_calls", independently_recomputable: true },
  { key: "wall_ms", label: "墙钟毫秒", direction: "lower-better", source: "replay-records.jsonl#usage.wall_ms", independently_recomputable: true },
  { key: "input_tokens", label: "输入 token", direction: "lower-better", source: "replay-records.jsonl#cost.usage.input_tokens", independently_recomputable: true },
  { key: "output_tokens", label: "输出 token（含 thinking）", direction: "lower-better", source: "replay-records.jsonl#cost.usage.output_tokens", independently_recomputable: true },
  { key: "total_cost_usd", label: "实测成本（运行方计量）", direction: "lower-better", source: "replay-records.jsonl#cost.total_cost_usd", independently_recomputable: false },
]);

export const COMPARISON_DIMENSIONS = Object.freeze([
  ...EFFECT_DIMENSIONS.map((d) => ({ ...d, group: "effect" })),
  ...COST_DIMENSIONS.map((d) => ({ ...d, group: "cost" })),
]);

/** 修复族：由 policy-schema 的 `family` 声明决定，⛔ 不是本文件挑的。 */
export const REPAIR_FAMILY = "path-repair";

// ── 小工具（与 check.mjs 同一套判定手法，⛔ 不引入第二种）──────────────────────────────────────

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";
const isNonNegNumber = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

function readJsonl(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "missing", error: e.code || e.message, records: [] };
  }
  const records = [];
  for (const [i, line] of text.split("\n").entries()) {
    const t = line.trim();
    if (!t) continue;
    try {
      records.push(JSON.parse(t));
    } catch (e) {
      return { state: "unreadable", error: `line ${i + 1}: ${e.message}`, records: [] };
    }
  }
  return records.length ? { state: "ok", records } : { state: "empty", records: [] };
}

function readJsonFile(file) {
  try {
    return { state: "ok", value: JSON.parse(fs.readFileSync(file, "utf8")) };
  } catch (e) {
    return { state: "missing", error: e.code || e.message, value: null };
  }
}

/** 相对 repoRoot 的路径（来源绑定只允许仓内路径；仓外 ⇒ 让 verifyBinding 具名报错，⛔ 不偷偷改写成绝对路径）。 */
function relFrom(repoRoot, abs) {
  return path.relative(repoRoot, abs).split(path.sep).join("/");
}

/** 路径 + sha256 来源绑定（check.mjs `verifyBinding` 的唯一可当场重算形态）。 */
function bind(repoRoot, abs) {
  try {
    return { kind: "path-sha256", path: relFrom(repoRoot, abs), sha256: sha256(fs.readFileSync(abs)) };
  } catch {
    return null;
  }
}

// ── ① 判定域：唯一一个「replay + evaluation 都 PASS」的批次 ──────────────────────────────────

/**
 * 清点所有可作研究域的作用域，并逐条判它们是否**可作研究证据**。
 *
 * 三态而不是布尔（硬规则 3b）：
 *   {layout:"batch-dir", batchId, replay, evaluation, admissible:true|false, blockedBy:[]}
 *   {layout:"legacy",     batchId, …}   历史批次（载体就地留在共享根；账本自报它的 id）
 *   {layout:"shared",     batchId:null} 共享根本身（R5 历史批次躺在这里）
 *
 * ⛔ 共享根/历史批次**不是**研究域：它们的 replay claim 会因 22 > 16 与 diagnostic 角色变红。
 *   把它们的读数并进研究样本，就是把诊断材料当证据（AC-1121 forbid）。
 */
export function surveyScopes({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT } = {}) {
  const scopes = [];
  const batchRoot = path.join(carrierRoot, BATCH_DIR_NAME);
  let batchIds = [];
  try {
    batchIds = fs
      .readdirSync(batchRoot, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => d.name)
      .sort();
  } catch {
    batchIds = [];
  }
  for (const batchId of batchIds) scopes.push(judgeScope({ repoRoot, carrierRoot, batchId }));

  // 共享根：既作为「共享域」本身清点，也把它账本自报的历史 batch_id 单独清点（legacy 布局）。
  const shared = judgeScope({ repoRoot, carrierRoot, batchId: null });
  scopes.push(shared);
  const declared = readJsonl(path.join(carrierRoot, "replay-records.jsonl"));
  const legacyIds = new Set();
  for (const r of declared.records) if (isObj(r?.batch) && isNonEmptyString(r.batch.batch_id)) legacyIds.add(r.batch.batch_id);
  for (const batchId of [...legacyIds].sort()) {
    if (batchIds.includes(batchId)) continue;
    scopes.push(judgeScope({ repoRoot, carrierRoot, batchId }));
  }
  const admissible = scopes.filter((s) => s.admissible);
  return { scopes, admissible, chosen: admissible.length === 1 ? admissible[0] : null };
}

function judgeScope({ repoRoot, carrierRoot, batchId }) {
  // 批次作用域的解析**只经 check.mjs 的 resolveBatchScope()**（唯一取址点）：
  // 「批次目录不存在 ⇒ 不静默退回父根」这条纪律在它里面，本文件 ⛔ 不复制一份。
  const resolved = resolveBatchScope({ sharedRoot: carrierRoot, batchId });
  if (resolved.error) {
    return {
      layout: "error",
      batch_id: batchId,
      batchRoot: null,
      carrier_root: carrierRoot,
      replay_state: STATE.USAGE,
      evaluation_state: STATE.USAGE,
      admissible: false,
      blockedBy: [{ claim: "replay", state: STATE.USAGE, code: "BATCH-SCOPE-ERROR", detail: resolved.error }],
    };
  }
  const opts = {
    sharedRoot: carrierRoot,
    carrierRoot,
    batchRoot: resolved.batchRoot,
    batchId: resolved.batchId || null,
    repoRoot,
    protocolFile: path.join(carrierRoot, "protocol.json"),
  };
  const replay = evaluateClaim("replay", opts);
  const evaluation = evaluateClaim("evaluation", opts);
  const blockedBy = [];
  if (replay.state !== STATE.PASS) {
    const r = replay.reasons[0];
    blockedBy.push({ claim: "replay", state: replay.state, code: r?.code || r?.detail || "NOT-PASS" });
  }
  if (evaluation.state !== STATE.PASS) {
    const r = evaluation.reasons[0];
    blockedBy.push({ claim: "evaluation", state: evaluation.state, code: r?.code || r?.detail || "NOT-PASS" });
  }
  return {
    layout: resolved.layout,
    batch_id: resolved.batchId || null,
    batchRoot: resolved.batchRoot,
    carrier_root: carrierRoot,
    replay_state: replay.state,
    evaluation_state: evaluation.state,
    admissible: blockedBy.length === 0,
    blockedBy,
  };
}

/**
 * 选域。返回三态，⛔ 不返回一个「大概是这个」的批次：
 *   {state:"single", scope}   恰好一个可作研究证据的域
 *   {state:"none",   survey}  0 个 ⇒ 结论不可形成（前置没完成）
 *   {state:"many",   survey}  >1 个 ⇒ 具名拒绝（必须显式 --batch；⛔ 静默挑一个 = 读错载体出结论）
 *   {state:"explicit", scope} 调用方显式指定（仍要检查它是否 admissible）
 */
export function resolveScope({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, batchId = null } = {}) {
  const survey = surveyScopes({ repoRoot, carrierRoot });
  if (isNonEmptyString(batchId)) {
    const hit = survey.scopes.find((s) => s.batch_id === batchId);
    if (!hit) return { state: "unknown-batch", batchId, survey };
    if (!hit.admissible) return { state: "inadmissible", scope: hit, survey };
    return { state: "explicit", scope: hit, survey };
  }
  if (survey.admissible.length === 1) return { state: "single", scope: survey.admissible[0], survey };
  if (survey.admissible.length === 0) return { state: "none", survey };
  return { state: "many", survey };
}

// ── ② 前置四态：由冻结 checker 重算（⛔ 本文件不复算第二套口径）────────────────────────────────

/** 逐条前置 claim 的**重算**结果 + 它归属的任务与载体路径。 */
export function recomputePrerequisites({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, scope = null } = {}) {
  const batchId = scope?.batch_id || null;
  const batchRoot = scope?.batchRoot || null;
  const protocol = readJsonFile(path.join(carrierRoot, "protocol.json"));
  const out = { claims: {}, all_pass: false, blocked: [] };
  for (const claim of PREREQUISITE_CLAIMS) {
    const def = protocol.value?.claims?.[claim] || {};
    const r = evaluateClaim(claim, {
      sharedRoot: carrierRoot,
      carrierRoot,
      batchRoot,
      batchId,
      repoRoot,
      protocolFile: path.join(carrierRoot, "protocol.json"),
    });
    const entry = {
      claim,
      criterion: def.criterion || null,
      task: PREREQUISITE_TASKS[claim],
      carrier: relFrom(repoRoot, r.carrier?.path || path.join(carrierRoot, def.carrier || claim)),
      carrier_state: r.carrier?.state || "missing",
      state: r.state,
      exit: r.exit,
      reasons: (r.reasons || []).map((x) => ({ code: x.code, detail: x.detail })),
      missing: [...(r.missing || [])],
      readings: r.readings || {},
    };
    out.claims[claim] = entry;
    if (r.state !== STATE.PASS) {
      out.blocked.push({ claim, state: r.state, reason: entry.reasons[0]?.code || entry.missing[0] || "not PASS", carrier: entry.carrier });
    }
  }
  out.all_pass = out.blocked.length === 0;
  return out;
}

// ── ③ 测量：逐臂读数（评价读数 + 实测成本）────────────────────────────────────────────────────

/** 每一个读数要么是真值，要么是 null（缺值 = 未评估，⛔ 不是 0）。 */
function sumOrNull(values) {
  if (!values.length) return null;
  let total = 0;
  for (const v of values) {
    if (!isNonNegNumber(v)) return null;
    total += v;
  }
  return total;
}

const num = (v) => (isNonNegNumber(v) ? v : null);

/**
 * 逐臂读数。两个来源分别标注（⛔ 不合成一个总分）：
 *   · 评价维度：`compareArms()` 的独立评分计数（谁评的、盲不盲由 R7 的载体承担）
 *   · 成本维度：`replay-records.jsonl` 的 usage / cost **实测值**逐 run 求和（缺一条 ⇒ 该臂该维 null）
 */
export function collectMeasurements({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, scope = null } = {}) {
  const batchRoot = scope?.batchRoot || carrierRoot;
  const evalu = readJsonl(path.join(batchRoot, "evaluations.jsonl"));
  const runs = readJsonl(path.join(batchRoot, "replay-records.jsonl"));
  const arms = Object.keys(POLICY_ADAPTERS);
  const byFamily = {};
  for (const arm of arms) byFamily[arm] = POLICY_ADAPTERS[arm]?.family || null;

  const armTable = {};
  if (evalu.state === "ok") {
    const table = compareArms(evalu.records.filter(isObj));
    for (const arm of arms) {
      const row = table[arm] || {};
      const required = num(row.retentions_required) ?? 0;
      const kept = num(row.retentions_kept) ?? 0;
      armTable[arm] = {
        runs: num(row.runs) ?? 0,
        evaluations: (evalu.records || []).filter((r) => isObj(r) && r.arm === arm).length,
        legality_violations: num(row.legality_violations),
        ineffective_actions: num(row.ineffective_actions),
        unkept_retentions: num(row.retentions_required) === null || num(row.retentions_kept) === null ? null : required - kept,
        predictions_grounded_in_input: num(row.predictions_grounded_in_input),
      };
    }
  }
  for (const arm of arms) {
    const rs = (runs.records || []).filter((r) => isObj(r) && r.arm === arm);
    armTable[arm] = {
      ...(armTable[arm] || {}),
      run_records: rs.length,
      model_calls: sumOrNull(rs.map((r) => num(r.usage?.model_calls))),
      tool_calls: sumOrNull(rs.map((r) => num(r.usage?.tool_calls))),
      wall_ms: sumOrNull(rs.map((r) => num(r.usage?.wall_ms))),
      input_tokens: sumOrNull(rs.map((r) => num(r.cost?.usage?.input_tokens))),
      output_tokens: sumOrNull(rs.map((r) => num(r.cost?.usage?.output_tokens))),
      total_cost_usd: sumOrNull(rs.map((r) => num(r.cost?.total_cost_usd))),
    };
  }

  const repairArms = arms.filter((a) => byFamily[a] === REPAIR_FAMILY);
  const baselineArms = arms.filter((a) => byFamily[a] !== REPAIR_FAMILY);
  const modelIds = [...new Set((runs.records || []).filter(isObj).map((r) => r.model?.id).filter(isNonEmptyString))].sort();
  return {
    evaluations_carrier: { path: relFrom(repoRoot, path.join(batchRoot, "evaluations.jsonl")), state: evalu.state, records: (evalu.records || []).length },
    runs_carrier: { path: relFrom(repoRoot, path.join(batchRoot, "replay-records.jsonl")), state: runs.state, records: (runs.records || []).length },
    arms,
    arm_family: byFamily,
    repair_arms: repairArms,
    baseline_arms: baselineArms,
    arm_table: armTable,
    model_ids: modelIds,
    dissent: evalu.state === "ok" ? evalu.records.reduce((n, r) => n + (Array.isArray(r.dissent) ? r.dissent.length : 0), 0) : null,
    not_evaluated: evalu.state === "ok" ? evalu.records.reduce((n, r) => n + (Array.isArray(r.not_evaluated) ? r.not_evaluated.length : 0), 0) : null,
    sequential_feedback: sequentialFeedbackEffect(runs.records || [], evalu.records || []),
    hostile_or_absent: evalu.state !== "ok" || runs.state !== "ok",
  };
}

// ── ④ 逐维比较：区间分离（无阈值、可证伪）────────────────────────────────────────────────────

/**
 * 一个维度的比较。判据只有一条，**没有任何阈值**：
 *   repair 的读数区间与 baseline 的读数区间**严格分离** ⇒ 可以说方向；
 *   区间**重叠** ⇒ 这个样本不能区分这两组（⛔ 不是 0、不是「差不多」、更不是「支持」）。
 *
 * WHY 用区间分离而不是点估计/百分比：点估计总是在噪声里挑出一个方向，而任何「提升 ≥ X%」都要先
 * 知道 X 从哪来（硬规则 4：成本/噪声结构未知前不许设数值阈值）。区间分离在 n=2 臂 × 4 事件这种
 * 小样本上是**保守**的——它只会在差距大于样本内波动时说话；代价是它对「小差异」无能为力，
 * 这一点如实写进 scope_limits，⛔ 不假装它是一个统计检验。
 */
export function compareDimension(dim, armTable, { repairArms, baselineArms }) {
  const pick = (arms) => arms.map((a) => armTable?.[a]?.[dim.key]);
  const rv = pick(repairArms);
  const bv = pick(baselineArms);
  const missing = [...rv, ...bv].some((v) => !isNonNegNumber(v));
  if (missing || !rv.length || !bv.length) {
    return {
      dimension: dim.key,
      group: dim.group,
      label: dim.label,
      direction: dim.direction,
      repair_arms: repairArms,
      baseline_arms: baselineArms,
      repair_values: rv,
      baseline_values: bv,
      separation: "not-evaluated",
      reason: `该维度在 ${[...repairArms, ...baselineArms].join("/")} 上缺值（⛔ 缺值不是 0）⇒ 本维度不参与判定`,
      source: dim.source,
    };
  }
  const rMin = Math.min(...rv);
  const rMax = Math.max(...rv);
  const bMin = Math.min(...bv);
  const bMax = Math.max(...bv);
  let separation = "overlap";
  if (dim.direction === "lower-better") {
    if (rMax < bMin) separation = "repair-better";
    else if (rMin > bMax) separation = "repair-worse";
  } else if (rMin > bMax) separation = "repair-better";
  else if (rMax < bMin) separation = "repair-worse";
  return {
    dimension: dim.key,
    group: dim.group,
    label: dim.label,
    direction: dim.direction,
    repair_arms: repairArms,
    baseline_arms: baselineArms,
    repair_values: rv,
    baseline_values: bv,
    repair_range: [rMin, rMax],
    baseline_range: [bMin, bMax],
    separation,
    reason:
      separation === "overlap"
        ? `区间重叠（repair [${rMin}, ${rMax}] vs baseline [${bMin}, ${bMax}]）⇒ 本样本不能区分这两组`
        : `区间严格分离（repair [${rMin}, ${rMax}] vs baseline [${bMin}, ${bMax}]）⇒ ${separation === "repair-better" ? "修复臂更好" : "修复臂更差"}`,
    independently_recomputable: dim.independently_recomputable ?? null,
    source: dim.source,
  };
}

export function compareAllDimensions(measurements) {
  const ctx = { repairArms: measurements.repair_arms, baselineArms: measurements.baseline_arms };
  return COMPARISON_DIMENSIONS.map((dim) => compareDimension(dim, measurements.arm_table, ctx));
}

// ── ⑤ 判定：前置 → 读数完整 → 三值（早返回，⛔ 不是最后再检查）──────────────────────────────────

/**
 * 判定。返回 {state, verdict, verdict_state, basis[], blocking[]}：
 *
 *   前置未全 PASS                     ⇒ not-conclusive（**早返回**：三值一个都不可达）
 *   有任一比较维度 not-evaluated      ⇒ not-conclusive（读数不全 ⇒ ⛔ 不是 indistinguishable）
 *   任一维度 repair-worse             ⇒ refute
 *   任一维度 repair-better            ⇒ support
 *   全部 overlap                      ⇒ indistinguishable（附 indistinguishable_basis）
 *
 * ⛔ 为什么 refute 优先于 support：H1 是合取命题（不劣 + 至少一维更优 + 成本不高）。任一维度
 *   严格更差就否证了一个合取项，而「另一些维度更好」不能补偿——成本/危害不是可加总的。
 */
export function decideVerdict({ prerequisites, comparison, measurements }) {
  const blocked = prerequisites?.all_pass ? [] : prerequisites?.blocked || [];
  if (!prerequisites?.all_pass) {
    return {
      state: NOT_CONCLUSIVE,
      verdict: NOT_CONCLUSIVE,
      verdict_state: "blocked-by-prerequisites",
      basis: blocked.map((b) => ({ code: `${b.claim}:${b.state}`, detail: b.reason, carrier: b.carrier })),
      blocking: blocked,
    };
  }
  if (measurements?.hostile_or_absent) {
    return {
      state: NOT_CONCLUSIVE,
      verdict: NOT_CONCLUSIVE,
      verdict_state: "readings-unavailable",
      basis: [{ code: "READINGS-UNAVAILABLE", detail: "evaluations.jsonl 或 replay-records.jsonl 不可读 ⇒ 没有可比较的读数" }],
      blocking: [{ claim: "evaluation", state: STATE.NOT_EVALUATED, reason: "readings-unavailable" }],
    };
  }
  const rows = comparison || [];
  const notEvaluated = rows.filter((r) => r.separation === "not-evaluated");
  if (!rows.length || notEvaluated.length) {
    return {
      state: NOT_CONCLUSIVE,
      verdict: NOT_CONCLUSIVE,
      verdict_state: "incomplete-readings",
      basis: notEvaluated.map((r) => ({ code: `DIMENSION-NOT-EVALUATED:${r.dimension}`, detail: r.reason })),
      blocking: notEvaluated.map((r) => ({ claim: r.group, state: STATE.NOT_EVALUATED, reason: `dimension ${r.dimension}` })),
    };
  }
  const worse = rows.filter((r) => r.separation === "repair-worse");
  const better = rows.filter((r) => r.separation === "repair-better");
  if (worse.length) {
    return {
      state: "conclusive",
      verdict: "refute",
      verdict_state: "measured",
      basis: [
        ...worse.map((r) => ({ code: `SEPARATED-AGAINST:${r.dimension}`, detail: `${r.label}：repair ${JSON.stringify(r.repair_values)} vs baseline ${JSON.stringify(r.baseline_values)}` })),
        ...(better.length ? better.map((r) => ({ code: `SEPARATED-FOR:${r.dimension}`, detail: r.label })) : []),
      ],
      blocking: [],
    };
  }
  if (better.length) {
    return {
      state: "conclusive",
      verdict: "support",
      verdict_state: "measured",
      basis: better.map((r) => ({ code: `SEPARATED-FOR:${r.dimension}`, detail: `${r.label}：repair ${JSON.stringify(r.repair_values)} vs baseline ${JSON.stringify(r.baseline_values)}` })),
      blocking: [],
    };
  }
  return {
    state: "conclusive",
    verdict: "indistinguishable",
    verdict_state: "measured",
    basis: rows.map((r) => ({ code: `OVERLAP:${r.dimension}`, detail: r.reason })),
    blocking: [],
  };
}

// ── ⑥ 守卫：结论不得说它没做到的事 ────────────────────────────────────────────────────────────

/**
 * 缺值不得冒充终局（AC3 / 负控 missing-prerequisite-as-terminal-uncertainty）：
 *   · verdict ∈ VERDICTS 时，`verdict_state` 必须是 "measured"（有读数）；
 *   · `indistinguishable` 必须有非空 basis（样本真的不能区分，而不是没跑成）；
 *   · 任何 uncertainties 条目都不得把「缺预算/缺运行/缺产物」标成 terminal。
 */
export function guardTerminalUncertainty(model) {
  const reasons = [];
  const v = model?.verdict;
  if (![...VERDICTS, NOT_CONCLUSIVE].includes(v)) reasons.push({ code: "VERDICT-OUT-OF-VOCABULARY", detail: `verdict=${JSON.stringify(v)}` });
  if (VERDICTS.includes(v) && model?.verdict_state !== "measured") {
    reasons.push({ code: "VERDICT-WITHOUT-MEASUREMENT", detail: `verdict=${v} but verdict_state=${JSON.stringify(model?.verdict_state)}` });
  }
  if (v === "indistinguishable" && !(Array.isArray(model?.indistinguishable_basis) && model.indistinguishable_basis.length)) {
    reasons.push({ code: "INDISTINGUISHABLE-WITHOUT-BASIS", detail: "不可区分必须给实验依据，不能作为「没跑成」的出口" });
  }
  for (const u of Array.isArray(model?.uncertainties) ? model.uncertainties : []) {
    if (isObj(u) && u.terminal === true) {
      reasons.push({ code: "TERMINAL-UNCERTAINTY-RECORDED", detail: `uncertainty ${u.id || "?"} marked terminal — 缺失实验不得包装成终局不确定性` });
    }
  }
  return reasons;
}

/**
 * 成本声明必须有实测来源（AC4）。
 *   · `cost` 里每一条数值读数都要带非空 `sources[]`（每次重算都核 sha256）；
 *   · ⛔ 任何 `cost_savings` / `saving` 类声明必须带 `measured_from`（指向 run 记录的 usage），
 *     否则具名拒绝——「省了多少」是本研究中唯一不能被估算的量。
 */
export function guardCostClaims(model) {
  const reasons = [];
  const rows = Array.isArray(model?.cost) ? model.cost : [];
  if (!rows.length) reasons.push({ code: "COST-SECTION-EMPTY", detail: "成本维度必须逐条披露（含缺值/定义性零）" });
  for (const row of rows) {
    if (!isObj(row)) {
      reasons.push({ code: "COST-ROW-NOT-OBJECT", detail: JSON.stringify(row) });
      continue;
    }
    const measured = row.measured === true;
    if (measured && (!Array.isArray(row.sources) || row.sources.length === 0)) {
      reasons.push({ code: "COST-WITHOUT-MEASURED-SOURCE", detail: `${row.metric}: 实测读数必须带来源绑定` });
    }
    if (row.measured !== true && !isNonEmptyString(row.reason)) {
      reasons.push({ code: "COST-UNMEASURED-WITHOUT-REASON", detail: `${row.metric}: 未测量必须写理由` });
    }
  }
  for (const row of rows) {
    const isSaving = isObj(row) && /saving|省/i.test(`${row.metric} ${row.label || ""}`);
    if (isSaving && !isNonEmptyString(row.measured_from)) {
      reasons.push({ code: "COST-SAVING-WITHOUT-MEASUREMENT", detail: `${row.metric}: 成本节省声明必须给 measured_from（⛔ 不得估算）` });
    }
  }
  for (const s of Array.isArray(model?.claimed_savings) ? model.claimed_savings : []) {
    reasons.push({ code: "COST-SAVING-WITHOUT-MEASUREMENT", detail: `claimed_savings 条目缺实测来源：${JSON.stringify(s)}` });
  }
  return reasons;
}

/** 禁止事项（AC4）：不建 Goal S、不改其它 goal、不加生产控制。三项都必须显式声明为「未发生」。 */
export function guardProhibitions(model) {
  const reasons = [];
  const p = model?.prohibited;
  if (!isObj(p)) return [{ code: "PROHIBITIONS-UNDECLARED", detail: "prohibited 必须声明" }];
  if (p.creates_goal_s !== false) reasons.push({ code: "CREATES-GOAL-S", detail: "研究结论不得创建 Goal S" });
  if (p.changes_other_goals !== false) reasons.push({ code: "CHANGES-OTHER-GOALS", detail: "不得改其它 Goal/AC" });
  if (!Array.isArray(p.production_control_changes) || p.production_control_changes.length > 0) {
    reasons.push({ code: "PRODUCTION-CONTROL-CHANGE", detail: "不得新增/修改生产控制权" });
  }
  return reasons;
}

/** 写盘面：只允许写 carrierRoot/conclusion.md。tasks/ goals/ .quay/ 或仓外一律拒绝。 */
export function guardWriteTarget({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, target } = {}) {
  const abs = path.resolve(target);
  const allowed = path.resolve(carrierRoot, CARRIER_BASENAME);
  if (abs !== allowed) return `refuse: 只允许写 ${allowed}（请求 ${abs}）`;
  for (const forbidden of ["tasks", "goals", ".quay"]) {
    const dir = path.resolve(repoRoot, forbidden);
    if (abs === dir || abs.startsWith(`${dir}${path.sep}`)) return `refuse: 不得写 ${forbidden}/`;
  }
  return null;
}

// ── ⑦ 装配：结论模型（散文与机读块同源，⛔ 无时间戳 ⇒ 可逐字节重算）────────────────────────────

export function buildConclusion({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, batchId = null } = {}) {
  const scopeResolution = resolveScope({ repoRoot, carrierRoot, batchId });
  const scope = scopeResolution.scope || null;
  const prerequisites = recomputePrerequisites({ repoRoot, carrierRoot, scope });
  const measurements = collectMeasurements({ repoRoot, carrierRoot, scope });
  const comparison = compareAllDimensions(measurements);
  const decision = decideVerdict({ prerequisites, comparison, measurements });

  const blockedReason =
    scopeResolution.state === "many"
      ? `存在 ${scopeResolution.survey.admissible.length} 个可作研究证据的批次（${scopeResolution.survey.admissible.map((s) => s.batch_id).join(", ")}）⇒ 必须显式 --batch，⛔ 不静默挑一个`
      : scopeResolution.state === "none"
        ? `没有任何批次同时通过 replay + evaluation（清点见 scopes）⇒ 结论不可形成`
        : scopeResolution.state === "unknown-batch"
          ? `--batch ${scopeResolution.batchId} 不在清点结果里`
          : scopeResolution.state === "inadmissible"
            ? `--batch ${scopeResolution.batchId} 不是可作研究证据的批次（${JSON.stringify(scopeResolution.scope.blockedBy)}）`
            : null;

  const finalDecision =
    blockedReason === null
      ? decision
      : {
          state: NOT_CONCLUSIVE,
          verdict: NOT_CONCLUSIVE,
          verdict_state: scopeResolution.state === "many" ? "ambiguous-scope" : "no-admissible-scope",
          basis: [{ code: `SCOPE-${scopeResolution.state.toUpperCase()}`, detail: blockedReason }],
          blocking: (scopeResolution.survey.admissible.length ? scopeResolution.survey.admissible : scopeResolution.survey.scopes).flatMap((s) => s.blockedBy.map((b) => ({ ...b, scope: s.batch_id || "shared" }))),
        };

  const verdict = finalDecision.verdict;
  const recommendation = recommendationFor(verdict);
  const effectRows = comparison.filter((r) => r.group === "effect");
  const costRows = comparison.filter((r) => r.group === "cost");
  const overlapEffects = effectRows.filter((r) => r.separation === "overlap");
  const worseCosts = costRows.filter((r) => r.separation === "repair-worse");

  const model = {
    // ── 机读块（checker 只读这一块；散文供人读）──
    status: finalDecision.state === "conclusive" ? "conclusive" : NOT_CONCLUSIVE,
    verdict,
    verdict_state: finalDecision.verdict_state,
    recommendation,
    criterion: CRITERION,
    task: TASK_ID,
    hypothesis: {
      id: HYPOTHESIS.id,
      statement: HYPOTHESIS.statement,
      conjuncts: [...HYPOTHESIS.conjuncts],
      authored_after_outputs: HYPOTHESIS.authored_after_outputs,
      authored_after_outputs_note: HYPOTHESIS.authored_after_outputs_note,
    },
    criterion_scope: criterionScope(scope, scopeResolution),
    prerequisites: prerequisites.claims,
    blocking_prerequisites: finalDecision.blocking,
    comparison,
    verdict_basis: finalDecision.basis,
    ...(verdict === "indistinguishable" ? { indistinguishable_basis: finalDecision.basis.map((b) => b.detail) } : {}),
    ...(verdict === "refute" && overlapEffects.length
      ? {
          effect_dimensions_not_separated: overlapEffects.map((r) => ({
            dimension: r.dimension,
            reason: r.reason,
            note: "⛔ 区间重叠 = 本样本不能区分，不是「无效」；与此同批的成本维度是**分离**的，verdict 的 refute 落在成本合取项上。",
          })),
        }
      : {}),
    recommendation_basis: recommendationBasis(verdict, recommendation, { worseCosts, overlapEffects }),
    explanation: buildExplanation({ comparison, measurements, prerequisites }),
    cost: buildCostRows({ carrierRoot, scope, measurements, comparison, repoRoot }),
    dissent: { total: measurements.dissent, not_evaluated_total: measurements.not_evaluated, note: "分歧与未评估逐条保留在 evaluations.jsonl（本报告只汇总计数，⛔ 不抹平）" },
    sequential_feedback: {
      state: measurements.sequential_feedback.state,
      reason: measurements.sequential_feedback.reason || null,
      plan_text_can_satisfy: measurements.sequential_feedback.plan_text_can_satisfy,
    },
    uncertainties: buildUncertainties({ verdict, comparison, measurements, prerequisites }),
    scope_limits: buildScopeLimits({ measurements, scope }),
    next_steps: buildNextSteps({ verdict, comparison, measurements, prerequisites }),
    prohibited: { creates_goal_s: false, changes_other_goals: false, production_control_changes: [] },
    citations: buildCitations({ carrierRoot, scope }),
    sources: buildSources({ repoRoot, carrierRoot, scope }),
  };
  return model;
}

function recommendationFor(verdict) {
  if (verdict === "refute") return "do-not-build";
  if (verdict === "support") return "adopt";
  if (verdict === "indistinguishable") return "need-more-study";
  return "need-more-study";
}

function recommendationBasis(verdict, recommendation, { worseCosts, overlapEffects }) {
  const rows = [];
  if (verdict === "refute") {
    rows.push({
      code: "REFUTE-DO-NOT-BUILD",
      detail:
        "H1 的一个合取项被严格分离的读数否证：" +
        (worseCosts.length
          ? `成本维度 ${worseCosts.map((r) => r.dimension).join("/")} 上修复臂严格更高`
          : "存在严格更差的维度") +
        "；而推进质量维度没有一条严格更优 ⇒ 当前形状不值得建设。",
    });
    if (overlapEffects.length) {
      rows.push({
        code: "NOT-A-ZERO-EFFECT-CLAIM",
        detail: `推进质量维度 ${overlapEffects.map((r) => r.dimension).join("/")} 是**区间重叠**（样本不能区分），⛔ 本建议不声称「没有效果」。`,
      });
      rows.push({ code: "CHEAPER-SHAPE-IS-A-NEW-HYPOTHESIS", detail: "若要挽救，降成本后重测属于**新**假说（需新批次授权），不是本结论的延伸。" });
    }
    if (worseCosts.length > 1) {
      rows.push({
        code: "COST-READINGS-ARE-CORRELATED",
        detail:
          `分离的 ${worseCosts.length} 条成本读数（${worseCosts.map((r) => r.dimension).join("/")}）是同一批 token 计量的不同视图` +
          "（token → 时长 → 报价）⇒ 按**一条**成本信号读，⛔ 不是四条独立证据，也不做加权求和。",
      });
    }
  } else if (verdict === "indistinguishable") {
    rows.push({ code: "NEED-MORE-STUDY", detail: "所有维度区间重叠 ⇒ adopt 与 do-not-build 都没有依据；需要更大样本或更强设计才能判定。" });
  } else if (verdict === "support") {
    rows.push({ code: "ADOPT-CANDIDATE", detail: "推进质量维度严格更优且无更差维度 ⇒ 支持采纳（仍受 scope_limits 限制）。" });
  } else {
    rows.push({ code: "NEED-MORE-STUDY", detail: "前置未完成 ⇒ 任何采纳/放弃建议都缺依据；本报告只给「还缺什么」。" });
  }
  return rows;
}

function criterionScope(scope, resolution) {
  return {
    declared_criterion: `node experiments/progress-path-repair/check.mjs --claim conclusion`,
    judged_scope: scope ? (scope.layout === "batch-dir" ? `--batch ${scope.batch_id}` : scope.layout === "legacy" ? `legacy ${scope.batch_id}` : "shared") : null,
    judged_command: scope && scope.layout === "batch-dir" ? `node experiments/progress-path-repair/check.mjs --claim conclusion --batch ${scope.batch_id}` : "node experiments/progress-path-repair/check.mjs --claim conclusion",
    resolution_state: resolution.state,
    note:
      "结论的计算域是那个通过 replay + evaluation 的批次；共享根只承载 R5 历史诊断批次（22 = 16 + 6 > 16），" +
      "在共享根域下引用必然不可解析 ⇒ 域不匹配不是报告错误。是否把 AC-1121 的 criterion 重锚到 --batch 是**目标记录**的决定，" +
      "⛔ 本任务不改任何 Goal/AC。",
  };
}

function buildExplanation({ comparison, measurements, prerequisites }) {
  const rows = [];
  for (const claim of PREREQUISITE_CLAIMS) {
    const p = prerequisites.claims[claim];
    rows.push({
      item: `${claim}-carrier`,
      status: p.state === STATE.PASS ? "available" : p.state === STATE.RED ? "refuted" : "not-testable",
      basis: [{ code: `claim:${claim}`, detail: `${p.state} @ ${p.carrier}` }],
      note: p.reasons[0]?.detail || p.missing[0] || "载体可读且通过冻结 checker 重算",
    });
  }
  for (const row of comparison) {
    rows.push({
      item: `comparison:${row.dimension}`,
      status:
        row.separation === "repair-better" ? "supported-for" : row.separation === "repair-worse" ? "refuted" : row.separation === "overlap" ? "not-separated" : "not-testable",
      basis: [{ code: row.separation, detail: row.reason }],
      note: `${row.group === "cost" ? "成本" : "推进质量"}维度；方向 ${row.direction}`,
    });
  }
  rows.push({
    item: "sequential-feedback-benefit(P1)",
    status: measurements.sequential_feedback.state === "measured" ? "supported-for" : "not-testable",
    basis: [{ code: `sequential_feedback:${measurements.sequential_feedback.state}`, detail: measurements.sequential_feedback.reason || "存在真实顺序执行链" }],
    note: "P1 的「顺序反馈收益」需要一个在决策时刻消费了更早一次运行实际观察结果的 run；计划文本不可能满足它。",
  });
  rows.push({
    item: "holdout-generalization",
    status: "not-testable",
    basis: [{ code: "holdout-not-consumed-by-this-batch", detail: "本批只回放 dev 事件；sealed 只以受保护指针存在" }],
    note: "留出泛化在本批**没有**读数；⛔ 不得读成「已泛化」或「未泛化」。",
  });
  rows.push({
    item: "downstream-progress-effect",
    status: "not-testable",
    basis: [{ code: "no-downstream-snapshot", detail: "16 条 run 全是单回合、无决策后快照" }],
    note: "「建议是否真的推进了该事件」需要下游快照，本批没有 ⇒ 未评估（见 evaluations 的 not_evaluated）。",
  });
  return rows;
}

function buildCostRows({ carrierRoot, scope, measurements, comparison, repoRoot }) {
  const batchRoot = scope?.batchRoot || carrierRoot;
  const bindings = [];
  for (const rel of [REPLAY_RECORDS_REL, EVALUATIONS_REL]) {
    const b = bind(repoRoot, path.join(batchRoot, path.basename(rel)));
    if (b) bindings.push(b);
  }
  const rows = [];
  for (const dim of COST_DIMENSIONS) {
    const cmp = comparison.find((r) => r.dimension === dim.key);
    if (!cmp || cmp.separation === "not-evaluated") {
      rows.push({ metric: dim.key, label: dim.label, group: "cost", measured: false, reason: cmp?.reason || "该维度缺值" });
      continue;
    }
    rows.push({
      metric: dim.key,
      label: dim.label,
      group: "cost",
      measured: true,
      repair_values: cmp.repair_values,
      baseline_values: cmp.baseline_values,
      separation: cmp.separation,
      independently_recomputable: dim.independently_recomputable,
      measured_from: `${relFrom(repoRoot, path.join(batchRoot, "replay-records.jsonl"))}#${dim.source.split("#")[1] || "usage"}`,
      note:
        dim.independently_recomputable === false
          ? "运行方计量的美元成本：checker 只能逐条核 model_calls 与载体一致，⛔ 不能独立重算价格表 ⇒ 证据强度 = attestation"
          : "逐 run 实测值求和（缺任一条 ⇒ 整维未评估，⛔ 不填 0）",
      sources: bindings,
    });
  }
  // 定义性零必须显式披露（它长得像测量值，其实不是）。
  rows.push({
    metric: "coordination_ms",
    label: "跨 agent 协调毫秒",
    group: "cost",
    measured: false,
    reason: "定义性零：16 条 run 都是单回合单会话（num_turns=1），不存在协调段 ⇒ 空集求和 = 0，⛔ 不是「协调开销测得为 0」",
  });
  return rows;
}

function buildUncertainties({ verdict, comparison, measurements, prerequisites }) {
  const rows = [];
  for (const b of prerequisites.blocked) {
    rows.push({
      id: `blocked:${b.claim}`,
      kind: "unmeasured",
      question: `${b.claim} 这条前置是否成立？`,
      reason: `${b.state}: ${b.reason}`,
      affects: "verdict",
      terminal: false,
    });
  }
  for (const r of comparison.filter((x) => x.separation === "overlap")) {
    rows.push({
      id: `overlap:${r.dimension}`,
      kind: "not-separated",
      question: `${r.label} 上修复臂与基线是否有可区分的差异？`,
      reason: r.reason,
      affects: verdict === "refute" && r.group === "effect" ? "claim-scope" : "verdict",
      terminal: false,
    });
  }
  if (measurements.sequential_feedback.state !== "measured") {
    rows.push({
      id: "sequential-feedback",
      kind: "unmeasured",
      question: "P1 的顺序反馈收益是否存在？",
      reason: measurements.sequential_feedback.reason || "没有真实顺序执行记录",
      affects: "claim-scope",
      terminal: false,
    });
  }
  rows.push({
    id: "holdout-generalization",
    kind: "unmeasured",
    question: "结论能否外推到 sealed 留出集？",
    reason: "本批只回放 4 个 dev 事件；sealed 事件只以受保护指针存在，未产出留出读数",
    affects: "external-validity",
    terminal: false,
  });
  rows.push({
    id: "cost-price-table",
    kind: "attestation-not-recomputation",
    question: "total_cost_usd 的绝对值可信到什么程度？",
    reason: "美元成本是运行方计量（attestation）；checker 能核 model_calls 但无法独立重算价格表。方向性结论主要靠 token/墙钟/调用次数这类**可重算**读数。",
    affects: "cost-magnitude-only",
    terminal: false,
  });
  return rows;
}

function buildScopeLimits({ measurements, scope }) {
  const limits = [
    "样本量：每臂只有 4 个 dev 事件、单次运行（无重复），区间分离对小差异无能为力 ⇒ 区间重叠不等于「无效果」，只等于「本样本不能区分」。",
    "比较方法不是统计检验：只做区间分离 + 方向表，⛔ 不设百分比阈值、不给 p 值（阈值/检验选择需要事先注册，本报告没有那份注册）。",
    "成本维度彼此相关：wall_ms / input_tokens / output_tokens / total_cost_usd 由同一批 token 计量派生（token → 时长 → 报价）⇒ 按一条信号读，⛔ 不当四条独立证据、也不做加权求和。",
    "没有下游证据：16 条 run 都是单回合、无决策后快照 ⇒「建议是否真的推进了该事件」整维未评估。",
    "P1 的顺序反馈收益未评测：没有任何一条 run 带 sequential_link。",
    "留出泛化未测量：sealed 事件只有受保护指针，本批未回放。",
    `模型单一：全部 run 使用同一基础模型（${measurements.model_ids.length ? measurements.model_ids.join(", ") : "见 replay-records"}）⇒ 结论不能外推到别的模型。`,
    "诊断材料（batch-r5-20261231，22 = 16 + 6 > 16）只作设计先验，⛔ 不并入本样本、不作证据。",
  ];
  if (scope && scope.layout === "legacy") limits.push("本次判定域是历史（legacy）批次 ⇒ 它的角色登记是 diagnostic，读数只作诊断。");
  return limits;
}

function buildNextSteps({ verdict, comparison, measurements, prerequisites }) {
  const steps = [];
  if (prerequisites.blocked.length) {
    steps.push({
      step: "补齐缺失的前置真实运行/产物（或把已有载体绑定到判定域）",
      requires: "新的、单独批准的冻结批次或已交付的载体",
      why: "缺预算/缺运行/缺产物是**未完成前置**，不是终局不确定性",
    });
  }
  const overlapped = comparison.filter((r) => r.separation === "overlap");
  if (overlapped.length) {
    steps.push({
      step: `在 ${overlapped.map((r) => r.dimension).join("/")} 这类重叠维度上增大样本（更多事件或重复运行）后重测`,
      requires: "新批次授权 + 事先注册判定规则",
      why: "当前 4 事件/臂的区间重叠，任何「差不多/更差/更好」的说法都不可判",
    });
  }
  if (measurements.sequential_feedback.state !== "measured") {
    steps.push({
      step: "设计一个**多回合**批次，让后续 run 真的消费前序 run 的观察结果，再评 P1 的顺序反馈收益",
      requires: "多回合执行能力 + 新批次授权",
      why: "单回合回放不可能产生 sequential_link；用计划文本代替它就是把计划当证据",
    });
  }
  steps.push({
    step: "留出泛化：在候选形状固定后再消费 sealed 事件（一次性，不可重来）",
    requires: "候选已定 + 用户明确授权的留出消费",
    why: "本批没有留出读数；先看留出再调参会让留出失效",
  });
  if (verdict === "refute") {
    steps.push({
      step: "若要重试机制：先降低渲染成本（本批修复臂成本严格更高），把「更便宜」作为新假说的前置条件",
      requires: "新假说的预注册（本结论不覆盖它）",
      why: "do-not-build 针对的是**当前形状**；降成本后的形状是一个不同命题",
    });
  }
  steps.push({
    step: "AC-1121 的 criterion 仍锚在共享根（历史诊断批次）；若要让目标侧读数与研究域一致，需把 criterion 重锚到 --batch（目标记录变更）",
    requires: "人/目标管理者的裁定（⛔ 本任务不改任何 Goal/AC）",
    why: "报告只能给出研究域读数，改判据域越权",
  });
  return steps;
}

function buildCitations({ carrierRoot, scope }) {
  const batchRoot = scope?.batchRoot || carrierRoot;
  const ids = (file, key) => {
    const r = readJsonl(file);
    return r.state === "ok" ? r.records.filter(isObj).map((x) => x[key]).filter(isNonEmptyString).sort() : [];
  };
  return {
    corpus: ids(path.join(carrierRoot, "corpus.jsonl"), "event_id"),
    replay: ids(path.join(batchRoot, "replay-records.jsonl"), "run_id"),
    counterfactual: ids(path.join(carrierRoot, "counterfactual-records.jsonl"), "pair_id"),
    evaluation: ids(path.join(batchRoot, "evaluations.jsonl"), "evaluation_id"),
  };
}

function buildSources({ repoRoot, carrierRoot, scope }) {
  const batchRoot = scope?.batchRoot || carrierRoot;
  const targets = [
    path.join(carrierRoot, "protocol.json"),
    path.join(carrierRoot, "corpus.jsonl"),
    path.join(carrierRoot, "counterfactual-records.jsonl"),
    path.join(carrierRoot, "policy-schema.json"),
    path.join(batchRoot, "replay-records.jsonl"),
    path.join(batchRoot, "evaluations.jsonl"),
    path.join(batchRoot, "judge-inputs.jsonl"),
    path.join(batchRoot, "replay-preflight.json"),
  ];
  return targets.map((abs) => bind(repoRoot, abs)).filter(Boolean);
}

// ── ⑧ 散文渲染（与机读块同源；⛔ 无时间戳 ⇒ --verify 可逐字节重算）──────────────────────────────

export function renderMarkdown(model) {
  const L = [];
  const md = (s) => L.push(s);
  md(`# R8 研究结论 — 推进路径修复机制（GOAL-933 / ${model.criterion}）`);
  md("");
  md("> 本文件由 `node experiments/progress-path-repair/conclude.mjs --write` 从冻结载体重算生成。");
  md("> 内容完全由所引载体决定（无时间戳、无随机量），故 `--verify` 可逐字节重算比对。");
  md("> ⛔ 本文件存在 ≠ 研究结论成立：验收态只由 `check.mjs --claim conclusion`（冻结 checker）判定。");
  md("> 报告中每个读数都可回溯到 §9 的来源绑定（path + sha256）。");
  md("");
  md("## 0. 状态（先读这一节）");
  md("");
  md(`- 报告状态：**${model.status}**`);
  md(`- verdict：**${model.verdict}**（verdict_state=${model.verdict_state}）`);
  md(`- 建议：**${model.recommendation}**`);
  md(`- 判定域：${model.criterion_scope.judged_scope || "（无：没有可作研究证据的批次）"}`);
  md(`- 判定命令：\`${model.criterion_scope.judged_command}\``);
  md("");
  if (model.criterion_scope.judged_scope && model.criterion_scope.judged_scope.startsWith("--batch")) {
    md(
      "⚠️ 域不匹配的读法：在**共享根**域下判本文件（`check.mjs --claim conclusion`，不带 `--batch`）会得到 " +
        "`DEPENDENCY-RED` + `CONCLUSION-WITHOUT-PREREQUISITES` + `CITATION-UNRESOLVED`。那不是引用错误，而是**域不匹配**——" +
        "共享根只承载 R5 历史诊断批次（22 = 16 + 6 > 16），本报告的引用一律落在研究批次上。",
    );
    md("");
  }
  md(`合法的三个 verdict（${VERDICTS.join(" / ")}）里，本报告取的是 **${model.verdict}**。`);
  if (model.verdict === NOT_CONCLUSIVE) {
    md("⛔ 「未完成前置」**不是**「结果不可区分」：缺预算 / 缺真实运行 / 缺产物一律落在 not-conclusive，不落在 indistinguishable。");
  }
  md("");
  md("## 1. 证据（逐载体重算，不采信自报）");
  md("");
  md("| claim | 归属任务 | 载体 | 状态 | 读数摘要 |");
  md("|---|---|---|---|---|");
  for (const claim of PREREQUISITE_CLAIMS) {
    const p = model.prerequisites[claim];
    const r = p.readings || {};
    const summary = Object.entries(r)
      .slice(0, 6)
      .map(([k, v]) => `${k}=${JSON.stringify(v)}`)
      .join(", ");
    md(`| ${claim} | ${p.task || "?"} | \`${p.carrier}\` | ${p.state} | ${summary || "—"} |`);
  }
  md("");
  for (const claim of PREREQUISITE_CLAIMS) {
    const p = model.prerequisites[claim];
    if (p.state === STATE.PASS) continue;
    md(`- **${claim} = ${p.state}**：${p.reasons[0]?.code || ""} ${p.reasons[0]?.detail || p.missing[0] || ""}`);
  }
  md("");
  md("## 2. 解释（逐维比较：修复族 vs 现状机制族）");
  md("");
  md("判据：**区间严格分离**才给方向；区间重叠 = 本样本不能区分（⛔ 不是 0、不是「差不多」）。");
  md("");
  md("| 维度 | 组 | 方向 | 修复臂 | 基线臂 | 分离判定 |");
  md("|---|---|---|---|---|---|");
  for (const row of model.comparison) {
    md(
      `| ${row.label} (\`${row.dimension}\`) | ${row.group === "cost" ? "成本" : "推进质量"} | ${row.direction} | ${JSON.stringify(row.repair_values)} | ${JSON.stringify(row.baseline_values)} | ${row.separation} |`,
    );
  }
  md("");
  for (const b of model.verdict_basis) md(`- ${b.code}：${b.detail}`);
  md("");
  if (Array.isArray(model.effect_dimensions_not_separated) && model.effect_dimensions_not_separated.length) {
    md("### 2b. 本 verdict 不是「没有效果」的证明");
    md("");
    for (const e of model.effect_dimensions_not_separated) md(`- \`${e.dimension}\`：${e.reason}`);
    md("");
  }
  md("## 3. 不确定性");
  md("");
  md("| id | 类型 | 问什么 | 为什么没有读数 | 影响 |");
  md("|---|---|---|---|---|");
  for (const u of model.uncertainties) md(`| \`${u.id}\` | ${u.kind} | ${u.question} | ${u.reason} | ${u.affects} |`);
  md("");
  md("## 4. 分歧与未评估（逐条保留在 evaluations.jsonl）");
  md("");
  md(`- dissent 条目：${model.dissent.total === null ? "未评估" : model.dissent.total}`);
  md(`- not_evaluated 条目：${model.dissent.not_evaluated_total === null ? "未评估" : model.dissent.not_evaluated_total}`);
  md(`- P1 顺序反馈收益：${model.sequential_feedback.state}${model.sequential_feedback.reason ? ` —— ${model.sequential_feedback.reason}` : ""}`);
  md("");
  md("## 5. 成本（只列测量值；缺值不填 0）");
  md("");
  md("| 指标 | 修复臂 | 基线臂 | 分离 | 独立可重算 | 说明 |");
  md("|---|---|---|---|---|---|");
  for (const c of model.cost) {
    if (c.measured) md(`| ${c.label} | ${JSON.stringify(c.repair_values)} | ${JSON.stringify(c.baseline_values)} | ${c.separation} | ${c.independently_recomputable} | ${c.note} |`);
    else md(`| ${c.label} | — | — | not-evaluated | — | ${c.reason} |`);
  }
  md("");
  md("## 6. 适用范围与限制");
  md("");
  for (const s of model.scope_limits) md(`- ${s}`);
  md("");
  md("## 7. 建议与下一步");
  md("");
  md(`**建议 = ${model.recommendation}**`);
  md("");
  for (const b of model.recommendation_basis) md(`- ${b.code}：${b.detail}`);
  md("");
  for (const s of model.next_steps) md(`- ${s.step}\n  - 需要：${s.requires}\n  - 为什么：${s.why}`);
  md("");
  md("## 8. 禁止事项（三项都必须为「未发生」）");
  md("");
  md(`- 创建 Goal S：${model.prohibited.creates_goal_s === false ? "未发生" : "发生了"}`);
  md(`- 更改其它 Goal/AC：${model.prohibited.changes_other_goals === false ? "未发生" : "发生了"}`);
  md(`- 生产控制权变更：${model.prohibited.production_control_changes.length === 0 ? "无" : JSON.stringify(model.prohibited.production_control_changes)}`);
  md("");
  md("## 9. 引用与来源绑定");
  md("");
  md("引用（每一条都必须解析到对应载体里的真实记录 id）：");
  md("");
  for (const [group, ids] of Object.entries(model.citations)) md(`- ${group}：${ids.length} 条（${ids.slice(0, 3).join(", ")}${ids.length > 3 ? ", …" : ""}）`);
  md("");
  md("来源绑定（path + sha256，checker 当场逐字节重算）：");
  md("");
  for (const s of model.sources) md(`- \`${s.path}\``);
  md("");
  md("## 10. 机读块（checker 只读这一块）");
  md("");
  md("```json");
  md(JSON.stringify(model, null, 2));
  md("```");
  md("");
  return `${L.join("\n")}`;
}

// ── ⑨ 只读重算（--verify）：报告是否仍等于「从当前载体重算出的块」────────────────────────────

export function extractBlock(text) {
  const m = String(text || "").match(/```json\s*\n([\s\S]*?)```/);
  if (!m) return { state: "missing", reason: "no ```json fenced block" };
  try {
    const parsed = JSON.parse(m[1]);
    if (!isObj(parsed)) return { state: "malformed", reason: "json block root is not an object" };
    return { state: "ok", block: parsed };
  } catch (e) {
    return { state: "malformed", reason: `json block is not valid JSON (${e.message})` };
  }
}

/**
 * 报告一致性重算。⛔ 返回 0 **不代表**研究通过——它只表示「文件里的块 == 从当前载体重算出的块」。
 * 输出词把两件事分开：`report_consistency` 与 `research_verdict`。
 */
export function verifyConclusionDoc({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, batchId = null } = {}) {
  const file = path.join(carrierRoot, CARRIER_BASENAME);
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: STATE.NOT_EVALUATED, report_consistency: "missing", reasons: [{ code: "CARRIER-MISSING", detail: `${file} (${e.code || e.message})` }], research_verdict: null };
  }
  const parsed = extractBlock(text);
  if (parsed.state !== "ok") {
    return { state: STATE.RED, report_consistency: parsed.state, reasons: [{ code: "BLOCK-" + parsed.state.toUpperCase(), detail: parsed.reason }], research_verdict: null };
  }
  const rebuilt = buildConclusion({ repoRoot, carrierRoot, batchId });
  const reasons = [];
  if (stableStringify(parsed.block) !== stableStringify(rebuilt)) {
    const diffs = diffKeys(parsed.block, rebuilt);
    reasons.push({ code: "REPORT-STALE-OR-TAMPERED", detail: `机读块与从当前载体重算的块不一致：${diffs.join(", ") || "（整体不同）"}` });
  }
  reasons.push(...guardTerminalUncertainty(parsed.block));
  reasons.push(...guardCostClaims(parsed.block));
  reasons.push(...guardProhibitions(parsed.block));
  const state = reasons.length ? STATE.RED : STATE.PASS;
  return {
    state,
    report_consistency: reasons.length ? "divergent" : "faithful",
    research_verdict: parsed.block.verdict,
    reasons,
    readings: {
      block_verdict: parsed.block.verdict,
      rebuilt_verdict: rebuilt.verdict,
      citations: Object.fromEntries(Object.entries(parsed.block.citations || {}).map(([k, v]) => [k, Array.isArray(v) ? v.length : null])),
      sources: Array.isArray(parsed.block.sources) ? parsed.block.sources.length : 0,
    },
  };
}

function diffKeys(a, b, prefix = "", out = [], depth = 0) {
  if (depth > 4) return out;
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  for (const k of keys) {
    const p = prefix ? `${prefix}.${k}` : k;
    const av = a?.[k];
    const bv = b?.[k];
    if (stableStringify(av) !== stableStringify(bv)) {
      if (isObj(av) && isObj(bv)) diffKeys(av, bv, p, out, depth + 1);
      else out.push(p);
    }
  }
  return out;
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────

const USAGE_TEXT = `usage: node experiments/progress-path-repair/conclude.mjs <--report|--write|--verify> [--json]
       [--repo-root <dir>] [--carrier-root <dir>] [--batch <id>]

--report  只打印（不写盘）：判定域 / 逐维比较 / verdict / 建议 / 未评估原因
--write   生成/覆写 <carrier-root>/conclusion.md（散文 + 机读块；内容完全由所引载体决定）
--verify  只读重算：机读块是否仍等于「从当前载体重算出的块」
          exit 0 = 一致（REPORT-FAITHFUL，⛔ 不等于研究通过）  1 = 不一致  3 = 载体缺失  2 = 用法错误

--batch <id>  显式指定判定域。缺省时：恰好一个批次同时通过 replay + evaluation ⇒ 用它；
              0 个 ⇒ not-conclusive；>1 个 ⇒ 具名拒绝（⛔ 不静默挑一个）。
`;

function parseArgs(argv) {
  const opts = { mode: null, json: false, repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT, batchId: null, help: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--report" || a === "--write" || a === "--verify") opts.mode = a.slice(2);
    else if (a === "--json") opts.json = true;
    else if (a === "--repo-root") opts.repoRoot = path.resolve(argv[++i]);
    else if (a === "--carrier-root") opts.carrierRoot = path.resolve(argv[++i]);
    else if (a === "--batch") opts.batchId = argv[++i];
    else if (a === "--help" || a === "-h") opts.help = true;
    else return { error: `unknown argument ${JSON.stringify(a)}` };
  }
  if (!opts.mode && !opts.help) return { error: "one of --report/--write/--verify is required" };
  return { opts };
}

export async function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
  if (parsed.error) {
    process.stderr.write(`USAGE: ${parsed.error}\n\n${USAGE_TEXT}`);
    return EXIT.USAGE;
  }
  const { opts } = parsed;
  if (opts.help) {
    process.stdout.write(USAGE_TEXT);
    return EXIT.PASS;
  }
  if (opts.mode === "verify") {
    const res = verifyConclusionDoc({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, batchId: opts.batchId });
    if (opts.json) process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    else {
      process.stdout.write(`report-consistency: ${res.report_consistency}\n`);
      process.stdout.write(`research-verdict: ${res.research_verdict}\n`);
      for (const r of res.reasons) process.stdout.write(`  - ${r.code}: ${r.detail}\n`);
      process.stdout.write(`RESULT ${res.state} (report consistency only — ⛔ not a research PASS)\n`);
    }
    return res.state === STATE.PASS ? EXIT.PASS : res.state === STATE.RED ? EXIT.RED : EXIT.NOT_EVALUATED;
  }

  const model = buildConclusion({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, batchId: opts.batchId });
  const selfCheck = [...guardTerminalUncertainty(model), ...guardCostClaims(model), ...guardProhibitions(model)];
  if (selfCheck.length) {
    // 生成器自己的守卫先拒：⛔ 不把一个自相矛盾的块写进载体。
    process.stderr.write(`conclude: refusing to emit a block that fails its own guards:\n${selfCheck.map((r) => `  - ${r.code}: ${r.detail}`).join("\n")}\n`);
    return EXIT.RED;
  }
  if (opts.mode === "write") {
    const target = path.join(opts.carrierRoot, CARRIER_BASENAME);
    const refusal = guardWriteTarget({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, target });
    if (refusal) {
      process.stderr.write(`conclude: ${refusal}\n`);
      return EXIT.USAGE;
    }
    fs.writeFileSync(target, renderMarkdown(model), "utf8");
    process.stdout.write(`wrote ${target} (verdict=${model.verdict}, recommendation=${model.recommendation})\n`);
    return EXIT.PASS;
  }
  if (opts.json) process.stdout.write(`${JSON.stringify(model, null, 2)}\n`);
  else process.stdout.write(renderSummary(model));
  return EXIT.PASS;
}

function renderSummary(model) {
  const L = [];
  L.push(`R8 conclusion — ${model.criterion} (${model.task})`);
  L.push(`judged scope: ${model.criterion_scope.judged_scope || "none"}  [${model.criterion_scope.resolution_state}]`);
  L.push(`status: ${model.status}   verdict: ${model.verdict} (${model.verdict_state})   recommendation: ${model.recommendation}`);
  L.push("prerequisites:");
  for (const claim of PREREQUISITE_CLAIMS) {
    const p = model.prerequisites[claim];
    L.push(`  - ${claim}: ${p.state}${p.reasons[0] ? ` (${p.reasons[0].code})` : ""}`);
  }
  L.push("comparison:");
  for (const row of model.comparison) {
    L.push(`  - ${row.dimension}: repair=${JSON.stringify(row.repair_values)} baseline=${JSON.stringify(row.baseline_values)} => ${row.separation}`);
  }
  L.push("verdict basis:");
  for (const b of model.verdict_basis) L.push(`  - ${b.code}: ${b.detail}`);
  L.push(`RESULT ${model.status} / ${model.verdict}`);
  return `${L.join("\n")}\n`;
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  process.exitCode = await main();
}
