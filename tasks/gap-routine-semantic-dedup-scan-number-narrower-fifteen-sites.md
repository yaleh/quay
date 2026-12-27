---
id: gap-routine-semantic-dedup-scan-number-narrower-fifteen-sites
title: "semantic-dedup-scan: Identical body `typeof v === 'number' &&
  Number.isFinite(v) ? v : null` under four different names at 15 sites,
  declared twice inside one file (liveness.ts:687"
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
Identical body `typeof v === 'number' && Number.isFinite(v) ? v : null` under four different names at 15 sites, declared twice inside one file (liveness.ts:687 and :732); neither gate-script-base.ts nor any kernel leaf exports a number-narrower, so no canonical home exists.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798371646316` · ts `2026-12-27T11:40:46.316Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|number-narrower-fifteen-sites`
- 观测符号：`num`、`numeric`、`numOf`、`asNum`、`numOrNull`
- 涉及文件：
- `plugin/scripts/archguard-runner.ts:526`
- `plugin/scripts/dispatch-gap-profile.ts:153`
- `plugin/scripts/duration-report.ts:236`
- `plugin/scripts/fan-in-critical-path.ts:209`
- `plugin/scripts/suite-evidence-report.ts:302`
- `plugin/scripts/throughput-ab.ts:2102`
- `packages/quay/src/observation/liveness.ts:687`
- `packages/quay/src/observation/liveness.ts:732`
- `packages/quay/src/observation/records.ts:148`
- `packages/quay/src/serve/feat/serve-tests.ts:67`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|number-narrower-fifteen-sites` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-27T11:40:46.316Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `number-narrower-fifteen-sites`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798371646316`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/archguard-runner.ts`
- `plugin/scripts/dispatch-gap-profile.ts`
- `plugin/scripts/duration-report.ts`
- `plugin/scripts/fan-in-critical-path.ts`
- `plugin/scripts/suite-evidence-report.ts`
- `plugin/scripts/throughput-ab.ts`
- `packages/quay/src/observation/liveness.ts`
- `packages/quay/src/observation/records.ts`
- `packages/quay/src/serve/feat/serve-tests.ts`
- `tasks/gap-routine-semantic-dedup-scan-number-narrower-fifteen-sites.md`