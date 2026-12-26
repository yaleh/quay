---
id: AC-1052
title: 完整 Git 分支模型由统一只读判据判定，缺基线或无提交不能伪装满足
status: achieved
kind: criterion
goal: GOAL-927
criterion: node scripts/analysis/goal927-branch-model-acceptance.mjs --arm invariant
expect: Exit 0 only when the real implementation's complete model requires
  refs/heads/develop to resolve to a commit, a committed named primary checkout
  distinct from develop, and the existing compatible relationship rules.
  Exercise unborn master/main/develop, missing landing ref, on-baseline
  checkout, detached HEAD, unreadable Git state, legitimate
  default/custom/retained working names, relatedness and behind-state
  boundaries. Cross-check verdicts with independently queried Git
  refs/HEAD/index/worktree bytes and prove the meter is read-only. Known unmet
  states must differ from not-evaluated; no missing field/scenario or unexecuted
  command may pass. The T0 meter must demonstrate a genuine red against the old
  implementation and nonvacuous positive/negative controls before this AC is
  activated.
origin: 用户 2026-12-24 在本会话明确授权按已讨论的 1 Goal / 5 AC / T0–T5 方案创建并激活 Goal。依据：本轮源码
  branch-model.ts:1122 在提交/基线检查前以 checkedOut!=develop 判 satisfied；2026-12-17
  pitlane unborn→外部首提交→主检出 develop 的历史事故，以及本次第三方 0.39.0 init 记录。AC 先 draft，判据由
  T0 交付，不创建假绿 stub。
activatedAt: 2026-12-26T08:04:06.871Z
statusLog:
  - at: 2026-12-26T08:04:06.871Z
    from: draft
    to: active
    actor: worker:gap-goal927-activation-gate-criterion-root
    reason: "activate through the fixed P6 gate: the criterion's tree is now the
      shared criterionCwdFor derivation (goal-store.ts gateRoot), so its
      artifact resolves on goal/GOAL-927"
  - at: 2026-12-26T08:16:59.040Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T08:04:06.871Z
timeoutMs: 90000
---
