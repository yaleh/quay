---
id: gap-routine-architecture-analysis-god-package-semantic-domain-history-425-entities
title: "architecture-analysis: 17 files / 425 entities / 1566 fields / 215
  interfaces / 17975 lines = 35 exports and ~25 entities per file vs core's 12.3
  and 9.0; contract.ts(2136)+facts.t"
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
17 files / 425 entities / 1566 fields / 215 interfaces / 17975 lines = 35 exports and ~25 entities per file vs core's 12.3 and 9.0; contract.ts(2136)+facts.ts(1972)+snapshot.ts(2235)+legacy-import.ts(1524)+compact-answer.ts(1494) hold 9,361 of 17,975 lines (52%); it newly crossed the instrument's own minEntities=50 default, taking the size-only god set from the 2026-12-25 baseline of 13 to 15

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798815247515` · ts `2027-01-01T14:54:07.515Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-domain-history-425-entities`
- 观测符号：`EvidenceRef`、`SubjectRef`、`NormalizedQuery`
- 涉及文件：
- `packages/quay/src/semantic/domain-history/contract.ts:300`
- `packages/quay/src/semantic/domain-history/snapshot.ts:1`
- `packages/quay/src/semantic/domain-history/facts.ts:1`
- kind：`god-package`
- verdict：`confirmed (size-only call on scope 26b300e9; dir inputCommits=0 since generatedAt 2027-01-01T11:46:26Z, live fileCount 17 == snapshot 17)`

## Requested action
split by the seam already visible: contract/facts (type surface), ingest (legacy-import + task-codec), analysis (analyzer + task-analyzer); keep the package parent a pure `export *` barrel with no child->parent import so packages/quay/test/directory-cycle.test.mjs (AC-916) stays green — the gate/subpackage pattern already in this repo

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-domain-history-425-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T14:54:07.515Z

## 处置（disposition）

**结论：`accepted-residual`（同主体第 3 次裁定）—— 请求动作按它自己的口径不成立，而且它破的正是它自己要保的那条约束。** 下列读数全部在本 worktree 实跑，§9 逐条给命令。

⚠️ 关于 Effect Prediction 的诚实说明：本任务**不兑现** `concept_recurs_after_merge: false`。§7 点名了它为什么不兑现（闸的 `done-only` 状态读不到「以 residual 结案」），也点名了改闸的前置条件今天未达。不把这条写成「已修掉」。

### 1. 复核立案读数（同一仪器、size-only 调用）

`archguard_detect_god_packages({minFanIn:0, minFanOut:0})`（缺省 `minFiles=20` / `minEntities=50`；`entityCount >= minEntities` 即点名，见 `archguard/src/analysis/atlas-metrics-analysis.ts:67`）。本 worktree scope `021624fc`：**2658 entities / 9209 relations / 43 包，15 个包被点名** —— 与立案读数（15）一致。

`semantic/domain-history` = **17 files / 432 entities** / 1586 fields / 217 interfaces / 214 functions，`reasons: ["tooManyEntities"]`（17 < 20 ⇒ 文件维度**未**触发：确实只有实体一维），fanIn 170 / fanOut 949，全 scope 最大包。

- 漂移：立案 **425** → 实测 **432**（+7），`files` 17 未变。
- 成因可查：该目录自立案时刻起 **13 次提交**（`git log --since=2027-01-01T14:54:07Z --oneline -- packages/quay/src/semantic/domain-history | wc -l` = 13，均为 `domain-history:` 前缀的功能提交）。⇒ 这是**在做的功能在长**，不是无人看管的腐化。

逐文件实体（`all-classes.json` 按 `sourceLocation.file` 求和 = **432**，与包读数对账一致）：
`contract` 61 / `analyzer` 42 / `snapshot` 42 / `facts` 41 / `legacy-import` 36 / `identity` 33 / `task-codec` 28 / `task-prompts` 28 / `query` 24 / `compact-answer` 20 / `registry` 19 / `reference-catalog` 14 / `fact-evidence` 12 / `capabilities` 10 / `refusal-repair` 10 / `task-analyzer` 8 / `collection-service` 4。

### 2. 请求动作实测：1 个被点名包 → **4** 个被点名包

把 `packages/quay/src` 原样复制到 `/tmp/dh-seam-sim/A/src`（scratch，⛔ 不写检出），按 finding 的接缝搬 6 个文件
（`contract.ts`+`facts.ts`→`contract/`；`legacy-import.ts`+`task-codec.ts`→`ingest/`；`analyzer.ts`+`task-analyzer.ts`→`analysis/`），
机械重写跨越新边界的 **72 条 specifier / 25 个文件**（解析→重定位→重算相对路径），再跑**同一个 MCP 调用**：

| 包 | files | entities | 判定（minEntities=50） |
|---|---|---|---|
| `semantic/domain-history`（剩余） | 11 | 216 | **被点名** |
| `semantic/domain-history/contract` | 2 | 102 | **被点名** |
| `semantic/domain-history/ingest` | 2 | 64 | **被点名** |
| `semantic/domain-history/analysis` | 2 | 50 | **被点名**（恰在下限，`>=` 语义） |

scope 内被点名总数 **15 → 18**。⇒ 按请求动作**自己的**目标口径（「不再被 size-only 列出」），它得到的是 1→4，不是 1→0。

模拟保真度（不是「我觉得等价」）：两棵树 class 级图**完全相同**（2658 entities / 9209 relations，同一 MCP analyze）、
287 个文件 / 1126 条相对 import 两树一致、`semantic/domain-history` 内 **90 条相对 import 全部可解析（0 未解析）**
⇒ 变的是**打包方式**，不是代码。

### 3. 请求动作破它自己的约束：它要的「绿」在它自己的搬法下变红

finding 要求「keep the package parent a pure `export *` barrel with no child->parent import so directory-cycle.test.mjs (AC-916) stays green」。实测（包粒度 `query --cycles --output-scope package`）：

| 树 | 包粒度 cycles |
|---|---|
| 真树 | **0**（`evaluated=true`） |
| 按接缝搬完，**不加** barrel | **1 个 size-4 SCC**：`semantic/domain-history ↔ analysis ↔ contract ↔ ingest` |
| 按接缝搬完，**加上**它要的纯 `export *` barrel | **同一个 size-4 SCC** |

原因不是「没注意」：留在父目录的 `snapshot.ts`/`capabilities.ts`/`task-prompts.ts`/… 仍 import `./contract/contract.ts`（parent→child），
而被搬走的 `ingest/task-codec.ts` 又 import `../task-prompts.ts`、`analysis/task-analyzer.ts` 又 import `../capabilities.ts`（child→parent）。
child→parent 这条边**是接缝本身产生的**，加不加 barrel 都存在 ⇒ AC-916 在这条搬法下不可能保持绿。

### 4. 依赖闭包：「三段接缝」在依赖上不可实现

用本仓库自己的 `extractImports`（`plugin/scripts/import-graph-check.ts`）算这 6 个文件的**域内依赖闭包**（即「为了不出现 child→parent 边，必须离开父目录」的集合）：
**16 / 17** 个文件必须搬走，父目录只剩 `collection-service.ts`（4 entities）。
⇒ 所谓接缝就是整个目录：要么 16 个文件全搬（父目录只剩一个 service + index），要么留下 child→parent 边（§3 的环）。§2 表里剩下 216 的来处即此。

### 5. 已有机制在管什么（可执行，不靠记忆）

- `packages/quay/test/domain-history-layering.test.mjs` —— **8/8 绿**：L1（每个 `.ts` 必须在层表里，新文件无决定即红）、L2（无 upward 边）、L3（文件级无环）、arm 3（零 intra 边 ⇒ `evaluated:false`，⛔ 不与「合格」同形）。
- `packages/quay/test/directory-cycle.test.mjs` —— **13/13 绿**。
- 包粒度无环 `cycles=0`（§3 真树一行）。
⇒ 这个 finding 真正担心的事（结构失控：层序被破 / 出现环 / 依赖方向反转）**已被可执行守卫覆盖，且今日全绿**；它被点名的那个维度只是**体积**，而体积不是缺陷。

### 6. 该轴上的另一个实测：真正的「干净」需要多少

要把 `semantic/domain-history` 从 size-only 名单里去掉，需 `entityCount ≤ 49`，即 **432 − 49 = 383 个实体（89%）必须离开本目录**，且 `contract.ts` 单文件 61 > 49 ⇒ 必须**按实体**切开一个文件（不是按文件搬）。这是**为指标塑形**，不是设计（硬规则 4：成本结构未知前不设数值阈值；本目录的图里没有任何一段依赖闭联的子集，§4）。前两次裁定（`…-354-entities`、`…-418-entities`，均 done）已各测过一遍，本任务测的是**本条 finding 指定的那个接缝**，结论同向、算术更差。

### 7. 失败在哪一步（AC 第二臂点名的那一步）

不是探测、不是立案质量、不是结构。是 **`plugin/scripts/routine-file-gate.ts` 的 `dedupReading` 的 `done-only` 状态 + 处置侧没有任何机器可读载体**。

**(a) 闸自己的留痕**（`.quay/routine-findings.jsonl` 生产载体；三次立案的 `matchedKey` 完全相同）：

```
…"matchedKey":"package:packages/quay/src/semantic/domain-history","reason":"accepted: actionable, novel, within rate"
…（第 2 轮）"only under CLOSED task(s) (…-354-entities.md [status: done]) ⇒ 「该主体曾被处理过」 is not 「该主体此刻仍有未处理的等价工作」"
…（第 3 轮，即本条）"only under CLOSED task(s) (…-354-entities.md [status: done], …-418-entities.md [status: done]) ⇒ …"
```

`done-only` **是有意**不阻塞的（freshness 那类「会反复变旧」的主体需要它，见该文件 `boardKeys` 一节注释）。它在这里**没有读错**；它缺的是一个状态：**读得到「关闭是因为实测判为 accepted-residual」**。

**(b) 处置侧今天不可 join**（生产任务库实测，`tasks/*.md` 共 **4065** 个任务）：带处置类标题（`处置`/`Disposition`）的 **311** 个；**216 种不同标题拼法**；机器可读残留记录（`^\s*@residual\s*\{`）= **0**。
⇒ 闸即使想读也没有 key 可对；而每次复发都换一个新 concept_key（`…-354` → `…-418` → `…-425` → …），concept_key 去重同样不成立。

**(c) 本任务不改闸，因为前置未达（有据）**：前置审计 `tasks/gap-architecture-analysis-residual-disposition-audit.md`（done）把这条写死——重开条件是「窗口 ≥2026-12-14 的后续审计在非空候选集上得到 0 条 `same accepted residual`」**或**「处置侧变可机械 join（**≥90% 任务单一处置标题** ∧ 报告能配对至少一条复立案与前置处置）」，并明令「⛔ 不动 `routine-file-gate` 的 filing/dedup/suppression」。本任务实测 **216 种拼法 / 0 条机器可读记录** ⇒ 前置未达。
⇒ 本任务按 AC 第二臂交付「点名失败步骤 + 可复核读数」，并在「Residual Disposition」一节写下**第一条**机器可读残留记录（它是**样本，不是机制**）。

### 8. 本任务刻意不做的事（连同理由）

1. **不搬目录、不按指标切包** —— §2（1→4 个被点名包）、§3（自造 size-4 环）、§4（无依赖闭联子集）、§6（需移 89% 实体且按实体切文件）。
2. **不改 `routine-file-gate.ts`** —— §7(c)：前置未达；且不在本任务 `## Touches`。
3. **不改任何源码** —— 本任务没有需要改的代码：结构面已由 §5 的守卫覆盖，「不搬」本身就是正确处置。因此本次交付**零源码 diff**，`## Touches` 一字未动。

### 9. 复现（本 worktree 内逐条可跑）

```
# ① 真树读数 + size-only 点名
node /data/home/yale/work/archguard/dist/cli/index.js analyze -s packages/quay/src --lang typescript \
  --work-dir .archguard --no-cache
#   再调 archguard_detect_god_packages({projectRoot: <本 worktree>, minFanIn:0, minFanOut:0})
#   → 15 个被点名；semantic/domain-history = 17 files / 432 entities / reasons ["tooManyEntities"]
# ② 请求动作模拟（scratch 只写 /tmp）
#   复制 packages/quay/src → /tmp/dh-seam-sim/A/src；按 §2 的 MOVES 搬 6 个文件；
#   对每个 .ts 的每条相对 specifier 做 解析→(搬后位置)重定位→重算相对路径；写回 scratch
#   再对 /tmp/dh-seam-sim/A 跑同一 analyze + 同一 detect_god_packages
#   → 18 个被点名；domain-history {216, 102, 64, 50}，四个包全部 >= 50
# ③ 包粒度环
node /data/home/yale/work/archguard/dist/cli/index.js query --arch-dir .archguard --scope <key> \
  --cycles --output-scope package --format json          # 真树 cycles=0；搬后 1 个 size-4 SCC
# ④ 结构守卫
node --test packages/quay/test/domain-history-layering.test.mjs      # 8 pass
node --test packages/quay/test/directory-cycle.test.mjs              # 13 pass
# ⑤ 处置侧可 join 性
grep -lE '^#{2,4} .*(处置|Disposition)' tasks/*.md | wc -l           # 311
grep -hE '^#{2,4} .*(处置|Disposition)' tasks/*.md | sed 's/[[:space:]]*$//' | sort -u | wc -l   # 216
grep -lE '^\s*@residual\s*\{' tasks/*.md | wc -l                     # 0
```
（scope key 由 sources 的 realpath 决定，换 worktree 会变；`.archguard/` 已 gitignore，不入库。这一条是仪器的已知行为，不是读数差异。）

## Residual Disposition

- **主体**：`package:packages/quay/src/semantic/domain-history`（= 闸的 `matchedKey`，三轮立案同一键）。
- **处置**：`accepted-residual` —— 保留为一个内聚域；不搬目录、不按指标切包、不改闸。
- **依据**：§1（17 files 未触发文件维度，只有实体一维；+7/day 是功能增长）、§2（1→4 个被点名包）、§3（接缝自造 size-4 环，加不加 barrel 都一样）、§4（16/17 文件必须离开，接缝=整个目录）、§6（脱列需移 89% 实体且按实体切文件）。
- **机器可读残留记录**（本任务新增的第一条；格式取自 `gap-architecture-analysis-residual-disposition-audit` 的建议 ①，字段固定）：

```
@residual {"metric_family":"god-package","scope_key":"package:packages/quay/src/semantic/domain-history","disposition":"accepted-residual","cap":{"threshold":"entityCount >= 50 (minEntities default)","exit":"entityCount <= 49"}}
```

  ⚠️ 诚实边界：**当前读者 = 0**。它不是一个机制，是一条可供将来机制 join 的记录；把「能读 residual 的 `done-only`」做成机制，需要 §7(c) 的前置先达成。
- **重新评估的触发条件**（沿用 418 的裁决，并补两条本任务实测得到的可执行形式）：
  1. 出现**值承载**的拆分理由（子域可独立演进 / 可独立消费 / 有独立测试面）。⛔ **不**因实体数继续增长而重开——§1 已测到 +7/天，而 §2 的算术不随增长改变。
  2. 或依赖图上出现**真正的一段**：存在 S ⊂ 文件集，其依赖闭包不越出 S、|S| ≥ 2、且「父目录剩余 + 每个子包」都 ≤ 49 entities —— 今天不存在（§4）。
  3. 或 §7(c) 的前置达成（处置侧 ≥90% 单一标题且可机械 join）——那时改闸才有据。

## ADR-007 读数

- L_G archguard: cycles=0（包粒度 `evaluated=true`、`semantic/domain-history` 无环；`directory-cycle.test.mjs` 13/13、`domain-history-layering.test.mjs` 8/8 —— 文件级亦 0 环）
- L_D import-graph-check: files=891 edges=2974 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0（本 worktree scoped gate 的 early gate 实跑读数；`headBaseline` 同值 0/0/0 ⇒ 本次交付对该轴 **0 增量**）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-domain-history-425-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798815247515`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/domain-history/contract.ts`
- `packages/quay/src/semantic/domain-history/snapshot.ts`
- `packages/quay/src/semantic/domain-history/facts.ts`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-domain-history-425-entities.md`
