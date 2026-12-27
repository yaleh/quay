---
id: gap-meta-rundraft-pass-cherry-pick-to-develop
title: draft-commitment reading pass 只在 goal/GOAL-926：在 develop 上 cherry-pick
  b5db521e1 并让生产轮真的写出读数（AC-1051 交付半）
status: needs-human
labels:
  - gap
  - delivery
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
goal_ac: AC-1051
---
**type:** proposal

## Proposal

GOAL-926 的 draft-commitment reading pass 已实现并测试绿，但只存在于 `goal/GOAL-926` / `task/gap-meta-rundraftcommitmentreadingpass`：提交 `b5db521e1`（单 commit，`plugin/scripts/goal-driver.ts` +211 行）未进 develop/主检出，生产 goal-driver 因此从不写 `.quay/goal-draft-commitment-reading.json`，AC-1051 连续 12 轮 exit 1。本任务在 develop 上 cherry-pick 该单 commit 并正常落地；⛔ 不 merge 整条 goal 分支，⛔ 不改任何 AC/阈值，⛔ 不手写读数。

## AC

- [ ] AC1｜在从 develop 分出的任务分支上 `git cherry-pick -x b5db521e1`；冲突按上下文解；落地后 `git show develop:plugin/scripts/goal-driver.ts | grep -c runDraftCommitmentReadingPass` ≥1，且 `git diff b5db521e1` 的内容等价（贴新 commit sha、diff stat 与 grep 计数）。原 sha 不会成为 develop 的祖先，判据按内容而非祖先。
- [ ] AC2｜落地提交只含 `plugin/scripts/goal-driver.ts`（或该 commit 自带的测试文件，如存在）；`git show --stat` 贴出；未改 goals/、未改 AC/阈值、未 merge goal 分支。
- [ ] AC3｜主检出同步 develop 后，下一条跑满的 goal 轮落 `.quay/goal-draft-commitment-reading.json`（`generatedAt` 可解析、`evaluated:true`）；若该轮被截断，贴截断读数并等下一轮；⛔ 不手写。

## DoD

真实落地 = develop 与主检出的 goal-driver 都含 `runDraftCommitmentReadingPass`，且生产轮真的写出 evaluated:true 的读数；cherry-pick 只带这一处机制，未把整条 goal 分支带入。

## Touches

- plugin/scripts/goal-driver.ts
- tasks/gap-meta-rundraft-pass-cherry-pick-to-develop.md

## Needs-Human

**执行 2026-12-27T05:45:57.293Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC1｜在从 develop 分出的任务分支上 `git cherry-pick -x b5db521e1`；冲突按上下文解；落地后 `git show develop:plugin/scripts/goal-driver.ts | grep -c runDraftCommitmentReadingPass` ≥1，且 `git diff b5db521e1` 的内容等价（贴新 commit sha、diff stat 与 grep 计数）。原 sha 不会成为 develop 的祖先，判据按内容而非祖先。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
