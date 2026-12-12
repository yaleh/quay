---
id: gap-meta-incremental-finding-fingerprint
title: P2 META-INCREMENTAL：finding fingerprint 增量扫描与跨轮去重
status: ready
labels:
  - gap
  - optimization
  - throughput
parent: null
children: []
extra:
  schema: execution
  acceptance: node --test plugin/test/meta-driver-human-call-dedup.test.mjs
depends_on:
  - gap-prompt-compact-driver-retry-packet
  - gap-event-dispatch-wakeup-fallback
  - gap-shell-bench-bash-dash-direct-exec
  - gap-suite-parallel-shard-binding
  - gap-fleet-concurrency-resource-scan
  - gap-resource-gate-test-surface-env-hermeticity
  - gap-fan-in-s10-race-poll-host-independent-bound
goal_ac: AC-966
---
## Proposal

为 meta-driver finding 建立内容/机制/证据身份的稳定 fingerprint，只增量处理自 watermark 后的新或实质变化 finding；重复 finding 不再重跑语义/立案链，但证据变化必须生成新 revision，不能把新事实去重掉。

统一对照：窗口使用 UTC 且逐字记录起止；主指标只计通过完整验收并落到目标分支的任务，单位 accepted landed tasks/h。按 changed-lines（0–50 / 51–200 / >200）、Touches 数（1–3 / 4–8 / >8）和测试层级匹配复杂度。任何行为变更必须相对同复杂度基线使 tasks/h 点估计至少 +10%，bootstrap 95% CI 下界 >0；首次落地率下降不得超过 2 个百分点，worker rounds/task 的 P50/P95 不得增加 >5%，回归和人工干预每 landed task 均不得增加 >1 个百分点。未达到则结论必须为 maintain 且不得切换生产默认。

现有 meta-driver human-call dedup 约束人工裁定请求，不覆盖 finding 内容与证据 revision 的增量 fingerprint；无 open task 拥有相同机制。

粒度决定：fingerprint、watermark、revision 与去重消费必须同一任务端到端验证，否则容易只写 ledger 不减少工作。

## Plan

1. 从历史 meta rounds 归纳 finding canonical fields，明确排除时间戳/顺序等非语义噪声。
2. 实现 fingerprint + watermark + revision；新增、重复、证据变化、规则版本变化四类有独立结果。
3. 对 frozen meta corpus replay，比较 full scan 与 incremental 的 verdict/立案集合、LLM/tool/shell 成本和 tasks/h。

## Artifacts and controls

- docs/analysis/meta-incremental-replay.json：corpus hash、dedup ratio、false merge/split、成本与结果等价。
- fingerprint version 写入 carrier；版本变化必须显式 rebase，不得静默沿用。

## AC

- [ ] `node --test plugin/test/meta-driver-human-call-dedup.test.mjs` exit 0，覆盖 duplicate、evidence-change、rule-version、corrupt-watermark、collision。
- [ ] frozen corpus full vs incremental 的新增 task/goal/finding verdict 集合 100% 等价；重复旧项允许少执行但不可少结果。
- [ ] fingerprint collision fixture 必须保留两项并报告 collision；损坏/丢失 watermark 退回 full scan 且明示 rebase。
- [ ] 历史 replay n≥100 findings 时重复语义调用下降 ≥50%，tool/shell wall P95 下降 ≥30%；否则 maintain。
- [ ] 启用时统一 tasks/h/95% CI 与首次落地率、返工、回归、人工干预四 guardrail 全部通过。

## DoD

真实 meta corpus 连续跑 full、incremental、evidence-change 三轮；第三轮只重算变化项且输出与 full scan 等价，证明机制被实际消费而非仅生成 fingerprint。

## Touches

- plugin/scripts/meta-driver.ts
- plugin/test/meta-driver-human-call-dedup.test.mjs
- docs/analysis/meta-incremental-replay.json (new)
- tasks/gap-meta-incremental-finding-fingerprint.md
