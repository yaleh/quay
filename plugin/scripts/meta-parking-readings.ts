// meta-parking-readings.ts — meta 读数的【停放臂】（两个「已停放但可能该解停」的人群）。
//
// 从 plugin/scripts/meta-driver.ts 逐字切出（tasks/gap-routine-architecture-analysis-god-module-meta-driver-6071-lines，
// finding god-module-meta-driver-6071-lines / verdict CONFIRMED）。这一簇的依赖闭包是**外部模块**
// （needs-human-parking-recheck / fs-path / fs / path），文件内一个外部符号都不引用 ⇒ 整体搬出
// 不闭合任何 SCC。⛔ 它不重写探测器：路径、扫描回退、四态键表全部沿用既有实现（硬规则 5b）。
//
// ⛔ 公开面不变：meta-driver.ts 原样再导出这里的每一个名字。

import fs from "node:fs";
import path from "node:path";
import { realpathOrResolve } from "./fs-path.ts";
// The ONE "finite number, else null" narrowing (kernel leaf, finding `number-narrower-fifteen-sites`).
// `numOrNull` is only the local reading name.
import { finiteNumberOrNull as numOrNull } from "../../packages/quay/src/kernel/finite-number.ts";
import {
  PARKING_READING_REL,
  scanParkingBoard,
  type ParkedUnparkEntry,
  type ParkedUnparkState,
  type ParkingRecheck,
  type ParkingState,
  type TerminalMarker,
} from "./needs-human-parking-recheck.ts";

// ── 停放读数（gap-meta-scanparkingboard）─────────────────────────────────────────────────────────
// 问题：promotion-driver 每轮把 `scanParkingBoard` 的结果落进 `.quay/needs-human-parking-recheck.json`，
// 而 collectReadings 从不读它 ⇒ 两臂都只有生产者、没有消费者。后果不是「少一个数字」：body-PARKED
// 的任务被派发池排除（`isParked`）、永不翻 done，而 judgeDeps 把任何非 done 非 superseded 的依赖都算
// 活跃阻塞 ⇒ 它后面的 todo 被无限期饿死（GOAL-914：gap-goal-driver-filing-ledger 的宣告式检查
// 已经打印 `landed`，而 gap-goal-filing-chain-audit 仍每轮 pending）。
// 修法 = **接消费者**：读同一个载体、用同一个探测器做回退，⛔ 不新建并行机制（DoD 第 2 条）。
// 本层只读数：删 PARKED 标记 / 翻 done / 重入队都仍是人（manager）的动作。

/** 两臂共用的读数骨架。三态纪律：`evaluated:true` ⇒ `counts` 是四态计数；`evaluated:false` ⇒
 *  `reason` 非空且 `counts` 为 **null**。⛔ 不填 0 —— 0 是「查过、一个都没有」这个**判定**，与
 *  「没查成」不同形（硬规则 3b/6；生产方在未评估时落的是全 0，本层必须把它翻成 null 才不会
 *  在消费端把「没查成」读成「全部仍阻塞/全部已解停」）。 */
export interface ParkingArmBase {
  evaluated: boolean;
  reason: string | null;
  /** 本轮读数从哪来：`carrier` = 生产载体（promotion-driver 每轮落盘）；`live-scan` = 载体不可用时
   *  现跑同一个 `scanParkingBoard`；`null` = 两路都没成（未评估）。⛔ 三者不合并成一个 token。 */
  source: "carrier" | "live-scan" | null;
  /** 载体没被采用的原因（`source:"live-scan"` 时说明为什么回退；`source:"carrier"` 时为 null）。 */
  carrierProblem: string | null;
  /** 读数的采集时刻与其年龄（ms）。读不出日期 ⇒ 两个字段都 null（⛔ 不填 0 冒充「刚刚」）。 */
  at: string | null;
  ageMs: number | null;
}

/** body-PARKED 人群（ARM 2）。`entries` 是探测器**报出来**的那些（宣告式 unpark 检查已通过而任务
 *  仍 PARKED）——也就是唯一需要人处置的清单；其余任务在 `counts` 里按四态分桶。 */
export interface ParkedUnparkArm extends ParkingArmBase {
  counts: Record<ParkedUnparkState, number> | null;
  parkedTotal: number | null;
  reportedPassed: number | null;
  entries: ParkedUnparkEntry[] | null;
  /** PARKED 标记残留在 **terminal** 任务（`done`/`superseded`）上的人群。生产方把它**计入
   *  `parked_total`** 但⛔ 不给判定（没有人能再解停一个永远不会被派发的任务，见
   *  `needs-human-parking-recheck.ts` 的 ARM 2 头注释）。本层必须原样带出这一维：
   *  ① 丢掉它 ⇒ `parkedTotal` 与四态计数之和对不上账（本任务缺陷：parkedTotal=9、四态和=2、
   *     7 条残留不可见）；② `counts["not-evaluated"]===0` 于是读作「9 条全判过了」，而实际有 7 条
   *     从未被判定。`evaluated:false` 时该字段为 **null**（⛔ 不填 `[]`：空数组与「没有残留」同形，
   *     硬规则 3b）。 */
  terminalMarkers: TerminalMarker[] | null;
}

/** needs-human 人群（ARM 1，同一个载体的另一半）。两臂一起消费：只接一臂就是把「读数没人读」这个
 *  缺陷的兄弟实例留在原地（硬规则 5b）。 */
export interface NeedsHumanParkingArm extends ParkingArmBase {
  counts: Record<ParkingState, number> | null;
  needsHumanTotal: number | null;
  reportedStale: number | null;
  stale: ParkingRecheck[] | null;
}

export interface ParkingRoundReading {
  parked: ParkedUnparkArm;
  needsHuman: NeedsHumanParkingArm;
}

const PARKED_COUNT_KEYS = ["unpark-passed", "unpark-still-blocked", "no-unpark-check", "not-evaluated"] as const;
const NEEDS_HUMAN_COUNT_KEYS = ["parking-reason-stale", "still-blocked", "no-registered-judge", "not-evaluated"] as const;
const PARKED_STATES: readonly ParkedUnparkState[] = PARKED_COUNT_KEYS;
const NEEDS_HUMAN_STATES: readonly ParkingState[] = NEEDS_HUMAN_COUNT_KEYS;

/** 四态计数。缺键或非数值 ⇒ **null**（整臂未评估），⛔ 不逐键补 0：补出来的 0 会让
 *  「四态里少了一态」伪装成「那一态是零条」（硬规则 6：缺值 = 未查，不是为假）。 */
function readFourStateCounts<K extends string>(raw: unknown, keys: readonly K[]): Record<K, number> | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const src = raw as Record<string, unknown>;
  const out = {} as Record<K, number>;
  for (const k of keys) {
    const v = src[k];
    if (typeof v !== "number" || !Number.isFinite(v)) return null;
    out[k] = v;
  }
  return out;
}

/** 取值域必须落在枚举里——读到不认识的 state 说明载体不是本层理解的形状，整臂判未评估
 *  （⛔ 不把未知态归到 `not-evaluated`：那是给「跑过但读不出结果」用的，与「载体读不懂」不同源）。 */
function readEnumState<T extends string>(raw: unknown, allowed: readonly T[]): T | null {
  return typeof raw === "string" && (allowed as readonly string[]).includes(raw) ? (raw as T) : null;
}

const strOrNull = (v: unknown): string | null => (typeof v === "string" ? v : null);
// `numOrNull` IMPORTED from the kernel leaf (finding `number-narrower-fifteen-sites`).

/** 载体里一条 body-PARKED 条目 → 本层形状。缺 `id` 或缺可识别的 `state` ⇒ null（该臂整臂不可信）。 */
function readParkedEntry(raw: unknown): ParkedUnparkEntry | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const state = readEnumState(r.state, PARKED_STATES);
  if (id === "" || state === null) return null;
  return {
    id,
    status: strOrNull(r.status),
    state,
    command: strOrNull(r.command),
    expectedOutput: strOrNull(r.expectedOutput),
    exitCode: numOrNull(r.exitCode),
    output: strOrNull(r.output),
    note: strOrNull(r.note),
  };
}

/** 载体里一条 terminal marker（PARKED 残留在 done/superseded 任务上）→ 本层形状。缺 `id` 或缺
 *  非空 `status` ⇒ null（该臂整臂不可信：一条点不出名字的残留与「没有残留」同形，硬规则 3b）。 */
function readTerminalMarker(raw: unknown): TerminalMarker | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const status = typeof r.status === "string" ? r.status.trim() : "";
  if (id === "" || status === "") return null;
  return { id, status };
}

/** 载体里一条 needs-human 条目 → 本层形状。`currentHits` 逐条保留（判定要能被人复查，⛔ 只留计数）。 */
function readNeedsHumanEntry(raw: unknown): ParkingRecheck | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  const id = typeof r.id === "string" ? r.id.trim() : "";
  const state = readEnumState(r.state, NEEDS_HUMAN_STATES);
  if (id === "" || state === null) return null;
  const hits = Array.isArray(r.currentHits) ? r.currentHits.filter((h): h is string => typeof h === "string") : [];
  return { id, state, judge: strOrNull(r.judge), recordedReason: strOrNull(r.recordedReason), currentHits: hits, note: strOrNull(r.note) };
}

/** `at` → 时刻与年龄。读不出 ⇒ 两者都 null。 */
function readArmTime(at: unknown, nowMs: number): { at: string | null; ageMs: number | null } {
  const s = typeof at === "string" ? at : null;
  const parsed = s === null ? NaN : Date.parse(s);
  // 未来时刻（时钟回拨/手改载体）⇒ ageMs 取 0 而不是负数——负数会读成「比现在更新」。
  return { at: s, ageMs: Number.isFinite(parsed) ? Math.max(0, nowMs - parsed) : null };
}

/** 同一工作区？两次 realpath 都成功才比 realpath（worktree 常经 symlink），否则退回 path.resolve。
 *  载体描述的是**另一个**工作区时不能采用：那是「读数在，但不是这一轮的这块板」（硬规则 5）。 */
function sameWorkspace(carrierRoot: string, root: string): boolean {
  return realpathOrResolve(carrierRoot) === realpathOrResolve(root);
}

function unevaluatedArm(reason: string, carrierProblem: string | null): ParkingArmBase {
  return { evaluated: false, reason, source: null, carrierProblem, at: null, ageMs: null };
}

/** 生产载体 → 两臂。`ok:false` 时 `problem` 指名是哪一环读不懂（⛔ 不返回「空读数」——空读数与
 *  「一条都没有」同形，硬规则 3b）。载体的 `evaluated:false` **是**一个有效读数（生产方自己没评估成），
 *  照样消费，只是把它的全 0 计数翻成 null 并带上它自己的 reason。 */
function parkingFromCarrier(root: string, nowMs: number):
  | { ok: true; reading: ParkingRoundReading }
  | { ok: false; problem: string } {
  let raw: unknown;
  try {
    raw = JSON.parse(fs.readFileSync(path.join(root, PARKING_READING_REL), "utf8"));
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code;
    return {
      ok: false,
      problem: code === "ENOENT"
        ? `no carrier at ${PARKING_READING_REL}`
        : `carrier unreadable (${(e as Error).message})`,
    };
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, problem: "carrier is not a JSON object" };
  const o = raw as Record<string, unknown>;
  const carrierRoot = typeof o.root === "string" ? o.root : "";
  if (carrierRoot === "") return { ok: false, problem: "carrier carries no root" };
  if (!sameWorkspace(carrierRoot, root)) return { ok: false, problem: `carrier describes a different workspace (${carrierRoot})` };

  // ── ARM 2（parked）：本任务的判据点名的就是它 ──
  const p = o.parked;
  if (!p || typeof p !== "object" || Array.isArray(p)) return { ok: false, problem: "carrier has no parked arm" };
  const pw = p as Record<string, unknown>;
  if (typeof pw.evaluated !== "boolean") return { ok: false, problem: "carrier parked arm has no boolean evaluated" };
  const time = readArmTime(pw.at, nowMs);
  let parked: ParkedUnparkArm;
  if (pw.evaluated === true) {
    const counts = readFourStateCounts(pw.counts, PARKED_COUNT_KEYS);
    if (counts === null) return { ok: false, problem: "carrier parked arm lacks the four-state counts" };
    if (!Array.isArray(pw.entries) || !Array.isArray(pw.tasks)) return { ok: false, problem: "carrier parked arm lacks entries/tasks arrays" };
    // ⛔ 残留人群**不是可选维**：生产方的 `parked_total = 四态分区 + terminal_markers`，所以一个
    // 不点名残留的载体**无法对账**。缺这一维 ⇒ 整臂「读不懂」，⛔ 不默认成 `[]`——那会把「载体
    // 没带这一维」伪装成「没有残留」（硬规则 3b/6；正是本任务要消灭的缺陷形态）。
    if (!Array.isArray(pw.terminal_markers)) return { ok: false, problem: "carrier parked arm lacks the terminal_markers population" };
    const entries: ParkedUnparkEntry[] = [];
    for (const e of pw.entries) { const one = readParkedEntry(e); if (one === null) return { ok: false, problem: "carrier parked arm has an unreadable entry" }; entries.push(one); }
    for (const e of pw.tasks) { if (readParkedEntry(e) === null) return { ok: false, problem: "carrier parked arm has an unreadable task entry" }; }
    const terminalMarkers: TerminalMarker[] = [];
    for (const e of pw.terminal_markers) {
      const one = readTerminalMarker(e);
      if (one === null) return { ok: false, problem: "carrier parked arm has an unreadable terminal marker" };
      terminalMarkers.push(one);
    }
    // 计数必须与上报清单自洽：`reported_passed` 与 entries 长度不一致 ⇒ 载体不是这一版写出来的。
    const reported = numOrNull(pw.reported_passed);
    if (reported !== null && reported !== entries.length) {
      return { ok: false, problem: `carrier parked arm is self-inconsistent (reported_passed=${reported} but entries=${entries.length})` };
    }
    // 对账（本任务的判据）：`parked_total` 必须 = 四态计数之和 + 残留条数。二者不等 ⇒ 载体自相矛盾
    // （有人把残留从总数里抹掉，或把未判定折进四态），整臂不可信；⛔ 不让一个对不上账的读数冒充合格。
    const parkedTotal = numOrNull(pw.parked_total);
    if (parkedTotal === null) return { ok: false, problem: "carrier parked arm lacks a numeric parked_total" };
    const judged = Object.values(counts).reduce((a, b) => a + b, 0);
    if (parkedTotal !== judged + terminalMarkers.length) {
      return {
        ok: false,
        problem:
          `carrier parked arm is not reconcilable (parked_total=${parkedTotal} but four-state counts sum to ${judged}` +
          ` + ${terminalMarkers.length} terminal marker(s))`,
      };
    }
    parked = {
      evaluated: true, reason: null, source: "carrier", carrierProblem: null, ...time,
      counts, parkedTotal, reportedPassed: reported, entries, terminalMarkers,
    };
  } else {
    parked = {
      evaluated: false, reason: strOrNull(pw.reason) ?? "carrier parked arm is not evaluated", source: "carrier", carrierProblem: null,
      ...time, counts: null, parkedTotal: null, reportedPassed: null, entries: null, terminalMarkers: null,
    };
  }

  // ── ARM 1（needs-human）：同一个载体的另一半，字段在顶层 ──
  if (typeof o.evaluated !== "boolean") return { ok: false, problem: "carrier has no boolean top-level evaluated (needs-human arm)" };
  const nhTime = readArmTime(o.at, nowMs);
  let needsHuman: NeedsHumanParkingArm;
  if (o.evaluated === true) {
    const counts = readFourStateCounts(o.counts, NEEDS_HUMAN_COUNT_KEYS);
    if (counts === null) return { ok: false, problem: "carrier needs-human arm lacks the four-state counts" };
    if (!Array.isArray(o.stale) || !Array.isArray(o.tasks)) return { ok: false, problem: "carrier needs-human arm lacks stale/tasks arrays" };
    const stale: ParkingRecheck[] = [];
    for (const e of o.stale) { const one = readNeedsHumanEntry(e); if (one === null) return { ok: false, problem: "carrier needs-human arm has an unreadable stale entry" }; stale.push(one); }
    for (const e of o.tasks) { if (readNeedsHumanEntry(e) === null) return { ok: false, problem: "carrier needs-human arm has an unreadable task entry" }; }
    const reported = numOrNull(o.reported_stale);
    if (reported !== null && reported !== stale.length) {
      return { ok: false, problem: `carrier needs-human arm is self-inconsistent (reported_stale=${reported} but stale=${stale.length})` };
    }
    needsHuman = {
      evaluated: true, reason: null, source: "carrier", carrierProblem: null, ...nhTime,
      counts, needsHumanTotal: numOrNull(o.needs_human_total), reportedStale: reported, stale,
    };
  } else {
    needsHuman = {
      evaluated: false, reason: strOrNull(o.reason) ?? "carrier needs-human arm is not evaluated", source: "carrier", carrierProblem: null,
      ...nhTime, counts: null, needsHumanTotal: null, reportedStale: null, stale: null,
    };
  }
  return { ok: true, reading: { parked, needsHuman } };
}

/** 载体不可用时的回退：现跑**同一个** `scanParkingBoard`（⛔ 不写第二套判据）。回退不是静默的——
 *  `source:"live-scan"` + `carrierProblem` 把「生产载体这条链断了」留在读数里。 */
function parkingFromLiveScan(root: string, nowMs: number, carrierProblem: string): ParkingRoundReading {
  const scan = scanParkingBoard(root, { now: new Date(nowMs) });
  const pTime = readArmTime(scan.parked.at, nowMs);
  const nTime = readArmTime(scan.at, nowMs);
  return {
    parked: {
      evaluated: scan.parked.evaluated === true,
      reason: scan.parked.evaluated === true ? null : (scan.parked.reason ?? "live scan did not evaluate"),
      source: "live-scan", carrierProblem, ...pTime,
      counts: scan.parked.evaluated === true ? scan.parked.counts : null,
      parkedTotal: scan.parked.evaluated === true ? scan.parked.parked_total : null,
      reportedPassed: scan.parked.evaluated === true ? scan.parked.reported_passed : null,
      entries: scan.parked.evaluated === true ? scan.parked.entries : null,
      // 回退路径同样带出残留人群（硬规则 5b：⛔ 只修载体那一臂等于把兄弟实例留在原地）。
      terminalMarkers: scan.parked.evaluated === true ? scan.parked.terminal_markers : null,
    },
    needsHuman: {
      evaluated: scan.evaluated === true,
      reason: scan.evaluated === true ? null : (scan.reason ?? "live scan did not evaluate"),
      source: "live-scan", carrierProblem, ...nTime,
      counts: scan.evaluated === true ? scan.counts : null,
      needsHumanTotal: scan.evaluated === true ? scan.needs_human_total : null,
      reportedStale: scan.evaluated === true ? scan.reported_stale : null,
      stale: scan.evaluated === true ? scan.stale : null,
    },
  };
}

/** 采停放读数：**先读生产载体**（`carrier`），读不成才现跑探测器（`live-scan`），两路都不成才
 *  `evaluated:false` + `reason`。`allowScan:false` 用于「只要载体、⛔ 别 spawn 子进程」的调用方。
 *  ⚠️ 回退会 spawn 宣告式 unpark 命令（每个有上限的读取，见 DEFAULT_UNPARK_TIMEOUT_MS）。 */
export function collectParkingReadings(
  root: string,
  opts: { now?: number; allowScan?: boolean } = {},
): ParkingRoundReading {
  const nowMs = opts.now ?? Date.now();
  const fromCarrier = parkingFromCarrier(root, nowMs);
  if (fromCarrier.ok) return fromCarrier.reading;
  if (opts.allowScan !== false) {
    try {
      return parkingFromLiveScan(root, nowMs, fromCarrier.problem);
    } catch (e) {
      const reason = `${fromCarrier.problem}; live scan failed (${(e as Error).message})`;
      return {
        parked: { ...unevaluatedArm(reason, fromCarrier.problem), counts: null, parkedTotal: null, reportedPassed: null, entries: null, terminalMarkers: null },
        needsHuman: { ...unevaluatedArm(reason, fromCarrier.problem), counts: null, needsHumanTotal: null, reportedStale: null, stale: null },
      };
    }
  }
  return {
    parked: { ...unevaluatedArm(fromCarrier.problem, fromCarrier.problem), counts: null, parkedTotal: null, reportedPassed: null, entries: null, terminalMarkers: null },
    needsHuman: { ...unevaluatedArm(fromCarrier.problem, fromCarrier.problem), counts: null, needsHumanTotal: null, reportedStale: null, stale: null },
  };
}

/** 停放读数对摘要的贡献（gap-meta-scanparkingboard）：只取**会改变判读结论**的位——两臂各
 *  ①未评估 ②「被点名要人处置」的 id 清单。⛔ 计数与年龄一律不进（四态里 `no-unpark-check`
 *  随任务增删而变、`unpark-still-blocked` 是常态，进摘要会让语义半每轮被唤醒——同 staleSecs 的纪律）。
 *  未评估与「一条都没有」用**不同 token**（`parked:u` vs `parked:none`，硬规则 3b）。 */
export function readingsDigestPartsForParking(p: ParkingRoundReading | null | undefined): string[] {
  const parts: string[] = [];
  if (!p || typeof p !== "object") return ["parked:u", "nhparking:u"];
  const ids = (list: Array<{ id?: unknown }> | null | undefined): string[] =>
    [...new Set((Array.isArray(list) ? list : []).map((e) => String(e?.id ?? "").trim()).filter((s) => s !== ""))].sort();
  const parked = p.parked;
  if (!parked || typeof parked !== "object" || parked.evaluated !== true || !parked.counts) parts.push("parked:u");
  else {
    const list = ids(parked.entries);
    parts.push(...(list.length > 0 ? list.map((id) => `parked-passed:${id}`) : ["parked:none"]));
  }
  const nh = p.needsHuman;
  if (!nh || typeof nh !== "object" || nh.evaluated !== true || !nh.counts) parts.push("nhparking:u");
  else {
    const list = ids(nh.stale);
    parts.push(...(list.length > 0 ? list.map((id) => `nh-stale:${id}`) : ["nhparking:none"]));
  }
  return parts;
}

