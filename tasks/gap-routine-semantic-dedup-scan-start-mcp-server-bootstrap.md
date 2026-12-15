---
id: gap-routine-semantic-dedup-scan-start-mcp-server-bootstrap
title: "semantic-dedup-scan: Per-provider entries are the intended ABI shape,
  but the bootstrap scaffolding is copy-paste and already drifted:
  native/github/core install the stdin-close sh"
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
Per-provider entries are the intended ABI shape, but the bootstrap scaffolding is copy-paste and already drifted: native/github/core install the stdin-close shutdown, backlog does not.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797348992009` · ts `2026-12-15T15:36:32.009Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|start-mcp-server-bootstrap`
- 观测符号：`startMcpServer`
- 涉及文件：
- `packages/quay/src/mcp-server.ts:351`
- `packages/quay-backlog/src/mcp-server.ts:16`
- `packages/quay-native/src/mcp-server.ts:85`
- `packages/quay-github/src/mcp-server.ts:18`
- kind：`same-symbol-multi-file`
- verdict：`divergent-implementation`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|start-mcp-server-bootstrap` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-15T15:36:32.009Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `start-mcp-server-bootstrap`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797348992009`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/mcp-server.ts`
- `packages/quay-backlog/src/mcp-server.ts`
- `packages/quay-native/src/mcp-server.ts`
- `packages/quay-github/src/mcp-server.ts`
- `tasks/gap-routine-semantic-dedup-scan-start-mcp-server-bootstrap.md`