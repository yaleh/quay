---
id: gap-meta-goal-ac-human-held-task-status
title: achieved-but-failing 的 AC 停在 needs-human 载体上时必须读作 parked（具名），不得读作 absent
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1044
---
## Finding
handlerKindFor 只对 active-but-failing / pass-but-unflipped 应用 needs-human 载体裁定（plugin/scripts/meta-driver.ts:946-962），其余 kind 直接返回静态 none ⇒ AC-1044 明明有 needs-human 载体 gap-ac1044-goal927-draft-acs-activation-conflict（goal_ac: AC-1044），divergences[1].handler 仍给 state=absent 且无 carrier：『有人正在裁定』被读成『没人管』，而 absent 的处置是升级，于是 probe 每轮重新升级一个已经有人持有的裁定。

本轮读数（divergences[1].handler.state）= `"absent"`，采于 2026-12-24T13:21:26Z，由 meta-driver 机械采集。
涉及机制关键词：`GOAL_AC_HUMAN_HELD_TASK_STATUS`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import {attachDivergenceHandlers as A} from './plugin/scripts/meta-driver.ts'; const D=[{kind:'goal',running:true},{kind:'worker',running:true}]; const L=(ac,tid,st)=>[{ac,taskId:tid,status:st,blockingDeps:[],parked:false}]; const bad=[]; const h1=A([{id:'AC-1044',kind:'achieved-but-failing'}],D,L('AC-1044','gap-x','needs-human'))[0].handler; if(h1.state!=='parked')bad.push('achieved-but-failing + needs-human carrier -> handler.state='+h1.state+' (absent reads as nobody owns it)'); else if(!h1.carrier||h1.carrier.taskId!=='gap-x')bad.push('handler.carrier does not name the needs-human task'); const h2=A([{id:'AC-1',kind:'achieved-but-failing'}],D,[])[0].handler; if(h2.state!=='absent')bad.push('no-carrier case -> '+h2.state+' (must stay absent)'); const h3=A([{id:'AC-2',kind:'active-but-failing'}],D,L('AC-2','gap-y','needs-human'))[0].handler; if(h3.state!=='parked'||!h3.carrier)bad.push('regression active-but-failing parked -> '+JSON.stringify(h3)); const h4=A([{id:'AC-3',kind:'active-but-failing'}],D,L('AC-3','gap-z','ready'))[0].handler; if(h4.state!=='healthy'||h4.taskId!=='gap-z')bad.push('regression live carrier -> '+JSON.stringify(h4)); const h5=A([{id:'AC-4',kind:'pass-but-unflipped'}],D,L('AC-4','gap-w','needs-human'))[0].handler; if(h5.state!=='parked')bad.push('regression pass-but-unflipped parked -> '+JSON.stringify(h5)); if(bad.length){console.error(bad.join(' | '));process.exit(1)} console.log('ok');"` ⇒ 同一 AC 带 needs-human 载体时 handler.state=parked 且 handler.carrier.taskId 命名该任务；无载体时仍为 absent（不会把『没有』说成『有人』）；active-but-failing 的 parked/worker 与 pass-but-unflipped 的 parked 裁定不回归。当前代码在第一条即 exit 1，其余四条已通过（本轮的负控制/baseline 已实测）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-goal-ac-human-held-task-status.md`