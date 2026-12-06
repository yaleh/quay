---
id: gap-meta-abortdetected
title: Aborted suite rounds misattribute the inert-guard dimension to a writer
  regression
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
All four abort-class terminal writes in plugin/scripts/full-suite-runner.ts (onSignal, one-shot provisioning failure, isAbortLine, child spawn error) write state=red reason=aborted WITHOUT notEvaluatedCheckers; the two with non-null finishedAt therefore read back through meta-driver.ts collectInertCheckers as cause=dimension-missing, whose own contract means 'a writer dropped the dimension (mirror regression)'. The landed gap-not-evaluated-checkers-never-persisted fix covers only the green/red main writer and the fan-in mirror, so an aborted round — where the checkers genuinely never ran — is reported as the one cause that sends a reader hunting the wrong writer, and the inert-guard dimension goes unmeasured instead of attributed.

本轮读数（inertCheckers.cause）= `"dimension-missing"`，采于 2026-12-05T03:37:15Z，由 meta-driver 机械采集。
涉及机制关键词：`abortDetected`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; const { collectInertCheckers } = await import('./plugin/scripts/meta-driver.ts'); const d = fs.mkdtempSync(path.join(os.tmpdir(), 'ic-abort-')); fs.mkdirSync(path.join(d, '.quay')); fs.writeFileSync(path.join(d, '.quay', 'full-suite-state.json'), JSON.stringify({ state: 'red', reason: 'aborted', finishedAt: 1796410855, durationMs: 1 })); const r = collectInertCheckers(d); if (r.evaluated === true || r.cause === 'suite-aborted') { console.log(JSON.stringify({ ok: true, evaluated: r.evaluated, cause: r.cause })); } else { console.error('aborted terminal record misattributed as ' + r.cause + ' — an aborted round is not a writer regression'); process.exit(1); }"` ⇒ An aborted terminal full-suite-state record either carries the notEvaluatedCheckers dimension (evaluated:true) or is attributed to a dedicated suite-aborted cause — never dimension-missing, and never conflated with suite-in-flight.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/full-suite-runner.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-abortdetected.md`

## ADR-007 暗轴记录
该轴仍暗,理由:本任务只扩展 meta-driver 的读数归因（中止/崩溃终态从 dimension-missing 拆出独立 suite-aborted），不改变 packages/ 的依赖结构或分层，L_D/L_G 无新增架构读数可采。