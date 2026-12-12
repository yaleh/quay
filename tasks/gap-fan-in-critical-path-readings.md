---
id: gap-fan-in-critical-path-readings
title: fan-in 慢只有单点 P95：新增只读关键路径聚合（per-step P50/P95 + lock wait/hold join + top 3 成本）
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-task-check-self-touch-single-verdict-landing
  - gap-ready-pool-starvation-readings
---
## Proposal

**问题（读数）**：quay fan-in P95 7217.158s，占三分量路径 37.6%；`.quay/worker-outcome.jsonl` 603 条 `fan_in_lock_wait_ms`：p50 14ms、p95 2,484,678ms（41.4min）、max 10,858,829ms（3.0h）；2715 条 `mechanical_fan_in.lockHoldSecs`：p50 356s、p95 1124s、max 5508s；`.quay/fan-in-step-trace.jsonl` step-end：suite p95 686s、suite-recovery p95 602s、suite-recovery-baseline-exempt p95 1086s、scoped-gate p95 101s。

**目标**：新增**只读** `plugin/scripts/fan-in-critical-path.ts` + `plugin/test/fan-in-critical-path.test.mjs`，聚合同一 trace 的 per-step P50/P95/n/fail/not-evaluated，join lock wait/hold，输出 top 3 成本与具名 next action；不改调度。

## Contract

measure fan-in-critical-path = `node --experimental-strip-types plugin/scripts/fan-in-critical-path.ts --root . --json` 输出里的字段 steps 与 locks
band fan-in-critical-path = fixture 已知 step/lock 读数 ⇒ 精确百分位；生产 run 输出 top 3 与 lock wait P50/P95
invariant critical-path-sums = 每个 step 的 n 与 trace 中同 step 记录数相等；percentiles 与排序后的样本逐位一致
invoke `node --test plugin/test/fan-in-critical-path.test.mjs`
control 在 fixture 里删掉一个 step 记录 ⇒ 该 step 的 n 与输出 top 3 同时变化；恢复后复现
resume n/a: 只读聚合，不改 driver 生命周期或轮次续跑状态

## AC

- [ ] AC1 fixture：已知 step/lock 读数 ⇒ P50/P95 精确相等；贴输入与输出。
- [ ] AC2 生产 run：top 3 成本 step + lock wait/hold P50/P95；贴读数与具名 next action。
- [ ] AC3 不可读 ⇒ `evaluated:false` + 具名 reason，⛔ 不补零。
- [ ] AC4 `node --test plugin/test/fan-in-critical-path.test.mjs` exit 0；贴 tests/pass/fail。
- [ ] AC5 新脚本在 `plugin/scripts/capability-catalog-declarations.json` 声明齐 6 个字段；`capability-catalog.sh --summary` 无 unclassified。
- [ ] AC6 scoped 门 + 机械 fan-in 绿。

## DoD

- AC1–AC6 全绿；真实 run 点名 top 成本并给出具名 next action；⛔ 不以 fixture 冒充生产读数。
- 只读：不改调度、不写状态；后续真正的 fan-in 优化另立任务并需 A/B。

## Touches

- plugin/scripts/fan-in-critical-path.ts (new)
- plugin/test/fan-in-critical-path.test.mjs (new)
- plugin/scripts/capability-catalog-declarations.json
- tasks/gap-fan-in-critical-path-readings.md

## Dark Axis

该轴仍暗,理由:新增一个只读聚合叶子与其测试，不改变调度或状态写入路径，不新增并发行为，无 L_D / L_G 读数可采。