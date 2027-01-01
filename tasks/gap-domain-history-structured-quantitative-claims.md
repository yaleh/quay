---
id: gap-domain-history-structured-quantitative-claims
title: "domain-history: 数量/范围搬进结构化字段并由判据核对，不再只写在散文里"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

最新一跑（quay-cohort `rep-20270101T061738Z-852dd9`，prompt v11）独立复核 32 条：27 supported、5 adverse。其中 **4 条是散文里的数字或范围**，且都不是"看错"，而是**根本没被任何判据约束**：

- `dev:contract-capabilities`：「**两次** attempt 在 step=suite 以 HARD RED 结束」——记录里**一次**；另一次停在 `step=ac-precheck`，根本没走到 suite。
- `dev:identity-legacy-report-compat`：「**五个**文件记为 shipped（… analyzer.ts …）」——说五个**列了六个**，且 `analyzer.ts` 在冻结任务里只出现在 `## Touches`、不在 shipped 列表。
- `rel:c79eff9b93b26135`：「两个任务在**本 unit 之外**」——两个都在 unit 内，越界计数为 **0**。
- `open:goal-commit-attempt-facts#2`：「该任务**不在本 unit** 的冻结材料里、状态不可见」——它是 10 个冻结任务之一，状态 `done`。

同一跑里**结构化claim 的整件检查是 0 错**：311/311 引用、9/9 `depends_on` 方向、60/60 机械开放项、10/10 状态、5/5 主题。差别不在模型能力，而在**有没有判据**。

本任务把这两类断言搬进可校验的结构，使它们从"散文里的一句话"变成"必须对得上的字段"。

## Plan

1. 契约新增结构化主张集合（例如 `counts: [{ family, value, refs? }]` 与 `scope: [{ subject, inUnit }]`，或等价的具名结构）。这些字段是**唯一**允许出现数量/归属断言的地方。
2. 判据（零容错，具名拒绝）：
   - `counts[].value` 必须等于冻结该族的 `recordCount`（或其所列 refs 的实际条数），不符即拒绝，点名族与两个数字。
   - `scope[].subject` 必须是本 unit 内的 ref 或冻结语料中存在的 ref；`inUnit` 必须与冻结的 unit 成员表一致，不符即拒绝。
3. 报告渲染：数量与归属的**句子由这些字段生成**，⛔ 不从自由散文复制——这样散文写错也不会进入报告。
4. 散文本身不追 0（政策如此），但**不得再承载数量与归属断言**：prompt 明确"数字与内外归属只能进结构化字段"。⛔ 不改 `TASK_SECTION_EXCERPT_CHARS` / `FACT_PRINT_LIMIT`。

## AC

- [ ] `bash scripts/test.sh plugin/test/domain-history-structured-claims.test.mjs` 退出码 0，含四臂：`ARM COUNT-MISMATCH-REFUSED`、`ARM COUNT-MATCH-ACCEPTED`、`ARM SCOPE-MISMATCH-REFUSED`、`ARM SCOPE-MATCH-ACCEPTED`
- [ ] 两个 ACCEPTED 臂是负控制：正确的数量与归属**必须被接受**（判据不误杀）
- [ ] 报告渲染断言：数量句由 `counts[]` 生成——把 `counts[].value` 改一个数，渲染输出跟着变；散文里同样的数改了**不影响**输出（证明不是从散文复制的）
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红

## DoD

- [ ] 判据能取假：分别关掉数量核对与归属核对 ⇒ 对应臂各红（读数记进任务体）
- [ ] 变更落在 develop，`task_check` 返回 `ok:true`
- [ ] 任务体记录上面四条 adverse 的逐字读数作为因果证据

## Touches

- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/compact-answer.ts
- packages/quay/src/semantic/domain-history/task-prompts.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- packages/quay/src/report/report-service.ts
- plugin/test/domain-history-structured-claims.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- tasks/gap-domain-history-structured-quantitative-claims.md

## 政策依据

2027-01-01 采纳的取舍：**结构化 0 容错；散文不追 0，靠缩小散文面降错。** 本任务是把散文面缩小的第一步（数量与归属），也是收益最大的一步：今天的 adverse 里约一半属于这一类。