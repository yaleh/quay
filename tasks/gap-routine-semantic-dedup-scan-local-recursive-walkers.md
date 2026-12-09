---
id: gap-routine-semantic-dedup-scan-local-recursive-walkers
title: "semantic-dedup-scan: Two private recursive readdirSync walkers
  re-implement fs-walk.ts#walkFiles (absolute-collect with no prune;
  relative-prefix with skipDirs) even though walkFil"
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
Two private recursive readdirSync walkers re-implement fs-walk.ts#walkFiles (absolute-collect with no prune; relative-prefix with skipDirs) even though walkFiles already exposes absolute/prune/include options and the fs-walk header documents this exact family.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796827307783` · ts `2026-12-09T14:41:47.783Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`walkFiles`
- 涉及文件：
- `plugin/scripts/fs-walk.ts:200`
- `plugin/scripts/codex-plugin-package.ts:170`
- `plugin/scripts/shipped-shell-reachability.ts:190`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
extract - migrate both callers onto walkFiles or record the deliberate exception at each declaration

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-09T14:41:47.783Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `local-recursive-walkers`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796827307783`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/fs-walk.ts`
- `plugin/scripts/codex-plugin-package.ts`
- `plugin/scripts/shipped-shell-reachability.ts`
- `tasks/gap-routine-semantic-dedup-scan-local-recursive-walkers.md`