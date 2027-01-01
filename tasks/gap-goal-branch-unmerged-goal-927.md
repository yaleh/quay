---
id: gap-goal-branch-unmerged-goal-927
title: "goal-branch-unmerged GOAL-927: merge into develop went red — fix the
  goal branch so it auto-retries"
status: ready
labels:
  - gap
  - goal-branch-unmerged
parent: null
children: []
extra:
  kind: goal-branch-unmerged
  goal: GOAL-927
goal_ac: AC-1052
---
## Finding
The branch-mode goal GOAL-927 has a pending merge request into `develop`, and the worker-driver's latest execution went red at step `suite`: full-suite-runner: another runner is already in flight (state=running, pid=13854) — refusing to start (single-flight; round 131/132 storm). Re-run after it finishes.. The executed goal branch tip is `04f3a2a54e38bcbb836680743d85ed97fdaa7494`. This exact failure signature has been attempted 1/3 time(s) at the current tip (`suite :: full-suite-runner: another runner is already in flight (state=running, pid=13854) — refusing to start (single-flight; round 131/132 storm). Re-run after it finishes.`). The retry budget is NOT exhausted yet: if the tree is unchanged the worker-driver may re-run this merge (up to the cap), which is why this gap is filed early.

## Requested action
Fix `goal/GOAL-927` so the merge succeeds (resolve the conflict or make the verification pass) and advance the branch to a new tip — a moved tip resets the retry budget and the worker-driver auto-retries the pending merge (ruling ⑳). Alternatively, re-issue the merge request (`quay goal merge GOAL-927 --reason "retry after <what changed>"`): a NEW request explicitly authorizes one more attempt at the same tree, which is the unfreeze path once the cap is reached. Both paths are valid; the goal is never permanently wedged.

## AC（draft）
- [ ] `goal/GOAL-927` advances to a new tip (or a new merge request is recorded) and the next worker-driver round auto-runs the merge; the `goal-merge-result` event for GOAL-927 shows `outcome=landed`.

## DoD（draft）
- [ ] The deadlock class is removed: the merge lands without a human hand-running the fan-in, and no further gap task for this goal is filed.

## Touches

- tasks/gap-goal-branch-unmerged-goal-927.md
