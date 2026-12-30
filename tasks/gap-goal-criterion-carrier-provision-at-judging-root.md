---
id: gap-goal-criterion-carrier-provision-at-judging-root
title: Provision gitignored `.quay/` runtime carriers into goal-criterion
  worktrees so AC-1110's criterion (unmodified) is decidable at the root the
  gate judges it in
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1110
---
**type:** plan

## Proposal

**本轮红**（AC-1110 判据原文：用 `goal show AC-1110 --json` 取 `.criterion` 后 `sh -c` 跑，⛔ 未手抄）：

```
UNMET: 1 of 5 in-scope AC(s) are achieved while their criterion cannot be evaluated at the root the gate judges them in, and carry no supersede declaration: AC-1061 reads .quay/gate-events.jsonl which is absent at the judging root /data/home/yale/work/quay-worktrees/goal-GOAL-926
```

**分解读数**（同一份 `goals/`、同一次 `git worktree list`，只换抽取口径；两种口径都按现行判据的同一套逻辑复算）：
- 整 frontmatter 口径（= 现行判据）：scope=35，judged=5（AC-1061@GOAL-926；AC-1069 / AC-1072 / AC-1110 / AC-1114@GOAL-927），bad=1 ⇒ exit 1
- 仅 `criterion:` 字段口径：scope=30，judged=0 ⇒ exit 3（NOT-EVALUATED）
- 注：判据输出里 `"1 of 5"` 的 5 是 **judged**（有 goal-`<id>` worktree 的条目数），不是 scope 大小。⛔ 不要读成「只有 5 条在范围内」。

**正控制（已实测，探针已回退）**：在 `/data/home/yale/work/quay-worktrees/goal-GOAL-926/.quay/` 放 `gate-events.jsonl` 指向主检出同名载体后，AC-1110 判据**原文** exit 0 并打印 `{"judged":5,"undecidable":0}`；删除探针后复红。⇒ 这条 AC 不需要改一个字就能变绿——缺的只是「判据执行根上没有载体」。

<!-- dedup-ref -->
**为什么在飞任务不是本任务的重复、且它的机制救不了这条 AC**：`gap-meta-frontmatter-ref-extraction`（ready，`goal_ac: AC-1110`）的机制是「把 ref 抽取收窄到 `criterion:` 字段」。按该口径实测 **judged=0** —— 幸存的 30 条全部属于 GOAL-918 / GOAL-920，而这两个 goal **没有** `goal-<id>` worktree（`git worktree list` 里只有 goal-GOAL-926 与 goal-GOAL-927）。⇒ 它把 exit 1 换成了 exit 3，恰是 AC-1110 标题要消灭的 "a criterion that returns exit 3 forever"，也过不了它自己 AC 里的 `judged>=1`。本任务机制不同（在判据执行根 provision 载体），⛔ 不碰判据一字。

<!-- dedup-ref -->
**为什么上一轮修复没扛住（硬规则 5b）**：`gap-ac1110-achieved-ac-gitignored-carrier-undecidable-at-judging-root`（done）只在 goal-GOAL-927 手工放了载体链接、并把 AC-1059 的退休声明送到 goal 线 —— 单实例补丁，不是机制。所以同类缺陷本轮在 AC-1061 / GOAL-926 复发；**任何新建的 goal worktree 都会再复发**（GOAL-927 那条链接是未版本化的 goodwill，没有任何机件保证它，`git worktree remove` + 重建即消失）。

**为什么 provision 是语义正确解、不是给判据塞文件**：AC-1061 的 `expect` 明确认可「本根副本缺失 / 陈旧 / 外来时，按 canonical root 的载体判定」；其已落地的 `planRuntimeCarrierBinding` / `applyRuntimeCarrierBinding`（`packages/quay/src/core/goal-store-criterion-address.ts`，目前只在 `goal/GOAL-926` 上有 `runtimeCarrierRefs`，author 与 develop 上计数为 0）已经在两条判据执行路径（`goal gate` 与 I5 `check --achieved-failing`）上绑定生产者根的载体。AC-1110 判据自己用裸 `existsSync` 绕开了该绑定，而 goal worktree 从来没人 provision 过 gitignored `.quay/` 载体 ⇒ 任何点名载体的 achieved AC 在那根上结构性不可判。这正是 AC-1061 自己点名的 unowned 缺口：「gitignored `.quay/` carriers are neither refreshed there nor refused when stale」。

**现成缝（⛔ 不新造并行路径）**：`packages/quay/src/worktree-deps.ts` 的模块注释已把同一类缺陷写透 —— "A plain `git worktree add` carries the TRACKED tree only: `node_modules` is gitignored"。`packages/quay/src/goal-preview.ts` 的 `ensureWorktreeNodeModules(mainRoot, worktreeRoot)` 是现成范式：idempotent、non-throwing、枚举读数（`linked | installed | present | source-absent | failed`）、`entryExists` 用 lstat 以免把断链读成缺失、ONE implementation two callers（criterion worktree 与 merge-verification temp worktree）。载体 provision 挂同一缝。

**granularity**：`task-granularity-advice.ts --touches packages/quay/src/worktree-deps.ts --touches packages/quay/src/goal-preview.ts --touches plugin/test/worktree-runtime-carrier-provision.test.mjs` ⇒ `peers: []`、`mentions: []` ⇒ 无合入候选，**separate**（本任务独立验收）。

## Plan

1. 在 `packages/quay/src/worktree-deps.ts` 增设 `ensureWorktreeRuntimeCarriers(mainRoot, worktreeRoot)`，沿用该模块既有读数纪律：枚举态（`provisioned | present | source-absent | failed`），⛔ 不得让「源没有载体」与「已 provision」同形（硬规则 3b），用 `entryExists` 的 lstat 语义，不 throw。
2. 在 `packages/quay/src/goal-preview.ts` 的 goal worktree 装配路径（criterion worktree 与 merge-verification temp worktree）于 `ensureWorktreeNodeModules` 旁调用它 —— 同一个 `mainRoot` → `worktreeRoot` 边，⛔ 不复制一份实现。
3. 对既有 goal worktree 跑一次 provision（GOAL-926、GOAL-927），把读数落盘。
4. 新增 `plugin/test/worktree-runtime-carrier-provision.test.mjs` 三条臂：正臂（新 goal worktree 建好后载体在）、负臂（删载体且不 provision ⇒ AC-1110 判据复红，证明可假）、源缺失臂（主检出无该载体 ⇒ `source-absent`，不静默成功）。

## AC

- [ ] AC-1110 判据**原文**（`goal show AC-1110 --json` 取 `.criterion` 后 `sh -c`，⛔ 不手抄）exit 0，且 stdout 末行 `undecidable===0` 且 `judged>=1`
- [ ] 绿不是手工放的：删除 `/data/home/yale/work/quay-worktrees/goal-GOAL-926/.quay/gate-events.jsonl` 后跑一次 provision 入口（打印其读数），载体重新出现，再跑判据仍 exit 0 —— 两次读数都贴进任务
- [ ] 可假（负臂）：删载体且**不**跑 provision ⇒ AC-1110 判据 exit 1（证明这条 AC 不是恒真，也证明它是测量而不是回显）
- [ ] 类覆盖（读生产载体，不只读 fixture）：对 `git worktree list` 里每个 `goal-*` 根，其 goal 的 achieved AC 提到的每个 `.quay/<name>.<ext>` 都在该根存在（打印根数、引用数、缺失清单；缺失清单须为空）

## DoD

- [ ] 机制在代码里、有测试、由 goal worktree 装配路径调用；⛔ 不是一次性 symlink（GOAL-927 那种手工链接不算完成）
- [ ] `goal-GOAL-926` 与 `goal-GOAL-927` 均满足，且**新建**的 goal worktree 自带载体（不能只修既有那两根）
- [ ] 在飞任务 `gap-meta-frontmatter-ref-extraction` 被明确处置：按本机制重定范围，或退休它 —— ⛔ 不让「收窄到空集 ⇒ exit 3」的形态落地
- [ ] AC-1110 记录文件一字未改（`git diff goals/AC-1110-*.md` 为空）；绿来自执行根有了载体，不是来自改判据或缩小人口

## Touches

- `packages/quay/src/worktree-deps.ts`
- `packages/quay/src/goal-preview.ts`
- `plugin/test/worktree-runtime-carrier-provision.test.mjs`
- `tasks/gap-goal-criterion-carrier-provision-at-judging-root.md`
