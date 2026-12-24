---
id: gap-meta-goal-criterion-runtime-carrier-root
title: Author AC-1061's missing artifact (goal-criterion-runtime-carrier-root
  test) and bind a goal criterion's `.quay/` carrier read to the root that
  produced it
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1061
---
## Finding
AC-1047's judge reports AC-1061 (draft, GOAL-926) naming plugin/test/goal-criterion-runtime-carrier-root.test.mjs, an artifact absent from every judged root with no todo/ready carrier, so a goal criterion that judges a `.quay/` runtime carrier can be green on a copy produced for a different evaluation root.

本轮读数（divergences[2].reason）= `"acceptance failed (exit 1) — UNMET: 1 of 12 artifact-naming draft AC(s) name a file absent from every judged root (/data/home/yale/work/quay | /data/home/yale/work/quay-worktrees/goal-GOAL-926 plus the draft goal own refs/heads/goal/<goal>) with no todo/ready task carrying goal_ac: AC-1061 (GOAL-926) -> plugin/test/goal-criterion-runtime-carrier-root.test.mjs"`，采于 2026-12-24T20:41:17Z，由 meta-driver 机械采集。
涉及机制关键词：`goal-criterion-runtime-carrier-root`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test --test-reporter=tap plugin/test/goal-criterion-runtime-carrier-root.test.mjs > /tmp/gcrcr.tap && [ "$(grep -c '^# Subtest:' /tmp/gcrcr.tap)" -ge 2 ] && node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1047 --json --root /data/home/yale/work/quay` ⇒ The named test exists and runs at least two discriminating arms (a carrier produced for a foreign root is not green; one produced for the criterion's own root is), and AC-1047's own judge exits 0 because the draft AC no longer names an unowned, absent artifact.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/goal-store-criterion-address.ts`
- `packages/quay/src/core/goal-store-checks.ts`
- `plugin/test/goal-criterion-runtime-carrier-root.test.mjs (new)`
- `tasks/gap-meta-goal-criterion-runtime-carrier-root.md`