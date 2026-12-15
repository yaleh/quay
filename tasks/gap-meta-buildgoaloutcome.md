---
id: gap-meta-buildgoaloutcome
title: goal 级结论必须能点名被同一载体推翻的 achieved AC 而不破坏 ⑤d：新增独立字段，notMet 保持 active-only
  并重新锚定 AC-987
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-987
---
## Finding
AC-987's criterion requires `goalOutcome.notMet` to name AC-973 (status achieved, guardrail criterion exits 1), but `buildGoalOutcome` in plugin/scripts/throughput-ab.ts defines `notMet` as exactly the still-active set and publishes that as method.goalOutcome.rule, so the goal-level conclusion can never record an achieved-but-refuted AC; putting AC-973 into `notMet` would instead permanently mismatch the refresh routine's ⑤d set-equality gate in plugin/scripts/throughput-ab-refresh-routine.ts and force a re-measure on every round.

本轮读数（divergences.AC-987.reason）= `"acceptance failed (exit 1) — goal-level conclusion is not reconciled with achieved ACs: AC-973 is recorded achieved but its own criterion FAILS, and goalOutcome.notMet=[AC-968,AC-974,AC-975,AC-987] omits it"`，采于 2026-12-15T11:28:45Z，由 meta-driver 机械采集。
⚠️ 机制词 `buildGoalOutcome` 命中【已完成】任务：gap-meta-buildthroughputabrefreshtrigger.md[done]、gap-meta-guardrailviolations.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --test plugin/test/goal-outcome-contradicted-achieved.test.mjs && node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs && node --test plugin/test/throughput-ab-refresh-routine-goal-outcome-staleness.test.mjs` ⇒ The producer publishes a distinct goal-level list naming every achieved GOAL-918 AC that the same carrier's guardrail block refutes (AC-973 while the four bounds breach), the re-anchored AC-987 criterion passes on that field and still fails when the field omits the refuted AC, `notMet` stays exactly the active set so the refresh routine's ⑤d gate still reads current on an equal set, and both existing producer/refresh suites stay green.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- AC 判据实跑（worktree `gap-meta-buildgoaloutcome`，commit `de81f4a29`）：上面那条链逐条执行 ⇒ 8/8 · 6/6 · 7/7 pass，链式 exit 0。同一改动的既有回归面 `node --test plugin/test/throughput-ab.test.mjs` ⇒ 66/66 pass。
- 生产读数（⛔ 不写主检出 carrier，`--no-write`）：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --carriers-root /data/home/yale/work/quay --out /tmp/tab-prod.json --no-write --json` ⇒ `goalOutcome.contradictedAchieved=["AC-973"]`、`goalOutcome.notMet=["AC-968","AC-974","AC-975","AC-987"]`（仍是 active 集，AC-973 未混入）、`guardrailViolations` 仍为四条违例臂。该字段是实跑出来的：AC-973 的判据（exit 1）与 AC-986 的判据（exit 0）都在本轮被真正执行。
- 重新锚定后的 AC-987 判据（从 `goals/` 读出、⛔ 未复制命令；经 `quay goal write` 写入该 goal 记录）：同一产出文档 ⇒ exit 0（`{"achievedJudged":2,"notMet":[...],"contradictedAchieved":["AC-973"]}`）；把该字段清空 ⇒ exit 1（逐字点名 AC-973 被漏）；字段缺失或 `null` ⇒ exit 3（未评估，⛔ 不与「没有违例」同形）。三臂均由新测试的 (e) 断言。
- 判据能取假（三处变异，`sha256` 恢复一致）：① `contradictedAchieved` 恒写 null ⇒ 新测试 5/8 red；② 把 contradicted ids 折进 `notMet` ⇒ 3/8 red（(a)/(d2)/(f)，即 ⑤d 保护臂）；③ 去掉候选的 guardrail 作用域谓词 ⇒ 3/8 red（(c)/(d)/(d2)）。
- 不新建并行机制：只改既有 `buildGoalOutcome`/`buildCarrier`（AC-981/AC-986 那条派生路径），判据执行复用 goal store 自己的 `runAcceptance` + `verdictFromAcceptance` + `capabilityRefusalAt` + 重入闸常量（⛔ 无第二个 runner、⛔ 无第二套 verdict 映射），并复用 shared YAML frontmatter parser 读多行 criterion（⛔ 未手搓第二个 parser；id/goal/status 仍走 ⑤d 已有的 `readFrontmatter`，该闸的人口不变）。
- 既有机制为何没解决它：`gap-meta-guardrailviolations`（AC-986）新增的是 `guardrailViolations`（护栏臂级 quality 读数），`gap-meta-buildthroughputabrefreshtrigger`（AC-981）新增的是 `notMet` 的时效闸（⑤d）——两者都建立在「notMet = active 集」上，所以「achieved 但被同一载体推翻」正好落在两者之外；本轮把这条读数放进同一块 goal 结论的独立字段，并同步把 ⑤d 的「只比 notMet」写进注释。
该轴仍暗,理由:本轮只给 plugin/scripts/throughput-ab.ts 增加三条指向既有 packages/quay/src 叶子模块的 import，未做 archguard 的 L_D/L_G 读数

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `goals/AC-987-goal-918-的-goal-级结论必须点名被同一载体推翻的-achieved-ac-当前-ac-973-缺失-而不只.md`
- `plugin/test/goal-outcome-contradicted-achieved.test.mjs`
- `tasks/gap-meta-buildgoaloutcome.md`