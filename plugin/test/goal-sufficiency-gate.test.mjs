// @test-group engine
// goal-sufficiency-gate.test.mjs — AC-212 充分性闸 (tasks/gap-goal-sufficiency-gate):
// GOAL 达成判定从「在域 AC 纯语法合取」变成「AC 合取 + 充分性 covered」。覆盖两件事：
// ① goalFlipDecision 纯函数——正控制 covered ⇒ true；负控制 insufficient/not-evaluated/null ⇒ false
//   （后者即 AC-212 判据点名的那条：在域 AC 全绿但充分性判 insufficient ⇒ 不 flip GOAL）；
// ② runGoalRound 把每条 active GOAL 的三态充分性判定落成独立 Fact（value.sufficiency={goal, verdict}）。
//
// Run: node --no-warnings --experimental-strip-types --test plugin/test/goal-sufficiency-gate.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  buildObjectivePrompt,
  buildSufficiencyPrompt,
  goalFlipDecision,
  goalAchievedFromRecords,
  goalSufficiencyVerdict,
  runGoalRound,
} from '../scripts/goal-driver.ts';

// 脚本根（goal-store.ts 从这里取，经 goalStoreArgv）；数据根（goals/）在各测试里给临时目录。
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');

/** 把一个 GOAL/AC 记录写成 goals/ 下的真实 frontmatter 文件（⛔ 不注入 seam，跑真 goal-store CLI，
 *  复用 goal-driver 分片的 temp-root 缝）。body 缺省无 `## 退出条件`（充分性判 insufficient）。 */
function writeGoalFile(tmp, { id, status, kind, goal, criterion, body = '## body\nx' }) {
  const lines = ['---', `id: ${id}`, 'title: t', `status: ${status}`, `kind: ${kind}`];
  if (goal) lines.push(`goal: ${goal}`);
  if (criterion !== undefined) lines.push('criterion: |', `  ${criterion}`);
  lines.push('origin: test fixture', '---', '');
  for (const line of body.split('\n')) lines.push(line);
  lines.push('');
  fs.writeFileSync(path.join(tmp, 'goals', `${id}-t.md`), lines.join('\n'), 'utf8');
}

// ── ① goalFlipDecision 纯函数（AC-212 判据点名的负控制）────────────────────────────

test('AC1: goalFlipDecision — 在域 AC 全 achieved + covered ⇒ true；insufficient/not-evaluated/null ⇒ false', () => {
  const allAchieved = [
    { id: 'GOAL-001', status: 'active', body: '' },
    { id: 'AC-001', goal: 'GOAL-001', status: 'achieved' },
    { id: 'AC-002', goal: 'GOAL-001', status: 'achieved' },
  ];
  // 前置：在域 AC 全 achieved（goalAchievedFromRecords 取真）。
  assert.equal(goalAchievedFromRecords(allAchieved, 'GOAL-001'), true, '前置：在域 AC 全 achieved');
  // 正控制：covered ⇒ flip。
  assert.equal(goalFlipDecision(allAchieved, 'GOAL-001', { verdict: 'covered' }), true, 'covered ⇒ flip');
  // 负控制（AC-212 判据点名的那条）：insufficient ⇒ 不 flip。
  assert.equal(goalFlipDecision(allAchieved, 'GOAL-001', { verdict: 'insufficient' }), false, 'insufficient ⇒ 不 flip');
  // not-evaluated / null / undefined ⇒ 不 flip（判不出不与通过同形，硬规则 3b；AC-213 独立测试）。
  assert.equal(goalFlipDecision(allAchieved, 'GOAL-001', { verdict: 'not-evaluated' }), false, 'not-evaluated ⇒ 不 flip');
  assert.equal(goalFlipDecision(allAchieved, 'GOAL-001', null), false, 'null ⇒ 不 flip');
  assert.equal(goalFlipDecision(allAchieved, 'GOAL-001', undefined), false, 'undefined ⇒ 不 flip');
});

test('AC1 负控制: 有未达成 AC ⇒ 即便 covered 也不 flip（充分性闸在 AC 合取之上，⛔ 不是替代）', () => {
  const partial = [
    { id: 'GOAL-001', status: 'active', body: '' },
    { id: 'AC-001', goal: 'GOAL-001', status: 'achieved' },
    { id: 'AC-002', goal: 'GOAL-001', status: 'active' },
  ];
  assert.equal(goalFlipDecision(partial, 'GOAL-001', { verdict: 'covered' }), false, 'AC 未全 achieved ⇒ 不 flip');
});

// ── ② goalSufficiencyVerdict 三态（机械可证部分）────────────────────────────────────

test('goalSufficiencyVerdict: 无退出条件 / 零在域 AC ⇒ insufficient；有退出条件 ⇒ not-evaluated', () => {
  // 无 `## 退出条件` ⇒ 覆盖无从谈起 ⇒ insufficient（GOAL-005/007/008 空 body 形态）。
  assert.equal(goalSufficiencyVerdict({ id: 'GOAL-001', body: '## body\nx' }, [{ id: 'AC-001' }]), 'insufficient');
  // 有 `## 退出条件` 但零在域 AC ⇒ 空集合无法覆盖 ⇒ insufficient。
  assert.equal(
    goalSufficiencyVerdict({ id: 'GOAL-001', body: '## 退出条件\n\n1. 条件一\n' }, []),
    'insufficient',
  );
  // 有 `## 退出条件` 且有在域 AC ⇒ 覆盖与否需 LLM（AC-213）⇒ not-evaluated（⛔ 不与 covered 同形）。
  assert.equal(
    goalSufficiencyVerdict({ id: 'GOAL-001', body: '## 退出条件\n\n1. 条件一\n' }, [{ id: 'AC-001' }]),
    'not-evaluated',
  );
  // 只有标题、节体为空 ⇒ 仍算「没写下」⇒ insufficient。
  assert.equal(goalSufficiencyVerdict({ id: 'GOAL-001', body: '## 退出条件\n\n## 风险\n' }, [{ id: 'AC-001' }]), 'insufficient');
});

// ── ②b 退出条件节的**标题形态**（cross-project dogfood `c1-0lg3ed`：GOAL-918 的
//       `## 统一指标与退出条件` 被逐字匹配读成「没写下」，判断在任何 AC 被读之前就 insufficient）──

test('退出条件标题: 合并/带限定语的标题可读；含 token 但不是这一节仍读不到', () => {
  const acs = [{ id: 'AC-001', title: 't', expect: 'e' }];
  // 正控制：修前下列 body 全部 insufficient（标题逐字不等于 `退出条件` ⇒ 机械层短路，一条 AC 都没读）。
  const readable = [
    ['## 退出条件\n\n1. 条件一\n', '逐字形态（回归：行为不变）'],
    ['## 退出条件（终态）\n\n1. 条件一\n', '段尾限定语'],
    ['## 统一指标与退出条件\n\n主指标：完整验收后 landed tasks/h\n1. 条件一\n', '合并标题，退出条件在后（GOAL-918 形态）'],
    ['## 退出条件与元机制回读\n\n1. 条件一\n', '合并标题，退出条件在前（GOAL-909 形态）'],
  ];
  for (const [body, why] of readable) {
    assert.equal(goalSufficiencyVerdict({ id: 'GOAL-001', body }, acs), 'not-evaluated', why);
  }
  // 负控制（谓词能取假）：含「退出条件」三字但**不是**这一节 ⇒ 仍 insufficient。
  // `## 教训回读（不是退出条件）` 是本仓 GOAL-909/910 的真实标题；朴素 includes 会把它读成退出条件节。
  assert.equal(
    goalSufficiencyVerdict({ id: 'GOAL-001', body: '## 教训回读（不是退出条件）\n\n1. 无关\n' }, acs),
    'insufficient',
    '`（不是退出条件）` 不是退出条件节',
  );
  // 负控制：合并标题但节体为空 ⇒ 仍算「没写下」（标题识别放宽不改变「写下了」的判据）。
  assert.equal(
    goalSufficiencyVerdict({ id: 'GOAL-001', body: '## 统一指标与退出条件\n\n## 风险\nx\n' }, acs),
    'insufficient',
    '空节不算写下了',
  );
  // 负控制：正文散文提到「退出条件」不是节（按位置判定，标题才算）。
  assert.equal(
    goalSufficiencyVerdict({ id: 'GOAL-001', body: '## 背景\n退出条件见下节。\n' }, acs),
    'insufficient',
    '散文提及不是节',
  );
});

test('合并标题的退出条件**文本**进判官输入（不只是布尔可读）', () => {
  const body = '## 统一指标与退出条件\n\n主指标只计完整验收后 landed task/h。\n';
  const prompt = buildSufficiencyPrompt({ id: 'GOAL-918', title: 'T', body }, [{ id: 'AC-957' }], '/repo');
  assert.ok(
    prompt.includes('## 退出条件 (exit conditions):\n主指标只计完整验收后 landed task/h。'),
    '合并标题下的节体必须逐字进判官 prompt（否则修好的只是布尔，判官仍无输入）',
  );
});

test('业务目标节按同一段级谓词识别（`## 业务目标（…）` 是写下了，不是没写）', () => {
  const written = buildObjectivePrompt(
    { id: 'GOAL-918', title: 'T', body: '## 业务目标（drifted sentence）\n\n把 landed tasks/h 提上去。\n' },
    [{ id: 'AC-957' }],
    [],
    '/repo',
  );
  assert.ok(
    written.includes('## 业务目标 (business objective, verbatim from the goal body):\n把 landed tasks/h 提上去。'),
    '带限定语的业务目标节必须逐字进判官 prompt',
  );
  // 负控制：真没写该节时 prompt 显式说「未写下」，⛔ 不拿整篇 body 顶替（硬规则 6）。
  const absent = buildObjectivePrompt({ id: 'GOAL-001', title: 'T', body: '## 背景\nx\n' }, [], [], '/repo');
  assert.ok(absent.includes('(NOT WRITTEN DOWN in the goal body'));
});

// ── ③ runGoalRound 把充分性判定落成独立 Fact（value.sufficiency）───────────────────

test('AC3: runGoalRound 返回的 facts 中存在 value.sufficiency（dict，含 goal 与三态 verdict）', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-sufficiency-gate-'));
  try {
    fs.mkdirSync(path.join(tmp, 'goals'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'tasks'), { recursive: true });
    // GOAL-001（body 无退出条件 ⇒ insufficient）+ AC-001（criterion false ⇒ 不 flip ⇒ 仍 active）。
    writeGoalFile(tmp, { id: 'GOAL-001', status: 'active', kind: 'goal' });
    writeGoalFile(tmp, { id: 'AC-001', status: 'active', kind: 'criterion', goal: 'GOAL-001', criterion: 'false' });
    // GOAL-002（body 有退出条件 ⇒ not-evaluated）+ AC-002（criterion false ⇒ 不 flip）。
    writeGoalFile(tmp, { id: 'GOAL-002', status: 'active', kind: 'goal', body: '## 背景\nbg\n\n## 退出条件\n\n1. 条件一\n' });
    writeGoalFile(tmp, { id: 'AC-002', status: 'active', kind: 'criterion', goal: 'GOAL-002', criterion: 'false' });

    const { fact, sufficiencyFacts } = await runGoalRound(tmp, {
      scriptRoot: repoRoot, gapWorkerCmd: 'true', resourceGateArgv: ['true'],
    });

    // 充分性判定是【独立 Fact】（name="goal-sufficiency"），与 goal-ring fact 分离落进轮记录。
    assert.equal(fact.name, 'goal-ring', '主 fact 仍是 goal-ring');
    assert.ok(Array.isArray(sufficiencyFacts) && sufficiencyFacts.length === 2, '两条 active GOAL ⇒ 两条 sufficiency fact');

    const byGoal = new Map(sufficiencyFacts.map((f) => [f.value.sufficiency.goal, f.value.sufficiency]));
    // GOAL-001 body 无 `## 退出条件` ⇒ 机械可证 insufficient（负控制：充分性闸取假，GOAL 不被 flip）。
    assert.ok(byGoal.has('GOAL-001'), '存在 GOAL-001 的 sufficiency 判定');
    assert.equal(byGoal.get('GOAL-001').verdict, 'insufficient', 'body 无退出条件 ⇒ insufficient');
    // GOAL-002 body 有 `## 退出条件` ⇒ 覆盖与否需 LLM（AC-213）⇒ not-evaluated（三态之一，⛔ 不与 covered 同形）。
    assert.ok(byGoal.has('GOAL-002'), '存在 GOAL-002 的 sufficiency 判定');
    assert.equal(byGoal.get('GOAL-002').verdict, 'not-evaluated', 'body 有退出条件 ⇒ not-evaluated');

    // value.sufficiency 是 dict，含 goal（string）与 verdict（三态之一）——AC-212 判据 grep 的正是它。
    for (const f of sufficiencyFacts) {
      const s = f.value.sufficiency;
      assert.ok(s && typeof s === 'object', 'value.sufficiency 是 dict');
      assert.equal(typeof s.goal, 'string', 'sufficiency.goal 是 string');
      assert.ok(['covered', 'insufficient', 'not-evaluated'].includes(s.verdict), `verdict ∈ 三态（实测 ${s.verdict}）`);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
