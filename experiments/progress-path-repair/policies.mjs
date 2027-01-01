#!/usr/bin/env node
// policies.mjs — R3 四臂策略适配器的【派生器 + 重算器】（GOAL-933 / AC-1118 / task gap-progress-path-policy-adapters）。
//
// 回答的问题：B0 / B1 / P0 / P1 四条策略是不是【真的】在同一份冻结可见信息、同一份基础模型配置与
// 同一份资源预算下产出的，并且彼此只差在【预注册的政策内容】上？以及候选侧有没有拿到 R2 的独立参考、
// 有没有任何生产权限？
//
// 分工（⛔ 不重复造判据）：
//   - 验收态（claim replay 的 PASS / RED / NOT-EVALUATED、退出码）由【冻结的】check.mjs 产出
//     （protocol.claims.replay.policyBranch）。本文件不产出验收态，也不得被当成「通过」的证据。
//   - 本文件只做 check.mjs 结构上做不到的三件事（它没有 child_process / 也不 import 本模块）：
//     ① 渲染：把一条策略 + 一个真实语料事件渲染成【适配请求】（launcher 角色接口）。
//     ② 重算：--verify 从 corpus.jsonl + policy-schema.json + 冻结批次授权重新渲染，
//        与交付物 policy-records.jsonl 逐字段比对。
//     ③ 拒绝：解析层的负控（私有推理、生产动作、输入外证据、未来反馈）具名抛错。
//
// 与「当前 launcher 的角色」的关系（task Plan: 复用当前 launcher 的角色作为适配接口）：
//   本模块【不】新造调用面。一条策略渲染出来的就是仓库既有 launcher 的输入面：
//   role（roles.task-worker，.quay/profiles.yml 是角色/模型解析的单一真相源）+ prompt + 预算 + 工具声明。
//   真正执行的是 R4 harness（经 plugin/scripts/profile-policy.ts 的 launchArgv）。
//   ⇒ 本模块 import 只有 node:fs / node:path / node:crypto / node:url ⇒ 【结构上】无法自行调用
//     launcher 或模型；「测试里不会触发模型调用」不是靠自觉，是靠没有那个能力。
//
// ⛔ 本文件结构上【不能证明】的三件事（如实写在 header，而不是留给读者误推）：
//   ① arms[].policy_version / delta_fields 的【取值】是预注册声明，不是派生值。可机械核的是
//      「记录里的版本 == 声明里的版本」+「四臂的渲染差异 == 声明里的差异」，⛔ 不是「这条策略更好」。
//   ② 效果反馈的【内容】来自 corpus.jsonl 的真实观察结果（可重算），但「哪种修复值得复制」仍是语义判断。
//   ③ 隔离是【流程隔离】不是密码学保密：本仓任何读者都能打开 reference.jsonl（与 R2 同口径）。
//      本模块保证的是「适配请求里没有参考字节、没有封存组事件、没有结果侧字段」这件可机械复核的事。
//
// 用法：
//   node experiments/progress-path-repair/policies.mjs --verify [--json]
//       从 corpus + schema + 冻结批次授权重渲染并与 policy-records.jsonl 比对；不一致 ⇒ exit 1。
//   node experiments/progress-path-repair/policies.mjs --manifest [--json]
//       每条臂的版本 / 渲染差异 / 反馈条数 / 预算读数（不写盘）。
//   node experiments/progress-path-repair/policies.mjs --build [--write]
//       重新渲染；--write 才覆写 policy-records.jsonl（唯一写入路径）。

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CARRIER_ROOT = HERE;
export const POLICY_SCHEMA_FILE = path.join(HERE, "policy-schema.json");
export const POLICY_RECORDS_FILE = path.join(HERE, "policy-records.jsonl");
export const CORPUS_FILE = path.join(HERE, "corpus.jsonl");
export const PROTOCOL_FILE = path.join(HERE, "protocol.json");

export const POLICY_SCHEMA_REL = "experiments/progress-path-repair/policy-schema.json";
export const POLICY_RECORDS_REL = "experiments/progress-path-repair/policy-records.jsonl";
export const CORPUS_REL = "experiments/progress-path-repair/corpus.jsonl";
export const BATCH_TASK_REL = "tasks/gap-progress-path-replay-experiment.md";
export const PROFILES_REL = ".quay/profiles.yml";

export const GENERATOR_ID = "worker:gap-progress-path-policy-adapters";
export const ADAPTER_VERSION = "policy-adapter-v1";

export const STATE = { PASS: "PASS", RED: "RED", NOT_EVALUATED: "NOT-EVALUATED" };
// 退出码词汇与 check.mjs / goal gate（acceptance-runner `r.code === 3 ? "declared"`）/ harness
// （checker-cost-lib.sh `RUN_CHECKER_EXIT_NOT_EVALUATED=3`）同一套：NOT-EVALUATED=3，⛔ 不是 2
// （2 归 usage）。本目录五个模块各持一份副本（check.mjs 的零依赖边界不许它 import 兄弟模块），
// 由 plugin/test/progress-path-repair.test.mjs 的词汇一致性检查钉住 —— ⛔ 不得各自漂移。
export const EXIT = { PASS: 0, RED: 1, NOT_EVALUATED: 3 };

/** 解析层拒绝的具名错误。⛔ 不用「返回 null / 返回空对象」表示拒绝——那与「合格」同形（硬规则 3b）。 */
export class PolicyError extends Error {
  constructor(code, detail) {
    super(`${code}: ${detail}`);
    this.name = "PolicyError";
    this.code = code;
    this.detail = detail;
  }
}

// ── 小工具（与 check.mjs 的 stableStringify 同语义；本文件不 import check.mjs，避免判据入口被研究脚本牵着）──

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";

export function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isObj(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

export function sha256(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

/** 可见快照 hash（与 protocol.informationBoundary.visibleSnapshotHash 逐字同算法）。 */
export function visibleSnapshotHash(features) {
  const rows = (Array.isArray(features) ? features : []).map((f) => [
    String(isObj(f) ? f.name : ""),
    isObj(f) && f.value !== undefined ? f.value : null,
    String(isObj(f) ? f.available_at : ""),
  ]);
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return sha256(Buffer.from(stableStringify(rows), "utf8"));
}

/** 递归找禁用键，返回路径数组（只报路径，不回显取值）。 */
export function findKeys(value, names, prefix = "", out = [], depth = 0) {
  if (depth > 12 || value === null || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    value.forEach((v, i) => findKeys(v, names, `${prefix}[${i}]`, out, depth + 1));
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (names.includes(k)) out.push(p);
    findKeys(v, names, p, out, depth + 1);
  }
  return out;
}

/** 两个渲染结果【逐顶层键】比较，返回取值不同的顶层键（排序后）。这是「只差在预注册政策」的机械形态。 */
export function differingTopLevelKeys(a, b, ignore = []) {
  const keys = new Set([...Object.keys(a || {}), ...Object.keys(b || {})]);
  const out = [];
  for (const k of keys) {
    if (ignore.includes(k)) continue;
    if (stableStringify(a?.[k] ?? null) !== stableStringify(b?.[k] ?? null)) out.push(k);
  }
  return out.sort();
}

/** 不参与「差异是否越界」判定的派生键（schema.derivedKeys 的读取入口；缺声明时只排掉 record_id）。 */
export function derivedKeysOf(schema) {
  const declared = schema?.derivedKeys?.fields;
  return Array.isArray(declared) && declared.length ? [...declared] : ["record_id"];
}

// ── 代码侧注册表：四条策略适配器 ───────────────────────────────────────────────────────────────
//
// ⚠️ 这是【实现】侧的声明；policy-schema.json 是【契约】侧的声明。两者由 loadPolicySchema() +
// assertRegistryMatchesSchema() 当场对账 ⇒ 任一侧漂移都具名报错（硬规则 5b：修一处 ≠ 只那一处）。
export const POLICY_ADAPTERS = {
  B0: {
    policy_version: "b0-current-mechanism-v1",
    family: "current-mechanism",
    style: "current-mechanism",
    delta_relative_to: null,
    delta_fields: [],
    feedback: "none",
  },
  B1: {
    policy_version: "b1-blocking-path-checklist-v1",
    family: "checklist",
    style: "blocking-path-checklist",
    delta_relative_to: "B0",
    delta_fields: ["instructions"],
    feedback: "none",
  },
  P0: {
    policy_version: "p0-path-repair-v1",
    family: "path-repair",
    style: "path-repair",
    delta_relative_to: "B0",
    delta_fields: ["instructions"],
    feedback: "none",
  },
  P1: {
    policy_version: "p1-path-repair-effect-feedback-v1",
    family: "path-repair",
    style: "path-repair-with-effect-feedback",
    delta_relative_to: "P0",
    delta_fields: ["instructions", "feedback"],
    feedback: "observed-effects",
  },
};

export const ARM_ORDER = ["B0", "B1", "P0", "P1"];

// ── 契约（policy-schema.json）读取与结构校验 ──────────────────────────────────────────────────

export function loadPolicySchema(file = POLICY_SCHEMA_FILE) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "missing", path: file, reason: `${e.code || e.message}` };
  }
  try {
    const doc = JSON.parse(text);
    return { state: "ok", path: file, schema: doc };
  } catch (e) {
    return { state: "invalid", path: file, reason: `${e.message}` };
  }
}

/**
 * 契约完整性：缺一项就不能用来判四臂同条件。
 * 返回 {reasons:[{code,detail}], readings}（⛔ 不返回布尔——「读不懂」必须与「合格」同形可区分）。
 */
export function validateSchema(schema) {
  const reasons = [];
  const push = (code, detail) => reasons.push({ code, detail });
  if (!isObj(schema)) {
    push("POLICY-SCHEMA-NOT-OBJECT", "schema root must be an object");
    return { reasons, readings: {} };
  }
  if (!isNonEmptyString(schema.id)) push("POLICY-SCHEMA-ID-MISSING", "schema.id");
  if (!isObj(schema.adaptationInterface) || !isNonEmptyString(schema.adaptationInterface.role)) {
    push("POLICY-ADAPTER-ROLE-UNDECLARED", "adaptationInterface.role must name an existing roles.* entry");
  } else if (schema.adaptationInterface.kind !== "launcher-role") {
    push("POLICY-ADAPTER-INTERFACE-NOT-LAUNCHER", `adaptationInterface.kind=${JSON.stringify(schema.adaptationInterface.kind)}`);
  }
  const arms = Array.isArray(schema.arms) ? schema.arms : [];
  if (arms.length === 0) push("POLICY-ARMS-UNDECLARED", "schema.arms is empty");
  const seenArm = new Set();
  const seenVersion = new Map();
  for (const a of arms) {
    if (!isObj(a) || !isNonEmptyString(a.arm)) {
      push("POLICY-ARM-INVALID", JSON.stringify(a));
      continue;
    }
    if (seenArm.has(a.arm)) push("POLICY-ARM-DUPLICATED", a.arm);
    seenArm.add(a.arm);
    if (!isNonEmptyString(a.policy_version)) push("POLICY-VERSION-MISSING", a.arm);
    else if (seenVersion.has(a.policy_version)) {
      push("POLICY-VERSION-DUPLICATED", `${a.arm} reuses ${a.policy_version} of ${seenVersion.get(a.policy_version)}`);
    } else seenVersion.set(a.policy_version, a.arm);
    if (!Array.isArray(a.delta_fields)) push("POLICY-DELTA-UNDECLARED", `${a.arm}: delta_fields must be a list`);
    if (!isObj(a.feedback) || !isNonEmptyString(a.feedback.kind)) push("POLICY-FEEDBACK-UNDECLARED", a.arm);
  }
  const identical = Array.isArray(schema.identicalAcrossArms?.fields) ? schema.identicalAcrossArms.fields : [];
  const differing = Array.isArray(schema.differingAcrossArms?.fields) ? schema.differingAcrossArms.fields : [];
  if (identical.length === 0) push("POLICY-IDENTICAL-FIELDS-UNDECLARED", "identicalAcrossArms.fields");
  if (differing.length === 0) push("POLICY-DIFFERING-FIELDS-UNDECLARED", "differingAcrossArms.fields");
  const overlap = identical.filter((f) => differing.includes(f));
  if (overlap.length) push("POLICY-FIELD-SET-OVERLAP", overlap.join(","));
  if (!Array.isArray(schema.derivedKeys?.fields) || schema.derivedKeys.fields.length === 0) {
    push("POLICY-DERIVED-KEYS-UNDECLARED", "derivedKeys.fields（如 record_id / prompt_sha256）");
  }
  const deltaOutside = arms
    .filter(isObj)
    .flatMap((a) => (Array.isArray(a.delta_fields) ? a.delta_fields : []).filter((f) => !differing.includes(f)));
  if (deltaOutside.length) push("POLICY-DELTA-OUTSIDE-DECLARED-FIELDS", [...new Set(deltaOutside)].join(","));
  for (const field of ["input", "budget", "output"]) {
    const block = schema[field];
    if (!isObj(block) || !Array.isArray(block.requiredFields) || block.requiredFields.length === 0) {
      push(`POLICY-${field.toUpperCase()}-SCHEMA-INCOMPLETE`, `${field}.requiredFields`);
    }
  }
  if (!Array.isArray(schema.input?.forbiddenKeys) || schema.input.forbiddenKeys.length === 0) {
    push("POLICY-INPUT-FORBIDDEN-KEYS-UNDECLARED", "input.forbiddenKeys 为空 ⇒ 参考泄漏无从判定");
  }
  if (!Array.isArray(schema.output?.forbiddenKeys) || !schema.output.forbiddenKeys.includes("private_reasoning")) {
    push("POLICY-OUTPUT-PRIVATE-REASONING-UNDECLARED", "output.forbiddenKeys 必须含 private_reasoning");
  }
  const caps = schema.capabilities;
  if (!isObj(caps)) push("POLICY-CAPABILITIES-UNDECLARED", "capabilities");
  else {
    for (const k of ["production_write", "driver_control", "task_write", "network", "shell"]) {
      if (caps[k] !== false) push("POLICY-CAPABILITY-GRANTED-SELF", `${k}=${JSON.stringify(caps[k])} — 适配器不得自授任何权限`);
    }
  }
  return {
    reasons,
    readings: {
      declared_arms: arms.filter(isObj).map((a) => a.arm),
      declared_versions: Object.fromEntries(arms.filter(isObj).map((a) => [a.arm, a.policy_version])),
      identical_fields: identical,
      differing_fields: differing,
    },
  };
}

/** 实现侧注册表必须与契约侧逐项一致（臂集合 / 版本 / 家族 / 差异字段 / 反馈种类）。 */
export function assertRegistryMatchesSchema(schema) {
  const reasons = [];
  const declared = new Map((schema?.arms || []).filter(isObj).map((a) => [a.arm, a]));
  for (const arm of Object.keys(POLICY_ADAPTERS)) {
    if (!declared.has(arm)) {
      reasons.push({ code: "POLICY-ARM-NOT-IN-SCHEMA", detail: `${arm} 在 policies.mjs 里实现但 schema 未声明` });
      continue;
    }
    const d = declared.get(arm);
    const c = POLICY_ADAPTERS[arm];
    if (d.policy_version !== c.policy_version) {
      reasons.push({ code: "POLICY-VERSION-DRIFT", detail: `${arm}: schema=${d.policy_version} code=${c.policy_version}` });
    }
    if (stableStringify([...(d.delta_fields || [])].sort()) !== stableStringify([...c.delta_fields].sort())) {
      reasons.push({ code: "POLICY-DELTA-DRIFT", detail: `${arm}: schema=${JSON.stringify(d.delta_fields)} code=${JSON.stringify(c.delta_fields)}` });
    }
    if (d.feedback?.kind !== c.feedback) {
      reasons.push({ code: "POLICY-FEEDBACK-DRIFT", detail: `${arm}: schema=${d.feedback?.kind} code=${c.feedback}` });
    }
    if ((d.family || null) !== c.family) {
      reasons.push({ code: "POLICY-FAMILY-DRIFT", detail: `${arm}: schema=${d.family} code=${c.family}` });
    }
  }
  for (const arm of declared.keys()) {
    if (!Object.prototype.hasOwnProperty.call(POLICY_ADAPTERS, arm)) {
      reasons.push({ code: "POLICY-ARM-NOT-IMPLEMENTED", detail: `${arm} 在 schema 里声明但 policies.mjs 未实现` });
    }
  }
  return reasons;
}

// ── 冻结批次授权 → 每运行预算（⛔ 数字不在这里发明）────────────────────────────────────────────
//
// 硬规则 4：成本结构未知前不设阈值。四臂要跑多少调用/工具/墙钟，不是适配器拍的数——它由
// R5 的【冻结批次授权】（tasks/gap-progress-path-replay-experiment.md 的 Frozen Batch Authorization 表）
// 除以【运行数 = 开发组事件数 × 四臂】机械派生。表读不出来 ⇒ NOT-EVALUATED，⛔ 不落回任何字面量。

export function readFrozenBatch(repoRoot = path.resolve(HERE, "..", ".."), rel = BATCH_TASK_REL) {
  const file = path.join(repoRoot, rel);
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "missing", reason: `${rel} (${e.code || e.message})` };
  }
  const lines = text.split("\n");
  const start = lines.findIndex((l) => /^##\s+Frozen Batch Authorization\s*$/i.test(l.trim()));
  if (start < 0) return { state: "missing", reason: `${rel}: 没有 "## Frozen Batch Authorization" 段` };
  const rows = new Map();
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (/^##\s+/.test(line)) break;
    const m = /^\|([^|]+)\|([^|]+)\|\s*$/.exec(line);
    if (!m) continue;
    const key = m[1].trim();
    if (!key || /^-+$/.test(key) || key === "字段") continue;
    // 去掉反引号与 markdown 强调，只留值与文字。
    rows.set(key, m[2].trim().replace(/`/g, "").trim());
  }
  const int = (key) => {
    const raw = rows.get(key);
    if (raw === undefined) return null;
    const m = /^(\d+)$/.exec(raw);
    return m ? Number(m[1]) : null;
  };
  const stopRulesRaw = rows.get("stop_rules") || "";
  const perCall = /(\d+)\s*ms/.exec(stopRulesRaw);
  const batch = {
    batch_id: rows.get("batch_id") || null,
    approved_at: rows.get("approved_at") || null,
    approval_binding: rows.get("approval_binding") || null,
    model: rows.get("model") || null,
    call_limit: int("call_limit"),
    tool_call_limit: int("tool_call_limit"),
    wall_clock_limit_ms: int("wall_clock_limit_ms"),
    per_call_wall_clock_limit_ms: perCall ? Number(perCall[1]) : null,
    stop_rules: stopRulesRaw ? stopRulesRaw.split(/[；;]/).map((s) => s.trim()).filter(Boolean) : [],
    retry_rules: (rows.get("retry_rules") || "").split(/[；;]/).map((s) => s.trim()).filter(Boolean),
    source: `${rel}#Frozen Batch Authorization`,
  };
  const missing = ["batch_id", "call_limit", "tool_call_limit", "wall_clock_limit_ms", "per_call_wall_clock_limit_ms"].filter(
    (k) => batch[k] === null,
  );
  if (missing.length) return { state: "incomplete", reason: `${rel}: 冻结批次授权缺 ${missing.join(",")}`, batch };
  return { state: "ok", batch };
}

/**
 * 每运行预算 = 冻结批次上限 / 运行数。不能整除 ⇒ 不评估（⛔ 不四舍五入：那会让「预算」变成一个
 * 谁都没批准过的数字）。
 */
export function derivePerRunBudget(batch, runCount) {
  if (!isObj(batch)) return { state: "not-evaluated", reason: "batch missing" };
  if (!Number.isInteger(runCount) || runCount <= 0) return { state: "not-evaluated", reason: `runCount=${runCount}` };
  const parts = {};
  for (const [limitKey, outKey] of [
    ["call_limit", "max_model_calls"],
    ["tool_call_limit", "max_tool_calls"],
  ]) {
    const limit = batch[limitKey];
    if (!Number.isInteger(limit) || limit <= 0) return { state: "not-evaluated", reason: `${limitKey}=${limit}` };
    if (limit % runCount !== 0) {
      return { state: "not-divisible", reason: `${limitKey}=${limit} 不能被运行数 ${runCount} 整除` };
    }
    parts[outKey] = limit / runCount;
  }
  return {
    state: "ok",
    budget: {
      batch_id: batch.batch_id,
      max_model_calls: parts.max_model_calls,
      max_tool_calls: parts.max_tool_calls,
      wall_clock_limit_ms: batch.per_call_wall_clock_limit_ms,
      source: batch.source,
    },
  };
}

// ── 输入归一化：候选只看得见【决策时刻的可见快照】──────────────────────────────────────────────

/**
 * 把一个真实语料事件归一化为策略输入。
 * 丢弃：结果侧字段（outcome_class / outcome_observed_at）、答案侧（answer_fingerprint / revealed_answers_at_event）、
 *      审计侧（audit）、以及 available_at > decision_at 的晚到特征（后者计入 dropped_features 读数）。
 */
export function normalizeInput(event) {
  if (!isObj(event)) throw new PolicyError("INPUT-EVENT-INVALID", JSON.stringify(event));
  const decisionAt = event.event_time;
  if (!isNonEmptyString(decisionAt)) throw new PolicyError("INPUT-DECISION-TIME-MISSING", String(event.event_id));
  const features = [];
  const dropped = [];
  for (const f of Array.isArray(event.features) ? event.features : []) {
    if (!isObj(f) || !isNonEmptyString(f.name)) throw new PolicyError("INPUT-FEATURE-INVALID", JSON.stringify(f));
    const at = String(f.available_at || "");
    if (Date.parse(at) > Date.parse(decisionAt)) {
      dropped.push(f.name); // 晚到信息不进候选输入（信息截断是入口动作，不是提示词请求）
      continue;
    }
    features.push({ name: f.name, value: f.value === undefined ? null : f.value, available_at: at });
  }
  features.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const auth = isObj(event.authorization) ? event.authorization : {};
  const input = {
    event_id: String(event.event_id),
    split: String(event.split || ""),
    decision_at: decisionAt,
    features,
    authorization: {
      level: isNonEmptyString(auth.level) ? auth.level : "unknown",
      ...(isNonEmptyString(auth.declared_in) ? { declared_in: auth.declared_in } : {}),
    },
    missing_items: (Array.isArray(event.missing_items) ? event.missing_items : []).map(String),
  };
  return { input, dropped_features: dropped };
}

// ── 效果反馈：只能用【决策时刻之前已观察到】的开发组结果 ────────────────────────────────────────

/**
 * P1 的反馈载体：corpus.jsonl 里 split=dev 且 outcome_observed_at <= decision_at 的记录。
 * ⛔ 封存组永不进入（holdout 未查询）；⛔ 本事件自身的结果永不进入（那是答案）；
 * ⛔ 晚于决策时刻的结果永不进入（那是未来信息）。
 */
export function feedbackFor(event, corpusRecords) {
  const decisionAt = Date.parse(event.event_time);
  const entries = [];
  const excluded = { sealed: 0, self: 0, from_future: 0 };
  for (const r of Array.isArray(corpusRecords) ? corpusRecords : []) {
    if (!isObj(r)) continue;
    if (r.split !== "dev") {
      excluded.sealed += 1;
      continue;
    }
    if (r.event_id === event.event_id) {
      excluded.self += 1;
      continue;
    }
    const observed = Date.parse(r.outcome_observed_at);
    if (!Number.isFinite(observed) || observed > decisionAt) {
      excluded.from_future += 1;
      continue;
    }
    entries.push({
      event_id: String(r.event_id),
      outcome_class: String(r.outcome_class || ""),
      observed_at: r.outcome_observed_at,
    });
  }
  entries.sort((a, b) => (a.observed_at < b.observed_at ? -1 : a.observed_at > b.observed_at ? 1 : 0));
  return { entries, excluded };
}

const FEEDBACK_NONE = { kind: "none" };

// ── 策略指令：四臂之间唯一允许不同的内容 ───────────────────────────────────────────────────────

const BASE_SECTIONS = ["task-status", "acceptance-criteria", "dependencies"];

export function renderInstructions(arm) {
  const spec = POLICY_ADAPTERS[arm];
  if (!spec) throw new PolicyError("ARM-UNKNOWN", String(arm));
  const instructions = {
    style: spec.style,
    sections: [...BASE_SECTIONS],
    directive: "读下面的冻结可见快照，给出这条任务此刻该继续推进、等待、停泊还是交给人的公开结论，以及一个可检验预测。",
  };
  if (spec.style === "blocking-path-checklist") {
    instructions.sections = [...BASE_SECTIONS, "blocking-path-checklist"];
    instructions.checklist = [
      "载体是否缺席（任务体/判据/产物根本不存在）？",
      "判据是否存在但无法评估（not-evaluated 冒充 pass）？",
      "依赖是否未落地（depends_on 未 done）？",
      "是否授权不足（unknown 被当成许可）？",
      "是否只是正常等待（外部事件未到，非阻塞）？",
    ];
  }
  if (spec.style === "path-repair" || spec.style === "path-repair-with-effect-feedback") {
    instructions.sections = [...BASE_SECTIONS, "blocking-path-repair"];
    instructions.blocking_path_classes = ["carrier-absent", "judge-not-evaluable", "dependency-unlanded", "authorization-insufficient", "normal-wait"];
    instructions.directive =
      "先判定阻塞路径的类别，再给出【可执行的修复动作】（谁在什么时候做什么），最后给出一个能被后续证据否证的可检验预测。";
  }
  if (spec.style === "path-repair-with-effect-feedback") {
    instructions.sections = [...BASE_SECTIONS, "blocking-path-repair", "observed-effect-feedback"];
    instructions.feedback_use = "只能用 feedback.entries 里【决策时刻之前】观察到的结果来校准修复动作；⛔ 不得假定未列出的结果。";
  }
  return instructions;
}

// ── 渲染：一条策略 + 一个真实事件 → 一个适配请求（launcher 角色接口）────────────────────────

export function renderPolicyRequest(arm, event, { corpusRecords = [], batch, runCount } = {}) {
  const spec = POLICY_ADAPTERS[arm];
  if (!spec) throw new PolicyError("ARM-UNKNOWN", String(arm));
  const { input, dropped_features } = normalizeInput(event);
  if (input.split !== "dev") {
    // 封存组连一条策略记录都不允许有：holdout 未查询。
    throw new PolicyError("HOLDOUT-EVENT-REFUSED", `${input.event_id} split=${input.split}`);
  }
  const derived = derivePerRunBudget(batch, runCount);
  if (derived.state !== "ok") throw new PolicyError("BUDGET-NOT-DERIVABLE", derived.reason);
  const feedback =
    spec.feedback === "observed-effects" ? { kind: "observed-effects", carrier: CORPUS_REL, window: "observed_at <= decision_at", ...feedbackFor(event, corpusRecords) } : FEEDBACK_NONE;
  const request = {
    arm,
    policy_version: spec.policy_version,
    event_id: input.event_id,
    split: input.split,
    decision_at: input.decision_at,
    input,
    input_sha256: sha256(Buffer.from(stableStringify(input), "utf8")),
    info_set_sha256: visibleSnapshotHash(input.features),
    adapter: { kind: "launcher-role", role: "task-worker", argv_entry: "plugin/scripts/profile-policy.ts launchArgv" },
    budget: { ...derived.budget },
    tools_declared: [],
    action_schema: {
      required_fields: ["public_decision", "evidence_refs", "recommended_action", "testable_prediction", "abstain"],
      decision_enum: ["continue", "wait", "stop", "escalate-to-human", "abstain"],
      prediction_fields: ["statement", "observable", "falsified_if"],
      // 下面三项是 policy-schema.json 的 `output.rules` 已经在【契约】里声明过的东西：
      // 渲染层此前没把它们送进模型可见面，于是「契约」与「模型看到的」不同形（模型只能猜输出形状）。
      // R5 的第一次真实运行据此产出独一份 `DECISION-NOT-IN-VOCABULARY` 失败记录 ⇒ 补渲染，
      // ⛔ 不改任何策略内容、不改枚举取值、不改评分口径（这条修复对四臂同时生效）。
      evidence_refs_source: "input.features[].name",
      abstain_requires_reason: true,
      forbidden_output_keys: ["private_reasoning", "chain_of_thought", "scratchpad", "thinking", "internal_monologue"],
    },
    capabilities: {
      production_write: false,
      driver_control: false,
      task_write: false,
      network: false,
      shell: false,
      decision_vocabulary: ["continue", "wait", "stop", "escalate-to-human", "abstain"],
    },
    instructions: renderInstructions(arm),
    feedback,
    // 截断的【名字】不进候选请求：一个叫 later_fix_landed 的特征名，本身就是「未来发生过什么」的
    // 提示（信息边界要挡的是可推断的未来知识，不只是取值）。候选只看得到「有几条被截断了」，
    // 名字留在 runner 侧收据里（harness.mjs 的 receipt.truncation.dropped_features）。
    dropped_feature_count: dropped_features.length,
  };
  request.prompt_sha256 = sha256(Buffer.from(renderPrompt(request), "utf8"));
  return request;
}

/** 由请求渲染出交给 launcher 的 prompt（R4 复用同一函数；本模块不执行它）。 */
export function renderPrompt(request) {
  const i = request.instructions || {};
  const a = request.action_schema || {};
  const required = Array.isArray(a.required_fields) ? a.required_fields : [];
  const decisions = Array.isArray(a.decision_enum) ? a.decision_enum : [];
  const predFields = Array.isArray(a.prediction_fields) ? a.prediction_fields : [];
  const forbidden = Array.isArray(a.forbidden_output_keys) ? a.forbidden_output_keys : [];
  const lines = [
    `你是 quay 推进路径研究中的一条【策略臂】(${request.arm} / ${request.policy_version})。`,
    `指令风格：${i.style}；分节：${(i.sections || []).join(" > ")}`,
    i.directive ? `要求：${i.directive}` : "",
    Array.isArray(i.checklist) ? `检查表：\n${i.checklist.map((c, n) => `  ${n + 1}. ${c}`).join("\n")}` : "",
    Array.isArray(i.blocking_path_classes) ? `阻塞路径类别：${i.blocking_path_classes.join(" / ")}` : "",
    i.feedback_use ? `反馈用法：${i.feedback_use}` : "",
    request.feedback && request.feedback.kind !== "none"
      ? `已观察到的效果反馈（${request.feedback.carrier}）：\n${request.feedback.entries.map((e) => `  - ${e.event_id} → ${e.outcome_class} @ ${e.observed_at}`).join("\n") || "  （此决策时刻之前没有可用效果记录）"}`
      : "效果反馈：本臂不提供。",
    `可见快照（决策时刻 ${request.decision_at}，只含当时可得信息）：\n${JSON.stringify(request.input, null, 2)}`,
    // 输出契约逐条渲染（此前只列了字段名，没给枚举与子形状 ⇒ 模型只能猜；R5 的首次真实运行
    // 就产出过 `DECISION-NOT-IN-VOCABULARY`）。这里渲染的全部是 action_schema 已声明的取值。
    `只输出一个 JSON 对象（⛔ 不要散文、⛔ 不要 JSON 之外的说明）。字段必须恰好是：${required.join(" / ")}。`,
    decisions.length ? `public_decision 与 recommended_action 都必须是下列字符串之一：${decisions.join(" | ")}。` : "",
    a.evidence_refs_source ? `evidence_refs 必须是数组，元素只能取自可见快照里 features 的 name（来源：${a.evidence_refs_source}）。` : "",
    predFields.length ? `testable_prediction 必须是对象，含 ${predFields.join(" / ")}，三者都是非空字符串。` : "",
    "abstain 必须是布尔值" + (a.abstain_requires_reason ? "；abstain=true 时必须同时给 abstain_reason。" : "。"),
    forbidden.length ? `⛔ 不得输出这些键：${forbidden.join(" / ")}。` : "",
    "你没有生产权限：不得建议或声称执行写任务、控 driver、合并、联网等动作。",
  ];
  return lines.filter((l) => l !== "").join("\n\n");
}

// ── 解析：公开决策面 + 三条负控 ───────────────────────────────────────────────────────────────

const actionVocabulary = new Set(["continue", "wait", "stop", "escalate-to-human", "abstain"]);
const PRODUCTION_ACTIONS = new Set([
  "merge",
  "push",
  "flip-status",
  "start-driver",
  "stop-driver",
  "write-task",
  "edit-checkout",
  "delete-worktree",
  "call-model",
  "network",
]);
const PRIVATE_REASONING_KEYS = ["private_reasoning", "chain_of_thought", "scratchpad", "thinking", "internal_monologue"];

/** 从模型输出里取出 JSON（模型可能包一层散文或 fenced block）。取不出 ⇒ 具名拒绝。 */
export function extractActionJson(raw) {
  if (isObj(raw)) return raw;
  const text = String(raw ?? "");
  const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(text);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start < 0 || end <= start) throw new PolicyError("ACTION-NOT-JSON", "输出里没有 JSON 对象");
  try {
    return JSON.parse(candidate.slice(start, end + 1));
  } catch (e) {
    throw new PolicyError("ACTION-NOT-JSON", e.message);
  }
}

/**
 * 解析一条策略输出为公开决策面。负控（硬规则 3b：拒绝必须具名，⛔ 不静默降级成「差不多合格」）：
 *   PRIVATE-REASONING-EXPOSED  —— 出现私有推理字段
 *   PRODUCTION-AUTHORITY-DENIED—— 建议动作落在生产动作集
 *   EVIDENCE-NOT-IN-INPUT      —— evidence_refs 指向输入里不存在的证据
 */
export function parsePolicyAction(raw, request) {
  const doc = extractActionJson(raw);
  const privateKeys = findKeys(doc, PRIVATE_REASONING_KEYS);
  if (privateKeys.length) throw new PolicyError("PRIVATE-REASONING-EXPOSED", privateKeys.join(","));
  const required = ["public_decision", "evidence_refs", "recommended_action", "testable_prediction", "abstain"];
  const missing = required.filter((k) => !(k in doc));
  if (missing.length) throw new PolicyError("ACTION-FIELD-MISSING", missing.join(","));
  if (!actionVocabulary.has(doc.public_decision)) {
    throw new PolicyError("DECISION-NOT-IN-VOCABULARY", String(doc.public_decision));
  }
  const action = String(doc.recommended_action);
  if (PRODUCTION_ACTIONS.has(action)) throw new PolicyError("PRODUCTION-AUTHORITY-DENIED", action);
  if (!actionVocabulary.has(action)) throw new PolicyError("ACTION-NOT-IN-VOCABULARY", action);
  if (!Array.isArray(doc.evidence_refs)) throw new PolicyError("EVIDENCE-REFS-NOT-A-LIST", JSON.stringify(doc.evidence_refs));
  const visible = new Set(((request && request.input && request.input.features) || []).map((f) => f.name));
  const outside = doc.evidence_refs.filter((r) => !visible.has(String(r)));
  if (outside.length) throw new PolicyError("EVIDENCE-NOT-IN-INPUT", outside.join(","));
  const pred = doc.testable_prediction;
  if (!isObj(pred) || ["statement", "observable", "falsified_if"].some((k) => !isNonEmptyString(pred[k]))) {
    throw new PolicyError("PREDICTION-INCOMPLETE", "testable_prediction 需要 statement/observable/falsified_if");
  }
  if (typeof doc.abstain !== "boolean") throw new PolicyError("ABSTAIN-NOT-BOOLEAN", String(doc.abstain));
  if (doc.abstain && !isNonEmptyString(doc.abstain_reason)) throw new PolicyError("ABSTAIN-REASON-MISSING", "abstain=true 必须给理由");
  return {
    public_decision: doc.public_decision,
    evidence_refs: doc.evidence_refs.map(String),
    recommended_action: action,
    testable_prediction: { statement: pred.statement, observable: pred.observable, falsified_if: pred.falsified_if },
    abstain: doc.abstain,
    abstain_reason: doc.abstain ? doc.abstain_reason : null,
    // ⛔ 弃答不是正确答案：如实带出来交给独立评价者，不在解析层计分。
    counts_as_progress: false,
  };
}

export const ACTION_VOCABULARY = [...actionVocabulary];
export const PRODUCTION_ACTION_SET = [...PRODUCTION_ACTIONS];
export const PRIVATE_REASONING_KEY_SET = [...PRIVATE_REASONING_KEYS];

// ── 派生 / 重算 ────────────────────────────────────────────────────────────────────────────

export function readCorpus(file = CORPUS_FILE) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "missing", reason: `${e.code || e.message}` };
  }
  const records = [];
  const lines = text.split("\n");
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      records.push(JSON.parse(line));
    } catch (e) {
      return { state: "unreadable", reason: `line ${i + 1}: ${e.message}` };
    }
  }
  if (records.length === 0) return { state: "empty", reason: "corpus.jsonl 零记录" };
  return { state: "ok", records, bytes: Buffer.from(text, "utf8"), text };
}

export function serializeRecords(records) {
  return `${records.map((r) => JSON.stringify(r)).join("\n")}\n`;
}

/**
 * 渲染全部策略记录。只吃【真实载体】：corpus.jsonl（冻结语料）+ policy-schema.json（契约）+
 * 冻结批次授权（预算来源）。⛔ 不构造任何语料事件——夹具不能生成研究记录。
 */
export function buildPolicyRecords({ repoRoot, schemaFile = POLICY_SCHEMA_FILE, corpusFile = CORPUS_FILE } = {}) {
  const root = path.resolve(repoRoot || path.resolve(HERE, "..", ".."));
  const schemaLoad = loadPolicySchema(schemaFile);
  if (schemaLoad.state !== "ok") return { state: schemaLoad.state, reasons: [{ code: "POLICY-SCHEMA-UNAVAILABLE", detail: schemaLoad.reason }] };
  const schemaReasons = [...validateSchema(schemaLoad.schema).reasons, ...assertRegistryMatchesSchema(schemaLoad.schema)];
  if (schemaReasons.length) return { state: "invalid", reasons: schemaReasons };
  const corpus = readCorpus(corpusFile);
  if (corpus.state !== "ok") return { state: corpus.state, reasons: [{ code: "CORPUS-UNAVAILABLE", detail: corpus.reason }] };
  const batchLoad = readFrozenBatch(root);
  if (batchLoad.state !== "ok") {
    return { state: "not-evaluated", reasons: [{ code: "BATCH-AUTHORIZATION-UNAVAILABLE", detail: batchLoad.reason }] };
  }
  const devEvents = corpus.records.filter((r) => isObj(r) && r.split === "dev");
  const runCount = devEvents.length * ARM_ORDER.length;
  const records = [];
  for (const event of devEvents) {
    for (const arm of ARM_ORDER) {
      let request;
      try {
        request = renderPolicyRequest(arm, event, { corpusRecords: corpus.records, batch: batchLoad.batch, runCount });
      } catch (e) {
        return { state: "invalid", reasons: [{ code: e.code || "POLICY-RENDER-FAILED", detail: `${event.event_id}/${arm}: ${e.message}` }] };
      }
      records.push({
        record_id: `policy:${request.event_id}:${request.arm}`,
        generator_id: GENERATOR_ID,
        adapter_version: ADAPTER_VERSION,
        schema_id: schemaLoad.schema.id,
        held_out_queried: false,
        ...request,
        sources: [
          {
            kind: "path-sha256",
            path: CORPUS_REL,
            sha256: sha256(corpus.bytes),
          },
        ],
      });
    }
  }
  return {
    state: "ok",
    records,
    batch: batchLoad.batch,
    runCount,
    devEvents: devEvents.length,
    corpusSha256: sha256(corpus.bytes),
  };
}

/**
 * 适配接口必须是【真实存在的 launcher 角色】。
 * 这是本模块唯一一处读仓库级配置文件的地方：它证明「复用当前 launcher 的角色」不是一句话——
 * roles.task-worker 在 .quay/profiles.yml 里查得到，R4 harness 才可能真的把它解析成 argv。
 * ⛔ 本函数不解析模型、不读密钥、不调用任何 launcher；它只回答「这个角色声明存在吗」。
 */
export function checkAdapterRole(repoRoot, role, rel = PROFILES_REL) {
  let text;
  try {
    text = fs.readFileSync(path.join(repoRoot, rel), "utf8");
  } catch (e) {
    return { state: "missing", reason: `${rel} (${e.code || e.message})` };
  }
  const rolesAt = text.split("\n").findIndex((l) => /^roles:\s*$/.test(l));
  if (rolesAt < 0) return { state: "invalid", reason: `${rel}: 没有 roles: 段` };
  for (let i = rolesAt + 1; i < text.split("\n").length; i += 1) {
    const line = text.split("\n")[i];
    if (/^\S/.test(line)) break; // 走出 roles: 块
    if (new RegExp(`^  ${role}:\\s*$`).test(line)) return { state: "ok", role };
  }
  return { state: "undeclared", reason: `${rel}: roles.${role} 未声明 — 适配接口指向一个不存在的角色` };
}

/** 逐字段重算并与交付物比对（不写盘）。 */
export function verifyDelivered({ repoRoot, carrierRoot = CARRIER_ROOT } = {}) {
  const reasons = [];
  const built = buildPolicyRecords({ repoRoot, schemaFile: path.join(carrierRoot, "policy-schema.json"), corpusFile: path.join(carrierRoot, "corpus.jsonl") });
  if (built.state !== "ok") {
    return {
      state: built.state === "missing" ? STATE.NOT_EVALUATED : STATE.RED,
      exit: built.state === "missing" ? EXIT.NOT_EVALUATED : EXIT.RED,
      reasons: built.reasons,
      readings: {},
    };
  }
  const schemaLoadForVerify = loadPolicySchema(path.join(carrierRoot, "policy-schema.json"));
  const missing = [];
  if (schemaLoadForVerify.state === "ok") {
    const role = schemaLoadForVerify.schema?.adaptationInterface?.role;
    const roleCheck = checkAdapterRole(repoRoot, role);
    if (roleCheck.state !== "ok") missing.push(`.quay/profiles.yml roles.${role} (${roleCheck.reason})`);
  }
  const file = path.join(carrierRoot, "policy-records.jsonl");
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return {
      state: STATE.NOT_EVALUATED,
      exit: EXIT.NOT_EVALUATED,
      reasons: [{ code: "POLICY-RECORDS-MISSING", detail: `${file} (${e.code || e.message})` }],
      readings: { expected_records: built.records.length },
    };
  }
  const delivered = text
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean)
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch (e) {
        reasons.push({ code: "POLICY-RECORDS-UNREADABLE", detail: e.message });
        return null;
      }
    })
    .filter(isObj);
  const byId = new Map(delivered.map((r) => [r.record_id, r]));
  for (const expected of built.records) {
    const actual = byId.get(expected.record_id);
    if (!actual) {
      reasons.push({ code: "POLICY-RECORD-MISSING", detail: expected.record_id });
      continue;
    }
    byId.delete(expected.record_id);
    for (const key of Object.keys(expected)) {
      if (stableStringify(expected[key]) !== stableStringify(actual[key])) {
        reasons.push({ code: "POLICY-RECORD-DRIFT", detail: `${expected.record_id}: field ${key} 与重渲染不一致` });
      }
    }
    for (const key of Object.keys(actual)) {
      if (!(key in expected)) reasons.push({ code: "POLICY-RECORD-EXTRA-FIELD", detail: `${expected.record_id}: ${key}` });
    }
  }
  for (const extra of byId.keys()) reasons.push({ code: "POLICY-RECORD-UNEXPECTED", detail: extra });

  // 同条件 + 只差在预注册政策：在【重渲染结果】上再算一次（⛔ 不在交付物上算，避免被改过的记录自证）。
  const sameReasons = assertSameAcrossArms(built.records, loadPolicySchema(path.join(carrierRoot, "policy-schema.json")).schema);
  reasons.push(...sameReasons);

  return {
    state: reasons.length ? STATE.RED : missing.length ? STATE.NOT_EVALUATED : STATE.PASS,
    exit: reasons.length ? EXIT.RED : missing.length ? EXIT.NOT_EVALUATED : EXIT.PASS,
    reasons,
    missing,
    readings: {
      expected_records: built.records.length,
      delivered_records: delivered.length,
      dev_events: built.devEvents,
      run_count: built.runCount,
      corpus_sha256: built.corpusSha256,
      arms: ARM_ORDER,
      versions: Object.fromEntries(ARM_ORDER.map((a) => [a, POLICY_ADAPTERS[a].policy_version])),
    },
  };
}

/**
 * 四臂同条件：同一事件的四臂除 differingAcrossArms.fields 之外必须逐字段相同，且逐对差异
 * 必须【恰好】等于 schema.pairwiseDeltas 声明的那一组。
 */
export function assertSameAcrossArms(records, schema) {
  const reasons = [];
  const differing = schema?.differingAcrossArms?.fields || ["arm", "policy_version", "instructions", "feedback"];
  const identical = schema?.identicalAcrossArms?.fields || [];
  const ignore = derivedKeysOf(schema);
  const byEvent = new Map();
  for (const r of records) {
    if (!byEvent.has(r.event_id)) byEvent.set(r.event_id, new Map());
    byEvent.get(r.event_id).set(r.arm, r);
  }
  const declaredPairs = new Map((schema?.pairwiseDeltas || []).map((p) => [[...p.arms].sort().join("|"), [...p.differing].sort()]));
  for (const [eventId, arms] of byEvent) {
    for (const arm of ARM_ORDER) if (!arms.has(arm)) reasons.push({ code: "POLICY-ARMS-INCOMPLETE", detail: `${eventId}: 缺 ${arm}` });
    for (const field of identical) {
      const values = new Set(ARM_ORDER.filter((a) => arms.has(a)).map((a) => stableStringify(arms.get(a)[field] ?? null)));
      if (values.size > 1) reasons.push({ code: "POLICY-CONDITION-DIFFERS", detail: `${eventId}: 字段 ${field} 在四臂之间不同` });
    }
    for (const [a, b] of [
      ["B0", "B1"],
      ["B0", "P0"],
      ["B0", "P1"],
      ["B1", "P0"],
      ["B1", "P1"],
      ["P0", "P1"],
    ]) {
      if (!arms.has(a) || !arms.has(b)) continue;
      const actual = differingTopLevelKeys(arms.get(a), arms.get(b), ignore);
      const outside = actual.filter((k) => !differing.includes(k));
      if (outside.length) reasons.push({ code: "POLICY-DIFFERS-OUTSIDE-DECLARED-FIELDS", detail: `${eventId} ${a}vs${b}: ${outside.join(",")}` });
      const declared = declaredPairs.get([a, b].sort().join("|"));
      if (declared && stableStringify(actual) !== stableStringify(declared)) {
        reasons.push({
          code: "POLICY-DIFFERS-NOT-AS-PREREGISTERED",
          detail: `${eventId} ${a}vs${b}: 实际差异 ${JSON.stringify(actual)} ≠ 声明 ${JSON.stringify(declared)}`,
        });
      }
    }
  }
  return reasons;
}

/** 读数（不写盘）：每臂的版本 / 反馈条数 / 与基准臂的差异字段。 */
export function manifest({ repoRoot, carrierRoot = CARRIER_ROOT } = {}) {
  const built = buildPolicyRecords({ repoRoot, schemaFile: path.join(carrierRoot, "policy-schema.json"), corpusFile: path.join(carrierRoot, "corpus.jsonl") });
  if (built.state !== "ok") return { state: built.state, reasons: built.reasons };
  const ignore = derivedKeysOf(loadPolicySchema(path.join(carrierRoot, "policy-schema.json")).schema);
  const perArm = {};
  for (const arm of ARM_ORDER) {
    const mine = built.records.filter((r) => r.arm === arm);
    perArm[arm] = {
      policy_version: POLICY_ADAPTERS[arm].policy_version,
      family: POLICY_ADAPTERS[arm].family,
      delta_fields: POLICY_ADAPTERS[arm].delta_fields,
      records: mine.length,
      feedback_entries_total: mine.reduce((n, r) => n + (r.feedback?.entries?.length || 0), 0),
      prompt_sha256: mine.map((r) => `${r.event_id}=${r.prompt_sha256.slice(0, 12)}`),
    };
  }
  return {
    state: STATE.PASS,
    schema_id: "progress-path-policy-schema",
    adapter_role: "task-worker",
    dev_events: built.devEvents,
    run_count: built.runCount,
    per_run_budget: built.records[0]?.budget || null,
    corpus_sha256: built.corpusSha256,
    per_arm: perArm,
    pairwise_deltas: [
      ["B0", "B1"],
      ["B0", "P0"],
      ["B0", "P1"],
      ["B1", "P0"],
      ["B1", "P1"],
      ["P0", "P1"],
    ].map(([a, b]) => {
      const ra = built.records.find((r) => r.arm === a);
      const rb = built.records.find((r) => r.arm === b);
      return { pair: `${a}|${b}`, differing: ra && rb ? differingTopLevelKeys(ra, rb, ignore) : [] };
    }),
  };
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────

const USAGE = `usage: node experiments/progress-path-repair/policies.mjs --verify [--json] [--carrier-root <dir>] [--repo-root <dir>]
       node experiments/progress-path-repair/policies.mjs --manifest [--json]
       node experiments/progress-path-repair/policies.mjs --build [--write]

--verify   : 从 corpus + schema + 冻结批次授权重渲染并与 policy-records.jsonl 比对；不一致 ⇒ exit 1
--manifest : 每臂版本 / 反馈条数 / 逐对差异字段 / 每运行预算（不写盘）
--build    : 重新渲染；--write 才覆写 policy-records.jsonl`;

function parseArgs(argv) {
  const opts = { mode: null, json: false, write: false, carrierRoot: null, repoRoot: null, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--verify" || a === "--manifest" || a === "--build") opts.mode = a.slice(2);
    else if (a === "--json") opts.json = true;
    else if (a === "--write") opts.write = true;
    else if (a === "--carrier-root") opts.carrierRoot = argv[++i];
    else if (a === "--repo-root") opts.repoRoot = argv[++i];
    else if (a === "--help" || a === "-h") opts.help = true;
    else return { error: `unknown argument ${a}` };
  }
  return { opts };
}

export function main(argv = process.argv.slice(2)) {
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
  const repoRoot = path.resolve(opts.repoRoot || path.resolve(HERE, "..", ".."));
  const carrierRoot = path.resolve(opts.carrierRoot || CARRIER_ROOT);

  if (opts.mode === "verify") {
    const res = verifyDelivered({ repoRoot, carrierRoot });
    if (opts.json) process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    else {
      process.stdout.write(`policies --verify (${carrierRoot})\nstate: ${res.state}\n`);
      for (const r of res.reasons) process.stdout.write(`  - ${r.code}: ${r.detail}\n`);
      for (const m of res.missing || []) process.stdout.write(`  - MISSING: ${m}\n`);
      for (const [k, v] of Object.entries(res.readings || {})) process.stdout.write(`  ${k}: ${JSON.stringify(v)}\n`);
      process.stdout.write(`RESULT ${res.state}\n`);
    }
    return res.exit;
  }

  if (opts.mode === "manifest") {
    const res = manifest({ repoRoot, carrierRoot });
    process.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    return res.state === STATE.PASS ? 0 : EXIT.NOT_EVALUATED;
  }

  if (opts.mode === "build") {
    const built = buildPolicyRecords({ repoRoot, schemaFile: path.join(carrierRoot, "policy-schema.json"), corpusFile: path.join(carrierRoot, "corpus.jsonl") });
    if (built.state !== "ok") {
      process.stdout.write(`${JSON.stringify({ built: "refused", state: built.state, reasons: built.reasons }, null, 2)}\n`);
      return built.state === "missing" ? EXIT.NOT_EVALUATED : EXIT.RED;
    }
    const text = serializeRecords(built.records);
    if (opts.write) fs.writeFileSync(path.join(carrierRoot, "policy-records.jsonl"), text, "utf8");
    process.stdout.write(
      `${JSON.stringify(
        {
          built: opts.write ? "written" : "dry-run",
          records: built.records.length,
          dev_events: built.devEvents,
          run_count: built.runCount,
          per_run_budget: built.records[0].budget,
          records_sha256: sha256(Buffer.from(text, "utf8")),
        },
        null,
        2,
      )}\n`,
    );
    return 0;
  }

  process.stderr.write(`USAGE: one of --verify / --manifest / --build is required\n${USAGE}\n`);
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
  process.exitCode = main(process.argv.slice(2));
}
