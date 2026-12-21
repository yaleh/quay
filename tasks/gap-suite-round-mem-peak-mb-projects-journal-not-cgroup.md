---
id: gap-suite-round-mem-peak-mb-projects-journal-not-cgroup
title: verification-round 的 mem_peak_mb 是 journal "Consumed" 二次派生读数，与同一轮 cgroup
  memory.peak 相差约 100×（仪器故障，不是低内存）
status: needs-human
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

`verification-round.jsonl` 的 `mem_peak_mb` 是消费侧唯一的"这一轮吃了多少内存"读数，但它与**同一轮自己写的** `suite-memory-evidence-<runId>.json` 的 `peakBytes` 相差约 96–114×，且 81/81 轮都落在 27–48 MB 这一小段——即"读数与真实值无关，且与『没超』同形"（硬规则 3b / 4）。

同轮实证（2026-12-21T06:44Z，runId `mfi-gap-instrument-decay-catch-up-develop-condition-expired-1797835418762-f5dcaa`）：
- `verification-round.jsonl`：`mem_peak_mb: 40.7`，同轮 `cpu_time_s: 3512.72`、`laneCount: 21`、`durationMs: 568802`（CPU 维与车道数自洽 ⇒ journal 的**作用域是对的**，坏的是 memory 这一维）。
- `.quay/suite-memory-evidence-<runId>.json`：`peakBytes: 4089491456`（≈3900 MB）、`processTreeAccounting.maxRssBytes: 5251182592`。
- 差 96×。

独立复证：`scripts/analysis/goal918-suite-resource.mjs:1193` 的 F4 在 60 轮上量到 `mem_peak_mb` p50 38.9 MB vs 同轮 cgroup `memory.peak` p50 4424.6 MB（113.7×）。F4 至今仍只是 hypothesis，没有任务落地。

缺陷机制（不是"值偏小"）：`parseSystemdConsumedLine`（`plugin/scripts/suite-accounting.ts:415-436`）从 journal 的 `Consumed … N memory peak` 取峰值，`full-suite-runner.ts:6430` 把它投影进轮记录。而**同一个 runner 已经用 `SuiteMemorySampler` 直接读 scope 的 `memory.peak` 并写 evidence 文件**（`full-suite-runner.ts:4726+`、`:1985-2056`）。于是同一位移上存在**两条派生**：直接量（cgroup `memory.peak`）与二次派生（journal 文本）。二次派生现在是坏的，而消费侧读的正是它。

⛔ 本任务不改任何判定语义、不调并发、不碰 heavy 阈值；这是纯读数修复。

## Plan

1. 定向（先取证再改）：对 ≥5 个同 runId 的轮，并排打印 `mem_peak_mb`、evidence 的 `peakBytes`、`processTreeAccounting.maxRssBytes`、以及 journal 原始 `Consumed` 行与它所属的 unit 名，确定 journal 读的到底是哪一个 scope（是否 `run-<pid>.scope` 与最终 scope 不同、是否读到已拆掉的 wrapper）。把根因写成一句话 + 证据；判不出来就如实写 `NOT-EVALUATED` 并说明缺哪条输入。
2. 单一来源：让轮记录的 `mem_peak_mb` 直接投影 evidence 的 `peakBytes`（一次测量一次投影；仓内既有纪律是"second derivation = second silently-diverging answer"，见 `suite-scheduler.ts:661-664` 的同款注释）。只有在 evidence 缺失/不可评估时才退回 journal，并在记录里写明来源。
3. 三态来源字段（硬规则 3b）：轮记录必须携带 `mem_peak_source`（如 `scope-peak` / `journal-consumed` / `unavailable`）；读不懂就写 `mem_peak_mb: null` + 命名原因（沿用 `load_read_error`），⛔ 不写一个看起来合理的错数。该字段同时是 checker 区分 pre-fix / post-fix 行的依据。
4. 加判据（可执行、可取假）：同 runId 的 `mem_peak_mb * 1 MiB` 与 `peakBytes` 的偏差必须落在**声明容差**内（容差要写理由，⛔ 不要为了绿而放大）。
5. 消费侧回归：`plugin/scripts/suite-evidence-report.ts:1028` 与 `scripts/analysis/goal918-suite-resource.mjs:390` 现在应拿到可用值；若 F4 因此不再成立，在任务体里写明（⛔ 不改冻结的分析产物）。

## Acceptance Criteria

- [ ] 新 checker `plugin/scripts/suite-round-memory-projection-check.ts --root <root> --check` 仅在以下条件 exit 0：窗口内每个同时具备轮记录与 evidence 文件的 runId，`mem_peak_mb * 1 MiB` 与 `peakBytes` 的偏差 ≤ 声明容差；输出条数、n、容差，以及每轮的 `mem_peak_mb` / `peakBytes` / 偏差。
- [ ] 同一 checker 在「轮记录有值、evidence 也有值但两者不一致」时 exit 1；在「轮记录缺值而 evidence 有值」时 exit 1（缺值 ≠ 合格）；在 evidence 也不可得时输出 `NOT-EVALUATED`（独立取值、exit 3），⛔ 不与合格同形。
- [ ] 负控制（fixture，逐条可复跑）：(a) journal=40 MB / sampler=4000 MB ⇒ exit 1；(b) sampler 不可用 ⇒ 轮记录必须 `mem_peak_mb: null` + 命名原因，且 checker 判 `NOT-EVALUATED` 而不是合格；(c) 轮记录缺键 ⇒ exit 1。
- [ ] 正控制：两条读数一致的 fixture ⇒ exit 0。
- [ ] 投影来源判据（⛔ 不是恒等式）：给投影路径同时喂「journal `mem_peak_mb=40.7`」与「evidence `peakBytes=4089491456`」两份输入，输出必须是 evidence 侧的值（≈3900 MB），⛔ 不是 40.7；evidence 缺失时输出 `null` + 命名原因。把实现改回读 journal ⇒ 该测试必须变红（贴两次运行的 exit code 作为反例证据）。
- [ ] 真实载体判据（⛔ 不是 fixture）：对真实 `.quay/verification-round.jsonl` 与其同 runId 的 `.quay/suite-memory-evidence-*.json` 跑 checker，必须把**修复前**写出的行判为 `NOT-EVALUATED (pre-fix)` 并报出实测偏差（样本：40.7 MB vs ≈3900 MB）；把这些旧行判成合格 ⇒ exit 1。贴出被检 runId、两个读数、条数与命令。

## Definition of Done

轮记录的 memory 维与 evidence 的 `peakBytes` 同源或可对账，且轮记录携带三态 `mem_peak_source`；`40.7 MB vs 3900 MB` 这种形态不再能通过任何判据；不可评估时字段是 `null` + 命名原因而不是一个合理-looking 的错数。无并发设置、无 heavy 阈值、无判定语义变更；无测试被删除或弱化。证据是命令输出 + 真实载体读数，不是意图说明。

## Touches

- plugin/scripts/full-suite-runner.ts
- plugin/scripts/suite-accounting.ts
- plugin/scripts/suite-round-memory-projection-check.ts (new)
- plugin/test/suite-round-memory-projection-check.test.mjs (new)
- tasks/gap-suite-round-mem-peak-mb-projects-journal-not-cgroup.md
- plugin/scripts/capability-catalog-declarations.json

## ADR-007 dark-axis record

- L_D 该轴仍暗,理由:本任务只在既有 runner 内改一处投影、给 suite-accounting 增一个来源判定分支，并新增一个只读 checker 与其测试；不新增或搬迁模块、不新增包间或目录间 import 边，因此无法移动 L_D（依赖结构/环）与 L_G（god-package）读数——本任务不取数值读数。

## Needs-Human

**执行 2026-12-21T08:00:19.057Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[生产载体判据（⛔ 不是 fixture）：修复落地后**新产生**的 ≥5 轮里，`.quay/verification-round.jsonl` 的 `mem_peak_mb` 与 `.quay/suite-memory-evidence-*.json` 的 `peakBytes` 在容差内；N 只计落地时间之后的记录。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

**2026-12-21T16:20+08:00 — 作者改写，阻碍已消除**：原 AC-5 把一个需要等待新轮次的判据写进了 AC，`ready-pool-check.ts` 的 `unsatisfiableUnannotatedAc` 按声明式位置判定命中，单轮内结构上不可满足。现已改写为两条可在本轮验收的判据（投影来源判据 + 真实载体重放判据），并补 `mem_peak_source` 三态字段作为 pre-fix / post-fix 的区分依据。判据本身未改，改的是作者自己的 AC 写法。