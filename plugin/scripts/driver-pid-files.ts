// plugin/scripts/driver-pid-files.ts — Layer 0 · pid / 落盘的原子原语（从 driver-runtime.ts 迁出）。
//
// 为什么单独成文件：anchor 状态读数（driver-anchor-state.ts）只需要 `readPidFile`，而它原本住在
// driver-runtime.ts 里 ⇒ 任何想成为叶子模块的读簇都得反向 import driver-runtime（值环）。
// 这两个函数是纯 fs 原语、零 driver 依赖，搬出来即成为两个读簇的共同叶子。
//
// ⛔ driver-runtime.ts 仍再导出这两个名字（公开面不变）。

import fs from "node:fs";
import path from "node:path";

/** 读 pid 文件（缺失/读失败 ⇒ ""，⛔ 不抛）。 */
export function readPidFile(file: string): string {
  try {
    return fs.readFileSync(file, "utf8").trim();
  } catch {
    return "";
  }
}

/** 写 pid 文件（原子语义不需要——单进程写；mkdir -p）。返回落盘路径。 */
export function writePidFile(file: string, pid: number): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${pid}\n`, "utf8");
  return file;
}
