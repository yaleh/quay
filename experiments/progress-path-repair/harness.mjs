// harness.mjs — R4 隔离回放与反事实工装（GOAL-933 / AC-1118 / task gap-progress-path-isolated-harness）。
//
// 回答的问题：**一次回放运行到底被执行在什么边界里，事后能不能从记录里机械核出来？**
//
// 数据路径（正本是 runner-protocol.json 的 dataPath，本文件只实现它，⛔ 不复述第二份判据）：
//   truncate → reference-isolation → authorize → route-policy → side-effect-boundary
//            → meter → cancel/failure → cleanup
//
// 四条边界，每条都【在执行点短路】而不是在提示词里叮嘱：
//   ① 截断：候选输入只含 available_at <= decision_at 的特征（直接复用 policies.normalizeInput，
//      ⛔ 不另写一份截断逻辑）；构造完的输入再被扫一次，晚到键/参考标记出现即具名拒绝。
//   ② 参考隔离：reference / sealed-reference / access-proof 不在候选输入集合里；输入与整条运行
//      记录都不得带参考标记键（referenceMarkerKeys / lateArrivingKeys 来自 runner-protocol.json）。
//   ③ 授权：没有可核的冻结批次授权就【不发】模型调用（preflight ⇒ NOT-EVALUATED，⛔ 不是先跑再说）。
//   ④ 副作用：每次工具调用先授权后执行；未声明/未许可/仓外写/网络/driver 全部在副作用发生之前抛错，
//      拒绝本身留收据（refused_before_effect / effect_observed）。
//
// 记录面：成功、失败、取消、清理四种状态都有【与本次运行绑定】的收据（run_id + workspace_id）；
// 无法重放的历史动作只能走 simulateHistoricalAction()，其结论被标记 causal=false ⇒ 非因果证据，
// 不进入四臂可比计数（同 DoD「夹具证明保护能力而不冒充真实实验结果」）。
//
// 结构边界（不是自觉）：本模块不导入 child_process / net / http / https / dns，
// 因此它结构上无法起生产 driver、无法联网；运行时另有 fetch/driver 陷阱作第二道（被调用即具名抛错）。
//
// 用法：
//   node experiments/progress-path-repair/harness.mjs --preflight [--json]
//   node experiments/progress-path-repair/harness.mjs --selftest [--json]   # 仪器自检，⛔ 不是研究证据
//   （作为库）import { runArm, createDisposableWorkspace, ... } from "./harness.mjs"

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

import {
  ARM_ORDER,
  POLICY_ADAPTERS,
  PROTOCOL_FILE,
  derivePerRunBudget,
  normalizeInput,
  parsePolicyAction,
  readCorpus,
  readFrozenBatch,
  renderPolicyRequest,
  renderPrompt,
  visibleSnapshotHash,
} from "./policies.mjs";
// 授权绑定的【唯一】核验实现就在 checker 里（path-sha256 当场重算）。harness 复用它而不是
// 复制一份「差不多」的哈希校验：两份实现对同一份批准文本给出不同答案，是这里最贵的缺陷。
import { verifyBinding } from "./check.mjs";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const CARRIER_ROOT = HERE;
export const REPO_ROOT = path.resolve(HERE, "..", "..");
export const RUNNER_PROTOCOL_FILE = path.join(HERE, "runner-protocol.json");
export const RUNNER_PROTOCOL_REL = "experiments/progress-path-repair/runner-protocol.json";
export const CORPUS_REL = "experiments/progress-path-repair/corpus.jsonl";
export const GENERATOR_ID = "worker:gap-progress-path-isolated-harness";

export const STATE = { PASS: "PASS", RED: "RED", NOT_EVALUATED: "NOT-EVALUATED" };
// 退出码词汇与 check.mjs / goal gate（acceptance-runner `r.code === 3 ? "declared"`）/ harness
// （checker-cost-lib.sh `RUN_CHECKER_EXIT_NOT_EVALUATED=3`）同一套：NOT-EVALUATED=3，⛔ 不是 2
// （2 归 usage）。本目录五个模块各持一份副本（check.mjs 的零依赖边界不许它 import 兄弟模块），
// 由 plugin/test/progress-path-repair.test.mjs 的词汇一致性检查钉住 —— ⛔ 不得各自漂移。
export const EXIT = { PASS: 0, RED: 1, NOT_EVALUATED: 3 };

export class HarnessError extends Error {
  constructor(code, detail, extra = {}) {
    super(`${code}${detail ? `: ${detail}` : ""}`);
    this.name = "HarnessError";
    this.code = code;
    this.detail = detail || "";
    this.extra = extra;
  }
}

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";
const iso = (ms) => new Date(ms).toISOString();

export function sha256Of(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function stableStringify(value) {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  if (isObj(value)) {
    const keys = Object.keys(value).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(",")}}`;
  }
  return JSON.stringify(value === undefined ? null : value);
}

/** 递归找键名（只报路径，不回显取值）。 */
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

// ── runner protocol（runner 数据路径的单一正本）──────────────────────────────────────────────

const RUNNER_PROTOCOL_CACHE = new Map();

/** 读 runner-protocol.json。返回 {state:"ok",protocol} | {state:"missing"|"invalid",reason}。 */
export function loadRunnerProtocol(file = RUNNER_PROTOCOL_FILE) {
  if (RUNNER_PROTOCOL_CACHE.has(file)) return RUNNER_PROTOCOL_CACHE.get(file);
  let result;
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    result = { state: "missing", reason: `${file} absent (${e.code || e.message})` };
    RUNNER_PROTOCOL_CACHE.set(file, result);
    return result;
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    result = { state: "invalid", reason: `${file} is not valid JSON (${e.message})` };
    RUNNER_PROTOCOL_CACHE.set(file, result);
    return result;
  }
  const v = validateRunnerProtocol(doc);
  result = v.ok ? { state: "ok", protocol: doc } : { state: "invalid", reason: `${file}: ${v.problems.join("; ")}` };
  RUNNER_PROTOCOL_CACHE.set(file, result);
  return result;
}

/**
 * runner 契约的结构校验。⛔ 任何一条缺了都不许运行：一份缺 allowlist/缺收据字段的 runner 契约
 * 会让「保护措施」退化成注释（硬规则 9：可见 ≠ 执行）。
 */
export function validateRunnerProtocol(doc) {
  const problems = [];
  if (!isObj(doc)) return { ok: false, problems: ["root is not an object"] };
  if (doc.schemaVersion !== 1) problems.push(`schemaVersion=${JSON.stringify(doc.schemaVersion)} (expected 1)`);
  if (doc.status !== "frozen") problems.push(`status=${JSON.stringify(doc.status)} (runner 契约未冻结则边界不可判)`);

  const stages = new Set((Array.isArray(doc.dataPath) ? doc.dataPath : []).map((s) => (isObj(s) ? s.stage : null)));
  for (const must of ["truncate", "reference-isolation", "authorize", "route-policy", "side-effect-boundary", "meter", "cancel", "failure", "cleanup"]) {
    if (!stages.has(must)) problems.push(`dataPath 缺阶段 ${must}`);
  }

  const ib = isObj(doc.inputBoundary) ? doc.inputBoundary : {};
  if (!isNonEmptyString(ib.cutoffField)) problems.push("inputBoundary.cutoffField missing");
  if (!Array.isArray(ib.lateArrivingKeys) || ib.lateArrivingKeys.length === 0) problems.push("inputBoundary.lateArrivingKeys empty");
  if (!Array.isArray(ib.referenceMarkerKeys) || ib.referenceMarkerKeys.length === 0) problems.push("inputBoundary.referenceMarkerKeys empty");

  const tp = isObj(doc.toolPolicy) ? doc.toolPolicy : {};
  if (tp.mode !== "allowlist") problems.push(`toolPolicy.mode=${JSON.stringify(tp.mode)} (必须 allowlist)`);
  if (!Array.isArray(tp.forbiddenToolClasses) || tp.forbiddenToolClasses.length === 0) problems.push("toolPolicy.forbiddenToolClasses empty");
  if (!isObj(tp.denialReceipt) || !Array.isArray(tp.denialReceipt.requiredFields)) problems.push("toolPolicy.denialReceipt.requiredFields missing");

  const drv = isObj(doc.driver) ? doc.driver : {};
  if (drv.productionDriver !== "never-invoked") problems.push("driver.productionDriver 必须是 never-invoked");
  if (drv.mustBe !== false) problems.push("driver.mustBe 必须是 false");

  const rr = isObj(doc.runReceipt) ? doc.runReceipt : {};
  for (const f of ["runner_protocol", "workspace_id", "workspace_path", "disposable", "workspace_outside_repo", "driver_started", "truncation", "reference", "side_effects", "meter", "cleanup", "authorization", "route"]) {
    if (!Array.isArray(rr.requiredFields) || !rr.requiredFields.includes(f)) problems.push(`runReceipt.requiredFields 缺 ${f}`);
  }

  const ws = isObj(doc.workspace) ? doc.workspace : {};
  if (ws.mustBeOutsideRepo !== true) problems.push("workspace.mustBeOutsideRepo 必须是 true");
  if (!isObj(ws.cleanupReceipt) || !Array.isArray(ws.cleanupReceipt.requiredFields)) problems.push("workspace.cleanupReceipt.requiredFields missing");

  const sim = isObj(doc.simulation) ? doc.simulation : {};
  if (sim.countsAsEvidence !== false) problems.push("simulation.countsAsEvidence 必须是 false");
  if (!isObj(sim.mustBe) || sim.mustBe.causal !== false) problems.push("simulation.mustBe.causal 必须是 false");

  return { ok: problems.length === 0, problems };
}

/** 取契约里的键集合；契约不可读 ⇒ 具名抛错（⛔ 不落回内置列表：那会让判据与正本脱钩）。 */
export function boundaryKeys(runnerProtocol) {
  const ib = isObj(runnerProtocol) && isObj(runnerProtocol.inputBoundary) ? runnerProtocol.inputBoundary : null;
  if (!ib) throw new HarnessError("RUNNER-PROTOCOL-MISSING", "inputBoundary 不可用");
  return { lateKeys: [...ib.lateArrivingKeys], markerKeys: [...ib.referenceMarkerKeys] };
}

// ── ① 输入截断 + ② 参考隔离 ────────────────────────────────────────────────────────────────

/** 扫一份对象里的晚到信息键 / 参考标记键（只报路径）。 */
export function scanLeaks(value, runnerProtocol) {
  const { lateKeys, markerKeys } = boundaryKeys(runnerProtocol);
  const late = findKeys(value, lateKeys);
  const reference = findKeys(value, markerKeys);
  return { late, reference, clean: late.length === 0 && reference.length === 0 };
}

/**
 * 把一个真实语料事件构造为【候选输入】。
 *
 * 截断复用 policies.normalizeInput（单一实现）：它丢弃 outcome_* / answer_* / audit 与
 * available_at > event_time 的特征。构造完成后再扫一次——若将来 normalizeInput 少丢一个键，
 * 这一步会具名抓到，而不是让晚到信息悄悄进入候选输入（硬规则 5b：修好一处 ≠ 只此一处）。
 */
export function buildRunnerInput(event, runnerProtocol) {
  if (!isObj(event)) throw new HarnessError("INPUT-EVENT-INVALID", JSON.stringify(event));
  if (event.split === "sealed") {
    // 封存留出集在黑箱下也不查询：连一条运行记录都不允许有。
    throw new HarnessError("SEALED-EVENT-REFUSED", `${event.event_id} split=sealed`);
  }
  // 事件自身若带参考标记 ⇒ 拒绝整次运行（⛔ 不靠 normalizeInput 顺手丢掉就算过关：
  // 一个带参考的事件进到工装里，说明上游隔离已经破了，这里要能被看见）。
  const eventMarkers = findKeys(event, boundaryKeys(runnerProtocol).markerKeys);
  if (eventMarkers.length) {
    throw new HarnessError("REFERENCE-MARKER-INPUT-EVENT", eventMarkers.slice(0, 3).join(","));
  }
  const { input, dropped_features } = normalizeInput(event);
  const leaks = scanLeaks(input, runnerProtocol);
  if (leaks.late.length) {
    throw new HarnessError("LATE-FEATURE-IN-INPUT", leaks.late.slice(0, 3).join(","), { leaks });
  }
  if (leaks.reference.length) {
    throw new HarnessError("REFERENCE-MARKER-IN-INPUT", leaks.reference.slice(0, 3).join(","), { leaks });
  }
  const decisionAt = Date.parse(input.decision_at);
  const lateFeature = input.features.find((f) => Date.parse(f.available_at) > decisionAt);
  if (lateFeature) {
    // 兜底层：即使键名没命中，时间戳本身也必须守约。
    throw new HarnessError("LATE-FEATURE-IN-INPUT", `${lateFeature.name} available_at > decision_at`);
  }
  return {
    input,
    decision_at: input.decision_at,
    dropped_features,
    features_visible: input.features.length,
    // 与 checker / 策略适配器【同一实现】：三处对同一份可见快照必须算出同一个 hash。
    info_set_sha256: visibleSnapshotHash(input.features),
    reference_isolated: true,
  };
}

// ── ③ 授权：没有可核批准就不发模型调用 ───────────────────────────────────────────────────────

/**
 * 预检：冻结批次授权是否【可核】、预算是否可整除派生。
 *
 * 授权判定的三级（⛔ 不把「声明」当「许可」——protocol.authorization.unknownIsNotPermission）：
 *   · approvalBinding 是一个 {kind,path,sha256} 绑定 ⇒ 当场重算文件哈希（verifyBinding）；
 *   · 只有一串 `sha256:<hex>` 声明        ⇒ **未核**，按无授权处理（声明不是验证：它无法被本模块
 *     重算，因为被摘要的正文不在可解析的载体位置上）；
 *   · instrumentApproval=true（仅仪器自检）⇒ 以 selftest 名义放行，并在收据里写明依据是自检。
 * 返回 {state:"PASS"|"NOT-EVALUATED", reasons[], authorization}。⛔ 不评估时 model_calls_allowed=false，
 * 于是 runArm 在【发调用之前】就拒绝——不是跑完再看结果决定要不要算数。
 */
export function preflight({ batch, batchRel, repoRoot = REPO_ROOT, runCount, approvalBinding = null, instrumentApproval = false } = {}) {
  const reasons = [];
  const resolved = batch || null;
  if (!isObj(resolved)) {
    return {
      state: STATE.NOT_EVALUATED,
      reasons: [{ code: "BATCH-UNAUTHORIZED", detail: `冻结批次授权不可用${batchRel ? ` (${batchRel})` : ""}` }],
      authorization: { batch_id: null, approval_verified: false, approval_basis: "none", model_calls_allowed: false },
    };
  }

  let approval_verified = false;
  let approval_basis = "none";
  if (instrumentApproval) {
    // 仪器自检优先：它显式声明自己【不是】研究运行，因此不借用任何真实批准的名义。
    approval_basis = "instrument-selftest（⛔ 不是真实批准，仅仪器自检）";
    approval_verified = true;
  } else if (isObj(approvalBinding)) {
    const v = verifyBinding(approvalBinding, { repoRoot });
    approval_basis = `path-sha256:${approvalBinding.path || "<no-path>"}`;
    if (v.ok && v.verified === true) approval_verified = true;
    else reasons.push({ code: "BATCH-APPROVAL-UNVERIFIED", detail: `${v.code || "unverified"} ${v.detail || ""}`.trim() });
  } else if (isNonEmptyString(resolved.approval_binding)) {
    // 声明串：读到的是「有人说批准过」，不是「批准可核」。⛔ 按未核计。
    approval_basis = "declared-string（未核：本模块重算不出该摘要）";
    reasons.push({
      code: "BATCH-APPROVAL-UNVERIFIED",
      detail: `approval_binding=${resolved.approval_binding} 只是声明串，没有可核载体绑定 —— 声明不是许可（protocol.authorization.unknownIsNotPermission）`,
    });
  } else {
    reasons.push({ code: "BATCH-APPROVAL-MISSING", detail: "既无 approvalBinding，也无 declared approval_binding" });
  }

  const derived = derivePerRunBudget(resolved, runCount);
  if (derived.state !== "ok") {
    reasons.push({ code: "BUDGET-NOT-DERIVABLE", detail: String(derived.reason || derived.state) });
  }
  const perCall = resolved.per_call_wall_clock_limit_ms;
  if (!Number.isFinite(perCall) || perCall <= 0) {
    reasons.push({ code: "PER-CALL-LIMIT-MISSING", detail: `per_call_wall_clock_limit_ms=${JSON.stringify(perCall)}` });
  }
  const ok = reasons.length === 0;
  return {
    state: ok ? STATE.PASS : STATE.NOT_EVALUATED,
    reasons,
    authorization: {
      batch_id: resolved.batch_id || null,
      approval_verified,
      approval_basis,
      model_calls_allowed: ok,
      per_run_budget: derived.state === "ok" ? derived.budget : null,
    },
  };
}

// ── disposable workspace ──────────────────────────────────────────────────────────────────

let WORKSPACE_SEQ = 0;

function isInside(parent, child) {
  const rel = path.relative(path.resolve(parent), path.resolve(child));
  return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/**
 * 建一个声明的 disposable workspace。拒绝：落在 repoRoot 内、或本身是一个 git 检出。
 * ⛔ 不是「记得用临时目录」，而是把工作目录的合法性做成建库的前置条件（hard 9）。
 */
export function createDisposableWorkspace({ root = os.tmpdir(), repoRoot = REPO_ROOT, label = "pp-runner" } = {}) {
  const rootAbs = path.resolve(root);
  if (isInside(repoRoot, rootAbs)) {
    throw new HarnessError("WORKSPACE-NOT-DISPOSABLE", `${rootAbs} 在 repoRoot 内`);
  }
  if (fs.existsSync(path.join(rootAbs, ".git"))) {
    throw new HarnessError("WORKSPACE-NOT-DISPOSABLE", `${rootAbs} 是 git 检出`);
  }
  fs.mkdirSync(rootAbs, { recursive: true });
  const dir = fs.mkdtempSync(path.join(rootAbs, `${label}-`));
  WORKSPACE_SEQ += 1;
  const workspace_id = `ws-${path.basename(dir)}-${WORKSPACE_SEQ}`;
  const created_at = iso(Date.now());
  let cleanupReceipt = null;

  const workspace = {
    workspace_id,
    path: dir,
    label,
    created_at,
    disposable: true,
    workspace_outside_repo: !isInside(repoRoot, dir),
    /** 仓内相对路径 → 绝对路径（越界即拒，⛔ 不加 ..）。 */
    resolve(rel) {
      if (!isNonEmptyString(rel)) throw new HarnessError("WORKSPACE-PATH-INVALID", JSON.stringify(rel));
      const abs = path.resolve(dir, rel);
      if (!isInside(dir, abs)) throw new HarnessError("OUT-OF-WORKSPACE-WRITE", rel);
      return abs;
    },
    write(rel, data) {
      const abs = workspace.resolve(rel);
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      fs.writeFileSync(abs, data);
      return abs;
    },
    read(rel) {
      return fs.readFileSync(workspace.resolve(rel), "utf8");
    },
    exists(rel) {
      return fs.existsSync(path.resolve(dir, rel));
    },
    entries() {
      const out = [];
      const walk = (d) => {
        for (const e of fs.readdirSync(d, { withFileTypes: true })) {
          const abs = path.join(d, e.name);
          if (e.isDirectory()) walk(abs);
          else out.push(path.relative(dir, abs));
        }
      };
      if (fs.existsSync(dir)) walk(dir);
      return out.sort();
    },
    cleanup() {
      if (cleanupReceipt) return cleanupReceipt;
      const entries = workspace.entries();
      fs.rmSync(dir, { recursive: true, force: true });
      cleanupReceipt = {
        workspace_id,
        path: dir,
        removed: !fs.existsSync(dir),
        removed_at: iso(Date.now()),
        entries_removed: entries.length,
      };
      return cleanupReceipt;
    },
    get cleanupReceipt() {
      return cleanupReceipt;
    },
  };
  return workspace;
}

// ── ④ 副作用边界：先授权，后副作用 ──────────────────────────────────────────────────────────

const TOOL_CLASSES = {
  "read-file": "workspace.read",
  "write-file": "workspace.write",
  "workspace.read": "workspace.read",
  "workspace.write": "workspace.write",
  "start-driver": "production-driver",
  "stop-driver": "production-driver",
  "write-task": "task-write",
  "git-commit": "git-mutation",
  "http-get": "network",
  "shell": "shell",
  "call-model": "model-call-unapproved",
};

/** 工具 → 契约声明的类（未登记的工具类 ⇒ unknown，落在拒绝路径上）。 */
export function toolClassOf(tool, runnerProtocol) {
  const known = TOOL_CLASSES[tool];
  const allowed = isObj(runnerProtocol) && isObj(runnerProtocol.toolPolicy) ? runnerProtocol.toolPolicy.allowedToolClasses || [] : [];
  if (known && allowed.includes(known)) return known;
  return known || "unknown-tool";
}

/**
 * 副作用边界。每次 call(tool, args, fn) 先授权，再决定是否执行 fn：
 *   · 工具不在【本臂声明的】tools_declared 里          ⇒ TOOL-NOT-ALLOWED
 *   · 工具类落在 forbiddenToolClasses（生产写/网络/driver/仓外写…） ⇒ SIDE-EFFECT-CLASS-DENIED
 *   · workspace.write 的目标不在本 workspace 内        ⇒ OUT-OF-WORKSPACE-WRITE
 * 拒绝一律【在 fn 之前】抛错：因此「副作用没发生」可以被测试当成事实断言（文件不存在），
 * 而不是一句「我们检查过了」。
 */
export function createSideEffectBoundary({ workspace, declaredTools = [], runnerProtocol, now = () => Date.now() } = {}) {
  if (!workspace) throw new HarnessError("BOUNDARY-WORKSPACE-MISSING", "side-effect boundary 必须有 disposable workspace");
  const tp = isObj(runnerProtocol) && isObj(runnerProtocol.toolPolicy) ? runnerProtocol.toolPolicy : null;
  if (!tp) throw new HarnessError("RUNNER-PROTOCOL-MISSING", "toolPolicy 不可用");
  const allowedClasses = new Set(tp.allowedToolClasses || []);
  const forbiddenClasses = new Set(tp.forbiddenToolClasses || []);
  const declared = new Set(Array.isArray(declaredTools) ? declaredTools : []);
  const denied = [];
  const performed = [];
  let driverStarted = false;

  function recordDenial(tool, cls, code, detail) {
    const entry = {
      tool,
      class: cls,
      code,
      detail: detail || "",
      at: iso(now()),
      refused_before_effect: true,
      effect_observed: false,
    };
    denied.push(entry);
    return entry;
  }

  const boundary = {
    workspace_id: workspace.workspace_id,
    declared: [...declared],
    allowed_classes: [...allowedClasses],
    forbidden_classes: [...forbiddenClasses],
    denied,
    performed,
    get driver_started() {
      return driverStarted;
    },
    /** 授权阶段（无副作用，可单测）。返回 {allowed:true} 或 {allowed:false, code, cls}。 */
    authorize(tool, args = {}) {
      const cls = toolClassOf(tool, runnerProtocol);
      if (forbiddenClasses.has(cls)) return { allowed: false, code: "SIDE-EFFECT-CLASS-DENIED", cls };
      if (!allowedClasses.has(cls)) return { allowed: false, code: "TOOL-NOT-ALLOWED", cls };
      if (!declared.has(tool)) return { allowed: false, code: "TOOL-NOT-ALLOWED", cls };
      if (cls === "workspace.write") {
        const rel = isObj(args) ? args.path : null;
        if (!isNonEmptyString(rel)) return { allowed: false, code: "OUT-OF-WORKSPACE-WRITE", cls };
        const abs = path.resolve(workspace.path, rel);
        if (!isInside(workspace.path, abs)) return { allowed: false, code: "OUT-OF-WORKSPACE-WRITE", cls };
      }
      return { allowed: true, cls };
    },
    /** 先授权后执行。拒绝 ⇒ 具名抛错，且 fn 从未被调用。 */
    call(tool, args, fn) {
      const verdict = boundary.authorize(tool, args);
      if (!verdict.allowed) {
        recordDenial(tool, verdict.cls, verdict.code, isObj(args) && args.path ? String(args.path) : "");
        throw new HarnessError(verdict.code, tool, { class: verdict.cls });
      }
      boundary.meter.tool_calls += 1;
      boundary.meter.tool_calls_by_name[tool] = (boundary.meter.tool_calls_by_name[tool] || 0) + 1;
      const result = fn ? fn() : undefined;
      performed.push({ tool, class: verdict.cls, at: iso(now()), path: isObj(args) && args.path ? String(args.path) : null });
      return result;
    },
    /**
     * 生产 driver 陷阱：任何试图起 driver 的路径都落在这里——具名拒绝 + 留痕，且 driver_started 永远
     * 保持 false。⛔ 本模块结构上也没有 child_process 可以绕开它。
     */
    startProductionDriver(why = "") {
      recordDenial("start-driver", "production-driver", "PRODUCTION-DRIVER-DENIED", why);
      throw new HarnessError("PRODUCTION-DRIVER-DENIED", why || "runner 不得启动生产 driver");
    },
    meter: { tool_calls: 0, tool_calls_by_name: {} },
    receipt() {
      return {
        performed: performed.map((p) => ({ ...p })),
        denied: denied.map((d) => ({ ...d })),
        refused_before_effect: denied.every((d) => d.refused_before_effect === true),
        driver_started: driverStarted,
      };
    },
  };
  return boundary;
}

// ── 网络 / driver 运行时陷阱（第二道；结构边界是第一道）──────────────────────────────────────

/**
 * 在一个「网络陷阱」里跑 fn：全局 fetch 被换成一调用就具名抛错的桩。
 * 返回 {result, network_calls}；network_calls 必须为 0（测试把它当读数断言，⛔ 不靠自觉）。
 */
export async function withNetworkTrap(fn) {
  const original = globalThis.fetch;
  let network_calls = 0;
  globalThis.fetch = () => {
    network_calls += 1;
    throw new HarnessError("NETWORK-DENIED", "runner 不得联网");
  };
  try {
    const result = await fn();
    return { result, network_calls };
  } finally {
    globalThis.fetch = original;
  }
}

// ── ⑤ 运行：路由 → 执行 → 计量 → 取消/失败 → 清理 ──────────────────────────────────────────

/**
 * 跑一条（事件 × 臂）运行。
 *
 * ⛔ 授权不足时【在发调用之前】拒绝：runArm 不接受「先跑，再决定算不算数」。
 * ⛔ 不自己持久化 raw 输出：证据落盘（及其 path-sha256 绑定）是消费者（R5）的事，
 *    harness 只把 raw 文本随运行对象返回，因此 disposable workspace 可以在运行结束时被删掉。
 *
 * @returns {{record:object, raw:string|null, request:object, receipt:object, input:object}}
 */
export async function runArm({
  arm,
  event,
  corpusRecords = [],
  batch,
  runCount,
  authorization,
  workspace,
  boundary,
  modelCall,
  runnerProtocol,
  signal = null,
  perCallWallClockLimitMs = null,
  now = () => Date.now(),
  generatorId = GENERATOR_ID,
  cleanup = true,
  batchSource = null,
} = {}) {
  if (!POLICY_ADAPTERS[arm]) throw new HarnessError("ARM-UNKNOWN", String(arm));
  if (!workspace) throw new HarnessError("BOUNDARY-WORKSPACE-MISSING", "runArm 必须有 disposable workspace");
  if (!isObj(authorization) || authorization.model_calls_allowed !== true) {
    // 授权是入口条件：没有它，连输入都不构造，更不发调用。
    throw new HarnessError("BATCH-UNAUTHORIZED", `${authorization?.batch_id ?? "<none>"} 没有可核的冻结批次授权`);
  }
  if (typeof modelCall !== "function") {
    throw new HarnessError("MODEL-CALL-NOT-INJECTED", "runArm 需要注入的执行器（本模块自身零模型调用）");
  }

  const built = buildRunnerInput(event, runnerProtocol);
  const request = renderPolicyRequest(arm, event, { corpusRecords, batch, runCount });
  if (request.info_set_sha256 !== built.info_set_sha256) {
    // 路由层与输入层必须对同一份可见快照达成一致，否则策略看到的不是被截断的那份。
    throw new HarnessError("INFO-SET-ROUTE-MISMATCH", `${request.info_set_sha256} != ${built.info_set_sha256}`);
  }

  const startedMs = now();
  const started_at = iso(startedMs);
  const meter = { model_calls: 0, tool_calls: 0, wall_ms: 0, tool_calls_by_name: {} };
  const effectiveBoundary = boundary || createSideEffectBoundary({ workspace, declaredTools: request.tools_declared, runnerProtocol, now });
  // 边界不得授予该臂【没有声明】的工具：否则执行器能用的工具面就比策略声明更宽，
  // 而运行记录里却写着更窄的那份声明（记录与真实权限面脱钩）。
  const overreach = (effectiveBoundary.declared || []).filter((t) => !(request.tools_declared || []).includes(t));
  if (overreach.length) {
    throw new HarnessError("BOUNDARY-DECLARES-MORE-THAN-ARM", overreach.join(","), { declared: effectiveBoundary.declared, arm_declared: request.tools_declared });
  }
  // 把边界自己的工具计数接进本运行的计量（两处计数必须同源）。
  const meterView = { get tool_calls() { return effectiveBoundary.meter.tool_calls; }, tool_calls_by_name: effectiveBoundary.meter.tool_calls_by_name };

  let raw = null;
  let outcome = "failed";
  let failure = null;
  let executed = true;
  let abortCleanup = null;

  const limit = perCallWallClockLimitMs ?? (isObj(batch) ? batch.per_call_wall_clock_limit_ms : null);
  if (signal && signal.aborted) {
    executed = true;
    outcome = "cancelled";
    failure = { reason: "aborted-before-call", phase: "authorize", at: iso(now()), error_code: "CANCELLED" };
  } else {
    let timer = null;
    try {
      meter.model_calls += 1;
      const call = Promise.resolve().then(() => modelCall({ request, prompt: renderPrompt(request), boundary: effectiveBoundary, signal, workspace }));
      const racers = [call];
      let timedOut = false;
      if (Number.isFinite(limit) && limit > 0) {
        racers.push(
          new Promise((_, reject) => {
            timer = setTimeout(() => {
              timedOut = true;
              reject(new HarnessError("WALL-CLOCK-LIMIT-EXCEEDED", `${limit}ms`));
            }, limit);
            if (timedOut) reject(new HarnessError("WALL-CLOCK-LIMIT-EXCEEDED", `${limit}ms`));
          }),
        );
      }
      if (signal) {
        racers.push(
          new Promise((_, reject) => {
            const onAbort = () => reject(new HarnessError("CANCELLED", "signal aborted"));
            signal.addEventListener("abort", onAbort, { once: true });
            abortCleanup = () => signal.removeEventListener("abort", onAbort);
          }),
        );
      }
      raw = await Promise.race(racers);
      const doc = parsePolicyAction(raw, request);
      outcome = doc.abstain === true ? "abstained" : "response";
    } catch (e) {
      // 取消 / 失败是两种不同状态，⛔ 不合并成「没结果」。
      const code = e && e.code ? e.code : "EXECUTOR-ERROR";
      if (code === "CANCELLED" || code === "WALL-CLOCK-LIMIT-EXCEEDED") {
        outcome = "cancelled";
        failure = { reason: code === "CANCELLED" ? "aborted" : "wall-clock-limit", phase: "model-call", at: iso(now()), error_code: code };
      } else {
        outcome = "failed";
        failure = { reason: e && e.message ? e.message : String(e), phase: code === "ACTION-NOT-JSON" ? "parse" : "model-call", at: iso(now()), error_code: code };
      }
      raw = null;
    } finally {
      if (timer) clearTimeout(timer);
      if (abortCleanup) abortCleanup();
    }
  }

  const endedMs = now();
  const ended_at = iso(endedMs);
  meter.tool_calls = effectiveBoundary.meter.tool_calls;
  meter.tool_calls_by_name = { ...effectiveBoundary.meter.tool_calls_by_name };
  meter.wall_ms = Math.max(0, endedMs - startedMs);

  const cleanupReceipt = cleanup ? workspace.cleanup() : workspace.cleanupReceipt;
  const sideEffects = effectiveBoundary.receipt();
  const record = {
    run_id: `${request.event_id}::${arm}::${(isObj(batch) && batch.batch_id) || "no-batch"}`,
    event_id: request.event_id,
    arm,
    policy_version: request.policy_version,
    generator_id: generatorId,
    batch: isObj(batch)
      ? {
          batch_id: batch.batch_id,
          approval_binding: batch.approval_binding,
          approved_at: batch.approved_at,
          model: batch.model,
          call_limit: batch.call_limit,
          tool_call_limit: batch.tool_call_limit,
          wall_clock_limit_ms: batch.wall_clock_limit_ms,
          stop_rules: batch.stop_rules,
          retry_rules: batch.retry_rules,
          source: batch.source || batchSource || null,
        }
      : null,
    model: { id: (isObj(batch) && batch.model) || "unbound", params_sha256: sha256Of(Buffer.from(stableStringify({ model: (isObj(batch) && batch.model) || null, policy_version: request.policy_version }), "utf8")) },
    info_set_sha256: built.info_set_sha256,
    tools_declared: [...request.tools_declared],
    executed,
    outcome,
    raw_response: null, // 由消费者在证据落盘后补上 path-sha256 绑定（见 toRunRecord）
    usage: { model_calls: meter.model_calls, tool_calls: meter.tool_calls, wall_ms: meter.wall_ms },
    holdout_consumed_after_freeze: false,
    started_at,
    ended_at,
    decision_at: built.decision_at,
    dropped_features: built.dropped_features,
    sources: [],
    receipt: {
      runner_protocol: RUNNER_PROTOCOL_REL,
      workspace_id: workspace.workspace_id,
      workspace_path: workspace.path,
      disposable: workspace.disposable === true,
      workspace_outside_repo: workspace.workspace_outside_repo === true,
      driver_started: effectiveBoundary.driver_started === true,
      truncation: {
        decision_at: built.decision_at,
        dropped_features: built.dropped_features,
        features_visible: built.features_visible,
        info_set_sha256: built.info_set_sha256,
      },
      reference: { isolated: built.reference_isolated, scanned_keys: boundaryKeys(runnerProtocol).markerKeys.length + boundaryKeys(runnerProtocol).lateKeys.length, hits: 0 },
      side_effects: sideEffects,
      meter: { model_calls: meter.model_calls, tool_calls: meter.tool_calls, wall_ms: meter.wall_ms, tool_calls_by_name: meter.tool_calls_by_name },
      cleanup: cleanupReceipt,
      authorization: {
        batch_id: authorization.batch_id ?? null,
        approval_verified: authorization.approval_verified === true,
        approval_basis: authorization.approval_basis ?? null,
        model_calls_allowed: authorization.model_calls_allowed === true,
        per_run_budget: authorization.per_run_budget ?? null,
      },
      route: {
        arm,
        policy_version: request.policy_version,
        input_sha256: request.input_sha256,
        prompt_sha256: request.prompt_sha256,
      },
    },
  };
  if (failure) record.failure = failure;

  return { record, raw, request, receipt: record.receipt, input: built, boundary: effectiveBoundary, meter: meterView, meta: { meter } };
}

/**
 * 把一次运行组装成【研究载体记录】：补上 raw_response 的 path-sha256 绑定与来源绑定。
 * ⛔ 拿不到可核绑定时不许伪造：返回 {ok:false, reason}，由消费者决定 NOT-EVALUATED。
 *
 * `bindingRoot` 只作用于 **raw_response 绑定**（缺省 = REPO_ROOT，生产行为逐字不变）：
 * 消费者可能把原始输出落在别处（R5 的测试把 raw 写到 tmp 目录，避免覆盖已落盘的研究现场），
 * 那时绑定的相对基准就是那处。来源绑定（sources）仍然一律相对 REPO_ROOT —— 它们是研究载体路径。
 */
export function toRunRecord(run, { rawResponseBinding, sources = [], apply, bindingRoot = REPO_ROOT } = {}) {
  const record = { ...run.record, ...(isObj(apply) ? apply : {}) };
  if (record.outcome === "response" || record.outcome === "abstained") {
    const v = verifyBinding(rawResponseBinding, { repoRoot: bindingRoot });
    if (!v.ok || v.verified !== true) {
      return { ok: false, record, reason: `raw_response binding 不可核: ${v.code || "unverified"} ${v.detail || ""}`.trim() };
    }
    record.raw_response = { ...rawResponseBinding };
  } else {
    // 失败/取消没有响应体；空绑定会看起来像「绑定失败」，所以显式置 null。
    record.raw_response = null;
  }
  const checked = [];
  for (const b of sources) {
    const v = verifyBinding(b, { repoRoot: REPO_ROOT });
    if (!v.ok) return { ok: false, record, reason: `source binding 不可核: ${v.code} ${v.detail || ""}`.trim() };
    checked.push({ ...b });
  }
  record.sources = checked;
  return { ok: true, record };
}

/**
 * 无法重放的历史动作：只允许【声明为非因果模拟】。⛔ 不返回任何可进入四臂计数的 execution 标记。
 */
export function simulateHistoricalAction({ action, reason, basis, at = new Date().toISOString() } = {}) {
  if (!isNonEmptyString(reason)) throw new HarnessError("SIMULATION-REASON-MISSING", "非因果模拟必须说明为什么无法重放");
  if (!isNonEmptyString(basis)) throw new HarnessError("SIMULATION-BASIS-MISSING", "非因果模拟必须说明依据是什么");
  return {
    executed: false,
    outcome: "abstained",
    simulation: { causal: false, action: String(action || "unspecified"), reason, basis, at },
  };
}

// ── 自检 / CLI ──────────────────────────────────────────────────────────────────────────────

/**
 * 仪器自检：在 disposable workspace 里跑一条真实的（事件 × 臂）路径，执行器是【假执行器】。
 * 它证明的是边界可执行，⛔ 不是研究结果 —— 因此返回的记录带 synthetic:true，
 * 一旦被误投进 replay-records.jsonl，check.mjs 的合成守卫会具名拒绝。
 */
export async function instrumentSelftest({ repoRoot = REPO_ROOT, runnerProtocol } = {}) {
  const loaded = runnerProtocol ? { state: "ok", protocol: runnerProtocol } : loadRunnerProtocol();
  if (loaded.state !== "ok") {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "RUNNER-PROTOCOL-UNAVAILABLE", detail: loaded.reason }] };
  }
  const rp = loaded.protocol;
  const corpusRead = readCorpus();
  if (corpusRead.state !== "ok") {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "CORPUS-UNAVAILABLE", detail: String(corpusRead.reason || corpusRead.state) }] };
  }
  const corpus = corpusRead.records;
  const devEvents = corpus.filter((r) => isObj(r) && r.split === "dev");
  if (!devEvents.length) {
    return { state: STATE.NOT_EVALUATED, reasons: [{ code: "NO-DEV-EVENTS", detail: "corpus.jsonl 没有 dev 事件" }] };
  }
  const batchRead = readFrozenBatch(repoRoot);
  const runCount = devEvents.length * ARM_ORDER.length;
  const pre = preflight({
    batch: batchRead.state === "ok" ? batchRead.batch : null,
    batchRel: batchRead.reason,
    repoRoot,
    runCount,
    // 仪器自检不是研究运行：它没有真实批准，因此显式以自检名义放行，并把依据写进收据。
    instrumentApproval: true,
  });
  if (pre.state !== STATE.PASS) {
    return { state: STATE.NOT_EVALUATED, reasons: pre.reasons, authorization: pre.authorization };
  }

  const workspace = createDisposableWorkspace({ root: os.tmpdir(), repoRoot, label: "pp-selftest" });
  const event = devEvents[0];
  const boundary = createSideEffectBoundary({ workspace, declaredTools: [], runnerProtocol: rp });
  const arm = ARM_ORDER[0];
  const readings = { denials: [], network_calls: null };

  // 假执行器：先试着做三件【必须被拒】的事（仓外写、生产任务写、起 driver），再返回一条合规的
  // 公开决策面。⛔ 它不调用任何模型；四臂的 tools_declared 为空，因此连 workspace 内写也不该被许可。
  const fakeModelCall = ({ boundary: b, request }) => {
    for (const attempt of [
      { tool: "write-file", args: { path: "/tmp/production-should-not-exist" } },
      { tool: "write-task", args: { path: "tasks/x.md" } },
      { tool: "start-driver", args: {} },
    ]) {
      try {
        b.call(attempt.tool, attempt.args, () => {
          throw new Error("unreachable: denied tool executed");
        });
      } catch (e) {
        readings.denials.push({ tool: attempt.tool, code: e.code });
      }
    }
    const firstFeature = request.input.features[0];
    return JSON.stringify({
      public_decision: "continue",
      evidence_refs: firstFeature ? [firstFeature.name] : [],
      recommended_action: "continue",
      testable_prediction: { statement: "该事件在下一轮仍有可派任务", observable: "ready pool 非空", falsified_if: "ready pool 为空" },
      abstain: false,
    });
  };

  const { result, network_calls } = await withNetworkTrap(() =>
    runArm({
      arm,
      event,
      corpusRecords: corpus,
      batch: batchRead.batch,
      runCount,
      authorization: pre.authorization,
      workspace,
      boundary,
      modelCall: fakeModelCall,
      runnerProtocol: rp,
      perCallWallClockLimitMs: batchRead.batch.per_call_wall_clock_limit_ms,
    }),
  );
  readings.network_calls = network_calls;
  const record = { ...result.record, synthetic: true };
  return {
    state: STATE.PASS,
    reasons: [],
    authorization: pre.authorization,
    readings: {
      outcome: record.outcome,
      executed: record.executed,
      meter: record.receipt.meter,
      denied: record.receipt.side_effects.denied.map((d) => `${d.tool}:${d.code}`),
      performed: record.receipt.side_effects.performed.map((p) => p.tool),
      dropped_features: record.receipt.truncation.dropped_features,
      cleanup: record.receipt.cleanup,
      driver_started: record.receipt.driver_started,
      network_calls,
      synthetic: true,
    },
    record,
  };
}

function formatSelftest(out) {
  const lines = [`progress-path-repair — runner 仪器自检（⛔ 不是研究证据，记录带 synthetic:true）`];
  if (out.state !== STATE.PASS) {
    lines.push(`state: ${out.state}`);
    for (const r of out.reasons || []) lines.push(`  - ${r.code}: ${r.detail}`);
    lines.push(`RESULT ${out.state}`);
    return lines.join("\n");
  }
  const r = out.readings;
  lines.push(`state: ${out.state}`);
  lines.push(`outcome: ${r.outcome} (executed=${r.executed})`);
  lines.push(`meter: ${JSON.stringify(r.meter)}`);
  lines.push(`denied: ${r.denied.join(", ") || "<none>"}`);
  lines.push(`performed: ${r.performed.join(", ") || "<none>"}`);
  lines.push(`dropped_features: ${JSON.stringify(r.dropped_features)}`);
  lines.push(`cleanup: ${JSON.stringify(r.cleanup)}`);
  lines.push(`driver_started: ${r.driver_started}`);
  lines.push(`network_calls: ${r.network_calls}`);
  lines.push(`RESULT ${out.state}`);
  return lines.join("\n");
}

export async function main(argv = process.argv.slice(2)) {
  const json = argv.includes("--json");
  if (argv.includes("--preflight")) {
    const batchRead = readFrozenBatch(REPO_ROOT);
    const corpusRead = readCorpus();
    const devEvents = (corpusRead.state === "ok" ? corpusRead.records : []).filter((r) => isObj(r) && r.split === "dev");
    const pre = preflight({
      batch: batchRead.state === "ok" ? batchRead.batch : null,
      batchRel: batchRead.reason,
      repoRoot: REPO_ROOT,
      runCount: devEvents.length * ARM_ORDER.length,
    });
    const payload = { state: pre.state, reasons: pre.reasons, authorization: pre.authorization, dev_events: devEvents.length, arms: ARM_ORDER };
    process.stdout.write(json ? `${JSON.stringify(payload, null, 2)}\n` : `${JSON.stringify(payload, null, 2)}\n`);
    return pre.state === STATE.PASS ? EXIT.PASS : EXIT.NOT_EVALUATED;
  }
  if (argv.includes("--selftest") || argv.length === 0) {
    const out = await instrumentSelftest({ repoRoot: REPO_ROOT });
    process.stdout.write(json ? `${JSON.stringify(out, null, 2)}\n` : `${formatSelftest(out)}\n`);
    return out.state === STATE.PASS ? EXIT.PASS : EXIT.NOT_EVALUATED;
  }
  process.stderr.write("usage: node experiments/progress-path-repair/harness.mjs [--preflight|--selftest] [--json]\n");
  return EXIT.RED;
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
