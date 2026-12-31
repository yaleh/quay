---
id: gap-meta-declaresrecordtimeoutms
title: Bring the spawning-criterion deadline guard into the tree that judges
  AC-1114, and declare that record's timeoutMs
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1114
---
## Finding
AC-1064 (achieved, GOAL-927) has failed for 20 consecutive rounds on one clause — GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1114 — because the guard that would refuse such a record (assertSpawningCriterionDeclaresDeadline with declaresRecordTimeoutMs/spawningTokensOf in packages/quay/src/core/goal-store-types.ts, plus its witness packages/quay/test/goal-store-timeout-budget-guard.test.mjs) exists ONLY on branch goal/GOAL-927 and is absent from develop and from this checkout, while three tasks that built it are done and AC-1114's record was never amended. Six done tasks own pieces of this problem; the missing move is landing the guard where the criteria are judged plus declaring the record's deadline. AC-1087 is red on the same family via AC-1036 in GOAL-926, so fix the predicate once, in the shared store, not per record.

本轮读数（divergences.AC-1114.handler）= `{"kind":"none","state":"absent"}`，采于 2026-12-31T06:03:57Z，由 meta-driver 机械采集。
涉及机制关键词：`declaresRecordTimeoutMs`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `bash -c 'set -u; node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs || { echo UNMET: the deadline witness is absent from this tree or red, so the write face does not refuse a spawning criterion that declares no timeoutMs; exit 1; }; node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1064 --root "$PWD"; rc=$?; if [ "$rc" -ne 0 ]; then echo UNMET: the AC-1064 detector still exits $rc, so the record it names still declares no timeoutMs; fi; exit "$rc"'` ⇒ The ported witness is green in this tree (the write face really refuses a spawning criterion with no declared timeoutMs, and its below-deadline arm still writes), and the store's own AC-1064 criterion exits 0 with missing:0 — i.e. AC-1114's record now declares a positive integer timeoutMs.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/goal-store-types.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/test/goal-store-timeout-budget-guard.test.mjs`
- `goals/AC-1114-a-gap-the-goal-driver-reads-as-spawn-eligible-must-either-ge.md`
- `tasks/gap-meta-declaresrecordtimeoutms.md`