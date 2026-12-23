// @test-group engine
//
// gap-meta-derivependingadjudication — the "already awaiting adjudication" link must live on the
// DRAFT GOAL RECORD, not only in a rotating carrier.
//
// THE DEFECT THIS FILE PINS (measured 2026-12-23T18:42:42Z): `pendingAdjudication` was derived only
// from accepted-decision facts in `.quay/meta-driver-round.jsonl`, whose retained window begins
// 2026-12-19T12:09Z — AFTER GOAL-919 was filed (2026-12-13) and GOAL-922 was routed from an
// 11:31:43Z reading of that same day. Neither draft carries any subject-goal field of its own, so
// both were permanently unlinkable and every round re-derived `escalate-needs-human` for GOAL-918
// with `pendingAdjudication: null`: the same AC-968 recommendation was produced 107 consecutive
// rounds. A link kept only in a rotating carrier makes "already filed" and "never filed" isomorphic
// from the moment the window rolls — hard rule 3b — and no amount of re-measuring can bring it back.
//
// WHAT THIS FILE PINS:
//   (a) POSITIVE: a `status: draft` GOAL record whose OWN frontmatter carries `subjectGoal: <goal>`
//       makes `pendingAdjudication` name that draft **even when the carrier holds no routing round
//       at all** (rotation-proof, git-visible). `routedAt: null` = the routing instant is not in any
//       readable carrier — a real value, not "unknown-but-probably".
//   (b) END-TO-END (not fixture-only): the SAME fact written through the REAL goal-store CLI
//       (`goal write <id> --subject-goal <goal>`) survives the YAML round-trip and is read back by
//       the reading — the writer and the reader agree on one field.
//   (c) NEGATIVE CONTROL, no guessing: a draft GOAL whose TITLE names the goal but whose record
//       carries NO link ⇒ still `null` (⛔ matching by title/prose would manufacture a pending
//       adjudication out of nothing).
//   (d) NEGATIVE CONTROL, no over-reach: a link naming a DIFFERENT goal ⇒ `null`; a link on a record
//       that has LEFT draft ⇒ `null` (a human already adjudicated it).
//   (e) INDEPENDENT OF THE CHANNEL: with the decisions carrier UNREADABLE, the durable link still
//       names the draft — and `pendingAdjudicationCause` still reports the channel's own state, so
//       the two facts stay separately auditable.
//   (f) NOT VACUOUS: the durable-driven pending fact MOVES the reading digest (otherwise the
//       semantic half is never woken to act on it).
//   (g) THE WRITER CARRIES IT: `decisionGoalWriteArgv` emits `--subject-goal` exactly when the
//       decision records a well-formed GOAL id — and the store REFUSES a malformed one, plus refuses
//       the field on a CRITERION record (so a bad link can never look like a good one).
//
// Run: node --test plugin/test/meta-driver-pending-adjudication-durable-link.test.mjs

import { test, after } from 'node:test';
import { assert, fs, os, path, repoRoot, spawnSync, writeGoalFile } from './helpers/goal-driver-harness.mjs';
import {
  GOAL_ROUND_CARRIER_REL,
  ROUND_CARRIER_REL,
  collectReadings,
  decisionGoalWriteArgv,
  deriveGoalOutcomeDisposition,
  derivePendingAdjudication,
  extractRoutedDispositionDecisions,
  readingsDigestPartsForGoalOutcomeDisposition,
} from '../scripts/meta-driver.ts';

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmpdir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `meta-pending-durable-${tag}-`));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────

const SUBJECT_GOAL = 'GOAL-918';
const DRAFT_GOAL = 'GOAL-922';
const OTHER_GOAL = 'GOAL-907';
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
      reason: `goal-level verdict "not-achieved" for ${SUBJECT_GOAL} (carrier window ending ${WINDOW_END})`,
      carrierWindowEnd: WINDOW_END,
    },
    notMet: ['AC-968', 'AC-974', 'AC-975'],
    guardrailViolations: [],
    contradictedAchieved: ['AC-973'],
    carrierWindowEnd: WINDOW_END,
  };
}

/** A goal record with a CONTROLLED title + an optional `subjectGoal` frontmatter line.
 *  `subjectGoal === null` ⇒ the field is ABSENT (the shape every pre-fix draft was filed with). */
function writeGoal(root, { id, title, status, subjectGoal = null }) {
  const lines = ['---', `id: ${id}`, `title: ${title}`, `status: ${status}`, 'kind: goal', 'origin: test fixture'];
  if (subjectGoal !== null) lines.push(`subjectGoal: ${subjectGoal}`);
  lines.push('---', '', '## body', 'x', '');
  fs.writeFileSync(path.join(root, 'goals', `${id}-fixture.md`), lines.join('\n'), 'utf8');
}

/** Drive the REAL goal-store CLI the way the meta driver does (`--store` dialect, bare `goals/`
 *  root — no `.quay/config.yml`), returning `{ status, stdout, stderr }`. */
function goalStoreCli(root, args) {
  const entry = path.join(root, 'packages', 'quay', 'bin', 'quay.ts');
  return spawnSync(
    process.execPath,
    ['--no-warnings', '--experimental-strip-types', entry, 'goal', ...args, '--store', '--root', root],
    { encoding: 'utf8' },
  );
}

/** A workspace `collectReadings` can run against: `goals/` read through the real quay CLI (hence the
 *  `packages` symlink), an OPTIONAL goal-round carrier publishing the disposition, and an OPTIONAL
 *  meta round carrier (absent ⇒ **no routing round exists anywhere**, the rotation case). */
function workspace(tag, {
  goalStatus = 'active', disposition, metaCarrier = null, draftStatus = 'draft',
  draftTitle = `${SUBJECT_GOAL} 的主指标已被完整评估且读数为负`, subjectGoal = null, draftId = DRAFT_GOAL,
} = {}) {
  const root = tmpdir(tag);
  fs.mkdirSync(path.join(root, 'goals'), { recursive: true });
  fs.symlinkSync(path.join(repoRoot, 'packages'), path.join(root, 'packages'));
  writeGoalFile(root, { id: SUBJECT_GOAL, status: goalStatus, kind: 'goal' });
  if (draftStatus !== null) {
    writeGoal(root, { id: draftId, title: draftTitle, status: draftStatus, subjectGoal });
    // AC-first is the store's own write-surface contract (a GOAL in {draft, active} must already be
    // named by ≥1 AC), so a draft filed by the real decision channel always has its paired AC. The
    // fixtures that later write through the CLI need the same pair or they would be refused for an
    // unrelated reason.
    writeGoalFile(root, { id: `AC-${draftId.slice(5)}`, status: 'draft', kind: 'criterion', goal: draftId });
  }
  if (disposition !== undefined) {
    fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
    fs.writeFileSync(
      path.join(root, GOAL_ROUND_CARRIER_REL),
      `${JSON.stringify({
        round: 41,
        run_id: 'durable-link-fixture',
        pid: process.pid,
        ts: '2026-12-19T11:28:50.796Z',
        halted: false,
        facts: [{ name: 'goal-ring', state: 'verified', reason: 'fixture round', value: { goalOutcomeDisposition: disposition } }],
      })}\n`,
      'utf8',
    );
  }
  if (metaCarrier !== null) {
    fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
    fs.writeFileSync(path.join(root, ROUND_CARRIER_REL), metaCarrier, 'utf8');
  }
  return root;
}

// ── (a) positive arm: the record's OWN link, with no routing round anywhere ──────────────────────

test('(a) 正臂: draft GOAL 自带 subjectGoal ⇒ 载体里一条 routing 轮都没有也点名它（轮转免疫）', async () => {
  const root = workspace('durable', { disposition: negativeDisposition(), subjectGoal: SUBJECT_GOAL });
  const readings = await collectReadings(root, null);
  const d = readings.goalOutcomeDisposition;

  assert.equal(d.action, 'escalate-needs-human', '前提：负结论 + goal 仍 active ⇒ 仍要人（pending 不让升级消失）');
  assert.deepEqual(
    d.pendingAdjudication,
    { subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: null },
    '记录自己的持久回链必须足以认出「已立案」——⛔ 载体里没有任何 routing 轮',
  );
  assert.equal(d.pendingAdjudicationCause, null, '决策通道读到了（空表）⇒ 无未评估拒因');
  // The rotation that produced this defect: the carrier is genuinely absent, so the OLD half of the
  // derivation has nothing to offer. Asserting the emptiness keeps the arm from passing for the
  // wrong reason (it would still pass if the fixture silently carried a routing round).
  assert.equal(fs.existsSync(path.join(root, ROUND_CARRIER_REL)), false, '夹具前提：载体文件根本不存在');
});

// ── (b) end-to-end: the real writer, the real store, the real reader ────────────────────────────

test('(b) 端到端: 真 goal-store CLI 写 --subject-goal ⇒ YAML 往返后读数点名该 draft', async () => {
  const root = workspace('cli-write', { disposition: negativeDisposition(), subjectGoal: null });
  const before = (await collectReadings(root, null)).goalOutcomeDisposition;
  assert.equal(before.pendingAdjudication, null, '前提：没有回链时读成 null（下面写的是同一条记录）');

  const w = goalStoreCli(root, ['write', DRAFT_GOAL, '--subject-goal', SUBJECT_GOAL]);
  assert.equal(w.status, 0, `goal write --subject-goal 必须成功: ${w.stderr}`);

  const record = JSON.parse(goalStoreCli(root, ['get', DRAFT_GOAL]).stdout);
  assert.equal(record.subjectGoal, SUBJECT_GOAL, 'store 的读取面必须投影 subjectGoal（写进去只看文件不够）');

  const after2 = (await collectReadings(root, null)).goalOutcomeDisposition;
  assert.deepEqual(
    after2.pendingAdjudication,
    { subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: null },
    '⛔ 写侧与读侧必须认同一个字段——只写在文件里、读侧看不见，就是「已立案」与「从未立案」同形',
  );
});

// ── (c) negative control: no link, no routing record ⇒ null (no prose guessing) ────────────────

test('(c) 负控制: 标题里写着 GOAL-918 但记录没有回链且载体无路由轮 ⇒ null（⛔ 不从标题猜）', async () => {
  const root = workspace('no-link', {
    disposition: negativeDisposition(),
    subjectGoal: null,
    draftTitle: `${SUBJECT_GOAL} 的主指标已被完整评估且读数为负`, // 标题点名，字段缺席
  });
  const d = (await collectReadings(root, null)).goalOutcomeDisposition;
  assert.equal(d.action, 'escalate-needs-human', '前提：处置读数本身仍然要人');
  assert.equal(
    d.pendingAdjudication,
    null,
    '没有记录下来的回链、载体也没有路由轮 ⇒ 不许凭空造出一个待裁项（否则「换个措辞重述」就成了同一次裁定）',
  );
});

// ── (d) negative controls: link to another goal / record left draft ────────────────────────────

test('(d) 负控制: 回链指向别的 goal ⇒ null；回链还在但记录已离开 draft ⇒ null', async () => {
  const otherGoal = workspace('other-goal', { disposition: negativeDisposition(), subjectGoal: OTHER_GOAL });
  assert.equal(
    (await collectReadings(otherGoal, null)).goalOutcomeDisposition.pendingAdjudication,
    null,
    '回链指向 GOAL-907 不能把 GOAL-918 的待裁面点亮',
  );

  const adjudicated = workspace('left-draft', {
    disposition: negativeDisposition(), subjectGoal: SUBJECT_GOAL, draftStatus: 'active',
  });
  assert.equal(
    (await collectReadings(adjudicated, null)).goalOutcomeDisposition.pendingAdjudication,
    null,
    '人已经把它推成 active（= 已裁定）⇒ 再说「待裁」就是假陈述',
  );
});

// ── (e) independent of the decisions channel ───────────────────────────────────────────────────

test('(e) 通道独立: 决策载体读不懂时持久回链仍点名该 draft，且拒因照实报告通道状态', () => {
  const carrier = {
    ok: true,
    records: [{ ts: '2026-12-19T11:28:50.796Z', facts: [{ name: 'goal-ring', value: { goalOutcomeDisposition: negativeDisposition() } }] }],
  };
  const records = [
    { id: SUBJECT_GOAL, status: 'active', kind: 'goal' },
    { id: DRAFT_GOAL, status: 'draft', kind: 'goal', subjectGoal: SUBJECT_GOAL },
  ];
  // `routedDecisions: null` = the decisions channel could NOT be read (the pre-existing three-valued
  // signal). Before the durable link this forced `pendingAdjudication: null` — leaving the two
  // halves of the state isomorphic to "read it, nothing pending" (硬规则 3b).
  const d = deriveGoalOutcomeDisposition(carrier, records, null);
  assert.deepEqual(
    d.pendingAdjudication,
    { subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: null },
    '持久回链的取证路径不经过决策通道 ⇒ 通道读不懂不该让它缺席',
  );
  assert.equal(
    d.pendingAdjudicationCause,
    'decisions-channel-unreadable',
    '通道自己的未评估半边仍然具名（⛔ 不要为了让 pending 好看而抹掉它）',
  );
  // And the SAME channel state with NO link anywhere still reads null — the two arms differ only by
  // the record's field, so the assertion above cannot pass by reading the channel.
  const noLink = deriveGoalOutcomeDisposition(carrier, [records[0], { ...records[1], subjectGoal: undefined }], null);
  assert.equal(noLink.pendingAdjudication, null, '没有回链 + 通道读不懂 ⇒ 没有待裁（这不是「有」的另一种写法）');
});

// ── (f) not vacuous: the durable-driven pending fact moves the digest ──────────────────────────

test('(f) 非空转: 持久回链带来的待裁事实必须改变摘要，否则语义半永不被唤醒', async () => {
  const linked = (await collectReadings(
    workspace('digest-linked', { disposition: negativeDisposition(), subjectGoal: SUBJECT_GOAL }), null,
  )).goalOutcomeDisposition;
  const unlinked = (await collectReadings(
    workspace('digest-unlinked', { disposition: negativeDisposition(), subjectGoal: null }), null,
  )).goalOutcomeDisposition;

  const linkedParts = readingsDigestPartsForGoalOutcomeDisposition(linked);
  const unlinkedParts = readingsDigestPartsForGoalOutcomeDisposition(unlinked);
  assert.notDeepEqual(linkedParts, unlinkedParts, '「已在人面前」与「还没提过」必须是两个不同的摘要 token');
  assert.ok(
    linkedParts.some((p) => p.includes(`:pending:${DRAFT_GOAL}`)),
    `摘要里要出现 pending 那半边，实测 ${JSON.stringify(linkedParts)}`,
  );
});

// ── (g) the writer carries it; the store refuses a malformed link ──────────────────────────────

test('(g) 写侧: 决策带合格回链时 argv 含 --subject-goal；不合格/缺席则不传；store 拒绝坏值', () => {
  const item = {
    title: 't', question: 'q', options: 'a; b', evidenceKey: 'goalOutcomeDisposition.escalation',
    origin: 'why', carrier: 'goal', scope: 'a, b, c',
  };
  const argvOf = (i) => decisionGoalWriteArgv('/nonexistent-root', DRAFT_GOAL, i, 'origin', 'body');
  const flagOf = (argv) => {
    const i = argv.indexOf('--subject-goal');
    return i === -1 ? null : argv[i + 1];
  };
  assert.equal(flagOf(argvOf({ ...item, subjectGoal: SUBJECT_GOAL })), SUBJECT_GOAL, '合格 GOAL id ⇒ 落到 argv');
  assert.equal(flagOf(argvOf(item)), null, '没有回链 ⇒ 不传（⛔ 不凭空补一个）');
  assert.equal(flagOf(argvOf({ ...item, subjectGoal: 'GOAL-918 的主指标为负' })), null, '散文不是 id ⇒ 不传');
  assert.equal(flagOf(argvOf({ ...item, subjectGoal: 'GOAL-xyz' })), null, '非数字 id ⇒ 不传');

  // Store-side refusals (fail-closed, ⛔ silently stored): a malformed link must exit non-zero and
  // write NOTHING, and a CRITERION record cannot carry the field at all.
  const root = workspace('store-refusals', { disposition: negativeDisposition(), subjectGoal: null });
  writeGoalFile(root, { id: 'AC-900', status: 'draft', kind: 'criterion', goal: SUBJECT_GOAL });
  const bad = goalStoreCli(root, ['write', DRAFT_GOAL, '--subject-goal', 'GOAL-918 的主指标为负']);
  assert.notEqual(bad.status, 0, '散文值必须被拒（否则读侧「有回链」与「有垃圾」同形）');
  const onCriterion = goalStoreCli(root, ['write', 'AC-900', '--subject-goal', SUBJECT_GOAL]);
  assert.notEqual(onCriterion.status, 0, 'CRITERION 记录不得带 subjectGoal（它的回链是既有的 goal 字段）');
  const after = JSON.parse(goalStoreCli(root, ['get', DRAFT_GOAL]).stdout);
  assert.equal(after.subjectGoal, undefined, '被拒的写必须什么都没落（⛔ 「拒了但写了一半」）');
});

// ── (h) the pure function's own contract: both halves, deduped, latest wins ────────────────────

test('(h) 纯函数: 两半合并按 draftGoalId 去重；同一 draft 同时有载体路由与记录回链只算一条', () => {
  const records = [
    { id: SUBJECT_GOAL, status: 'active', kind: 'goal' },
    { id: DRAFT_GOAL, status: 'draft', kind: 'goal', subjectGoal: SUBJECT_GOAL },
    { id: 'GOAL-930', status: 'draft', kind: 'goal', subjectGoal: SUBJECT_GOAL },
  ];
  // The carrier knows GOAL-922 (with a routing instant) AND the record declares the same link;
  // GOAL-930 declares the link only on the record (no routing instant anywhere).
  const routed = extractRoutedDispositionDecisions([{
    ts: '2026-12-19T11:50:53.896Z',
    facts: [{ value: { decisions: [{
      accepted: true, id: DRAFT_GOAL,
      item: { subjectGoal: SUBJECT_GOAL, evidenceKey: 'goalOutcomeDisposition.escalation' },
    }] } }],
  }]);
  assert.deepEqual(
    derivePendingAdjudication(SUBJECT_GOAL, routed, records),
    { subjectGoal: SUBJECT_GOAL, draftGoalId: DRAFT_GOAL, routedAt: '2026-12-19T11:50:53.896Z' },
    '同一 (subjectGoal, draft) 只算一条；带路由时刻的那条优先（⛔ 不要用「无时刻」覆盖更可核的那条）',
  );
  // …and when ONLY the record-side links exist, the greatest id wins, with `routedAt: null` — the
  // routing instant is genuinely not in any readable carrier (⛔ not "unknown but probably recent").
  assert.deepEqual(
    derivePendingAdjudication(SUBJECT_GOAL, [], records),
    { subjectGoal: SUBJECT_GOAL, draftGoalId: 'GOAL-930', routedAt: null },
    '两条都只有记录侧回链 ⇒ 取 id 最大的那条，routedAt 如实为 null',
  );
  // A ruling for a goal with neither half ⇒ null (the two-path union must not degenerate into
  // "every draft is pending").
  assert.equal(derivePendingAdjudication('GOAL-999', routed, records), null);
  assert.equal(derivePendingAdjudication(null, routed, records), null, '没有 goal 就没有待裁面');
});
