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

## AC（draft）
- [ ] `node --test plugin/test/driver-watch-scope.test.mjs` ⇒ exit 0 — the test builds a temp source tree whose kind entry imports a module that is not in any hand-written list, advances that module's mtime past the watch baseline, and asserts the self-refresh watch reports stale (today it reports fresh, so the test fails).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/driver-watch-scope.test.mjs`
- `tasks/gap-meta-watchedmax.md`