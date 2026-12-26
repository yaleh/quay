---
id: AC-1054
title: CLI 与 MCP/Web 的 driver 激活入口统一要求完整分支模型并验证安全修复结果
status: achieved
kind: criterion
goal: GOAL-927
criterion: node scripts/analysis/goal927-branch-model-acceptance.mjs --arm activation
expect: "Exit 0 only when actual start/restart/halted-to-resumed CLI and MCP/Web
  control paths consume the same complete model admission policy:
  pending/missing-baseline/unreadable Git cannot silently permit execution.
  Existing safe same-commit repair is allowed only with independent post-repair
  verification; collisions or refused repairs preserve user refs/tree. A refused
  restart must not stop the already-live instance, and refused resume must
  retain halted state. Explicitly classify non-Git/inapplicable execution modes
  without falsely treating them as satisfied or universally blocking unrelated
  modes. Keep the existing primary-root, merge/conflict and tracked/index safety
  boundaries; do not add full-suite/general-health/untracked-file prerequisites.
  Evidence must exercise real reachable entry paths, not just keyword/static
  call-site presence."
origin: 用户 2026-12-24 授权方案 T3。源码 driver-runtime.ts:5783 放行
  pending/not-evaluated/behind，控制面 control-plane-http.ts 与 CLI 激活修复路径不一致。历史
  gap-driver-activation-establish-doc-branch-invariant 当前 done，仅覆盖较窄的已有提交
  develop 检出修复。
activatedAt: 2026-12-26T08:22:51.400Z
statusLog:
  - at: 2026-12-26T08:22:51.400Z
    from: draft
    to: active
    actor: worker:gap-goal927-activation-gate-criterion-root
    reason: "activate through the fixed activation gate: P6 capability+run and P6b
      fidelity judge both use the shared criterionCwdFor address, so the
      criterion AND its mechanism resolve on goal/GOAL-927"
  - at: 2026-12-26T08:42:01.703Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T08:22:51.400Z
timeoutMs: 240000
---
