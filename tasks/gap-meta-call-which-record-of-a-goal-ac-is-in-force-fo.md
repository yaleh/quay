---
id: gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo
title: "Which record of a goal AC is in force for evaluation: the canonical
  store, or goal/<goal> when that branch is ahead?"
status: superseded
labels:
  - meta-human-call
  - meta-driver
parent: null
children: []
extra:
  superseded: true
  superseded_at: 2026-12-26
  superseded_by:
    - gap-meta-record-authority-behind-branch-state
  superseded_reason: 裁定 option (c)：保留 landed 文本为权威；当 goal 分支有更新的 AC 记录/criterion
    时，发可区分的 record-behind-branch 状态，而不是普通 fail（不改行为；停止把红误读成未修缺陷、停止逐轮重派）。a/b
    不采纳。承接 = gap-meta-record-authority-behind-branch-state。2026-12-26 人授权。
---
**PARKED**（2026-12-23，meta-driver 机械立案；等人工裁定，见 ## Finding）：行首标记是机械停放信号——ready-pool-check.isParked 据此把本任务排除出待派池。本任务的 AC 只能由人勾（worker 结构上做不到），放进派发池只会每轮空烧一个 worker 会话。⛔ 本标记不表示任何人已作出裁定。

## Unpark
- **unpark 检查（只读、可直接跑）**：`grep -q '^## 人的裁定' tasks/gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo.md && echo ruled` —— 输出 `ruled` 即表示裁定已写进本任务体的 `## 人的裁定` 段；届时删掉上面的 PARKED 行并按 ## AC 处置。

## Finding
When goal/<goal> carries a newer version of an AC's record (e.g. a repaired criterion) than the canonical checkout the gate reads, must the gate evaluate the branch's text — so a repaired criterion takes effect before its goal merges — or keep the landed text authoritative so unmerged amendments are not in force?

**要人裁决的是什么**：Which record of a goal AC is in force for evaluation: the canonical store, or goal/<goal> when that branch is ahead?
**选项与代价**：(a) Read the branch-ahead record for that AC's own goal: unblocks repaired criteria and ends the strand, but a criterion amended on an unmerged branch becomes countable (gaming surface). (b) Keep the canonical store authoritative and require the amendment to land before it is measured: strict, but the repaired criterion stays red until GOAL-926 completes — the same deadlock AC-324 removed for goal *code*. (c) Keep judging the landed text but emit a distinguishable 'record-behind-branch' state instead of a plain fail: no behaviour change, but the red stops being readable as an unfixed defect and no longer draws repeated owner filings.
**为什么机器不能自决**：Both preferences already exist in writing and collide at exactly this layer: tasks/gap-goal-branch-criteria-evaluated-on-goal-worktree.md pins the criterion's cwd to a detached worktree at goal/<id> tip, while AC-1044 pins 'enforceability' to the canonical git-common-dir store; the round shows the consequence — AC-1047 fails with its pre-fix wording while the repaired criterion sits on goal/GOAL-926. Cannot be auto-driven, because any repair embeds one of these two contradictory rulings (a choice with opposite failure modes), and cannot be proposed as a new AC without first deciding which side the AC would assert.
**若机器自行选错，什么难以撤销**：If branch-ahead text is counted, an AC's criterion can be satisfied by an unlanded amendment and every prior reading keyed to 'landed = in force' becomes incomparable; if the landed store stays authoritative, each repaired criterion stays red until its goal merges and a human must keep adjudicating those reds by hand.
**实测依据**：`divergences[1].reason` = "acceptance failed (exit 1) — UNMET: 6 of 6 artifact-naming draft AC(s) name a file absent from /data/home/yale/work/quay with no todo/ready task carrying goal_ac: AC-1033 (GOAL-926) -> scripts/analysis/goal926-claim-readiness-check.mjs | AC-1 … [truncated, 580 chars of stderr omitted] … plugin/test/claim-shadow-driver-observation.test.mjs | AC-1040 (GOAL-926) -> plugin/test/goal926-multicheckout-validation.test.mjs | AC-1041 (GOAL-926) -> scripts/analysis/goal926-multicheckout-evidence-check.mjs"（meta-driver 机械采集于 2026-12-23T14:13:56Z）

**互相矛盾的既有立场（逐字引用，已机械核对确实存在于对应文件）**：
- `tasks/gap-goal-branch-criteria-evaluated-on-goal-worktree.md`：「该 goal 的 AC（含 I5 复验）以它为 cwd」
- `goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md`：「goal store, not against whichever checkout the criterion happens to run in」

## AC（draft）
- [ ] 人在上述选项中作出选择，并把选择写进本任务体的 `## 人的裁定` 段（若以 DIR 记录该裁定，同时在该段写一行指向该 DIR）—— 上面 unpark 检查读的就是这一段
- [ ] 依该选择产生的后续工作已立案或已落地（⛔ 不以「已回答」本身充当完成）

## DoD（draft）
- [ ] 裁定已记录在可被后续读到的正本里，⛔ 不只存在于本任务的对话中
- [ ] 上面两条互相矛盾的立场中，落败的一方已被就地更正或标注，⛔ 不留着继续制造同一次冲突

## Touches
- `packages/quay/src/goal-store.ts`
- `tasks/gap-meta-call-which-record-of-a-goal-ac-is-in-force-fo.md`