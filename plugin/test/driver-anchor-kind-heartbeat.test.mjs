// @test-group engine
// driver-anchor-kind-heartbeat.test.mjs — gap-meta-anchorhosts
//
// 现场（任务 Finding，meta-driver 机械采集 2026-12-04T04:34:16Z）：收敛形态下六个 kind **共用一个
// anchor 进程**，而 `aliveness()` 的 `running` 只等于「承载进程活着」⇒ 一个已声明托管、却不再推进的
// kind 循环在每一层读数上都与健康同形。实测：`drivers.quality.running=true` 而
// `.quay/quality-round.jsonl` 的最后一条记录停在 **2014284s ≈ 23 天前**。anchor 自己也不读任何心跳。
//
// 本文件钉住的判据（逐条可取假）：
//   AC1  anchor 已声明托管 quality、但它的轮心跳载体超过上限未推进 ⇒
//          · `aliveness().running === false`（⛔ 不是继续报 running:true），`driver_alive` 仍为 1
//            （= 承载进程活着；这两条合起来才说明是「循环停摆」而不是「进程死了」）；
//          · `heartbeat.state === "stalled"`，`quay driver status --json` 的 `running=0` +
//            `kind_heartbeat="stalled"`；
//          · 同一机制对其**触发重托管/重启**：anchor 的静默看门狗在有限期限内 respawn 该 kind 循环。
//   AC2  同期心跳**正常推进**的 kind ⛔ 不被误判为停滞：`running === true`、`heartbeat.state ===
//        "advancing"`，且循环**不被重起**（invoke 恒 1 次 —— 负控制：防「见谁都重起」的实现蒙混过关）。
//   AC3  心跳载体**缺失** / **不可读** ⇒ 独立的 `not-evaluated`（具名 reason），⛔ 不与「停滞」或
//        「健康」共用取值（硬规则 3b：读不懂输入不得与合格同形）。
//
// ⚠️ 为什么用**子进程** harness：AC1 要的循环是「永不 settle」的（生产里挂死在 await 上的形态），
//    进程内跑只能靠 process.exit 收尾，会把同文件其余 test 一起带走；真进程上的 SIGKILL 与生产的
//    「anchor 被杀」同形。本文件验的是**注入 invokeKind 的 anchor**（同 driver-anchor-kind-silence.
//    test.mjs 的 harness 形态），⛔ 不是真 driver —— 代价如实标注。
// ⚠️ `aliveness()` 的判定上限取自 `QUAY_ANCHOR_KIND_SILENCE_MS`（生产缺省 2h）；夹具把它压到 600ms。
//    这不是「测试专用的第二条判据」：`kindSilenceMs()` 是那个旋钮的**唯一**读法，看门狗与本读数共用它。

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
const RUNTIME_SCRIPT = path.join(REPO_ROOT, "plugin", "scripts", "driver-runtime.ts");

const { aliveness, kindHeartbeat, kindSilenceMs, roundHeartbeatProbe, statusForKind, KIND_SILENCE_MS_DEFAULT } =
  await import(RUNTIME_SCRIPT);

/** 被测 kind 的轮心跳载体（quality —— finding 里停更 23 天的那一个文件）。⛔ 不手抄 registry：
 *  下面所有断言都用 `roundHeartbeatProbe`/`kindHeartbeat` 读同一条 registry 条目。 */
const KIND = "quality";
const CARRIER = "quality-round.jsonl";
const LIMIT_MS = 600;

const readIf = (file) => (fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "");
const lineCount = (file) => readIf(file).split("\n").filter((l) => l.trim() !== "").length;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(predicate, timeoutMs, what) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (predicate()) return;
    if (Date.now() >= deadline) throw new Error(`timed out after ${timeoutMs}ms waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** 夹具根：只有 `.quay/` + 一个**空的** plugin/scripts（`QUAY_PLUGIN_ROOT` 指过去 ⇒ sourceWatch
 *  `unwatched` ⇒ 自刷新的两条支路都不成立；harness 再显式 `selfRefresh.stale = () => false`）。 */
function makeRoot(tag) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `anchor-hb-${tag}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "plugin", "scripts"), { recursive: true });
  return root;
}

/**
 * 写一个注入 `invokeKind` 的 harness（同 driver-anchor-kind-silence.test.mjs 的形态）。
 * 每次 invoke 追写 `.quay/invoke.jsonl` —— 「循环还在被调用吗」的**直接量**，⛔ 不靠日志解析。
 *   mode="silent"  ⇒ 永不 settle，且**一个字都不写**（载体保持夹具预置的陈旧 mtime / 不存在）。
 *   mode="healthy" ⇒ 永不 settle，但每 100ms 追写一条 round 心跳（AC138-3 的 liveness 直接量）。
 */
function writeHarness(root, { silenceMs, mode, judgeWriter = false }) {
  const file = path.join(root, "anchor-harness.mjs");
  fs.writeFileSync(
    file,
    `import fs from "node:fs";
import path from "node:path";
import { runAnchor } from ${JSON.stringify(ANCHOR_SCRIPT)};

const root = process.argv[2];
const invokes = path.join(root, ".quay", "invoke.jsonl");
const carrier = path.join(root, ".quay", ${JSON.stringify(CARRIER)});
const MODE = ${JSON.stringify(mode)};
const JUDGE = ${JSON.stringify(judgeWriter)};
await runAnchor({
  root,
  kinds: [${JSON.stringify(KIND)}],
  reconcileMs: 50,
  restartDelaySecs: 1, // 退避下限（代码里的下限就是 1s）
  kindSilenceMs: ${silenceMs},
  logFile: path.join(root, ".quay", "anchor.log"),
  selfRefresh: { stale: () => false, spawnReplacement: () => ({ pid: null, error: "disabled by test harness" }) },
  invokeKind: async (kind) => {
    fs.appendFileSync(invokes, JSON.stringify({ kind, pid: process.pid, at: Date.now() }) + "\\n");
    if (MODE === "healthy") {
      for (;;) {
        fs.appendFileSync(carrier, JSON.stringify({ ts: new Date().toISOString(), pid: process.pid }) + "\\n");
        await new Promise((r) => setTimeout(r, 100));
      }
    }
    if (JUDGE) {
      // **第二写者**（生产：pool-quality-judge）：只推进文件 mtime，⛔ 不写 round 心跳（没有 ts，
      // 只有 judgedAt）。判据若用 mtime，这会把它伪装成「循环健康」。
      setInterval(() => {
        fs.appendFileSync(carrier, JSON.stringify({ round: -1, judgedAt: new Date().toISOString(), state: "verified", verdicts: [] }) + "\\n");
      }, 100);
    }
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
      QUAY_ANCHOR_SHUTDOWN_GRACE_MS: "2000",
    },
  });
}

function cleanup(t, root, child) {
  t.after(() => {
    try { child.kill("SIGKILL"); } catch { /* already gone */ }
    fs.rmSync(root, { recursive: true, force: true });
  });
}

/** 本测试进程里 `aliveness()` 用的判定上限（`kindSilenceMs()` 的唯一旋钮）。 */
function withLimit(t, limitMs) {
  const prev = process.env.QUAY_ANCHOR_KIND_SILENCE_MS;
  process.env.QUAY_ANCHOR_KIND_SILENCE_MS = String(limitMs);
  t.after(() => {
    if (prev === undefined) delete process.env.QUAY_ANCHOR_KIND_SILENCE_MS;
    else process.env.QUAY_ANCHOR_KIND_SILENCE_MS = prev;
  });
}

/** `quay driver status --kind X --json` 的那一帧（同 CLI 的读法：取第一行 JSON）。 */
function statusJson(root, kind) {
  const lines = [];
  const code = statusForKind(root, kind, true, (s) => lines.push(s));
  assert.equal(code, 0, "statusForKind 应 exit 0");
  const frame = lines.find((l) => l.trim().startsWith("{"));
  assert.ok(frame, "statusForKind 应输出一行 JSON");
  return JSON.parse(frame);
}

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// AC1：已声明托管 + 心跳停摆 ⇒ 与「在跑」可区分的停滞态 + 触发重托管/重启
// ══════════════════════════════════════════════════════════════════════════════════════════════════
test("AC1 — anchor 托管 quality 但其 round 心跳超过上限未推进 ⇒ heartbeat=stalled、running=false（driver_alive 仍为 1），且同一机制 respawn 该循环", async (t) => {
  withLimit(t, LIMIT_MS);
  const root = makeRoot("ac1");
  const harness = writeHarness(root, { silenceMs: LIMIT_MS, mode: "silent", judgeWriter: true });
  // 夹具：一张**陈旧**的轮心跳载体（finding 的生产形状：文件在、末条记录很久以前）。
  const carrier = path.join(root, ".quay", CARRIER);
  const oldMs = Date.now() - 10 * 60_000;
  fs.writeFileSync(carrier, JSON.stringify({ ts: new Date(oldMs).toISOString(), round: 1 }) + "\n", "utf8");
  // ⚠️ 关键夹具：把 **mtime 设成现在**（模拟 pool-quality-judge 向同一个文件追加它自己的判词记录，
  // 那会推进 mtime 但**不写 round 心跳**）。⇒ 判据若用 mtime，本测试必须红；用末条 round 的 `ts` 才绿。
  fs.utimesSync(carrier, new Date(), new Date());
  const child = startHarness(root, harness);
  cleanup(t, root, child);

  const logFile = path.join(root, ".quay", "anchor.log");
  const invokes = path.join(root, ".quay", "invoke.jsonl");

  // 正控制：anchor 真的接管了这个 kind（否则下面「停滞」可能只是「压根没托管」）。
  await waitFor(() => /anchor: kind=quality loop started/.test(readIf(logFile)), 20_000, "the kind loop to start");
  await waitFor(() => {
    const st = JSON.parse(readIf(path.join(root, ".quay", "anchor.json")) || "{}");
    return Array.isArray(st.kinds) && st.kinds.includes(KIND);
  }, 20_000, "anchor.json to declare the kind");
  assert.equal(lineCount(invokes), 1, "夹具正控制：循环确实被调用过一次");

  // 观测窗：宿主已跑满 > 一个上限（⛔ 否则「起之前就陈旧」与「正在慢启动」不可区分，读数会落
  // not-evaluated:observation-window-too-short —— 那是**有意**的第三态，见 kindHeartbeat 的注释）。
  await waitFor(() => Date.now() - fs.statSync(path.join(root, ".quay", "anchor.pid")).mtimeMs >= LIMIT_MS * 2, 20_000, "the observation window to elapse");

  const a = aliveness(root, KIND);
  assert.equal(a.host, "anchor", "夹具正控制：该 kind 由 anchor 托管");
  assert.equal(a.driverAlive, true, "承载进程（anchor）活着 —— 这正是旧读数报「在跑」的原因");
  assert.equal(a.heartbeat.state, "stalled", "心跳超过上限未推进 ⇒ stalled");
  assert.equal(a.heartbeat.reason, null, "stalled 是一个判定，不是「未评估」");
  assert.ok(a.heartbeat.staleMs > LIMIT_MS, `staleMs 应 > 上限（实际 ${a.heartbeat.staleMs}）`);
  assert.equal(a.running, false, "⛔ 不得继续报 running:true（这正是任务 Finding 的核心）");
  assert.ok(a.deaths.includes("kind_heartbeat_stalled"), "deaths 必须具名报出停摆");
  // 判据是**末条 round 的 ts**，⛔ 不是 mtime —— 本夹具的 mtime 是新鲜的（第二写者形态），
  // 若实现退回 mtime，上面那条 stalled 断言必红。
  assert.ok(Date.now() - fs.statSync(carrier).mtimeMs < 5_000, "夹具：文件 mtime 新鲜（pool-quality-judge 第二写者形态）");
  // 发布面：anchor 每趟 reconcile 把它算出的同一读数写进 `.quay/anchor.json`（manager/外层的回读面）。
  const anchorState = JSON.parse(readIf(path.join(root, ".quay", "anchor.json")));
  assert.equal(anchorState.heartbeat?.[KIND]?.state, "stalled", "anchor.json 发布本 kind 的停滞读数");

  // `quay driver status --json` 的两个字段必须把「循环停摆」与「进程死了」分开。
  const j = statusJson(root, KIND);
  assert.equal(j.running, 0, "status: running=0（停摆的循环不是在跑）");
  assert.equal(j.driver_alive, 1, "status: driver_alive=1 —— 承载进程活着，和 running=0 合起来才说明是停摆");
  assert.equal(j.kind_heartbeat, "stalled", "status: 心跳三态单列");
  assert.equal(j.kind_heartbeat_carrier, CARRIER, "status: 提供读数的载体名");

  // AC1 的另一半：**触发重托管或重启** —— 同一机制（anchor 的静默看门狗）在有限期限内 respawn。
  await waitFor(() => /kind=quality SILENT for \d+ms/.test(readIf(logFile)), 20_000, "a SILENT respawn line");
  await waitFor(() => lineCount(invokes) >= 2, 20_000, "the kind loop to be invoked again");
  assert.ok(lineCount(invokes) >= 2, `invoke.jsonl 应 ≥2 行（实际 ${lineCount(invokes)}）—— 停摆必须触发重托管/重启`);
  // respawn 之后载体仍没人写 ⇒ 读数仍是 stalled（⛔ 不在「重起过」那一刻就假装恢复）。
  assert.equal(aliveness(root, KIND).heartbeat.state, "stalled", "重起但载体仍未推进 ⇒ 读数保持 stalled");
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// AC2：心跳正常推进的 kind ⛔ 不被误判为停滞（同时是「见谁都重起」的负控制）
// ══════════════════════════════════════════════════════════════════════════════════════════════════
test("AC2（负控制）— 同期心跳正常推进的 kind ⇒ advancing、running=true，且不被重起", async (t) => {
  withLimit(t, LIMIT_MS);
  const root = makeRoot("ac2");
  const harness = writeHarness(root, { silenceMs: LIMIT_MS, mode: "healthy" });
  const child = startHarness(root, harness);
  cleanup(t, root, child);

  const logFile = path.join(root, ".quay", "anchor.log");
  const invokes = path.join(root, ".quay", "invoke.jsonl");
  const carrier = path.join(root, ".quay", CARRIER);

  await waitFor(() => lineCount(invokes) === 1, 20_000, "the first invocation");
  // 跑满 > 3 个上限：若判据盯的是「invoke 还没 settle」而不是载体推进，这里必然已经重起。
  await sleep(LIMIT_MS * 3);

  const a = aliveness(root, KIND);
  assert.equal(a.host, "anchor");
  assert.equal(a.heartbeat.state, "advancing", "心跳在推进 ⇒ advancing（⛔ 不得误判停滞）");
  assert.equal(a.running, true, "健康的 anchor 托管 kind ⇒ running=true（与 AC1 的 false 相对）");
  assert.equal(a.deaths.includes("kind_heartbeat_stalled"), false, "健康 kind 不得报停摆死因");

  assert.equal(lineCount(invokes), 1, "健康循环（载体在推进）⛔ 不得被 respawn（invoke 必须仍为 1 次）");
  assert.doesNotMatch(readIf(logFile), /SILENT for/, "健康循环不得被判静默");
  const anchorState = JSON.parse(readIf(path.join(root, ".quay", "anchor.json")));
  assert.equal(anchorState.heartbeat?.[KIND]?.state, "advancing", "anchor.json 发布本 kind 的健康读数（与 AC1 相对）");
  const carrierLines = lineCount(carrier);
  assert.ok(carrierLines >= 5, `正控制：夹具确实在写 round 心跳（实际 ${carrierLines} 行），否则本负控制可能只是「没有心跳」`);
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// AC3：载体缺失 / 不可读 ⇒ 独立的 not-evaluated（⛔ 不与停滞或健康同形）
// ══════════════════════════════════════════════════════════════════════════════════════════════════
test("AC3 — 心跳载体缺失 ⇒ not-evaluated:no-carrier（⛔ 不落 stalled、⛔ 不落 advancing）", (t) => {
  const root = makeRoot("ac3-missing");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const progress = roundHeartbeatProbe(root, KIND);
  assert.deepEqual(progress.present, [], "夹具：一个载体都没有");
  assert.equal(progress.lastTsMs, null);
  const h = kindHeartbeat(root, KIND, { limitMs: LIMIT_MS });
  assert.equal(h.state, "not-evaluated", "没有输入 ⇒ 未评估");
  assert.equal(h.reason, "no-carrier", "具名原因：载体不存在");
  assert.equal(h.staleMs, null, "⛔ 不写 0 —— 0 与「刚刚推进」同形（硬规则 3b）");
  assert.notEqual(h.state, "stalled", "缺载体 ⛔ 不得伪装成「被测对象停了」");
  assert.notEqual(h.state, "advancing", "缺载体 ⛔ 不得伪装成「健康」");

  // 同一读数经 `aliveness()` 出来仍是独立的第三态（⛔ 不是被压成 running=false 的「死亡」）。
  const a = aliveness(root, KIND);
  assert.equal(a.heartbeat.state, "not-evaluated");
  assert.equal(a.heartbeat.reason, "no-carrier");
});

test("AC3 — 心跳载体不可读（非普通文件）⇒ not-evaluated:unreadable（⛔ 不落 no-carrier、⛔ 不落 stalled）", (t) => {
  const root = makeRoot("ac3-unreadable");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 盘上**有**这个名字，但它不是一个可读的 round 载体（夹具用目录表示「读不懂」的载体）。
  fs.mkdirSync(path.join(root, ".quay", CARRIER), { recursive: true });

  const progress = roundHeartbeatProbe(root, KIND);
  assert.deepEqual(progress.present, [], "不可读的载体不计入 present");
  assert.deepEqual(progress.unreadable, [CARRIER], "它必须被**具名**报成不可读（⛔ 不静默当作不存在）");
  const h = kindHeartbeat(root, KIND, { limitMs: LIMIT_MS });
  assert.equal(h.state, "not-evaluated");
  assert.equal(h.reason, "unreadable", "「读不懂」与「不存在」是两个具名原因（硬规则 3b）");
});

test("AC3 — 载体读得成但尾部没有带 ts 的 round 记录 ⇒ not-evaluated:no-heartbeat-record（第三态，⛔ 不落 stalled）", (t) => {
  const root = makeRoot("ac3-norec");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 判词记录形状（`judgedAt`，无 `ts`）：生产上 pool-quality-judge 写的就是这种行。
  fs.writeFileSync(
    path.join(root, ".quay", CARRIER),
    JSON.stringify({ round: 7, judgedAt: new Date().toISOString(), state: "verified", verdicts: [] }) + "\n",
    "utf8",
  );
  const h = kindHeartbeat(root, KIND, { limitMs: LIMIT_MS });
  assert.equal(h.state, "not-evaluated", "拿不到 round ts ⇒ 未评估");
  assert.equal(h.reason, "no-heartbeat-record");
  assert.equal(h.lastProgressAt, null, "⛔ 不拿 judgedAt 顶替 ts（那是另一个写者的量）");
});

test("AC3 — 判定被关闭（limit=0）⇒ not-evaluated:disabled（⛔ 不落 advancing：没在看就不能报健康）", (t) => {
  const root = makeRoot("ac3-disabled");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, ".quay", CARRIER), JSON.stringify({ ts: new Date().toISOString() }) + "\n", "utf8");
  const h = kindHeartbeat(root, KIND, { limitMs: 0 });
  assert.equal(h.state, "not-evaluated");
  assert.equal(h.reason, "disabled");
});

test("AC3 — 没有活着的宿主承载该 kind ⇒ not-evaluated:no-host（⛔ 不落 stalled：没人在跑 ≠ 在跑但停了）", (t) => {
  const root = makeRoot("ac3-nohost");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // 载体在、round ts 很旧，但**没有任何宿主进程**（`quay driver status` 这类一次性 CLI 进程就是这样）。
  const oldMs = Date.now() - 10 * 60_000;
  fs.writeFileSync(path.join(root, ".quay", CARRIER), JSON.stringify({ ts: new Date(oldMs).toISOString(), round: 1 }) + "\n", "utf8");
  const h = kindHeartbeat(root, KIND, { limitMs: LIMIT_MS });
  assert.equal(h.state, "not-evaluated", "无宿主 ⇒ 不可判");
  assert.equal(h.reason, "no-host", "具名原因：没有活的承载进程");
  assert.equal(aliveness(root, KIND).heartbeat.reason, "no-host", "同一读数经 aliveness() 同值");
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// AC1 的因果半边（前置）：判定上限的 env 解析 —— **未设置 ≠ 关闭**
// ══════════════════════════════════════════════════════════════════════════════════════════════════
// 现场（本轮实测）：旧实现 `Number(process.env.X ?? "")` 里 `Number("") === 0` ⇒ env **没设**时
// `kindSilenceMs()` 返回 0 = 静默关闭看门狗 ⇒ 2h 缺省是死代码，生产上那个看门狗从未生效。
// 这一支必须能取假：把「未设置」解析成 0 时本测试红。
// ══════════════════════════════════════════════════════════════════════════════════════════════════
// gap-meta-kindheartbeatmap：观测窗只限定**归因**，不得压制一次已经超限的静默
// ══════════════════════════════════════════════════════════════════════════════════════════════════
// 现场（任务 Finding，meta-driver 机械采集 2026-12-16T08:07:40Z）：旧实现 `referenceMs =
// `Math.max(lastTsMs, hostStartedAtMs)` ⇒ `staleMs` 被折算成「本 anchor 已运行多久」，加上观测窗分支
// 要求 `nowMs - hostStartedAtMs < limitMs`，于是**只要 anchor 重启得比观测窗更频繁**（生产实测 342 次
// 重启），一个载体已静默 8h30m（`drivers.quality.staleSecs`=30549，上限 2h）的 kind **永久**落
// `not-evaluated:observation-window-too-short`：六个 kind 里五个在推进，quality 一个是死的，而没有任何
// 读数会报红。⇒ 判定顺序必须是「超限静默先判 stalled」，观测窗只对**未超限**的静默生效。
test("gap-meta-kindheartbeatmap — 载体静默超过上限时，刚重启的宿主（观测窗未满）⛔ 不得把它压成 not-evaluated：必须 stalled，且 staleMs 是**真实静默**而非 anchor uptime", (t) => {
  const root = makeRoot("khb-overlimit");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const limitMs = 2 * 60 * 60_000; // 生产缺省（2h）
  const nowMs = Date.now();
  const silenceMs = 8 * 60 * 60_000; // 生产读数：8h30m 未推进
  fs.writeFileSync(
    path.join(root, ".quay", CARRIER),
    JSON.stringify({ round: 1, ts: new Date(nowMs - silenceMs).toISOString() }) + "\n",
    "utf8",
  );
  // 宿主 = 30 分钟前刚起来的 anchor（观测窗远未跑满一个上限）—— 这正是旧实现在生产上的常态。
  const h = kindHeartbeat(root, KIND, { nowMs, limitMs, hostStartedAtMs: nowMs - 30 * 60_000 });
  assert.equal(h.state, "stalled", `载体已静默 8h（上限 2h）⇒ stalled（实际 ${h.state}:${h.reason}）`);
  assert.equal(h.reason, null, "stalled 是一个判定，不是「未评估」");
  assert.equal(h.staleMs, silenceMs, "staleMs 必须是真实静默（⛔ 不是 anchor 的 uptime 30min）");
  assert.ok(h.staleMs > limitMs, "过期判据：staleMs 必须越过上限，否则这条断言不测量任何东西");

  // 负控制 A：观测窗**没有**被删掉 —— 未超限的静默 + 刚起来的宿主仍落第三态（⛔ 不是 advancing）。
  // （若实现直接删掉观测窗分支，本臂会红：那会让每次 anchor 重启都先把所有 kind 报一遍停摆。）
  const freshRoot = makeRoot("khb-window");
  t.after(() => fs.rmSync(freshRoot, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(freshRoot, ".quay", CARRIER),
    JSON.stringify({ round: 1, ts: new Date(nowMs - 60_000).toISOString() }) + "\n",
    "utf8",
  );
  const subLimit = kindHeartbeat(freshRoot, KIND, { nowMs, limitMs, hostStartedAtMs: nowMs - 60_000 });
  assert.equal(subLimit.state, "not-evaluated", "静默 1min（< 2h）且宿主刚起来 ⇒ 观测窗未满");
  assert.equal(subLimit.reason, "observation-window-too-short");
  assert.equal(subLimit.staleMs, 60_000, "该臂的 staleMs 也是真实静默");

  // 负控制 B：宿主起来**之后**观察到过推进、且未超限 ⇒ advancing（观测窗不误伤健康 kind）。
  const healthyRoot = makeRoot("khb-healthy");
  t.after(() => fs.rmSync(healthyRoot, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(healthyRoot, ".quay", CARRIER),
    JSON.stringify({ round: 2, ts: new Date(nowMs - 10_000).toISOString() }) + "\n",
    "utf8",
  );
  const healthy = kindHeartbeat(healthyRoot, KIND, { nowMs, limitMs, hostStartedAtMs: nowMs - 60_000 });
  assert.equal(healthy.state, "advancing", "宿主启动之后有推进且未超限 ⇒ advancing");
});

test("AC1 前置 — kindSilenceMs(): 未设置/空串走 2h 缺省（⛔ 不是 0=关闭），显式 0 才关闭，非数字回落缺省", () => {
  assert.equal(kindSilenceMs({}), KIND_SILENCE_MS_DEFAULT, "未设置 ⇒ 缺省（⛔ 不是 0）");
  assert.equal(kindSilenceMs({ QUAY_ANCHOR_KIND_SILENCE_MS: "" }), KIND_SILENCE_MS_DEFAULT, "空串 ⇒ 缺省（⛔ 不是 0）");
  assert.equal(kindSilenceMs({ QUAY_ANCHOR_KIND_SILENCE_MS: "   " }), KIND_SILENCE_MS_DEFAULT, "全空白 ⇒ 缺省");
  assert.equal(kindSilenceMs({ QUAY_ANCHOR_KIND_SILENCE_MS: "0" }), 0, "显式 0 ⇒ 关闭（运维 kill switch）");
  assert.equal(kindSilenceMs({ QUAY_ANCHOR_KIND_SILENCE_MS: "600" }), 600, "显式数值 ⇒ 用它");
  assert.equal(kindSilenceMs({ QUAY_ANCHOR_KIND_SILENCE_MS: "abc" }), KIND_SILENCE_MS_DEFAULT, "读不懂 ⇒ 缺省（⛔ 不落 0）");
  assert.equal(kindSilenceMs({ QUAY_ANCHOR_KIND_SILENCE_MS: "-5" }), KIND_SILENCE_MS_DEFAULT, "负数 ⇒ 缺省（⛔ -5 不是「关闭」）");
});

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// gap-meta-lastroundtsinfile：一条 round 记录可以远大于任何固定尾窗
// ══════════════════════════════════════════════════════════════════════════════════════════════════
// 现场（任务 Finding，meta-driver 机械采集 2026-12-22T16:33:36Z）：`lastRoundTsInFile` 只从 EOF 读
// 16/256 KiB，而 `goal` 的 round 记录带上 criterion-worktree/criteria/gaps 载荷，**单行生产实测
// 6.7 MB** ⇒ 尾窗里没有一整行能解析，`lastTsMs` 恒 null，`kindHeartbeat` 落
// `not-evaluated:no-heartbeat-record`：一个刚写完载体、只是处在两轮之间的活 driver 与死 driver 同形
// （`drivers.goal.running=false`）。判据必须是「末条记录整条读出来」，⛔ 不是把尾窗调大一点。
//
// 本组三臂（各自可取假）：
//   A 末条是 8 MiB 的 round 记录 ⇒ 读到**它**的 ts（旧实现：null）；
//   B 末条是不带 ts 的 8 MiB 判词记录（第二写者形态）⇒ 跳过它、读到**前一条** round 的 ts；
//   C 负控制：`ts` 只作为 payload 里的字符串出现（⛔ 不是顶层字段）⇒ 不得被当成心跳
//     （防「用正则从大记录里捞第一个 ts」那种实现蒙混过关）。
const BIG_BYTES = 8 * 1024 * 1024;

function bigRecord(obj, bytes) {
  const base = { ...obj, padding: "" };
  const pad = bytes - Buffer.byteLength(JSON.stringify(base));
  assert.ok(pad > 0, "夹具：目标记录长度必须为正");
  return JSON.stringify({ ...obj, padding: "x".repeat(pad) });
}

test("gap-meta-lastroundtsinfile — 末条 round 记录是 8 MiB 单行时仍读到它的 ts（⛔ 不落 no-heartbeat-record）", (t) => {
  const root = makeRoot("bigrecord-a");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const carrier = path.join(root, ".quay", CARRIER);
  const oldTs = "2026-12-22T15:00:00.000Z";
  const ts = "2026-12-22T16:54:00.877Z";
  const bigLine = bigRecord({ round: 2, ts }, BIG_BYTES);
  assert.ok(bigLine.length > 4 * 256 * 1024, `夹具正控制：末条记录必须远大于旧 256 KiB 尾窗（实际 ${bigLine.length} B）`);
  fs.writeFileSync(carrier, JSON.stringify({ round: 1, ts: oldTs }) + "\n" + bigLine + "\n", "utf8");

  const probe = roundHeartbeatProbe(root, KIND);
  assert.deepEqual(probe.present, [CARRIER], "夹具：载体在盘上");
  assert.equal(probe.lastTsMs, Date.parse(ts), `必须读到末条记录（8 MiB 单行）的 ts，实际 ${probe.lastTsMs}`);
  // 经同一读数出去也不得落「没有心跳记录」这个第三态。
  const h = kindHeartbeat(root, KIND, { limitMs: LIMIT_MS });
  assert.notEqual(h.reason, "no-heartbeat-record", "末条记录读得到 ⇒ ⛔ 不得报 no-heartbeat-record");
  assert.equal(h.lastProgressAt, new Date(Date.parse(ts)).toISOString(), "lastProgressAt 必须是末条记录的 ts");
});

test("gap-meta-lastroundtsinfile — 末条是不带 ts 的 8 MiB 判词记录 ⇒ 跳过它，读到前一条 round 的 ts", (t) => {
  const root = makeRoot("bigrecord-b");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const carrier = path.join(root, ".quay", CARRIER);
  const ts = "2026-12-22T16:00:00.000Z";
  fs.writeFileSync(
    carrier,
    JSON.stringify({ round: 1, ts }) + "\n" + bigRecord({ round: -1, judgedAt: ts, state: "verified" }, BIG_BYTES) + "\n",
    "utf8",
  );

  const probe = roundHeartbeatProbe(root, KIND);
  assert.equal(probe.lastTsMs, Date.parse(ts), "跳过 8 MiB 的无 ts 判词记录后，必须读到前一条 round 的 ts");
});

test("gap-meta-lastroundtsinfile — 负控制：ts 只在 payload 字符串里、不是顶层字段 ⇒ 不得当成心跳", (t) => {
  const root = makeRoot("bigrecord-c");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const carrier = path.join(root, ".quay", CARRIER);
  fs.writeFileSync(
    carrier,
    bigRecord({ round: 2, payload: { ts: "2026-12-22T16:54:00.877Z" } }, BIG_BYTES) + "\n",
    "utf8",
  );

  const probe = roundHeartbeatProbe(root, KIND);
  assert.equal(probe.lastTsMs, null, "嵌套 payload 里的 ts ⛔ 不得被当成 round 心跳（⛔ 不靠正则捞字符串）");
  const h = kindHeartbeat(root, KIND, { limitMs: LIMIT_MS });
  assert.equal(h.reason, "no-heartbeat-record", "没有任何顶层 ts 记录 ⇒ 具名第三态");
});

