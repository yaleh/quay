---
id: AC-1091
title: PEC Goal/Claim/Evidence/Residual 关联与开放项判定必须保留正反证据且不自动结案
status: achieved
kind: criterion
goal: GOAL-931
criterion: node scripts/analysis/pec-006-007-residual-decision.mjs --check
expect: Goal, Claim, Evidence and Residual are linked as typed records; status
  assessment separates done from accepted and records positive and negative
  evidence plus unknown/not-evaluated; open items are derived from residuals
  rather than copied from model todo lists; no path auto-closes a residual
  without an explicit evidence-bearing decision.
origin: 用户 2026-12-28 Foundation Track 授权：Goal/Claim/Evidence/Residual
  关联、状态评估、开放项与正反证据（PEC-006/007）；done ≠ acceptance，11 条模型 open item 不是 Quay todo。
activatedAt: 2026-12-28T10:31:40.418Z
statusLog:
  - at: 2026-12-28T10:31:40.418Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T10:45:13.296Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T10:31:40.418Z
timeoutMs: 180000
---
