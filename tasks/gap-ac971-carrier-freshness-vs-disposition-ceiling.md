---
id: gap-ac971-carrier-freshness-vs-disposition-ceiling
title: AC-971 的主指标新鲜度与 AC-1100 的重测天花板互斥：ceiling 扣上后载体永久冻结、24h 后判据必红（本轮
  24.8h，fresh 测量已算得出但被 ⑦b 禁止发布），人裁 A/B/C/D 四选一
status: needs-human
labels:
  - gap
  - defect
  - meta-human-call
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-971
---
**PARKED**（2026-12-31T02:55Z，AC-971 achieved-but-red 轮次机械立案；等人工裁定，见 `## Finding`）。行首 PARKED 是机械停放信号——`ready-pool-check.isParked` 据此把本任务排除出待派池。本任务的 AC 结构性只能由人勾（执行者不得代裁，见下文「为什么机器不能自决」），放进派发池只会每轮空烧一个 worker 会话。⛔ 本标记不表示任何人已作出裁定。

## Unpark

- **unpark 检查（只读、可直接跑）**：`grep -A5 '^## 人的裁定' tasks/gap-ac971-carrier-freshness-vs-disposition-ceiling.md | grep -qE '裁定：(A|B|C|D)' && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 `## AC` 处置。⛔ 空标题不算裁定（本检查要求标题后 5 行内出现 `裁定：A|B|C|D` 之一）。

## Finding

**本轮实测**（2026-12-31T02:48Z，主检出 `/data/home/yale/work/quay`，逐字跑 AC-971 的 criterion）：

```text
main-metric carrier is 24.8h old (>24h): re-measure with plugin/scripts/throughput-ab.ts
EXIT=1
```

`.quay/gate-events.jsonl` 里 `item_id=AC-971` 共 **2349** 条，`pass 2343 / fail 6`；6 条红全部落在 **2026-12-31T02:11:46Z** 之后（首次 24.2h，其后 24.2 / 24.3 / 24.6 / 24.7 / 24.8）——不是抖动，是同一个量单调越界。

**这不是例程坏了；是两条 GOAL-918 的 achieved AC 相遇时没人写谁让路。**

**① 载体确实停止前进，而轮子还活着**

- `.quay/throughput-ab.json`：`candidate.windowEnd = 2026-12-30T02:02:40.133Z`、`generatedAt = 2026-12-30T02:03:11.860Z`（文件 mtime 2026-12-30 10:03 本地）。
- 同文件的产出轮子未停：`.quay/quality-round.jsonl` 里 `name:"throughput-ab-refresh"` Fact 共 **484** 条，其中 `action:"refreshed"` **198** 条，**最后一条 refreshed 在 2026-12-30T02:03:42Z**（其后 0 条）；最近轮次 ts 到 `2026-12-31T02:45:21Z`（`run_id:"qg-prod-anchor"`, `halted:false`）。⇒ 「轮子停了」与「轮子停了重测」是两件事，后者是真的。

**② 停止的原因具名，且是设计如此：AC-1100 的重测预算天花板**

- 最后 **34** 条 Fact 全部 `action:"awaiting-adjudication"`、`state:"not-evaluated"`、`carrierDispositionBudget:"at-ceiling"`；`ageHours` 从 **2.00**（2026-12-30T04:02:41Z，天花板第一次扣上）单调升到 **23.74**（2026-12-31T01:48:30Z）。
- Fact 自身 reason 逐字：`awaiting-adjudication: the carrier's goalOutcome.verdict is not-achieved and its re-measurement budget is spent — dispositionBudget 8/8 (at-ceiling) on GOAL-922 … — nothing spawned`。
- 代码位置：`plugin/scripts/throughput-ab-refresh-routine.ts:1806`（⑦b）在 spawn **之前** return，载体字节不变；预算由 `plugin/scripts/throughput-ab.ts:3062` 一带的 `deriveDispositionBudget` 计算，上限 `DISPOSITION_BUDGET_MAX_ROUNDS = CONTINUE_BUDGET_MAX_ROUNDS = 8`（`throughput-ab.ts:2891`）。
- 该机件来自提交 `b555b2aa0`（2026-12-29T09:27:14+0800，标题 `…carries a bounded re-measurement budget (AC-1100)`），其 done 任务是 `tasks/gap-goal-outcome-not-achieved-disposition-budget.md`（`goal_ac: AC-1100`）。

**③ 天花板不会自己松开**：它点名的裁定者是 **GOAL-922**，而 GOAL-922 至今 `status: draft`——2026-12-20 的用户裁定选了新增路径 **(d) 分面调查**，并逐字写明「GOAL-922 仍为 **draft**」「保持 GOAL-918 active」「既有 AC-968/973/974/975 的状态、阈值和读数一律不变；负结果不得改写为成功」。

**④ 本轮当场证明「测量不是障碍，发布才是」**——只读重跑生产者（`--no-write`，不碰生产载体，exit 0）：

```text
node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /tmp/ac971-probe.json --no-write --json
  evaluated:true   generatedAt 2026-12-31T02:50:41.464Z
  candidate.windowEnd           = 2026-12-31T02:50:08.469Z   ← 完全可算、完全新鲜
  candidate.landedTasks         = 508
  goalOutcome.verdict           = not-achieved
  goalOutcome.dispositionBudget = {draftGoalId:"GOAL-922", consecutiveRounds:8, maxConsecutiveRounds:8, source:"ceiling-reached"}
  pointEstimate -0.4614 / ciLow -0.7851 / relativeImprovement -0.2863
```

⇒ 一份**新鲜但被禁止发布**的测量已经存在，差别只在 ⑦b 让不让它落盘。任何 worker 都能跑出新鲜读数，但**没有一条被允许写进 AC-971 读的那个文件**。

**冲突本身（两条都是 GOAL-918 的 achieved AC）**

- **AC-971**（`achieved`）：`candidate.windowEnd` 距今 >24h ⇒ 该读数作废（判据 exit 1），`expect` 逐字：*the goal's main metric cannot become a snapshot frozen at the moment the optimization was first demonstrated*。
- **AC-1100**（`achieved`，2026-12-29）：`not-achieved` 结算负结果必须带「有界重测预算」，预算耗尽后不得再发布，`expect` 逐字：*a settled negative is not re-measured indefinitely in the shape of "still measuring"*。
- **空集条件** = 预算耗尽（8/8）× GOAL-922 仍 draft。该条件下 **AC-971 恒红、AC-1100 恒绿**：把 AC-971 洗绿必须抽掉 AC-1100 的实践含义，守住 AC-1100 则 AC-971 永远达不到。两者相遇时谁让路是**程序取向**，不是 worker 能定的——GOAL-922 自己的正文也写着 *a machine must not pick retire-vs-remeasure because that changes the program objective*。

**为什么上一次修复没守住（`done` ≠ 缺陷已消失）**

`tasks/gap-goal918-throughput-ab-carrier-freshness-refresh.md`（`status: done`，`goal_ac: AC-971`）在 2026-12-12 建的就是这个墙钟例程（`T=6h / I=120m`，为 24h 留 ≥6h 余量），它守住了 18 天、**198** 次刷新。它当时的前提是「全仓没有任何东西会重测载体」；**17 天后 `b555b2aa0` 给同一个轮子加了一道它无法覆盖的更高阀门**（发布天花板），天花板在 2026-12-30T04:02:41Z 第一次扣上，例程随即按设计停手。两个 AC 分两批落地，**谁也没有声明相遇时的优先级**——这是本次红的根因，不是那次修复写得不好。

**必须点明**：AC-971 此刻的红是**如实的**——主指标确实是一张 2026-12-30T02:02:40Z 的冻结快照。按硬规则 3b/4，不得为了让判据变绿而把它洗成「新鲜」；本任务因此不提供实现，只提供裁定。

**为什么机器不能自决（四个选项，每个都有既存立场背书）**

- **(A) 让 AC-971 让路**：明文规定「not-achieved 处于 ceiling 时载体冻结是预期状态，AC-971 在 parked 期不适用」，supersede 或限定 AC-971 记录。代价：AC-971 的原意（主指标不得变成快照）在 parked 期被放弃，而 GOAL-918 仍 active（2026-12-20 人裁定明确不回退）。
- **(B) 让 AC-1100 只约束「结论发布」、不约束「测量刷新」**：ceiling 回合仍发布 fresh measurement，`goalOutcome` 块逐字结转（`consecutiveRounds` 保持 8、`source:"ceiling-reached"`），Fact 用新具名 action（如 `measurement-refreshed-conclusion-held`）。静态判据上 AC-1100 仍过（8≤8、`draftGoalId` 在）、AC-971 转绿。代价：这实质取消了「重测有界」的实践含义——每 24h 一条刷新可无限持续，而 AC-1100 的原文写的正是 *bounded re-measurement budget*。**这是改 AC-1100 的语义，不是补实现缺口。**
- **(C) 裁定 GOAL-922 本身**（含是否推翻 2026-12-20 的路径 (d)）：预算链随裁定重启（`deriveDispositionBudget` 在 `draftGoalId` 变化时 `source:"fresh"` 从 1 重开），新鲜度自动恢复。最干净，但要人再作一次取向决定。
- **(D) 拆载体**：测量进「新鲜载体」、结论进「有界载体」。但 AC-971 与 AC-1100 的判据**都硬编码同一个 `.quay/throughput-ab.json`**（前者读 `candidate.windowEnd`，后者读 `goalOutcome`），拆载体必然要重锚其中一条判据——同样是记录改写。

**若机器自行选错，什么难以撤销**：A/D 会改写一条 `achieved` AC 的判据（项目把 achieved 记录当作「已确立之物」的证据）；B 会让 AC-1100 从「重测有界」退化为「重测无限、只是不计数」，且这个退化在读数上**与修复同形**（所有判据全绿）；C 会覆盖一次人已作出的裁定 (d)。四者都要靠 goal store 的 `statusLog` 反推清理，不是重跑一次检查能退掉的。

<!-- dedup-ref -->
相邻机制（逐条核对，均非重复）：`tasks/gap-goal918-throughput-ab-carrier-freshness-refresh.md`（`done`，`goal_ac: AC-971`）是本 AC 的上一次尝试、即本次失效的修复（见上）；`tasks/gap-goal-outcome-not-achieved-disposition-budget.md`（`done`，`goal_ac: AC-1100`）是**制造冲突另一方**的机件，它按自己的 AC 忠实工作；`tasks/gap-goal-outcome-disposition-tied-to-routine-cadence.md`（`done`）对齐的是 disposition 与例程节拍，不涉预算耗尽后是否仍可测；`tasks/gap-ac979-carrier-measurement-witness.md`（`done`，`goal_ac: AC-979`）管 `evaluated` 三态读数。立案前 `grep -rl '^goal_ac: AC-971' tasks/*.md` = **1**（只有那个 done 任务），无 in-flight 认领者；`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches <本任务 Touches> --json` 返回 `peers: []`、`mentions: []`，故分立案而非并入。

## AC

- [ ] 人在 (A) 让 AC-971 让路 / (B) 天花板只管结论不锁测量 / (C) 裁定 GOAL-922 / (D) 拆载体并重锚一条判据 四者中作出选择，并把选择与理由逐字写进本任务体的 `## 人的裁定` 段 —— 该行只能由人写入，执行者不得代裁（待外部）
- [ ] 依裁定产生的后果可被独立读到，且**不是靠人手工跑一次 producer 造出来的绿**：若选 B，`node --test plugin/test/throughput-ab-refresh-routine.test.mjs` exit 0 且含「ceiling 回合：`candidate.windowEnd` 前进、`goalOutcome.dispositionBudget` 逐字不变（`consecutiveRounds=8`、`source:"ceiling-reached"`）、Fact action 为新具名值」的用例，同时 AC-1100 与 AC-971 的判据双双 exit 0；若选 A/D，AC-971 记录已 superseded 或重锚（`goal_get AC-971` 的 `status` 不再为 `achieved`）且 AC-1100 判据仍 exit 0；若选 C，`goal_get GOAL-922` 的 `status` 不再是 `draft`，且随后存在一条由轮子**自发**产生的 `action:"refreshed"` Fact（⛔ 不接受手工 spawn）（待外部）
- [ ] 余生读数：裁定落地后回到 AC-971 的判据本身取一次真实 gate 读数并贴命令与退出码；若裁定有意保留红（例如 A），逐字写明「它仍会红且已被接受」及其理由——该读数只能由裁定后的某一轮真实 gate 产出（待外部）

## DoD

- [ ] 裁定记录在可被后续读到的正本里（本任务体 `## 人的裁定`，或指向一条 DIR 并在此写一行指向它），⛔ 不只存在于本任务的对话中
- [ ] 冲突的一方已就地更正：AC-971 记录 / AC-1100 语义 / GOAL-922 状态，三处之一按裁定对齐，⛔ 不留着继续每轮制造同一次红
- [ ] 一条**机制性**证据：AC-971 的下一次红/绿由轮子的自发行为决定（`.quay/quality-round.jsonl` 里新的 `throughput-ab-refresh` Fact 的 action 与载体 `candidate.windowEnd` 一致），⛔ 不是人手跑 producer 的一次性结果——后者正是这次红要消灭的形态，且 24h 后会再红

## Touches

- plugin/scripts/throughput-ab-refresh-routine.ts
- plugin/scripts/throughput-ab.ts
- plugin/test/throughput-ab-refresh-routine.test.mjs
- tasks/gap-ac971-carrier-freshness-vs-disposition-ceiling.md
