---
id: gap-fleet-concurrency-resource-scan
title: P1 FLEET-CONCURRENCY：多项目/worker/subagent/tool/test 逐级扫描 CPU/RAM/IO PSI 与
  provider 限制
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/effective-capacity-probe.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
  - gap-dispatch-gap-slot-to-dispatch
goal_ac: AC-965
---
## Proposal

在多项目共享宿主上逐级扫描 project、worker、subagent、tool、test 并发，记录 CPU/RAM/IO PSI、OOM、load、provider rate/quota 与 accepted tasks/h，找出瓶颈层和安全 operating point。先测量，不替代等待人裁定的默认 oversubscription 任务。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

<!-- dedup-ref -->gap-suite-default-oversubscription-assumes-dedicated-host 仍 needs-human，问题是默认配置形状；gap-ci-self-hosted-runner-shares-fleet-host 处理 CI 第四并发源。本任务只产出分层容量曲线与 provider 限制证据，不恢复、不覆盖这两条任务。

粒度决定：五层扫描使用同一资源采样器和吞吐口径，合并成一条避免跨实验不可比；无 substantive open Touches peer。

## Plan

1. 固定 workload mix 和 provider 账号/模型，按 project→worker→subagent→tool→test 一次只升一层，至少 5 个台阶。
2. 每台阶 warmup 后持续 ≥20min，采样 CPU/RAM/IO PSI、OOM、fork、provider 429/queue、tasks/h 与 guardrail。
3. 用 saturation/拐点而非峰值挑 operating point；输出宿主级总预算与项目份额建议，但不直接改全局默认。

## Artifacts and controls

- docs/analysis/fleet-concurrency-scan.json：五维矩阵、宿主/provider 身份、资源时序与限制。
- docs/analysis/fleet-concurrency-scan.md：安全点、瓶颈层、对两个既有任务的证据回链。

## AC

- [ ] `node --test plugin/test/effective-capacity-probe.test.mjs` exit 0，覆盖 PSI unavailable、provider limit、OOM、partial sample 与维度混变拒绝。
- [ ] 真实扫描覆盖 ≥3 projects、每层 ≥3 个 level、每 level 稳态 ≥20min；一次只改变一个并发维度。
- [ ] 每 level 报 CPU utilization、RSS、memory/io/cpu PSI avg10/60/300、OOM、fork rate、provider 429/queue、accepted tasks/h。
- [ ] 安全点要求 PSI full avg60<2%、OOM=0、provider 429<1%、guardrail 不恶化；不满足的更高档不得推荐。
- [ ] 建议以配置/预算 artifact 输出，禁止在本任务内全局替换默认；tasks/h 提升仍须统一 +10%/95% CI。

## DoD

在真实共享宿主与真实 provider 上完成至少一条完整阶梯扫描，量出资源或 provider 的首个饱和点；结果实际回链两个既有并发任务，fixture 不算完成。

## Touches

- plugin/scripts/effective-capacity-probe.ts
- plugin/scripts/resource-gate.sh
- plugin/test/effective-capacity-probe.test.mjs
- docs/analysis/fleet-concurrency-scan.json (new)
- docs/analysis/fleet-concurrency-scan.md (new)
- tasks/gap-fleet-concurrency-resource-scan.md
