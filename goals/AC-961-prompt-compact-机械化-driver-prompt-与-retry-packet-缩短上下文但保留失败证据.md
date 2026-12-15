---
id: AC-961
title: PROMPT-COMPACT：机械化 driver prompt 与 retry packet，缩短上下文但保留失败证据
status: achieved
kind: criterion
goal: GOAL-918
criterion: node --test plugin/test/worker-driver-retry-classification.test.mjs
  && node --experimental-strip-types packages/quay/bin/quay.ts task check
  gap-prompt-compact-driver-retry-packet --json --root /data/home/yale/work/quay
  >/dev/null
expect: The linked task's runnable acceptance exits 0 and the task ABI reports a
  complete, mechanically checkable contract. The task must retain full
  acceptance and the matched-complexity tasks/h plus
  first-landing/rework/regression/human-intervention guardrails stated in its
  body; a missing artifact, not-evaluated input presented as zero, or a
  downgraded suite is a failure.
origin: 用户 2026-12-11 明确授权创建并激活 Quay Execution Throughput Optimization goal：近
  72h 基线优先，独立实验并行，变更依赖实证；主指标为通过完整验收后落地的 tasks/h，匹配复杂度，且首次落地率、返工、回归和人工干预不恶化。
activatedAt: 2026-12-10T23:43:36.477Z
statusLog:
  - at: 2026-12-10T23:48:14.162Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
timeoutMs: 90000
---
