---
id: gap-meta-roundterminaloutcome-2
title: A quality-driver round whose only non-verified fact is a routine's
  not-due reading must not read as a failed round
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
drivers.quality reports consecutiveFailedRounds=12 while the driver is demonstrably running (staleSecs 6, lastRoundOutcome not-evaluated): roundTerminalOutcome counts a ROUTINE's 3b-correct not-evaluated/not-due fact as a non-verified round, so a healthy quality driver and a dead one share the same shape and the field grows monotonically — the sibling defect fixed by BYPASS_FACT_NAMES covered only the goal kind's goal-target-health fact.

本轮读数（drivers.quality.consecutiveFailedRounds）= `12`，采于 2026-12-21T17:24:45Z，由 meta-driver 机械采集。
⚠️ 机制词 `roundTerminalOutcome` 命中【已完成】任务：gap-goal918-flipreset-emits-done-ready-per-landing.md[done]、gap-meta-lastroundoutcome.md[done]、gap-meta-roundterminaloutcome.md[done]、gap-meta-targethealthfact.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [x] `node --experimental-strip-types --input-type=module -e 'import {roundTerminalOutcome} from "./plugin/scripts/driver-carrier-readings.ts"; const due={ts:"t",facts:[{name:"report-refresh",state:"not-evaluated",value:{action:"not-due"},reason:"not due: nothing ran"},{name:"pool-quality-judge",state:"verified"}]}; const routineFailed={ts:"t",facts:[{name:"report-refresh",state:"failed",value:{action:"failed"},reason:"run failed"}]}; const phaseDeferred={ts:"t",facts:[{name:"goal-ring",state:"not-evaluated",reason:"phase truncated"}]}; const bad=[]; const a=roundTerminalOutcome(due); if(a!=="verified")bad.push("a round whose only non-verified fact is a routine not-due reading reads "+a); const b=roundTerminalOutcome(routineFailed); if(b!=="failed")bad.push("a failed routine fact must still fail the round, got "+b); const c=roundTerminalOutcome(phaseDeferred); if(c!=="not-evaluated")bad.push("an ordinary deferred phase fact must still read not-evaluated, got "+c); if(bad.length){console.error(bad.join(" | "));process.exit(1)} console.log(JSON.stringify({routineNotDue:a,routineFailed:b,phaseDeferred:c}))'` ⇒ A round whose only non-verified fact is a routine's not-due/disabled reading classifies as verified; a routine fact that actually failed still classifies the round failed; an ordinary not-evaluated phase fact still reads not-evaluated (the fix must not fold 3b not-evaluated into verified).

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- AC 判据实跑（worktree `/data/home/yale/work/quay-worktrees/gap-meta-roundterminaloutcome-2`，2026-12-22）：AC 里那条命令原样执行 ⇒ `{"routineNotDue":"verified","routineFailed":"failed","phaseDeferred":"not-evaluated"}`，exit 0。
- 判据能取假（DoD ① 的负控制）：把 develop（`a5b041ca6`）的**修复前** `plugin/scripts/driver-carrier-readings.ts`（`git show develop:plugin/scripts/driver-carrier-readings.ts`，连同同目录 `driver-kinds.ts`）复制到临时目录跑同一条判据的正臂 ⇒ 读出 `not-evaluated`、exit 1（修复前必红 ⇒ 它测的是实现，不是回声；⛔ 不是恒绿）。
- 单测（正臂 + 四条负控制）：`cd <wt> && node --experimental-strip-types --test --test-name-pattern='not-due' plugin/test/meta-driver.test.mjs` ⇒ `tests 2 / pass 2 / fail 0`（`roundTerminalOutcome: 例程 not-due 的未评估不决定整轮终态`、`driverRoundTerminalReading: 只有例程 not-due 的轮 ⇒ verified、连续失败归 0`）。
- 生产形态取自**只读**载体 `.quay/quality-round.jsonl` 末轮（2026-12-21T18:17:17.299Z 的 `report-refresh` fact，逐字进正臂；round 38 的 `pool-quality-judge` verified 一并取用）。写方 action 词表读数（2026-12-22，`grep -ho '"action":"[a-z0-9-]*"' .quay/*round*.jsonl | sort | uniq -c`）：`not-due` 69 次、全部在 quality-round；`disabled` 0 次、`halted` 0 次 ⇒ `BENIGN_NOT_EVALUATED_ACTIONS` 只登记实测取值（硬规则 12，⛔ 不凭想象扩表）。
- L_D new_import_edges=0：本切片只改既有模块内部的谓词（`plugin/scripts/driver-carrier-readings.ts` 的 import 块零改动；测试文件唯一的 import 行改动仍指向它本来已 import 的同一模块 `driver-carrier-readings.ts`）⇒ 无新增模块依赖边，L_G（环 / 耦合）不变。
- 修的是**已有**机制（DoD ②）：谓词仍是 `roundTerminalOutcome` / `failureMarker` 那一份；新增的只是它内部「旁路 ⇒ 不参与判定」在**取值维**上的登记面 `BENIGN_NOT_EVALUATED_ACTIONS` + `hasDeferredJudgingFact`，⛔ 没有第二条轮终态读数。

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-roundterminaloutcome-2.md`