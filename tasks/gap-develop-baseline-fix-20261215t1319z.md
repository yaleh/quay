---
id: gap-develop-baseline-fix-20261215t1319z
title: develop 基线连续 3 次非 clean（94 分钟，reds）—— 修基线，别让 baseline-red-exempt 继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: 3a893c3238b9ab19dcd783eb6db577915181abe1
  nonCleanSince: 2026-12-15T13:19:33.000Z
  consecutiveNonClean: 3
  ageMinutes: 94
  state: reds
---
## Finding
develop 基线已经连续 **3** 次求值非 clean（起点 `2026-12-15T13:19:33.000Z`，年龄 94 分钟；state=reds）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：consecutiveNonClean, ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=3a893c3238b9ab19dcd783eb6db577915181abe1，evaluatedAt=2026-12-15T14:54:20.316Z）：
- `plugin/test/goal-outcome-contradicted-achieved.test.mjs::(d) the shipped criteria DECIDE the reading: the refuted achieved AC is named, the passing one is not` (files: plugin/test/goal-outcome-contradicted-achieved.test.mjs; firstSeen 2026-12-15T14:07:52.478Z)
- `plugin/test/goal-outcome-contradicted-achieved.test.mjs::(d2) the measured reading composes into the goal-level conclusion AC-987 reads` (files: plugin/test/goal-outcome-contradicted-achieved.test.mjs; firstSeen 2026-12-15T14:07:52.478Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## 根因与修复（worker 落地记录，2026-12-15）

请求动作的**第一臂有对象，且对象已经绿**；第二臂（修评估）没有缺陷可修 —— 载体这一轮的 `reasonKind` 是
`no-observation-on-green-round`，那是**设计使然**（绿轮结构上从不进 baseline-red A/B），而「绿轮仍带已知红
⇒ 仍越线」这条陈旧红臂是 `gap-develop-baseline-fix-20261215t0822z` **故意保留**的。故本任务 = 重测那两条被
记录的红 + 把它变成可复查的落痕。

**因果链（三条直接量，不是一个解释）：**

1. **红是真的**：载体记录的 develop `3a893c3238b9` 里 `plugin/scripts/throughput-ab.ts` **没有**
   `CONTRADICTED_ACHIEVED_FIELD` 这条结构性排除
   （`git show 3a893c3238b9:plugin/scripts/throughput-ab.ts | grep -c CONTRADICTED_ACHIEVED_FIELD` ⇒ 0）。
2. **它正是红的原因（可证伪的负控）**：在本 worktree（= develop `eaa3c68e0`，其余零改动）里把
   `selectContradictedAchievedCandidates` 的**那一行** filter 删掉后重跑红文件 ⇒ exit 1、`# pass 5 / # fail 3`，
   失败的正是载体点名的那两条**加上** `(c)`
   （`not ok 4 - (c) candidates = achieved ∧ GOAL-918 ∧ criterion decided by THIS carrier's guardrail block`、
   `not ok 5 - (d) …`、`not ok 6 - (d2) …`）。删掉那一行已 `git checkout --` 还原，`git status --porcelain` 0 条。
3. **当前 develop 上它已经绿**：`b8d443d7b`（"throughput-ab: the reading's own consumer is not a candidate"）
   把那条结构性排除写进 `selectContradictedAchievedCandidates`，随 merge `eaa3c68e0` 于
   `23:06:44 +0800`（= `15:06:44Z`）进入 develop；载体最后一次求值 `evaluatedAt=2026-12-15T15:06:41Z`
   **比它早 3 秒** ⇒ 载体里那两条红是**这一版 develop 之前**的快照。

⇒ 本任务**不新增代码改动**：请求动作第一臂的对象已由相邻任务在 develop 上修好，本任务的职责是把这三条读数
落成可复查的痕迹，而不是把同一个修复再做一遍、或在没有缺陷的地方改机制（硬规则 12：无发生率的「新机制」不立项）。

**残留（不在本任务范围内，留给读者判断）**：绿轮不清陈旧红 —— `markDevelopRedGreenRoundNoObservation` 的
不变量 ② 明确禁止清空（清空 = 伪造 clean），所以载体要等到某一轮 suite 红、且 baseline-red A/B 真的在 develop
基线上重跑了这两个文件，才会收敛到 `clean`。这也是本任务 AC2 / DoD 必须留在 `（待外部）` 的原因。

## Touches
- tasks/gap-develop-baseline-fix-20261215t1319z.md
- plugin/test/goal-outcome-contradicted-achieved.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿 `（待本任务）`
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0` `（待外部）`

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线 `（待外部）`

## 证据（EV）

- EV1（AC1，绿）：worktree = develop `eaa3c68e068d44a07548e6861f1ee38a0bc65c7a`，代码零改动
  （`git status --porcelain` 空）；`node --test --test-reporter=tap plugin/test/goal-outcome-contradicted-achieved.test.mjs`
  ⇒ exit 0，`# tests 8 / # pass 8 / # fail 0 / # skipped 0`。
- EV2（AC1 的负控 / 可证伪）：同一棵树上删掉 `selectContradictedAchievedCandidates` 的
  `.filter((f) => (f.criterion as string).indexOf(CONTRADICTED_ACHIEVED_FIELD) < 0)` 一行 ⇒ exit 1、
  `# pass 5 / # fail 3`，`(c)/(d)/(d2)` 三条红，其中 (d)/(d2) 与载体记录的 key 逐字同形
  ⇒ 「绿」是那一行造成的，不是碰巧。还原后 `git status --porcelain` 为空、复跑 8/8 绿。
- EV3（载体侧直接量）：
  `node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json`
  ⇒ `state:"not-evaluated"` / `reds:2` / `reading.consecutiveNonClean:3` / `crossed:true` /
  `action:"already-filed"`（`taskId` = 本任务）。红点仍在载体里，因为绿轮结构上不会重测它们（见「残留」）。

## ADR-007 dark axis
- L_G: 该轴仍暗,理由:本任务零代码改动（只落任务体证据），不新增/删除模块与依赖边，L_D/L_G 图与改前相同，无可采的数值读数。