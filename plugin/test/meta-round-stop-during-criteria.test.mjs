// @test-group engine
//
// plugin/test/meta-round-stop-during-criteria.test.mjs — gap-meta-stoppedmetafact 的判据。
//
// WHAT THIS PINS（一句话）：一条**落在 criteria 相位内部**的停机要求，必须让这一轮在**调用方宽限之内**
// 交出一条**完成的** meta 轮（`stopped_mid_round:false`、`value.stop.phase:"during-criteria"`、已付读数
// 随 fact 回来），而不是被调用方放弃的 stub（读数全丢）。
//
// WHY 这条判据存在（缺陷形态）：`runMetaRoundInner` 只在**相位边界**观察 `signal`；而 criteria 相位
// （~80 条 AC 串行，机械半里最长的一段）里的每条 criterion 由 `gateCriterion` → `runAsync` 拉起，
// 那个 `runAsync` 本来就有一条「`signal.abort()` ⇒ 立刻 SIGKILL 在飞子进程」的取消支
// （driver-runtime.ts 的 `RunnableSignal` 契约），**只是没人把 signal 传进去**。于是停机落在这一段时，
// 整轮只能等 criterion 自己跑完，调用方的 `STOP_GRACE_MS_DEFAULT=5000` 必然先到期 ⇒ 写一条
// `{stopped_mid_round:true, observed:false}` 的 abandoned 存根（生产读数
// `drivers.meta.lastRoundOutcome="stopped-mid-round"`，2026-12-25T13:16:52Z）。
//
// 判据的臂（缺一条就只是回声）：
//   ① 正臂（端到端，**真**常驻循环 + 真 `metaDriverRoutines` + 真 goals store）：active goal 有两条 AC，
//      第一条立刻 pass、第二条在飞（criterion 自己写 marker 后睡 4s）。marker 出现 = 停机确实落在
//      criteria 相位内部，然后 `requestKindStop` ⇒ 这一轮必须在 ≪ 宽限（2s）内落盘成**完成的**轮，
//      `value.stop` 点名 `during-criteria` + `criterionAborted:true`，并把**已付**的第一条 verdict 带回。
//   ② 差值臂（同一 fixture、只差一个 signal：`collectReadings` 直调）：不传 signal ⇒ 该相位**等**那条
//      criterion 跑完（≥ 它的存活时间）；传 signal 并在 criterion 在飞时 abort ⇒ **立刻**抛结构化中止
//      （`isReadingsStopped`）且 `criterionAborted:true`。⇒ ①的「早退」不是「把宽限调大」换来的。
//   ③ 记录臂：`computeRoundRecord({facts:[fact]})` 必须读成 `stopped_mid_round:false`（记录级那一位的
//      语义是「这一轮没跑完」，本条正好相反）。
//   ④ 时间臂：正臂的轮在停机后 ≪ 宽限内落盘（否则它仍是被放弃的轮）。
//
// ⛔ 不起真 LLM（`probeArgv` 测试缝返回 NULL 提案的 `{}`；正臂根本走不到语义半）、不碰真实仓库路径
//    （fixture 全在 mkdtemp 里）、不写生产载体。
//
// 判据能取假（DoD1）的证据方式：把 `collectReadings(root, focus, { signal })` 里的 `{ signal }` 去掉，
// 本文件的正臂立刻红（4s criterion > 2s 宽限 ⇒ abandoned 存根 + 无 `during-criteria` 截断面），
// 差值臂的「abort 后立刻返回」也红。曾在实现落地前用同一份 fixture 跑过一次该改坏形态。

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { runResidentQualityGateLoop } from "../scripts/quality-gate-driver.ts";
import { computeRoundRecord } from "../scripts/quality-gate-driver.ts";
import {
  collectReadings,
  isReadingsStopped,
  metaDriverRoutines,
} from "../scripts/meta-driver.ts";
import { requestKindStop, STOPPED_MID_ROUND } from "../scripts/driver-runtime.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根：fixture 的 `packages` 符号链接指回真 CLI（机械半真读 store），probe 规格目录也指回
 *  真 `plugin/`（⛔ 不复制一份规格——副本会漂移）。 */
const REPO_ROOT = path.resolve(HERE, "..", "..");

const FAST_AC = "AC-9971";
const SLOW_AC = "AC-9972";
const GOAL = "GOAL-9971";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 本条判据造过的临时工作区（`after()` 里统一回收 —— 未配对的 mkdtemp 会被
 *  `tmp-leak-pairing-check` 判红）。 */
const CREATED_ROOTS = [];
after(() => {
  for (const dir of CREATED_ROOTS) fs.rmSync(dir, { recursive: true, force: true });
});

/** 一条真 `goals/<id>.md` 记录（store 经真 quay CLI 读它）。`criterion: |` 块 = 原样交给 `sh -c` 的
 *  一条命令（acceptance-runner 的 shell 契约）。 */
function writeRecord(root, { id, status, kind, goal = null, criterion = null }) {
  const lines = ["---", `id: ${id}`, `title: ${id} fixture`, `status: ${status}`, `kind: ${kind}`];
  if (goal !== null) lines.push(`goal: ${goal}`);
  if (criterion !== null) lines.push("criterion: |", ...criterion.split("\n").map((l) => `  ${l}`));
  lines.push("origin: test fixture", "---", "", "## body", "x", "");
  fs.writeFileSync(path.join(root, "goals", `${id}-fixture.md`), lines.join("\n"), "utf8");
}

/** 一条 criterion：先在 `marker` 上写自己的 pid（测试据此确认「停机落在它**在飞**期间」是事实而非
 *  猜测），然后睡 `sleepMs`。⛔ 不写任何 tracked 文件（FILE-ONLY 守卫与本条无关）。
 *  ⚠️ 内层路径用**单引号**：整条 `-e` 参数已经被双引号包住，再嵌 `"` 会把 shell 引号配平打坏
 *  （实测形态：criterion 立刻 fail，marker 永不出现，判据变成 30s 超时）。 */
function sleeperCriterion(marker, sleepMs) {
  return `${JSON.stringify(process.execPath)} -e "require('fs').writeFileSync('${marker}',String(process.pid)); setTimeout(()=>{}, ${sleepMs})"`;
}

/** 造一个临时工作区：active goal + 两条 AC（第一条 `true` 立刻 pass；第二条是慢 criterion）+ 真 CLI
 *  符号链接 + `git init`。
 *
 *  为什么需要 git：`readGoalFirstAddSecs` / `settleEvidenceWrites` 走 git；fixture 没有仓库时那几段
 *  会退到「读不出」的分支——它们不是本条要验的量，但只要它们变成异常就会把红指向别处。 */
function makeRoot(prefix, slowSleepMs) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_ROOTS.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  fs.symlinkSync(path.join(REPO_ROOT, "packages"), path.join(root, "packages"));
  const init = spawnSync("git", ["init", "-q", root], { encoding: "utf8" });
  assert.equal(init.status, 0, `fixture git init 必须成功：${init.stderr}`);
  writeRecord(root, { id: GOAL, status: "active", kind: "goal" });
  writeRecord(root, { id: FAST_AC, status: "active", kind: "criterion", goal: GOAL, criterion: "true" });
  writeRecord(root, {
    id: SLOW_AC, status: "active", kind: "criterion", goal: GOAL,
    criterion: sleeperCriterion(path.join(root, "slow-criterion-started.txt"), slowSleepMs),
  });
  return root;
}

const factNamed = (rec, name) => (rec.facts ?? []).find((f) => f && f.name === name) ?? null;
const stopOf = (fact) => (fact && fact.value && typeof fact.value === "object" ? fact.value.stop ?? null : null);
const readRounds = (file) =>
  fs.readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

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

const GRACE_MS = 2_000; // 宽限刻意放大：证明「没被放弃」不是靠小宽限挤出来的
const SLOW_MS = 4_000; // criterion 的存活时间 ≫ 宽限 ⇒ 等它 = 必然被放弃

test("a stop during the criteria phase yields a completed round within the caller grace", async () => {
  const root = makeRoot("meta-stop-criteria-", SLOW_MS);
  const roundLog = path.join(root, ".quay", "meta-round.jsonl");
  const marker = path.join(root, "slow-criterion-started.txt");
  // 语义半的探针（无害）：正臂走不到它；万一实现退化到继续往下跑，它也 ⛔ 不烧 LLM。
  const nullProbe = () => [process.execPath, "-e", "process.stdout.write('{}')"];
  const loopP = runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: false,
    maxRounds: 1,
    roundLogFile: roundLog,
    runId: "meta-stop-during-criteria",
    json: false,
    routines: metaDriverRoutines(root, {
      reviewIntervalMinutes: 20,
      k: 3,
      judgeFloorMs: 60_000,
      probeArgv: nullProbe,
      pluginRoot: path.join(REPO_ROOT, "plugin"),
    }),
    routineWatchdogMs: 120_000,
    controlStateRel: path.join(".quay", "meta-control.json"),
    kind: "meta",
    stopGraceMs: GRACE_MS,
    stopPollMs: 10,
  });

  // 停机必须落在**慢 criterion 在飞**期间：marker 由那条 criterion 自己写（它已在跑），⛔ 不用 sleep 猜。
  const markerText = await waitForFile(marker, 30_000);
  assert.ok(markerText !== null, "慢 criterion 必须真的被派起来（否则「停机落在 criteria 相位」这个前提不成立）");

  const t0 = Date.now();
  requestKindStop("meta");
  await loopP;
  const settledAfterStopMs = Date.now() - t0;

  const lines = readRounds(roundLog);
  assert.equal(lines.length, 1, "一轮一条记录");
  const rec = lines[0];

  // ── 记录臂：这是一条**完成的**轮，不是调用方放弃的 stub ────────────────────────────────────────
  assert.equal(rec.stopped_mid_round, false, "完成的轮：记录级 stopped_mid_round 必须是 false");
  const fact = factNamed(rec, "meta-driver");
  assert.ok(fact, "完成的轮必须携带例程自己的 meta-driver fact");
  // 3b：半轮 ⛔ 不得记成 verified。
  assert.equal(fact.state, "not-evaluated", "停机截断的轮必须是 not-evaluated（⛔ 不是 verified）");
  assert.match(String(fact.reason), new RegExp(`${STOPPED_MID_ROUND}: `), "reason 必须含共享取词 stopped-mid-round:");
  // ⚠️ 与 sibling 判据同一条结构前提：轮循环用 `reason.startsWith(STOPPED_MID_ROUND)` 认定「例程自己
  //    交出的半轮读数」并置**记录级** stopped_mid_round:true —— 而本轮是「自己收尾、读数没丢」。
  assert.equal(
    String(fact.reason).startsWith(STOPPED_MID_ROUND),
    false,
    "reason ⛔ 不得以共享取词开头（那会让轮循环把一条**完成的**轮记成 abandoned）",
  );
  assert.notEqual(fact.value?.observed, false, "⛔ 不得是调用方放弃等待后写下的 abandoned 存根");

  // ── 截断面必须点名 criteria 相位（旧实现的结构上不可能产出这个取值） ────────────────────────────
  const stop = stopOf(fact);
  assert.ok(stop && typeof stop === "object", "value.stop 必须存在（否则「完成」与「截断」同形）");
  assert.equal(stop.phase, "during-criteria", "截断面必须是 criteria 相位内部（这是本任务的那一段）");
  assert.equal(stop.criterion, SLOW_AC, "value.stop.criterion 必须点名在飞的那条 AC");
  assert.equal(stop.criterionAborted, true, "在飞的 criterion 子进程被取消支 SIGKILL ⇒ criterionAborted:true");
  assert.equal(stop.probeAborted, false, "语义探针没有在飞（⛔ 不冒充「探针被杀」）");
  assert.ok(Array.isArray(stop.deferred) && stop.deferred.length > 0, "value.stop.deferred 点名被推迟的后续阶段");
  assert.ok(stop.deferred.includes("semantic-probe"), "语义半是被推迟的之一");
  assert.ok(stop.deferred.includes("filing"), "立案/决策段是被推迟的之一（停机后 ⛔ 不再发起写面工作）");

  // ── 已付成本不丢：第一条 AC 的 verdict 必须随这条 fact 回来（这正是 abandoned stub 会抹掉的东西） ──
  assert.equal(fact.value?.criterionCount, 2, "本轮共有 2 条 criterion");
  assert.equal(fact.value?.criteriaRead, 1, "停机前已跑完 1 条（第二条被中止）");
  assert.equal(Array.isArray(fact.value?.criteria), true, "已付的 criterion 读数必须随 fact 回来");
  assert.equal(fact.value.criteria[0]?.id, FAST_AC, "已付的那条是它自己跑出来的（⛔ 不是伪造的占位）");
  assert.equal(fact.value.criteria[0]?.verdict, "pass", "第一条 criterion 真跑过 ⇒ verdict=pass");

  // ── 记录臂（显式）：computeRoundRecord 必须把这条 fact 读成完成的轮 ──────────────────────────────
  const computed = computeRoundRecord({
    round: 0, runId: "meta-stop-during-criteria-witness", pid: process.pid, at: new Date().toISOString(),
    facts: [fact],
  });
  assert.equal(computed.stopped_mid_round, false, "computeRoundRecord 必须把这条 fact 读成 stopped_mid_round:false");

  // ── 时间臂：没有被放弃 = 在协作宽限之内落盘，且远小于 criterion 自己的存活时间 ────────────────────
  assert.ok(
    settledAfterStopMs < GRACE_MS / 2,
    `轮必须在停机后 ≪ 协作宽限之内落盘，实测 ${settledAfterStopMs}ms（宽限 ${GRACE_MS}ms；否则它是被放弃的轮）`,
  );
});

// ── 差值臂：同一 fixture、只差一个 signal ────────────────────────────────────────────────────────
//
// 两臂跑的是**同一条**真 criterion（同一个 fixture 的同一个 goal store）。不传 signal ⇒ 这个相位必须
// **等**它跑完；传 signal 并在 marker 出现后 abort ⇒ 必须**立刻**（≪ 它剩余存活时间）抛结构化中止。
// ⇒ 「①的早退」只能由「signal 穿透到 criterion 子进程」解释（硬规则 4 推论四：给出一条若另一说法为
//   真则结果会不同的对照）。
test("without the signal the criteria phase waits for the child; aborting it makes the phase return at once", async () => {
  const root = makeRoot("meta-stop-criteria-diff-", 1_200);
  const marker = path.join(root, "slow-criterion-started.txt");

  // 臂 A（无 signal）：整段跑完，两条 criterion 都有 verdict。
  const tWait = Date.now();
  const full = await collectReadings(root, null);
  const waitedMs = Date.now() - tWait;
  assert.equal(full.criteria.length, 2, "无 signal ⇒ 两条 criterion 都跑完");
  assert.equal(full.criteria.find((c) => c.id === SLOW_AC)?.verdict, "pass", "慢的那条真跑过 ⇒ pass");
  assert.ok(waitedMs >= 500, `无 signal ⇒ 这个相位必须等慢 criterion 跑完，实测 ${waitedMs}ms`);

  // 臂 B（有 signal，在飞时 abort）：必须立刻抛结构化中止，且带上已付读数。
  // marker 先删掉：臂 A 也跑过同一条 criterion，留着旧 marker 会让「在飞」这个前提无从判定。
  fs.rmSync(marker, { force: true });
  const ac = new AbortController();
  const pending = collectReadings(root, null, { signal: ac.signal });
  const markerText = await waitForFile(marker, 10_000);
  assert.ok(markerText !== null, "慢 criterion 必须真的被派起来（停机前提）");
  const tAbort = Date.now();
  ac.abort();
  let thrown = null;
  try {
    await pending;
  } catch (e) {
    thrown = e;
  }
  const returnedAfterAbortMs = Date.now() - tAbort;
  assert.ok(isReadingsStopped(thrown), `abort 后 collectReadings 必须抛结构化中止（实测 ${thrown && thrown.name}）`);
  assert.equal(thrown.phase, "during-criteria", "中止的相位 = criteria");
  assert.equal(thrown.criterion, SLOW_AC, "中止点名在飞的那条 AC");
  assert.equal(thrown.criterionAborted, true, "子进程确实在飞（被取消支 SIGKILL）");
  assert.equal(thrown.paid.criteriaRead, 1, "已付读数随中止回来（第一条已跑完）");
  assert.ok(
    returnedAfterAbortMs < 600,
    `abort 之后必须立刻返回（实测 ${returnedAfterAbortMs}ms；criterion 还剩 ~1100ms）——等它跑完就不算「不等待」`,
  );
  // 让那条被孤儿化的 criterion 自己结束（它睡 1.2s，不写任何东西）后再退出本条。
  await sleep(1_400);
});
