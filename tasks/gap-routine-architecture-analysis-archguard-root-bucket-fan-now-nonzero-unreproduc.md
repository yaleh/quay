---
id: gap-routine-architecture-analysis-archguard-root-bucket-fan-now-nonzero-unreproduc
title: "architecture-analysis: The documented shape of the root-bucket defect
  (fanIn/fanOut structurally 0/0) has changed: on scope 26b300e9
  @2026-12-25T11:54:27Z detect_god_packages now e"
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
The documented shape of the root-bucket defect (fanIn/fanOut structurally 0/0) has changed: on scope 26b300e9 @2026-12-25T11:54:27Z detect_god_packages now emits (root) fanIn=1555 fanOut=278 over 33 files/322 entities, yet archguard_get_package_metrics on the same scope lists 51 packages with no root aggregate and a maximum fanIn of 573 (serve/view), and the 28 root-file pseudo-packages it does expose sum to fanIn≈433 (fanOut≈705) — so 1555/278 reproduces under neither documented counting rule and reads as a legitimate god-package signal while remaining underivable.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798199650135` · ts `2026-12-25T11:54:10.135Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|archguard-root-bucket-fan-now-nonzero-unreproducible`
- 观测符号：`detect_god_packages`、`get_package_metrics`、`(root)`
- 涉及文件：
- `.archguard/query/manifest.json:1`
- `packages/quay/src/observation.ts:1`
- kind：`instrument`
- verdict：`not-evaluated`

## Requested action
Do not treat (root) 1555/278 as a reading: either re-derive it with the documented mapping (root source files → (root) bucket, intra-bucket edges dropped) and show the reproduced number, or record (root) as not-evaluated with this reason; separately refresh the probe spec's KNOWN DEFECT clause, which still asserts 0/0, and verify the clause's claim against a live call before committing.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|archguard-root-bucket-fan-now-nonzero-unreproducible` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:54:10.135Z

## Disposition

复核时间 2026-12-25；仪器 archguard **0.1.46**（`~/.claude/plugins/npm-cache/node_modules/@yalehwang/archguard`，插件 0.1.46 → runtime 0.1.46）；主 scope `26b300e9`（`packages/quay/src`）。

### 1. 复核：finding 的核心前提被**证伪**——1555/278 可复现（三个独立读数）

| # | 读数 | 值 | 来源 |
|---|---|---|---|
| 1 | 探针快照上的 `(root)` | fanIn=**1555** fanOut=**278** fileCount=33 entityCount=322，reasons 含 `highFanIn`+`highFanOut` | MCP `archguard_detect_god_packages(scope=26b300e9)`；`scopeInfo.staleness.status=`**`stale`**（快照 11:54:27Z 早于 HEAD `cc9c52ee` 12:03:09Z） |
| 2 | **重新分析**（非 stale）后同一读数 | `(root)` fanIn=**1555** fanOut=**278** 33 files/322 entities，逐字相同 | 任务 worktree 内 `archguard_analyze(sources=["packages/quay/src"])` → 新 scope `c7ab36c4`，`scopeInfo.staleness.status=`**`fresh`**（generatedAt 2026-12-25T12:04:19Z）；同 scope `archguard_get_package_stats` 亦报 `(root)` 33 files/322 entities |
| 3 | 不经 MCP 的独立复算 | `(root)` **1555/278** —— 与工具逐字相同 | `.archguard/query/c7ab36c4/arch.json`（1749 entities / 5628 relations），按 §2 的规则 |

⇒ finding 的断言「**reproduces under neither documented counting rule**」**不成立**：它恰好在 `detect_god_packages` **自己那条规则**下逐字复现，且在快照 scope 与全新 scope 上一致（排除陈旧快照）。「看起来不可导出」的真正原因是 `get_package_metrics` 用的是**另一套分桶**（§3）。

复算脚本（可逐字重跑；`<scope>` = `c7ab36c4` 或 `26b300e9`）：

```
python3 -I - <<'PY'
import json, collections
a=json.load(open('.archguard/query/<scope>/arch.json'))
E,R=a['entities'],a['relations']
def pkg(i):                      # = archguard 0.1.46 extractDirectoryPackageName
    s=i.rfind('/'); return i[:s] if s>0 else '(root)'
names={pkg(e['id']) for e in E}
fi=collections.Counter(); fo=collections.Counter()
for r in R:                      # 每一端点都归桶（不只是 entities 里列出的 id）
    sp,tp=pkg(r['source']),pkg(r['target'])
    if sp==tp: continue          # 同桶边丢弃（仪器自己的规则）
    if sp in names: fo[sp]+=1
    if tp in names: fi[tp]+=1
print(len(names),'packages  (root) fanIn=%d fanOut=%d'%(fi['(root)'],fo['(root)']))
PY
```

同一脚本在平铺 scope `4747cc54`（`plugin/scripts`）上给出 **0/377**，与工具逐字相同（见 §4a）⇒ 复算模型与仪器等价，两个 scope 互相印证。

### 2. 但 1555/278 **不能**当耦合读数（finding 的实质担忧成立）

| 量 | 值 |
|---|---|
| relation 端点（distinct / 出现次数） | 2842 / 11256 |
| **不在 `entities` 里的端点** | **1362 distinct（3016 次）** —— 裸类型名 `AcceptanceResult`、字符串字面量 `"GO"`、相对模块说明符 `../../packages/quay/src/core` |
| 其中无 `/` 因而被归进 `(root)` 的 | **911** |
| `(root)` fanIn=1555 的分解 | **254** entity→entity ＋ **1093** entity→非entity ＋ **208** 非entity→entity |
| `(root)` fanOut=278 的分解 | **185** entity→entity ＋ **30** entity→非entity ＋ **63** 非entity→entity |

机制（archguard `dist/analysis/package-metrics-analysis.js`）：`computePackageFanMetricsFromRelations` 只在 `packageNames.has(srcPkg)` 时给 fanOut 加一、在 `packageNames.has(tgtPkg)` 时给 fanIn 加一 —— **另一端是不是实体完全不管**；而 `extractDirectoryPackageName` 把任何不含 `/` 的 id（含字面量）都归到 `(root)`。两者叠加 ⇒ 非实体端点被当成「包」计入根桶。1555 里只有 **254（16%）**是实体↔实体耦合。

⇒ 处置：`(root)` 的 fan 维记 **not-evaluated**；需要结构性数字时引用**实体↔实体**口径 **254 / 185**（同一规则、两端都是 entity id），⛔ 不引用 1555/278，⛔ 不引用 0，⛔ 不把 `highFanIn`/`highFanOut` 当 god-package 理由。

### 3. 第二处、独立的分歧：两个工具不再共享同一个「包宇宙」

同一 scope（`c7ab36c4`，live 调用）：
- `archguard_get_package_metrics` → **51** 个包，含 28 个根级 `*.ts` 伪包（`observation.ts` 216/190、`provider-client.ts` 60/10…），**没有 `(root)` 行**，最大 fanIn=573（`serve/view`）——即 `extractPackageName` 的逐文件分桶；
- `archguard_detect_god_packages` / `archguard_get_package_stats` → **24** 个目录桶，含 `(root)`（33 files/322 entities）——即 `extractDirectoryPackageName`。

⇒ `(root)` 的数**永远无法**与 `get_package_metrics` 的清单对上；⛔ 把它的伪包求和当替代（把根级文件之间的边当跨包，重复计数）。这一条正是 finding 里「28 个伪包求和 ≈433/705 对不上」的来源，但它是**两套分桶**，不是「不可导出」。

### 4. 「已有机制在管、失败在哪一步」

- **本仓已做、本次刷新（本任务唯一可执行的修复点）**：`plugin/probes/architecture-analysis.md` 的 `(root)` KNOWN DEFECT 段。旧文断言「structurally 0/0、按构造不可能非零」**已过期**；现改为「≥0.1.46 起非零、可精确复现、但仍不是耦合读数」+ §1 的导出配方（含「对每一端点归桶」而非只对 `entities`）+ 实体↔实体口径 254/185 + §3 的两套宇宙 + 两条子情形（平铺 scope 用尺寸判、含子目录 scope 用配方）+ ⛔ 不得当 god-package 立案 / ⛔ 不得重复立案（形状再变才立）。
  - 子情形 (a) 平铺 scope 也已被实测更新：`4747cc54` 在 0.1.46 下报 `fanIn=0 / fanOut=377`（377 全部来自非实体的相对说明符，不是耦合），旧文写的「0/0」同样过期。
- **上游失败点（archguard 仓，⛔ 本任务不修，交联络会话）**：
  1. `dist/analysis/package-metrics-analysis.js` `computePackageFanMetricsFromRelations` 的 `packageNames.has(...)` 两个门只看一端 ⇒ 非实体端点被计入 fan；且 `extractDirectoryPackageName` 把任何无 `/` 的 id（含字面量）归 `(root)`。**补丁规格**：只对「两端都在 `getEntityIds()` 里」的 relation 计数（或将 relation 端点与实体集合求交）；新增 fixture：根目录 `a.ts`/`b.ts` + 子目录 `c/d.ts` + 一个目标为字面量 `"GO"` 的关系，断言该关系不给任何桶加分、且根↔子边仍计入 `(root)`。
  2. `dist/cli/mcp/tools/atlas-analytics-tools.js:buildTypeScriptGodPackageMetrics`（`extractDirectoryPackageName`，24 桶）与 `package-metrics-tools.js`（`extractPackageName`，51 桶）**同 scope 两套宇宙**。**补丁规格**：两处统一到同一映射（目录桶），并有 fixture 断言两工具在同 scope 上报同一个包数。
  3. 同一根因的另一面：本 scope 有 1362 个 relation 端点根本不在 `entities` 里（3016 次）——实体持久化与关系端点集合不闭合，值得在 archguard 侧单独立案（本任务只记录，不推定其成因）。
- ⛔ 不在本仓修 archguard（先例 `gap-ownership-active-repair-legal-dirs-lost-on-archguard-refusal` 的 DoD 明文「⛔ 不改 ArchGuard/archguard 仓库」）；quay 无 archguard 源码（插件按版本安装）。

### 5. ADR-007 读数（L_G 面）

- L_G archguard: scopes=2 rootFanInReported=1555 rootFanInEntityOnly=254 rootFanOutReported=278 rootFanOutEntityOnly=185 nonEntityEndpoints=1362 nonEntityEndpointsMappedToRoot=911 packagesDetect=24 packagesMetrics=51 directoryCycleCount=0

（第二个 scope `4747cc54`：`(root)` 0/377，单桶 ⇒ 空转而非耦合。）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `archguard-root-bucket-fan-now-nonzero-unreproducible`（routine `architecture-analysis`，runId `architecture-analysis-1798199650135`）所描述的问题被复核并处置 → 复核见 §1（三个独立读数：快照 scope `26b300e9` 1555/278 但 `stale`；重新分析的非 stale scope `c7ab36c4` 1555/278 逐字相同；不经 MCP 的 arch.json 复算 1555/278 逐字相同，并在 `4747cc54` 上复现工具的 0/377 作为交叉印证）＋ §2（同一组数按端点类别分解：fanIn 1555 = 254+1093+208、fanOut 278 = 185+30+63）；处置见 §4（本仓 recurrence 闸已按新形状重写 + 上游补丁规格）
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 → 两条都给了：**本仓修掉**（`plugin/probes/architecture-analysis.md` 的 `(root)` 段从「0/0 by construction」改为「非零、可复现、但非耦合读数」，并给出可逐字重跑的导出配方与 254/185 口径，使下一次例程读到 1555/278 时按配方导出而非立案）；**上游写明失败点**（`computePackageFanMetricsFromRelations` 的 `packageNames.has(...)` 单端门 + `extractDirectoryPackageName` 把无 `/` 的字面量归 `(root)` + 两个工具的分桶不一致，见 §4 第 2 条）

## DoD
- [x] 上面的判据实跑通过 → §1/§2/§3 的每个数字都来自本轮真实调用与真实载体（MCP `archguard_analyze` / `_detect_god_packages` / `_get_package_metrics` / `_get_package_stats`，`.archguard/query/{26b300e9,c7ab36c4}/arch.json`），复算脚本已逐字附在 §1 可重跑；`plugin/probes/architecture-analysis.md` 的改动随本任务分支提交（scoped gate 见 fan-in）
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 → 本任务由派发链的 worker 执行（例程只产出 finding，未跑修复）；上游 archguard 修复不由本仓执行，仅给规格交联络会话

## Touches
- `.archguard/query/manifest.json`
- `packages/quay/src/observation.ts`
- `plugin/probes/architecture-analysis.md`
- `tasks/gap-routine-architecture-analysis-archguard-root-bucket-fan-now-nonzero-unreproduc.md`