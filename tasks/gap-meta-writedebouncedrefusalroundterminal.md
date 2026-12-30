---
id: gap-meta-writedebouncedrefusalroundterminal
title: Count the debounced take-develop refusal round-terminal in syncHealth so
  a refused doc→develop round cannot read as 'never refused'
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
Inside one readings object, syncHealth reports docToDevelopFailed 33 and semanticConflict 33 over the same 200-line window while semanticTakeDevelopRefused is 0: collectSyncHealth counts only `doc-develop-sync-semantic-take-develop-refused`, but repeated same-cause rounds write `…-take-develop-refused-debounced` (writeDebouncedRefusalRoundTerminal), so a block that fired in 33 consecutive rounds is indistinguishable from a block that never happened.

本轮读数（syncHealth.semanticTakeDevelopRefused）= `0`，采于 2026-12-30T19:47:30Z，由 meta-driver 机械采集。
涉及机制关键词：`writeDebouncedRefusalRoundTerminal`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/doc-develop-sync-refusal-counting.test.mjs` ⇒ Passes only when a synthetic carrier holding one canonical refusal plus one debounced refusal round-terminal makes collectSyncHealth report semanticTakeDevelopRefused === 2 (it reports 1 today); the assertion exercises collectSyncHealth's behaviour over real event lines, not source text.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-mechanism-eco-readings.ts`
- `plugin/scripts/driver-filters.ts`
- `tasks/gap-meta-writedebouncedrefusalroundterminal.md`
- `plugin/test/doc-develop-sync-refusal-counting.test.mjs`
- `plugin/probes/meta-driver.md`

## L_D/L_G（ADR-007）
- 该轴仍暗,理由:本任务只给读侧补一个事件名分支、并把写/读两侧的事件名收敛为同一对导出常量，不新增或移动模块与依赖边（meta-mechanism-eco-readings 早已 import driver-filters），L_D/L_G 图对本 diff 无增量。