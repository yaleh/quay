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
- [x] `bash -c 'set -o pipefail; node --test --test-reporter=tap plugin/test/meta-driver-human-call-dedup.test.mjs | grep -qE "^# pass [1-9]"'` ⇒ 新测试实跑通过：同一 (goal,AC)+证据的第二个措辞不同的裁定被拒并指明既有 open 任务的 id，而一个真正不同的裁定仍能立案——身份判重，不是配额；判据在文件缺失或测试为空时也会红（要求 ≥1 个通过的 test）。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## 落地与证据
- **结论**：不存在既有的裁定判重机制（proposal 载体的 findingKey 只覆盖 carrier=goal；needs-human 分支是裸 createTask）。修在**同一条立案路径** `fileDecisions` 内，⛔ 未新建并行机制。
- **实现**（`plugin/scripts/meta-driver.ts`）：新增 `humanCallIdentity`（身份 = conflict 的 (source,quote) 集合，trim/去重/排序，顺序无关；<2 段 ⇒ null）、`humanCallIdentityFromBody`（从 `renderHumanCallBody` 渲染的逐字引用行读回身份，写/读同一半边）、`scanOpenHumanCalls`（扫 tasks/ 下未关闭的 `meta-human-call`，`evaluated:false` = 板读不了，与「扫过 0 条」不同值）；`fileDecisions` 的 needs-human 分支在 createTask 前判重，命中 ⇒ 拒并点名既有 task id。⛔ 不含 title/evidenceKey 的措辞（把措辞算进身份正是三次立案的成因）。同轮新立的那条也进判重集。
- **判据实跑**（worktree `/home/yale/work/quay-worktrees/gap-meta-carriergate`）：
  - `bash -c 'set -o pipefail; node --test --test-reporter=tap plugin/test/meta-driver-human-call-dedup.test.mjs | grep -qE "^# pass [1-9]"'` ⇒ exit 0；TAP 读数 `# tests 5 / # pass 5 / # fail 0`。
  - 文件缺失对照：同一命令指向不存在的测试文件 ⇒ exit 1（判据不是恒真）。
  - **突变负控制**：把判重比较改成恒 false（`c.identity === identity` → `find(() => false)`）⇒ TAP `# pass 3 / # fail 2`（两条 fileDecisions 用例红），还原后 `# pass 5 / # fail 0`。
  - 端到端臂走**真** `quay-native task create`（`QUAY_NATIVE_TASKS_DIR` 指向临时 dir）：第一条裁定落成任务文件；第二轮重述被拒且不新增文件；第三轮不同裁定落成第二个文件。
  - 既有套件回归：`node --test plugin/test/meta-driver.test.mjs` ⇒ `# tests 201 / # pass 201 / # fail 0`；`npx tsc --noEmit -p tsconfig.json` ⇒ exit 0。
- **ADR-007 暗轴**：本任务未新增或改变包间依赖边（只复用既有 import），故走免责形，声明见下一行。
该轴仍暗,理由:本次改动只在 meta-driver.ts 内新增纯函数并复用既有 import（fs/path/escapeRegExp），未新增或改变任何包间依赖边，依赖结构与循环读数不受本次改动影响。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver-human-call-dedup.test.mjs`
- `tasks/gap-meta-carriergate.md`