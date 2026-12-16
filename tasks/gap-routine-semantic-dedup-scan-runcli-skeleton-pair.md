---
id: gap-routine-semantic-dedup-scan-runcli-skeleton-pair
title: "semantic-dedup-scan: Same spawnSync/HOME/CODEBUDDY_CONFIG_DIR skeleton,
  but one reads an Options bag and the other module constants — only the
  constants' provenance differs, so par"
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
Same spawnSync/HOME/CODEBUDDY_CONFIG_DIR skeleton, but one reads an Options bag and the other module constants — only the constants' provenance differs, so parameterizing the source is the merge.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797437202012` · ts `2026-12-16T16:06:42.012Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|runcli-skeleton-pair`
- 观测符号：`runCli`
- 涉及文件：
- `plugin/scripts/codebuddy-plugin-channel.ts:195`
- `plugin/scripts/codebuddy-plugin-install.ts:190`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|runcli-skeleton-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T16:06:42.012Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `runcli-skeleton-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797437202012`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/codebuddy-host-cli-lib.ts`
- `plugin/scripts/codebuddy-plugin-channel.ts`
- `plugin/scripts/codebuddy-plugin-install.ts`
- `plugin/scripts/codebuddy-mcp-install.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `plugin/test/codebuddy-host-cli-lib.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-runcli-skeleton-pair.md`
