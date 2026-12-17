---
id: gap-driver-activation-establish-doc-branch-invariant
title: 驱动 activation 不建立/修复 doc-branch 不变量——主检出停在 develop 时 fan-in 走 merge
  模式，任一脏文件阻塞落地
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: plan
---
## Proposal

**实测（2026-12-17，pitlane /data/home/yale/work/pitlane，quay 0.38.0）**：`quay init` 于 08:06:25 在**无提交**仓库上运行，输出 `branch model: SKIPPED — no commits yet`、`doc-branch-invariant: PENDING (reason: no-commits-yet)`、`auto-commit: DECLINED`；08:08:34 外部会话的首个提交落在 `develop`，PENDING 遂变成 VIOLATED，而没有任何机制重判；08:37/08:38 两个任务的 fan-in 在 `ff` 步被 `cleanTreeCheck` 拒绝（`?? test/p0/domain-config.mjs`），直到 17:50 人工 `git checkout -b author` 才恢复。

**机制**：fan-in 从主检出执行，`packages/quay/src/fan-in/ff-merge.ts:1029-1031` 判定 `当前分支 === develop ? "merge" : "push"`；merge 模式必须过 `cleanTreeCheck`（`:1035`，容忍面见 `:300-397`），push 模式是纯 ref 更新、**不要求干净树**（`:1033`）。主检出停在 develop 时，任一未跟踪/未提交文件都会阻塞所有可落地任务。

**这是前序任务留下的残余**：`gap-quay-init-declined-auto-commit-leaves-doc-branch-unenforced`（done）的 Proposal 里「修复方向 2」明确要求「driver 启动路径或某个 quay 动词的常驻检查」，但实际只落地了只读判定 `checkDocBranchInvariant` 与 PENDING 信号；全仓库仍然只有 init 调用该判定，没有任何 driver/tick 调用。本任务补上那个 owner。

**为什么放在 driver activation**：start/resume/restart 共用 `plugin/scripts/driver-runtime.ts:5522 requireFastActivationSafety`，它正是「循环将开始、fan-in 将可能发生」的时刻；对已初始化项目，一次重启即可修复。`ensureDocBranch` 在「主检出=develop、doc 分支不存在」时是同一 commit 的 `git checkout -b`，零工作树差异、不丢未提交改动。

**非目标**：不覆盖「loop 在首个提交之前已启动」的窄窗口（需要在 driver 周期里再判，另立任务）；不改变 fan-in 的 merge/push 模式选择；不放松 `cleanTreeCheck`。

## Plan

1. 在 `plugin/scripts/driver-runtime.ts`（或超文件棘轮要求外提时的 `plugin/scripts/driver-shared.ts`）新增一个 activation 前置：用唯一名字解析 `resolveDocBranchName(root)`（`packages/quay/src/init.ts` 导出，⛔ 不复制 flag > `loop.doc_branch` > 约定 的优先级）+ `checkDocBranchInvariant`；`violated/on-baseline-no-doc-branch` ⇒ 调 `ensureDocBranch` 建/切并打印 `main checkout: <from> -> <to>`；`blocked/collision` ⇒ 拒绝 activation 并附 remedy；`pending/not-evaluated` ⇒ 报告但不阻塞（withheld verdict ≠ violation）。
2. 接到 `requireFastActivationSafety` 之后、三个激活入口（`:5592` start、`:6070` resume、`:6147` restart）都走到。
3. 不在该路径跑全量 suite、不引入未跟踪文件 veto（与 fast safety gate 的既有边界一致）。
4. 在 `plugin/test/driver-cli.test.mjs` 与 `plugin/test/driver-runtime-control-plane.test.mjs` 用真实临时 git 仓库覆盖下列 AC。

## Acceptance Criteria

- [ ] AC1 真实临时仓库（1 提交在 develop、无 doc 分支）：经 `startKind`（至少一个端到端入口；另两个入口的行为由其调用同一函数证明）后，当前分支 = 解析出的 doc 分支，分支 SHA = 调用前 develop SHA，且调用前后 `git status --porcelain` 完全一致。
- [ ] AC2 负对照：主检出已在非 develop 分支 → 分支名与 HEAD SHA 都不变，报告 `independent/noop`，证明判据能取假。
- [ ] AC3 撞名：预先存在与 develop 无共同祖先的同名分支 → activation 被拒绝（非零/明确 blocked 原因），develop 与该分支两个 ref 都不动，且未隐式执行 `--adopt-branch-model`。
- [ ] AC4 落后：doc 分支是 develop 的 strict ancestor → 无损 ff 到 develop 尖端后切换；分支 SHA = develop 尖端，不产生新提交，工作树与 develop 一致。
- [ ] AC5 幂等：同一仓库连续两次 activation，第二次完全 no-op（分支名、HEAD SHA、`git status` 均不变），报告 `independent/noop`。
- [ ] AC6 0 提交仓库：不移动 HEAD、不创建分支，报告 `pending` 或 `not-evaluated`，且 activation 不被阻塞。
- [ ] AC7 自定义名字：config 的 `loop.doc_branch` 设为非 `author` 的名字时被遵守（证明复用唯一解析点，判定层不硬编码）。
- [ ] AC8 全量 `scripts/test.sh` 绿——由 fan-in 自己那一次全量运行判定（待外部）

## Definition of Done

- 一个真实仓库（pitlane 或等价 fixture）从「主检出 develop、无 doc 分支」经 activation 变成「主检出 doc 分支」，证据含分支名、前后 SHA、`git status`。
- 负对照与撞名/落后两态都有可复现读数，证明判据不是恒真回显（硬规则 3b/4）。
- 判定层不新增任何分支名字面量；`plugin/scripts/target-identity-literal-check.ts` 通过。
- worker 不跑全量 suite；由 fan-in 的那一次运行判定。

## Touches

- plugin/scripts/driver-runtime.ts
- plugin/scripts/driver-shared.ts
- plugin/test/driver-cli.test.mjs
- plugin/test/driver-runtime-control-plane.test.mjs
- tasks/gap-driver-activation-establish-doc-branch-invariant.md