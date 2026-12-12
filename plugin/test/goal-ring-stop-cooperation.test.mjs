// plugin/test/goal-ring-stop-cooperation.test.mjs — gap-meta-routinestopcooperation 的判据。
//
// WHAT THIS PINS（一句话）：一条**落在轮中途**的停机要求，必须仍然产出一条**完成的** goal 轮
// （轮记录 `stopped_mid_round:false` 且携带例程自己的 `goal-ring` fact），而不是一条「调用方放弃
// 等待、例程读数全丢」的 abandoned 轮。
//
// WHY 这条判据存在（缺陷形态，实测）：`goalDriverRoutines` 的 `run` 声明上没有 `RoutineRunContext`，
// 于是 `runResidentQualityGateLoop` 传进来的 `signal` 到不了 `runGoalRound`。轮内停机协作只能走
// 调用方兜底：`abort()` → 等 `stopGraceMs`（缺省 5s）→ 放弃整轮，写一条
// `not-evaluated: stopped-mid-round` 的存根（`abandonedMidRoundFact`，`value.observed:false`）。
// 而 AC-184 自刷新会**频繁**停机 ⇒ 每一次都落在轮中途（goal 轮的判据段生产实测 1185s / 58 条）
// ⇒ 自 round 9 起没有一条完成的轮，AC-950/945/943/948 全因同一个原因红。
//
// 判据的三条臂（缺一条就只是回声）：
//   ① 正臂：**真例程**（`goalDriverRoutines`）+ 一个落在轮中途的停机 ⇒ 一条完成的轮。断言不只
//      「没有 abandoned」——还断言这条完成的轮**带着下游判据真正采样的那两个维度**
//      （`goal-next.evaluated` 给 AC-950、`goal-ring.requests.evaluated` 给 AC-945）：
//      否则「修好停机丢轮」会以另一种方式让那些 AC 继续红。
//   ② 负臂（判据能取假）：**同一个 fixture**、只把例程换回修前的形状（`run` 不收 ctx ⇒ 看不见
//      signal）⇒ 同一份断言必须**红**（记录是 abandoned 存根）。⇒ ①通过是因为机制在工作，
//      不是因为这条测试怎么写都会绿。
//   ③ 时间臂：正臂的轮必须在**协作宽限之内**落盘（本条用 stopGraceMs=1000 的短宽限），即
//      「没有被放弃」不是靠把宽限调大换来的（硬规则 4 推论二：不靠抬字面量）。

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  runResidentQualityGateLoop,
} from "../scripts/quality-gate-driver.ts";
import { goalDriverRoutines } from "../scripts/goal-driver.ts";
import { requestKindStop } from "../scripts/driver-runtime.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根（= `scriptRoot`：`goalCliResolvable` 要能解析出 `packages/quay/bin/quay.ts`）。 */
const REPO_ROOT = path.resolve(HERE, "..", "..");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 本条判据造过的临时工作区（`after()` 里统一回收 —— 未配对的 mkdtemp 会被
 *  `tmp-leak-pairing-check` 判红：/tmp 的积压是**正确性**问题，不只是字节问题）。 */
const CREATED_ROOTS = [];
after(() => {
  for (const dir of CREATED_ROOTS) fs.rmSync(dir, { recursive: true, force: true });
});

/** 造一个临时工作区：`.quay/` 就位、`tasks/` 空。⛔ 不写任何真实仓库路径（判据不得污染生产载体）。 */
function makeRoot() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "goal-ring-stop-"));
  CREATED_ROOTS.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  // 控制面：halted=true ⇒ 六/⑥b 的**外部 LLM spawn** 被闸挡住（⛔ 判据里不许真起 agent：一条判据
  // 不得依赖网络/额度）。⚠️ halt 只挡受闸动作，机械读数照跑 —— 正/负两臂测的都是停机，不是 halt。
  fs.writeFileSync(path.join(root, ".quay", "goal-control.json"), JSON.stringify({ halted: true }), "utf8");
  return root;
}

/** 一份最小 goal store 快照：一个 active GOAL + 它名下一条 active AC（注入 `listGoalRecordsFn`）。 */
const RECORDS = [
  { id: "GOAL-900", title: "fixture goal", status: "active", kind: "goal", goal: null, body: "## 退出条件\n- fixture exit condition" },
  { id: "AC-900", title: "fixture ac", status: "active", kind: "criterion", goal: "GOAL-900", criterion: "true", body: "" },
];

/** 正臂的例程集：**真** `goalDriverRoutines`，只把 `listGoalRecordsFn` 换成一个慢的注入 seam
 *  （它是这个 seam 的既定用途：`listGoalRecordsFn` / `readyPoolCmd` / `ciRunsCollectFn` 同族）。
 *  ⛔ 不 mock `runGoalRound` 本身——那会把被测对象整个换掉，判据就成了回声。 */
function cooperativeRoutines(slowListMs) {
  return (root) =>
    goalDriverRoutines(root, {
      scriptRoot: REPO_ROOT,
      ciRunsCollect: false,
      // 判官/全池判定一律走**测试缝**（⛔ 不起 LLM、⛔ 不打真 ready-pool-check）：本条判据测的是停机
      // 协作，任何与它无关的外部调用都只会让判据变慢、变脆。
      sufficiencyCmd: [],
      objectiveCmd: [],
      readyPoolCmd: [process.execPath, "-e", "process.stdout.write('{}')"],
      listGoalRecordsFn: async () => {
        await sleep(slowListMs);
        return RECORDS;
      },
    });
}

/** 负臂：**修前形状**的例程 —— 用**同一份** `goalDriverRoutines`（同一个 `runGoalRound`、同一个慢
 *  list seam），只把 `run` 的 `ctx` 丢掉（等价于修前那句 `run: async () => {…}` 的声明）。
 *  ⇒ 两臂之间**唯一的差异**就是「例程看不看得见 signal」，判据因此钉住的正是那个缺陷本身，
 *  而不是任何 fixture 差异。 */
function ctxDroppingRoutines(root, slowListMs) {
  const [spec] = cooperativeRoutines(slowListMs)(root);
  return [{ ...spec, run: async () => spec.run() }];
}

const factNamed = (rec, name) => (rec.facts ?? []).find((f) => f && f.name === name) ?? null;

/** 一条「完成的轮」必须同时满足的三件事（正臂与负臂共用同一份断言函数 ⇒ 负臂的失败是真的失败）。 */
function assertCompletedGoalRound(rec) {
  assert.equal(rec.stopped_mid_round, false, "完成的轮：记录级 stopped_mid_round 必须是 false");
  const ring = factNamed(rec, "goal-ring");
  assert.ok(ring, "完成的轮必须携带例程自己的 goal-ring fact");
  assert.notEqual(ring.state, "failed", "goal-ring 不得是 failed（例程没有失败）");
  const stub = (rec.facts ?? []).some(
    (f) => typeof f?.reason === "string" && f.reason.startsWith("stopped-mid-round"),
  );
  assert.equal(stub, false, "⛔ 不得是调用方放弃等待后写下的 abandoned 存根（它没有例程自己的读数）");
  // 下游判据真正采样的两个维度（AC-950 / AC-945 各自采样「最近一条完成的轮」）：
  const next = factNamed(rec, "goal-next");
  assert.ok(next && next.value && next.value.evaluated === true, "完成的轮必须带 evaluated 的 goal-next（AC-950 采样的正是它）");
  assert.ok(ring.value && ring.value.requests && ring.value.requests.evaluated === true, "完成的轮必须带 evaluated 的 goal-ring.requests（AC-945 采样的正是它）");
}

test("停机落在轮中途 ⇒ 仍是一条【完成的】goal 轮（带 value.stop 截断面），⛔ 不是 abandoned 轮", async () => {
  const routines = cooperativeRoutines(400);
  // routines 需要 root：用一个 thunk 适配（循环的 `routines` 是数组，故这里现造一份 root 再建例程）。
  const root = makeRoot();
  const roundLog = path.join(root, ".quay", "goal-round.jsonl");
  const loopP = runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: false,
    maxRounds: 1,
    roundLogFile: roundLog,
    runId: "goal-ring-stop-cooperation",
    json: false,
    routines: routines(root),
    routineWatchdogMs: 60_000,
    controlStateRel: "goal-control.json",
    kind: "goal",
    // ⛔ 小宽限：证明「没被放弃」不是靠把宽限调大换来的。400ms 的慢步骤 + 80ms 后停机 ⇒ 例程在
    // 注入步骤返回的**那一刻**（≈400ms）观察到停机并立即收尾，远在 1000ms 宽限之内。
    stopGraceMs: 1_000,
    stopPollMs: 10,
  });
  await sleep(80);
  const t0 = Date.now();
  requestKindStop("goal");
  await loopP;
  const settledAfterStopMs = Date.now() - t0;

  const lines = fs.readFileSync(roundLog, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.equal(lines.length, 1, "一轮一条记录");
  const rec = lines[0];

  assertCompletedGoalRound(rec);

  const ring = factNamed(rec, "goal-ring");
  // 截断面必须自陈（硬规则 3b：被截断的轮 ⛔ 不得与跑满的轮同形；但它也 ⛔ 不是 abandoned 存根）。
  const stop = ring.value && ring.value.stop;
  assert.ok(stop && typeof stop === "object", "value.stop 必须存在（否则「完成」与「截断」同形）");
  assert.equal(typeof stop.phase, "string", "value.stop.phase 点名停在哪一个阶段边界");
  assert.ok(Array.isArray(stop.deferred) && stop.deferred.length > 0, "value.stop.deferred 点名被推迟的后续阶段");
  assert.ok(stop.deferred.includes("gapSpawn"), "外部 LLM spawn 段是被推迟的之一（停机后 ⛔ 不再发起重活）");
  // 停机之后不再发起判据 ⇒ 那一条 active AC 计入 criteriaDeferred（⛔ 不冒充「判过且零条」）。
  assert.equal(stop.criteriaDeferred, 1, "被截断的判据条数如实计数");

  // ③ 时间臂：没有被放弃 = 在协作宽限之内落盘。
  assert.ok(
    settledAfterStopMs < 1_000,
    `轮必须在协作宽限（1000ms）之内落盘，实测 ${settledAfterStopMs}ms（否则它是被放弃的轮）`,
  );
});

test("负控制：修前形状的例程（run 不收 ctx ⇒ 看不见 signal）在同一 fixture 上**必须**红（abandoned 存根）", async () => {
  const root = makeRoot();
  const roundLog = path.join(root, ".quay", "goal-round.jsonl");
  const loopP = runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: false,
    maxRounds: 1,
    roundLogFile: roundLog,
    runId: "goal-ring-stop-cooperation-negative",
    json: false,
    routines: ctxDroppingRoutines(root, 500),
    routineWatchdogMs: 60_000,
    controlStateRel: "goal-control.json",
    kind: "goal",
    // 与正臂同一个短宽限；差别**只在例程是否收 ctx**。
    stopGraceMs: 100,
    stopPollMs: 10,
  });
  await sleep(80);
  requestKindStop("goal");
  await loopP;
  // ⚠️ 等那条**被放弃的**轮自己收尾：放弃的语义是「调用方不再等它」，它照旧跑完（这正是它与「完成
  // 的轮」的区别）。⛔ 不等它，本条 fixture 的临时目录会在测试收尾之后仍被那条轮的子进程重建
  // （`tmp-leak-pairing-check` 会把这个残留算到本条判据头上）。
  await sleep(2_500);

  const rec = JSON.parse(fs.readFileSync(roundLog, "utf8").split("\n").filter(Boolean)[0]);
  // 修前形态：调用方在宽限到期后**放弃**这一轮 ⇒ 存根记录。
  assert.equal(rec.stopped_mid_round, true, "修前形态下这一轮必然是被放弃的轮（stopped_mid_round:true）");
  const ring = factNamed(rec, "goal-ring");
  assert.ok(ring, "存根仍然占 name=goal-ring（这就是它与真读数同形的危险处）");
  assert.match(String(ring.reason), /^stopped-mid-round: /, "存根的理由以共享取词开头（⛔ 不是例程自己的读数）");
  assert.equal(ring.value?.observed, false, "存根自陈 observed:false（例程没有观察到停机）");
  // ⇒ 同一份 `assertCompletedGoalRound` 在这条记录上**必然抛错**：判据能取假。
  assert.throws(() => assertCompletedGoalRound(rec), "同一份断言在修前形态上必须失败（判据能取假）");
});

test("无停机 ⇒ value.stop 为 null（⛔ 「没收到停机」与「收到但没截断」不同形）", async () => {
  const root = makeRoot();
  const roundLog = path.join(root, ".quay", "goal-round.jsonl");
  await runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: true,
    maxRounds: null,
    roundLogFile: roundLog,
    runId: "goal-ring-no-stop",
    json: false,
    routines: goalDriverRoutines(root, {
      scriptRoot: REPO_ROOT,
      ciRunsCollect: false,
      sufficiencyCmd: [],
      objectiveCmd: [],
      readyPoolCmd: [process.execPath, "-e", "process.stdout.write('{}')"],
      listGoalRecordsFn: async () => RECORDS,
    }),
    routineWatchdogMs: 60_000,
    controlStateRel: "goal-control.json",
    kind: "goal",
  });
  const rec = JSON.parse(fs.readFileSync(roundLog, "utf8").split("\n").filter(Boolean)[0]);
  const ring = factNamed(rec, "goal-ring");
  assert.equal(ring.value.stop, null, "没收到停机要求 ⇒ value.stop 恒为 null（显式取值，⛔ 不是缺键）");
  assert.equal(rec.stopped_mid_round, false);
});
