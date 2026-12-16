---
id: gap-develop-baseline-fix-20261216t1019z
title: develop 基线连续 2 次非 clean（89 分钟，not-evaluated）—— 修基线，别让 baseline-red-exempt
  继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 09a51fa74a1d9663e7728c20afb683a705494c9b
  nonCleanSince: 2026-12-16T10:19:50.000Z
  consecutiveNonClean: 2
  ageMinutes: 89
  state: not-evaluated
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-16T10:19:50.000Z`，年龄 89 分钟；state=not-evaluated (no-observation-on-green-round: no-observation-on-green-round)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=09a51fa74a1d9663e7728c20afb683a705494c9b，evaluatedAt=2026-12-16T11:49:25.000Z）：
- `packages/quay/test/gap-git-graph-adopt-git-column-algorithm-and-decorate-labels.test.mjs::AC6: the top row (smallest y) is the newest commit in the production ref scope` (files: packages/quay/test/gap-git-graph-adopt-git-column-algorithm-and-decorate-labels.test.mjs; firstSeen 2026-12-16T11:04:43.996Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录）
**根因 = AC6 的预言机问错了问题，不是产品缺陷。** 生产读路的排序是 `--topo-order`（`observation.ts:1901`），而 AC6 的对照读的是 `git log <window> -1`，即 git 的**默认 commit-date 序**。两者只在「窗口里没有『父不早于子』的提交」时重合；一旦某个 merge 与它合并的那个 tip 落在**同一秒**（本仓 loop 的常态：driver 在同一秒内先提交 tip 再合 merge），date 序可以先把**父**吐出来，拓扑序必须先把**子**吐出来 ⇒ 假红。

**实测复现（真实对象，不是构造夹具，2026-12-16 11:56Z）**：
- 失败读数取自 `.quay/fan-in-suite-gap-quay-semantic-section-contract-cache~wk-prod-anchor~baseline-1797419035798-e21224.log:2470-2471`：`actual 9362e83e…`（旧 rows[0]）vs `expected 8d68b432…`（旧预言机）。
- 两个提交 `ct=1797418162`（同一秒）；`8d68b432` 是 merge `9362e83e` 的第一父。
- `git log 8d68b43 9362e83 -1` ⇒ `8d68b432`（父在前 = 假红那一侧）；同一命令加 `--topo-order` ⇒ `9362e83e`（子在前）。

**修法**（只动测试，`packages/quay/test/gap-git-graph-adopt-git-column-algorithm-and-decorate-labels.test.mjs`）：
- AC6 的预言机改成**生产同一条走法** `git log <window> --topo-order -n 1`（列 A）；
- 另加一条**序无关**的语义判据（列 B）：`rows[0]` 必须是窗口内的 tip（窗口内没有提交把它列为父），且没有任何 tip 的 committer 时间比它更新（允许同秒并列——上例正是并列）。

**负控制（⛔ 一份不可能取假的判据不是测量）**：
- 变异 `layout.rows.reverse()` ⇒ AC6 红，判词 `rows[0] (smallest y) is the first commit of production's --topo-order walk`（改回后与修复版逐字节一致）。
- 两列活性的读数：真 rows[0] `armA=true / armB{isTip=true, ct=1797421844, newestTipTs=1797421844}`；故意取 rows[1] `armA=false / armB{isTip=false}`。
- 诚实边界（硬规则 4）：今天的 argv 下（B）不可能在（A）通过时失败——那是 git 自身拓扑序的保证，⛔ 不把两列说成两次独立测量；写在测试注释里。

**未修的部分**：`not-evaluated` 的成因（绿轮结构上没有 baseline-red 观测，`gap-develop-red-set-honest-not-evaluated-on-green-round` 的刻意设计）⛔ 未改——把「没测量」伪造成「clean」正是该任务消灭的折叠。故 AC2 / DoD 留给修复提交之后的真实求值。

## Touches
- tasks/gap-develop-baseline-fix-20261216t1019z.md
- packages/quay/test/gap-git-graph-adopt-git-column-algorithm-and-decorate-labels.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 暗轴
该轴仍暗,理由:本任务只改一个测试文件的对拍预言机（默认 commit-date 序 → 与生产同一条 --topo-order 走法，并补一条序无关的 tip 判据），未新增或删除任何模块依赖边，无新增暗轴读数。
