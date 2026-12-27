---
id: gap-meta-call-goal-927-ac-1072-ac-1065
title: GOAL-927 的终局独立审计何时成立：冻结被审计路径后取一次审计，还是给审计载体开 AC-1072 的例外（或放宽 AC-1065 的陈旧绑定）
status: needs-human
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
goal_ac: AC-1065
---
**人的裁定已记录**（2026-12-27，替代原 PARKED 信号；后续任务已立案）

## 人的裁定

**选择：选项 (1) 冻结四条被审计路径 + 一次终局审计。**

- 冻结的四条路径与提交（以 `goal/GOAL-927` 的 `git log -1 --format=%H -- <path>` 为准）：`packages/quay/src/core/branch-model.ts`=`b21572783e948d7d0ec865e69c6eb8b8aaf82494`；`packages/quay/src/domain/execution-branch-policy.ts`=`b91e87186c35137a62206cdb50dc6bddb59e9f27`；`packages/quay/src/init.ts`=`46832d14f30599c3a5278ea304d78318f03f9caf`；`scripts/analysis/goal927-branch-model-acceptance.mjs`=`0458cc03ea36032945a7ac720a785a27e83ebbf2`。
- 后续任务：`gap-ac1065-final-audit-freeze-and-rerun`（todo；plan shape；`goal_ac: AC-1065`）承接冻结、独立审计、AC-1065 重跑与四条负控制。
- 落败立场已标注：不再采用「AC-1065 可早于后续实现提交」或「给审计载体开例外」；AC-1072 已 achieved，不再是 init 半边的 draft 候选；⛔ 不选 (3) 放宽 AC-1065（不可逆）。
- ⛔ 本任务未改 AC-1065 的 `criterion` / `expect`，未改 GOAL-927 退出条件；审计口径的落地由后续任务完成。

## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-goal-927-ac-1072-ac-1065.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
AC-1065 要求终局判定由一份晚于实现、且派发链在实现任务之外的审计给出；AC-1072（draft）要求任何被后续提交移动了身份绑定的载体『在同一落地里重生成』。对审计载体这两条不能同时成立：只要 scripts/analysis/goal927-branch-model-acceptance.mjs 等三条被审计路径再被提交一次，审计即判 stale，而重跑一次只是跑步机（已连 6 轮同一建议、9 轮 fail、AC-1072 自身 60000ms 超时不可评）。要冻结这三条路径并在最后一次改动之后取一次独立审计，还是给审计载体开 AC-1072 的例外（并由机制触发重审计），还是改写 AC-1065 接受『审计可早于后续提交』？

**要人裁决的是什么**：GOAL-927 的终局独立审计何时成立：冻结被审计路径后取一次审计，还是给审计载体开 AC-1072 的例外（或放宽 AC-1065 的陈旧绑定）
**选项与代价**：(1) 冻结 GOAL-927 三条被审计路径，最后一次改动落地后独立派发取一份终局审计：代价是相关实现停若干轮、AC-1073/AC-1074 一类仍在飞的东西被排队，换来终局判定真实成立；(2) 给审计载体开 AC-1072 例外，并要求有一条机制在检测到 stale 时触发重审计并留痕：代价是『同一落地重生成』对审计载体不成立，必须新写这条触发规则，否则同类 AC 继续悬空且每轮重演；(3) 改写 AC-1065 允许 auditedPaths 提交晚于审计、只记录差异：代价是『终局判定晚于实现』这条保证被放弃。
**为什么机器不能自决**：AC-1065 achieved-but-failing 连续 9 轮（timeSeries goal:AC-1065:verdict count=9 crossed=true, value=fail），repeatCount=6 且 status 未变、handler absent；本轮失败原因为 stale-audit-binding: scripts/analysis/goal927-branch-model-acceptance.mjs 08759efd… != d359293d…；它的审计载体由已 done 的 gap-ac1065-final-independent-audit-carrier 产出过一次，之后再被提交移动即失效，重跑不改变结构；AC-1072（draft，60000ms 默认超时）与 AC-1074（fail，指名 AC-1072 缺 timeoutMs）正好说明这条护栏自身不可评。技术上重派一次审计是允许的（AC-1065 expect 明说独立性是 carrier 声明而非本轮测量），所以病不在『能不能派』，而在『何时算终局』——这是人的排期/判准裁定，不是机器该自定的。
**若机器自行选错，什么难以撤销**：选 (3) 不可逆：审计的 generatedAt 与被审计提交的时刻都是既有事实，一旦接受『审计可以早于后续实现提交』，『终局判定晚于实现』在事后无法重建，只能重取审计并把已接受的结论作废；选 (1) 只是排期暂停、选 (2) 只是新增一条重审计规则，两者下一轮都可回退。
**实测依据**：`divergences[3].repeatCount` = 6（meta-driver 机械采集于 2026-12-26T18:10:54Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `goals/AC-1065-goal-927-的终局判定必须由一次晚于实现-独立派发-读真实主检出与真实隔离任务落地的审计给出-夹具链与陈旧审计不得.md`：「GOAL-927 的终局判定必须由一次晚于实现、独立派发、读真实主检出与真实隔离任务落地的审计给出，夹具链与陈旧审计不得通过」
- `goals/AC-1072-goal-927-的-achieved-判定不得被自己的判据推翻-任何-achieved-ac-若其-carrier-绑.md`：「GOAL-927 的 `achieved` 判定不得被自己的判据推翻：任何 achieved AC 若其 carrier」

## AC（draft）
- [x] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `goals/AC-1065-goal-927-的终局判定必须由一次晚于实现-独立派发-读真实主检出与真实隔离任务落地的审计给出-夹具链与陈旧审计不得.md`
- `goals/AC-1072-goal-927-的-achieved-判定不得被自己的判据推翻-任何-achieved-ac-若其-carrier-绑.md`
- `tasks/gap-meta-call-goal-927-ac-1072-ac-1065.md`

- 该轴仍暗,理由:本任务只做人的裁定与后续任务立案，无代码/delta，不产生 L_D/L_G 结构读数。