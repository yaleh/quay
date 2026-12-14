// Shared harness for the goal-driver shards (split of the former monolithic goal-driver test by
// gap-suite-split-15-over-30s-test-files; its filing/goal-next/request-queue half was re-split by
// gap-suite-goal-driver-monolith-recreated). ONE copy of every depth-0 helper — the shards import
// the names they use; ⛔ no shard re-declares a fixture.
//
// REPO_ROOT is derived from THIS file's own location (plugin/test/helpers/ → ../../..), never from
// a sibling test file's path: a harness that spells a shard's path breaks the moment that shard is
// split (tasks/gap-suite-goal-driver-monolith-recreated AC8 — no live comment may point at a path
// that no longer exists).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, spawn } from 'node:child_process';

import {
  goalAchievedFromRecords,
  computeGoalGaps,
  isTaskStuck,
  readTaskFacts,
  checkStaleness,
  checkAchievedFailing,
  readFrozenFailing,
  recheckFrozenFailing,
  // ②b 常设域内立案前复核（gap-standing-violated-false-spawn-no-prefiling-recheck）
  recheckStandingFailing,
  readHostHealth,
  // 复核执行根的新鲜度（gap-frozen-recheck-lagging-checkout-false-gap-filing）：版本半边读数
  readRecheckRootFreshness,
  parseFrozenFailingReading,
  isFilingGapState,
  // ⑥c 缺口可见性 fact（gap-goal-driver-computed-gaps-never-surfaced-as-a-round-fact）
  gapViewEntries,
  gapViewFact,
  GOAL_GAPS_FACT_NAME,
  // 缺口态按判据载体的机械三分（gap-done-unresolved-conflates-workable-with-world-gated）
  classifyCriterionKind,
  readsProductionCarrier,
  productionCarriersOf,
  worldGatedRoutes,
  CRITERION_KINDS,
  WORLD_GATED_ROUTE,
  PRODUCTION_CARRIER_TOKEN_RE,
  sweepFrozenAcs,
  goalDriverRoutines,
  runGoalRound,
  runGapSpawnPass,
  // 立案台账（tasks/gap-goal-driver-filing-throttle）— the throttle judgement surface's carrier.
  appendGoalFilingRow,
  readGoalFilingLedger,
  buildGapWorkerPrompt,
  readReadyPoolJudgment,
  goalSpawnCap,
  goalGapWorkerTimeoutMs,
  // ⑨ 每轮 CI run 载体采集（tasks/gap-develop-ci-first-decisive-green）
  goalCiRunsCollect,
  goalCiRunsThrottleMs,
  GAP_WORKER_TIMEOUT_MS_DEFAULT,
  GOAL_SPAWN_CAP_DEFAULT,
  GOAL_ROUND_REL,
  GOAL_CONTROL_STATE_REL,
  goalCloseBlockFromRecords,
  probeLedger,
  goalFlipDecision,
  targetHealthFact,
  deriveTargetHealth,
  resolveTargetBinding,
  declaredTargetBinding,
  buildHealthProbeArgv,
  parseHealthProbe,
  readDeliveredPluginVersion,
  TARGET_HEALTH_FACT_NAME,
  HEALTH_REQUIRED_CARRIERS,
  HEALTH_OBSERVED_CARRIERS,
  HEALTH_WINDOW_SEC_DEFAULT,
  // 业务目标层（第二层提问：退出条件 ⊨ 业务目标 —— gap-goal-sufficiency-judges-wrong-layer-and-emits-unverifiable-verdict）
  goalSufficiencyVerdict,
  semanticSufficiencyVerdict,
  collectObjectiveEvidence,
  objectiveEvidenceProfile,
  verifyObjectiveAssertion,
  objectiveAssertionCommand,
  objectiveCacheKey,
  objectiveSufficiencyVerdict,
  objectiveSufficiencyVerdictDetail,
  resetObjectiveCacheForTest,
  resetSufficiencyCacheForTest,
  OBJECTIVE_EVIDENCE_CARRIERS,
  OBJECTIVE_ASSERTION_FIELDS,
} from '../../scripts/goal-driver.ts';
import { readsFrozenPopulation } from '../../../packages/quay/src/core/goal-store.ts';
import { runResidentQualityGateLoop } from '../../scripts/quality-gate-driver.ts';
import { DRIVER_KINDS, KNOWN_KINDS, GOAL_ACCEPTANCE_ACTIVE_ENV } from '../../scripts/driver-runtime.ts';
// cli/driver.ts 的 KINDS 白名单（AC6 断言对象；已导出）。
import { KINDS } from '../../../packages/quay/src/cli/driver.ts';
// goal 动词 argv 的单一构造点 + 「quay CLI 解析得出吗」的判据（AC5 断言对象）。
import { goalStoreArgv, goalCliResolvable } from '../../scripts/meta-driver.ts';
// The goal request queue's WRITE half (tasks/gap-goal-request-queue / AC-936). The consume half is
// judged by the request-queue shard; seeding through the production submit function keeps the two
// halves on ONE definition of the row shape (硬规则 5b).
import { submitGoalRequest } from '../../../packages/quay/src/core/goal-request.ts';


/** 把一个 GOAL/AC 记录写成 goals/ 下的真实 frontmatter 文件（⛔ 不注入 seam，跑真 goal-store CLI）。
 *  body 缺省无 `## 退出条件`（= 充分性机械判 insufficient）；需要语义判定接缝的用例显式给 body。 */

// ── I2 纯推导 ─────────────────────────────────────────────────────────────────

// 代码根（goal 动词的 quay CLI 入口从这里解析，经 goalStoreArgv）；数据根（goals/）在各测试里给临时目录。
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

function writeGoalFile(tmp, { id, status, kind, goal, criterion, body = '## body\nx' }) {
  const lines = ['---', `id: ${id}`, 'title: t', `status: ${status}`, `kind: ${kind}`];
  if (goal) lines.push(`goal: ${goal}`);
  if (criterion !== undefined) lines.push('criterion: |', `  ${criterion}`);
  lines.push('origin: test fixture', '---', '');
  for (const line of body.split('\n')) lines.push(line);
  lines.push('');
  fs.writeFileSync(path.join(tmp, 'goals', `${id}-t.md`), lines.join('\n'), 'utf8');
}

const goalStoreAbs = path.join(repoRoot, 'packages', 'quay', 'src', 'core', 'goal-store.ts');

function writeStandingGoalFile(tmp, { id, status, kind, goal, criterion, longTerm = false }) {
  const lines = ['---', `id: ${id}`, 'title: t', `status: ${status}`, `kind: ${kind}`];
  if (goal) lines.push(`goal: ${goal}`);
  if (criterion !== undefined) lines.push('criterion: |', `  ${criterion}`);
  if (longTerm) lines.push('long-term: true');
  lines.push('origin: test fixture', '---', '', '## body', 'x', '');
  fs.writeFileSync(path.join(tmp, 'goals', `${id}-t.md`), lines.join('\n'), 'utf8');
}

/** 造一个**真 git 仓库**夹具根，返回一个有界 git 运行器（`git(args) => stdout`，非零退出即抛）。
 *
 *  为什么需要真仓库（gap-frozen-recheck-lagging-checkout-false-gap-filing）：立案前复核读数的**版本
 *  半边**（`headSha` / `behindDevelop`）量的是「复核跑在哪个根上」——只有真 git 根才有 `HEAD` 与
 *  `develop` 可比。裸 tmp 根上这两个量恒读不出（⛔ 那条路径的既有行为由 s10 的裸根用例守着，不得
 *  被本夹具取代）。另外：criterion 的执行 cwd 由 goal-store 的 `resolveGitRoot(goalDir)` 决定
 *  （goal-store.ts），仓库根就是它 ⇒ 夹具可以用「某个提交里有没有这个文件」直接控制判据真假。
 *  ⛔ git 身份走**子进程 env**，⛔ 不写 repo config（memory: fixture-git-identity-in-child-env）。 */
function mkGitFixtureRoot(tmp, { branch = 'main' } = {}) {
  const env = {
    ...process.env,
    GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.invalid',
    GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.invalid',
  };
  const must = (args) => {
    const r = spawnSync('git', ['-C', tmp, ...args], { encoding: 'utf8', env });
    if (r.error) throw new Error(`git ${args.join(' ')} spawn error: ${r.error.message}`);
    if (r.status !== 0) throw new Error(`git ${args.join(' ')} exit ${r.status}: ${String(r.stderr || '').trim().slice(0, 300)}`);
    return String(r.stdout ?? '').trim();
  };
  must(['init', '-b', branch]);
  return must;
}

function hasPrefilingEvidence(e) {
  return ['ac', 'outcome', 'verdict', 'durationMs'].every((k) => k in e)
    && (('hostFreeBytes' in e) || ('load1' in e));
}

const PRE_CHANGE_ENTRY = {
  ac: 'AC-259',
  outcome: 'confirmed-failing',
  cause: 'still-false',
  reason: "acceptance failed (exit 1) — AC-259: repo version mismatch (want 0.7.0-dev): [('packages/quay/package.json', '0.7.1'), ('packages/quay-native/package.json', '0.7.1'), ('packages/quay-github/package.json', '0.7.1'), ('packages/quay-backlog/package.json', '0.7.1'), ('.claude-plugin/marketplace.json', '0.7.1'), ('plugin/.claude-plugin/marketplace.json', '0.7.1'), ('plugin/.claude-plugin/plugin.json', '0.7.1'), ('plugin/VERSION', '0.7.1')]",
};

function mkTargetRoot({
  missingCarriers = [], pluginVersion, initStateAbsent = false, linkAbsent, roundRecords = [],
} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-target-'));
  const q = path.join(dir, '.quay');
  fs.mkdirSync(q, { recursive: true });
  for (const name of [...HEALTH_REQUIRED_CARRIERS, ...HEALTH_OBSERVED_CARRIERS]) {
    if (missingCarriers.includes(name)) continue;
    fs.writeFileSync(path.join(q, name), '{}\n', 'utf8');
  }
  for (const name of roundRecords) fs.writeFileSync(path.join(q, name), '{}\n', 'utf8');
  // The probe reads the project GUIDANCE LINK `<root>/.quay/plugin` (NOT a state file —
  // gap-project-quay-pointer-is-init-plugin-root-and-version-records-derive-from-it (E)): its version
  // comes from the link TARGET's `.claude-plugin/plugin.json`, its age from the link's own lstat
  // mtime. `initStateAbsent` is kept as an alias for `linkAbsent` so older call sites keep meaning.
  const absent = linkAbsent ?? initStateAbsent;
  if (!absent && pluginVersion !== undefined) {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-target-plugin-'));
    fs.mkdirSync(path.join(target, '.claude-plugin'), { recursive: true });
    fs.writeFileSync(path.join(target, '.claude-plugin', 'plugin.json'), JSON.stringify({ name: 'quay', version: pluginVersion }), 'utf8');
    fs.symlinkSync(target, path.join(q, 'plugin'));
  }
  return dir;
}

const DELIVERED_VERSION = readDeliveredPluginVersion(repoRoot);

function spawnTargetDriverFixture(targetRoot) {
  return spawn(process.execPath, ['-e', 'setTimeout(()=>{}, 30000)', 'worker-driver.js', '--root', targetRoot], { stdio: 'ignore' });
}

function waitForProcessVisible(pid, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = spawnSync('ps', ['-o', 'args=', '-p', String(pid)], { encoding: 'utf8' });
    if (r.status === 0 && String(r.stdout).includes('worker-driver.js')) return true;
    spawnSync(process.execPath, ['-e', 'setTimeout(()=>{},120)']); // 有界小睡（不引入额外依赖）
  }
  return false;
}

function cannedProbePrefix(tmp, reading) {
  const f = path.join(tmp, 'canned-probe.js');
  fs.writeFileSync(f, `process.stdin.resume();process.stdin.on('end',()=>process.stdout.write(JSON.stringify(${JSON.stringify(reading)})+String.fromCharCode(10)));`, 'utf8');
  return ['bash', '-c', `cat >/dev/null; node ${f}`];
}

function judgeCmd(obj) {
  return ['node', '-e', `process.stdout.write(${JSON.stringify(JSON.stringify(obj))})`];
}

function writeEvidenceCarrier(tmp, rows) {
  fs.mkdirSync(path.join(tmp, '.quay'), { recursive: true });
  fs.writeFileSync(
    path.join(tmp, '.quay', 'productization-verification.jsonl'),
    rows.map((r) => JSON.stringify(r)).join('\n') + '\n',
    'utf8',
  );
}

function evRecord(ac, { host = 'hostA', project_root = '/p/one', task_id = 'T-1' } = {}) {
  return { ts: '2026-09-12T00:00:00Z', ac, host, project_root, task_id };
}

const OBJECTIVE_GOAL = {
  id: 'GOAL-001',
  title: 't',
  body: '## 背景\nbg\n\n## 退出条件\n\n1. 条件一\n',
};

const OBJECTIVE_ACS = [
  { id: 'AC-001', title: 't1', expect: 'e1', status: 'achieved' },
  { id: 'AC-002', title: 't2', expect: 'e2', status: 'achieved' },
];

function resetObjectiveTestState() {
  resetSufficiencyCacheForTest();
  resetObjectiveCacheForTest();
}

function derivedCriterionRecords() {
  return [
    { id: 'GOAL-900', title: 'closed goal', status: 'achieved' },
    { id: 'AC-203', title: 'frozen subject', status: 'achieved', goal: 'GOAL-900', expect: 'e', criterion: 'exit 1' },
    { id: 'AC-242', title: 'derived meta', status: 'achieved', goal: 'GOAL-900', longTerm: true, expect: 'e', criterion: 'node goal-store.ts check --stale-pass' },
    { id: 'AC-214', title: 'ordinary standing', status: 'achieved', goal: 'GOAL-900', longTerm: true, expect: 'e', criterion: 'exit 0' },
  ];
}

const derivedByAc = (gaps) => new Map(gaps.map((g) => [g.ac, g]));

// Every `GapState` value. ⚠️ `stalled` stays listed for INPUT compatibility (the driver no longer
// emits it — see gap-goal-driver-blocked-taxonomy); the three `blocked-*` states are what it emits.
const ALL_GAP_STATES = ['gap', 'workable', 'world-gated', 'unclassified', 'stalled', 'blocked-needs-human', 'blocked-promotion', 'blocked-dispatch', 'not-evaluated', 'standing-violated', 'active-goal-violated', 'frozen-violated', 'derived-routed', 'in-progress', 'standing-ok'];

const QUIET_GAP_STATES = ['in-progress', 'standing-ok'];

// ── filing / goal-next / request-queue fixtures ──────────────────────────────────────────────────
// Moved out of the former monolithic goal-driver test (tasks/gap-suite-goal-driver-monolith-
// recreated B2): every shard of that family imports these names — ⛔ no shard re-declares a fixture,
// and ⛔ no shard imports another shard (that would run the same case twice).

const HOUR = 60 * 60 * 1000;
/** A fixed wall-clock origin, so every filing assertion is an EXACT instant, not "roughly now". */
const T0 = Date.parse('2026-11-06T07:49:45.867Z');
/** The filing-throttle policy the cooldown/cap cases judge against. */
const FILING_CFG = { perAcCooldownMs: 6 * HOUR, perAcPerDay: 3 };
const REQ_REASON = 're-evaluate after the landing criterion changed';

/** 台账里的一条 `spawned`（意图）行——经**被测代码自己的** appendGoalFilingRow 写，⛔ 不手拼 JSON。 */
function seededSpawn(ledgerPath, { requestId, ac, goal = 'GOAL-001', atMs }) {
  const w = appendGoalFilingRow(ledgerPath, {
    state: 'spawned',
    requestId,
    ac,
    goal,
    at: new Date(atMs).toISOString(),
    promptSha: '0000000000000000',
    round: 'R-seed',
    taskCount: 0,
  });
  assert.equal(w.ok, true, `种子台账行必须真的写进去（${w.error}）`);
}

/** 读回台账（节流判定面的输入就是它，⛔ 不在测试里另造一份 rows）。 */
function ledgerAt(ledgerPath) {
  const r = readGoalFilingLedger(ledgerPath);
  assert.equal(r.readable, true, '种子台账必须可读');
  return r;
}

/** 一次可立案的缺口集（`isFilingGapState` 四态之一：`gap`）。 */
function gapOf(acs) {
  return acs.map((ac) => ({ goal: 'GOAL-001', ac, state: 'gap', taskCount: 0 }));
}

/** 跑一次 spawn pass（`gapWorkerCmd: "true"` = 真子进程但零成本）。 */
function spawnPass(root, gaps, opts = {}) {
  return runGapSpawnPass(gaps, [{ id: 'GOAL-001', title: 'g', status: 'active' }, ...gaps.map((g) => ({
    id: g.ac, goal: g.goal, title: g.ac, expect: 'e', status: 'active',
  }))], root, {
    gapWorkerCmd: 'true',
    resourceGateArgv: ['true'],
    spawnCap: 5,
    filingRound: 'R1',
    ...opts,
  });
}

function tmpdir(tag) {
  return fs.mkdtempSync(path.join(os.tmpdir(), `goal-filing-throttle-${tag}-`));
}

/** 在夹具 root 上提交一条请求（走生产 submit 函数；`goals/` 的真存在性在本 family 不是被测对象）。 */
function seedRequest(root, goal, ac, reason = REQ_REASON) {
  const r = submitGoalRequest({
    root,
    goal,
    ac,
    reason,
    probe: () => 'exists',
    now: () => new Date(T0),
  });
  assert.equal(r.ok, true, `种子请求必须真的写进去（${JSON.stringify(r.refusal)}）`);
  return r.requestId;
}

/** 夹具：一个 active GOAL + 给定 criterion 的 active AC（真跑判据，⛔ 不注入 verdict）。 */
function seedGoalFixture(tag, criterion) {
  const tmp = tmpdir(tag);
  fs.mkdirSync(path.join(tmp, 'goals'), { recursive: true });
  fs.mkdirSync(path.join(tmp, 'tasks'), { recursive: true });
  writeStandingGoalFile(tmp, { id: 'GOAL-001', status: 'active', kind: 'goal' });
  writeStandingGoalFile(tmp, { id: 'AC-002', status: 'active', kind: 'criterion', goal: 'GOAL-001', criterion });
  return tmp;
}

const roundOpts = (nowMs) => ({
  scriptRoot: repoRoot,
  gapWorkerCmd: 'true',
  resourceGateArgv: ['true'],
  spawnCap: 0, // ⛔ 请求队列 shard 只读请求消费，不立案
  now: () => new Date(nowMs),
});

/** 造一轮：carrier 是投给 driver 的轮载体路径（它同时是 history 的读面）。 */
async function persistenceRound(tmp, carrier) {
  return runGoalRound(tmp, {
    scriptRoot: repoRoot,
    gapWorkerCmd: 'true',
    resourceGateArgv: ['true'],
    spawnCap: 0, // ⛔ 只读投影，不 spawn
    goalRoundCarrierPath: carrier,
    now: () => new Date(T0),
  });
}

/** 把 `row` 原样写进 `n` 个历史轮（每轮一条 goal-next fact，信封与 computeRoundRecord 一致）。 */
function seedHistoryRounds(carrier, row, n, { firstRound = 1 } = {}) {
  const lines = [];
  for (let i = 0; i < n; i++) {
    lines.push(JSON.stringify({
      round: firstRound + i,
      run_id: 'fixture',
      ts: '2026-11-06T00:00:00.000Z',
      halted: false,
      facts: [{ name: 'goal-next', value: { rows: [row], evaluated: true, cause: null }, state: 'verified', reason: 'fixture' }],
      stopped_mid_round: false,
      skipped_routines: [],
    }));
  }
  fs.writeFileSync(carrier, `${lines.join('\n')}\n`, 'utf8');
}

export { ALL_GAP_STATES, CRITERION_KINDS, DELIVERED_VERSION, DRIVER_KINDS, WORLD_GATED_ROUTE, PRODUCTION_CARRIER_TOKEN_RE, classifyCriterionKind, productionCarriersOf, readsProductionCarrier, worldGatedRoutes, mkGitFixtureRoot, readRecheckRootFreshness, GAP_WORKER_TIMEOUT_MS_DEFAULT, GOAL_ACCEPTANCE_ACTIVE_ENV, GOAL_CONTROL_STATE_REL, GOAL_GAPS_FACT_NAME, GOAL_ROUND_REL, GOAL_SPAWN_CAP_DEFAULT, HEALTH_OBSERVED_CARRIERS, HEALTH_REQUIRED_CARRIERS, HEALTH_WINDOW_SEC_DEFAULT, KINDS, KNOWN_KINDS, OBJECTIVE_ACS, OBJECTIVE_ASSERTION_FIELDS, OBJECTIVE_EVIDENCE_CARRIERS, OBJECTIVE_GOAL, PRE_CHANGE_ENTRY, QUIET_GAP_STATES, TARGET_HEALTH_FACT_NAME, assert, buildGapWorkerPrompt, buildHealthProbeArgv, cannedProbePrefix, checkAchievedFailing, checkStaleness, collectObjectiveEvidence, computeGoalGaps, declaredTargetBinding, deriveTargetHealth, derivedByAc, derivedCriterionRecords, evRecord, fileURLToPath, fs, gapViewEntries, gapViewFact, goalAchievedFromRecords, goalCiRunsCollect, goalCiRunsThrottleMs, goalCliResolvable, goalCloseBlockFromRecords, goalDriverRoutines, goalFlipDecision, goalGapWorkerTimeoutMs, goalSpawnCap, goalStoreAbs, goalStoreArgv, goalSufficiencyVerdict, hasPrefilingEvidence, isFilingGapState, isTaskStuck, judgeCmd, mkTargetRoot, objectiveAssertionCommand, objectiveCacheKey, objectiveEvidenceProfile, objectiveSufficiencyVerdict, objectiveSufficiencyVerdictDetail, os, parseFrozenFailingReading, parseHealthProbe, path, probeLedger, readDeliveredPluginVersion, readFrozenFailing, readHostHealth, readReadyPoolJudgment, readTaskFacts, readsFrozenPopulation, recheckFrozenFailing, recheckStandingFailing, repoRoot, resetObjectiveCacheForTest, resetObjectiveTestState, resetSufficiencyCacheForTest, resolveTargetBinding, runGapSpawnPass, runGoalRound, runResidentQualityGateLoop, semanticSufficiencyVerdict, spawn, spawnSync, spawnTargetDriverFixture, sweepFrozenAcs, targetHealthFact, test, verifyObjectiveAssertion, waitForProcessVisible, writeEvidenceCarrier, writeGoalFile, writeStandingGoalFile, FILING_CFG, HOUR, REQ_REASON, T0, gapOf, ledgerAt, persistenceRound, roundOpts, seedGoalFixture, seedHistoryRounds, seedRequest, seededSpawn, spawnPass, tmpdir };
