---
id: gap-meta-touches-authorization
title: "Authorize AC-955's required artifact in its goal_ac task's ## Touches so
  the ready task can create it"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
tasks/gap-codebuddy-mcp-only-host-onboarding.md is status: ready with goal_ac: AC-955, yet its ## Touches omits plugin/scripts/codebuddy-stage1-selfcheck.sh — the file AC-955's criterion executes — so anti-drift refuses the edit and the next dispatch cannot make the criterion pass; 7 consecutive judge rounds produced only the recommendation, no store artifact.

本轮读数（divergences.AC-955.repeatCount）= `7`，采于 2026-12-10T07:18:34Z，由 meta-driver 机械采集。
涉及机制关键词：`touches-authorization`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e 'const fs=require("fs");const p="tasks/gap-codebuddy-mcp-only-host-onboarding.md";const t=fs.readFileSync(p,"utf8");const i=t.indexOf("## Touches");if(i<0){console.error("no ## Touches section in "+p);process.exit(1)}const s=t.slice(i).split(/\n## /)[0];if(!s.includes("plugin/scripts/codebuddy-stage1-selfcheck.sh")){console.error("AC-955 artifact is not authorized in "+p+" ## Touches");process.exit(1)}console.log("authorized")'` ⇒ Exit 0 only when plugin/scripts/codebuddy-stage1-selfcheck.sh appears inside that task's ## Touches section (the same list anti-drift reads); exit 1 naming the missing authorization otherwise.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `tasks/gap-codebuddy-mcp-only-host-onboarding.md`
- `tasks/gap-meta-touches-authorization.md`