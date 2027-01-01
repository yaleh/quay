---
id: gap-routine-architecture-analysis-duplicate-two-probe-regex-helper-linets-staticbl
title: "architecture-analysis: both bodies are `const m = /re/.exec(line); if
  (m) return m[1];` twice then `return null` — a Type-2 structural clone
  (identifiers and regex literals normali"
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
both bodies are `const m = /re/.exec(line); if (m) return m[1];` twice then `return null` — a Type-2 structural clone (identifiers and regex literals normalized) whose only per-site content is the two regexes

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798815247515` · ts `2027-01-01T14:54:07.515Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact`
- 观测符号：`lineTs`、`staticBlockNamedArtifact`
- 涉及文件：
- `plugin/scripts/oom-classify.ts:116`
- `plugin/scripts/worker-retry-exemption.ts:143`
- kind：`duplication`
- verdict：`confirmed by two independent instruments (archguard duplicate group hash ecc7ffbd7e, 56 tokens, 2 members, 7 savable lines; a normalized-body scan of 286 packages .ts + 404 plugin/scripts .ts found the identical shape `PROBE(src); PROBE(src); return null` and N=2 repo-wide)`

## Requested action
extract one helper (e.g. `firstCaptured(line, [re1, re2])`) next to the other line-probe helpers in plugin/scripts, keeping each call site's regex literals; a scoped duplicate re-run of scope 4747cc54 must report 0 groups

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T14:54:07.515Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact`（routine `architecture-analysis`，runId `architecture-analysis-1798815247515`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/oom-classify.ts`
- `plugin/scripts/worker-retry-exemption.ts`
- `plugin/scripts/line-probe-lib.ts`
- `plugin/test/line-probe-lib.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-routine-architecture-analysis-duplicate-two-probe-regex-helper-linets-staticbl.md`
