---
id: gap-meta-take-develop-refused-debounced-event
title: Make AC-1115's criterion read the writer's full terminal set, including
  the debounced per-round refusal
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
goals/AC-1115's criterion counts terminals from a 5-name set that omits doc-develop-sync-semantic-take-develop-refused-debounced, which the writer emits as the per-round terminal for every debounced refusal round, so 31 attributable rounds score as unattributed and the AC stays red for an instrument reason.

本轮读数（syncHealth.semanticTakeDevelopRefusedDebounced）= `31`，采于 2026-12-30T21:02:58Z，由 meta-driver 机械采集。
涉及机制关键词：`TAKE_DEVELOP_REFUSED_DEBOUNCED_EVENT`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1115 --store --dry-run` ⇒ AC-1115's own gate exits 0 against the live sync carrier: every semantic begin in the last 200 carrier lines has a recorded terminal once the debounced refusal terminal is counted, and it still exits 1 if any round loses its terminal.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1115-every-semantic-doc-develop-round-in-the-carrier-must-record.md`
- `tasks/gap-meta-take-develop-refused-debounced-event.md`