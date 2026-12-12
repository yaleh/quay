// plugin/scripts/driver-kernel-paths.ts — Layer 0 · kernel 资源目录解析（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件：版本读数簇（driver-version-readings.ts）需要 `resolveKernelPluginRoot()`，
// 而它原本定义在 driver-runtime.ts 里 ⇒ 读簇成为叶子就必须把它搬出来。
//
// ⚠️ 与 `kernelSelfPath()` 的分工（⛔ 两个不同的量，不要合并）：
//   · `kernelSelfPath()` 住在 driver-runtime.ts —— 它回答「**本入口文件**的绝对路径」，是 supervisor
//     `__supervise` 自重启的 cmdline 载体（`node <that file> __supervise`）。它必须留在入口文件里。
//   · 本文件的 `resolveKernelScriptsDir()` / `resolveKernelPluginRoot()` 回答「**kernel 的脚本住哪**」
//     —— 即本模块自身所在目录（dev tree = plugin/scripts/；bundle = scripts/dist/，因为 esbuild
//     把本模块内联进入口 bundle，内联模块共享 bundle 的 import.meta.url）。
//   二者在本仓库的两种布局下逐字相等（同目录），差别只在「问的是文件还是目录」。
//
// ⛔ QUAY_PLUGIN_ROOT 覆盖语义原样保留（hermetic 测试缝）。
// ⛔ driver-runtime.ts 仍再导出这两个名字（公开面不变）。

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/** 本 kernel **模块**（不是入口文件）的绝对路径 —— 只用于推导它所在的目录。 */
function kernelModulePath(): string {
  const p = fileURLToPath(import.meta.url);
  try {
    return fs.realpathSync(p);
  } catch {
    return p;
  }
}

/** 本 kernel 的脚本目录（sibling 脚本解析基准：driver / ready-pool-check / send-to-session 都住这里）。
 *  锚在本 kernel 自身安装位置（⛔ 非 opts.root —— AC-203：quay-init 后的第三方项目没有 plugin/）。
 *  QUAY_PLUGIN_ROOT 覆盖基准（hermetic 测试缝，同 Core plugin-root.ts 的手法）。 */
export function resolveKernelScriptsDir(): string {
  const override = process.env.QUAY_PLUGIN_ROOT;
  if (override) return path.join(override, "scripts");
  return path.dirname(kernelModulePath());
}

/** 本 kernel 的 plugin root（含 scripts/ 的目录；出厂 settings 的基准）。QUAY_PLUGIN_ROOT 覆盖。 */
export function resolveKernelPluginRoot(): string {
  const override = process.env.QUAY_PLUGIN_ROOT;
  if (override) return override;
  const dir = path.dirname(kernelModulePath());
  return path.basename(dir) === "dist" ? path.dirname(path.dirname(dir)) : path.dirname(dir);
}
