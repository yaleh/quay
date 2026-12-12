// @test-group lowconc
// worker-driver-resident.test.mjs — resident driver loop (selector/heartbeat/liveness/wrapper) + continue/fan-in-merge mechanics. Split from gap-suite-file-split-two-longest.
// SPLIT from worker-driver-resident.test.mjs by gap-suite-split-15-over-30s-test-files — shard 8/8 (5 tests). Shared fixtures: ./helpers/worker-driver-resident-harness.mjs (single source).
// + gap-event-dispatch-wakeup-fallback：EVENT-DISPATCH（四类事件 / burst 去抖 / 重复幂等 / 丢事件 fallback /
//   重启 replay / polling 等价）。追加测试见文件末尾的「dispatch wake」段。

import { test } from "node:test";
import { DRIVER, WORKER_OUTCOME_REL, WORKER_PROCESS_NAME, WORKER_ROUND_REL, __dirname, after, assert, branchHeadSubject, buildContinueWorkerPrompt, computeWorkerRoundRecord, exitedNotLandedAttempts, fs, lastExitedNotLandedReason, makeGitRoot, makeRoot, markNeedsHuman, path, readOutcomeLines, readRoundLines, rmSafe, runGit, spawn, spawnResident, waitFor, writeTaskFile } from "./helpers/worker-driver-resident-harness.mjs";
import {
  DISPATCH_WAKE_EVENTS_REL,
  DISPATCH_WAKE_CURSOR_REL,
  DispatchWakeQueue,
  DispatchWakeObserver,
  appendDispatchWakeEvents,
  readDispatchWakeEvents,
  readDispatchWakeCursor,
  replayDispatchWakeEvents,
  writeDispatchWakeCursor,
} from "../scripts/driver-runtime.ts";
import { RESIDENT_INTERVAL_MS_DEFAULT, computeInFlightTaskDispositions, parseDispatchWakeMode } from "../scripts/worker-driver.ts";

test("B (能取假) — lastExitedNotLandedReason reads mechanical_fan_in (step + reason) ⛔ not generic failure_reason", () => {
  const root = makeRoot("mech-reason");
  const mech = { outcome: "red", step: "merge-develop", reason: "CONFLICT (content): Merge conflict in plugin/scripts/worker-driver.ts" };
  fs.appendFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify({
    ts: new Date().toISOString(), task: "gap-dv", final_state: "exited-not-landed",
    failure_reason: "task status=ready not done", mechanical_fan_in: mech,
  }) + "\n", "utf8");
  const reason = lastExitedNotLandedReason(root, "gap-dv");
  assert.match(reason, /step=merge-develop/, "B: reason leads with the mechanical_fan_in step");
  assert.match(reason, /CONFLICT/, "B: reason carries the conflict marker");
  assert.match(reason, /plugin\/scripts\/worker-driver\.ts/, "B: reason carries the specific conflicting file");
  assert.doesNotMatch(reason, /status=ready not done/, "B: ⛔ not the generic failure_reason");
  // fallback：无 mechanical_fan_in ⇒ 回退 failure_reason（旧行为保留）。
  fs.writeFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify({
    ts: new Date().toISOString(), task: "gap-dv", final_state: "exited-not-landed",
    failure_reason: "worker exited 0 but task did not land (status≠done or leftover worktree)",
  }) + "\n", "utf8");
  assert.match(lastExitedNotLandedReason(root, "gap-dv"), /did not land/, "B: no mechanical_fan_in ⇒ fall back to failure_reason");
});


test("B (能取假, 结构面) — reason 读 mechanical_fan_in（已上收 driver-filters.ts）；A 的 derived 重算逻辑无残留", () => {
  // 读法已上收 driver-filters.ts（gap-needs-human-note-carries-step-verdict：markNeedsHuman 注记与 worker
  // 续做 prompt 共用同一读法）。worker-driver.ts 只 re-export，⛔ 不残留第二份实现。
  const src = fs.readFileSync(path.resolve(__dirname, "..", "scripts", "driver-filters.ts"), "utf8");
  assert.match(src, /formatExitedNotLandedReason/, "B: reason formatting reads mechanical_fan_in");
  assert.match(src, /mechanical_fan_in/, "B: lastExitedNotLandedReason reads the mechanical_fan_in field");
  const wsrc = fs.readFileSync(DRIVER, "utf8");
  // A 已退役（superseded by gap-delivery-inventory-check-time-computation）：⛔ 不残留 derived 重算逻辑
  // （OUTLINE_DOC_REL 常量 / resolveDerivedMergeConflict / DERIVED_CONFLICT_FILES 会引用已删除的 §6 快照 + 退役 flag）。
  assert.doesNotMatch(wsrc, /OUTLINE_DOC_REL/, "A retired: no OUTLINE_DOC_REL import");
  assert.doesNotMatch(wsrc, /resolveDerivedMergeConflict/, "A retired: no derived-recompute resolver");
  assert.doesNotMatch(wsrc, /DERIVED_CONFLICT_FILES/, "A retired: no derived file set");
});

// ── gap-worker-execution-history-index-not-reachable-from-task（B：续做历史 + suite 日志路径）──────
// B 缺口的病根：续做 prompt 只带一句 reason（lastExitedNotLandedReason 只取最后一条）⇒ 重跑 worker 看不到
// 前两次栽在哪、也看不到日志路径。修法：exitedNotLandedAttempts 收集全部尝试；buildContinueWorkerPrompt
// 带前 N 次 (ts,step,reason) 清单 + .quay/fan-in-suite- 绝对路径。


test("B (能取假) — exitedNotLandedAttempts 收集全部尝试（⛔ 只取最后一条 ⇒ 假）", () => {
  const root = makeRoot("history-b");
  const suiteLogName = "fan-in-suite-gap-hb-run2.log";
  fs.writeFileSync(path.join(root, ".quay", suiteLogName), "suite true-cause\n", "utf8");
  fs.appendFileSync(path.join(root, WORKER_OUTCOME_REL), [
    JSON.stringify({ ts: "2026-09-01T03:44:00.000Z", task: "gap-hb", final_state: "exited-not-landed", run_id: "wk-prod-1788218643", session_id: "sess-1", mechanical_fan_in: { outcome: "red", step: "anti-drift", reason: "8 violations", fanInLog: "fan-in-gap-hb-run2.log" } }),
    JSON.stringify({ ts: "2026-09-01T04:21:00.000Z", task: "gap-hb", final_state: "exited-not-landed", run_id: "wk-prod-1788218643", session_id: "sess-2", mechanical_fan_in: { outcome: "red", step: "ac-precheck", reason: "0/3 fail-fast", fanInLog: "fan-in-gap-hb-run2.log" } }),
    JSON.stringify({ ts: "2026-09-01T04:57:00.000Z", task: "gap-hb", final_state: "exited-not-landed", run_id: "wk-prod-1788218643", session_id: "sess-3", mechanical_fan_in: { outcome: "red", step: "suite", reason: "suite red", fanInLog: "fan-in-gap-hb-run2.log", suiteLog: suiteLogName } }),
  ].join("\n") + "\n", "utf8");

  const attempts = exitedNotLandedAttempts(root, "gap-hb");
  assert.equal(attempts.length, 3, "全部 3 次 exited-not-landed 都在清单里（⛔ 只取最后一条 ⇒ 假）");
  assert.deepEqual(attempts.map((a) => a.step), ["anti-drift", "ac-precheck", "suite"], "三次的失败步都在");
  assert.equal(attempts[2].suiteLog, path.join(root, ".quay", suiteLogName), "suite 日志还原成绝对路径");
  assert.equal(attempts[2].runId, "wk-prod-1788218643", "run_id 读数");
  assert.equal(attempts[2].sessionId, "sess-3", "session_id 读数");
  assert.ok(attempts.slice(0, 2).every((a) => a.suiteLog === null), "非 suite 步 suiteLog null（⛔ 误设 ⇒ 假）");
  assert.equal(attempts[0].fanInLog, path.join(root, ".quay", "fan-in-gap-hb-run2.log"), "fan-in 日志还原成绝对路径");
});


test("B (能取假) — buildContinueWorkerPrompt 带前 N 次 (ts,step,reason) 清单 + .quay/fan-in-suite- 绝对路径（在盘）", () => {
  const root = makeRoot("history-prompt");
  const suiteLogName = "fan-in-suite-gap-hp-r9.log";
  fs.writeFileSync(path.join(root, ".quay", suiteLogName), "true cause\n", "utf8");
  const suiteAbs = path.join(root, ".quay", suiteLogName);
  const attempts = [
    { ts: "2026-09-01T03:44:00.000Z", runId: "r", sessionId: "s1", step: "anti-drift", reason: "step=anti-drift: 8 violations", fanInLog: null, suiteLog: null },
    { ts: "2026-09-01T04:57:00.000Z", runId: "r", sessionId: "s2", step: "suite", reason: "step=suite: suite red", fanInLog: null, suiteLog: suiteAbs },
  ];
  const p = buildContinueWorkerPrompt("gap-hp", root, {
    worktreePath: "/wt",
    branchCommits: 1,
    branchHeadSubject: null,
    acChecked: 0,
    acTotal: 3,
    failureReason: "step=suite: suite red",
    attempts,
  });
  assert.match(p, /step=anti-drift: 8 violations/, "清单含第 1 次 (step,reason)（剥掉重复 step= 前缀）");
  assert.match(p, /step=suite: suite red/, "清单含第 2 次 (step,reason)");
  assert.doesNotMatch(p, /step=anti-drift: step=anti-drift/, "⛔ 清单不重复 step= 前缀");
  assert.match(p, /\.quay\/fan-in-suite-/, "含 .quay/fan-in-suite- 字面路径");
  assert.ok(p.includes(suiteAbs), `含 suite 日志绝对路径 ${suiteAbs}`);
  assert.ok(fs.existsSync(suiteAbs), "该路径在盘上存在（AC2 判据）");
});

// ── negative control（gap-driver-test-fixture-json-read-before-write-complete-race AC3）────────────
// 故意制造 "文件存在但最后一行只写了一半" 的中间态（常驻 driver 另一进程正在追加写 JSONL）：旧的
// readFileSync→split→JSON.parse 读法会在半行上报错，新的 readRoundLines/readOutcomeLines 把半行当
// "还没写完" 丢弃、只返回完整行；补完后该行出现（调用方的 waitFor 重轮询即读到）。


test("negative control — torn trailing JSONL line is treated as not-yet-written, then read once completed", (t) => {
  const root = makeRoot("nc-torn-jsonl");
  t.after(() => rmSafe(root));
  const line1 = JSON.stringify({ action: "stop", stop_reason: "pool-empty", in_flight: 0, ts: "2026-09-06T00:00:00Z" });
  const line2 = JSON.stringify({ action: "dispatch", task: "gap-a", in_flight: 1, ts: "2026-09-06T00:00:01Z" });
  const roundFile = path.join(root, WORKER_ROUND_REL);
  const outcomeFile = path.join(root, WORKER_OUTCOME_REL);

  // torn：完整一行 + 第二行只写了开头（另一进程正在追加写入）。
  const torn = '{"action":"dispatch","task":"gap-';
  fs.writeFileSync(roundFile, line1 + "\n" + torn, "utf8");
  fs.writeFileSync(outcomeFile, line1 + "\n" + torn, "utf8");

  // (a) 旧逻辑（split→JSON.parse）在半行上报错——先证负控制非空。
  const naive = (f) => fs.readFileSync(f, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
  assert.throws(() => naive(roundFile), "old readRoundLines throws on a torn trailing line");
  assert.throws(() => naive(outcomeFile), "old readOutcomeLines throws on a torn trailing line");

  // (b) 新逻辑把半行当 "还没写完" 丢弃，只返回完整行，不抛错。
  assert.deepEqual(readRoundLines(root).map((r) => r.action), ["stop"], "readRoundLines returns only the complete line");
  assert.deepEqual(readOutcomeLines(root).map((r) => r.action), ["stop"], "readOutcomeLines returns only the complete line");

  // (c) 补完该行后，调用方重轮询即可读到——半行不是被永久吞掉，只是 "还没写完"。
  fs.writeFileSync(roundFile, line1 + "\n" + line2, "utf8");
  assert.deepEqual(readRoundLines(root).map((r) => r.action), ["stop", "dispatch"], "completed line now read");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-event-dispatch-wakeup-fallback：EVENT-DISPATCH（四类事件 / burst 去抖 / 重复幂等 / 丢事件 fallback
// / 重启 replay / polling 等价）。
//
// 判据全部落在**真实载体**上（硬规则 4 推论三）：驱动是真实常驻子进程（spawnResident），状态变化是真实
// `tasks/*.md` 写入，事件读数读 carrier 与 round 记录的 `dispatch_wake`。⛔ 不塞假队列、⛔ 不 mock 时钟。
// 「丢事件」用的是真实成因：状态变化发生在这套 event 生产者**看不见**的通道（一个 .json 开关），而不是
// 人为把一个事件从队列里删掉——后者只证明「删得掉」，不证明 fallback 会接住。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

function writeWakeTask(root, id, status, deps = []) {
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "tasks", `${id}.md`),
    `---\nid: ${id}\nstatus: ${status}\ndepends_on: [${deps.join(", ")}]\n---\n\n## Proposal\n\nbody\n`,
    "utf8",
  );
}

/** 三个真实注入命令（⭐ splitArgs 按空白切 ⇒ 脚本体写进文件，argv 里只有无空格路径）：
 *   pool     读 `tasks/*.md` 的 `status: ready`（gate 文件不存在时返回空池——event 生产者看不见这个
 *            开关，正是「丢事件」的真实形态）；
 *   selector 取第一个 ready id（与 pool 的候选一致）；
 *   worker   把第一个 ready 任务翻成 done（真实落地，⛔ 不是 claimed 文件那类影子状态）。 */
function wakeFixtures(root, { gateFile = null } = {}) {
  const tasks = path.join(root, "tasks");
  fs.mkdirSync(tasks, { recursive: true });
  const readyFilter = "ids=fs.readdirSync(dir).filter(function(f){return f.slice(-3)==='.md';}).map(function(f){return f.slice(0,-3);}).filter(function(id){try{return /^status:\\s*ready\\b/m.test(fs.readFileSync(path.join(dir,id+'.md'),'utf8'));}catch(e){return false;}});";
  const pool = path.join(root, "wake-pool.cjs");
  fs.writeFileSync(pool, [
    "const fs=require('fs');const path=require('path');",
    "const dir=process.argv[2];const gate=process.argv[3]||'';",
    "let ids=[];",
    "const gated=gate!==''&&!fs.existsSync(gate);",
    "if(!gated){try{" + readyFilter + "}catch(e){}}",
    "process.stdout.write(JSON.stringify({ready:ids,pool:ids.length}));",
  ].join("\n"), "utf8");
  const selector = path.join(root, "wake-selector.cjs");
  fs.writeFileSync(selector, [
    "const fs=require('fs');const path=require('path');",
    "const dir=process.argv[2];",
    "let ids=[];try{" + readyFilter + "}catch(e){}",
    "process.stdout.write((ids[0]||'none')+' pick\\n');",
  ].join("\n"), "utf8");
  const worker = path.join(root, "wake-worker.cjs");
  fs.writeFileSync(worker, [
    "const fs=require('fs');const path=require('path');",
    "const dir=process.argv[2];",
    "setTimeout(function(){",
    "  let files=[];try{files=fs.readdirSync(dir).filter(function(f){return f.slice(-3)==='.md';});}catch(e){}",
    "  for(const f of files){const p=path.join(dir,f);let t;try{t=fs.readFileSync(p,'utf8');}catch(e){continue;}",
    "    if(/^status:\\s*ready\\b/m.test(t)){fs.writeFileSync(p,t.replace(/^status: ready$/m,'status: done'));break;}}",
    "},120);",
  ].join("\n"), "utf8");
  return {
    tasks,
    poolArgv: gateFile ? `node ${pool} ${tasks} ${gateFile}` : `node ${pool} ${tasks}`,
    selectorArgv: `node ${selector} ${tasks}`,
    workerArgv: `node ${worker} ${tasks}`,
  };
}

function wakeDriverArgs(fx, { intervalMs, mode = "event", debounceMs = 50 }) {
  return [
    "--ready-pool-cmd", fx.poolArgv,
    "--selector-cmd", fx.selectorArgv,
    "--worker-cmd-exact", fx.workerArgv,
    "--resource-gate-cmd", "node -e process.exit(0)",
    "--concurrency", "1",
    "--interval", String(intervalMs),
    "--dispatch-wake-mode", mode,
    "--dispatch-wake-debounce-ms", String(debounceMs),
  ];
}

function dispatchRounds(root) {
  return readRoundLines(root).filter((r) => r.action === "dispatch");
}

function pct(values, p) {
  const s = [...values].sort((a, b) => a - b);
  if (s.length === 0) return null;
  return s[Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1))];
}

test("AC1/AC3 (pure, 能取假) — carrier 单调 seq + torn 尾行/重复 eventId 幂等 + burst 去抖（重复事件不延长静默窗）", () => {
  const root = makeRoot("wake-carrier");
  const eventsFile = path.join(root, DISPATCH_WAKE_EVENTS_REL);

  // 单调 seq：同一 writer 连续两次追加 ⇒ seq 严格递增；eventId 不同。
  const first = appendDispatchWakeEvents(root, [{ class: "task-status", task: "gap-c", detail: "todo->ready" }], { nowMs: Date.parse("2026-12-11T00:00:00Z") });
  const second = appendDispatchWakeEvents(root, [{ class: "slot-release", task: "gap-c" }], { nowMs: Date.parse("2026-12-11T00:00:01Z") });
  assert.equal(first.length, 1);
  assert.equal(second[0].seq, first[0].seq + 1, "seq 单调递增");
  assert.notEqual(first[0].eventId, second[0].eventId, "eventId 唯一");

  // torn 尾行 = 「还没写完」，⛔ 不是事件（且占住它自己的行号：下一个事件接在它【之后】）。
  fs.appendFileSync(eventsFile, '{"eventId":"torn-1","seq":3,"class":"task-status",', "utf8");
  assert.equal(readDispatchWakeEvents(root).length, 2, "torn 尾行不计");
  const completed = appendDispatchWakeEvents(root, [{ class: "touches-release", task: "gap-c" }]);
  assert.equal(completed[0].line, 4, "torn 片段占第 3 行（追加前补换行结束它）⇒ 新事件是第 4 行");
  assert.equal(readDispatchWakeEvents(root).length, 3, "补换行后新事件可读；torn 片段作为不可解析行被跳过");

  // 重复 eventId（同一物理行写两遍）= 幂等：只保留第一次。
  const dupLine = JSON.stringify({ eventId: "dup-1", seq: 99, ts: "2026-12-11T00:00:02Z", class: "dep-complete", task: "gap-c", detail: "" });
  fs.appendFileSync(eventsFile, dupLine + "\n" + dupLine + "\n", "utf8");
  assert.equal(readDispatchWakeEvents(root).filter((e) => e.eventId === "dup-1").length, 1, "重复 eventId 只计一次");

  // 队列：burst 合并 + 重复不延长静默窗 + maxDelay 上限。
  const q = new DispatchWakeQueue({ coalesceMs: 100, maxDelayMs: 400 });
  const e1 = first[0];
  const e2 = second[0];
  q.ingest([e1], 1000);
  assert.equal(q.isDue(1050), false, "静默窗未满不醒");
  q.ingest([e2], 1080);
  assert.equal(q.isDue(1150), false, "新事件重置静默窗");
  q.ingest([e1], 1150); // 重复：⛔ 不得延长静默窗
  assert.equal(q.duplicateTotal, 1, "重复计入 duplicates");
  assert.equal(q.isDue(1180), true, "1080+100=1180 ⇒ 到点即 due（重复事件没有把它推到 1250）");
  const drained = q.drain();
  assert.deepEqual(drained.events.map((e) => e.class), ["task-status", "slot-release"], "burst 合并成一次唤醒、按行号排序");
  assert.equal(drained.classes["task-status"], 1);
  assert.deepEqual(drained.tasks, ["gap-c"]);
  assert.equal(q.size, 0, "drain 后无 pending");

  const q2 = new DispatchWakeQueue({ coalesceMs: 100, maxDelayMs: 300 });
  const a = appendDispatchWakeEvents(root, [{ class: "task-status", task: "gap-d" }]);
  const b = appendDispatchWakeEvents(root, [{ class: "task-status", task: "gap-e" }]);
  const c = appendDispatchWakeEvents(root, [{ class: "task-status", task: "gap-f" }]);
  q2.ingest([a[0]], 1000);
  q2.ingest([b[0]], 1150);
  q2.ingest([c[0]], 1250);
  assert.equal(q2.isDue(1290), false, "静默窗未满（1250+100）");
  assert.equal(q2.isDue(1300), true, "maxDelayMs 300 从首个 pending(1000) 起算 ⇒ 持续 burst 也必须醒");
});

test("AC1 (pure, 能取假) — DispatchWakeObserver 从**真实 store 迁移**产出 task-status + dep-complete；seed 静默；unavailable ≠ 没有事件", () => {
  const root = makeRoot("wake-observer");
  writeWakeTask(root, "gap-obs-a", "ready");
  writeWakeTask(root, "gap-obs-b", "ready", ["gap-obs-a", "gap-obs-x"]);
  const emitted = [];
  const obs = new DispatchWakeObserver(root, { onEmit: (e) => emitted.push(...e) });
  assert.deepEqual(obs.refresh(), [], "首次扫描 = 基线，静默（重启不是状态变化）");
  assert.deepEqual(obs.refresh(), [], "无迁移 ⇒ 无事件（⛔ 把已存状态当新事件）");

  writeWakeTask(root, "gap-obs-a", "done");
  const ev = obs.refresh();
  assert.ok(ev.some((e) => e.class === "task-status" && e.task === "gap-obs-a" && /ready->done/.test(e.detail)), "task-status 带真实迁移");
  assert.ok(ev.some((e) => e.class === "dep-complete" && e.task === "gap-obs-b"), "done 迁移 ⇒ 对 dependent 发 dep-complete");
  assert.equal(ev.filter((e) => e.class === "dep-complete").length, 1, "⛔ 无 dependent 的任务不产生 dep-complete");

  writeWakeTask(root, "gap-obs-b", "needs-human", ["gap-obs-a", "gap-obs-x"]);
  const ev2 = obs.refresh();
  assert.deepEqual(ev2.map((e) => `${e.class}:${e.task}`), ["task-status:gap-obs-b"], "非 done 迁移只发 task-status");

  // 三态：tasks/ 不存在 ⇒ unavailable（⛔ 与「看着但没事件」同形）。
  // ⚠️ 用一个 makeRoot 下的**不存在子目录**而不是 mkdtempSync：tmp-leak-pairing/test-isolation 两个
  // 检查器要求每个 mkdtemp 结果都有可识别的配对清理，这里不需要另一个临时根。
  const bareRoot = makeRoot("wake-bare");
  const bare = path.join(bareRoot, "no-tasks-here");
  const obs2 = new DispatchWakeObserver(bare, { onEmit: () => {} });
  assert.equal(obs2.reading().state, "unavailable", "not-started 不是 watching");
  const reading = obs2.start();
  assert.equal(reading.state, "unavailable", "无法 watch ⇒ unavailable，⛔ 不冒充 watching");
  assert.match(String(reading.reason), /watch-start-failed|watch-error/);
  obs2.stop();
  rmSafe(bareRoot);
  rmSafe(root);
});

test("AC1/AC2 (e2e) — event 模式下**真实 task-status 变化**在 60s fallback 之间唤醒派发（≤5s），slot-release/touches-release 进 carrier；polling 对照不唤醒", async (t) => {
  const root = makeRoot("wake-event-e2e");
  const fx = wakeFixtures(root);
  const drv = spawnResident(root, wakeDriverArgs(fx, { intervalMs: 60000 }));
  t.after(() => drv.stop());
  t.after(() => rmSafe(root));

  await waitFor(() => readRoundLines(root).length >= 1, 20000);
  const latencies = [];
  let lastDispatchRound = 0;
  for (const id of ["gap-wake-a", "gap-wake-b", "gap-wake-c"]) {
    // 先等驱动真的**进入无效可派发的等待**（本轮之后新写出的 pool-empty wait 轮），再让上一 worker 的
    // slot-release/touches-release 事件被这一觉吃掉（300ms）——否则它们会与新状态变化合并，本轮的时延
    // 样本会被前一次 drain 清空。
    await waitFor(() => readRoundLines(root).some((r) => r.action === "wait" && r.round > lastDispatchRound), 20000, 10);
    await new Promise((r) => setTimeout(r, 300));
    const t0 = Date.now();
    writeWakeTask(root, id, "ready"); // 真实 store 状态变化（todo/absent -> ready）
    const dispatched = await waitFor(
      () => dispatchRounds(root).some((r) => (r.in_flight_tasks || []).includes(id) && r.round > lastDispatchRound),
      15000,
      10,
    );
    assert.ok(dispatched, `${id}: 事件唤醒后派发了（⛔ 60s 轮询不可能在这个窗口内发生）`);
    latencies.push(Date.now() - t0);
    const dr = dispatchRounds(root).find((r) => (r.in_flight_tasks || []).includes(id));
    lastDispatchRound = dr ? dr.round : lastDispatchRound;
    await waitFor(() => readOutcomeLines(root).some((o) => o.task === id), 15000);
  }
  for (const ms of latencies) assert.ok(ms < 5000, `槽释放/状态变化 → 派发 ≤5s（实测 ${ms}ms）`);

  // 四类事件中会话侧两类：worker 终态 ⇒ slot-release + touches-release 进 carrier。
  const events = readDispatchWakeEvents(root);
  const classes = new Set(events.map((e) => e.class));
  assert.ok(classes.has("task-status"), "task-status 进 carrier");
  assert.ok(classes.has("slot-release"), "slot-release 进 carrier");
  assert.ok(classes.has("touches-release"), "touches-release 进 carrier");
  assert.ok(events.some((e) => e.class === "task-status" && e.task === "gap-wake-a" && /->ready/.test(e.detail)));

  // AC2：round 记录的 dispatch_wake 是本机制的生产可观测载体；P50≤5s / P95≤15s。
  const withWake = dispatchRounds(root).map((r) => r.dispatch_wake).filter(Boolean);
  assert.ok(withWake.length >= 1, "dispatch 轮带 dispatch_wake 读数");
  assert.equal(withWake[0].mode, "event");
  assert.equal(withWake[0].observer.state, "watching", "observer 真在 watch（⛔ 不是 unavailable 的静默降级）");
  assert.match(String(withWake[0].observer.watchedDir), /tasks$/);
  const measured = withWake.flatMap((w) => w.latencies_ms || []);
  assert.ok(measured.length >= 3, `逐事件时延样本 ≥3（实测 ${measured.length}）`);
  assert.ok(pct(measured, 50) <= 5000, `P50 ≤5s（实测 ${pct(measured, 50)}ms）`);
  assert.ok(pct(measured, 95) <= 15000, `P95 ≤15s（实测 ${pct(measured, 95)}ms）`);
  assert.ok(withWake.some((w) => w.wake_count_total >= 1), "至少一次派发由事件唤醒驱动");

  // 负控制（能取假）：同一真实状态变化 + polling 模式 + 同一 60s 间隔 ⇒ 3s 内**不**派发，且
  // dispatch_wake 恒为 null（polling ≠ 「event 模式零事件」，硬规则 3b）。
  const root2 = makeRoot("wake-poll-ctl");
  const fx2 = wakeFixtures(root2);
  const drv2 = spawnResident(root2, wakeDriverArgs(fx2, { intervalMs: 60000, mode: "polling" }));
  t.after(() => drv2.stop());
  t.after(() => rmSafe(root2));
  await waitFor(() => readRoundLines(root2).length >= 1, 20000);
  writeWakeTask(root2, "gap-wake-a", "ready");
  await new Promise((r) => setTimeout(r, 3000));
  assert.equal(dispatchRounds(root2).length, 0, "polling 模式不会被事件唤醒（⛔ 否则上面的 <5s 不是事件做到的）");
  assert.equal(readDispatchWakeEvents(root2).length, 0, "polling 模式不装事件生产者（⛔ 不写死事件）");
  const rounds2 = readRoundLines(root2);
  assert.ok(rounds2.length >= 1);
  for (const r of rounds2) assert.equal(r.dispatch_wake, null, "polling ⇒ dispatch_wake 三态里的 null");
});

test("AC3 (e2e, 能取假) — 全部 wake 事件都丢了：fallback 在一个 interval 内派发且**只派一次**；间隔未被延长", async (t) => {
  // 「丢事件」的真实形态：任务从一开始就 ready，但池被一个 event 生产者**看不见**的开关（enable.json）
  // 关着——状态变化只发生在那个通道 ⇒ 没有任何 task-status 事件，唯一能派发的是有界轮询。
  const root = makeRoot("wake-fallback");
  const gate = path.join(root, "enable.json");
  const fx = wakeFixtures(root, { gateFile: gate });
  writeWakeTask(root, "gap-fb-a", "ready");
  const INTERVAL = 4000;
  const drv = spawnResident(root, wakeDriverArgs(fx, { intervalMs: INTERVAL }));
  t.after(() => drv.stop());
  t.after(() => rmSafe(root));

  await waitFor(() => readRoundLines(root).length >= 1, 20000);
  assert.equal(dispatchRounds(root).length, 0, "闸关着 ⇒ 无候选");
  const t0 = Date.now();
  fs.writeFileSync(gate, "1", "utf8");
  await waitFor(() => dispatchRounds(root).length >= 1, 20000, 10);
  const elapsed = Date.now() - t0;
  assert.ok(elapsed <= INTERVAL + 5000, `fallback 在一个 interval(+5s 余量)内派发（实测 ${elapsed}ms，interval=${INTERVAL}ms）`);
  // 有界：生产缺省 RESIDENT_INTERVAL_MS_DEFAULT 下 ⇒ ≤ 缺省+5s，即满足 AC 的 ≤55s。
  assert.ok(RESIDENT_INTERVAL_MS_DEFAULT + 5000 <= 55000, `缺省 cadence 下界 ≤55s（缺省 ${RESIDENT_INTERVAL_MS_DEFAULT}ms）`);

  // 只派一次：worker 把任务翻 done ⇒ 池里不再有它。
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(dispatchRounds(root).length, 1, "fallback 只派一次（⛔ 双派）");
  const r = dispatchRounds(root)[0];
  assert.ok(r.dispatch_wake, "fallback 轮也带读数");
  assert.ok(r.dispatch_wake.fallback_count_total >= 1, "这一次派发由轮询兜底驱动（fallback_count>0）");
  // 事件面确实**没看见**这次状态变化（否则「丢事件」只是白说）：carrier 里没有该任务「变成 ready」
  // 的那条 task-status。它后面变成 done 的迁移会被看见（worker 自己写的），那不在本判据的覆盖面内。
  assert.equal(
    readDispatchWakeEvents(root).filter((e) => e.class === "task-status" && e.task === "gap-fb-a" && /->ready/.test(e.detail)).length,
    0,
    "该变化不在事件覆盖面内（丢事件）",
  );
});

test("AC1 (e2e) — 重启 replay：cursor 之后的事件让第一觉立刻醒（60s interval 下不睡满）；cursor 已消费 ⇒ 不醒", async (t) => {
  const makeArm = (tag, consumed) => {
    const root = makeRoot(tag);
    writeWakeTask(root, "gap-replay-a", "todo");
    // 上一进程在退出前写下的一个真实事件（task-status），但没来得及消费。
    const written = appendDispatchWakeEvents(root, [{ class: "task-status", task: "gap-replay-a", detail: "ready->todo" }]);
    writeDispatchWakeCursor(root, { consumed });
    return { root, line: written[0].line };
  };

  // replay 臂：cursor=0 ⇒ 启动即 ingest 该事件 ⇒ 第一觉不睡满 60s 就醒（wake_count 增、round 数 >1）。
  const armA = makeArm("wake-replay-yes", 0);
  const fxA = wakeFixtures(armA.root);
  const drvA = spawnResident(armA.root, wakeDriverArgs(fxA, { intervalMs: 60000 }));
  t.after(() => drvA.stop());
  t.after(() => rmSafe(armA.root));
  const replayed = await waitFor(
    () => readRoundLines(armA.root).some((r) => r.dispatch_wake && r.dispatch_wake.replayed_events >= 1 && r.dispatch_wake.wake_count_total >= 1),
    20000,
    10,
  );
  assert.ok(replayed, "replay 事件被 ingest 并唤醒（round 记录 replayed_events/wake_count）");
  const replayRound = readRoundLines(armA.root).find((r) => r.dispatch_wake && r.dispatch_wake.wake_count_total >= 1);
  assert.equal(replayRound.dispatch_wake.fallback_count_total, 0, "这一次不是轮询兜底");
  assert.ok(replayRound.dispatch_wake.cursor_consumed >= armA.line, "消费游标推进到已 drain 的行");

  // 对照臂：cursor 已消费同一条事件 ⇒ 无 replay ⇒ 60s interval 下 3s 内只有 1 轮（在睡）。
  const armB = makeArm("wake-replay-no", 1);
  const fxB = wakeFixtures(armB.root);
  const drvB = spawnResident(armB.root, wakeDriverArgs(fxB, { intervalMs: 60000 }));
  t.after(() => drvB.stop());
  t.after(() => rmSafe(armB.root));
  await waitFor(() => readRoundLines(armB.root).length >= 1, 20000);
  await new Promise((r) => setTimeout(r, 3000));
  const roundsB = readRoundLines(armB.root);
  assert.equal(roundsB.length, 1, `已消费的事件不重放（3s 内应只有 1 轮，实测 ${roundsB.length}）`);
  assert.equal(roundsB[0].dispatch_wake.replayed_events, 0);
  assert.equal(roundsB[0].dispatch_wake.wake_count_total, 0);
});

test("AC4 (e2e) — 同一条 trace 上 event 模式与 polling-only 的 selected/blocked/dispatch 决策 100% 等价（只有时间戳可以更早）", async (t) => {
  // 同一条真实 trace：任务 a 一开始就 ready；a 落地后创建任务 b。两种模式跑同一序列，比较决策序列。
  const run = async (tag, args, isEvent) => {
    const root = makeRoot(tag);
    const fx = wakeFixtures(root);
    writeWakeTask(root, "gap-eq-a", "ready");
    const drv = spawnResident(root, wakeDriverArgs(fx, args));
    t.after(() => drv.stop());
    t.after(() => rmSafe(root));
    await waitFor(() => readOutcomeLines(root).some((o) => o.task === "gap-eq-a"), 30000);
    // 先让两个臂都走到「池空 ⇒ 等待」的 `wait` 决策，再从同一状态创建 b（否则 b 会在 a 收尾的同一轮
    // 被看见，两臂都压根没有 blocked 决策可比较）。
    await waitFor(() => readRoundLines(root).some((r) => r.action === "wait" && /pool-empty/.test(r.stop_reason || "")), 20000, 10);
    writeWakeTask(root, "gap-eq-b", "ready"); // 第二个真实 store 状态变化
    await waitFor(() => readOutcomeLines(root).some((o) => o.task === "gap-eq-b"), 30000);
    // 决策序列 = 每个非 error round 的 (dispatch:task | wait:reason-class)，合并连续重复项。
    const seq = [];
    for (const r of readRoundLines(root)) {
      if (r.action === "error") seq.push(`error:${r.error_step}`);
      else if (r.action === "dispatch") seq.push(`dispatch:${(r.in_flight_tasks || [])[0] ?? "?"}`);
      else if (r.action === "wait") seq.push(/pool-empty/.test(r.stop_reason || "") ? "wait:pool-empty" : `wait:${(r.stop_reason || "").split(" ")[0]}`);
    }
    const collapsed = seq.filter((x, i) => i === 0 || x !== seq[i - 1]);
    const dispatched = readOutcomeLines(root).map((o) => o.task);
    return { root, collapsed, dispatched, isEvent, rounds: readRoundLines(root) };
  };

  const poll = await run("wake-eq-poll", { intervalMs: 1200, mode: "polling" }, false);
  const event = await run("wake-eq-event", { intervalMs: 60000, mode: "event" }, true);

  assert.deepEqual(poll.dispatched, ["gap-eq-a", "gap-eq-b"], "polling 对照的派发序列");
  assert.deepEqual(event.dispatched, poll.dispatched, "event 模式的 selected+dispatch 序列与 polling 逐字相同");
  assert.deepEqual(event.collapsed, poll.collapsed, "blocked 决策序列（合并连续重复后）与 polling 逐字相同");
  assert.ok(poll.collapsed.includes("wait:pool-empty"), "对照臂确有「池空被阻塞」的决策（⛔ 序列恰好一致的空集）");
  // 只有时间戳更早：event 臂的 b 派发发生在 poll 臂的 interval 之内（polling 臂不可能早于它的下一个 tick）。
  const eventB = event.rounds.find((r) => r.action === "dispatch" && (r.in_flight_tasks || []).includes("gap-eq-b"));
  assert.ok(eventB && eventB.dispatch_wake && eventB.dispatch_wake.wake_count_total >= 1, "event 臂的第二次派发由事件唤醒");
  assert.equal(parseDispatchWakeMode("event"), "event");
  assert.equal(parseDispatchWakeMode(undefined), "polling", "缺省必须是 polling（生产默认）");
  assert.equal(parseDispatchWakeMode("bogus"), "polling", "非法取值也回落 polling（⛔ 不因拼写切生产默认）");
});

// ── gap-meta-computeworkerroundaction：在飞任务的【归宿】读数 ────────────────────────────────────
// 缺陷：`in_flight` 是在 `ready-pool-check` **之前**减掉的，所以一条 store 里 ready、无阻塞依赖的任务
// 只要被在飞集占住就永远不会被重新选中，而 round 载体没有任何字段说明「为什么它这一轮没被派」——
// 「被占着不派」与「池里没活」在载体上同形（硬规则 3b / C29：枚举了，未处置）。本组把三件事钉住：
//   ① 纯判定的三态互不同形（读不出 ≠ 可派 ≠ 不可派）；
//   ② 载体字段的 null（没跑该步）≠ []（跑过且无在飞）；
//   ③ 真实常驻环（真 git worktree + 真存活进程）把「占着不派」写成一条可读事实。

test("gap-meta-computeworkerroundaction (pure) — 在飞归宿三态互不同形（读不出 ⛔ 不冒充「可派」）", () => {
  const facts = {
    "gap-disp-ready": { status: "ready", blockingDeps: [] },
    "gap-disp-done": { status: "done", blockingDeps: [] },
    "gap-disp-blocked": { status: "ready", blockingDeps: ["gap-disp-done"] },
  };
  const got = computeInFlightTaskDispositions(
    ["gap-disp-ready", "gap-disp-done", "gap-disp-blocked", "gap-disp-unreadable"],
    (id) => facts[id] ?? null,
  );
  const by = Object.fromEntries(got.map((d) => [d.task, d]));
  assert.equal(by["gap-disp-ready"].disposition, "held-in-flight-dispatchable", "ready + 无阻塞依赖 ⇒ 被占住的是【本来可派】的工作");
  assert.match(by["gap-disp-ready"].reason, /ready/, "理由自解释：点名 store status");
  assert.match(by["gap-disp-ready"].reason, /in-flight set|subtracted/, "理由点名【在飞集把它减掉了】这一个成因");
  assert.equal(by["gap-disp-done"].disposition, "held-in-flight-not-dispatchable", "status≠ready ⇒ 释放也不可派（⛔ 与上面同形）");
  assert.equal(by["gap-disp-blocked"].disposition, "held-in-flight-not-dispatchable", "ready 但仍有阻塞依赖 ⇒ 不可派");
  assert.match(by["gap-disp-blocked"].reason, /blocking depends_on/, "阻塞成因在理由里可见");
  assert.equal(by["gap-disp-unreadable"].disposition, "not-evaluated", "读不出 ⇒ 未评估（硬规则 3b：⛔ 不冒充 dispatchable）");
  assert.notEqual(by["gap-disp-unreadable"].reason, by["gap-disp-ready"].reason, "未评估的理由与可派的理由不同形");
  for (const d of got) assert.ok(d.reason.trim().length >= 8, `每条理由都非空且自解释：${JSON.stringify(d)}`);

  // 同一 task 在 in_flight_tasks 里重复出现（running + coldInflight 各一次）⇒ 只记一条归宿。
  const dup = computeInFlightTaskDispositions(["gap-disp-ready", "gap-disp-ready"], () => facts["gap-disp-ready"]);
  assert.equal(dup.length, 1, "归宿是「这个任务此刻被占住的性质」，不是「被占住几次」");

  // 取假对照组：注入方抛错也必须落到 not-evaluated（⛔ 不许被 try 之外的默认值吞成 dispatchable）。
  const threw = computeInFlightTaskDispositions(["gap-disp-boom"], () => { throw new Error("store unreadable"); });
  assert.equal(threw[0].disposition, "not-evaluated", "读抛错 = 没查成（硬规则 3b）");
});

test("gap-meta-computeworkerroundaction (pure) — 载体字段 null（没跑该步）≠ []（跑过且无在飞）", () => {
  const base = {
    round: 1, runId: "wk-prod-x", pid: 42, at: "2026-12-12T00:00:00.000Z",
    action: "wait", inFlight: 0, pool: 0, stopReason: "pool-empty (no dispatchable candidate in the ready pool)",
    coldStartInflight: [],
  };
  const ranEmpty = computeWorkerRoundRecord({ ...base, inFlightTaskDispositions: [] });
  assert.deepEqual(ranEmpty.in_flight_task_dispositions, [], "跑过且本轮无在飞 ⇒ []");
  const notRun = computeWorkerRoundRecord(base);
  assert.equal(notRun.in_flight_task_dispositions, null, "没跑该步 ⇒ null（⛔ 不得与 [] 同形）");
  const one = computeWorkerRoundRecord({
    ...base,
    inFlightTaskDispositions: [{ task: "gap-x", disposition: "held-in-flight-dispatchable", reason: "store status=ready with no blocking depends_on" }],
  });
  assert.equal(one.in_flight_task_dispositions.length, 1);
  assert.equal(one.in_flight_task_dispositions[0].task, "gap-x", "逐任务条目原样进载体（⛔ 被压成计数）");
});

test("gap-meta-computeworkerroundaction (e2e) — 一条 store-ready、被在飞集占住的任务在 round 载体上留下归宿（⛔ 与「池里没活」同形）", async (t) => {
  const root = makeGitRoot("inflight-disposition");
  const taskId = "gap-held-ready";
  // 真任务文件：status=ready 且无 depends_on ⇒ 若没被占住，它本来会被派。
  writeTaskFile(root, taskId, "ready");
  runGit(root, ["branch", "develop"]); // readTaskStatus 读 develop ref；develop 指到含该任务文件的 commit
  const wtPath = path.join(root, "..", `wt-${path.basename(root)}`);
  // ⚠️ 顺序承重（同 s04 的两条注释）：先 drv.stop 再删目录，否则驱动与 rmSync 赛跑 ⇒ after 链被跳过 ⇒ 驱动泄漏。
  let drv = null;
  t.after(async () => { if (drv) await drv.stop(); });
  t.after(() => {
    try { runGit(root, ["worktree", "remove", "--force", wtPath]); } catch { /* best-effort */ }
    rmSafe(root);
    rmSafe(wtPath);
  });
  runGit(root, ["worktree", "add", "-q", "-b", `task/${taskId}`, wtPath]);
  // 存活 worker（cmdline 含 worker 名 + task id）⇒ enumerateColdStartInflight 把它算作冷启动在飞。
  const fake = spawn(process.execPath, ["-e", "setTimeout(()=>{},60000)", WORKER_PROCESS_NAME, taskId], { stdio: "ignore" });
  t.after(() => { try { fake.kill("SIGKILL"); } catch { /* gone */ } });
  await new Promise((r) => setTimeout(r, 100)); // 让 /proc/<pid>/cmdline 可读

  drv = spawnResident(root, [
    "--ready-pool-cmd", "node -e console.log(JSON.stringify({ready:[],pool:0}))",
    "--selector-cmd", "node -e console.log('gap-a\\x20pick')",
    "--resource-gate-cmd", "node -e process.exit(0)",
    "--worker-cmd-exact", "node -e process.exit(0)",
    "--interval", "20",
  ]);

  await waitFor(
    () => readRoundLines(root).some((r) => Array.isArray(r.in_flight_task_dispositions) && r.in_flight_task_dispositions.some((d) => d && d.task === taskId)),
    30000,
  );
  const rounds = readRoundLines(root);
  const row = rounds.find((r) => Array.isArray(r.in_flight_task_dispositions) && r.in_flight_task_dispositions.some((d) => d && d.task === taskId));
  assert.ok(row, `round 载体带上在飞任务的归宿（⛔ 只有 in_flight_tasks 的 id 清单还不够）`);
  const entry = row.in_flight_task_dispositions.find((d) => d.task === taskId);
  assert.equal(entry.disposition, "held-in-flight-dispatchable", "真实环里这条 ready 任务被占住时留下的是【本来可派】的归宿");
  assert.ok(typeof entry.reason === "string" && entry.reason.trim().length >= 8, "reason 非空（载体消费者无需回放整轮）");
  assert.ok(Array.isArray(row.in_flight_tasks) && row.in_flight_tasks.includes(taskId), "id 清单与归宿字段并列（两者回答不同问题）");
  // 取假对照组：本轮同时报 pool-empty —— 这正是修前唯一可读到的那句话。现在「被占住」与「池里没活」
  // 在同一行记录里【不同形】，缺的只是 dispositions（旧载体没有该键）。
  assert.match(String(row.stop_reason), /pool-empty/, "本轮 stop_reason 仍是 pool-empty（对照组）");
  const preFixShape = { ...row };
  delete preFixShape.in_flight_task_dispositions;
  assert.equal(preFixShape.in_flight_task_dispositions, undefined, "修前的载体形态：只有 pool-empty + id 清单，没有任何归宿信息");
});
