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

### 第一臂：两条被记录的红 —— 对象已由相邻任务修好，本任务只做重测 + 留痕

载体这一轮的 `reasonKind` 是 `no-observation-on-green-round`，那是**设计使然**（绿轮结构上从不进
baseline-red A/B），而「绿轮仍带已知红 ⇒ 仍越线」这条陈旧红臂是 `gap-develop-baseline-fix-20261215t0822z`
**故意保留**的 —— 所以「修评估」这边没有缺陷可修，请求动作的第一臂才是对象。

1. **红是真的**：载体记录的 develop `3a893c3238b9` 里 `plugin/scripts/throughput-ab.ts` **没有**
   `CONTRADICTED_ACHIEVED_FIELD` 这条结构性排除
   （`git show 3a893c3238b9:plugin/scripts/throughput-ab.ts | grep -c CONTRADICTED_ACHIEVED_FIELD` ⇒ 0）。
2. **它正是红的原因（可证伪的负控）**：把 `selectContradictedAchievedCandidates` 的**那一行** filter 删掉后
   重跑红文件 ⇒ exit 1、`# pass 5 / # fail 3`，失败的正是载体点名的那两条**加上** `(c)`
   （`not ok 4 - (c) …`、`not ok 5 - (d) …`、`not ok 6 - (d2) …`）。删掉那一行已 `git checkout --` 还原。
3. **当前 develop 上它已经绿**：`b8d443d7b`（"throughput-ab: the reading's own consumer is not a candidate"）
   把那条结构性排除写进 `selectContradictedAchievedCandidates`，随 merge `eaa3c68e0` 于
   `23:06:44 +0800`（= `15:06:44Z`）进入 develop；载体最后一次求值 `evaluatedAt=2026-12-15T15:06:41Z`
   **比它早 3 秒** ⇒ 载体里那两条红是**这一版 develop 之前**的快照。⇒ 本任务**不需要重做那个修复**。

### 第二臂：机械立出的任务体本身不可落地 —— 一个真实缺陷，就地修掉

本任务**落不了地**：`fan-in-ac-completion-gate.ts`（fan-in 翻 done 前跑的那道闸）对本任务报
`checked 0/3, 剩余未勾 3 含非待外部项`，而其中两项明明写着 `（待外部）`。原因不是模型判断，是**位置**：

- `ready-pool-check.ts` 的 `isExternalVerificationItem` 是位置判据 `/（待外部）\s*[。.]*\s*$/` —— 标注必须是条目的**最后**文本；
- 而 `renderDevelopRedPriorityBody`（`plugin/scripts/worker-fan-in.ts`）把标注写进反引号里（`` `（待外部）` ``），
  条目的最后一个字符于是是**反引号** ⇒ 分类器答「未标注」⇒ fail-closed 默认读成 `（待本任务）` ⇒ 闸拒翻。

⇒ 每一条机械立出的基线修复任务一到手就欠一个 worker 轮次去重写自己的 AC 文本。这不是本任务的一次意外，
是模板的稳定行为（同一个 renderer 的 3 个条目全中，本任务的 AC2/DoD 两道就是它的产物）。

**修法（只改这一个载体，3 行文本）**：把 `（待外部）`/`（待本任务）` 移出反引号 —— 声明就是标注的**位置**，
把它排成代码就消灭了它。⛔ 未改判定器（`isExternalVerificationItem` 是 pool 单一正本，不动），也⛔ 未改
标注词表 —— 只是让模板写出它本来就想写的那两个枚举值。

⛔ 本任务自己的 AC2/DoD 也按同一形状改了（去掉标注外层的反引号）—— **不是**把 `（待外部）` 改成别的值，
标注、枚举、含义逐字不变，只是让作者已经声明的那个值对机器可见。

### 残留（不在本任务范围内）

绿轮不清陈旧红 —— `markDevelopRedGreenRoundNoObservation` 的不变量 ② 明确禁止清空（清空 = 伪造 clean），
所以载体要等到某一轮 suite 红、且 baseline-red A/B 真的在 develop 基线上重跑了这两个文件，才会收敛到
`clean`。这也是本任务 AC2 / DoD 必须留在 `（待外部）` 的原因。

## Touches
- tasks/gap-develop-baseline-fix-20261215t1319z.md
- plugin/test/goal-outcome-contradicted-achieved.test.mjs
- plugin/scripts/worker-fan-in.ts
- plugin/test/develop-red-set.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）
- [x] 机械立出的任务体必须**可被 fan-in 的闸读成它自己声明的那样**：`renderDevelopRedPriorityBody` 渲染出的两个 `（待外部）` 条目被 shipped 的 `isExternalVerificationItem` 读成 `true`，且 executor 勾掉自己那一臂后 `flipAcGateVerdict(body).status === "pass-external"`（判据：`plugin/test/develop-red-set.test.mjs` 的 `AC2 (filing spec)` 用例 pass + 负控臂）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）
- [x] 负控：把 `renderDevelopRedPriorityBody` 的 3 行改回反引号形状 ⇒ 新增用例 `AC2 (filing spec)` 红（`# pass 43 / # fail 1`）；改回后 44/44 绿

## 证据（EV）

- EV1（AC1，绿）：worktree = develop `fb957098a0db87a1b6e98ca2680333e3a3367c4d`；
  `node --test --test-reporter=tap plugin/test/goal-outcome-contradicted-achieved.test.mjs`
  ⇒ exit 0，`# tests 8 / # pass 8 / # fail 0 / # skipped 0`（scoped 门内同样 8/8 绿）。
- EV2（AC1 的负控 / 可证伪）：删掉 `selectContradictedAchievedCandidates` 的
  `.filter((f) => (f.criterion as string).indexOf(CONTRADICTED_ACHIEVED_FIELD) < 0)` 一行 ⇒ exit 1、
  `# pass 5 / # fail 3`，`(c)/(d)/(d2)` 三条红，其中 (d)/(d2) 与载体记录的 key 逐字同形
  ⇒ 「绿」是那一行造成的，不是碰巧。还原后 `git status --porcelain` 为空、复跑 8/8 绿。
- EV3（载体侧直接量）：
  `node --no-warnings --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --json`
  ⇒ `state:"not-evaluated"` / `reds:2` / `reading.consecutiveNonClean:3` / `crossed:true` /
  `action:"already-filed"`（`taskId` = 本任务）。红点仍在载体里，因为绿轮结构上不会重测它们（见「残留」）。
- EV4（AC3 / DoD2，可证伪）：修前 `flipAcGateVerdict(renderedBody)` 在「已勾掉 AC1」时仍 `fail`
  （`剩余未勾 2 含非待外部项`），修后 `pass-external`（`total:3 / checked:1 / unchecked:2`）；
  `plugin/test/develop-red-set.test.mjs` 修后 44/44 pass，把 3 行改回反引号后恰好一条红
  （`not ok 32 - AC2 (filing spec) …`）。

## ADR-007 dark axis
- L_G: 该轴仍暗,理由:本改动只把一个模板字面量的标注移出反引号（3 行文本，无新模块/依赖边），L_D/L_G 图与改前相同，无可采的数值读数。