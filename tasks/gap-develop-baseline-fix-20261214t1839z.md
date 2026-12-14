---
id: gap-develop-baseline-fix-20261214t1839z
title: develop 基线连续 2 次非 clean（61 分钟，not-evaluated）—— 修基线，别让 baseline-red-exempt
  继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 4f998ca8322b5cd1b5952df4bc9929be49046137
  nonCleanSince: 2026-12-14T18:39:13.139Z
  consecutiveNonClean: 2
  ageMinutes: 61
  state: not-evaluated
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-14T18:39:13.139Z`，年龄 61 分钟；state=not-evaluated (task-side-signatures-unevaluable: no runnable failing-file set: failing-lines-unattributable-to-files)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=4f998ca8322b5cd1b5952df4bc9929be49046137，evaluatedAt=2026-12-14T19:40:47.128Z）：
- (载体里没有已记录的红文件：本轮是 `not-evaluated`，基线评估本身没跑成)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261214t1839z.md

## AC（draft）
- [ ] `node --test <上面列出的红文件>` 在 develop 上全绿 `（待本任务）`
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0` `（待外部）`

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线 `（待外部）`

## Blocker

**2026-12-14T21:32:31.935Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-develop-baseline-fix-20261214t1839z.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (plugin/scripts/measure-suite-reporter.mjs plugin/scripts/suite-scheduler.ts plugin/scripts/worker-fan-in.ts plugin/test/measure-suite-reporter.test.mjs plugin/test/suite-scheduler.test.mjs plugin/test/worker-fan-in-baseline-red.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 6f07c166b0e1a668ec38a965beaed1007746e02d observed e35a0bec81a1e005a94275447b7da218f57259b1. The pre-landing checks verified d0bd5068d2c9346a4fbf48f18529b87a206073a5 on base 6f07c166b0e1a668ec38a965beaed1007746e02d; develop is now e35a0bec81a1e005a94275447b7da218f57259b1. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate d0bd5068d2c9346a4fbf48f18529b87a206073a5 was verified on base 6f07c166b0e1a668ec38a965beaed1007746e02d; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
