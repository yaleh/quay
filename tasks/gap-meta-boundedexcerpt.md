---
id: gap-meta-boundedexcerpt
title: A failing criterion's own cause is deleted by the 500-char head-keep
  whenever its stderr begins with a Node framework warning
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
`boundedExcerpt` keeps the HEAD of a failing criterion's stderr under a 500-char cap, but a `node --experimental-strip-types` criterion emits a ~430-char MODULE_TYPELESS_PACKAGE_JSON/experimental warning first, so the warning consumes the whole budget and the criterion's own UNMET/crash cause is replaced by a truncation marker — this round's AC-1021 reason shows only the warning, making UNMET-vs-crash undecidable.

本轮读数（criteria.19.reason）= `"acceptance failed (exit 1) — (node:2555024) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay/plugin/scripts/coldstart-carrier-routine.ts is not specified and it doesn't parse as CommonJS. Reparsing as ES module because module syntax was detected. This incurs a performance overhead. To eliminate this warning, add \"type\": \"module\" to /data/home/yale/work/quay/package.json. (Use `node --trace-warnings ...` to show whe … [truncated, 708 chars of stderr omitted]"`，采于 2026-12-20T07:13:18Z，由 meta-driver 机械采集。
涉及机制关键词：`boundedExcerpt`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types --input-type=module -e "import { withFailureOutput } from './packages/quay/src/core/acceptance-runner.ts'; const w='(node:4242) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///repo/plugin/scripts/x.ts is not specified and it does not parse as CommonJS. Reparsing as ES module because module syntax was detected. This incurs a performance overhead. To eliminate this warning, add type-module to package.json. '; const r=withFailureOutput('acceptance failed (exit 1)',{stdout:'',stderr:w.repeat(3)+'UNMET: CAUSE-TOKEN'}); if(r.indexOf('CAUSE-TOKEN')<0){console.error('reason kept only the framework warning: '+r);process.exit(1)} process.exit(0)"` ⇒ exit 0 = a failing criterion's own stderr cause survives the reason cap even when Node framework warnings fill the head; exit 1 = the cause is still deleted behind the warning (current behaviour).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/test/acceptance.test.mjs`
- `tasks/gap-meta-boundedexcerpt.md`