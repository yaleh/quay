---
id: gap-routine-semantic-dedup-scan-derivebasecommit-pair
title: "semantic-dedup-scan: Byte-for-byte the same eight-line rev-parse-HEAD
  body with only the error constructor and message noun differing, and both
  already import the shared git helper"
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
Byte-for-byte the same eight-line rev-parse-HEAD body with only the error constructor and message noun differing, and both already import the shared git helpers.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797167444623` · ts `2026-12-13T13:10:44.623Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|derivebasecommit-pair`
- 观测符号：`deriveBaseCommit`
- 涉及文件：
- `plugin/scripts/run-identity.ts:100`
- `plugin/scripts/stage-receipt.ts:239`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract a deriveBaseCommit(cwd, makeError) into gate-script-base.ts next to git.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|derivebasecommit-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-13T13:10:44.623Z

## 处置（disposition）

**结论：修掉（extract），⛔ 不是「已注意到」。**

### 复核（pre-state，动工前 develop 上逐字读，不是转述 finding）
`git show develop:plugin/scripts/run-identity.ts | sed -n '100,109p'` 与
`git show develop:plugin/scripts/stage-receipt.ts | sed -n '239,248p'` 两段**逐字相同**：
同样的 `git(["rev-parse", "HEAD"], cwd)`、同样的 `if (!result.ok) throw`、同样的
`"base-commit-unresolved"`、同样的 `return result.stdout`；唯二差异是构造器
（`identityError` / `receiptError`）与消息名词（identity / receipt）—— 与 finding 描述一致，
verdict `real-duplication` 成立。两文件**改动前就已经** `import { ... } from "./gate-script-base.ts"`，
即共享归宿本来就存在，副本是纯维护债。

### 修复
`plugin/scripts/gate-script-base.ts` 在 `git` / `gitLastCommitForPath` 旁新增
`deriveBaseCommit(cwd, makeError)`：接缝形状与既有 `parseJsonArg(raw, makeError)` 同构 ——
**调用方保留自己的错误类型**（`BaseCommitErrorFactory`），code `base-commit-unresolved` 逐字不变
（那是 CLI 分支的字段，也是唯一被测试钉住的东西）。
两处私有副本删除，调用点改为 `deriveBaseCommit(cwd, identityError)`（run-identity.ts:218）与
`deriveBaseCommit(fixtureDir, receiptError)`（stage-receipt.ts:678）。
消息名词统一为与调用方无关的 "an unbindable base commit"（原为 identity / receipt）——这是两副本
消息侧的**唯一**差异，统一后无调用方语义变化。

### 处置后读数（可重跑）
- `grep -rn '^function deriveBaseCommit\|^export function deriveBaseCommit' plugin/scripts/*.ts`
  ⇒ 定义数 = **1**（`plugin/scripts/gate-script-base.ts:1213`）
- `grep -rn 'rev-parse HEAD failed in' plugin/scripts/` ⇒ 消息体只剩 **1** 处（`gate-script-base.ts:1218`；
  `slice-readings.ts:244` 是 `fail()` 返回值形态、非本体，不计入）
- 两个 former carrier 仍是**调用点**（是「抽取」不是「删掉」）：run-identity.ts:218 / stage-receipt.ts:678

### 机检承载（⛔ 不是人眼复核）
`plugin/test/gate-script-base.test.mjs` 新增 5 条：定义恰好一次（含**非空转对照**：谓词能匹配抽取前的
私有形 `function deriveBaseCommit(cwd: string): string {`）、两个 former carrier 不再定义且各自 import、
真 repo 解析出 40-hex 且与 `git()` 同值、不可解析 cwd **必须经调用方工厂抛出**（硬规则 3b：绝不返回 `""`
冒充提交值）、删掉共享导出则消费者 import 失败（机制是真的）。
实跑：`--test-name-pattern deriveBaseCommit` ⇒ tests 5 / pass 5。相关三份测试全绿：
gate-script-base 108/108、run-identity 27/27、stage-receipt 8/8。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `derivebasecommit-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797167444623`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## ADR-007 dark axis
该轴仍暗,理由:本任务只做 plugin/scripts 内部同体抽取，两个调用方改动前就已 import gate-script-base.ts，依赖边/包结构不变（无新增跨包边、无循环、共享 base 本就是该归宿），L_D/L_G 对本 diff 无可测增量；相关不变量由 gate-script-base.test.mjs 的单定义 ratchet 承载（定义数 1，实跑绿）。

## Touches
- `plugin/scripts/run-identity.ts`
- `plugin/scripts/stage-receipt.ts`
- `plugin/scripts/gate-script-base.ts`
- `plugin/test/gate-script-base.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-derivebasecommit-pair.md`
