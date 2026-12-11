// @test-group serial
// driver-runtime.test.mjs — AC151 (tasks/gap-ac151-two-level-driver-layer-landing): the two-level
// layering (Layer 0 driver-runtime + Layer 1a task-processing / Layer 1b routine) + the supervisor
// ported from promotion-driver-launch.sh (bash) into TS.
//
//   AC1 (两级分层落地): Layer 0 (driver-runtime) owns supervisor/loop/stopCondition/heartbeat/
//     controlPlane/notify/profile/ResultVocab; Layer 1a owns source/filters/select/act/verify/outcome;
//     Layer 1b owns routines/schedule/collect/report. promotion/worker inherit 0+1a (identity,
//     ⛔ 非平行副本). Falsifiable: ① manager-kind (1b) 被骨架强制实现空的候选池/选择/verify 三段 ⇒ 假
//     （1b 的 RoutineSpec 不引用 1a 的 source/select/verify）；② 1b 重实现 Layer 0 循环/心跳/判停 ⇒ 假
//     （1b 的 schedule 复用 routine-scheduler isDue 同一函数身份，report 经 Layer 0 notify）。
//   AC2 (supervisor 港进 TS): 8 张 registry 表 → DRIVER_KINDS 单一数据表；run_supervisor → 可单测的
//     runSupervisor；status/liveness/start/stop/drain 变成可直接 import 的纯函数/IO 函数。Falsifiable:
//     supervisor 逻辑仍在 bash .sh 里 ⇒ 假。
//
// Run: scripts/test.sh plugin/test/driver-runtime.test.mjs

// SPLIT from driver-runtime-s07.test.mjs by gap-suite-split-15-over-30s-test-files — shard 2 of 2 for
// driver-runtime-s07 (carries the AC1/AC2 (gap-driver-start-false-confirms) readiness-marker test).
// Shared fixtures: ./helpers/driver-runtime-harness.mjs (single source; ⛔ no fixture code copied in).

import { test } from "node:test";
import { KNOWN_KINDS, NEVER_RESIDENT_DRIVER, READY_AFTER_DRIVER, assert, driverPidIsReadinessMarker, fs, makeRootWithDriver, path, readPid, run } from "./helpers/driver-runtime-harness.mjs";
// gap-selector-fastpath-deterministic-replay: the fast-path decision / canonical-root / replay surface.
// 直接 import SUT（与 harness 同一份模块实例；⛔ 不在测试里复制判定逻辑）。
import {
  consumeForcedOverride,
  readLatestForcedOverride,
  replaySelectorFastPath,
  resolveSelectorRoot,
  runSelectorWorker,
  selectorFastPathDecision,
  selectorFastPathEnabled,
} from "../scripts/driver-runtime.ts";
import fsx from "node:fs";
import os from "node:os";
import pathx from "node:path";
import { spawnSync } from "node:child_process";

test("AC1/AC2 (gap-driver-start-false-confirms) — 未进入常驻循环的驱动不得被确认；就绪的必须确认", (t) => {
  const mk = (tag, src) => {
    const r = makeRootWithDriver(tag, src);
    const pr = path.join(r, "plugin");
    t.after(() => {
      run(["stop", "--kind", "promotion", "--root", r], { pluginRoot: pr, timeout: 20000 });
      fs.rmSync(r, { recursive: true, force: true });
    });
    return { root: r, pluginRoot: pr };
  };

  // AC1：唯一变量 = 驱动存活时长。两个夹具都**不写 --pid-file** ⇒ 都从未进入常驻循环 ⇒ 都不得被确认。
  const byBusy = {};
  for (const busy of [50, 600]) {
    const { root, pluginRoot } = mk(`gds-nr${busy}`, NEVER_RESIDENT_DRIVER(busy));
    // restart-delay=1（⛔ 不用 30）：t.after 的 stop 要等 supervisor 退出，而 supervisor 在
    // 「child=null 的重拉间隙」收到 SIGTERM 时不会立刻退出 ⇒ 大 restart-delay 会把 stop 拖到兜底
    // SIGKILL（每条 ~10s）。夹具的驱动从不就绪 ⇒ 重拉与否不影响本测的判定。
    byBusy[busy] = run(
      ["start", "--kind", "promotion", "--root", root, "--restart-delay", "1", "--run-id", `dr-gds-nr${busy}`, "--confirm-timeout", "1"],
      { pluginRoot, timeout: 40000 },
    );
    console.log(`[GDS 未就绪 busy=${busy}ms] exit=${byBusy[busy].status}\n  stdout: ${byBusy[busy].stdout.trim()}\n  stderr: ${byBusy[busy].stderr.trim()}`);
  }
  for (const busy of [50, 600]) {
    const r = byBusy[busy];
    assert.notEqual(r.status, 0, `busy=${busy}ms 的驱动从未进入常驻循环 ⇒ 非零退出：${r.stdout}\n${r.stderr}`);
    assert.match(r.stderr, /start-pending/, `busy=${busy}ms 必须是 start-pending（⛔ 非 start-failed）：${r.stderr}`);
    assert.ok(!/^started:/m.test(r.stdout), `⛔ 未就绪时不得打印 started:（busy=${busy}ms）：${r.stdout}`);
  }
  // 这条等式就是本缺陷的判据：退出码不得随「驱动能活多久」变（改前 600ms ⇒ 0，50ms ⇒ 1）。
  assert.equal(byBusy[50].status, byBusy[600].status, "唯一变量=存活时长 ⇒ 退出码不得随它变（改前 1 vs 0 正是本缺陷）");

  // AC2 正控制：真的做出「就绪」（自写 --pid-file 后常驻）⇒ 必须确认成功，⛔ 不是「改成永不确认」。
  const { root: readyRoot, pluginRoot: readyPr } = mk("gds-ready", READY_AFTER_DRIVER(600));
  const ready = run(
    ["start", "--kind", "promotion", "--root", readyRoot, "--restart-delay", "30", "--run-id", "dr-gds-ready", "--confirm-timeout", "30"],
    { pluginRoot: readyPr, timeout: 60000 },
  );
  console.log(`[GDS 就绪 boot=600ms] exit=${ready.status}\n  stdout: ${ready.stdout.trim()}\n  stderr: ${ready.stderr.trim()}`);
  assert.equal(ready.status, 0, `就绪驱动必须确认成功：${ready.stdout}\n${ready.stderr}`);
  assert.match(ready.stdout, /^started: /m, `就绪驱动打印 started:：${ready.stdout}`);
  const m = ready.stdout.match(/confirmed_ms=(\d+)/);
  assert.ok(m && Number(m[1]) >= 600, `确认耗时 ≥ boot：就绪标记由驱动自己在 boot 之后写，⛔ 非 supervisor 预写：${ready.stdout}`);
  assert.ok(readPid(readyRoot, "promotion-driver.pid"), "driver pid 文件由【驱动自己】写（⛔ 非 supervisor 预写）");

  // AC4（硬规则 5b：修一处 ≠ 只此一处）——就绪标记的**写者**按 kind 枚举成一条可核的读数，
  // ⛔ 不散落在注释里。pidSelf=true 的五个 kind 就绪标记由驱动自写（直接量）；worker 仍是
  // supervisor 写（代理量，残留见 driverPidIsReadinessMarker 的注释）。
  assert.deepEqual(
    KNOWN_KINDS.filter((k) => driverPidIsReadinessMarker(k)),
    ["promotion", "outer", "quality", "meta", "goal"],
    "就绪标记由【驱动自己】写的 kind 清单（= registry 的 pidSelf=true）；worker 是登记在案的残留",
  );
  assert.equal(driverPidIsReadinessMarker("worker"), false, "worker 的 driver pid 文件仍由 supervisor 写（代理量）");
});

// ── gap-selector-fastpath-deterministic-replay ─────────────────────────────────────────────────────
//
// AC1 四臂（single-candidate / deterministic-override / ambiguous / wrong-root）+ AC4 三根臂 +
// AC2/DoD 的冻结流重放。每个「0 次 LLM 调用」的断言都用一个**会写标记文件**的 selector 命令做直接量：
// 标记文件不存在 = 真的没 spawn（⛔ 不是「函数提前 return 了所以我认为它没跑」）。

function makeWorkspaceRoot(tag) {
  const root = fsx.mkdtempSync(pathx.join(os.tmpdir(), `sfp-${tag}-`));
  fsx.mkdirSync(pathx.join(root, ".quay"), { recursive: true });
  fsx.writeFileSync(pathx.join(root, ".quay", "config.yml"), "providers: {}\n");
  return root;
}

/** A selector argv that RECORDS that it ran, then emits a valid `<task-id> <reason>` line. */
function markerSelectorArgv(markerFile, pickId) {
  const src = `require('fs').writeFileSync(${JSON.stringify(markerFile)}, 'spawned');console.log(${JSON.stringify(`${pickId} marker-selector-ran`)})`;
  return ["node", "-e", src];
}

function controlStateWithForced(task) {
  return JSON.stringify({
    schemaVersion: 1,
    halted: false,
    halted_by: null,
    halted_at: null,
    preference: {},
    forced: [{ task, reason: "fixture", caller: "fixture", at: "2026-01-01T00:00:00.000Z" }],
    relax_halted: false,
  });
}

test("AC1 arm 1/4 single-candidate — 唯一候选直接判出，selector 进程 0 次 spawn", async (t) => {
  const root = makeWorkspaceRoot("single");
  t.after(() => fsx.rmSync(root, { recursive: true, force: true }));
  assert.equal(selectorFastPathEnabled({}), false, "生产默认关闭（QUAY_SELECTOR_FASTPATH 未设）");
  assert.equal(selectorFastPathEnabled({ QUAY_SELECTOR_FASTPATH: "1" }), true);

  const d = selectorFastPathDecision(["gap-solo"], null);
  assert.equal(d.kind, "fast-path");
  assert.equal(d.via, "single-candidate");
  assert.equal(d.task, "gap-solo");

  const marker = pathx.join(root, "selector-spawned.marker");
  const failure = { detail: null, cause: null };
  const got = await runSelectorWorker(["gap-solo"], markerSelectorArgv(marker, "gap-solo"), root, failure, { fastPath: true });
  assert.deepEqual(got?.task, "gap-solo", `single candidate must be picked: ${JSON.stringify(got)}`);
  assert.match(got.reason, /^fast-path\/single-candidate:/, "reason 必须可机械分辨（replay/telemetry 读它）");
  assert.equal(fsx.existsSync(marker), false, "eligible 决策不得 spawn selector（直接量：标记文件不存在）");
  assert.equal(failure.cause, null, "快路不是 fail-closed（cause=null）");
});

test("AC1 arm 2/4 deterministic-override — 控制面 forced[] 最新一条命中候选 ⇒ 0 次 spawn，且条目被消费", async (t) => {
  const root = makeWorkspaceRoot("override");
  t.after(() => fsx.rmSync(root, { recursive: true, force: true }));
  const controlFile = pathx.join(root, ".quay", "worker-control.json");

  assert.equal(selectorFastPathDecision(["gap-a", "gap-b"], null).kind, "ambiguous", "无 override ⇒ 走语义 selector");
  const withOverride = selectorFastPathDecision(["gap-a", "gap-b"], "gap-b");
  assert.equal(withOverride.kind, "fast-path");
  assert.equal(withOverride.via, "deterministic-override");
  assert.equal(withOverride.task, "gap-b");

  fsx.writeFileSync(controlFile, controlStateWithForced("gap-b"));
  assert.deepEqual(readLatestForcedOverride(root), { task: "gap-b", state: "ok", detail: null });

  const marker = pathx.join(root, "selector-spawned.marker");
  const failure = { detail: null, cause: null };
  const got = await runSelectorWorker(["gap-a", "gap-b"], markerSelectorArgv(marker, "gap-a"), root, failure, { fastPath: true });
  assert.deepEqual(got?.task, "gap-b", `forced override must win without an LLM: ${JSON.stringify(got)}`);
  assert.match(got.reason, /^fast-path\/deterministic-override:/);
  assert.equal(fsx.existsSync(marker), false, "override 决策不得 spawn selector");
  assert.deepEqual(JSON.parse(fsx.readFileSync(controlFile, "utf8")).forced, [], "已生效的强制派发被消费（控制面契约）");

  // 负控制（同一条路径的镜像半边）：条目已消费 ⇒ 同一候选集必须**回落语义 selector**（真的 spawn）。
  const marker2 = pathx.join(root, "selector-spawned-2.marker");
  const got2 = await runSelectorWorker(["gap-a", "gap-b"], markerSelectorArgv(marker2, "gap-a"), root, { detail: null, cause: null }, { fastPath: true });
  assert.equal(got2?.task, "gap-a", "消费后不得再被同一条 override 抢答");
  assert.equal(fsx.existsSync(marker2), true, "非 eligible ⇒ selector 必须真的跑（标记文件存在）");
});

test("AC1 arm 3/4 ambiguous — 多候选且无生效 override：判定为 ambiguous，原 selector 路径逐字保留", async (t) => {
  const root = makeWorkspaceRoot("ambiguous");
  t.after(() => fsx.rmSync(root, { recursive: true, force: true }));
  const d = selectorFastPathDecision(["gap-a", "gap-b"], null);
  assert.equal(d.kind, "ambiguous");
  assert.equal(d.candidateCount, 2);
  // override 点名候选集之外的任务 ⇒ ⛔ 不猜、不派：仍然 ambiguous（退出语义与原 selector 一致）。
  const outside = selectorFastPathDecision(["gap-a", "gap-b"], "gap-z");
  assert.equal(outside.kind, "ambiguous");
  assert.match(outside.reason, /not in the candidate set/);

  const marker = pathx.join(root, "selector-spawned.marker");
  const got = await runSelectorWorker(["gap-a", "gap-b"], markerSelectorArgv(marker, "gap-b"), root, { detail: null, cause: null }, { fastPath: true });
  assert.deepEqual(got, { task: "gap-b", reason: "marker-selector-ran" }, "非 eligible 仍由 selector 产出选择");
  assert.equal(fsx.existsSync(marker), true, "非 eligible ⇒ 真的 spawn 了 selector（LLM 调用路径未被短路）");
});

test("AC1 arm 4/4 wrong-root — 非 workspace 根 fail-closed（不 spawn、不回退 process.cwd），fixture exit 非 0", async (t) => {
  const bogus = fsx.mkdtempSync(pathx.join(os.tmpdir(), "sfp-bogus-"));
  t.after(() => fsx.rmSync(bogus, { recursive: true, force: true }));

  const rr = resolveSelectorRoot({ root: bogus });
  assert.equal(rr.ok, false, "没有 .quay/config.yml 也没有 bundle 形状 ⇒ 不是 provider 根");
  assert.equal(rr.reason, "not-a-workspace-root");
  assert.equal(resolveSelectorRoot({}).reason, "no-root", "root 与 startDir 都缺 ⇒ 拒绝（⛔ 不读 process.cwd()）");
  assert.equal(resolveSelectorRoot({ root: pathx.join(bogus, "missing") }).reason, "root-not-found");

  const marker = pathx.join(bogus, "selector-spawned.marker");
  const failure = { detail: null, cause: null };
  const got = await runSelectorWorker(["gap-a", "gap-b"], markerSelectorArgv(marker, "gap-a"), bogus, failure, { fastPath: true });
  assert.equal(got, null, "根解析失败 ⇒ 不派发");
  assert.equal(failure.cause, "infra-failure", "成因与「模型没选出来」分形（硬规则 3b）");
  assert.match(failure.detail ?? "", /selector-root not-a-workspace-root/);
  assert.equal(fsx.existsSync(marker), false, "根解析失败不得 spawn selector");

  // 可执行判据：错误根 fixture 进程退出码非 0（`=== 2` 是具体的「读不懂根」出口，不是任意非零）。
  const modUrl = new URL("../scripts/driver-runtime.ts", import.meta.url).href;
  const fixture = `import { resolveSelectorRoot } from ${JSON.stringify(modUrl)}; const r = resolveSelectorRoot({ root: ${JSON.stringify(bogus)} }); console.error(JSON.stringify(r)); process.exit(r.ok ? 0 : 2);`;
  const res = spawnSync(process.execPath, ["--no-warnings", "--experimental-strip-types", "--input-type=module", "-e", fixture], { encoding: "utf8", timeout: 60_000 });
  assert.equal(res.status, 2, `错误根 fixture 必须非零退出：status=${res.status} stderr=${res.stderr}`);
  assert.match(res.stderr, /not-a-workspace-root/);
});

test("AC4 root — 主检出 / nested cwd / task worktree 三者解析到同一个 provider 根", (t) => {
  // 自造 git 夹具（不依赖本仓的 checkout 状态）：主检出 = workspace 形状 + git repo，task worktree 从它分叉。
  const base = fsx.mkdtempSync(pathx.join(os.tmpdir(), "sfp-root-"));
  const main = pathx.join(base, "ws");
  const wt = pathx.join(base, "task-wt");
  fsx.mkdirSync(pathx.join(main, ".quay"), { recursive: true });
  fsx.writeFileSync(pathx.join(main, ".quay", "config.yml"), "providers: {}\n");
  fsx.mkdirSync(pathx.join(main, "plugin", "scripts"), { recursive: true });
  fsx.writeFileSync(pathx.join(main, "package.json"), '{"name":"root-fixture"}\n');
  t.after(() => fsx.rmSync(base, { recursive: true, force: true }));
  const git = (args, cwd = main) =>
    spawnSync("git", ["-C", cwd, "-c", "user.email=f@x", "-c", "user.name=f", ...args], { encoding: "utf8" });
  assert.equal(git(["init", "-q"]).status, 0);
  assert.equal(git(["add", "."]).status, 0);
  assert.equal(git(["commit", "-qm", "fixture"]).status, 0);
  assert.equal(git(["worktree", "add", "-q", "-b", "task/x", wt]).status, 0, "task worktree fixture");
  // worktree-include 的等价物：task worktree 拿到 .quay/config.yml 副本（生产上 dispatch-worktree-setup 做这一步）。
  fsx.mkdirSync(pathx.join(wt, ".quay"), { recursive: true });
  fsx.copyFileSync(pathx.join(main, ".quay", "config.yml"), pathx.join(wt, ".quay", "config.yml"));

  const want = fsx.realpathSync(main);
  const fromMain = resolveSelectorRoot({ root: main });
  const fromNested = resolveSelectorRoot({ startDir: pathx.join(main, "plugin", "scripts") });
  const fromWorktree = resolveSelectorRoot({ root: wt });
  assert.equal(fromMain.ok, true);
  assert.equal(fromMain.source, "explicit");
  assert.equal(fsx.realpathSync(fromMain.root), want, "主检出 ⇒ 自身");
  assert.equal(fromNested.ok, true);
  assert.equal(fromNested.source, "walk-up", "nested cwd ⇒ 向上走找到 provider 根（⛔ 不是 cwd 本身）");
  assert.equal(fsx.realpathSync(fromNested.root), want);
  assert.equal(fromWorktree.ok, true);
  assert.equal(fromWorktree.source, "worktree-to-main", "task worktree ⇒ provider 正本所在的主检出");
  assert.equal(fsx.realpathSync(fromWorktree.root), want);
  assert.equal(new Set([fromMain.root, fromNested.root, fromWorktree.root].map((p) => fsx.realpathSync(p))).size, 1);
});

test("AC2/DoD replay — 冻结决策流上逐条重放：可证明单候选 100% 一致，不可评估不与合格同形，且判据可失败", () => {
  const rounds = [
    { ts: "2026-01-01T00:00:00.000Z", pool: 1, in_flight_task_starts: {} },
    // 可证明的单候选：该轮唯一新派发 ∧ pool===1。
    { ts: "2026-01-01T00:05:00.000Z", pool: 1, in_flight_task_starts: { "gap-a": "2026-01-01T00:04:59.000Z" } },
    // pool>1：候选集大小不可从冻结记录证明 ⇒ not-evaluable（⛔ 不猜）。
    { ts: "2026-01-01T00:10:00.000Z", pool: 3, in_flight_task_starts: { "gap-b": "2026-01-01T00:09:59.000Z" } },
    // 同一轮两次派发：逐决策候选集不可分离 ⇒ not-evaluable。
    { ts: "2026-01-01T00:15:00.000Z", pool: 5, in_flight_task_starts: { "gap-c": "2026-01-01T00:14:59.000Z", "gap-d": "2026-01-01T00:14:59.500Z" } },
    // 没有新派发的轮 ⇒ 不是决策（不进分母）。
    { ts: "2026-01-01T00:20:00.000Z", pool: 2, in_flight_task_starts: {} },
  ];
  const outcomes = [
    { ts: "2026-01-01T00:06:00.000Z", task: "gap-a", dispatched_at: "2026-01-01T00:04:59.000Z", selector_reason: "sole candidate" },
    { ts: "2026-01-01T00:11:00.000Z", task: "gap-b", dispatched_at: "2026-01-01T00:09:59.000Z", selector_reason: "semantic pick" },
    { ts: "2026-01-01T00:16:00.000Z", task: "gap-c", dispatched_at: "2026-01-01T00:14:59.000Z", selector_reason: "semantic pick" },
    { ts: "2026-01-01T00:16:01.000Z", task: "gap-d", dispatched_at: "2026-01-01T00:14:59.500Z", selector_reason: "semantic pick" },
  ];
  const window = { windowStartIso: "2025-12-30T00:00:00.000Z", windowEndIso: "2026-01-02T00:00:00.000Z" };
  const r = replaySelectorFastPath({ rounds, outcomes, ...window });
  assert.equal(r.evaluated, true);
  assert.equal(r.window.utc, true);
  assert.equal(r.eligible, 1, "只有一条决策的候选集可从冻结记录证明");
  assert.equal(r.notEvaluable, 3, "pool>1 / 双派发都必须是 not-evaluable（⛔ 不得与合格同形）");
  assert.equal(r.agreements, 1);
  assert.equal(r.mismatches, 0);
  assert.equal(r.agreementRate, 1);
  assert.equal(r.llmCallsSaved, 1);
  const single = r.decisions.find((d) => d.eligibility === "provable-single-candidate");
  assert.equal(single.fastPathTask, "gap-a");
  assert.equal(single.oldSelectorTask, "gap-a");
  assert.equal(single.oldSelectorReason, "sole candidate");

  // 可失败性（硬规则 4 推论四的对照）：把旧 selector 的选择换成一个**不同**任务 ⇒ 必须报 mismatch。
  const skewed = outcomes.map((o) => (o.task === "gap-a" ? { ...o, task: "gap-z" } : o));
  const bad = replaySelectorFastPath({ rounds, outcomes: skewed, ...window });
  assert.equal(bad.mismatches, 1, "不一致必须能被读到（⛔ 不是恒真的一致率）");
  assert.equal(bad.agreementRate, 0, "0/1 ⇒ 0；⛔ 不得把「有错选」压成 1");

  // 输入读不懂 ⇒ evaluated:false（⛔ 不与「重放通过」同形）。
  assert.equal(replaySelectorFastPath({ rounds, outcomes, windowStartIso: "nope", windowEndIso: "2026-01-02T00:00:00Z" }).evaluated, false);
  assert.equal(replaySelectorFastPath({ rounds: rounds.slice(0, 1), outcomes, ...window }).evaluated, false);
});

test("AC2/AC5 artifact — docs/analysis/selector-fastpath-replay.json 的读数与「未切换生产默认」一致", () => {
  const file = new URL("../../docs/analysis/selector-fastpath-replay.json", import.meta.url);
  const a = JSON.parse(fsx.readFileSync(file, "utf8"));
  assert.equal(a.task, "gap-selector-fastpath-deterministic-replay");
  assert.equal(a.replay.evaluated, true);
  assert.equal(a.replay.mismatches, 0, "不一致任一例 ⇒ 不得启用；本 artifact 记录的错选数必须为 0");
  assert.equal(a.replay.agreement_rate, 1, "AC2：可证明单候选决策的一致率 = 100%");
  assert.ok(a.replay.eligible_decisions >= 1, "重放必须真的在冻结流上选出任务（⛔ 零决策的假 replay）");
  assert.ok(a.replay.llm_calls_saved === a.replay.eligible_decisions, "eligible 决策 ⇒ selector LLM calls 0（节省数 = eligible 数）");
  assert.equal(a.window.utc, true);
  assert.match(a.window.start, /Z$/);
  assert.match(a.window.end, /Z$/);
  assert.match(a.input_fingerprints["worker-round.jsonl"].sha256, /^[0-9a-f]{64}$/);
  assert.match(a.input_fingerprints["worker-outcome.jsonl"].sha256, /^[0-9a-f]{64}$/);
  assert.equal(a.throughput.decision, "maintain", "AC5：未达统一吞吐门槛 ⇒ 结论 maintain");
  assert.equal(a.throughput.production_default_switched, false, "DoD：门槛通过前不得切换生产默认");
  assert.equal(a.throughput.fastpath_enabled_by_default, false);
  assert.equal(selectorFastPathEnabled({}), false, "代码侧默认关闭与 artifact 声明一致（同一判据）");
});

// DoD 的「不是只新增分支单测」半边：真常驻派发环上跑一次。开关经环境变量（生产路径的同一判据），
// ready 池恰一个候选 ⇒ 派发环必须**绕过 selector** 直接 spawn worker。selector 侧没有注入任何命令：
// 若快路失效，默认 selector argv 在无 profiles 载体的 temp root 上只会 fail-closed ⇒ 不会有派发。
test("DoD — 真常驻派发环在唯一 ready 候选上走快路派发（selector-picked 事件理由 = fast-path/single-candidate）", async (t) => {
  const { makeGitRoot, readRoundLines, rmSafe, spawnResident, waitFor, writeTaskFile } = await import("./helpers/worker-driver-resident-harness.mjs");
  const root = makeGitRoot("sfp-fastpath-e2e");
  fsx.mkdirSync(pathx.join(root, ".quay"), { recursive: true });
  fsx.writeFileSync(pathx.join(root, ".quay", "config.yml"), "providers: {}\n");
  writeTaskFile(root, "gap-solo", "ready");
  const marker = pathx.join(root, "worker-ran.marker");
  const prev = process.env.QUAY_SELECTOR_FASTPATH;
  process.env.QUAY_SELECTOR_FASTPATH = "1"; // 生产路径：runSelectorWorker 读它（⛔ 测试专用参数）
  let drv;
  try {
    drv = spawnResident(root, [
      "--ready-pool-cmd", "node -e console.log(JSON.stringify({ready:['gap-solo'],pool:1}))",
      "--resource-gate-cmd", "node -e process.exit(0)",
      "--worker-cmd-exact", `node -e require('fs').writeFileSync(${JSON.stringify(marker)},'ran')`,
      "--interval", "20",
    ]);
  } finally {
    if (prev === undefined) delete process.env.QUAY_SELECTOR_FASTPATH;
    else process.env.QUAY_SELECTOR_FASTPATH = prev;
  }
  t.after(() => drv.stop());
  t.after(() => rmSafe(root));

  await waitFor(() => fsx.existsSync(marker), 20_000);
  assert.equal(fsx.existsSync(marker), true, "快路派发 ⇒ worker 真的跑了（直接量：worker 自己写的标记文件）");
  const picked = drv.events().filter((e) => e.event === "selector-picked");
  assert.ok(picked.length >= 1, `selector-picked 事件必须存在：${JSON.stringify(drv.events().slice(-5))}`);
  assert.match(picked[0].selector_reason, /^fast-path\/single-candidate:/, `派发等价读数（理由）来自快路：${picked[0].selector_reason}`);
  assert.equal(picked[0].task, "gap-solo");
  // 轮记录是本决策的**冻结判据**（replay 的 pool===1 臂）；写盘与派发之间有轮内时序，等到它出现再断言。
  await waitFor(() => readRoundLines(root).some((r) => r.pool === 1), 10_000);
  assert.ok(readRoundLines(root).some((r) => r.pool === 1), "轮记录里 pool=1 是本决策可证明单候选的冻结判据");
});
