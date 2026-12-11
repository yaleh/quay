---
id: gap-develop-baseline-fix-20261211t0851z
title: develop 基线连续 3 次非 clean（22 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 87db2229f4615e853e7c576ec2cc74c6ac08fbed
  nonCleanSince: 2026-12-11T08:51:31.655Z
  consecutiveNonClean: 3
  ageMinutes: 22
  state: reds
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-11T08:51:31.655Z`，年龄 22 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=87db2229f4615e853e7c576ec2cc74c6ac08fbed，evaluatedAt=2026-12-11T09:13:52.787Z）：
- `plugin/test/cap-from-gate-config-budget.test.mjs::AC4 — the suite gate and the dispatch cap AGREE in the old 40-60 dead-zone (avg10=49.56 ⇒ both GO)` (files: plugin/test/cap-from-gate-config-budget.test.mjs; firstSeen 2026-12-11T07:28:03.532Z)
- `plugin/test/full-suite-runner-s02.test.mjs::AC3 — resource gate WAIT ⇒ the runner does NOT start and leaves the state file untouched` (files: plugin/test/full-suite-runner-s02.test.mjs; firstSeen 2026-12-11T07:28:03.532Z)
- `plugin/test/full-suite-runner-s10.test.mjs::AC2 negative control — a WORKTREE-scope caller is NOT let through the WAIT even when the runner passes the flag (worktree full-suite is deferrable)` (files: plugin/test/full-suite-runner-s10.test.mjs; firstSeen 2026-12-11T07:14:33.089Z)
- `plugin/test/full-suite-runner-s12.test.mjs::AC1 — 资源闸 WAIT 同样留标记（第二条「未跑就返回」分支），且标记行有界（⛔ 不是 4KB 单行）` (files: plugin/test/full-suite-runner-s12.test.mjs; firstSeen 2026-12-11T07:14:33.089Z)
- `plugin/test/suite-state-trigger.test.mjs::AC4 — the retrigger reuses the runner's resource gate: WAIT blocks the retrigger (state untouched, suite never spawns)` (files: plugin/test/suite-state-trigger.test.mjs; firstSeen 2026-12-11T07:28:03.532Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261211t0851z.md
- plugin/test/cap-from-gate-config-budget.test.mjs
- plugin/test/full-suite-runner-s02.test.mjs
- plugin/test/full-suite-runner-s10.test.mjs
- plugin/test/full-suite-runner-s12.test.mjs
- plugin/test/suite-state-trigger.test.mjs

## AC（draft）
- [ ] `node --test <上面列出的红文件>` 在 develop 上全绿 `（待本任务）`
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0` `（待外部）`

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线 `（待外部）`
