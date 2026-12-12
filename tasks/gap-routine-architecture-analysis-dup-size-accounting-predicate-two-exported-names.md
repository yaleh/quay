---
id: gap-routine-architecture-analysis-dup-size-accounting-predicate-two-exported-names
title: "architecture-analysis: archguard detect_duplicates group
  0c7c6ff704df3bba (82 tokens / 6 statements) shows the same exclusion rule
  (tasks/, goals/, .quay/, lockfiles) byte-identica"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
archguard detect_duplicates group 0c7c6ff704df3bba (82 tokens / 6 statements) shows the same exclusion rule (tasks/, goals/, .quay/, lockfiles) byte-identical under two exported names in its two consumers, so a one-sided edit silently splits the throughput profile's changed-lines 口径 from the granularity advice's size 口径.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797055551496` · ts `2026-12-12T06:05:51.496Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-size-accounting-predicate-two-exported-names`
- 观测符号：`countsTowardSize`、`countsTowardChangedLines`
- 涉及文件：
- `plugin/scripts/execution-throughput-profile.ts:721`
- `plugin/scripts/task-granularity-advice.ts:102`
- kind：`duplication`
- verdict：`real-duplication`

## Requested action
Keep one exported predicate and re-export the other name as an alias over it, with a shared table-driven test of the excluded prefixes/lockfile names.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-size-accounting-predicate-two-exported-names` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T06:05:51.496Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-size-accounting-predicate-two-exported-names`（routine `architecture-analysis`，runId `architecture-analysis-1797055551496`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/task-granularity-advice.ts`
- `tasks/gap-routine-architecture-analysis-dup-size-accounting-predicate-two-exported-names.md`