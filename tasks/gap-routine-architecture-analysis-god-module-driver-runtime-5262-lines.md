---
id: gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines
title: "architecture-analysis: plugin/scripts/driver-runtime.ts is 5262 lines /
  213 exports / 39 self-labelled concern banners with fanIn=517 (2nd highest in
  the flat plugin/scripts scope "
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
plugin/scripts/driver-runtime.ts is 5262 lines / 213 exports / 39 self-labelled concern banners with fanIn=517 (2nd highest in the flat plugin/scripts scope after the 400-line gate-script-base lib), fanOut=221, cycleCount=0; three self-contained readings clusters are separable (:683-895 carrier stats/streaming, :3388-3638 loaded-vs-installed/pointer version, :4120-5103 anchor lifecycle start/stop/drain/restart), while the memory-envelope block (:1689-2226) is deliberately pinned in this file to avoid closing the probe→runner-concurrency→driver-runtime SCC (comment :1929, import-graph valueSccs ratchet 0); never individually filed — the 2026-11-08 cluster finding named it but was rejected at quality-dedup-rate.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1796486556226` · ts `2026-12-05T16:02:36.226Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`carrierStats`、`statePaths`、`readAnchorEnvelope`、`spawnAnchor`、`launchArgv`、`runAsync`、`loadedVersionReading`、`readAnchorLoopLifecycle`、`startKind`、`stopKind`
- 涉及文件：
- `plugin/scripts/driver-runtime.ts:1`
- `plugin/scripts/driver-runtime.ts:683`
- `plugin/scripts/driver-runtime.ts:1689`
- `plugin/scripts/driver-runtime.ts:1929`
- `plugin/scripts/driver-runtime.ts:3388`
- `plugin/scripts/driver-runtime.ts:4120`
- `plugin/scripts/driver-runtime.ts:5262`
- kind：`god-module`
- verdict：`CONFIRMED — god module, partially cycle-pinned`

## Requested action
Extract the three readings clusters into NEW top-level sibling modules (static imports only; flat layout preserved) re-exported by driver-runtime, importing only leaf libs so import-graph valueSccs stays 0; KEEP the memory-envelope block in place; AC: the three clusters no longer live in driver-runtime.ts, its public export list is unchanged, capability-catalog-declarations.json declares each new plugin/scripts file, and import-graph-check + plugin suite + dist bundle are green.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-05T16:02:36.226Z

## Disposition（处置结论，可核）

复核 + 实施时间 2026-12-07，worktree `gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines`，分叉点 develop `9c8d108e2`。
finding 的 5262 行读数对应 `cfa029ef9`（2026-11-08）；本轮起点该文件已长到 **5771 行**（`wc -l plugin/scripts/driver-runtime.ts`）。

### 1. 读数复核：finding 属实，且比立案时更大

| 量 | finding | 本轮实测（起点 worktree） |
|---|---|---|
| driver-runtime.ts 行数 | 5262 | **5771**（`wc -l`） |
| 运行时导出数 | 213（含类型） | **227 个运行时导出**（`Object.keys(await import("./driver-runtime.ts")).length`） |
| 第一簇（carrier stats/streaming） | :683-895 | :688-898（212 行） |
| 第二簇（loaded-vs-installed/pointer） | :3388-3638 | :3762-4010（249 行） |
| 第三簇（anchor lifecycle） | :4120-5103 | :3951-4978（1028 行） |
| memory-envelope 块 | :1689-2226（含 `spawnAnchor`） | :1642-2178（`spawnAnchor` 在 :2132） |

### 2. 处置：前两簇【已修】；第三簇【实测不可按本指令抽取 —— 指令的两半互相矛盾】

#### 2.1 已修：两簇 + 它们的传递叶子依赖 → 6 个新的顶层兄弟模块

搬迁是**按行号逐字切片**（脚本切片，非手抄）；旧址只留 `import` + 原样再导出（⛔ 不是复制一份）。

| 新模块 | 内容 | 行数 |
|---|---|---|
| `plugin/scripts/driver-carrier-readings.ts` | **第一簇**：`CarrierFileStat`/`CarrierStats`/`scanCarrierFile`/`carrierStats`/`statePaths`/`pidArgFile`/`driverArgvForKind` | 212 |
| `plugin/scripts/driver-version-readings.ts` | **第二簇**：`PathQuayVersionReading`/`loadedVersionReading`/`DRIVER_HOST_PROBE`/`pathResolvedQuay`/`pathQuayVersionReading`/`pluginRootVersion`/`PointerReadingState`/`PointerReading`/`pointerReading` | 250 |
| `plugin/scripts/driver-kinds.ts` | 依赖：`DriverKind`/`KindSpec`/`DRIVER_KINDS`/`KNOWN_KINDS`（纯数据表，零 import） | 135 |
| `plugin/scripts/driver-pid-files.ts` | 依赖：`readPidFile`/`writePidFile` | 26 |
| `plugin/scripts/driver-kernel-paths.ts` | 依赖：`resolveKernelScriptsDir`/`resolveKernelPluginRoot`（`QUAY_PLUGIN_ROOT` 覆盖语义原样保留） | 46 |
| `plugin/scripts/driver-anchor-state.ts` | 依赖：`ANCHOR_*_REL`/`anchorPaths`/`readAnchorPid`/`KernelBundleSyncState`/`AnchorBundleReading`/`readAnchorBundleReading` | 115 |

⛔ `kernelSelfPath()` **刻意留在 driver-runtime.ts**：它回答的是「**入口文件**自身路径」（`__supervise`
自重启的 cmdline 载体，`driver-runtime.ts:4744` 一带的自 spawn），⛔ 不是「kernel 资源住哪」——把它搬走
会让 raw 布局下的自重启 exec 一个没有 main 的模块。两个量分开记录（`driver-kernel-paths.ts` 头注释）。

可核（本轮实跑，⛔ 非引用）：

- **公开导出面逐键对比**：`before 227 / now 227 / LOST=[] / ADDED=[]`（`Object.keys(await import(...))` 前后各取一次）
- `wc -l plugin/scripts/driver-runtime.ts` → **5138**（−633）
- `import-graph-check . --json` → `valueSccs=[] typeSccs=[] reverseEdges=[]`，baseline `{valueSccs:0, typeSccs:0, reverseEdges:0}`，verdict ok（files=651 edges=1875 valueEdges=1709 typeEdges=166）
- `bash plugin/scripts/capability-catalog.sh` → `summary: 425 scripts | 425 declared | 0 unclassified | 418 ship`（6 个新文件各声明 6 个字段）
- `node --test plugin/test/driver-runtime-s0*.test.mjs driver-runtime-s1*.test.mjs driver-runtime-loaded-version-drift driver-runtime-path-resolved-version` → **83 pass / 0 fail**
- `node --test plugin/test/driver-anchor*.test.mjs plugin/test/driver-cli.test.mjs plugin/test/driver-runtime-control-plane.test.mjs` → **90 pass / 1 skipped / 0 fail**

#### 2.2 第三簇：不是「自包含」，且与本指令的另一半直接冲突

对区间 :3951-4978（1028 行）做**去注释/去字符串**的标识符扫描（保留行号），该簇调用 **9 个仍住在
driver-runtime.ts 里**的符号（行号为本轮 worktree）：

`spawnAnchor@2132`、`statusForKind@3699`、`aliveness@3573`、`kernelSelfPath@174`、
`loopReadinessMarker@913`、`anchorHosts@941`、`readDesired@1194`、`updateDesired@1237`、
`runEnvironmentSmoke@2675`。

其中 `spawnAnchor`（:2132）**正落在本 finding 要求 KEEP in place 的 memory-envelope 块**（:1642-2178）里，
且 `startKindViaAnchor` 真的调用它（`const r = spawnAnchor(root);`）。

⇒ 若把该簇搬进新模块而 driver-runtime 仍再导出它，新模块必须 `import { spawnAnchor } from
"./driver-runtime.ts"`，而 driver-runtime 同时有 `export … from "./driver-anchor-lifecycle.ts"` —— 两条
**值边**闭合成 2 节点 SCC，直接击穿本 finding 自己写明的验收条件（`import-graph` 的 `valueSccs` 基线 =
0，shrink-only 棘轮，`import-graph-check.ts` 头注释把 `export … from` 明确算作值边）。

**失败在哪一步（一句话）**：抽取执行停在「新模块需要一个仍在入口文件里的符号」这一步 —— 而其中
`spawnAnchor` 被同一条指令固定住 ⇒ 「三簇都要搬走」∧「memory-envelope 块留在本文件」在第三簇上
**不可同时成立**。

**两条可行解（各自付什么）**：
- (a) 把 memory-envelope 块也搬进 `driver-anchor-envelope.ts`：该块**不** import
  `effective-capacity-probe.ts` ⇒ `probe → runner-concurrency → driver-runtime` 的 SCC 不会被闭合，
  `valueSccs` 仍可为 0；再把上列 9 个符号的闭包一起搬（anchor 状态读侧 / supervisor 的
  `aliveness`+`statusForKind` / env 冒烟）。代价：与「KEEP」条直接冲突，新增约 5 个模块、driver-runtime
  再降约 2500 行 —— 是一次**更大的**切片，不适合与本例行 finding 的「两簇」同轮混做。
- (b) 本轮选择：保持 envelope 在入口文件，第三簇不搬；把它与 9 个依赖的闭包作为下一次切片的输入登记
  （见 2.4 的「下一步执行增量」）。

#### 2.3 构建面联动（本轮**同轮**修，⛔ 不是顺手）

`packages/quay/scripts/build-plugin-dist.mjs::scanPluginSelfReferences()` 从 `DRIVER_KINDS` 的
`driver:` 字段派生**六个 driver 的 dist 入口集**，而它只读 driver-runtime.ts。表搬进
`driver-kinds.ts` 之后，六个 driver 会静默地从 shipped artifact 消失（=「检测到了但没动作」同形）。

已改：该**一个字段形态**（`driver: "<name>.ts"`，数据表字段、非 path 拼接）改为扫**全部**
`plugin/scripts/*.ts`；两个 path 形态（`"plugin","scripts","X.ts"` / `resolveKernelSibling("X.ts")`）
**仍只扫 driver-runtime.ts**（理由不变：它们会命中非 spawn 的 readFile 文本读）。

可核：`scanPluginSelfReferences(process.cwd()+"/plugin")` 返回 **8 条** =
`promotion/worker/outer/quality-gate/meta/goal-driver.ts` + `ready-pool-check.ts` + `send-to-session.ts`
（`X.ts` 假阳性已在同轮消除：注释里不再出现该字面形态）。

#### 2.4 下一步执行增量（本任务不执行）

① 立切片任务：把 memory-envelope 块（:1642-2178）+ 上列 9 个符号的闭包搬成
`driver-anchor-envelope.ts` / `driver-status-readings.ts`，**然后**第三簇才能整体搬进
`driver-anchor-lifecycle.ts`；② 该切片必须同时验证 `import-graph-check` 的 `valueSccs` 仍为 0
（这正是本条 finding 的第二个验收面）。

### 3. 复核命令（可重跑）

```bash
wc -l plugin/scripts/driver-runtime.ts plugin/scripts/driver-{kinds,pid-files,kernel-paths,anchor-state,carrier-readings,version-readings}.ts
node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts . --json | head -12
bash plugin/scripts/capability-catalog.sh | tail -1
node --input-type=module -e 'import("./packages/quay/scripts/build-plugin-dist.mjs").then(m=>console.log(m.scanPluginSelfReferences(process.cwd()+"/plugin").size))'   # 期望 8
node --test plugin/test/driver-runtime-s0*.test.mjs plugin/test/driver-runtime-s1*.test.mjs
```

### 4. 读数（ADR-007 暗轴）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=651 edges=1875 valueEdges=1709 typeEdges=166
- L_G archguard: driverRuntimeLines=5138 extractedSiblingModules=6 runtimeExportsBefore=227 runtimeExportsAfter=227
- GIT 轴（L_T/L_C）本切片不触及（纯 plugin 内部拆分，无产品行为变更；`quay driver status` 的三格读数由既有测试覆盖）
- 该轴仍暗,理由:本轮未重跑 archguard 的 fanIn/fanOut（finding 里那两项是 2026-12-05 的 scope 读数，重跑需要重建 .archguard scope，与本次纯搬移无关）；L_G 只登记可 grep 的行数/模块数/导出面

### 5. 落地轮修复（2026-12-07，suite red 的真实成因）

上一轮 `exited-not-landed` 的 suite 红**不是环境噪声，是本任务自己的 delta**（机械 hint 判 UNRELATED 是错的）：
`plugin/test/enum-surface-parity-check.test.mjs` 的 host-repo 断言实测复现，失败原文
`AssertionError: built-in registry must be green on this tree`，指向
`[driver-kind] plugin/scripts/driver-runtime.ts — NOT-EVALUATED (declaration of 'DRIVER_KINDS' not found)`，并红了 3（9 个表层 not-evaluated）。

**成因**：ADR-036 的枚举权威登记表把 driver-kind 的权威钉在 `plugin/scripts/driver-runtime.ts` 的
`DRIVER_KINDS` **声明**上（`extract: ts-object-keys` 只认 `export const … = {…}`）。§2.1 把这张数据表
逐字搬进 `driver-kinds.ts`，driver-runtime.ts 只保留 `export { DRIVER_KINDS }` 再导出 —— 再导出不是声明，
所以权威面读不到，9 个表层随之 not-evaluated。

**修法**（与同一登记表里 driver-verb 的既有先例同形：**权威位置随词表移动，⛔ 不是新增一个来源**）：
`plugin/scripts/enum-surface-parity-check.ts` 的 AUTHORITIES 行改为
`file: "plugin/scripts/driver-kinds.ts"`，并在注释里写明搬迁与本轮原因。

可核（本轮实跑）：
- `node --no-warnings --experimental-strip-types plugin/scripts/enum-surface-parity-check.ts --root .` → `PASS: all 27 registered surfaces consistent (3 known drift, 0 not evaluated)`，exit 0（修前：9 not-evaluated / exit 3）
- `node --test plugin/test/enum-surface-parity-check.test.mjs` → **15 pass / 0 fail**（修前 1 fail）
- `anti-drift-touches-check --merge-target develop` → OK，enum-surface-parity-check.ts 已登记进 Touches

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-module-driver-runtime-5262-lines`（routine `architecture-analysis`，runId `architecture-analysis-1796486556226`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/driver-kinds.ts`
- `plugin/scripts/driver-pid-files.ts`
- `plugin/scripts/driver-kernel-paths.ts`
- `plugin/scripts/driver-anchor-state.ts`
- `plugin/scripts/driver-carrier-readings.ts`
- `plugin/scripts/driver-version-readings.ts`
- `plugin/scripts/enum-surface-parity-check.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `packages/quay/scripts/build-plugin-dist.mjs`
- `tasks/gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines.md`

## Blocker

**2026-12-06T22:42:38.130Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: built-in registry must be green on this tree
- run_id：wk-prod-anchor
- session_id：f0a0abd8-5353-4162-a798-40b7258893ee
- **状态：已修复**（2026-12-07，真实成因与修法见 §5；enum-surface-parity 修后 15 pass / 0 fail）
