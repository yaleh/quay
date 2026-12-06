---
id: gap-driver-activation-fast-safety
title: Share a fast safety gate across driver activation paths
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal
Replace the broad restart-readiness audit as a generic resume prerequisite with one fast, shared activation-safety check used by driver start, resume, restart, and the MCP control-plane unhalt path. Keep the historical readiness script as an optional extended exp5 handoff audit, not a lifecycle prerequisite. The check must distinguish non-Git workspaces from Git read failures, reject linked disposable worktree roots, in-progress merges, unmerged index entries, and tracked/index dirt, while allowing untracked evidence/runtime scratch. Resume must remain idempotent when already unhalted; rejected resume preserves halt, and rejected restart leaves the running loop alive.

## AC
- [x] `node --experimental-strip-types --test plugin/test/driver-cli.test.mjs plugin/test/driver-runtime-control-plane.test.mjs plugin/test/restart-readiness-check.test.mjs` exits 0 and covers shared-gate behavior, all unhalt paths, tracked dirt, untracked evidence, linked worktrees, merge/conflict refusal, and restart/resume non-destructive refusal.
- [x] `npx tsc --noEmit -p packages/quay` exits 0 and `node --experimental-strip-types plugin/scripts/import-graph-check.ts` exits 0 with `kernelChecked=true` and zero violations.
- [x] `bash -n experiments/quay-perpetual-stream/scripts/restart-readiness-check.sh` and `git diff --check` both exit 0; driver help and skill/docs describe the shared fast gate and optional extended audit consistently.

## DoD
The shared gate is exercised through the actual driver runtime and MCP control-plane surfaces, not only a copied helper fixture. The task branch is committed, the required scoped checks and fan-in acceptance gates pass on the final merged code, and the task is only completed after the evidence is available from the landed develop tree.

## Architecture reading
- L_G quay import-graph-check (task HEAD 605651dce): valueSccs=0, typeSccs=0, reverseEdges=0, kernelChecked=true, kernelViolations=0, gateLayerChecked=true, gateLayerViolations=0.

## Touches
- CLAUDE.md
- experiments/quay-perpetual-stream/scripts/restart-readiness-check.sh
- packages/quay/src/cli/driver.ts
- packages/quay/src/cli/help.ts
- packages/quay/src/kernel/control-plane-http.ts
- packages/quay/src/kernel/control-state.ts
- packages/quay/src/kernel/fs-path.ts (new)
- packages/quay/src/core/fs-path.ts
- plugin/scripts/driver-runtime.ts
- plugin/scripts/fs-path.ts
- plugin/skills/drivers/SKILL.md
- plugin/test/driver-cli.test.mjs
- plugin/test/driver-runtime-control-plane.test.mjs
- plugin/test/fs-path.test.mjs
- plugin/test/restart-readiness-check.test.mjs
- plugin/test/helpers/real-install-shared-build.mjs
- plugin/test/real-install-shared-build.test.mjs
- tasks/gap-driver-activation-fast-safety.md