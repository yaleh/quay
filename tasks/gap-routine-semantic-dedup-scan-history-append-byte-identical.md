---
id: gap-routine-semantic-dedup-scan-history-append-byte-identical
title: "semantic-dedup-scan: Byte-identical fail-closed append (resolve path,
  mkdirSync recursive, appendFileSync(JSON.stringify(record)+newline), return
  {path,ok,error}) differing only in"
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
Byte-identical fail-closed append (resolve path, mkdirSync recursive, appendFileSync(JSON.stringify(record)+newline), return {path,ok,error}) differing only in the history-path constant

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796952100026` · ts `2026-12-11T01:21:40.026Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|history-append-byte-identical`
- 观测符号：`appendHistoryRecord`、`appendArchCycleHistory`
- 涉及文件：
- `plugin/scripts/design-evolution-readings.ts:1216`
- `plugin/scripts/quality-gate-driver.ts:2237`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract one path-returning appendJsonlRow (the nearby appendJsonlRow omits path)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|history-append-byte-identical` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-11T01:21:40.026Z

## Disposition

**已修复（extract）——不是「已注意到」。** 复核属实：两个函数体在剥掉载体常量后逐字节相同
（`try { mkdirSync(dirname(file), {recursive:true}); appendFileSync(file, JSON.stringify(record)+"\n");
return {path:file, ok:true, error:null} } catch { return {path:file, ok:false, error:…} }`），
差别只有 `DESIGN_EVOLUTION_HISTORY_REL` / `ARCH_CYCLE_HISTORY_REL`。

**落点＝finding 请求的那一个「path-returning appendJsonlRow」**：Core 的
`packages/quay/src/core/goal-request.ts` 的 `appendJsonlRow<T>`（上一次同族 finding
`goal-ledger-row-appenders` 已把 goal 两个账本合并到这里；它**当时不返回 path**，正是本 finding 指出的
缺口——所以本轮是给那只有一个补上 `path`，⛔ 不是再写第三个副本）。本轮：

- `appendJsonlRow` 返回 `JsonlAppendResult = {path, ok, error}`：`path` 是**结果字段**，⛔ 不再由调用方
  另行推导（同一个载体两条推导路径，就是读数指向一个没写过的文件的形态）。
- 错误提取由 `(e as Error).message` 改为 `e instanceof Error ? e.message : String(e)`：非 Error throw
  过去得到 `undefined`，而声明类型是 `string | null`（硬规则 3b：未知失败不得与成功同形）。
- `appendHistoryRecord` / `appendArchCycleHistory` **导出名保留**（导出面不变、既有测试零改动），函数体
  降为「本载体自己的默认路径推导 + 测试 seam」两行，append 本身委托给上面唯一实现。静态字面量 import
  （`../../packages/quay/src/core/goal-request.ts`）＝ shipped-bundle 的 `coreSrcAliasPlugin` 内联规则，
  ⛔ 不用计算式 specifier。

Evidence（本轮实跑，可复现）：

- 逐函数代码位（`source-text-lib.codeOnlyText`：保留长度、去注释与字面量）：
  `appendHistoryRecord` ⇒ `appendJsonlRow(` 1 / `appendFileSync` 0 / `mkdirSync` 0 / `catch` 0；
  `appendArchCycleHistory` ⇒ 同上 1/0/0/0；Core `appendJsonlRow` ⇒ `appendFileSync` 1 / `mkdirSync` 1，
  且含 `return { path: ledgerPath` 与 `e instanceof Error ? e.message : String(e)`。
  ⇒ **写入点只有一处**，两个被观测符号都是它的薄委托。
- 行为两臂（临时目录）：正臂经两个导出名各写一行 ⇒ `ok:true`、默认载体分别为
  `<tmp>/.quay/design-evolution-history.jsonl` 与 `<tmp>/.quay/arch-cycle-history.jsonl`、各 1 行合法
  JSON；负臂（父路径被一个文件占住）⇒ 三个入口（两个导出名 + Core）都 `ok:false`、`error` 为
  **string**、且三者 report 的 `path` **相同**（= 真正尝试写入的那个路径）。
- 测试：`packages/quay/test/goal-request.test.mjs` 19/19；`plugin/test/design-evolution-readings.test.mjs`
  48 pass / 1 skip；`plugin/test/arch-cycle-reading.test.mjs` 19/19；`plugin/test/quality-gate-driver.test.mjs`
  120/120；`plugin/test/goal-driver-s06,s14,s15,s19` 29/29（goal 账本别名，含 AC-262 源文本硬检查）。
- 类型：`npx tsc --noEmit -p packages/quay` 与 `-p tsconfig.json` 均 exit 0。
- 残留的 `appendFileSync`（design-evolution-readings 的 findings 多行 join、quality-gate-driver 的
  round-log 追加）形态不同（一次写多行 / 显式 `"utf8"`），不在本 finding 的逐字节同体对里，未动。

- L_G archguard: cycles=0, entitySccCount=0 (packages/quay/src 与 plugin/scripts 两个 scope)——
  本抽取没有新增或消除任何依赖环。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `history-append-byte-identical`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796952100026`）所描述的问题被复核并处置 —— 复核属实（逐字节同体），处置为合并到 Core 唯一实现 `appendJsonlRow`（见 Disposition 的代码位读数与行为两臂）
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 已修掉；可核产物＝`codeOnlyText` 写入点计数（两个被观测符号各 0 个写入点）+ 三入口负臂同 path 同 string error + 上述测试与 tsc 读数

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/core/goal-request.ts`
- `plugin/scripts/design-evolution-readings.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `tasks/gap-routine-semantic-dedup-scan-history-append-byte-identical.md`
