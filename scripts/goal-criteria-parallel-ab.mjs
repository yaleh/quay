#!/usr/bin/env node
// scripts/goal-criteria-parallel-ab.mjs — AC-998 的可独立重跑对照产生器。
//
// WHY THIS FILE EXISTS（tasks/gap-ac998-criteria-parallel-ab-rerunnable-carrier）：
// 判据并行的受控对照（N=1 串行 vs N=4 有序池）**本身**已经在 `plugin/scripts/goal-driver.ts` 的
// `runGoalCriteriaParallelAb` 里实现，但仓里没有任何**可独立重跑**的入口：载体
// `.quay/goal-criteria-parallel-ab.json` 曾只由一次手工提交产生，而两处引用点
// （`plugin/scripts/drivers.yml`、`plugin/scripts/goal-driver.ts` 的注释）写的毫秒数与载体里的
// `arms[]` 不是同一组数 ⇒「与载体一致」这句话在真实载体上恒假（GOAL-921 退出条件⑤）。
//
// 本脚本只做三件事，且**不复制第二份实现**（硬规则 5b）：
//   ① 解析 `--out/--root/--widths`；
//   ② 调 `runGoalCriteriaParallelAb`（同判据集、同 `gateCriterion`、同 `createOrderedGatePool`）
//      写出载体；
//   ③ `--check` 模式把两处引用点的读数与载体 `arms[]` 逐字对账（AC4 的正负两臂都跑它）。
//
// 用法：
//   node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs \
//     --out /tmp/x/.quay/goal-criteria-parallel-ab.json
//   node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --check
//
// 结论三态（adopt / reject / not-evaluated）由 `decideCriteriaAbVerdict` 产出；⛔ 本脚本不替它
// 挑一组好看的读数（「没测成」不得穿「测过了且更快」的衣服，硬规则 3b）。
//
// ── 第二层：契约层（tasks/gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence）─────
// 时序对照回答的是「N=4 是否更快」。一次**采纳**还需要一份可归属的实验契约：只有受支持的两臂
// 宽度能跑、两臂必须绑定到**同一份冻结输入**（判据原文 + timeout）、逐 AC 的 verdict/cause 必须
// 可跨臂比对、结果必须点名它测的实现/配置/存储快照，实验记录⛔ 不得写进生产台账，且采纳之后必须
// 有一条**生产** goal-round 读数。本文件因此多出：
//   `--contract-evidence`           跑一次契约实验并写 `.quay/goal-criteria-parallel-ab-contract-evidence.json`
//   `--record-production-reading`   把「采纳之后的第一条生产 goal-round 读数」补进同一份证据
// 契约层的判定与载体形状在下面 `CONTRACT` 段；⛔ 它**不重跑** AC-998 的时序判决，只在其之上增加
// 输入冻结、逐 AC 一致、身份绑定、台账隔离与生产观测五件事。
//
// 退出码：0 = 载体写出（或 `--check` 通过）；1 = `--check` 发现不同源 / 运行抛错；2 = 用法错。

import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 本脚本所在检出（`<repo>/scripts` 的上一级）。⛔ 不从 cwd 猜——cwd 可能是判据的 tmpdir。 */
export const SCRIPT_REPO_ROOT = path.resolve(HERE, "..");
export const CARRIER_REL = path.join(".quay", "goal-criteria-parallel-ab.json");

// ── 契约层载体与命名空间（tasks/gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence）──
/** 采纳契约证据载体。⛔ 与 AC-998 的时序载体 `CARRIER_REL` 是**两个路径**（DoD 要求不同源）。 */
export const CONTRACT_EVIDENCE_REL = path.join(".quay", "goal-criteria-parallel-ab-contract-evidence.json");
/** 生产 gate 台账（实验记录⛔ 不得写这里）。 */
export const PRODUCTION_GATE_LEDGER_REL = path.join(".quay", "gate-events.jsonl");
/** 实验台账目录——`checkLedgerIsolation` 只放行这个前缀下的落点。 */
export const EXPERIMENT_DIR_REL = path.join(".quay", "experiment");
/** 生产 goal-round 载体（采纳之后的第一条生产读数的来源）。 */
export const PRODUCTION_ROUND_LOG_REL = path.join(".quay", "goal-round.jsonl");

/** 引用点（两处，缺一处就只是回声：只改一处会让另一处继续漂移）。 */
export const REFERENCE_FILES = ["plugin/scripts/drivers.yml", "plugin/scripts/goal-driver.ts"];

/** 两处引用点必须逐字包含的读数行格式。**唯一定义**——产生侧（`formatAbReading`）与核对侧
 *  （`extractAbReading`）共用它，⛔ 不各写一份正则。 */
const READING_RE =
  /N=1 criteria_phase_ms=(\d+) timeout_count=(\d+) criteria_count=(\d+)；N=4 criteria_phase_ms=(\d+) timeout_count=(\d+) criteria_count=(\d+)/;

const HELP = `goal-criteria-parallel-ab — AC-998 的判据并行受控对照（可独立重跑）+ 采纳契约层

用法：
  node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs [--out <path>] [--root <dir>] [--widths 1,4]
  node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --check [--root <dir>] [--carrier <path>]
  node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --contract-evidence [--root <dir>] [--evidence <path>] [--run-id <id>] [--widths 1,4]
  node --experimental-strip-types scripts/goal-criteria-parallel-ab.mjs --record-production-reading [--root <dir>] [--evidence <path>]

  --out <path>      载体落点（缺省 <root>/${CARRIER_REL}）
  --root <dir>      工作区根（缺省 = 本脚本所在检出；goals/ 从此处读）
  --widths 1,4      两臂宽度（必须是两个正整数，第一个是串行基线；契约层只接受 1 与 4）
  --check           不跑判据，只把两处引用点的读数与载体 arms[] 逐字对账（AC4）
  --carrier <path>  --check 时读的载体（缺省 <root>/${CARRIER_REL}）
  --contract-evidence         跑一次采纳契约实验并写证据载体（缺省 <root>/${CONTRACT_EVIDENCE_REL}）
  --record-production-reading 把「采纳之后的第一条生产 goal-round 读数」补进已有证据载体
  --evidence <path>           证据载体落点（缺省 <root>/${CONTRACT_EVIDENCE_REL}）
  --run-id <id>               本次实验 id（缺省由启动时刻派生；同时是实验台账的文件名与命名空间）
  --experiment-ledger <path>  实验台账落点（必须位于 <root>/${EXPERIMENT_DIR_REL}/ 下；⛔ 指向生产台账会被拒）
  --production-round-log <p>  生产 goal-round 载体（缺省 = 主检出的 <root>/${PRODUCTION_ROUND_LOG_REL}）
  -h, --help        本帮助

退出码：0 写出/通过；1 不同源或运行抛错；2 用法错。`;

/** 解析 argv。`--key value` 与 `--key=value` 都接受；未知参数是用法错（⛔ 不静默忽略）。 */
export function parseAbArgv(argv) {
  const out = {
    out: null,
    root: null,
    widths: null,
    check: false,
    carrier: null,
    help: false,
    contractEvidence: false,
    recordProductionReading: false,
    evidence: null,
    runId: null,
    experimentLedger: null,
    productionRoundLog: null,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const take = () => {
      const v = argv[++i];
      if (v === undefined) throw new Error(`missing value for ${a}`);
      return v;
    };
    if (a === "-h" || a === "--help") out.help = true;
    else if (a === "--check") out.check = true;
    else if (a === "--contract-evidence") out.contractEvidence = true;
    else if (a === "--record-production-reading") out.recordProductionReading = true;
    else if (a === "--out") out.out = take();
    else if (a.startsWith("--out=")) out.out = a.slice("--out=".length);
    else if (a === "--root") out.root = take();
    else if (a.startsWith("--root=")) out.root = a.slice("--root=".length);
    else if (a === "--carrier") out.carrier = take();
    else if (a.startsWith("--carrier=")) out.carrier = a.slice("--carrier=".length);
    else if (a === "--widths") out.widths = take();
    else if (a.startsWith("--widths=")) out.widths = a.slice("--widths=".length);
    else if (a === "--evidence") out.evidence = take();
    else if (a.startsWith("--evidence=")) out.evidence = a.slice("--evidence=".length);
    else if (a === "--run-id") out.runId = take();
    else if (a.startsWith("--run-id=")) out.runId = a.slice("--run-id=".length);
    else if (a === "--experiment-ledger") out.experimentLedger = take();
    else if (a.startsWith("--experiment-ledger=")) out.experimentLedger = a.slice("--experiment-ledger=".length);
    else if (a === "--production-round-log") out.productionRoundLog = take();
    else if (a.startsWith("--production-round-log=")) out.productionRoundLog = a.slice("--production-round-log=".length);
    else throw new Error(`unknown argument: ${a}`);
  }
  if (out.widths !== null) {
    const widths = out.widths.split(",").map((s) => Number(s.trim()));
    if (widths.length !== 2 || widths.some((n) => !Number.isInteger(n) || n < 1)) {
      throw new Error("--widths must be two positive integers (e.g. 1,4)");
    }
    out.widths = widths;
  }
  return out;
}

/** 把载体 `arms[]` 折成两处引用点必须逐字携带的那一行（AC4 的「同源」定义）。
 *  ⛔ 只读 `criteria_phase_ms` / `timeout_count` / `criteria_count` 三个量：它们是采纳输入与
 *  形状读数，`host_load` 每次运行都会变，不属于「被引用的结论」。 */
export function formatAbReading(carrier) {
  const arms = Array.isArray(carrier?.arms) ? carrier.arms : [];
  const [a1, a4] = arms;
  if (arms.length !== 2 || a1?.n !== 1 || a4?.n !== 4) {
    throw new Error("carrier is not a two-arm (N=1, N=4) reading");
  }
  return (
    `N=1 criteria_phase_ms=${a1.criteria_phase_ms} timeout_count=${a1.timeout_count} criteria_count=${a1.criteria_count}` +
    `；N=4 criteria_phase_ms=${a4.criteria_phase_ms} timeout_count=${a4.timeout_count} criteria_count=${a4.criteria_count}`
  );
}

/** 从一段文本里取出读数行。⛔ 取不到返回 `null`（缺值 = 未查，不与「一致」同形，硬规则 6）。 */
export function extractAbReading(text) {
  const m = typeof text === "string" ? READING_RE.exec(text) : null;
  if (m === null) return null;
  const [, ms1, to1, c1, ms4, to4, c4] = m;
  return {
    raw: m[0],
    arms: [
      { n: 1, criteria_phase_ms: Number(ms1), timeout_count: Number(to1), criteria_count: Number(c1) },
      { n: 4, criteria_phase_ms: Number(ms4), timeout_count: Number(to4), criteria_count: Number(c4) },
    ],
  };
}

/** AC4 的正负两臂共用判定：两处引用点的读数必须与载体 `arms[]` **逐字**同源。
 *
 *  ⛔ 不抽「前三个数字」抽查：`raw` 整行比较，任一数字不同即红（这正是「改任一侧数字会红」）。
 *  返回 `{ok, failures[], expected}`——`expected` 让红的时候能直接看到载体记的是什么。 */
export function checkReferenceSameSource({ root = SCRIPT_REPO_ROOT, carrierPath } = {}) {
  const failures = [];
  const resolvedCarrier = carrierPath ?? path.join(root, CARRIER_REL);
  let carrier;
  try {
    carrier = JSON.parse(fs.readFileSync(resolvedCarrier, "utf8"));
  } catch (e) {
    return {
      ok: false,
      expected: null,
      failures: [`carrier unavailable: ${resolvedCarrier}: ${e.message}`],
    };
  }
  let expected;
  try {
    expected = formatAbReading(carrier);
  } catch (e) {
    return { ok: false, expected: null, failures: [`carrier is not a two-arm reading: ${e.message}`] };
  }
  // `runs[]` 必须存在，且两臂读数能在其中逐字定位（AC3 的同源面）。
  const runs = Array.isArray(carrier.runs) ? carrier.runs : [];
  if (runs.length < 2) failures.push(`carrier.runs[] must hold >= 2 runs, got ${runs.length}`);
  for (const arm of carrier.arms) {
    const hit = runs.some(
      (r) => r?.criteria_phase_ms === arm.criteria_phase_ms && r?.timeout_count === arm.timeout_count,
    );
    if (!hit) {
      failures.push(
        `arms[] N=${arm.n} (criteria_phase_ms=${arm.criteria_phase_ms}, timeout_count=${arm.timeout_count}) is not locatable in runs[]`,
      );
    }
  }
  for (const rel of REFERENCE_FILES) {
    const file = path.join(root, rel);
    let text;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch (e) {
      failures.push(`${rel}: unreadable: ${e.message}`);
      continue;
    }
    const got = extractAbReading(text);
    if (got === null) {
      failures.push(`${rel}: carries no A/B reading line (expected \`${expected}\`)`);
    } else if (got.raw !== expected) {
      failures.push(`${rel}: A/B reading drifted from arms[]\n    file:   ${got.raw}\n    carrier:${expected}`);
    }
  }
  return { ok: failures.length === 0, expected, failures };
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// CONTRACT — 采纳契约层（tasks/gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence）
//
// 五个维度各由**一个纯函数**判定，`runAbContract` 只负责 I/O 编排，`decideContractAdoption` 把
// 五列读数折成三态。⛔ 三态互不同形（硬规则 3b）：`blocked`（查过、有具体原因不采纳）与
// `not-evaluated`（缺输入、查不成）**不共用输出词**，且两者都必须带非空 `reasons`。
// ══════════════════════════════════════════════════════════════════════════════════════════════════

export const CONTRACT_SCHEMA = "quay-goal-criteria-parallel-ab-contract/v1";
export const CONTRACT_TASK_ID = "gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence";
/** 只有这两条臂被接受（顺序即臂序：第一个是串行基线）。⛔ `2`/`3` 等宽度在任何 gate 或台账写入
 *  **之前**被拒（`invariant supported_widths_only = 1`）。 */
export const SUPPORTED_WIDTHS = Object.freeze([1, 4]);
/** 身份里被绑定且必须逐项相等的三个字段名（负控制按名字报红）。 */
export const IDENTITY_FIELDS = Object.freeze(["implementation_revision", "config_identity", "goal_store_snapshot"]);
/** 参与 `config_identity` 的配置源（相对 root；缺失 ⇒ 记 `unreadable:true`，⛔ 不静默当成空配置）。 */
export const CONTRACT_CONFIG_SOURCES = Object.freeze(["plugin/scripts/drivers.yml", path.join(".quay", "config.yml")]);

function sha256(text) {
  return createHash("sha256").update(String(text), "utf8").digest("hex");
}

/** 一个 JSON 值的规范指纹（键序由 `JSON.stringify` 的插入序固定——调用方按固定序构造）。 */
export function fingerprintJson(value) {
  return sha256(JSON.stringify(value));
}

/** 判据的 timeout 输入归一：⛔ `undefined` 与 `null` 都记 `null`（未声明），⛔ 不折成 0。 */
function timeoutValue(t) {
  return typeof t === "number" && Number.isFinite(t) ? t : null;
}

/** 两臂宽度的**唯一**接纳判定。⛔ 位置敏感：`[4,1]` 也被拒（第一臂必须是串行基线）。
 *
 *  返回 `{ok, widths, reason}`：`ok:false` 时 `reason` 点名被拒的宽度与位置，⛔ 不返回 `[]` 冒充
 *  「没有臂」——调用方据此在**任何 gate 执行或台账写入之前**停下。 */
export function resolveContractWidths(widths) {
  const list = Array.isArray(widths) ? widths : [];
  if (list.length !== SUPPORTED_WIDTHS.length) {
    return {
      ok: false,
      widths: null,
      reason: `expected exactly ${SUPPORTED_WIDTHS.length} arm widths ${JSON.stringify(SUPPORTED_WIDTHS)}, got ${JSON.stringify(list)}`,
    };
  }
  for (let i = 0; i < list.length; i++) {
    if (list[i] !== SUPPORTED_WIDTHS[i]) {
      return {
        ok: false,
        widths: null,
        reason: `unsupported width ${JSON.stringify(list[i])} at position ${i}: only ${JSON.stringify(SUPPORTED_WIDTHS)} are supported (rejected before any gate evaluation or ledger write)`,
      };
    }
  }
  return { ok: true, widths: [...SUPPORTED_WIDTHS], reason: null };
}

/** 冻结一份判据输入快照：每条判据的**原文哈希**与**timeout**，外加整份快照的有序指纹。
 *
 *  ⛔ 不记录 `status`/窗口等轮间漂移字段（同 `criteriaSetFingerprint` 的理由）：本条测的是
 *  「两臂绑到同一份输入」，不是「同一个状态快照」。原文以 sha256 + 长度落进载体（全仓 324 条判据
 *  合计 ~540KB，原文落盘会让载体不可读；sha256 是逐字可复核的无损绑定）。 */
export function snapshotArmInputs(criteria) {
  const rows = (criteria ?? []).map((c) => {
    const text = typeof c?.criterion === "string" ? c.criterion : "";
    return {
      id: String(c?.id ?? ""),
      criterion_sha256: sha256(text),
      criterion_chars: text.length,
      timeout_ms: timeoutValue(c?.timeoutMs),
    };
  });
  return { fingerprint: fingerprintJson(rows), count: rows.length, criteria: rows };
}

/** 快照之后输入是否被改动。⛔ 逐条比对 `id` 顺序 + 原文哈希 + timeout；缺值（不在新读数里）也算
 *  失败——「查不到」不是「没改」（硬规则 6）。 */
export function verifyArmInputsSnapshot(snapshot, criteria) {
  const failures = [];
  const fresh = snapshotArmInputs(criteria);
  const freshById = new Map(fresh.criteria.map((r) => [r.id, r]));
  const frozen = snapshot?.criteria ?? [];
  if (frozen.length === 0) failures.push("frozen snapshot is empty: nothing was bound (⛔ an empty snapshot is not a measurement)");
  for (const row of frozen) {
    const now = freshById.get(row.id);
    if (now === undefined) {
      failures.push(`${row.id}: present in the frozen snapshot but absent from the post-run store reading`);
      continue;
    }
    if (now.criterion_sha256 !== row.criterion_sha256) {
      failures.push(`${row.id}: criterion text changed after the snapshot (frozen sha256=${row.criterion_sha256.slice(0, 12)}…, now=${now.criterion_sha256.slice(0, 12)}…)`);
    }
    if ((now.timeout_ms ?? null) !== (row.timeout_ms ?? null)) {
      failures.push(`${row.id}: timeout input changed after the snapshot (frozen=${JSON.stringify(row.timeout_ms)}, now=${JSON.stringify(now.timeout_ms)})`);
    }
  }
  const frozenIds = frozen.map((r) => r.id);
  const freshIds = fresh.criteria.map((r) => r.id);
  for (const id of frozenIds) {
    if (!freshIds.includes(id)) failures.push(`${id}: the post-run store reading lost a criterion the snapshot bound`);
  }
  return { ok: failures.length === 0, failures };
}

/** 逐 AC 跨臂比对 `verdict` + `cause`（AC3）。⛔ 不比较 `ms`：那是时序读数，AC-998 的载体已经承担，
 *  本条只问「同一条判据在两条臂上是否得到同一个判决与同一个原因」。 */
export function compareArmParity(arms) {
  const list = Array.isArray(arms) ? arms : [];
  if (list.length !== 2) {
    return { ok: false, compared: 0, failures: [`expected exactly 2 arms, got ${list.length}`] };
  }
  const [a, b] = list;
  const rowsA = Array.isArray(a?.criteria) ? a.criteria : [];
  const rowsB = Array.isArray(b?.criteria) ? b.criteria : [];
  const failures = [];
  const idsA = rowsA.map((r) => String(r?.id ?? ""));
  const idsB = rowsB.map((r) => String(r?.id ?? ""));
  if (idsA.join(",") !== idsB.join(",")) {
    failures.push(`arm criterion id order differs: N=${a?.n} [${idsA.join(", ")}] vs N=${b?.n} [${idsB.join(", ")}]`);
  }
  const byIdB = new Map(rowsB.map((r) => [String(r?.id ?? ""), r]));
  let compared = 0;
  for (const ra of rowsA) {
    const id = String(ra?.id ?? "");
    const rb = byIdB.get(id);
    if (rb === undefined) {
      failures.push(`${id}: present in N=${a?.n} but absent from N=${b?.n}`);
      continue;
    }
    compared++;
    if (ra.verdict !== rb.verdict) {
      failures.push(`${id}: verdict differs across arms (N=${a?.n}=${String(ra.verdict)}, N=${b?.n}=${String(rb.verdict)})`);
    }
    if ((ra.cause ?? null) !== (rb.cause ?? null)) {
      failures.push(`${id}: cause differs across arms (N=${a?.n}=${JSON.stringify(ra.cause ?? null)}, N=${b?.n}=${JSON.stringify(rb.cause ?? null)})`);
    }
  }
  return { ok: failures.length === 0, compared, failures };
}

/** goal store 快照身份：对所有记录做**有序**（按 id）的 `(id, status, goal, phase, branch, 判据哈希,
 *  timeout)` 指纹。⛔ 不含 evidence 派生字段；⛔ 手写常量——它必须由真读数算出。 */
export function goalStoreSnapshotIdentity(records) {
  const rows = (records ?? []).map((r) => ({
    id: String(r?.id ?? ""),
    status: r?.status === undefined || r?.status === null ? null : String(r.status),
    goal: r?.goal === undefined || r?.goal === null ? null : String(r.goal),
    phase: r?.phase === undefined || r?.phase === null ? null : String(r.phase),
    branch: r?.branch === true,
    criterion_sha256: typeof r?.criterion === "string" ? sha256(r.criterion) : null,
    timeout_ms: timeoutValue(r?.timeoutMs),
  }));
  rows.sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
  return fingerprintJson(rows);
}

/** 实现/配置/存储三件身份（AC4）。纯函数：**I/O 在调用方**，使「改任一项 ⇒ 判红」可被逐项单测。 */
export function collectContractIdentity({ implementationRevision = null, configSources = [], goalRecords = [] } = {}) {
  const configs = (configSources ?? []).map((s) => ({
    path: String(s?.path ?? ""),
    readable: s?.content !== null && s?.content !== undefined,
    sha256: s?.content === null || s?.content === undefined ? null : sha256(s.content),
  }));
  return {
    implementation_revision: implementationRevision ?? null,
    config_identity: fingerprintJson(configs),
    config_sources: configs,
    goal_store_snapshot: goalStoreSnapshotIdentity(goalRecords),
  };
}

/** 两臂身份必须**逐项相等**。返回每个不相等字段一句可读原因（⛔ 不折成一个布尔）。 */
export function identityMismatches(a, b, labels = ["N=1", "N=4"]) {
  const out = [];
  for (const field of IDENTITY_FIELDS) {
    const va = a?.[field] ?? null;
    const vb = b?.[field] ?? null;
    if (va !== vb) out.push(`identity field ${field} differs across arms: ${labels[0]} ${JSON.stringify(va)} vs ${labels[1]} ${JSON.stringify(vb)}`);
  }
  return out;
}

/** 身份**缺值**的独立取值（⛔ 不与「一致」同形）：实现修订读不到 ⇒ 未评估，不是「一致」。 */
export function identityGaps(identity) {
  const gaps = [];
  if (!identity || identity.implementation_revision === null || identity.implementation_revision === "") {
    gaps.push("implementation revision is unreadable: the experiment cannot be attributed to a revision (not-evaluated, ⛔ not a pass)");
  }
  for (const src of identity?.config_sources ?? []) {
    if (src.readable === false) gaps.push(`config source ${src.path} is unreadable: the effective configuration identity is incomplete`);
  }
  return gaps;
}

/** 实验台账落点必须**隔离**：位于 `<root>/${EXPERIMENT_DIR_REL}/` 下，且⛔ 不等于生产台账。
 *
 *  三态（不要布尔）：`{ok:true}` = 隔离成立；`{ok:false, reason}` = 查过且被拒（点名是「指向生产台账」
 *  还是「不在实验命名空间下」）。 */
export function checkLedgerIsolation({ root, experimentPath }) {
  const resolvedRoot = path.resolve(root);
  const productionPath = path.resolve(resolvedRoot, PRODUCTION_GATE_LEDGER_REL);
  const experimentDir = path.resolve(resolvedRoot, EXPERIMENT_DIR_REL);
  if (typeof experimentPath !== "string" || experimentPath.trim() === "") {
    return { ok: false, production_path: productionPath, experiment_path: null, reason: "experiment ledger destination is unset: refusing to run an experiment whose records have no isolated home" };
  }
  const resolved = path.resolve(experimentPath);
  if (resolved === productionPath) {
    return {
      ok: false,
      production_path: productionPath,
      experiment_path: resolved,
      reason: `experiment ledger destination resolves to the PRODUCTION ledger (${productionPath}): experiment records must never be written into production`,
    };
  }
  if (resolved !== experimentDir && !resolved.startsWith(experimentDir + path.sep)) {
    return {
      ok: false,
      production_path: productionPath,
      experiment_path: resolved,
      reason: `experiment ledger destination ${resolved} is outside the experiment namespace ${experimentDir}${path.sep}`,
    };
  }
  return { ok: true, production_path: productionPath, experiment_path: resolved, namespace: experimentNamespaceFor(resolved) };
}

/** 实验台账文件名前缀（命名空间从它之后的 runId 派生，⛔ 不把前缀再叠一层）。 */
const EXPERIMENT_LEDGER_PREFIX = "goal-criteria-parallel-ab-contract-";

/** 实验命名空间标签。⛔ 每条实验台账记录都带它（「显式标记的实验命名空间」）。 */
export function experimentNamespaceFor(experimentPath) {
  const base = path.basename(String(experimentPath)).replace(/\.jsonl$/, "");
  const runId = base.startsWith(EXPERIMENT_LEDGER_PREFIX) ? base.slice(EXPERIMENT_LEDGER_PREFIX.length) : base;
  return `experiment:goal-criteria-parallel-ab-contract:${runId}`;
}

/** 一个**带命名空间标记**的实验台账写入器。⛔ 落点先过隔离检查；不隔离 ⇒ 直接抛（⛔ 不静默改道）。 */
export function createExperimentLedger({ root, runId, path: explicitPath = null, now = () => new Date() }) {
  const experimentPath =
    explicitPath ?? path.join(path.resolve(root), EXPERIMENT_DIR_REL, `${EXPERIMENT_LEDGER_PREFIX}${runId}.jsonl`);
  const isolation = checkLedgerIsolation({ root, experimentPath });
  if (!isolation.ok) throw new Error(isolation.reason);
  const namespace = isolation.namespace;
  let records = 0;
  return {
    path: isolation.experiment_path,
    namespace,
    isolation,
    get records() {
      return records;
    },
    append(record) {
      fs.mkdirSync(path.dirname(isolation.experiment_path), { recursive: true });
      fs.appendFileSync(
        isolation.experiment_path,
        JSON.stringify({ namespace, ts: now().toISOString(), ...record }) + "\n",
        "utf8",
      );
      records++;
    },
    read() {
      try {
        return fs
          .readFileSync(isolation.experiment_path, "utf8")
          .split("\n")
          .filter((l) => l.trim() !== "")
          .map((l) => JSON.parse(l));
      } catch {
        return [];
      }
    },
  };
}

/** 生产台账的**只追加**不变性读数：大小 + 前缀哈希。
 *
 *  ⚠️ 生产环是活的，整份台账在实验期间会继续增长（那不是本实验写的）⇒ 用「前缀未变」表达
 *  「本实验没有改写过生产台账的任何已有记录」，并把 `size_delta` 原样记下来供读者自己判断
 *  （⛔ 不把 delta 归因给本实验——归因需要写入者身份，本读数没有）。 */
export function readLedgerFingerprint(ledgerPath, { prefixBytes = 1024 * 1024 } = {}) {
  try {
    const size = fs.statSync(ledgerPath).size;
    const fd = fs.openSync(ledgerPath, "r");
    try {
      const len = Math.min(size, prefixBytes);
      const buf = Buffer.alloc(len);
      const read = fs.readSync(fd, buf, 0, len, 0);
      return { path: ledgerPath, exists: true, size, prefix_bytes: read, prefix_sha256: sha256(buf.subarray(0, read)) };
    } finally {
      fs.closeSync(fd);
    }
  } catch (e) {
    return { path: ledgerPath, exists: false, size: null, prefix_bytes: 0, prefix_sha256: null, unreadable: e.code === "ENOENT" ? "missing" : String(e.message) };
  }
}

/** 采纳之后的第一条**生产** goal-round 读数。
 *
 *  三态：`evaluated:true` = 取到了采纳时刻之后的、带 `goal-ring` fact 的轮记录；`evaluated:false` +
 *  `reason` = 还没发生（⛔ 绝不以「无读」冒充「通过」，AC6）。⛔ 不读「最新一轮」——必须先于/等于
 *  采纳时刻的轮一律不算（那是采纳前的观测）。 */
export function readProductionGoalRound({ logPath, afterIso, readFile = fs.readFileSync }) {
  const after = Date.parse(String(afterIso ?? ""));
  if (!Number.isFinite(after)) {
    return { evaluated: false, log_path: logPath, reason: `adoption timestamp ${JSON.stringify(afterIso)} is not a parseable ISO instant: no post-adoption window can be established` };
  }
  let text;
  try {
    text = readFile(logPath, "utf8");
  } catch (e) {
    return { evaluated: false, log_path: logPath, reason: `production goal-round carrier unreadable: ${logPath}: ${e.message}` };
  }
  let postAdoptionRounds = 0;
  let chosen = null;
  for (const line of String(text).split("\n")) {
    if (line.trim() === "") continue;
    let rec;
    try {
      rec = JSON.parse(line);
    } catch {
      continue;
    }
    const ts = Date.parse(String(rec?.ts ?? ""));
    if (!Number.isFinite(ts) || ts <= after) continue;
    postAdoptionRounds++;
    if (chosen !== null) continue;
    const ring = Array.isArray(rec?.facts) ? rec.facts.find((f) => f?.name === "goal-ring") : null;
    if (ring === undefined || ring === null) continue;
    chosen = { rec, ring };
  }
  if (chosen === null) {
    return {
      evaluated: false,
      log_path: logPath,
      after: new Date(after).toISOString(),
      post_adoption_rounds: postAdoptionRounds,
      reason:
        postAdoptionRounds === 0
          ? `no production goal-round record after the adoption timestamp ${new Date(after).toISOString()} (the post-adoption observation has not happened yet — not-evaluated, never a pass)`
          : `${postAdoptionRounds} post-adoption round(s) exist but none carried a goal-ring fact (truncated rounds — no criterion/round reading to record)`,
    };
  }
  const value = chosen.ring.value ?? null;
  return {
    evaluated: true,
    log_path: logPath,
    after: new Date(after).toISOString(),
    post_adoption_rounds: postAdoptionRounds,
    ts: typeof chosen.rec.ts === "string" ? chosen.rec.ts : null,
    round: typeof chosen.rec.round === "number" ? chosen.rec.round : null,
    run_id: typeof chosen.rec.run_id === "string" ? chosen.rec.run_id : null,
    halted: chosen.rec.halted === true,
    result: {
      goal_count: typeof value?.goalCount === "number" ? value.goalCount : null,
      criterion_count: typeof value?.criterionCount === "number" ? value.criterionCount : null,
      stop: value?.stop ?? null,
    },
  };
}

/** 五列读数 → 三态采纳结论（AC1–AC5 的判决面，纯函数）。⛔ 每条不采纳都带具体原因。
 *
 *  优先级：**查过且不成立**（`blocked`）先于**查不成**（`not-evaluated`）——因为一条已知的不成立
 *  读数不应被另一条缺失读数掩埋。 */
export function decideContractAdoption({ widthGate, ledgerIsolation, inputFailures, parity, identity, arms = [] }) {
  const blocked = [];
  if (widthGate && widthGate.ok === false) blocked.push(`unsupported widths: ${widthGate.reason}`);
  if (ledgerIsolation && ledgerIsolation.ok === false) blocked.push(`production-ledger contamination: ${ledgerIsolation.reason}`);
  for (const f of inputFailures ?? []) blocked.push(`arm inputs not bound to the frozen snapshot: ${f}`);
  for (const f of parity?.failures ?? []) blocked.push(`per-AC parity failed: ${f}`);
  for (const f of identity?.mismatches ?? []) blocked.push(`identity mismatch: ${f}`);
  if (blocked.length > 0) return { verdict: "blocked", reasons: blocked, at: new Date().toISOString() };

  const gaps = [...identityGaps(identity?.recorded ?? null)];
  if (parity === null || parity === undefined) gaps.push("per-AC parity was never computed");
  else if (!(typeof parity.compared === "number" && parity.compared > 0)) gaps.push("per-AC parity compared zero criteria (⛔ an empty comparison is not a pass)");
  for (const arm of arms ?? []) {
    if (!(typeof arm?.criteria_count === "number" && arm.criteria_count > 0)) gaps.push(`arm N=${arm?.n}: criteria_count=${JSON.stringify(arm?.criteria_count)} — the arm did not complete`);
    if (typeof arm?.input_count === "number" && typeof arm?.criteria_count === "number" && arm.input_count !== arm.criteria_count) {
      gaps.push(`arm N=${arm.n}: evaluated ${arm.criteria_count} criteria of ${arm.input_count} frozen inputs — the arm did not complete`);
    }
  }
  if (gaps.length > 0) return { verdict: "not-evaluated", reasons: gaps, at: new Date().toISOString() };
  return { verdict: "adopted", reasons: [], at: new Date().toISOString() };
}

/** 从主检出根解析：`git rev-parse --git-common-dir` 的父目录（与 `repo-root.ts#mainCheckoutRoot`
 *  同一判据；⛔ 不靠 cwd，也 ⛔ 不取 `git worktree list` 的第一行）。 */
export function resolveMainCheckoutRoot(root) {
  try {
    const common = execFileSync("git", ["-C", path.resolve(root), "rev-parse", "--path-format=absolute", "--git-common-dir"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return common === "" ? null : path.dirname(common);
  } catch {
    return null;
  }
}

function readImplementationRevision(root) {
  try {
    const rev = execFileSync("git", ["-C", path.resolve(root), "rev-parse", "HEAD"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    return rev === "" ? null : rev;
  } catch {
    return null;
  }
}

function readConfigSources(root) {
  return CONTRACT_CONFIG_SOURCES.map((rel) => {
    try {
      return { path: rel, content: fs.readFileSync(path.join(path.resolve(root), rel), "utf8") };
    } catch {
      return { path: rel, content: null };
    }
  });
}

function writeEvidence(evidencePath, evidence) {
  fs.mkdirSync(path.dirname(evidencePath), { recursive: true });
  fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2) + "\n", "utf8");
  return evidencePath;
}

/** goal-driver 的**单一实现**入口（⛔ 不从 `root` 猜：`root` 可能是一个只有 goals/ 的夹具目录，
 *  它没有 `plugin/` 代码树；模块从**本脚本所在检出**加载，`root` 只作为 `scriptRoot/dataRoot` 传给
 *  被复用的函数）。 */
let driverModulePromise = null;
function driverModule() {
  if (driverModulePromise === null) {
    driverModulePromise = import(pathToFileURL(path.join(SCRIPT_REPO_ROOT, "plugin", "scripts", "goal-driver.ts")).href);
  }
  return driverModulePromise;
}

/** 跑一次**采纳契约实验**并写证据载体。
 *
 *  阶段顺序即契约 `resume` 的要求，每阶段先落一条实验台账记录再前进：
 *    ① 宽度闸（⛔ 先于任何 gate / 台账写入）→ ② 实验台账隔离闸（同样先于 gate）→
 *    ③ 冻结输入与身份 → ④ 跑两臂（`runGoalCriteriaParallelAb`，注入**冻结的** store 读数）→
 *    ⑤ 逐 AC 一致 + 输入复读 + 身份复读 → ⑥ 生产观测（没有就如实 not-evaluated）。
 *
 *  ⛔ 本函数不重跑时序判决：`runGoalCriteriaParallelAb` 的 `verdict` 原样留在 `timing` 字段供读者参考，
 *  采纳契约**不读它**。 */
export async function runAbContract({
  root = SCRIPT_REPO_ROOT,
  out = null,
  widths = [...SUPPORTED_WIDTHS],
  runId = null,
  now = () => new Date(),
  listGoalRecordsFn = null,
  gateCriterionFn = null,
  readHostLoad = null,
  sampleIntervalMs = null,
  identitySourcesFn = null,
  experimentLedgerPath = null,
  productionRoundLog = null,
  collectMainCheckoutRoot = resolveMainCheckoutRoot,
} = {}) {
  const resolvedRoot = path.resolve(root);
  const at = now().toISOString();
  const rid = runId ?? at.replace(/[:.]/g, "-");
  const evidencePath = path.resolve(out ?? path.join(resolvedRoot, CONTRACT_EVIDENCE_REL));
  const evidence = {
    schema: CONTRACT_SCHEMA,
    task: CONTRACT_TASK_ID,
    generatedAt: at,
    run_id: rid,
    root: resolvedRoot,
    widths: [...widths],
    method: {
      arms: "N=1 (serial baseline) and N=4 (ordered pool) over the SAME frozen criterion set; only widths 1 and 4 are accepted",
      inputs: "goal-store `list --no-evidence` snapshot; per criterion the original text (sha256 + length) and timeoutMs",
      outcomes: "per-AC verdict + cause from both arms, compared one-by-one",
      identity: "implementation revision (git HEAD), effective config identity (drivers.yml + .quay/config.yml), goal-store snapshot identity",
      ledger: "experiment records go to a namespace-tagged ledger under .quay/experiment/; the production gate ledger is never a legal destination",
      productionReading: "the first production goal-round record (goal-ring fact) after the adoption timestamp; absent ⇒ not-evaluated",
      timingVerdict: "not an adoption input here — AC-998's carrier owns the timing decision",
    },
    inputs: null,
    arms: [],
    parity: null,
    identity: null,
    ledger: null,
    adoption: null,
    adoption_complete: false,
    production_reading: { evaluated: false, reason: "not attempted: the contract run stopped before the production-observation stage" },
  };

  // ① 宽度闸 —— ⛔ 在任何 gate 执行、任何台账写入之前。
  const widthGate = resolveContractWidths(widths);
  if (!widthGate.ok) {
    evidence.adoption = { verdict: "blocked", reasons: [`unsupported widths: ${widthGate.reason}`], at: at };
    writeEvidence(evidencePath, evidence);
    return { evidence, path: evidencePath, blocked: true };
  }
  evidence.widths = widthGate.widths;

  // ② 台账隔离闸 —— 同样先于任何 gate 执行。⛔ 被拒时**不**创建台账（不回退到另一个落点：
  //    「实验记录写不进实验台账」必须是一个可见的阻断，⛔ 不是静默改道）。
  const experimentPath =
    experimentLedgerPath ?? path.join(resolvedRoot, EXPERIMENT_DIR_REL, `${EXPERIMENT_LEDGER_PREFIX}${rid}.jsonl`);
  const isolation = checkLedgerIsolation({ root: resolvedRoot, experimentPath });
  if (!isolation.ok) {
    evidence.ledger = {
      experiment: null,
      production_gate_ledger: { path: isolation.production_path },
      refused_destination: isolation.experiment_path,
    };
    evidence.adoption = { verdict: "blocked", reasons: [`production-ledger contamination: ${isolation.reason}`], at: at };
    writeEvidence(evidencePath, evidence);
    return { evidence, path: evidencePath, blocked: true };
  }
  const ledger = createExperimentLedger({ root: resolvedRoot, runId: rid, path: isolation.experiment_path, now });
  evidence.ledger = {
    experiment: { path: ledger.path, namespace: ledger.namespace, isolated: true, records: 0 },
    production_gate_ledger: { path: ledger.isolation.production_path },
    refused_destination: ledger.isolation.production_path,
  };
  ledger.append({ stage: "widths-accepted", widths: widthGate.widths });
  ledger.append({ stage: "ledger-isolated", experiment_path: ledger.path, namespace: ledger.namespace, production_path: ledger.isolation.production_path });

  // ③ 冻结输入与身份（先冻结，再跑）。
  const listRecords =
    listGoalRecordsFn ??
    (async (scriptRoot, dataRoot, opts) => {
      const mod = await driverModule();
      return mod.listGoalRecords(scriptRoot ?? resolvedRoot, dataRoot ?? resolvedRoot, opts ?? { noEvidence: true });
    });
  const frozen = await listRecords(resolvedRoot, resolvedRoot, { noEvidence: true });
  const frozenAcs = (frozen ?? []).filter((r) => String(r?.id ?? "").startsWith("AC-"));
  const snapshot = snapshotArmInputs(frozenAcs);
  const snapshotById = new Map(snapshot.criteria.map((r) => [r.id, r]));
  const identitySources = identitySourcesFn
    ? identitySourcesFn(resolvedRoot)
    : { implementationRevision: readImplementationRevision(resolvedRoot), configSources: readConfigSources(resolvedRoot) };
  const identityBefore = collectContractIdentity({ ...identitySources, goalRecords: frozen });
  const productionRoot = collectMainCheckoutRoot(resolvedRoot);
  const productionLedgerPath = productionRoot
    ? path.join(productionRoot, PRODUCTION_GATE_LEDGER_REL)
    : ledger.isolation.production_path;
  const productionLedgerBefore = readLedgerFingerprint(productionLedgerPath);
  evidence.inputs = {
    frozen_at: at,
    source: "goal-store list --no-evidence snapshot taken BEFORE the arms ran; the arms were fed exactly this snapshot",
    goal_store_snapshot: identityBefore.goal_store_snapshot,
    fingerprint: snapshot.fingerprint,
    count: snapshot.count,
    criteria: [],
  };
  ledger.append({ stage: "inputs-frozen", count: snapshot.count, fingerprint: snapshot.fingerprint, goal_store_snapshot: identityBefore.goal_store_snapshot });
  ledger.append({ stage: "identity-recorded", implementation_revision: identityBefore.implementation_revision, config_identity: identityBefore.config_identity });

  // ④ 跑两臂：注入**冻结的** store 读数 ⇒ 两臂在结构上不可能读到一个变过的 store。
  const gate = gateCriterionFn ?? (await driverModule()).gateCriterion;
  let gateCalls = 0;
  const instrumentedGate = async (scriptRoot, id, dataRoot, opts) => {
    gateCalls++;
    const r = await gate(scriptRoot, id, dataRoot, opts);
    ledger.append({ stage: "gate-evaluation", call: gateCalls, ac: id, verdict: r?.verdict ?? null, cause: r?.cause ?? null });
    return r;
  };
  const abMod = await driverModule();
  const carrierPath = path.join(path.dirname(ledger.path), "timing-carrier.json");
  fs.mkdirSync(path.dirname(carrierPath), { recursive: true });
  const { carrier } = await abMod.runGoalCriteriaParallelAb(resolvedRoot, {
    scriptRoot: resolvedRoot,
    dataRoot: resolvedRoot,
    carrierPath,
    widths: widthGate.widths,
    now,
    ...(readHostLoad ? { readHostLoad } : {}),
    ...(sampleIntervalMs ? { sampleIntervalMs } : {}),
    listGoalRecordsFn: async () => frozen,
    gateCriterionFn: instrumentedGate,
  });

  // ⑤ 逐 AC 一致 + 输入复读 + 身份复读。
  const usedIds = Array.isArray(carrier.criteria_set) ? carrier.criteria_set.map(String) : [];
  const inputFailures = [];
  const usedInputs = [];
  for (const id of usedIds) {
    const row = snapshotById.get(id);
    if (row === undefined) {
      inputFailures.push(`${id}: the arms evaluated a criterion that is NOT in the frozen store snapshot`);
      continue;
    }
    usedInputs.push(row);
  }
  const usedFingerprint = fingerprintJson(usedInputs);
  evidence.inputs.criteria = usedInputs;
  evidence.inputs.used_fingerprint = usedFingerprint;
  evidence.inputs.used_count = usedInputs.length;

  let fresh = null;
  try {
    fresh = await listRecords(resolvedRoot, resolvedRoot, { noEvidence: true });
  } catch (e) {
    inputFailures.push(`post-run store reading failed: ${e?.message ?? e} — the frozen inputs cannot be re-verified`);
  }
  if (fresh !== null) {
    const freshById = new Map((fresh ?? []).filter((r) => String(r?.id ?? "").startsWith("AC-")).map((r) => [String(r.id), r]));
    const usedAcs = usedIds.map((id) => freshById.get(id)).filter((r) => r !== undefined);
    for (const id of usedIds) if (!freshById.has(id)) inputFailures.push(`${id}: absent from the post-run store reading`);
    const recheck = verifyArmInputsSnapshot({ criteria: usedInputs }, usedAcs);
    inputFailures.push(...recheck.failures);
    const identityAfter = collectContractIdentity({
      ...(identitySourcesFn ? identitySourcesFn(resolvedRoot) : { implementationRevision: readImplementationRevision(resolvedRoot), configSources: readConfigSources(resolvedRoot) }),
      goalRecords: fresh,
    });
    evidence.identity = {
      recorded: identityAfter,
      before: identityBefore,
      arm_identities: [
        { n: 1, ...identityBefore },
        { n: 4, ...identityAfter },
      ],
      mismatches: identityMismatches(identityBefore, identityAfter),
      gaps: identityGaps(identityAfter),
    };
  } else {
    evidence.identity = {
      recorded: identityBefore,
      before: identityBefore,
      arm_identities: [{ n: 1, ...identityBefore }, { n: 4, ...identityBefore }],
      mismatches: [],
      gaps: identityGaps(identityBefore),
    };
  }

  const parity = compareArmParity(carrier.arms);
  evidence.parity = parity;
  evidence.arms = (carrier.arms ?? []).map((arm) => ({
    n: arm.n,
    criteria_count: arm.criteria_count,
    input_count: usedInputs.length,
    input_fingerprint: usedFingerprint,
    criteria_phase_ms: arm.criteria_phase_ms,
    timeout_count: arm.timeout_count,
    window_start: arm.window_start,
    window_end: arm.window_end,
    outcomes: (arm.criteria ?? []).map((c) => ({ id: c.id, verdict: c.verdict, cause: c.cause ?? null })),
  }));
  evidence.timing = { verdict: carrier.verdict ?? null, reason: carrier.reason ?? null, note: "AC-998 timing verdict — recorded for reading, NOT an input to this contract's adoption decision" };
  ledger.append({ stage: "parity-compared", compared: parity.compared, ok: parity.ok, failures: parity.failures });
  ledger.append({ stage: "inputs-rechecked", failures: inputFailures });

  // 台账隔离的后置读数（证据载体自己也记一份）。
  const productionLedgerAfter = readLedgerFingerprint(productionLedgerPath);
  evidence.ledger.production_gate_ledger = {
    ...productionLedgerAfter,
    before: productionLedgerBefore,
    prefix_unchanged:
      productionLedgerBefore.exists === false
        ? productionLedgerAfter.exists === false
        : productionLedgerAfter.exists === true && productionLedgerAfter.prefix_sha256 === productionLedgerBefore.prefix_sha256,
    size_delta: productionLedgerBefore.size === null || productionLedgerAfter.size === null ? null : productionLedgerAfter.size - productionLedgerBefore.size,
    note: "the experiment ran against its own root; the production round loop keeps appending concurrently (size_delta is NOT attributed to this experiment)",
  };
  evidence.ledger.experiment_gate_ledger = {
    path: path.join(resolvedRoot, PRODUCTION_GATE_LEDGER_REL),
    note: "gate events produced by the arms inside the experiment root — isolated from the production checkout's ledger by construction (different --root)",
    gate_calls: gateCalls,
  };
  evidence.ledger.experiment.records = ledger.records;

  evidence.adoption = decideContractAdoption({
    widthGate,
    ledgerIsolation: ledger.isolation,
    inputFailures,
    parity,
    identity: evidence.identity,
    arms: evidence.arms,
  });

  // ⑥ 生产观测：采纳之后的第一条生产 goal-round 读数。
  const roundLog = productionRoundLog ?? (productionRoot ? path.join(productionRoot, PRODUCTION_ROUND_LOG_REL) : null);
  evidence.production_reading =
    evidence.adoption.verdict === "adopted"
      ? roundLog === null
        ? { evaluated: false, reason: "no production checkout could be resolved (git --git-common-dir unreadable) ⇒ no production goal-round carrier to observe" }
        : readProductionGoalRound({ logPath: roundLog, afterIso: evidence.adoption.at })
      : {
          evaluated: false,
          reason: `adoption verdict is ${evidence.adoption.verdict}: no post-adoption production observation applies (⛔ a blocked/unevaluated experiment is not a pass)`,
        };
  evidence.adoption_complete = evidence.adoption.verdict === "adopted" && evidence.production_reading.evaluated === true;
  ledger.append({
    stage: "adoption-decided",
    verdict: evidence.adoption.verdict,
    reasons: evidence.adoption.reasons,
    production_reading_evaluated: evidence.production_reading.evaluated === true,
    adoption_complete: evidence.adoption_complete,
  });
  evidence.ledger.experiment.records = ledger.records;

  writeEvidence(evidencePath, evidence);
  return { evidence, path: evidencePath, blocked: evidence.adoption.verdict !== "adopted" };
}

/** 把「采纳之后的第一条生产 goal-round 读数」补进已有证据载体（AC6 的第二阶段）。
 *
 *  ⛔ 只有 `adoption.verdict === "adopted"` 时才去读生产轮；被阻塞/未评估的实验**永远不会**因为
 *  时间流逝而变成「通过了」。 */
export function recordProductionReading({ evidencePath, productionRoundLog, now = () => new Date() }) {
  const resolved = path.resolve(evidencePath);
  let evidence;
  try {
    evidence = JSON.parse(fs.readFileSync(resolved, "utf8"));
  } catch (e) {
    return { ok: false, path: resolved, reason: `evidence carrier unreadable: ${resolved}: ${e.message}` };
  }
  const adoption = evidence?.adoption ?? null;
  if (adoption === null || typeof adoption.at !== "string") {
    return { ok: false, path: resolved, reason: "evidence carries no adoption.at timestamp: no post-adoption window can be established" };
  }
  if (adoption.verdict !== "adopted") {
    evidence.production_reading = {
      evaluated: false,
      reason: `adoption verdict is ${String(adoption.verdict)}: no post-adoption production observation applies (⛔ a blocked/unevaluated experiment is not a pass)`,
    };
  } else if (typeof productionRoundLog !== "string" || productionRoundLog.trim() === "") {
    evidence.production_reading = { evaluated: false, reason: "no production goal-round carrier was named: the observation cannot be read" };
  } else {
    evidence.production_reading = readProductionGoalRound({ logPath: path.resolve(productionRoundLog), afterIso: adoption.at });
  }
  evidence.adoption_complete = adoption.verdict === "adopted" && evidence.production_reading.evaluated === true;
  evidence.production_reading_recorded_at = now().toISOString();
  writeEvidence(resolved, evidence);
  return { ok: true, path: resolved, evidence };
}

async function runAb({ root, out, widths }) {
  // 单一实现：直接复用 goal-driver 的受控对照（⛔ 不在这里复制一份判据集谓词）。
  const mod = await import(pathToFileURL(path.join(root, "plugin", "scripts", "goal-driver.ts")).href);
  const carrierPath = out ?? path.join(root, CARRIER_REL);
  fs.mkdirSync(path.dirname(carrierPath), { recursive: true });
  const { carrier, path: written } = await mod.runGoalCriteriaParallelAb(root, {
    scriptRoot: root,
    dataRoot: root,
    carrierPath,
    widths: widths ?? [...mod.CRITERIA_AB_DEFAULT_WIDTHS],
  });
  return { carrier, written };
}

async function main() {
  let args;
  try {
    args = parseAbArgv(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`goal-criteria-parallel-ab: ${e.message}\n${HELP}\n`);
    return 2;
  }
  if (args.help) {
    process.stdout.write(`${HELP}\n`);
    return 0;
  }
  const root = args.root ? path.resolve(args.root) : SCRIPT_REPO_ROOT;

  if (args.contractEvidence) {
    const evidencePath = path.resolve(args.evidence ?? path.join(root, CONTRACT_EVIDENCE_REL));
    try {
      const r = await runAbContract({
        root,
        out: evidencePath,
        widths: args.widths ?? [...SUPPORTED_WIDTHS],
        runId: args.runId,
        experimentLedgerPath: args.experimentLedger ? path.resolve(args.experimentLedger) : null,
        productionRoundLog: args.productionRoundLog ? path.resolve(args.productionRoundLog) : null,
      });
      process.stdout.write(
        JSON.stringify({
          ok: true,
          evidence: r.path,
          verdict: r.evidence.adoption.verdict,
          reasons: r.evidence.adoption.reasons,
          parity_compared: r.evidence.parity?.compared ?? 0,
          production_reading_evaluated: r.evidence.production_reading?.evaluated === true,
          adoption_complete: r.evidence.adoption_complete === true,
          ledger: r.evidence.ledger?.experiment ?? null,
        }) + "\n",
      );
      if (r.evidence.adoption.verdict !== "adopted") {
        process.stderr.write(`goal-criteria-parallel-ab: contract verdict=${r.evidence.adoption.verdict}\n`);
        for (const reason of r.evidence.adoption.reasons) process.stderr.write(`  ✗ ${reason}\n`);
      }
      return 0;
    } catch (e) {
      process.stderr.write(`goal-criteria-parallel-ab: contract run failed: ${e?.stack ?? e}\n`);
      return 1;
    }
  }

  if (args.recordProductionReading) {
    const evidencePath = path.resolve(args.evidence ?? path.join(root, CONTRACT_EVIDENCE_REL));
    const r = recordProductionReading({
      evidencePath,
      productionRoundLog: args.productionRoundLog ? path.resolve(args.productionRoundLog) : null,
    });
    if (!r.ok) {
      process.stderr.write(`goal-criteria-parallel-ab: ${r.reason}\n`);
      return 1;
    }
    process.stdout.write(
      JSON.stringify({
        ok: true,
        evidence: r.path,
        adoption: r.evidence.adoption?.verdict ?? null,
        production_reading: r.evidence.production_reading,
        adoption_complete: r.evidence.adoption_complete === true,
      }) + "\n",
    );
    return 0;
  }

  if (args.check) {
    const r = checkReferenceSameSource({ root, carrierPath: args.carrier ? path.resolve(args.carrier) : undefined });
    if (!r.ok) {
      process.stderr.write(`goal-criteria-parallel-ab: reference points are NOT the same source as the carrier\n`);
      for (const f of r.failures) process.stderr.write(`  ✗ ${f}\n`);
      return 1;
    }
    process.stdout.write(JSON.stringify({ ok: true, reading: r.expected }) + "\n");
    return 0;
  }

  try {
    const { carrier, written } = await runAb({ root, out: args.out ? path.resolve(args.out) : null, widths: args.widths });
    const arms = carrier.arms.map((a) => ({
      n: a.n,
      criteria_phase_ms: a.criteria_phase_ms,
      timeout_count: a.timeout_count,
      criteria_count: a.criteria_count,
    }));
    process.stdout.write(
      JSON.stringify({ ok: true, carrier: written, verdict: carrier.verdict, reason: carrier.reason, arms }) + "\n",
    );
    if (carrier.verdict !== "adopt") {
      process.stderr.write(`goal-criteria-parallel-ab: verdict=${carrier.verdict} — ${carrier.reason}\n`);
    }
    return 0;
  } catch (e) {
    process.stderr.write(`goal-criteria-parallel-ab: run failed: ${e?.stack ?? e}\n`);
    return 1;
  }
}

if (process.argv[1] !== undefined && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const code = await main();
  process.exitCode = code;
}
