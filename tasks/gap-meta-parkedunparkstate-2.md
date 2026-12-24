---
id: gap-meta-parkedunparkstate-2
title: Re-land the unpark falsifiability arm so production stops reporting a
  still-parked assertion as unpark-passed
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-1060's fix (commit dfd994d34, +95 lines in the unpark judge and +65 test lines) exists only on goal/GOAL-926 — not an ancestor of develop or of the author checkout production runs — while its carrier task is already done, so the running code still returns `unpark-passed` from exit 0 alone and the production parking carrier keeps listing gap-meta-rundraftcommitmentreadingpass as unpark-passed off a command that asserts 'still-parked'.

本轮读数（parking.parked.entries）= `[{"id":"gap-meta-rundraftcommitmentreadingpass","status":"needs-human","state":"unpark-passed","command":"grep -q '^\\*\\*PARKED\\*\\*' tasks/gap-meta-rundraftcommitmentreadingpass.md && echo still-parked","expectedOutput":null,"exitCode":0,"output":"still-parked\n\n","note":"unpark check PASSES today (exit 0) but the task is still PARKED"}]`，采于 2026-12-24T21:48:56Z，由 meta-driver 机械采集。
⚠️ 机制词 `ParkedUnparkState` 命中【已完成】任务：gap-ac1060-unpark-passed-must-survive-marker-removal.md[done]、gap-meta-parkedunparkstate.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types --test plugin/test/needs-human-parking-recheck.test.mjs && node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1060` ⇒ Both arms exit 0: the unpark judge's own tests pass on the marker-removal direction, and AC-1060's criterion — which re-runs every reported unpark-passed command on a copy with the PARKED marker stripped — passes against a freshly written production carrier.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/needs-human-parking-recheck.ts`
- `plugin/test/needs-human-parking-recheck.test.mjs`
- `tasks/gap-meta-parkedunparkstate-2.md`