---
id: gap-meta-routineroundinflightrecord
title: Give the in-flight routine record its own bound so the anchor's refresh
  deferral can outlast one routine round
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The routine in-flight record carries no declared bound, so decideRefreshDefer's routine axis can only release at the flat anchor.refresh_defer_max_ms (600000ms) — shorter than a meta round — and the round is cut at during-criteria before the filing/decisions phases run (reading: drivers.meta.consecutiveFailedRounds=4, lastRoundOutcome=not-evaluated; the round record behind it carries value.stop.by=anchor-kind-stop:self-refresh). Fix by carrying the routine's resolved watchdog bound into the record and taking min(cap, bound), exactly as the dispatch axis already does with timeoutDeadlineMs — not by raising the literal.

本轮读数（drivers.meta.consecutiveFailedRounds）= `4`，采于 2026-12-30T02:48:53Z，由 meta-driver 机械采集。
涉及机制关键词：`RoutineRoundInflightRecord`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `out=$(node --test --test-reporter=tap plugin/test/anchor-refresh-routine-inflight.test.mjs 2>&1) || { printf '%s\n' "$out"; exit 1; }; printf '%s' "$out" | grep -q '# Subtest: routine-declared-bound-defers-past-cap' && printf '%s' "$out" | grep -q '# Subtest: no-declared-bound-releases-at-cap'` ⇒ plugin/test/anchor-refresh-routine-inflight.test.mjs gains two subtests named exactly `routine-declared-bound-defers-past-cap` (a routine round declaring a bound longer than the flat cap stays deferred past that cap) and `no-declared-bound-releases-at-cap` (a routine round declaring none still releases at the flat cap — today's behaviour preserved, so the judge can still take a false value); both pass.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-shared.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/anchor-refresh-routine-inflight.test.mjs`
- `tasks/gap-meta-routineroundinflightrecord.md`