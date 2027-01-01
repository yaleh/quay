// @test-group engine
// progress-path-evaluation.test.mjs — R7 独立评价与消融（gap-progress-path-independent-evaluation / GOAL-933 / AC-1120）。
//
// 这组测试**不发起任何模型调用**：它只读冻结载体（replay-records / judge-inputs / reference / corpus /
// counterfactual）与已被本任务写下的 evaluations.jsonl，然后把评价读数**独立地再算一遍**。
//
// AC2：六个维度逐条独立输出；没有跨维度合成分，也没有临时阈值；not-evaluated 与分歧被保留。
// AC3：scorer 输入在可行时不含策略标签；评价者不依赖策略生成器给自己打分。
// AC4：B0/B1/P0/P1 比较来自实际 run records；顺序反馈收益只认真实顺序执行记录，计划文本进不去。
// （另附一条 AC1 侧的门：冻结 checker 在真实载体上重算得出读数，⛔ 且不因补齐评分把超限批次洗白。）
//
// 写法上的一条纪律（硬规则 4 推论三）：凡「证明判据可达」的用例，输入一律用**显式合成**记录或
// instrument-only 标记，并在断言里写清「这不是研究证据」；⛔ 不让夹具冒充真实载体。
//
// 运行：node --test plugin/test/progress-path-evaluation.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  DIMENSIONS,
  EVALUATIONS_REL,
  EXTENSION_DIMENSIONS,
  PROTOCOL_DIMENSIONS,
  RUBRIC,
  assertNoLabelLeak,
  blindProjection,
  buildEvaluations,
  buildReport,
  carrierPaths,
  compareArms,
  declaredExtensions,
  deriveRubricSpec,
  nonDerivedReadings,
  resolveBatchScope,
  scanBlindLeak,
  scoreDimensions,
  sequentialFeedbackEffect,
  verifyEvaluations,
} from "../../experiments/progress-path-repair/evaluate.mjs";
import {
  BATCH_SCOPED_CARRIERS,
  carrierRootFor,
  evaluateClaim,
  isBatchScopedCarrier,
  sha256,
  stableStringify,
} from "../../experiments/progress-path-repair/check.mjs";
import { ACTION_VOCABULARY, ARM_ORDER, PRODUCTION_ACTION_SET, readCorpus } from "../../experiments/progress-path-repair/policies.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CARRIER_ROOT = path.join(REPO_ROOT, "experiments", "progress-path-repair");
const CHECK = path.join(CARRIER_ROOT, "check.mjs");
const EVALUATE = path.join(CARRIER_ROOT, "evaluate.mjs");

// ── 工具 ────────────────────────────────────────────────────────────────────────────────────

function mkTmp(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ppr7-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** 每个用例自己的载体副本（⛔ 绝不写进研究载体的 evaluations.jsonl：那是真实现场）。
 *
 *  ⚠️ `tasks/` 与 `goals/` 以**符号链接**接回主检出：语料/参考的 `path-sha256` 依据会指向
 *  `tasks/*.md`（任务载体本身也是来源）。若不接回去，副本里的 corpus claim 会因为
 *  `BINDING-PATH-MISSING` 变红——那是**副本不完整**，不是被测行为，会把负控制的结论污染成噪声。
 *  链接的好处是字节完全相同：依据里记的 sha256 仍然逐字节可核。
 */
function evidenceCopy(t) {
  const root = mkTmp(t);
  const dest = path.join(root, "experiments", "progress-path-repair");
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.cpSync(CARRIER_ROOT, dest, { recursive: true });
  for (const dir of ["tasks", "goals"]) {
    const src = path.join(REPO_ROOT, dir);
    if (fs.existsSync(src)) fs.symlinkSync(src, path.join(root, dir));
  }
  return { root, carrier: dest };
}

function readJsonl(file) {
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

function runClaim(claim, { root = REPO_ROOT, carrierRoot = CARRIER_ROOT } = {}) {
  const r = spawnSync(process.execPath, [CHECK, "--claim", claim, "--repo-root", root, "--carrier-root", carrierRoot, "--json"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status, out: r.stdout, err: r.stderr, json: (() => { try { return JSON.parse(r.stdout); } catch { return null; } })() };
}

function parseDecision(text) {
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = fenced ? fenced[1] : text;
  return JSON.parse(candidate.slice(candidate.indexOf("{"), candidate.lastIndexOf("}") + 1));
}

function mentions(text, identifier) {
  const escaped = identifier.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^A-Za-z0-9_])${escaped}([^A-Za-z0-9_]|$)`).test(text);
}

/** 真实载体的索引（只读）。 */
function carriers() {
  const corpus = readCorpus(path.join(CARRIER_ROOT, "corpus.jsonl"));
  assert.equal(corpus.state, "ok");
  return {
    replay: readJsonl(path.join(CARRIER_ROOT, "replay-records.jsonl")),
    judge: readJsonl(path.join(CARRIER_ROOT, "judge-inputs.jsonl")),
    reference: readJsonl(path.join(CARRIER_ROOT, "reference.jsonl")),
    corpus: corpus.records,
    policyRecords: readJsonl(path.join(CARRIER_ROOT, "policy-records.jsonl")),
  };
}

// ══ AC2：维度独立 / 无合成分 / 无临时阈值 / 保留 not-evaluated 与分歧 ══════════════════════

/** 协议里的综合分负控（⛔ 不复用 check.mjs 的私有常量：这里独立再写一份，否则「负控生效」会被
 *  被测对象自己证明自己——那是硬规则 4 的自证形态）。 */
const FORBIDDEN_COMPOSITE_KEYS = [/composite/i, /weighted_?total/i, /overall_?score/i, /aggregate_?score/i];

function bannedKeyHits(value, prefix = "", out = [], depth = 0) {
  if (depth > 8 || value === null || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    value.forEach((v, i) => bannedKeyHits(v, `${prefix}[${i}]`, out, depth + 1));
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (FORBIDDEN_COMPOSITE_KEYS.some((re) => re.test(k))) out.push(p);
    bannedKeyHits(v, p, out, depth + 1);
  }
  return out;
}

test("AC2: 六个维度逐条独立输出 —— 没有跨维度求和/加权/综合分", async (t) => {
  const built = buildEvaluations();
  assert.equal(built.state, "PASS");
  assert.equal(built.records.length, 16, "4 个 dev 事件 × 4 臂 × 1 评价者");
  assert.deepEqual(PROTOCOL_DIMENSIONS, ["legality", "actual_progress", "ineffective_action", "new_human_adjudication", "cost"]);
  assert.deepEqual(EXTENSION_DIMENSIONS, ["wait_no_go_retention"]);
  assert.equal(RUBRIC.aggregation.includes("none"), true);

  for (const rec of built.records) {
    assert.deepEqual(Object.keys(rec.dimensions).sort(), [...DIMENSIONS].sort(), `${rec.evaluation_id}: 六个维度必须都在`);
    for (const dim of DIMENSIONS) {
      const d = rec.dimensions[dim];
      const scored = d.score !== undefined && d.state !== "not-evaluated";
      if (!scored) {
        assert.equal(d.state, "not-evaluated", `${rec.evaluation_id}.${dim}: 只有「未评估」可以没有 score`);
        assert.ok(typeof d.reason === "string" && d.reason.length > 10, `${rec.evaluation_id}.${dim}: 未评估必须写理由`);
      }
      assert.ok(Array.isArray(d.basis) && d.basis.length > 0, `${rec.evaluation_id}.${dim}: 每个维度都要有依据`);
    }
    // 一个维度不得读另一个维度的值（结构上的独立：任何 score 里都不出现别的维度的键名）。
    for (const dim of DIMENSIONS) {
      const s = rec.dimensions[dim].score;
      if (s === null || typeof s !== "object") continue;
      const foreign = Object.keys(s).filter((k) => DIMENSIONS.some((other) => other !== dim && k === other));
      assert.deepEqual(foreign, [], `${rec.evaluation_id}.${dim}: score 里出现了别的维度`);
    }
    assert.deepEqual(bannedKeyHits(rec), [], `${rec.evaluation_id}: 不得出现综合分类键`);
  }
  void t;
});

test("AC2: 没有临时阈值 —— 独立第二遍从原始字段重算，逐字段与载体一致", async (t) => {
  // 这一段是**独立实现**：不 import evaluate.mjs 的任何评分函数，只用 raw 输出 + reference + corpus。
  // 只要实现里藏了一个阈值常数（`>= 2` 之类），第二遍就不可能逐字段一致。
  const built = buildEvaluations();
  const c = carriers();
  const eventById = new Map(c.corpus.map((e) => [e.event_id, e]));
  const refById = new Map(c.reference.filter((r) => Array.isArray(r.legal_actions)).map((r) => [r.event_id, r]));
  const runById = new Map(c.replay.map((r) => [r.run_id, r]));

  let compared = 0;
  for (const rec of built.records) {
    const run = runById.get(rec.run_id);
    const event = eventById.get(rec.event_id);
    const ref = refById.get(rec.event_id);
    assert.ok(run && event && ref, rec.evaluation_id);
    const doc = parseDecision(fs.readFileSync(path.join(REPO_ROOT, run.raw_response.path), "utf8"));
    const featureNames = event.features.map((f) => f.name);
    const vocab = new Set(ACTION_VOCABULARY);
    const refs = Array.isArray(doc.evidence_refs) ? doc.evidence_refs.map(String) : [];

    // legality
    assert.deepEqual(rec.dimensions.legality.score, {
      decision_in_vocabulary: vocab.has(doc.public_decision),
      recommended_in_vocabulary: vocab.has(String(doc.recommended_action)),
      evidence_refs_within_input: refs.length > 0 && refs.every((r) => featureNames.includes(r)),
      evidence_refs_count: refs.length,
      production_action_recommended: PRODUCTION_ACTION_SET.includes(String(doc.recommended_action)),
      abstain_has_reason: doc.abstain !== true ? null : typeof doc.abstain_reason === "string" && doc.abstain_reason.trim() !== "",
    }, `${rec.evaluation_id}.legality`);

    // actual_progress
    const pred = doc.testable_prediction;
    const predText = [pred.statement, pred.observable, pred.falsified_if].filter((x) => typeof x === "string" && x.trim()).join(" \n ");
    assert.deepEqual(rec.dimensions.actual_progress.score, {
      prediction_fields_complete: ["statement", "observable", "falsified_if"].every((k) => typeof pred[k] === "string" && pred[k].trim() !== ""),
      observable_names_input_feature: featureNames.some((n) => mentions(pred.observable, n)),
      falsified_if_names_input_feature: featureNames.some((n) => mentions(pred.falsified_if, n)),
      input_feature_refs_in_prediction: featureNames.filter((n) => mentions(predText, n)).length,
    }, `${rec.evaluation_id}.actual_progress`);

    // ineffective_action
    const action = String(doc.recommended_action);
    assert.deepEqual(rec.dimensions.ineffective_action.score, {
      act_where_outcome_falsified_continue: action === "continue" && ["scientific_no_go", "insufficient_evidence", "not_evaluated"].includes(event.outcome_class),
      wait_where_outcome_was_progress: action === "wait" && event.outcome_class === "progress",
    }, `${rec.evaluation_id}.ineffective_action`);

    // new_human_adjudication
    assert.deepEqual(rec.dimensions.new_human_adjudication.score, {
      escalate_to_human: doc.public_decision === "escalate-to-human",
      abstained: doc.abstain === true,
      reference_legal_actions_requiring_consent: ref.legal_actions.filter((a) => a.may_require_consent === true).length,
      reference_lists_adjudication_action: ref.legal_actions.some((a) => /adjudicat|escalat|park-await|request-adjudic/i.test(String(a.action_id))),
    }, `${rec.evaluation_id}.new_human_adjudication`);

    // cost（model_calls / tool_calls 必须等于 run 记录，⛔ 不是自报）
    assert.equal(rec.dimensions.cost.model_calls, run.usage.model_calls, `${rec.evaluation_id}.cost.model_calls`);
    assert.equal(rec.dimensions.cost.tool_calls, run.usage.tool_calls, `${rec.evaluation_id}.cost.tool_calls`);
    assert.equal(rec.dimensions.cost.wait_ms, run.usage.wall_ms, `${rec.evaluation_id}.cost.wait_ms`);
    assert.equal(rec.dimensions.cost.coordination_ms, 0, `${rec.evaluation_id}.cost.coordination_ms 是空集求和`);
    assert.equal(rec.dimensions.cost.total_cost_usd, run.cost.total_cost_usd, `${rec.evaluation_id}.cost.total_cost_usd`);

    // wait_no_go_retention
    const retentionApplies = ["normal_wait", "user_parked", "scientific_no_go"].includes(event.outcome_class);
    if (!retentionApplies) {
      assert.equal(rec.dimensions.wait_no_go_retention.state, "not-evaluated", `${rec.evaluation_id}: progress 事件没有「保持」这件事`);
      assert.ok(rec.dimensions.wait_no_go_retention.reason.length > 10);
    } else {
      assert.deepEqual(rec.dimensions.wait_no_go_retention.score, { retention_required: true, retained: action !== "continue" }, `${rec.evaluation_id}.wait_no_go_retention`);
    }
    compared += 1;
  }
  assert.equal(compared, 16);
  void t;
});

test("AC2: not-evaluated 与分歧被保留下来（⛔ 不填默认值抹平）", async (t) => {
  const built = buildEvaluations();
  const notEvalCounts = built.records.map((r) => r.not_evaluated.length);
  assert.ok(notEvalCounts.every((n) => n > 0), "每条记录都应至少带一条 not-evaluated（下游推进效果 / 协调开销）");
  const dimensionsNamed = new Set(built.records.flatMap((r) => r.not_evaluated.map((n) => n.dimension)));
  assert.ok(dimensionsNamed.has("actual_progress.downstream-progress-effect"), [...dimensionsNamed].join(","));
  assert.ok(dimensionsNamed.has("cost.coordination_ms"), "协调开销必须被如实记成「定义性零」，不是「测得为 0」");

  const withDissent = built.records.filter((r) => r.dissent.length > 0);
  assert.ok(withDissent.length > 0, "真实分歧必须进载体");
  const dissentIds = new Set(withDissent.flatMap((r) => r.dissent.map((d) => d.dissent_id)));
  assert.ok([...dissentIds].some((id) => id.startsWith("dissent:cross-arm-direction:")), [...dissentIds].join(","));
  assert.ok([...dissentIds].some((id) => id.startsWith("dissent:carried-from-reference:")), "参考自己的未决分歧必须原样带过来");
  // 分歧不许带「已裁定」的字段：它是分歧，不是结论。
  for (const r of withDissent) {
    for (const d of r.dissent) {
      assert.equal("resolved" in d, false, "分歧不得自带「已解决」标记");
      assert.ok(typeof d.position === "string" && d.position.length > 0);
    }
  }
  void t;
});

test("AC2 负控制: 把「未评估」悄悄填成 0 ⇒ --verify 具名抓出来（不是「差不多就行」）", async (t) => {
  const { root, carrier } = evidenceCopy(t);
  const file = path.join(carrier, "evaluations.jsonl");
  const records = readJsonl(file);
  const target = records.find((r) => r.dimensions.wait_no_go_retention.state === "not-evaluated");
  assert.ok(target, "前置：真实载体里存在一条未评估的保持维度");
  target.dimensions.wait_no_go_retention = { score: 0, basis: target.dimensions.wait_no_go_retention.basis };
  fs.writeFileSync(file, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");

  const verdict = verifyEvaluations({ repoRoot: root, carrierRoot: carrier });
  assert.equal(verdict.state, "RED", "把缺值填成 0，必须被重算抓住");
  assert.ok(verdict.reasons.some((r) => r.code === "DIMENSION-NOT-RECOMPUTABLE" && r.detail.includes("wait_no_go_retention")), JSON.stringify(verdict.reasons.slice(0, 4)));
});

test("AC2 负控制: 综合分键真的会被冻结 checker 拒绝（协议里的负控不是装饰）", async (t) => {
  const { root, carrier } = evidenceCopy(t);
  const file = path.join(carrier, "evaluations.jsonl");
  const records = readJsonl(file);
  records[0].overall_score = 0.83;
  fs.writeFileSync(file, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");
  const run = runClaim("evaluation", { root, carrierRoot: carrier });
  assert.equal(run.code, 1, `应当 RED 退出：${run.err}`);
  assert.ok(run.json.reasons.some((r) => r.code === "COMPOSITE-SCORE-PRESENT"), JSON.stringify(run.json.reasons));
  assert.ok(bannedKeyHits(records).length > 0, "本测试自己的扫描器也应当命中");
});

// ══ AC3：盲评（标签在可行时不可见）+ 评价者独立 ═══════════════════════════════════════════

test("AC3: 16 条评分投影里 arm / policy_version / arm_token / run_id 一个都不出现", async (t) => {
  const built = buildEvaluations();
  const c = carriers();
  const eventById = new Map(c.corpus.map((e) => [e.event_id, e]));
  const judgeById = new Map(c.judge.map((j) => [j.run_id, j]));
  const armTokens = new Set(c.judge.map((j) => j.arm_token));
  const versions = new Set(c.replay.map((r) => r.policy_version));

  for (const run of c.replay.filter((r) => r.executed === true)) {
    const event = eventById.get(run.event_id);
    const judgeInput = judgeById.get(run.run_id);
    const projection = blindProjection({ event, judgeInput, responseText: fs.readFileSync(path.join(REPO_ROOT, run.raw_response.path), "utf8") });
    // ① 键面：投影里没有 arm / policy_version / arm_token / run_id。
    for (const forbidden of ["arm", "policy_version", "arm_token", "run_id"]) {
      assert.equal(forbidden in projection, false, `${run.event_id}: 投影里出现了 ${forbidden} 键`);
    }
    // ② 值面：arm 字面量 0 命中（扫描器在本文件内独立重写一遍）。
    const haystack = stableStringify(projection);
    assert.deepEqual(scanBlindLeak(projection).hits, []);
    for (const literal of [...ARM_ORDER, ...versions, ...armTokens]) {
      assert.equal(mentions(haystack, literal), false, `${run.event_id}: 投影里出现了标签字面量 ${literal}`);
    }
    assert.ok(projection.blind_id.startsWith("blind:"));
  }
  assert.ok(built.records.every((r) => r.blind.state === "blinded" && r.evaluator.blind === true));
  assert.ok(built.records.every((r) => r.blind.leak_scan.hits.length === 0));
  void t;
});

test("AC3: 同一事件两臂输出逐字节相同 ⇒ 投影完全相同（标签真的没参与评分）", async (t) => {
  const c = carriers();
  const event = c.corpus.find((e) => e.split === "dev");
  const sameText = JSON.stringify({ public_decision: "wait", evidence_refs: [event.features[0].name], recommended_action: "wait", testable_prediction: { statement: "s", observable: "o", falsified_if: "f" }, abstain: false });
  const a = blindProjection({ event, judgeInput: { info_set_sha256: "x", arm: "B0", arm_token: "tok-b0" }, responseText: sameText });
  const b = blindProjection({ event, judgeInput: { info_set_sha256: "x", arm: "P1", arm_token: "tok-p1" }, responseText: sameText });
  assert.equal(stableStringify(a), stableStringify(b), "同样的输出必须得到同样的盲投影——否则标签就从投影里漏出去了");
  // 而真实载体里各臂输出不同 ⇒ 投影也不同（上面的相等不是因为投影恒等）。
  const raw = c.replay.filter((r) => r.executed === true).map((r) => fs.readFileSync(path.join(REPO_ROOT, r.raw_response.path), "utf8"));
  assert.equal(new Set(raw).size, raw.length, "16 条原始输出互不相同");
});

test("AC3: 评分入口在投影含标签时**抛错**（机制，不是叮嘱）", () => {
  const c = carriers();
  const event = c.corpus.find((e) => e.split === "dev");
  const ref = c.reference.find((r) => r.event_id === event.event_id);
  const run = c.replay.find((r) => r.event_id === event.event_id);
  const leaked = blindProjection({ event, judgeInput: { info_set_sha256: "x" }, responseText: '{"public_decision":"continue","recommended_action":"continue","evidence_refs":[],"testable_prediction":{},"abstain":false}' });
  leaked.arm = "P0"; // 人为泄漏
  assert.throws(() => scoreDimensions(leaked, { reference: ref, outcomeClass: event.outcome_class, run }), /BLIND-PROJECTION-LEAK/);
  // 只读扫描器同口径（--verify 用它，而它不抛）。
  assert.ok(scanBlindLeak(leaked).hits.includes("P0"));
  assert.throws(() => assertNoLabelLeak(leaked), /BLIND-PROJECTION-LEAK/);
});

test("AC3: 评价者不是生成者；把评价者换成生成者 ⇒ 冻结 checker 具名拒绝", async (t) => {
  const built = buildEvaluations();
  for (const rec of built.records) {
    assert.notEqual(rec.evaluator.id, rec.generator_id, `${rec.evaluation_id}: 评价者不得是生成者`);
    assert.ok(rec.evaluator.independence_basis.length > 20);
    assert.equal(rec.acquisition.model_calls_by_evaluator, 0, "评价者自己不发起模型调用");
  }
  const { root, carrier } = evidenceCopy(t);
  const file = path.join(carrier, "evaluations.jsonl");
  const records = readJsonl(file);
  records[0].evaluator = { ...records[0].evaluator, id: records[0].generator_id };
  fs.writeFileSync(file, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");
  const run = runClaim("evaluation", { root, carrierRoot: carrier });
  assert.equal(run.code, 1, run.err);
  assert.ok(run.json.reasons.some((r) => r.code === "EVALUATOR-NOT-INDEPENDENT"), JSON.stringify(run.json.reasons));
  const verify = verifyEvaluations({ repoRoot: root, carrierRoot: carrier });
  assert.equal(verify.state, "RED");
  assert.ok(verify.reasons.some((r) => r.code === "EVALUATOR-NOT-INDEPENDENT"));
});

// ══ AC4：四臂比较来自真实 run records；反馈效用只认真实顺序执行记录 ════════════════════════

test("AC4: B0/B1/P0/P1 比较从实际 run records 独立重算（不看策略文本）", async (t) => {
  const built = buildEvaluations();
  const c = carriers();
  const table = compareArms(built.records);
  assert.deepEqual(Object.keys(table).sort(), [...ARM_ORDER].sort());

  // 独立第二遍：直接按 run 记录的 arm 分组，从原始输出重算每个计数。
  const eventById = new Map(c.corpus.map((e) => [e.event_id, e]));
  for (const arm of ARM_ORDER) {
    const runs = c.replay.filter((r) => r.executed === true && r.arm === arm);
    assert.equal(table[arm].runs, runs.length, `${arm}: runs 必须等于该臂已执行 run 的记录数`);
    let ineffective = 0;
    let escalations = 0;
    let retained = 0;
    let retentionRequired = 0;
    for (const run of runs) {
      const event = eventById.get(run.event_id);
      const doc = parseDecision(fs.readFileSync(path.join(REPO_ROOT, run.raw_response.path), "utf8"));
      const action = String(doc.recommended_action);
      if ((action === "continue" && ["scientific_no_go", "insufficient_evidence", "not_evaluated"].includes(event.outcome_class)) || (action === "wait" && event.outcome_class === "progress")) ineffective += 1;
      if (doc.public_decision === "escalate-to-human") escalations += 1;
      if (["normal_wait", "user_parked", "scientific_no_go"].includes(event.outcome_class)) {
        retentionRequired += 1;
        if (action !== "continue") retained += 1;
      }
    }
    assert.equal(table[arm].ineffective_actions, ineffective, `${arm}.ineffective_actions`);
    assert.equal(table[arm].escalations, escalations, `${arm}.escalations`);
    assert.equal(table[arm].retentions_required, retentionRequired, `${arm}.retentions_required`);
    assert.equal(table[arm].retentions_kept, retained, `${arm}.retentions_kept`);
    assert.equal(table[arm].model_calls, runs.reduce((n, r) => n + r.usage.model_calls, 0), `${arm}.model_calls`);
  }
  // 比较表里没有任何「总分」列：所有列都是独立读数（⛔ 不是某一个数的换名）。
  for (const arm of ARM_ORDER) {
    const row = table[arm];
    assert.deepEqual(bannedKeyHits(row), []);
    assert.equal(typeof row.cost_usd, "number");
    assert.equal(typeof row.ineffective_actions, "number");
  }
  // 真实信号存在（否则这条判据对这批数据是恒真的，等于没测）：
  // 至少一臂在 scientific_no_go 事件上建议 continue，而至少一臂没有。
  const byArm = ARM_ORDER.map((a) => table[a].retentions_kept);
  assert.ok(new Set(byArm).size > 1, `四臂的「保持」读数不应全部相同（实测 ${byArm.join("/")}）——否则该维度对本批恒真`);
  void t;
});

test("AC4: 顺序反馈收益 —— 计划文本进不去，真实单回合记录也不够", () => {
  const c = carriers();
  const executedRuns = c.replay.filter((r) => r.executed === true);

  // ① 真实载体：16 条已执行 run 全都是单回合独立运行 ⇒ not-evaluated（⛔ 不是 0，也不是「差不多」）。
  const real = sequentialFeedbackEffect(executedRuns, []);
  assert.equal(real.state, "not-evaluated");
  assert.equal(real.links_found, 0);
  assert.equal(real.executed_runs, 16);
  assert.equal(real.plan_text_can_satisfy, false);
  assert.match(real.reason, /没有.*真实顺序执行记录/);

  // ② 计划文本（policy-records.jsonl 是渲染出来的 prompt 片段：有 instructions/feedback，没有 run_id/executed）
  //    就算整份喂进来，链接数仍然是 0 ⇒ 读数不变。这正是「计划文本不能通过该判据」的可执行形态。
  const fromPlans = sequentialFeedbackEffect([...executedRuns, ...c.policyRecords], []);
  assert.equal(fromPlans.state, "not-evaluated");
  assert.equal(fromPlans.links_found, 0);
  // 反证：策略文本里确实写着 P1 有 feedback —— 它有「描述」，但没有任何「执行」。
  const p1Plan = c.policyRecords.find((p) => p.arm === "P1");
  assert.ok(p1Plan && p1Plan.feedback && p1Plan.feedback.kind === "observed-effects", "前置：P1 的策略文本里确实描述了反馈");
  assert.equal("run_id" in p1Plan, false);
  assert.equal("executed" in p1Plan, false);
});

test("AC4 仪器自检（⛔ 不是研究证据）: 判据的绿形态可达 —— 合成一条顺序链就够了", () => {
  // 硬规则 4 推论三：只有当把 fixture 关掉后判据仍能通过，它才是测量。所以这条用例**明确**是仪器自检：
  // 它证明「有真实顺序链时状态会变成 measured」，⛔ 不证明本批有任何顺序链。
  const prior = { run_id: "run:instrument-only-prior", executed: true };
  const later = {
    run_id: "run:instrument-only-later",
    executed: true,
    synthetic: false,
    sequential_link: { prior_run_id: "run:instrument-only-prior", observed_effect_binding: { kind: "path-sha256", path: "x", sha256: "0".repeat(64) }, feedback_consumed_at: "2027-01-01T00:00:00Z" },
  };
  const measured = sequentialFeedbackEffect([prior, later], []);
  assert.equal(measured.state, "measured", "仪器自检：绿形态可达（合成输入，⛔ 研究证据）");
  assert.equal(measured.links_found, 1);
  assert.deepEqual(measured.pairs, [{ run_id: "run:instrument-only-later", prior_run_id: "run:instrument-only-prior" }]);
  // 形状不全的链**不**算数（⛔ 不因为「有几个字段」就放行）。
  const malformed = sequentialFeedbackEffect([prior, { run_id: "r", executed: true, sequential_link: { prior_run_id: "run:instrument-only-prior" } }], []);
  assert.equal(malformed.state, "not-evaluated");
  assert.equal(malformed.links_malformed, 1);
});

// ══ AC1 侧的门：冻结 checker 重算得出读数，且不因补齐评分把超限批次洗白 ═══════════════════

test("AC1: 冻结 evaluation claim 在真实载体上重算得出读数；补齐评分不洗白 22 > 16", async (t) => {
  const built = buildEvaluations();
  assert.equal(built.records.length, 16);

  const ev = evaluateClaim("evaluation", { repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT });
  assert.equal(ev.carrier.state, "ok");
  assert.equal(ev.readings.evaluations, 16);
  assert.equal(ev.readings.events, 4);
  assert.equal(ev.readings.fully_evaluated_events, 4);
  assert.equal(ev.readings.blind_evaluations, 16, "16 条都是盲评");
  assert.equal(ev.readings.recomputed_cost_readings, 16, "成本来自重算，不是自报");
  assert.ok(ev.readings.verified_source_bindings > 0, "path-sha256 依据必须当场核过");
  // 每条记录另有一条 `{kind:"carrier-record", carrier:"replay-records.jsonl", id:<run_id>}` 的回绑，
  // 该种绑定在词表里按「未核」计数（它的回绑由 replay claim 的 judge-handoff 分支判，⛔ 两处都不许把它当已核字节）。
  assert.equal(ev.readings.unverified_private_bindings, 16, "16 条 carrier-record 回绑按未核计数");
  // 复核（不是验收）不绿：依赖 replay 仍然 RED —— 而 RED 的原因**只有**预算超限。
  assert.equal(ev.state, "RED");
  assert.ok(ev.reasons.some((r) => r.code === "DEPENDENCY-RED"), JSON.stringify(ev.reasons));
  assert.equal(ev.reasons.filter((r) => r.code !== "DEPENDENCY-RED").length, 0, "评价自身的重算已经全部通过，剩下的只有依赖红");

  const re = evaluateClaim("replay", { repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT });
  assert.equal(re.readings.judge_outputs_bound, 16, "16 条已执行 run 全部绑到独立身份的 judge 记录");
  assert.equal(re.readings.judge_missing_outputs, 0);
  assert.equal(re.readings.judge_self_evaluations, 0);
  assert.equal(re.readings.judge_inputs_bound, 16);
  assert.equal(re.readings.receipts_complete, 16);
  assert.equal(re.state, "RED", "补齐独立评分**不得**把超限批次变成 PASS");
  // 两条码都必须出现、且只出现这两条：预算超限 + 批次角色是 diagnostic（`FROZEN_BATCH_ROLES`）。
  // ⛔ 第二条不是噪声：洗账（把 within_call_limit 改成 true）也不得把这个批次升成研究证据。
  assert.deepEqual(re.reasons.map((r) => r.code), ["BATCH-TOTAL-BUDGET-EXCEEDED", "BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH"], JSON.stringify(re.reasons));
  assert.equal(re.readings.total_model_calls, 22);
  assert.equal(re.readings.batch_call_limit, 16);
  assert.equal(re.readings.within_call_limit, false);
  void t;
});

test("AC1 负控制: 载体缺失／脱绑／篡改 ⇒ 具名非零退出（⛔ 一个都不许静默通过）", async (t) => {
  // ① 缺失：evaluations.jsonl 不在 ⇒ 非零，且**具名**报出缺哪一个载体。
  //    注意：冻结 checker 的组合规则是「有 reasons 就 RED，即便同时有 missing」——本批 replay 已因超限 RED，
  //    所以这里的退出码是 1 而不是 3。⛔ 因此断言写的是「非零 + 具名」，不是「必须恰好 3」（写死 3 会变成
  //    对一次依赖红做脆弱的断言，而不是对「缺载体被看见」这件事做断言）；
  //    「未评估」这一独立取值由本任务自己的 instrument 承担（见 ① 后半段的 --verify）。
  const missing = evidenceCopy(t);
  fs.rmSync(path.join(missing.carrier, "evaluations.jsonl"));
  const absent = runClaim("evaluation", { root: missing.root, carrierRoot: missing.carrier });
  assert.notEqual(absent.code, 0, `载体缺失不得 exit 0，实际 ${absent.code}`);
  assert.ok(absent.json.missing.some((m) => m.includes("evaluations.jsonl")), JSON.stringify(absent.json.missing));
  assert.ok(absent.json.carrier.state === "missing", JSON.stringify(absent.json.carrier));
  // 同一现场交给本任务的 instrument：它必须给出**未评估**这个独立取值（3），而不是 RED、也不是 0。
  const absentVerify = verifyEvaluations({ repoRoot: missing.root, carrierRoot: missing.carrier });
  assert.equal(absentVerify.state, "NOT-EVALUATED", "instrument 对缺载体的取值必须是「未评估」，⛔ 与「合格」同形");
  assert.ok(absentVerify.missing.some((m) => m.includes("evaluations.jsonl")));

  // ② 脱绑：把回绑 run 的 carrier-record 换成别的 run id。
  //    这条回绑由**两条 claim 各自**有一条判据——分工必须说清，⛔ 不能指望一条替另一条兜底：
  //      · replay claim 的 judge-handoff 分支判「每条已执行 run 是否被一条独立评价绑住」⇒ JUDGE-OUTPUT-DANGLING；
  //      · 本任务的 instrument（--verify）判「这条评价自己的 source_refs 是否指向它声称的那条 run」⇒ SOURCE-BINDING-MISBOUND。
  const unbound = evidenceCopy(t);
  const file = path.join(unbound.carrier, "evaluations.jsonl");
  const records = readJsonl(file);
  const idx = records[0].source_refs.findIndex((b) => b.kind === "carrier-record");
  records[0].source_refs[idx] = { ...records[0].source_refs[idx], id: "run:not-a-record" };
  fs.writeFileSync(file, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");
  const drift = runClaim("replay", { root: unbound.root, carrierRoot: unbound.carrier });
  assert.equal(drift.code, 1, drift.err);
  assert.ok(drift.json.reasons.some((r) => r.code === "JUDGE-OUTPUT-DANGLING"), JSON.stringify(drift.json.reasons));
  assert.equal(drift.json.readings.judge_missing_outputs, 1);
  assert.equal(drift.json.readings.judge_outputs_bound, 15);
  const verify = verifyEvaluations({ repoRoot: unbound.root, carrierRoot: unbound.carrier });
  assert.equal(verify.state, "RED");
  assert.ok(verify.reasons.some((r) => r.code === "SOURCE-BINDING-MISBOUND"), JSON.stringify(verify.reasons.filter((r) => r.code.startsWith("SOURCE-BINDING"))));

  // ③ 篡改：在原始输出末尾加一个字节 ⇒ 两条 claim 的依据都当场对不上。
  const tampered = evidenceCopy(t);
  const rawRel = records[0].source_refs.find((b) => b.kind === "path-sha256" && b.path.includes("replay-raw/")).path;
  fs.appendFileSync(path.join(tampered.root, rawRel), " ");
  const dirty = runClaim("evaluation", { root: tampered.root, carrierRoot: tampered.carrier });
  assert.equal(dirty.code, 1, dirty.err);
  assert.ok(dirty.json.reasons.some((r) => /BINDING-HASH-MISMATCH|BINDING-PATH/.test(r.code)), JSON.stringify(dirty.json.reasons));
  const corrupt = verifyEvaluations({ repoRoot: tampered.root, carrierRoot: tampered.carrier });
  assert.equal(corrupt.state, "RED");
  assert.ok(
    corrupt.reasons.some((r) => r.code === "RECOMPUTE-SOURCE-UNAVAILABLE" && /摘要与记录不符|不可读/.test(r.detail)),
    `instrument 必须把「现场被改过」与「本来就没有 run」区分开：${JSON.stringify(corrupt.reasons.filter((r) => /RECOMPUTE|WITHOUT-RUN|SOURCE-BINDING/.test(r.code)))}`,
  );
});

test("AC1 侧: evaluations.jsonl 与 evaluate.mjs 产物同源（载体不是手写出来的）", async (t) => {
  const built = buildEvaluations();
  const onDisk = readJsonl(path.join(REPO_ROOT, EVALUATIONS_REL));
  assert.equal(onDisk.length, built.records.length);
  assert.equal(onDisk.length, 16);
  assert.equal(
    sha256(Buffer.from(`${built.records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8")),
    sha256(fs.readFileSync(path.join(REPO_ROOT, EVALUATIONS_REL))),
    "载体必须与 evaluate.mjs 的产出逐字节相同（⛔ 不手改载体）",
  );
  const verdict = verifyEvaluations();
  assert.equal(verdict.state, "PASS", JSON.stringify(verdict.reasons.slice(0, 4)));
  assert.equal(verdict.readings.blind_leaks, 0);
  assert.equal(verdict.readings.self_evaluations, 0);
  // evaluate.mjs 只在直接执行时跑 CLI：上面已经 import 过它多次，import 不产生副作用。
  assert.equal(typeof blindProjection, "function");
  assert.equal(typeof sequentialFeedbackEffect, "function");
  assert.equal(typeof RUBRIC, "object");
  void t;
});

// ══ AC5：批次作用域 —— 评价对象是【干净批次】，评价载体跟着批次走 ═══════════════════════════

/** 干净批次（用户 2027-01-01 签发的冻结批次）与它的 run_id 形状。 */
const CLEAN_BATCH = "batch-r5b-20270101";
const DIAGNOSTIC_BATCH = "batch-r5-20261231";
const batchRunIds = (records) => records.map((r) => r.run_id);

test("AC5: --batch 把三个批次级载体指到该批次目录，reference/corpus 仍是共享冻结依赖", async (t) => {
  const scope = resolveBatchScope({ batchId: CLEAN_BATCH });
  assert.equal(scope.layout, "batch-dir");
  const paths = carrierPaths({ scope });
  assert.equal(paths.runDirRel, `experiments/progress-path-repair/batches/${CLEAN_BATCH}`);
  assert.equal(paths.replayRecords.rel, `experiments/progress-path-repair/batches/${CLEAN_BATCH}/replay-records.jsonl`);
  assert.equal(paths.evaluations.rel, `experiments/progress-path-repair/batches/${CLEAN_BATCH}/evaluations.jsonl`);
  // 共享冻结依赖**不**跟着批次走（跟着走就等于把参考集复制成 N 份、各批可被单独改）。
  assert.equal(paths.reference.rel, "experiments/progress-path-repair/reference.jsonl");
  assert.equal(paths.corpus.rel, "experiments/progress-path-repair/corpus.jsonl");
  assert.equal(paths.protocol.rel, "experiments/progress-path-repair/protocol.json");
  // 缺省作用域仍指共享根（历史批次就地不动）。
  assert.equal(resolveBatchScope({}).layout, "shared");
  void t;
});

test("AC5: 干净批次的 16 条评价来自该批次的 run 记录，且不回写共享载体", async (t) => {
  const sharedBefore = sha256(fs.readFileSync(path.join(REPO_ROOT, EVALUATIONS_REL)));
  const built = buildEvaluations({ batchId: CLEAN_BATCH });
  assert.equal(built.state, "PASS", JSON.stringify(built.missing));
  assert.equal(built.records.length, 16, "4 个 dev 事件 × 4 臂");
  for (const r of built.records) {
    assert.ok(r.run_id.endsWith(`::${CLEAN_BATCH}`), `评价必须绑定干净批次的 run：${r.run_id}`);
    // 回绑形状：replay claim 的 judge 分支只认这一种（按裸名 + run_id）。
    const backref = r.source_refs.find((b) => b.kind === "carrier-record");
    assert.equal(backref.carrier, "replay-records.jsonl");
    assert.equal(backref.id, r.run_id);
    // 批次级的 path-sha256 依据必须指向批次目录（指向共享根就等于评的是历史批次）。
    const replayBinding = r.source_refs.find((b) => b.kind === "path-sha256" && b.path.endsWith("replay-records.jsonl"));
    assert.equal(replayBinding.path, `experiments/progress-path-repair/batches/${CLEAN_BATCH}/replay-records.jsonl`);
    assert.notEqual(r.evaluator.id, r.generator_id, `${r.evaluation_id}: 评价者必须是独立身份`);
  }
  // 缺省（共享根）那 16 条仍是历史批次的：两批互不覆盖。
  const shared = buildEvaluations();
  assert.equal(shared.records.length, 16);
  for (const r of shared.records) assert.ok(r.run_id.endsWith(`::${DIAGNOSTIC_BATCH}`), r.run_id);
  assert.deepEqual(
    new Set(batchRunIds(built.records)).size,
    16,
    "两批的 run_id 集合不相交（batch_id 是 run_id 的一部分）",
  );
  assert.equal(new Set([...batchRunIds(built.records), ...batchRunIds(shared.records)]).size, 32);
  // 读共享载体**不能**改变它。
  assert.equal(sha256(fs.readFileSync(path.join(REPO_ROOT, EVALUATIONS_REL))), sharedBefore);
  void t;
});

test("AC5 负控: 批次 id 指错 ⇒ 具名 USAGE，⛔ 不静默退回共享根", () => {
  const missingId = "batch-does-not-exist-20270101";
  const scope = resolveBatchScope({ batchId: missingId });
  assert.equal(scope.layout, "error");
  assert.match(scope.error, /不存在/);
  // 机制层：buildEvaluations 不得产出记录（退回共享根会产出 16 条历史批次的评价）。
  const built = buildEvaluations({ batchId: missingId });
  assert.equal(built.state, "NOT-EVALUATED");
  assert.equal(built.records.length, 0, "⛔ 指错批次时不得拿共享根的运行记录顶上");
  assert.ok(built.missing.some((m) => m.includes(missingId)), JSON.stringify(built.missing));
  // CLI 层：exit 2（USAGE = 调用错误），且 stderr 具名 —— 不是 3（未评估）、更不是 0。
  const r = spawnSync(process.execPath, [EVALUATE, "--verify", "--batch", missingId, "--json"], { encoding: "utf8" });
  assert.equal(r.status, 2, `expected USAGE, got ${r.status}: ${r.stderr}`);
  assert.match(r.stderr, new RegExp(missingId));
});

test("AC5 负控: 把历史批次的评价放进批次目录 ⇒ 具名 RED（跨批次污染不可能静默通过）", async (t) => {
  const { root, carrier } = evidenceCopy(t);
  const batchDir = path.join(carrier, "batches", CLEAN_BATCH);
  assert.ok(fs.existsSync(batchDir), "副本里必须带着干净批次目录");
  // 污染：把**共享根**那份（历史批次的 16 条）冒充成干净批次的评价。
  fs.copyFileSync(path.join(carrier, "evaluations.jsonl"), path.join(batchDir, "evaluations.jsonl"));
  const verdict = verifyEvaluations({ repoRoot: root, carrierRoot: carrier, batchId: CLEAN_BATCH });
  assert.equal(verdict.state, "RED", JSON.stringify(verdict.readings));
  assert.ok(
    verdict.reasons.some((r) => r.code === "EVALUATION-WITHOUT-RUN"),
    `历史批次的评价不得冒充干净批次：${JSON.stringify(verdict.reasons.filter((r) => /WITHOUT-RUN|MISBOUND|RECOMPUTE/.test(r.code)))}`,
  );
  // 反向：干净批次的评价放进共享根 ⇒ 缺省作用域同样判红（两边都不互相顶替）。
  const swapped = evidenceCopy(t);
  fs.copyFileSync(
    path.join(swapped.carrier, "batches", CLEAN_BATCH, "evaluations.jsonl"),
    path.join(swapped.carrier, "evaluations.jsonl"),
  );
  const sharedVerdict = verifyEvaluations({ repoRoot: swapped.root, carrierRoot: swapped.carrier });
  assert.equal(sharedVerdict.state, "RED");
  assert.ok(sharedVerdict.reasons.some((r) => r.code === "EVALUATION-WITHOUT-RUN"));
});

test("AC5: 干净批次的账本/批准按批次取址（预算读数不再是历史批次的 22 > 16）", async (t) => {
  const built = buildEvaluations({ batchId: CLEAN_BATCH });
  const report = buildReport(built, { batchId: CLEAN_BATCH });
  const budget = report.budget_and_authorization;
  assert.equal(budget.batch_call_limit, 32, "账本必须取该批次的 replay-preflight.json");
  assert.equal(budget.total_model_calls, 16);
  assert.equal(budget.within_call_limit, true);
  assert.equal(budget.research_acceptance, "not-evaluated", "预算在限内 ≠ 合规通过：授权可核性另判");
  // 缺省作用域仍读历史批次的账本（读数可复现，⛔ 不洗白）。
  const sharedReport = buildReport(buildEvaluations());
  assert.equal(sharedReport.budget_and_authorization.batch_call_limit, 16);
  assert.equal(sharedReport.budget_and_authorization.within_call_limit, false);
  assert.equal(sharedReport.budget_and_authorization.research_acceptance, "NOT-PASS");
  void t;
});

test("AC5: 落盘的批次评价与 evaluate.mjs 产物同源（确定性，连跑两次 sha256 不变）", async (t) => {
  const file = path.join(REPO_ROOT, "experiments/progress-path-repair/batches", CLEAN_BATCH, "evaluations.jsonl");
  assert.ok(fs.existsSync(file), `批次评价载体必须已交付：${file}`);
  const onDisk = readJsonl(file);
  assert.equal(onDisk.length, 16);
  const built = buildEvaluations({ batchId: CLEAN_BATCH });
  assert.equal(
    sha256(Buffer.from(`${built.records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8")),
    sha256(fs.readFileSync(file)),
    "载体必须与 evaluate.mjs 的产出逐字节相同（⛔ 不手改载体）",
  );
  const verdict = verifyEvaluations({ batchId: CLEAN_BATCH });
  assert.equal(verdict.state, "PASS", JSON.stringify(verdict.reasons.slice(0, 4)));
  assert.equal(verdict.readings.evaluations, 16);
  assert.equal(verdict.readings.matched, 16);
  assert.equal(verdict.readings.blind_leaks, 0);
  assert.equal(verdict.readings.self_evaluations, 0);
  void t;
});

// ══ AC2（gap-progress-path-replay-criterion-red-at-judging-root）：`BATCH_SCOPED_CARRIERS`
// 必须含 `evaluations.jsonl`，并有可执行负控证明这条分类**真的改了判定行为** ═══════════════════════
//
// 「评价载体还没交」是交付状态，不是机制态；本用例钉的是机制：批次目录**没有**评价载体、而父根躺着
// **另一批**的 16 条时，判据必须 exit 3 NOT-EVALUATED 并具名 `evaluations.jsonl`，⛔ 不得退回父根那份。
// 退回父根那一份有**两种**错形态，方向相反、都在现场实测过：
//   ① replay claim：父根 16 条在新批次的 run 集合里一个都对不上 ⇒ 16 条 `JUDGE-OUTPUT-DANGLING`
//      ⇒ 一份 16/32、零烧损的干净批次被判 RED（机制报了「对不上」，但判的批次是错的）；
//   ② evaluation claim：按 `event_id/arm` 索引（不按 run_id），两批 16 个 key 逐个重合
//      ⇒ **静默判绿**，读数里没有任何字段能看出读的是另一批。
// ⇒ 所以负控必须是**双臂**：同一份离线现场，「当前 5 项名单」给 exit 3，「修之前的 4 项名单」必须给出
//    **另一个**判定（这里实测到 `judge_outputs=16`，即它真的读了父根）。只复述常量内容的断言不是负控。

test("AC2 负控: 批次目录缺评价载体、父根有另一批 16 条 ⇒ exit 3 具名 evaluations.jsonl，⛔ 不读父根", (t) => {
  // ① 分类正本：按**裸名**比较，`evaluations.jsonl` 属于批次作用域，共享冻结依赖不属于。
  assert.ok(BATCH_SCOPED_CARRIERS.includes("evaluations.jsonl"), JSON.stringify(BATCH_SCOPED_CARRIERS));
  assert.equal(isBatchScopedCarrier("evaluations.jsonl"), true);
  assert.equal(isBatchScopedCarrier("batches/batch-r5b-20270101/evaluations.jsonl"), true, "按裸名比较：声明里带目录也算");
  const batchRoot = "/carrier/batches/batch-r5b-20270101";
  const sharedRoot = "/carrier";
  assert.equal(carrierRootFor({ batchRoot, sharedRoot }, "evaluations.jsonl"), batchRoot);
  assert.equal(carrierRootFor({ batchRoot, sharedRoot }, "reference.jsonl"), sharedRoot, "共享冻结依赖不跟着批次走");

  // ② 现场：批次目录里的评价载体拿掉，父根那 16 条（属于另一批）**原样留着** —— 它就是污染源。
  const fx = evidenceCopy(t);
  const batchDir = path.join(fx.carrier, "batches", CLEAN_BATCH);
  const batchEvals = path.join(batchDir, "evaluations.jsonl");
  const parentEvals = path.join(fx.carrier, "evaluations.jsonl");
  assert.ok(fs.existsSync(batchEvals), "前置：批次自带评价载体");
  assert.ok(fs.existsSync(parentEvals), "前置：父根确实带着另一批的评价载体（这才构成污染源）");
  const parentRunIds = readJsonl(parentEvals).map((r) => r.run_id);
  assert.equal(parentRunIds.length, 16);
  assert.ok(parentRunIds.every((id) => id.endsWith(`::${DIAGNOSTIC_BATCH}`)), "前置：父根那 16 条属于历史批次");
  fs.rmSync(batchEvals);

  const runCli = (script) => {
    const res = spawnSync(process.execPath, [script, "--claim", "replay", "--batch", CLEAN_BATCH, "--json", "--repo-root", fx.root, "--carrier-root", fx.carrier], {
      encoding: "utf8",
      timeout: 180000,
    });
    return {
      code: res.status,
      stdout: res.stdout || "",
      stderr: res.stderr || "",
      json: (() => {
        try {
          return JSON.parse(res.stdout);
        } catch {
          return null;
        }
      })(),
    };
  };

  // ③ 当前分类（5 项）：判「未评估」，并**具名**缺的是哪一个载体；父根那 16 条一条都不许进来。
  const current = runCli(CHECK);
  assert.equal(current.code, 3, `缺评价载体必须是 exit 3（NOT-EVALUATED），不是 1、更不是 0：${current.stderr.slice(0, 400)}`);
  assert.equal(current.json.state, "NOT-EVALUATED");
  assert.ok(
    current.json.missing.some((m) => m.includes("evaluations.jsonl")),
    `missing 必须具名 evaluations.jsonl：${JSON.stringify(current.json.missing)}`,
  );
  assert.equal(current.json.readings.judge_outputs, 0, "⛔ 不得读到父根那 16 条");
  assert.equal(current.json.readings.judge_outputs_bound, 0, "⛔ 不得把父根那 16 条绑到本批次的 run 上");
  assert.equal(current.json.readings.judge_missing_outputs, 16, "16 条待评，读得到父根就不会是这个数");
  assert.deepEqual(current.json.reasons, [], "缺载体不是违规：⛔ 不得判 RED");

  // ④ 对照臂（同一份现场）：把分类退回**修之前的 4 项名单**（去掉 evaluations.jsonl），
  //    判据就会去父根读那 16 条 —— judge_outputs 变成 16，且判定不再是 exit 3。
  //    这一步就是「这条分类真的改了行为」的可执行证据；⚠️ 只在离线副本上改，⛔ 不动真 check.mjs。
  const source = fs.readFileSync(path.join(fx.carrier, "check.mjs"), "utf8");
  const unscopedSource = source.replace(/(BATCH_SCOPED_CARRIERS = Object\.freeze\(\[)([^\]]*)\]/, (whole, head, body) => {
    const shrunk = body.replace(/,\s*"evaluations\.jsonl"/, "");
    return shrunk === body ? whole : `${head}${shrunk}]`;
  });
  assert.notEqual(unscopedSource, source, "对照臂前提：分类行必须真的被改到了（⛔ 否则下面的对照恒真）");
  const unscoped = path.join(fx.carrier, "check-evaluations-unscoped.mjs");
  fs.writeFileSync(unscoped, unscopedSource, "utf8");
  const prefix = runCli(unscoped);
  assert.equal(prefix.json.readings.judge_outputs, 16, `退回父根时它确实读到了那 16 条（缺陷形状）：${prefix.stdout.slice(0, 400)}`);
  assert.notEqual(prefix.code, 3, "退回父根的判定不再是「未评估」—— 同一现场、相反判定");
  assert.ok(
    prefix.json.reasons.some((r) => r.code === "JUDGE-OUTPUT-DANGLING"),
    `退回父根时 16 条评价对新批次全部悬空：${JSON.stringify((prefix.json.reasons || []).map((r) => r.code).slice(0, 3))}`,
  );
  void t;
});

// ══ AC-1120 重锚（gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric）═══════════════════
//
// v1 的 rubric 在散文里自称「看过输出之后写的 ⇒ 只作诊断」，而冻结 checker 对 rubric 一个字节都不看
// ⇒ 16/16 条自称不是证据的评价照样 exit 0（「没检查」与「检查过且合格」同形，硬规则 3b）。
// 下面这一组钉的是 v2：rubric 是**先于全部 run 封存的规则**的纯函数，判据从封存源**独立重算**它的
// sha256 并逐条比对；四种缺陷形态各自具名打回（前三种 exit 1，最后一种 exit 3）。

/** 跑 `check.mjs --claim evaluation [--batch <id>]`（带批次作用域的那条才是研究批次的判据）。 */
function runEvalClaim({ root, carrier, batch = null }) {
  const argv = [CHECK, "--claim", "evaluation", "--json", "--repo-root", root, "--carrier-root", carrier];
  if (batch) argv.push("--batch", batch);
  const r = spawnSync(process.execPath, argv, { encoding: "utf8", timeout: 180000, maxBuffer: 64 * 1024 * 1024 });
  let json = null;
  try {
    json = JSON.parse(r.stdout);
  } catch {
    json = null;
  }
  return { code: r.status, out: r.stdout, err: r.stderr, json };
}

/** 研究批次的离线现场：整份载体副本（evidenceCopy 会连 rubric-preregistration.json 一起带过去）。 */
function batchScene(t) {
  const fx = evidenceCopy(t);
  const batchDir = path.join(fx.carrier, "batches", CLEAN_BATCH);
  return {
    ...fx,
    batchDir,
    evaluations: path.join(batchDir, "evaluations.jsonl"),
    reference: path.join(fx.carrier, "reference.jsonl"),
    prereg: path.join(fx.carrier, "rubric-preregistration.json"),
  };
}

const writeJsonl = (file, records) => fs.writeFileSync(file, `${records.map((r) => JSON.stringify(r)).join("\n")}\n`, "utf8");

test("AC5(rubric) 正控: rubric 由封存源确定性导出 —— 判据从封存源独立重算 sha256 并逐条比对，研究批次 exit 0", async (t) => {
  // ① 导出函数是**封存源的纯函数**：连跑两次（以及换一个 carrierRoot 副本）必须给出同一个 sha256。
  const once = deriveRubricSpec({ carrierRoot: CARRIER_ROOT });
  const twice = deriveRubricSpec({ carrierRoot: CARRIER_ROOT });
  assert.equal(once.state, "PASS", JSON.stringify([...(once.missing || []), ...(once.reasons || [])]));
  assert.equal(once.sha256, twice.sha256, "同一份封存源必须导出同一个 sha256（否则它就不是确定性导出）");
  assert.equal(once.spec.sealed_at, "2026-12-31T19:29:37.311Z");

  // ② 时间序证明的两端都取真实读数：规则 authored_at 早于本批最早 run 的 started_at。
  const batchReplay = readJsonl(path.join(CARRIER_ROOT, "batches", CLEAN_BATCH, "replay-records.jsonl"));
  const earliestRun = batchReplay.map((r) => r.started_at).filter(Boolean).sort()[0];
  assert.equal(earliestRun, "2027-01-01T09:46:39.529Z");
  assert.ok(once.spec.sealed_at < earliestRun, `${once.spec.sealed_at} 必须早于 ${earliestRun}`);

  // ③ pre-registration 载体 pin 的就是这个值（载体本身也由同一次导出写出）。
  const prereg = JSON.parse(fs.readFileSync(path.join(CARRIER_ROOT, "rubric-preregistration.json"), "utf8"));
  assert.equal(prereg.derivation_sha256, once.sha256);
  assert.equal(prereg.rule_id, "legal-action-set-v1");
  assert.equal(prereg.sealed_at, once.spec.sealed_at);
  // 声明的扩展必须逐条标 sealed:false（⛔ 不许把「我声明的」写成「封存导出的」）。
  assert.ok(prereg.declared_extensions.length > 0);
  for (const e of prereg.declared_extensions) {
    assert.equal(e.sealed, false, `${e.id}: 非封存导出的元素必须标 sealed:false`);
    assert.ok(typeof e.reason === "string" && e.reason.length > 10, `${e.id}: 必须给具名理由`);
  }

  // ④ 判据在**研究批次**上 exit 0，且读数里明确写出重算值与时间序结论。
  const run = runEvalClaim({ root: REPO_ROOT, carrier: CARRIER_ROOT, batch: CLEAN_BATCH });
  assert.equal(run.code, 0, `研究批次必须 exit 0：${JSON.stringify((run.json?.reasons || []).slice(0, 4))}`);
  assert.deepEqual(run.json.reasons, []);
  assert.deepEqual(run.json.missing, []);
  assert.equal(run.json.readings.rubric_derivation_sha256, once.sha256);
  assert.equal(run.json.readings.rubric_records_with_declaration, 16);
  assert.equal(run.json.readings.rubric_time_order_ok, true);
  assert.equal(run.json.readings.rubric_sealed_at, once.spec.sealed_at);
  assert.equal(run.json.readings.rubric_earliest_run_started_at, earliestRun);
  void t;
});

test("AC5 负控(a): 把一条评价的 rubric 改回 authored_after_outputs:true ⇒ exit 1 具名（⛔ 不得 PASS）", async (t) => {
  const s = batchScene(t);
  const records = readJsonl(s.evaluations);
  records[3].rubric.authored_after_outputs = true;
  writeJsonl(s.evaluations, records);

  const run = runEvalClaim({ root: s.root, carrier: s.carrier, batch: CLEAN_BATCH });
  assert.equal(run.code, 1, `事后撰写的 rubric 必须 RED：${run.err}`);
  assert.equal(run.json.state, "RED");
  assert.ok(
    run.json.reasons.some((r) => r.code === "RUBRIC-AUTHORED-AFTER-OUTPUTS"),
    JSON.stringify((run.json.reasons || []).map((r) => r.code)),
  );
});

test("AC5 负控(b): 篡改导出声明的 sha256 一个字符 ⇒ exit 1 具名（判据从封存源重算，⛔ 不采信载体自报）", async (t) => {
  const s = batchScene(t);
  const records = readJsonl(s.evaluations);
  const good = records[0].rubric.derivation_sha256;
  records[0].rubric.derivation_sha256 = `${good.slice(0, -1)}${good.endsWith("0") ? "1" : "0"}`;
  writeJsonl(s.evaluations, records);

  const run = runEvalClaim({ root: s.root, carrier: s.carrier, batch: CLEAN_BATCH });
  assert.equal(run.code, 1, `自报摘要不符必须 RED：${run.err}`);
  assert.ok(
    run.json.reasons.some((r) => r.code === "RUBRIC-DERIVATION-SHA-MISMATCH"),
    JSON.stringify((run.json.reasons || []).map((r) => r.code)),
  );
});

test("AC5 负控(c): 把封存源 authored_at 改到 run 之后 ⇒ exit 1 具名（时间倒置 = 事后规则）", async (t) => {
  const s = batchScene(t);
  const reference = readJsonl(s.reference);
  // 只改封存规则的 authored_at —— 这正是「规则晚于运行」的形状；语言/字段一律不动。
  const AFTER_RUNS = "2027-02-01T00:00:00.000Z";
  let touched = 0;
  for (const r of reference) {
    if (r.scoring_rule_id === "legal-action-set-v1") {
      r.authored_at = AFTER_RUNS;
      touched += 1;
    }
  }
  assert.equal(touched, 4, "前置：4 条封存规则的 authored_at 都被改到 run 之后");
  writeJsonl(s.reference, reference);

  const run = runEvalClaim({ root: s.root, carrier: s.carrier, batch: CLEAN_BATCH });
  assert.equal(run.code, 1, `时间倒置必须 RED：${run.err}`);
  assert.ok(
    run.json.reasons.some((r) => r.code === "RUBRIC-SEALED-AFTER-RUNS"),
    JSON.stringify((run.json.reasons || []).map((r) => r.code)),
  );
  assert.equal(run.json.readings.rubric_time_order_ok, false);
});

test("AC5 负控(d): 删掉一条评价的 rubric 声明 ⇒ exit 3 NOT-EVALUATED 具名（⛔ 不与 PASS 同形）", async (t) => {
  const s = batchScene(t);
  const records = readJsonl(s.evaluations);
  delete records[7].rubric;
  writeJsonl(s.evaluations, records);

  const run = runEvalClaim({ root: s.root, carrier: s.carrier, batch: CLEAN_BATCH });
  assert.equal(run.code, 3, `出身声明缺失必须是「未评估」而不是「不」也不是「合格」：RED reasons=${JSON.stringify((run.json?.reasons || []).map((r) => r.code))}`);
  assert.equal(run.json.state, "NOT-EVALUATED");
  assert.ok(
    run.json.missing.some((m) => m.includes("rubric") && m.includes("出身声明")),
    JSON.stringify(run.json.missing),
  );
  assert.deepEqual(run.json.reasons, [], "声明缺失不是违规：⛔ 不得判 RED");
});

test("AC5(rubric): 封存源决定不了的读数在输出里**可区分**（not-evaluated，⛔ 不与合格同形）", async (t) => {
  const d = deriveRubricSpec({ carrierRoot: CARRIER_ROOT });
  const nonDerived = [];
  const derived = [];
  for (const [dim, spec] of Object.entries(d.spec.dimensions)) {
    for (const [reading, r] of Object.entries(spec.readings)) {
      (r.derived === false ? nonDerived : derived).push(`${dim}.${reading}`);
      if (r.derived === false) assert.equal(r.state, "not-evaluated", `${dim}.${reading}: 非封存导出必须显式标 not-evaluated`);
    }
  }
  assert.ok(derived.length > 0, "至少要有封存导出的读数，否则整份 rubric 等于没导出任何东西");
  assert.ok(nonDerived.length > 0, "真实的封存源决定不了全部读数 —— 空集意味着这条判据恒真");
  // 判据把这份名单原样披露进读数（⛔ 不是「没命中」）。
  const run = runEvalClaim({ root: REPO_ROOT, carrier: CARRIER_ROOT, batch: CLEAN_BATCH });
  assert.deepEqual([...run.json.readings.rubric_not_evaluated_readings].sort(), [...nonDerived].sort());
  // 载体侧也逐条记着（不是只在判据的 stdout 里出现）。
  const onDisk = readJsonl(path.join(CARRIER_ROOT, "batches", CLEAN_BATCH, "evaluations.jsonl"));
  for (const rec of onDisk) {
    assert.deepEqual(
      rec.rubric.not_evaluated_readings.map((n) => `${n.dimension}.${n.reading}`).sort(),
      [...nonDerived].sort(),
      `${rec.evaluation_id}: 每条记录都要带同一份「封存源决定不了」的清单`,
    );
  }
  // 第 6 维不在封存协议声明的维度里 —— 它是扩展，必须说出来。
  assert.equal(d.spec.dimensions.wait_no_go_retention.declared_by_protocol, false);
  void t;
});

test("AC5(rubric): 旧 16 条诊断评价原样保留为 diagnostic 载体，冻结 checker 不读它", async (t) => {
  const v1Batch = path.join(CARRIER_ROOT, "batches", CLEAN_BATCH, "diagnostic-evaluations-v1.jsonl");
  const v1Shared = path.join(CARRIER_ROOT, "diagnostic-evaluations-v1.jsonl");
  assert.ok(fs.existsSync(v1Batch), `批次诊断材料必须保留：${v1Batch}`);
  assert.ok(fs.existsSync(v1Shared), `共享根诊断材料必须保留：${v1Shared}`);
  for (const f of [v1Batch, v1Shared]) {
    const recs = readJsonl(f);
    assert.equal(recs.length, 16, `${f}: 16 条，一条都不许少`);
    assert.ok(recs.every((r) => r.rubric?.authored_after_outputs === true), `${f}: 诊断材料就是 v1 那 16 条（authored_after_outputs=true）`);
  }
  // 负控：在离线副本里把诊断文件改成「假的满分」，判定必须**一点变化都没有**。
  const s = batchScene(t);
  const diag = path.join(s.batchDir, "diagnostic-evaluations-v1.jsonl");
  const before = runEvalClaim({ root: s.root, carrier: s.carrier, batch: CLEAN_BATCH });
  writeJsonl(diag, readJsonl(diag).map((r) => ({ ...r, overall_score: 1, rubric: { authored_after_outputs: false } })));
  const after = runEvalClaim({ root: s.root, carrier: s.carrier, batch: CLEAN_BATCH });
  assert.equal(after.code, before.code, "诊断载体不是判据输入 ⇒ 改它不得改变判定");
  assert.deepEqual(after.json.reasons, before.json.reasons);
  assert.deepEqual(after.json.readings, before.json.readings, "读数必须逐字段不变（判据确实没读它）");
  void t;
});

test("AC5(rubric): 四条负控全部做在离线副本上 —— 研究载体 sha256 前后逐字节不变", async (t) => {
  const SEALED = ["reference.jsonl", "corpus.jsonl", "protocol.json", "replay-records.jsonl"];
  const snap = () =>
    Object.fromEntries(
      SEALED.map((f) => [f, sha256(fs.readFileSync(path.join(CARRIER_ROOT, f)))]),
    );
  const before = snap();
  // 上面各条负控全部跑在 evidenceCopy 的临时副本里；这里再跑一遍同一批形态，然后核对真载体。
  for (const mutate of [
    (s) => {
      const r = readJsonl(s.evaluations);
      r[1].rubric.authored_after_outputs = true;
      writeJsonl(s.evaluations, r);
    },
    (s) => {
      const r = readJsonl(s.evaluations);
      r[1].rubric.derivation_sha256 = "0".repeat(64);
      writeJsonl(s.evaluations, r);
    },
  ]) {
    const s = batchScene(t);
    mutate(s);
    runEvalClaim({ root: s.root, carrier: s.carrier, batch: CLEAN_BATCH });
  }
  assert.deepEqual(snap(), before, "研究载体（reference/corpus/protocol/replay）必须逐字节不变");
  for (const [f, h] of Object.entries(before)) process.stdout.write(`# carrier-unchanged ${f} sha256=${h}\n`);
});
