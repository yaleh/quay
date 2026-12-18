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

// SPLIT from driver-runtime.test.mjs by gap-suite-split-15-over-30s-test-files — shard 3/10 (5 tests). Shared fixtures: ./helpers/driver-runtime-harness.mjs (single source).

import { test } from "node:test";
import { aliveness, anchorHosts, assert, deadPid, fs, makeRoot, os, path, pidAlive, promotion, readAnchorState, readPidFile, run, spawn, worker, writeAnchorHostedRoot, writePidFile } from "./helpers/driver-runtime-harness.mjs";

test("AC2 — pidAlive / readPidFile / aliveness (death direct-quantity, ⛔ not carrier-stall)", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dr-alive-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  assert.equal(pidAlive(deadPid()), false, "dead pid ⇒ not alive");
  assert.equal(pidAlive(process.pid), true, "self pid ⇒ alive");
  // ── pidalive-eperm-opposite 的回归钉（routine `semantic-dedup-scan`，runId
  //    `semantic-dedup-scan-1789889905875`）：driver 侧的探针必须把 EPERM 读成 ALIVE。
  //    修前本文件 import 到的正是那份**唯一**把 EPERM 读成 DEAD 的副本（另外三份读成 ALIVE），
  //    于是 driver-runtime 里两处「保护外来活进程」的函数（`rmCarrierUnlessForeignLive` /
  //    `stopLegacyPair`）恰好被自己的探针反制。**在这里钉住，⛔ 不靠下一次扫描再发现。**
  assert.equal(pidAlive(String(process.pid)), true, "pid 载体读出来是**文本** ⇒ 也要真去探，⛔ 不读成 DEAD");
  // 非 root 主机上 `kill(1, 0)` 抛 EPERM（exists-but-not-ours）⇒ 这一支才是判别支。
  let epermReachable = false;
  try { process.kill(1, 0); } catch (err) { epermReachable = err?.code === "EPERM"; }
  assert.equal(pidAlive(1), true, "EPERM / 成功都意味着「pid 1 存在」⇒ ALIVE，⛔ 不是 DEAD");
  if (!epermReachable) {
    // 硬规则 3b：宿主给不出 EPERM 时，上面那条断言只走成功支、**没有判别力** —— 明说，⛔ 不静默当通过。
    t.diagnostic("pidAlive EPERM 支未被本宿主触发（kill(1,0) 未抛 EPERM，多半是以 root 跑）——上一条断言本次未起到判别作用");
  }
  assert.equal(readPidFile(path.join(root, ".quay", "missing.pid")), "", "missing ⇒ empty");
  writePidFile(path.join(root, ".quay", "promotion-driver-supervisor.pid"), Number(deadPid()));
  const a = aliveness(root, "promotion");
  assert.equal(a.supervisorAlive, false);
  assert.deepEqual(a.deaths, ["supervisor_dead"], "stale supervisor pid ⇒ supervisor_dead");
});



test("gap-driver-status-misreports — anchor-hosted kind with NO per-kind pid carrier ⇒ host=anchor & alive=1（⛔ 不报假死）", (t) => {
  const root = writeAnchorHostedRoot("nofile", ["worker", "outer", "promotion"]);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // ⚠️ 夹具的关键：**故意不写** `.quay/<kind>-driver.pid`（旧判据正是读它 ⇒ 旧代码在这里必然报假死）。
  assert.equal(fs.existsSync(path.join(root, ".quay", "worker-driver.pid")), false, "夹具：逐 kind pid 载体确实不存在");

  for (const kind of ["worker", "outer", "promotion"]) {
    assert.equal(readAnchorState(root)?.kinds.includes(kind), true, `${kind}: 回读面点名了它`);
    assert.equal(anchorHosts(root, kind).hosted, true, `${kind}: anchorHosts ⇒ hosted`);
    const a = aliveness(root, kind);
    assert.equal(a.host, "anchor", `${kind}: host=anchor`);
    assert.equal(a.anchorPid, process.pid, `${kind}: anchor_pid`);
    assert.equal(a.driverPid, process.pid, `${kind}: 承载进程 = anchor（⛔ 不是「pid 载体里碰巧写了谁」）`);
    assert.equal(a.driverAlive, true, `${kind}: driver_alive=1`);
    assert.equal(a.running, true, `${kind}: running=1`);
    assert.equal(a.supervisorAlive, false, `${kind}: 阶段 C 无 supervisor`);
    assert.deepEqual(a.deaths, [], `${kind}: ⛔ 不得报任何死因`);
  }
});


test("gap-driver-status-misreports — 逐 kind pid 载体【陈旧/指向死 pid】而 anchor 托管它 ⇒ 仍报 alive=1", (t) => {
  const root = writeAnchorHostedRoot("stale", ["outer"]);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // AC5 点名的另一半夹具形态：文件在，但内容是**一个死 pid**（旧判据下 `driverPid === anchorPid` 为假
  // ⇒ 同样报假死）。
  writePidFile(path.join(root, ".quay", "outer-driver.pid"), Number(deadPid()));
  const a = aliveness(root, "outer");
  assert.equal(a.host, "anchor");
  assert.equal(a.running, true, "承载进程是活着的 anchor ⇒ 在跑");
  assert.deepEqual(a.deaths, [], "⛔ 不因那张陈旧文件报 driver_dead");
});


test("gap-driver-status-misreports — 负控制：未被 anchor 点名的 kind / 无活 anchor / 回读面读不到", (t) => {
  // ① 活 anchor 托管 [worker,outer]，但**没有**点名 goal ⇒ goal 走旧形态（⛔ 「down」必须仍可报出）。
  const rootA = writeAnchorHostedRoot("neg-unnamed", ["worker", "outer"]);
  t.after(() => fs.rmSync(rootA, { recursive: true, force: true }));
  const g = aliveness(rootA, "goal");
  assert.equal(g.host, "supervisor", "未被点名 ⇒ host=supervisor（legacy 形态）");
  assert.equal(g.running, false, "未被点名 ⇒ 不报在跑");
  assert.equal(anchorHosts(rootA, "goal").hosted, false);

  // ② anchor.pid 指向一个**死进程**：回读面照样点名了，⛔ 但不得据此报「在跑」（自报不足以制造托管）。
  const rootB = writeAnchorHostedRoot("neg-deadanchor", ["worker"], { anchorPid: Number(deadPid()) });
  t.after(() => fs.rmSync(rootB, { recursive: true, force: true }));
  const w = aliveness(rootB, "worker");
  assert.equal(w.host, "supervisor", "anchor 死 ⇒ 回落 legacy 形态，⛔ 不报 anchor");
  assert.equal(w.anchorPid, null);
  assert.equal(w.running, false, "anchor 死 ⇒ 不报在跑");

  // ③ 回读面缺失（旧 anchor / 换代窗口）⇒ 兼容回退到逐 kind pid 载体那条旧判据（⛔ 读不懂 ⇒ 不报死亡）。
  const rootC = writeAnchorHostedRoot("neg-nostate", ["promotion"], { state: false });
  t.after(() => fs.rmSync(rootC, { recursive: true, force: true }));
  assert.equal(readAnchorState(rootC), null, "回读面缺失 ⇒ null（三态，⛔ 不是 kinds:[]）");
  writePidFile(path.join(rootC, ".quay", "promotion-driver.pid"), process.pid);
  assert.equal(anchorHosts(rootC, "promotion").hosted, true, "回退判据：载体写着活 anchor 的 pid");
  // ④ 回读面**换代**（其 pid 与 anchor.pid 对不上）⇒ 不采信它的 kinds（那是上一代 anchor 的名单）。
  fs.writeFileSync(
    path.join(rootC, ".quay", "anchor.json"),
    JSON.stringify({ pid: 999999, kinds: ["worker"], host: "anchor" }) + "\n",
    "utf8",
  );
  assert.equal(anchorHosts(rootC, "worker").hosted, false, "换代的回读面不采信");
});


// ══════════════════════════════════════════════════════════════════════════════════════════════════
// gap-meta-anchorhosts-2：活 anchor **没在回读面点名**、但该 kind 自己的轮载体在静默窗内推进过
// ══════════════════════════════════════════════════════════════════════════════════════════════════
// 现场（任务 Finding，meta-driver 机械采集 2026-12-18T05:00:10Z）：`drivers.promotion.running=false`，
// 而同一刻六个 kind 里五个的**自己的 round 载体**在 54–74s 前刚推进过（promotion 的 lastRoundOutcome
// 还是 verified）。旧实现把 hostAlive 完全押在「anchor.json 的 kinds 点名」+「逐 kind pid 载体」上，
// 于是一个 live anchor **实际在循环**、只是回读面没点名的 kind 被读成 `running:false` / `driver_alive:false`
// ——「未按发布态托管」与「循环死了」在 handler-routing 轴上同形（硬规则 4b/3b）。
//
// 本测试钉住第三条证据：**anchor 进程活着 ∧ 该 kind 自己的轮心跳在静默窗内推进过 ⇒ 不报 false**；
// 同时用四条边界证明它**不是 blanket true**：载体缺失（本文件）、载体陈旧 / anchor 死 / 逐 kind pid
// 载体上另有一个活着的 legacy 进程（下一个 test 的三条）都必须仍读 false。
test("gap-meta-anchorhosts-2 — 活 anchor 未点名该 kind，但它自己的 round 载体在静默窗内推进过 ⇒ running=true（⛔ 不报假死）", (t) => {
  // ⚠️ 夹具的关键：`anchor.json` 的 kinds 里**没有** promotion，且**故意不写** `.quay/promotion-driver.pid`
  // （逐 kind 载体缺失正是缺陷的触发形态）——两条旧判据在这里都给不出「hosted」。
  const root = writeAnchorHostedRoot("progress-evidence", ["worker"]);
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const q = path.join(root, ".quay");
  assert.equal(fs.existsSync(path.join(q, "promotion-driver.pid")), false, "夹具：逐 kind pid 载体确实不存在");

  // 负控制①（同一夹具的「没有推进证据」半边）：载体还没写 ⇒ 不得凭空报「在跑」，心跳落独立的未评估态。
  const before = aliveness(root, "promotion");
  assert.equal(before.running, false, "没有推进证据 ⇒ ⛔ 不得报在跑（防 blanket true）");
  assert.equal(before.driverAlive, false, "没有推进证据 ⇒ 承载进程那一半也不得凭空报活");
  assert.equal(before.heartbeat.state, "not-evaluated", "无载体 ⇒ 第三态（⛔ 不落 stalled/advancing）");
  assert.equal(before.heartbeat.reason, "no-carrier");

  // 生产形状：该 kind **自己的** round 载体刚刚推进过一条（Finding 实测 54–74s）。
  fs.writeFileSync(
    path.join(q, "promotion-round.jsonl"),
    JSON.stringify({ ts: new Date().toISOString(), runId: "dr-anchor-progress-evidence" }) + "\n",
    "utf8",
  );

  const a = aliveness(root, "promotion");
  assert.equal(a.host, "anchor", "活 anchor 是承载该循环的宿主");
  assert.equal(a.anchorPid, process.pid);
  assert.equal(a.driverPid, process.pid, "承载进程 = anchor（⛔ 不是「pid 载体里碰巧写了谁」）");
  assert.equal(a.driverAlive, true, "载体在推进 + anchor 活着 ⇒ 承载进程报活（server.ts 的消费点）");
  assert.equal(a.running, true, "⛔ 不得报 running:false（这正是任务 Finding 的核心）");
  assert.equal(a.heartbeat.state, "advancing", "该 kind 自己的心跳在推进");
  assert.equal(a.deaths.includes("kind_heartbeat_stalled"), false, "推进中的 kind 不得报停摆");
});

test("gap-meta-anchorhosts-2 — 负控制：anchor 死 / 载体陈旧 / 载体缺失 ⇒ 仍读 false（⛔ 第三条证据不是 blanket true）", (t) => {
  // ① 活 anchor + **陈旧**载体（超过静默上限）：⛔ 不得把「很久以前推进过」当成「在跑」。
  const rootA = writeAnchorHostedRoot("progress-stale", ["worker"]);
  t.after(() => fs.rmSync(rootA, { recursive: true, force: true }));
  const limitMs = 2 * 60 * 60_000; // 生产缺省（kindSilenceMs）；本夹具用 3× 上限的静默
  fs.writeFileSync(
    path.join(rootA, ".quay", "promotion-round.jsonl"),
    JSON.stringify({ ts: new Date(Date.now() - 3 * limitMs).toISOString(), runId: "dr-stale" }) + "\n",
    "utf8",
  );
  const stale = aliveness(rootA, "promotion");
  assert.equal(stale.running, false, "静默超过上限 ⇒ 不得凭借「载体存在」报在跑");
  assert.equal(stale.host, "supervisor", "未点名且无新鲜证据 ⇒ 回落 legacy 形态");
  assert.equal(stale.heartbeat.state, "not-evaluated", "没有活着的宿主承载 ⇒ 未评估（⛔ 不是 advancing）");

  // ② **anchor 已死** + 新鲜载体：⛔ 不得把推进归因给一个不存在的宿主（AC 点名的 anchor-dead 负控制）。
  const rootB = writeAnchorHostedRoot("progress-deadanchor", ["worker"], { anchorPid: Number(deadPid()) });
  t.after(() => fs.rmSync(rootB, { recursive: true, force: true }));
  fs.writeFileSync(
    path.join(rootB, ".quay", "promotion-round.jsonl"),
    JSON.stringify({ ts: new Date().toISOString(), runId: "dr-dead-anchor" }) + "\n",
    "utf8",
  );
  const dead = aliveness(rootB, "promotion");
  assert.equal(dead.anchorPid, null, "anchor 死 ⇒ 没有可归因的宿主 pid");
  assert.equal(dead.host, "supervisor");
  assert.equal(dead.running, false, "anchor 死 ⇒ ⛔ 不得报在跑");
  assert.equal(dead.heartbeat.reason, "no-host", "没人在跑 ⇒ 具名未评估（⛔ 不是 stalled）");

  // ③ 活 anchor + 新鲜载体，但逐 kind pid 载体写着**另一个活着的进程** ⇒ 那是「谁在跑」的直接反证，
  //    ⛔ 不得把推进归因给 anchor（legacy→anchor 迁移期的孤儿循环形态）。
  const rootC = writeAnchorHostedRoot("progress-legacyclaim", ["worker"]);
  t.after(() => fs.rmSync(rootC, { recursive: true, force: true }));
  writePidFile(path.join(rootC, ".quay", "promotion-driver.pid"), 1); // pid 1：活着，且 ≠ anchor pid
  assert.notEqual(process.pid, 1, "夹具前提：legacy 载体指向的不是 anchor 自己");
  fs.writeFileSync(
    path.join(rootC, ".quay", "promotion-round.jsonl"),
    JSON.stringify({ ts: new Date().toISOString(), runId: "dr-legacy-claimant" }) + "\n",
    "utf8",
  );
  const legacy = aliveness(rootC, "promotion");
  assert.equal(legacy.host, "supervisor", "有活的 legacy 载体 ⇒ ⛔ 不归因给 anchor");
  assert.equal(legacy.driverPid, 1, "承载进程读数仍是 legacy 载体上的那个 pid");
  assert.equal(legacy.running, false, "旧形态无 supervisor ⇒ 孤儿 driver ⛔ 不算在跑（既有 AC3(b) 语义）");
});

test("gap-driver-status-misreports — AC2 交叉核对：`status --json` 同时给出 host/alive 与独立的载体新鲜度直接量", (t) => {
  const root = makeRoot("anchorhosted");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const q = path.join(root, ".quay");
  fs.mkdirSync(q, { recursive: true });
  fs.writeFileSync(path.join(q, "anchor.pid"), `${process.pid}\n`, "utf8");
  fs.writeFileSync(
    path.join(q, "anchor.json"),
    JSON.stringify({ pid: process.pid, kinds: ["promotion"], host: "anchor" }) + "\n",
    "utf8",
  );
  // 载体新鲜度 = **独立于 anchor 自报**的直接量（AC2 要求以它交叉核对 host/alive，⛔ 不是只信内部状态）。
  fs.writeFileSync(
    path.join(q, "promotion-round.jsonl"),
    JSON.stringify({ ts: new Date().toISOString(), runId: "dr-anchorhosted" }) + "\n",
    "utf8",
  );
  // ⛔ 夹具不写 .quay/promotion-driver.pid —— 逐 kind 载体缺失正是本缺陷的触发形态。
  const r = run(["status", "--root", root, "--kind", "promotion", "--json"]);
  assert.equal(r.status, 0, `status exit 0: ${r.stdout}\n${r.stderr}`);
  const j = JSON.parse(r.stdout.split("\n").find((l) => l.trim().startsWith("{")));
  assert.equal(j.host, "anchor", "JSON 契约：host=anchor");
  assert.equal(j.anchor_pid, process.pid);
  assert.equal(j.alive, 1, "JSON 契约：alive=1");
  assert.equal(j.running, 1, "JSON 契约：running=1");
  // ⚠️ server.ts 用 `driver_alive !== 1` 判「这个 kind 的循环没在转」⇒ 这个字段必须同修，否则只是把假死
  // 从一个字段搬到另一个（packages/quay/src/cli/server.ts 的 driverServiceReport）。
  assert.equal(j.driver_alive, 1, "JSON 契约：driver_alive=1（server status 的消费点）");
  assert.ok(Math.abs(Date.now() - Date.parse(j.last_record_ts)) < 60_000, "载体新鲜度直接量可读（交叉核对面）");
});

// ── 集成（spawn kernel CLI，与旧 promotion-driver-launch.sh 同形的端到端）────────────────────────
