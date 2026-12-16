---
id: gap-meta-goaloutcomedispositionconsumer
title: goal 级负结论没有消费者：goal-outcome-disposition Fact 只有写入者，not-achieved 因此连续 12
  轮只换来「再测一次」
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-968
---
## Finding
throughput-ab-refresh-routine.ts 把载体 goalOutcome.verdict 复制成 goal-outcome-disposition Fact，但它在 production 代码里零读取者（grep 只命中 producer 及其测试），所以 not-achieved 结论没有任何机制接收；AC-968/974/975 因此连续 12 轮 active 且 fail，AC-973 连续 12 轮 achieved 且 fail。

本轮读数（divergences[0].repeatCount）= `12`，采于 2026-12-16T13:52:45Z，由 meta-driver 机械采集。
涉及机制关键词：`goalOutcomeDispositionConsumer`（立案前已搜既有任务，无人认领）。

## 落到哪（实现面）
消费者加在**既有的 goal 环**里（⛔ 不新建并行机制）：`goal-driver.ts` 每轮新增 ⑤c 相位 `goalOutcome`，
经**生产者自己的** `readThroughputAbCarrier` 读载体、经**生产者自己的** `buildGoalOutcomeDispositionFact`
造记录，再由 `consumeGoalOutcomeDisposition` 取一条**消费者自己的**动作：

- `escalate-needs-human`（verdict=`not-achieved` ∧ 本轮 store 里该 goal 仍 `active`）——携带
  `{target:"human", kind:"needs-human", reason, carrierWindowEnd}` 的升级对象，并原样带出
  goal / verdict / notMet / guardrailViolations / contradictedAchieved / carrierWindowEnd；
- `carry-on` / `concluded` / `goal-not-active`——各有取值，⛔ 与「读不到」共形；
- `not-evaluated` + **具名拒因**（`no-carrier` / `carrier-unreadable` / `foreign-schema` /
  `no-goal-outcome` / `not-evaluated` / `unreadable-verdict` / 消费者自己的 `unknown-verdict`）。

非复制：生产者的词表是 `disposition`（`recorded` + 六种拒态），消费者的词表是 `action` + `escalation`；
`escalate-needs-human` 的判据还读了**载体结构上不可能携带**的一维——本轮 goal list 里该 goal 的 status。

⛔ 不翻 goal 状态：verdict 每窗重算，一次负窗就把 goal 打成 `needs-human` 会让它离 `active`、pass 1
停止 gate 它名下全部 AC，而下一窗转好也翻不回来（唯一受控回翻路径是载体清退）。故处置是**记录**，
每轮 verdict 仍为负就再记一次，载体本身因此能看出它站了多久。

## Acceptance Criteria
- [x] `node --test plugin/test/goal-outcome-disposition-consumer.test.mjs` ⇒ 以判定 not-achieved 的 fixture 载体跑 goal driver 一个回合，断言 goal 轮次载体上存在一条【非复制】的 goal 级处置（点名 goal + verdict 并带 needs-human 升级）；改前该断言失败（Fact 零读者，verdict 被写进记录后丢弃），改后通过。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 证据（本轮实测，2026-12-16）
- 判据：`node --test plugin/test/goal-outcome-disposition-consumer.test.mjs` ⇒ `tests 6 / pass 6 / fail 0`（7.0s）。断言落在**真常驻循环写出的** `.quay/goal-round.jsonl` 那条记录的 `goal-ring.value.goalOutcomeDisposition` 上（⛔ 不是内存里的 Fact）。
- 判据能取假：把 `runGoalRound` 的 `value.goalOutcomeDisposition` 删掉（其余不动）⇒ 同一文件 `pass 1 / fail 5`（唯一仍绿的是纯函数臂——它不经过轮）；恢复后 blob 回到原值。
- 负控制：`verdict:"continue"` ⇒ `carry-on` 且 `escalation:null`（见结论就升级会红）；载体缺失 ⇒ `not-evaluated:no-carrier`（与 `carry-on` 不同形）。
- 已有机制半边：生产者的契约明写「The routine still does not ADJUDICATE」，故不是「已有机制在管、只是失败」——缺的是消费者本身，落点就在既有的 goal 环（新增一个相位，不新建文件/载体/进程）。
- scoped 门：`bash scripts/test.sh --for-task gap-meta-goaloutcomedispositionconsumer --allow-thin` ⇒ exit 0（选中 2 个测试文件，`tests 25 / fail 0`）。
- `worker-driver.ts --verify-run` ⇒ `classification:"green"`, exitCode 0。
- `anti-drift-touches-check` ⇒ 3 actual file(s)，全部在声明的 Touches 内。

## 暗轴记录（ADR-007）
- L_D import-graph-check（本 worktree，710 files / 2196 edges）: valueSccs=0, typeSccs=0, reverseEdges=0

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/goal-outcome-disposition-consumer.test.mjs`
- `tasks/gap-meta-goaloutcomedispositionconsumer.md`
