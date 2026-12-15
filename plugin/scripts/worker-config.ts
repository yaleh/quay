// worker-config.ts — worker 驱动的【配置解析】单一真相源（从 worker-driver.ts 抽出，
// tasks/gap-routine-architecture-analysis-god-file-worker-driver-10276-lines-revaluation-t，依据
// docs/analysis/worker-driver-decomposition-investigation.md §AC4 第二期 R9）。
//
// WHY 抽（可核，不是「看起来复杂」）：这一簇是【纯解析】——每个函数只做「字符串/缺省 → 有界数值」，
// 唯一外部依赖是声明式配置面（driver-config.ts 的 loadDriverConfig，drivers.yml 单一真相源）与两个
// 缺省常量。它不调用驱动的任何编排/落盘函数、不持有状态、不碰磁盘（除配置读取）⇒ 抽出去是一条
// 【单向边】，⛔ 不造值环（import-graph-check 的 valueSccs 棘轮基线 = 0；本模块 ⛔ 不 import
// worker-driver.ts）。
//
// 装的是什么：
//   · signalExitCode —— 信号 → shell 惯例退出码（128+signum 的映射）。
//   · resolveConcurrency —— 并发上限：显式 N > 声明式 cap > 任务数（⛔ 无字面量，不读 env）。
//   · parse* —— 六个 CLI flag 的 fail-to-default 解析（--timeout / --interval / --reconcile-interval /
//     --max-retries / --dispatch-wake-mode / --dispatch-wake-debounce-ms）。
//   · RESIDENT_INTERVAL_MS_DEFAULT / RECONCILE_INTERVAL_SECS_DEFAULT —— 上面两个 parse 的缺省来源，
//     值一律派生自 driver-config（⛔ 本模块没有独立字面量）。
//
// 纪律（不随代码过期）：parse* 一律 **fail-to-default**——⛔ 不因 flag 拼写炸常驻循环；「缺省」与
// 「非法」在返回面上同形是【本族刻意的取舍】（两者都该让循环继续跑），但与「读不懂」的其它判定不同，
// 这里不存在第三个需要区分的动作。消费者：worker-driver.ts（import 后 re-export，既有 test 的
// import 面逐字不变）。

import { defaultDriverConfig, loadDriverConfig } from "./driver-config.ts";
import { RETRY_CAP_DEFAULT } from "./driver-filters.ts";
import { WAKE_EVENT_COALESCE_MS_DEFAULT } from "./driver-runtime.ts";

/** 常驻循环【无在飞 worker 且瞬时 WAIT】时的轮询间隔（ms，测试缝经 --interval 传小值）。与
 *  promotion-driver 的 INTERVAL_MS_DEFAULT 同语义：resource-gate-wait / pool-empty 是瞬时态
 *  （闸随负载降会放行、池随 promotion-driver 持续补），等 intervalMs 后重读而非退出
 *  （gap-worker-driver-stopreason-latch-permanent-stop）。AC155：值从 driver-config 的
 *  drivers.yml 派生（单一真相源，⛔ 本文件不再有独立字面量）。 */
export const RESIDENT_INTERVAL_MS_DEFAULT = defaultDriverConfig().worker.intervalMs;

/** 协调地板（gap-worker-driver-reconcile-interval，SPEC §5.5）的缺省周期：至少每 N 秒协调一次，
 *  哪怕所有边沿事件（worker 退出）都丢了 ⇒ 降级「慢但正确」而非「静默停摆」（AC155 AC3 兜底轮询）。
 *  缺省【保守】——协调一趟只是读文件+扫进程+算 diff（配合异步化后廉价且有界），300s = 5 分钟：
 *  远小于停摆窗口（今日实测 1h48m），又不会高频重算 ready 池浪费资源（硬规则 4 推论：成本结构已知
 *  为「廉价」后才设值）。AC155：值从 driver-config 的 drivers.yml 派生（单一真相源）。 */
export const RECONCILE_INTERVAL_SECS_DEFAULT = defaultDriverConfig().worker.reconcileIntervalSecs;

/** 常见信号的 shell 惯例退出码（128+signum）；未知信号给 0（被杀本身已是非零）。 */
export function signalExitCode(signal: string): number {
  const map: Record<string, number> = { SIGHUP: 1, SIGINT: 2, SIGQUIT: 3, SIGKILL: 9, SIGTERM: 15 };
  return map[signal] ?? 0;
}

/**
 * 并发上限（AC116 阶段 2 ①）：显式 N 优先 → 声明式配置 cap（driver-config 单一真相源，AC155——
 * ⛔ 不再读 QUAY_MAX_TASK_SUBAGENTS env）→ 任务数（无字面量，不依赖宿主规格）。驱动数自己的
 * 子进程，达 cap 则等一个结束再起下一个。`configCap` = 调用方经 driverCap(root,"worker") 现读的
 * drivers.yml cap（纯函数，不自己碰 fs/env）。
 */
export function resolveConcurrency(
  explicit: number | undefined,
  taskCount: number,
  configCap?: number,
): number {
  if (explicit != null && Number.isInteger(explicit) && explicit >= 1) return explicit;
  if (configCap != null && Number.isInteger(configCap) && configCap >= 1) return configCap;
  return Math.max(1, taskCount);
}

/** 解析 --timeout <ms>（毫秒）。缺省/非法 → 0 = 无超时（SPEC §4④ 先无阈值）。 */
export function parseTimeoutMs(raw: string | undefined): number {
  if (raw == null) return 0;
  const n = Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 解析 --interval <ms>（常驻循环无在飞 worker 且瞬时 WAIT 时的轮询间隔）。缺省 = drivers.yml 的
 *  interval_ms（root 缺省时回退 RESIDENT_INTERVAL_MS_DEFAULT 常量）；非法（非有限 / 负数）⇒ 缺省
 *  （⛔ 不因 flag 拼写炸常驻循环）。 */
export function parseIntervalMs(raw: string | undefined, root?: string): number {
  const def = root ? loadDriverConfig(root).worker.intervalMs : RESIDENT_INTERVAL_MS_DEFAULT;
  if (raw == null) return def;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : def;
}

/** 解析 `--dispatch-wake-mode <polling|event>`（gap-event-dispatch-wakeup-fallback）。缺省/非法 ⇒
 *  `polling` —— **生产默认必须是 polling**（只在统一 tasks/h +10%/95% CI 与四项 guardrail 通过后才可
 *  切换；当前 72h 读数是 MAINTAIN）。⛔ 不因 flag 拼写改变生产默认。 */
export function parseDispatchWakeMode(raw: string | undefined): "polling" | "event" {
  return raw === "event" ? "event" : "polling";
}

/** 解析 `--dispatch-wake-debounce-ms <ms>`；缺省/非法 ⇒ 250（WAKE_EVENT_COALESCE_MS_DEFAULT）。 */
export function parseDispatchWakeDebounceMs(raw: string | undefined): number {
  if (raw == null) return WAKE_EVENT_COALESCE_MS_DEFAULT;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : WAKE_EVENT_COALESCE_MS_DEFAULT;
}

/** 解析 --reconcile-interval <s>（秒，协调地板周期）。缺省 = drivers.yml 的 reconcile_interval_secs
 *  （root 缺省时回退 RECONCILE_INTERVAL_SECS_DEFAULT 常量，保守）；非法（非有限 / 负数）⇒ 缺省
 *  （⛔ 不因 flag 拼写炸常驻循环）。返回毫秒（内部统一用 ms）。 */
export function parseReconcileIntervalSecs(raw: string | undefined, root?: string): number {
  const def = root ? loadDriverConfig(root).worker.reconcileIntervalSecs : RECONCILE_INTERVAL_SECS_DEFAULT;
  if (raw == null) return def * 1000;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) * 1000 : def * 1000;
}

/** 解析 --max-retries <n>（重试上限，gap-worker-driver-retry-cap-not-wired）。缺省 RETRY_CAP_DEFAULT
 *  （与 promotion 的 --max-fix-retries 同值单一真相源）；非法（非正整数）⇒ 缺省（⛔ 不因 flag 拼写
 *  炸常驻循环——与本文件其它 parse* 助手的 fail-to-default 约定一致）。 */
export function parseMaxRetries(raw: string | undefined): number {
  if (raw == null) return RETRY_CAP_DEFAULT;
  const n = Number(raw);
  return Number.isInteger(n) && n >= 1 ? n : RETRY_CAP_DEFAULT;
}
