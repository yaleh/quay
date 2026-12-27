---
id: AC-1084
title: GOAL-929 的 direct 与保守 prompt 必须通过与 Claude Code 的同集质量 judge，未通过不得进入 rollout
status: achieved
kind: criterion
goal: GOAL-929
criterion: node scripts/analysis/goal929-quality-judge.mjs --check
expect: A fixed-section report compares Claude Code, direct base and direct
  conservative-prefix extraction on claim/entity/open-question correctness (not
  raw counts), records sample size, per-section differences, judge rubric, and a
  pass/fail decision; the checker reads the report and refuses a green when any
  arm has missing evidence, non-evaluated rows, or a failing correctness gate.
origin: "User's 2026-12-27 requirement: counts are not correctness and a larger
  sample plus judge is required before deciding whether direct can replace
  Claude Code. The prompt-opt evidence shows counts can be tuned, but the
  open-question arm is still ambiguous; no production switch is allowed before
  this gate."
activatedAt: 2026-12-27T13:11:25.242Z
statusLog:
  - at: 2026-12-27T13:11:25.242Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T16:06:57.201Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-27T13:11:25.242Z
timeoutMs: 180000
---
