---
id: gap-develop-red-set-no-priority-signal
title: develop 基线红持续约 4 小时没有「优先修」信号：17/18 轮 suite 红、14 次 baseline-red-exempt 照常落地
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding
2026-12-11 08:34（本地）`6cd925128` 把 `early-gate-boundary.test.mjs` 的 AC5 以 `row?.ms ?? Number.POSITIVE_INFINITY` 形式带上 develop；suite 环境下 `run_early_gate` 合法跳过、不写成本行 ⇒ 该测试在 develop 上恒红。到 12:35（`6c798e16e`，任务 `gap-meta-earlystageverdict`）修复，约 **4 小时**。

这 4 小时里机制本身是**对的**：`baseline-red-exempt` 按「task 红集与 develop 红集逐字相等」连续豁免并落地 14 次，没有放宽门（新红仍硬红）。但**没有任何信号把「develop 自己红了」升级为优先动作**：6 小时窗口 27 轮 suite 中 23 轮红（17 轮由同一条 AC5、4 轮由 goal-store AC8 生产面），同时跑了 21 次 baseline-red（29.3 min）与 21 次 rerun（23.8 min）。红通道在这 4 小时里不再具有任务级区分力，基线修复任务是在约 3h50m 后才被人工立案的。

硬规则 12 的发生率读数：本窗口实测 1 次；同族先例 `gap-goal-acceptance-active-leaks-into-suite-via-driver-anchor-env`（done，环境泄漏导致 8 个测试恒红、视 anchor 谱系时而落地时而烧重试）是第 2 次。因此这里不是「预防新前置」，而是给已发生 ≥2 次的形态补一个读数与动作。

约束：不改 baseline A/B 的豁免判据，不复活 `.halt` 哨兵，不新建第二个红集载体（`gap-develop-red-set-writer` / `gap-develop-red-set-empty-conflates-clean-with-not-evaluated` 已定三态与唯一写者）。

## AC
- [ ] AC1（读数存在且三态）：每次 develop-red-set 求值都落一个派生读数（如 `consecutiveNonClean` / `nonCleanSince` / `ageMinutes`），且在 clean / not-evaluated / non-clean 三态下都可区分；一条可运行命令从真实载体 `.quay/develop-red-set.json` 打印它。
- [ ] AC2（阈值动作，两臂）：读数越过声明阈值（N 次连续非 clean 或 T 分钟）时，driver 产出具名事件/记录并优先立案基线修复；阈值以下什么都不做。两个方向用同一 fixture 时钟实测（能取假）。
- [ ] AC3（生产面）：一次真实非 clean 求值在**生产载体**里留下该读数与动作记录；时间窗只计实现落地之后的记录（硬规则 4 推论三：AC 至少有一条读生产载体）。
- [ ] AC4（不回归）：clean 求值把读数归零且不动作；既有 `baseline-red-exempt` 的逐字相等判据与三态语义不变（对其做逐字断言或 real-run 对照）。

## DoD
- [ ] 真实落地：读数出现在生产载体的真实一轮；阈值动作在真实运行中至少可观察一次（事件/记录）；clean 集不产生动作。
- [ ] 反例判据：把派生读数关掉后，阈值动作消失而豁免行为不变 ⇒ 证明动作由该读数驱动，不是旁路。

## Touches
- plugin/scripts/worker-driver.ts
- plugin/scripts/worker-fan-in.ts
- plugin/test/develop-red-set.test.mjs
- tasks/gap-develop-red-set-no-priority-signal.md