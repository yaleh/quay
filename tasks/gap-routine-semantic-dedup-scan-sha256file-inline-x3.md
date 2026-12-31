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

## Resolution
修掉了（不是「已注意到」）。`plugin/scripts/sha256.ts` 现在**拥有**文件形态：`sha256File(filePath)`
读字节并委托 `sha256OfBuffer`，因此该 leaf 仍只有**两个** digest body，文件形态是输入适配器而非第三个散列；
它在文件不可读时**抛出**（与 `readFileSync` 及其两个兄弟同契约）。四个 `sha256File` 声明现在**全部**委托，
零内联 digest body。

- `build-evidence-manifest.ts`：导出名保留为 leaf 的**别名**（`sha256File` / `sha256String`，两个 collector 从
  这里 import）。
- `codebuddy-probe-lib.ts`：`string | null` 契约作为**薄 try/catch** 留在调用方 —— "不可读 ⇒ null" 是该探针
  的契约而不是 leaf 的（硬规则 3b：缺读数不得与摘要同形）。
- `stage-receipt.ts`：本体删除，名字改为**纯 re-export**（`workflow-journal.ts` 的 import 路径不变）。
- `worker-fan-in.ts`：import leaf，并删掉随之不再使用的 `createHash` import。

硬规则 5b（成簇的兄弟实例，⛔ 不只修被报出来的那一个）：对每个 Touches 文件 grep 同一 digest body，
同一批再修掉三处 —— `codebuddy-probe-lib.ts` 里内联的 `update(fs.readFileSync(p))`（stamp 遍历，包进它
本来就有的 try/catch）、该文件对字符串的内联 `update(text)`（→ `sha256OfString`）、以及
`build-evidence-manifest.ts` 的 `manifestRefForReceipt`（→ `sha256OfString(shallowSortedJson(manifest))`，
字节完全相同：UTF-8 字符串 update 就是两种写法的同一含义），连带删掉两个失去用途的 import。

判据实跑读数（本分支，改动后）：
- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 (files=872 edges=2915) — 依赖结构读数，来自 `node --experimental-strip-types plugin/scripts/import-graph-check.ts --check`
- 普查读数：`sha256-single-home-census.ts --check` → `PASS: 0 sha256 hex wrappers outside the leaves across 722 source file(s); leaves carry 3 declaration(s)`，且 out-of-population 列表里**不再有任何 `#sha256File`**（`stage-receipt` / `build-evidence-manifest` / `codebuddy-probe-lib` / `worker-fan-in` 的四处声明已全部委托）。
- 测试读数：`node --test plugin/test/sha256-single-home-census.test.mjs` → 9/9 pass，其中新增 arm ⑤ 断言四个调用点对同一份字节返回**同一个** digest（与独立计算的 digest 比对），且 leaf 对缺失文件仍抛出、`codebuddy-probe-lib` 仍折成 `null`。

残留（**本任务 Touches 之外**，报出而非静默丢弃）：`grep -rn "createHash(['\"]sha256['\"])\.update(\s*fs\.readFileSync" plugin/scripts packages/*/src` 仍有 6 处真实代码文件散列 ——
`plugin/scripts/meta-driver.ts:5949`、`plugin/scripts/suite-fs-trace.ts:71`、`plugin/scripts/mirror-pair-drift-check.ts:93`、
`plugin/scripts/worker-driver.ts:4538`、`packages/quay/src/init/delivery-surface.ts:277`、`packages/quay/src/init/provider-maintenance.ts:306`。
它们都不是 `sha256File` **声明**（本 finding 的 concept），且两处 `packages/**` 会牵动已发布的 dist 契约 ⇒
归后续任务，不属本任务写面。普查把这些留在 out-of-population 行里可见（并已把该行理由从过期的
"no leaf offers sha256OfFile" 改成「leaf 的 `sha256File` 已覆盖，本普查只判 pass-through 包装器」）。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `sha256file-inline-x3`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798717507069`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/sha256.ts`
- `plugin/scripts/build-evidence-manifest.ts`
- `plugin/scripts/codebuddy-probe-lib.ts`
- `plugin/scripts/stage-receipt.ts`
- `plugin/scripts/worker-fan-in.ts`
- `plugin/scripts/sha256-single-home-census.ts`
- `plugin/test/sha256-single-home-census.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-sha256file-inline-x3.md`
