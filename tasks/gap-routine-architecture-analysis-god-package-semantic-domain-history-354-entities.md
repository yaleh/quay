---
id: gap-routine-architecture-analysis-god-package-semantic-domain-history-354-entities
title: "architecture-analysis: 354 entities across 12 flat files with a
  separable sub-domain (task-prompts 27 + task-codec 23 + task-analyzer 6 = 56
  entities, imported from outside only by"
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
354 entities across 12 flat files with a separable sub-domain (task-prompts 27 + task-codec 23 + task-analyzer 6 = 56 entities, imported from outside only by report/report-service.ts:65 and internally only downward) means a directed split is available, and since no parent file imports the task-* cluster the split would add only child→parent edges and close no directory SCC; but the 50-entity floor is itself ~2,400 LOC at this repo's 47-lines/entity density, so the durable fix is a structural ratchet rather than a size target

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798641514769` · ts `2026-12-30T14:38:34.769Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-domain-history-354-entities`
- 观测符号：`TASK_DOMAIN_ANALYZER_KIND`、`TASK_DOMAIN_CODEC_VERSION`、`TASK_DOMAIN_ANALYZER_REGISTRATION_ID`、`TASK_ONLY_UNCOLLECTED_FAMILIES`、`TASK_ONLY_SCOPE`
- 涉及文件：
- `packages/quay/src/semantic/domain-history/contract.ts:1`
- `packages/quay/src/semantic/domain-history/snapshot.ts:1`
- `packages/quay/src/semantic/domain-history/facts.ts:1`
- `packages/quay/src/semantic/domain-history/analyzer.ts:1`
- `packages/quay/src/semantic/domain-history/legacy-import.ts:1`
- `packages/quay/src/semantic/domain-history/identity.ts:1`
- `packages/quay/src/semantic/domain-history/query.ts:1`
- `packages/quay/src/semantic/domain-history/registry.ts:1`
- `packages/quay/src/semantic/domain-history/capabilities.ts:1`
- `packages/quay/src/semantic/domain-history/task-analyzer.ts:1`
- `packages/quay/src/semantic/domain-history/task-codec.ts:1`
- `packages/quay/src/semantic/domain-history/task-prompts.ts:1`
- kind：`god-package`
- verdict：`confirmed — size-only god-package member (12 files / 354 entities / 14,046 LOC; default fanOut 827, entity↔entity fanOut 129 / fanIn 98) created in a single day (all 7 non-contract files added 2026-12-30) and never measured by this routine before (0 prior 'domain-history' records in .quay/routine-findings.jsonl across 213 architecture-analysis rows); 3rd-largest entity concentration in scope 26b300e9 after core (352) and (root) (326), and unlike semantic/graph it has no layering guard`

## Requested action
Record a layering declaration for semantic/domain-history plus a structural test modelled on packages/quay/test/semantic-graph-layering.test.mjs (every file classified in a layer table, no upward or same-layer-cycle edges, missing/zero edges = evaluated:false), and optionally move the task-* cluster into semantic/domain-history/task/; AC must be runnable: re-run archguard_detect_god_packages(minFanIn:0,minFanOut:0) on the post-split scope AND node --test packages/quay/test/directory-cycle.test.mjs must stay 13/13 green, OR the task records a measured justification that supersedes the split

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-domain-history-354-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T14:38:34.769Z

## 处置（disposition）

**结论：请求动作的第一条（层声明 + 结构守卫）全做；第二条取「实测裁决」臂 —— `accepted-residual`（保留为一个内聚域，不搬目录），并把该裁决所依赖的那条主张做成可执行守卫。**

### 1. 可搬的那一半（`task-*` → `domain-history/task/`）实测**不解决**问题

把真实树复制到 scratch 副本，按 finding 的切法把 `task-analyzer / task-codec / task-prompts` 移进
`semantic/domain-history/task/`（intra-domain specifier 一并改写），跑**同一仪器、同一次调用参数**
（`archguard 0.1.46`，`analyze --lang typescript --no-cache` + `query --package-stats 3`）：

| 树 | 包 | entities | files |
|---|---|---|---|
| as-is | `semantic/domain-history` | **354** | 12 |
| split | `semantic/domain-history` | **298** | 9 |
| split | `semantic/domain-history/task` | **56** | 3 |

⇒ 该切法把**一个**被点名的包换成**两个仍在 50-entity 下限之上**的包（298 = 5.96× 下限）。

更强的一条是**单文件就已经越限**：逐文件实体读数（同 scope，`query --file`，12 文件求和 = 354，与包读数对账）：

| 文件 | entities | 文件 | entities |
|---|---|---|---|
| `contract.ts` | **60** | `identity.ts` | 33 |
| `snapshot.ts` | 41 | `query.ts` | 20 |
| `facts.ts` | 41 | `registry.ts` | 19 |
| `analyzer.ts` | 38 | `capabilities.ts` | 10 |
| `legacy-import.ts` | 36 | `task-analyzer.ts` | 6 |
| `task-prompts.ts` | 27 | `task-codec.ts` | 23 |

`contract.ts` 单独就 60 entities > 50 ⇒ **任何「只搬文件」的打包都不可能把每个包压到下限以下**，除非先把
`contract.ts` 本身拆开（那是另一种操作，与「把 task-* 移出」无关，也不改变任何 import 边）。
所以第二条不是「没做」，是**测量过并否决**。

### 2. 下限在本仓库的判别力（「留作一个域」的实测依据，不是措辞）

同一 worktree 全量重分析（scope `29f0ed1d`，`packages/quay/src` = 2542 entities / 8622 relations / 27 包）：

- **15 / 27 个包 ≥ 50 entities**，它们占 **2322 / 2542 = 91.3%** 的实体 ⇒ 下限在本仓库几乎不判别；
- `semantic/domain-history`（**354**）是本 scope **最大**包，其后 `core` 352 / `(root)` 326 / `semantic/graph` 254；
- 密度 **14,046 行 / 354 实体 = 39.7 行/实体**（finding 写的 47 行/实体是 Jest 前读数，按实测记）⇒ 一个
  ≤50 实体的目录约 ≤1,985 行；14,046 行的域要落到该密度下**至少 8 个目录**（354/50 = 7.08），
  而目录里只有 12 个文件 ⇒ 平均 1.5 文件/目录，那是**打包**而非设计，正是硬规则 4 说的「为指标塑形」。

### 3. 本 worktree 的实测读数（2026-12-30）

- `semantic/domain-history` = **354 entities / 12 files**（与立案读数一致，无需修订）。
- 文件级 import 图（仓库唯一语句读取器 `extractImports` 逐条读出，按位置判定）：
  **29 条 intra-domain 边、0 条 upward 边、2 条同层边**（`facts → registry`、`task-analyzer → task-codec`）、**0 个环**。
- 层表（由边读出，不是先验设定）：

  | 层 | rank | 文件 |
  |---|---|---|
  | `base` | 0 | `contract.ts` |
  | `primitives` | 1 | `registry.ts`、`identity.ts`、`analyzer.ts`、`facts.ts` |
  | `derive` | 2 | `snapshot.ts`、`query.ts`、`legacy-import.ts` |
  | `surface` | 3 | `capabilities.ts`、`task-prompts.ts` |
  | `task` | 4 | `task-codec.ts`、`task-analyzer.ts` |

- `task-*` 是**严格 sink**：没有任何非 task 层文件 import 它（这种边正是 L2 会判红的那种）。
  外部只有 **1 条**语句 import 该簇（`report/report-service.ts:65 → task-analyzer.ts`），与 finding 逐字一致
  ⇒ finding 里「搬出去只增加 child→parent 边、闭合不了任何目录 SCC」这句**成立**，但由第 1 节可见它
  **不解决计数**。整目录的外部 import 共 11 条语句 / 4 个文件（`cli/report.ts`、`report/report-model-call.ts`、
  `report/report-readings.ts`、`report/report-service.ts`）。
- 发生率（硬规则 12）：12 个文件**全部**是 2026-12-30 当天新增（8 个提交：`d3bb12aa3` 起的
  `registry/contract/capabilities` … `7be52a09e` 的 `query.ts`），一天内从 `contract.ts` 长到 12 文件 14k 行，
  **此前零层守卫**。
- L_G archguard: cycles=0

  （`query --cycles --output-scope package`，scope `29f0ed1d`：evaluated=true、maxScc=1、cycles=[]；
  类粒度 `--output-scope class`：cycles=[]。）

- 复现（本 worktree 内）：

```
node /data/home/yale/work/archguard/dist/cli/index.js analyze -s packages/quay/src --lang typescript \
  --format json --work-dir .archguard --no-cache
node /data/home/yale/work/archguard/dist/cli/index.js query --arch-dir .archguard --scope 29f0ed1d \
  --package-stats 3 --package-stats-sort-by entityCount --format json
node /data/home/yale/work/archguard/dist/cli/index.js query --arch-dir .archguard --scope 29f0ed1d \
  --cycles --output-scope package --format json
node --test packages/quay/test/domain-history-layering.test.mjs
node --test packages/quay/test/directory-cycle.test.mjs
```

### 4. 落地物：把「forward DAG」这条主张做成可执行（否则这条裁决就是一段会被改写的散文）

`packages/quay/test/domain-history-layering.test.mjs`（8 arms，模型 = `semantic-graph-layering.test.mjs`）：

- **L1** 枚举双向：`semantic/domain-history/**/*.ts` 每个文件必须在层表里（未归类 ⇒ 点名），层表里每个文件必须存在
  （改名/搬走后层表过期 ⇒ 点名）。层表因此是**结构棘轮**：往域里加模块必须显式声明它属于哪一层。
- **L2** 层级方向：任何 intra-domain 相对 import 指向更高的层 ⇒ 点名（`base ← primitives ← derive ← surface ← task`）。
  上向边既是「内聚域」裁决的反证，也是「task-* 是 sink」的反证 —— 一条断言管两句话。
- **L3** 文件级无环（同层 2-cycle 也红）——同层边合法，所以「层级顺序」与「无环」是两条独立读数。
- **arm 3 / 3b** 仪器失败是独立取值：零条 intra-domain 边、目录缺失 ⇒ `evaluated:false`，⛔ 绝不与「0 violation」同形（硬规则 3b）。
- **arm 2b–2e** 反向控制：注入 base→task、derive→surface、同层 2-cycle、未归类文件，逐个被点名。

### 5. 为什么这条守卫不是「凭空的机制」

- 该主张此前**零覆盖**：`directory-cycle.test.mjs` 只看**目录**环（文件级层序可以在不闭合任何目录环的情况下
  长期腐烂），`import-graph-check` 只问 specifier 是否可解析。
- 「一天内长出来而无人看见」**实际发生过 1 次**（第 3 节的发生率读数）—— finding 自己就是这么立案的。

### 6. 验证读数（实跑，本 worktree）

- `node --test packages/quay/test/domain-history-layering.test.mjs` = **8 pass / 0 fail**
- `node --test packages/quay/test/directory-cycle.test.mjs` = **13 pass / 0 fail**（AC 点名的 13/13 保持）
- 逐字相同的 scoped 门 `bash scripts/test.sh --for-task <本任务> --allow-thin` = **exit 0，86 pass / 0 fail**；
  新守卫**在选中集内**（输出里的 `+ packages/quay/test/domain-history-layering.test.mjs`），
  选择率 1/14 Touches 条目 ⇒ `--allow-thin`（thin 的成因是 12 个源文件本任务一个都没改，守的是结构不变量）
- `plugin/scripts/anti-drift-touches-check.ts --task <本任务> --worktree <本 worktree> --merge-target develop`
  = **OK**（1 个实际文件，落在已声明的 Touches 内）
- `plugin/scripts/registry-bare-filename-scan.ts --check --root <本 worktree>` = **PASS**（after=15，none in dead set）
- 前置（记录以免下一轮当成 flake）：worktree provisioning **不产出 dist**，首次 scoped 门以
  `PREBUILT_DIST_MISSING`（exit 3）落败 —— 那是「没跑」而不是「红」；按脚本自带的指令先跑
  `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`，随即转绿。

## Residual Disposition
- `metric_family`: god-package
- `metric`: entities_per_directory（archguard size-only floor = 50）
- `scope_key`: `packages/quay/src/semantic/domain-history`
- `disposition`: accepted-residual
- `cap`: **354 entities / 12 files**（archguard scope `29f0ed1d`, 2026-12-30；下次同名 scope 重新立案时按本行裁决，不重复搬目录）
- `basis`: `task-*` 搬出后实测 298 + 56（两者仍 ≥50）；单文件 `contract.ts` 已 60 entities；floor 在本 scope 命中 15/27 包 / 91.3% 实体
- `guard`: `packages/quay/test/domain-history-layering.test.mjs`（L1 层表双向枚举 + L2 无上向边 + L3 文件级无环 + 零边/缺目录 = `evaluated:false`）
- `reopen_if`: 出现职责上真的可分**且**能把每个新包压到 50 以下的切口（先给出该切口的实体读数与目录环），或本仓库把 size-only floor 重新标定为 TS 相关量（当前 50 是语言无关常量）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-domain-history-354-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798641514769`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/domain-history/contract.ts`
- `packages/quay/src/semantic/domain-history/snapshot.ts`
- `packages/quay/src/semantic/domain-history/facts.ts`
- `packages/quay/src/semantic/domain-history/analyzer.ts`
- `packages/quay/src/semantic/domain-history/legacy-import.ts`
- `packages/quay/src/semantic/domain-history/identity.ts`
- `packages/quay/src/semantic/domain-history/query.ts`
- `packages/quay/src/semantic/domain-history/registry.ts`
- `packages/quay/src/semantic/domain-history/capabilities.ts`
- `packages/quay/src/semantic/domain-history/task-analyzer.ts`
- `packages/quay/src/semantic/domain-history/task-codec.ts`
- `packages/quay/src/semantic/domain-history/task-prompts.ts`
- `packages/quay/test/domain-history-layering.test.mjs`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-domain-history-354-entities.md`