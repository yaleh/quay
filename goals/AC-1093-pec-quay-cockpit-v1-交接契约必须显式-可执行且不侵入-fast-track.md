---
id: AC-1093
title: PEC Quay→Cockpit V1 交接契约必须显式、可执行且不侵入 Fast Track
status: achieved
kind: criterion
goal: GOAL-931
criterion: node scripts/analysis/pec-010-handoff.mjs --check
expect: Quay exposes a versioned projection/handoff contract, a consumer-facing
  receipt and an executable Quay-side adapter check; the contract names
  ClaudeCodeUI's own task ownership and activation trigger for its product-side
  consumption and does not add a fabricated cross-project depends_on; Fast Track
  Cockpit V1 can proceed without waiting for Foundation and is not rewritten by
  this contract.
origin: 用户 2026-12-28：PEC-010..012 的 ClaudeCodeUI 实现不得写进 Quay 产品代码，不得伪造跨项目
  depends_on；Quay 只做契约/接口/回执/交接，并标明 ClaudeCodeUI 后续实际任务归属与触发。Fast 不等
  Foundation，Foundation 不重写 Fast UI。
activatedAt: 2026-12-28T15:13:11.991Z
statusLog:
  - at: 2026-12-28T15:13:11.991Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T15:25:53.245Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T15:13:11.991Z
timeoutMs: 180000
---
