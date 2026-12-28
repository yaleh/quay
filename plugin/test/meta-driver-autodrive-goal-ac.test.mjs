// @test-group engine
// meta-driver-autodrive-goal-ac.test.mjs — tasks/gap-meta-createautodrivetask
//
// THE DEFECT THIS PINS: `createAutoDriveTask` only passed --title/--labels/--body, so a task the
// meta-driver filed for one AC divergence had NO top-level `goal_ac`. The NEXT round's owner
// reading (`collectGoalAcTasks`) reads exactly that field — so the filed task was structurally
// invisible: `divergences.AC-964.handler` stayed `{kind:"none",state:"absent"}` (="nobody is on
// it") while a ready task for AC-964 was already in flight ⇒ repeat reporting / repeat filing
// cannot converge.
//
// WHAT IS PINNED (two arms, so the criterion can take false in BOTH directions):
//   · AC evidenceKey (`divergences.AC-964.handler`) ⇒ the LANDED task file carries `goal_ac: AC-964`
//     and the next-round reader sees the link (a blanket "write nothing" fails this arm).
//   · non-AC evidenceKey (`syncHealth.notFf`) ⇒ the landed task carries NO `goal_ac`
//     (a blanket "always write some AC" fails this arm).
//   · the derivation itself is an explicit three-state (`null`, never ""/undefined) — hard rule 3b.
//
// The landing arm goes through the REAL `quay-native task create` (QUAY_NATIVE_TASKS_DIR pinned to a
// temp workspace, `packages/` symlinked so createTask resolves its entry), NOT a mock: the question
// is whether the field reaches the FILE, which only the writer can answer.
//
// Run: node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  driveItems,
  goalAcFromEvidenceKey,
  collectGoalAcTasks,
  handlerKindFor,
  attachDivergenceHandlers,
  computeDivergences,
} from '../scripts/meta-driver.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const AC_ID = 'AC-964';
const KEY_AC = `divergences.${AC_ID}.handler`;
const KEY_NON_AC = 'syncHealth.notFf';

/** The reading shape the real round produced for AC-964 (see the task's Finding). */
const readings = {
  divergences: [{
    id: AC_ID, status: 'active', verdict: 'fail', reason: 'criterion fails',
    kind: 'active-but-failing', handler: { kind: 'none', state: 'absent' },
  }],
  criteria: [{ id: AC_ID, status: 'active', verdict: 'fail', criterion: 'false', reason: '' }],
  goals: [],
  metaRecords: [],
  drivers: [],
  syncHealth: { notFf: 41 },
};

// ── gap-meta-goalacfromevidencekey: a POSITIONAL evidenceKey names an AC only through the round ──
// The gate already admits `criteria[23].verdict` (resolveEvidence: business key first, numeric index
// fallback), but the goal_ac projection derived the AC id from the KEY TEXT alone ⇒ the filed task
// carried no link, the next round's goalAcTasks had no row, and the divergence read `absent` again.
// AC-982 is deliberately at index 23 of 24 rows so the position is not also a business key match.
const POSITIONAL_AC = 'AC-982';
const POSITIONAL_INDEX = 23;
const positionalReadings = {
  divergences: [{ id: 'AC-964', status: 'active', verdict: 'fail', kind: 'active-but-failing', handler: { kind: 'none', state: 'absent' } }],
  criteria: Array.from({ length: 24 }, (_, i) => ({
    id: i === POSITIONAL_INDEX ? POSITIONAL_AC : (i === 5 ? 'NOT-AN-AC' : `AC-${2000 + i}`),
    status: 'active',
    verdict: i === POSITIONAL_INDEX ? 'fail' : 'pass',
    criterion: 'x',
    reason: '',
  })),
  goals: [],
  metaRecords: [],
  // `drivers.goal.running` must RESOLVE (so its item is admissible) yet name no AC.
  drivers: [{ kind: 'goal', running: true }],
  syncHealth: { notFf: 0 },
};

/** Temp workspace: `createTask` resolves packages/quay-native under `root`, so lend it the real
 *  packages dir; the STORE writes into root/tasks via the env seam (same seam the tests in
 *  meta-driver-human-call-dedup.test.mjs use). */
function mkRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-autodrive-goalac-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
  fs.symlinkSync(path.join(repoRoot, 'packages'), path.join(root, 'packages'), 'dir');
  return root;
}

const autoDriveItem = (over = {}) => ({
  title: `修复 ${AC_ID} 判据恒失败`,
  problem: '该 AC 的判据恒失败而没人管',
  evidenceKey: KEY_AC,
  mechanismKeyword: 'zzz-no-such-autodrive-goal-ac-keyword',
  criterion: 'node --test plugin/test/meta-driver-autodrive-goal-ac.test.mjs',
  expect: 'exit 0',
  touches: 'plugin/scripts/meta-driver.ts',
  ...over,
});

/** Run one real (non-dry) filing round with the tasks store pinned to `root/tasks`. */
async function fileWith(root, item, t, roundReadings = readings) {
  const prev = process.env.QUAY_NATIVE_TASKS_DIR;
  process.env.QUAY_NATIVE_TASKS_DIR = path.join(root, 'tasks');
  t.after(() => {
    if (prev === undefined) delete process.env.QUAY_NATIVE_TASKS_DIR;
    else process.env.QUAY_NATIVE_TASKS_DIR = prev;
  });
  const r = await driveItems(root, [item], roundReadings, { cap: 1, dryRun: false, at: '2026-12-11T13:40:22Z' });
  assert.equal(r[0].accepted, true, `立案必须真的发生：${r[0].reason}`);
  assert.ok(r[0].id, '接受的条目必须带 id');
  const file = path.join(root, 'tasks', `${r[0].id}.md`);
  assert.ok(fs.existsSync(file), `任务文件必须真的落盘：${file}`);
  return { id: r[0].id, text: fs.readFileSync(file, 'utf8') };
}

/** Read the top-level frontmatter block the way the reader does (no YAML lib needed for one key). */
function frontmatterOf(text) {
  const end = text.startsWith('---') ? text.indexOf('\n---', 3) : -1;
  return end > 0 ? text.slice(3, end) : '';
}

// ── the derivation is an explicit three-state (⛔ null ≠ "") ─────────────────────────────────────
test('goalAcFromEvidenceKey: AC-keyed 路径 ⇒ AC id；非 AC 路径 ⇒ null；形似但非 AC ⇒ null', () => {
  assert.equal(goalAcFromEvidenceKey(KEY_AC), AC_ID, '生产读数的原始 key 必须给出 AC id');
  assert.equal(goalAcFromEvidenceKey(`criteria.${AC_ID}.verdict`), AC_ID, '同族 criteria.<AC>.* 同样点名这条 AC');
  assert.equal(goalAcFromEvidenceKey(`criteria.${AC_ID}`), AC_ID, '整条对象引用（两段）也点名同一条 AC');

  // 非 AC：没有 AC 可写 ⇒ null（调用方据此不写 goal_ac，⛔ 不臆造）
  assert.equal(goalAcFromEvidenceKey(KEY_NON_AC), null);
  assert.equal(goalAcFromEvidenceKey('drivers.goal.running'), null);
  assert.equal(goalAcFromEvidenceKey('goals.GOAL-002.status'), null);
  assert.equal(goalAcFromEvidenceKey(''), null);

  // 形似但不在 AC 索引数组里 ⇒ null（写上去就是把任务挂到别人的 AC 上）
  assert.equal(goalAcFromEvidenceKey('metaRecords.AC-7.status'), null);
  assert.equal(goalAcFromEvidenceKey('divergences.not-an-ac.handler'), null);
});

// ── AC1 (take-true arm): the landed task carries goal_ac AND the next-round reader sees it ──────
test('AC1: evidenceKey 指向 divergence AC ⇒ 落盘任务携带 goal_ac: <该 AC>，下一轮读数可见在办 owner', async (t) => {
  const root = mkRoot(t);
  const { id, text } = await fileWith(root, autoDriveItem(), t);

  assert.match(frontmatterOf(text), new RegExp(`^goal_ac:\\s*["']?${AC_ID}["']?\\s*$`, 'm'),
    `落盘任务的顶层 frontmatter 必须携带 goal_ac: ${AC_ID}`);

  // 缺陷本体：下一轮的 owner 读数（Finding 点名的消费面）必须看得见这条在办任务。
  const links = collectGoalAcTasks(root);
  assert.equal(links.evaluated, true, '链接读数必须可评估');
  const link = links.links.find((l) => l.ac === AC_ID);
  assert.ok(link, `collectGoalAcTasks 必须读到 AC ${AC_ID} 的链接，实读：${JSON.stringify(links.links)}`);
  assert.equal(link.taskId, id);
  assert.ok(['todo', 'ready'].includes(link.status), `落盘任务必须处于在办态，实读 status=${link.status}`);

  // 处理者路由：同一条偏离不再读成「没人管」。
  const routed = handlerKindFor(readings.divergences[0], links.links);
  assert.deepEqual(routed, { kind: 'worker', taskId: id },
    '有 goal_ac 链接的在办任务必须把处理者升级为 worker 并点名任务 id');
});

// ── AC1 (take-false arm): a non-AC evidenceKey must NOT write goal_ac ───────────────────────────
test('AC1 取假臂: 非 AC 的 evidenceKey ⇒ 落盘任务不带 goal_ac（⛔ 不臆造链接）', async (t) => {
  const root = mkRoot(t);
  const { id, text } = await fileWith(root, autoDriveItem({ evidenceKey: KEY_NON_AC }), t);

  assert.doesNotMatch(frontmatterOf(text), /^goal_ac:/m,
    '非 AC 的 evidenceKey 不得写 goal_ac（否则这条任务会假装拥有一条 AC）');

  const links = collectGoalAcTasks(root);
  assert.equal(links.evaluated, true);
  assert.equal(links.links.find((l) => l.taskId === id), undefined, '该任务不得出现在 AC→任务链接读数里');
});

// ── read/write halves are the same shape: what the writer writes is what the reader parses ─────
test('AC1 读写同源: 同一 AC 的两条 autoDrive 任务都能被同一读取面认出（链接不止第一条）', async (t) => {
  const root = mkRoot(t);
  const first = await fileWith(root, autoDriveItem(), t);
  const second = await fileWith(root, autoDriveItem({ mechanismKeyword: 'zzz-no-such-autodrive-goal-ac-keyword-b' }), t);
  assert.notEqual(first.id, second.id, '两次立案必须是两条不同任务');

  const links = collectGoalAcTasks(root);
  const acLinks = links.links.filter((l) => l.ac === AC_ID).map((l) => l.taskId).sort();
  assert.deepEqual(acLinks, [first.id, second.id].sort(), '两条落盘任务都必须被读数看见');
});

// ── gap-meta-goalacfromevidencekey: POSITIONAL evidenceKey ⇒ the AC is resolved from the round ──
test('AC1(位置型 key): criteria[23] 处的 AC-982 ⇒ 落盘任务携带 goal_ac: AC-982', async (t) => {
  // The derivation alone: the key text names no AC — only the round's criteria[23] does.
  assert.equal(goalAcFromEvidenceKey('criteria[23].verdict', positionalReadings), POSITIONAL_AC,
    '位置型 key 必须从本轮读数解析出它点名的 AC');
  assert.equal(goalAcFromEvidenceKey('criteria[23].verdict'), null,
    '没有读数 ⇒ 位置解析不出 ⇒ 未点名（⛔ 不臆造）');
  assert.equal(goalAcFromEvidenceKey('criteria[99].verdict', positionalReadings), null,
    '越界下标 ⇒ 未点名（⛔ 不把越界当有 AC）');
  assert.equal(goalAcFromEvidenceKey('criteria[5].verdict', positionalReadings), null,
    '解析到的行不是 AC id ⇒ null（⛔ 不写一个假链接）');

  const root = mkRoot(t);
  const { id, text } = await fileWith(
    root,
    autoDriveItem({ evidenceKey: 'criteria[23].verdict', mechanismKeyword: 'zzz-no-such-positional-goal-ac-keyword' }),
    t,
    positionalReadings,
  );
  assert.match(frontmatterOf(text), new RegExp(`^goal_ac:\\s*["']?${POSITIONAL_AC}["']?\\s*$`, 'm'),
    `位置型 evidenceKey 立案必须携带 goal_ac: ${POSITIONAL_AC}`);

  // 缺陷本体：下一轮的 owner 读数必须看见这条任务，处理者不再读成「没人管」。
  const links = collectGoalAcTasks(root);
  assert.equal(links.evaluated, true);
  const link = links.links.find((l) => l.ac === POSITIONAL_AC);
  assert.ok(link, `collectGoalAcTasks 必须读到 AC ${POSITIONAL_AC} 的链接，实读：${JSON.stringify(links.links)}`);
  assert.equal(link.taskId, id);
});

test('AC1(位置型 key 取假臂): 点名不到任何 AC 的 key ⇒ 落盘任务不带 goal_ac', async (t) => {
  const root = mkRoot(t);
  const { id, text } = await fileWith(
    root,
    autoDriveItem({ evidenceKey: 'drivers.goal.running', mechanismKeyword: 'zzz-no-such-driver-goal-ac-keyword' }),
    t,
    positionalReadings,
  );
  assert.doesNotMatch(frontmatterOf(text), /^goal_ac:/m,
    'drivers.goal.running 不点名任何 AC ⇒ 不得写 goal_ac');
  const links = collectGoalAcTasks(root);
  assert.equal(links.evaluated, true);
  assert.equal(links.links.find((l) => l.taskId === id), undefined, '该任务不得出现在 AC→任务链接读数里');
});

// ── gap-meta-goalacfromevidencekey-2: a BARE-ARRAY evidenceKey names an AC only through the TITLE ──
// The gate admits `divergences` (evidenceKeySegments ⇒ one segment ⇒ resolveEvidence returns the whole
// array), but `parts.length < 2` short-circuited the projection ⇒ the filed task carried no `goal_ac`
// ⇒ the next round's owner reading reported `absent` while the fix was queued.
// The AC id can only come from the item title, and ONLY when the title names exactly one distinct AC
// (0 or ≥2 ⇒ null — never a guess: a wrong link is worse than no link).
test('AC1(裸数组名): key 只引用整个数组 ⇒ AC id 取自条目标题的唯一 AC id', () => {
  // 生产读数里的原始形态：evidenceKey 是裸数组名，标题点名一条 AC。
  assert.equal(goalAcFromEvidenceKey('divergences', positionalReadings, '修复 AC-964 判据恒失败'), 'AC-964',
    '裸数组名 + 标题唯一点名一条 AC ⇒ 必须给出该 AC id');
  assert.equal(goalAcFromEvidenceKey('criteria', positionalReadings, `排查 ${POSITIONAL_AC}`), POSITIONAL_AC,
    'criteria 同样是 AC-keyed 数组，裸名走同一条路径');
  assert.equal(goalAcFromEvidenceKey('divergences', positionalReadings, 'AC-964 与 AC-964 是同一个 id'), 'AC-964',
    '标题里重复出现同一个 id 只算【一条】AC（去重后唯一 ⇒ 可以写）');

  // 0 条：标题没点名任何 AC ⇒ 未点名（⛔ 不臆造）
  assert.equal(goalAcFromEvidenceKey('divergences', positionalReadings, '修复一个没有编号的问题'), null,
    '标题不点名 AC ⇒ null');
  assert.equal(goalAcFromEvidenceKey('divergences', positionalReadings), null,
    '没有标题 ⇒ 未点名（⛔ 不臆造）');

  // ≥2 条不同 id：标题同时点了两条 AC ⇒ 不知道是哪条 ⇒ null（⛔ 不猜）
  assert.equal(goalAcFromEvidenceKey('divergences', positionalReadings, 'AC-964 与 AC-982 都有问题'), null,
    '标题点名 ≥2 条不同 AC ⇒ null（猜一条就是把任务挂到别人的 AC 上）');

  // 非 AC-keyed 的裸数组名：即便标题点名了 AC，该数组也不是「这条 AC」——与两段路径同一条纪律。
  assert.equal(goalAcFromEvidenceKey('metaRecords', positionalReadings, '修复 AC-964'), null,
    'metaRecords 不是 AC-keyed 数组 ⇒ 裸名不派生 AC');
  assert.equal(goalAcFromEvidenceKey('syncHealth', positionalReadings, '修复 AC-964'), null,
    'syncHealth 不是数组 ⇒ 裸名不派生 AC');
  assert.equal(goalAcFromEvidenceKey('', positionalReadings, '修复 AC-964'), null,
    '空 key 读不懂 ⇒ null（即便标题点名了一条 AC）');
});

test('AC1(裸数组名 落地臂): 裸数组名立案 ⇒ 落盘任务携带 goal_ac 且下一轮 owner 读数看得见', async (t) => {
  const root = mkRoot(t);
  const { id, text } = await fileWith(
    root,
    autoDriveItem({ evidenceKey: 'divergences', mechanismKeyword: 'zzz-no-such-bare-array-goal-ac-keyword' }),
    t,
    positionalReadings,
  );
  assert.match(frontmatterOf(text), new RegExp(`^goal_ac:\\s*["']?${AC_ID}["']?\\s*$`, 'm'),
    `裸数组名立案必须携带 goal_ac: ${AC_ID}（来自条目标题）`);

  const links = collectGoalAcTasks(root);
  assert.equal(links.evaluated, true);
  const link = links.links.find((l) => l.ac === AC_ID);
  assert.ok(link, `collectGoalAcTasks 必须读到 AC ${AC_ID} 的链接，实读：${JSON.stringify(links.links)}`);
  assert.equal(link.taskId, id);
  assert.ok(['todo', 'ready'].includes(link.status), `落盘任务必须处于在办态，实读 status=${link.status}`);
});

test('AC1(裸数组名 取假臂): 标题点名 ≥2 条 AC ⇒ 落盘任务不带 goal_ac（⛔ 不猜）', async (t) => {
  const root = mkRoot(t);
  const { id, text } = await fileWith(
    root,
    autoDriveItem({
      evidenceKey: 'divergences',
      title: `修复 AC-964 与 AC-982 的共享缺陷`,
      mechanismKeyword: 'zzz-no-such-bare-array-ambiguous-goal-ac-keyword',
    }),
    t,
    positionalReadings,
  );
  assert.doesNotMatch(frontmatterOf(text), /^goal_ac:/m,
    '标题点名两条 AC ⇒ 不得写 goal_ac（写哪一条都是猜）');
  const links = collectGoalAcTasks(root);
  assert.equal(links.evaluated, true);
  assert.equal(links.links.find((l) => l.taskId === id), undefined, '该任务不得出现在 AC→任务链接读数里');
});

// ── gap-meta-parkedapplies: 静态-none 的 kind 也读【在办】链接 ────────────────────────────────────
// THE DEFECT THIS PINS: `handlerKindFor` computed the live `todo`/`ready` link set but returned it only
// for `active-but-failing`; the statically-`none` kinds fell through to `absent` unless a `needs-human`
// carrier or a draft-GOAL adjudication existed. Measured 2026-12-28: AC-1090/1091/1092 each read
// `handler.state: absent` ("nobody owns this") while three live carriers with `goal_ac:` on exactly
// those ACs sat in the store — a reading that invites duplicate repair filings and hides real
// ownership. The fix reuses the SAME `live` predicate (`status ∈ todo/ready ∧ parked !== true`) — no
// parallel mechanism.
//
// BOTH arms are pinned, so the criterion can take false in BOTH directions:
//   · a live, unparked carrier ⇒ the handler NAMES it (`taskId`);            (blanket "none" fails)
//   · no live link, or a body-PARKED carrier, or another AC's carrier ⇒ still unowned (blanket
//     "worker"/"parked" fails — `absent` must remain reachable for a genuinely orphaned AC).
test('handlerKindFor(achieved-but-failing): 在办未 PARKED 的载体 ⇒ 具名；无链接/PARKED ⇒ 仍无人认领', () => {
  const af = (id = 'AC-1090') => ({ id, kind: 'achieved-but-failing', status: 'achieved', verdict: 'fail', reason: 'exit 1' });
  const on = [{ kind: 'worker', running: true, staleSecs: 5 }];
  const link = (ac, taskId, status, parked = false) => ({ ac, taskId, status, blockingDeps: [], parked });
  const routed = (links, id = 'AC-1090') => attachDivergenceHandlers([af(id)], on, links)[0].handler;

  // ① 正臂（Finding 的形态）：ready、带 goal_ac、未 PARKED ⇒ worker/healthy + 具名 taskId。
  assert.deepEqual(routed([link('AC-1090', 'carrier-live', 'ready')]),
    { kind: 'worker', state: 'healthy', taskId: 'carrier-live' },
    '一条 ready 的在办载体正在落地这条 AC 的工作 ⇒ handler ⛔ 不得报「没人管」');
  // ② todo 同样是在办（flow interval），不是「没人管」。
  assert.deepEqual(routed([link('AC-1090', 'carrier-todo', 'todo')]),
    { kind: 'worker', state: 'healthy', taskId: 'carrier-todo' });
  // ③ 取假臂：无该 AC 的链接 ⇒ 仍 none/absent（「升级」必须由一个读到的正向事实支撑）。
  assert.deepEqual(routed([link('AC-9999', 'carrier-other', 'ready')]), { kind: 'none', state: 'absent' });
  assert.deepEqual(routed([]), { kind: 'none', state: 'absent' });
  // ④ 取假臂：body-PARKED 的载体仍在 ready，但已被派发池排除 ⇒ ⛔ 不得被点名（它不会落地）。
  assert.deepEqual(routed([link('AC-1090', 'carrier-parked', 'ready', true)]),
    { kind: 'none', state: 'absent' }, 'body-PARKED 载体不是 dispatcher，⛔ 不得具名');
  // ⑤ 取假臂：done/superseded 是结束态 ⇒ 不再是在办处理者。
  assert.deepEqual(routed([link('AC-1090', 'carrier-done', 'done')]), { kind: 'none', state: 'absent' });
  // ⑥ 同一份读数里有在办载体与 needs-human 载体 ⇒ 在办者优先（与 active-but-failing 同序）。
  assert.deepEqual(routed([link('AC-1090', 'carrier-park', 'needs-human'), link('AC-1090', 'carrier-live', 'todo')]),
    { kind: 'worker', state: 'healthy', taskId: 'carrier-live' });
  // ⑦ `handlerKindFor` 的直接面（AC 判据用的就是它）：taskId 必须被具名。
  assert.equal(handlerKindFor(af(), [link('AC-1090', 'carrier-live', 'ready')]).taskId, 'carrier-live');
  assert.equal(handlerKindFor(af('AC-9999'), [link('AC-1090', 'carrier-live', 'ready')]).taskId, null);
  assert.equal(handlerKindFor(af(), [link('AC-1090', 'carrier-parked', 'ready', true)]).taskId, null);
  // ⑧ 未提供链接读数（undefined）⇒ 静态映射照旧（旧调用方行为不变）。
  assert.deepEqual(handlerKindFor(af(), undefined), { kind: 'none', taskId: null });
});

// 端到端：链接不是手工构造的，而是从真实 `tasks/*.md` 的 `goal_ac` + body `**PARKED**` 读出来的。
test('collectGoalAcTasks + handler: 真实 ready 载体 ⇒ 具名；真实 body-PARKED 载体 ⇒ 仍 absent', (t) => {
  const root = mkRoot(t);
  const write = (name, text) => fs.writeFileSync(path.join(root, 'tasks', name), text, 'utf8');
  write('t-live.md', '---\nid: t-live\nstatus: ready\ngoal_ac: AC-AF\n---\n## 背景\nordinary carrier\n');
  write('t-parked.md', '---\nid: t-parked\nstatus: ready\ngoal_ac: AC-PARK\n---\n## 背景\n**PARKED** waiting on an upstream ruling\n');
  const links = collectGoalAcTasks(root);
  assert.equal(links.evaluated, true, '任务目录可读 ⇒ evaluated:true');
  assert.equal(links.links.find((l) => l.taskId === 't-parked').parked, true,
    '前提：body `**PARKED**` 必须被链接读数看见（否则本测试的取假臂测的是别的东西）');
  const routed = attachDivergenceHandlers(
    computeDivergences([
      { id: 'AC-AF', title: null, goal: 'GOAL-X', status: 'achieved', criterion: 'false', verdict: 'fail', reason: 'exit 1' },
      { id: 'AC-PARK', title: null, goal: 'GOAL-X', status: 'achieved', criterion: 'false', verdict: 'fail', reason: 'exit 1' },
      { id: 'AC-ORPHAN', title: null, goal: 'GOAL-X', status: 'achieved', criterion: 'false', verdict: 'fail', reason: 'exit 1' },
    ]),
    [{ kind: 'worker', running: true, staleSecs: 5 }],
    links.links,
  );
  assert.deepEqual(routed[0].handler, { kind: 'worker', state: 'healthy', taskId: 't-live' },
    '真实 ready 载体必须被 handler 具名（AC-1090/1091/1092 的形态）');
  assert.deepEqual(routed[1].handler, { kind: 'none', state: 'absent' },
    'body-PARKED 载体已被派发池排除 ⇒ ⛔ 不得被说成在办 worker');
  assert.deepEqual(routed[2].handler, { kind: 'none', state: 'absent' },
    '负控制：真正没有任何载体的 AC 仍必须读成「没人管」（absent 不得变成不可达取值）');
});
