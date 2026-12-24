---
id: gap-routine-semantic-dedup-scan-mcp-server-bootstrap
title: "semantic-dedup-scan: Per-provider entrypoints are the intended ABI shape
  but the registration/bootstrap scaffolding is copy-pasted and already drifted:
  native/github/core wire stdi"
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
Per-provider entrypoints are the intended ABI shape but the registration/bootstrap scaffolding is copy-pasted and already drifted: native/github/core wire stdin-close shutdown, backlog does not, and core additionally monkey-patches console.log onto stderr.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798112340226` · ts `2026-12-24T11:39:00.226Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|mcp-server-bootstrap`
- 观测符号：`startMcpServer`
- 涉及文件：
- `packages/quay-backlog/src/mcp-server.ts:16`
- `packages/quay-github/src/mcp-server.ts:18`
- `packages/quay-native/src/mcp-server.ts:88`
- `packages/quay/src/mcp-server.ts:351`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|mcp-server-bootstrap` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-24T11:39:00.226Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `mcp-server-bootstrap`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798112340226`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay-backlog/src/mcp-server.ts`
- `packages/quay-github/src/mcp-server.ts`
- `packages/quay-native/src/mcp-server.ts`
- `packages/quay/src/mcp-server.ts`
- `tasks/gap-routine-semantic-dedup-scan-mcp-server-bootstrap.md`