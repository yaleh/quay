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
// THE CONTRACT, exercised on SEVEN arms (the task's AC + the DoD's "the criterion can be false"):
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
// ── AND THE WINDOW THAT DEFEATED (a)–(e): the record must exist WHILE the host round is still in
// flight (tasks/gap-goal-outcome-disposition-lags-carrier-promotion, filed on the 2026-12-16T23:10Z
// production reading). Every arm above asserts on a round record — i.e. on the log AFTER the round
// ended. But the disposition Fact is produced by the refresh routine mid-round, and the round record
// used to be written only after the WHOLE round finished (≈14–15 minutes in production): in that
// window the carrier already carried the new verdict while AC-988 read the PREVIOUS window's
// disposition ⇒ AC-988 was false exactly where it mattered, and a round that was aborted left the
// new window's disposition missing forever. So:
//   (f) IN-FLIGHT POSITIVE — one round of the REAL loop whose table is [the REAL refresh routine,
//       a probe]. The probe runs AFTER the refresh and, at that instant, (i) reads the round log and
//       (ii) runs AC-988's criterion VERBATIM (decoded from the tracked `goals/AC-988-*.md`, ⛔ not
//       re-typed here). The round record for this round does not exist yet — and the criterion must
//       still exit 0, because the disposition record was appended the moment it was produced.
//   (g) IN-FLIGHT NEGATIVE CONTROL — the same fixture and the same probe with the immediate flush
//       turned off (`immediateCarrierFacts: []`, ≡ deleting that code): the criterion must exit 1 at
//       the same instant and exit 0 once the round has ended. That is what makes (f) a measurement
//       of the flush rather than of a criterion that is always true.
//
// ── AND THE WINDOW THAT DEFEATED (a)-(g) + THE ODD ONE OUT: the record is emitted by the REFRESH
// ROUTINE'S return value, so it exists only on rounds where that routine is INVOKED — and its cadence
// is 120m. The carrier, meanwhile, is also written by two paths that never enter the routine
// (tasks/gap-goal-outcome-disposition-tied-to-routine-cadence, production reading 2026-12-29T02:26:49Z:
// 32 quality rounds after the carrier's window end carried ZERO dispositions, next routine invocation
// ≈2h away). So:
//   (h) POSITIVE, shape ① — the refresh routine is IN THE TABLE but NOT DUE, and between two rounds
//       of ONE driver process a carrier produced elsewhere is COPIED onto the canonical path. The
//       next round must already carry a disposition naming that new goal+verdict, at/after its
//       window end, and AC-988's criterion must exit 0.
//   (h′) NEGATIVE CONTROL — the same fixture and the same two rounds with the per-round
//       reconciliation turned OFF (≡ "only the routine emits"): the criterion must exit 1.
//   (i) POSITIVE, shape ② — a carrier written by RUNNING THE REAL PRODUCER
//       (`throughput-ab.ts --root <root> --out <root>/.quay/throughput-ab.json`) on a fixture git
//       repo, again with the routine present but never invoked. Same assertions: the disposition
//       exists in the very next round and AC-988's criterion exits 0.
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/goal-outcome-disposition-consumer.test.mjs

import { test, after } from 'node:test';
import { execFileSync, spawnSync } from 'node:child_process';
import { parse as parseYaml } from 'yaml';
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
  CARRIER_DISPOSITION_RECONCILE_PRODUCER,
  CARRIER_REL,
  CARRIER_SCHEMA,
  GOAL_OUTCOME_DISPOSITION_FACT,
  ROUTINE_NAME,
  buildGoalOutcomeDispositionFact,
  buildThroughputAbRefreshRoutine,
  readThroughputAbCarrier,
} from '../scripts/throughput-ab-refresh-routine.ts';
import { BASELINE_WINDOW, BASELINE_ARTIFACT_REL, quantizeArtifactRate } from '../scripts/throughput-ab.ts';
import { ROUTINE_LAST_RUN_REL } from '../scripts/probe-routine.ts';
import { QUALITY_CONTROL_STATE_REL } from '../scripts/quality-gate-driver.ts';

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

// ── (f)(g) 在飞窗口：处置记录必须在【宿主轮还没写轮记录】时就可见 ────────────────────────────────
//
// 靶子（tasks/gap-goal-outcome-disposition-lags-carrier-promotion，生产实测 2026-12-16T23:10Z）：
// 载体于 23:05:16Z 被 promote，而 `.quay/quality-round.jsonl` 的末条记录仍是 23:03:56Z（描述的是
// 22:49:27Z 那一窗）。在 [promote, 轮末落盘] 之间（≈14–15 分钟）消费者读到的是**旧窗口**的处置 ⇒
// AC-988 判据 exit 1；本轮若被中止，新窗口的处置记录永远缺失。
//
// 这两条臂把「在飞」做成**结构事实**而不是时序巧合：探针例程排在刷新例程之后，它跑的那一刻，
// 本轮轮记录**尚未**被写（断言 `rounds.length === 0`），而 AC-988 判据已经可以读到处置记录。

/** AC-988 的判据**原文**，从 tracked 的 `goals/AC-988-*.md` 解码（`yaml` 解双引号续行/转义）。
 *  ⛔ 不在本文件抄一份判据：抄一份就与正本漂移，而这两条臂的全部意义是「跑那条真判据」。 */
function ac988Criterion() {
  const dir = path.join(repoRoot, 'goals');
  const file = fs.readdirSync(dir).find((n) => n.startsWith('AC-988-'));
  assert.ok(file, `tracked AC-988 goal file must exist under ${dir}`);
  const text = fs.readFileSync(path.join(dir, file), 'utf8');
  const fm = text.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(fm, 'AC-988 goal file must carry YAML frontmatter');
  const criterion = parseYaml(fm[1]).criterion;
  assert.equal(typeof criterion, 'string', 'AC-988 must carry a runnable criterion string');
  assert.ok(criterion.includes('goal-outcome-disposition'), 'the decoded criterion is the one this task is about');
  return criterion;
}

/** Run a shell command (the criterion) against a fixture root. */
function runCriterion(root, criterion) {
  const r = spawnSync('/bin/sh', ['-c', criterion], { cwd: root, encoding: 'utf8' });
  return { status: r.status, stderr: String(r.stderr ?? ''), stdout: String(r.stdout ?? '') };
}

const HOUR_MS = 3_600_000;
const isoAgo = (ms) => new Date(Date.now() - ms).toISOString();
const carrierFile = (root) => path.join(root, CARRIER_REL);
const roundLogFile = (root) => path.join(root, '.quay', 'quality-round.jsonl');

/** A root the REAL refresh routine can promote in: an incumbent carrier old enough to be due, plus a
 *  producer fixture that prints a FRESH measurement whose `goalOutcome.verdict` is `continue`. */
function refreshWorkspace(tag, { verdict = 'continue' } = {}) {
  const root = tmpdir(tag);
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  // Incumbent: 10h old ⇒ the age gate says "measure again". Its own goalOutcome is the PREVIOUS
  // window's — the fresh one below is what the disposition must describe (and what AC-988 reads).
  fs.writeFileSync(
    carrierFile(root),
    `${JSON.stringify({
      schema: CARRIER_SCHEMA,
      evaluated: true,
      goalOutcome: { evaluated: true, goal: 'GOAL-918', verdict: 'not-achieved', notMet: NOT_MET, guardrailViolations: BREACHED, contradictedAchieved: CONTRADICTED },
      candidate: { windowEnd: isoAgo(10 * HOUR_MS), landedTasks: 64, acceptedLandedTasksPerHour: 1.879 },
      baseline: { acceptedLandedTasksPerHour: 0.5 },
    }, null, 2)}\n`,
    'utf8',
  );
  // The fresh measurement: a LATER window end (60s ago — strictly later than the incumbent's, and
  // strictly earlier than the moment the disposition is appended, so AC-988's `ts >= windowEnd` rule
  // has real headroom rather than a same-millisecond coin flip).
  const fresh = {
    schema: CARRIER_SCHEMA,
    evaluated: true,
    goalOutcome: { evaluated: true, goal: 'GOAL-918', verdict, notMet: NOT_MET, guardrailViolations: BREACHED, contradictedAchieved: CONTRADICTED, reason: 'fixture: the fresh window concluded' },
    candidate: { windowEnd: isoAgo(60_000), landedTasks: 12, acceptedLandedTasksPerHour: 1.5 },
    baseline: { acceptedLandedTasksPerHour: 0.5 },
  };
  const script = path.join(root, 'fixture-producer.cjs');
  fs.writeFileSync(script, `process.stdout.write(${JSON.stringify(JSON.stringify(fresh))});\n`, 'utf8');
  return { root, producerArgv: [process.execPath, script] };
}

/** The probe routine: runs AFTER the refresh routine in the table and records what the carrier
 *  already holds at that instant, then runs AC-988's criterion against the fixture root. */
function inFlightProbe(root, criterion) {
  const observed = { immediate: [], rounds: [], criterionExit: null, criterionStderr: '' };
  const routine = {
    name: 'in-flight-probe',
    schedule: { kind: 'interval', minutes: 0 }, // due every round
    run: async () => {
      const log = roundLogFile(root);
      const lines = fs.existsSync(log)
        ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
        : [];
      observed.immediate = lines.filter((r) => r.kind === 'immediate-fact');
      // ⛔ "not an immediate record" is NOT the same test as "a round record": an OLD record could
      // lack `kind` for other reasons. Round records are the complement of the declared kind here
      // because the loop writes nothing else into this carrier.
      observed.rounds = lines.filter((r) => r.kind !== 'immediate-fact');
      const run = runCriterion(root, criterion);
      observed.criterionExit = run.status;
      observed.criterionStderr = run.stderr;
      return [{
        name: 'in-flight-probe',
        value: { immediateRecords: observed.immediate.length, roundRecords: observed.rounds.length, criterionExit: run.status },
        state: 'verified',
      }];
    },
  };
  return { routine, observed };
}

/** One round of the REAL resident loop over [the REAL refresh routine, the probe]. */
async function runInFlightRound(root, producerArgv, { immediateCarrierFacts } = {}) {
  const criterion = ac988Criterion();
  const probe = inFlightProbe(root, criterion);
  const refresh = buildThroughputAbRefreshRoutine(
    root,
    { present: false, config: { enabled: true, intervalMinutes: 120, maxAgeHours: 6 }, error: null },
    { producerArgv, timeoutMs: 60_000 },
  );
  const code = await runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: true,
    maxRounds: null,
    roundLogFile: roundLogFile(root),
    runId: 'in-flight-window',
    json: false,
    routines: [refresh, probe.routine],
    controlStateRel: QUALITY_CONTROL_STATE_REL,
    routineWatchdogMs: 60_000,
    ...(immediateCarrierFacts === undefined ? {} : { immediateCarrierFacts }),
  });
  assert.equal(code, 0, '常驻循环一轮应正常退出');
  return { probe: probe.observed, criterion };
}

test('(f) 在飞窗口：宿主轮尚未写轮记录时处置记录已在载体上 ⇒ AC-988 判据此刻 exit 0', async () => {
  const { root, producerArgv } = refreshWorkspace('inflight-positive');
  const { probe, criterion } = await runInFlightRound(root, producerArgv);

  // The structural fact this arm turns on: the host round has NOT written its record yet.
  assert.equal(probe.rounds.length, 0, '探针跑在宿主轮内 ⇒ 此刻轮记录还不存在（这正是要覆盖的窗口）');

  // ...and the disposition is already readable, as its OWN record shape (⛔ a second round record).
  assert.equal(probe.immediate.length, 1, '刷新例程一交出处置 ⇒ 立刻落一行（⛔ 不等整轮结束）');
  const rec = probe.immediate[0];
  assert.equal(rec.kind, 'immediate-fact', '记录自带 kind（与轮记录不同形）');
  assert.equal(rec.routine, ROUTINE_NAME, '记录点名产出它的例程');
  // The record carries ONLY the NAMED Facts, in the order the routine returned them. ⛔ A count (the
  // old `length === 1`) would read "a second named Fact" as "the whole round was flushed": since
  // tasks/gap-ac978-throughput-round-fact-round-end-only-visibility the refresh routine's OTHER Fact
  // (`throughput-ab-refresh`, the one AC-978 reads) is named too and rides this same record. Pinning
  // the NAMES keeps the property this arm is about falsifiable — an UNNAMED Fact still reds here.
  assert.deepEqual(
    rec.facts.map((f) => f.name),
    [ROUTINE_NAME, GOAL_OUTCOME_DISPOSITION_FACT],
    '只落点名的 Fact（⛔ 把整轮 Facts 提前落一遍）',
  );
  const fact = rec.facts.find((f) => f.name === GOAL_OUTCOME_DISPOSITION_FACT);
  assert.ok(fact, '处置那条 Fact 在记录里');
  assert.equal(fact.name, GOAL_OUTCOME_DISPOSITION_FACT);
  assert.equal(fact.value.disposition, 'recorded', '处置来自载体的已评估结论');
  assert.equal(fact.value.goal, 'GOAL-918', 'goal 逐字取自载体');
  assert.equal(fact.value.verdict, 'continue', 'verdict 逐字取自新 promote 的载体（⛔ 旧窗口的 not-achieved）');
  assert.ok(Number.isFinite(Date.parse(rec.ts)), '记录自带可解析的 ts（判据按它比较 windowEnd）');
  // 硬规则 3b：即时记录不得与轮记录同形。
  for (const key of ['halted', 'stopped_mid_round', 'skipped_routines', 'watchdogs', 'forceDueRoutines']) {
    assert.equal(Object.prototype.hasOwnProperty.call(rec, key), false, `即时记录不携带轮记录的 ${key}`);
  }

  assert.equal(probe.criterionExit, 0, `在飞窗口内 AC-988 判据必须 exit 0（实际 ${probe.criterionExit}：${probe.criterionStderr}）`);

  // 轮末那条完整轮记录仍然照写，且它同样带这条处置（两条路径并存，⛔ 不是替换关系）。
  const after = fs.readFileSync(roundLogFile(root), 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));
  assert.equal(after.filter((r) => r.kind !== 'immediate-fact').length, 1, '轮末仍写恰好一条轮记录');
  assert.equal(runCriterion(root, criterion).status, 0, '轮末再跑同一判据仍 exit 0（正臂不靠轮末那条才成立）');
});

test('(g) 负控制：关掉即时落盘（≡ 删掉这段实现）⇒ 同一 fixture 在飞窗口内判据 exit 1，轮末才 exit 0', async () => {
  const { root, producerArgv } = refreshWorkspace('inflight-negative');
  const { probe, criterion } = await runInFlightRound(root, producerArgv, { immediateCarrierFacts: [] });

  assert.equal(probe.rounds.length, 0, '轮同样还没写记录（与正臂同一个窗口）');
  assert.equal(probe.immediate.length, 0, '即时落盘关掉 ⇒ 载体上没有任何处置记录');
  assert.equal(
    probe.criterionExit, 1,
    `在飞窗口内判据必须为假 —— 否则正臂测的不是「即时落盘」（实际 ${probe.criterionExit}：${probe.criterionStderr}）`,
  );
  assert.match(probe.criterionStderr, /no goal-outcome-disposition record carries verdict continue/, '判据给出的拒因就是本任务要消灭的那个形态');

  // 轮末的记录确实带这条处置 ⇒ 判据本身可满足，正臂的 exit 0 来自「即时落盘」而不是判据恒真。
  assert.equal(runCriterion(root, criterion).status, 0, '轮末再跑同一判据 ⇒ exit 0（读数只是晚到）');
});

// ── (h)(h′)(i) 例程未被调用的轮：载体经别的路径落地 ⇒ 同一进程的下一轮就已处置 ────────────────────
//
// 靶子（tasks/gap-goal-outcome-disposition-tied-to-routine-cadence；生产读数 2026-12-29T02:26:49Z，
// 主检出）：处置记录过去只由刷新例程的 `run()` 返回值发出 ⇒ 只在**例程被调用的轮**存在，而例程
// 120 分钟才被调用一次。载体的写入却有两条**不经过例程**的路：
//   ① 把别处产出的载体拷到 canonical 路径；
//   ② 直接跑 `throughput-ab.ts --root <root> --out <root>/.quay/throughput-ab.json`。
// 实测：载体窗口终点之后的 32 个 quality 轮处置记录 0 条，而下一次例程调用 ≈2 小时后 ⇒ AC-988 判据
// exit 1 最长 2 小时。⇒ 处置能力必须挂在「载体比末条 disposition 新」这个事实上，⛔ 不挂在例程节拍上。
//
// 这两条臂把「例程未被调用」做成**结构事实**：刷新例程留在例程表里，但 durable 窗口刚写过 ⇒ 间隔
// 未到 ⇒ 它整轮不会跑（下面的断言还会证明零 spawn）。于是新窗口的处置记录只可能来自逐轮对账。

const OLD_WINDOW = isoAgo(10 * 60_000);
const NEW_WINDOW = isoAgo(30_000);

/** A carrier as the producer writes it, with an explicit window so the "new window" is a real reading
 *  (⛔ not the fixed `WINDOW_END` of the arms above, which is the SAME window on every arm).
 *
 *  `notMet` is EMPTY on purpose: these fixtures' goal set is empty, and a non-empty `notMet` would be
 *  a goal-AC-set MISMATCH — which is the routine's ⑤d force-due trigger, i.e. it would make the
 *  refresh routine run in round 1 and emit the disposition itself, destroying the very property
 *  these arms measure ("the routine is NOT invoked"). */
function carrierDocFor(windowEnd, verdict) {
  return {
    schema: CARRIER_SCHEMA,
    evaluated: true,
    goalOutcome: {
      evaluated: true,
      goal: 'GOAL-918',
      verdict,
      notMet: [],
      guardrailViolations: [],
      contradictedAchieved: [],
      reason: 'fixture: a window produced outside the refresh routine',
    },
    candidate: { windowEnd, landedTasks: 64, acceptedLandedTasksPerHour: 1.879 },
    baseline: { acceptedLandedTasksPerHour: 0.5 },
  };
}

function writeCarrierFor(root, doc) {
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  fs.writeFileSync(carrierFile(root), `${JSON.stringify(doc, null, 2)}\n`, 'utf8');
}

/** A historical disposition row describing `windowEnd` — so "the NEW window has no disposition" is a
 *  readable fact rather than "the log is empty" (硬规则 3b: the two must not share a shape). */
function seedAlreadyDisposed(root, windowEnd) {
  const log = roundLogFile(root);
  fs.mkdirSync(path.dirname(log), { recursive: true });
  const rec = {
    round: 0,
    run_id: 'seed',
    pid: 0,
    ts: isoAgo(9 * 60_000),
    facts: [{
      name: GOAL_OUTCOME_DISPOSITION_FACT,
      value: { mode: 'goal-outcome-disposition', disposition: 'recorded', goal: 'GOAL-918', verdict: 'not-achieved', carrierWindowEnd: windowEnd },
      state: 'verified',
      reason: 'fixture: the incumbent window was disposed of by a previous routine invocation',
    }],
  };
  fs.writeFileSync(log, `${JSON.stringify(rec)}\n`, 'utf8');
}

/** The durable 120m window: an attempt 60s ago ⇒ the interval alone is NOT due, so the refresh
 *  routine stays in the table yet is never invoked by these rounds. */
function seedNotDue(root) {
  const p = path.join(root, ROUTINE_LAST_RUN_REL);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, JSON.stringify({ [ROUTINE_NAME]: Date.now() - 60_000 }), 'utf8');
}

/** A producer fixture that LOGS every spawn (so "the routine was never invoked" is measurable) and
 *  prints a carrier whose verdict is deliberately DIFFERENT (`achieved`): if the routine ever ran,
 *  the arm would read its window instead of the externally written one. */
function trappingProducer(root) {
  const logFile = path.join(root, 'producer-spawns.log');
  const script = path.join(root, 'producer-fixture.cjs');
  fs.writeFileSync(
    script,
    [
      `const fs = require("node:fs");`,
      `fs.appendFileSync(${JSON.stringify(logFile)}, "spawn\\n");`,
      `process.stdout.write(JSON.stringify(${JSON.stringify({
        schema: CARRIER_SCHEMA,
        evaluated: true,
        goalOutcome: { evaluated: true, goal: 'GOAL-918', verdict: 'achieved', notMet: [], guardrailViolations: [], contradictedAchieved: [] },
        candidate: { windowEnd: new Date(Date.now() + 60_000).toISOString() },
      })}));`,
      ``,
    ].join('\n'),
    'utf8',
  );
  return { argv: [process.execPath, script], spawns: () => (fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8').split('\n').filter((l) => l.trim()).length : 0) };
}

const readRecords = (root) => {
  const log = roundLogFile(root);
  return fs.existsSync(log)
    ? fs.readFileSync(log, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l))
    : [];
};

/** Two rounds of ONE resident loop. The refresh routine is in the table but never due; the FIRST
 *  routine of the table replaces the carrier on its SECOND invocation — i.e. BETWEEN the two rounds,
 *  by a path that is not the routine (shape ① copies, shape ② runs the producer). */
async function runRoundsAcrossCarrierReplacement(root, replaceCarrier, { reconcile = true } = {}) {
  const producer = trappingProducer(root);
  const refresh = buildThroughputAbRefreshRoutine(
    root,
    { present: true, config: { enabled: true, intervalMinutes: 120, maxAgeHours: 6 }, error: null },
    { producerArgv: producer.argv, timeoutMs: 60_000 },
  );
  let calls = 0;
  const replacer = {
    name: 'carrier-replacer',
    schedule: { kind: 'interval', minutes: 0 },
    run: async () => {
      calls += 1;
      const replaced = calls === 2;
      if (replaced) await replaceCarrier();
      return [{
        name: 'carrier-replacer',
        value: { invocation: calls, replaced },
        state: 'verified',
      }];
    },
  };
  const code = await runResidentQualityGateLoop({
    root,
    intervalMs: 1,
    once: false,
    maxRounds: 2,
    roundLogFile: roundLogFile(root),
    runId: 'reconcile-rounds',
    json: false,
    routines: [replacer, refresh],
    controlStateRel: QUALITY_CONTROL_STATE_REL,
    routineWatchdogMs: 60_000,
    ...(reconcile === undefined ? {} : { reconcileCarrierDisposition: reconcile }),
  });
  assert.equal(code, 0, '常驻循环两轮应正常退出');
  return producer;
}

/** The shared assertions of the two positive arms: the disposition exists in the SECOND round, names
 *  the new carrier's goal+verdict, is placed at/after its window end, and satisfies AC-988. */
function judgeReconciledRound(root, produced, { producer, criterion }) {
  const records = readRecords(root);
  const rounds = records.filter((r) => r.kind !== 'immediate-fact');
  const driverRounds = rounds.filter((r) => r.run_id === 'reconcile-rounds');
  assert.equal(driverRounds.length, 2, `两轮真 driver 轮记录（得到 ${driverRounds.length}）`);
  const [r1, r2] = driverRounds;

  // 第 1 轮：载体与末条处置同窗 ⇒ 对账**跑了**、没有要处置的（在场且具名，⛔ 不是静默跳过）。
  assert.deepEqual(
    { evaluated: r1.carrierDispositionReconcile?.evaluated, emitted: r1.carrierDispositionReconcile?.emitted, reason: r1.carrierDispositionReconcile?.reason },
    { evaluated: true, emitted: false, reason: 'already-disposed' },
    '第 1 轮：载体不比末条 disposition 新 ⇒ 对账读过、不处置',
  );
  // 第 2 轮：载体在轮之间被换掉 ⇒ 同一进程的**这一轮**里就已经处置。
  assert.deepEqual(
    { evaluated: r2.carrierDispositionReconcile?.evaluated, emitted: r2.carrierDispositionReconcile?.emitted, reason: r2.carrierDispositionReconcile?.reason },
    { evaluated: true, emitted: true, reason: 'carrier-newer' },
    '第 2 轮：载体比末条 disposition 新 ⇒ 现在就处置',
  );
  assert.equal(r2.carrierDispositionReconcile.carrierWindowEnd, produced.candidate.windowEnd, '读数点名它判读的那个窗口');
  assert.equal(r2.carrierDispositionReconcile.lastDispositionWindowEnd, OLD_WINDOW, '上一条处置描述的是旧窗口');

  // 处置记录本身：即时落盘一行（与例程同一条路、同一种形状），而不是等到轮末。
  const immediate = records.filter((r) => r.kind === 'immediate-fact' && r.routine === CARRIER_DISPOSITION_RECONCILE_PRODUCER);
  assert.equal(immediate.length, 1, `对账产出的处置恰好一条即时记录（得到 ${immediate.length}）`);
  const rec = immediate[0];
  const fact = (rec.facts ?? []).find((f) => f?.name === GOAL_OUTCOME_DISPOSITION_FACT);
  assert.ok(fact, '即时记录带处置那条 Fact');
  assert.equal(fact.value.disposition, 'recorded', '新载体带已评估结论 ⇒ recorded');
  assert.equal(fact.value.goal, produced.goalOutcome.goal, 'goal 逐字取自新载体');
  assert.equal(fact.value.verdict, produced.goalOutcome.verdict, 'verdict 逐字取自新载体');
  assert.equal(fact.value.carrierWindowEnd, produced.candidate.windowEnd, '记录点名它所描述的那个窗口');
  assert.ok(
    Date.parse(rec.ts) >= Date.parse(produced.candidate.windowEnd),
    `记录 ts (${rec.ts}) 必须 >= 新载体 windowEnd (${produced.candidate.windowEnd})`,
  );
  const deltaMs = Date.parse(rec.ts) - Date.parse(produced.candidate.windowEnd);
  assert.ok(deltaMs <= 60_000, `ts - windowEnd 必须 ≤ 一个轮周期（实测 ${deltaMs}ms）`);

  // 同一个 builder（⛔ 第二个处置词表）：对同一份载体、同一个 reader 造出来的是**同一条** Fact。
  assert.deepEqual(
    fact,
    buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root)),
    '对账复用例程的 readThroughputAbCarrier + buildGoalOutcomeDispositionFact（⛔ 第二份定义）',
  );

  // 轮记录同样带这条处置（两条载体路径并存，⛔ 不是替换关系）。
  assert.ok(
    (r2.facts ?? []).some((f) => f?.name === GOAL_OUTCOME_DISPOSITION_FACT && f.value?.verdict === produced.goalOutcome.verdict),
    '轮记录也带这条处置',
  );

  // 刷新例程整轮**没被调用**：轮记录里没有它的 Fact，生产者零 spawn（改坏=让例程替它发，会红）。
  assert.equal(
    driverRounds.some((r) => (r.facts ?? []).some((f) => f?.name === ROUTINE_NAME)),
    false,
    '刷新例程没有被调用（间隔未到）⇒ 处置只可能来自逐轮对账',
  );
  assert.equal(producer.spawns(), 0, '例程零 spawn（对账 ⛔ 不跑 producer）');

  // 判据本体：这条 fixture 上 AC-988 exit 0。
  const run = runCriterion(root, criterion);
  assert.equal(run.status, 0, `AC-988 判据必须 exit 0（实际 ${run.status}：${run.stderr}）`);
  return { records, r2 };
}

test('(h) 形状①：别处产出的载体被拷进 canonical 路径 ⇒ 例程未调用的下一轮就已处置（判据 exit 0）', async () => {
  const root = tmpdir('reconcile-copy');
  writeCarrierFor(root, carrierDocFor(OLD_WINDOW, 'not-achieved'));
  seedAlreadyDisposed(root, OLD_WINDOW);
  seedNotDue(root);

  // 「别处产出」：先落到 fixture 之外的目录，再**拷**进 canonical 路径（生产里的发布路径①）。
  const elsewhere = path.join(tmpdir('reconcile-elsewhere'), 'throughput-ab.json');
  const produced = carrierDocFor(NEW_WINDOW, 'continue');
  fs.writeFileSync(elsewhere, `${JSON.stringify(produced, null, 2)}\n`, 'utf8');

  const producer = await runRoundsAcrossCarrierReplacement(root, () => fs.copyFileSync(elsewhere, carrierFile(root)));
  // 前提断言（硬规则 2）：canonical 路径上的字节确实等于「别处那份」——否则下面测的不是拷贝路径。
  assert.deepEqual(JSON.parse(fs.readFileSync(carrierFile(root), 'utf8')), produced, 'canonical 载体就是拷进来的那一份');

  judgeReconciledRound(root, produced, { producer, criterion: ac988Criterion() });
});

test('(h′) 负控制：关掉逐轮对账（恢复「只有例程发射」）⇒ 同一 fixture 上判据 exit 1', async () => {
  const root = tmpdir('reconcile-off');
  writeCarrierFor(root, carrierDocFor(OLD_WINDOW, 'not-achieved'));
  seedAlreadyDisposed(root, OLD_WINDOW);
  seedNotDue(root);

  const elsewhere = path.join(tmpdir('reconcile-off-elsewhere'), 'throughput-ab.json');
  const produced = carrierDocFor(NEW_WINDOW, 'continue');
  fs.writeFileSync(elsewhere, `${JSON.stringify(produced, null, 2)}\n`, 'utf8');

  const producer = await runRoundsAcrossCarrierReplacement(
    root,
    () => fs.copyFileSync(elsewhere, carrierFile(root)),
    { reconcile: false },
  );

  const records = readRecords(root);
  const driverRounds = records.filter((r) => r.kind !== 'immediate-fact' && r.run_id === 'reconcile-rounds');
  assert.equal(driverRounds.length, 2, '两轮同样跑了（否则下面的「判据 exit 1」可能来自别的破坏）');
  // 机制关掉 ⇒ 轮记录**不带**该读数：⛔ 「没开这个机制」与「开了、没有要处置的」同形（硬规则 3b）。
  for (const rec of driverRounds) {
    assert.equal(
      Object.prototype.hasOwnProperty.call(rec, 'carrierDispositionReconcile'),
      false,
      '对账关掉 ⇒ 轮记录不带 carrierDispositionReconcile',
    );
  }
  const newWindowRows = records.filter((r) => (r.facts ?? []).some(
    (f) => f?.name === GOAL_OUTCOME_DISPOSITION_FACT && f.value?.carrierWindowEnd === produced.candidate.windowEnd,
  ));
  assert.equal(newWindowRows.length, 0, '只有例程发射 ⇒ 新窗口一条处置记录都没有');
  assert.equal(producer.spawns(), 0, '例程仍然没被调用（负控制不是因为例程跑了）');

  const run = runCriterion(root, ac988Criterion());
  assert.equal(run.status, 1, `判据此刻必须为假（实际 ${run.status}：${run.stderr}）`);
  assert.match(
    run.stderr,
    /no goal-outcome-disposition record carries verdict continue/,
    '判据给出的拒因正是本任务要消灭的那个形态',
  );
});

// ── (i) 形状②：载体由**直接跑 producer** 落地 ──────────────────────────────────────────────────

const GIT_ENV = { GIT_AUTHOR_NAME: 'fixture', GIT_AUTHOR_EMAIL: 'fixture@example.test', GIT_COMMITTER_NAME: 'fixture', GIT_COMMITTER_EMAIL: 'fixture@example.test' };
const isoAt = (ms) => new Date(ms).toISOString();
const BASELINE_START_MS = Date.parse(BASELINE_WINDOW.startIso);
const BASELINE_END_MS = Date.parse(BASELINE_WINDOW.endIso);

/** A fixture the REAL producer evaluates: a git repo on `develop` with a change anchor before the
 *  frozen window, `baselineCount` landings inside it and `extras` after it, the frozen control
 *  artifact at the producer's own path, and an (empty) `goals/` so the AC set is READ (an absent
 *  `goals/` refuses the goal-outcome block as `goal-ac-set-unreadable`). Times come from
 *  `BASELINE_WINDOW`, never literals (a refrozen window must move the fixture with it). */
function producerEvaluableRepo(tag) {
  const root = tmpdir(tag);
  const git = (args, env = {}) => execFileSync('git', ['-C', root, ...args], {
    encoding: 'utf8',
    env: { ...process.env, ...GIT_ENV, ...env },
  });
  git(['init', '-q']);
  git(['config', 'user.email', GIT_ENV.GIT_AUTHOR_EMAIL]);
  git(['config', 'user.name', GIT_ENV.GIT_AUTHOR_NAME]);
  git(['config', 'commit.gpgsign', 'false']);
  git(['checkout', '-q', '-b', 'develop']);
  const commit = (rel, content, date, subject) => {
    const abs = path.join(root, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content, 'utf8');
    git(['add', '-A']);
    git(['commit', '-q', '-m', subject], { GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date });
  };
  const taskFile = (id, fm = '') => `---\nid: ${id}\n${fm}---\n## Proposal\nfixture landing\n`;
  const doneSubject = (id) => `tasks: 翻 ${id} done（fixture fan-in）`;
  commit('README.md', 'fixture\n', '2026-12-06T00:00:00Z', 'init fixture');
  // The change anchor: the first done-flip whose own task file carries the goal's AC family.
  commit('tasks/anchor-task.md', taskFile('anchor-task', 'goal_ac: AC-951\n'), '2026-12-07T02:06:01Z', doneSubject('anchor-task'));
  const step = Math.floor((BASELINE_END_MS - BASELINE_START_MS) / 37);
  for (let i = 0; i < 36; i += 1) {
    commit(`tasks/fixture-base-${i}.md`, taskFile(`fixture-base-${i}`), isoAt(BASELINE_START_MS + (i + 1) * step), doneSubject(`fixture-base-${i}`));
  }
  for (let i = 0; i < 40; i += 1) {
    commit(`tasks/fixture-extra-${i}.md`, taskFile(`fixture-extra-${i}`), isoAt(BASELINE_END_MS + (i + 5) * 60_000), doneSubject(`fixture-extra-${i}`));
  }
  // The frozen control the healthy fixture reproduces (window/hours verbatim, quay landed 36/72h).
  const artifact = {
    schema: 'quay.execution-throughput-profile',
    version: 1,
    generatedAt: '2026-12-11T00:08:13.371Z',
    window: { start: BASELINE_WINDOW.startIso, end: BASELINE_WINDOW.endIso, hours: BASELINE_WINDOW.hours, timezone: 'UTC' },
    projects: [{
      id: 'quay',
      evaluated: true,
      reason: null,
      landed: { acceptedTasks: 36, landedCommits: 36, windowHours: BASELINE_WINDOW.hours, tasksPerHour: quantizeArtifactRate(36 / BASELINE_WINDOW.hours), denominator: 'distinct done-flip task ids / 72h window' },
      retry: { nTasks: 36, nRounds: 55, roundsPerTaskP50: 1, roundsPerTaskP95: 3 },
      complexity: { evaluated: true, reason: null, buckets: [{ axis: 'changedLines', bucket: '0-50', n: 2, insufficientSample: true, reason: 'insufficient', stats: null, denominator: 'n=2' }] },
    }],
  };
  fs.mkdirSync(path.join(root, path.dirname(BASELINE_ARTIFACT_REL)), { recursive: true });
  fs.writeFileSync(path.join(root, BASELINE_ARTIFACT_REL), JSON.stringify(artifact, null, 2), 'utf8');
  // The AC set must be READABLE for the producer to conclude (`active === null` refuses).
  fs.mkdirSync(path.join(root, 'goals'), { recursive: true });
  return root;
}

test('(i) 形状②：直接跑 producer 写 canonical 载体 ⇒ 例程未调用的下一轮就已处置（判据 exit 0）', async () => {
  const root = producerEvaluableRepo('reconcile-producer');
  // Incumbent: a window already disposed of. The producer will replace these bytes wholesale.
  writeCarrierFor(root, carrierDocFor(OLD_WINDOW, 'not-achieved'));
  seedAlreadyDisposed(root, OLD_WINDOW);
  seedNotDue(root);

  let produced = null;
  const producer = await runRoundsAcrossCarrierReplacement(root, () => {
    // THE production recovery path (tasks/gap-goal918-producer-binding-root-divergence §修法1):
    // run the producer directly against the canonical output path. ⛔ Not the routine.
    const run = spawnSync(
      process.execPath,
      ['--no-warnings', '--experimental-strip-types', path.join(repoRoot, 'plugin', 'scripts', 'throughput-ab.ts'), '--root', root, '--out', carrierFile(root)],
      { cwd: root, encoding: 'utf8' },
    );
    assert.equal(run.status, 0, `producer 必须成功（exit ${run.status}）：${run.stderr}`);
    produced = JSON.parse(fs.readFileSync(carrierFile(root), 'utf8'));
  });

  // 前提断言（硬规则 2 的两半）：生产者的产物**真的**带一个已评估的 goal 级结论，且窗口严格新于旧载体。
  // 少了这一条，整条臂会在「载体本来就不可判读」的空转下变绿。
  assert.ok(produced, 'producer 确实写了载体');
  assert.equal(produced.evaluated, true, 'producer 的产物是已评估的');
  assert.equal(produced.goalOutcome?.evaluated, true, `producer 的 goalOutcome 必须已评估（实际 reason=${JSON.stringify(produced.goalOutcome?.reason)}）`);
  assert.ok(
    ['achieved', 'continue', 'not-achieved'].includes(produced.goalOutcome.verdict),
    `verdict 必须在生产者闭集内（实际 ${JSON.stringify(produced.goalOutcome.verdict)}）`,
  );
  assert.ok(
    Date.parse(produced.candidate.windowEnd) > Date.parse(OLD_WINDOW),
    `producer 的窗口必须严格新于旧载体（${produced.candidate.windowEnd} > ${OLD_WINDOW}）`,
  );

  judgeReconciledRound(root, produced, { producer, criterion: ac988Criterion() });
});

