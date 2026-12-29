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

实现后的根因（比立案时的假说多一条，两条都在 `claimAnchorStartLock` 里）：
1. **torn read**：`openSync(wx)` 与 `writeSync(<pid>)` 不是一个原子步 ⇒ 并发 starter 读到「名字已在、内容还空」的中间态，判成「无主」并 `rm` 掉赢家的锁；
2. **retry-once livelock**：`清掉 + 只重试一次` 只在「清掉的正是你判死的那一份」时成立；N 个 starter 同时抢时，每次清掉之后紧接着就是别人的 create，唯一那次重试必输 ⇒ 返回 `contended`，读起来与「有活着的 anchor 在跑」同形，而实际上没有。

## Acceptance Criteria
- [x] `node --test --test-reporter=tap plugin/test/driver-anchor-start-lock.test.mjs 2>&1 | grep -qE '^ok [0-9]+ - .*stale-lock contention'` ⇒ A new TAP-passing case named for stalelock contention proves the behaviour: with N>1 concurrent starters against a lock whose recorded holder pid is dead, exactly one claims (ok:true), no starter ends in reason `contended`, and the winner's pid is the one recorded in the lock file — so a dead-holder lock can no longer wedge a restart even when starters race.

  （实跑：exit 0，命中的是 `ok 4 - stale-lock contention — N concurrent starters against a DEAD holder's lock: …`；负控制见 DoD 第 1 条。）

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）

  负控制实跑（同一测试文件、同一命令，仅把 `plugin/scripts/driver-anchor.ts` 换回旧实现，跑完 `git apply` 还原）：`not ok 4 - stale-lock contention …` + `exactly ONE starter may claim a dead holder's lock — got 2 (20002,20001)` ⇒ 判据在改坏实现时确实红，且红的是「两个赢家」这条真实缺陷（旧实现下 AC 命令 exit 1）。

- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

  修的就是 `claimAnchorStartLock` 本身（同一个锁文件 `.quay/anchor-start.lock`、同一份「唯一赢家 + 落选者点名」契约、无新文件、无并行机制）：pid 随名字原子落下（临时文件 + `link(2)`）；stale 锁用一次原子 `rename(2)` 偷走并核对「移走的正是判死的那个对象（inode + 内容）」，不符则放回而不是删除；轮次上界由 2 改为有界 64（`QUAY_ANCHOR_START_LOCK_ATTEMPTS`），每轮要么赢、要么点名一个**活着**的 holder。拒绝启动的日志同时分因（`reason=held|contended|unwritable`），不再把三种成因压成同一句 `is racing for`。

## ADR-007 轴记录
- 该轴仍暗,理由:本次只改 `driver-anchor.ts` 一个函数的内部（只用本文件已 import 的 `fs` 的 link/rename 原语），零新增 import、零新模块，L_D/L_G 的边集与模块集均不变；本 worktree 无 archguard 索引可出数

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/test/driver-anchor-start-lock.test.mjs`
- `plugin/test/writestate-single-implementation.test.mjs`
- `tasks/gap-meta-claimanchorstartlock.md`

## Blocker

**2026-12-29T16:24:47.932Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: plugin/scripts/driver-anchor.ts: renameSync count 1 ≠ allowance 0 — an inline tmp+rename appearing here is a SECOND implementation of writeJsonAtomic [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/writestate-single-implementation.test.mjs,plugin/test/writestate-single-implementation.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：4576a2bd-feb4-44f8-8c37-d578f9ed1972

**2026-12-30 — 该 red 已按其自身的机制解决（非绕过）**：`writestate-single-implementation.test.mjs` 的 per-file 字面量表本就为「不是 JSON 状态写的 rename」设了一条具名 `allowWhy` 维（`task-semantic-lock` 的 stale-lock CAS 是同一形状的先例）。本任务的 `renameSync` 是 start-lock 的 **CAS 偷锁**（rename 到私有 tombstone + 核对 inode/pid + 不符则 `link` 放回），与 `writeJsonAtomic` 语义相反：值写会覆盖掉竞速 starter 刚建立的锁。故 `driver-anchor.ts` 条目改为 `renameAllowance: 1` 并附 allowWhy（`delegates` 读数仍然钉住它的 JSON 状态写走 kernel）；正/负控制未动，表仍是字面量。
