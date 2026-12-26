// @test-group engine
//
// gap-meta-handlerkindfor-2 — a divergence whose AC belongs to a goal that a PERSON is currently
// adjudicating must route to that person (`parked`, naming the draft GOAL), not read `absent`.
//
// THE DEFECT THIS FILE PINS (measured 2026-12-25T11:11:14Z, `divergences.AC-968.repeatCount = 149`):
// `handlerKindFor`/`attachDivergenceHandlers` derived the handler ONLY from `goal_ac` task links
// (`collectGoalAcTasks`). A goal-level pending adjudication lives in the SAME readings — a
// `status: draft` GOAL whose recorded `subjectGoal` names the goal (`pendingAdjudication` /
// `draftGoalPendingAdjudications`) — but the per-AC handler never consulted it. So AC-968 (an
// `active-but-failing` AC under GOAL-918, while GOAL-922 is the draft adjudicating GOAL-918) kept
// reading `handler: {kind:"none", state:"absent"}` = "nobody owns this", and the probe re-emitted the
// same "file nothing, GOAL-922 is pending" recommendation for 149 consecutive rounds. "A person is
// deciding" and "nobody is on it" are opposite dispositions (hard rule 3b).
//
// WHAT THIS FILE PINS:
//   (a) POSITIVE (through the REAL builder `collectReadings`): active goal + failing AC + a `draft`
//       GOAL carrying `subjectGoal: <that goal>` ⇒ the AC's divergence reads
//       `handler.state: "parked"` and the handler NAMES the draft GOAL
//       (`handler.carrier = {draftGoalId, subjectGoal}`).
//   (b) NEGATIVE CONTROL: same AC and same draft GOAL minus the recorded link (the title still names
//       the goal — ⛔ matching on title prose is forbidden) ⇒ `handler.state: "absent"`, NO carrier.
//       Without this arm the positive one could pass for any unrelated reason.
//   (c) POSITION, not a global flip: in ONE reading, a second failing AC under a DIFFERENT goal (no
//       adjudication) stays `absent` while (a)'s AC is `parked`.
//   (d) THE OTHER SOURCE (carrier path): the real GOAL-922 record carries NO `subjectGoal`; the link
//       is the accepted decision ROUTED from `goalOutcomeDisposition` in `.quay/meta-driver-round.jsonl`
//       — that path must also reach the handler (⛔ not only the durable record field).
//   (e) MECHANISM-OWNED KINDS KEEP THEIR OWNER: `pass-but-unflipped` (goal-driver flips it on pass) and
//       `no-criterion` (worker pipeline, needs an explicit filing) do NOT become `parked` just because
//       their goal is being adjudicated — plus a live task / a `needs-human` task still outrank the
//       goal-level fact (the more specific carrier wins).
//   (f) THE OTHER STATIC-`none` KINDS DO reroute (achieved-but-failing / not-evaluated /
//       achieved-but-superseder-unmet): no mechanism resolves them; only a person does.
//
// Run: node --test plugin/test/meta-divergence-pending-adjudication-handler.test.mjs

import { test, after } from 'node:test';
import { assert, fs, os, path, repoRoot } from './helpers/goal-driver-harness.mjs';
import {
  attachDivergenceHandlers,
  collectReadings,
  computeDivergences,
  draftGoalPendingAdjudications,
} from '../scripts/meta-driver.ts';
import { ROUND_CARRIER_REL } from '../scripts/meta-round-carrier.ts';

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmpdir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `meta-pending-handler-${tag}-`));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

const SUBJECT_GOAL = 'GOAL-918';
const OTHER_GOAL = 'GOAL-917';
const AC_SUBJECT = 'AC-968';
const AC_OTHER = 'AC-974';
const DRAFT_GOAL = 'GOAL-922';
const DRAFT_AC = 'AC-922';
const ROUTED_AT = '2026-12-19T11:50:53.896Z';

/** One real `goals/<id>.md` record (the store reads these through the real quay CLI). */
function writeRecord(root, { id, status, kind, goal = null, criterion = null, subjectGoal = null, title = `${id} fixture` }) {
  const lines = ['---', `id: ${id}`, `title: ${title}`, `status: ${status}`, `kind: ${kind}`];
  if (goal !== null) lines.push(`goal: ${goal}`);
  if (criterion !== null) lines.push('criterion: |', ...criterion.split('\n').map((l) => `  ${l}`));
  // `subjectGoal: null` ⇒ the field is ABSENT (the shape the real GOAL-922 was filed with).
  if (subjectGoal !== null) lines.push(`subjectGoal: ${subjectGoal}`);
  lines.push('origin: test fixture', '---', '', '## body', 'x', '');
  fs.writeFileSync(path.join(root, 'goals', `${id}-fixture.md`), lines.join('\n'), 'utf8');
}

/** A meta round carrier with ONE accepted decision ROUTED from the goalOutcomeDisposition reading —
 *  the production shape (`fileDecisions` → `.quay/meta-driver-round.jsonl`), for arm (d). */
function writeRoutedDecisionCarrier(root) {
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  fs.writeFileSync(
    path.join(root, ROUND_CARRIER_REL),
    `${JSON.stringify({
      round: 3,
      run_id: 'pending-handler-fixture',
      pid: process.pid,
      ts: ROUTED_AT,
      halted: false,
      facts: [{
        name: 'meta-driver',
        state: 'verified',
        reason: 'fixture round',
        value: {
          // The reading's own goal, recorded alongside the decision (pre-backfill rounds carry this
          // instead of `item.subjectGoal`).
          goalOutcomeDisposition: { goal: SUBJECT_GOAL },
          decisions: [{
            item: {
              title: '目标级处置的链接字段缺失举例',
              question: '为什么这一条目标级处置不能由机器自行裁定而必须交给人',
              options: '(a) 接受未达成并退役或重定目标 ; (b) 判定该测量无效并重测',
              origin: '退役或重测会改变程序目标，这是人的选择而不是机械判断',
              evidenceKey: 'goalOutcomeDisposition.escalation',
              carrier: 'goal',
              scope: 'a.ts,b.ts,c.ts',
              subjectGoal: SUBJECT_GOAL,
            },
            id: DRAFT_GOAL,
            accepted: true,
            reason: `routed as draft ${DRAFT_GOAL}`,
          }],
        },
      }],
    })}\n`,
    'utf8',
  );
}

/** A workspace `collectReadings` can run against: `goals/` read through the real quay CLI (hence the
 *  `packages` symlink) + an EMPTY `tasks/` dir (so `collectGoalAcTasks` answers `evaluated:true` with
 *  no link — the AC's own "no task owns it" half is readable and must not be conflated with the
 *  goal-level fact), an active goal with a FAILING AC (`criterion: false`), and a draft GOAL whose
 *  recorded `subjectGoal` is optional.
 *
 *  `extraGoal` (optional) adds a SECOND active goal with its own failing AC — the position arm (c).
 *  `routedDecision` (optional) writes the carrier-routed decision — arm (d). */
function workspace(tag, { subjectGoal = SUBJECT_GOAL, extraGoal = false, draftTitle = undefined, routedDecision = false } = {}) {
  const root = tmpdir(tag);
  fs.mkdirSync(path.join(root, 'goals'), { recursive: true });
  fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
  fs.symlinkSync(path.join(repoRoot, 'packages'), path.join(root, 'packages'));
  writeRecord(root, { id: SUBJECT_GOAL, status: 'active', kind: 'goal' });
  writeRecord(root, { id: AC_SUBJECT, status: 'active', kind: 'criterion', goal: SUBJECT_GOAL, criterion: 'false' });
  writeRecord(root, {
    id: DRAFT_GOAL, status: 'draft', kind: 'goal', subjectGoal,
    ...(draftTitle === undefined ? {} : { title: draftTitle }),
  });
  // AC-first is the store's write-surface contract (a GOAL in {draft, active} is named by ≥1 AC);
  // the fixture keeps that shape so the read path is the production one.
  writeRecord(root, { id: DRAFT_AC, status: 'draft', kind: 'criterion', goal: DRAFT_GOAL, criterion: 'true' });
  if (extraGoal) {
    writeRecord(root, { id: OTHER_GOAL, status: 'active', kind: 'goal' });
    writeRecord(root, { id: AC_OTHER, status: 'active', kind: 'criterion', goal: OTHER_GOAL, criterion: 'false' });
  }
  if (routedDecision) writeRoutedDecisionCarrier(root);
  return root;
}

const divergenceFor = (readings, id) => readings.divergences.find((d) => d.id === id);

// ── (a) POSITIVE: the real builder routes the AC to the pending adjudication ─────────────────────

test('(a) 正臂: active goal 的 AC 判据失败 + draft GOAL 带 subjectGoal ⇒ handler=parked 且点名 draft GOAL', async () => {
  const readings = await collectReadings(workspace('parked', { subjectGoal: SUBJECT_GOAL }), null);
  const d = divergenceFor(readings, AC_SUBJECT);

  assert.ok(d, `前提：${AC_SUBJECT} 必须产生一条偏离（否则这个夹具测的不是 handler）：${JSON.stringify(readings.divergences)}`);
  assert.equal(d.kind, 'active-but-failing', '前提：active + 判据 false ⇒ active-but-failing');
  assert.equal(
    d.handler.state, 'parked',
    '目标正由人裁定 ⇒ handler 是「停在人手上」，⛔ 不是 absent（=「没人管」，与本任务要消除的 149 轮重复同形）',
  );
  assert.deepEqual(
    d.handler.carrier,
    { draftGoalId: DRAFT_GOAL, subjectGoal: SUBJECT_GOAL },
    'parked 必须点名对象：那条 draft GOAL + 它要裁的 goal（两侧都来自记录下来的字段）',
  );
  assert.equal(d.handler.kind, 'none', '处理者是人，不是某个 driver kind —— kind 仍是 none，state 才是 parked');
  // The reading layer agrees (parked is not a second source invented by this file).
  assert.deepEqual(
    draftGoalPendingAdjudications(
      [{ id: SUBJECT_GOAL, status: 'active' }, { id: DRAFT_GOAL, status: 'draft', subjectGoal: SUBJECT_GOAL }],
      [],
    ),
    [{ subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: null }],
    '同一条持久回链在读数层也成立（parked 的依据与 readings 同源）',
  );
});

// ── (b) NEGATIVE CONTROL: no recorded link ⇒ still absent ───────────────────────────────────────

test('(b) 负控: 同一个 draft GOAL 没有记录的 subjectGoal（标题仍点名该 goal）⇒ handler 仍是 absent', async () => {
  const readings = await collectReadings(
    workspace('no-link', { subjectGoal: null, draftTitle: `${SUBJECT_GOAL} 的主指标已被完整评估且读数为负` }),
    null,
  );
  const d = divergenceFor(readings, AC_SUBJECT);
  assert.ok(d, '前提：偏离仍然产生（负控只改回链字段）');
  assert.equal(
    d.handler.state, 'absent',
    '没有记录下来的回链 ⇒ 没有「有人在裁定」这个事实，⛔ 不得凭空 parked（否则正臂可能因任一原因而通过）',
  );
  assert.equal(d.handler.carrier, undefined, 'absent 不得带一个具名载体（那会是自相矛盾的读数）');
});

// ── (c) POSITION: per goal, not a global flip ───────────────────────────────────────────────────

test('(c) 按位置判定: 同一份读数里，别的 goal 的失败 AC 仍是 absent（⛔ 不是「本轮一律 parked」）', async () => {
  const readings = await collectReadings(workspace('position', { subjectGoal: SUBJECT_GOAL, extraGoal: true }), null);
  const parked = divergenceFor(readings, AC_SUBJECT);
  const untouched = divergenceFor(readings, AC_OTHER);

  assert.ok(parked && untouched, `前提：两条失败 AC 都进 divergences：${JSON.stringify(readings.divergences)}`);
  assert.equal(parked.handler.state, 'parked', '被裁 goal 的 AC ⇒ parked');
  assert.equal(untouched.handler.state, 'absent',
    '同轮另一条 AC 的 goal 没有待裁项 ⇒ 仍是 absent（按 d.goal 的具名匹配，不是按「有 draft GOAL」）');
  assert.equal(untouched.handler.carrier, undefined);
});

// ── (d) the carrier-routed source (the real GOAL-922 shape: NO subjectGoal on the record) ────────

test('(d) 载体路由: 记录没有 subjectGoal、但决策通道里有一条从本读数路由出去的 accepted 决策 ⇒ 同样 parked', async () => {
  const readings = await collectReadings(
    workspace('routed', { subjectGoal: null, routedDecision: true }),
    null,
  );
  const d = divergenceFor(readings, AC_SUBJECT);
  assert.ok(d, '前提：偏离仍然产生');
  assert.equal(
    d.handler.state, 'parked',
    '实盘 GOAL-922 记录本身没有 subjectGoal，链接只在轮载体的 accepted 决策里 ⇒ 这条路同样必须到达 handler',
  );
  assert.deepEqual(
    d.handler.carrier,
    { draftGoalId: DRAFT_GOAL, subjectGoal: SUBJECT_GOAL },
    '载体路由与持久回链给出同一个对象（同一个判定，两个来源）',
  );
});

// ── (e) mechanism-owned kinds keep their owner; more specific carriers win ──────────────────────

const crit = (over = {}) => ({
  id: 'AC-T', goal: 'GOAL-918', status: 'active', criterion: 'false', verdict: 'fail', reason: 'exit 1', ...over,
});
const driversRunning = (kind) => [{ kind, running: true, staleSecs: 5 }];
const adjudicated = (ac = 'AC-T') => [{ ac, draftGoalId: DRAFT_GOAL, subjectGoal: SUBJECT_GOAL }];
const parkedOnDraft = { kind: 'none', state: 'parked', carrier: { draftGoalId: DRAFT_GOAL, subjectGoal: SUBJECT_GOAL } };

test('(e) 机制自有其主的 kind 不改: pass-but-unflipped ⇒ goal、no-criterion ⇒ worker（即使 goal 正被裁定）', () => {
  const pending = adjudicated();
  // pass-but-unflipped：判据既然 pass，goal-driver 下一轮就翻它 —— 这是真正的时延窗口。
  const pb = attachDivergenceHandlers(
    computeDivergences([crit({ criterion: 'true', verdict: 'pass', reason: 'ok' })]),
    driversRunning('goal'), [], pending,
  )[0];
  assert.deepEqual(pb.handler, { kind: 'goal', state: 'healthy' },
    '裁定不替代 goal-driver 的自动翻转 ⇒ ⛔ 不得落 parked（会把真实时延窗口说成「等人」）');
  // no-criterion：需要一次显式的「立一条补判据的任务」，裁定不替代那次触发。
  const nc = attachDivergenceHandlers(
    computeDivergences([crit({ criterion: '', verdict: 'not-evaluated' })]),
    driversRunning('worker'), [], pending,
  )[0];
  assert.equal(nc.handler.kind, 'worker', 'no-criterion 的处理者是 worker 流水线（需显式触发），⛔ 不是 parked');
  assert.notEqual(nc.handler.state, 'parked');

  // 更具体的载体优先：有在办任务 ⇒ worker + taskId。
  const link = (ac, taskId, status) => ({ ac, taskId, status });
  const live = attachDivergenceHandlers(computeDivergences([crit()]), driversRunning('worker'),
    [link('AC-T', 't-live', 'ready')], pending)[0];
  assert.deepEqual(live.handler, { kind: 'worker', state: 'healthy', taskId: 't-live' },
    '有在办任务时它是正在落地的处理者 ⇒ ⛔ 不得被目标级待裁覆盖');
  // 有 needs-human 任务 ⇒ 那条任务是本 AC 更具体的停放对象。
  const human = attachDivergenceHandlers(computeDivergences([crit()]), driversRunning('worker'),
    [link('AC-T', 't-park', 'needs-human')], pending)[0];
  assert.deepEqual(human.handler,
    { kind: 'none', state: 'parked', carrier: { taskId: 't-park', status: 'needs-human' } },
    '具名 needs-human 任务优先于目标级待裁（同一 parked 态，点名更具体的对象）');
});

// ── (f) the other static-`none` kinds DO reroute; no match ⇒ unchanged ─────────────────────────

test('(f) 静态 none 的其它 kind 也改：achieved-but-failing / not-evaluated / superseder-unmet ⇒ parked', () => {
  const routed = (criteria, ac = 'AC-T') => attachDivergenceHandlers(criteria, driversRunning('goal'), [], adjudicated(ac));
  const af = routed(computeDivergences([crit({ id: 'AC-AF', status: 'achieved', verdict: 'fail' })]), 'AC-AF')[0];
  assert.equal(af.kind, 'achieved-but-failing');
  assert.deepEqual(af.handler, parkedOnDraft, 'achieved-but-failing 只可能由人处置 ⇒ 其 goal 正被裁定时报 parked');

  const ne = routed(computeDivergences([crit({ id: 'AC-NE', verdict: 'not-evaluated', cause: 'timeout' })]), 'AC-NE')[0];
  assert.equal(ne.kind, 'not-evaluated');
  assert.deepEqual(ne.handler, parkedOnDraft, 'not-evaluated 是仪器/口径问题，同样只可能由人处置');

  const sup = routed(computeDivergences([
    crit({ id: 'AC-OLD', status: 'achieved', verdict: 'pass', criterion: 'true', reason: 'ok' }),
    crit({ id: 'AC-NEW', status: 'active', verdict: 'fail', criterion: 'false', supersedes: ['AC-OLD'] }),
  ]), 'AC-OLD').find((d) => d.kind === 'achieved-but-superseder-unmet');
  assert.ok(sup, '前提：supersede 矛盾必须产生一条偏离');
  assert.deepEqual(sup.handler, parkedOnDraft, 'cross-AC 的那一类同样没有机制可消解 ⇒ parked');

  // 负控：待裁项属于**别的 AC** ⇒ 本 AC 不被贴成 parked（按 ac 具名匹配，⛔ 不是「有表就 parked」）。
  const other = attachDivergenceHandlers(computeDivergences([crit({ id: 'AC-T' })]), driversRunning('worker'),
    [], adjudicated('AC-OTHER'))[0];
  assert.deepEqual(other.handler, { kind: 'none', state: 'absent' });
  // 旧调用方（未提供该维）行为逐字不变。
  const legacy = attachDivergenceHandlers(computeDivergences([crit()]), driversRunning('worker'), [])[0];
  assert.deepEqual(legacy.handler, { kind: 'none', state: 'absent' }, 'undefined ⇒ 不参与，行为不变');
});
