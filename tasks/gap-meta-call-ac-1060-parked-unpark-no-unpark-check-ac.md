---
id: gap-meta-call-ac-1060-parked-unpark-no-unpark-check-ac
title: AC-1060 的判据没有主体：没有任何 PARKED 任务声明可判定的 unpark 检查——是补一条真实检查，还是把
  no-unpark-check 立为该 AC 的合法终态
status: needs-human
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra: {}
goal_ac: AC-1060
---
**人的裁定已记录**（2026-12-27，替代原 PARKED 信号；后续任务已立案）

## 人的裁定

**选择：选项 (1) 补真实检查；不选 (2)（不把 `no-unpark-check` 立为合法终态，不削弱已 achieved 的 AC-1060）。**

- 2026-12-27 重取读数（`needs-human-parking-recheck.ts --root /data/home/yale/work/quay --json`）：`parked.counts = {unpark-passed:0, unpark-still-blocked:2, no-unpark-check:3, not-evaluated:1}`；两个 meta-call 任务各有一条真实 `## Unpark` 检查（`grep -q '^## 人的裁定' tasks/... && echo ruled`），当前 `unpark-still-blocked:2` ⇒ 主体已经存在；`gap-meta-rundraftcommitmentreadingpass` 的反向检查（exit 0 = still-parked）被判 `not-evaluated`，不是 `no-unpark-check` 也不是 `unpark-passed`。
- 后续任务：`gap-ac1060-unpark-check-subject-and-polarity`（todo；plan shape；merge target = develop）承接：读取器识别 `## Unpark`、反向检查判 `not-evaluated`、保留一个长期存活的真实主体、测试可绿且可假。⛔ 用户明示 `gap-meta-rundraftcommitmentreadingpass` 不动，后续任务不修改它的任务体。
- 落败立场已标注：原 Finding 的「没有任何 PARKED 任务声明可判定的 unpark 检查」被 2026-12-27 读数更正；`no-unpark-check` 不作为合法终态。
- ⛔ 本任务未改 AC-1060 的 `criterion` / `expect`，未改 GOAL-926 正文；检查器修复由后续任务完成。

## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-ac-1060-parked-unpark-no-unpark-check-ac.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
给至少一个活着的 PARKED 任务写一条真实可判定的 unpark 检查（让 AC-1060 可评估），还是把 `no-unpark-check` 写成 AC-1060 的合法终态（放弃这条判据的可取假性）？两半都不是机器能做的：改人的停车声明、重定一条 achieved AC，都只能由人裁定。

**要人裁决的是什么**：AC-1060 的判据没有主体：没有任何 PARKED 任务声明可判定的 unpark 检查——是补一条真实检查，还是把 no-unpark-check 立为该 AC 的合法终态
**选项与代价**：(1) 补一条真实可判定的 unpark 检查到活着的 PARKED 任务：AC-1060 立刻有主体，代价是改动人的停车声明，且极易写成一条恒真命令——AC-1060 本身就是为防这个而立的；(2) 重定 AC-1060 接受 `no-unpark-check` 为测得终态：零成本，但永久放弃「停车理由已过期」这条唯一可取假的判据，且该 AC 现为 achieved，重定后与「判据被削弱以通过」在记录上不可区分；(3) 维持现状：连续 7 轮 not-evaluated，与「尚未测量」同形——正是这条 AC 当初要消灭的形态。
**为什么机器不能自决**：readings.parking.parked.counts = {unpark-passed:0, unpark-still-blocked:0, no-unpark-check:2, not-evaluated:1} over parkedTotal 11; AC-1060 verdict=not-evaluated (cause=declared) with timeSeries `goal:AC-1060:verdict` unchanged streak 7; repeatCount=2 but draftGoals holds only GOAL-915/916/919/922/925 and no live task carries `goal_ac: AC-1060`, so the two prior recommendations were printed, never routed.
**若机器自行选错，什么难以撤销**：把 `no-unpark-check` 立为终态会让这条已 achieved 的 AC 永久读绿，而「按裁定重定」与「判据被削弱以通过」此后在记录上同形，无法再区分；反过来给 PARKED 任务补检查，等于把「停车理由是否仍成立」的判定权从人手里移到一条命令上，写错一次就会把仍被阻塞的任务当成可解封。
**实测依据**：`parking.parked.counts` = {"unpark-passed":0,"unpark-still-blocked":0,"no-unpark-check":2,"not-evaluated":1}（meta-driver 机械采集于 2026-12-26T14:58:51Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `plugin/scripts/needs-human-parking-recheck.ts`：「is NOT a failure to read (it is a condition only a human can judge)」
- `goals/AC-1060-parked-任务声明的-unpark-检查必须能取假-exit-0-只能表示阻塞已解除-停车臂不得把-确认仍然-par.md`：「PARKED 任务声明的 unpark 检查必须能取假」

## AC（draft）
- [x] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [x] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [x] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [x] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `goals/AC-1060-parked-任务声明的-unpark-检查必须能取假-exit-0-只能表示阻塞已解除-停车臂不得把-确认仍然-par.md`
- `plugin/scripts/needs-human-parking-recheck.ts`
- `tasks/gap-meta-call-ac-1060-parked-unpark-no-unpark-check-ac.md`

- 该轴仍暗,理由:本任务只做人的裁定与后续任务立案，无代码/delta，不产生 L_D/L_G 结构读数。