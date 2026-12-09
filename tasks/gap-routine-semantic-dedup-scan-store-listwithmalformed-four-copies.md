---
id: gap-routine-semantic-dedup-scan-store-listwithmalformed-four-copies
title: "semantic-dedup-scan: Four Core stores carry the same readdir ->
  parse-in-try/catch -> {file,error} -> stat mtime -> filter -> id-sort walk,
  plus the identical 'list = listWithMalfo"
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
Four Core stores carry the same readdir -> parse-in-try/catch -> {file,error} -> stat mtime -> filter -> id-sort walk, plus the identical 'list = listWithMalformed().items' wrapper; only the filename prefix, filter predicates and parser name differ, and no shared carrier-walk helper exists.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796827307783` · ts `2026-12-09T14:41:47.783Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`listWithMalformed`、`list`、`toViewModel`
- 涉及文件：
- `packages/quay/src/core/adr-store.ts:174`
- `packages/quay/src/core/document-store.ts:114`
- `packages/quay/src/meta-store.ts:124`（探针记作 `core/meta-store.ts`，实际文件在 `packages/quay/src/meta-store.ts`，第 124 行内容一致）
- `packages/quay/src/core/goal-store-reads.ts:192`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract a parameterised carrier-walk (prefix/parse/filter) used by all four stores

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-09T14:41:47.783Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `store-listwithmalformed-four-copies`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796827307783`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Disposition
**复核（载体实读，2026-12-09）**：`.quay/routine-findings.jsonl` 中 `kind:"finding"` ∧ `findingId:"store-listwithmalformed-four-copies"` ∧ `runId:"semantic-dedup-scan-1796827307783"` 的记录存在 **1** 条（`ts=2026-12-09T14:41:47.783Z`，`verdict:"real-duplication"`，`suggestedAction:"extract a parameterised carrier-walk (prefix/parse/filter) used by all four stores"`）。探针把 meta store 记作 `packages/quay/src/core/meta-store.ts:124`，实际文件是 `packages/quay/src/meta-store.ts:124`（该行正是同一个 `listWithMalformed`）——路径前缀写错，问题本身复现。

**结论：已修掉**（不是「已有机制在管」）。

**修复**：在 `packages/quay/src/core/frontmatter-store-base.ts` 新增唯一的参数化 walk `walkCarrierStore({ dir, filePredicate, parse, toViewModel, filters, postProcess })`，把 `readdir → 名称谓词 → parse-in-try/catch → {file,error} → stat mtime → 投影 → filter → id-sort` 收进一处；四店各自只保留自己的 prefix / parser / 投影 / filter 谓词（schema），机制共享。goal 的 progress/staleness 派生移到 helper 的 `postProcess`，仍在**过滤前**跑完整 parseable 列表（硬规则 3b 不变）。

**可核读数**：
- `grep -c 'walkCarrierStore<'` 四店各 **1**（共 4 个调用点）；四店内 `malformed.push` / `readdirSync` 残留 **0**
- 四个 store 测试 + base 测试：**67 pass / 0 fail**（含新增 `walkCarrierStore` 六条回归测试）
- goal 相关（`goal-store` / `cli-goal-read-surface` / `gap-goal-list-no-evidence`）：**109 pass / 0 fail**
- `tsc --noEmit -p packages/quay`：**exit 0**
- scoped gate `scripts/test.sh --for-task gap-routine-semantic-dedup-scan-store-listwithmalformed-four-copies --allow-thin`：**exit 0**

**保留的重复（已判定为 API 形状而非机制）**：每店的 `list = listWithMalformed().items` 是各自导出面的一行 wrapper，其类型/语义属于各 kind 的 schema；walk 本体已唯一。

- L_D：该轴仍暗,理由: 纯机制抽取——只把既有 `frontmatter-store-base.ts` 内的 helper 复用进四个调用点，四店原本已 import 该模块；不新增跨包/跨层依赖，L_D/L_G 的结构面与改动前一致。

## Touches
- `packages/quay/src/core/adr-store.ts`
- `packages/quay/src/core/document-store.ts`
- `packages/quay/src/meta-store.ts`
- `packages/quay/src/core/goal-store-reads.ts`
- `packages/quay/src/core/frontmatter-store-base.ts`
- `packages/quay/test/frontmatter-store-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-store-listwithmalformed-four-copies.md`
