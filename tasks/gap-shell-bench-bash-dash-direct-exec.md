---
id: gap-shell-bench-bash-dash-direct-exec
title: P1 SHELL-BENCH：bash/dash/direct exec 实测，按调用点决策且不做全局替换
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/shell-exec-bench.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
goal_ac: AC-963
---
## Proposal

对高频 shell 调用点分别测 bash、dash 与 direct exec 的冷/热启动、CPU、RSS、退出语义和 quoting 正确性。只对证据通过且语义等价的具体调用点提出或实施变更，禁止全局 shell 替换。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

历史 shell 收敛任务聚焦 TS 架构与脚本数量，没有 open task 对三种执行形态做真实 benchmark 和逐调用点决策。

粒度决定：bench harness 与决策 artifact 是一个独立实验，不触碰生产调用点即可并行；无 open Touches peer。

## Plan

1. 从 EXEC-PROFILE 选累计 shell wall time 前 10 个调用点，冻结 argv/env/cwd/exit fixture。
2. 每个调用点三种 runner 各 warmup≥10、measure≥100，交错顺序，记录 wall/cpu/RSS 与结果 hash。
3. 只对语义 hash 100% 相同且 P95 改善≥15%的调用点形成候选；其余明确 maintain。

## Artifacts and controls

- docs/analysis/shell-exec-bench.json：宿主信息、样本、置信区间、语义 hash 和逐点决策。
- 全局替换负控：artifact/schema 不允许 recommendation.scope=global。

## AC

- [ ] `node --test plugin/test/shell-exec-bench.test.mjs` exit 0，覆盖 argv 空格/引号、pipefail 差异、signal、nonzero exit 和 global-scope 拒绝。
- [ ] 真实宿主前 10 高频调用点每形态 warmup≥10、measure≥100；记录 Node/shell 版本、CPU governor、load 与 PSI。
- [ ] 每点输出 wall P50/P95、user/sys CPU、max RSS、output+exit sha256；任一语义 hash 不同即 ineligible。
- [ ] candidate 需 P95 改善≥15% 且 bootstrap 95% CI 下界>0；不达标逐点 maintain，不聚合后偷换。
- [ ] artifact 中 global replacement count 必须为 0；若实施具体调用点变更，统一 tasks/h 与 guardrail 仍须通过。

## DoD

三种执行形态在真实宿主上实际运行真实调用 fixture，并形成逐调用点可复跑结论；不允许仅靠 microbenchmark 推出全局替换。

## Touches

- plugin/scripts/shell-exec-bench.ts (new)
- plugin/test/shell-exec-bench.test.mjs (new)
- docs/analysis/shell-exec-bench.json (new)
- plugin/scripts/capability-catalog-declarations.json
- docs/proposals/quay-product-outline.md
- tasks/gap-shell-bench-bash-dash-direct-exec.md
