---
id: gap-meta-isbareassignmentcommand
title: An unpark verdict must survive the PARKED marker being removed before it
  may read `unpark-passed`
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`checkParkedOne` reports `unpark-passed` on any exit-0 declared check, so a task whose declaration merely CONFIRMS it is still parked (`grep -q '^**PARKED**' … && echo still-parked`) is published as an actionable un-park; measured this round in `.quay/needs-human-parking-recheck.json` (`reportedPassed:1`, the entry's own output is `still-parked`).

本轮读数（parking.parked.entries）= `[{"id":"gap-meta-rundraftcommitmentreadingpass","status":"needs-human","state":"unpark-passed","command":"grep -q '^\\*\\*PARKED\\*\\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked","expectedOutput":null,"exitCode":0,"output":"still-parked\n\n","note":"unpark check PASSES today (exit 0) but the task is still PARKED"}]`，采于 2026-12-24T21:28:04Z，由 meta-driver 机械采集。
涉及机制关键词：`isBareAssignmentCommand`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import {checkParkedOne,readUnparkDeclaration} from './plugin/scripts/needs-human-parking-recheck.ts';const F='tasks/gap-meta-rundraftcommitmentreadingpass.md';let body=null;try{body=fs.readFileSync(F,'utf8')}catch(e){}if(body===null){console.error('NOT-EVALUATED: the subject task body is unreadable: '+F);process.exit(3)}const d=readUnparkDeclaration(body);if(!d.found||typeof d.command!=='string'||d.command.trim()===''){console.error('NOT-EVALUATED: that body declares no runnable unpark command, so this criterion has no subject — an empty subject must not read as a pass');process.exit(3)}const e=checkParkedOne('gap-meta-rundraftcommitmentreadingpass','needs-human',body,{capability:()=>({capability:'read-only',code:'injected',reasons:[]}),run:()=>({code:0,timedOut:false,output:'still-parked',error:null})});if(e.state==='unpark-passed'){console.error('UNMET: the declared check still exits 0 when the marker has been stripped (run seam pinned to exit 0 + still-parked), so the verdict cannot tell blocked from unblocked, yet checkParkedOne reports unpark-passed: '+JSON.stringify(e.note));process.exit(1)}console.log(JSON.stringify({state:e.state}))"` ⇒ A declaration that still exits 0 on a marker-stripped copy is recorded as `not-evaluated` (a check that cannot take false is not a measurement), so `entries` only ever holds un-parks that would actually clear.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `tasks/gap-meta-isbareassignmentcommand.md`