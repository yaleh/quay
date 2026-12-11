---
id: gap-meta-watchedmax
title: resident anchor never self-refreshes on a fix to a module a kind's loop IMPORTS
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`watchedSourceFiles()` in driver-runtime.ts watches only the kind entry file + six hand-listed SHARED_SOURCE_FILES; `needs-human-parking-recheck.ts` is imported by promotion-driver.ts but is on neither list, so the 2026-12-11T20:29Z fix did not advance the watch (`sourceChangedSince('promotion', hostStartedAt)` = false), the anchor (started 18:51Z) kept its pre-fix module graph, and its per-round carrier still reports the pre-fix `no-registered-judge` verdict for exactly the family the fix registered.

本轮读数（parking.needsHuman.counts）= `{"parking-reason-stale":1,"still-blocked":0,"no-registered-judge":5,"not-evaluated":3}`，采于 2026-12-11T20:54:14Z，由 meta-driver 机械采集。
涉及机制关键词：`watchedMax`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/driver-watch-scope.test.mjs` ⇒ exit 0 — the test builds a temp source tree whose kind entry imports a module that is not in any hand-written list, advances that module's mtime past the watch baseline, and asserts the self-refresh watch reports stale (today it reports fresh, so the test fails).

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- AC 实跑：`node --test plugin/test/driver-watch-scope.test.mjs` ⇒ exit 0（tests 3 / pass 3 / fail 0）。
- 取假：把 `watchedMax` 改回 `watchedSourceFiles(kind)`（即关掉全新的闭包扩展）⇒ 同一条命令 tests 3 / pass 1 / fail 2（AC 臂 + 传递臂红），基线臂与边界臂仍绿 ⇒ 判据不是恒真。
- 生产读数（本仓源码）：`watchedSourceFiles("promotion", <repo>/plugin/scripts)` 的 import 闭包 = 182 个文件，含 `needs-human-parking-recheck.ts`（修复前它不在任何手写清单里 ⇒ 修复不推进 watch）。
- 修的是既有机制：`watchedSourceFiles` / `watchedMax` 仍被 supervisor 与 anchor 的同一处调用，只是作用域由「手写种子」扩为「种子 + 相对 import 传递闭包」；未新增并行 watch/重启机制。
- 同源散文修正：`quality-gate-driver.ts` 四处「routine module is not watched」的注释随作用域一起更正（硬规则 5b：一处修好 ≠ 只在那一处）。

该轴仍暗,理由:本轮只改 driver watch 的作用域解析（种子 + import 传递闭包），未新增跨包依赖边界，也未跑 archguard，故本轮没有 L_D/L_G 的数字读数。

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/driver-watch-scope.test.mjs`
- `tasks/gap-meta-watchedmax.md`