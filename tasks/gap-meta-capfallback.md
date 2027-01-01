---
id: gap-meta-capfallback
title: anchor refresh deferral must honour a routine round's own declared bound
  instead of releasing on the shortest sibling
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
decideRefreshDefer takes MIN over per-item bounds (capFallback for items that declare none, and any already-expired deadline), so a 25-min meta round that declares a ~2h watchdog bound is still released at the 10-min cap — the anchor then self-refreshes, stops goal/quality/meta together, and the round is discarded mid-criteria (last two rounds not-evaluated). The function's own comment states the intent as 'wait for the latest-ending item', which is the maximum of the bounds, not the minimum.

本轮读数（drivers.meta.consecutiveFailedRounds）= `2`，采于 2027-01-01T07:50:12Z，由 meta-driver 机械采集。
涉及机制关键词：`capFallback`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `out=$(node --test --test-reporter=tap plugin/test/anchor-refresh-routine-inflight.test.mjs 2>&1) || { printf '%s\n' "$out"; exit 1; }; printf '%s' "$out" | grep -q '# Subtest: declared-routine-bound-outlasts-unbounded-sibling'` ⇒ A live routine round declaring a bound past the cap keeps the anchor deferred past that cap even while an in-flight dispatch entry declares no deadline and a sibling routine's deadline has already expired; the file's existing subtests (including no-declared-bound-releases-at-cap) stay green.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 暗轴读数（ADR-007）

- L_D archguard — cycles=0（`archguard_detect_cycles(outputScope=package)` on scope 4747cc54 "scripts (typescript)" = `plugin/scripts`，evaluated=true，maxScc=1，edgeDeletions=0，generatedAt 2027-01-01T07:59:36Z；本 diff 只改该 scope 内一个纯函数的聚合口径，零新增 import/模块/依赖边，故该读数对本 diff 逐字适用）
- L_G 该轴仍暗,理由:本任务未新增或合并任何抽象——只是把一个既有纯函数的归约方向改对（`Math.min` → `Math.max`）+ 一个测试文件，detect_duplicates 与 L_G 的重复/再造维度对本 diff 无增量。

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/anchor-refresh-routine-inflight.test.mjs`
- `tasks/gap-meta-capfallback.md`
