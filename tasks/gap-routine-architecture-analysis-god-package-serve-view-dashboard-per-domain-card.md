---
id: gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card
title: "architecture-analysis: serve/view is the repo-max fanIn package at 573
  (516 when gap-routine-architecture-analysis-god-package-serve-view-fanin-516
  was filed, 515 in its own dispos"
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
serve/view is the repo-max fanIn package at 573 (516 when gap-routine-architecture-analysis-god-package-serve-view-fanin-516 was filed, 515 in its own disposition), fanOut 200, 8 files / 90 entities, cycleCount 0; serve-dashboard.ts is 1438 lines / 40 exports holding EVERY domain card renderer (tests 66, sys 409, task 466, goal 608, fan-in 673, grid 796) — exactly the 'per-domain card renderer' increment that done task recorded as its next step and never executed, while the reading grew +58 entities-edges (+11%) with no decomposition.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798026681094` · ts `2026-12-23T11:51:21.094Z`。该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-serve-view-dashboard-per-domain-cards-1438-lines`
- 观测符号：`renderTestsCard`、`renderSysCard`、`renderTaskCard`、`renderGoalCard`、`renderFanInCard`、`renderCardGrid`
- 涉及文件：
- `packages/quay/src/serve/view/serve-dashboard.ts:66`
- `packages/quay/src/serve/view/serve-dashboard.ts:409`
- `packages/quay/src/serve/view/serve-dashboard.ts:796`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
extract one module per dashboard domain (serve/view/cards/<domain>.ts) keeping renderCardGrid + the refresh script behind, then assert the parent->child-only direction by running node --test packages/quay/test/directory-cycle.test.mjs (must stay 13/13) and archguard_detect_cycles scope 26b300e9 outputScope=package (cycles must stay []).

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-serve-view-dashboard-per-domain-cards-1438-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:51:21.094Z

## Disposition

### 1. 复核：finding 逐字命中（按位置，不按关键词）

`.quay/routine-findings.jsonl` 中 runId `architecture-analysis-1798026681094` / findingId
`god-package-serve-view-dashboard-per-domain-cards-1438-lines` 的记录与任务体一致：verdict `confirmed`、
kind `god-package`、符号 `renderTestsCard` / `renderSysCard` / `renderTaskCard` / `renderGoalCard` /
`renderFanInCard` / `renderCardGrid`。本轮开工实测同一读数：`wc -l serve-dashboard.ts` = **1438**。

### 2. 处置：修掉 —— 每个 dashboard 域一个模块，父模块保留 grid + refresh script

`packages/quay/src/serve/view/serve-dashboard.ts` **1438 → 866 行**（−572）。新模块：

| 模块 | 行 | 承载 |
|---|---|---|
| `serve-tests-card.ts` | 109 | `renderTestsCard` |
| `serve-sys-card.ts` | 161 | `sparklineSvg` + `renderSysCard` |
| `serve-mgr-card.ts` | 42 | `renderMgrCard` + 私有 `renderDriverStatusRow` |
| `serve-task-card.ts` | 80 | `renderTaskCard` |
| `serve-goal-card.ts` | 159 | `renderGoalCard` + `AC_ROLLUP_IN_DOMAIN_STATUSES` / `isAcRollupCounted` |
| `serve-fan-in-card.ts` | 119 | `renderFanInCard` + `renderFanInCardFromRecords` + `gitReadFailureSummary` |

- 父模块保留 `renderCardGrid` / `gridColumns` / `renderTopRow` / `renderWorkProgressRow` /
  `dashboardGridStyles` / `renderDashboardCardRefreshScript` / `renderDashboardPage` /
  `buildCardsPayload` / 快照与 handler，并把每个移动的导出名**原样再导出** ⇒ `serve-handlers.ts` 的
  `export *` barrel 与全部直接 importer 零改动。
- **方向是单向的**：父 → 子。用仓库 canonical `extractImports` 做**语句级（按位置）**判定：card 模块的
  import 语句中零个 specifier 指向 `serve-dashboard.ts`（注释里提到文件名不算 —— 硬规则 2）。

⛔ 与 finding 建议路径的偏差（诚实交代）：finding 写 `serve/view/cards/<domain>.ts`。该子目录会
**闭合一个 2 目录 SCC**：AC-916 的 directory-cycle 守卫是**目录图**，`serve-dashboard.ts` 在
`serve/view/` import 子目录 ⇒ `serve/view → serve/view/cards`；而每张 card 必须 import
`serve-render.ts` / `serve-i18n.ts` / `serve-live-cell.ts`（都在 `serve/view/`）⇒
`serve/view/cards → serve/view`。两者互为 SCC，任务要求的「must stay 13/13」会直接变红。仓库已有同款
先例：`serve/view/i18n/lang.ts` 的头注释就记录了「子目录不得 import 父目录」这一约束。因此采用
**sibling 模块 + 模块级单向依赖**：拆分目标达成，目录无环判据也实测保住（见 §3）。

### 3. 验证（实跑，非断言）

| 判据 | 命令 / 工具 | 结果 |
|---|---|---|
| 类型 | `npx tsc --noEmit -p packages/quay/tsconfig.json` | exit 0 |
| 目录环（任务指定） | `node --test packages/quay/test/directory-cycle.test.mjs` | **13/13 pass** |
| archguard 目录环（任务指定） | `archguard_detect_cycles`，本轮 worktree fresh 分析 scope `29eb29e2`，`outputScope=package` | `evaluated:true`、**`cycles:[]`**、`maxScc:1` |
| 依赖环 | `node --experimental-strip-types plugin/scripts/import-graph-check.ts . --json` | verdict ok；`valueSccs=[] typeSccs=[] reverseEdges=[]` |
| dashboard/serve 相关测试 | 276 用例（`gap-dashboard-*`、`serve-dashboard*`、`goal-policy`、`snapshot-store`、`lanes-cli`、`gap-ac179-*`、`gap-webui-goal-*`、`serve-live-format-*` 等） | **276/276 pass** |

口径说明：任务体记的 scope `26b300e9` 是立案时的分析键；archguard 的 scope 键随源内容生成，本轮改动后
重新 `archguard_analyze` 得到 `29eb29e2`，在其上跑 `outputScope=package` 的读数为 `cycles:[]`。

### 4. ADR-007 读数（本轮 worktree 实测，非引用）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=777 edges=2465 valueEdges=2244 typeEdges=221
- L_G archguard: directoryCycles=0 maxScc=1 evaluated=true

### 5. 复发预期

- 文件级 god-file 半边已修：`serve-dashboard.ts` 不再是 1438 行的单文件厨房水槽，每个 dashboard 域
  card 有独立模块，父模块只留 grid/refresh/page/handler。
- Effect Prediction 的可核面：同 routine + concept_key 的后续记录数应为 0。若例程改以包级
  fanIn/entity 计数复发，那是结构性恒等轴（前序任务已裁定，leaf 包被每个页面 handler import 属预期），
  由 routine 的 rate 闸兜底，不属于本任务未处置的同一缺陷。

### 6. 本轮 suite 红处置（worker 续做轮，2026-12-23）

上一轮 exited-not-landed 的 suite 红**不是环境抖动** —— `packages/quay/test/characterization-serve-routes.test.mjs`
在本 worktree 稳定复现，失败点固定在 `/dashboard` body 的 char 44926。

- **根因（按位置，不按关键词）**：`serve-dashboard.ts:145` 的说明性注释写在
  `renderDashboardCardRefreshScript` 的模板字符串里，随页面一起发送到浏览器；提取后注释里的文件名由
  `serve-dashboard.ts` 改成 `serve-sys-card.ts`，页面字节只在这一个字符串上变化。**渲染逻辑零改动。**
- **处置**：`UPDATE_SNAPSHOT=1` 重生成 checked-in 基线；`git diff --word-diff=porcelain` 实测整份基线
  **只有一处**变化（`-serve-dashboard.ts\n` / `+serve-sys-card.ts\n`），其余 30+ 条路由与 `/dashboard`
  其余字节全等 ⇒ 正是该测试自己写明的 `a genuine refactor that needs UPDATE_SNAPSHOT=1` 情形。
- **复跑（不带 UPDATE）**：`node --test packages/quay/test/characterization-serve-routes.test.mjs` → **3/3 pass**。
- **Touches 声明**：基线夹具 `packages/quay/test/fixtures/characterization/serve-routes.snapshot.json`
  已进 `## Touches`；`anti-drift-touches-check` 实测 `15 actual file(s), all within declared Touches`。
- **通道说明（诚实交代）**：本会话 `ToolSearch` 对 `mcp__plugin_quay_quay__task_write` / `task_get` /
  `task_check` 等名字**恒返回零结果**（schema 取不到 ⇒ 按硬规则 10 不盲调），故本轮任务体写入走**同一
  Provider 的 CLI 面**：`quay-native task edit <id> --body-file … --expect-status ready`（在 worktree 内写本分支的
  `tasks/<id>.md`，提交形态与 MCP `task_write` 相同）。

### 7. 本轮复测（merge develop 之后，全部实跑）

| 判据 | 结果 |
|---|---|
| `characterization-serve-routes.test.mjs` | **3/3 pass**（上一轮的 suite 红已消） |
| `directory-cycle.test.mjs` | **13/13 pass** |
| `import-graph-check.ts --json` | `verdict.ok=true`、`valueSccs=0 typeSccs=0 reverseEdges=0` |
| `tsc --noEmit -p packages/quay/tsconfig.json` | exit 0 |
| 六个 card 模块语句级 import 的 specifier 指向 `serve-dashboard.ts` | **0** |
| `serve-dashboard.ts` 行数 | **866**（原 1438） |
| scoped gate `scripts/test.sh --for-task <id> --allow-thin` | **exit 0**（152/152 pass + 静态检查全绿） |

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=785 edges=2503 valueEdges=2277 typeEdges=226
- L_G archguard: directoryCycles=0 maxScc=1 evaluated=true（§4 为前轮 archguard 读数；本轮 MCP 工具面不可用未能重跑，目录无环性质由仓库自有 `directory-cycle` 守卫 13/13 本轮复测覆盖）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-serve-view-dashboard-per-domain-cards-1438-lines`（routine `architecture-analysis`，runId `architecture-analysis-1798026681094`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/serve/view/serve-dashboard.ts`
- `packages/quay/src/serve/view/serve-tests-card.ts`
- `packages/quay/src/serve/view/serve-sys-card.ts`
- `packages/quay/src/serve/view/serve-mgr-card.ts`
- `packages/quay/src/serve/view/serve-task-card.ts`
- `packages/quay/src/serve/view/serve-goal-card.ts`
- `packages/quay/src/serve/view/serve-fan-in-card.ts`
- `packages/quay/test/gap-dashboard-cards-layout-and-livecard-swimlane.test.mjs`
- `packages/quay/test/gap-dashboard-driver-status-card.test.mjs`
- `packages/quay/test/gap-dashboard-fanin-panel-and-timeline-bars.test.mjs`
- `packages/quay/test/gap-dashboard-minilist-row-layout.test.mjs`
- `packages/quay/test/gap-dashboard-taskcard-multistatus-minitable.test.mjs`
- `packages/quay/test/gap-dashboard-visual-review-batch-fixes.test.mjs`
- `packages/quay/test/serve-live-format-hhmm-single-source.test.mjs`
- `packages/quay/test/fixtures/characterization/serve-routes.snapshot.json`
- `tasks/gap-routine-architecture-analysis-god-package-serve-view-dashboard-per-domain-card.md`

## Blocker

**2026-12-23T14:03:46.529Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: route snapshot: 1 route(s) changed vs the baseline — a rendering change, or a genuine refactor that needs UPDATE_SNAPSHOT=1: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/characterization-serve-routes.test.mjs,packages/quay/test/characterization-serve-routes.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：1fb8d250-1f01-4799-9249-5c50d3fdbb96
