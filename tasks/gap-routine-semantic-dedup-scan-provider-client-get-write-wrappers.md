---
id: gap-routine-semantic-dedup-scan-provider-client-get-write-wrappers
title: "semantic-dedup-scan: eight get/write wrappers are mechanical
  callTool/isError/null-or-throw copies differing only in tool name and payload
  key, while the list verbs already share u"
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
eight get/write wrappers are mechanical callTool/isError/null-or-throw copies differing only in tool name and payload key, while the list verbs already share unwrapKindList

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798631079045` · ts `2026-12-30T11:44:39.045Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|provider-client-get-write-wrappers`
- 观测符号：`taskGet`、`taskWrite`、`taskCheck`、`adrGet`、`adrWrite`、`goalGet`、`goalWrite`、`goalGate`、`metaGet`、`metaWrite`
- 涉及文件：
- `packages/quay/src/provider-client.ts:140`
- `packages/quay/src/provider-client.ts:151`
- `packages/quay/src/provider-client.ts:171`
- `packages/quay/src/provider-client.ts:241`
- `packages/quay/src/provider-client.ts:265`
- `packages/quay/src/provider-client.ts:271`
- `packages/quay/src/provider-client.ts:288`
- `packages/quay/src/provider-client.ts:294`
- kind：`other`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|provider-client-get-write-wrappers` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T11:44:39.045Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `provider-client-get-write-wrappers`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798631079045`）所描述的问题被复核并处置
  复核：逐条读了 `packages/quay/src/provider-client.ts` 的 10 个 verb（4 get + 4 write + 2 gate），确认它们只在（tool 名、payload 键）上不同，形态完全一致 —— finding 成立（verdict `real-duplication`）。
  处置（按 requested action `extract`，commit `cefc36dc3`）：
  - 一个具名返回类型 `ToolResult` 取代 4 处内联索引签名形参（连带其长注释）；
  - `throwToolFailure(r, toolName)` = **唯一**的 throw 文本构造点，被 write unwrap / gate unwrap / list unwrap / `taskDelete` / `taskList` 共用（第 9 份同形副本在**同一文件同一表达式**上，按硬规则 5b 一并收口；fallback 文本不变，运行时 `task_list failed` 一字不改）；
  - `unwrapKindGet` / `unwrapKindWrite` / `unwrapKindGate` = 每个**结果形态**一个 helper，**有意不合并成一个带布尔开关的 helper**（get: isError⇒null；write: isError⇒throw；gate: isError⇒throw、verdict 原样返回）—— 这三种差异就是契约本身，布尔形参会把它在每个调用点藏起来；
  - 实测量（develop → 本分支，同一文件）：`if (r.isError)` 站点 **13 → 6**；内联 `throw new Error((r.content…` 副本 **9 → 1**。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
  已修掉，且**可证伪**：`packages/quay/test/provider-client.test.mjs` 新增两条用例
  ①静态守卫 —— 10 个 wrapper 逐个断言走共享 unwrap 且带自己的 tool 名/键；并以**计数**（不是关键词命中）断言只剩 1 处 `isError→null`、1 处 throw 文本构造 —— 因此注释里提到这两个形态不会让断言通过；
  ②行为守卫（真 native provider，无 fixture 顶替 ABI 调用）—— 三种结果形态各自的成功腿 + 失败腿：get 成功返回记录 / 失败返回 null（不抛），write 成功返回记录 / 失败抛错，gate 失败抛错 / 非错误 verdict 原样透出（`task_check` 对未知 id 返回 `{ok:false,reason:"not found"}`）。
  负控制（判据能取假，硬规则 4）：把 `adrGet` 恢复成旧的手抄写法后重跑，静态守卫**变红**
  （`AssertionError: a wrapper routes through the shared unwrap: unwrapKindGet<AdrRecord>(r, "adr")`），恢复后转绿。

## DoD
- [x] 上面的判据实跑通过
  - `node --experimental-strip-types --test packages/quay/test/provider-client.test.mjs` → `tests 7 / pass 7 / fail 0`（含上述两条新用例）
  - `tsc -p packages/quay/tsconfig.json --noEmit` → exit 0
  - 负控制如上（旧写法 ⇒ 红；恢复 ⇒ 绿）
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑
  本任务的实现与验证全部由 worker 派发链在独立 worktree 内执行；例程只写了 `.quay/routine-findings.jsonl`，未跑任何产出者/修复。

## Touches
- `packages/quay/src/provider-client.ts`
- `packages/quay/test/provider-client.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-provider-client-get-write-wrappers.md`

## ADR-007 dark-axis record
- L_G archguard: cycles=0（scope ee29f331 = `packages/quay/src`，granularity=package，evaluated=true，maxScc=1）
- L_D archguard: duplicate-groups=7（minStatements=3/minTokens=30，scope ee29f331，scannedFunctions=4508），其中**含 provider-client.ts 的组=0**；本文件内联 throw 副本 9→1

## Blocker

**2026-12-30T12:03:44.784Z — worker 未落地（exited-not-landed）**

- 未落地原因：task status=ready (not done)
- run_id：wk-prod-anchor
- session_id：6974679c-54ad-46fa-a528-ea070958aa8b
