// @test-group engine
//
// gap-meta-goaloutcomedispositionvalue — `continue` is a HOLDING verdict WITH AN EXPIRY, and once the
// hold expires the disposition channel must say so instead of replying "carry-on".
//
// THE DEFECT THIS FILE PINS (production carrier read 2026-12-18T02:01:35Z):
// `.quay/throughput-ab.json` carried `goalOutcome.verdict:"continue"` with
// `continueBudget:{consecutiveRounds:9, maxConsecutiveRounds:8}` — the carrier's OWN reason said the
// hold is EXHAUSTED and AC-992's criterion fails on exactly that budget — yet the goal round's
// `goalOutcomeDisposition` read `action:"carry-on"`, `escalation:null`. Cause: the producer
// (`buildGoalOutcomeDispositionFact`) copied `goal` + `verdict` + the three lists and ⛔ NOT the
// budget, so the consumer had no way to tell "keep measuring" from "the expiry has passed". The one
// signal that says a disposition is required now never reached the disposition channel.
//
// THE CONTRACT, exercised on eight arms:
//   (a) POSITIVE — a fixture carrier whose `continueBudget.consecutiveRounds` EXCEEDS
//       `maxConsecutiveRounds`, driven through the REAL reader → the REAL producer builder → the REAL
//       consumer, yields `action:"escalate-needs-human"` with `escalation.target:"human"`, and the
//       escalation NAMES the budget numbers. Pre-change (a builder that drops the budget) this arm
//       reads `carry-on` — that is what makes it falsifiable, and arm (h) runs exactly that shape.
//   (b) NEGATIVE CONTROL — a within-ceiling `continue` (3/8) still yields `carry-on` with
//       `escalation:null`. An implementation that escalates on every `continue` reds here.
//   (c) BOUNDARY — exactly at the ceiling (8/8) is NOT exhausted (`>` not `>=`): `carry-on`.
//   (d)(e) THREE-STATED BUDGET (硬规则 3b) — a `continue` carrier that published NO budget
//       (pre-AC-992) reads `absent`, and a malformed one reads `unreadable`; both keep `carry-on`
//       BUT the state is carried verbatim, so "no expiry was measured" never shares a shape with
//       "the expiry has not passed". ⛔ AC-992's criterion is what reds such a carrier; this layer
//       does not convict it a second time.
//   (f) ADDRESSEE GUARD — an exhausted hold about a goal the store no longer has `active` is
//       `goal-not-active` with no escalation (a human already disposed of that goal).
//   (g) WIRING — one round of the REAL resident goal loop over a fixture carrier with an exhausted
//       budget leaves `escalate-needs-human` on the goal round carrier (`.quay/goal-round.jsonl`,
//       written by the loop itself, ⛔ not a hand-built record): the reading reaches the record.
//   (h) PRE-FIX SHAPE — a recorded producer value WITHOUT `continueBudget` (≡ reverting the builder
//       to dropping it) consumes to `carry-on`. Arms (a)+(h) are the two sides of the same判决.
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/goal-outcome-continue-budget-escalation.test.mjs

import { test, after } from 'node:test';
import {
  assert,
  fs,
  os,
  path,
  repoRoot,
  GOAL_CONTROL_STATE_REL,
  GOAL_ROUND_REL,
  goalDriverRoutines,
  runResidentQualityGateLoop,
  writeGoalFile,
} from './helpers/goal-driver-harness.mjs';
import { consumeGoalOutcomeDisposition } from '../scripts/goal-driver.ts';
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  buildGoalOutcomeDispositionFact,
  readThroughputAbCarrier,
} from '../scripts/throughput-ab-refresh-routine.ts';

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmpdir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `goal-continue-budget-${tag}-`));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

const WINDOW_END = '2026-12-18T02:00:00.000Z';
const NOT_MET = ['AC-968', 'AC-974', 'AC-975'];
const BREACHED = ['firstLandingRate', 'workerRoundsPerTaskP95'];

/** A carrier-shaped document with the producer's own schema token, a parseable `candidate.windowEnd`
 *  and a `goalOutcome` block whose budget the arms below vary. `budget === undefined` ⇒ the field is
 *  omitted entirely (the pre-AC-992 carrier). */
function carrierDoc({ verdict = 'continue', budget, goal = 'GOAL-918' } = {}) {
  const goalOutcome = {
    evaluated: true,
    goal,
    verdict,
    notMet: NOT_MET,
    guardrailViolations: BREACHED,
    contradictedAchieved: ['AC-973'],
    reason: 'fixture: the goal-level conclusion was derived from this window',
    ...(budget === undefined ? {} : { continueBudget: budget }),
  };
  return {
    schema: CARRIER_SCHEMA,
    evaluated: true,
    goalOutcome,
    candidate: { windowEnd: WINDOW_END },
  };
}

/** A workspace holding JUST the carrier (the pure arms read nothing else). */
function carrierWorkspace(tag, doc) {
  const root = tmpdir(tag);
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  fs.writeFileSync(path.join(root, CARRIER_REL), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return root;
}

/** The full production pipeline for the pure arms: the carrier as READ by the producer's own reader,
 *  the producer's own builder, then the consumer. ⛔ No hand-built Fact. */
function dispose(root, goalStatus = 'active') {
  const fact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  return { fact, reading: consumeGoalOutcomeDisposition(fact, goalStatus) };
}

// ── (a) 正臂：过期的持有 ⇒ 升级到人 ───────────────────────────────────────────────────────────────

test('(a) 正臂：continueBudget 9 > 8（载体自己的 9/8）⇒ escalate-needs-human / target human', () => {
  const root = carrierWorkspace('exhausted', carrierDoc({ budget: { consecutiveRounds: 9, maxConsecutiveRounds: 8, source: 'carried-forward', detail: null } }));
  const { fact, reading } = dispose(root);

  // 生产者先把它**抄进**处置记录——改前这里没有该字段，arm 从这里起红。
  assert.equal(fact.value.disposition, 'recorded', '载体带一条已记录的目标级结论');
  assert.deepEqual(
    fact.value.continueBudget,
    { state: 'exhausted', consecutiveRounds: 9, maxConsecutiveRounds: 8, source: 'carried-forward', detail: null },
    'continueBudget 必须原样进入处置记录，且由两个整数判定为 exhausted（⛔ 折成布尔）',
  );

  assert.equal(reading.action, 'escalate-needs-human', '持有已过期 ⇒ 这一轮要求人裁定，⛔ 不是 carry-on');
  assert.equal(reading.evaluated, true, '已记录的结论 ⇒ evaluated:true');
  assert.equal(reading.cause, null, '没有拒因时 cause 为 null');
  assert.equal(reading.goal, 'GOAL-918', '处置点名 goal');
  assert.equal(reading.verdict, 'continue', 'verdict 原样（⛔ 改写成 not-achieved）');
  assert.deepEqual(reading.continueBudget.state, 'exhausted', '消费者读数公开预算态，使「为什么升级」可核');

  assert.ok(reading.escalation, '升级必须是结构化对象');
  assert.equal(reading.escalation.target, 'human', '升级对象 = 人');
  assert.equal(reading.escalation.kind, 'needs-human', '升级动作 = needs-human');
  assert.match(reading.escalation.reason, /EXHAUSTED/, '升级理由说明持有已过期');
  assert.match(reading.escalation.reason, /9 > 8/, '升级理由点名载体的两个真实数字');
  assert.match(reading.escalation.reason, /GOAL-918/, '升级理由点名 goal');
  assert.match(reading.escalation.reason, /human/, '升级理由点名下一个动作归人');
  assert.equal(reading.escalation.carrierWindowEnd, WINDOW_END, '升级可定位到被处置的那一窗结论');
  // 摘要行（goal-driver 写成 goalOutcome=…）读的就是 action：这一条必须是升级。
  assert.deepEqual(reading.notMet, NOT_MET, '旁证原样带出');
});

// ── (b) 负控制：额度内的 continue 仍是一句「继续」 ─────────────────────────────────────────────────

test('(b) 负控制：3/8 的 continue ⇒ carry-on 且无升级（见 continue 就升级会红）', () => {
  const root = carrierWorkspace('within', carrierDoc({ budget: { consecutiveRounds: 3, maxConsecutiveRounds: 8, source: 'carried-forward', detail: null } }));
  const { reading } = dispose(root);
  assert.equal(reading.action, 'carry-on', '额度内的持有读数 ⇒ 继续测量');
  assert.equal(reading.escalation, null, '不需要升级时 escalation 必须是 null（⛔ 空对象）');
  assert.equal(reading.continueBudget.state, 'within-ceiling', '预算态点名「在额度内」');
  assert.equal(reading.continueBudget.consecutiveRounds, 3, '数字原样');
});

// ── (c) 边界：== 上限仍不算过期（判据是 >） ──────────────────────────────────────────────────────

test('(c) 边界：8/8 ⇒ 仍 carry-on（判据是 >，⛔ >=）', () => {
  const root = carrierWorkspace('boundary', carrierDoc({ budget: { consecutiveRounds: 8, maxConsecutiveRounds: 8, source: 'carried-forward', detail: null } }));
  const { reading } = dispose(root);
  assert.equal(reading.continueBudget.state, 'within-ceiling', '正好等于上限 ⇒ 还没过期');
  assert.equal(reading.action, 'carry-on', '边界上不升级');
  assert.equal(reading.escalation, null, '边界上无升级对象');
});

// ── (d)(e) 三态：没发布预算 / 发布了一个读不懂的预算，都不得冒充「在额度内」 ────────────────────────

test('(d) 没发布预算（pre-AC-992 载体）⇒ absent，且不与 within-ceiling 同形', () => {
  const root = carrierWorkspace('absent', carrierDoc({ budget: undefined }));
  const { fact, reading } = dispose(root);
  assert.equal(fact.value.continueBudget.state, 'absent', '载体读了 continue 却没带预算 ⇒ absent（具名）');
  assert.match(fact.value.continueBudget.detail, /no continueBudget/, '拒因点名缺失的那一项');
  assert.equal(reading.action, 'carry-on', '本层不重复罚 pre-AC-992 载体（AC-992 的判据盯它）');
  assert.equal(reading.escalation, null, '没测到过期 ⇒ 不得凭空升级');
  assert.notEqual(reading.continueBudget.state, 'within-ceiling', '「没测到过期」⛔ 不得与「没过期」同形');
});

test('(e) 预算块读不懂 ⇒ unreadable（⛔ 落回 within-ceiling，也 ⛔ 升级）', () => {
  const root = carrierWorkspace('unreadable', carrierDoc({ budget: { consecutiveRounds: '9', maxConsecutiveRounds: 8 } }));
  const { fact, reading } = dispose(root);
  assert.equal(fact.value.continueBudget.state, 'unreadable', '两个整数读不出 ⇒ 具名的第三态');
  assert.match(fact.value.continueBudget.detail, /non-negative integers/, '拒因说明要求');
  assert.equal(reading.action, 'carry-on', '读不懂预算 ≠ 已过期（⛔ 猜成升级）');
  assert.equal(reading.escalation, null, '读不懂时不升级');
});

// ── (f) 收件人闸：目标已不 active ⇒ 人已经处置过它了 ───────────────────────────────────────────────

test('(f) 过期但目标已 achieved ⇒ goal-not-active，无升级', () => {
  const root = carrierWorkspace('inactive', carrierDoc({ budget: { consecutiveRounds: 12, maxConsecutiveRounds: 8, source: 'carried-forward', detail: null } }));
  const { reading } = dispose(root, 'achieved');
  assert.equal(reading.action, 'goal-not-active', '已关闭的目标再升级一次是假陈述');
  assert.equal(reading.escalation, null, '已关闭的目标无升级对象');
  assert.equal(reading.continueBudget.state, 'exhausted', '预算读数仍然如实带出（⛔ 因目标状态而抹掉）');
});

// ── (g) 接线：真实一轮 goal driver 把这条升级写进轮载体 ──────────────────────────────────────────

/** A workspace the REAL goal driver can run a round on: `goals/` + `tasks/` (its pass-1 reads) plus
 *  the carrier under test. ⛔ No `.quay/goal-round.jsonl` is pre-seeded — the round record asserted
 *  on is written by the resident loop itself. */
function goalWorkspace(tag, doc) {
  const root = tmpdir(tag);
  fs.mkdirSync(path.join(root, 'goals'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  writeGoalFile(root, { id: 'GOAL-918', status: 'active', kind: 'goal' });
  fs.writeFileSync(path.join(root, CARRIER_REL), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
  return root;
}

/** One round of the real driver (real routine table, real round-record envelope), then the
 *  `goal-ring` fact that round LANDED on the carrier. */
async function runOneRound(root) {
  const roundLog = path.join(root, GOAL_ROUND_REL);
  const code = await runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: true,
    maxRounds: null,
    roundLogFile: roundLog,
    runId: 'goal-continue-budget',
    json: false,
    routines: goalDriverRoutines(root, {
      scriptRoot: repoRoot,
      // Real but zero-cost children for the filing face (this file asserts a READ, ⛔ a spawn); the
      // fixture holds no AC, so nothing may be dispatched anyway.
      gapWorkerCmd: 'true',
      resourceGateArgv: ['true'],
      spawnCap: 0,
    }),
    controlStateRel: GOAL_CONTROL_STATE_REL,
  });
  assert.equal(code, 0, 'resident loop 一轮应正常退出');
  const lines = fs.readFileSync(roundLog, 'utf8').split('\n').filter((l) => l.trim() !== '');
  assert.equal(lines.length, 1, `一轮 ⇒ 载体上恰好一条轮记录（得到 ${lines.length}）`);
  const rec = JSON.parse(lines[0]);
  const ring = (rec.facts ?? []).find((f) => f?.name === 'goal-ring');
  assert.ok(ring, `轮记录带 goal-ring fact（实际：${(rec.facts ?? []).map((f) => f?.name).join(',')}）`);
  return ring;
}

test('(g) 接线：真实一轮 ⇒ 轮载体上的 goalOutcomeDisposition 是 escalate-needs-human', async () => {
  const root = goalWorkspace(
    'round',
    carrierDoc({ budget: { consecutiveRounds: 9, maxConsecutiveRounds: 8, source: 'carried-forward', detail: null } }),
  );
  const ring = await runOneRound(root);
  const d = ring.value?.goalOutcomeDisposition;
  assert.ok(d, '轮载体上的 goal-ring.value 必须带 goalOutcomeDisposition');
  assert.equal(d.action, 'escalate-needs-human', '过期持有 ⇒ 轮载体记录的是升级（⛔ carry-on）');
  assert.equal(d.escalation?.target, 'human', '轮载体上的升级对象是人');
  assert.equal(d.continueBudget?.state, 'exhausted', '轮载体上同时可读到预算态');
  assert.match(String(ring.reason), /goalOutcome=escalate-needs-human\(GOAL-918\/continue\)/, '轮摘要也带出这条动作');
});

// ── (h) 改前形状：生产者不抄预算 ≡ 本任务要消灭的那一版 ──────────────────────────────────────────

test('(h) 改前形状：recorded 但不带 continueBudget 的处置记录 ⇒ carry-on（正臂因此可取假）', () => {
  const root = carrierWorkspace('prefix-shape', carrierDoc({ budget: { consecutiveRounds: 9, maxConsecutiveRounds: 8, source: 'carried-forward', detail: null } }));
  const { fact } = dispose(root);
  // ⛔ 这不是「另一种合法输入」，而是**改前的字节**：把生产者抄进预算的那一步去掉，记录就是它。
  const preFix = { ...fact, value: { ...fact.value } };
  delete preFix.value.continueBudget;
  const reading = consumeGoalOutcomeDisposition(preFix, 'active');
  assert.equal(reading.action, 'carry-on', '没有预算可读 ⇒ 消费者只能读到 carry-on —— 这正是改前的行为');
  assert.equal(reading.escalation, null, '改前的升级对象恒 null');
  // 与正臂的唯一差别就是那一个字段 ⇒ 正臂测的是「预算被带过去了」，不是判据恒真。
  assert.equal(consumeGoalOutcomeDisposition(fact, 'active').action, 'escalate-needs-human', '同一份载体、补上预算 ⇒ 升级');
});
