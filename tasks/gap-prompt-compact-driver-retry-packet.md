---
id: gap-prompt-compact-driver-retry-packet
title: P1 PROMPT-COMPACT：机械化 driver prompt 与 retry packet，缩短上下文但保留失败证据
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/worker-driver-retry-classification.test.mjs
depends_on:
  - gap-exec-profile-72h-critical-path
  - gap-selector-fastpath-deterministic-replay
goal_ac: AC-961
---
## Proposal

把 worker 首轮与 retry prompt 分成机械生成的最小 packet：任务契约、必要 repo facts、失败分类与可核证据；去掉重复散文，不删安全边界、Touches、完整验收和 fail-closed 说明。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

按机制检索 worker prompt、retry classification 与 anti-drift 提示，均为已完成的正确性任务；没有 open task 负责 prompt token/证据压缩。

粒度决定：首轮与 retry 共享同一 packet schema 和守卫，作为一个交付物更能防漂移；无 open Touches peer。

## Plan

1. 从 72h profile 采样首轮/重试 prompt，按信息类别统计 token 与重复率。
2. 实现 deterministic packet builder，retry 仅携带上轮失败的结构化 delta、命令、exit、日志引用和未满足 AC。
3. 对相同任务/失败序列做 A/B replay，比较 token、首次落地率、返工和误分类。

## Artifacts and controls

- docs/analysis/prompt-compact-replay.json：packet sha、token、证据保留矩阵和 outcome 对照。
- 负控逐项删除 Touches、验收、失败命令或日志引用，builder/test 必须拒绝。

## AC

- [ ] `node --test plugin/test/worker-driver-retry-classification.test.mjs` exit 0，新增 compact first/retry packet 与四项缺字段负控。
- [ ] 真实样本 n≥30（其中 retry≥10）时 prompt input tokens P50 与 P95 均下降 ≥25%；样本不足则 maintain。
- [ ] packet 对 task body hash、base/candidate SHA、failed command/exit/log ref、remaining AC 的覆盖率 100%。
- [ ] A/B replay 的 retry classification 与 next action 一致率 100%；任何安全边界缺失或 action 漂移则不启用。
- [ ] 启用时统一 tasks/h/95% CI 门槛通过，首次落地率、返工、回归、人工干预四 guardrail 均不恶化。

## DoD

至少一个真实 retry 由 compact packet 驱动到完整验收结果，并与旧 packet 对照；不是只量 token 或只改文案。

## Touches

- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver-retry-classification.test.mjs
- docs/analysis/prompt-compact-replay.json (new)
- tasks/gap-prompt-compact-driver-retry-packet.md
