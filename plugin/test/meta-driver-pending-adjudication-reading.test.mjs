// @test-group engine
//
// gap-meta-pendingadjudication — the goal-level escalation must KNOW it is already pending as a draft
// adjudication instead of being re-routed every round.
//
// THE DEFECT THIS FILE PINS (measured: 43 identical recommendations on AC-973/974/975, 34 on AC-968,
// status unchanged for every one of them): `goalOutcomeDisposition` says `escalate-needs-human` every
// round because re-measuring the same carrier cannot turn a negative conclusion positive. The semantic
// half dutifully files a `decisions` entry, which lands as a `status: draft` GOAL — but nothing in the
// next round's reading links that draft goal back to the goal it decides. So the reading cannot tell
// "already filed as draft GOAL-922 (ageDays 0.28)" from "needs a new decision", and the same escalation
// is re-filed forever.
//
// WHAT THIS FILE PINS (the decisions channel's own carrier — `.quay/meta-driver-round.jsonl`'s
// `value.decisions[]` — is the recorded link):
//   (a) POSITIVE: an accepted decision routed FROM this reading (`item.evidenceKey` starts with
//       `goalOutcomeDisposition`) whose `item.subjectGoal` names the disposition's goal, whose draft
//       goal is still `status: draft` ⇒ `pendingAdjudication = {subjectGoal, draftGoalId, routedAt}`
//       and `pendingAdjudicationCause: null`.
//   (b) NEGATIVE CONTROL: identical but the draft goal has LEFT draft ⇒ `null` (a human already acted;
//       reporting it pending would be a false statement).
//   (c) NOT DISPOSITION-ROUTED ⇒ `null`: an accepted decision with no `subjectGoal` (the shape the real
//       GOAL-922 was filed with), one whose evidenceKey is a different reading, one not accepted, and
//       one with `id: null`.
//   (d) MATCHED BY THE RECORDED `subjectGoal`, NEVER BY TITLE PROSE: a draft goal whose TITLE names
//       GOAL-918 but whose decision has no `subjectGoal` ⇒ null; a draft goal whose title names
//       nothing but whose decision records `subjectGoal: GOAL-918` ⇒ matched.
//   (e) THREE-VALUED (hard rule 3b): an unreadable decisions channel ⇒ `pendingAdjudication: null` BUT
//       `pendingAdjudicationCause: "decisions-channel-unreadable"` — the two states must not be
//       isomorphic to "read it, nothing pending".
//   (f) NOT VACUOUS: the pending fact MOVES `readingsDigest` (otherwise the semantic half is never
//       woken to act on it), and is stable when re-read with the same carrier.
//   (g) THE LINK CANNOT BE OMITTED (gap-meta-extractrouteddispositiondecisions): `fileDecisions` backfills
//       `item.subjectGoal` from the disposition reading for decisions routed from it — so an LLM turn that
//       forgets the field still lands a link the NEXT round can read; another reading's decision gets no
//       link, an explicitly recorded one is not overwritten, and an unevaluated reading defaults to NOTHING
//       (⛔ no fabricated GOAL id).
//   (h) READER SIDE (gap-meta-extractrouteddispositiondecisions-2): the backfill in (g) only fixes rounds
//       written AFTER it. A routing record written BEFORE it has no `item.subjectGoal` but the SAME fact
//       carries its own `goalOutcomeDisposition.goal` ⇒ the extractor reconstructs the link from that
//       recorded reading (so a draft GOAL filed pre-fix reads as pending, not as "never filed"). A record
//       whose fact carries no such goal is STILL not attributed (the negative control — ⛔ not "everything
//       pending"), and an explicitly recorded `subjectGoal` is never overwritten by it.
//
// Run: node --test plugin/test/meta-driver-pending-adjudication-reading.test.mjs plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs

import { test, after } from 'node:test';
import { assert, fs, os, path, repoRoot, writeGoalFile } from './helpers/goal-driver-harness.mjs';
import {
  GOAL_ROUND_CARRIER_REL,
  ROUND_CARRIER_REL,
  collectReadings,
  deriveGoalOutcomeDisposition,
  derivePendingAdjudication,
  extractRoutedDispositionDecisions,
  fileDecisions,
  readingsDigest,
  readingsDigestPartsForGoalOutcomeDisposition,
} from '../scripts/meta-driver.ts';

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmpdir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `meta-pending-adjudication-${tag}-`));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

const SUBJECT_GOAL = 'GOAL-918';
const DRAFT_GOAL = 'GOAL-922';
const ROUTED_AT = '2026-12-19T11:50:53.896Z';
const WINDOW_END = '2026-12-17T12:00:00.000Z';

/** The disposition goal-driver ⑤c records for a NEGATIVE goal-level verdict (same shape as the
 *  producer's `escalate-needs-human` arm — ⛔ not invented by the reader under test). */
function negativeDisposition() {
  return {
    action: 'escalate-needs-human',
    evaluated: true,
    cause: null,
    goal: SUBJECT_GOAL,
    goalStatus: 'active',
    verdict: 'not-achieved',
    escalation: {
      target: 'human',
      kind: 'needs-human',
      reason: `goal-level verdict "not-achieved" for ${SUBJECT_GOAL} (carrier window ending ${WINDOW_END})` +
        ' — re-measuring the same carrier cannot turn a negative conclusion positive, so the next step belongs to a human',
      carrierWindowEnd: WINDOW_END,
    },
    notMet: ['AC-968', 'AC-974', 'AC-975'],
    guardrailViolations: [],
    contradictedAchieved: ['AC-973'],
    carrierWindowEnd: WINDOW_END,
  };
}

/** One accepted `decisions[]` result as `fileDecisions` publishes it into the round carrier
 *  (`.quay/meta-driver-round.jsonl` → `facts[].value.decisions[]`). The link under test lives in
 *  `item.subjectGoal` — it is a RECORDED field, never parsed out of the title. */
function decisionEntry({
  id = DRAFT_GOAL, accepted = true, subjectGoal = SUBJECT_GOAL,
  evidenceKey = 'goalOutcomeDisposition.escalation', title = `${SUBJECT_GOAL} 的主指标读数为负`,
} = {}) {
  const item = { title, question: 'q', options: 'a; b', evidenceKey, origin: 'why', carrier: 'goal', scope: 'a, b, c' };
  // `subjectGoal: null` = the field is ABSENT (the shape the real GOAL-922 was filed with); any other
  // value is recorded verbatim (garbage included, so the extractor's own GOAL-id gate is falsifiable).
  if (subjectGoal !== null) item.subjectGoal = subjectGoal;
  return { item, id, accepted, reason: accepted ? `routed as draft ${id}` : 'refused' };
}

/** A meta round carrier with ONE round whose `meta-driver` fact carries the given decisions.
 *  `goal` (optional) = the disposition goal that fact publishes ALONGSIDE them — the recorded reading a
 *  pre-backfill round actually carried (arm h). Omitted ⇒ the fact carries no reading goal at all. */
function writeMetaRound(root, decisions, { ts = ROUTED_AT, goal = null } = {}) {
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  fs.writeFileSync(
    path.join(root, ROUND_CARRIER_REL),
    `${JSON.stringify({
      round: 3,
      run_id: 'pending-adjudication-fixture',
      pid: process.pid,
      ts,
      halted: false,
      facts: [{
        name: 'meta-driver',
        state: 'verified',
        reason: 'fixture round',
        value: { ...(goal === null ? {} : { goalOutcomeDisposition: { goal } }), decisions },
      }],
    })}\n`,
    'utf8',
  );
}

/** A goal record with a CONTROLLED title (the harness helper hardcodes `title: t`, and the
 *  title-prose arm needs a title that names the subject goal). */
function writeGoal(root, { id, title, status }) {
  fs.writeFileSync(
    path.join(root, 'goals', `${id}-fixture.md`),
    ['---', `id: ${id}`, `title: ${title}`, `status: ${status}`, 'kind: goal', 'origin: test fixture', '---', '', '## body', 'x', ''].join('\n'),
    'utf8',
  );
}

/** A workspace `collectReadings` can run against: `goals/` (the store it reads through the real quay
 *  CLI — hence the `packages` symlink), an optional goal-round carrier publishing the disposition, an
 *  optional meta round carrier carrying its routed decisions, and an optional draft decision goal
 *  whose title is controllable (for the title-prose arm). */
function workspace(tag, {
  goalStatus = 'active', disposition, decisions, draftStatus = 'draft',
  draftTitle = `${SUBJECT_GOAL} 的主指标已被完整评估且读数为负`, decisionGoal = null,
} = {}) {
  const root = tmpdir(tag);
  fs.mkdirSync(path.join(root, 'goals'), { recursive: true });
  fs.symlinkSync(path.join(repoRoot, 'packages'), path.join(root, 'packages'));
  writeGoalFile(root, { id: SUBJECT_GOAL, status: goalStatus, kind: 'goal' });
  if (decisions !== undefined || draftStatus !== null) {
    writeGoal(root, { id: DRAFT_GOAL, title: draftTitle, status: draftStatus ?? 'draft' });
  }
  if (disposition !== undefined) {
    fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
    fs.writeFileSync(
      path.join(root, GOAL_ROUND_CARRIER_REL),
      `${JSON.stringify({
        round: 41,
        run_id: 'goal-outcome-reading-fixture',
        pid: process.pid,
        ts: '2026-12-19T11:28:50.796Z',
        halted: false,
        facts: [{ name: 'goal-ring', state: 'verified', reason: 'fixture round', value: { goalOutcomeDisposition: disposition } }],
      })}\n`,
      'utf8',
    );
  }
  if (decisions !== undefined) writeMetaRound(root, decisions, { goal: decisionGoal });
  return root;
}

// ── (a) positive arm ─────────────────────────────────────────────────────────────────────────────

test('(a) 正臂: 从本读数路由的 draft 决策仍在 draft ⇒ pendingAdjudication 点名 {subjectGoal, draftGoalId, routedAt}', async () => {
  const root = workspace('pending', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry()],
  });
  const readings = await collectReadings(root, null);
  const d = readings.goalOutcomeDisposition;

  assert.equal(d.action, 'escalate-needs-human', '前提：负结论 + goal 仍 active ⇒ 仍要人（pending 不是让升级消失）');
  assert.deepEqual(
    d.pendingAdjudication,
    { subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: ROUTED_AT },
    '已路由的 accepted 决策 + draft GOAL ⇒ 结构化待裁指针（⛔ 把「已立案」读成「还需再提」正是被消灭的重复）',
  );
  assert.equal(d.pendingAdjudicationCause, null, '决策通道读到了 ⇒ 无未评估拒因');
});

// ── (b) negative control: the draft goal left draft ─────────────────────────────────────────────

test('(b) 负控制: draft GOAL 已离开 draft ⇒ pendingAdjudication null（再说「待裁」就是假陈述）', async () => {
  const root = workspace('left-draft', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry()],
    draftStatus: 'achieved',
  });
  const d = (await collectReadings(root, null)).goalOutcomeDisposition;

  assert.equal(d.action, 'escalate-needs-human', '目标本身仍未达成 ⇒ 本层动作不变');
  assert.equal(d.pendingAdjudication, null, '人已经处置过那条 draft ⇒ 不再说它待裁');
  assert.equal(d.pendingAdjudicationCause, null, '这是「查过、没有待裁」，不是「没读成」');
});

// ── (c) not disposition-routed ⇒ null ───────────────────────────────────────────────────────────

test('(c) 非本读数路由的 accepted 决策不算待裁: 无 subjectGoal / 别的 evidenceKey / 未接受', async () => {
  // An accepted decision with NO subjectGoal in a round whose fact publishes NO reading goal either.
  // Its title names GOAL-918, but title prose is exactly what the AC forbids matching on. (The REAL
  // pre-fix GOAL-922 record carried its reading goal in the same fact — that is arm (h), not this.)
  const noSubject = workspace('no-subject', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry({ subjectGoal: null })],
  });
  assert.equal(
    (await collectReadings(noSubject, null)).goalOutcomeDisposition.pendingAdjudication,
    null,
    '没有记录的 subjectGoal、同一条 fact 也没有读数 goal ⇒ 不是本读数的待裁项（⛔ 从标题里的 GOAL-918 猜）',
  );

  const otherReading = workspace('other-reading', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry({ evidenceKey: 'divergences.AC-968.reason' })],
  });
  assert.equal(
    (await collectReadings(otherReading, null)).goalOutcomeDisposition.pendingAdjudication,
    null,
    '从别的读数路由的决策即使填了 subjectGoal 也不是本读数的待裁项',
  );

  const refused = workspace('refused', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry({ accepted: false, id: null })],
  });
  assert.equal(
    (await collectReadings(refused, null)).goalOutcomeDisposition.pendingAdjudication,
    null,
    '未接受的建议没有落成 draft GOAL ⇒ 不是待裁项',
  );
});

// ── (d) matched by the recorded subjectGoal, never by title prose ───────────────────────────────

test('(d) 只按记录的 subjectGoal 匹配: 标题点名的 draft 不算；标题不点名的仍按字段命中', async () => {
  // Title names the subject goal, but the decision records no subjectGoal ⇒ null.
  const titleOnly = workspace('title-only', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry({ subjectGoal: null })],
    draftTitle: `${SUBJECT_GOAL} 的主指标已被完整评估且读数为负`,
  });
  assert.equal(
    (await collectReadings(titleOnly, null)).goalOutcomeDisposition.pendingAdjudication,
    null,
    '标题里有 GOAL-918 不构成回链（散文换措辞就变新案，正是缺陷）',
  );

  // Title names nothing; the recorded subjectGoal alone matches ⇒ pending.
  const fieldOnly = workspace('field-only', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry()],
    draftTitle: '一个措辞完全不同的待裁定记录',
  });
  assert.deepEqual(
    (await collectReadings(fieldOnly, null)).goalOutcomeDisposition.pendingAdjudication,
    { subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: ROUTED_AT },
    '记录的 subjectGoal 命中即待裁，⛔ 不要求标题出现 goal id',
  );
});

// ── (e) three-valued: unreadable decisions channel is not "nothing pending" ─────────────────────

test('(e) 三态: 决策通道读不懂 ⇒ pending null 但 cause 具名（⛔ 与「查过、无待裁」同形）', async () => {
  // A readable goal-round carrier WITH a disposition: the goal is known, so the decisions-channel's
  // readability is the only thing `pendingAdjudication` depends on.
  const carrier = {
    ok: true,
    records: [{
      ts: '2026-12-19T11:28:50.796Z',
      facts: [{ name: 'goal-ring', value: { goalOutcomeDisposition: negativeDisposition() } }],
    }],
  };
  const unreadable = deriveGoalOutcomeDisposition(carrier, [{ id: SUBJECT_GOAL, status: 'active' }], null);
  assert.equal(unreadable.action, 'escalate-needs-human', '前提：处置本身评估成功');
  assert.equal(unreadable.pendingAdjudication, null);
  assert.equal(unreadable.pendingAdjudicationCause, 'decisions-channel-unreadable', '具名拒因——这条是「没读成」这一态');

  const read = deriveGoalOutcomeDisposition(carrier, [{ id: SUBJECT_GOAL, status: 'active' }], []);
  assert.equal(read.pendingAdjudication, null);
  assert.equal(read.pendingAdjudicationCause, null, '读到了、没有待裁 ⇒ 与「没读成」不同形');
});

test('(e) 判器单独取假: 抽取器只认 accepted + GOAL-id + 记录的 subjectGoal + 本读数的 evidenceKey', () => {
  const round = (decisions) => [{
    ts: ROUTED_AT,
    facts: [{ name: 'meta-driver', value: { decisions } }],
  }];
  assert.deepEqual(
    extractRoutedDispositionDecisions(round([decisionEntry()])),
    [{ draftGoalId: DRAFT_GOAL, subjectGoal: SUBJECT_GOAL, routedAt: ROUTED_AT }],
  );
  assert.deepEqual(extractRoutedDispositionDecisions(round([decisionEntry({ accepted: false })])), [], '未接受不落 GOAL');
  assert.deepEqual(extractRoutedDispositionDecisions(round([decisionEntry({ id: null })])), [], 'id:null 不是 draft GOAL');
  assert.deepEqual(extractRoutedDispositionDecisions(round([decisionEntry({ subjectGoal: 'not-a-goal-id' })])), [], '散文不是 id');
  assert.deepEqual(extractRoutedDispositionDecisions(round([decisionEntry({ evidenceKey: 'syncHealth.notFf' })])), [], '别的读数不是本读数的路由');

  // Several draft decisions for one subject: the LATEST routed one is the one in front of the human.
  const older = { ...decisionEntry({ id: 'GOAL-920' }) };
  const newer = { ...decisionEntry({ id: DRAFT_GOAL }) };
  assert.deepEqual(
    derivePendingAdjudication(SUBJECT_GOAL, extractRoutedDispositionDecisions([
      { ts: '2026-12-18T00:00:00.000Z', facts: [{ value: { decisions: [older] } }] },
      { ts: ROUTED_AT, facts: [{ value: { decisions: [newer] } }] },
    ]), [{ id: 'GOAL-920', status: 'draft' }, { id: DRAFT_GOAL, status: 'draft' }]),
    { subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: ROUTED_AT },
    '多条 draft 决策 ⇒ 报最近路由的那一条',
  );
});

// ── (f) not vacuous: the pending fact moves the digest ─────────────────────────────────────────

test('(f) 非空转: 待裁出现/消失必须改变摘要（否则语义半不被唤醒）', async () => {
  // Same store (draft GOAL present in BOTH) ⇒ the only difference is whether the decision was routed.
  const routed = await collectReadings(workspace('digest-routed', {
    disposition: negativeDisposition(), decisions: [decisionEntry()],
  }), null);
  const notRouted = await collectReadings(workspace('digest-not-routed', {
    disposition: negativeDisposition(), decisions: [],
  }), null);

  assert.deepEqual(readingsDigestPartsForGoalOutcomeDisposition(routed.goalOutcomeDisposition),
    [`goaloutcome:escalate:${SUBJECT_GOAL}:pending:${DRAFT_GOAL}`]);
  assert.deepEqual(readingsDigestPartsForGoalOutcomeDisposition(notRouted.goalOutcomeDisposition),
    [`goaloutcome:escalate:${SUBJECT_GOAL}`]);
  assert.notEqual(readingsDigest(routed), readingsDigest(notRouted),
    '「已立案待裁」与「还没提过」必须被变化检测区分（同一条升级的两种状态）');

  // Re-reading the same carrier yields the same digest (⛔ routedAt/时间不许每轮扰动摘要).
  const again = await collectReadings(workspace('digest-routed-2', {
    disposition: negativeDisposition(), decisions: [decisionEntry()],
  }), null);
  assert.equal(readingsDigest(routed), readingsDigest(again), '同样的待裁读数 ⇒ 同样的摘要');
});

// ── (g) the link cannot be omitted: fileDecisions backfills it from the reading ────────────────

test('(g) 回链不可省: 从本读数路由的决策缺 subjectGoal ⇒ fileDecisions 用读数的 goal 回填', async () => {
  const root = tmpdir('backfill');
  for (const f of ['a.ts', 'b.ts', 'c.ts']) fs.writeFileSync(path.join(root, f), '');
  // A decision the semantic half routed FROM this reading but filed WITHOUT the link (the real GOAL-922
  // shape). Same quality/scope fields a production item carries — otherwise the arm would pin the gate,
  // not the backfill.
  const routedDecision = (over = {}) => ({
    title: '目标级处置的链接字段缺失举例',
    question: '为什么这一条目标级处置不能由机器自行裁定而必须交给人',
    options: '(a) 接受未达成并退役或重定目标 ; (b) 判定该测量无效并重测',
    origin: '退役或重测会改变程序目标，这是人的选择而不是机械判断',
    evidenceKey: 'goalOutcomeDisposition.carrierAction',
    carrier: 'goal',
    scope: 'a.ts,b.ts,c.ts',
    ...over,
  });
  const run = (item, readings) => fileDecisions(root, [item], readings, [], { cap: 2, dryRun: true, at: ROUTED_AT });
  // The FULL disposition reading as `collectReadings` publishes it (the fixture above pins the derived
  // reader; `carrierAction` is what the production reader carries and what the evidence key names).
  const reading = (over = {}) => ({ ...negativeDisposition(), carrierAction: 'escalate-needs-human', ...over });

  // POSITIVE: no subjectGoal in ⇒ the reading's goal out (the link the next round reads).
  const backfilled = await run(routedDecision(), { goalOutcomeDisposition: reading() });
  assert.equal(backfilled[0].accepted, true, `前提：这条决策通过了闸（否则测的不是回填）：${JSON.stringify(backfilled[0])}`);
  assert.equal(backfilled[0].item.subjectGoal, SUBJECT_GOAL,
    '缺省的回链必须由读数补上——⛔ 缺它 extractRoutedDispositionDecisions 会静默跳过，下一轮把「已立案」读成「从未立案」');
  // …and the NEXT round's extractor does link it (the whole point of the field).
  assert.deepEqual(
    extractRoutedDispositionDecisions([{ ts: ROUTED_AT, facts: [{ name: 'meta-driver', value: { decisions: [backfilled[0]] } }] }]),
    [{ draftGoalId: backfilled[0].id, subjectGoal: SUBJECT_GOAL, routedAt: ROUTED_AT }],
    '回填后的载体条目就是下一轮 extract 认得的回链（端到端，⛔ 不只看单个字段）',
  );

  // NEGATIVE CONTROL: a decision routed from ANOTHER reading gets no link (that reading has no
  // "goal being adjudicated" concept; a filled field here would suppress an unrelated escalation).
  const otherReading = await run(routedDecision({ evidenceKey: 'syncHealth.notFf' }),
    { goalOutcomeDisposition: reading(), syncHealth: { notFf: 3 } });
  assert.equal(otherReading[0].accepted, true, `前提：别的读数的决策同样通过了闸：${JSON.stringify(otherReading[0])}`);
  assert.equal(otherReading[0].item.subjectGoal, undefined, '⛔ 别的读数没有「被裁的 goal」——不得回填');

  // An explicitly recorded link is NOT overwritten (the model may be naming a goal other than the
  // last one the reading mentions; the recorded field is authoritative).
  const explicit = await run(routedDecision({ subjectGoal: 'GOAL-777' }), { goalOutcomeDisposition: reading() });
  assert.equal(explicit[0].item.subjectGoal, 'GOAL-777', '已记录且形状合格的 subjectGoal 不被回填覆盖');

  // UNEVALUATED reading ⇒ NO fabricated id (hard rule 3b: an unreadable input must not come out
  // looking like a valid link).
  const noReading = await run(routedDecision(), {
    goalOutcomeDisposition: reading({ evaluated: false, action: 'not-evaluated', cause: 'no-round-record', goal: null, carrierAction: null }),
  });
  assert.equal('subjectGoal' in noReading[0].item, false, '读数没评估出 goal ⇒ ⛔ 不编一个看起来合格的回链');
  const garbageGoal = await run(routedDecision(), {
    goalOutcomeDisposition: reading({ goal: 'not-a-goal-id' }),
  });
  assert.equal('subjectGoal' in garbageGoal[0].item, false, '读数的 goal 不是 GOAL-id 字面形状 ⇒ 同样不补（⛔ 把读不懂的输入凑成合格输出）');
});

// ── (h) reader-side backlink: rounds written BEFORE the (g) backfill are still linked ──────────

test('(h) 读取侧回链: 回填修复之前的立案记录（item 无 subjectGoal，同一条 fact 带读数 goal）读成待裁', async () => {
  // The real GOAL-922 record (written 2026-12-19T11:50:53Z, 8.5h BEFORE the writer-side backfill
  // 7e3ef2b24): accepted, draft GOAL id recorded, no `item.subjectGoal` — but its own round fact
  // carried `goalOutcomeDisposition.goal`. Without the reader-side rebuild this reads exactly like
  // "never filed" and the same recommendation is re-issued every round.
  const preFix = workspace('pre-fix', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry({ subjectGoal: null })],
    decisionGoal: SUBJECT_GOAL,
  });
  const d = (await collectReadings(preFix, null)).goalOutcomeDisposition;
  assert.equal(d.action, 'escalate-needs-human', '前提：处置仍要人（pending 不让升级消失）');
  assert.deepEqual(
    d.pendingAdjudication,
    { subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: ROUTED_AT },
    '回填修复之前立案的记录必须按它自己的读数重建回链（⛔ 把「已立案」读成「从未立案」= 两态同形）',
  );
  assert.equal(d.pendingAdjudicationCause, null, '决策通道读到了 ⇒ 无未评估拒因');

  // NEGATIVE CONTROL: the identical decision in a round whose fact publishes NO reading goal ⇒
  // still not attributed (the rebuild must not degenerate into "everything is pending").
  const noReadingGoal = workspace('pre-fix-no-goal', {
    disposition: negativeDisposition(),
    decisions: [decisionEntry({ subjectGoal: null })],
  });
  assert.equal(
    (await collectReadings(noReadingGoal, null)).goalOutcomeDisposition.pendingAdjudication,
    null,
    '同一条 fact 没有读数 goal ⇒ ⛔ 不得归属（防「什么都算待裁」）',
  );
});

test('(h) 判器单独取假: 回链只从【同一 fact】的读数重建；已记录的 subjectGoal 权威；非 GOAL-id 不凑数', () => {
  const round = (value) => [{ ts: ROUTED_AT, facts: [{ name: 'meta-driver', value }] }];
  const withReadingGoal = (goal) => ({ goalOutcomeDisposition: { goal } });

  assert.deepEqual(
    extractRoutedDispositionDecisions(round({
      ...withReadingGoal(SUBJECT_GOAL), decisions: [decisionEntry({ subjectGoal: null })],
    })),
    [{ draftGoalId: DRAFT_GOAL, subjectGoal: SUBJECT_GOAL, routedAt: ROUTED_AT }],
    '缺 subjectGoal + 同一 fact 带读数 goal ⇒ 重建（这正是 pre-fix 记录的形状）',
  );
  assert.deepEqual(
    extractRoutedDispositionDecisions(round({ decisions: [decisionEntry({ subjectGoal: null })] })),
    [],
    '没有读数 goal ⇒ 不归属（负臂：⛔ 不是「凡 accepted 都算待裁」）',
  );
  assert.deepEqual(
    extractRoutedDispositionDecisions(round({
      ...withReadingGoal('not-a-goal-id'), decisions: [decisionEntry({ subjectGoal: null })],
    })),
    [],
    '读数的 goal 不是 GOAL-id 字面形状 ⇒ 不归属（⛔ 把读不懂的输入凑成合格回链）',
  );
  assert.deepEqual(
    extractRoutedDispositionDecisions(round({
      ...withReadingGoal('GOAL-999'), decisions: [decisionEntry({ subjectGoal: 'GOAL-777' })],
    })),
    [{ draftGoalId: DRAFT_GOAL, subjectGoal: 'GOAL-777', routedAt: ROUTED_AT }],
    '已记录的 subjectGoal 权威，⛔ 不被读数 goal 覆盖',
  );
  assert.deepEqual(
    extractRoutedDispositionDecisions(round({
      ...withReadingGoal(SUBJECT_GOAL), decisions: [decisionEntry({ subjectGoal: null, accepted: false, id: null })],
    })),
    [],
    '读数 goal 不得让一条未接受的建议变成「已立案」',
  );
});
