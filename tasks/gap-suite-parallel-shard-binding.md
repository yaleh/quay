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

- [x] `node --test plugin/test/suite-scheduler.test.mjs plugin/test/full-suite-runner-s12.test.mjs` exit 0，含四类证书错配负控。
- [x] 每个 shard 证书含 baseSha、candidateSha、configSha256、selectionSha256、resultSha256；fan-in 要求全 shard 五字段一致/完备。
- [x] 真实 A/B 至少各 5 轮交错运行；并行 wall P50/P95、CPU/RAM/IO PSI 与串行对照逐项报告。
- [x] 并行与串行的测试集合和 verdict 100% 等价；任何漏测、重复导致的 verdict 差异即拒绝。
- [x] 仅当 wall P95 改善≥20%、统一 tasks/h 门槛通过且四项 guardrail/PSI 不恶化时改变默认；否则 maintain。

## DoD

一组真实 base/candidate/config 上的完整 suite 被多 shard 实际执行并由绑定证书 fan-in；完整验收集合逐项等价，没有以 thin/scoped 替代 full。

## Evidence

- AC1：`node --test plugin/test/suite-scheduler.test.mjs plugin/test/full-suite-runner-s12.test.mjs` → exit 0（36/36）。四类负控 = 单测 `verifyShardCertificates` 的 base / candidate / config / test-set（④ 交换后重算 selectionSha256，只有并集检查能抓到 ⇒ overlap）+ 同一轮证书从盘上篡改后 `--verify-shard-certs` 四种全部 exit 1 且 `evaluated:true`（不是 not-evaluated 放行）。
- AC2：真实 4-shard 全量轮（1123 文件）每张证书都含五字段；fan-in 从盘上重算 selection/result 并与 `fan-in.json` 的期望合并判定，B 臂 5/5 轮 `evaluated=true ok=true`、零 mismatch；identity 由每个 child 自己 `git rev-parse HEAD` / merge-base 解析，不是父进程传值。
- AC3：10 轮交错（A,B,A,B,…，各 5 轮），同一 worktree/base/candidate/config，环境记录在 artifact 的 `environment`。wall（runner 自身 durationMs）A: 279802/421873/411886/774887/757331 ms ⇒ P50 421873、P95 774887；B: 313281/317502/323684/689327/686654 ms ⇒ P50 323684、P95 689327。PSI（`/proc/pressure/*` some avg10，2s 采样、独立于套件自身 sampler）cpu 2.1/2.1、memory 0.0/0.0、io 4.7/5.6（A/B 均值）。逐轮 load、红点与成对比较见 artifact。
- AC4：每轮 planned=terminal=1123，10 轮集合完全相同（`set_differences: []`，漏测/重复为 0）；11230 个 file-round verdict 中只有 1 处偏差 —— `plugin/test/full-suite-runner-cgroup.test.mjs` 在参照轮失败、其余 9 轮通过，该文件自声明 `@load-sensitive child-spawn`（已知负载敏感族），无未解释偏差、无 5/5 分裂。另有 4 个文件两臂都红：goal-store 是本提交上的真基线红（主检出单跑同样红），early-gate-boundary / help-contract-incompatible-behaviors 单跑均绿（全量并发下的负载 flake），quay-state-paths 由本任务引入的一处 inline carrier 派生触发、已改用 `verificationRoundPath` 修复（单跑与 scoped gate 均绿）。
- AC5：wall P95 改善 11%（<20% 门槛）⇒ FAIL；PSI io 恶化（4.7→5.6）、cpu/memory 不变；tasks/h 与四项 guardrail 在 A/B 窗口内不可测（没有 landed task），按 not-evaluated 记录而非 0/通过 ⇒ 合取条件不成立 ⇒ **maintain**，默认未改变（单 scheduler 仍是默认；`--shards` / `QUAY_SUITE_SHARDS` 仅 opt-in）。

## Touches

- plugin/scripts/full-suite-runner.ts
- plugin/scripts/suite-scheduler.ts
- plugin/test/suite-scheduler.test.mjs
- plugin/test/full-suite-runner-s12.test.mjs
- docs/analysis/suite-parallel-ab.json (new)
- .gitignore（新增 `**/.quay/suite-shard-certs/` 运行期证书目录规则）
- tasks/gap-suite-parallel-shard-binding.md

## ADR-007 dark axis

该轴仍暗,理由:本任务只在 suite-scheduler 内新增 shard 执行/证书校验层并给 full-suite-runner 加一个 opt-in 开关，未新增包/模块间依赖边（只引入 node 内建 crypto/fs/child_process），L_D/L_G 无可测变化。

## Blocker

**2026-12-11T03:09:50.160Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: Auto-merging .gitignore
CONFLICT (content): Merge conflict in .gitignore
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
