---
id: GOAL-925
title: 在实际任务供给下改善典型任务交付时长，不以扩充供给作为优化目标
status: achieved
kind: goal
origin: 用户 2026-12-21 明确选择典型交付（ready→完整验收后落地的
  P50）为优化目标，要求基于真实执行任务的各阶段统计量化，并明确拒绝冻结任务批次或对同一任务执行 A/B。GOAL-918 的 landed tasks/h
  历史目标、AC 状态、阈值与负读数保持不变；本 Goal 单独承载交付效率目标。
activatedAt: 2026-12-27T05:27:12.310Z
statusLog:
  - at: 2026-12-27T05:27:12.310Z
    from: draft
    to: active
    actor: goal-cli
    reason: ""
  - at: 2026-12-27T06:00:01.052Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: all ACs achieved + sufficiency covered"
---
## 命题

在实际运行的自然任务供给下，缩短真实任务从首次进入 ready 到通过完整验收并落地的典型交付时长（P50），同时按 changed-lines、Touches 数和 test tier 分层，并量化各执行阶段对总时长的贡献。任务供给是观测到的输入和解释变量，不是本 Goal 要提高的产出。

## 范围

只读分析 quay 的真实生产 task-store、worker、fan-in、suite、promotion 和 landing carriers。允许连续自然时间窗口及按历史已发生的真实任务形成观察队列；不冻结待执行任务、不人为补充任务、不对同一任务做 A/B。阶段实验若另获批准，只能比较真实执行任务群体并披露复杂度、供给、并发与时间混杂；不得把观察关联写成因果结论。

主指标为 ready→done-flip accepted task 的 P50。P90/P95、ready arrivals、候选池状态、各阶段样本数/覆盖率、每任务 worker/suite/fan-in 成本及质量护栏作为并列诊断读数。复杂度汇总权重必须从可复现的 cohort 读数推导并经用户批准；基线和权重未建立前不设改善百分比门槛。

## 非目标

不提高立案率、todo/ready 数或 pool depth；不把 landed tasks/h 当作本 Goal 的主效率指标；不重写 GOAL-918 的历史目标、阈值、AC 状态或负结果；不冻结任务批次或对同一任务执行 A/B；不减少完整验收或放宽质量门；不自动调整生产配置、并发、dispatch、selector、prompt 或 suite 行为。

## 退出条件

- AC-1028：典型交付指标契约明确起止事件、重复 ready、重试、失败/未落地、复杂度分层、汇总权重和质量护栏；可重跑检查器能区分真实读数、未评估和输入缺失，并机械拒绝冻结任务批次/同任务 A/B 作为必要证据。
- AC-1029：统一阶段载体审计使用真实生产 carrier，按 task/run 关联阶段，报告覆盖、样本数、P50/P90/P95、重叠/排除和不确定项；缺失、不可 join、阶段未执行不得补零或读成通过。
- 建立足以解释典型 P50 的生产观察基线后，由用户另行裁定目标门槛和是否开展任何行为变更。完成测量契约或观察报告本身不代表效率已改善；生产变更需独立授权和质量证据。

## 执行顺序

先完成 AC-1028 的测量契约与 AC-1029 的生产载体覆盖审计，再用连续真实任务读数建立分层基线。阶段改善建议在基线和混杂分析完成后单列，不在本 Goal 的测量任务里改生产行为。

## 用户裁定与执行（2026-12-27）

- 激活 GOAL-925 与 AC-1028–1032；五条判据在激活后均以各自 criterion 取得 pass。
- 授权修复 live 比较：append-only 增长判 `extended`，不判 `diverged`，并加负臂；任务 `gap-goal925-live-comparison-growth`（status ready，`goal_ac: AC-1028`）。
- 本 Goal 的测量阶段不改生产配置；供给侧仍是观测输入，不作为本 Goal 要提高的产出。