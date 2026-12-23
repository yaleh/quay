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

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e 'import { attachDivergenceHandlers } from "./plugin/scripts/meta-driver.ts"; const div = [{ id: "AC-9999", kind: "pass-but-unflipped", status: "active", verdict: "pass", reason: "acceptance passed (exit 0)" }]; const drivers = [{ kind: "goal", running: true }]; const h = (links) => attachDivergenceHandlers(div, drivers, links)[0].handler; const parked = h([{ ac: "AC-9999", taskId: "carrier-task", status: "needs-human", parked: false }]); const live = h([{ ac: "AC-9999", taskId: "worker-task", status: "ready", parked: false }]); const bad = []; if (parked.state !== "parked") bad.push("pass-but-unflipped whose only goal_ac carrier is needs-human read handler.state=" + JSON.stringify(parked.state) + " (the goal-driver flips only backed/unlinked carriers, so healthy suppresses it forever)"); if (!parked.carrier || parked.carrier.taskId !== "carrier-task") bad.push("handler.carrier=" + JSON.stringify(parked.carrier) + " does not name the needs-human carrier"); if (live.state !== "healthy") bad.push("pass-but-unflipped with a live ready carrier read handler.state=" + JSON.stringify(live.state) + " (that one is a genuine transient window)"); if (bad.length) { console.error(bad.join(" | ")); process.exit(1); } console.log(JSON.stringify({ parked: parked, live: live }));'` ⇒ A pass-but-unflipped AC whose only carrier is `needs-human` derives handler.state=parked with handler.carrier naming that task, while one with a live `ready` carrier still derives goal/healthy — no AC is reported healthy for a flip the goal driver structurally cannot perform.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-accarrierreading.md`