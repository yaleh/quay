---
id: gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5
title: "semantic-dedup-scan: All five already delegate to baseParseArgs, but the
  help/usage-error/timeout prelude around it is hand-copied and has drifted: 120
  vs 180 timeout defaults, Par"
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
All five already delegate to baseParseArgs, but the help/usage-error/timeout prelude around it is hand-copied and has drifted: 120 vs 180 timeout defaults, ParseExit throw vs process.exit, and agy-compat omits the greater-than-zero timeout guard.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798025933549` · ts `2026-12-23T11:38:53.549Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|probe-parseargs-prelude-x5`
- 观测符号：`parseArgs`
- 涉及文件：
- `plugin/scripts/codebuddy-compat-probe.ts:189`
- `plugin/scripts/codebuddy-mcp-path-probe.ts:186`
- `plugin/scripts/codebuddy-skill-delivery-probe.ts:186`
- `plugin/scripts/agy-compat-probe.ts:154`
- `plugin/scripts/agy-mcp-path-probe.ts:131`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge the prelude into one probe-args helper layered on baseParseArgs

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|probe-parseargs-prelude-x5` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:38:53.549Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `probe-parseargs-prelude-x5`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798025933549`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/codebuddy-compat-probe.ts`
- `plugin/scripts/codebuddy-mcp-path-probe.ts`
- `plugin/scripts/codebuddy-skill-delivery-probe.ts`
- `plugin/scripts/agy-compat-probe.ts`
- `plugin/scripts/agy-mcp-path-probe.ts`
- `plugin/scripts/probe-args-prelude.ts`
- `plugin/test/probe-args-prelude.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/gate-script-base-adoption.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-probe-parseargs-prelude-x5.md`
