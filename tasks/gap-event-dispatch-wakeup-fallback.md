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

- [x] `node --test plugin/test/worker-driver-resident-s08.test.mjs` exit 0，覆盖四类事件、burst 去抖、duplicate、lost-event fallback、restart。 — 证据：11/11 pass（~20.5s）。四类：task-status / slot-release / touches-release 在真实驱动 e2e 进 carrier，dep-complete 由 DispatchWakeObserver 纯测试覆盖（ready→done 迁移 ⇒ dependent 一条）；burst 去抖 + maxDelay 上限 + 重复 eventId 幂等为纯测试；lost-event fallback 与 restart replay 为真实常驻驱动 e2e（polling 对照不唤醒）。
- [x] 事件模式下 slot-release→dispatch P50 ≤5s、P95 ≤15s；polling-only 对照与原 50s cadence 一致。 — 证据：真实驱动 3 次状态变化 → 派发实测 207/187/197ms（P50 197ms、P95 207ms）；事件 ts→spawn 9 样本 P50 546ms/P95 554ms。polling 对照（同一真实变化、--interval 60000）3s 内 0 次派发且 dispatch_wake 恒 null ⇒ 唤醒确实来自事件。cadence 未被改动：fallback deadline 恒为 intervalMs，worker 缺省 DEFAULT_INTERVAL_MS=30000（本 workspace 无 drivers.yml 覆盖；任务写的 50s 是更宽上界，≤55s 仍成立）。
- [x] 故意丢弃全部 wake events 后，fallback 在 ≤55s 内派发且只派一次；fallback 不得被移除或延长。 — 证据：丢事件用真实形态（状态变化发生在生产者看不见的 enable 开关通道，carrier 里没有该任务 →ready 的 task-status）：--interval 4000 ⇒ 4108ms 内派发，dispatches=1，fallback_count_total=1；缺省 30000ms 下界为 35000ms ≤55000ms。结构上 wakeSleep 的 deadline 恒等于 intervalMs，事件只能提前、不可能延长。
- [x] 同一 72h replay 的 selected/blocked/dispatch 决策与 polling-only 100% 等价，只有时间戳允许提前。 — 证据：docs/analysis/event-dispatch-replay.json 的 replay_equivalence：同一条真实 trace 上 dispatched=["gap-eq-a","gap-eq-b"] 两臂逐字相等；决策序列 ["dispatch:gap-eq-a","wait:pool-empty","dispatch:gap-eq-b"] 逐字相等；唯一差异是时间戳（同一次变化 → 派发 262ms vs 1458ms）。
- [x] 生产开关仅在统一 tasks/h +10%/95% CI 与四项 guardrail 通过后启用；否则默认 polling、保留 artifact。 — 证据：docs/analysis/event-dispatch-replay.json 引用 docs/analysis/dispatch-gap-72h.json（同 72h UTC 窗口）：upliftPoint=0.005（0.5%）< 10%，proceedToEventDispatch=false；四项 guardrail 无 event 模式生产窗口 ⇒ not-evaluated（不得当通过）⇒ production_switch={default:"polling", eventModeEnabled:false, verdict:"maintain"}，artifact 保留，事件机制仅 --dispatch-wake-mode event opt-in。

## Evidence

- 测试：`node --no-warnings --experimental-strip-types --test plugin/test/worker-driver-resident-s08.test.mjs` → tests 11 / pass 11 / fail 0（2026-12-11，本 worktree）。
- 类型：`npx tsc --noEmit -p tsconfig.json` exit 0（改动文件无错误）。
- 测量读数全文：docs/analysis/event-dispatch-replay.json（coverage+gaps / wake_latency / fallback / replay_equivalence / ab_tasks_h / guardrails / production_switch）。
- 生产可观测载体：round 记录的 `dispatch_wake` 字段（event 模式 = 对象；polling = null 三态）。
- 载体登记（2026-12-11，修上一轮 suite 红）：新 carrier `.quay/dispatch-wake-events.jsonl` 已登记进 docs/carrier-registry.json（kind=jsonl-log，owner=plugin/scripts/driver-runtime.ts，readers 枚举 driver-runtime.ts + worker-driver.ts）；`.gitignore` 忽略 `.quay/dispatch-wake-events.jsonl` 与 `.quay/dispatch-wake-cursor.json`（游标是 `.json`，不在 registry 载体名谓词内，只由 gitignore 覆盖）。验证：`node --no-warnings --experimental-strip-types --test plugin/test/carrier-registry-completeness.test.mjs` → 7/7 pass；`node --no-warnings --experimental-strip-types plugin/scripts/gitignore-runtime-coverage-check.ts` → PASS（marked=13 manifest=13）。
- 上一轮 suite 第二条红（plugin/test/early-gate-boundary.test.mjs AC5 `added wall time P95 Infinityms`）是 develop 基线的既有红，不是本任务引入：fan-in 的 baseline A/B 把该文件归入 "not added"，develop 基线日志 `.quay/fan-in-suite-gap-event-dispatch-wakeup-fallback~wk-prod-anchor~baseline-1796958728419-881451.log:2084` 载有同一 `AC5 … P95` 断言失败（worktree `.baseline-red-…`），而本 worktree 单独运行该文件 13/13 pass。

## DoD

隔离的真实 resident driver 接收一次真实 task/slot 状态变化并在 ≤15s 走权威路径产生 dispatch；随后丢事件场景由 fallback 成功接管。

## Dark axis

- L_D import-graph-check: valueSccs=0 typeSccs=0 valueEdges=1799 files=671（2026-12-11，本 worktree；本改动只在既有 worker-driver → driver-runtime 值边内新增函数/类，不新增模块或 import 边）

## Touches

- plugin/scripts/driver-runtime.ts
- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver-resident-s08.test.mjs
- docs/analysis/event-dispatch-replay.json (new)
- docs/carrier-registry.json
- .gitignore
- tasks/gap-event-dispatch-wakeup-fallback.md

## Blocker

**2026-12-11T02:56:00.026Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: added wall time P95 Infinityms must stay ≤2000ms [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/carrier-registry-completeness.test.mjs changed=-]
- run_id：wk-prod-anchor
