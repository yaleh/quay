// @test-group serial
// driver-reading-script-stale.test.mjs — gap-meta-scriptstale
//
// 缺陷（2026-12-27 生产，meta-driver 机械采集）：常驻 driver 只在**启动那一刻**把代码读进内存；脚本
// 之后落地对在跑的那个进程无效。`drivers` 读数当时只有 `running` / `staleSecs`（载体新鲜度），于是
// 「活着并且在跑新代码」与「活着但在跑启动那一刻的旧代码」**结构同形**（硬规则 3b/4b）。代价：meta
// 连续 6 轮的轮产出（divergence / 提案 / 决策）被那个进程里的旧看门狗杀掉丢弃，每一轮读数却都健康。
//
// 本文件钉住新增读数 `scriptStale`（`driver-carrier-readings.ts` 的 `driverScriptStaleness`，经
// `collectDriverReadings` 进入 meta 读的 `drivers` 面）。两臂都从**真实读出面**（`collectDriverReadings`
// + 真实 `fs` / `/proc` / 真实子进程）取数，⛔ 不注入 mtime、⛔ 不 mock 判定：
//   臂 1 = 进程起点**早于**脚本改动 ⇒ `scriptStale:true` 且给出脚本路径与进程起点；
//   臂 2 = 脚本未变（mtime 早于进程起点）⇒ `scriptStale:false`。
// 取假（DoD ②「改坏实现必红」）：臂 1/臂 2 是同一段实现的两个方向——恒 true 挂臂 2、恒 false 挂臂 1、
// 恒 not-evaluated 两臂全挂；臂 3 再把 pid 载体换成一个**晚于**改动启动的进程，同一夹具、同一盘上文件
// 下读数必须翻回 fresh（⇒ 判定真的是「这个进程的启动时刻」，⛔ 不是常量/恒真）。
// 臂 4 钉 3b：判不出（死 pid / 盘上无源）⇒ `scriptStale:null` + 具名成因，⛔ 不与 `fresh` 同形。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn, spawnSync } from "node:child_process";

import { DRIVER_KINDS, statePaths } from "../scripts/driver-runtime.ts";
import { collectDriverReadings } from "../scripts/meta-mechanism-eco-readings.ts";

// meta = 本任务的生产现场。选它而不是任取一个：读数必须覆盖 **meta 自己**，否则「meta 的轮产出被旧代码
// 杀掉」这件事仍然不在 meta 的读数里。
const KIND = "meta";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 夹具：一个只含【该 kind 的 driver 入口】的内核目录（`QUAY_PLUGIN_ROOT` 指向它 ⇒ `sourceWatch` 报
 *  `watched`，判定基准是这颗假源码树的 mtime，⛔ 不是本仓库的真实源码）＋ 一个装着 pid 载体的 `.quay`。 */
function makeFixture(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `script-stale-${tag}-`));
  const pluginRoot = path.join(root, "kernel", "plugin");
  const scripts = path.join(pluginRoot, "scripts");
  fs.mkdirSync(scripts, { recursive: true });
  const scriptFile = path.join(scripts, DRIVER_KINDS[KIND].driver);
  fs.writeFileSync(scriptFile, "// fake meta-driver entry — no imports ⇒ watch closure = seed\n", "utf8");
  // 起点设在很久以前：spawn 出来的进程一定晚于它 ⇒ 默认（未改动的）形态是 fresh。
  const past = new Date("2020-01-01T00:00:00Z");
  fs.utimesSync(scriptFile, past, past);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  return { root, pluginRoot, scriptFile };
}

/** 一个真子进程（启动时刻由 `/proc` 测得，⛔ 不由本进程自报）。 */
function spawnIdler() {
  return spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
}

function writePid(root, pid) {
  fs.writeFileSync(statePaths(root, KIND).driverPidFile, `${pid}\n`, "utf8");
}

/** 在 QUAY_PLUGIN_ROOT 指向夹具内核的前提下，从**真实读出面**取该 kind 的 `drivers` 行。 */
function readRow(fixture, originalPluginRoot) {
  process.env.QUAY_PLUGIN_ROOT = fixture.pluginRoot;
  try {
    const rows = collectDriverReadings(fixture.root);
    const row = rows.find((r) => r.kind === KIND);
    assert.ok(row, `前提：${KIND} 必须在 drivers 读数里（实得 ${rows.map((r) => r.kind).join(",")}）`);
    return row;
  } finally {
    if (originalPluginRoot === undefined) delete process.env.QUAY_PLUGIN_ROOT;
    else process.env.QUAY_PLUGIN_ROOT = originalPluginRoot;
  }
}

function deadPid() {
  return spawnSync("true", { encoding: "utf8" }).pid;
}

// ── 臂 1 + 臂 2：两个方向（起点早于脚本改动 ⇒ 陈旧；脚本未变 ⇒ 不陈旧）────────────────────────────
test("script-stale 臂1/臂2：driver 起点早于脚本改动 ⇒ scriptStale:true（指向脚本路径/进程起点）；脚本未变 ⇒ false", async (t) => {
  const savedPluginRoot = process.env.QUAY_PLUGIN_ROOT;
  const children = [];
  t.after(() => {
    for (const c of children) { try { c.kill("SIGKILL"); } catch { /* gone */ } }
    if (savedPluginRoot === undefined) delete process.env.QUAY_PLUGIN_ROOT;
    else process.env.QUAY_PLUGIN_ROOT = savedPluginRoot;
  });

  // ── 臂 2（先跑，作为臂 1 的对照）：脚本 mtime 停在 2020，进程在【之后】启动 ⇒ 不陈旧 ──────────────
  const fxFresh = makeFixture("fresh");
  const childFresh = spawnIdler();
  children.push(childFresh);
  writePid(fxFresh.root, childFresh.pid);
  const fresh = readRow(fxFresh, savedPluginRoot);
  assert.equal(fresh.scriptStale, false,
    `脚本未变（mtime 早于进程起点）⇒ 必须报非陈旧，实得 ${JSON.stringify(fresh)}`);
  assert.equal(typeof fresh.scriptStaleProcessStartedAt, "number", "非陈旧也要报出被判定的进程起点");
  assert.equal(fresh.scriptStaleScript, fxFresh.scriptFile, "判定依据的脚本路径必须可读（⛔ 只给一个布尔）");
  assert.equal(fresh.scriptStaleReason, null, "判出结论 ⇒ 不带 not-evaluated 成因");

  // ── 臂 1：同一形态，但脚本在进程启动**之后**落地 ⇒ 那个进程内存里不可能有这次改动 ────────────────
  const fxStale = makeFixture("stale");
  const childStale = spawnIdler();
  children.push(childStale);
  writePid(fxStale.root, childStale.pid);
  const spawnedAt = Date.now();
  // 150ms 是「写入 mtime 严格晚于子进程启动时刻」的余量（同既有 supervisor-stale 测试的作法）。
  await sleep(150);
  fs.writeFileSync(fxStale.scriptFile, "// changed AFTER the driver process started\n", "utf8");

  const stale = readRow(fxStale, savedPluginRoot);
  assert.equal(stale.scriptStale, true,
    `进程起点早于脚本改动 ⇒ 必须报陈旧加载，实得 ${JSON.stringify(stale)}`);
  assert.equal(stale.scriptStaleScript, fxStale.scriptFile,
    "「陈旧」必须指向具体脚本路径（硬规则 3：枚举，不布尔）");
  assert.equal(typeof stale.scriptStaleProcessStartedAt, "number", "必须报出进程起点");
  // 进程起点 = **那个子进程**的启动时刻（不是本测试进程的、也不是常量）：子进程在本行之前 spawn。
  assert.ok(stale.scriptStaleProcessStartedAt >= spawnedAt - 5000 && stale.scriptStaleProcessStartedAt <= Date.now(),
    `进程起点落在子进程 spawn 附近: started_at=${stale.scriptStaleProcessStartedAt} spawnedAt=${spawnedAt}`);
  assert.equal(stale.scriptStaleReason, null, "判出结论 ⇒ 不带 not-evaluated 成因");

  // 同一夹具、同一盘上文件：把 pid 载体换成【改动之后】启动的进程 ⇒ 读数必须翻回 fresh。
  // （这一步同时证明判定吃的是 pid 载体指向的那个进程的启动时刻，⛔ 不是「见过一次改动就恒 stale」。）
  const childLater = spawnIdler();
  children.push(childLater);
  writePid(fxStale.root, childLater.pid);
  const afterRestartPid = readRow(fxStale, savedPluginRoot);
  assert.equal(afterRestartPid.scriptStale, false,
    `改动之后启动的进程 ⇒ 非陈旧（⛔ 恒报陈旧不算通过），实得 ${JSON.stringify(afterRestartPid)}`);
});

// ── 臂 3：判不出 ≠ 不陈旧（硬规则 3b）────────────────────────────────────────────────────────────
test("script-stale 臂3：死 pid / 盘上无源 ⇒ scriptStale:null + 具名成因（⛔ 不与 fresh 同形）", (t) => {
  const savedPluginRoot = process.env.QUAY_PLUGIN_ROOT;
  t.after(() => {
    if (savedPluginRoot === undefined) delete process.env.QUAY_PLUGIN_ROOT;
    else process.env.QUAY_PLUGIN_ROOT = savedPluginRoot;
  });

  // ① 没有承载进程（pid 载体缺失）⇒ no-driver-process。
  const fxNoPid = makeFixture("nopid");
  t.after(() => fs.rmSync(fxNoPid.root, { recursive: true, force: true }));
  const noPid = readRow(fxNoPid, savedPluginRoot);
  assert.equal(noPid.scriptStale, null, "没有承载进程 ⇒ 判不出（⛔ 不填 false）");
  assert.equal(noPid.scriptStaleReason, "no-driver-process", "成因必须具名");

  // ② pid 载体指向一个已死进程 ⇒ 读不到启动时刻 ⇒ 判不出（⛔ 不把「读不到」当「很久以前启动」而恒报 stale）。
  const fxDead = makeFixture("dead");
  t.after(() => fs.rmSync(fxDead.root, { recursive: true, force: true }));
  writePid(fxDead.root, deadPid());
  const dead = readRow(fxDead, savedPluginRoot);
  assert.equal(dead.scriptStale, null, "死 pid ⇒ 判不出");
  assert.equal(dead.scriptStaleReason, "process-start-unreadable", "成因必须具名");

  // ③ 盘上没有可推进的源码（装好的产物）⇒ unwatched ⇒ 判不出。⛔ 与「源码没前进 ⇒ fresh」同形会把
  //    安装形态报成一条虚假的合格读数。
  const fxUnwatched = makeFixture("unwatched");
  t.after(() => fs.rmSync(fxUnwatched.root, { recursive: true, force: true }));
  fs.rmSync(fxUnwatched.scriptFile, { force: true });
  const child = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
  t.after(() => { try { child.kill("SIGKILL"); } catch { /* gone */ } });
  writePid(fxUnwatched.root, child.pid);
  const unwatched = readRow(fxUnwatched, savedPluginRoot);
  assert.equal(unwatched.scriptStale, null, "unwatched ⇒ 判不出（盘上没有源可比）");
  assert.equal(unwatched.scriptStaleReason, "no-watched-source", "成因必须具名");
});
