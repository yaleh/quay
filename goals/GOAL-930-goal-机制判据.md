---
id: GOAL-930
title: goal 机制判据
status: draft
kind: goal
origin: tasks/gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs.md（2026-12-27
  人裁 (a')：AC-1051 的绿只可能在本 Goal 分支落到 canonical 之后，机制判据因此把交付 Goal 的达成绑在无关机制上）
---
## 背景与目的

本 Goal 是「goal 机制判据」的归挂容器。名下这批 AC 度量的是 **goal 机制自身**（活跃 GOAL 的可执行性、draft-commitment 读数、supersede 双边镜像、PARKED unpark 检查可证伪、canonical store 求值根、shell 不可解析判据的记录），与任何具体交付目标无关。

在 2026-12-27 人裁 (a') 之前，它们按 `goal:` 字段挂在交付 Goal GOAL-926 名下，于是 `goal-driver.ts::inScopeAcsOf` 把它们的状态并进了 GOAL-926 的在域集合——GOAL-926 的达成因此被绑在 goal 机制的红绿以及 GOAL-926 自身先合并上，而 GOAL-926 的退出条件同时写着「Goal branch merge 由用户在独立验证完成后决定；本 Goal 不自动 merge」。人裁 (a') 把这 8 条改挂到本 Goal，使每个 Goal 的在域集合只回答它自己的交付。

## 范围

本 Goal 的在域 AC 集合 = AC-1043 / AC-1044 / AC-1047 / AC-1051 / AC-1060 / AC-1063 / AC-1073 / AC-1077（8 条通用 goal 机制判据，逐条 criterion/expect 零改动）。它们只回答「goal 机制是否按声明工作」，不回答任何交付目标是否达成。⛔ 本 Goal 不吸收任何交付 AC。

## 状态说明

本 Goal 以 `draft` 出生：`.quay/config.yml` 的 `goals.cap = 5` 在建立本记录时已被 5 条 active GOAL（GOAL-918/920/926/927/929）占满，以 active 出生会被 I1′ 上限闸拒绝；且这批判据是**常设机制判据**而非待交付目标，不宜占用 active 配额、也不由 goal-driver 轮询驱动。⛔ 本 Goal 的建立不改任何 AC 的 status / criterion / expect。

## 独立验证与边界

⛔ 不合并任何分支；⛔ 不改名下 AC 的 status/criterion/expect/阈值；⛔ 不改 GOAL-926 的 `## 退出条件`（逐字零改动）；⛔ 不碰 GOAL-918/920/925/927 与 AC-1052。改动来源与验收：`tasks/gap-goal926-in-scope-ac-set-carries-goal-mechanism-acs.md`（AC1-AC5）。

## 退出条件

不适用——本 Goal 是常设机制判据的归挂容器，不是待达成目标；名下判据的红绿按各自 criterion 逐条判定，不由本 Goal 的聚合达成翻转。若要退役，由人裁定 `retired`。