---
id: gap-routine-architecture-analysis-dup-workspace-config-found-copied-into-two-host
title: "architecture-analysis: archguard detect_duplicates group
  75e83603dc376330 (79 tokens / 9 statements / 9 savable lines): the 9-line
  .quay/config.yml ancestor walk that both files la"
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
archguard detect_duplicates group 75e83603dc376330 (79 tokens / 9 statements / 9 savable lines): the 9-line .quay/config.yml ancestor walk that both files label 'the Quay server's workspace rule' is copied verbatim into the agy and codebuddy MCP path probes, so a change to the server's workspace rule leaves both probes silently measuring the old rule.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797055551496` · ts `2026-12-12T06:05:51.496Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-workspace-config-found-copied-into-two-host-probes`
- 观测符号：`workspaceConfigFound`
- 涉及文件：
- `plugin/scripts/agy-mcp-path-probe.ts:284`
- `plugin/scripts/codebuddy-mcp-path-probe.ts:414`
- kind：`duplication`
- verdict：`real-duplication`

## Requested action
Move workspaceConfigFound into the shared probe primitives module and import it from both probes; pin it with a fixture test covering the root-termination and nested-workspace branches.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-workspace-config-found-copied-into-two-host-probes` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T06:05:51.496Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-workspace-config-found-copied-into-two-host-probes`（routine `architecture-analysis`，runId `architecture-analysis-1797055551496`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/agy-mcp-path-probe.ts`
- `plugin/scripts/codebuddy-mcp-path-probe.ts`
- `tasks/gap-routine-architecture-analysis-dup-workspace-config-found-copied-into-two-host.md`