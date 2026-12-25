---
id: gap-routine-semantic-dedup-scan-dispatch-check-cli-shell
title: "semantic-dedup-scan: The whole CLI shell is copy-paste - same
  --root/--file/--json/--help loop, same two-level repo-root default, same
  JSON-or-PASS/RED rendering, same exit mapping"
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
The whole CLI shell is copy-paste - same --root/--file/--json/--help loop, same two-level repo-root default, same JSON-or-PASS/RED rendering, same exit mapping, same isDirectEntry guard - leaving only the absent-file policy genuinely different.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798198775097` · ts `2026-12-25T11:39:35.097Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|dispatch-check-cli-shell`
- 观测符号：`main`
- 涉及文件：
- `plugin/scripts/dispatch-preference-check.ts:119`
- `plugin/scripts/dispatch-record-fingerprint-reason-check.ts:125`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract runTextCheckerCli({resolvePath, check, render, onAbsent})

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|dispatch-check-cli-shell` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:39:35.097Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dispatch-check-cli-shell`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798198775097`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/dispatch-preference-check.ts`
- `plugin/scripts/dispatch-record-fingerprint-reason-check.ts`
- `tasks/gap-routine-semantic-dedup-scan-dispatch-check-cli-shell.md`