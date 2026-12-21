---
id: gap-routine-architecture-analysis-god-package-report-entity-dense-god-file
title: "architecture-analysis: packages/quay/src/report/ is 6 files / 5863 lines
  / 193 entities / 94 functions (archguard tooManyEntities+tooManyFunctions) and
  is NOT a hub (fanIn 3 / fanO"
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
packages/quay/src/report/ is 6 files / 5863 lines / 193 entities / 94 functions (archguard tooManyEntities+tooManyFunctions) and is NOT a hub (fanIn 3 / fanOut 3, live directory sccs=[]); report-service.ts alone is 2471 lines / 56 entities / 72 exports spanning run orchestration (executeReportRun/prepareReportRun), the GOAL-920 carrier schema (buildGoalCarrier/readGoalCarrier/writeGoalCarrier) and show/latest — a god-file no existing task names for size (only behavior tasks: failure? none with size/split).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797853681626` · ts `2026-12-21T11:48:01.626Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-report-entity-dense-god-file`
- 观测符号：`executeReportRun`、`prepareReportRun`、`buildGoalCarrier`、`readGoalCarrier`、`showReport`、`latestReport`
- 涉及文件：
- `packages/quay/src/report/report-service.ts:1`
- `packages/quay/src/report/report-run-store.ts:1`
- `packages/quay/src/report/report-map-reduce.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract — split report-service.ts by responsibility (run orchestration vs goal-carrier vs show/latest) into report/ siblings or a core/ leaf; AC: report-service.ts ≤ ~800 lines, exports per file bounded, and directory sccs stays [].

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-report-entity-dense-god-file` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T11:48:01.626Z

## Disposition（复核与处置）

**已修（每条都有可复核读数）** — `report-service.ts` 按职责拆成 `report/` 兄弟模块，⛔ 不做 barrel 转发层：所有导入方（src 4 处、plugin/scripts 2 处、测试 18 处）改写为新模块。

| 文件 | 行数（前 → 后） | 顶层 exports |
|---|---|---|
| `report-service.ts` | 2471 → 725 | 73 → 14 |
| `report-namespace.ts`（新） | — → 103 | 4 |
| `report-goal-carrier.ts`（新） | — → 745 | 35 |
| `report-readings.ts`（新） | — → 297 | 6 |
| `report-preview.ts`（新） | — → 594 | 14 |

- `report-service.ts` 现在只剩 run 编排（prepare/execute/resume + checkpoint 机件 + write 相），725 行 ≤ ~800，导出面 14 个（findings 的 suggested action 里唯一逐字给出的数值判据）。
- 目录 scc 仍为 []：`node --experimental-strip-types plugin/scripts/archguard-runner.ts --root .` ⇒ `src — evaluated=true entitySccCount=0 directoryCycleCount=0 directoryCyclesEvaluated=true entities=1702 relations=5485`，六 scope 全 PASS；`packages/quay/test/directory-cycle.test.mjs` 13/13 绿。
- L_G archguard: directoryCycleCount=0（六 scope 全 PASS，src entitySccCount=0）
- 连带重锚（同一次 landing，⛔ 不留给后续轮次）：`GOAL_CARRIER_PRODUCER_REL` → `packages/quay/src/report/report-goal-carrier.ts`（写 `.quay/report-goal-920.json` 的函数搬了；绑定不跟着搬，载体 schema 变更就不再让旧载体读成 stale —— 那正是 AC-1012 存在的理由），AC-1012 的 criterion 字面量同批重锚；`carrier.delivery.readPath` → `report-readings.showReport`（含其测试断言）；两处「report/ 不能 spawn」臂的具名模块清单由 5 个扩到 9 个，新增四个模块受同一不变量覆盖。
- 导入面回归 ①（漏迁的消费者，已补齐）：`plugin/test/report-promotion-single-rule.test.mjs` 仍从 `report-service.ts` 取 `resolveExtractionNamespace`，而它已搬到 `report-namespace.ts` ⇒ fan-in suite 红（`resolveExtractionNamespace is not a function`，7 个测试全挂）。改为从兄弟模块导入（与其余测试同形），该文件实跑 7/7 绿 —— 这条红是本任务的 delta 造成的，不是无关的 develop 基线红。
- 导入面回归 ②（同一缺陷类的**第二次**出现，本轮补齐）：`plugin/test/goal920-carrier-install-gate.test.mjs` 仍从 `report-service.ts` 取 `GOAL_CARRIER_PRODUCER_REL` / `REPORT_GOAL_CARRIER_GOAL` / `REPORT_GOAL_CARRIER_SCHEMA` / `readGoalCarrier`，而这四个已搬到 `report-goal-carrier.ts` ⇒ fan-in suite 红（3 个臂全挂：`TypeError [ERR_INVALID_ARG_TYPE]: The "path" argument must be of type string. Received undefined`）。**为什么解构不报错而是变成 undefined**：ESM 的具名导入在「符号不在目标模块」时才抛 `SyntaxError`，而 `await import(...)` 解构只是取属性 ⇒ 缺失符号静默为 `undefined`，直到臂内 `path.join` 才炸 —— 所以这条红看起来像「路径参数写错」，实际是「符号搬了家而消费者没跟」。改为从兄弟模块导入后该文件实跑 3/3 绿。修法不是「再抽查一个」：把全部 7 个 `report/` 模块（split 后新增的四个 + service/run-store/map-reduce）的**每一个**消费者的**每一个**解构名，逐个对回它来源模块的导出表 —— 未解析项只剩这一个，其余 6 个模块 0 个（硬规则 5b：修一个实例后在同一载体里清点同类适用点）。

**未清除的部分（写明失败在哪一步，⛔ 不以「已注意到」结案）** — 目录级 `tooManyEntities` 读数不会因包内拆文件而下降。archguard 的 TS god-package 判定按目录桶取值（`buildTypeScriptGodPackageMetrics` → `getPackageStats()`，entityCount 只数直接声明在该目录的文件），阈值 `minEntities=50`；`report/` 拆分前后都是 193 entities ⇒ 下一次采样仍会命中 `tooManyEntities`。清除它的唯一路径是把实体搬出该目录桶（子目录重组，且 `report-run-store.ts` 74 exports / `report-map-reduce.ts` 44 exports 等也必须一并搬，每个桶 < 50）——那是独立的重组程序、不是本 finding 的 extract，本任务的范围按 suggested action 只覆盖 extract 这一半。⇒ 本任务关闭的是「god-FILE」，不是「god-PACKAGE」。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-report-entity-dense-god-file`（routine `architecture-analysis`，runId `architecture-analysis-1797853681626`）所描述的问题被复核并处置 —— 复核：原始读数在 develop 树上逐条复现（`report-service.ts` 2471 行 / 73 顶层 exports）；处置：拆成 `report-namespace` / `report-goal-carrier` / `report-readings` / `report-preview` 四个兄弟模块，`report-service.ts` 725 行 / 14 exports（见 `## Disposition` 的表）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 修掉的部分给读数（2471→725 行、73→14 exports、`entitySccCount=0 directoryCycleCount=0`）；未修掉的部分点名失败步骤（目录桶 entityCount=193 ≥ 阈值 50，包内拆文件不改变该桶计数，需子目录重组）。

## DoD
- [x] 上面的判据实跑通过 —— 19 个 report/GOAL-920 测试文件逐个跑绿（`goal920-report-carrier` 9/9、`report-refresh-routine` 14/14、`directory-cycle` 13/13、`quay-report-webui-contract`、`quay-report-preview-ui`、`quay-report-run-recovery` 等），`npx tsc --noEmit -p packages/quay` 0 错误，`archguard-runner.ts --root .` PASS。第 20 个消费者 `report-promotion-single-rule` 的导入在本轮补齐后 7/7 绿；第 21 个消费者 `goal920-carrier-install-gate` 的导入在本轮补齐后 3/3 绿，并按该缺陷类对 7 个 `report/` 模块做了全量消费者导出名核对（未解析项 0）。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 实现由本 worker 会话（派发链）执行；例程只产出 `.quay/routine-findings.jsonl` 的 finding 记录。

## Touches
- `packages/quay/src/report/report-service.ts`
- `packages/quay/src/report/report-namespace.ts`
- `packages/quay/src/report/report-goal-carrier.ts`
- `packages/quay/src/report/report-readings.ts`
- `packages/quay/src/report/report-preview.ts`
- `packages/quay/src/report/report-run-store.ts`
- `packages/quay/src/report/report-map-reduce.ts`
- `packages/quay/src/cli/report.ts`
- `packages/quay/src/mcp-handlers.ts`
- `packages/quay/src/serve/report-routes.ts`
- `packages/quay/src/serve/report-ui.ts`
- `plugin/scripts/coldstart-warmup-carrier.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/test/goal920-carrier-install-gate.test.mjs`
- `plugin/test/goal920-prompt-schema-single-definition.test.mjs`
- `plugin/test/goal920-report-carrier.test.mjs`
- `plugin/test/goal920-report-stale-namespace.test.mjs`
- `plugin/test/quay-report-claude-map-reduce-replay.test.mjs`
- `plugin/test/quay-report-incremental.test.mjs`
- `plugin/test/quay-report-latest-complete-only.test.mjs`
- `plugin/test/quay-report-map-reduce-replay.test.mjs`
- `plugin/test/quay-report-preview-snapshot-revisions.test.mjs`
- `plugin/test/quay-report-preview-ui.test.mjs`
- `plugin/test/quay-report-preview.test.mjs`
- `plugin/test/quay-report-snapshot.test.mjs`
- `plugin/test/quay-report-webui-contract.test.mjs`
- `plugin/test/report-promotion-single-rule.test.mjs`
- `plugin/test/report-refresh-routine.test.mjs`
- `plugin/test/report-state-vocabulary.test.mjs`
- `plugin/test/semantic-report-plane-baseline.test.mjs`
- `plugin/test/task-semantic-demand-assembly.test.mjs`
- `goals/AC-1012-goal-920-的报告载体必须绑定其生产者源码身份-载体由旧版-report-service-ts-写出时不得被读成当.md`
- `tasks/gap-routine-architecture-analysis-god-package-report-entity-dense-god-file.md`

## Blocker

**2026-12-21T20:20:22.484Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: __PERFILE__ duration_ms=107 plugin/test/goal920-carrier-install-gate.test.mjs passed=false end_ms=1797884185017 cpu_ms=99.939 mem_peak_kb=61456 [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/goal920-carrier-install-gate.test.mjs,plugin/test/goal920-carrier-install-gate.test.mjs,plugin/test/goal920-carrier-install-gate.test.mjs,plugin/test/goal920-carrier-install-gate.test.mjs changed=-]
- run_id：wk-prod-anchor
