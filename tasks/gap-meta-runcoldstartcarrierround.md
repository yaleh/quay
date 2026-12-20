---
id: gap-meta-runcoldstartcarrierround
title: cold-start carrier routine's `current` gate must compare the carrier's
  declared producerSha with the producer on disk
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1021
---
## Finding
gate ④ of runColdstartCarrierRound answers action=current (zero runs) from carrier age + declared cadence alone: it writes producerSha into the fact but never compares it with git hash-object of PRODUCER_REPO_REL, so a carrier produced by older code is read as 'the mechanism keeps this current' and six GOAL-920 criteria stay not-evaluated.

本轮读数（criteria[19].verdict）= `"fail"`，采于 2026-12-20T05:15:18Z，由 meta-driver 机械采集。
涉及机制关键词：`runColdstartCarrierRound`（立案前已搜既有任务，无人认领）。

## Fix
`plugin/scripts/coldstart-carrier-routine.ts` gate ④ now requires a THIRD condition: the carrier's
`producerBinding.producerSha` equals the producer's identity ON DISK, read at this round through the
producer's OWN `readProducerSha` (`producerIdentityOnDisk()` — one definition of `git hash-object`
of the module this routine imports, ⛔ not a second hash site). Missing / unreadable / different sha
⇒ the round falls THROUGH to the due/run path and re-invokes the producer; the Fact keeps
`producerShaDeclared` / `producerShaOnDisk` / `producerShaMatches` (plus `producerShaReason` when the
identity could not be read), so the mismatch is observable instead of silent.

No new module, no second scheduler, no second producer: the existing gate was extended in place.
Test arms in `plugin/test/coldstart-carrier-routine.test.mjs`: B stays the positive control
(identity matches ⇒ `current`, zero producer calls), B2 covers stale-sha and null-sha (⇒ `refreshed`
with the mismatch recorded), B3 covers an unreadable identity (`sha:null` ⇒ not a match), and arm H
now pins the identity read to the file `PRODUCER_REPO_REL` names.

判据取假（mutation control, run before the fix was re-checked): replacing the comparison with
`producerShaMatches = true` makes the inline AC print `UNMET: gate 4 answered action=current …`
(exit 1) and reds arms B2/B3 (13 pass / 2 fail); the file was restored byte-identically afterwards.

## Acceptance Criteria
- [x] `node --test plugin/test/coldstart-carrier-routine.test.mjs && node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import cp from 'node:child_process';import {runColdstartCarrierRound,PRODUCER_REPO_REL} from './plugin/scripts/coldstart-carrier-routine.ts';const disk=cp.execFileSync('git',['hash-object',PRODUCER_REPO_REL],{encoding:'utf8'}).trim();const stale=disk==='0'.repeat(40)?'1'.repeat(40):'0'.repeat(40);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'csgate-'));const now=Date.now();const carrier={state:'ok',carrier:{evaluated:true,generatedAt:new Date(now-60000).toISOString(),producerBinding:{producedBy:'coldstart-warmup-carrier',producedAt:new Date(now-60000).toISOString(),intervalMinutes:1440,producerSha:stale}}};let f=null;try{f=await runColdstartCarrierRound({root:dir,read:{present:true,config:{enabled:true,intervalMinutes:1440},error:null},now:()=>now,lastRunPath:path.join(dir,'last-run.json'),readCarrier:async()=>carrier,runProducer:async()=>({evaluated:true,state:'ok'})})}finally{fs.rmSync(dir,{recursive:true,force:true})}const action=f&&f.value?f.value.action:null;if(action==='current'){console.error('UNMET: gate 4 answered action=current for a carrier declaring producerSha '+stale.slice(0,12)+' while the producer on disk is '+disk.slice(0,12)+' - freshness was decided without the producer identity');process.exit(1)}console.log(JSON.stringify({action:action,diskProducer:disk.slice(0,12),staleProducer:stale.slice(0,12)}))"` ⇒ Pass means the gate no longer calls a producer-stale carrier current (it must fall through to the due/run path and actually invoke the producer), while the existing coldstart-carrier-routine test file stays green.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）— 实跑 exit 0，输出 `{"action":"failed","diskProducer":"c3caa243abaa","staleProducer":"000000000000"}`（不是 `current` ⇒ 走到了 due/run 路径，producer 被调用）；mutation 那一轮打印 UNMET、测试 13 pass / 2 fail，随后按原字节恢复。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 — 改的是既有的 gate ④（同文件同函数 `runColdstartCarrierRound`），无新模块、新例程、新生产者；identity 复用 producer 自己的 `readProducerSha`。

## Dark axis（ADR-007）
- L_G archguard: cycles=0, maxScc=1
  （package 粒度，scope `b4f87b21`，`evaluated:true`；archguard 自报该快照 stale 于 HEAD a3b171b2，
  但本 diff 未新增任何模块边——只是让该文件既有的一次 producer 延迟 import 点被复用，层结构不随本 diff 变化。）

## Touches
- `plugin/scripts/coldstart-carrier-routine.ts`
- `plugin/test/coldstart-carrier-routine.test.mjs`
- `tasks/gap-meta-runcoldstartcarrierround.md`

## Blocker

**2026-12-20T06:20:47.058Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: AC-959: its goal_ac carrier task must be done for AC-967 [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/throughput-ab.test.mjs]
- run_id：wk-prod-anchor
