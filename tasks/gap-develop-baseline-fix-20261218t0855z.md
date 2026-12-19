---
id: gap-develop-baseline-fix-20261218t0855z
title: develop 基线连续 2 次非 clean（1857 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 8797dbdd62803551244f4d035e9571a7eb598425
  nonCleanSince: 2026-12-18T08:55:05.000Z
  consecutiveNonClean: 2
  ageMinutes: 1857
  state: reds
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-18T08:55:05.000Z`，年龄 1857 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=8797dbdd62803551244f4d035e9571a7eb598425，evaluatedAt=2026-12-19T15:52:09.129Z）：
- `plugin/test/worker-driver-resident-s07.test.mjs::gap-conflict-mechanical-resolver-not-wired AC2 (负臂, 逐字计数 0) — the machine-decidable hand-run instructions are gone; the JUDGING rules survive` (files: plugin/test/worker-driver-resident-s07.test.mjs; firstSeen 2026-12-19T15:52:09.129Z)
- `plugin/test/worker-driver-resident-s07.test.mjs::gap-fan-in-continue-resolution-dual-copy-and-ff-not-fast-forward — AC1/AC2/AC3/AC4 (能取假): buildContinueWorkerPrompt teaches dual-copy byte-identical sync / ff re-merge / modify-delete deletion-side` (files: plugin/test/worker-driver-resident-s07.test.mjs; firstSeen 2026-12-19T15:52:09.129Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261218t0855z.md
- plugin/test/worker-driver-resident-s07.test.mjs

## AC（draft）
- [ ] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）
