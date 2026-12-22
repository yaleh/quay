---
id: gap-meta-lastroundtsinfile
title: Kind heartbeat must read a round record that is larger than its tail window
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`lastRoundTsInFile` reads at most HEARTBEAT_TAIL_BYTES_MAX (256 KiB) from EOF; when a kind's newest round record is one multi-megabyte line (the goal ring's is, because it carries criterion-worktree/criteria/gaps payloads), no line in any window parses, so `roundHeartbeatProbe` returns `lastTsMs:null` and `kindHeartbeat` falls to `not-evaluated:no-heartbeat-record`. That denies the anchorhosts third-evidence path (`hosted` stays false), so a goal kind whose own carrier was written seconds ago reads `driverAlive:false` / `running:false` — a live driver that is merely between rounds (e.g. during an anchor self-refresh) becomes indistinguishable from a dead one, and the handler-routing axis then treats `pass-but-unflipped` ACs as a dead-handler defect.

本轮读数（drivers.goal.running）= `false`，采于 2026-12-22T16:33:36Z，由 meta-driver 机械采集。
涉及机制关键词：`lastRoundTsInFile`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import cp from 'node:child_process';import { roundHeartbeatProbe } from './plugin/scripts/driver-runtime.ts';const dir=fs.mkdtempSync(path.join(os.tmpdir(),'hb-bigrecord-'));fs.mkdirSync(path.join(dir,'.quay'));const ts='2026-12-22T16:54:00.877Z';fs.writeFileSync(path.join(dir,'.quay','goal-round.jsonl'),JSON.stringify({round:1,ts:'2026-12-22T15:00:00.000Z'})+'\n'+JSON.stringify({round:2,ts,padding:'x'.repeat(8*1024*1024)})+'\n');const fx=roundHeartbeatProbe(dir,'goal');fs.rmSync(dir,{recursive:true,force:true});let root='';try{root=path.dirname(cp.execFileSync('git',['rev-parse','--path-format=absolute','--git-common-dir'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim())}catch(e){root=''}const prod=root?roundHeartbeatProbe(root,'goal'):{lastTsMs:null,present:[],unreadable:['<no-root>']};const bad=[];if(fx.lastTsMs!==Date.parse(ts))bad.push('fixture: a single 8 MiB round record was not read (lastTsMs='+fx.lastTsMs+') — any record larger than the 256 KiB tail window is invisible to the heartbeat');if(prod.present.length>0&&prod.lastTsMs===null)bad.push('production: '+prod.present.join(',')+' present but its last round record is unreadable — a kind whose own carrier was just written reads as not running');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({fixtureTs:fx.lastTsMs,productionTs:prod.lastTsMs,productionCarriers:prod.present}))"` ⇒ The probe returns the ts of the FINAL record even when that single line is 8 MiB (far beyond the tail cap), and any production round carrier that is present yields a ts rather than `no-heartbeat-record` — a behavioural assertion on the probe's output, valid if the reader is rewritten (streaming backwards to the last record boundary) rather than re-tuned.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Dark-axis (ADR-007)
- L_G：该轴仍暗,理由:本次只重写 `driver-runtime.ts` 内一个尾部读取函数并加三臂回归测试，未新增模块、依赖边或包边界，故未测 L_G/L_D。

## Evidence
- 修复前实跑判据：exit 1，`fixture: a single 8 MiB round record was not read (lastTsMs=null) | production: goal-round.jsonl present but its last round record is unreadable`（红臂，证明判据能取假）。
- 修复后实跑同一判据：exit 0，`{"fixtureTs":1797958440877,"productionTs":1797958440877,"productionCarriers":["goal-round.jsonl"]}`。
- `plugin/test/driver-anchor-kind-heartbeat.test.mjs` 全文件 12/12 通过；新增三臂：8 MiB 末条记录读到 ts、8 MiB 无 ts 记录回读前一条、payload 内 ts 负控制。

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/driver-anchor-kind-heartbeat.test.mjs`
- `tasks/gap-meta-lastroundtsinfile.md`