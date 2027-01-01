---
id: gap-meta-renderhumancallbody-2
title: "The meta-driver's own needs-human escalations are invisible to the
  parking-expiry judge: renderHumanCallBody writes no registered 阻碍原因 record"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
renderHumanCallBody emits a PARKED marker, ## Unpark, ## Finding and ## AC/DoD but no '## Needs-Human' record, so readParkingRecord finds no record under either registered shape and every open gap-meta-call-* task lands in not-evaluated — 'has this human call expired?' is unmeasured for exactly the escalations this layer files.

本轮读数（parking.needsHuman.counts）= `{"parking-reason-stale":0,"still-blocked":1,"no-registered-judge":6,"not-evaluated":8}`，采于 2027-01-01T08:20:54Z，由 meta-driver 机械采集。
⚠️ 机制词 `renderHumanCallBody` 命中【已完成】任务：gap-ac1060-unpark-check-subject-and-polarity.md[done]、gap-ac1060-unpark-passed-must-survive-marker-removal.md[done]、gap-meta-carriergate.md[done]、gap-meta-renderhumancallbody.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import {renderHumanCallBody} from './plugin/scripts/meta-driver.ts';import {recheckOne} from './plugin/scripts/needs-human-parking-recheck.ts';const body=renderHumanCallBody({title:'t',question:'q',options:'o',origin:'o',evidenceKey:'parking.needsHuman.counts',conflict:[],touches:''},{},'2027-01-01T00:00:00.000Z','gap-meta-call-probe');const r=recheckOne('gap-meta-call-probe',body);const bad=[];if(r.state==='not-evaluated')bad.push('a freshly rendered human-call body is unreadable by the parking judge ('+r.note+')');let live=null;try{live=JSON.parse(fs.readFileSync('.quay/needs-human-parking-recheck.json','utf8'))}catch(e){console.error('NOT-EVALUATED: parking reading unreadable: '+e.message);process.exit(3)}const dark=(live.tasks||[]).filter(t=>t.state==='not-evaluated'&&/^gap-meta-call-/.test(t.id)).map(t=>t.id);if(dark.length)bad.push(dark.length+' open meta-call park(s) still unjudged: '+dark.join(','));if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}console.log(JSON.stringify({renderedState:r.state,darkMetaCallParks:0}))"` ⇒ Composing the real human-call renderer with the real parking judge yields a JUDGED state (no-registered-judge — the honest reading for a human decision, which has no mechanical judge to re-run), and no open gap-meta-call-* task remains in not-evaluated in the live carrier.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/needs-human-parking-recheck.ts`
- `tasks/gap-meta-call-ac-1097-s-premise-expired-after-the-reco.md`
- `tasks/gap-meta-call-deadend-ac-1072-goal-927.md`
- `tasks/gap-meta-call-goal-927-2026-12-27-ac-1070-tip.md`
- `tasks/gap-meta-call-goal-933-r5b-ac-1118.md`
- `tasks/gap-meta-renderhumancallbody-2.md`