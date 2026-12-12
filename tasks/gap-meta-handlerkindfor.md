---
id: gap-meta-handlerkindfor
title: meta-driver 的 handler 派生把【body 上带 PARKED 标记的 todo/ready 任务】读成在办的
  worker，使该 AC 的真实偏离被当作瞬态窗口压掉
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-972
---
## Finding
`collectGoalAcTasks` 只读 frontmatter 的 `status`，不读任务体行首的 `**PARKED**` 标记，于是 `handlerKindFor` 把一个已被 `ready-pool-check.isParked` 排除出派发池的载体报成 `worker/healthy`（本轮 AC-972 → `gap-ac972-throughput-routine-witness-anchor` 正是这一形态），probe 侧据此静默一条真实偏离。

本轮读数（divergences.AC-972.handler.taskId）= `{"kind":"worker","state":"healthy","taskId":"gap-ac972-throughput-routine-witness-anchor"}`，采于 2026-12-12T09:28:55Z，由 meta-driver 机械采集。
⚠️ 机制词 `handlerKindFor` 命中【已完成】任务：gap-meta-createautodrivetask.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --experimental-strip-types -e "const fs=require('fs'),os=require('os'),path=require('path');const nl=String.fromCharCode(10);const r=fs.mkdtempSync(path.join(os.tmpdir(),'parked-handler-'));const d=path.join(r,'tasks');fs.mkdirSync(d);fs.writeFileSync(path.join(d,'t-parked.md'),['---','id: t-parked','status: todo','goal_ac: AC-PARKED','---','**PARKED** (fixture) waiting on a human ruling',''].join(nl));fs.writeFileSync(path.join(d,'t-live.md'),['---','id: t-live','status: todo','goal_ac: AC-LIVE','---','ordinary body',''].join(nl));import('./plugin/scripts/meta-driver.ts').then(m=>{const rd=m.collectGoalAcTasks(r);if(!rd.evaluated){console.error('store unreadable: '+rd.cause);process.exit(1)}const drv=[{kind:'worker',running:true}];const h=m.attachDivergenceHandlers([{id:'AC-PARKED',kind:'active-but-failing',status:'active',verdict:'fail',reason:'x'},{id:'AC-LIVE',kind:'active-but-failing',status:'active',verdict:'fail',reason:'x'}],drv,rd.links);const park=h[0].handler||{},live=h[1].handler||{};if(park.kind==='worker'&&park.state==='healthy'){console.error('body-PARKED todo carrier still derived as a live healthy worker: '+JSON.stringify(park));process.exit(1)}if(!(live.kind==='worker'&&live.state==='healthy'&&live.taskId==='t-live')){console.error('over-correction: ordinary todo carrier no longer derived worker/healthy: '+JSON.stringify(live));process.exit(1)}console.log('ok parked='+JSON.stringify(park)+' live='+JSON.stringify(live))}).catch(e=>{console.error(e.message);process.exit(1)})"` ⇒ 两臂都成立：body 带行首 `**PARKED**` 的 todo 载体不再被派生为 `worker/healthy`（可派成 none/absent 或任一可区分的非健康态），而普通 todo 载体仍是 `worker/healthy` 且带具名 `taskId`（负控制，防「一律不认 goal_ac 链接」的过度修复）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-handlerkindfor.md`