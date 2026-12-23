---
id: gap-routine-semantic-dedup-scan-dirnames-pair
title: "semantic-dedup-scan: Byte-identical readdirSync-withFileTypes / filter
  isDirectory-or-isSymbolicLink / map name / sort / catch-[] body differing only
  in the parameter name; both fi"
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
Byte-identical readdirSync-withFileTypes / filter isDirectory-or-symbolicLink / map name / sort / catch-[] body differing only in the parameter name; both files already import fs-walk.ts, which has no directory-name lister.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798025933549` · ts `2026-12-23T11:38:53.549Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|dirnames-pair`
- 观测符号：`dirNames`
- 涉及文件：
- `plugin/scripts/host-doctor.ts:145`
- `plugin/scripts/host-parity-check.ts:79`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract dirNames into fs-walk.ts and import it in both

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|dirnames-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:38:53.549Z

### 复核更正（执行轮，2026-12-23）
finding 的前提有一处不实：两个调用方当时**都没有** import `fs-walk.ts`（`grep -n "fs-walk" host-doctor.ts host-parity-check.ts` 命中 0）。所以本轮的动作是「提取 + 新增两处 import」，不是「把已有 import 用起来」——结论不变，路径多一步。

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dirnames-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798025933549`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/host-parity-check.ts`
- `plugin/scripts/fs-walk.ts`
- `plugin/test/fs-walk.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-dirnames-pair.md`