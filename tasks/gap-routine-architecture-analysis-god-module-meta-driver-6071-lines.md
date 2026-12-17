---
id: gap-routine-architecture-analysis-god-module-meta-driver-6071-lines
title: "architecture-analysis: Live reading 2026-12-18:
  plugin/scripts/meta-driver.ts = 6071 lines / 227 `export` statements / 122
  exported functions / 29 imports, carrying 24 `// ── … ──`"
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
Live reading 2026-12-18: plugin/scripts/meta-driver.ts = 6071 lines / 227 `export` statements / 122 exported functions / 29 imports, carrying 24 `// ── … ──` responsibility sections (mechanical half, timeseries derivation, routing, evidence write, finding fingerprint, frozen-corpus replay) with a largest single function of only 58 lines, so the growth is a long flat DAG rather than one tangled function; it grew +2045/-93 over 23 commits in 30 days (last touch 2026-12-15), and it is the largest plugin script that has never had a god-module finding (carrier history: only dup-next-sequence-id@2026-10-24 names it), while every peer was filed — worker-driver 10276, goal-driver 6107 then 7643, driver-runtime 5262, full-suite-runner, open-semantic-discovery-routine 5651.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797524354956` · ts `2026-12-17T16:19:14.956Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-module-meta-driver-6071-lines`
- 观测符号：`collectGoalAcTasks`、`computeDivergences`、`computeSupersederDivergences`、`mcpResultRecords`、`supersedeRelations`、`readRoundCarrier`
- 涉及文件：
- `plugin/scripts/meta-driver.ts:363`
- `plugin/scripts/meta-driver.ts:2075`
- `plugin/scripts/meta-driver.ts:3149`
- `plugin/scripts/meta-driver.ts:4178`
- `plugin/scripts/meta-driver.ts:4793`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract the 24 section-header domains (readings/timeseries, handler routing, round-close evidence write, finding fingerprint, frozen-corpus replay) into sibling modules under plugin/scripts/, leaving meta-driver.ts as the round orchestration entry; the section headers are the seam, not function splitting.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-module-meta-driver-6071-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T16:19:14.956Z

## Disposition（处置结论，可核）

复核 + 实施轮 2026-12-18，worktree `gap-routine-architecture-analysis-god-module-meta-driver-6071-lines`，分叉点 develop `81c942897`。

### 1. finding 复核：属实，且比立案时更大

| 量 | finding（runId `architecture-analysis-1797524354956`） | 本轮实测（分叉点 develop） |
|---|---|---|
| meta-driver.ts 行数 | 6071 | **6321**（`wc -l`） |
| `^export` 语句 | 227 | **233**（`grep -c '^export '`） |
| `// ──` 责任段 | 24 | **25** |
| 顶层 `import` | 29 | **29** |

载体核对：`.quay/routine-findings.jsonl` 共 **4912** 条记录，其中 **2** 条属 runId
`architecture-analysis-1797524354956`（1 条 `kind:"finding"` + 1 条 `kind:"filing-round"`）；
finding 记录的 `concept_key` = `architecture-analysis|god-module-meta-driver-6071-lines`、
`dupKind:"god-package"`、`verdict:"confirmed"`，symbols/files 与本题 Finding 段逐字一致。
⇒ finding 不是「已注意到」，是一条有载体、可重放的读数。

### 2. 处置：抽出 6 个【依赖闭包自足】的责任段 → 6 个兄弟模块（−1202 行 / −19.0%）

判据不是「文件太长」，而是**这一段搬出去会不会闭合成环**：对每个候选段做去注释/去字符串的标识符扫描，
把「本段引用的、却声明在段外的顶层符号」列成闭包；闭包为空（或只差一个**随读者一起搬**的类型）才搬。

| 新模块 | 原责任段 | 行数 | 文件内闭包 |
|---|---|---|---|
| `meta-timeseries-signals.ts` | 时序派生层 | 233 | **空**（纯函数，唯一 import 是 node:path） |
| `meta-round-carrier.ts` | 重复计数 + 载体路径/三态读取 | 144 | 差 `Divergence` 的 id/kind 两字段 ⇒ 本地结构类型 `DivergenceIdentity`（⛔ 不 import 回本文件） |
| `meta-parking-readings.ts` | 停放读数 | 307 | **空**（只依赖外部模块） |
| `meta-mechanism-eco-readings.ts` | 机制生态读数 | 391 | 差 `InertCheckersReading` ⇒ **随读者一起搬** |
| `meta-readings-declaration.ts` | 读数声明覆盖 | 81 | **空**（零 import） |
| `meta-goal-outcome-disposition.ts` | 目标级处置 | 237 | 两个依赖已在同轮成为兄弟模块（单向 import） |

搬迁是**按行号逐字切片**（脚本切片，⛔ 非手抄）；旧址只留 `export … from` + `export type … from`。

可核（本轮实跑，⛔ 非引用）：

- **公开面逐键对比**：`Object.keys(await import("./meta-driver.ts"))` before **163** / after **163** /
  `lost=[]` / `added=[]`
- `wc -l plugin/scripts/meta-driver.ts` → **5119**（−1202；`^export` 233→201，差额正是 6 段再导出）
- `import-graph-check.ts . --json` → `valueSccs=[] typeSccs=[] reverseEdges=[]`，
  `files=727 edges=2284 valueEdges=2081 typeEdges=203`，`kernelChecked:true kernelViolations:[]`
- `bash plugin/scripts/capability-catalog.sh` → `summary: 488 scripts | 488 declared | 0 unclassified | 481 ship`
  （6 个新文件各登记 QUESTION/CADENCE/INVALIDATION/LAST_REAFFIRMED/MATCHING/CONSUMER 六字段）
- 受影响测试：`node --test plugin/test/meta-driver*.test.mjs` → **295 pass / 0 fail**

### 3. 其余 18 段：⛔ 不是「已注意到」，是写明失败在哪一步

24 个责任段里本轮只搬了 6 段；剩下 18 段**不是漏做**，是它们对本文件的依赖闭包**不为空**：

- 它们几乎都经 `MetaRoundReadings`（本文件当前的中央 readings 接口，:302）取字段，或经
  `Divergence` / `CriterionReading` / `ActionFailureReading` 取类型。把任一段搬出去 ⇒ 新模块必须
  `import type { MetaRoundReadings } from "./meta-driver.ts"`，而本文件同时
  `export { … } from "<新模块>"`（`export … from` 在 import-graph-check 里算**值边**）⇒ 闭合一个
  **typeScc**，直接击穿基线（`typeSccs` 基线 = 0，shrink-only）。
- 而**不能先搬中央接口**：`plugin/test/meta-driver.test.mjs:4633` 按**源码文本**读 `MetaRoundReadings`
  的键清单（`readingsTopLevelKeys(META_DRIVER_SRC)`，断言 readings 每个顶层键都在 probe 规格里有声明块）。
  把该接口搬走会让那条判据读不到接口 ⇒ 把一条**正在生效的**抗漂移判据换成 not-evaluated。

**失败在哪一步（一句话）**：抽取停在「新模块需要一个仍住在入口文件里的中央类型」这一步 ——
下一轮必须先做一个**独立切片**：把 readings 的类型面（`MetaRoundReadings` 及其引用类型）搬成
`meta-readings-types.ts`，并**同时**把上面那条源码文本判据的输入改成该模块的源文本；
⛔ 不能与本轮同做（判据输入面一变，本轮就失去「公开面 163→163 + 295 pass」这个回归证据）。

### 4. 读数（ADR-007 暗轴）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=727 edges=2284 valueEdges=2081 typeEdges=203
- L_G archguard: metaDriverLines=5119 extractedSiblingModules=6 runtimeExportsBefore=163 runtimeExportsAfter=163
- 该轴仍暗,理由:本轮未重跑 archguard 的 fanIn/fanOut/god-package 读数（finding 里那三项是 2026-12-17 的 scope 读数，重跑需先对该 worktree 建 .archguard/query）；L_G 只登记可 grep 的行数/模块数/导出面

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-module-meta-driver-6071-lines`（routine `architecture-analysis`，runId `architecture-analysis-1797524354956`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/meta-timeseries-signals.ts`
- `plugin/scripts/meta-round-carrier.ts`
- `plugin/scripts/meta-parking-readings.ts`
- `plugin/scripts/meta-mechanism-eco-readings.ts`
- `plugin/scripts/meta-readings-declaration.ts`
- `plugin/scripts/meta-goal-outcome-disposition.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-routine-architecture-analysis-god-module-meta-driver-6071-lines.md`
