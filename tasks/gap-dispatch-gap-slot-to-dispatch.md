---
id: gap-dispatch-gap-slot-to-dispatch
title: P0 DISPATCH-GAP：slot 释放→派发延迟、50s 轮询/分支/Touches 阻塞分解
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/dispatch-gap-profile.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
goal_ac: AC-958
---
## Proposal

量出 worker 可用 slot 出现到 dispatch record 产生的真实延迟，并把时间分到 50s fallback 轮询、错误 branch/root、候选为空、依赖、Touches 重叠和 selector。这里的 slot 是任务派发槽，不是 AC69 的 suite flock 槽。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->旧 gap-ac69-suite-slot-full-should-queue-not-wait 已 done，结论是 suite gap 中位 123.4s 且维持；本任务对象是 worker dispatch spine，指标与修法均不同。无 open task 拥有相同机制。

粒度决定：新 profiler 与独立测试无 open peer；后续 EVENT-DISPATCH 依赖本读数，诊断与机制切换分开验收。

## Plan

1. 从 frozen 72h baseline 重建每次 slot-release、candidate-ready、selector-start/end、dispatch-write 的事件序列。
2. 将每个 gap 唯一归因到 poll wait / wrong branch or repo root / dependency / Touches / selector / unknown，并保留原始事件引用。
3. 对 50s 边界做直方图和反事实 replay；不在本任务引入新的唤醒机制。

## Artifacts and controls

- docs/analysis/dispatch-gap-72h.json：逐事件 gap、归因、P50/P95 与 unknown rate。
- docs/analysis/dispatch-gap-72h.md：AC69 区分、阻塞瀑布图和下一步阈值。
- 对照是同项目同复杂度、poll-tick 相位随机化 replay；unknown 不得并入 poll。

## AC

- [ ] `node --test plugin/test/dispatch-gap-profile.test.mjs` exit 0，至少覆盖 50s poll、wrong-root、depends_on、Touches 和 unknown 五类。
- [ ] 三个项目每个给出 slot-release→dispatch 的 n、P50/P95、>50s 与 >100s 占比；n<20 时明示 insufficient-sample。
- [ ] 归因覆盖率 ≥95%；剩余 ≤5% 必须逐事件保留 source refs，禁止用 `other=0` 隐去。
- [ ] Touches 阻塞使用真实 `checkTouchesPair` 结果；wrong-root 用事件记录的 resolved root 与 task provider root 对比，不用 cwd 推测。
- [ ] 50s 反事实 replay 输出避免的 idle slot-hours 与理论 tasks/h 上限，但不据此直接改生产默认。

## DoD

至少一个真实 slot-release→dispatch 链被端到端重放，并能从 raw event 定位到唯一归因；artifact 给出是否值得进入 EVENT-DISPATCH 的量化阈值。

## Touches

- plugin/scripts/dispatch-gap-profile.ts (new)
- plugin/test/dispatch-gap-profile.test.mjs (new)
- docs/analysis/dispatch-gap-72h.json (new)
- docs/analysis/dispatch-gap-72h.md (new)
- plugin/scripts/capability-catalog-declarations.json
- docs/proposals/quay-product-outline.md
- tasks/gap-dispatch-gap-slot-to-dispatch.md
