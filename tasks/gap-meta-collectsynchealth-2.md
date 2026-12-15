---
id: gap-meta-collectsynchealth-2
title: syncHealth 无法区分「消抖后的持续 take-develop 拒绝」与「没有终局事件的不明失败」
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
同一窗口里 semanticBegin=40，而终局只有 semanticResolved=1、semanticTakeDevelopRefused=0、semanticTakeDevelopFailed=0、semanticAlignFailed=0、semanticFfFailed=0 —— 39 次语义同步没有计入任何终局。读者既不能判定这是持续拒绝（refuseTakeDevelop 按同因消抖成零事件、那条拒绝已滚出 200 行窗口）还是失败没落痕，而 lastDocToDevelop="ok" 又让整个读数看起来健康；「读不懂」与「没有阻塞」同形。

本轮读数（syncHealth.semanticConflict）= `39`，采于 2026-12-15T07:34:28Z，由 meta-driver 机械采集。
⚠️ 机制词 `collectSyncHealth` 命中【已完成】任务：gap-meta-call-author-develop-take-develop-30.md[done]、gap-meta-collectsynchealth.md[done]、gap-meta-doc-develop-sync-semantic-take-develop-failed.md[done]、gap-meta-synchealth-doc-to-develop-outcome-invisible.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { collectSyncHealth } from './plugin/scripts/meta-driver.ts';const dir=fs.mkdtempSync(path.join(os.tmpdir(),'synch-ongoing-'));fs.mkdirSync(path.join(dir,'.quay'),{recursive:true});const rows=[{ts:'2026-01-01T00:00:00Z',event:'doc-develop-sync-semantic-take-develop-refused',phase:'take-develop',reason:'dirty-working-tree',offendingPaths:['tasks/x.md']},{ts:'2026-01-01T00:01:00Z',event:'doc-develop-sync-semantic',phase:'begin'},{ts:'2026-01-01T00:02:00Z',event:'doc-develop-sync-semantic-conflict',phase:'merge'},{ts:'2026-01-01T00:03:00Z',event:'doc-develop-sync-semantic',phase:'begin'},{ts:'2026-01-01T00:04:00Z',event:'doc-develop-sync-semantic-conflict',phase:'merge'}];fs.writeFileSync(path.join(dir,'.quay','doc-develop-sync.jsonl'),rows.map(r=>JSON.stringify(r)).join(String.fromCharCode(10)));const h=collectSyncHealth(dir,4);fs.rmSync(dir,{recursive:true,force:true});const exposed=(typeof h.semanticTakeDevelopRefused==='number'&&h.semanticTakeDevelopRefused>0)||JSON.stringify(h).includes('dirty-working-tree');if(!exposed){console.error('窗口内两次 semantic-conflict 没有计入的终局，syncHealth 也不暴露仍在持续的 take-develop 拒绝（refused='+h.semanticTakeDevelopRefused+' resolved='+h.semanticResolved+' conflict='+h.semanticConflict+'）');process.exit(1);}console.log(JSON.stringify({exposed:true,refused:h.semanticTakeDevelopRefused,conflict:h.semanticConflict}));"` ⇒ 载体里存在一条仍在持续（其后没有清除事件）的 take-develop 拒绝时，即使该事件落在计数窗口之外，collectSyncHealth 也必须把它暴露出来（refused 计数非零，或以某个字段带出该拒绝的成因）；这样「一直在被拒绝」与「失败了没落痕」在读数上不再同形。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-filters.ts`
- `tasks/gap-meta-collectsynchealth-2.md`