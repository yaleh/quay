---
id: gap-meta-readgoaloutcomedisposition
title: goalOutcome escalation is written every round and read by nobody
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
`readGoalOutcomeDisposition` (plugin/scripts/goal-driver.ts) computes an `escalate-needs-human` action for a negative goal-level verdict and writes `goalOutcomeDisposition` into the goal-round record every round — but grep shows that field has no production reader: plugin/scripts/meta-driver.ts never reads it, so the escalation reaches no actor at all. That is exactly why the same four ACs have now carried repeatCount 7 with an unchanged status, and why the section's own stated defect ('the Fact had ZERO readers') was only moved one layer out.

本轮读数（divergences[0].repeatCount）= `7`，采于 2026-12-17T15:51:27Z，由 meta-driver 机械采集。
涉及机制关键词：`readGoalOutcomeDisposition`（立案前已搜既有任务，无人认领）。

## 落到哪（实现面）
修的是**已有机制**，⛔ 不新建并行机制：生产者（goal driver ⑤c）与载体（`.quay/goal-round.jsonl` 的
`goal-ring.value.goalOutcomeDisposition`）都原样沿用，缺的只是消费者。改动落在 meta-driver 的读数层：
- `deriveGoalOutcomeDisposition(carrier, records)`：取**最新一条**带 `goal-ring` 的轮记录（⛔ 不往更旧的轮回溯），
  把载体的 action/verdict/升级理由/窗口**原样**带出，并用**本轮** store 的 status 重新核准收件人——
  目标已不 active ⇒ `disposed-since`（人已处置过，再升级一次是假陈述）。
- 进 `MetaRoundReadings.goalOutcomeDisposition` + 轮记录（生产载体上可见「本层读到没有」）。
- 进 digest（`goaloutcome:<action>` / `goaloutcome:u:<cause>`）：**否则升级出现时摘要不变 ⇒ 语义半不被唤醒
  ⇒ 读数仍然到不了人**（这正是本任务的缺陷形态；兄弟教训 `gap-meta-readingsdigestpartsforparking`）。
- probe 规格声明该键并把 `escalate-needs-human` 路由到 `decisions`（下一步归人：重定义目标/退役/判测量无效）。

## Acceptance Criteria
- [x] `node --test plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs` ⇒ Given a fixture goal-round carrier whose goalOutcome disposition is escalate-needs-human for a goal the store still has `active`, collectReadings() exposes a goalOutcomeDisposition object naming that goal id and verdict; and as a negative control, a carrier whose verdict is `achieved` yields no escalation — so the assertion cannot pass vacuously.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 证据（本轮实测，2026-12-18）
- 判据：`node --test plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs` ⇒ `tests 7 / pass 7 / fail 0`（3.6s）。正臂走**真** `collectReadings()`（store 经真 goal-store CLI 读，载体是磁盘上的 `.quay/goal-round.jsonl`），断言 `readings.goalOutcomeDisposition` 点名 `GOAL-918` / `not-achieved` 且带 `escalation{target:"human",kind:"needs-human"}`。
- 判据能取假（实跑的负控制）：把 `collectReadings` 返回对象里的 `goalOutcomeDisposition` 一行删掉（其余不动）⇒ 正臂 `✖`；恢复后 `pass 7/fail 0`。改前该键**根本不存在**，所以正臂在改动前的树上必红。
- 负控制：verdict=`achieved`（载体 action `concluded`）⇒ `escalation:null`、`action:concluded`——与正臂**只**差 verdict，见到 block 就升级会红。
- 非空转：正/负两臂的 `readingsDigest` 不同（升级出现/消失会唤醒语义半）；同一处置重复采集摘要相同（⛔ 靠时间戳让闸恒变）。
- 收件人重核准：同一张 not-achieved 载体 + store 里 goal 已 `achieved` ⇒ `disposed-since`、无升级。
- 三态：无轮记录 ⇒ `not-evaluated:no-round-record`；闭集外 verdict ⇒ `unknown-verdict`；载体读不懂 ⇒ `carrier-unreadable:<code>`——三者都与「查过且无需动作」不同形。
- 既有用例：`node --test plugin/test/meta-driver.test.mjs` ⇒ `tests 228 / pass 228 / fail 0`（digest golden 因新增一维**有意**重钉一次，同该测试注释里前两次重钉的先例）。
- scoped 门：`bash scripts/test.sh --for-task gap-meta-readgoaloutcomedisposition --allow-thin` ⇒ exit 0（`tests 235 / fail 0`）。
- `worker-driver.ts --verify-run` ⇒ `classification:"green"`, exitCode 0, mustFix []。
- `anti-drift-touches-check --merge-target develop` ⇒ 4 actual file(s)，全部在声明的 Touches 内。
- `registry-bare-filename-scan --check` ⇒ exit 0（无死集脚本被裸文件名 pin）。

## 暗轴记录（ADR-007）
- L_D import-graph-check（本 worktree）: files=721, edges=2258, valueSccs=0, typeSccs=0, reverseEdges=0

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/meta-driver-goal-outcome-disposition-reading.test.mjs`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-readgoaloutcomedisposition.md`