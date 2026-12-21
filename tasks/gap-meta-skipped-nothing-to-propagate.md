---
id: gap-meta-skipped-nothing-to-propagate
title: syncHealth.lastDocToDevelop cannot express the producer's third value
  `skipped-nothing-to-propagate`
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`driver-filters.syncDocDevelopBidirectional` writes `docToDevelop:"skipped-nothing-to-propagate"` when `skipDocToDevelop` is set (called from `ready-pool-check` when the sync reading short-circuits), but `collectSyncHealth` maps only `true`/`"true"`→ok and `false`/`"false"`→refused and everything else→"unknown" — so on every benign short-circuit round the summary field for the last doc→develop outcome goes dark (this round: `lastEvent`=doc-develop-sync-bidirectional with a `lastTs`, yet `lastDocToDevelop`="unknown"), and the digest flaps between ok and unknown. The safe tri-state is right; the vocabulary is stale.

本轮读数（syncHealth.lastDocToDevelop）= `"unknown"`，采于 2026-12-21T01:48:48Z，由 meta-driver 机械采集。
涉及机制关键词：`skipped-nothing-to-propagate`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {collectSyncHealth} from './plugin/scripts/meta-mechanism-eco-readings.ts';const run=(v)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'sh-'));fs.mkdirSync(path.join(d,'.quay'));fs.writeFileSync(path.join(d,'.quay','doc-develop-sync.jsonl'),JSON.stringify({ts:'2026-01-01T00:00:00.000Z',event:'doc-develop-sync-bidirectional',docToDevelop:v})+'\n');try{return collectSyncHealth(d).lastDocToDevelop}finally{fs.rmSync(d,{recursive:true,force:true})}};const bad=[];if(run('skipped-nothing-to-propagate')==='unknown')bad.push('skip value still reads unknown');if(run('true')!=='ok')bad.push('true no longer reads ok');if(run('false')!=='refused')bad.push('false no longer reads refused');if(run('garbage-value')!=='unknown')bad.push('an unrecognized value no longer reads unknown (the control arm was absorbed)');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({skip:run('skipped-nothing-to-propagate'),control:'unknown'}))"` ⇒ A bidirectional record carrying `skipped-nothing-to-propagate` yields something other than "unknown" (either a distinct skipped/not-attempted state or "ok" if the implementer documents that nothing-to-propagate IS success), while `true`→ok, `false`→refused and a genuinely unrecognized value→unknown still hold — so the fix cannot be 'stop returning unknown'.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-mechanism-eco-readings.ts`
- `plugin/test/goal-invariants-standing.test.mjs`
- `tasks/gap-meta-skipped-nothing-to-propagate.md`