---
id: gap-ac992-continue-budget-expiry-disposition
title: throughput-ab 的 goalOutcome 到期后必须落处置：continueBudget 超限时 verdict 不得再发
  continue（AC-992 现在的红就是这个）
status: ready
labels:
  - gap
  - defect
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-992
---
## Finding

**判据实跑（主检出 `/data/home/yale/work/quay`，AC-992 criterion 逐字原文，2026-12-18）**

```
$ node -e "<AC-992 的 criterion 逐字原文>"
continue budget exhausted: 9 > 8 with notMet=["AC-968","AC-974","AC-975"] — the carrier must record the required adjudication instead of repeating continue
EXIT=1
```

载体 `.quay/throughput-ab.json`：`generatedAt=2026-12-18T02:25:10.292Z`、`readAt=2026-12-18T02:24:31.466Z`；`producerBinding.producerSha=a6bc8a23a70e9ee704463f406297b00c3b1df70c` 与磁盘 `git hash-object plugin/scripts/throughput-ab.ts` **逐字相等** ⇒ 这是被判读的载体，不是 exit 3「未评估」。它的 `goalOutcome` 是 `verdict="continue"`、`continueBudget={consecutiveRounds:9,maxConsecutiveRounds:8,source:"carried-forward"}`，而 reason 末尾**已经写着** `continueBudget 9 > 8 — the hold is EXHAUSTED: a disposition is required now (record not-achieved, retire the outstanding AC set, or raise the ceiling with a recorded adjudication) instead of repeating continue`。

**上一次修复为何不成立（`tasks/gap-meta-derivegoaloutcome.md`，`goal_ac: AC-992`，已 done）**：它建好了预算本身与「从 incumbent 载体前向携带」的链，但**故意**让 verdict 在到期时仍是 `continue`，只把处置写进 reason 散文。今天这条行为被两处钉着：`plugin/scripts/throughput-ab.ts:4449` 的方法学散文（`consecutiveRounds > maxConsecutiveRounds is the hold's EXPIRY: the verdict stays 'continue' but the reason names the disposition now required`）与 `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs:349`（`assert.equal(o.verdict, "continue", "the verdict itself stays continue — the EXPIRY is what changes")`）。散文不是执行：`buildGoalOutcome` 的判定阶梯里**没有任何一处读预算**，于是第 9 轮、第 10 轮、第 11 轮……每一轮都还发同一条 `continue`——这正是硬规则 9 说的「守与不守在产物上不可区分，就只能靠意志」。AC-992 的判据就是那个产物，它现在报的正是这个；判据没坏，是机制没到期就落处置。

**根因链（在树上读出来的，不是猜的）**
- `plugin/scripts/throughput-ab.ts:3152` 每轮算出 `continueBudget`（`deriveContinueBudget`）；
- `:3245`（`capacityConfounded` 分支）与 `:3269`（其余不可判 / 退出条件满足但 AC 仍 active 的分支）两条 `verdict = "continue"` **不看** `consecutiveRounds`；
- `:3304` 只在 `verdict === "continue"` 时发布预算，`:3012` 超限时只追加一句散文；
- 因此「到期」在载体上没有任何可判形态，唯一的强制面是 AC-992 判据的 exit 1——而它到本任务之前没有执行者。

## 修法（修已有机制，不新建并行机制）

**到期是一个判定，不是一段散文。** `continue` 只在 `consecutiveRounds <= maxConsecutiveRounds` 时可发布；超限时 `buildGoalOutcome` 必须发布读数所支持的**处置**。三条 `continue` 分支（`:3245` capacityConfounded、`:3269` 的 CI 不可判、以及「退出条件满足但 AC 仍 active」）受同一条约束。

- **处置取值 = `not-achieved`**（AC-981 的闭集内；`goalOutcome.notMet` 仍是 status:active 集合，AC-981 / AC-986 / AC-987 的读数不动）。语义是「在持有预算内没有证明退出条件」，⛔ **不是**「测到了负效应」：当 `capacityConfounded=true` 时载体刚刚声明效应不可归因，所以到期处置的 reason **必须**把「持有态到期」与「效应」分开写——点名 `continueBudget N > M`、没有记录在案的续期裁定、以及可选处置（记录 not-achieved / 退役未结的 AC 集 / 以记录在案的裁定重设上限）。
- **形状不变**：非 continue 载体上 `continueBudget` 仍为 `null`（既有 `method.goalOutcome.rule` 的口径不改），到期事实由 `verdict=not-achieved` + reason 承载。下一条持有态若重新开始，`deriveContinueBudget` 已把它记为**具名重启**（`source:"fresh"`，`detail` 点名 incumbent 的 `"not-achieved"`，测试 (i) 已钉），所以不是无声回到「仍在测量」。
- **到期之后谁动手**：`plugin/scripts/goal-driver.ts` 的 `consumeGoalOutcomeDisposition` 对 `goalStatus==="active"` 的 `not-achieved` 已经产出 `action:"escalate-needs-human"`（`target:"human"`，理由 `re-measuring the same carrier cannot turn a negative conclusion positive — re-scope the goal, retire it, or rule the measurement invalid`）⇒ 到期自动落到人手上，本任务**不改**那条消费者。
- ⛔ **不新增「裁定载体」**（例如 `.quay/goal-outcome-adjudications.jsonl`）：三条处置的动作载体已经存在（`goals/AC-*.md` 的 status、目标 status、任务 store），再造一个就是第二份真源（CLAUDE.md 的 single-source 原则）。因此「以记录在案的裁定重设上限」这条**本任务不实现**，把这条决定与理由写进 `method.goalOutcome.rule` 的散文，⛔ 不让它在散文里含糊成「可以续期」。
- ⛔ **不动 `goals/AC-992-*.md` 的 criterion 文本**：判据是仪器，改它就是自证（本轮立案的判据就是它）。

<!-- dedup-ref -->
关联但不重复：`tasks/gap-meta-goaloutcomedispositionvalue.md`（ready）修的是**消费者**侧——把载体的 `continueBudget` 带进 goal-driver 的处置记录并升级；它不改载体的 verdict，所以 AC-992 的判据在它落地后**照红**。本任务修**生产者**侧判定阶梯，两者是同一件事的两端，各自独立验收（一个改 `plugin/scripts/throughput-ab-refresh-routine.ts` + `plugin/scripts/goal-driver.ts`，一个改 `plugin/scripts/throughput-ab.ts`），不合并。`task-granularity-advice --touches plugin/scripts/throughput-ab.ts --touches plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` ⇒ `peers: []`（没有 open 任务声明这两个实质文件）。

## Acceptance Criteria
- [x] `node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` ⇒ 臂 (h) 改写为：incumbent 已达上限（8/8）时本轮发布 `verdict="not-achieved"`（⛔ 不是 `continue`），reason 同时点名到期读数 `continueBudget 9 > 8` 与「持有态到期 ≠ 测到负效应」，且该文档过 shipped AC-992 criterion 时 exit 0
- [x] 同一文件加两条负控制：(a) 未到期的 `continue`（例如 4/8）仍发布 `continue` + `continueBudget` 且 AC-992 exit 0（挡住「一律翻成 not-achieved」）；(b) 把到期分支改回 `verdict="continue"` 后臂 (h) 转红、AC-992 stderr 含 `continue budget exhausted: 9 > 8`（判据能取假，⛔ 不是回声）
- [x] `node --test plugin/test/goal-outcome-disposition-consumer.test.mjs` ⇒ 全绿（到期后的 `not-achieved` + active goal ⇒ `escalate-needs-human`；本任务不改该消费者，只核它接得住新取值来源）
- [ ] 落地后主检出刷新一轮，`.quay/throughput-ab.json` 的 `goalOutcome.verdict !== "continue"` 且 AC-992 criterion 逐字实跑 exit 0（待外部）

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] `method.goalOutcome.rule` 的散文不再写 `the verdict stays 'continue'`（那句正在描述被本任务废止的行为），改写为「到期即落处置，续期需记录在案的裁定（本任务不实现该载体，理由具名）」
- [x] `git diff --stat` 不含 `goals/AC-992-*.md`：判据文本与 AC 记录一个字都没改
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
- [x] scoped 门按 fan-in 的同一入口跑绿：`bash scripts/test.sh --for-task gap-ac992-continue-budget-expiry-disposition --allow-thin` exit 0

## Dark axis（ADR-007）

- L_G：该轴仍暗,理由:本任务只改既有的判定阶梯与其测试（无新模块、无新 import、无并发或资源默认变更），L_D/L_G 的结构读数本轮未测量，不能据此宣称结构轴合格。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`
- `tasks/gap-ac992-continue-budget-expiry-disposition.md`
