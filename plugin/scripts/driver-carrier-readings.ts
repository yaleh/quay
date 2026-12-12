// plugin/scripts/driver-carrier-readings.ts — Layer 0 · 载体观测 + 状态路径（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件（gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines）：
// driver-runtime.ts 是一个 5000+ 行的 god module，而「一个 kind 的载体行数/末条 ts 是多少」「它的
// 状态文件都住哪」这一簇读数是**自包含**的：只依赖 kind registry 数据表 + fs + path + StringDecoder，
// 不依赖 resident loop / supervisor / anchor 生命周期中的任何一段。
//
// ⛔ 搬迁逐字（硬规则 5b：不是复制一份）；driver-runtime.ts 仍再导出本节全部名字，公开面不变。
// ⛔ 只读：本文件不写任何载体。

import { StringDecoder } from "node:string_decoder";
import fs from "node:fs";
import path from "node:path";
import { DRIVER_KINDS, type DriverKind } from "./driver-kinds.ts";

// ── Layer 0 · 载体观测（carrierStats，AC139-3 / AC138-3）──────────────────────────────────────────
// carrier_records = 全载体行数之和（wc -l 语义：数换行符）；last_record_ts = 全载体末条记录 ts 的
// 最大值（⛔ 只报计数无法区分「在长」与「停更」——载体停更与「一切正常」同形）。时间戳键按 kind 的
// tsKey 读（缺省 ts；quality 判词载体用 judgedAt——gap-meta-carrierstats：键不匹配会把停摆伪装成
// 未查）。quality 载体混两种键（心跳 ts + 判词 judgedAt），读两者较新者——见 gap-meta-round-log-rel。

/** 一个载体的存在性 + 行数分解（Plan 2：让「新旧载体名并存」在读数上可见，⛔ 靠读代码才知道）。 */
export interface CarrierFileStat {
  /** 载体 basename（相对 .quay/；registry 表里的名字）。 */
  name: string;
  /** 该名字在 .quay/ 下是否存在（fs.existsSync）。 */
  exists: boolean;
  /** 该载体自身的行数（wc -l 语义；不存在 ⇒ 0）。 */
  records: number;
  /** 存在但读失败时的错误信息。⛔ 缺失/可读 ⇒ 不出现（undefined），**不填 null 或空串**：
   *  「载体为空」与「载体读不出」必须是两个可区分形态（硬规则 3b；见 gap-meta-collectdriverreadings）。 */
  readError?: string;
}

/** 一个 kind 的载体观测结果。 */
export interface CarrierStats {
  records: number;
  lastTs: string | null;
  /** 首个【实际存在】的载体绝对路径；一个都不存在 ⇒ null。
   *  ⛔ 不报一个不存在的路径——路径与 records 必须同源同态（硬规则 3b：「读不到」不得与
   *  「正常读数」同形：有路径 + 有计数 + 有时间戳看起来一切正常，实际谁都没读到）。 */
  primaryPath: string | null;
  /** 【提供 `lastTs` 的那个】载体的绝对路径；`lastTs` 为 null ⇔ 本字段为 null（同态，硬规则 3b）。
   *
   *  ⛔ 与 `primaryPath` 是**两个不同的量**：`primaryPath` = carriers 里首个存在的（「谁在盘上」），
   *  本字段 = 末条 ts 最大的那个（「这个 ts 从哪来」）。真实工作区上两者会不同名——实测
   *  2026-09-13 生产 `/home/yale/work/quay` 的 `promotion`：`promotion-outcome.jsonl` 存在但末条 ts
   *  停在 20:01:48Z（2.5h 陈旧），`promotion-round.jsonl` 每 30s 一条、末条 22:33:30Z ⇒ 报出的
   *  `last_record_ts` 来自后者，而读 `carrier_path` 的人看的是前者。
   *  ⇒ 「ts 大 ⇒ ts 来自 primaryPath」是一条**只在上游注里成立**的推断，落到渲染面上就是
   *  「真读数被归因到没供数的载体」（硬规则 3b/4b：一条读数声称的来源不是它的来源）。
   *  见 gap-driver-status-carrier-path-source-label-mismatch。 */
  lastTsCarrier: string | null;
  /** 逐载体分解（哪个存在、哪个没有、各自多少行）。 */
  files: CarrierFileStat[];
  /** 存在但读不出的载体名（空数组 = 所有存在的载体都读完了）。
   *  ⛔ 空数组 ≠「没有载体」——后者看 primaryPath/files[].exists。
   *  这个字段存在的原因：`records` 是**已读行数之和**，一个读不出的载体对它的贡献是 0
   *  ⇒ 只报 records 时，「载体大到/坏到读不出」与「载体为空」输出同形（硬规则 3b）。 */
  unreadable: string[];
}

// ── 载体流式读取（gap-meta-collectdriverreadings）────────────────────────────────────────────────
// 旧实现用 `fs.readFileSync(file, "utf8")` 整文件读：文件超过 V8 最大字符串长度（64 位约 512MiB）
// 时抛 RangeError，被 per-file catch 静默折算成 `records: 0` —— 于是「读不出」与「空载体」同形，
// 活驱动的 round 载体一旦长到该阈值就报 0 条（实测 meta kind：running=true 而 carrierRecords=0）。
// 载体是 append-only jsonl，天生可流式读：按块扫描换行，内存只占一个块、没有文件大小上限。
const CARRIER_READ_CHUNK_BYTES = 1 << 20;
/** 单行最多累积的字符数：超过 ⇒ 放弃该行的 JSON 解析（仍计行数）。
 *  防一个畸形超长行把「流式」退化成「整行进内存」——这正是本条要消灭的失败模式。 */
const CARRIER_MAX_LINE_CHARS = 16 << 20;

/** 流式扫描一个载体：wc -l 语义的行数 + 所有 JSON 行里 `tsKeys` 的最大值。
 *  ⛔ 读失败不抛：行数取已读部分，并把错误**带出去**（调用方据此报 unreadable，⛔ 不当 0 条）。 */
function scanCarrierFile(file: string, tsKeys: string[]): { records: number; lastTs: string | null; readError: string | null } {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch (e) {
    return { records: 0, lastTs: null, readError: e instanceof Error ? e.message : String(e) };
  }
  const decoder = new StringDecoder("utf8");
  const buf = Buffer.allocUnsafe(CARRIER_READ_CHUNK_BYTES);
  let records = 0;
  let lastTs: string | null = null;
  let carry = ""; // 上一块尾部没有换行的部分
  let carryOverflow = false; // carry 已超上限 ⇒ 该行不解析，但仍计换行
  let readError: string | null = null;

  const absorbTs = (line: string): void => {
    if (!line.trim()) return;
    let j: any;
    try {
      j = JSON.parse(line);
    } catch {
      return; /* torn/partial tail — skip */
    }
    for (const k of tsKeys) {
      if (j && typeof j[k] === "string" && j[k] && (lastTs === null || j[k] > lastTs)) lastTs = j[k];
    }
  };
  // 严格 `>`（相等不更新）⇒ 并列时保留首个，与旧实现逐行扫描的取值规则逐字一致。
  const feed = (text: string): void => {
    let start = 0;
    for (;;) {
      const nl = text.indexOf("\n", start);
      if (nl === -1) break;
      records += 1;
      if (!carryOverflow) absorbTs(carry + text.slice(start, nl));
      carry = "";
      carryOverflow = false;
      start = nl + 1;
    }
    if (start < text.length && !carryOverflow) {
      const tail = text.slice(start);
      if (carry.length + tail.length > CARRIER_MAX_LINE_CHARS) {
        carryOverflow = true;
        carry = "";
      } else {
        carry += tail;
      }
    }
  };

  try {
    for (;;) {
      const n = fs.readSync(fd, buf, 0, buf.length, null);
      if (n === 0) break;
      feed(decoder.write(buf.subarray(0, n)));
    }
    feed(decoder.end());
    // 末行无尾换行：仍要读它的 ts（旧实现 split("\n") 后也会解析这一行）。
    if (!carryOverflow) absorbTs(carry);
  } catch (e) {
    readError = e instanceof Error ? e.message : String(e);
  } finally {
    try { fs.closeSync(fd); } catch { /* 读失败后 close 也可能失败——不覆盖真正的读错误 */ }
  }
  return { records, lastTs, readError };
}

/** 读一个 kind 的全部载体：行数之和 + 末条 ts 最大。读失败/缺失 ⇒ 该载体记 0 条且**带出错误**
 *  （⛔ 不抛：调用方要能继续汇总其余载体）。 */
export function carrierStats(root: string, kind: DriverKind): CarrierStats {
  const spec = DRIVER_KINDS[kind];
  const tsKey = spec.tsKey ?? "ts";
  // 时间戳键集合：quality 载体混两种键（心跳 ts + 判词 judgedAt——gap-meta-round-log-rel）。取两者较
  // 新者作 lastTs；⛔ 只读 tsKey 会把心跳（ts，每 30s 一条的 liveness 直接量）与停摆同形——判词 judgedAt
  // 是间歇量，池不触发就停更，靠它判活必假报 stall（硬规则 4b：liveness 用直接量，⛔ 不用间歇派生量）。
  const tsKeys = tsKey === "ts" ? ["ts"] : [tsKey, "ts"];
  let records = 0;
  let lastTs: string | null = null;
  // 主载体 = carriers 中【首个实际存在】的那个，⛔ 不是列表首个（registry 表把 outcome 排在 round 前，
  // 但这只对「两个名字都写」的 quay 开发检出成立；只用新名字的干净 workspace —— 如第三方项目
  // quay-fleet —— 只有 <kind>-round.jsonl ⇒ 取首个会报一个不存在的路径，而 records 汇总的是真文件
  // ⇒ 一个诊断字段谎报自己的来源。见 gap-driver-status-carrier-path-names-first-entry-not-the-existing-one；
  // 同一现象独立复现于 gap-cross-host-evidence-run-incomplete-and-step-order-makes-ac234-unsatisfiable:73-75）。
  let primaryPath: string | null = null;
  // 提供 lastTs 的那个载体（⛔ 与 primaryPath 分开跟踪——两者是「谁在盘上」与「ts 从哪来」两个量）。
  // 比较用严格 `>`（相等不更新）⇒ 并列时保留**首个**供数载体，与 lastTs 的取值规则逐字一致。
  let lastTsCarrier: string | null = null;
  const files: CarrierFileStat[] = [];
  const unreadable: string[] = [];
  for (const name of spec.carriers) {
    const file = path.join(root, ".quay", name);
    const exists = fs.existsSync(file);
    if (exists && primaryPath === null) primaryPath = file;
    if (!exists) {
      // 不存在 ≠ 读不出：前者是「这个工作区没有该载体」，后者是故障（硬规则 3b）。
      files.push({ name, exists, records: 0 });
      continue;
    }
    const r = scanCarrierFile(file, tsKeys);
    records += r.records;
    files.push(r.readError === null ? { name, exists, records: r.records } : { name, exists, records: r.records, readError: r.readError });
    if (r.readError !== null) unreadable.push(name);
    if (r.lastTs !== null && (lastTs === null || r.lastTs > lastTs)) {
      lastTs = r.lastTs;
      lastTsCarrier = file;
    }
  }
  return { records, lastTs, primaryPath, lastTsCarrier, files, unreadable };
}

/** 派生状态文件的绝对路径（supervisor 共享的一份路径规则，⛔ kind 差异由 registry 表承载）。 */
export function statePaths(root: string, kind: DriverKind) {
  const spec = DRIVER_KINDS[kind];
  const q = path.join(root, ".quay");
  return {
    driverPidFile: path.join(q, `${spec.prefix}.pid`),
    supervisorPidFile: path.join(q, `${spec.prefix}-supervisor.pid`),
    driverLog: path.join(q, `${spec.prefix}.log`),
    supervisorLog: path.join(q, `${spec.prefix}-supervisor.log`),
    livenessLog: path.join(q, `${spec.prefix}-liveness.log`),
    stopSentinel: path.join(q, `${spec.prefix}.stop`),
    inflightPidFile: path.join(q, `${spec.prefix}-inflight.pid`),
    controlFile: path.join(q, spec.controlFile),
    // 控制面宿主（AC-252）启动后写的**运行时回读面**：{kind, url, port, pid, at}。supervisor 日志里
    // 也有人读的一行，但日志是 append-only 文本、逐 kind 回读要解析；本文件是结构化字段（同 statePaths
    // 家族），供 AC2/AC6 逐 kind 回读「控制面真的起了、实际端口是多少」。
    controlPlaneFile: path.join(q, `${spec.prefix}-control-plane.json`),
  };
}

/** --pid-file 传给驱动的目标：promotion = 驱动 pid 文件（自写）；worker = in-flight pid 文件（append）。 */
export function pidArgFile(root: string, kind: DriverKind): string {
  const spec = DRIVER_KINDS[kind];
  const q = path.join(root, ".quay");
  return spec.pidSelf ? path.join(q, `${spec.prefix}.pid`) : path.join(q, `${spec.prefix}-inflight.pid`);
}

/** 组装驱动 argv（run_supervisor 的 args 映射：--cap → capFlag；--interval / --reconcile-interval 按
 *  registry 透传；--pid-file / --run-id 恒传）。纯函数，可单测。 */
export function driverArgvForKind(
  root: string,
  kind: DriverKind,
  opts: { cap?: string; interval?: string; reconcileInterval?: string; pidFile: string; runId: string },
): string[] {
  const spec = DRIVER_KINDS[kind];
  const args = ["--root", root];
  if (opts.cap) args.push(spec.capFlag, opts.cap);
  if (spec.hasInterval && opts.interval) args.push("--interval", opts.interval);
  if (spec.hasReconcile && opts.reconcileInterval) args.push("--reconcile-interval", opts.reconcileInterval);
  args.push("--pid-file", opts.pidFile, "--run-id", opts.runId);
  return args;
}
