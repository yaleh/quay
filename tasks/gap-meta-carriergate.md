---
id: gap-meta-carriergate
title: needs-human 裁定载体没有身份判重：同一 AC 的人工裁定被立案三次
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
fileDecisions 对 proposal 载体用 findingKey 判重，但 needs-human-task 分支（carrierGate → renderHumanCallBody → createTask）没有任何判重，id 由标题 slug 派生 ⇒ 同一 AC-936 人工裁定被逐字重述后立成三个 open 任务（gap-meta-call-ac-936-goal-914、gap-meta-call-ac-936-needs-a-human-run-goal-request-in、gap-meta-call-ac-936-goal-914-103），且上一轮 meta-driver 的 lastRecommendation 自己就写着再报一条将是第三个重复；要求身份判重（同一 goal/AC + 同一证据的裁定只有一条 open 任务，命中时拒并报出既有 task id），⛔ 不是 2026-09-06 否决的「数量背压/名额」。

本轮读数（divergences.AC-936.repeatCount）= `73`，采于 2026-12-05T23:32:41Z，由 meta-driver 机械采集。
涉及机制关键词：`carrierGate`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `bash -c 'set -o pipefail; node --test --test-reporter=tap plugin/test/meta-driver-human-call-dedup.test.mjs | grep -qE "^# pass [1-9]"'` ⇒ 新测试实跑通过：同一 (goal,AC)+证据的第二个措辞不同的裁定被拒并指明既有 open 任务的 id，而一个真正不同的裁定仍能立案——身份判重，不是配额；判据在文件缺失或测试为空时也会红（要求 ≥1 个通过的 test）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-human-call-dedup.test.mjs`
- `tasks/gap-meta-carriergate.md`