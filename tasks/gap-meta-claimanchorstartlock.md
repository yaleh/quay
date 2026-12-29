---
id: gap-meta-claimanchorstartlock
title: "Anchor start guard wedges restarts: a stale start-lock under a takeover
  storm is never claimed, and all six kinds stay dark"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`drivers.meta` read running=false with staleSecs=13062 while promotion/worker/outer/quality read 12-60s. `.quay/anchor.log` shows the previous anchor (pid 1372604) gone with `NO exit record`, and between its last meta round (11:41Z) and the next successful anchor start (14:31:30Z) every replacement start logged `another anchor is racing for this root (lock .quay/anchor-start.lock, me=<pid>) — REFUSING to start (double-dispatch guard)`. That wording is emitted only when `claimAnchorStartLock` returns reason != `held` (i.e. `contended`: the stale lock was cleared but the single retry re-lost the race), which contradicts the function's own contract — 'a stale lock left by a crashed starter is stolen once its holder is dead, so it can never wedge a restart'. Under a takeover/restart storm the retry-once steal is a livelock, and while it lasts no kind runs — including the meta layer that is supposed to notice.

本轮读数（drivers.meta.staleSecs）= `13062`，采于 2026-12-29T14:58:26Z，由 meta-driver 机械采集。
涉及机制关键词：`claimAnchorStartLock`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test --test-reporter=tap plugin/test/driver-anchor-start-lock.test.mjs 2>&1 | grep -qE '^ok [0-9]+ - .*stale-lock contention'` ⇒ A new TAP-passing case named for stalelock contention proves the behaviour: with N>1 concurrent starters against a lock whose recorded holder pid is dead, exactly one claims (ok:true), no starter ends in reason `contended`, and the winner's pid is the one recorded in the lock file — so a dead-holder lock can no longer wedge a restart even when starters race.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/driver-anchor-start-lock.test.mjs`
- `tasks/gap-meta-claimanchorstartlock.md`