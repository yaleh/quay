---
id: AC-1053
title: init 完整成功必然建立 develop 与独立主检出，未授权首个提交时如实未完成
status: achieved
kind: criterion
goal: GOAL-927
criterion: node scripts/analysis/goal927-branch-model-acceptance.mjs --arm init
expect: Exit 0 only when real fresh/rebuild/valid-config-rerun/branch-model-only
  init operations enforce the complete postcondition without needing an opt-in
  strict flag. Authorized closed-set first commits converge in one invocation;
  declined/noninteractive-unauthorized first commits preserve scaffolding but
  return non-complete/nonzero with explicit reason and remedy, never
  unconditional Workspace ready. CLI text, JSON and exit status describe the
  final state after all commits/bootstrap. Cover custom/retained working names,
  strict-ancestor FF, collisions/adoption preservation and dry-run. Unrelated
  tracked/untracked/staged user material must not be committed, cleared or swept
  by initialization; existing authorized init changes are explicitly scoped. The
  init skill must relay incomplete status rather than claim drivers-ready.
origin: 用户 2026-12-24 授权创建 Goal/tasks；完整方案 T2。现有普通 init 允许 unborn/PENDING exit
  0，require-branch-model 只读窄 doc 判据；init.ts:2231 valid-config auto-commit 后提前
  return，fresh 重判在 :2495。历史 done 的 init/visibility 修复是来源，不重开旧任务。
activatedAt: 2026-12-26T07:16:45.733Z
statusLog:
  - at: 2026-12-26T07:16:45.733Z
    from: draft
    to: active
    actor: claude-code:worker
    reason: "GOAL-927 activation carrier: the five-arm meter (--arm
      invariant|init|activation|admission|shipped) + --bind now resolve in the
      criterion root, so this criterion is evaluable and its capability is no
      longer 'uncertifiable-executed-artifact'"
  - at: 2026-12-26T14:25:38.508Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T07:16:45.732Z
timeoutMs: 90000
---
