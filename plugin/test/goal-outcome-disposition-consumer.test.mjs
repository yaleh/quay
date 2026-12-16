// @test-group engine
//
// gap-meta-goaloutcomedispositionconsumer — a goal-level NEGATIVE conclusion needs an ADDRESSEE,
// not only a re-measure clock.
//
// THE DEFECT THIS FILE PINS (measured 2026-12-16T13:52:45Z, `divergences[0].repeatCount = 12`).
// `throughput-ab-refresh-routine.ts` copies the carrier's `goalOutcome` into a
// `goal-outcome-disposition` Fact on every enabled round, and that Fact had ZERO readers in
// production code (`grep -rn GOAL_OUTCOME_DISPOSITION_FACT` hits only the producer and its own
// tests). The only mechanism that ever looked at the block was ⑤d of the refresh routine, which
// reads `goalOutcome.notMet` as the question "is a re-measure due?" — so a carrier that had
// concluded `not-achieved` bought exactly one thing: another measurement. AC-968/974/975 stayed
// `active`+failing for 12 rounds and AC-973 stayed `achieved`+failing for 12 rounds while every
// round's reply to a negative goal-level verdict was "measure again".
//
// THE CONTRACT, exercised on FIVE arms (the task's AC + the DoD's "the criterion can be false"):
//   (a) POSITIVE — one round of the REAL goal driver over a fixture carrier whose goal-level
//       verdict is `not-achieved` leaves, on the goal round carrier (`<root>/.quay/goal-round.jsonl`,
//       written by the real resident loop, ⛔ not a hand-built record), a goal-level DISPOSITION
//       that names the goal + the verdict and carries a `needs-human` escalation. Before this
//       change the field does not exist at all ⇒ this arm is the one that goes red on the
//       pre-change tree.
//   (b) NOT-A-COPY — the same fixture's producer record (`buildGoalOutcomeDispositionFact`, the
//       producer's OWN builder) is compared against the round's disposition: the producer's has
//       `disposition:"recorded"` and NO escalation/action key, the round's has an `action` from the
//       CONSUMER's vocabulary plus an `escalation` object. A verbatim copy of the producer's record
//       would carry `disposition:"recorded"` and no addressee, and reds here.
//   (c) NEGATIVE CONTROL (the escalation is not unconditional) — `verdict:"continue"` ⇒
//       `action:"carry-on"`, `escalation:null`. An implementation that escalates whenever it sees a
//       goalOutcome block reds here.
//   (d) THREE-VALUED (hard rule 3b) — no carrier at all ⇒ `action:"not-evaluated"` with the named
//       cause `no-carrier`, ⛔ NOT `carry-on`; and a `not-achieved` verdict about a goal the store
//       no longer has `active` ⇒ `action:"goal-not-active"` with no escalation (that goal was
//       already disposed of by a human; escalating it again would be a false statement).
//   (e) THE JUDGE ON ITS OWN — a `recorded` producer record whose `verdict` falls outside the
//       producer's closed vocabulary ⇒ `unknown-verdict`, ⛔ guessed into any known state. This arm
//       drives the decision function directly, so it stays falsifiable without a round.
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/goal-outcome-disposition-consumer.test.mjs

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
import {
  GOAL_OUTCOME_DISPOSITION_ACTIONS,
  consumeGoalOutcomeDisposition,
} from '../scripts/goal-driver.ts';
import {
  CARRIER_REL,
  CARRIER_SCHEMA,
  GOAL_OUTCOME_DISPOSITION_FACT,
  buildGoalOutcomeDispositionFact,
  readThroughputAbCarrier,
} from '../scripts/throughput-ab-refresh-routine.ts';

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmpdir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `goal-outcome-consumer-${tag}-`));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

const WINDOW_END = '2026-12-16T12:00:00.000Z';
const NOT_MET = ['AC-968', 'AC-975'];
const BREACHED = ['firstLandingRate'];
const CONTRADICTED = ['AC-973'];

/** A carrier-shaped document: the producer's own schema token, a parseable `candidate.windowEnd`
 *  (its reader refuses a document without one) and the goal-level block under test. ⛔ The block's
 *  fields are copied VERBATIM into the record by the producer, so the fixture's lists are the ones
 *  the round record has to carry back. */
function writeCarrier(root, { verdict, goal = 'GOAL-918' }) {
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  const doc = {
    schema: CARRIER_SCHEMA,
    evaluated: true,
    goalOutcome: {
      evaluated: true,
      goal,
      verdict,
      notMet: NOT_MET,
      guardrailViolations: BREACHED,
      contradictedAchieved: CONTRADICTED,
      reason: 'fixture: the goal-level exit condition was judged against this window',
    },
    candidate: { windowEnd: WINDOW_END },
  };
  fs.writeFileSync(path.join(root, CARRIER_REL), `${JSON.stringify(doc)}\n`, 'utf8');
}

/** A workspace the REAL goal driver can run a round on: `goals/` + `tasks/` (the reads its pass 1
 *  does), plus the goal record the verdict is about. ⛔ No `.quay/goal-round.jsonl` is pre-seeded —
 *  the round record this file asserts on is written by the resident loop itself. */
function goalWorkspace(tag, { goalStatus = 'active', withCarrier } = {}) {
  const root = tmpdir(tag);
  fs.mkdirSync(path.join(root, 'goals'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
  writeGoalFile(root, { id: 'GOAL-918', status: goalStatus, kind: 'goal' });
  if (withCarrier !== undefined) writeCarrier(root, withCarrier);
  return root;
}

/** One round of the real driver (real routine table, real round-record envelope), then the record
 *  that round LANDED on the carrier. ⛔ Handing back an in-memory Fact would prove the code ran; the
 *  AC is about the carrier. */
async function runOneRound(root) {
  const roundLog = path.join(root, GOAL_ROUND_REL);
  const code = await runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: true,
    maxRounds: null,
    roundLogFile: roundLog,
    runId: 'goal-outcome-consumer',
    json: false,
    routines: goalDriverRoutines(root, {
      scriptRoot: repoRoot,
      // A real but zero-cost child for the filing面 (this file asserts a READ, ⛔ not a spawn), and
      // no gap spawn: the fixture has no ACs, so nothing may be dispatched anyway.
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
  return { rec, ring };
}

// ── (a) 正臂 + (b) 非复制 ────────────────────────────────────────────────────────────────────────

test('正臂：not-achieved 载体经一轮真 driver ⇒ 轮载体上有一条点名 goal+verdict 且带 needs-human 升级的处置', async () => {
  const root = goalWorkspace('escalate', { withCarrier: { verdict: 'not-achieved' } });
  const { ring } = await runOneRound(root);

  const d = ring.value?.goalOutcomeDisposition;
  assert.ok(d, '轮载体上的 goal-ring.value 必须带 goalOutcomeDisposition（改前该字段不存在——本断言即红）');
  assert.equal(d.action, 'escalate-needs-human', '负结论 ⇒ 消费者的动作是升级到人，⛔ 不是再测一次');
  assert.equal(d.evaluated, true, '已记录的目标级结论 ⇒ evaluated:true');
  assert.equal(d.cause, null, '没有拒因时不写拒因（⛔ 空串占位）');
  assert.equal(d.goal, 'GOAL-918', '处置**点名**那个 goal');
  assert.equal(d.verdict, 'not-achieved', '处置**点名**那个 verdict（原样来自载体，⛔ 不重算）');

  // 升级对象：必须是人，且理由里两样都在（谁要做什么 + 为什么再测无用）。
  assert.ok(d.escalation, 'needs-human 升级必须是一个结构化对象，⛔ 不是一句话里出现 needs-human');
  assert.equal(d.escalation.target, 'human', '升级对象 = 人');
  assert.equal(d.escalation.kind, 'needs-human', '升级动作 = needs-human');
  assert.match(d.escalation.reason, /not-achieved/, '升级理由点名 verdict');
  assert.match(d.escalation.reason, /GOAL-918/, '升级理由点名 goal');
  assert.match(d.escalation.reason, /human/, '升级理由点名下一个动作归人');
  assert.equal(d.escalation.carrierWindowEnd, WINDOW_END, '升级可定位到被处置的那一窗结论');

  // 旁证原样带出（硬规则 3b：null = 载体没发布该列表，[] = 发布了一个测量过的空表）。
  assert.deepEqual(d.notMet, NOT_MET, 'notMet 原样带出');
  assert.deepEqual(d.guardrailViolations, BREACHED, 'guardrailViolations 原样带出');
  assert.deepEqual(d.contradictedAchieved, CONTRADICTED, 'contradictedAchieved 原样带出');
  assert.equal(d.goalStatus, 'active', '目标在本轮 store 里仍 active —— 这正是升级成立的那条判定依据');

  // 一行摘要里也读得出来（升级发生了却在摘要里读不出，正是本任务要消灭的形态）。
  assert.match(String(ring.reason), /goalOutcome=escalate-needs-human\(GOAL-918\/not-achieved\)/, '轮摘要必须带出这条处置');
});

test('非复制：生产者的记录与轮载体上的处置是两个词表、两种形状（⛔ 不是把同一份字节抄两遍）', async () => {
  const root = goalWorkspace('not-a-copy', { withCarrier: { verdict: 'not-achieved' } });
  const { ring } = await runOneRound(root);
  const d = ring.value.goalOutcomeDisposition;

  // 生产者自己的那条 fact（同一个 fixture、同一个读取器、同一个建器）——消费者**先**造它再处置它。
  const producerFact = buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root));
  assert.equal(producerFact.name, GOAL_OUTCOME_DISPOSITION_FACT, '生产者 fact 的名字（从生产者处 import，⛔ 不抄字面量）');
  assert.equal(producerFact.value.disposition, 'recorded', '生产者只**记录**结论');
  assert.equal(producerFact.value.verdict, 'not-achieved', '两条记录的 verdict 同源');

  // ① 生产者记录里没有「谁能动它」——那正是消费者要加的那一维。
  assert.equal(Object.prototype.hasOwnProperty.call(producerFact.value, 'escalation'), false, '生产者的记录结构上不携带升级（它按契约不裁决）');
  assert.equal(Object.prototype.hasOwnProperty.call(producerFact.value, 'action'), false, '生产者的记录结构上没有消费者的动作词表');
  // ② 消费者记录带着升级，且它的动作词表**不含**生产者的 `disposition` 取值。
  assert.ok(GOAL_OUTCOME_DISPOSITION_ACTIONS.includes(d.action), '轮载体的动作取自消费者自己的词表');
  assert.equal(GOAL_OUTCOME_DISPOSITION_ACTIONS.includes(producerFact.value.disposition), false, '两份记录词表不相交：一份 `recorded`，一份 `escalate-needs-human`');
  assert.ok(d.escalation, '消费者记录携带 addressee（升级对象）');

  // ③ 消费者读的是**store 的本轮状态**——这是载体本身结构上不可能携带的一维。
  assert.equal(d.goalStatus, 'active', 'goalStatus 来自本轮 goal list，⛔ 不在载体里');
});

// ── (c) 负控制：升级不是无条件的 ───────────────────────────────────────────────────────────────

test('负控制：verdict=continue ⇒ carry-on 且无升级（改坏=见结论就升级会红）', async () => {
  const root = goalWorkspace('carry-on', { withCarrier: { verdict: 'continue' } });
  const { ring } = await runOneRound(root);
  const d = ring.value.goalOutcomeDisposition;
  assert.equal(d.action, 'carry-on', 'continue ⇒ 继续测量/推进，⛔ 不是升级');
  assert.equal(d.escalation, null, '不需要升级时 escalation 必须是 null（⛔ 空对象与「没有升级」不同形）');
  assert.equal(d.verdict, 'continue', 'verdict 原样带出');
  assert.match(String(ring.reason), /goalOutcome=carry-on\(GOAL-918\/continue\)/, '摘要同样带出这条动作');
});

// ── (d) 三态：读不到 ≠ 无需动作；已不再 active 的目标不升级 ──────────────────────────────────────

test('三态：载体缺失 ⇒ not-evaluated:no-carrier（⛔ 与 carry-on「查过且无需动作」同形）', async () => {
  const root = goalWorkspace('no-carrier');
  const { ring } = await runOneRound(root);
  const d = ring.value.goalOutcomeDisposition;
  assert.equal(d.action, 'not-evaluated', '没有载体 ⇒ 没处置过，⛔ 读成「无需动作」正是 3b 禁止的同形');
  assert.equal(d.evaluated, false, '没读到结论 ⇒ evaluated:false');
  assert.equal(d.cause, 'no-carrier', '具名拒因（硬规则 3：⛔ 折成布尔）');
  assert.equal(d.escalation, null, '没读成时不得凭空升级');
  assert.match(String(ring.reason), /goalOutcome=not-evaluated:no-carrier/, '拒因同样要在一行摘要里可读');
});

test('三态：负结论但目标已不 active ⇒ goal-not-active，无升级（人已经处置过它了）', async () => {
  const root = goalWorkspace('inactive-goal', { goalStatus: 'achieved', withCarrier: { verdict: 'not-achieved' } });
  const { ring } = await runOneRound(root);
  const d = ring.value.goalOutcomeDisposition;
  assert.equal(d.action, 'goal-not-active', '目标已 achieved ⇒ 一条负结论不是在向人要裁定');
  assert.equal(d.escalation, null, '已关闭的目标不升级');
  assert.equal(d.goalStatus, 'achieved', '判定的依据（本轮 store 里的 status）可核');
});

// ── (e) 判器单独取假：闭集外的 verdict 不得被猜成任一已知态 ────────────────────────────────────

test('判器：recorded 但 verdict 落在生产者闭集之外 ⇒ unknown-verdict，无升级', () => {
  const root = goalWorkspace('unknown-verdict', { withCarrier: { verdict: 'not-achieved' } });
  // 一条「已记录、但 verdict 不在闭集」的生产者记录。生产者按自己的类型定义不会写出它——正因如此，
  // 这条驱动的是消费者的**判据本身**：读不懂时它必须给出自己的拒因，⛔ 落回任一已知动作。
  const forged = {
    name: GOAL_OUTCOME_DISPOSITION_FACT,
    value: {
      mode: 'goal-outcome-disposition',
      disposition: 'recorded',
      goal: 'GOAL-918',
      verdict: 'partially-achieved',
      reason: null,
      notMet: null,
      guardrailViolations: null,
      contradictedAchieved: null,
      carrierWindowEnd: WINDOW_END,
      carrierPath: path.join(root, CARRIER_REL),
    },
    state: 'verified',
    reason: 'fixture: an out-of-vocabulary verdict',
  };
  const d = consumeGoalOutcomeDisposition(forged, 'active');
  assert.equal(d.action, 'not-evaluated', '闭集外的 verdict ⇒ 拒绝处置');
  assert.equal(d.cause, 'unknown-verdict', '消费者自己的拒因，⛔ 借用生产者的任一拒态');
  assert.equal(d.escalation, null, '猜不出来的 verdict 不升级');
});
