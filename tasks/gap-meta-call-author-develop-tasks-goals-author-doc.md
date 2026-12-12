---
id: gap-meta-call-author-develop-tasks-goals-author-doc
title: author↔develop 的终局解是否可以把 tasks/ 与 goals/ 的 author 独有提交当「doc 投影」整批丢弃
status: done
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
---
## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-author-develop-tasks-goals-author-doc.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
当 `git merge develop -X theirs` 结构性冲突时，semanticSyncDocToDevelop 升级到 takeDevelopDiscardingDoc → `git reset --hard develop`，丢弃 author 独有提交（拒绝记录枚举：discardedCount=50，含 `goals: AC-950/951/952 create|status` 与多条 `tasks: … task_write`；本轮实测 author ahead 128 / behind 252，且 AC-950/951/952 在 develop 上不存在）。今天只有一个 C-quote 误判（reason=non-doc-paths，offendingPaths 是 goals/AC-950|951|952 的中文名）在挡着它；gap-meta-discardedtouchedpaths（todo）一旦落地就会放行。要不要允许这次丢弃？

**要人裁决的是什么**：author↔develop 的终局解是否可以把 tasks/ 与 goals/ 的 author 独有提交当「doc 投影」整批丢弃
**选项与代价**：A) 允许（现行设计：develop 是唯一正源、author 只是可重建投影）——代价：主检出上刚写入的 status 翻转/立案记录被静默回退，develop 上不存在的 AC-950/951/952 从 goal store 直接消失，环的「完成轮」失败证据被删掉，而载体只留一条 discarded-doc-commits；B) 禁止（丢弃集合里出现 tasks/ 或 goals/ 提交即拒绝）——代价：同步在人工语义合并（merge develop 进 author，按 done>needs-human>ready>todo 对齐后再 ff）之前保持 refused，环继续停摆；C) 先搬运后重置（把 author 独有的 tasks/goals 提交 cherry-pick 到 develop 或 merge 进 author 成功后才允许 reset）——代价：多一条同步路径及其测试，但没有数据丢失窗口。
**为什么机器不能自决**：读数为 `lastDocToDevelop:"refused"`（window 200：ffSynced 0 / notFfBehind 79 / semanticBegin 40 / semanticResolved 0 / semanticConflict 40 / semanticTakeDevelopRefused 1）；拒绝记录 ts=2026-12-07T01:21:41Z reason=non-doc-paths 的 discarded 前 50 条是 goals: AC-952 create、goals: AC-951 status draft→active、tasks: … task_write 一类的任务板写入，而 `git cat-file -e develop:tasks/gap-meta-{discardedtouchedpaths,routinewatchdogms}.md` 均 ABSENT ⇒ 这些提交只存在于 author。两条已写入的人工裁定互相矛盾（见 conflict），机器不能自己选边：选 A 等于让「develop 靠同步收敛」变成「develop 靠删除收敛」。
**若机器自行选错，什么难以撤销**：`git reset --hard develop` 之后 author 侧独有提交只能从 reflog 恢复，而同步层从不读 reflog；被丢弃的是任务板与目标状态写入（含 goals/AC-950|951|952 与 tasks/*.md），丢失后这三条 AC 连同环的失败证据一起从 goal store 消失——不是可回滚的配置改动，且失败与「同步成功」同形。
**实测依据**：`syncHealth.lastDocToDevelop` = "refused"（meta-driver 机械采集于 2026-12-07T01:22:15Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `plugin/scripts/driver-filters.ts`：「人 2026-09-06 裁定：「merge 冲突时可以损失 author 分支的变更」。」
- `CLAUDE.md`：「状态翻转（立案/todo→ready/needs-human 等）继续落在主检出，develop 靠同步收敛；⛔ 不做 inert 面 ref-level 直落 develop——主检出是自然写面，直落会让主检出读到的状态与 develop 分叉。」

## AC（draft）
- [x] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `plugin/scripts/driver-filters.ts`
- `tasks/gap-meta-call-author-develop-tasks-goals-author-doc.md`

## 人的裁定

**2026-12-12 — 人（本会话）裁定：选项 A（允许丢弃）作为基线，并附加「恢复把手」——⛔ 不改成选项 B（出现即拒绝）。**

- 选 A 的理由：保留 CLAUDE.md 的不变式「允许损失 doc 侧变更 ⇒ 取 develop 永远是有效解 ⇒ 语义同步必成功、永不卡死」。历史读数（`.quay/doc-develop-sync.jsonl`）：4 次 take-develop 中 2 次非空（2026-09-07 丢 14 条 `goals:` 写盘、2026-09-15 丢 1 条 `tasks:` promotion）；41 次 `take-develop-refused` 多为 `dirty-working-tree` / `non-doc-paths`（代码路径），说明「拒绝」会推迟同步而非阻止损失。
- 恢复把手：当丢弃集合含 `tasks/` 或 `goals/` 提交时，reset 前把 patch 写入 `.quay/doc-develop-sync-archive/<ts>.patch` 并在 `doc-develop-sync-semantic-resolved` 事件里引用；不含板写入的丢弃不生成 patch（常态路径零成本）。
- 后续工作（AC2）：已立案 `gap-doc-develop-discard-patch-recovery-handle`（status ready；Touches：`plugin/scripts/driver-filters.ts`、`plugin/test/driver-filters.test.mjs`）。
- 落败立场（DoD 2）：选项 B（出现 tasks/goals 即拒绝）被本裁定否决——它在生产（板写入是常态）会重新制造 2026-12-06 的冻结，除非同时引入拒绝后的重放机制。

## Dark Axis

该轴仍暗,理由:本任务只记录人的裁定并把后续落地任务收口，不改变任何生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。