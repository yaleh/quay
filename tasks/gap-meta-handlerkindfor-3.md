---
id: gap-meta-handlerkindfor-3
title: pass-but-unflipped must not route a todo carrier with unmet blockingDeps
  as an unblocked window
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1066
---
## Finding
handlerKindFor's pass-but-unflipped branch treats any unparked todo/ready goal_ac link as a live window and never consults that link's blockingDeps, so AC-1066 (criterion passing 26 consecutive rounds; only carrier `gap-goal927-activation-gate-criterion-root` is todo with blockingDeps `["gap-goal927-init-half-coverage-uncovered"]`, itself needs-human) routes identically to an unblocked carrier — handler goal/healthy — and the probe spec suppresses it as a transient window forever.

本轮读数（divergences.AC-1066.handler）= `{"kind":"goal","state":"healthy"}`，采于 2026-12-26T22:46:56Z，由 meta-driver 机械采集。
⚠️ 机制词 `handlerKindFor` 命中【已完成】任务：gap-ac1071-unparseable-criterion-scored-violated-not-not-evaluated.md[done]、gap-meta-accarrierreading.md[done]、gap-meta-createautodrivetask.md[done]、gap-meta-finalizeorphandispatch.md[done]、gap-meta-goal-ac-human-held-task-status.md[done]、gap-meta-handlerkindfor.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types --input-type=module -e "import { handlerKindFor } from './plugin/scripts/meta-driver.ts';const ac='AC-9001';const d={id:ac,kind:'pass-but-unflipped',status:'active',verdict:'pass',reason:'pass'};const link=(deps)=>({ac,taskId:'carrier-task',status:'todo',blockingDeps:deps,parked:false});const free=JSON.stringify(handlerKindFor(d,[link([])],[]));const blocked=JSON.stringify(handlerKindFor(d,[link(['needs-human-dep'])],[]));if(blocked.indexOf('needs-human-dep')<0){console.error('UNMET: a todo carrier whose declared blockingDeps are unmet routes exactly like an unblocked one ('+blocked+'), so the probe cannot tell a will-land window from a carrier that cannot be dispatched');process.exit(1)}if(free.indexOf('needs-human-dep')>=0){console.error('UNMET: negative control leaked the prerequisite id');process.exit(1)}console.log(JSON.stringify({free,blocked}))"` ⇒ The routing for a pass-but-unflipped AC whose only carrier is todo/ready with a non-empty blockingDeps names the unmet prerequisite, so it is distinguishable from an unblocked carrier (which keeps routing as the goal-driver window); a paired free-carrier control must not name it.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-divergence-pending-adjudication-handler.test.mjs`
- `tasks/gap-meta-handlerkindfor-3.md`