---
id: gap-routine-architecture-analysis-god-package-flags-two-entity-cycle-break-leaves
title: "architecture-analysis: archguard_detect_god_packages (scope 26b300e9,
  generatedAt 2026-12-25T11:54:27Z, staleScope=false) flags 23 of 51 packages
  (45%), including gate/shared (2 fi"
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
archguard_detect_god_packages (scope 26b300e9, generatedAt 2026-12-25T11:54:27Z, staleScope=false) flags 23 of 51 packages (45%), including gate/shared (2 files / 64 lines / 2 entities, reasons=[highFanIn] fanIn=13) whose acceptance-runner.ts is a 10-line forwarding re-export created by gap-src-root-gate-cycle-break, and serve/store (1 file / 5 entities, fanIn=45) — a coupling-only criterion with no size floor, so cycle-breaking shared leaves and single-module stores are indistinguishable from core (319 entities) and the signal cannot discriminate.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798199650135` · ts `2026-12-25T11:54:10.135Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-flags-two-entity-cycle-break-leaves`
- 观测符号：`acceptance-runner`、`types`、`snapshot-store`
- 涉及文件：
- `packages/quay/src/gate/shared/acceptance-runner.ts:1`
- `packages/quay/src/gate/shared/types.ts:1`
- `packages/quay/src/serve/store/snapshot-store.ts:1`
- kind：`god-package`
- verdict：`false-positive`

## Requested action
Gate the god-package judgement on size, not coupling alone: require entityCount/fileCount to cross a floor alongside highFanIn, then verify (a) `node -e` over the tool output shows gate/shared and serve/store no longer reported, (b) core (445/245, 319 entities) and plugin/scripts (6269 entities) still are, (c) the count drops from 23/51 with the remaining set unchanged; leave core/ and plugin/scripts/ as structural hubs per the standing rules.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-flags-two-entity-cycle-break-leaves` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:54:10.135Z

## Disposition

复核时间 2026-12-25；仪器 archguard **0.1.46**（`~/.claude/plugins/npm-cache/node_modules/@yalehwang/archguard`）。

### 0. 分母口径更正：真实分母是 **24**，不是 51

finding 里的「23 of 51」把两个「包宇宙」混在一起（与 `(root)` 那条 finding 同源，见 `architecture-analysis.md` 的 `(root)` 段）：
- **51** = `archguard_get_package_metrics` 的逐文件伪包（`extractPackageName`，含 28 个 `*.ts` 伪包）；
- **24** = `detect_god_packages` 的 TypeScript 路径实际用的桶（`buildTypeScriptGodPackageMetrics` → `engine.getPackageStats()` + `extractDirectoryPackageName`）。

⇒ 真实的读数形状是 **23 of 24 命中（96%）**——这本身就是「判据不具区分力」的最强证据（一个把 96% 成员都点名的判据，识别不了任何东西）。

### 1. 复核：三个独立读数，结论一致（不是陈旧快照）

| # | 读数 | 结果 | 来源 |
|---|---|---|---|
| 1 | 陈旧 scope（finding 自己那个） | packages=24，default 命中 **23** | `.archguard/query/26b300e9/arch.json`，`scopeInfo.staleness.status=`**`stale`** |
| 2 | **重新 analyze** 出的 fresh scope | packages=24，default 命中 **23**，**包集合逐字相同** | 本任务 worktree 内 `archguard analyze --lang typescript -s packages/quay/src` → scope **`072acae4`**，`generatedAt=2026-12-25T12:58:02Z`，`staleness.status=`**`fresh`**（HEAD `c5af0f70`） |
| 3 | 平铺 scope（对照，尺寸维度仍成立） | packages=1，default 命中 1，size-only 亦命中 1 | scope **`4747cc54`**（`plugin/scripts`）= `(root)` **396 files / 6269 entities** |

⇒ finding 的核心断言**成立**：判据是「耦合**或**尺寸」，任一即入选，而默认 `minFanIn=5` 让一个 2 文件 / 2 实体 / fanIn=13 的转发再导出与 319 实体的 `core` 同列。

### 2. 根因（机制，不是措辞）

`archguard dist/analysis/atlas-metrics-analysis.js` `evaluateGodPackages(packages, thresholds)`：对每个包**独立**判断四个 reason —— `highFanIn`（`minFanIn`，默认 **5**）、`highFanOut`（默认 20）、`tooManyFiles`（默认 **20**）、`tooManyEntities`（默认 **50**）—— 然后 `.filter(pkg => pkg.reasons.length > 0)`。**四者是析取**：尺寸维度根本没被要求，耦合单独就能入选。

### 3. 处置：本仓修掉（唯一有判据的落点）

god-package 判断在本仓**只发生在探针提示词里**（无任何脚本调用 `detect_god_packages`，grep 按位置判定：`plugin/scripts/` 内零调用点）⇒ 修复点 = `plugin/probes/architecture-analysis.md`，本任务新增一段 **「MEMBERSHIP IS A SIZE TEST; COUPLING IS ONLY AN ANNOTATION」**：

- **成员判定调用 = 尺寸调用**：`archguard_detect_god_packages({ scope, minFanIn: 0, minFanOut: 0 })` —— 阈值 ≤0 直接在仪器内部关掉该 reason（不是外部过滤），`minFiles=20` / `minEntities=50` 是**仪器自己的默认值**，⛔ 不得按轮次上调（硬规则 4 推论一：不新设数值阈值——这里一个数也没新设，只是把仪器**已有的**尺寸维度从「可选」改为「必需」）。
- **默认调用降级为注记**：只用来标出「哪一维 fan 高」，⛔ 不再是成员来源。
- 只在默认调用里出现、不在尺寸调用里的包 ⇒ HUB / 周期破除叶 / 命名空间目录，`suggestedAction: leave`，⛔ 不立案。
- 尺寸是**必要**条件、耦合**不被要求**：一个 40 文件 / fanIn=1 的大模块仍是 god-package（若改成「耦合 AND 尺寸」会把这一面整个弄瞎）；平铺单桶 scope 不受影响（`plugin/scripts` 以 396/6269 通过尺寸）。

### 4. Requested action 的三项验证（逐条实跑）

| 项 | 要求 | 实测（scope `072acae4` fresh ／ `26b300e9` stale，两者逐字相同） |
|---|---|---|
| (a) | `gate/shared`、`serve/store` 不再被报 | ✅ 两者都落在 **DROP**：`gate/shared` 2 files / 2 entities（fanIn 13）、`serve/store` 1 file / 5 entities（fanIn 45）—— 尺寸维度两者都过不了 20/50 |
| (b) | `core`（445/245, 319 entities）与 `plugin/scripts`（6269 entities）仍被报 | ✅ `core` fanIn=445 fanOut=245 / 37 files / **319 entities** 在 KEEP；`plugin/scripts` `(root)` **396 files / 6269 entities** 在 KEEP（scope `4747cc54`） |
| (c) | 计数下降且剩余集合不变 | ✅ **23 → 13**（分母 24），剩余 13 = 原 23 中「尺寸合格」的**真子集**、⛔ 无新增：`(root) cli core domain gate kernel observation report report/run-store semantic serve serve/io serve/view` |

被移出的 10 个（包名 · files/entities · fanIn/fanOut）：
`serve/feat` 3/32 12/296 · `serve/pages` 4/25 13/229 · `serve/docs` 3/6 10/96 · `gate/factories` 10/9 5/44 · `init` 5/44 32/42 · `serve/view/i18n` 17/22 65/36 · `serve/store` 1/5 45/26 · `fan-in` 2/26 4/48 · `gate/config` 3/16 25/18 · `gate/shared` 2/2 13/1。

`core/` 与 `plugin/scripts/` 按既有 standing rules（周期约束 hub / load-bearing 平铺面）继续记 `leave`，**不是**本任务改的判据——本任务只把它们从「靠一条 prose 记得住」变成「尺寸判据机械保留」。

### 5. 负控制（若规则写反了，读数会不同）

对 `evaluateGodPackages` 直接喂三个构造样本（同一代码路径，不经 MCP 封装）：

```
default  : ["both","huge-module","tiny-reexport"]
sizeOnly : ["both","huge-module"]
```

- `tiny-reexport`（1 file / 2 entities，fanIn=500）——默认**报**，size-only **不报**（正是 `gate/shared`/`serve/store` 那一类）；
- `huge-module`（40 files / 500 entities，fanIn=1）——默认报，size-only **也报** ⇒ 规则**没有**塌成「必须耦合」，尺寸面没被弄瞎；
- 两个方向都可取假 ⇒ 这不是恒真判据。

### 6. 「已有机制在管、失败在哪一步」＋上游

- **本仓已修掉**：`plugin/probes/architecture-analysis.md` 的新段（§3），下一次例程读到 `highFanIn` 单因子的 2 实体包时按尺寸调用判 `leave`，不再立案。
- **上游失败点（archguard 仓，⛔ 本任务不改，先例 `gap-ownership-active-repair-legal-dirs-lost-on-archguard-refusal`：不修 ArchGuard 仓库）**：`dist/analysis/atlas-metrics-analysis.js` `evaluateGodPackages` 的四个 reason 是析取、`minFanIn` 默认 5 对「高 fan-in 的转发叶子」恒真。**补丁规格**：把成员资格改为「至少一个尺寸 reason **必需**，耦合 reason 仅作注记」（或给 MCP 工具加 `requireSize: true`），fixture = 一个 2 实体 fanIn=13 的包必须不被报、一个 40 文件 fanIn=1 的包必须被报 —— 本任务 §5 的两条样本可直接当该 fixture 的期望值。
- 同族同源、本次**不**重复立案：`(root)` 的 fan 读数不可当耦合（已在同一探针的 `(root)` 段记 not-evaluated）。

### 7. ADR-007 读数（L_G 面）

- L_G archguard: packages=24 defaultFlagged=23 sizeOnlyFlagged=13 dropped=10 keptSubsetOfDefault=true coreEntities=319 coreFanIn=445 coreFanOut=245 pluginScriptsEntities=6269 pluginScriptsFlaggedBySize=1 freshScope=072acae4 staleScope=26b300e9 staleScopeSetIdentical=true negativeControlTwoSided=true

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-flags-two-entity-cycle-break-leaves`（routine `architecture-analysis`，runId `architecture-analysis-1798199650135`）所描述的问题被复核并处置 → 复核见 §0（分母 24 不是 51）＋ §1（陈旧 scope 与**新分析** fresh scope `072acae4` 包集合逐字相同 23/24：不是快照伪影）＋ §2（`evaluateGodPackages` 四个 reason 析取、`minFanIn` 默认 5）；处置见 §3（探针规格把成员判定改为尺寸调用 `minFanIn:0,minFanOut:0`，耦合降级为注记）＋ §7（L_G 读数）
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 → **本仓修掉**：`plugin/probes/architecture-analysis.md` 新增段给出可逐字重跑的一对调用、23→13 的实测集合与 10 个被移出成员的名字/尺寸，并以 §5 的双向负控制证明规则可被取假；**上游写明失败在哪一步**：`evaluateGodPackages` 的析取 + `minFanIn=5` 默认，附可直接当 fixture 的期望值（⛔ 不改 archguard 仓）

## DoD
- [x] 上面的判据实跑通过 → §1/§4 的每个数字都来自本轮真实调用：`archguard analyze`（worktree 内，产出 scope `072acae4`）+ `loadEngine`/`buildTypeScriptGodPackageMetrics`/`evaluateGodPackages`（仪器 0.1.46 自身代码路径），以及 `.archguard/query/{26b300e9,072acae4,4747cc54}/arch.json`；三 scope 交叉印证，§5 负控制同代码路径；探针规格改动随本任务分支提交（scoped gate 见 fan-in）
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 → 本任务由派发链的 worker 执行（例程只产出 finding，未跑修复、未改探针规格）；上游 archguard 修复本任务不执行，只给规格

## Touches
- `packages/quay/src/gate/shared/acceptance-runner.ts`
- `packages/quay/src/gate/shared/types.ts`
- `packages/quay/src/serve/store/snapshot-store.ts`
- `plugin/probes/architecture-analysis.md`
- `tasks/gap-routine-architecture-analysis-god-package-flags-two-entity-cycle-break-leaves.md`