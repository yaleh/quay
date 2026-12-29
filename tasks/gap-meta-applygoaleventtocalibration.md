---
id: gap-meta-applygoaleventtocalibration
title: A criterion refused before execution must not be folded into the cost
  carrier as a gate-bound kill
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1087
---
## Finding
applyGoalEventToCalibration decides 'killed at the gate bound' by substring-matching the free-text reason (/timeout|SIGKILL|spawn/i), so a capability refusal that never ran is recorded as a kill when its artifact name contains a kill token (live instance: AC-1112 via goal-ac-timeoutms-admission.test.mjs), and the same predicate silently files a real 'timed out' kill as no kill; killCount is monotone, so the false entry is permanent.

本轮读数（divergences[4].reason）= `"acceptance failed (exit 1) — … [truncated, 720 chars of stdout omitted] clared-kill\", \"file\": \"AC-1112-a-record-whose-criterion-spawns-a-child-process-must-be-refu.md\", \"message\": \"AC-1112 was killed at the gate bound (criterion-capability-unevaluable: criterion refused BEFORE execution — it is not) and declares no timeoutMs\" } ], \"producedBy\": \"goal-store:append-hook\", \"ledgerBytesScanned\": 319408938, \"carrierUpdatedAt\": \"2026-12-29T22:01:08.037Z\", \"unreadableRecords\": [], \"orphanEntries\": 0 }"`，采于 2026-12-29T22:03:27Z，由 meta-driver 机械采集。
涉及机制关键词：`applyGoalEventToCalibration`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types --input-type=module -e "import {applyGoalEventToCalibration} from './packages/quay/src/core/goal-ac-cost-calibration.ts'; const cal={acs:{}}; const fold=(id,reason,durationMs)=>applyGoalEventToCalibration(cal,{id,verdict:'not-evaluated',payload:durationMs?{reason,durationMs}:{reason}},null,'T'); fold('AC-CAP','criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: plugin/test/goal-ac-timeoutms-admission.test.mjs (does not resolve under the criterion cwd)'); fold('AC-KILL','gate spawn error: spawn timeout after 75000ms (SIGKILL)'); const cap=cal.acs['AC-CAP'],kill=cal.acs['AC-KILL']; const bad=[]; if(cap&&cap.killCount>0)bad.push('a capability refusal (never executed) was folded as a bound kill (killCount='+cap.killCount+')'); if(!kill||kill.killCount!==1)bad.push('a genuine spawn/timeout kill is no longer counted (killCount='+(kill?kill.killCount:'absent')+')'); if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)} console.log(JSON.stringify({capKill:cap?cap.killCount:0,kill:kill.killCount}))"` ⇒ Folding a pre-execution capability refusal records no kill, while folding a real spawn/timeout kill records exactly one — both arms in one run, so disabling the kill arm fails too.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/goal-ac-cost-calibration.ts`
- `plugin/test/goal-ac-cost-calibration-check.test.mjs`
- `tasks/gap-meta-applygoaleventtocalibration.md`