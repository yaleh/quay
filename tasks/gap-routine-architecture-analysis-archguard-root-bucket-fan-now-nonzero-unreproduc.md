---
id: gap-routine-architecture-analysis-archguard-root-bucket-fan-now-nonzero-unreproduc
title: "architecture-analysis: The documented shape of the root-bucket defect
  (fanIn/fanOut structurally 0/0) has changed: on scope 26b300e9
  @2026-12-25T11:54:27Z detect_god_packages now e"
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
The documented shape of the root-bucket defect (fanIn/fanOut structurally 0/0) has changed: on scope 26b300e9 @2026-12-25T11:54:27Z detect_god_packages now emits (root) fanIn=1555 fanOut=278 over 33 files/322 entities, yet archguard_get_package_metrics on the same scope lists 51 packages with no root aggregate and a maximum fanIn of 573 (serve/view), and the 28 root-file pseudo-packages it does expose sum to fanIn≈433 (fanOut≈705) — so 1555/278 reproduces under neither documented counting rule and reads as a legitimate god-package signal while remaining underivable.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798199650135` · ts `2026-12-25T11:54:10.135Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|archguard-root-bucket-fan-now-nonzero-unreproducible`
- 观测符号：`detect_god_packages`、`get_package_metrics`、`(root)`
- 涉及文件：
- `.archguard/query/manifest.json:1`
- `packages/quay/src/observation.ts:1`
- kind：`instrument`
- verdict：`not-evaluated`

## Requested action
Do not treat (root) 1555/278 as a reading: either re-derive it with the documented mapping (root source files → (root) bucket, intra-bucket edges dropped) and show the reproduced number, or record (root) as not-evaluated with this reason; separately refresh the probe spec's KNOWN DEFECT clause, which still asserts 0/0, and verify the clause's claim against a live call before committing.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|archguard-root-bucket-fan-now-nonzero-unreproducible` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:54:10.135Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `archguard-root-bucket-fan-now-nonzero-unreproducible`（routine `architecture-analysis`，runId `architecture-analysis-1798199650135`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `.archguard/query/manifest.json`
- `packages/quay/src/observation.ts`
- `tasks/gap-routine-architecture-analysis-archguard-root-bucket-fan-now-nonzero-unreproduc.md`