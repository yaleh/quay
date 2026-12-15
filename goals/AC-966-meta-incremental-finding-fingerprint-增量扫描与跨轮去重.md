---
id: AC-966
title: META-INCREMENTAL：finding fingerprint 增量扫描与跨轮去重
status: achieved
kind: criterion
goal: GOAL-918
criterion: node --test plugin/test/meta-driver-human-call-dedup.test.mjs && node
  --experimental-strip-types packages/quay/bin/quay.ts task check
  gap-meta-incremental-finding-fingerprint --json --root
  /data/home/yale/work/quay >/dev/null
expect: The linked task's runnable acceptance exits 0 and the task ABI reports a
  complete, mechanically checkable contract. The task must retain full
  acceptance and the matched-complexity tasks/h plus
  first-landing/rework/regression/human-intervention guardrails stated in its
  body; a missing artifact, not-evaluated input presented as zero, or a
  downgraded suite is a failure.
origin: 用户 2026-12-11 明确授权创建并激活 Quay Execution Throughput Optimization goal：近
  72h 基线优先，独立实验并行，变更依赖实证；主指标为通过完整验收后落地的 tasks/h，匹配复杂度，且首次落地率、返工、回归和人工干预不恶化。
activatedAt: 2026-12-10T23:43:42.503Z
statusLog:
  - at: 2026-12-10T23:49:13.065Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-11T08:09:42.331Z
    from: achieved
    to: active
    actor: gap-goal918-carrier-retreat-prod-shaped-gate
    reason: "AC-967: achieved without a done goal_ac carrier
      (gap-meta-incremental-finding-fingerprint:todo)"
  - at: 2026-12-12T07:25:32.478Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
timeoutMs: 90000
---
