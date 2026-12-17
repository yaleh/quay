// meta-timeseries-signals.ts — meta-driver 机械半的【时序派生层】（跨轮 streak 算术）。
//
// 从 plugin/scripts/meta-driver.ts 逐字切出（tasks/gap-routine-architecture-analysis-god-module-meta-driver-6071-lines，
// finding god-module-meta-driver-6071-lines / verdict CONFIRMED）。切出的理由不是「文件太长」，
// 而是这一簇**在结构上是自足的**：它是纯函数（只读调用方传入的轮记录数组，⛔ 不碰磁盘），
// 也没有任何 in-file 依赖（唯一 import 是 node:path，用来拼载体相对路径常量）——
// 因此整体搬出不会闭合任何值 SCC（import-graph-check 的 valueSccs 基线是 0）。
//
// ⛔ 公开面不变：meta-driver.ts 原样再导出这里的每一个名字，import 路径照旧。

import path from "node:path";

// ── 时序派生层（gap-meta-readings-no-timeseries-derivation）────────────────────────────────
// 问题：collectReadings 产出的 MetaRoundReadings 全部是【快照量】——每条 AC 的 verdict/status、
// 每个 driver 的 running/staleSecs、syncHealth 窗口统计、metaRecords、inertCheckers、focus。
// 没有任何【跨轮派生量】（streak / 斜率 /「连续 N 轮某事没发生」）。于是「连续 N 轮空转」
// 在【任何单轮】的快照里都不存在（实例：GOAL-009 AC-214 连续 8 轮 spawn 零产出，轮长从 ~60s
// 退化到 5–9 分钟，任何一轮读数都看不见）。修法不是给某个载体加一个计数器（那又是只修被报出来
// 的那一个，硬规则 5b），而是给读数加一个【通用时序层】：对已在读的载体自动派生两类 streak——
// (a) 连续 N 轮取值不变；(b) 连续 N 轮「应发生而未发生」（如 spawn 了但产出为 0）。

/** 时序信号的两种模式。 */
export type StreakMode = "unchanged" | "expected-absent";

/** 一条派生存续信号。⛔ count 每轮都可能 +1 ⇒ 不进 readingsDigest（进了会让摘要恒不相等、
 *  变化检测闸失效——同 staleSecs/记录数/repeatCount 的道理，硬规则 4 推论一）；只有 crossed
 *  （是否越阈）这个位进。evaluated=false 与「count=0 / crossed=false」不同形（硬规则 3b）。 */
export interface TimeSeriesSignal {
  key: string;
  mode: StreakMode;
  count: number;
  crossed: boolean;
  evaluated: boolean;
  threshold: number;
  /** 窗口里有几轮**因「这一轮被停机打断、读数没取到」而被跳过**（gap-meta-derivegoalcarriersignals）。
   *
   *  ⛔ WHY THIS FIELD EXISTS: 一条被中止的轮（`stopped_mid_round`）**不是**「本轮该 AC 的取值变了」，
   *  也不是「没有历史」——它是「这一轮没跑完、没读数」。此前派生层把它记成 `null`，而 `null` 同时
   *  做两件坏事：① 打断 `unchangedStreak`/`absentStreak`（于是「连续 8 轮 verdict 不变」与
   *  「spawn 了却零产出」两个安全网在中止轮附近量不出来）；② 作为尾值时让整条信号变
   *  `evaluated:false`（把一个「跳过」伪装成「无历史」，硬规则 3b）。
   *  实测（2026-11-06 生产 `.quay/goal-round.jsonl`）：最近 40 轮里 7 轮是中止轮，**最后一条**就是，
   *  于是整份 timeSeries 全是 `evaluated:false`。
   *
   *  现在中止轮被**跳过**（既不打断连续、也不抹掉尾值），而跳过这件事以本字段**独立可见**：
   *  `skippedAbortedRounds > 0` 就是告诉读者「这条 streak 的尾值不是最近一轮的，中间隔了这么多轮没读数」。
   *  ⛔ 它**不进** readingsDigest（同 `count`/`value` 的道理：每出现一个中止轮它就 +1，
   *  进了会让摘要恒不相等、变化检测闸失效，硬规则 4 推论一）。 */
  skippedAbortedRounds: number;
  /** The REPEATED value for `mode: "unchanged"` — i.e. WHAT has been unchanged for `count` rounds.
   *  `null` for `mode: "expected-absent"` (that mode counts an absence, not a value) and when
   *  `evaluated` is false (no value was read).
   *
   *  ⛔ WHY THIS FIELD EXISTS (tasks/gap-meta-goaldriverchildtimeoutms): `unchanged:13` alone is
   *  ambiguous between "failing for 13 rounds" and "UNMEASURED for 13 rounds" — and the 2026-10-21
   *  semantic probe read the AC-911 streak as the latter, filing a task against an instrument whose
   *  ledger already held 21 definitive `fail` events for AC-911 by that round (30 by 05:00Z).
   *  Carrying the value makes the signal self-describing instead of leaving the reader to infer it.
   *  It stays OUT of readingsDigest for
   *  the same reason `count` does: it changes only when the streak changes. */
  value: string | null;
}

/** 一条 streak 计算结果（evaluated:false = 读不出/无历史，⛔ 不与 count=0 同形）。 */
export interface StreakResult { evaluated: boolean; count: number }

/** (a) 连续 N 轮取值不变。values 时间序（旧→新），null = 该轮无此值（打断连续）。
 *  空 / 尾值 null ⇒ evaluated:false（⛔ 不冒充「streak=0」，硬规则 3b）。 */
export function unchangedStreak(values: Array<string | null>): StreakResult {
  if (values.length === 0) return { evaluated: false, count: 0 };
  const last = values[values.length - 1];
  if (last === null) return { evaluated: false, count: 0 };
  let n = 0;
  for (let i = values.length - 1; i >= 0; i--) { if (values[i] !== last) break; n++; }
  return { evaluated: true, count: n };
}

/** (b) 连续 N 轮「应发生而未发生」。absent 时间序（旧→新）：true = 该轮应发生而未发生；
 *  false = 该轮【发生了】（打断连续）；null = 读不出/不适用（打断连续）。
 *  空 / 尾值 null ⇒ evaluated:false；尾值 false ⇒ count=0（发生了，⛔ 不是未评估）。 */
export function absentStreak(absent: Array<boolean | null>): StreakResult {
  if (absent.length === 0) return { evaluated: false, count: 0 };
  const last = absent[absent.length - 1];
  if (last === null) return { evaluated: false, count: 0 };
  let n = 0;
  for (let i = absent.length - 1; i >= 0; i--) { if (absent[i] !== true) break; n++; }
  return { evaluated: true, count: n };
}

/** goal 载体的轮记录路径（driver-runtime DRIVER_KINDS.goal 的 carriers[0]，⛔ 与那处一致）。 */
export const GOAL_ROUND_CARRIER_REL = path.join(".quay", "goal-round.jsonl");

/** 一条轮记录里 goal-ring 的 value（facts 里 name==="goal-ring" 的 value）。读不出 ⇒ null。 */
export function goalRingValue(round: Record<string, unknown>): Record<string, unknown> | null {
  const facts = round.facts;
  if (!Array.isArray(facts)) return null;
  for (const f of facts) {
    if (!f || typeof f !== "object") continue;
    if ((f as Record<string, unknown>).name !== "goal-ring") continue;
    const v = (f as Record<string, unknown>).value;
    if (v && typeof v === "object") return v as Record<string, unknown>;
    return null;
  }
  return null;
}

/** 该轮的 goal-ring 读数是否「因为**这一轮被停机打断**而根本没取到」
 *  （gap-meta-derivegoalcarriersignals）。真 ⇒ 这一轮对任何 AC 都不提供信息，
 *  派生层**跳过**它（⛔ 不记 `null`：`null` 会同时打断 streak 并抹掉尾值）。
 *
 *  判据按优先序（⛔ 只读结构化字段，**不匹配 reason 文本**——文本是给人看的，改一个措辞就会
 *  让判据静默失效，硬规则 2）：
 *   ① goal-ring 的 `value` 自带 `stopped_mid_round: true` —— 即 `abandonedMidRoundFact`
 *      （quality-gate-driver.ts）写下的形状 `{stopped_mid_round:true, observed:false, grace_ms}`；
 *      生产实测 73/20625 轮是这个形状，且**每一条**与记录级旗标同时为真。
 *   ② goal-ring fact 缺失 / 无 value，而**记录级** `stopped_mid_round: true` ⇒ 兜底判为被打断。
 *      ⛔ 记录级旗标**不能单独当判据**：它只说明「本轮有**某条**例程被打断」，
 *      goal-ring 自己可能已经跑完（quality-gate-driver 是**按例程**置这个旗标的）。
 *   ③ 反过来，`value` 带着 `criteria` 读数 ⇒ **算观测到了**（数据优先于旗标）：
 *      真读到读数的一轮不该因为一个旗标被丢掉。
 *   ③b **判据阶段被停机推迟的一轮不是「观测到了」**（gap-meta-goalringroundaborted-2）：
 *      这种轮把 `criteria` 写成**空数组**、把没跑的阶段记进 `value.stop`，所以上面 ③ 的
 *      `Array.isArray` 会在空数组上放行，让派生层对每个 AC 记 `null` ⇒ 整份 timeSeries 变暗
 *      （生产 2026-12-12T14:01:54Z：`criteria: []` + `stop.criteriaDeferred: 20`，
 *      21 个 AC × 2 类的 `evaluated` 全 false，且 `skippedAbortedRounds` 只认了 4 轮）。
 *      ⇒ **只有非空 `criteria` 才算读数**；空数组 + 结构化推迟声明 ⇒ 按「没读到」跳过。
 *   ④ `state:"failed"`（store 读失败，`value` 只有 `{phase:"list"}`）**不是**被打断：
 *      那一轮**跑完了**、只是没读到 ⇒ 仍记 `null`。两者不同形（硬规则 3b：
 *      「跑完了但没读到」会打断连续，「没跑完」不会）。 */
export function goalRingRoundAborted(round: Record<string, unknown>): boolean {
  const v = goalRingValue(round);
  // ③ 有读数 ⇒ 算观测到。⚠️ 只有**非空**数组才算读数：推迟轮写下的 `criteria: []`
  //    与「读到零条」同形，它会静默地给每个 AC 记 null（见 ③b）。
  if (v !== null && Array.isArray(v.criteria) && v.criteria.length > 0) return false;
  // ③b 判据阶段被推迟 ⇒ 这一轮对该阶段没有读数：整轮跳过（⛔ 不记 null）。
  if (v !== null && criteriaPhaseDeferred(v)) return true;
  if (v !== null) return v.stopped_mid_round === true;       // ①
  return round.stopped_mid_round === true;                   // ②
}

/** 该轮的 `criteria` 是否属于「判据阶段被停机推迟、根本没读」，而不是「读到零条」。
 *  只读**结构化字段**（⛔ 不匹配 reason 文本，硬规则 2）；两个形状都认：
 *    · `value.stop.criteriaDeferred > 0` —— 生产形状（goal-driver.ts 把推迟计数写在 `value.stop`）；
 *    · `value.stop.phase === "criteria"` / `value.stop.deferred` 含 `"criteria"` —— 阶段名与
 *      阶段清单是结构化枚举，不是自由文本；
 *    · `value.criteriaDeferred > 0` —— value 级的同一读数（判据 fixture / 未来平铺形态）。
 *  ⚠️ 只在 `criteria` 为空数组时才该问这个问题：非空数组说明真读到过读数，数据优先于旗标。 */
function criteriaPhaseDeferred(v: Record<string, unknown>): boolean {
  if (typeof v.criteriaDeferred === "number" && v.criteriaDeferred > 0) return true;
  const stop = v.stop;
  if (stop === null || typeof stop !== "object") return false;
  const s = stop as Record<string, unknown>;
  if (typeof s.criteriaDeferred === "number" && s.criteriaDeferred > 0) return true;
  if (s.phase === "criteria") return true;
  return Array.isArray(s.deferred) && (s.deferred as unknown[]).includes("criteria");
}

/** 「连续 N 轮 spawn 了但零产出」的阈值——安全网非调优值（⛔ 不是按成本/收益调出来的，硬规则 4 推论一）。
 *  实测分布（2026-09-09 生产 goal-round.jsonl，48 个 AC 的 spawn-zero-output streak 长度）：
 *    streak=1 占 36 条（正常时延：本轮 spawn、下轮 taskCount≥1）、2–7 共 9 条、尾部两条 21（AC-158）
 *    与 24（AC-214——本任务点名的「连续 8 轮」窗口所在的那段更长 streak）。
 *  阈值 8 落在「正常时延（≤7）」与「真持续空转（21/24）」之间的空隙，只为把「持续空转」这个类挑出来，
 *  ⛔ 不是从成本收益曲面里调出来的值。 */
export const SPAWN_ZERO_OUTPUT_THRESHOLD = 8;
/** 「连续 N 轮 verdict 取值不变」的阈值——同一安全网语义（见上：verdict 变是【会改变判读结论】的量，
 *  但「已经连续 N 轮不变」这个【位】才是派生层要交的，N 本身不进 digest）。 */
export const VERDICT_UNCHANGED_THRESHOLD = 8;

/** 从 goal-round 载体派生存续信号（⛔ 纯函数：只读传入的轮记录数组，不碰磁盘）。
 *  对每个 AC id 派生两类：verdict 取值不变（mode a）+ spawn 了但零产出（mode b）。
 *  「spawn 了但零产出」= 该轮 gap_spawns 有该 AC（spawn 了）且 gaps 里它仍是 state==="gap"
 *  （taskCount 仍 0 ⇒ 那次 spawn 没产出新任务）。⛔ 不重改 computeGoalGaps 的牵引口径——那是
 *  gap-goal-gap-done-task-not-traction-respawns-every-round 已修好的实例，本函数只【读】它产出的
 *  gap_spawns/gaps 快照，做跨轮派生（DoD3）。
 *
 *  ⚠️ 被停机打断 / 判据阶段被推迟、因而没有 criteria 读数的轮（`goalRingRoundAborted` ③b）
 *  也**整轮跳过**、⛔ 不记 `null`：它们既不算「取值变了」
 *  也不算「没有历史」，记 null 会让安全网在中止轮附近全失效（gap-meta-derivegoalcarriersignals，
 *  实测：最近 40 轮里 7 轮是中止轮，且最后一条就是 ⇒ 旧实现下整份 timeSeries 全是 evaluated:false）。
 *  跳过的轮数由 `skippedAbortedRounds` 独立带出（⛔ 不折叠进 count/evaluated——那会把
 *  「跳过 N 轮后仍有 8 轮读数」与「真有最近 8 轮读数」混成同一读数，硬规则 3b）。 */
export function deriveGoalCarrierSignals(
  rounds: Array<Record<string, unknown>>,
  acIds: string[],
  opts: { spawnZeroThreshold?: number; verdictUnchangedThreshold?: number } = {},
): TimeSeriesSignal[] {
  const spawnZeroThreshold = opts.spawnZeroThreshold ?? SPAWN_ZERO_OUTPUT_THRESHOLD;
  const verdictUnchangedThreshold = opts.verdictUnchangedThreshold ?? VERDICT_UNCHANGED_THRESHOLD;
  const out: TimeSeriesSignal[] = [];
  for (const ac of acIds) {
    const verdicts: Array<string | null> = [];
    const spawnZero: Array<boolean | null> = [];
    /** 本 AC 的窗口里被跳过的中止轮数（⛔ 每条信号各自带一份，让信号自描述）。 */
    let skippedAbortedRounds = 0;
    for (const round of rounds) {
      const v = goalRingValue(round);
      // 被停机打断的一轮 = 这一轮没跑完、没读数（⛔ 不是「取值变了」也不是「没有历史」）
      // ⇒ 整轮跳过：既不 push null（会打断连续、抹掉尾值），也不参与任何计数；
      //   跳过的轮数单独记账，让「尾值不是最近一轮的」这件事在信号上可见。
      if (goalRingRoundAborted(round)) { skippedAbortedRounds++; continue; }
      if (v === null) { verdicts.push(null); spawnZero.push(null); continue; }
      const criteria = Array.isArray(v.criteria) ? (v.criteria as Array<Record<string, unknown>>) : [];
      const c = criteria.find((x) => String(x.id ?? "") === ac);
      verdicts.push(c ? String(c.verdict ?? "") : null);
      const spawned = Array.isArray(v.gap_spawns) && (v.gap_spawns as Array<Record<string, unknown>>)
        .some((s) => String(s.ac ?? "") === ac);
      if (!spawned) { spawnZero.push(null); continue; } // 本轮没 spawn ⇒ 不适用（打断连续）
      const gaps = Array.isArray(v.gaps) ? (v.gaps as Array<Record<string, unknown>>) : [];
      const stillGap = gaps.some((g) => String(g.ac ?? "") === ac && g.state === "gap");
      spawnZero.push(stillGap); // spawn 了且仍 gap ⇒ 零产出；spawn 了且不再 gap ⇒ 有产出
    }
    const vr = unchangedStreak(verdicts);
    const sr = absentStreak(spawnZero);
    out.push({
      key: `goal:${ac}:verdict`, mode: "unchanged",
      count: vr.count, crossed: vr.evaluated && vr.count >= verdictUnchangedThreshold,
      evaluated: vr.evaluated, threshold: verdictUnchangedThreshold,
      skippedAbortedRounds,
      // WHAT was unchanged — `null` exactly when there is no evaluated tail (⛔ not "").
      value: vr.evaluated ? verdicts[verdicts.length - 1] : null,
    });
    out.push({
      key: `goal:${ac}:spawn-zero-output`, mode: "expected-absent",
      count: sr.count, crossed: sr.evaluated && sr.count >= spawnZeroThreshold,
      evaluated: sr.evaluated, threshold: spawnZeroThreshold,
      skippedAbortedRounds,
      // This mode counts an ABSENCE; it has no repeated value to report.
      value: null,
    });
  }
  return out;
}

