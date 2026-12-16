---
id: gap-meta-kindheartbeatmap
title: Kind heartbeat can never report `stalled` while the anchor restarts more
  often than the observation window, so a dead routine kind is permanently
  invisible
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`kindHeartbeat()` sets `referenceMs = Math.max(lastTsMs, hostStartedAtMs)`, so `staleMs` collapses to the current anchor's uptime instead of the true silence; with 342 anchor restarts and a 2h observation window the condition `nowMs - hostStartedAtMs < limitMs` is essentially always true, so the quality kind reports `not-evaluated:observation-window-too-short` forever while its carrier is 8h30m stale (`drivers.quality.staleSecs`=30549, limit 7200000) and `drivers.quality.running` reads true — 5 of 6 kinds advance, quality alone is dark, and no reading ever goes red.

本轮读数（drivers.quality.staleSecs）= `30549`，采于 2026-12-16T08:07:40Z，由 meta-driver 机械采集。
涉及机制关键词：`kindHeartbeatMap`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { kindHeartbeat } from './plugin/scripts/driver-runtime.ts';const dir=fs.mkdtempSync(path.join(os.tmpdir(),'khb-'));fs.mkdirSync(path.join(dir,'.quay'),{recursive:true});const now=Date.now();fs.writeFileSync(path.join(dir,'.quay','quality-round.jsonl'),JSON.stringify({round:1,ts:new Date(now-8*3600*1000).toISOString()})+String.fromCharCode(10));const r=kindHeartbeat(dir,'quality',{nowMs:now,hostStartedAtMs:now-30*60*1000});fs.rmSync(dir,{recursive:true,force:true});if(r.state!=='stalled'){console.error('carrier last progressed 8h ago but heartbeat reports '+r.state+':'+r.reason+' with staleMs='+r.staleMs+' (limit '+r.limitMs+') — an anchor restart inside the observation window masks an over-limit silence, so a dead kind never alarms');process.exit(1);}console.log(JSON.stringify({state:r.state,staleMs:r.staleMs,limitMs:r.limitMs}));"` ⇒ A carrier whose last round record is older than `limitMs` is reported `stalled` regardless of how recently the hosting anchor started; the observation window may qualify attribution but must not suppress an over-limit silence.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## ADR-007 暗轴
该轴仍暗,理由:本改动只在 driver-runtime.ts 内把 kindHeartbeat 的三态判定顺序改为「超限静默先判 stalled」，未新增/删除任何 import，也未引入新抽象或循环边，L_D/L_G 结构读数不随本次改动变化；行为证据由 plugin/test/driver-anchor-kind-heartbeat.test.mjs 新增的回归测试承载。

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/driver-anchor-kind-heartbeat.test.mjs`
- `tasks/gap-meta-kindheartbeatmap.md`