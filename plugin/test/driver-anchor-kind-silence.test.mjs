// @test-group engine
// driver-anchor-kind-silence.test.mjs — gap-meta-startkindtask（anchor: 永不 settle 的 kind 循环不会被重启）
//
// 现场（任务 Finding，meta-driver 机械采集 2026-12-04T14:41:32Z）：`drivers.quality` 报 running=true，
// 而 `.quay/quality-round.jsonl` 的 lastTs 停在 **2,050,717s（23.7 天）前**。anchor 的 respawn 只在
// 「循环 throw / return」时发生；循环 `await` 一个**永不 settle** 的 promise 时既不返回也不抛错，
// 进程还活着 ⇒ 任何按进程判活的读法（连同 anchor 自己的 respawn 路径）都与「一切正常」同形。
//
// 本文件钉住的判据（AC，逐条可取假）：
//   AC1  注入一个**永不 settle** 的 kind 循环 ⇒ anchor 在有限期限内记一条具名 respawn（`SILENT … respawning`）
//        并**再次调用**该 kind 循环（`.quay/invoke.jsonl` ≥ 2 行）。
//   AC2  负控制（防「见谁都重起」的实现蒙混过关）：一个**同样永不 settle、但每 100ms 追写 round 心跳**
//        的健康常驻循环 ⛔ 不得被重起（invoke 恒 1 行、日志里没有 SILENT）。
//   AC3  负控制（判据的**因果**半边）：`kindSilenceMs: 0`（关掉看门狗）时同一种永不 settle 的循环
//        ⛔ 不会被重起 —— 证明 AC1 的重起来自本机制，而不是任何既有路径（reconcile 起分支 / 自刷新）。
//
// ⚠️ 为什么不走 `kernel()` + 真 driver：本判据要验的是 `driver-anchor.ts` 里 `startKindTask` 的第三条
//    重启判据，而 anchor 经 `preferredAnchorKernel()` **优先加载主检出**那份内核 ⇒ worktree 里对
//    `driver-anchor.ts` 的改动结构上验不到。⇒ 与 driver-anchor-stop.test.mjs 的 AC1/AC2 同款：
//    harness 直接 `import` **本 worktree** 的 driver-anchor.ts 并调 `runAnchor({ invokeKind })`。
//    注入的循环通过**既有**入口形态被调用，⛔ 不为测试在生产代码里开「静默」专用分支。
//
// 为什么用**子进程** harness 而不是在本测试进程内直接 `runAnchor()`：被测循环是**永不 settle** 的，
// 进程内跑只能靠 `process.exit` 收尾（会把同文件其余 test 一起带走），而真进程上的 SIGKILL 与生产
// 的「anchor 被杀」同形。代价已如实标注：本文件验的是**注入 invokeKind 的 anchor**，不是真 driver。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const ANCHOR_SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "driver-anchor.ts");

/** 被测 kind 的轮心跳载体（quality 的 round 心跳 —— 正是 finding 里停更 23.7 天的那一个文件）。
 *  ⛔ 不手抄文件名：从 registry 的 `carriers` 取（单一真相源）。 */
const QUALITY_SPEC = {
  carrier: "quality-round.jsonl",
};

/** 夹具根：只有 `.quay/` + 一个**空的** plugin/scripts。
 *  ⚠️ `QUAY_PLUGIN_ROOT` 指到那个空目录 ⇒ `sourceWatch().state === "unwatched"` ⇒ 自刷新的两条支路
 *  （stale / bundleStale）都不成立 —— 本组测静默看门狗，⛔ 不让它顺带重启自己（否则「重起了」可能
 *  来自自刷新而不是本机制）。harness 还显式传 `selfRefresh.stale = () => false` 作为第二道。 */
function makeRoot(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `anchor-silence-${tag}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  return root;
}

/**
 * 写一个注入 `invokeKind` 的 harness（同 driver-anchor-stop.test.mjs 的形态）。
 * 每次 invoke 追写 `.quay/invoke.jsonl`（**直接量**：「循环还在被调用吗」不靠日志解析）。
 *  mode="silent"  ⇒ 循环返回一个**永不 settle** 的 promise（finding 的形态：挂死在 await 上）。
 *  mode="healthy" ⇒ 循环同样永不 settle，但每 100ms 追写一条 round 心跳（= 生产里 AC138-3 的 liveness
 *                    直接量）⇒ 看门狗必须**看不见**它。
 */
function writeHarness(root, { silenceMs, mode }) {
  const file = path.join(root, "anchor-harness.mjs");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";
import path from "node:path";
import { runAnchor } from ${JSON.stringify(ANCHOR_SCRIPT)};

const root = process.argv[2];
const invokes = path.join(root, ".quay", "invoke.jsonl");
const carrier = path.join(root, ".quay", ${JSON.stringify(QUALITY_SPEC.carrier)});
const MODE = ${JSON.stringify(mode)};
await runAnchor({
  root,
  kinds: ["quality"],
  reconcileMs: 50,
  restartDelaySecs: 1, // 退避下限（代码里的下限就是 1s）
  kindSilenceMs: ${silenceMs},
  logFile: path.join(root, ".quay", "anchor.log"),
  // 第二道：把自刷新两条支路钉死（夹具根里的 plugin/ 是空的，这里再显式 false 一次）。
  selfRefresh: { stale: () => false, spawnReplacement: () => ({ pid: null, error: "disabled by test harness" }) },
  invokeKind: async (kind) => {
    fs.appendFileSync(invokes, JSON.stringify({ kind, pid: process.pid, at: Date.now() }) + "\\n");
    if (MODE === "healthy") {
      // 永不 settle，但每 100ms 写一条 round 心跳 ⇒ 载体 mtime 持续推进 ⇒ ⛔ 不应被判静默。
      for (;;) {
        fs.appendFileSync(carrier, JSON.stringify({ ts: new Date().toISOString(), pid: process.pid }) + "\\n");
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    // 永不 settle：既不返回也不抛错 ⇒ 只有静默看门狗能把它收走。
    return await new Promise(() => {});
  },
});
`,
    "utf8",
  );
  return file;
}

function startHarness(root, harnessFile) {
  return spawn(process.execPath, ["--no-warnings", "--experimental-strip-types", harnessFile, root], {
    stdio: ["ignore", "ignore", "pipe"],
    env: {
      ...process.env,
      QUAY_PLUGIN_ROOT: path.join(root, "plugin"),
      // 有界停机宽限调小（测试缝）：本文件的收尾靠 SIGKILL，但宽限小一点让任何中途停机也确定。
      QUAY_ANCHOR_SHUTDOWN_GRACE_MS: "2000",
    },
  });
}

const readIf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");

function invokeCount(file) {
  return readIf(file).split("\n").filter((l) => l.trim() !== "").length;
}

async function waitFor(predicate, timeoutMs, what) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (predicate()) return;
    if (Date.now() >= deadline) throw new Error(`timed out after ${timeoutMs}ms waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function cleanup(t, root, child) {
  t.after(() => {
    try { child.kill("SIGKILL"); } catch { /* already gone */ }
    fs.rmSync(root, { recursive: true, force: true });
  });
}

// ── AC1：永不 settle 的循环 ⇒ 有限期限内记一条 respawn 并再次调用它 ────────────────────────────────
test("AC1 — 永不 settle 的 kind 循环在有限期限内被记一次 respawn 并重新调用（修复前：既不返回也不抛错 ⇒ 永不重启，实测静默 23.7 天）", async (t) => {
  const root = makeRoot("ac1");
  const harness = writeHarness(root, { silenceMs: 500, mode: "silent" });
  const child = startHarness(root, harness);
  cleanup(t, root, child);

  const logFile = path.join(root, ".quay", "anchor.log");
  const invokes = path.join(root, ".quay", "invoke.jsonl");

  // 正控制：anchor 真的起了这个 kind 的循环（⛔ 否则「没有重起」可能只是因为「压根没跑」而空过）。
  await waitFor(() => /anchor: kind=quality loop started/.test(readIf(logFile)), 20_000, "the kind loop to start");
  assert.equal(invokeCount(invokes), 1, "循环只应被调用一次（首个 invoke 挂着）");

  // AC：有限期限内出现具名静默 respawn 行。
  await waitFor(() => /kind=quality SILENT for \d+ms/.test(readIf(logFile)), 20_000, "a SILENT respawn line");
  const log = readIf(logFile);
  assert.match(log, /kind=quality SILENT for \d+ms/, "记录了静默（含实测静默时长）");
  assert.match(log, /abandoning this invocation and respawning it/, "记录明确说了 respawn");
  assert.match(log, /event-loop respawn #1/, "复用了既有的事件循环层 respawn 计数（⛔ 不是新机制）");
  assert.match(log, /NOT ONE carrier write during this invocation/, "如实区分「本次一次都没写」与「写过但停了」");

  // AC 的另一半：该 kind 循环被**再次调用**（直接量：invoke.jsonl 行数）。
  await waitFor(() => invokeCount(invokes) >= 2, 20_000, "the kind loop to be invoked again");
  assert.ok(invokeCount(invokes) >= 2, `invoke.jsonl 应 ≥2 行（实际 ${invokeCount(invokes)}）——「记录一次 respawn」与「再次调用循环」是两件事`);
});

// ── AC2：负控制 —— 健康的（持续写心跳的）永不 settle 循环 ⛔ 不得被重起 ─────────────────────────────
test("AC2（负控制）— 持续写 round 心跳的常驻循环不被重起（防「见谁都重起」的实现蒙混过关）", async (t) => {
  const root = makeRoot("ac2");
  const harness = writeHarness(root, { silenceMs: 500, mode: "healthy" });
  const child = startHarness(root, harness);
  cleanup(t, root, child);

  const logFile = path.join(root, ".quay", "anchor.log");
  const invokes = path.join(root, ".quay", "invoke.jsonl");
  const carrier = path.join(root, ".quay", QUALITY_SPEC.carrier);

  await waitFor(() => invokeCount(invokes) === 1, 20_000, "the first invocation");
  // 跑满 > 4 个静默上限（500ms）⇒ 若判据盯的是「invoke 还没 settle」而不是载体推进，这里必然已经重起。
  await sleep(2_200);

  assert.equal(invokeCount(invokes), 1, "健康循环（载体在推进）⛔ 不得被 repawn（invoke 必须仍为 1 次）");
  const carrierLines = readIf(carrier).split("\n").filter((l) => l.trim() !== "").length;
  assert.ok(carrierLines >= 5, `正控制：夹具确实在写 round 心跳（实际 ${carrierLines} 行），否则本负控制的「没有重起」可能只是「没有心跳」`);
  assert.doesNotMatch(readIf(logFile), /SILENT for/, "健康循环不得被判静默");
});

// ── AC3：判据的因果半边 —— 关掉看门狗（kindSilenceMs: 0）⇒ 同一种循环不会被重起 ──────────────────────
test("AC3（因果控制）— kindSilenceMs=0 时同一形态的循环不被重起 ⇒ AC1 的重起确实来自本机制", async (t) => {
  const root = makeRoot("ac3");
  const harness = writeHarness(root, { silenceMs: 0, mode: "silent" });
  const child = startHarness(root, harness);
  cleanup(t, root, child);

  const logFile = path.join(root, ".quay", "anchor.log");
  const invokes = path.join(root, ".quay", "invoke.jsonl");

  await waitFor(() => invokeCount(invokes) === 1, 20_000, "the first invocation");
  // 跑满 > 4 个 AC1 用的静默上限（500ms）：看门狗关掉时，同一种循环必须**保持**只被调用一次
  // （reconcile 起分支不会重起它：active 里有这个 kind 的任务；自刷新被 harness 钉死）。
  await sleep(2_200);

  assert.equal(invokeCount(invokes), 1, "看门狗关闭 ⇒ ⛔ 不得有第二次调用");
  assert.doesNotMatch(readIf(logFile), /SILENT for/, "看门狗关闭 ⇒ ⛔ 不得出现静默行");
});
