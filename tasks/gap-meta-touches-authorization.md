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
- [x] `node -e 'const fs=require("fs");const p="tasks/gap-codebuddy-mcp-only-host-onboarding.md";const t=fs.readFileSync(p,"utf8");const i=t.indexOf("## Touches");if(i<0){console.error("no ## Touches section in "+p);process.exit(1)}const s=t.slice(i).split(/\n## /)[0];if(!s.includes("plugin/scripts/codebuddy-stage1-selfcheck.sh")){console.error("AC-955 artifact is not authorized in "+p+" ## Touches");process.exit(1)}console.log("authorized")'` ⇒ Exit 0 only when plugin/scripts/codebuddy-stage1-selfcheck.sh appears inside that task's ## Touches section (the same list anti-drift reads); exit 1 naming the missing authorization otherwise.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

**改动**：`tasks/gap-codebuddy-mcp-only-host-onboarding.md` 的 `## Touches` 由 18 条增至 19 条，新增 `plugin/scripts/codebuddy-stage1-selfcheck.sh`（其余 18 条逐字未动；该任务的 status 仍为 ready、goal_ac 仍为 AC-955）。改动经 Provider ABI（`task_write`）写入并提交（commit `32e0c6779`），已 ff 到 develop —— `git show develop:tasks/gap-codebuddy-mcp-only-host-onboarding.md | grep -c codebuddy-stage1-selfcheck.sh` = `1`。

**AC 判据取假（同一条命令，改动前后各实跑一次）**：
- 改动前（develop 工作树）：`AC-955 artifact is not authorized in tasks/gap-codebuddy-mcp-only-host-onboarding.md ## Touches`，**EXIT=1**。
- 改动后（主检出与任务 worktree 各跑一次）：`authorized`，**EXIT=0**。

**目标层旁证（AC-956 的判据，read-only，未改其载体）**：
- 改动前：`AC criterion artifact not authorized in any linked task Touches: AC-955 -> plugin/scripts/codebuddy-stage1-selfcheck.sh`，**EXIT=1**。
- 改动后：`{"acs":["AC-955","AC-956"]}`，**EXIT=0**。

**被授权的写入真的能过 anti-drift（机制端到端，非推断）**：在一次性 worktree（从 develop 切出、跑完即删）提交该文件后，
- `anti-drift-touches-check.ts --task gap-codebuddy-mcp-only-host-onboarding --worktree <一次性 worktree> --merge-target develop` ⇒ `ANTI-DRIFT OK: … 1 actual file(s), all within declared Touches (19 glob(s))`，**EXIT=0**；
- 同一文件、同一 diff，改由未声明它的任务判定（`--task gap-meta-touches-authorization`）⇒ `ANTI-DRIFT HARD FAIL … out-of-declared: task wrote plugin/scripts/codebuddy-stage1-selfcheck.sh (matches no declared Touches glob)`，**EXIT=1**。

**DoD 第二条的答案**：这一对读数说明机制没有坏——anti-drift 按设计拒绝「未声明写」，缺的是任务体里的声明。因此修的是那条声明，⛔ 未新建任何并行机制（AC-956 是 goal-driver 自己的判据，不是本任务新增）。一次性 worktree 与临时分支已删除（`git worktree remove --force` + `git branch -D tmp/anti-drift-control`）。

- L_D import-graph-check: files=667 edges=1951 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` 在任务 worktree 实跑，exit 0 PASS；本任务零代码改动，依赖边不变）
- L_G：该轴仍暗,理由:AC-955 自身的判据此刻仍 exit 1（`missing CodeBuddy stage1 selfcheck: plugin/scripts/codebuddy-stage1-selfcheck.sh`）——该产物归已解除阻塞的 gap-codebuddy-mcp-only-host-onboarding 创建，本任务只交付授权，不主张 goal 已关闭。

## Touches
- `tasks/gap-codebuddy-mcp-only-host-onboarding.md`
- `tasks/gap-meta-touches-authorization.md`