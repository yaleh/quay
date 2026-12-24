// plugin/scripts/driver-anchor-loop.ts — Layer 0 · anchor 承载 kind 的**循环代次 / 启停**（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件：本簇（anchor.log 的逐 kind 循环生命周期读数 + 遗留 pair 拆除 + anchor 路径的
// stop/drain/resume + restart 的代次等待）是 finding
// `architecture-analysis|god-module-driver-runtime-regressed-6671-lines` 指认的** accretion 主体**
// （:5399–6512，约 1113 行）。它只依赖 fs/path、ControlPlane（driver-shared）、doc-branch 单一真相源
// （Core branch-model）与 driver-state-readings（读侧）—— 全部是叶子 ⇒ 可以整体搬出。
//
// ⛔ `startKind` / `startKindViaAnchor` 仍住 driver-runtime.ts：它们要 `spawnAnchor` / `runEnvironmentSmoke`
//   / `kernelSelfPath`，后两者各自的闭包与内存包络/启动面焊在一起（见各函数的 WHY），搬到本文件会
//   引入回边。⇒ 本文件持有**除 start 之外**的 kind 生命周期动词。
// ⛔ 搬迁是逐字的（硬规则 5b）—— driver-runtime.ts 仍再导出本节全部名字，公开面不变。

import fs from "node:fs";
import path from "node:path";
import { DRIVER_KINDS, type DriverKind } from "./driver-kinds.ts";
import { readPidFile } from "./driver-pid-files.ts";
import { statePaths } from "./driver-carrier-readings.ts";
import { anchorPaths, readAnchorPid } from "./driver-anchor-state.ts";
import { sleep } from "./gate-script-base.ts";
import { readControlState, writeControlState, applyHalt, checkFastActivationSafety } from "./driver-shared.ts";
import { resolveDocBranchName } from "../../packages/quay/src/core/config.ts";
import { checkDocBranchInvariant, ensureDocBranch } from "../../packages/quay/src/core/branch-model.ts";
import { pidAlive } from "../../packages/quay/src/core/server-state.ts";
import { aliveness, readDesired, updateDesired, anchorHosts } from "./driver-state-readings.ts";

/** start 的【存活确认窗口】（秒，缺省值）。⚠️ 它不是「死亡判定窗」——窗口用尽只产出
 *  `start-pending`（第三种取值），死亡只在【决断信号】上判（见 startKind 的确认段注释）。 */
export const DEFAULT_CONFIRM_TIMEOUT_SECS = 30;
/** 确认轮询间隔（ms）。轻量（读 pid 文件 + kill -0 判定），远小于窗口。 */
export const CONFIRM_POLL_MS = 250;

/** 一个文件的末 N 行（报死因时贴出 supervisor 日志尾；读不到 ⇒ 空串，⛔ 不是「无死因」）。 */
export function fileTailLines(file: string, n = 8): string {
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
export async function awaitDriverConfirmation(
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
export function reportUnconfirmed(root: string, kind: DriverKind, v: ConfirmResult, confirmSecs: number, err: (s: string) => void): void {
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
export function requireFastActivationSafety(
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
export function anchorOwns(root: string, kind: DriverKind): boolean {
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

export const LEGACY_STOP_GRACE_MS = 10_000;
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
export function rmCarrierUnlessForeignLive(file: string, ownPid: number | null): void {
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
export function workerStopUnreachableNote(kind: DriverKind): string {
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
export async function awaitAnchorLoopRestart(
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
