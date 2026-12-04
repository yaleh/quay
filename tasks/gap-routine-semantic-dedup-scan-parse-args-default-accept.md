---
id: gap-routine-semantic-dedup-scan-parse-args-default-accept
title: "semantic-dedup-scan: The 23 non-canonical parseArgs are thin adapters
  (zero hand-rolled token loops), but 7 specs OMIT the unknown key and therefore
  inherit the default 'accept' at"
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
The 23 non-canonical parseArgs are thin adapters (zero hand-rolled token loops), but 7 specs OMIT the unknown key and therefore inherit the default 'accept' at gate-script-base.ts:179, where a typo'd `--flag VALUE` is silently stored AND its next token consumed (gate-script-base.ts:215-217) — the exact token-eating hazard; a further 58 files hand-scan argv outside the ratchet's module-level-symbol predicate.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796348300198` · ts `2026-12-04T01:38:20.198Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`parseArgs`、`baseParseArgs`
- 涉及文件：
- `plugin/scripts/gate-script-base.ts:175`
- `plugin/scripts/perfile-failure-rate.ts:281`
- `plugin/scripts/psi-window-join.ts:156`
- `plugin/scripts/self-report-vocab-check.ts:139`
- `plugin/scripts/psi-failure-correlation-check.ts:200`
- `plugin/scripts/workflow-invariant-ownership.mjs:30`
- `plugin/scripts/workflow-metadata-conformance.mjs:712`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-04T01:38:20.198Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `parse-args-default-accept`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796348300198`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/gate-script-base.ts`
- `plugin/scripts/perfile-failure-rate.ts`
- `plugin/scripts/psi-window-join.ts`
- `plugin/scripts/self-report-vocab-check.ts`
- `plugin/scripts/psi-failure-correlation-check.ts`
- `plugin/scripts/workflow-invariant-ownership.mjs`
- `plugin/scripts/workflow-metadata-conformance.mjs`
- `tasks/gap-routine-semantic-dedup-scan-parse-args-default-accept.md`