---
id: AC-1055
title: 常驻 driver 在分支模型失效后拒绝新的晋升与派发，修复后可恢复
status: achieved
kind: criterion
goal: GOAL-927
criterion: node scripts/analysis/goal927-branch-model-acceptance.mjs --arm admission
expect: "Exit 0 only when an actual isolated running instance is made invalid
  (checkout moved onto develop, landing ref missing, or Git reading fails) and
  the next new-work admission refuses promotion writes and worker spawns with
  attributable readings. Exercise normal selection and explicit-task entry;
  model restoration enables new admission. The recheck is read-only: no
  automatic checkout, commit, stash, cleanup or user-ref rewrite. Already
  admitted/running/fan-in work is not killed or rolled back by this guard.
  Independently observe actual spawn/write effects, not merely the driver's
  self-maintained count or warning. The scope is rejection at the admission
  check, not an unproven claim to serialize all concurrent human Git mutations."
origin: 用户 2026-12-24 授权方案 T4。历史 2026-12-17 unborn→外部首提交后无人重判，启动修复任务明确排除 driver
  先启动再发生外部首提交。当前任务需轻量准入复核，不扩成全量健康门或自动工作树修复。
activatedAt: 2026-12-26T08:33:20.363Z
statusLog:
  - at: 2026-12-26T08:33:20.363Z
    from: draft
    to: active
    actor: worker:gap-goal927-activation-gate-criterion-root
    reason: "activate through the fixed activation gate: P6 capability+run and P6b
      fidelity (root AND judge cwd) all resolve to the criterion worktree via
      criterionCwdFor"
  - at: 2026-12-26T09:06:15.427Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T08:33:20.363Z
timeoutMs: 90000
---
