---
id: gap-meta-roundterminaloutcome
title: A goal round that gated nothing reads as `verified` in the drivers reading
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The round-terminal judge assigns `verified` to any record with no failure marker, and a fact in state `not-evaluated` is not a marker — so a goal ring round stopped at a phase boundary (all downstream phases including achievedFailing/flips/gapSpawn deferred) is reported as a healthy round; the writer's 3b-correct not-evaluated state is destroyed by the reader, and `consecutiveFailedRounds` stays 0.

本轮读数（drivers.goal.lastRoundOutcome）= `"verified"`，采于 2026-12-15T09:03:00Z，由 meta-driver 机械采集。
⚠️ 机制词 `roundTerminalOutcome` 命中【已完成】任务：gap-meta-lastroundoutcome.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --no-warnings --experimental-strip-types --input-type=module -e "import {roundTerminalOutcome} from './plugin/scripts/driver-carrier-readings.ts';const stopped=roundTerminalOutcome({round:1,ts:'2026-12-15T00:00:00Z',facts:[{name:'goal-ring',state:'not-evaluated',reason:'round completed at a stop boundary; criteria deferred'}]});const ok=roundTerminalOutcome({round:2,ts:'2026-12-15T00:00:00Z',facts:[{name:'goal-ring',state:'verified',reason:null}]});if(stopped==='verified'){console.error('a round whose only phase fact is not-evaluated still reads as verified');process.exit(1)}if(ok!=='verified'){console.error('a fully verified round no longer reads as verified: '+ok);process.exit(1)}console.log(JSON.stringify({stopped,ok}))"` ⇒ A round whose own phase fact is `not-evaluated` gets a distinct outcome value (not `verified`), while a fully verified round still reads `verified` — the fix must not blanket-red every round.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 判据实跑（worktree cwd，2026-12-15T09:19Z 左右）：`{"stopped":"not-evaluated","ok":"verified"}`，exit 0。
- 判据能取假（两条臂，均在 /tmp 的隔离副本上跑，⛔ 不碰本 worktree）：①删掉 `not-evaluated` 分支（回到旧行为）⇒ 同一判据 exit 1，报 `a round whose only phase fact is not-evaluated still reads as verified`；②把 `roundTerminalOutcome` 的末返改成恒 `not-evaluated`（blanket-red）⇒ 同一判据 exit 1，报 `a fully verified round no longer reads as verified: not-evaluated`。
- 生产载体实跑（root=`/data/home/yale/work/quay`）：`drivers.goal.lastRoundOutcome` = `not-evaluated`（立案读数同一载体是 `verified`），`consecutiveFailedRounds`=186、`consecutiveFailedRoundsTruncated`=true；独立核（末 8 MiB 窗口逐条重算 Fact 状态）：`goal-round.jsonl` 该窗口 186 条记录、无一条 verified，与读数一致。promotion/worker/quality/meta 仍 `verified`/0，outer 仍 `failed`/16 —— 只有「带 not-evaluated Fact 的轮」翻转（⛔ 不是 blanket-red）。
- 测试：`node --test-reporter=tap --test plugin/test/meta-driver.test.mjs` 224/224（含新增四臂单测：停相位边界 / 混合 / 无 facts 仍 verified / 失败标记优先）。
- 复用既有机制（DoD ②）：扩的是既有轮终态判定 `roundTerminalOutcome` 本身；Fact 状态抽取与 `failureMarker` 共用同一份 `factStates`（硬规则 5b），⛔ 没有第二份分类器、没有新载体、没有新建并行读数通道。

## Dark axes（ADR-007）
- L_D import-graph-check: files=689, edges=2095, valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0（`plugin/scripts/import-graph-check.ts --json`，evaluated=true；本任务未新增 import 边）

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-roundterminaloutcome.md`