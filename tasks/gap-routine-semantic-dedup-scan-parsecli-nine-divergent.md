---
id: gap-routine-semantic-dedup-scan-parsecli-nine-divergent
title: "semantic-dedup-scan: Nine flag scanners with four error conventions
  ({error}, null, {ok:false}, throw), three help conventions (inline
  process.exit(0), help:true, null) and two arg"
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
Nine flag scanners with four error conventions ({error}, null, {ok:false}, throw), three help conventions (inline process.exit(0), help:true, null) and two argv index bases (i=0 vs i=2), all re-deriving what baseParseArgs already offers via errors:return, help:return and string[].

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798717507069` · ts `2026-12-31T11:45:07.069Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|parsecli-nine-divergent`
- 观测符号：`parseCli`
- 涉及文件：
- `plugin/scripts/carrier-retention.ts:860`
- `plugin/scripts/checker-mutation-check.ts:1126`
- `plugin/scripts/dev-stats-collect.ts:348`
- `plugin/scripts/dispatch-gap-profile.ts:1885`
- `plugin/scripts/execution-throughput-profile.ts:1975`
- `plugin/scripts/fan-in-push-lag-check.ts:538`
- `plugin/scripts/release-model-check.ts:409`
- `plugin/scripts/suite-round-memory-projection-check.ts:475`
- `packages/quay/src/semantic/graph/graph-projection.ts:1714`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract - migrate the nine onto gate-script-base parseArgs with a per-caller spec.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|parsecli-nine-divergent` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T11:45:07.069Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `parsecli-nine-divergent`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798717507069`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/carrier-retention.ts`
- `plugin/scripts/checker-mutation-check.ts`
- `plugin/scripts/dev-stats-collect.ts`
- `plugin/scripts/dispatch-gap-profile.ts`
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/fan-in-push-lag-check.ts`
- `plugin/scripts/release-model-check.ts`
- `plugin/scripts/suite-round-memory-projection-check.ts`
- `packages/quay/src/semantic/graph/graph-projection.ts`
- `plugin/test/gate-script-base-adoption.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-parsecli-nine-divergent.md`
