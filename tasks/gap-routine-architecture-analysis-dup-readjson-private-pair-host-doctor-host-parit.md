---
id: gap-routine-architecture-analysis-dup-readjson-private-pair-host-doctor-host-parit
title: "architecture-analysis: archguard_detect_duplicates at defaults (scope
  4747cc54 plugin/scripts, generatedAt 2026-12-08T14:50:23Z, 336 files / 9782
  functions) returns exactly this on"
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
archguard_detect_duplicates at defaults (scope 4747cc54 plugin/scripts, generatedAt 2026-12-08T14:50:23Z, 336 files / 9782 functions) returns exactly this one group: host-doctor.ts:110 and host-parity-check.ts:67 each carry a private readJson with the same readText→JSON.parse→null-on-throw body differing only in parameter name, while gate-script-base.ts:584 already exports readJsonOrNull with the identical contract and BOTH files already `import { parseArgs as baseParseArgs, helpExit } from './gate-script-base.ts'` — so each copy is a reinvention of an already-imported leaf, and the sibling helpers in the same block (readText :102/:64, exists, dirNames :141/:72) sit below the 50-token instrument floor and were reported separately today

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1796741340351` · ts `2026-12-08T14:49:00.351Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`readJson`、`readJsonOrNull`、`readText`、`dirNames`
- 涉及文件：
- `plugin/scripts/host-doctor.ts:110`
- `plugin/scripts/host-parity-check.ts:67`
- `plugin/scripts/gate-script-base.ts:584`
- kind：`duplication`
- verdict：`CONFIRMED real duplication (6 statements / 53 tokens / 9 lines, group hash 65a014e80c50c445) and the third member of a helper block the semantic-dedup-scan routine already reported TODAY (dir-names-pair, read-file-or-null-private-copies-left — both rejected at quality-dedup-rate), so this is a recurrence, not a novel subject`

## Requested action
Merge, do not split: replace both private readJson copies with the imported readJsonOrNull (one import line per file, no new module, no directory-cycle risk since gate-script-base is already a leaf dependency of both), and fold this into the existing helper-block cluster carrier rather than filing a separate task per helper; AC: neither file declares readJson, both import readJsonOrNull, host-doctor/host-parity exit codes unchanged, plugin suite green

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-08T14:49:00.351Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-readjson-private-pair-host-doctor-host-parity`（routine `architecture-analysis`，runId `architecture-analysis-1796741340351`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/host-parity-check.ts`
- `plugin/scripts/gate-script-base.ts`
- `tasks/gap-routine-architecture-analysis-dup-readjson-private-pair-host-doctor-host-parit.md`