---
id: gap-goal-ring-criteria-parallel-controlled-ab
title: goal 判据并行的受控对照实验（同判据集 N=1 vs N=4，以相位时长与超时条数决定采纳或拒绝）
status: ready
labels: []
parent: null
children: []
extra: {}
---

## Proposal

goal 判据在 `goal-driver.ts:4460` 的循环内逐条 `await gateCriterion(...)`，即串行。quay 近 196 轮 `criteria` 相位均 842 s、最长 5,497 s，均 61 条判据（约 13.8 s/条），占环周期约七成。并行看似能缩短，但它会同时改变每条判据的超时分布与主机负载画像，因此只做**受控对照**，不预设采纳。

用户 2026-12-18 裁定：对照实验可以在 quay 自己的 goal 环上跑，算受控测量。本任务按 GOAL-921 的 S3 执行。

## Contract

C1（同判据集）：两臂必须由同一 `criteria_set_fingerprint` 标识——对当轮参与评估的 AC id + criterion 文本做有序哈希；两臂指纹与载体顶层三者不一致则实验作废。

C2（只测两个量）：`criteria_phase_ms` 与 `timeout_count` 是唯一采纳依据；`criteria_count`、`host_load`、窗口起止时刻必须一并记录，但⛔ 不得用来替代前两者，也不得为其设任意阈值。

C3（结论三态）：`adopt`（N=4 相位时长严格更小**且**超时条数不增加）/ `reject`（写非空理由）/ `not-evaluated`（未跑完或负载不可比，写理由）。三者必须可区分，⛔ 不得用 `adopt` 的形态表达「没测成」。

C4（实现约束）：若 `adopt`，并行实现必须保证每条 verdict 仍归属原 AC、顺序与归属有单测可证；若 `reject`，不得保留未启用的并行代码。任何新增的 `plugin/scripts/*.ts` 必须在同一次落地里完成 capability catalog 声明与单测，否则按既有归档排除检查会红。

measure   两臂 `criteria_phase_ms` 与 `timeout_count`（`.quay/goal-criteria-parallel-ab.json`），`criteria_count` / `host_load` / 实验窗口起止一并记录
band      `adopt` 仅当 N=4 的 `criteria_phase_ms` 严格小于 N=1 且 `timeout_count` 不增；⛔ 不为这两个量设任何数值阈值
invariant `criteria_set_fingerprint_equal = 1`（两臂与载体顶层三处指纹一致，否则实验作废）
invariant `verdict_three_state_distinct = 1`（`adopt`/`reject`/`not-evaluated` 互不同形，非 `adopt` 必须带非空 `reason`）
invoke    在 quay 自己的 goal 环上分别跑 N=1 与 N=4 两臂，产出 `.quay/goal-criteria-parallel-ab.json`
control   负载不可比或未跑完 ⇒ `not-evaluated`（⛔ 不得用 `adopt` 的形态表达「没测成」）；`reject` 时用 `git grep` 证明没有留下未启用的并行实现
resume    两臂 → 载体 → 结论三态分步提交；任一步完成即写盘

## Acceptance Criteria

- [ ] AC1 `.quay/goal-criteria-parallel-ab.json` 存在，两臂 `n` 分别为 1 与 4，三处 `criteria_set_fingerprint` 相等，每臂 `criteria_count>0`、`criteria_phase_ms>0`、`timeout_count` 为非负数字。
- [ ] AC2 `verdict` ∈ {`adopt`,`reject`,`not-evaluated`}；非 `adopt` 有非空 `reason`；`adopt` 时 N=4 相位时长严格小于 N=1 且超时条数不增。
- [ ] AC3 载体记录两臂的 `host_load` 与实验窗口起止时刻，可据此判断两臂负载是否可比。
- [ ] AC4 `adopt` 时：有单测证明判据归属与顺序不变；`reject` 时：用 `git grep` 证明没有留下未启用的并行实现。
- [ ] AC5 在本地复跑 AC-998 的同款判据，退出码 0。

## Definition of Done

- [ ] 实验在 quay 自己的 goal 环上真实跑过，载体的时间窗能与 `.quay/goal-round.jsonl` 的轮次对齐。
- [ ] 结论落地：`adopt` 则改并发并在下一轮读到更短的 `criteria` 相位；`reject` 则记录理由并关闭该方向；`not-evaluated` 则写明缺什么。
- [ ] 下一轮 goal 环 AC-998 转 pass，或保持 not-evaluated 并写明缺口。
- [ ] 全量 suite 绿。

## Touches

- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-criteria-parallel-ab.test.mjs`
- `tasks/gap-goal-ring-criteria-parallel-controlled-ab.md`
