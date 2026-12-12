// @test-group serial
// goal-driver-s01.test.mjs — G6 (tasks/gap-goal-driver-mechanical-ring): goal 机械环的判定面单测。
//
// 覆盖四件事：①I2 的纯推导（goalAchievedFromRecords）；②真实机械环端到端（跑真的 goal-store CLI，
// 非 fixture 注入 seam——载体有 verdict、evidence 不回写、I2 flip、draft 不动、无 tasks 写）；
// ③cli/driver.ts 的 KINDS 与 kernel DRIVER_KINDS 集合一致（AC6）；
// ④CLI 冒烟（--help / 未知参数）。
//
// Run: node --test plugin/test/goal-driver-s01.test.mjs

// SPLIT from the former monolithic goal-driver test by gap-suite-split-15-over-30s-test-files — shard 1/6 (16 tests). Shared fixtures: ./helpers/goal-driver-harness.mjs (single source).

import { test } from "node:test";
import { CRITERION_KINDS, GAP_WORKER_TIMEOUT_MS_DEFAULT, GOAL_SPAWN_CAP_DEFAULT, assert, buildGapWorkerPrompt, classifyCriterionKind, computeGoalGaps, fs, goalAchievedFromRecords, goalGapWorkerTimeoutMs, goalSpawnCap, isFilingGapState, isTaskStuck, os, path, productionCarriersOf, readTaskFacts, readsProductionCarrier, repoRoot, runGapSpawnPass, runGoalRound, spawn, writeStandingGoalFile } from "./helpers/goal-driver-harness.mjs";
// gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks: the derived
// OUTER spawn bound (AC1) and the driver's pid-matched lock cleanup (AC4), taken directly from their
// single implementations (⛔ no harness re-export — the harness is shared by every shard).
import { goalDriverChildTimeoutMs } from "../scripts/driver-runtime.ts";
import { buildSufficiencyFollowupPrompt, writeGoalStatus, removeOrphanedGoalLock } from "../scripts/goal-driver.ts";

test('goalAchievedFromRecords: 零 AC ⇒ false；全 achieved ⇒ true；有未达成 ⇒ false', () => {
  assert.equal(goalAchievedFromRecords([], 'GOAL-001'), false, '零 AC 不可达成（与 goal-store.isGoalAchieved 同源）');
  assert.equal(
    goalAchievedFromRecords([{ id: 'AC-001', goal: 'GOAL-001', status: 'achieved' }], 'GOAL-001'),
    true,
  );
  assert.equal(
    goalAchievedFromRecords(
      [{ id: 'AC-001', goal: 'GOAL-001', status: 'achieved' }, { id: 'AC-002', goal: 'GOAL-001', status: 'active' }],
      'GOAL-001',
    ),
    false,
  );
  // 在域 = active|achieved；draft/superseded/retired 不在域 ⇒ 不阻塞（只数在域 AC）。
  assert.equal(
    goalAchievedFromRecords(
      [{ id: 'AC-001', goal: 'GOAL-001', status: 'achieved' }, { id: 'AC-002', goal: 'GOAL-001', status: 'draft' }],
      'GOAL-001',
    ),
    true,
    'draft 不在域 ⇒ 不阻塞（旧实现 every(status==="achieved") 会把 draft 当阻塞）',
  );
  assert.equal(
    goalAchievedFromRecords(
      [{ id: 'AC-001', goal: 'GOAL-001', status: 'achieved' }, { id: 'AC-002', goal: 'GOAL-001', status: 'superseded' }, { id: 'AC-003', goal: 'GOAL-001', status: 'retired' }],
      'GOAL-001',
    ),
    true,
    'superseded/retired 也不在域 ⇒ 不阻塞',
  );
  assert.equal(
    goalAchievedFromRecords([{ id: 'AC-002', goal: 'GOAL-001', status: 'draft' }], 'GOAL-001'),
    false,
    '只有 draft 无在域 AC ⇒ 不可达成',
  );
});

// AC-1（gap-goal-driver-draft-ac-invisible-yet-blocking）：:172（goalAchievedFromRecords）与
// :201（computeGoalGaps）对 draft AC 口径一致——都【排除】draft。旧实现 :172 用 every(status==="achieved")
// 把 draft 计入阻塞 ⇒ 与 :201（只数 active）相反 ⇒ 一条 draft AC 既不被翻、又不计缺口、却仍挡 GOAL。

test('AC-1: draft AC 在目标达成判定与缺口计算中被【同口径】排除（立条时二者相反，能取假）', () => {
  // :172 侧——目标达成判定不含 draft：含 draft 的 GOAL 不再被它阻塞。
  assert.equal(
    goalAchievedFromRecords(
      [{ id: 'AC-001', goal: 'GOAL-001', status: 'achieved' }, { id: 'AC-002', goal: 'GOAL-001', status: 'draft' }],
      'GOAL-001',
    ),
    true,
    ':172 不含 draft ⇒ draft 不阻塞 GOAL 达成',
  );
  // :201 侧——缺口计算不含 draft：draft 不进 gaps（computeGoalGaps 只数 active）。
  const gaps = computeGoalGaps(
    [{ id: 'AC-001', goal: 'GOAL-001', status: 'active' }, { id: 'AC-002', goal: 'GOAL-001', status: 'draft' }],
    [],
  );
  assert.deepEqual(gaps.map((g) => g.ac), ['AC-001'], ':201 不含 draft ⇒ 缺口只含 active AC');
});

// ── G7 缺口计算（computeGoalGaps 三态 + readTaskFacts，gap-goal-ac-task-linkage-top-level-field）──


test('computeGoalGaps: active AC 三态（in-progress / gap），achieved/draft 排除', () => {
  const records = [
    { id: 'AC-170', goal: 'GOAL-001', status: 'active' },   // 有任务推进
    { id: 'AC-171', goal: 'GOAL-001', status: 'active' },   // 无任务 ⇒ gap
    { id: 'AC-172', goal: 'GOAL-001', status: 'achieved' }, // 已达成 ⇒ 排除
    { id: 'AC-173', goal: 'GOAL-001', status: 'draft' },    // 未激活 ⇒ 排除
  ];
  const taskFacts = [
    { id: 'gap-a', status: 'ready', goalAc: 'AC-170' },
    { id: 'gap-b', status: 'done', goalAc: 'AC-170' },   // done 不计入推进中
  ];
  const gaps = computeGoalGaps(records, taskFacts);
  assert.equal(gaps.length, 2, '只有两条 active AC 进入缺口读数（achieved/draft 排除）');
  const g170 = gaps.find((g) => g.ac === 'AC-170');
  const g171 = gaps.find((g) => g.ac === 'AC-171');
  assert.equal(g170.state, 'in-progress');
  assert.equal(g170.taskCount, 1, 'done 不计，只数 todo/ready');
  assert.equal(g171.state, 'gap');
  assert.equal(g171.taskCount, 0);
});


test('computeGoalGaps: taskFacts==null ⇒ 逐条 not-evaluated（⛔ 与 gap 不同形，硬规则 3b）', () => {
  const records = [{ id: 'AC-180', goal: 'GOAL-001', status: 'active' }];
  const gaps = computeGoalGaps(records, null);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].state, 'not-evaluated');
  assert.equal(gaps[0].taskCount, null, 'not-evaluated 时 taskCount 为 null，不是 0');
});


test('readTaskFacts: 读 tasks/*.md 的 status+goal_ac；目录不存在 ⇒ null（不是空数组）', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-driver-gap-'));
  try {
    fs.mkdirSync(path.join(tmp, 'tasks'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'tasks', 'gap-x.md'),
      '---\nid: gap-x\nstatus: ready\ngoal_ac: AC-170\n---\nbody\n', 'utf8');
    fs.writeFileSync(path.join(tmp, 'tasks', 'gap-y.md'),
      '---\nid: gap-y\nstatus: done\n---\nbody\n', 'utf8');
    const facts = await readTaskFacts(tmp);
    assert.ok(Array.isArray(facts), 'readTaskFacts 返回数组');
    assert.equal(facts.length, 2);
    const x = facts.find((f) => f.id === 'gap-x');
    assert.equal(x.status, 'ready');
    assert.equal(x.goalAc, 'AC-170');
    const y = facts.find((f) => f.id === 'gap-y');
    assert.equal(y.status, 'done');
    assert.equal(y.goalAc, null, '未设 goal_ac ⇒ null');

    const empty = await readTaskFacts(path.join(tmp, 'nope'));
    assert.equal(empty, null, 'tasks 目录不存在 ⇒ null，不是 []');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── G9 缺口语义环（tasks/gap-goal-driver-gap-semantic-filing-ring）──────────────────────────


test('computeGoalGaps 四态：关联任务全无法自行前进 ⇒ 按成因分 blocked-promotion / blocked-dispatch（⛔ 计时器）', () => {
  const records = [
    { id: 'AC-170', goal: 'GOAL-001', status: 'active' },  // 关联 todo 被判不合格 ⇒ blocked-promotion
    { id: 'AC-171', goal: 'GOAL-001', status: 'active' },  // 关联 todo 合格 ⇒ in-progress
    { id: 'AC-172', goal: 'GOAL-001', status: 'active' },  // 关联 ready 被排除 ⇒ blocked-dispatch
    { id: 'AC-173', goal: 'GOAL-001', status: 'active' },  // 关联 ready 可派发 ⇒ in-progress
    { id: 'AC-174', goal: 'GOAL-001', status: 'active' },  // 无关联任务 ⇒ gap
  ];
  const taskFacts = [
    { id: 't-stuck-todo', status: 'todo', goalAc: 'AC-170' },
    { id: 't-ok-todo', status: 'todo', goalAc: 'AC-171' },
    { id: 't-stuck-ready', status: 'ready', goalAc: 'AC-172' },
    { id: 't-ok-ready', status: 'ready', goalAc: 'AC-173' },
  ];
  const judgment = {
    eligibleTodoIds: new Set(['t-ok-todo']),
    excludedReadyIds: new Set(['t-stuck-ready']),
  };
  const gaps = computeGoalGaps(records, taskFacts, judgment);
  const g = (ac) => gaps.find((x) => x.ac === ac);
  assert.equal(g('AC-170').state, 'blocked-promotion', '关联 todo 全被判不合格 ⇒ blocked-promotion（缺四件套）');
  assert.equal(g('AC-171').state, 'in-progress', '关联 todo 有合格者 ⇒ in-progress');
  assert.equal(g('AC-172').state, 'blocked-dispatch', '关联 ready 全被排除 ⇒ blocked-dispatch（派不出去）');
  assert.equal(g('AC-173').state, 'in-progress', '关联 ready 有可派发者 ⇒ in-progress');
  assert.equal(g('AC-174').state, 'gap');
  assert.equal(g('AC-174').taskCount, 0);
  // 每条 blocked 行带 blocker：cause 与 state 一致，tasks 逐条带出是哪条任务、哪种成因（⛔ 不是布尔）
  assert.deepEqual(g('AC-170').blocker, { cause: 'blocked-promotion', tasks: [{ id: 't-stuck-todo', cause: 'blocked-promotion' }] });
  assert.deepEqual(g('AC-172').blocker, { cause: 'blocked-dispatch', tasks: [{ id: 't-stuck-ready', cause: 'blocked-dispatch' }] });
  // 非阻断态不装 blocker（⛔ 不给它们补一个空对象——那会与「查过且无阻断」同形）
  assert.equal(g('AC-171').blocker, undefined);
  assert.equal(g('AC-173').blocker, undefined);
  assert.equal(g('AC-174').blocker, undefined);
  // judgment===null（读不到 ready-pool-check）⇒ 不判阻断（⛔ 读不懂 ≠ 卡住，回到 in-progress）
  const noJudgment = computeGoalGaps(records, taskFacts, null);
  assert.equal(noJudgment.find((x) => x.ac === 'AC-170').state, 'in-progress', 'judgment=null ⇒ 不判 blocked-promotion');
  assert.equal(noJudgment.find((x) => x.ac === 'AC-172').state, 'in-progress', 'judgment=null ⇒ 不判 blocked-dispatch');
});


test('isTaskStuck: todo 不在 eligible 集合 ⇒ stuck；ready 在 excluded ⇒ stuck；needs-human ⇒ stuck；done 不 stuck', () => {
  const judgment = { eligibleTodoIds: new Set(['a']), excludedReadyIds: new Set(['b']) };
  assert.equal(isTaskStuck({ id: 'a', status: 'todo' }, judgment), false);
  assert.equal(isTaskStuck({ id: 'x', status: 'todo' }, judgment), true);
  assert.equal(isTaskStuck({ id: 'b', status: 'ready' }, judgment), true);
  assert.equal(isTaskStuck({ id: 'c', status: 'ready' }, judgment), false);
  assert.equal(isTaskStuck({ id: 'nh', status: 'needs-human' }, judgment), true, 'needs-human ⇒ 已离开 todo/ready，不能自行前进 ⇒ stuck');
  assert.equal(isTaskStuck({ id: 'd', status: 'done' }, judgment), false);
  assert.equal(isTaskStuck({ id: 'e', status: 'superseded' }, judgment), false);
});

// ── needs-human ⇒ blocked-needs-human（gap-goal-gap-needs-human-invisible-burns-spawn-slot）──────
// 关联任务翻 needs-human 后，computeGoalGaps 不再报 gap（taskCount=0），而是 blocked-needs-human
// （taskCount=真实关联数）——needs-human 是「有处理者、但不能自行前进」，与「无任务 ⇒ gap」不同形。


test('AC1: 关联任务全为 needs-human ⇒ blocked-needs-human，taskCount = 该 AC 的 needs-human 任务数（不再是 0）', () => {
  const records = [{ id: 'AC-X', goal: 'GOAL-001', status: 'active' }];
  const taskFacts = [{ id: 'gap-ac158', status: 'needs-human', goalAc: 'AC-X' }];
  const gaps = computeGoalGaps(records, taskFacts);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].state, 'blocked-needs-human');
  assert.equal(gaps[0].taskCount, 1);
  assert.deepEqual(gaps[0].blocker, { cause: 'blocked-needs-human', tasks: [{ id: 'gap-ac158', cause: 'blocked-needs-human' }] }, 'blocker 逐条带出哪条任务要人处理');
  // 两条 needs-human 任务 ⇒ taskCount=2（枚举关联数，⛔ 非布尔化——硬规则 3）
  const gaps2 = computeGoalGaps(records, [
    { id: 'gap-a', status: 'needs-human', goalAc: 'AC-X' },
    { id: 'gap-b', status: 'needs-human', goalAc: 'AC-X' },
  ]);
  assert.equal(gaps2[0].state, 'blocked-needs-human');
  assert.equal(gaps2[0].taskCount, 2);
  assert.deepEqual(gaps2[0].blocker.tasks.map((t) => t.id), ['gap-a', 'gap-b'], 'blocker.tasks 枚举（按 id 排序，稳定）');
});


test('AC2: 负控制——三态两两不等（needs-human ⇒ blocked-needs-human；ready 可晋升 ⇒ in-progress；无关联 ⇒ gap）', () => {
  const records = [{ id: 'AC-X', goal: 'GOAL-001', status: 'active' }];
  // needs-human ⇒ blocked-needs-human（正）
  const blocked = computeGoalGaps(records, [{ id: 't', status: 'needs-human', goalAc: 'AC-X' }])[0];
  // ready + judgment 判其可晋升（不在 excluded）⇒ in-progress
  const judgment = { eligibleTodoIds: new Set(), excludedReadyIds: new Set() };
  const inProgress = computeGoalGaps(records, [{ id: 't', status: 'ready', goalAc: 'AC-X' }], judgment)[0];
  // taskFacts 不含该 goalAc ⇒ gap、taskCount=0
  const gap = computeGoalGaps(records, [{ id: 'other', status: 'todo', goalAc: 'AC-OTHER' }])[0];
  assert.equal(blocked.state, 'blocked-needs-human');
  assert.equal(blocked.taskCount, 1);
  assert.equal(inProgress.state, 'in-progress');
  assert.equal(gap.state, 'gap');
  assert.equal(gap.taskCount, 0);
  // 三次断言的 state 必须两两不等（判据能取假）
  assert.notEqual(blocked.state, inProgress.state, 'blocked-needs-human ≠ in-progress');
  assert.notEqual(blocked.state, gap.state, 'blocked-needs-human ≠ gap');
  assert.notEqual(inProgress.state, gap.state, 'in-progress ≠ gap');
});


test('AC3: 负控制——两种成因不互相误判（needs-human 不判成 promotion；过不了晋升门的 todo 不判成 needs-human）', () => {
  const records = [{ id: 'AC-X', goal: 'GOAL-001', status: 'active' }];
  const judgment = { eligibleTodoIds: new Set(['t-ok']), excludedReadyIds: new Set(['t-ready-excluded']) };
  // ① needs-human 正控 + promotion / dispatch 负控：needs-human 这条绝不落成另外两态
  const nh = computeGoalGaps(records, [{ id: 't-nh', status: 'needs-human', goalAc: 'AC-X' }], judgment)[0];
  assert.equal(nh.state, 'blocked-needs-human');
  assert.notEqual(nh.state, 'blocked-promotion', 'needs-human 不被判成 blocked-promotion');
  assert.notEqual(nh.state, 'blocked-dispatch', 'needs-human 不被判成 blocked-dispatch');
  // ② promotion 正控 + needs-human 负控：一条不合格的 todo 不是「需要人处理」
  const promo = computeGoalGaps(records, [{ id: 't-bad-todo', status: 'todo', goalAc: 'AC-X' }], judgment)[0];
  assert.equal(promo.state, 'blocked-promotion');
  assert.notEqual(promo.state, 'blocked-needs-human', 'todo 过不了晋升门不被判成 blocked-needs-human');
  // ③ dispatch 正控 + promotion 负控：一条被 pool 排除的 ready 不是「缺四件套」（它已经 ready 了）
  const disp = computeGoalGaps(records, [{ id: 't-ready-excluded', status: 'ready', goalAc: 'AC-X' }], judgment)[0];
  assert.equal(disp.state, 'blocked-dispatch');
  assert.notEqual(disp.state, 'blocked-promotion', 'ready 被排除不被判成 blocked-promotion');
  // ④ 混合成因：needs-human 优先（人的决定解开其余一切），但 blocker.tasks 逐条保留各自成因
  const mixed = computeGoalGaps(records, [
    { id: 't-nh', status: 'needs-human', goalAc: 'AC-X' },
    { id: 't-bad-todo', status: 'todo', goalAc: 'AC-X' },
  ], judgment)[0];
  assert.equal(mixed.state, 'blocked-needs-human', 'needs-human 优先级最高');
  assert.deepEqual(mixed.blocker.tasks, [
    { id: 't-bad-todo', cause: 'blocked-promotion' },
    { id: 't-nh', cause: 'blocked-needs-human' },
  ], '⛔ 第二种成因不被压在第一种下面（硬规则 3 枚举）');
  // ⑤ 混合且有一条可自行前进 ⇒ 不是阻断（in-progress），⛔ 不被「有 stuck」布尔化误判
  const progressing = computeGoalGaps(records, [
    { id: 't-nh', status: 'needs-human', goalAc: 'AC-X' },
    { id: 't-ok', status: 'todo', goalAc: 'AC-X' },
  ], judgment)[0];
  assert.equal(progressing.state, 'in-progress', '有一条能自己走 ⇒ 整组不是 blocked');
  assert.equal(progressing.blocker, undefined);
});


test('关联任务全为 done：判据只读工作产物 ⇒ workable（照常立案）；零关联任务 ⇒ gap（负控制）', () => {
  const records = [{ id: 'AC-X', goal: 'GOAL-001', status: 'active', criterion: 'test -f src/x.ts' }];
  // 正：关联任务全部 done + 判据只读仓库内工作产物 ⇒ workable（还有 worker 能改变它），taskCount=关联数（枚举，非布尔化）。
  const gaps = computeGoalGaps(records, [{ id: 't', status: 'done', goalAc: 'AC-X' }]);
  assert.equal(gaps.length, 1);
  assert.equal(gaps[0].state, 'workable');
  assert.equal(gaps[0].taskCount, 1);
  // superseded 同理——有关联任务但无牵引（工作已关闭）⇒ workable，⛔ 不再与「零关联」同判 gap。
  const gaps2 = computeGoalGaps(records, [{ id: 't', status: 'superseded', goalAc: 'AC-X' }]);
  assert.equal(gaps2[0].state, 'workable');
  assert.equal(gaps2[0].taskCount, 1);
  // 负控制：零关联任务（goal_ac 指向别处）⇒ gap（真缺口不被误放）。
  const gaps3 = computeGoalGaps(records, [{ id: 'other', status: 'todo', goalAc: 'AC-OTHER' }]);
  assert.equal(gaps3[0].state, 'gap');
  assert.equal(gaps3[0].taskCount, 0);
});

// ── gap-done-unresolved-conflates-workable-with-world-gated：有关联任务但全非牵引时，按【判据载体】
//    机械三分（workable / world-gated / unclassified），⛔ 不再压成一个 done-unresolved（终点黑洞）──

test('AC1：判据读生产载体（.quay/<file>）⇒ world-gated（独立取值，⛔ 不立案）', () => {
  const records = [{
    id: 'AC-X', goal: 'GOAL-001', status: 'active',
    criterion: 'python3 - <<P\nimport json\nfor ln in open(".quay/ci-runs.jsonl"):\n  print(json.loads(ln))\nP',
  }];
  const gaps = computeGoalGaps(records, [{ id: 't', status: 'done', goalAc: 'AC-X' }]);
  assert.equal(gaps[0].state, 'world-gated', '判据读生产载体 ⇒ 真值是未来生产事件 ⇒ world-gated');
  assert.equal(gaps[0].taskCount, 1, 'taskCount 枚举关联数（⛔ 非布尔化）');
  assert.equal(isFilingGapState(gaps[0].state), false, 'world-gated ⛔ 不消耗 spawn 名额（无 worker 能产出该事件）');
});

test('AC5：「读不到 / 解析不出判据」⇒ unclassified（既不与 workable 也不与 world-gated 同形，硬规则 3b）', () => {
  const records = [{ id: 'AC-X', goal: 'GOAL-001', status: 'active' }]; // criterion 缺失 ⇒ 读不到
  const gaps = computeGoalGaps(records, [{ id: 't', status: 'done', goalAc: 'AC-X' }]);
  assert.equal(gaps[0].state, 'unclassified');
  assert.equal(gaps[0].taskCount, 1);
  assert.equal(isFilingGapState(gaps[0].state), false, 'unclassified ⛔ 不消耗 spawn 名额');
});

test('AC1/AC3/AC5 三态逐一不同形：workable / world-gated / unclassified 互不相等', () => {
  const mk = (criterion) => ({ id: 'AC-X', goal: 'GOAL-001', status: 'active', ...(criterion === undefined ? {} : { criterion }) });
  const done = [{ id: 't', status: 'done', goalAc: 'AC-X' }];
  const workable = computeGoalGaps([mk('test -f src/x.ts')], done)[0];
  const world = computeGoalGaps([mk('cat .quay/release-branch-finish.jsonl')], done)[0];
  const unk = computeGoalGaps([mk(undefined)], done)[0];
  assert.equal(workable.state, 'workable');
  assert.equal(world.state, 'world-gated');
  assert.equal(unk.state, 'unclassified');
  assert.equal(new Set([workable.state, world.state, unk.state]).size, 3, '三态互不同形（硬规则 3b）');
  // 立案面：只有 workable 该立案（AC2 的正半边 + AC1/AC5 的负半边）
  assert.deepEqual([workable, world, unk].map((g) => isFilingGapState(g.state)), [true, false, false]);
});

test('AC1 谓词（按位置判定）：readsProductionCarrier 只认 `.quay/<file>` 路径 token', () => {
  assert.equal(readsProductionCarrier('cat .quay/ci-runs.jsonl'), true);
  assert.equal(readsProductionCarrier('T=/x; for f in $T/.quay/fan-in-*.log; do :; done'), true, '第三方项目里的 .quay/ 载体同样算');
  assert.equal(readsProductionCarrier('d="$T/.quay"; glob(d + "/fan-in-*.log")'), true, '`.quay` 目录本身（+ 其下 glob）也算——AC-318 的形态');
  assert.equal(readsProductionCarrier('test -f src/x.ts && exit 0'), false, '仓库内工作产物不是生产载体');
  assert.equal(readsProductionCarrier('grep -c my.quay/x notes.md'), false, '成词要求：`my.quay/` 这个子串不算');
  assert.equal(readsProductionCarrier('grep -c .quayx notes.md'), false, '成词要求：`.quayx` 这个子串不算');
  assert.equal(readsProductionCarrier(''), false);
  assert.deepEqual(productionCarriersOf('a .quay/ci-runs.jsonl b .quay/ci-runs.jsonl c .quay/release-branch-finish.jsonl'),
    ['.quay/ci-runs.jsonl', '.quay/release-branch-finish.jsonl'], '去重保序');
  assert.equal(classifyCriterionKind(undefined), 'unclassified');
  assert.equal(classifyCriterionKind('   '), 'unclassified', '空/纯空白 ⇒ 读不到 ⇒ unclassified');
  assert.equal(classifyCriterionKind('exit 1'), 'workable');
  assert.deepEqual([...CRITERION_KINDS].sort(), ['unclassified', 'workable', 'world-gated']);
});

test('AC2：workable 进入 runGapSpawnPass 选取面；world-gated / unclassified 不进入', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-driver-3way-'));
  try {
    const records = [
      { id: 'GOAL-001', title: 'g', status: 'active' },
      { id: 'AC-W', goal: 'GOAL-001', title: 'w', expect: 'e', status: 'active', criterion: 'test -f src/x.ts' },
      { id: 'AC-G', goal: 'GOAL-001', title: 'g2', expect: 'e', status: 'active', criterion: 'cat .quay/ci-runs.jsonl' },
      { id: 'AC-U', goal: 'GOAL-001', title: 'u', expect: 'e', status: 'active' },
    ];
    const taskFacts = [
      { id: 't-w', status: 'done', goalAc: 'AC-W' },
      { id: 't-g', status: 'done', goalAc: 'AC-G' },
      { id: 't-u', status: 'done', goalAc: 'AC-U' },
    ];
    const gaps = computeGoalGaps(records, taskFacts);
    assert.deepEqual(gaps.map((g) => g.state), ['workable', 'world-gated', 'unclassified'], '三条各落一态、逐条不同形');
    const r = runGapSpawnPass(gaps, records, tmp, { gapWorkerCmd: 'true', resourceGateArgv: ['true'], spawnCap: 5 });
    assert.deepEqual(r.outcomes.map((o) => o.ac), ['AC-W'], '选取面 = 只要 workable（AC2 正控制 + AC1/AC5 负控制）');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── 关联任务翻 done 后 computeGoalGaps 不再报 gap（=每轮 spawn 立案）；具体落哪个非牵引态由
//    判据载体决定（workable / world-gated / unclassified，见上面三态分叉的用例）。与「零关联任务
//    ⇒ gap」不同形（硬规则 3：枚举不布尔，每种成因不同处置）。
//    （gap-goal-gap-done-task-not-traction-respawns-every-round +
//      gap-done-unresolved-conflates-workable-with-world-gated）


test('AC2 词表可区分：GapState 含 workable/world-gated/unclassified，与 gap/in-progress 两两不同（读源 + 行为判定）', () => {
  // 词表已上收 Core（gap-goal-next-projection：同一套词表有两个消费者——本 driver 写 `goal-next` fact、
  // Core CLI `quay goal next` 读它；两处各写一份就是硬规则 5b 的漂移）。⇒ 「读源」半边读 Core 的**唯一
  // 定义处**，driver 侧另 pin 一条「仍经 Layer 0 的导入面 re-export」，既有导入面不变。断言强度不降：
  // 原来的字面量断言在 goal-driver.ts 上，现在拆成「Core 定义 + driver 取符号」两半。
  const coreSrc = fs.readFileSync(new URL('../../packages/quay/src/core/goal-analysis.ts', import.meta.url), 'utf8');
  assert.match(coreSrc, /export type GapState =\s*\|\s*"in-progress"\s*\|\s*"gap"\s*\|\s*"workable"\s*\|\s*"world-gated"\s*\|\s*"unclassified"\s*\|\s*"stalled"\s*\|\s*"blocked-needs-human"\s*\|\s*"blocked-promotion"\s*\|\s*"blocked-dispatch"\s*\|\s*"not-evaluated"/, 'GapState 词表含 workable/world-gated/unclassified + blocked 三态（Core 唯一定义处）');
  const driverSrc = fs.readFileSync(new URL('../scripts/goal-driver.ts', import.meta.url), 'utf8');
  assert.match(driverSrc, /export type \{ GapState \} from "\.\/driver-runtime\.ts"/, 'driver 仍经 driver-runtime 的 Core 导入面 re-export GapState（既有导入面不变）');
  const workRec = { id: 'AC-X', goal: 'GOAL-001', status: 'active', criterion: 'test -f src/x.ts' };
  const worldRec = { id: 'AC-X', goal: 'GOAL-001', status: 'active', criterion: 'cat .quay/ci-runs.jsonl' };
  const unkRec = { id: 'AC-X', goal: 'GOAL-001', status: 'active' };
  const done = [{ id: 't', status: 'done', goalAc: 'AC-X' }];
  const workable = computeGoalGaps([workRec], done)[0];
  const world = computeGoalGaps([worldRec], done)[0];
  const unk = computeGoalGaps([unkRec], done)[0];
  const gap = computeGoalGaps([workRec], [{ id: 'other', status: 'todo', goalAc: 'AC-OTHER' }])[0];
  const inProg = computeGoalGaps([workRec], [{ id: 't', status: 'ready', goalAc: 'AC-X' }], { eligibleTodoIds: new Set(), excludedReadyIds: new Set() })[0];
  assert.equal(workable.state, 'workable');
  assert.equal(world.state, 'world-gated');
  assert.equal(unk.state, 'unclassified');
  assert.equal(gap.state, 'gap');
  assert.equal(inProg.state, 'in-progress');
  const all = [workable.state, world.state, unk.state, gap.state, inProg.state];
  assert.equal(new Set(all).size, 5, '五个取值两两不同形（硬规则 3b：⛔ 不给两种成因共用输出）');
});


test('AC3 两处同修：牵引判定收进 isTractionStatus，字面量重复已消除（读源判定）', () => {
  const src = fs.readFileSync(new URL('../scripts/goal-driver.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(src, /status === "todo" \|\| t\.status === "ready"/, '字面量重复已消除');
  // isTractionStatus 定义一次、被 computeGoalGaps 与 triageDraftAc 调用（≥2 调用点）。
  const calls = (src.match(/isTractionStatus\(/g) ?? []).length;
  assert.ok(calls >= 2, `isTractionStatus 调用点 ≥ 2（实测 ${calls}）`);
});


test('AC4: blocked-* 不消耗 spawn 名额（选取面只取 state==="gap"）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-driver-stalledspawn-'));
  try {
    const records = [
      { id: 'GOAL-001', title: 'g', status: 'active' },
      { id: 'AC-158', goal: 'GOAL-001', title: 'a158', expect: 'e', status: 'active' },
      { id: 'AC-159', goal: 'GOAL-001', title: 'a159', expect: 'e2', status: 'active' },
    ];
    const gaps = [
      { goal: 'GOAL-001', ac: 'AC-158', state: 'blocked-promotion', taskCount: 1 },
      { goal: 'GOAL-001', ac: 'AC-159', state: 'gap', taskCount: 0 },
    ];
    const r = runGapSpawnPass(gaps, records, tmp, { gapWorkerCmd: 'true', resourceGateArgv: ['true'], spawnCap: 3 });
    assert.equal(r.spawned, 1, '只有 AC-159 一条 gap ⇒ spawn 1');
    // 选取结果的 ac 集合与仅 state==="gap" 的子集逐一相等（blocked-* 不在选取面）
    const gapOnlyAcs = gaps.filter((g) => g.state === 'gap').map((g) => g.ac);
    assert.deepEqual(r.outcomes.map((o) => o.ac), gapOnlyAcs);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});


test('goalSpawnCap: 读 drivers.yml goal.spawn_cap；explicit 优先；缺失回退缺省（⛔ 不写死）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-driver-cap-'));
  try {
    assert.equal(goalSpawnCap(tmp), GOAL_SPAWN_CAP_DEFAULT, '无 drivers.yml ⇒ 缺省');
    assert.equal(goalSpawnCap(tmp, 1), 1, 'explicit 优先');
    fs.mkdirSync(path.join(tmp, 'plugin', 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'plugin', 'scripts', 'drivers.yml'), 'kinds:\n  goal:\n    spawn_cap: 1\n', 'utf8');
    assert.equal(goalSpawnCap(tmp), 1, 'drivers.yml goal.spawn_cap=1 ⇒ 读配置');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});


test('goalGapWorkerTimeoutMs: 三级回退（explicit → drivers.yml → 缺省）；缺省 > 实测 602.9s（⛔ 不写死）', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-driver-timeoutcfg-'));
  try {
    assert.equal(goalGapWorkerTimeoutMs(tmp), GAP_WORKER_TIMEOUT_MS_DEFAULT, '无 drivers.yml ⇒ 缺省');
    assert.ok(GAP_WORKER_TIMEOUT_MS_DEFAULT > 602_900, `缺省 ${GAP_WORKER_TIMEOUT_MS_DEFAULT} 必须 > 实测 602.9s（602900ms）`);
    assert.equal(goalGapWorkerTimeoutMs(tmp, 12345), 12345, 'explicit 优先');
    fs.mkdirSync(path.join(tmp, 'plugin', 'scripts'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'plugin', 'scripts', 'drivers.yml'), 'kinds:\n  goal:\n    gap_worker_timeout_ms: 60000\n', 'utf8');
    assert.equal(goalGapWorkerTimeoutMs(tmp), 60000, 'drivers.yml goal.gap_worker_timeout_ms=60000 ⇒ 读配置（解析结果，非字面量）');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});


test('buildGapWorkerPrompt: 含 quay-file-task 去重指令 + 顶层 goal_ac 指令（AC7 不重复立案）', () => {
  const p = buildGapWorkerPrompt({ goal: 'GOAL-001', ac: 'AC-185', state: 'gap', taskCount: 0 }, 'g-title', 'ac-title', 'expect', '/repo');
  assert.ok(p.includes('quay-file-task'), 'prompt 必须点名 quay-file-task');
  assert.ok(p.includes('MECHANISM-BASED dedup'), 'prompt 必须含按机制去重指令');
  assert.ok(p.includes('goal_ac: AC-185'), 'prompt 必须要求顶层 goal_ac');
  assert.ok(p.includes('needs-human'), 'prompt 必须说明 needs-human 也不重复立案');
});

// gap-meta-buildgapworkerprompt：注册名是 `quay:quay-file-task`（插件命名空间），裸名 `quay-file-task`
// 让被派发的 filing agent 的 Skill 调用返回 `Unknown skill: quay-file-task` —— 立案回路静默丢掉执行者
// （driver 侧只看到「agent 没落盘」；corpus 读数 9 个不同会话命中）。与本文件上方 goal_get 全限定名
// 是【同一个 prompt 上的兄弟实例】（硬规则 5b）：修了一个名字，同行另一个没修。
test('gap-filing prompts: 任何状态分支都不得出现裸 quay-file-task（gap-meta-buildgapworkerprompt）', () => {
  const prompts = [
    ...['gap', 'workable', 'standing-violated', 'frozen-violated'].map((state) => [
      `gap:${state}`,
      buildGapWorkerPrompt({ goal: 'GOAL-001', ac: 'AC-185', state, taskCount: 0 }, 'g', 'a', 'e', '/repo'),
    ]),
    ['sufficiency-followup', buildSufficiencyFollowupPrompt({ id: 'GOAL-001', title: 't', body: '## 退出条件\nx' }, [], '/repo', 0)],
  ];
  for (const [name, prompt] of prompts) {
    assert.ok(prompt.includes('quay:quay-file-task'), `${name} prompt 必须点名含命名空间的技能名`);
    assert.equal(
      (prompt.match(/(?<!quay:)quay-file-task/g) || []).length,
      0,
      `${name} prompt 出现裸 quay-file-task（Skill 调用必报 Unknown skill）`,
    );
  }
});

// gap-goal-get-meta-get-mcp-name-collision：gap-worker prompt 曾逐字写「(goal_get MCP)」——一个在
// Core 聚合器上【根本不存在】的工具。2026-10-03 实测：被此 prompt 派发的 agent 遂去调名称最接近的
// `meta_get`，拿到 `no such META: AC-326`，再回落 grep。修法两半（⛔ 只有一半时该 bug 仍会复发）：
// ① 聚合器补上 goal_*（mcp-handlers.ts 的 registerGoalHandlers —— 由 packages/quay/test/mcp-goal.test.mjs
//    以真实 MCP 调用钉住）；② 本 prompt 点名【含命名空间的完整工具名】，让「最接近的名字替换」不再可能。
test('buildGapWorkerPrompt: 点名 goal_get 的完整聚合器工具名（AC2；与本任务聚合器半边配对）', () => {
  const p = buildGapWorkerPrompt({ goal: 'GOAL-001', ac: 'AC-326', state: 'gap', taskCount: 0 }, 'g', 'a', 'e', '/repo');
  assert.ok(p.includes('mcp__plugin_quay_quay__goal_get'), 'prompt 必须点名聚合器上的完整工具名（否则 agent 会退到最近名 meta_get）');
  assert.ok(!p.includes('(goal_get MCP)'), '⛔ 旧的「(goal_get MCP)」占位措辞不得残留（它曾诱导 meta_get 误调）');
});

// ── gap-goal-active-ac-gap-classification-ignores-round-verdict：① active-AC 缺口分类（count===0
//    分支）必须【先读本轮判据读数】，而不是只按判据文本。
//
//    形态（2026-10-03 实测 AC-327）：一条判据可以在正文里【没有任何 `.quay/` token】的情况下**自陈无法
//    评估**——criterion exit 3 ⇒ `gateCriterion` 判 `not-evaluated`（真值等的是世界/人的动作：人跑完试点
//    后 develop first-parent 上出现恰一个 `goal/<id>` 合并提交）。旧实现只做文本分类（`classifyCriterionKind`）
//    ⇒ 判成 `workable` ⇒ 每轮立案一个**无论产出什么都改不了它真值**的 gap worker。实测同一轮
//    `.quay/goal-round.jsonl`：`criteria` 里 AC-327 `verdict: "not-evaluated"`，`gaps` 里却 `state: "workable"`、
//    `spawned: 1`。⇒ count===0 分支新增前置：`verdicts` 入参（pass 1 的 `criteria[]` 投影）。
//    ⛔ 三态互不同形（硬规则 3b），且缺值回落今日行为（⛔ 缺值 ≠ 为假，硬规则 6）。

test('AC1: count===0 分支先读本轮 verdict——not-evaluated 独占一态（taskCount null、不立案）；fail / 缺值回落文本分类', () => {
  // criterion 无 `.quay/` token ⇒ 文本分类会是 `workable`（本用例的对照基线：新旧实现的唯一分歧就在这里）。
  const records = [{ id: 'AC-X', goal: 'GOAL-001', status: 'active', criterion: 'test -f src/x.ts' }];
  const done = [{ id: 't', status: 'done', goalAc: 'AC-X' }];

  // ① 本轮 verdict=not-evaluated ⇒ 独立取值 not-evaluated（taskCount null）+ ⛔ 不消耗 spawn 名额。
  const ne = computeGoalGaps(records, done, null, null, null, null, null, new Map([['AC-X', 'not-evaluated']]))[0];
  assert.equal(ne.state, 'not-evaluated', '判据自陈无法评估 ⇒ 不得被当 workable（硬规则 3b）');
  assert.equal(ne.taskCount, null, 'not-evaluated 的 taskCount 是 null（⛔ 与 0 不同形）');
  assert.equal(isFilingGapState(ne.state), false, 'not-evaluated ⛔ 不 spawn（这正是本任务要消除的空转面）');

  // ② 本轮 verdict=fail ⇒ 维持今日行为（按判据载体三分），逐字不变 ⇒ 无生产载体 ⇒ workable（照常立案）。
  const fail = computeGoalGaps(records, done, null, null, null, null, null, new Map([['AC-X', 'fail']]))[0];
  assert.equal(fail.state, 'workable', 'fail ⇒ 回落文本分类（⛔ 不与 not-evaluated 同形）');
  assert.equal(fail.taskCount, 1, 'taskCount 仍是枚举关联数');
  assert.equal(isFilingGapState(fail.state), true);
  // ②b fail 分支逐字不变：判据读生产载体时仍按文本判 world-gated（⛔ 不是「fail ⇒ 一律 workable」）。
  const worldRec = [{ id: 'AC-X', goal: 'GOAL-001', status: 'active', criterion: 'cat .quay/ci-runs.jsonl' }];
  const wf = computeGoalGaps(worldRec, done, null, null, null, null, null, new Map([['AC-X', 'fail']]))[0];
  assert.equal(wf.state, 'world-gated', 'fail ⇒ 仍走 classifyCriterionKind 三分（text 载体判 world-gated）');

  // ③ 负控制：不传 verdict（缺省 null）⇒ workable（⛔ 缺值 ≠ 为假，硬规则 6——「查不成」不得静默变成「不立案」）。
  const missing = computeGoalGaps(records, done)[0];
  assert.equal(missing.state, 'workable', '缺值回落今日行为，⛔ 不伪装成 not-evaluated');
  assert.equal(missing.taskCount, 1);

  // ③b 同形负控制：传了 map 但不含这一项 ⇒ 同样回落（⛔ 不是「map 存在 ⇒ 一律 not-evaluated」）。
  const absent = computeGoalGaps(records, done, null, null, null, null, null, new Map())[0];
  assert.equal(absent.state, 'workable', 'map 里没有该 AC ⇒ 回落文本分类（逐项读，⛔ 不整表化）');
  assert.equal(absent.taskCount, 1);

  // 三态互不同形（硬规则 3b）：not-evaluated 与两个 workable 回落取值可区分。
  assert.notEqual(ne.state, fail.state, 'not-evaluated ≠ fail 的回落落点');
  assert.notEqual(ne.state, missing.state, 'not-evaluated ≠ 缺值的回落落点');
});

// ── gap-ac903-retired-goal-active-ac-phantom-workable-spawn：① active-AC 缺口分类（count===0 分支）
//    必须按【GOAL 记录】区分「所属 GOAL 非 active ⇒ 本轮从不被 gate」。pass 1 只遍历【active GOAL 的 AC】
//    （`goal-driver.ts` 的 `for (const goal of activeGoals)`，:3479 一带）⇒ 一条 retired/achieved GOAL 名下
//    的 active AC **结构上从不被 gate**，`verdicts` 里**根本没有它的键**（⛔ 不是值为 `not-evaluated`）。
//    旧实现把这个「缺键」与 `fail` 一起回落文本分类（`classifyCriterionKind`）⇒ 判成 `workable` ⇒ 每轮
//    spawn 一条**无论产出什么都改不了它真值**的 worker（实测 AC-903，2026-10-03，每轮
//    `goal-gaps {"ac":"AC-903","state":"workable","taskCount":2}`，而判据此刻 exit 0）。硬规则 6：
//    缺值 = 未查 ≠ 为假 ⇒ 独立取值 `not-evaluated`（taskCount null，⛔ 不立案）。
//    ⛔ 闭环的另一半：判据只在 **GOAL 记录存在且非 active** 时成立；GOAL 记录**整个缺失**是真正的缺值，
//    保持今日行为（回落）——由上面 AC1 用例的 ③/③b 负控制钉住（那条 fixture 不含 GOAL 记录）。

test('AC903: 所属 GOAL 非 active 的 active AC + verdict 缺键 ⇒ not-evaluated（⛔ 不回落成可立案 workable）', () => {
  // 判据正文无 `.quay/` token ⇒ 文本分类会是 `workable`（本用例的对照基线：新旧实现的唯一分歧就在这里）。
  const retiredGoal = [
    { id: 'GOAL-903', kind: 'goal', status: 'retired' },
    { id: 'AC-903', goal: 'GOAL-903', status: 'active', criterion: 'test -f src/x.ts' },
  ];
  const done = [
    { id: 'T-903-drill', status: 'done', goalAc: 'AC-903' },
    { id: 'gap-goal903-drill-landing-missing', status: 'done', goalAc: 'AC-903' },
  ];

  // ① 本轮 verdicts 不含 AC-903（该键结构上缺失）⇒ 独立取值 not-evaluated（taskCount null）+ ⛔ 不立案。
  const g = computeGoalGaps(retiredGoal, done, null, null, null, null, null, new Map())[0];
  assert.equal(g.state, 'not-evaluated', '从未被 gate 的缺键不得回落文本分类成 workable（硬规则 6）');
  assert.equal(g.taskCount, null, 'not-evaluated 的 taskCount 是 null（⛔ 与 0 不同形）');
  assert.equal(isFilingGapState(g.state), false, 'not-evaluated ⛔ 不消耗 spawn 名额（本任务要消除的空转面）');
  // 不传 verdicts（缺省 null）是同一形态：GOAL 非 active ⇒ 该 AC 本就从不被 gate ⇒ 同样 not-evaluated。
  const gDefault = computeGoalGaps(retiredGoal, done)[0];
  assert.equal(gDefault.state, 'not-evaluated', '未传 verdicts 也是同一形态（GOAL 非 active ⇒ 结构上从不被 gate）');
  assert.equal(gDefault.taskCount, null);

  // ② 负控制 A：GOAL 记录**整个缺失**（不是「一条非 active 的已知记录」）⇒ 保持今日行为（回落文本分类 = workable）。
  //    ⛔ 不从「找不到 GOAL」推断「GOAL 已 retired」（缺值 = 未查 ≠ 为假，硬规则 6）。
  const noGoalRecord = [{ id: 'AC-X', goal: 'GOAL-404', status: 'active', criterion: 'test -f src/x.ts' }];
  const orphan = computeGoalGaps(noGoalRecord, [{ id: 't', status: 'done', goalAc: 'AC-X' }])[0];
  assert.equal(orphan.state, 'workable', 'GOAL 记录缺失 ⇒ 真缺值，回落今日行为（⛔ 不伪装成 retired）');

  // ③ 负控制 B：GOAL **存在且 active** ⇒ 缺键照旧回落文本分类（pass 1 本会 gate 它，缺键是异常，⛔ 不一律 not-evaluated）。
  const activeGoal = [
    { id: 'GOAL-001', kind: 'goal', status: 'active' },
    { id: 'AC-X', goal: 'GOAL-001', status: 'active', criterion: 'test -f src/x.ts' },
  ];
  const active = computeGoalGaps(activeGoal, [{ id: 't', status: 'done', goalAc: 'AC-X' }], null, null, null, null, null, new Map())[0];
  assert.equal(active.state, 'workable', 'GOAL active ⇒ 缺键回落文本分类（⛔ 不是「凡缺键 ⇒ not-evaluated」）');

  // 三态互不同形（硬规则 3b）：not-evaluated 与两个 workable 回落取值可区分。
  assert.notEqual(g.state, orphan.state);
  assert.notEqual(g.state, active.state);
  assert.equal(orphan.state, active.state, '两个 workable 回落取值同形是预期的（同一条回落路径）');
});

test('AC2（端到端）: criterion 自陈 exit 3 的 active AC ⇒ 该轮 gaps 落 not-evaluated、gap_spawns 不含它、spawned 不因它 +1', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-driver-acverdict-'));
  try {
    fs.mkdirSync(path.join(tmp, 'goals'), { recursive: true });
    fs.mkdirSync(path.join(tmp, 'tasks'), { recursive: true });
    fs.mkdirSync(path.join(tmp, '.quay'), { recursive: true });
    writeStandingGoalFile(tmp, { id: 'GOAL-001', status: 'active', kind: 'goal' });
    // 唯一 active AC：criterion 自陈无法评估（exit 3 ⇒ goal-store gate 判 not-evaluated），正文无 `.quay/` token。
    writeStandingGoalFile(tmp, { id: 'AC-001', status: 'active', kind: 'criterion', goal: 'GOAL-001', criterion: 'echo "NOT-EVALUATED: 试点未跑" >&2; exit 3' });
    // 唯一关联任务 `done` ⇒ count===0（旧实现据此文本分类成 workable ⇒ 每轮空转 spawn）。
    fs.writeFileSync(path.join(tmp, 'tasks', 'gap-a.md'), '---\nid: gap-a\nstatus: done\ngoal_ac: AC-001\n---\nbody\n', 'utf8');

    const { fact } = await runGoalRound(tmp, {
      scriptRoot: repoRoot, gapWorkerCmd: 'true', resourceGateArgv: ['true'],
    });
    const v = fact.value;
    // 前置自检：判据这一轮真的跑出了 not-evaluated（⛔ 不是「判据根本没被 gate」——那是另一种成因）。
    const crit = v.criteria.find((c) => c.id === 'AC-001');
    assert.ok(crit, `AC-001 必须在本轮 criteria 里（实测 criteria=${v.criteria.map((c) => c.id).join(',')}）`);
    assert.equal(crit.verdict, 'not-evaluated', 'criterion exit 3 ⇒ 本轮 verdict=not-evaluated');

    const gap = v.gaps.find((g) => g.ac === 'AC-001');
    assert.ok(gap, 'AC-001 必须在 gaps 里');
    assert.equal(gap.state, 'not-evaluated', '自陈无法评估 ⇒ state=not-evaluated（不再误判 workable）');
    assert.equal(gap.taskCount, null, 'taskCount null（⛔ 与 0 不同形）');

    // spawn 面：该 AC 不进选取面 ⇒ spawned 不因它 +1（本 fixture 里它是唯一候选 ⇒ 恒 0）。
    assert.deepEqual(v.gap_spawns.map((o) => o.ac), [], `gap_spawns 不含该 AC（实测 ${JSON.stringify(v.gap_spawns.map((o) => o.ac))}）`);
    assert.equal(v.spawned, 0, 'spawned=0（⛔ 不因一条自陈无法评估的判据空转一个名额）');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

// ── gap-goal-driver-hardcoded-120s-spawn-kill-preempts-record-timeout-and-orphans-goal-locks ──────
//
// 缺陷：driver 给每条 goal-store 子进程套了一个写死的 120s SIGKILL，覆盖了 record 自己声明的
// `timeoutMs`（4 个项目实测 104 次 `spawn timeout after 120000ms`），并在写路径里把持锁的 child
// 杀掉、留下 `goals/<id>.lock` 挡住 fan-in ff。修法：外层上限从**内层 deadline 派生**（AC1），
// 杀掉持锁 child 后**按 pid** 清孤儿锁（AC4）。

test('AC1: goalDriverChildTimeoutMs 对每个 inner 都严格大于 inner（gate 与 activation 两条路径）', () => {
  for (const inner of [60_000, 150_000, 600_000]) {
    const gate = goalDriverChildTimeoutMs(inner, 'gate', {});
    const act = goalDriverChildTimeoutMs(inner, 'activation', {});
    assert.ok(gate > inner, `gate 外层(${gate}) 必须严格大于 inner(${inner})`);
    assert.ok(act > inner, `activation 外层(${act}) 必须严格大于 inner(${inner})`);
    // activation 还要容下 P6b fidelity judge（criterion timeout ⇒ 不跳 judge ⇒ 两者相加）。
    assert.ok(act > gate, `activation 外层(${act}) 必须大于 gate 外层(${gate})（多一个 judge 预算）`);
  }
  // 无 record 字段 ⇒ 走共享 env/default 链，仍是有限正数（⛔ 不回退到 0/NaN）。
  assert.ok(goalDriverChildTimeoutMs(undefined, 'gate', {}) > 0);
});

test('AC1 负控制: gate/activation 站点绑定派生值，⛔ 不保留 120s 字面量（改回 ⇒ 本测试红）', () => {
  // `gateCriterion` 的单一实现在 meta-driver（goal-driver import + re-export；routine
  // semantic-dedup-scan finding `gate-criterion-driver-twin`）⇒ 判定跟着【定义】走，⛔ 不因为
  // 它被 re-export 就把这道负控制读成 0 命中（硬规则 3b）。
  const definingFileOf = {
    gateCriterion: 'plugin/scripts/meta-driver.ts',
    writeGoalStatus: 'plugin/scripts/goal-driver.ts',
  };
  const bodyOf = (name) => {
    const src = fs.readFileSync(path.join(repoRoot, definingFileOf[name]), 'utf8');
    const start = src.indexOf(`export async function ${name}(`);
    assert.notEqual(start, -1, `前置：${name} 必须在 ${definingFileOf[name]} 里定义（读成空串也会「0 命中」——同硬规则 3b）`);
    const end = src.indexOf('\nexport ', start + 1);
    const body = src.slice(start, end === -1 ? undefined : end);
    assert.ok(body.length > 0, `前置：${name} 体非空`);
    return body;
  };
  // 零计数半边（硬规则 2）：谓词先对着【已知为真】的旧写法干跑一次，证明它能命中。
  const knownTrue = 'const r = await runAsync(argv, { timeoutMs: CRITERION_TIMEOUT_MS, collectStderr: true });';
  assert.match(knownTrue, /timeoutMs:\s*CRITERION_TIMEOUT_MS/, '自检：谓词对旧的 120s 站点必须命中');
  for (const name of Object.keys(definingFileOf)) {
    const body = bodyOf(name);
    assert.match(body, /goalDriverChildTimeoutMs\(/, `${name} 必须从派生函数取外层上限`);
    assert.doesNotMatch(body, /timeoutMs:\s*CRITERION_TIMEOUT_MS/, `${name} ⛔ 不得保留 120s 字面量（负控制：把站点改回字面量 ⇒ 本行红）`);
  }
});

test('semantic-dedup: gateCriterion 只有一份定义（meta-driver），goal-driver 只 re-export', () => {
  // routine semantic-dedup-scan finding `gate-criterion-driver-twin`（同一 subject 5 周内复发 4 次——
  // 前几轮只记录未处置）。本测试把「合并后的形状」钉住：再在 goal-driver 里写第二份定义 ⇒ 红。
  const read = (rel) => fs.readFileSync(path.join(repoRoot, rel), 'utf8');
  const countDefs = (src) => (src.match(/export async function gateCriterion\(/g) || []).length;
  const metaSrc = read('plugin/scripts/meta-driver.ts');
  const goalSrc = read('plugin/scripts/goal-driver.ts');
  assert.equal(countDefs(metaSrc), 1, 'meta-driver 必须持有唯一一份 gateCriterion 定义');
  assert.equal(countDefs(goalSrc), 0, 'goal-driver ⛔ 不得再定义 gateCriterion（只能 re-export）');
  assert.match(goalSrc, /export \{ listGoalRecords, gateCriterion \};/, 'goal-driver 必须 re-export 既有 import 面');
  // 零计数半边（硬规则 2）：同一谓词对 goal-driver 里【已知存在】的定义必须命中——
  // 否则 `countDefs(goalSrc)===0` 只是在证明谓词坏掉，不是在证明没有副本。
  assert.equal(
    (goalSrc.match(/export async function writeGoalStatus\(/g) || []).length,
    1,
    '自检：谓词对 goal-driver 自己的定义命中（否则上一条的 0 是假绿）',
  );
});

test('AC4: 驱动杀掉持锁的 activate 子进程 ⇒ 孤儿 goals/<id>.lock 被按 pid 清除；pid 不匹配不删', async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'goal-lock-'));
  try {
    fs.mkdirSync(path.join(tmp, 'goals'), { recursive: true });
    fs.mkdirSync(path.join(tmp, '.quay'), { recursive: true });
    fs.writeFileSync(path.join(tmp, 'goals', 'GOAL-001-t.md'),
      '---\nid: GOAL-001\ntitle: t\nstatus: active\nkind: goal\norigin: test\n---\nbody\n', 'utf8');
    // 一条 draft AC：激活会跑 criterion（睡 5s）并跨过 driver 的 1.5s 外层上限 ⇒ 子进程**持锁**时被杀。
    fs.writeFileSync(path.join(tmp, 'goals', 'AC-001-t.md'),
      '---\nid: AC-001\ntitle: t\nstatus: draft\nkind: criterion\ngoal: GOAL-001\ncriterion: |\n  sleep 5; exit 0\nexpect: e\norigin: test\ntimeoutMs: 60000\n---\nbody\n', 'utf8');
    const lock = path.join(tmp, 'goals', 'AC-001.lock');

    // 负控制①（pid 守卫，直接量）：锁里是【别人的】pid ⇒ 不删；是本 child 的 pid ⇒ 删。
    fs.writeFileSync(lock, '999999', 'utf8');
    assert.equal(removeOrphanedGoalLock(tmp, 'AC-001', 424242), false, 'pid 不匹配 ⇒ ⛔ 不得删（可能被别人持有）');
    assert.equal(fs.existsSync(lock), true, '不匹配时锁必须还在');
    assert.equal(removeOrphanedGoalLock(tmp, 'AC-001', 999999), true, 'pid 匹配 ⇒ 删');
    assert.equal(fs.existsSync(lock), false, '匹配时锁被清除');

    // 正向（端到端，走 driver 的 spawn 路径）：短外层上限杀掉持锁 child，锁不得残留。
    const pending = writeGoalStatus(repoRoot, 'AC-001', 'active', tmp, {
      spawnTimeoutMs: 1500, recordTimeoutMs: 60000, actor: 'test', reason: 'ac4-lock',
    });
    // 空转防线（硬规则 2 的零计数半边）：先证明 child **真的持过锁**，否则「结束无锁」与「从没上锁」同形。
    let sawLock = false;
    for (let i = 0; i < 100 && !sawLock; i++) {
      if (fs.existsSync(lock)) sawLock = true;
      else await new Promise((r) => setTimeout(r, 50));
    }
    const w = await pending;
    assert.ok(sawLock, '前置：子进程必须真的持有过 goals/AC-001.lock（否则本判据空转）');
    assert.equal(w.ok, false, `被杀的 write 必须报失败（实测 ${w.reason}）`);
    assert.match(w.reason, /write spawn error: spawn timeout/, '失败成因是外层超时');
    assert.equal(fs.existsSync(lock), false, '⛔ 被杀 child 的孤儿锁必须被清除（否则挡住 fan-in ff）');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
