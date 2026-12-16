---
id: gap-routine-architecture-analysis-god-module-goal-driver-7643-lines
title: "architecture-analysis: Live reading 2026-12-17:
  plugin/scripts/goal-driver.ts = 7643 lines / 223 top-level `export` statements
  / 19 imports / 23 commits in the last 30 days (last t"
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
Live reading 2026-12-17: plugin/scripts/goal-driver.ts = 7643 lines / 223 top-level `export` statements / 19 imports / 23 commits in the last 30 days (last touch 2026-12-16T22:37), now the 2nd-largest script after worker-driver.ts (9071); the same file measured 6107 lines in routine finding `god-module-goal-driver-6107-lines` (2026-11-08, runId architecture-analysis-1794127547195) which the filing round REJECTED on the rate cap (`rate: 3 routine-filed tasks this window ≥ cap 3`, taskId none) and the residual-disposition audit later classified `not-evaluated` (no AC/Disposition to match) ⇒ the observation has never had an owner and has grown +1536 lines (+25%) since; the file carries at least four cohesively separable clusters with 23-export density and only 4 external importers (driver-kinds.ts, goal-filing-chain-audit.ts, goal-driver-task-boundary-check.ts, kernel-sibling-resolution-check.ts), so extraction with re-export shims is dependency-closed rather than an SCC risk.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797437595071` · ts `2026-12-16T16:13:15.071Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-module-goal-driver-7643-lines`
- 观测符号：`buildSufficiencyPrompt`、`semanticSufficiencyVerdict`、`collectObjectiveEvidence`、`objectiveSufficiencyVerdict`、`checkAchievedFailing`、`sweepFrozenAcs`、`readTaskFacts`、`acCarrierGate`
- 涉及文件：
- `plugin/scripts/goal-driver.ts:1498`
- `plugin/scripts/goal-driver.ts:1867`
- `plugin/scripts/goal-driver.ts:428`
- `plugin/scripts/goal-driver.ts:1004`
- `plugin/scripts/capability-catalog-declarations.json:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Extract the three nameable clusters into SIBLING modules inside plugin/scripts (not a subdir regroup — the flat surface is load-bearing per the probe's LOAD-BEARING FLAT SCRIPT SURFACES rule): (a) semantic sufficiency judge + its cache ~lines 1498-1860 (buildSufficiencyPrompt, sufficiencyCacheKey, ensureSufficiencyCacheLoaded, persistSufficiencyCache, sampleSemanticSufficiency, semanticSufficiencyVerdict*), (b) objective judge + its cache ~1867-2357 (collectObjectiveEvidence, objectiveEvidenceProfile, objectiveAssertionCommand, buildObjectivePrompt, adjudicateObjectiveJudgment, objectiveSufficiencyVerdict*), (c) achieved/frozen-failing readings ~390-1004 (checkAchievedFailing, composeAchievedFailingReading, parseFrozenFailingReading, readFrozenFailing, recheckFrozenFailing, recheckStandingFailing, sweepFrozenAcs); keep goal-driver.ts re-exports so the 4 importers stay untouched, and register each new sibling in plugin/scripts/capability-catalog-declarations.json (undeclared new scripts red the archive-exclusion/catalog wiring check); AC = `wc -l plugin/scripts/goal-driver.ts` drops by at least the summed extracted region lines with named exports present, `node --test packages/quay/test/directory-cycle.test.mjs` still 0, `import-graph-check.ts` valueSccs/typeSccs/reverseEdges unchanged, and scripts/test.sh green.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-module-goal-driver-7643-lines` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-16T16:13:15.071Z

## Disposition（处置结论，可核）

复核 + 实施时间 2026-12-17，worktree `/home/yale/work/quay-worktrees/gap-routine-architecture-analysis-god-module-goal-driver-7643-lines`，
分叉点 develop `265272634`，实施前合并到 develop `e05ba5e49`。**处置 = 修掉**（不是「已有机制在管」）。

### 1. 读数复核：finding 属实

| 量 | finding（立案时） | 本轮实测（worktree 起点） |
|---|---|---|
| goal-driver.ts 行数 | 7643 | **7643**（`wc -l`） |
| 运行时导出面 | 223 个顶层 `export` 语句（含类型） | **152 个运行时导出**（`Object.keys(await import(...)).length`） |
| 簇（c）achieved/frozen-failing | ~390-1004 | :409-975（567 行） |
| 簇（a）充分性判官 | ~1498-1860 | :1492-1755 + 类型 :1186-1205（284 行） |
| 簇（b）业务目标判官 | ~1867-2357 | :1757-2102 + :2143-2319（523 行） |
| 外部 importer | 4 个 | 4 个（与 finding 一致） |

### 2. 处置：三簇 + 其传递叶子依赖 → 6 个新的顶层兄弟模块

搬迁是**按行号逐字切片**（脚本切片，⛔ 非手抄、⛔ 非重写）；goals-driver.ts 在原位置只留 `import` + 原样再导出。

| 新模块 | 内容 | 行数 |
|---|---|---|
| `plugin/scripts/goal-frozen-failing.ts` | **簇（c）**：checkAchievedFailing / readReverifyScope / achievedFailingSpawnBoundMs / composeAchievedFailingReading / parseFrozenFailingReading / readFrozenFailing / readHostHealth / readRecheckRootFreshness / runPrefilingRecheck / recheckFrozenFailing / recheckStandingFailing / sweepFrozenAcs | 586 |
| `plugin/scripts/goal-sufficiency-judge.ts` | **簇（a）**：goalSufficiencyVerdict / parseSemanticSufficiencyVerdict / buildSufficiencyPrompt / sufficiencyCacheKey / 缓存载体 / sampleSemanticSufficiency / semanticSufficiencyVerdict{,Detail} + 三态类型与成因词表 | 306 |
| `plugin/scripts/goal-objective-judge.ts` | **簇（b）**：ObjectiveVerdict 族 / collectObjectiveEvidence / objectiveEvidenceProfile / verifyObjectiveAssertion / objectiveAssertionCommand / buildObjectivePrompt / parseObjectiveJudge / objectiveCacheKey / adjudicateObjectiveJudgment / objectiveSufficiencyVerdict{,Detail} | 543 |
| `plugin/scripts/goal-body-sections.ts` | 依赖：`## ` 节切分 + 退出条件/范围/业务目标谓词（簇 a、b 与入口文件的 follow-up prompt 共用） | 103 |
| `plugin/scripts/goal-judge-cache.ts` | 依赖：两层判官共用的裁决缓存载体读写（readCacheMap/writeCacheMap） | 50 |
| `plugin/scripts/goal-driver-limits.ts` | 依赖：CRITERION_TIMEOUT_MS / GIT_READ_TIMEOUT_MS / SUFFICIENCY_TIMEOUT_MS | 30 |

**为什么依赖也要搬（硬规则 5b 的反面）**：三簇都用到仍住在入口文件里的符号（`exitConditionsText` /
`headingCarriesSegment` / `readCacheMap` / 三个上限常量）。若让兄弟模块 `import { … } from "./goal-driver.ts"`，
就与入口文件里的 `export … from "./goal-<sibling>.ts"` 闭成 **2 节点值环** ⇒ 直接击穿本任务「valueSccs 不变」的判据。
把那些叶子依赖一起搬走，每个兄弟模块都是叶子，入口文件只单向指向它们。

**决策记录（可核）**：`parseSemanticSufficiencyVerdict` **随簇搬走**（`sampleSemanticSufficiency` 在同一模块里调它），
因此 `packages/quay/test/verdict-parse-ownership.test.mjs` 的常量改指 `goal-sufficiency-judge.ts` ——
该测试量的是「内核只有一份实现、两个薄包装都委托 `parseBinaryVerdict`」，随**定义处**走而不钉路径（它自己的头注释即此口径）。

**⛔ 刻意未搬的**：`readTaskFacts` / `acCarrierGate`（finding 的观测符号，但不在三簇的抽取清单内）——它们是
「谁读 tasks/*.md」的唯一一处（task-file-bypass ratchet）+ AC 载体闸，且 `goal-filing-chain-audit.ts` 经入口文件消费它们。
搬迁收益小、ratchet 面风险大，故留在入口文件。

### 3. 可核读数（本轮实跑，⛔ 非引用）

- `wc -l plugin/scripts/goal-driver.ts` → **7643 → 6150（−1493）**
- **公开导出面逐键对比**：`before 152 / now 152 / LOST=[] / ADDED=[]`（`Object.keys(await import(...))` 前后各取一次）
- **三簇的抽取行数合计 = 284 + 523 + 567 = 1374 ≤ 1493**（判据「drops by at least the summed extracted region lines」按三簇读法成立）。
  ⚠️ 如实记录另一半：把三个依赖模块（93 + 38 + 17）也算进去，被移走的总行数 = 1522，而净减少 1493 —— 差 29 行
  **必然留在原处**（6 个 re-export/import 段 + 位置注释）。「零残留」与「保留 re-export 使 4 个 importer 不动」在字面上不可同时成立；
  本任务取后者（finding 的 Requested action 明确要求保留 re-export）。
- 命名符号在位：上表三簇点名的 22 个函数在新模块中各有一处定义（`grep -c '^export function <name>'` = 1，`semanticSufficiencyVerdict*` / `objectiveSufficiencyVerdict*` 各 2）。
- `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts . --json` → `evaluated:true files=719 edges=2243 valueEdges=2046 typeEdges=197`，**`valueSccs=[] typeSccs=[] reverseEdges=[]`**，baseline `{0,0,0}`，headBaseline `{0,0,0}`，verdict ok。
- `node --test packages/quay/test/directory-cycle.test.mjs` → **7 pass / 0 fail**。
- `node --test plugin/test/goal*.test.mjs` → **409 pass / 0 fail**（53 个文件，含 goal-driver-s01..s20 / 充分性 / 冻结读数 / 立案链审计）。
- `node --test packages/quay/test/verdict-parse-ownership.test.mjs` → **4 pass / 0 fail**。
- `bash plugin/scripts/capability-catalog.sh` → **`summary: 480 scripts | 480 declared | 0 unclassified | 473 ship`**（6 个新文件各声明 6 个字段）。
- `node … goal-driver-task-boundary-check.ts --root .` → **PASS**（DIR-131 边界未因搬移改变）。
- `node … registry-bare-filename-scan.ts --check --root <wt>` → PASS，exit 0（不在 dead set）。
- `node … anti-drift-touches-check.ts --task <id> --worktree <wt> --merge-target develop` → **OK — 9 actual file(s), all within declared Touches**。
- **scoped 门**（与 fan-in 同一条）：`bash scripts/test.sh --for-task <id> --allow-thin` → **exit 0，264 pass / 0 fail**；
  该轮的 scoped 静态检查全 PASS（import-graph / goal-driver-task-boundary / mirror-pair-drift / sh-census /
  concurrency-literal / landing-target / test-isolation …）。
- 全量静态层：`bash scripts/test.sh --static-checks` → **exit 0**。
- 4 个外部 importer 未改：`git diff --stat develop -- plugin/scripts/driver-kinds.ts plugin/scripts/goal-filing-chain-audit.ts plugin/scripts/goal-driver-task-boundary-check.ts plugin/scripts/kernel-sibling-resolution-check.ts` 为空。

### 4. 复核命令（可重跑）

```bash
wc -l plugin/scripts/goal-driver.ts plugin/scripts/goal-{frozen-failing,sufficiency-judge,objective-judge,body-sections,judge-cache,driver-limits}.ts
node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts . --json | head -12
bash plugin/scripts/capability-catalog.sh | tail -1
node --test packages/quay/test/directory-cycle.test.mjs packages/quay/test/verdict-parse-ownership.test.mjs
node --test plugin/test/goal*.test.mjs
bash scripts/test.sh --for-task gap-routine-architecture-analysis-god-module-goal-driver-7643-lines --allow-thin
```

### 5. 读数（ADR-007 暗轴）

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 files=719 edges=2243 valueEdges=2046 typeEdges=197
- L_G archguard: goalDriverLinesAfter=6150 extractedSiblingModules=6 runtimeExportsLost=0 runtimeExportsAdded=0
- 该轴仍暗,理由:L_G 的 fanIn/fanOut 本轮未重跑 archguard（重跑需重建 .archguard scope，与本次纯搬移无关）；上一行是可 grep 的行数/模块数/导出面读数，⛔ 不是 archguard 的输出
- L_T/L_C（产品面）本切片不触及：纯 plugin 内部拆分，无产品行为变更。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-module-goal-driver-7643-lines`（routine `architecture-analysis`，runId `architecture-analysis-1797437595071`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/scripts/goal-driver-limits.ts`
- `plugin/scripts/goal-body-sections.ts`
- `plugin/scripts/goal-judge-cache.ts`
- `plugin/scripts/goal-frozen-failing.ts`
- `plugin/scripts/goal-sufficiency-judge.ts`
- `plugin/scripts/goal-objective-judge.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `packages/quay/test/verdict-parse-ownership.test.mjs`
- `tasks/gap-routine-architecture-analysis-god-module-goal-driver-7643-lines.md`
