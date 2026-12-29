---
id: gap-routine-semantic-dedup-scan-parse-release-config-twin
title: "semantic-dedup-scan: Two copies of the `release:` shape judge — the
  plugin copy's own doc calls itself 'The single shape judge (twin of
  parseReleaseConfig)' — with the same eight r"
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
Two copies of the `release:` shape judge — the plugin copy's own doc calls itself 'The single shape judge (twin of parseReleaseConfig)' — with the same eight reason strings but non-identical bodies (2562 vs 2441 normalized chars), so a checker and Core can disagree about what a valid `release:` block is

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798544557602` · ts `2026-12-29T11:42:37.602Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|parse-release-config-twin`
- 观测符号：`parseReleaseConfig`
- 涉及文件：
- `plugin/scripts/release-model-check.ts:92`
- `packages/quay/src/core/config.ts:169`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
unify — make the plugin copy delegate, or pin parity with a mechanical test

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|parse-release-config-twin` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T11:42:37.602Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `parse-release-config-twin`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798544557602`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/release-model-check.ts`
- `packages/quay/src/core/config.ts`
- `tasks/gap-routine-semantic-dedup-scan-parse-release-config-twin.md`