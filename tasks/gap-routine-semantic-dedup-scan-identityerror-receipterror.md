---
id: gap-routine-semantic-dedup-scan-identityerror-receipterror
title: "semantic-dedup-scan: Byte-identical new Error(message) as Error&{code} +
  err.code helper used 23 and 15 times respectively; the similarly-identical
  usage() texts are per-CLI boiler"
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
Byte-identical new Error(message) as Error&{code} + err.code helper used 23 and 15 times respectively; the similarly-identical usage() texts are per-CLI boilerplate and excluded from this call.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798285183206` · ts `2026-12-26T11:39:43.206Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|identityerror-receipterror`
- 观测符号：`identityError`、`receiptError`
- 涉及文件：
- `plugin/scripts/run-identity.ts:84`
- `plugin/scripts/stage-receipt.ts:198`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|identityerror-receipterror` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-26T11:39:43.206Z

## 处置（disposition）

**结论：修掉（merge / 共享构造器），⛔ 不是「已注意到」。**

### 复核（pre-state，动工前 develop 上逐字读，不是转述 finding）
`git show develop:plugin/scripts/run-identity.ts`（:84 起）的 `identityError` 与
`git show develop:plugin/scripts/stage-receipt.ts`（:198 起）的 `receiptError` **逐字相同**：
同样的 `const err = new Error(message) as Error & { code: string };`、同样的 `err.code = code;`、
同样的 `return err;` —— 除函数名/行号外零差异，finding 的 `byte-identical-body` / `real-duplication` 成立。
两文件**改动前就已经** `import { ... } from "./gate-script-base.ts"`，共享归宿本来就存在，副本是纯维护债。

### 修复
`plugin/scripts/gate-script-base.ts` 新增 `codedError(code, message): Error & { code: string }`（放在
`parseJsonArg` 前，与该模块既有的 `makeError` / `BaseCommitErrorFactory` 接缝同构，且**就是**这些
调用点传入的工厂）。两处私有副本删除，全部调用点改用共享构造器 —— 包括
`parseJsonArg(raw, codedError)` 与 `deriveBaseCommit(cwd, codedError)` 的工厂参数。
行为不变：每条抛出的错误仍带同样的 `.code` 与 `.message`（两个模块的 selftest 逐条钉住 code）。

### 处置后读数（可重跑）
- `grep -rn 'function identityError\|function receiptError\|function codedError' plugin/scripts/`
  ⇒ 定义数 = **1**（`plugin/scripts/gate-script-base.ts:402`）
- `grep -c codedError plugin/scripts/run-identity.ts plugin/scripts/stage-receipt.ts` ⇒ **28 / 22**
  （全部是 import 与调用点，两个文件都不再定义本地副本）
- 机检承载：`plugin/test/gate-script-base.test.mjs` 新增 4 条 —— 谓词匹配抽取前两段私有体
  （非空转对照）、定义恰好一次、两个 former carrier 不再定义且各自 import、运行时形状
  （`instanceof Error` / `.code` / `.message`）与旧构造器逐项相同。
- 实跑：`gate-script-base` **114/114**、`run-identity` **27/27**、`stage-receipt` **8/8**；
  两个模块 `--selftest` 全 PASS（fail-closed codes `missing-session-id` / `session-id-conflict` /
  `mirror-drift` / `tampered-receipt` / `empty-material-inputs` 等逐条通过）。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `identityerror-receipterror`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798285183206`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## ADR-007 dark axis
- L_G archguard: cycles=0（六 scope 全部 evaluated=true、entitySccCount=0、directoryCycleCount=0，exit 0；本次只合并 plugin/scripts 内部同体，无新增跨包边）

## Touches
- `plugin/scripts/run-identity.ts`
- `plugin/scripts/stage-receipt.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/gate-script-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-identityerror-receipterror.md`