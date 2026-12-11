---
id: gap-event-dispatch-wakeup-fallback
title: P1 EVENT-DISPATCH：事件唤醒派发并保留有界轮询 fallback
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/worker-driver-resident-s08.test.mjs
depends_on:
  - gap-dispatch-gap-slot-to-dispatch
  - gap-selector-fastpath-deterministic-replay
goal_ac: AC-962
---
## Proposal

在 task status、slot release、dependency completion 与 Touches blocker release 发生时唤醒 dispatch loop；50s 轮询保留为丢事件/重启 fallback，而非删除。事件只触发重算，仍复用同一 selector/filter/dispatch 权威路径。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->AC155 已完成配置/控制态分界并要求事件触发保留兜底轮询；本任务是在 DISPATCH-GAP 新读数上实现 worker dispatch wakeup，不重复 AC155 的配置合并。与两个 meta-call 的 driver-runtime Touches overlap 属调度冲突，不是机制重复。

粒度决定：事件生产、去抖与 fallback 必须端到端验收，拆分会产生只写不消费的死事件；与 selector 中心文件 overlap 时串行。

## Plan

1. 定义最小 wake event schema 和单调 event id；把四类真实状态变化接到同一 debounce queue。
2. 唤醒后调用现有 applyTaskFilters/selector/dispatch，不写第二条派发路径；重复/乱序事件幂等。
3. 用丢事件、burst、重启 replay 验证 50s fallback，并与 polling-only 做相同 72h trace A/B。

## Artifacts and controls

- docs/analysis/event-dispatch-replay.json：事件覆盖、wake latency、fallback 次数与 A/B tasks/h。
- 事件 carrier 明示 coverage/gaps；缺口不能宣称 event-complete。

## AC

- [ ] `node --test plugin/test/worker-driver-resident-s08.test.mjs` exit 0，覆盖四类事件、burst 去抖、duplicate、lost-event fallback、restart。
- [ ] 事件模式下 slot-release→dispatch P50 ≤5s、P95 ≤15s；polling-only 对照与原 50s cadence 一致。
- [ ] 故意丢弃全部 wake events 后，fallback 在 ≤55s 内派发且只派一次；fallback 不得被移除或延长。
- [ ] 同一 72h replay 的 selected/blocked/dispatch 决策与 polling-only 100% 等价，只有时间戳允许提前。
- [ ] 生产开关仅在统一 tasks/h +10%/95% CI 与四项 guardrail 通过后启用；否则默认 polling、保留 artifact。

## DoD

隔离的真实 resident driver 接收一次真实 task/slot 状态变化并在 ≤15s 走权威路径产生 dispatch；随后丢事件场景由 fallback 成功接管。

## Touches

- plugin/scripts/driver-runtime.ts
- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver-resident-s08.test.mjs
- docs/analysis/event-dispatch-replay.json (new)
- tasks/gap-event-dispatch-wakeup-fallback.md
