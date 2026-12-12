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
  // ── gap-meta-incremental-finding-fingerprint：finding fingerprint/增量扫描 ──
  FINDING_FP_VERSION,
  FINDING_WATERMARK_FORMAT,
  META_FINDING_WATERMARK_REL,
  normalizeFindingText,
  findingFingerprint,
  scanFindingsIncremental,
  finalizeFindingWatermark,
  readFindingWatermark,
  writeFindingWatermark,
  findingsFromProbeOutput,
  replayIncrementalFindings,
  replayThreeRoundDemo,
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

// ══════════════════════════════════════════════════════════════════════════════════════════════════
// gap-meta-incremental-finding-fingerprint — finding fingerprint / watermark / 增量扫描
//
// THE DEFECT THIS PINS: meta-driver 每轮把同一批 finding 重新过闸/重新立案。真实语料实测（本文件落地时
// `.quay/meta-driver-round.jsonl` 的 354 条 meta 轮）：335 条 interpretation 只落在 35 个 (AC id, 判定类)
// 主体上，24 条 autoDrive 落在 22 个机制词上。两个极端都必须被挡住：
//   (a) 只按 (id,kind) 判重 ⇒ 证据真变了（verdict/status/reason 变）也被吞掉；
//   (b) 只按散文哈希判重 ⇒ 每轮换一种讲法就是「新 finding」，实测 335/335 全不重复 ⇒ 等于没做。
// 故身份拆成 fingerprint（主体）+ revision（材料证据）：同 fp 同 revision 才是重复；同 fp 新 revision
// 必须当新事实处理（evidence-change）。再加两条生产上必须可判的臂：规则版本变化要**显式 rebase**
// （⛔ 不静默沿用旧 fingerprint），watermark 损坏/丢失要退回全量扫描并点名原因（⛔ 不与「没有历史」同形）。
// ══════════════════════════════════════════════════════════════════════════════════════════════════

/** A finding whose subject/evidence we control. */
const mkFinding = (subject, evidence, kind = 'interpretation', index = 0) => ({ kind, index, subject, evidence });

/** Empty watermark (first enable). */
const WM_MISSING = { state: 'missing', reason: 'test: first enable' };

/** Temp root holding a real watermark carrier. */
function wmRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-incremental-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function seedWatermark(root, entries, fpVersion = FINDING_FP_VERSION) {
  const w = writeFindingWatermark(root, {
    format: FINDING_WATERMARK_FORMAT,
    fpVersion,
    updatedAt: '2026-12-12T00:00:00Z',
    round: 1,
    rebase: null,
    entries,
  });
  assert.equal(w.ok, true, w.reason);
}

/** Entry as the scanner would have written it (fpLength must match the scan's, or the short-fp
 *  collision check would compare two different display lengths). */
function entryFor(finding, outcome, revision = findingFingerprint(finding).revision, fpLength) {
  const id = findingFingerprint(finding, fpLength);
  return {
    fp: id.fp, digest: id.digest, subject: finding.subject, revisions: [revision],
    firstSeenRound: 1, lastSeenRound: 1, seen: 1, outcome,
  };
}

// ── 规范化：噪声被掩掉、材料差异保留（这条判据必须能取假，见下两臂）────────────────────────────
test('normalizeFindingText: 掩时间戳/轮号/带单位计数，⛔ 不掩 exit code 与 AC id（材料差异必须留）', () => {
  const a = normalizeFindingText('AC-935 waited 30.3 days; round 12; 2026-12-06T01:02:03Z; exit 3');
  const b = normalizeFindingText('AC-935 waited 31.2 days; round 13; 2026-12-07T09:00:00Z; exit 3');
  assert.equal(a, b, '只变噪声（天数/轮号/时间戳）⇒ 规范化后相同');
  // 取假臂：材料差异必须留下痕迹。
  assert.notEqual(
    normalizeFindingText('acceptance failed (exit 1) — no ledger'),
    normalizeFindingText('acceptance failed (exit 3) — goal next NOT-EVALUATED'),
    'exit code / cause 变了 ⇒ 规范化后必须不同（否则「去重」会吞掉真实的新事实）',
  );
  // AC id 里的数字不是噪声（lookbehind 排除 `-` 前缀）。
  assert.notEqual(normalizeFindingText('blocked by AC-935'), normalizeFindingText('blocked by AC-936'));
});

// ── fingerprint 与 revision 是两半 ────────────────────────────────────────────────────────────────
test('findingFingerprint: 同主体同证据 ⇒ 同 fp 同 revision；同主体新证据 ⇒ 同 fp 新 revision', () => {
  const a = mkFinding('AC-935|not-evaluated', { status: 'achieved', verdict: 'not-evaluated', reason: 'x 30.3 days' });
  const restated = mkFinding('AC-935|not-evaluated', { status: 'achieved', verdict: 'not-evaluated', reason: 'x 31.2 days' });
  const changed = mkFinding('AC-935|not-evaluated', { status: 'active', verdict: 'fail', reason: 'x 31.2 days' });
  const ia = findingFingerprint(a);
  const ir = findingFingerprint(restated);
  const ic = findingFingerprint(changed);
  assert.equal(ir.fp, ia.fp, '主体不变 ⇒ fingerprint 不变（数字噪声不制造新身份）');
  assert.equal(ir.revision, ia.revision, '只有噪声变化 ⇒ revision 不变');
  assert.equal(ic.fp, ia.fp, '同一主体的证据变化仍是同一 finding');
  assert.notEqual(ic.revision, ia.revision, 'verdict 变了 ⇒ 必须生成新 revision（⛔ 不把新事实去重掉）');
  // 不同主体 ⇒ 不同 fp（否则判重退化成拦一切）。
  assert.notEqual(findingFingerprint(mkFinding('AC-936|not-evaluated', { status: 'x' })).fp, ia.fp);
});

// ── AC1-arm: duplicate ───────────────────────────────────────────────────────────────────────────
test('scanFindingsIncremental(duplicate): 同 fp + 同 revision 且上次结局可沿用 ⇒ duplicate，不重跑', () => {
  const root = wmRoot(null ?? { after: () => {} });
  const f = mkFinding('AC-935|not-evaluated', { status: 'achieved', verdict: 'not-evaluated', reason: 'waited 30.3 days' });
  seedWatermark(root, { [findingFingerprint(f).digest]: entryFor(f, { status: 'recorded', id: null, carrier: null, reasonClass: null }) });
  const scan = scanFindingsIncremental([f], readFindingWatermark(root), { root, round: 2 });
  assert.equal(scan.watermark, 'ok');
  assert.equal(scan.rebase, null, '版本一致 + 载体可读 ⇒ 不 rebase');
  assert.equal(scan.entries[0].outcome, 'duplicate');
  assert.equal(scan.counts.duplicate, 1);
  assert.match(scan.entries[0].reason, /不重跑/);
});

// ── AC1-arm: evidence-change ─────────────────────────────────────────────────────────────────────
test('scanFindingsIncremental(evidence-change): 同 fp 新 revision ⇒ 必须重跑（⛔ 不因主体见过而吞）', () => {
  const root = wmRoot(null ?? { after: () => {} });
  const before = mkFinding('AC-935|not-evaluated', { status: 'achieved', verdict: 'not-evaluated', reason: 'waited 30.3 days' });
  const after = mkFinding('AC-935|not-evaluated', { status: 'active', verdict: 'fail', reason: 'waited 31.2 days' });
  seedWatermark(root, { [findingFingerprint(before).digest]: entryFor(before, { status: 'recorded', id: null, carrier: null, reasonClass: null }) });
  const scan = scanFindingsIncremental([after], readFindingWatermark(root), { root, round: 2 });
  assert.equal(scan.entries[0].outcome, 'evidence-change');
  assert.equal(scan.counts.duplicate, 0, '新证据不得被当成重复');
  const next = finalizeFindingWatermark(scan, () => ({ status: 'recorded', id: null, carrier: null, reasonClass: null }), { round: 2, at: '2026-12-12T01:00:00Z' });
  assert.equal(next.entries[findingFingerprint(after).digest].revisions.length, 2, 'revision 历史必须留下两版（可审计）');
});

// ── AC1-arm: rule-version ────────────────────────────────────────────────────────────────────────
test('scanFindingsIncremental(rule-version): 载体版本 ≠ 当前版本 ⇒ 显式 rebase，条目一律重扫', () => {
  const root = wmRoot(null ?? { after: () => {} });
  const f = mkFinding('AC-935|not-evaluated', { status: 'achieved' });
  seedWatermark(root, { [findingFingerprint(f).digest]: entryFor(f, { status: 'recorded', id: null, carrier: null, reasonClass: null }) }, FINDING_FP_VERSION + 1);
  const scan = scanFindingsIncremental([f], readFindingWatermark(root), { root, round: 2 });
  assert.equal(scan.watermark, 'ok');
  assert.deepEqual(scan.rebase && { from: scan.rebase.from, to: scan.rebase.to, reason: scan.rebase.reason },
    { from: FINDING_FP_VERSION + 1, to: FINDING_FP_VERSION, reason: 'fingerprint-version-changed' },
    '版本变化必须显式 rebase（⛔ 静默沿用旧规则的 fingerprint）');
  assert.equal(scan.entries[0].outcome, 'rule-version-rebase', '见过的条目也必须重扫，独立于 new/duplicate 之外的取值');
  assert.equal(scan.counts.duplicate, 0);
});

// ── AC1-arm + AC3: corrupt / missing watermark ───────────────────────────────────────────────────
test('scanFindingsIncremental(corrupt-watermark): 损坏 ⇒ 全量扫描 + 明示 rebase（⛔ 不与「没有历史」同形）', (t) => {
  const root = wmRoot(t);
  const f = mkFinding('AC-935|not-evaluated', { status: 'achieved' });
  // 载体存在但读不懂：三态里必须是 corrupt，不是 missing。
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  fs.writeFileSync(path.join(root, META_FINDING_WATERMARK_REL), '{ not json', 'utf8');
  const read = readFindingWatermark(root);
  assert.equal(read.state, 'corrupt');
  const scan = scanFindingsIncremental([f], read, { root, round: 2 });
  assert.equal(scan.watermark, 'corrupt');
  assert.match(scan.rebase.reason, /^watermark-corrupt: /);
  assert.equal(scan.entries[0].outcome, 'new', '损坏 ⇒ 退回全量扫描（宁可多算，⛔ 不少算）');
  // missing 是另一个取值、另一个 rebase 原因（两件事不得同形）。
  const missing = scanFindingsIncremental([f], { state: 'missing', reason: 'absent' }, { root, round: 3 });
  assert.equal(missing.watermark, 'missing');
  assert.match(missing.rebase.reason, /^watermark-missing: /);
  assert.notEqual(missing.rebase.reason, scan.rebase.reason);
  // 损坏层的下一层：entries 形状不对也算 corrupt（⛔ 不把它当空表）。
  fs.writeFileSync(path.join(root, META_FINDING_WATERMARK_REL), JSON.stringify({ format: FINDING_WATERMARK_FORMAT, fpVersion: 1, entries: [] }), 'utf8');
  assert.equal(readFindingWatermark(root).state, 'corrupt');
});

// ── AC1-arm + AC3: collision ────────────────────────────────────────────────────────────────────
test('scanFindingsIncremental(collision): 短 fp 撞两个不同 digest ⇒ 两项都保留、都处理，并显式报告', (t) => {
  const root = wmRoot(t);
  // 找一个真实碰撞对（fpLength=1 ⇒ 16 个桶，几十次内必撞）——⛔ 不 mock 判定，走真实哈希。
  const fps = new Map();
  let pair = null;
  for (let i = 0; i < 5000 && !pair; i++) {
    const f = mkFinding(`AC-${i}|not-evaluated`, { status: 'achieved', verdict: `v${i}` });
    const id = findingFingerprint(f, 1);
    const hit = fps.get(id.fp);
    if (hit && hit.digest !== id.digest) pair = [hit.finding, f];
    fps.set(id.fp, { digest: id.digest, finding: f });
  }
  assert.ok(pair, '必须能构造出短 fp 相同的两个不同主体（否则本臂没有测到碰撞）');
  const [first, second] = pair;
  assert.notEqual(findingFingerprint(first).digest, findingFingerprint(second).digest);
  // 路径 A（后到者撞已有条目）：先记下 first，再扫 second ⇒ 第二条必须判 collision。
  seedWatermark(root, { [findingFingerprint(first).digest]: entryFor(first, { status: 'recorded', id: null, carrier: null, reasonClass: null }, undefined, 1) });
  const hit = scanFindingsIncremental([second], readFindingWatermark(root), { root, round: 2, fpLength: 1 });
  assert.equal(hit.counts.collision, 1, '第二条必须判 collision，⛔ 不判 duplicate');
  assert.equal(hit.counts.duplicate, 0);
  assert.equal(hit.collisions.length, 1);
  assert.equal(hit.collisions[0].digests.length, 2, '碰撞报告必须点名两个 digest');
  assert.equal(hit.collisions[0].subjects.length, 2, '碰撞报告必须点名两个主体');
  // 路径 B（同一轮到达、且本轮是全量重扫）：两条都判 new，但碰撞仍必须被报告，且两条都留下。
  const fresh = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-incremental-coll-'));
  t.after(() => fs.rmSync(fresh, { recursive: true, force: true }));
  const scan = scanFindingsIncremental([first, second], WM_MISSING, { root: fresh, round: 1, fpLength: 1 });
  assert.equal(scan.counts.new, 2);
  assert.equal(scan.collisions.length, 1, '全量重扫下短 fp 相撞同样要报告');
  assert.equal(scan.collisions[0].digests.length, 2);
  // 两项都保留：watermark 里两条独立条目（按完整 digest 键），⛔ 后者覆盖前者。
  const next = finalizeFindingWatermark(scan, () => ({ status: 'recorded', id: null, carrier: null, reasonClass: null }), { round: 1, at: '2026-12-12T00:00:00Z' });
  assert.equal(Object.keys(next.entries).length, 2, '碰撞的两项都必须留下来');
  // 下一轮两条都还在 ⇒ 各自 duplicate（身份没有互相污染）。
  seedWatermark(fresh, next.entries);
  const again = scanFindingsIncremental([first, second], readFindingWatermark(fresh), { root: fresh, round: 2, fpLength: 1 });
  assert.equal(again.counts.duplicate, 2);
  assert.equal(again.counts.collision, 0);
});

// ── 判重的等价性承重点：不可沿用的上次结局必须重算 ──────────────────────────────────────────────
test('scanFindingsIncremental(结局不可沿用): rate/owner 拒绝与已关闭的落点 ⇒ reopen，⛔ 不跳过', (t) => {
  const root = wmRoot(t);
  fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
  const rateRefused = mkFinding('AC-1|active-but-failing', { verdict: 'fail' });
  const ownerRefused = mkFinding('AC-2|active-but-failing', { verdict: 'fail' });
  const filed = mkFinding('AC-3|active-but-failing', { verdict: 'fail' });
  const filedClosed = mkFinding('AC-4|active-but-failing', { verdict: 'fail' });
  seedWatermark(root, {
    [findingFingerprint(rateRefused).digest]: entryFor(rateRefused, { status: 'refused', id: null, carrier: null, reasonClass: 'rate' }),
    [findingFingerprint(ownerRefused).digest]: entryFor(ownerRefused, { status: 'refused', id: null, carrier: null, reasonClass: 'owner' }),
    [findingFingerprint(filed).digest]: entryFor(filed, { status: 'filed', id: 'gap-meta-open', carrier: 'task', reasonClass: null }),
    [findingFingerprint(filedClosed).digest]: entryFor(filedClosed, { status: 'filed', id: 'gap-meta-closed', carrier: 'task', reasonClass: null }),
  });
  fs.writeFileSync(path.join(root, 'tasks', 'gap-meta-open.md'), '---\nid: gap-meta-open\nstatus: ready\n---\n', 'utf8');
  fs.writeFileSync(path.join(root, 'tasks', 'gap-meta-closed.md'), '---\nid: gap-meta-closed\nstatus: done\n---\n', 'utf8');
  const scan = scanFindingsIncremental([rateRefused, ownerRefused, filed, filedClosed], readFindingWatermark(root), { root, round: 2 });
  const bySubject = new Map(scan.entries.map((e) => [e.finding.subject, e.outcome]));
  assert.equal(bySubject.get('AC-1|active-but-failing'), 'reopen', 'rate 拒绝是本轮配额，下一轮可能翻案 ⇒ ⛔ 不跳过');
  assert.equal(bySubject.get('AC-2|active-but-failing'), 'reopen', 'owner 拒绝取决于板面 ⇒ ⛔ 不跳过');
  assert.equal(bySubject.get('AC-3|active-but-failing'), 'duplicate', '落点仍开着 ⇒ 可跳过');
  assert.equal(bySubject.get('AC-4|active-but-failing'), 'reopen', '落点已 done ⇒ 重算（「已 done 却问题依旧」是立案证据）');
});

// ── 载体往返 + 三态（硬规则 3b）──────────────────────────────────────────────────────────────────
test('writeFindingWatermark → readFindingWatermark: 往返一致；坏 format / 坏条目 ⇒ corrupt（⛔ 不当空表）', (t) => {
  const root = wmRoot(t);
  const f = mkFinding('AC-939|active-but-failing', { verdict: 'fail', reason: 'x' });
  const entry = entryFor(f, { status: 'filed', id: 'gap-x', carrier: 'task', reasonClass: null });
  assert.equal(writeFindingWatermark(root, {
    format: FINDING_WATERMARK_FORMAT, fpVersion: FINDING_FP_VERSION, updatedAt: '2026-12-12T00:00:00Z', round: 7, rebase: null,
    entries: { [entry.digest]: entry },
  }).ok, true);
  const back = readFindingWatermark(root);
  assert.equal(back.state, 'ok');
  assert.equal(back.fpVersion, FINDING_FP_VERSION);
  assert.deepEqual(back.entries[entry.digest], entry);
  // 坏 format ⇒ corrupt（版本化载体：看不懂的格式 ⛔ 不冒充「没有历史」）。
  fs.writeFileSync(path.join(root, META_FINDING_WATERMARK_REL), JSON.stringify({ format: 'other/v9', fpVersion: 1, entries: {} }), 'utf8');
  assert.equal(readFindingWatermark(root).state, 'corrupt');
  // 条目形状不对 ⇒ corrupt。
  fs.writeFileSync(path.join(root, META_FINDING_WATERMARK_REL), JSON.stringify({
    format: FINDING_WATERMARK_FORMAT, fpVersion: 1, entries: { x: { fp: 'x' } },
  }), 'utf8');
  assert.equal(readFindingWatermark(root).state, 'corrupt');
  // 文件不存在 ⇒ missing（独立取值）。
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'meta-incremental-bare-'));
  t.after(() => fs.rmSync(bare, { recursive: true, force: true }));
  assert.equal(readFindingWatermark(bare).state, 'missing');
});

// ── 证据抽取：interpretation 的证据是读数里的 divergence，⛔ 不是它自己的散文 ─────────────────────
test('findingsFromProbeOutput: 散文每轮重写不制造新身份；divergence 的 verdict 变化制造新 revision', () => {
  const readings = (verdict) => ({
    divergences: [{ id: 'AC-935', status: 'achieved', verdict, kind: 'not-evaluated', reason: 'waited 30.3 days', repeatCount: 12 }],
  });
  const parsed = (prose) => ({
    divergences: [{ id: 'AC-935', kind: 'not-evaluated', interpretation: prose, recommendation: 'r' }],
    proposals: [], autoDrive: [], decisions: [],
  });
  const a = findingsFromProbeOutput(parsed('第一轮的说法'), readings('not-evaluated'));
  const b = findingsFromProbeOutput(parsed('换一种完全不同的讲法，仍然是同一件事'), readings('not-evaluated'));
  const c = findingsFromProbeOutput(parsed('换一种完全不同的讲法'), readings('fail'));
  assert.equal(findingFingerprint(a[0]).fp, findingFingerprint(b[0]).fp);
  assert.equal(findingFingerprint(a[0]).revision, findingFingerprint(b[0]).revision,
    '散文被重写但证据没变 ⇒ 同一 finding 同一 revision（否则 335/335 全不重复，机制等于没做）');
  assert.notEqual(findingFingerprint(a[0]).revision, findingFingerprint(c[0]).revision,
    'verdict 变了 ⇒ 新 revision');
  // repeatCount 是计数器噪声：它每轮都变，⛔ 不进证据。
  const d = findingsFromProbeOutput(parsed('x'), {
    divergences: [{ ...readings('not-evaluated').divergences[0], repeatCount: 99 }],
  });
  assert.equal(findingFingerprint(d[0]).revision, findingFingerprint(a[0]).revision, 'repeatCount 变化不算证据变化');
});

// ── AC2: 冻结语料 full vs incremental 等价（新增结果集合相等，重复项只少执行）────────────────────
test('replayIncrementalFindings: 重复项少执行但新增结果集合 100% 等价（AC2）', () => {
  const f1 = mkFinding('AC-935|not-evaluated', { verdict: 'not-evaluated', reason: 'waited 30.3 days' });
  const f2 = mkFinding('AC-936|active-but-failing', { verdict: 'fail', reason: 'no ledger' });
  const f1b = mkFinding('AC-935|not-evaluated', { verdict: 'not-evaluated', reason: 'waited 31.2 days' }); // 同 fp 同 revision（噪声）
  const f1c = mkFinding('AC-935|not-evaluated', { verdict: 'fail', reason: 'waited 31.2 days' }); // 同 fp 新 revision
  const rec = { status: 'recorded', id: null, carrier: null, reasonClass: null };
  const rounds = [
    { round: 1, ts: '2026-12-10T00:00:00Z', findings: [f1, f2], recorded: [rec, rec] },
    { round: 2, ts: '2026-12-10T01:00:00Z', findings: [f1b, f2], recorded: [rec, rec] },
    { round: 3, ts: '2026-12-10T02:00:00Z', findings: [f1c], recorded: [rec] },
  ];
  const r = replayIncrementalFindings(rounds);
  assert.equal(r.corpus.findings, 5);
  assert.equal(r.incremental.executions, 3, '第 2 轮的 2 条重复项不执行；新 revision 必须执行');
  assert.equal(r.incremental.counts.duplicate, 2);
  assert.equal(r.incremental.counts["evidence-change"], 1);
  assert.equal(r.equivalence.equal, true, `full 与 incremental 的结局集合必须完全一致：${JSON.stringify(r.equivalence.mismatches)}`);
  // 这段夹具是 5 条实例、3 条执行：降幅 = 1 - 3/5（真实语料上的数字见 docs/analysis/meta-incremental-replay.json）。
  assert.equal(r.reductions.executions, 0.4, '重复项只少执行、结果集合不少（AC2）');
});

// ── DoD: 三轮（full → incremental → evidence-change）只重算变化项且与 full 等价 ─────────────────
test('replayThreeRoundDemo: full → incremental → evidence-change 三轮，第三轮只重算变化项（DoD）', () => {
  const mk = (subject, verdict, i) => mkFinding(subject, { verdict, reason: 'x 30.3 days' }, 'interpretation', i);
  const rec = { status: 'recorded', id: null, carrier: null, reasonClass: null };
  const rounds = [
    { round: 1, ts: '2026-12-10T00:00:00Z', findings: [mk('AC-1|active-but-failing', 'fail', 0), mk('AC-2|not-evaluated', 'not-evaluated', 1)], recorded: [rec, rec] },
    { round: 2, ts: '2026-12-10T01:00:00Z', findings: [mk('AC-1|active-but-failing', 'fail', 0), mk('AC-2|not-evaluated', 'not-evaluated', 1)], recorded: [rec, rec] },
    // 第三轮：AC-2 的 verdict 变了（同主体、新 revision），AC-1 原样。
    { round: 3, ts: '2026-12-10T02:00:00Z', findings: [mk('AC-1|active-but-failing', 'fail', 0), mk('AC-2|not-evaluated', 'fail', 1)], recorded: [rec, rec] },
  ];
  const demo = replayThreeRoundDemo(rounds);
  assert.ok(demo, '三轮演示必须能跑出来');
  assert.equal(demo.window.injected, false, '这段夹具里第三轮有真实证据变化 ⇒ ⛔ 不注入');
  assert.deepEqual(demo.rounds[0].counts.new, 2, '第一轮 full：全量');
  assert.equal(demo.rounds[1].counts.duplicate, 2, '第二轮 incremental：全重复，零执行');
  assert.equal(demo.rounds[1].executed.length, 0, '第二轮只重算变化项 ⇒ 无变化项就一条都不执行');
  assert.equal(demo.rounds[2].counts["evidence-change"], 1, '第三轮只把变化的那一条重算');
  assert.equal(demo.rounds[2].executed.length, 1, '第三轮执行条数 = 变化项条数');
  assert.equal(demo.equivalence.equal, true, '三轮输出与 full scan 等价');
  assert.equal(demo.consumed.carrierWritten, true, '每轮都经载体读写（机制被真正消费，⛔ 只在内存里生成 fingerprint）');
  assert.equal(demo.consumed.watermarkWrites, 3);
});
