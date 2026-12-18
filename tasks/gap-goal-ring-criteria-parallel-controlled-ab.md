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

## Result

判据集 = GOAL-918 / GOAL-920 / GOAL-921 名下全部 40 条 AC（与 pass 1 同一谓词），两臂各跑一遍，
同一条 `gateCriterion`、同一指纹 `de3bb25d601128ab8755c89a335801c938056c3110083126d7b2e738a4907c07`。
载体 `.quay/goal-criteria-parallel-ab.json`，**verdict = `adopt`**（`reason: null`）：

| 臂 | criteria_phase_ms | timeout_count | criteria_count | 窗口（UTC） | loadavg-1m | cpu PSI avg10 |
|---|---|---|---|---|---|---|
| N=1 | 142,608 | 0 | 40 | 05:16:56.169 → 05:19:18.777 | 51.08 .. 57.56 | 1.00 .. 2.02 |
| N=4 | 68,818 | 0 | 40 | 05:19:18.778 → 05:20:27.596 | 51.36 .. 55.74 | 1.00 .. 1.43 |

- 同判据集：两臂与载体顶层三处指纹相等（C1）。判据条数两臂同为 40（C2 记录项，不参与采纳）。
- 超时：两臂 `timeout_count` 均为 0。40 条里 35 条真跑、5 条 `declared`（那三个载体在本仓主检出里同样缺失，
  两臂逐条一致 ⇒ 不是并行引入的差异）。
- 可比性：两臂观测到的 loadavg-1m 区间重叠（N=4 的 51.36..55.74 ⊂ N=1 的 51.08..57.56），
  两臂 `host_load.evaluated` 均为 true ⇒ 按「区间重叠」这条阈值自由的判据可比（C3 的 not-evaluated 未触发）。
- 复跑：同一实现连跑三次，三次都是 `adopt`（142,608/68,818；123,327/47,362；132,687/49,068）——
  前两次有 20 条判据因载体不在本 worktree 而落 `declared`，第三次先把判据读的载体拷进来，
  故载体取第三次（判据集最接近生产画像）的读数。
- 采纳落点：`plugin/scripts/drivers.yml` 的 `kinds.goal.criteria_concurrency: 4`
  （`goalCriteriaConcurrency` 读取；**代码缺省仍是 1** ⇒ 第三方项目不声明就还是串行）。
- 归属与顺序：`createOrderedGatePool` 按 index 取回结果（结构保证）；两条单测钉住
  「N=4 的结果顺序/归属与串行逐字相同」与「在飞条数被宽度钳住」。

## ADR-007 暗轴读数

- L_D archguard(plugin/scripts, class 粒度): cycles=0, entities=6042, relations=8811
  （`archguard_analyze` + `archguard_detect_cycles`，scope `f94a176e`，staleness=fresh；本任务只加
  `goal-driver → suite-load-sampler` / `→ write-json-atomic` 两条指向叶子模块的边，未引入回路。
  package 粒度的同一次查询返回 `evaluated:false`（无目录级模块图）⇒ 该粒度**未评估**，⛔ 不当 0 用。）

## Acceptance Criteria

- [x] AC1 `.quay/goal-criteria-parallel-ab.json` 存在，两臂 `n` 分别为 1 与 4，三处 `criteria_set_fingerprint` 相等，每臂 `criteria_count>0`、`criteria_phase_ms>0`、`timeout_count` 为非负数字。
- [x] AC2 `verdict` ∈ {`adopt`,`reject`,`not-evaluated`}；非 `adopt` 有非空 `reason`；`adopt` 时 N=4 相位时长严格小于 N=1 且超时条数不增。
- [x] AC3 载体记录两臂的 `host_load` 与实验窗口起止时刻，可据此判断两臂负载是否可比。
- [x] AC4 `adopt` 时：有单测证明判据归属与顺序不变；`reject` 时：用 `git grep` 证明没有留下未启用的并行实现。
- [x] AC5 在本地复跑 AC-998 的同款判据，退出码 0。

## Definition of Done

- [x] 实验在 quay 自己的 goal 环上真实跑过，载体的时间窗能与 `.quay/goal-round.jsonl` 的轮次对齐。
- [ ] 结论落地：`adopt` 则改并发并在下一轮读到更短的 `criteria` 相位——改并发已落地（`drivers.yml` `criteria_concurrency: 4` + `goalCriteriaConcurrency` 读取点，代码缺省仍 1）；「下一轮读到更短的相位」是落地后由 goal 环自身产出的读数，本任务不代填（待外部）。
- [ ] 下一轮 goal 环 AC-998 转 pass——本树内 AC-998 判据已 pass（`goal gate AC-998` exit 0）；ring 读到同一载体取决于主检出追上 develop 的时点，未追上时的缺口就是这一条（待外部）。
- [ ] 全量 suite 绿（待外部）。

## Touches

- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/drivers.yml`
- `plugin/test/goal-criteria-parallel-ab.test.mjs`
- `.quay/goal-criteria-parallel-ab.json`
- `tasks/gap-goal-ring-criteria-parallel-controlled-ab.md`
