---
id: gap-routine-semantic-dedup-scan-promotion-append-record-pair
title: "semantic-dedup-scan: Two 4-line mkdirSync +
  appendFileSync(JSON.stringify + newline) + `return file` writers 100 lines
  apart in one module, differing only in the record type and th"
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
Two 4-line mkdirSync + appendFileSync(JSON.stringify + newline) + `return file` writers 100 lines apart in one module, differing only in the record type and the doc comment.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796596463519` · ts `2026-12-06T22:34:23.519Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`appendRoundRecord`、`appendOutcomeRecord`
- 涉及文件：
- `plugin/scripts/promotion-driver.ts:718`
- `plugin/scripts/promotion-driver.ts:819`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-06T22:34:23.519Z

## 处置

**结论：修掉（extract —— 唯一实现 `appendJsonlRecord`，两个导出名保留为类型钉住的别名）。**

复核成立：`plugin/scripts/promotion-driver.ts` 的 `appendRoundRecord`（原 :718）与 `appendOutcomeRecord`
（原 :819）body 逐字相同 —— `mkdirSync(dirname)` + `appendFileSync(JSON.stringify + "\n")` + `return file`，
仅记录类型与 doc 注释不同；这正是 probe 判定的 `byte-identical-body` / `real-duplication` /
`suggestedAction=extract`。处置 = 抽出唯一实现，导出面零改动（`plugin/test/helpers/promotion-driver-harness.mjs`
同时 re-export 两个名字，且两个名字语义不同，⛔ 不合并成一个名字）：

- 新增 `export function appendJsonlRecord<T>(file: string, record: T): string` —— 唯一 body，注释点明两条台账共用；
- `export const appendRoundRecord: (file: string, record: ReturnType<typeof computeRoundRecord>) => string = appendJsonlRecord;`
- `export const appendOutcomeRecord: (file: string, record: PromotionOutcomeRecord) => string = appendJsonlRecord;`

**可核证据（实跑，非叙述）：**

1. 检出器（模块级 `function` 声明 → 去注释/空白归一化 body → 两两比较；develop 版本作**已知为真**的正控）：
   - `develop` 版本（正控）：`functionDeclarations=21`，`duplicateBodyPairs=1` ⇒
     `appendRoundRecord@718 <-> appendOutcomeRecord@819`（normChars=122）—— 恰好命中 finding 点名的那一对；
   - 本分支修复后：`functionDeclarations=20`，`duplicateBodyPairs=0`。
   ⇒ 同一谓词在已知为真样本上命中、在修复后不命中（硬规则 2 的两半都做了）。
2. 导出面仍在：`grep -n "appendJsonlRecord\|appendRoundRecord\|appendOutcomeRecord" plugin/scripts/promotion-driver.ts`
   ⇒ 1 个实现 + 2 个类型钉住的 const 别名（⛔ 无第二个 body）。
3. `node --experimental-strip-types --test plugin/test/promotion-driver-s02.test.mjs plugin/test/promotion-driver-s06.test.mjs`
   ⇒ `tests 15 / pass 15 / fail 0`（含 `appendRoundRecord` / `appendOutcomeRecord` 两条
   "pure append, never truncates" 行为契约，经 harness 的真实 import 面调用）。

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 (files=656 edges=1893 valueEdges=1727 typeEdges=166, evaluated=true, verdict.ok=true)

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `promotion-append-record-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796596463519`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/promotion-driver.ts`
- `tasks/gap-routine-semantic-dedup-scan-promotion-append-record-pair.md`