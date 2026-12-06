---
id: gap-routine-semantic-dedup-scan-provider-connect-quad
title: "semantic-dedup-scan: Resolve-config→connect-provider block copied four
  times (CLI, MCP, withProvider, serve); bodies differ only in return shape."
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
Resolve-config→connect-provider block copied four times (CLI, MCP, withProvider, serve); bodies differ only in return shape.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796485979137` · ts `2026-12-05T15:52:59.137Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`connectNamedProvider`、`connectToProvider`、`withProvider`
- 涉及文件：
- `packages/quay/src/cli/shared.ts:216`
- `packages/quay/src/mcp-server.ts:72`
- `packages/quay/src/cli/shared.ts:169`
- `packages/quay/src/serve/serve.ts:622`
- kind：`other`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-05T15:52:59.137Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `provider-connect-quad`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796485979137`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/cli/shared.ts`
- `packages/quay/src/mcp-server.ts`
- `packages/quay/src/serve/serve.ts`
- `packages/quay/src/provider-connect.ts`
- `packages/quay/test/provider-connect-single-copy.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-provider-connect-quad.md`
