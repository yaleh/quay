---
id: gap-task-object-h-flag-landing-map-then-retire
title: 先出落点映射再退役由 CLI -h 帮助标志实体化出来的伪任务对象 tasks/-h.md
status: needs-human
labels: []
parent: null
children: []
extra: {}
---

## Proposal

`tasks/-h.md` 自 2026-10-31 起被 git 跟踪，其自身 Finding 已写明它是 CLI `-h` 帮助标志被当成任务 id 实体化出来的产物：空 body、无识别 shape、只自触自己。它在生产里仍有代价——`propagateDocBranchToDevelop` 的 `statusAtRef` 每轮对它执行一次 `git show develop:tasks/-h.md`（2026-12-18 spy 日志可证）。

本任务按 GOAL-921 的 S2 执行：**先产出落点映射，再删除**。删除属实体移除，按硬规则 5，必须先把该文件的每个独有词条映射到新正本，映射不全不得删。

## Contract

C1（映射先于删除）：先写出 `.quay/task-id-h-landing-map.json`，`terms` 枚举该文件的全部独有词条（至少：`-h` 伪任务对象、CLI 帮助标志被当成任务 id、finding shape 自触条目、promotion gate fourArtifacts/selfTouchOk 读数），`map` 把每个词条指向非空正本路径。

C2（删除后三处皆无）：工作树无 `tasks/-h.md`；`git ls-files tasks/-h.md` 为空；除 `goals/` 与 `tasks/` 之外的代码、文档、测试里对该路径的引用为 0。

C3（提交携带映射）：删除提交的 message 或同批文件里能读到完整映射，⛔ 不得单独删文件。

C4（引用不得只写 deleted）：若任何测试或夹具把它当样本使用，映射必须指向替代样本，而不是「已删除」。

measure   `.quay/task-id-h-landing-map.json` 的 `terms` 条数与 `map` 中非空落点条数；`git ls-files tasks/-h.md` 的行数；`git grep -l -- 'tasks/-h.md'` 在 `:!goals :!tasks` 范围内的命中数
band      删除后三处检查全为 0：工作树 `test ! -e tasks/-h.md` 成立、`git ls-files tasks/-h.md` 输出为空、`git grep` 无命中
invariant `map_before_delete = 1`（每个独有词条先有非空正本落点，映射不全不得删）
invariant `delete_commit_carries_map = 1`（删除提交说明或同批文件可读到完整映射）
invoke    `git rm tasks/-h.md`（同批提交 `.quay/task-id-h-landing-map.json`）
control   若某测试或夹具把它当样本，映射必须指向替代样本而非「已删除」；`git log --diff-filter=D -- tasks/-h.md` 可查到该删除提交
resume    先写映射载体 → 再删除 → 复跑三处检查；任一步完成即写盘

## Acceptance Criteria

- [ ] AC1 `.quay/task-id-h-landing-map.json` 存在，`terms` 非空且每个词条都有非空落点。
- [ ] AC2 `test ! -e tasks/-h.md` 成立，且 `git ls-files tasks/-h.md` 输出为空。
- [ ] AC3 `git grep -l -- 'tasks/-h.md' -- . ':!goals' ':!tasks'` 无命中；若有命中，先打印前 3 条原文（硬规则 2），逐条处理后复跑为 0。
- [ ] AC4 删除提交里能读到完整映射（贴进提交说明或同批文件），且 `git log --diff-filter=D -- tasks/-h.md` 可查到该提交。
- [ ] AC5 在本地复跑 AC-997 的同款判据（读映射载体 + 三处检查）退出码 0。

## Definition of Done

- [ ] 映射载体产出，并在删除提交里可见。
- [ ] 删除提交在该任务分支上携带 `.quay/task-id-h-landing-map.json` 与 `tasks/-h.md` 删除，且可由分支历史检查确认。
- [ ] 下一轮 goal 环 AC-997 转 pass。
- [ ] 全量 suite 绿；若有测试引用该 id，已按 C4 指向替代样本而不是删断言。

## Touches

- `tasks/-h.md`
- `tasks/gap-task-object-h-flag-landing-map-then-retire.md`

## Needs-Human

**执行 2026-12-18T05:01:58.584Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[删除已合入 develop，历史可查。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

**更新 2026-12-18 — DoD 已修正，状态仍为 needs-human。**

- 原 DoD 要求“删除已合入 develop”，该项已改为任务分支可验证的删除提交及映射证据；其余 DoD 与 AC 保持不变。该内容修正不代表恢复派发资格或改变既有软停状态，仍需人工决定是否恢复/重新派发。