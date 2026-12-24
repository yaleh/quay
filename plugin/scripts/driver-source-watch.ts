// plugin/scripts/driver-source-watch.ts — Layer 0 · 源码监视 / supervisor 陈旧判定（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件：`aliveness()`（driver-state-readings.ts）要读 supervisor 陈旧读数，而这一簇
// （被监视源码的 import 闭包 + /proc 启动时刻推导）只依赖 fs/path 与四个叶子模块 ⇒ 整体搬成叶子，
// 读侧可以静态 import 它而不产生反向边。迁出后 driver-runtime.ts 不再持有本簇。
// (finding `architecture-analysis|god-module-driver-runtime-regressed-6671-lines`)
//
// ⛔ 搬迁是逐字的（硬规则 5b：不是复制一份）—— driver-runtime.ts 仍再导出本节全部名字，公开面不变。
// ⛔ 语义未变：读不到 / 不在源树上 ⇒ 具名三态（`watched` / `mirror` / `unwatched`），⛔ 不与「新鲜」同形。

import fs from "node:fs";
import path from "node:path";
import { DRIVER_KINDS, type DriverKind } from "./driver-kinds.ts";
import { resolveKernelPluginRoot, resolveKernelScriptsDir } from "./driver-kernel-paths.ts";
import { mainCheckoutRoot } from "./repo-root.ts";
import { codeOnlyText } from "./source-text-lib.ts";
import { pidAlive } from "../../packages/quay/src/core/server-state.ts";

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
