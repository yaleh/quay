---
id: gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se
title: "architecture-analysis: canonical-JSON is implemented 5 times in 3
  semantic families: A (dispatch-gap-profile.ts:176 private +
  execution-throughput-profile.ts:266 exported) is a byt"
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
canonical-JSON is implemented 5 times in 3 semantic families: A (dispatch-gap-profile.ts:176 private + execution-throughput-profile.ts:266 exported) is a byte-identical recursive key-sort + JSON.stringify pair; B (develop-deliver-python-steps.ts:123 + experiment-manifest.ts:167) is a byte-equivalent hand-rolled builder ending JSON.stringify(v ?? null); C (build-evidence-manifest.ts:239) sorts only TOP-LEVEL keys while its docstring at :237 claims 'canonical JSON bytes' — A drops undefined-valued keys, B emits them as null, so hashing one record through A vs B yields different digests

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797168336872` · ts `2026-12-13T13:25:36.872Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-canonical-json-five-implementations-three-semantics`
- 观测符号：`canonicalJson`、`canonicalValue`、`manifestRefForReceipt`
- 涉及文件：
- `plugin/scripts/dispatch-gap-profile.ts:173`
- `plugin/scripts/execution-throughput-profile.ts:266`
- `plugin/scripts/develop-deliver-python-steps.ts:123`
- `plugin/scripts/experiment-manifest.ts:167`
- `plugin/scripts/build-evidence-manifest.ts:239`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
add plugin/scripts/canonical-json-lib.ts beside checker-lib.ts/source-text-lib.ts (no new dir, no entry point moves, so the load-bearing flat surface is untouched) exporting the deep variant, replace the byte-identical A and B pairs with imports, and either deepen C or rename it shallowSortedJson and drop the 'canonical' claim — deepening C changes manifestRefForReceipt digests so it needs a versioned migration; zero cross-file importers of canonicalJson/canonicalValue exist today, so blast radius is these 5 files

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-canonical-json-five-implementations-three-semantics` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-13T13:25:36.872Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-canonical-json-five-implementations-three-semantics`（routine `architecture-analysis`，runId `architecture-analysis-1797168336872`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/dispatch-gap-profile.ts`
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/develop-deliver-python-steps.ts`
- `plugin/scripts/experiment-manifest.ts`
- `plugin/scripts/build-evidence-manifest.ts`
- `tasks/gap-routine-architecture-analysis-dup-canonical-json-five-implementations-three-se.md`