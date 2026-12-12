---
id: gap-routine-semantic-dedup-scan-main-entry-guard-divergence
title: "semantic-dedup-scan: 245 files define main but only 194 reference
  isDirectEntry; 33 files still compare import.meta.url or
  fileURLToPath(import.meta.url) against process.argv[1] wi"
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
245 files define main but only 194 reference isDirectEntry; 33 files still compare import.meta.url or fileURLToPath(import.meta.url) against process.argv[1] without the shared guard, the exact pattern isDirectEntry's header documents as broken for dist bundles.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797055050918` · ts `2026-12-12T05:57:30.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|main-entry-guard-divergence`
- 观测符号：`isDirectEntry`、`main`
- 涉及文件：
- `plugin/scripts/gate-script-base.ts:1055`
- `plugin/scripts/axis-generator.ts:424`
- `plugin/scripts/checked-in-write-check.ts:520`
- `plugin/scripts/dual-source-check.ts:98`
- `plugin/scripts/loop-complete-task.ts:161`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
Convert the 33 URL-compare tails to isDirectEntry; do not extract a monolithic runCli.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|main-entry-guard-divergence` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T05:57:30.918Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `main-entry-guard-divergence`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797055050918`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/axis-generator.ts`
- `plugin/scripts/checked-in-write-check.ts`
- `plugin/scripts/dual-source-check.ts`
- `plugin/scripts/loop-complete-task.ts`
- `tasks/gap-routine-semantic-dedup-scan-main-entry-guard-divergence.md`