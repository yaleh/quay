// anchor-refresh-routine-inflight.test.mjs — tasks/gap-meta-deciderefreshdefer.
//
// WHY（本文件存在的理由）：AC-184 的自刷新推迟判据（`decideRefreshDefer`）过去只读
// `.quay/worker-dispatch.json`。**例程轮**（quality / goal / meta 三个例程型 kind 的 `run()`）结构上
// 不留 dispatch 记录 ⇒ 一次刷新会 stop 掉全部六个 kind loop，把在飞例程轮记成 abandon
// （`drivers.goal.consecutiveFailedRounds=4`、`drivers.meta.lastRoundOutcome=stopped-mid-round`）。
// 同类的 worker-round 半边早已被这条推迟修好；例程轮这一群仍在它之外（硬规则 5b）。
//
// 本文件的判据（逐条取假）：
//   ① 纯函数：存在一条**在飞例程轮** ⇒ `state=deferred-routine`、`defer=true`，且读数**点名**
//      `<kind>:<routine>`；同一条输入换成 residue（pid 已死）⇒ **不**推迟但计数照发；载体
//      unreadable/malformed ⇒ 独立取值 `routine-not-evaluated`；missing ⇒ not-applicable（不是
//      「查过且确无」）；预算仍与 dispatch store **共用**同一个 `capMs` 窗口（⛔ 没有第二个字面量）。
//   ② 载体：mark → read（live）→ clear → read（空）；别人的 pid 声明不被自己清掉。
//   ③ 生产者：`runRoutineWithWatchdog`（三个 kind 共用的那一处）在例程 `run()` 期间留下声明、
//      **例程自己结算**时清除；被调用方放弃的例程**不**清（它可能还在跑 —— 那正是会被孤儿化的东西）。
//   ④ 集成：真 anchor reconcile —— 有在飞例程轮时**不**重启 anchor、日志点名该例程、`anchor.json` 的
//      `refreshDeferred` 单列 `routineFileState` / `routines` / `routineStale`；负臂（pid 已死）⇒ 照旧刷新。
//   ⑤ **声明自带界**（tasks/gap-meta-routineroundinflightrecord）：声明带 `watchdogDeadlineMs` ⇒ 推迟
//      按**它自己的界**（可以越过全局 cap，这正是 meta 复核那一半边）；未声明界 ⇒ 逐字回到 cap 口径
//      （今天的行为，判据因此能取假）。生产者一侧：`runRoutineWithWatchdog` 把**已解析的**看门狗界写进声明。
//   ⑥ **多条在飞项的聚合口径 = 最大值**（tasks/gap-meta-capfallback）：总体是「等到最晚结束的那一项」，
//      ⛔ 不是最小——取最小时，一条自带长界的 meta 轮会被**任何**界更早的兄弟项（没声明界 ⇒ 回落 cap 的
//      派发、界早已过期的例程）压回 cap，anchor 于是自刷新并在 during-criteria 把这一轮停掉。
//
// ⚠️ 走**子进程 harness 直接 import 本 worktree 的 driver-anchor.ts**（与 driver-anchor.test.mjs 同法）：
// `preferredAnchorKernel()` 优先主检出 ⇒ 经 `quay driver` 起的那条路结构上验不到本 worktree 对
// driver-anchor.ts 的改动。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { decideRefreshDefer, routineBoundUntilIso, runAnchor } from "../scripts/driver-anchor.ts";
import {
  clearRoutineRoundInflight,
  markRoutineRoundInflight,
  readRoutineInflightClassified,
  routineRoundInflightFile,
} from "../scripts/driver-shared.ts";
import { runResidentQualityGateLoop } from "../scripts/quality-gate-driver.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const ANCHOR_SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "driver-anchor.ts");

/** 一个结构上不存在的 pid（`pidAlive` ⇒ false ⇒ residue）。⛔ 不依赖 /proc 里恰好没有这个号。 */
const DEAD_PID = Number.MAX_SAFE_INTEGER;

// ── ① 纯函数 ──────────────────────────────────────────────────────────────────────────────────

/** dispatch store 形状的读数（status ok，n 条 residue）。 */
const storeReading = (n, deadline = 0) => ({
  status: "ok",
  fileState: "ok",
  file: "/fixture/.quay/worker-dispatch.json",
  entries: Array.from({ length: n }, (_, i) => ({
    taskId: `t${i}`,
    record: { timeoutDeadlineMs: deadline },
    state: "residue",
    schema: null,
  })),
  live: 0,
  residue: n,
});

/** 例程在飞载体形状的读数。`liveNames` 非空 = 有在飞例程。 */
const routineReading = (liveNames, { residue = 0, fileState = "ok" } = {}) => ({
  status: "ok",
  fileState,
  file: "/fixture/.quay/routine-round-inflight.json",
  entries: liveNames.map((key) => ({ key, record: null, state: "live" })),
  live: liveNames.length,
  residue,
  liveNames,
});

test("AC1① — 在飞例程轮 ⇒ deferred-routine（点名该例程），dispatch store 单轴语义逐字不变", () => {
  const now = 1_000_000;
  // 正臂：store 空（即旧判据「无在飞 ⇒ 立即刷新」的输入），但有一条在飞例程轮。
  const d = decideRefreshDefer({
    reading: storeReading(0),
    routine: routineReading(["quality:pool-quality-judge"]),
    capMs: 5_000,
    deferSinceMs: null,
    nowMs: now,
  });
  assert.equal(d.defer, true, "有在飞例程轮 ⇒ **本趟不刷新**（正是本任务的修法）");
  assert.equal(d.state, "deferred-routine", "结局是一个**独立取值**（⛔ 折成 deferred / no-inflight）");
  assert.equal(d.deferSinceMs, now, "推迟窗口起点 = 第一次观察到在飞的那一趟");
  assert.equal(d.remainingMs, 5_000, "预算来自 capMs（与 store 共用同一个窗口）");

  // 负臂：同一份输入，pid 已死（residue）⇒ ⛔ 不推迟（承载者就是这个进程，pid 已死 = 它不在了）。
  const residueOnly = decideRefreshDefer({
    reading: storeReading(0),
    routine: routineReading([], { residue: 3 }),
    capMs: 5_000,
    deferSinceMs: null,
    nowMs: now,
  });
  assert.equal(residueOnly.defer, false, "residue ⛔ 不推迟");
  assert.equal(residueOnly.state, "no-inflight", "两轴都评估过、确无在飞");

  // 负臂：载体 missing = 本工作区没有这个生产者（not-applicable）⇒ 仍然按 store 单轴判定，但
  // ⛔ 不得被读成「例程轴查过且确无」（那是 `routines: []` 的形状，见 ④ 的读数断言）。
  const missing = decideRefreshDefer({
    reading: storeReading(0),
    routine: { ...routineReading([]), status: "not-evaluated", fileState: "missing" },
    capMs: 5_000,
    deferSinceMs: null,
    nowMs: now,
  });
  assert.equal(missing.state, "no-inflight", "missing ≠ 读不懂：没有生产者不等于无法评估");
  assert.equal(missing.defer, false);

  // 读不懂 ⇒ 独立取值，且处置 = 继续刷新（与 store-not-evaluated 同口径）。
  for (const fileState of ["unreadable", "malformed"]) {
    const r = decideRefreshDefer({
      reading: storeReading(0),
      routine: { ...routineReading([]), status: "not-evaluated", fileState },
      capMs: 5_000,
      deferSinceMs: null,
      nowMs: now,
    });
    assert.equal(r.state, "routine-not-evaluated", `${fileState}: 读不懂必须是一个独立取值（硬规则 3b）`);
    assert.equal(r.defer, false, `${fileState}: 处置 = 继续刷新`);
  }

  // 共用预算窗口：窗口起点不重置 ⇒ 剩余随墙钟递减；到期放行（接管兜底）——与 store 轴同一条算术。
  assert.equal(
    decideRefreshDefer({
      reading: storeReading(0),
      routine: routineReading(["meta:meta-round"]),
      capMs: 5_000,
      deferSinceMs: now,
      nowMs: now + 1_200,
    }).remainingMs,
    3_800,
    "例程轴与 store 轴共用同一个 cap 窗口（⛔ 每趟回满）",
  );
  const released = decideRefreshDefer({
    reading: storeReading(0),
    routine: routineReading(["meta:meta-round"]),
    capMs: 5_000,
    deferSinceMs: now,
    nowMs: now + 5_000,
  });
  assert.equal(released.state, "released-budget", "预算到期 ⇒ 放行（接管兜底）");
  assert.equal(released.defer, false);
  // cap=0（或配置缺席）= 关闭推迟：⛔ 不报成 no-inflight（「没有在飞」是假话）。
  assert.equal(
    decideRefreshDefer({
      reading: storeReading(0),
      routine: routineReading(["goal:goal-round"]),
      capMs: 0,
      deferSinceMs: null,
      nowMs: now,
    }).state,
    "released-budget",
  );

  // 既有 dispatch-store 单轴用例逐字保持：不给 `routine` ⇒ 旧语义（既有用例的调用形状）。
  assert.equal(decideRefreshDefer({ reading: storeReading(0), capMs: 5_000, deferSinceMs: null, nowMs: now }).state, "no-inflight");
  assert.equal(decideRefreshDefer({ reading: storeReading(1), capMs: 5_000, deferSinceMs: null, nowMs: now }).state, "deferred");

  // store 读不懂 + 例程在飞 ⇒ 仍然推迟（在飞是一个**正**信号，⛔ 不因另一轴读不懂而放弃它）。
  const storeMissing = decideRefreshDefer({
    reading: { status: "not-evaluated", fileState: "missing", file: "/fixture/.quay/worker-dispatch.json", entries: [], live: 0, residue: 0 },
    routine: routineReading(["quality:arch-review"]),
    capMs: 5_000,
    deferSinceMs: null,
    nowMs: now,
  });
  assert.equal(storeMissing.state, "deferred-routine");
  assert.equal(storeMissing.defer, true);
});

// ── ② 载体读写 ────────────────────────────────────────────────────────────────────────────────

test("AC1② — 载体三态：mark→read(live)→clear→read(空)；missing/malformed 各自具名，别人的 pid 不被清", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "routine-inflight-carrier-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  // missing（从未写过）⇒ not-evaluated + fileState missing（⛔ 不是空表）。
  const absent = readRoutineInflightClassified(root);
  assert.equal(absent.status, "not-evaluated");
  assert.equal(absent.fileState, "missing");
  assert.deepEqual(absent.liveNames, []);

  // mark ⇒ read：pid 是本测试进程（活着）⇒ live，且点名 `<kind>:<routine>`。
  markRoutineRoundInflight(root, { kind: "quality", routine: "pool-quality-judge" });
  const live = readRoutineInflightClassified(root);
  assert.equal(live.status, "ok");
  assert.equal(live.fileState, "ok");
  assert.equal(live.live, 1);
  assert.equal(live.residue, 0);
  assert.deepEqual(live.liveNames, ["quality:pool-quality-judge"], "点名清单是判据的一部分（读数必须说出是哪条）");

  // 幂等：同 (kind, routine, pid) 再 mark 一次 ⇒ 仍然只有 1 条（⛔ 每次调用都追加）。
  markRoutineRoundInflight(root, { kind: "quality", routine: "pool-quality-judge" });
  assert.equal(readRoutineInflightClassified(root).entries.length, 1, "同一声明重复写入必须幂等");

  // 另一个进程的声明（不同 pid，已死）：⛔ 不被本进程的 clear 清掉。
  markRoutineRoundInflight(root, { kind: "goal", routine: "goal-round", pid: DEAD_PID, startedAtMs: 1 });
  const withStranger = readRoutineInflightClassified(root);
  assert.equal(withStranger.live, 1, "活的那条仍活着");
  assert.equal(withStranger.residue, 1, "别的进程（pid 已死）那条 = residue");

  // clear 只清自己那条。
  clearRoutineRoundInflight(root, { kind: "quality", routine: "pool-quality-judge" });
  const afterClear = readRoutineInflightClassified(root);
  assert.deepEqual(afterClear.liveNames, [], "自己的声明被清掉");
  assert.equal(afterClear.residue, 1, "别人的声明仍在（⛔ 不误清）");

  // malformed ⇒ not-evaluated + 具名成因（⛔ 折成空表）。
  fs.writeFileSync(routineRoundInflightFile(root), "{ not json", "utf8");
  const malformed = readRoutineInflightClassified(root);
  assert.equal(malformed.status, "not-evaluated");
  assert.equal(malformed.fileState, "malformed");
});

// ── ③ 生产者（三个例程型 kind 共用的那一处）────────────────────────────────────────────────────

test("AC1③ — 例程 `run()` 期间载体有声明；例程自己结算后被清除（循环体内实测）", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "routine-inflight-producer-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const roundLog = path.join(root, "quality-round.jsonl");
  const during = [];
  const code = await runResidentQualityGateLoop({
    root, intervalMs: 1, once: true, maxRounds: null, roundLogFile: roundLog,
    runId: "routine-inflight-producer", json: false, kind: "goal",
    routines: [{
      name: "fixture-routine",
      schedule: { kind: "interval", minutes: 0 },
      run: async () => {
        const r = readRoutineInflightClassified(root);
        during.push({ status: r.status, liveNames: r.liveNames });
        return [{ name: "fixture-routine", value: { ok: true }, state: "verified" }];
      },
    }],
    routineWatchdogMs: 60_000,
  });
  assert.equal(code, 0, "一轮跑完正常退出");
  assert.equal(during.length, 1);
  assert.equal(during[0].status, "ok", "例程体内就能读到载体（声明在 `run()` **之前**写下）");
  assert.deepEqual(during[0].liveNames, ["goal:fixture-routine"], "声明点名 kind 与 routine（生产路径实测）");
  assert.deepEqual(readRoutineInflightClassified(root).liveNames, [], "例程自己结算后 ⇒ 声明被清除");
});

test("AC1③负臂 — 被调用方放弃的例程**不**清声明（它可能还在跑，正是会被孤儿化的那个）", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "routine-inflight-abandoned-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const roundLog = path.join(root, "quality-round.jsonl");
  // 永不 settle 的例程 + 小看门狗 ⇒ 调用方放弃这一条例程（例程本身仍在飞）。
  const code = await runResidentQualityGateLoop({
    root, intervalMs: 1, once: true, maxRounds: null, roundLogFile: roundLog,
    runId: "routine-inflight-abandoned", json: false, kind: "meta",
    routines: [{
      name: "never-returns",
      schedule: { kind: "interval", minutes: 0 },
      run: () => new Promise(() => {}),
    }],
    routineWatchdogMs: 50,
    stopGraceMs: 0,
  });
  assert.equal(code, 0, "看门狗兜底后循环应退出 0");
  const after = readRoutineInflightClassified(root);
  assert.deepEqual(
    after.liveNames, ["meta:never-returns"],
    "被放弃的例程可能还在跑 ⇒ 声明必须继续在盘上（⛔ 在「调用方放弃」时清 —— 那会让自刷新又看不见它）",
  );
});

// ── ④ 集成：真 anchor reconcile ───────────────────────────────────────────────────────────────

/** 夹具根：`.quay/` + 只有 drivers.yml 的假 `plugin/scripts`（QUAY_PLUGIN_ROOT 指过去 ⇒ 自刷新的真实
 *  两条支路都不成立，判定只来自注入的 selfRefresh 缝）。 */
function makeFixtureRoot(tag, capMs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `anchor-routine-${tag}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "plugin", "scripts", "drivers.yml"),
    `version: 1\nanchor:\n  refresh_defer_max_ms: ${capMs}\n`,
    "utf8",
  );
  return root;
}

function writeHarness(root) {
  const file = path.join(root, "defer-harness.mjs");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";
import path from "node:path";
import { runAnchor } from ${JSON.stringify(ANCHOR_SCRIPT)};

const root = process.argv[2];
const stateFile = path.join(root, ".quay", "anchor.json");
const snapshot = () => {
  try { fs.copyFileSync(stateFile, path.join(root, ".quay", "refresh-state-at-spawn.json")); } catch {}
};
const code = await runAnchor({
  root,
  kinds: ["outer"],
  reconcileMs: 30,
  restartDelaySecs: 1,
  maxReconcilePasses: 20,
  logFile: path.join(root, ".quay", "anchor.log"),
  invokeKind: async () => 0,
  selfRefresh: {
    stale: () => true,
    spawnReplacement: () => {
      snapshot();
      fs.writeFileSync(path.join(root, ".quay", "replacement-called"), String(Date.now()), "utf8");
      return { pid: process.pid, error: null };
    },
  },
});
process.exit(code);
`,
    "utf8",
  );
  return file;
}

function runHarness(root, harnessFile) {
  return new Promise((resolve) => {
    const seen = new Map();
    const timer = setInterval(() => {
      try {
        const j = JSON.parse(fs.readFileSync(path.join(root, ".quay", "anchor.json"), "utf8"));
        const r = j.refreshDeferred;
        if (r && typeof r.state === "string" && !seen.has(r.state)) seen.set(r.state, r);
      } catch { /* 尚未写出 / 已删除 */ }
    }, 15);
    const child = spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", harnessFile, root], {
      stdio: ["ignore", "ignore", "pipe"],
      env: { ...process.env, QUAY_PLUGIN_ROOT: path.join(root, "plugin"), QUAY_ANCHOR_SHUTDOWN_GRACE_MS: "300" },
    });
    let stderr = "";
    child.stderr.on("data", (d) => { stderr += String(d); });
    child.once("exit", (code) => {
      clearInterval(timer);
      const logFile = path.join(root, ".quay", "anchor.log");
      const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, "utf8") : "";
      resolve({ code, stderr, log, seen });
    });
  });
}

const replacementCalled = (root) => fs.existsSync(path.join(root, ".quay", "replacement-called"));

test("AC1④ — 在飞例程轮 ⇒ 本趟不重启 anchor、日志点名该例程、anchor.json 单列 routine 读数", async (t) => {
  const root = makeFixtureRoot("deferred", 60_000);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 声明由**本测试进程**承载（活着）⇒ 分类为 live。⛔ 不依赖 /proc 里恰好有某个 worker。
  fs.writeFileSync(
    routineRoundInflightFile(root),
    JSON.stringify({
      schema: "routine-round-inflight/v1",
      entries: [{ kind: "quality", routine: "fixture-routine", pid: process.pid, startedAtMs: Date.now() }],
    }, null, 2),
    "utf8",
  );
  const r = await runHarness(root, writeHarness(root));
  assert.equal(r.code, 0, `anchor exits cleanly (stderr: ${r.stderr})`);
  assert.ok(!replacementCalled(root), "有在飞例程轮 ⇒ 本趟⛔ 不刷新（正是本任务的修法）");
  assert.doesNotMatch(r.log, /restarting anchor/, "推迟的趟⛔ 不得出现 `restarting anchor`");
  assert.match(
    r.log,
    /AC-184 self-refresh DEFERRED — 1 routine round\(s\) in flight \[quality:fixture-routine\]/,
    `日志必须**点名**该例程——实得: ${r.log.split("\n").filter((l) => /DEFERRED/.test(l)).join(" | ")}`,
  );
  const reading = r.seen.get("deferred-routine");
  assert.ok(reading, `anchor.json 必须发布 refreshDeferred=deferred-routine（实得 ${[...r.seen.keys()].join(",")}）`);
  assert.deepEqual(reading.routines, ["quality:fixture-routine"], "读数点名在飞的例程（⛔ 只给一个计数）");
  assert.equal(reading.routineFileState, "ok", "载体被评估过（⛔ 与 missing / not-evaluated 同形）");
  assert.equal(reading.routineStale, 0, "没有残留声明");
  assert.equal(reading.capMs, 60_000, "预算来自 drivers.yml（⛔ 代码里没有第二个字面量）");
  assert.ok(reading.remainingMs > 0, `推迟窗内剩余预算 > 0（实得 ${reading.remainingMs}）`);
});

test("AC1④负臂 — 声明是 residue（pid 已死）⇒ 照旧刷新，但计数照发（判据能取假）", async (t) => {
  const root = makeFixtureRoot("residue", 60_000);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(
    routineRoundInflightFile(root),
    JSON.stringify({
      schema: "routine-round-inflight/v1",
      entries: [{ kind: "quality", routine: "fixture-routine", pid: DEAD_PID, startedAtMs: 1 }],
    }, null, 2),
    "utf8",
  );
  // dispatch store 显式写成空表 ⇒ 两轴都**评估过**，读数的「无在飞」才不是靠缺文件推出来的。
  fs.writeFileSync(path.join(root, ".quay", "worker-dispatch.json"), "{}\n", "utf8");
  const r = await runHarness(root, writeHarness(root));
  assert.equal(r.code, 0, `anchor exits cleanly (stderr: ${r.stderr})`);
  assert.ok(replacementCalled(root), "pid 已死 = 承载者不在了 ⇒ 刷新照常发生（⛔ 把残留当成在飞）");
  assert.match(r.log, /restarting anchor \(AC-184 self-refresh/, "既有刷新路径逐字仍在");
  assert.doesNotMatch(r.log, /routine round\(s\) in flight/, "residue ⛔ 不得被报成在飞");
  const reading = r.seen.get("no-inflight");
  assert.ok(reading, `读数应为 no-inflight（实得 ${[...r.seen.keys()].join(",")}）`);
  assert.deepEqual(reading.routines, [], "评估过、确无在飞 ⇒ 空数组（⛔ null：null 是「没评估」）");
  assert.equal(reading.routineStale, 1, "残留计数照发（readers 能区分「没有」与「有残骸」）");
});

// ── ⑤ 声明**自带界**：推迟可以越过 cap（tasks/gap-meta-routineroundinflightrecord）──────────────────
//
// 缺陷（读数在任务体里）：例程声明第一版只有「我在飞」，**没有「我到几时为止」**⇒ 推迟判据的例程轴只能
// 按全局 `anchor.refresh_defer_max_ms`（10 分钟）放行；而一轮 meta 复核的调用方看门狗界是**由判据条数
// 派生**的（实测 `watchdogMs=7575000` ≈ 126 分钟）⇒ 推迟在 10 分钟到期，anchor 自刷新把仍在
// during-criteria 的轮停掉（轮记录 `value.stop.by=anchor-kind-stop:self-refresh`，
// `drivers.meta.consecutiveFailedRounds=4`）。修法 ⛔ 不是抬高那个字面量，而是**声明带上它已经解析出来的
// 界**（`watchdogDeadlineMs`，与 dispatch 记录的 `timeoutDeadlineMs` 同形），判定按**各在飞项自己的界**：
// 声明了 ⇒ 按它；没声明 ⇒ 按 cap（今天的行为）。
//
// 下面前两条判据互为负臂（同一份输入只改「有没有界」这一个量就翻面），第三条钉住**生产写入侧**。

test("routine-declared-bound-defers-past-cap", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "routine-inflight-declared-bound-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const now = 1_000_000;
  const capMs = 1_000;
  const boundMs = 3_600_000; // 远比 cap 长（真实的 meta 轮界是分钟~小时量级，见文件头读数）
  const deadline = now + boundMs;
  // 走**真载体**（mark → read），⛔ 不手工拼 reading：字段在这条路上丢过一次，判据就只测了纯函数。
  markRoutineRoundInflight(root, { kind: "meta", routine: "meta-review", startedAtMs: now, watchdogDeadlineMs: deadline });
  const reading = readRoutineInflightClassified(root);
  assert.equal(reading.status, "ok");
  assert.deepEqual(reading.liveNames, ["meta:meta-review"]);
  assert.equal(reading.entries[0].record.watchdogDeadlineMs, deadline, "声明自己的界必须穿过载体（mark → read）");

  // 正臂：cap 早已到期（now+5s > now+1s），但声明的界还在 ⇒ **仍然推迟**，剩余预算来自那个界。
  const pastCap = decideRefreshDefer({ reading: storeReading(0), routine: reading, capMs, deferSinceMs: now, nowMs: now + 5_000 });
  assert.equal(pastCap.defer, true, "声明自带界 ⇒ 越过 cap 仍在推迟（正是本任务的修法）");
  assert.equal(pastCap.state, "deferred-routine");
  assert.equal(pastCap.remainingMs, deadline - (now + 5_000), "剩余预算来自**声明的界**（⛔ 不是 cap）");
  assert.ok(pastCap.remainingMs > capMs, `越过 cap 的那一半必须真的可观测（剩余 ${pastCap.remainingMs} > cap ${capMs}）`);
  // 界到期 ⇒ 放行：越过 cap ⛔ 不等于无界推迟（同一个上界，只是这个上界是**它自己的**）。
  assert.equal(
    decideRefreshDefer({ reading: storeReading(0), routine: reading, capMs, deferSinceMs: now, nowMs: deadline }).state,
    "released-budget",
    "声明的界到期 ⇒ 放行（⛔ 无界推迟）",
  );

  // 负臂（只改一个量就翻面）：同一条声明去掉界 ⇒ 同一时刻立刻回到 cap 口径（⛔ 越过 cap 不推迟）。
  const unbounded = { ...reading, entries: reading.entries.map((e) => ({ ...e, record: { ...e.record, watchdogDeadlineMs: 0 } })) };
  const flipped = decideRefreshDefer({ reading: storeReading(0), routine: unbounded, capMs, deferSinceMs: now, nowMs: now + 5_000 });
  assert.equal(flipped.defer, false, "没有声明界 ⇒ 越过 cap 不推迟（撑长推迟的是那个界本身）");
  assert.equal(flipped.state, "released-budget");
});

test("no-declared-bound-releases-at-cap", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "routine-inflight-no-bound-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const now = 1_000_000;
  const capMs = 1_000;
  // 不传 watchdogDeadlineMs（该 kind 不派生界 / 例程显式不设限时生产就是这个形状）。
  markRoutineRoundInflight(root, { kind: "quality", routine: "architecture-review", startedAtMs: now });
  const reading = readRoutineInflightClassified(root);
  assert.equal(reading.entries[0].record.watchdogDeadlineMs, 0, "没给界 ⇒ 0（未声明），⛔ 不补一个看起来像界的值");

  // 窗口内 ⇒ 推迟，预算逐字来自 cap 的剩余（今天的行为）。
  const inside = decideRefreshDefer({ reading: storeReading(0), routine: reading, capMs, deferSinceMs: now, nowMs: now + 400 });
  assert.equal(inside.state, "deferred-routine");
  assert.equal(inside.remainingMs, capMs - 400, "没有声明界 ⇒ 预算逐字来自 cap");

  // cap 到期 ⇒ 放行（⛔ 因为「某处有一条声明」而继续等）。
  const atCap = decideRefreshDefer({ reading: storeReading(0), routine: reading, capMs, deferSinceMs: now, nowMs: now + capMs });
  assert.equal(atCap.state, "released-budget", "没有声明界 ⇒ cap 到期即放行（今天的行为逐字保留）");
  assert.equal(atCap.defer, false);
});

test("declared-routine-bound-outlasts-unbounded-sibling", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "routine-inflight-outlasts-sibling-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 读数照抄任务体（tasks/gap-meta-capfallback）：cap = drivers.yml 的 10 分钟；一轮 meta 复核**自己声明**的界
  // 由判据条数派生（实测 ≈126 分钟）⇒ 后者必须撑住推迟，⛔ 被任何界更早的兄弟项压回 cap。
  const now = 1_000_000;
  const capMs = 10 * 60_000;
  const roundBoundMs = 126 * 60_000;
  const roundDeadline = now + roundBoundMs;
  // 真载体（mark → read），⛔ 不手工拼 reading：判定必须看到盘上真正写着的那一条。
  markRoutineRoundInflight(root, { kind: "meta", routine: "meta-round", startedAtMs: now, watchdogDeadlineMs: roundDeadline });
  // 兄弟例程：界**早已过期**（余量为负）。⛔ 不得把整体压到 ≤0。
  markRoutineRoundInflight(root, { kind: "quality", routine: "expired-sibling", startedAtMs: now, watchdogDeadlineMs: now - 1_000 });
  const routine = readRoutineInflightClassified(root);
  assert.deepEqual([...routine.liveNames].sort(), ["meta:meta-round", "quality:expired-sibling"], "两条都 live（真载体分类）");
  // 派发轴：一条**不声明截止**（`timeoutDeadlineMs: 0`）的在飞派发 ⇒ 它自己的界只能回落到 cap。
  const store = storeReading(1);
  const pastCap = now + capMs + 15 * 60_000; // 越过 cap 足足 15 分钟

  const d = decideRefreshDefer({ reading: store, routine, capMs, deferSinceMs: now, nowMs: pastCap });
  assert.equal(d.defer, true, "声明自带界 ⇒ 越过 cap 仍在推迟（正是本任务的修法）");
  assert.equal(d.state, "deferred-routine");
  assert.equal(
    d.remainingMs,
    roundDeadline - pastCap,
    "剩余预算 = **最晚结束**那项的界（⛔ 被「无界的派发」或「已过期的兄弟」压回 cap 之内）",
  );
  assert.ok(d.remainingMs > capMs, `越过 cap 的那一半必须真的可观测（剩余 ${d.remainingMs} > cap ${capMs}）`);
  // 读数与判定同源：发布的 routineBoundUntil 必须是**最晚**那条的界（报最早那条会让读数说「推迟已结束」
  // 而判定仍在等更晚的那一条——正是文件头 ⑤ 要防的漂移）。
  assert.equal(
    routineBoundUntilIso(routine),
    new Date(roundDeadline).toISOString(),
    "routineBoundUntil 发布的是撑住推迟的那条界",
  );

  // 负臂（只改一个量就翻面）：把那条长界改成**未声明** ⇒ 同一时刻立刻放行（撑长推迟的是那个界本身）。
  const unbounded = {
    ...routine,
    entries: routine.entries.map((e) => (e.key === "meta:meta-round" ? { ...e, record: { ...e.record, watchdogDeadlineMs: 0 } } : e)),
  };
  const flipped = decideRefreshDefer({ reading: store, routine: unbounded, capMs, deferSinceMs: now, nowMs: pastCap });
  assert.equal(flipped.defer, false, "没有声明界 ⇒ 越过 cap 不推迟（判据能取假）");
  assert.equal(flipped.state, "released-budget");
});

test("routine-inflight-record-carries-resolved-watchdog-bound", async (t) => {
  const dirs = [];
  t.after(() => { for (const d of dirs) fs.rmSync(d, { recursive: true, force: true }); });
  /** 跑一轮只得一条例程的循环，交出例程体内读到的声明。 */
  const runOnce = async (tag, routineWatchdogMs) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), `routine-inflight-bound-producer-${tag}-`));
    dirs.push(root);
    const seen = [];
    const before = Date.now();
    const code = await runResidentQualityGateLoop({
      root, intervalMs: 1, once: true, maxRounds: null, roundLogFile: path.join(root, "quality-round.jsonl"),
      runId: `routine-inflight-bound-${tag}`, json: false, kind: "meta",
      routines: [{
        name: "fixture-routine",
        schedule: { kind: "interval", minutes: 0 },
        run: async () => {
          seen.push(readRoutineInflightClassified(root).entries[0]?.record ?? null);
          return [{ name: "fixture-routine", value: { ok: true }, state: "verified" }];
        },
      }],
      routineWatchdogMs,
    });
    assert.equal(code, 0, `${tag}: 一轮跑完正常退出`);
    assert.equal(seen.length, 1, `${tag}: 例程跑了一次`);
    return { record: seen[0], before, after: Date.now() };
  };

  // 正臂：生产路径必须把**已解析的**界写进声明（⛔ 永不带界 ⇒ 判定永远只能等到 cap）。
  const watchdogMs = 45 * 60_000;
  const bounded = await runOnce("bounded", watchdogMs);
  assert.ok(bounded.record, "例程体内必须读得到自己的声明");
  assert.ok(
    bounded.record.watchdogDeadlineMs >= bounded.before + watchdogMs && bounded.record.watchdogDeadlineMs <= bounded.after + watchdogMs,
    `声明的界 = 本轮起点 + 解析出的 watchdogMs（实得 ${bounded.record.watchdogDeadlineMs}，` +
      `期望 ${bounded.before + watchdogMs}..${bounded.after + watchdogMs}）`,
  );

  // 负臂：显式不设限（Infinity）⇒ 0 = 未声明 ⇒ 判定回落到 cap（⛔ 把 Infinity 写进 JSON：它会变成 null）。
  const unbounded = await runOnce("unbounded", Infinity);
  assert.equal(unbounded.record.watchdogDeadlineMs, 0, "显式不设限 ⇒ 未声明界（读侧回落到 cap）");
});
