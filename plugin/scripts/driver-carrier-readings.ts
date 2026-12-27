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
// 【进程在跑旧代码】读数的两个直接量都复用既有机制（DoD ②：⛔ 不新建并行机制）：
//   · `sourceWatch` / `watchedSourceFiles` —— AC-184 自刷新与 `supervisorStaleness` 用的同一份「被监视源码」
//     解析（含 `watched`/`mirror`/`unwatched` 三态与「源树」锚点），⛔ 不在这里再枚举一遍文件清单；
//   · `procStartTimeMs` —— `gap-supervisor-never-self-refreshes-no-detector` 用的同一份 `/proc` 启动时刻读法。
import { procStartTimeMs, sourceWatch, watchedSourceFiles, type SourceWatch } from "./driver-source-watch.ts";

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

// ── 轮记录分类 + 尾部窗口读取（逐字搬自 workspace-driver-reconciliation.ts）────────────────────
// 为什么搬到这里（⛔ 不是复制一份）：两处都要回答「这条轮记录是跑完还是失败/被杀」，而
// 「按位置判定失败标记」这条谓词的单一真相源必须只有一份（硬规则 5b）。上移到 Layer 0 载体读数
// 之后，依赖方向变成 reconciliation → carrier-readings（Leaf），⛔ 不会出现读物层反向 import 报表层。
// 搬迁逐字：workspace-driver-reconciliation.ts 仍 import 这些名字，公开面与判定行为逐字不变。

/** 一条轮记录 + 它的 ts（两处消费者都按 ts 排序/取最新）。 */
export interface ParsedRoundLine {
  rec: Record<string, unknown>;
  ts: string;
}

/** Failure markers this report recognises on a round record. Each is a shape the producing drivers
 *  actually write: generic `error` (promotion/worker/goal round records), `action:"error"` (worker),
 *  `stopped_mid_round` (quality/goal interruption), `ok:false` / non-zero `exit`, and a Fact with
 *  `state:"failed"` (a round that ran a check which FAILED did not fully succeed — the Fact state
 *  vocabulary is the driver's own, not a re-spelling of it).
 *
 *  ⛔ `watchdogs` is deliberately NOT a marker: a round record's `watchdogs` is a per-routine
 *  DESCRIPTIVE reading (`{routine, watchdogMs, bounded, source}`), present on every healthy round
 *  (measured 2026-12-10 on the live quay workspace: goal-round's 386/386 records carry it with
 *  `bounded:true`). Treating a non-empty array as a failure turned every goal round red — that is
 *  the "a normal field read as a verdict" failure mode (hard rule 2: judge by position/shape, not by
 *  a keyword being present).
 *
 *  Anything else that has a parseable `ts` is a round that ran. */
export function failureMarker(rec: Record<string, unknown>): string | null {
  const err = rec.error;
  if (err !== null && err !== undefined && (typeof err !== "string" || err.trim() !== "")) return "error";
  if (rec.action === "error") return "error";
  if (rec.stopped_mid_round === true || (rec.stopped_mid_round !== null && typeof rec.stopped_mid_round === "object")) return "stopped_mid_round";
  if (rec.ok === false) return "ok=false";
  if (typeof rec.exit === "number" && rec.exit !== 0) return `exit=${rec.exit}`;
  if (judgingFactStates(rec).includes("failed")) return "fact-failed";
  return null;
}

// ── 旁路 fact 名册（写方声明「本 fact 不参与任何判定」的读侧唯一正本，gap-meta-targethealthfact）────
//
// 缺陷现场（2026-12-15 生产 `.quay/goal-round.jsonl` 末条轮，ts 2026-12-15T10:15:03.847Z）：该轮
// **自己相位**的 fact 全部 `verified`（goal-ring / goal-sufficiency / goal-objective / goal-gaps /
// goal-next），而 goal-driver 在 `runGoalRound` 之外追加的那条**并列旁路读数** `goal-target-health` 是
// `not-evaluated`（cause=probe-failed，目标未配好时则 cause=no-target-configured）。读方把所有 Fact 的
// state 一视同仁 ⇒ 整轮读成 `not-evaluated` ⇒ `drivers.goal.consecutiveFailedRounds` 结构上只能单调
// 上升（实测 187 且 truncated），一个**健康**的 goal driver（164 轮每相位都验证过）与死掉的同形。
// 硬规则 4：一个结构上取不到另一个值的量，不是测量。
//
// 修法（⛔ 不新建并行机制，DoD ②）：给**已有的** fact-state 谓词加一个「旁路 ⇒ 不参与判定」的登记面，
// 两个消费者（failureMarker / roundTerminalOutcome）都改成读 `judgingFactStates`。
//  ⛔ 按 fact 的 `name` 判定（硬规则 2：⛔ 不读 reason 文本——写方的措辞会漂移，fact 名字是身份）。
//  ⛔ 名册只此一份：写方 `goal-driver.ts` 的 `TARGET_HEALTH_FACT_NAME` 必须在这里登记；改名不登记 ⇒
//  `plugin/test/meta-driver.test.mjs` 的 pin 断言直接红（⛔ 不让失配静默退回恒红读数）。
export const BYPASS_FACT_NAMES: ReadonlySet<string> = new Set([
  "goal-target-health", // goal-driver.ts · targetHealthFact（AC2：goalFlipDecision 的输入里没有它）
]);

/** 写方用 `value.action` 声明「本相位**不该跑**，没跑就是对的」的结构性取值（旁路名册的**取值维**）。
 *
 *  缺陷现场（2026-12-21T17:24:45Z 采集的 `drivers.quality`）：`.quay/quality-round.jsonl` 末轮的
 *  唯一一条 `not-evaluated` fact 是例程 `report-refresh` 的 `{state:"not-evaluated", value:{action:"not-due",
 *  outcome:"not-due"}}`（720m 间隔没到，reason 说 "not due: ran 161m ago … nothing ran"）。这是写方
 *  3b-正确的读数，但 `roundTerminalOutcome` 把它与「相位被停机截断、下游 deferred」一视同仁 ⇒ **每一轮**
 *  都读成 `not-evaluated` ⇒ `consecutiveFailedRounds` 结构上只能单调上升（实测 12），一个健康的
 *  quality driver 与死掉的同形（硬规则 4：一个结构上取不到另一个值的量，不是测量）。
 *
 *  ⛔ 按 `value.action`（写方的**枚举**词）判定，⛔ 不读 `reason` 文本（硬规则 2：措辞会漂移）。
 *  ⛔ 名册只登记**实测到**的取值（硬规则 12）：2026-12-22 在 `.quay/*round*.jsonl` 上枚举写方 action
 *  词表 —— `not-due` 69 次（全部来自 quality-round），`disabled` / `halted` 各 0 次 ⇒ 不凭想象扩表；
 *  它们真在生产轮记录里出现时，按同一份证据再登记（⛔ 不先建一条没人观测过的旁路）。
 *  ⛔ 只豁免 `state:"not-evaluated"` 的那条 fact：`state:"failed"` 的 fact 无论 action 是什么都仍然
 *  让整轮 red（routine 真的跑挂了必须判 failed，见 `hasDeferredJudgingFact`）。 */
export const BENIGN_NOT_EVALUATED_ACTIONS: ReadonlySet<string> = new Set([
  "not-due", // 例程排期：nothing ran **因为还不到时候**（report-refresh / coldstart-carrier 等的 ⑤ 早退）
]);

/** 一条轮记录上**参与判定**的 Fact 对象（driver 自己的 Fact 词表，⛔ 不重拼）。
 *  旁路 fact（`BYPASS_FACT_NAMES`）整条跳过：写方声明它不参与本轮任何判定，让它的 state 决定轮终态
 *  就等于让一条结构上恒为 `not-evaluated` 的读数决定轮终态（本文件上方名册的长注释是缺陷现场）。
 *  非对象条目不是 Fact ⇒ 跳过。⛔ 只在这一处做跳过判定：下面两个消费者都从这份产出派生
 *  （硬规则 5b：同一个谓词写两遍，第二个就会漏掉新登记的旁路面）。 */
function judgingFacts(rec: Record<string, unknown>): Record<string, unknown>[] {
  if (!Array.isArray(rec.facts)) return [];
  const out: Record<string, unknown>[] = [];
  for (const f of rec.facts) {
    if (f === null || typeof f !== "object") continue;
    const fact = f as Record<string, unknown>;
    if (typeof fact.name === "string" && BYPASS_FACT_NAMES.has(fact.name)) continue;
    out.push(fact);
  }
  return out;
}

/** 一条轮记录上每个**参与判定**的 Fact 的 `state`（缺 `state` 的条目不算「有状态」）。 */
function judgingFactStates(rec: Record<string, unknown>): string[] {
  const out: string[] = [];
  for (const fact of judgingFacts(rec)) {
    const s = fact.state;
    if (typeof s === "string") out.push(s);
  }
  return out;
}

/** 这条 fact 是否是写方声明的「本相位无需评估」**终态**：`state` 是 3b 的 `not-evaluated` **且**
 *  `value.action` 落在 `BENIGN_NOT_EVALUATED_ACTIONS` 里。⛔ 只对 `not-evaluated` 生效（见该常量注释）。 */
function isBenignNotEvaluated(fact: Record<string, unknown>): boolean {
  if (fact.state !== "not-evaluated") return false;
  const v = fact.value;
  if (v === null || typeof v !== "object" || Array.isArray(v)) return false;
  const action = (v as Record<string, unknown>).action;
  return typeof action === "string" && BENIGN_NOT_EVALUATED_ACTIONS.has(action);
}

/** 轮里是否至少有一个参与判定的 Fact **停在了判定之前**（3b 的 `not-evaluated`），排除写方已声明
 *  「本相位不该跑」的终态（`isBenignNotEvaluated`）。
 *  ⛔ 不与 `failureMarker` 共用一份「有没有 failed」的结果：失败优先于未评估，而旁路只豁免未评估这一支。 */
function hasDeferredJudgingFact(rec: Record<string, unknown>): boolean {
  return judgingFacts(rec).some((fact) => fact.state === "not-evaluated" && !isBenignNotEvaluated(fact));
}

function successStatus(rec: Record<string, unknown>): string {
  if (typeof rec.action === "string" && rec.action.trim() !== "") return rec.action;
  if (typeof rec.ok === "boolean") return `ok=${rec.ok}`;
  return "ok";
}

export function classifyRound(rec: Record<string, unknown>): { outcome: "success" | "failed"; status: string } {
  const marker = failureMarker(rec);
  return marker !== null ? { outcome: "failed", status: marker } : { outcome: "success", status: successStatus(rec) };
}

// 生产轮载体是 multi-MB 的 append-only JSONL（2026-12-10 实测活 quay 工作区：quality 35 MB /
// goal 8.6 MB / outer 8.5 MB）。窗口按块扩大、⛔ 从不整文件读入内存。
export const TAIL_WINDOW_BYTES = 64 * 1024;
export const TAIL_WINDOW_MAX_BYTES = 8 * 1024 * 1024;

export interface TailRead {
  state: "read" | "unreadable";
  reason?: string;
  /** Records in FILE ORDER (oldest→newest) that carry a parseable `ts`. */
  records: ParsedRoundLine[];
  /** True when the scanned window reached the start of the file. */
  complete: boolean;
}

/** Read the last `windowBytes` bytes of `file` into parsed round records. A partial first line (the
 *  window began mid-record) is dropped: it is the OLDEST line of the window, never the newest. */
export function readTailRecords(file: string, windowBytes: number): TailRead {
  let fd: number;
  try {
    fd = fs.openSync(file, "r");
  } catch (e) {
    return { state: "unreadable", reason: (e as Error).message, records: [], complete: false };
  }
  try {
    const size = fs.fstatSync(fd).size;
    if (size <= 0) return { state: "read", records: [], complete: true };
    const want = Math.min(windowBytes, size);
    const start = size - want;
    const buf = Buffer.alloc(want);
    let filled = 0;
    while (filled < want) {
      const n = fs.readSync(fd, buf, filled, want - filled, start + filled);
      if (n <= 0) break;
      filled += n;
    }
    let text = buf.subarray(0, filled).toString("utf8");
    if (start > 0) {
      const nl = text.indexOf("\n");
      text = nl === -1 ? "" : text.slice(nl + 1);
    }
    const records: ParsedRoundLine[] = [];
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let rec: unknown;
      try {
        rec = JSON.parse(line);
      } catch {
        continue; // torn/partial tail line (a live writer may be mid-append)
      }
      if (rec === null || typeof rec !== "object" || Array.isArray(rec)) continue;
      const ts = (rec as Record<string, unknown>).ts;
      if (typeof ts !== "string") continue; // ts-less lines are OTHER writers (e.g. pool-quality-judge)
      if (!Number.isFinite(Date.parse(ts))) continue;
      records.push({ rec: rec as Record<string, unknown>, ts });
    }
    return { state: "read", records, complete: start === 0 };
  } catch (e) {
    return { state: "unreadable", reason: (e as Error).message, records: [], complete: false };
  } finally {
    try { fs.closeSync(fd); } catch { /* ignore */ }
  }
}

// ── 轮的【终态】读数（gap-meta-lastroundoutcome）──────────────────────────────────────────────
// 缺陷现场（2026-12-15 生产 `.quay/meta-driver-round.jsonl`）：连续多轮是
// `fact.state:"failed"` + `reason:"routine timed out after 1800000ms (caller-side watchdog)"`，
// 而 `drivers` 读数只有 running/staleSecs/记录数——被看门狗放弃的轮【自己也会写一条记录】，
// 于是「轮跑完了」与「轮被杀」在这条读数上**结构上同形**（硬规则 3b/4b：代理量掩盖终态）。
// 修法：读每个 kind 的轮载体末条记录，按【已经存在的】failureMarker 谓词给出终态 + 连续失败轮数。
// ⛔ 不新建并行机制：分类谓词与尾部读取都复用上面那一份（DoD ②）。

/** 一轮的终态。五态各自**有真实生产者**（不是预留词）：
 *  · `verified`          —— 记录里没有任何失败标记，且每个**参与判定的** Fact 都跑到了判定：这一轮跑完了。
 *  · `not-evaluated`     —— 轮跑完了，但**至少一个参与判定的 Fact 的 `state` 是 `not-evaluated`**（该相位
 *                           没跑到判定：goal-ring 在相位边界被停机截断、下游相位全部 deferred；或例程未到期）。
 *                           这是写方 3b-正确的「未评估」，⛔ 不得被读方折叠进 `verified`（硬规则 3b）。
 *                           与 `null`（无载体/读不出/无轮记录）是**两个量**：那是「没读到」，这是「读到了，
 *                           内容就是未评估」。
 *                           ⚠️ 旁路 fact（`BYPASS_FACT_NAMES`）不在此列：它不参与任何判定，把它的 state 算进来
 *                           会让这一态恒真（gap-meta-targethealthfact）。
 *                           ⚠️ 写方已声明「本相位不该跑」的终态（`value.action:"not-due"`，见
 *                           `BENIGN_NOT_EVALUATED_ACTIONS`）也不在此列：那不是「没跑到判定」，是「轮到了但
 *                           排期说无到期项」，算进来会让 quality 轮**每一轮**都恒为未评估
 *                           （gap-meta-roundterminaloutcome-2）。
 *  · `failed`            —— 跑完了，但它跑的一项检查失败（参与判定的 Fact `state:"failed"`）。
 *  · `aborted`           —— 轮**自身**异常结束、没跑完（记录级 `error` / `action:"error"` /
 *                           `ok:false` / `exit≠0`）。实测生产者：quality 的 `ok:false`(245) /
 *                           `exit≠0`(223) / `error`(2)，worker 的 `exit≠0`(2)。
 *  · `stopped-mid-round` —— 被停机信号打断（`stopped_mid_round` 标志，布尔或对象形态）；
 *                           与 `driver-runtime` 的 `STOPPED_MID_ROUND` 同一取词。 */
export type RoundOutcome = "verified" | "failed" | "aborted" | "stopped-mid-round" | "not-evaluated";

/** 把一条轮记录映射到终态。⛔ 映射的是 failureMarker 的**结构化**取值 + Fact 的 `state` 词表，
 *  ⛔ 不匹配 reason 文本（硬规则 2）。 */
export function roundTerminalOutcome(rec: Record<string, unknown>): RoundOutcome {
  const marker = failureMarker(rec);
  if (marker === "stopped_mid_round") return "stopped-mid-round";
  if (marker === "fact-failed") return "failed";
  if (marker !== null) return "aborted";
  // 没有失败标记 ⇒ 轮跑完了。但「跑完」≠「每个相位都验证过」：`not-evaluated` 的 Fact 是写方
  // 3b-正确的「这个相位没跑到判定」——把它折成 `verified` 就把那个状态销毁了（gap-meta-roundterminaloutcome）。
  // ⚠️ 只数**参与判定**的 Fact（`judgingFacts`）：旁路读数（如 goal-target-health）恒为
  // not-evaluated 时会把这行变成「整轮永远不是 verified」的恒红读数（gap-meta-targethealthfact）；
  // 写方声明 `action:"not-due"` 的例程 fact 同理（gap-meta-roundterminaloutcome-2）。
  if (hasDeferredJudgingFact(rec)) return "not-evaluated";
  return "verified";
}

/** 一个 kind 的轮终态读数。⛔ 五支各自独立取值，绝不互相冒充（硬规则 3b）：
 *  「没有轮载体」≠「载体读不出」≠「载体可读但没有轮记录」≠「轮跑完但某相位未评估」≠「最后一轮是 failed」。 */
export interface RoundTerminalReading {
  /** 最新一轮（跨该 kind 全部载体取 ts 最大者）的终态；null = 未评估（无载体/读不出/无轮记录）。 */
  lastRoundOutcome: RoundOutcome | null;
  /** 提供 `lastRoundOutcome` 的载体绝对路径；null ⇔ `lastRoundOutcome === null`（同态）。
   *  ⛔ 与 carrierStats 的 primaryPath 是两个量（registry 首个存在的 ≠ 供出末条轮记录的）。 */
  lastRoundOutcomeCarrier: string | null;
  /** 供出 `lastRoundOutcome` 的那个载体**末尾连续非 `verified` 的轮数**
   *  （即 failed/aborted/stopped-mid-round/**not-evaluated** 的连续段）。null = 未评估。 */
  consecutiveFailedRounds: number | null;
  /** true ⇒ 上面的数是**下界**：扫描窗口已到上限仍未遇到 `verified` 轮，更早的历史没读到。 */
  consecutiveFailedRoundsTruncated: boolean;
}

/** 尾部读取的**唯一**扩窗原语：从 `TAIL_WINDOW_BYTES` 起按块翻倍，直到 `done(read)` 说够了 /
 *  读到文件头 / 到 `TAIL_WINDOW_MAX_BYTES` 上限。⛔ 不整文件读。
 *
 *  为什么必须扩窗而不是定窗（gap-meta-tail-window-bytes，2026-12-16）：窗口起点若落在**一条记录
 *  内部**，`readTailRecords` 会丢掉那段不完整的第一行（正确：它是窗口里最老的一行）——但若
 *  `窗口 ≤ 单条记录长度`，被丢的就是**唯一**那条记录，于是「末轮记录很大」与「载体里没有轮记录」
 *  输出同形：`lastRoundOutcome` 结构上恒为 null。实测现场：goal kind 载体新鲜且 230 条
 *  （`staleSecs` 940）而 `lastRoundOutcome: null` —— 正是「goal driver 跑过并验证了」与
 *  「goal driver 死了」本应被区分的那一维。
 *
 *  ⛔ 不新建并行机制（DoD ②）：下面的 streak 计数与 `driverRoundTerminalReading` 共用这一份。 */
function readTailGrow(
  file: string,
  done: (r: TailRead) => boolean,
): { read: TailRead | null; capped: boolean } {
  let window = TAIL_WINDOW_BYTES;
  for (;;) {
    const r = readTailRecords(file, window);
    if (r.state !== "read") return { read: null, capped: false }; // 读不出 ⇒ 调用方各自报未评估
    if (done(r)) return { read: r, capped: false };
    if (r.complete) return { read: r, capped: false }; // 读到文件头：内容已完整
    if (window >= TAIL_WINDOW_MAX_BYTES) return { read: r, capped: true }; // 到上限 ⇒ 只是下界
    window = Math.min(window * 2, TAIL_WINDOW_MAX_BYTES);
  }
}

/** 一个载体末尾连续非 `verified` 的轮数。窗口从 64 KiB 起按块翻倍，遇到 verified 轮 / 读到文件头
 *  / 到上限即停 —— ⛔ 不整文件读；⛔ 不把「没读到验证轮」冒充成精确计数（`exact:false`）。 */
function trailingNonVerifiedRounds(file: string): { count: number; exact: boolean } | null {
  const g = readTailGrow(file, (r) => r.records.some((row) => roundTerminalOutcome(row.rec) === "verified"));
  if (g.read === null) return null; // 读不出 ⇒ 未评估（⛔ 不返回 0：0 是「最后一轮就跑完了」）
  let count = 0;
  for (let i = g.read.records.length - 1; i >= 0; i--) {
    if (roundTerminalOutcome(g.read.records[i].rec) === "verified") break;
    count += 1;
  }
  // `capped` ⇒ 窗口到上限仍未遇到 verified 轮：更早的历史没读到，该数是下界。
  return { count, exact: !g.capped };
}

/** 读一个 kind 的轮终态：最新一轮是「跑完 / 未评估 / 失败 / 自身异常 / 被停机打断」，以及连续失败轮数。
 *  ⛔ 只读，⛔ 不写任何载体。 */
export function driverRoundTerminalReading(root: string, kind: DriverKind): RoundTerminalReading {
  const spec = DRIVER_KINDS[kind];
  let outcome: RoundOutcome | null = null;
  let outcomeCarrier: string | null = null;
  let newestMs = -Infinity;
  for (const name of spec.carriers) {
    const file = path.join(root, ".quay", name);
    // ⚠️ 必须扩窗（readTailGrow），⛔ 不能一次固定 TAIL_WINDOW_BYTES：单条记录可以比窗口还大，
    // 那时定窗读到的第一条“行”是窗口里最老的那段的残片并被丢弃 ⇒ 载体可读、有记录，而末条
    // 轮记录**结构上永远读不到**（gap-meta-tail-window-bytes 的缺陷现场）。
    // 停止条件：窗口里已经出现一条完整的、带 ts 的轮记录 ⇒ 尾部最新的那条一定在窗口里
    // （窗口丢的只可能是最老的行，最新的一行必定完整）。
    const g = readTailGrow(file, (r) => r.records.length > 0);
    if (g.read === null) continue; // 缺失/读不出：该载体不提供末条轮记录（⛔ 不当成「没有轮」）
    for (const row of g.read.records) {
      const ms = Date.parse(row.ts);
      if (!Number.isFinite(ms)) continue;
      if (ms > newestMs) {
        newestMs = ms;
        outcome = roundTerminalOutcome(row.rec);
        outcomeCarrier = file;
      }
    }
  }
  if (outcome === null || outcomeCarrier === null) {
    // 载体全缺失 / 全读不出 / 可读但没有任何带 ts 的轮记录 ⇒ 未评估（⛔ 不与 verified 同形）。
    return { lastRoundOutcome: null, lastRoundOutcomeCarrier: null, consecutiveFailedRounds: null, consecutiveFailedRoundsTruncated: false };
  }
  const streak = trailingNonVerifiedRounds(outcomeCarrier);
  return {
    lastRoundOutcome: outcome,
    lastRoundOutcomeCarrier: outcomeCarrier,
    consecutiveFailedRounds: streak === null ? null : streak.count,
    consecutiveFailedRoundsTruncated: streak === null ? false : !streak.exact,
  };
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

// ── 【进程在跑旧代码】读数（gap-meta-scriptstale）────────────────────────────────────────────────
// 缺陷（2026-12-27 生产）：常驻 driver 只在**启动那一刻**把代码读进内存，脚本之后落地不会改变已经在跑
// 的那个进程；而 `drivers` 读数只有 `running` / `staleSecs`（载体新鲜度）——「活着」与「活着但在跑旧
// 代码」在这两维上**结构同形**（硬规则 3b/4b：载体在长 ≠ 跑的是新代码；代理量掩盖「加载了什么」）。
// 实测代价：meta 连续 6 轮的轮产出（divergence / 提案 / 决策）全部被那个进程里的旧看门狗杀掉丢弃，
// 而每一轮在读数上都是「driver 在跑、载体新鲜」。
//
// 同族先例（⛔ 不新建并行机制，DoD ②）：
//   · `supervisorStaleness`（gap-supervisor-never-self-refreshes-no-detector）——**宿主**进程启动时刻 vs
//     被监视源码 mtime。它回答的是「承载进程陈旧吗」，且只对**一个** pid 求值；
//   · AC-184 sourceCheck / anchor 的 `bundleStale` —— 已有的**动作面**（源码推进 ⇒ 重启 child / anchor）。
// 本条补的是**逐 kind** 的那一维：`aliveness()` 给出的「承载该 kind 常驻循环的那个进程」是否早于盘上
// 它自己会加载的源码 —— 直接量就两个（`/proc/<pid>/stat` 启动时刻、被监视文件 mtime 的 max），
// ⛔ 不问进程「你加载了哪一版」（没有这样的自述）、⛔ 不用日志/心跳（它们由被测进程自己写，硬规则 4b）。
//
// ⛔ 与 `supervisorStale` 的分工（两个量，⛔ 不要合并）：收敛形态（anchor 承载）下二者 pid 相同、取值
// 相同，那条读数是「宿主」语义；旧形态下 `supervisorStale` 读 supervisor、本条读 driver child（child 有
// AC-184 自刷新 ⇒ 通常 fresh，而 supervisor 常 stale）。把本条并进那条会让旧形态下的 driver 那一半消失。

/** 一个 kind 的【进程在跑旧代码】读数。三态各自独立取值（硬规则 3b）：
 *  · `stale`          —— 承载进程的启动时刻**早于**它自己模块图里最新的源码 mtime：那份改动必然不在它
 *                        内存里（进程只可能在启动时读了当时盘上的文件）。
 *  · `fresh`          —— 读到了两个直接量，且源码不晚于启动时刻。
 *  · `not-evaluated`  —— 判不出：没有承载进程 / 读不到启动时刻 / `unwatched`（盘上没有源可推进：装好的
 *                        产物）。⛔ 与 `fresh` 同形（「没有输入」不得冒充「合格」）。 */
export interface ScriptStaleReading {
  state: "fresh" | "stale" | "not-evaluated";
  /** 判定的布尔面（AC 的字段名）：`stale`⇒true、`fresh`⇒false、`not-evaluated`⇒null。
   *  ⛔ null ≠ false —— 「判不出」与「不陈旧」是两个结论。 */
  scriptStale: boolean | null;
  /** 被判定进程的 pid（收敛形态 = anchor，旧形态 = driver child）；无承载进程 ⇒ null。 */
  pid: number | null;
  /** 该进程的启动时刻（epoch ms，`/proc` 直接量）；读不到 ⇒ null。 */
  processStartedAt: number | null;
  /** 判定所依据的被监视脚本**绝对路径**（模块图里 mtime 最大的那个）——「陈旧」必须可追到具体文件，
   *  否则读者只能相信一个布尔（硬规则 3：枚举，不布尔）。一个都 stat 不到 ⇒ null。 */
  scriptPath: string | null;
  /** 被监视源码最新 mtime（epoch ms；unwatched ⇒ 0，由 `sourceWatch` 的取值区分含义）。 */
  scriptMtimeMs: number;
  /** 被监视源码的解析态（`watched` / `mirror` / `unwatched`），与 `supervisorStaleness` 的同一个量。
   *  ⛔ 独立取值：`not-evaluated` 的三种成因里，只有 `unwatched` 是「这台机器上没有源可比」——
   *  那是**安装形态**的正常态，不是故障。 */
  sourceWatch: SourceWatch["state"];
  /** 实际被求值的目录（`sourceWatch` 选中的那个：本内核目录，或它的源树）。 */
  sourceWatchDir: string;
  /** `not-evaluated` 的具名成因：`no-driver-process` / `process-start-unreadable` / `no-watched-source`。
   *  `fresh`/`stale` ⇒ null（⛔ 不填一个「成功原因」——那会让两种世界共用一种输出）。 */
  reason: string | null;
}

/** 模块图里 mtime 最大的那个被监视脚本的绝对路径；一个都 stat 不到 ⇒ null。 */
function newestWatchedScript(kind: DriverKind, dir: string): string | null {
  let best: string | null = null;
  let bestMs = -Infinity;
  for (const rel of watchedSourceFiles(kind, dir)) {
    const abs = path.join(dir, rel);
    try {
      const st = fs.statSync(abs);
      if (st.mtimeMs > bestMs) {
        bestMs = st.mtimeMs;
        best = abs;
      }
    } catch { /* 缺失/读不出 ⇒ 不进候选（⛔ 不报一个不存在的路径，同 CarrierStats.primaryPath 的纪律） */ }
  }
  return best;
}

/** 判定「承载该 kind 常驻循环的进程」是否在跑比盘上源码更旧的一份代码。⛔ 只读：不写任何载体、不重启。 */
export function driverScriptStaleness(root: string, kind: DriverKind, pid: number | null): ScriptStaleReading {
  const watch = sourceWatch(root, kind);
  const base = {
    pid,
    scriptPath: newestWatchedScript(kind, watch.dir),
    scriptMtimeMs: watch.mtimeMs,
    sourceWatch: watch.state,
    sourceWatchDir: watch.dir,
  };
  // 没有承载进程 ⇒ 判不出（不是「陈旧」，也不是「新鲜」）；`unwatched`（装好的产物，盘上没有源）同理。
  if (pid === null) {
    return { state: "not-evaluated", scriptStale: null, processStartedAt: null, reason: "no-driver-process", ...base };
  }
  // 死 pid / 读不到 /proc ⇒ procStartTimeMs 返回 null ⇒ not-evaluated（⛔ 不填 0 冒充「很久以前启动」，
  // 那会让死进程恒报 stale —— 一个结构上恒假的读数）。
  const processStartedAt = procStartTimeMs(pid);
  if (processStartedAt === null) {
    return { state: "not-evaluated", scriptStale: null, processStartedAt: null, reason: "process-start-unreadable", ...base };
  }
  if (watch.state === "unwatched") {
    return { state: "not-evaluated", scriptStale: null, processStartedAt, reason: "no-watched-source", ...base };
  }
  // 严格 `>`：mtime 与启动时刻相等（同一次操作内落盘）⇒ 不判陈旧（宁可漏报一次，⛔ 不用 >= 制造重启风暴）。
  const stale = watch.mtimeMs > processStartedAt;
  return { state: stale ? "stale" : "fresh", scriptStale: stale, processStartedAt, reason: null, ...base };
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
