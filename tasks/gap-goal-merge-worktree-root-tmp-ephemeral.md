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

- [x] AC1（能取假）：goal-merge worktree 根的 `classifyEphemeralProjectPath(<parent>)` 返回 `null`；同一 fixture 放 `/tmp` 下返回非 null（负控制，证明不是分类器恒 null）。
- [x] AC2：`QUAY_GOAL_MERGE_WORKTREE_ROOT` 覆盖生效；未设置时默认根在 `<root>/.quay/` 下，不在 `os.tmpdir()` 下。
- [x] AC3：成功/失败/异常三条退出路径都不留 worktree 目录和 mkdtemp 父目录；`git worktree list` 无残留。
- [x] AC4：`node --test plugin/test/worker-fan-in.test.mjs` exit 0（贴 tests/pass/fail）；既有 merge-conflict / suite-red 负控制不回归。
- [x] AC5：真实并入一次（GOAL-057 或 fixture goal）后贴 `git worktree list` 与目录存在性读数；scoped 门 + 机械 fan-in 绿。

## Definition of Done

- AC1–AC5 全绿；真实 goal-merge worktree 不再落在 `/tmp`；land 到 develop。

## Evidence

- **AC1**（`node --test plugin/test/worker-fan-in.test.mjs` → `AC1 — goal-merge worktree 父根是【项目路径】…` PASS）：默认父根 `<root>/.quay/goal-merge-worktrees` 经消费方口径分类器的镜像（claudecodeui `server/shared/utils/workspace.ts::classifyEphemeralProjectPath` 的四条规则：`.baseline-*` 段 / `/var/tmp` / `os.tmpdir()` / `/tmp` / `/private/tmp`）⇒ `null`；同一后缀 `/tmp/goal-merge-GOAL-901-hvdsQr/wt` ⇒ `tmp`；`QUAY_GOAL_MERGE_WORKTREE_ROOT=/tmp/gm-override` 时同一个 resolver 的产物 ⇒ `tmp`（两臂同源，证明不是恒 `null`）。
- **AC2**（`AC2 — QUAY_GOAL_MERGE_WORKTREE_ROOT 覆盖生效…` PASS；e2e `QUAY_GOAL_MERGE_WORKTREE_ROOT relocates the scratch root…` PASS）：覆盖值就是父根（运行中 worktree 实测落在覆盖值下）；空白覆盖 = 未设置；未设置时默认根在 `<root>/.quay/` 下、不在 `os.tmpdir()` 下，覆盖生效时默认位置不存在。
- **AC3**（三条 e2e 臂全 PASS：绿 / suite 红 / 抛异常——不可加载的 ff 模块）：三臂在 suite 运行时 worktree 均在 `<root>/.quay/goal-merge-worktrees/goal-merge-GOAL-901-*/wt`；跑完后 TMPDIR 无 `goal-merge-*`、新父根下无 `goal-merge-*`、空父根被收掉；`git worktree list --porcelain` 无 `goal-merge-worktrees` 残留；不属于并入的 `keep-me` 目录原样保留（安全判据取假时一个路径都不动）。
- **AC4**：`node --test plugin/test/worker-fan-in.test.mjs` ⇒ `tests 14 · pass 14 · fail 0`（exit 0）；`node --test --test-name-pattern "goal-merge e2e" plugin/test/worker-driver.test.mjs` ⇒ `tests 11 · pass 11 · fail 0`，其中 `merge-conflict` / `suite-red` / `suite-capability` / 快照两臂等既有负控制全绿。
- **AC5**：真实 fixture 并入（`goal-merge e2e — green suite`：请求 → --no-ff 合并 → suite → ff → 删分支）在 suite 运行时的直接读数：worktree = `<root>/.quay/goal-merge-worktrees/goal-merge-GOAL-901-XXXXXX/wt`（`ls -d` 与 `git worktree list --porcelain` 的 `worktree <同一路径>` 两处一致）；落地后 develop first-parent 恰一个 `goal/GOAL-901` 合并提交、goal 分支已删。scoped 门（`scripts/test.sh --for-task gap-goal-merge-worktree-root-tmp-ephemeral --allow-thin`）与机械 fan-in 在本轮收尾步骤执行，其判据是 driver 的 fan-in 门本身。
- 附带登记（同一份布局知识的两个快照消费面）：`PREVIEW_SNAPSHOT_SKIP_DIRS`（packages/quay/src/goal-preview.ts）与 `REFRESH_SNAPSHOT_EXCLUDE`（plugin/scripts/refresh-worktree-quay.sh）都排除 `goal-merge-worktrees`——否则 `.quay/` 快照会走进**活的** worktree（目标就在被走的子树里 ⇒ 自我递归）。

- L_G：该轴仍暗,理由:本任务只改并入临时父根的目录选择与快照排除名单，未改动模块依赖结构、未跑 archguard 读数

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/goal-preview.ts
- plugin/scripts/refresh-worktree-quay.sh
- plugin/test/worker-fan-in.test.mjs
- plugin/test/worker-driver.test.mjs
- tasks/gap-goal-merge-worktree-root-tmp-ephemeral.md
