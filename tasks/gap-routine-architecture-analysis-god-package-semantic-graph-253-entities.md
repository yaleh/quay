---
id: gap-routine-architecture-analysis-god-package-semantic-graph-253-entities
title: "architecture-analysis: CONTEXT EARNED INLINE: graph-store imports
  nothing inside the package, so the internal graph-store -> claim-residual ->
  decision-proposal chain is a forward "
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
CONTEXT EARNED INLINE: graph-store imports nothing inside the package, so the internal graph-store -> claim-residual -> decision-proposal chain is a forward DAG, so a directed directory split is possible; this rule replaces the call pitch that was withdrawn

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798555092851` · ts `2026-12-29T14:38:12.851Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-graph-253-entities`
- 观测符号：`graph-store`、`graph-projection`、`theme-identity`、`agent-context`、`history-query`、`claim-residual`、`cockpit-contract`、`decision-proposal`、`status-assessment`
- 涉及文件：
- `packages/quay/src/semantic/graph/graph-store.ts:1`
- `packages/quay/src/semantic/graph/graph-projection.ts:1`
- `packages/quay/src/semantic/graph/theme-identity.ts:1`
- `packages/quay/src/semantic/graph/agent-context.ts:1`
- `packages/quay/src/semantic/graph/history-query.ts:1`
- `packages/quay/src/semantic/graph/claim-residual.ts:1`
- `packages/quay/src/semantic/graph/cockpit-contract.ts:1`
- `packages/quay/src/semantic/graph/decision-proposal.ts:1`
- `packages/quay/src/semantic/graph/status-assessment.ts:1`
- kind：`god-package`
- verdict：`new size-only god-package member (253 entities / 9 files / 12,013 lines = 5.06x the instrument's own 50-entity floor, fanOut 720); scope 26b300e9, inputCommits=0; it re-crossed the threshold 24h after commit 4fafa8377 split semantic/ specifically to bring it under 200 entities (measured 175 then, 253 now: +3 files / +78 entities from PEC-010/011/012, and all 13 PEC tasks are already done so this is not pending construction)`

## Requested action
split by the measured import layering (base: graph-contract+graph-store; derive: claim-residual/history-query/theme-identity/status-assessment; top: agent-context/graph-projection/cockpit-contract/decision-proposal) which adds only base<-derive<-top edges and closes no directory SCC; AC must re-run the size-only detect_god_packages call plus node --test packages/quay/test/directory-cycle.test.mjs (13 pass today) on the post-split scope, OR the task records a measured justification for leaving it as one cohesive domain — point-in-time size ACs without a ratchet are what let this regress in one day

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-graph-253-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T14:38:12.851Z

## 处置（disposition）

**结论：取请求动作的第二条 —— 实测裁决为 `accepted-residual`（保留为一个内聚域，不搬目录），并把该裁决所依赖的那条主张做成可执行守卫。**

### 1. 第一条（按 base/derive/top 三分）实测**不解决**，不是「没做」，是「做了不成立」

把真实树在 scratch 副本（`/tmp/sg-split-probe`）里按该切法重排（`graph/{base,derive,top}/`，intra-graph
specifier 一并改写）后，跑**同一仪器**（`archguard analyze --sources <copy>/src` + `query --package-stats`）：

| 新包 | entities | 组成 |
|---|---|---|
| `semantic/graph/base` | **77** | graph-contract 32 + graph-store 45 |
| `semantic/graph/derive` | **105** | claim-residual 27 / history-query 34 / theme-identity 32 / status-assessment 12 |
| `semantic/graph/top` | **104** | agent-context 23 / graph-projection 25 / cockpit-contract 26 / decision-proposal 29 / string-array 1 |

⇒ 三个新包**全部仍在同一条 50-entity 下限之上**：该切法把**一个**被点名的包换成**三个**被点名的包。
要真正落到下限以下，只剩「每目录 ≤2 个文件」的 6–8 目录打包——那让计数变小而**一条 import 边都不变**，
正是硬规则 4 说的「为指标塑形」。所以第一条没有被跳过，是被**测量过并否决**。

### 2. 下限在本仓库的判别力（这是「留作一个域」的实测依据，不是措辞）

同一 scope（本 worktree 显式 scope `0db2cec0`，`--package-stats`）：

- **14 / 26 个包 ≥ 50 entities**，它们占 **1,879 / 2,099 = 89.5%** 的实体；
- `semantic/graph`（254）只是第 3 名，前两名 `core` 347 / `(root)` 325；
- `semantic/graph` = 12,043 行 / 254 实体 ≈ 47 行/实体 ⇒ 一个 ≤50 实体的 TS 目录上限约 **2,400 行**，
  一个 12k 行的域**无论怎么按职责切都至少要 5 个以上目录**；下限在此密度下不是缺陷信号。

### 3. 本 worktree 的实测读数（2026-12-29）

- `semantic/graph` = **254 entities / 10 files**；立案快照是 253/9，差值 1 = 兄弟任务
  `gap-routine-architecture-analysis-duplication-asstringarray-in-semantic-graph` 在立案之后落地的
  `string-array.ts`（1 entity）。立案体量已过期 1，按实测记。
- `semantic/graph/contract` = 32 entities / 1 file（独立包，不计入上条 —— 仪器不递归）。
- 文件级 import 图（用仓库唯一语句读取器 `extractImports` 逐条读出）：
  - base：`contract/graph-contract.ts`、`graph-store.ts`、`string-array.ts`
  - derive：`claim-residual.ts`、`history-query.ts`、`theme-identity.ts`、`status-assessment.ts`
  - top：`agent-context.ts`、`graph-projection.ts`、`cockpit-contract.ts`、`decision-proposal.ts`
  - 边全部指向上表的下方：**无 base→derive/top 边，无 derive→top 边**；同层边 2 条
    （`cockpit-contract → graph-projection`、`decision-proposal → agent-context`），**无环**。

- L_G archguard: cycles=0

  （`query --cycles --output-scope package`：evaluated=true, maxScc=1, cycles=[]，scope `0db2cec0`，
  本 worktree `packages/quay/src` 全量重分析）

复现（本 worktree 内）：
```
node /data/home/yale/work/archguard/dist/cli/index.js analyze --sources packages/quay/src --lang typescript \
  --format json --work-dir .archguard --no-cache
node /data/home/yale/work/archguard/dist/cli/index.js query --arch-dir .archguard --scope <scope> \
  --package-stats 3 --package-stats-sort-by entityCount --format json
node --test packages/quay/test/semantic-graph-layering.test.mjs
```

### 4. 落地物：把「forward DAG」这条主张做成可执行（否则这条裁决就是一段会被改写的散文）

`packages/quay/test/semantic-graph-layering.test.mjs`（8 arms）：
- **L1** 枚举双向：`semantic/graph/**/*.ts` 每个文件必须在层表里（未归类 ⇒ 点名），层表里每个文件必须存在
  （改名/搬走后层表过期 ⇒ 点名）。层表因此是**结构棘轮**：往域里加模块必须显式声明它属于哪一层。
- **L2** 层级方向：任何 intra-graph 相对 import 指向更高的层 ⇒ 点名（base←derive←top）。
- **L3** 文件级无环（同层 2-cycle 也红）——同层边合法，所以「层级顺序」与「无环」是两条独立读数。
- **arm 3 / 3b** 仪器失败是独立取值：零条 intra-graph 边、目录缺失 ⇒ `evaluated:false`，
  ⛔ 绝不与「0 violation」同形（硬规则 3b）。
- **arm 2b–2e** 反向控制：注入 base→top、derive→top、同层 2-cycle、未归类文件，逐个被点名。

### 5. 为什么这条守卫不是「凭空的机制」（硬规则 12 的发生率读数）

- 该主张此前**零覆盖**：`directory-cycle.test.mjs` 只看**目录**环（文件级 base←derive←top 可以在不闭合任何
  目录环的情况下长期腐烂），`import-graph-check` 只问 specifier 是否可解析。
- 「体量会自增而无人看见」**实际发生过 1 次**：`semantic/graph` 实体数 175 → 253（+78，来自 PEC-010/011/012，
  全部已 done），发生在前一次目录搬迁 `4fafa8377` 之后**一天内**；这就是本条残余的成因读数。

### 6. 验证读数（实跑，本 worktree）

- `node --test packages/quay/test/semantic-graph-layering.test.mjs` = **8 pass / 0 fail**
- 逐字相同的 scoped 门 `bash scripts/test.sh --for-task <本任务> --allow-thin` = **exit 0，86 pass / 0 fail**
  （新守卫在选中集内：`+ packages/quay/test/semantic-graph-layering.test.mjs`；选择率 1/11 ⇒ `--allow-thin`）
- `plugin/scripts/anti-drift-touches-check.ts --task <本任务> --merge-target develop` = **OK**（1 个实际文件，
  全部落在已声明的 11 条 Touches 内）
- `plugin/scripts/registry-bare-filename-scan.ts --check` = **PASS**（after=15，none in dead set）

## Residual Disposition
- `metric_family`: god-package
- `metric`: entities_per_directory（archguard size-only floor = 50）
- `scope_key`: `packages/quay/src/semantic/graph`
- `disposition`: accepted-residual
- `cap`: **254 entities / 10 files**（archguard scope `0db2cec0`, 2026-12-29；下次同名 scope 重新立案时按本行裁决，
  不重复搬目录）
- `basis`: 三分切法实测 base=77 / derive=105 / top=104，三者仍 ≥50；floor 在本仓库命中 14/26 包 / 89.5% 实体
- `reopen_if`: `semantic/graph` 出现**职责上真的可分**的切口（先给出该切口的目录环与实体读数），或本仓库把
  size-only floor 重新标定为 TS 相关量（当前 50 是语言无关常量）

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-graph-253-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798555092851`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/graph/graph-store.ts`
- `packages/quay/src/semantic/graph/graph-projection.ts`
- `packages/quay/src/semantic/graph/theme-identity.ts`
- `packages/quay/src/semantic/graph/agent-context.ts`
- `packages/quay/src/semantic/graph/history-query.ts`
- `packages/quay/src/semantic/graph/claim-residual.ts`
- `packages/quay/src/semantic/graph/cockpit-contract.ts`
- `packages/quay/src/semantic/graph/decision-proposal.ts`
- `packages/quay/src/semantic/graph/status-assessment.ts`
- `packages/quay/test/semantic-graph-layering.test.mjs`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-graph-253-entities.md`
