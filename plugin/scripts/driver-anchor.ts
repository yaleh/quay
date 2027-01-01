// plugin/scripts/driver-anchor.ts — GOAL-017/AC-255（SPEC-unified-quay-server §7 阶段 C / §6.1）。
//
// WHY THIS EXISTS（一句话）：阶段 C 之前，六个 driver kind 各自 = **两个** OS 进程（supervisor + driver）
// = 12 个长驻进程 + `quay serve` = 13；`ps` 能逐个看出谁死了，但启动/停止/健康判定要在 8 张 registry
// 表之间来回。本文件把那 12 个进程收成**一个** anchor 进程：六个 kind 的常驻循环在**事件循环层**并发
// 运行，每个循环各有一个**独立错误边界 + 重启计数**（§6.1：把 respawn 从 OS 进程层降到事件循环层），
// 剩下的不可恢复故障（OOM / 段错误）由这一个 anchor 兜——⛔ 不是六个 supervisor。
//
// ⛔ 这不是重写判定逻辑：本文件**不碰**任何 kind 的派发/判停/归因语义。它做的只有一件新事——**换进程
// 边界**。每个 kind 的循环仍由它自己的模块实现（promotion-driver.ts / worker-driver.ts / …），anchor
// 经该模块**既有的 `main(argv)` 入口**在同一进程内调用它（同 argv 形态 ⇒ 同一条码路）。
//
// ── 收敛后各读数的含义（AC-255 的判据形状决定了这些必须写死在这里）────────────────────────────────
//   `.quay/<prefix>.pid`            每个 kind 一份，内容是 **anchor 的 pid**（六个文件一个 pid）
//   `.quay/<prefix>-supervisor.pid` 阶段 C 起**退役**——anchor 承担 respawn，⛔ 不再有 supervisor 层
//   `.quay/anchor.pid`              anchor 自身 pid（⛔ 刻意不叫 `*-driver.pid`，见 driver-runtime 注释）
//   `.quay/anchor-desired.json`     期望托管的 kind 集合（声明式；`quay driver start/stop --kind X` 改它）
//   `.quay/anchor.json`             结构化回读面 {pid, startedAt, kinds, host, bundle, takeover, declaration, envelope, heartbeat}
//                                   + the AC-184 refresh-deferral reading（字段名与取值见 writeState）
//   `.quay/anchor-takeover.json`    **接管异常**记录（无此文件 = 干净交接/未发生接管；三态见 TakeoverRecord）
//
// ⛔ **本文件是【唯一】把多个 kind 收进一个进程的地方**——若未来某个 kind 需要独立进程（例如 CPU 密集
// 到会饿死其余 kind，SPEC §9 开放问题 1），正确做法是给它一个单独的 anchor 实例（`--kinds <一个>`），
// 而**不是**在 kind 文件里另写一份循环。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { isDirectEntry } from "./gate-script-base.ts";
// 回读面载体的原子写只有一份实现（kernel `writeJsonAtomic`）：本文件曾把 tmp+rename 惯例**内联
// 复写**两处（`.quay/anchor.json` 与 `.quay/anchor-takeover.json`），而 red-window-triage /
// runner-state-write 的同类 helper 早已委托 kernel —— 一处行为三个实现
// （.quay/routine-findings.jsonl finding `write-state-atomic-split`，routine semantic-dedup-scan，2026-10-25）。
import { writeJsonAtomic } from "./write-json-atomic.ts";
import {
  ANCHOR_DESIRED_REL,
  DRIVER_KINDS,
  KIND_SILENCE_MS_DEFAULT,
  KNOWN_KINDS,
  anchorPaths,
  appendLog,
  driverArgvForKind,
  kindHeartbeat,
  kindSilenceMs,
  pidArgFile,
  pidAlive,
  preferredAnchorKernel,
  kindDeclarationMap,
  readAnchorEnvelope,
  readAnchorExitRecord,
  readAnchorPid,
  readAnchorStateDetailed,
  readDeclarationSnapshot,
  readDesired,
  readKindStops,
  rebuildKernelBundle,
  requestKindStop,
  roundHeartbeatProbe,
  ANCHOR_KIND_STOPS_REL,
  resolveKernelSibling,
  sourceChangedSince,
  sourceWatch,
  spawnAnchor,
  statePaths,
  ts,
  undeclaredKinds,
  writeAnchorExitRecord,
  writeDesired,
  type AnchorBundleReading,
  type AnchorDesiredEntry,
  type AnchorEnvelope,
  type AnchorExitKind,
  type DeclarationSnapshot,
  type DriverKind,
  type KindHeartbeatReading,
  type KernelBundleRebuildResult,
  type KernelBundleSyncState,
} from "./driver-runtime.ts";
import { anchorRefreshDeferMaxMs } from "./driver-config.ts";
// AC-184 自刷新推迟的判据载体（gap-anchor-self-refresh-defer-while-inflight）：`.quay/worker-dispatch.json`。
// ⛔ 只经 `readDispatchStoreClassified` 读它——契约正本 docs/references/worker-dispatch-carrier.md §4 规定
// 外部只读消费者**不得**自己解析 pid / 自己判 live，否则就是第二套判定（与分析 §10 的 DoD 同一条纪律）。
import {
  dispatchStoreFile,
  readDispatchStoreClassified,
  readRoutineInflightClassified,
  resolveWorkerProcessName,
  // 停机请求者的具名取值（gap-meta-stopreading）：本文件的 kind 停机路径是 `requestKindStop` 的
  // **唯一生产调用方** ⇒ 「谁要求停的」这个名字只能在这里给（登记表 ⛔ 不代填，它不知道是谁）。
  stopByAnchorKindStop,
  type DispatchStoreReading,
  type RoutineInflightReading,
} from "./driver-shared.ts";

/** 一个 kind 循环的运行记录。 */
interface KindTask {
  /** 请求本 kind 停机；`by` = 请求者名（见 `stopByAnchorKindStop`）。缺省 ⇒ 本次停机在轮记录上匿名
   *  （⛔ 不代填：见 `requestKindStop` 的注释）。 */
  stop: (by?: string) => void;
  /** 循环任务结束（含 anchor 请求停机后的收尾）才会 resolve。 */
  done: Promise<void>;
}

/** 一次 `invoke(kind…)` 的**结局**。⛔ 不是用 try/catch 把「返回」与「抛错」塞进控制流：下面还要把
 *  「静默」（第三种结局，见 `startSilenceWatch`）并列进来，三者必须同形、可判别（硬规则 3）。 */
type KindInvocationOutcome =
  | { state: "returned"; code: number }
  | { state: "threw"; error: unknown };

/** 静默看门狗的一次读数（**只有**静默这一种结局会 resolve；进程还在推进时它永不 resolve，被 cancel 掉）。 */
interface KindSilenceOutcome {
  state: "silent";
  /** 距离「最后一次观察到载体推进」（从未推进 ⇒ 本次 invoke 的开始时刻）过了多久。 */
  silentForMs: number;
  /** 那次推进的时刻（ISO）；`progressed === false` 时它是**本次 invoke 的开始时刻**，⛔ 不是载体时间。 */
  sinceIso: string;
/** 本次 invoke 期间是否观察到过任何轮心跳推进（⛔ false 与 true 不得同形：前者是「一条 round 记录都没写」）。 */
  progressed: boolean;
  /** 最新 round 记录的 `ts`（ms epoch；0 = 一条都没有）。 */
  newestMs: number;
  /** 提供 `newestMs` 的载体名；一条都没有 ⇒ null。 */
  newestCarrier: string | null;
  /** 本 kind 在盘上**存在**的载体名（诊断用；空数组 = 一个都没有）。 */
  present: string[];
}

/** 静默上限缺省（ms）—— **正本在 `driver-runtime.ts`**（`aliveness()` 的轮心跳读数与本文件的静默
 *  看门狗共用同一个上限；两处各存一份会在下次调参时分叉）。本文件 re-export 它，保持既有 import 面。
 *
 *  ⚠️ 这是**liveness 安全界**，⛔ 不是给 kind 轮耗时设的指标（硬规则 4 推论：成本结构未知前不设数值
 *  阈值）。它的取值只由一个约束决定：**必须超过两条 round 心跳之间合法的最长间隔**。
 *  · 该间隔不是 interval（轮间隔是秒级的）：quality 的轮记录是**跑完本轮所有 due 例程之后**才写一条
 *    （quality-gate-driver.ts `runResidentQualityGateLoop` 的 append 在 routines 循环之后），而单条例程的
 *    caller 看门狗 `ROUTINE_WATCHDOG_MS_DEFAULT` 是 **30 min** ⇒ 一轮里若干条例程依次卡满时，合法间隔
 *    是 30 min 的**倍数** ⇒ 30/60 min 的界会落在合法包络**里面**，即假重起。
 *  · 2h 仍然比本任务要抓的那种停摆（实测 `quality-round.jsonl` 停在 **2,050,717s ≈ 23.7 天**前）小
 *    约 285 倍 —— 检测延迟从「无限」降到 ≤2h，而误判面保持在合法包络之外。
 *  ⛔ 不是「不设限」的替代表达（硬规则 4 推论二）：`QUAY_ANCHOR_KIND_SILENCE_MS` 可覆盖；`0` = 关闭看门狗
 *  （只有当调用方**明确**要旧行为时才传，见 `AnchorOptions.kindSilenceMs` 的测试缝说明）。 */
export { KIND_SILENCE_MS_DEFAULT, kindSilenceMs };

/** 一个 kind 的**轮心跳**读数：末条 round 记录的 `ts`（ms epoch；0 = 一条都没有）。
 *
 *  WHY 读末条 `ts` 而不是 `carrierStats().lastTs`：本函数跑在**每 5s 一趟、六个 kind 各一份**的看门狗
 *  里，而 `carrierStats` 会把整份载体（生产上 `quality-round.jsonl` 已 63k+ 行、`meta-driver-round.jsonl`
 *  实测 2.2 GB）流式扫一遍。`roundHeartbeatProbe` 只读**尾部**（16 KiB，必要时扩到 256 KiB）。
 *  ⛔ 也**不是**文件 mtime：`quality-round.jsonl` 还有 pool-quality-judge 这个第二写者，mtime 会被它推进
 *  ⇒ 「循环停摆」与「循环健康」在 mtime 上同形（本轮生产实测：末条 round `ts` 12:05:53Z / mtime 19:56Z）。
 *  ⚠️ 它测的是「该 kind 自己的循环在写 round」，⛔ 不是「本 anchor 在推进」（硬规则 4b）。
 *  ⚠️ 实现是 `driver-runtime.ts` 的 `roundHeartbeatProbe`：`aliveness()` 的轮心跳读数
 *  （gap-meta-anchorhosts）与这里的看门狗读的是**同一份**尾部读逻辑，⛔ 不各存一份。 */
function carrierProgress(root: string, kind: DriverKind): {
  newestMs: number;
  newestCarrier: string | null;
  present: string[];
} {
  const p = roundHeartbeatProbe(root, kind);
  return { newestMs: p.lastTsMs ?? 0, newestCarrier: p.carrier, present: p.present };
}

/** 起一个 kind 的静默看门狗（见 `KIND_SILENCE_MS_DEFAULT` 的 WHY）。
 *
 *  判据逐条可核：
 *    · 参考量 = 该 kind **轮心跳载体**里末条 round 记录的 `ts`（⛔ 文件 mtime —— 第二写者会推进它；
 *      ⛔ 不是 `invoke()` 返回的 promise —— 健康的常驻循环**本来就永不 settle**，拿它当判据会把六个
 *      kind 每 N 秒全部重起一遍）；
 *    · 基线 = 本次 `invoke()` 开始的时刻（载体里更早的记录不算「这次在推进」）；
 *    · 日志/告警只由调用方基于返回的 `{silent}` 结局产出 —— 本函数**不写盘、不重启**。
 *  `cancel()` 必须在 invoke 结算时调用：清掉定时器（否则一个悬空 timeout 会把事件循环拖到 2h 后）。 */
function startSilenceWatch(
  root: string,
  kind: DriverKind,
  silenceMs: number,
  pollMs: number,
): { promise: Promise<KindSilenceOutcome>; cancel: () => void } {
  let cancelled = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let resolveOutcome: (o: KindSilenceOutcome) => void = () => { /* replaced below */ };
  const promise = new Promise<KindSilenceOutcome>((resolve) => { resolveOutcome = resolve; });

  const startMs = Date.now();
  let lastProgressMs = carrierProgress(root, kind).newestMs;
  let lastProgressAt = startMs;
  let progressed = false;

  const tick = (): void => {
    timer = null;
    if (cancelled) return;
    const now = Date.now();
    const p = carrierProgress(root, kind);
    if (p.newestMs > lastProgressMs) {
      lastProgressMs = p.newestMs;
      lastProgressAt = now;
      progressed = true;
    }
    const silentForMs = now - lastProgressAt;
    if (silentForMs >= silenceMs) {
      resolveOutcome({
        state: "silent",
        silentForMs,
        sinceIso: new Date(lastProgressAt).toISOString(),
        progressed,
        newestMs: lastProgressMs,
        newestCarrier: p.newestCarrier,
        present: p.present,
      });
      return;
    }
    timer = setTimeout(tick, Math.max(1, Math.min(pollMs, silenceMs - silentForMs)));
  };
  timer = setTimeout(tick, Math.max(1, Math.min(pollMs, silenceMs)));

  return {
    promise,
    cancel: () => { cancelled = true; if (timer !== null) { clearTimeout(timer); timer = null; } },
  };
}

// ── AC-184 自刷新推迟（gap-anchor-self-refresh-defer-while-inflight）────────────────────────────────
//
// 现场：2026-12-13 窗口内 4 次 AC-184 自刷新，每次都紧随一次 plugin/scripts 落地（间隔 20–90 秒），其中
// 两次把**在飞 worker 变成孤儿**（一个任务 exited-not-landed 白跑一整次会话、另一个被记假 failed）。
// 根因：`canRefresh` 只看源码是否推进到本 anchor 启动时刻之后，**不看**此刻有没有在飞派发。
//
// 判据载体 = `.quay/worker-dispatch.json`（权威派发影子：spawn 写、终态删；覆盖 implementing 与 fan-in
// 两段）。它同时也是新 driver adoption 的同一份载体，因此「推迟到 store 空」与「接管」在语义上一致：
// 我们等的正是那个会被重启孤儿化的进程。
//
// ⛔ 四条纪律（每一条都对应一个可构造的反例）：
//   ① **推迟有界**：预算 = min(drivers.yml `anchor.refresh_defer_max_ms`, 各记录 timeoutDeadlineMs 的最小
//      剩余)，到期**立刻**回到既有刷新路径（接管兜底不变）。无界推迟会把一个长跑 worker 变成永远挡住内核
//      换新的理由——那比偶尔孤儿化更糟。
//   ② **「store 读不懂」不得与「确无在飞」同形**（硬规则 3b）：missing / unreadable / malformed 各自具名
//      落进日志与 `.quay/anchor.json` 的 `refreshDeferred`，且**处置写明**。本实现选：继续刷新（不改变
//      现有行为），同时留下 `store-not-evaluated` 读数——「无法评估」是一个独立取值，⛔ 不是「没有」。
//   ③ **按 `entries > 0` 推迟**（任务 AC 逐字），residue 也算：residue 说明至少有一次派发没有走完终态清理，
//      从 anchor 视角此刻无法证明没有进程会被重启孤儿化；代价由 ① 封顶。`live`/`residue` 计数一并发布，
//      读方能判读这是哪一种（⛔ 不折成一个数）。
//   ④ **不碰 takeover / SIGTERM**：本机制只改 `canRefresh` 这一个判定，停机与接管路径逐字未动。

/** 自刷新推迟的**结局**。七态互不同形（⛔ 不与「无在飞」共用输出）。
 *  `deferred-routine` / `routine-not-evaluated` 是 gap-meta-deciderefreshdefer 加的**例程轮**半边：
 *  例程轮（quality / goal / meta 的 `run()`）不留 dispatch 记录，旧判据结构上看不见它们。 */
export type AnchorRefreshDeferState =
  /** 本趟没有刷新诉求（`canRefresh === false`）⇒ 推迟不适用。 */
  | "no-refresh-requested"
  /** store 读到了、条目为 0 ⇒ 立即走既有刷新（现有行为）。 */
  | "no-inflight"
  /** store 非空且预算未尽 ⇒ **本趟不刷新**。 */
  | "deferred"
  /** 有**在飞例程轮**且预算未尽 ⇒ **本趟不刷新**（读数点名该例程：`<kind>:<routine>`）。 */
  | "deferred-routine"
  /** store 非空但预算已尽（含 cap=0 关闭推迟）⇒ 放行，走既有刷新（接管兜底）。 */
  | "released-budget"
  /** store 缺失/不可读/不可解析 ⇒ 无法判断是否有在飞；**不当作空**，继续刷新并留读数。 */
  | "store-not-evaluated"
  /** 例程在飞载体不可读/不可解析 ⇒ 那一轴无法判断；**不当作空**，继续刷新并留读数（与 store 同口径）。 */
  | "routine-not-evaluated";

/** `.quay/anchor.json` 的 `refreshDeferred` 读数（每个 reconcile pass 重写）。 */
export interface AnchorRefreshDeferReading {
  state: AnchorRefreshDeferState;
  /** store 的文件级判定（`readDispatchStoreClassified` 的原值）；`not-read` = 本趟没有判据需求。 */
  fileState: "not-read" | "ok" | "missing" | "unreadable" | "malformed";
  /** 条目数；`null` = 本趟没读 store（⛔ 不与「读到 0 条」共用取值）。 */
  entries: number | null;
  live: number | null;
  residue: number | null;
  /** 例程在飞载体（`.quay/routine-round-inflight.json`）的文件级判定；`not-read` = 本趟没读。
   *  ⚠️ `missing` = **本工作区没有这个生产者**（not-applicable），⛔ 不当作「查过且确无」。 */
  routineFileState: "not-read" | "ok" | "missing" | "unreadable" | "malformed";
  /** 在飞例程的点名清单（`<kind>:<routine>`）。`null` = 那一轴没有可用的评估（⛔ 不与「评估过、确无」
   *  的 `[]` 共用取值）。 */
  routines: string[] | null;
  /** 残留声明数（pid 已死）：**不**推迟，但计数照发。`null` = 那一轴没有可用的评估。 */
  routineStale: number | null;
  /** 在飞例程里**最早**的一条自己声明的截止（ISO）；`null` = 没有在飞例程声明界（⇒ 例程轴按 `capMs`）。
   *  单列的理由：推迟可以**越过** `capMs` 的正是这一种情形，读方必须能看出「是谁的界把这一趟撑长了」
   *  （⛔ 只给一个 remaining 数 ⇒ 与「cap 还很大」同形）。 */
  routineBoundUntil: string | null;
  /** 本 anchor 生效的推迟上限（ms；0 = 推迟关闭，见 drivers.yml `anchor.refresh_defer_max_ms`）。 */
  capMs: number;
  /** 本轮推迟窗口的起点（ISO）；不在推迟窗口 ⇒ null。 */
  deferSince: string | null;
  /** 剩余推迟预算（ms）；不在推迟窗口 / 无法判定 ⇒ null。 */
  remainingMs: number | null;
  at: string;
}

/** 推迟判定（纯函数，⛔ 不做 IO）。入参 `reading` 必须来自 `readDispatchStoreClassified`（唯一判定）；
 *  `routine` 必须来自 `readRoutineInflightClassified`（唯一判定）——两份输入**共用**同一个窗口起点
 *  （`deferSinceMs`）与同一条 cap 回落，⛔ 没有第二个字面量、也没有第二套推迟。
 *
 *  上界的算术见函数体：**每条在飞项按它自己声明的截止**，没声明的才用 `capMs`（例程 → 越过 cap 是
 *  合法的，见 `gap-meta-routineroundinflightrecord`）。
 *
 *  ⚠️ `routine` 缺席 = 调用方本趟没有读那一轴（与 `routineFileState: "not-read"` 同义），不是「确无」。
 *  它缺席时判定逐字退回 dispatch-store 单轴（既有单元用例因此不受影响）。 */
export function decideRefreshDefer(input: {
  reading: DispatchStoreReading;
  routine?: RoutineInflightReading;
  capMs: number;
  deferSinceMs: number | null;
  nowMs: number;
}): { defer: boolean; state: AnchorRefreshDeferState; deferSinceMs: number | null; remainingMs: number | null } {
  const proceed = (state: AnchorRefreshDeferState) => ({ defer: false, state, deferSinceMs: null, remainingMs: null });
  // ── 两条输入轴各自先判「能不能评」（硬规则 3b：读不懂 ⛔ 不得折成「没有在飞」）──────────────
  const storeOk = input.reading.status === "ok";
  const routine = input.routine;
  const routineOk = routine !== undefined && routine.status === "ok";
  // 例程轴的**读不懂**只算 unreadable/malformed：`missing` = 本工作区没有这个生产者（not-applicable），
  // 把它报成 not-evaluated 会让每个没有例程型 driver 的工作区常驻一条假告警。
  const routineNotEvaluated =
    routine !== undefined && !routineOk && routine.fileState !== "missing" && routine.fileState !== "not-read";
  const liveRoutines = routineOk ? routine.liveNames : [];
  const storeInFlight = storeOk && input.reading.entries.length > 0;
  const routineInFlight = liveRoutines.length > 0;
  if (!storeInFlight && !routineInFlight) {
    // 两轴都确无在飞 ⇒ 现有行为（同一趟立即刷新）。窗口重置，下一次派发从零开始计预算。
    // ⛔ 只在**两轴都评过或明确 not-applicable** 时才敢说 no-inflight。
    if (!storeOk) return proceed("store-not-evaluated");
    if (routineNotEvaluated) return proceed("routine-not-evaluated");
    return proceed("no-inflight");
  }
  // 推迟被关闭（未配置 / 显式 0）：如实报「有条目而不等」，⛔ 不报成 no-inflight（没有在飞是假话）。
  if (!(input.capMs > 0)) return proceed("released-budget");
  const since = input.deferSinceMs ?? input.nowMs;
  const capRemaining = input.capMs - (input.nowMs - since);
  // ── 每个在飞项**自己的**界（tasks/gap-meta-routineroundinflightrecord）──────────────────────────
  //
  // 旧形状：`remainingMs = min(capRemaining, 派发记录的 timeoutDeadlineMs)`，而例程声明**不**自带截止
  // ⇒ 例程轴只能按全局 cap（10 分钟）放行。一轮 meta 复核的界由判据条数派生（实测 7 575 000ms ≈ 126
  // 分钟）⇒ 推迟在 10 分钟到期、anchor 自刷新把仍在 during-criteria 的轮停掉
  // （`value.stop.by=anchor-kind-stop:self-refresh`，`drivers.meta.consecutiveFailedRounds=4`）。
  //
  // 新形状：**一条在飞项的上界是它自己声明的截止**（例程 = `watchdogDeadlineMs`，派发 = `timeoutDeadlineMs`），
  // 只有**没声明**的项才回落到 cap。总体 = 各在飞项上界的**最大值** ⇒ 「等到最晚结束的那一项，但一秒也不多等」。
  // ⛔ 这不是抬高字面量：cap 仍是「没声明界的项」的界（硬规则 4 推论二——一个只为今天这一例
  // 调大的数会在下一次换 kind 时又变成闸）。
  //
  // ⚠️ 取**最大值**而不是最小值（tasks/gap-meta-capfallback，实测读数见任务体）：聚合口径必须与
  // 「等到最晚结束的那一项」这个意图同向。取最小值时，**任何一个界更早的兄弟项**都会把整体压下去——
  // 包括①没声明界、只能回落到 cap 的那一项，②界**早已到期**（余量为负）的那一项；于是「一条 25 分钟的
  // meta 轮声明了 ~2 小时看门狗界」照样在 10 分钟 cap 上被放行，anchor 自刷新把仍在 during-criteria 的轮
  // 停掉（`drivers.meta.consecutiveFailedRounds=2`，最近两轮 not-evaluated）。最大值口径下，**每个在飞项
  // 都等到了它自己的上界**才算放行；所有项都到期/为负 ⇒ 整体 ⇒ 放行（`remainingMs <= 0` 那条不变）。
  // 有界性不变：每一项的上界都是有限的（声明的截止，或 cap），故整体上界有限（⛔ 无界推迟）。
  //
  // ⚠️ 派发轴保留它**既有的** `min(cap, 记录截止)`：那条 cap 行为是 drivers.yml 里写明的策略
  // （「与派发记录的 timeoutDeadlineMs 取更小者」），本轮不授权改它；例程轴之所以能越过 cap，是因为
  // 例程的界**本来就**由它自己的看门狗派生，而那个值合法地大于共享窗口。两条轴共用同一个窗口起点
  // （`since`）与同一条 cap 回落，⛔ 没有第二个字面量、也没有第二套推迟。
  const capFallback = Math.max(0, capRemaining);
  const bounds: number[] = [];
  if (storeInFlight) {
    let dispatchRemaining = input.capMs;
    for (const e of input.reading.entries) {
      const dl = e.record?.timeoutDeadlineMs;
      if (typeof dl === "number" && Number.isFinite(dl) && dl > 0) {
        dispatchRemaining = Math.min(dispatchRemaining, dl - input.nowMs);
      }
    }
    // 派发轴既有口径：窗口剩余与记录截止取更小者（记录无截止 ⇒ cap）。窗口已到期 ⇒ capRemaining ≤ 0。
    bounds.push(Math.min(capRemaining, dispatchRemaining));
  }
  if (routine && routineOk) {
    for (const e of routine.entries) {
      // residue 不推迟（承载进程已不在）；它与 live 的区别在读数里单列，⛔ 不在这里合并。
      if (e.state !== "live") continue;
      const dl = e.record?.watchdogDeadlineMs;
      bounds.push(typeof dl === "number" && Number.isFinite(dl) && dl > 0 ? dl - input.nowMs : capFallback);
    }
  }
  // 总体 = 各在飞项上界的**最大值**：「等到最晚结束的那一项」。⛔ 取最小值会让界更早的兄弟项
  // （含没声明界 ⇒ 回落 cap 的、含界已过期的）把一条声明了长界的轮压回 cap 之内。
  const remainingMs = bounds.length > 0 ? Math.max(...bounds) : capFallback;

  // ⚠️ `remainingMs <= 0` ⇒ 放行（接管兜底）。`deferSinceMs` 保留：读方仍能看到「这次推迟从何时开始」。
  if (remainingMs <= 0) return { defer: false, state: "released-budget", deferSinceMs: since, remainingMs };
  // 两轴同时在飞 ⇒ 报 `deferred-routine`（**点名**例程的那一态）：store 的条目数/分类计数仍在读数里
  // 单列，⛔ 不折成一个数。
  return {
    defer: true,
    state: routineInFlight ? "deferred-routine" : "deferred",
    deferSinceMs: since,
    remainingMs,
  };
}

/** 在飞例程里**最晚**的一条自己声明的截止（ISO）；没有任何一条声明 ⇒ null。
 *
 *  纯函数、⛔ 不做 IO：`routineBoundUntil` 只是把 `decideRefreshDefer` 已经用过的那个量**发布**出来
 *  （读数与判定同源，⛔ 不各自解析一遍载体——两份解析会漂移，且漂移只在「推迟该不该放行」上显形）。
 *  ⚠️ 是**最晚**而不是最早（tasks/gap-meta-capfallback）：判定取各在飞项上界的最大值 ⇒ 例程轴把 anchor
 *  按住的终点就是**最晚**那一条的界；发布最早那条会让读数说「推迟已在 X 结束」而判定仍在等 Y > X，
 *  正是上面那条「读数与判定同源」要防的漂移。 */
export function routineBoundUntilIso(routine: RoutineInflightReading | null | undefined): string | null {
  if (!routine || routine.status !== "ok") return null;
  let latest = 0;
  for (const e of routine.entries) {
    if (e.state !== "live") continue;
    const dl = e.record?.watchdogDeadlineMs;
    if (typeof dl === "number" && Number.isFinite(dl) && dl > 0 && dl > latest) latest = dl;
  }
  return latest > 0 ? new Date(latest).toISOString() : null;
}

// ── 停机等待的上界 = 派发记录自己声明的截止（gap-anchor-refresh-loses-inflight-worker-round）──────
//
// 缺陷（同一 Finding）：kind 循环在收到停机请求后，把**可脱钩**的在飞 worker 留给下一个循环，但
// **不可脱钩**的条目（机械 fan-in 已在跑）它必须等自己收尾。旧实现的等待上界是写死的
// `QUAY_ANCHOR_SHUTDOWN_GRACE_MS`（120s），而本仓库 suite 的墙钟是分钟级 ⇒ 宽限到期时 anchor 记一条
// `exiting anyway` 就退出，in-process 的循环与它正在整理的 fan-in 结果一起丢失；下一个循环只能把这条
// 派发当孤儿重跑 fan-in（`resumed orphan worker … step=ff/step=suite`）或把已做的工作再派一轮。
//
// 修法：等多久**不**由本文件另立一个字面量决定，而由这条派发记录**自己的** `timeoutDeadlineMs` 决定：
//   - 有声明截止 ⇒ 等待至少到那个时刻（与既有宽限取较晚者）；
//   - 记录存在但都**没有**声明截止（`timeoutDeadlineMs: 0`，SPEC §4④ 的「无超时」）⇒ 记录本身说
//     「这次工作没有声明的时间上界」⇒ 等它收尾（循环退出即 active 排空）。安全上界复用**既有**的
//     接管观察窗（`takeoverAbandonWatchMs`：接管者愿意等旧 anchor 多久）——超过它再等只会让旧 anchor
//     与接管者互相等死（零 anchor），那是比「这轮 fan-in 被推迟」更贵的失败。⛔ 不新写字面量。
//   - store 为空 / 读不懂 ⇒ 逐字沿用既有宽限（读不懂 ⛔ 不当作「无在飞」）。
// ⛔ `graceMs` 仍是原来那一个（env 可覆盖），它只是**下界**。
export type ShutdownWaitSource = "grace" | "dispatch-deadline" | "dispatch-no-deadline" | "store-not-evaluated";

export interface ShutdownWaitReading {
  /** 绝对截止时刻（epoch ms）。 */
  deadlineMs: number;
  source: ShutdownWaitSource;
  /** store 的条目数；null = 没读成（⛔ 不与「读到 0 条」同形）。 */
  entries: number | null;
  live: number | null;
  residue: number | null;
  /** 最晚声明的截止（epoch ms）；没有声明 ⇒ null。 */
  declaredDeadlineMs: number | null;
}

/** 停机等待的绝对截止（纯函数，⛔ 不做 IO）。`reading` 必须来自 `readDispatchStoreClassified`。 */
export function shutdownWaitReading(input: {
  graceMs: number;
  reading: DispatchStoreReading;
  stopRequestedAtMs: number;
  nowMs: number;
  /** 无声明截止时的安全上界（取**既有**接管观察窗，⛔ 不是新字面量；见函数头注释）。 */
  noDeadlineFallbackMs: number;
}): ShutdownWaitReading {
  const graceDeadline = input.stopRequestedAtMs + input.graceMs;
  if (input.reading.status !== "ok") {
    return { deadlineMs: graceDeadline, source: "store-not-evaluated", entries: null, live: null, residue: null, declaredDeadlineMs: null };
  }
  const base = {
    entries: input.reading.entries.length,
    live: input.reading.live,
    residue: input.reading.residue,
  };
  if (input.reading.entries.length === 0) {
    return { ...base, deadlineMs: graceDeadline, source: "grace", declaredDeadlineMs: null };
  }
  let declared: number | null = null;
  for (const e of input.reading.entries) {
    const dl = e.record?.timeoutDeadlineMs;
    if (typeof dl === "number" && Number.isFinite(dl) && dl > 0) {
      if (declared === null || dl > declared) declared = dl;
    }
  }
  if (declared === null) {
    // 有在飞派发、但没有任何一条声明截止 ⇒ 等它收尾；安全上界 = 既有接管观察窗（见头注释）。
    return {
      ...base,
      deadlineMs: Math.max(graceDeadline, input.stopRequestedAtMs + input.noDeadlineFallbackMs),
      source: "dispatch-no-deadline",
      declaredDeadlineMs: null,
    };
  }
  return {
    ...base,
    deadlineMs: Math.max(graceDeadline, declared),
    source: "dispatch-deadline",
    declaredDeadlineMs: declared,
  };
}

export interface AnchorOptions {
  root: string;
  /** 启动时的托管集合。缺省 = 盘上期望态；盘上也没有 ⇒ 全部六个（冷启动=全量，与旧 `drivers skill`
   *  逐个 start 的终态一致）。 */
  kinds?: DriverKind[];
  /** 接管的旧 anchor pid（源码自刷新用）：等它退出后再写 anchor.pid / 起循环，⛔ 不做双写。 */
  takeoverPid?: number | null;
  /** 事件循环层 respawn 的退避基准（秒，缺省 5，与旧 supervisor 的 --restart-delay 同值）。 */
  restartDelaySecs?: number;
  /** 同一错误签名**连续**抛出**超过**这个次数 ⇒ 该 kind 判为 `permanent-failure`（见 `nextKindFailure`）
   *  并停止本代 anchor 内的 respawn。缺省 = `kindFailureRepeatLimit()`（env
   *  `QUAY_ANCHOR_KIND_FAILURE_REPEAT_LIMIT` > 5）。`<= 0`/非数字 ⇒ 缺省（⛔ 不提供「关掉升级」的取值：
   *  那会让 gap-meta-kindrespawn 的形态重新变回静默）。 */
  kindFailureRepeatLimit?: number;
  /** 期望态 reconcile 周期（ms，缺省 500）。 */
  reconcileMs?: number;
  /** 测试缝：跑满 N 轮 reconcile 后停机退出（⛔ 生产不传 = 常驻）。 */
  maxReconcilePasses?: number | null;
  /** 日志落点覆盖（测试缝）；缺省 `<root>/<ANCHOR_LOG_REL>`。 */
  logFile?: string;
  /** 静默看门狗的上限（ms，见 `KIND_SILENCE_MS_DEFAULT`）。缺省 = `kindSilenceMs()`（env
   *  `QUAY_ANCHOR_KIND_SILENCE_MS` > 2h）。`<= 0` = 关闭（**只有**测试的负控制与运维 kill switch 这么传；
   *  ⛔ 生产不传 = 开着）。 */
  kindSilenceMs?: number;
  /** 测试缝：注入「遇到某 kind 的循环实现」的方式。缺省 = 动态 import 该 kind 的 driver 模块并调 main()。 */
  invokeKind?: (kind: DriverKind, root: string, runId: string, entry: AnchorDesiredEntry) => Promise<number>;
  /** 测试缝（与 `invokeKind`/`maxReconcilePasses` 同族）：替换 AC-184 自刷新的两个**副作用**——「本内核
   *  是否陈旧」的判定与「起替换 anchor」的 spawn。生产不传 ⇒ 走 `sourceWatch`/bundle 的真实判定与
   *  `spawnAnchor` 的真实 spawn（⛔ 不改产品行为，逐字）。
   *  ⚠️ 存在的理由：真实 spawn 会起一个 **detached** anchor 子进程，测试里收不干净；而自刷新的退出
   *  路径（`exitKind=self-refresh`）正是本任务要验的三条之一。 */
  selfRefresh?: {
    stale: () => boolean;
    spawnReplacement: () => { pid: number | null; error: string | null };
  };
}

/** 调用一个 kind 的**既有**常驻循环入口（同 argv 形态 ⇒ 同一条码路，⛔ 不复制判定逻辑）。
 *
 *  ⚠️ 动态 import 的目标是 `resolveKernelSibling` 解析出的**同一个绝对路径**——这样 `driver-runtime.ts`
 *  在**dev 树**上只有**一个**模块实例，`registerKindStop` 的登记表才与各 kind 看到的是同一张。
 *  ⛔ 不要给 import URL 加 `?t=` 之类的时间戳缓存破坏：那会加载第二份 driver-runtime，
 *  登记表随之分裂（停机信号发到一份、循环听的是另一份 ⇒ 停机静默失效）。源码推进的自刷新走
 *  **整个 anchor 重启**（见 maybeSelfRefresh），⛔ 不是模块级热重载。
 *
 *  ⛔⛔ **上面那条「同一个模块实例」在 shipped 产物上结构性不成立**（gap-per-kind-stop-is-in-memory-
 *  and-never-crosses-dist-bundles，实测 2026-10-14）：`driver-anchor.js` 与每个 `<kind>-driver.js`
 *  是各自独立的 esbuild bundle，各自内联一份 `driver-runtime` ⇒ 本 import 加载的 bundle 有它**自己**
 *  那张 KIND_STOP 表。⇒ per-kind 停机**不得**依赖本 import 的模块同一性，它走盘上通道
 *  （`kindStopProbe` → `.quay/anchor-kind-stops.json`）。本函数仍按同一路径 import（dev 树上那是
 *  零延迟快路径；shipped 上停机由盘上通道承接，两者**互补而非互斥**）。 */
async function invokeKindDefault(kind: DriverKind, root: string, runId: string, entry: AnchorDesiredEntry): Promise<number> {
  const spec = DRIVER_KINDS[kind];
  const sibling = resolveKernelSibling(spec.driver);
  if (!sibling) throw new Error(`driver-anchor: driver module not found for kind=${kind} (${spec.driver})`);
  const mod = (await import(pathToFileURL(sibling.path).href)) as { main?: (argv: string[]) => Promise<number> };
  if (typeof mod.main !== "function") throw new Error(`driver-anchor: ${spec.driver} exports no main()`);
  const argv = [
    process.execPath,
    spec.driver,
    ...driverArgvForKind(root, kind, {
      cap: entry.cap,
      interval: entry.interval,
      reconcileInterval: entry.reconcileInterval,
      pidFile: pidArgFile(root, kind),
      runId: entry.runId ?? runId,
    }),
  ];
  return await mod.main(argv);
}

// ── 同一错误签名的**有界升级**（gap-meta-kindrespawn）────────────────────────────────────────────
//
// 现场（meta-driver 机械采集，2026-12-18T09:12Z 起约 26h）：六个 kind 的环在**同一个模块链接错误**上
// 每 60s respawn 一次，直到 anchor 进程被整体重启才恢复；同一时段 AC-184 自刷新一次也没发生。
// 既有 respawn 路径只有两样东西——退避（`restartDelayMs * restarts`，封顶 60s）与一行日志：
// **没有上限、没有 cache-bust、也没有把「这个 kind 已经永久失败」写进任何盘上状态** ⇒ `ps` 看见 anchor
// 活着、`.quay/anchor.json` 的 `kinds` 里有它、日志每 60s 一行，而环实际什么都没做，26h 内没有消费者知道
//（硬规则 4b：日志不是读数面；「进程在 + 日志在写」与「这个 kind 在干活」同形）。
//
// 修法 = 在这条**既有** respawn 路径上加一个终局（⛔ 不新建并行重启机制，DoD 第 2 条）：
//   ① 同一条错误签名**连续**抛出超过 K 次 ⇒ 该 kind 判为 `permanent-failure`；
//   ② 记录发布进 `.quay/anchor.json` 的 `kindFailures`（**既有**回读面，⛔ 不新建 carrier：
//      新 carrier 要 co-land `.gitignore` + `docs/carrier-registry.json`，与本任务的判据无关）；
//   ③ 本代 anchor **不再 respawn 它**，reconcile 也不再拉起（否则「越界后停一会儿又被拉起」只是把
//      无上限换成慢周期，仍然无上限）；
//   ④ 恢复 = 人看清原因后重启 anchor（记录里的 `respawn:"halted"` 就是说这件事；⛔ 不自动整进程替换：
//      模块链接错误在**同一份 bundle** 上重启必然复现，只会把「静默 60s 一次」换成「静默整进程一次」，
//      而那正是本任务要消灭的形态）。
//
// ⚠️ 判据的边界（写出来是为了让下一个人知道它**不**管什么）：
//   · 「签名」= `name: 消息首行`（压空白、截断 240 字符）。带易变值（pid / 时间戳 / 随机后缀）的消息会
//     得到**不同**签名 ⇒ 不升级。这是有意的 fail-open：去数字/去时间戳的正则本身就是一个未被检验的
//     过滤器（硬规则 4b），宁可漏判也不把两个不同的故障合并成一个「升级」。
//   · 一次**返回**或一次**静默**都会中断「连续抛出」这一串（静默有自己的看门狗与判据，不是抛出）。
//   · 判据上界 K 是**分类阈值**（「这还算局部可恢复吗」），⛔ 不是资源阈值；它的取值只决定升级多早发生。

/** 同一错误签名连续抛出的缺省上限（K）。 */
export const KIND_FAILURE_REPEAT_LIMIT_DEFAULT = 5;

/** 签名的字符上限（截断面固定 ⇒ 「同一条错误」可比较）。 */
export const KIND_FAILURE_SIGNATURE_MAX_CHARS = 240;

/** 判据上界 K：env 覆盖 > 缺省。⛔ 未设置/空串/非数字/`< 1` 一律走缺省 —— `Number("") === 0` 的坑
 *  正是 `kindSilenceMs` 已经踩过的那一个（把「没给输入」解析成「明确要关掉」＝硬规则 3b 的形态）。 */
export function kindFailureRepeatLimit(env: NodeJS.ProcessEnv = process.env): number {
  const rawEnv = env.QUAY_ANCHOR_KIND_FAILURE_REPEAT_LIMIT;
  if (rawEnv === undefined || rawEnv.trim() === "") return KIND_FAILURE_REPEAT_LIMIT_DEFAULT;
  const raw = Number(rawEnv);
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : KIND_FAILURE_REPEAT_LIMIT_DEFAULT;
}

/** 一次失败的**签名**：`<name>: <消息首行>`（压空白、截断）。⛔ 不用 stack —— 栈里带行号/路径，
 *  同一故障在两次 bundle 之间就换签名，「连续同一错误」将永远数不到 2。 */
export function kindFailureSignature(error: unknown): string {
  const err = error as { name?: unknown; message?: unknown } | null;
  const name = typeof err?.name === "string" && err.name.trim() !== "" ? err.name.trim() : "Error";
  const msg = typeof err?.message === "string" ? err.message : String(error);
  const firstLine = msg.split("\n", 1)[0].replace(/\s+/g, " ").trim();
  return `${name}: ${firstLine}`.slice(0, KIND_FAILURE_SIGNATURE_MAX_CHARS);
}

/** 一个 kind 的失败读数（发布面 = `.quay/anchor.json` 的 `kindFailures[kind]`）。 */
export type KindFailureState = "repeating" | "permanent-failure";

export interface KindFailureRecord {
  kind: DriverKind;
  /** `repeating` = 还在计数（仍会 respawn）；`permanent-failure` = 已越界（本代 anchor 内 ⛔ 不再 respawn）。 */
  state: KindFailureState;
  signature: string;
  /** 同一签名**连续**抛出次数（换签名 ⇒ 1；一次返回/静默 ⇒ 清掉记录）。 */
  consecutive: number;
  /** 本代 anchor 的判据上界 K（如实写出，⛔ 不让读者去猜 env 的值）。 */
  limit: number;
  firstAt: string;
  lastAt: string;
  escalatedAt: string | null;
  /** ⛔ 与 `state` 不共用取值：`state` 是判定，这里是对应的**动作**（还会不会重起它）。 */
  respawn: "continuing" | "halted";
}

/** 一次 `nextKindFailure` 的结论。 */
export interface KindFailureStep {
  record: KindFailureRecord;
  /** 本步是否**首次**越界（升级只发生一次；之后再抛不会重复升级）。 */
  escalated: boolean;
}

/** 纯函数：把一次「抛错」累加进该 kind 的失败记录。⛔ 不写盘、不判定是否重起——那是调用方的事。
 *  `prev === null` = 本代 anchor 至今没记过这个 kind 的失败。 */
export function nextKindFailure(
  prev: KindFailureRecord | null,
  kind: DriverKind,
  error: unknown,
  input: { limit: number; nowMs: number },
): KindFailureStep {
  const signature = kindFailureSignature(error);
  const at = new Date(input.nowMs).toISOString();
  // `<= 0`/非有限 ⇒ 缺省（与 `kindFailureRepeatLimit` 同一取值规则）。
  const limit = Number.isFinite(input.limit) && input.limit >= 1 ? Math.floor(input.limit) : KIND_FAILURE_REPEAT_LIMIT_DEFAULT;
  const sameRun = prev !== null && prev.signature === signature;
  const consecutive = sameRun ? prev.consecutive + 1 : 1;
  const alreadyPermanent = prev !== null && sameRun && prev.state === "permanent-failure";
  const escalated = !alreadyPermanent && consecutive > limit;
  const state: KindFailureState = alreadyPermanent || escalated ? "permanent-failure" : "repeating";
  return {
    record: {
      kind,
      state,
      signature,
      consecutive,
      limit,
      firstAt: sameRun ? prev.firstAt : at,
      lastAt: at,
      escalatedAt: escalated ? at : sameRun ? prev.escalatedAt : null,
      respawn: state === "permanent-failure" ? "halted" : "continuing",
    },
    escalated,
  };
}

/** 逐 kind 失败记录的本代 anchor 内存正本 + 发布动作（`.quay/anchor.json` 的 `kindFailures`）。 */
interface KindRespawnContext {
  failures: Map<DriverKind, KindFailureRecord>;
  limit: number;
  /** 升级时**立刻**发布一次（生产 = `writeState()`）——⛔ 不只是等下一趟 reconcile：如果 anchor 在
   *  那一趟之前死掉，升级就只剩日志（正是本任务要消灭的形态）。 */
  publish: () => void;
}

/** 启动一个 kind 的常驻循环（含事件循环层错误边界 + 重启计数）。
 *
 *  §6.1 的对应关系，逐条可核：
 *    `独立错误边界`  每个 kind 一个 async 任务，循环体抛错被本任务的 try/catch 捕获 ⇒ ⛔ 不波及其余 kind
 *    `重启计数`      非预期返回/抛错 ⇒ 退避重启（计数只增不减，落在 anchor 日志里，⛔ 不静默）
 *    `一个外层 anchor` 只有本进程；⛔ 没有六个 supervisor
 *
 *  ⛔ 循环**正常结束**（`requestKindStop` 之后）不算「崩溃」，⛔ 不重启——否则 `stop --kind X` 会变成
 *  「停了又自己起来」，即 §6.9 不变式 1 的反面。
 *
 *  ⛔ **第三条重启判据（gap-meta-startkindtask）：静默。** 上面两条（返回 / 抛错）覆盖不了「循环 `await`
 *  一个**永不 settle** 的 promise」——挂死的是 await 本身，不是它的结果，于是既不返回也不抛错，而进程
 *  还活着：`ps` / pid 文件 / 本函数自己的 respawn 计数**全部与「一切正常」同形**（硬规则 4b/3b）。
 *  实测（meta-driver 机械采集，2026-12-04T14:41:32Z）：`drivers.quality.running=true` 而
 *  `.quay/quality-round.jsonl` 的最后一条记录停在 **2,050,717s（23.7 天）前**。
 *  ⇒ 每次 invoke 配一个**静默看门狗**：判据是该 kind 的**轮心跳载体**有没有推进（见 `startSilenceWatch`），
 *  ⛔ 不是「invoke 还没 settle」（健康常驻循环永不 settle）。超界 ⇒ 记一条具名 respawn 并重新 invoke，
 *  接在下面**既有**的退避/期望态判据上（⛔ 不新造第二条重启路径）。 */
function startKindTask(
  kind: DriverKind,
  opts: AnchorOptions,
  log: (line: string) => void,
  active: Map<DriverKind, KindTask>,
  respawnCtx: KindRespawnContext,
  entry: AnchorDesiredEntry = {},
): KindTask {
  const st = statePaths(opts.root, kind);
  const restartDelayMs = Math.max(1, opts.restartDelaySecs ?? 5) * 1000;
  const runId = `${DRIVER_KINDS[kind].runPrefix}-anchor`;
  const invoke = opts.invokeKind ?? invokeKindDefault;
  // 静默上限与轮询周期：轮询取 min(silenceMs/4, 5s)，下限 25ms（测试缝传小值时仍能在有限期限内察觉）。
  const silenceMs = opts.kindSilenceMs ?? kindSilenceMs();
  const silencePollMs = silenceMs > 0 ? Math.max(25, Math.min(Math.floor(silenceMs / 4), 5_000)) : 0;

  let stopRequested = false;
  // gap-per-kind-stop-is-in-memory-and-never-crosses-dist-bundles（Plan 步 2）：进程内停机登记的
  // **返回值必须承重**。`requestKindStop` 返回 false = 「本进程里没有该 kind 的登记」——它在 shipped
  // 产物上是**常态**（anchor 与每个 kind 各是一份 esbuild bundle，各自内联 driver-runtime ⇒ 两张
  // KIND_STOP 表），而旧代码把它丢弃 ⇒ 一次「停机请求从未到达任何循环」与「停机请求已送达」在 logs
  // 上**同形**（硬规则 3b 的同族）。kind 的真正停机改由**盘上**通道承接（`kindStopProbe`，读
  // `.quay/anchor-kind-stops.json`），所以这里只需**具名报一次**这个分层事实，⛔ 不每趟刷屏。
  let noControllerLogged = false;
  const stop = (by?: string): void => {
    stopRequested = true;
    // `by` 透传被停的那个 kind 的常驻循环：它的轮记录靠这一位回答「谁要求停的」（gap-meta-stopreading）。
    // ⛔ 不在这里补缺省：本函数有两类调用者（anchor 整体停机 / 期望态移除），各自的成因见调用点。
    if (!requestKindStop(kind, by) && !noControllerLogged) {
      noControllerLogged = true;
      log(
        `${ts()} anchor: kind=${kind} — requestKindStop() reached no in-process controller ` +
        `(the kind's loop runs from a separate module instance / esbuild bundle, so the KIND_STOP registry ` +
        `is not shared with this anchor). Per-kind stop on this kernel is carried by the on-disk channel ` +
        `${ANCHOR_KIND_STOPS_REL} (read by the kind's own resident loop); ⛔ this is not a failure of the ` +
        `stop request itself.`,
      );
    }
  };

  // `.quay/<prefix>.pid` = **anchor 的 pid**（六个 kind 一份一个 pid）。这正是「一个进程承载六个
  // kind」的诚实表示；AC-255 的判据读它并**按 pid 去重**，故六个 kind 只贡献 1 个存活进程。
  //
  // ⚠️ 写者分工**不变**（见 driverPidIsReadinessMarker）：`pidSelf=true` 的五个 kind 由**驱动自己**
  // 在进入常驻循环后写（`--pid-file` 指向同一个文件）⇒ 该文件仍然是「走到了自己的循环」这个**直接量**，
  // ⛔ 不能由 anchor 抢先预写（那会把「刚 spawn」伪装成「已就绪」——gap-driver-start-false-confirms-
  // unsettled-driver 的根因）。只有 `pidSelf=false`（worker：它的 --pid-file 是 in-flight 文件）才由
  // anchor 写 driver pid 文件——与旧 supervisor 的写者分工逐字相同。
  if (!DRIVER_KINDS[kind].pidSelf) {
    try {
      fs.writeFileSync(st.driverPidFile, `${process.pid}\n`, "utf8");
    } catch (e) {
      log(`${ts()} anchor: cannot write ${st.driverPidFile}: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  // 阶段 C：supervisor 退役 —— 残留的 supervisor pid 文件会让 `aliveness()` 报 stale_supervisor_pidfile。
  try {
    fs.rmSync(st.supervisorPidFile, { force: true });
  } catch { /* ignore */ }

  const done = (async (): Promise<void> => {
    let restarts = 0;
    for (;;) {
      const startedAt = Date.now();
      // 一次 invoke 的结局有三种：返回 / 抛错 / **静默**（见本函数头注释的第三条判据）。三者同形可比
      // ⇒ 用值判别，⛔ 不用 try/catch 把「静默」挤进异常路径（静默不是异常，它是「什么都没发生」）。
      let invoked: Promise<KindInvocationOutcome>;
      try {
        const pending = invoke(kind, opts.root, runId, entry);
        invoked = Promise.resolve(pending).then(
          (code) => ({ state: "returned" as const, code }),
          // 独立错误边界：一个 kind 的循环抛错 ⛔ 不带倒其余 kind（这就是 §6.1 用事件循环层边界换来的
          // 那部分隔离；⛔ 不声称它等于 OS 进程隔离——见 SPEC §6.1 的反面论证）。
          (error: unknown) => ({ state: "threw" as const, error }),
        );
      } catch (error) {
        // invoke **同步**抛（第一个 await 之前就抛）——保留旧行为的错误边界，⛔ 不让它逃出本任务。
        invoked = Promise.resolve({ state: "threw" as const, error });
      }
      const watch = silenceMs > 0 ? startSilenceWatch(opts.root, kind, silenceMs, silencePollMs) : null;
      const outcome: KindInvocationOutcome | KindSilenceOutcome = watch
        ? await Promise.race([invoked, watch.promise])
        : await invoked;
      watch?.cancel();

      if (outcome.state === "silent") {
        // 载体在本次 invoke 期间从未推进（或推进过、随后停止）且已超界 ⇒ 与「循环返回/抛错」同样是
        // **一次非预期结束**，走同一条既有 respawn 路径（同样的退避、同样的期望态判据、同样的计数）。
        log(
          `${ts()} anchor: kind=${kind} SILENT for ${outcome.silentForMs}ms ` +
          `(no round-carrier progress since ${outcome.sinceIso}` +
          `${outcome.progressed ? "" : " — NOT ONE carrier write during this invocation"}; ` +
          `carriers=[${outcome.present.join(",") || "none"}]` +
          `${outcome.newestCarrier ? `, newest=${outcome.newestCarrier} last_heartbeat_ts=${new Date(outcome.newestMs).toISOString()}` : ""}; ` +
          `limit=${silenceMs}ms) — abandoning this invocation and respawning it ` +
          `(event-loop respawn #${restarts + 1}, SPEC §6.1). ⚠️ the abandoned invocation cannot be cancelled ` +
          `from inside this process; if it ever settles it is logged and ⛔ restarts nothing`,
        );
        // 被放弃的那次若**之后**才结算：如实记一行（硬规则 3b —— 「静默后被重起」与「它后来又回来了」
        // 必须分开可见），⛔ 但它不触发任何重启（重启已由本趟接管）。
        invoked.then((late) => {
          if (late.state === "returned") {
            log(
              `${ts()} anchor: kind=${kind} the ABANDONED invocation (silent ${outcome.silentForMs}ms, respawned) ` +
              `returned code=${late.code} late after ${Date.now() - startedAt}ms — ignored (the respawned loop is the live one)`,
            );
          } else {
            log(
              `${ts()} anchor: kind=${kind} the ABANDONED invocation (silent ${outcome.silentForMs}ms, respawned) ` +
              `THREW late after ${Date.now() - startedAt}ms: ${late.error instanceof Error ? `${late.error.message}\n${late.error.stack ?? ""}` : String(late.error)}`,
            );
          }
        });
      } else if (outcome.state === "returned") {
        log(`${ts()} anchor: kind=${kind} loop returned code=${outcome.code} after ${Date.now() - startedAt}ms`);
      } else {
        log(`${ts()} anchor: kind=${kind} loop THREW after ${Date.now() - startedAt}ms: ${outcome.error instanceof Error ? `${outcome.error.message}\n${outcome.error.stack ?? ""}` : String(outcome.error)}`);
      }
      // ── 同一错误签名的**有界升级**（见本函数上方那一节）：先计数、再判是否越界 ─────────────────────
      // ⛔ 顺序是承重的：只有「抛错」才累加同一签名的连续串；一次**返回**或一次**静默**都会中断它
      //    （静默有自己的看门狗与判据，不是抛出；把两种故障合并计数会让两种成因同形）。
      // ⛔ 失败动作必须发生在下面既有的「期望态/停机」判据**之前**还是之后？——之前：越界是终局，
      //    即便期望态仍要它，本代 anchor 也不再 respawn（这正是「无上限」被拿掉的地方）。
      if (outcome.state === "threw") {
        const step = nextKindFailure(respawnCtx.failures.get(kind) ?? null, kind, outcome.error, {
          limit: respawnCtx.limit,
          nowMs: Date.now(),
        });
        respawnCtx.failures.set(kind, step.record);
        if (step.escalated) {
          const r = step.record;
          log(
            `${ts()} anchor: kind=${kind} PERMANENT FAILURE — the SAME error signature threw ${r.consecutive} ` +
            `consecutive time(s) (limit=${r.limit}; first at ${r.firstAt}, last at ${r.lastAt}) ⇒ respawn HALTED ` +
            `for this anchor generation. signature="${r.signature}"; published as ` +
            `.quay/anchor.json kindFailures.${kind} {state:"permanent-failure", respawn:"halted", consecutive:${r.consecutive}, limit:${r.limit}} ` +
            `— ⛔ this anchor will NOT restart it again (a bounded escalation, not another backoff cycle). ` +
            `Recovery: fix the cause, then restart the anchor (quay driver restart).`,
          );
          // 立刻发布一次（⛔ 不等下一趟 reconcile：本进程若在这一趟之前死掉，升级就只剩日志）。
          try { respawnCtx.publish(); } catch { /* 发布失败不改变「已判永久失败」这件事；日志行已在 */ }
          break;
        }
      } else {
        // 中断「连续同一签名抛出」这一串（⛔ 不是「失败清零」——静默与返回各有自己的判据）。
        respawnCtx.failures.delete(kind);
      }
      // 期望态里已经不要它了（stop / drain 到终态）⇒ 正常收尾，⛔ 不重启。
      const wanted = readDesired(opts.root)?.kinds ?? [];
      if (stopRequested || !wanted.includes(kind)) break;
      restarts += 1;
      const delay = Math.min(restartDelayMs * restarts, 60_000);
      log(`${ts()} anchor: kind=${kind} restarting in ${delay}ms (event-loop respawn #${restarts}, SPEC §6.1)`);
      await new Promise<void>((r) => setTimeout(r, delay));
      if (stopRequested || !(readDesired(opts.root)?.kinds ?? []).includes(kind)) break;
    }
    // 收尾：摘掉本 kind 的 pid 文件 —— 留着会让「已经在跑」与「已经停了」同形（硬规则 3b）。
    try { fs.rmSync(st.driverPidFile, { force: true }); } catch { /* ignore */ }
    active.delete(kind);
    // ⛔ 两种结束分开可见（硬规则 3b）：`permanent-failure` 下它离开 `kinds` **不是**「操作员停的」，
    //    也不是「正常收尾」——`kindFailures` 是把它与那两者区分开的唯一读数。
    const perm = respawnCtx.failures.get(kind);
    log(
      `${ts()} anchor: kind=${kind} loop stopped` +
      (perm?.state === "permanent-failure" ? ` (halted: permanent-failure, consecutive=${perm.consecutive}, limit=${perm.limit})` : ""),
    );
  })();

  const task: KindTask = { stop, done };
  active.set(kind, task);
  log(`${ts()} anchor: kind=${kind} loop started (pid=${process.pid})`);
  return task;
}

// ── 接管等待预算（D2）与接管异常载体（D3） ─────────────────────────────────────────────────────────
//
// 现场（2026-09-18，全部从 `.quay/anchor.log` 与代码读出，⛔ 非推断）：stop 请求 15:33:25 → 旧 anchor
// **233s 后**才退出（`anchor: exited` 15:37:18），而接管者的等待预算是 `shutdownGraceMs + 60_000`
// = 180s ⇒ 15:36:20 `REFUSING to start`，随后替换进程退出、旧 anchor 也退出 ⇒ **零 anchor 27 分钟**
// （直到人手工重启 drivers）。三个缺陷在本段收口：
//   D1 `!stopping` 闸（见 reconcile 的起分支）：停机后⛔ 不再拉起任何 kind ⇒ 旧 anchor 真的会排空。
//   D2 预算从**旧 anchor 的真实最坏退出**派生，⛔ 不是 `grace + 60_000`——后者在 grace ≥ 60s 时
//      **恰好等于**最坏退出时间（不是一个**超过**它的上界）⇒ 一次「正确但慢」的交接被判为失败。
//   D3 「放弃」不再是**终态**：超预算只把这次交接**标成异常**并**继续等**旧 pid 退出；旧 pid 一死就
//      接管（那时双派发在结构上不可能——旧进程已经不在）。真的等不到（观察窗内旧 pid 始终不退）才
//      放弃，且必须留下**机器可读**的记录，⛔ 不是只打一行日志。

/** 旧 anchor 的**真实最坏退出时间**（ms）= 有界停机宽限 `shutdownGraceMs` 本身。
 *
 *  ⚠️ 这里**曾经**还有一个 `+ Math.min(60_000, grace)` 项（收尾循环那句「等循环收尾」）。它随
 *  gap-anchor-grace-exceeded-exit-waits-another-60s-widening-every-takeover-gap 一起**下线**了，
 *  理由不是「它不准」而是「它已经不存在」：那段收尾等待**只在宽限未被判超时的退出路径上还有意义**，
 *  而宽限超时那条 break 的判据本身就是「这些循环不会收尾」——为它们再等 `min(60s, 宽限)` 是自相矛盾，
 *  且实测**几乎必然跑满**（在飞 worker 的 `--timeout` 缺省 0 ⇒ `running.length === 0` 永不成立）。
 *  ⇒ 现在宽限超时**直接退出**，⛔ 不再有第二段等待；预算里那个项随之下线（硬规则 5b：预算与等待是
 *  同一个事实的两处写法，⛔ 不能只改一处，否则预算替一个已经不存在的等待留预算）。
 *  ⚠️ 「宽限到点」到「下一趟 reconcile 察觉」的那个 tick 由 `takeoverBudgetMs` 的 `+ reconcileMs`
 *  项承担，⛔ 不在本函数里重复计入（否则是同一段延迟算两遍）。
 *  ⚠️ 它是**代码里那段有界等待的上界**，⛔ 不是「这个进程一定会在此时刻前退出」的保证——调度抖动可以
 *  让 reconcile 的 500ms 定时器晚到几十秒（2026-09-18 实测：宽限 120s 的那段实际走了 162s）。正因为
 *  这一点，D3 必须让「超预算」可继续，⛔ 不能靠把余量调大来掩盖。
 *  ⚠️ **换代期间**（旧 anchor 跑的还是修复前的内核 ⇒ 它仍会白等 `min(60s, 宽限)`）超预算正是 D3 那条
 *  「继续等、旧 pid 一死就接管」的路，⛔ 不是失败。 */
export function oldAnchorWorstExitMs(shutdownGraceMs: number): number {
  return Math.max(0, shutdownGraceMs);
}

/** 超预算的余量（ms）：覆盖「停机请求被察觉」的最坏延迟（≤ reconcileMs）与收尾清理。
 *  ⚠️ 这是**分类阈值**（「这还算一次正常交接吗」），⛔ **不是**接管与否的分界——超过它只是把交接
 *  标成异常并继续等（D3）。故它的取值 ⛔ 不影响正确性，只影响异常被记下的早晚。 */
export const TAKEOVER_MARGIN_MS = 20_000;

/** 接管等待预算（ms）= 旧 anchor 的真实最坏退出 + 察觉延迟 + 余量。
 *  `QUAY_ANCHOR_TAKEOVER_BUDGET_MS` 覆盖（测试缝/运维；⛔ 不是「不设限」的替代表达，见硬规则 4 推论二）。 */
export function takeoverBudgetMs(shutdownGraceMs: number, reconcileMs: number): number {
  const override = Number(process.env.QUAY_ANCHOR_TAKEOVER_BUDGET_MS ?? "");
  if (Number.isFinite(override) && override > 0) return override;
  return oldAnchorWorstExitMs(shutdownGraceMs) + Math.max(0, reconcileMs) + TAKEOVER_MARGIN_MS;
}

/** 超预算之后**继续观察**旧 pid 的上限（ms，缺省 30 分钟）。
 *  等满仍在 ⇒ 放弃启动并留痕：旧 anchor 彻底卡死时接管不可能安全（双派发比「晚一点接管」贵得多）。 */
export function takeoverAbandonWatchMs(): number {
  const raw = Number(process.env.QUAY_ANCHOR_TAKEOVER_ABANDON_WATCH_MS ?? "");
  return Number.isFinite(raw) && raw > 0 ? raw : 1_800_000;
}

/** 接管异常的**机器可读**载体：`.quay/anchor-takeover.json`。
 *
 *  ⛔ **刻意不复用 `.quay/anchor.json`**：那个文件由**在任 anchor 每趟 reconcile 重写一次**（见
 *  driver-runtime `readAnchorState` 的注释）⇒ 接管者在等待期写进去的记录会在 500ms 内被覆盖，
 *  「写了」与「没写」同形（硬规则 3b）。本文件只由**接管者**写，故外部读得到。
 *  ✅ 同一个记录经 `writeState()` 的 `takeover` 字段**出现在 `.quay/anchor.json` 上**——那是 manager/
 *  外层已经在读的面（与 `bundle` 字段同形）⇒ 本条读数有既有消费者，⛔ 不是只给 fixture 看的。
 *  ⛔ state 三态互斥、且「无此文件」= 干净交接（或根本没有接管），四者**不共用取值**：
 *    takeover-abandoned          超预算但旧 pid 仍在——本进程还在等，旧 pid 一死即接管
 *    taken-over-after-abandon    旧 pid 已死、本进程已接管（异常已收敛）
 *    takeover-abandoned-gave-up  观察窗内旧 pid 始终不退——本进程放弃启动并退出（双派发硬闸）
 *  读方若要判「异常此刻仍在进行中」，须同时 `kill -0` 记录里的 `pid`（进程被 SIGKILL 时记录会留在盘上，
 *  ⛔ 与「正在等」同形）。 */
export const ANCHOR_TAKEOVER_REL = ".quay/anchor-takeover.json";
export type TakeoverState = "takeover-abandoned" | "taken-over-after-abandon" | "takeover-abandoned-gave-up";
export interface TakeoverRecord {
  state: TakeoverState;
  /** 写这条记录的进程（= 接管者）。 */
  pid: number;
  /** 在等的旧 anchor pid。 */
  waitingOn: number;
  budgetMs: number;
  waitedMs: number;
  at: string;
}

function takeoverRecordFile(root: string): string {
  return path.join(root, ANCHOR_TAKEOVER_REL);
}

// ── ATOMIC START CLAIM (tasks/gap-anchor-polling-git-fork-storm AC4) ─────────────────────────────
// WHY: the "another anchor is live" guard reads `.quay/anchor.pid` and then WRITES it — a
// read-then-write window. Two anchors starting within the same instant both read "no incumbent" and
// both start; from then on they coexist silently (the finding measured exactly that on the live host:
// two anchors on ONE root, with no reading that said so — 硬规则 3b's forbidden shape).
// `O_EXCL` on a dedicated lockfile is the atomic half: the kernel makes exactly one creator win.
// The loser REFUSES BY NAME (the holder's pid is logged) instead of quietly running alongside.
//
// ⛔ The lock is NOT the anchor's liveness proof — `anchor.pid` + `pidAlive` remain the authoritative
// pair (and the guard above still runs). This closes ONLY the simultaneous-start race; a stale lock
// left by a crashed starter is stolen once its holder is dead, so it can never wedge a restart.
//
// ── THE SECOND DEFECT (tasks/gap-meta-claimanchorstartlock) ────────────────────────────────────────
// The first version of this claim had TWO ways to turn a dead-holder lock into a permanent wedge, and
// the live host hit both at once (2026-12-29 — `drivers.meta` running=false staleSecs=13062 while the
// other five kinds read 12-60s; `.quay/anchor.log` shows every replacement start refusing with
// `another anchor is racing for this root` for 2h50m, i.e. `reason==="contended"`):
//   ① TORN READ. `openSync("wx")` then `writeSync(<pid>)` is NOT atomic: between the create and the
//      write the file exists and is EMPTY. A concurrent starter read that empty file, called it
//      "no holder" (= stale), `rm`'d it and retried — deleting the winner's just-taken lock. Every
//      starter in a storm did that to every other one.
//   ② RETRY-ONCE LIVELOCK. "Stale ⇒ clear it and retry ONCE, then refuse as contended" is sound only
//      when the cleared lock is the one you judged. Under N simultaneous starters each clear is
//      immediately followed by someone else's create, so the single retry loses the race, and the
//      answer is a REFUSAL that looks like "someone else is running" (硬规则 3b: 与「有活着的 anchor」
//      同形) while in fact NOBODY is running.
// The fix keeps the same single lock file and the same contract (exactly one winner, losers refuse by
// NAME), and removes both mechanisms:
//   • the pid travels WITH the name — create via `link(2)` of a pre-written temp file, so a lock file
//     that exists always has content (no torn-read window). Filesystems without hard links fall back
//     to `O_EXCL`+write, and then "empty" is treated as *not-yet-written*, never as *ownerless*.
//   • a stale lock is stolen by ONE atomic `rename(2)` to a private tombstone, and the stealer then
//     verifies the thing it moved is the very object it judged stale (inode + content). A mismatch
//     means it displaced a fresher lock, and it puts that lock back instead of deleting it.
//   • the loop is bounded but generous (default 64 rounds): each round either wins or names a LIVE
//     holder, so `contended` is no longer the normal answer to a storm — it is reserved for a lock
//     that keeps flipping between non-live contents for the whole budget (a genuinely broken root).
// ⚠️ 残余窗口（诚实记录，⛔ 不假装没有）：steal 的「移走」与「放回」不是同一个原子步。若 A 判定 stale
// 之后、A 的 `rename` 之前，B 恰好完成了自己的 steal+create，A 移走的就是 B 那份活锁；此时若又有 Q
// 在 A 的「移走→放回」之间成功 create，A 的放回拿到 EEXIST，B 与 Q 会各自认为自己持锁。要出现它，
// 需要两个 starter 把整个 steal+create 塞进另一个 starter 的读→rename 的微秒级空档，且第三个 starter
// 再塞进 rename→link 的空档——比本函数要防的双派发窄一个数量级，且属「两个 anchor 同时起来」的那类
// 事故，仍有上层 `anchor.pid` 硬闸兜。可在有 `renameat2(RENAME_NOREPLACE)` 绑定的平台上彻底消除。
export const ANCHOR_START_LOCK_REL = ".quay/anchor-start.lock";

export function anchorStartLockFile(root: string): string {
  return path.join(root, ANCHOR_START_LOCK_REL);
}

/** 一次 claim 的判据上界（create/steal 轮数）。
 *  ⚠️ 它不是「等多久」的旋钮：在下面的协议里每一轮要么赢、要么点名一个**活着**的 holder，
 *  故 2 轮已足够正确性；这个预算只是让「路径被反复换成无主内容」的坏盘不至于无限自旋（硬规则 4
 *  推论二：给的是真上界，不是「本机等价于无限制」的字面值）。 */
export function anchorStartClaimAttempts(): number {
  const raw = Number(process.env.QUAY_ANCHOR_START_LOCK_ATTEMPTS ?? "");
  return Number.isFinite(raw) && raw >= 1 ? Math.floor(raw) : 64;
}

export type AnchorStartClaim =
  | { ok: true; holder: number }
  /** `held` = a LIVE holder (pid named); `contended` = the lock kept changing to non-live content
   *  for the whole bounded budget (never a normal storm outcome after this fix); `unwritable` = the
   *  root cannot take part at all (missing dir / read-only / no write permission). */
  | { ok: false; holder: number | null; reason: "held" | "contended" | "unwritable" };

/** 同步睡 ms（`Atomics.wait` 在一个永不 notify 的 SharedArrayBuffer 上；同 driver-runtime 的写法）。 */
function sleepSync(ms: number): void {
  if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** 锁文件在一次 `open(2)` 下的快照。`pid: null` = 文件存在但读不出 pid（写了一半的残留 / 手改）。
 *  ⛔ 它与「无主」不是一回事：`null` 只说明**没有可信的持有者读数**，删不删由调用方按协议判。 */
interface LockSnapshot {
  pid: number | null;
  ino: number;
}
type LockRead =
  | { state: "absent" }
  | { state: "unreadable" }
  | { state: "present"; snap: LockSnapshot };

function readLockSnapshot(file: string): LockRead {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    const st = fs.fstatSync(fd);
    const raw = fs.readFileSync(fd, "utf8").trim();
    return { state: "present", snap: { pid: /^\d+$/.test(raw) ? Number(raw) : null, ino: st.ino } };
  } catch (e) {
    return (e as { code?: string } | null)?.code === "ENOENT" ? { state: "absent" } : { state: "unreadable" };
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* already gone */ } }
  }
}

/** 建立锁：内容先落在私有临时文件里，再用 `link(2)` 把它挂到锁名上。
 *  WHY：`open(wx)` + `write` 有一个「名字已在、内容还没写」的窗口，并发读方看到空文件（见头注释 ①）。
 *  `link` 与 `open(wx)` 一样是"存在则不成功"的原子创建，但名字一出现内容就已经完整。
 *  @returns `true` = 本进程成为 holder；`false` = 锁已存在（别人的）。 */
function createLockAtomically(file: string, pid: number): boolean {
  const tmp = `${file}.new.${pid}.${process.hrtime.bigint().toString(36)}`;
  fs.writeFileSync(tmp, `${pid}\n`, "utf8");
  try {
    fs.linkSync(tmp, file);
    return true;
  } catch (e) {
    const code = (e as { code?: string } | null)?.code;
    if (code === "EEXIST") return false;
    if (code === "EPERM" || code === "ENOTSUP" || code === "ENOSYS" || code === "EXDEV") {
      // 无硬链接的文件系统：退回 O_EXCL + 立即写入。此时头注释 ① 的窗口**存在**——故读方必须把
      // 「空」当作「尚未写完」而不是「无主」（`claimAnchorStartLock` 的空内容分支就是这么做的）。
      let fd: number | null = null;
      try {
        fd = fs.openSync(file, "wx");
        fs.writeSync(fd, `${pid}\n`);
        return true;
      } catch (e2) {
        if ((e2 as { code?: string } | null)?.code === "EEXIST") return false;
        throw e2;
      } finally {
        if (fd !== null) { try { fs.closeSync(fd); } catch { /* already gone */ } }
      }
    }
    throw e;
  } finally {
    try { fs.rmSync(tmp, { force: true }); } catch { /* best effort */ }
  }
}

type StealOutcome =
  /** 移走的正是刚判死的那个对象，锁名现已空出 ⇒ 下一轮 create。 */
  | "stolen"
  /** 锁名已不在（别人先移走/释放了）⇒ 下一轮重读。 */
  | "raced"
  /** 移走的是**更新的**一份锁（别人在我们读→移之间换过代）⇒ 已尝试放回原处并让位。 */
  | "displaced";

/** 原子地偷走一份判为 stale 的锁：`rename` 到私有 tombstone，再核对 tombstone 就是刚快照的那个对象。
 *  ⛔ 不能像旧实现那样 `rm(file)`：`rm` 按**路径**删，而路径在「读」与「删」之间可能已被别人换成了
 *  一份刚建立、pid 活着的锁 —— 那样删掉的是别人的声明，正是本次事故里所有 starter 互相踩踏的形态。 */
function stealLockAtomically(file: string, stale: LockSnapshot, selfPid: number): StealOutcome {
  const tomb = `${file}.stale.${selfPid}.${process.hrtime.bigint().toString(36)}`;
  try {
    fs.renameSync(file, tomb);
  } catch (e) {
    if ((e as { code?: string } | null)?.code === "ENOENT") return "raced";
    throw e;
  }
  let movedIno = -1;
  let movedPid: number | null = null;
  try {
    movedIno = fs.statSync(tomb).ino;
    const raw = fs.readFileSync(tomb, "utf8").trim();
    movedPid = /^\d+$/.test(raw) ? Number(raw) : null;
  } catch { /* 读不到 ⇒ 按「不是那个对象」处理，走放回 */ }
  if (movedIno === stale.ino && movedPid === stale.pid) {
    try { fs.rmSync(tomb, { force: true }); } catch { /* best effort */ }
    return "stolen";
  }
  // 放回**先于**任何后续动作（硬规则 7 的同源：不要等「后面再补」——「后面」= 别人已经在这个空档里
  // create 成功了）。`link` 是"不存在才建立"，故绝不会覆盖别人此刻的锁；代价是若空档已被占用，
  // 恢复做不到（头注释的残余窗口），此时我们仍然让位（⛔ 不自称持有）。
  try { fs.linkSync(tomb, file); } catch { /* 空档已被别人占用 */ }
  try { fs.rmSync(tomb, { force: true }); } catch { /* best effort */ }
  return "displaced";
}

/** Try to become THE starter for `root`. Exactly one starter can return `ok:true`; every other one
 *  either names a LIVE holder (`held`, with its pid) or reports a genuinely unusable root
 *  (`unwritable`) — a dead holder's lock can never answer "someone else is racing" (see the header
 *  comment's ① ② and `anchorStartClaimAttempts`). */
export function claimAnchorStartLock(
  root: string,
  selfPid: number = process.pid,
  isAlive: (pid: number) => boolean = pidAlive,
): AnchorStartClaim {
  const file = anchorStartLockFile(root);
  const attempts = anchorStartClaimAttempts();
  let lastHolder: number | null = null;
  let emptySightings = 0;
  for (let attempt = 0; attempt < attempts; attempt++) {
    // 第一轮不睡（正常路径零代价）；被抢/被换代之后才让一小步，避免 N 个 starter 以同一节拍互相踩。
    if (attempt > 0) sleepSync(2);
    let created: boolean;
    try {
      created = createLockAtomically(file, selfPid);
    } catch {
      return { ok: false, holder: null, reason: "unwritable" };
    }
    if (created) return { ok: true, holder: selfPid };

    const read = readLockSnapshot(file);
    if (read.state === "unreadable") return { ok: false, holder: null, reason: "unwritable" };
    if (read.state === "absent") continue; // released / moved away under us ⇒ retry now
    const { snap } = read;
    if (snap.pid !== null) {
      lastHolder = snap.pid;
      if (snap.pid !== selfPid && isAlive(snap.pid)) return { ok: false, holder: snap.pid, reason: "held" };
    } else if (++emptySightings === 1) {
      // 首次看到「有名字、没内容」：这既可能是崩溃残留，也可能是**此刻正在写**的一次 create
      // （无硬链接文件系统上的 `O_EXCL`+write 回退路径）。先让一整轮再看——⛔ 不在第一眼就判死，
      // 否则就把 ① 的形态从「读方判死」搬进了「偷锁方判死」。
      continue;
    }
    // Stale by one of three readings: the recorded holder is dead; the lock carries our own pid from
    // an earlier failed start of this process; or there is no readable pid at all (torn leftover from
    // an older kernel, verified by a second sighting above). All three are cleared the SAME atomic
    // way, and "this round did not win" is never an answer — every outcome loops back to a re-read.
    try {
      stealLockAtomically(file, snap, selfPid);
    } catch {
      return { ok: false, holder: null, reason: "unwritable" };
    }
  }
  // Exhausted the budget: the lock kept flipping between non-live contents. `holder` carries the last
  // pid actually observed (null = never saw a readable one) — ⛔ 不把它说成 `held`：那个 pid 已判死。
  return { ok: false, holder: lastHolder, reason: "contended" };
}

/** Release the start claim — ONLY if we are the holder (a stale-claim steal by another process must
 *  never be undone by us on the way out). */
export function releaseAnchorStartLock(root: string, selfPid: number = process.pid): void {
  const file = anchorStartLockFile(root);
  try {
    const raw = fs.readFileSync(file, "utf8").trim();
    if (Number(raw) === selfPid) fs.rmSync(file, { force: true });
  } catch { /* absent / unreadable ⇒ nothing of ours to release */ }
}

function writeTakeoverRecord(root: string, rec: TakeoverRecord): void {
  try {
    // 同一份原子写（硬规则 5b：`writeState` 不是本文件唯一的回读面载体写入点）。本处曾是裸
    // `fs.writeFileSync` ⇒ 接管期间的并发读者可看到半写/零长度的 `.quay/anchor-takeover.json`。
    writeJsonAtomic(takeoverRecordFile(root), rec);
  } catch { /* 回读面写失败不致命：日志行仍在（⛔ 但也不假装写成了） */ }
}

/** 读接管异常记录。缺 / 不可解析 ⇒ null。
 *  ⚠️ 这里「没有」与「读不懂」共用 null 是**可接受**的：本条读数**不触发任何动作**（只被展示），
 *  ⛔ 与 bundle 那类要动作的判定不同（那种形态必须给「未评估」独立取值，硬规则 3b）。 */
export function readTakeoverRecord(root: string): TakeoverRecord | null {
  try {
    const o = JSON.parse(fs.readFileSync(takeoverRecordFile(root), "utf8")) as { state?: unknown };
    return typeof o?.state === "string" ? (o as TakeoverRecord) : null;
  } catch { return null; }
}

// ── 接管时对「启动集合」的交叉核对（gap-anchor-takeover-silently-narrows-hosted-kinds-against-stale-desired-state）──
//
// 现场（2026-10-13，本 coordinator 自己的生产动作，逐字见任务体）：`--takeover <pid>` 是**唯一**一条
// anchor 存活时换内核的路径，它不传 `--kinds` ⇒ 落到 `readDesired(root)?.kinds` —— 一个**可变**文件：
// 任何更早的 `stop`/`drain`/`start` 都写过它，没有过期时刻，也没有任何东西拿它与「旧 anchor 此刻
// **实际**在托管什么」核对。实测：`anchor-desired.json` 在 **93 分钟前**被一次未完成的诊断
// `stop --kind worker` 写掉了 worker；接管那一刻，旧 anchor（pid 2919772）正在托管全部四个 kind。
// 新 anchor 的启动行 `kinds=[promotion,outer,goal]` —— **worker 静默缺席**、零告警；直到操作者自己看见
// 那行、手工 `quay driver start --kind worker` 为止（约 36s）。盯得不那么紧的交接里，这条缺口**完全
// 没有报警**（`driver status` 的 `declaration=not-declared` 是一个**诚实**的读数，但它只是回读，不会
// 主动说出「kind 集合相对一行日志之前**收窄**了」）。
//
// 修法（Plan 步 1）：接管时用 `--takeover <pid>` 读旧 anchor **最后发布的** `.quay/anchor.json.kinds`
// —— 那是「此刻实际在跑什么」的**直接量**（硬规则 4b），与可变的期望态相互独立。比对，不同则具名告警。
// ⚠️ 必须在等待旧 pid 退出**之前**取：旧 anchor 正常收尾会删掉 `.quay/anchor.json`（本文件末尾），
//    等完再读只剩「没有这份快照」。
//
// ⛔ **只告警、不自动补拉**（Plan 步 2 的裁定）：`declaration=stopped-explicitly` 是一个**正确**的取值
//    —— 操作员可能**就是要**停掉那个 kind（那正是 `updateDesired` 落停机记录的那条路）。自动补拉会把
//    一次「有意停机」翻成「又跑起来了」，那是比这条缺口更坏的默认。⇒ warn-only；名字里的
//    `dropped` 就是**静默收窄**的那一批，告警必须点名它们。

/** 旧 anchor 最后发布的实际托管集合的**三态**读数（硬规则 3b：⛔ 「没核对成」不得与「核对过、一致」同形）。
 *  `read` 的两个前提缺一不可：文件可读可解析**且**其 `pid` 就是 `--takeover` 点的那个 pid —— 否则那份
 *  快照不是「旧 anchor 托管了什么」，而只是某个别人的陈旧回读面（拿它比对会**捏造**一条告警）。 */
export type TakeoverHostedSnapshot =
  | { state: "read"; kinds: DriverKind[] }
  | { state: "not-evaluated"; reason: "missing" | "unreadable" | "malformed" | "pid-mismatch" };

export function readTakeoverHostedSnapshot(root: string, takeoverPid: number): TakeoverHostedSnapshot {
  const r = readAnchorStateDetailed(root);
  if (!r.ok) return { state: "not-evaluated", reason: r.reason };
  if (r.pid !== takeoverPid) return { state: "not-evaluated", reason: "pid-mismatch" };
  return { state: "read", kinds: r.kinds };
}

/** 「旧 anchor 实际托管集合」与「接管者将要启动的集合」的差集。
 *  `dropped` = 旧 anchor 在跑、接管后**不再起**的 kind —— **静默收窄**的就是这一批，告警必须点名。
 *  `added`   = 接管者将起、旧 anchor 当时没在跑的 kind（相对先前是新增，也如实报出）。
 *  ⛔ 顺序按 `KNOWN_KINDS`（⛔ 不按字典序）：日志行的可读性由声明的 kind 顺序定，⛔ 别让它随实现漂移。 */
export function takeoverKindDivergence(
  prevHosted: readonly DriverKind[],
  nextInitial: readonly DriverKind[],
): { dropped: DriverKind[]; added: DriverKind[] } {
  const prev = new Set(prevHosted);
  const next = new Set(nextInitial);
  const order = (a: DriverKind, b: DriverKind): number => KNOWN_KINDS.indexOf(a) - KNOWN_KINDS.indexOf(b);
  return {
    dropped: [...prev].filter((k) => !next.has(k)).sort(order),
    added: [...next].filter((k) => !prev.has(k)).sort(order),
  };
}

/** 接管时的告警行；⛔ 没差异 ⇒ `null`（不加噪）。**warn-only**：本函数只产出这一行，⛔ 不启动任何 kind。 */
export function takeoverKindsWarning(
  prevHosted: readonly DriverKind[],
  nextInitial: readonly DriverKind[],
  takeoverPid: number,
): string | null {
  const { dropped, added } = takeoverKindDivergence(prevHosted, nextInitial);
  if (dropped.length === 0 && added.length === 0) return null;
  const parts: string[] = [];
  if (dropped.length > 0) {
    parts.push(
      `${dropped.join(",")} NOT started — the takeover kind set (from ${ANCHOR_DESIRED_REL}, a MUTABLE file ` +
      `written by any earlier start/stop/drain, with no expiry) is narrower than what pid=${takeoverPid} was actually hosting`,
    );
  }
  if (added.length > 0) parts.push(`${added.join(",")} newly started (pid=${takeoverPid} was not hosting them)`);
  return (
    `WARNING takeover kind set differs from the old anchor's hosted set — starting=[${nextInitial.join(",")}] ` +
    `hosted=[${prevHosted.join(",")}]: ${parts.join("; ")}. ` +
    `No kind was auto-started (warn-only): an intentional stop (declaration=stopped-explicitly) is a CORRECT state ` +
    `and auto-starting would silently undo it — re-add deliberately with \`quay driver start --kind <k>\`, ` +
    `or pass --kinds to override the desired state`
  );
}

/** 常驻 anchor 主体：托管若干 kind 的循环，reconcile 期望态，直到收到停机请求。 */
export async function runAnchor(opts: AnchorOptions): Promise<number> {
  const logFile = opts.logFile ?? anchorPaths(opts.root).logFile;
  fs.mkdirSync(path.dirname(logFile), { recursive: true });
  const log = (line: string): void => { appendLog(logFile, line); };

  const shutdownGraceMs = Number(process.env.QUAY_ANCHOR_SHUTDOWN_GRACE_MS ?? 120_000);

  // 接管：等旧 anchor 退出后再写自己的 pid 文件（⛔ 不做双写——两个 anchor 同时调度 = **双派发**）。
  //
  // ⚠️ 实测缺陷（2026-09-13 生产现场，代价：两个 anchor 并发跑了同一组六个 kind 约 3 分钟）：
  // 初版等 60s，而旧 anchor 的**有界停机宽限是 120s** ⇒ 60s 到点时旧 anchor 仍在 drain，初版打印
  // 「STILL ALIVE after 60s (starting anyway)」**照样起循环** ⇒ 两个进程同时派发。修法两条，缺一不可：
  //   ① 等待上限必须 **> 停机宽限**（否则「等」永远等不到一个正常收敛的旧 anchor）；
  //   ② 到点仍活着 ⇒ **放弃接管并退出**（⛔ 不是「照样起」）—— 延迟自刷新是可恢复的，双派发不是。
  //
  // ⚠️ ② 在 2026-09-18 被**再修一次**（D2+D3）：① 的预算只到「宽限 + 60s」，而旧 anchor 的真实最坏
  // 退出是「宽限 + min(60s, 宽限) + 察觉延迟 + 清理」——两者在宽限 ≥ 60s 时**相等**，不是一个严格
  // 上界；实测 233s > 180s ⇒ `REFUSING`。同时 ② 的「放弃」是**终态**（只打一行日志就退出），于是旧
  // anchor 随后退出 = 零 anchor。现在：预算按真实最坏退出派生（D2），且超预算**不等于**放弃接管——
  // 它降级为「继续等旧 pid 退出，一死就接管」（D3）。「放弃」只在观察窗内旧 pid 始终不退时发生，
  // 且必然留一条机器可读记录。
  //
  // ⚠️ 2026-10-14，那个「真实最坏退出」本身被**去掉了一项**（gap-anchor-grace-exceeded-exit-waits-
  // another-60s-widening-every-takeover-gap）：旧 anchor 在宽限超时之后**不再**白等
  // `min(60s, 宽限)` ⇒ 最坏退出 = 宽限本身（+ 察觉它的那个 reconcile tick），预算随之从
  // `宽限 + min(60s,宽限) + tick + 余量` 收敛到 `宽限 + tick + 余量`。⇒ 上面那句历史叙述里的
  // 「宽限 + min(60s, 宽限)」是**修复前**的形态，本文件里它已不存在（`oldAnchorWorstExitMs` 是正本）。
  // 换代期间旧 pid 仍跑修复前的内核 ⇒ 它会更慢，那正是 D3 那条「继续等」的路，⛔ 不是失败。
  //
  // ⚠️ **「旧 anchor 此刻实际托管什么」的直接量，必须在等待之前取**（本任务）：旧 anchor 正常收尾会
  // 删掉自己的那份发布面（本函数末尾的收尾段）——时机与落点在这里是**耦合**的，等旧进程退出之后再去拿，
  // 只剩下「没有这份快照」。
  // ⛔ 它不是 `opts.kinds` / 期望态的回显：那是旧进程自己发布、与期望态**独立**的读数（硬规则 4b）。
  const prevHosted: TakeoverHostedSnapshot | null = opts.takeoverPid
    ? readTakeoverHostedSnapshot(opts.root, opts.takeoverPid)
    : null;
  if (opts.takeoverPid) {
    const budgetMs = takeoverBudgetMs(shutdownGraceMs, opts.reconcileMs ?? 500);
    const waitT0 = Date.now();
    const deadline = waitT0 + budgetMs;
    while (pidAlive(opts.takeoverPid) && Date.now() < deadline) {
      await new Promise<void>((r) => setTimeout(r, 200));
    }
    if (pidAlive(opts.takeoverPid)) {
      // ── 超预算 ⇒ 交接**分类**变了，但交接本身⛔ 没有失败（D3）─────────────────────────────────
      const waitedMs = Date.now() - waitT0;
      log(
        `${ts()} anchor: takeover ${opts.takeoverPid} STILL ALIVE after ${budgetMs}ms (waited ${waitedMs}ms) — ` +
        `abandoning the NORMAL-handoff CLASSIFICATION only (state=takeover-abandoned in ${ANCHOR_TAKEOVER_REL}), ` +
        `NOT the takeover: still watching for ${opts.takeoverPid} to exit — starting now would double-dispatch, ` +
        `but once the old pid is gone there is nothing left to race`,
      );
      // ⛔ 先留痕、**再**等：要求记录某动作就不能把该动作排在记录之后（硬规则 7 的镜像）——「正在等」
      // 必须在等待**之前**可读，否则读方在整段等待里看到的都是「什么都没有」（与「一切正常」同形）。
      writeTakeoverRecord(opts.root, {
        state: "takeover-abandoned", pid: process.pid, waitingOn: opts.takeoverPid, budgetMs, waitedMs, at: ts(),
      });
      const watchMs = takeoverAbandonWatchMs();
      const watchDeadline = Date.now() + watchMs;
      while (pidAlive(opts.takeoverPid) && Date.now() < watchDeadline) {
        await new Promise<void>((r) => setTimeout(r, 200));
      }
      if (pidAlive(opts.takeoverPid)) {
        const totalMs = Date.now() - waitT0;
        writeTakeoverRecord(opts.root, {
          state: "takeover-abandoned-gave-up", pid: process.pid, waitingOn: opts.takeoverPid, budgetMs, waitedMs: totalMs, at: ts(),
        });
        log(
          `${ts()} anchor: takeover ${opts.takeoverPid} still alive after ${totalMs}ms total ` +
          `(${watchMs}ms of watching beyond the ${budgetMs}ms budget) — REFUSING to start (two anchors would ` +
          `double-dispatch); this refresh attempt is abandoned and recorded in ${ANCHOR_TAKEOVER_REL}`,
        );
        return 1;
      }
      const lateMs = Date.now() - waitT0;
      log(
        `${ts()} anchor: takeover ${opts.takeoverPid} exited at last (after ${lateMs}ms, ${lateMs - budgetMs}ms ` +
        `past the budget) — taking over (double-dispatch is impossible: the old pid is gone)`,
      );
      writeTakeoverRecord(opts.root, {
        state: "taken-over-after-abandon", pid: process.pid, waitingOn: opts.takeoverPid, budgetMs, waitedMs: lateMs, at: ts(),
      });
    } else {
      log(`${ts()} anchor: takeover ${opts.takeoverPid} exited — taking over`);
    }
  }
  // 双派发硬闸（与上面的等待互补，覆盖「等待被绕过 / 无 --takeover 的并发起法」）：盘上 anchor.pid
  // 指向一个**活着的、不是我**的进程 ⇒ 拒绝起循环。宁可不起，⛔ 不可两个 anchor 同时派发。
  {
    const incumbent = readAnchorPid(opts.root);
    if (incumbent !== null && incumbent !== process.pid && pidAlive(incumbent)) {
      log(`${ts()} anchor: another anchor is live (pid=${incumbent}, me=${process.pid}) — REFUSING to start (double-dispatch guard)`);
      return 1;
    }
  }

  const paths = anchorPaths(opts.root);
  // ── ATOMIC START CLAIM (gap-anchor-polling-git-fork-storm AC4) ────────────────────────────────
  // The `anchor.pid` guard above is a TOCTOU check: two anchors starting at the same instant both
  // read "no incumbent" and both start (the finding measured two anchors on ONE root on the live
  // host — silent coexistence, exactly the shape 硬规则 3b forbids). `anchor.pid` cannot close that
  // window because it is a plain write, not an exclusive create. A separate lockfile taken with
  // `O_EXCL` is the atomic half: exactly one starter wins, the loser REFUSES BY NAME (holder pid in
  // the log) instead of silently coexisting.
  //
  // ⚠️ 日志必须**分因**（硬规则 3b）：`contended`（锁在整段预算里反复被换成无主内容）与 `unwritable`
  //    （这个 root 根本建不出锁：只读/无权限/目录不在）都不是「有另一个 anchor 在跑」，而旧文案把三者
  //    压成同一句 "is racing for this root" —— 2026-12-29 那 2h50m 里，六个 kind 全暗的现场读起来
  //    正好像「有活着的 anchor」，实际上没有。故 `reason` 与 `holder` 逐字进日志。
  const claim = claimAnchorStartLock(opts.root);
  if (!claim.ok) {
    const why =
      claim.reason === "held" ? `another anchor is live (pid=${claim.holder})`
      : claim.reason === "contended"
        ? `the start lock could not be claimed in ${anchorStartClaimAttempts()} rounds — it kept changing to a ` +
          `non-live holder${claim.holder === null ? "" : ` (last seen pid=${claim.holder})`}; NO anchor is running`
        : `the start lock is UNWRITABLE (${anchorStartLockFile(opts.root)} cannot be created — read-only root / ` +
          `missing dir / no permission)`;
    log(
      `${ts()} anchor: ${why} — root ${opts.root} ` +
      `(lock ${anchorStartLockFile(opts.root)}, me=${process.pid}, reason=${claim.reason}) — REFUSING to start (double-dispatch guard)`,
    );
    return 1;
  }
  try {
    fs.writeFileSync(paths.pidFile, `${process.pid}\n`, "utf8");
  } catch (e) {
    releaseAnchorStartLock(opts.root);
    process.stderr.write(`driver-anchor: cannot write ${paths.pidFile}: ${e instanceof Error ? e.message : String(e)}\n`);
    return 2;
  }
  const hostStartedAt = Date.now();
  const active = new Map<DriverKind, KindTask>();
  // ── 同一错误签名的有界升级（gap-meta-kindrespawn）─────────────────────────────────────────────
  // 逐 kind 失败记录的本代 anchor 内存正本；发布面是 `.quay/anchor.json` 的 `kindFailures`（见
  // `nextKindFailure` 那一节）。判据上界 K 在**启动时**解析一次（选项 > env > 缺省），⛔ 不每趟重读 env：
  // 那样一个半途改 env 的操作者会得到一个与前几趟不同判据的记录，而记录里写出的 `limit` 只是最后一趟的。
  const kindFailureLimit = opts.kindFailureRepeatLimit ?? kindFailureRepeatLimit();
  const respawnCtx: KindRespawnContext = {
    failures: new Map<DriverKind, KindFailureRecord>(),
    limit: kindFailureLimit,
    // 由下面 `writeState` 的**同一次**原子写承担（⛔ 不在这里另写一份 `.quay/anchor.json`：同一载体两个
    // 写者，字段集会立刻分叉）。`writeState` 在首次调用 `startKindTask` 之前已初始化（本函数体内顺序）。
    publish: () => { writeState(); },
  };
  // 「被永久失败的 kind 不再由 reconcile 拉起」这条闸的日志只打一次（同 `staleBundleLogged` 的手法）。
  let haltedKindsLogged = "";

  // ── 退出记录（gap-anchor-exit-without-trace-result-success；载体语义见 driver-runtime 的
  //    `AnchorExitReading` 头注释）─────────────────────────────────────────────────────────────────
  //
  // ⚠️ **先读上一条、再写 alive**，顺序是承重的：反过来就把「上一个 anchor 无痕退出」这条唯一的证据
  //    擦掉了（硬规则 7 的镜像：要求记录某动作，就不能把该动作排在抹掉它之后）。
  // ⛔ 只有**真的成为 anchor** 的进程才写这份记录：上面那几条拒绝启动的路径（另一个 anchor 活着 /
  //    pid 文件写不成 / 接管放弃）如果也写，就会把**在任** anchor 的 alive 记录覆盖成一条假「已退出」。
  //    那几条路径的留痕是它们各自的日志行 + `.quay/anchor-takeover.json`，⛔ 不需要也不允许动本载体。
  {
    const prev = readAnchorExitRecord(opts.root);
    const prevDetail =
      prev.state === "exited" ? `exitKind=${prev.exitKind}${prev.reason ? ` reason=${prev.reason}` : ""} at ${prev.exitedAt ?? "unknown"}`
      : prev.state === "unrecorded-exit" ? `NO exit record (pid is gone, exitKind was never written) — startedAt=${prev.startedAt ?? "unknown"}`
      : prev.state === "alive" ? `still "alive" but its pid is not the anchor (start lock acquired)`
      : `not evaluated (${prev.reason})`;
    log(`${ts()} anchor: previous anchor record — state=${prev.state} pid=${"pid" in prev ? prev.pid : "none"} ${prevDetail}`);
  }
  // 测试缝：**只**关掉退出路径的写入（alive 记录照写），用来做 AC2 的负控制——「读者报 unrecorded-exit
  // 是因为**没有**一份退出记录，而不是因为夹具把它写成了那样」。生产不带该变量 ⇒ 恒等。
  //
  // 三态返回（⛔ 不把「写失败」并进「被缝关掉」——两者都让读者看到 unrecorded-exit，但**原因不同**，
  // 硬规则 3b：合并就把一次磁盘故障伪装成一次有意的测试缝）：
  //   written  记录已落盘
  //   seam     测试缝关掉了退出写入（只有 `QUAY_ANCHOR_EXIT_RECORD_NO_EXIT_WRITE=1` 时）
  //   failed   真去写了但写失败（磁盘/权限）——同样如实报出，⛔ 不静默
  const exitRecordNoExitWrite = process.env.QUAY_ANCHOR_EXIT_RECORD_NO_EXIT_WRITE === "1";
  const writeExitRecord = (
    state: "alive" | "exited",
    exitKind: AnchorExitKind | null,
    reason: string | null,
  ): "written" | "seam" | "failed" => {
    if (state === "exited" && exitRecordNoExitWrite) return "seam";
    const ok = writeAnchorExitRecord(opts.root, {
      state,
      pid: process.pid,
      startedAt: new Date(hostStartedAt).toISOString(),
      exitKind,
      reason,
      exitedAt: state === "exited" ? new Date().toISOString() : null,
      kinds: [...active.keys()],
    });
    return ok ? "written" : "failed";
  };
  writeExitRecord("alive", null, null);

  // **本进程加载的那份 kernel 文件的构建时刻**（gap-ac259-frozen-reading-stale-staging-kernel）：
  // `sourceWatch(kind).state === "mirror"`（本内核是一份构建产物）时，「本内核陈旧了吗」的直接量是
  // 「源树最新 mtime > 本文件的 mtime」——⛔ 不是「> hostStartedAt」：后者随重启往后推，于是「重启
  // 一次就假装新鲜」，而这份 mtime 是不随重启变的常量。读不到 ⇒ 0 ⇒ 该判据不成立（⛔ 不把「读不懂」
  // 当「陈旧」，硬规则 3b）。
  let kernelBuiltAt = 0;
  let kernelPathForLog = "";
  try {
    kernelPathForLog = fileURLToPath(import.meta.url);
    kernelBuiltAt = fs.statSync(kernelPathForLog).mtimeMs;
  } catch { kernelBuiltAt = 0; }
  // 「陈旧且换不动」这条读数只在其 kinds 集合变化时打一次（⛔ 每 500ms reconcile 刷屏）。
  let staleBundleLogged = "";
  // 同款（AC-255 能力半边）：「静默脱离期望态」的 kind 集合变化时才打一行，⛔ 不刷屏。
  let lastUndeclaredLogged: string | null = null;
  // AC-184 自刷新推迟（gap-anchor-self-refresh-defer-while-inflight，见本文件上方「自刷新推迟」一节）：
  //   · `refreshDeferMaxMs` 在本 anchor 启动时读**一次**（drivers.yml `anchor.refresh_defer_max_ms`，
  //     「重启生效」= 读法本身，⛔ 不每趟 parse YAML）；
  //   · `refreshDeferSinceMs` 是本进程内**本轮推迟窗口**的起点（0 = 无窗口；store 空了就重置）；
  //   · `refreshDeferredReading` 是发布到 `.quay/anchor.json` 的读数（**每趟**重写，见 writeState）。
  const refreshDeferMaxMs = anchorRefreshDeferMaxMs(opts.root);
  let refreshDeferSinceMs: number | null = null;
  let refreshDeferredReading: AnchorRefreshDeferReading = {
    state: "no-refresh-requested", fileState: "not-read", entries: null, live: null, residue: null,
    routineFileState: "not-read", routines: null, routineStale: null, routineBoundUntil: null,
    capMs: refreshDeferMaxMs, deferSince: null, remainingMs: null, at: new Date().toISOString(),
  };
  // 推迟读数只在**结局变化**时打一行（同 `staleBundleLogged`/`lastUndeclaredLogged` 的手法，⛔ 不刷屏）。
  let lastRefreshDeferLogged: string | null = null;

  // ── 陈旧 bundle 的**动作面**（gap-ac214-sixth-crossing-stale-bundle-detected-but-no-remediation）──
  //
  // 在这条之前，「本内核比源树旧」只有**一条日志行**：检测在、读数诚实、**没有消费者** ⇒ 静默 2 天，
  // 期间落地的修复（立案步）在源里、不在跑的那个产物里。本段给它两样东西：
  //   ① **机械重建**（+ 整进程重启把它加载进来）—— 那正是日志行一直在喊、而没有人执行的那个动词；
  //   ② 一个**结构化的独立取值**（`.quay/anchor.json` 的 `bundle` 字段，见 `KernelBundleSyncState`）
  //      —— 让「陈旧且换不动」在机器可读面上⛔ 不再与「新鲜」同形（硬规则 3b）。
  //
  // ⚠️ 重建**有冷却**：重建成功后本进程内存里仍是旧代码，若不重启，`bundleStale` 会一直为真 ⇒
  // 每趟 reconcile 重建一次 = 重建风暴。冷却 + 「成功过就不再重试」两道一起挡。
  const rebuildCooldownMs = Math.max(0, Number(process.env.QUAY_ANCHOR_BUNDLE_REBUILD_COOLDOWN_MS ?? 600_000));
  // 测试缝/运维：**不 spawn 替换进程**（默认重启——⛔ 只重建不重启等于把日志里的建议照抄一遍，
  // 因为本进程的 ESM 缓存按 URL，重建的文件不会被已加载的进程看见）。
  // ⚠️ 它的覆盖面是**整条自刷新路径**（不只是「重建成功后不再置真」这一处）：见下面 `canRefresh` 的
  // **最终判定**。⛔ 只在重建那一处拦 = 缝的名字与它的实际覆盖面不同形（硬规则 3b 的镜像）——
  // 当时 `stale`/`mainKernelStale` 两条通用路径正好从这道缝漏过去，夹具每跑一次就漏一个 detached
  // 替换 anchor（gap-driver-anchor-bundle-test-leaks-detached-replacement-anchor）。
  const rebuildNoRestart = process.env.QUAY_ANCHOR_BUNDLE_REBUILD_NO_RESTART === "1";
  let lastRebuildAtMs = 0;
  let lastRebuildResult: KernelBundleRebuildResult | null = null;
  let lastRebuildIso: string | null = null;
  let bundleReading: AnchorBundleReading = {
    state: "not-evaluated", kernel: null, builtAt: null, sourceDir: null, sourceMtime: null,
    kinds: [], rebuild: null, at: null,
  };

  // 启动集合：显式 kinds > 盘上期望态 > 全部六个（冷启动）。
  const initial = opts.kinds ?? readDesired(opts.root)?.kinds ?? [...KNOWN_KINDS];
  // 盘上没有期望态而我们给了初始集合 ⇒ 落盘，使后续 `start/stop --kind X` 有一个可读改的基底。
  if (readDesired(opts.root) === null) writeDesired(opts.root, initial, "driver-anchor:cold-start");

  // ── 接管：启动集合不许**静默**窄于旧 anchor 实际托管的东西（见上面本任务的那段头注释）─────────────
  // warn-only：⛔ 不因这条读数改 `initial`、⛔ 不补拉任何 kind（Plan 步 2）。上面 `prevHosted` 已在
  // **等待之前**取好（旧 anchor 一退出就会删掉那份快照）。
  if (opts.takeoverPid && prevHosted) {
    if (prevHosted.state === "read") {
      const warn = takeoverKindsWarning(prevHosted.kinds, initial, opts.takeoverPid);
      if (warn) log(`${ts()} anchor: ${warn}`);
    } else {
      // 硬规则 3b：「没能交叉核对」是一个**独立取值**，⛔ 不与「核对过、一致」同形（后者走上面那条
      // 静默路径）——否则「这次接管无从判断」就被伪装成「这次接管没问题」。⛔ 也不报成告警：它只是
      // 「没有可以拿来比对的直接量」（旧锚没留下快照 / 那份快照不是它写的）。
      log(
        `${ts()} anchor: takeover kind set NOT cross-checked against the old anchor's hosted set (${prevHosted.reason}) — ` +
        `starting=[${initial.join(",")}]; cannot tell whether that narrowed what pid=${opts.takeoverPid} was running`,
      );
    }
  }

  // ── 内存包络读数（gap-driver-anchor-runs-without-host-derived-memory-envelope，Plan 步 2）─────────────
  // ⛔ 进程的 cgroup 归属在生命周期内不变 ⇒ 每趟 reconcile **不重读**（那会是 500ms 两次文件读的白烧）；
  // 本进程的替换者（自刷新/接管）跑它自己的 `runAnchor` ⇒ 各自算各自的那一份。
  // ⚠️ 这是**内核直接量**（/proc/self/cgroup + cgroup 的 memory.max），⛔ 不是回显 spawnAnchor 传的参数
  // （硬规则 4b）——两者若不一致，正是要被看见的那种不一致。
  const envelopeReading: AnchorEnvelope = readAnchorEnvelope();

  // ⚠️ `snap` = 本趟判定用的读盘快照（`DeclarationSnapshot`）。**一趟 reconcile 只读一次期望态**，
  // 并把**同一个对象**同时用于 `wanted`、`silent`（`undeclaredKinds`）与这里的发布面
  // （`kindDeclarationMap`）—— 见下面 reconcile 循环里那条注释（M1 的修法）。
  // gap-meta-anchorhosts：逐 kind 的**轮心跳**读数（三态见 `KindHeartbeatReading`）。只发布本进程
  // **此刻正在托管**的 kind：未托管的 kind 载体陈旧是正常态（没人写它），把它报成 `stalled` 只是噪声；
  // 它们的「不在跑」由上面的 `declaration` 回答。`hostStartedAt` 作观测窗起点 ⇒ 刚重启的 anchor 不会
  // 把旧载体立刻判成停滞（⛔ 也不会把「还没观察够」伪装成 `advancing`）。
  const heartbeatPublished = (): Partial<Record<DriverKind, KindHeartbeatReading>> => {
    const out: Partial<Record<DriverKind, KindHeartbeatReading>> = {};
    for (const kind of active.keys()) {
      out[kind] = kindHeartbeat(opts.root, kind, { hostStartedAtMs: hostStartedAt });
    }
    return out;
  };
  const writeState = (snap?: DeclarationSnapshot): void => {
    try {
      // ── M2：**原子替换**（tmp + rename），⛔ 不是裸 `fs.writeFileSync` ──────────────────────────────
      // 裸写 = `O_TRUNC` 之后写 ⇒ 并发读者可观测到**零长度/半写**的 `.quay/anchor.json`（实测：本机
      // ambient load 下 0/32/96 三档 torn 率 5.6e-4 / 5.2e-4 / 1.4e-3；全量 suite 负载下读者把解析失败
      // 读成 `null`，与「文件不存在」同形 ⇒ `TypeError: Cannot read properties of null (reading 'kinds')`）。
      // 原子性本身委托 kernel 的唯一实现 `writeJsonAtomic`（本处曾把同一段 tmp+rename 惯例内联复写；
      // finding `write-state-atomic-split`）。⛔ 字段集与语义逐字未动（只换写入方式）—— `stateFile` 的
      // **读**侧一行未改。
      writeJsonAtomic(paths.stateFile, {
        pid: process.pid,
        startedAt: new Date(hostStartedAt).toISOString(),
        kinds: [...active.keys()],
        host: "anchor",
        // 内核 bundle 同步读数（每趟 pass 重写；`KernelBundleSyncState` 六态各自独立，⛔ 不与 fresh 同形）。
        bundle: bundleReading,
        // 内存包络读数（**本进程的 cgroup 直接量**，见上面 envelopeReading 的注释）：`envelope:"service"`
        // （2026-12-16 起的生产形态）/ `"scope"`（旧形态，滚动重启窗口内仍会被读到）带
        // `{unit, memoryMax, source}`；`envelope:"none"` 带**具名 reason**（无 systemd / 不在本机制的
        // 单元内 / 读不到 cgroup）——⛔ 各态独立，⛔ 不与「有包络」同形（硬规则 3b）。放在这里而不是
        // 只留在 anchor 日志里：`anchor.json` 是 manager/外层/`server status` 已经在读的回读面。
        envelope: envelopeReading,
        // 接管异常读数（D3，`TakeoverRecord`）：无记录 ⇒ **null**，⛔ 与那三个具名态都不共用取值。
        // 放在这里而不是只留在 `.quay/anchor-takeover.json`：`anchor.json` 是 manager/外层已经在读的
        // 回读面（与 `bundle` 同字段同形）⇒ 交接异常在既有消费者那里**可见**，⛔ 不是只给 fixture 看。
        // ⚠️ 在任 anchor 也会把它读到的记录（= 某个接管者写的）原样带上——那正是期望的：此刻确实
        // 有一次交接在进行/已收敛，读方按 `state` + 记录里 `pid` 的存活区分「在等」与「已收敛」。
        takeover: readTakeoverRecord(opts.root),
        // 逐 kind 的**声明状态**（AC-255 能力半边，每趟 reconcile 重写）：`declared` /
        // `stopped-explicitly`（操作员有意停机）/ `not-declared`（**静默脱离期望态**）/ `not-evaluated`。
        // ⛔ 四态各自独立，⛔ 不与 `kinds`（此刻实际在跑的集合）共用输出：`kinds` 少了一个不代表
        // 「有人停的」——那正是本任务要分开的两件事。放在这里而不是只留在 `.quay/anchor-kind-stops.json`：
        // `anchor.json` 是 manager/外层/`server status` 已经在读的回读面（与 `bundle`/`takeover` 同形）。
        // ⛔ 必须与本趟 `silent` 用**同一份快照**（不传 ⇒ 现读一次，那会让两处又变成两次独立读盘）。
        declaration: kindDeclarationMap(opts.root, snap),
        // 逐 kind 的**轮心跳**读数（gap-meta-anchorhosts，每趟 reconcile 重写）：`advancing` /
        // `stalled` / `not-evaluated`（+ 具名 reason）。⛔ 三态各自独立：收敛形态下六个 kind 共用一个
        // anchor 进程，`kinds` 里有它 + 进程活着 ⛔ 不等于它的循环还在推进（实测停摆 23 天而 `running=true`）。
        // `aliveness()` 自己也会现算这一份（`quay driver status` 不依赖本文件的时效性）；这里是给
        // manager / 外层 / `server status` 那些**已经在读 `anchor.json`** 的消费者的同一份读数。
        heartbeat: heartbeatPublished(),
        // AC-184 自刷新推迟的读数（gap-anchor-self-refresh-defer-while-inflight，每趟 reconcile 重写）：
        // `no-refresh-requested` / `no-inflight` / `deferred` / `released-budget` / `store-not-evaluated`
        // 五态各自独立（⛔ 不与「无在飞」同形）。`entries: null` = 本趟没读 store（⛔ 不是 0 条）。
        // 放在这里而不是只留在 anchor 日志里：`anchor.json` 是 manager/外层/`server status` 已经在读的
        // 回读面（与 `bundle`/`takeover`/`declaration` 同形）⇒ 一次推迟在机器可读面上**可见**。
        // ⚠️ 本趟的判定发生在 writeState(snap) 之后（见 reconcile 里的推迟段）⇒ 该段在**结局变化**时
        //    再写一次状态，使读数与日志同趟可见（≤1 个 reconcile 周期的滞后只存在于「结局未变」的趟）。
        refreshDeferred: refreshDeferredReading,
        // 逐 kind 的**同一错误签名连续失败**读数（gap-meta-kindrespawn，每趟 reconcile 重写）：
        // `{state:"repeating"|"permanent-failure", signature, consecutive, limit, respawn, firstAt, lastAt, escalatedAt}`。
        // 为什么必须在这里（⛔ 不是只留在 anchor 日志里）：本任务要抓的形态正是「日志每 60s 一行、
        // 而没有任何机器可读面说这个 kind 已经永久失败」——日志行数不是读数，`anchor.json` 才是
        // manager / 外层 / `server status` 已经在读的回读面（与 `bundle`/`takeover`/`declaration` 同形）。
        // ⛔ `{}` 的语义 = 「本代 anchor 至今没有任何 kind 抛错」——它是一次**评估过的**空集，
        // 而不是「这个字段没被评估」（后者根本不会出现：发布是每趟无条件的）。
        kindFailures: Object.fromEntries(respawnCtx.failures),
      });
    } catch { /* 回读面写失败不致命（日志行仍在） */ }
  };
  writeState();

  log(`${ts()} anchor: host pid=${process.pid} root=${opts.root} kinds=[${initial.join(",")}] reconcile=${opts.reconcileMs ?? 500}ms`);

  const desiredOpts = (): Record<string, AnchorDesiredEntry> => readDesired(opts.root)?.opts ?? {};
  for (const kind of initial) startKindTask(kind, opts, log, active, respawnCtx, desiredOpts()[kind] ?? {});
  writeState();

  let stopping = false;
  let stopRequestedAt = 0;
  // **停机请求的来源**（gap-anchor-exit-without-trace-result-success）：三条退出路径必须各自可辨——
  // 缺这个读数时，`exitKind` 只能从「停机了」推，而「信号停机」「自刷新交棒」「自停机」在记录上同形。
  // ⛔ 取第一个原因（`stopRequestedAt` 的语义也是「第一次请求」）；后来的请求不覆盖它。
  let stopCause: "signal" | "self-refresh" | "max-passes" | null = null;
  // ⚠️ 宽限超时**单独留一个读数**（⛔ 不是让下面那段收尾等待自己再判一次）：这正是本任务修的缺口 ——
  //    「宽限超时」那条 break **已经**判定这些循环不会收尾，而收尾等待仍会为它们再等
  //    `min(60_000, shutdownGraceMs)`（见 `oldAnchorWorstExitMs` 的注释与本函数末尾收尾段）。
  let graceExceeded = false;
  // 停机等待的**读数去重键**：延长等待是一个跨多趟的状态，⛔ 每 500ms 一趟刷一行。
  let lastShutdownWaitLogged: string | null = null;
  // ⚠️ **有界停机**（实测缺陷，2026-09-13）：worker 的常驻循环要到「在飞全部跑完」才 break
  // （`runResidentLoop` 的 `running.length === 0` 那一支，§6.9 不变式 3 要求它 ⛔ 不杀在飞），而在飞
  // worker 的 `--timeout` 缺省是 **0 = 无超时**（SPEC §4④：成本结构未知前不设阈值）。⇒ 「等全部循环
  // 收尾」在结构上可以是**无界**的：实测一次 SIGTERM 之后 anchor 卡在 stopping 态 10 分钟以上不退出。
  // 这里给停机一个**有界宽限**：超时后如实记一条并退出（在飞 worker 子进程是**独立 OS 进程**，⛔ 不会
  // 因 anchor 退出而被杀 —— 与旧 `quay driver stop` 的语义逐字相同：杀调度者，不是在跑的工作）。
  const requestAnchorStop = (cause: "signal" | "self-refresh" | "max-passes" = "signal"): void => {
    if (stopping) return;
    stopping = true;
    stopCause = cause;
    stopRequestedAt = Date.now();
    // 成因**同时**进这一行日志与被停各 kind 的轮记录（gap-meta-stopreading）：只写在 `stopCause` 上时，
    // 翻轮记录的人看到的仍是「一轮什么也没做」，要归因只能去翻 anchor 日志并对时间戳。
    log(`${ts()} anchor: stop requested (cause=${cause}) — stopping ${active.size} kind loop(s) (in-flight worker children NOT killed, SPEC §6.9 inv.3)`);
    for (const t of active.values()) t.stop(stopByAnchorKindStop(cause));
  };
  // ⛔ 箭头包装是承重的：`process.on` 会把信号名当第一实参传进来，直接挂 `requestAnchorStop` 会让
  //    `stopCause` 变成 `"SIGTERM"` 这种词表外取值（类型也拦不住运行时）。
  process.on("SIGINT", () => requestAnchorStop("signal"));
  process.on("SIGTERM", () => requestAnchorStop("signal"));

  // §6.1 的最后一段：一个外层 anchor 兜住**不可恢复**的故障。若某个 kind 的循环漏出一条例外
  // （uncaughtException / unhandledRejection），Node 缺省会**整进程退出** ⇒ 六个 kind 一起死。
  // 这里显式接住并**如实记一条**（⛔ 不静默、⛔ 不假装无事发生）；随后仍退出——因为「anchor 兜住」的
  // 意思正是「由更外层重启它」，而不是「就地假装没发生」（硬规则 3b）。
  const crash = (what: string) => (e: unknown): void => {
    log(`${ts()} anchor: FATAL ${what}: ${e instanceof Error ? `${e.message}\n${e.stack ?? ""}` : String(e)}`);
    process.stderr.write(`driver-anchor: FATAL ${what}: ${e instanceof Error ? e.message : String(e)}\n`);
    // 崩溃也是**一条能执行的退出路径** ⇒ 必须留 `exitKind=error`（⛔ 让一次崩溃退化成 unrecorded-exit：
    // 那会把「有人接住了并知道原因」与「被 SIGKILL」混成一个读数，正是本任务要拆开的两件事）。
    writeExitRecord("exited", "error", `${what}: ${e instanceof Error ? e.message : String(e)}`);
    process.exit(70);
  };
  process.on("uncaughtException", crash("uncaughtException"));
  process.on("unhandledRejection", crash("unhandledRejection"));

  const reconcileMs = opts.reconcileMs ?? 500;
  let passes = 0;
  for (;;) {
    await new Promise<void>((r) => setTimeout(r, reconcileMs));
    passes += 1;

    // ── M1：**一趟只读一次期望态**，`wanted` / `silent` / 发布面全部派生自这一份快照 ────────────────
    // 修前这里是三次独立读盘（`readDesired` 取 `wanted`；`undeclaredKinds` 内部**再读一次**、
    // 却用**陈旧的 `wanted`** 过滤；`writeState` → `kindDeclarationMap` 又读第三次）。期望态恰好落在
    // 这三者之间时，这一趟会**发布 `not-declared` 而 `silent` 为空 ⇒ 不打那行日志**，诊断行落到下一趟
    // （≤1 个 reconcile 周期）。⇒ 「同一趟的发布面」与「同一趟的日志行」不同现，且只在宿主负载把
    // 那段同步体放大到够撞上时才出现（全量 suite 下随机红）。收敛到一份快照后，该分叉结构上不可能出现。
    // ⛔ 不传 `snap` 的调用（下面启动期的两次 `writeState()`）各自现读一次，那是**有意**的：那两处
    //    不在 reconcile 趟内，没有「同一趟」可言。
    const desired = readDesired(opts.root);
    const wanted = desired?.kinds ?? [];
    const snap: DeclarationSnapshot = { desired, stops: readKindStops(opts.root) };
    // 起：期望态里有而没在跑 ⇒ 起（幂等：已在 active 的就是 no-op，⛔ 不重启——§6.9 不变式 1）。
    //
    // ⛔ `!stopping` 闸（D1，2026-09-18 实测）：停机是**不可逆**态，一旦请求就⛔ 不得再拉起任何 kind。
    //   缺这道闸时，一个刚收尾的 kind 会在**下一趟** reconcile 被重新拉起（`wanted` 仍是盘上期望态，
    //   它不看 `stopping`）⇒ `active` 永不排空 ⇒ 上面那条「有界停机宽限」从**兜底**变成**唯一**的退出
    //   路径，而新拉起的循环又把宽限拖满。实测 anchor.log：15:33:25 `stop requested` → 15:33:53 /
    //   15:34:41 / 15:36:07 三次 `loop started` → 宽限到点后仍等满 `min(60s, grace)` ⇒ **233s** 才退出，
    //   超过接管者的等待预算 ⇒ `REFUSING to start` + 旧 anchor 随后退出 = **零 anchor 27 分钟**。
    if (!stopping) {
      const opts0 = desired?.opts ?? {};
      // ⛔ **永久失败闸**（gap-meta-kindrespawn）：本代 anchor 已判定 `permanent-failure` 的 kind ⛔ 不再由
      //   reconcile 拉起。缺这道闸，`startKindTask` 里的 `break` 只会让 respawn 从「60s 一次、无上限」
      //   变成「每趟 reconcile 一次、无上限」——**上限仍然不存在**，只是换了个更快的循环（而且
      //   `kindFailures.consecutive` 会被一遍遍从 1 数起，读数随之撒谎）。恢复 = 人重启 anchor
      //   （`kindFailures` 是本代 anchor 的内存正本，新进程从空集开始重新尝试）。
      const halted: DriverKind[] = [];
      for (const kind of wanted) {
        const failure = respawnCtx.failures.get(kind);
        if (failure?.state === "permanent-failure") { halted.push(kind); continue; }
        // ⚠️ 用**本趟快照**的 opts（⛔ 不是再读一次盘）：同一趟的判定面全部同源。
        if (!active.has(kind)) startKindTask(kind, opts, log, active, respawnCtx, opts0[kind] ?? {});
      }
      // ⛔ 不每 500ms 刷屏（同 `staleBundleLogged` 的手法）：集合变化时才打一行。
      const haltedKey = halted.join(",");
      if (haltedKey !== haltedKindsLogged) {
        haltedKindsLogged = haltedKey;
        if (halted.length > 0) {
          log(
            `${ts()} anchor: kind(s) [${haltedKey}] are PERMANENTLY FAILED in this anchor generation and will ` +
            `NOT be restarted (see .quay/anchor.json kindFailures) — recovery is ` +
            `\`quay driver restart\` after fixing the cause; ⛔ no further respawn attempts are made for them`,
          );
        }
      }
    }
    // 停：在跑而期望态里没有 ⇒ 只停那一个（§6.9 不变式 2：⛔ 不波及其余）。
    // 请求者名点这条通道：kind 已被期望态移除（`desired-absent`）。⚠️ 与此并行，`updateDesired(
    // present=false)` 还会写盘上停机记录（`by=quay-driver-stop` 等），而 `quality-gate-driver` 的
    // `stopReason` 让**盘上那一位优先** ⇒ 操作员停机仍读作它自己的名字，这里只是补上「盘上没记录」
    // 时的成因（gap-meta-stopreading）。
    for (const kind of [...active.keys()]) {
      if (!wanted.includes(kind)) active.get(kind)?.stop(stopByAnchorKindStop("desired-absent"));
    }
    // AC-255 能力半边：**静默脱离期望态**的 kind（既不在期望态里、又没有显式停机记录）。
    // ⛔ 这不是一个「动作」，只是一条读数：reconcile 的**行为**一行未动（它只起 `wanted`）。缺这条读数时，
    //   「有人 `stop --kind X`」与「X 某次被静默移出且无人加回」在**任何**盘上载体上都同形 —— anchor
    //   照常以「一个健康进程」的样子跑剩余 kind，`ps` 看不见少了谁（2026-09-23 实测：`quality`/`meta`
    //   停摆 264min，期间 anchor 健康、其余四个 kind 新鲜）。⛔ 只报 `not-declared`：
    //   `stopped-explicitly` 是**有意**的，混进来 = 每个正常停掉的 kind 每轮报红 = 信号被噪声淹没。
    // ⚠️ 与 `staleBundleLogged` 同款：只在集合**变化**时打一行，⛔ 不每 500ms 刷屏。
    // ⛔ 必须用**本趟快照**（`silent` 与下面 `writeState(snap)` 的发布面同源 ⇒ 同趟一致）。
    //    末尾那个 `!wanted.includes(k)` 现在由快照蕴含（`not-declared` ⇒ 不在 `desired.kinds`），保留它
    //    只是把「日志行 ⊆ 不在 wanted 里的 kind」这条不变量写成断言，⛔ 它不再是一次独立读盘。
    const silent = undeclaredKinds(opts.root, snap).filter((k) => !wanted.includes(k));
    const silentKey = silent.join(",");
    if (silentKey !== lastUndeclaredLogged) {
      lastUndeclaredLogged = silentKey;
      if (silent.length > 0) {
        log(
          `${ts()} anchor: kind(s) absent from the desired set with NO explicit stop record: [${silentKey}] ` +
          `— either an operator stopped them without a record or they were silently dropped ` +
          `(⛔ this anchor will NOT auto-start them: an explicit \`stop --kind X\` must stay stopped, SPEC §6.9 inv.1; ` +
          `restore with \`quay driver start --kind X\`)`,
        );
      }
    }
    writeState(snap);

    // 源码自刷新（AC-184）：被监视源码推进到本 anchor 启动时刻之后 ⇒ 整个 anchor 重启（模块级热重载
    // 会因为双份 driver-runtime 而让停机登记表分裂，见 invokeKindDefault 的注释）。⛔ 只在**确认替换
    // 进程活着**之后才退出——否则一次 spawn 失败 = 六个 driver 一起消失（比不刷新更糟）。
    // ⛔ 只对 **watched**（本内核目录里就有被监视 .ts = dev 源树直跑）的 kind 用「推进到启动时刻之后」
    // 这个基准：对 **mirror**（本内核跑的是构建产物）它是个**错的基准**——重启不会换 bundle 里的代码，
    // 只会把基准往后推（重启一次就「假装新鲜」）。构建产物走下面 bundleStale 那条直接量。
    const stale = [...active.keys()].filter(
      (k) => sourceWatch(opts.root, k).state === "watched" && sourceChangedSince(opts.root, k, hostStartedAt),
    );
    // **本内核这份 bundle 比它的源树旧**（gap-ac259-frozen-reading-stale-staging-kernel）：`mirror` 态
    // 下比的是「源树最新 mtime vs **本进程加载的那份 kernel 文件的 mtime**」，⛔ 不是 vs 本进程启动时刻
    // ——后者在「bundle 早于源码落地、进程却在之后才启动」的形态下报 fresh（本任务的实测形态：
    // bundle 07:35 / 修复 10:17 / 进程 02:15 起 ⇒ 源树 14:45 > 进程 02:15 ⇒ 其实就是 stale，但换个
    // 启动更晚的进程就会假新鲜），而 bundle mtime 是**不随重启变**的常量 ⇒ 该读数不会被重启洗掉。
    // kernelBuiltAt 读不到（文件被删/权限）⇒ 0 ⇒ 该支不成立（⛔ 不把「读不懂」当「陈旧」）。
    const bundleStale = [...active.keys()].filter((k) => {
      if (kernelBuiltAt <= 0) return false;
      const w = sourceWatch(opts.root, k);
      return w.state === "mirror" && w.mtimeMs > kernelBuiltAt;
    });
    // AC8 的持久化半边：当**本内核所在仓库的主检出**的 anchor 内核出现（或推进）到本进程启动时刻之后
    // ⇒ 同样自刷新 —— 替换进程经 preferredAnchorKernel 会**优先**加载主检出那一份。这让「实现落地后常驻
    // 形态自动换成主检出版本」不需要任何人工重启，也把常驻 anchor 的生存期从「当前 worktree 路径」上解绑。
    // （基准是**本内核自身的安装位置**的仓库主检出，⛔ 不是 `opts.root` 工作区——见 mainCheckoutKernelDir：
    //  用 `--root` 拼 `<workspaceRoot>/plugin/scripts/…` 是第三方项目上的缺陷形，由
    //  kernel-sibling-resolution-check 的 DRIVER-SCOPE 规则挡住。）
    // ⛔ 自刷新条件里必须排除「主检出那份就是我自己」——否则替换进程会立刻再判一次 stale = 重启风暴。
    let mainKernelStale = false;
    let mainKernelPath: string | null = null;
    try {
      const me = fileURLToPath(import.meta.url);
      const cand = preferredAnchorKernel();
      if (cand && cand.path !== me) {
        mainKernelPath = cand.path;
        mainKernelStale = fs.statSync(cand.path).mtimeMs > hostStartedAt;
      }
    } catch { /* 读不到 mtime ⇒ 不判 stale（⛔ 不把「读不懂」当作「陈旧」） */ }
    // ⛔ 重启风暴守卫：`stale`（源码在**我这一生**里推进）与 `mainKernelStale`（主检出内核推进）换过去
    // 必然是新一版，可无条件换；**只有** bundleStale 触发时，替换目标必须真的是**另一份更晚构建的
    // bundle**（`preferredAnchorKernel` 已把这条编码进去，这里复核一次），否则换过去还是同一版 ⇒
    // 每 500ms reconcile 一次 = 风暴。换不动时**如实留痕**并留在原地 —— 这正是「陈旧且换不动」这一
    // 独立取值（硬规则 3b：⛔ 不静默、⛔ 不假装 fresh）。留痕只在 kinds 集合变化时打一次（⛔ 不刷屏）。
    let canRefresh = opts.selfRefresh ? opts.selfRefresh.stale() : stale.length > 0 || mainKernelStale;
    if (!canRefresh && bundleStale.length > 0) {
      try {
        const me = fileURLToPath(import.meta.url);
        const cand = preferredAnchorKernel();
        canRefresh = !!cand && cand.path !== me &&
          fs.statSync(cand.path).mtimeMs > kernelBuiltAt;
      } catch { canRefresh = false; /* 读不到 ⇒ 换不动（⛔ 不把「读不懂」当「可换」） */ }
    }
    // ⛔ 测试缝的**最终判定**处（`QUAY_ANCHOR_BUNDLE_REBUILD_NO_RESTART=1` ⇒ 一个替换进程都不起）：
    // 必须是**最后**一道，⛔ 不是把 `&& !rebuildNoRestart` 并进上面第一条赋值——上面 `!canRefresh &&
    // bundleStale` 那条复核会把它救回来（`preferredAnchorKernel()` 真解析到一份更新的内核）。
    // 覆盖面是**整条自刷新路径**：`stale`（源码在本内核一生里推进）、`mainKernelStale`（主检出内核
    // 推进）与 bundle 重建三条都归零，因此缝的名字（NO_RESTART）与它实际挡住的面对齐（硬规则 3b）。
    // ⛔ 生产不带这个变量 ⇒ 这一行是恒等，产品行为逐字不变。
    if (rebuildNoRestart) canRefresh = false;
    // ── bundle 同步读数（`.quay/anchor.json.bundle`）：六态各自独立，⛔ 不与 fresh 同形 ──────────
    //
    // ⚠️ 这里就是「陈旧且换不动」的**动作面**：它不再只打一行日志——`!canRefresh` 时**机械重建**
    // 本内核的 bundle（跑源树自己的构建脚本），成功后把 `canRefresh` 置真 ⇒ 复用下面那条既有的
    // 整进程自刷新把**重建出来的**那一份加载进来（⛔ 只重建不重启 = 本进程仍跑旧代码，等于把日志里
    // 的建议照抄一遍）。重建失败/无动作可做 ⇒ **如实留痕**并留在原地，取值分别是
    // `stale-rebuild-failed` / `stale-no-action`（⛔ 都不与 `fresh` 同形）。
    {
      const srcDir = bundleStale.length > 0 ? sourceWatch(opts.root, bundleStale[0]).dir : null;
      const srcMtime = bundleStale.length > 0 ? sourceWatch(opts.root, bundleStale[0]).mtimeMs : 0;
      let state: KernelBundleSyncState;
      // 本读数的**适用面** = `mirror` 形态（本内核是一份构建产物、而它的源树在盘上）。源树直跑的
      // 内核（`watched`）与装好的产物（`unwatched`）都没有「bundle 比源树旧」这个量 ⇒ 独立取值
      // `not-evaluated`，⛔ 不与 `fresh` 同形（硬规则 3b；那正是旧形态里它与「一切正常」同形的地方）。
      const anyMirror = [...active.keys()].some((k) => sourceWatch(opts.root, k).state === "mirror");
      if (kernelBuiltAt <= 0 || !anyMirror) {
        state = "not-evaluated";
      } else if (bundleStale.length === 0) {
        state = "fresh";
      } else if (canRefresh) {
        state = "stale-swappable";
      } else {
        // 冷却之外只重试一次成功的重建（成功后本进程内存里仍是旧代码 ⇒ bundleStale 会一直为真；
        // ⛔ 不重试 = 不重建风暴；重启由下面那条既有支路负责）。
        const recent = lastRebuildResult && Date.now() - lastRebuildAtMs < rebuildCooldownMs;
        const succeededBefore = lastRebuildResult?.ok === true;
        if (recent || succeededBefore) {
          state = lastRebuildResult?.ok ? "stale-rebuilt" : "stale-rebuild-failed";
        } else {
          lastRebuildAtMs = Date.now();
          const r = rebuildKernelBundle();
          lastRebuildResult = r;
          lastRebuildIso = new Date(lastRebuildAtMs).toISOString();
          if (r.attempted) {
            log(
              `${ts()} anchor: bundle rebuild ${r.ok ? "OK" : "FAILED"} in ${r.durationMs}ms ` +
              `(kinds=[${bundleStale.join(",")}]; builtAt was ${new Date(kernelBuiltAt).toISOString()}; ` +
              `cmd=${r.command ?? "-"}${r.ok ? "" : `; reason=${r.reason ?? "-"}`})`,
            );
            if (!r.ok && r.outputTail) log(`${ts()} anchor: bundle rebuild output tail:\n${r.outputTail}`);
          } else {
            log(
              `${ts()} anchor: bundle rebuild SKIPPED (${r.reason ?? "no reason given"}) — ` +
              `the stale condition is still true and is reported as such`,
            );
          }
          // 三态可区分（硬规则 3b）：没试过（无动作可用 / 被 kill switch 关掉）与试过但失败
          // ⛔ 不共用「没成功」这一个取值。
          state = r.ok ? "stale-rebuilt" : r.attempted ? "stale-rebuild-failed" : "stale-no-action";
          // ⛔ 重建成功后走既有的整进程自刷新：替换进程加载的**就是**刚重建出来的这一份
          // （`preferredAnchorKernel()` 在本内核就是产物时返回本路径）。
          // ⛔ 测试缝（`QUAY_ANCHOR_BUNDLE_REBUILD_NO_RESTART=1`）**不在这里**拦 —— 见上面
          // `if (rebuildNoRestart) canRefresh = false;` 那处最终判定：缝的覆盖面是整条自刷新路径，
          // 这一行的 `!rebuildNoRestart` 只是让「重建成功后不再置真」，⛔ 单独看它不是那条缝。
          if (r.ok && !rebuildNoRestart) canRefresh = true;
        }
      }
      bundleReading = {
        state,
        kernel: kernelPathForLog || null,
        builtAt: kernelBuiltAt > 0 ? new Date(kernelBuiltAt).toISOString() : null,
        sourceDir: srcDir,
        sourceMtime: srcMtime > 0 ? new Date(srcMtime).toISOString() : null,
        kinds: bundleStale,
        rebuild: lastRebuildResult
          ? { attempted: lastRebuildResult.attempted, ok: lastRebuildResult.ok, reason: lastRebuildResult.reason, command: lastRebuildResult.command, at: lastRebuildIso ?? new Date(lastRebuildAtMs).toISOString() }
          : null,
        at: new Date().toISOString(),
      };
    }
    // 「陈旧」这条**检测**读数：只要陈旧就留痕，⛔ 与「消费者这一趟做成了没有」无关
    // （硬规则 3b —— 补救 seam 被关掉时，陈旧条件必须**仍被报出**，不得静默降级成 fresh）。
    // 只在 kinds 集合变化时打一次（⛔ 不刷屏）；动作结果另有一条 `bundle rebuild …` 行。
    if (bundleStale.length > 0) {
      const key = bundleStale.join(",");
      if (staleBundleLogged !== key) {
        staleBundleLogged = key;
        const srcDir = sourceWatch(opts.root, bundleStale[0]).dir;
        log(
          `${ts()} anchor: STALE BUNDLE — source tree is newer than this kernel's build ` +
          `(kinds=[${key}]; kernel=${kernelPathForLog} builtAt=${new Date(kernelBuiltAt).toISOString()}; ` +
          `source=${srcDir} — no NEWER kernel resolved; the bundle-rebuild consumer below is acting on it ` +
          `(state=${bundleReading.state}, see .quay/anchor.json bundle)`,
        );
      }
    }
    // ── AC-184 自刷新推迟（gap-anchor-self-refresh-defer-while-inflight，见本文件上方该节的四条纪律）──
    //
    // 位置是承重的：**必须在 `canRefresh` 的最终判定之后、`if (canRefresh && !stopping)` 之前**——
    // 之前（`stale`/`bundleStale`/`mainKernelStale`/重建四条支路都还没算完）会让推迟判在一个**可能被后面
    // 推翻的** canRefresh 上；之后则一次孤儿化已经发生。
    //
    // ⛔ 只在 `canRefresh` 为真时才读 store：无事可推迟的趟不需要 /proc 判定（那会变成 500ms 一次的
    // 白烧）；此时读数如实记 `no-refresh-requested` / `fileState: "not-read"`（⛔ 不是「读到 0 条」）。
    {
      const nowMs = Date.now();
      const reading: DispatchStoreReading | null = canRefresh
        ? readDispatchStoreClassified(dispatchStoreFile(opts.root), undefined, resolveWorkerProcessName(opts.root))
        : null;
      // 例程轮那一轴（gap-meta-deciderefreshdefer）：例程轮的 `run()` 不留 dispatch 记录，旧判据结构上
      // 看不见它们 ⇒ 一次刷新会把 quality/goal/meta 的在飞轮记成 abandon。载体 = 与 dispatch store
      // **并列**的第二份输入，预算窗口仍是同一个 `refreshDeferMaxMs`（⛔ 没有第二个字面量）。
      const routineReading: RoutineInflightReading | null = canRefresh
        ? readRoutineInflightClassified(opts.root)
        : null;
      const prevState: AnchorRefreshDeferState = refreshDeferredReading.state;
      if (reading) {
        const d = decideRefreshDefer({
          reading,
          routine: routineReading ?? undefined,
          capMs: refreshDeferMaxMs,
          deferSinceMs: refreshDeferSinceMs,
          nowMs,
        });
        refreshDeferSinceMs = d.deferSinceMs;
        refreshDeferredReading = {
          state: d.state,
          fileState: reading.fileState,
          // ⛔ store 读不懂时条目数/分类计数一律 `null`：`readDispatchStoreClassified` 的 not-evaluated 分支
          //    返回的是**空数组**，把它直接取 length 会把「没读成」伪装成「读到 0 条」（硬规则 3b）。
          entries: reading.status === "ok" ? reading.entries.length : null,
          live: reading.status === "ok" ? reading.live : null,
          residue: reading.status === "ok" ? reading.residue : null,
          // 例程轴同口径：`missing`（本工作区没有这个生产者）与读不懂都不发布成 `[]`（硬规则 3b）。
          routineFileState: routineReading ? routineReading.fileState : "not-read",
          routines: routineReading && routineReading.status === "ok" ? routineReading.liveNames : null,
          routineStale: routineReading && routineReading.status === "ok" ? routineReading.residue : null,
          routineBoundUntil: routineBoundUntilIso(routineReading),
          capMs: refreshDeferMaxMs,
          deferSince: d.deferSinceMs !== null ? new Date(d.deferSinceMs).toISOString() : null,
          remainingMs: d.remainingMs,
          at: new Date(nowMs).toISOString(),
        };
        if (d.defer) canRefresh = false;
        const logKey = `${d.state}/${reading.fileState}/routines:${refreshDeferredReading.routineFileState}`;
        if (d.state !== "no-inflight" && logKey !== lastRefreshDeferLogged) {
          lastRefreshDeferLogged = logKey;
          const budget =
            (d.remainingMs !== null ? `remaining=${d.remainingMs}ms of cap=${refreshDeferMaxMs}ms` : `cap=${refreshDeferMaxMs}ms`) +
            // 推迟**越过** cap 的唯一合法情形必须自证：把「是谁的界撑长了这一趟」写在同一行里
            // （⛔ 只给 remaining ⇒ 读方无从区分「cap 还很大」与「例程自带更长的界」）。
            (refreshDeferredReading.routineBoundUntil !== null
              ? ` (routine declared bound until ${refreshDeferredReading.routineBoundUntil} — exceeds cap by design)`
              : "");
          if (d.state === "deferred-routine") {
            // 点名：哪一 kind 的哪一条例程在飞（`<kind>:<routine>`）。这就是旧判据结构上看不见的那一批。
            const names = refreshDeferredReading.routines ?? [];
            log(
              `${ts()} anchor: AC-184 self-refresh DEFERRED — ${names.length} routine round(s) in flight ` +
              `[${names.join(",")}] (carrier=${refreshDeferredReading.routineFileState}, ` +
              `stale=${refreshDeferredReading.routineStale ?? "not-evaluated"}` +
              `${reading.status === "ok" ? `; dispatch store: entries=${reading.entries.length}, live=${reading.live}, residue=${reading.residue}` : ""}; ` +
              `${budget}, since ${new Date(d.deferSinceMs ?? nowMs).toISOString()}) — this pass does NOT restart the anchor ` +
              `(state=deferred-routine, see .quay/anchor.json refreshDeferred)`,
            );
          } else if (d.state === "deferred") {
            log(
              `${ts()} anchor: AC-184 self-refresh DEFERRED — ${reading.entries.length} dispatch record(s) in flight ` +
              `(store=${reading.fileState}, live=${reading.live}, residue=${reading.residue}; ${budget}, ` +
              `since ${new Date(d.deferSinceMs ?? nowMs).toISOString()}) — this pass does NOT restart the anchor ` +
              `(state=deferred, see .quay/anchor.json refreshDeferred)`,
            );
          } else if (d.state === "released-budget") {
            log(
              `${ts()} anchor: AC-184 refresh deferral RELEASED — budget exhausted (${budget}) with ` +
              `${reading.entries.length} dispatch record(s) still in the store (live=${reading.live}, ` +
              `residue=${reading.residue})` +
              `${refreshDeferredReading.routines && refreshDeferredReading.routines.length > 0
                ? ` and routine round(s) in flight [${refreshDeferredReading.routines.join(",")}]`
                : ""}; proceeding with the refresh (adoption reconciles the remnant; ` +
              `state=released-budget, see .quay/anchor.json refreshDeferred)`,
            );
          } else if (d.state === "routine-not-evaluated") {
            log(
              `${ts()} anchor: routine-round in-flight carrier NOT EVALUATED (fileState=${refreshDeferredReading.routineFileState}) — ` +
              `cannot tell whether a routine round is in flight, so this is NOT treated as an empty carrier; ` +
              `proceeding with the AC-184 refresh (state=routine-not-evaluated, see .quay/anchor.json refreshDeferred)`,
            );
          } else {
            log(
              `${ts()} anchor: dispatch store NOT EVALUATED (fileState=${reading.fileState}) — ` +
              `cannot tell whether a worker is in flight, so this is NOT treated as an empty store; ` +
              `proceeding with the AC-184 refresh (state=store-not-evaluated, see .quay/anchor.json refreshDeferred)`,
            );
          }
        }
      } else {
        refreshDeferredReading = {
          state: "no-refresh-requested", fileState: "not-read", entries: null, live: null, residue: null,
          routineFileState: "not-read", routines: null, routineStale: null, routineBoundUntil: null,
          capMs: refreshDeferMaxMs, deferSince: null, remainingMs: null, at: new Date(nowMs).toISOString(),
        };
        lastRefreshDeferLogged = null;
      }
      // 结局变化 ⇒ 立刻把读数写进 `.quay/anchor.json`（writeState 本趟已跑过；⛔ 不每趟双写）。
      // ⚠️ `bundle.state` 仍可能是 `stale-swappable`：那说的是「换得动」，本读数说的是「此刻换不换」，
      //    两者是不同的问题，⛔ 不互相覆盖（推迟结束那一趟 bundle 读数自然随之推进）。
      if (refreshDeferredReading.state !== prevState) writeState(snap);
    }
    if (canRefresh && !stopping) {
      log(
        `${ts()} anchor: restarting anchor (AC-184 self-refresh; kinds=[${stale.join(",")}]` +
        `${bundleStale.length > 0 ? `, stale bundle: kinds=[${bundleStale.join(",")}]` : ""}` +
        `${mainKernelStale ? `, main-checkout kernel advanced: ${mainKernelPath}` : ""})`,
      );
      const r = opts.selfRefresh
        ? opts.selfRefresh.spawnReplacement()
        : spawnAnchor(opts.root, { logFile, takeoverPid: process.pid });
      if (r.error || r.pid === null) {
        log(`${ts()} anchor: self-refresh spawn FAILED (${r.error ?? "no pid"}) — staying up rather than dying`);
      } else {
        await new Promise<void>((res) => setTimeout(res, 1000));
        // ⚠️ `r.pid` 是**替换 anchor 自己的 pid**，⛔ 不是 `systemd-run` 的 launcher pid：替换者自
        // 2026-12-16 起是一个 `--unit=quay-anchor-*.service`（带 `Restart=on-failure`），而**服务单元
        // 会 fork** —— `spawn` 返回的 pid 是那个立刻退出的 launcher。`spawnAnchor` 因此把
        // `systemctl --user show <unit> -p MainPID` 的结果作为 pid 返回（`resolveAnchorSpawnPid`）；
        // 若这里拿到的是 launcher pid，下面这条 1s 存活检查会**永远**假红，自刷新就再也不交棒。
        if (!pidAlive(r.pid)) {
          log(`${ts()} anchor: replacement pid=${r.pid} died within 1s — staying up rather than dying`);
        } else {
          log(`${ts()} anchor: replacement pid=${r.pid} alive — stopping this anchor`);
          // 交棒退出：这是三条退出路径里的**自刷新**（`exitKind=self-refresh`），⛔ 与信号停机同形。
          requestAnchorStop("self-refresh");
        }
      }
    }

    if (stopping) {
      if (active.size === 0) break;
      const draining = [...active.keys()];
      // 上界来自派发记录自己的声明（见 shutdownWaitReading 的头注释）：不可脱钩的 fan-in 收尾是
      // 真实工作，⛔ 不按一个与本工作无关的固定秒数把它截断。记录声明了截止 ⇒ 等到那个时刻；记录
      // 存在但无声明截止 ⇒ 等它收尾（安全上界 = 既有接管观察窗）；store 空/读不懂 ⇒ 既有宽限。
      const shutdownWait = shutdownWaitReading({
        graceMs: shutdownGraceMs,
        reading: readDispatchStoreClassified(
          dispatchStoreFile(opts.root), undefined, resolveWorkerProcessName(opts.root),
        ),
        stopRequestedAtMs: stopRequestedAt,
        nowMs: Date.now(),
        noDeadlineFallbackMs: takeoverAbandonWatchMs(),
      });
      const waitKey = `${shutdownWait.source}/${shutdownWait.entries ?? "null"}`;
      if (shutdownWait.source !== "grace" && shutdownWait.source !== "store-not-evaluated" && waitKey !== lastShutdownWaitLogged) {
        lastShutdownWaitLogged = waitKey;
        log(
          `${ts()} anchor: shutdown wait extended beyond the ${shutdownGraceMs}ms grace — ` +
          `source=${shutdownWait.source}, dispatch record(s)=${shutdownWait.entries ?? "not-evaluated"} ` +
          `(live=${shutdownWait.live ?? "not-evaluated"}, residue=${shutdownWait.residue ?? "not-evaluated"})` +
          `${shutdownWait.declaredDeadlineMs !== null
            ? `, declared deadline=${new Date(shutdownWait.declaredDeadlineMs).toISOString()}`
            : `, no declared deadline (the records themselves say "no timeout" ⇒ wait for the loop to finish; ` +
              `safety bound = the existing takeover watch, until ${new Date(shutdownWait.deadlineMs).toISOString()})`}` +
          ` — still draining: [${draining.join(",")}] (in-flight children are independent OS processes, SPEC §6.9 inv.3)`,
        );
      }
      if (Number.isFinite(shutdownWait.deadlineMs) && Date.now() > shutdownWait.deadlineMs) {
        // ⚠️ 逐字保留「shutdown grace … exceeded … exiting anyway」这句：既有测试与运维读面按它判读
        //    （driver-anchor-stop / -takeover 两组断言）。本任务新增的成因读数**追加**在行尾。
        log(
          `${ts()} anchor: shutdown grace ${shutdownGraceMs}ms exceeded with loop(s) still draining: [${draining.join(",")}]` +
          ` — exiting anyway (their in-flight children are independent OS processes and are NOT killed, SPEC §6.9 inv.3)` +
          ` [shutdown wait: source=${shutdownWait.source}` +
          `${shutdownWait.declaredDeadlineMs !== null ? `, declared deadline=${new Date(shutdownWait.declaredDeadlineMs).toISOString()}` : ""}]`,
        );
        // ⛔ 这条判据**同时**是「收尾等待不必再跑」的结论：下面那段等待等的就是这些循环，而它们**刚刚**
        //    被判定为不会收尾。记下来供收尾段跳过它（见 `graceExceeded` 的声明处）。
        graceExceeded = true;
        break;
      }
      if (passes % 60 === 0) log(`${ts()} anchor: stopping — ${active.size} loop(s) still draining: [${draining.join(",")}]`);
    }
    if (opts.maxReconcilePasses != null && passes >= opts.maxReconcilePasses) {
      // 自停机（reconcile 预算用尽）⇒ 主循环自己结束、零循环在跑 ⇒ `exitKind=drain-complete`
      // （⛔ 不是 `graceful-stop`：没有任何外部信号，也没有交棒）。
      requestAnchorStop("max-passes");
      // 给循环一个收尾窗口；⛔ 不无限等（测试缝专用）。
      const deadline = Date.now() + 10_000;
      while (active.size > 0 && Date.now() < deadline) await new Promise<void>((r) => setTimeout(r, 100));
      break;
    }
  }

  // 等循环收尾（⛔ 有界：worker 的在飞子进程可能还在跑，但那个「还在跑」在结构上可以无界——见上面
  // shutdownGraceMs 的注释）。宽限之外不再等：在飞 worker 子进程是独立 OS 进程，⛔ 不因本进程退出而死。
  //
  // ⛔⛔ **宽限超时那条路跳过本等待**（gap-anchor-grace-exceeded-exit-waits-another-60s-widening-every-
  //    takeover-gap，实测 2026-10-14）：上面那条 break 的判据就是「这些循环不会收尾」，再为它们等
  //    `min(60_000, shutdownGraceMs)` 是自相矛盾；而实测它**几乎必然跑满**——在飞 worker 的
  //    `--timeout` 缺省 0 ⇒ worker 常驻循环的 `running.length === 0` 在结构上可以永远不成立。代价是交接期一段
  //    **无 driver 派发/收养**的窗口（ClaudeCodeUI 7/7 接管落在 60–61s；quay 最近 12 次里 10 次
  //    60–61s，其余 27/30/72s），而下一个收尾的 worker 就落在这个窗口里变成孤儿。
  //    ⚠️ 另一条出路（把余量调大）被 D2 的注释否掉了：那是**看见**延迟，不是**去掉**延迟。
  // ⛔ 正常停机路径不受影响，两条各自可核：
  //    ① `active.size === 0` 那条 break（循环都已收尾）—— 本等待对空集合恒为空转；
  //    ② `maxReconcilePasses` 测试缝那条 —— 它自带 10s 收尾窗口，本等待是它的兜底，缝不设 `graceExceeded`。
  if (!graceExceeded) {
    const deadline = Date.now() + Math.min(60_000, shutdownGraceMs);
    while (active.size > 0 && Date.now() < deadline) await new Promise<void>((r) => setTimeout(r, 200));
  }
  // 逐 kind 摘掉 pid 载体：留着死 pid 会让下一次 `start` 读到「有个 driver 在跑」（硬规则 3b）。
  for (const kind of KNOWN_KINDS) {
    try { fs.rmSync(statePaths(opts.root, kind).driverPidFile, { force: true }); } catch { /* ignore */ }
  }
  try { fs.rmSync(paths.pidFile, { force: true }); } catch { /* ignore */ }
  try { fs.rmSync(paths.stateFile, { force: true }); } catch { /* ignore */ }
  releaseAnchorStartLock(opts.root);
  // ── 退出记录（最后一步：清理**之后**——硬规则 7）────────────────────────────────────────────────
  // 三条干净退出路径各自可辨（见 driver-runtime 的 `AnchorExitKind` 头注释）：
  //   self-refresh  ⇒ 交棒退出；graceful-stop ⇒ 信号停机的退出；drain-complete ⇒ 自停机退出。
  // ④ 兜底 `error`：主循环结束了却**没有任何请求来源**（结构上不该发生）——⛔ 不把它折成任何一条干净
  //    退出（硬规则 3b：读不懂输入 ⇒ 不得返回与「合格」同形的值）。
  const exitKind: AnchorExitKind =
    stopCause === "self-refresh" ? "self-refresh"
    : stopCause === "signal" ? "graceful-stop"
    : stopCause === "max-passes" ? "drain-complete"
    : "error";
  const exitReason =
    exitKind === "error" ? "loop-exited-without-stop-request"
    : exitKind === "graceful-stop" && graceExceeded ? "shutdown-grace-exceeded"
    : null;
  const recorded = writeExitRecord("exited", exitKind, exitReason);
  log(
    `${ts()} anchor: exited (remaining loops=${active.size}) ` +
    (recorded === "written"
      ? `exitKind=${exitKind}${exitReason ? ` reason=${exitReason}` : ""}`
      : recorded === "seam"
        ? `exitKind=NOT-RECORDED (seam QUAY_ANCHOR_EXIT_RECORD_NO_EXIT_WRITE=1 — the reader will report unrecorded-exit)`
        : `exitKind=NOT-RECORDED (the exit-record write FAILED — disk/permission; the reader will report unrecorded-exit)`),
  );
  return 0;
}

// ── CLI ────────────────────────────────────────────────────────────────────────────────────────────

const USAGE = [
  "driver-anchor — GOAL-017/AC-255：一个进程承载若干 driver kind 的常驻循环（SPEC §7 阶段 C / §6.1）。",
  "  node --experimental-strip-types plugin/scripts/driver-anchor.ts __anchor --root <repo> \\",
  "    [--kinds a,b] [--takeover <pid>] [--restart-delay <s>] [--reconcile-ms <ms>] [--max-reconcile-passes <n>]",
  "  __anchor                 常驻（⛔ 内部模式；用户面是 `quay driver start|stop --kind X`，经 driver-runtime 调本入口）",
  "  --kinds a,b              启动托管的 kind 集合（缺省 = .quay/anchor-desired.json > 全部六个）",
  "  --takeover <pid>         等该 pid 退出后再接管（源码自刷新用）",
  "  --restart-delay <s>      事件循环层 respawn 退避基准（缺省 5）",
  "  --reconcile-ms <ms>      期望态 reconcile 周期（缺省 500）",
  "  --max-reconcile-passes <n>  测试缝：跑满 N 轮后停机",
].join("\n");

export async function main(argv: string[]): Promise<number> {
  const args = argv.slice(2);
  const cmd = args[0] ?? "";
  let root = "";
  let kinds: DriverKind[] | undefined;
  let takeoverPid: number | null = null;
  let restartDelaySecs = 5;
  let reconcileMs = 500;
  let maxReconcilePasses: number | null = null;

  if (cmd !== "__anchor") {
    process.stderr.write(`driver-anchor: unknown mode "${cmd}"\n${USAGE}\n`);
    return 2;
  }
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a === "--root") root = args[++i];
    else if (a === "--kinds") kinds = String(args[++i]).split(",").filter((k): k is DriverKind => KNOWN_KINDS.includes(k as DriverKind));
    // `--takeover <pid>`：**唯一**一条 anchor 存活时换内核的路径（drain/stop 都到不了——见
    // driver-runtime.ts 的 `workerStopUnreachableNote` 与 `spawnAnchor` 上的三步配方）。
    // 语义：本进程先等 <pid> 退出才起任何循环（⛔ 旧进程活着时绝不起第二份 loop）；超预算只把这次
    // 交接标成异常并**继续等**（D3）。⛔ 它不是 `stop` 的替代品、也不停任何东西——操作者仍需对旧
    // anchor 发 SIGTERM 才能让这条等待结束；未暴露为任何 CLI verb。
    else if (a === "--takeover") takeoverPid = Number(args[++i]);
    else if (a === "--restart-delay") restartDelaySecs = Number(args[++i]);
    else if (a === "--reconcile-ms") reconcileMs = Number(args[++i]);
    else if (a === "--max-reconcile-passes") maxReconcilePasses = Number(args[++i]);
    else if (a === "--help" || a === "-h") { process.stdout.write(`${USAGE}\n`); return 0; }
    else { process.stderr.write(`driver-anchor: unknown argument: ${a}\n${USAGE}\n`); return 2; }
  }
  if (!root) {
    process.stderr.write(`driver-anchor: --root is required\n${USAGE}\n`);
    return 2;
  }
  if (takeoverPid !== null && !Number.isFinite(takeoverPid)) takeoverPid = null;
  return await runAnchor({ root, kinds, takeoverPid, restartDelaySecs, reconcileMs, maxReconcilePasses });
}

if (isDirectEntry(import.meta, undefined, "driver-anchor")) {
  // ⚠️ 显式 process.exit（⛔ 不是只设 exitCode）：常驻循环用 setTimeout 链把自己挂在事件循环上，
  // 即使 runAnchor 已经返回、Node 也不会自行退出——实测一次真实 SIGTERM 之后日志已写完「shutdown
  // grace exceeded … exiting anyway」而进程又活了 10 分钟以上。设 exitCode 只影响「如果它退出时的
  // 退出码」，⛔ 不产生退出。这里退出的是**调度者**；在飞 worker 子进程是独立 OS 进程，不受影响。
  main(process.argv).then((code) => {
    process.exit(code);
  });
}
