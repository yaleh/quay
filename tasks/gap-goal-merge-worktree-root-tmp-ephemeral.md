---
id: gap-goal-merge-worktree-root-tmp-ephemeral
title: goal→develop 并入的临时 worktree 建在 os.tmpdir()：路径分类断言把 cwd/HOME 判为
  ephemeral，且 /tmp 可能被清理
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
**type:** execution

## Proposal

**实测**：goal→develop 并入在 `plugin/scripts/worker-fan-in.ts:6647` 用 `fs.mkdtempSync(path.join(os.tmpdir(), `goal-merge-${goalId}-`))` 建临时 worktree，根在 `/tmp`。

2026-12-18 的 GOAL-057 并入 worktree `/tmp/goal-merge-GOAL-057-hvdsQr/wt` 上，全量 suite 红在两条测试的路径假设：

- `server/modules/projects/tests/project-maintenance.service.test.ts`：由 `process.cwd()` 派生的项目被 `classifyEphemeralProjectPath` 判为 `tmp`；
- `server/modules/providers/tests/session-synchronizer-exclusions.test.ts`：把 HOME 钉到 checkout，而 checkout 本身在 `/tmp`，ephemeral 索引过滤被关掉。

两条测试本身已改为稳定非 ephemeral 根（`9e1b4565a` / `d40ce88b3`），但那只是**绕过**：任何“把 cwd/HOME 当真实项目”的断言都会在 goal-merge worktree 里再次红，而且 `/tmp` 可能被系统清理（并入跨分钟到小时，suite 跑 20+ 分钟）。

**为什么现在做**：并入 worktree 是 suite 的唯一执行树；树根的 ephemeral 属性会系统性污染所有路径分类断言，每次红都要重跑全量 suite。

## Plan

1. 在 worker-fan-in 里把 goal-merge 临时 worktree 根从 `os.tmpdir()` 改到稳定非 ephemeral 根：默认 `<root>/.quay/goal-merge-worktrees/<goalId>-<random>`（与 `.quay` 既有载体同处，明确可清理），允许 `QUAY_GOAL_MERGE_WORKTREE_ROOT` 覆盖。
2. 清理语义保持：只删本函数 mkdtemp 出来的目录；worktree 的上级父目录必须一并删除，失败路径也要删（现有 `finally` 逻辑保留并补测）。
3. 判据：worktree 根的 `classifyEphemeralProjectPath` 为 `null`；`git worktree add` 仍要求目标不存在，故 mkdtemp 建父目录 + `wt` 子目录的现有形态保留。
4. 负控制：把 cwd/HOME 指到 goal-merge 根下的 fixture，路径分类必须与真实项目一致（非 ephemeral）；同一 fixture 放 `/tmp` 下仍判 ephemeral。

## Acceptance Criteria

- [ ] AC1（能取假）：goal-merge worktree 根的 `classifyEphemeralProjectPath(<parent>)` 返回 `null`；同一 fixture 放 `/tmp` 下返回非 null（负控制，证明不是分类器恒 null）。
- [ ] AC2：`QUAY_GOAL_MERGE_WORKTREE_ROOT` 覆盖生效；未设置时默认根在 `<root>/.quay/` 下，不在 `os.tmpdir()` 下。
- [ ] AC3：成功/失败/异常三条退出路径都不留 worktree 目录和 mkdtemp 父目录；`git worktree list` 无残留。
- [ ] AC4：`node --test plugin/test/worker-fan-in.test.mjs` exit 0（贴 tests/pass/fail）；既有 merge-conflict / suite-red 负控制不回归。
- [ ] AC5：真实并入一次（GOAL-057 或 fixture goal）后贴 `git worktree list` 与目录存在性读数；scoped 门 + 机械 fan-in 绿。

## Definition of Done

- AC1–AC5 全绿；真实 goal-merge worktree 不再落在 `/tmp`；land 到 develop。

## Touches

- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-worktree-root-tmp-ephemeral.md
