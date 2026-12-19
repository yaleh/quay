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
// Run: node --no-warnings --experimental-strip-types --test plugin/test/goal-outcome-disposition-consumer.test.mjs

import { test, after } from 'node:test';
import { spawnSync } from 'node:child_process';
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
  CARRIER_REL,
  CARRIER_SCHEMA,
  GOAL_OUTCOME_DISPOSITION_FACT,
  ROUTINE_NAME,
  buildGoalOutcomeDispositionFact,
  buildThroughputAbRefreshRoutine,
  readThroughputAbCarrier,
} from '../scripts/throughput-ab-refresh-routine.ts';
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

