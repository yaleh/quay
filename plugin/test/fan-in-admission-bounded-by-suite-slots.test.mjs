// @test-group serial
// fan-in-admission-bounded-by-suite-slots.test.mjs — 机械 fan-in 的准入按 suite 槽数限流
// (tasks/gap-fan-in-admission-bounded-by-suite-slots).
//
// THE DEFECT THIS CLOSES (2026-12-14 直接量): `.quay/worker-round.jsonl` 同一时刻最多 5 个任务在飞
// (loop.concurrency: 4 + 20:33/20:46 两批共 7 个 todo→ready), 而 suite 槽 S=1
// (`.quay/verification-round.jsonl` 的 `concurrentSuiteSlots:1`, 同批记录里 `concurrentSuitesRunning:3`)。
// 21:49 三个机械 fan-in 同时进入验证段: 一个拿到槽跑 941s, 另外两个在槽外等满 900s 被静默看门狗杀掉。
// 更关键的是 **candidate-base 在排队【之前】读取** —— 等了两轮 suite 的 fan-in, 落地时 baseSha 已旧约
// 30 分钟 (`.quay/fan-in-validated-candidates.jsonl` 的 6 次 base-advanced 里 3 次集中在同一任务的三连试)。
//
// 本文件验证的判据不是「少排一会」, 而是「**candidate-base 必须在拿到许可之后才读取**」:
//   AC1 — S+1 个并发机械 fan-in (fake suite): 第 S+1 个的 `candidate-base` 时刻晚于第 1 个的 `suite-end`
//         (共享载体 `.quay/fan-in-step-trace.jsonl` 的读数)。
//   AC2 — 这三类事件行由**生产 writer** (`worker-fan-in.ts` 的 `trace()`/`traceSuiteEvent()`) 写出, ⛔ 不是
//         测试手写进 jsonl; 且断言里的 S 是 `suiteLockSlotCount`/`suite_slot_count` 解析出来的 (跨语言
//         I4 对照), ⛔ 不是字面量。
//   AC3 — 无并发时准入不引入额外等待 (`suite-admission` 的 waited_ms ≈ 0), 且单任务 fan-in 的
//         `candidate-base`→`suite-start` 间隔与改前同量级 (改前/改后读数写在任务体)。
//   AC4 — 步骤序列 (无锁段 → 锁段) 不变: `suite-admission` → `candidate-base` → `merge-develop` →
//         … → `suite-start` → `suite-end` → … → `ff` → `release-suite-admission`, 且落地锁仍在 suite
//         【之后】才取 (锁外验证协议逐字不变)。
//
// Run:
//   node --test plugin/test/fan-in-admission-bounded-by-suite-slots.test.mjs
//
// 夹具纪律: 全部在 mkdtemp 临时仓库里跑 (⛔ 不碰本仓 .quay / 生产锁); suite 是 fake 命令
// (`echo; sleep; exit 0`), ⛔ 不跑 19min 全量套件。

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { runMechanicalFanIn } from "../scripts/worker-fan-in.ts";
import { suiteLockSlotCount, suiteAdmissionSlotPaths } from "../scripts/suite-lock-slots.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const SCRIPTS_DIR = path.join(REPO_ROOT, "plugin", "scripts");
const SLOT_LIB = path.join(SCRIPTS_DIR, "suite-slot-lib.sh");
// hermetic 仓库没有 packages/, 故把 ff 持锁段的 TS 模块钉到真仓的副本 (同
// fan-in-driver-mechanical-orchestration.test.mjs 的 P2 seam)。
const FF_MERGE_MODULE = path.join(REPO_ROOT, "packages", "quay", "src", "fan-in", "ff-merge.ts");

function git(cwd, ...args) {
  return spawnSync("git", ["-C", cwd, ...args], { encoding: "utf8" });
}

/** 任务体: status=ready + Touches 覆盖实现文件与任务体 + AC/DoD 全勾 (ac-precheck 的 fail-fast 闸)。 */
function taskBody(id) {
  return [
    "---",
    `id: ${id}`,
    "title: fan-in admission test",
    "status: ready",
    "labels: []",
    "extra: {}",
    "---",
    "## Proposal",
    "test",
    "## Plan",
    "test",
    "## Touches",
    `- docs/${id}.md`,
    `- tasks/${id}.md`,
    "## Acceptance Criteria",
    "- [x] AC1 landed",
    "## Definition of Done",
    "- [x] landed",
    "",
  ].join("\n");
}

/** 建一个 hermetic 仓库 + 每个 id 一棵 task worktree (develop 上有任务文件, worktree 分支上有实现提交)。
 *  develop 脱离主检出: ff 退化为纯 ref 更新, 两条并发 fan-in 不争同一个工作树。 */
function makeRepoWithWorktrees(ids) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "fanin-admission-"));
  const repo = path.join(base, "repo");
  fs.mkdirSync(repo, { recursive: true });
  git(repo, "init", "-q");
  git(repo, "config", "user.name", "fanin-admission-test");
  git(repo, "config", "user.email", "admission@example.com");
  git(repo, "branch", "-M", "develop");
  // scripts/test.sh 是 classify-delta 的 registry 载体 (空 registry ⇒ docs/、tasks/ 判 doc)。
  fs.mkdirSync(path.join(repo, "scripts"), { recursive: true });
  fs.writeFileSync(path.join(repo, "scripts", "test.sh"), "#!/usr/bin/env bash\nexit 0\n", "utf8");
  fs.mkdirSync(path.join(repo, "tasks"), { recursive: true });
  for (const id of ids) fs.writeFileSync(path.join(repo, "tasks", `${id}.md`), taskBody(id), "utf8");
  git(repo, "add", "-A");
  git(repo, "commit", "-q", "-m", "base");

  const worktrees = new Map();
  for (const id of ids) {
    const wt = path.join(base, `wt-${id}`);
    git(repo, "worktree", "add", wt, "-b", `task/${id}`);
    fs.mkdirSync(path.join(wt, "docs"), { recursive: true });
    fs.writeFileSync(path.join(wt, "docs", `${id}.md`), `# ${id}\n`, "utf8");
    git(wt, "add", "-A");
    git(wt, "commit", "-q", "-m", `implement ${id}`);
    worktrees.set(id, wt);
  }
  // 主检出停 doc-only 工作分支 (⛔ 不停 develop: ff 要能纯 ref 更新)。
  git(repo, "checkout", "-q", "-b", "develop-work");
  return { base, repo, worktrees, slotBase: path.join(base, "full-suite.lock") };
}

/** 一次机械 fan-in (develop 目标, fake suite)。`suiteSeconds` 是 bash `sleep` 的秒数 (可带小数)。 */
function runFanIn(fx, id, suiteSeconds) {
  return runMechanicalFanIn({
    task: id,
    worktree: fx.worktrees.get(id),
    root: fx.repo,
    runId: `adm-run-${id}`,
    mergeTarget: "develop",
    forceSuite: true,
    scriptsDir: SCRIPTS_DIR,
    ffMergeModule: FF_MERGE_MODULE,
    slotBase: fx.slotBase,
    slotLib: SLOT_LIB,
    silenceMs: 120_000,
    suiteCapture: path.join(fx.base, `suite-${id}.env`),
    suiteLogFile: path.join(fx.base, `suite-${id}.log`),
    // fake suite: 真睡一会 ⇒ 排队者结构上必然落在它之后 (无 sleep 时两条 fan-in 可能在同一毫秒取值)。
    suiteCommand: ["bash", "-c", `echo suite-running-${id}; sleep ${suiteSeconds}; exit 0`],
    scopedGateCommand: ["true"],
    docCheckCommand: ["true"],
  });
}

/** 共享步骤 trace 载体 (生产 writer appendFanInStepTrace 的落点)。 */
function readSharedTrace(repo) {
  const file = path.join(repo, ".quay", "fan-in-step-trace.jsonl");
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
}

/** 单次 fan-in 的 per-run 过程日志 (trace() 的落点; 全步骤 + 时序)。 */
function readRunLog(repo, task, runId) {
  const file = path.join(repo, ".quay", `fan-in-${task}-${runId}.log`);
  if (!fs.existsSync(file)) return [];
  return fs
    .readFileSync(file, "utf8")
    .split("\n")
    .filter((l) => l.trim() !== "")
    .map((l) => JSON.parse(l));
}

/** 某任务在某 runId 下的第一条某步骤事件 (共享载体)。 */
function sharedEvent(events, task, step) {
  return events.find((e) => e.task === task && e.step === step) ?? null;
}

function tsOf(ev) {
  return Date.parse(ev.ts);
}

// ── AC1 + AC2: S+1 并发 ⇒ 第 S+1 个的 candidate-base 晚于第 1 个的 suite-end ─────────────────────
test("AC1/AC2 — S+1 个并发机械 fan-in 的准入: 第 S+1 个的 candidate-base 晚于第 1 个的 suite-end (生产 writer 的共享 trace 读数)", async () => {
  // S 从 SSOT 解析 (⛔ 不是字面量): bash canonical 与 TS canonical 必须一致 (I4 跨语言对照)。
  const sBase = fs.mkdtempSync(path.join(os.tmpdir(), "fanin-admission-s-"));
  const slotBase = path.join(sBase, "full-suite.lock");
  const S = suiteLockSlotCount(slotBase);
  const bashS = spawnSync("bash", ["-c", `source "${SLOT_LIB}"; suite_slot_count "${slotBase}"`], {
    encoding: "utf8",
  }).stdout.trim();
  assert.equal(bashS, String(S), `suite_slot_count (bash) must equal suiteLockSlotCount (TS): ${bashS} vs ${S}`);
  assert.ok(S >= 1, `the SSOT must resolve a slot count >= 1, got ${S}`);
  // 槽路径由 S 生成 (⛔ 不是写死的两个)。
  assert.deepEqual(
    suiteAdmissionSlotPaths(slotBase),
    Array.from({ length: S }, (_, i) => `${slotBase}.admission.${i}`),
    "admission slot paths must be generated from the same S",
  );
  fs.rmSync(sBase, { recursive: true, force: true });

  const ids = Array.from({ length: S + 1 }, (_, i) => `adm-task-${i + 1}`);
  const f = makeRepoWithWorktrees(ids);
  assert.equal(suiteLockSlotCount(f.slotBase), S, "the fixture's slot base must resolve to the S read above");
  try {
    // 负控制的前置断言 (能取假): 共享载体在跑之前不存在 ⇒ 下面读到的每一行都只能是生产 writer 写的。
    const traceFile = path.join(f.repo, ".quay", "fan-in-step-trace.jsonl");
    assert.equal(fs.existsSync(traceFile), false, "the shared step-trace carrier must not exist before the runs (the test never writes it)");

    // 并发起 S+1 个机械 fan-in (⛔ 串行: 串行无法观测「排队期落在 candidate-base 之前」)。
    const results = await Promise.all(ids.map((id) => runFanIn(f, id, 1.5)));
    for (const [i, r] of results.entries()) {
      assert.equal(r.outcome, "landed", `fan-in ${ids[i]} must land (step=${r.step} reason=${r.reason})`);
      assert.equal(r.suiteOutcome, "done", `fan-in ${ids[i]}'s suite must be done`);
    }

    const events = readSharedTrace(f.repo);
    // AC2 (半 1): 三类事件行都在【共享】载体上, 且都是生产 writer 的形状 (event=step-end + 本轮的 task/runId)
    // ⇒ ⛔ 不是测试手写 (测试根本没有写这个文件的代码路径)。
    const rows = [];
    for (const id of ids) {
      const candidateBase = sharedEvent(events, id, "candidate-base");
      const suiteStart = sharedEvent(events, id, "suite-start");
      const suiteEnd = sharedEvent(events, id, "suite-end");
      assert.ok(candidateBase, `${id}: candidate-base must be mirrored to the shared carrier`);
      assert.ok(suiteStart, `${id}: suite-start must be in the shared carrier`);
      assert.ok(suiteEnd, `${id}: suite-end must be in the shared carrier`);
      for (const ev of [candidateBase, suiteStart, suiteEnd]) {
        assert.equal(ev.event, "step-end", `${id}/${ev.step}: production writer shape (event=step-end)`);
        assert.equal(ev.runId, `adm-run-${id}`, `${id}/${ev.step}: event must carry THIS run's runId`);
        assert.equal(typeof ev.durationMs, "number", `${id}/${ev.step}: durationMs must be a real reading`);
      }
      rows.push({ id, candidateBase, suiteStart, suiteEnd });
    }

    // AC1 (能取假, 负控制): 按 candidate-base 排序 —— 第 1 个（最早拿到许可的）的 suite-end 必须【早于】
    // 最后一个（第 S+1 个）的 candidate-base。修前: candidate-base 读在排队之前 ⇒ 全部 fan-in 的
    // candidate-base 都早于第一个 suite-end ⇒ 本断言红。
    rows.sort((a, b) => tsOf(a.candidateBase) - tsOf(b.candidateBase));
    const first = rows[0];
    const last = rows[rows.length - 1];
    assert.ok(
      tsOf(last.candidateBase) > tsOf(first.suiteEnd),
      `the ${rows.length}th fan-in's candidate-base (${last.candidateBase.ts}) must be LATER than the 1st's suite-end (${first.suiteEnd.ts}) — ` +
        "otherwise candidate-base is still read BEFORE the admission permit (the stale-base defect)",
    );

    // AC2 (半 2): 准入事件自己带 S 与来源 —— 断言里的 S 是解析出来的, ⛔ 不是字面量。
    for (const id of ids) {
      const admission = sharedEvent(events, id, "suite-admission");
      assert.ok(admission, `${id}: the suite-admission event must be recorded`);
      assert.equal(admission.slots, S, `${id}: the recorded S must be the SSOT value ${S}, got ${admission.slots}`);
      assert.ok(
        ["seam", "file", "knob", "default"].includes(admission.source),
        `${id}: the recorded S source must be one of the four (硬规则 3b), got ${admission.source}`,
      );
      assert.equal(typeof admission.waited_ms, "number", `${id}: the queueing duration must be a real reading`);
    }
    // 最后一个（排队者）真的【等过】——否则本测试没有覆盖到排队期（恒真断言的风险面）。
    const lastAdmission = sharedEvent(events, last.id, "suite-admission");
    assert.ok(lastAdmission.waited_ms > 0, `the queued fan-in must record a non-zero wait, got ${lastAdmission.waited_ms}ms`);

    // 证据片段（AC1/AC2 的贴读数面）: 三类事件的时刻 + 准入读数。
    console.log("── AC1/AC2 共享载体片段 (.quay/fan-in-step-trace.jsonl) ──");
    console.log(`S=${S} (source=${lastAdmission.source}) read via suite_slot_count/suiteLockSlotCount`);
    for (const row of rows) {
      console.log(
        JSON.stringify({
          task: row.id,
          "suite-admission": sharedEvent(events, row.id, "suite-admission"),
          "candidate-base": { ts: row.candidateBase.ts, baseSha: row.candidateBase.baseSha },
          "suite-start": { ts: row.suiteStart.ts },
          "suite-end": { ts: row.suiteEnd.ts },
        }),
      );
    }
  } finally {
    fs.rmSync(f.base, { recursive: true, force: true });
  }
});

// ── AC3: 无并发时准入不引入额外等待 ─────────────────────────────────────────────────────────────
test("AC3 — 单任务 fan-in: 准入立即取得 (waited_ms ≈ 0), candidate-base→suite-start 间隔保持同量级", async () => {
  const f = makeRepoWithWorktrees(["adm-solo"]);
  try {
    const r = await runFanIn(f, "adm-solo", 0.3);
    assert.equal(r.outcome, "landed", `single fan-in must land (step=${r.step} reason=${r.reason})`);

    const events = readSharedTrace(f.repo);
    const admission = sharedEvent(events, "adm-solo", "suite-admission");
    const candidateBase = sharedEvent(events, "adm-solo", "candidate-base");
    const suiteStart = sharedEvent(events, "adm-solo", "suite-start");
    assert.ok(admission && candidateBase && suiteStart, "the three events must be recorded");

    // 无并发 ⇒ 无排队: 准入本身只花一次 flock 探测 (亚秒)。⛔ 不用「等于 0」——一个结构上不可能取正的量
    // 不是测量; 上界 1000ms 是「一次本地 flock 探测」的量级。
    assert.ok(admission.waited_ms < 1000, `no contention ⇒ no queueing, got waited_ms=${admission.waited_ms}`);

    // 单任务 fan-in 的 candidate-base → suite-start 间隔: 改前的生产读数在任务体的 ## Evidence 段
    // (同一 hermetic 夹具改前/改后各一条)。上界取「各闸都是 stub 命令」的量级 (10s)，⛔ 不把上界当目标。
    const intervalMs = tsOf(suiteStart) - tsOf(candidateBase);
    assert.ok(intervalMs >= 0, `candidate-base must precede suite-start, got ${intervalMs}ms`);
    assert.ok(intervalMs < 10_000, `candidate-base→suite-start must stay in the pre-change order of magnitude, got ${intervalMs}ms`);
    console.log(`── AC3 读数 ── suite-admission waited_ms=${admission.waited_ms} candidate-base→suite-start=${intervalMs}ms`);
  } finally {
    fs.rmSync(f.base, { recursive: true, force: true });
  }
});

// ── AC4: 步骤序列 (无锁段 → 锁段) 不变 ─────────────────────────────────────────────────────────
test("AC4 — 步骤序列不变: suite-admission → candidate-base → merge-develop → … → suite-start → suite-end → … → ff → release-suite-admission; 落地锁仍在 suite 之后才取", async () => {
  const f = makeRepoWithWorktrees(["adm-seq"]);
  try {
    const r = await runFanIn(f, "adm-seq", 0.2);
    assert.equal(r.outcome, "landed", `fan-in must land (step=${r.step} reason=${r.reason})`);

    const log = readRunLog(f.repo, "adm-seq", "adm-run-adm-seq");
    const idx = (step) => log.findIndex((e) => e.step === step);
    const order = [
      "suite-admission",
      "candidate-base",
      "merge-develop",
      "suite-start",
      "suite-end",
      "ff",
      "release-suite-admission",
      "cleanup",
    ];
    for (const step of order) {
      assert.ok(idx(step) >= 0, `step ${step} must be recorded in the per-run trace`);
    }
    for (let i = 1; i < order.length; i++) {
      assert.ok(
        idx(order[i - 1]) < idx(order[i]),
        `step order must be unchanged: ${order[i - 1]} (${idx(order[i - 1])}) must precede ${order[i]} (${idx(order[i])})`,
      );
    }
    // 锁外验证协议逐字不变: 落地锁 (acquire-fan-in-lock) 在 suite 结束【之后】才取。
    assert.ok(
      idx("acquire-fan-in-lock") > idx("suite-end"),
      "the landing lock must still be taken AFTER the suite (lock-outside verification)",
    );
    // 释放恰好一次 (⛔ 不靠每条 return 记得释放 —— 那正是队列永久卡死的成因)。
    assert.equal(log.filter((e) => e.step === "release-suite-admission").length, 1, "the admission permit is released exactly once");
    console.log(`── AC4 步骤序列 ── ${order.join(" → ")} (acquire-fan-in-lock after suite-end)`);
  } finally {
    fs.rmSync(f.base, { recursive: true, force: true });
  }
});
