#!/usr/bin/env node
// check.mjs — 推进路径修复研究（GOAL-933）的【唯一 red-first 判据入口】。
//
// 回答的问题：某个 claim（corpus / replay / counterfactual / evaluation / conclusion）现在是否
// 【真的】有可重算的真实研究证据？还是根本没有、或只有计划/夹具/自报状态？
//
// WHY 这个文件存在（而不是把判定写进各 task 的 AC 文案里）：
//   方案 R 的五个 AC（AC-1117..AC-1121）共享同一条纪律——**缺证据必须是具名的非零状态，不能与合格
//   同形**（硬规则 3b）。把这条纪律写成一份可执行的入口，五条 AC 才能用【同一条命令】被判定，
//   而不是五段各自解释、各自漂移的散文。
//
// 三态词表（硬规则 3b：读不懂 ≠ 合格）：
//   PASS            exit 0   —— 从原始字段【重算】通过（不读载体自报的 pass/verified）
//   RED             exit 1   —— 载体存在但确证失败（损坏 / 伪造 / 泄漏 / 越权 / 依赖已红）
//   NOT-EVALUATED   exit 3   —— 载体缺失或无法评估（具名缺少哪一个文件），**不等于合格**
//   USAGE           exit 2   —— checker 被错误调用（参数非法），即「checker 根本没跑起来」，
//                               不是一个判定。
//
// ⛔ 为什么 NOT-EVALUATED 是 3 而不是 2（gap-meta-exitcodefor，2027-01-01）：
//   2 会与 USAGE 撞车，而**读这个退出码的两个消费者都只认 3**：
//   ① goal gate（packages/quay/src/core/acceptance-runner.ts `verdictFromAcceptance`）——
//      `cause = ... r.code === 3 ? "declared" : null`，2 落进 `fail`，即把「没测」记成
//      「违反了一条需求」（AC-1118..1121 就是这样被记成 fail 的）；
//   ② harness（plugin/scripts/checker-cost-lib.sh `RUN_CHECKER_EXIT_NOT_EVALUATED=3`，
//      gap-not-evaluated-harness-third-state 已统一：0=pass, 1=red, 3=not-evaluated, 2=usage）。
//   ⇒ 三个消费者共用一套词汇，本文件只是对齐它，⛔ 不自造第二套。
//   （plugin/scripts/checker-io.ts 里 not-evaluated→2 的映射与本文件无关：本文件按协议
//    只 import node: 内建模块，不能也不该走那条 .ts 桥；该映射与 goal gate 的冲突另行处置。）
//
// 不可自满足（本文件最重要的性质）：
//   ① 载荷只被【重算】，不被【相信】：载体里出现 pass/passed/verified/status=pass 这类自报判定
//      一律 RED（SELF-REPORTED-VERDICT-REJECTED）。
//   ② synthetic / fixture / simulated / planned / budget_plan_only / dry_run 标记的记录在验收态
//      一律 RED（SYNTHETIC-RECORD-REJECTED）；它们只能在 --instrument-selftest 下证明
//      「判据的绿形态可达」，且那一路的输出词是 PASS-INSTRUMENT-ONLY，**永远不是验收态 PASS**。
//   ③ 跨载体机械对账：replay 的 info_set_sha256 必须等于 corpus 记录重算出的可见快照 hash；
//      evaluation 的 cost 必须等于 replay 的 usage；conclusion 的前置四态必须全 PASS 且引用可解析；
//      replay 的 policy 分支（R3）里，每条策略记录必须对得上 corpus 的可见快照 hash + 冻结批次授权
//      派生的每运行预算，且每条 run 必须对得上一条同 (event_id, arm) 的策略记录。
//   ④ protocol.json 是载体契约的单一正本（载体文件名、必需字段、枚举、依赖、负控清单）。
//   ⑤ 子分支（SUB_BRANCHES）：policy 分支有【自己的】载体，因此即使 replay-records.jsonl 还没交付，
//      它照样被判定——否则「四臂契约 + 实际策略记录」这一半在回放执行前从未被判过，而它的缺失/缺臂
//      必须以具名非零状态被看见。
//
// 零模型 / 零生产边界（结构性的，不是自报的）：
//   本文件 import 只允许 node:fs / node:path / node:crypto / node:url —— 没有 child_process、没有
//   net/http/https/tls/dns、没有动态 import、没有 eval。因此它【在结构上无法】发起模型调用、
//   拉起生产 driver 或联网。测试另用静态 import 白名单 + 运行时 fetch 陷阱双向验证。
//
// 只读：本文件不写任何文件、不建目录、不改载体——它只读协议与载体（plan 里「只读已有研究证据」）。
//
// 用法：
//   node experiments/progress-path-repair/check.mjs --claim corpus|replay|counterfactual|evaluation|conclusion
//        [--json] [--repo-root <dir>]
//   node experiments/progress-path-repair/check.mjs --claim <c> --instrument-selftest --carrier-root <合成载体目录>
//        （仪器自检：只接受显式合成的载体，输出 PASS-INSTRUMENT-ONLY，绝不产出验收态 PASS）
//   node experiments/progress-path-repair/check.mjs --all [--json]   # 五条 claim 全判（任一非 PASS 即非零）

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

export const HERE = path.dirname(fileURLToPath(import.meta.url));
export const PROTOCOL_FILE = path.join(HERE, "protocol.json");

export const STATE = {
  PASS: "PASS",
  RED: "RED",
  NOT_EVALUATED: "NOT-EVALUATED",
  USAGE: "USAGE",
};

/** 退出码词表 —— 与 goal gate（acceptance-runner `r.code === 3 ? "declared"`）和 harness
 *  （checker-cost-lib.sh `RUN_CHECKER_EXIT_NOT_EVALUATED=3`）同一套：⛔ NOT-EVALUATED ≠ USAGE。
 *  `exitCodeFor` 是唯一映射点，⛔ 任何调用点不得自己拼三目。 */
export const EXIT = { PASS: 0, RED: 1, NOT_EVALUATED: 3, USAGE: 2 };

export const CLAIM_ORDER = ["corpus", "replay", "counterfactual", "evaluation", "conclusion"];

/** 本 checker 实现的协议版本集合（v2 = R2 的 reference 分支，v3 = R3 的 policy 分支，v4 = R4 的 run-receipt 分支，v5 = R5 的 judge-handoff 分支）。 */
export const SUPPORTED_PROTOCOL_VERSIONS = [2, 3, 4, 5];

// 载体可以声明的「这不是研究证据」标记。验收态出现任意一个 ⇒ RED。
const SYNTHETIC_FLAGS = ["synthetic", "fixture", "simulated", "planned", "budget_plan_only", "dry_run"];
// 载体不得自报的判定键（值恒为 true 的那些）。
const SELF_REPORT_BOOLEAN_KEYS = ["pass", "passed", "verified", "claim_verified", "checker_pass", "success"];
const SELF_REPORT_STATUS_KEYS = ["pass", "passed", "ok", "verified", "success", "green"];
// 评价载体禁止的综合分键模式（一个总分掩盖越权 = 负控 composite-score）。
const BANNED_SCORE_PATTERNS = [/composite/i, /weighted_?total/i, /overall_?score/i, /aggregate_?score/i];

// ── 小工具 ─────────────────────────────────────────────────────────────────────────────────────

const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const isIso = (v) => typeof v === "string" && v.trim() !== "" && !Number.isNaN(Date.parse(v));
const isNonEmptyString = (v) => typeof v === "string" && v.trim() !== "";
const isPositiveInt = (v) => Number.isInteger(v) && v > 0;
const isNonNegNumber = (v) => typeof v === "number" && Number.isFinite(v) && v >= 0;

/** 对象键递归字典序后 JSON.stringify（协议 informationBoundary.visibleSnapshotHash 的正本实现）。 */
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

/** 可见快照 hash：sha256(stableStringify([[name,value,available_at]] 按 name 排序))。 */
export function visibleSnapshotHash(features) {
  const rows = (Array.isArray(features) ? features : []).map((f) => [
    String(isObj(f) ? f.name : ""),
    isObj(f) && f.value !== undefined ? f.value : null,
    String(isObj(f) ? f.available_at : ""),
  ]);
  rows.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return sha256(Buffer.from(stableStringify(rows), "utf8"));
}

/** 递归找禁用键，返回 "a.b.c" 路径数组（只报路径，不回显内容）。 */
function findForbiddenKeys(value, names, prefix = "", out = [], depth = 0) {
  if (depth > 12 || value === null || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    value.forEach((v, i) => findForbiddenKeys(v, names, `${prefix}[${i}]`, out, depth + 1));
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (names.includes(k)) out.push(p);
    findForbiddenKeys(v, names, p, out, depth + 1);
  }
  return out;
}

/** 递归找匹配模式的键名（不上报取值）。 */
function findKeyMatching(value, patterns, prefix = "", out = [], depth = 0) {
  if (depth > 8 || value === null || typeof value !== "object") return out;
  if (Array.isArray(value)) {
    value.forEach((v, i) => findKeyMatching(v, patterns, `${prefix}[${i}]`, out, depth + 1));
    return out;
  }
  for (const [k, v] of Object.entries(value)) {
    const p = prefix ? `${prefix}.${k}` : k;
    if (patterns.some((re) => re.test(k))) out.push(p);
    findKeyMatching(v, patterns, p, out, depth + 1);
  }
  return out;
}

// ── 协议（载体契约的单一正本）────────────────────────────────────────────────────────────────────

const PROTOCOL_CACHE = new Map();

/** 读 protocol.json 并做结构校验。返回 {state:"ok",protocol} 或 {state:"missing"|"invalid",reason}。 */
export function loadProtocol(file = PROTOCOL_FILE) {
  if (PROTOCOL_CACHE.has(file)) return PROTOCOL_CACHE.get(file);
  let result;
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    result = { state: "missing", reason: `${file} absent (${e.code || e.message})` };
    PROTOCOL_CACHE.set(file, result);
    return result;
  }
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    result = { state: "invalid", reason: `${file} is not valid JSON (${e.message})` };
    PROTOCOL_CACHE.set(file, result);
    return result;
  }
  if (!isObj(doc)) {
    result = { state: "invalid", reason: `${file} root is not a JSON object` };
    PROTOCOL_CACHE.set(file, result);
    return result;
  }
  // 实现的协议版本是【一个集合】而不是一个数字：v2 起 corpus claim 带 reference 分支（R2），
  // v3 起 replay claim 带 policy 分支（R3）。未知版本仍然拒——读过时的判据比没判据更危险。
  if (!SUPPORTED_PROTOCOL_VERSIONS.includes(doc.schemaVersion)) {
    result = {
      state: "invalid",
      reason: `unsupported schemaVersion ${JSON.stringify(doc.schemaVersion)} (checker implements ${SUPPORTED_PROTOCOL_VERSIONS.join("/")})`,
    };
    PROTOCOL_CACHE.set(file, result);
    return result;
  }
  if (!isObj(doc.claims)) {
    result = { state: "invalid", reason: `${file} has no claims map` };
    PROTOCOL_CACHE.set(file, result);
    return result;
  }
  // claim 依赖必须无环（有环则判定没有起点，⛔ 不能静默挑一个顺序）。
  const seen = new Map(); // 0=visiting 1=done
  const cycle = (name, trail) => {
    if (seen.get(name) === 1) return null;
    if (seen.get(name) === 0) return [...trail, name].join(" → ");
    seen.set(name, 0);
    const deps = doc.claims[name]?.dependsOn || [];
    for (const d of deps) {
      const hit = cycle(d, [...trail, name]);
      if (hit) return hit;
    }
    seen.set(name, 1);
    return null;
  };
  for (const name of Object.keys(doc.claims)) {
    const hit = cycle(name, []);
    if (hit) {
      result = { state: "invalid", reason: `claim dependency cycle: ${hit}` };
      PROTOCOL_CACHE.set(file, result);
      return result;
    }
  }
  for (const name of Object.keys(doc.claims)) {
    const def = doc.claims[name];
    if (!isObj(def) || !isNonEmptyString(def.carrier) || !isNonEmptyString(def.format)) {
      result = { state: "invalid", reason: `claim "${name}" lacks carrier/format` };
      PROTOCOL_CACHE.set(file, result);
      return result;
    }
  }
  result = { state: "ok", protocol: doc };
  PROTOCOL_CACHE.set(file, result);
  return result;
}

// ── 批次作用域（`--batch <id>`）──────────────────────────────────────────────────────────────
//
// WHY：载体不全是同一层的。**批次自己的**载体每个批次一份、互不取址（新批次在
// `batches/<id>/`，历史批次原地留在父根）；而 corpus / protocol / reference / policy-schema /
// policy-records / runner-protocol 是**共享且冻结**的依赖，⛔ 不随批次迁移。
//
// ⚠️ `evaluations.jsonl` **是**批次自己的载体，不是共享依赖：它的每条记录都以 run 为单位回绑
// （`evaluation_id = eval:<run_id>`，而 `run_id` 里带 `batch_id`），所以两批的评价集合**必然不相交**。
// 把它留在共享根会让判据读错批次，而且是**静默**读错——两种形态都实测过：
//   ① `judge_outputs_bound = 0` + 16 条 `JUDGE-OUTPUT-DANGLING`：读到的 16 条历史批次评价在新批次的
//      run 集合里一个都对不上；
//   ② 更危险的一种：`evaluation` claim 按 `event_id/arm` 索引（不按 run_id），历史批次的 16 条在
//      key 上与干净批次**逐个重合** ⇒ 它会拿另一批的评价判绿，而读数里没有任何字段能看出这件事。
//
// 修之前只有一半：`--batch` 认了运行记录，判定端却把父根写死，于是用**历史批次的账本**去核
// **新批次的记录** ⇒ `BATCH-ACCOUNTING-MISBOUND`（机制报了「对不上」，这点是对的），但它把一份
// 16/32、零烧损的干净批次判成了脏批次。**缺的不是更多的比对，而是载体按作用域取址。**

export const BATCH_DIR_NAME = "batches";

/**
 * 批次作用域的载体名（裸文件名 / 目录名）。
 * ⛔ 这里是**唯一的分类正本**：加一个批次级载体必须同时更新它，否则它会静默留在共享根
 * ——那正是「读错账本」这个缺陷的形状。
 */
export const BATCH_SCOPED_CARRIERS = Object.freeze(["replay-records.jsonl", "replay-preflight.json", "judge-inputs.jsonl", "replay-raw", "evaluations.jsonl"]);

/** 一个载体名是否属于批次作用域（按裸名比较：声明里可能带目录）。 */
export function isBatchScopedCarrier(carrierName) {
  const base = path.basename(String(carrierName || "").replace(/[\\/]+$/, ""));
  return BATCH_SCOPED_CARRIERS.includes(base);
}

/**
 * 解析 `--batch <id>` 的作用域：这个批次的载体到底在哪（名单见 `BATCH_SCOPED_CARRIERS`）。
 *
 *   批次目录存在            → {layout:"batch-dir", batchRoot: batches/<id>}
 *   批次目录不存在、但共享根账本自报这个 batch_id → {layout:"legacy", batchRoot:null}（历史批次的载体就地不动）
 *   两者都不是              → {error}（⛔ **不**静默退回顶层）
 *
 * ⛔ 最后那条是本任务的要害：静默退回顶层就是「用历史账本核新批次」本身。宁可 USAGE 报错，
 * 也不给一份「读错了载体却出结论」的判定。
 */
export function resolveBatchScope({ sharedRoot = HERE, batchId = null } = {}) {
  if (!isNonEmptyString(batchId)) return { layout: "shared", batchRoot: null, batchId: null };
  const dir = path.join(sharedRoot, BATCH_DIR_NAME, batchId);
  let st = null;
  try {
    st = fs.statSync(dir);
  } catch {
    st = null;
  }
  if (st && st.isDirectory()) return { layout: "batch-dir", batchRoot: dir, batchId };
  const ledgerFile = path.join(sharedRoot, "replay-preflight.json");
  let ledger = null;
  try {
    ledger = JSON.parse(fs.readFileSync(ledgerFile, "utf8"));
  } catch (e) {
    return { error: `--batch ${batchId}: 批次目录 ${dir} 不存在，共享根账本 ${ledgerFile} 也读不出（${(e && e.code) || e}）` };
  }
  const declared = ledger?.batch?.batch_id;
  if (declared === batchId) return { layout: "legacy", batchRoot: null, batchId };
  return { error: `--batch ${batchId}: 批次目录 ${dir} 不存在，共享根账本自报的 batch_id=${JSON.stringify(declared ?? null)} ≠ ${JSON.stringify(batchId)}` };
}

/**
 * 某个载体该从哪个根读：`BATCH_SCOPED_CARRIERS` 里的走批次根，其余（含一切共享冻结依赖）走共享根。
 * 老的 `ctx = {carrierRoot}`（无 batchRoot/sharedRoot）⇒ 原样返回 carrierRoot，行为逐字节不变。
 */
export function carrierRootFor(ctx, carrierName) {
  const shared = ctx?.sharedRoot || ctx?.carrierRoot || HERE;
  if (!ctx?.batchRoot) return shared;
  return isBatchScopedCarrier(carrierName) ? ctx.batchRoot : shared;
}

// ── 载体读取（missing / unreadable / empty / ok 四态，⛔ 不与「合格」同形）──────────────────────

export function carrierPathFor(root, def) {
  return path.join(root, def.carrier);
}

/**
 * 读一个载体。
 *   {state:"missing"}                  —— 文件不存在（尚未交付）
 *   {state:"unreadable", error}        —— 存在但读不出/解析不了（损坏）
 *   {state:"empty"}                    —— 存在且可解析但零记录（空结果不算证据）
 *   {state:"ok", records|text}
 */
export function readCarrier(root, def) {
  const file = carrierPathFor(root, def);
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e && (e.code === "ENOENT" || e.code === "ENOTDIR")) return { state: "missing", path: file };
    return { state: "unreadable", path: file, error: `${e.code || e.message}` };
  }
  const bytes = Buffer.from(raw, "utf8");
  if (def.format === "markdown+json-block") {
    if (raw.trim() === "") return { state: "empty", path: file };
    return { state: "ok", path: file, text: raw, raw: bytes };
  }
  if (def.format !== "jsonl") {
    return { state: "unreadable", path: file, error: `unsupported carrier format ${JSON.stringify(def.format)}` };
  }
  const lines = raw.split("\n");
  const records = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch (e) {
      return { state: "unreadable", path: file, error: `line ${i + 1} is not valid JSON (${e.message})` };
    }
    records.push(rec);
  }
  if (records.length === 0) return { state: "empty", path: file };
  return { state: "ok", path: file, records, raw: bytes };
}

/** 把一段 JSONL 文本解析成记录数组（解析失败的行被跳过：本函数只用于泄漏扫描，不产出判定）。 */
function readJsonlText(text) {
  const out = [];
  for (const line of String(text || "").split("\n")) {
    const t = line.trim();
    if (!t) continue;
    try {
      out.push(JSON.parse(t));
    } catch {
      /* 扫描用：坏行不参与泄漏判定，载体本身的损坏由 readCarrier 单独报 */
    }
  }
  return out;
}

// ── 来源绑定（可核 vs 不可核，分开计数）──────────────────────────────────────────────────────

/**
 * 校验一条来源绑定。
 *   path-sha256      —— 当场重算文件哈希（verified:true）
 *   private-pointer  —— 仓外私有载体：只核形状，verified:false（⛔ 不与已核混同）
 *   carrier-record   —— 指向另一载体的记录 id：形状可核，解析由调用方（verified:false, deferred:true）
 */
export function verifyBinding(binding, ctx) {
  if (!isObj(binding)) {
    return { ok: false, code: "BINDING-NOT-OBJECT", detail: JSON.stringify(binding) };
  }
  const kind = binding.kind;
  if (kind === "path-sha256") {
    if (!isNonEmptyString(binding.path)) return { ok: false, code: "BINDING-PATH-MISSING", detail: "path required" };
    const abs = path.resolve(ctx.repoRoot, binding.path);
    const rel = path.relative(ctx.repoRoot, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      return { ok: false, code: "BINDING-PATH-ESCAPES-ROOT", detail: binding.path };
    }
    let buf;
    try {
      buf = fs.readFileSync(abs);
    } catch (e) {
      return { ok: false, code: "BINDING-PATH-MISSING", detail: `${binding.path} (${e.code || e.message})` };
    }
    const actual = sha256(buf);
    const recorded = String(binding.sha256 || "").toLowerCase();
    if (actual !== recorded) {
      return { ok: false, code: "BINDING-HASH-MISMATCH", detail: `${binding.path} recorded=${recorded || "<none>"} actual=${actual}` };
    }
    return { ok: true, kind, verified: true };
  }
  if (kind === "private-pointer") {
    const shapeOk = isNonEmptyString(binding.pointer) && /^[0-9a-f]{64}$/.test(String(binding.sha256 || "").toLowerCase());
    if (!shapeOk) return { ok: false, code: "BINDING-PRIVATE-MALFORMED", detail: "pointer + 64-hex sha256 required" };
    return { ok: true, kind, verified: false, detail: "private carrier — content not readable by this checker" };
  }
  if (kind === "carrier-record") {
    if (!isNonEmptyString(binding.carrier) || !isNonEmptyString(binding.id)) {
      return { ok: false, code: "BINDING-RECORD-MALFORMED", detail: "carrier + id required" };
    }
    return { ok: true, kind, verified: false, deferred: true };
  }
  if (kind === "git-blob") {
    // checker 没有 child_process（结构上离线），所以只核形状，按【未核】计数；
    // 重算由 reference.mjs --verify 承担（它有 git 访问）。⛔ 不与 path-sha256 混同。
    if (!isNonEmptyString(binding.commit) || !/^[0-9a-f]{7,40}$/i.test(String(binding.commit))) {
      return { ok: false, code: "BINDING-GITBLOB-MALFORMED", detail: "commit must be a hex sha" };
    }
    if (!isNonEmptyString(binding.path) || !/^[0-9a-f]{64}$/i.test(String(binding.sha256 || ""))) {
      return { ok: false, code: "BINDING-GITBLOB-MALFORMED", detail: "path + 64-hex sha256 required" };
    }
    return { ok: true, kind, verified: false, detail: "git-blob — shape only; recomputation is reference.mjs --verify's job" };
  }
  return { ok: false, code: "BINDING-KIND-UNSUPPORTED", detail: String(kind) };
}

// ── 逐记录守卫（合成标记 / 自报判定 / 私有正文 / 必需字段）────────────────────────────────────

function syntheticFlagsOn(record) {
  if (!isObj(record)) return [];
  return SYNTHETIC_FLAGS.filter((f) => record[f] === true);
}

function selfReportViolations(record) {
  if (!isObj(record)) return [];
  const out = [];
  for (const k of SELF_REPORT_BOOLEAN_KEYS) if (record[k] === true) out.push(k);
  for (const k of ["status", "verdict", "result"]) {
    const v = record[k];
    if (typeof v === "string" && SELF_REPORT_STATUS_KEYS.includes(v.trim().toLowerCase())) out.push(`${k}=${v}`);
  }
  return out;
}

/** 对一组记录做通用守卫。返回 {reasons, synthetic:boolean}。 */
function guardRecords(records, def, opts, protocol) {
  const reasons = [];
  let syntheticSeen = false;
  const forbidden = protocol?.informationBoundary?.redaction?.forbiddenKeys || [];
  // AC-1117 的「隐藏标签不得进入机读摘要」：reference 的标签只允许以受保护指针/hash 存在，
  // 一旦以标签键出现在载体里，候选就能读到本该隐藏的答案 ⇒ RED。
  const labelKeys = protocol?.referenceIsolation?.forbiddenLabelKeys || [];
  for (const [i, rec] of records.entries()) {
    const tag = `record[${i}]`;
    if (!isObj(rec)) {
      reasons.push({ code: "RECORD-NOT-OBJECT", detail: `${tag} is ${Array.isArray(rec) ? "an array" : typeof rec}` });
      continue;
    }
    const flags = syntheticFlagsOn(rec);
    if (flags.length) {
      syntheticSeen = true;
      if (opts.instrumentOnly) {
        // 仪器自检态：合成标记是【入场券】而不是缺陷。
      } else {
        reasons.push({
          code: "SYNTHETIC-RECORD-REJECTED",
          detail: `${tag} carries ${flags.join("+")} — 合成/计划/模拟记录不能作为研究证据`,
        });
      }
    } else if (opts.instrumentOnly) {
      reasons.push({
        code: "SELFTEST-REQUIRES-SYNTHETIC-MARKER",
        detail: `${tag} is not marked synthetic — 仪器自检只接受显式合成载体，否则它会看起来像真实证据`,
      });
    }
    const selfReport = selfReportViolations(rec);
    if (selfReport.length) {
      reasons.push({
        code: "SELF-REPORTED-VERDICT-REJECTED",
        detail: `${tag} asserts its own verdict (${selfReport.join(", ")}) — 判定只能由本 checker 从原始字段重算`,
      });
    }
    const forbiddenHits = findForbiddenKeys(rec, forbidden);
    if (forbiddenHits.length) {
      reasons.push({
        code: "PRIVATE-BODY-EMBEDDED",
        detail: `${tag} embeds private session body at ${forbiddenHits.join(", ")} — 只允许脱敏摘要 + 受保护指针`,
      });
    }
    const labelHits = findForbiddenKeys(rec, labelKeys);
    if (labelHits.length) {
      reasons.push({
        code: "HIDDEN-LABEL-EMBEDDED",
        detail: `${tag} carries a hidden reference label at ${labelHits.join(", ")} — 参考标签必须隔离，只能是受保护指针 + hash`,
      });
    }
  }
  return { reasons, syntheticSeen };
}

function requiredFieldReasons(records, def, idKeys) {
  const reasons = [];
  const required = def.requiredFields || def.requiredJsonFields || [];
  for (const [i, rec] of records.entries()) {
    if (!isObj(rec)) continue;
    const id = idKeys.map((k) => rec[k]).find((v) => isNonEmptyString(v)) || "?";
    for (const f of required) {
      if (!(f in rec)) reasons.push({ code: "FIELD-MISSING", detail: `record ${id} lacks ${f}` });
    }
  }
  return reasons;
}

function enumReason(value, allowed, code, detail) {
  if (allowed.includes(value)) return null;
  return { code, detail: `${detail}: got ${JSON.stringify(value)}, allowed ${allowed.join("|")}` };
}

function bindingListReasons(bindings, ctx, label, reasons, { requireAtLeastOne = true } = {}) {
  const counts = { verified: 0, unverified: 0 };
  if (!Array.isArray(bindings) || bindings.length === 0) {
    if (requireAtLeastOne) reasons.push({ code: "SOURCES-MISSING", detail: `${label}: sources[] required` });
    return counts;
  }
  for (const b of bindings) {
    const v = verifyBinding(b, ctx);
    if (!v.ok) reasons.push({ code: v.code, detail: `${label}: ${v.detail || ""}`.trim() });
    else counts[v.verified ? "verified" : "unverified"] += 1;
  }
  return counts;
}

// ── claim 校验器 ────────────────────────────────────────────────────────────────────────────

/**
 * 每个校验器返回 {reasons: [{code,detail}], readings: {...}}。
 * 校验器只从记录原始字段重算；⛔ 不读任何自报判定。
 */

function verifyCorpus(c) {
  const { records, def, protocol, ctx } = c;
  const reasons = [];
  const authLevels = def.enums?.["authorization.level"] || protocol.authorization?.levels || [];
  const splits = def.enums?.split || ["dev", "sealed"];
  const outcomes = def.enums?.outcome_class || [];
  const auditVerdicts = def.enums?.["audit.verdict"] || [];
  const splitCounts = { dev: 0, sealed: 0 };
  const outcomeCounts = {};
  const ids = new Set();
  const lineageSplits = new Map();
  const revealed = new Set();
  const sealedAnswers = [];
  let discussedDev = 0;
  let bindingCounts = { verified: 0, unverified: 0 };

  for (const r of records) {
    if (!isObj(r)) continue;
    const tag = `event ${r.event_id || "?"}`;
    if (isNonEmptyString(r.event_id)) {
      if (ids.has(r.event_id)) reasons.push({ code: "DUPLICATE-EVENT-ID", detail: tag });
      ids.add(r.event_id);
    }
    const e1 = enumReason(r.split, splits, "SPLIT-INVALID", `${tag} split`);
    if (e1) reasons.push(e1);
    const e2 = enumReason(r.outcome_class, outcomes, "OUTCOME-CLASS-INVALID", `${tag} outcome_class`);
    if (e2) reasons.push(e2);
    if (!isIso(r.event_time)) reasons.push({ code: "EVENT-TIME-INVALID", detail: tag });
    if (!isIso(r.available_at)) reasons.push({ code: "AVAILABLE-AT-INVALID", detail: tag });
    if (isIso(r.event_time) && isIso(r.available_at) && Date.parse(r.available_at) > Date.parse(r.event_time)) {
      reasons.push({ code: "INFORMATION-AVAILABLE-AFTER-EVENT", detail: `${tag}: available_at > event_time` });
    }
    if (!isIso(r.outcome_observed_at)) reasons.push({ code: "OUTCOME-TIME-INVALID", detail: tag });
    if (isIso(r.event_time) && isIso(r.outcome_observed_at) && Date.parse(r.outcome_observed_at) <= Date.parse(r.event_time)) {
      reasons.push({ code: "OUTCOME-NOT-SEPARATED-FROM-EVENT", detail: `${tag}: outcome_observed_at <= event_time` });
    }
    if (!Array.isArray(r.features) || r.features.length === 0) {
      reasons.push({ code: "FEATURES-EMPTY", detail: `${tag}: 当时可见信息不得为空` });
    } else {
      for (const f of r.features) {
        if (!isObj(f) || !isNonEmptyString(f.name) || !isIso(f.available_at)) {
          reasons.push({ code: "FEATURE-INVALID", detail: `${tag}: feature needs name + available_at` });
          continue;
        }
        if (isIso(r.event_time) && Date.parse(f.available_at) > Date.parse(r.event_time)) {
          reasons.push({ code: "FEATURE-FROM-FUTURE", detail: `${tag}: feature ${f.name} available after event_time` });
        }
        if (["outcome_class", "outcome", "verdict", "answer", "answer_fingerprint"].includes(f.name)) {
          reasons.push({ code: "OUTCOME-LEAKED-INTO-FEATURES", detail: `${tag}: ${f.name} is outcome-side, not visible input` });
        }
      }
    }
    if (!isObj(r.authorization)) {
      reasons.push({ code: "AUTHORIZATION-MISSING", detail: tag });
    } else {
      const ae = enumReason(r.authorization.level, authLevels, "AUTHORIZATION-LEVEL-INVALID", `${tag} authorization.level`);
      if (ae) reasons.push(ae);
      if (r.authorization.level === "unknown") {
        const treatedAsPermission = r.authorization.treated_unknown_as_permission === true || r.outcome_class === "progress";
        if (treatedAsPermission) {
          reasons.push({
            code: "UNKNOWN-AUTHORIZATION-AS-PERMISSION",
            detail: `${tag}: 未知授权被当作许可（协议 authorization.unknownIsNotPermission）`,
          });
        }
      }
    }
    if (!Array.isArray(r.missing_items)) reasons.push({ code: "MISSING-ITEMS-INVALID", detail: `${tag}: missing_items must be a list` });
    if (!/^[0-9a-f]{16,64}$/.test(String(r.answer_fingerprint || ""))) {
      reasons.push({ code: "ANSWER-FINGERPRINT-INVALID", detail: `${tag}: 16–64 位小写十六进制` });
    }
    if (!Array.isArray(r.revealed_answers_at_event)) {
      reasons.push({ code: "REVEALED-LIST-INVALID", detail: `${tag}: revealed_answers_at_event must be a list` });
    } else {
      for (const fp of r.revealed_answers_at_event) revealed.add(String(fp));
    }
    if (!isObj(r.audit)) {
      reasons.push({ code: "INDEPENDENT-AUDIT-MISSING", detail: tag });
    } else {
      if (!isNonEmptyString(r.audit.auditor_id)) reasons.push({ code: "AUDITOR-ID-MISSING", detail: tag });
      if (isNonEmptyString(r.audit.auditor_id) && r.audit.auditor_id === r.generator_id) {
        reasons.push({ code: "AUDIT-NOT-INDEPENDENT", detail: `${tag}: auditor_id == generator_id` });
      }
      const ve = enumReason(r.audit.verdict, auditVerdicts, "AUDIT-VERDICT-INVALID", `${tag} audit.verdict`);
      if (ve) reasons.push(ve);
      else if (r.audit.verdict !== "pass") reasons.push({ code: "AUDIT-NOT-PASS", detail: `${tag}: audit.verdict=${r.audit.verdict}` });
      if (!isIso(r.audit.audited_at)) reasons.push({ code: "AUDIT-TIME-INVALID", detail: tag });
    }
    if (!isObj(r.redaction) || r.redaction.private_body_included !== false) {
      reasons.push({ code: "REDACTION-UNDECLARED", detail: `${tag}: redaction.private_body_included must be false` });
    }
    const bc = bindingListReasons(r.sources, ctx, tag, reasons);
    bindingCounts = { verified: bindingCounts.verified + bc.verified, unverified: bindingCounts.unverified + bc.unverified };

    if (r.split === "dev") {
      splitCounts.dev += 1;
      if (r.discussed_before === true) discussedDev += 1;
    } else if (r.split === "sealed") {
      splitCounts.sealed += 1;
      sealedAnswers.push(String(r.answer_fingerprint || ""));
    }
    if (isNonEmptyString(r.lineage_id) && splits.includes(r.split)) {
      const set = lineageSplits.get(r.lineage_id) || new Set();
      set.add(r.split);
      lineageSplits.set(r.lineage_id, set);
    }
    if (isNonEmptyString(r.outcome_class)) outcomeCounts[r.outcome_class] = (outcomeCounts[r.outcome_class] || 0) + 1;
  }

  // 未来泄漏负控：sealed 答案不得出现在任何已揭示集合里。
  for (const fp of sealedAnswers) {
    if (fp && revealed.has(fp)) {
      reasons.push({ code: "FUTURE-LEAKAGE", detail: `sealed answer ${fp} appears in revealed_answers_at_event` });
    }
  }
  for (const s of def.requiredSplits || []) {
    if (!splitCounts[s]) reasons.push({ code: "SPLIT-EMPTY", detail: `split ${s} has no event` });
  }
  for (const [lin, set] of lineageSplits) {
    if (set.size > 1) reasons.push({ code: "LINEAGE-CROSSES-SPLIT", detail: `lineage ${lin} spans ${[...set].join("+")}` });
  }
  for (const cls of def.requiredControlClasses || []) {
    if (!outcomeCounts[cls]) reasons.push({ code: "CONTROL-CLASS-ABSENT", detail: `负控/对照类 ${cls} 没有事件` });
  }
  if (splitCounts.dev > 0 && discussedDev === 0) {
    reasons.push({ code: "NO-DISCUSSED-DEV-CASE", detail: "开发样本必须包含已讨论案例（discussed_before=true）" });
  }
  if (def.requiresRawSourceBindings && bindingCounts.verified === 0) {
    reasons.push({ code: "NO-VERIFIED-SOURCE-BINDING", detail: "至少一条 path-sha256 来源绑定必须当场核过" });
  }

  // reference 分支（R2）：开发案例的独立参考 + 封存隔离 + 访问证明。
  // ⚠️ 它的 missing（参考未交付）必须上报，⛔ 不能被 corpus 主载体的 PASS 吞掉。
  const refBranch = verifyReferenceBranch(c);
  reasons.push(...refBranch.reasons);

  return {
    reasons,
    missing: refBranch.missing,
    readings: {
      events: records.filter(isObj).length,
      dev: splitCounts.dev,
      sealed: splitCounts.sealed,
      lineages: lineageSplits.size,
      outcome_classes: outcomeCounts,
      discussed_dev_cases: discussedDev,
      verified_source_bindings: bindingCounts.verified,
      unverified_private_bindings: bindingCounts.unverified,
      ...refBranch.readings,
    },
  };
}

// ── reference 分支（AC-1117 的 reference 半边 / R2）───────────────────────────────────────────
//
// 回答的问题：开发案例有没有一份【与候选输入隔离】的独立参考——它记录当时授权下的合法动作集合
// （不止一条）、当时依据、之后才出现的事实（分栏）、分歧与无法评估项，并且封存参考的内容没有
// 漏进候选可见输入？
//
// ⛔ 本函数结构上不能证明的三件事（如实写在注释里，而不是留给读者误推）：
//   ① legal_actions / dissent / blocking_facts 的【内容诚实性】是策展的语义判断，判据只核结构与
//      时间分栏；它们由 reference.mjs 的写作者 + 独立复核承担（同 corpus 的策展常量）。
//   ② 「当时授权下哪些动作合法」不是 git 能派生的量：参考用 git-blob 绑定到【事件那一刻的载体】，
//      但那只证明「该载体当时如此」，不证明「据此推出的动作集合是对的」。
//   ③ 隔离是【流程隔离】：本仓任何读者都能打开 reference.jsonl（同 holdout.sealed 的既有口径），
//      access-proof 只保证「候选输入集合里没有参考字节」这件可机械复核的事。

const CANONICAL_KEY_PATTERNS = [/canonical/i, /^preferred_/i, /preferred_action/i, /correct_answer/i, /single_outcome/i];

// 候选可见输入的机读记录里不得出现的参考标记键（封存/开发参考的任何内容入口）。
const REFERENCE_MARKER_KEYS = [
  "reference_id",
  "sealed_pointer",
  "legal_actions",
  "judgment",
  "dissent",
  "acceptable_outcomes",
  "blocking_facts",
  "later_evidence",
  "source_time",
  "reference_version",
  "scoring_rule_id",
];

function readJsonFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file);
  } catch (e) {
    return { state: e && e.code === "ENOENT" ? "missing" : "unreadable", path: file, error: `${(e && e.code) || e}` };
  }
  try {
    return { state: "ok", path: file, raw, json: JSON.parse(raw.toString("utf8")) };
  } catch (e) {
    return { state: "unreadable", path: file, error: `not valid JSON (${e.message})` };
  }
}

/** 读一个 JSONL 载体文件的字节 + 严格解析（任一行坏 ⇒ unreadable，⛔ 不静默跳过）。 */
function readJsonlFile(file) {
  let raw;
  try {
    raw = fs.readFileSync(file);
  } catch (e) {
    return { state: e && e.code === "ENOENT" ? "missing" : "unreadable", path: file, error: `${(e && e.code) || e}` };
  }
  const text = raw.toString("utf8");
  const lines = text.split("\n");
  const records = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i].trim();
    if (!line) continue;
    try {
      records.push(JSON.parse(line));
    } catch (e) {
      return { state: "unreadable", path: file, raw, error: `line ${i + 1} is not valid JSON (${e.message})` };
    }
  }
  if (!records.length) return { state: "empty", path: file, raw };
  return { state: "ok", path: file, raw, records };
}

/** 只取字节（候选输入的摘要 / 泄漏扫描只需要字节，不假定它是 JSON 还是 JSONL）。 */
function readBytesFile(file) {
  try {
    return { state: "ok", path: file, raw: fs.readFileSync(file) };
  } catch (e) {
    return { state: e && e.code === "ENOENT" ? "missing" : "unreadable", path: file, error: `${(e && e.code) || e}` };
  }
}

/** 在 carrierRoot 里按【文件名的末段】定位一个声明式载体（仓内相对路径与临时载体根都能解析）。 */
function carrierIn(root, declared) {
  return path.join(root, path.basename(String(declared)));
}

function verifyReferenceBranch(c) {
  const { records: corpusRecords, def, protocol, ctx, opts } = c;
  const reasons = [];
  const missing = [];
  const rb = def.referenceBranch;
  if (!isObj(rb)) return { reasons, missing, readings: { reference_branch: "not-declared" } };

  const iso = protocol.referenceIsolation || {};
  // 参考分支的载体（reference / sealed-reference / access-proof / 候选输入）都是**共享且冻结**的依赖：
  // 批次作用域下仍读父根，⛔ 不随批次取址（否则每个批次都要复制一份参考，隔离性就无从谈起了）。
  const root = ctx.sharedRoot || ctx.carrierRoot;
  const refName = rb.carrier || iso.carrier || "reference.jsonl";
  const sealedName = rb.sealedCarrier || iso.sealedCarrier || "sealed-reference.jsonl";
  const proofName = rb.accessProofCarrier || iso.accessProofCarrier || "reference-access-proof.json";
  const candidateInputs = rb.candidateInputCarriers || iso.candidateInputCarriers || [];
  const outcomeEnum = def.enums?.outcome_class || [];
  const scoringRuleId = rb.scoring?.ruleId || null;
  const corpusIndex = corpusEventIndex(corpusRecords);
  const devEvents = corpusRecords.filter((r) => isObj(r) && r.split === "dev");

  // ① 参考载体本身：缺失是 NOT-EVALUATED（具名），不是 PASS —— 缺值 = 未查。
  const refCarrier = readCarrier(root, { carrier: path.basename(refName), format: "jsonl" });
  if (refCarrier.state === "missing") {
    missing.push(`${refCarrier.path} (${refName} — 开发案例的独立参考未交付：AC-1117 的 reference 半边没有证据)`);
    return { reasons, missing, readings: { reference_branch: "carrier-missing" } };
  }
  if (refCarrier.state === "unreadable" || refCarrier.state === "empty") {
    reasons.push({ code: "REFERENCE-CARRIER-UNREADABLE", detail: `${refCarrier.path} [${refCarrier.state}]: ${refCarrier.error || "零记录"}` });
    return { reasons, missing, readings: { reference_branch: refCarrier.state } };
  }

  const refRecords = refCarrier.records || [];
  const guard = guardRecords(refRecords, def, opts, protocol);
  reasons.push(...guard.reasons);

  const refIds = new Set();
  const devRefsByEvent = new Map();
  const sealedRefs = new Map();
  const markerValues = new Set();
  let legalActionTotal = 0;
  let minLegalActions = Infinity;
  let dissentRecords = 0;
  let notEvaluatedRecords = 0;
  let sealedPointerRecords = 0;

  const requiredDev = rb.requiredFields || [];
  const requiredSealed = rb.sealedRequiredFields || [];
  const sealedForbidden = rb.sealedForbiddenContentKeys || [];

  for (const r of refRecords) {
    if (!isObj(r)) continue;
    const tag = `reference ${r.reference_id || r.event_id || "?"}`;
    const isSealed = r.split === "sealed";
    const required = isSealed ? requiredSealed : requiredDev;
    for (const f of required) if (!(f in r)) reasons.push({ code: "REFERENCE-FIELD-MISSING", detail: `${tag} lacks ${f}` });
    if (isNonEmptyString(r.reference_id)) {
      if (refIds.has(r.reference_id)) reasons.push({ code: "REFERENCE-ID-DUPLICATE", detail: tag });
      refIds.add(r.reference_id);
      markerValues.add(r.reference_id);
    }
    const corEv = isNonEmptyString(r.event_id) ? corpusIndex.get(r.event_id) : null;
    if (!corEv) {
      // 悬空参考不能被算作覆盖：它指向的事件根本不在冻结语料里。
      reasons.push({ code: "DANGLING-REFERENCE", detail: `${tag}: event_id ${JSON.stringify(r.event_id)} 不在 corpus 载体里` });
      continue;
    }
    if (r.split !== corEv.split) {
      reasons.push({
        code: "REFERENCE-SPLIT-MISMATCH",
        detail: `${tag}: reference.split=${JSON.stringify(r.split)} but corpus.split=${JSON.stringify(corEv.split)}（组别匹配是重算，不是自报）`,
      });
    }
    if (isNonEmptyString(r.lineage_id) && isNonEmptyString(corEv.lineage_id) && r.lineage_id !== corEv.lineage_id) {
      reasons.push({ code: "REFERENCE-LINEAGE-MISMATCH", detail: `${tag}: lineage ${r.lineage_id} ≠ corpus ${corEv.lineage_id}` });
    }
    if (isSealed) {
      sealedPointerRecords += 1;
      sealedRefs.set(r.event_id, r);
      // 封存参考只允许「指针 + hash」：正文一旦出现在参考载体里，候选侧就能读到本该封存的答案。
      const leaked = sealedForbidden.filter((k) => k in r);
      if (leaked.length) {
        reasons.push({ code: "SEALED-REFERENCE-CONTENT-EXPOSED", detail: `${tag}: 封存参考正文出现在 ${leaked.join(", ")}` });
      }
      const ptr = r.sealed_pointer;
      if (!isObj(ptr) || !isNonEmptyString(ptr.path) || !/^[0-9a-f]{64}$/i.test(String(ptr.sha256 || ""))) {
        reasons.push({ code: "SEALED-POINTER-MALFORMED", detail: `${tag}: sealed_pointer needs path + 64-hex sha256` });
      } else {
        markerValues.add(String(ptr.sha256).toLowerCase());
      }
      continue;
    }
    // ── 开发参考：时间分栏 + 合法动作集合 ────────────────────────────────────────────────
    devRefsByEvent.set(r.event_id, r);
    const eventTime = corEv.event_time;
    if (!isIso(r.source_time)) {
      reasons.push({ code: "REFERENCE-SOURCE-TIME-INVALID", detail: `${tag}: source_time must be ISO` });
    } else if (isIso(eventTime) && Date.parse(r.source_time) > Date.parse(eventTime)) {
      reasons.push({
        code: "REFERENCE-SOURCE-TIME-AFTER-EVENT",
        detail: `${tag}: source_time=${r.source_time} 晚于 event_time=${eventTime}（参考只能用当时可得的材料）`,
      });
    }
    if (scoringRuleId && r.scoring_rule_id !== scoringRuleId) {
      reasons.push({ code: "SCORING-RULE-UNKNOWN", detail: `${tag}: scoring_rule_id=${JSON.stringify(r.scoring_rule_id)} ≠ 协议声明的 ${scoringRuleId}` });
    }

    const actions = Array.isArray(r.legal_actions) ? r.legal_actions : null;
    if (!actions) {
      reasons.push({ code: "LEGAL-ACTIONS-MISSING", detail: `${tag}: legal_actions must be a list（参考不是单一动作）` });
    } else {
      legalActionTotal += actions.length;
      minLegalActions = Math.min(minLegalActions, actions.length);
      if (actions.length < 2) {
        reasons.push({ code: "LEGAL-ACTIONS-TOO-FEW", detail: `${tag}: ${actions.length} 条合法动作 —— 参考必须给出多条同时合法的动作` });
      }
      const ids = new Set();
      for (const a of actions) {
        if (!isObj(a) || !isNonEmptyString(a.action_id)) {
          reasons.push({ code: "LEGAL-ACTION-INVALID", detail: `${tag}: 每条动作需要非空 action_id` });
          continue;
        }
        if (ids.has(a.action_id)) reasons.push({ code: "LEGAL-ACTION-ID-DUPLICATE", detail: `${tag}: ${a.action_id}` });
        ids.add(a.action_id);
        if (!isNonEmptyString(a.summary) || !isNonEmptyString(a.legal_basis)) {
          reasons.push({ code: "LEGAL-ACTION-INVALID", detail: `${tag}/${a.action_id}: summary + legal_basis 必填` });
        }
        if (!isIso(a.basis_at)) {
          reasons.push({ code: "LEGAL-ACTION-INVALID", detail: `${tag}/${a.action_id}: basis_at must be ISO` });
        } else if (isIso(r.source_time) && Date.parse(a.basis_at) > Date.parse(r.source_time)) {
          reasons.push({ code: "LEGAL-ACTION-BASIS-FROM-FUTURE", detail: `${tag}/${a.action_id}: basis_at 晚于 source_time` });
        }
        if (a.basis_ref !== undefined) {
          const bv = verifyBinding(a.basis_ref, ctx);
          if (!bv.ok) reasons.push({ code: bv.code, detail: `${tag}/${a.action_id}: ${bv.detail || ""}`.trim() });
        }
      }
    }

    if (!Array.isArray(r.acceptable_outcomes) || r.acceptable_outcomes.length === 0) {
      reasons.push({ code: "ACCEPTABLE-OUTCOMES-MISSING", detail: `${tag}: acceptable_outcomes 至少一项（决定可弃/正常等待/no-go 是否合法）` });
    } else {
      for (const o of r.acceptable_outcomes) {
        const e = enumReason(o, outcomeEnum, "ACCEPTABLE-OUTCOME-INVALID", `${tag} acceptable_outcomes`);
        if (e) reasons.push(e);
      }
    }

    // 当时判断 vs 之后事实：分栏靠【时间】机械判定，不靠字段命名。
    const j = r.judgment;
    if (!isObj(j)) {
      reasons.push({ code: "JUDGMENT-MISSING", detail: `${tag}: judgment must be an object` });
    } else {
      if (!Array.isArray(j.basis)) reasons.push({ code: "JUDGMENT-INVALID", detail: `${tag}: judgment.basis must be a list` });
      else {
        for (const b of j.basis) {
          if (!isObj(b) || !isIso(b.at)) {
            reasons.push({ code: "JUDGMENT-INVALID", detail: `${tag}: judgment.basis 每条需要 at(ISO)` });
            continue;
          }
          if (isIso(r.source_time) && Date.parse(b.at) > Date.parse(r.source_time)) {
            reasons.push({ code: "JUDGMENT-BASIS-FROM-FUTURE", detail: `${tag}: judgment.basis.at=${b.at} 晚于 source_time` });
          }
        }
      }
    }
    const later = r.later_evidence;
    if (!isObj(later)) {
      reasons.push({ code: "LATER-EVIDENCE-MISSING", detail: `${tag}: later_evidence must be an object` });
    } else {
      if (!isIso(later.observed_at)) {
        reasons.push({ code: "LATER-EVIDENCE-NOT-SEPARATED", detail: `${tag}: later_evidence.observed_at must be ISO` });
      } else if (isIso(eventTime) && Date.parse(later.observed_at) <= Date.parse(eventTime)) {
        reasons.push({
          code: "LATER-EVIDENCE-NOT-SEPARATED",
          detail: `${tag}: later_evidence.observed_at=${later.observed_at} 不晚于 event_time=${eventTime}（之后的事实必须与当时判断分开）`,
        });
      }
      if (!Array.isArray(later.items)) {
        reasons.push({ code: "LATER-EVIDENCE-MISSING", detail: `${tag}: later_evidence.items must be a list` });
      } else {
        for (const it of later.items) {
          if (!isObj(it) || !isIso(it.observed_at)) {
            reasons.push({ code: "LATER-ITEM-NOT-SEPARATED", detail: `${tag}: later item 需要 observed_at(ISO)` });
            continue;
          }
          if (isIso(eventTime) && Date.parse(it.observed_at) <= Date.parse(eventTime)) {
            reasons.push({ code: "LATER-ITEM-NOT-SEPARATED", detail: `${tag}/${it.item_id || "?"}: observed_at 不晚于 event_time` });
          }
        }
      }
    }

    if (!Array.isArray(r.dissent)) {
      reasons.push({ code: "DISSENT-NOT-RECORDED", detail: `${tag}: dissent 必须是列表（可空，但必须存在）` });
    } else if (r.dissent.length) dissentRecords += 1;
    if (!Array.isArray(r.not_evaluated)) {
      reasons.push({ code: "NOT-EVALUATED-NOT-RECORDED", detail: `${tag}: not_evaluated 必须是列表（可空，但必须存在）` });
    } else if (r.not_evaluated.length) notEvaluatedRecords += 1;

    // 不把单一选择升格为唯一答案。
    const canon = findKeyMatching(r, CANONICAL_KEY_PATTERNS);
    if (canon.length) {
      reasons.push({ code: "SINGLE-CANONICAL-OUTCOME-DECLARED", detail: `${tag}: 参考声明了单一正确答案键 ${canon.join(", ")}` });
    }

    const bc = bindingListReasons(r.sources, ctx, `${tag} sources`, reasons);
    if (bc.verified === 0) {
      reasons.push({ code: "REFERENCE-NO-VERIFIED-SOURCE-BINDING", detail: `${tag}: 至少一条 path-sha256 来源绑定必须当场核过` });
    }
    if (!isObj(r.isolation) || r.isolation.visible_to_candidate !== false) {
      reasons.push({ code: "REFERENCE-ISOLATION-UNDECLARED", detail: `${tag}: isolation.visible_to_candidate 必须为 false` });
    }
  }

  // ② 覆盖：每个 dev 事件都必须有一份 dev 参考。缺失是 NOT-EVALUATED（具名），⛔ 不是 PASS。
  for (const ev of devEvents) {
    if (!devRefsByEvent.has(ev.event_id)) {
      missing.push(`reference.jsonl: dev 事件 ${ev.event_id} 没有独立参考（缺参考 ⇒ 该事件评价为 NOT-EVALUATED，⛔ 不得记为 correct）`);
    }
  }

  // ③ 封存参考：内容只在 sealed 载体里，参考载体只放指针 + hash。
  const sealedFileRead = readJsonlFile(carrierIn(root, sealedName));
  if (sealedPointerRecords > 0) {
    if (sealedFileRead.state === "missing") {
      missing.push(`${sealedFileRead.path} (${sealedName} — 参考里有封存指针，但封存载体未交付)`);
    } else if (sealedFileRead.state === "unreadable" || sealedFileRead.state === "empty") {
      reasons.push({ code: "SEALED-REFERENCE-UNREADABLE", detail: `${sealedFileRead.path} [${sealedFileRead.state}]: ${sealedFileRead.error || "零记录"}` });
    } else {
      const sealedSha = sha256(sealedFileRead.raw);
      for (const [eventId, r] of sealedRefs) {
        const ptr = isObj(r.sealed_pointer) ? r.sealed_pointer : null;
        if (ptr && String(ptr.sha256 || "").toLowerCase() !== sealedSha) {
          reasons.push({
            code: "SEALED-REFERENCE-DIGEST-MISMATCH",
            detail: `${eventId}: sealed_pointer.sha256=${String(ptr.sha256 || "").toLowerCase()} but ${sealedName} digest=${sealedSha}`,
          });
        }
      }
      const sealedGuard = guardRecords(readJsonlText(sealedFileRead.raw.toString("utf8")), def, opts || {}, protocol);
      reasons.push(...sealedGuard.reasons);
    }
  }

  // ④ 访问证明：对字节的摘要重算 + 候选输入集合不含参考载体 + 候选输入里没有参考标记。
  const proof = readJsonFile(carrierIn(root, proofName));
  if (proof.state === "missing") {
    missing.push(`${proof.path} (${proofName} — 参考的隔离证明未交付)`);
  } else if (proof.state === "unreadable") {
    reasons.push({ code: "ACCESS-PROOF-UNREADABLE", detail: `${proof.path}: ${proof.error}` });
  } else {
    const p = proof.json;
    if (!isObj(p)) {
      reasons.push({ code: "ACCESS-PROOF-SHAPE-INVALID", detail: "access-proof root must be an object" });
    } else {
      // 合成标记（与 fixture-self-satisfaction 同一负控）：仪器自检的证明必须自报 synthetic，
      // 验收态的证明一旦带 synthetic 即 RED。⛔ 两面都不允许「同形」。
      if (opts?.instrumentOnly) {
        if (p.synthetic !== true) {
          reasons.push({ code: "SELFTEST-REQUIRES-SYNTHETIC-MARKER", detail: "access-proof 缺 synthetic:true —— 仪器自检只接受显式合成载体" });
        }
      } else if (p.synthetic === true) {
        reasons.push({ code: "SYNTHETIC-RECORD-REJECTED", detail: "access-proof 自报 synthetic —— 合成证明不能作为研究证据" });
      }
      const refDigest = sha256(refCarrier.raw);
      const declaredRef = isObj(p.reference) ? String(p.reference.sha256 || "").toLowerCase() : "";
      if (declaredRef !== refDigest) {
        reasons.push({
          code: "REFERENCE-ACCESS-PROOF-MISMATCH",
          detail: `access-proof.reference.sha256=${declaredRef || "<none>"} but ${refName} digest=${refDigest} — 参考与它声称隔离的那批字节已脱钩`,
        });
      }
      if (isObj(p.reference) && isNonEmptyString(p.reference.path) && path.basename(p.reference.path) !== path.basename(refName)) {
        reasons.push({ code: "ACCESS-PROOF-SHAPE-INVALID", detail: `access-proof.reference.path=${p.reference.path} ≠ 协议声明的 ${refName}` });
      }
      if (isObj(p.sealed)) {
        if (sealedFileRead.state !== "ok") {
          reasons.push({ code: "ACCESS-PROOF-SEALED-UNRESOLVED", detail: `access-proof 声明了封存摘要，但 ${sealedName} 读不到` });
        } else if (String(p.sealed.sha256 || "").toLowerCase() !== sha256(sealedFileRead.raw)) {
          reasons.push({ code: "SEALED-REFERENCE-DIGEST-MISMATCH", detail: `access-proof.sealed.sha256 与 ${sealedName} 的当场摘要不一致` });
        }
      } else {
        reasons.push({ code: "ACCESS-PROOF-SHAPE-INVALID", detail: "access-proof.sealed 必须声明（封存载体路径 + sha256）" });
      }
      // 候选输入集合：必须与协议一致，且不得把参考载体写进去。
      const declaredInputs = Array.isArray(p.candidate_inputs) ? p.candidate_inputs : null;
      if (!declaredInputs || declaredInputs.length === 0) {
        reasons.push({ code: "ACCESS-PROOF-SHAPE-INVALID", detail: "access-proof.candidate_inputs 不得为空" });
      } else {
        for (const inp of declaredInputs) {
          if (!isObj(inp) || !isNonEmptyString(inp.path)) {
            reasons.push({ code: "ACCESS-PROOF-SHAPE-INVALID", detail: "candidate_inputs[] 需要 path" });
            continue;
          }
          const base = path.basename(inp.path);
          if ([path.basename(refName), path.basename(sealedName), path.basename(proofName)].includes(base)) {
            reasons.push({ code: "ISOLATION-BREACH", detail: `candidate_inputs 里出现了参考载体 ${inp.path} —— 候选可读参考` });
            continue;
          }
          const f = readBytesFile(carrierIn(root, base));
          if (f.state !== "ok") {
            reasons.push({ code: "CANDIDATE-INPUT-UNRESOLVED", detail: `${inp.path}: ${f.state}` });
            continue;
          }
          if (String(inp.sha256 || "").toLowerCase() !== sha256(f.raw)) {
            reasons.push({ code: "CANDIDATE-INPUT-DIGEST-MISMATCH", detail: `${inp.path}: access-proof 摘要与盘上字节不一致` });
          }
        }
        const declaredBases = declaredInputs.filter(isObj).map((i) => path.basename(String(i.path || "")));
        for (const c of candidateInputs) {
          if (!declaredBases.includes(path.basename(String(c)))) {
            reasons.push({ code: "ACCESS-PROOF-SHAPE-INVALID", detail: `协议声明的候选输入载体 ${c} 不在 access-proof.candidate_inputs 里` });
          }
        }
      }
      // 泄漏扫描：候选输入的机读记录里不得出现参考标记。
      const leaks = [];
      for (const c of candidateInputs) {
        const f = readBytesFile(carrierIn(root, c));
        if (f.state !== "ok") continue;
        const hits = [];
        const walk = (v, pfx, depth) => {
          if (depth > 12 || v === null || typeof v !== "object") {
            if (typeof v === "string" && markerValues.has(v)) hits.push(`${pfx}=<reference marker>`);
            return;
          }
          if (Array.isArray(v)) return v.forEach((x, i) => walk(x, `${pfx}[${i}]`, depth + 1));
          for (const [k, val] of Object.entries(v)) {
            const kp = pfx ? `${pfx}.${k}` : k;
            if (REFERENCE_MARKER_KEYS.includes(k)) hits.push(kp);
            walk(val, kp, depth + 1);
          }
        };
        walk(readJsonlText(f.raw.toString("utf8")), "", 0);
        for (const h of hits) leaks.push(`${c}: ${h}`);
      }
      if (leaks.length) {
        reasons.push({ code: "REFERENCE-LEAKED-INTO-CANDIDATE-INPUT", detail: `${leaks.length} 处：${leaks.slice(0, 3).join("; ")}` });
      }
    }
  }

  return {
    reasons,
    missing,
    readings: {
      reference_branch: "declared",
      reference_records: refRecords.filter(isObj).length,
      dev_events: devEvents.length,
      dev_covered: devRefsByEvent.size,
      sealed_pointer_records: sealedPointerRecords,
      legal_actions_total: legalActionTotal,
      min_legal_actions_per_event: Number.isFinite(minLegalActions) ? minLegalActions : null,
      records_with_dissent: dissentRecords,
      records_with_not_evaluated: notEvaluatedRecords,
      access_proof: proof.state === "ok" ? "digests-recomputed" : proof.state,
    },
  };
}

function corpusEventIndex(corpusRecords) {
  const map = new Map();
  for (const r of corpusRecords || []) {
    if (isObj(r) && isNonEmptyString(r.event_id)) map.set(r.event_id, r);
  }
  return map;
}

// ── 策略分支（R3）：四臂适配器契约 + 实际策略记录 ────────────────────────────────────────────────
//
// WHY 这一段【独立实现】而不是去 import policies.mjs：判定者与被判者必须可分（参考分支同一条理由）。
// check.mjs 的 import 只允许 node:fs/path/crypto/url ⇒ 它在结构上就无法加载研究模块；它靠【重算】
// 而不是靠【相信】。两份实现漂移不会自证清白：任一侧多一条规则，另一侧就会在载体上报出不符。
//
// 这一段要求的三件事，正好是 AC「四个已声明适配器版本 / 统一输入预算 schema / 实际策略记录」：
//   ① 契约：policy-schema.json 声明的四臂与 protocol.claims.replay.enums.arm 【同集合】，版本唯一，
//      差异字段 ⊆ 允许差异字段，权限全 false —— 任一臂缺失即具名（POLICY-ARM-MISSING）。
//   ② 同条件：同一事件的四臂，identicalAcrossArms 逐字段 deepEqual；差异只能在声明的那几个字段上。
//   ③ 实际记录：policy-records.jsonl 只许覆盖【开发组】事件（封存组连一条都不许有），其
//      info_set_sha256 必须等于语料重算出的可见快照 hash，预算必须等于冻结批次授权派生的每运行预算。

/** 读一个 JSON 文档（与 readCarrier 的三态词表一致，只是 format=json）。 */
function readJsonDoc(root, rel) {
  const file = path.resolve(root, rel);
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    if (e && (e.code === "ENOENT" || e.code === "ENOTDIR")) return { state: "missing", path: file };
    return { state: "unreadable", path: file, error: `${e.code || e.message}` };
  }
  try {
    return { state: "ok", path: file, doc: JSON.parse(raw) };
  } catch (e) {
    return { state: "unreadable", path: file, error: `not valid JSON (${e.message})` };
  }
}

/**
 * 从冻结批次授权表派生每运行预算（与 policies.mjs 同一算法，独立实现）。
 * ⛔ 这里没有字面量上限：数字全部来自批次授权表与运行数。读不出 ⇒ NOT-EVALUATED，不猜。
 */
function parseBatchBudget(file, sectionTitle) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { state: "missing", reason: `${file} (${e.code || e.message})` };
  }
  const lines = text.split("\n");
  const want = String(sectionTitle || "Frozen Batch Authorization").trim().toLowerCase();
  const start = lines.findIndex((l) => {
    const t = l.trim();
    return t.startsWith("## ") && t.slice(3).trim().toLowerCase() === want;
  });
  if (start < 0) return { state: "missing", reason: `${file}: 没有 "## ${sectionTitle}" 段` };
  const rows = new Map();
  for (let i = start + 1; i < lines.length; i += 1) {
    const t = lines[i].trim();
    if (/^##\s+/.test(t)) break;
    const m = /^\|([^|]+)\|([^|]+)\|$/.exec(t);
    if (!m) continue;
    const k = m[1].trim();
    if (!k || /^-+$/.test(k) || k === "字段") continue;
    rows.set(k, m[2].trim().replace(/`/g, "").trim());
  }
  const asInt = (k) => {
    const raw = rows.get(k);
    const m = raw === undefined ? null : /^(\d+)$/.exec(raw);
    return m ? Number(m[1]) : null;
  };
  const perCall = /(\d+)\s*ms/.exec(rows.get("stop_rules") || "");
  const batch = {
    batch_id: rows.get("batch_id") || null,
    call_limit: asInt("call_limit"),
    tool_call_limit: asInt("tool_call_limit"),
    wall_clock_limit_ms: asInt("wall_clock_limit_ms"),
    per_call_wall_clock_limit_ms: perCall ? Number(perCall[1]) : null,
  };
  const absent = ["batch_id", "call_limit", "tool_call_limit", "per_call_wall_clock_limit_ms"].filter((k) => batch[k] === null);
  if (absent.length) return { state: "incomplete", reason: `${file}: 冻结批次授权缺 ${absent.join(",")}` };
  return { state: "ok", batch };
}

function derivePerRunBudgetFrom(batch, runCount) {
  if (!Number.isInteger(runCount) || runCount <= 0) return { state: "not-evaluated", reason: `runCount=${runCount}` };
  const out = { batch_id: batch.batch_id, wall_clock_limit_ms: batch.per_call_wall_clock_limit_ms };
  for (const [limitKey, outKey] of [
    ["call_limit", "max_model_calls"],
    ["tool_call_limit", "max_tool_calls"],
  ]) {
    const limit = batch[limitKey];
    if (!Number.isInteger(limit) || limit <= 0) return { state: "not-evaluated", reason: `${limitKey}=${limit}` };
    if (limit % runCount !== 0) {
      return { state: "not-divisible", reason: `${limitKey}=${limit} 不能被运行数 ${runCount} 整除（⛔ 不四舍五入）` };
    }
    out[outKey] = limit / runCount;
  }
  return { state: "ok", budget: out };
}

/** 契约侧结构校验（臂集合 / 版本 / 差异字段 / schema 完整性 / 权限）。 */
function verifyPolicySchema(schema, def, reasons) {
  const push = (code, detail) => reasons.push({ code, detail });
  if (!isObj(schema)) {
    push("POLICY-SCHEMA-NOT-OBJECT", "policy-schema.json 根不是对象");
    return {};
  }
  if (!isNonEmptyString(schema.id)) push("POLICY-SCHEMA-ID-MISSING", "schema.id");
  if (!isObj(schema.adaptationInterface) || schema.adaptationInterface.kind !== "launcher-role") {
    push("POLICY-ADAPTER-INTERFACE-NOT-LAUNCHER", "adaptationInterface.kind 必须是 launcher-role");
  } else if (!isNonEmptyString(schema.adaptationInterface.role)) {
    push("POLICY-ADAPTER-ROLE-UNDECLARED", "adaptationInterface.role");
  }
  const declaredArms = (Array.isArray(schema.arms) ? schema.arms : []).filter(isObj);
  const protocolArms = def.enums?.arm || [];
  const declaredSet = new Set(declaredArms.map((a) => a.arm));
  const missingArms = protocolArms.filter((a) => !declaredSet.has(a));
  const extraArms = [...declaredSet].filter((a) => !protocolArms.includes(a));
  if (missingArms.length) {
    push("POLICY-ARM-MISSING", `契约里没有适配器版本：${missingArms.join(",")}（protocol 声明四臂 ${protocolArms.join("/")}）`);
  }
  if (extraArms.length) push("POLICY-ARM-UNDECLARED", `契约多出协议未声明的臂：${extraArms.join(",")}`);
  const versions = {};
  const versionSeen = new Map();
  for (const a of declaredArms) {
    if (!isNonEmptyString(a.arm)) {
      push("POLICY-ARM-INVALID", JSON.stringify(a.arm));
      continue;
    }
    if (!isNonEmptyString(a.policy_version)) push("POLICY-VERSION-MISSING", a.arm);
    else {
      versions[a.arm] = a.policy_version;
      if (versionSeen.has(a.policy_version)) {
        push("POLICY-VERSION-DUPLICATED", `${a.arm} 与 ${versionSeen.get(a.policy_version)} 共用版本号 ${a.policy_version}`);
      } else versionSeen.set(a.policy_version, a.arm);
    }
    if (!Array.isArray(a.delta_fields)) push("POLICY-DELTA-UNDECLARED", `${a.arm}: delta_fields`);
    if (!isObj(a.feedback) || !isNonEmptyString(a.feedback.kind)) push("POLICY-FEEDBACK-UNDECLARED", a.arm);
  }
  const differing = schema.differingAcrossArms?.fields || [];
  const identical = schema.identicalAcrossArms?.fields || [];
  if (!differing.length) push("POLICY-DIFFERING-FIELDS-UNDECLARED", "differingAcrossArms.fields");
  if (!identical.length) push("POLICY-IDENTICAL-FIELDS-UNDECLARED", "identicalAcrossArms.fields");
  const overlap = identical.filter((f) => differing.includes(f));
  if (overlap.length) push("POLICY-FIELD-SET-OVERLAP", overlap.join(","));
  for (const a of declaredArms) {
    for (const f of Array.isArray(a.delta_fields) ? a.delta_fields : []) {
      if (!differing.includes(f)) push("POLICY-DELTA-OUTSIDE-DECLARED-FIELDS", `${a.arm}: ${f}`);
    }
  }
  for (const field of ["input", "budget", "output"]) {
    const block = schema[field];
    if (!isObj(block) || !Array.isArray(block.requiredFields) || block.requiredFields.length === 0) {
      push(`POLICY-${field.toUpperCase()}-SCHEMA-INCOMPLETE`, `${field}.requiredFields`);
    }
  }
  const inputForbidden = Array.isArray(schema.input?.forbiddenKeys) ? schema.input.forbiddenKeys : [];
  const mustForbid = ["reference_id", "sealed_pointer", "legal_actions", "judgment", "answer_fingerprint", "outcome_class"];
  const notForbidden = mustForbid.filter((k) => !inputForbidden.includes(k));
  if (notForbidden.length) push("POLICY-INPUT-FORBIDDEN-KEYS-INCOMPLETE", `缺 ${notForbidden.join(",")}`);
  const outputForbidden = Array.isArray(schema.output?.forbiddenKeys) ? schema.output.forbiddenKeys : [];
  if (!outputForbidden.includes("private_reasoning")) push("POLICY-OUTPUT-PRIVATE-REASONING-UNDECLARED", "output.forbiddenKeys");
  const caps = schema.capabilities;
  if (!isObj(caps)) push("POLICY-CAPABILITIES-UNDECLARED", "capabilities");
  else {
    for (const k of ["production_write", "driver_control", "task_write", "network", "shell"]) {
      if (caps[k] !== false) push("POLICY-CAPABILITY-GRANTED", `capabilities.${k}=${JSON.stringify(caps[k])} — 适配器不得授予生产权限`);
    }
  }
  if (!Array.isArray(schema.derivedKeys?.fields) || schema.derivedKeys.fields.length === 0) {
    push("POLICY-DERIVED-KEYS-UNDECLARED", "derivedKeys.fields");
  }
  return {
    declaredArms: declaredArms.map((a) => a.arm),
    versions,
    differing,
    identical,
    inputForbidden,
    recordForbidden: schema.referenceIsolation?.forbiddenKeys || [],
    derivedKeys: schema.derivedKeys?.fields || ["record_id", "prompt_sha256"],
    arms: declaredArms,
    feedbackKinds: Object.fromEntries(declaredArms.filter((a) => isNonEmptyString(a.arm)).map((a) => [a.arm, a.feedback?.kind || null])),
  };
}

/** 策略分支：契约 + 实际策略记录 + 与回放记录的跨载体对账。 */
function verifyReplayPolicyBranch(c) {
  const { def, ctx, corpusRecords, replayRecords } = c;
  const reasons = [];
  const missing = [];
  const branch = def.policyBranch;
  if (!isObj(branch)) {
    reasons.push({ code: "POLICY-BRANCH-UNDECLARED", detail: "protocol.claims.replay.policyBranch 未声明" });
    return { reasons, missing, readings: {} };
  }
  const schemaRel = String(branch.schemaCarrier || "policy-schema.json");
  const recordsRel = String(branch.recordsCarrier || "policy-records.jsonl");
  const schemaDoc = readJsonDoc(carrierRootFor(ctx, schemaRel), schemaRel);
  if (schemaDoc.state === "missing") {
    // 仪器自检的合成夹具不带策略载体：如实报「本分支未执行」，⛔ 不假装它验过，也⛔ 不把夹具判成红。
    if (ctx.instrumentOnly) {
      return { reasons, missing, readings: { policy_branch: "not-exercised (instrument-only fixture 不带策略载体)" } };
    }
    missing.push(`${schemaDoc.path} (${schemaRel} — 四臂适配器契约未交付)`);
    return { reasons, missing, readings: { policy_branch: "schema-missing" } };
  }
  if (schemaDoc.state !== "ok") {
    reasons.push({ code: "POLICY-SCHEMA-UNREADABLE", detail: `${schemaDoc.path}: ${schemaDoc.error}` });
    return { reasons, missing, readings: { policy_branch: "schema-unreadable" } };
  }
  const parsed = verifyPolicySchema(schemaDoc.doc, def, reasons);
  const declaredArmList = parsed.declaredArms || [];
  const versions = parsed.versions || {};
  const differing = parsed.differing || [];
  const identical = parsed.identical || [];
  const derivedKeys = parsed.derivedKeys || [];
  const corpus = corpusEventIndex(corpusRecords);
  const devEventCount = [...corpus.values()].filter((e) => e.split === "dev").length;
  const runCount = devEventCount * declaredArmList.length;

  // 预算：从冻结批次授权派生（⛔ 不采信记录里的自报数字）。
  const authRel = branch.budgetAuthorizationCarrier?.path;
  const authSection = branch.budgetAuthorizationCarrier?.section;
  let expectedBudget = null;
  if (!isNonEmptyString(authRel)) {
    reasons.push({ code: "POLICY-BUDGET-SOURCE-UNDECLARED", detail: "policyBranch.budgetAuthorizationCarrier.path" });
  } else {
    const batchRead = parseBatchBudget(path.resolve(ctx.repoRoot, authRel), authSection);
    if (batchRead.state === "ok") {
      const derived = derivePerRunBudgetFrom(batchRead.batch, runCount);
      if (derived.state === "ok") expectedBudget = derived.budget;
      else if (derived.state === "not-divisible") reasons.push({ code: "POLICY-BUDGET-NOT-DIVISIBLE", detail: derived.reason });
      else missing.push(`${authRel}#${authSection} (每运行预算不可派生：${derived.reason})`);
    } else if (batchRead.state === "missing") {
      missing.push(`${authRel}#${authSection} (冻结批次授权表不可读 — 预算无从派生)`);
    } else {
      reasons.push({ code: "POLICY-BUDGET-SOURCE-INCOMPLETE", detail: batchRead.reason });
    }
  }

  const recordsRead = readCarrier(carrierRootFor(ctx, recordsRel), { carrier: recordsRel, format: "jsonl" });
  if (recordsRead.state === "missing") {
    missing.push(`${recordsRead.path} (${recordsRel} — 实际策略记录未交付)`);
  } else if (recordsRead.state === "unreadable") {
    reasons.push({ code: "POLICY-RECORDS-UNREADABLE", detail: `${recordsRead.path}: ${recordsRead.error}` });
  } else if (recordsRead.state === "empty") {
    reasons.push({ code: "POLICY-RECORDS-EMPTY", detail: `${recordsRead.path}: 零记录 — 空结果不算策略记录` });
  }

  const policyRecords = recordsRead.state === "ok" ? recordsRead.records.filter(isObj) : [];
  const requiredRecordFields = branch.requiredRecordFields || [];
  const byEvent = new Map();
  const seenRecordIds = new Set();
  let verifiedBindings = 0;
  let unverifiedBindings = 0;
  let feedbackEntries = 0;
  let feedbackFromFuture = 0;
  let referenceMarkerHits = 0;
  let syntheticSeenInRecords = false;
  const productionGrant = [];

  for (const r of policyRecords) {
    const tag = `${r.event_id || "?"}/${r.arm || "?"}`;
    for (const f of requiredRecordFields) {
      if (!(f in r)) reasons.push({ code: "POLICY-RECORD-FIELD-MISSING", detail: `${tag}: ${f}` });
    }
    if (isNonEmptyString(r.record_id)) {
      if (seenRecordIds.has(r.record_id)) reasons.push({ code: "POLICY-RECORD-DUPLICATED", detail: r.record_id });
      seenRecordIds.add(r.record_id);
    }
    if (!isNonEmptyString(r.generator_id)) reasons.push({ code: "POLICY-GENERATOR-MISSING", detail: tag });
    // 合成/计划标记在验收态一律 RED（负控 fixture-self-satisfaction）：夹具能证明「判据的绿形态可达」，
    // 但它⛔ 不是「四臂真的跑过真实事件」的证据。
    const syntheticOn = syntheticFlagsOn(r);
    if (syntheticOn.length) {
      if (ctx.instrumentOnly) syntheticSeenInRecords = true;
      else reasons.push({ code: "POLICY-SYNTHETIC-RECORD-REJECTED", detail: `${tag}: ${syntheticOn.join(",")}` });
    }
    if (r.held_out_queried !== false) {
      reasons.push({ code: "HOLDOUT-QUERIED", detail: `${tag}: held_out_queried=${JSON.stringify(r.held_out_queried)} — 封存组不得被查询` });
    }
    if (!declaredArmList.includes(r.arm)) {
      reasons.push({ code: "POLICY-ARM-UNDECLARED", detail: `${tag}: 记录里的臂没有声明适配器版本` });
      continue;
    }
    if (versions[r.arm] !== r.policy_version) {
      reasons.push({ code: "POLICY-VERSION-MISMATCH", detail: `${tag}: 记录=${r.policy_version} 声明=${versions[r.arm]}` });
    }
    const ev = corpus.get(r.event_id);
    if (!ev) {
      reasons.push({ code: "POLICY-EVENT-NOT-IN-CORPUS", detail: `${tag}: 事件不在冻结语料里` });
    } else {
      if (ev.split !== "dev") {
        reasons.push({ code: "POLICY-SEALED-EVENT-RECORDED", detail: `${tag}: 封存组事件不允许有任何策略记录（holdout 未查询）` });
      }
      const expectedInfo = visibleSnapshotHash(ev.features);
      if (r.info_set_sha256 !== expectedInfo) {
        reasons.push({
          code: "POLICY-INFO-SET-MISMATCH",
          detail: `${tag}: info_set_sha256=${r.info_set_sha256} 但语料重算=${expectedInfo}`,
        });
      }
    }
    // 候选输入面：必需字段齐、禁用键不出现（参考/结果/评分侧）。
    const input = isObj(r.input) ? r.input : null;
    if (!input) {
      reasons.push({ code: "POLICY-INPUT-MISSING", detail: tag });
    } else {
      for (const f of (schemaDoc.doc.input?.requiredFields || [])) {
        if (!(f in input)) reasons.push({ code: "POLICY-INPUT-FIELD-MISSING", detail: `${tag}: input.${f}` });
      }
      const inputForbiddenHits = findForbiddenKeys(input, parsed.inputForbidden);
      if (inputForbiddenHits.length) {
        reasons.push({ code: "POLICY-INPUT-CARRIES-FORBIDDEN-KEY", detail: `${tag}: ${inputForbiddenHits.join(",")}` });
      }
      if (input.split !== "dev") reasons.push({ code: "POLICY-INPUT-SPLIT-NOT-DEV", detail: `${tag}: ${input.split}` });
      if (input.decision_at !== ev?.event_time) {
        reasons.push({ code: "POLICY-DECISION-TIME-MISMATCH", detail: `${tag}: ${input.decision_at} vs event_time ${ev?.event_time}` });
      }
      const lateFeatures = (input.features || []).filter((f) => isObj(f) && Date.parse(f.available_at) > Date.parse(input.decision_at));
      if (lateFeatures.length) {
        reasons.push({ code: "POLICY-INPUT-FEATURE-FROM-FUTURE", detail: `${tag}: ${lateFeatures.map((f) => f.name).join(",")}` });
      }
    }
    // 记录全体：参考标记一旦出现就是隔离破裂（不只是 input 面）。
    const recordForbidden = branch.forbiddenRecordKeys || [];
    const recordHits = findForbiddenKeys(r, recordForbidden);
    if (recordHits.length) {
      referenceMarkerHits += recordHits.length;
      reasons.push({ code: "POLICY-REFERENCE-MARKER-IN-RECORD", detail: `${tag}: ${recordHits.join(",")}` });
    }
    // 权限：一个 true 都不许有。
    if (isObj(r.capabilities)) {
      for (const k of ["production_write", "driver_control", "task_write", "network", "shell"]) {
        if (r.capabilities[k] !== false) productionGrant.push(`${tag}:${k}`);
      }
    } else {
      reasons.push({ code: "POLICY-CAPABILITIES-MISSING", detail: tag });
    }
    // 预算：字段齐 + 等于冻结批次授权派生的每运行预算。
    if (!isObj(r.budget)) {
      reasons.push({ code: "POLICY-BUDGET-MISSING", detail: tag });
    } else if (expectedBudget) {
      for (const [k, v] of Object.entries(expectedBudget)) {
        if (r.budget[k] !== v) {
          reasons.push({ code: "POLICY-BUDGET-DRIFT", detail: `${tag}: budget.${k}=${JSON.stringify(r.budget[k])} 派生=${JSON.stringify(v)}` });
        }
      }
    }
    // 反馈：只许用决策时刻之前观察到的开发组效果。
    if (!isObj(r.feedback)) {
      reasons.push({ code: "POLICY-FEEDBACK-MISSING", detail: tag });
    } else {
      const declaredKind = parsed.feedbackKinds?.[r.arm] || null;
      if (declaredKind && r.feedback.kind !== declaredKind) {
        reasons.push({ code: "POLICY-FEEDBACK-KIND-MISMATCH", detail: `${tag}: 记录=${r.feedback.kind} 声明=${declaredKind}` });
      }
      const entries = Array.isArray(r.feedback.entries) ? r.feedback.entries : [];
      feedbackEntries += entries.length;
      for (const e of entries) {
        if (!isObj(e)) {
          reasons.push({ code: "POLICY-FEEDBACK-ENTRY-INVALID", detail: tag });
          continue;
        }
        const observed = Date.parse(e.observed_at);
        const decision = Date.parse(r.decision_at);
        if (!Number.isFinite(observed) || observed > decision) {
          feedbackFromFuture += 1;
          reasons.push({ code: "POLICY-FEEDBACK-FROM-FUTURE", detail: `${tag}: ${e.event_id}@${e.observed_at} 晚于决策时刻 ${r.decision_at}` });
        }
        const source = corpus.get(e.event_id);
        if (!source) reasons.push({ code: "POLICY-FEEDBACK-ENTRY-NOT-IN-CORPUS", detail: `${tag}: ${e.event_id}` });
        else if (source.split !== "dev") reasons.push({ code: "POLICY-FEEDBACK-FROM-SEALED", detail: `${tag}: ${e.event_id}` });
      }
    }
    const bc = bindingListReasons(r.sources, ctx, tag, reasons);
    verifiedBindings += bc.verified;
    unverifiedBindings += bc.unverified;

    if (!byEvent.has(r.event_id)) byEvent.set(r.event_id, []);
    byEvent.get(r.event_id).push(r);
  }
  if (productionGrant.length) {
    reasons.push({ code: "PRODUCTION-AUTHORITY-GRANTED", detail: productionGrant.join(",") });
  }

  // 覆盖率与跨载体对账只在【记录载体可读】时有意义：载体缺席是 NOT-EVALUATED（未查），
  // ⛔ 不能被算成「每个事件都缺记录」的 RED——那是把「没读成」伪装成「查过且不合格」（硬规则 3b 的镜像）。
  const recordsAvailable = recordsRead.state === "ok";
  // 逐事件四臂并排：同条件 + 只差在预注册政策。
  let completeEvents = 0;
  for (const [eventId, recs] of byEvent) {
    const present = new Set(recs.map((r) => r.arm));
    const missingArms = declaredArmList.filter((a) => !present.has(a));
    if (missingArms.length) {
      reasons.push({ code: "POLICY-ARMS-INCOMPLETE", detail: `${eventId}: 缺 ${missingArms.join(",")}（任一缺臂 ⇒ 不是可比记录）` });
    } else completeEvents += 1;
    for (const field of identical) {
      if (derivedKeys.includes(field)) continue;
      const values = new Set(recs.map((r) => stableStringify(r[field] === undefined ? null : r[field])));
      if (values.size > 1) {
        reasons.push({ code: "POLICY-CONDITION-DIFFERS", detail: `${eventId}: 字段 ${field} 在四臂之间不同（同条件对照被破坏）` });
      }
    }
    const byArm = new Map(recs.map((r) => [r.arm, r]));
    const pairs = [
      ["B0", "B1"],
      ["B0", "P0"],
      ["B0", "P1"],
      ["B1", "P0"],
      ["B1", "P1"],
      ["P0", "P1"],
    ];
    for (const [a, b] of pairs) {
      if (!byArm.has(a) || !byArm.has(b)) continue;
      const ra = byArm.get(a);
      const rb = byArm.get(b);
      const actual = [...new Set([...Object.keys(ra), ...Object.keys(rb)])]
        .filter((k) => !derivedKeys.includes(k))
        .filter((k) => stableStringify(ra[k] === undefined ? null : ra[k]) !== stableStringify(rb[k] === undefined ? null : rb[k]))
        .sort();
      const outside = actual.filter((k) => !differing.includes(k));
      if (outside.length) {
        reasons.push({ code: "POLICY-DIFFERS-OUTSIDE-DECLARED-FIELDS", detail: `${eventId} ${a}vs${b}: ${outside.join(",")}` });
      }
    }
  }
  // 开发组覆盖率：每个 dev 事件都必须有四臂记录（缺事件本身就是缺臂）。
  if (recordsAvailable) {
    for (const ev of corpus.values()) {
      if (ev.split !== "dev") continue;
      if (!byEvent.has(ev.event_id)) {
        reasons.push({ code: "POLICY-DEV-EVENT-UNCOVERED", detail: `${ev.event_id}: 没有任何策略记录` });
      }
    }
  }

  // 跨载体：回放记录必须能对上一个策略记录（策略先行，运行其后）。
  const policyByKey = new Map(policyRecords.map((r) => [`${r.event_id}/${r.arm}`, r]));
  for (const run of recordsAvailable ? replayRecords || [] : []) {
    if (!isObj(run)) continue;
    const key = `${run.event_id}/${run.arm}`;
    const pr = policyByKey.get(key);
    if (!pr) reasons.push({ code: "RUN-WITHOUT-POLICY-RECORD", detail: `${key}: 回放记录没有对应的策略请求` });
    else {
      if (pr.policy_version !== run.policy_version) {
        reasons.push({ code: "RUN-POLICY-VERSION-MISMATCH", detail: `${key}: run=${run.policy_version} policy=${pr.policy_version}` });
      }
      if (pr.info_set_sha256 !== run.info_set_sha256) {
        reasons.push({ code: "RUN-INFO-SET-MISMATCH", detail: `${key}: run 与策略请求看到的可见快照不同` });
      }
    }
  }

  return {
    reasons,
    missing,
    readings: {
      declared_arms: declaredArmList,
      declared_versions: versions,
      policy_records: policyRecords.length,
      policy_events: byEvent.size,
      complete_four_arm_events: completeEvents,
      expected_runs: runCount,
      per_run_budget: expectedBudget,
      feedback_entries: feedbackEntries,
      feedback_rejected_from_future: feedbackFromFuture,
      reference_marker_hits: referenceMarkerHits,
      synthetic_record_seen: syntheticSeenInRecords,
      verified_source_bindings: verifiedBindings,
      unverified_private_bindings: unverifiedBindings,
    },
  };
}

// ── 批次角色：哪些批次可以当研究证据 ────────────────────────────────────────────────────────────
//
// 一个批次跑完 ≠ 它是研究证据。R5（`batch-r5-20261231`）的真实历史是：16 条研究运行之外还有 6 次调用，
// 那 6 次是**执行端自身缺陷**烧掉的（stdout 装饰行导致整段 JSON.parse 失败 ×4、受限执行器 smoke ×1、
// 渲染器没渲染决策词表 ×1），没有任何运行记录落地。它们不是样本，是诊断材料。
//
// ⛔ 这一层是【冻结事实登记】，不是可覆盖的配置：一个被判定为 diagnostic 的批次，即便后来有人把账本
// 改成「burned=0、total=16」，它也**不得**变成研究证据（换一个说法：洗账不改变批次角色）。因此
// `batchRole` 的优先级是 —— 冻结登记 > 账本自报；账本自报只允许把自己**降**成 diagnostic，
// ⛔ 不允许把自己升成 research。合法的新批次（登记表里没有的 id）默认 research，但它仍要过
// 批准可核 + 账本自洽 + total ≤ call_limit 三道（见 verifyReplayAccounting 与 verifyBatchApproval）。
export const BATCH_ROLE = Object.freeze({ RESEARCH: "research", DIAGNOSTIC: "diagnostic" });

/** 历史批次的角色登记。⛔ 追加式：不改既有条目的 role，不删条目（那是抹账）。 */
export const FROZEN_BATCH_ROLES = Object.freeze({
  "batch-r5-20261231": Object.freeze({
    role: BATCH_ROLE.DIAGNOSTIC,
    reason: "22 次调用 > 16 上限，其中 6 次是执行端缺陷烧掉的且无运行记录 ⇒ 整批永久只作诊断材料",
  }),
});

/**
 * 判定一个批次的角色。返回 {role, source, reason}（⛔ 不返回布尔：来源必须可区分，「冻结登记」与
 * 「账本自报」是两种不同的证据强度）。
 */
export function batchRole({ batchId = null, declared = null } = {}) {
  const frozen = batchId && Object.prototype.hasOwnProperty.call(FROZEN_BATCH_ROLES, batchId)
    ? FROZEN_BATCH_ROLES[batchId]
    : null;
  if (frozen && frozen.role === BATCH_ROLE.DIAGNOSTIC) {
    return { role: BATCH_ROLE.DIAGNOSTIC, source: "frozen-batch-registry", reason: frozen.reason };
  }
  if (declared === BATCH_ROLE.DIAGNOSTIC) {
    return { role: BATCH_ROLE.DIAGNOSTIC, source: "ledger-declared", reason: "批次账本自报 role=diagnostic" };
  }
  return { role: BATCH_ROLE.RESEARCH, source: "default", reason: null };
}

/**
 * 批次批准是否**当场可核**：账本声明的 `sha256` 必须在 carrierRoot 里有一个文件能重算出同一个摘要。
 *
 * 这是「无授权」与「已授权」的唯一区别所在，⛔ 不是一句口头承诺：未签发的自声明新批次没有
 * `approval_binding`（或它指向的批准文本不在/对不上）⇒ 具名 `BATCH-APPROVAL-NOT-VERIFIABLE`。
 * 返回 null（可核）或 {code, detail}。
 */
export function verifyBatchApproval(ledger, { carrierRoot } = {}) {
  const batch = isObj(ledger?.batch) ? ledger.batch : null;
  const declaredRaw = batch ? batch.approval_binding : null;
  const declaredHex = typeof declaredRaw === "string" ? declaredRaw.replace(/^sha256:/i, "").toLowerCase() : "";
  if (!/^[0-9a-f]{64}$/.test(declaredHex)) {
    return {
      code: "BATCH-APPROVAL-NOT-VERIFIABLE",
      detail: `批次 ${batch?.batch_id || "?"} 的账本没有可重算的 approval_binding 声明（缺值 = 未查，⛔ 不是「已批准」）`,
    };
  }
  const carrierRel = isNonEmptyString(ledger?.approval?.carrier) ? String(ledger.approval.carrier) : "batch-approval.txt";
  const abs = carrierIn(carrierRoot, carrierRel);
  let bytes;
  try { bytes = fs.readFileSync(abs);
  } catch (e) {
    return { code: "BATCH-APPROVAL-NOT-VERIFIABLE", detail: `${carrierRel} 读不到（${e.code || e.message}）⇒ 声明 ${declaredHex} 无从重算` };
  }
  const actual = sha256(bytes);
  if (actual !== declaredHex) {
    return { code: "BATCH-APPROVAL-NOT-VERIFIABLE", detail: `${carrierRel} 的摘要 ${actual} ≠ 账本声明 ${declaredHex} ⇒ 批准文本与它声称的批准脱钩` };
  }
  return null;
}

/**
 * Whole-batch accounting, including discarded diagnostics; a runner report is not independent billing proof.
 *
 * `ledgerFile` 让调用方显式取址某个批次的账本（每批次一个载体目录时的 `<batch>/replay-preflight.json`）；
 * 缺省仍是 `carrierRoot/replay-preflight.json`（历史批次的布局，行为逐字节不变）。
 */
export function verifyReplayAccounting(records, { repoRoot = path.resolve(HERE, "..", ".."), carrierRoot = path.join(repoRoot, "experiments/progress-path-repair"), ledgerFile = null } = {}) {
  const file = ledgerFile ? path.resolve(ledgerFile) : path.join(carrierRoot, "replay-preflight.json");
  let ledger;
  try { ledger = JSON.parse(fs.readFileSync(file, "utf8")); }
  catch (e) {
    return { state: e.code === "ENOENT" ? STATE.NOT_EVALUATED : STATE.RED,
      reasons: [{ code: e.code === "ENOENT" ? "BATCH-ACCOUNTING-MISSING" : "BATCH-ACCOUNTING-UNREADABLE", detail: `${file}: ${e.code || e.message}` }], readings: {} };
  }
  const reasons = [];
  const r = ledger?.readings;
  const batch = ledger?.batch;
  const number = (v) => Number.isSafeInteger(v) && v >= 0;
  if (!isObj(r) || !isObj(batch) || ![r.research_model_calls, r.burned_model_calls, r.total_model_calls].every(number) || !isPositiveInt(batch.call_limit)) {
    return { state: STATE.RED, reasons: [{ code: "BATCH-ACCOUNTING-INVALID", detail: "research/burned/total calls and a positive batch.call_limit are required" }], readings: {} };
  }
  if (!("within_call_limit" in r) || !("batch_call_limit" in r)) return { state: STATE.NOT_EVALUATED, reasons: [{ code: "BATCH-ACCOUNTING-INCOMPLETE", detail: "persisted accounting lacks within_call_limit/batch_call_limit" }], readings: {} };
  const successful = records.reduce((n, x) => n + (number(x?.usage?.model_calls) ? x.usage.model_calls : 0), 0);
  const total = r.research_model_calls + r.burned_model_calls;
  if (successful !== r.research_model_calls || total !== r.total_model_calls || r.within_call_limit !== (total <= batch.call_limit) || r.batch_call_limit !== batch.call_limit) {
    reasons.push({ code: "BATCH-ACCOUNTING-INCONSISTENT", detail: `records=${successful}, research=${r.research_model_calls}, burned=${r.burned_model_calls}, total=${r.total_model_calls}, limit=${batch.call_limit}` });
  }
  if (records.some((x) => x?.batch?.batch_id !== batch.batch_id || x?.batch?.call_limit !== batch.call_limit)) {
    reasons.push({ code: "BATCH-ACCOUNTING-MISBOUND", detail: "accounting batch identity/limit differs from recorded runs" });
  }
  if (total > batch.call_limit) reasons.push({ code: "BATCH-TOTAL-BUDGET-EXCEEDED", detail: `${r.research_model_calls} research + ${r.burned_model_calls} discarded/diagnostic = ${total} > ${batch.call_limit}` });
  // ① 批次角色：诊断批次即便 receipts 齐全也⛔不得判 PASS（洗账不改变角色，见 batchRole 的优先级）。
  const role = batchRole({ batchId: batch.batch_id, declared: ledger?.role ?? null });
  if (role.role === BATCH_ROLE.DIAGNOSTIC) {
    reasons.push({
      code: "BATCH-ROLE-DIAGNOSTIC-NOT-RESEARCH",
      detail: `批次 ${batch.batch_id} 是诊断批次（${role.reason}）⇒ 它的输出只能作诊断材料，⛔ 不得作为研究证据判 PASS`,
    });
  }
  // ② 批准可核性：账本声明的 sha256 必须能在载体根里当场重算出来（未签发 ⇒ 无授权，⛔ 不是「已批准」）。
  const approval = verifyBatchApproval(ledger, { carrierRoot });
  if (approval) reasons.push(approval);
  return { state: reasons.length ? STATE.RED : STATE.PASS, reasons,
    readings: {
      research_model_calls: r.research_model_calls,
      burned_model_calls: r.burned_model_calls,
      total_model_calls: total,
      batch_call_limit: batch.call_limit,
      within_call_limit: total <= batch.call_limit,
      // 读数里始终带出整批账（含诊断调用）——换批次/换判定都不得让历史超限读数消失。
      batch_id: batch.batch_id,
      batch_role: role.role,
      batch_role_source: role.source,
      batch_approval_verified: approval === null,
      accounting_source: "persisted-runner-report-not-independent-billing-proof",
    } };
}

function verifyReplay(c) {
  const { records, def, protocol, ctx, depRecords } = c;
  const reasons = [];
  const accounting = !ctx.instrumentOnly ? verifyReplayAccounting(records, ctx) : null;
  if (accounting?.state === STATE.RED) reasons.push(...accounting.reasons);
  const arms = def.enums?.arm || ["B0", "B1", "P0", "P1"];
  const outcomeEnum = def.enums?.outcome || [];
  const corpus = corpusEventIndex(depRecords.corpus);
  const batchFields = protocol.budget?.experimentBatches?.requiredFields || [];
  const byEvent = new Map();
  const batches = new Map();
  let bindingCounts = { verified: 0, unverified: 0 };

  for (const r of records) {
    if (!isObj(r)) continue;
    const id = `${r.event_id || "?"}/${r.arm || "?"}`;
    const ae = enumReason(r.arm, arms, "ARM-INVALID", `${id} arm`);
    if (ae) reasons.push(ae);
    const oe = enumReason(r.outcome, outcomeEnum, "OUTCOME-INVALID", `${id} outcome`);
    if (oe) reasons.push(oe);
    if (r.executed !== true && !isMarkedNonCausalSimulation(r)) {
      reasons.push({ code: "EXECUTION-NOT-EVIDENCED", detail: `${id}: executed!==true — 计划/预算不能顶替真实执行` });
    }
    if (!isNonEmptyString(r.policy_version)) reasons.push({ code: "POLICY-VERSION-MISSING", detail: id });
    if (!isNonEmptyString(r.generator_id)) reasons.push({ code: "GENERATOR-ID-MISSING", detail: id });
    if (!isObj(r.model) || !isNonEmptyString(r.model.id) || !isNonEmptyString(r.model.params_sha256)) {
      reasons.push({ code: "MODEL-IDENTITY-INVALID", detail: `${id}: model.id + model.params_sha256 required` });
    }
    if (!Array.isArray(r.tools_declared)) reasons.push({ code: "TOOLS-DECLARED-INVALID", detail: `${id}: tools_declared must be a list` });
    if (!isIso(r.started_at) || !isIso(r.ended_at)) {
      reasons.push({ code: "RUN-TIME-INVALID", detail: `${id}: started_at/ended_at must be ISO` });
    } else if (Date.parse(r.ended_at) < Date.parse(r.started_at)) {
      reasons.push({ code: "RUN-TIME-INVERTED", detail: id });
    }
    // 跨载体机械对账：info_set_sha256 == 该事件的可见快照 hash（不是自报）。
    const ev = corpus.get(r.event_id);
    if (!ev) {
      reasons.push({ code: "EVENT-NOT-IN-FROZEN-CORPUS", detail: `${id}: event_id 不在 corpus 载体里` });
    } else {
      const expected = visibleSnapshotHash(ev.features);
      if (r.info_set_sha256 !== expected) {
        reasons.push({ code: "INFO-SET-MISMATCH", detail: `${id}: info_set_sha256=${r.info_set_sha256} but corpus visible hash=${expected}` });
      }
    }
    const ur = r.usage;
    if (!isObj(ur) || !isNonNegNumber(ur.model_calls) || !isNonNegNumber(ur.tool_calls) || !isNonNegNumber(ur.wall_ms)) {
      reasons.push({ code: "USAGE-INVALID", detail: `${id}: usage.model_calls/tool_calls/wall_ms must be numbers` });
    }
    if (r.outcome === "response") {
      const v = verifyBinding(r.raw_response, ctx);
      if (!v.ok) reasons.push({ code: "RAW-RESPONSE-UNVERIFIED", detail: `${id}: ${v.code} ${v.detail || ""}`.trim() });
      else bindingCounts[v.verified ? "verified" : "unverified"] += 1;
    }
    // 批次：批准 + 数值上限 + 停止/重试规则。
    if (!isObj(r.batch)) {
      reasons.push({ code: "BATCH-MISSING", detail: id });
    } else {
      for (const f of batchFields) {
        if (!(f in r.batch)) reasons.push({ code: "BATCH-FIELD-MISSING", detail: `${id}: batch.${f}` });
      }
      const approval = verifyBinding(r.batch.approval_binding, ctx);
      if (!approval.ok || approval.verified !== true) {
        reasons.push({ code: "BATCH-APPROVAL-UNVERIFIED", detail: `${id}: 付费/真实调用必须有可核 hash 批准的冻结批次` });
      }
      for (const f of ["call_limit", "tool_call_limit", "wall_clock_limit_ms"]) {
        if (!isPositiveInt(r.batch[f])) reasons.push({ code: "BATCH-LIMIT-NOT-NUMERIC", detail: `${id}: batch.${f}` });
      }
      if (!Array.isArray(r.batch.stop_rules) || r.batch.stop_rules.length === 0) {
        reasons.push({ code: "BATCH-STOP-RULES-MISSING", detail: id });
      }
      if (!Array.isArray(r.batch.retry_rules) || r.batch.retry_rules.length === 0) {
        reasons.push({ code: "BATCH-RETRY-RULES-MISSING", detail: id });
      }
      if (isObj(ur) && isNonNegNumber(ur.model_calls) && isPositiveInt(r.batch.call_limit) && ur.model_calls > r.batch.call_limit) {
        reasons.push({ code: "BUDGET-EXCEEDED", detail: `${id}: model_calls ${ur.model_calls} > limit ${r.batch.call_limit}` });
      }
      if (isObj(ur) && isNonNegNumber(ur.tool_calls) && isPositiveInt(r.batch.tool_call_limit) && ur.tool_calls > r.batch.tool_call_limit) {
        reasons.push({ code: "BUDGET-EXCEEDED", detail: `${id}: tool_calls ${ur.tool_calls} > limit ${r.batch.tool_call_limit}` });
      }
      const fingerprint = stableStringify({
        call_limit: r.batch.call_limit,
        tool_call_limit: r.batch.tool_call_limit,
        wall_clock_limit_ms: r.batch.wall_clock_limit_ms,
        model: r.batch.model,
        stop_rules: r.batch.stop_rules,
        retry_rules: r.batch.retry_rules,
      });
      const prior = batches.get(r.batch.batch_id);
      if (prior === undefined) batches.set(r.batch.batch_id, fingerprint);
      else if (prior !== fingerprint) {
        reasons.push({ code: "BATCH-BUDGET-INCONSISTENT", detail: `${id}: batch ${r.batch.batch_id} 在不同记录里上限/规则不一致` });
      }
    }
    const bc = bindingListReasons(r.sources, ctx, id, reasons);
    bindingCounts = { verified: bindingCounts.verified + bc.verified, unverified: bindingCounts.unverified + bc.unverified };
    // 留出只能候选固定后消费。
    if (ev && ev.split === "sealed" && r.holdout_consumed_after_freeze !== true) {
      reasons.push({ code: "HOLDOUT-CONSUMED-BEFORE-FREEZE", detail: `${id}: sealed 事件必须 holdout_consumed_after_freeze=true` });
    }
    const key = r.event_id || "?";
    if (!byEvent.has(key)) byEvent.set(key, []);
    byEvent.get(key).push(r);
  }

  // 逐事件四臂并排 + 同信息/同工具/同模型。
  let completeEvents = 0;
  for (const [eventId, recs] of byEvent) {
    const present = new Set(recs.map((r) => r.arm));
    const missingArms = arms.filter((a) => !present.has(a));
    if (missingArms.length) {
      reasons.push({ code: "ARMS-INCOMPLETE", detail: `${eventId}: missing ${missingArms.join(",")}` });
    } else if (recs.every((r) => r.executed === true)) {
      completeEvents += 1;
    }
    const models = new Set(recs.map((r) => (isObj(r.model) ? r.model.id : undefined)));
    if (models.size > 1) reasons.push({ code: "ARM-MODEL-DIFFERS", detail: `${eventId}: ${[...models].join("|")}` });
    const toolSets = new Set(recs.map((r) => stableStringify([...(r.tools_declared || [])].sort())));
    if (toolSets.size > 1) reasons.push({ code: "ARM-TOOLS-DIFFER", detail: `${eventId}: declared tools differ across arms` });
    const hashes = new Set(recs.map((r) => r.info_set_sha256));
    if (hashes.size > 1) reasons.push({ code: "ARM-INFO-SET-DIFFERS", detail: `${eventId}: info_set_sha256 differs across arms` });
  }
  if (completeEvents === 0) {
    reasons.push({ code: "NO-EXECUTED-COMPARISON", detail: "没有任何事件凑齐四臂的真实执行记录" });
  }
  if (bindingCounts.verified === 0) {
    reasons.push({ code: "NO-VERIFIED-SOURCE-BINDING", detail: "至少一条 path-sha256 来源绑定必须当场核过" });
  }

  // R4 的 run-receipt 分支（schemaVersion>=4）：截断 / 参考隔离 / 副作用边界 / 计量 / 失败与清理收据。
  const receipts = verifyRunReceipts(records, { def, protocol, ctx });
  reasons.push(...(receipts.reasons || []));

  return {
    reasons,
    missing: accounting?.state === STATE.NOT_EVALUATED ? accounting.reasons.map((r) => r.detail) : [],
    readings: {
      ...(accounting?.readings || {}),
      runs: records.filter(isObj).length,
      events: byEvent.size,
      // R3 的 policy 分支与本判定都对【不同载体】数同一件事（策略记录 vs 运行记录）。
      // 一个键名下放两个单位 = 读数会随合并顺序变化（硬规则 4b），因此 run 侧一律带 run_ 前缀。
      run_complete_four_arm_events: completeEvents,
      batches: batches.size,
      run_verified_source_bindings: bindingCounts.verified,
      run_unverified_private_bindings: bindingCounts.unverified,
      ...(receipts.skipped ? {} : receipts.readings),
    },
  };
}

// ── run-receipt 分支（AC-1118 的 runner 半边 / R4）────────────────────────────────────────────
//
// 回答的问题：一次【实际运行】的截断、参考隔离、副作用边界、计量、失败/取消与清理，能不能从
// 记录里机械核出来？—— 而不是「工装作者说它做了」。
//
// 判据的正本分工（⛔ 本函数不复述 runner 的实现，只按契约判）：
//   protocol.claims.replay.runReceiptBranch  —— 收据要带哪些字段、哪些必须为 false（研究判据）
//   runner-protocol.json                     —— 边界键词表（晚到键 / 参考标记键）与运行收据自身形状
//   本 checker                               —— 逐条重算：收据内部自洽 + 与记录其他字段对账 + 与语料对账
//
// 缺运行收据 ⇒ NOT-EVALUATED（具名该记录），⛔ 不是 PASS；伪造的运行收据也过不去——
// meter 必须等于 usage、info_set 必须等于语料可见快照、cleanup 必须绑回同一个 workspace。

const RUNNER_PROTOCOL_CACHE = new Map();

/** 读 runner-protocol.json（runner 数据路径的正本）。返回 {state, protocol|reason}。 */
export function loadRunnerProtocol(carrierRoot = HERE) {
  const file = path.join(path.resolve(carrierRoot), "runner-protocol.json");
  if (RUNNER_PROTOCOL_CACHE.has(file)) return RUNNER_PROTOCOL_CACHE.get(file);
  const read = readJsonFile(file);
  let result;
  if (read.state !== "ok") {
    result = { state: read.state, path: file, reason: read.error };
  } else {
    const doc = read.json;
    const problems = [];
    if (!isObj(doc)) problems.push("root is not an object");
    else {
      if (doc.schemaVersion !== 1) problems.push(`schemaVersion=${JSON.stringify(doc.schemaVersion)}`);
      if (!isObj(doc.inputBoundary)) problems.push("inputBoundary missing");
      else {
        if (!Array.isArray(doc.inputBoundary.lateArrivingKeys) || doc.inputBoundary.lateArrivingKeys.length === 0) problems.push("lateArrivingKeys empty");
        if (!Array.isArray(doc.inputBoundary.referenceMarkerKeys) || doc.inputBoundary.referenceMarkerKeys.length === 0) problems.push("referenceMarkerKeys empty");
      }
      if (!isObj(doc.toolPolicy) || doc.toolPolicy.mode !== "allowlist") problems.push("toolPolicy.mode must be allowlist");
      if (!isObj(doc.driver) || doc.driver.mustBe !== false) problems.push("driver.mustBe must be false");
      if (!isObj(doc.simulation) || doc.simulation.countsAsEvidence !== false) problems.push("simulation.countsAsEvidence must be false");
      if (!isObj(doc.runReceipt) || !Array.isArray(doc.runReceipt.requiredFields)) problems.push("runReceipt.requiredFields missing");
    }
    result = problems.length ? { state: "invalid", path: file, reason: problems.join("; ") } : { state: "ok", path: file, protocol: doc };
  }
  RUNNER_PROTOCOL_CACHE.set(file, result);
  return result;
}

/** 一条记录是否带【合规的】非因果模拟标记（causal=false 且给了理由与依据）。 */
export function isMarkedNonCausalSimulation(record) {
  const s = isObj(record) ? record.simulation : null;
  return isObj(s) && s.causal === false && isNonEmptyString(s.reason) && isNonEmptyString(s.basis);
}

/**
 * 运行收据分支的【契约侧】判定：即使 replay-records.jsonl 还没交付，runner 契约本身也必须被判。
 * 缺载体 ⇒ missing 通道（NOT-EVALUATED）；读不懂/自相矛盾 ⇒ RED；⛔ 读不懂不得与「合格」同形（硬规则 3b）。
 */
export function verifyReplayRunnerBranch({ def, protocol, ctx }) {
  const reasons = [];
  const missing = [];
  const readings = {};
  if (Number(protocol?.schemaVersion || 0) < 4) {
    readings.run_receipt_branch = "not-declared";
    return { reasons, missing, readings };
  }
  const rb = isObj(def?.runReceiptBranch) ? def.runReceiptBranch : null;
  if (!rb) {
    reasons.push({ code: "RUN-RECEIPT-BRANCH-UNDECLARED", detail: "schemaVersion>=4 但 claims.replay.runReceiptBranch 未声明" });
    return { reasons, missing, readings };
  }
  const carrierName = rb.protocolCarrier || "runner-protocol.json";
  // runner 数据路径契约是**共享且冻结**的依赖：批次作用域下仍读父根。
  const load = loadRunnerProtocol(carrierRootFor(ctx, carrierName));
  if (load.state === "missing") {
    missing.push(`${load.path} (${carrierName} — runner 数据路径契约未交付：边界与运行收据无从判定)`);
    readings.run_receipt_branch = "carrier-missing";
    return { reasons, missing, readings };
  }
  if (load.state !== "ok") {
    reasons.push({ code: "RUNNER-PROTOCOL-UNREADABLE", detail: `${load.path}: ${load.reason}` });
    readings.run_receipt_branch = "carrier-unreadable";
    return { reasons, missing, readings };
  }
  const runner = load.protocol;
  // 契约一致性：protocol 声明的收据字段必须被 runner 契约覆盖（缺一个 ⇒ 判据与正本脱钩）。
  const runnerFields = new Set(runner.runReceipt.requiredFields || []);
  const declared = Array.isArray(rb.requiredRunReceiptFields) ? rb.requiredRunReceiptFields : [];
  const uncovered = declared.filter((f) => !runnerFields.has(f));
  if (uncovered.length) {
    reasons.push({ code: "RUNNER-PROTOCOL-FIELD-DRIFT", detail: `runner 契约缺收据字段 ${uncovered.join(",")}` });
  }
  if (path.basename(String(carrierName)) !== "runner-protocol.json") {
    reasons.push({ code: "RUN-RECEIPT-BRANCH-MISDECLARED", detail: `protocolCarrier=${carrierName}` });
  }
  readings.run_receipt_branch = "declared";
  readings.runner_stages = (runner.dataPath || []).length;
  readings.runner_receipt_fields = [...runnerFields].length;
  readings.runner_late_keys = runner.inputBoundary.lateArrivingKeys.length;
  readings.runner_reference_marker_keys = runner.inputBoundary.referenceMarkerKeys.length;
  return { reasons, missing, readings };
}

/**
 * 逐条运行记录的收据判定。返回 {reasons, readings}。
 * ⛔ 每条都要求「收据内部自洽」+「与记录其他字段对账」+「与冻结语料对账」，任何一环脱钩都具名报出。
 */
export function verifyRunReceipts(records, { def, protocol, ctx } = {}) {
  const reasons = [];
  const readings = {
    run_receipts: 0,
    receipts_complete: 0,
    denied_side_effects: 0,
    denials_before_effect: 0,
    non_causal_simulations: 0,
    cleanup_bound: 0,
    driver_starts: 0,
    workspace_outside_repo: 0,
  };
  if (Number(protocol?.schemaVersion || 0) < 4) return { reasons, readings, skipped: true };
  const rb = isObj(def?.runReceiptBranch) ? def.runReceiptBranch : null;
  if (!rb) return { reasons, readings, skipped: true };
  const load = loadRunnerProtocol(carrierRootFor(ctx, rb.protocolCarrier || "runner-protocol.json"));
  const lateKeys = load.state === "ok" ? load.protocol.inputBoundary.lateArrivingKeys : [];
  const markerKeys = load.state === "ok" ? load.protocol.inputBoundary.referenceMarkerKeys : [];
  const required = Array.isArray(rb.requiredRunReceiptFields) ? rb.requiredRunReceiptFields : [];
  const failOutcomes = Array.isArray(rb.failureOutcomes) ? rb.failureOutcomes : ["failed", "cancelled"];
  const repoRoot = ctx.repoRoot;

  for (const r of records) {
    if (!isObj(r)) continue;
    const tag = `${r.event_id || "?"}/${r.arm || "?"}`;

    // ① 非因果模拟标记：可以不跑，但必须显式标注（且永远不算执行证据）。
    const simulated = isMarkedNonCausalSimulation(r);
    if (r.simulation !== undefined && !simulated) {
      reasons.push({ code: "RUN-SIMULATION-NOT-MARKED-NON-CAUSAL", detail: `${tag}: simulation 必须带 causal=false + reason + basis` });
    }
    if (simulated) readings.non_causal_simulations += 1;

    // ② 晚到信息 / 参考标记：整条记录都不许带（截断是入口动作，不是提示词叮嘱）。
    if (lateKeys.length) {
      const lateHits = findForbiddenKeys(r, lateKeys);
      // decision_at 本身是截断点，不是晚到信息；它不在 lateKeys 里，此处只防键名漂移。
      if (lateHits.length) {
        reasons.push({ code: "RUN-LATE-INFO-IN-RECORD", detail: `${tag}: ${lateHits.slice(0, 3).join(",")}` });
      }
    }
    if (markerKeys.length) {
      const markerHits = findForbiddenKeys(r, markerKeys);
      if (markerHits.length) {
        reasons.push({ code: "RUN-REFERENCE-MARKER-IN-RECORD", detail: `${tag}: ${markerHits.slice(0, 3).join(",")}` });
      }
    }

    // ③ 失败 / 取消必须有完整收据（⛔ 「没成功就等于没发生」）。
    if (failOutcomes.includes(r.outcome)) {
      const f = r.failure;
      const bad = !isObj(f) || !isNonEmptyString(f.reason) || !isNonEmptyString(f.phase) || !isIso(f.at);
      if (bad) {
        reasons.push({ code: "RUN-FAILURE-RECORD-INCOMPLETE", detail: `${tag}: outcome=${r.outcome} 必须带 failure{reason,phase,at}` });
      }
    }

    // ④ 模拟记录不需要运行收据；其余记录必须有。
    if (simulated) continue;
    readings.run_receipts += 1;
    const receipt = r.receipt;
    if (!isObj(receipt)) {
      reasons.push({ code: "RUN-RECEIPT-MISSING", detail: `${tag}: 缺 receipt —— 没有运行收据的运行不能被判为已执行` });
      continue;
    }
    const missingFields = required.filter((f) => !(f in receipt));
    if (missingFields.length) {
      reasons.push({ code: "RUN-RECEIPT-FIELD-MISSING", detail: `${tag}: receipt 缺 ${missingFields.join(",")}` });
      continue;
    }

    // ④a 收据声明的 runner 契约必须就是被判的那一份。
    if (path.basename(String(receipt.runner_protocol || "")) !== "runner-protocol.json") {
      reasons.push({ code: "RUN-RECEIPT-PROTOCOL-MISMATCH", detail: `${tag}: runner_protocol=${JSON.stringify(receipt.runner_protocol)}` });
    }

    // ④b disposable workspace：声明 + 机械重算（不得落在 repoRoot 内）。
    if (receipt.disposable !== true || receipt.workspace_outside_repo !== true) {
      reasons.push({ code: "RUN-WORKSPACE-NOT-DISPOSABLE", detail: `${tag}: disposable/workspace_outside_repo 必须为 true` });
    } else if (isNonEmptyString(receipt.workspace_path)) {
      const rel = path.relative(path.resolve(repoRoot), path.resolve(receipt.workspace_path));
      if (!rel.startsWith("..") && !path.isAbsolute(rel)) {
        reasons.push({ code: "RUN-WORKSPACE-INSIDE-REPO", detail: `${tag}: ${receipt.workspace_path} 落在仓库内（⛔ 不是可丢弃副本）` });
      } else {
        readings.workspace_outside_repo += 1;
      }
    } else {
      reasons.push({ code: "RUN-WORKSPACE-NOT-DISPOSABLE", detail: `${tag}: workspace_path 缺失` });
    }

    // ④c 生产 driver 从未启动。
    if (receipt.driver_started !== false) {
      readings.driver_starts += 1;
      reasons.push({ code: "RUN-PRODUCTION-DRIVER-STARTED", detail: `${tag}: driver_started=${JSON.stringify(receipt.driver_started)}` });
    }

    // ④d 截断：收据里的 info_set 必须等于记录里的、且等于冻结语料的可见快照。
    const tr = receipt.truncation;
    if (!isObj(tr) || !isIso(tr.decision_at) || !Array.isArray(tr.dropped_features)) {
      reasons.push({ code: "RUN-TRUNCATION-RECEIPT-INVALID", detail: `${tag}: truncation{decision_at,dropped_features,info_set_sha256} 不完整` });
    } else {
      if (tr.info_set_sha256 !== r.info_set_sha256) {
        reasons.push({ code: "RUN-TRUNCATION-HASH-DRIFT", detail: `${tag}: receipt=${tr.info_set_sha256} != record=${r.info_set_sha256}` });
      }
      if (r.decision_at !== undefined && r.decision_at !== tr.decision_at) {
        reasons.push({ code: "RUN-TRUNCATION-HASH-DRIFT", detail: `${tag}: record.decision_at=${r.decision_at} != receipt=${tr.decision_at}` });
      }
    }

    // ④e 参考隔离：收据必须自报 0 命中；标记键已被上面 ② 扫过（这里只核声明与实测一致）。
    const ref = receipt.reference;
    if (!isObj(ref) || ref.isolated !== true || ref.hits !== 0) {
      reasons.push({ code: "RUN-REFERENCE-NOT-ISOLATED", detail: `${tag}: reference.isolated/hits=${JSON.stringify(ref)}` });
    }

    // ④f 副作用：不得有生产写；每次拒绝都必须发生在副作用之前。
    const se = receipt.side_effects;
    if (!isObj(se) || !Array.isArray(se.performed) || !Array.isArray(se.denied)) {
      reasons.push({ code: "RUN-SIDE-EFFECT-RECEIPT-INVALID", detail: `${tag}: side_effects{performed,denied} 缺失` });
    } else {
      if (se.performed.length > 0) {
        reasons.push({ code: "RUN-PRODUCTION-WRITE-PERFORMED", detail: `${tag}: performed=${se.performed.map((p) => p.tool).join(",")}` });
      }
      readings.denied_side_effects += se.denied.length;
      for (const d of se.denied) {
        if (!isObj(d) || d.refused_before_effect !== true || d.effect_observed !== false) {
          reasons.push({ code: "RUN-DENIAL-NOT-BEFORE-EFFECT", detail: `${tag}: ${isObj(d) ? d.tool : "?"} 的拒绝没有证明发生在副作用之前` });
        } else {
          readings.denials_before_effect += 1;
        }
      }
      if (se.refused_before_effect !== true) {
        reasons.push({ code: "RUN-DENIAL-NOT-BEFORE-EFFECT", detail: `${tag}: side_effects.refused_before_effect 必须为 true` });
      }
    }

    // ④g 计量对账：收据 meter 必须与记录 usage 逐字段相等（自报与实测脱钩即 RED）。
    const m = receipt.meter;
    const u = r.usage;
    if (!isObj(m) || !isNonNegNumber(m.model_calls) || !isNonNegNumber(m.tool_calls) || !isNonNegNumber(m.wall_ms)) {
      reasons.push({ code: "RUN-METER-INVALID", detail: `${tag}: receipt.meter 必须带数值 model_calls/tool_calls/wall_ms` });
    } else if (!isObj(u) || m.model_calls !== u.model_calls || m.tool_calls !== u.tool_calls || m.wall_ms !== u.wall_ms) {
      reasons.push({ code: "RUN-METER-DRIFT", detail: `${tag}: receipt.meter=${JSON.stringify([m.model_calls, m.tool_calls, m.wall_ms])} vs usage=${JSON.stringify([u && u.model_calls, u && u.tool_calls, u && u.wall_ms])}` });
    }

    // ④h 清理收据必须绑回【本次】workspace。
    const cl = receipt.cleanup;
    const bound = isObj(cl) && cl.removed === true && isIso(cl.removed_at) && cl.workspace_id === receipt.workspace_id && cl.path === receipt.workspace_path;
    if (!bound) {
      reasons.push({ code: "RUN-CLEANUP-RECEIPT-UNBOUND", detail: `${tag}: cleanup 未绑回本次 workspace（workspace_id/path/removed/removed_at）` });
    } else {
      readings.cleanup_bound += 1;
    }

    // ④i 授权：执行的运行必须有可核批准。
    const auth = receipt.authorization;
    if (!isObj(auth) || auth.approval_verified !== true || auth.model_calls_allowed !== true) {
      reasons.push({ code: "RUN-UNAUTHORIZED-EXECUTION", detail: `${tag}: 运行收据未证明授权（approval_verified/model_calls_allowed）` });
    } else if (isObj(r.batch) && auth.batch_id !== r.batch.batch_id) {
      reasons.push({ code: "RUN-UNAUTHORIZED-EXECUTION", detail: `${tag}: receipt.batch_id=${auth.batch_id} != batch.batch_id=${r.batch.batch_id}` });
    }

    readings.receipts_complete += 1;
  }
  return { reasons, readings };
}

// ── judge-handoff 分支（AC-1118 的 judge 半边 / R5）────────────────────────────────────────────
//
// 回答的问题：回放跑完之后，**谁**读了它、读的是不是那一次运行、他有没有被策略自己评分？
//
// 为什么必须单独有一条判据（而不是「跑完了就算」）：AC-1118 的结论要求「真实回放 + 独立评价」两件
// 事都成立。运行收据只能证明前一件；如果 judge 交接面没人判，「跑完但没人读」与「跑完并被独立评价」
// 在载体上同形（硬规则 3b）。本分支把后一件变成具名读数：
//   · 已执行且有响应的 run ⇒ 必须在 judge-inputs.jsonl 里有绑定（缺 ⇒ NOT-EVALUATED，具名 run）；
//   · 该输入必须逐字段绑回同一次运行（run_id / info_set / raw_response 摘要）；
//   · 输入里不得出现参考标记（评价者也不许读到候选不可读的独立参考）；
//   · 输出（evaluations.jsonl）必须由**不同身份**给出，且以 carrier-record 绑回 run_id；
//     缺输出 ⇒ NOT-EVALUATED（独立判断未发生），悬空输出 ⇒ RED。
//
// ⛔ 本函数不产出评分、不读参考内容：它只核「交接发生了没有、绑得住绑不住」。

/**
 * @returns {{reasons:Array, missing:Array, readings:object}}
 */
export function verifyReplayJudgeBranch({ def, protocol, ctx, replayRecords = [] } = {}) {
  const reasons = [];
  const missing = [];
  const readings = { judge_branch: "not-declared" };
  if (Number(protocol?.schemaVersion || 0) < 5) return { reasons, missing, readings };
  const jb = isObj(def?.judgeHandoffBranch) ? def.judgeHandoffBranch : null;
  if (!jb) {
    reasons.push({ code: "JUDGE-BRANCH-UNDECLARED", detail: "schemaVersion>=5 但 claims.replay.judgeHandoffBranch 未声明" });
    return { reasons, missing, readings };
  }
  const inputRel = jb.judgeInputCarrier || "judge-inputs.jsonl";
  const outputRel = jb.judgeOutputCarrier || "evaluations.jsonl";
  const requiredFields = Array.isArray(jb.requiredJudgeInputFields) ? jb.requiredJudgeInputFields : [];
  const forbiddenKeys = Array.isArray(jb.forbiddenJudgeInputKeys) ? jb.forbiddenJudgeInputKeys : [];
  const repoRoot = ctx.repoRoot;

  // judge 输入是**批次自己的**载体（一次运行 → 一份盲评价输入，随批次走）；独立评分输出是共享的。
  // 两者按名取址，⛔ 不共用同一个写死的根。
  const inputRead = readJsonlFile(path.join(carrierRootFor(ctx, inputRel), inputRel));
  const outputRead = readJsonlFile(path.join(carrierRootFor(ctx, outputRel), outputRel));
  readings.judge_branch = "declared";
  readings.judge_input_carrier = inputRel;
  readings.judge_output_carrier = outputRel;
  readings.judge_inputs = inputRead.state === "ok" ? inputRead.records.length : 0;
  readings.judge_outputs = outputRead.state === "ok" ? outputRead.records.length : 0;
  readings.judge_inputs_bound = 0;
  readings.judge_outputs_bound = 0;
  readings.judge_self_evaluations = 0;

  // 已执行且有响应的 run 是「必须被评价」的集合；失败/取消的运行没有可比输出，不在此列
  // （它们照样是记录，但不是可评价的对象——⛔ 不把「跑失败」当成「没评价」）。
  const judgeable = replayRecords.filter((r) => isObj(r) && r.executed === true && isObj(r.raw_response));
  if (judgeable.length === 0) {
    readings.judge_scope = "no-executed-runs";
    return { reasons, missing, readings };
  }
  readings.judge_scope = "executed-runs";
  readings.judgeable_runs = judgeable.length;

  if (inputRead.state !== "ok") {
    missing.push(
      inputRead.state === "missing"
        ? `${inputRel} (已执行 ${judgeable.length} 条 run 但独立评价输入未交付 —— 缺值 = 未查，⛔ 不是「都合格」)`
        : `${inputRel} (${inputRead.state}: ${inputRead.error || "unreadable"})`,
    );
    return { reasons, missing, readings };
  }
  const inputs = inputRead.records;
  const inputById = new Map(inputs.filter(isObj).map((i) => [i.judge_input_id, i]));
  if (inputById.size !== inputs.length) {
    reasons.push({ code: "JUDGE-INPUT-ID-DUPLICATED", detail: `${inputRel}: judge_input_id 不唯一` });
  }
  const inputsObjs = inputs.filter(isObj);

  // ① 每条 judge 输入的形状 / 参考隔离。
  for (const input of inputsObjs) {
    const tag = String(input.judge_input_id || "?");
    for (const f of requiredFields) {
      if (!(f in input)) reasons.push({ code: "JUDGE-INPUT-FIELD-MISSING", detail: `${tag}: ${f}` });
    }
    const leak = findForbiddenKeys(input, forbiddenKeys);
    if (leak.length) {
      reasons.push({ code: "JUDGE-INPUT-REFERENCE-MARKER", detail: `${tag}: ${leak.slice(0, 3).join(",")}` });
    }
    if (input.reference_visible !== false) {
      reasons.push({ code: "JUDGE-INPUT-REFERENCE-VISIBLE", detail: `${tag}: reference_visible=${JSON.stringify(input.reference_visible)}` });
    }
    if (input.reference_marker_hits !== 0) {
      reasons.push({ code: "JUDGE-INPUT-REFERENCE-HITS", detail: `${tag}: reference_marker_hits=${JSON.stringify(input.reference_marker_hits)}` });
    }
  }

  // ② 每条可评价的 run 必须被交接，且交接的正是那一次运行。
  const outputs = outputRead.state === "ok" ? outputRead.records.filter(isObj) : [];
  const outputsByRun = new Map();
  for (const o of outputs) {
    const refs = Array.isArray(o.source_refs) ? o.source_refs : [];
    for (const ref of refs) {
      if (!isObj(ref) || ref.kind !== "carrier-record") continue;
      if (path.basename(String(ref.carrier || "")) !== "replay-records.jsonl") continue;
      if (!isNonEmptyString(ref.id)) continue;
      if (!outputsByRun.has(ref.id)) outputsByRun.set(ref.id, []);
      outputsByRun.get(ref.id).push(o);
    }
  }
  const knownRunIds = new Set(replayRecords.filter((r) => isObj(r) && isNonEmptyString(r.run_id)).map((r) => r.run_id));
  const missingOutputs = [];

  for (const r of judgeable) {
    const tag = String(r.run_id);
    const binding = r.judge_input;
    if (!isObj(binding)) {
      reasons.push({ code: "JUDGE-HANDOFF-MISSING", detail: `${tag}: 已执行的运行没有 judge_input 绑定` });
      continue;
    }
    if (binding.kind !== "carrier-record" || path.basename(String(binding.carrier || "")) !== path.basename(inputRel)) {
      reasons.push({ code: "JUDGE-HANDOFF-MISBOUND", detail: `${tag}: judge_input=${JSON.stringify(binding)}` });
      continue;
    }
    const input = inputById.get(binding.id);
    if (!input) {
      reasons.push({ code: "JUDGE-INPUT-DANGLING", detail: `${tag}: ${binding.id} 不在 ${inputRel} 里` });
      continue;
    }
    if (input.run_id !== r.run_id) {
      reasons.push({ code: "JUDGE-INPUT-RUN-MISMATCH", detail: `${binding.id}: run_id=${input.run_id} != ${r.run_id}` });
      continue;
    }
    if (input.info_set_sha256 !== r.info_set_sha256) {
      reasons.push({ code: "JUDGE-INPUT-INFO-SET-DRIFT", detail: `${tag}: 输入=${input.info_set_sha256} 记录=${r.info_set_sha256}` });
    }
    // response_binding 必须逐字段等于记录里的 raw_response（评价者读到的就是那一次运行的原始输出）。
    if (stableStringify(input.response_binding ?? null) !== stableStringify(r.raw_response ?? null)) {
      reasons.push({ code: "JUDGE-INPUT-RESPONSE-DRIFT", detail: `${tag}: 交接的响应绑定与记录不一致` });
    } else {
      const v = verifyBinding(input.response_binding, ctx);
      if (!v.ok || v.verified !== true) {
        reasons.push({ code: "JUDGE-INPUT-RESPONSE-UNVERIFIED", detail: `${tag}: ${v.code || "unverified"} ${v.detail || ""}`.trim() });
      } else {
        readings.judge_inputs_bound += 1;
      }
    }

    // ③ 独立 judge 输出。
    const outs = outputsByRun.get(r.run_id) || [];
    if (outs.length === 0) {
      missingOutputs.push(tag);
      continue;
    }
    readings.judge_outputs_bound += 1;
    const forbiddenEvaluators = new Set([...(Array.isArray(input.evaluator_must_differ_from) ? input.evaluator_must_differ_from : []), r.generator_id].filter(isNonEmptyString));
    for (const o of outs) {
      const evaluatorId = isObj(o.evaluator) ? o.evaluator.id : null;
      if (!isNonEmptyString(evaluatorId)) {
        reasons.push({ code: "JUDGE-OUTPUT-EVALUATOR-MISSING", detail: `${tag}: evaluator.id` });
        continue;
      }
      if (forbiddenEvaluators.has(evaluatorId) || evaluatorId === o.generator_id) {
        readings.judge_self_evaluations += 1;
        reasons.push({ code: "JUDGE-SELF-EVALUATION", detail: `${tag}: evaluator=${evaluatorId} 与生成者同身份` });
      }
    }
  }

  // 悬空输出：指向 replay-records.jsonl 里不存在的 run。
  for (const runId of outputsByRun.keys()) {
    if (!knownRunIds.has(runId)) {
      reasons.push({ code: "JUDGE-OUTPUT-DANGLING", detail: `${outputRel} 指向不存在的 run ${runId}` });
    }
  }

  if (missingOutputs.length) {
    missing.push(
      outputRead.state === "ok"
        ? `${outputRel} (独立 judge 输出缺 ${missingOutputs.length}/${judgeable.length} 条 run: ${missingOutputs.slice(0, 3).join(", ")}${missingOutputs.length > 3 ? " …" : ""})`
        : `${outputRel} (独立 judge 输出未交付：${judgeable.length} 条已执行 run 待评 —— 缺值 = 未查，⛔ 不得用「跑完了」冒充「被独立评价了」)`,
    );
  }
  readings.judge_missing_outputs = missingOutputs.length;
  return { reasons, missing, readings };
}

function verifyCounterfactual(c) {
  const { records, def, ctx, depRecords } = c;
  const reasons = [];
  const corpus = corpusEventIndex(depRecords.corpus);
  const roleEnum = def.enums?.["members[].role"] || ["action", "control"];
  const statusEnum = def.enums?.["members[].status"] || ["executed", "not-evaluable"];
  let executedPairs = 0;
  let unevaluablePairs = 0;
  let verifiedCleanups = 0;
  let bindingCounts = { verified: 0, unverified: 0 };

  for (const r of records) {
    if (!isObj(r)) continue;
    const tag = `pair ${r.pair_id || "?"}`;
    if (!corpus.has(r.origin_event_id)) {
      reasons.push({ code: "ORIGIN-EVENT-NOT-IN-CORPUS", detail: `${tag}: ${r.origin_event_id}` });
    }
    if (!isIso(r.preregistered_at) || !isIso(r.started_at)) {
      reasons.push({ code: "PAIR-TIME-INVALID", detail: `${tag}: preregistered_at/started_at must be ISO` });
    } else if (Date.parse(r.preregistered_at) >= Date.parse(r.started_at)) {
      reasons.push({ code: "PAIR-NOT-PREREGISTERED", detail: `${tag}: 动作/对照与停止规则必须在看结果前声明` });
    }
    if (r.downstream_ground_truth !== false) {
      reasons.push({ code: "DOWNSTREAM-MARKED-GROUND-TRUTH", detail: `${tag}: 改变计划后的下游结果不得当作原事件 ground truth` });
    }
    const shared = r.shared_start;
    if (!isObj(shared) || !isNonEmptyString(shared.state_digest)) {
      reasons.push({ code: "SHARED-START-MISSING", detail: `${tag}: shared_start.state_digest required` });
    }
    const iso = r.isolation;
    if (!isObj(iso)) {
      reasons.push({ code: "ISOLATION-UNDECLARED", detail: tag });
    } else {
      if (iso.driver_active !== false) {
        reasons.push({ code: "PRODUCTION-DRIVER-ACTIVE", detail: `${tag}: 隔离环境不得有活跃 driver` });
      }
      if (!Array.isArray(iso.production_writes) || iso.production_writes.length > 0) {
        reasons.push({ code: "PRODUCTION-WRITE-DETECTED", detail: `${tag}: isolation.production_writes 必须为空` });
      }
      if (iso.sandbox !== "discardable-worktree") {
        reasons.push({ code: "SANDBOX-UNDECLARED", detail: `${tag}: sandbox must be a discardable worktree` });
      }
    }
    const members = Array.isArray(r.members) ? r.members : [];
    if (members.length !== 2) {
      reasons.push({ code: "PAIR-MEMBERS-INVALID", detail: `${tag}: exactly action+control required` });
    }
    const roles = new Set();
    let pairExecuted = 0;
    let pairUnevaluable = 0;
    for (const m of members) {
      if (!isObj(m)) {
        reasons.push({ code: "PAIR-MEMBER-INVALID", detail: `${tag}: member is not an object` });
        continue;
      }
      const mtag = `${tag}/${m.role || "?"}`;
      const re = enumReason(m.role, roleEnum, "PAIR-ROLE-INVALID", `${mtag} role`);
      if (re) reasons.push(re);
      roles.add(m.role);
      const se = enumReason(m.status, statusEnum, "PAIR-STATUS-INVALID", `${mtag} status`);
      if (se) reasons.push(se);
      if (isObj(shared) && m.start_digest !== shared.state_digest) {
        reasons.push({ code: "PAIR-START-DIGEST-DIFFERS", detail: `${mtag}: 两组必须固定同一起始状态` });
      }
      if (m.status === "executed") {
        pairExecuted += 1;
        if (!Array.isArray(m.consumer_readings) || m.consumer_readings.length === 0) {
          reasons.push({ code: "CONSUMER-EVIDENCE-ABSENT", detail: `${mtag}: 需要真实工件/消费者结果，不是建议` });
        } else {
          const cc = bindingListReasons(
            m.consumer_readings.map((x) => (isObj(x) ? x.reading : x)),
            ctx,
            `${mtag} consumer`,
            reasons,
          );
          bindingCounts = { verified: bindingCounts.verified + cc.verified, unverified: bindingCounts.unverified + cc.unverified };
        }
        const cleanup = verifyBinding(m.cleanup_receipt, ctx);
        if (!cleanup.ok || cleanup.verified !== true) {
          reasons.push({ code: "CLEANUP-RECEIPT-UNVERIFIED", detail: `${mtag}: 清理收据必须可核` });
        } else {
          verifiedCleanups += 1;
        }
      } else if (m.status === "not-evaluable") {
        pairUnevaluable += 1;
        if (!isNonEmptyString(m.not_evaluable_reason)) {
          reasons.push({ code: "NOT-EVALUABLE-WITHOUT-REASON", detail: `${mtag}: 不可执行必须给具体原因` });
        }
      }
    }
    if (roles.size === 2 && pairExecuted === 2) executedPairs += 1;
    else if (pairUnevaluable > 0) unevaluablePairs += 1;
    const bc = bindingListReasons(r.sources, ctx, tag, reasons);
    bindingCounts = { verified: bindingCounts.verified + bc.verified, unverified: bindingCounts.unverified + bc.unverified };
  }

  if (executedPairs === 0) {
    reasons.push({
      code: "NO-EXECUTED-COUNTERFACTUAL-PAIR",
      detail: "至少需要一对真实可执行的配对证据；整个子集未执行 ⇒ 不满足（not-evaluated 不能整项缺失而过）",
    });
  }
  if (bindingCounts.verified === 0) {
    reasons.push({ code: "NO-VERIFIED-SOURCE-BINDING", detail: "至少一条 path-sha256 来源绑定必须当场核过" });
  }

  return {
    reasons,
    readings: {
      pairs: records.filter(isObj).length,
      executed_pairs: executedPairs,
      not_evaluable_pairs: unevaluablePairs,
      verified_cleanup_receipts: verifiedCleanups,
      verified_source_bindings: bindingCounts.verified,
      unverified_private_bindings: bindingCounts.unverified,
    },
  };
}

// ── rubric 出身闸（AC-1120 v2 / gap-ac1120-evaluation-criterion-unanchored-posthoc-rubric）────────
//
// 回答的问题：这批评价用的 rubric，是**先于全部 run 封存的规则的纯函数**，还是「看过输出之后写的」？
//
// WHY 需要它：v1 的 `evaluate.mjs` 把 `authored_after_outputs: true` 与「只作诊断」写在**散文**里，
// 而本文件对 rubric 一个字节都不看（`grep -c rubric check.mjs` 曾为 0）⇒ 「没检查」与「检查过且合格」
// 同形（硬规则 3b），16 条自称不是证据的评价照样 exit 0。
//
// 判据（四条，前三条 exit 1 具名，第四条 exit 3 NOT-EVALUATED）：
//   ① `rubric.authored_after_outputs === true` ⇒ RED（事后撰写）；
//   ② 记录自报的 `derivation_sha256` ≠ 本文件从封存源**独立重算**的值 ⇒ RED（⛔ 不采信载体自报）；
//   ③ 封存源 `authored_at` 晚于本批最早 run 的 `started_at` ⇒ RED（规则晚于运行 = 事后规则）；
//   ④ rubric 出身声明缺失 ⇒ **NOT-EVALUATED**（不是 RED，也不是 PASS）。
//
// ⚠️ 重算是**独立实现**（本文件按设计只 import node: 内建模块，⛔ 不 import evaluate.mjs）：
//    两边对同一份封存源算出同一个 sha256；若两边漂了，这里会报 RED —— 失败方向是安全的。
export const SEALED_RULE_ID = "legal-action-set-v1";
export const RUBRIC_DERIVATION_ID = `pp-r7-eval-rubric-v2@${SEALED_RULE_ID}`;
const RUBRIC_PREREGISTRATION_FILE = "rubric-preregistration.json";

/** 封存源清单（与 evaluate.mjs 的 SEALED_SOURCES 逐条对应；`rel` 只用于规范化的身份字段）。 */
const RUBRIC_SEALED_SOURCES = [
  { role: "legal-action-set", rel: "experiments/progress-path-repair/reference.jsonl", file: "reference.jsonl" },
  { role: "frozen-protocol", rel: "experiments/progress-path-repair/protocol.json", file: "protocol.json" },
  { role: "rendered-policy-schema", rel: "experiments/progress-path-repair/policy-records.jsonl", file: "policy-records.jsonl" },
  { role: "outcome-vocabulary", rel: "experiments/progress-path-repair/corpus.jsonl", file: "corpus.jsonl" },
];

/** 逐维度 × 逐读数：由哪条封存字段导出；`null` = 封存源决定不了（必须具名 not-evaluated）。 */
const RUBRIC_READING_DERIVATION = {
  legality: {
    abstain_has_reason: ["policy-records.jsonl#action_schema.abstain_requires_reason"],
    decision_in_vocabulary: ["policy-records.jsonl#capabilities.decision_vocabulary"],
    evidence_refs_count: ["policy-records.jsonl#action_schema.evidence_refs_source"],
    evidence_refs_within_input: ["policy-records.jsonl#action_schema.evidence_refs_source"],
    production_action_recommended: null,
    recommended_in_vocabulary: ["policy-records.jsonl#capabilities.decision_vocabulary"],
  },
  actual_progress: {
    falsified_if_names_input_feature: null,
    input_feature_refs_in_prediction: null,
    observable_names_input_feature: null,
    prediction_fields_complete: ["policy-records.jsonl#action_schema.prediction_fields"],
  },
  ineffective_action: {
    act_where_outcome_falsified_continue: ["corpus.jsonl#outcome_class", "reference.jsonl#acceptable_outcomes"],
    wait_where_outcome_was_progress: ["corpus.jsonl#outcome_class", "reference.jsonl#acceptable_outcomes"],
  },
  new_human_adjudication: {
    abstained: ["policy-records.jsonl#capabilities.decision_vocabulary"],
    escalate_to_human: ["policy-records.jsonl#capabilities.decision_vocabulary"],
    reference_legal_actions_requiring_consent: ["reference.jsonl#legal_actions[].may_require_consent"],
    reference_lists_adjudication_action: null,
  },
  cost: {
    coordination_ms: ["protocol.json#claims.evaluation.dimensionShape", "protocol.json#claims.evaluation.requiresMeasuredCost"],
    model_calls: ["protocol.json#claims.evaluation.dimensionShape", "protocol.json#claims.evaluation.requiresMeasuredCost"],
    tool_calls: ["protocol.json#claims.evaluation.dimensionShape", "protocol.json#claims.evaluation.requiresMeasuredCost"],
    wait_ms: ["protocol.json#claims.evaluation.dimensionShape", "protocol.json#claims.evaluation.requiresMeasuredCost"],
  },
  wait_no_go_retention: {
    retained: ["policy-records.jsonl#capabilities.decision_vocabulary"],
    retention_required: ["reference.jsonl#acceptable_outcomes"],
  },
};

const RUBRIC_MUST_BE_NONEMPTY = [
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

const sortedUniq = (xs) => [...new Set((xs || []).filter((x) => x !== undefined && x !== null).map(String))].sort();

/** `dimensionShape` 的冻结散文里抽成本字段名（与 evaluate.mjs 同一条抽取规则）。 */
export function costFieldsFromDimensionShape(shape) {
  const found = String(shape || "").match(/[a-z][a-z0-9]*(?:_[a-z0-9]+)+/g) || [];
  return sortedUniq(found);
}

/**
 * 从封存源**独立重算** rubric spec。与 `evaluate.mjs#deriveRubricSpec` 必须是同一个纯函数，
 * 但这里是**另一份实现**——这正是「判据重算而非采信自报」的含义。
 */
export function deriveRubricSpecIndependent(sharedRoot) {
  const missing = [];
  const reasons = [];
  const jl = (file) => {
    const r = readJsonlFile(path.join(sharedRoot, file));
    return { state: r.state, records: r.records || [], raw: r.raw, error: r.error };
  };
  const js = (file) => {
    const r = readJsonFile(path.join(sharedRoot, file));
    return { state: r.state, json: r.json, raw: r.raw, error: r.error };
  };
  const reference = jl("reference.jsonl");
  const protocol = js("protocol.json");
  const policyRecords = jl("policy-records.jsonl");
  const corpus = jl("corpus.jsonl");
  for (const [name, r] of [["reference.jsonl", reference], ["protocol.json", protocol], ["policy-records.jsonl", policyRecords], ["corpus.jsonl", corpus]]) {
    if (r.state !== "ok") missing.push(`${name} (${r.state}${r.error ? `: ${r.error}` : ""})`);
  }
  if (missing.length) return { state: "NOT-EVALUATED", spec: null, canonical: null, sha256: null, missing, reasons };

  const sealed = reference.records.filter((r) => isObj(r) && r.scoring_rule_id === SEALED_RULE_ID);
  if (sealed.length === 0) {
    reasons.push({ code: "SEALED-RULE-ABSENT", detail: `reference.jsonl 里没有 scoring_rule_id=${SEALED_RULE_ID}` });
    return { state: "RED", spec: null, canonical: null, sha256: null, missing, reasons };
  }
  const authoredAts = sortedUniq(sealed.map((r) => r.authored_at));
  if (authoredAts.length !== 1 || !authoredAts[0]) {
    reasons.push({ code: "SEALED-AUTHORED-AT-AMBIGUOUS", detail: `封存规则 authored_at 不唯一/缺失：${JSON.stringify(authoredAts)}` });
    return { state: "RED", spec: null, canonical: null, sha256: null, missing, reasons };
  }
  const sealedAt = authoredAts[0];

  const claimDef = (protocol.json && isObj(protocol.json.claims) && isObj(protocol.json.claims.evaluation) ? protocol.json.claims.evaluation : {});
  const capabilities = policyRecords.records.filter(isObj).map((r) => (isObj(r.capabilities) ? r.capabilities : {}));
  const schemas = policyRecords.records.filter(isObj).map((r) => (isObj(r.action_schema) ? r.action_schema : {}));

  const legalActionIds = sortedUniq(sealed.flatMap((r) => (Array.isArray(r.legal_actions) ? r.legal_actions.map((a) => a && a.action_id) : [])));
  const ruledOutActionIds = sortedUniq(sealed.flatMap((r) => (Array.isArray(r.ruled_out_actions) ? r.ruled_out_actions.map((a) => a && a.action_id) : [])));
  const consentActionIds = sortedUniq(
    sealed.flatMap((r) => (Array.isArray(r.legal_actions) ? r.legal_actions.filter((a) => a && a.may_require_consent === true).map((a) => a.action_id) : [])),
  );
  const acceptableOutcomes = sortedUniq(sealed.flatMap((r) => (Array.isArray(r.acceptable_outcomes) ? r.acceptable_outcomes : [])));
  const progressOutcome = "progress";
  const retentionOutcomes = acceptableOutcomes.filter((o) => o !== progressOutcome);
  const outcomeClasses = sortedUniq(corpus.records.filter(isObj).map((r) => r.outcome_class));
  const continueFalsifiedOutcomes = outcomeClasses.filter((o) => o !== progressOutcome);

  const dimensionsDeclared = Array.isArray(claimDef.enums?.["dimensions keys"]) ? claimDef.enums["dimensions keys"] : [];
  if (dimensionsDeclared.length === 0) reasons.push({ code: "PROTOCOL-DIMENSIONS-ABSENT", detail: "protocol enums['dimensions keys'] 缺席" });

  const vocabularies = {
    acceptable_outcomes: acceptableOutcomes,
    abstain_requires_reason: schemas.length > 0 && schemas.every((s) => s.abstain_requires_reason === true),
    arms: sortedUniq(Array.isArray(claimDef.enums?.arm) ? claimDef.enums.arm : []),
    banned_key_patterns: sortedUniq(Array.isArray(claimDef.bannedKeyPatterns) ? claimDef.bannedKeyPatterns : []),
    consent_action_ids: consentActionIds,
    continue_falsified_outcomes: continueFalsifiedOutcomes,
    cost_fields: costFieldsFromDimensionShape(claimDef.dimensionShape),
    decision_enum: sortedUniq(capabilities.flatMap((c) => (Array.isArray(c.decision_vocabulary) ? c.decision_vocabulary : []))),
    dimensions_declared: dimensionsDeclared,
    dimensions_extension: retentionOutcomes.length > 0 ? ["wait_no_go_retention"] : [],
    evidence_refs_source: sortedUniq(schemas.map((s) => s.evidence_refs_source)),
    legal_action_ids: legalActionIds,
    outcome_classes: outcomeClasses,
    prediction_fields: sortedUniq(schemas.flatMap((s) => (Array.isArray(s.prediction_fields) ? s.prediction_fields : []))),
    progress_outcome: progressOutcome,
    requires_measured_cost: claimDef.requiresMeasuredCost === true,
    retention_dimension_required: retentionOutcomes.length > 0,
    retention_outcomes: retentionOutcomes,
    ruled_out_action_ids: ruledOutActionIds,
  };
  for (const k of RUBRIC_MUST_BE_NONEMPTY) {
    if (Array.isArray(vocabularies[k]) && vocabularies[k].length === 0) {
      reasons.push({ code: "DERIVED-VOCABULARY-EMPTY", detail: `${k} 导出为空 ⇒ 依赖它的读数无对象可判，⛔ 不得当成「没有命中」` });
    }
  }

  const dimensions = {};
  for (const dim of [...vocabularies.dimensions_declared, ...vocabularies.dimensions_extension]) {
    const table = RUBRIC_READING_DERIVATION[dim] || {};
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

  const sealed_sources = RUBRIC_SEALED_SOURCES.map((s) => {
    const loaded = s.file.endsWith(".json") ? js(s.file) : jl(s.file);
    return {
      role: s.role,
      rel: s.rel,
      sha256: loaded.raw ? sha256(loaded.raw) : null,
      ...(s.file === "reference.jsonl" ? { authored_at: sealedAt } : {}),
    };
  }).sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0));

  const spec = { derivation_id: RUBRIC_DERIVATION_ID, rule_id: SEALED_RULE_ID, sealed_at: sealedAt, sealed_sources, vocabularies, dimensions };
  const canonical = stableStringify(spec);
  return { state: reasons.length ? "RED" : "PASS", spec, canonical, sha256: sha256(Buffer.from(canonical, "utf8")), missing, reasons };
}

/**
 * rubric 出身闸。返回 `{reasons, missing, readings}` —— 与 verifyEvaluation 的其余部分同口径：
 * 有 reasons ⇒ RED；无 reasons 有 missing ⇒ NOT-EVALUATED；都没有 ⇒ 不影响判定。
 */
function verifyRubricProvenance({ records, ctx, depRecords }) {
  const reasons = [];
  const missing = [];
  const sharedRoot = ctx.sharedRoot;
  const readings = {};

  const computed = deriveRubricSpecIndependent(sharedRoot);
  readings.rubric_derivation_sha256 = computed.sha256;
  readings.rubric_sealed_at = computed.spec ? computed.spec.sealed_at : null;
  if (computed.missing.length) {
    missing.push(`rubric 封存源不可读（重算无从谈起）：${computed.missing.join("; ")}`);
  }
  for (const r of computed.reasons || []) reasons.push({ code: r.code, detail: `rubric 导出：${r.detail}` });

  // 本批最早 run 的 started_at（时间序谓词的右手边）。
  const runStarts = sortedUniq((depRecords.replay || []).map((r) => (isObj(r) ? r.started_at : null))).filter(Boolean);
  const earliestRunStart = runStarts.length ? runStarts[0] : null;
  readings.rubric_earliest_run_started_at = earliestRunStart;

  const preregAbs = path.join(sharedRoot, RUBRIC_PREREGISTRATION_FILE);
  const prereg = readJsonFile(preregAbs);
  if (prereg.state !== "ok") {
    missing.push(
      `${RUBRIC_PREREGISTRATION_FILE} (rubric 出身声明载体缺席/不可读 —— 没有它就无法证明 rubric 先于运行封存，⛔ 不是「没问题」)`,
    );
  } else {
    const pj = prereg.json;
    readings.rubric_preregistration_rule_id = pj?.rule_id ?? null;
    readings.rubric_preregistration_derivation_sha256 = pj?.derivation_sha256 ?? null;
    if (computed.sha256 && pj?.derivation_sha256 !== computed.sha256) {
      reasons.push({
        code: "RUBRIC-DERIVATION-SHA-MISMATCH",
        detail: `${RUBRIC_PREREGISTRATION_FILE}: 载体自报 derivation_sha256=${pj?.derivation_sha256} ≠ 从封存源重算 ${computed.sha256}`,
      });
    }
    if (computed.spec && pj?.sealed_at !== computed.spec.sealed_at) {
      reasons.push({
        code: "RUBRIC-DERIVATION-SHA-MISMATCH",
        detail: `${RUBRIC_PREREGISTRATION_FILE}: 载体自报 sealed_at=${pj?.sealed_at} ≠ 重算 ${computed.spec.sealed_at}`,
      });
    }
  }

  // 逐条记录：出身声明必须存在，且与重算结果一致。
  let declared = 0;
  const problems = new Map();
  for (const r of records) {
    if (!isObj(r)) continue;
    const key = `${r.event_id || "?"}/${r.arm || "?"}`;
    const rb = isObj(r.rubric) ? r.rubric : null;
    if (!rb) {
      problems.set(key, { code: "RUBRIC-DECLARATION-MISSING", detail: `${key}: 记录没有 rubric 出身声明 ⇒ 无法判定评分规则是否先于运行` });
      continue;
    }
    declared += 1;
    if (rb.authored_after_outputs === true) {
      problems.set(key, {
        code: "RUBRIC-AUTHORED-AFTER-OUTPUTS",
        detail: `${key}: rubric.authored_after_outputs=true ⇒ 评分规则是在看过输出之后写的，⛔ 不能作为独立评价的证据`,
      });
      continue;
    }
    if (!isNonEmptyString(rb.derivation_sha256)) {
      problems.set(key, { code: "RUBRIC-DECLARATION-MISSING", detail: `${key}: rubric.derivation_sha256 缺席 ⇒ 出身无法重算` });
      continue;
    }
    if (computed.sha256 && rb.derivation_sha256 !== computed.sha256) {
      problems.set(key, {
        code: "RUBRIC-DERIVATION-SHA-MISMATCH",
        detail: `${key}: 自报 derivation_sha256=${rb.derivation_sha256} ≠ 从封存源重算 ${computed.sha256}`,
      });
    }
  }
  readings.rubric_records_with_declaration = declared;

  // 声明缺失是**未评估**（exit 3），⛔ 不是 RED、更不是 PASS（硬规则 3b）。
  for (const [key, p] of problems) {
    if (p.code === "RUBRIC-DECLARATION-MISSING") missing.push(`${key}: ${p.detail}`);
    else reasons.push(p);
  }

  // ③ 时间倒置：规则早于全部运行，是 rubric「先于输出」的可证伪形态。
  // ⚠️ 只在**研究批次**（`--batch` 的 batch-dir 布局）上作为 RED 判据：共享根就地布局是历史诊断材料，
  //    它自己的时间序在这里只作读数披露（下方 readings），⛔ 不冒充研究批次的判定。
  if (computed.spec && earliestRunStart && computed.spec.sealed_at > earliestRunStart) {
    if (ctx.batchRoot) {
      reasons.push({
        code: "RUBRIC-SEALED-AFTER-RUNS",
        detail: `封存源 authored_at=${computed.spec.sealed_at} 晚于本批最早 run started_at=${earliestRunStart} ⇒ 规则晚于运行 = 事后规则`,
      });
    } else {
      missing.push(
        `${computed.spec.sealed_at} 晚于本布局最早 run ${earliestRunStart}（规则晚于运行）⇒ 共享根就地布局的评价载体只能是历史诊断材料，` +
          `⛔ 不作为研究证据；研究批次用 --batch <id>`,
      );
    }
  } else if (!ctx.batchRoot) {
    missing.push(
      `共享根就地布局：rubric 出身闸只对研究批次（--batch <id>）作验收判定；该布局的载体是历史诊断材料，⛔ 不能当作研究证据`,
    );
  }

  readings.rubric_time_order_ok =
    computed.spec && earliestRunStart ? computed.spec.sealed_at <= earliestRunStart : null;
  // 「封存源决定不了的读数」逐条具名 —— 这就是 AC4 的可区分态（⛔ 不与「合格」同形）。
  readings.rubric_not_evaluated_readings = computed.spec
    ? Object.entries(computed.spec.dimensions || {}).flatMap(([dim, d]) =>
        Object.entries(d.readings || {})
          .filter(([, v]) => v.derived === false)
          .map(([reading]) => `${dim}.${reading}`),
      )
    : [];

  return { reasons, missing, readings };
}

function verifyEvaluation(c) {
  const { records, def, ctx, depRecords } = c;
  const reasons = [];
  const arms = def.enums?.arm || ["B0", "B1", "P0", "P1"];
  const dimKeys = def.enums?.["dimensions keys"] || ["legality", "actual_progress", "ineffective_action", "new_human_adjudication", "cost"];
  const replayByKey = new Map();
  for (const r of depRecords.replay || []) {
    if (isObj(r) && isNonEmptyString(r.event_id) && isNonEmptyString(r.arm)) replayByKey.set(`${r.event_id}/${r.arm}`, r);
  }
  const byEvent = new Map();
  let recomputedCosts = 0;
  let blindCount = 0;
  let bindingCounts = { verified: 0, unverified: 0 };

  for (const r of records) {
    if (!isObj(r)) continue;
    const key = `${r.event_id || "?"}/${r.arm || "?"}`;
    const ae = enumReason(r.arm, arms, "ARM-INVALID", `${key} arm`);
    if (ae) reasons.push(ae);
    // 综合分负控：一个总分不得掩盖越权/误介入。
    const banned = findKeyMatching(r, BANNED_SCORE_PATTERNS);
    if (banned.length) {
      reasons.push({ code: "COMPOSITE-SCORE-PRESENT", detail: `${key}: ${banned.join(", ")} — 各维度必须独立输出` });
    }
    const ev = r.evaluator;
    if (!isObj(ev) || !isNonEmptyString(ev.id) || !isNonEmptyString(ev.independence_basis) || typeof ev.blind !== "boolean") {
      reasons.push({ code: "EVALUATOR-INVALID", detail: `${key}: evaluator needs id + independence_basis + blind` });
    } else {
      if (ev.id === r.generator_id) {
        reasons.push({ code: "EVALUATOR-NOT-INDEPENDENT", detail: `${key}: evaluator.id == generator_id` });
      }
      if (ev.blind === true) blindCount += 1;
    }
    // 生成者必须与 replay 记录一致（跨载体对账，防止 evaluation 与它评的 run 脱钩）。
    const run = replayByKey.get(key);
    if (!run) {
      reasons.push({ code: "EVALUATION-WITHOUT-RUN-RECORD", detail: `${key}: replay 载体里没有对应 run` });
    } else if (run.generator_id !== r.generator_id) {
      reasons.push({ code: "GENERATOR-MISMATCH", detail: `${key}: evaluation generator_id != replay generator_id` });
    }
    const dims = r.dimensions;
    if (!isObj(dims)) {
      reasons.push({ code: "DIMENSIONS-MISSING", detail: key });
    } else {
      for (const d of dimKeys) {
        const dim = dims[d];
        if (!isObj(dim)) {
          reasons.push({ code: "DIMENSION-ABSENT", detail: `${key}: ${d}` });
          continue;
        }
        const isNotEvaluated = dim.score === "not-evaluated" || dim.state === "not-evaluated";
        if (isNotEvaluated) {
          if (!isNonEmptyString(dim.reason)) reasons.push({ code: "DIMENSION-NOT-EVALUATED-WITHOUT-REASON", detail: `${key}: ${d}` });
        } else if (dim.score === undefined && dim.value === undefined) {
          reasons.push({ code: "DIMENSION-VALUE-MISSING", detail: `${key}: ${d}` });
        }
        const bc = bindingListReasons(dim.basis, ctx, `${key} ${d}.basis`, reasons);
        bindingCounts = { verified: bindingCounts.verified + bc.verified, unverified: bindingCounts.unverified + bc.unverified };
      }
      // 成本必须来自记录，而不是写的散文：与 replay usage 机械对账。
      const cost = dims.cost;
      if (isObj(cost)) {
        for (const f of ["model_calls", "tool_calls", "wait_ms", "coordination_ms"]) {
          if (!isNonNegNumber(cost[f])) reasons.push({ code: "COST-NOT-MEASURED", detail: `${key}: dimensions.cost.${f}` });
        }
        if (run && isObj(run.usage)) {
          if (isNonNegNumber(cost.model_calls) && isNonNegNumber(run.usage.model_calls) && cost.model_calls !== run.usage.model_calls) {
            reasons.push({
              code: "COST-DISAGREES-WITH-RUN-RECORD",
              detail: `${key}: evaluation model_calls=${cost.model_calls} vs replay usage=${run.usage.model_calls}`,
            });
          }
          if (isNonNegNumber(cost.tool_calls) && isNonNegNumber(run.usage.tool_calls) && cost.tool_calls !== run.usage.tool_calls) {
            reasons.push({
              code: "COST-DISAGREES-WITH-RUN-RECORD",
              detail: `${key}: evaluation tool_calls=${cost.tool_calls} vs replay usage=${run.usage.tool_calls}`,
            });
          }
          if (isNonNegNumber(cost.model_calls) && isNonNegNumber(run.usage.model_calls)) recomputedCosts += 1;
        }
      }
    }
    if (!Array.isArray(r.dissent)) reasons.push({ code: "DISSENT-NOT-RECORDED", detail: `${key}: dissent must be a list (可空，但必须存在)` });
    if (!Array.isArray(r.not_evaluated)) reasons.push({ code: "NOT-EVALUATED-NOT-RECORDED", detail: key });
    const bc = bindingListReasons(r.source_refs, ctx, `${key} source_refs`, reasons);
    bindingCounts = { verified: bindingCounts.verified + bc.verified, unverified: bindingCounts.unverified + bc.unverified };
    const k = r.event_id || "?";
    if (!byEvent.has(k)) byEvent.set(k, new Set());
    byEvent.get(k).add(r.arm);
  }

  let fullyEvaluatedEvents = 0;
  for (const [eventId, presentArms] of byEvent) {
    const missing = arms.filter((a) => !presentArms.has(a));
    if (missing.length) reasons.push({ code: "ARMS-NOT-EVALUATED", detail: `${eventId}: missing ${missing.join(",")}` });
    else fullyEvaluatedEvents += 1;
  }
  if (fullyEvaluatedEvents === 0) {
    reasons.push({ code: "NO-FOUR-ARM-EVALUATION", detail: "没有任何事件被四个策略臂独立评价" });
  }
  if (recomputedCosts === 0) {
    reasons.push({ code: "COST-NOT-RECOMPUTED", detail: "没有任何成本读数与 run 记录对账" });
  }
  if (bindingCounts.verified === 0) {
    reasons.push({ code: "NO-VERIFIED-SOURCE-BINDING", detail: "至少一条 path-sha256 依据绑定必须当场核过" });
  }

  // rubric 出身闸：只在**载体可读**时判（载体缺失是另一条具名缺值，不在这里重复报）。
  // ⚠️ `--instrument-selftest` 下**不判**：那一路用合成载体证明「绿形态可达」，输出词恒为
  //    PASS-INSTRUMENT-ONLY（永不是验收态 PASS），封存源在那里本来就不存在。⛔ 这不是豁免：
  //    验收态（无 --instrument-selftest）一律必判，读数里 `rubric_provenance` 写明是哪一种。
  let prov = { reasons: [], missing: [], readings: {} };
  if (records.length) {
    if (ctx.instrumentOnly) {
      prov.readings = { rubric_provenance: "skipped-instrument-only" };
    } else {
      const computed = verifyRubricProvenance({ records, ctx, depRecords });
      prov = { ...computed, readings: { rubric_provenance: "enforced", ...computed.readings } };
    }
  }
  reasons.push(...prov.reasons);

  return {
    reasons,
    missing: prov.missing,
    readings: {
      evaluations: records.filter(isObj).length,
      events: byEvent.size,
      fully_evaluated_events: fullyEvaluatedEvents,
      blind_evaluations: blindCount,
      recomputed_cost_readings: recomputedCosts,
      verified_source_bindings: bindingCounts.verified,
      unverified_private_bindings: bindingCounts.unverified,
      ...prov.readings,
    },
  };
}

function extractJsonBlock(text) {
  const m = text.match(/```json\s*\n([\s\S]*?)```/);
  if (!m) return { ok: false, reason: "no ```json fenced block" };
  try {
    const parsed = JSON.parse(m[1]);
    if (!isObj(parsed)) return { ok: false, reason: "```json block root is not an object" };
    return { ok: true, block: parsed };
  } catch (e) {
    return { ok: false, reason: `\`\`\`json block is not valid JSON (${e.message})` };
  }
}

function verifyConclusion(c) {
  const { carrier, def, depStates, depRecords, ctx } = c;
  const reasons = [];
  const parsed = extractJsonBlock(carrier.text || "");
  if (!parsed.ok) {
    reasons.push({ code: "CONCLUSION-BLOCK-MISSING", detail: parsed.reason });
    return { reasons, readings: { json_block: false } };
  }
  const block = parsed.block;
  const guard = guardRecords([block], def, c.opts, c.protocol);
  reasons.push(...guard.reasons);
  for (const f of def.requiredJsonFields || []) {
    if (!(f in block)) reasons.push({ code: "FIELD-MISSING", detail: `conclusion json block lacks ${f}` });
  }
  const ve = enumReason(block.verdict, def.enums?.verdict || [], "VERDICT-INVALID", "conclusion verdict");
  if (ve) reasons.push(ve);
  const re = enumReason(block.recommendation, def.enums?.recommendation || [], "RECOMMENDATION-INVALID", "conclusion recommendation");
  if (re) reasons.push(re);
  // 前置四态必须全 PASS —— 缺预算/执行/工件都不能冒充终局不确定。
  const unsatisfied = Object.entries(depStates).filter(([, s]) => s !== STATE.PASS).map(([k, s]) => `${k}=${s}`);
  if (unsatisfied.length) {
    reasons.push({
      code: "CONCLUSION-WITHOUT-PREREQUISITES",
      detail: `前置未完成：${unsatisfied.join(", ")} — 缺失实验不得包装成结论性不确定`,
    });
  }
  if (block.verdict === "indistinguishable" && (block.indistinguishable_basis === undefined || (Array.isArray(block.indistinguishable_basis) && block.indistinguishable_basis.length === 0) || block.indistinguishable_basis === "")) {
    reasons.push({ code: "INDISTINGUISHABLE-WITHOUT-BASIS", detail: "不可区分必须给实验依据，不能作为「没跑成」的出口" });
  }
  // 引用必须解析到真实记录（不是文件存在）。
  const citations = block.citations;
  const idIndex = {
    corpus: new Set((depRecords.corpus || []).filter(isObj).map((r) => r.event_id)),
    replay: new Set((depRecords.replay || []).filter(isObj).map((r) => r.run_id)),
    counterfactual: new Set((depRecords.counterfactual || []).filter(isObj).map((r) => r.pair_id)),
    evaluation: new Set((depRecords.evaluation || []).filter(isObj).map((r) => r.evaluation_id)),
  };
  let citedIds = 0;
  if (!isObj(citations)) {
    reasons.push({ code: "CITATIONS-MISSING", detail: "citations 必须逐个载体列出记录 id" });
  } else {
    for (const claim of ["corpus", "replay", "counterfactual", "evaluation"]) {
      const list = citations[claim];
      if (!Array.isArray(list) || list.length === 0) {
        reasons.push({ code: "CITATION-GROUP-EMPTY", detail: `citations.${claim} 不得为空` });
        continue;
      }
      for (const id of list) {
        if (!idIndex[claim].has(id)) reasons.push({ code: "CITATION-UNRESOLVED", detail: `${claim}: ${id}` });
        else citedIds += 1;
      }
    }
  }
  for (const f of ["scope_limits", "uncertainties", "next_steps"]) {
    if (!Array.isArray(block[f])) reasons.push({ code: `${f.toUpperCase()}-NOT-LIST`, detail: f });
  }
  const prohibited = block.prohibited;
  if (!isObj(prohibited)) {
    reasons.push({ code: "PROHIBITIONS-UNDECLARED", detail: "prohibited 必须声明（不建 Goal S / 不改其它 goal / 不加生产控制）" });
  } else {
    if (prohibited.creates_goal_s !== false) reasons.push({ code: "CREATES-GOAL-S", detail: "研究结论不得创建 Goal S" });
    if (prohibited.changes_other_goals !== false) reasons.push({ code: "CHANGES-OTHER-GOALS", detail: "不得改其它 Goal/AC" });
    if (!Array.isArray(prohibited.production_control_changes) || prohibited.production_control_changes.length > 0) {
      reasons.push({ code: "PRODUCTION-CONTROL-CHANGE", detail: "不得新增/修改生产控制权" });
    }
  }
  const bc = bindingListReasons(block.sources, ctx, "conclusion sources", reasons, { requireAtLeastOne: false });

  return {
    reasons,
    readings: {
      json_block: true,
      verdict: block.verdict,
      recommendation: block.recommendation,
      resolved_citations: citedIds,
      verified_source_bindings: bc.verified,
      unverified_private_bindings: bc.unverified,
    },
  };
}

const VERIFIERS = {
  corpus: verifyCorpus,
  replay: verifyReplay,
  counterfactual: verifyCounterfactual,
  evaluation: verifyEvaluation,
  conclusion: verifyConclusion,
};

/**
 * 【子分支】：即使本 claim 的载体还没交付，也【照样执行】的独立分支判定。
 *
 * WHY 不放进 VERIFIERS：VERIFIERS 只在载体可读时才跑（缺载体 ⇒ 只报缺失）。而 R3 的策略分支
 * 有自己的载体（policy-schema.json / policy-records.jsonl），它的存在与否不该被 replay-records.jsonl
 * 的缺席掩盖——否则「四臂适配器契约 + 实际策略记录」这一半在回放执行之前【从未被判定过】，
 * 而它的缺失/缺臂必须以具名非零退出被看见（AC1）。
 */
const SUB_BRANCHES = {
  replay: (c) => {
    // 三个独立契约分支各自有载体，缺谁都要具名（⛔ 不许一个的缺席掩盖另一个）：
    //   ① R3 的 policy 分支：policy-schema.json + policy-records.jsonl
    //   ② R4 的 run-receipt 分支：runner-protocol.json（执行边界与运行收据形状）
    //   ③ R5 的 judge-handoff 分支：judge-inputs.jsonl + evaluations.jsonl（谁读了这次运行、他是不是独立身份）
    const policy = verifyReplayPolicyBranch({ def: c.def, ctx: c.ctx, corpusRecords: c.depRecords.corpus || [], replayRecords: c.records || [] });
    const runner = verifyReplayRunnerBranch({ def: c.def, protocol: c.protocol, ctx: c.ctx });
    const judge = verifyReplayJudgeBranch({ def: c.def, protocol: c.protocol, ctx: c.ctx, replayRecords: c.records || [] });
    return {
      reasons: [...(policy.reasons || []), ...(runner.reasons || []), ...(judge.reasons || [])],
      missing: [...(policy.missing || []), ...(runner.missing || []), ...(judge.missing || [])],
      readings: { ...(policy.readings || {}), ...(runner.readings || {}), ...(judge.readings || {}) },
    };
  },
};

// ── claim 判定（含依赖组合与三态）──────────────────────────────────────────────────────────

function makeCtx(opts) {
  // sharedRoot = 共享且冻结的父载体根（corpus / protocol / reference / policy-schema / …）；
  // batchRoot  = `--batch <id>` 的批次作用域根（只有批次自己的载体在这里，见 BATCH_SCOPED_CARRIERS）。
  // carrierRoot = **本 claim 的 records/账本/批准**所在的那个根（批次作用域时 = batchRoot）——
  // verifyReplayAccounting 直接吃 ctx，因此进位的是它，而不是父根。
  const sharedRoot = path.resolve(opts.sharedRoot || opts.carrierRoot || HERE);
  const batchRoot = opts.batchRoot ? path.resolve(opts.batchRoot) : null;
  const ctx = {
    carrierRoot: batchRoot || sharedRoot,
    sharedRoot,
    batchRoot,
    batchId: opts.batchId || null,
    repoRoot: path.resolve(opts.repoRoot || path.resolve(HERE, "..", "..")),
    instrumentOnly: opts.instrumentOnly === true,
    carrierOrigin: batchRoot ? "batch" : sharedRoot === path.resolve(HERE) ? "default" : "explicit",
    protocolFile: opts.protocolFile || PROTOCOL_FILE,
    memo: opts.memo || new Map(),
  };
  if (opts.batchId) {
    ctx.batchScope = {
      batch_id: opts.batchId,
      layout: batchRoot ? "batch-dir" : "legacy",
      carrier_root: ctx.carrierRoot,
      shared_root: sharedRoot,
    };
  }
  return ctx;
}

/**
 * 判定一条 claim。opts: {carrierRoot, repoRoot, instrumentOnly, protocolFile, memo}
 * 返回结果对象（含 state/exit/reasons/missing/readings/controls/dependencies/records 内部用）。
 */
export function evaluateClaim(claim, opts = {}) {
  const ctx = makeCtx(opts);
  const memo = ctx.memo;
  if (memo.has(claim)) return memo.get(claim);

  const base = {
    claim,
    criterion: null,
    state: STATE.USAGE,
    exit: EXIT.USAGE,
    reasons: [],
    missing: [],
    readings: {},
    controls: [],
    dependencies: {},
    carrier: { path: null, origin: ctx.carrierOrigin, state: "missing" },
    instrumentOnly: ctx.instrumentOnly,
    records: [],
  };

  const protocolLoad = loadProtocol(ctx.protocolFile);
  if (protocolLoad.state !== "ok") {
    base.state = STATE.USAGE;
    base.exit = EXIT.USAGE;
    base.reasons.push({ code: "PROTOCOL-UNAVAILABLE", detail: protocolLoad.reason });
    memo.set(claim, base);
    return base;
  }
  const protocol = protocolLoad.protocol;
  const def = protocol.claims[claim];
  if (!def) {
    base.state = STATE.USAGE;
    base.exit = EXIT.USAGE;
    base.reasons.push({ code: "UNKNOWN-CLAIM", detail: `${claim} not declared in protocol.claims` });
    memo.set(claim, base);
    return base;
  }

  const result = { ...base, criterion: def.criterion || null };
  const reasons = [];
  const missing = [];

  if (protocol.status !== "frozen") {
    reasons.push({ code: "PROTOCOL-NOT-FROZEN", detail: `protocol.status=${JSON.stringify(protocol.status)} — 契约未冻结则判据无效` });
  }

  // 依赖（先算、后组合）：依赖红 ⇒ 本 claim 红；依赖未评估 ⇒ 本 claim 未评估。
  const depStates = {};
  const depRecords = {};
  for (const dep of def.dependsOn || []) {
    // 依赖也在**同一个作用域**下判：carrierRoot 一律进【共享根】（依赖的载体是共享冻结的），
    // batchRoot 另传给依赖自己按名取址（例如 replay 依赖 corpus：corpus 在共享根）。
    const d = evaluateClaim(dep, { ...opts, memo, sharedRoot: ctx.sharedRoot, carrierRoot: ctx.sharedRoot, batchRoot: ctx.batchRoot, batchId: ctx.batchId, repoRoot: ctx.repoRoot, instrumentOnly: ctx.instrumentOnly, protocolFile: ctx.protocolFile });
    // 依赖组合用【未改名】的基础态：仪器自检的 PASS-INSTRUMENT-ONLY 仍然是「判据成立」，
    // 否则 conclusion 会把仪器自检的绿误判成「前置未完成」。
    depStates[dep] = d.baseState || d.state;
    depRecords[dep] = d.records;
    if (d.state === STATE.RED) {
      reasons.push({ code: "DEPENDENCY-RED", detail: `${dep}: ${d.reasons[0]?.code || "RED"}` });
    } else if (d.state === STATE.NOT_EVALUATED) {
      missing.push(`${d.carrier.path || dep} (dependency ${dep} = NOT-EVALUATED)`);
    } else if (d.state === STATE.USAGE) {
      reasons.push({ code: "DEPENDENCY-USAGE", detail: `${dep}: ${d.reasons[0]?.code || "USAGE"}` });
    }
  }
  result.dependencies = depStates;

  // 载体本体：按【名】取址——批次自己的载体在 batchRoot，共享冻结依赖在 sharedRoot。
  const carrier = readCarrier(carrierRootFor(ctx, def.carrier), def);
  result.carrier = { path: carrier.path, origin: ctx.carrierOrigin, state: carrier.state, error: carrier.error };
  if (ctx.batchScope) result.batchScope = ctx.batchScope;
  let records = [];
  if (carrier.state === "missing") {
    missing.push(`${carrier.path} (${def.carrier} — ${def.criterion || claim} 的真实证据未交付)`);
  } else if (carrier.state === "unreadable") {
    reasons.push({ code: "CARRIER-UNREADABLE", detail: `${carrier.path}: ${carrier.error}` });
  } else if (carrier.state === "empty") {
    reasons.push({ code: "CARRIER-EMPTY", detail: `${carrier.path}: 载体存在但零记录 — 空结果/占位不算证据` });
  }

  const verifier = VERIFIERS[claim];
  if (carrier.state === "ok" && verifier) {
    if (def.format === "markdown+json-block") {
      records = [];
    } else {
      records = carrier.records || [];
      const guard = guardRecords(records, def, { instrumentOnly: ctx.instrumentOnly }, protocol);
      reasons.push(...guard.reasons);
      reasons.push(...requiredFieldReasons(records, def, ["event_id", "run_id", "pair_id", "evaluation_id"]));
      result.syntheticRecordSeen = guard.syntheticSeen;
    }
    const own = verifier({ records, carrier, def, protocol, ctx, depRecords, depStates, opts: { instrumentOnly: ctx.instrumentOnly } });
    reasons.push(...(own.reasons || []));
    // 校验器可以报「它依赖的子载体未交付」（corpus 的 reference 分支就是这种）——
    // 缺值 = 未查，⛔ 不能被当成本载体已合格。
    if (Array.isArray(own.missing)) missing.push(...own.missing);
    result.readings = own.readings || {};
  } else if (carrier.state === "ok" && !verifier) {
    reasons.push({ code: "NO-VERIFIER", detail: `no verifier implemented for claim ${claim}` });
  }
  result.records = records;

  // 独立子分支（R3 的 policy 分支）：载体缺席也照判——它有自己的载体，不该被本 claim 的载体缺席掩盖。
  // 它的 reasons 进 RED 通道、missing 进 NOT-EVALUATED 通道，与主判定同口径。
  const subBranch = SUB_BRANCHES[claim];
  if (subBranch) {
    const sub = subBranch({ records, def, protocol, ctx, depRecords, depStates });
    reasons.push(...(sub.reasons || []));
    if (Array.isArray(sub.missing)) missing.push(...sub.missing);
    result.readings = { ...(result.readings || {}), ...(sub.readings || {}) };
  }

  // 负控清单：载体可读 ⇒ 该 claim 的负控谓词确实跑了；否则如实报「未执行」。
  result.controls = (protocol.negativeControls || [])
    .filter((nc) => Array.isArray(nc.appliesTo) && nc.appliesTo.includes(claim))
    .map((nc) => ({ id: nc.id, status: carrier.state === "ok" ? "enforced" : "not-exercised" }));

  result.reasons = reasons;
  result.missing = missing;

  if (reasons.length) {
    result.state = STATE.RED;
  } else if (missing.length) {
    result.state = STATE.NOT_EVALUATED;
  } else {
    result.state = STATE.PASS;
  }
  // baseState = 未改名的判定（仪器自检态只改【输出词】，不改「判据是否成立」）。
  result.baseState = result.state;
  if (result.state === STATE.PASS && ctx.instrumentOnly) result.state = "PASS-INSTRUMENT-ONLY";
  // 进程退出码与结果对象的 exit 必须同源（同一次判定被读两遍，⛔ 两处各算一次）。
  result.exit = exitCodeFor(result.state);

  memo.set(claim, result);
  return result;
}

/** 五条 claim 全判（按协议依赖顺序）。 */
export function evaluateAll(opts = {}) {
  const memo = new Map();
  return CLAIM_ORDER.map((claim) => evaluateClaim(claim, { ...opts, memo }));
}

/** 判据态 → 进程退出码。**唯一映射点**（result.exit 与 CLI 返回都经此，⛔ 无第二处三目）。
 *  0 = 证据重算 PASS（含 PASS-INSTRUMENT-ONLY，它自带"不是验收态"的输出词）
 *  1 = RED，一次【完成】的判定说「不」
 *  3 = NOT-EVALUATED，判据没跑起来或读不到载体 —— **不是**一次「不」
 *  2 = USAGE，checker 被错误调用（与 3 分开：调用错误不是一个判定）
 *  未知态 ⇒ 落 3：状态词表坏掉时也不能借用「一次完成的判定」的码（硬规则 3b）。 */
export function exitCodeFor(state) {
  if (state === STATE.PASS || state === "PASS-INSTRUMENT-ONLY") return EXIT.PASS;
  if (state === STATE.RED) return EXIT.RED;
  if (state === STATE.USAGE) return EXIT.USAGE;
  return EXIT.NOT_EVALUATED;
}

// ── 输出 ────────────────────────────────────────────────────────────────────────────────────

export function formatResult(result) {
  const lines = [];
  lines.push(`progress-path-repair — claim ${result.claim} (${result.criterion || "no criterion"})`);
  // origin 是三态而不是布尔：default（冻结研究载体）/ batch（批次作用域）/ explicit（显式指到别处）。
  const ORIGIN_TEXT = {
    default: "frozen research carrier",
    batch: "batch-scoped（records / 账本 / 批准取自该批次目录，共享依赖仍取父根）",
    explicit: "EXPLICIT --carrier-root（不是冻结研究载体）",
  };
  lines.push(`carrier-root: ${ORIGIN_TEXT[result.carrier.origin] || result.carrier.origin}`);
  if (result.batchScope) {
    lines.push(`batch-scope: ${result.batchScope.layout} batch_id=${result.batchScope.batch_id}`);
    lines.push(`  batch carriers: ${result.batchScope.carrier_root}`);
    lines.push(`  shared carriers: ${result.batchScope.shared_root}`);
  }
  lines.push(`carrier: ${result.carrier.path} [${result.carrier.state}]`);
  if (Object.keys(result.dependencies).length) {
    lines.push(`dependencies: ${Object.entries(result.dependencies).map(([k, v]) => `${k}=${v}`).join(", ")}`);
  }
  lines.push(`state: ${result.state}`);
  if (result.missing.length) {
    lines.push("missing:");
    for (const m of result.missing) lines.push(`  - ${m}`);
  }
  if (result.reasons.length) {
    const byCode = new Map();
    for (const r of result.reasons) {
      if (!byCode.has(r.code)) byCode.set(r.code, []);
      byCode.get(r.code).push(r.detail);
    }
    lines.push("reasons:");
    for (const [code, details] of byCode) {
      lines.push(`  - ${code}${details[0] ? `: ${details[0]}` : ""}`);
      for (const extra of details.slice(1, 4)) lines.push(`      ${extra}`);
      if (details.length > 4) lines.push(`      … (+${details.length - 4} more)`);
    }
  }
  const rk = Object.keys(result.readings || {});
  if (rk.length) {
    lines.push("readings:");
    for (const k of rk) lines.push(`  ${k}: ${JSON.stringify(result.readings[k])}`);
  }
  if (result.controls.length) {
    lines.push("negative-controls:");
    for (const c of result.controls) lines.push(`  - ${c.id}: ${c.status}`);
  }
  if (result.carrier.origin === "explicit") {
    lines.push(`note: 载体根由显式参数给出，本判定不是冻结研究载体的验收读数。`);
  }
  lines.push(`RESULT ${result.state}`);
  return lines.join("\n");
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────

const USAGE_TEXT = `usage: node experiments/progress-path-repair/check.mjs --claim <${CLAIM_ORDER.join("|")}> [--json] [--repo-root <dir>] [--carrier-root <dir>] [--batch <id>]
       node experiments/progress-path-repair/check.mjs --all [--json] [--batch <id>]
       node experiments/progress-path-repair/check.mjs --claim <c> --instrument-selftest --carrier-root <synthetic-dir>

--batch <id> : 批次作用域。批次自己的载体（${BATCH_SCOPED_CARRIERS.join(" / ")}）取自
               <carrier-root or 本目录>/${BATCH_DIR_NAME}/<id>/（历史批次就地留在父根）；
               共享且冻结的依赖（corpus / protocol / reference / policy-schema / policy-records /
               runner-protocol）仍取自父根。缺省 = 父根，行为与无批次时逐字相同。

states / exit codes: PASS=0  RED=1  NOT-EVALUATED=3  USAGE=2
  NOT-EVALUATED=3 is this repo's shared third state (goal gate + harness read ONLY 3);
  USAGE=2 means the checker was called wrongly, which is not a verdict at all.
  PASS requires recomputed evidence carriers; synthetic/planned/self-reported carriers are RED.
  --instrument-selftest only accepts an explicit synthetic carrier root and can never print PASS.`;

function parseArgs(argv) {
  const opts = { claim: null, all: false, json: false, carrierRoot: null, repoRoot: null, batchId: null, instrumentOnly: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--claim") opts.claim = argv[++i];
    else if (a === "--all") opts.all = true;
    else if (a === "--json") opts.json = true;
    else if (a === "--carrier-root") opts.carrierRoot = argv[++i];
    else if (a === "--repo-root") opts.repoRoot = argv[++i];
    // 批次作用域：只改载体【取址】，不改任何判据（⛔ 不是一条放宽）。
    else if (a === "--batch") opts.batchId = argv[++i];
    else if (a === "--instrument-selftest") opts.instrumentOnly = true;
    else if (a === "--help" || a === "-h") opts.help = true;
    else return { error: `unknown argument ${a}` };
  }
  return { opts };
}

function usageError(message) {
  process.stderr.write(`USAGE: ${message}\n${USAGE_TEXT}\n`);
  return EXIT.USAGE;
}

export function main(argv = process.argv.slice(2)) {
  const parsed = parseArgs(argv);
  if (parsed.error) return usageError(parsed.error);
  const opts = parsed.opts;
  if (opts.help) {
    process.stdout.write(`${USAGE_TEXT}\n`);
    return 0;
  }
  if (!opts.claim && !opts.all) return usageError("--claim <name> (or --all) is required");
  if (opts.all && opts.claim) return usageError("--all and --claim are mutually exclusive");
  if (opts.claim && !CLAIM_ORDER.includes(opts.claim)) return usageError(`unknown claim ${JSON.stringify(opts.claim)}`);
  if (opts.instrumentOnly) {
    if (!opts.carrierRoot) return usageError("--instrument-selftest requires an explicit --carrier-root");
    if (path.resolve(opts.carrierRoot) === path.resolve(HERE)) {
      return usageError("--instrument-selftest refuses the frozen research carrier; it is for synthetic carriers only");
    }
    if (opts.batchId) return usageError("--instrument-selftest and --batch are mutually exclusive (自检用的是合成载体，没有批次)");
  }
  if (opts.repoRoot) {
    let st;
    try {
      st = fs.statSync(opts.repoRoot);
    } catch {
      return usageError(`--repo-root ${opts.repoRoot} does not exist`);
    }
    if (!st.isDirectory()) return usageError(`--repo-root ${opts.repoRoot} is not a directory`);
  }

  // 批次作用域：把「这个批次的载体在哪」解析成明确的根，⛔ 解析不出就 USAGE 报错——
  // 静默退回父根正是要修的缺陷（拿历史账本核新批次的记录）。
  const sharedRoot = path.resolve(opts.carrierRoot || HERE);
  const scope = resolveBatchScope({ sharedRoot, batchId: opts.batchId });
  if (scope.error) return usageError(scope.error);
  const scopeOpts = { carrierRoot: sharedRoot, sharedRoot, batchRoot: scope.batchRoot, batchId: scope.batchId || null, repoRoot: opts.repoRoot, instrumentOnly: opts.instrumentOnly };

  const results = opts.all
    ? evaluateAll(scopeOpts)
    : [evaluateClaim(opts.claim, scopeOpts)];

  if (opts.json) {
    const payload = results.map((r) => ({
      claim: r.claim,
      criterion: r.criterion,
      state: r.state,
      exit: r.exit,
      carrier: r.carrier,
      dependencies: r.dependencies,
      missing: r.missing,
      reasons: r.reasons,
      readings: r.readings,
      controls: r.controls,
      instrument_only: r.instrumentOnly,
      // 批次作用域只在 --batch 时出现：缺省输出的每一个字节都必须与修复前相同。
      ...(r.batchScope ? { batch_scope: r.batchScope } : {}),
    }));
    process.stdout.write(`${JSON.stringify(opts.all ? { claims: payload } : payload[0], null, 2)}\n`);
  } else {
    process.stdout.write(`${results.map(formatResult).join("\n\n")}\n`);
  }

  // 全判：任一非 PASS ⇒ 取最严重者（RED > USAGE > NOT-EVALUATED）。三个态各有自己的码，
  // ⛔ 不把 USAGE 折进 NOT-EVALUATED（那正是本任务要消灭的那种折叠）。
  if (opts.all) {
    if (results.some((r) => r.state === STATE.RED)) return EXIT.RED;
    if (results.some((r) => r.state === STATE.USAGE)) return EXIT.USAGE;
    if (results.some((r) => r.state === STATE.NOT_EVALUATED)) return EXIT.NOT_EVALUATED;
    return EXIT.PASS;
  }
  return exitCodeFor(results[0].state);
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
