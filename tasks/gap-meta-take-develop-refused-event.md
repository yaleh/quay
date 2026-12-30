---
id: gap-meta-take-develop-refused-event
title: AC-1115's criterion must count the debounced refusal terminal the
  producer writes every round
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1115
---
## Finding
AC-1115's inline terminal set enumerates five doc→develop event names and omits doc-develop-sync-semantic-take-develop-refused-debounced, which driver-filters.ts writes as the terminal for every debounced round, so a sustained block renders as '31 rounds with no recorded terminal' although 31 terminals exist.

本轮读数（syncHealth.semanticTakeDevelopRefusedDebounced）= `30`，采于 2026-12-30T21:56:48Z，由 meta-driver 机械采集。
涉及机制关键词：`TAKE_DEVELOP_REFUSED_EVENT`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1115` ⇒ A passing run means AC-1115's gate exits 0 in the same 200-line window where it currently fails — i.e. its terminal vocabulary recognizes the debounced refusal terminal, so 31 begins close against 1 resolved + 30 debounced refusals instead of against 1.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1115-every-semantic-doc-develop-round-in-the-carrier-must-record.md`
- `tasks/gap-meta-take-develop-refused-event.md`