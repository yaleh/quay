---
id: gap-meta-stopreading
title: A goal round cut at a stop boundary must record WHAT requested the stop,
  so a round that never reaches flips/gapSpawn is attributable instead of
  reading as an idle loop
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`drivers.meta` and `drivers.goal` have both ended 2 consecutive rounds at a stop boundary (`lastRoundOutcome=not-evaluated`, `consecutiveFailedRounds=2`, `staleSecs=2296`) while promotion/worker/outer/quality tick within seconds. Their own round records defer precisely the acting phases — meta: `filing`, `decisions`; goal: `flips`, `gapSpawn`, `readyPool` — and the recorded stop object carries `at`/`phase`/`deferred`/`criteriaRead` but the requester resolves null, because the stop is observed only as an abort with no reason, so nothing this layer files can land and the cut cannot be attributed to any mechanism.

本轮读数（drivers.meta.consecutiveFailedRounds）= `2`，采于 2026-12-29T17:58:14Z，由 meta-driver 机械采集。
涉及机制关键词：`stopReading`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e 'const fs=require("fs");const NL=String.fromCharCode(10);let rs=null;try{rs=fs.readFileSync(".quay/goal-round.jsonl","utf8").trim().split(NL).slice(-20).map(l=>JSON.parse(l))}catch(e){rs=null}if(rs===null){console.error("NOT-EVALUATED: goal-round carrier unreadable, so stop attribution is not measured");process.exit(3)}let stopped=0;const bad=[];for(const r of rs){const ring=(Array.isArray(r.facts)?r.facts:[]).find(f=>f&&f.name==="goal-ring");if(!ring||ring.state==="verified")continue;stopped++;const v=ring.value&&typeof ring.value==="object"?ring.value:{};const by=(r.stop&&typeof r.stop.by==="string"&&r.stop.by.trim())||(typeof v.by==="string"&&v.by.trim())||null;if(!by)bad.push(r.ts)}if(stopped===0){console.error("NOT-EVALUATED: no non-verified goal round in the window, so this rule has no subject");process.exit(3)}if(bad.length){console.error("UNMET: "+bad.length+" of "+stopped+" non-verified goal round(s) name no requester for the stop that ended them ("+bad.join(", ")+") => the same phases are deferred every round with no attributable cause");process.exit(1)}console.log(JSON.stringify({nonVerifiedRounds:stopped,attributed:stopped}))'` ⇒ Every non-verified goal round names what requested the stop (signal/disk-stop/anchor restart), so a round cut before its flips/gapSpawn phases is attributable to a named mechanism instead of being indistinguishable from an idle loop.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-shared.ts`
- `tasks/gap-meta-stopreading.md`