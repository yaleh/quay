// @test-group engine
//
// gap-meta-readgoaloutcomedisposition — the goal driver's goal-level DISPOSITION had no reader in the
// meta layer.
//
// THE DEFECT THIS FILE PINS (measured `divergences[0].repeatCount = 7`, 2026-12-17T15:51:27Z):
// `goal-driver.ts` ⑤c computes `goalOutcomeDisposition` (`escalate-needs-human` for a negative
// goal-level verdict about a goal the store still has `active` — "re-measuring the same carrier cannot
// turn a negative conclusion positive, so the next step belongs to a human") and writes it into the
// goal round carrier (`.quay/goal-round.jsonl`, `goal-ring.value.goalOutcomeDisposition`) EVERY round.
// But `meta-driver.ts`'s `collectReadings` never read that field, so the escalation reached no actor:
// the semantic half — the only layer that can turn a reading into a `decisions` entry — could not see
// it, and the same four ACs repeated for 7 rounds with an unchanged status. The previous task's own
// stated defect ("the Fact had ZERO readers") had merely been moved one layer out.
//
// THE CONTRACT, exercised on the AC's two arms plus the DoD's "the criterion can be false":
//   (a) POSITIVE — a fixture goal-round carrier whose disposition is `escalate-needs-human` for a goal
//       the store still has `active`: `collectReadings()` exposes a `goalOutcomeDisposition` object
//       naming that goal id + verdict and carrying a `human`/`needs-human` escalation. On the
//       pre-change tree `readings.goalOutcomeDisposition` DOES NOT EXIST ⇒ this arm is the red one.
//   (b) NEGATIVE CONTROL — the same fixture with verdict `achieved` (carrier action `concluded`) yields
//       NO escalation. An implementation that escalates whenever it sees the block reds here.
//   (c) NOT VACUOUS — the two arms must also produce DIFFERENT `readingsDigest` values: the digest is
//       the change-detection gate that wakes the semantic half, so an escalation that does not move it
//       reaches no actor (that is the defect this task exists to fix, one layer down).
//   (d) THE READER RE-ADDRESSES — same `not-achieved` carrier, but the store no longer has the goal
//       `active` ⇒ `disposed-since`, no escalation (a human already acted on it; escalating again
//       would be a false statement). This is the meta layer's OWN judgment, so it must be falsifiable
//       independently of the carrier.
//   (e) THREE-VALUED (hard rule 3b) — no round record ⇒ `not-evaluated` + `no-round-record`, ⛔ NOT
//       `concluded`/`carry-on`; an out-of-vocabulary verdict ⇒ `unknown-verdict`, ⛔ guessed into a
//       known state. Both drive the judge directly so they stay falsifiable without a round.
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs

import { test, after } from 'node:test';
import {
  assert,
  fs,
  os,
  path,
  repoRoot,
  writeGoalFile,
} from './helpers/goal-driver-harness.mjs';
import {
  GOAL_ROUND_CARRIER_REL,
  collectReadings,
  deriveGoalOutcomeDisposition,
  readingsDigest,
} from '../scripts/meta-driver.ts';

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmpdir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `meta-goal-outcome-${tag}-`));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

const WINDOW_END = '2026-12-17T12:00:00.000Z';
const NOT_MET = ['AC-968', 'AC-975'];
const CONTRADICTED = ['AC-973'];

/** The disposition goal-driver ⑤c records for a NEGATIVE goal-level verdict (`consumeGoalOutcome-
 *  Disposition`'s `escalate-needs-human` arm, field-for-field). ⛔ Not invented here: the shape is the
 *  producer's, and the reader under test must accept it verbatim. */
function negativeDisposition({ action = 'escalate-needs-human', verdict = 'not-achieved' } = {}) {
  const concluded = verdict === 'achieved';
  return {
    action: concluded ? 'concluded' : action,
    evaluated: true,
    cause: null,
    goal: 'GOAL-918',
    goalStatus: 'active',
    verdict,
    escalation: concluded
      ? null
      : {
          target: 'human',
          kind: 'needs-human',
          reason:
            `goal-level verdict "${verdict}" for GOAL-918 (carrier window ending ${WINDOW_END})` +
            ' — 2 AC(s) still active: re-measuring the same carrier cannot turn a negative conclusion positive,' +
            ' so the next step belongs to a human — re-scope the goal, retire it, or rule the measurement invalid',
          carrierWindowEnd: WINDOW_END,
        },
    notMet: NOT_MET,
    guardrailViolations: [],
    contradictedAchieved: CONTRADICTED,
    carrierWindowEnd: WINDOW_END,
    carrierPath: '.quay/throughput-ab-refresh.json',
    producerReason: 'fixture: the goal-level exit condition was judged against this window',
  };
}

/** A workspace `collectReadings` can run against: `goals/` (the store it reads through the real quay
 *  CLI — hence the `packages` symlink, same pattern as the action-record test) and, optionally, a
 *  goal-round carrier carrying the disposition. ⛔ No `.quay/goal-round.jsonl` is pre-seeded in the
 *  "no carrier" arm — that arm asserts the reading is `not-evaluated`, not "nothing to do". */
function workspace(tag, { goalStatus = 'active', disposition } = {}) {
  const root = tmpdir(tag);
  fs.mkdirSync(path.join(root, 'goals'), { recursive: true });
  fs.symlinkSync(path.join(repoRoot, 'packages'), path.join(root, 'packages'));
  writeGoalFile(root, { id: 'GOAL-918', status: goalStatus, kind: 'goal' });
  if (disposition !== undefined) {
    fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
    fs.writeFileSync(
      path.join(root, GOAL_ROUND_CARRIER_REL),
      `${JSON.stringify({
        round: 41,
        run_id: 'goal-outcome-reading-fixture',
        pid: process.pid,
        ts: '2026-12-17T15:51:27.000Z',
        halted: false,
        facts: [{ name: 'goal-ring', state: 'verified', reason: 'fixture round', value: { goalOutcomeDisposition: disposition } }],
      })}\n`,
      'utf8',
    );
  }
  return root;
}

// ── (a) positive arm ─────────────────────────────────────────────────────────────────────────────

test('(a) 正臂: active goal 的负结论 ⇒ collectReadings 暴露点名的 escalate-needs-human 处置', async () => {
  const root = workspace('escalate', { disposition: negativeDisposition() });
  const readings = await collectReadings(root, null);

  assert.ok(
    Object.prototype.hasOwnProperty.call(readings, 'goalOutcomeDisposition'),
    'collectReadings() 必须带 goalOutcomeDisposition —— 改前该键不存在（这正是本任务要消灭的「有生产者、零读者」）',
  );
  const d = readings.goalOutcomeDisposition;
  assert.equal(d.action, 'escalate-needs-human', '负结论 + goal 仍 active ⇒ 本层的动作就是升级到人');
  assert.equal(d.evaluated, true, '载体上确实有一条已记录的结论 ⇒ evaluated:true');
  assert.equal(d.cause, null, '没有拒因时不写拒因（⛔ 空串占位）');
  assert.equal(d.goal, 'GOAL-918', '处置**点名**那个 goal id');
  assert.equal(d.verdict, 'not-achieved', '处置**点名**那个 verdict（原样来自载体，⛔ 不重算）');
  assert.equal(d.goalStatus, 'active', '收件人核准的依据 = **本轮** store 里的 status');
  assert.equal(d.carrierAction, 'escalate-needs-human', '载体原样的动作也留着（两个词表可分别核对）');
  assert.equal(d.carrierReadAt, '2026-12-17T15:51:27.000Z', '读数可回溯到写它的那一轮');

  // 升级对象：必须是人，且理由里谁要做什么 + 为什么再测无用都在。
  assert.ok(d.escalation, 'needs-human 升级必须是一个结构化对象，⛔ 不是一句话里出现 needs-human');
  assert.equal(d.escalation.target, 'human', '升级对象 = 人');
  assert.equal(d.escalation.kind, 'needs-human', '升级动作 = needs-human');
  assert.equal(d.escalation.goal, 'GOAL-918', '升级对象点名 goal');
  assert.equal(d.escalation.verdict, 'not-achieved', '升级对象点名 verdict');
  assert.equal(d.escalation.carrierWindowEnd, WINDOW_END, '升级可定位到被处置的那一窗结论');
  assert.match(d.escalation.reason, /not-achieved/, '升级理由点名 verdict');
  assert.match(d.escalation.reason, /human/, '升级理由点名下一个动作归人');

  // 旁证原样带出（硬规则 3b：null = 载体没发布该列表，[] = 发布了一个测量过的空表）。
  assert.deepEqual(d.notMet, NOT_MET, 'notMet 原样带出');
  assert.deepEqual(d.contradictedAchieved, CONTRADICTED, 'contradictedAchieved 原样带出');
});

// ── (b) negative control ────────────────────────────────────────────────────────────────────────

test('(b) 负控制: verdict=achieved ⇒ concluded 且无升级（见到 block 就升级会红）', async () => {
  const root = workspace('achieved', { disposition: negativeDisposition({ verdict: 'achieved' }) });
  const readings = await collectReadings(root, null);
  const d = readings.goalOutcomeDisposition;

  assert.equal(d.action, 'concluded', '目标级结论是 achieved ⇒ 已收口，⛔ 升级');
  assert.equal(d.escalation, null, '不需要升级时 escalation 必须是 null（⛔ 空对象与「没有升级」不同形）');
  assert.equal(d.evaluated, true, '已记录的目标级结论 ⇒ evaluated:true');
  assert.equal(d.verdict, 'achieved', 'verdict 原样带出');
  assert.equal(d.goalStatus, 'active', '这条负控制与正臂**只**差 verdict —— 升级不是由 goal 的 status 触发的');
});

// ── (c) not vacuous: the digest moves ──────────────────────────────────────────────────────────

test('(c) 非空转: 两条臂的 digest 不同 ⇒ 升级会唤醒语义半（⛔ 读到却到不了动作）', async () => {
  const escalate = await collectReadings(workspace('digest-escalate', { disposition: negativeDisposition() }), null);
  const concluded = await collectReadings(workspace('digest-concluded', { disposition: negativeDisposition({ verdict: 'achieved' }) }), null);
  assert.notEqual(
    readingsDigest(escalate),
    readingsDigest(concluded),
    '升级出现/消失必须改变摘要 —— 摘要不变 ⇒ 变化检测闸判「没变」⇒ 语义半不被唤醒 ⇒ 这条升级仍然到不了人',
  );
  // 反向：同一读数再采一次摘要不变（⛔ 不是靠时间戳/计数让摘要每轮都变）。
  const again = await collectReadings(workspace('digest-escalate-2', { disposition: negativeDisposition() }), null);
  assert.equal(readingsDigest(escalate), readingsDigest(again), '同样的处置 ⇒ 同样的摘要（否则每轮唤醒，闸失效）');
});

// ── (d) the reader re-addresses against this round's store ─────────────────────────────────────

test('(d) 重新核准收件人: 负结论但 goal 已不 active ⇒ disposed-since，无升级', async () => {
  const root = workspace('disposed', { goalStatus: 'achieved', disposition: negativeDisposition() });
  const readings = await collectReadings(root, null);
  const d = readings.goalOutcomeDisposition;

  assert.equal(d.action, 'disposed-since', '人已经处置过这个目标（重定义/退役/达成）⇒ 再升级一次是假陈述');
  assert.equal(d.escalation, null, '已离开 active 的目标不升级');
  assert.equal(d.carrierAction, 'escalate-needs-human', '载体原样仍说 escalate（两轴可分别核对）');
  assert.equal(d.goalStatus, 'achieved', '判定的依据（本轮 store 里的 status）可核');
});

// ── (e) three-valued: reading failures are not "nothing to do" ─────────────────────────────────

test('(e) 三态: 没有轮记录 ⇒ not-evaluated:no-round-record（⛔ 与 concluded 同形）', async () => {
  const readings = await collectReadings(workspace('no-carrier'), null);
  const d = readings.goalOutcomeDisposition;
  assert.equal(d.action, 'not-evaluated', '没有载体 ⇒ 没读到，⛔ 读成「无需动作」正是硬规则 3b 禁止的同形');
  assert.equal(d.evaluated, false, '没读到结论 ⇒ evaluated:false');
  assert.equal(d.cause, 'no-round-record', '具名拒因（⛔ 折成布尔）');
  assert.equal(d.escalation, null, '没读成时不得凭空升级');
});

test('(e) 判器单独取假: 闭集外的 verdict ⇒ unknown-verdict，⛔ 猜成任一已知态', () => {
  const carrier = {
    ok: true,
    records: [{
      ts: '2026-12-17T15:51:27.000Z',
      facts: [{ name: 'goal-ring', value: { goalOutcomeDisposition: { ...negativeDisposition(), verdict: 'probably-fine' } } }],
    }],
  };
  const d = deriveGoalOutcomeDisposition(carrier, [{ id: 'GOAL-918', status: 'active' }]);
  assert.equal(d.action, 'not-evaluated');
  assert.equal(d.cause, 'unknown-verdict');
  assert.equal(d.escalation, null);
});

test('(e) 判器单独取假: 载体的 goal-ring 没发布该字段 ⇒ disposition-absent（⛔ 往更旧的轮回溯）', () => {
  const carrier = {
    ok: true,
    records: [
      { ts: '2026-12-17T10:00:00.000Z', facts: [{ name: 'goal-ring', value: { goalOutcomeDisposition: negativeDisposition() } }] },
      { ts: '2026-12-17T15:51:27.000Z', facts: [{ name: 'goal-ring', value: { criteria: [] } }] },
    ],
  };
  const d = deriveGoalOutcomeDisposition(carrier, [{ id: 'GOAL-918', status: 'active' }]);
  assert.equal(d.action, 'not-evaluated');
  assert.equal(d.cause, 'disposition-absent', '最新一轮说「这一轮没发布」⇒ 把上一轮的结论当成这一轮的就是伪造');
  assert.equal(d.carrierReadAt, '2026-12-17T15:51:27.000Z', '拒因仍点名是哪一轮没发布它');

  // 载体读不懂（ok:false）与「没有历史」不同形。
  const unreadable = deriveGoalOutcomeDisposition({ ok: false, code: 'line-too-long' }, []);
  assert.equal(unreadable.action, 'not-evaluated');
  assert.equal(unreadable.cause, 'carrier-unreadable:line-too-long');
});
