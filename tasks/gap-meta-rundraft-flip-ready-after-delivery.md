---
id: gap-meta-rundraft-flip-ready-after-delivery
title: 交付任务 done 后翻 gap-meta-rundraft 为 ready（depends_on 交付任务；替代会话后台监视）
status: todo
labels:
  - gap
  - meta
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
depends_on:
  - gap-meta-rundraft-pass-cherry-pick-to-develop
---
**type:** proposal

## Proposal

`gap-meta-rundraftcommitmentreadingpass` 的两半：AC1 集合已改为 commitment-pending（2026-12-27 人裁）；交付半由 `gap-meta-rundraft-pass-cherry-pick-to-develop` 承接。⛔ 不用会话后台监视：本任务用 `depends_on` 把交付任务变成板上的机器依赖。交付任务 done 且主检出已有 evaluated:true 读数后，删除 meta 任务行首 `**PARKED**` 标记并把 `needs-human` CAS 成 `ready`，让现有 worker 重跑 AC1 / AC-1051。⛔ 不改产品代码、⛔ 不改 goal 记录。

## AC

- [ ] AC1｜**依赖已满足**：`task_get gap-meta-rundraft-pass-cherry-pick-to-develop` 为 `done`；且 `git show develop:plugin/scripts/goal-driver.ts | grep -c runDraftCommitmentReadingPass` ≥1。贴 task_get 状态与 grep 计数。
- [ ] AC2｜**主检出读数在场**：`.quay/goal-draft-commitment-reading.json` 存在，`generatedAt` 可解析、`evaluated:true`，entries 非空；贴 node 读数。⛔ 不手写该文件。
- [ ] AC3｜**翻 ready**：`gap-meta-rundraftcommitmentreadingpass` 任务体行首 `**PARKED**` 行已删除（`grep -c '^\*\*PARKED\*\*'` = 0）；`status` 以 `expectedStatus: needs-human` CAS 成 `ready`；`task_get` 读回 `ready`。贴 diff 与读数。
- [ ] AC4｜**未越界**：只改上述两个 task 文件/状态；未改 goals/、未改产品代码、未改任何 AC 阈值。

## DoD

真实落地 = meta 任务不再带行首 `**PARKED**` 标记且 store 读回 `ready`，同时交付任务为 `done` 且主检出有一份 `evaluated:true`、`generatedAt` 可解析的读数。⛔ 不以「已写一条备注」冒充翻转。

## Touches

- tasks/gap-meta-rundraftcommitmentreadingpass.md
- tasks/gap-meta-rundraft-flip-ready-after-delivery.md
