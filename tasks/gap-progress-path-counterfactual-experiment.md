---
id: gap-progress-path-counterfactual-experiment
title: R6 隔离反事实执行：配对计划动作能否生成缺失证据
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-progress-path-temporal-corpus
  - gap-progress-path-independent-reference
  - gap-progress-path-policy-adapters
  - gap-progress-path-isolated-harness
  - gap-progress-path-replay-experiment
goal_ac: AC-1119
---
## Proposal
仅对预注册且可重建的事件子集，在隔离历史副本中比较候选计划动作与对照动作能否产生指定缺失证据。两组固定同一起始状态，运行空间为可丢弃 worktree，不存在活跃 driver 或生产写入。明确重建局限；改变计划后产生的下游结果不视为原事件真实结果。

## Plan
新增 run-counterfactual.mjs、配对记录 schema 和独立测试。执行前绑定原事件、起始状态摘要、允许动作、预期证据和控制条件；检查 R4 sandbox 及停止/清理路径。逐对保留消费者真实输出、失败、停止与清理收据；无法构成可执行配对时记录 not-evaluated 的具体原因，不以模拟结果冒充因果发现。

## AC
- [ ] `node experiments/progress-path-repair/check.mjs --claim counterfactual` 校验实际配对 run 记录、相同起始状态、输出消费者读数、停止与清理收据，缺失时以非零退出。
- [ ] `node --test plugin/test/progress-path-counterfactual.test.mjs` 验证配对起始 state digest 相同，动作组与 control 可区分，并且每个真实消费者输出归属到对应配对。
- [ ] `node --test plugin/test/progress-path-counterfactual.test.mjs` 验证隔离环境无活跃 driver、拒绝生产写操作且终止后留下可读清理收据。
- [ ] `node --test plugin/test/progress-path-counterfactual.test.mjs` 验证原下游事件结果没有被改变计划后的结果覆盖；不可重建事件以带理由的 not-evaluated 保留。

## DoD
可重建子集的真实配对执行和消费端证据已留存，隔离及清理由独立读取核验；不可执行子集保留明确 not-evaluated 说明。不得把计划变更后的副本结果表述为原事件 ground truth。

## Touches
- experiments/progress-path-repair/run-counterfactual.mjs (new)
- experiments/progress-path-repair/counterfactual-records.jsonl (new)
- plugin/test/progress-path-counterfactual.test.mjs (new)
- tasks/gap-progress-path-counterfactual-experiment.md

## 授权状态

- **未授权**。反事实实验若需调用付费模型，必须**另行**冻结批次并获批，⛔ 不得复用 R5 的 `batch-r5-20261231`。
- 可定义批次的时点：本任务的依赖（含 R5）落地、且 R5 的真实 run records 可用之后。
- 当前状态 = **待外部**。它不是 done，也不是「not-evaluated 即终态」。