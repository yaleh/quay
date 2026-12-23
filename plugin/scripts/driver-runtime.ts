// plugin/scripts/driver-runtime.ts — AC151: 两级分层抽象（Layer 0 driver-runtime + Layer 1a/1b）。
// (tasks/gap-ac151-two-level-driver-layer-landing)
//
// WHY THIS EXISTS（manager-phase-goal.md ### AC151 / SPEC-unified-driver-architecture §2.1）：
// promotion-driver 与 worker-driver 各自独立发明了同一套常驻驱动骨架（reap/派发/判停/round 心跳/控制面/
// liveness），且真正 supervisor（respawn/pid 记账/8 张 registry 表）一直住在 bash 里
// （promotion-driver-launch.sh），测试只能黑盒 spawn 整个进程。人 2026-08-23 逐字裁定「这不是可选项、
// 不是迁移期并存」：supervisor 港进 TS，cli/driver.ts 由 spawnSync 薄壳变真正实现入口。
//
// ⛔ 不是一个 kernel + N 个平级 plugin，是【两级】抽象：
//
//   Layer 0 · driver-runtime（三种 driver 全部共享）
//     supervisor   respawn / pid 记账 / stop sentinel / 8 张 registry 表（由 .sh 港进）
//     loop         round 计数 / 信号处理 / 异步 spawn 原语（runAsync）
//     trigger      兜底轮询（interval）+ 事件订阅（提前唤醒，⛔ 非替代轮询）
//     stopCondition halt(控制面) ∧ resourceGate ∧ kind 自定终止
//     heartbeat    每轮无条件写一条 round 记录（appendHeartbeatLine）
//     controlPlane MCP（halt/preference/forceDispatch，⛔ 非 worker 私产）
//     notify       send-to-session → manager（notifyManager）
//     profile      LLM 调用配置解析（launchArgv，AC140 单一构造点）
//     ResultVocab  ⛔ 输出词表强制含【无法评估】态（driver-result.ts）
//
//   Layer 1a · task-processing（promotion/worker 继承 0+1a）
//     source    候选池（ready-pool-check，参数化）
//     filters   ⛔ 可组合谓词【列表】（driver-filters.ts，AC152）
//     select    策略（全部合格 | LLM 选一）
//     act       spawn LLM worker（按 role profile = launchArgv）
//     verify    ⛔ 独立复核（driver-result.ts verifyIndependently，AC153）
//     outcome   task-keyed 记录（统一信封）
//
//   Layer 1b · routine（outer-kind 继承 0+1b）
//     routines  [{name, schedule, run() → Facts}]
//     schedule  复用 routine-scheduler.ts 判定函数（isDue）
//     collect   汇集 Facts
//     report    经 notify 上报
//
// 取假（AC1，一条命令可验）：
//   ① outer-kind（1b）被骨架强制实现空的候选池/选择/verify 三段 ⇒ 假（那三段属 1a，⛔ 不属于 0）。
//     结构保证：Layer 1b 的例程契约（RoutineSpec）不引用 Layer 1a 的 source/select/verify——1b 只 import
//     Layer 0（循环/心跳/判停经 import，非重实现），outer-kind 继承 0+1b 时结构上无法被迫实现 1a 三段。
//   ② 1b 重新实现了一份 Layer 0 已有的循环/心跳/判停 ⇒ 假（分层没起作用）。
//     结构保证：stopCondition/heartbeat/notify 只在本文件（Layer 0）定义一次，1a/1b 都经 import 消费。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { fileURLToPath } from "node:url";
import { spawn, spawnSync, execFileSync } from "node:child_process";
import { isDirectEntry, flagValue, sleep, readFrontmatter } from "./gate-script-base.ts";
// watch 作用域（gap-meta-watchedmax）：注释里提到一个路径不算依赖 —— 只在**代码位置**匹配 import 说明符，
// 复用既有的 length-preserving 遮蔽实现（硬规则 1/2：⛔ 不在这里手搓第二个 strip 器）。
import { codeOnlyText } from "./source-text-lib.ts";
// 回读面载体的原子写只有一份实现（kernel `writeJsonAtomic`）。anchor 退出记录（ANCHOR_EXIT_REL）与其他
// `.quay/*.json` 回读面同款：⛔ 不在这里内联第二份 tmp+rename（finding `write-state-atomic-split`）。
import { writeJsonAtomic } from "./write-json-atomic.ts";
// Layer 0 · 主检出推导（order-independent，gap-main-checkout-root-derivation-recurs-three-sites）。
import { mainCheckoutRoot, repoRoot } from "./repo-root.ts";
// Layer 0 · the doc-branch ACTIVATION preflight's two SINGLE SOURCES: the ONE name resolver (Core
// config leaf — ⛔ importing `init.ts` here would drag a 63-file closure into every resident driver)
// and the ONE invariant/judgment (`core/branch-model.ts`, whose own closure is ancestry + git-runner).
import { resolveDocBranchName } from "../../packages/quay/src/core/config.ts";
import { checkDocBranchInvariant, ensureDocBranch } from "../../packages/quay/src/core/branch-model.ts";
// Layer 1a · filters（AC152 单一实现：可组合谓词列表，两 driver 共用）。
import { TASK_FILTERS, applyTaskFilters, makeFilterContext, allDepsDone, readTaskStatus } from "./driver-filters.ts";
// Layer 0 · ResultVocab + verify（AC153 单一实现：核心不变式 + 词表强制含 not-evaluated）。
import {
  verifyIndependently,
  verified,
  notEvaluated,
  failed,
  type DriverResult,
} from "./driver-result.ts";
// Layer 0 · controlPlane / controlState / resourceGate（AC150 单一实现）。
import {
  resourceGateCheck,
  isHalted,
  checkFastActivationSafety,
  readControlState,
  writeControlState,
  applyHalt,
  applyPreference,
  applyForceDispatch,
  knownCallers,
  resolveCaller,
  headerValue,
  serveControlPlane,
  CONTROL_STATE_REL,
  PROMOTION_CONTROL_STATE_REL,
  type ControlPlaneHandle,
  type DiskStopReading,
} from "./driver-shared.ts";
// Layer 1b · schedule（routine-scheduler 判定函数，⛔ 不新造定时器）。
import { isDue } from "./routine-scheduler.ts";
// Layer 0 · profile → L2 policy（gap-driver-binding-semantic-kind-to-profile：launchArgv 经 policy 解析
// 语义 kind → profile，⛔ 不各自解析 profiles.yml / 不硬编码 launcher/model）。
import { loadProfiles, resolveRole, readRoleProvenance, type ProfilesConfig, type ValueSource } from "./profile-policy.ts";
import { rootsFromEnv, mcpConfigArgvSuffix, type McpConfigRoots } from "./mcp-blacklist-resolve.ts";

// ── Layer 0 · ResultVocab / controlPlane（re-export，单一真相源）────────────────────────────────────
// 三种 driver 全部经本文件消费这些词表/控制面；⛔ 不得在 kind 里另写一份。
export { verifyIndependently, verified, notEvaluated, failed };
export type { DriverResult };
export {
  resourceGateCheck,
  isHalted,
  checkFastActivationSafety,
  readControlState,
  writeControlState,
  applyHalt,
  applyPreference,
  applyForceDispatch,
  knownCallers,
  resolveCaller,
  headerValue,
  serveControlPlane,
  CONTROL_STATE_REL,
  PROMOTION_CONTROL_STATE_REL,
};
// Layer 0 · 常驻循环停机控制器（residentLoopStop，单一实现于 driver-shared.ts）：outer / promotion /
// quality-gate 三循环共用——finding `driver-sleep-requeststop-triple`（semantic-dedup-scan）抽出。
export { residentLoopStop, DISK_STOP_POLL_MS_DEFAULT, type DiskStopReading, type ResidentLoopStop, type ResidentLoopStopOptions } from "./driver-shared.ts";
// Layer 1a · filters（re-export，两 driver 经本文件消费同一谓词列表）。
export { TASK_FILTERS, applyTaskFilters, makeFilterContext, allDepsDone, readTaskStatus };

// ── Layer 0 · dispatch wake events（task gap-event-dispatch-wakeup-fallback）───────────────────────
//
// 病根：常驻 worker 环发现「槽空了 / 任务变 ready / 依赖完成 / Touches 阻塞释放」的**唯一**途径是无在飞
// 时的 ~50s 轮询（`sleep(intervalMs)`）。dispatch-gap 仪器的 72h 读数（docs/analysis/dispatch-gap-72h.json）
// 把 poll-wait 单独计量，任务据此要求 EVENT-DISPATCH：真实状态变化**立刻唤醒**同一选择环，而**有界轮询
// 保留为丢事件 / 重启 fallback**（⛔ 不得移除、不得延长——那是「慢但正确」的兜底，不是旧实现的遗留）。
//
// 分工（⛔ 不写第二条派发路径：唤醒只让循环回到同一个 applyTaskFilters/selector/dispatch 权威路径）：
//   · carrier  `<root>/.quay/dispatch-wake-events.jsonl` —— 追加式，一行一个完整事件，`seq` 单调。
//   · cursor   `<root>/.quay/dispatch-wake-cursor.json` —— `{consumed:<已消费行数>, lastEventId, ts}`。
//     重启 replay = 只重放 `line > consumed` 的事件；按 `eventId` 去重 ⇒ 重复事件幂等。
//     ⚠️ 用**行号**而不是 writer 的 `seq` 作游标：多个进程可能同时追加、各自 r/m/w 取到的 max seq 会撞；
//     行的物理顺序是追加顺序，跨 writer 仍是全序（seq 只是同一 writer 内的单调标记，进记录便于诊断）。
//   · queue    `DispatchWakeQueue` —— burst 去抖（静默窗）+ 最大延迟上限、按 eventId 去重、回答「该醒了没」。
//   · observer `DispatchWakeObserver` —— store 侧两类事件的**生产者**：`fs.watch(<root>/tasks/…)` 用
//     inotify（⛔ 不是又一个 poll），状态迁移 ⇒ `task-status`；迁移到 done ⇒ 对其每个 dependent
//     `dep-complete`。会话侧两类（`slot-release` / `touches-release`）由常驻环在 worker 终态自己发。
//
// 三态（硬规则 3b）：observer 只有 `watching` / `unavailable`（+ 未 start）。**watch 不可用 ≠ 没有事件
// 发生**——必须如实记录，因为此时 fallback 是唯一唤醒路径。⛔ 不得让「没在看」与「看了没事件」同形。

/** 事件 carrier（相对 workspace root）。 */
export const DISPATCH_WAKE_EVENTS_REL = ".quay/dispatch-wake-events.jsonl";
/** 消费游标（相对 workspace root）。 */
export const DISPATCH_WAKE_CURSOR_REL = ".quay/dispatch-wake-cursor.json";

/** 四类 wake 事件（任务 Proposal 的四类真实状态变化）。枚举而非布尔：新增一类 = 这里加一个词。 */
export const DISPATCH_WAKE_CLASSES = ["task-status", "slot-release", "dep-complete", "touches-release"] as const;
export type DispatchWakeClass = (typeof DISPATCH_WAKE_CLASSES)[number];

/** 去抖静默窗（ms）：最后一个事件之后安静这么久才唤醒一次（burst 合并）。 */
export const WAKE_EVENT_COALESCE_MS_DEFAULT = 250;
/** 去抖最大延迟（ms）：持续 burst 下也必须醒一次，⛔ 不无限推迟。 */
export const WAKE_EVENT_MAX_DELAY_MS_DEFAULT = 2000;

export function dispatchWakeEventsFile(root: string): string {
  return path.join(root, DISPATCH_WAKE_EVENTS_REL);
}
export function dispatchWakeCursorFile(root: string): string {
  return path.join(root, DISPATCH_WAKE_CURSOR_REL);
}

export interface DispatchWakeInput {
  class: DispatchWakeClass;
  task?: string | null;
  detail?: string;
}

export interface DispatchWakeEvent {
  /** 去重键。同一 eventId 出现两次（重放/重复追加）⇒ 只计一次（幂等）。 */
  eventId: string;
  /** writer 侧单调序（同一 writer 内严格递增；仅诊断用，⛔ 不当跨进程游标）。 */
  seq: number;
  ts: string;
  class: DispatchWakeClass;
  task: string | null;
  detail: string;
  /** 在 carrier 中的**完整行**物理序号（1-based）——消费游标的唯一口径。 */
  line: number;
}

interface DispatchWakeCarrier {
  events: DispatchWakeEvent[];
  /** carrier 里已完整写入的行数（torn 尾行不计——「还没写完」不是「已写的事件」）。 */
  totalLines: number;
  /** 末尾是否有未写完的片段（另一个 writer 正在追加）。真 ⇒ 追加前必须先补一个换行，否则新事件会
   *  接在片段后面变成一条无法解析的行（丢事件且无痕）。 */
  tornTail: boolean;
}

function isDispatchWakeClass(x: unknown): x is DispatchWakeClass {
  return typeof x === "string" && (DISPATCH_WAKE_CLASSES as readonly string[]).includes(x);
}

/** 读 carrier 全文并按行解析。torn 尾行（没有结尾换行的那一行）按「还没写完」丢弃——与 round/outcome
 *  载体的读法同款（gap-driver-test-fixture-json-read-before-write-complete-race）。malformed 完整行
 *  占一个物理行号但不出现在 events 里（⛔ 不让后续行的游标位移）。 */
function readDispatchWakeCarrier(root: string): DispatchWakeCarrier {
  let text = "";
  try {
    text = fs.readFileSync(dispatchWakeEventsFile(root), "utf8");
  } catch {
    return { events: [], totalLines: 0, tornTail: false };
  }
  if (text.length === 0) return { events: [], totalLines: 0, tornTail: false };
  const endsWithNewline = text.endsWith("\n");
  const parts = text.split("\n");
  if (endsWithNewline) parts.pop(); // 结尾换行右侧的空段
  else parts.pop(); // torn 尾行
  const events: DispatchWakeEvent[] = [];
  const seen = new Set<string>();
  parts.forEach((raw, idx) => {
    let j: any;
    try {
      j = JSON.parse(raw);
    } catch {
      return;
    }
    if (!j || typeof j !== "object" || !isDispatchWakeClass(j.class)) return;
    if (typeof j.eventId !== "string" || j.eventId.length === 0) return;
    if (seen.has(j.eventId)) return; // 重复事件幂等
    seen.add(j.eventId);
    events.push({
      eventId: j.eventId,
      seq: typeof j.seq === "number" && Number.isFinite(j.seq) ? j.seq : 0,
      ts: typeof j.ts === "string" ? j.ts : "",
      class: j.class,
      task: typeof j.task === "string" ? j.task : null,
      detail: typeof j.detail === "string" ? j.detail : "",
      line: idx + 1,
    });
  });
  const tornTail = !endsWithNewline;
  return { events, totalLines: parts.length + (endsWithNewline ? 0 : 1), tornTail };
}

/** 读 carrier 全部事件（按 carrier 顺序；重复 eventId 只保留第一次）。 */
export function readDispatchWakeEvents(root: string): DispatchWakeEvent[] {
  return readDispatchWakeCarrier(root).events;
}

/** 追加一批事件，返回实际写入的事件（含分配的 seq / eventId）。空批次 = 零写入。 */
export function appendDispatchWakeEvents(
  root: string,
  inputs: readonly DispatchWakeInput[],
  opts: { nowMs?: number; ts?: string } = {},
): DispatchWakeEvent[] {
  if (inputs.length === 0) return [];
  const carrier = readDispatchWakeCarrier(root);
  let seq = carrier.events.reduce((m, e) => Math.max(m, e.seq), 0);
  const ts = opts.ts ?? new Date(opts.nowMs ?? Date.now()).toISOString();
  const written: DispatchWakeEvent[] = [];
  const lines: string[] = [];
  for (const input of inputs) {
    seq += 1;
    const event = {
      eventId: `${process.pid}-${seq}`,
      seq,
      ts,
      class: input.class,
      task: input.task ?? null,
      detail: input.detail ?? "",
    };
    written.push({ ...event, line: carrier.totalLines + written.length + 1 });
    lines.push(JSON.stringify(event));
  }
  const file = dispatchWakeEventsFile(root);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // 单次 appendFileSync（O_APPEND 单写）⇒ 读者最多看到 torn 尾行（上面的读法会丢弃它），⛔ 不会读到
  // 半批交错的行。⚠️ carrier 末尾若有别的 writer 留下的未完成片段，必须先补一个换行把它结束掉，
  // 否则新事件会接在片段尾部（整行不可解析 ⇒ 静默丢事件）。
  fs.appendFileSync(file, (carrier.tornTail ? "\n" : "") + lines.join("\n") + "\n", "utf8");
  return written;
}

export interface DispatchWakeCursor {
  consumed: number;
  lastEventId: string | null;
  ts: string | null;
}

/** 读消费游标；缺文件/读不懂 ⇒ `consumed:0`（= 从头 replay，保守：宁可多醒一次也不漏事件）。 */
export function readDispatchWakeCursor(root: string): DispatchWakeCursor {
  try {
    const j = JSON.parse(fs.readFileSync(dispatchWakeCursorFile(root), "utf8"));
    const consumed = Number(j?.consumed);
    return {
      consumed: Number.isFinite(consumed) && consumed >= 0 ? Math.floor(consumed) : 0,
      lastEventId: typeof j?.lastEventId === "string" ? j.lastEventId : null,
      ts: typeof j?.ts === "string" ? j.ts : null,
    };
  } catch {
    return { consumed: 0, lastEventId: null, ts: null };
  }
}

export function writeDispatchWakeCursor(root: string, cursor: { consumed: number; lastEventId?: string | null; nowMs?: number }): void {
  const payload: DispatchWakeCursor = {
    consumed: Math.max(0, Math.floor(cursor.consumed)),
    lastEventId: cursor.lastEventId ?? null,
    ts: new Date(cursor.nowMs ?? Date.now()).toISOString(),
  };
  try {
    fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
    writeJsonAtomic(dispatchWakeCursorFile(root), payload);
  } catch {
    /* 游标写失败 ⇒ 下次从头 replay（多醒一次，不漏）——⛔ 不让日志写失败炸循环 */
  }
}

/** 重启 replay：只返回游标之后的事件（行号口径），按 carrier 顺序。 */
export function replayDispatchWakeEvents(root: string, cursor: DispatchWakeCursor = readDispatchWakeCursor(root)): DispatchWakeEvent[] {
  return readDispatchWakeEvents(root).filter((e) => e.line > cursor.consumed);
}

export interface DispatchWakeQueueOptions {
  /** 静默窗（ms）。 */
  coalesceMs?: number;
  /** 最大延迟（ms）：持续 burst 也必须醒。 */
  maxDelayMs?: number;
}

export interface DispatchWakeIngestResult {
  accepted: DispatchWakeEvent[];
  duplicates: DispatchWakeEvent[];
}

export interface DispatchWakeDrain {
  events: DispatchWakeEvent[];
  classes: Record<DispatchWakeClass, number>;
  tasks: string[];
  duplicates: number;
}

/**
 * 去抖队列：把 burst 合并成一次唤醒，同时按 eventId 幂等。
 *   语义：`isDue` 为真 ⇔ 有待消费事件 ∧（距最后一次 ingest ≥ coalesceMs ∨ 距第一个 pending ≥ maxDelayMs）。
 *   ⛔ 重复事件不延长静默窗（否则一个反复追加的相同事件能无限推迟唤醒）：duplicate 只计数、不更新
 *   `lastIngestAt`。
 */
export class DispatchWakeQueue {
  readonly coalesceMs: number;
  readonly maxDelayMs: number;
  #pending = new Map<string, DispatchWakeEvent>();
  #acceptedTotal = 0;
  #duplicateTotal = 0;
  #firstPendingAt: number | null = null;
  #lastIngestAt = 0;

  constructor(opts: DispatchWakeQueueOptions = {}) {
    this.coalesceMs = Math.max(0, Math.floor(opts.coalesceMs ?? WAKE_EVENT_COALESCE_MS_DEFAULT));
    this.maxDelayMs = Math.max(this.coalesceMs, Math.floor(opts.maxDelayMs ?? WAKE_EVENT_MAX_DELAY_MS_DEFAULT));
  }

  ingest(events: readonly DispatchWakeEvent[], nowMs: number = Date.now()): DispatchWakeIngestResult {
    const accepted: DispatchWakeEvent[] = [];
    const duplicates: DispatchWakeEvent[] = [];
    for (const e of events) {
      if (this.#pending.has(e.eventId)) { duplicates.push(e); continue; }
      this.#pending.set(e.eventId, e);
      accepted.push(e);
    }
    this.#acceptedTotal += accepted.length;
    this.#duplicateTotal += duplicates.length;
    if (accepted.length > 0) {
      if (this.#firstPendingAt === null) this.#firstPendingAt = nowMs;
      this.#lastIngestAt = nowMs;
    }
    return { accepted, duplicates };
  }

  get size(): number {
    return this.#pending.size;
  }

  get acceptedTotal(): number {
    return this.#acceptedTotal;
  }

  get duplicateTotal(): number {
    return this.#duplicateTotal;
  }

  /** 最早可以唤醒的时刻（ms epoch）；无 pending ⇒ null。 */
  nextDueAt(nowMs: number = Date.now()): number | null {
    if (this.#pending.size === 0 || this.#firstPendingAt === null) return null;
    const quietAt = this.#lastIngestAt + this.coalesceMs;
    const capAt = this.#firstPendingAt + this.maxDelayMs;
    return Math.min(Math.max(quietAt, nowMs), capAt);
  }

  isDue(nowMs: number = Date.now()): boolean {
    if (this.#pending.size === 0 || this.#firstPendingAt === null) return false;
    return nowMs - this.#lastIngestAt >= this.coalesceMs || nowMs - this.#firstPendingAt >= this.maxDelayMs;
  }

  /** 取走全部 pending（⛔ 不消费 duplicate——它们从未进入 pending）。 */
  drain(): DispatchWakeDrain {
    const events = [...this.#pending.values()].sort((a, b) => a.line - b.line);
    const classes = Object.fromEntries(DISPATCH_WAKE_CLASSES.map((c) => [c, 0])) as Record<DispatchWakeClass, number>;
    const tasks: string[] = [];
    for (const e of events) {
      classes[e.class] += 1;
      if (e.task && !tasks.includes(e.task)) tasks.push(e.task);
    }
    const drain: DispatchWakeDrain = { events, classes, tasks, duplicates: this.#duplicateTotal };
    this.#pending.clear();
    this.#firstPendingAt = null;
    this.#lastIngestAt = 0;
    return drain;
  }
}

/** observer 的一趟读数（三态：watching / unavailable / 未 start 由调用方以 null 表示）。 */
export interface DispatchWakeObserverReading {
  state: "watching" | "unavailable";
  reason: string | null;
  watchedDir: string;
}

export interface DispatchWakeObserverOptions {
  /** 生产者把新事件交给调用方（调用方负责 appendDispatchWakeEvents + queue.ingest + 唤醒）。 */
  onEmit: (inputs: DispatchWakeInput[]) => void;
  /** fs.watch 边沿的去抖（ms，缺省 30）：一次写盘常产生多个 inotify 记录，合并成一次扫描。 */
  debounceMs?: number;
}

/**
 * store 侧事件生产者：watch `<root>/tasks/`（inotify），把**真实状态迁移**翻译成事件。
 *   - 任何 status 迁移 ⇒ `task-status`；
 *   - 迁移到 `done` ⇒ 对每个 `depends_on` 含它的任务各发一条 `dep-complete`（只有真的有 dependent
 *     才发——「没有依赖者」与「依赖者没醒」必须可分）。
 * 启动时静默 seed（现存状态不产生事件：重启不是状态变化）。`refresh()` 是纯扫描+diff，测试可直接调。
 */
export class DispatchWakeObserver {
  #root: string;
  #onEmit: (inputs: DispatchWakeInput[]) => void;
  #debounceMs: number;
  #watcher: fs.FSWatcher | null = null;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #reading: DispatchWakeObserverReading;
  #status = new Map<string, string>();
  #deps = new Map<string, string[]>();
  #seeded = false;

  constructor(root: string, opts: DispatchWakeObserverOptions) {
    this.#root = root;
    this.#onEmit = opts.onEmit;
    this.#debounceMs = Math.max(0, Math.floor(opts.debounceMs ?? 30));
    this.#reading = { state: "unavailable", reason: "not-started", watchedDir: path.join(root, "tasks") };
  }

  reading(): DispatchWakeObserverReading {
    return this.#reading;
  }

  start(): DispatchWakeObserverReading {
    const dir = path.join(this.#root, "tasks");
    this.refresh(); // 静默 seed
    this.#seeded = true;
    try {
      this.#watcher = fs.watch(dir, { persistent: false }, () => this.#schedule());
      this.#watcher.on("error", (err) => {
        this.#reading = { state: "unavailable", reason: `watch-error: ${(err as Error)?.message ?? String(err)}`, watchedDir: dir };
      });
      this.#reading = { state: "watching", reason: null, watchedDir: dir };
    } catch (err) {
      this.#reading = { state: "unavailable", reason: `watch-start-failed: ${(err as Error)?.message ?? String(err)}`, watchedDir: dir };
    }
    return this.#reading;
  }

  stop(): void {
    if (this.#timer !== null) { clearTimeout(this.#timer); this.#timer = null; }
    if (this.#watcher) { try { this.#watcher.close(); } catch { /* already closed */ } this.#watcher = null; }
  }

  #schedule(): void {
    if (this.#timer !== null) return; // 已有一次在排队 ⇒ 合并
    this.#timer = setTimeout(() => {
      this.#timer = null;
      const events = this.refresh();
      if (events.length > 0) {
        try { this.#onEmit(events); } catch { /* 生产者侧失败不炸 watcher */ }
      }
    }, this.#debounceMs);
  }

  /** 扫描 tasks/*.md 并与上次快照 diff，返回事件（不 emit）。不 seed 时把当前状态当基线（零事件）。 */
  refresh(): DispatchWakeInput[] {
    let entries: string[];
    try {
      entries = fs.readdirSync(path.join(this.#root, "tasks")).filter((f) => f.endsWith(".md"));
    } catch {
      return []; // tasks/ 不存在/不可读 ⇒ 无事件（watch 的 state 已如实记录，⛔ 不伪造成「无迁移」）
    }
    const nextStatus = new Map<string, string>();
    const nextDeps = new Map<string, string[]>();
    for (const file of entries) {
      const taskId = file.slice(0, -3);
      const fm = readFrontmatter(path.join(this.#root, "tasks", file));
      if (!fm) continue;
      const status = typeof fm.status === "string" ? fm.status : null;
      if (!status) continue;
      nextStatus.set(taskId, status);
      const rawDeps = fm.depends_on;
      const deps = Array.isArray(rawDeps) ? rawDeps.map(String) : typeof rawDeps === "string" && rawDeps.length > 0 ? [rawDeps] : [];
      nextDeps.set(taskId, deps);
    }
    const events: DispatchWakeInput[] = [];
    if (!this.#seeded) {
      this.#status = nextStatus;
      this.#deps = nextDeps;
      this.#seeded = true; // 首次扫描 = 基线（⛔ 重复调用不得永远静默）
      return events;
    }
    for (const [taskId, status] of nextStatus) {
      const before = this.#status.get(taskId);
      if (before === status) continue;
      events.push({ class: "task-status", task: taskId, detail: `${before ?? "absent"}->${status}` });
      if (status === "done") {
        for (const [other, deps] of nextDeps) {
          if (other !== taskId && deps.includes(taskId)) {
            events.push({ class: "dep-complete", task: other, detail: `depends_on ${taskId} is done` });
          }
        }
      }
    }
    this.#status = nextStatus;
    this.#deps = nextDeps;
    return events;
  }
}

// ── Layer 0 · registry 表（数据，由 promotion-driver-launch.sh 港进）───────────────────────────────
// 每个 kind 的差异全部由这张【数据表】承载（⛔ 非两份代码分支，AC139-2）。新增一个 kind = 这里加一行 +
// 写该 kind 的 .ts（继承 Layer 0 + 1a 或 1b），⛔ 不需要重写 respawn 循环/心跳/判停。

// ── Layer 0 · registry 表（数据，由 promotion-driver-launch.sh 港进）───────────────────────────────
// 表本体已迁出到 driver-kinds.ts：两个读簇（载体观测 / 版本读数）要成为叶子模块，就必须能静态
// import 这张表。本文件 import + 原样再导出，公开面与调用点都不变。
// ⚠️ 构建侧联动：packages/quay/scripts/build-plugin-dist.mjs 的 scanPluginSelfReferences() 从本表的
// `driver: "<name>.ts"` 字段派生 dist 入口集 —— 该扫描已同轮改为扫全部 plugin/scripts/*.ts。
import { DRIVER_KINDS, KNOWN_KINDS, type DriverKind, type KindSpec } from "./driver-kinds.ts";
export { DRIVER_KINDS, KNOWN_KINDS };
export type { DriverKind, KindSpec };

// ── Layer 0 · 工具（ts / pid / 落盘） ─────────────────────────────────────────────────────────────

/** 与 .sh `date -u +"%Y-%m-%dT%H:%M:%SZ"` 同形（秒级 UTC，⛔ 无毫秒——supervisor log 与 carrier 记录
 *  的 ts 都经此，status 的 last_record_ts 比较也依赖 ISO 可字典序）。 */
export function ts(): string {
  return new Date().toISOString().slice(0, 19) + "Z";
}

// `pidAlive`（`kill -0` 等价：pid 存活判定，读不懂 / 非正整数 ⇒ false）**不再在本文件定义** ——
// 它是 Core `server-state.ts` 的单一真相源，在下面的「Layer 0 · Core 库符号的单一导入面」处导入并
// 再导出。旧实现在这里留过一份**副本**，其裸 `catch { return false }` 把 EPERM 读成 DEAD，而另外三份
// 读成 ALIVE ⇒ 同一个探针在 driver 路径上把「活着但不属于我们」的 pid 报成死的
// （`.quay/routine-findings.jsonl` finding `pidalive-eperm-opposite`，routine `semantic-dedup-scan`，
// runId `semantic-dedup-scan-1789889905875`）。副本已删，语义差随之消失，⛔ 不是改了判据再留一份。

// ── Layer 0 · pid 文件原语（迁出到 driver-pid-files.ts；本文件 import + 再导出）────────────────
import { readPidFile, writePidFile } from "./driver-pid-files.ts";
export { readPidFile, writePidFile };

/** 追加一行到日志（mkdir -p + append）。 */
export function appendLog(file: string, line: string): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.appendFileSync(file, line + "\n", "utf8");
  } catch {
    /* 日志写失败不致命（运行时日志） */
  }
}

/** 异步 sleep（⛔ 不用 Atomics.wait 阻塞事件循环；start/stop 的等待窗口用它）。
 *  单一实现 = `gate-script-base.sleep`（semantic-dedup-scan finding `sleep-duplicates-existing-export`,
 *  runId `semantic-dedup-scan-1794036444725`, 2026-11-07：本文件曾持有与该导出逐字相同的第四份拷贝）。
 *  此处 re-export 保持本 kernel 的公开面与既有调用点不变。 */
export { sleep };

/** 本 kernel 文件的绝对路径（supervisor 自重启的 cmdline 载体：`node … driver-runtime.ts __supervise`）。
 *
 *  `readlink -f`（realpath）后返回（gap-config-provider-path-frozen-to-versioned-cache-dir）：一个项目
 *  可能通过 `<ws>/.quay/plugin` 这条**项目内符号链接**引用插件（config 的 provider path 正是它），此时
 *  任何把**符号链接路径**当作 exec 实参的启动都会让 `/proc/<pid>/cmdline` 只留下链接路径 —— 而
 *  `versionOfKernelScript` 要从那条路径的**版本目录**读出已加载版本（硬规则 4b：cmdline 是外部可核的
 *  直接量，不能让它变成一条无版本信息的代理量）。realpath 失败（路径消失等）⇒ 原样返回，⛔ 不抛。
 *  Node 默认已对主模块做 realpath，所以这是一条廉价的不变式（`--preserve-symlinks-main` 之类会推翻它）。 */
export function kernelSelfPath(): string {
  const p = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

// ── Layer 0 · kernel 资源目录（迁出到 driver-kernel-paths.ts；本文件 import + 再导出）─────────────
// ⛔ `kernelSelfPath()` 仍住本文件 —— 它回答的是【入口文件自身】的路径（`__supervise` 自重启的
// cmdline 载体），必须随入口走；搬走的两个回答的是【kernel 脚本目录住哪】。
import { resolveKernelScriptsDir, resolveKernelPluginRoot } from "./driver-kernel-paths.ts";
export { resolveKernelScriptsDir, resolveKernelPluginRoot };

/** 本 kernel 是否跑在【源检出】里 —— Core 源码就在本 plugin root 旁边
 *  （`<repo>/plugin/scripts/*.ts` + `<repo>/packages/quay/src/**`）。只有那里 raw `.ts` 才是真相源
 *  （编辑即生效 + `sourceFilesMaxMtimeMs` 的源码自刷新）。
 *
 *  ⛔ 出厂安装一律以自包含 dist bundle 为可运行形态：npm-pack（raw .ts 直接不存在）、plugin
 *  MARKETPLACE cache（`publish-dist-branch.sh` rsync 整个 plugin/，raw 与 dist 并存、且没有
 *  node_modules 可解析 raw 的裸 npm import）、第三方 vendored 副本、`package.sh` 的 staged 快照。
 *  实测 2026-09-14（gap-dist-plugin-missing-node-modules-task-schema-yaml）：在真实的
 *  `~/.claude/plugins/cache/quay/quay/0.6.2` 上，raw kernel 的 23 文件 import 闭包需要 `yaml` /
 *  `@modelcontextprotocol/sdk/*` / `zod`，`quay driver start` 对**每一个 kind** 都崩在
 *  `ERR_MODULE_NOT_FOUND: Cannot find package 'yaml' imported from <cache>/scripts/task-schema.ts`，
 *  而同一目录的 `scripts/dist/driver-runtime.js` 跑同一个 verb 正常。出厂树是静态的（没有源码可
 *  推进），选 raw 零收益、代价是启动即崩 ⇒ 判据是「是不是源检出」，⛔ 不是「哪个形态存在」。
 *
 *  ⛔ 镜像 Core `packages/quay/src/plugin-root.ts::isPluginSourceCheckout`（同一判据，从本 kernel
 *  自身安装位置解析 —— kernel ⛔ 不能 import Core 模块）。两处必须同改。
 *
 *  ⛔ 本函数只做存在性探针，**不在这里第二次拼 `packages/quay/src`**：布局知识必须只存在于单一入口
 *  （kernel-sibling-resolution-check 的 DRIVER-SCOPE 规则——root 锚点拼法只允许出现在
 *  `resolveQuayCodeRoot` / `resolveQuaySrcModule` / `quaySrcModuleLegacyShape` 三个函数体内；
 *  实测 2026-09-14 本函数原先自己 `path.join(codeRoot, "packages", "quay", "src")` 时，
 *  `kernel-sibling-resolution-check` 报 `driver-root-anchor` ⇒ 整轮 suite `# fail 5`）。
 *  故取源树形的**目录**（`rel=""` ⇒ `path.join` 的末段空串被规范化掉，得 `<codeRoot>/packages/quay/src`
 *  本身，与原本的目录级判据逐字等价），⛔ 不要改成探某个具体文件（夹具只建目录、不建文件）。 */
export function isKernelSourceCheckout(): boolean {
  const codeRoot = resolveQuayCodeRoot();
  return !!codeRoot && fs.existsSync(quaySrcModuleLegacyShape(codeRoot, ""));
}

/** 解析本 kernel 的一个 sibling 脚本到可运行形态：原始 .ts（dev tree，用 --experimental-strip-types 跑）
 *  或 bundled dist/<name>.js（installed artifact，纯 ESM，不带 flag 跑）。两者都不在 ⇒ null（调用方
 *  fail-closed）。⛔ 不锚在 opts.root（AC-203）。
 *
 *  ⛔ raw 只在【源检出】里胜出（isKernelSourceCheckout）：出厂安装里 raw 与 dist 并存时 dist 优先
 *  —— 否则 supervisor 会 spawn 一个 import 不到 `yaml`/`zod`/`@modelcontextprotocol/sdk` 的裸 .ts，
 *  六个 driver kind 全部启动即崩（`runSupervisor` 的 `spec.driver` 正是经本函数解析）。dist 不存在
 *  ⇒ 退回 raw（保持既有行为，不把可解析的脚本变成 null）。 */
export function resolveKernelSibling(name: string): { path: string; stripTypes: boolean } | null {
  const dir = resolveKernelScriptsDir();
  const raw = path.join(dir, name);
  const isTs = name.endsWith(".ts");
  if (fs.existsSync(raw) && (!isTs || isKernelSourceCheckout())) return { path: raw, stripTypes: true };
  if (isTs) {
    const js = name.replace(/\.ts$/, ".js");
    const bundledDir = path.basename(dir) === "dist" ? dir : path.join(dir, "dist");
    const bundled = path.join(bundledDir, js);
    if (fs.existsSync(bundled)) return { path: bundled, stripTypes: false };
  }
  return fs.existsSync(raw) ? { path: raw, stripTypes: isTs } : null;
}

/** 解析本 kernel 的一个 shell sibling（.sh）到 `<pluginRoot>/scripts/<name>`。shipped 下 .sh 以
 *  loose 形态住在 `scripts/`（⛔ 不在 `scripts/dist/`），故 `resolveKernelSibling` 的 .ts→dist 回退
 *  覆盖不到；这是它的 .sh 半边（单一入口，⛔ 各 spawn 点不各自重写 basename==="dist" 上跳逻辑）。
 *  缺 ⇒ null（调用方 fail-closed）。 */
export function resolveKernelShellSibling(name: string): string | null {
  const script = path.join(resolveKernelPluginRoot(), "scripts", name);
  return fs.existsSync(script) ? script : null;
}

/** 解析一个 kernel sibling 脚本到【可直接 spawn 的完整 argv】（含解释器）。源树 ⇒
 *  `node --no-warnings --experimental-strip-types <dir>/<name>.ts`；installed 产物 ⇒
 *  `node --no-warnings <dist>/<name>.js`；`.sh` ⇒ `bash <pluginRoot>/scripts/<name>.sh`。
 *  找不到 ⇒ **null**（调用方 fail-closed 记 not-evaluated）。
 *
 *  ⛔ 返回 null 而不是回退到 `path.join(<workspaceRoot>, "plugin", "scripts", <name>)`：后者在 quay
 *  自己的开发检出里恰好正确（root 就是 repo 根），在第三方项目里指向一个不存在的文件——而
 *  spawn 不存在的文件只会得到 ENOENT/非零退出，被例程读成「跑过了、没数据」。
 *  硬规则 3b：读不到输入必须与「读到了、值是 X」不同形；硬规则 4：在开发检出里跑的测试结构上
 *  无法暴露这条差异（2026-09-13 gap-drivers-resolve-quay-scripts-under-project-root-not-plugin-root
 *  在真实第三方项目上的实测）。 */
export function kernelSiblingArgv(name: string, extra: readonly string[] = []): string[] | null {
  if (name.endsWith(".sh")) {
    const sh = resolveKernelShellSibling(name);
    return sh ? ["bash", sh, ...extra] : null;
  }
  const sib = resolveKernelSibling(name);
  if (!sib) return null;
  return sib.stripTypes
    ? ["node", "--no-warnings", "--experimental-strip-types", sib.path, ...extra]
    : ["node", "--no-warnings", sib.path, ...extra];
}

// ── Layer 0 · quay 自身代码根（resolveQuayCodeRoot，Plan 2 的单一解析入口）────────────────────────
// gap-drivers-resolve-quay-scripts-under-project-root-not-plugin-root：driver 运行时此前把
// 「工作区 root」与「quay 代码所在地」当成同一个目录，按 `<workspaceRoot>/packages|plugin/…` 拼
// quay 自己的模块路径。在 quay 自己的检出里两者恰好重合（root 就是 repo 根）⇒ 全部自测绿；
// upgrade-channel/vendor 安装下两者分离 ⇒ goal-store 调用报 `Cannot find module
// '<project>/packages/quay/src/goal-store.ts'`、outer 的 5 条 fact 因 unreadable/unparseable 取不到值，
// 而进程 alive=1、载体持续在写（静默失效）。⇒ 解析基准改为【本 kernel 自身的安装位置】，与
// workspaceRoot 彻底分离；⛔ 各处不再各拼一次（本函数 + resolveQuaySrcModule 是唯一入口）。

/** quay 自身代码（`packages/quay/src/**` 或 shipped 打平的 `<pkg>/src/**`）所在的根，从【本 kernel
 *  自身的安装位置】反推（⛔ 不用 opts.root —— AC-203：quay-init 后的第三方项目没有 packages/）。
 *
 *  两种出厂布局（按存在性判定，⛔ 非按包名/VERSION 判定）：
 *    源树     `<repo>/plugin/scripts/*.ts`   + `<repo>/packages/quay/src/**`  ⇒ 返回 `<repo>`
 *    shipped  `<pkg>/plugin/scripts|dist/*.js` + `<pkg>/src/**`                ⇒ 返回 `<pkg>`
 *  两者都不在 ⇒ null（调用方 fail-closed 并报出可诊断的原因，⛔ **不回退 workspace root**——
 *  那正是本缺陷的形态）。 */
export function resolveQuayCodeRoot(): string | null {
  const parent = path.dirname(resolveKernelPluginRoot());
  if (fs.existsSync(path.join(parent, "packages", "quay", "src"))) return parent;
  if (fs.existsSync(path.join(parent, "src"))) return parent;
  return null;
}

/** 解析不出时返回的【源树形】路径（该路径不存在）—— 单一入口的「miss 半边」，让调用方保留原有契约：
 *  「本函数给出 argv，跑不动由调用方按『读不懂』记 not-evaluated / unreadable」（硬规则 3b）。
 *  ⛔ 解析层不抛：把 miss 升级成异常会改掉**调用方的语义**（读不懂 → 崩溃），而不是修了路径解析
 *  （goal-driver 分片的 `scriptRoot 不存在 ⇒ unreadable` 负控制正是钉这条契约）。 */
export function quaySrcModuleLegacyShape(codeRoot: string, rel: string): string {
  return path.join(codeRoot, "packages", "quay", "src", rel);
}

/** quay 自身【随包出厂】的配置文件绝对路径（`scripts/drivers.yml` / `.claude-plugin/plugin.json`…），
 *  基准 = 本 kernel 的 plugin root（⛔ 非 `<workspaceRoot>/plugin/…`）。
 *
 *  drivers.yml 是 quay 自己的声明式配置（并发 cap / 轮间隔 / goal 段），随 plugin 出厂；第三方项目
 *  的 root 下没有 `plugin/` ⇒ 按 workspace root 读会**静默读不到**并回退到缺省值——配置失效而没有任何
 *  读数报出来（硬规则 3b 的「读不懂 ⇒ 伪装成合格」形态）。2026-09-13 第三方项目实测：四个 driver
 *  在 `/home/yale/work/quay-fleet` 上跑，全部 drivers.yml 读取都落到缺省分支。 */
export function kernelConfigPath(rel: string): string {
  return path.join(resolveKernelPluginRoot(), rel);
}

/** 在 quay 代码根下解析一个 `packages/quay/src/<rel>` 模块到实际路径（布局感知，单一入口）。
 *  源树 ⇒ `<codeRoot>/packages/quay/src/<rel>`；shipped 打平 ⇒ `<codeRoot>/src/<rel>`。
 *  两形皆无 ⇒ null（调用方 fail-closed）。`codeRoot` 缺省取 `resolveQuayCodeRoot()`。 */
export function resolveQuaySrcModule(rel: string, codeRoot: string | null = resolveQuayCodeRoot()): string | null {
  if (!codeRoot) return null;
  const srcTree = path.join(codeRoot, "packages", "quay", "src", rel);
  if (fs.existsSync(srcTree)) return srcTree;
  const shipped = path.join(codeRoot, "src", rel);
  if (fs.existsSync(shipped)) return shipped;
  return null;
}

// ── Layer 0 · Core 库符号的单一导入面（gap-ac262-…）──────────────────────────────────────────────
//
// 为什么在这里：drivers 需要 Core 的**库**符号（不是把它当 CLI spawn——那是另一个缺陷）。这类静态
// import 是正当的代码依赖：`build-plugin-dist.mjs` 的 coreSrcAliasPlugin 会把它内联进 `dist/*.js`，
// 出厂 bundle 因此自包含（⛔ 不能用运行期拼路径的 dynamic import 替代——那会让 shipped 形态落到
// node_modules 里的 `.ts`，Node ≥23.7 拒绝 strip-types；见 core-src-import.ts 头注释）。
//
// 但**「哪棵树里有 Core」这条布局知识只能出现在一处**（DRIVER-SCOPE 规则；本文件正是那个单一入口）。
// 于是这两个消费方（goal-driver / meta-driver）不再各自写出 `<repo>/packages/quay/src/…` 字面量，
// 而是从本模块取符号：布局知识留在 Layer 0，driver 只表达「我需要这个符号」。
// ⊢ AC-262 判据按源文本扫这两个文件（剥掉 `//` 行注释后不得出现 Core 源码树字面量），故符号本身
//   必须在这里落地一次；⛔ 不是把字面量藏起来——是把「谁知道布局」收敛到它该在的地方。
// `GOAL_ACCEPTANCE_ACTIVE_ENV`（判据重入闸的**变量名**）在这里落地一次的理由与上面完全相同：
// goal-driver 的「立案前直接量复核」要**参与**那道闸（跑判据前置位、已在跑则拒绝），而它必须读
// 同一个名字。⛔ 在 driver 侧重写一份 `"QUAY_GOAL_ACCEPTANCE_ACTIVE"` 字面量就是第二个定义——
// store 侧改名后 driver 会**静默停止守闸**（硬规则 5b 的形态），故走单一导入面。
export { inAchievedReverifyScope, readsFrozenPopulation, stripEvidenceTimestamp, GOAL_ACCEPTANCE_ACTIVE_ENV } from "../../packages/quay/src/core/goal-store.ts";
export { createMetaStore } from "../../packages/quay/src/meta-store.ts";
// The CRITERION CAPABILITY judge (Core `criterion-capability.ts`, the single definition of "is this
// criterion a READING or an ACTION"). goal-driver must NAME the cause and enumerate the missing
// carriers of an activation the store refused (gap-meta-writegoalstatus) — and the store's own
// refusal reaches the driver as a 200-char-TRUNCATED stderr string, which is exactly why the reading
// cannot be parsed out of it. ⛔ The judge is NOT re-implemented here nor in goal-driver: a second
// copy would drift from the gate that actually refused (hard rule 5b). Surfaced through this module
// for the same AC-262 reason as the re-exports above — the driver expresses "I need this symbol",
// never a Core source-tree literal.
export { judgeCriterionCapability, readCapabilityDeclaration } from "../../packages/quay/src/core/criterion-capability.ts";
export type { CapabilityJudgment, CapabilityReason, CapabilityDeclaration } from "../../packages/quay/src/core/criterion-capability.ts";
// gap-goal-request-queue (GOAL-914 / AC-936): the REQUEST QUEUE. The submit face is the Core CLI
// (`quay goal request`, packages/quay/src/cli/goal.ts); the CONSUME face is goal-driver's per-round
// `runGoalRequestPass`, which must read the SAME carrier with the SAME derivation / dedupe rules —
// ⛔ a second reader in the driver would be the drift class hard rule 5b names (a requestId derived
// two ways stops matching, and the idempotency the whole queue rests on silently disappears).
// Surfaced through this module for the AC-262 reason stated above: the driver says "I need this
// symbol", never a Core source-tree literal.
export {
  GOAL_REQUEST_BASENAME,
  GOAL_REQUEST_REL,
  goalRequestLedgerPath,
  readGoalRequestLedger,
  appendJsonlRow,
  openGoalRequests,
  settledRequestIds,
  terminalStateOfVerdict,
  settleGoalRequests,
} from "../../packages/quay/src/core/goal-request.ts";
export type {
  GoalRequestRow,
  GoalRequestState,
  GoalRequestTerminalState,
  GoalRequestSubmittedRow,
  GoalRequestTerminalRow,
  GoalRequestSettlement,
  GoalRequestSettleReading,
  GoalRequestLedgerRead,
} from "../../packages/quay/src/core/goal-request.ts";
// goal-branch (SPEC-goal-branch-2026-10-03 §5 B1, ruling ⑩): the goal-driver OWNS the criterion
// worktree's lifecycle (create / refresh / delete, ruling ㉒) while the criterion's cwd is chosen by
// the store. Both sides must name the SAME path, so the derivation lives in Core once
// (`goalCriterionWorktreeDir`, derived from the config-resolved worktree namespace) and this module
// is where the driver-side symbols are surfaced — ⛔ goal-driver never spells a Core source-tree
// literal itself (AC-262; same reason the two re-exports above exist).
export { goalCriterionWorktreeDir, realpathOrSelf } from "../../packages/quay/src/core/goal-store.ts";
// The OUTER wall-clock bound a driver must impose on a goal-store child, DERIVED from the child's own
// inner deadline (record `timeoutMs` > env > default) + the activation fidelity-judge bound + a grace —
// and the grace constant itself, surfaced so the driver never spells a second copy of the derivation
// (gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks: a
// hard-coded 120 s literal pre-empted every declared `timeoutMs` ≥ 120000 and orphaned the store lock).
// `readLockPid` is surfaced with it: the driver's kill-cleanup removes `goals/<id>.lock` ONLY when its
// recorded pid equals the child it killed (⛔ never a lock a live process now holds).
export { goalDriverChildTimeoutMs, GOAL_DRIVER_SPAWN_GRACE_MS, GOAL_STORE_SIGTERM_GRACE_MS } from "../../packages/quay/src/core/goal-store.ts";
export { readLockPid } from "../../packages/quay/src/core/frontmatter-store-base.ts";
// `ensureGoalBranch` is the ONE creation site for `goal/<id>` (Core `branch-model.ts`) — the store
// calls it on the transition that leaves a branch-mode goal active. goal-driver now also calls it
// idempotently to BACK-FILL a missing branch on an already-active branch-mode goal
// (gap-goal-branch-active-branch-mode-goal-without-branch-never-self-heals), so the symbol is
// surfaced here for the same AC-262 reason as the two lines above: the driver expresses "I need this
// symbol", ⛔ never the Core layout literal.
export { goalBranchName, goalBranchRefExists, goalBranchTip, ensureGoalBranch } from "../../packages/quay/src/core/branch-model.ts";
export type { GoalBranchAction, GoalBranchReport } from "../../packages/quay/src/core/branch-model.ts";
// The ledger's `goal-merge-result` reading — the goal-side record of a LANDED `goal/<id>` merge. The
// back-fill predicate must tell "never created" from "merged and then deleted" (the latter must NOT
// be re-created), and this is the single definition of that fact (Core `goal-merge.ts`); ⛔ no second
// "was merged" predicate is written driver-side.
export { readGoalMergeResults } from "../../packages/quay/src/goal-merge.ts";
export type { GoalMergeResult } from "../../packages/quay/src/goal-merge.ts";
// goal-preview (SPEC-goal-branch-2026-10-03 §4.10, rulings ㉒㉓): the criterion worktree IS the
// preview instance, so goal-driver (which owns the worktree's lifecycle) must take its `.quay/`
// SNAPSHOT on create/refresh and STOP the preview serve before it deletes the worktree. Both live
// in Core (`goal-preview.ts`) and are surfaced here for exactly the reason above — the driver never
// spells a Core source-tree literal, and a third-party layout has no `packages/quay/src` to spell.
export {
  snapshotQuayDirInto,
  stopPreviewServe,
  previewWorktreeDir,
  ensureWorktreeNodeModules,
  type QuaySnapshotReading,
  type PreviewStopReading,
  type WorktreeNodeModulesReading,
} from "../../packages/quay/src/goal-preview.ts";
// GOAL-032：judge-stdout → 三态 verdict 的解析算法（Core kernel leaf）。goal-driver 的
// `parseSemanticSufficiencyVerdict` 与产品侧 `criterion-fidelity.ts::parseFidelityVerdict` 此前各有一份
// 逐字相同的解析循环，现收敛到 Core 的单一实现；driver 只是**取符号**，布局知识仍只在本节出现一次
// （AC-262 判据按源文本扫 goal-driver / meta-driver，剥掉 `//` 后不得出现 Core 源码树字面量——同上一节）。
export { parseBinaryVerdict } from "../../packages/quay/src/kernel/verdict-parse.ts";
// gap-goal-next-projection (AC-935)：goal 的「下一步归谁做什么」投影。**纯函数**（不读 fs/clock/git），
// 输入就是本轮已有的三份快照（records / gaps / taskFacts）⇒ 同一份输入恒得同一份输出，可无仓库单测。
// 它必须与 Core CLI `quay goal next` **共用同一份口径**（⛔ 两处各写一份投影就是硬规则 5b 的漂移），
// 故实现落在 Core（`core/goal-analysis.ts`），driver 只经本文件取符号（AC-262：driver 不写 Core 源码树
// 字面量）。`GapState` / `GoalGap` 也随之上收——它们此前定义在 goal-driver 里，而 CLI 侧要读同一套词表。
export {
  goalNextProjection,
  unchangedRoundsOf,
  streakKeyOf,
  GAP_STATES,
  BLOCKED_GAP_STATES,
  GOAL_NEXT_PRIORITY,
  GOAL_NEXT_OWNERS,
  GOAL_NEXT_ACTION_KINDS,
  GOAL_NEXT_UNCHANGED_ESCALATE_THRESHOLD,
} from "../../packages/quay/src/core/goal-analysis.ts";
export type {
  BlockedGapState,
  GapState,
  GoalBlocker,
  GoalBlockerTask,
  GoalGap,
  GoalNextActionKind,
  GoalNextHistoryRound,
  GoalNextOwner,
  GoalNextRank,
  GoalNextRow,
  GoalTaskFact,
} from "../../packages/quay/src/core/goal-analysis.ts";
// gap-goal-next-unchanged-rounds-escalation：轮载体的有界 tail 读 + `goal-next` 历史抽取。Core 的
// 单一实现（CLI 与 driver 共用同一个读法，⛔ 各写一份就是硬规则 5b 的漂移），driver 只取符号——
// AC-262：driver 不写 Core 源码树字面量。
export {
  readRoundLogTail,
  readGoalNextHistory,
  GOAL_ROUND_TAIL_BYTES,
  GOAL_NEXT_HISTORY_MAX_ROUNDS,
} from "../../packages/quay/src/core/goal-round-carrier.ts";
// gap-task-store-read-authority-develop-ref（人 2026-12-15 裁定 C=(a)）：**读面权威**——任务 status
// 从哪个载体读。store 读面（`task_get` / `task_list`）与 goal 缺口计算（`readTaskFacts` →
// `computeGoalGaps`）必须用**同一个读取器**（⛔ 两处各判一次「读盘还是读 ref」就是硬规则 5b 的漂移），
// 故实现落在 Core kernel 叶（只 import `node:*`，两层都能取），driver 经本文件取符号——与上一节同理：
// AC-262 判据按源文本扫 goal-driver，剥掉 `//` 后不得出现 Core 源码树字面量；第三方安装布局里本就
// 没有那棵树，字面量在那里解析不出任何东西。
export {
  readTaskFileAtRef,
  readTaskFilesAtRef,
  resolveReadAuthority,
  readDeclaredMergeTarget,
  MERGE_TARGET_CONFIG_KEYS,
} from "../../packages/quay/src/kernel/task-read-authority.ts";
export type {
  ReadAuthority,
  TaskRefReading,
  TaskRefReadingKind,
} from "../../packages/quay/src/kernel/task-read-authority.ts";

// `pidAlive`：**本文件曾是它的第四份副本**，且是唯一把 EPERM（exists-but-not-ours）读成 DEAD 的一份
// ⇒ `rmCarrierUnlessForeignLive`（存在的理由正是「别删掉一个外来的活进程在盘上唯一的记录」）与
// `stopLegacyPair`（存在的理由正是「停不掉不得报成停掉了」）在 EPERM 那一支上恰好被自己的探针反制。
// 现改为**从单一真相源取符号**：Core `server-state.ts` 定义一次，本文件导入并再导出（下游
// `server-partial-stop-verify.ts` 等经本文件取，布局知识仍只在本节出现一次）。
// (import + export, ⛔ 不是 `export … from` —— 本文件内部多处直接调用 `pidAlive`，需要一个本地绑定。)
import { pidAlive } from "../../packages/quay/src/core/server-state.ts";
export { pidAlive };

// 「宿主**实际加载**的版本 vs **已安装**版本」的读数：**从 Core 取符号**，本文件不再自带一份实现。
// WHY 落 Core 而不是留在这里（gap-serve-host-has-no-loaded-version-reading-driver-status-covers-
// anchor-only）：`quay server status` 也要读同一个量（serve 宿主的 loaded_version），而 Core 不得
// **静态** import `plugin/**`（import-graph-check 的 reverseEdges 棘轮），运行时 `import()` 内核又会把
// 整个内核闭包拖进一条 status 命令、且在 linked worktree 里会被 `plugin-root.ts` 约束 ① 重定位到
// **主检出**的内核（读数于是反映主检出的代码而不是被测代码）。
// ⇒ 唯一实现落在 `packages/quay/src/core/loaded-version.ts`，本文件导入并原样再导出（`plugin/` → `packages/`
// 是受认可的方向；⛔ 不是复制一份，硬规则 5b）。`versionOfKernelScript` 是它历来的导出名，保留为别名。
import {
  loadedVersionReadingForHost,
  loadedScriptFromCmdline,
  readVersionFile,
  readVersionOfDirectory,
  installedVersionFromRegistry,
  providerPathVersions,
  configProviderPathReading,
  compareVersions,
  versionOfLoadedScript,
  pickKernelScript,
  DRIVER_HOST_NOUN,
  type LoadedVersionState,
  type VersionRelation,
  type LoadedVersionReading,
  type InstalledRegistryReading,
} from "../../packages/quay/src/core/loaded-version.ts";
export {
  loadedScriptFromCmdline,
  readVersionFile,
  readVersionOfDirectory,
  installedVersionFromRegistry,
  providerPathVersions,
  configProviderPathReading,
  compareVersions,
  versionOfLoadedScript,
};
/** 历来的导出名（内核视角），⛔ 与 `versionOfLoadedScript` 是**同一个函数**（serve 的 vendor bundle
 *  也经它读版本）——保留只为不打断既有消费面。 */
export { versionOfLoadedScript as versionOfKernelScript };
export type { LoadedVersionState, VersionRelation, LoadedVersionReading, InstalledRegistryReading };

// 「把子进程包进 `systemd-run --user --scope` 包络」的**唯一一份**实现：单元名派生、可用性探测、
// MemoryMax 策略、argv 构造。**从 Core 取符号**，本文件不再自带一份（gap-serve-host-spawned-in-
// caller-session-cgroup-dies-when-cloudcli-restarts）。
// WHY 落 Core 而不是留在这里：serve 宿主的两个 spawn 点横跨边界（Core `cli/server.ts:spawnHost` +
// 本层 `start-drivers.ts:startServe`），而 Core **不得静态 import `plugin/**`**（import-graph-check 的
// reverseEdges 棘轮）⇒ 纯函数提到 `packages/quay/src/systemd-scope.ts`，两侧 import 同一份。本文件
// 把它历来导出的名字（`anchorLaunchArgv` / `anchorUnitName` / `anchorSystemdRunAvailable` / …）原样
// 再导出（`plugin/` → `packages/` 是受认可的方向；⛔ 不是复制一份，硬规则 5b）。
import {
  scopeUnitName,
  systemdScopeAvailable,
  parseMemoryMaxOverride,
  defaultScopeMemoryMax,
  resolveScopeEnvelope,
  scopeLaunchArgv,
  SCOPE_ENVELOPE_HOST_FRACTION,
  SERVE_UNIT_PREFIX,
  SCOPE_UNIT_SUFFIX,
  SERVICE_UNIT_SUFFIX,
  SYSTEMD_SYSTEMCTL_BIN,
  serviceEnvArgs,
  type ResolvedScopeEnvelope,
  type ScopeEnvelopeSource,
  type ScopeUnitType,
} from "../../packages/quay/src/systemd-scope.ts";

// ── Layer 0 · 稳定承载（resolveMainRoot，gap-resident-driver-stable-carrier-liveness AC1）──────────
// 常驻 supervisor 不得由生命周期短于它的对象（worktree）承载：若 --root 落在 git worktree 内，把 root
// 规范化到 primary worktree（主检出）。git 不可用 / 非 git 仓库 / 解析失败 ⇒ 原样返回 root。

/** 把 --root 规范化到主检出（order-independent：`git rev-parse --git-common-dir` 的父目录，经
 *  repo-root.ts `mainCheckoutRoot` 共享——⛔ 不用 `git worktree list --porcelain` 首个 worktree 行，
 *  该列表顺序不保证主检出在前）。 */
export function resolveMainRoot(root: string): string {
  const main = mainCheckoutRoot(root);
  if (main && fs.existsSync(main)) return main;
  return root;
}

// ── Layer 0 · 载体观测 / 载体流式读取 / 状态路径（迁出到 driver-carrier-readings.ts）──────────────
// 簇内只依赖 kind registry 表 + fs/path/StringDecoder ⇒ 整体搬成叶子模块；本文件 import + 再导出，
// 公开面不变。(finding gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines 第一簇)
import {
  carrierStats,
  statePaths,
  pidArgFile,
  driverArgvForKind,
  type CarrierFileStat,
  type CarrierStats,
} from "./driver-carrier-readings.ts";
export { carrierStats, statePaths, pidArgFile, driverArgvForKind };
export type { CarrierFileStat, CarrierStats };

// ── Layer 0 · 控制面宿主（SPEC-unified-quay-server §7 阶段 A1：控制面上收进 Layer 0）──────────────
// GOAL-017/AC-252：`serveControlPlane` 的实现早在 driver-shared.ts 一份（AC150-3），但**调用点**只有
// worker-driver 一处 ⇒ 另外五个 kind 结构上拿不到入站控制面。本函数把调用点上收成【仓库里唯一的一个】，
// 且挂在 Layer 0：六个 kind 全部经 runSupervisor（registry 表驱动）获得控制面 ⇒ 新增一个 kind 只要在
// DRIVER_KINDS 加一行，⛔ 不需要改任何 kind 文件（硬规则 9：结构保证，而不是「记得加一行」）。
//
// ⚠️ `rel` 恒为【该 kind 自己的】控制态文件（`DRIVER_KINDS[kind].controlFile`），⛔ 绝不回落
// serveControlPlane 的缺省 `rel`——缺省是 worker 的（driver-shared.ts:294），回落会让 halting kind X
// 写进 worker 的控制态文件，即「控制面看起来通了、实际停错了 kind」的恒假读数（硬规则 3b；meta-driver.ts
// 的同族注释：「控制态文件（与 quality 分开——⛔ 共用会让一个 kind 的 halt 误停另一个）」）。
export async function serveKindControlPlane(
  kind: DriverKind,
  root: string,
  opts: { host?: string; port?: number; env?: NodeJS.ProcessEnv; name?: string } = {},
): Promise<ControlPlaneHandle> {
  const spec = DRIVER_KINDS[kind];
  // 读不懂入参（未知 kind）⇒ 抛，⛔ 不返回一个与「合格」同形的句柄（硬规则 3b：不得让「无法评估」
  // 与「已评估且合格」共用一种输出）。
  if (!spec) throw new Error(`serveKindControlPlane: unknown driver kind "${kind}" (not in DRIVER_KINDS)`);
  const handle = await serveControlPlane({
    root,
    host: opts.host,
    // port 缺省 0 = 内核分配：六个 kind 各起一个控制面也不会互撞（⛔ 不写死端口——写死必然六 kind 互撞，
    // 且「恰好没撞」会依赖启动顺序这种宿主事实）。调用方经 handle.port 回读实际端口。
    port: opts.port ?? 0,
    env: opts.env,
    rel: path.posix.join(".quay", spec.controlFile),
    name: opts.name ?? `${spec.prefix}-control`,
  });
  return handle;
}

// ── Layer 0 · 事件循环层停机登记（SPEC §7 阶段 C：进程边界 → 事件循环边界）──────────────────────────
//
// WHY THIS EXISTS（GOAL-017/AC-255）：阶段 C 把六个 kind 的常驻循环收进【一个】anchor 进程后，
// `kill -TERM <pid>` 不再能只停一个 kind——那会停掉 anchor = 停掉全部六个。逐 kind 的停机必须变成
// **进程内的一个信号**，而不是 OS 信号。本登记表就是那个信号：驱动在进入常驻循环时
// `registerKindStop(kind, requestStop)`，anchor 用 `requestKindStop(kind)` 只停它请求的那一个。
//
// ⛔ 登记表是**进程内存态**（只有 anchor 与各 kind 同进程**且共享同一个模块实例**时才有效）。跨进程调用
// `requestKindStop` 返回 false —— 如实报出「办不到」，⛔ 不静默 no-op（硬规则 3b）。
//
// ⛔⛔ **shipped 产物上它恒失效**（gap-per-kind-stop-is-in-memory-and-never-crosses-dist-bundles，
// 实测 2026-10-14）：`driver-anchor.js` 与每个 `<kind>-driver.js` 是**各自独立的 esbuild bundle**，
// 各自内联一份本模块 ⇒ 各有一张 KIND_STOP 表，anchor 的 `requestKindStop` 查的是它自己那张**空表**、
// 恒 `false`。故实际的 per-kind 停机**不**由本表承载，而由 `kindStopProbe(root, kind)` 读盘上
// `.quay/anchor-kind-stops.json` 承载。本表保留的原因：dev 树（`.ts`，单模块实例）上它是**零延迟**
// 的快路径（`stopKindViaAnchor` 实测 3510ms 成功）；且 `registerKindStop` 附带的进程级
// SIGINT/SIGTERM 处理器仍是「整进程停机」的语义（那条路对所有 bundle 都成立，因为信号是进程级的）。

interface KindStopController {
  requested: boolean;
  signalers: Set<() => void>;
}
const KIND_STOP = new Map<DriverKind, KindStopController>();

export interface KindStopHandle {
  /** 本 kind 是否已被请求停机（常驻循环的条件用）。 */
  requested(): boolean;
  /** 请求本 kind 停机（登记表内部 + 单元测试用；生产路径用 requestKindStop）。 */
  stop(): void;
}

/** 登记一个 kind 的停机控制器（常驻循环进入时调用一次）。进程级 SIGINT/SIGTERM 仍然停该 kind
 *  （与旧 driver 进程 `process.on(SIGINT/SIGTERM)` 的语义一致——单进程直跑时它就是全部）。 */
export function registerKindStop(kind: DriverKind, onStop?: () => void): KindStopHandle {
  const ctl: KindStopController = { requested: false, signalers: new Set<() => void>() };
  if (onStop) ctl.signalers.add(onStop);
  KIND_STOP.set(kind, ctl);
  const stop = (): void => {
    if (ctl.requested) return;
    ctl.requested = true;
    for (const f of ctl.signalers) {
      try { f(); } catch { /* 停机回调抛错不阻碍其余 signaler */ }
    }
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  return { requested: () => ctl.requested, stop };
}

/** 请求【单个】kind 停机。返回 false = 本进程里没有该 kind 的常驻循环（⛔ 不是「停成功了」）。 */
export function requestKindStop(kind: DriverKind): boolean {
  const ctl = KIND_STOP.get(kind);
  if (!ctl) return false;
  ctl.requested = true;
  for (const f of ctl.signalers) {
    try { f(); } catch { /* 同上 */ }
  }
  return true;
}

/** 本进程是否已请求该 kind 停机（缺省 false = 没有该 kind 的循环）。 */
export function kindStopRequested(kind: DriverKind): boolean {
  return KIND_STOP.get(kind)?.requested ?? false;
}

// ── Layer 0 · anchor 载体路径 / pid 读侧（迁出到 driver-anchor-state.ts）──────────────────────────
// 路径常量、`anchorPaths`、`readAnchorPid` 与它们的 WHY 注释整体搬走；本文件 import + 原样再导出。
import {
  ANCHOR_PID_REL,
  ANCHOR_DESIRED_REL,
  ANCHOR_STATE_REL,
  ANCHOR_LOG_REL,
  ANCHOR_KIND_STOPS_REL,
  ANCHOR_EXIT_REL,
  anchorPaths,
  readAnchorPid,
} from "./driver-anchor-state.ts";
export {
  ANCHOR_PID_REL,
  ANCHOR_DESIRED_REL,
  ANCHOR_STATE_REL,
  ANCHOR_LOG_REL,
  ANCHOR_KIND_STOPS_REL,
  ANCHOR_EXIT_REL,
  anchorPaths,
  readAnchorPid,
};

// ── Layer 0 · anchor 退出记录（gap-anchor-exit-without-trace-result-success）─────────────────────
//
// 现场（2026-12-04，证据 `.quay/anchor-exit-2026-12-04.{json,evidence.txt}`）：anchor（pid 3462492）
// 在 10:43:47 消失，systemd 读 `Result=success`，而它自己的三条生命周期日志行一条都没写。⇒
// 「排空后正常退出」与「被杀死 / 走进一条没人记录的路」在**任何**盘上读数上同形（硬规则 3b：
// 词表里没有「未记录退出」这个取值）。
//
// ⛔ 不是「再加一行日志」：SIGKILL 的进程写不了日志，而**那正是必须保持可区分**的形态。本载体是
// 进程**能执行**退出路径时改写的一份记录（`state:"exited"` + 机器可读的 `exitKind`）；进程被 SIGKILL
// ⇒ 记录停在上一次 `state:"alive"`（记录点名的 pid 已死、`exitKind` 从未写过）⇒ 读方报
// `unrecorded-exit` —— **第三个取值**，⛔ 永不折进「干净退出」。
//
// 四态互斥，⛔ 不与「一切正常」同形（硬规则 3b）：
//   alive            记录在，且它点名的 pid 活着（进程在处理中；`exitKind` 必为 null）
//   exited           记录在，pid 已死，且 `exitKind` ∈ 四个具名退出路径
//   unrecorded-exit  记录在，pid 已死，而 `exitKind` 从未写过（SIGKILL / 走进未记录路径）
//   not-evaluated    记录缺失 / 读不成 / 解析不了 / `exitKind` 不在词表里（⛔ 不当作 exited）
//
// ⚠️ 「缺失」⛔ 不折进 `unrecorded-exit`：全新工作区（anchor 从未跑过）与「anchor 死了没留痕」是
// 两件事，前者报 `not-evaluated (missing)`——否则每个新项目一开局就有一条假死亡告警。
//
// `exitKind` 的取值是**主循环如何结束**，不是「有没有排空」：
//   graceful-stop   SIGTERM/SIGINT 请求的停机被履行（`reason="shutdown-grace-exceeded"` 表示宽限到点、
//                   循环仍在收尾——仍是操作员要求的停机，⛔ 不是无痕退出）
//   self-refresh    AC-184 自刷新：替换 anchor 已起，本进程交棒退出
//   drain-complete  主循环自己结束且零循环在跑（`--max-reconcile-passes` 的自停机路径；将来任何
//                   「自己排空后退出」的路径复用本取值）
//   error           崩溃 / 拒绝启动等异常退出（`reason` 具名）
export type AnchorExitKind = "graceful-stop" | "self-refresh" | "drain-complete" | "error";

const ANCHOR_EXIT_KINDS: readonly AnchorExitKind[] = ["graceful-stop", "self-refresh", "drain-complete", "error"];

/** 盘上退出记录的**写入形状**（`state:"alive"` 时后四个字段必为 null）。 */
export interface AnchorExitRecord {
  state: "alive" | "exited";
  /** 记录所属的 anchor 进程。 */
  pid: number;
  /** 该进程开始承载循环的时刻（ISO）。 */
  startedAt: string;
  exitKind: AnchorExitKind | null;
  reason: string | null;
  exitedAt: string | null;
  /** 退出时仍在跑的 loop 集合（alive 时 = 此刻在跑的那批）。 */
  kinds: DriverKind[];
}

/** 读方的**四态**判定（见上面头注释）。 */
export type AnchorExitReading =
  | { state: "alive"; pid: number; startedAt: string | null }
  | { state: "exited"; exitKind: AnchorExitKind; reason: string | null; pid: number; exitedAt: string | null }
  | { state: "unrecorded-exit"; pid: number; startedAt: string | null }
  | { state: "not-evaluated"; reason: "missing" | "unreadable" | "malformed" | "unknown-exit-kind" };

/** 读一份退出记录（显式路径；AC5 用它读 2026-12-04 的生产现场快照）。
 *
 *  `isAlive` 可注入（缺省 `pidAlive`，读 `/proc`）——⛔ 不是给测试「指定答案」的缝：判定本身仍是
 *  「记录点名的进程还在不在」，注入只让**历史 pid** 的读数可复现。 */
export function readAnchorExitRecordFile(
  file: string,
  isAlive: (pid: number) => boolean = pidAlive,
): AnchorExitReading {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    // ⛔ 只有 ENOENT 是「不存在」；其余是「读不成」（同 readAnchorStateDetailed 的三态纪律）。
    return { state: "not-evaluated", reason: (e as NodeJS.ErrnoException)?.code === "ENOENT" ? "missing" : "unreadable" };
  }
  let j: Partial<Record<keyof AnchorExitRecord, unknown>>;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return { state: "not-evaluated", reason: "malformed" };
    j = parsed as Partial<Record<keyof AnchorExitRecord, unknown>>;
  } catch {
    return { state: "not-evaluated", reason: "malformed" };
  }
  // 没有可用的 pid ⇒ 既判不了「活着」也判不了「已退出」⇒ 未评估（⛔ 不猜）。
  const pid = typeof j.pid === "number" && Number.isFinite(j.pid) && j.pid > 0 ? j.pid : null;
  if (pid === null) return { state: "not-evaluated", reason: "malformed" };
  const startedAt = typeof j.startedAt === "string" && j.startedAt.trim() !== "" ? j.startedAt : null;
  // `exitKind` 缺失/为 null = 从未写过（⇒ 无痕退出）；写了但不在词表里 = 读不懂（⇒ 未评估，⛔ 不猜）。
  if (j.exitKind !== undefined && j.exitKind !== null) {
    if (typeof j.exitKind !== "string" || !ANCHOR_EXIT_KINDS.includes(j.exitKind as AnchorExitKind)) {
      return { state: "not-evaluated", reason: "unknown-exit-kind" };
    }
  }
  const exitKind = (j.exitKind ?? null) as AnchorExitKind | null;
  // ⛔ 活性是**直接量**（`/proc`），不是记录里的 `state` 字段：`state` 是写者的声明，进程可以在写完
  // `exited` 之后、真正退出之前被读到；反过来 SIGKILL 之后 `state` 永远是 `alive`。
  if (isAlive(pid)) return { state: "alive", pid, startedAt };
  if (exitKind === null) return { state: "unrecorded-exit", pid, startedAt };
  return {
    state: "exited",
    exitKind,
    reason: typeof j.reason === "string" && j.reason.trim() !== "" ? j.reason : null,
    pid,
    exitedAt: typeof j.exitedAt === "string" && j.exitedAt.trim() !== "" ? j.exitedAt : null,
  };
}

/** 读**本工作区**的 anchor 退出记录（载体路径见上面的 `ANCHOR_EXIT_REL`）。 */
export function readAnchorExitRecord(
  root: string,
  isAlive: (pid: number) => boolean = pidAlive,
): AnchorExitReading {
  return readAnchorExitRecordFile(anchorPaths(root).exitFile, isAlive);
}

/** 写退出记录（原子替换）。⚠️ 写失败**返回值承重**：调用方若把失败当成功，读者会看到上一次
 *  `alive` 记录 + 死 pid ⇒ 报 `unrecorded-exit`——那是一个**诚实**的失败读数，⛔ 不是静默。 */
export function writeAnchorExitRecord(root: string, rec: AnchorExitRecord): boolean {
  try {
    writeJsonAtomic(anchorPaths(root).exitFile, rec);
    return true;
  } catch {
    return false;
  }
}

/** `.quay/anchor.json` 的**带原因**读法（硬规则 3b）。⛔ 「文件不存在」与「文件在但读不懂」不得共用
 *  输出：前者只是「还没有写过回读面」，后者是**别人写坏了**（非原子写的 torn read / 人为损坏）。
 *  `readAnchorState` 为兼容把两者都映射成 null（对它的消费者而言那条回退是**有意**的，见 `anchorHosts`），
 *  但夹具与诊断面拿得到具名原因 —— 否则一次**正在发生的**损坏会被读成「一切正常，只是还早」。 */
export type AnchorStateRead =
  | { ok: true; pid: number | null; kinds: DriverKind[] }
  | { ok: false; reason: "missing" | "unreadable" | "malformed" };

export function readAnchorStateDetailed(root: string): AnchorStateRead {
  let raw: string;
  try {
    raw = fs.readFileSync(anchorPaths(root).stateFile, "utf8");
  } catch (e) {
    // ⛔ 只有 ENOENT 是「不存在」；其余（EACCES / EMFILE / …）是**读不成**，各自具名。
    return { ok: false, reason: (e as NodeJS.ErrnoException)?.code === "ENOENT" ? "missing" : "unreadable" };
  }
  try {
    const j = JSON.parse(raw) as { pid?: unknown; kinds?: unknown };
    if (!Array.isArray(j.kinds)) return { ok: false, reason: "malformed" };
    return {
      ok: true,
      pid: typeof j.pid === "number" && Number.isFinite(j.pid) ? j.pid : null,
      kinds: j.kinds.filter((k): k is DriverKind => KNOWN_KINDS.includes(k as DriverKind)),
    };
  } catch {
    return { ok: false, reason: "malformed" };
  }
}

/** 读 anchor 的**结构化回读面** `.quay/anchor.json`（`{pid, startedAt, kinds, host}`）。⇒
 *  **anchor 每个 reconcile pass 重写一次**（⛔ 不是「启动时写一次的静态声明」），故 `kinds` 是
 *  「**此刻实际在跑循环的 kind 集合**」的权威读数——⛔ 与 `readDesired`（期望态）不同：声明了却没能
 *  起来循环的 kind 不在 `kinds` 里。
 *  读不到 / 不可解析 / 无 `kinds` 数组 ⇒ null（三态；⛔ 与「一个 kind 都没托管」不同形——那是 `[]`）。
 *  ⚠️ 「读不到」在这里**同时覆盖**「不存在」与「读不懂」——那是**给本函数的消费者**的回退语义
 *  （`anchorHosts` 用它，而那条回退对两者本来就该走同一支）。要分得开请用 `readAnchorStateDetailed`。 */
export function readAnchorState(root: string): { pid: number | null; kinds: DriverKind[] } | null {
  const r = readAnchorStateDetailed(root);
  return r.ok ? { pid: r.pid, kinds: r.kinds } : null;
}

// ── Layer 0 · 「本 anchor 是什么时候起来的」（task gap-osd-stream-without-result-recurs-…）──────────
//
// WHY THIS EXISTS：一个**例程**（第一个消费者是 open-semantic-discovery）要回答「我这通调用是不是
// 落在一次 anchor 交接的尾巴上」。这个问题只有 `.quay/anchor.json` 能答，而且只有它一个字段能答：
// `startedAt`。它在 `writeState()` 里由**在任 anchor 自己**发布，取值时刻在**接管等待之后**
// （`driver-anchor.ts` 的 `hostStartedAt` 在 `--takeover` 的 while 等待之后才取）⇒ 它就是「新 anchor
// 真正开始跑循环」的那一刻，⛔ 不是「这个进程被 exec 的时刻」。
//
// ⛔ 为什么读结构化回读面而不是 `anchor.log` 的文本行：`anchor.json` 是**原子替换**写的（tmp+rename），
// 而日志是**逐行追加**的文本；从日志里认「最后一次接管发生在几点」要么整文件扫、要么自带一份行格式的
// 第二副本（硬规则 5b：与写者的语法各存一份 ⇒ 必然漂移）。这里与 `readAnchorStateDetailed` 读**同一个
// 文件、同一套三态理由词表**，是本仓库里那条「一个载体只有一个读法」的纪律。
//
// ⛔ 三态，⛔ 不与「steady state」同形（硬规则 3b）：文件不存在（还没写过回读面）、读不成（EACCES/…）、
// 读得成但没有可解析的 `startedAt`（别人写坏了 / 陈旧格式）各自具名。**「读不到」必须能与「读完发现
// anchor 刚起来」区分**——否则一次读失败会被下游读成「与交接无关」，正是它要排除的那种静默。
//
// ⚠️ 本函数**只返回读数，不返回判定**：`age_ms` 与「离得多近才算近」的窗口是**两个**决定，窗口是
// 消费者的策略（第一个消费者的窗口见 `HANDOFF_ADJACENCY_WINDOW_MS`）。把窗口烤进这里会让下一个人
// 以为那是测得的值；`age_ms` 是**带符号**的（将来的时刻 ⇒ 负数），由消费者决定负数算不算「近」。
export type AnchorStartReading =
  | { evaluated: true; started_at_ms: number; pid: number | null }
  | { evaluated: false; reason: "missing" | "unreadable" | "malformed" | "no-started-at" };

export function readAnchorStart(root: string): AnchorStartReading {
  let raw: string;
  try {
    raw = fs.readFileSync(anchorPaths(root).stateFile, "utf8");
  } catch (e) {
    return { evaluated: false, reason: (e as NodeJS.ErrnoException)?.code === "ENOENT" ? "missing" : "unreadable" };
  }
  let j: { pid?: unknown; startedAt?: unknown };
  try {
    j = JSON.parse(raw) as { pid?: unknown; startedAt?: unknown };
  } catch {
    return { evaluated: false, reason: "malformed" };
  }
  // ⛔ `typeof === "string"` + `Date.parse` 有限性检查，缺一不可：`startedAt` 缺失（陈旧格式的回读面）
  // 与 `startedAt: "not-a-date"` 都是「这个字段读不出一个时刻」，各自落 `no-started-at`——⛔ 不落 0
  // （那是 1970 年，会让任何窗口判定都算「不近」，与真实原因无关）。
  const startedAtMs = typeof j.startedAt === "string" ? Date.parse(j.startedAt) : Number.NaN;
  if (!Number.isFinite(startedAtMs)) return { evaluated: false, reason: "no-started-at" };
  return {
    evaluated: true,
    started_at_ms: startedAtMs,
    pid: typeof j.pid === "number" && Number.isFinite(j.pid) ? j.pid : null,
  };
}

// ── anchor 自报的 bundle 同步读数（迁出到 driver-anchor-state.ts）────────────────────────────────
// `AnchorBundleReading` 与 `readAnchorBundleReading` 的实现都在那里；本文件 import + 再导出。
import { readAnchorBundleReading, type AnchorBundleReading } from "./driver-anchor-state.ts";
export { readAnchorBundleReading };
export type { AnchorBundleReading };

/** 该 kind **自己的常驻循环**是否已就绪 —— 判据 = 逐 kind pid 载体 `.quay/<prefix>.pid` 写着一个
 *  **活着的**进程（`pidSelf` 类由驱动自己在进入循环体后写；`pidSelf=false` 的 worker 由宿主在起循环时写，
 *  见 `driverPidIsReadinessMarker`）。
 *
 *  ⛔ **只用于 `start` 的就绪确认**（`startKindViaAnchor`），与 `gap-driver-start-false-confirms-
 *  unsettled-driver` 的纪律一致：「anchor 收下了这个 kind」⛔ 不等于「它的循环真的跑起来了」——
 *  §6.1 的守卫实测过：一个每轮必抛的 kind 必须让 `start` **不报成功**。
 *
 *  ⛔ **不得用于状态判定**（`status`/`liveness`/`server status`）：收敛形态下这张文件**不可靠**——
 *  它是【循环的产物】而非【托管关系的产物】（写一次、循环收尾时被删、活着期间不重写），生产实测
 *  6 个 anchor 托管的 kind 里 5 个没有它（见 `anchorHosts` 的注释）。状态判定请用 `aliveness()`。 */
export function loopReadinessMarker(root: string, kind: DriverKind): boolean {
  const raw = readPidFile(statePaths(root, kind).driverPidFile);
  const pid = /^\d+$/.test(raw) ? Number(raw) : null;
  return pid !== null && pidAlive(pid);
}

/** 该 kind 是否由 anchor 承载：**anchor 进程活着 ∧ 它把本 kind 收在活跃循环集合里**。
 *  ⛔ 这是**三态**判定，不是「有没有 supervisor 文件」——anchor 承载（true）与「supervisor 模型」
 *  （false）必须不同形，否则 `aliveness().running` 会在收敛后恒 false（把「在跑」读成「死了」）。
 *
 *  ⛔ **判据不得是「该 kind 的 pid 载体文件恰好写着 anchor 的 pid」**
 *  （gap-driver-status-misreports-anchor-hosted-kind-as-down，2026-09-15 生产实测：6 个 anchor 托管的
 *  kind 里 5 个被读成 `host=supervisor, alive=0`，而同刻六个 round 载体都在**秒级**刷新）。
 *  那张文件是【循环的产物】，不是【托管关系的产物】：
 *    · 只在 kind 的常驻循环**进入循环体时写一次**（`pidSelf` 类由驱动自己写；`pidSelf=false` 的
 *      worker 由 anchor 写——见 driver-anchor 的写者分工注释），
 *    · 而会在**任何一次循环收尾时被删**（anchor 的 loop-cleanup / 退出清理、`stopKind*` 的清理），
 *      且**只要循环活着就没有任何东西会把它写回来**。
 *  ⇒ 任意时刻「哪些 kind 有这个文件」是一个**随循环代次漂移的任意子集**（生产实测 6 个里只有
 *    `promotion` 有；同一机制的两次独立采样给出 4/2 与 1/5 两种**不同**的分裂）。拿它当托管判据必然
 *    误报，且误报的**子集每次都不一样**——这正是「读不懂输入 ⇒ 报了一个假死亡」的硬规则 3b 镜像。
 *  （本轮**未**归因出生产实例里那 5 张文件是被哪一次生命周期事件删掉的：同一 shape 的夹具复跑会正常
 *    产出这 5 张文件 ⇒ 不把猜测写成结论。本判据的修法不依赖那个归因。）
 *  ⇒ 判据改为 anchor 自己的权威读数：**进程活着**（`pidAlive` 读 `/proc`，外部直接量）+ **回读面点名**
 *    （每 500ms 重写）。⛔ 回读面是 anchor 自报的，单独**不足以**制造「托管」——本函数要求 `anchor.pid`
 *    指向的进程真的活着，而 anchor 正常退出会同时删掉回读面与 pid 文件。
 *  ② 是兼容回退：回读面缺失 / 不可解析 / **换代**（其 `pid` 对不上 `anchor.pid`）时，退回「该 kind 的
 *    pid 载体写着 anchor 的 pid」这条旧判据——⛔ 读不懂回读面不得变成「报死亡」（硬规则 3b）。 */
export function anchorHosts(root: string, kind: DriverKind): { hosted: boolean; anchorPid: number | null } {
  const anchorPid = readAnchorPid(root);
  if (anchorPid === null || !pidAlive(anchorPid)) return { hosted: false, anchorPid: null };
  const st = readAnchorState(root);
  if (st !== null && st.pid === anchorPid && st.kinds.includes(kind)) return { hosted: true, anchorPid };
  const dpid = readPidFile(statePaths(root, kind).driverPidFile);
  const driverPid = /^\d+$/.test(dpid) ? Number(dpid) : null;
  return { hosted: driverPid === anchorPid, anchorPid };
}

// ── Layer 0 · 逐 kind 的【轮心跳】读数（gap-meta-anchorhosts）─────────────────────────────────────
//
// 缺陷（任务 Finding，meta-driver 机械采集 2026-12-04T04:34:16Z）：收敛形态下**六个 kind 共用一个
// anchor 进程**，而 `aliveness().running` 只回答「有没有一个活着的承载进程」⇒ 一个已声明托管、却不再
// 推进的 kind 循环在**每一层读数**上都与健康同形（实测 `drivers.quality.running=true` 而
// `.quay/quality-round.jsonl` 的 lastTs 停在 2014284s ≈ 23 天前）。硬规则 4b：这是代理量在停摆时
// 恰好看不出停摆。
//
// 判据 = 该 kind **自己的**轮心跳载体（`DRIVER_KINDS[kind].carriers`，每轮无条件写一条 ⇒ AC138-3 的
// liveness 直接量）里**末条 round 记录的 `ts`**。⛔ 不是文件 mtime（`quality-round.jsonl` 还有一个
// pool-quality-judge 写者，mtime 会被它推进 ⇒ 停摆与健康同形，见 `roundHeartbeatProbe` 的实测），
// ⛔ 不是「invoke 还没 settle」（健康常驻循环永不 settle），⛔ 不是 anchor 自己的心跳（硬规则 4b）。
//
// 三态各自独立（硬规则 3b）：
//   `advancing`      观测窗内看到过推进（或最后一次推进距今 < 上限）
//   `stalled`        已声明托管、但载体超过上限未推进 ⇒ ⛔ 不再报 running:true
//   `not-evaluated`  没有可读的载体 / 载体读不懂 / 观测窗还不足一个上限 / 判定被关闭 / **没有活着的宿主**
//                    —— ⛔ 不与「健康」或「停滞」共用取值（缺载体报 `stalled` 会把「仪器没有输入」伪装成
//                    「被测对象停了」；没有宿主报 `stalled` 会把「没人在跑」伪装成「在跑但停了」）
//
// ⚠️ 观测窗（`hostStartedAtMs`）：宿主刚起来时，**在它起来之前**就已经陈旧的载体不能直接判停滞 ——
// 我们还没观察够一个完整上限（否则每次 anchor 重启都会把所有 kind 先报一遍停滞）。这段窗口内的读数
// 落 `not-evaluated` + `observation-window-too-short`，⛔ 不落 `advancing`（那是「查过且健康」的取值）。
// ⛔ **但观测窗只限定归因，不得压制一次已经超限的静默**（gap-meta-kindheartbeatmap）：静默本身 >
// `limitMs` ⇒ 直接 `stalled`，先于观测窗判定。否则 anchor 重启得比观测窗更频繁时，一个 8h 未推进的
// kind 会**永久**停在 `observation-window-too-short`，而它的载体早已远超 2h 上限。

/** 轮心跳未推进的容忍上限（ms）。**静默看门狗与心跳读数共用这一个上限**（`driver-anchor.ts` 的
 *  `startSilenceWatch` 与本文件的 `kindHeartbeat`）—— 两处各存一份会在下次调参时分叉。
 *
 *  ⚠️ 这是**liveness 安全界**，⛔ 不是给 kind 轮耗时设的指标（硬规则 4 推论：成本结构未知前不设数值
 *  阈值）。它的取值只由一个约束决定：**必须超过两条 round 心跳之间合法的最长间隔**。
 *  · 该间隔不是 interval（轮间隔是秒级的）：quality 的轮记录是**跑完本轮所有 due 例程之后**才写一条
 *    （quality-gate-driver.ts `runResidentQualityGateLoop` 的 append 在 routines 循环之后），而单条例程的
 *    caller 看门狗 `ROUTINE_WATCHDOG_MS_DEFAULT` 是 **30 min** ⇒ 一轮里若干条例程依次卡满时，合法间隔
 *    是 30 min 的**倍数** ⇒ 30/60 min 的界会落在合法包络**里面**，即假重起。
 *  · 2h 仍然比本任务要抓的那种停摆（实测 `quality-round.jsonl` 停在 2,050,717s ≈ 23.7 天前）小
 *    约 285 倍 —— 检测延迟从「无限」降到 ≤2h，而误判面保持在合法包络之外。
 *  ⛔ 不是「不设限」的替代表达（硬规则 4 推论二）：`QUAY_ANCHOR_KIND_SILENCE_MS` 可覆盖；`0` = 关闭看门狗
 *  （只有当调用方**明确**要旧行为时才传，见 `AnchorOptions.kindSilenceMs` 的测试缝说明）。 */
export const KIND_SILENCE_MS_DEFAULT = 2 * 60 * 60_000;

/** 静默上限（ms）：env 覆盖 > 缺省。非数字/负数 ⇒ 缺省（⛔ 不把「读不懂」当「关闭」——那是 0 的语义）。
 *
 *  ⛔ **未设置 / 空串必须走缺省，⛔ 不是 0。** 旧实现是 `Number(process.env.X ?? "")`，而
 *  `Number("") === 0` ⇒ 环境变量**没设**时它返回 0 = **静默关闭看门狗**：2h 的缺省是死代码，
 *  生产上 gap-meta-startkindtask 落地的静默看门狗从未生效（gap-meta-anchorhosts 实测复现：
 *  同一份内核 + 生产环境（未设该 env）下 `kindSilenceMs()` 返回 `0`）。这正是硬规则 3b 的形态 ——
 *  「没给输入」被解析成与「明确要求关闭」同一个取值。 */
export function kindSilenceMs(env: NodeJS.ProcessEnv = process.env): number {
  const rawEnv = env.QUAY_ANCHOR_KIND_SILENCE_MS;
  if (rawEnv === undefined || rawEnv.trim() === "") return KIND_SILENCE_MS_DEFAULT;
  const raw = Number(rawEnv);
  return Number.isFinite(raw) && raw >= 0 ? raw : KIND_SILENCE_MS_DEFAULT;
}

/** 该 kind 的**轮心跳**载体读数：载体盘上的存在性 + **末条 round 记录的 `ts`**（⛔ 不用 mtime）。
 *
 *  WHY 读末条记录的 `ts` 而不是文件 mtime（本轮生产实测，硬规则 4b）：
 *  `.quay/quality-round.jsonl` 有**两个写者**——常驻 quality 循环每轮写一条 `{round,run_id,pid,ts,…}`，
 *  而 `pool-quality-judge` 也往同一个文件追加它的判词记录。⇒ **mtime 会被第二个写者推进**，于是「quality
 *  的循环停摆了」与「quality 的循环健康」在 mtime 上同形（生产实测：末条 round `ts` = 12:05:53Z，
 *  而文件 mtime = 19:56Z）。`ts` 是**该 kind 自己的**循环留下的直接量。
 *
 *  代价有界：只读文件**尾部**，⛔ 不像 `carrierStats` 那样把整份载体（生产上 meta 实测 2.2 GB）扫一遍。
 *  ⚠️ **尾部窗口不是固定字节数**（gap-meta-lastroundtsinfile）：`goal` 的末条 round 记录带上
 *  criterion-worktree/criteria/gaps 载荷，生产实测**单行 6.7 MB** ⇒ 旧实现的 16/256 KiB 尾窗里没有任何
 *  一整行能解析，`lastTsMs` 恒 null，一个刚刚写过载体的活 driver 与死 driver 同形。⇒ 现在从 EOF
 *  **按换行边界**反向定位末条记录并**整条**读出来（一条记录多长就多长）；只有「再往前的记录」受
 *  `HEARTBEAT_TAIL_BYTES_MAX` 成本上界约束。解析不了的行（写入中途被截断）⇒ 跳过，继续往前找。 */
export interface RoundHeartbeatProbe {
  /** 末条带 `ts` 的 round 记录的 ts（ms epoch）；没有 ⇒ null。 */
  lastTsMs: number | null;
  /** 提供 `lastTsMs` 的载体名。 */
  carrier: string | null;
  /** 盘上存在且是**普通文件**的载体名。 */
  present: string[];
  /** 存在但读不懂（不是普通文件 / stat 或 open 失败而非 ENOENT）的载体名。⛔ 不折算成「不存在」。 */
  unreadable: string[];
}

/** 反向找记录边界时每次读的块大小（字节）。⛔ **不是记录长度上限**——用固定字节窗口截断记录
 *  正是本任务修的缺陷（8 MiB 的单行 round 记录整条落在窗外 ⇒ 读数把活 driver 报成死的）。 */
const HEARTBEAT_BACKSCAN_CHUNK = 64 * 1024;

/** 从上一次记录继续往前的成本上界（字节）。⛔ 不含**末条记录本身**：那条无论多长都必须整条读，
 *  否则「末条记录带 ts」这个量在结构上就取不到（旧实现的失败形态）。它只约束「末条不带 ts /
 *  被截断 ⇒ 再往前找」这一段，防止为一条记录把 2.2 GB 的载体扫穿。 */
const HEARTBEAT_TAIL_BYTES_MAX = 256 * 1024;

/** 读满 `buf`（`readSync` 可能短读）；读不满 ⇒ 抛（调用方按 `unreadable` 处理）。 */
function readExactAt(fd: number, buf: Buffer, position: number): void {
  let filled = 0;
  while (filled < buf.length) {
    const n = fs.readSync(fd, buf, filled, buf.length - filled, position + filled);
    if (n <= 0) break;
    filled += n;
  }
  if (filled !== buf.length) throw new Error(`short read at ${position}`);
}

/** 在 `endExclusive` 之前反向找该行的起点（上一个 `\n` 之后，或文件头）。向后逐块扫描，
 *  ⛔ 不设字节上限：一行的长度由写者决定，截断它就是伪造「没有这条记录」（硬规则 3b）。 */
function findLineStart(fd: number, endExclusive: number): number {
  let pos = endExclusive;
  while (pos > 0) {
    const start = Math.max(0, pos - HEARTBEAT_BACKSCAN_CHUNK);
    const buf = Buffer.alloc(pos - start);
    readExactAt(fd, buf, start);
    const nl = buf.lastIndexOf(0x0a);
    if (nl >= 0) return start + nl + 1;
    pos = start;
  }
  return 0;
}

/** 从文件尾部找**最后一条**带可解析 `ts` 的 JSON 记录。返回 null = 找到了文件但没有这种记录
 *  （`state: "none"`）；`unreadable` = 连读都读不了（⛔ 二者不同形，硬规则 3b）。 */
function lastRoundTsInFile(file: string): { tsMs: number | null; state: "read" | "none" | "unreadable" } {
  let fd: number | null = null;
  try {
    fd = fs.openSync(file, "r");
    let end = fs.fstatSync(fd).size;
    // 写者每条记录追一个 "\n"；先跳过文件末尾的换行/回车（空行不是记录）。
    while (end > 0) {
      const one = Buffer.alloc(1);
      readExactAt(fd, one, end - 1);
      if (one[0] === 0x0a || one[0] === 0x0d) end -= 1; else break;
    }
    let backscanned = 0;
    let firstRecord = true;
    while (end > 0) {
      const start = findLineStart(fd, end);
      const buf = Buffer.alloc(end - start);
      readExactAt(fd, buf, start);
      const line = buf.toString("utf8").trim();
      if (line !== "") {
        let obj: { ts?: unknown } | null = null;
        try { obj = JSON.parse(line) as { ts?: unknown }; } catch { /* 写入中途被截断的记录 */ }
        if (obj && typeof obj.ts === "string") {
          const ms = Date.parse(obj.ts);
          if (Number.isFinite(ms)) return { tsMs: ms, state: "read" };
        }
      }
      if (!firstRecord) backscanned += end - start + 1;
      firstRecord = false;
      if (backscanned > HEARTBEAT_TAIL_BYTES_MAX) break;
      end = start > 0 ? start - 1 : 0;
    }
    return { tsMs: null, state: "none" };
  } catch {
    return { tsMs: null, state: "unreadable" };
  } finally {
    if (fd !== null) { try { fs.closeSync(fd); } catch { /* ignore */ } }
  }
}

export function roundHeartbeatProbe(root: string, kind: DriverKind): RoundHeartbeatProbe {
  let lastTsMs: number | null = null;
  let carrier: string | null = null;
  const present: string[] = [];
  const unreadable: string[] = [];
  for (const name of DRIVER_KINDS[kind].carriers) {
    const file = path.join(root, ".quay", name);
    let isFile = false;
    try {
      isFile = fs.statSync(file).isFile();
    } catch (e) {
      // ENOENT = 这个载体不存在（正常：项目只写其中一个名字）；其余是**读不成**，各自具名（硬规则 3b）。
      if ((e as NodeJS.ErrnoException)?.code !== "ENOENT") unreadable.push(name);
      continue;
    }
    if (!isFile) { unreadable.push(name); continue; }
    present.push(name);
    const r = lastRoundTsInFile(file);
    if (r.state === "unreadable") { unreadable.push(name); continue; }
    if (r.tsMs !== null && (lastTsMs === null || r.tsMs > lastTsMs)) { lastTsMs = r.tsMs; carrier = name; }
  }
  return { lastTsMs, carrier, present, unreadable };
}

/** 轮心跳的三态（见本节头注释）。 */
export type KindHeartbeatState = "advancing" | "stalled" | "not-evaluated";

/** `not-evaluated` 的具名原因（⛔ 不与「健康」共用输出；硬规则 3b）。 */
export type KindHeartbeatReason =
  | "no-carrier"          // 一个载体都不存在
  | "unreadable"          // 载体在但读不懂
  | "no-heartbeat-record" // 载体读得成，但尾部没有一条带 ts 的 round 记录
  | "no-host"             // 没有活着的宿主承载这个 kind ⇒ 「停摆」不是一个可判定的说法
  | "observation-window-too-short"
  | "disabled";

export interface KindHeartbeatReading {
  state: KindHeartbeatState;
  /** 本次判定用的上限（ms）。 */
  limitMs: number;
  /** 距该 kind **自己最后一次推进**的时长（ms，即真实静默）；`not-evaluated` 且无任何输入时 ⇒ null
   *  （⛔ 不写 0）。⛔ **不含**宿主启动时刻 —— 见 `kindHeartbeat` 头注释（gap-meta-kindheartbeatmap）。 */
  staleMs: number | null;
  /** 最后一次推进的时刻（ISO；无载体 ⇒ null）。 */
  lastProgressAt: string | null;
  /** 提供 `lastProgressAt` 的载体名。 */
  carrier: string | null;
  /** 盘上可读的载体名（空数组 = 一个也没有）。 */
  present: string[];
  /** `not-evaluated` 的原因；其余态 ⇒ null。 */
  reason: KindHeartbeatReason | null;
}

/** 一个 kind 的轮心跳读数。
 *  `hostStartedAtMs` = 承载该 kind 的宿主启动时刻（anchor 的 `startedAt` / legacy supervisor 的
 *  `/proc` 启动时刻；读不到 ⇒ null）。它只用来划**观测窗**（限定**归因**），⛔ 不参与「载体新鲜度」本身。
 *
 *  ⚠️ **超限静默优先于观测窗**（gap-meta-kindheartbeatmap）：旧实现 `referenceMs =
 *  Math.max(lastTsMs, hostStartedAtMs)` 把 `staleMs` 折算成「本 anchor 已运行多久」，于是**只要 anchor
 *  重启得比观测窗更频繁**（生产实测 342 次重启），`nowMs - hostStartedAtMs < limitMs` 恒真 ⇒ 一个载体
 *  已静默 8h30m（`limitMs` = 2h）的 kind **永久**落 `not-evaluated:observation-window-too-short`，六个
 *  kind 里只有它一个是死的，而没有任何读数会报红（硬规则 4b：停摆与健康同形）。
 *  观测窗要回答的是「宿主起来**之后**还没观察够一个上限，所以分不清『起之前就停了』与『正在慢启动』」；
 *  但静默本身**已经超过上限**时**不需要**再观察 —— 它起之前就已经超限，再等一个窗口只会把一次已经发生的
 *  停摆永久藏起来。⇒ 判定顺序固定为：`staleMs > limitMs ⇒ stalled`（**先于**观测窗），观测窗只对
 *  **未超限**的静默生效。 */
export function kindHeartbeat(
  root: string,
  kind: DriverKind,
  opts: { nowMs?: number; limitMs?: number; hostStartedAtMs?: number | null } = {},
): KindHeartbeatReading {
  const nowMs = opts.nowMs ?? Date.now();
  const limitMs = opts.limitMs ?? kindSilenceMs();
  const hostStartedAtMs = opts.hostStartedAtMs ?? null;
  const p = roundHeartbeatProbe(root, kind);
  const base = {
    limitMs,
    lastProgressAt: p.lastTsMs !== null ? new Date(p.lastTsMs).toISOString() : null,
    carrier: p.carrier,
    present: p.present,
  };
  // 0 = 关闭（运维 kill switch / 测试负控制）⇒ 判定不可用，⛔ 不报 advancing（那会把「没在看」报成健康）。
  if (limitMs <= 0) return { ...base, state: "not-evaluated", staleMs: null, reason: "disabled" };
  if (p.present.length === 0) {
    return { ...base, state: "not-evaluated", staleMs: null, reason: p.unreadable.length > 0 ? "unreadable" : "no-carrier" };
  }
  // 载体读得成，但尾部没有任何一条带 ts 的 round 记录 ⇒ 仪器拿不到这个量，⛔ 不报 stalled/advancing。
  if (p.lastTsMs === null) {
    return { ...base, state: "not-evaluated", staleMs: null, reason: "no-heartbeat-record" };
  }
  // ⛔ 没有活着的宿主 ⇒ 这个 kind 根本没在跑，「它的循环停摆了」不是一句可判定的话（硬规则 3b：
  // 「没人在跑」不得与「在跑但停了」共用 stalled）—— 否则任何一次 `driver status`（CLI 起的一次性
  // 进程，无宿主）都会把一个**未托管**的 kind 报成停摆并让 `liveness` 退出 1。
  if (hostStartedAtMs === null) {
    return { ...base, state: "not-evaluated", staleMs: Math.max(0, nowMs - p.lastTsMs), reason: "no-host" };
  }
  // 参考量 = 该 kind **自己的**载体里末条 round 的 ts。⛔ 不让 `hostStartedAtMs` 参与 `Math.max`：
  // 那会把真实静默折算成 anchor 的 uptime（见本函数头注释）。
  const staleMs = Math.max(0, nowMs - p.lastTsMs);
  // ⚠️ 顺序不可交换：**超限静默先判 stalled**，观测窗只对未超限的静默生效 —— 否则重启得比观测窗更频繁
  // 的 anchor 会把一次已经超限的停摆永久压成 not-evaluated。
  if (staleMs > limitMs) return { ...base, state: "stalled", staleMs, reason: null };
  // 观测窗：宿主起来之后**没有**观察到任何推进，且宿主还不到一个上限 —— 无法区分「起之前就停了」与
  // 「正在慢启动」。⇒ 独立取值，⛔ 不落 advancing（那是「查过且健康」）。这里只处理**未超限**的静默。
  if (nowMs - hostStartedAtMs < limitMs && p.lastTsMs <= hostStartedAtMs) {
    return { ...base, state: "not-evaluated", staleMs, reason: "observation-window-too-short" };
  }
  return { ...base, state: "advancing", staleMs, reason: null };
}

/** 六个 kind 的轮心跳读数（`driver-anchor` 每趟 reconcile 发布到 `.quay/anchor.json` 的 `heartbeat`）。
 *  ⚠️ 传 `hostStartedAtMs`（anchor 的 `startedAt`）——不传会让刚重启的 anchor 把旧载体直接判停滞。 */
export function kindHeartbeatMap(
  root: string,
  opts: { nowMs?: number; limitMs?: number; hostStartedAtMs?: number | null } = {},
): Record<DriverKind, KindHeartbeatReading> {
  const out = {} as Record<DriverKind, KindHeartbeatReading>;
  for (const kind of KNOWN_KINDS) out[kind] = kindHeartbeat(root, kind, opts);
  return out;
}

/** 逐 kind 的启动参数（`quay driver start --kind X --cap n --interval ms` 的透传面）。 */
export interface AnchorDesiredEntry {
  cap?: string;
  interval?: string;
  reconcileInterval?: string;
  runId?: string;
}

/** anchor 的声明式期望态（`.quay/anchor-desired.json`）。锚是**文件**而不是进程内变量：
 *  `quay driver start` / `stop` 是两个短命进程，它们与常驻 anchor 之间只能经盘上载体通话。 */
export interface AnchorDesired {
  kinds: DriverKind[];
  opts?: Record<string, AnchorDesiredEntry>;
  updatedBy: string;
  updatedAt: string;
}

/** 读期望态。缺失/不可解析 ⇒ null（⛔ 与「空集合」不同形：null = 没人声明过，[] = 声明了一个都不要）。 */
export function readDesired(root: string): AnchorDesired | null {
  let raw: string;
  try {
    raw = fs.readFileSync(anchorPaths(root).desiredFile, "utf8");
  } catch {
    return null;
  }
  try {
    const j = JSON.parse(raw) as { kinds?: unknown; opts?: unknown; updatedBy?: unknown; updatedAt?: unknown };
    const kinds = Array.isArray(j.kinds) ? j.kinds.filter((k): k is DriverKind => KNOWN_KINDS.includes(k as DriverKind)) : [];
    const opts: Record<string, AnchorDesiredEntry> = {};
    if (j.opts && typeof j.opts === "object") {
      for (const [k, v] of Object.entries(j.opts as Record<string, unknown>)) {
        if (!v || typeof v !== "object") continue;
        const o = v as Record<string, unknown>;
        const entry: AnchorDesiredEntry = {};
        for (const f of ["cap", "interval", "reconcileInterval", "runId"] as const) {
          if (o[f] != null) entry[f] = String(o[f]);
        }
        opts[k] = entry;
      }
    }
    return {
      kinds,
      opts,
      updatedBy: typeof j.updatedBy === "string" ? j.updatedBy : "unknown",
      updatedAt: typeof j.updatedAt === "string" ? j.updatedAt : "",
    };
  } catch {
    return null;
  }
}

/** 写期望态（原子替换；调用方传**完整**集合——本函数不做并集，避免把读-改-写竞态藏起来）。 */
export function writeDesired(root: string, kinds: DriverKind[], updatedBy: string, opts?: Record<string, AnchorDesiredEntry>): void {
  const file = anchorPaths(root).desiredFile;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify({ kinds: [...new Set(kinds)], opts: opts ?? {}, updatedBy, updatedAt: ts() }, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

/** 幂等加入 / 移除一个 kind（`quay driver start|stop --kind X` 的写侧）。返回改后的集合。 */
export function updateDesired(
  root: string,
  kind: DriverKind,
  present: boolean,
  updatedBy: string,
  entry?: AnchorDesiredEntry,
): DriverKind[] {
  const cur = readDesired(root);
  const curKinds = cur?.kinds ?? [];
  const curOpts = { ...(cur?.opts ?? {}) };
  const next = present ? [...new Set([...curKinds, kind])] : curKinds.filter((k) => k !== kind);
  if (present && entry) curOpts[kind] = { ...(curOpts[kind] ?? {}), ...entry };
  if (!present) delete curOpts[kind];
  writeDesired(root, next, updatedBy, curOpts);
  // 停机记录与期望态**同一次调用里**翻转（AC-255 能力半边）：加入 ⇒ 清记录，移出 ⇒ 落记录。
  // ⛔ 两处都写才使「操作员有意停机」与「静默丢失」在读数上分得开（见 `kindDeclaration`）。
  if (present) clearKindStop(root, kind);
  else recordKindStop(root, kind, updatedBy);
  return next;
}

// ── 停机记录 + 「未声明」独立取值（GOAL-017/AC-255 **能力半边**）──────────────────────────────────────
//
// 缺陷现场（2026-09-23 实测，`.quay/anchor.log` + `quality-round.jsonl`/`meta-driver-round.jsonl`）：
// anchor 跑哪些 kind **唯一**由 `.quay/anchor-desired.json` 决定，而该文件只有两个写侧 ——
// `updateDesired(present=true)` 并集加 / `updateDesired(present=false)` 过滤删。⇒ 一次 `stop --kind X`
// 就把 X 移出集合，而在**任何读数**里都没留下「这是显式停的」这一信息：`updatedBy` 会被下一次 `start`
// 覆盖。此后 anchor 照常以「一个健康进程」的样子跑剩余 kind，`ps` 完全看不出少了一个 —— 外部只看得见
// 「进程活着」，看不见「六个循环里有两个没在转」（SPEC §6.7 禁止的那种折叠）。
//
// 修法（硬规则 3b）：给「本 kind 既不在期望态里、**又**没有显式停机记录」一个**独立取值**，
// ⛔ 不与「正在跑」/「显式停过」共用输出。⛔ 这**不是**「一律自动拉满六个 kind」：reconcile 的**行为**
// 一行未动（它仍只起 `desired.kinds`），本条交付的只是**读数** —— 让「操作员有意停机」与「静默丢失」
// 在机器可读面上分得开（AC4 立、AC5 是它的反向控制，缺 AC5 则 AC4 退化成「永远拉满六个」）。

/** 一条显式停机的记录（谁、什么时候）。 */
export interface AnchorKindStopRecord {
  at: string;
  by: string;
}

/** `.quay/anchor-kind-stops.json` 的读出半边。三态（硬规则 3b）：
 *  · 文件**不存在** ⇒ `{}`（=「从未记录过任何显式停机」，一个合法且自明的状态，冷启动即此态）；
 *  · 文件存在且可解析 ⇒ 其中的记录；
 *  · 文件存在但**读不懂**（坏 JSON / 非对象）⇒ **null**（⛔ 不与「没有记录」同形：读不懂时无法区分
 *    「显式停过」与「静默丢失」，冒充任一取值都是撒谎）。 */
export function readKindStops(root: string): Record<string, AnchorKindStopRecord> | null {
  let raw: string;
  try {
    raw = fs.readFileSync(anchorPaths(root).kindStopsFile, "utf8");
  } catch {
    return {};
  }
  try {
    const j = JSON.parse(raw) as unknown;
    if (!j || typeof j !== "object" || Array.isArray(j)) return null;
    const out: Record<string, AnchorKindStopRecord> = {};
    for (const [k, v] of Object.entries(j as Record<string, unknown>)) {
      if (!v || typeof v !== "object") continue;
      const o = v as Record<string, unknown>;
      out[k] = { at: typeof o.at === "string" ? o.at : "", by: typeof o.by === "string" ? o.by : "unknown" };
    }
    return out;
  } catch {
    return null;
  }
}

/** 写停机记录（原子替换）。 */
function writeKindStops(root: string, stops: Record<string, AnchorKindStopRecord>): void {
  const file = anchorPaths(root).kindStopsFile;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(stops, null, 2) + "\n", "utf8");
  fs.renameSync(tmp, file);
}

/** 落一条显式停机记录（`quay driver stop --kind X` 的写侧）。读不懂既有记录时 ⇒ **不覆盖**
 *  （覆盖会把别人写过的记录抹掉——那是新的静默丢失；如实留在原处，由 `readKindStops` 报 null）。 */
export function recordKindStop(root: string, kind: DriverKind, by: string): void {
  const cur = readKindStops(root);
  if (cur === null) return;
  writeKindStops(root, { ...cur, [kind]: { at: ts(), by } });
}

/** 清掉某 kind 的停机记录（`quay driver start --kind X` / 加入期望态时）。读不懂既有记录 ⇒ 不覆盖。 */
export function clearKindStop(root: string, kind: DriverKind): void {
  const cur = readKindStops(root);
  if (cur === null || !(kind in cur)) return;
  const next = { ...cur };
  delete next[kind];
  writeKindStops(root, next);
}

// ── Layer 0 · **跨 bundle** per-kind 停机探针（gap-per-kind-stop-is-in-memory-and-never-crosses-…）───
//
// WHY（实测 2026-10-14，ClaudeCodeUI 的 shipped dist 内核 `official-dist-020-dev-r4-ccui-fix`）：
// `quay driver stop|restart --kind quality` 5 次全等满 60s 后 `stop-failed` / `restart-aborted`，
// 而同一命令在 quay 自己仓库（anchor 跑 `.ts` dev 树）3510ms 成功。根因**用反例核过，不是推断**：
// `KIND_STOP = new Map()`（本文件 :790）是**进程内存态**，anchor 的 `requestKindStop` 只在
// 「anchor 与该 kind 共享**同一个模块实例**」时找得到登记。shipped 产物里 `driver-anchor.js` 与每个
// `<kind>-driver.js` 是**各自独立的 esbuild bundle**，各自内联一份 `driver-runtime`（实测：8 个
// bundle 各含 1 处 `KIND_STOP = `），anchor 查的是自己那份**空表** ⇒ 恒 `false`，且返回值被丢弃
// （`driver-anchor.ts:140`）⇒ 停机请求**根本没到过**那个 kind 的循环。
//
// ⇒ 停机信号必须有一个**不依赖模块同一性**的通道。盘上已经有现成的那个：`quay driver stop --kind X`
// 的写侧 `updateDesired(present=false, …)` 在**同一次调用**里做两件事（:1123-1130）——把 X 移出
// `.quay/anchor-desired.json`，并落一条停机记录到 `.quay/anchor-kind-stops.json`；`start` 侧
// `updateDesired(present=true)` 清掉该记录。本函数就是那条记录的**读出半边**。
//
// ⛔ 探针**只读停机记录**，⛔ **不读**期望态成员资格。理由：读期望态会把 AC-255 刻意分开的两态
// （`stopped-explicitly` = 有人显式停的 / `not-declared` = 静默脱离期望态）合并成同一种停机，
// 而那两态正是 `kindDeclaration` 存在的理由。两个写侧都与停机记录同一次调用翻转 ⇒ 记录是**完备**的
// 停机信号，不需要第二判据。（`not-declared` 的停机仍由 anchor reconcile 的进程内 `stop()` 负责；
// 它在 shipped bundle 上确实也失效——那是同族但更窄的一个形态，不由本通道声称覆盖。）
//
// 三态（硬规则 3b：⛔ `not-evaluated` 不与 `not-stopped` 共用取值）：
//   · `stopped`        文件在 ∧ 有本 kind 的记录
//   · `not-stopped`    文件**不存在**（= 从未记录过任何显式停机，冷启动即此态，合法且自明）
//                      或文件在 ∧ 无本 kind 的记录
//   · `not-evaluated`  文件在但**读不懂**（坏 JSON / 非对象）——`readKindStops` 的 `null` 支。
//     ⛔ 消费方（`residentLoopStop`）对它取 **fail-open**（继续跑）：读不懂停机记录时停掉一个**没人
//     要求停**的循环，比漏掉一次停机请求贵得多；但必须**如实留痕一次**（`note`）。
//     ⛔ 这也保证「文件不存在的夹具 / 直跑 kind 驱动」不受本通道影响（它们是 `not-stopped`）。 */
export interface KindStopProbe {
  /** 读一次盘上停机记录（三态）。 */
  read: () => DiskStopReading;
  /** `not-evaluated` 时的具名落痕（消费方只打一次）。 */
  note: string;
}

export function kindStopProbe(root: string, kind: DriverKind): KindStopProbe {
  return {
    read: () => {
      const stops = readKindStops(root);
      if (stops === null) return "not-evaluated";
      return stops[kind] ? "stopped" : "not-stopped";
    },
    note:
      `kind-stop probe: ${ANCHOR_KIND_STOPS_REL} is present but unreadable (bad JSON / not an object) — ` +
      `the cross-bundle per-kind stop channel cannot be evaluated for kind=${kind}. The loop keeps RUNNING ` +
      `(⛔ it does not stop: stopping a loop nobody asked to stop is worse than missing one stop request). ` +
      `Fix or delete the file, then retry \`quay driver stop --kind ${kind}\`.`,
  };
}

/** 一趟判定所用的**期望态 + 停机记录**快照（gap-anchor-state-nonatomic-and-declaration-outruns-log M1）。
 *
 *  为什么需要它：`kindDeclaration` 一族每次调用都**现读盘**。`driver-anchor` 的一趟 reconcile 里
 *  `wanted`（趟首快照）、`silent`（`undeclaredKinds`）、发布面（`kindDeclarationMap`）本是**三次独立
 *  读盘**——期望态恰好落在它们之间时（`writeDesired` 是 tmp+rename 原子写，故只会读到完整的新集合），
 *  这一趟就会**发布 `not-declared` 而 `silent` 为空 ⇒ 不打那行日志**，诊断行落到**下一趟**
 *  （≤1 个 reconcile 周期）。三处收敛到**同一份快照**之后，这个分叉在结构上不可能出现
 *  （⛔ 修法不是把夹具的断言放宽 —— 那是把测量换成回声）。
 *
 *  ⛔ 它**不**声称 `desired` 与 `stops` 两个文件之间是原子读：期望态与停机记录由 `updateDesired`
 *  在**同一次调用**里写两处，跨文件原子性是另一个问题，不在这里解决。它保证的只有一条：
 *  **同一趟内的判定用同一份快照**。 */
export interface DeclarationSnapshot {
  desired: AnchorDesired | null;
  stops: Record<string, AnchorKindStopRecord> | null;
}

/** 读一次盘，得到本趟判定用的快照。⛔ 调用方**一趟只调一次**，然后把**同一个对象**传给
 *  `undeclaredKinds` / `kindDeclarationMap` / `kindDeclaration`（三者都接受它）。不传 ⇒ 各自现读
 *  （等价于本函数出现之前的行为，供一次性/诊断调用方使用）。 */
export function readDeclarationSnapshot(root: string): DeclarationSnapshot {
  return { desired: readDesired(root), stops: readKindStops(root) };
}

/** 一个 kind 相对**期望态**的声明状态。四态各自独立（硬规则 3b：⛔ 没有「未评估」这一态的判定
 *  就无法区分「查过」与「没查成」）：
 *  · `declared`           ∈ `desired.kinds`（正在跑的那个集合）
 *  · `stopped-explicitly` ∉ 期望态 ∧ **有**显式停机记录（操作员有意停机 —— AC5）
 *  · `not-declared`       ∉ 期望态 ∧ **无**显式停机记录（静默脱离期望态 —— 本任务要报出的那一态，AC4）
 *  · `not-evaluated`      读不懂期望态**或**读不懂停机记录 ⇒ 不冒充上面任一取值
 *  `snap` = 本趟的读盘快照（见 `DeclarationSnapshot`）；不传 ⇒ 现读一次。 */
export type KindDeclaration = "declared" | "stopped-explicitly" | "not-declared" | "not-evaluated";

export const KIND_DECLARATIONS: readonly KindDeclaration[] = [
  "declared",
  "stopped-explicitly",
  "not-declared",
  "not-evaluated",
];

export function kindDeclaration(root: string, kind: DriverKind, snap?: DeclarationSnapshot): KindDeclaration {
  const s = snap ?? readDeclarationSnapshot(root);
  if (s.desired === null) return "not-evaluated";
  if (s.desired.kinds.includes(kind)) return "declared";
  if (s.stops === null) return "not-evaluated";
  return s.stops[kind] ? "stopped-explicitly" : "not-declared";
}

/** 六个 kind 各自相对期望态的声明读法（四态见 `KindDeclaration`）。消费面有两处：`driver-anchor`
 *  每趟把本函数的返回发布到盘上，`quay driver status` 逐 kind 报出它 —— ⛔ 两处都只是**发布**，
 *  判据的正本始终是本函数（不传 `snap` 时它每次现算，⛔ 不读任何派生的快照）。
 *  ⚠️ `driver-anchor` 一趟里**必须**传 `snap`（且与 `undeclaredKinds` 传**同一个**）：否则
 *  「发布面」与「日志行」又变成两次独立读盘 —— 那正是本函数接受 `snap` 要关掉的那个分叉。 */
export function kindDeclarationMap(root: string, snap?: DeclarationSnapshot): Record<DriverKind, KindDeclaration> {
  const s = snap ?? readDeclarationSnapshot(root);
  const out = {} as Record<DriverKind, KindDeclaration>;
  for (const kind of KNOWN_KINDS) out[kind] = kindDeclaration(root, kind, s);
  return out;
}

/** 静默脱离期望态的 kind（`not-declared`）。⛔ 只报这一态：`stopped-explicitly` 是**有意**的，
 *  把它混进来会让每一个被正常停掉的 kind 每轮都被"报红"（噪声会把信号淹没）。
 *  `snap` 见 `DeclarationSnapshot`（⛔ 与 `kindDeclarationMap` 用**同一个**对象才是同趟一致）。 */
export function undeclaredKinds(root: string, snap?: DeclarationSnapshot): DriverKind[] {
  const s = snap ?? readDeclarationSnapshot(root);
  return KNOWN_KINDS.filter((k) => kindDeclaration(root, k, s) === "not-declared");
}

/** 本内核【自身安装位置】在主检出里的对应目录 —— 仅当本内核跑在一个 **linked worktree** 里时才与自身
 *  目录不同（dev tree 的 worktree 场景：常驻 anchor ⛔ 不应把生存期绑在一个短命的 worktree 路径上 ——
 *  worktree 被回收后，任何一次 kind 重启都会 import 失败）。
 *
 *  ⚠️ 基准是**本内核自己的路径**（`kernelSelfPath()`），⛔ 不是 `--root`（工作区）：`--root` 在第三方项目里
 *  是**别人的项目**，其下没有 quay 的 `plugin/scripts/` —— 「把 quay 自己的资源拼在 workspace root 下」
 *  正是 AC-203 / gap-drivers-resolve-quay-scripts-under-project-root-not-plugin-root 的缺陷形（症状：
 *  第三方项目上解析到一个不存在的文件 ⇒ spawn 只得 ENOENT/非零退出，被例程读成「跑过了、没数据」）。
 *  `kernel-sibling-resolution-check` 的 DRIVER-SCOPE 规则对 driver-runtime.ts 上的这一形态 fail-closed，
 *  且 **不认** dev-tree-only 豁免（该标记的前提在这些文件上为假）。⛔ 不能靠「在 quay 自己的检出里跑
 *  测试」发现它：那里 `--root` 与「内核所在仓库」恰好重合 ⇒ 该缺陷形态**结构上无法自测**。
 *
 *  非 git / 主检出不可解析 / 本内核不在 worktree 里 / 主检出里没有对应目录 ⇒ 返回本内核自身的目录
 *  （⇒ 行为与「兄弟文件回退」逐字相同，⛔ 不引入新的失败面）。 */
function mainCheckoutKernelDir(): string {
  const here = path.dirname(kernelSelfPath());
  try {
    const selfRepo = repoRoot(here);
    const main = mainCheckoutRoot(here);
    if (!main || main === selfRepo || !fs.existsSync(main)) return here;
    const rel = path.relative(selfRepo, here);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return here;
    const candidate = path.join(main, rel);
    return fs.existsSync(candidate) ? candidate : here;
  } catch {
    return here;
  }
}

/** 解析 anchor 内核可执行文件的**优选**路径。
 *
 *  优先级（GOAL-017/AC-255）：① **主检出**的 `driver-anchor.{ts,js}` —— 收敛形态的**持久**落点（常驻
 *  anchor ⛔ 不应把生存期绑在一个短命的 worktree 路径上）；② 本内核的**兄弟文件**（`import.meta.url`
 *  同目录）。① 的基准见 `mainCheckoutKernelDir` —— **是本内核自己的仓库的主检出**，⛔ 不是 `--root`。
 *  两者都是「本内核自身安装位置」的派生量，故 ① 只在「本内核跑在 linked worktree 里」时生效；其余情况
 *  `mainCheckoutKernelDir()` 逐字返回自身目录 ⇒ ① 与 ② 指向同一个文件 ⇒ 直接走 ②（⛔ 不重复加载）。
 *
 *  ③ **本内核是构建产物时**（自己目录里没有 raw `driver-anchor.ts`）= 跑的是 dist bundle / pack-time
 *  暂存拷贝 ⇒ 优先它**源树**的**同名 dist bundle**（`<源树>/scripts/dist/driver-anchor.js`），且只在
 *  那份**比本内核更新**时才选它（`gap-ac259-frozen-reading-stale-staging-kernel`）。
 *  两条约束的理由：
 *   - **换版本只在同形态内发生（bundle → bundle）**：raw 会丢掉 bundle 形态的保证 —— shipped 布局下
 *     raw 的裸 npm import（yaml/zod/@modelcontextprotocol/sdk）解析不到（见 `isKernelSourceCheckout`
 *     的实测注释），而「让一个跑得好好的 bundle 内核悄悄变成 raw」不是自刷新该做的事。
 *   - **只换到更新的那一份**：替换目标不比本内核新时换过去还是同一版 ⇒ 每次 reconcile 都换 = 重启风暴。
 *     换不动的形态由 `driver-anchor.ts` **如实报出**（独立取值），⛔ 不静默、⛔ 不假装 fresh。
 *
 *  ⛔ **不走 `QUAY_PLUGIN_ROOT`**：那是「第三方项目/夹具的 plugin/ 在哪」的缝，用它会让每个夹具都必须
 *  复制一份完整内核闭包；而 anchor 要跑的是**内核自己的**代码（只有它托管的 kind 模块才可能来自
 *  QUAY_PLUGIN_ROOT——那正是 `invokeKindDefault` 用 resolveKernelSibling 的地方）。 */
export function preferredAnchorKernel(): { path: string; stripTypes: boolean } | null {
  const here = path.dirname(kernelSelfPath());
  return preferredAnchorKernelIn(here, mainCheckoutKernelDir(), kernelSourceScriptsDir());
}

/** `preferredAnchorKernel` 的**判定半边**（三个输入全部显式传入 ⇒ 可单测；⛔ 路径解析只留在上面那个
 *  包装里）。判定本身与「本内核装在哪」无关，只与这三个目录有关。 */
export function preferredAnchorKernelIn(
  here: string,
  mainDir: string,
  srcScripts: string | null,
): { path: string; stripTypes: boolean } | null {
  const selfTs = path.join(here, "driver-anchor.ts");
  const selfJs = path.join(here, "driver-anchor.js");
  if (mainDir !== here) {
    const mainTs = path.join(mainDir, "driver-anchor.ts");
    const mainJs = path.join(mainDir, "driver-anchor.js");
    if (fs.existsSync(mainTs)) return { path: mainTs, stripTypes: true };
    if (fs.existsSync(mainJs)) return { path: mainJs, stripTypes: false };
  }
  if (fs.existsSync(selfTs)) return { path: selfTs, stripTypes: true };
  // ③ 构建产物内核 → 源树里**更新**的那份 bundle（见上）。
  if (!fs.existsSync(selfTs) && srcScripts) {
    const srcDistJs = path.join(srcScripts, "dist", "driver-anchor.js");
    try {
      if (fs.existsSync(srcDistJs) && path.resolve(srcDistJs) !== path.resolve(selfJs)) {
        const srcMtime = fs.statSync(srcDistJs).mtimeMs;
        const selfMtime = fs.existsSync(selfJs) ? fs.statSync(selfJs).mtimeMs : 0;
        if (srcMtime > selfMtime) return { path: srcDistJs, stripTypes: false };
      }
    } catch { /* 读不到 mtime ⇒ 不换（⛔ 不把「读不懂」当「更新」） */ }
  }
  if (fs.existsSync(selfJs)) return { path: selfJs, stripTypes: false };
  return null;
}

// ── Layer 0 · 内核 bundle 陈旧的动作面（gap-ac214-sixth-crossing-stale-bundle-detected-but-no-remediation）──
//
// 缺陷（2026-09-17 实测，AC-214 第六次转红的成因，全部直接读数）：
//   `driver-anchor.ts` 的 `bundleStale` 支**会检测**「本内核 bundle 比它的源树旧」，并把
//   `rebuild the bundle to clear this` 写进 `.quay/anchor.log`（≥3 条带时刻的行，最新 2026-09-17T04:03:49Z）。
//   而**全仓没有任何机件执行那个动词** ⇒ 该条件静默持续 2 天：第五次转红落地的修复（立案步
//   `fileRoutineTask`，提交 4c7e5c23）落在**源**里、跑的却是早它 22 分钟的**产物**
//   （`dist/probe-routine.js` 有 `scan-round`、没有 `filing-round`）⇒ 生产载体
//   `.quay/routine-findings.jsonl` 里 `kind:"filing-round"` 的记录数 = **0**，AC-238/239 的 act-now
//   finding 三次落进载体、三次没有对应任务。
//   ⇒ 与硬规则 3b 同形：**一个「检测到了」的条件，若没有会动作的消费者，就与「一切正常」同形**。
//   ⇒ 与硬规则 4 推论三同形：实现了、测试绿了，而**生产没跑过**。
//
// 本段交付的是那个**动作面**（两件事，缺一不可）：
//   ① `resolveQuayKernelBuildScript()` —— 找到把本内核的**源树**编译成 dist bundle 的那个构建脚本
//      （**单一入口**：布局知识只住在这里，⛔ 调用方不各自拼 `packages/quay/scripts/…`）。
//   ② `rebuildKernelBundle()` —— 机械重建，且**只写产物**（`<pluginRoot>/scripts/dist/`），
//      ⛔ 不碰任何被 git 跟踪的源文件、⛔ 不碰 `--root` 工作区。
//
// ⛔ 重建**不是**「换得动」的替代品：重建后本进程内存里仍是旧代码（Node 的 ESM 缓存按 URL，
//   见 driver-anchor.ts 头注释），所以调用方**必须**再走一次整进程重启才能让新产物真的执行
//   ——「重建 + 重启」是**一个**动作的两个半边，⛔ 只做前一半等于把日志里的建议照抄一遍。

// ── kernel bundle 同步三态（类型已迁出到 driver-anchor-state.ts；本文件 import + 再导出）──────────
import type { KernelBundleSyncState } from "./driver-anchor-state.ts";
export type { KernelBundleSyncState };
/** 一次机械重建的读数（⛔ 不只是布尔：失败原因与命令都要可核）。 */
export interface KernelBundleRebuildResult {
  /** 是否真的调用了构建脚本。 */
  attempted: boolean;
  /** 构建脚本退出码为 0。 */
  ok: boolean;
  /** `attempted=false` 时说明为什么没做 / `ok=false` 时说明失败原因；`ok=true` ⇒ null。 */
  reason: string | null;
  /** 实际运行的完整 argv（可复跑；`attempted=false` ⇒ null）。 */
  command: string | null;
  durationMs: number;
  /** 构建脚本 stdout+stderr 的**尾部**（⛔ 不吞掉，失败时可诊断）。 */
  outputTail: string;
}

/** 本内核的**源树**被编译成 dist bundle 时用的那个构建脚本的绝对路径。
 *
 *  本内核不是跑在构建产物形态上 / 找不到源树 / 找不到构建脚本 ⇒ **null**（调用方 fail-closed，
 *  ⛔ 不把「读不懂」当「换得动」）。
 *
 *  ⛔ **单一入口**：`packages/quay/scripts/…` 这一布局段只在本函数体内出现
 *  （kernel-sibling-resolution-check 的 DRIVER-SCOPE 规则；该规则把本函数与
 *  `resolveQuayCodeRoot` / `resolveQuaySrcModule` / `quaySrcModuleLegacyShape` 并列为合法落点）。
 *  ⛔ 先要求 `kernelSourceScriptsDir()` 非空：没有源树 = 装好的产物（npm-pack / marketplace cache /
 *  第三方 vendored），那里**没有**可重建的源，重建它们只会把静态产物写成半成品。 */
export function resolveQuayKernelBuildScript(): string | null {
  if (!kernelSourceScriptsDir()) return null;
  const codeRoot = resolveQuayCodeRoot();
  if (!codeRoot) return null;
  const script = path.join(codeRoot, "packages", "quay", "scripts", "build-plugin-dist.mjs");
  return fs.existsSync(script) ? script : null;
}

/** 机械重建本内核的 bundle（**唯一**动作面：跑源树自己的构建脚本，只写产物目录）。
 *
 *  退出条件全部**取值可区分**（硬规则 3b）：`attempted=false`（没动作可用 / 被关掉）与
 *  `attempted=true, ok=false`（动作做了但失败）与 `ok=true` 是三态，⛔ 不共用一个「没成功」。
 *
 *  kill switch：`QUAY_ANCHOR_NO_BUNDLE_REBUILD=1` ⇒ 直接 `attempted=false`（机器上不想让常驻进程
 *  evoking esbuild 时用；⛔ 关掉它**不**等于「不陈旧」——调用方仍须报出陈旧，只是取值变成
 *  `stale-no-action`）。 */
export function rebuildKernelBundle(opts: { timeoutMs?: number; scriptPath?: string | null } = {}): KernelBundleRebuildResult {
  const t0 = Date.now();
  const deny = (reason: string): KernelBundleRebuildResult =>
    ({ attempted: false, ok: false, reason, command: null, durationMs: Date.now() - t0, outputTail: "" });
  if (process.env.QUAY_ANCHOR_NO_BUNDLE_REBUILD === "1") {
    return deny("disabled by QUAY_ANCHOR_NO_BUNDLE_REBUILD=1");
  }
  const script = opts.scriptPath === undefined ? resolveQuayKernelBuildScript() : opts.scriptPath;
  if (!script) return deny("no plugin-dist build script resolvable from this kernel's source tree");
  const srcScripts = kernelSourceScriptsDir();
  if (!srcScripts) return deny("no source tree for this kernel (installed artifact — nothing to rebuild)");
  const pluginRoot = path.dirname(srcScripts);
  const timeoutMs = Math.max(1_000, opts.timeoutMs ?? 600_000);
  const argv = [process.execPath, script, pluginRoot];
  let r: ReturnType<typeof spawnSync>;
  try {
    r = spawnSync(argv[0], argv.slice(1), {
      encoding: "utf8",
      timeout: timeoutMs,
      // cwd = 源树的**仓库根**（构建脚本按相对路径找 packages/quay/… 的兄弟；⛔ 不是 --root 工作区）。
      cwd: path.dirname(pluginRoot),
      env: { ...process.env },
      maxBuffer: 32 * 1024 * 1024,
    });
  } catch (e) {
    return { attempted: true, ok: false, reason: `spawn threw: ${e instanceof Error ? e.message : String(e)}`, command: argv.join(" "), durationMs: Date.now() - t0, outputTail: "" };
  }
  const out = `${r.stdout ?? ""}${r.stderr ?? ""}`;
  const tail = out.length > 4000 ? out.slice(-4000) : out;
  if (r.error) {
    return { attempted: true, ok: false, reason: `spawn error: ${r.error.message}`, command: argv.join(" "), durationMs: Date.now() - t0, outputTail: tail };
  }
  if (r.status !== 0) {
    return { attempted: true, ok: false, reason: `build script exited ${r.status}`, command: argv.join(" "), durationMs: Date.now() - t0, outputTail: tail };
  }
  return { attempted: true, ok: true, reason: null, command: argv.join(" "), durationMs: Date.now() - t0, outputTail: tail };
}

// ── gap-driver-anchor-runs-without-host-derived-memory-envelope ──────────────────────────────────────
// 现场（2026-09-25，一次真事故）：`quay-drivers-claudecodeui-*.scope` 里的 driver 群与其全部 worker
// 在 10:15–10:37 被内核 OOM killer 击杀 36 次，load 冲到 4309。那个 scope **不是 quay 创建的**：有人
// 用 `systemd-run --user --scope -p OOMPolicy=continue` 手工包了一层 `start-drivers`，**没有 MemoryMax**、
// 也没开内存记账 ⇒ 事后连峰值读数都没有。根因不是「运维不会用 systemd-run」，而是**机制缺口**：
// `spawnAnchor` 直接 `spawn(node, [driver-anchor …], {detached:true})`，六个 kind 的常驻循环与
// worker-driver 派出的**全部** worker 都继承调用者所在的 cgroup；`systemd-run --scope` 此前只出现在
// `full-suite-runner.ts`（全量套件有包络、driver 群没有）⇒ 想要包络的人只能自己手搓一个（且搓得不带上限）。
//
// 本条把包络放在 anchor 的**唯一起点**：spawnAnchor（`startKindViaAnchor` 与自刷新/接管两条路都经它）。
// 实测（2026-09-25）`systemd-run --scope` 会**原地 exec**——被 spawn 的 pid 与内层 `$$` 相同
// （210035 == 210035）⇒ `.quay/anchor.pid` / `*-driver.pid` 的语义（pid 是 anchor 自己写的）一行未变，
// 而 anchor 的全部子进程（含每个 worker）都在该 scope 内。
//
// ⛔ 为什么 MemoryMax 必须**宿主推导**而不是写死一个 `16G` 类字面量（CLAUDE.md 硬规则 4 推论二）：
//   写死的上限在写它的那台机器上「等价于无限制」，换台机器就变成**真**限制且静默。默认取宿主总内存的
//   一个比例（下面的 ANCHOR_ENVELOPE_HOST_FRACTION），可用 QUAY_DRIVER_SYSTEMD_RUN_LIMITS 覆盖。
//   ⚠️ 该比例**是未经测量的起始值**，不是目标：本机 246G ⇒ ≈61G，而同机全量套件无上限时实测峰值
//   8–10.5G。本任务同时落 `MemoryPeak` 读数（见 SKILL），之后**按实测调**，⛔ 不是凭空定阈值。
//
// ⛔ 复用的是 `full-suite-runner.ts` 的**思路与 seam 名**，不是它的模块：`full-suite-runner.ts` 反过来
//   `import { resolveKernelSibling, resolveKernelPluginRoot } from "./driver-runtime.ts"`（:140），
//   `driver-runtime → full-suite-runner` 会成**新的 import 环**（`valueSccs` 基线不许涨）。故此处自带
//   最小一份，功能对应关系写在这里，⛔ 不 import：
//     · `parseSystemdRunLimits`  ↦ `parseAnchorMemoryMaxOverride`（只取 MemoryMax 一键；语义差别见其注释）
//     · `systemdRunAvailable`    ↦ `anchorSystemdRunAvailable`（同一 QUAY_TEST_SYSTEMD_RUN_AVAILABLE seam）
//     · `buildSystemdRunArgv`    ↦ `anchorLaunchArgv`（同一 --user --scope 形状；本处多 --collect/--unit）
//   ⛔ 三条各自的**消费者不同**（套件 vs anchor 组），合并到共享模块要动第三份文件，收益只是省几十行。

/** 包络里的上限来源：宿主推导 / env 覆盖 / env 明确不设上限 / 读不到（⛔ 四态各自独立，不与「没包络」同形）。 */
export type AnchorEnvelopeSource = ScopeEnvelopeSource;

/** anchor 组的内存包络读数（纯函数判定 + 内核直接量两条路**共用同一形状**）。
 *
 *  ⛔ `envelope` 的取值**不包含**「缺字段/未评估」以外的东西：`"none"` 是**如实报出无包络**的独立取值
 *  （硬规则 3b —— ⛔ 不把「无包络」伪装成「有包络」，也 ⛔ 不把它伪装成「检查失败」）；区分「没查成」
 *  与「查了、就是没有」的是 `reason` 的具名取值，⛔ 不是让两者共用 `"none"` 而不给原因。 */
export interface AnchorEnvelope {
  /** "service" = 本进程（或本次启动将）在一个 `quay-anchor-*.service` 内（2026-12-16 起的生产形态，
   *  带 `Restart=on-failure`）；"scope" = 旧形态的 `quay-anchor-*.scope`（读侧仍认，见 `readAnchorEnvelope`）；
   *  "none" = 无包络（回退当前行为）。⛔ 三个取值互不同形（硬规则 3b）。 */
  envelope: "scope" | "service" | "none";
  /** cgroup 末段单元名（直接量，取自 /proc/self/cgroup）。读不到/不在 scope 内 ⇒ null。 */
  unit: string | null;
  /** 内核**实际生效**的 memory.max（直接量，读 cgroup 的 memory.max 文件；"max" = 内核语的无上限）。
   *  ⛔ 不是回显我们传给 systemd-run 的参数（硬规则 4b：回显是自证，不是测量）。 */
  memoryMax: string | null;
  /** 上限**由谁决定**（启动者声明，经 QUAY_ANCHOR_ENVELOPE_SOURCE 传给 anchor；内核读不到这件事）。 */
  source: AnchorEnvelopeSource;
  /** envelope==="none" 时的**具名**原因（⛔ 不给原因 = 与「没查」同形）。 */
  reason: string | null;
}

/** anchor 单元（**service**，2026-12-16 起）的前缀。读侧靠它把「我们给的包络」与**环境自带的
 *  单元**（GUI 会话的 `session-N.scope`、`user@N.service` 等）分开：它们也以 `.scope`/`.service`
 *  结尾，但**不是**本机制给的包络。 */
export const ANCHOR_UNIT_PREFIX = "quay-anchor-";

// ── ANCHOR LIFECYCLE: a transient SERVICE with a restart policy ─────────────────────────────────
// 现场（gap-anchor-transient-scope-has-no-restart-policy，2026-12-15T23:52Z 实读）：
//   接班 anchor pid=4091261 在 **5m53s** 后无痕死亡（`exitKind` 从未写下），下一份 anchor 起来是
//   **7h59m50s** 之后、且由人发起；期间主指标载体 `.quay/quality-round.jsonl` 零写入 **8h21m**。
//   成因不是「没人看日志」，而是**没有任何机制**：anchor 当时是 `systemd-run --user --scope` ——
//   一个 one-shot、无策略的单元（实测 `systemctl show <unit>.scope -p Restart` ⇒ 空），进程一死，
//   cgroup 按 KillMode=control-group 拆掉，**没有任何东西再起一份**。
// ⇒ 把「代表 anchor 的那一个单元」换成 `.service`（systemd 只在这一类上支持 `Restart=`）。
//
// ⛔⛔ `on-failure`，绝不是 `always`。三条**干净**退出路径都以 0 退出
//   （`graceful-stop` / `drain-complete` / `self-refresh`，见 driver-anchor.ts 的 `AnchorExitKind`），
//   而 `Restart=always` 会在 `self-refresh` 之后把**已经交棒退出**的旧 anchor 再起一份 ⇒ 两个 anchor
//   同时派发。`on-failure` 同时满足两件事：崩溃/被 OOM 杀 ⇒ 自愈；干净退出 ⇒ 不复活。
/** `Restart=` 的取值。⛔ 只有 `on-failure` 这一条被本机制允许（理由见上面的块注释）。 */
export const ANCHOR_RESTART_POLICY = "on-failure";
/** `RestartSec=` 的取值。2s：短到一次崩溃后几乎立刻接上，长到不会在 systemd 的启动速率闸
 *  （默认 5 次/10s）里空转。 */
export const ANCHOR_RESTART_SEC = "2s";
/** 默认上限 = 宿主总内存 × 本比例。⚠️ **未经测量的起始值**（见上面长注释）——用 MemoryPeak 实测后调。
 *  比例的唯一实现落在 Core `systemd-scope.ts`（serve 宿主共用同一个）；此处只是历来的导出名。 */
export const ANCHOR_ENVELOPE_HOST_FRACTION = SCOPE_ENVELOPE_HOST_FRACTION;
/** 覆盖上限的环境变量（语法同 full-suite-runner 的 QUAY_TEST_SYSTEMD_RUN_LIMITS；**显式空串 = 不设上限**）。 */
export const ANCHOR_LIMITS_ENV = "QUAY_DRIVER_SYSTEMD_RUN_LIMITS";
/** 启动者把「上限由谁决定」传给 anchor 的 seam（内核读不到这件事，只能由启动者声明）。 */
export const ANCHOR_ENVELOPE_SOURCE_ENV = "QUAY_ANCHOR_ENVELOPE_SOURCE";
/** 默认上限（宿主推导）：`floor(totalmem × 比例)` 向下对齐页边界，至少一页。
 *  ⛔ 纯函数（入参是字节数，不是 os.totalmem()）⇒ 两个注入宿主必得两个不同的值（AC1）。
 *  实现落在 Core `systemd-scope.ts`（`defaultScopeMemoryMax`）——本函数只是历来的导出名。 */
export function defaultAnchorMemoryMax(totalmemBytes: number): string {
  return defaultScopeMemoryMax(totalmemBytes, ANCHOR_ENVELOPE_HOST_FRACTION);
}

/** 从覆盖串里取 MemoryMax 一键。三态（⛔ 各自独立，不与「没给这个键」共用一个取值）：
 *   - `"absent"`    —— 串里没有 MemoryMax ⇒ **宿主推导**的默认值生效（与 parseSystemdRunLimits 的
 *                      「缺键回落默认值」同形，只是本处的默认值是宿主推导而非字面量）；串为 `undefined`
 *                      （env 根本未设）也走这一支。
 *   - `"value"`     —— `MemoryMax=<v>`（v 非空）⇒ 用 `<v>`。
 *   - `"unlimited"` —— 串**显式为空/全空白**（明确「一组属性都不设」）或 `MemoryMax=`（值为空）
 *                      ⇒ 不传 `-p MemoryMax=`（机制上不设该限制，⛔ 不写一个"等价无限制"的字面值）。 */
export function parseAnchorMemoryMaxOverride(raw: string | undefined): { kind: "absent" | "value" | "unlimited"; value: string | null } {
  // 三态解析的唯一实现在 Core `systemd-scope.ts`（serve 宿主共用同一套语义）；此处只是历来的导出名。
  return parseMemoryMaxOverride(raw);
}

/** anchor 的单元名（`quay-anchor-<root 基名>-<ts>.service`）：可读、可按前缀 grep、可按 root 分辨。
 *  sanitize 到 systemd 允许的字符集；⛔ 不依赖它全局唯一（同名已存在的单元 systemd-run 会拒绝起新的）。
 *  实现落在 Core `systemd-scope.ts`（`scopeUnitName`）——本函数只是历来的导出名 + anchor 的前缀。
 *  ⚠️ 后缀是 `.service`（不是 `.scope`）：anchor 是带重启策略的 transient service，见上面
 *  `ANCHOR_RESTART_POLICY` 的块注释。 */
export function anchorUnitName(root: string, nowMs: number): string {
  return scopeUnitName(ANCHOR_UNIT_PREFIX, root, nowMs, "service");
}

/** `systemd-run --user --scope` 在本机是否可用（记忆化）。与 full-suite-runner.systemdRunAvailable 的
 *  **同一判据、同一 seam**：起一个真瞬态 scope（`true`）——二进制在不在**不构成**判据，必须有一个活的
 *  user manager（user session / D-Bus）接受 `--scope` + 属性。`QUAY_TEST_SYSTEMD_RUN_AVAILABLE=0|1` 强制。
 *  实现落在 Core `systemd-scope.ts`（`systemdScopeAvailable`），serve 宿主共用**同一份探测与同一 memo**。 */
export function anchorSystemdRunAvailable(): boolean {
  return systemdScopeAvailable();
}

/** anchor 包络的完整读数：Core 的四态包络 **+ 共享宿主那一步自己的出处**（硬规则 3b——收紧是**谁**
 *  按**什么计数**做的，必须与「就是没查」区分得开）。 */
export interface ResolvedAnchorEnvelope extends ResolvedScopeEnvelope {
  /** 收紧时用到的同类 scope 数；`null` = **未评估**（⇒ ceiling 逐字节等于项目盲的旧值）。 */
  siblingScopeCount: number | null;
  /** `siblingScopeCount === null` 时的具名原因（子树残缺时也在此说明）；否则 null。 */
  siblingScopeReason: string | null;
}

/** 算出 anchor 启动方式：包不包、包住时的上限是多少。**纯函数**（宿主总内存 / env / 探测全可注入）
 *  ⇒ 两个注入宿主必得两个不同的 MemoryMax（AC1），且 systemd 不可用时有独立取值 `"none"`（⛔ 不是缺字段）。
 *  实现落在 Core `systemd-scope.ts`（`resolveScopeEnvelope`）——本函数只是 anchor 的前缀/env 绑定。
 *
 *  自 `gap-independent-anchor-memory-envelope-oversubscribes-shared-host` 起，宿主推导的**比例**不再只是
 *  一个固定分数：本函数先只读枚举宿主上活着的同类 scope（`listSharedHostScopes`），把它交给
 *  `sharedHostCeilingBytes` 得出**字节** ceiling 再注入（见那段长注释里的公式与两个校准依据）。
 *  分数本身仍只有一处（`SCOPE_ENVELOPE_HOST_FRACTION`）——⛔ 本注释不复制它的数值。
 *  ⛔ `N ≤ 1/F − 1`（F = 0.5 ⇒ N ≤ 1）时结果**逐字节**等于改动前的 `defaultAnchorMemoryMax(totalmem)`。 */
export function resolveAnchorEnvelope(opts: {
  root: string;
  /** 测试缝：宿主总内存（字节）。缺省 = `os.totalmem()`。 */
  totalmemBytes?: number;
  /** 测试缝：覆盖串。缺省 = 读 `process.env.QUAY_DRIVER_SYSTEMD_RUN_LIMITS`。传 `undefined` = 「env 未设」。 */
  limitsRaw?: string;
  /** 测试缝：systemd-run 可用性。缺省 = `anchorSystemdRunAvailable()`。 */
  systemdRun?: boolean;
  /** 测试缝：单元名里的时间戳。缺省 = `Date.now()`。 */
  nowMs?: number;
  /** 测试缝：宿主上**其它**同类 scope 的存活数（`null` = 已知未评估 ⇒ fail-open 回旧值）。
   *  缺省 = 真去读（`listSharedHostScopes().count`）——与 `systemdRun` 同一约定：**能注入，默认探测**。 */
  siblingScopeCount?: number | null;
  /** 测试缝：单元类型。缺省 `"service"`（生产形态）。⚠️ 只有**真的想跑一个 one-shot 单元**的夹具
   *  （例如把进程放进一个具名 `.scope` 里读 `memory.events`）才传 `"scope"` —— 那条路径**没有**
   *  重启策略（`.scope` 结构上不支持），这正是本任务要修掉的生产形态。 */
  unitType?: ScopeUnitType;
}): ResolvedAnchorEnvelope {
  const totalmemBytes = opts.totalmemBytes ?? os.totalmem();
  // 读数与计数一起取出：计数进了 ceiling，`reason` 进了返回值的出处（⛔ 不把「没数成」静默成「就我一个」）。
  const reading = opts.siblingScopeCount === undefined ? listSharedHostScopes() : null;
  const siblingScopeCount = reading === null ? (opts.siblingScopeCount as number | null) : reading.count;
  const siblingScopeReason = reading === null ? null : reading.reason;
  const ceilingBytes = sharedHostCeilingBytes(totalmemBytes, siblingScopeCount);
  return {
    ...resolveScopeEnvelope({
      prefix: ANCHOR_UNIT_PREFIX,
      root: opts.root,
      limitsEnv: ANCHOR_LIMITS_ENV,
      systemdRun: opts.systemdRun,
      // ⛔ 不是把 `ceiling/totalmem` 当比例注入：非可表示的商会让 `floor(totalmem × 比例)` 差 1 字节，
      // 再被页对齐放大成一页。把**已经页对齐的字节数**当 totalmem、比例取 1 注入 ⇒
      // `defaultScopeMemoryMax(ceiling, 1) = pageAlign(floor(ceiling)) = ceiling`，**逐字节相等**。
      // 这条同时是 N=0 的回归保证：那时 `ceiling === defaultAnchorMemoryMax(totalmem)`，回程恒等。
      totalmemBytes: ceilingBytes,
      totalmemFraction: 1,
      limitsRaw: opts.limitsRaw,
      nowMs: opts.nowMs,
      // ── THE ANCHOR'S UNIT TYPE (2026-12-16) ────────────────────────────────────────────────────
      // 生产形态从 `.scope` 换成 `.service`：只有后者能带 `Restart=`（`.scope` 结构上不支该属性）。
      // 这是本任务的全部生产语义变更；serve 宿主的包络仍走默认 `"scope"`（`resolveServeEnvelope`
      // 未传本参数）⇒ 行为一字未变。
      unitType: opts.unitType ?? "service",
      restart: { policy: ANCHOR_RESTART_POLICY, sec: ANCHOR_RESTART_SEC },
    }),
    siblingScopeCount,
    siblingScopeReason,
  };
}

/** 把内层 argv 包进 anchor 的瞬态单元（envelope==="none" ⇒ **原样返回**内层 argv = 回退当前行为）。
 *  `--scope` 下 systemd-run 会**原地 exec** ⇒ 内层 argv 是**尾段**、pid 与 `.quay/anchor.pid` 的语义不变
 *  （AC5 的结构性理由：⛔ 不经 shell、⛔ 不 fork 一个中间进程）。`--collect` = 单元退出后自动回收
 *  （含失败），避免瞬态单元在 user manager 里堆积；`OOMPolicy=continue` = 组内某个进程被 OOM 杀
 *  **不**拖垮整个 anchor（正是事故里那个手工 scope 唯一的正确之处）。
 *  argv 构造的唯一实现在 Core `systemd-scope.ts`（`scopeLaunchArgv`），serve 宿主共用同一份。
 *
 *  ⚠️ `res.envelope === "service"`（生产形态）⇒ argv 是 `--service --unit=…service --property=Restart=…`，
 *  **`--scope` 不出现**，且 `command.pid` 不再等于 anchor：服务由 systemd fork 出来，pid 必须从该
 *  单元的 `MainPID` 读（`spawnAnchor` 已照此实现，见 `resolveAnchorSpawnPid`）。
 *
 *  `logFile` 只在 service 臂被消费（`StandardOutput=append:` / `StandardError=append:`）——scope 臂
 *  靠 fd 继承拿到同一个文件，service 的成员由 systemd 启动，不继承我们的 fd。 */
export function anchorLaunchArgv(
  innerArgv: string[],
  res: {
    envelope: "scope" | "service" | "none";
    memoryMax: string | null;
    unit: string | null;
    restart?: { policy: string; sec: string } | null;
  },
  opts: {
    logFile?: string | null;
    /** Forwarded on the SERVICE arm only (a scope inherits env by being the same process tree). */
    env?: Record<string, string | undefined> | null;
    /** Preserve the caller's cwd on the SERVICE arm (`--same-dir`). */
    sameDir?: boolean;
  } = {},
): string[] {
  return scopeLaunchArgv(innerArgv, res, opts);
}

/** anchor 侧读**内核实际生效**的包络（直接量）：`/proc/self/cgroup` 取单元名、该 cgroup 的 `memory.max`
 *  取上限。⚠️ 与 `resolveAnchorEnvelope` 的入参不同：那条算「我们要传什么」，本条读「内核真给了什么」——
 *  ⛔ 不回声自己传的参数（硬规则 4b），故两者**可以在诊断上不一致**，而那种不一致正是要能被看见的东西。
 *
 *  五态（`envelope` × `reason`）：`"service"`（在 `quay-anchor-*.service` 内 — 2026-12-16 起的生产形态，
 *  带 memory.max 直接量）/ `"scope"`（在 `quay-anchor-*.scope` 内 — 旧形态，仍在读侧被认，否则一次
 *  滚动重启的窗口里 anchor 会报「无包络」）/ `"none"` + 具名原因（① 不是 cgroup v2 ② cgroup 读不到
 *  ③ 不在瞬态单元内 ④ 在别的单元内，如环境自带的 `session-N.scope`）。⛔ 各原因各自具名，全部与
 *  「有包络」不同形。
 *
 *  ⚠️ 单元**类型**直接从内核读（cgroup 末段的后缀），⛔ 不从启动参数回显：这正是「内核真给了什么」
 *  与「我们打算传什么」可以不一致的地方（硬规则 4b）。 */
export function readAnchorEnvelope(env: Record<string, string | undefined> = process.env): AnchorEnvelope {
  const source = (env[ANCHOR_ENVELOPE_SOURCE_ENV] ?? null) as AnchorEnvelopeSource;
  let cgroup = "";
  try {
    cgroup = fs.readFileSync("/proc/self/cgroup", "utf8");
  } catch (e) {
    return { envelope: "none", unit: null, memoryMax: null, source: null, reason: `cannot read /proc/self/cgroup (${e instanceof Error ? e.message : String(e)}) — cgroup membership unknown, not evaluated` };
  }
  // cgroup v2 的 unified 行是 `0::<path>`；v1 主机没有这一行（⇒ 具名说「不是 v2」，⛔ 不说「无上限」）。
  const m = cgroup.match(/(?:^|\n)0::(\/\S*)/);
  if (!m) {
    return { envelope: "none", unit: null, memoryMax: null, source: null, reason: "not a cgroup-v2 host (no 0:: line in /proc/self/cgroup) — envelope not evaluated" };
  }
  const cgPath = m[1];
  const unit = cgPath.split("/").filter(Boolean).pop() ?? null;
  // BOTH unit types are this mechanism's envelope: `.service` is what the anchor launches as since
  // 2026-12-16, `.scope` is the pre-change shape (still honoured while an old anchor is in flight).
  const unitType: ScopeUnitType | null =
    unit === null ? null
    : unit.endsWith(SERVICE_UNIT_SUFFIX) ? "service"
    : unit.endsWith(SCOPE_UNIT_SUFFIX) ? "scope"
    : null;
  if (unit === null || unitType === null) {
    return { envelope: "none", unit, memoryMax: null, source: null, reason: `not inside a transient unit (cgroup=${cgPath})` };
  }
  if (!unit.startsWith(ANCHOR_UNIT_PREFIX)) {
    return { envelope: "none", unit, memoryMax: null, source: null, reason: `inside an ambient unit, not this mechanism's envelope (unit=${unit}; expected prefix ${ANCHOR_UNIT_PREFIX})` };
  }
  let memoryMax: string;
  try {
    memoryMax = fs.readFileSync(`/sys/fs/cgroup${cgPath}/memory.max`, "utf8").trim();
  } catch (e) {
    return { envelope: "none", unit, memoryMax: null, source: null, reason: `cannot read the unit's memory.max (${e instanceof Error ? e.message : String(e)}) — limit not evaluated` };
  }
  return { envelope: unitType, unit, memoryMax, source, reason: null };
}

// ── gap-independent-anchor-memory-envelope-oversubscribes-shared-host ────────────────────────────
// 宿主推导的包络公式 `floor(host_totalmem × SCOPE_ENVELOPE_HOST_FRACTION)` 里有一个**未声明
// 的前提**：「这台宿主机上只有我这一个项目在做同样的事」。共享宿主上每个同类 scope 各自独立套用同一条
// 公式 ⇒ **无人协调**，N 个 scope 的 ceiling 之和 = N × `SCOPE_ENVELOPE_HOST_FRACTION` × host。
// ⚠️ 比例**只有一处**：Core `systemd-scope.ts` 的 `SCOPE_ENVELOPE_HOST_FRACTION`（2026-10-27 起
// = 0.5）。本注释⛔ 不复写这个数值，下面公式与临界点一律以该常量为准——写成"固定 0.25"正是本任务
// （gap-suite-memory-policy-provenance-0-5-comment-drift）修掉的漂移。
//
// ── 实测（2026-10-10，本机，`free -b` + 逐 scope `cat /sys/fs/cgroup/.../memory.max`）──────────
// 宿主总内存 265 182 715 904 B（247.0 GiB）。枚举宿主上全部 `quay-anchor-*` / `quay-serve-*`
// scope（**跨用户**：本机同时有 yale/kai/vince/zhengji 四个 uid 在跑 quay，`/sys/fs/cgroup/user.slice/
// user-<uid>.slice/user@<uid>.service/app.slice/` 全部可读）得 12 个，每个 ceiling 都是 66 295 676 928 B
// （**测量当时的**常量比例 = 宿主总内存的四分之一；该常量此后已升到 `SCOPE_ENVELOPE_HOST_FRACTION`，
// ⇒ 同一读数今天不会被复现，保留它只是为了记录那次超配的量级）
// ⇒ **求和 795 548 123 136 B = 2.75 × 宿主总内存**。其中至少 2 个根本不是真项目：
// `quay-anchor-anchor-boundary-IfIFT6-*` / `quay-anchor-anchor-partial-FutWOQ-*` 的 cmdline 是
// `driver-anchor.ts __anchor --root /tmp/anchor-boundary-IfIFT6`——测试的 tmp workspace 遗留（见本任务 AC1）。
//
// ⛔ 今天没有 OOM：ceiling **不是预留**，各 scope 的 `memory.current` 都远低于它（cantus 3.9 GB /
// claudecodeui 4.5 GB）。被破坏的是这个机制**唯一的承诺**——「某个项目用超了，只会死在它自己的
// cgroup 里」：host 上真能分配的物理内存是 247 GiB，不是 795 GiB；多个 anchor 同时逼近各自 ceiling 时
// 先触发的会是**宿主级不可控 OOM killer**（可误杀任意项目的任意进程），而不是某个 cgroup 内受控的
// `memory.max` oom_kill。**这是稳态结构问题，不是时序竞态**——不需要「同时起跑」，常驻 anchor 只要都
// 长期挂着就够了（与 `gap-cross-project-resource-gate-no-declarative-quota-or-shared-slot` 的瞬时
// 竞态是两回事，那条按硬规则 12 不立案是因为无发生率，本条的发生率就是上面这组读数本身）。
//
// ── 修法：只读感知，⛔ 不引入任何跨进程锁 / 预留 / 互斥 / 共享配置文件（DIR-132 的方向）──────
// 计算自己的分数**之前**，先枚举宿主上还活着多少个同类 scope（`listSharedHostScopes`），据此把自己的
// `SCOPE_ENVELOPE_HOST_FRACTION` 收紧。没有协议、没有配置、没有协调——纯读 `/sys/fs/cgroup`。
//
// ── 公式（`sharedHostCeilingBytes`）与它的两个校准依据 ─────────────────────────────────────────
//     ceiling(N) = pageAlign( min( F × host , max( host / (N+1) , FLOOR ) ) )，F = SCOPE_ENVELOPE_HOST_FRACTION
//   · `host / (N+1)` —— **系数 k = 1**：N+1 个活着的同类 scope 把宿主总内存**平摊一次**，而不是各拿
//     F 份。k=1 的**临界点恰好落在旧公式开始超配的地方**：旧式 (N+1) × F ≤ 1 ⟺ N ≤ 1/F − 1
//     （F = 0.5 ⇒ N ≤ 1），即 N ≤ 1 时旧公式本来就没超配（无需收紧），N ≥ 2 时旧式必然超过宿主
//     （3 × F = 1.5 × host）。⛔⚠️ 这个临界点**随 F 移动**，2026-10-27 把 F 从 0.25 提到 0.5 时它就从
//     N ≤ 3 移到了 N ≤ 1——写死"N≤3"的注释正是这样过期的（本任务修的漂移）。
//     ⛔ 这就是为什么 **N=0（乃至 N ≤ 1/F − 1）时公式逐字节退化为项目盲值**——不是特例，是临界点。
//     ⚠️ 另一个退化区与小宿主有关：F × host ≤ FLOOR（F = 0.5 时 host ≤ 52 GiB）时 `max(…, FLOOR)`
//     永远 ≥ F × host ⇒ 结果 = F × host，**与 N 无关**。
//   · `FLOOR = 2 × 已观测到的真实长期峰值` —— 裸除法会**过度收紧**。实测（ClaudeCodeUI 侧，2026-10-10）：
//     `quay-anchor-cantus-*` 存活 6 天的 peak = 13.0 GiB、`quay-anchor-claudecodeui-*` 35 分钟的
//     peak = 12.2 GiB——相对项目盲值（本机 123.5 GiB = F × 247.0 GiB）有约 9.5× headroom。**12 个
//     scope 时裸除法给出 123.5/12 ≈ 10.3 GiB**，已低于已观测的 13.0 GiB 真实需求 ⇒ 会杀掉健康的
//     anchor。故取 **2 倍**最大实测峰值作为下界：**26.0 GiB**。⛔ 这是**绝对值**不是宿主比例：F 那条
//     公式本身是宿主推导的，而这个下界表达的是「一个真实 anchor 绝对需要多少」——写成比例会在小宿主上
//     按比例缩到真实需求以下（本机 26.0/247.0 ≈ 0.105 × host）；写成字节数在小宿主上被
//     `min(F × host, …)` 挡回去，只收紧不放松。
//     ⚠️ 后果（如实写出）：`F × host ≤ 26.0 GiB`（F = 0.5 时 host ≤ 52 GiB）时下界主导 ⇒
//     结果 = F × host，**小宿主上不收紧**。这是有意的保守方向：宁可少收紧，不可把已观测的真实需求砍掉。
//
// ── 为什么实现在本文件而不是 `effective-capacity-probe.ts` ────────────────────────────────────
// 本任务声明的 Touches 里有 `effective-capacity-probe.ts`（它 `QUAY_OWN_SCOPE_PREFIXES` 那份「quay 自己
// 的 scope 前缀」和这里要数的前缀是同一组字符串，本可以是它的家）。但 `probe → runner-concurrency.ts
// → driver-runtime.ts` 是一条**已有的值导入链**（`probe:107` / `runner-concurrency.ts:21`），再加
// `driver-runtime → probe` 就闭合成**新的三节点 SCC**，而 `plugin/import-graph-baseline.json` 的
// `valueSccs` 基线是 **0**（shrink-only 棘轮）⇒ 那条路会让 import-graph-check 直接变红。故实现落在本
// 文件（anchor 侧本来就有 `readAnchorEnvelope` 这类 cgroup 读侧代码），前缀常量由**已有的两个单源**拼出
// （本文件的 `ANCHOR_UNIT_PREFIX` + Core 的 `SERVE_UNIT_PREFIX`），⛔ 不是给第三份前缀清单（硬规则 5b）。
// `full-suite-runner.ts` 与两个测试文件都从**本文件** import 这一份实现。

/** 共享宿主上「同类」的 scope 名前缀：常驻的 anchor 组与 serve 宿主。
 *  ⛔ 不含 `run-*`：那是 `systemd-run --scope` 给**一次套件**的瞬态 scope（短命、每个套件一个、
 *  与 anchor 的常驻 ceiling 不是同一类东西）。两个前缀各自取自**已有的单源**，⛔ 不新写字符串。 */
export const SHARED_HOST_SCOPE_PREFIXES: readonly string[] = [ANCHOR_UNIT_PREFIX, SERVE_UNIT_PREFIX];

/** cgroup 树遍历的最大深度（`…/user.slice/user-N.slice/user@N.service/app.slice/x.scope` = 5 层；
 *  留余量）。设界是为了「系统级 scope / 容器目录」不会让一次枚举变成无界递归。 */
export const SHARED_HOST_SCOPE_MAX_DEPTH = 8;

/** 已观测到的**真实长期峰值**（ClaudeCodeUI 侧实测，2026-10-10）：`quay-anchor-cantus-*` 存活 6 天，
 *  peak = 13.0 GiB。⛔ 这是测量值，不是凭空定的阈值；下界由它推导。 */
export const SHARED_HOST_OBSERVED_PEAK_BYTES = Math.round(13.0 * 1024 ** 3);

/** 下界 = 2 × 最大实测峰值 = 26.0 GiB —— 公式收紧时**不得**把 ceiling 压到这个数以下
 *  （理由见上面那段长注释：裸除法在 N=12 时给出 ≈5.1 GiB < 实测峰值，会杀健康 anchor）。 */
export const SHARED_HOST_MIN_CEILING_BYTES = 2 * SHARED_HOST_OBSERVED_PEAK_BYTES;

/** 同类 scope 的枚举读数。**三态**（硬规则 3b）：`count: null` = **未评估**（cgroup 根读不到），
 *  ⛔ 与 `count: 0`（读了，就是没有别的）**不共用取值**。 */
export interface SharedHostScopeReading {
  /** 宿主上活着的同类 scope 数，**不含本进程自己所在的那个**；`null` = 未评估。 */
  count: number | null;
  /** 被数到的单元名（排序后），供证据/诊断直接引用——⛔ 不是一个只有条数的黑箱。 */
  units: string[];
  /** 读不到的子树（`路径 (原因)`）。非空 ⇒ `count` 是**下界**。 */
  unreadableDirs: string[];
  /** `count === null` 时的具名原因；子树残缺时的具名说明；否则 null。 */
  reason: string | null;
}

/** 本进程所在 cgroup 的末段单元名（**瞬态单元**结尾：`.scope` 或 `.service`），读不到 / 不在瞬态单元
 *  内 ⇒ null。
 *  用来把「自己」从计数里排除：本进程若已在某个 `quay-anchor-*` 里（自刷新 / takeover 路径），
 *  它自己**不是**兄弟；`N+1` 里的那个 `+1` 就是它。
 *  ⚠️ 必须两种类型都认：anchor 自 2026-12-16 起跑在 `.service` 里，只认 `.scope` 会让它在计数里
 *  **把自己算成一个兄弟** ⇒ ceiling 少一份（N+1 变成 N+2），是静默的过度收紧。 */
export function selfCgroupUnitName(procSelfCgroup?: string | null): string | null {
  const text = procSelfCgroup === undefined ? readProcSelfCgroupText() : procSelfCgroup;
  if (text === null) return null;
  const m = /(?:^|\n)0::(\/\S*)/.exec(text);
  if (!m) return null;
  const last = m[1].split("/").filter(Boolean).pop() ?? null;
  if (last === null) return null;
  if (last.endsWith(SCOPE_UNIT_SUFFIX)) return last;
  // ⚠️ A `.service` last segment is usually NOT a transient unit of ours (`user@1000.service` is the
  // user manager that CONTAINS the tree) — so only a same-kind PREFIX makes it a candidate. Without
  // this qualifier every process on the host would read the manager unit as "its own unit" and the
  // anchor's self-exclusion would point at the wrong name (a silent off-by-one in `N+1`).
  if (last.endsWith(SERVICE_UNIT_SUFFIX) && SHARED_HOST_SCOPE_PREFIXES.some((p) => last.startsWith(p))) return last;
  return null;
}

/** 历来的导出名（`gap-anchor-envelope-probe-scope-never-appears-in-shared-host-enumeration` 起被 test 使用）。
 *  ⛔ 不是第二份实现：单源是上面的 `selfCgroupUnitName`，名字保留只为不让既有调用点漂移。 */
export const selfScopeUnitName = selfCgroupUnitName;

/** `/proc/self/cgroup` 里自己**之上**的那些 `.scope` 祖先，写成相对 cgroup 根的路径（最深的在最后）。
 *
 *  ── 为什么必须有它（实测，2026-10-16）─────────────────────────────────────────────────────────
 *  树遍历把任何 `.scope` 目录当叶子（它的子树是委派子树，不是单元）——**这在宿主上成立，在容器里不成立**。
 *  本仓库的 CI runner（`gh-runner-quay`，`--cgroupns=host` + 绑挂宿主 `/sys/fs/cgroup`）里，**整个
 *  systemd 树就嵌在一个 `.scope` 下面**：
 *      /sys/fs/cgroup/system.slice/docker-<id>.scope/user.slice/user-0.slice/user@0.service/app.slice/<unit>.scope
 *  于是遍历走到 depth 2 的 `docker-<id>.scope` 就 `continue`，**连本进程自己刚建的兄弟 scope 都看不见**
 *  （CI run 38768929572：4/4 探针 exit 0、systemd 明确回报 `Running as unit`，30 s 内一条都没进枚举；
 *  同一次枚举里别的项目（宿主层）的 18 条全在 —— 因为它们在 `user.slice/` 下、不在那个 `.scope` 里）。
 *  ⇒ **自己的祖先不是「别人的委派子树」**：`/proc/self/cgroup` 已经点名了那条链，链上的单元就是自己的
 *  同类（同一个内核、同一份内存）。⛔ 只下探**自己的**祖先：别的容器（`docker-<other>.scope`）仍是叶子。
 *  ⛔ 祖先本身**不计数**（它是自己那条链，不是 `N+1` 里的一个兄弟）。
 *
 *  读不到 / 无 `0::` 行 / 不在 scope 内 ⇒ **空数组**（退回原来的「`.scope` 即叶子」语义，⛔ 不猜）。 */
export function selfCgroupScopeAncestors(procSelfCgroup?: string | null): string[] {
  const text = procSelfCgroup === undefined ? readProcSelfCgroupText() : procSelfCgroup;
  if (text === null) return [];
  const m = /(?:^|\n)0::(\/\S*)/.exec(text);
  if (!m) return [];
  const segs = m[1].split("/").filter(Boolean);
  const out: string[] = [];
  const acc: string[] = [];
  for (let i = 0; i < segs.length - 1; i++) {
    // 末段是**自己**，不算祖先。
    acc.push(segs[i]);
    if (segs[i].endsWith(".scope")) out.push(acc.join("/"));
  }
  return out;
}

function readProcSelfCgroupText(): string | null {
  try {
    return fs.readFileSync("/proc/self/cgroup", "utf8");
  } catch {
    return null;
  }
}

/** 只读枚举宿主上活着的同类**单元**（`SHARED_HOST_SCOPE_PREFIXES`，`.scope` 与 `.service` 两种），
 *  **跨用户**——共享宿主上别人的
 *  uid 也在跑 quay，只数自己那份会少算一半（实测本机 4 个 uid 各有 anchor）。`/sys/fs/cgroup` 的
 *  `user.slice/user-<uid>.slice/user@<uid>.service/app.slice` 目录对其他 uid 是可读的，故不需要特权。
 *
 *  ⚠️ 两种单元类型都要数：anchor 自 2026-12-16 起是 `quay-anchor-*.service`，只数 `.scope` 会让
 *  **每一个生产 anchor 都从共享宿主计数里消失** ⇒ N 恒为 0 ⇒ 各项目回到「0.5 × host」的互相超配
 *  （正是这条机制存在的理由）。`.service` 只在**命中前缀**时才算作单元叶子；其余 `.service`（如
 *  `user@1000.service`）仍照旧向下遍历，否则整棵 systemd 树都会走不到。
 *
 *  Fail-open（硬规则 3b）：cgroup 根都读不到（非 Linux / 无 cgroup v2 / 无权限）⇒ `count: null` +
 *  **具名原因**，调用方回退到项目盲的共享比例（`SCOPE_ENVELOPE_HOST_FRACTION`；⛔ 不拒绝运行、⛔ 不要求
 *  任何外部配置存在）。
 *  子树读不到 ⇒ 仍给 `count`，但 `reason` 说明它是**下界**：少数的方向是「ceiling 更松」，⛔ 永远不会
 *  因为读不到而**多收紧**。
 *  ⛔ 一个 scope 目录内的子 cgroup 是它的委派子树（不是单元），故不再向下走——**唯一例外是
 *  `selfCgroupScopeAncestors` 命中的那条链**（自己在容器里时整棵 systemd 树都嵌在祖先 `.scope` 下，
 *  见那个函数的 why；不加这一条时探针 scope 结构上永远进不了枚举）。 */
export function listSharedHostScopes(
  opts: {
    /** 测试缝：cgroup 根。缺省 `/sys/fs/cgroup`。 */
    cgroupRoot?: string;
    /** 测试缝：`/proc/self/cgroup` 的**原文**。缺省读它；`null` = 已知读不到。 */
    procSelfCgroup?: string | null;
    /** 测试缝：自己所在的单元名（排除用）。缺省从 `procSelfCgroup` 推导。 */
    ownUnit?: string | null;
    /** 测试缝：要数的前缀。缺省 `SHARED_HOST_SCOPE_PREFIXES`。 */
    prefixes?: readonly string[];
    /** 测试缝：最大遍历深度。缺省 `SHARED_HOST_SCOPE_MAX_DEPTH`。 */
    maxDepth?: number;
  } = {},
): SharedHostScopeReading {
  const root = opts.cgroupRoot ?? "/sys/fs/cgroup";
  const prefixes = opts.prefixes ?? SHARED_HOST_SCOPE_PREFIXES;
  const maxDepth = opts.maxDepth ?? SHARED_HOST_SCOPE_MAX_DEPTH;
  const ownUnit = opts.ownUnit !== undefined ? opts.ownUnit : selfScopeUnitName(opts.procSelfCgroup);
  // 自己那条链上的 `.scope` 祖先是**唯一**要下探的 scope 目录（见上面注释 / `selfCgroupScopeAncestors`）。
  const ownAncestors = new Set(selfCgroupScopeAncestors(opts.procSelfCgroup));

  const units: string[] = [];
  const unreadableDirs: string[] = [];
  let rootError: string | null = null;

  /** `rel` = 从 `root` 起算的相对路径（祖先判定用它，⛔ 不用绝对路径——`cgroupRoot` 是可注入的测试缝）。
   *
   *  ⛔ 本 walker 有意**不上收** fs-walk.ts#walkFiles（`.quay/routine-findings.jsonl` finding
   *  `hand-rolled-directory-walkers`，routine `semantic-dedup-scan`，runId
   *  `semantic-dedup-scan-1794127147981` 的第 7 处，处置=留在原地）。骨架相同，但这里要的两条
   *  语义 walkFiles 结构上给不了：①它**记录目录本身**（`.scope` 单元是目录，`walkFiles` 只产出
   *  非目录项）；②它**上报读不到的目录**（`unreadableDirs` / `rootError`，带 errno 文本），而
   *  `walkFiles` 按设计吞掉 readdir 失败。把②交给"吞掉失败"的遍历，正是硬规则 3b 的形态：读不到
   *  会与"读到了、一个都没有"同形 ⇒ `count: 0`。要收上来的话必须先给 walkFiles 加一个【目录项 +
   *  按目录回报失败】的选项，那是给一个调用方加的第二套协议，不是共享骨架。 */
  const walk = (dir: string, depth: number, rel: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch (e) {
      const msg = `${dir} (${e instanceof Error ? e.message : String(e)})`;
      if (dir === root) rootError = msg;
      else unreadableDirs.push(msg);
      return;
    }
    for (const ent of entries) {
      if (!ent.isDirectory()) continue;
      const name = ent.name;
      const childRel = rel === "" ? name : `${rel}/${name}`;
      // A `.scope` is ALWAYS a unit leaf (its subdirectories are a delegated subtree). A `.service`
      // is a unit leaf ONLY when it carries one of our prefixes — the rest (`user@1000.service`,
      // `dbus.service`, …) must keep being traversed, or every anchor nested under them disappears
      // from the count (the regression this file's header comment measures).
      const isScopedUnit = name.endsWith(SCOPE_UNIT_SUFFIX);
      const isOurServiceUnit = name.endsWith(SERVICE_UNIT_SUFFIX) && prefixes.some((p) => name.startsWith(p));
      if (isScopedUnit || isOurServiceUnit) {
        if (ownAncestors.has(childRel)) {
          // 自己的祖先：不是「别人的委派子树」，继续下行；⛔ 也不把它算成一个兄弟——它是自己那条链。
          if (depth + 1 > maxDepth) continue;
          walk(path.join(dir, name), depth + 1, childRel);
          continue;
        }
        if (name !== ownUnit && prefixes.some((p) => name.startsWith(p))) units.push(name);
        continue;
      }
      if (depth + 1 > maxDepth) continue;
      walk(path.join(dir, name), depth + 1, childRel);
    }
  };
  walk(root, 0, "");

  // ⛔ 根都读不到 ⇒ **未评估**（一个独立取值），⛔ 不是 `count: 0`。
  if (rootError !== null) {
    return {
      count: null,
      units: [],
      unreadableDirs,
      reason: `cannot enumerate the cgroup root — ${rootError}; the live same-kind scope count was NOT evaluated`,
    };
  }
  units.sort();
  return {
    count: units.length,
    units,
    unreadableDirs,
    reason:
      unreadableDirs.length === 0
        ? null
        : `${unreadableDirs.length} subtree(s) could not be read (${unreadableDirs.join("; ")}) — the count is a LOWER BOUND (fewer siblings ⇒ a LOOSER ceiling, never a tighter one)`,
  };
}

/** 共享宿主公式的**出处**（`gap-suite-memory-policy-provenance-0-5-comment-drift`）：把 ceiling 的每一个
 *  加数都摊开，使读证据的人能分辨「按 N 个同类 scope 分摊收紧」与「项目盲比例本来就是绑定项」——
 *  **⛔ 不是靠反算最终字节数**（反算得到的是一个看起来像测量值的数，硬规则 3b）。
 *
 *  为什么必须有它：在同一台 8 GiB 有效总量的机器上，`siblingScopeCount = 25` 的最终 ceiling 与
 *  `siblingScopeCount = null`（未评估）**逐字节相同**（都是 4 GiB = 项目盲值）。只看 `chosenBytes` 与
 *  `rule` 的读者会把「分摊生效了但被 project-blind 挡住」误读成「分摊没生效/没评估」。`bindingTerm`
 *  就是那个独立的取值。 */
export interface SharedHostCeilingProvenance {
  /** 公式用的宿主有效总量（字节）；`null` = 读不出/不合法 ⇒ 公式**未评估**（缺值 ≠ 0）。 */
  effectiveTotalMemBytes: number | null;
  /** `defaultScopeMemoryMax(effectiveTotal, baseFraction)` = 项目盲上界（已页对齐）；未评估 ⇒ null。 */
  projectBlindBytes: number | null;
  /** 实际进入公式的同类 scope 数（已归一化为 ≥ 0 的整数）；`null` = **未评估**，⛔ 不是 0。 */
  siblingScopeCount: number | null;
  /** `floor(effectiveTotal / (N+1))` —— 裸分摊值；未评估 ⇒ null。 */
  splitBytes: number | null;
  /** 绝对值下界 `SHARED_HOST_MIN_CEILING_BYTES`；未评估 ⇒ null。 */
  floorBytes: number | null;
  /** `max(split, floor)` —— `min` 的候选；未评估 ⇒ null。 */
  candidateBytes: number | null;
  /** 最终（已页对齐）ceiling；未评估 ⇒ null。 */
  chosenBytes: number | null;
  /** **哪一个加数决定了结果**：`"project-blind"` = `min` 选了项目盲值（含「分摊没收紧」与「计数未评估」
   *  两支）；`"split"` = 裸分摊值高于下界且低于项目盲值；`"floor"` = 下界主导；未评估 ⇒ null。 */
  bindingTerm: "project-blind" | "split" | "floor" | null;
  /** 未评估/边界情形的具名原因；正常评估时为 null。 */
  reason: string | null;
}

/** `sharedHostCeilingBytes` 的**加数出处**（ONE implementation，硬规则 5b：ceiling 函数本身由本函数导出，
 *  ⛔ 不是两条各算一遍的公式）。纯函数（宿主字节数 / 计数全可注入）⇒ 两个注入宿主必得两个不同的读数
 *  （硬规则 4）。 */
export function sharedHostCeilingProvenance(
  totalmemBytes: number,
  siblingScopeCount: number | null,
  baseFraction: number = SCOPE_ENVELOPE_HOST_FRACTION,
): SharedHostCeilingProvenance {
  const totalEvaluated = Number.isFinite(totalmemBytes) && totalmemBytes > 0;
  if (!totalEvaluated) {
    // ⛔ 一个独立的"未评估"取值，不与「算出来是 0/一页」共用输出（硬规则 3b）。
    return {
      effectiveTotalMemBytes: null,
      projectBlindBytes: null,
      siblingScopeCount,
      splitBytes: null,
      floorBytes: null,
      candidateBytes: null,
      chosenBytes: null,
      bindingTerm: null,
      reason: `the effective host total (${String(totalmemBytes)}) is not a positive finite byte count — the shared-host formula was NOT evaluated`,
    };
  }
  const projectBlind = Number(defaultScopeMemoryMax(totalmemBytes, baseFraction));
  const evaluated = {
    effectiveTotalMemBytes: totalmemBytes,
    projectBlindBytes: projectBlind,
    floorBytes: SHARED_HOST_MIN_CEILING_BYTES,
    reason: null,
  };
  if (siblingScopeCount === null) {
    return {
      ...evaluated,
      siblingScopeCount: null,
      splitBytes: null,
      candidateBytes: null,
      chosenBytes: projectBlind,
      bindingTerm: "project-blind",
      reason:
        "the live same-kind scope count was NOT evaluated — the project-blind fraction applies byte-for-byte " +
        "(this is ⛔ NOT 'zero siblings'; the two cases are indistinguishable from the byte count alone)",
    };
  }
  const n = Number.isFinite(siblingScopeCount) && siblingScopeCount > 0 ? Math.floor(siblingScopeCount) : 0;
  const split = Math.floor(totalmemBytes / (n + 1));
  const candidate = Math.max(split, SHARED_HOST_MIN_CEILING_BYTES);
  // 页对齐复用同一实现（`defaultScopeMemoryMax(x, 1)` = pageAlign(floor(x))）——⛔ 不自带第二份对齐逻辑。
  const chosen = Number(defaultScopeMemoryMax(Math.min(projectBlind, candidate), 1));
  // `>=`：`candidate === projectBlind` 时 `min` 的取值就是项目盲值 ⇒ 说「项目盲绑定」才是真话。
  const bindingTerm = candidate >= projectBlind ? "project-blind" : split >= SHARED_HOST_MIN_CEILING_BYTES ? "split" : "floor";
  return {
    ...evaluated,
    siblingScopeCount: n,
    splitBytes: split,
    candidateBytes: candidate,
    chosenBytes: chosen,
    bindingTerm,
    reason:
      bindingTerm === "project-blind" && n <= 1 / baseFraction - 1
        ? `N=${n} is at or below the critical point (N ≤ 1/F − 1) — the split cannot tighten, so the ceiling is byte-identical to the project-blind value`
        : null,
  };
}

/** 本 scope 可用的内存 ceiling（字节，**已页对齐**）——共享宿主感知的那条公式（见上面长注释）。
 *
 *  `siblingScopeCount`：`null` = **未评估** ⇒ 返回原来的项目盲值 `defaultScopeMemoryMax(total, F)`
 *  （**逐字节**等于改动前的值，⛔ 不是「约等于」）；`host/(N+1) ≥ F × host`（⟺ `N ≤ 1/F − 1`，F = 0.5
 *  ⇒ `N ≤ 1`）时 `min` 让结果同样**逐字节**等于旧值（临界点，见上）；越过临界点才真正收紧，并止于
 *  `SHARED_HOST_MIN_CEILING_BYTES`。⚠️ 阈值随 F 移动——⛔ 不要把 `N ≤ 3` 之类的旧临界点抄回来。
 *  ⛔ 纯函数（宿主字节数 / 计数全可注入）⇒ 两个注入宿主必得两个不同的值（硬规则 4）。
 *  逐加数的出处由 `sharedHostCeilingProvenance` 给出（同一个实现，⛔ 不是第二份公式）。 */
export function sharedHostCeilingBytes(
  totalmemBytes: number,
  siblingScopeCount: number | null,
  baseFraction: number = SCOPE_ENVELOPE_HOST_FRACTION,
): number {
  const provenance = sharedHostCeilingProvenance(totalmemBytes, siblingScopeCount, baseFraction);
  if (provenance.chosenBytes !== null) return provenance.chosenBytes;
  // 宿主总量不合法：**保留改动前的退化取值**（`defaultScopeMemoryMax(0) = 一页`）——出处里它记成
  // 独立的"未评估"，⛔ 不是把这个 0 当成一个测量值（硬规则 3b/6）。
  const total = Number.isFinite(totalmemBytes) && totalmemBytes > 0 ? totalmemBytes : 0;
  return Number(defaultScopeMemoryMax(total, baseFraction));
}

/** 上式的**分数**形态，供证据/日志直接引用「算出来的分数值」。
 *
 *  ⛔ 未评估 ⇒ 原样返回 `baseFraction`（与 `sharedHostCeilingBytes` 的 fail-open 一致）。
 *  ⛔ 而**收紧没生效**时（最终 ceiling **逐字节等于**项目盲值，含 `N ≤ 1/F − 1` 的临界区）也返回
 *  `baseFraction` —— 那**正是**当时生效的规则：能产生它的比例就是 `baseFraction` 本身。判据用**字节
 *  相等**（⛔ 不是 `bindingTerm`：两者在页对齐窗口上可能差一页）。若在这里回算 `pageAlign(...)/total`，
 *  得到的是一个略小于 `baseFraction` 的「看起来像测量值的数」，把「规则没变」显示成「规则变了一点点」
 *  （硬规则 3b）。 */
export function sharedHostEnvelopeFraction(
  totalmemBytes: number,
  siblingScopeCount: number | null,
  baseFraction: number = SCOPE_ENVELOPE_HOST_FRACTION,
): number {
  if (siblingScopeCount === null) return baseFraction;
  const total = Number.isFinite(totalmemBytes) && totalmemBytes > 0 ? totalmemBytes : 0;
  if (total === 0) return baseFraction;
  const provenance = sharedHostCeilingProvenance(total, siblingScopeCount, baseFraction);
  if (provenance.chosenBytes === null) return baseFraction;
  // Byte comparison (⛔ not `bindingTerm`): the two can differ by a single page-alignment window, and
  // the byte-level rule is exactly the pre-provenance behaviour a caller may rely on.
  if (provenance.projectBlindBytes !== null && provenance.chosenBytes === provenance.projectBlindBytes) return baseFraction;
  return provenance.chosenBytes / total;
}

/** 起一个 anchor 子进程（detached，setsid 等价）。返回 {pid, error}。⛔ 不继承调用者 stdout/stderr。
 *
 *  自 2026-09-25 起：可用时**包在 `systemd-run --user --scope` 里**起（见上面那段长注释；实测原地 exec
 *  ⇒ pid 语义不变）。systemd-run 不可用 ⇒ **回退为原行为**，但把独立取值 `envelope: "none"` + 具名原因
 *  写进 anchor 日志（硬规则 3b：⛔ 不静默地假装有包络）。
 *
 *  ── `takeoverPid`：**不停机交换内核**的手工配方（⛔ 无 CLI verb，是内部原语）────────────────────
 *  (gap-driver-stop-kind-worker-message-does-not-name-drain-or-takeover-handoff；
 *   2026-10-13 现场：要换掉一个**活着**的 anchor 进程，而 `stop`/`restart --kind worker` 到不了——
 *   常驻 worker 环只要有 ready 活就永远不把控制权交回停机检查点，见 `workerStopUnreachableNote`)。
 *
 *  这是唯一一条在 anchor 存活时完成内核交接的路径；`drain` 与 `stop` 都到不了这里（前者只挡新派发，
 *  后者要求循环先收尾）。配方三步：
 *    ① 记下旧 anchor 的 pid：`<root>/.quay/anchor.pid`（或 `quay driver status`）；
 *    ② 起接管者，把旧 pid 交给它：`spawnAnchor(root, { takeoverPid: <旧 pid> })`
 *       —— 等价于手写 `node --experimental-strip-types driver-anchor.ts __anchor --root <root> --takeover <旧 pid>`；
 *    ③ 对旧 anchor 直接发 SIGTERM：`kill -TERM <旧 pid>`。
 *
 *  等待语义由**接管者**负责，⛔ 不是「旧进程必须立刻死」：接管者会一直等到 `takeoverPid` 退出才真正
 *  起循环（driver-anchor.ts 的 takeover 分支；旧进程还活时**绝不**起第二份 loop），超预算只把这次交接
 *  标成异常（`takeover-abandoned` / `.quay/anchor-takeover.json`）并**继续等**（D3：放弃不是终态）。
 *  ⇒ ②③ 之间没有必须抢占的窗口，⛔ 不是竞态配方。 */
export function spawnAnchor(
  root: string,
  opts: { logFile?: string; takeoverPid?: number | null } = {},
): { pid: number | null; error: string | null } {
  const sibling = preferredAnchorKernel();
  if (!sibling) return { pid: null, error: `driver-anchor module not found next to driver-runtime (${path.dirname(kernelSelfPath())})` };
  const anchorLog = opts.logFile ?? anchorPaths(root).logFile;
  fs.mkdirSync(path.dirname(anchorLog), { recursive: true });
  let fd: number;
  try {
    fd = fs.openSync(anchorLog, "a");
  } catch {
    return { pid: null, error: `cannot open anchor log ${anchorLog}` };
  }
  const innerArgs = [
    process.execPath,
    ...(sibling.stripTypes ? ["--experimental-strip-types"] : []),
    sibling.path,
    "__anchor",
    "--root",
    root,
  ];
  if (opts.takeoverPid) innerArgs.push("--takeover", String(opts.takeoverPid));
  const res = resolveAnchorEnvelope({ root });
  // envelope 读数是**启动者的声明**（内核读不到「上限由谁决定」），经 env 交给 anchor 去发布（Plan 步 2）；
  // ⛔ memoryMax 本身**不**走这条——它由 anchor 从 cgroup 文件读（硬规则 4b）。
  const childEnv: NodeJS.ProcessEnv = res.source ? { ...process.env, [ANCHOR_ENVELOPE_SOURCE_ENV]: res.source } : process.env;
  // ⚠️ SERVICE 臂**不继承** `systemd-run` 客户端的 env（实测 2026-12-16：探针单元只看到 user manager 的
  // 19 个变量，父进程 `export` 的那个不在）⇒ 生产 anchor 会静默丢掉 QUAY_DRIVER_SYSTEMD_RUN_LIMITS /
  // QUAY_ANCHOR_ENVELOPE_SOURCE / 子进程要用的 PATH。`serviceEnvArgs` 是唯一那份转发实现（纯函数），
  // 这里只消费它的报告；⛔ 传不进去的变量名必须被写进日志，不许静默丢。
  const envForwarding = serviceEnvArgs(childEnv);
  const args = anchorLaunchArgv(innerArgs, res, {
    logFile: anchorLog,
    env: childEnv,
    sameDir: true,
  });
  // 共享宿主那一步的出处必须与 ceiling 同行落痕：读这份日志的人要能分辨「按 N 个同类 scope 收紧过」
  // 与「没数成、退回项目盲的共享比例」（硬规则 3b——两者若同形，「收紧没生效」就永远看不见）。
  const sharedHostNote =
    res.siblingScopeCount === null
      ? `shared-host: sibling count NOT evaluated (${res.siblingScopeReason ?? "reason not recorded"}) — project-blind fraction`
      : `shared-host: ${res.siblingScopeCount} live sibling scope(s) counted`;
  const restartNote =
    res.restart === null ? "" : ` restart=${res.restart.policy} restartSec=${res.restart.sec}`;
  const envNote =
    res.envelope !== "service" ? ""
    : envForwarding.dropped.length === 0 ? ` env: ${envForwarding.args.length / 2} variable(s) forwarded`
    : ` env: ${envForwarding.args.length / 2} forwarded, ${envForwarding.dropped.length} NOT carried (${envForwarding.dropped.join("; ")})`;
  try {
    fs.writeSync(
      fd,
      res.envelope !== "none"
        ? `driver-runtime: anchor envelope: unit=${res.unit} type=${res.unitType} memoryMax=${res.memoryMax ?? "(unset — env explicitly unlimited)"} source=${res.source}${restartNote}${envNote} (${sharedHostNote})\n`
        : `driver-runtime: anchor envelope: none — ${res.reason} (${sharedHostNote})\n`,
    );
  } catch { /* 日志写失败不致命 */ }
  const child = spawn(args[0], args.slice(1), { detached: true, stdio: ["ignore", fd, fd], env: childEnv });
  child.unref();
  // ── PID SEMANTICS CHANGED WITH THE UNIT TYPE (硬规则 4b / AC3) ──────────────────────────────
  // `--scope` exec'd the anchor IN PLACE, so `child.pid` WAS the anchor. `--unit=…service` FORKS:
  // `child.pid` is the short-lived `systemd-run` launcher, and the anchor is the unit's `MainPID`.
  // ⛔ Returning `child.pid` on the service arm would make every downstream liveness check
  // (`startKindViaAnchor`'s `pidAlive(anchorPid)`, the self-refresh `replacement pid=… alive`
  // check) judge a process that exits within milliseconds — a false-red immediately after a
  // healthy start, and a false-green against the wrong process for `anchor.pid`.
  return resolveAnchorSpawnPid({
    envelope: res.envelope,
    unit: res.unit,
    childPid: child.pid ?? null,
    lookupMainPid: (unit) => readAnchorUnitMainPid(unit),
  });
}

/** Parse `systemctl show -p MainPID` output. Returns null for 0/absent (systemd reports `MainPID=0`
 *  for a unit that has no main process — 「读不到主进程」, ⛔ never folded into a pid). */
export function parseSystemdMainPid(stdout: string): number | null {
  const m = /(?:^|\n)MainPID=(\d+)\s*(?:\n|$)/.exec(stdout);
  if (!m) return null;
  const pid = Number(m[1]);
  return Number.isFinite(pid) && pid > 0 ? pid : null;
}

/** The unit's `MainPID`, with a BOUNDED wait (the unit takes a moment to start after `systemd-run`
 *  returns; `--collect` + a fast-failing anchor means it can also never appear).
 *
 *  Three-valued: `{pid, reason: null}` = read it; `{pid: null, reason}` = could NOT be read, with the
 *  last raw reading in the reason. ⛔ Never returns a pid it did not read. */
export function readAnchorUnitMainPid(
  unit: string,
  opts: {
    attempts?: number;
    intervalMs?: number;
    /** Test seam: the systemctl invocation. Default = a real `systemctl --user show … -p MainPID`. */
    run?: (argv: string[]) => string | null;
  } = {},
): { pid: number | null; reason: string | null } {
  const attempts = opts.attempts ?? 50;
  const intervalMs = opts.intervalMs ?? 100;
  const run =
    opts.run ??
    ((argv: string[]): string | null => {
      try {
        return execFileSync(argv[0], argv.slice(1), { encoding: "utf8", timeout: 5_000 });
      } catch {
        return null;
      }
    });
  let last = "";
  for (let i = 0; i < attempts; i++) {
    const out = run([SYSTEMD_SYSTEMCTL_BIN, "--user", "show", unit, "-p", "MainPID"]);
    if (out !== null) {
      last = out.trim();
      const pid = parseSystemdMainPid(out);
      if (pid !== null) return { pid, reason: null };
    }
    sleepSync(intervalMs);
  }
  return {
    pid: null,
    reason: `${unit} has no readable MainPID after ${attempts * intervalMs}ms (last reading: ${last || "<none>"}) — ⛔ not falling back to the launcher pid`,
  };
}

/** 同步睡 ms（不引入依赖：`Atomics.wait` 在一个永不 notify 的 SharedArrayBuffer 上就是最干净的做法）。 */
function sleepSync(ms: number): void {
  if (ms <= 0) return;
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** The pid the caller should treat as "the anchor". **The one place the service/scope difference is
 *  decided** — a test's mutation control swaps `lookupMainPid(unit).pid` for `childPid` and the
 *  MainPID case must go red.
 *
 *  · `"service"` ⇒ the unit's `MainPID` (forked: `childPid` is the launcher, ⛔ never the anchor).
 *  · `"scope"`/`"none"` ⇒ `childPid` (in-place exec / bare spawn: `child.pid` IS the anchor).
 *  Unix ⇒ a `"service"` whose MainPID could not be read returns `{pid: null, error}` — ⛔ never a
 *  pid-shaped fallback that would make a dead anchor look alive. */
export function resolveAnchorSpawnPid(input: {
  envelope: "scope" | "service" | "none";
  unit: string | null;
  childPid: number | null;
  lookupMainPid?: (unit: string) => { pid: number | null; reason: string | null };
}): { pid: number | null; error: string | null } {
  if (input.envelope !== "service") {
    return { pid: input.childPid, error: input.childPid ? null : "spawn returned no pid" };
  }
  if (!input.unit) return { pid: null, error: "service envelope resolved without a unit name — cannot read MainPID" };
  const lookup = input.lookupMainPid ?? ((unit: string) => readAnchorUnitMainPid(unit));
  const reading = lookup(input.unit);
  if (reading.pid === null) {
    return { pid: null, error: `anchor service ${input.unit} started but its MainPID was not readable — ${reading.reason ?? "reason not recorded"}` };
  }
  return { pid: reading.pid, error: null };
}

// ── Layer 0 · 判停（stopCondition，SPEC §2.1 共同不变式：halt ∧ resourceGate）──────────────────────
// 两 driver 的派发环起新 worker/晋升前逐轮读：halt 优先（终态，latch）；其次 resource-gate WAIT（瞬时，
// ⛔ 不 latch——gap-worker-driver-stopreason-latch-permanent-stop：WAIT 名字含 WAIT，负载高恰因在飞
// worker 在跑、worker 结束负载降但闸再没被读 = 自我锁死反馈环）。

/** 判停结果。terminal=true ⇒ 终态（mcp-halt），latch 后停止起新派发、在飞跑完才退出；terminal=false
 *  ⇒ 瞬时 WAIT（resource-gate-wait），本轮不派、下一轮重读，⛔ 不 latch。 */
export interface StopConditionResult {
  stop: boolean;
  reason: string | null;
  terminal: boolean;
}

/** 构造一个 kind 的判停函数（halt 经 kind 控制态文件读；resource-gate 与 worker 共用同一份实现）。 */
export function makeStopCondition(
  root: string,
  kind: DriverKind,
  resourceGateArgv: string[] | null = null,
): () => StopConditionResult {
  const spec = DRIVER_KINDS[kind];
  const controlRel = path.posix.join(".quay", spec.controlFile);
  return () => {
    if (isHalted(root, process.env, controlRel)) {
      return {
        stop: true,
        reason: `mcp-halt (control state halted — no new dispatch; in-flight workers untouched)`,
        terminal: true,
      };
    }
    const rg = resourceGateCheck(root, resourceGateArgv);
    if (!rg.go) return { stop: true, reason: `resource-gate-wait: ${rg.reason}`, terminal: false };
    return { stop: false, reason: null, terminal: false };
  };
}

// ── Layer 0 · 心跳（heartbeat，AC138-3：无条件每轮写一条 round 记录）───────────────────────────────
// round 心跳与 outcome 分工：outcome 只在任务真完成时写，池空时 outcome 停更会被 status 的 last_record_ts
// 误读为「死亡」；round 每轮无条件写一条作 liveness 直接量。⛔ 一条 append 的单一实现，两 driver 共用。

/** 把一条已序列化的 round 记录追加写入文件（mkdir -p + appendFileSync，一行一 JSON，⛔ 不截断不覆盖）。 */
export function appendHeartbeatLine(file: string, record: Record<string, unknown>): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify(record) + "\n", "utf8");
  return file;
}

// ── Layer 0 · 出站通知（notify，SPEC §2.3：driver → manager，send-to-session own-child）──────────────
// driver 进程不是 Claude Code 会话、无 SendMessage 工具可调，必须走进程间通信。own-child 模式
// （--pid <manager-pid> --token <childToken>）由 manager 把自己的 childToken 交给启动的子进程——不是伪造
// 身份。⛔ 本函数是【接口】，具体消息形态/频率由 AC146「显式承接者」落地方设计；AC151 只落地能力。

/** 通知 manager 一次（fire-and-forget：send-to-session 写 socket 返回 0 字节、无 ack）。返回是否
 *  spawn 成功（连上+写成功 = ok；⛔ 不代表对方真收到）。 */
export function notifyManager(opts: {
  root: string;
  pid: number;
  token: string;
  message: string;
}): { ok: boolean; error: string | null } {
  const sibling = resolveKernelSibling("send-to-session.ts");
  if (!sibling) {
    return { ok: false, error: "send-to-session.ts not resolvable from the kernel's install location (third-party install missing the shipped bundle)" };
  }
  const argv = [
    process.execPath,
    ...(sibling.stripTypes ? ["--experimental-strip-types"] : []),
    sibling.path,
    "--pid",
    String(opts.pid),
    "--token",
    opts.token,
    opts.message,
  ];
  try {
    const r = spawnSync(argv[0], argv.slice(1), {
      encoding: "utf8",
      timeout: 10_000,
      stdio: ["ignore", "pipe", "ignore"],
    });
    if (r.error || r.status !== 0) {
      return { ok: false, error: r.error ? String(r.error.message || r.error) : `send-to-session exited ${r.status}` };
    }
    return { ok: true, error: null };
  } catch (e) {
    return { ok: false, error: e && typeof e === "object" && "message" in e ? String(e.message) : String(e) };
  }
}

// ── Layer 0 · profile（launchArgv，AC140 单一构造点：LLM 调用配置解析）──────────────────────────────
// 驱动 LLM spawn 的 argv 构造：调用点只说【语义 kind】（role ∈ task-worker | selector | fix-worker），
// 由 L2 policy（profile-policy.ts loadProfiles + resolveRole）解析成 L1 profile（launcher / model /
// --bare / -n / env），再在此【单一构造点】出 argv（L3 gap-driver-binding-semantic-kind-to-profile）。
// ⛔ 不再 `bash quay-launch.sh <role> -p <prompt>`——那会把 kind→profile 解析交给 bash 里的第二份实现
// （python3+jq，且不套 L2 的主备回退/加载校验/继承去重）。quay-launch.sh 保留给非驱动路径
// （manager/outer/inner 长驻会话，经 manager-start.sh / session-bootstrap.sh 直接调用）。

/** 空格分隔 argv 切分（⛔ 无 shell 元字符 / 引号；用于覆盖命令与默认 claude -p）。
 *  单一实现（routine semantic-dedup-scan finding `splitArgs-isNonNegInt-trio`，runId
 *  semantic-dedup-scan-1791733865369）：suite-driver / quality-gate-driver 从这里 import 并
 *  re-export，⛔ 不再各带一份 byte-identical 副本。 */
export function splitArgs(cmd: string): string[] {
  return cmd.trim().split(/\s+/).filter(Boolean);
}

/** settings 文件选取：`<root>/.claude/launch.settings.json`（dev-tree 优先）→ `<root>/plugin/.claude/
 *  launch.settings.json`（出厂 fallback，同 quay-launch.sh 的手法）。两处都不存在 ⇒ 抛错（fail-closed）。 */
function pickSettingsFile(root: string): string {
  const devTree = path.join(root, ".claude", "launch.settings.json");
  if (fs.existsSync(devTree)) return devTree;
  const shipped = path.join(resolveKernelPluginRoot(), ".claude", "launch.settings.json");
  if (fs.existsSync(shipped)) return shipped;
  throw new Error(`launch settings file not found (checked ${devTree} and ${shipped})`);
}

/** 拼 `--settings` 参数：把 profile.unset（取消继承，删除 settings env 键）+ resolved 的 env（profile.env
 *  + role.env）合并到 settings 文件 env 之上。无 unset 且无 env ⇒ 直接用文件路径（可读、逐字可查）；
 *  否则合并成 JSON 字符串传给 --settings（--settings 接受 file-or-json，复刻 quay-launch.sh 语义）。 */
function launchSettingsArg(root: string, config: ProfilesConfig, kind: string, resolvedEnv: Record<string, string>): string {
  const settingsFile = pickSettingsFile(root);
  const settings = JSON.parse(fs.readFileSync(settingsFile, "utf8"));
  const roleSpec = config.roles?.[kind];
  const profileSpec = roleSpec ? config.profiles?.[roleSpec.profile] : undefined;
  const unset = profileSpec?.unset ?? [];
  const env: Record<string, string> = { ...(settings.env ?? {}) };
  for (const k of unset) delete env[k];
  Object.assign(env, resolvedEnv);
  const needsJson = unset.length > 0 || Object.keys(resolvedEnv).length > 0;
  return needsJson ? JSON.stringify({ ...settings, env }) : settingsFile;
}

/** `launchArgv` 的可选缝。全部缺省 ⇒ 生产行为（读真实 profiles.yml / 真实配置根）。 */
export interface LaunchArgvOpts {
  /** MCP 配置根覆盖（测试缝，AC7）：`null` = 显式「解析不出」⇒ 不追加任何 mcp flag；
   *  缺省（undefined）⇒ 生产路径（env 缝 / 真实 `~/.claude*`）。⛔ 用 undefined vs null 区分
   *  「没传」与「传了、结论是不可用」——两者动作相同但成因不同，测试要能分别钉住。 */
  mcpRoots?: McpConfigRoots | null;
  /** 把 prompt 从 argv 移出（`-p` 留空，prompt 由调用方经 runAsync 的 stdinData 写入）。
   *  为什么存在：prompt 作为**单个 argv 元素**时受 Linux `MAX_ARG_STRLEN`（128 KiB）限制，
   *  超过即 `spawn E2BIG`——meta-driver 的 readings JSON 已实测到 1.28 MB
   *  （gap-launchargv-prompt-in-argv-exceeds-max-arg-strlen）。
   *  缺省 false ⇒ 既有调用点 argv **逐字不变**（只有真正超限的调用点才开）。 */
  promptViaStdin?: boolean;
}

/** LLM 调用配置解析单一构造点（role ∈ task-worker | selector | fix-worker）。经 L2 policy 解析
 *  语义 kind → profile，再出 argv。profile 缺失 / 非法 ⇒ loadProfiles 抛错（fail-closed，⛔ 不静默）。
 *
 *  MCP 黑名单（gap-worker-mcp-blacklist-strict-config）：若该 role 声明了非空 `mcpBlacklist`，
 *  枚举当前实际配置的 MCP server、减去黑名单，追加 `--strict-mcp-config --mcp-config <inline json>`。
 *  ⛔ 解析不出（读不懂输入）⇒ 一个 flag 都不加（回退原样派发）——这是资源优化，不是正确性闸。
 *  空黑名单（如 outer）⇒ 逐字不变的 argv（AC1 负控制：共享 profile 不连坐）。 */
export function launchArgv(role: string, prompt: string, root: string, opts: LaunchArgvOpts = {}): string[] {
  const config = loadProfiles(root); // L2：读 + 校验 profiles.yml（加载校验 AC2）
  const resolved = resolveRole(config, role); // L2：kind → profile（主备回退 / 继承去重）
  if (!resolved.launcher || !resolved.name) {
    throw new Error(`role "${role}" resolves an empty launcher/name — check .quay/profiles.yml`);
  }
  const argv = [resolved.launcher, "--settings", launchSettingsArg(root, config, role, resolved.env)];
  if (config.excludeDynamicSystemPromptSections === true) argv.push("--exclude-dynamic-system-prompt-sections");
  if (config.promptSuggestions === false) argv.push("--prompt-suggestions", "false");
  if (resolved.model) argv.push("--model", resolved.model);
  if (resolved.bare) argv.push("--bare");
  // permissionMode / effort（gap-role-profile-permissionmode-effort-declaration-and-provenance）：
  // 只在**该 role 解析出非 null 值**时追加 ⇒ 未声明的 role argv 与改动前逐字一致（DoD：缺省行为不变，
  // `launch.settings.json` 的 `permissions.defaultMode` 继续生效）。
  // ⚠️ 位置必须在下面 `-n <name> -p <prompt>` 之前：prompt 恒是 argv 的最后一个元素（worker-driver
  //   的续做 prompt 与测试都依赖这条不变量）。
  // ⚠️ 这两个标志面向 **claude 二进制本身**，不面向代理/wrapper。**实测（2026-10-15）`claude-fjdac`
  //   确实逐字转发**（它以 `exec claude "$@"` 结尾）：`--permission-mode bogusmode` ⇒ claude 自己报
  //   `error: option '--permission-mode <mode>' argument 'bogusmode' is invalid. Allowed choices are …`
  //   且 exit 1；`--effort bogus` ⇒ `Warning: Unknown --effort value …` 且 **exit 0**。
  //   故此处如实追加。对**不转发**的 launcher，本函数仍追加（声明是声明），诊断路径 =
  //   `runEnvironmentSmoke`（它经同一个 `launchArgv` 构造 argv ⇒ 一个不认这两个标志的 launcher 会把
  //   "unknown option"/invalid 打在输出里 ⇒ 冒烟把原文粘进 `EnvironmentSmokeResult.output`，
  //   ⛔ 不是「静默当成生效了」）。
  //   🔴 但冒烟**抓不到**「effort 拼错」这一类：CLI 对它是 warn + 降级 + exit 0（见上），冒烟因此报
  //   `pass`。这类静默降级的**唯一** fail-closed 闸是 `validateProfiles` 的封闭枚举（加载时拒）
  //   —— 两处合用才覆盖全部失败形态，⛔ 谁都不能省。
  if (resolved.permissionMode) argv.push("--permission-mode", resolved.permissionMode);
  if (resolved.effort) argv.push("--effort", resolved.effort);
  if (resolved.mcpBlacklist.length > 0) {
    const roots = opts.mcpRoots !== undefined ? opts.mcpRoots : rootsFromEnv([root], process.env, resolveKernelPluginRoot());
    if (roots) argv.push(...mcpConfigArgvSuffix(resolved.mcpBlacklist, roots));
  }
  // promptViaStdin ⇒ `-p` 不带值（prompt 由调用方写 stdin）；缺省仍是 `-p <prompt>`，逐字不变。
  if (opts.promptViaStdin === true) argv.push("-n", resolved.name, "-p");
  else argv.push("-n", resolved.name, "-p", prompt);
  return argv;
}

// ── 派发配置 provenance（gap-role-profile-permissionmode-effort-declaration-and-provenance AC4）─────
// WHY：`.quay/worker-outcome.jsonl` 的全部字段里此前**没有** model / launcher / permissionMode / effort，
// 也没有「实际拼出的 argv」与「会话 transcript 里的真实 model 名」——只有 `session_id`，要外部关联才查得到。
// 于是「我声明了 X」与「实际跑的是 Y」之间没有任何载体，「声明被代理忽略」这类**静默降级**与「一切正常」
// 同形（硬规则 3b/4b）。本段是把这两半接上的那一层：一条记录里同时给出声明值、**哪一层**决定了它、
// 真实 argv，以及 transcript 读回的**真实** model。
//
// 🔴 alias ≠ 真实模型（本任务的核心区分）：`--model v4.1flash` 是我们**请求**的名字（alias），会话
// transcript 里 assistant 记录的 `message.model` 是服务端**实际**返回的名字（本例 `deepseek-flash`）。
// 两者⛔ 不得合并成一个字段——合并之后「alias 写错了/网关换了底层模型」这两种完全不同的故障就同形了。

/** 本次 spawn 的 argv 由哪一层产生（AC4 的「CLI 参数层」覆盖来源）。
 *   - `launchArgv`  —— 缺省：经 profile-policy 解析 role → profile 拼出（配置层）；
 *   - `cli-exact`   —— 调用方 `--worker-cmd-exact` 逐字覆盖（CLI 参数层，⛔ 不经 profile 解析）；
 *   - `cli-prefix`  —— 调用方 `--worker-cmd` 前缀 + prompt（CLI 参数层）。 */
export type ArgvSource = "launchArgv" | "cli-exact" | "cli-prefix";

/** 一条派发的配置 provenance（落进 worker 落地记录的 `provenance` 键）。 */
export interface DispatchProvenance {
  /** 语义 kind（task-worker / selector / fix-worker / …）。 */
  role: string;
  /** 该 role 引用的 profile 名（⛔ 不是 role 名——溯源要能顺着它找到声明点）。 */
  profile: string;
  /** 配置层解析出的声明值（`argv_source !== "launchArgv"` 时与实际 argv 不同源，两半都记）。 */
  declared: {
    launcher: string;
    model: string | null;
    permissionMode: string | null;
    effort: string | null;
  };
  /** 每个字段**由哪一层**决定（role / profile / extends / fallback / default）。 */
  override_source: { launcher: ValueSource; model: ValueSource; permissionMode: ValueSource; effort: ValueSource };
  /** `override_source` 为 profile/extends 时点名实际声明它的 profile（其余 ⇒ null）。 */
  override_via: { launcher: string | null; model: string | null; permissionMode: string | null; effort: string | null };
  /** 本次 argv 的产生层（配置层 vs CLI 参数层）。 */
  argv_source: ArgvSource;
  /** **实际传给子进程**的 argv（⛔ 不是从配置推导的**应有** argv）。 */
  argv: string[];
  /** `argv` 中被省略的 prompt 元素的字节数（≤ 阈值时该元素原样保留 ⇒ 0）。⛔ 省略是**显式**的，
   *  不是静默截断——见 `PROVENANCE_ARGV_PROMPT_MAX_BYTES`。 */
  argv_prompt_elided_bytes: number;
  /** **argv 里的 model**（= 启动标志的 model 名 = alias）。⛔ 与 `model_real` 分开两个字段。 */
  model_alias: string | null;
  /** 会话 transcript 里 assistant 记录读出的**真实** model 名（本项目实测 `deepseek-flash`）。
   *  null = 未评估（无 session id / transcript 未落盘 / 读不懂）——⛔ 不是「与 alias 相同」。 */
  model_real: string | null;
  /** `model_real` 的读取面（transcript 绝对路径 + 命中的记录类型）。读不出 ⇒ null（硬规则 6）。 */
  model_real_from: { transcript: string; record_type: string } | null;
  /** `model_real` 读不出时的**人读原因**（⛔ 不是空字符串——「没读到」与「读到了空值」必须可分）。 */
  model_real_unavailable: string | null;
}

/** provenance 里 argv 的 prompt 元素超过此字节数 ⇒ 用 `<prompt:N bytes>` 占位（**并记 N**）。
 *  为什么省略：worker 的 prompt 是一整份任务体（实测数十 KB），而 `worker-outcome.jsonl` 被多个消费者
 *  **整文件读**（fan-in-queueing-model / duration-report / slot-refill）——逐条塞进完整 prompt 会让该台账
 *  膨胀数倍，换来的却是与「调用配置」无关的内容。省略只作用于**最后一个 prompt 元素**，其余逐字保留，
 *  且 N 落在 `argv_prompt_elided_bytes` ⇒ 读者知道被省了多少，⛔ 不是静默截断（硬规则 3b）。 */
export const PROVENANCE_ARGV_PROMPT_MAX_BYTES = 512;

/** 把 argv 里最后一个超长元素（worker prompt）换成显式占位符，返回 [argv, 被省略的字节数]。 */
function elideArgvPrompt(argv: readonly string[]): { argv: string[]; elided: number } {
  const last = argv[argv.length - 1];
  if (argv.length === 0 || typeof last !== "string" || Buffer.byteLength(last, "utf8") <= PROVENANCE_ARGV_PROMPT_MAX_BYTES) {
    return { argv: [...argv], elided: 0 };
  }
  const n = Buffer.byteLength(last, "utf8");
  return { argv: [...argv.slice(0, -1), `<prompt:${n} bytes>`], elided: n };
}

/** `~/.claude/projects/<mangled-cwd>/` —— Claude Code 的会话 transcript 目录（cwd 里 `/`→`-`，前置 `-`）。 */
function projectTranscriptDir(cwd: string): string {
  return path.join(os.homedir(), ".claude", "projects", "-" + cwd.replace(/\//g, "-"));
}

/** 定位该 session 的 transcript 文件。先按 spawn 的 cwd 推 slug（快路径），推不出再逐个扫
 *  `~/.claude/projects` 下的 slug 目录（worker 可能在别的 cwd 下起会话）。
 *  ⛔ 找不到 ⇒ null（⛔ 不猜路径）。 */
export function findTranscriptFile(sessionId: string, cwd: string): string | null {
  if (!sessionId) return null;
  const direct = path.join(projectTranscriptDir(cwd), `${sessionId}.jsonl`);
  if (fs.existsSync(direct)) return direct;
  const base = path.join(os.homedir(), ".claude", "projects");
  let entries: string[];
  try {
    entries = fs.readdirSync(base);
  } catch {
    return null;
  }
  for (const e of entries) {
    const p = path.join(base, e, `${sessionId}.jsonl`);
    if (fs.existsSync(p)) return p;
  }
  return null;
}

/** 从会话 transcript 读出**真实被服务的 model 名**与读不出的原因（AC4 的右半边）。
 *  判定面 = `type:"assistant"` 记录的 `message.model`（服务端实际返回的那个名字）——⛔ 不读
 *  `type:"api-request"` 的 `params.model`，那正是我们**请求**的 alias，拿它当「真实模型」就是自证
 *  （硬规则 4：恒等式不是测量）。
 *
 *  取**最后一条** assistant 记录：一次会话里网关可能换过底层模型（回退/路由），最后一条是本次会话
 *  结束时的实际值；同时返回 `record_type` 让读者知道读的是哪个面（⛔ 不给一个无出处的裸字符串）。 */
export function readTranscriptRealModel(
  sessionId: string | null | undefined,
  cwd: string,
): { model: string | null; from: { transcript: string; record_type: string } | null; unavailable: string | null } {
  if (!sessionId) return { model: null, from: null, unavailable: "no session id (worker never started a session)" };
  const file = findTranscriptFile(sessionId, cwd);
  if (!file) return { model: null, from: null, unavailable: `transcript not found for session ${sessionId}` };
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { model: null, from: null, unavailable: `transcript unreadable: ${e instanceof Error ? e.message : String(e)}` };
  }
  let seenAssistant = false;
  let model: string | null = null;
  for (const line of text.split("\n")) {
    const t = line.trim();
    if (!t) continue;
    let rec: { type?: unknown; message?: { model?: unknown } };
    try {
      rec = JSON.parse(t);
    } catch {
      continue;
    }
    if (rec.type !== "assistant") continue;
    seenAssistant = true;
    const m = rec.message?.model;
    if (typeof m === "string" && m) model = m; // 末条胜出（会话中途换模型 ⇒ 读结束时的实际值）
  }
  if (!seenAssistant) return { model: null, from: null, unavailable: `no assistant record in transcript ${file}` };
  if (model === null) return { model: null, from: null, unavailable: `assistant records carry no message.model in ${file}` };
  return { model, from: { transcript: file, record_type: "assistant.message.model" }, unavailable: null };
}

/** 构造一条派发 provenance（AC4）。`argv` 必须是**实际要 spawn 的那一份**（含调用方追加的
 *  `--session-id`），⛔ 不是配置层的应有值——本函数从它身上**读**实际生效的 model/permissionMode/effort，
 *  而不是把解析值抄一遍（两者在 CLI 参数层覆盖时会分叉，正是要能看出来）。
 *  profile 解析失败（profiles.yml 缺失/非法）⇒ 抛（fail-closed，与 launchArgv 同）；调用方决定是否降级。 */
export function dispatchProvenance(
  role: string,
  root: string,
  argv: readonly string[],
  opts: { argvSource?: ArgvSource; sessionId?: string | null; cwd?: string } = {},
): DispatchProvenance {
  const config = loadProfiles(root);
  const p = readRoleProvenance(config, role);
  const { argv: recordedArgv, elided } = elideArgvPrompt(argv);
  const real = readTranscriptRealModel(opts.sessionId ?? null, opts.cwd ?? root);
  return {
    role: p.role,
    profile: p.profile,
    declared: {
      launcher: p.fields.launcher.value ?? "",
      model: p.fields.model.value,
      permissionMode: p.fields.permissionMode.value,
      effort: p.fields.effort.value,
    },
    override_source: {
      launcher: p.fields.launcher.source,
      model: p.fields.model.source,
      permissionMode: p.fields.permissionMode.source,
      effort: p.fields.effort.source,
    },
    override_via: {
      launcher: p.fields.launcher.via,
      model: p.fields.model.via,
      permissionMode: p.fields.permissionMode.via,
      effort: p.fields.effort.via,
    },
    // CLI 参数层覆盖时 argv 不是配置层产生的 ⇒ 如实标注（⛔ 不谎称它是 launchArgv 的产物）。
    argv_source: opts.argvSource ?? "launchArgv",
    argv: recordedArgv,
    argv_prompt_elided_bytes: elided,
    // 从【实际 argv】读，⛔ 不从 declared 读——`--model` 没被追加时这里就是 null（硬规则 6）。
    model_alias: flagValue(recordedArgv, "--model") ?? null,
    model_real: real.model,
    model_real_from: real.from,
    model_real_unavailable: real.unavailable,
  };
}

// ── 环境级（environment-fatal）签名：launcher/model 解析结果【必然导致所有 worker 同样失败】的字面形态 ──
// 为什么这份表住在 Layer 0（driver-runtime）而不是 worker-driver：**两个消费方必须共用同一份清单**——
// ① 本文件的启动冒烟 `runEnvironmentSmoke`（起循环【之前】就拒绝一个坏环境）；② worker-driver 的快速
// 死亡分类器（循环【之中】发现环境级故障 ⇒ 停 driver 而不是逐个 park 任务）。而 worker-driver **已经**
// 从本文件 import（stopCondition 等），反向 import 会造出一个新的 value SCC（import-graph-check 是
// shrink-only 棘轮，基线 valueSccs=0 ⇒ 直接红）。把表放在【被依赖的那一侧】是唯一不造环的单一真相源。
// 生产实例 → `gap-worker-quick-death-environment-fatal-halts-driver`（claudecodeui 2026-09-20）。
//
// ⛔ 宁窄勿宽（硬规则 2 按位置判定）：每条签名都配一条【不命中】的反例，由测试逐条双向断言——过宽的
// 签名必然在它自己的反例上命中，所以这份表能对自己的「过宽」取假。

/** 环境级签名的一条匹配规则。`example`/`counterexample` 是机器可读的正反例（测试逐条断言）。 */
export interface EnvFatalSignature {
  /** 签名名（人读标识，落进停机原因）；⛔ 不是匹配面本身。 */
  name: string;
  /** 匹配规则。⛔ 用正则而非裸子串：`401` 这类短数字裸子串会命中 `wall_clock_ms=4012`。 */
  re: RegExp;
  /** 一条【命中】该签名的真实文本形态（第一手样本或同族字面形态）。 */
  example: string;
  /** 一条【不命中】该签名的反例——必须「看起来像」但结构上不同形。 */
  counterexample: string;
}

/** 环境级签名表（见上方「为什么住在 Layer 0」）。 */
export const ENVIRONMENT_FATAL_SIGNATURES: readonly EnvFatalSignature[] = [
  {
    name: "model_not_found",
    re: /model_not_found/i,
    example:
      'API Error: 404 {"type":"error","error":{"type":"not_found_error","message":"model: v4.1flash"}} (model_not_found)',
    counterexample: "worker exited with code 1",
  },
  {
    name: "auth-401",
    // ⛔ 裸 `401` 太宽（`wall_clock_ms=4012` 会命中）⇒ 必须带 HTTP 错误语境。
    re: /api error:\s*(401|403)\b/i,
    example: 'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
    counterexample: "worker exited with code 4012",
  },
  {
    name: "invalid-x-api-key",
    re: /invalid\s+x-api-key/i,
    example: 'API Error: 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
    counterexample: "x-api-key header accepted by gateway",
  },
  {
    name: "authentication_error",
    re: /authentication_error/i,
    example: '{"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"}}',
    counterexample: "worker exited with code 1",
  },
  {
    name: "launcher-enoent",
    // ⛔ 裸 `ENOENT` 太宽（`ENOENT: no such file or directory, open 'tasks/x.md'` 是任务自身缺陷的常见
    // 形态）⇒ 只认「spawn 一个可执行文件」那一种 node 错误形态。
    re: /spawn\s+\S+\s+enoent/i,
    example: "Error: spawn claude-fjdac ENOENT",
    counterexample: "ENOENT: no such file or directory, open 'tasks/gap-x.md'",
  },
  {
    name: "dns-unresolvable",
    re: /could not resolve host/i,
    example: "curl: (6) Could not resolve host: api.anthropic.com",
    counterexample: "resolved host api.anthropic.com → 160.79.104.10",
  },
];

/** 环境级签名匹配结果：命中的签名名 + 【原文摘录】（停机原因与载体要附的「签名原文」）。 */
export interface EnvFatalMatch {
  signature: string;
  /** 命中处的原文（截断到一行）。⛔ 理论上可为 null（跨行正则命中而非单行），调用方须容忍。 */
  evidence: string | null;
}

/** 在一段文本里找第一条命中的环境级签名（纯函数，⛔ 不读文件、⛔ 不看进程、⛔ 不调模型）。
 *  返回 null = 【没命中】（硬规则 3：不与「命中某条」同形）。 */
export function matchEnvironmentFatalSignature(text: string | null | undefined): EnvFatalMatch | null {
  if (typeof text !== "string" || text.trim().length === 0) return null;
  for (const sig of ENVIRONMENT_FATAL_SIGNATURES) {
    if (!sig.re.test(text)) continue;
    let evidence: string | null = null;
    for (const line of text.split("\n")) {
      if (line.trim().length === 0) continue;
      if (sig.re.test(line)) { evidence = line.trim().slice(0, 400); break; }
    }
    if (evidence == null) {
      const first = text.split("\n").map((l) => l.trim()).find((l) => l.length > 0);
      evidence = first != null ? first.slice(0, 400) : null;
    }
    return { signature: sig.name, evidence };
  }
  return null;
}

// ── Layer 0 · 环境冒烟（`quay driver start --kind worker` 起循环【之前】的拒绝闸）─────────────────

/** 冒烟调用用的最小 prompt（⛔ 不是任务 prompt——它只问「这个 launcher+model 现在能不能通」）。 */
export const ENVIRONMENT_SMOKE_PROMPT = "Reply with exactly: ok";
/** 冒烟调用预算（ms）。机制常量（一次最小往返的上界），⛔ 不读宿主规格。 */
export const ENVIRONMENT_SMOKE_TIMEOUT_MS = 120_000;

/** 环境冒烟结果【四态】（⛔ 两两不同形，硬规则 3/3b）：
 *   - "pass"                    —— launcher+model 解析得出，冒烟退出 0。
 *   - "refused"                 —— 命中环境级签名（含 launcher 根本起不来）⇒ 调用方拒绝启动。
 *   - "failed-non-environment"  —— 跑了、非零退出/超时/起不来，但【没有】环境级签名（如瞬时限流）
 *                                  ⇒ 只告警不拒启（拒启会把一次限流变成「起不了 driver」，而限流正是
 *                                  驱动自己该退避处理的态）。
 *   - "not-evaluated"           —— 连冒烟 argv 都构不出（profiles.yml 缺失/非法 ⇒ 解析不出 launcher/
 *                                  model）⇒ 如实报「未评估」，⛔ 不与 "pass" 同形（硬规则 3b：读不懂 ≠ 合格）。 */
export type EnvironmentSmokeVerdict = "pass" | "refused" | "failed-non-environment" | "not-evaluated";

/** 一次环境冒烟的结果（verdict + 人读原因 + 命中签名 + 输出尾部）。 */
export interface EnvironmentSmokeResult {
  verdict: EnvironmentSmokeVerdict;
  reason: string;
  signature: string | null;
  /** 冒烟输出的尾部（供人/载体读）。⛔ 未评估 ⇒ 空串（没跑就没输出）。 */
  output: string;
}

/** 用【解析出的 launcher + model】做一次最小调用，回答「这个环境现在能不能跑 worker」。
 *  判定面 = 子进程的 stderr+stdout+spawn 错误（⛔ 不看退出码单独下结论：launcher 可能把 404 打在
 *  输出里却 exit 0）。**失败即拒绝**只留给环境级签名与「起不来」；其余失败只告警（见四态注释）。 */
export async function runEnvironmentSmoke(
  root: string,
  opts: { timeoutMs?: number; role?: string } = {},
): Promise<EnvironmentSmokeResult> {
  let argv: string[];
  try {
    argv = launchArgv(opts.role ?? "task-worker", ENVIRONMENT_SMOKE_PROMPT, root);
  } catch (e) {
    // 解析不出 launcher/model ⇒ 没有可比对的对象。⛔ 不伪装成 pass。
    return { verdict: "not-evaluated", reason: `profile resolution failed: ${e instanceof Error ? e.message : String(e)}`, signature: null, output: "" };
  }
  const r = await runAsync(argv, { timeoutMs: opts.timeoutMs ?? ENVIRONMENT_SMOKE_TIMEOUT_MS, collectStderr: true });
  const spawnErr = r.error ? String(r.error.message ?? r.error) : "";
  const combined = [r.stderr, r.stdout, spawnErr].filter((s) => s.length > 0).join("\n");
  const match = matchEnvironmentFatalSignature(combined);
  if (match != null) {
    const ev = match.evidence ?? combined.slice(-400);
    return { verdict: "refused", reason: `environment-fatal signature "${match.signature}": ${ev}`, signature: match.signature, output: combined.slice(-4000) };
  }
  if (r.error) {
    return { verdict: "failed-non-environment", reason: `smoke call could not run: ${spawnErr}`, signature: null, output: combined.slice(-4000) };
  }
  if (r.status !== 0) {
    return { verdict: "failed-non-environment", reason: `smoke call exited ${r.status} without an environment-fatal signature`, signature: null, output: combined.slice(-4000) };
  }
  return { verdict: "pass", reason: "smoke call exited 0", signature: null, output: combined.slice(-4000) };
}

// ── Layer 0 · 异步 spawn 原语（runAsync，SPEC §5.7：循环体用 spawnSync 会冻住协调地板）──────────────

/** `runAsync` 因调用方 `signal` 取消而 settle 的那个错误的 `name`（**结构化**标记）。
 *  ⛔ 消费方必须用 `isRunAsyncAborted` 判定，⛔ 不许匹配 message 文本（硬规则 2：改一个措辞就会让
 *  判据静默失效）。与 `spawnModelCall` 的取消支同一份语义（那边把 `STOPPED_MID_ROUND` 写进 message
 *  供人读，这里把机器判定收进 `name`）。 */
export const RUN_ASYNC_ABORT_ERROR_NAME = "RunAsyncAbortedBySignal";

/** 这个 `runAsync` 错误是否来自调用方的**取消信号**（唯一判定入口）。 */
export const isRunAsyncAborted = (e: unknown): boolean =>
  typeof e === "object" && e !== null && (e as { name?: unknown }).name === RUN_ASYNC_ABORT_ERROR_NAME;

/** 异步 spawn（spawn 而非 spawnSync）：不阻塞事件循环，child exit 本身是一个唤醒源。collectStderr=true
 *  时捕获 stderr；缺省 stderr 丢弃。timeoutMs 到期 ⇒ 杀 child 并 resolve error；timeoutMs=Infinity
 *  ⇒ 无超时（unbounded，child exit/error 是唯一唤醒）——正确性锁的排队等待用（死持有者由调用侧的
 *  watchdog 兜底，不靠此处 SIGKILL）。永不 throw。
 *
 *  `killGraceMs`（缺省 0 = 既有行为逐字不变）：>0 时超时先发 SIGTERM，宽限到期再 SIGKILL，并等 child
 *  真正 close 才 settle。给「杀之前还能自己收尾」的子进程用（goal-store 写路径持有 withFileLock，
 *  硬 SIGKILL 会留下 `goals/<id>.lock` 挡住 fan-in ff——
 *  gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks）。
 *  ⛔ 无论宽限与否，settle 的 error 恒是超时错误（超时不因「SIGTERM 后恰好退出 0」而被读成成功）。
 *
 *  返回值带 `pid`（child 进程号，spawn 失败时 null）：调用方据此**只删自己杀掉的那个 child 留下的
 *  锁**（锁文件内容 = 持锁 pid；凭 pid 相等才删，⛔ 不删别人此刻持有的锁）。
 *
 *  `signal`（缺省 `undefined` ⇒ 与从前逐字相同）：调用方的**协作式取消**。`abort()` ⇒ 在飞的 child
 *  立刻 SIGKILL，settle 的 `error` 是 `RUN_ASYNC_ABORT_ERROR_NAME`（用 `isRunAsyncAborted` 判定）。
 *  WHY 必须在这一层：子进程 pid 只有本函数拿得到，调用方**结构上无法**取消一个已经在飞的 spawn
 *  ⇒ 「下一个可中断边界」只能等它自己跑完（gap-meta-metaroundoptions：meta 轮的语义半实测
 *  134–175s、最长 >900s，而停机宽限 5s ⇒ 落在语义半的停机**必然**把整轮变成 abandoned 存根）。 */
export async function runAsync(
  argv: string[],
  opts: { timeoutMs: number; collectStderr?: boolean; stdinData?: string; killGraceMs?: number; signal?: AbortSignal } = { timeoutMs: 120_000 },
): Promise<{ status: number | null; stdout: string; stderr: string; error: Error | null; pid: number | null }> {
  const { timeoutMs, collectStderr = false, stdinData, killGraceMs = 0, signal } = opts;
  // 取消信号（gap-meta-metaroundoptions）：常驻循环请求停机时 `abort()` ⇒ **在飞的子进程立刻 SIGKILL**，
  // 而不是等它自己跑完。缺省 `undefined` ⇒ 与从前逐字相同（手动调用 / `--once` 都不传它）。
  // ⛔ 已停机就**不 spawn**（建了立刻收掉只是多一次 fork/exec）；⛔ 不用 SIGTERM+宽限——停机要的是
  // **有界**延迟，宽限期是调用方（`stopGraceMs`）的事，不在这里再叠一层无界等待。
  // ⛔ 错误对象**惰性**构造：`runAsync` 是热路径（87 个调用点），无条件 `new Error` 会为每一次
  // spawn 付一次栈捕获的成本，而绝大多数调用点压根不传 signal。
  const abortError = (): Error => {
    const e = new Error(`stopped-mid-round: spawn aborted by the caller's cancel signal (SIGKILL): ${argv[0]}`);
    e.name = RUN_ASYNC_ABORT_ERROR_NAME;
    return e;
  };
  if (signal?.aborted === true) {
    return { status: null, stdout: "", stderr: "", error: abortError(), pid: null };
  }
  return new Promise((resolve) => {
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(argv[0], argv.slice(1), {
        // stdinData 缺省 ⇒ "ignore"，与既有行为逐字一致；给了才开 pipe 并写入后 end。
        // （gap-launchargv-prompt-in-argv-exceeds-max-arg-strlen：prompt 作为单个 argv 元素会撞
        // Linux 的 MAX_ARG_STRLEN=128KiB 单参数上限 ⇒ spawn E2BIG。走 stdin 是那条路的上限之外的传输面。）
        stdio: [stdinData === undefined ? "ignore" : "pipe", "pipe", collectStderr ? "pipe" : "ignore"],
      });
    } catch (e) {
      resolve({ status: null, stdout: "", stderr: "", error: e as Error, pid: null });
      return;
    }
    const pid = typeof child.pid === "number" ? child.pid : null;
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timedOut = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let graceTimer: ReturnType<typeof setTimeout> | null = null;
    const timeoutError = new Error(`spawn timeout after ${timeoutMs}ms (SIGKILL): ${argv[0]}`);
    let onAbort: (() => void) | null = null;
    const clearTimers = () => {
      if (timer) clearTimeout(timer);
      if (graceTimer) clearTimeout(graceTimer);
    };
    const finish = (status: number | null, error: Error | null) => {
      if (settled) return;
      settled = true;
      clearTimers();
      // ⛔ 监听器必须摘掉：常驻循环每个例程轮复用**同一个** AbortSignal，遗留监听器会把它变成
      // 一个无界增长的集合（且每个都是对已结算 promise 的调用）。
      if (signal && onAbort) signal.removeEventListener("abort", onAbort);
      resolve({ status, stdout, stderr, error, pid });
    };
    // 取消支：立刻 SIGKILL 并**立刻** settle（⛔ 不等 child close——那会把有权延迟重新变成无界的）。
    // 与超时支的区别只在「谁要求停」：两者都不因「刚好杀在退出前」而被读成成功。
    if (signal) {
      onAbort = () => {
        try { child.kill("SIGKILL"); } catch { /* already gone */ }
        finish(null, abortError());
      };
      signal.addEventListener("abort", onAbort, { once: true });
    }
    // ⛔ setTimeout(…, Infinity) 会被 Node 压到 1ms ⇒ 立即 SIGKILL（把「无超时」错当「立即超时」）。
    // Infinity 显式 = 不设 timer（unbounded）；有限值仍照旧 SIGKILL。child close/error 是唯一唤醒源。
    if (Number.isFinite(timeoutMs)) {
      timer = setTimeout(() => {
        timedOut = true;
        if (killGraceMs > 0) {
          // SIGTERM 先行（给「没被阻塞住」的子进程一次自己收尾的机会），宽限到期再 SIGKILL。
          // settle 由 child 的 close 事件驱动（SIGKILL 后必然 close）——故这里 ⛔ 不立即 finish。
          try { child.kill("SIGTERM"); } catch { /* already gone */ }
          graceTimer = setTimeout(() => {
            try { child.kill("SIGKILL"); } catch { /* already gone */ }
          }, killGraceMs);
        } else {
          try { child.kill("SIGKILL"); } catch { /* already gone */ }
          finish(null, timeoutError);
        }
      }, timeoutMs);
    }
    if (stdinData !== undefined && child.stdin) {
      // 写失败（子进程已退出/EPIPE）不算致命：child.on("error"/"close") 仍会 settle。
      child.stdin.on("error", () => { /* ignored — the child's own exit decides the outcome */ });
      child.stdin.end(stdinData);
    }
    child.stdout?.on("data", (d) => { stdout += d; });
    if (child.stderr) child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (e) => finish(null, e));
    // timedOut ⇒ 报超时错误（不是「信号杀掉的非零退出」）；否则照实报退出码/信号。
    child.on("close", (code) => (timedOut ? finish(null, timeoutError) : finish(code, null)));
  });
}

// ── Layer 0 · liveness（gap-resident-driver-stable-carrier-liveness AC2/AC3：死亡告警）────────────────
// 检测并报告 driver/supervisor 的死亡：pid 文件指向【已不存在的 pid】是死亡的直接量（⛔ 载体停更 ≠
// 一切正常）。复用本 kernel 的 pid 记账（单一真相源），⛔ 不在驱动里重写存活判定。

/** liveness 检查的 wall-clock 上限（spawnSync timeout，毫秒）。轻量（kill -0 判定），远小于 round。 */
export const LIVENESS_CHECK_TIMEOUT_MS = 10_000;

/** 单轮 liveness 检查结果。checked=false ⇒ 未查成（脚本缺失 / spawn 失败 / 输出不可解析）——「未评估」，
 *  ⛔ 不是「健康」（硬规则 3b）。deaths=null + checked=true ⇒ 查过且健康；deaths 非空 ⇒ 查过且检出死亡。 */
export interface LivenessResult {
  checked: boolean;
  deaths: string | null;
  running: boolean;
}

/** 缺省 liveness 检查命令：复用本 kernel 的 liveness 子命令（单一真相源）。kind 是驱动文件身份
 *  （worker-driver.ts 恒 worker；promotion-driver.ts 恒 promotion，同函数传不同 kind）。 */
export function defaultLivenessCheckArgv(root: string, kind: DriverKind): string[] {
  return [process.execPath, "--experimental-strip-types", kernelSelfPath(), "liveness", "--kind", kind, "--root", root, "--json"];
}

/** liveness 告警日志（ok / DEATH）单一落点：livenessForKind（外部子命令）与 livenessInProcess
 *  （常驻循环 in-process 缺省）共用，⛔ 不各写一遍。 */
function writeLivenessLog(root: string, kind: DriverKind, deaths: string[], supervisorPid: number | null, driverPid: number | null): void {
  const st = statePaths(root, kind);
  if (deaths.length > 0) {
    appendLog(
      st.livenessLog,
      `${ts()} liveness: DEATH deaths=${deaths.join(",")} kind=${kind} supervisor_pid=${supervisorPid ?? "none"} driver_pid=${driverPid ?? "none"}`,
    );
  } else {
    appendLog(
      st.livenessLog,
      `${ts()} liveness: ok kind=${kind} supervisor_pid=${supervisorPid ?? "none"} driver_pid=${driverPid ?? "none"}`,
    );
  }
}

/** 常驻循环的缺省（cmd=null）in-process liveness：aliveness() 单一真相源 + 写 liveness 告警日志。
 *  ⛔ 不 spawn `node … driver-runtime.ts liveness`——那个子命令每轮加载整个 kernel + resolveMainRoot
 *  （spawnSync git worktree list），16-way 桶负载下把常驻循环拖到 5000ms waitFor 超时（gap-ac151
 *  RED：worker-driver.test.mjs 5 测全 waitFor 超时）。in-process 无 spawn 失败路径 ⇒ checked=true 恒成立
 *  （「查过」；deaths 空 = 健康，deaths 非空 = 检出死亡——与外部版 checked/deaths 语义一致）。 */
export function livenessInProcess(root: string, kind: DriverKind): LivenessResult {
  const a = aliveness(root, kind);
  writeLivenessLog(root, kind, a.deaths, a.supervisorPid, a.driverPid);
  return { checked: true, deaths: a.deaths.length > 0 ? a.deaths.join(",") : null, running: a.running };
}

/** 跑一次 liveness 检查。cmd 覆盖命令（测试缝）⇒ spawn；缺省（cmd=null）⇒ in-process
 *  livenessInProcess（⛔ 不 spawn 重进程）。 */
export function runLivenessCheck(root: string, kind: DriverKind, cmd: string[] | null = null): LivenessResult {
  if (cmd === null) return livenessInProcess(root, kind);
  const argv = cmd;
  try {
    const r = spawnSync(argv[0], argv.slice(1), {
      encoding: "utf8", timeout: LIVENESS_CHECK_TIMEOUT_MS, maxBuffer: 1024 * 1024,
      stdio: ["ignore", "pipe", "ignore"],
    });
    if (r.error || r.status === null) return { checked: false, deaths: null, running: false };
    const j = JSON.parse(String(r.stdout ?? "").trim());
    const deaths = j && typeof j.deaths === "string" && j.deaths !== "none" && j.deaths !== "" ? String(j.deaths) : null;
    return { checked: true, deaths, running: !!j.running };
  } catch {
    return { checked: false, deaths: null, running: false };
  }
}

/** runLivenessCheck 的异步版（常驻循环体用——⛔ spawnSync 会冻住协调地板）。缺省（cmd=null）⇒
 *  in-process livenessInProcess（同步，无 spawn）；cmd 覆盖 ⇒ 异步 spawn。 */
export async function runLivenessCheckAsync(
  root: string,
  kind: DriverKind,
  cmd: string[] | null = null,
): Promise<LivenessResult> {
  if (cmd === null) return livenessInProcess(root, kind);
  const argv = cmd;
  const r = await runAsync(argv, { timeoutMs: LIVENESS_CHECK_TIMEOUT_MS });
  if (r.error || r.status === null) return { checked: false, deaths: null, running: false };
  try {
    const j = JSON.parse(r.stdout.trim());
    const deaths = j && typeof j.deaths === "string" && j.deaths !== "none" && j.deaths !== "" ? String(j.deaths) : null;
    return { checked: true, deaths, running: !!j.running };
  } catch {
    return { checked: false, deaths: null, running: false };
  }
}

// ── Layer 1a · task-processing（source / select / filters / act / verify / outcome）────────────────
// 任务处理型 kind（promotion / worker）的共享面。⛔ Layer 2（kind）保留的部分：候选池的参数（promotion
// vs worker 语义不同）、单任务实际动作、select 策略、outcome 字段语义——那些在 kind 自己的 .ts 里。

/** Layer 1a 的例程契约：source 参数化 + 共享 filters/verify，kind 自供 act/select/outcome 语义。 */
export interface TaskProcessingSpec {
  /** source：候选池取可行集（kind 参数化 ready-pool-check 语义）。 */
  source(root: string, inFlight: string[], cap: number): Promise<{ ready: string[]; pool: number; criterionMet: boolean; error: string | null }>;
  /** filters：可组合谓词列表（单一实现，driver-filters）。 */
  filters: readonly { name: string }[];
  /** verify：独立复核（driver-result，单一实现）。 */
  verify: typeof verifyIndependently;
}

/** Fisher–Yates 打散（Layer 1a · select：候选顺序打散后交 selector，避免每次都看到同一顺序）。 */
export function shuffle<T>(arr: readonly T[]): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** 缺省 ready-pool-check 命令（Layer 1a · source 的缺省承载）。脚本路径锚在本 kernel 自身安装位置
 *  （⛔ 非 root —— AC-203），--root 仍指向目标 workspace root。 */
export function defaultReadyPoolArgv(root: string, inFlight: string[], cap: number): string[] {
  const sibling = resolveKernelSibling("ready-pool-check.ts");
  const scriptArgs = sibling
    ? (sibling.stripTypes ? ["--experimental-strip-types", sibling.path] : [sibling.path])
    : ["--experimental-strip-types", path.join(resolveKernelScriptsDir(), "ready-pool-check.ts")];
  const argv = ["node", ...scriptArgs, "--root", root, "--cap", String(cap), "--json"];
  if (inFlight.length > 0) argv.push("--in-flight", inFlight.join(","));
  return argv;
}

/** 调 ready-pool-check 取可行集（Layer 1a · source）。解析失败/非零退出 ⇒ fail-closed 空池（硬规则 3b）。 */
export async function readyPoolCheck(
  root: string,
  cmd: string[] | null,
  inFlight: string[],
  cap: number,
): Promise<{ ready: string[]; pool: number; criterionMet: boolean; error: string | null }> {
  const argv = cmd ?? defaultReadyPoolArgv(root, inFlight, cap);
  const r = await runAsync(argv, { timeoutMs: 120_000 });
  if (r.error || r.status !== 0) {
    const msg = r.error ? String(r.error.message || r.error) : `ready-pool-check exited ${r.status}`;
    return { ready: [], pool: 0, criterionMet: false, error: msg };
  }
  try {
    const j = JSON.parse(r.stdout.trim());
    const ready = Array.isArray(j.ready) ? j.ready.filter((x: unknown) => typeof x === "string") : [];
    return {
      ready,
      pool: typeof j.pool === "number" ? j.pool : ready.length,
      criterionMet: !!j.criterion_met,
      error: null,
    };
  } catch {
    return { ready: [], pool: 0, criterionMet: false, error: "unparseable ready-pool-check output" };
  }
}

/** 缺省 selector worker 命令（Layer 1a · select 的 LLM 语义选择）。 */
export function defaultSelectorArgv(candidateIds: string[], root: string): string[] {
  const prompt = [
    `You are the resident task selector for the quay worker driver (SPEC §5 阶段 4 — AC129).`,
    `Candidate task ids (ready pool, in-flight subtracted, order shuffled): ${candidateIds.join(", ")}.`,
    `Before choosing, read orchestration/dispatch-preference.md — its 覆盖段 carries the current priority (manager-maintained). Honor it unless a candidate is structurally ineligible (Touches conflict / unmet deps). If no candidate matches the override priority, fall back to your own semantic judgment.`,
    `Pick exactly ONE task to dispatch next and reply with a single line: <task-id> <one-line reason>`,
    `and nothing else. ⛔ No preamble, no commentary about the files you read (e.g. whether orchestration/dispatch-preference.md exists) — your FIRST line must begin with the chosen <task-id>, because that is the line the driver parses. Repo root: ${root}.`,
  ].join(" ");
  return launchArgv("selector", prompt, root);
}

/** `parseSelectorOutput` 的三态结果（硬规则 3b：三种情形两两不同形，⛔ 不共用「看起来成功」的形态）。
 *   - `picked`：按 `<task-id> <reason>` 契约命中候选 ⇒ 派发它。
 *   - `no-valid-pick`：**exit 0**，模型跑完了，但没有任何一行以候选 id 开头 ⇒ ⛔ 不派发（fail-closed）。
 *   - `infra-failure`：子进程没起 / 异常结束（spawn 失败/超时 ⇒ exit null；launcher-not-found / 认证失败 /
 *     限流 ⇒ 非零 exit）⇒ stdout 不可信 ⇒ ⛔ 不派发（fail-closed）。
 *  `detail` 是给轮记录 `waitReason` 的诊断原文（⛔ 不让「不派发」退化成零诊断）。 */
export type SelectorParseResult =
  | { kind: "picked"; task: string; reason: string }
  | { kind: "no-valid-pick"; detail: string }
  | { kind: "infra-failure"; detail: string };

/** 解析 selector worker 输出（Layer 1a · select）。**三种情形三态返回，两两不同形**（硬规则 3b）。
 *
 *  ⛔ 逐行扫，**不是只看首行**——模型常在给出选择前先写一段散文（cross-project dogfood round
 *  cpd-943549-1791888744490-fuepz9 实测：首行是在说 `orchestration/dispatch-preference.md` 不存在，
 *  真正的选择在后续行）。旧实现取 `split("\n")[0]`，散文首行的首 token（如 "No"）不是候选 id ⇒
 *  **静默回退 candidates[0]**，丢掉模型已经给出的正确选择。约定仍是「一行 `<task-id> <reason>`」，
 *  故取**首个首 token 命中候选的行**。
 *
 *  ⛔ exitCode === null（spawn 失败 / 超时）**或非零**（launcher 127 not-found / 认证失败 / 限流）都是
 *  selector **基础设施故障**，不是「模型没选出来」——子进程没起或异常结束，其 stdout 不可信。照旧回退
 *  candidates[0] 会把基建故障静默退化成「任意派发」**并记在一个任务头上**（cpd-771863-…-rk5czv c1 实测
 *  null exit；cpd-2651095-…-31wtmx c1 实测 exit 127：launcher 找不到 `claude`，仍回退派发了任务）。
 *
 *  ⛔ **exit 0 且无有效行也不再回退 candidates[0]**（cross-project dogfood round
 *  cpd-3599515-1796652437065-fn2xur c3）。旧契约把「模型跑完但没按契约给出选择」当兜底派发：候选集是
 *  **打散后**的，`candidates[0]` 与模型的选择无关 ⇒ 一个**任意**任务被记上一整轮 worker 的真实开销。
 *  实测 Quay 自己的 `.quay/worker-outcome.jsonl`（3856 条，2026-12-07）：selector exit 0 的兜底派发
 *  **48 条 / 44 个不同任务**，wall_clock 中位数 25.3 分钟、最长 135 分钟，其中 28 条 `exited-not-landed`
 *  ——即被模型**没有选中**的任务替 selector 的不守约买单（最近一例 2026-12-07T07:39 的
 *  gap-ac270-master-moved-to-untagged-workflow-commits，373s，散文首行 "I'll read the dispatch preference
 *  file…" 而非任务 id）。
 *  ⇒ exit 0 + 无有效行 ⇒ `no-valid-pick`（不派发），并在轮记录里与 infra 故障**分形**报告。 */
export function parseSelectorOutput(
  stdout: string,
  candidates: string[],
  exitCode: number | null,
  stderr: string | null = null,
): SelectorParseResult {
  const lines = String(stdout ?? "")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
  const first = lines[0] ?? "";
  const got = first ? `, got "${first.slice(0, 80)}"` : "";
  const errFrag = stderr ? `, stderr="${stderr.slice(0, 200)}"` : "";
  // null exit（spawn 失败/超时）与非零 exit（launcher-not-found / 认证失败 / 限流）都是 selector
  // 基建故障：子进程没起或异常结束，stdout 不可信 ⇒ fail-closed（不派发）。⛔ 不退化成 candidates[0]。
  if (exitCode === null || exitCode !== 0) {
    return { kind: "infra-failure", detail: `exit ${exitCode ?? "null"}${got}${errFrag}` };
  }
  for (const line of lines) {
    const m = line.match(/^\s*(\S+)(?:\s+(.*))?$/);
    const task = m ? m[1] : null;
    if (task && candidates.includes(task)) {
      const reason = m && m[2] ? m[2].trim() : "";
      return { kind: "picked", task, reason: reason || `selector picked ${task}` };
    }
  }
  // exit 0、模型跑完、但没有任何一行按契约命中候选 ⇒ 不派发。⛔ 不把「选择失败」伪装成一次派发。
  return { kind: "no-valid-pick", detail: `exit 0${got}${errFrag}` };
}

/** `runSelectorWorker` 的 fail-closed 诊断出参（可选）：selector 判不出选择时，调用方拿它把**成因**与
 *  退出码 / stderr 原文落进轮记录。⛔ 不让「不派发」退化成零诊断（AC142 AC1 的同一纪律：driver 已经
 *  握着的证据必须落盘，否则「selector 坏了」与「本来就没候选」在记录上同形，硬规则 3b）。 */
export interface SelectorFailClosedDetail {
  detail: string | null;
  /** 不派发的**成因**（两两不同形，硬规则 3b）：
   *   - `infra-failure`：子进程没起 / 异常结束（spawn 失败/超时/非零退出）⇒ stdout 不可信；
   *   - `no-valid-pick`：exit 0，模型跑完了但没按 `<task-id> <reason>` 契约命中候选；
   *   - `null`：没有失败（本次选中了一个候选）。 */
  cause: "infra-failure" | "no-valid-pick" | null;
}

// ── SELECTOR FAST PATH（gap-selector-fastpath-deterministic-replay）──────────────────────────────
//
// 一次 selector 决策 = 一次 LLM 往返。当「派谁」在**结构上唯一确定**时，这次往返买不到任何信息。
// 本段把两类可机械决定的决策直接判出：
//   ① single-candidate    —— 过滤后恰一个候选（没有可选的，选择不存在）；
//   ② deterministic-override —— 控制面 `forced[]` 的**最新**一条点名了一个仍在候选集里的任务。
// 其余（≥2 候选且没有生效的 override）**逐字走原 selector**：多候选的语义选择一点没变。
//
// ⛔ 生产默认关闭：`QUAY_SELECTOR_FASTPATH` 未设 ⇒ 快路不参与任何决策，`runSelectorWorker` 的
// 调用路径/超时/fail-closed 语义逐字不变。开关只在 replay 与统一吞吐门槛都通过后才切（本任务 DoD）。

/** 快路开关的环境变量名（单一真相源；测试与 replay 都读它）。 */
export const SELECTOR_FASTPATH_ENV = "QUAY_SELECTOR_FASTPATH";

/** 快路是否启用。**默认关闭**；`1` / `on` / `true`（大小写不敏感）为开，其余一律关。
 *  ⛔ 不用「非空即开」：拼错的值会静默打开一条**改变派发语义**的路径（硬规则 3b）。 */
export function selectorFastPathEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const v = String(env[SELECTOR_FASTPATH_ENV] ?? "").trim().toLowerCase();
  return v === "1" || v === "on" || v === "true";
}

/** selector 的**读写根**解析结果（硬规则 3b：解析失败是一个独立取值，⛔ 不与「解析成功」同形）。
 *  - `ok:true`  ⇒ `root` 是 provider 所属的 workspace 根（主检出），`source` 说明它是怎么来的；
 *  - `ok:false` ⇒ **绝不**回退 `process.cwd()`（那正是本任务要消灭的缺陷形态），调用方须 fail-closed。 */
export type SelectorRootResult =
  | { ok: true; root: string; source: "explicit" | "walk-up" | "worktree-to-main" }
  | { ok: false; reason: "no-root" | "root-not-found" | "not-a-workspace-root"; detail: string };

/** workspace 根的形状判据与向上走查：**正本在 repo-root.ts**（`repoRoot(dir, { strict: true })`
 *  只认 provider 根两形——`.quay/config.yml` 或 bundle——且 ⛔ 不落裸 `.git` / `git rev-parse` /
 *  `process.cwd()`，miss 值 `""`）。
 *  ⛔ 在本文件里再拼一次 `path.join(dir, "plugin")` 会同时犯两个错：布局知识散成两处（kernel-sibling-
 *  resolution-check 的 driver-root-anchor 规则正是判这个），且它的 miss 半边会与「解析成功」同形。
 *  ⛔ 只认 `.git` 会让任意仓库子目录被当成 workspace 根 —— 那是「解析到了却没有 provider」的假成功。 */
function walkToWorkspaceRoot(start: string): string | null {
  return repoRoot(start, { strict: true }) || null;
}

/** `dir` 自身是否就是 workspace 根（⛔ 不是「它的某个祖先」——strict 的走查会向上走，故比对返回值）。 */
function isWorkspaceRootShape(dir: string): boolean {
  return repoRoot(dir, { strict: true }) === path.resolve(dir);
}

/** selector 的 canonical 根（AC4）。三层输入各走一条**可核**的路径：
 *   - 主检出 root        → `source:"explicit"`（本身就是 provider 根）；
 *   - nested cwd（子目录）→ 向上走找到 workspace 根 ⇒ `source:"walk-up"`；
 *   - task worktree      → 其 `.quay/config.yml` 是 worktree-include 的**副本**，provider 正本在主检出
 *                          ⇒ 经 `git rev-parse --git-common-dir` 归位 ⇒ `source:"worktree-to-main"`。
 *
 *  ⛔ `root` 与 `startDir` 都缺 ⇒ `no-root`（**不**读 process.cwd()）。⛔ 解析不出 ⇒ `not-a-workspace-root`
 *  （调用方 fail-closed，不得拿一个「看着像路径」的值继续跑）。 */
export function resolveSelectorRoot(
  input: { root?: string | null; startDir?: string | null } = {},
): SelectorRootResult {
  const explicit = typeof input.root === "string" && input.root.trim() ? input.root : null;
  const startDir = typeof input.startDir === "string" && input.startDir.trim() ? input.startDir : null;
  const start = explicit ?? startDir;
  if (!start) return { ok: false, reason: "no-root", detail: "no --root and no startDir (process.cwd() fallback is forbidden)" };
  const abs = path.resolve(start);
  if (!fs.existsSync(abs)) return { ok: false, reason: "root-not-found", detail: `not on disk: ${abs}` };
  if (!fs.statSync(abs).isDirectory()) return { ok: false, reason: "not-a-workspace-root", detail: `not a directory: ${abs}` };
  const found = walkToWorkspaceRoot(abs);
  if (!found) {
    return {
      ok: false,
      reason: "not-a-workspace-root",
      detail: `${abs} and its ancestors carry neither .quay/config.yml nor package.json+plugin/+scripts/test.sh`,
    };
  }
  const source: "explicit" | "walk-up" = found === abs ? "explicit" : "walk-up";
  // 链接 worktree → 主检出（provider 正本所在）。只在「目标确实是 provider 根」时归位，⛔ 不盲信 git。
  const main = mainCheckoutRoot(found);
  if (main && main !== found && fs.existsSync(main) && isWorkspaceRootShape(main)) {
    return { ok: true, root: main, source: "worktree-to-main" };
  }
  return { ok: true, root: found, source };
}

/** 一次快路判定（Layer 1a · select 的**纯函数**半边；⛔ 不做 I/O，故可被 replay 逐条重放）。 */
export type SelectorFastPathDecision =
  | { kind: "fast-path"; via: "single-candidate" | "deterministic-override"; task: string; reason: string }
  | { kind: "ambiguous"; candidateCount: number; reason: string };

/** 结构上唯一确定 ⇒ 直接判；否则 `ambiguous`（调用方走原 selector）。
 *  `overrideTask` 是控制面 `forced[]` 里**最新的一条**（旧条目一律忽略：一条被消费/过期的强制派发
 *  不得在日后重新生效）。去重是必要的：同一 id 出现两次在语义上仍只有一个候选。 */
export function selectorFastPathDecision(
  candidates: readonly string[],
  overrideTask: string | null = null,
): SelectorFastPathDecision {
  const unique = [...new Set(candidates.map(String).map((s) => s.trim()).filter(Boolean))];
  if (unique.length === 0) return { kind: "ambiguous", candidateCount: 0, reason: "no-candidates" };
  if (unique.length === 1) {
    return {
      kind: "fast-path",
      via: "single-candidate",
      task: unique[0],
      reason: `fast-path/single-candidate: ${unique[0]} is the only dispatchable candidate (0 selector LLM calls)`,
    };
  }
  const ov = typeof overrideTask === "string" && overrideTask.trim() ? overrideTask.trim() : null;
  if (ov && unique.includes(ov)) {
    return {
      kind: "fast-path",
      via: "deterministic-override",
      task: ov,
      reason: `fast-path/deterministic-override: ${ov} is the latest control-state forced[] entry and is dispatchable (0 selector LLM calls)`,
    };
  }
  return {
    kind: "ambiguous",
    candidateCount: unique.length,
    reason: ov
      ? `latest forced override ${ov} is not in the candidate set`
      : "no deterministic override; multi-candidate decisions keep the semantic selector",
  };
}

/** 读控制面 `forced[]` 的**最新一条**（provider 根下的 `.quay/worker-control.json`）。
 *  ⛔ 三态：`ok`（读到并点名）/ `absent`（载体存在或不存在但没有条目）/ `unreadable`（解析失败）。
 *  `unreadable` 时**不使用 override**，但也不把整条决策判成合格（调用方按 `detail` 落诊断）。 */
export function readLatestForcedOverride(root: string): {
  task: string | null;
  state: "ok" | "absent" | "unreadable";
  detail: string | null;
} {
  try {
    const r = readControlState(root);
    if (r.parseError) return { task: null, state: "unreadable", detail: r.parseError };
    const list = Array.isArray(r.state?.forced) ? r.state.forced : [];
    const last = list.length > 0 ? list[list.length - 1] : null;
    const task = last && typeof last.task === "string" && last.task.trim() ? last.task.trim() : null;
    return task ? { task, state: "ok", detail: null } : { task: null, state: "absent", detail: null };
  } catch (e: any) {
    return { task: null, state: "unreadable", detail: `control state read threw: ${String(e?.message ?? e).slice(0, 200)}` };
  }
}

/** 消费一条已生效的强制派发（控制面工具的契约：「consumed by the resident driver's selector loop」）。
 *  只删**最后一条**同名条目；写失败返回 false（⛔ 不静默：调用方把 false 记录在案）。 */
export function consumeForcedOverride(root: string, task: string): boolean {
  try {
    const r = readControlState(root);
    if (r.parseError) return false;
    const tasks = (Array.isArray(r.state?.forced) ? r.state.forced : []).map((f) => String(f.task ?? ""));
    const idx = tasks.lastIndexOf(task);
    if (idx < 0) return false;
    const forced = r.state.forced.filter((_, i) => i !== idx);
    writeControlState(root, { ...r.state, forced });
    return true;
  } catch {
    return false;
  }
}

/** 交短命 selector worker（Layer 1a · select）。永不 throw。
 *
 *  返回值只剩两种：命中契约的 `{task, reason}`，或 `null`（= 本轮**不派发**）。`null` 的内部成因由
 *  `failure.cause` 区分（exit-0 未守约 vs 子进程基建故障）——⛔ 两者都不得退化成「派一个任意候选」。
 *
 *  `opts.fastPath`（可选，默认 = `selectorFastPathEnabled()` ∧ 没有显式 selector 命令）：
 *   - `true`  ⇒ 显式启用（测试/操作者 seam），可与 `fixedArgv` 同时出现；
 *   - `false` ⇒ 显式关闭；
 *   - 缺省    ⇒ 读 `QUAY_SELECTOR_FASTPATH`；**生产默认关闭**，且配置了 `--selector-cmd` 时不启用
 *               （操作者的显式命令优先，⛔ 不被快路抢答）。
 *  启用时 root 先经 `resolveSelectorRoot` 归位；解析失败 ⇒ **fail-closed 不派发**（诊断带原因）。 */
export async function runSelectorWorker(
  candidates: string[],
  fixedArgv: string[] | null,
  root: string,
  failure: SelectorFailClosedDetail | null = null,
  opts: { fastPath?: boolean } = {},
): Promise<{ task: string; reason: string } | null> {
  if (candidates.length === 0) return null;
  const fastPathActive = typeof opts.fastPath === "boolean" ? opts.fastPath : selectorFastPathEnabled() && fixedArgv === null;
  let selRoot = root;
  if (fastPathActive) {
    const rr = resolveSelectorRoot({ root });
    if (rr.ok === false) {
      // 读不懂「根」⇒ 不派发：快速判定与 override 读取都依赖这个根，猜一个只会把错误记在任务头上。
      if (failure) {
        failure.cause = "infra-failure";
        failure.detail = `selector-root ${rr.reason}: ${rr.detail}`;
      }
      return null;
    }
    selRoot = rr.root;
    const ov = readLatestForcedOverride(selRoot);
    const decision = selectorFastPathDecision(candidates, ov.task);
    if (decision.kind === "fast-path") {
      if (decision.via === "deterministic-override" && !consumeForcedOverride(selRoot, decision.task)) {
        // 消费失败不阻塞本次已判定的派发，但⛔ 不静默（否则「强制派发已消费」与「会一直生效」同形）。
        process.stderr.write(`driver-runtime: forced-dispatch consumption failed for ${decision.task}; the entry may fire again\n`);
      }
      if (failure) {
        failure.cause = null;
        failure.detail = null;
      }
      return { task: decision.task, reason: decision.reason };
    }
    if (ov.state === "unreadable") {
      process.stderr.write(`driver-runtime: control-state unreadable (${ov.detail ?? "no detail"}); falling through to the semantic selector\n`);
    }
  }
  const argv = fixedArgv ?? defaultSelectorArgv(candidates, selRoot);
  const r = await runAsync(argv, { timeoutMs: 120_000, collectStderr: true });
  const exitCode = r.error ? null : r.status;
  const stderr = r.stderr.trim();
  const parsed = parseSelectorOutput(r.stdout, candidates, exitCode, stderr || null);
  if (parsed.kind === "picked") {
    if (failure) {
      failure.cause = null;
      failure.detail = null;
    }
    return { task: parsed.task, reason: parsed.reason };
  }
  if (failure) {
    // spawn 失败时子进程没有 stderr；错误原文（如 ENOENT）只有 runAsync 知道 ⇒ 在这里补上。
    const errPart = r.error ? `, error="${String((r.error as Error)?.message ?? r.error).slice(0, 200)}"` : "";
    failure.cause = parsed.kind;
    failure.detail = `${parsed.detail}${errPart}`;
  }
  return null;
}

// ── SELECTOR FAST-PATH REPLAY（AC2 / DoD 的**冻结决策流**重放，纯函数、⛔ 无 I/O）──────────────────
//
// 输入 = 真实运行载体里**已经冻结**的两份记录：
//   · `.quay/worker-round.jsonl`   —— 每轮的 `pool`（= 本轮 ready 池大小，**含在飞**：在飞任务状态仍是
//     ready，过滤由驱动侧的 notInFlight 谓词做）与 `in_flight_task_starts`（task → 派发时刻）；
//   · `.quay/worker-outcome.jsonl` —— 每个**被派发**任务的 `dispatched_at` 与 `selector_reason`（旧
//     selector 的真实选择与其自述理由）。
//
// 「fast-path eligible」的判据必须**可从冻结记录证明**，否则重放只是在复述实现：
//   一个派发事件（在 (prev.ts, cur.ts] 内新出现的 in_flight_task_starts 条目）是**可证明的单候选决策**
//   ⇔ 它在该轮**唯一**（恰 1 条新派发）∧ `cur.pool === 1`。
//   证明：`pool === 1` ⇒ 决策时刻 ready 池里只有一个任务；被派发的任务必然是候选之一 ⇒ 它就是那个任务；
//   过滤只会删不会增 ⇒ selector 看到的候选集恰为 {task}。其余轮次（pool>1 / 同轮多次派发）**不可评估**
//   —— ⛔ 不从 `filter_trace` 猜候选集：它只记**被滤掉**的候选（通过的候选不落条目），拿它反推会把
//   「过滤后剩几个」读成「池里剩几个」，正是本任务要防的假读数。
//
// 一致性判据（AC2）：可证明单候选决策里，快路的 pick 必须 == 冻结 outcome 里**旧 selector 实际派发**的
// 任务（按 dispatched_at 最近的记录配对——⛔ 不按 task 配对，那会让一致率恒等于 1）。不一致计数 > 0
// ⇒ 快路不得启用。

/** 冻结 round 记录里本重放用到的字段（✓ 生产载体字段名，snake_case）。 */
export interface FrozenRoundRow {
  ts: string;
  pool?: number | null;
  in_flight_task_starts?: Record<string, string>;
}
/** 冻结 outcome 记录里本重放用到的字段。`dispatched_at` 是现载体字段；更早的记录只带 `started_at`
 *  （同一时刻的派发起点，实测 3917 条里 3 条如此）⇒ 两者按顺序取，⛔ 不因缺新字段把决策读成「没有旧选择」。 */
export interface FrozenOutcomeRow {
  ts: string;
  task: string;
  dispatched_at?: string;
  started_at?: string;
  selector_reason?: string | null;
}

export interface SelectorReplayDecision {
  /** 决策时刻 = 承载该派发的 round 的 ts（UTC ISO）。 */
  ts: string;
  /** 快路的 pick；不可评估时为 null。 */
  fastPathTask: string | null;
  /** 冻结记录里旧 selector 实际派发的任务；找不到对应 outcome 时为 null。 */
  oldSelectorTask: string | null;
  oldSelectorReason: string | null;
  eligibility: "provable-single-candidate" | "not-evaluable";
  notEvaluableReason: string | null;
  agreement: "agree" | "mismatch" | "not-applicable";
}

export interface SelectorReplayReport {
  /** 输入读不懂时 evaluated:false + reason（硬规则 3b：⛔ 不与「重放通过」同形）。 */
  evaluated: boolean;
  reason: string | null;
  window: { start: string; end: string; utc: true } | null;
  inputs: { rounds: number; outcomes: number; dispatchEvents: number };
  eligible: number;
  notEvaluable: number;
  agreements: number;
  mismatches: number;
  /** `agreements / (agreements + mismatches)`；分母为 0 ⇒ **null**（⛔ 不是 1.0）。 */
  agreementRate: number | null;
  llmCallsSaved: number;
  decisions: SelectorReplayDecision[];
}

function parseInstant(s: unknown): number | null {
  if (typeof s !== "string" || !s.trim()) return null;
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? ms : null;
}

/** 从冻结载体重放一遍 fast-path 决策，并与旧 selector 的真实选择逐条对照。 */
export function replaySelectorFastPath(opts: {
  rounds: readonly FrozenRoundRow[];
  outcomes: readonly FrozenOutcomeRow[];
  windowStartIso: string;
  windowEndIso: string;
  /** outcome 与 round 派发时刻的配对容差（默认 120s）。 */
  pairToleranceMs?: number;
}): SelectorReplayReport {
  const start = parseInstant(opts.windowStartIso);
  const end = parseInstant(opts.windowEndIso);
  const empty: SelectorReplayReport = {
    evaluated: false,
    reason: null,
    window: null,
    inputs: { rounds: 0, outcomes: 0, dispatchEvents: 0 },
    eligible: 0,
    notEvaluable: 0,
    agreements: 0,
    mismatches: 0,
    agreementRate: null,
    llmCallsSaved: 0,
    decisions: [],
  };
  if (start === null || end === null || end <= start) {
    return { ...empty, reason: "window is not a valid UTC [start, end) interval" };
  }
  const rounds = [...opts.rounds]
    .map((r) => ({ row: r, ms: parseInstant(r?.ts) }))
    .filter((x): x is { row: FrozenRoundRow; ms: number } => x.ms !== null)
    .sort((a, b) => a.ms - b.ms);
  if (rounds.length < 2) return { ...empty, reason: `need >=2 parseable round records, got ${rounds.length}` };
  const outcomes = opts.outcomes
    .map((o) => ({ row: o, ms: parseInstant(o?.dispatched_at ?? o?.started_at) }))
    .filter((x): x is { row: FrozenOutcomeRow; ms: number } => x.ms !== null && typeof x.row?.task === "string");
  const tol = typeof opts.pairToleranceMs === "number" && opts.pairToleranceMs > 0 ? opts.pairToleranceMs : 120_000;

  const decisions: SelectorReplayDecision[] = [];
  for (let i = 1; i < rounds.length; i++) {
    const prev = rounds[i - 1];
    const cur = rounds[i];
    if (cur.ms <= prev.ms || cur.ms < start || cur.ms > end) continue;
    const starts = cur.row.in_flight_task_starts ?? {};
    const dispatched: Array<{ task: string; ms: number }> = [];
    for (const [task, iso] of Object.entries(starts)) {
      const ms = parseInstant(iso);
      if (ms !== null && ms > prev.ms && ms <= cur.ms) dispatched.push({ task, ms });
    }
    if (dispatched.length === 0) continue;
    for (const d of dispatched) {
      // 旧 selector 的选择按**时间**配对（最近的 dispatched_at），⛔ 不按 task：按 task 配对会让
      // 「一致率」变成恒等式（实现里写什么就比什么）。
      let before: { row: FrozenOutcomeRow; ms: number } | null = null;
      for (const o of outcomes) {
        const delta = Math.abs(o.ms - d.ms);
        if (delta <= tol && (before === null || delta < Math.abs(before.ms - d.ms))) before = o;
      }
      const pool = typeof cur.row.pool === "number" ? cur.row.pool : null;
      const provable = dispatched.length === 1 && pool === 1;
      if (!provable) {
        decisions.push({
          ts: cur.row.ts,
          fastPathTask: null,
          oldSelectorTask: before?.row.task ?? null,
          oldSelectorReason: before?.row.selector_reason ?? null,
          eligibility: "not-evaluable",
          notEvaluableReason:
            dispatched.length > 1
              ? `multi-dispatch-round (${dispatched.length} new dispatches in one round; per-decision candidate sets are not separable)`
              : `pool=${pool ?? "unreadable"} at the decision round (candidate set size not provable from frozen records)`,
          agreement: "not-applicable",
        });
        continue;
      }
      const decision = selectorFastPathDecision([d.task], null);
      const fastPathTask = decision.kind === "fast-path" ? decision.task : null;
      const oldTask = before?.row.task ?? null;
      decisions.push({
        ts: cur.row.ts,
        fastPathTask,
        oldSelectorTask: oldTask,
        oldSelectorReason: before?.row.selector_reason ?? null,
        eligibility: "provable-single-candidate",
        notEvaluableReason: null,
        agreement: oldTask === null ? "not-applicable" : fastPathTask === oldTask ? "agree" : "mismatch",
      });
    }
  }

  const eligibleDecisions = decisions.filter((d) => d.eligibility === "provable-single-candidate");
  const agreements = eligibleDecisions.filter((d) => d.agreement === "agree").length;
  const mismatches = eligibleDecisions.filter((d) => d.agreement === "mismatch").length;
  return {
    evaluated: true,
    reason: null,
    window: { start: new Date(start).toISOString(), end: new Date(end).toISOString(), utc: true },
    inputs: { rounds: rounds.length, outcomes: outcomes.length, dispatchEvents: decisions.length },
    eligible: eligibleDecisions.length,
    notEvaluable: decisions.length - eligibleDecisions.length,
    agreements,
    mismatches,
    agreementRate: agreements + mismatches > 0 ? agreements / (agreements + mismatches) : null,
    llmCallsSaved: eligibleDecisions.length,
    decisions,
  };
}

// ── Layer 1b · routine（routines / schedule / collect / report）────────────────────────────────────
// outer-kind（AC143 承接，吸收 outer 的纯机械 A/B 段）继承 Layer 0 + 1b。⛔ 它没有候选池、没有任务
// 选择、没有「spawn 执行者再复核其自述」——它的单元是【例程】不是【任务】，产出是【读数】不是
// 【任务终态】。硬塞进 1a 会迫使它实现三个空段（source/select/verify），那正是 AC151 取假① 说的架构错误。

/** 一条例程的产出（读数）。state=not-evaluated 表示读不到输入（⛔ 与「合格」不同形，硬规则 3b）。
 *
 *  `instrument-dark`（gap-instrument-decay-check-unwired-and-blind-to-content-dark）是**读数内容本身
 *  就是一个腐烂发现**的独立取值：一个仪器腐烂检测例程跑成功了（能读、结论明确），但结论是「有仪器
 *  在腐烂」。它 ⛔ 不是 `verified`（那会读成「检查过且干净」），也 ⛔ 不是 `not-evaluated`（那是「读不懂」），
 *  也 ⛔ 不是 `failed`（例程本身没有失败）。三者与它必须可区分——这正是本值存在的理由（硬规则 3b/9）。 */
export interface Fact<T = unknown> {
  name: string;
  value: T;
  state: "verified" | "not-evaluated" | "failed" | "instrument-dark";
  reason: string | null;
}

// ── THE TYPED FACT-OUTCOME CONTRACT (producer ⇄ reader, ONE declaration) ──────────────────────────
/**
 * A routine round's outcome as a **structured value** (`fact.value.outcome`), written by the producers
 * and consumed by the readers — instead of the reader inferring the state from the human-readable
 * `reason` prose (硬规则 2: 按位置判定, ⛔ not by keyword).
 *
 * WHY THIS EXISTS — the defect it closes. `discovery-closed-loop-report.ts` used to classify a round by
 * regexing `reason` (`^not due`, `^disabled`, `engine modules unresolved`, …). The probe track's own
 * Facts matched NONE of those words: measured in the real carrier before this contract
 * (`docs/analysis/evidence/gap-discovery-report-typed-outcome-classification-closed-loop-before.json`),
 * all four `semantic-dedup-scan` Facts inside the window read `unclassified(…)` — including two that
 * were plainly `not-due` ("within durable last-run window … — not re-fired"). A prose classifier is also
 * a COLLAPSE hazard in both directions: a successful scan whose reason merely *contains* a refusal
 * phrase reads as a refusal, and a refusal phrased like a success reads as a success.
 *
 * THE CONTRACT — both sides read THIS list (⛔ never a second copy):
 *   ran-with-clusters  the routine ran and produced >= 1 finding     («successful scan with findings»)
 *   ran-empty          the routine ran and produced ZERO findings    («successful empty scan»)
 *   not-due            the schedule declined to fire (durable window) — ⛔ NOT a scan result
 *   disabled           the kill switch is off                         — ⛔ NOT a scan result
 *   failed             the routine tried and failed (spawn/parse/…)    — ⛔ NOT an empty success
 *   unknown            the producer could not determine the outcome (halted / instrument absent /
 *                      spec unreadable / guard unreadable)             — ⛔ coerced into none of the above
 *
 * ⛔ `ran-empty` and `failed`/`disabled`/`not-due` are DIFFERENT words in both directions: "the scan
 * found nothing" must never be readable as "the scan did not happen", and vice versa.
 *
 * A Fact whose producer has not stamped a member is NOT guessed: the reader reports
 * `not-evaluated:fact-outcome-absent` for it (with a labelled legacy lane only for records that predate
 * this contract) — 硬规则 3b: an unreadable input never returns a value shaped like a passing one.
 */
export const FACT_OUTCOMES = Object.freeze([
  "ran-with-clusters",
  "ran-empty",
  "not-due",
  "disabled",
  "failed",
  "unknown",
] as const);
export type FactOutcome = (typeof FACT_OUTCOMES)[number];
/** Is `x` a member of the published vocabulary? A reader must use THIS test (⛔ not a prefix/regex). */
export const isFactOutcome = (x: unknown): x is FactOutcome =>
  typeof x === "string" && (FACT_OUTCOMES as readonly string[]).includes(x);

/** Stamp `outcome` onto a Fact's value. An ALREADY-stamped outcome is PRESERVED (the producer's own
 *  reading wins over a caller's default). A `null`/non-object value becomes `{outcome}` — the field must
 *  exist on every Fact a producer hands over, otherwise the reader is back to prose inference.
 *  The cast is deliberate: the stamped value keeps the caller's shape PLUS the contract field, and TS
 *  cannot express "T & {outcome}" for a `null`-able T. */
export function stampFactOutcome<T = unknown>(fact: Fact<T>, outcome: FactOutcome): Fact<T> {
  const current = fact.value !== null && typeof fact.value === "object" && !Array.isArray(fact.value)
    ? (fact.value as Record<string, unknown>)
    : {};
  const stamped = isFactOutcome(current.outcome) ? current : { ...current, outcome };
  return { ...fact, value: stamped as unknown as T };
}

/** 一条例程本轮可读的控制面上下文。halted=true ⇒ 本轮【不做受闸动作（spawn）】，但机械读数照跑
 *  （gap-drain-on-routine-driver-empties-round-and-respawn-loops：halt 是轮内的闸，⛔ 不是进程的
 *  终止条件——旧的 break 让例程型 driver 每 5s 起停一次）。 */
export interface RoutineRunContext {
  halted: boolean;
  /** 协作式**取消信号**（gap-quality-restart-waits-out-whole-round-so-osd-in-flight-exceeds-stop-window）。
   *
   *  WHY：常驻循环过去只在【轮边界】查停机标志（`quality-gate-driver.ts` 的 `while (!stopCtl…)`），
   *  而轮内的 `for (routine)` 与 `runRoutineWithWatchdog` 都不看停机 ⇒ 一次停机请求要等**整轮**跑完
   *  才被看见。实测（2026-10-14 ClaudeCodeUI + quay）：OSD scan-round `wall_ms` 6/6 与 22/23 都 > 60s、
   *  最长 1172s，而 `stopKindViaAnchor` 只等 `ANCHOR_LOOP_STOP_TIMEOUT_MS`=60000ms
   *  ⇒ 在飞 OSD 轮期间的 `restart --kind quality` **必然**落到 `stop-failed` / `restart-aborted`。
   *
   *  契约（例程侧的义务，硬规则 3b）：在**下一个可中断边界**（模型调用边界 / 例程块边界）观察
   *  `signal.aborted`，早退并交出一条 `not-evaluated` Fact，其 reason 含 `STOPPED_MID_ROUND`
   *  （`stopped-mid-round: …`）。⛔ **绝不**把半轮记成完成的一轮（不记 `verified`）；⛔ 已支出的
   *  预算预留**保持已支出**（一笔预留被花掉就是花掉了，不因停机而回滚）。
   *
   *  ⛔ 缺省 `undefined` ⇒ 例程行为与从前**逐字**相同（手动单发 / `--once` / 非循环调用方不传它）。 */
  signal?: AbortSignal;
}

/** 「半轮被停机打断」的**取词单一真相源**：例程交出的 `not-evaluated` Fact 的 reason 必须含本串，
 *  而消费方（循环 / 测试 / 运维）按本串识别。⛔ 不写成布尔或另一个同形词——「被打断」与「跑完且合格」
 *  必须不同形（硬规则 3b：`verified` 与 `stopped-mid-round` 永不同形）。 */
export const STOPPED_MID_ROUND = "stopped-mid-round";

/** 一个**模型调用例程**在停机信号下早退时抛出的具名错误（`open-semantic-discovery-routine.ts` /
 *  `discovery-method-routine.ts` 共用同一份——硬规则 5b：两处各写一个类，捕获处就会漏一个）。
 *
 *  WHY 抛而不是返回哨兵值：两个例程的「模型调用」都嵌在**外部引擎**（`arch-hypothesis-generation.mjs`
 *  的 `runInvestigator`/`runVerifier` 循环、`discovery-reflection.mjs` 的 reflect 循环）的回调里，那些
 *  循环的返回形态是引擎定的、本仓库改不了 ⇒ 唯一能穿过所有中间层（硬规则 4c）的通道是**异常**：
 *  引擎的 `await runModel(...)` 不吞异常（实测 `Promise.all` + `concurrency:1` 逐层上抛），一路到例程
 *  自己的 `catch`。 */
export class StoppedMidRoundError extends Error {
  /** 被打断的那一步（供 reason 说出「停在哪」）。 */
  readonly step: string;
  /** 这一步**是否已经**在停机之后（`false` = 停机到达时它正在飞）。 */
  readonly afterStop: boolean;
  constructor(step: string, afterStop: boolean, detail: string) {
    super(`${STOPPED_MID_ROUND}: ${detail}`);
    this.name = "StoppedMidRoundError";
    this.step = step;
    this.afterStop = afterStop;
  }
}

export const isStoppedMidRound = (e: unknown): e is StoppedMidRoundError => e instanceof StoppedMidRoundError;

/** 一条例程的**第二道 due 时钟**（force-due）的读数（tasks/
 *  gap-goal918-carrier-remeasure-invocation-interval-gate，GOAL-918 / AC-977）。
 *
 *  WHY 需要它：`schedule` 是**纯 interval**。一条例程内部的 ⑤b/⑤c/⑤d 状态变更闸（生产者身份失配 /
 *  载体不是测量 / goal AC 集漂移）都写在 `run()` 里，而 `scheduleIsDue` 一说「未到」，`run()` 一次都
 *  不会被调用 ⇒ 那些闸一次都执行不到，红窗由**别的**例程的间隔与表位决定（实测 8.5h 零次重测）。
 *  本读数就是那道门之前的一半：**廉价、零 spawn、可每轮求值**的谓词，为真 ⇒ 本轮无条件调用该例程。
 *
 *  ⛔ 它**不是**「更频繁地 spawn」：spawn 频率仍由例程自己内部的 ⑧ 持久尝试窗口 +「每 blob 一次」的
 *  签名戳封顶（本谓词只决定「调不调用」，不决定「跑不跑生产者」）。
 *  ⛔ 三态而非布尔（硬规则 3）：`evaluated:false` 是「判不了」，它与「判过、不需要强制」不同形 ——
 *  两者都不得强制（判不了就回落到间隔，行为与未接本机制时逐字相同）。 */
export interface RoutineForceDueReading {
  /** 这道第二时钟是否**强制**本轮调用该例程（绕过 `scheduleIsDue`）。 */
  forced: boolean;
  /** 枚举的原因（`forced` 时非空）；`null` ⇔ 未强制。 */
  reason: string | null;
  /** 谓词是否**读得到输入**。`false` ⇒ `forced:false` 的含义是「判不了 ⇒ 回落到间隔」，
   *  ⛔ 不是「判过且不需要」。轮记录据它把两者分开（`forceDueUnevaluated`）。 */
  evaluated: boolean;
}

/** 一条例程（name + schedule 判定 + run(ctx) → Facts[]）。ctx 可选——不读 halt 的例程定义无需该参数；
 *  需按 halt 挡 spawn 的例程用 ctx.halted（只挡动作，不挡观测）。 */
export interface RoutineSpec {
  name: string;
  schedule: Parameters<typeof isDue>[0];
  run(ctx?: RoutineRunContext): Fact[] | Promise<Fact[]>;
  /** 可选的第二道 due 时钟（见 `RoutineForceDueReading`）：每轮**开头**、在任何需 spawn 的例程
   *  之前求值一次；为真 ⇒ 本轮无条件调用本规程（并排在轮的**头部**，⛔ 不排在表位等兄弟跑完）。
   *  缺席 ⇒ 永不强制的老行为逐字不变。 */
  forceDue?(): RoutineForceDueReading | Promise<RoutineForceDueReading>;
}

/** schedule（Layer 1b）：复用 routine-scheduler.ts 的判定函数，⛔ 不新造定时器。 */
export const scheduleIsDue = isDue;

/** collect（Layer 1b）：汇集例程的 Facts（⛔ 一个例程读不到输入 ⇒ not-evaluated Fact，不静默丢弃）。 */
export function collectFacts(routines: readonly RoutineSpec[]): Promise<Fact[]> {
  return Promise.all(routines.map(async (r) => (await r.run()) as Fact[])).then((all) => all.flat());
}

/** report（Layer 1b）：经 Layer 0 notify 上报 Facts（manager 不主动读载体也能被叫醒）。 */
export function reportFacts(
  root: string,
  facts: readonly Fact[],
  managerPid: number,
  token: string,
): { ok: boolean; error: string | null } {
  const message = JSON.stringify({ kind: "routine-report", facts });
  return notifyManager({ root, pid: managerPid, token, message });
}

// ── Layer 0 · 源码自刷新（source-refresh，AC-184 陈旧写者收尾）────────────────────────────────────
// AC-184 失败：常驻 promotion/worker driver 早于 driver-filters.ts 最近一次提交启动，仍在写旧格式的
// sync/filter 代码——进程载入内存后不再感知源码变更。supervisor 逐轮对照「被监视源码最新 mtime」与
// 「当前 driver 进程启动时刻」：源码推进到启动时刻之后 ⇒ SIGTERM driver 触发 respawn——复用既有的
// exit→respawn 循环（⛔ 不新建并行重启机制），driver 以新进程重新 import 全部依赖（driver-filters 的
// sync/filter 单一实现随之刷新）。判据取假（DoD）：关掉这个对照 ⇒ 源码变更后 driver 永不自愈 ⇒ 测试红。

/** watch 的**种子**（相对 <root>/plugin/scripts/）：kind 入口 + 两 driver 共用、会独立于重启而变更的
 *  Layer 0/1a 模块。driver-filters.ts 是 AC-184 的根（sync/filter 单一实现）；driver-runtime.ts（kernel）
 *  与 driver-result/shared/config 同族——driver 启动时一次性 import，任一变更 ⇒ 常驻进程陈旧。
 *
 *  ⛔ 种子**不是**作用域的全部：真正的 watch 集是这些种子文件的 **import 传递闭包**（见
 *  `watchedModuleClosure`）。把清单当全集正是 gap-meta-watchedmax —— promotion-driver.ts import 的
 *  `needs-human-parking-recheck.ts` 不在任何手写名字里 ⇒ 20:29Z 的修复不推进 watch，18:51Z 起的 anchor
 *  继续跑 pre-fix 模块图并报 pre-fix 判词。种子保留的理由：它们同时是 `kernelSourceScriptsDir()` 的
 *  源树探针，且 anchor（宿主）自己不在任何 kind 入口的闭包里。 */
const SHARED_SOURCE_FILES: readonly string[] = [
  "driver-filters.ts",
  "driver-runtime.ts",
  "driver-result.ts",
  "driver-shared.ts",
  "driver-config.ts",
  // AC-255（SPEC §7 阶段 C）：anchor 是收敛形态的**宿主**，它的源码推进必须同样触发自刷新
  // （否则改 anchor 自己 = 改了没人重启 —— 与 AC-184 对其它内核文件的处理同形）。
  "driver-anchor.ts",
];

/** 一个源文件里的**相对** import 说明符，三种写法都算：
 *    `import … from "spec"` / `export … from "spec"`（含多行）、副作用 `import "spec"`、动态 `import("spec")`。
 *  匹配在 `codeOnlyText` 的产物上做（注释已被空格遮蔽）——注释里提到 `from "./x.ts"` 不算该文件载入了 x
 *  （硬规则 2：按位置判定，不按关键词）。⚠️ 副作用 import 曾漏掉：夹具里 `import "./x.ts"` 被判成
 *  「无 import」⇒ 闭包只剩种子 ⇒ 判据仍红。 */
const RELATIVE_IMPORT_RE = /(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'](\.{1,2}\/[^"']+)["']/g;

/** 读一个源文件的相对 import 说明符；文件缺失/读失败 ⇒ []（watch 是**观测**，⛔ 不因缺文件抛）。 */
function relativeImportSpecifiers(absFile: string): string[] {
  let text: string;
  try {
    text = fs.readFileSync(absFile, "utf8");
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const m of codeOnlyText(text).matchAll(RELATIVE_IMPORT_RE)) out.push(m[1]);
  return out;
}

/** 把 import 说明符解析成盘上真实存在的模块文件；都不存在 ⇒ null。
 *  候选含 `.js`↔`.ts` 互换与 `index.*`：本仓源码写 `./x.ts`（type-stripping 直跑），但 TS ESM 惯用
 *  `./x.js` 指向源文件，两种拼法都不能静默漏掉。 */
function resolveRelativeModule(fromAbs: string, spec: string): string | null {
  const base = path.resolve(path.dirname(fromAbs), spec);
  const candidates = [base];
  if (/\.js$/i.test(base)) candidates.push(base.replace(/\.js$/i, ".ts"));
  else if (/\.ts$/i.test(base)) candidates.push(base.replace(/\.ts$/i, ".js"));
  else candidates.push(`${base}.ts`, `${base}.js`, path.join(base, "index.ts"), path.join(base, "index.js"));
  for (const c of candidates) {
    try {
      if (fs.statSync(c).isFile()) return c;
    } catch {
      /* 试下一个候选 */
    }
  }
  return null;
}

/** 种子文件的 **import 传递闭包**（相对 `scriptsDir`；`../` 形式原样保留 —— 跨树模块
 *  （`packages/quay/src/**`）同样是「该 kind 的循环载入的源码」，改它同样要求自刷新）。
 *  缺失的种子保留在结果里（stat 由 `watchedMax` 跳过），行为对「一个种子都没有」与旧实现逐字相同。 */
function watchedModuleClosure(scriptsDir: string, seeds: readonly string[]): string[] {
  const seen = new Set<string>();
  const queue: string[] = seeds.map((rel) => path.resolve(scriptsDir, rel));
  const rels: string[] = [];
  while (queue.length > 0) {
    const abs = queue.pop() as string;
    if (seen.has(abs)) continue;
    seen.add(abs);
    rels.push(path.relative(scriptsDir, abs));
    for (const spec of relativeImportSpecifiers(abs)) {
      const target = resolveRelativeModule(abs, spec);
      if (target) queue.push(target);
    }
  }
  return rels;
}

/** (scriptsDir, kind) → 闭包。**进程生存期内**不变：模块图就是进程启动时载入的那一份；任何 import
 *  变化都落在某个被监视文件上 ⇒ 推进 watch ⇒ 重启 ⇒ 新进程重算。⛔ 不用「目录 mtime / 在飞集合」之类
 *  的代理量做失效判定（硬规则 4b：由被测对象自己维护的量在它停摆时与「一切正常」同形）。 */
const _watchedClosureCache = new Map<string, string[]>();

/** 一个 kind 的 driver 进程须监视的源码文件（相对 `scriptsDir`）。
 *  - 省略 `scriptsDir` ⇒ 只返回**种子**（既有夹具/断言面的名字与含义不变）；
 *  - 给出 `scriptsDir` ⇒ 返回该目录下种子的 **import 传递闭包**（self-refresh 真正比较的集合）。 */
export function watchedSourceFiles(kind: DriverKind, scriptsDir?: string): string[] {
  const seeds = [DRIVER_KINDS[kind].driver, ...SHARED_SOURCE_FILES];
  if (!scriptsDir) return [...seeds];
  const key = `${path.resolve(scriptsDir)}\u0000${kind}`;
  const cached = _watchedClosureCache.get(key);
  if (cached) return cached;
  const out = watchedModuleClosure(scriptsDir, seeds);
  _watchedClosureCache.set(key, out);
  return out;
}

/** 一个目录里被监视文件（该 kind 的模块图）的最新 mtime（mtimeMs 的 max）；一个都 stat 不到 ⇒ 0。 */
function watchedMax(dir: string, kind: DriverKind): number {
  let max = 0;
  for (const rel of watchedSourceFiles(kind, dir)) {
    try {
      const st = fs.statSync(path.join(dir, rel));
      if (st.mtimeMs > max) max = st.mtimeMs;
    } catch { /* 缺失 → 跳过 */ }
  }
  return max;
}

// ── Layer 0 · 内核源树 / 源码监视三态（gap-ac259-frozen-reading-stale-staging-kernel）──────────────
// 缺陷（2026-09-15 实测）：本仓库自宿主 anchor 的 cmdline 是
//   <repo>/packages/quay/plugin/scripts/dist/driver-anchor.js __anchor --root <repo>
// 而 `packages/quay/plugin/` 是 **pack-time 暂存快照**（`.gitignore` 忽略、`git ls-files` 0 条，由
// `package.sh` 从 `<repo>/plugin/` 拷出），它的 `.ts` 源在 `<repo>/plugin/scripts/`。旧读法只看
// `resolveKernelScriptsDir()`（= 那个 dist 目录，里面只有 `.js`）⇒ 每个被监视 `.ts` 都 stat 抛错 ⇒
// `max` **恒 0** ⇒「源码从未推进」与「没有源码可推进」同形（硬规则 3b）⇒ 07:35 构建的 bundle 上跑着的
// 内核永远不知道自己陈旧：10:17 落地的修复从未执行，且**重启也不换版本**（重启后仍是那个 dist 目录）。
// ⛔ 这与「装好的 bundle 是静态的」不是一回事：装好的产物盘上**没有**源树（下面 fail-closed 返 null，
// 行为与今天逐字相同）；暂存快照**有**源树，它只是从来没被看见过。

/** 本内核所【构建自】的源树 scripts 目录；本内核自己就是源树 / 找不到源树 ⇒ null。
 *
 *  唯一候选：`<主检出>/<本内核 plugin 树同名>/scripts`。基准是**本内核自身安装位置**的主检出
 *  （`mainCheckoutRoot`，git 推导；非 git 夹具退回 `repoRoot` 的 bundle 形态判定），⛔ 不是 `--root`
 *  （工作区）——「把 quay 自己的资源拼在 target root 下」正是 AC-203 / gap-drivers-resolve-quay-scripts-
 *  under-project-root-not-plugin-root 的缺陷形。⛔ 布局段取**本内核 plugin 树的 basename**，不写死
 *  `"plugin"` 字面量：driver 域的布局锚点由 kernel-sibling-resolution-check 的 DRIVER-SCOPE 规则判红，
 *  且取 basename 对改名/打平后的布局同样成立。
 *  ⛔ fail-closed（宁可「看不见源树」= 今天的行为）：候选必须真的**是源树**（≥2 个被监视文件在位）且
 *  不是本内核自己的目录，否则 null —— 不把某个碰巧同名的目录当成源树。
 *  ⛔ 基准只用 `mainCheckoutRoot`（git 推导），⛔ **不用 `repoRoot`**：后者的兜底是 `process.cwd()`，
 *  于是一个从 quay 检出目录里起来的**装好的**内核会把 cwd 误当仓库根、把 `<cwd>/plugin/scripts` 当成
 *  自己的源树（硬规则 5b：一处成立不等于处处成立；宁可「看不见源树」= 今天的行为）。
 *  结果按**内核目录**记忆（内核的源树在一次进程生存期内不会搬家；`mainCheckoutRoot` 每次要 spawn git；
 *  按内核目录而非全局单值 ⇒ 同进程里换夹具/换内核目录仍各算各的）。 */
const _kernelSourceScriptsDirCache = new Map<string, string | null>();
export function kernelSourceScriptsDir(): string | null {
  const dir = resolveKernelScriptsDir();
  const cached = _kernelSourceScriptsDirCache.get(dir);
  if (cached !== undefined) return cached;
  const out = ((): string | null => {
    // 本内核自己的目录里就有被监视源码 ⇒ 它跑在源树上，「源树」就是它自己（无镜像）。
    if (SHARED_SOURCE_FILES.some((rel) => fs.existsSync(path.join(dir, rel)))) return null;
    let root = "";
    try { root = mainCheckoutRoot(dir); } catch { root = ""; }
    if (!root || !fs.existsSync(root)) return null;
    const cand = path.join(root, path.basename(resolveKernelPluginRoot()), "scripts");
    if (path.resolve(cand) === path.resolve(dir)) return null;
    const hits = SHARED_SOURCE_FILES.filter((rel) => fs.existsSync(path.join(cand, rel))).length;
    return hits >= 2 ? cand : null;
  })();
  _kernelSourceScriptsDirCache.set(dir, out);
  return out;
}

/** 被监视源码的解析结果（三态）。⛔ 存在的理由就是让「源码没推进」与「根本没有源码可推进 / 跑的是
 *  一份构建产物」在读数上**可区分**——此前两者共用那个恒 0 的 `max`。 */
export interface SourceWatch {
  /** watched   = 本内核目录里就能 stat 到被监视 `.ts`（dev 源树直跑的内核）；
   *  mirror    = 本内核目录里一个都没有，但它的**源树**里有 ⇒ 本内核是一份**构建产物**
   *              （dist bundle / 暂存拷贝），`dir`/`mtimeMs` 指向源树；
   *  unwatched = 两处都没有（装好的产物：盘上没有源可推进）。 */
  state: "watched" | "mirror" | "unwatched";
  /** 实际求值的目录（本内核目录，或它的源树目录）。 */
  dir: string;
  /** 该目录里被监视 `.ts` 的最新 mtime（epoch ms）。unwatched ⇒ 0，由 `state` 区分取值含义。 */
  mtimeMs: number;
}

/** 被监视源码的解析（`watched` / `mirror` / `unwatched`）。基准同 `sourceFilesMaxMtimeMs`（内核自身
 *  安装位置，⛔ 非 `--root`）。 */
export function sourceWatch(root: string, kind: DriverKind): SourceWatch {
  void root; // 参数保留（既有调用方/测试按 (root, kind) 传参）；基准是内核自身安装位置。
  const dir = resolveKernelScriptsDir();
  const own = watchedMax(dir, kind);
  if (own > 0) return { state: "watched", dir, mtimeMs: own };
  const src = kernelSourceScriptsDir();
  if (src) return { state: "mirror", dir: src, mtimeMs: watchedMax(src, kind) };
  return { state: "unwatched", dir, mtimeMs: 0 };
}

/** 被监视源码的最新 mtime（mtimeMs 的 max）。全部缺失/读失败 ⇒ 0。
 *  源码目录锚在本 kernel 自身安装位置（⛔ 非 root —— AC-203）；本内核自己目录里没有原始 `.ts` 时
 *  退回它的**源树**（见 `sourceWatch`）—— 跑在构建产物上的内核必须拿源树的 mtime 比，⛔ 不是恒 0。 */
export function sourceFilesMaxMtimeMs(root: string, kind: DriverKind): number {
  return sourceWatch(root, kind).mtimeMs;
}

/** 源码是否推进到 sinceMs 之后（任一被监视文件 mtimeMs > sinceMs ⇒ true）。纯函数，可单测。
 *  ⚠️ unwatched（无源可推进）⇒ 恒 false；调用方若要区分「未推进」与「无源」，读 `sourceWatch().state`。 */
export function sourceChangedSince(root: string, kind: DriverKind, sinceMs: number): boolean {
  return sourceFilesMaxMtimeMs(root, kind) > sinceMs;
}

// ── Layer 0 · supervisor 陈旧判定（gap-supervisor-never-self-refreshes-no-detector）────────────────
// 源码自刷新（AC-184）住在 supervisor 的 sourceCheck 里，`:958` 杀的是 child——【只有 driver】，从不
// 包括 supervisor 自己。supervisor 是常驻前台进程（runSupervisor `:967` 永不 resolve），它内存里的
// kernel 是启动那一刻的版本、此后永不刷新；而 driver-runtime.ts 本身就在 SHARED_SOURCE_FILES 里——改它
// 会重启 driver，却改不动持有该逻辑的 supervisor。两个后果：① 早于该功能启动的 supervisor 连刷新循环
// 都没有 ⇒ 其 driver 永不自愈（实测 quality 跑 2 天 8 小时陈旧代码）；② supervisor 半边的任何改动对在跑
// 的 supervisor 静默无效。本段新增一个【直接量】：supervisor 进程启动时刻 vs 被监视源码最新 mtime，
// 陈旧即报进 aliveness()/status；读不到启动时刻 ⇒ not-evaluated（⛔ 与「新鲜」同形，硬规则 3b/4b）。

/** 读 /proc/<pid>/stat 的 starttime（field 22，USER_HZ 时钟 tick 数，自 boot 起）。读失败/非负非法
 *  ⇒ null。偏移与 supervisor-observe.sh 的 stat_fields 一致：rfind(")") 后 split，fields[0]=state
 *  （field 3）… fields[19]=starttime（field 22）。 */
function procStartTicks(pidOrSelf: number | "self"): number | null {
  try {
    const stat = fs.readFileSync(pidOrSelf === "self" ? "/proc/self/stat" : `/proc/${pidOrSelf}/stat`, "utf8");
    const idx = stat.lastIndexOf(")");
    if (idx < 0) return null;
    const fields = stat.slice(idx + 2).trim().split(/\s+/);
    const ticks = Number(fields[19]);
    return Number.isFinite(ticks) && ticks >= 0 ? ticks : null;
  } catch {
    return null;
  }
}

/** /proc/uptime 第一字段（系统 BOOTTIME 秒，float，亚秒精度）。读失败/非法 ⇒ null。 */
function systemUptimeSeconds(): number | null {
  try {
    const n = Number(fs.readFileSync("/proc/uptime", "utf8").trim().split(/\s+/)[0]);
    return Number.isFinite(n) && n >= 0 ? n : null;
  } catch {
    return null;
  }
}

let _clkTck: number | null = null;

/** sysconf(_SC_CLK_TCK)——USER_HZ，/proc/<pid>/stat starttime 的 tick 单位（tick/秒）。Node 无 sysconf
 *  绑定，从本进程自身 /proc/self/stat starttime 与 /proc/uptime 推导（两读数独立于任何目标 pid、都读
 *  宿主——⛔ 不写死宿主依赖字面量，硬规则 4 推论二）：selfTicks / (systemUptime − nodeUptime) = tick/秒。
 *  推导失败（/proc 缺失/进程初起 elapsed≤1s 噪声大）⇒ 回退 100（Linux x86_64/arm64 的 USER_HZ）。 */
function clockTicksPerSecond(): number {
  if (_clkTck !== null) return _clkTck;
  try {
    const selfTicks = procStartTicks("self");
    const uptime = systemUptimeSeconds();
    const elapsed = uptime != null ? uptime - process.uptime() : null; // boot → 本进程 exec 的秒数（按 kernel 时钟）
    if (selfTicks !== null && elapsed != null && elapsed > 1) {
      const clk = selfTicks / elapsed;
      if (Number.isFinite(clk) && clk > 0) {
        _clkTck = clk;
        return clk;
      }
    }
  } catch { /* fall through to fallback */ }
  _clkTck = 100;
  return _clkTck;
}

/** 进程启动时刻（epoch ms）。读不到 /proc 或 uptime ⇒ null（= not-evaluated，⛔ 不是「新鲜」）。
 *  ⛔ 不用 /proc/stat 的 btime（整数秒，丢掉 boot 的小数秒 ⇒ 进程启动时刻系统性偏早最多 ~1s，实测
 *  ~318ms，会把「刚启动的 supervisor」误判为陈旧——gap-supervisor-never-self-refreshes-no-detector）：
 *  改用 Date.now()（REALTIME 现在）− (uptime − starttime/CLK_TCK)（BOOTTIME 自进程启动以来经过的
 *  秒数），两者都有亚秒精度，⛔ 不引 btime 截断误差。 */
export function procStartTimeMs(pid: number): number | null {
  const ticks = procStartTicks(pid);
  const uptime = systemUptimeSeconds();
  if (ticks === null || uptime === null) return null;
  const elapsedMs = (uptime - ticks / clockTicksPerSecond()) * 1000;
  return Math.round(Date.now() - elapsedMs);
}

/** supervisor 陈旧判定结果。state=not-evaluated 表示读不到 supervisor 进程启动时刻（⛔ 与「新鲜」同形，
 *  硬规则 3b/4b——「跑着旧代码的 supervisor」与「健康 supervisor」必须在读数上可区分）。 */
export interface SupervisorStaleness {
  state: "fresh" | "stale" | "not-evaluated";
  /** supervisor 进程启动时刻（epoch ms）；读不到 ⇒ null。 */
  supervisorStartedAt: number | null;
  /** 被监视源码最新 mtime（epoch ms；unwatched ⇒ 0，见 `sourceWatch`）。 */
  sourceMtimeMs: number;
  /** 被监视源码的解析态（gap-ac259-frozen-reading-stale-staging-kernel）：`watched`（本内核目录里
   *  就有 .ts）/ `mirror`（本内核是构建产物，比的是它的**源树**）/ `unwatched`（盘上没有源可推进，
   *  装好的产物）。⛔ 独立取值：`fresh` 在 `unwatched` 下说的是「无源可推进」、在 `watched`/`mirror`
   *  下说的是「源码未推进」——两者必须可区分（硬规则 3b）。 */
  sourceWatch: SourceWatch["state"];
  /** 实际被求值的目录（`sourceWatch` 选中的那个；unwatched 时 = 本内核自己的目录）。 */
  sourceWatchDir: string;
}

/** 判定一个 supervisor 是否陈旧：supervisor 启动时刻 vs 被监视源码最新 mtime。源码推进到启动时刻之后
 *  ⇒ stale（supervisor 内存里的 kernel 早于盘上源码，sourceCheck 只重启 driver、永远改不动它自己）。
 *  supervisor pid 缺失/已死/读不到启动时刻 ⇒ not-evaluated。
 *
 *  ⚠️ 对被监视源码的解析走 `sourceWatch`：本内核是**构建产物**（dist bundle / pack-time 暂存拷贝）时
 *  比的是它的**源树**的 mtime —— 这正是 2026-09-15 的缺陷形：暂存树里只有 `.js`，旧的「只看自己
 *  目录」读法恒得 0，于是跑在 07:35 bundle 上、而源树已在 10:17 前进的常驻内核被报 `fresh`
 *  （与「一切正常」同形）。`sourceWatch` 把该形态报成 `mirror` 并给出真读数 ⇒ 该内核报 **stale**。 */
export function supervisorStaleness(
  root: string,
  kind: DriverKind,
  supervisorPid: number | null,
): SupervisorStaleness {
  const watch = sourceWatch(root, kind);
  const base = { sourceMtimeMs: watch.mtimeMs, sourceWatch: watch.state, sourceWatchDir: watch.dir };
  if (supervisorPid === null || !pidAlive(supervisorPid)) {
    return { state: "not-evaluated", supervisorStartedAt: null, ...base };
  }
  const supervisorStartedAt = procStartTimeMs(supervisorPid);
  if (supervisorStartedAt === null) {
    return { state: "not-evaluated", supervisorStartedAt: null, ...base };
  }
  return {
    state: watch.mtimeMs > supervisorStartedAt ? "stale" : "fresh",
    supervisorStartedAt,
    ...base,
  };
}

// ── Layer 0 · 已加载内核版本 vs 已安装版本（迁出到 driver-version-readings.ts）────────────────────
// 整簇（PATH 命中版本 / .quay/plugin 指引链接版本 / cmdline→内核 probe / loaded-vs-installed 判定）
// 已搬成叶子模块；本文件 import + 原样再导出，公开面不变。
// (finding gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines 第二簇)
import {
  loadedVersionReading,
  pathResolvedQuay,
  pathQuayVersionReading,
  pluginRootVersion,
  pointerReading,
  type PathQuayVersionReading,
  type PointerReadingState,
  type PointerReading,
} from "./driver-version-readings.ts";
export { loadedVersionReading, pathResolvedQuay, pathQuayVersionReading, pluginRootVersion, pointerReading };
export type { PathQuayVersionReading, PointerReadingState, PointerReading };

// ── Layer 0 · supervisor（respawn / pid 记账 / stop sentinel，由 promotion-driver-launch.sh 港进）────
// 仓库里只此一份 respawn 循环；kind 差异由 DRIVER_KINDS 数据表驱动（⛔ 非两份代码分支）。

/** supervisor 的完整运行态（__supervise 模式的前台进程里运行）。 */
export interface SupervisorOptions {
  root: string;
  kind: DriverKind;
  cap?: string;
  interval?: string;
  reconcileInterval?: string;
  /** 崩溃退避（秒）——driver 进程【非正常终止】后的重启间隔，⛔ 不是轮询节奏。
   *  正常节奏由 driver 自身常驻循环按 `drivers.yml <kind>.interval_ms`（或 `--interval`）决定，
   *  例程型（goal/quality/meta/outer）与任务型（promotion/worker）是同一分工。两者混淆会产出
   *  「drivers.yml 声明 30s、实际每 5s 一轮」的读数
   *  （gap-drivers-yml-interval-not-honored-for-routine-kinds）。 */
  restartDelaySecs: number;
  runId: string;
}

/** respawn 循环（run_supervisor 港进）：spawn driver →（⛔ 只替【不自写】的 kind 写 driver pid）→ wait →
 *  stop sentinel 则退出，否则 sleep restartDelaySecs 后重拉。每次重拉写一条 supervisor 事件。
 *
 *  ⚠️ driver pid 文件的**写者**决定了它读数的含义（见 aliveness 与 startKind 的头注释）：
 *  `pidSelf=true` 的 kind，写者是【驱动自己】（进入常驻循环后写 --pid-file）⇒ 该文件是「已就绪」；
 *  supervisor 在 spawn 时抢先写同一个文件会把「刚 spawn 出来」伪装成「已就绪」
 *  （gap-driver-start-false-confirms-unsettled-driver 的根因）。 */
export async function runSupervisor(opts: SupervisorOptions): Promise<number> {
  const spec = DRIVER_KINDS[opts.kind];
  const st = statePaths(opts.root, opts.kind);
  const driverSibling = resolveKernelSibling(spec.driver);
  if (!driverSibling) {
    process.stderr.write(`driver-runtime: driver not found at ${path.join(resolveKernelScriptsDir(), spec.driver)}\n`);
    return 2;
  }
  fs.mkdirSync(path.join(opts.root, ".quay"), { recursive: true });

  // ── Layer 0 · 控制面（SPEC §7 阶段 A1 / AC-252）：六个 kind 全部从本共享骨架获得入站控制面 ────────
  // 宿主 = supervisor 进程本身（Layer 0；本文件头注释的 Layer 0 清单第 7 项「controlPlane MCP」）。
  // 端口由内核分配（serveKindControlPlane 缺省 port:0）⇒ 六个 kind 各起一个也不互撞；**实际端口**回写
  // supervisor 日志（可观测面，便于逐 kind 回读 URL/端口）。
  // 生命周期随宿主进程：SIGTERM/SIGINT / stop sentinel 退出即释放 listener，⛔ 不留孤儿 listener。
  // 起不来（SDK 缺失 / 端口耗尽）⇒ 如实记一条 error 行，⛔ 不静默——「控制面缺席」必须与「在跑」可区分
  // （硬规则 3b；这也让 AC2/AC6 的读数能取假）。
  let controlPlane: ControlPlaneHandle | null = null;
  const controlPlaneRel = path.posix.join(".quay", spec.controlFile);
  try {
    controlPlane = await serveKindControlPlane(opts.kind, opts.root);
    // 结构化运行时回读面（statePaths().controlPlaneFile）+ 人读日志一行。两者都写：日志是时间线，
    // JSON 是逐 kind 回读的机器面（AC2/AC6）。
    try {
      fs.writeFileSync(
        st.controlPlaneFile,
        JSON.stringify({ kind: opts.kind, url: controlPlane.url, port: controlPlane.port, pid: process.pid, rel: controlPlaneRel, at: ts() }) + "\n",
        "utf8",
      );
    } catch { /* 回读面写失败不致命；上面的日志行仍在 */ }
    appendLog(
      st.supervisorLog,
      `${ts()} supervisor: control plane kind=${opts.kind} listening at ${controlPlane.url} (port=${controlPlane.port}, rel=${controlPlaneRel})`,
    );
  } catch (e) {
    appendLog(
      st.supervisorLog,
      `${ts()} supervisor: control plane start FAILED for kind=${opts.kind} (rel=${controlPlaneRel}): ${e instanceof Error ? e.message : String(e)}`,
    );
  }
  const closeControlPlane = (): void => {
    if (!controlPlane) return;
    const h = controlPlane;
    controlPlane = null;
    // 退出即摘掉回读面：留下的 JSON 会让「控制面在跑」与「已经停了」同形（硬规则 3b）。
    try { fs.rmSync(st.controlPlaneFile, { force: true }); } catch { /* ignore */ }
    try { void h.close(); } catch { /* 进程即将退出，listener 随 fd 释放 */ }
  };

  // AC155：worker 并发缺省不再经 env 注入 QUAY_MAX_TASK_SUBAGENTS="5"（旧第三份并发真相源）——
  // 驱动自己经 driver-config 读 drivers.yml（resolveConcurrency → driverCap 单一真相源）。supervisor
  // 只透传显式 --cap/--concurrency（若有），⛔ 不再替驱动决定缺省并发。
  const env: NodeJS.ProcessEnv = { ...process.env };

  const args = driverArgvForKind(opts.root, opts.kind, {
    cap: opts.cap,
    interval: opts.interval,
    reconcileInterval: opts.reconcileInterval,
    pidFile: pidArgFile(opts.root, opts.kind),
    runId: opts.runId,
  });

  let child: ReturnType<typeof spawn> | null = null;
  let stopping = false;
  // 当前 driver 进程的启动时刻（epoch ms）——源码自刷新对照的基准（AC-184）。
  let driverStartedAt = 0;

  // 忽略 HUP（nohup 等价）：supervisor 由 startKind 以 detached 起（setsid），但直调/旧宿主可能发 HUP。
  process.on("SIGHUP", () => { /* ignore */ });
  process.on("SIGTERM", () => {
    stopping = true;
    closeControlPlane();
    if (child) { try { child.kill("SIGTERM"); } catch { /* gone */ } }
  });
  process.on("SIGINT", () => {
    stopping = true;
    closeControlPlane();
    if (child) { try { child.kill("SIGINT"); } catch { /* gone */ } }
  });

  const startDriver = (): void => {
    let logFd: number;
    try {
      logFd = fs.openSync(st.driverLog, "a");
    } catch {
      logFd = 2; // fall back to stderr if the log cannot be opened
    }
    child = spawn(process.execPath, [...(driverSibling.stripTypes ? ["--experimental-strip-types"] : []), driverSibling.path, ...args], {
      stdio: ["ignore", logFd, logFd],
      env,
    });
    driverStartedAt = Date.now();
    // ⛔ 只替【不自写 pid】的 kind 写（pidSelf=false = worker，它的 --pid-file 是 in-flight 文件）。
    // 自写 kind（promotion/outer/quality/meta/goal）的 driver pid 文件由【驱动自己】在进入常驻循环后写
    // （pidArgFile → statePaths().driverPidFile，见 DRIVER_KINDS[*].pidSelf）。这里若替它预写，文件就
    // 不再区分「走到了自己的循环」与「刚 spawn、还在 import、马上要 exit(1)」——start 的存活确认会
    // 退化成「进程存在 ≥250ms」，对「活 600ms 后退出」的驱动误报 `started:`（硬规则 4b：用代理量
    // 「进程存在」冒充直接量「走到常驻循环」）。
    if (child.pid && !spec.pidSelf) writePidFile(st.driverPidFile, child.pid);
    appendLog(st.supervisorLog, `${ts()} supervisor: started driver pid=${child.pid ?? "?"}`);
    child.on("exit", (code) => {
      appendLog(st.supervisorLog, `${ts()} supervisor: driver exited code=${code ?? "null"}`);
      if (logFd !== 2) { try { fs.closeSync(logFd); } catch { /* ignore */ } }
      child = null;
      if (stopping || fs.existsSync(st.stopSentinel)) {
        appendLog(st.supervisorLog, `${ts()} supervisor: stop sentinel present; exiting`);
        try { fs.rmSync(st.stopSentinel, { force: true }); } catch { /* ignore */ }
        process.exit(0);
      }
      // ⛔ 本行是【崩溃退避】，不是轮询节奏（gap-drivers-yml-interval-not-honored-for-routine-kinds）：
      // 一个正常工作的 driver 是【常驻】的——它在自身循环里 sleep `<kind>.interval_ms` 后继续跑下一轮，
      // 进程不退出，本行因此永不执行。本行只在该 driver 进程意外终止之后生效（崩溃 / 被下面的源码自刷新
      // SIGTERM / 退出码非 0），作用是避免热重启风暴。
      // ⇒ 诊断口诀：supervisor 日志里【重启间隔恒等于 restartDelaySecs】时，先怀疑「driver 没有进入
      //   常驻循环」（它的 --interval / drivers.yml 值因此从未参与节奏），而不是「interval_ms 没生效」。
      appendLog(st.supervisorLog, `${ts()} supervisor: respawning driver in ${opts.restartDelaySecs}s`);
      setTimeout(startDriver, opts.restartDelaySecs * 1000);
    });
  };

  startDriver();

  // 源码自刷新（AC-184）：逐轮对照被监视源码 mtime 与 driver 启动时刻，源码推进到启动时刻之后 ⇒
  // SIGTERM driver 复用既有 exit→respawn 循环（⛔ 不新建并行重启机制）。轮询间隔 = restartDelaySecs
  // （测试传 1s ⇒ 快；生产缺省 5s ⇒ 慢，源码陈旧 ≤ ~2×restartDelaySecs 即自愈）。事件落 supervisor 日志
  // （⛔ 静默重启——硬规则 9「可见性 ≠ 执行」）。respawn 间隙 child=null ⇒ 跳过（不 SIGTERM 空引用）。
  const sourceCheckIntervalMs = Math.max(opts.restartDelaySecs, 1) * 1000;
  const sourceCheck = setInterval(() => {
    if (stopping || !child || driverStartedAt <= 0) return;
    // ⛔ 只对 **watched** 的 kind 重启 child：child 重启只有在它**从盘上源码**重载时才会换版本
    // （dev 源树直跑）。**mirror**（本内核是构建产物）下 child 重启加载的是**同一个 bundle** ⇒
    // 换不了版本、只是白重启一轮（gap-ac259-frozen-reading-stale-staging-kernel）。构建产物内核的
    // 「陈旧」由 `driver-anchor.ts` 的 bundleStale 支处理（目标 = 源树里更新的那份 bundle）。
    if (sourceWatch(opts.root, opts.kind).state === "watched" && sourceChangedSince(opts.root, opts.kind, driverStartedAt)) {
      appendLog(
        st.supervisorLog,
        `${ts()} supervisor: source changed (mtime=${sourceFilesMaxMtimeMs(opts.root, opts.kind)} > driver_start=${driverStartedAt}); restarting driver`,
      );
      try { child.kill("SIGTERM"); } catch { /* gone */ }
    }
  }, sourceCheckIntervalMs);
  // 本 timer 不单独保活（unref）：supervisor 的存活由 child 子进程句柄 + respawn setTimeout 共同维持；
  // stop sentinel → exit 路径仍由 child 的 exit 事件驱动（process.exit 会一并拆掉本 timer）。
  sourceCheck.unref();

  // supervisor 是常驻前台进程：靠 child 的 exit 事件驱动，永不 resolve（被 SIGTERM/stop sentinel 退出）。
  return new Promise<number>(() => {});
}

/** driver pid 文件读数的**含义**由写者决定（唯一正本；⛔ 别在别处再描述一遍）。
 *  `true`  ⇒ 该 kind 的 driver 在【进入常驻循环后】自写自己的 pid（DRIVER_KINDS[*].pidSelf，
 *            写者 = 驱动）⇒ `aliveness().driverAlive` 读的是「驱动走到了自己的循环」= 直接量。
 *  `false` ⇒ 驱动不自写（worker 的 --pid-file 是 in-flight 文件，由 appendWorkerPid 逐 worker 追加），
 *            driver pid 文件仍由 supervisor 在 spawn 时写 ⇒ `driverAlive` 读的是「子进程此刻存在」
 *            = 代理量（含「刚 spawn、还没起来」与「马上要退」）。
 *  ⚠️ 已知残留（gap-driver-start-false-confirms-unsettled-driver AC4 枚举项）：`false` 这一支仍是
 *  代理量 ⇒ `start --kind worker` 的存活确认仍可能对「未就绪」的 worker 驱动误报 `started:`。
 *  修它需要 worker-driver.ts 自写 driver pid 文件（本任务的 ## Touches 只含 driver-runtime.ts /
 *  其测试 / 任务体 ⇒ 不在本次改动面内，如实登记为残留而非静默）。 */
export function driverPidIsReadinessMarker(kind: DriverKind): boolean {
  return DRIVER_KINDS[kind].pidSelf;
}

/** 派生一个 kind 的 { supervisor_alive, driver_alive, running, deaths }（status 与 liveness 共用）。
 *  `driverPid`/`driverAlive` = **承载该 kind 常驻循环的那个进程**：收敛形态（anchor 承载）下就是 anchor
 *  自己，旧形态下是 pid 载体指向的 driver 进程——两者的活性都是 `/proc` 直接量。
 *  （`driverPidIsReadinessMarker` 描述的是**旧形态**里 pid 载体的写者分工；收敛形态下那张文件可能不存在，
 *  见 `anchorHosts` 的注释。） */
export function aliveness(root: string, kind: DriverKind): {
  supervisorPid: number | null;
  driverPid: number | null;
  supervisorAlive: boolean;
  driverAlive: boolean;
  running: boolean;
  deaths: string[];
  /** supervisor 进程启动时刻（epoch ms）；读不到 ⇒ null（not-evaluated，⛔ 与「新鲜」同形）。 */
  supervisorStartedAt: number | null;
  /** supervisor 是否陈旧（其启动时刻早于被监视源码最新 mtime）。true=stale；false=fresh；null=
   *  not-evaluated（supervisor 缺失/已死/读不到启动时刻）。 */
  supervisorStale: boolean | null;
  /** gap-ac259-frozen-reading-stale-staging-kernel：被监视源码的解析态（`watched` / `mirror` /
   *  `unwatched`）。⛔ 独立取值：`supervisorStale=false` 在 `unwatched` 下说的是「盘上没有源可推进」、
   *  在 `watched`/`mirror` 下说的是「源码没推进到启动时刻之后」——先读这个字段再解释 `supervisorStale`
   *  （硬规则 3b：读不到输入不得与合格同形）。`mirror` 且 `supervisorStale=true` = **本内核跑的是
   *  一份比源树旧的构建产物**（暂存 dist / pack-time 快照）——那是本任务的核心读数。 */
  sourceWatch: SourceWatch["state"];
  /** 实际被求值的目录（`sourceWatch` 选中的那个）。 */
  sourceWatchDir: string;
  /** AC-255：承载该 kind 常驻循环的宿主模型。`anchor` = 收敛形态（一个进程承载全部 kind 循环）；
   *  `supervisor` = 旧的多进程形态。⛔ 两者必须不同形，否则「收敛了没」在读数上不可见。 */
  host: "anchor" | "supervisor";
  /** AC-255：anchor 进程 pid（无活 anchor ⇒ null）。 */
  anchorPid: number | null;
  /** gap-meta-anchorhosts：该 kind 的**轮心跳**读数（三态见 `KindHeartbeatReading`）。`running` 只在
   *  `state === "stalled"` 时为 false —— 承载进程活着但循环不再推进时，⛔ 不得继续报 running:true。 */
  heartbeat: KindHeartbeatReading;
} {
  const st = statePaths(root, kind);
  const spidRaw = readPidFile(st.supervisorPidFile);
  const dpidRaw = readPidFile(st.driverPidFile);
  const supervisorPid = /^\d+$/.test(spidRaw) ? Number(spidRaw) : null;
  const pidFilePid = /^\d+$/.test(dpidRaw) ? Number(dpidRaw) : null;
  const supervisorAlive = supervisorPid != null && pidAlive(supervisorPid);
  // AC-255（SPEC §7 阶段 C）：收敛后**没有 supervisor 进程**——该 kind 的常驻循环由 anchor 进程承载，
  // `.quay/<prefix>.pid` 写的是 anchor 的 pid（六个 kind 同一个 pid）。此时 `running` 的直接量是
  // 「承载进程活着 ∧ 该 kind 已被 anchor 接管」，⛔ 不是「supervisor ∧ driver 双活」（那会恒 false，
  // 把收敛后的「在跑」读成「死了」——硬规则 3b 的镜像：读不懂输入 ⇒ 报了一个假死亡）。
  const host = anchorHosts(root, kind);
  const limitMs = kindSilenceMs();
  // ── gap-meta-anchorhosts-2：托管关系的【第三条证据】────────────────────────────────────────────
  // 现场（任务 Finding，meta-driver 机械采集 2026-12-18T05:00:10Z）：`drivers.promotion.running=false`，
  // 而同一刻六个 kind 里五个的**自己的 round 载体**在 54–74s 前刚推进过（promotion 的 lastRoundOutcome
  // 还是 verified）。`anchorHosts()` 的托管判据只有两条（回读面 `anchor.json` 点名 / 逐 kind pid 载体写着
  // anchor 的 pid），而后者按它自己的注释**在收敛形态下本来就可能不存在** ⇒ 一个 live anchor **实际在
  // 循环**、只是回读面没点名的 kind 被读成 `running:false` / `driver_alive:false`。
  // ⇒「未按发布态托管」与「循环死了」在 handler-routing 轴上同形（硬规则 4b：代理量在停摆时恰好也
  //   看不出停摆；硬规则 3b：读不懂输入 ⇒ 报了一个假死亡）。
  // 第三条证据：**anchor 进程活着 ∧ 该 kind 自己的轮心跳在静默窗内推进过** ⇒ 它的循环确实在推进。
  // 三处边界（缺一不可）：
  //   · anchor 必须**活着**——`host.anchorPid` 只在 `pidAlive(anchor.pid)` 为真时非 null（/proc 直接量）；
  //     anchor 死时**不**采信这条证据（负控制：新鲜载体也不能把推进归因给一个不存在的宿主）。
  //   · 只读该 kind **自己的**轮载体里末条 round 的 `ts`（`roundHeartbeatProbe`；⛔ 不用 mtime——
  //     `quality-round.jsonl` 有第二写者，见它的注释），并与看门狗**同一个**上限（`limitMs`）。
  //   · 拿不到这个量（无载体 / 读不懂 / 无 ts / 判定关闭）⇒ **没有证据**（⛔ 不把「没输入」当「已推进」，
  //     也⛔ 不把它当「已停摆」——那是把仪器的缺口伪装成 kind 的死亡，硬规则 3b）。
  // ⛔ 不改 `anchorHosts()` 本身：它还决定 `stop` 的路由（`anchorOwns`），把「载体在推进」当成「anchor
  //   拥有这个 kind」会让 stop 走 anchor 路径而不去杀一个仍在写的 legacy 循环——正是 `anchorOwns` 注释里
  //   记录的孤儿事故形态。⇒ 只修**读数面**（本函数），不动控制面。
  // ⛔ 若逐 kind pid 载体上写着**一个活着的、不是 anchor 的**进程，那就是「谁在跑」的直接反证 ⇒ 不采信
  //   第三条证据（legacy→anchor 迁移期，旧的孤儿循环仍可能写同一个载体；`anchorOwns` 的注释记录了那次
  //   四组 supervisor+driver 继续派发的事故）。此处只影响**读数面**，不改变 `anchorOwns` 的路由判断。
  const legacyClaimant = pidFilePid !== null && pidFilePid !== host.anchorPid && pidAlive(pidFilePid);
  let hosted = host.hosted;
  if (!hosted && host.anchorPid !== null && !legacyClaimant) {
    const progress = roundHeartbeatProbe(root, kind);
    const silentMs = progress.lastTsMs === null ? null : Math.max(0, Date.now() - progress.lastTsMs);
    if (limitMs > 0 && silentMs !== null && silentMs <= limitMs) hosted = true;
  }
  // **承载该 kind 常驻循环的进程**：anchor 承载时**就是 anchor 自己**（`host.anchorPid`），
  // ⛔ 不是「pid 载体文件里碰巧写着谁」——那张文件是**循环的产物**，收敛形态下可能压根不存在（生产
  // 实测 6 个 kind 里 5 个没有它，见 anchorHosts 的注释）。`driver_pid`/`driver_alive` 的语义是
  // 「跑这个 kind 的进程是谁 / 它活着吗」，故收敛形态下报 anchor 的 pid 与活性——这也正是 driver-anchor
  // 文档写死的载体约定（`.quay/<prefix>.pid` 六个文件一个 pid）。直接量：`pidAlive` 读 `/proc`。
  // ⚠️ `gap-driver-status-misreports-anchor-hosted-kind-as-down` 的另一半：`packages/quay/src/cli/
  //   server.ts` 用 `driver_alive !== 1` 判「这个 kind 的循环没在转」⇒ ⛔ 不能只修 `running` 而让
  //   `driver_alive` 继续报 0（那只是把一个字段的假死搬到另一个字段）。
  const driverPid = hosted ? host.anchorPid : pidFilePid;
  const driverAlive = driverPid != null && pidAlive(driverPid);
  // 「有没有一个活着的承载进程」—— 它**不是** `running`（见本函数末尾的心跳那一段）。
  const hostAlive = hosted ? driverAlive : supervisorAlive && driverAlive;
  const deaths: string[] = [];
  if (!hosted) {
    // supervisor 死：pid 文件在而进程不在。
    if (supervisorPid != null && !supervisorAlive) deaths.push("supervisor_dead");
    // 孤儿 driver：supervisor 死而 driver 进程还在 —— ⛔ 不算「在跑」（AC3(b)）。
    if (!supervisorAlive && driverAlive) deaths.push("driver_orphaned");
  } else if (supervisorPid != null) {
    // anchor 承载 && 仍有 supervisor pid 文件 ⇒ 残留（阶段 C 已退役 supervisor）。如实报出，⛔ 不静默。
    deaths.push("stale_supervisor_pidfile");
  }
  // driver 死：承载进程不在（收敛形态下 = anchor 不在，而 anchorHosts 已要求 anchor 活着 ⇒ 恒不触发；
  // 旧形态下 = pid 载体指向一个死进程）。
  if (driverPid != null && !driverAlive) deaths.push("driver_dead");
  // supervisor 陈旧判定（gap-supervisor-never-self-refreshes-no-detector）：只对【活着】的 supervisor
  // 有意义；缺失/已死/读不到启动时刻 ⇒ not-evaluated（null），⛔ 不与「新鲜」（false）同形。
  // AC-255：anchor 承载时「宿主陈旧」判定的对象是 **anchor 进程**（supervisor 已退役）——同一个直接量
  // （宿主启动时刻 vs 被监视源码 mtime），换的只是宿主的 pid 从哪来。
  const hostPidForStaleness = hosted ? host.anchorPid : supervisorAlive ? supervisorPid : null;
  const staleness = supervisorStaleness(root, kind, hostPidForStaleness);
  // ── gap-meta-anchorhosts：`running` 的回答从「承载进程活着」变成「承载进程活着 ∧ 该 kind 的循环
  // 还在推进」────────────────────────────────────────────────────────────────────────────────────
  // 收敛形态下六个 kind 共用一个 anchor 进程 ⇒ 只看进程时，一个**已声明托管却不再推进**的 kind 循环
  // 在每一层读数上都与健康同形（实测 `drivers.quality.running=true` 而它的 round 载体停在 23 天前）。
  // 判据换成该 kind **自己的**轮心跳载体（三态见 `KindHeartbeatReading`），⛔ 不是「invoke 还没 settle」。
  // ⚠️ 只有 `stalled` 会翻 `running`：`not-evaluated`（载体缺失/读不懂/观测窗不足/判定关闭）**不**改变
  //   既有语义 —— 那会让「仪器没有输入」被伪装成「这个 kind 死了」（硬规则 3b 的镜像）。
  // ⚠️ `driver_alive` 仍是**进程**那一半（`stop` 等「有没有东西可停」的判据用它，⛔ 不用 `running`）。
  // 观测窗起点 = 宿主进程的启动时刻（`/proc`）；读不到时对 anchor 托管的 kind 回退到 `anchor.json`
  // 的 `startedAt`（同一个事实的第二个载体），⛔ 不回退成「没有宿主」——那会把一次 /proc 读失败
  // 报成 `no-host`。真的没有宿主（两处都读不到）⇒ `no-host`，那是**另一个**事实。
  let heartbeatHostStartedAt = staleness.supervisorStartedAt;
  if (heartbeatHostStartedAt === null && hosted) {
    const anchorStart = readAnchorStart(root);
    heartbeatHostStartedAt = anchorStart.evaluated ? anchorStart.started_at_ms : null;
  }
  const heartbeat = kindHeartbeat(root, kind, {
    limitMs,
    hostStartedAtMs: heartbeatHostStartedAt,
  });
  const running = hostAlive && heartbeat.state !== "stalled";
  if (heartbeat.state === "stalled") deaths.push("kind_heartbeat_stalled");
  return {
    supervisorPid,
    driverPid,
    supervisorAlive,
    driverAlive,
    running,
    deaths,
    supervisorStartedAt: staleness.supervisorStartedAt,
    supervisorStale: staleness.state === "stale" ? true : staleness.state === "fresh" ? false : null,
    sourceWatch: staleness.sourceWatch,
    sourceWatchDir: staleness.sourceWatchDir,
    host: hosted ? "anchor" : "supervisor",
    anchorPid: host.anchorPid,
    heartbeat,
  };
}

/** status 输出（JSON 与人类可读两态）。alive 与 running 同值（alive 是 AC139-3 字段名，running 保留
 *  backward compat）。carrier_path / carrier_records / last_record_ts / last_record_carrier 全部出自
 *  **同一个 carrierStats 读数**，但⛔ **不是同一个量**：carrier_path = 首个存在的载体（「谁在盘上」）；
 *  last_record_ts = 全载体末条 ts 最大值；last_record_carrier = **提供该 ts 的那个载体**（「从哪来」）。
 *  ⛔ 不得把 carrier_path 读成 last_record_ts 的来源——两者在真实工作区上会不同名
 *  （见 CarrierStats.lastTsCarrier 的实测；gap-driver-status-carrier-path-source-label-mismatch）。
 *  carrier_path 为 null ⇔ 无任何载体存在 ⇔ records=0（⛔ 不报一个不存在的路径——AC1/AC2）。
 *  carrier_files 是逐载体分解（哪个存在/哪个没有/各多少行）：让「新旧载体名并存」在读数上可见。
 *
 *  `loaded_version` / `loaded` / `installed` / `config_provider_path`（gap-driver-status-loaded-vs-
 *  installed-version-drift）：回答 `supervisor_stale` **结构上答不了**的那个问题——「跑着的那个进程
 *  加载的是哪一版内核」。`supervisor_stale` 对**装好的产物**恒报 `unwatched`-fresh（盘上没有源可推进），
 *  于是「落后 3 天的 anchor」与「一切正常」同形；本条比的是宿主进程**实际加载的**内核版本 vs 已安装版本。
 *  `path_quay_version` / `path_quay` / `path_quay_version_resolved`（gap-path-resolved-quay-version-not-in-
 *  driver-status）：第三个漂移源——**PATH 命中的 quay 是哪一版**（人敲 `quay ...` 实际跑的那一版）；
 *  前两个量都不回答它。⛔ 读不到一律 `not-evaluated`（硬规则 3b）、⛔ 只报不修 PATH。 */
export function statusForKind(root: string, kind: DriverKind, json: boolean, out: (s: string) => void): number {
  const spec = DRIVER_KINDS[kind];
  const a = aliveness(root, kind);
  const stats = carrierStats(root, kind);
  // 控制态（drain/resume 写的 halted / halted_by）：`status --all` 的每个 kind 条目都要带上它，
  // 否则「这个 kind 被有意停派发」与「它在跑但没活可派」在聚合里同形。⛔ 读的是**本 kind 自己的**
  // 控制态文件（spec.controlFile），经唯一实现 readControlState —— ⛔ 不在 CLI 侧再拼一次文件名
  // （那会是第二份命名约定，两边漂移时没有检查发现）。`evaluated:false` + `reason` 是硬规则 3b 的
  // 那一半：读不懂的载体**不得**与「读到了且未 halted」共用同一个取值（readControlState 此时按
  // fail-closed 给 halted=true）。
  const ctl = readControlState(root, process.env, path.posix.join(".quay", spec.controlFile));
  // 宿主进程：收敛形态 = anchor；旧多进程形态 = supervisor。⛔ 不用 driverPid——短命的 driver 子进程
  // 不是「加载了哪份内核」这个问题的主体（常驻宿主才是）。
  const lv = loadedVersionReading(root, a.host === "anchor" ? a.anchorPid : a.supervisorPid);
  // 第三个版本读数：PATH 命中的 quay 是哪一版（见本区「第三个漂移源」注释）。⛔ 与宿主进程无关——
  // 它读的是**查询者 shell 的 PATH**，回答「人敲 `quay ...` 跑的是哪一版」。⛔ 只报，不修 PATH。
  const pq = pathQuayVersionReading();
  // 第四个漂移源（项目指引链接 `.quay/plugin` vs Core 自身）：Core ⛔ 不写链接，只报漂移。见
  // pointerReading 的头注释。链接**不存在** = `retired`（2026-10-25 起缺省是正常态），⛔ 不是
  // `not-evaluated`；`not-evaluated` 只留给「在但读不懂」（硬规则 3b）。
  const ptr = pointerReading(root);
  // AC-255 能力半边：`running` 回答「有没有一个活着的承载进程」，**答不了**「这个 kind 的循环还在转
  // 吗」——收敛形态下六个 kind 共用一个 anchor，anchor 活着时全部报 `running=1`，哪怕其中两个的循环
  // 早已被移出期望态而停摆（2026-09-23 实测：`quality`/`meta` 停摆 264min，六个 kind 的 `running` 全是 1）。
  // ⇒ 声明状态是一条**独立**的读数，来自期望态 + 停机记录（见 `kindDeclaration`）。
  const declaration = kindDeclaration(root, kind);
  // 退出记录（gap-anchor-exit-without-trace-result-success）：`running`/`alive` 回答的是**此刻**有没有
  // 承载进程；它答不了「上一个 anchor 是怎么没的」。缺这条读数时，「排空后正常退出」与「被 SIGKILL」
  // 在 status 上同形（2026-12-04 现场：systemd `Result=success` + 三条生命周期日志全缺）。
  // ⛔ 四态各自独立（alive / exited:<kind> / unrecorded-exit / not-evaluated:<reason>），⛔ 不与
  // 「一切正常」共用取值（硬规则 3b）。
  const ax = readAnchorExitRecord(root);
  // 人类可读面：ts 与它的【来源】必须相邻出现；来源 ≠ carrier_path 时把「跨载体最大值」标注出来——
  // 否则读者会把行内先出现的 carrier_path 当成这个 ts 的来源（正是本任务修的缺陷）。
  // ⛔ 只改打印的并置关系，不改任何取值规则（carrier_path 语义不变，由既有测试钉住）。
  const crossCarrier =
    stats.lastTsCarrier !== null && stats.lastTsCarrier !== stats.primaryPath ? " (cross-carrier max)" : "";
  if (json) {
    out(JSON.stringify({
      kind,
      supervisor_pid: a.supervisorPid,
      driver_pid: a.driverPid,
      supervisor_alive: a.supervisorAlive ? 1 : 0,
      driver_alive: a.driverAlive ? 1 : 0,
      alive: a.running ? 1 : 0,
      running: a.running ? 1 : 0,
      // gap-meta-anchorhosts：轮心跳三态 + 它的输入。`running` 在 `stalled` 时为 0 —— 缺这一组字段时
      // 一次「承载进程活着但循环停摆」会与「承载进程死了」共用同一个 `running:0`（硬规则 3b）。
      kind_heartbeat: a.heartbeat.state,
      kind_heartbeat_reason: a.heartbeat.reason,
      kind_heartbeat_stale_ms: a.heartbeat.staleMs,
      kind_heartbeat_limit_ms: a.heartbeat.limitMs,
      kind_heartbeat_last_progress_at: a.heartbeat.lastProgressAt,
      kind_heartbeat_carrier: a.heartbeat.carrier,
      kind_heartbeat_present: a.heartbeat.present,
      carrier_path: stats.primaryPath,
      carrier_records: stats.records,
      // 存在但读不出的载体（硬规则 3b）：`carrier_records` 只是**已读**行数之和，一个读不出的载体
      // 贡献 0 —— 没有这个字段时「载体读不出」与「载体为空」在 JSON 上同形
      // （gap-meta-collectdriverreadings：V8 字符串上限曾把活驱动的 carrier_records 折成 0）。
      carrier_unreadable: stats.unreadable,
      last_record_ts: stats.lastTs,
      // ts 的【来源】单列：`carrier_path` 是「首个存在」，⛔ 不是「供这个 ts 的那个」。
      last_record_carrier: stats.lastTsCarrier,
      carrier_files: stats.files,
      supervisor_started_at: a.supervisorStartedAt,
      supervisor_stale: a.supervisorStale === true ? "stale" : a.supervisorStale === false ? "fresh" : "not-evaluated",
      // gap-ac259-…：`supervisor_stale` 的**输入从哪来**必须与它相邻可读——`watched`（本内核目录里就有
      // .ts）/ `mirror`（本内核是构建产物，比的是源树）/ `unwatched`（盘上没有源可推进）。⛔ 没有这个
      // 字段时，「跑在陈旧构建产物上」与「一切正常」在同一个 `fresh`/`stale` 取值里不可区分（硬规则 3b）。
      source_watch: a.sourceWatch,
      source_watch_dir: a.sourceWatchDir,
      // AC-255：宿主模型（anchor=收敛形态 / supervisor=旧多进程形态）+ anchor pid。⛔ 两者不同形。
      host: a.host,
      anchor_pid: a.anchorPid,
      // 已加载内核版本 vs 已安装版本（见本节头注释）。`loaded_version` 四态各自独立——`not-evaluated`
      // （读不到运行记录/宿主已死）⛔ 不与 `current` 同形（硬规则 3b）；`ahead` 与 `behind` 也不同形
      // （源树检出里 anchor 跑的是比注册表更新的一版，并进 `behind` 会报一个方向错的读数）。
      loaded_version: lv.state,
      loaded: lv.loaded,
      installed: lv.installed,
      installed_at: lv.installedAt,
      installed_source: lv.installedSource,
      loaded_version_relation: lv.relation,
      loaded_kernel: lv.loadedKernel,
      loaded_kernel_source: lv.loadedKernelSource,
      loaded_version_reason: lv.reason,
      // 第二个漂移源（`.quay/config.yml` provider `path` 的版本段），独立取值。
      config_provider_path: lv.configProviderPath,
      config_provider_path_version: lv.configProviderPathVersion,
      // 第三个漂移源（PATH 命中的 quay）：`path_quay_version` 四态各自独立——找不到 quay / 推不出版本 /
      // 注册表读不出 ⇒ `not-evaluated`，⛔ 不与 `current` 同形（硬规则 3b）。`path_quay` 是命中的 realpath。
      path_quay_version: pq.state,
      path_quay: pq.path,
      path_quay_version_resolved: pq.version,
      path_quay_version_relation: pq.relation,
      path_quay_version_reason: pq.reason,
      // 第四个漂移源（项目指引链接 `.quay/plugin` vs Core 自身插件根）。五态各自独立；链接**不存在**
      // = `retired`（已退役，缺省是正常态）；`not-evaluated` 只留给「在但读不懂」，⛔ 两者不同形（硬规则 3b）。
      pointer: {
        state: ptr.state,
        core_version: ptr.coreVersion,
        core_root: ptr.coreRoot,
        link_target: ptr.linkTarget,
        link_version: ptr.linkVersion,
        reason: ptr.reason,
      },
      // AC-255 能力半边：本 kind 相对**期望态**的声明状态。四态各自独立（⛔ 不与 `alive`/`running` 同形）：
      // `declared` / `stopped-explicitly`（操作员有意停机）/ `not-declared`（**静默脱离期望态**）/
      // `not-evaluated`（读不懂期望态或停机记录）。缺这个字段时，「六个循环里有两个没在转」与
      // 「一切正常」在所有既有字段上都同形 —— `alive` 读的是**承载进程**，不是这个 kind 的循环。
      declaration: declaration,
      // 控制态读数（drain/resume 写的 halted/halted_by/halted_at + 自动收紧闸 relax_halted）。
      // `evaluated:false` ⇒ 载体读不懂（parseError 非空），此时 halted 按 fail-closed 为 true —— 两个
      // 字段合起来才区分「读到了且放行」与「读不懂」（硬规则 3b）。
      control: {
        evaluated: ctl.parseError === null,
        halted: ctl.state.halted,
        halted_by: ctl.state.halted_by,
        halted_at: ctl.state.halted_at,
        relax_halted: ctl.state.relax_halted,
        reason: ctl.parseError,
      },
      // 退出记录：`state` 是**判定**（四态），`detail` 是同一份记录的原始字段（⛔ 不复用 `state`
      // 的取值——`exitKind` 只对 `exited` 有意义，其余三态为 null）。
      anchor_exit: ax.state,
      anchor_exit_detail: ax.state === "not-evaluated" ? { reason: ax.reason } : "pid" in ax ? {
        pid: ax.pid,
        started_at: ax.startedAt,
        exit_kind: ax.state === "exited" ? ax.exitKind : null,
        reason: ax.state === "exited" ? ax.reason : null,
        exited_at: ax.state === "exited" ? ax.exitedAt : null,
      } : { reason: "malformed" },
    }) + "\n");
  } else {
    // 人类可读面：已加载版本读数**打在最前面**（第一行、第一个字段——一个落后 3 天的进程必须在读者
    // 看到 `supervisor_stale=fresh` 之前就先看到它）。`behind` 附 `quay driver restart` 的动作提示
    // （⛔ 只提示、⛔ 不自动重启——停/起常驻 anchor 的时机由人或 manager 决定）。
    // ⚠️ 仍是**一整行**（`driver-status-carrier-path.test.mjs` AC3 钉住「恰好一行正文 + 尾换行」）：
    // 「放在第一行」= 排在行首，⛔ 不是另起一行——另起一行会撞那条既有判据。
    const loadedHead =
      `loaded-version-${lv.state}: loaded=${lv.loaded ?? "null"} installed=${lv.installed ?? "null"}` +
      (lv.installedAt ? ` (installed_at ${lv.installedAt})` : "") +
      (lv.loadedKernel ? ` kernel=${lv.loadedKernel}` : "") +
      (lv.loadedKernelSource ? ` source=${lv.loadedKernelSource}` : "") +
      (lv.state === "behind"
        ? " — the running host loaded an OLDER kernel than the installed one: run `quay driver restart` to load it"
        : lv.state === "ahead"
          ? " — the running host loaded a NEWER kernel than the installed one (a source checkout in front of the registry)"
          : lv.state === "not-evaluated"
            ? ` — ${lv.reason ?? "no reason given"}`
            : "") +
      " · ";
    out(
      loadedHead +
      `${spec.prefix}: kind=${kind} · host=${a.host} anchor_pid=${a.anchorPid ?? "none"} · ` +
      `supervisor pid=${a.supervisorPid ?? "none"} alive=${a.supervisorAlive ? 1 : 0} · ` +
      `driver pid=${a.driverPid ?? "none"} alive=${a.driverAlive ? 1 : 0} · running=${a.running ? 1 : 0} · ` +
      // gap-meta-anchorhosts：`running=0` 的原因必须与它相邻可读 —— 「承载进程死了」与「循环停摆」在
      // 同一个 `running=0` 上不可区分（硬规则 3b）。三态 + 具名 reason。
      `heartbeat=${a.heartbeat.state}${a.heartbeat.reason ? `:${a.heartbeat.reason}` : ""}` +
      `${a.heartbeat.staleMs !== null ? `:stale_ms=${a.heartbeat.staleMs}` : ""}` +
      `${a.heartbeat.carrier ? `:carrier=${a.heartbeat.carrier}` : ""} · ` +
      `declaration=${declaration} · ` +
      // 控制态：`control.halted=...` 与 `control=NOT-EVALUATED(<reason>)` 各自独立取值——读不懂
      // 的载体不打印成 `halted=false`（硬规则 3b）。
      (ctl.parseError === null
        ? `control.halted=${ctl.state.halted} control.halted_by=${ctl.state.halted_by ?? "null"} · `
        : `control=NOT-EVALUATED(${ctl.parseError}) · `) +
      // 退出记录（单列一个字段，⛔ 不并进 `alive=`/`running=` 的告警尾巴——那会让「无痕退出」与
      // 「一切正常」共用同一个值，硬规则 3b）。四态：alive / exited:<kind> / unrecorded-exit /
      // not-evaluated:<reason>；后两者各自带自己的原因，靠猜区分不了。
      `anchor_exit=${ax.state === "exited" ? `exited:${ax.exitKind}` : ax.state === "not-evaluated" ? `not-evaluated:${ax.reason}` : ax.state}` +
      `${ax.state === "exited" && ax.reason ? ` (${ax.reason})` : ""}` +
      `${ax.state === "unrecorded-exit" ? ` (pid=${ax.pid} started_at=${ax.startedAt ?? "unknown"} left NO exit record)` : ""} · ` +
      `supervisor_stale=${a.supervisorStale === true ? "stale" : a.supervisorStale === false ? "fresh" : "not-evaluated"} · ` +
      `source_watch=${a.sourceWatch} · ` +
      // ⛔ 不打印空串：显式 "null"（= 无载体存在），与 last_record_ts 的 null 表达同形（硬规则 3b）。
      `carrier_path=${stats.primaryPath ?? "null"} · carrier_records=${stats.records} · ` +
      // 「读不出」单列（⛔ 不并进 carrier_records=0）：空载体与读失败必须在同一行上可区分（硬规则 3b）。
      `carrier_unreadable=${stats.unreadable.length ? stats.unreadable.join(",") : "none"} · ` +
      `last_record_ts=${stats.lastTs ?? "null"}${crossCarrier} · ` +
      // ⛔ 紧邻上面那一项：这就是「这条 ts 从哪来」的答案（`carrier_path` 回答的是另一个问题）。
      `last_record_carrier=${stats.lastTsCarrier ?? "null"} · ` +
      `carrier_files=${stats.files.map((f) => `${f.name}:${f.exists ? f.records : "missing"}`).join(",")} · ` +
      // 第二个漂移源（provider `path` 的版本段）；已加载版本那三键已在行首（loadedHead）。
      // ⛔ 空值打印 "null"，⛔ 不打印空串（硬规则 3b）。
      `config_provider_path=${lv.configProviderPath}` +
      `${lv.configProviderPathVersion ? `:${lv.configProviderPathVersion}` : ""} · ` +
      // 第三个漂移源（PATH 命中的 quay）：state + 从路径读出的版本 + 命中的 realpath。⛔ 读不到时显式
      // 报 `not-evaluated`（⛔ 不印空串、⛔ 不印 current——空串与「没问题」同形，硬规则 3b）。
      `path_quay_version=${pq.state}` +
      `${pq.version ? `:${pq.version}` : ""}` +
      `${pq.path ? `:path=${pq.path}` : ""}` +
      `${pq.state === "not-evaluated" && pq.reason ? ` (${pq.reason})` : ""} · ` +
      // 第四个漂移源（项目指引链接 `.quay/plugin` vs Core）：五态 + 两侧版本 + 链接目标。
      // ⛔ 读不到时报 `not-evaluated`、链接不存在报 `retired`（⛔ 不印空串、⛔ 不印 current——空串与
      // 「没问题」同形，硬规则 3b）；两种非常态各自附 reason，别让读者靠猜。
      `pointer=${ptr.state}` +
      `${ptr.linkVersion ? `:link=${ptr.linkVersion}` : ""}` +
      `${ptr.coreVersion ? `:core=${ptr.coreVersion}` : ""}` +
      `${(ptr.state === "not-evaluated" || ptr.state === "retired") && ptr.reason ? ` (${ptr.reason})` : ""}\n`,
    );
  }
  return 0;
}

/** liveness 输出（AC2 死亡告警 / AC3 supervisor 死检测）。检出死亡 ⇒ 写 DEATH 事件 + 退出 1；健康 ⇒
 *  写 ok 心跳 + 退出 0。 */
export function livenessForKind(root: string, kind: DriverKind, json: boolean, out: (s: string) => void): number {
  const spec = DRIVER_KINDS[kind];
  const a = aliveness(root, kind);
  const deaths = a.deaths.length > 0 ? a.deaths.join(",") : "none";
  if (json) {
    out(JSON.stringify({
      kind,
      supervisor_pid: a.supervisorPid,
      driver_pid: a.driverPid,
      supervisor_alive: a.supervisorAlive ? 1 : 0,
      driver_alive: a.driverAlive ? 1 : 0,
      running: a.running ? 1 : 0,
      // gap-meta-anchorhosts：`running=0` 的两条成因（承载进程死 / 循环停摆）必须可分（硬规则 3b）。
      heartbeat: a.heartbeat.state,
      heartbeat_reason: a.heartbeat.reason,
      deaths,
    }) + "\n");
  } else {
    out(
      `${spec.prefix}-liveness: kind=${kind} · supervisor_alive=${a.supervisorAlive ? 1 : 0} · ` +
      `driver_alive=${a.driverAlive ? 1 : 0} · running=${a.running ? 1 : 0} · ` +
      `heartbeat=${a.heartbeat.state}${a.heartbeat.reason ? `:${a.heartbeat.reason}` : ""} · deaths=${deaths}\n`,
    );
  }
  writeLivenessLog(root, kind, a.deaths, a.supervisorPid, a.driverPid);
  return a.deaths.length > 0 ? 1 : 0;
}

/** start 的【存活确认窗口】（秒，缺省值）。⚠️ 它不是「死亡判定窗」——窗口用尽只产出
 *  `start-pending`（第三种取值），死亡只在【决断信号】上判（见 startKind 的确认段注释）。 */
const DEFAULT_CONFIRM_TIMEOUT_SECS = 30;
/** 确认轮询间隔（ms）。轻量（读 pid 文件 + kill -0 判定），远小于窗口。 */
const CONFIRM_POLL_MS = 250;

/** 一个文件的末 N 行（报死因时贴出 supervisor 日志尾；读不到 ⇒ 空串，⛔ 不是「无死因」）。 */
function fileTailLines(file: string, n = 8): string {
  try {
    return fs.readFileSync(file, "utf8").split("\n").filter((l) => l.trim() !== "").slice(-n).join("\n");
  } catch {
    return "";
  }
}

// ── Layer 0 · anchor 承载 kind 的【循环代次】读数（gap-anchor-hosted-restart-false-negative-…）──────
//
// 缺陷（2026-10-20 第三方项目实测）：`restart --kind X` 的 stop 确认判据曾是
// `aliveness(root, X).running`。收敛形态下那个量读的是**承载进程（anchor）**的活性——六个 kind 共享同
// 一个进程，于是「X 的循环已经收尾、又因期望态被恢复而重新拉起」这件事在它上面**完全不可见**：
// CLI 在 60s 窗口末尾报 `stop-failed` / `restart-aborted`，而同一份 `.quay/anchor.log` 里
// `kind=X loop stopped` → `kind=X loop started` 只隔十几秒，且同刻 `quay driver start --kind X`
// 报 `already-running`。⇒ 报告的结局与真实结局相反（硬规则 3b 的镜像：读不懂「循环 vs 承载进程」的
// 区别 ⇒ 返回了一个与「没重起」同形的值）。
//
// 修法：判据换成**该 kind 自己的循环代次**——anchor 每写一行 `kind=<k> loop started`，代次 +1；
// `loop stopped` 是旧代次结束的直接量。两者都由 anchor 自己 append 到 `.quay/anchor.log`，
// ⛔ 不是本 CLI 维护的在飞集合（硬规则 4b：不用被测对象自己产生的量之外的自造代理）。
//
// ⚠️ 三态（硬规则 3b）：日志缺失 / 读不懂 ⇒ `evaluated:false` + 具名 reason，调用方**回退到旧判据**
// （夹具与旧宿主没有 anchor.log）。⛔ 不把「读不懂」折成「已停止」——那会把一次真实的「停不掉」报成
// `restarted-loop`（AC5 的反向控制正是这一支）。

/** anchor.log 里该 kind 的一条循环生命周期事件。 */
export interface AnchorLoopLifecycleEvent {
  kind: DriverKind;
  event: "started" | "stopped" | "returned";
  /** `started` 行里 anchor 自报的 pid（其余事件为 null）。 */
  pid: number | null;
  /** 绝对行号（1-based）。增量读（`readAnchorLoopEventsSince`）的事件记 0（未定位绝对行号）。 */
  line: number;
  /** 截至本行（含）该 kind 的 `loop started` 累计次数 = **代次**（单调递增）。 */
  generation: number;
}

/** 一份代次快照。`eof` = 快照时的日志字节数：增量读从它开始，⛔ 不从 0 重扫（500ms 级轮询的代价）。 */
export type AnchorLoopLifecycleReading =
  | { evaluated: true; generation: number; lastEvent: AnchorLoopLifecycleEvent | null; eof: number; logFile: string }
  | { evaluated: false; reason: "missing" | "unreadable"; logFile: string };

/** anchor 写 lifecycle 行的唯一格式（`driver-anchor.ts` 的 startKindTask）：
 *  `2026-10-20T06:27:52Z anchor: kind=quality loop stopped`
 *  `2026-10-20T06:27:52Z anchor: kind=quality loop returned code=0 after 498224423ms`
 *  `2026-10-20T06:28:08Z anchor: kind=quality loop started (pid=1376399)`
 *  ⛔ `returned` **不是**「已停止」：anchor 可以紧接着 respawn 同一 kind（§6.1 事件循环重启）。 */
const ANCHOR_LOOP_LINE_RE = /^\S+ anchor: kind=([A-Za-z0-9_-]+) loop (started \(pid=(\d+)\)|stopped|returned code=-?\d+ after \d+ms)\s*$/;

function parseAnchorLoopLine(line: string, kind: DriverKind): { event: "started" | "stopped" | "returned"; pid: number | null } | null {
  const m = ANCHOR_LOOP_LINE_RE.exec(line);
  if (!m || m[1] !== kind) return null;
  if (m[2].startsWith("started")) return { event: "started", pid: m[3] !== undefined ? Number(m[3]) : null };
  if (m[2] === "stopped") return { event: "stopped", pid: null };
  return { event: "returned", pid: null };
}

/** 读**整个** anchor.log，返回该 kind 的最后一件事与累计代次（restart 的 before/after 用它：
 *  代次是绝对值，⛔ 不是「本进程见过的次数」）。 */
export function readAnchorLoopLifecycle(root: string, kind: DriverKind): AnchorLoopLifecycleReading {
  const logFile = anchorPaths(root).logFile;
  let raw: string;
  try {
    raw = fs.readFileSync(logFile, "utf8");
  } catch (e) {
    // ⛔ 只有 ENOENT 是「不存在」；其余（EACCES / EISDIR / …）是读不成，各自具名（同 readAnchorStateDetailed）。
    return { evaluated: false, reason: (e as NodeJS.ErrnoException)?.code === "ENOENT" ? "missing" : "unreadable", logFile };
  }
  let generation = 0;
  let lastEvent: AnchorLoopLifecycleEvent | null = null;
  const lines = raw.split("\n");
  for (let i = 0; i < lines.length; i++) {
    const ev = parseAnchorLoopLine(lines[i], kind);
    if (ev === null) continue;
    if (ev.event === "started") generation += 1;
    lastEvent = { kind, event: ev.event, pid: ev.pid, line: i + 1, generation };
  }
  return { evaluated: true, generation, lastEvent, eof: Buffer.byteLength(raw, "utf8"), logFile };
}

/** 只读 `[fromOffset, EOF)` 这一段（轮询用）。日志被截断/轮换（当前大小 < fromOffset）⇒ 具名
 *  `not-evaluated`：⛔ 不把「读不到增量」当成「没有新事件」（那会让一个重启被判成没发生）。 */
export function readAnchorLoopEventsSince(
  root: string,
  kind: DriverKind,
  fromOffset: number,
): { evaluated: true; events: AnchorLoopLifecycleEvent[]; eof: number } | { evaluated: false; reason: "missing" | "unreadable" | "rotated"; logFile: string } {
  const logFile = anchorPaths(root).logFile;
  let size: number;
  try {
    size = fs.statSync(logFile).size;
  } catch (e) {
    return { evaluated: false, reason: (e as NodeJS.ErrnoException)?.code === "ENOENT" ? "missing" : "unreadable", logFile };
  }
  if (size < fromOffset) return { evaluated: false, reason: "rotated", logFile };
  if (size === fromOffset) return { evaluated: true, events: [], eof: fromOffset };
  const buf = Buffer.alloc(size - fromOffset);
  let fd: number;
  try {
    fd = fs.openSync(logFile, "r");
    try { fs.readSync(fd, buf, 0, buf.length, fromOffset); } finally { fs.closeSync(fd); }
  } catch {
    return { evaluated: false, reason: "unreadable", logFile };
  }
  const text = buf.toString("utf8");
  // 只消费**完整行**：最后一段可能是正在写的那一行（appendFileSync 是单次 write，仍有读到的中间态）。
  const nl = text.lastIndexOf("\n");
  if (nl < 0) return { evaluated: true, events: [], eof: fromOffset };
  const complete = text.slice(0, nl);
  const eof = fromOffset + Buffer.byteLength(text.slice(0, nl + 1), "utf8");
  const events: AnchorLoopLifecycleEvent[] = [];
  for (const line of complete.split("\n")) {
    const ev = parseAnchorLoopLine(line, kind);
    if (ev !== null) events.push({ kind, event: ev.event, pid: ev.pid, line: 0, generation: 0 });
  }
  return { evaluated: true, events, eof };
}

/** 快照之后该 kind 的**循环状态增量**（⛔ 不是布尔，也不是「见到事件就算停」）。
 *
 *  · `unchanged`  —— 增量里没有 lifecycle 事件（旧代次仍在跑）；
 *  · `stopped`    —— **最后**一件事是 `loop stopped`（且其后没有 `loop started`）；
 *  · `restarted`  —— **最后**一件事是 `loop started`（旧代次已收尾**且**新一代已在跑）。
 *                   `stop` 与 `restart` 对这一态的解释不同 ⇒ 由调用方决定（见 `stopKindViaAnchor`），
 *                   ⛔ 不在这里替它们合并；
 *  · `returned`   —— 最后是 `loop returned`（anchor 可以 respawn 同一 kind，⛔ 不等于已停）；
 *  · `not-evaluated` —— 日志缺失/读不懂/被轮换。 */
export type AnchorLoopDelta =
  | { state: "unchanged" | "stopped" | "restarted" | "returned" }
  | { state: "not-evaluated"; reason: "missing" | "unreadable" | "rotated" };

/** 读 `[pre.eof, EOF)` 并回答「**最后**发生的是哪一件事」。看最后一件而不是「有没有出现过
 *  stopped」是必须的：`loop stopped` 之后 anchor 可能立刻 respawn（`loop started`），此时协议上
 *  该 kind **正在跑**——只匹配 `stopped` 会让 `stop --kind X` 把一个正在跑的循环报成已停。 */
export function readAnchorLoopDelta(root: string, kind: DriverKind, pre: AnchorLoopLifecycleReading): AnchorLoopDelta {
  if (!pre.evaluated) return { state: "not-evaluated", reason: pre.reason };
  const tail = readAnchorLoopEventsSince(root, kind, pre.eof);
  if (!tail.evaluated) return { state: "not-evaluated", reason: tail.reason };
  const last = tail.events.length > 0 ? tail.events[tail.events.length - 1] : null;
  if (last !== null) {
    if (last.event === "stopped") return { state: "stopped" };
    if (last.event === "started") return { state: "restarted" };
    return { state: "returned" };
  }
  // 增量里没有 lifecycle 事件 ⇒ 唯一能让「承载进程不在了」成为直接量的是 /proc（硬规则 4b）。
  const anchorPid = readAnchorPid(root);
  if (anchorPid === null || !pidAlive(anchorPid)) return { state: "stopped" };
  return { state: "unchanged" };
}

/** 该 kind 的**旧循环代次**是否已在快照之后结束：`loop stopped`（旧代次收尾的直接量）或
 *  `loop started`（新代次已起 ⇒ 旧代次必已收尾）。
 *
 *  ⛔ 三态不是布尔：
 *   · `stopped`       —— 有直接量（或 anchor 进程已不在 ⇒ 它承载的循环全部结束）；
 *   · `running`       —— 增量窗口里没有 lifecycle 事件（或只见到 `returned`——anchor 还可以 respawn），
 *                        且 anchor 仍活着；
 *   · `not-evaluated` —— anchor.log 缺失/读不懂/被轮换 ⇒ 调用方**回退到旧判据**（夹具形态），
 *                        ⛔ 不折成 `stopped`（那会把「停不掉」报成重启成功，AC5 的反向控制）。 */
export function anchorLoopStoppedSince(
  root: string,
  kind: DriverKind,
  pre: AnchorLoopLifecycleReading,
): "stopped" | "running" | "not-evaluated" {
  const d = readAnchorLoopDelta(root, kind, pre);
  if (d.state === "not-evaluated") return "not-evaluated";
  return d.state === "stopped" || d.state === "restarted" ? "stopped" : "running";
}

/** 存活确认的判决（⛔ 三态不是布尔——硬规则 3b：「查过且起来了」与「查不成/还没起来」必须不同形）。
 *  `confirmed` = supervisor 活 ∧ **driver 已就绪**（见下）且该读数被【连续两次】轮询都读到；
 *  `dead` = 决断信号（supervisor 已退出且无 driver）；`pending` = 窗口用尽而 supervisor 仍活
 *  （慢启动 / 崩溃-重拉循环）。
 *
 *  ⚠️「driver 已就绪」的定义是这条判据的**全部要害**（gap-driver-start-false-confirms-unsettled-driver）：
 *  pidSelf 类 kind 的就绪标记由**驱动自己在进入常驻循环后写**（driverPidIsReadinessMarker）⇒ 与宿主
 *  负载无关。⛔ 曾经的定义是「driver pid 文件在 ∧ 该进程存在 ≥250ms」——而 supervisor 在 spawn 时替
 *  驱动预写了那个文件 ⇒ 「文件在」只等于「spawn 过」。`CONFIRM_POLL_MS` 是个**定值**，其合理性依赖
 *  「进程从 spawn 到就绪的延迟 < 250ms」这个**宿主性质**（硬规则 4 推论二）⇒ 套件级并发把 node 启动
 *  推到 >250ms 后，守卫不再区分「起来了」与「刚 spawn 出来、活 600ms 就 exit(1)」，回到「报成功但
 *  实际死亡」。实测：boot ~50ms ⇒ `start-pending`+rc1（5/5）；boot ~600ms ⇒ `started:`+rc0（误报）。 */
export type ConfirmVerdict = "confirmed" | "dead" | "pending";

export interface ConfirmResult {
  verdict: ConfirmVerdict;
  driverPid: number | null;
  supervisorAlive: boolean;
  driverAlive: boolean;
  elapsedMs: number;
}

/** 等 driver 被确认存活（start 的【唯一】确认实现；spawn 路径与 already-running 路径共用，⛔ 不写两份）。
 *  `supervisorGone` = supervisor 是否已不在（决断信号），由调用方给：spawn 路径用 spawn 句柄的 exit
 *  事件（⛔ 不用 pidAlive——未 reap 的子进程是可 signal 的僵尸，见 startKind 注释）；already-running
 *  路径用 `pidAlive(pid)`（那个进程不是我们的子进程，无僵尸问题）。 */
async function awaitDriverConfirmation(
  root: string,
  kind: DriverKind,
  opts: { supervisorGone: () => boolean; confirmSecs: number },
): Promise<ConfirmResult> {
  const confirmStartedAt = Date.now();
  const deadline = confirmStartedAt + Math.max(0, opts.confirmSecs) * 1000;
  // 就绪判据 = `aliveness()` 的双活读数。它的**含义**由 driver pid 文件的写者决定，见
  // driverPidIsReadinessMarker：pidSelf 类是驱动自写的就绪标记（直接量，与负载无关）；worker 仍是
  // 「子进程存在」（代理量，残留见该函数的注释）。⛔ 本函数不再自己承担「分开起来了与刚 spawn 出来」
  // 这件事 —— 那件事的可靠实现是【让驱动自己写】，「等一个定值时长」做不到（硬规则 4 推论二）。
  //
  // 稳定判据：就绪读数必须被【连续两次】轮询都读到（`firstAliveAt` 起算 ≥ 一个轮询间隔）。⚠️ 它现在
  // 只承担**去抖**（挡住「写完就绪标记的同一瞬间就死了」这种单次采样噪声），⛔ 不再承担就绪判别 ——
  // 所以 `CONFIRM_POLL_MS` 的取值（250ms）不再影响正确性，只影响确认耗时；把它调大调小都不会让
  // 「未就绪」变成「已就绪」。⛔ 它也只推迟确认、不产生假死（慢启动照样在窗口内确认）。
  const settleMs = CONFIRM_POLL_MS;
  let firstAliveAt = 0;
  for (;;) {
    const a = aliveness(root, kind);
    if (a.supervisorAlive && a.driverAlive) {
      if (firstAliveAt === 0) firstAliveAt = Date.now();
      if (Date.now() - firstAliveAt >= settleMs) {
        return { verdict: "confirmed", driverPid: a.driverPid, supervisorAlive: true, driverAlive: true, elapsedMs: Date.now() - confirmStartedAt };
      }
    } else {
      firstAliveAt = 0;
    }
    if (opts.supervisorGone() && !a.driverAlive) {
      return { verdict: "dead", driverPid: a.driverPid, supervisorAlive: a.supervisorAlive, driverAlive: a.driverAlive, elapsedMs: Date.now() - confirmStartedAt };
    }
    if (Date.now() >= deadline) {
      return { verdict: "pending", driverPid: a.driverPid, supervisorAlive: a.supervisorAlive, driverAlive: a.driverAlive, elapsedMs: Date.now() - confirmStartedAt };
    }
    await sleep(CONFIRM_POLL_MS);
  }
}

/** 把「未确认存活」如实报出（⛔ 不静默、⛔ 不与已确认同形）：死/未确认两种取值 + supervisor 日志尾
 *  （死因在那里；⛔ 日志读不到时要说明「这不等于无死因」）。 */
function reportUnconfirmed(root: string, kind: DriverKind, v: ConfirmResult, confirmSecs: number, err: (s: string) => void): void {
  const st = statePaths(root, kind);
  const tail = fileTailLines(st.supervisorLog);
  if (v.verdict === "dead") {
    err(`start-failed: kind=${kind} — supervisor 已退出且无 driver 存活（elapsed_ms=${v.elapsedMs}）。死因（${st.supervisorLog} 尾）:\n`);
  } else {
    err(
      `start-pending: kind=${kind} — 确认窗口 ${confirmSecs}s 用尽，driver 未被确认存活` +
      `（supervisor alive=${v.supervisorAlive ? 1 : 0}，driver pid=${v.driverPid ?? "none"} alive=${v.driverAlive ? 1 : 0}，elapsed_ms=${v.elapsedMs}）。` +
      `⛔ 这不是死亡判定（慢启动 / 驱动崩溃-重拉循环与此同形）；复读用 quay driver status --kind ${kind}。日志尾:\n`,
    );
  }
  err(tail ? `${tail}\n` : "(supervisor 日志为空/读不到 —— ⛔ 这不等于「无死因」)\n");
}

/** start：无活 supervisor ⇒ 清孤儿驱动、spawn detached supervisor（setsid+nohup 等价）、**确认 driver
 *  真的活了**才报成功。有活 supervisor ⇒ already-running（⛔ 但同样要确认 driver 真活）。
 *
 *  gap-ac203-record-schema-has-no-kind-dimension（AC3/AC4）：本函数此前【无条件】打印
 *  `started: …` 并返回 0（statusForKind 恒返回 0），而 driver 根本没活时同样如此——「报成功但实际
 *  死亡」与「真的起来了」共用一种输出（硬规则 3b）。实测代价见 tasks/gap-ac203-record-schema-has-no-
 *  kind-dimension.md 的 Proposal（2026-09-13 三个 kind 全中，真实死因只写在目标项目内部日志里）。
 *
 *  修法：把两个信号【分开取值】，⛔ 不用「等 N 秒看有没有 pid」当死亡判据（那是把【慢】读成【死】）：
 *    · `started:`       supervisor 活 ∧ **driver 已就绪**（pidSelf 类 kind 的就绪标记由驱动自己在进入
 *                       常驻循环后写——见 driverPidIsReadinessMarker），且该读数被**连续两次**轮询读到
 *                       （去抖；就绪判别本身不再依赖轮询次数/间隔）—— 窗口内确认即成功。
 *                       ⛔ 「driver pid 文件在」只有在写者是驱动时才等于「已就绪」：supervisor 若在
 *                       spawn 时替它预写，该文件只证明「spawn 过」，确认会退化成「进程存在 ≥250ms」
 *                       （gap-driver-start-false-confirms-unsettled-driver；见 runSupervisor 的写者注释）。
 *    · `start-failed:`  我们 spawn 的那个 supervisor 进程**已退出** ∧ driver 不活 ⇒ 再也没有谁会拉起
 *                       driver。这是【决断信号】，与窗口大小无关（缺 driver 脚本、解释器不接受启动参数
 *                       等都在此列），并贴出 supervisor 日志尾作为死因。
 *    · `start-pending:` 窗口用尽而 supervisor **仍活着**（慢启动 / 驱动崩溃-重拉循环）⇒ 独立取值，
 *                       ⛔ 不报「死」、⛔ 不打印 `started:`。退出码非 0 = 「未确认」≠「死」。
 */
/** 阶段 C 的 start 路径（anchor 承载）：声明期望态 → 确保 anchor 在跑 → 等该 kind **自己的循环**就绪。
 *
 *  ⛔ 就绪判据 = `loopReadinessMarker()`（**该 kind 自己的** pid 载体写着一个活进程），⛔ **不是**
 *  `aliveness().running`：后者回答「这个 kind 有没有被一个活着的宿主承载」，而本函数要回答的是
 *  「它的循环**真的跑起来了**没有」——两者在收敛形态下**必须是取假值不同的两个量**，否则一个每轮必抛的
 *  kind 会被 `start` 报成成功（§6.1 的守卫实测过这条，见 driver-anchor.test.mjs）。
 *  ⚠️ `gap-driver-status-misreports-anchor-hosted-kind-as-down` 的残留（如实登记，⛔ 不静默）：生产实例里
 *  那 5 个「anchor 托管却没有 pid 载体」的 kind，`start --kind <k>` 会等满确认窗口并报 `start-pending`
 *  （**本任务之前就是这样**，本任务⛔ 未改变它——那需要一个「循环在产出」的直接量，超出本任务 Touches）。
 *  它的读数取自 `loopReadinessMarker` 的同一张文件；`status` 半边已由本任务修好（host=anchor/alive=1）。 */
async function startKindViaAnchor(
  root: string,
  kind: DriverKind,
  opts: StartOptions,
  out: (s: string) => void,
  err: (s: string) => void,
): Promise<number> {
  const confirmSecs = Math.max(0, opts.confirmTimeoutSecs ?? DEFAULT_CONFIRM_TIMEOUT_SECS);
  const t0 = Date.now();

  const before = aliveness(root, kind);
  // ⛔ 判据是「**本 kind 自己的**循环就绪」而不是 `aliveness().running`（承载关系）——理由见本函数的
  // 文档注释。在 anchor 路径下这条与旧 `before.running`（旧语义 = `hosted ∧ driverAlive`，而 driverAlive
  // 读的正是同一张 pid 载体）**逐字等价** ⇒ 对 `start` 是无行为变更的改写。
  if (loopReadinessMarker(root, kind)) {
    // §6.9 不变式 1：已在跑 ⇒ no-op（⛔ 不是静默重启）。
    out(`already-running: host=${before.host} anchor pid=${before.anchorPid ?? "none"} driver pid=${before.driverPid ?? "?"}\n`);
    return statusForKind(root, kind, true, out);
  }

  // ① 声明期望态（把该 kind 加进集合；⛔ 不覆盖别的 kind —— `quay driver start --kind X` 只加 X）。
  updateDesired(root, kind, true, "quay-driver-start", {
    cap: opts.cap,
    interval: opts.interval,
    reconcileInterval: opts.reconcileInterval,
    runId: opts.runId,
  });

  // ② 确保 anchor 进程在跑（幂等：活着就不重起 —— 那会打断其余 kind 在飞的工作，§6.9 不变式 2）。
  let anchorPid = readAnchorPid(root);
  if (anchorPid === null || !pidAlive(anchorPid)) {
    const r = spawnAnchor(root);
    if (r.error !== null || r.pid === null) {
      err(`start-failed: kind=${kind} — cannot spawn driver anchor: ${r.error ?? "no pid"}\n`);
      return 1;
    }
    anchorPid = r.pid;
  }

  // ③ 等该 kind **自己的循环**就绪（判据 = `loopReadinessMarker`，见本函数的文档注释）；anchor 进程死了
  //    ⇒ 决断信号。
  for (;;) {
    const cur = aliveness(root, kind);
    if (loopReadinessMarker(root, kind)) {
      out(`started: anchor pid=${anchorPid} kind=${kind} driver pid=${cur.driverPid ?? "?"} confirmed_ms=${Date.now() - t0}\n`);
      return statusForKind(root, kind, true, out);
    }
    if (!pidAlive(anchorPid)) {
      err(`start-failed: kind=${kind} — driver anchor pid=${anchorPid} exited before the loop became ready (elapsed_ms=${Date.now() - t0}). 锚日志尾（${anchorPaths(root).logFile}）:\n`);
      err(`${fileTailLines(anchorPaths(root).logFile) || "(anchor 日志为空/读不到 —— ⛔ 这不等于「无死因」)"}\n`);
      return 1;
    }
    if (Date.now() - t0 >= confirmSecs * 1000) {
      err(
        `start-pending: kind=${kind} — 确认窗口 ${confirmSecs}s 用尽，anchor pid=${anchorPid} 仍活着但该 kind 的循环未被确认就绪` +
        `（readiness_marker=${loopReadinessMarker(root, kind) ? 1 : 0}，host=${cur.host}，carrier_last_ts=${carrierStats(root, kind).lastTs ?? "null"}，elapsed_ms=${Date.now() - t0}）。` +
        `⛔ 这不是死亡判定（慢启动 / 崩溃-重拉循环与此同形）；复读用 quay driver status --kind ${kind}。锚日志尾:\n`,
      );
      err(`${fileTailLines(anchorPaths(root).logFile) || "(anchor 日志为空/读不到 —— ⛔ 这不等于「无死因」)"}\n`);
      return 1;
    }
    await sleep(CONFIRM_POLL_MS);
  }
}

/** The doc-branch ACTIVATION preflight — the OWNER the standing invariant never had.
 *
 *  WHY IT IS HERE (`gap-driver-activation-establish-doc-branch-invariant`): the doc-branch invariant
 *  (`core/branch-model.ts checkDocBranchInvariant`) was called only by `quay init`. A project whose
 *  first commit landed AFTER init's declined auto-commit kept sitting on `develop` with no doc branch,
 *  and nothing re-judged it. The consequence is structural, not cosmetic: fan-in runs from the main
 *  checkout and picks `merge` vs `push` mode by whether the current branch IS `develop`
 *  (`fan-in/ff-merge.ts:1029`); `merge` mode must pass `cleanTreeCheck` (`:1035`), so ONE untracked
 *  file blocks EVERY landable task (measured 2026-12-17 on a third-party project: two tasks refused at
 *  `ff` for a single `?? test/p0/domain-config.mjs` until a human ran `git checkout -b author`).
 *
 *  start/resume/restart share `requireFastActivationSafety` — the moment "the loop is about to start
 *  and fan-in may happen", so an already-initialised project is repaired by a single restart. On the
 *  "checkout on the baseline, no doc branch" state, `ensureDocBranch` is a same-commit
 *  `git checkout -b`: zero tree difference, no uncommitted work lost.
 *
 *  ⛔ NOT a second judgment: the name comes from the ONE resolver (`resolveDocBranchName`) and the
 *  state from the ONE invariant (`checkDocBranchInvariant`); this function only decides what
 *  ACTIVATION does with each state. ⛔ No name literal is spelled here (`target-identity-literal-check`).
 *  ⛔ It does not loosen `cleanTreeCheck`, change fan-in's merge/push choice, or add an untracked-file
 *  veto (the fast-safety gate's existing boundary is unchanged).
 *
 *  Five states, each its own answer (hard rule 3b — a withheld verdict must not look like a pass):
 *   satisfied            → `independent/noop`, nothing moved.
 *   violated             → `ensureDocBranch` establishes/switches. `blocked`/`failed` REFUSE the
 *                          activation (remedy surfaced); `unreadable` is reported, not blocking.
 *   pending              → reported, NOT blocking (zero commits: no branch can be forked yet).
 *   not-evaluated        → reported, NOT blocking (detached HEAD / non-git / no name supplied).
 *   behind               → reported, NOT blocking: the checkout is already ON the doc branch, so
 *                          fan-in takes the push path and the clean-tree hazard is absent. ⛔ HEAD is
 *                          not moved here — fast-forwarding a doc branch is `quay init`'s decision.
 */
function requireDocBranchActivation(
  root: string,
  action: "start" | "resume" | "restart",
  out: (s: string) => void,
  err: (s: string) => void,
): boolean {
  const name = resolveDocBranchName(root);
  const reading = checkDocBranchInvariant(root, { name });

  if (reading.state === "satisfied") {
    out(`doc-branch-activation: independent/noop — ${reading.detail}\n`);
    return true;
  }
  if (reading.state === "pending" || reading.state === "not-evaluated" || reading.state === "behind") {
    // Withheld / non-blocking verdicts are REPORTED verbatim: "I could not judge" and "you are behind"
    // are distinct from both "satisfied" and "the hazard exists".
    out(`doc-branch-activation: ${reading.state} (reason: ${reading.reason}) — ${reading.detail}\n`);
    if (reading.remedy) out(`doc-branch-activation: remedy: ${reading.remedy}\n`);
    return true;
  }

  // violated: the main checkout sits ON the landing baseline. Act through the ONE judgment.
  const fixed = ensureDocBranch(root, { name });
  if (fixed.ok === false) {
    err(
      `quay driver: refusing ${action}; the doc-branch invariant is violated and could not be repaired — ` +
        `the main checkout is on the landing baseline '${reading.baseline}', so human edits and the driver's ` +
        `commits would share one branch and one git index (fan-in would also be forced into merge mode):\n` +
        `  - ${fixed.detail}\n` +
        (reading.remedy ? `  remedy: ${reading.remedy}\n` : ""),
    );
    return false;
  }
  if (fixed.notEvaluated === true) {
    out(`doc-branch-activation: not-evaluated (reason: unreadable) — ${fixed.detail}\n`);
    return true;
  }
  out(
    `main checkout: ${reading.checkedOut ?? "(no branch)"} -> ${fixed.name} ` +
      `(${fixed.action}${fixed.sha ? ` at ${fixed.sha.slice(0, 8)}` : ""})\n`,
  );
  return true;
}

/** Fast, shared safety check for lifecycle transitions that activate a kind (start/resume/restart).
 *
 *  This is deliberately NOT the exp5 readiness suite: no full test suite, load-bearing audit, generic
 *  health inventory, or untracked-file veto. It checks only shared Git invariants whose violation can
 *  make an activation unsafe: the root is the primary checkout, no merge/conflict is in progress, and
 *  tracked files/index are clean. A non-Git consumer workspace gets an explicit not-applicable result;
 *  once Git metadata exists, unreadable checks fail closed. Run-specific diagnostics stay outside this
 *  common transition guard, so an operator can choose them for a particular halt reason.
 *
 *  After those pass, the doc-branch ACTIVATION preflight runs (`requireDocBranchActivation`): the same
 *  "activation is about to make fan-in reachable" moment is the invariant's last chance to be
 *  established before fan-in's merge mode starts refusing lands for a dirty main checkout.
 */
function requireFastActivationSafety(
  root: string,
  action: "start" | "resume" | "restart",
  err: (s: string) => void,
  out: (s: string) => void,
): boolean {
  const check = checkFastActivationSafety(root);
  if (!check.ok) {
    err(`quay driver: refusing ${action}; shared fast safety check blocked activation:\n` +
      check.reasons.map((reason) => `  - ${reason}`).join("\n") + "\n");
    return false;
  }
  if (check.state === "not-applicable") {
    err(`quay driver: shared fast safety check not-applicable for ${action}: ${check.reasons.join("; ")}\n`);
  }
  return requireDocBranchActivation(root, action, out, err);
}

/** start/restart 共用的启动参数面（`quay driver start --kind X --cap …` 的透传面）。
 *  提成具名类型是 `restartKind` 需要 `StartOptions & StopOptions` 的结果——⛔ 语义未变。 */
export interface StartOptions {
  cap?: string;
  interval?: string;
  reconcileInterval?: string;
  restartDelaySecs: number;
  runId?: string;
  confirmTimeoutSecs?: number;
  /** 启动环境冒烟的预算（ms，测试缝）。⛔ 缺省 = ENVIRONMENT_SMOKE_TIMEOUT_MS（生产值）。 */
  smokeTimeoutMs?: number;
}

export async function startKind(
  root: string,
  kind: DriverKind,
  opts: StartOptions,
  out: (s: string) => void = (s) => process.stdout.write(s),
  err: (s: string) => void = (s) => process.stderr.write(s),
): Promise<number> {
  const spec = DRIVER_KINDS[kind];
  const st = statePaths(root, kind);
  const confirmSecs = Math.max(0, opts.confirmTimeoutSecs ?? DEFAULT_CONFIRM_TIMEOUT_SECS);
  const spidRaw = readPidFile(st.supervisorPidFile);
  if (spidRaw && pidAlive(spidRaw)) {
    out(`already-running: supervisor pid=${spidRaw}\n`);
    // ⚠️ 「supervisor 已在」⛔ 不等于「driver 真活」：supervisor 与 driver 之间隔着一次 spawn，
    // driver 崩在重拉间隙里（或压根起不来）时，旧实现照样 exit 0 —— 与上面那条同一种「报成功但
    // 实际死亡」（硬规则 5b：缺陷是成簇的，⛔ 只修被报出来的那一个）。⇒ 同一条确认通道走一遍：
    // supervisor 会自己重拉 driver，故这里只需等，⛔ 不另写一份判定。
    const v = await awaitDriverConfirmation(root, kind, {
      supervisorGone: () => !pidAlive(spidRaw),
      confirmSecs,
    });
    if (v.verdict === "confirmed") {
      out(`already-running: confirmed driver pid=${v.driverPid ?? "?"} confirmed_ms=${v.elapsedMs}\n`);
      return statusForKind(root, kind, true, out);
    }
    reportUnconfirmed(root, kind, v, confirmSecs, err);
    return 1;
  }
  // gap-driver-drain-no-inverse AC2：drain 写 halted=true 后，start 照常 spawn supervisor 会起一个用户
  // 已 halt 的驱动。1a 类（promotion/worker）读到 halt ⇒ 本轮 break 退出 ⇒ supervisor respawn；
  // 例程型（goal/quality/outer/meta）读到 halt ⇒ 只观测不派发（循环继续，见 gap-drain-on-routine-driver-
  // empties-round-and-respawn-loops——已修掉例程型的 exit，⛔ 不靠这里的拒绝来消 respawn，但起一个已
  // halt 的驱动仍是错的）。无活 supervisor 且控制态 halted ⇒ 明确拒绝并提示解闸命令（退出 1）。
  // 读失败（parseError）⇒ 同样拒绝（fail-closed，⛔ 读不懂 ≠ 未 halt）。
  const ctlRel = path.posix.join(".quay", spec.controlFile);
  const ctl = readControlState(root, process.env, ctlRel);
  if (ctl.parseError) {
    err(`quay driver: could not read control state at ${path.join(root, ctlRel)} (${ctl.parseError}) — refusing to start (fail-closed)\n`);
    return 1;
  }
  if (ctl.state.halted) {
    err(`quay driver: ${kind} is halted (halted_by=${ctl.state.halted_by ?? "unknown"}${ctl.state.halted_at ? `, halted_at=${ctl.state.halted_at}` : ""}) — refusing to start; clear the halt first with: quay driver resume --kind ${kind}\n`);
    return 1;
  }
  if (!requireFastActivationSafety(root, "start", err, out)) return 1;

  // ── 环境冒烟（gap-worker-quick-death-environment-fatal-halts-driver item 4）：起 worker 循环【之前】
  //    用解析出的 launcher + model 做一次最小调用——环境级故障（模型名/密钥/launcher/网关）在起循环
  //    之前就拒绝，⛔ 不让 driver 拿着一个必然失败的环境去逐个 park 池子里的任务（本缺陷真正烧掉的是
  //    整池：claudecodeui 2026-09-20 一次坏环境 = 5 个任务被翻 needs-human）。
  //    四态（见 runEnvironmentSmoke）：refused ⇒ 拒绝启动（退出 1，⛔ 不 spawn 任何东西）；
  //    pass ⇒ 一行确认；not-evaluated / failed-non-environment ⇒ 告警但照常启动（⛔ 不把一次限流
  //    变成「起不了 driver」，也 ⛔ 不把「解析不出 launcher」伪装成冒烟通过——硬规则 3b）。
  if (kind === "worker") {
    const smoke = await runEnvironmentSmoke(root, { timeoutMs: opts.smokeTimeoutMs });
    if (smoke.verdict === "refused") {
      err(
        `quay driver: environment smoke check FAILED — refusing to start the worker driver (nothing was spawned).\n` +
        `  ${smoke.reason}\n` +
        `  这是【环境级】故障：所有 worker 都会以同样方式失败，逐个派发只会把池子里的任务逐个 park。\n` +
        `  修好环境后重试：quay driver start --kind worker\n`,
      );
      return 1;
    }
    if (smoke.verdict === "pass") out(`environment-smoke: ok — launcher+model resolved and callable\n`);
    else err(`start-warning: kind=worker — environment smoke ${smoke.verdict}: ${smoke.reason}\n`);
  }

  // ── SPEC §7 阶段 C（GOAL-017/AC-255）：默认走 **anchor 承载** ────────────────────────────────────
  // 收敛后不再有 per-kind 的 supervisor 进程：六个 kind 的常驻循环住在一个 anchor 进程的事件循环里
  // （§6.1）。`quay driver start --kind X` 因此变成两件事：①把 X 声明进 `.quay/anchor-desired.json`
  // （声明式期望态，anchor reconcile 它）；②确保 anchor 进程在跑。⛔ 判定语义一行未动——见
  // startKindViaAnchor 与 driver-anchor.ts 的头注释。
  //
  // 回退开关 `QUAY_DRIVER_LEGACY_SUPERVISOR=1` ⇒ 走下面那段多进程 supervisor 路径（阶段 C 可独立回退，
  // SPEC §7「每阶段独立可回退」）。⛔ 它不是默认路径。
  if (process.env.QUAY_DRIVER_LEGACY_SUPERVISOR !== "1") {
    return await startKindViaAnchor(root, kind, opts, out, err);
  }

  // 无活 supervisor；清掉孤儿驱动（supervisor 已死但驱动还在的中间态）。
  //
  // ⚠️ 这是 stop 侧被修的那个缺陷类的**第二个实例**（硬规则 5b 扫描：同一载体里同族的命中见提交说明）——
  // 旧实现「快照一次 pid → 一个 SIGTERM → 等 1s → ⛔ 不验证 → **无条件删三张载体**」与
  // `stopKind` legacy 分支逐字同形：杀不掉就把记录删掉 ⇒ 活着的孤儿变成盘上不可见的进程。
  // ⇒ 复用同一个原语（每轮重读 + SIGKILL 升级 + 回读确认 + 活进程的载体不摘）。宽限保持 1s（旧值）。
  const orphan = await stopLegacyPair(root, kind, { graceMs: 1000, killWaitMs: 1000 });
  if (orphan.state === "stopped") {
    err(`orphan legacy pair pid=[${orphan.signalled.join(",")}] (no live supervisor); stopped\n`);
  } else if (orphan.state === "still-running") {
    // 清不掉 ⇒ 如实报出并**保留载体**，⛔ 不静默继续（旧实现这里删掉载体就直接往下走）。
    err(
      `start-warning: kind=${kind} — 无活 supervisor 但盘上仍有未退出的旧进程（remaining pid=[${orphan.remaining.join(",")}]）；` +
      `⛔ 其 pid 载体已保留（核对：ps -o pid,ppid,stat,cmd -p ${orphan.remaining.join(",")}）。\n`,
    );
  }
  rmCarrierUnlessForeignLive(st.driverPidFile, null);
  rmCarrierUnlessForeignLive(st.supervisorPidFile, null);
  // ⛔ stop sentinel 必须清掉（`stopLegacyPair` 会写它）：留着会让下面刚 spawn 的 supervisor 在它的
  // driver 一退出时就 exit(0)（那是「刚起来就自己停了」的静默失败）。
  try { fs.rmSync(st.stopSentinel, { force: true }); } catch { /* ignore */ }
  const runId = opts.runId || `${spec.runPrefix}-${Math.floor(Date.now() / 1000)}`;

  // spawn detached supervisor（Node 侧等价原语：spawn(detached:true, stdio:["ignore",fd,fd]).unref()
  // ≡ setsid+nohup）。supervisor 的 cmdline 载体 = 本 kernel 的绝对路径（⛔ 非 worktree 路径）。
  // ⛔ detached supervisor 绝不可继承调用者的 stdout/stderr：fallback 到 fd 2（stderr）会让 spawnSync
  // 调用者等不到 pipe EOF 而 ETIMEDOUT（gap-driver-runtime-test-fixture-driver-not-reclaimed：测试
  // fixture 的 root 无 .quay ⇒ openSync 失败 ⇒ fallback 2 ⇒ start 挂死 ⇒ t.after 回收永不执行）。
  // 先 mkdir .quay 使 supLogFd 能开成真实文件；开失败仍退回 /dev/null，⛔ 不退回 stderr。
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  let supLogFd: number;
  try {
    supLogFd = fs.openSync(st.supervisorLog, "a");
  } catch {
    supLogFd = fs.openSync("/dev/null", "w");
  }
  const supArgs = [
    process.execPath, "--experimental-strip-types", kernelSelfPath(), "__supervise",
    "--kind", kind, "--root", root,
  ];
  if (opts.cap) supArgs.push("--cap", opts.cap);
  if (spec.hasInterval && opts.interval) supArgs.push("--interval", opts.interval);
  if (spec.hasReconcile && opts.reconcileInterval) supArgs.push("--reconcile-interval", opts.reconcileInterval);
  supArgs.push("--restart-delay", String(opts.restartDelaySecs), "--run-id", runId);

  const sup = spawn(supArgs[0], supArgs.slice(1), {
    detached: true,
    stdio: ["ignore", supLogFd, supLogFd],
    env: process.env,
  });
  sup.unref();
  if (sup.pid) writePidFile(st.supervisorPidFile, sup.pid);

  // ── 存活确认（见本函数头注释：三种取值分开，⛔ 不以窗口当死亡判据）────────────────────────────
  // 决断信号用 spawn 句柄的 exit 事件（直接量），⛔ 不用 pidAlive(sup.pid)：被 spawn 的子进程在
  // 未回收前仍是可 signal 的僵尸 ⇒ kill -0 对「已死但未 reap」返回成功（硬规则 4b：代理量与它要
  // 代表的东西脱节）。
  let supervisorExited = false;
  sup.on("exit", () => { supervisorExited = true; });
  const v = await awaitDriverConfirmation(root, kind, { supervisorGone: () => supervisorExited, confirmSecs });
  if (v.verdict === "confirmed") {
    out(`started: supervisor pid=${sup.pid ?? "?"} kind=${kind} run_id=${runId} driver pid=${v.driverPid ?? "?"} confirmed_ms=${v.elapsedMs}\n`);
    return statusForKind(root, kind, true, out);
  }
  reportUnconfirmed(root, kind, v, confirmSecs, err);
  return 1;
}

/** 读该 kind 的**【旧形态】两张 pid 载体**（supervisor / driver）并解析成 pid。
 *  ⛔ 本函数**不读 in-flight 载体**：worker 的在飞子进程是独立 OS 进程，`stop` 的语义是「杀调度者，
 *  ⛔ 不是在跑的工作」（SPEC §6.9 不变式 3）——凡是拆除旧 pair 的路径都必须守着这一条。 */
export function legacyCarrierPids(root: string, kind: DriverKind): { supervisorPid: number | null; driverPid: number | null } {
  const st = statePaths(root, kind);
  const sup = readPidFile(st.supervisorPidFile);
  const drv = readPidFile(st.driverPidFile);
  return {
    supervisorPid: /^\d+$/.test(sup) ? Number(sup) : null,
    driverPid: /^\d+$/.test(drv) ? Number(drv) : null,
  };
}

/** 该 kind 是否由 anchor 形态拥有（决定 stop 走哪条路）。**三态判据**：
 *  ① driver pid 文件已被 anchor 接管 ⇒ 是；
 *  ② workspace 已声明 anchor 期望态（`.quay/anchor-desired.json` 存在）**且盘上没有任何活着的
 *     【旧形态】进程**（supervisor 载体、或一个不是 anchor 自己的 driver 载体）⇒ 是
 *     （anchor 可能正崩在重拉间隙，此时仍走 anchor 路径——⛔ 不因「anchor 恰好死了」就回落到杀 supervisor）；
 *  ③ 其余 ⇒ 否（旧多进程 supervisor 形态，或旧形态的孤儿 driver）。
 *  ⛔ 「读不懂期望态」（文件在但 JSON 坏）由 readDesired 返回 null 表达 ⇒ 落 ③，与本函数的语义一致。
 *
 *  ⚠️ ② 里「**不是 anchor 自己的** driver 载体」这一条是
 *  `gap-driver-restart-unreliable-legacy-to-anchor-migration` 的根因修复点，⛔ 不是修饰：旧实现只看
 *  supervisor 载体，于是「期望态文件存在（**任意一个** kind 已经迁移过就会存在）∧ 没有活 supervisor
 *  载体」被当作「anchor 所有这个 kind」。legacy→anchor 迁移期恰好常处于这个形状（旧的 supervisor 先
 *  退出、它的 driver 还活着，或那两张载体已被上一次拆除删掉）⇒ `stop --kind X` 走 anchor 路径，
 *  而 anchor 路径**一个信号都不发给遗留 pid**、只把两张载体删掉 ⇒ 活着的旧 loop 变成盘上不可见的孤儿，
 *  与新的 anchor loop 同时派发（生产实测：四组 supervisor+driver 在 restart 返回 60s 后仍活，`goal`
 *  的旧进程 8 分钟以上仍在写同一个 `goal-round.jsonl`）。
 *  ⇒ 判据必须问「**盘上还有没有活着的旧形态进程**」，⛔ 不能问「有没有活 supervisor 载体」
 *  （载体是**循环的产物**，会在拆除/收尾时被删——同 `anchorHosts` 的注释）。 */
function anchorOwns(root: string, kind: DriverKind): boolean {
  if (anchorHosts(root, kind).hosted) return true;
  if (readDesired(root) === null) return false;
  const anchorPid = readAnchorPid(root);
  const { supervisorPid, driverPid } = legacyCarrierPids(root, kind);
  if (supervisorPid !== null && pidAlive(supervisorPid)) return false;
  if (driverPid !== null && driverPid !== anchorPid && pidAlive(driverPid)) return false;
  return true;
}

/** 停动词的**测试缝 + 生产缺省**参数（⛔ 缺省值就是生产值——见 driver-anchor 的 `reconcileMs` 等
 *  同名手法；测试用它把「宽限」压到毫秒级，⛔ 不改生产节奏）。 */
export interface StopOptions {
  /** 旧 pair 的 SIGTERM 宽限（缺省 10000 = 既有 `stop` 的 20×500ms，⛔ 不是新阈值）。 */
  legacyGraceMs?: number;
  /** SIGKILL 之后的确认窗口（缺省 2000）：杀完要**回读确认**，⛔ 不假设 SIGKILL 必然生效。 */
  legacyKillWaitMs?: number;
  /** 等 anchor 承载的该 kind 循环收尾的窗口（缺省 60000 = 既有值）。 */
  stopTimeoutMs?: number;
  /** 等 anchor 自身退出的确认窗口（缺省 30000 = 既有值）。 */
  anchorExitMs?: number;
  /** 停机**失败**时把该 kind 放回期望态（`restart --kind X` 的中止半边，见 `restartKind` 的 WHY）。
   *  ⛔ 缺省 false：`stop --kind X`（意图就是「X 该停」）**保持**现有语义（移出期望态 + 落停机记录），
   *  只有 `restart` 才置 true。 */
  restoreDesiredOnFailure?: boolean;
  /** 停机前的**循环代次快照**（`anchorLoopStoppedSince` 的 `pre`）。`restart` 在调用 `stopKind` 之前
   *  取一次并传进来，使「stop 的确认判据」与「restart 的 before/after 代次」用**同一份**快照
   *  （硬规则 5b：同一个事实不在两个函数里各读一次）。缺省 ⇒ `stopKindViaAnchor` 现读一次。 */
  lifecycleStart?: AnchorLoopLifecycleReading;
}

const LEGACY_STOP_GRACE_MS = 10_000;
const LEGACY_STOP_POLL_MS = 250;
const LEGACY_KILL_WAIT_MS = 2_000;
const ANCHOR_LOOP_STOP_TIMEOUT_MS = 60_000;
const ANCHOR_EXIT_WAIT_MS = 30_000;

/** 拆除旧 pair 的**判别式结果**（⛔ 不是布尔）——「停掉了」/「本来就没跑」/「停不掉」三者必须
 *  不同形（硬规则 3b；同族先例 `start-drivers.ts` 的 `stopServeHost`：could-not-stop 永不报成
 *  stopped）。`still-running` 那一支的调用方**必须**把它当失败上报，⛔ 不得继续 start。 */
export interface LegacyStopResult {
  state: "stopped" | "not-running" | "still-running";
  /** 本次拆除中送过信号的 pid（含旧 supervisor 在期间**重拉出来的新** driver pid）。 */
  signalled: number[];
  /** `still-running` 时到点仍活着的 pid。 */
  remaining: number[];
}

/** 拆除该 kind 的**旧形态 supervisor+driver pair**（阶段 C 之前的多进程形态）。
 *
 *  与旧 `stopKind` legacy 分支的三点差别，逐条都是本任务要修的可靠性缺陷：
 *   ① **每轮重读载体**（旧实现只在入口快照一次）⇒ 旧 supervisor 在宽限内重拉出来的**新** driver
 *      pid 会被看见并一起停掉；旧实现看不见它，于是「命令返回了、新 driver 还活着」——正是
 *      「报成功但旧进程树没退出」的直接成因。
 *   ② **SIGKILL 之后回读确认**（旧实现杀完即 `return 0`，⛔ 不验证）⇒ 返回值从此承载真实结论；
 *      杀不掉时返回 `still-running` + pid 清单，⛔ 不假装 `stopped`。
 *   ③ **确认不在之前不摘载体**（旧实现在没把握时照样删两张 pid 文件）⇒ 一个活着的进程不会因为
 *      记录被删而变成盘上不可见的孤儿（这正是生产里 8 分钟以上的 `goal` 旧进程的成因）。
 *
 *  ⛔ 信号只发给**本函数观察到的 carrier pid**：不扫 `/proc`、不按名字匹配、**从不碰 in-flight 载体**
 *  ⇒ worker 的在飞子进程（独立 OS 进程）在任何分支下都不受影响（SPEC §6.9 不变式 3，AC5）。
 *  `excludePid` 用于 anchor 承载路径：收敛形态下 `pidSelf=false` 的 worker 其 driver 载体里写的
 *  **就是 anchor 自己的 pid**，那不是遗留进程（⛔ 不排除它就会把 anchor 自己 SIGTERM 掉）。 */
export async function stopLegacyPair(
  root: string,
  kind: DriverKind,
  opts: {
    graceMs?: number;
    killWaitMs?: number;
    excludePid?: number | null;
    /** 测试缝：发信号的实现（缺省 `process.kill`）。存在的理由和 `invokeKind` / `maxReconcilePasses`
     *  一样——`still-running` 那一支在真实 OS 上**不可确定地制造**（SIGKILL 杀不掉一个普通进程），
     *  而「停不掉」必须与「停掉了」不同形是这个修复的核心契约之一 ⇒ 它不能被留成一条没测过的分支。 */
    signalFn?: (pid: number, sig: "SIGTERM" | "SIGKILL") => void;
  } = {},
): Promise<LegacyStopResult> {
  const st = statePaths(root, kind);
  const graceMs = Math.max(0, opts.graceMs ?? LEGACY_STOP_GRACE_MS);
  const killWaitMs = Math.max(0, opts.killWaitMs ?? LEGACY_KILL_WAIT_MS);
  const excludePid = opts.excludePid ?? null;
  const signalFn = opts.signalFn ?? ((pid: number, sig: "SIGTERM" | "SIGKILL") => { process.kill(pid, sig); });
  // stop sentinel：让还活着的旧 supervisor 在它的 child 退出时**退出**而不是重拉（与旧 stop 逐字同）。
  try { fs.writeFileSync(st.stopSentinel, "\n", "utf8"); } catch { /* ignore */ }

  // `seen` 只增不减：一个 pid 一旦在**载体里出现过**就一直是本函数的目标，即使那张载体随后被删
  // （载体被删而进程还活着，正是本任务要覆盖的形状）。每轮重读载体 ⇒ 重拉出的新 pid 也进 seen。
  const seen = new Set<number>();
  const signalled: number[] = [];
  const refresh = (): number[] => {
    const { supervisorPid, driverPid } = legacyCarrierPids(root, kind);
    for (const p of [supervisorPid, driverPid]) if (p !== null && p !== excludePid) seen.add(p);
    return [...seen].filter((p) => pidAlive(p));
  };
  const deadline = Date.now() + graceMs;
  for (;;) {
    const live = refresh();
    if (live.length === 0) break;
    for (const p of live) {
      if (signalled.includes(p)) continue;
      try { signalFn(p, "SIGTERM"); signalled.push(p); } catch { /* already gone */ }
    }
    if (Date.now() >= deadline) break;
    await sleep(LEGACY_STOP_POLL_MS);
  }
  // 到点仍在 ⇒ **确定性升级** SIGKILL（⛔ 只针对本函数观察到的 carrier pid）。
  let remaining = refresh();
  if (remaining.length > 0) {
    for (const p of remaining) { try { signalFn(p, "SIGKILL"); } catch { /* already gone */ } }
    await sleep(killWaitMs);
    remaining = refresh();
  }
  if (remaining.length > 0) {
    // ⛔ 载体**刻意保留**：这是一个活进程在盘上唯一的记录（`anchorOwns` 也靠它把下一次 stop 引回
    // legacy 路径）。删了它 = 下一次 restart 起第二个 loop 而没有任何东西记得第一个还在。
    return { state: "still-running", signalled, remaining };
  }
  // 确认不在 ⇒ 摘载体（死 pid 会让「已经停了」与「在跑」同形，硬规则 3b）。
  // ⛔ 但**任何指向活进程的载体都不摘**——包括写着 anchor 自己 pid 的那张（收敛形态下 worker 的
  // driver 载体由 anchor 写、pidSelf 类 kind 由跑在 anchor 里的驱动写）：本函数只负责**遗留**进程，
  // 它没有资格判定「anchor 自己的标记该不该留」，那是调用方的收尾（`stopKindViaAnchor`）的事。
  rmCarrierUnlessForeignLive(st.driverPidFile, null);
  rmCarrierUnlessForeignLive(st.supervisorPidFile, null);
  try { fs.rmSync(st.stopSentinel, { force: true }); } catch { /* ignore */ }
  return { state: signalled.length > 0 ? "stopped" : "not-running", signalled, remaining: [] };
}

/** 摘掉一张 pid 载体，**除非它指向一个活着的、且 pid ≠ `ownPid` 的进程**。两个条件都是必须的：
 *  · 指向**外来的**活进程的载体 = 那个进程在盘上唯一的记录（⛔ 旧实现无条件删两张载体 ⇒ 盘上若还有
 *    活着的旧进程，删完就成了不可见孤儿 —— 本任务修的正是这个）；
 *  · `ownPid`（= anchor 自己）是**已知写者**，它的标记可以摘 —— 不摘会让下一次 `start` 读到一个假
 *    的 `already-running`（gap-driver-status-misreports 的同族形态）。 */
function rmCarrierUnlessForeignLive(file: string, ownPid: number | null): void {
  const raw = readPidFile(file);
  const pid = /^\d+$/.test(raw) ? Number(raw) : null;
  if (pid !== null && pid !== ownPid && pidAlive(pid)) return; // 外来的活进程 ⇒ 留痕，⛔ 不删
  try { fs.rmSync(file, { force: true }); } catch { /* ignore */ }
}

/** kind=worker 的「stop/restart 到不了」成因 + 可执行替代，给两条失败消息（`stop-failed` /
 *  `restart-aborted`）**共用同一份**（⛔ 不各写一份——那正是「一个实体 N 个命名点」的漂移形态）。
 *
 *  为什么 worker 独有（`startKindTask` 的逐 kind wrapper，driver-anchor.ts:125-191 逐字）：wrapper 只在
 *  `invoke()` **返回之后**才重读 `readDesired(root).kinds` 看要不要收尾。promotion/outer/quality/meta/goal
 *  的 `invoke()` 是一段**短机械周期**、很快返回 ⇒ 停机检查 ~1s 内生效。worker 的 `invoke()` **本身**就是
 *  常驻派发环（自己的轮次节奏，有 ready 活就一直派），只要还有 ready 工作就**不会**把控制权交回 wrapper
 *  ⇒ 那个检查点永远轮不到 —— 与超时长短无关。
 *
 *  ⛔ 这不是「多等一会儿/多试几次就好」：实测（2026-10-13，本机）两次 60s 超时均 `stop-failed`，
 *  `anchor-desired.json` 已排除 worker 之后循环仍续跑 ~90+ 分钟（`worker-round.jsonl` rounds 769→819+）
 *  ⇒ 重试**结构上不可能**得到不同结果。故这条必须点名真实成因与可执行替代，⛔ 不能只教「核对 pid 后重跑」
 *  （那是一个对 worker **永不成立**的建议）。
 *
 *  返回 `""` ⇒ 该 kind 无此形状，调用者沿用原有指引（对非 worker 保持**逐字节**不变）。
 *
 *  交接配方（`takeoverPid`）见 `spawnAnchor` 与 driver-anchor.ts 的 `--takeover` 解析处。 */
function workerStopUnreachableNote(kind: DriverKind): string {
  if (kind !== "worker") return "";
  return (
    `⚠️ kind=worker 是**常驻循环**：循环体自己就是那个 loop，只要还有 ready 工作就不会把控制权交回 anchor\n` +
    `   的停机检查点 ⇒ 只要还有 ready 活，重跑这条命令**结构上不可能**得到不同结果（⛔ 不是超时太短）。\n` +
    `   可行替代：\`quay driver drain --kind worker\`（停新派发、在飞跑完，⛔ 不杀在飞）——清空在飞后再 stop。\n` +
    `   若要**不停机交换内核**（换 anchor 进程本身），drain/stop 都到不了：起一个接管者\n` +
    `   （\`spawnAnchor(root, { takeoverPid: <旧 anchor pid> })\`，见 driver-anchor.ts 的 --takeover）\n` +
    `   并对旧 anchor 直接发 SIGTERM —— ⛔ \`--takeover\` 未暴露为任何 CLI verb，是内部原语。\n` +
    `   旧进程活着时接管者会**一直等**它退出（⛔ 不起第二份 loop；D3：超预算只标异常、继续等）。\n`
  );
}

/** 阶段 C 的 stop 路径（anchor 承载）：从期望态里摘掉该 kind ⇒ anchor 只停**那一个**循环。
 *
 *  ⛔ 关键语义（§6.9 不变式 2/3，AC6）：停 `worker` 时其余五个 kind 的循环**不受影响**（它们住在同一个
 *  anchor 进程里，但各有独立的停机信号——`requestKindStop`），而 worker 的在飞子进程是**独立 OS 进程**，
 *  本函数一行都不碰它们（与旧 `quay driver stop` 的硬停语义逐字相同：杀的是调度者，⛔ 不是在跑的工作）。
 *  集群里若还有别的 kind 被声明，anchor 进程继续活着；一个 kind 都不剩才停 anchor 自身。
 *
 *  ⚠️ `gap-driver-restart-unreliable-legacy-to-anchor-migration`：本函数开头**先真的停掉遗留 pair**
 *  （`stopLegacyPair`）。旧实现在这一支里只删两张载体、⛔ 一个信号都不发 ⇒ 只要 anchor 声称托管了该
 *  kind 而旧的 supervisor+driver 还活着（legacy→anchor 迁移期的实测形态），两份 loop 就会一直同时跑。 */
async function stopKindViaAnchor(
  root: string,
  kind: DriverKind,
  out: (s: string) => void,
  opts: StopOptions = {},
): Promise<number> {
  const st = statePaths(root, kind);
  const anchorPid0 = readAnchorPid(root);
  // ① 遗留 pair 先真的停掉（⛔ 与「谁拥有这个 kind」无关：盘上有活着的旧进程就必须先停干净）。
  const legacy = await stopLegacyPair(root, kind, {
    graceMs: opts.legacyGraceMs,
    killWaitMs: opts.legacyKillWaitMs,
    excludePid: anchorPid0,
  });
  if (legacy.state === "still-running") {
    process.stderr.write(
      `stop-failed: kind=${kind} — 旧 supervisor/driver pair 在宽限内未能退出（remaining pid=[${legacy.remaining.join(",")}]，` +
      `signalled=[${legacy.signalled.join(",")}]）。⛔ 旧形态载体**保留**（那是一个活进程在盘上唯一的记录）。` +
      `核对：ps -o pid,ppid,stat,cmd -p ${legacy.remaining.join(",")}\n`,
    );
    return 1;
  }
  if (legacy.state === "stopped") {
    // 独立取值（⛔ 不与 `not-running` 同形）：确实停掉了东西，但停的是**遗留 pair**，不是 anchor 的循环。
    out(`stopped-legacy: kind=${kind} — 旧 supervisor/driver pair pids=[${legacy.signalled.join(",")}] 已退出\n`);
  }

  const before = aliveness(root, kind);
  // ⛔ 判据是「有没有承载进程」(`driver_alive`)，⛔ **不是** `running`：后者自 gap-meta-anchorhosts 起还
  // 要求「该 kind 的循环在推进」，而一个**停摆**的 kind（running=false / driver_alive=true）恰恰是最需要
  // 被 stop 掉的那一个 —— 用 `running` 会把它读成 `not-running` 并拒绝停机（硬规则 4b 的镜像）。
  if (!before.driverAlive) {
    // ⛔「本来就没跑」与「刚停掉」必须不同形（硬规则 3b）。
    // 清理残留的 pid 载体（anchor 崩溃留下的死 pid 文件会让下一次 start 读到假读数）。
    // ⛔ 但只摘**死的或 anchor 自己的**：一张指向**外来**活进程的载体是那个进程在盘上唯一的记录。
    rmCarrierUnlessForeignLive(st.driverPidFile, anchorPid0);
    out(legacy.state === "stopped" ? "stopped\n" : "not-running\n");
    return 0;
  }
  const remaining = updateDesired(root, kind, false, "quay-driver-stop");
  // 等该 kind 的循环收尾。判据 = **该 kind 自己的循环代次**（`anchorLoopStoppedSince`），⛔ 不再只是
  // `aliveness(root,kind).running`：收敛形态下后者读的是**承载进程**（六个 kind 共享一个 anchor），
  // 「X 的循环收尾了、anchor 还活着」在它上面恒为 running —— 那正是本任务的假阴性成因。
  // 日志缺失/读不懂（夹具与旧宿主）⇒ `not-evaluated` ⇒ 回退旧判据（⛔ 不折成「已停止」）。
  const lifecycleStart = opts.lifecycleStart ?? readAnchorLoopLifecycle(root, kind);
  const stopTimeoutMs = Math.max(0, opts.stopTimeoutMs ?? ANCHOR_LOOP_STOP_TIMEOUT_MS);
  const loopStopped = (): boolean => {
    const d = readAnchorLoopDelta(root, kind, lifecycleStart);
    // `not-evaluated` = 仪器读不到输入 ⇒ 用旧判据（那是**回退**，不是主判据；见函数注释）。
    // ⛔ 回退判据用 `driver_alive`（承载进程是否还在）而不是 `running`：后者现在还含「循环在推进」，
    // 一个**停摆**的 kind 会让 `!running` 恒真 ⇒ 回退分支把「循环还挂着」报成「已停止」
    // （gap-meta-anchorhosts；与上面 `before` 的修法同一处根源，硬规则 5b）。
    if (d.state === "not-evaluated") return !aliveness(root, kind).driverAlive;
    if (d.state === "stopped") return true;
    // `restarted`：旧代次已收尾、**新一代已在跑**。对 `restart` 这正是目标态（接着的 start 会幂等地
    // 确认就绪）；对 `stop` 它是**失败**——该 kind 的循环还在跑（⛔ 不得报 stopped）。
    if (d.state === "restarted") return opts.restoreDesiredOnFailure === true;
    return false; // unchanged / returned（anchor 还可能 respawn，⛔ 不宣布已停）
  };
  const deadline = Date.now() + stopTimeoutMs;
  while (Date.now() < deadline) {
    if (loopStopped()) break;
    await sleep(250);
  }
  const stillRunning = !loopStopped();
  // 一个 kind 都不剩 ⇒ anchor 自身也可以停了（⛔ 不与「还有别的 kind 要跑」同形）。
  const anchorPid = readAnchorPid(root);
  if (remaining.length === 0 && anchorPid !== null && pidAlive(anchorPid)) {
    try { process.kill(anchorPid, "SIGTERM"); } catch { /* gone */ }
    const adl = Date.now() + Math.max(0, opts.anchorExitMs ?? ANCHOR_EXIT_WAIT_MS);
    while (pidAlive(anchorPid) && Date.now() < adl) await sleep(200);
    if (pidAlive(anchorPid)) { try { process.kill(anchorPid, "SIGKILL"); } catch { /* gone */ } }
    // ⛔ 只摘**已经不在的** anchor.pid（5b 扫描的同族第三例）：anchor 若扛住了 SIGKILL，删它这张载体
    // 会把一个活着的 anchor 变成盘上不可见的进程——正是本任务修的那个形态。
    rmCarrierUnlessForeignLive(anchorPaths(root).pidFile, null);
    try { fs.rmSync(anchorPaths(root).stateFile, { force: true }); } catch { /* ignore */ }
  }
  rmCarrierUnlessForeignLive(st.driverPidFile, anchorPid0);
  rmCarrierUnlessForeignLive(st.supervisorPidFile, anchorPid0);
  try { fs.rmSync(st.stopSentinel, { force: true }); } catch { /* ignore */ }
  if (stillRunning) {
    // gap-per-kind-stop-is-in-memory-and-never-crosses-dist-bundles（Plan 步 3）：**期望态污染的修法**。
    // `restart --kind X` 意图是「X 应该在跑」；一次**中止的** restart 意味着旧循环**仍在跑** ⇒ 此刻把 X
    // 留在期望态之外是一个被机器否证的说法（下一次 anchor 冷启动会照做，静默地少起一个 kind——实测
    // 形态）。⇒ 中止路径把它放回期望态并清掉停机记录（`updateDesired(present=true)` 两件事一起做）。
    // ⛔ 只对 `restart` 生效（`restoreDesiredOnFailure`）：`stop --kind X` 的意图是「X 该停」，它的
    // 期望态移出 + 停机记录**保持**——那正是盘上停机通道的请求载体。
    // ⛔ 不选「确认停干净后才移出期望态」：期望态的移出**同时**是 anchor reconcile 的停机信号
    //    （`driver-anchor.ts:651`）与 `startKindTask` 的「⛔ 不重启」判据（`:176`），推迟它会让「循环已退
    //    而期望态仍要它」那个窗口里 anchor 立刻把它重拉起来（§6.9 不变式 1 的反面）；修它需要第二张
    //    「停机请求」载体 + 改写两处判据，而 restart 的中止半边一行就够。
    if (opts.restoreDesiredOnFailure) {
      updateDesired(root, kind, true, "quay-driver-restart-aborted");
    }
    process.stderr.write(
      `stop-failed: kind=${kind} — 该 kind 的循环在 ${stopTimeoutMs}ms 内未收尾（anchor pid=${anchorPid ?? "none"}）。` +
      `⛔ 本条**不报成 not-running**：循环仍在 ⇒ 接着 start 会得到两份 loop（双派发）。` +
      `期望态：${opts.restoreDesiredOnFailure ? `已把 ${kind} 放回（restart 中止 ⇒ 「该 kind 应该在跑」仍成立）` : `仍不含 ${kind}，且有停机记录（⛔ 下一次冷启动会照做，由 \`quay driver start --kind ${kind}\` 恢复）`}。` +
      workerStopUnreachableNote(kind) +
      `锚日志尾:\n`,
    );
    process.stderr.write(`${fileTailLines(anchorPaths(root).logFile) || "(anchor 日志为空/读不到 —— ⛔ 这不等于「无死因」)"}\n`);
    return 1;
  }
  out("stopped\n");
  return 0;
}

/** stop（硬停：杀 supervisor + 驱动；⛔ 不杀 worker 在飞子进程）。 */
export async function stopKind(
  root: string,
  kind: DriverKind,
  out: (s: string) => void = (s) => process.stdout.write(s),
  opts: StopOptions = {},
): Promise<number> {
  // SPEC §7 阶段 C：anchor 承载时，`stop --kind X` 只停 X 的循环（⛔ 不杀 anchor ⇒ 其余 kind 不受影响）。
  if (process.env.QUAY_DRIVER_LEGACY_SUPERVISOR !== "1" && anchorOwns(root, kind)) {
    return await stopKindViaAnchor(root, kind, out, opts);
  }
  const r = await stopLegacyPair(root, kind, { graceMs: opts.legacyGraceMs, killWaitMs: opts.legacyKillWaitMs });
  if (r.state === "still-running") {
    process.stderr.write(
      `stop-failed: kind=${kind} — 旧 supervisor/driver pair 在 SIGTERM 宽限 + SIGKILL 确认之后仍在运行` +
      `（remaining pid=[${r.remaining.join(",")}]，signalled=[${r.signalled.join(",")}]）。` +
      `⛔ 本条不报 \`stopped\`（「停不掉」与「停掉了」必须不同形）。核对：ps -o pid,ppid,stat,cmd -p ${r.remaining.join(",")}\n`,
    );
    return 1;
  }
  out(r.state === "stopped" ? "stopped\n" : "not-running\n");
  return 0;
}

/** drain（AC150-2）：halt 语义——写 <kind>-control.json halted=true。halt 的效果是【每 kind 自己的闸】：
 *  1a 类（promotion/worker）读到 halt ⇒ 本轮 break 退出；例程型（goal/quality/outer/meta）读到
 *  halt ⇒ 只挡受闸动作（spawn），观测循环继续（gap-drain-on-routine-driver-empties-round-and-respawn-
 *  loops——⛔ 不再整进程退出）。两种都【不杀在飞 worker】。读-改-写经 driver-shared 单一真相源
 *  （保留 preference/forced，不破坏用户控制态）。 */
export function drainKind(root: string, kind: DriverKind, out: (s: string) => void = (s) => process.stdout.write(s)): number {
  const spec = DRIVER_KINDS[kind];
  const rel = path.posix.join(".quay", spec.controlFile);
  const { state, parseError } = readControlState(root, process.env, rel);
  if (parseError) {
    process.stderr.write(`driver-runtime: drain: could not read ${path.join(root, rel)}: ${parseError}\n`);
    return 2;
  }
  const next = applyHalt(state, "quay-driver-drain", true);
  const file = writeControlState(root, next, rel);
  out(`drained: ${kind} halted (no new dispatch; in-flight workers untouched) — control state at ${file}\n`);
  return 0;
}

/** resume（drain 的逆操作，gap-driver-drain-no-inverse AC1）：写 <kind>-control.json halted=false，解闸。
 *  目标已 halted 时先调用 shared fast activation safety（与 start/restart、MCP halt=false 共用），拒绝
 *  disposable linked worktree / tracked dirt / in-progress merge/conflicts；不运行 suite 或通用健康审计。
 *  driver 停着也能写（与 drain 同性质）。读-改-写经 driver-shared 单一真相源（applyHalt 只清 halt 字段）。 */
export function resumeKind(root: string, kind: DriverKind, out: (s: string) => void = (s) => process.stdout.write(s)): number {
  const spec = DRIVER_KINDS[kind];
  const rel = path.posix.join(".quay", spec.controlFile);
  const { state, parseError } = readControlState(root, process.env, rel);
  if (parseError) {
    process.stderr.write(`driver-runtime: resume: could not read ${path.join(root, rel)}: ${parseError}\n`);
    return 2;
  }
  // Only a real halted→unhalted transition needs the shared activation check. Repeating resume on an
  // already-unhalted kind remains an idempotent no-op, even if Git is unavailable in a consumer root.
  if (state.halted && !requireFastActivationSafety(root, "resume", (s) => process.stderr.write(s), out)) return 1;
  const next = applyHalt(state, "quay-driver-resume", false);
  const file = writeControlState(root, next, rel);
  out(`resumed: ${kind} halt cleared (new dispatch re-enabled) — control state at ${file}\n`);
  return 0;
}

/** 等 anchor 的**新一代码次**出现（restart 的 stop 窗口用尽之后的半段，只在 anchor 路径用）。
 *
 *  现场（本任务的 Proposal）：stop 窗口到点时旧循环还没收尾 ⇒ `restart-aborted`；但中止路径会
 *  `updateDesired(present=true)`（restoreDesiredOnFailure），anchor 一旦看到旧循环收尾（`loop stopped`）
 *  就会立刻为它拉起**新一代**（`loop started`）⇒ CLI 已经说过「没重启」，而真实结局是「重启了、还在跑」。
 *  实测两份日志相隔 16 秒（`loop stopped` 06:27:52Z → `loop started` 06:28:08Z）。
 *  ⇒ 在决策**之前**再给这段后果一个确认窗口（`--confirm-timeout`，与 start 的确认同一个量），盯的是该
 *  kind 自己的代次，⛔ 不是 anchor 进程活性。
 *
 *  返回 `null` = 窗口内没有观察到新一代（此时「没重起」是**如实**的，⛔ 不得编造成功）；同时覆盖
 *  anchor 已退出（它承载的循环都不存在了 ⇒ 不会有新一代自己冒出来）。 */
async function awaitAnchorLoopRestart(
  root: string,
  kind: DriverKind,
  pre: AnchorLoopLifecycleReading,
  opts: StartOptions,
): Promise<{ generation: number; anchorPid: number | null } | null> {
  if (!pre.evaluated) return null; // 没有代次仪器 ⇒ 无从判断（⛔ 不猜）
  const confirmMs = Math.max(0, opts.confirmTimeoutSecs ?? DEFAULT_CONFIRM_TIMEOUT_SECS) * 1000;
  const deadline = Date.now() + confirmMs;
  for (;;) {
    const tail = readAnchorLoopEventsSince(root, kind, pre.eof);
    if (!tail.evaluated) return null; // 日志读不懂/被轮换 ⇒ 不猜（⛔ 不折成「已重起」）
    if (tail.events.some((e) => e.event === "started")) {
      const full = readAnchorLoopLifecycle(root, kind); // 绝对代次（before -> after）
      if (!full.evaluated) return null;
      return { generation: full.generation, anchorPid: readAnchorPid(root) };
    }
    const anchorPid = readAnchorPid(root);
    if (anchorPid === null || !pidAlive(anchorPid)) return null; // anchor 不在 ⇒ 不会自己起新 loop
    if (Date.now() >= deadline) return null;
    await sleep(250);
  }
}

/** restart = **确认停干净之后的** start。
 *
 *  ⚠️ `gap-driver-restart-unreliable-legacy-to-anchor-migration`：旧实现 `await stopKind(...)` 后
 *  **丢弃返回值**、无条件 start。于是 legacy→anchor 迁移期最危险的那种形状——stop 报「旧进程树还在」
 *  ——恰恰会继续走到 start，把该 kind 加进 anchor 期望态 ⇒ **两份 loop 同时跑同一个 kind**，而命令的
 *  退出码与输出（`started:` / `already-running:` / `start-pending:`）读起来都像一次重启的产物，人无法
 *  从中看出旧 loop 没死（生产实证：四组旧 supervisor+driver 在 restart 返回 60s 后仍活）。
 *  ⇒ 现在 stop 未确认干净（非 0）就**中止**，⛔ 不起新循环；退出码 1 = 「重启没发生」，是可信的。
 *  这也让 `restart --kind X` 的判据与 DoD 一致：0 ⇔ 旧进程树已消失 ∧ 新循环已确认就绪。
 *
 *  ⚠️ anchor 承载路径（`gap-anchor-hosted-restart-false-negative-…`）：静止形态下六个 kind 共享**一个**
 *  anchor 进程 ⇒ 「旧进程树已消失」不是正确的判据（进程本来就不该消失），正确判据是**该 kind 的循环
 *  代次**。因此：
 *   · 成功的前置 = stop 确认旧代次收尾（`anchorLoopStoppedSince`，见 `stopKindViaAnchor`）；
 *   · 报告的结局 = `restarted-loop` + `代次 before -> after`（同时保留 `started:` 行，兼容既有读者）；
 *   · stop 窗口用尽后**不再立即**下 `restart-aborted` 的结论：先 `awaitAnchorLoopRestart` 确认有没有
 *     新一代（restore-desired 会拉起它）——有 ⇒ 报 `restarted-loop`（⛔ 不把「已重起」报成 abort）。 */
export async function restartKind(
  root: string,
  kind: DriverKind,
  opts: StartOptions & StopOptions,
  out: (s: string) => void = (s) => process.stdout.write(s),
  err: (s: string) => void = (s) => process.stderr.write(s),
): Promise<number> {
  // restart is also an activation path: refuse a halted kind and run the shared fast preflight BEFORE
  // stop, so a blocked restart never takes down a healthy loop and then discovers the checkout is unsafe.
  const ctl = readControlState(root, process.env, path.posix.join(".quay", DRIVER_KINDS[kind].controlFile));
  if (ctl.parseError) {
    err(`quay driver: could not read control state for restart (${ctl.parseError}) — refusing\n`);
    return 1;
  }
  if (ctl.state.halted) {
    err(`quay driver: ${kind} is halted — refusing restart; use resume --kind ${kind} after the shared safety check\n`);
    return 1;
  }
  if (!requireFastActivationSafety(root, "restart", err, out)) return 1;
  // 停机前取**一份**代次快照：stop 的确认判据与下面的 before/after 都用它（⛔ 两个函数各读一次）。
  const anchorPath = process.env.QUAY_DRIVER_LEGACY_SUPERVISOR !== "1" && anchorOwns(root, kind);
  const pre = anchorPath ? readAnchorLoopLifecycle(root, kind) : null;
  const stopRc = await stopKind(root, kind, out, {
    legacyGraceMs: opts.legacyGraceMs,
    legacyKillWaitMs: opts.legacyKillWaitMs,
    stopTimeoutMs: opts.stopTimeoutMs,
    anchorExitMs: opts.anchorExitMs,
    // ⛔ restart 与 stop 的关键差异（gap-per-kind-stop-…，Plan 步 3）：restart 中止时**恢复期望态**。
    // 见 `stopKindViaAnchor` 里 `stillRunning` 那一支的 WHY。
    restoreDesiredOnFailure: true,
    lifecycleStart: pre ?? undefined,
  });
  if (stopRc !== 0) {
    // 停止窗口用尽 ⇒ 先确认「真实结局」：restore 之后 anchor 可能已经把新一代拉起来了。
    if (anchorPath && pre !== null) {
      const after = await awaitAnchorLoopRestart(root, kind, pre, opts);
      if (after !== null) {
        out(
          `restarted-loop: kind=${kind} — process unchanged (anchor pid=${after.anchorPid ?? "none"}); ` +
          `loop generation ${pre.generation} -> ${after.generation}（旧循环在 stop 窗口内未收尾，窗口用尽后由期望态恢复拉起新一代）\n`,
        );
        return 0;
      }
    }
    err(
      `restart-aborted: kind=${kind} — stop 未确认旧进程树已退出（exit=${stopRc}）；⛔ 不起新循环（否则与旧 loop 双派发）。` +
      `按上面的 stop-failed 行核对 pid；确认旧进程消亡后重跑 \`quay driver restart --kind ${kind}\`。\n` +
      workerStopUnreachableNote(kind),
    );
    return 1;
  }
  const startRc = await startKind(root, kind, opts, out, err);
  if (startRc !== 0) return startRc;
  if (anchorPath && pre !== null) {
    // 成功路径也要报**代次**（AC4 的枚举词表）：`started:` 只说「新一代就绪」，不说「旧代→新代」。
    const post = readAnchorLoopLifecycle(root, kind);
    if (post.evaluated && post.generation > pre.generation) {
      out(
        `restarted-loop: kind=${kind} — process unchanged (anchor pid=${readAnchorPid(root) ?? "none"}); ` +
        `loop generation ${pre.generation} -> ${post.generation}\n`,
      );
    } else {
      // ⛔ 不编造 `restarted-loop`：start 已确认就绪，但代次读数没有前进/读不懂 —— 如实报出差异（硬规则 3b）。
      err(
        `restart-warning: kind=${kind} — start 已确认，但循环代次读数没有前进（before=${pre.generation}，` +
        `after=${post.evaluated ? post.generation : `not-evaluated:${post.reason}`}）；⛔ 不报成 restarted-loop。` +
        `核对：${anchorPaths(root).logFile}\n`,
      );
    }
  }
  return 0;
}

// ── CLI（本 kernel 是 supervisor + 状态操作的【真正实现入口】，cli/driver.ts 直接 import 调用）──────

const VERBS = ["start", "stop", "drain", "resume", "status", "restart", "liveness", "__supervise"];

function parseKernelArgs(argv: string[]) {
  const args = argv.slice(2);
  const cmd = args[0] ?? "start";
  let kind = "promotion";
  let root = "";
  let interval: string | undefined;
  let reconcileInterval: string | undefined;
  let cap: string | undefined;
  let restartDelay = "5";
  let runId: string | undefined;
  let confirmTimeout: string | undefined;
  let json = false;
  for (let i = 1; i < args.length; i++) {
    const a = args[i];
    if (a === "--kind") kind = args[++i];
    else if (a === "--root") root = args[++i];
    else if (a === "--interval") interval = args[++i];
    else if (a === "--reconcile-interval") reconcileInterval = args[++i];
    else if (a === "--cap") cap = args[++i];
    else if (a === "--restart-delay") restartDelay = args[++i];
    else if (a === "--run-id") runId = args[++i];
    else if (a === "--confirm-timeout") confirmTimeout = args[++i];
    else if (a === "--json") json = true;
    else if (a === "--help" || a === "-h") return { help: true } as const;
    else return { error: `driver-runtime: unknown argument: ${a}` } as const;
  }
  return { cmd, kind, root, interval, reconcileInterval, cap, restartDelay, runId, confirmTimeout, json };
}

/** 非负整数判定（`/^\d+$/`）。单一实现（同 splitArgs 的 finding `splitArgs-isNonNegInt-trio`）：
 *  suite-driver / quality-gate-driver 从这里 import，⛔ 不再各带一份副本。 */
export function isNonNegInt(s: string): boolean {
  return /^\d+$/.test(s);
}

/** 本 kernel 的 CLI 入口（`node … driver-runtime.ts <verb> --kind … --root …`）。行为与旧 .sh 对齐：
 *  退出 0 = 成功/健康；1 = 运行/停止失败/liveness 检出死亡；2 = 参数错误。 */
export async function main(argv: string[]): Promise<number> {
  const parsed = parseKernelArgs(argv);
  if ("help" in parsed && parsed.help) {
    process.stdout.write(`driver-runtime — AC151 Layer 0 kernel（supervisor 港进 TS 的真正实现入口）

Usage:
  node --experimental-strip-types plugin/scripts/driver-runtime.ts <start|stop|drain|resume|status|restart|liveness> \\
    --kind <promotion|worker|outer|quality|meta|goal> [--root <repo>] [--interval <ms>] [--reconcile-interval <s>] [--cap <n>] \\
    [--restart-delay <s>] [--run-id <id>] [--confirm-timeout <s>] [--json]

  --confirm-timeout <s>  start/restart 的【存活确认窗口】(default ${DEFAULT_CONFIRM_TIMEOUT_SECS})。窗口内确认 supervisor+driver
                         双活 ⇒ \`started:\` 且退出 0；supervisor 进程已退出且无 driver ⇒ \`start-failed:\` 且退出 1
                         并贴出 supervisor 日志尾；窗口用尽而 supervisor 仍活 ⇒ \`start-pending:\`（⛔ 不是死亡判定）。

stop/restart 的【旧进程树确认】（gap-driver-restart-unreliable-legacy-to-anchor-migration）：
  ⛔ 退出 0 的 \`stopped\` 表示**盘上已无活着的旧形态 supervisor/driver**（每轮重读载体 ⇒ 旧 supervisor
  重拉出的新 driver 也算；SIGTERM 宽限 ${LEGACY_STOP_GRACE_MS}ms → SIGKILL → 回读确认）。停不干净 ⇒
  \`stop-failed:\` + 仍活的 pid 清单 + 退出 1，且**旧形态载体被保留**（那是一个活进程在盘上唯一的记录）。
  \`restart\` 在 stop 非 0 时**中止**（⛔ 不起新循环 ⇒ 不会与旧 loop 双派发），退出 1 = 「重启没发生」。
  worker 的在飞子进程是独立 OS 进程，任何分支都不受影响（只发信号给本 kind 的 pid 载体里的进程）。

anchor 承载时的 restart 结局（gap-anchor-hosted-restart-false-negative-…）：判据是该 kind 自己的
【循环代次】（\`.quay/anchor.log\` 的 \`kind=<k> loop started/stopped\`），⛔ 不是承载进程（anchor）的活性。
  成功 ⇒ \`restarted-loop: kind=<k> — process unchanged (anchor pid=<p>); loop generation <before> -> <after>\`
  （退出 0；同一 anchor 进程内换了新一代循环，\`started:\` 行仍照常输出）。
  失败 ⇒ \`restart-aborted:\`（退出 1；窗口内没有新一代循环，旧循环仍在跑）。
  ⛔ 已经重起的 restart 绝不报成 \`restart-aborted\`：stop 窗口用尽后仍会等一个 \`--confirm-timeout\` 窗口，
  确认 restore-desired 是否已让 anchor 拉起新一代。
`);
    return 0;
  }
  if ("error" in parsed && parsed.error) {
    process.stderr.write(`${parsed.error}\n`);
    return 2;
  }

  const { cmd, kind, root: rawRoot, interval, reconcileInterval, cap, restartDelay, runId, confirmTimeout, json } = parsed;

  if (!KNOWN_KINDS.includes(kind as DriverKind)) {
    process.stderr.write(`driver-runtime: unknown --kind: ${kind || "<empty>"} (expected ${KNOWN_KINDS.join("|")})\n`);
    return 2;
  }
  const k = kind as DriverKind;
  const spec = DRIVER_KINDS[k];

  if (cmd !== "__supervise" && !spec.verbs.includes(cmd)) {
    process.stderr.write(`driver-runtime: kind ${k} does not support '${cmd}' (supports: ${spec.verbs.join(" ")})\n`);
    return 2;
  }

  const rootDir = rawRoot ? path.resolve(rawRoot) : path.resolve(process.cwd());
  if (!fs.existsSync(rootDir)) {
    process.stderr.write(`driver-runtime: invalid --root: ${rootDir}\n`);
    return 2;
  }

  // 稳定承载（AC1）：worktree → 主检出规范化（可观测，不静默）。
  const mainRoot = resolveMainRoot(rootDir);
  if (mainRoot !== rootDir) {
    process.stderr.write(`driver-runtime: relocating carrier worktree=${rootDir} → main=${mainRoot}\n`);
  }
  const root = mainRoot;

  // 轻量校验（正整数/零——驱动自己还会二次校验；此处只防「坏配置 → 重启死循环」）。
  if (interval !== undefined && !isNonNegInt(interval)) {
    process.stderr.write(`driver-runtime: invalid --interval: ${interval}\n`);
    return 2;
  }
  if (reconcileInterval !== undefined && !isNonNegInt(reconcileInterval)) {
    process.stderr.write(`driver-runtime: invalid --reconcile-interval: ${reconcileInterval}\n`);
    return 2;
  }
  if (cap !== undefined && !isNonNegInt(cap)) {
    process.stderr.write(`driver-runtime: invalid --cap: ${cap}\n`);
    return 2;
  }
  if (!isNonNegInt(restartDelay)) {
    process.stderr.write(`driver-runtime: invalid --restart-delay: ${restartDelay}\n`);
    return 2;
  }
  if (confirmTimeout !== undefined && !isNonNegInt(confirmTimeout)) {
    process.stderr.write(`driver-runtime: invalid --confirm-timeout: ${confirmTimeout}\n`);
    return 2;
  }

  const restartDelaySecs = Number(restartDelay);
  const confirmTimeoutSecs = confirmTimeout === undefined ? undefined : Number(confirmTimeout);
  const out = (s: string) => process.stdout.write(s);
  const err = (s: string) => process.stderr.write(s);

  switch (cmd) {
    case "start":
      return await startKind(root, k, { cap, interval, reconcileInterval, restartDelaySecs, runId, confirmTimeoutSecs }, out, err);
    case "stop":
      return await stopKind(root, k, out);
    case "drain":
      return drainKind(root, k, out);
    case "resume":
      return resumeKind(root, k, out);
    case "status":
      return statusForKind(root, k, json, out);
    case "liveness":
      return livenessForKind(root, k, json, out);
    case "restart":
      return await restartKind(root, k, { cap, interval, reconcileInterval, restartDelaySecs, runId, confirmTimeoutSecs }, out, err);
    case "__supervise": {
      const supervisorRunId = runId || `${spec.runPrefix}-${Math.floor(Date.now() / 1000)}`;
      return await runSupervisor({ root, kind: k, cap, interval, reconcileInterval, restartDelaySecs, runId: supervisorRunId });
    }
    default:
      process.stderr.write(`driver-runtime: unknown command: ${cmd} (expected ${VERBS.join("|")})\n`);
      return 2;
  }
}

// Direct entry guard (gate-script-base convention)：仅当本文件是入口时跑 main()。
if (isDirectEntry(import.meta, undefined, "driver-runtime")) {
  main(process.argv).then((code) => { process.exitCode = code; });
}
