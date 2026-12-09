---
id: gap-routine-semantic-dedup-scan-store-listwithmalformed-four-copies
title: "semantic-dedup-scan: Four Core stores carry the same readdir ->
  parse-in-try/catch -> {file,error} -> stat mtime -> filter -> id-sort walk,
  plus the identical 'list = listWithMalfo"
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
Four Core stores carry the same readdir -> parse-in-try/catch -> {file,error} -> stat mtime -> filter -> id-sort walk, plus the identical 'list = listWithMalformed().items' wrapper; only the filename prefix, filter predicates and parser name differ, and no shared carrier-walk helper exists.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796827307783` · ts `2026-12-09T14:41:47.783Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`listWithMalformed`、`list`、`toViewModel`
- 涉及文件：
- `packages/quay/src/core/adr-store.ts:174`
- `packages/quay/src/core/document-store.ts:114`
- `packages/quay/src/meta-store.ts:124`（探针记作 `core/meta-store.ts`，实际文件在 `packages/quay/src/meta-store.ts`，第 124 行内容一致）
- `packages/quay/src/core/goal-store-reads.ts:192`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract a parameterised carrier-walk (prefix/parse/filter) used by all four stores

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-09T14:41:47.783Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `store-listwithmalformed-four-copies`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796827307783`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/core/adr-store.ts`
- `packages/quay/src/core/document-store.ts`
- `packages/quay/src/meta-store.ts`
- `packages/quay/src/core/goal-store-reads.ts`
- `packages/quay/src/core/frontmatter-store-base.ts`
- `packages/quay/test/frontmatter-store-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-store-listwithmalformed-four-copies.md`
