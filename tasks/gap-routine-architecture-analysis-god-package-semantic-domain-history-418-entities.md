---
id: gap-routine-architecture-analysis-god-package-semantic-domain-history-418-entities
title: "architecture-analysis: Directory created 2026-12-30 (d3bb12aa3) and
  absent from the recorded 2026-12-25 baseline; in ~2 days it reached 17 files /
  418 entities / 16,839 LOC with 5 "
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
Directory created 2026-12-30 (d3bb12aa3) and absent from the recorded 2026-12-25 baseline; in ~2 days it reached 17 files / 418 entities / 16,839 LOC with 5 files >1000 LOC (snapshot.ts 2235, contract.ts 2106, facts.ts 1972, legacy-import.ts 1524), making it the largest entity cluster in packages/quay/src, exceeding core/ (352) which is exempt as a cycle-constrained hub

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798728835918` · ts `2026-12-31T14:53:55.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-domain-history-418-entities`
- 观测符号：`canonicalDomainReport`、`canonicalJson`、`computeSnapshotId`、`collectDomainFacts`、`bindPlanToSnapshot`
- 涉及文件：
- `packages/quay/src/semantic/domain-history/contract.ts:1`
- `packages/quay/src/semantic/domain-history/snapshot.ts:1`
- `packages/quay/src/semantic/domain-history/facts.ts:1`
- `packages/quay/src/semantic/domain-history/legacy-import.ts:1`
- `packages/quay/src/semantic/domain-history/task-codec.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Set the leaf boundary before the consumer count grows: contract.ts is a pure intra-directory leaf (60 entities, zero intra-dir imports, imported by 12 siblings) so move it into semantic/domain-history/contract/ and split snapshot.ts/facts.ts along the existing one-directional import spine; AC: size-only archguard_detect_god_packages no longer lists semantic/domain-history, and node --test packages/quay/test/directory-cycle.test.mjs stays green

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-domain-history-418-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T14:53:55.918Z

## 处置（disposition）

**结论：请求动作实测不达成它自己的 AC；本目录按「只搬文件」的口径到不了 50-entity 下限。取本任务 AC 的第二臂 —— 写明已有机制在管什么、以及失败在哪一步 —— 并附可复核证据。不搬目录、不为指标切包。**

### 1. 复核：立案读数与本次实测一致

同一仪器、同一参数（archguard CLI `analyze -s packages/quay/src --lang typescript --no-cache` + `query --package-stats`），
本 worktree scope `82035d53`，2622 entities / 9052 relations / 27 包：

- `semantic/domain-history` = **418 entities / 17 files** —— 与立案读数逐字一致，且仍是全 scope **最大**包
  （其后 `core` 352 / `(root)` 326 / `semantic/graph` 254）。
- 逐文件实体读数（`arch.json` 的 `sourceLocation.file` 逐文件求和 = 418，与包读数对账一致）：
  `contract` 60 / `analyzer` 42 / `snapshot` 42 / `facts` 41 / `legacy-import` 36 / `identity` 33 /
  `task-prompts` 27 / `task-codec` 26 / `query` 20 / `registry` 19 / `compact-answer` 16 /
  `reference-catalog` 14 / `fact-evidence` 12 / `capabilities` 10 / `refusal-repair` 10 /
  `task-analyzer` 6 / `collection-service` 4。
- **一处事实更正**：finding 正文写「5 files >1000 LOC」却只列了 4 个；实测 >1000 LOC 的是 **7 个**
  （`snapshot` 2235 / `contract` 2106 / `facts` 1972 / `legacy-import` 1524 / `analyzer` 1184 /
  `task-codec` 1184 / `task-analyzer` 1125）。实体计数无误，行数计数偏低。

### 2. 请求动作与它自己的 AC 不对齐（量化，不是措辞）

finding 的 AC 是「size-only `archguard_detect_god_packages` 不再列出 `semantic/domain-history`」。
本包触发成员的**唯一**理由是 `tooManyEntities` —— 17 files < 仪器自己的 `minFiles=20`，所以文件维度根本没触发；
下限是 `minEntities=50`。⇒ 要「不再被列出」，包内**直接**实体必须 ≤ 49，
即 **418 − 49 = 369 个实体必须离开本目录（占 88%）**。

而请求动作搬的是 **`contract.ts` 一个文件 = 60 个实体**（60/369 = 16%），
且它落进 `semantic/domain-history/contract/` 之后**自己就是一个 60 ≥ 50 的新包** ——
把一个被点名的包，换成一个**仍被点名的新包**加一个层级更深的目录。
⇒ 请求动作按其自身口径**不达成**它自己的 AC。这不是「没做」，是**测量后否决**。

### 3. 活体先例：这个形状在本仓库已经执行过一次，父包没有消散

`semantic/graph` 里已经有 `semantic/graph/contract/graph-contract.ts` —— 就是本 finding 要的形状。本次实测：

| 包 | entities | files | 是否被 size-only 列出 |
|---|---|---|---|
| `semantic/graph` | **254** | 10 | **是**（`tooManyEntities`） |
| `semantic/graph/contract` | 32 | 1 | 否（< 50） |

即「把 contract 搬进 contract/」**已经发生过**；其结果是子包 32 < 50 干净、而**父包 254 ≥ 50 仍被列出**。
同一现象已另有一条 routine finding 在账上（`god-package-semantic-graph-split-did-not-disperse`，
本 worktree 的 `tasks/gap-routine-architecture-analysis-god-package-semantic-graph-split-did-not-dispers.md`）。
⇒ 请求动作在本仓库**有活体反例**，不是推演。

### 4. 已有机制在管什么（可执行，不是措辞）

- `packages/quay/test/domain-history-layering.test.mjs` —— **8/8 绿**。守 L1（每个 `.ts` 必须在层表里，
  新增文件无决定即报红）、L2（无 upward 边）、L3（文件级无环）、arm 3（零 intra 边 = 仪器故障，
  ⛔ 不与「合格」同形）。本 finding 的**结构性**担忧（「leaf boundary 先定住」）正是它守的东西：
  实测 `contract.ts` 仍是**纯 intra-directory leaf**（0 条出边，只 import 目录外 `kernel/`、`../evidence-types.ts`、
  `../semantic-fingerprint.ts`），且被 **14** 个同目录兄弟 import（立案时写 12；目录已从 12 文件长到 17，
  所以兄弟数随之增加 —— 方向与 finding 的担忧一致，但性质仍是 shared leaf，不是失控）。
- `packages/quay/test/directory-cycle.test.mjs` —— **13/13 绿**。
- L_G archguard：包粒度 `evaluated=true` / `cycles=[]` / `maxScc=1`。

⇒ 结构面（层序 / 无环 / leaf 性质 / 兄弟数）**已被可执行守卫覆盖**，不依赖任何人的记忆或措辞。

### 5. 失败在哪一步（AC 第二臂要求点名的那一步）

失败在 **`plugin/scripts/routine-file-gate.ts` 的 `dedupReading` 的 `done-only` 准入**，不在探测、不在立案质量。

本次立案的载体记录（`.quay/routine-findings.jsonl`，ts `2026-12-31T14:53:55.918Z`）逐字显示该闸**读对了主体**：

- `matchedKey: package:packages/quay/src/semantic/domain-history`（包身份键，正是 god-package 的稳定轴）
- `state: 'done-only'`
- 理由原文：`「该主体曾被处理过」 is not 「该主体此刻仍有未处理的等价工作」`，因为前一个同主体任务
  `...-354-entities` 已是 `done`。

即：**闸能识别「同一主体」，但它把「已关闭」一律读作「等价工作已完成」**，无法区分
**「关闭是因为修好了」** 与 **「关闭是因为测量后判为 `accepted-residual`」**。
而前一个任务正是后者 —— 其 body 的 `## 处置（disposition）` / `## Residual Disposition` 记录的是一次
实测否决（354 → 结论「保留为一个内聚域」）。

叠加另外两条实测事实 —— ①仪器成员是 **size-only**（418 ≥ 50 恒真）；②搬文件**结构性**到不了下限（§2/§3）——
⇒ **同一主体会每轮重新立案**，而且每次都是一个**新概念键**（`...-354-entities` → `...-418-entities` →
将来的 `...-450-entities`），所以连 concept_key 去重也不可能命中。

**这不是「已注意到」，是闸的准入状态少了一档**：`done-only` 需要能读「前一任务以 residual 结案」，
并把该主体按已处置收口（或至少抬到升级通道）。否则例程在本主体上永远差最后一步 —— 硬规则 12 的一般形态
「每个前置单看都成立，合起来就是永远差最后一步」。

### 6. 本任务刻意不做的三件事（连同理由）

1. **不把 `contract.ts` 搬进 `contract/`** —— 见 §2/§3：它把一个被点名包换成一个仍被点名的新包，
   加深一层目录而不改变任何 import 边或行为；且本仓库已有该形状的活体反例。
2. **不按指标切包** —— 满足 AC 需移走 369/418 = 88% 的实体（≥ 9 个包），且 `contract.ts` 单文件
   60 > 下限，必须**按实体**拆开跨目录；那是**为指标塑形**（硬规则 4：成本结构未知前不设数值阈值），
   不是设计。本目录的域内边是 52 条、0 upward、0 环（§4），是一个方向一致的内聚域。
3. **不在本任务改 `routine-file-gate.ts`** —— `dedupReading` 是承重闸，「读 residual」这一档会引入
   **over-block**（把真正该重开的主体一并压掉，正是该文件自己记录的「让噪声轨道被关掉」的风险）。
   那是需要独立测量与独立任务的设计改动，且**不在本任务 `## Touches` 内**。
   本任务按 AC 第二臂交付：**点名失败步骤 + 可复核证据**。

### 7. 复现（本 worktree 内，逐条可跑）

```
node /data/home/yale/work/archguard/dist/cli/index.js analyze -s packages/quay/src --lang typescript \
  --format json --work-dir .archguard --no-cache
node /data/home/yale/work/archguard/dist/cli/index.js query --arch-dir .archguard --scope 82035d53 \
  --package-stats 3 --package-stats-sort-by entityCount --format json
node /data/home/yale/work/archguard/dist/cli/index.js query --arch-dir .archguard --scope 82035d53 \
  --cycles --output-scope package --format json
node --test packages/quay/test/domain-history-layering.test.mjs
node --test packages/quay/test/directory-cycle.test.mjs
```

**成员判定 = 探针规范指定的 size-only 调用**
（`archguard_detect_god_packages({scope, minFanIn:0, minFanOut:0})`，`minFiles=20` / `minEntities=50` 用仪器缺省）。
本轮实测（scope `82035d53`，`evaluated=true`，15/27 个包被列出）：

- `semantic/domain-history`：17 files / 418 entities，`reasons: ["tooManyEntities"]` —— **只有实体一维触发**，文件维度未触发；
- `semantic/graph`：10 files / 254 entities，`reasons: ["tooManyEntities"]` —— **仍被列出**（§3 的活体先例）；
- `semantic/graph/contract`：**不在列表内**（32 entities < 50）—— 即子包干净、父包不消散。

（scope key 由 sources 的 **realpath** 决定，换 worktree 会得到另一个 key，故 key 只在本 worktree 内有效 ——
这是仪器的已知行为，不是读数差异；`.archguard/` 已 gitignore，不入库。）

## Residual Disposition

- **主体**：`package:packages/quay/src/semantic/domain-history`
- **处置**：`accepted-residual` —— 保留为一个内聚域，**不做目录搬迁、不做指标切包**。
- **依据（可复核）**：size-only 成员由**直接实体数**单一维度触发（17 files < minFiles=20）；下限 50 ⇒
  需移走 369/418（88%）实体才可能脱列；`contract.ts` 单文件 60 > 50，纯搬文件到不了；本仓库同形状先例
  `semantic/graph/contract` 已证明父包不消散（254 仍被列出）。
- **结构性前提已被执行守卫钉住**：`domain-history-layering.test.mjs`（8/8）+ `directory-cycle.test.mjs`（13/13）。
- **重新评估的触发条件（写下来，供下一次复核直接套用，而不是重新推一遍）**：
  当且仅当出现**值承载**的拆分理由（某个子域可独立演进 / 可独立消费 / 有独立测试面）时才重开；
  ⛔ 不因实体数继续增长而重开 —— 增长本身不改变 §2 的算术。
- **残留机制缺口（本任务不修，已在 §5 点名）**：`done-only` 准入无法识别「以 residual 结案」。

## ADR-007 暗轴记录

- L_G archguard: cycles=0（包粒度 `evaluated=true` / `maxScc=1`；且 `node --test packages/quay/test/directory-cycle.test.mjs` 13/13 绿、`domain-history-layering.test.mjs` 8/8 绿 — 文件级 0 环）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-domain-history-418-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798728835918`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/domain-history/contract.ts`
- `packages/quay/src/semantic/domain-history/snapshot.ts`
- `packages/quay/src/semantic/domain-history/facts.ts`
- `packages/quay/src/semantic/domain-history/legacy-import.ts`
- `packages/quay/src/semantic/domain-history/task-codec.ts`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-domain-history-418-entities.md`