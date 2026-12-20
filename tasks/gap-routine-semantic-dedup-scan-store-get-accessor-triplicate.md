---
id: gap-routine-semantic-dedup-scan-store-get-accessor-triplicate
title: "semantic-dedup-scan: Three identical get(id) accessors (assertSafeId,
  fileNameForId, null on missing, read+parse, stat mtime, toViewModel); adr
  already uses its local parse while t"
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
Three identical get(id) accessors (assertSafeId, fileNameForId, null on missing, read+parse, stat mtime, toViewModel); adr already uses its local parse while the others use parseFrontmatter.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797766620698` · ts `2026-12-20T11:37:00.698Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|store-get-accessor-triplicate`
- 观测符号：`get`
- 涉及文件：
- `packages/quay/src/core/adr-store.ts:146`
- `packages/quay/src/core/document-store.ts:89`
- `packages/quay/src/meta-store.ts:99`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|store-get-accessor-triplicate` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-20T11:37:00.698Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `store-get-accessor-triplicate`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797766620698`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Disposition
已修（extract，commit `97b476fa6`）：共享访问器 `getCarrierById(id, options)` 落在
`packages/quay/src/core/frontmatter-store-base.ts`，一个实现覆盖
assertSafeId → fileNameForId → null-on-absent → read → parse → stat mtime → toViewModel。

- 点名三处不再各自持有副本：`adr-store.ts` / `document-store.ts` / `meta-store.ts` 的 `get(id)` 只传本 kind 的 schema（id gate、parser、projection）。
- 同源副本一并收敛：`goal-store-reads.ts` 的 `get(id)` 是同 body 的近似副本（多 ledger evidence projection + staleness 注解），现改为在共享读之外做这两步。
- 行为边界保持：absent id → `null`；unreadable / malformed carrier 仍抛出（⛔ 不伪装成 not found，硬规则 3b）。
- 实跑判据：`node --experimental-strip-types --test packages/quay/test/frontmatter-store-base.test.mjs` → 28/28 pass（含 6 条 `getCarrierById` 新 pin：projection+mtime / absent→null / `<id>-` 前缀不吞更长 id / 自身 id gate 先于磁盘 / malformed 抛出 / unreadable 抛出）；`tsc -p tsconfig.json --noEmit` exit 0。
- 复核读数（HEAD=97b476fa6）：`grep -rn "updatedAt = fs.statSync(p).mtimeMs" packages/quay/src` 只命中 `frontmatter-store-base.ts` 两处（`getCarrierById` 与 `walkCarrierStore`）；adr/document/meta 三文件剩余的 `assertSafeId(id)` 各 1 处，均在其 `write()` 内。

## Dark-axis record (ADR-007)
- L_D phase-declare: docLines=0 codeLines=205 ratio=0.000 verdict=PASS

## Touches
- `packages/quay/src/core/adr-store.ts`
- `packages/quay/src/core/document-store.ts`
- `packages/quay/src/meta-store.ts`
- `packages/quay/src/core/frontmatter-store-base.ts`
- `packages/quay/src/core/goal-store-reads.ts`
- `packages/quay/test/frontmatter-store-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-store-get-accessor-triplicate.md`