// @test-group engine
// worker-driver-retry-classification.test.mjs — gap-fan-in-suite-red-with-no-attributable-test-still-
// redispatches-worker：suite 红但【归因不出任何失败测试文件】时，driver 的【后续动作】必须跟读数分叉。
//
// 缺陷：`insufficient-data-fallback`（判不出归因）与「已归因的实现缺陷」走【同一条】重派路径 ⇒
// 每轮烧一个完整 claude 会话，而那份 suite 日志里【没有 worker 能修的东西】（真因是 suite 调用契约/
// 基建）。实测（本仓库 worker-round.jsonl 全量 291 条判定）：insufficient-data-fallback 占 127 条（44%）。
// 硬规则 3b 的变体：一个【读不懂】的状态不得触发与「已读懂且判为缺陷」相同的动作。
//
// 本文件只测【判定与接线】；真实第三方项目上的端到端观测见任务 DoD 的验证记录（⛔ fixture 不算测量，
// 硬规则 4 推论三）。
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";

import {
  judgeRetryExemption,
  decideExitedNotLandedAction,
  suiteLogContentHash,
  suiteLogBasenameFromOutcome,
  exitedNotLandedRecordsForTask,
  computeWorkerRoundRecord,
  defaultMechanicalSuiteCommand,
  failingTestFilesFromSuiteLog,
  parseSuiteLogFailures,
  parseStaticCheckFailures,
  namedArtifactHitsDelta,
  RETRY_EXEMPTION_WINDOW_MS_DEFAULT,
  readTaskStatus,
  WORKER_OUTCOME_REL,
  // gap-suite-refusal-counts-as-retryable-red — 重试预算豁免的单一真相源（判定 → 记账）。
  retryExemptionDoesNotCount,
  // gap-suite-infra-abort-retry-budget（AC1-AC6）：独立、有界、可重启重算的基建重试预算 + 已确认基建子类。
  readInfraBudget,
  confirmedInfraSubtype,
  INFRA_RETRY_BUDGET_DEFAULT,
  // ── PROMPT-COMPACT（gap-prompt-compact-driver-retry-packet）────────────────────────────────
  WORKER_PACKET_SCHEMA,
  PACKET_SAFETY_BOUNDARY_MARKERS,
  PACKET_REQUIRED_EVIDENCE,
  buildWorkerPacket,
  renderWorkerPacket,
  validateWorkerPacket,
  packetSafetyBoundariesPresent,
  estimatePromptTokens,
  decidePromptCompaction,
  replayPromptCompaction,
  workerPacketEnabled,
  workerPromptForTask,
  buildWorkerPrompt,
  buildContinueWorkerPrompt,
  continueStateForTaskUnchecked,
} from "../scripts/worker-driver.ts";
import {
  makeRoot,
  makeGitRoot,
  runGit,
  spawnResident,
  waitFor,
  readOutcomeLines,
  readRoundLines,
  writeTaskFile,
  rmSafe,
  REPO_ROOT,
} from "./helpers/worker-driver-harness.mjs";
// gap-suite-refusal-counts-as-retryable-red — 真实机械 fan-in 的 hermetic 夹具（同一份 helper，
// ⛔ 本文件不另抄一份 makeMechRepo/mechOpts）。
import {
  makeMechRepo,
  mechOpts,
  runMechanicalFanIn,
  SUITE_LOG_NOT_RUN_PREFIX,
} from "./helpers/worker-driver-fan-in-harness.mjs";
import { WorkerPool } from "../scripts/worker-pool.ts";
import { advanceRetryCap, reconcileNeedsHumanWithDisk } from "../scripts/driver-filters.ts";
// gap-suite-infra-abort-retry-budget（AC4）：状态事件的**生产写入器**（⛔ 测试不手搓载体 jsonl 形状——
// 边界身份三键必须由真实 carrier 产生，否则「身份稳定」这条断言测的是 fixture 而不是机制）。
import { appendTaskStatusEvent } from "../../packages/quay/src/domain/task-transition.ts";

// ── 夹具：真实的「归因不出」suite 日志（形状逐字取自第三方项目 quay-fleet 的两轮 fan-in 日志）──
// 关键性质：没有任何 `__PERFILE__ … passed=false` 行 ⇒ failingTestFilesFromSuiteLog = [] ⇒
// judgeRetryExemption 回退 insufficient-data-fallback（「日志里没有任何它能修的东西」）。
const UNATTRIBUTABLE_LOG = [
  "== quay-fleet test: 1 file(s) ==",
  "Could not find 'fleet-agent-sessions-transcript-endpoint'",
  "# tests 0",
  "# pass 0",
  "# fail 1",
  "# cancelled 0",
  "# suite red failed",
  "",
].join("\n");

// 另一份【同样归因不出，但内容不同】的日志（双向控制用：哈希判据必须能取假）。
const UNATTRIBUTABLE_LOG_B = UNATTRIBUTABLE_LOG.replace(
  "Could not find 'fleet-agent-sessions-transcript-endpoint'",
  "Could not find 'fleet-agent-sessions-screen-endpoint'",
);

// 可归因的 suite 日志（含 __PERFILE__ passed=false + 断言签名）——用来证「本改动不掐死正常重试」。
const ATTRIBUTABLE_LOG = [
  "__PERFILE__ duration_ms=10 plugin/test/some.test.mjs passed=false end_ms=1",
  "  AssertionError [ERR_ASSERTION]: probe must be alive",
  "",
].join("\n");

function writeSuiteLog(root, basename, text) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", basename), text, "utf8");
  return basename;
}

/** 追加一条 suite-red exited-not-landed outcome（生产载体 worker-outcome.jsonl，driver 的历史来源）。 */
function appendSuiteRedOutcome(root, taskId, ts, suiteLogBasename) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(
    path.join(root, WORKER_OUTCOME_REL),
    JSON.stringify({
      ts, task: taskId, final_state: "exited-not-landed", run_id: `r-${ts}`, session_id: "s",
      mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: suiteLogBasename },
    }) + "\n",
    "utf8",
  );
}

/** 一条 exited-not-landed outcome（step=suite，suiteLog 指向已写好的日志）。 */
function suiteRedOutcome(ts, suiteLogBasename) {
  return { ts, final_state: "exited-not-landed", mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: suiteLogBasename } };
}

function writeTaskWithTouches(root, taskId, touches) {
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.writeFileSync(
    path.join(root, "tasks", `${taskId}.md`),
    `---\nid: ${taskId}\nstatus: ready\n---\n\n## Proposal\n\nprose\n\n## Touches\n\n${touches.map((t) => `- ${t}`).join("\n")}\n`,
    "utf8",
  );
}

const NOW = Date.parse("2026-09-13T12:00:00.000Z");
const T0 = "2026-09-13T09:59:12.597Z"; // 真实 quay-fleet 第一轮
const T1 = "2026-09-13T10:05:41.985Z"; // 真实 quay-fleet 第二轮（日志与第一轮逐字节相同）

// ── AC1：归因不出的 suite 红 ⇒ 不重派，落 needs-human 终态；verdict 本身【仍然】如实记 ──────────

test("AC1 — 归因不出的 suite 红仍是 insufficient-data-fallback（读数如实，⛔ 不改判定名）", (t) => {
  const root = makeRoot("rcl-ac1-verdict");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a.log", UNATTRIBUTABLE_LOG);

  const j = judgeRetryExemption(root, "gap-a", suiteRedOutcome(T0, log), { nowMs: NOW });
  assert.equal(j.verdict, "insufficient-data-fallback", "归因不出的判定名不变（读数诚实：driver 一直知道自己判不出）");
  assert.deepEqual(j.failingTestFiles, [], "从日志提取不出任何失败测试文件");
  assert.match(j.reason, /no failing test file extracted/, "理由逐字点名「提取不出失败测试文件」");
});

test("AC1（首次）— 归因不出且无历史 ⇒ 允许至多一次重试（⛔ 不是无条件停：瞬时时仍可重试）", (t) => {
  const root = makeRoot("rcl-ac1-first");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a.log", UNATTRIBUTABLE_LOG);

  const outcome = suiteRedOutcome(T0, log);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "首次归因不出 ⇒ 照常计数重派（至多一次重试）");
  assert.match(d.reason, /one bounded retry/, "理由点名「有界的一次重试」");
});

test("AC1（负控制，本任务要害）— 上一轮同为归因不出 ⇒ stop-terminal：不重派 + 记录判定与理由", (t) => {
  const root = makeRoot("rcl-ac1-stop");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const logA = writeSuiteLog(root, "fan-in-suite-gap-a-1.log", UNATTRIBUTABLE_LOG);
  writeSuiteLog(root, "fan-in-suite-gap-a-2.log", UNATTRIBUTABLE_LOG_B); // 内容不同 ⇒ 停因是「有界重试用尽」而非哈希
  appendSuiteRedOutcome(root, "gap-a", T0, logA); // 上一轮（真实载体）

  const outcome = suiteRedOutcome(T1, "fan-in-suite-gap-a-2.log");
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  // 改前：advanceRetryCap 记 1 (< 3) ⇒ 照常重派 ⇒ 第 3、4 轮继续烧会话（实测连续两轮日志逐字节相同）。
  assert.equal(d.kind, "stop-terminal", "已有一次归因不出的重试 ⇒ 停（⛔ 不再拿新会话撞同一堵墙）");
  assert.match(d.reason, /could not be attributed/, "理由说清「归因不出」");
  assert.match(d.reason, /infra\/contract suspected/, "理由点名基建/契约疑似（人能看懂的终态）");
  assert.notEqual(d.kind, "count-and-retry", "与「已归因的实现缺陷」不共用同一动作");
  assert.equal(d.suiteLogHash, suiteLogContentHash(root, "fan-in-suite-gap-a-2.log"), "载体带日志内容哈希（可核）");
});

// ── AC2：日志内容哈希相同 ⇒ 第 3 轮不得发生（比启发式硬）；双向控制：不同 ⇒ 不停于该判据 ────────

test("AC2（能取假）— 连续两轮 suite 日志内容哈希相同 ⇒ 该判据发火（第 3 轮不发生）", (t) => {
  const root = makeRoot("rcl-ac2-hash");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  // 两份【不同文件名、内容逐字节相同】的日志——正是 quay-fleet 两轮 fan-in（152 字节，diff 为空）。
  const first = writeSuiteLog(root, "fan-in-suite~1.log", UNATTRIBUTABLE_LOG);
  const second = writeSuiteLog(root, "fan-in-suite~2.log", UNATTRIBUTABLE_LOG);
  assert.equal(
    suiteLogContentHash(root, first), suiteLogContentHash(root, second),
    "同内容 ⇒ 同哈希（判据的前置）",
  );
  appendSuiteRedOutcome(root, "gap-a", T0, first);

  const outcome = suiteRedOutcome(T1, second);
  assert.equal(suiteLogBasenameFromOutcome(outcome), second, "suite 日志 basename 从 outcome 投影（哈希判据的输入可核）");
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "stop-terminal", "内容逐字节相同 ⇒ 重试不可能改变结果 ⇒ 停");
  assert.match(d.reason, /byte-identical/, "理由点名「与上一轮逐字节相同」+ 摘要哈希");
  assert.match(d.reason, /sha256 [0-9a-f]{12}/, "摘要哈希可核（⛔ 不是一句无据的断言）");
});

test("AC2（双向控制）— 日志内容【不同】⇒ 哈希判据不发火（⛔ 不停在这条判据上；正常重试不被掐死）", (t) => {
  const root = makeRoot("rcl-ac2-falsify");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const first = writeSuiteLog(root, "fan-in-suite~1.log", UNATTRIBUTABLE_LOG);
  writeSuiteLog(root, "fan-in-suite~2.log", UNATTRIBUTABLE_LOG_B); // 【不同】内容
  appendSuiteRedOutcome(root, "gap-a", T0, first);

  const outcome = suiteRedOutcome(T1, "fan-in-suite~2.log");
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  // 仍停在【有界重试】这条判据上（第二次归因不出），但【不】停在这条哈希判据上——哈希判据能取假。
  assert.doesNotMatch(d.reason, /byte-identical/, "内容不同 ⇒ 哈希判据必须不发火（否则它是恒真量，硬规则 4）");
  assert.match(d.reason, /bounded to at most one retry/, "停因是「有界重试用尽」，不是「内容相同」");
});

test("AC2（负控制）— 已归因的实现缺陷即使日志逐字节相同 ⇒ 仍走既有计数重派路径（⛔ 不误掐）", (t) => {
  const root = makeRoot("rcl-ac2-own");
  t.after(() => rmSafe(root));
  // 失败测试文件落在本任务 Touches ⇒ own-defect-counted。
  writeTaskWithTouches(root, "gap-a", ["plugin/test/some.test.mjs"]);
  const first = writeSuiteLog(root, "fan-in-suite~1.log", ATTRIBUTABLE_LOG);
  writeSuiteLog(root, "fan-in-suite~2.log", ATTRIBUTABLE_LOG);
  appendSuiteRedOutcome(root, "gap-a", T0, first);

  const outcome = suiteRedOutcome(T1, "fan-in-suite~2.log");
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.equal(j.verdict, "own-defect-counted", "失败测试落在自身 Touches ⇒ 自身缺陷");
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "自身缺陷照常计数重派（⛔ 本改动不改变这条路径）");
});

// ── AC3：两种 verdict 在【后续动作】上可区分（⛔ 不共用同一条重派分支）────────────────────────────

test("AC3（同一历史、两种 verdict ⇒ 两种动作）— insufficient-data-fallback ⇒ stop-terminal，own-defect ⇒ count-and-retry", (t) => {
  const root = makeRoot("rcl-ac3");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const first = writeSuiteLog(root, "fan-in-suite~1.log", UNATTRIBUTABLE_LOG);
  const second = writeSuiteLog(root, "fan-in-suite~2.log", UNATTRIBUTABLE_LOG);
  appendSuiteRedOutcome(root, "gap-a", T0, first);
  const outcome = suiteRedOutcome(T1, second);

  // 同一份历史（同一条 outcome + 同一份日志），只换 verdict 的【来源】：归因得出 vs 归因不出。
  const unattributable = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  const attributed = { ...unattributable, verdict: "own-defect-counted", reason: "failing test x is in this task's Touches/diff" };
  const dA = decideExitedNotLandedAction(root, "gap-a", outcome, unattributable, { nowMs: NOW });
  const dB = decideExitedNotLandedAction(root, "gap-a", outcome, attributed, { nowMs: NOW });

  assert.notEqual(dA.kind, dB.kind, "AC3：两 verdict 的后续动作取值不同（⛔ 不共用重派分支）");
  assert.equal(dA.kind, "stop-terminal", "判不出 ⇒ 停");
  assert.equal(dB.kind, "count-and-retry", "已归因 ⇒ 既有计数重派");

  // 静态半边：分叉必须存在，但自 AC-915 起形态是【注册表的两个独立单元】——
  //   · 调用点只把归一化结局交给注册表，⛔ 不再持有 kind if/else（那正是扩展点退役的东西）；
  //   · stop-terminal 与 count-and-retry 各自匹配自己的 kind、各自声明【不同】的转移
  //     （needsHuman vs retryAdvance）⇒ 两 verdict 结构性不共用分支。
  const driverSrc = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "worker-driver.ts"), "utf8");
  assert.match(driverSrc, /workerPool\.dispatchOutcome\(event/, "调用点把结局交给注册表（⛔ 不再持有 kind 分支）");
  const poolSrc = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "worker-pool.ts"), "utf8");
  const stopAt = poolSrc.indexOf('id: "exited-not-landed-stop-terminal"');
  const retryAt = poolSrc.indexOf('id: "exited-not-landed-count-and-retry"');
  const quickAt = poolSrc.indexOf('id: "quick-death-backoff"');
  assert.ok(
    stopAt >= 0 && retryAt > stopAt && quickAt > retryAt,
    "两个内置单元各自独立注册（stop-terminal 与 count-and-retry 是两条登记项）",
  );
  const stopUnit = poolSrc.slice(stopAt, retryAt);
  const retryUnit = poolSrc.slice(retryAt, quickAt);
  assert.match(stopUnit, /decisionKind === "stop-terminal"/, "stop-terminal 单元只匹配自己的 kind");
  assert.match(stopUnit, /needsHuman: \[/, "stop-terminal 声明 needs-human 转移（独立分支）");
  assert.doesNotMatch(stopUnit, /retryAdvance:/, "stop-terminal ⛔ 不走计数重派分支");
  assert.match(retryUnit, /decisionKind === "count-and-retry"/, "计数重派单元只匹配自己的 kind");
  assert.match(retryUnit, /retryAdvance: \{/, "计数重派声明 retryAdvance 转移");
  assert.doesNotMatch(retryUnit, /needsHuman: \[/, "计数重派 ⛔ 不与 stop-terminal 共用转移");
});

// ── 载体：round 记录带判定三键（kind/verdict/reason）＋ 哈希，⛔ 不只在 json 事件里 ─────────────

test("载体 — round 记录带 exited_not_landed_stops（kind 可区分），⛔ 不只在 json 事件里", () => {
  const rec = computeWorkerRoundRecord({
    round: 1, runId: "r", pid: 1, at: "t", action: "idle", inFlight: 0, pool: 0, stopReason: null,
    coldStartInflight: [],
    exitedNotLandedStops: [
      { task: "gap-a", kind: "stop-terminal", verdict: "insufficient-data-fallback", reason: "why", suiteLogHash: "abc" },
      { task: "gap-b", kind: "count-and-retry", verdict: "own-defect-counted", reason: "why2", suiteLogHash: null },
    ],
  });
  assert.equal(rec.exited_not_landed_stops.length, 2, "本轮判定全部入载体（生产可观测）");
  assert.equal(rec.exited_not_landed_stops[0].kind, "stop-terminal", "kind 在 round 记录里可区分");
  assert.notEqual(rec.exited_not_landed_stops[0].kind, rec.exited_not_landed_stops[1].kind, "两取值互异（硬规则 3b）");
  assert.equal(rec.exited_not_landed_stops[0].suiteLogHash, "abc", "哈希入载体（可复核「内容相同」的判定）");
});

// ── 窗口：48h 外的一次归因不出不算「已有一次重试」（⛔ 陈旧历史不得静默停掉今天的新失败）──────

test("窗口 — 48h 外的归因不出不触发停止（窗口外历史不进判定）", (t) => {
  const root = makeRoot("rcl-window");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const old = writeSuiteLog(root, "fan-in-suite-old.log", UNATTRIBUTABLE_LOG);
  const now = writeSuiteLog(root, "fan-in-suite-now.log", UNATTRIBUTABLE_LOG);
  // 5 天前的一次归因不出（窗口 = 48h）。
  const oldTs = new Date(NOW - 5 * 24 * 3600 * 1000).toISOString();
  appendSuiteRedOutcome(root, "gap-a", oldTs, old);

  const windowMs = RETRY_EXEMPTION_WINDOW_MS_DEFAULT;
  const priors = exitedNotLandedRecordsForTask(root, "gap-a", windowMs, NOW);
  assert.equal(priors.length, 0, "窗口外的历史不进候选（48h 前的失败不该让今天的新失败直接停）");

  const outcome = suiteRedOutcome(T1, now);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "窗口外历史 ⇒ 仍按首次处理（有界的一次重试）");
});

// ── AC1/AC2 集成：真实 driver 常驻环上「归因不出 ⇒ 重派停在 2（不是撞 3 次上限）」───────────────
// 负控制（改前红）：改动前同一夹具派发 3 次（max-retries 缺省 3）；改动后停在 2。
// 夹具形态：worker exit 0 但不落地（status 仍 ready）⇒ 无 worktree ⇒ 机械 fan-in 不 spawn ⇒
// outcome 无 mechanical_fan_in ⇒ judgeRetryExemption 落 insufficient-data-fallback（与实测同形）。

test("AC1/AC2（集成，负控制）— 归因不出的重派停在 2：任务进 needs-human 终态，理由是可读的「基建/契约疑似」", async (t) => {
  const root = makeGitRoot("rcl-integration");
  writeTaskFile(root, "gap-stop", "ready");
  const drv = spawnResident(root, [
    "--ready-pool-cmd", "node -e console.log(JSON.stringify({ready:['gap-stop'],pool:1}))",
    "--selector-cmd", "node -e console.log('gap-stop\\x20unattributable-red')",
    "--resource-gate-cmd", "node -e process.exit(0)",
    "--worker-cmd-exact", "node -e process.exit(0)",
    "--interval", "20",
  ]);
  t.after(() => drv.stop());
  t.after(() => rmSafe(root));

  await waitFor(() => readTaskStatus(root, "gap-stop") === "needs-human", 30000);
  // 终态可读：status 翻转 + ## Needs-Human 注记点名「基建/契约疑似」（⛔ 不是让 worker 再试一次）。
  assert.equal(readTaskStatus(root, "gap-stop"), "needs-human", "归因不出 ⇒ 任务进 needs-human 终态");
  const body = fs.readFileSync(path.join(root, "tasks", "gap-stop.md"), "utf8");
  assert.match(body, /## Needs-Human/, "可 grep 的终态注记");
  assert.match(body, /基建\/契约疑似/, "理由点名基建/契约疑似（人能看懂，⛔ 不是「重试上限」那句）");
  assert.match(body, /停止重派/, "理由明说是停止重派");

  // 重派计数停在 2（改前：撞 max-retries=3 派满 3 次，且第 2/3 次日志逐字节相同）。
  await waitFor(() => drv.events().filter((e) => e.event === "selector-picked").length >= 2, 30000);
  await new Promise((r) => setTimeout(r, 400));
  const picks = drv.events().filter((e) => e.event === "selector-picked");
  assert.equal(picks.length, 2, "AC2：重派计数停在 2（第 3 轮不发生）");
  assert.equal(readOutcomeLines(root).length, 2, "恰两条 outcome 记录（无第 3 次尝试）");

  // 生产载体：round 记录带判定（kind 可区分），且第二次的判定是 stop-terminal。
  const rounds = readRoundLines(root);
  const stops = rounds.flatMap((r) => r.exited_not_landed_stops ?? []);
  assert.ok(stops.length >= 2, `round 记录携带判定（生产载体）：${JSON.stringify(stops)}`);
  assert.equal(stops[0].kind, "count-and-retry", "第 1 次归因不出 ⇒ 允许一次重试（判定入载体）");
  assert.equal(stops[1].kind, "stop-terminal", "第 2 次归因不出 ⇒ 停（判定入载体）");
});

// ── AC4：loop.test_command 契约落在 adopter 可见文档上，且由一条静态判据钉住不漂移 ──────────────

test("AC4 — adopter 可见文档逐字列出 quay 附加的内部 flag 集合（与 worker-driver.ts suite 步一致，静态钉住）", (t) => {
  const docPath = path.join(REPO_ROOT, "plugin", "skills", "init", "SKILL.md");
  const doc = fs.readFileSync(docPath, "utf8");
  assert.match(doc, /^## `loop\.test_command` contract/m, "adopter 可见文档（quay-init skill）里存在契约段");

  // 判据两边都由机械量派生，⛔ 不写「已知的 flag 清单」第二份副本：
  //   左边 = worker-driver.ts suite 步真实 argv 里、传给 full-suite-runner 的 flag（真值来源）。
  // ⛔ 分叉的前置是【worktree 的声明】，不是「本仓库有 scripts/test.sh」：defaultMechanicalSuiteCommand
  //    读的是 worktree 的 `.quay/config.yml`（readLoopFanInContract）。原先直接传 REPO_ROOT，等于把
  //    这条判据挂在【本工作区的环境配置】上——CI 用 `.quay/config.yml.example` bootstrap，而该模板
  //    刻意不声明 loop.suite_runner（它是给任何 adopters 复制的模板，quay-buckets 只对 quay 自己成立）
  //    ⇒ 解析成 no-suite-tooling 的 fail-closed argv ⇒ 断言红，可 doc 与 code 其实一致（实测
  //    2026-09-26：CI 上 actual = `bash -c echo 'no-suite-tooling…' >&2; exit 2`）。夹具改为自建一个
  //    【就地声明 quay-buckets】的 worktree，判据不再随宿主配置漂移，且测的仍是同一件事。
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "ac4-suite-contract-"));
  t.after(() => rmSafe(ws));
  fs.mkdirSync(path.join(ws, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(ws, ".quay", "config.yml"), "loop:\n  suite_runner: quay-buckets\n", "utf8");
  const argv = defaultMechanicalSuiteCommand({
    task: "gap-x",
    worktree: ws, // 声明 quay-buckets ⇒ suite 步走 full-suite-runner（第三方退化的另一半见 worker-driver.test.mjs）
    root: REPO_ROOT,
    suiteLogFile: "/tmp/suite.log",
    runId: "mf-run-1",
  });
  const runnerIdx = argv.findIndex((a) => String(a).includes("full-suite-runner.ts"));
  assert.ok(runnerIdx > 0, `声明 loop.suite_runner=quay-buckets ⇒ suite 步走 full-suite-runner：${argv.join(" ")}`);
  const runnerFlags = argv.slice(runnerIdx + 1).filter((a) => String(a).startsWith("--"));
  assert.ok(runnerFlags.length >= 6, `suite 步至少传 6 个内部 flag：${runnerFlags.join(" ")}`);

  for (const flag of runnerFlags) {
    assert.ok(
      doc.includes(`\`${flag}\``),
      `AC4：文档必须逐字列出 quay 附加的内部 flag ${flag}（否则 doc 与 code 双副本漂移）`,
    );
  }
  // adopter 的容忍义务必须写出来（正是 quay-fleet 那三轮空烧的根因：只 shift 掉 flag、值留给下一轮）。
  assert.match(doc, /value-taking flag together with its value/, "文档写明「带值 flag 的【值】必须一起消费」这条容忍义务");
  assert.match(doc, /positional test-file argument/, "文档写明「不得把 flag 的值当成位置参数/测试文件」");
  assert.match(doc, /not a skip/, "文档写明「位置参数不存在是错误而不是跳过」（否则绿灯不可取假）");
});

test("AC4（模板半边）— quay-init 真实落盘生成的 .quay/config.yml 带该防御注记（⛔ 不是只在散文里）", (t) => {
  const ws = fs.mkdtempSync(path.join(os.tmpdir(), "qi-contract-"));
  t.after(() => rmSafe(ws));
  // 让 quay-init 的 test_command 探测落到 package.json（⛔ 不把 runner 的字面量写进本文件：
  // test-isolation-check R3 按「spawn 调用里出现 runner 名」判，与本测试的意图无关，会误报）。
  fs.writeFileSync(path.join(ws, "package.json"), JSON.stringify({ name: "probe", scripts: { test: "node --test" } }), "utf8");
  const qi = path.join(REPO_ROOT, "plugin", "scripts", "quay-init.sh");
  const r = spawnSync("bash", [
    qi, "--root", ws, "--plugin-root", path.join(REPO_ROOT, "plugin"),
  ], { encoding: "utf8" });
  assert.equal(r.status, 0, `quay-init 真实落盘必须成功：${r.stdout}\n${r.stderr}`);
  const cfg = fs.readFileSync(path.join(ws, ".quay", "config.yml"), "utf8");
  assert.match(cfg, /^loop:$/m, "生成的 config 有 loop: 节");
  // 与文档同一条义务，逐字可核（不是「大致写了个提示」）。
  assert.match(cfg, /consume such a flag together with its VALUE/, "生成的示例注记写明「带值 flag 的值必须一起消费」");
  assert.match(cfg, /positional test-file argument/, "生成的示例注记写明「不得当成位置参数」");
  assert.match(cfg, /plugin\/skills\/init\/SKILL\.md/, "生成的示例注记指向正本文档（单一真相源，⛔ 不复制整段契约）");
  assert.match(cfg, /test_command: npm test/, "loop.test_command 照常写入（注记不破坏配置）");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-suite-failure-attribution-third-party-layout — 归因解析只认 quay 自身测试布局
//
// 缺陷：`failingTestFilesFromSuiteLog` 曾把本仓库布局写死进判据（前缀只认 `packages|plugin|experiments/`、
// 后缀只认 `.test.mjs`）。第三方项目（`server/**/*.test.ts`）匹配恒为 0 ⇒ 返回 [] ⇒ 判 insufficient-data-
// fallback ⇒ park 判词写成「the suite log names nothing a worker could fix」——**一个肯定断言，而它的依据
// 只是「解析器没读懂」**（硬规则 3b 的镜像）。生产读数（claudecodeui worker-round.jsonl，2026-09-20→09-23）：
// 51 次 retry_exemptions 中 failingTestFiles 非空 **0 次**，波及 29 个任务。
//
// 本段测【解析与判词】；真实第三方项目上的端到端观测见任务 DoD（⛔ fixture 不算测量，硬规则 4 推论三）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

// 真实日志节选：claudecodeui `scripts/__fixtures__/fan-in-suite-lint-failure.log` 的逐字节副本
// （md5 07e94a5baff0bb80f4018aee59951d7b，见下 AC 的断言）。真凶是一条可一行修的 barrel 导入 lint 错误。
// 后缀用 `.txt` 而非源文件的 `.log`：本仓库 `.gitignore` 把 `*.log` 与 `dist/`、`*.tgz`、`**/worktrees/`
// 同列进「生成物/运行态，永不入库」，全库 tracked 的 `.log` 为 0 个；而捕获输出的 fixture 约定就是
// `.txt`（同目录 `criterion-fidelity/real-judge-post.stdout.txt`）⇒ 换后缀才是「把它入库」的原意，
// ⛔ 不 `git add -f` 去撞一条全库遵守的 ignore 规则。内容逐字节未改（md5 断言钉住）。
const THIRD_PARTY_LINT_FIXTURE = path.join(
  REPO_ROOT, "plugin", "test", "fixtures", "suite-log-third-party-lint-failure.txt",
);

test("AC1① — 第三方布局 `server/x/y.test.ts` 被提取（⛔ 不再只认 packages|plugin|experiments/*.test.mjs）", () => {
  const line = "__PERFILE__ duration_ms=1 server/x/y.test.ts passed=false end_ms=2";
  assert.deepEqual(
    failingTestFilesFromSuiteLog(line), ["server/x/y.test.ts"],
    "第三方项目的 per-file 记录必须被提取（旧正则的 `.test.mjs` 后缀 + 三前缀白名单在此恒不匹配）",
  );
});

test("AC1② — `__PERFILE__ … lint passed=false` 单独出现 ⇒ 不把 `lint` 当测试文件（伪阶段名有独立取值）", () => {
  const p = parseSuiteLogFailures("__PERFILE__ duration_ms=1 lint passed=false end_ms=2");
  assert.deepEqual(p.files, [], "`lint` 是阶段名不是文件——⛔ 不得混进失败测试集");
  assert.deepEqual(p.pseudoStages, ["lint"], "伪阶段名走独立取值（硬规则 3b：读不懂/非文件不与「文件」同形）");
  assert.equal(p.failingLines, 1, "它仍是一条【失败行】——`0 of 1` 与 `0 of 0` 是两种不同实况");
});

test("AC1③ — `not ok - lint: server/a/b.test.ts:10:49: …` ⇒ 归因到被指名的 server/a/b.test.ts", () => {
  const line = "not ok - lint: server/a/b.test.ts:10:49: error boundaries(dependencies): Cross-module imports must go through that module's barrel file";
  const p = parseSuiteLogFailures(line);
  assert.deepEqual(p.files, ["server/a/b.test.ts"], "阶段失败被【指名】到真实文件上 ⇒ 归因到它");
  assert.deepEqual(p.pseudoStages, ["lint"], "同行的 `lint` 仍是伪阶段名");
  assert.equal(p.failingLines, 1, "`not ok - …` 也是失败行（N 的分母）");
});

test("AC1④（负控制，不回归）— quay 自身布局与 worktree 绝对路径形态仍按原样提取", (t) => {
  const root = makeRoot("rcl-quay-layout");
  t.after(() => rmSafe(root));
  // 本仓库布局（repo-relative）：逐字保留旧行为。
  assert.deepEqual(
    failingTestFilesFromSuiteLog("__PERFILE__ duration_ms=1 plugin/test/x.test.mjs passed=false end_ms=2"),
    ["plugin/test/x.test.mjs"],
  );
  assert.deepEqual(
    failingTestFilesFromSuiteLog("__PERFILE__ duration_ms=1 packages/quay/test/a.test.mjs passed=false end_ms=2"),
    ["packages/quay/test/a.test.mjs"],
  );
  assert.deepEqual(
    failingTestFilesFromSuiteLog("__PERFILE__ duration_ms=1 experiments/x/test/b.test.mjs passed=false end_ms=2"),
    ["experiments/x/test/b.test.mjs"],
  );
  // worktree 绝对路径形态（`/…/quay-worktrees/<task>/plugin/test/x.test.mjs`）⇒ 仍提取 repo-relative 后缀。
  assert.deepEqual(
    failingTestFilesFromSuiteLog(`__PERFILE__ duration_ms=1 ${root}/plugin/test/x.test.mjs passed=false end_ms=2`, root),
    ["plugin/test/x.test.mjs"],
    "绝对路径按 root 前缀剥离（⛔ 不按关键词猜前缀——那正是本缺陷的成因）",
  );
});

test("AC(真实日志) — claudecodeui 的 lint 失败节选（真日志逐字节副本）归因到 model-context-window.test.ts", () => {
  const log = fs.readFileSync(THIRD_PARTY_LINT_FIXTURE, "utf8");
  assert.equal(
    crypto.createHash("md5").update(log).digest("hex"), "07e94a5baff0bb80f4018aee59951d7b",
    "fixture 是第三方真日志的逐字节副本（⛔ 不是手写的仿真样本）",
  );
  const p = parseSuiteLogFailures(log);
  assert.ok(
    p.files.includes("server/modules/launch-profiles/tests/model-context-window.test.ts"),
    `真日志的失败文件必须被归因出来（实测 files=${JSON.stringify(p.files)}）`,
  );
  assert.ok(!p.files.includes("lint"), "`lint`/`typecheck` 这类伪阶段名不得混进失败测试集");
  assert.ok(p.pseudoStages.includes("lint"), "`lint` 走伪阶段名取值（留证）");
  assert.equal(p.failingLines, 4, "N = 2 条 `__PERFILE__ … passed=false` + 2 条 `not ok - …`");
});

test("AC(载体字段) — 第三方日志经 judgeRetryExemption ⇒ failingTestFiles 非空（AC-317 读的就是这个字段）", (t) => {
  const root = makeRoot("rcl-third-party-carrier");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["src/unrelated.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a.log", fs.readFileSync(THIRD_PARTY_LINT_FIXTURE, "utf8"));

  const j = judgeRetryExemption(root, "gap-a", suiteRedOutcome(T0, log), { nowMs: NOW });
  // 关键：AC-317 的判据只读 retry_exemptions[].failingTestFiles 是否非空——verdict 名不变也照样成立。
  assert.ok(
    j.failingTestFiles.includes("server/modules/launch-profiles/tests/model-context-window.test.ts"),
    `第三方 suite 红的归因必须落到载体字段上（实测 ${JSON.stringify(j.failingTestFiles)}）`,
  );
  assert.equal(j.suiteFailingLines, 4, "读到的失败行数一并入判定（判词据此区分「0 of N」与「0 of 0」）");
});

test("AC3(判词) — 「读不懂」判词含解析器读到的失败行数 N（`0 of N`），⛔ 断言句已消失", (t) => {
  const root = makeRoot("rcl-wording");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  // ① 有失败行但一行也归因不出（第三方伪阶段名）⇒「0 of 1」。
  writeSuiteLog(root, "fan-in-suite~1.log", UNATTRIBUTABLE_LOG);
  const withFailingLines = writeSuiteLog(root, "fan-in-suite~2.log", "__PERFILE__ duration_ms=1 lint passed=false end_ms=2\n");
  const outcome = suiteRedOutcome(T1, withFailingLines);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.match(j.reason, /no failing test file extracted/, "仍逐字点名「提取不出失败测试文件」");
  assert.match(j.reason, /0 of 1 failing lines/, "判词报「读到了 1 行失败、0 行归因到文件」（旧措辞两者同形）");
  assert.match(j.reason, /pseudo-stage tokens: lint/, "留证：读不懂的那个 token 是什么");

  // ② 连失败行形态都没有 ⇒「0 of 0」——与 ① 是两种不同实况，判词必须能区分。
  //    上一轮用【内容不同】的日志（⛔ 否则先撞哈希判据那条 stop 分支，测不到本段要测的判词）。
  writeSuiteLog(root, "fan-in-suite~1.log", UNATTRIBUTABLE_LOG);
  appendSuiteRedOutcome(root, "gap-a", T0, "fan-in-suite~1.log");
  const logB = writeSuiteLog(root, "fan-in-suite~3.log", UNATTRIBUTABLE_LOG_B);
  const outcomeB = suiteRedOutcome(T1, logB);
  const jB = judgeRetryExemption(root, "gap-a", outcomeB, { nowMs: NOW });
  assert.match(jB.reason, /0 of 0 failing lines/, "日志里没有失败行 ⇒ 0 of 0");
  const dB = decideExitedNotLandedAction(root, "gap-a", outcomeB, jB, { nowMs: NOW });
  assert.equal(dB.kind, "stop-terminal", "（前置保持）第二轮归因不出仍停");
  assert.match(dB.reason, /0 of 0 failing lines/, "stop-terminal 判词同样带读数");
  assert.doesNotMatch(dB.reason, /names nothing a worker could fix/, "⛔ 肯定断言已消失");
  assert.match(dB.reason, /infra\/contract suspected/, "（前置保持）判词仍点名基建/契约疑似");
});

test("AC3(静态) — 「names nothing a worker could fix」肯定断言已从源码消失", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "worker-driver.ts"), "utf8");
  assert.equal(src.includes("names nothing a worker could fix"), false, "该肯定断言的依据只是「解析器没读懂」（硬规则 3b）");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-suite-red-attribution-blind-to-static-phase — 静态相位的红对归因器完全不可见
//
// 缺陷：归因只有「失败的测试文件」一条路（`__PERFILE__ … passed=false` / `not ok - …`）。suite 死在
// 【静态相位】时日志里 **没有**失败测试行（`# tests 0`），真因在 `STATIC_CHECK_FAILED: <checker> exit=<rc>`
// 机器行 + checker 违规块里。该相位对本模块 grep 计为 **0**（见 AC1 的读数），于是
// `failingTestFiles.length === 0` 恒成立 ⇒ 一律 insufficient-data-fallback ⇒ 终局判词写成
// 「infra/contract suspected, not an implementable defect」——而日志逐字点名了本任务 delta 内的可修缺陷。
//
// 与硬规则 3b 同源、方向相反：读不懂的输入不得触发与「已读懂且判为不可修」相同的动作。
// 本段只测【判定与判词】；真实 round 记录上的读数见任务体的 AC5 证据（⛔ fixture 不算测量）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

// 真实日志节选：`.quay/fan-in-suite-gap-arch-tsify-checker-mutation-check-sh~wk-prod-anchor~
// 1789936621276-793e6e.log`（2026-09-20T20:37Z，173482 B）的逐行副本——含 checker 违规块、三条
// STATIC_CHECK_FAILED 机器行、`# tests 0` 与 `# suite red static-check` 收尾。行序与本行数照原样
// 保留（块内明细 → 机器行 → 测试计数 → 结束行），⛔ 不手写仿真样本。
const STATIC_PHASE_RED_LOG = [
  "== checker mechanical-spine check (gap-b1-mechanical-spine-doc-checker, AC1/AC2/AC3) ==",
  "checker-mechanical-spine-check — 133 checker(s), 1 violation(s), 0 exempted",
  "FAIL: 1 unexempted violation(s):",
  "  - checker-mutation-check.ts (json): --json claimed but no JSON primitive",
  "== worktree-namespace literal check (gap-observation-hardcodes-quay-worktrees-ignoring-config-worktree-root, AC3) ==",
  "STATIC_CHECK_FAILED: checker-mechanical-spine-check exit=1",
  "STATIC_CHECK_FAILED: kernel-sibling-resolution-check exit=1",
  "STATIC_CHECK_FAILED: rhythm-consumer-check exit=1",
  "checker-cost-lib: run_checker_parallel_wait — static checks FAILED (fail-closed): checker-mechanical-spine-check(exit=1) kernel-sibling-resolution-check(exit=1) rhythm-consumer-check(exit=1)",
  "# tests 0",
  "# pass 0",
  "# fail 47",
  "# cancelled 0",
  "# suite red static-check",
  "",
].join("\n");

// 同一份日志里【通过】的 checker 照样逐条打印 grandfather 明细（实测 44 条 `VIOLATION:` + 106 条
// `unowned:`），而 task-contract-check 并未失败。归因器【不得】把这些 baselined 明细算成本任务的指名。
const STATIC_PHASE_RED_LOG_WITH_BASELINED_DETAIL = [
  STATIC_PHASE_RED_LOG.trimEnd(),
  "",
  "task-ac-carryover: 106 BLOCKED done task(s) — 169 unchecked AC(s) with NO carrying successor",
  "  unowned: gap-elsewhere — missing AC2 (1 unchecked total, carried: none)",
  "ratchet ceiling: 10; recorded (non-blocking): 159 (DIR-127: AC2, gap-elsewhere: AC5)",
  "VIOLATION: tasks/gap-elsewhere.md — measure-no-command: measure \"total_refs\" has no backtick command",
  "",
].join("\n");

test("AC1(静态相位) — 机器行/结束行被识别，失败块里指名的文件被提取（`# tests 0` 的相位不再不可见）", () => {
  const p = parseStaticCheckFailures(STATIC_PHASE_RED_LOG);
  assert.equal(p.staticPhaseRed, true, "`STATIC_CHECK_FAILED:` / `# suite red static-check` 任一在 ⇒ 静态相位红");
  assert.deepEqual(
    p.failedCheckers,
    ["checker-mechanical-spine-check", "kernel-sibling-resolution-check", "rhythm-consumer-check"],
    "三条机器行的 checker 名逐字提取（顺序 = 出现序）",
  );
  assert.deepEqual(p.namedArtifacts, ["checker-mutation-check.ts"], "失败块内指名的文件被提取");
  // 该相位此前对本模块完全不可见：`failingTestFilesFromSuiteLog` 对同一份日志恒为 []（`# tests 0`）。
  assert.deepEqual(failingTestFilesFromSuiteLog(STATIC_PHASE_RED_LOG), [], "静态相位红里没有任何失败【测试】行");
});

test("AC1(盲区已消除) — 源码现在认得静态相位的机器行（旧读数：grep -c 'STATIC_CHECK_FAILED' = 0）", () => {
  // 实现宿主随抽取搬家：R7 relatedness / 静态相位归因 / 重试豁免整簇现在住在 worker-retry-exemption.ts
  // （tasks/gap-routine-architecture-analysis-god-file-worker-driver-10276-lines-revaluation-t）。
  // pin 跟【实现】走，⛔ 不跟旧路径走——否则它会在搬家后静默变成对一份 no-op 指针的断言。
  const src = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "worker-retry-exemption.ts"), "utf8");
  assert.ok(src.includes("STATIC_CHECK_FAILED"), "归因器必须认得这条机器行（旧实现 grep 计数为 0 ⇒ 该相位对分类器不可见）");
  assert.ok(src.includes("#\\s*suite red static-check"), "静态相位的 suite 收尾行同样被认得");
});

test("AC2（读数 ⇒ 动作分叉）— 点名文件在本任务 delta 内 ⇒ static-phase-attributed（⛔ 不再落 insufficient-data-fallback）", (t) => {
  const root = makeRoot("rcl-static-ac2");
  t.after(() => rmSafe(root));
  // 本任务 delta 就是那条被点名的文件（真实情形：该任务把 checker-mutation-check.sh 改写成 .ts）。
  writeTaskWithTouches(root, "gap-a", ["plugin/scripts/checker-mutation-check.ts", "tasks/gap-a.md"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a.log", STATIC_PHASE_RED_LOG);

  const j = judgeRetryExemption(root, "gap-a", suiteRedOutcome(T0, log), { nowMs: NOW });
  assert.equal(j.verdict, "static-phase-attributed", `静态相位已归因必须是可区分取值（实测 ${j.verdict}）`);
  assert.notEqual(j.verdict, "insufficient-data-fallback", "⛔ 不得与「读不懂/数据不足」同形（硬规则 3b）");
  assert.match(j.reason, /checker-mutation-check\.ts/, "判词逐字点名归因到哪个被指名对象");
  assert.match(j.reason, /in this task's Touches\/diff/, "判词说明它落在本任务 delta 内");
  assert.equal(j.staticPhaseRed, true, "载体字段记下这是静态相位红");
  assert.deepEqual(j.staticPhaseNamedFiles, ["checker-mutation-check.ts"], "点名的文件一并入判定");
  assert.deepEqual(j.staticPhaseCheckers?.length, 3, "点名的 checker 一并入判定");

  const d = decideExitedNotLandedAction(root, "gap-a", suiteRedOutcome(T0, log), j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "已归因 ⇒ 走既有重试上限路径（⛔ 不是 stop-terminal）");
});

test("AC3①（负控制·方向一）— 点名的 checker 本身在本任务 delta 内 ⇒ 归因到本任务", (t) => {
  const root = makeRoot("rcl-static-ac3a");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["plugin/scripts/checker-mechanical-spine-check.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a.log", STATIC_PHASE_RED_LOG);
  const j = judgeRetryExemption(root, "gap-a", suiteRedOutcome(T0, log), { nowMs: NOW });
  assert.equal(j.verdict, "static-phase-attributed", "`STATIC_CHECK_FAILED: checker-mechanical-spine-check` 的 stem 命中 delta");
  assert.match(j.reason, /checker-mechanical-spine-check/, "判词点名命中的是哪个被指名对象");
});

test("AC3②（负控制·方向二）— 点名的 checker 与本任务 delta 无关 ⇒ ⛔ 不得归因到本任务", (t) => {
  const root = makeRoot("rcl-static-ac3b");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a.log", STATIC_PHASE_RED_LOG);
  const j = judgeRetryExemption(root, "gap-a", suiteRedOutcome(T0, log), { nowMs: NOW });
  assert.notEqual(j.verdict, "static-phase-attributed", "⛔ 无关不得归因到本任务（负控制）");
  assert.equal(j.verdict, "insufficient-data-fallback", "走既有不相关路径（AC3② 逐字）");
  // 判词仍须如实：点名的 checker/文件都要报出来（⛔ 不是「日志里什么都没有」）。
  assert.match(j.reason, /static phase red named 4 artifact\(s\)/, "报出被指名对象的条数（3 checker + 1 文件）");
  assert.match(j.reason, /none is in this task's Touches\/diff/, "并说明都不在本任务 delta 内");
  assert.match(j.reason, /checkers: checker-mechanical-spine-check/, "点名了哪些 checker 存证");
  assert.match(j.reason, /named files: checker-mutation-check\.ts/, "点名了哪些文件存证");
  assert.equal(j.staticPhaseRed, true, "静态相位读数仍在载体上可区分");
});

test("AC3②（负控制·不误收 baselined 明细）— 通过 checker 打印的 grandfather 明细不算指名", (t) => {
  const root = makeRoot("rcl-static-baselined");
  t.after(() => rmSafe(root));
  // delta 与那份 baselined 明细里点到的文件【正交】——若归因器把明细当指名，本用例会红。
  writeTaskWithTouches(root, "gap-a", ["tasks/gap-elsewhere.md"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a.log", STATIC_PHASE_RED_LOG_WITH_BASELINED_DETAIL);
  const p = parseStaticCheckFailures(STATIC_PHASE_RED_LOG_WITH_BASELINED_DETAIL);
  assert.deepEqual(p.namedArtifacts, ["checker-mutation-check.ts"], "⛔ 无 FAIL 标记的 `VIOLATION:` / `unowned:` 明细不入指名集");
  const j = judgeRetryExemption(root, "gap-a", suiteRedOutcome(T0, log), { nowMs: NOW });
  assert.notEqual(j.verdict, "static-phase-attributed", "baselined 明细不得把无关 delta 变成「已归因」");
});

test("AC4（判词不得再说假话）— 已归因的静态相位红 ⇒ 判词点名归因对象，⛔ 不再说「日志里没有可修的」", (t) => {
  const root = makeRoot("rcl-static-ac4");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["plugin/scripts/checker-mutation-check.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a.log", STATIC_PHASE_RED_LOG);
  const outcome = suiteRedOutcome(T0, log);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "静态相位已归因 ⇒ 不落 stop-terminal 的基建疑似判词");
  assert.match(d.reason, /static-phase-attributed/, "判词带上 verdict");
  assert.match(d.reason, /checker-mutation-check\.ts \(failure-detail\)/, "判词带上【归因到什么】");
  assert.doesNotMatch(d.reason, /names nothing a worker could fix/, "⛔ 旧肯定断言不得回归");
  assert.doesNotMatch(d.reason, /infra\/contract suspected/, "⛔ 已归因时不得再报「基建/契约疑似」");
  assert.doesNotMatch(d.reason, /not an implementable defect/, "⛔ 已归因时不得再断言「非可修缺陷」（真因就在日志里）");
});

// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-park-reason-mislabels-ac-precheck-as-suite-red — AC 未全勾短路被下游误判为「suite 红归因不出」
//
// 缺陷：AC 未全勾短路（worker exit 0 但【未 spawn】机械 fan-in）产出一条【没有 mechanical_fan_in】的
// outcome ⇒ 旧实现让它与「fan-in 跑过但归因不出」同形（都落 insufficient-data-fallback）⇒
// decideExitedNotLandedAction 把它当「suite 红但归因不出」，已有 1 条同类 prior 即 stop-terminal ⇒
// 停派注记写「suite 红归因不出任何失败测试文件」，而真因是 AC 未勾选、根本没有 suite 跑过（硬规则 3b）。
//
// 本段测【判定与动作接线】；真实第三方项目载体上的读数见任务 AC7（⛔ fixture 不算测量，硬规则 4 推论三）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** 一条 AC 未全勾短路 outcome：无 mechanical_fan_in + 结构化标记 short_circuit + failure_reason 含真因。 */
function acShortCircuitOutcome(ts, reason = "AC 未全勾（checked 2/7，剩余未勾 5）——续做只需验证并勾选 AC") {
  return { ts, final_state: "exited-not-landed", failure_reason: reason, short_circuit: "ac-not-checked" };
}

/** 追加一条 AC 未全勾短路 outcome 到生产载体（driver 的历史来源）。 */
function appendAcShortCircuitOutcome(root, taskId, ts) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(
    path.join(root, WORKER_OUTCOME_REL),
    JSON.stringify({ ...acShortCircuitOutcome(ts), task: taskId, run_id: `r-${ts}`, session_id: "s" }) + "\n",
    "utf8",
  );
}

test("AC1 — AC 未全勾短路（无 mechanical_fan_in + 已有 1 条同类 prior）⇒ verdict 独立，动作 count-and-retry（⛔ 不进 stop-terminal）", (t) => {
  const root = makeRoot("rcl-acsc");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["plugin/scripts/worker-driver.ts"]);
  // 上一轮【同为 AC 未全勾短路】（真实载体）。旧实现下 `unattributablePriorAttempts` 会把它算成一条
  // 「归因不出」的 prior ⇒ 第二次即 stop-terminal；本任务要求新分支走 count-and-retry。
  appendAcShortCircuitOutcome(root, "gap-a", T0);

  const outcome = acShortCircuitOutcome(T1);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.notEqual(j.verdict, "insufficient-data-fallback", "AC 短路不得落 insufficient-data-fallback（⛔ 与「读不懂/没跑过 suite」同形）");
  assert.equal(j.verdict, "ac-not-checked-shortcircuit", "AC 短路是独立取值（硬规则 3b）");
  assert.match(j.reason, /AC 未全勾/, "判词写明真因是 AC 未勾选");
  assert.match(j.reason, /没有 suite 跑过/, "判词点名「没有 suite 跑过」（与真因一致）");

  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "已有 1 条同类 prior 仍走 count-and-retry（⛔ 不进 stop-terminal）");
  assert.notEqual(d.kind, "stop-terminal", "AC 短路的动作不得与「suite 红归因不出」共用 stop-terminal");
  assert.doesNotMatch(d.reason, /suite red/i, "⛔ 没有 suite 跑过，判词不得出现「suite red」");
});

test("AC1（旧记录·只有文本）— 无 short_circuit 字段、failure_reason 含「AC 未全勾」⇒ 仍独立分类（历史记录可判）", (t) => {
  const root = makeRoot("rcl-acsc-legacy");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["plugin/scripts/worker-driver.ts"]);
  // 历史记录没有结构化字段——只有文本。判据两路之一（reason 含「AC 未全勾」）必须覆盖它。
  const outcome = { ts: T0, final_state: "exited-not-landed", failure_reason: "AC 未全勾（checked 0/6）——续做只需验证并勾选 AC" };
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.equal(j.verdict, "ac-not-checked-shortcircuit", "只有文本的历史记录也必须被正确分类（⛔ 不依赖新字段）");
});

test("AC1（双向控制）— 无 mechanical_fan_in 且【非】AC 短路 ⇒ 仍 insufficient-data-fallback，但 stop 判词不含「suite red」", (t) => {
  const root = makeRoot("rcl-acsc-neg");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["plugin/scripts/worker-driver.ts"]);
  // 一条既无 mechanical_fan_in、也与 AC 短路无关的失败（例如 worker exit 0 但状态未 done）。
  const noFanIn = (ts) => ({ ts, final_state: "exited-not-landed", failure_reason: "task status=ready (not done)" });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(
    path.join(root, WORKER_OUTCOME_REL),
    JSON.stringify({ ...noFanIn(T0), task: "gap-a", run_id: `r-${T0}`, session_id: "s" }) + "\n",
    "utf8",
  );

  const outcome = noFanIn(T1);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.equal(j.verdict, "insufficient-data-fallback", "非 AC 短路、无 fan-in ⇒ 保持「无法评估」的独立取值");
  assert.notEqual(j.verdict, "ac-not-checked-shortcircuit", "⛔ 不得把无关失败当 AC 短路");

  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "stop-terminal", "已有 1 条 prior ⇒ 仍按既有「无法归因」路径停（行为不变）");
  assert.doesNotMatch(d.reason, /suite red/i, "point 2：没有 suite 跑过 ⇒ 判词不得出现「suite 红」");
  assert.match(d.reason, /no suite ran/, "判词如实说「没有 suite 跑过」（⛔ 不是把没发生的相位写成成因）");
});


// ════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-prompt-compact-driver-retry-packet — 机械化 worker packet：首轮/重试紧凑渲染 + 证据覆盖 + 四项负控
//
// 缺陷：首轮/续做 prompt 用长散文复述义务（续做实测 7.0k 字符），而真正可核的失败证据（任务体哈希、
// base/candidate SHA、失败命令/exit/log 引用、剩余 AC）反而不在 prompt 上。本段测【packet 的判定与
// 覆盖】：哪个字段该在、缺了必须拒绝（fail-closed），以及 A/B replay 的判定一致性。
// ⛔ 本文件只测判定/接线；真实载体上的 token 读数见 docs/analysis/prompt-compact-replay.json（DoD）。
// ════════════════════════════════════════════════════════════════════════════════════════════════════

/** 建一个带 develop 基线的真实 git root（baseSha/candidateSha 读数需要真 ref）。 */
function makePacketRoot(tag) {
  const root = makeGitRoot(tag);
  fs.writeFileSync(path.join(root, "README.md"), "base\n");
  runGit(root, ["add", "README.md"]);
  runGit(root, ["commit", "-q", "-m", "base"]);
  runGit(root, ["checkout", "-q", "-b", "develop"]);
  return root;
}

/** 写一个带 `## AC` / `## Touches` 的任务体（packet 的两个安全段）。 */
function writePacketTask(root, id, { touches = ["plugin/scripts/worker-driver.ts"], acs = ["AC one — evidence", "AC two — evidence"], checked = 0 } = {}) {
  const acLines = acs.map((t, i) => `- [${i < checked ? "x" : " "}] ${t}`).join("\n");
  const touchesBlock = touches === null ? "" : `\n## Touches\n\n${touches.map((t) => `- \`${t}\``).join("\n")}\n`;
  fs.writeFileSync(
    path.join(root, "tasks", `${id}.md`),
    `---\nid: ${id}\nstatus: ready\n---\n\n## Proposal\n\nprose body\n\n## AC\n\n${acLines}\n${touchesBlock}`,
    "utf8",
  );
}

/** 提交任务文件到 develop（真实分支上的载体）。 */
function commitTaskFile(root, id) {
  runGit(root, ["add", `tasks/${id}.md`]);
  runGit(root, ["commit", "-q", "-m", `tasks: ${id}`]);
}

/** 一个带 suite 日志 + mechanical_fan_in.verdict 的真实 outcome 记录（driver 的分类输入）。 */
function writePacketOutcome(root, taskId, { ts = T0, runId = "run-1", step = "suite", exitCode = 1 } = {}) {
  const suiteLog = `fan-in-suite-${taskId}-${runId}.log`;
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", suiteLog),
    "__PERFILE__ duration_ms=10 plugin/test/some.test.mjs passed=false end_ms=1\n  AssertionError [ERR_ASSERTION]: probe must be alive\n",
    "utf8",
  );
  const record = {
    ts,
    task: taskId,
    run_id: runId,
    session_id: "s",
    final_state: "exited-not-landed",
    failure_reason: "suite red",
    mechanical_fan_in: {
      outcome: "red",
      step,
      reason: "suite red",
      suiteLog,
      fanInLog: null,
      verdict: { step, verdict: "failed", exitCode, summary: "suite red", logFile: path.join(root, ".quay", suiteLog) },
    },
  };
  fs.appendFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify(record) + "\n", "utf8");
  return record;
}

test("AC2/AC3（first packet）— 证据字段逐项 present，渲染保留全部安全边界，且较旧 prompt 降幅 ≥25%", (t) => {
  const root = makePacketRoot("pc-first");
  t.after(() => rmSafe(root));
  writePacketTask(root, "gap-pc-first", { acs: ["AC1 — runnable", "AC2 — evidence", "AC3 — coverage"], checked: 1 });
  commitTaskFile(root, "gap-pc-first");

  const packet = buildWorkerPacket("gap-pc-first", root, { mode: "first", nowMs: NOW });
  assert.equal(packet.schema, WORKER_PACKET_SCHEMA, "packet schema 逐字");
  assert.equal(packet.mode, "first");
  assert.equal(packet.taskBodySha256.state, "present", "task body hash 是 present（AC3）");
  // 证据独立重算：哈希必须就是盘上 body 的 sha256。
  const raw = fs.readFileSync(path.join(root, "tasks", "gap-pc-first.md"), "utf8");
  const body = raw.slice(raw.indexOf("\n---\n") + 5);
  assert.equal(packet.taskBodySha256.value, crypto.createHash("sha256").update(body, "utf8").digest("hex"), "taskBodySha256 从盘上重算一致");
  assert.equal(packet.baseSha.value, runGit(root, ["rev-parse", "develop"]).trim(), "baseSha = mergeTarget 的真实 sha");
  assert.equal(packet.candidateSha.state, "not-applicable", "首轮还没有 task 分支（可区分取值）");
  assert.ok(packet.candidateSha.note, "not-applicable 必须带具名理由（硬规则 3b）");
  assert.equal(packet.remainingAc.state, "present");
  assert.equal(packet.remainingAc.total, 3);
  assert.equal(packet.remainingAc.checked, 1);
  assert.deepEqual(packet.remainingAc.ordinals, [2, 3], "剩余 AC 按条目标号点名（#2,#3）");
  assert.equal(packet.touches.state, "present");
  assert.deepEqual(packet.touches.entries, ["plugin/scripts/worker-driver.ts"]);

  const validation = validateWorkerPacket(packet);
  assert.equal(validation.ok, true, `packet 必须可启用：${JSON.stringify(validation.missing)}`);
  const rendered = renderWorkerPacket(packet);
  const boundary = packetSafetyBoundariesPresent(rendered);
  assert.equal(boundary.allPresent, true, `紧凑渲染不得删安全边界：缺 ${boundary.missing.join(", ")}`);

  const oldPrompt = buildWorkerPrompt("gap-pc-first", root);
  const drop = (1 - estimatePromptTokens(rendered) / estimatePromptTokens(oldPrompt)) * 100;
  assert.ok(drop >= 25, `first packet 的 token 降幅必须 ≥25%（实测 ${drop.toFixed(2)}%：${estimatePromptTokens(oldPrompt)} → ${estimatePromptTokens(rendered)}）`);
});

test("AC2/AC3（retry packet）— 失败命令/exit/log 引用/剩余 AC 全覆盖，分类与 driver 判定同一实现", (t) => {
  const root = makePacketRoot("pc-retry");
  t.after(() => rmSafe(root));
  writePacketTask(root, "gap-pc-retry");
  commitTaskFile(root, "gap-pc-retry");
  // 真实 task 分支（candidateSha 读数）+ suite 红记录（分类输入）。
  runGit(root, ["checkout", "-q", "-b", "task/gap-pc-retry"]);
  fs.writeFileSync(path.join(root, "work.txt"), "work\n");
  runGit(root, ["add", "work.txt"]);
  runGit(root, ["commit", "-q", "-m", "work"]);
  runGit(root, ["checkout", "-q", "develop"]);
  const outcome = writePacketOutcome(root, "gap-pc-retry");

  const packet = buildWorkerPacket("gap-pc-retry", root, { mode: "retry", nowMs: NOW });
  assert.equal(packet.mode, "retry");
  assert.equal(packet.candidateSha.state, "present", "retry 轮 task 分支存在 ⇒ candidateSha present");
  assert.equal(packet.candidateSha.value, runGit(root, ["rev-parse", "task/gap-pc-retry"]).trim());
  const failure = packet.failure;
  assert.ok(failure, "retry packet 必须带结构化失败证据");
  assert.equal(failure.command.state, "present", "failed command 从 fan-in 的 argv 构造函数派生（⛔ 不写第二份字面量）");
  assert.ok(failure.command.value && failure.command.value.length > 0, "命令非空");
  assert.equal(failure.exitCode.state, "present");
  assert.equal(failure.exitCode.value, "1", "exit code 来自 mechanical_fan_in.verdict.exitCode");
  assert.equal(failure.logRef.state, "present");
  assert.equal(failure.logRef.value, outcome.mechanical_fan_in.verdict.logFile, "log 引用逐字来自载体");
  assert.equal(failure.logSha256.value, crypto.createHash("sha256").update(fs.readFileSync(failure.logRef.value)).digest("hex"), "log 内容哈希可复核");
  assert.equal(failure.classification, judgeRetryExemption(root, "gap-pc-retry", outcome, { nowMs: NOW }).verdict, "classification 与 driver 判定同一实现");
  assert.equal(failure.nextAction, decideExitedNotLandedAction(root, "gap-pc-retry", outcome, judgeRetryExemption(root, "gap-pc-retry", outcome, { nowMs: NOW }), { nowMs: NOW }).kind, "nextAction 与 driver 判定同一实现");

  const validation = validateWorkerPacket(packet);
  assert.equal(validation.ok, true, `retry packet 必须可启用：${JSON.stringify(validation.missing)}`);
  const rendered = renderWorkerPacket(packet);
  assert.equal(packetSafetyBoundariesPresent(rendered).allPresent, true, "retry 渲染同样不得删安全边界");
  const oldPrompt = buildContinueWorkerPrompt("gap-pc-retry", root, continueStateForTaskUnchecked(root, "gap-pc-retry"));
  const drop = (1 - estimatePromptTokens(rendered) / estimatePromptTokens(oldPrompt)) * 100;
  assert.ok(drop >= 25, `retry packet 的 token 降幅必须 ≥25%（实测 ${drop.toFixed(2)}%）`);
});

// ── 四项缺字段负控（AC1）：每项删除后 builder/test 必须拒绝，且【点名】缺的是哪一项 ──────────────

test("AC1（负控① Touches 段缺失）— validate 拒绝并点名 touches", (t) => {
  const root = makePacketRoot("pc-neg-touches");
  t.after(() => rmSafe(root));
  writePacketTask(root, "gap-pc-neg1", { touches: null });
  commitTaskFile(root, "gap-pc-neg1");
  const packet = buildWorkerPacket("gap-pc-neg1", root, { mode: "first", nowMs: NOW });
  assert.equal(packet.touches.state, "missing", "无 `## Touches` ⇒ missing（fan-in 无法判改动集）");
  const v = validateWorkerPacket(packet);
  assert.equal(v.ok, false, "缺 Touches 的 packet 不得启用");
  assert.ok(v.missing.includes("touches"), `missing 必须点名 touches：${JSON.stringify(v.missing)}`);
});

test("AC1（负控② 验收段缺失）— validate 拒绝并点名 remainingAc", (t) => {
  const root = makePacketRoot("pc-neg-ac");
  t.after(() => rmSafe(root));
  fs.writeFileSync(path.join(root, "tasks", "gap-pc-neg2.md"), "---\nid: gap-pc-neg2\nstatus: ready\n---\n\n## Proposal\n\nprose\n\n## Touches\n\n- `plugin/scripts/worker-driver.ts`\n", "utf8");
  commitTaskFile(root, "gap-pc-neg2");
  const packet = buildWorkerPacket("gap-pc-neg2", root, { mode: "first", nowMs: NOW });
  assert.equal(packet.remainingAc.state, "missing", "无 AC 段 ⇒ 验收不可评估（⛔ 不是「0 条剩余」）");
  const v = validateWorkerPacket(packet);
  assert.equal(v.ok, false, "缺验收段的 packet 不得启用");
  assert.ok(v.missing.includes("remainingAc"), `missing 必须点名 remainingAc：${JSON.stringify(v.missing)}`);
});

test("AC1（负控③ 失败命令被删）— validate 拒绝并点名 failedCommand", (t) => {
  const root = makePacketRoot("pc-neg-cmd");
  t.after(() => rmSafe(root));
  writePacketTask(root, "gap-pc-neg3");
  commitTaskFile(root, "gap-pc-neg3");
  writePacketOutcome(root, "gap-pc-neg3");
  const packet = buildWorkerPacket("gap-pc-neg3", root, { mode: "retry", nowMs: NOW });
  assert.equal(validateWorkerPacket(packet).ok, true, "前置：未删字段的 retry packet 合格");
  delete packet.failure.command;
  const v = validateWorkerPacket(packet);
  assert.equal(v.ok, false, "删掉失败命令后必须拒绝");
  assert.ok(v.missing.includes("failedCommand"), `missing 必须点名 failedCommand：${JSON.stringify(v.missing)}`);
});

test("AC1（负控④ 日志引用被删）— validate 拒绝并点名 logRef", (t) => {
  const root = makePacketRoot("pc-neg-log");
  t.after(() => rmSafe(root));
  writePacketTask(root, "gap-pc-neg4");
  commitTaskFile(root, "gap-pc-neg4");
  writePacketOutcome(root, "gap-pc-neg4");
  const packet = buildWorkerPacket("gap-pc-neg4", root, { mode: "retry", nowMs: NOW });
  assert.equal(packet.failure.logRef.state, "present", "前置：载体记录了日志引用");
  delete packet.failure.logRef;
  const v = validateWorkerPacket(packet);
  assert.equal(v.ok, false, "删掉日志引用后必须拒绝");
  assert.ok(v.missing.includes("logRef"), `missing 必须点名 logRef：${JSON.stringify(v.missing)}`);
});

test("AC3（覆盖率）— 七个必填证据字段 + touches 全部 present/not-applicable，无 missing", (t) => {
  const root = makePacketRoot("pc-coverage");
  t.after(() => rmSafe(root));
  writePacketTask(root, "gap-pc-cov");
  commitTaskFile(root, "gap-pc-cov");
  writePacketOutcome(root, "gap-pc-cov");
  for (const mode of ["first", "retry"]) {
    const packet = buildWorkerPacket("gap-pc-cov", root, { mode, nowMs: NOW });
    const v = validateWorkerPacket(packet);
    const fields = v.coverage.map((r) => r.field);
    for (const required of [...PACKET_REQUIRED_EVIDENCE, "touches"]) {
      assert.ok(fields.includes(required), `${mode}: 覆盖矩阵必须含 ${required}：${JSON.stringify(fields)}`);
    }
    assert.deepEqual(v.missing, [], `${mode}: 无 missing（覆盖 100%）`);
    for (const row of v.coverage) {
      assert.ok(row.state === "present" || row.state === "not-applicable", `${mode}/${row.field}: 状态必须可区分（${row.state}）`);
      if (row.state === "not-applicable") assert.ok(row.note && row.note.length > 0, `${mode}/${row.field}: not-applicable 必须带具名理由`);
    }
  }
});

// ── AC4：A/B replay 的判定一致率 100%（fixture 载体上确定性重放；真实读数见 artifact）─────────────

test("AC4（A/B replay）— 同一真实失败序列上 retry 分类与 next action 一致率 100%，安全边界完整", (t) => {
  const root = makePacketRoot("pc-replay");
  t.after(() => rmSafe(root));
  // 12 个 retry 样本（真实 outcome + 任务体 + suite 日志）+ 20 个 first 样本 ⇒ 超过 n≥30 / retry≥10 门槛。
  for (let i = 0; i < 12; i += 1) {
    const id = `gap-pc-r${String(i).padStart(2, "0")}`;
    writePacketTask(root, id, { acs: [`AC1 — sample ${i}`, `AC2 — sample ${i}`], checked: i % 2 });
    commitTaskFile(root, id);
    writePacketOutcome(root, id, { ts: `2026-09-13T09:${String(10 + i).padStart(2, "0")}:00.000Z`, runId: `run-${i}` });
  }
  for (let i = 0; i < 20; i += 1) {
    const id = `gap-pc-f${String(i).padStart(2, "0")}`;
    writePacketTask(root, id);
    commitTaskFile(root, id);
  }

  const report = replayPromptCompaction({ root, firstLimit: 20, retryLimit: 12, nowMs: NOW });
  assert.equal(report.schema, "quay.prompt-compact-replay/v1");
  assert.ok(report.summary.samples.total >= 30, `样本 n≥30（实测 ${report.summary.samples.total}）`);
  assert.ok(report.summary.samples.retry >= 10, `retry 样本 ≥10（实测 ${report.summary.samples.retry}）`);
  assert.equal(report.summary.classificationConsistencyPct, 100, "retry classification 一致率必须 100%");
  assert.equal(report.summary.nextActionConsistencyPct, 100, "next action 一致率必须 100%");
  assert.equal(report.summary.coveragePct, 100, "证据覆盖 100%");
  assert.equal(report.summary.safetyBoundariesComplete, true, "任何安全边界缺失 ⇒ 不得启用");
  assert.equal(report.summary.evidenceVerifiedPct, 100, "每个证据字段都能从载体重算");
  assert.equal(report.summary.decision, "maintain", "统一 tasks/h A/B 未测 ⇒ 生产默认不切换（AC5）");

  // 确定性：同一 frozen 输入重放两次逐字相同（generatedAt 由 nowMs 固定）。
  const again = replayPromptCompaction({ root, firstLimit: 20, retryLimit: 12, nowMs: NOW });
  assert.equal(JSON.stringify(again), JSON.stringify(report), "同一 frozen 输入重放必须逐字一致");
});

test("AC4（artifact 载体）— docs/analysis/prompt-compact-replay.json 是真实样本的 A/B 读数（n≥30 / retry≥10）", () => {
  const artifactPath = path.join(REPO_ROOT, "docs", "analysis", "prompt-compact-replay.json");
  assert.ok(fs.existsSync(artifactPath), `artifact 必须存在：${artifactPath}`);
  const artifact = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  assert.equal(artifact.schema, "quay.prompt-compact-replay/v1");
  assert.ok(artifact.summary.samples.total >= 30, `artifact n≥30（实测 ${artifact.summary.samples.total}）`);
  assert.ok(artifact.summary.samples.retry >= 10, `artifact retry≥10（实测 ${artifact.summary.samples.retry}）`);
  assert.ok(artifact.summary.tokens.p50ReductionPct >= 25, `P50 token 降幅 ≥25%（实测 ${artifact.summary.tokens.p50ReductionPct}%）`);
  assert.ok(artifact.summary.tokens.p95ReductionPct >= 25, `P95 token 降幅 ≥25%（实测 ${artifact.summary.tokens.p95ReductionPct}%）`);
  assert.equal(artifact.summary.coveragePct, 100, "artifact 证据覆盖 100%");
  assert.equal(artifact.summary.classificationConsistencyPct, 100, "artifact 分类一致率 100%");
  assert.equal(artifact.summary.nextActionConsistencyPct, 100, "artifact next action 一致率 100%");
  assert.equal(artifact.summary.safetyBoundariesComplete, true, "artifact 安全边界完整");
  assert.equal(artifact.summary.decision, "maintain", "AC5：统一门槛未测 ⇒ maintain，不切换生产默认");
  assert.ok(artifact.inputs.outcomesSha256, "artifact 记录输入指纹（可复核）");
});

// ── AC5：决策门槛必须能取假（样本不足 / 降幅不足 / 覆盖不足 / 生产 A/B 未测 都 ⇒ maintain）───────

test("AC5（决策）— 任一门槛不达 ⇒ maintain；全部逐 prompt 门槛通过但生产 A/B 未测 ⇒ 仍 maintain", () => {
  const base = {
    samples: { total: 80, first: 40, retry: 40 },
    tokens: { oldP50: 1200, newP50: 800, oldP95: 2000, newP95: 1300, p50ReductionPct: 33.33, p95ReductionPct: 35 },
    coveragePct: 100,
    safetyBoundariesComplete: true,
    classificationConsistencyPct: 100,
    nextActionConsistencyPct: 100,
    evidenceVerifiedPct: 100,
  };
  const thresholds = { minSamples: 30, minRetries: 10, minReductionPct: 25, productionAbPassed: false };
  assert.equal(decidePromptCompaction(base, thresholds).decision, "maintain", "生产 A/B 未测 ⇒ 不得切换默认");
  assert.match(decidePromptCompaction(base, thresholds).reasons.join(" "), /production reading/i, "理由说明缺生产读数");

  const few = { ...base, samples: { total: 12, first: 12, retry: 0 } };
  assert.equal(decidePromptCompaction(few, thresholds).decision, "maintain", "样本不足 ⇒ maintain（AC2）");
  assert.match(decidePromptCompaction(few, thresholds).reasons.join(" "), /real samples 12 < 30/);

  const smallDrop = { ...base, tokens: { ...base.tokens, p50ReductionPct: 24.9 } };
  assert.equal(decidePromptCompaction(smallDrop, thresholds).decision, "maintain", "降幅不足 ⇒ maintain");

  const missingBoundary = { ...base, safetyBoundariesComplete: false };
  assert.equal(decidePromptCompaction(missingBoundary, thresholds).decision, "maintain", "安全边界缺失 ⇒ 不得启用");

  const drift = { ...base, nextActionConsistencyPct: 97 };
  assert.equal(decidePromptCompaction(drift, thresholds).decision, "maintain", "action 漂移 ⇒ 不得启用");

  assert.equal(
    decidePromptCompaction(base, { ...thresholds, productionAbPassed: true }).decision,
    "enable-candidate",
    "全部门槛（含生产 A/B）通过才可能是启用候选",
  );
});

// ── 默认关闭：生产 prompt 逐字不变（AC5「不得切换生产默认」的机械判据）────────────────────────────

test("AC5（默认关闭）— 未显式开启时 workerPacketEnabled=false，workerPromptForTask 返回逐字旧 prompt", (t) => {
  const root = makePacketRoot("pc-default-off");
  t.after(() => rmSafe(root));
  writePacketTask(root, "gap-pc-off");
  commitTaskFile(root, "gap-pc-off");
  const saved = { a: process.env.QUAY_WORKER_PROMPT_PACKET, b: process.env.QUAY_WORKER_PROMPT_PACKET_TASKS };
  t.after(() => {
    if (saved.a === undefined) delete process.env.QUAY_WORKER_PROMPT_PACKET; else process.env.QUAY_WORKER_PROMPT_PACKET = saved.a;
    if (saved.b === undefined) delete process.env.QUAY_WORKER_PROMPT_PACKET_TASKS; else process.env.QUAY_WORKER_PROMPT_PACKET_TASKS = saved.b;
  });
  delete process.env.QUAY_WORKER_PROMPT_PACKET;
  delete process.env.QUAY_WORKER_PROMPT_PACKET_TASKS;

  assert.equal(workerPacketEnabled("gap-pc-off"), false, "缺省关闭");
  assert.equal(workerPromptForTask("gap-pc-off", root), buildWorkerPrompt("gap-pc-off", root), "缺省 prompt 逐字不变");

  process.env.QUAY_WORKER_PROMPT_PACKET_TASKS = "gap-pc-off";
  assert.equal(workerPacketEnabled("gap-pc-off"), true, "逐任务开关生效");
  assert.equal(workerPacketEnabled("gap-other"), false, "只对点名的任务开启");
  const compact = workerPromptForTask("gap-pc-off", root);
  assert.notEqual(compact, buildWorkerPrompt("gap-pc-off", root), "开启后走 compact 渲染");
  assert.match(compact, /PACKET v1/, "compact 渲染带 packet 头");
});

// ══ gap-suite-refusal-counts-as-retryable-red ══════════════════════════════════════════════════════
// 病：suite 被资源闸**拒绝**（runner 写 `SUITE-NOT-RUN branch=resource-gate-wait`，一条测试也没跑）被
// fan-in 硬编码成 `outcome:"red"` ⇒ judgeRetryExemption 落 own-defect-counted ⇒ 计入该任务的重试预算
// ⇒ 连续 3 次「机器太忙」就把任务机械翻成 needs-human（实测：某任务白等 306 分钟）。
//
// 本组测试的取舍（硬规则 4 推论三）：**先跑真实机械 fan-in**拿到真的 `mechanical_fan_in.refused`
// 读数（不是手写一个 fixture 对象），再把它喂进生产判定（judgeRetryExemption / decideExitedNotLandedAction）
// 与生产记账（WorkerPool 的注册表 + advanceRetryCap）——三段都是生产代码，测试只负责串起来。
// ⛔ 真实第三方项目上的端到端观测仍是任务 DoD 里那条「待外部」的生产读数，fixture 不算它。

const REFUSAL_MARKER_LINE =
  `${SUITE_LOG_NOT_RUN_PREFIX} branch=resource-gate-wait ts=2026-12-11T06:04:07.000Z ` +
  `reason="resource gate says WAIT — CPU 饥饿（some avg10 >= 60）" — no test was executed by this round`;

/** 跑一次【真实】机械 fan-in，suite 被「资源闸拒绝」：runner 写 SUITE-NOT-RUN 标记行后 exit 1，
 *  一条测试也没执行（与生产拒绝轮逐字同形：日志里只有那一行）。 */
async function runRefusingFanIn(t, tag) {
  const m = makeMechRepo(tag);
  t.after(() => rmSafe(m.base));
  const suiteLog = path.join(m.base, "suite.log");
  const script = path.join(m.base, "refusing-suite.sh");
  fs.writeFileSync(
    script,
    `#!/usr/bin/env bash\nprintf '%s\\n' '${REFUSAL_MARKER_LINE}' >> '${suiteLog}'\nexit 1\n`,
    { mode: 0o755 },
  );
  const r = await runMechanicalFanIn(mechOpts(m, `mf-${tag}`, { suiteCommand: ["bash", script] }));
  return { m, r, suiteLog };
}

/** 生产形状的 exited-not-landed outcome（mechanical_fan_in 取真实 fan-in 结果逐字）。 */
function refusedOutcome(ts, fanInResult, suiteLogBasename) {
  return {
    ts, task: "gap-a", final_state: "exited-not-landed", run_id: `r-${ts}`, session_id: "s",
    mechanical_fan_in: { ...fanInResult, suiteLog: suiteLogBasename },
  };
}

/** 把 judge/decide 的产物按 driver 的 normalizeWorkerOutcome 同形归一化（retryExempt 取同一实现）。 */
function exitedNotLandedEvent(taskId, exemption, decision) {
  return {
    taskId,
    finalState: "exited-not-landed",
    exitedNotLanded: {
      evaluated: true,
      decisionKind: decision.kind,
      decisionReason: decision.reason,
      failingTestFiles: exemption.failingTestFiles ?? [],
      deadlock: null,
      retryExempt: retryExemptionDoesNotCount(exemption.verdict),
      exemptionVerdict: exemption.verdict,
      exemptionReason: exemption.reason ?? null,
      // gap-suite-infra-abort-retry-budget（AC2/AC3）：已确认基建子类与预算判词——处理单元据此渲染停派
      // 注记（⛔ 不让「为什么停」只活在 reason 文本里）。
      infraSubtype: exemption.infraSubtype ?? null,
      infraSummary: decision.infraSummary ?? null,
    },
    quickDeath: null,
    maxRetries: 3,
    quickDeathMs: 50,
  };
}

test("AC1 — 拒绝轮：fan-in 落结构化 refused、judge 返回 infra-refused-exempt、重试计数逐字不变", async (t) => {
  const { m, r, suiteLog } = await runRefusingFanIn(t, "rcl-refused-ac1");
  // ① 真实 fan-in 的结构化读数（AC1 的前半：`refused` 非空 + 分支名由既有解析器给出）
  assert.equal(r.outcome, "red", "拒绝轮仍是 red（⛔ 不改进程/落地语义）");
  assert.equal(r.step, "suite");
  assert.ok(r.refused && typeof r.refused === "object", `mechanical_fan_in.refused 必须非空：${JSON.stringify(r.refused)}`);
  assert.equal(r.refused.branch, "resource-gate-wait", "分支名由 extractSuiteNotRunMarker 给出（⛔ 第二个解析器）");
  assert.match(r.refused.line, /SUITE-NOT-RUN/, "原始标记行逐字留证");

  // ② 判定：拒绝轮 ⇒ infra-refused-exempt（基建事件，不是任务缺陷）
  const root = makeGitRoot("rcl-refused-ac1-root");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const logText = fs.readFileSync(suiteLog, "utf8");
  const logBase = writeSuiteLog(root, "fan-in-suite-gap-a-refused.log", logText);
  const outcome = refusedOutcome(T0, r, logBase);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.equal(j.verdict, "infra-refused-exempt", `拒绝轮必须独立取值：${j.verdict} / ${j.reason}`);
  assert.match(j.reason, /resource-gate-wait/, "判词点名被哪条闸拒的");
  assert.equal(retryExemptionDoesNotCount(j.verdict), true, "该 verdict 明确不计入重试预算");

  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "沿用既有通道（⛔ 进 stop-terminal / needs-human）");

  // ③ 记账：生产处理单元不对该事件声明 retryAdvance ⇒ advanceRetryCap 不被调用 ⇒ 计数逐字相等
  const pool = new WorkerPool();
  const state = { counts: new Map([["gap-a", 2]]), needsHuman: new Set() };
  const before = state.counts.get("gap-a");
  const reports = pool.dispatchOutcome(exitedNotLandedEvent("gap-a", j, d));
  const retryIds = reports.flatMap((rep) => rep.transition.retryAdvance?.taskIds ?? []);
  for (const id of retryIds) advanceRetryCap(state, [id], 3);
  assert.deepEqual(retryIds, [], `没有任何处理单元为该事件声明 retryAdvance：${JSON.stringify(reports)}`);
  assert.equal(state.counts.get("gap-a"), before, "计数与注入前逐字相等（2 ⇒ 2）");
  assert.equal(pool.needsHuman("gap-a"), false, "不翻 needs-human");
  assert.equal(reports.every((rep) => rep.needsHumanResults.length === 0), true, "没有任何 needs-human 落地");
});

test("AC2（正对照）— 真 suite 红（无拒绝标记）仍走 own-defect-counted，连续计数 +1", async (t) => {
  // ① 真实 fan-in：suite 真跑了且真红（有失败文件 + AssertionError），⛔ 不发拒绝标记。
  const m = makeMechRepo("rcl-realred-ac2");
  t.after(() => rmSafe(m.base));
  const r = await runMechanicalFanIn(mechOpts(m, "mf-rcl-realred-ac2", {
    suiteCommand: ["bash", "-c",
      "echo '__PERFILE__ duration_ms=10 plugin/test/some.test.mjs passed=false end_ms=1'; " +
      "echo '  AssertionError [ERR_ASSERTION]: probe must be alive'; exit 1"],
  }));
  assert.equal(r.outcome, "red");
  assert.equal(r.refused, null, "真跑且真红 ⇒ refused 为 null（⛔ 豁免不得扩大到真红）");

  // ② 判定：失败文件落在本任务 Touches ⇒ own-defect-counted（既有取值，逐字不变）
  const root = makeGitRoot("rcl-realred-ac2-root");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["plugin/test/some.test.mjs"]);
  const logText = r.suiteLog
    ? fs.readFileSync(path.join(m.base, "suite.log"), "utf8")
    : ATTRIBUTABLE_LOG;
  const logBase = writeSuiteLog(root, "fan-in-suite-gap-a-realred.log", logText);
  const outcome = refusedOutcome(T1, r, logBase);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.equal(j.verdict, "own-defect-counted", `真红必须照常计数：${j.verdict} / ${j.reason}`);
  assert.equal(retryExemptionDoesNotCount(j.verdict), false, "真红不在豁免臂内");

  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry");

  // ③ 记账：处理单元照常声明 retryAdvance ⇒ advanceRetryCap 计数 +1
  const pool = new WorkerPool();
  const state = { counts: new Map([["gap-a", 1]]), needsHuman: new Set() };
  const before = state.counts.get("gap-a");
  const reports = pool.dispatchOutcome(exitedNotLandedEvent("gap-a", j, d));
  const retryIds = reports.flatMap((rep) => rep.transition.retryAdvance?.taskIds ?? []);
  assert.deepEqual(retryIds, ["gap-a"], "真红仍由既有处理单元声明 retryAdvance");
  for (const id of retryIds) advanceRetryCap(state, [id], 3);
  assert.equal(state.counts.get("gap-a"), before + 1, "连续计数 +1（1 ⇒ 2）");
});

test("AC3（集成）— 连续 3 次拒绝：round 记录 needs_human 为空、status 仍 ready、3 条 infra-refused-exempt", async (t) => {
  const { m, r, suiteLog } = await runRefusingFanIn(t, "rcl-refused-ac3");
  assert.ok(r.refused, "夹具前置：这是拒绝轮");
  const logText = fs.readFileSync(suiteLog, "utf8");

  const root = makeGitRoot("rcl-refused-ac3-root");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const pool = new WorkerPool();
  const rounds = [];
  for (let i = 0; i < 3; i++) {
    const ts = new Date(NOW - (3 - i) * 60_000).toISOString();
    const logBase = writeSuiteLog(root, `fan-in-suite-gap-a-r${i}.log`, logText);
    const outcome = refusedOutcome(ts, r, logBase);
    // 生产载体：每轮一条 exited-not-landed（下一轮的「历史」就是它）
    fs.appendFileSync(path.join(root, WORKER_OUTCOME_REL), JSON.stringify(outcome) + "\n", "utf8");
    const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
    const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
    const reports = pool.dispatchOutcome(exitedNotLandedEvent("gap-a", j, d), { root });
    assert.equal(reports.some((rep) => rep.needsHumanResults.length > 0), false, `第 ${i + 1} 轮不得落 needs-human`);
    rounds.push(computeWorkerRoundRecord({
      round: i + 1, runId: `r${i}`, pid: 1, at: ts, action: "worker-finished",
      inFlight: 0, pool: 1, stopReason: null, coldStartInflight: [],
      retryExemptions: [{
        task: "gap-a", verdict: j.verdict, reason: j.reason,
        failingTestFiles: j.failingTestFiles ?? [], recurredTasks: j.recurredTasks ?? [],
      }],
    }));
  }

  assert.equal(readTaskStatus(root, "gap-a"), "ready", "连续 3 次拒绝后任务仍在 ready（⛔ 被机械翻 needs-human）");
  assert.deepEqual(rounds.flatMap((rec) => rec.needs_human), [], "round 记录的 needs_human 为空");
  const exemptions = rounds.flatMap((rec) => rec.retry_exemptions ?? []);
  assert.equal(exemptions.length, 3, "三轮各留一条具名记录（生产载体可查）");
  assert.equal(
    exemptions.every((e) => e.verdict === "infra-refused-exempt"), true,
    `三轮都必须是 infra-refused-exempt：${JSON.stringify(exemptions.map((e) => e.verdict))}`,
  );
  assert.equal(pool.needsHuman("gap-a"), false, "内存 latch 也未翻转");
});

test("AC1/AC3（取假的负控制）— 拒绝行存在但分支名读不出 ⇒ 仍 own-defect-counted（⛔ 不和「已豁免」同形）", async (t) => {
  const root = makeGitRoot("rcl-refused-nobranch");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const logBase = writeSuiteLog(root, "fan-in-suite-gap-a-nobranch.log",
    `${SUITE_LOG_NOT_RUN_PREFIX} ts=2026-12-11T06:04:07.000Z reason="no branch field" — no test was executed by this round`);
  const outcome = {
    ts: T0, task: "gap-a", final_state: "exited-not-landed", run_id: "r", session_id: "s",
    mechanical_fan_in: {
      outcome: "red", step: "suite", suiteLog: logBase,
      refused: { branch: null, line: `${SUITE_LOG_NOT_RUN_PREFIX} ts=2026-12-11T06:04:07.000Z` },
    },
  };
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.equal(j.verdict, "own-defect-counted", "读不懂分支名 ⇒ fail-closed 计数（硬规则 3b）");
  assert.equal(retryExemptionDoesNotCount(j.verdict), false, "⛔ 不得落进豁免臂");
});

// ── 空日志 ≠ 确定性；"未跑过" ≠ "任务失败"（2026-12-14 fan-in 失败风暴的第二成因）──────────────
// 缺陷：① `suiteLogContentHash("")` 返回 SHA-256("")，于是两轮【都没跑过 suite】的空日志被读成
// "逐字节相同 ⇒ 重试不可能改变结果"（实测停派判词原文：sha256 e3b0c44298fc…）；② 被静默看门狗杀掉
// 的一轮与"归因不出的真红"共用 insufficient-data-fallback ⇒ 消耗重试预算 ⇒ 任务被标 needs-human
// "连续修满重试上限仍不合格"，而它一次 suite 都没跑过。

test("P0-2 — 空 suite 日志没有内容可哈希 ⇒ suiteLogContentHash 返回 null（⛔ SHA('') 冒充相同）", (t) => {
  const root = makeRoot("rcl-empty-hash");
  t.after(() => rmSafe(root));
  const a = writeSuiteLog(root, "fan-in-suite-empty-1.log", "");
  const b = writeSuiteLog(root, "fan-in-suite-empty-2.log", "   \n\n");
  assert.equal(suiteLogContentHash(root, a), null, "0 字节日志 ⇒ null（缺证据不得与「同证据」同形，硬规则 3/6）");
  assert.equal(suiteLogContentHash(root, b), null, "纯空白日志同理");
});

test("P0-2 — suite 轮日志为空 ⇒ suite-never-ran-exempt：不计数、不按「归因不出」停派", (t) => {
  const root = makeRoot("rcl-empty-verdict");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const first = writeSuiteLog(root, "fan-in-suite-gap-a-empty-1.log", "");
  const second = writeSuiteLog(root, "fan-in-suite-gap-a-empty-2.log", "");
  appendSuiteRedOutcome(root, "gap-a", T0, first); // 上一轮同样是空日志

  const outcome = suiteRedOutcome(T1, second);
  const j = judgeRetryExemption(root, "gap-a", outcome, { nowMs: NOW });
  assert.equal(j.verdict, "suite-never-ran-exempt", `空日志 ⇒ 未评估的独立取值（got ${j.verdict}）`);
  assert.equal(retryExemptionDoesNotCount(j.verdict), true, "一个测试也没执行 ⇒ 基建事件，不消耗重试预算");
  const d = decideExitedNotLandedAction(root, "gap-a", outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "⛔ 不得停派：队列饥饿/未起跑不是可实现的缺陷");
  assert.doesNotMatch(d.reason, /byte-identical/, "空日志之间不得互为「重试无效」的证据");
});

test("P0-2（负控制）— 非空且归因不出的日志仍走 insufficient-data-fallback（豁免没有被放大）", (t) => {
  const root = makeRoot("rcl-empty-neg");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-a-nonempty.log", UNATTRIBUTABLE_LOG);
  const j = judgeRetryExemption(root, "gap-a", suiteRedOutcome(T0, log), { nowMs: NOW });
  assert.equal(j.verdict, "insufficient-data-fallback", "有内容的归因不出 ⇒ 判定名不变（⛔ 被新豁免吞掉）");
  assert.equal(retryExemptionDoesNotCount(j.verdict), false);
});

// ── P1-5 — 调度竞态不消耗实现重试预算 ───────────────────────────────────────────────────────
// `validated-candidate-stale` = develop 在 suite 期间前进 ⇒ 旧验证作废、必须重建重跑。它既不是任务的
// 实现缺陷，也不是「拿新会话去撞同一堵墙」——真因是并发调度。旧实现落 own-defect-counted ⇒ 3 轮上限
// ⇒ 实测 2026-12-14 把 suite 绿了 3 次的 write-state 任务翻成 needs-human。

test("P1-5 — validated-candidate-stale ⇒ infra-race-exempt（不计数；仍照常重派）", (t) => {
  const root = makeRoot("rcl-stale-race");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, "gap-a", ["plugin/scripts/x.ts"]);
  const staleOutcome = {
    ts: T0, task: "gap-a", final_state: "exited-not-landed", run_id: "r", session_id: "s",
    mechanical_fan_in: {
      outcome: "red", step: "validated-candidate-stale",
      verdict: { step: "validated-candidate-stale", verdict: "failed", exitCode: null, summary: "base-advanced: recorded aaa observed bbb", logFile: null },
    },
  };
  const j = judgeRetryExemption(root, "gap-a", staleOutcome, { nowMs: NOW });
  assert.equal(j.verdict, "infra-race-exempt", `调度竞态必须有独立取值（got ${j.verdict}）`);
  assert.equal(retryExemptionDoesNotCount(j.verdict), true, "⛔ 不消耗实现重试预算");
  const d = decideExitedNotLandedAction(root, "gap-a", staleOutcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "照常重派（重派时序由调用方退避，⛔ 不是停派）");
  assert.doesNotMatch(d.reason, /cannot be attributed/, "⛔ 不得写「归因不出」——原因读得懂");

  // 负控制：同样的非 suite 步、但不是竞态 ⇒ 仍是 own-defect-counted（豁免只覆盖读得懂的竞态）。
  const gateOutcome = {
    ts: T0, task: "gap-a", final_state: "exited-not-landed", run_id: "r", session_id: "s",
    mechanical_fan_in: { outcome: "red", step: "ac-gate", verdict: { step: "ac-gate", verdict: "failed", exitCode: 1, summary: "AC not checked", logFile: null } },
  };
  assert.equal(judgeRetryExemption(root, "gap-a", gateOutcome, { nowMs: NOW }).verdict, "own-defect-counted",
    "ac-gate 失败仍是任务自身缺陷（⛔ 被竞态豁免吞掉）");
});

// ═══════════════════════════════════════════════════════════════════════════════════════════════════════
// gap-suite-infra-abort-retry-budget — suite 未跑完 / 已确认基建 / 独立有界的 infra 预算（AC1-AC6）
// ═══════════════════════════════════════════════════════════════════════════════════════════════════════
//
// 三条判定必须互不同形（硬规则 3b）：
//   ① `suite-incomplete`（未评估：suite 没跑完，缺文件那部分根本没有结论）；
//   ② 已确认基建（`oom` / `refused` / `race` 三个**具名子类**，各有独立佐证）；
//   ③ 实现失败（`own-defect-counted` / `static-phase-attributed`）。
// 只有 ② 进 infra 预算；①走既有「至多一次重试」；③走既有实现重试上限。

const INFRA_TASK = "gap-infra";
// ⚠️ 这些时刻必须落在本文件既有 48h 窗口夹具 `NOW` 之**前**且窗口之内：`decideExitedNotLandedAction`
// 与 `unattributablePriorAttempts` 都按 [nowMs-48h, nowMs] 读历史（窗口外的一次失败不得停掉今天的
// 新失败）⇒ 用 NOW 之后的日期会让「上一轮」结构上读不到，测的就成了一条空路径。
const T_BOUNDARY = "2026-09-12T00:00:00.000Z";
const T_A1 = "2026-09-12T01:00:00.000Z";
const T_A2 = "2026-09-12T02:00:00.000Z";
const T_A3 = "2026-09-12T03:00:00.000Z";

/** runner 真实的 incomplete 轮日志（两行标记的字段顺序与 full-suite-runner 的写入点同源，⛔ 自造形状）。
 *  `partialFailing` = 残缺日志里解析器仍读到的失败文件（AC1 要害：它是**证据**，不是结论）。 */
function incompleteSuiteLog({ oomKill = "unknown", abort = [] } = {}) {
  return [
    "__PERFILE__ duration_ms=10 plugin/test/partial.test.mjs passed=false end_ms=1",
    "  AssertionError [ERR_ASSERTION]: a failure inside a 11%-complete run",
    ...abort,
    `[full-suite-runner] SUITE-PLAN planned=579 terminal=65 missing=514 source=probe plan_error=null completeness=incomplete oomKill=${oomKill} telemetry=ok localOomKill=${oomKill} oomKillDescendants=0 laneCount=64`,
    `[full-suite-runner] SUITE-INCOMPLETE reason=${oomKill === "unknown" ? "incomplete" : "oom-killed"} planned=579 terminal=65 missing=514 oomKill=${oomKill} files=plugin/test/never-ran-1.test.mjs,plugin/test/never-ran-2.test.mjs`,
    "",
  ].join("\n");
}

/** 本轮 per-run cgroup OOM 证据（独立佐证；⛔ 与 suite 日志互相独立的内核计数器）。 */
function writeMemoryEvidence(root, runId, oomKill) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", `suite-memory-evidence-${runId}.json`),
    JSON.stringify({
      runId, peakBytes: 4 * 1024 * 1024 * 1024, memoryMaxBytes: 3 * 1024 * 1024 * 1024,
      oom: oomKill, oomKill, phase: "main", scopeUnit: "run-x.scope", samples: 9,
      capturedAt: "2026-12-01T00:30:00.000Z",
    }),
    "utf8",
  );
}

/** 一条带**尝试起点**的 exited-not-landed 记录（infra 预算的记账行；`started_at` 是严格比较键）。 */
function appendInfraOutcome(root, { taskId = INFRA_TASK, startedAt = null, ts, runId, mfi }) {
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.appendFileSync(
    path.join(root, WORKER_OUTCOME_REL),
    JSON.stringify({
      ts, task: taskId, final_state: "exited-not-landed", run_id: runId, session_id: "s",
      ...(startedAt !== null ? { started_at: startedAt, dispatched_at: startedAt } : {}),
      ...(mfi !== undefined ? { mechanical_fan_in: mfi } : {}),
    }) + "\n",
    "utf8",
  );
}

/** 用 kernel 的**生产写入器**追加一条 resolve 事件（⛔ 测试不手搓状态载体形状）。 */
function appendResolveEvent(root, { taskId = INFRA_TASK, at = T_BOUNDARY, kind = "resolve" } = {}) {
  return appendTaskStatusEvent(root, {
    taskId, from: "needs-human", to: "ready", kind, at,
    actor: { kind: "cli", id: "retry-classification-test" }, recordedAt: at,
    reason: "human resolve",
  });
}

/** 结构化调度竞态记录（已确认基建子类 `race`；无需日志文件 ⇒ 完全耐久）。 */
const raceOutcome = (ts, runId) => ({
  ts, runId,
  mfi: {
    outcome: "red", step: "validated-candidate-stale",
    verdict: { step: "validated-candidate-stale", verdict: "failed", exitCode: null, summary: "base-advanced: recorded aaa observed bbb", logFile: null },
  },
});

// ── AC1：incomplete suite 是「未评估」，⛔ 不是绿、⛔ 不是文件级断言失败 ───────────────────────────

test("AC1 — incomplete suite ⇒ suite-incomplete（未评估），带 planned/terminal/missing 与 abort/OOM 证据", (t) => {
  const root = makeRoot("infra-ac1");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-infra~run-ac1~1.log", incompleteSuiteLog());

  const outcome = { ts: T_A1, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "run-ac1", mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: log } };
  const j = judgeRetryExemption(root, INFRA_TASK, outcome, { nowMs: NOW });

  assert.equal(j.verdict, "suite-incomplete", `没跑完 ⇒ 独立取值（got ${j.verdict} / ${j.reason}）`);
  assert.notEqual(j.verdict, "own-defect-counted", "⛔ 不得仅因残缺日志里读到 __PERFILE__ passed=false 就报成实现缺陷");
  assert.deepEqual(j.failingTestFiles, [], "file-level 红不成立（缺文件那部分没有结论）");
  assert.deepEqual(j.suiteIncomplete.partialFailingFiles, ["plugin/test/partial.test.mjs"],
    "解析器读到的失败文件作为【证据】留证（⛔ 丢掉，也⛔ 当结论）");
  assert.equal(j.suiteIncomplete.planned, 579, "planned 来自 runner 的完整性读数");
  assert.equal(j.suiteIncomplete.terminal, 65, "terminal 同上");
  assert.equal(j.suiteIncomplete.missing, 514, "missing 同上");
  assert.equal(j.suiteIncomplete.oomKill, "unknown", "oomKill 没读到 ⇒ unknown（⛔ 伪造成 0）");
  assert.equal(j.suiteIncomplete.completeness, "incomplete", "SUITE-PLAN 的 completeness token 原样带出");
  assert.equal(confirmedInfraSubtype(j.verdict), null, "未评估 ⛔ 不得落进已确认基建（AC2 负控制的正面）");
  assert.equal(retryExemptionDoesNotCount(j.verdict), false, "未评估⛔ 不占用 infra 预算的豁免臂（它走有界重试）");

  const d = decideExitedNotLandedAction(root, INFRA_TASK, outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "首次未评估 ⇒ 允许至多一次重试（既有语义逐字不变）");
});

test("AC1（负控制）— incomplete suite 的【第二次】仍归因不出 ⇒ stop-terminal（有界，⛔ 无限重派）", (t) => {
  const root = makeRoot("infra-ac1-bounded");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const first = writeSuiteLog(root, "fan-in-suite-gap-infra~run-a~1.log", incompleteSuiteLog());
  const second = writeSuiteLog(root, "fan-in-suite-gap-infra~run-b~1.log", incompleteSuiteLog());
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "run-a", mfi: { outcome: "red", step: "suite", suiteLog: first } });

  const outcome = { ts: T_A2, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "run-b", started_at: T_A2, mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: second } };
  const j = judgeRetryExemption(root, INFRA_TASK, outcome, { nowMs: NOW });
  assert.equal(j.verdict, "suite-incomplete");
  const d = decideExitedNotLandedAction(root, INFRA_TASK, outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "stop-terminal", "第二次未评估 ⇒ 停（⛔ 不再拿新会话撞同一堵墙）");
});

// ── AC2 负控制：单独的中止标记 / 缺文件 / 空失败集 ⛔ 不进已确认基建 ─────────────────────────────

test("AC2 负控制 ①— suite-watchdog + 裸外部信号 + 缺计划文件，但无独立佐证 ⇒ ⛔ 不进基建预算", (t) => {
  const root = makeRoot("infra-ac2-neg-watchdog");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(
    root,
    "fan-in-suite-gap-infra~run-neg~1.log",
    incompleteSuiteLog({ abort: ["not ok - suite-watchdog: terminated by an external signal before the suite finished"] }),
  );
  const outcome = { ts: T_A1, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "run-neg", started_at: T_A1, mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: log } };
  const j = judgeRetryExemption(root, INFRA_TASK, outcome, { nowMs: NOW });

  assert.equal(j.verdict, "suite-incomplete", "watchdog 标记 + 裸信号 ⛔ 不足以确认基建");
  assert.equal(j.suiteIncomplete.watchdog, true, "标记**读到了**（⛔ 不是没读到）");
  assert.equal(j.suiteIncomplete.signal, null, "日志没有 SIG* 名字 ⇒ signal:null（⛔ 编一个）");
  assert.ok(j.suiteIncomplete.abortMarkers.includes("external-signal"), "裸信号标记原样留证");
  assert.equal(confirmedInfraSubtype(j.verdict), null);
  const budget = readInfraBudget(root, INFRA_TASK, { currentOutcome: outcome, currentJudgment: j });
  assert.equal(budget.confirmedCount, 0, "已确认基建计数 = 0（AC2 负控制的核心断言）");
  assert.equal(budget.kind, "allow-retry", "预算未被消耗 ⇒ 仍是 allow-retry（⛔ 停派）");
});

test("AC2 负控制 ②— 缺计划文件但无 OOM/拒绝/竞态佐证 ⇒ ⛔ 不进基建预算", (t) => {
  const root = makeRoot("infra-ac2-neg-missing");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-infra~run-miss~1.log", incompleteSuiteLog());
  const outcome = { ts: T_A1, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "run-miss", started_at: T_A1, mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: log } };
  const j = judgeRetryExemption(root, INFRA_TASK, outcome, { nowMs: NOW });
  assert.equal(j.suiteIncomplete.missing, 514, "有 514 个计划文件缺终态（前置可核）");
  assert.equal(confirmedInfraSubtype(j.verdict), null, "缺文件本身 ⛔ 不是基建归因");
  assert.equal(readInfraBudget(root, INFRA_TASK, { currentOutcome: outcome, currentJudgment: j }).confirmedCount, 0);
});

test("AC2 负控制 ③— watchdog/裸信号日志（没有 incomplete 标记）仍 insufficient-data-fallback，⛔ 不进基建预算", (t) => {
  const root = makeRoot("infra-ac2-neg-signal");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-infra~run-sig~1.log", [
    "# tests 0", "# pass 0", "# fail 0",
    "not ok - suite-watchdog: terminated by an external signal before the suite finished",
    "",
  ].join("\n"));
  const outcome = { ts: T_A1, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "run-sig", started_at: T_A1, mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: log } };
  const j = judgeRetryExemption(root, INFRA_TASK, outcome, { nowMs: NOW });
  assert.equal(j.verdict, "insufficient-data-fallback", "既有取值逐字不变（⛔ 被新分支吞掉）");
  assert.equal(confirmedInfraSubtype(j.verdict), null, "watchdog/裸信号 ⛔ 不是已确认基建");
});

test("AC2 负控制 ④— 空失败集（归因不出）⛔ 不进基建预算", (t) => {
  const root = makeRoot("infra-ac2-neg-empty");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-infra~run-empty~1.log", UNATTRIBUTABLE_LOG);
  const outcome = { ts: T_A1, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "run-empty", started_at: T_A1, mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: log } };
  const j = judgeRetryExemption(root, INFRA_TASK, outcome, { nowMs: NOW });
  assert.equal(j.verdict, "insufficient-data-fallback");
  assert.equal(confirmedInfraSubtype(j.verdict), null);
  assert.equal(readInfraBudget(root, INFRA_TASK, { currentOutcome: outcome, currentJudgment: j }).confirmedCount, 0);
});

// ── AC2 正对照：独立佐证 ⇒ 具名子类；真断言红 ⇒ 实现失败 ─────────────────────────────────────────

test("AC2 正对照 ①— 本轮 per-run OOM 证据 + 未跑完 ⇒ suite-oom / subtype=oom（升级为已确认基建）", (t) => {
  const root = makeRoot("infra-ac2-pos-oom");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["packages/quay/src/serve/view/serve-dashboard.ts"]);
  const runId = "mfi-gap-infra-1700000000000-abc123";
  const log = writeSuiteLog(root, `fan-in-suite-${INFRA_TASK}~${runId}~1.log`, incompleteSuiteLog({ oomKill: "1" }));
  writeMemoryEvidence(root, runId, 1);
  const outcome = { ts: T_A1, task: INFRA_TASK, final_state: "exited-not-landed", run_id: runId, started_at: T_A1, mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: log } };
  const j = judgeRetryExemption(root, INFRA_TASK, outcome, { nowMs: NOW });

  assert.equal(j.verdict, "suite-oom", `OOM 证据 ⇒ 已确认基建（got ${j.verdict} / ${j.reason}）`);
  assert.equal(j.infraSubtype, "oom", "具名子类（AC2 要求「classified with a named subtype」）");
  assert.equal(confirmedInfraSubtype(j.verdict), "oom");
  assert.equal(j.suiteIncomplete.planned, 579, "未跑完的读数一并保留（AC1 + AC2 同时成立）");
  assert.match(j.reason, /OOM-killed 1 process/, "判词带可核的读数（⛔ 一句无据的「疑似」）");
  assert.equal(retryExemptionDoesNotCount(j.verdict), true, "已确认基建 ⛔ 不消耗实现重试预算（AC3）");

  const d = decideExitedNotLandedAction(root, INFRA_TASK, outcome, j, { nowMs: NOW });
  assert.equal(d.kind, "count-and-retry", "不停在「归因不出」的停派臂上");
  assert.match(d.reason, /CONFIRMED infrastructure event \(subtype=oom\)/, "判词说明这是已确认基建 + 具名子类");
  assert.match(d.reason, /does not consume the ordinary implementation retry budget/, "并说明不消耗实现预算");
});

test("AC2 正对照 ②— 结构化拒绝 / 结构化竞态 ⇒ subtype=refused / race", (t) => {
  const root = makeRoot("infra-ac2-pos-refused-race");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  const refused = {
    ts: T_A1, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "r-ref",
    mechanical_fan_in: {
      outcome: "red", step: "suite",
      refused: { branch: "resource-gate-wait", line: "[full-suite-runner] SUITE-NOT-RUN branch=resource-gate-wait" },
    },
  };
  const jRef = judgeRetryExemption(root, INFRA_TASK, refused, { nowMs: NOW });
  assert.equal(jRef.verdict, "infra-refused-exempt");
  assert.equal(jRef.infraSubtype, "refused", "拒绝轮有具名子类");

  const race = { ts: T_A2, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "r-race", mechanical_fan_in: raceOutcome(T_A2, "r-race").mfi };
  const jRace = judgeRetryExemption(root, INFRA_TASK, race, { nowMs: NOW });
  assert.equal(jRace.verdict, "infra-race-exempt");
  assert.equal(jRace.infraSubtype, "race", "竞态有具名子类");
});

test("AC2 正对照 ③— 真文件级断言（落在本任务 Touches）⇒ own-defect-counted，⛔ 不在基建预算内", (t) => {
  const root = makeRoot("infra-ac2-pos-own");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/test/some.test.mjs"]);
  const log = writeSuiteLog(root, "fan-in-suite-gap-infra~run-own~1.log", ATTRIBUTABLE_LOG);
  const outcome = { ts: T_A1, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "run-own", started_at: T_A1, mechanical_fan_in: { outcome: "red", step: "suite", suiteLog: log } };
  const j = judgeRetryExemption(root, INFRA_TASK, outcome, { nowMs: NOW });
  assert.equal(j.verdict, "own-defect-counted", "完整的 suite 红 × 本任务 Touches ⇒ 实现缺陷");
  assert.equal(confirmedInfraSubtype(j.verdict), null, "实现缺陷 ⛔ 混进基建预算");
  const budget = readInfraBudget(root, INFRA_TASK, { currentOutcome: outcome, currentJudgment: j });
  assert.equal(budget.confirmedCount, 0);
  assert.equal(budget.verdictCounts["own-defect-counted"], 1, "仍被计入「本代尝试」并如实报出类别");
});

// ── AC3：有界（一次重试；第二次停）+ 与实现重试预算互不相干 + 内部恢复梯算一次尝试 ────────────────

test("AC3 — 已确认基建：本代第一次 allow-retry、第二次 park；实现重试计数不受影响", async (t) => {
  const root = makeGitRoot("infra-ac3-budget");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);

  assert.equal(INFRA_RETRY_BUDGET_DEFAULT, 1, "预算 = 一次重试（AC3 的「one retry」）");
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "r1", mfi: raceOutcome(T_A1, "r1").mfi });
  const first = readInfraBudget(root, INFRA_TASK);
  assert.equal(first.evaluated, true);
  assert.equal(first.confirmedCount, 1);
  assert.equal(first.kind, "allow-retry", "第一次已确认基建 ⇒ 允许重试");
  assert.equal(first.remaining, 0, "额度已用完（remaining = budget - confirmed = 0）");
  assert.deepEqual(first.confirmedSubtypes, { race: 1 }, "具名子类计数可核对");

  appendInfraOutcome(root, { startedAt: T_A2, ts: T_A2, runId: "r2", mfi: raceOutcome(T_A2, "r2").mfi });
  const second = readInfraBudget(root, INFRA_TASK);
  assert.equal(second.confirmedCount, 2);
  assert.equal(second.kind, "park", "第二次已确认基建 ⇒ 停派（有界）");
  assert.match(second.summary, /confirmed-infra=2\/1/, "判词带分子/分母（可核）");
  assert.match(second.summary, /ordinary implementation retry budget was NOT consumed/,
    "判词说清两条预算互不冲抵");

  // 与实现重试预算互不相干：已确认基建 ⇒ retryExempt（处理单元不声明 retryAdvance ⇒ 计数不动）。
  const j = judgeRetryExemption(root, INFRA_TASK, raceOutcome(T_A2, "r2").mfi && { ts: T_A2, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "r2", started_at: T_A2, mechanical_fan_in: raceOutcome(T_A2, "r2").mfi }, { nowMs: NOW });
  assert.equal(retryExemptionDoesNotCount(j.verdict), true, "已确认基建不计入实现重试预算");
  const d = decideExitedNotLandedAction(root, INFRA_TASK, { ts: T_A2, task: INFRA_TASK, final_state: "exited-not-landed", run_id: "r2", started_at: T_A2, mechanical_fan_in: raceOutcome(T_A2, "r2").mfi }, j, { nowMs: NOW });
  const pool = new WorkerPool();
  const state = { counts: new Map([[INFRA_TASK, 2]]), needsHuman: new Set() };
  const reports = pool.dispatchOutcome({ ...exitedNotLandedEvent(INFRA_TASK, j, d) });
  const retryIds = reports.flatMap((rep) => rep.transition.retryAdvance?.taskIds ?? []);
  for (const id of retryIds) advanceRetryCap(state, [id], 3);
  assert.deepEqual(retryIds, [], "没有任何处理单元声明 retryAdvance ⇒ 实现重试计数逐字不变");
  assert.equal(state.counts.get(INFRA_TASK), 2, "计数 2 ⇒ 2（基建事件⛔ 消耗实现预算）");
  assert.equal(pool.needsHuman(INFRA_TASK), false, "allow-retry 轮⛔ 翻 needs-human");
});

test("AC3 — 预算用尽时才停派：park 事件由 stop-terminal 单元落 needs-human，注记点名基建子类", () => {
  const pool = new WorkerPool();
  const exemption = { verdict: "suite-oom", reason: "cgroup OOM killed 1 process", failingTestFiles: [], signatures: [], recurredTasks: [], infraSubtype: "oom" };
  const decision = {
    kind: "stop-terminal",
    verdict: "suite-oom",
    reason: "infra budget: generation=eventId:abc; included=2; confirmed-infra=2/1; remaining=0",
    suiteLogHash: null,
    infraSummary: "infra budget: generation=eventId:abc; confirmed-infra=2/1",
  };
  const reports = pool.dispatchOutcome(exitedNotLandedEvent(INFRA_TASK, exemption, decision));
  const declaration = reports.flatMap((r) => r.transition.needsHuman ?? []).map((n) => n.reason);
  const note = declaration[0] ?? "";
  assert.ok(note.length > 0, `stop-terminal 单元必须声明 needs-human：${JSON.stringify(reports)}`);
  assert.match(note, /subtype=oom/, "注记点名已确认基建的具名子类");
  assert.match(note, /基建重试预算已用尽/, "注记说明停派在【预算】上，不是「归因不出」");
  assert.doesNotMatch(note, /无法归因/, "⛔ 不得沿用「无法归因 / 基建·契约疑似」的抬头（那是另一种真态）");
  assert.match(note, /⛔ 未计入实现重试预算/, "注记说清两条预算互不冲抵");
  assert.equal(reports[0].needsHumanResults[0]?.committed, false,
    "无 root 的内存构造 ⇒ 落盘承诺 committed:false（可观测，⛔ 静默成功）");
});

test("AC3 — 内部降并发恢复梯算【一次】尝试：预算只按 outcome 记录计数，⛔ 读恢复梯/step-trace", (t) => {
  const root = makeRoot("infra-ac3-rungs");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  // 一条记录里带内部恢复梯读数（fan-in 在同一轮 worker 尝试内部降并发重跑 2 档）
  appendInfraOutcome(root, {
    startedAt: T_A1, ts: T_A1, runId: "r-rungs",
    mfi: {
      ...raceOutcome(T_A1, "r-rungs").mfi,
      rerun: { attempts: 3, retried_classes: ["incomplete"], terminal_class: "complete-red" },
      recoveryRounds: [{ concurrency: 64 }, { concurrency: 48 }, { concurrency: 32 }],
    },
  });
  const budget = readInfraBudget(root, INFRA_TASK);
  assert.equal(budget.includedCount, 1, "一轮 worker 尝试 = 一条 outcome 记录 ⇒ 恢复梯 3 档仍算 1 次");
  assert.equal(budget.confirmedCount, 1, "⛔ 把每个恢复档算成一次尝试（那会 1 轮就撞预算）");

  // 结构性断言：预算函数的数据源只有 outcome 记账行，⛔ 不读恢复梯 / step-trace 载体。
  const src = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "worker-retry-exemption.ts"), "utf8");
  const fn = src.slice(src.indexOf("export function readInfraBudget("));
  assert.ok(fn.includes("exitedNotLandedOutcomeRecords("), "数据源 = outcome 记账行");
  for (const forbidden of ["recoveryConcurrencySteps", "SUITE_RECOVERY_CONCURRENCY_LADDER", "fan-in-step-trace"]) {
    assert.equal(fn.includes(forbidden), false, `⛔ readInfraBudget 不得读 ${forbidden}（否则档位会被算成尝试）`);
  }
});

// ── AC4：重启后重算不丢 / resolve 是显式的代际重置边界 ────────────────────────────────────────────

test("AC4 — 预算从耐久载体重算：同一份载体两次读数逐字相同（driver 重启不重置）", (t) => {
  const root = makeRoot("infra-ac4-restart");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "r1", mfi: raceOutcome(T_A1, "r1").mfi });
  appendInfraOutcome(root, { startedAt: T_A2, ts: T_A2, runId: "r2", mfi: raceOutcome(T_A2, "r2").mfi });

  const a = readInfraBudget(root, INFRA_TASK);
  const b = readInfraBudget(root, INFRA_TASK); // 进程内重读 = 重启后的读法（函数无状态、⛔ 不缓存在内存）
  assert.equal(a.confirmedCount, 2);
  assert.equal(b.confirmedCount, 2, "重启不重置（读数完全由盘上载体决定）");
  assert.equal(b.kind, "park", "重启后仍然是 park（⛔ 回到 allow-retry）");
  assert.deepEqual(b.included.map((x) => x.runId), ["r1", "r2"], "计入的尝试清单可复核");
  assert.deepEqual(a.confirmedSubtypes, b.confirmedSubtypes);
});

test("AC4 — 最近一条 needs-human→ready resolve 是代际边界：之前的已确认基建被排除，额度恢复", (t) => {
  const root = makeRoot("infra-ac4-reset");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "r1", mfi: raceOutcome(T_A1, "r1").mfi });
  appendInfraOutcome(root, { startedAt: T_A2, ts: T_A2, runId: "r2", mfi: raceOutcome(T_A2, "r2").mfi });
  assert.equal(readInfraBudget(root, INFRA_TASK).kind, "park", "前置：无边界时两次已确认基建 ⇒ park");

  // 人的 resolve 落在两次尝试【之后】⇒ 新一代开始，额度恢复。
  const ev = appendResolveEvent(root, { at: T_A3 });
  const after = readInfraBudget(root, INFRA_TASK);
  assert.equal(after.evaluated, true);
  assert.equal(after.generation.kind, "resolve");
  assert.equal(after.generation.eventId, ev.record.eventId, "边界身份 = resolve 事件的 eventId（稳定键）");
  assert.equal(after.generation.carrierEpoch, ev.record.carrierEpoch, "carrierEpoch 可核");
  assert.equal(after.generation.seq, ev.record.seq, "seq 可核");
  assert.equal(after.excludedPreReset, 2, "边界前的两次尝试被排除（⛔ 静默计入本代）");
  assert.equal(after.excludedPreResetConfirmed, 2, "其中两次是已确认基建（重置前确实有过）");
  assert.equal(after.confirmedCount, 0, "本代 = 0");
  assert.equal(after.kind, "allow-retry", "resolve 之后额度恢复");

  // 边界之后的一次已确认基建 ⇒ 只算一次（⛔ 把上一代的两次一起算进来）
  const T_A4 = "2026-12-02T00:00:00.000Z";
  appendInfraOutcome(root, { startedAt: T_A4, ts: T_A4, runId: "r3", mfi: raceOutcome(T_A4, "r3").mfi });
  const next = readInfraBudget(root, INFRA_TASK);
  assert.equal(next.confirmedCount, 1, "新一代只计 1 次 ⇒ allow-retry（预算按代重置）");
  assert.equal(next.kind, "allow-retry");
  assert.equal(next.excludedPreReset, 2, "上一代仍如实报出（⛔ 消失）");
});

test("AC4 — needs-human→todo（retreat）⛔ 不是代际重置：只有 resolve 才重置", (t) => {
  const root = makeRoot("infra-ac4-retreat");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "r1", mfi: raceOutcome(T_A1, "r1").mfi });
  appendInfraOutcome(root, { startedAt: T_A2, ts: T_A2, runId: "r2", mfi: raceOutcome(T_A2, "r2").mfi });
  appendTaskStatusEvent(root, {
    taskId: INFRA_TASK, from: "needs-human", to: "todo", kind: "retreat", at: T_A3,
    actor: { kind: "cli", id: "retry-classification-test" }, recordedAt: T_A3,
  });
  const r = readInfraBudget(root, INFRA_TASK);
  assert.equal(r.generation.kind, "genesis", "retreat 不是 resolve ⇒ 仍没有代际边界");
  assert.equal(r.confirmedCount, 2, "上一代的两次仍然计入（⛔ 被一次 retreat 静默重置）");
  assert.equal(r.kind, "park");
});

test("AC4 — resolve 保持既有实现计数清零语义（reconcileNeedsHumanWithDisk 仍清 counts）", () => {
  // infra 预算只**读** resolve，⛔ 不改现有实现计数语义：人把 needs-human 翻回 ready 后，内存计数清零。
  // 这条断言是「resolve 的两半」的第二半（第一半在 readInfraBudget 的代际边界上）。
  const state = { counts: new Map([["t1", 3]]), needsHuman: new Set(["t1"]) };
  const root = makeRoot("rcl-resolve-counts");
  try {
    fs.writeFileSync(path.join(root, "tasks", "t1.md"), "---\nid: t1\nstatus: ready\n---\n", "utf8");
    const cleared = reconcileNeedsHumanWithDisk(state, root);
    assert.deepEqual(cleared, ["t1"], "磁盘离开 needs-human ⇒ 清除");
    assert.equal(state.counts.get("t1"), undefined, "实现重试计数被清零（既有语义逐字不变）");
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

// ── AC5：稳定身份 + 严格起点比较；边界/缺失/坏记录各自可辨且⛔ 静默计代 ───────────────────────────

test("AC5 — 尝试起点【恰好等于】边界 ⇒ ambiguous（⛔ 静默算进任何一代）", (t) => {
  const root = makeRoot("infra-ac5-equal");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  appendResolveEvent(root, { at: T_BOUNDARY });
  appendInfraOutcome(root, { startedAt: T_BOUNDARY, ts: T_BOUNDARY, runId: "r-eq", mfi: raceOutcome(T_BOUNDARY, "r-eq").mfi });
  const r = readInfraBudget(root, INFRA_TASK);
  assert.equal(r.evaluated, true);
  assert.equal(r.confirmedCount, 0, "边界上的尝试 ⛔ 计入本代");
  assert.equal(r.excludedPreReset, 0, "也 ⛔ 计入上一代");
  assert.equal(r.ambiguous.length, 1, "它被单独报为 ambiguous");
  assert.match(r.ambiguous[0].reason, /exactly at the resolve boundary/);
});

test("AC5 — 起点缺失 ⇒ ambiguous（⛔ 拿 ts 冒充起点、⛔ 静默计数）", (t) => {
  const root = makeRoot("infra-ac5-missing");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  appendInfraOutcome(root, { ts: T_A1, runId: "r-nostart", mfi: raceOutcome(T_A1, "r-nostart").mfi }); // 无 started_at
  const r = readInfraBudget(root, INFRA_TASK);
  assert.equal(r.confirmedCount, 0, "没有尝试起点 ⇒ 不可判代 ⇒ 不计");
  assert.equal(r.ambiguous.length, 1);
  assert.match(r.ambiguous[0].reason, /attempt start timestamp missing/);
  assert.equal(r.kind, "allow-retry", "未评估的条目⛔ 触发停派");
});

test("AC5 — 边界本身缺可读时间戳 ⇒ evaluated:false（⛔ 当成 genesis 而把旧代算进来）", (t) => {
  const root = makeRoot("infra-ac5-bad-boundary");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "r1", mfi: raceOutcome(T_A1, "r1").mfi });
  // 生产写入器接受空串 `at`（`event.at ?? now`：空串不是 null）⇒ 真实存在的「时刻读不出」形态。
  appendResolveEvent(root, { at: "" });
  const r = readInfraBudget(root, INFRA_TASK);
  assert.equal(r.evaluated, false, "边界时刻读不出 ⇒ 未评估（独立取值）");
  assert.equal(r.kind, "not-evaluated");
  assert.equal(r.remaining, null, "未评估 ⇒ remaining null（⛔ 写 0 让下游以为额度用尽）");
  assert.match(r.reason ?? "", /no readable `at` timestamp/);
});

test("AC5 — 坏行 / 重复行：corruptLines 与 duplicateRecords 各计各的，⛔ 静默丢、⛔ 重复计数", (t) => {
  const root = makeRoot("infra-ac5-corrupt-dup");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "r1", mfi: raceOutcome(T_A1, "r1").mfi });
  // 同一行重复追加（重放/重复扫描的形态）⇒ 去重键命中 ⇒ 只计一次
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "r1", mfi: raceOutcome(T_A1, "r1").mfi });
  fs.appendFileSync(path.join(root, WORKER_OUTCOME_REL), '{"task":"gap-infra","final_state":"exited-not-landed",\n', "utf8"); // 坏行

  const r = readInfraBudget(root, INFRA_TASK);
  assert.equal(r.confirmedCount, 1, "重复扫描 ⛔ 重复计数（AC6 幂等）");
  assert.equal(r.duplicateRecords, 1, "重复行被计数（可观测，⛔ 静默吞）");
  assert.equal(r.corruptLines, 1, "坏行被计数（⛔ 静默丢）");
  assert.equal(readInfraBudget(root, INFRA_TASK).confirmedCount, 1, "再扫一次仍 1（幂等）");
});

test("AC5 — 起点严格大于边界 ⇒ 计入本代；严格小于 ⇒ 排除（边界两侧都取假）", (t) => {
  const root = makeRoot("infra-ac5-strict");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  appendResolveEvent(root, { at: T_A2 });
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "before", mfi: raceOutcome(T_A1, "before").mfi });
  appendInfraOutcome(root, { startedAt: T_A3, ts: T_A3, runId: "after", mfi: raceOutcome(T_A3, "after").mfi });
  const r = readInfraBudget(root, INFRA_TASK);
  assert.deepEqual(r.included.map((x) => x.runId), ["after"], "只计边界之后的尝试");
  assert.equal(r.excludedPreReset, 1, "边界之前的被排除并计数");
  assert.equal(r.excludedPreResetConfirmed, 1, "被排除的那条也是已确认基建（收紧方向可核）");
  assert.equal(r.confirmedCount, 1);
  assert.equal(r.kind, "allow-retry");
});

// ── AC6：决策输出暴露边界 / 计数 / 类别 / ambiguous / 剩余预算，且落在 round 载体上 ────────────────

test("AC6 — 决策输出含全部六项读数，round 记录带 infra_budget（生产 driver 无 --json ⇒ 载体是唯一读面）", (t) => {
  const root = makeRoot("infra-ac6-output");
  t.after(() => rmSafe(root));
  writeTaskWithTouches(root, INFRA_TASK, ["plugin/scripts/x.ts"]);
  const ev = appendResolveEvent(root, { at: T_BOUNDARY });
  appendInfraOutcome(root, { startedAt: T_A1, ts: T_A1, runId: "r1", mfi: raceOutcome(T_A1, "r1").mfi });
  const r = readInfraBudget(root, INFRA_TASK);

  assert.equal(r.generation.eventId, ev.record.eventId, "① 重置边界");
  assert.equal(r.includedCount, 1, "② 计入条数");
  assert.equal(r.excludedPreReset, 0, "② 排除条数");
  assert.equal(r.verdictCounts["infra-race-exempt"], 1, "③ verdict 类别计数");
  assert.deepEqual(r.confirmedSubtypes, { race: 1 }, "③ 已确认基建的具名子类");
  assert.deepEqual(r.ambiguous, [], "④ ambiguous 明细（空 = 没有；⛔ 不是没算）");
  assert.equal(r.remaining, 0, "⑤ 剩余预算");
  assert.equal(r.budget, 1, "⑤ 预算分母");
  assert.ok(r.summary.includes("generation="), "⑥ 摘要可读");

  const rec = computeWorkerRoundRecord({
    round: 1, runId: "r", pid: 1, at: "t", action: "idle", inFlight: 0, pool: 0, stopReason: null,
    coldStartInflight: [],
    infraBudget: [{
      task: INFRA_TASK, evaluated: r.evaluated, kind: r.kind, budget: r.budget, remaining: r.remaining,
      generation: { ...r.generation }, includedCount: r.includedCount, confirmedCount: r.confirmedCount,
      confirmedSubtypes: { ...r.confirmedSubtypes }, verdictCounts: { ...r.verdictCounts },
      excludedPreReset: r.excludedPreReset, excludedPreResetConfirmed: r.excludedPreResetConfirmed,
      ambiguousCount: r.ambiguous.length, duplicateRecords: r.duplicateRecords, corruptLines: r.corruptLines,
      summary: r.summary,
    }],
  });
  assert.equal(rec.infra_budget.length, 1, "读数进了 round 记录（生产可观测）");
  assert.equal(rec.infra_budget[0].generation.eventId, ev.record.eventId, "边界身份在载体上");
  assert.equal(rec.infra_budget[0].confirmedCount, 1);
  assert.equal(rec.infra_budget[0].remaining, 0);
  assert.equal(computeWorkerRoundRecord({
    round: 2, runId: "r", pid: 1, at: "t", action: "idle", inFlight: 0, pool: 0, stopReason: null,
    coldStartInflight: [],
  }).infra_budget, null, "没给读数 ⇒ null（⛔ 与「跑过且无」的 [] 同形）");
});

test("AC6/AC3（接线）— driver 在已确认基建 × 预算用尽时把动作覆盖为 stop-terminal，并把子类传给注记", () => {
  const src = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "worker-driver.ts"), "utf8");
  const at = src.indexOf("const infra = readInfraBudget(rootDir, r.taskId");
  assert.ok(at >= 0, "normalizeWorkerOutcome 必须真的调用 readInfraBudget（⛔ 只在注释里提一句）");
  const tail = src.slice(at, at + 6000);
  assert.match(tail, /infraBudgets\.push\(/, "读数进本轮载体");
  assert.match(tail, /const infraPark = confirmedInfraSubtype\(exemption\.verdict\) !== null && infra\.evaluated && infra\.kind === "park"/,
    "停派的判据 = 已确认基建 ∧ 预算已评估 ∧ park（⛔ 在 evaluated:false 上停派）");
  assert.match(tail, /decisionKind = infraPark \? "stop-terminal" : decision\.kind/, "覆盖为 stop-terminal");
  assert.match(tail, /infraSubtype: exemption\.infraSubtype \?\? null/, "子类传进归一化事件（注记据此渲染）");
  const poolSrc = fs.readFileSync(path.join(REPO_ROOT, "plugin", "scripts", "worker-pool.ts"), "utf8");
  assert.match(poolSrc, /infraSubtype: e\.exitedNotLanded!\.infraSubtype \?\? null/, "处理单元把子类交给注记渲染");
});
