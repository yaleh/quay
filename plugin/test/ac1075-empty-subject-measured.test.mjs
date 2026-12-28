// @test-group engine
// ac1075-empty-subject-measured.test.mjs — AC-1075 判据的【回归锁】(tasks/gap-meta-a-task-that-names-an-ac-of-an-active-goal-must-d)
//
// 对象：GOAL-920 的 AC-1075（「命名 active goal 某条 AC 的任务必须声明 goal_ac」）。它的判据是一条
// `node -e '…'` shell 命令，读 cwd 下 `goals/` 与 `tasks/`，冲突时 exit 1 点名。
//
// 缺陷：空subject 臂把「量到零」与「读不到」折成了同一个取值 —— `judged===0` 直接
// `exit 3 NOT-EVALUATED`。于是当没有任何任务命名 active goal 的 AC 时，守卫连续 28 轮读成
// not-evaluated（`goal:AC-1075:verdict` count=28, value=not-evaluated），一个【已完成的扫描】
// 与【读不懂输入】同形（硬规则 3b）。
//
// 修法与这把锁的三条纪律：
//   ① **单一真相源**：判据文本从 goal store 读（`createGoalStore(<root>/goals).get('AC-1075')`），
//      ⛔ 测试里不内联副本 —— 判据被改坏时必须红，而不是回声。
//   ② **真执行**：判据是整条 shell 命令，按 acceptance-runner 的同一形态跑
//      （`spawnSync(cmd, {cwd, shell:true})`），⛔ 不把整条命令塞给 `node -e`。
//   ③ **能取假**：三条变异负控，每条只改一个分支，证明对应那一条断言在测东西（见文件末尾）。
//
// Run: node --test plugin/test/ac1075-empty-subject-measured.test.mjs

import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

// re-export 入口（Provider 的 re-export shim）——判据文本的单一真相源是 store 本身。
import { createGoalStore } from '../../packages/quay/src/core/goal-store.ts';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const selfPath = fileURLToPath(import.meta.url);

const store = createGoalStore(path.join(repoRoot, 'goals'));
const ac1075 = store.get('AC-1075');
const criterion = ac1075 && typeof ac1075.criterion === 'string' ? ac1075.criterion : '';

// 一个【真】工作区形状（.quay/config.yml + tasks/ + goals/）：判据今天只读 goals/ 与 tasks/，
// 但 fixture 按工作区造，将来判据升级成调 quay CLI 时这把锁不会因为 fixture 不是工作区而失真。
const WORKSPACE_CONFIG = `providers:
  native:
    enabled: true
    path: "./packages/quay-native"
    tasks_dir: "./tasks"
    mcp_entry: ["node", "./bin/quay-native.ts", "mcp"]
    env:
      QUAY_NATIVE_TASKS_DIR: "./tasks"
      QUAY_NATIVE_GOAL_DIR: "./goals"
`;

const tmpDirs = [];

// mkdtemp 的配对清理（tmp-leak-pairing-check / test-isolation-check 的 `carrier-array + after()`
// 形态）：每个 fixture 根都在这里被收走，⛔ 不留 /tmp 残骸。
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true });
});

/**
 * 造一个 fixture 根。`goals`/`tasks` 传 `null` ⇒ 该目录**不存在**（「读不到」臂）。
 * ⛔ 用 `null` 而非 `undefined` 当 sentinel：解构默认值对 `undefined` 生效，会把「不存在」
 * 悄悄变成「存在但是空的」——那正好抹掉本锁要区分的那一面。
 * `tasks` 是文件名 → 任务 frontmatter 的映射。
 */
function makeRoot({ goals = {}, tasks = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ac1075-lock-'));
  tmpDirs.push(root);
  fs.mkdirSync(path.join(root, '.quay'), { recursive: true });
  fs.writeFileSync(path.join(root, '.quay', 'config.yml'), WORKSPACE_CONFIG);
  if (goals !== null) {
    fs.mkdirSync(path.join(root, 'goals'), { recursive: true });
    for (const [name, fm] of Object.entries(goals)) {
      fs.writeFileSync(path.join(root, 'goals', name), `---\n${fm}\n---\n\nfixture body\n`);
    }
  }
  if (tasks !== null) {
    fs.mkdirSync(path.join(root, 'tasks'), { recursive: true });
    for (const [name, fm] of Object.entries(tasks)) {
      fs.writeFileSync(path.join(root, 'tasks', name), `---\n${fm}\n---\n\nfixture body\n`);
    }
  }
  return root;
}

/** 一个 active GOAL 加一条 active AC —— 即「subject 池里有货」的最小形状。 */
const ACTIVE_SUBJECT = {
  'GOAL-900-fixture.md': 'id: GOAL-900\ntitle: fixture goal\nstatus: active\nkind: goal',
  'AC-1-fixture.md': 'id: AC-1\ntitle: fixture criterion\nstatus: active\nkind: criterion\ngoal: GOAL-900',
};

/** 真执行判据（与 acceptance-runner 同形：cwd = 被测根，shell:true）。 */
function runCriterion(root, command) {
  return spawnSync(command, {
    cwd: root,
    shell: true,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
    timeout: 60_000,
  });
}

/** 把一条单点变异注入判据文本；替换未命中 ⇒ 直接红（锁失焦，⛔ 不是静默跳过）。 */
function mutate(command, from, to) {
  assert.ok(command.includes(from), `判据里找不到变异靶点 ${JSON.stringify(from)} —— 判据被改过，这把锁已失焦`);
  const out = command.replace(from, to);
  assert.notEqual(out, command, '变异没有生效（替换未命中）');
  return out;
}

// ── ① 单一真相源 ─────────────────────────────────────────────────────────────
// 自检的**针**必须拆开拼：本文件若逐字含它，`includes` 就恒真（硬规则 4 —— 结构上不可能取假的
// 量不是测量），自检会与「一切正常」同形。
const INLINE_PROBE = 'population:judged' + '===0?"measured-empty"';

test('单一真相源：AC-1075 的判据从 store 读，非空，且仍以「空 subject 臂」为对象', () => {
  assert.ok(ac1075, 'store 里取不到 AC-1075 记录 —— 锁已失焦');
  assert.ok(criterion.trim().length > 0, 'AC-1075 的 criterion 为空/取不到 —— 判据被改坏时应直接红');
  // 判据必须仍然枚举 goals/ 与 tasks/ 两个面（本锁的两条 fixture 臂就是按这两面造的）。
  assert.match(criterion, /readdirSync/, '判据必须仍在枚举目录（否则它量的不是 population）');
  // 本文件不得内联判据副本：判据文本只来自 store。
  const self = fs.readFileSync(selfPath, 'utf8');
  assert.equal(self.includes(INLINE_PROBE), false, '本文件不得逐字内联判据文本（单一真相源）');
});

// ── ② 空 subject 臂：量到零 ⇒ exit 0（这是本任务的全部理由） ─────────────────
test('空 subject 臂：active GOAL + active AC 存在，但没有任何任务命名它 ⇒ exit 0 且 judged:0', () => {
  const root = makeRoot({
    goals: ACTIVE_SUBJECT,
    tasks: { 't1.md': 'id: t1\ntitle: unrelated cleanup\nstatus: todo' },
  });
  const r = runCriterion(root, criterion);
  assert.equal(r.status, 0, `量到零必须读成 pass（改前这里是 exit 3 NOT-EVALUATED）；got exit ${r.status}, stderr=${r.stderr}`);
  const out = JSON.parse(r.stdout.trim());
  assert.equal(out.judged, 0, 'judged 必须如实报 0，⛔ 不因为空而消失');
  assert.equal(out.population, 'measured-empty', '空 population 必须带一个具名取值，⛔ 不与普通 pass 同形');
  // 测量证据：扫描真的跑完了（否则「量到零」与「没跑」同形）。
  assert.equal(out.scan.scopedAcs, 1, 'subject 池里确实有 1 条 in-scope AC —— 空的是任务侧，不是输入侧');
  assert.equal(out.scan.taskFiles, 1, 'tasks/ 确实被枚举过（1 个 .md）');
  assert.equal(out.scan.activeGoals, 1);
  assert.equal(r.stderr.trim(), '', 'pass 臂不应向 stderr 写 NOT-EVALUATED / UNMET');
});

// ── ③ 守卫仍有牙：todo 任务命名在 scope 内 AC 且未声明 goal_ac ⇒ exit 1 点名 ─
test('守卫有牙：todo 任务命名 AC-1 但未声明 goal_ac ⇒ exit 1 并点名该文件与该 AC', () => {
  const root = makeRoot({
    goals: ACTIVE_SUBJECT,
    tasks: { 't1.md': 'id: t1\ntitle: wire up AC-1 ownership\nstatus: todo' },
  });
  const r = runCriterion(root, criterion);
  assert.equal(r.status, 1, `应当 exit 1；got exit ${r.status}, stderr=${r.stderr}`);
  assert.match(r.stderr, /^UNMET: 1 of 1/, 'UNMET 必须带条数（硬规则 3：枚举，不布尔）');
  assert.match(r.stderr, /t1\.md/, '必须点名任务文件名');
  assert.match(r.stderr, /names AC-1/, '必须点名它命中的 AC');
  assert.equal(r.stdout.trim(), '', '失败臂不应向 stdout 写 pass JSON');
});

// ── ④ 正控制（空臂的反面）：同一形状下任务【声明了】goal_ac ⇒ exit 0 judged:1 ──
test('正控制：同一 fixture 下任务声明 goal_ac ⇒ exit 0 且 judged:1、population=measured（空臂不是一律放行）', () => {
  const root = makeRoot({
    goals: ACTIVE_SUBJECT,
    tasks: { 't1.md': 'id: t1\ntitle: wire up AC-1 ownership\nstatus: todo\ngoal_ac: AC-1' },
  });
  const r = runCriterion(root, criterion);
  assert.equal(r.status, 0, `got exit ${r.status}, stderr=${r.stderr}`);
  const out = JSON.parse(r.stdout.trim());
  assert.equal(out.judged, 1, '判过的条目必须计入 judged —— 否则「空」不可区分「未命中」');
  assert.equal(out.population, 'measured');
});

// ── ⑤ 「读不到」必须仍是独立取值（硬规则 3b） ────────────────────────────────
test('读不到 ≠ 量到零：tasks/ 不存在 ⇒ exit 3 NOT-EVALUATED（⛔ 不得读成 measured-empty）', () => {
  const root = makeRoot({ goals: ACTIVE_SUBJECT, tasks: null });
  const r = runCriterion(root, criterion);
  assert.equal(r.status, 3, `读不到必须 exit 3；got exit ${r.status}, stdout=${r.stdout}`);
  assert.match(r.stderr, /NOT-EVALUATED/, '必须自陈 not-evaluated');
  assert.match(r.stderr, /tasks\/ is unreadable/, '必须点名读不到的那一面');
  assert.equal(r.stdout.trim(), '', '⛔ 不得同时输出 pass JSON');
});

test('读不到 ≠ 量到零：goals/ 不存在 ⇒ exit 3 NOT-EVALUATED', () => {
  const root = makeRoot({ goals: null, tasks: { 't1.md': 'id: t1\ntitle: t\nstatus: todo' } });
  const r = runCriterion(root, criterion);
  assert.equal(r.status, 3, `got exit ${r.status}, stdout=${r.stdout}`);
  assert.match(r.stderr, /goals\/ is unreadable/);
});

// ── ⑥ 变异负控：每一条只改一个分支，对应的断言必须翻面 ──────────────────────
test('变异负控 A（牙）：把 if(bad.length) 换成 if(false) ⇒ 未声明 goal_ac 的 fixture 必须从 1 翻成 0', () => {
  const root = makeRoot({
    goals: ACTIVE_SUBJECT,
    tasks: { 't1.md': 'id: t1\ntitle: wire up AC-1 ownership\nstatus: todo' },
  });
  const before = runCriterion(root, criterion);
  assert.equal(before.status, 1, `未变异的判据应当红；got exit ${before.status}`);
  const after = runCriterion(root, mutate(criterion, 'if(bad.length)', 'if(false)'));
  assert.equal(after.status, 0, `变异后仍为 ${after.status} ⇒ 这把锁测的不是「牙」那条分支`);
});

test('变异负控 B（读不到）：把 process.exit(3) 换成 process.exit(0) ⇒ 读不到的 fixture 必须从 3 翻成 0', () => {
  const root = makeRoot({ goals: ACTIVE_SUBJECT, tasks: null });
  const before = runCriterion(root, criterion);
  assert.equal(before.status, 3, `未变异时应当 exit 3；got ${before.status}`);
  const after = runCriterion(root, mutate(criterion, 'process.exit(3)', 'process.exit(0)'));
  assert.equal(after.status, 0, `变异后仍非 0 ⇒ 这条断言测的不是 not-evaluated 那个取值`);
});

test('变异负控 C（空臂的具名取值）：去掉 measured-empty ⇒ 空臂的 population 断言必须不再成立', () => {
  const root = makeRoot({
    goals: ACTIVE_SUBJECT,
    tasks: { 't1.md': 'id: t1\ntitle: unrelated cleanup\nstatus: todo' },
  });
  const after = runCriterion(root, mutate(criterion, 'judged===0?"measured-empty":"measured"', '"measured"'));
  assert.equal(after.status, 0, '该变异不改变退出码，只抹掉「空」这个具名取值');
  const out = JSON.parse(after.stdout.trim());
  assert.equal(out.judged, 0);
  assert.notEqual(
    out.population,
    'measured-empty',
    '变异后 population 仍为 measured-empty ⇒ 断言 ② 测的不是那个取值，而是别的东西',
  );
});
