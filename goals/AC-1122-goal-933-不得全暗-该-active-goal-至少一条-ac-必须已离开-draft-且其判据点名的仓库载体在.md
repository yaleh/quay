---
id: AC-1122
title: GOAL-933 不得全暗：该 active goal 至少一条 AC 必须已离开 draft，且其判据点名的仓库载体在求值根可解析
status: achieved
kind: criterion
goal: GOAL-933
criterion: node scripts/analysis/goal-exit-closure.mjs --goal GOAL-933 --exclude AC-1122
expect: At least one AC of the active GOAL-933 is out of draft and every repo
  file its criterion names exists at the judging root, so the goal has at least
  one exit condition that can actually be measured.
origin: "`criteria` AC-1117/1118/1119/1120/1121 (all goal=GOAL-933) are
  status=draft with verdict=not-evaluated, cause=capability, reason
  'experiments/progress-path-repair/check.mjs does not resolve under the
  criterion's cwd', while `goals` lists GOAL-933 as status=active — so the whole
  exit set is dark; the divergence layer structurally cannot report this (its
  kinds cover only achieved/active ACs), and AC-1113 under GOAL-932 is the
  existing precedent for exactly this shape."
activatedAt: 2026-12-31T15:30:06.701Z
statusLog:
  - at: 2026-12-31T15:30:06.701Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-31T17:55:21.691Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-31T15:30:06.701Z
timeoutMs: 240000
---
