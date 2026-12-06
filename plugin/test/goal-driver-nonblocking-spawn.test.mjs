// @test-group serial
// goal-driver-nonblocking-spawn.test.mjs — gap-meta-goaldriverroutines 的 AC 判据。
//
// 缺陷：goal-ring 经 `spawnGapWorker` 用 **spawnSync** 等待 gap-filing LLM agent，一轮就能把共享 anchor
// 的整个事件循环按住 `spawn_cap × gap_worker_timeout_ms`（生产 900s/条）。按住期间：①本轮写不出轮记录
// （心跳 stale，meta-driver 实测 `drivers.goal.staleSecs=2895`）；②`runRoutineWithWatchdog` 的 setTimeout
// 看门狗**结构上无法 fire**；③同 anchor 的其它 kind 心跳一起停。
//
// 本判据（逐字对 AC）：用 `--gap-worker-cmd` 注入一个 **sleep 的假 gap-filer**，断言它运行期间
// goal-ring ①**不等待其退出**即完成本轮并写出新轮记录；②同进程的 setTimeout 正常触发。
//
// 能取假（DoD）——三个直接量，改回 spawnSync 时每一个都必红：
//   (a) 本轮墙钟 < 假 gap-filer 睡眠时长的一半（spawnSync 下 ≥ 睡眠时长）；
//   (b) 轮记录里 `gap_spawns[0].state === "launched"` 且该 pid **此刻仍活着**（`kill -0`；spawnSync 下
//       记录只会在它退出之后才写，pid 已死）；
//   (c) 同进程 setTimeout 在远小于睡眠时长的窗口内触发（spawnSync 会把回调压到它返回之后）。
//  ⛔ 不把「子进程写没写日志文件」当主判据：那不是「本轮等没等它」的证据（硬规则 4b）。
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-nonblocking-spawn.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { main } from "../scripts/goal-driver.ts";
import { GOAL_ROUND_REL, repoRoot, writeStandingGoalFile } from "./helpers/goal-driver-harness.mjs";

/** 假 gap-filer 的睡眠时长（秒）。远大于本判据允许的本轮时长，使「等没等」在墙钟上不可混淆。 */
const FAKE_SLEEP_SECS = 30;
/** 本轮墙钟上界 = 睡眠时长的一半：留足机器慢下来的余量，同时与「等它退出」（≥ 30s）不可能混淆。 */
const ROUND_MAX_MS = (FAKE_SLEEP_SECS * 1000) / 2;

/** 进程是否仍存活（`kill -0`；ESRCH ⇒ 不在了）。 */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test("AC: 注入 sleep 的假 gap-filer ⇒ goal-ring 不等它退出即完成本轮并写轮记录，同进程 setTimeout 正常触发", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "goal-nonblocking-spawn-"));
  let pid = null;
  try {
    for (const d of ["goals", "tasks", ".quay"]) fs.mkdirSync(path.join(tmp, d), { recursive: true });
    writeStandingGoalFile(tmp, { id: "GOAL-001", status: "active", kind: "goal" });
    // 判据恒假 + 零关联任务 ⇒ GapState = `gap`（可立案）⇒ 本轮**真的**会发起一条 gap spawn
    // （⛔ 没有这一步，判据就是回声：不 spawn 的轮当然很快）。
    writeStandingGoalFile(tmp, { id: "AC-001", status: "active", kind: "criterion", goal: "GOAL-001", criterion: "exit 1" });

    // 假 gap-filer：先打一行 marker（诊断面正控），再 `exec sleep`——exec ⇒ pid 就是那个 sleep，
    // 判据可以拿轮记录里的 pid 直接核对存活/清理（⛔ 不留孙进程）。
    const fake = path.join(tmp, "fake-gap-filer.sh");
    fs.writeFileSync(fake, `#!/bin/sh\necho "FAKE-GAP-FILER-RUNNING"\nexec sleep ${FAKE_SLEEP_SECS}\n`, { mode: 0o755 });

    const roundLog = path.join(tmp, GOAL_ROUND_REL);
    // 同进程的定时器：被 spawnSync 按住的事件循环里它**结构上** fire 不了。
    const timer = { firedAt: null };
    setTimeout(() => { timer.firedAt = Date.now(); }, 200);

    const t0 = Date.now();
    const code = await main([
      "node", "goal-driver.ts",
      "--root", tmp,
      "--script-root", repoRoot,
      "--once",
      "--round-log", roundLog,
      "--gap-worker-cmd", fake,
      "--resource-gate-cmd", "true",
      "--spawn-cap", "1",
      "--json",
    ]);
    const roundDoneAt = Date.now();

    assert.equal(code, 0, "一轮跑完（exit 0）");

    // ── 先断言**核心主张**（本轮没等它），再断言读数形状：改回 spawnSync 时第一条就红。──────
    // (a) 墙钟：远小于睡眠时长。
    assert.ok(roundDoneAt - t0 < ROUND_MAX_MS, `本轮 ${roundDoneAt - t0}ms 必须 < ${ROUND_MAX_MS}ms（假 gap-filer 要睡 ${FAKE_SLEEP_SECS}s）`);
    // (c) 同进程 setTimeout 在远小于睡眠时长的窗口内触发（事件循环没有被按住）。
    assert.notEqual(timer.firedAt, null, "同进程 setTimeout 已触发（事件循环未被阻塞）");
    assert.ok(timer.firedAt - t0 < ROUND_MAX_MS, `setTimeout 于 +${timer.firedAt - t0}ms 触发，必须 < ${ROUND_MAX_MS}ms`);

    // ── ① 轮记录已经写出（这就是心跳），而假 gap-filer 还在睡 ──────────────────────────────
    assert.ok(fs.existsSync(roundLog), "本轮写出了轮记录");
    const lines = fs.readFileSync(roundLog, "utf8").trim().split("\n").filter(Boolean);
    assert.equal(lines.length, 1, "恰好一条轮记录（--once）");
    const rec = JSON.parse(lines[0]);
    const ring = rec.facts.find((f) => f.name === "goal-ring");
    assert.ok(ring, "轮记录带 goal-ring fact");
    const spawned = ring.value.gap_spawns;
    assert.equal(spawned.length, 1, `本轮发起了恰好一条 gap spawn（实测 ${JSON.stringify(spawned)}）`);
    const o = spawned[0];
    assert.equal(o.ac, "AC-001", "spawn 的是那条缺口 AC");
    assert.equal(o.state, "launched", "发起读数：state 是枚举，launched 与 spawn-failed 不同形");
    pid = o.pid;
    assert.ok(pid > 0, "pid 落进轮记录（核对存活 / 清理的唯一抓手）");
    assert.ok(o.logPath && fs.existsSync(o.logPath), "诊断面在 logPath 指向的文件里");

    // (b) 直接量：轮记录写出的这一刻，假 gap-filer **仍活着**。
    //     spawnSync 实现下这条永远取假 —— 记录只能等它退出之后才写。
    assert.ok(alive(pid), "轮记录写出时 gap-filer 仍在运行 ⇒ 本轮没有等它退出");

    // (a) 墙钟：远小于睡眠时长。
    assert.ok(roundDoneAt - t0 < ROUND_MAX_MS, `本轮 ${roundDoneAt - t0}ms 必须 < ${ROUND_MAX_MS}ms（假 gap-filer 要睡 ${FAKE_SLEEP_SECS}s）`);

    // (c) 同进程 setTimeout 在远小于睡眠时长的窗口内触发（事件循环没有被按住）。
    assert.notEqual(timer.firedAt, null, "同进程 setTimeout 已触发（事件循环未被阻塞）");
    assert.ok(timer.firedAt - t0 < ROUND_MAX_MS, `setTimeout 于 +${timer.firedAt - t0}ms 触发，必须 < ${ROUND_MAX_MS}ms`);

    // 正控：假 gap-filer 真的被跑起来了（否则上面全部都快，但什么也没证明）。
    assert.ok(fs.readFileSync(o.logPath, "utf8").includes("FAKE-GAP-FILER-RUNNING"), "假 gap-filer 自己的输出在诊断文件里");
  } finally {
    if (pid !== null) {
      try { process.kill(pid, "SIGKILL"); } catch { /* already gone */ }
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
