// plugin/scripts/driver-state-readings.ts — Layer 0 · 逐 kind 的**状态读数**（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件：`driver-anchor-loop.ts`（start/stop/restart 的 anchor 路径）要读 `aliveness()` /
// 期望态 / 轮心跳，而这几簇此前与 driver-runtime.ts 的控制面互相焊接 ⇒ 搬不动。它们本身只依赖
// fs/path、kind registry 与更底层的叶子（pid 文件 / 载体路径 / 源码监视），故整体搬成一个叶子
// —— 上游两个模块都静态 import 它，⛔ 不产生回边。
// (finding `architecture-analysis|god-module-driver-runtime-regressed-6671-lines`)
//
// ⛔ 搬迁是逐字的（硬规则 5b）—— driver-runtime.ts 仍再导出本节全部名字，公开面不变。
// ⛔ 三态纪律原样保留：`not-evaluated` / 具名 reason 各自独立，⛔ 不与「健康」或「已停」共用取值。

import fs from "node:fs";
import path from "node:path";
import { DRIVER_KINDS, KNOWN_KINDS, type DriverKind } from "./driver-kinds.ts";
import { readPidFile } from "./driver-pid-files.ts";
import { statePaths } from "./driver-carrier-readings.ts";
import { anchorPaths, readAnchorPid } from "./driver-anchor-state.ts";
import { pidAlive } from "../../packages/quay/src/core/server-state.ts";
import { supervisorStaleness, type SourceWatch } from "./driver-source-watch.ts";

/** 与 .sh `date -u +"%Y-%m-%dT%H:%M:%SZ"` 同形（秒级 UTC，⛔ 无毫秒——supervisor log 与 carrier 记录
 *  的 ts 都经此，status 的 last_record_ts 比较也依赖 ISO 可字典序）。 */
export function ts(): string {
  return new Date().toISOString().slice(0, 19) + "Z";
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
