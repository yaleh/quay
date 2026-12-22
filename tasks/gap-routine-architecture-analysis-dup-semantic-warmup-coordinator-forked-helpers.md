---
id: gap-routine-architecture-analysis-dup-semantic-warmup-coordinator-forked-helpers
title: "architecture-analysis: archguard detect_duplicates on the live root TS
  scope b4f87b21 (scan 2026-12-22T11:53:05Z, 694 files / 16081 functions)
  returns group 9041fed74236cd90 (237 n"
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
archguard detect_duplicates on the live root TS scope b4f87b21 (scan 2026-12-22T11:53:05Z, 694 files / 16081 functions) returns group 9041fed74236cd90 (237 normalized tokens / 13 statements / 17 lines) and group 2e2c71ed (57 tokens / 6 statements / 9 lines) whose members are exactly these two pairs; reading both bodies, the workspace reader is identical apart from the three dynamic-import specifiers (`../config.ts` vs `../../packages/quay/src/config.ts`) and the pid check is identical apart from the TS annotation, so the plugin coordinator forked two helpers out of the product CLI module instead of importing them; tasks/*.md names neither `readWorkspaceViaProvider` nor `isPidAlive` as a dedup subject (the two files that mention them, gap-ac1020 and gap-ac253, are about cold-start carrier roots and quay-fleet session primitives), so this pair is unfiled.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797940243705` · ts `2026-12-22T11:50:43.705Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-semantic-warmup-coordinator-forked-helpers`
- 观测符号：`readWorkspaceViaProvider`、`readWorkspaceTasks`、`isPidAlive`、`pidAlive`
- 涉及文件：
- `packages/quay/src/cli/semantic-warmup.ts:1473`
- `packages/quay/src/cli/semantic-warmup.ts:393`
- `plugin/scripts/semantic-warmup-coordinator.ts:97`
- `plugin/scripts/semantic-warmup-coordinator.ts:189`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
extract — move the workspace reader and the pid check into product-layer leaf modules (the coordinator already dynamic-imports ../../packages/quay/src/config.ts, provider-connect.ts and semantic/report-plan.ts) and import them from both surfaces; AC: a re-scan no longer emits 9041fed74236cd90 / 2e2c71ed and semantic-warmup's own tests stay green on both surfaces.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-semantic-warmup-coordinator-forked-helpers` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:50:43.705Z

## 处置（本任务实际做了什么）
两边都收进【产品层唯一的 body】，插件侧只调用、不再持有副本：

1. `packages/quay/src/workspace-read.ts`（新）——provider ABI 的 workspace reader（`readWorkspaceViaProvider`）及两个类型（`ProjectsWorkspaceRead` / `ProjectsWorkspaceReader`）。`cli/semantic-warmup.ts` 与 `plugin/scripts/semantic-warmup-coordinator.ts` 都从这里 import；前者把两个类型原样 re-export，所以它的 import 面不变。
2. pid liveness 探针收进**已存在的** kernel leaf `packages/quay/src/kernel/pid-alive.ts`（它本来就是「三份 pidAlive」那次 dedup 的产物）：`semantic-warmup.ts` 的私有 `isPidAlive` 与 coordinator 的私有 `pidAlive` 双双删除，改为 import。⛔ 这一条同时修掉两份副本对 **EPERM** 的误读——两份 fork 都把 `EPERM`（进程存在但不属于我们）读成 DEAD，kernel 版本读成 ALIVE。
3. 落点不是随手选的，而是**被 L_G 仪器逼出来的**：第一版把 leaf 放在 `semantic/`，`archguard-runner.ts` 的 `src` scope 从 develop 基线的 `directoryCycleCount=0`（exit 0）变成 `directoryCycleCount=1`（exit 1，SCC = `observation, report, init, gate/config, gate/factories, gate/shared, gate, semantic, core, ""`）。原因是 leaf 的三条动态 import 是「→ src 根」边，而 `"" → semantic` 本来就存在（`mcp-handlers.ts`）。放到 src 根后这三条变成桶内边，剩余一条是既有边 ⇒ 回到 0 环。该测量写进了 leaf 的头注释，防止下一个人再把它挪进子目录。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-semantic-warmup-coordinator-forked-helpers`（routine `architecture-analysis`，runId `architecture-analysis-1797940243705`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

### 复现（正控制：同一检测器、同一谓词、已知为真的样本上先跑一次）
直接用 archguard 自己的检测器（MCP `archguard_detect_duplicates` 调的就是它）`detectDuplicates`，参数
`minStatements=6, minTokens=50, includeTests=false`，在 `develop` 版的**两个文件**上跑：
`GROUP 9041fed74236cd90 tokens=237 stmts=13 lines=17` = `semantic-warmup.ts:1473 readWorkspaceViaProvider` + `semantic-warmup-coordinator.ts:97 readWorkspaceTasks`；
`GROUP 2e2c71ede5a9fbf5 tokens=57 stmts=6 lines=9` = `semantic-warmup.ts:393 isPidAlive` + `semantic-warmup-coordinator.ts:189 pidAlive`。
⇒ 两个 group id（含 finding 里被截断的 `2e2c71ed` 前缀）逐字复现，证明后臂的「0」不是换了个谓词得来的。

### 处置后（同一谓词）
- 同一组文件（现为 4 个：两个调用方 + `workspace-read.ts` + `kernel/pid-alive.ts`）：`scannedFunctions=192, totalGroups=0`。
- **全树同 scope 前后对照**（finding 的现场口径）：
  - 前（主检出 = develop 内容）：`scannedFiles=694 scannedFunctions=16081 totalGroups=26`，两个 group 都在（命中 `9041fed74236cd90`、`2e2c71ede5a9fbf5`）。
  - 后（本任务分支）：`scannedFiles=695 scannedFunctions=16078 totalGroups=24`，命中数 **0**。
  - ⇒ 不是「检测器扫空了」（仍有 24 组），而是这两组消失了；文件数 +1、函数数 -3 也与「删掉两份副本、新增一个 leaf body」一致。
  - 合并 develop 后的**最终树**再扫一次：`scannedFiles=695 scannedFunctions=16077 totalGroups=24`，两个 hash 命中仍为 0（函数数相对上一次 -1，来自同期落地的另一任务 `ci-runs-collect` 的抽取，与本任务无关——读数会随树动，所以这里记的是最终值）。

### 两面测试
`node --experimental-strip-types --test plugin/test/semantic-warmup-*.test.mjs` ⇒ `tests 20 / pass 20 / fail 0`（含 product drain 与 coordinator 的 multi-workspace / resume / global-concurrency 三面）。`tsc --noEmit`（root tsconfig，covers `packages/**`）exit 0。

### ADR-007 暗轴读数
- L_D archguard detect_duplicates: totalGroups=24 staleGroups=0 scannedFiles=695 scannedFunctions=16078 (same-scope control 26 groups with both named hashes present)
- L_G archguard-runner: sixScopesEvaluated=6 directoryCycleCount=0 entitySccCount=0 exit=0 (src directoryCycleCount=0, same as the develop baseline)
- 说明：L_G 这条读数是**先红后绿**的——第一版 leaf 在 `semantic/` 下把 `src` 的目录环从 0 抬到 1（exit 1），改到 src 根后回 0。留下的是测量，不是意向。

## Touches
- `packages/quay/src/workspace-read.ts`
- `packages/quay/src/cli/semantic-warmup.ts`
- `plugin/scripts/semantic-warmup-coordinator.ts`
- `tasks/gap-routine-architecture-analysis-dup-semantic-warmup-coordinator-forked-helpers.md`
