// driver-watch-scope.test.mjs — 自刷新 watch 的作用域 = 该 kind 的【被载入模块图】，不是一张手写清单。
//
// 缺陷（gap-meta-watchedmax，2026-12-11）：`watchedSourceFiles()` 只含 kind 入口 +
// `SHARED_SOURCE_FILES` 六个手写名字；`promotion-driver.ts` import 的
// `needs-human-parking-recheck.ts` 两条都不在 ⇒ 20:29Z 的修复没有推进 watch
// （`sourceChangedSince('promotion', hostStartedAt)` = false），18:51Z 起的 anchor 继续跑修复前的
// 模块图，per-round 载体还报 pre-fix 的 `no-registered-judge` 判词。
//
// 判据四臂（硬规则 3b：每一格都必须与「合格」可区分，否则测试只是在回声）：
//   (a) 基线     —— 全部旧 mtime ⇒ fresh。少了这一臂，一个恒 `true` 的实现也能「通过」；
//   (b) AC 臂    —— 入口 import 的【非手写清单】模块推进 mtime ⇒ stale（修复前这里是 fresh ⇒ 红）；
//   (c) 传递臂   —— 只被 (b) 模块 import 的更深一层模块推进 ⇒ stale（闭包，不是一层）；
//   (d) 边界臂   —— 目录里【没被任何模块 import】的同级文件推进 ⇒ 仍 fresh
//                    （作用域是模块图，⛔ 不是整个目录）。
//
// ⚠️ 为什么断言的是 `sourceChangedSince` / `sourceWatch` 而不是 `watchedSourceFiles`：真正的
//    self-refresh 判定住在 supervisor 的 sourceCheck 与 anchor 的 reconcile 里（driver-runtime.ts
//    `:4410`、driver-anchor.ts `:1077`），两者都经由这两个函数。只测一个名字清单会把「清单变了」
//    当成「watch 生效了」。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  sourceChangedSince,
  sourceFilesMaxMtimeMs,
  sourceWatch,
  watchedSourceFiles,
} from "../scripts/driver-runtime.ts";

const KIND = "promotion";
const ENTRY = "promotion-driver.ts";
// 名字刻意逐字对应缺陷里那个 import：它【不在】任何手写清单里（入口 / SHARED_SOURCE_FILES）。
const IMPORTED_ONLY = "needs-human-parking-recheck.ts";
const DEEP_LEAF = "watch-closure-deep-leaf.ts";
const UNIMPORTED = "unimported-sibling.ts";

const OLD = new Date(Date.now() - 600_000);

/**
 * 一个「本内核就住在源树里」的夹具（`QUAY_PLUGIN_ROOT=<root>/plugin` ⇒ `resolveKernelScriptsDir()`
 * 直接看到 `scripts/*.ts` ⇒ `sourceWatch().state === "watched"`，不经过 mirror 分支）。
 *
 * 模块图：
 *   promotion-driver.ts ──import──▶ needs-human-parking-recheck.ts ──import──▶ watch-closure-deep-leaf.ts
 *   unimported-sibling.ts（目录里有，但谁都不 import）
 *   其余 SHARED_SOURCE_FILES 种子写成无 import 的叶子。
 */
function makeFixture(t, tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `watch-scope-${tag}-`));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const pluginRoot = path.join(root, "plugin");
  const scripts = path.join(pluginRoot, "scripts");
  fs.mkdirSync(scripts, { recursive: true });

  // 手写清单里的种子全部先落成叶子（内容无 import），再把入口与它的闭包写成真模块图。
  for (const rel of watchedSourceFiles(KIND)) {
    fs.mkdirSync(path.dirname(path.join(scripts, rel)), { recursive: true });
    fs.writeFileSync(path.join(scripts, rel), "// seed\n", "utf8");
  }
  fs.writeFileSync(path.join(scripts, ENTRY), `import "./${IMPORTED_ONLY}";\n`, "utf8");
  fs.writeFileSync(
    path.join(scripts, IMPORTED_ONLY),
    `import "./${DEEP_LEAF}";\nexport const parking = 1;\n`,
    "utf8",
  );
  fs.writeFileSync(path.join(scripts, DEEP_LEAF), "export const leaf = 2;\n", "utf8");
  fs.writeFileSync(path.join(scripts, UNIMPORTED), "export const unused = 3;\n", "utf8");

  for (const name of fs.readdirSync(scripts)) fs.utimesSync(path.join(scripts, name), OLD, OLD);

  const saved = process.env.QUAY_PLUGIN_ROOT;
  process.env.QUAY_PLUGIN_ROOT = pluginRoot;
  t.after(() => {
    if (saved === undefined) delete process.env.QUAY_PLUGIN_ROOT;
    else process.env.QUAY_PLUGIN_ROOT = saved;
  });
  return { root, scripts };
}

/** 把 `name` 的 mtime 推到 `when`，跑 `fn`，再推回 OLD —— 各臂之间互不污染。 */
function withTouched(scripts, name, fn) {
  const file = path.join(scripts, name);
  const when = new Date(Date.now() + 30_000);
  fs.utimesSync(file, when, when);
  try {
    return fn();
  } finally {
    fs.utimesSync(file, OLD, OLD);
  }
}

test("watch scope 取假: 目录里未被 import 的文件推进 mtime ⇒ 仍是 fresh", (t) => {
  const { root, scripts } = makeFixture(t, "boundary");
  assert.equal(sourceWatch(root, KIND).state, "watched", "夹具是 watched 态（不是 mirror/unwatched 的静默 0）");
  const baseline = Date.now();

  // (a) 基线：全部旧 mtime ⇒ fresh。
  assert.equal(sourceChangedSince(root, KIND, baseline), false, "基线臂：没有源码推进 ⇒ fresh（恒 true 的实现过不了这一臂）");

  // (d) 边界臂：目录里的同级文件，但没有任何模块 import 它。
  assert.ok(!watchedSourceFiles(KIND).includes(UNIMPORTED), "边界臂的文件不在手写清单里");
  assert.equal(
    withTouched(scripts, UNIMPORTED, () => sourceChangedSince(root, KIND, baseline)),
    false,
    "作用域是该 kind 的模块图，⛔ 不是整个目录",
  );
});

test("watch scope AC: 入口 import 的非手写清单模块推进 mtime ⇒ stale", (t) => {
  const { root, scripts } = makeFixture(t, "imported");
  const baseline = Date.now();

  // 这一条是缺陷的逐字复现：它不在任何手写清单里（入口 + 六个 SHARED 名字都不是它）。
  assert.ok(!watchedSourceFiles(KIND).includes(IMPORTED_ONLY), "该模块不在手写清单（入口 + SHARED_SOURCE_FILES）里");

  assert.equal(
    withTouched(scripts, IMPORTED_ONLY, () => sourceChangedSince(root, KIND, baseline)),
    true,
    "入口 import 的模块推进到基线之后 ⇒ self-refresh watch 必须报 stale",
  );
});

test("watch scope 传递: 只被上一层 import 的深层模块推进 mtime ⇒ stale", (t) => {
  const { root, scripts } = makeFixture(t, "transitive");
  const baseline = Date.now();

  assert.ok(!watchedSourceFiles(KIND).includes(DEEP_LEAF), "深层模块不在手写清单里");
  const before = sourceFilesMaxMtimeMs(root, KIND);
  assert.ok(before <= baseline, "基线读数来自夹具旧 mtime（⛔ 不是未来时刻）");

  assert.equal(
    withTouched(scripts, DEEP_LEAF, () => sourceChangedSince(root, KIND, baseline)),
    true,
    "闭包必须是传递的：entry → imported → deep leaf 的最后一层推进也要 stale",
  );
});
