---
id: gap-meta-tail-window-bytes
title: Round-terminal reading must survive a round record larger than its fixed
  tail window
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`driverRoundTerminalReading` reads with a fixed 64 KiB window (while the sibling streak reader grows its window in blocks), so when a single round record exceeds that window the newest record is dropped and the kind's `lastRoundOutcome` reads null forever — in this round's readings the goal kind reports `lastRoundOutcome: null` with `consecutiveFailedRounds: null` against a carrier that is fresh and populated (`carrierRecords` 230, `staleSecs` 940), which is exactly the dimension that is supposed to tell 'the goal driver ran and verified' apart from 'the goal driver is dead'.

本轮读数（drivers.goal）= `{"kind":"goal","running":true,"supervisorAlive":false,"driverAlive":true,"carrierRecords":230,"carrierLastTs":"2026-12-16T09:29:26.561Z","carrierUnreadable":[],"staleSecs":940,"lastRoundOutcome":null,"lastRoundOutcomeCarrier":null,"consecutiveFailedRounds":null,"consecutiveFailedRoundsTruncated":false}`，采于 2026-12-16T09:37:41Z，由 meta-driver 机械采集。
涉及机制关键词：`TAIL_WINDOW_BYTES`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { driverRoundTerminalReading } from './plugin/scripts/driver-carrier-readings.ts';const d=fs.mkdtempSync(path.join(os.tmpdir(),'rt-win-'));fs.mkdirSync(path.join(d,'.quay'),{recursive:true});const rec={ts:'2026-12-16T00:00:00.000Z',facts:[{name:'goal-ring',state:'ok',value:{pad:'x'.repeat(70000)}}]};fs.writeFileSync(path.join(d,'.quay','goal-round.jsonl'),JSON.stringify(rec)+String.fromCharCode(10));const r=driverRoundTerminalReading(d,'goal');fs.rmSync(d,{recursive:true,force:true});if(r.lastRoundOutcome===null){console.error('a single 70KB round record is invisible to the round-terminal read: '+JSON.stringify(r));process.exit(1)}if(r.lastRoundOutcome!=='verified'){console.error('unexpected terminal outcome '+JSON.stringify(r));process.exit(1)}console.log(JSON.stringify(r))"` ⇒ A single round record larger than the tail window is still read: driverRoundTerminalReading returns terminal outcome 'verified' instead of null.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-tail-window-bytes.md`