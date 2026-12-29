// plugin/test/stop-requester-attribution.test.mjs — tasks/gap-meta-stopreading 的判据。
//
// WHAT THIS PINS（一句话）：一轮在停机边界被截断时，**谁**要求停的必须落在该轮的 `value.stop.by`
// 上；点名不出来时那个键**缺席**（⛔ 不是 `unknown`、⛔ 不是 `AbortError`）。
//
// WHY 这条判据存在（实测缺陷）：`drivers.meta` 与 `drivers.goal` 各连续 2 轮在停机边界收尾
// （`lastRoundOutcome=not-evaluated`, `consecutiveFailedRounds=2`, `staleSecs=2296`），而
// promotion/worker/outer/quality 秒级推进。这两条环的轮记录把**正是干活的阶段**推迟了
// （meta: `filing`/`decisions`；goal: `flips`/`gapSpawn`/`readyPool`），而 `value.stop` 只写
// `at`/`phase`/`deferred`/`criteriaRead` ⇒ 一次截断与**一条空闲轮**在任何载体上逐字同形
// （硬规则 3b）。实测那次截断是 **anchor 自刷新**（`.quay/anchor.log` 16:59:26Z
// `restarting anchor (AC-184 self-refresh)`），它走 `requestKindStop` 的**进程内**通道、盘上
// **不留**停机记录（`.quay/anchor-kind-stops.json` 当时为 `{}`）⇒ 取消信号是匿名的。
//
// 判据的臂（缺一条就只是回声）：
//   ① 通道臂：**真**常驻循环 + `requestKindStop("goal", stopByAnchorKindStop("self-refresh"))`
//      （生产里 anchor 停机走的就是这条，名字由 anchor 的 `startKindTask.stop(by)` 给）⇒
//      `goal-ring.value.stop.by === "anchor-kind-stop:self-refresh"`。这条臂同时钉住
//      `quality-gate-driver` 的 `stopReason` 合成（只认盘上记录那一半时，本臂必然红）。
//   ①b 调用点臂：名字是在 **anchor 的**调用点给的，⛔ 不是登记表代填（`requestKindStop(kind)` 不带
//      by 时轮记录上必须**匿名**——`quality-gate-driver-loop-watchdog.test.mjs` 的负臂钉死这一点，
//      本条臂按「去注释后的代码位置」查 `driver-anchor.ts` 三个调用点，并对已知真假样本各干跑一次）。
//   ② 负臂（判据能取假）：**同一份** fixture、只把取消信号换成**匿名** `abort()` ⇒ `value.stop`
//      仍在、`by` **键缺席**。⇒ ①通过是因为机制在点名，不是因为这条测试怎么写都会绿；同时钉死
//      「匿名停机 ⛔ 不得被写成一个编出来的来源」。
//   ③ meta 臂：`runMetaRound` 的同两条（具名 ⇒ `by`；匿名 ⇒ 缺席）。`stopReasonBy` 是**共享**
//      的一份实现（从 meta-driver 迁到 `driver-shared.ts`），两臂同断言，防它被搬回去/写第二份。
//   ④ 信号通道臂：子进程里 `registerKindStop` + 自发 SIGTERM ⇒ 取消源是 `process-signal:SIGTERM`，
//      ⛔ 不是裸 `"SIGTERM"`（`process.on` 会把信号名当第一实参传进监听器，少了那层箭头包装，
//      `by` 就变成一个词表外取值 —— 这条臂正是那个坑的反向控制）。
//   ⑤ 控制器臂：`residentLoopStop` 的**第一位具名请求胜出**（后来的请求不覆盖）；未点名的
//      `requestStop()` ⇒ `stoppedBy()` 为 `undefined`（⛔ 不落成空串或 `unknown`）。

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { runResidentQualityGateLoop } from "../scripts/quality-gate-driver.ts";
import { goalDriverRoutines, runGoalRound } from "../scripts/goal-driver.ts";
import { runMetaRound } from "../scripts/meta-driver.ts";
import { requestKindStop } from "../scripts/driver-runtime.ts";
import { residentLoopStop, stopByAnchorKindStop, stopByProcessSignal, STOP_BY_ANCHOR_KIND_STOP } from "../scripts/driver-shared.ts";

const HERE = path.dirname(fileURLToPath(import.meta.url));
/** 仓库根（= `scriptRoot`：`goalCliResolvable` 要能解析出 `packages/quay/bin/quay.ts`）。 */
const REPO_ROOT = path.resolve(HERE, "..", "..");

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 本条判据造过的临时工作区（`after()` 里统一回收 —— 未配对的 mkdtemp 会被
 *  `tmp-leak-pairing-check` 判红）。 */
const CREATED_ROOTS = [];
after(() => {
  for (const dir of CREATED_ROOTS) fs.rmSync(dir, { recursive: true, force: true });
});

function makeRoot(prefix) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_ROOTS.push(root);
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  // halted=true ⇒ ⑥/⑥b 的外部 LLM spawn 被闸挡住（判据不得真起 agent：一条判据不依赖网络/额度）。
  fs.writeFileSync(path.join(root, ".quay", "goal-control.json"), JSON.stringify({ halted: true }), "utf8");
  return root;
}

/** 一份最小 goal store 快照（注入 `listGoalRecordsFn`；⛔ 不起 CLI）。 */
const RECORDS = [
  { id: "GOAL-900", title: "fixture goal", status: "active", kind: "goal", goal: null, body: "## 退出条件\n- fixture exit condition" },
  { id: "AC-900", title: "fixture ac", status: "active", kind: "criterion", goal: "GOAL-900", criterion: "true", body: "" },
];

const factNamed = (rec, name) => (rec.facts ?? []).find((f) => f && f.name === name) ?? null;

/** 一条被停机截断的轮的 `value.stop`：**必须**存在（⛔ 与跑满的轮同形），并由本函数统一断言
 *  「点名情况」这一维 —— 正臂与负臂共用同一份断言函数，故负臂的失败是真的失败。 */
function stopOf(ring) {
  const stop = ring?.value?.stop;
  assert.ok(stop && typeof stop === "object", "截断的轮必须带 value.stop（否则「被截断」与「跑满」同形）");
  assert.equal(typeof stop.phase, "string", "value.stop.phase 点名停在哪一个阶段边界");
  return stop;
}

// ── ① 通道臂：生产里 anchor 停机走的就是 `requestKindStop`（名字由 anchor 给） ────────────────────
test("① 真常驻循环 + requestKindStop(…, stopByAnchorKindStop(cause)) ⇒ goal-ring.value.stop.by 逐字落名", async () => {
  const root = makeRoot("stop-requester-channel-");
  const roundLog = path.join(root, ".quay", "goal-round.jsonl");
  const loopP = runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: false,
    maxRounds: 1,
    roundLogFile: roundLog,
    runId: "stop-requester-channel",
    json: false,
    // 真例程；唯一替换是慢的 list seam（`listGoalRecordsFn` 的既定用途）。
    routines: goalDriverRoutines(root, {
      scriptRoot: REPO_ROOT,
      ciRunsCollect: false,
      sufficiencyCmd: [],
      objectiveCmd: [],
      readyPoolCmd: [process.execPath, "-e", "process.stdout.write('{}')"],
      listGoalRecordsFn: async () => {
        await sleep(300);
        return RECORDS;
      },
    }),
    routineWatchdogMs: 60_000,
    controlStateRel: "goal-control.json",
    kind: "goal",
    stopGraceMs: 2_000,
    stopPollMs: 10,
  });
  await sleep(80);
  // 生产形态：anchor 的 `startKindTask.stop(by)` 把「哪条通道 + 哪个成因」透传进登记表。
  const expectedBy = stopByAnchorKindStop("self-refresh");
  requestKindStop("goal", expectedBy);
  await loopP;

  const rec = JSON.parse(fs.readFileSync(roundLog, "utf8").split("\n").filter(Boolean)[0]);
  const ring = factNamed(rec, "goal-ring");
  assert.notEqual(ring?.state, "verified", "被截断的轮 ⛔ 不得读成 verified");
  const stop = stopOf(ring);
  assert.equal(
    stop.by,
    expectedBy,
    "anchor 的进程内停机必须在轮记录上点名（缺这一位，这条轮与「空闲轮」在载体上逐字同形；" +
    "缺成因则「等自愈」与「查为什么被杀」同形）",
  );
});

// ── ①b 调用点臂：名字在 anchor 的调用点给，⛔ 登记表不代填 ────────────────────────────────────────
test("①b driver-anchor.ts 的三个停机调用点各自点名（位置判定：去注释后的代码文本）", async () => {
  const { codeOnlyText } = await import("../scripts/source-text-lib.ts");
  const code = codeOnlyText(fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "driver-anchor.ts"), "utf8"));
  // 每条：谓词 + 一个**已知为真**的样本（硬规则 2 的零计数半边：谓词必须对真样本命中，否则本臂空转）。
  const arms = [
    {
      tag: "kind 停机路径把 by 透传给登记表",
      needle: /requestKindStop\(\s*kind\s*,\s*by\s*\)/,
      sample: "if (!requestKindStop(kind, by) && !x) { }",
      missing: "if (!requestKindStop(kind) && !x) { }",
    },
    {
      tag: "anchor 整体停机按成因点名",
      needle: /\.stop\(\s*stopByAnchorKindStop\(\s*cause\s*\)\s*\)/,
      sample: "for (const t of a.values()) t.stop(stopByAnchorKindStop(cause));",
      missing: "for (const t of a.values()) t.stop();",
    },
    {
      tag: "期望态移除点名 desired-absent",
      needle: /\.stop\(\s*stopByAnchorKindStop\(\s*"desired-absent"\s*\)\s*\)/,
      sample: 'active.get(kind)?.stop(stopByAnchorKindStop("desired-absent"));',
      missing: "active.get(kind)?.stop();",
    },
  ];
  for (const arm of arms) {
    assert.match(arm.sample, arm.needle, `谓词对已知为真的样本必须命中（⛔ 否则本臂空转）：${arm.tag}`);
    assert.doesNotMatch(arm.missing, arm.needle, `谓词必须对「没给名字」的样本不命中（⛔ 否则这条臂没有判别力）：${arm.tag}`);
    assert.match(code, arm.needle, `driver-anchor.ts 的生产调用点必须${arm.tag}`);
  }
  // 位置判定（硬规则 2）：把这些调用写进注释 ⛔ 不算接线。
  const commentOnly = codeOnlyText(
    "// requestKindStop(kind, by)\n/* t.stop(stopByAnchorKindStop(cause)) */\nconst x = 1;",
  );
  for (const arm of arms) assert.doesNotMatch(commentOnly, arm.needle, `注释里提到调用点 ⛔ 不算命中：${arm.tag}`);
});


test("② 负控制：匿名 abort() ⇒ value.stop 仍在而 by 键【缺席】（判据能取假）", async () => {
  const root = makeRoot("stop-requester-anon-");
  const ac = new AbortController();
  ac.abort(); // 匿名：Node 合成 `AbortError`，它不是一个来源
  const r = await runGoalRound(root, {
    scriptRoot: REPO_ROOT,
    signal: ac.signal,
    listGoalRecordsFn: async () => RECORDS,
    gateCriterionFn: async () => ({ verdict: "pass", reason: "n/a" }),
    sufficiencyCmd: [],
    objectiveCmd: [],
    readyPoolCmd: [process.execPath, "-e", "process.stdout.write('{}')"],
    phasesOut: [],
  });
  assert.equal(r.fact.state, "not-evaluated", "被截断的轮 ⛔ 不得读成 verified");
  const stop = stopOf(r.fact);
  assert.equal("by" in stop, false, "匿名停机 ⛔ 不得被写成一个编出来的来源（键必须缺席，不是 unknown / AbortError）");
});

test("②b 同一条生产函数：具名 abort ⇒ by 逐字落到 goal-ring.value.stop", async () => {
  const root = makeRoot("stop-requester-named-");
  const ac = new AbortController();
  ac.abort(STOP_BY_ANCHOR_KIND_STOP);
  const r = await runGoalRound(root, {
    scriptRoot: REPO_ROOT,
    signal: ac.signal,
    listGoalRecordsFn: async () => RECORDS,
    gateCriterionFn: async () => ({ verdict: "pass", reason: "n/a" }),
    sufficiencyCmd: [],
    objectiveCmd: [],
    readyPoolCmd: [process.execPath, "-e", "process.stdout.write('{}')"],
    phasesOut: [],
  });
  const stop = stopOf(r.fact);
  assert.equal(stop.by, STOP_BY_ANCHOR_KIND_STOP, "命名的停机必须在 value.stop.by 上逐字落名");
});

// ── ③ meta 臂：共享的 stopReasonBy 必须在两条环上给出同一份取值 ─────────────────────────────────
test("③ meta 轮：具名 ⇒ by；匿名 ⇒ 缺席（共享 stopReasonBy 的同一份断言）", async () => {
  const root = makeRoot("stop-requester-meta-");
  const named = new AbortController();
  named.abort(STOP_BY_ANCHOR_KIND_STOP);
  const anon = new AbortController();
  anon.abort();
  const round0 = async (signal) =>
    (await runMetaRound({ root, focus: null, noLlm: true, k: 3, dryRun: true, signal })).fact;

  const namedFact = await round0(named.signal);
  assert.equal(stopOf(namedFact).by, STOP_BY_ANCHOR_KIND_STOP, "meta 轮的具名停机必须落名");

  const anonFact = await round0(anon.signal);
  assert.equal("by" in stopOf(anonFact), false, "meta 轮的匿名停机同样 ⛔ 不得编造来源");
});

// ── ④ 信号通道臂：`process.on` 会把信号名当第一实参 ⇒ 必须由箭头包装成 `process-signal:<SIG>` ──
test("④ registerKindStop + 自发 SIGTERM ⇒ 取消源是 process-signal:SIGTERM（⛔ 不是裸 SIGTERM）", () => {
  const script = [
    `import { registerKindStop } from ${JSON.stringify(path.join(REPO_ROOT, "plugin", "scripts", "driver-runtime.ts"))};`,
    `let got = "<unset>";`,
    `registerKindStop("goal", (by) => { got = by; });`,
    // 第二个监听器只负责把读数打出来（10ms 之后，`got` 早已同步赋值）。
    `process.on("SIGTERM", () => { setTimeout(() => { process.stdout.write(JSON.stringify({ got })); process.exit(0); }, 10); });`,
    `process.kill(process.pid, "SIGTERM");`,
    `setTimeout(() => { process.stdout.write(JSON.stringify({ got })); process.exit(0); }, 2_000);`,
  ].join("\n");
  const r = spawnSync(process.execPath, ["--experimental-strip-types", "--input-type=module", "-e", script], {
    encoding: "utf8",
    timeout: 30_000,
  });
  assert.equal(r.status, 0, `子进程必须正常退出：${r.stderr}`);
  assert.deepEqual(JSON.parse(r.stdout), { got: stopByProcessSignal("SIGTERM") });
});

// ── ⑤ 控制器臂：第一位具名请求胜出；未点名 ⇒ undefined ─────────────────────────────────────────
test("⑤ residentLoopStop：第一位具名请求胜出，未点名 ⇒ stoppedBy() 为 undefined", () => {
  const ctl = residentLoopStop({});
  assert.equal(ctl.stoppedBy(), undefined, "还没人请求 ⇒ undefined（⛔ 不落成空串/unknown）");
  ctl.requestStop();
  assert.equal(ctl.isStopRequested(), true);
  assert.equal(ctl.stoppedBy(), undefined, "未点名的 requestStop ⛔ 不得冒充一个来源");
  // 后来者可补名（先到的是「匿名」，具名请求仍能把它说清楚）——但**已具名**的不被覆盖。
  ctl.requestStop(stopByProcessSignal("SIGTERM"));
  assert.equal(ctl.stoppedBy(), stopByProcessSignal("SIGTERM"));
  ctl.requestStop(STOP_BY_ANCHOR_KIND_STOP);
  assert.equal(ctl.stoppedBy(), stopByProcessSignal("SIGTERM"), "后来的请求 ⛔ 不覆盖第一位的具名来源");
});
