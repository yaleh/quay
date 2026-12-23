---
id: gap-meta-accarrierreading
title: pass-but-unflipped 的 handler 必须读 AC 载体读数：唯一载体停在 needs-human 时不得报
  goal/healthy 而把永久不会翻的 AC 静默抑制
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
meta-driver.ts `handlerKindFor` 只对 `active-but-failing` 用 goal_ac 链接动态判处理者，`pass-but-unflipped` 走静态 `goal` + 驱动活性 ⇒ goal-driver 在跑就报 healthy；但 goal-driver.ts:5181-5186 只在载体闸为 `backed`/`unlinked` 时翻 active→achieved，而 AC-1049 的唯一载体是 needs-human（`gap-ac1049-report-carrier-producer-stale-deadline`）⇒ `not-done` ⇒ 永不翻，healthy 却把这条偏离每轮抑制掉（判据已连过 19 轮、记录仍 active）。修法是让该 kind 也消费 AcCarrierReading：无在办载体且有 needs-human 载体 ⇒ parked + 具名 carrier（active-but-failing 已有的裁定），有在办 todo/ready 载体 ⇒ 维持 healthy。

本轮读数（goalAcTasks.evaluated）= `true`，采于 2026-12-23T20:32:32Z，由 meta-driver 机械采集。
涉及机制关键词：`acCarrierReading`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e 'import { attachDivergenceHandlers } from "./plugin/scripts/meta-driver.ts"; const div = [{ id: "AC-9999", kind: "pass-but-unflipped", status: "active", verdict: "pass", reason: "acceptance passed (exit 0)" }]; const drivers = [{ kind: "goal", running: true }]; const h = (links) => attachDivergenceHandlers(div, drivers, links)[0].handler; const parked = h([{ ac: "AC-9999", taskId: "carrier-task", status: "needs-human", parked: false }]); const live = h([{ ac: "AC-9999", taskId: "worker-task", status: "ready", parked: false }]); const bad = []; if (parked.state !== "parked") bad.push("pass-but-unflipped whose only goal_ac carrier is needs-human read handler.state=" + JSON.stringify(parked.state) + " (the goal-driver flips only backed/unlinked carriers, so healthy suppresses it forever)"); if (!parked.carrier || parked.carrier.taskId !== "carrier-task") bad.push("handler.carrier=" + JSON.stringify(parked.carrier) + " does not name the needs-human carrier"); if (live.state !== "healthy") bad.push("pass-but-unflipped with a live ready carrier read handler.state=" + JSON.stringify(live.state) + " (that one is a genuine transient window)"); if (bad.length) { console.error(bad.join(" | ")); process.exit(1); } console.log(JSON.stringify({ parked: parked, live: live }));'` ⇒ A pass-but-unflipped AC whose only carrier is `needs-human` derives handler.state=parked with handler.carrier naming that task, while one with a live `ready` carrier still derives goal/healthy — no AC is reported healthy for a flip the goal driver structurally cannot perform.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-accarrierreading.md`

## Evidence

实现（commit `3486e936b`，worktree `/home/yale/work/quay-worktrees/gap-meta-accarrierreading`）：`handlerKindFor` 的链接动态判定从「只 `active-but-failing`」扩到 `pass-but-unflipped`，**复用**同一份 `goalAcTasks` 读数（⛔ 无新机制、无新文件）：有在办（todo/ready 且非 body-`**PARKED**`）载体、或已有 `done` 载体 ⇒ 维持静态 `goal`/healthy（`acCarrierGate` 下一轮给 `backed`，是真实时延窗口）；无在办/已 done 载体、只有 `needs-human` 载体 ⇒ 返回 `{kind:"none", carrier:{taskId,status}}` ⇒ `attachDivergenceHandlers` 落 `state:"parked"`。`goalAcTasks` 读不出（`null`）时该 kind 保持静态 `goal`：「没读成」不冒充「停在人手上」（硬规则 3b），读不出本身由 `readings.goalAcTasks.evaluated:false` 承载。

判据实跑（AC 原命令，cwd = worktree）：输出 `{"parked":{"kind":"none","state":"parked","carrier":{"taskId":"carrier-task","status":"needs-human"}},"live":{"kind":"goal","state":"healthy"}}`，exit 0。
判据取假（DoD 第 1 条）：把 `if (d.kind === "pass-but-unflipped")` 改成不命中该 kind（退回静态 `goal`）后同一命令 exit 1，报 `pass-but-unflipped whose only goal_ac carrier is needs-human read handler.state="healthy" ...`，随后复原并复跑 exit 0。
测试：`node --experimental-strip-types --no-warnings --test plugin/test/meta-driver.test.mjs` ⇒ 234 pass / 0 fail，新增用例 `handler(pass-but-unflipped): 唯一 needs-human 载体 ⇒ parked + carrier；在办/已 done 载体 ⇒ goal/healthy`（含 done 载体不误判 parked、位置判定、driver 停摆仍 parked、null 读数保持 goal、摘要 healthy↔parked 变化、active-but-failing 既有裁定不回退）。

闸的形状归一见闻（本任务执行时实测）：`task_check` 对本任务返回 `acTotal:0`——native store 的 execute->done 判官用 `sectionAfterHeading(body, ["AC","Acceptance Criteria"])`（`packages/quay-native/src/store.ts:2608`），而 `（draft）` 变体只注册在 finding-shape 的四件套闸（`packages/quay/src/kernel/shape-sections.ts` 的 `FINDING_AC_DRAFT_VARIANTS`）。故本轮把本任务体标题归一为 `## Acceptance Criteria` / `## Definition of Done`（内容与条目逐字未改），使 execute->done 与 ready 闸读同一节；未改任何产品代码（不在本任务 Touches 内）。

- L_D import-graph-check（本 worktree 实跑）: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 (files=794 edges=2557 valueEdges=2323 typeEdges=234, verdict.ok=true；`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --json --root .` exit 0)
- L_G import-graph-check（同一读数；本 worktree 内无 archguard CLI：`npx --no-install archguard --version` ⇒ `could not determine executable to run`，故不冒充 archguard 读数）: valueSccs=0 typeSccs=0 reverseEdges=0 —— 本 diff 只在既有 `handlerKindFor` 内增量分支与本 kind 的测试，未新增 import 边、未新增模块
