---
id: gap-meta-parkedapplies
title: "An `achieved-but-failing` AC with a live carrier must not be reported as
  unowned: give the statically-`none` handler kinds the same live-link reading
  `active-but-failing` already uses"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1090
---
## Finding
`handlerKindFor` (plugin/scripts/meta-driver.ts) computes the live `todo`/`ready` link set but returns it only for `active-but-failing`; for the static-`none` kinds it falls through to `absent` unless a `needs-human` carrier or a draft-GOAL adjudication exists, so this round AC-1090/1091/1092 each read handler.state `absent` ('nobody owns this') while three live carriers with `goal_ac:` on exactly those ACs sat in the store — a reading that invites duplicate repair filings and hides real ownership.

本轮读数（divergences[1].handler.state）= `"absent"`，采于 2026-12-28T14:36:04Z，由 meta-driver 机械采集。
涉及机制关键词：`parkedApplies`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types --input-type=module -e "import {handlerKindFor} from './plugin/scripts/meta-driver.ts'; const links=[{ac:'AC-1090',taskId:'carrier-live',status:'ready',blockingDeps:[],parked:false}]; const live=handlerKindFor({id:'AC-1090',kind:'achieved-but-failing'},links); if(live.taskId!=='carrier-live'){console.error('an achieved-but-failing AC with a live ready carrier still reads as unowned: '+JSON.stringify(live));process.exit(1)} const unowned=handlerKindFor({id:'AC-9999',kind:'achieved-but-failing'},links); if(unowned.kind!=='none'||unowned.taskId!==null){console.error('an AC with no live link must still read as unowned: '+JSON.stringify(unowned));process.exit(1)} const parked=handlerKindFor({id:'AC-1090',kind:'achieved-but-failing'},[{ac:'AC-1090',taskId:'carrier-parked',status:'ready',blockingDeps:[],parked:true}]); if(parked.taskId!==null){console.error('a body-PARKED carrier is not a dispatcher and must not be named: '+JSON.stringify(parked))} console.log(JSON.stringify({live:live.taskId,unowned:unowned.kind,parked:parked.taskId}))"` ⇒ Passing means an achieved-but-failing AC whose AC->task link is live and unparked names that carrier (taskId set), while an AC with no live link — or only a body-PARKED link — still reads as unowned, so the change cannot silence a genuinely orphaned AC.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-autodrive-goal-ac.test.mjs`
- `tasks/gap-meta-parkedapplies.md`