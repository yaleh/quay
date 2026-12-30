// meta-mechanism-eco-readings.ts — meta 读数的【机制生态臂】：driver 是否在跑 / 同步是否在成功 /
// suite 的惰性守卫是谁。
//
// 从 plugin/scripts/meta-driver.ts 逐字切出（tasks/gap-routine-architecture-analysis-god-module-meta-driver-6071-lines，
// finding god-module-meta-driver-6071-lines / verdict CONFIRMED）。闭包只差一个 in-file 类型
// （InertCheckersReading，惰性守卫读数）——本轮**随它的读者一起搬来**（谁读它、它就在谁那里，
// ⛔ 不 import meta-driver 来拿它，那会闭合 typeScc；也⛔ 不留一份副本）。
//
// ⛔ 公开面不变：meta-driver.ts 原样再导出这里的每一个名字。

import fs from "node:fs";
import path from "node:path";
import {
  KNOWN_KINDS,
  aliveness,
  carrierStats,
  ts,
} from "./driver-runtime.ts";
import { driverRoundTerminalReading, driverScriptStaleness, type RoundOutcome } from "./driver-carrier-readings.ts";
import { scanOngoingTakeDevelopRefusal, TAKE_DEVELOP_REFUSED_EVENT, TAKE_DEVELOP_REFUSED_DEBOUNCED_EVENT } from "./driver-filters.ts";

// ── 机制生态读数（driver 是否在跑 / 同步是否在成功）──────────────────────────────────────────────
// 为什么在这里：meta-driver 的职责是【发现机制层面的问题，并判断有没有机制在管它】。只看 goal
// 判据看不见「主检出落后 develop」「某 driver 停摆」这类问题——那正是人 2026-09-06 指出的缺口。
// ⛔ 不自己实现存活/载体统计：复用 driver-runtime 已有的 aliveness/carrierStats（硬规则①）。

/** 一个 driver kind 的生态读数。staleSecs = 现在距其载体最后一条记录的秒数（载体停更 ≠ 一切正常）。
 *  running=null 表示 aliveness 读不出（⛔ 不填 false 冒充「停了」——读不懂不得与「停摆」同形，硬规则 3b）。
 *  carrierUnreadable=null 表示 carrierStats 自身没跑成（⛔ 不得拿空数组冒充「全部读完了」——同上）。 */
export interface DriverReading {
  kind: string;
  running: boolean | null;
  supervisorAlive: boolean;
  driverAlive: boolean;
  carrierRecords: number;
  carrierLastTs: string | null;
  staleSecs: number | null;
  /** 存在但读不出的载体名（空数组 = 全部读完）；null = 载体观测本身没跑成。
   *  没有这个字段时，`carrierRecords=0` 同时覆盖「载体为空」「载体读不出」两种世界
   *  （硬规则 3b；gap-meta-collectdriverreadings）。 */
  carrierUnreadable: string[] | null;
  /** 承载该 kind 的进程是否**在跑旧代码**（gap-meta-scriptstale）：`true` = 进程启动时刻早于它自己模块
   *  图里最新的源码 mtime ⇒ 那次改动必然不在它内存里；`false` = 读到了两个直接量且源码不晚于启动；
   *  `null` = 判不出（没有承载进程 / 读不到启动时刻 / 盘上没有源可推进）。
   *
   *  ⛔ WHY THIS FIELD EXISTS：`running`/`carrierRecords`/`staleSecs` 在「活着并且在跑新代码」与「活着但
   *  在跑启动那一刻的旧代码」两种世界里**完全同形**——后者恰恰是常驻进程的**默认**形态（代码只在启动时
   *  读进内存）。实测 2026-12-27：meta 连续 6 轮的产出被那个进程里的旧看门狗杀掉丢弃，而每轮读数都是
   *  「running + 载体新鲜」。
   *  ⛔ `null` ≠ `false`（硬规则 3b：判不出不得与「不陈旧」共用取值）。 */
  scriptStale: boolean | null;
  /** 判定所依据的被监视脚本绝对路径（模块图里 mtime 最大的那个）；一个都 stat 不到 ⇒ null。 */
  scriptStaleScript: string | null;
  /** 承载进程的启动时刻（epoch ms，`/proc` 直接量）；读不到 ⇒ null。 */
  scriptStaleProcessStartedAt: number | null;
  /** `scriptStale === null` 的具名成因（`no-driver-process` / `process-start-unreadable` /
   *  `no-watched-source` / `reading-threw`）；判出结论 ⇒ null。 */
  scriptStaleReason: string | null;
  /** 该 kind **最新一轮的终态**（gap-meta-lastroundoutcome）：跑完 / 未评估 / 失败 / 自身异常 / 被停机打断。
   *
   *  ⛔ WHY THIS FIELD EXISTS：`running`/`carrierRecords`/`staleSecs` 在「轮跑完」与「轮被看门狗
   *  放弃」两种世界里**同样健康**——被放弃的轮自己也会写一条记录，载体照样新鲜（硬规则 4b：
   *  代理量掩盖终态；3b：未评估与合格同形）。实测 2026-12-15 生产 `.quay/meta-driver-round.jsonl`：
   *  连续多轮 `failed` + `routine timed out after 1800000ms (caller-side watchdog)`，而 drivers
   *  读数只有 `running:true`。null = 未评估（无载体 / 读不出 / 可读但没有轮记录）。
   *  ⛔ `not-evaluated`（gap-meta-roundterminaloutcome）与 null 不同形：那是「轮跑完了，但某相位没跑到
   *  判定」（goal-ring 在相位边界被停机截断）——⛔ 不得折叠成 verified。 */
  lastRoundOutcome: RoundOutcome | null;
  /** 提供 `lastRoundOutcome` 的载体绝对路径；null ⇔ `lastRoundOutcome === null`（同态，硬规则 3b）。 */
  lastRoundOutcomeCarrier: string | null;
  /** 供出终态的那个载体**末尾连续非 verified 的轮数**（failed/aborted/stopped-mid-round/not-evaluated 的连续段）。
   *  null = 未评估。⛔ 不进 readingsDigest：每失败一轮它就 +1，进了会让摘要恒不相等（硬规则 4 推论一）。 */
  consecutiveFailedRounds: number | null;
  /** true ⇒ `consecutiveFailedRounds` 是**下界**（扫描窗口到上限仍未遇到 verified 轮）。 */
  consecutiveFailedRoundsTruncated: boolean;
}

export function collectDriverReadings(root: string, now: number = Date.now()): DriverReading[] {
  const out: DriverReading[] = [];
  for (const kind of KNOWN_KINDS) {
    let a, c, t, s;
    try { a = aliveness(root, kind); } catch { a = null; }
    try { c = carrierStats(root, kind); } catch { c = null; }
    // 轮终态读数（gap-meta-lastroundoutcome）：读不出 ⇒ null（⛔ 不与 verified 同形，硬规则 3b）。
    // 谓词与尾部读取复用 driver-carrier-readings.ts 的同一份实现（⛔ 不在此处再写一份分类器）。
    try { t = driverRoundTerminalReading(root, kind); } catch { t = null; }
    // 【进程在跑旧代码】（gap-meta-scriptstale）：判定对象 = aliveness 给出的 `driverPid`（收敛形态 =
    // anchor，旧形态 = driver child）。⛔ 判不出（含 reading 自身抛错）⇒ null + 具名成因，⛔ 不落成 false。
    try { s = driverScriptStaleness(root, kind, a === null ? null : a.driverPid); } catch { s = null; }
    const lastTs = c?.lastTs ?? null;
    const parsed = lastTs ? Date.parse(lastTs) : NaN;
    out.push({
      kind,
      // aliveness 读失败（a===null）⇒ running=null（⛔ 不填 false 冒充「停了」，硬规则 3b），
      // handler 三态据此把「读不出」与「停摆」分开。
      running: a === null ? null : !!a.running,
      supervisorAlive: !!a?.supervisorAlive,
      driverAlive: !!a?.driverAlive,
      carrierRecords: c?.records ?? 0,
      carrierLastTs: lastTs,
      // 载体观测没跑成 ⇒ null（⛔ 不填 []：空数组的含义是「存在的载体全读完了」，两者不同形）。
      carrierUnreadable: c ? c.unreadable : null,
      // 读不出时刻 ⇒ null（⛔ 不填 0 冒充"刚刚"，硬规则 6：缺值 = 未查，不是为假）。
      staleSecs: Number.isFinite(parsed) ? Math.round((now - parsed) / 1000) : null,
      lastRoundOutcome: t === null ? null : t.lastRoundOutcome,
      lastRoundOutcomeCarrier: t === null ? null : t.lastRoundOutcomeCarrier,
      consecutiveFailedRounds: t === null ? null : t.consecutiveFailedRounds,
      consecutiveFailedRoundsTruncated: t === null ? false : t.consecutiveFailedRoundsTruncated,
      // 进程在跑旧代码（gap-meta-scriptstale）：`scriptStale=null` ⇔ `scriptStaleReason` 非 null（判不出
      // 必须自带成因，⛔ 不落成 false）；`scriptStaleScript` 即便判不出也照报——它是**判定所针对的那个
      // 文件**，不是结论本身（⛔ 别把「有路径」读成「查出结论了」）。
      scriptStale: s === null ? null : s.scriptStale,
      scriptStaleScript: s === null ? null : s.scriptPath,
      scriptStaleProcessStartedAt: s === null ? null : s.processStartedAt,
      scriptStaleReason: s === null ? "reading-threw" : s.reason,
    });
  }
  return out;
}

/** author↔develop 同步的健康度（成功/失败各多少）。这条载体是该机制自己的产物，
 *  ⛔ 不靠"看起来在跑"判断——它每轮都调，失败也每轮都落痕。 */
export interface SyncHealth {
  window: number;
  ffSynced: number;
  notFf: number;
  /** not-ff 的 benign 分解（gap-meta-collectsynchealth）：benign=true = behind===0 的良性 ahead-only
   *  （author 刚提交任务状态、无物可拉），benign=false = behind>0 的真分叉。⛔ 只数 notFf 总数会把
   *  「良性领先」与「真分叉」混为一谈——两者处置完全不同（前者等下一轮 ff 即可，后者要升级语义兜底）。
   *  旧事件（无 benign 字段）不进任一桶，只进 notFf 总数（⛔ 不猜——硬规则 6：缺值 = 未查，不是为假）。 */
  notFfBenign: number;
  notFfBehind: number;
  ffError: number;
  /** 语义兜底进入次数（begin）。⛔ 必须与终结态分开数——只数终结态会让「进入了但没结束」隐身。 */
  semanticBegin: number;
  semanticResolved: number;
  /** ⚠️ 2026-09-06 补：此前【漏数】这一态，而它正是占主导的失败形态（实测 26 次进入中 21 次
   *  停在这里）⇒ 读数对主要失败态全盲。由 meta-driver 自己在一轮里读码发现并指出——
   *  「conflict 不进 syncHealth 聚合面，读数本身盲于此失败态」。 */
  semanticConflict: number;
  semanticAlignFailed: number;
  semanticFfFailed: number;
  /** ⚠️ 2026-09-11 补（gap-develop-sync-reset-hard-destroys-third-party-project-tree）：终局解
   *  `takeDevelopDiscardingDoc` 新增了一个**终止态——拒绝**（被丢弃的提交不可弃 ⇒ 不 reset）。
   *  ⛔ 不数它就会重犯本接口上方 :739-741 已记过一次的错（「读数对主要失败态全盲」）：拒绝发生在
   *  `…-take-develop-refused` 事件上，而它后面还跟着一条双向同步汇总事件 ⇒ `lastEvent` 也读不到，
   *  于是新状态在聚合读数里**既不入桶也不当最后事件** ⇒ 与「一切正常」同形（硬规则 3b）。
   *
   *  ⚠️ 2026-12-31 补（gap-meta-writedebouncedrefusalroundterminal）：这一格必须数**两种**拒绝终局。
   *  写侧对同因拒绝消抖（`refuseTakeDevelop`：一次阻塞 = 一条 `…-take-develop-refused`），但被消抖的
   *  那一轮**仍落一条本轮终局** `…-take-develop-refused-debounced`
   *  （`writeDebouncedRefusalRoundTerminal`）。旧读侧只认前者 ⇒ 一个连续拒绝了 33 轮的阻塞读出
   *  `semanticTakeDevelopRefused=0`，而同一窗口 `docToDevelopFailed=33` / `semanticConflict=33`
   *  ⇒「一直在被拒绝」与「从未被拒绝」在聚合读数里**同形**（硬规则 3b；生产 2026-12-30T19:47:30Z
   *  实测）。⇒ 两者都进这一格：「每一轮拒绝都有终局可见」才是这一维的定义。
   *  子计数见 `semanticTakeDevelopRefusedDebounced`（⛔ 只给总和会让「一次长阻塞」与「N 次独立阻塞」
   *  同形，硬规则 3）。
   *
   *  ⛔ 仍不是窗口外计数：本格只数窗口内的终局；「阻塞持续到窗口之外」由 `ongoingTakeDevelopRefusal`
   *  承载。 */
  semanticTakeDevelopRefused: number;
  /** `semanticTakeDevelopRefused` 中来自**消抖终局**（`…-take-develop-refused-debounced`）的那一部分。
   *  `semanticTakeDevelopRefused - semanticTakeDevelopRefusedDebounced` = 窗口内以 **canonical** 拒绝
   *  落痕的轮数 —— 写侧每开一个**新**阻塞才落 canonical（同因同路径重复被消抖），故这个差值是
   *  「窗口内新开始了几个阻塞」。
   *  ⛔ 不把它并进总数而不留痕：一次持续 33 轮的阻塞（成因不变、等人清理）与 33 次各自换成因的
   *  独立阻塞，处置完全不同，只给总和会让两者同形。 */
  semanticTakeDevelopRefusedDebounced: number;
  /** ⚠️ 2026-12-07 补（gap-meta-doc-develop-sync-semantic-take-develop-failed）：终局解的**另一个
   *  终止态——硬重置失败**（`git reset --hard develop` 抛错 ⇒ `…-take-develop-failed`）。
   *  写侧早就落这条事件（driver-filters.ts `takeDevelopDiscardingDoc`），但读侧无分支 ⇒ 它既不入桶、
   *  又常被其后的双向同步汇总事件盖掉 `lastEvent` ⇒ **与「无冲突、一切正常」同形**（硬规则 3b）。
   *  生产实测：35 次 conflict 只有 1 次 resolved，其余结局里这一态此前完全不可见。 */
  semanticTakeDevelopFailed: number;
  /** ⚠️ 2026-11-06 补（gap-meta-synchealth-doc-to-develop-outcome-invisible）：doc→develop 的
   *  **最近结局**，四态（⛔ 不用布尔——布尔的 false 会把「拒绝」与「读不懂」压成同一个值，硬规则 3b/6）：
   *    - `"ok"`      — 窗口内最后一条 `doc-develop-sync-bidirectional` 的 `docToDevelop` 为真；
   *    - `"skipped"` — 该值为 `"skipped-nothing-to-propagate"` ⇒ 写侧**故意没执行** doc→develop
   *                    那一半（零晋升短路：调用方已测出 doc 分支没有 develop 缺的提交，推过去只可能
   *                    失败），⛔ 不是失败、也⛔ 不是「同步跑过且成功」。写侧早就落这个第三值
   *                    （driver-filters.ts `syncDocDevelopBidirectional`），旧读侧只认 true/false ⇒
   *                    每一个良性短路轮都把这一格读成 `"unknown"`（生产 2026-12-21T01:48:48Z 实测）
   *                    ⇒ 摘要 ok↔unknown 抖动、语义半被无谓唤醒（gap-meta-skipped-nothing-to-propagate）。
   *                    单列一值而不是并进 `"ok"`：硬规则 3「枚举，不布尔」——「跑过且成功」与「测出
   *                    无需跑」是两种结局，并掉就再也分不开；
   *    - `"refused"` — 该值为假 ⇒ doc→develop 被拒/失败（**阻塞中**，成因在共享检出的脏工作树，
   *                    属人的领地）；此前它只在 `doc-develop-sync-bidirectional` 事件的字段里，而
   *                    `lastEvent` 只取事件名 ⇒ 「阻塞中」与「健康」在聚合读数里同形 ⇒ 摘要不变 ⇒
   *                    语义半永不被唤醒（2026-10-31 那次 30+ 分钟冻结全程静默就是这么来的）；
   *    - `"unknown"` — 窗口内无该事件 / 值是写侧不产出、读侧不认识的其它取值 / 其后有坏行 / 载体
   *                    读不出 ⇒ **未评估**，⛔ 不与 `"ok"` 同形（硬规则 6：缺值 = 未查，不是为假）。 */
  lastDocToDevelop: "ok" | "skipped" | "refused" | "unknown";
  /** 窗口内 `doc-develop-sync-bidirectional` 事件的**总数**（下面 `docToDevelopFailed` 的分母）。
   *  ⚠️ 2026-12-15 补（gap-meta-collectsynchealth-2）：`lastDocToDevelop` 只读**最后一条**，而窗口里
   *  每轮失败**各自**留下一条 `bidirectional`（`docToDevelop:"false"`）—— 生产实测同一窗口
   *  `semanticBegin=40` / `semanticConflict=39` / `semanticResolved=1`：39 轮失败的痕迹其实都在载体里，
   *  只是没有任何量把它们**数**出来，读者只看见「最后一条是 ok」。
   *  ⛔ `0` 的含义取决于这一格：`docToDevelopEvents===0` ⇒ 窗口内一条都没有 ⇒
   *  **这一维本轮未测量**（硬规则 3b：⛔ 不得读成「全部成功」）。 */
  docToDevelopEvents: number;
  /** 窗口内 doc→develop **失败**的轮数（`bidirectional` 事件的 `docToDevelop` 为假）。
   *  ⛔ 与 `semanticTakeDevelopRefused` 分工不同、不可互相替代：后者只数 **take-develop 拒绝**这一种
   *  终局，本格数的是**所有** doc→develop 非成功结局（拒绝、对齐失败、ff 失败……）。
   *  稳态下「一条持续阻塞」会让两格给出相同的轮数（33/33，2026-12-30 生产实测），正是这种相等让
   *  「每轮都被拒」可被两个独立落点互核；差异出现在**非拒绝成因**的失败上——那些只进本格。
   *  两个量一起读，才能区分「39 轮里 38 轮被拒」与「39 轮失败却没落痕」。 */
  docToDevelopFailed: number;
  /** ⚠️ 2026-12-15 补（gap-meta-collectsynchealth-2）：**仍在持续**的 take-develop 拒绝，三态。
   *
   *  **为什么单列这一维**：`semanticTakeDevelopRefused` 只数【窗口内】的拒绝终局。自
   *  2026-12-31（gap-meta-writedebouncedrefusalroundterminal）起，持续阻塞的每一轮都留下一条消抖
   *  终局，所以它不再「只占一行」；但代价是**窗口本身会被自己的痕迹挤满**——一条持续得比窗口更久的
   *  阻塞，其终局会随窗口滑动全部滚出去 ⇒ `semanticTakeDevelopRefused=0` 而阻塞仍在。
   *  单列这一维读的是【全载体】的持续态，⛔ 不靠把窗口外终局塞进计数（那会让
   *  `semanticTakeDevelopRefused` 不再是「窗口内终局数」这个可被独立核对的量）。
   *  生产读数（补数之前）：同一窗口 `semanticBegin=40`、终局只有 1，其余 39 次进入的结局无处可查，
   *  `lastDocToDevelop="ok"` 又让整份读数看起来健康 ⇒「一直在被拒绝」与「失败了没落痕」两种处境
   *  **同形**（硬规则 3b）。
   *
   *  ⛔ 三态，不用布尔：
   *    - `"none"`    — 载体里没有在持续的拒绝（从未拒绝，或最近一个标记是清除事件）；
   *    - `"ongoing"` — 从 EOF 往回扫到的第一个标记就是拒绝 ⇒ 阻塞**仍在**，与它是否还在计数窗口内无关；
   *    - `"unknown"` — 载体读不出，或拒绝与 EOF 之间夹着坏行（无法排除其后有被吞掉的清除事件）
   *                    ⇒ **未评估**，⛔ 不与 `"none"` 同形（硬规则 6：缺值 = 未查，不是为假）。
   *
   *  判据与写侧消抖共用 `driver-filters.scanOngoingTakeDevelopRefusal`：读侧与写侧对「持续」必须是
   *  同一个定义（硬规则 5b），而不是又抄一份「末尾往回扫」的循环。 */
  ongoingTakeDevelopRefusal: OngoingTakeDevelopRefusalReading;
  lastEvent: string | null;
  lastTs: string | null;
}

/** 见 `SyncHealth.ongoingTakeDevelopRefusal`。`cause` 只在 `state==="ongoing"` 时非 null——
 *  未评估时给出成因会让「读不懂」看起来像一条可处置的结论。 */
export interface OngoingTakeDevelopRefusalReading {
  state: "none" | "ongoing" | "unknown";
  cause: {
    /** 写侧恒写字符串；非字符串/缺键 ⇒ null（⛔ 不猜。硬规则 6）。 */
    reason: string | null;
    /** 写侧截到 20 条；非数组/缺键 ⇒ null（⛔ 不是 `[]`——「未查」不等于「没有路径」）。 */
    offendingPaths: string[] | null;
    ts: string | null;
  } | null;
  /** 该拒绝事件是否落在【计数窗口】内。false + `state==="ongoing"` ⇒ 正是本任务要暴露的那种情形：
   *  `semanticTakeDevelopRefused` 因此为 0，而阻塞仍在。 */
  withinWindow: boolean;
}

export function collectSyncHealth(root: string, window = 200): SyncHealth {
  const file = path.join(root, ".quay", "doc-develop-sync.jsonl");
  const h: SyncHealth = {
    window, ffSynced: 0, notFf: 0, notFfBenign: 0, notFfBehind: 0, ffError: 0,
    semanticBegin: 0, semanticResolved: 0, semanticConflict: 0, semanticAlignFailed: 0, semanticFfFailed: 0,
    semanticTakeDevelopRefused: 0,
    semanticTakeDevelopRefusedDebounced: 0,
    semanticTakeDevelopFailed: 0,
    // 缺省即「未评估」：载体不存在 / 读不出 / 窗口内无该事件时都落在这里（⛔ 不填 "ok"——
    // 把「没读到」当成「同步健康」正是本任务要消灭的那种同形，硬规则 3b）。
    lastDocToDevelop: "unknown",
    // 窗口内 bidirectional 的计数：两者都从 0 起算（「窗口内一条都没有」由 `docToDevelopEvents===0`
    // 表达，不靠把 failed 填成 -1 之类的哨兵值——哨兵会被当成一个真计数参与算术）。
    docToDevelopEvents: 0,
    docToDevelopFailed: 0,
    // 同上：载体读不出时这一维**未评估**，⛔ 不填 "none"（那会把「没读到」伪装成「没有在持续的拒绝」）。
    ongoingTakeDevelopRefusal: { state: "unknown", cause: null, withinWindow: false },
    lastEvent: null, lastTs: null,
  };
  let lines: string[];
  try { lines = fs.readFileSync(file, "utf8").trim().split("\n"); } catch { return h; }
  for (const line of lines.slice(-window)) {
    let r: Record<string, unknown>;
    try { r = JSON.parse(line); } catch {
      // 坏行 ⇒ 该位置之后的「最后结局」不可知（它可能就是被吞掉的那条 bidirectional 事件）。
      // 按位置否定上次判定：坏行【在】最后一条 bidirectional 之前 ⇒ 后面的好事件会再覆盖回来。
      h.lastDocToDevelop = "unknown";
      continue;
    }
    const e = String(r.event ?? "");
    if (e === "doc-develop-sync-ff-synced") h.ffSynced++;
    else if (e === "doc-develop-sync-not-ff") {
      h.notFf++;
      // benign 分解（gap-meta-collectsynchealth）：写侧已在 not-ff 事件上落 ahead/behind/benign: behind===0
      // 三键。读侧只取 benign（behind===0 的派生量）——benign:true = 良性 ahead-only，benign:false = 真分叉。
      // 旧事件（benign 字段不存在）不进任一桶，只进 notFf 总数（⛔ 不猜，硬规则 6）。
      if (r.benign === true) h.notFfBenign++;
      else if (r.benign === false) h.notFfBehind++;
    }
    else if (e === "doc-develop-sync-ff-error") h.ffError++;
    else if (e === "doc-develop-sync-semantic") h.semanticBegin++;
    else if (e === "doc-develop-sync-semantic-resolved") h.semanticResolved++;
    else if (e === "doc-develop-sync-semantic-conflict") h.semanticConflict++;
    else if (e === "doc-develop-sync-semantic-align-failed") h.semanticAlignFailed++;
    else if (e === "doc-develop-sync-semantic-ff-failed") h.semanticFfFailed++;
    else if (e === TAKE_DEVELOP_REFUSED_EVENT) h.semanticTakeDevelopRefused++;
    // 消抖终局也是【一轮拒绝的终局】：写侧对被消抖的那一轮落的就是这条事件
    // （driver-filters.ts `writeDebouncedRefusalRoundTerminal`）。⛔ 只数 canonical 会让一条连续拒绝了
    // N 轮的阻塞读出 0（生产 2026-12-30T19:47:30Z：refused=0 而 docToDevelopFailed=33）——
    // 两个事件名同属「本轮被拒」，故都进总数；`…Debounced` 子计数保住「新阻塞 vs 重复轮」的区分。
    // 事件名取自写侧的同一对常量（⛔ 不在读侧另写一份字面量——名字漂移正是本条缺陷的成因）。
    else if (e === TAKE_DEVELOP_REFUSED_DEBOUNCED_EVENT) {
      h.semanticTakeDevelopRefused++;
      h.semanticTakeDevelopRefusedDebounced++;
    }
    else if (e === "doc-develop-sync-semantic-take-develop-failed") h.semanticTakeDevelopFailed++;
    else if (e === "doc-develop-sync-bidirectional") {
      // doc→develop 的派生：写侧落 `String(docToDevelop)`（"true"/"false"），零晋升短路时落
      // `"skipped-nothing-to-propagate"`（见 SyncHealth.lastDocToDevelop 的 `"skipped"` 一格），
      // 旧/手工事件可能是原生布尔 ⇒ 这些形态都认；**其余任何值（缺键/数字/其它串）一律 "unknown"**，
      // ⛔ 不猜。识别写侧的第三值是本任务（gap-meta-skipped-nothing-to-propagate）：它此前落进
      // "unknown"，把所有良性短路轮读成「未评估」（硬规则 3b 的反方向——「未评估」被当成了实况）。
      const v = r.docToDevelop;
      h.lastDocToDevelop = v === true || v === "true" ? "ok"
        : v === "skipped-nothing-to-propagate" ? "skipped"
        : v === false || v === "false" ? "refused"
        : "unknown";
      // 逐轮结局的**计数**（gap-meta-collectsynchealth-2）：`lastDocToDevelop` 只留最后一条，而窗口内
      // 每一轮失败的痕迹都在这里。⛔ 不把无法识别的取值算进任何一边（缺值 = 未查，硬规则 6）——
      // 它们只留在 `lastDocToDevelop==="unknown"` 那一格里。
      // `"skipped"` 进分母（它确实是一条逐轮结局）但 ⛔ 不进失败分子：写侧短路时那一半**没有跑**，
      // 把它算成失败会让「测出无需推」与「推失败」同形（同 `lastDocToDevelop` 单列一值的理由）。
      h.docToDevelopEvents++;
      if (v === false || v === "false") h.docToDevelopFailed++;
    }
    if (e) { h.lastEvent = e; h.lastTs = typeof r.ts === "string" ? r.ts : null; }
  }
  // gap-meta-collectsynchealth-2 — 仍在持续的拒绝：**全载体**扫，不是窗口扫。
  // 上面的循环只数窗口内的拒绝【终局】；一条持续得比窗口更久的阻塞（每轮一条消抖终局，见上方
  // `semanticTakeDevelopRefused` 的 2026-12-31 补）会把窗口自己填满并随后整体滚出去 ⇒ 计数归零而
  // 阻塞仍在 —— 「一直在被拒绝」与「失败了没落痕」同形（生产读数：semanticBegin=40 / 终局 1）。
  // 原因不在这个函数少扫了几行，而在「窗口内的计数」这一维**结构上**看不到持续态 ⇒ 单列一维，
  // ⛔ 不去把窗口外的拒绝加进计数（那会让 `semanticTakeDevelopRefused` 不再是「窗口内终局数」这个
  // 可被独立核对的量）。
  // 扫描器与写侧消抖共用（`driver-filters.scanOngoingTakeDevelopRefusal`），两处对「持续」同一定义。
  const refusalScan = scanOngoingTakeDevelopRefusal(lines);
  if (refusalScan.refusal !== null) {
    const rf = refusalScan.refusal;
    // 窗口与世界基准都取自**同一次读**（`rf.totalLines` 就是本函数切出来的 `lines.length`）：⛔ 不用
    // 另一处重新数出来的行数，否则「在不在窗口内」会和计数循环用的窗口不是同一个。
    const withinWindow = rf.line >= rf.totalLines - window;
    // 坏行夹在拒绝与 EOF 之间 ⇒ 无法排除其后有一条被吞掉的清除事件 ⇒ 报「未评估」（硬规则 3b）。
    h.ongoingTakeDevelopRefusal = refusalScan.corruptNewer
      ? { state: "unknown", cause: null, withinWindow: false }
      : {
          state: "ongoing",
          cause: {
            reason: typeof rf.reason === "string" ? rf.reason : null,
            offendingPaths: Array.isArray(rf.offendingPaths) ? (rf.offendingPaths as unknown[]).map(String) : null,
            ts: rf.ts,
          },
          withinWindow,
        };
  } else {
    h.ongoingTakeDevelopRefusal = refusalScan.corruptNewer
      ? { state: "unknown", cause: null, withinWindow: false }
      : { state: "none", cause: null, withinWindow: false };
  }
  return h;
}

// gap-not-evaluated-checkers-never-persisted — 惰性守卫采集：从本轮 full-suite-state.json 提取
// `notEvaluatedCheckers`（checker-cost-lib exit 3 = NOT-EVALUATED，非红非绿）逐条枚举名字。⛔ 不是
// 计数——SPEC §5.3「原始工具输出的裸标量不得单独 gate 流水线；不枚举环/不给文件/不给修法，零指引
// 价值」。
//
// gap-meta-extractnotevaluatedchecker — **三态**（硬规则 3b）：旧实现把「字段缺失」与「空数组」都返回
// `[]`，于是生产上机械 fan-in 的镜像载体（不带该字段）让 readings 恒为 `[]` —— 那是**未测量**，却被
// 读成「查过，一个惰性守卫都没有」。现在：
//   载体读不出 / 不存在     ⇒ {evaluated:false, names:[], cause:"carrier-absent-or-unreadable"}
//   载体在 & 非终态         ⇒ {evaluated:false, names:[], cause:"suite-in-flight"}
//   终态 & 无正确性结论      ⇒ {evaluated:false, names:[], cause:"suite-aborted"}
//   终态但维度缺失          ⇒ {evaluated:false, names:[], cause:"dimension-missing"}
//   字段是数组（含空数组）  ⇒ {evaluated:true,  names:[...], cause:null}
//
// gap-meta-abortdetected — `suite-aborted` 这一格：full-suite-runner 的**中止类终态写**（一次性 worktree
// provisioning 失败、信号中止）与 runner 崩溃写（`crashed`）都落 `reason` 却**不带** `notEvaluatedCheckers`
// —— 因为 suite 从未跑到静态检查阶段，这一维**不可能**有读数。旧实现把这种终态读成 `dimension-missing`，
// 而那一个 token 的契约正是「某个写者丢了维度（镜像回归）」⇒ 每轮中止都把读者引向一个不存在的写者回归，
// 而真实的「本轮没测到」反而没有被归因。无正确性结论的 reason 族（`aborted` / `crashed`，
// 见 full-suite-runner-types.ts `SuiteStateReason` 的注释：两者同属「no correctness conclusion」）
// ⇒ 独立 token；其余终态缺维度仍报 `dimension-missing`（真正的写者回归 ⛔ 被静音）。
//
// gap-meta-inertcheckersreading — 上面前两条 `evaluated:false` **必须分开**（硬规则 3b 的同一纪律再走
// 一格）：`full-suite-runner` 起跑时写 `{state:"running"}` 且**不带**这一维（full-suite-runner.ts:3608
// 写 running，维度只在终态落盘），所以「suite 正在跑」与「已落地三次修好的镜像又丢了维度」在旧实现里
// 同形 —— 一个**预期中的瞬态**和一**个回归**共用一个 token ⇒ 本轮该维度的暗无法归因，追因要么等下一轮
// 要么回放整轮日志。
//
// gap-meta-collectinertcheckers — 「非终态」的判别量 ⛔ **不能只有 `state`**：`full-suite-runner` 的
// 早红写（full-suite-runner.ts:4585，SUITE-RED 事件要带文件归因）落的是
// `{state:"red", reason:"failed", finishedAt:null, durationMs:null}`——**红套件运行期的整个窗口**
// `state` 都不是 "running"，旧实现于是把「还没测到」读成「写者丢了这一维」（实测 durationMs=451212ms
// 的整轮），每轮抓着人报一个不存在的镜像回归。
// 载体自己的终态写者不变式就是现成的判别量：**在飞写 `finishedAt:null`**（起跑 / 早红 / 早红静态检查 /
// abort / spawn-error 五处都置 null），**终态写 `finishedAt`（epoch 秒）**。两条信号取**并集**
// （`finishedAt === null` ∨ `state === "running"`），因为 ⊕ 旧载体/手工载体可能只有 `state` 没有该键
// （gap-meta-inertcheckersreading 的判据就是 `{state:"running"}` 单键），⊕ 反过来也成立。
// ⛔ 缺键不推断：两个信号都没有 ⇒ 仍按终态缺维度处理（宁严不宽——猜成在飞就把真回归静音了）。
export function collectInertCheckers(root: string): InertCheckersReading {
  const file = path.join(root, ".quay", "full-suite-state.json");
  let j: unknown;
  try { j = JSON.parse(fs.readFileSync(file, "utf8")); } catch {
    // 载体不存在/不可解析 ⇒ 这一轮**没测到**（⛔ 不是「没有惰性守卫」）。
    return { evaluated: false, names: [], cause: "carrier-absent-or-unreadable" };
  }
  const arr = (j as { notEvaluatedCheckers?: unknown })?.notEvaluatedCheckers;
  if (!Array.isArray(arr)) {
    // 载体在、但这一维没被记录：**在飞**（还没轮到写）与**终态缺维度**（写者丢了）不同形。
    // `finishedAt === null`（键在且显式 null）是写者的在飞不变式——红套件在飞时 `state` 已经是
    // "red"（早红写），只看 `state` 会整段运行期误报 dimension-missing；
    // `state === "running"` 保留为并集里的另一条信号（只带 state 的旧载体/手工载体）。
    const rec = j && typeof j === "object" ? (j as { finishedAt?: unknown; state?: unknown; reason?: unknown }) : {};
    const inFlight = ("finishedAt" in rec && rec.finishedAt === null) || rec.state === "running";
    if (inFlight) return { evaluated: false, names: [], cause: "suite-in-flight" };
    // gap-meta-abortdetected — a TERMINAL record from a round with NO correctness conclusion
    // (`aborted` = provisioning failure / signal; `crashed` = the runner died mid-run — same family,
    // full-suite-runner-types.ts:32-39) never reached the static-check phase, so this dimension could
    // not have been measured. That is NOT a writer regression: attributing it to `dimension-missing`
    // sends every reader hunting a mirror writer that never dropped anything. Own token (hard rule 3b).
    // ⛔ The in-flight branch above still wins: an early-red `aborted` write (`finishedAt:null`) is
    // provisional — the runner writes the terminal state (with the dimension) when it concludes.
    if (rec.reason === "aborted" || rec.reason === "crashed") {
      return { evaluated: false, names: [], cause: "suite-aborted" };
    }
    // gap-meta-writesuitestate — the branch above is the READER half of the contract; the WRITER half
    // (full-suite-runner.ts onSignal / writeCrashTerminal) now carries this dimension whenever guards
    // were OBSERVED before the abort, so on those rounds the array branch wins and the names are
    // enumerated (a partial reading is still a reading). The absent case — genuinely nothing observed —
    // is what lands here. ⛔ Neither half may be "fixed" by writing `[]` from the abort writers: a
    // measured zero is a claim, and an aborted round makes none.
    return { evaluated: false, names: [], cause: "dimension-missing" };
  }
  const out: string[] = [];
  for (const c of arr) {
    if (c && typeof (c as { name?: unknown }).name === "string" && ((c as { name: string }).name)) {
      out.push((c as { name: string }).name);
    }
  }
  return { evaluated: true, names: out, cause: null };
}


/** 【惰性守卫读数】三态（硬规则 3b）。⛔ 不是 `string[]`。
 *
 *  缺陷本体（gap-meta-extractnotevaluatedchecker）：`full-suite-state.json` 有两个写者而形状不同——
 *  full-suite-runner 的终态**总是**带 `notEvaluatedCheckers`（空数组 = 「本轮没有惰性守卫」），
 *  而机械 fan-in 的镜像写（mirrorMechanicalFanInSuiteState）此前【不带】这一维。旧实现把「字段缺失」
 *  与「空数组」都返回 `[]` ⇒ `readings.inertCheckers=[]` 既可读作「查过，一个都没有」，也可读作
 *  「这个维度根本没被记录」——后者是**未测量**，与「一切正常」同形。
 *  ⇒ 独立取值：`evaluated:false` + `names:[]` + 非空 `cause`，⛔ 不与测得为零共用输出。 */
export interface InertCheckersReading {
  /** true = 载体的 `notEvaluatedCheckers` **被读到**（哪怕它是空数组）；false = 这一维没被测到。 */
  evaluated: boolean;
  /** 惰性守卫的名字（保序）。`evaluated:true` 且 `names:[]` = 「查过，本轮一个都没有」。 */
  names: string[];
  /** `evaluated:false` 时的机器 token；`evaluated:true` 时恒为 null。
   *
   *  gap-meta-inertcheckersreading — **多个取值，⛔ 不是一个「没测到」**：在飞的载体
   *  （suite 还没跑完，维度本来还没写）与「终态载体丢了这一维」（镜像回归）此前都落 `dimension-missing`
   *  ⇒ 本轮暗的惰性守卫维度无法归因到「等一等」还是「某个已修好的镜像又坏了」。
   *    `carrier-absent-or-unreadable` = 载体不存在/读不出（那一轮 suite 根本没跑，或盘坏了）
   *    `suite-in-flight`              = 载体**非终态**（`finishedAt` 显式 null，或 `state:"running"`）：
   *                                     这一维**还没轮到写**（非缺陷）
   *    `suite-aborted`                = 载体**终态**且 `reason` 是「无正确性结论」族（`aborted` / `crashed`）：
   *                                     suite 被中止或 runner 半路死掉，静态检查阶段从未产出读数——这一维
   *                                     **本来就不可能测到**（gap-meta-abortdetected）。⛔ 不是写者回归
   *    `dimension-missing`            = 载体处于**终态**却没有这一维，且**不是**上述无结论轮：写者丢了
   *                                     维度（镜像回归）——这才是该追因的那一个 */
  cause: "carrier-absent-or-unreadable" | "suite-in-flight" | "suite-aborted" | "dimension-missing" | null;
}
