---
id: gap-meta-goal-undecidability-sweep
title: "Give AC-1124's declared replacement an executor: a cross-checked
  undecidability sweep"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1110
---
## Finding
AC-1124 declares it supersedes the achieved AC-1110, but no task anywhere declares goal_ac AC-1124 and the named artifact scripts/analysis/goal-undecidability-sweep.mjs does not exist, so the declared replacement has no executor and AC-1110 reads achieved-but-superseder-unmet while its guard AC-1111 stays blind.

本轮读数（divergences.AC-1110.handler.state）= `"absent"`，采于 2027-01-01T18:01:21Z，由 meta-driver 机械采集。
涉及机制关键词：`goal-undecidability-sweep`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `test -f scripts/analysis/goal-undecidability-sweep.mjs && node --no-warnings scripts/analysis/goal-undecidability-sweep.mjs --json | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const o=JSON.parse(s);if(!Array.isArray(o.undecidable))process.exit(1);if(!Number.isInteger(o.checkedCount)||o.checkedCount<o.undecidable.length)process.exit(1);for(const u of o.undecidable){if(!Number.isInteger(u.criterionExit)||u.criterionExit===0)process.exit(1)}console.log(JSON.stringify({checkedCount:o.checkedCount,undecidable:o.undecidable.length}))})'` ⇒ The sweep exists as a tracked script, runs at the goal-branch worktree, emits JSON reporting how many achieved ACs it actually examined, and every AC it lists as undecidable carries the non-zero criterion exit that the cross-check execution produced — a verdict without an observed exit is not a verdict.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `scripts/analysis/goal-undecidability-sweep.mjs`
- `tasks/gap-meta-goal-undecidability-sweep.md`