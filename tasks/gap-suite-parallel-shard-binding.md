---
id: gap-suite-parallel-shard-binding
title: P1 SUITE-PARALLEL：shard 并行与 base/candidate/config 绑定证据
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/suite-scheduler.test.mjs
    plugin/test/full-suite-runner-s12.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
  - gap-early-gate-ratchet-import-boundary
goal_ac: AC-964
---
## Proposal

在完整验收不降级的前提下评估 suite shards。每个 shard 证书必须绑定同一 base SHA、candidate SHA、config hash、selected test set 与结果；缺一项或跨版本拼接均拒绝 fan-in。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->gap-ci-self-hosted-runner-shares-fleet-host（ready）也触及 full-suite-runner.ts，但它约束 CI cgroup/并发并等待真实 CI run；本任务验收 shard 证书绑定与本地 fan-in，机制独立，保留两任务并由 Touches 串行。

粒度决定：scheduler 与证书验证构成一个不可拆的安全边界；拆开会出现并行了但证据可拼接的降级。

## Plan

1. 按历史 per-file duration 与资源标签生成 deterministic shards，记录 config 与 selection hash。
2. 并行运行 shards 并产出逐 shard 证书；fan-in 验证全覆盖、无重叠遗漏、身份完全一致。
3. 在相同 base/candidate/config 上与串行完整套件 A/B，测 wall、CPU/RAM/IO PSI、红点与 tasks/h。

## Artifacts and controls

- docs/analysis/suite-parallel-ab.json：shard plan、证书 hashes、资源曲线与 A/B。
- 负控：交换 base/candidate/config/test-set 任一字段均必须硬红，不能 not-evaluated 后放行。

## AC

- [ ] `node --test plugin/test/suite-scheduler.test.mjs plugin/test/full-suite-runner-s12.test.mjs` exit 0，含四类证书错配负控。
- [ ] 每个 shard 证书含 baseSha、candidateSha、configSha256、selectionSha256、resultSha256；fan-in 要求全 shard 五字段一致/完备。
- [ ] 真实 A/B 至少各 5 轮交错运行；并行 wall P50/P95、CPU/RAM/IO PSI 与串行对照逐项报告。
- [ ] 并行与串行的测试集合和 verdict 100% 等价；任何漏测、重复导致的 verdict 差异即拒绝。
- [ ] 仅当 wall P95 改善≥20%、统一 tasks/h 门槛通过且四项 guardrail/PSI 不恶化时改变默认；否则 maintain。

## DoD

一组真实 base/candidate/config 上的完整 suite 被多 shard 实际执行并由绑定证书 fan-in；完整验收集合逐项等价，没有以 thin/scoped 替代 full。

## Touches

- plugin/scripts/full-suite-runner.ts
- plugin/scripts/suite-scheduler.ts
- plugin/test/suite-scheduler.test.mjs
- plugin/test/full-suite-runner-s12.test.mjs
- docs/analysis/suite-parallel-ab.json (new)
- tasks/gap-suite-parallel-shard-binding.md
