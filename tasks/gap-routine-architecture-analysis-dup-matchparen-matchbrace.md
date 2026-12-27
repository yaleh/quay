---
id: gap-routine-architecture-analysis-dup-matchparen-matchbrace
title: "architecture-analysis: archguard group 4a92388c48876948 (89 tokens / 9
  statements / 11 lines): diffing the two bodies shows only the function name
  and the two bracket literals diff"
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
archguard group 4a92388c48876948 (89 tokens / 9 statements / 11 lines): diffing the two bodies shows only the function name and the two bracket literals differ — same mask-blanked depth scan, same -1 sentinel; both are live with 6 call sites (:238,:286,:294 / :294,:323) and the pair has zero prior adjudications in .quay/routine-findings.jsonl.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798373729091` · ts `2026-12-27T12:15:29.091Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-matchParen-matchBrace`
- 观测符号：`matchParen`、`matchBrace`
- 涉及文件：
- `plugin/scripts/sha256-single-home-census.ts:138`
- `plugin/scripts/sha256-single-home-census.ts:151`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
Extract `matchDelimiter(code, open, openCh, closeCh)` and keep matchParen/matchBrace as one-line wrappers; AC = archguard_detect_duplicates on scope 4747cc54 no longer pairs them AND the 6 call sites plus `node --test` for sha256-single-home-census stay green.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-matchParen-matchBrace` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T12:15:29.091Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-matchParen-matchBrace`（routine `architecture-analysis`，runId `architecture-analysis-1798373729091`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/sha256-single-home-census.ts`
- `tasks/gap-routine-architecture-analysis-dup-matchparen-matchbrace.md`