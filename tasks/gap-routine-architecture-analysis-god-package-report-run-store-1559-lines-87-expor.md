---
id: gap-routine-architecture-analysis-god-package-report-run-store-1559-lines-87-expor
title: "architecture-analysis: scope 26b300e9 (generatedAt 2026-12-23T08:57:41Z,
  no packages/ file changed since that snapshot): report/ = 10 files / 6722 LOC
  / 208 entities, fanIn 149, fa"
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
scope 26b300e9 (generatedAt 2026-12-23T08:57:41Z, no packages/ file changed since that snapshot): report/ = 10 files / 6722 LOC / 208 entities, fanIn 149, fanOut 385, cycleCount 0; report-run-store.ts alone is 1559 lines / 87 exports / 15 internal sections carrying four distinct persistence carriers (run manifest, model-shard resume cache, latest.el.json pointer, cancel fact) — ~2x the ~800-line / 14-export bar the done task gap-routine-architecture-analysis-god-package-report-entity-dense-god-file set for its sibling report-service.ts, which has itself drifted 725 -> 837 lines / 15 exports.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798026681094` · ts `2026-12-23T11:51:21.094Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-report-run-store-1559-lines-87-exports`
- 观测符号：`createRunManifest`、`writeRun`、`readRun`、`latestRunId`、`reportFilePath`、`cancelFilePath`、`tokenReading`
- 涉及文件：
- `packages/quay/src/report/report-run-store.ts:412`
- `packages/quay/src/report/report-service.ts:1`
- `packages/quay/src/report/report-map-reduce.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract the run-manifest / model-shard-cache / latest-pointer / cancel-fact carriers into report/run-store/ siblings (the layout comment stays the single writer), keep report-service.ts out of their import surface, then re-run node --test packages/quay/test/directory-cycle.test.mjs before landing.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-report-run-store-1559-lines-87-exports` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:51:21.094Z

## Disposition（复核与处置）

**已修（每条都有可复核读数）** — `report-run-store.ts`（1559 行 / 87 顶层 exports）承载的四个持久载体拆进 `report/run-store/` 兄弟模块，⛔ 不做 barrel 转发层：

| 新模块 | 行数 | exports | 承载 |
|---|---|---|---|
| `run-store/layout.ts` | 78 | 10 | THE layout（`REPORT_LAYOUT` + 全部路径构造器）；布局头注释在此，是布局的单一写者 |
| `run-store/types.ts` | 275 | 20 | run 载体词汇（schema / phase / ledger / synthesis / token reading） |
| `run-store/run-manifest.ts` | 265 | 8 | run 清单（create / write / read / list + provenance 投影） |
| `run-store/run-recovery.ts` | 261 | 14 | 执行器活性、中断检测、quarantine write-once FACT |
| `run-store/model-shards.ts` | 48 | 2 | 每快照的 shard 复用缓存 |
| `run-store/latest-pointer.ts` | 50 | 4 | `latest.json` 指针读写（闸仍在 report-run-store.ts） |
| `run-store/cancel-fact.ts` | 59 | 4 | write-once 取消 FACT |

- `report/report-run-store.ts`：**1559 → 681 行，87 → 26 exports**。保留不可变 report 文档（content-addressed）、CLI/MCP status 投影、latest-eligibility 闸（对 report DOCUMENT 的判定，AC-1004）与 preview 载体。
- **布局单一写者**：`REPORT_LAYOUT` 的定义搬到 `run-store/layout.ts`，`report-snapshot.ts` 重导出**同一个绑定**（⛔ 不是第二份副本）⇒ 既有读者（goal-carrier / preview / CLI / 测试）不变，而四个载体不重写任何 `.quay/reports/...` 字面量。
- **导入面**：无 barrel —— 12 个 src 站点、2 个 plugin/scripts、22 个测试逐个改到新归属模块（`readRun` 等已不在 `report-run-store.ts`）。`report-service.ts` 不在任何载体的导入面内；`run-store/` 只 import `kernel/`、`core/` 与自身兄弟 ⇒ 目录图不新增 `report ⇄ report/run-store` SCC。
- L_G archguard: directoryCycleCount=0 entitySccCount=0

（该读数的出处：scope `0f169698`，generatedAt `2026-12-23T14:39:00.185Z`，staleness `fresh`；`packages/quay/src` 1741 entities / 5585 relations。`node --test packages/quay/test/directory-cycle.test.mjs` 13/13 绿，`cycles=[]`。）

**未清除的部分（写明失败在哪一步）** — 目录桶粒度的 `tooManyEntities` 不会因文件级拆分而消失：archguard 按**目录桶内直接声明的实体**计数，阈值 `minEntities=50`。同一 scope 实测：`report` 桶 208 → **157** entities（仍 ≥50）；新桶 `report/run-store` = **51** entities（7 文件，同样 ≥50）。⇒ 本任务修掉的是 finding 逐字点名的 god-FILE 及其四载体混装；god-PACKAGE 桶读数（`packages/quay/src` 下多个桶均 ≥50：root 319 / core 318 / report 157 / cli 153 …）是 archguard 的 per-directory 计数，文件级 extract 只在桶内移动实体。清除它需要把实体再搬出一层（且 `report` 桶余量主要来自本 finding 未涉及的 `report-map-reduce.ts` 966 行 / `report-goal-carrier.ts` 867 行 / `report-service.ts` 842 行），属独立重组程序、不在本条 requested action 的 extract 范围内。**失败点 = 文件级 → 桶级的换算这一步，不是导入面或行为。**

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-report-run-store-1559-lines-87-exports`（routine `architecture-analysis`，runId `architecture-analysis-1798026681094`）所描述的问题被复核并处置 —— 复核：`report-run-store.ts` 1559 行 / 87 exports 在 develop tip 逐字复现；处置：四个载体拆进 `report/run-store/` 七个兄弟模块，`report-run-store.ts` 681 行 / 26 exports（见 `## Disposition` 的表）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 修掉的部分给读数（1559→681 行、87→26 exports、七个新模块各 ≤275 行 / ≤20 exports、`directoryCycleCount=0 entitySccCount=0`）；未修掉的部分点名失败步骤（目录桶 entityCount：`report`=157、`report/run-store`=51，均 ≥ archguard `minEntities=50`，文件级拆分不改变桶计数）。

## DoD
- [x] 上面的判据实跑通过 —— `npx tsc --noEmit -p packages/quay` 0 错误；`node --test packages/quay/test/directory-cycle.test.mjs` 13/13；22 个改动测试文件逐个跑绿（`quay-report-snapshot`/`run-recovery`/`report-state-vocabulary`/`quay-report-preview` 23/23，`quay-report-latest-complete-only`/`preview-ui`/`preview-snapshot-revisions`/`report-promotion-single-rule`/`quay-report-incremental` 19/19，`quay-report-claude-map-reduce`/`map-reduce-replay`/`claude-map-reduce-replay` 23/23，`goal920-carrier-install-gate`/`goal920-report-carrier`/`goal920-report-stale-namespace`/`report-latest-goal-states-run-identity`/`report-synthesizer-role`/`semantic-report-served-model`/`semantic-report-namespace-alignment` 36/36，`quay-report-webui-contract`/`webui-citations`/`webui-window`/`semantic-report-plane-baseline`/`semantic-report-plane-containment` 14/14，`model-batch-inventory`/`report-refresh-routine` 25/25）；archguard scope 0f169698 `directoryCycleCount=0`、`entitySccCount=0`。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 实现、验证与落痕由本 worker 会话（派发链）执行；例程只产出 `.quay/routine-findings.jsonl` 的 finding 记录（runId `architecture-analysis-1798026681094`）。

## Touches
- `packages/quay/src/report/report-run-store.ts`
- `packages/quay/src/report/report-snapshot.ts`
- `packages/quay/src/report/report-service.ts`
- `packages/quay/src/report/report-map-reduce.ts`
- `packages/quay/src/report/report-goal-carrier.ts`
- `packages/quay/src/report/report-model-call.ts`
- `packages/quay/src/report/report-preview.ts`
- `packages/quay/src/report/report-readings.ts`
- `packages/quay/src/report/run-store/layout.ts`
- `packages/quay/src/report/run-store/types.ts`
- `packages/quay/src/report/run-store/run-manifest.ts`
- `packages/quay/src/report/run-store/run-recovery.ts`
- `packages/quay/src/report/run-store/model-shards.ts`
- `packages/quay/src/report/run-store/latest-pointer.ts`
- `packages/quay/src/report/run-store/cancel-fact.ts`
- `packages/quay/src/cli/report.ts`
- `packages/quay/src/mcp-handlers.ts`
- `packages/quay/src/model-batch-inventory.ts`
- `packages/quay/src/serve/report-routes.ts`
- `packages/quay/src/serve/report-ui.ts`
- `plugin/scripts/coldstart-warmup-carrier.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/test/goal920-carrier-install-gate.test.mjs`
- `plugin/test/model-batch-inventory.test.mjs`
- `plugin/test/quay-report-claude-map-reduce-replay.test.mjs`
- `plugin/test/quay-report-claude-map-reduce.test.mjs`
- `plugin/test/quay-report-latest-complete-only.test.mjs`
- `plugin/test/quay-report-map-reduce-replay.test.mjs`
- `plugin/test/quay-report-preview-snapshot-revisions.test.mjs`
- `plugin/test/quay-report-preview-ui.test.mjs`
- `plugin/test/quay-report-preview.test.mjs`
- `plugin/test/quay-report-run-recovery.test.mjs`
- `plugin/test/quay-report-snapshot.test.mjs`
- `plugin/test/quay-report-webui-citations.test.mjs`
- `plugin/test/quay-report-webui-contract.test.mjs`
- `plugin/test/quay-report-webui-window.test.mjs`
- `plugin/test/report-latest-goal-states-run-identity.test.mjs`
- `plugin/test/report-promotion-single-rule.test.mjs`
- `plugin/test/report-refresh-routine.test.mjs`
- `plugin/test/report-state-vocabulary.test.mjs`
- `plugin/test/report-synthesizer-role.test.mjs`
- `plugin/test/semantic-report-namespace-alignment.test.mjs`
- `plugin/test/semantic-report-plane-containment.test.mjs`
- `plugin/test/semantic-report-served-model.test.mjs`
- `tasks/gap-routine-architecture-analysis-god-package-report-run-store-1559-lines-87-expor.md`
