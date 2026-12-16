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

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import { driverRoundTerminalReading } from './plugin/scripts/driver-carrier-readings.ts';const d=fs.mkdtempSync(path.join(os.tmpdir(),'rt-win-'));fs.mkdirSync(path.join(d,'.quay'),{recursive:true});const rec={ts:'2026-12-16T00:00:00.000Z',facts:[{name:'goal-ring',state:'ok',value:{pad:'x'.repeat(70000)}}]};fs.writeFileSync(path.join(d,'.quay','goal-round.jsonl'),JSON.stringify(rec)+String.fromCharCode(10));const r=driverRoundTerminalReading(d,'goal');fs.rmSync(d,{recursive:true,force:true});if(r.lastRoundOutcome===null){console.error('a single 70KB round record is invisible to the round-terminal read: '+JSON.stringify(r));process.exit(1)}if(r.lastRoundOutcome!=='verified'){console.error('unexpected terminal outcome '+JSON.stringify(r));process.exit(1)}console.log(JSON.stringify(r))"` ⇒ A single round record larger than the tail window is still read: driverRoundTerminalReading returns terminal outcome 'verified' instead of null.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 判据实跑（worktree `gap-meta-tail-window-bytes`，实现提交 76cee8b71；合入 develop 后于 2026-12-16 复跑）：输出 `{"lastRoundOutcome":"verified","lastRoundOutcomeCarrier":"/tmp/rt-win-UsSF27/.quay/goal-round.jsonl","consecutiveFailedRounds":0,"consecutiveFailedRoundsTruncated":false}`，exit 0。
- 取假对照（把 `driverRoundTerminalReading` 的载体读取改回定窗 `readTailRecords(file, TAIL_WINDOW_BYTES)`，其余不动）：同一条命令报 `a single 70KB round record is invisible to the round-terminal read: {"lastRoundOutcome":null,…}`；新增的两条测试转红（`plugin/test/meta-driver.test.mjs`：单条超大轮 / 超大失败轮连续段），既有三条仍绿 ⇒ 判据穿过被测行为、且改坏实现时会红。
- 不新建并行机制：把 streak 读取器里既有的「窗口按块翻倍」循环抽成 `readTailGrow`（唯一扩窗原语），`trailingNonVerifiedRounds` 与 `driverRoundTerminalReading` 共用同一份。
- L_D import-graph-check: files=696 edges=2130 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0 verdict=PASS
- L_G 该轴仍暗,理由:本轮只在单个既有文件内部重排既有的尾部读取原语，未新增既有的模块或依赖边（L_D 读数 reverseEdges=0 即为该判断的机械证据）。
- `plugin/test/meta-driver.test.mjs` 全文件 228/228 通过；`plugin/test/outer-driver.test.mjs` 14/14 通过。

## Touches
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-tail-window-bytes.md`

## Blocker

**2026-12-16T11:15:56.116Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=dark-axis: dark-axis (ADR-007 per-milestone predicate) refused the flip — MISSING: MISSING — the task body records no L_D/L_G reading (a numeric quantity at an axis-anchored line) and carries no explicit "该轴仍暗,理由:<...>" declaration. ADR-007 requires one or the other before the task may be called done.
- run_id：wk-prod-anchor
- session_id：051ba5ab-fa09-4759-b746-4c8df2f11445