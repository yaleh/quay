---
id: gap-meta-doc-develop-sync-semantic-take-develop-failed
title: syncHealth 对 merge 冲突之后的结局半盲：take-develop 硬重置失败无计数器，重复拒绝被消抖成静默
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
collectSyncHealth counts conflicts but has no branch for `doc-develop-sync-semantic-take-develop-failed`, and `refuseTakeDevelop` suppresses repeat refusals with the same reason/paths — so 35 conflicts against 1 resolved leaves 34 post-conflict outcomes invisible, which is the same shape as healthy.

本轮读数（syncHealth.semanticConflict）= `35`，采于 2026-12-07T03:09:21Z，由 meta-driver 机械采集。
涉及机制关键词：`doc-develop-sync-semantic-take-develop-failed`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { collectSyncHealth } from './plugin/scripts/meta-driver.ts'; const mk=(rows)=>{const root=fs.mkdtempSync(path.join(os.tmpdir(),'synch-'));fs.mkdirSync(path.join(root,'.quay'),{recursive:true});fs.writeFileSync(path.join(root,'.quay','doc-develop-sync.jsonl'),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');return collectSyncHealth(root);}; const a=mk([{ts:'2026-01-01T00:00:00Z',event:'doc-develop-sync-semantic-conflict'}]); const b=mk([{ts:'2026-01-01T00:00:00Z',event:'doc-develop-sync-semantic-conflict'},{ts:'2026-01-01T00:00:01Z',event:'doc-develop-sync-semantic-take-develop-failed'}]); if(typeof b.semanticTakeDevelopFailed!=='number'){console.error('no numeric semanticTakeDevelopFailed counter: '+JSON.stringify(b));process.exit(1);} if(b.semanticTakeDevelopFailed!==1||a.semanticTakeDevelopFailed!==0){console.error('counter does not distinguish the two carriers: '+JSON.stringify({withoutEvent:a.semanticTakeDevelopFailed,withEvent:b.semanticTakeDevelopFailed}));process.exit(1);} if(JSON.stringify(a)===JSON.stringify(b)){console.error('the two carriers produce an identical aggregate');process.exit(1);} console.log(JSON.stringify({withoutEvent:a.semanticTakeDevelopFailed,withEvent:b.semanticTakeDevelopFailed}));"` ⇒ A carrier with one conflict plus one hard-reset failure is scored differently from a carrier with the conflict alone (counter 1 vs 0), so a failed `takeDevelopDiscardingDoc` stops being indistinguishable from `nothing happened`.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## ADR-007 暗轴
该轴仍暗,理由:本任务只在既有 collectSyncHealth 聚合面补一个计数分支，未新增/移动任何模块或依赖，L_D/L_G 结构面不变。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-doc-develop-sync-semantic-take-develop-failed.md`