// @test-group engine
// build-entry-guard.test.mjs — "was this module RUN, or IMPORTED?" must survive a SYMLINKED path
// (tasks/gap-meta-capabilityrefusalreason; same defect class as tasks/gap-quay-entry-guard-symlink-broken).
//
// 缺陷（2026-12-11 实测，本机 `/home/yale` → `/data/home/yale`）：
//   `path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)` 在**任何**含符号链接的路径下为假
//   —— ESM 加载器把 `import.meta.url` 实路径化，而 argv[1] 保留调用方写的拼法。后果不是报错而是
//   **静默 exit 0 且什么都没构建**：
//     node /home/yale/.../packages/quay/scripts/build-dist.mjs  ⇒ 无输出、EXIT=0、dist/ 不存在
//     node /data/home/yale/.../packages/quay/scripts/build-dist.mjs ⇒ 正常构建
//   它在调用点与被"构建过了"同形，直到三步之后才以 `sync-vendor.sh … requires a built Core bundle`
//   (exit 2) 暴露 —— 而 `ensurePrebuiltDist` 在 `/home` 拼法的 fan-in 工作树上因此恒失败，基线 A/B
//   恒不可评估，一条既存红永远无法被认成 baseline-red。
//
// 四臂，各自能取假：
//   ① 真路径直接调用 ⇒ true；另一个文件 ⇒ false；argv[1] 缺失（import / -e）⇒ false；
//   ② **符号链接拓扑（回归臂）**：把同一个探针模块从**符号链接目录**下 spawn ⇒ 判为「被运行」。
//      ⛔ 若有人把 `path.resolve(argv[1]) === fileURLToPath(import.meta.url)` 写回来，这一臂立刻红；
//   ③ import 而不运行 ⇒ 判为「被 import」（⛔ 不把 import 当运行：那会让测试 import 时跑构建）；
//   ④ 三个构建入口都走这同一个判定（源码位置无关地按 `isInvokedAsScript(` 计数），⛔ 不是各写一份。
//
// Run: node --test packages/quay/test/build-entry-guard.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { isInvokedAsScript } from "../scripts/build-entry-guard.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const pkgRoot = path.resolve(here, "..");
const guardPath = path.join(pkgRoot, "scripts", "build-entry-guard.mjs");
const selfUrl = pathToFileURL(guardPath).href;

const tmpDirs = [];
function mkTmp(prefix) {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tmpDirs.push(d);
  return d;
}
process.on("exit", () => {
  for (const d of tmpDirs) {
    try { fs.rmSync(d, { recursive: true, force: true }); } catch { /* best-effort */ }
  }
});

// ── ① 判定函数本身：真路径 / 别的文件 / 没有 argv ────────────────────────────────────────────

test("① 真路径 ⇒ true；别的文件 ⇒ false；argv[1] 缺失 ⇒ false（恒真/恒假都被排除）", () => {
  assert.equal(isInvokedAsScript(guardPath, selfUrl), true, "以真实路径被 spawn ⇒ 是被运行");
  assert.equal(isInvokedAsScript(path.join(pkgRoot, "scripts", "build-dist.mjs"), selfUrl), false,
    "另一个文件（不同 basename 且不同 realpath）⇒ 不是被运行");
  assert.equal(isInvokedAsScript(undefined, selfUrl), false, "import / node -e ⇒ 没有 argv[1] ⇒ 不是被运行");
  assert.equal(isInvokedAsScript("", selfUrl), false, "空 argv[1] ⇒ 不是被运行（⛔ 不因空串放行）");
  assert.equal(isInvokedAsScript(path.join(os.tmpdir(), "no-such-file-xyz.mjs"), selfUrl), false,
    "两个 realpath 都算不出时按 basename 兜底：不同名 ⇒ false");
});

// ── ② 回归臂：符号链接拓扑下仍判为「被运行」 ────────────────────────────────────────────────

test("② 符号链接拓扑：从 symlink 目录 spawn 同一模块 ⇒ ENTRY（旧写法在这里静默 exit 0）", () => {
  const real = mkTmp("entry-guard-real-");
  const linkParent = mkTmp("entry-guard-link-");
  const probe = path.join(real, "probe-entry.mjs");
  fs.writeFileSync(
    probe,
    [
      `import { isInvokedAsScript } from ${JSON.stringify(pathToFileURL(guardPath).href)};`,
      `process.stdout.write(isInvokedAsScript(process.argv[1], import.meta.url) ? "ENTRY" : "IMPORT");`,
      "",
    ].join("\n"),
    "utf8",
  );
  const linkedDir = path.join(linkParent, "via-link");
  fs.symlinkSync(real, linkedDir);
  const linkedProbe = path.join(linkedDir, "probe-entry.mjs");
  assert.notEqual(linkedProbe, probe, "前提：两条拼法不是同一个字符串");
  assert.equal(fs.realpathSync(linkedProbe), fs.realpathSync(probe), "前提：两条拼法指向同一个文件");

  const viaReal = spawnSync(process.execPath, [probe], { encoding: "utf8" });
  assert.equal(viaReal.stdout, "ENTRY", `真实路径 ⇒ ENTRY（stderr: ${viaReal.stderr}）`);
  const viaLink = spawnSync(process.execPath, [linkedProbe], { encoding: "utf8" });
  assert.equal(viaLink.stdout, "ENTRY",
    "⛔ 符号链接拼法必须同样判为被运行——旧写法 `path.resolve(argv[1]) === fileURLToPath(import.meta.url)` " +
      "在这里返回 false，构建入口随后静默 exit 0 且不产出任何产物");
  // 负控制：同一模块被 import（不是入口）时不得判成「被运行」。
  const imported = spawnSync(process.execPath, ["-e", `import(${JSON.stringify(pathToFileURL(probe).href)})`], { encoding: "utf8" });
  assert.equal(imported.stdout, "IMPORT", `import ⇒ IMPORT（stderr: ${imported.stderr}）`);
});

// ── ④ 三个构建入口共用同一个判定（⛔ 不是各写一份）────────────────────────────────────────────

test("④ 三个构建入口都调 isInvokedAsScript，且都不再残留 URL 相等写法", () => {
  const entries = [
    path.join(pkgRoot, "scripts", "build-dist.mjs"),
    path.join(pkgRoot, "scripts", "build-plugin-dist.mjs"),
    path.resolve(pkgRoot, "..", "quay-native", "scripts", "build-dist.mjs"),
  ];
  for (const file of entries) {
    const text = fs.readFileSync(file, "utf8");
    const calls = (text.match(/isInvokedAsScript\(process\.argv\[1\], import\.meta\.url\)/g) ?? []).length;
    assert.equal(calls, 1, `${file} 必须恰好调用一次共享判定（实际 ${calls}）`);
    assert.equal(
      /path\.resolve\(process\.argv\[1\]\)\s*===\s*fileURLToPath\(import\.meta\.url\)/.test(text),
      false,
      `${file} 仍残留 URL 相等写法——符号链接拓扑下它会静默跳过 main 块`,
    );
  }
});
