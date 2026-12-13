---
id: gap-routine-semantic-dedup-scan-resolve-acceptance-env-file
title: "semantic-dedup-scan: Identical non-empty-string guard plus resolve
  against workspaceRoot in both Core surfaces differing only in how the provider
  is obtained, and the MCP comment a"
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
Identical non-empty-string guard plus resolve against workspaceRoot in both Core surfaces differing only in how the provider is obtained, and the MCP comment already admits the helper is duplicated from the CLI.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797167444623` · ts `2026-12-13T13:10:44.623Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|resolve-acceptance-env-file`
- 观测符号：`resolveAcceptanceEnvFile`
- 涉及文件：
- `packages/quay/src/cli/shared.ts:110`
- `packages/quay/src/mcp-handlers.ts:630`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract one helper into a shared Core module and have both surfaces delegate, preserving the undefined-when-unset return.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|resolve-acceptance-env-file` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-13T13:10:44.623Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `resolve-acceptance-env-file`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797167444623`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/cli/shared.ts`
- `packages/quay/src/mcp-handlers.ts`
- `tasks/gap-routine-semantic-dedup-scan-resolve-acceptance-env-file.md`