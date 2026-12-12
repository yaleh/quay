// plugin/scripts/driver-anchor-state.ts — Layer 0 · anchor 状态载体的路径与读侧（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件：版本读数簇（driver-version-readings.ts）的 cmdline 认不出内核时，退回 anchor 每个
// reconcile pass 重写的回读面 `.quay/anchor.json.bundle.kernel` —— 它需要 `readAnchorPid` /
// `readAnchorBundleReading`。这两个读侧 + 它们共享的路径常量与 bundle 三态类型构成一个纯叶子，
// 搬出 driver-runtime.ts 后读簇可以静态 import 它而不产生反向边。
//
// ⛔ 搬迁是逐字的（硬规则 5b：不是复制一份）——driver-runtime.ts 仍再导出本节全部名字。
// ⛔ 语义未变：仍然只有 ENOENT 之外的可读性错误由调用方各自具名，本文件读不出 ⇒ null（fail-closed）。

import fs from "node:fs";
import path from "node:path";
import type { DriverKind } from "./driver-kinds.ts";
import { readPidFile } from "./driver-pid-files.ts";

// ── kernel bundle 同步三态（anchor 自报读数的取值词表）──────────────────────────────────────────
/** 把一个 `KernelBundleRebuildResult` 的**取值**（硬规则 3b：⛔ 不同形态不共用取值）。 */
export type KernelBundleSyncState =
  /** 本内核不比源树旧（或压根没有源可推进）—— 无需动作。 */
  | "fresh"
  /** 陈旧，且本内核之外**存在**一份更新的内核 ⇒ 走既有的整进程自刷新（⛔ 不重建）。 */
  | "stale-swappable"
  /** 陈旧且换不动 ⇒ 机械重建**成功**（下一步是整进程重启把它加载进来）。 */
  | "stale-rebuilt"
  /** 陈旧且换不动 ⇒ 重建**尝试过但失败**（如实留痕，⛔ ⛔ 不静默降级成 fresh）。 */
  | "stale-rebuild-failed"
  /** 陈旧且换不动 ⇒ **没有可用动作**（找不到构建脚本 / 被 kill switch 关掉）。⛔ 三态之一，不与 fresh 同形。 */
  | "stale-no-action"
  /** 读不出内核/源树读数 —— ⛔ 与 fresh 不同形（硬规则 3b）。 */
  | "not-evaluated";

// ── anchor 载体路径（SPEC §7 阶段 C：一个 anchor 进程承载全部 kind 循环）────────────────────────
//
// ⛔ `.quay/anchor.pid` 刻意【不】叫 `*-driver.pid`：AC-255 的判据数的是「**承载 driver 循环**的
// 进程数」，它读 `.quay/*-driver.pid` / `.quay/*-driver-supervisor.pid` 的**去重 pid 集合**。anchor
// 把每个 kind 的 `.quay/<prefix>.pid` 写成自己的 pid ⇒ 六个文件、**一个**去重后的存活 pid——这正是
// 「一个进程承载六个 kind」这一事实的诚实表示，⛔ 不是把计数改小（进程数另有直接量：`ps`）。

export const ANCHOR_PID_REL = ".quay/anchor.pid";
export const ANCHOR_DESIRED_REL = ".quay/anchor-desired.json";
export const ANCHOR_STATE_REL = ".quay/anchor.json";
export const ANCHOR_LOG_REL = ".quay/anchor.log";
/** 「哪些 kind 是被**显式停掉**的」记录（GOAL-017/AC-255 能力半边；见 `readKindStops` 的头注释）。 */
export const ANCHOR_KIND_STOPS_REL = ".quay/anchor-kind-stops.json";
/** anchor 的**退出记录**（见下面 `AnchorExitReading` 的头注释；gap-anchor-exit-without-trace-result-success）。 */
export const ANCHOR_EXIT_REL = ".quay/anchor-exit-state.json";

export function anchorPaths(root: string): {
  pidFile: string;
  desiredFile: string;
  stateFile: string;
  logFile: string;
  kindStopsFile: string;
  exitFile: string;
} {
  return {
    pidFile: path.join(root, ANCHOR_PID_REL),
    desiredFile: path.join(root, ANCHOR_DESIRED_REL),
    stateFile: path.join(root, ANCHOR_STATE_REL),
    logFile: path.join(root, ANCHOR_LOG_REL),
    kindStopsFile: path.join(root, ANCHOR_KIND_STOPS_REL),
    exitFile: path.join(root, ANCHOR_EXIT_REL),
  };
}

/** 读 anchor pid（不存在/不可读/非正整数 ⇒ null）。 */
export function readAnchorPid(root: string): number | null {
  const raw = readPidFile(anchorPaths(root).pidFile);
  return /^\d+$/.test(raw) ? Number(raw) : null;
}

// ── anchor 自报的 bundle 同步读数 ───────────────────────────────────────────────────────────────
/** `.quay/anchor.json` 里 anchor 自报的**内核 bundle 同步读数**（每个 reconcile pass 重写）。
 *
 *  为什么它是一个**独立字段**而不是一行日志（硬规则 3b）：日志行只有人读得到，而「本内核比源树旧」
 *  在**任何结构化读数**里此前都与「一切正常」同形 —— 那正是它静默持续 2 天的形态。取值见
 *  `KernelBundleSyncState`（⛔ `not-evaluated` / `stale-no-action` 各自独立，⛔ 不与 `fresh` 同形）。 */
export interface AnchorBundleReading {
  state: KernelBundleSyncState;
  /** 本内核内核文件的绝对路径（读不出 ⇒ null）。 */
  kernel: string | null;
  /** 该文件的构建时刻（ISO；读不出 ⇒ null）。 */
  builtAt: string | null;
  /** 被比较的源树 scripts 目录（不是 mirror 形态 ⇒ null）。 */
  sourceDir: string | null;
  /** 源树被监视文件的最新 mtime（ISO；不是 mirror 形态 ⇒ null）。 */
  sourceMtime: string | null;
  /** 陈旧时，哪些 kind 参与了这个判定（KernelBundleSyncState 的 stale-* 三态才有意义）。 */
  kinds: DriverKind[];
  /** 最近一次机械重建的读数（没试过 ⇒ null）。 */
  rebuild: { attempted: boolean; ok: boolean; reason: string | null; command: string | null; at: string } | null;
  /** 本读数被写入的时刻（ISO）。 */
  at: string | null;
}

/** 读 anchor 自报的 bundle 同步读数（`.quay/anchor.json` 的 `bundle` 字段）。
 *  ⛔ 读不出 / 不是三态里的取值 ⇒ **null**（调用方 fail-closed；⛔ 不把「读不懂」当 `fresh`）。 */
export function readAnchorBundleReading(root: string): AnchorBundleReading | null {
  let raw: string;
  try {
    raw = fs.readFileSync(anchorPaths(root).stateFile, "utf8");
  } catch {
    return null;
  }
  try {
    const j = JSON.parse(raw) as { bundle?: unknown };
    const b = j.bundle as AnchorBundleReading | undefined;
    if (!b || typeof b.state !== "string") return null;
    const known: readonly string[] = ["fresh", "stale-swappable", "stale-rebuilt", "stale-rebuild-failed", "stale-no-action", "not-evaluated"];
    if (!known.includes(b.state)) return null;
    return b;
  } catch {
    return null;
  }
}
