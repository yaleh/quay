// plugin/test/meta-review-stop-cooperation.test.mjs — gap-meta-metaroundoptions 的判据。
//
// WHAT THIS PINS（一句话）：一条**落在轮中途**的停机要求，必须仍然产出一条**完成的** meta 轮
// （轮记录 `stopped_mid_round:false` 且携带例程自己的 `meta-driver` fact），而不是一条「调用方
// 放弃等待、例程读数全丢」的 abandoned 存根。
//
// WHY 这条判据存在（缺陷形态，生产实测）：`metaDriverRoutines` 的 `run` 声明上没有
// `RoutineRunContext`，`MetaRoundOptions` 也没有 `signal` 字段 ⇒ `runResidentQualityGateLoop` 传进来的
// 取消信号到不了 `runMetaRound`。轮内停机只能走调用方兜底：`abort()` → 等 `stopGraceMs`（缺省 5s）
// → 放弃整轮，写一条 `{stopped_mid_round:true}` 记录 + 一条 `observed:false` 的存根 Fact
// （`abandonedMidRoundFact`）。而本轮的语义半（唯一会 spawn LLM 的那一段）实测 134–175s、最长 >900s
// ⇒ **落在语义半的停机必然丢整轮**。现场读数：`drivers.meta.lastRoundOutcome="stopped-mid-round"`
// （2026-12-23T21:24:42Z，meta-driver 机械采集），meta 载体因此是读数里最陈旧的 driver。
//
// 判据的臂（缺一条就只是回声）：
//   ① 正臂：**真** `metaDriverRoutines` 走**真**常驻循环，用一个**在飞的慢探针**（`probeArgv` 测试缝）
//      + 落在探针中途的停机 ⇒ 一条**完成的**轮，fact 是 `not-evaluated` 且 reason 含共享取词
//      `stopped-mid-round:`，`value.stop` 点名 `phase:"during-probe"`。
//   ② 负臂（判据能取假）：**同一份** fixture、只把例程换回修前形状（`run` 不收 ctx ⇒ 看不见 signal）
//      ⇒ 同一份断言必须**红**（记录是 abandoned 存根，`observed:false`）。
//   ③ 时间臂：正臂的轮必须在**协作宽限之内**落盘，且那条在飞的探针子进程必须**真的死了** ——
//      否则「没有被放弃」只是「把宽限调大」或「把子进程留在那里」换来的（硬规则 4 推论二）。
//   ④ 无停机臂：没有停机 ⇒ 必须**不**报截断面（否则「永远报 stopped」这种假实现也能过 ①）。
//
// ⛔ 本判据不起真 LLM（`probeArgv` 是既有的测试缝，与 `MetaRoundOptions.probeArgv` 同族）、
//    不碰真实仓库路径（fixture 全在 mkdtemp 里）、不写生产载体。

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { runResidentQualityGateLoop } from "../scripts/quality-gate-driver.ts";
import { metaDriverRoutines } from "../scripts/meta-driver.ts";
import { requestKindStop } from "../scripts/driver-runtime.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根：fixture 的 `packages/quay/bin/quay.ts` 指回真 CLI（机械半要真读 store），
 *  probe 规格目录也指回真 `plugin/`（⛔ 不复制一份规格——副本会漂移）。 */
const REPO_ROOT = path.resolve(HERE, "..", "..");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 本条判据造过的临时工作区（`after()` 里统一回收 —— 未配对的 mkdtemp 会被
 *  `tmp-leak-pairing-check` 判红）。 */
const CREATED_ROOTS = [];
after(() => {
  for (const dir of CREATED_ROOTS) fs.rmSync(dir, { recursive: true, force: true });
});

/** 造一个临时工作区。
 *
 *  三件事缺一不可：
 *   · `.quay/` 就位（控制态/载体目录）；`tasks/` 与（缺省的）`goals/` 为空 ⇒ 机械半零 criterion。
 *   · `packages/quay/bin/quay.ts` → 真 CLI 的**符号链接**：`listGoalRecords(root)` 以 `root` 作为
 *     **代码根**解析 CLI 入口（`resolveGoalCliEntry`），裸 fixture 里解析不出就会把「布局不同」
 *     伪装成「机制没跑」（轮在机械半就 `failed`）。⛔ 不走新增的生产缝——判据要跑的是**现有**解析链。
 *   · `git init`：语义半的 FILE-ONLY 守卫（`snapshotTrackedChanges`）读不出树时会**拒绝信任**探针输出
 *     （3b 正确行为）⇒ 无停机臂会落 `not-evaluated` 而不是 `verified`，与停机无关地红。 */
function makeRoot(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_ROOTS.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  const binDir = path.join(root, "packages", "quay", "bin");
  fs.mkdirSync(binDir, { recursive: true });
  fs.symlinkSync(path.join(REPO_ROOT, "packages", "quay", "bin", "quay.ts"), path.join(binDir, "quay.ts"));
  const init = spawnSync("git", ["init", "-q", root], { encoding: "utf8" });
  assert.equal(init.status, 0, `fixture git init 必须成功（否则 FILE-ONLY 守卫读不出树）：${init.stderr}`);
  // 控制态（缺省 = 未 halt）：meta 例程不读 halted，写它只是让 fixture 与控制面形状一致。
  fs.writeFileSync(path.join(root, ".quay", "meta-control.json"), JSON.stringify({ halted: false }), "utf8");
  return root;
}

/** 一条**慢探针**的 argv（`probeArgv` 测试缝）：子进程先把自己的 pid 写进 marker（测试据此确认
 *  「停机落在探针**在飞**期间」是事实而非猜测），然后睡到 `sleepMs`。⛔ 不写任何 tracked 文件。 */
function slowProbeArgv(marker, sleepMs) {
  const script = `require('fs').writeFileSync(${JSON.stringify(marker)}, String(process.pid)); setTimeout(() => {}, ${sleepMs});`;
  return () => [process.execPath, "-e", script];
}

/** 正臂的例程集：**真** `metaDriverRoutines` + 唯一的测试缝（慢探针 / 规格目录）。
 *  ⛔ 不 mock `runMetaRound`——那会把被测对象整个换掉，判据就成了回声。 */
function cooperativeRoutines(root, probeArgv) {
  return metaDriverRoutines(root, {
    reviewIntervalMinutes: 20,
    k: 3,
    judgeFloorMs: 60_000,
    probeArgv,
    pluginRoot: path.join(REPO_ROOT, "plugin"),
  });
}

/** 负臂：**修前形状**的例程 —— 用**同一份** `metaDriverRoutines`（同一个 `runMetaRound`、同一个慢探针），
 *  只把 `run` 的 `ctx` 丢掉（等价于修前那句 `run: async () => {…}` 的声明）。
 *  ⇒ 两臂之间**唯一的差异**就是「例程看不看得见 signal」，判据钉住的正是那个缺陷本身。 */
function ctxDroppingRoutines(root, probeArgv) {
  const [spec] = cooperativeRoutines(root, probeArgv);
  return [{ ...spec, run: async () => spec.run() }];
}

const factNamed = (rec, name) => (rec.facts ?? []).find((f) => f && f.name === name) ?? null;
const stopOf = (fact) => (fact && fact.value && typeof fact.value === "object" ? fact.value.stop ?? null : null);

/** 等一个文件出现（最多 `timeoutMs`）。返回其内容；超时 ⇒ null（断言里给出可读的失败）。
 *  ⛔ 不用固定 sleep 猜时序：那会让判据在负载下随机红/绿。 */
async function waitForFile(file, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return fs.readFileSync(file, "utf8");
    } catch {
      if (Date.now() > deadline) return null;
      await sleep(10);
    }
  }
}

/** pid 是否还活着（`process.kill(pid, 0)` = 直接量；ESRCH ⇒ 已不在）。
 *  SIGKILL 之后到被 reap 之间有一小段窗口 ⇒ 轮询到期限，⛔ 不一次定论。 */
async function waitForDeath(pid, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      process.kill(pid, 0);
    } catch (e) {
      if (e && e.code === "ESRCH") return true;
      throw e;
    }
    if (Date.now() > deadline) return false;
    await sleep(20);
  }
}

/** 一条「完成的 meta 轮」必须同时满足的事（正臂与负臂共用同一份断言函数 ⇒ 负臂的失败是真的失败）。 */
function assertCompletedMetaRound(rec) {
  assert.equal(rec.stopped_mid_round, false, "完成的轮：记录级 stopped_mid_round 必须是 false");
  const fact = factNamed(rec, "meta-driver");
  assert.ok(fact, "完成的轮必须携带例程自己的 meta-driver fact");
  // 3b：半轮 ⛔ 不得记成 verified。
  assert.equal(fact.state, "not-evaluated", "停机截断的轮必须是 not-evaluated（⛔ 不是 verified）");
  assert.match(String(fact.reason), /stopped-mid-round: /, "reason 必须含共享取词 stopped-mid-round:");
  // ⚠️ 这是**结构前提**而非措辞偏好：轮循环用 `reason.startsWith(STOPPED_MID_ROUND)` 认定「例程自己
  // 交出的半轮读数」并置**记录级** stopped_mid_round:true —— 而本轮的语义是「自己收尾、读数没丢」。
  assert.equal(
    String(fact.reason).startsWith("stopped-mid-round:"), false,
    "reason ⛔ 不得以共享取词开头（那会让轮循环把一条**完成的**轮记成 abandoned）",
  );
  // 「调用方放弃」的存根形态：observed:false 且没有例程读数。⛔ 不得出现在完成的轮里。
  assert.notEqual(fact.value?.observed, false, "⛔ 不得是调用方放弃等待后写下的 abandoned 存根");
  // 机械半已付的成本必须还在（停机不抹掉读数）。
  assert.equal(typeof fact.value?.digest, "string", "机械半的 digest 必须留在 fact 里（读数没丢）");
  const stop = stopOf(fact);
  assert.ok(stop && typeof stop === "object", "value.stop 必须存在（否则「完成」与「截断」同形）");
  assert.equal(typeof stop.phase, "string", "value.stop.phase 点名停在哪一个可中断边界");
  assert.ok(Array.isArray(stop.deferred) && stop.deferred.length > 0, "value.stop.deferred 点名被推迟的后续阶段");
  assert.ok(stop.deferred.includes("filing"), "立案/决策段是被推迟的之一（停机后 ⛔ 不再发起写面工作）");
  return fact;
}

const readRounds = (file) =>
  fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

const GRACE_MS = 5_000; // 宽限刻意放大：证明「没被放弃」不是靠小宽限挤出来的（时间臂另断言 <1.5s）

test("停机落在探针中途 ⇒ 仍是一条【完成的】meta 轮（value.stop 点名 during-probe），⛔ 不是 abandoned 轮", async () => {
  const root = makeRoot("meta-review-stop-");
  const roundLog = path.join(root, ".quay", "meta-round.jsonl");
  const marker = path.join(root, "probe-started.txt");
  const loopP = runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: false,
    maxRounds: 1,
    roundLogFile: roundLog,
    runId: "meta-review-stop-cooperation",
    json: false,
    routines: cooperativeRoutines(root, slowProbeArgv(marker, 60_000)),
    routineWatchdogMs: 120_000,
    controlStateRel: path.join(".quay", "meta-control.json"),
    kind: "meta",
    stopGraceMs: GRACE_MS,
    stopPollMs: 10,
  });
  // 停机必须落在**探针在飞**期间：marker 由探针子进程自己写（它已在跑），⛔ 不用 sleep 猜。
  const markerText = await waitForFile(marker, 30_000);
  assert.ok(markerText !== null, "慢探针必须真的被派起来（否则「停机落在中途」这个前提不成立）");
  const probePid = Number(markerText.trim());
  assert.ok(Number.isInteger(probePid) && probePid > 0, `marker 里必须是探针子进程 pid，实测 ${JSON.stringify(markerText)}`);

  const t0 = Date.now();
  requestKindStop("meta");
  await loopP;
  const settledAfterStopMs = Date.now() - t0;

  const lines = readRounds(roundLog);
  assert.equal(lines.length, 1, "一轮一条记录");
  const rec = lines[0];

  const fact = assertCompletedMetaRound(rec);
  const stop = stopOf(fact);
  assert.equal(stop.phase, "during-probe", "截断面必须在语义探针内部（这正是生产上 134–900s 的那一段）");
  assert.equal(stop.probeAborted, true, "探针被取消支 SIGKILL ⇒ probeAborted:true（⛔ 不冒充「探针跑完了」）");
  // ⛔ 探针输出没到手 ⇒ 本轮对提案/决策**什么都不说**（3b：没读到 ≠ 合格 ⇒ 独立取值，不落 zero）。
  assert.equal("acceptedIds" in (fact.value ?? {}), false, "探针被中止的轮 ⛔ 不得报告立案结果（那是没跑过的相位）");

  // ③ 时间臂：没有被放弃 = 在**协作宽限之内**落盘，且远小于探针自己的 60s。
  assert.ok(
    settledAfterStopMs < GRACE_MS / 2,
    `轮必须在停机后 ≪ 协作宽限之内落盘，实测 ${settledAfterStopMs}ms（宽限 ${GRACE_MS}ms；否则它是被放弃的轮）`,
  );
  // ③ 另一半：在飞的探针子进程要**真的死了**（SIGKILL 生效），⛔ 不是「我们先返回、它继续跑」。
  assert.equal(await waitForDeath(probePid, 5_000), true, `在飞探针 pid=${probePid} 必须被 SIGKILL 掉（⛔ 留孤儿）`);
});

test("负控制：修前形状的例程（run 不收 ctx ⇒ 看不见 signal）在同一 fixture 上**必须**红（abandoned 存根）", async () => {
  const root = makeRoot("meta-review-stop-neg-");
  const roundLog = path.join(root, ".quay", "meta-round.jsonl");
  const marker = path.join(root, "probe-started.txt");
  // 负臂的探针只睡 1s：被放弃的轮不会再有人取消它，它得**自己**结束（⛔ 不把 60s 的孤儿留给回收）。
  const loopP = runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: false,
    maxRounds: 1,
    roundLogFile: roundLog,
    runId: "meta-review-stop-cooperation-negative",
    json: false,
    routines: ctxDroppingRoutines(root, slowProbeArgv(marker, 1_000)),
    routineWatchdogMs: 120_000,
    controlStateRel: path.join(".quay", "meta-control.json"),
    kind: "meta",
    // 与正臂同一个 fixture；差别**只在例程是否收 ctx**。宽限短：修前形态必然过期 ⇒ 放弃。
    stopGraceMs: 200,
    stopPollMs: 10,
  });
  const markerText = await waitForFile(marker, 30_000);
  assert.ok(markerText !== null, "慢探针必须真的被派起来");
  requestKindStop("meta");
  await loopP;
  // ⚠️ 等那条**被放弃的**轮自己收尾：放弃的语义是「调用方不再等它」，它照旧跑完（这正是它与「完成的轮」
  // 的区别）。⛔ 不等它，fixture 的临时目录会在收尾之后仍被那条轮写入（`tmp-leak-pairing-check` 会算到
  // 本条判据头上）。
  await sleep(2_500);

  const rec = readRounds(roundLog)[0];
  // 修前形态：调用方在宽限到期后**放弃**这一轮 ⇒ 存根记录。
  assert.equal(rec.stopped_mid_round, true, "修前形态下这一轮必然是被放弃的轮（stopped_mid_round:true）");
  // ⚠️ 存根占的是**例程名**（`meta-review`，调用方 `abandonedMidRoundFact(r.name, …)` 的 name），
  // 而真读数的名字是 `meta-driver` ⇒ 「这一轮没有任何 meta-driver 读数」正是读数全丢的形状。
  const stub = factNamed(rec, "meta-review");
  assert.ok(stub, "存根必须占住例程名（这就是它与真读数同形的危险处）");
  assert.match(String(stub.reason), /^stopped-mid-round: /, "存根的理由以共享取词开头（⛔ 不是例程自己的读数）");
  assert.equal(stub.value?.observed, false, "存根自陈 observed:false（例程没有观察到停机）");
  assert.equal(factNamed(rec, "meta-driver"), null, "被放弃的轮里⛔ 一条例程自己的读数都没有（残留的读数是那一轮的全部）");
  // ⇒ 同一份 `assertCompletedMetaRound` 在这条记录上**必然抛错**：判据能取假。
  assert.throws(() => assertCompletedMetaRound(rec), "同一份断言在修前形态上必须失败（判据能取假）");
});

test("无停机 ⇒ 不报截断面（⛔ 「没收到停机」与「收到但没截断」不同形）", async () => {
  const root = makeRoot("meta-review-no-stop-");
  const roundLog = path.join(root, ".quay", "meta-round.jsonl");
  // 探针立刻返回一条合法（空的）probe 输出：本轮走完语义半 ⇒ 必须是 verified 且没有 value.stop。
  const fastProbe = () => [process.execPath, "-e", "process.stdout.write('{}')"];
  await runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: true,
    maxRounds: null,
    roundLogFile: roundLog,
    runId: "meta-review-no-stop",
    json: false,
    routines: cooperativeRoutines(root, fastProbe),
    routineWatchdogMs: 120_000,
    controlStateRel: path.join(".quay", "meta-control.json"),
    kind: "meta",
  });
  const rec = readRounds(roundLog)[0];
  assert.equal(rec.stopped_mid_round, false, "没有停机 ⇒ 记录级 stopped_mid_round 恒为 false");
  const fact = factNamed(rec, "meta-driver");
  assert.ok(fact, "轮必须携带 meta-driver fact");
  assert.equal(stopOf(fact), null, "没收到停机要求 ⇒ value.stop 恒为 null（显式取值，⛔ 不是缺键）");
  assert.equal(fact.state, "verified", "探针跑完且无违约 ⇒ verified（⛔ 不得把每条轮都报成截断）");
});
