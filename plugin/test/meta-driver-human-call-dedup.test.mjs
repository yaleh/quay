// @test-group engine
// meta-driver-human-call-dedup.test.mjs — tasks/gap-meta-carriergate
//
// THE DEFECT THIS PINS: `fileDecisions`' needs-human-task branch (carrierGate → renderHumanCallBody →
// createTask) had NO identity dedup, and the task id is derived from a slug of the TITLE. So the same
// human ruling, restated in different words, became a NEW task every time. Measured: one AC-936
// ruling was filed three times (gap-meta-call-ac-936-goal-914, …-needs-a-human-run-goal-request-in,
// …-goal-914-103); all three quote the SAME two contradictory positions verbatim and differ only in
// title wording / evidenceKey depth (`criteria` vs `criteria.AC-936.verdict`).
//
// WHAT IDENTITY IS (and is not): a human call IS "adjudicate between these two written positions",
// so its identity is the (source, quote) set of `conflict` — trimmed, deduped, order-insensitive.
//   ⛔ NOT title/question/options: those are wording, and rewording-is-a-new-task is the defect.
//   ⛔ NOT evidenceKey: it is a reading pointer whose depth changed across the three duplicates.
//   ⛔ NOT a quota/backpressure (人 2026-09-06 rejected rate control): a genuinely different ruling
//      (a different pair of positions) must still file — that arm is here and it files a real task.
//
// FALSIFIABILITY: the rejection arm is paired with a take-false arm on the same input — drop the
// existing open task and the SAME restated decision is accepted. The end-to-end arm goes through the
// REAL `quay-native task create` (QUAY_NATIVE_TASKS_DIR pinned to a temp dir), so "被拒并指明既有
// open 任务的 id" and "真正不同的裁定仍能立案" are both read off the task store on disk, not from a
// mock.
//
// Run: node --test plugin/test/meta-driver-human-call-dedup.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  fileDecisions,
  renderHumanCallBody,
  humanCallIdentity,
  humanCallIdentityFromBody,
  scanOpenHumanCalls,
  HUMAN_CALL_LABEL,
} from '../scripts/meta-driver.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// Two mutually contradictory written positions (each ≥ HUMAN_CALL_MIN_QUOTE_BYTES = 24 UTF-8 bytes).
const QUOTE_SPEC = '语义判据允许留空，这是诚实而非缺陷——但它与下面的要求直接冲突';
const QUOTE_AC = '不存在无判据的活跃验收：每条 active 的 AC 都必须带一条可跑判据';
// A genuinely DIFFERENT conflict (another pair of positions) — these must still file.
const QUOTE_OTHER = '主检出的写守卫禁止把任务 worktree 的一次性证据当作生产读数';
const QUOTE_OTHER2 = '允许 worktree 内的一次性证据，只要它在落地提交之后产生即可';

const readings = { divergences: [], criteria: [], goals: [], metaRecords: [], syncHealth: { notFf: 41 } };

/** Temp workspace: the two conflict sources must really exist (carrierGate verifies quotes with fs). */
function mkRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-carriergate-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
  fs.writeFileSync(path.join(root, 'spec-a.md'), `# spec a\n\n${QUOTE_SPEC}\n`, 'utf8');
  fs.writeFileSync(path.join(root, 'spec-b.md'), `# spec b\n\n${QUOTE_AC}\n`, 'utf8');
  fs.writeFileSync(path.join(root, 'note-c.md'), `# note c\n\n${QUOTE_OTHER}\n${QUOTE_OTHER2}\n`, 'utf8');
  return root;
}

const CONFLICT_AC936 = [
  { source: 'spec-a.md', quote: QUOTE_SPEC },
  { source: 'spec-b.md', quote: QUOTE_AC },
];
const CONFLICT_OTHER = [
  { source: 'note-c.md', quote: QUOTE_OTHER },
  { source: 'note-c.md', quote: QUOTE_OTHER2 },
];

const humanCall = (over = {}) => ({
  title: 'AC-936 的裁定：退出条件要不要停在一个只有人能产生的载体上',
  question: 'AC-936 的退出条件要求主检出里一条只有人能写的终态行，三条路选哪一条，取舍取决于人还没说过的偏好',
  options: '① 人在主检出执行一次 goal request，代价=一次人工动作且完全可逆；② 让 driver 自产请求，代价=证据永久失去取假能力',
  evidenceKey: 'syncHealth.notFf',
  origin: '正确答案取决于希望证据面承担多少真实性，机器无法从读数推出该偏好，硬规则 4 禁止自行设定',
  carrier: 'needs-human-task',
  irreversible: '改写后另一条路径的历史依据被抹掉，且此后无法再分辨真实请求与自产请求',
  touches: 'plugin/scripts/meta-driver.ts',
  conflict: CONFLICT_AC936,
  ...over,
});

/** Write a task file the way the store does (frontmatter + renderer's body). */
function writeHumanCallTask(root, id, item, status = 'needs-human') {
  const body = renderHumanCallBody(item, 41, '2026-12-06T00:00:00Z', id);
  const text = [
    '---',
    `id: ${id}`,
    `title: ${item.title}`,
    `status: ${status}`,
    'labels:',
    `  - ${HUMAN_CALL_LABEL}`,
    '  - meta-driver',
    'parent: null',
    'children: []',
    'extra: {}',
    '---',
    body,
    '',
  ].join('\n');
  fs.writeFileSync(path.join(root, 'tasks', `${id}.md`), text, 'utf8');
}

// ── AC1 (identity half): identity is the conflict set, not the wording ────────────────────────────
test('humanCallIdentity: 同一对既有立场、不同措辞 ⇒ 同一身份；顺序无关；不同引用 ⇒ 不同身份', () => {
  const a = humanCall();
  const restated = humanCall({
    title: 'AC-936 needs a human-run goal request in the main checkout',
    question: '完全不同的问法，但裁的是同一件事：主检出的终态行由谁来写、能不能由 driver 自产',
    options: '① 人工跑一次，代价是一次动作；② 自产，代价是证据取假能力永久消失',
    evidenceKey: 'syncHealth.notFf',
  });
  const idA = humanCallIdentity(a);
  assert.ok(idA, '两段逐字立场必须给得出身份');
  assert.equal(humanCallIdentity(restated), idA, '措辞不同不改变身份（这正是三次立案的形态）');

  // 顺序无关：同一集合换个排列仍是同一次裁定。
  assert.equal(humanCallIdentity({ conflict: [...CONFLICT_AC936].reverse() }), idA);

  // 重复引用同一对不改变身份（集合语义，不是多重集）。
  assert.equal(humanCallIdentity({ conflict: [...CONFLICT_AC936, ...CONFLICT_AC936] }), idA);

  // 真正不同的裁定 ⇒ 不同身份（否则「判重」会退化成「拦住一切」）。
  assert.notEqual(humanCallIdentity({ conflict: CONFLICT_OTHER }), idA);

  // 结构上不是一次裁定（<2 段立场）⇒ null，⛔ 不是空串（空串会与「查过且不同」同形）。
  assert.equal(humanCallIdentity({ conflict: [CONFLICT_AC936[0]] }), null);
  assert.equal(humanCallIdentity({}), null);
});

test('humanCallIdentityFromBody: 从 renderHumanCallBody 读回的引用集合 == 立它时的身份', () => {
  const item = humanCall();
  const body = renderHumanCallBody(item, 41, '2026-12-06T00:00:00Z', 'gap-meta-call-x');
  assert.equal(humanCallIdentityFromBody(body), humanCallIdentity(item));
  // 取假臂：改掉引用原文里的一个字 ⇒ 身份必须变（读者真的在读原文，不是回显别的字段）。
  const tampered = body.replace(QUOTE_SPEC, `${QUOTE_SPEC}（改写）`);
  assert.notEqual(humanCallIdentityFromBody(tampered), humanCallIdentity(item));
});

// ── AC1 (board half): scan sees open meta-human-call tasks, not closed ones ───────────────────────
test('scanOpenHumanCalls: 只收未关闭的 meta-human-call；done 的不构成重复', (t) => {
  const root = mkRoot(t);
  writeHumanCallTask(root, 'gap-meta-call-open', humanCall(), 'needs-human');
  writeHumanCallTask(root, 'gap-meta-call-closed', humanCall(), 'done');
  // 无该标签的普通任务即使正文含引用行也不算（载体标签是扫描面）。
  writeHumanCallTask(root, 'gap-ordinary', humanCall(), 'todo');
  const file = path.join(root, 'tasks', 'gap-ordinary.md');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(`- ${HUMAN_CALL_LABEL}`, '- driver-candidate'), 'utf8');

  const scan = scanOpenHumanCalls(root);
  assert.equal(scan.evaluated, true);
  assert.deepEqual(scan.calls.map((c) => c.id), ['gap-meta-call-open']);
  assert.equal(scan.calls[0].identity, humanCallIdentity(humanCall()));

  // 读不了 tasks/ ⇒ evaluated:false（与「扫过、一条都没有」不同值，硬规则 3b）。
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-carriergate-empty-'));
  t.after(() => fs.rmSync(empty, { recursive: true, force: true }));
  assert.deepEqual(scanOpenHumanCalls(empty), { evaluated: false, calls: [] });
});

// ── AC1 (decision half): the restated decision is rejected naming the open task's id ──────────────
test('fileDecisions: 同一裁定的第二个措辞 ⇒ 拒，理由点名既有 open 任务的 id；去掉它 ⇒ 同一条被接受', async (t) => {
  const root = mkRoot(t);
  writeHumanCallTask(root, 'gap-meta-call-ac-936-goal-914', humanCall(), 'needs-human');

  const restated = humanCall({
    title: 'AC-936 needs a human-run goal request in the main checkout',
    question: '同一件事换个问法：主检出的终态行由谁写入，能不能让 driver 自己产一条请求',
  });
  const r = await fileDecisions(root, [restated], readings, [], { cap: 2, dryRun: true, at: '2026-12-06T00:00:00Z' });
  assert.equal(r[0].accepted, false, '同一裁定的重述必须被拒');
  assert.match(r[0].reason, /^dedup:/);
  assert.match(r[0].reason, /gap-meta-call-ac-936-goal-914/, '拒绝理由必须点名既有 open 任务的 id');

  // 取假臂：同一条输入，只是那条 open 任务不在了 ⇒ 必须被接受。上面那条拒绝确实由它驱动。
  fs.rmSync(path.join(root, 'tasks', 'gap-meta-call-ac-936-goal-914.md'));
  const again = await fileDecisions(root, [restated], readings, [], { cap: 2, dryRun: true, at: '2026-12-06T00:00:00Z' });
  assert.equal(again[0].accepted, true, `没有既有任务时必须放行：${again[0].reason}`);

  // 真正不同的裁定（另一对既有立场）在既有任务还在时也照常立案 —— 身份判重不是配额。
  writeHumanCallTask(root, 'gap-meta-call-ac-936-goal-914', humanCall(), 'needs-human');
  const different = humanCall({ title: '工作树一次性证据能不能替代生产读数', conflict: CONFLICT_OTHER });
  const r2 = await fileDecisions(root, [different], readings, [], { cap: 2, dryRun: true, at: '2026-12-06T00:00:00Z' });
  assert.equal(r2[0].accepted, true, `不同的裁定必须仍能立案：${r2[0].reason}`);
  assert.doesNotMatch(r2[0].reason, /dedup/);
});

// ── AC1 (end-to-end): the real store enforces it — a restatement files nothing, a different one does ──
test('fileDecisions(真落地): 重述的裁定不产生第二个任务文件，真正不同的裁定产生第二个', async (t) => {
  const root = mkRoot(t);
  // createTask 以 root 解析 quay-native 入口 ⇒ 用符号链接把真包目录借给临时根。
  fs.symlinkSync(path.join(repoRoot, 'packages'), path.join(root, 'packages'), 'dir');
  const prev = process.env.QUAY_NATIVE_TASKS_DIR;
  process.env.QUAY_NATIVE_TASKS_DIR = path.join(root, 'tasks');
  const listTasks = () => fs.readdirSync(path.join(root, 'tasks')).filter((f) => f.endsWith('.md')).sort();
  try {
    const first = humanCall({ title: 'AC-936 human ruling carrier probe' });
    const r1 = await fileDecisions(root, [first], readings, [], { cap: 2, dryRun: false, at: '2026-12-06T00:00:00Z' });
    assert.equal(r1[0].accepted, true, `第一条必须真落地：${r1[0].reason}`);
    const idA = r1[0].id;
    assert.deepEqual(listTasks(), [`${idA}.md`], '第一条裁定必须真的写成任务文件');

    // 第二轮（新的一次调用 = 新的扫描快照）：同一裁定的另一种措辞必须被拒，不得新增文件。
    const restated = humanCall({
      title: 'AC-936 needs a human-run goal request in the main checkout',
      question: '换个问法重述同一件事：主检出的终态行由谁写入，能不能让 driver 自产一条',
    });
    const r2 = await fileDecisions(root, [restated], readings, [], { cap: 2, dryRun: false, at: '2026-12-06T00:00:00Z' });
    assert.equal(r2[0].accepted, false);
    assert.match(r2[0].reason, new RegExp(idA), '拒绝理由必须点名既有的那条任务 id');
    assert.deepEqual(listTasks(), [`${idA}.md`], '重述不得留下第二个任务文件');

    // 真正不同的裁定仍然真落地 ⇒ 第二个任务文件出现。
    const different = humanCall({ title: 'worktree one-shot evidence probe', conflict: CONFLICT_OTHER });
    const r3 = await fileDecisions(root, [different], readings, [], { cap: 2, dryRun: false, at: '2026-12-06T00:00:00Z' });
    assert.equal(r3[0].accepted, true, `不同的裁定必须真落地：${r3[0].reason}`);
    assert.equal(listTasks().length, 2, '不同裁定必须产生第二个任务文件');

    // 落盘的那条任务体确实带着 renderer 的引用行，下一轮还能被读回同一身份（读写半边同源）。
    const filedBody = fs.readFileSync(path.join(root, 'tasks', `${idA}.md`), 'utf8');
    assert.equal(humanCallIdentityFromBody(filedBody), humanCallIdentity(first));
  } finally {
    if (prev === undefined) delete process.env.QUAY_NATIVE_TASKS_DIR;
    else process.env.QUAY_NATIVE_TASKS_DIR = prev;
  }
});
