// plugin/scripts/driver-version-readings.ts — Layer 0 · 已加载内核版本 vs 已安装版本 / PATH 命中版本 /
// .quay/plugin 指引链接版本（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件（gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines）：
// 这一簇是**纯读**——它只回答三个版本量（宿主进程实际加载了哪份内核 / PATH 上那个 quay 是哪版 /
// 项目指引链接指向哪版），不驱动、不重启、不写工作区。它依赖的 Core 实现
// （packages/quay/src/core/loaded-version.ts）本来就是叶子，本文件因此不产生任何反向边。
//
// ⛔ 「哪一段 cmdline 算内核」的 probe 在这里（`DRIVER_HOST_PROBE`），它退回 anchor 回读面时需要
// driver-anchor-state.ts 的两个读侧函数——那是同层的叶子模块，⛔ 不是反向 import driver-runtime。
// ⛔ 搬迁逐字（硬规则 5b）；driver-runtime.ts 仍再导出本节全部名字，公开面不变。
// ⛔ 只报不修：本文件不自动重启、不改 PATH、不动 .quay/plugin。

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  loadedVersionReadingForHost,
  readVersionOfDirectory,
  installedVersionFromRegistry,
  compareVersions,
  versionOfLoadedScript,
  pickKernelScript,
  DRIVER_HOST_NOUN,
  type LoadedVersionState,
  type VersionRelation,
  type LoadedVersionReading,
} from "../../packages/quay/src/core/loaded-version.ts";
import { readAnchorPid, readAnchorBundleReading } from "./driver-anchor-state.ts";
import { resolveKernelPluginRoot } from "./driver-kernel-paths.ts";

// ── Layer 0 · 已加载内核版本 vs 已安装版本（gap-driver-status-loaded-vs-installed-version-drift）──────
//
// 缺陷（2026-09-23 生产实测，claudecodeui）：`status` 的新鲜度判定（`supervisor_stale` / `source_watch`）
// 求值的是**执行 status 命令的那个内核自己的目录**（`sourceWatch` 的基准是 `resolveKernelScriptsDir()`），
// ⛔ 不是**正在运行的 anchor 实际加载的目录**。实测：pid 2166980 自 2026-09-20 10:28 起跑
// `…/cache/quay/quay/0.10.0/scripts/dist/driver-anchor.js`，而插件已装 0.11.0；用 0.11.0 的 kernel 读
// 出 `supervisor_stale="fresh"`、`source_watch="unwatched"`——**一个落后 3 天的进程被报成 fresh**
// （硬规则 3b：读错了对象 ⇒ 读数与「合格」同形）。上游 `caeca6f9c`（2026-09-20 17:14，晚于 0.10.0
// cache 的构建时刻 10:18）因此在 claudecodeui 整整 3 天未生效，而没有任何读数能显示这一点。
// 第二个漂移源：`.quay/config.yml` 的 provider `path` 写的是**安装当时**的 cache 版本目录，升级后不变。
// 第三个漂移源（gap-path-resolved-quay-version-not-in-driver-status）：**执行 `quay` 命令时 PATH 实际
// 命中的是哪一版**。2026-10-05 生产实测：本机 PATH 里冻结着 `cache/quay/quay/0.11.0/bin`，`which -a quay`
// 第一项是 0.11.0，而注册表已是 0.14.0——人敲 `quay ...` 跑的是 0.11.0，而前两个量都不回答这一点
// （`loaded_version` 问的是常驻 anchor 加载了哪版，`config_provider_path` 问的是配置里 provider 指向哪版）。
//
// 读法（硬规则 4b：用**外部可核**的直接量，⛔ 不用被测对象自报的心跳/派生计数）：
//   · 「运行中进程实际加载了哪份内核」—— `/proc/<pid>/cmdline`（进程自己的 exec 实参，外部可核）。
//     ⛔ 只有当 cmdline 读不出内核实参时，才退回 anchor 的**回读面** `.quay/anchor.json.bundle.kernel`
//     （每个 reconcile pass 重写；它是 anchor 对**自己**内核路径的自报 = second-best）——哪一种来源被
//     采信由 `loadedKernelSource` 单列，⛔ 不把两者混成同一个读数。
//   · 「当前已安装版本」—— `~/.claude/plugins/installed_plugins.json` 里 `quay@quay` 的**最高**版本条目
//     （附安装时刻 `installedAt`/`lastUpdated`）；注册表读不到时退回**本内核自己的 `VERSION` 文件**。
//   · 「PATH 命中的那一版」—— `command -v quay` 的 realpath 所在**版本目录的 `VERSION` 文件**
//     （⛔ 不 exec `quay --version`——它受 bundle 内嵌版本影响，见 gap-release-bundle-embeds-dev-version-
//     after-stamp）；与注册表所选条目比较，给 `path_quay_version`。找不到 quay / 推不出版本 / 注册表读不出
//     ⇒ 一律 `not-evaluated`（⛔ 不与 `current` 同形）。
//   · 两个版本都拿到才判；任一读不到 ⇒ `not-evaluated`（⛔ 不与 `current` 同形）。
//   ⛔ 都只报，⛔ **不自动重启**（重启时机由人或 manager 决定）；`behind` 的人可读形态给出 `quay driver
//     restart` 的提示。
//
// 与 `sourceWatch`/`supervisorStaleness` 的分工（⛔ 不是同一条判据的两种写法）：
//   · `supervisor_stale` 比的是【本内核目录里的源码 mtime vs 宿主进程启动时刻】——它对**装好的产物**
//     恒报 `unwatched`+fresh（盘上没有源可推进），这正是本缺陷静默的形态；
//   · 本条比的是【宿主进程**实际加载的**内核版本 vs 已安装版本】——装好的产物上只有它能取假。
//   两者都保留：前者回答「我改的源码进了那个进程没有」，后者回答「那个进程跑的是不是装好的那版」。

// `LoadedVersionState` / `VersionRelation` / `LoadedVersionReading` 三者（以及下文的
// `compareVersions` / `readVersionFile` / `versionOfLoadedScript` / `installedVersionFromRegistry` /
// `providerPathVersions` / `configProviderPathReading` / `loadedScriptFromCmdline`）的**唯一实现**在
// `packages/quay/src/core/loaded-version.ts`（见文件顶部那一节 import 的 WHY）。本文件此处只保留**内核
// 特有**的那几件：PATH 命中读数、`.quay/plugin` 指引链接读数、以及「哪一段 cmdline 算内核」的 probe。

/** 「执行 `quay` 命令时 PATH 实际命中的是哪一版」的完整读数（见本区第三漂移源的注释）。
 *  ⛔ 三种「读不到」各自 ⇒ `state:"not-evaluated"` + 非空 `reason`（硬规则 3b：读不到不得伪装成
 *  `current`）：① PATH 上找不到 quay；② 命中但推不出版本；③ 注册表读不出（比较基准缺失）。
 *  ⛔ 每一格都有独立取值（`path`/`version` 的 `null` 与 `reason`），⛔ 不与「一致」同形。 */
export interface PathQuayVersionReading {
  state: LoadedVersionState;
  /** PATH 上第一个 `quay` 的 realpath（`readlink -f` 的等价物；找不到 / 解析不出 ⇒ null）。 */
  path: string | null;
  /** 从 `path` 推出的版本（⛔ 从该版本目录的 `VERSION` 文件，⛔ 不 exec `quay --version`；读不出 ⇒ null）。 */
  version: string | null;
  /** `path` 的版本 vs 注册表已安装版本的方向（`loaded-older` = PATH quay 更旧）。 */
  relation: VersionRelation;
  /** `not-evaluated` 的原因（⛔ 读不出时必须给，⛔ 不得为空——空读不出与「没问题」同形）。 */
  reason: string | null;
}

/** 「已加载内核版本 vs 已安装版本」的判定（见本节头注释）。**实现只有一份**（上面 import 的那一节）：
 *  本函数只提供**内核特有**的那两件 —— 从 cmdline 里认内核脚本，以及 cmdline 认不出时退回 anchor
 *  每个 reconcile pass 重写的回读面 `.quay/anchor.json.bundle.kernel`（第二来源，由 `source` 单列）。
 *
 *  `hostPid` = 承载本工作区驱动循环的**宿主进程**（收敛形态 = anchor；旧形态 = supervisor）——
 *  调用方从 `aliveness()` 传（`a.host === "anchor" ? a.anchorPid : a.supervisorPid`）。
 *  `opts.homeDir` / `opts.selfVersion` 是 hermetic 测试缝（缺省 = 真 HOME / 本内核 plugin root 的
 *  `VERSION`）——⛔ 生产调用方不传。 */
export function loadedVersionReading(
  root: string,
  hostPid: number | null,
  opts: { homeDir?: string; selfVersion?: string | null } = {},
): LoadedVersionReading {
  return loadedVersionReadingForHost(root, hostPid, DRIVER_HOST_PROBE, {
    ...opts,
    // 注册表读不出时的第二来源 = **本内核自己** plugin root 的版本记录（惰性：Core 侧只在需要时才调）。
    selfVersionResolver: () => readVersionOfDirectory(resolveKernelPluginRoot()),
  });
}

/** anchor/supervisor 的 probe：cmdline 里认内核脚本（`pickKernelScript`），认不出时退回 anchor 的
 *  回读面 —— ⛔ 只认**同一个 pid** 的回读面（换代/残留的回读面不得冒充）。serve 宿主没有这一层
 *  （它不写「我加载了哪个脚本」的回读面），故 `SERVE_HOST_PROBE` 只有前半。 */
const DRIVER_HOST_PROBE = {
  noun: DRIVER_HOST_NOUN,
  pick: pickKernelScript,
  fallback(root: string, hostPid: number): { script: string; source: "anchor-state" } | null {
    if (readAnchorPid(root) !== hostPid) return null;
    const b = readAnchorBundleReading(root);
    return b?.kernel ? { script: b.kernel, source: "anchor-state" as const } : null;
  },
};

/** PATH 上第一个 `quay` 的 realpath（`command -v quay` + `readlink -f` 的等价物；⛔ 不 shell out、
 *  ⛔ 不 exec quay 自己）。逐个 PATH 目录找**存在的普通文件** `<dir>/quay`，取第一个。
 *  ⛔ 一个都找不到 ⇒ null；命中了但 realpath 解析失败 ⇒ null（= 读不懂，⛔ 不退回字面路径猜，
 *  硬规则 3b：读不到不得伪装成「命中且合格」）。 */
export function pathResolvedQuay(opts: { pathEnv?: string } = {}): string | null {
  const pathEnv = opts.pathEnv ?? process.env.PATH ?? "";
  for (const dir of pathEnv.split(path.delimiter)) {
    if (dir === "") continue;
    const cand = path.join(dir, "quay");
    try {
      // ⛔ 必须是普通文件：一个名为 `quay` 的目录不是 `command -v quay` 会命中的东西。
      if (!fs.statSync(cand).isFile()) continue;
    } catch {
      continue; // 不存在 / stat 失败 ⇒ 这一条不算命中
    }
    try {
      return fs.realpathSync(cand);
    } catch {
      return null; // 命中了但解析不出真实路径 ⇒ 读不懂
    }
  }
  return null;
}

/** 「PATH 命中的 quay 是哪一版」的判定（见本区第三漂移源的注释）。
 *
 *  取 PATH 上第一个 `quay` 的 realpath（`pathResolvedQuay`），从**该版本目录的 `VERSION` 文件**读版本
 *  （⛔ 不 exec `quay --version` —— 它受 bundle 内嵌版本影响，见 gap-release-bundle-embeds-dev-version-
 *  after-stamp），与**注册表所选条目**比较，给 `current`/`behind`/`ahead`/`not-evaluated`。
 *  ⛔ 只报，⛔ 不自动修复 PATH（人敲 `quay ...` 跑的是哪一版，由人选 PATH 决定）。
 *
 *  `opts.homeDir` / `opts.pathEnv` / `opts.quayPath` 是 hermetic 测试缝（缺省 = 真 HOME / 真 PATH /
 *  自己解析 PATH quay）——⛔ 生产调用方不传。`quayPath` 显式给 `null` 时表示「PATH 上没有 quay」。 */
export function pathQuayVersionReading(
  opts: { homeDir?: string; pathEnv?: string; quayPath?: string | null } = {},
): PathQuayVersionReading {
  const homeDir = opts.homeDir ?? process.env.HOME ?? os.homedir();
  const realpath = opts.quayPath !== undefined ? opts.quayPath : pathResolvedQuay({ pathEnv: opts.pathEnv });
  if (realpath === null) {
    return {
      state: "not-evaluated",
      path: null,
      version: null,
      relation: "not-evaluated",
      reason: "no `quay` executable found on PATH",
    };
  }
  const version = versionOfLoadedScript(realpath);
  if (version === null) {
    return {
      state: "not-evaluated",
      path: realpath,
      version: null,
      relation: "not-evaluated",
      reason: `cannot derive a version from the PATH-resolved quay (${realpath})`,
    };
  }
  const reg = installedVersionFromRegistry(homeDir);
  if (reg === null) {
    return {
      state: "not-evaluated",
      path: realpath,
      version,
      relation: "not-evaluated",
      reason: "cannot determine the installed version (installed_plugins.json unreadable) — no baseline to compare the PATH quay against",
    };
  }
  const c = compareVersions(version, reg.version);
  const relation: VersionRelation =
    c === null ? (version === reg.version ? "equal" : "not-evaluated") : c === 0 ? "equal" : c < 0 ? "loaded-older" : "loaded-newer";
  const state: LoadedVersionState =
    relation === "equal" ? "current" : relation === "loaded-older" ? "behind" : relation === "loaded-newer" ? "ahead" : "not-evaluated";
  return { state, path: realpath, version, relation, reason: null };
}

/** 一个插件根目录的版本：`VERSION` 文件，读不到时退回 `.claude-plugin/plugin.json` 的 `version`。
 *  ⛔ 不用 `quay --version` 输出 —— bundle 内嵌的是 dev 版本（gap-release-bundle-embeds-dev-version-
 *  after-stamp），那是另一个量。
 *  ⚠️ 「从一个目录读版本记录」这件事实**只有一份实现**（Core `loaded-version.ts:readVersionOfDirectory`）
 *  —— 本函数只是它在本文件的入口名，⛔ 不是第二份读法（硬规则 5b）。两条记录在本仓库与 cache 布局上
 *  恒相等（`plugin/VERSION` == `plugin/.claude-plugin/plugin.json`），故优先级的差别取不到假。 */
export function pluginRootVersion(dir: string | null): string | null {
  return dir === null ? null : readVersionOfDirectory(dir);
}

/** 「项目指引链接已退役」的**正本**（日期/版本只在此处写一次，⛔ 不在第二个文件重复）：
 *  人 2026-10-25 裁定 `/quay:init` 不再生成 `<project>/.quay/plugin`（写侧正本 =
 *  tasks/gap-quay-init-retire-project-plugin-link.md）。外部消费者改为按 Claude 插件 scope 解析 CLI。
 *
 *  ⇒ 该链接**不存在**从此是**正常态**，不是「无法评估」：`retired`。第二个实现（goal-driver.ts 的
 *  健康探针）只引用本节，⛔ 不各自再写一份退役日期/版本。 */
export type PointerReadingState = LoadedVersionState | "retired";

/** `driver status` 的 `pointer` 读数：Core 自身所在插件根 vs 项目指引链接 `.quay/plugin` 的版本关系
 *  （gap-project-quay-pointer-is-init-plugin-root-and-version-records-derive-from-it (B)）。
 *
 *  语义（⛔ 五态互不同形；退役正本见 `PointerReadingState`）：
 *  - `current`       链接与 Core 同版本；
 *  - `behind`        链接落后于 Core（`/quay:init` 之后插件升过级）；
 *  - `ahead`         链接比 Core 新（Core 是旧 checkout）；
 *  - `retired`       链接**不存在** —— 已退役（2026-10-25），缺省是正常态。⛔ 不是 `not-evaluated`；
 *  - `not-evaluated` **读不懂**：路径在但不是符号链接（用户内容，Q1 迁移拒绝动它）/ 目标无
 *    plugin.json / Core 版本读不到。⛔ 「读不懂」不得与「已退役」同形（硬规则 3b）。
 *  Core ⛔ 任何路径都不写这个链接（多版本会话并存时运行期刷新会互相覆盖），只报漂移。 */
export interface PointerReading {
  state: PointerReadingState;
  coreVersion: string | null;
  coreRoot: string | null;
  linkTarget: string | null;
  linkVersion: string | null;
  reason: string | null;
}

export function pointerReading(root: string, opts: { coreRoot?: string | null } = {}): PointerReading {
  const coreRoot = opts.coreRoot !== undefined ? opts.coreRoot : resolveKernelPluginRoot();
  const coreVersion = pluginRootVersion(coreRoot);
  const linkPath = path.join(root, ".quay", "plugin");
  let linkTarget: string | null = null;
  // 「不存在」与「在但不是符号链接」必须分开：前者是退役正常态，后者是**读不懂**的用户内容
  // （Q1 迁移对普通文件/目录拒绝动它）。⛔ 用一个 null 同时表示两者会把它们压成同一态（硬规则 3b）。
  let linkPresent = false;
  let linkIsSymlink = false;
  try {
    const st = fs.lstatSync(linkPath);
    linkPresent = true;
    linkIsSymlink = st.isSymbolicLink();
    if (linkIsSymlink) linkTarget = fs.readlinkSync(linkPath);
  } catch {
    linkPresent = false;
  }
  const linkVersion = linkTarget === null ? null : pluginRootVersion(linkTarget);
  const base = { coreVersion, coreRoot, linkTarget, linkVersion };
  if (!linkPresent) {
    // 退役（2026-10-25）之后「链接不存在」是**正常态**，不是「无法评估」——见 PointerReadingState。
    return {
      state: "retired",
      ...base,
      reason: "the .quay/plugin symlink is retired — its absence is the normal state (quay init no longer creates it; human ruling 2026-10-25)",
    };
  }
  if (!linkIsSymlink) {
    return {
      state: "not-evaluated",
      ...base,
      reason: `the .quay/plugin path exists but is not a symlink — it is user content, not a (retired) pointer, so it cannot be read as a version relation`,
    };
  }
  if (linkVersion === null) {
    return { state: "not-evaluated", ...base, reason: `the .quay/plugin target (${linkTarget}) carries no plugin.json version` };
  }
  if (coreVersion === null) {
    return { state: "not-evaluated", ...base, reason: "cannot read this Core plugin root's version" };
  }
  const c = compareVersions(coreVersion, linkVersion);
  const state: LoadedVersionState =
    c === null ? (coreVersion === linkVersion ? "current" : "not-evaluated") : c === 0 ? "current" : c > 0 ? "behind" : "ahead";
  return { state, ...base, reason: null };
}
