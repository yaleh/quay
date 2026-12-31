---
id: gap-routine-semantic-dedup-scan-sha256file-inline-x3
title: "semantic-dedup-scan: Three of four sha256File implementations re-inline
  the createHash('sha256').update(fs.readFileSync(f)).digest('hex') body that
  plugin/scripts/sha256.ts already"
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
Three of four sha256File implementations re-inline the createHash('sha256').update(fs.readFileSync(f)).digest('hex') body that plugin/scripts/sha256.ts already owns, and the error fold splits (throw vs null) with only stage-receipt.ts delegating.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798717507069` · ts `2026-12-31T11:45:07.069Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|sha256file-inline-x3`
- 观测符号：`sha256File`、`sha256OfBuffer`、`sha256Hex`
- 涉及文件：
- `plugin/scripts/sha256.ts:42`
- `plugin/scripts/build-evidence-manifest.ts:260`
- `plugin/scripts/codebuddy-probe-lib.ts:749`
- `plugin/scripts/stage-receipt.ts:208`
- `plugin/scripts/worker-fan-in.ts:4144`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract - add sha256File to plugin/scripts/sha256.ts and keep codebuddy-probe-lib's null arm as a thin try/catch wrapper.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|sha256file-inline-x3` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T11:45:07.069Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `sha256file-inline-x3`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798717507069`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/sha256.ts`
- `plugin/scripts/build-evidence-manifest.ts`
- `plugin/scripts/codebuddy-probe-lib.ts`
- `plugin/scripts/stage-receipt.ts`
- `plugin/scripts/worker-fan-in.ts`
- `tasks/gap-routine-semantic-dedup-scan-sha256file-inline-x3.md`