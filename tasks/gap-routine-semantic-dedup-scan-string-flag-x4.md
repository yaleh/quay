---
id: gap-routine-semantic-dedup-scan-string-flag-x4
title: "semantic-dedup-scan: Four byte-identical three-line flag narrowers over
  the same baseParseArgs output, and all four files already import that parser."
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
Four byte-identical three-line flag narrowers over the same baseParseArgs output, and all four files already import that parser.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797055050918` · ts `2026-12-12T05:57:30.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|string-flag-x4`
- 观测符号：`stringFlag`
- 涉及文件：
- `plugin/scripts/agy-compat-probe.ts:181`
- `plugin/scripts/agy-mcp-path-probe.ts:161`
- `plugin/scripts/codebuddy-compat-probe.ts:216`
- `plugin/scripts/codebuddy-mcp-path-probe.ts:215`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
Export stringFlag(flags, name) from gate-script-base.ts next to flagValue and call it from all four probes.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|string-flag-x4` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T05:57:30.918Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `string-flag-x4`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797055050918`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/agy-compat-probe.ts`
- `plugin/scripts/agy-mcp-path-probe.ts`
- `plugin/scripts/codebuddy-compat-probe.ts`
- `plugin/scripts/codebuddy-mcp-path-probe.ts`
- `tasks/gap-routine-semantic-dedup-scan-string-flag-x4.md`