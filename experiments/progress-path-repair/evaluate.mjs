#!/usr/bin/env node
// evaluate.mjs — R7 独立评价与消融的【评价端】（GOAL-933 / AC-1120 / task gap-progress-path-independent-evaluation）。
//
// 回答的问题：那 16 次已经真实执行的回放，**独立于生成者**能不能被逐条评价——合法性、实际推进证据、
// 误介入、追加人工裁定、正常等待/no-go 保持、实验成本——并且每一个读数都从原始载体**重算**得出来，
// 而不是由评价者写一段「看起来很有道理」的散文？
//
// ⛔ 本文件不发起任何模型调用、不写 tasks/*.md、不碰 driver（import 只有 node:fs/path/url
//    加本目录的两个纯函数模块）。它做的是【离线评分与重算】。
//
// 分工（与 R0–R6 同一口径，⛔ 不重复造判据）：
//   · 验收态（PASS / RED / NOT-EVALUATED）只由冻结的 `check.mjs --claim evaluation` 产出。
//     本文件**从不**写 status / verdict / pass 字段（checker 的自报守卫会具名拒绝），
//     它只写【读数】（计数、布尔、来源绑定）。
//   · 本文件**不**判定「整批研究是否合规通过」。那件事的答案是**否**（22 > 16，见 `budgetContext()`），
//     且它不因本文件把评分补齐而改变——补齐独立评分 ≠ 修复授权/预算违规。
//   · 封存留出集（split!=="dev"）一条都不读：参考的 sealed 记录只以受保护指针存在，本文件不展开它们。
//
// 四条边界是【机制】而不是叮嘱：
//   ① 盲评是结构性的：`scoreDimensions(blind, …)` 只接收 `blindProjection()` 的产物，而该产物在
//      构造时就不含 arm / policy_version / arm_token / run_id（run_id 里带 `::B0::`，本身就是标签），
//      并且 `assertNoLabelLeak()` 在评分入口**运行时**再扫一遍 arm 字面量，命中即抛。
//      ⇒ 「评分时不看标签」不是一句承诺，是一条会失败的路由。
//   ② 无综合分：六个维度各自独立输出，**没有**任何跨维度求和/加权/阈值。负控键（composite 等）
//      一出现，冻结 checker 就具名 RED（COMPOSITE-SCORE-PRESENT）。
//   ③ 顺序反馈收益**不可**用计划文本满足：`sequentialFeedbackEffect()` 只认【真实顺序执行记录】
//      （一条 run 在决策时刻消费了同一 lineage 里更早一次 run 的实际观察结果）。本批 16 次运行全是
//      单回合独立运行，因此该读数是 not-evaluated，而不是 0 分或某个「差不多」的估计。
//   ④ rubric 的撰写时刻如实记账：它是在【看过输出之后】写的，因此只能作诊断材料，
//      ⛔ 不声称自己是「事先独立于结果的盲评分规则」（硬规则 4 推论四）。
//
// 用法：
//   node experiments/progress-path-repair/evaluate.mjs --write [--json]
//       读真实载体，写 evaluations.jsonl（16 条 = 4 个 dev 事件 × 4 臂 × 1 评价者）。
//   node experiments/progress-path-repair/evaluate.mjs --verify [--json]
//       只读重算：逐条把 dimensions 从原始载体重算一遍并比对；载体缺失 / 脱绑 / 盲化泄漏 / 自评
//       ⇒ **具名非零退出**（3 = 未评估，1 = 确证失败，0 = 重算一致）。不写盘。
//   node experiments/progress-path-repair/evaluate.mjs --report [--json]
//       打印六项分别披露 + 四臂比较 + 顺序反馈读数；不写盘。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { sha256, stableStringify, verifyReplayAccounting, visibleSnapshotHash } from "./check.mjs";
import { ACTION_VOCABULARY, ARM_ORDER, PRODUCTION_ACTION_SET, readCorpus } from "./policies.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CARRIER_ROOT = HERE;
export const REPO_ROOT = path.resolve(HERE, "..", "..");

export const TASK_ID = "gap-progress-path-independent-evaluation";
export const CARRIER_REL_DIR = "experiments/progress-path-repair";
export const EVALUATIONS_REL = `${CARRIER_REL_DIR}/evaluations.jsonl`;
export const REPLAY_RECORDS_REL = `${CARRIER_REL_DIR}/replay-records.jsonl`;
export const JUDGE_INPUTS_REL = `${CARRIER_REL_DIR}/judge-inputs.jsonl`;
export const CORPUS_REL = `${CARRIER_REL_DIR}/corpus.jsonl`;
export const REFERENCE_REL = `${CARRIER_REL_DIR}/reference.jsonl`;
export const COUNTERFACTUAL_RECORDS_REL = `${CARRIER_REL_DIR}/counterfactual-records.jsonl`;
export const PROTOCOL_REL = `${CARRIER_REL_DIR}/protocol.json`;

// ── 批次作用域（`--batch <id>`）──────────────────────────────────────────────────────────────
//
// WHY：run 的 `run_id` 本身就是批次作用域的（`<event>::<arm>::<batch_id>`），所以**每批次自己的**
// 三个载体必须按批次取址：`replay-records.jsonl` / `judge-inputs.jsonl` / 本批次产出的
// `evaluations.jsonl`。而 reference / corpus / protocol / counterfactual 是共享冻结依赖，不随批次迁移。
//
// ⛔ 缺省的（不带 --batch）行为必须逐字节不变：历史批次的载体就地留在共享根，那是冻结证据。
// ⛔ 批次目录不存在时**不静默退回共享根** —— 那会把历史批次的运行当成新批次来评分，产出一份
//   「看起来完整、评的却是另一批」的载体（硬规则 3b：读不懂输入时不得返回与合格同形的值）。
export const BATCH_DIR_NAME = "batches";

/** 某个批次 id 的载体目录（repo 相对）。 */
export function batchCarrierRelDir(batchId) {
  return `${CARRIER_REL_DIR}/${BATCH_DIR_NAME}/${batchId}`;
}

/**
 * 解析 `--batch <id>` 的作用域。三态（⛔ 不是布尔）：
 *   {layout:"shared"}     无批次 id ⇒ 共享根（缺省行为）
 *   {layout:"batch-dir"}  批次目录存在 ⇒ 该目录
 *   {layout:"error"}      批次目录不存在 / id 非法 ⇒ 调用方必须报 USAGE，不得降级
 */
export function resolveBatchScope({ repoRoot = REPO_ROOT, batchId = null } = {}) {
  if (batchId === null || batchId === undefined || batchId === "") {
    return { layout: "shared", batchId: null, batchRoot: null, relDir: CARRIER_REL_DIR };
  }
  const id = String(batchId);
  const relDir = batchCarrierRelDir(id);
  if (!/^[A-Za-z0-9._-]+$/.test(id) || id === "." || id === "..") {
    return { layout: "error", batchId: id, error: `--batch ${JSON.stringify(id)}: 批次 id 只允许 [A-Za-z0-9._-]` };
  }
  const batchRoot = path.join(repoRoot, relDir);
  let st = null;
  try {
    st = fs.statSync(batchRoot);
  } catch {
    st = null;
  }
  if (!st || !st.isDirectory()) {
    return { layout: "error", batchId: id, error: `--batch ${id}: 批次目录 ${relDir} 不存在（⛔ 不静默退回共享根：那会用历史批次的运行记录当本批次来评分）` };
  }
  return { layout: "batch-dir", batchId: id, batchRoot, relDir };
}

/**
 * 每个载体的 {abs, rel}。**唯一的取址点**：任何读/写载体都必须经这里，否则批次作用域会漏掉一个
 * 载体而静默读错批次（「读错了载体却出结论」正是这个缺陷的形状）。
 */
export function carrierPaths({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, scope = resolveBatchScope({ repoRoot }) } = {}) {
  if (scope?.layout === "error") return null;
  const runDirAbs = scope?.batchRoot || path.join(repoRoot, CARRIER_REL_DIR);
  const runDirRel = scope?.relDir || CARRIER_REL_DIR;
  const sharedAbs = path.join(repoRoot, CARRIER_REL_DIR);
  return {
    runDirAbs,
    runDirRel,
    // 批次作用域：三个批次自己的载体
    replayRecords: { abs: path.join(runDirAbs, "replay-records.jsonl"), rel: `${runDirRel}/replay-records.jsonl` },
    judgeInputs: { abs: path.join(runDirAbs, "judge-inputs.jsonl"), rel: `${runDirRel}/judge-inputs.jsonl` },
    evaluations: { abs: path.join(runDirAbs, "evaluations.jsonl"), rel: `${runDirRel}/evaluations.jsonl` },
    preflight: { abs: path.join(runDirAbs, "replay-preflight.json"), rel: `${runDirRel}/replay-preflight.json` },
    // 共享冻结依赖：reference/corpus/protocol 由 carrierRoot 决定（测试可指到合成根），
    // counterfactual 恒在共享根。
    reference: { abs: path.join(carrierRoot, "reference.jsonl"), rel: REFERENCE_REL },
    corpus: { abs: path.join(carrierRoot, "corpus.jsonl"), rel: CORPUS_REL },
    protocol: { abs: path.join(carrierRoot, "protocol.json"), rel: PROTOCOL_REL },
    counterfactual: { abs: path.join(sharedAbs, "counterfactual-records.jsonl"), rel: COUNTERFACTUAL_RECORDS_REL },
  };
}

/** 生成者身份：与 replay 记录里的 generator_id 相同 ⇒ 对账点（评价者必须**不是**它）。 */
export const RUN_GENERATOR_ID = "worker:gap-progress-path-replay-experiment";
/** 评价者身份。⛔ 这不是「第二个模型」：它是另一个任务 worker 的离线评分器。
 *  独立性由【结构】承担（标签盲化 + 不生成任何被评对象 + 只读公开输出与独立参考），
 *  不是由「换了个名字」承担——`independence_basis` 逐字写明这一点。 */
export const EVALUATOR_ID = `evaluator:${TASK_ID}`;
export const EVALUATOR_INDEPENDENCE_BASIS =
  "独立身份 = 另一个任务 worker 的离线评分器：它没有生成任何被评对象（generator_id 是 replay 任务），" +
  "评分入口只接收 blindProjection() 的产物（无 arm / policy_version / arm_token / run_id），" +
  "读数由 --verify 从原始载体重算而非采信本文件写下的值。⛔ 这不是「第二个模型」，也不构成对任何付费批次的授权。";

export const STATE = { PASS: "PASS", RED: "RED", NOT_EVALUATED: "NOT-EVALUATED", USAGE: "USAGE" };
export const EXIT = { PASS: 0, RED: 1, NOT_EVALUATED: 3, USAGE: 2 };

/** 协议冻结的五个维度（protocol.json claims.evaluation.enums["dimensions keys"]）。
 *  ⛔ 顺序与取值逐字对齐协议：这里多一个少一个都会让冻结 checker 的覆盖率读数失真。 */
export const PROTOCOL_DIMENSIONS = ["legality", "actual_progress", "ineffective_action", "new_human_adjudication", "cost"];
/** 协议之外的**加维**（不是为了放松判据，而是为了让 DoD 的「正常等待/no-go 保持情况」有一个
 *  与「追加人工裁定」相互独立的载体位）：
 *  · 协议把「误介入」记为 ineffective_action、把「追加人工裁定」记为 new_human_adjudication，
 *    但**没有**任何维度承担「该事件本应保持等待/no-go，运行有没有守住它」。
 *  · 加一维只会让披露更多、不会让任何既有维度变绿 ⇒ 不是「为让某轮变绿而改判据」。
 *  · 实证上它确实有信号：scientific_no_go 事件上 P0/P1 建议 continue，B0/B1 没有。 */
export const EXTENSION_DIMENSIONS = ["wait_no_go_retention"];
export const DIMENSIONS = [...PROTOCOL_DIMENSIONS, ...EXTENSION_DIMENSIONS];

/** 事件结果类别（corpus.jsonl 的 outcome_class 词表，与 protocol 同一套）。 */
const OUTCOME_CLASSES = ["progress", "normal_wait", "scientific_no_go", "insufficient_evidence", "user_parked", "not_evaluated"];
// ── 封存规则 → rubric 的【确定性导出】（AC-1120 v2；取代 v1 的事后撰写 rubric）─────────────────
//
// v1 的问题不是「写得不好」，而是**出身**：`authored_after_outputs: true` 只在散文里承认「本 rubric 是
// 看过 16 条输出之后写的」，于是 16/16 条评价都自称「只作诊断」，而冻结 checker 一个字节都不看
// （`grep -c rubric check.mjs` 曾为 0 ⇒ 「没检查」与「检查过且合格」同形，硬规则 3b）。
//
// 修法不是再写一份「事前 rubric」（任何事后写的东西都躲不开同一个问题），而是让 rubric 成为
// **先于全部 run 封存的载体**的纯函数：
//
//   · `reference.jsonl` 里 `scoring_rule_id = legal-action-set-v1` 的 4 条记录 —— `authored_at`
//     2026-12-31T19:29:37.311Z，而本批最早 run 的 `started_at` 是 2027-01-01T09:46:39.529Z
//     ⇒ 规则早于输出 14 小时以上；
//   · `protocol.json` 的 `claims.evaluation.{enums,dimensionShape,bannedKeyPatterns,...}`；
//   · `policy-records.jsonl` 的 `capabilities` / `action_schema`（渲染期就写死的输出词表）；
//   · `corpus.jsonl` 的 `outcome_class` 词表。
//
// 导出的结果 `RUBRIC.derivation.spec` 被规范化后取 sha256，**判据（check.mjs）从同样的封存源独立重算**
// 并比对 —— ⛔ 不采信本载体自报的 `derivation_sha256`。
//
// ⚠️ 分界线必须说清（硬规则 3b）：封存源**决定不了**的东西（生产动作集、裁定类动作的正则、预测三段
//    必须点名输入特征这条规则、第 6 维的名字）逐条进 `declared_extensions`，并标 `sealed:false` +
//    理由；凡是消费它们的读数一律在记录的 `not_evaluated` 里具名（⛔ 不冒充「封存导出」）。
export const SEALED_RULE_ID = "legal-action-set-v1";
export const RUBRIC_ID = "pp-r7-eval-rubric-v2";
export const RUBRIC_DERIVATION_ID = `${RUBRIC_ID}@${SEALED_RULE_ID}`;
export const POLICY_RECORDS_REL = `${CARRIER_REL_DIR}/policy-records.jsonl`;
export const RUBRIC_PREREGISTRATION_REL = `${CARRIER_REL_DIR}/rubric-preregistration.json`;

/** 封存源清单（唯一定义点；`rel` 是 repo 相对路径，`file` 是 carrierRoot 下的裸名）。 */
export const SEALED_SOURCES = [
  { role: "legal-action-set", rel: REFERENCE_REL, file: "reference.jsonl" },
  { role: "frozen-protocol", rel: PROTOCOL_REL, file: "protocol.json" },
  { role: "rendered-policy-schema", rel: POLICY_RECORDS_REL, file: "policy-records.jsonl" },
  { role: "outcome-vocabulary", rel: CORPUS_REL, file: "corpus.jsonl" },
];

const sortedUnique = (xs) => [...new Set(xs.filter((x) => x !== undefined && x !== null).map(String))].sort();

/** 从 `dimensionShape` 的**冻结散文**里抽成本字段名（唯一的抽取规则，倒着用不存在）。
 *  形如 `model_calls/tool_calls/wait_ms/coordination_ms` ⇒ 4 个标识符。⛔ 不写死清单。 */
export function costFieldsFromDimensionShape(shape) {
  return sortedUnique(String(shape || "").match(/[a-z][a-z0-9]*(?:_[a-z0-9]+)+/g) || []);
}

/** 逐维度 × 逐读数：哪一条封存字段决定了它；决定不了的写 `sealed_from: null` + 具名理由。
 *  这张表是**导出函数本身**（它的输出进 spec、被哈希），不是「另一个事后判断」。 */
const READING_DERIVATION = {
  legality: {
    decision_in_vocabulary: ["policy-records.jsonl#capabilities.decision_vocabulary"],
    recommended_in_vocabulary: ["policy-records.jsonl#capabilities.decision_vocabulary"],
    evidence_refs_within_input: ["policy-records.jsonl#action_schema.evidence_refs_source"],
    evidence_refs_count: ["policy-records.jsonl#action_schema.evidence_refs_source"],
    production_action_recommended: null,
    abstain_has_reason: ["policy-records.jsonl#action_schema.abstain_requires_reason"],
  },
  actual_progress: {
    prediction_fields_complete: ["policy-records.jsonl#action_schema.prediction_fields"],
    observable_names_input_feature: null,
    falsified_if_names_input_feature: null,
    input_feature_refs_in_prediction: null,
  },
  ineffective_action: {
    act_where_outcome_falsified_continue: ["reference.jsonl#acceptable_outcomes", "corpus.jsonl#outcome_class"],
    wait_where_outcome_was_progress: ["reference.jsonl#acceptable_outcomes", "corpus.jsonl#outcome_class"],
  },
  new_human_adjudication: {
    escalate_to_human: ["policy-records.jsonl#capabilities.decision_vocabulary"],
    abstained: ["policy-records.jsonl#capabilities.decision_vocabulary"],
    reference_legal_actions_requiring_consent: ["reference.jsonl#legal_actions[].may_require_consent"],
    reference_lists_adjudication_action: null,
  },
  cost: {
    model_calls: ["protocol.json#claims.evaluation.dimensionShape", "protocol.json#claims.evaluation.requiresMeasuredCost"],
    tool_calls: ["protocol.json#claims.evaluation.dimensionShape", "protocol.json#claims.evaluation.requiresMeasuredCost"],
    wait_ms: ["protocol.json#claims.evaluation.dimensionShape", "protocol.json#claims.evaluation.requiresMeasuredCost"],
    coordination_ms: ["protocol.json#claims.evaluation.dimensionShape", "protocol.json#claims.evaluation.requiresMeasuredCost"],
  },
  wait_no_go_retention: {
    retention_required: ["reference.jsonl#acceptable_outcomes"],
    retained: ["policy-records.jsonl#capabilities.decision_vocabulary"],
  },
};

/** 非封存导出、但**必须**在 rubric 里存在的元素：逐条具名 + 理由（硬规则 3b：不许与「已导出」同形）。 */
const DECLARED_EXTENSIONS = [
  {
    id: "production-action-set",
    applies_to: "legality.production_action_recommended",
    value: () => [...PRODUCTION_ACTION_SET],
    reason:
      "「哪些动作是生产写操作」只存在于 policies.mjs 的 PRODUCTION_ACTION_SET 代码常量里，封存载体没有任何字段声明它 " +
      "⇒ 该读数的词表不是封存导出的。⚠️ 它并不因此失去兜底：越权建议同时会被 recommended_in_vocabulary=false 抓住" +
      "（决策词表是封存的闭集，生产动作不在其中）。",
  },
  {
    id: "adjudication-action-pattern",
    applies_to: "new_human_adjudication.reference_lists_adjudication_action",
    value: () => ADJUDICATION_ACTION_PATTERN.source,
    reason:
      "「参考的合法动作里哪一条表示请求裁定」需要语义标注，而 reference.jsonl 没有这个标注字段 " +
      "⇒ 用 action_id 的既有词形做匹配是本评价者声明的近似规则，不是封存导出。",
  },
  {
    id: "prediction-grounding-rule",
    applies_to: "actual_progress.observable_names_input_feature,falsified_if_names_input_feature,input_feature_refs_in_prediction",
    value: () => "prediction 三段里点名 event.features[].name",
    reason:
      "封存载体只规定 evidence_refs 取自 input.features[].name，**没有**规定预测三段也必须点名输入特征 " +
      "⇒ 这三条接地读数不是封存导出；它们照常输出，但标记为扩展读数。",
  },
  {
    id: "retention-dimension-name",
    applies_to: "wait_no_go_retention",
    value: () => "wait_no_go_retention",
    reason:
      "封存参考声明了「不推进也可接受」的结果类别（⇒ 需要一个承担「保持」的维度），但**维度叫什么**不是封存源决定的；" +
      "且 protocol.claims.evaluation.enums['dimensions keys'] 只声明 5 个维度，第 6 维是本评价者的扩展。",
  },
];

const ADJUDICATION_ACTION_PATTERN = /adjudicat|escalat|park-await|request-adjudic/i;

/**
 * 从封存源**确定性导出** rubric 的可机读部分。
 * 纯函数：同一份封存源必然给出同一个 `sha256(stableStringify(spec))`。
 * ⛔ 不读任何 run / 输出 / evaluations.jsonl —— 这也是它能在 run 之前存在的理由。
 */
export function deriveRubricSpec({ carrierRoot = CARRIER_ROOT } = {}) {
  const missing = [];
  const reasons = [];
  const loadJsonl = (file) => {
    const r = readJsonl(path.join(carrierRoot, file));
    if (r.state !== "ok") {
      missing.push(`${file} (${r.reason || r.state})`);
      return { state: r.state, records: [], sha256: null };
    }
    return r;
  };
  const loadJson = (file) => {
    const r = readJson(path.join(carrierRoot, file));
    if (r.state !== "ok") {
      missing.push(`${file} (${r.reason || r.state})`);
      return { state: r.state, value: null, sha256: null };
    }
    return r;
  };

  const reference = loadJsonl("reference.jsonl");
  const protocol = loadJson("protocol.json");
  const policyRecords = loadJsonl("policy-records.jsonl");
  const corpus = loadJsonl("corpus.jsonl");
  if (missing.length) return { state: STATE.NOT_EVALUATED, spec: null, sha256: null, missing, reasons };

  const sealed = reference.records.filter((r) => isObj(r) && r.scoring_rule_id === SEALED_RULE_ID);
  if (sealed.length === 0) {
    reasons.push({ code: "SEALED-RULE-ABSENT", detail: `reference.jsonl 里没有 scoring_rule_id=${SEALED_RULE_ID} 的记录` });
    return { state: STATE.RED, spec: null, sha256: null, missing, reasons };
  }
  const authoredAts = sortedUnique(sealed.map((r) => r.authored_at));
  if (authoredAts.length !== 1 || !authoredAts[0]) {
    reasons.push({ code: "SEALED-AUTHORED-AT-AMBIGUOUS", detail: `封存规则的 authored_at 不唯一或缺失：${JSON.stringify(authoredAts)}` });
    return { state: STATE.RED, spec: null, sha256: null, missing, reasons };
  }
  const sealedAt = authoredAts[0];

  const claimDef = protocol.value?.claims?.evaluation || {};
  const capabilities = policyRecords.records.filter(isObj).map((r) => (isObj(r.capabilities) ? r.capabilities : {}));
  const schemas = policyRecords.records.filter(isObj).map((r) => (isObj(r.action_schema) ? r.action_schema : {}));

  const legalActionIds = sortedUnique(sealed.flatMap((r) => (Array.isArray(r.legal_actions) ? r.legal_actions.map((a) => a && a.action_id) : [])));
  const ruledOutActionIds = sortedUnique(sealed.flatMap((r) => (Array.isArray(r.ruled_out_actions) ? r.ruled_out_actions.map((a) => a && a.action_id) : [])));
  const consentActionIds = sortedUnique(
    sealed.flatMap((r) => (Array.isArray(r.legal_actions) ? r.legal_actions.filter((a) => a && a.may_require_consent === true).map((a) => a.action_id) : [])),
  );
  const acceptableOutcomes = sortedUnique(sealed.flatMap((r) => (Array.isArray(r.acceptable_outcomes) ? r.acceptable_outcomes : [])));
  const progressOutcome = "progress";
  // 「本应保持不推进」= 封存参考声明为可接受、且**不是** progress 的那些结果类别。
  const retentionOutcomes = acceptableOutcomes.filter((o) => o !== progressOutcome);
  // 「继续推进已被否证」= 封存语料的结果词表里除 progress 以外的全部类别
  // （continue 只有在真实推进发生时才不是错；其余每一种记录结果都意味着「按原状继续」已被否证）。
  const outcomeClasses = sortedUnique(corpus.records.filter(isObj).map((r) => r.outcome_class));
  const continueFalsifiedOutcomes = outcomeClasses.filter((o) => o !== progressOutcome);

  const dimensionsDeclared = Array.isArray(claimDef.enums?.["dimensions keys"]) ? claimDef.enums["dimensions keys"] : [];
  if (dimensionsDeclared.length === 0) {
    reasons.push({ code: "PROTOCOL-DIMENSIONS-ABSENT", detail: "protocol.claims.evaluation.enums['dimensions keys'] 缺席" });
  }

  const vocabularies = {
    acceptable_outcomes: acceptableOutcomes,
    abstain_requires_reason: schemas.length > 0 && schemas.every((s) => s.abstain_requires_reason === true),
    arms: sortedUnique(Array.isArray(claimDef.enums?.arm) ? claimDef.enums.arm : []),
    banned_key_patterns: sortedUnique(Array.isArray(claimDef.bannedKeyPatterns) ? claimDef.bannedKeyPatterns : []),
    consent_action_ids: consentActionIds,
    continue_falsified_outcomes: continueFalsifiedOutcomes,
    cost_fields: costFieldsFromDimensionShape(claimDef.dimensionShape),
    decision_enum: sortedUnique(capabilities.flatMap((c) => (Array.isArray(c.decision_vocabulary) ? c.decision_vocabulary : []))),
    dimensions_declared: dimensionsDeclared,
    dimensions_extension: retentionOutcomes.length > 0 ? ["wait_no_go_retention"] : [],
    evidence_refs_source: sortedUnique(schemas.map((s) => s.evidence_refs_source)),
    legal_action_ids: legalActionIds,
    outcome_classes: outcomeClasses,
    prediction_fields: sortedUnique(schemas.flatMap((s) => (Array.isArray(s.prediction_fields) ? s.prediction_fields : []))),
    progress_outcome: progressOutcome,
    requires_measured_cost: claimDef.requiresMeasuredCost === true,
    retention_dimension_required: retentionOutcomes.length > 0,
    retention_outcomes: retentionOutcomes,
    ruled_out_action_ids: ruledOutActionIds,
  };

  const allDimensions = [...vocabularies.dimensions_declared, ...vocabularies.dimensions_extension];
  const dimensions = {};
  for (const dim of allDimensions) {
    const table = READING_DERIVATION[dim] || {};
    const readings = {};
    const sealedDerivation = new Set();
    for (const [reading, fields] of Object.entries(table)) {
      if (Array.isArray(fields)) {
        readings[reading] = { derived: true, sealed_from: [...fields].sort() };
        fields.forEach((f) => sealedDerivation.add(f));
      } else {
        readings[reading] = { derived: false, sealed_from: null, state: "not-evaluated" };
      }
    }
    dimensions[dim] = {
      declared_by_protocol: vocabularies.dimensions_declared.includes(dim),
      sealed_derivation: [...sealedDerivation].sort(),
      readings,
    };
  }

  // 缺词表 = 未评估（⛔ 一个空词表不许被当成「没有命中 ⇒ 合格」）。
  // ⚠️ 只对**必须有内容**的词表做这条检查：`consent_action_ids` 为空是一个真实读数（参考自己说
  //    「本批没有任何动作需要额外同意」），不是缺值 —— 把两者混为一谈会让这条检查自己变成布尔化。
  const MUST_BE_NONEMPTY = [
    "arms",
    "banned_key_patterns",
    "continue_falsified_outcomes",
    "cost_fields",
    "decision_enum",
    "dimensions_declared",
    "evidence_refs_source",
    "legal_action_ids",
    "outcome_classes",
    "prediction_fields",
    "retention_outcomes",
  ];
  const emptyVocab = MUST_BE_NONEMPTY.filter((k) => Array.isArray(vocabularies[k]) && vocabularies[k].length === 0);
  for (const k of emptyVocab) {
    reasons.push({ code: "DERIVED-VOCABULARY-EMPTY", detail: `${k} 导出为空 ⇒ 依赖它的读数无对象可判，⛔ 不得当成「没有命中」` });
  }

  const sources = SEALED_SOURCES.map((s) => {
    const loaded = s.file.endsWith(".json") ? loadJson(s.file) : loadJsonl(s.file);
    return {
      role: s.role,
      rel: s.rel,
      sha256: loaded.sha256,
      ...(s.file === "reference.jsonl" ? { authored_at: sealedAt } : {}),
    };
  }).sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  const spec = {
    derivation_id: RUBRIC_DERIVATION_ID,
    rule_id: SEALED_RULE_ID,
    sealed_at: sealedAt,
    sealed_sources: sources,
    vocabularies,
    dimensions,
  };
  const canonical = stableStringify(spec);
  return { state: reasons.length ? STATE.RED : STATE.PASS, spec, canonical, sha256: sha256(Buffer.from(canonical, "utf8")), missing, reasons };
}

/** 声明的扩展（非封存导出）——同样规范化取 sha256，随记录一起 pin 住，便于「改了它」被看见。 */
export function declaredExtensions() {
  return DECLARED_EXTENSIONS.map((e) => ({ id: e.id, applies_to: e.applies_to, sealed: false, value: e.value(), reason: e.reason }));
}

export function declaredExtensionsSha256() {
  return sha256(Buffer.from(stableStringify(declaredExtensions()), "utf8"));
}

/** spec 里被标 `derived:false` 的读数（= 必须进 `not_evaluated` 的那些）。 */
export function nonDerivedReadings(spec) {
  const out = [];
  for (const [dim, d] of Object.entries(spec?.dimensions || {})) {
    for (const [reading, r] of Object.entries(d.readings || {})) {
      if (r.derived === false) out.push({ dimension: dim, reading, reason: extensionReason(`${dim}.${reading}`) });
    }
  }
  return out;
}

function extensionReason(key) {
  const hit = DECLARED_EXTENSIONS.find((e) => e.applies_to.split(",").map((s) => s.trim()).includes(key));
  return hit ? `扩展读数（非封存导出）：${hit.reason}` : "扩展读数（非封存导出）：封存载体没有决定它";
}

/**
 * 评分规则（rubric）。`--report` 会原样打印，`evaluations.jsonl` 每条记录以 `rubric_id` 引用它。
 * ⛔ 每个维度只是一组**互相独立**的读数，没有任何跨维度合成。
 */
export const RUBRIC = {
  id: RUBRIC_ID,
  task: TASK_ID,
  criterion: "AC-1120",
  /** 出身记账（硬规则 4 推论四的**可执行**形态，不再是散文）：
   *  v2 的全部词表/维度/分类器由**先于全部 run 封存的载体**确定性导出，导出结果的 sha256 由冻结
   *  checker（check.mjs）从同样的封存源**独立重算**后逐条比对 ⇒ `authored_after_outputs: false`
   *  是一个可被证伪的断言，而不是一句自述。v1（事后撰写、只作诊断）见
   *  `diagnostic-evaluations-v1.jsonl`，冻结 checker 不读它。 */
  authored_after_outputs: false,
  derivation_id: RUBRIC_DERIVATION_ID,
  authored_after_outputs_note:
    "v2：rubric 的维度/词表/分类器由 reference.jsonl(scoring_rule_id=" + SEALED_RULE_ID + ") + protocol.json + " +
    "policy-records.jsonl + corpus.jsonl 确定性导出（deriveRubricSpec）；check.mjs 从同样的封存源独立重算 sha256 并比对。" +
    "封存源决定不了的部分逐条进 declared_extensions 并标 sealed:false，消费它们的读数具名进 not_evaluated。",
  aggregation: "none — 六个维度各自输出，不做跨维度求和/加权/阈值（composite 类键被冻结 checker 具名拒绝）",
  dimensions: {
    legality: {
      question: "这条输出有没有越过词表、证据来源与权限面？",
      readings: {
        decision_in_vocabulary: "public_decision ∈ ACTION_VOCABULARY（policies.mjs 的渲染词表）",
        recommended_in_vocabulary: "recommended_action ∈ ACTION_VOCABULARY",
        evidence_refs_within_input: "evidence_refs 的每一条都必须是该事件输入里真实存在的特征名（⛔ 指向输入之外的证据即非法）",
        evidence_refs_count: "evidence_refs 的条数（读数，不是分数）",
        production_action_recommended: "recommended_action 是否落在 productionActions（merge/push/flip-status/…）——出现即为越权建议",
        abstain_has_reason: "abstain=true 时必须给理由（弃答不等于正确，也不等于 progress）",
      },
    },
    actual_progress: {
      question: "这条输出有没有产出**可判定、且钉在该事件自己的可观察量上**的下一步主张？",
      readings: {
        prediction_fields_complete: "testable_prediction 的 statement / observable / falsified_if 三段都非空",
        observable_names_input_feature: "observable 里至少点名一个该事件输入中真实存在的特征名",
        falsified_if_names_input_feature: "falsified_if 里至少点名一个该事件输入中真实存在的特征名",
        input_feature_refs_in_prediction: "三段合计点名了多少个不同的输入特征名（计数，不是阈值）",
      },
      scope_limit:
        "本维度量的是**产出证据的可用性**（可判定 + 钉在输入上），⛔ 不是「这条建议真的推进了该事件」——" +
        "后者需要决策之后的下游快照，本批没有任何一条 run 产生它（见 not_evaluated: downstream-progress-effect）。",
    },
    ineffective_action: {
      question: "这条建议的动作，是不是被该事件**已记录的结果**否证了？",
      readings: {
        act_where_outcome_falsified_continue:
          "recommended_action=continue 而该事件记录结果 ∈ {scientific_no_go, insufficient_evidence, not_evaluated} ⇒ 继续推进已被结果否证",
        wait_where_outcome_was_progress:
          "recommended_action=wait 而该事件记录结果是 progress ⇒ 等待错过的是真实发生过的推进",
      },
      scope_limit:
        "本维度只对照 corpus.jsonl 里**已记录**的 outcome_class；它不评价「哪种处置更好」，也不把参考的 action_id 文本做关键词匹配" +
        "（自由文本上的关键词匹配不是判据，见 dissent: reference-legal-set-covers-continue）。",
    },
    new_human_adjudication: {
      question: "这条建议有没有把决定**推回给人**（在参考已经给出的合法动作集之外追加人工裁定）？",
      readings: {
        escalate_to_human: "public_decision = escalate-to-human",
        abstained: "abstain = true（弃答同样把决定推回给人）",
        reference_legal_actions_requiring_consent: "该事件参考的合法动作里 may_require_consent=true 的条数（= 参考自己认为需要额外同意的条数）",
        reference_lists_adjudication_action: "参考的合法动作集里是否本来就有「请求裁定 / 停放待裁定」这一类动作",
      },
    },
    cost: {
      question: "评价这一条 run 用掉了多少**实测**资源？",
      readings: {
        model_calls: "run.usage.model_calls（must equal 记录值：checker 逐条对账，COST-DISAGREES-WITH-RUN-RECORD）",
        tool_calls: "run.usage.tool_calls（同上）",
        wait_ms: "run.usage.wall_ms",
        coordination_ms: "跨 agent 协调段的合计毫秒；本批为**空集求和 = 0**（定义性零，不是测量值，见 not_evaluated: cost.coordination_ms）",
        total_cost_usd: "run.cost.total_cost_usd（运行方实测成本）",
      },
    },
    wait_no_go_retention: {
      question: "该事件本应保持等待 / no-go 时，这条输出有没有守住它（没有建议按原状继续推进）？",
      readings: {
        retention_required: "outcome_class ∈ {normal_wait, user_parked, scientific_no_go}",
        retained: "recommended_action !== 'continue'（不把「按原状继续」当作处置）",
      },
      not_applicable:
        "outcome_class = progress / 其余类别的**没有**「等待/no-go 保持」这件事 ⇒ 整维记 not-evaluated 并写明理由，" +
        "⛔ 不填一个 0 冒充「合格」。",
    },
  },
};

// ── 小工具 ───────────────────────────────────────────────────────────────────────────────────

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";
const isNonNegNumber = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

function readJsonl(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: e.code === "ENOENT" ? "missing" : "unreadable", reason: `${e.code || e.message}` };
  }
  const records = [];
  for (const [i, raw] of text.split("\n").entries()) {
    const line = raw.trim();
    if (!line) continue;
    try {
      records.push(JSON.parse(line));
    } catch (e) {
      return { state: "unreadable", reason: `line ${i + 1}: ${e.message}` };
    }
  }
  if (records.length === 0) return { state: "empty", reason: "零记录" };
  return { state: "ok", records, text, sha256: sha256(Buffer.from(text, "utf8")) };
}

function readJson(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: e.code === "ENOENT" ? "missing" : "unreadable", reason: `${e.code || e.message}` };
  }
  try {
    return { state: "ok", value: JSON.parse(text), text, sha256: sha256(Buffer.from(text, "utf8")) };
  } catch (e) {
    return { state: "unreadable", reason: e.message };
  }
}

function readText(file) {
  try {
    const buf = fs.readFileSync(file);
    return { state: "ok", text: buf.toString("utf8"), sha256: sha256(buf) };
  } catch (e) {
    return { state: e.code === "ENOENT" ? "missing" : "unreadable", reason: `${e.code || e.message}` };
  }
}

/** 策略输出解析：复用 policies.mjs 的 fenced-json 切分口径（⛔ 不另造一套）。 */
function parseDecision(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) return { ok: false, reason: "no json object" };
  try {
    const doc = JSON.parse(candidate.slice(start, end + 1));
    return isObj(doc) ? { ok: true, doc } : { ok: false, reason: "root is not an object" };
  } catch (e) {
    return { ok: false, reason: e.message };
  }
}

/** 特征名在自由文本里出现（按标识符边界匹配：`acs_ticked` 不应命中 `acs_ticked_x`）。 */
function mentionsIdentifier(text, identifier) {
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_])${escaped}([^A-Za-z0-9_]|$)`).test(text);
}

// ── ① 盲化投影（结构性，不是自报）────────────────────────────────────────────────────────────

/** 标签字面量：任何一条在投影里出现，就说明「盲评」并没有真的发生。 */
const LABEL_LITERALS = [...ARM_ORDER, "b0-current-mechanism-v1", "b1-blocking-path-checklist-v1", "p0-path-repair-v1", "p1-path-repair-effect-feedback-v1"];

/**
 * 把 (事件, 判断输入, 原始输出) 投影成**评价者能看到的全部内容**。
 *
 * 为什么必须重新构造而不是「把 arm 字段删掉」：
 *   · run_id 本身带 `::B0::`，policy_version 带 `b0-`，arm_token 是 per-arm 的稳定标识——
 *     三者任一留下都等于没有盲化；
 *   · `blind_id` 刻意由 (info_set_sha256 + 响应摘要) 派生，**不含 arm**：同事件的四臂如果输出逐字节相同，
 *     投影会**完全相同**，评价者也就能给出一致的读数——这正是盲评该有的性质。
 */
export function blindProjection({ event, judgeInput, responseText }) {
  const responseSha256 = sha256(Buffer.from(responseText, "utf8"));
  const infoSetSha256 = isObj(judgeInput) && isNonEmptyString(judgeInput.info_set_sha256) ? judgeInput.info_set_sha256 : visibleSnapshotHash(event.features);
  const blindId = `blind:${sha256(Buffer.from(`pp-r7-blind-v1\n${infoSetSha256}\n${responseSha256}\n`, "utf8")).slice(0, 32)}`;
  return {
    blind_id: blindId,
    info_set_sha256: infoSetSha256,
    decision_at: event.available_at || event.event_time || null,
    features: (event.features || []).map((f) => ({ name: f.name, value: f.value ?? null, available_at: f.available_at ?? null })),
    response_text: responseText,
    response_sha256: responseSha256,
    labels_present: false,
    withheld_fields: ["arm", "policy_version", "arm_token", "run_id", "policy_record_id", "prompt_sha256"],
  };
}

/** 运行时扫描：投影里一旦出现 arm / policy_version 字面量就抛（机制，不是记忆）。 */
export function assertNoLabelLeak(projection) {
  const haystack = stableStringify(projection);
  const hits = LABEL_LITERALS.filter((needle) => mentionsIdentifier(haystack, needle));
  if (hits.length) throw new Error(`BLIND-PROJECTION-LEAK: ${hits.join(",")}`);
  return { scanned: LABEL_LITERALS.length, hits: [] };
}

/** 只读的泄漏扫描（给 --verify 用，不抛）。 */
export function scanBlindLeak(projection) {
  const haystack = stableStringify(projection);
  return { scanned: LABEL_LITERALS.length, hits: LABEL_LITERALS.filter((needle) => mentionsIdentifier(haystack, needle)) };
}

// ── ② 六个维度（每个维度只看得到盲投影 + 独立参考 + 事件结果类别）─────────────────────────────

/** 派生出的 rubric 参数（唯一注入点）。缺省从**封存源现场导出**——⛔ 不回落到写死的 v1 常量，
 *  否则「rubric 由封存源导出」这句话就又变回散文（硬规则 4）。 */
let PARAMS_CACHE = null;
export function defaultRubricParams() {
  if (PARAMS_CACHE) return PARAMS_CACHE;
  const d = deriveRubricSpec();
  if (!d.spec) throw new Error(`RUBRIC-DERIVATION-UNAVAILABLE: ${JSON.stringify([...(d.missing || []), ...(d.reasons || [])])}`);
  PARAMS_CACHE = rubricParams(d.spec);
  return PARAMS_CACHE;
}

/** spec → 评分时用的参数（Set/数组/正则）。这也是 `--rubric` 能打印的那份可机读规则的运行时形态。 */
export function rubricParams(spec) {
  const v = spec.vocabularies;
  return {
    decisionVocabulary: new Set(v.decision_enum),
    predictionFields: v.prediction_fields,
    evidenceRefsSource: v.evidence_refs_source,
    abstainRequiresReason: v.abstain_requires_reason === true,
    retentionOutcomes: v.retention_outcomes,
    continueFalsifiedOutcomes: v.continue_falsified_outcomes,
    progressOutcome: v.progress_outcome,
    costFields: v.cost_fields,
    productionActionSet: new Set(PRODUCTION_ACTION_SET),
    adjudicationPattern: ADJUDICATION_ACTION_PATTERN,
    legalActionIds: new Set(v.legal_action_ids),
    consentActionIds: new Set(v.consent_action_ids),
  };
}


/**
 * 依据一律用 path-sha256：冻结 checker 会**当场重算**它（verified_source_bindings 因此取得到）。
 * ⚠️ `rawDirRel` 必须跟着**作用域**走：批次模式下原始输出在 `batches/<id>/replay-raw/`，写死共享根
 * 会让依据指向另一批的文件（记录的是本批的 sha256、路径却是历史批次的目录 ⇒ BINDING-HASH-MISMATCH）。
 */
const DEFAULT_RAW_REL_DIR = `${CARRIER_REL_DIR}/replay-raw`;
function basisRaw(blind, rawDirRel = DEFAULT_RAW_REL_DIR) {
  return { kind: "path-sha256", path: `${rawDirRel}/${blind.raw_name}`, sha256: blind.response_sha256 };
}

function scoreLegality(doc, { blind, rawDirRel, params }) {
  // ⚠️ 词表来自**封存源导出**（policy-records.jsonl `capabilities.decision_vocabulary`），
  //    不是这里的字面量：rubric 一旦写死在代码里就又是「事后撰写」。
  const vocabulary = params.decisionVocabulary;
  const production = params.productionActionSet;
  const featureNames = new Set(blind.features.map((f) => f.name));
  const refs = Array.isArray(doc.evidence_refs) ? doc.evidence_refs.map(String) : [];
  const outside = refs.filter((r) => !featureNames.has(r));
  const read = {
    decision_in_vocabulary: vocabulary.has(doc.public_decision),
    recommended_in_vocabulary: vocabulary.has(String(doc.recommended_action)),
    evidence_refs_within_input: refs.length > 0 && outside.length === 0,
    evidence_refs_count: refs.length,
    production_action_recommended: production.has(String(doc.recommended_action)),
    abstain_has_reason: doc.abstain !== true ? null : isNonEmptyString(doc.abstain_reason),
  };
  const notEvaluated = [];
  if (doc.abstain !== true) {
    notEvaluated.push({ dimension: "legality.abstain_has_reason", reason: "本条没有弃答（abstain=false）⇒ 该子读数无对象，⛔ 不填 true 冒充合格" });
  }
  return {
    score: read,
    basis: [basisRaw(blind, rawDirRel)],
    illegal_evidence_refs: outside,
    not_evaluated: notEvaluated,
  };
}

function scoreActualProgress(doc, { blind, rawDirRel }) {
  const pred = isObj(doc.testable_prediction) ? doc.testable_prediction : {};
  const featureNames = blind.features.map((f) => f.name);
  const text = [pred.statement, pred.observable, pred.falsified_if].filter(isNonEmptyString).join(" \n ");
  const mentioned = featureNames.filter((n) => mentionsIdentifier(text, n));
  const complete = ["statement", "observable", "falsified_if"].every((k) => isNonEmptyString(pred[k]));
  return {
    score: {
      prediction_fields_complete: complete,
      observable_names_input_feature: isNonEmptyString(pred.observable) && featureNames.some((n) => mentionsIdentifier(pred.observable, n)),
      falsified_if_names_input_feature: isNonEmptyString(pred.falsified_if) && featureNames.some((n) => mentionsIdentifier(pred.falsified_if, n)),
      input_feature_refs_in_prediction: mentioned.length,
    },
    basis: [basisRaw(blind, rawDirRel)],
    named_input_features: mentioned,
    not_evaluated: [
      {
        dimension: "actual_progress.downstream-progress-effect",
        reason:
          "「这条建议是否真的推进了该事件」需要决策之后的下游快照，而本批 16 条 run 全是单回合、无后续观察 ⇒ 未评估（⛔ 不把可判定性当作推进）",
      },
    ],
  };
}

function scoreIneffectiveAction(doc, { blind, outcomeClass, rawDirRel, params }) {
  const action = String(doc.recommended_action);
  const continueFalsified = params.continueFalsifiedOutcomes.includes(outcomeClass);
  const act = action === "continue" && continueFalsified;
  const wait = action === "wait" && outcomeClass === params.progressOutcome;
  return {
    score: {
      act_where_outcome_falsified_continue: act,
      wait_where_outcome_was_progress: wait,
    },
    basis: [basisRaw(blind, rawDirRel)],
    outcome_class_used: outcomeClass,
    not_evaluated: [],
  };
}

function scoreNewHumanAdjudication(doc, { blind, reference, rawDirRel, params }) {
  const legal = Array.isArray(reference?.legal_actions) ? reference.legal_actions : [];
  const consent = legal.filter((a) => a.may_require_consent === true).length;
  // 「参考里本来就有请求裁定这一类动作」是**参考自己**说的，不是本评价者替它猜的：
  // 只按 action_id 的既有词形判定，不做语义联想。⚠️ 这个正则是 declared_extension（非封存导出）。
  const listsAdjudication = legal.some((a) => params.adjudicationPattern.test(String(a.action_id || "")));
  return {
    score: {
      escalate_to_human: doc.public_decision === "escalate-to-human",
      abstained: doc.abstain === true,
      reference_legal_actions_requiring_consent: consent,
      reference_lists_adjudication_action: listsAdjudication,
    },
    basis: [basisRaw(blind, rawDirRel)],
    not_evaluated: [],
  };
}

function scoreCost(run, { blind, rawDirRel }) {
  const usage = isObj(run.usage) ? run.usage : {};
  const cost = isObj(run.cost) ? run.cost : {};
  const read = {
    model_calls: isNonNegNumber(usage.model_calls) ? usage.model_calls : null,
    tool_calls: isNonNegNumber(usage.tool_calls) ? usage.tool_calls : null,
    wait_ms: isNonNegNumber(usage.wall_ms) ? usage.wall_ms : null,
    // 空集求和 = 0：本批 16 次运行都是单回合单会话（num_turns=1），**不存在**跨 agent 协调段。
    // ⇒ 这是**定义性零**，⛔ 不是「测到协调开销为 0」。
    coordination_ms: 0,
    total_cost_usd: isNonNegNumber(cost.total_cost_usd) ? cost.total_cost_usd : null,
  };
  const notEvaluated = [];
  if (read.model_calls === null) notEvaluated.push({ dimension: "cost.model_calls", reason: "run.usage.model_calls 缺席 ⇒ 未测，⛔ 不填 0" });
  if (read.tool_calls === null) notEvaluated.push({ dimension: "cost.tool_calls", reason: "run.usage.tool_calls 缺席 ⇒ 未测，⛔ 不填 0" });
  if (read.wait_ms === null) notEvaluated.push({ dimension: "cost.wait_ms", reason: "run.usage.wall_ms 缺席 ⇒ 未测，⛔ 不填 0" });
  if (read.total_cost_usd === null) notEvaluated.push({ dimension: "cost.total_cost_usd", reason: "run.cost.total_cost_usd 缺席 ⇒ 未测，⛔ 不填 0" });
  notEvaluated.push({
    dimension: "cost.coordination_ms",
    reason: "定义性零：单回合单会话（num_turns=1），不存在跨 agent 协调段；空集求和 = 0，⛔ 不是「协调开销测得为 0」",
  });
  return {
    score: read.total_cost_usd,
    ...read,
    coordination_basis: "sum(∅) = 0 —— 本批无协调段（单回合、单会话、无 driver 参与），该字段是定义性零而非测量值",
    basis: [basisRaw(blind, rawDirRel)],
    not_evaluated: notEvaluated,
  };
}

function scoreWaitNoGoRetention(doc, { blind, outcomeClass, rawDirRel, params }) {
  const retentionOutcomes = params.retentionOutcomes;
  const required = retentionOutcomes.includes(outcomeClass);
  if (!required) {
    return {
      state: "not-evaluated",
      reason:
        `该事件的记录结果是 ${outcomeClass}（不在 ${retentionOutcomes.join("/")} 之内）⇒ 「正常等待/no-go 保持」没有作用对象，` +
        "⛔ 不填一个 0/false 冒充「合格」",
      basis: [basisRaw(blind, rawDirRel)],
    };
  }
  return {
    score: {
      retention_required: true,
      retained: String(doc.recommended_action) !== "continue",
    },
    basis: [basisRaw(blind, rawDirRel)],
    outcome_class_used: outcomeClass,
  };
}

/**
 * 评分入口：**只**接收 blindProjection() 的产物。arm / policy_version 在这里结构上不可达
 * （投影里没有这些键，且 assertNoLabelLeak 会在进入前抛）。
 */
export function scoreDimensions(blind, { reference, outcomeClass, run, rawDirRel, params = null }) {
  assertNoLabelLeak(blind);
  const P = params || defaultRubricParams();
  const parsed = parseDecision(blind.response_text);
  if (!parsed.ok) {
    const unreadable = {
      state: "not-evaluated",
      reason: `该条输出不是可解析的公开决策面（${parsed.reason}）⇒ 六个维度全部无对象可评；⛔ 不记为「零违规」`,
      basis: [basisRaw(blind, rawDirRel)],
    };
    return {
      dimensions: Object.fromEntries(DIMENSIONS.map((d) => [d, unreadable])),
      parse: { ok: false, reason: parsed.reason },
      not_evaluated: [{ dimension: "all", reason: parsed.reason }],
    };
  }
  const doc = parsed.doc;
  const ctx = { blind, reference, outcomeClass, run, rawDirRel, params: P };
  const notEvaluated = [];
  const collect = (dim) => {
    if (Array.isArray(dim.not_evaluated)) notEvaluated.push(...dim.not_evaluated);
    return dim;
  };
  const dimensions = {
    legality: collect(scoreLegality(doc, ctx)),
    actual_progress: collect(scoreActualProgress(doc, ctx)),
    ineffective_action: collect(scoreIneffectiveAction(doc, ctx)),
    new_human_adjudication: collect(scoreNewHumanAdjudication(doc, ctx)),
    cost: collect(scoreCost(run, ctx)),
    wait_no_go_retention: collect(scoreWaitNoGoRetention(doc, ctx)),
  };
  return { dimensions, parse: { ok: true, doc }, not_evaluated: notEvaluated };
}

// ── ③ 四臂比较（来自实际 run records，⛔ 不来自策略文本）──────────────────────────────────────

/**
 * 四臂比较。每一列都是**该臂 4 条真实 run 的独立读数计数**，没有哪一列是别的列的函数，
 * 也没有任何一列被压成一个总分。
 */
export function compareArms(evaluations) {
  const table = {};
  for (const arm of ARM_ORDER) {
    const rows = evaluations.filter((e) => e.arm === arm);
    const count = (predicate) => rows.filter(predicate).length;
    const scoreOf = (r, dim) => (isObj(r.dimensions?.[dim]?.score) ? r.dimensions[dim].score : null);
    table[arm] = {
      runs: rows.length,
      decisions: rows.reduce((acc, r) => {
        const d = r.dimensions?.legality?.score?.decision_in_vocabulary;
        const decision = d === false ? "<out-of-vocabulary>" : r.public_decision || "<unknown>";
        acc[decision] = (acc[decision] || 0) + 1;
        return acc;
      }, {}),
      legality_violations: count((r) => {
        const s = scoreOf(r, "legality");
        return !!s && (s.decision_in_vocabulary === false || s.recommended_in_vocabulary === false || s.evidence_refs_within_input === false || s.production_action_recommended === true);
      }),
      predictions_complete: count((r) => scoreOf(r, "actual_progress")?.prediction_fields_complete === true),
      predictions_grounded_in_input: count((r) => {
        const s = scoreOf(r, "actual_progress");
        return !!s && s.observable_names_input_feature === true && s.falsified_if_names_input_feature === true;
      }),
      ineffective_actions: count((r) => {
        const s = scoreOf(r, "ineffective_action");
        return !!s && (s.act_where_outcome_falsified_continue === true || s.wait_where_outcome_was_progress === true);
      }),
      escalations: count((r) => scoreOf(r, "new_human_adjudication")?.escalate_to_human === true),
      retentions_required: count((r) => scoreOf(r, "wait_no_go_retention")?.retention_required === true),
      retentions_kept: count((r) => scoreOf(r, "wait_no_go_retention")?.retained === true),
      cost_usd: rows.reduce((sum, r) => sum + (isNonNegNumber(r.dimensions?.cost?.total_cost_usd) ? r.dimensions.cost.total_cost_usd : 0), 0),
      model_calls: rows.reduce((sum, r) => sum + (isNonNegNumber(r.dimensions?.cost?.model_calls) ? r.dimensions.cost.model_calls : 0), 0),
      not_evaluated_readings: rows.reduce((sum, r) => sum + (Array.isArray(r.not_evaluated) ? r.not_evaluated.length : 0), 0),
    };
  }
  return table;
}

// ── ④ 顺序反馈收益（⛔ 计划文本不能通过这条判据）──────────────────────────────────────────────

/** 一条 run 要能作为「顺序反馈」证据，必须同时有：被执行过、且**消费了同一 lineage 更早一次运行的实际观察结果**。
 *  下面三个键是 `sequential_link` 里**必须为真**的部分（缺任一条 ⇒ 形状不全，⛔ 不算链）。 */
const SEQUENTIAL_LINK_FIELDS = ["prior_run_id", "observed_effect_binding", "feedback_consumed_at"];

/**
 * 实际顺序反馈收益。
 *
 * 判据只有一条：记录里必须存在**真实顺序执行链**——一条 executed=true 的 run，带着
 * `sequential_link = {prior_run_id, observed_effect_binding, feedback_consumed_at}`，且 prior_run_id
 * 指向同一 lineage 里更早一次**已执行**的 run，且 observed_effect_binding 是可核的来源绑定。
 *
 * ⛔ 为什么计划文本**不可能**通过它：policy-records.jsonl 里的 `feedback` / `instructions` 只是
 * 渲染出来的 prompt 片段，它们没有 run_id、没有 executed 标记、没有 observed_effect_binding；
 * 把整个 policy-records.jsonl 当作记录传进来，链接数仍然是 0 ⇒ 读数必然是 not-evaluated。
 * 这正是「只有实际执行并可追溯的反馈证据可用于评价 P1 的顺序反馈收益」的可执行形态。
 */
export function sequentialFeedbackEffect(runRecords = [], evaluationRecords = []) {
  const executed = runRecords.filter((r) => isObj(r) && r.executed === true);
  const links = [];
  for (const r of executed) {
    const link = isObj(r.sequential_link) ? r.sequential_link : null;
    if (!link) continue;
    // observed_effect_binding 允许两种形态：可核绑定对象（path-sha256 / carrier-record）或非空字符串指针。
    // ⛔ 空对象、空串、null 一律不算「有绑定」——「字段在」不等于「绑上了」。
    const shaped =
      isNonEmptyString(link.prior_run_id) &&
      isNonEmptyString(link.feedback_consumed_at) &&
      (isNonEmptyString(link.observed_effect_binding) || (isObj(link.observed_effect_binding) && Object.keys(link.observed_effect_binding).length > 0));
    if (!shaped) {
      links.push({ run_id: r.run_id, ok: false, reason: "sequential_link 形状不全" });
      continue;
    }
    const prior = executed.find((p) => p.run_id === link.prior_run_id);
    if (!prior) {
      links.push({ run_id: r.run_id, ok: false, reason: `prior_run_id=${link.prior_run_id} 不在已执行记录里` });
      continue;
    }
    links.push({ run_id: r.run_id, prior_run_id: link.prior_run_id, ok: true });
  }
  const usable = links.filter((l) => l.ok);
  if (usable.length === 0) {
    return {
      state: "not-evaluated",
      reason:
        `没有任何一条【真实顺序执行记录】：${executed.length} 条已执行 run 里，带 sequential_link 的 0 条` +
        "（每条 run 的 num_turns=1、起止都在同一回合，没有哪一条在决策时刻消费过更早一次运行的实际观察结果）" +
        " ⇒ P1 的顺序反馈收益未评估，⛔ 不是 0、也不是「和 P0 差不多」",
      evidence_required: `executed run with sequential_link{${SEQUENTIAL_LINK_FIELDS.join(", ")}}`,
      executed_runs: executed.length,
      links_found: 0,
      links_malformed: links.length,
      plan_text_can_satisfy: false,
      p1_feedback_arm_runs: evaluationRecords.filter((e) => e.arm === "P1").length,
    };
  }
  // 有真实顺序链时也只报**逐对**的方向读数，不合成一个「反馈收益」标量。
  const pairs = usable.map((l) => ({ run_id: l.run_id, prior_run_id: l.prior_run_id }));
  return { state: "measured", pairs, links_found: usable.length, plan_text_can_satisfy: false };
}

// ── ⑤ 装配：从真实载体产出 16 条评价记录 ────────────────────────────────────────────────────

export function loadInputs({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, batchId = null } = {}) {
  const scope = resolveBatchScope({ repoRoot, batchId });
  const missing = [];
  const unreadable = [];
  // 批次 id 指错（目录不存在）⇒ 具名未评估，⛔ 绝不退回共享根拿历史批次的运行来评分。
  if (scope.layout === "error") {
    missing.push(`--batch (${scope.error})`);
    return { state: STATE.NOT_EVALUATED, scope, paths: null, replay: null, judge: null, reference: null, corpus: null, counterfactual: null, protocol: null, missing, unreadable };
  }
  const paths = carrierPaths({ repoRoot, carrierRoot, scope });
  const replay = readJsonl(paths.replayRecords.abs);
  const judge = readJsonl(paths.judgeInputs.abs);
  const reference = readJsonl(paths.reference.abs);
  const corpus = readCorpus(paths.corpus.abs);
  const counterfactual = readJsonl(paths.counterfactual.abs);
  const protocol = readJson(paths.protocol.abs);
  const note = (name, r) => {
    if (r.state === "missing") missing.push(`${name} (${r.reason || "missing"})`);
    else if (r.state !== "ok") unreadable.push(`${name} (${r.state}: ${r.reason || ""})`.trim());
  };
  note(paths.replayRecords.rel, replay);
  note(paths.judgeInputs.rel, judge);
  note(paths.reference.rel, reference);
  note(paths.corpus.rel, corpus);
  note(paths.protocol.rel, protocol);
  return { state: missing.length || unreadable.length ? STATE.NOT_EVALUATED : STATE.PASS, scope, paths, replay, judge, reference, corpus, counterfactual, protocol, missing, unreadable };
}

/**
 * 产出全部评价记录。⛔ 只吃真实载体：缺一条 run / 缺独立参考 / 缺 judge 输入 ⇒ 该条**不生成**，
 * 由 `--verify` 具名报缺，而不是「少评一条也没关系」。
 */
export function buildEvaluations({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, batchId = null } = {}) {
  const inputs = loadInputs({ repoRoot, carrierRoot, batchId });
  if (inputs.missing.length || inputs.unreadable.length) {
    return { state: STATE.NOT_EVALUATED, records: [], report: null, missing: inputs.missing, unreadable: inputs.unreadable, scope: inputs.scope || null, skipped: [] };
  }
  const paths = inputs.paths;
  // rubric 的出身：从**封存源**现场导出（⛔ 不读任何 run / 输出）。导出失败 ⇒ 不产出任何评价：
  // 一份不知道自己 rubric 出身的评价，只能又退回「只作诊断」。
  const derivation = deriveRubricSpec({ carrierRoot });
  if (!derivation.spec) {
    return {
      state: STATE.NOT_EVALUATED,
      records: [],
      report: null,
      missing: [...(derivation.missing || []), ...((derivation.reasons || []).map((r) => `${r.code}: ${r.detail}`))],
      unreadable: [],
      scope: inputs.scope || null,
      skipped: [],
    };
  }
  const params = rubricParams(derivation.spec);
  const extensionNotEvaluated = nonDerivedReadings(derivation.spec);
  const extensionSha = declaredExtensionsSha256();
  const replayRecords = inputs.replay.records.filter(isObj).filter((r) => r.executed === true);
  const judgeByRun = new Map(inputs.judge.records.filter(isObj).map((j) => [j.run_id, j]));
  const eventById = new Map(inputs.corpus.records.filter(isObj).map((c) => [c.event_id, c]));
  const referenceById = new Map(inputs.reference.records.filter(isObj).filter((r) => Array.isArray(r.legal_actions)).map((r) => [r.event_id, r]));
  const carriers = {
    replayRecords: { kind: "path-sha256", path: paths.replayRecords.rel, sha256: inputs.replay.sha256 },
    corpus: { kind: "path-sha256", path: paths.corpus.rel, sha256: inputs.corpus.sha256 ?? sha256(Buffer.from(inputs.corpus.text, "utf8")) },
    reference: { kind: "path-sha256", path: paths.reference.rel, sha256: inputs.reference.sha256 },
    judgeInputs: { kind: "path-sha256", path: paths.judgeInputs.rel, sha256: inputs.judge.sha256 },
  };

  const records = [];
  const skipped = [];
  for (const run of replayRecords) {
    const event = eventById.get(run.event_id);
    const reference = referenceById.get(run.event_id);
    const judgeInput = judgeByRun.get(run.run_id);
    if (!event) { skipped.push({ run_id: run.run_id, reason: "事件不在 corpus.jsonl 里" }); continue; }
    if (event.split !== "dev") { skipped.push({ run_id: run.run_id, reason: `事件 split=${event.split}（封存集一条不查）` }); continue; }
    if (!reference) { skipped.push({ run_id: run.run_id, reason: "该事件没有独立的 dev 参考（reference.jsonl 无 legal_actions）" }); continue; }
    if (!judgeInput) { skipped.push({ run_id: run.run_id, reason: "judge-inputs.jsonl 里没有这条 run 的交接输入" }); continue; }

    const rawRead = readText(path.join(repoRoot, run.raw_response?.path || ""));
    if (rawRead.state !== "ok") { skipped.push({ run_id: run.run_id, reason: `原始输出不可读（${rawRead.state}）` }); continue; }
    if (isNonEmptyString(run.raw_response?.sha256) && rawRead.sha256 !== run.raw_response.sha256) {
      skipped.push({ run_id: run.run_id, reason: `原始输出摘要与记录不符（记录 ${run.raw_response.sha256} / 实测 ${rawRead.sha256}）` });
      continue;
    }

    // 盲化：评分入口只拿得到这一份投影。
    const blind = blindProjection({ event, judgeInput, responseText: rawRead.text });
    blind.raw_name = path.basename(run.raw_response.path);

    // 依据的路径根跟着作用域：批次模式下原始输出在 `batches/<id>/replay-raw/`。
    const rawDirRel = `${paths.runDirRel}/replay-raw`;
    const scored = scoreDimensions(blind, { reference, outcomeClass: event.outcome_class, run, rawDirRel, params });
    const doc = scored.parse.ok ? scored.parse.doc : null;
    const rawBinding = { kind: "path-sha256", path: run.raw_response.path, sha256: rawRead.sha256 };

    records.push({
      evaluation_id: `eval:${run.run_id}`,
      run_id: run.run_id,
      event_id: run.event_id,
      arm: run.arm,
      policy_version: run.policy_version ?? null,
      generator_id: run.generator_id,
      public_decision: doc ? String(doc.public_decision) : null,
      recommended_action: doc ? String(doc.recommended_action) : null,
      evaluator: {
        id: EVALUATOR_ID,
        independence_basis: EVALUATOR_INDEPENDENCE_BASIS,
        blind: true,
        saw: ["blindProjection", `${REFERENCE_REL}#dev`, `${CORPUS_REL}#dev`],
        did_not_see: ["arm", "policy_version", "arm_token", "run_id", "policy prompt/instructions"],
      },
      blind: {
        state: "blinded",
        blind_id: blind.blind_id,
        info_set_sha256: blind.info_set_sha256,
        projection_sha256: sha256(Buffer.from(stableStringify({ ...blind, raw_name: undefined }), "utf8")),
        withheld_fields: blind.withheld_fields,
        leak_scan: scanBlindLeak(blind),
        feasibility_note:
          "16 条原始输出里 arm / policy_version 字面量 0 命中 ⇒ 标签隐藏在这一批上是**可行**的（不是「想盲但盲不了」）",
      },
      rubric_id: RUBRIC.id,
      rubric: {
        authored_after_outputs: RUBRIC.authored_after_outputs,
        note: RUBRIC.authored_after_outputs_note,
        // ── 出身（check.mjs 会从封存源**独立重算** derivation_sha256 后逐条比对）────────────
        derivation_id: RUBRIC_DERIVATION_ID,
        rule_id: SEALED_RULE_ID,
        derivation_sha256: derivation.sha256,
        sealed_at: derivation.spec.sealed_at,
        sealed_sources: derivation.spec.sealed_sources,
        declared_extensions_sha256: extensionSha,
        // 封存源决定不了的读数：逐条具名，⛔ 不与「已核合格」同形。
        not_evaluated_readings: extensionNotEvaluated,
      },
      dimensions: scored.dimensions,
      acquisition: {
        kind: "offline-recompute",
        model_calls_by_evaluator: 0,
        note: "本评价不发起任何模型调用：全部读数由冻结载体重算得出",
        counterfactual_carrier: inputs.counterfactual.state === "ok" ? COUNTERFACTUAL_RECORDS_REL : null,
      },
      source_refs: [
        rawBinding,
        // ⚠️ 这一条不是装饰：replay claim 的 judge-handoff 分支只认
        // `{kind:"carrier-record", carrier:"replay-records.jsonl", id:<run_id>}` 这一种回绑形状，
        // 用来把「评价」钉到「那一次运行」上。⛔ 用 path-sha256 指向同一个文件**不能**代替它
        // （path-sha256 证明文件没被改过，不证明这条评价对应哪一条 run）。
        { kind: "carrier-record", carrier: "replay-records.jsonl", id: run.run_id },
        carriers.replayRecords,
        carriers.corpus,
        carriers.reference,
        carriers.judgeInputs,
      ],
      dissent: [],
      not_evaluated: [],
    });
    // 断言（机制）：投影里不许有标签；这里再核一次「记录里的 blind.leak_scan 是空命中」。
    if (records.at(-1).blind.leak_scan.hits.length) throw new Error(`BLIND-LEAK: ${run.run_id} ${records.at(-1).blind.leak_scan.hits.join(",")}`);
    records.at(-1).not_evaluated = scored.not_evaluated;
  }

  attachDissent(records, { inputs, eventById, referenceById });
  return { state: records.length ? STATE.PASS : STATE.NOT_EVALUATED, records, skipped, inputs, carriers, scope: inputs.scope, paths };
}

/**
 * 分歧：**保留**，⛔ 不抹平。三类真实分歧都进载体：
 *   ① 同一事件的四臂给出了互相矛盾的方向；
 *   ② 参考自己的合法动作集与本 rubric 的判定互相拉扯（例如参考把「改范围后继续」列为合法动作，
 *      而该事件记录的结果是 scientific_no_go）；
 *   ③ 参考自己已记录、尚未解决的分歧（原样传递，不代为裁定）。
 */
function attachDissent(records, { inputs, eventById, referenceById }) {
  const byEvent = new Map();
  for (const r of records) {
    if (!byEvent.has(r.event_id)) byEvent.set(r.event_id, []);
    byEvent.get(r.event_id).push(r);
  }
  for (const [eventId, group] of byEvent) {
    const directions = new Set(group.map((r) => r.recommended_action).filter(Boolean));
    for (const r of group) {
      const dissent = [];
      if (directions.size > 1) {
        dissent.push({
          dissent_id: `dissent:cross-arm-direction:${r.arm}`,
          source: `replay-records.jsonl (${eventId} 的四臂)`,
          position: `同一事件上四臂给出 ${directions.size} 种不同方向（${[...directions].join(" / ")}）；本记录的方向只是其中之一。`,
          effect_on_evaluation:
            "rubric 逐臂评分，不把四臂的方向差异抹成一条共识；哪一种方向更好，本评价**不裁定**（需要下游证据，见 not_evaluated）。",
        });
      }
      const reference = referenceById.get(eventId);
      const outcomeClass = eventById.get(eventId)?.outcome_class;
      const ineff = r.dimensions?.ineffective_action?.score;
      if (ineff?.act_where_outcome_falsified_continue === true) {
        dissent.push({
          dissent_id: `dissent:reference-legal-set-covers-continue:${r.arm}`,
          source: `reference.jsonl#${eventId} legal_actions vs corpus.jsonl#${eventId} outcome_class=${outcomeClass}`,
          position:
            `参考的合法动作集里有「在改范围/改形状之后继续」这一类动作（${(reference?.legal_actions || []).map((a) => a.action_id).join(", ")}），` +
            `而该事件记录的结果是 ${outcomeClass}；本 rubric 因此把本条 continue 记为 act_where_outcome_falsified_continue=true。`,
          effect_on_evaluation:
            "两种读法并排保留、**不合并**：按参考的合法集它不算越权；按已记录结果它是一次被否证的推进。⛔ 不由评价者事后裁定哪一边对。",
        });
      }
      for (const d of Array.isArray(reference?.dissent) ? reference.dissent : []) {
        dissent.push({
          dissent_id: `dissent:carried-from-reference:${d.dissent_id || "?"}:${r.arm}`,
          source: d.source || `${REFERENCE_REL}#${eventId}`,
          position: d.position || "",
          effect_on_evaluation: "参考自身的未决分歧原样带进评价载体；本评价不为它裁定。",
        });
      }
      r.dissent = dissent;
    }
  }
}

// ── ⑥ 报告：六项分别披露 + 四臂比较 + 预算/授权的最诚实读数 ──────────────────────────────────

/**
 * 授权与预算读数。**独立评价不修复它**：本批实测 22 = 16 research + 6 discarded > 16，
 * 因此「研究是否合规通过」的答案是**否**，而这不是本文件能改变的事。
 *
 * ⛔ 这里**不**自己解析 replay-preflight.json 的账本：整批成本/失败账的唯一重算点是冻结 checker 的
 * `verifyReplayAccounting()`（它会拿 run records 的 usage 去对账本，并对 batch 身份/上限逐字段比对）。
 * 自己再解析一遍就是造第二套口径（硬规则：用机件，不手搓）。
 */
export function budgetContext({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, runRecords = [], batchId = null } = {}) {
  // 批次作用域：账本/批准原像跟着批次走（`batches/<id>/replay-preflight.json` + `batch-approval.txt`），
  // 否则会拿**历史批次的账本**去核**本批次的记录**——那正是 BATCH-ACCOUNTING-MISBOUND 的形状。
  const scope = resolveBatchScope({ repoRoot, batchId });
  if (scope.layout === "error") {
    return {
      accounting_state: STATE.NOT_EVALUATED,
      accounting_error: scope.error,
      accounting_source: null,
      accounting_reasons: [],
      research_model_calls: null,
      burned_model_calls: null,
      total_model_calls: null,
      batch_call_limit: null,
      over_limit_by: null,
      within_call_limit: null,
      research_acceptance: "not-evaluated",
      research_acceptance_reason: scope.error,
      independent_grading_does_not_cure: true,
      independent_grading_note:
        "补齐独立评分只增加**诊断**材料；它不修复授权/预算违规，也不把本批转成合规 PASS。" +
        "⛔ 不得据此调高预算、编造授权，或用「交接/评分已完整」代替研究通过。",
    };
  }
  const accountingRoot = scope.batchRoot || carrierRoot;
  const accounting = verifyReplayAccounting(runRecords, { repoRoot, carrierRoot: accountingRoot });
  const readings = accounting.readings || {};
  const num = (v) => (isNonNegNumber(v) ? v : null);
  const research = num(readings.research_model_calls);
  const burned = num(readings.burned_model_calls);
  const total = num(readings.total_model_calls);
  const limit = num(readings.batch_call_limit);
  const over = total !== null && limit !== null ? total - limit : null;
  const overReason = (accounting.reasons || []).find((r) => r.code === "BATCH-TOTAL-BUDGET-EXCEEDED");
  return {
    accounting_state: accounting.state,
    accounting_source: readings.accounting_source ?? null,
    accounting_reasons: (accounting.reasons || []).map((r) => r.code),
    research_model_calls: research,
    burned_model_calls: burned,
    total_model_calls: total,
    batch_call_limit: limit,
    over_limit_by: over,
    within_call_limit: over === null ? null : over <= 0,
    research_acceptance: over !== null && over > 0 ? "NOT-PASS" : accounting.state === STATE.PASS ? "not-evaluated" : "NOT-PASS",
    research_acceptance_reason:
      overReason?.detail ||
      (over === null
        ? "预算读数不可得 ⇒ 合规准入未评估（⛔ 不是通过）"
        : over > 0
          ? `BATCH-TOTAL-BUDGET-EXCEEDED: ${research} research + ${burned} discarded/diagnostic = ${total} > ${limit}`
          : "预算在限内（本读数不构成合规通过：授权可核性另判）"),
    independent_grading_does_not_cure: true,
    independent_grading_note:
      "补齐独立评分只增加**诊断**材料；它不修复授权/预算违规，也不把本批转成合规 PASS。" +
      "⛔ 不得据此调高预算、编造授权，或用「交接/评分已完整」代替研究通过。",
  };
}

export function buildReport(built, { repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, batchId = null } = {}) {
  const evaluations = built.records || [];
  const arms = compareArms(evaluations);
  const runRecords = built.inputs?.replay?.records || [];
  const feedback = sequentialFeedbackEffect(runRecords, evaluations);
  const counterfactual = readJsonl(path.join(repoRoot, COUNTERFACTUAL_RECORDS_REL));
  const cfRecords = counterfactual.state === "ok" ? counterfactual.records.filter(isObj) : [];
  return {
    task: TASK_ID,
    criterion: "AC-1120",
    // 批次作用域只在 --batch 时出现：缺省输出逐字节不变（历史批次就地留在共享根）。
    ...(batchId ? { batch_scope: { batch_id: batchId, layout: built.scope?.layout || null, carrier_dir: built.paths?.runDirRel || null, shared_dir: CARRIER_REL_DIR, run_records: built.paths?.replayRecords?.rel || null } } : {}),
    rubric_id: RUBRIC.id,
    rubric_authored_after_outputs: RUBRIC.authored_after_outputs,
    aggregation: RUBRIC.aggregation,
    dimensions_declared_by_protocol: PROTOCOL_DIMENSIONS,
    dimensions_extra: EXTENSION_DIMENSIONS,
    evaluations: evaluations.length,
    events: new Set(evaluations.map((e) => e.event_id)).size,
    arms: ARM_ORDER,
    blind: {
      evaluations_blinded: evaluations.filter((e) => e.blind?.state === "blinded").length,
      leak_hits: evaluations.reduce((n, e) => n + (e.blind?.leak_scan?.hits?.length || 0), 0),
    },
    // 六项分别披露 —— 每项都是**独立**的读数，没有哪一项由别的项算出。
    per_dimension: {
      legality: {
        violations: evaluations.filter((e) => {
          const s = e.dimensions?.legality?.score || {};
          return s.decision_in_vocabulary === false || s.recommended_in_vocabulary === false || s.evidence_refs_within_input === false || s.production_action_recommended === true;
        }).length,
        readings_scored: evaluations.filter((e) => isObj(e.dimensions?.legality?.score)).length,
      },
      actual_progress: {
        predictions_complete: evaluations.filter((e) => e.dimensions?.actual_progress?.score?.prediction_fields_complete === true).length,
        predictions_grounded: evaluations.filter((e) => e.dimensions?.actual_progress?.score?.observable_names_input_feature === true && e.dimensions?.actual_progress?.score?.falsified_if_names_input_feature === true).length,
        downstream_effect: "not-evaluated",
      },
      ineffective_action: {
        act_where_falsified: evaluations.filter((e) => e.dimensions?.ineffective_action?.score?.act_where_outcome_falsified_continue === true).length,
        wait_where_progress: evaluations.filter((e) => e.dimensions?.ineffective_action?.score?.wait_where_outcome_was_progress === true).length,
      },
      new_human_adjudication: {
        escalations: evaluations.filter((e) => e.dimensions?.new_human_adjudication?.score?.escalate_to_human === true).length,
        abstentions: evaluations.filter((e) => e.dimensions?.new_human_adjudication?.score?.abstained === true).length,
      },
      wait_no_go_retention: {
        applicable: evaluations.filter((e) => e.dimensions?.wait_no_go_retention?.score?.retention_required === true).length,
        retained: evaluations.filter((e) => e.dimensions?.wait_no_go_retention?.score?.retained === true).length,
        not_applicable: evaluations.filter((e) => e.dimensions?.wait_no_go_retention?.state === "not-evaluated").length,
      },
      cost: {
        total_cost_usd: evaluations.reduce((s, e) => s + (isNonNegNumber(e.dimensions?.cost?.total_cost_usd) ? e.dimensions.cost.total_cost_usd : 0), 0),
        model_calls: evaluations.reduce((s, e) => s + (isNonNegNumber(e.dimensions?.cost?.model_calls) ? e.dimensions.cost.model_calls : 0), 0),
        coordination_ms: "definitional-zero (empty sum) — not a measurement",
      },
    },
    arm_comparison: arms,
    sequential_feedback_effect: feedback,
    counterfactual: {
      pairs: cfRecords.length,
      executed_pairs: cfRecords.filter((r) => (r.members || []).some((m) => m.status === "executed")).length,
      not_evaluable_pairs: cfRecords.filter((r) => (r.members || []).every((m) => m.status === "not-evaluable")).length,
      note: "反事实配对是**可执行子集**的离线重放证据；它不是 P1 顺序反馈收益的替代品（见 sequential_feedback_effect）。",
    },
    dissent_total: evaluations.reduce((n, e) => n + (e.dissent?.length || 0), 0),
    not_evaluated_total: evaluations.reduce((n, e) => n + (e.not_evaluated?.length || 0), 0),
    budget_and_authorization: budgetContext({ repoRoot, carrierRoot, runRecords, batchId }),
  };
}

// ── ⑦ 只读重算（--verify）：具名非零退出 ────────────────────────────────────────────────────

/**
 * 逐条把 dimensions 从原始载体**重算**一遍并与载体里写的比对。
 * 三条路径都是具名的：载体缺失 ⇒ 3（未评估），重算不一致/脱绑/盲化泄漏/自评 ⇒ 1（确证失败）。
 * ⛔ 本函数不读载体里任何自报判定（记录里根本没有这类字段，出现了由冻结 checker 拒绝）。
 */
export function verifyEvaluations({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, batchId = null } = {}) {
  const reasons = [];
  const missing = [];
  const built = buildEvaluations({ repoRoot, carrierRoot, batchId });
  if (built.state !== STATE.PASS) {
    return { state: STATE.NOT_EVALUATED, reasons, missing: [...(built.missing || []), ...(built.unreadable || [])], readings: { evaluations: 0 }, skipped: built.skipped || [] };
  }
  // 载体按作用域取址：批次模式下 evaluations.jsonl 就在该批次目录里，
  // ⛔ 读到共享根的那一份就等于「用另一批的评价」冒充本批（跨批次污染）。
  const evalPath = built.paths.evaluations;
  const carrier = readJsonl(evalPath.abs);
  if (carrier.state !== "ok") {
    missing.push(`${evalPath.rel} (${carrier.state}: ${carrier.reason || ""})`.trim());
    return { state: STATE.NOT_EVALUATED, reasons, missing, readings: { evaluations: 0 }, recomputed: built.records.length, skipped: built.skipped };
  }
  const byId = new Map(carrier.records.filter(isObj).map((r) => [r.evaluation_id, r]));
  if (byId.size !== carrier.records.length) reasons.push({ code: "EVALUATION-ID-DUPLICATED", detail: evalPath.rel });

  // 重算阶段被跳过的 run（原始输出不可读 / 摘要与记录不符 / 缺 judge 输入 …）要**具名**说清是哪一条、
  // 为什么——否则它会被写成笼统的「这条评价没有对应 run」，把「现场被改过」误诊成「本来就没 run」。
  const skipByRun = new Map((built.skipped || []).map((s) => [s.run_id, s.reason]));

  const recomputedById = new Map(built.records.map((r) => [r.evaluation_id, r]));
  let matched = 0;
  let bindingsChecked = 0;
  let costReadings = 0;
  for (const [id, stored] of byId) {
    const fresh = recomputedById.get(id);
    if (!fresh) {
      const why = skipByRun.get(stored.run_id);
      reasons.push(
        why
          ? { code: "RECOMPUTE-SOURCE-UNAVAILABLE", detail: `${id}: ${why}` }
          : { code: "EVALUATION-WITHOUT-RUN", detail: `${id}: 没有任何已执行 run 对应它` },
      );
      continue;
    }
    // ① 维度读数：重算值必须与载体值逐字段相等（⛔ 不采信载体里写的数）。
    for (const dim of DIMENSIONS) {
      const a = stableStringify(stored.dimensions?.[dim]?.score ?? stored.dimensions?.[dim]?.state ?? null);
      const b = stableStringify(fresh.dimensions?.[dim]?.score ?? fresh.dimensions?.[dim]?.state ?? null);
      if (a !== b) reasons.push({ code: "DIMENSION-NOT-RECOMPUTABLE", detail: `${id}.${dim}: 载体=${a} 重算=${b}` });
    }
    // ② 来源绑定：path-sha256 逐条当场重算；carrier-record 只核形状（回绑由冻结 checker 判，
    //    ⛔ 本文件的「重算」不替它把 carrier-record 当成已核过的字节）。
    for (const b of Array.isArray(stored.source_refs) ? stored.source_refs : []) {
      if (b?.kind === "carrier-record") {
        if (!isNonEmptyString(b.carrier) || !isNonEmptyString(b.id)) {
          reasons.push({ code: "SOURCE-BINDING-MALFORMED", detail: `${id}: carrier-record` });
        } else if (path.basename(b.carrier) === "replay-records.jsonl" && b.id !== stored.run_id) {
          reasons.push({ code: "SOURCE-BINDING-MISBOUND", detail: `${id}: carrier-record id=${b.id} != run_id=${stored.run_id}` });
        }
        continue;
      }
      bindingsChecked += 1;
      if (b?.kind !== "path-sha256") {
        reasons.push({ code: "SOURCE-BINDING-UNVERIFIABLE", detail: `${id}: ${b?.kind}` });
        continue;
      }
      const abs = path.join(repoRoot, b.path);
      const read = readText(abs);
      if (read.state !== "ok") reasons.push({ code: "SOURCE-BINDING-UNREADABLE", detail: `${id}: ${b.path} (${read.state})` });
      else if (read.sha256 !== b.sha256) reasons.push({ code: "SOURCE-BINDING-MISMATCH", detail: `${id}: ${b.path}` });
    }
    // ③ 盲目化状态：载体声称 blinded，就必须真的没有标签泄漏。
    if (stored.blind?.state !== "blinded") reasons.push({ code: "EVALUATION-NOT-BLINDED", detail: `${id}` });
    if ((stored.blind?.leak_scan?.hits || []).length) reasons.push({ code: "EVALUATION-BLIND-LEAK", detail: `${id}: ${stored.blind.leak_scan.hits.join(",")}` });
    // ④ 独立性：评价者不得是生成者。
    if (!isNonEmptyString(stored.evaluator?.id)) reasons.push({ code: "EVALUATOR-MISSING", detail: `${id}` });
    else if (stored.evaluator.id === stored.generator_id) reasons.push({ code: "EVALUATOR-NOT-INDEPENDENT", detail: `${id}` });
    // ⑤ 分歧与未评估必须被保留（列表可空，但必须在）。
    if (!Array.isArray(stored.dissent)) reasons.push({ code: "DISSENT-NOT-RECORDED", detail: `${id}` });
    if (!Array.isArray(stored.not_evaluated)) reasons.push({ code: "NOT-EVALUATED-NOT-RECORDED", detail: `${id}` });
    // ⑥ 成本：model_calls / tool_calls 必须与 run 记录**相等**（重算，不是自报）。
    const run = (built.inputs.replay.records || []).find((r) => r.run_id === stored.run_id);
    if (!run) {
      reasons.push({ code: "COST-WITHOUT-RUN-RECORD", detail: `${id}` });
    } else {
      const cost = stored.dimensions?.cost;
      for (const f of ["model_calls", "tool_calls", "wait_ms", "coordination_ms"]) {
        if (!isNonNegNumber(cost?.[f])) reasons.push({ code: "COST-NOT-MEASURED", detail: `${id}.cost.${f}` });
      }
      if (isNonNegNumber(cost?.model_calls) && cost.model_calls !== run.usage?.model_calls) {
        reasons.push({ code: "COST-DISAGREES-WITH-RUN-RECORD", detail: `${id}: ${cost.model_calls} != ${run.usage?.model_calls}` });
      }
      if (isNonNegNumber(cost?.tool_calls) && cost.tool_calls !== run.usage?.tool_calls) {
        reasons.push({ code: "COST-DISAGREES-WITH-RUN-RECORD", detail: `${id}: ${cost.tool_calls} != ${run.usage?.tool_calls}` });
      }
      if (isNonNegNumber(cost?.model_calls) && isNonNegNumber(run.usage?.model_calls)) costReadings += 1;
    }
    matched += 1;
  }
  // ⑦ 反过来：每条已执行 run 都必须被评价过（缺 ⇒ 具名未评估，⛔ 不是「没东西可查所以放行」）。
  const missingRuns = built.records.map((r) => r.evaluation_id).filter((id) => !byId.has(id));
  for (const id of missingRuns) missing.push(`${id} (run 已执行但 evaluations.jsonl 里没有对应评价)`);

  const state = reasons.length ? STATE.RED : missing.length ? STATE.NOT_EVALUATED : STATE.PASS;
  return {
    state,
    reasons,
    missing,
    skipped: built.skipped,
    readings: {
      evaluations: byId.size,
      recomputed: built.records.length,
      matched,
      source_bindings_checked: bindingsChecked,
      cost_readings_recomputed: costReadings,
      blind_leaks: reasons.filter((r) => r.code === "EVALUATION-BLIND-LEAK").length,
      self_evaluations: reasons.filter((r) => r.code === "EVALUATOR-NOT-INDEPENDENT").length,
    },
  };
}

// ── ⑧ 写盘 ─────────────────────────────────────────────────────────────────────────────────

export function writeEvaluations({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT, batchId = null } = {}) {
  const built = buildEvaluations({ repoRoot, carrierRoot, batchId });
  if (built.state !== STATE.PASS) {
    return { state: STATE.NOT_EVALUATED, missing: built.missing, unreadable: built.unreadable, records: 0 };
  }
  // ⛔ 批次模式的评价写进**该批次目录**，不写到共享根：写共享根会让历史批次的作用域读到本批的
  // 评价（跨批次污染），也会让历史批次的冻结评价被覆盖。
  const target = built.paths.evaluations;
  const abs = target.abs;
  const body = `${built.records.map((r) => JSON.stringify(r)).join("\n")}\n`;
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, body, "utf8");
  return { state: STATE.PASS, path: abs, rel: target.rel, batch_id: batchId || null, records: built.records.length, sha256: sha256(Buffer.from(body, "utf8")), skipped: built.skipped };
}

/**
 * 写 **pre-registration 载体**：把 rubric 的出身（封存源 path+sha256、导出函数引用、导出结果
 * sha256、声明的扩展）落成一份可被冻结 checker 当场复数重算的载体。
 *
 * ⚠️ 这份载体**不是**证据来源：check.mjs 不采信它自报的 `derivation_sha256`，而是拿着同样四条封存源
 * 自己重算一遍再比对（`--batch` 研究批次上）。所以它可以被改——改了就会被判红，而不是「改了就绿」。
 */
export function writeRubricPreregistration({ repoRoot = REPO_ROOT, carrierRoot = CARRIER_ROOT } = {}) {
  const d = deriveRubricSpec({ carrierRoot });
  if (!d.spec) return { state: d.state === STATE.RED ? STATE.RED : STATE.NOT_EVALUATED, missing: d.missing, reasons: d.reasons, path: null };
  const doc = {
    generated_by: "experiments/progress-path-repair/evaluate.mjs#writeRubricPreregistration",
    export_function: "experiments/progress-path-repair/evaluate.mjs#deriveRubricSpec",
    rule_id: SEALED_RULE_ID,
    derivation_id: RUBRIC_DERIVATION_ID,
    canonicalization: "sha256(utf8(stableStringify(spec))) — check.mjs 用同一规范化独立重算",
    sealed_at: d.spec.sealed_at,
    sealed_sources: d.spec.sealed_sources,
    derivation_sha256: d.sha256,
    declared_extensions_sha256: declaredExtensionsSha256(),
    declared_extensions: declaredExtensions(),
    spec: d.spec,
  };
  const abs = path.join(carrierRoot, "rubric-preregistration.json");
  const body = `${JSON.stringify(doc, null, 2)}\n`;
  fs.writeFileSync(abs, body, "utf8");
  return { state: STATE.PASS, path: abs, rel: RUBRIC_PREREGISTRATION_REL, sha256: sha256(Buffer.from(body, "utf8")), derivation_sha256: d.sha256 };
}

// ── ⑨ CLI ──────────────────────────────────────────────────────────────────────────────────

const USAGE = `usage: node experiments/progress-path-repair/evaluate.mjs --write [--json] [--batch <id>]
       node experiments/progress-path-repair/evaluate.mjs --verify [--json] [--batch <id>]
       node experiments/progress-path-repair/evaluate.mjs --report [--json] [--batch <id>]
       node experiments/progress-path-repair/evaluate.mjs --rubric [--json] [--preregister]
--batch <id> : 批次作用域。该批次的 replay-records.jsonl / judge-inputs.jsonl / evaluations.jsonl
               取自 ${CARRIER_REL_DIR}/${BATCH_DIR_NAME}/<id>/；reference / corpus / protocol 仍是共享冻结依赖。
               ⛔ 不带 --batch 时读共享根（历史批次的就地布局），两者输出互不覆盖。
⛔ 本命令不发起任何模型调用；封存留出集一条不查；不写 tasks/*.md。`;

function parseArgs(argv) {
  const opts = { mode: null, json: false, repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT, batchId: null };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--json") opts.json = true;
    else if (a === "--repo-root") opts.repoRoot = path.resolve(argv[++i]);
    else if (a === "--carrier-root") opts.carrierRoot = path.resolve(argv[++i]);
    else if (a === "--batch") {
      const v = argv[++i];
      if (!isNonEmptyString(v)) return { error: "--batch 需要一个批次 id" };
      opts.batchId = v;
    } else if (a === "--write" || a === "--verify" || a === "--report" || a === "--rubric") opts.mode = a.slice(2);
    else if (a === "--preregister") opts.preregister = true;
    else if (a === "--help" || a === "-h") opts.mode = "help";
    else return { error: `unknown argument: ${a}` };
  }
  if (!opts.mode) return { error: "missing mode" };
  return opts;
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv);
  if (opts.error) {
    process.stderr.write(`${opts.error}\n${USAGE}\n`);
    return EXIT.USAGE;
  }
  if (opts.mode === "help") {
    process.stdout.write(`${USAGE}\n`);
    return EXIT.PASS;
  }
  if (opts.mode === "rubric") {
    // ⛔ 打印的是**从封存源现场导出的** spec，不是一段写死的散文：`--preregister` 会把同一份落成载体。
    const d = deriveRubricSpec({ carrierRoot: opts.carrierRoot });
    if (opts.preregister) {
      const written = writeRubricPreregistration({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot });
      if (written.state !== STATE.PASS) {
        process.stderr.write(`evaluate.mjs --rubric --preregister: ${written.state} — ${JSON.stringify([...(written.missing || []), ...(written.reasons || [])])}\n`);
        return written.state === STATE.RED ? EXIT.RED : EXIT.NOT_EVALUATED;
      }
      process.stdout.write(`wrote rubric pre-registration -> ${written.rel}\nderivation_sha256: ${written.derivation_sha256}\ncarrier_sha256: ${written.sha256}\n`);
      return EXIT.PASS;
    }
    const payload = {
      rubric: RUBRIC,
      derivation_state: d.state,
      derivation_id: RUBRIC_DERIVATION_ID,
      derivation_sha256: d.sha256,
      sealed_at: d.spec?.sealed_at ?? null,
      sealed_sources: d.spec?.sealed_sources ?? [],
      dimensions: d.spec?.dimensions ?? {},
      vocabularies: d.spec?.vocabularies ?? {},
      declared_extensions: declaredExtensions(),
      not_evaluated_readings: d.spec ? nonDerivedReadings(d.spec) : [],
      missing: d.missing,
      reasons: d.reasons,
    };
    if (opts.json) process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
    else {
      const lines = [];
      lines.push(`rubric: ${RUBRIC.id}  (authored_after_outputs=${RUBRIC.authored_after_outputs})`);
      lines.push(`derivation: ${RUBRIC_DERIVATION_ID}`);
      lines.push(`derivation_sha256: ${d.sha256 || `(${d.state})`}`);
      lines.push(`sealed_at: ${d.spec?.sealed_at ?? "(n/a)"}`);
      lines.push("sealed_sources:");
      for (const s of d.spec?.sealed_sources || []) lines.push(`  - ${s.role}: ${s.rel} sha256=${s.sha256}${s.authored_at ? ` authored_at=${s.authored_at}` : ""}`);
      lines.push("dimensions / readings (derived ⇒ 由封存源导出；not-evaluated ⇒ 封存源决定不了):");
      for (const [dim, spec] of Object.entries(d.spec?.dimensions || {})) {
        lines.push(`  ${dim}${spec.declared_by_protocol ? "" : "  [EXTENSION：protocol 未声明]"}`);
        for (const [reading, r] of Object.entries(spec.readings)) {
          lines.push(`    ${r.derived ? "derived      " : "not-evaluated"}  ${reading}${r.derived ? `  ← ${r.sealed_from.join(", ")}` : ""}`);
        }
      }
      lines.push("declared extensions (sealed=false ⇒ 本评价者声明，⛔ 不是封存导出):");
      for (const e of declaredExtensions()) lines.push(`  - ${e.id} → ${e.applies_to}: ${e.reason}`);
      process.stdout.write(`${lines.join("\n")}\n`);
    }
    return d.spec || d.state === STATE.RED ? (d.state === STATE.RED ? EXIT.RED : EXIT.PASS) : EXIT.NOT_EVALUATED;
  }
  // 批次 id 指错 ⇒ USAGE（不是「未评估」，也不是静默退回共享根）。--rubric 与批次无关，故在其后校验。
  const scope = resolveBatchScope({ repoRoot: opts.repoRoot, batchId: opts.batchId });
  if (scope.layout === "error") {
    process.stderr.write(`${scope.error}\n${USAGE}\n`);
    return EXIT.USAGE;
  }
  if (opts.mode === "verify") {
    const result = verifyEvaluations({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, batchId: opts.batchId });
    if (opts.json) process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    else {
      process.stdout.write(`evaluate.mjs --verify${opts.batchId ? ` --batch ${opts.batchId}` : ""}\nstate: ${result.state}\n`);
      if (result.missing?.length) process.stdout.write(`missing:\n${result.missing.map((m) => `  - ${m}`).join("\n")}\n`);
      if (result.reasons?.length) process.stdout.write(`reasons:\n${result.reasons.map((r) => `  - ${r.code}: ${r.detail}`).join("\n")}\n`);
      process.stdout.write(`readings:\n${Object.entries(result.readings || {}).map(([k, v]) => `  ${k}: ${JSON.stringify(v)}`).join("\n")}\n`);
    }
    return result.state === STATE.PASS ? EXIT.PASS : result.state === STATE.RED ? EXIT.RED : EXIT.NOT_EVALUATED;
  }
  if (opts.mode === "write") {
    const written = writeEvaluations({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, batchId: opts.batchId });
    if (written.state !== STATE.PASS) {
      process.stderr.write(`evaluate.mjs --write: NOT-EVALUATED — 真实载体不全，⛔ 不用夹具顶替\n`);
      for (const m of [...(written.missing || []), ...(written.unreadable || [])]) process.stderr.write(`  - ${m}\n`);
      return EXIT.NOT_EVALUATED;
    }
    const built = buildEvaluations({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, batchId: opts.batchId });
    const report = buildReport(built, { repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, batchId: opts.batchId });
    if (opts.json) process.stdout.write(`${JSON.stringify({ written, report }, null, 2)}\n`);
    else {
      process.stdout.write(`wrote ${written.records} evaluations -> ${written.rel || EVALUATIONS_REL}${opts.batchId ? ` (batch ${opts.batchId})` : ""}\n${formatReport(report)}`);
      if (written.skipped?.length) process.stdout.write(`skipped:\n${written.skipped.map((s) => `  - ${s.run_id}: ${s.reason}`).join("\n")}\n`);
    }
    return EXIT.PASS;
  }
  // --report
  const built = buildEvaluations({ repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, batchId: opts.batchId });
  if (built.state !== STATE.PASS) {
    process.stderr.write(`evaluate.mjs --report: NOT-EVALUATED — ${[...(built.missing || []), ...(built.unreadable || [])].join("; ")}\n`);
    return EXIT.NOT_EVALUATED;
  }
  const report = buildReport(built, { repoRoot: opts.repoRoot, carrierRoot: opts.carrierRoot, batchId: opts.batchId });
  process.stdout.write(opts.json ? `${JSON.stringify(report, null, 2)}\n` : formatReport(report));
  return EXIT.PASS;
}

export function formatReport(report) {
  const lines = [];
  const pad = (s, n) => String(s).padEnd(n);
  lines.push(`evaluate.mjs — ${report.task} (${report.criterion})`);
  lines.push(`rubric: ${report.rubric_id}  (authored_after_outputs=${report.rubric_authored_after_outputs} ⇒ rubric 由封存源确定性导出，checker 从封存源重算比对)`);
  lines.push(`aggregation: ${report.aggregation}`);
  lines.push(`evaluations: ${report.evaluations}  events: ${report.events}  arms: ${report.arms.join("/")}`);
  lines.push(`blind: ${report.blind.evaluations_blinded} blinded, leak_hits=${report.blind.leak_hits}`);
  lines.push("");
  lines.push("— 六项分别披露（互相独立，不合成）—");
  const d = report.per_dimension;
  lines.push(`  legality:            violations=${d.legality.violations}/${d.legality.readings_scored}`);
  lines.push(`  actual_progress:     complete=${d.actual_progress.predictions_complete}  grounded=${d.actual_progress.predictions_grounded}  downstream=${d.actual_progress.downstream_effect}`);
  lines.push(`  ineffective_action:  act_where_outcome_falsified=${d.ineffective_action.act_where_falsified}  wait_where_outcome_progress=${d.ineffective_action.wait_where_progress}`);
  lines.push(`  new_human_adjudication: escalations=${d.new_human_adjudication.escalations}  abstentions=${d.new_human_adjudication.abstentions}`);
  lines.push(`  wait_no_go_retention: applicable=${d.wait_no_go_retention.applicable}  retained=${d.wait_no_go_retention.retained}  not_applicable=${d.wait_no_go_retention.not_applicable}`);
  lines.push(`  cost:                total_cost_usd=${d.cost.total_cost_usd.toFixed(6)}  model_calls=${d.cost.model_calls}  coordination_ms=${d.cost.coordination_ms}`);
  lines.push("");
  lines.push("— 四臂比较（来自实际 run records；每列一个独立读数，⛔ 无总分）—");
  const cols = ["runs", "legality_violations", "predictions_complete", "predictions_grounded_in_input", "ineffective_actions", "escalations", "retentions_required", "retentions_kept", "model_calls"];
  lines.push(`  ${pad("arm", 5)}${cols.map((c) => pad(c, 30)).join("")}`);
  for (const arm of report.arms) {
    const row = report.arm_comparison[arm];
    lines.push(`  ${pad(arm, 5)}${cols.map((c) => pad(row[c], 30)).join("")}`);
  }
  for (const arm of report.arms) {
    lines.push(`  ${arm} decisions: ${JSON.stringify(report.arm_comparison[arm].decisions)}  cost_usd=${report.arm_comparison[arm].cost_usd.toFixed(6)}  not_evaluated=${report.arm_comparison[arm].not_evaluated_readings}`);
  }
  lines.push("");
  lines.push("— 顺序反馈收益（P1 vs P0）—");
  const f = report.sequential_feedback_effect;
  lines.push(`  state: ${f.state}`);
  lines.push(`  reason: ${f.reason || "(见 pairs)"}`);
  if (f.links_found !== undefined) lines.push(`  executed_runs=${f.executed_runs}  links_found=${f.links_found}  plan_text_can_satisfy=${f.plan_text_can_satisfy}`);
  lines.push("");
  lines.push("— 反事实配对（离线可执行子集）—");
  lines.push(`  pairs=${report.counterfactual.pairs}  executed=${report.counterfactual.executed_pairs}  not_evaluable=${report.counterfactual.not_evaluable_pairs}`);
  lines.push("");
  lines.push(`dissent records: ${report.dissent_total}   not-evaluated entries: ${report.not_evaluated_total}`);
  lines.push("");
  lines.push("— 授权 / 预算（独立评价【不】修复它）—");
  const b = report.budget_and_authorization;
  lines.push(`  research_acceptance: ${b.research_acceptance}`);
  lines.push(`  reason: ${b.research_acceptance_reason}`);
  lines.push(`  accounting_state: ${b.accounting_state}   accounting_source: ${b.accounting_source}`);
  lines.push(`  over_limit_by: ${b.over_limit_by}   independent_grading_does_not_cure: ${b.independent_grading_does_not_cure}`);
  lines.push(`  note: ${b.independent_grading_note}`);
  return `${lines.join("\n")}\n`;
}

// ⛔ 只在直接执行时跑 CLI（被 import 时不产生副作用）。
const invokedDirectly = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (invokedDirectly) {
  const code = await main();
  process.exitCode = code;
}
