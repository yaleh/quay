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

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import { withFailureOutput } from './packages/quay/src/core/acceptance-runner.ts'; const w='(node:4242) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///repo/plugin/scripts/x.ts is not specified and it does not parse as CommonJS. Reparsing as ES module because module syntax was detected. This incurs a performance overhead. To eliminate this warning, add type-module to package.json. '; const r=withFailureOutput('acceptance failed (exit 1)',{stdout:'',stderr:w.repeat(3)+'UNMET: CAUSE-TOKEN'}); if(r.indexOf('CAUSE-TOKEN')<0){console.error('reason kept only the framework warning: '+r);process.exit(1)} process.exit(0)"` ⇒ exit 0 = a failing criterion's own stderr cause survives the reason cap even when Node framework warnings fill the head; exit 1 = the cause is still deleted behind the warning (current behaviour).

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 红先行（修前、worktree 未改动树上的同一条 AC 命令）：exit 1，reason 尾部为 `… [truncated, 939 chars of stderr omitted]` 且不含 `CAUSE-TOKEN` —— 预算被 warning preamble 吃光，正是 Finding 描述的机制。
- 修后（同一命令）：exit 0 —— reason 同时含 `UNMET: CAUSE-TOKEN` 与 `[truncated,` 标记，长度 ≤ `FAILURE_REASON_MAX_CHARS`=500。
- 新增测试 `packages/quay/test/acceptance.test.mjs` 的 A3 组，5/5 通过：尾因臂（warning×3 + `UNMET: CAUSE-TOKEN`）、头因臂（`UNMET: FRONT-CAUSE` + 噪声尾）、前缀逐字+整条上限、stdout tail 摘要、空输出显式命名。
- 判据可取假（变异实测，非声明）：实现退回 HEAD-only ⇒ `A3 [AC-1021]` ✖（4 pass/1 fail）；stderr 改为 tail-only ⇒ `A3 [AC-1021 counter-arm]` ✖（4 pass/1 fail）；恢复 both 后 5/5。
- 修的是 `boundedExcerpt` 本身（`withFailureOutput` 的唯一裁剪点），未新建并行 filter；stdout 仍 tail-only 不变。两端保留的理由：`flattenOutput` 在裁剪前已把换行压平，按行剔除 Node 警告已不可能，而按正则维护警告词表会随 Node 新警告漂移。

## 暗轴（ADR-007）
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, files=742, edges=2371, kernelChecked=true（PASS；本改动只改函数体内的工期选择，未新增/删除 import 边，L_D 结构不变）

## Touches
- `packages/quay/src/core/acceptance-runner.ts`
- `packages/quay/test/acceptance.test.mjs`
- `tasks/gap-meta-boundedexcerpt.md`