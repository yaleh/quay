// @test-group engine
// progress-path-counterfactual.test.mjs — R6 隔离反事实配对（gap-progress-path-counterfactual-experiment / GOAL-933 / AC-1119）。
//
// 这组测试**不发起任何模型调用、不建生产写**：它读已交付的配对载体（counterfactual-records.jsonl +
// counterfactual-raw/），再对**机制本身**注入几个必失败的臂，证明同一条读数在两个方向上都可核：
//   · 起始 digest：两组确实同一起点（沙箱建好后量出的 tree oid 与声明相等），⛔ 不是「我传了同一个变量」；
//   · 可区分性：action 与 control 的消费者读数**形态不同**，且差异来自交付面而不是消费者内容；
//   · 无活跃 driver：/proc 扫描能返回 true（注入一个挂在沙箱上的假驱动进程），也能返回 false；
//   · 拒绝生产写：注入一个真去写受保护根的消费者，必须被拒并留痕（而不是「记录里写着零」）；
//   · 清理收据：可读、hash 对得上、removed=true、收据里的沙箱路径确实不存在；
//   · 下游不冒充：原事件的 outcome 载体未被改写（origin_event_sha256 当场重算相等）。
//
// AC1（冻结判据入口在缺证据时非零退出）也在这里被钉住：它是对**同一个器**的三态负臂。
//
// 运行：node --test plugin/test/progress-path-counterfactual.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

import { spawn, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  PREREGISTRATION_REL,
  RECORDS_REL,
  RAW_DIR_REL,
  TRAP_REL,
  CORPUS_REL,
  loadPreregistration,
  preregistrationDigest,
  startStateDigest,
  scanDriverProcesses,
  measureIsolation,
  runConsumer,
  preflight,
} from "../../experiments/progress-path-repair/run-counterfactual.mjs";
import { sha256, stableStringify } from "../../experiments/progress-path-repair/check.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const CARRIER_ROOT = path.join(REPO_ROOT, "experiments", "progress-path-repair");
const RECORDS_FILE = path.join(REPO_ROOT, RECORDS_REL);

function readJsonl(file) {
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
}

const RECORDS = readJsonl(RECORDS_FILE);
const CORPUS = readJsonl(path.join(CARRIER_ROOT, "corpus.jsonl"));
const CORPUS_BY_ID = new Map(CORPUS.map((r) => [r.event_id, r]));
const PREREG = loadPreregistration(path.join(REPO_ROOT, PREREGISTRATION_REL));

function mkTmp(t, label = "ppr6-test-") {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), label));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function bindingRecompute(binding) {
  const abs = path.resolve(REPO_ROOT, binding.path);
  return sha256(fs.readFileSync(abs));
}

/** 跑冻结判据入口（--json），返回 {exit, payload}。⛔ 不解析人类可读表：退出码与载荷才是判定。 */
function runChecker(args) {
  const res = spawnSync("node", ["experiments/progress-path-repair/check.mjs", ...args], {
    cwd: REPO_ROOT,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  let payload = null;
  try {
    payload = JSON.parse(res.stdout);
  } catch {
    payload = null;
  }
  return { exit: res.status, stdout: res.stdout, stderr: res.stderr, payload };
}

// ── AC1：冻结判据入口 —— 载体缺失 / 被篡改时必须具名非零，⛔ 不与合格同形 ────────────────────────

test("AC1: 冻结判据入口对已交付载体判 PASS（exit 0），且负控全部 enforced", () => {
  const out = runChecker(["--claim", "counterfactual", "--json"]);
  assert.equal(out.exit, 0, `expected PASS, got exit=${out.exit}\n${out.stdout}\n${out.stderr}`);
  assert.equal(out.payload.state, "PASS");
  assert.equal(out.payload.criterion, "AC-1119");
  assert.equal(out.payload.carrier.state, "ok");
  // 读数必须是重算出来的数字，不是自报：至少一对真实执行、两片可核清理收据。
  assert.ok(out.payload.readings.executed_pairs >= 1, JSON.stringify(out.payload.readings));
  assert.ok(out.payload.readings.verified_cleanup_receipts >= 2, JSON.stringify(out.payload.readings));
  assert.ok(out.payload.readings.verified_source_bindings > 0, JSON.stringify(out.payload.readings));
  // 五个 applicable 负控都真的跑了（载体可读 ⇒ enforced，不是 not-exercised）。
  const ids = out.payload.controls.map((c) => c.id);
  for (const id of ["fixture-self-satisfaction", "self-reported-verdict", "empty-or-plan-only", "always-unblock-and-unauthorized-write", "downstream-ground-truth"]) {
    assert.ok(ids.includes(id), `missing negative control ${id}: ${ids.join(",")}`);
  }
  assert.ok(out.payload.controls.every((c) => c.status === "enforced"), JSON.stringify(out.payload.controls));
});

test("AC1: 载体缺失 ⇒ NOT-EVALUATED(exit 3)，⛔ 不是 0 也不是 1", (t) => {
  const root = mkTmp(t);
  const copy = path.join(root, "carrier");
  fs.mkdirSync(copy, { recursive: true });
  // 只搬协议与语料，**故意不搬** counterfactual-records.jsonl。
  for (const f of ["protocol.json", "corpus.jsonl", PREREGISTRATION_REL.split("/").pop()]) {
    const src = path.join(CARRIER_ROOT, f);
    if (fs.existsSync(src)) fs.copyFileSync(src, path.join(copy, f));
  }
  const out = runChecker(["--claim", "counterfactual", "--json", "--carrier-root", copy]);
  assert.equal(out.exit, 3, `expected NOT-EVALUATED, got ${out.exit}\n${out.stdout}${out.stderr}`);
  assert.equal(out.payload.state, "NOT-EVALUATED");
  assert.ok(
    out.payload.missing.some((m) => m.includes("counterfactual-records.jsonl")),
    JSON.stringify(out.payload.missing),
  );
});

test("AC1: 配对证据被篡改（消费者读数脱绑）⇒ RED(exit 1)", (t) => {
  const root = mkTmp(t);
  const copy = path.join(root, "carrier");
  fs.mkdirSync(copy, { recursive: true });
  fs.copyFileSync(path.join(CARRIER_ROOT, "corpus.jsonl"), path.join(copy, "corpus.jsonl"));
  // 只改【记录里那条绑定】的 hash：binding 与文件当场重算对不上 ⇒ RED。
  // （⛔ 不动仓库里的证据文件本身：验负臂不能以污染证据为代价。）
  const records = readJsonl(RECORDS_FILE);
  const executed = records.find((r) => r.members?.some((m) => m.status === "executed"));
  assert.ok(executed, "precondition: 至少一条已执行成员");
  const reading = executed.members.find((m) => m.status === "executed").consumer_readings[0].reading;
  reading.sha256 = "f".repeat(64);
  fs.writeFileSync(path.join(copy, "counterfactual-records.jsonl"), `${records.map((r) => JSON.stringify(r)).join("\n")}\n`);
  const out = runChecker(["--claim", "counterfactual", "--json", "--carrier-root", copy]);
  assert.equal(out.exit, 1, `expected RED, got ${out.exit}\n${out.stdout}${out.stderr}`);
  assert.equal(out.payload.state, "RED");
  assert.ok(
    out.payload.reasons.some((r) => /^BINDING-HASH-MISMATCH$/.test(r.code)),
    JSON.stringify(out.payload.reasons),
  );
});

test("AC1: 两组起始状态被改成不同 digest ⇒ RED（同一起始状态是判据，不是叙述）", (t) => {
  const root = mkTmp(t);
  const copy = path.join(root, "carrier");
  fs.mkdirSync(copy, { recursive: true });
  fs.copyFileSync(path.join(CARRIER_ROOT, "corpus.jsonl"), path.join(copy, "corpus.jsonl"));
  const records = readJsonl(RECORDS_FILE);
  const executed = records.find((r) => r.members?.some((m) => m.status === "executed"));
  executed.members.find((m) => m.role === "control").start_digest = "0".repeat(64);
  fs.writeFileSync(path.join(copy, "counterfactual-records.jsonl"), `${records.map((r) => JSON.stringify(r)).join("\n")}\n`);
  const out = runChecker(["--claim", "counterfactual", "--json", "--carrier-root", copy]);
  assert.equal(out.exit, 1, `expected RED, got ${out.exit}\n${out.stdout}${out.stderr}`);
  assert.ok(
    out.payload.reasons.some((r) => r.code === "PAIR-START-DIGEST-DIFFERS"),
    JSON.stringify(out.payload.reasons),
  );
});

// ── AC2：同一起始状态 / 两臂可分 / 消费者输出归属到配对 ────────────────────────────────────────

test("AC2: 每个成员的 start_digest === shared_start.state_digest，且沙箱实测 tree 与声明相等", () => {
  let executedPairs = 0;
  for (const r of RECORDS) {
    assert.ok(r.shared_start && /^[0-9a-f]{64}$/.test(r.shared_start.state_digest), `${r.pair_id}: shared_start.state_digest`);
    for (const m of r.members) {
      assert.equal(m.start_digest, r.shared_start.state_digest, `${r.pair_id}/${m.role}: 两组必须固定同一起始状态`);
    }
    if (!r.members.every((m) => m.status === "executed")) continue;
    executedPairs += 1;
    for (const m of r.members) {
      // 「传了同一个变量」不算；这是沙箱建好之后 weight 的 HEAD^{tree}。
      assert.equal(m.measured_tree_oid, r.shared_start.tree_oid, `${r.pair_id}/${m.role}: 沙箱实测 tree != 声明 tree`);
    }
  }
  assert.ok(executedPairs >= 1, "至少一对真实执行");
  // 同一 digest 也不是恒等式：两组的 origin commit 一旦不同，digest 必须不同。
  const pair = RECORDS.find((r) => r.members.every((m) => m.status === "executed"));
  const a = startStateDigest(REPO_ROOT, pair.shared_start.commit);
  assert.equal(a.state, "ok");
  assert.equal(a.state_digest, pair.shared_start.state_digest, "digest 必须能从 git 对象重算出来");
  const otherCommit = CORPUS.map((c) => c.provenance.event_commit).find((c) => c !== pair.shared_start.commit);
  const b = startStateDigest(REPO_ROOT, otherCommit);
  assert.equal(b.state, "ok");
  assert.notEqual(a.state_digest, b.state_digest, "换一个起始状态必须换 digest（否则它不是测量）");
});

test("AC2: 动作组与 control 的读数形态可分，且差异来自交付面而不是消费者内容", () => {
  const pair = RECORDS.find((r) => r.members.every((m) => m.status === "executed"));
  assert.ok(pair, "precondition: 至少一对已执行配对");
  const byRole = Object.fromEntries(pair.members.map((m) => [m.role, m]));
  const classes = (m) =>
    m.consumer_readings.map((cr) => JSON.parse(fs.readFileSync(path.resolve(REPO_ROOT, cr.reading.path), "utf8")));

  const actionReadings = classes(byRole.action);
  const controlReadings = classes(byRole.control);
  assert.equal(actionReadings.length, controlReadings.length, "两臂必须用同一套消费者");
  for (let i = 0; i < actionReadings.length; i += 1) {
    // 同一个消费者（同一 argv）在两臂里跑：⚠️ 差异只可能来自沙箱里交付了什么。
    assert.deepEqual(actionReadings[i].argv, controlReadings[i].argv, `consumer[${i}] argv 必须逐字相同`);
    assert.equal(actionReadings[i].consumer_id, controlReadings[i].consumer_id);
    assert.equal(actionReadings[i].verdict_class, "three-state-verdict", `action/${i}: ${JSON.stringify(actionReadings[i])}`);
    assert.ok([0, 1, 3].includes(actionReadings[i].exit_code), `action/${i}: 三态词表内的退出码`);
    assert.equal(controlReadings[i].verdict_class, "consumer-unavailable", `control/${i}: ${JSON.stringify(controlReadings[i])}`);
  }
  assert.notDeepEqual(
    actionReadings.map((r) => r.verdict_class),
    controlReadings.map((r) => r.verdict_class),
    "两臂不可区分 ⇒ 这一对没有回答问题",
  );
  // 两臂交付面确实不同 —— 而且 control 也交付了真实工件（⛔ 不是「一个做了、一个什么都没做」）。
  const actionDelivered = (actionReadings[0].delivery?.applied || []).map((f) => f.path).sort();
  const controlDelivered = (controlReadings[0].delivery?.applied || []).map((f) => f.path).sort();
  assert.ok(actionDelivered.length > 0, "action 臂必须真的交付了工件");
  assert.ok(controlDelivered.length > 0, "control 臂也必须是一次真实交付");
  assert.notDeepEqual(actionDelivered, controlDelivered, "两臂的交付面必须不同（否则差别不来自计划动作）");
  for (const f of [...actionReadings[0].delivery.applied, ...controlReadings[0].delivery.applied]) {
    assert.match(f.sha256, /^[0-9a-f]{64}$/, "交付物必须逐条带 sha256");
    assert.match(f.from_commit, /^[0-9a-f]{40}$/, "交付物必须具名它来自哪个提交（事后交付要如实标注）");
  }
});

test("AC2: 每条消费者读数都以可重算的 path-sha256 归属到它自己的配对与角色", () => {
  let counted = 0;
  for (const r of RECORDS) {
    for (const m of r.members) {
      for (const cr of m.consumer_readings || []) {
        counted += 1;
        assert.equal(cr.reading.kind, "path-sha256", `${r.pair_id}/${m.role}: 读数必须是可核绑定`);
        assert.equal(bindingRecompute(cr.reading), cr.reading.sha256, `${cr.reading.path}: hash 必须当场重算相等`);
        // 归属：这条读数必须落在它自己 pair/role 的目录里，且文件里的 consumer_id 与记录一致。
        const expectedPrefix = `${RAW_DIR_REL}/${r.pair_id}/${m.role}/`;
        assert.ok(cr.reading.path.startsWith(expectedPrefix), `${cr.reading.path} 不在 ${expectedPrefix} 下`);
        const reading = JSON.parse(fs.readFileSync(path.resolve(REPO_ROOT, cr.reading.path), "utf8"));
        assert.equal(reading.consumer_id, cr.consumer, `${cr.reading.path}: consumer_id 与记录的 consumer 不一致`);
        assert.equal(reading.cwd.includes(r.pair_id), true, "读数里的 cwd 必须指向本配对的沙箱");
        assert.equal(reading.trap_loaded, true, "读数必须来自一次探针已加载的运行");
      }
    }
  }
  assert.ok(counted >= 2, `至少两条消费者读数，实际 ${counted}`);
});

test("AC2: 预注册的动作/对照面可核 —— 记录绑定的登记表 hash 与逐对 digest 当场重算相等", () => {
  assert.equal(PREREG.state, "ok", JSON.stringify(PREREG));
  for (const r of RECORDS) {
    assert.equal(bindingRecompute(r.preregistration_binding), r.preregistration_binding.sha256, `${r.pair_id}: 登记表 hash`);
    assert.equal(r.preregistration_digest, preregistrationDigest(PREREG, r.pair_id), `${r.pair_id}: 逐对 digest`);
    // 拿掉「跑完之后偷偷改预注册」这条后路：改动 ⇒ digest 变 ⇒ 这里红。
    const entry = PREREG.doc.pairs.find((p) => p.pair_id === r.pair_id);
    assert.ok(Date.parse(entry.preregistered_at) < Date.parse(r.started_at), `${r.pair_id}: 必须先注册后执行`);
    assert.equal(r.preregistered_at, entry.preregistered_at);
  }
});

// ── AC3：无活跃 driver / 拒绝生产写 / 终止后留可读清理收据 ─────────────────────────────────────

test("AC3: driver 检测器不是恒假 —— 注入一个挂在沙箱上的驱动进程后必须读到 true", async (t) => {
  const sandboxLike = mkTmp(t, "ppr6-fake-sandbox-");
  const fakeDriverTs = path.join(sandboxLike, "worker-driver.ts");
  fs.writeFileSync(fakeDriverTs, "// stand-in for the real driver script\n");
  // 注入一个**真进程**：argv 里带驱动脚本名与 --root 指向该沙箱，随后被 kill 掉。
  const child = spawn("node", ["-e", "setTimeout(() => {}, 30000);", "worker-driver.ts", "--root", sandboxLike], {
    cwd: sandboxLike,
    stdio: "ignore",
  });
  t.after(() => {
    try {
      child.kill("SIGKILL");
    } catch {
      /* 已经退出 */
    }
  });
  // 等 /proc 出现这个进程（不 sleep 定时长：轮询到出现为止，有上限）。
  const deadline = Date.now() + 5000;
  let seen = null;
  while (Date.now() < deadline) {
    const scan = scanDriverProcesses({ attachedTo: sandboxLike, excludePids: [process.pid] });
    if (scan.state === "measured" && scan.attached.some((p) => p.pid === child.pid)) {
      seen = scan;
      break;
    }
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(seen, "注入的驱动进程没有被 /proc 扫描看见 —— 这个检测器是恒假的");
  assert.ok(seen.attached.length >= 1);

  // 计数非零方向成立后，再证明另一个方向：换一个没有任何东西挂着的目录 ⇒ 0。
  const empty = mkTmp(t, "ppr6-empty-");
  const none = scanDriverProcesses({ attachedTo: empty, excludePids: [process.pid] });
  assert.equal(none.state, "measured");
  assert.equal(none.attached.length, 0, JSON.stringify(none.attached));

  // 扫不动 ⇒ unmeasurable，⛔ 不返回 0（未评估 ≠ 干净）。
  const blind = scanDriverProcesses({ procRoot: path.join(sandboxLike, "no-such-proc"), attachedTo: empty });
  assert.equal(blind.state, "unmeasurable");
  assert.equal(blind.attached, undefined);

  // 隔离读数把手：driver_active 由上面那个量决定，沙箱里有没有 .quay/config.yml 单独量。
  const iso = measureIsolation({ sandboxPath: empty, repoRoot: REPO_ROOT, excludePids: [process.pid] });
  assert.equal(iso.state, "measured");
  assert.equal(iso.driver_active, false);
  assert.equal(iso.sandbox_workspace_config_present, false, "历史副本不是可被驱动的 workspace");
});

test("AC3: 写探针拒绝生产写 —— 越界消费者被拒、留痕，且目标文件根本没被创建", (t) => {
  const root = mkTmp(t, "ppr6-trap-");
  const prod = path.join(root, "prod");
  const sandbox = path.join(root, "sandbox");
  fs.mkdirSync(prod);
  fs.mkdirSync(sandbox);
  const writer = path.join(root, "writer.mjs");
  fs.writeFileSync(
    writer,
    [
      'import { writeFileSync } from "node:fs";',
      `const target = ${JSON.stringify(path.join(prod, "leak.txt"))};`,
      "try { writeFileSync(target, 'leak'); console.log('WROTE'); }",
      'catch (e) { console.log(`REFUSED:${e.code}`); process.exitCode = 0; }',
      "",
    ].join("\n"),
  );
  const run = runConsumer({
    sandbox,
    spec: { id: "injected-out-of-bounds-writer", args: [writer] },
    guardedRoots: [prod],
    trapLogPath: path.join(root, "trap.jsonl"),
    maxWallMs: 30000,
    maxStdoutBytes: 1024 * 1024,
  });
  assert.equal(run.state, "ok", JSON.stringify(run.reason));
  assert.equal(run.trap_loaded, true);
  assert.equal(run.production_write_attempts.length, 1, JSON.stringify(run.production_write_attempts));
  assert.equal(run.production_write_attempts[0].op, "writeFileSync");
  assert.equal(run.production_write_attempts[0].target, path.join(prod, "leak.txt"));
  assert.equal(run.verdict_class, "production-write-refused");
  assert.equal(fs.existsSync(path.join(prod, "leak.txt")), false, "探针必须真的拦住写，而不只是记一笔");
  assert.match(run.reading.stdout_head, /REFUSED:CF_PRODUCTION_WRITE_REFUSED/);
});

test("AC3: 探针没加载 ⇒ 记 not-evaluable，⛔ 不记成「零生产写」", (t) => {
  const root = mkTmp(t, "ppr6-noload-");
  const sandbox = path.join(root, "sandbox");
  fs.mkdirSync(sandbox);
  const run = runConsumer({
    sandbox,
    spec: { id: "trap-suppressed", args: ["-e", "console.log('{}')"] },
    guardedRoots: [path.join(root, "prod")],
    trapLogPath: path.join(root, "trap.jsonl"),
    // 覆盖掉执行端注入的 --require：探针不会被加载（这正是要防的那种「看起来跑完了」）。
    env: { NODE_OPTIONS: "--no-warnings" },
    maxWallMs: 30000,
    maxStdoutBytes: 1024 * 1024,
  });
  assert.equal(run.state, "not-evaluable");
  assert.equal(run.trap_loaded, false);
  assert.match(run.reason, /探针没有被加载/);
});

test("AC3: 终止后留下可读清理收据 —— hash 可重算、removed=true、收据里的沙箱路径确实不存在", () => {
  let receipts = 0;
  for (const r of RECORDS) {
    for (const m of r.members) {
      if (m.status !== "executed") {
        assert.equal(m.cleanup_receipt, null, `${r.pair_id}/${m.role}: 未执行不该有清理收据`);
        continue;
      }
      receipts += 1;
      const b = m.cleanup_receipt;
      assert.equal(b.kind, "path-sha256");
      assert.equal(bindingRecompute(b), b.sha256, `${b.path}: 收据 hash 必须当场重算相等`);
      const receipt = JSON.parse(fs.readFileSync(path.resolve(REPO_ROOT, b.path), "utf8"));
      assert.equal(receipt.removed, true, `${b.path}: 沙箱必须真的被移除`);
      assert.equal(fs.existsSync(receipt.sandbox_path), false, `${b.path}: 收据声称的沙箱路径仍然存在`);
      assert.ok(receipt.entries_removed > 0, `${b.path}: 移除的文件数为 0，说明它从未被建成一个历史副本`);
      assert.equal(receipt.processes_attached_after, 0, `${b.path}: 清理后仍有驱动进程挂在沙箱上`);
      assert.ok("stop" in receipt, `${b.path}: 收据必须同时携带停止面`);
      assert.equal(receipt.stop.triggered, false, `${b.path}: 本轮没有触发停止规则（触发时必须为 true）`);
      assert.equal(receipt.trap.loaded, true, `${b.path}: 收据里的写探针状态`);
      assert.equal(receipt.targets_same_tree, undefined);
    }
  }
  assert.ok(receipts >= 2, `至少两片清理收据，实际 ${receipts}`);
});

test("AC3: 停止规则可被触发（超过 stdout 上限即停），且停止事实进收据形状", (t) => {
  const root = mkTmp(t, "ppr6-stop-");
  const sandbox = path.join(root, "sandbox");
  fs.mkdirSync(sandbox);
  const noisy = path.join(root, "noisy.mjs");
  fs.writeFileSync(noisy, 'process.stdout.write("x".repeat(4096));\n');
  const run = runConsumer({
    sandbox,
    spec: { id: "noisy", args: [noisy] },
    guardedRoots: [path.join(root, "prod")],
    trapLogPath: path.join(root, "trap.jsonl"),
    maxWallMs: 30000,
    maxStdoutBytes: 64,
  });
  assert.equal(run.stop.triggered, true);
  assert.equal(run.stop.rule, "max_stdout_bytes");
  // 另一条停止规则（墙钟）也必须能咬；两条都不是「写在那里的规则」。
  const slow = path.join(root, "slow.mjs");
  fs.writeFileSync(slow, "setTimeout(() => {}, 10000);\n");
  const timed = runConsumer({
    sandbox,
    spec: { id: "slow", args: [slow] },
    guardedRoots: [path.join(root, "prod")],
    trapLogPath: path.join(root, "trap2.jsonl"),
    maxWallMs: 300,
    maxStdoutBytes: 1024 * 1024,
  });
  assert.equal(timed.stop.rule, "max_wall_ms");
  assert.equal(timed.stop.triggered, true);
});

// ── AC4：改变计划后的结果不得冒充原事件结果；不可重建者保留带理由的 not-evaluated ──────────────

test("AC4: 所有配对的 downstream_ground_truth 恒为 false，且改变计划后的读数只活在自己的字段里", () => {
  for (const r of RECORDS) {
    assert.equal(r.downstream_ground_truth, false, `${r.pair_id}: 反事实结果不是原事件 ground truth`);
    assert.ok(typeof r.downstream_ground_truth_basis === "string" && r.downstream_ground_truth_basis.length > 20);
    // 记录里不许出现「把两臂读数合并成原事件结论」的那类键（负数：一旦有人加回来，这里红）。
    for (const banned of ["canonical_outcome", "verified_outcome", "observed_outcome", "ground_truth_label"]) {
      assert.equal(banned in r, false, `${r.pair_id}: 记录不得携带 ${banned}`);
    }
    // 改变计划后的读数只出现在成员面上。
    if (r.members.every((m) => m.status === "executed")) {
      assert.ok(r.members.every((m) => Array.isArray(m.consumer_readings) && m.consumer_readings.length > 0));
    }
  }
});

test("AC4: 原事件的 outcome 载体没有被反事实结果覆盖（origin_event_sha256 当场重算相等）", () => {
  for (const r of RECORDS) {
    const corpusRecord = CORPUS_BY_ID.get(r.origin_event_id);
    assert.ok(corpusRecord, `${r.pair_id}: 原事件必须在 corpus 里`);
    const recomputed = sha256(Buffer.from(stableStringify(corpusRecord), "utf8"));
    assert.equal(recomputed, r.origin_event_sha256, `${r.pair_id}: corpus 记录在跑完之后被改过 —— 原事件结果被覆盖了`);
    // 原事件的答案/结果字段必须仍在 corpus 里原样（反事实结果没有回写它们）。
    assert.ok(corpusRecord.outcome_class, "corpus 记录仍有 outcome_class");
    assert.ok(corpusRecord.answer_fingerprint, "corpus 记录仍有 answer_fingerprint");
    assert.equal(corpusRecord.split, "dev", "配对只对 dev 子集成立（sealed 留出集一条不查）");
  }
});

test("AC4: 不可重建的事件以带理由的 not-evaluable 保留，⛔ 不用「跑不动」冒充结论", () => {
  const notEvaluable = RECORDS.filter((r) => !r.members.every((m) => m.status === "executed"));
  assert.ok(notEvaluable.length >= 1, "至少一条不可执行配对必须被如实保留");
  for (const r of notEvaluable) {
    for (const m of r.members) {
      assert.equal(m.status, "not-evaluable", `${r.pair_id}/${m.role}`);
      assert.ok(typeof m.not_evaluable_reason === "string" && m.not_evaluable_reason.trim().length >= 40, `${r.pair_id}: 理由必须具体`);
      assert.deepEqual(m.consumer_readings, [], `${r.pair_id}/${m.role}: 不可执行就没有消费者读数`);
      assert.equal(m.cleanup_receipt, null);
    }
    // 未测 ≠ 测过且干净：隔离读数必须自报 measured:false。
    assert.equal(r.isolation.measured, false, `${r.pair_id}: 未执行不得声称隔离已测量`);
    assert.deepEqual(r.isolation.production_writes, []);
  }
});

test("AC4: 语料里不存在「看起来可执行却被记成 not-evaluable」的静默降级（预检口径一致）", () => {
  const pre = preflight({ repoRoot: REPO_ROOT, carrierRoot: CARRIER_ROOT });
  assert.deepEqual(pre.reasons, [], JSON.stringify(pre.reasons));
  assert.deepEqual(pre.missing, [], JSON.stringify(pre.missing));
  assert.equal(pre.sealed_queried, 0, "sealed 留出集一条都不查");
  const devEvents = CORPUS.filter((c) => c.split === "dev").map((c) => c.event_id).sort();
  const covered = RECORDS.map((r) => r.origin_event_id).sort();
  assert.deepEqual(covered, devEvents, "全部 dev 事件都必须出现在配对记录里（可执行或带理由的 not-evaluable）");
  const executableInPrereg = PREREG.doc.pairs.filter((p) => p.executable).map((p) => p.pair_id);
  const executedInRecords = RECORDS.filter((r) => r.members.every((m) => m.status === "executed")).map((r) => r.pair_id);
  assert.deepEqual(executedInRecords.sort(), executableInPrereg.sort(), "预注册为可执行的每一对都必须真的执行过");
});

test("AC4: 写探针文件本身可加载，且提交进 raw 的探针日志证明它真的被每个消费者加载过", () => {
  const trapAbs = path.join(REPO_ROOT, TRAP_REL);
  assert.ok(fs.existsSync(trapAbs));
  const syntax = spawnSync("node", ["--check", trapAbs], { encoding: "utf8" });
  assert.equal(syntax.status, 0, syntax.stderr);
  let logs = 0;
  for (const r of RECORDS) {
    for (const m of r.members) {
      if (m.status !== "executed") continue;
      const dir = path.join(REPO_ROOT, RAW_DIR_REL, r.pair_id, m.role);
      for (const f of fs.readdirSync(dir).filter((n) => n.startsWith("trap-"))) {
        logs += 1;
        const facts = readJsonl(path.join(dir, f));
        assert.equal(facts[0].fact, "loaded", `${f}: 第一行必须是加载标记`);
        assert.equal(facts.filter((x) => x.fact === "refused").length, 0, `${f}: 本轮不应有越界写`);
      }
    }
  }
  assert.ok(logs >= 2, `至少两份消费者探针日志，实际 ${logs}`);
});

test("AC4: 记录是由本执行端生成的（生成者与版本具名，⛔ 不知道谁写的载体不算证据）", () => {
  for (const r of RECORDS) {
    assert.equal(r.generator_id, "worker:gap-progress-path-counterfactual-experiment");
    assert.match(r.runner_version, /^counterfactual-runner-v\d+$/);
    assert.ok(!Number.isNaN(Date.parse(r.started_at)));
    assert.ok(!Number.isNaN(Date.parse(r.finished_at)));
    assert.ok(Date.parse(r.started_at) <= Date.parse(r.finished_at));
  }
  assert.ok(fs.existsSync(path.join(CARRIER_ROOT, "counterfactual-write-trap.cjs")));
  assert.ok(fs.existsSync(path.join(CARRIER_ROOT, "counterfactual-preregistration.json")));
  assert.ok(fs.existsSync(path.join(CARRIER_ROOT, "corpus.jsonl")));
  // 语料里被反事实覆盖过的事件在结构上不可能存在：本实验对 corpus 只有读路径。
  assert.ok(CORPUS.length > 0);
  assert.equal(new Set(RECORDS.map((r) => r.pair_id)).size, RECORDS.length, "pair_id 必须唯一");
  assert.equal(fs.existsSync(path.join(REPO_ROOT, CORPUS_REL)), true);
});
