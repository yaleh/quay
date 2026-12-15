---
id: gap-meta-targethealthfact
title: "drivers.goal.consecutiveFailedRounds is permanently red: a bypass fact
  decides the goal round's terminal outcome"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
roundTerminalOutcome() in driver-carrier-readings.ts folds ANY fact whose state is `not-evaluated` into "the round did not complete", and goal-driver.ts appends a `goal-target-health` BYPASS fact that is `not-evaluated` whenever no target is configured (its own comment: it is a parallel side reading that participates in no judgment). The result is a structurally-constant reading: every goal round reads not-evaluated, so drivers.goal.consecutiveFailedRounds (given: 187, truncated) can never read anything but a permanently-rising streak, and an actually-healthy goal driver (164 of its rounds have every own-phase fact verified) is indistinguishable from a dead one — hard rule 4: a reading that cannot take the other value is not a measurement.

本轮读数（drivers.goal.consecutiveFailedRounds）= `187`，采于 2026-12-15T10:00:20Z，由 meta-driver 机械采集。
涉及机制关键词：`targetHealthFact`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types --input-type=module -e "import {roundTerminalOutcome} from './plugin/scripts/driver-carrier-readings.ts';const bypass={name:'goal-target-health',state:'not-evaluated',reason:'no-target-configured'};const phases=[{name:'goal-ring',state:'verified',reason:null},{name:'goal-sufficiency',state:'verified',reason:null},{name:'goal-objective',state:'verified',reason:null},{name:'goal-gaps',state:'verified',reason:null},{name:'goal-next',state:'verified',reason:null}];const healthy=roundTerminalOutcome({round:1,ts:'2026-12-15T00:00:00Z',facts:[...phases,bypass]});const stopped=roundTerminalOutcome({round:2,ts:'2026-12-15T00:00:01Z',facts:[{name:'goal-ring',state:'not-evaluated',reason:'round completed at a stop boundary'},bypass]});const bad=[];if(healthy!=='verified')bad.push('a completed round is still reddened by the bypass goal-target-health reading: '+healthy);if(stopped!=='not-evaluated')bad.push('a round whose own phase fact is not-evaluated must not read verified: '+stopped);if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({healthy,stopped}))"` ⇒ A goal round whose own phase facts are all `verified` reads `verified` even when the bypass goal-target-health fact is `not-evaluated`; a round with a `not-evaluated` phase fact still reads `not-evaluated` (both arms asserted, so the fix cannot be a blanket green).

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 验证证据（2026-12-15 本任务 worktree 实跑，⛔ 非「我认为它会这样」）
AC 命令（worktree `/home/yale/work/quay-worktrees/gap-meta-targethealthfact`）：exit=0，stdout `{"healthy":"verified","stopped":"not-evaluated"}`；修前同一条命令读到 `healthy=not-evaluated`（缺陷复现）。
判据能取假（DoD ①）：把 `judgingFactStates` 里的旁路跳过分支删掉（其余一字不动）再跑同一条命令 ⇒ exit=1，stderr `a completed round is still reddened by the bypass goal-target-health reading: not-evaluated` —— 同一份夹具、同一份命令，只有实现变了。
生产载体 A/B（同一份 `.quay/goal-round.jsonl`，⛔ 非夹具，末条轮 ts 2026-12-15T10:15:03.847Z 五条相位 fact 全 verified + goal-target-health not-evaluated）：修前 `driverRoundTerminalReading(root,'goal')` = `{"lastRoundOutcome":"not-evaluated","consecutiveFailedRounds":188,"consecutiveFailedRoundsTruncated":true}`；修后同一调用 = `{"lastRoundOutcome":"verified","consecutiveFailedRounds":0,"consecutiveFailedRoundsTruncated":false}`（读于 2026-12-15T10:24:58Z）。
pin 单测（`node --test --test-name-pattern="roundTerminalOutcome|BYPASS_FACT_NAMES" plugin/test/meta-driver.test.mjs`）：4 pass / 0 fail，其中新增两条 —— 旁路 fact 的 state 不决定整轮终态（含两条负控制：相位 not-evaluated 仍红、参与判定的 fact failed 仍红）；`BYPASS_FACT_NAMES` 与 `TARGET_HEALTH_FACT_NAME` 的改名一致性 pin。
DoD ②：修的是**既有**谓词（`failureMarker` 与 `roundTerminalOutcome` 共用同一 fact-state 读取面，改成 `judgingFactStates`），⛔ 未新建并行机制。

## 暗轴（ADR-007）
- L_D archguard: cycles=0 (package granularity, evaluated:true, maxScc=1；快照 2026-12-15T07:38Z，本次改动不新增跨包 import 边)
- L_G archguard: duplicateGroups=9 (plugin scope, scannedFiles=366, scannedFunctions=11388；本次改动不新增重复组)

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-targethealthfact.md`
