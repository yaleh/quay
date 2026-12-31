---
id: gap-develop-baseline-fix-20261231t1655z
title: develop 基线连续 2 次非 clean（63 分钟，not-evaluated）—— 修基线，别让 baseline-red-exempt
  继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 536d8480cc8418b5e41bafd229b549c1499cf0ac
  nonCleanSince: 2026-12-31T16:55:20.000Z
  consecutiveNonClean: 2
  ageMinutes: 63
  state: not-evaluated
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-31T16:55:20.000Z`，年龄 63 分钟；state=not-evaluated (no-observation-on-green-round: no-observation-on-green-round)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=536d8480cc8418b5e41bafd229b549c1499cf0ac，evaluatedAt=2026-12-31T17:59:12.000Z）：
- `packages/quay/test/goal-store.test.mjs::能力闸 AC8(生产面) — 本仓库真 goals 树零误报：这把闸不是无差别拒绝` (files: packages/quay/test/goal-store.test.mjs; firstSeen 2026-12-31T17:26:32.605Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261231t1655z.md
- packages/quay/test/goal-store.test.mjs

## 诊断（本轮实测：这条红是**真阳性**，且已在 develop 上自愈）

1. **红不是 flake，也不是断言写错。** 触发它的是 `AC-1122`（GOAL-933）：其 `statusLog` 记 `2026-12-31T15:30:06.701Z draft→active（goal-driver, triage: activate）`，而它点名的载体 `scripts/analysis/goal-exit-closure.mjs` 在那一刻的运行树上并不存在（`git log develop --diff-filter=A -- scripts/analysis/goal-exit-closure.mjs` = `cacda5872`；develop 的第一父线上**确有更晚的提交仍缺这个文件**，故"哪一次合并是拐点"我不下结论 —— 需要的是下面两个读数）。AC-1122 直到 `17:55:21.691Z` 才转 `achieved`。
2. **生产上这条拒绝是真的。** `criterion-capability.ts` 的能力闸在 spawn 之前判定：判据里**执行**的载体路径在该判据的 cwd 下解析不出来 ⇒ `uncertifiable-executed-artifact`（`capability: not-evaluated`），`goal gate` 与 I5 sweep 都不 spawn。所以那 70 分钟里 GOAL-933 的这条 AC 推不动 —— AC8(生产面) 报的正是这件事，`detail` 逐字为 `scripts/analysis/goal-exit-closure.mjs`。
3. **现在这棵树上它归零了。** 当前树跑 AC8(生产面)：`fileCount` 512、`flagged: []`（0 条判据被判为非只读）。

**反向控制**（硬规则 4 推论四 —— 绿必须能取假）：`git archive 3dd17f23e` 解到临时目录（该树：`goals/AC-1122-*.md` 仍是 `status: active`，`scripts/analysis/goal-exit-closure.mjs` 不在树里），重跑同一条测试 ⇒ **红**，失败体与 `.quay/develop-red-set.json` 的 `reds[0]` 逐字同形（同一 `file`、`rule=uncertifiable-executed-artifact`、同一 `detail`）；同一命令在当前树上绿。⇒ 绿是"载体落地"带来的，不是断言本来就不会红。

## 本任务的交付

1. **读数**：develop 上该文件全绿（见 AC1 的证据），且与本任务修复合流后复跑仍绿。
2. **反向锁**（唯一代码改动，只动造件、不削判定）：AC8 生产面的 fixture 原本只有 `achieved`（报红）与 `draft`（豁免）两臂，**缺 `active`** —— 而 `active` 正是这次红发生时 AC-1122 所处的状态，也是有人想"消掉这条红"时最容易被顺手放宽进去的一格。本任务补第三臂 `AC-974-active-absent`（同一条 fold、同一造件形状），把「豁免止于 draft，`active` 与 `achieved` 同侧」钉住。
   该臂的反向控制：把 `scanGoalsTreeCapabilityRefusals` 的豁免临时改成 `status === "draft" || status === "active"` ⇒ 新臂立即红（`active AC 的未交付载体必须仍被 reported（豁免止于 draft）`），还原后复绿。
3. ⛔ **未动** `.quay/develop-red-set.json`（那是 driver 的写面）：红集里那条已自愈的条目**不能由执行者手删** —— 移除路径要求"该红的文件在本轮基线重跑里真的跑过并通过"（`maintainDevelopRedSet` ①），而一条自愈的红永远不会再进入下一轮的 A/B 重跑集合，因此它只能被一次**真实的红轮观测 develop** 顺带 retire。这正是 AC2/DoD 标「待外部」的成因，本轮没有该读数，故不勾。

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）——证据：`node --test packages/quay/test/goal-store.test.mjs` 在 develop `1078d2cdb` + 本任务修复 `3b1a7abba`（并经 develop 两次 `--no-edit` 合并：`fbaf9c059` / `88349a5d9`）的树上 = **107 tests / 107 pass / 0 fail**；其中 AC8(生产面) 的实跑扫描 `flagged: []`。同一棵树上的 scoped 门 `scripts/test.sh --for-task gap-develop-baseline-fix-20261231t1655z --allow-thin` = exit 0（107 pass / 0 fail），`worker-driver --verify-run` = `classification: "green"`、`mustFix: []`。反向控制：同一条测试在 `3dd17f23e`（AC-1122 仍 active、载体不在树上）上失败，失败体与红集 `reds[0]` 逐字同形 ⇒ 绿可取假。断言未削弱：新增的 active 臂由变异测试证明会红（把豁免放宽到 `active` ⇒ 立即失败）。
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## ADR-007 dark-axis record
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 (files=878 edges=2923, evaluated=true; `plugin/scripts/import-graph-check.ts --json`)
- L_G archguard: cycles=0 maxScc=1 (scope `26b300e9` = `packages/quay/src`, evaluated=true, package 粒度)。该快照 generatedAt 2026-12-31T15:48:52Z 早于本 diff；本 diff 只动 `packages/quay/test/goal-store.test.mjs`（不在该 scope 内、不新增任何生产依赖边），故未重跑 analyze。
