---
id: gap-develop-baseline-fix-20261230t0716z
title: develop 基线连续 3 次非 clean（71 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: eeea86be0e3ff48ff56f939aa2960a01afc781ea
  nonCleanSince: 2026-12-30T07:16:58.000Z
  consecutiveNonClean: 3
  ageMinutes: 71
  state: reds
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-30T07:16:58.000Z`，年龄 71 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean, ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=eeea86be0e3ff48ff56f939aa2960a01afc781ea，evaluatedAt=2026-12-30T08:28:46.228Z）：
- `plugin/test/domain-history-task-analysis.test.mjs::15b the run's declared retry policy bounds the shard, and the malformed answer is not re-asked (C2)` (files: plugin/test/domain-history-task-analysis.test.mjs; firstSeen 2026-12-30T08:03:45.658Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261230t0716z.md
- plugin/test/domain-history-task-analysis.test.mjs

## 修复内容（造件修正，不改产品代码、不改判据）
15b 的两臂（`retries:0` ⇒ 1 次调用；`retries:1` ⇒ 2 次调用）都死在**答非所问的另一条判据**上，不是重试策略：
`hostDocFor()` 造出来的 host 文档自称 `launcher: "fake"`，而 `fbd6aa361`（identity/legacy-report compat）新增了
**逐答案生产者判定** `answerProducerProblem`（`packages/quay/src/report/analyzer-execution-binding.ts:225`）——
host 报告的 launcher 与本次运行**被接受**的 launcher（`.quay/profiles.yml` 里那条路径）不一致 ⇒ 在 raw 答案码率判定
**之前**按名拒答 `PRODUCER_DRIFT`（且它属 `NON_RETRYABLE_ANALYZER_TERMINALS`，第二臂的 2 次调用因此只剩 1 次）。

修法（只动造件，最小面）：`hostDocFor(argv, rawAnswer, launcher)` 多接一个 launcher 参数，15b 两处调用分别传
`makeFakeLauncher(ws.root)` / `makeFakeLauncher(ws2.root)` 的返回值（= profiles.yml 里被接受的那个脚本，也正是真实 host
会报的 `argv[0]`）。⛔ 判定本身一行未改：它自有的一臂 `domain-history-execution-binding.test.mjs` 1e（host 答案报**另一个**
launcher ⇒ 按名失败）仍然绿，本轮实跑该文件 11/11 pass，故「拒答真的存在」仍被钉住。

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）——证据：任务树 = develop `684d7f555` + 修复 `b22428e5c`，`node --test plugin/test/domain-history-task-analysis.test.mjs` = **22 tests / 22 pass / 0 fail**（15b 由红转绿）；**反向控制**（硬规则 4 推论四）：同一文件在**未修复**的 develop `684d7f555` 上首轮实跑 = 21 pass / **1 fail**（就是 15b，读数为 `PRODUCER_DRIFT` 而非 `answer-malformed-json`）⇒ 绿不是本树自带；判定臂未削弱：`node --test plugin/test/domain-history-execution-binding.test.mjs` = 11 tests / 11 pass / 0 fail
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 dark-axis record
- L_D import-graph（develop `684d7f555` + 修复 `b22428e5c`，`plugin/scripts/import-graph-check.ts --json`）: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 (evaluated=true, files=854 edges=2847)
- L_G archguard: cycles=0 (scope `26b300e9` = `packages/quay/src`, evaluated=true, maxScc=1; snapshot generatedAt 2026-12-30T07:31:23Z)
- 说明：本 diff 只在 `plugin/test/` 里改造件，不新增/删除任何生产依赖边 —— 上面两条是**这一版树**的读数；L_G 那份快照早于 HEAD，本 diff 没有可以改变它的生产边，故未重跑 analyze。
