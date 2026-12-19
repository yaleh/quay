---
id: gap-routine-semantic-dedup-scan-is-landed-code-complete-vs-body-landed
title: "semantic-dedup-scan: Shared
  countCompletionCheckboxes+isOuterVerificationItem skeleton but opposite
  polarity (landing evidence vs self-reported completion claim); parameterizable
  r"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
Shared countCompletionCheckboxes+isOuterVerificationItem skeleton but opposite polarity (landing evidence vs self-reported completion claim); parameterizable rather than a straight merge.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797678836105` · ts `2026-12-19T11:13:56.105Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|is-landed-code-complete-vs-body-landed`
- 观测符号：`isLandedCodeComplete`、`isBodyLanded`
- 涉及文件：
- `plugin/scripts/slot-refill.ts:663`
- `plugin/scripts/slot-refill.ts:698`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|is-landed-code-complete-vs-body-landed` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-19T11:13:56.105Z

## 处置与证据

**1. 复核（finding 不是陈旧快照）。** 任务分支的基点是 develop `4f36b8ea3`；在该提交下
`plugin/scripts/slot-refill.ts` 的 `isLandedCodeComplete` / `isBodyLanded` 分别位于 663 / 698 行，
与 finding 的行号逐字吻合。两个函数体除 `total === 0` 一支外完全相同：同样调用
`countCompletionCheckboxes`、同样 `if (!sectionFound) return false`、同样 `checked === total ⇒ true`、
同样 `uncheckedItems.length > 0 && uncheckedItems.every(isOuterVerificationItem)`。

**2. 处置 = 修掉（parameterize，不是 straight merge）。** 共享骨架抽到
`completionClaimedExceptOuter(body, emptyTotalLanded)`（`plugin/scripts/slot-refill.ts:666`）：
唯一分歧支（零复选框极性）变成参数，其余三支只有一份。两个导出保留为薄极性绑定 ——
`isLandedCodeComplete` 绑 `true`（落地即收尾），`isBodyLanded` 绑 `false`（正文自报不算落地证据，
no-checkbox 新任务不得被判 landed）。两个名字不合并：它们回答的是不同问题（派发落地证据 vs 正文自报）。

**3. 可核读数。**
- 骨架副本数：`grep -rn 'uncheckedItems.every(isOuterVerificationItem)' plugin packages` ⇒ 修复后 1 处
  （`plugin/scripts/slot-refill.ts:676`，共享骨架内），修复前 2 处。
- 新增回归用例：`plugin/test/slot-refill-s17.test.mjs` 的 `SHARED SKELETON` —— 断言两个谓词在
  全部共享支（段缺失 / 全勾 / 剩实现项 / 有开 AC 的派发体 / 只剩外层验证）上取值相同，且只在
  `total === 0` 上分歧。实跑：`node --experimental-strip-types --test plugin/test/slot-refill-s17.test.mjs`
  ⇒ 8 pass / 0 fail。
- 消费者回归：`slot-refill-s14/s15/s16` ⇒ 18 pass / 0 fail。`plugin/scripts/fan-in-ac-completion-gate.ts`
  仍只经 `isLandedCodeComplete` 判定（无第二份骨架），`COUNT` 面带照旧来自单源
  `countCompletionCheckboxes`。

**4. 复发面。** probe 只因「两个函数共享同一骨架」而立案；骨架现只有一份，两个导出只剩一行绑定
⇒ 不存在可比较的第二份实现，同一 concept_key 不应再被立案（见 Effect Prediction）。

该轴仍暗,理由:本任务只在 slot-refill.ts 内抽取布尔谓词骨架，未运行 L_D/L_G 仪器，架构轴无新读数

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `is-landed-code-complete-vs-body-landed`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797678836105`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/slot-refill.ts`
- `plugin/test/slot-refill-s17.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-is-landed-code-complete-vs-body-landed.md`