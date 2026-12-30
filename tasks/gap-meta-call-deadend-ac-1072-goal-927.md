---
id: gap-meta-call-deadend-ac-1072-goal-927
title: 死局交人：AC-1072（GOAL-927）立案连续去重空手，梯子已到 exhausted
status: needs-human
labels:
  - meta-human-call
  - goal-driver
  - dead-end
parent: null
children: []
extra: {}
goal_ac: AC-1072
---
**PARKED**（2026-12-30，goal-driver 机械立案；等人工处置，见 ## Finding）：行首标记是机械停放信号——ready-pool-check.isParked 据此把本任务排除出待派池。本任务没有可被 worker 执行的 AC（处置是判断，不是计算），放进派发池只会每轮空烧一个 worker 会话。⛔ 本标记不表示任何人已作出处置。

## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-deadend-ac-1072-goal-927.md && echo ruled` —— 输出 `ruled` 即表示处置已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
**梯子已经把这条 AC 的立案判死，现在缺的是一个人能裁的对象。** 逐字读数（goal-driver 机械采集于 2026-12-30T14:58:25.170Z）：

- AC：`AC-1072`（所属 goal `GOAL-927`）
- 梯级：`rung: exhausted` / `action: ask-human` —— 连续 `attempts: 2` 次立案都因去重空手（`not-filed / deduped-by-skill`）
- 上次立案 agent 看到的缺口态：`gapState: active-goal-violated`
- 挡下立案的既有认领（此前的载体，已 done/superseded）：`blockedBy: ["gap-ac1072-achieved-carrier-binding-regeneration-at-landing","gap-meta-achievedinvariantself"]`
- 最近一次死局终态时刻：`lastAt: 2026-12-27T07:05:14.422Z`

**为什么机器不能自决**：这条 AC 的缺口态是「判据此刻为假」，而此前挂过它的载体都已结束；再派一个
立案 agent 只会撞同一批既有认领（`blockedBy`）并再次空手——梯子连撞两次后已把它挡成 `dead-end`
（`nextEligibleAt: null`，⛔ 不再排期）。剩下的可能性只有人知道：是判据该重定、还是这条 AC 该退役、
还是把「此刻为假」这一条本身接受为终局。

**合法终局（按情况选一条，写进 `## 人的裁定`）**：
1. **判据重新为真**：修好该 AC 的 criterion 使其实跑 pass ⇒ 下一轮 goal-driver 的 I2 机械把 AC 翻
   `achieved`（⛔ 不需要你手改 AC 状态）；随后本载体按 `## AC` 处置。
2. **`superseded`（重定范围/退役该 AC）**：在 AC 记录或新任务里写明理由，再把本任务置 `superseded`。
3. **`standing` / `frozen` 臂另可 `long-term: true`**：把该 AC 显式声明为常设/冻结语义，让复验域
   承接它（届时它不再是「没人管」的违反态，而是一条被声明过的常驻不变式）。

⛔ 不要把本任务改成 `ready` 来「让流水线处理它」：它没有可执行的 AC，派给 worker 只会 exited-not-landed。

## AC（draft）
- [ ] 人在上面三条合法终局中选一条，并把选择与理由写进本任务体的 `## 人的裁定` 段（上面 unpark 检查读的就是这一段）
- [ ] 该选择已落地到它自己的正本（判据改好 / AC 记录退役 / `long-term` 已声明），⛔ 不以「已裁定」本身充当完成

## DoD（draft）
- [ ] `## 人的裁定` 段存在且 `grep -q '^## 人的裁定'` 能读到（一条能取假的读数）
- [ ] 判据或 AC 记录里的对应改动可被下一轮 goal-driver 读到（⛔ 只存在于本任务的对话里）

## Touches
- `tasks/gap-meta-call-deadend-ac-1072-goal-927.md`