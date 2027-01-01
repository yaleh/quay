# PEC 主张图：Goal / Claim / Evidence / Residual（`quay-pec-claim-residual/v1`）

> **正本**：`packages/quay/src/semantic/graph/claim-residual.ts`（类型 + 判定函数）。本文件是它的人读版本。
> **本文件不是自证的**：`node scripts/analysis/pec-006-007-residual-decision.mjs --check` 的 `pec-006` 段
> 会跑真实切片（plantuml-js 报告 + 本仓任务文件）并把读数打印出来；`plugin/test/pec-claim-residual.test.mjs`
> 覆盖四类节点、正/反证据、0 关系与「候选不落任务」。图词汇本身仍只由
> `docs/references/pec-graph-contract.md` 定义（本文件只定义**四类之间**的边）。

## 0. 这份层要防止的三件事

| 反面 | 它长什么样 | 本层的拒绝方式 |
|---|---|---|
| **模型的 open item 直接变成 todo** | 报告里 11 条 `openItems` ⇒ 任务板上多出 11 个任务；没人做过决定 | 三个类型分离（`model_open_item` / `residual_candidate` / `task_todo`），`task_todo` 只能由**带决策的** proposal 构造 |
| **没判定立场被读成「支持」** | 一条「证据 A 与主张 B 有关、但报告没说支持还是反对」的边被渲染成支持 | 立场是闭合词表里的 `undetermined`；`supports` 只能由显式给出 |
| **0 关系被读成「没有这个字段」** | 「这个项目没有边」与「没人看过这个项目」共用同一个空值 | `relationCount` 恒在（含 0）+ `relations.state` 四值 + `coverage` |

## 1. 四类节点

| 类 | 节点 id | 必填 attrs | 含义 |
|---|---|---|---|
| `goal` | `goal:<goalId>` | `goalId` | 目标（本仓取任务 frontmatter 的 `goal_ac`，或 goal store） |
| `claim` | `claim:<stableId>` | `claimId` `text` | 主张：一个可被证伪的陈述（一条 AC、一段解读） |
| `evidence` | `evidence:<locator>` | `evidenceId` `summary` | 证据节点：**可被引用**的实体，自身带 `evidenceRefs` 指回可重读载体 |
| `residual` | `residual:<openItemId>` | `description` （+`status`） | 未闭合的差异：一个**仍未解决**的问题 |

**`evidence` 节点不是 `GraphEvidenceRef`**：ref 是指针（`task:PEC-002#Acceptance Criteria@L40-L44`），节点是
主张图里的实体（可被多条边引用、可被计数）。把两者合并会让「X 的证据」与「X 的文本在哪」变成同一个值，
而 PEC-007 必须分开数它们。

**节点的 `evidenceRefs` 与边的 `evidenceRefs` 不是一回事**：节点上的 ref 回答「这个实体凭什么存在」，
边上的 ref 回答「这条关系凭什么成立」。边的 ref **必须非空**（`RELATION_EVIDENCE_REQUIRED`）。

## 2. 边：唯一的判定器是 `CLAIM_EDGE_MATRIX`

```
claim    → goal      supports | opposes | qualifies
evidence → claim     supports | refutes  | undetermined
evidence → residual  supports | refutes  | undetermined
residual → claim     unresolved | partially_resolved
residual → goal      unresolved | partially_resolved
```

* 未列出的三元组一律拒绝（`CLAIM_EDGE_PAIR_ILLEGAL`）。典型拒绝：`evidence→goal supports`
  （证据直接支持目标等于跳过它支持的那条主张 —— 中间那一层正是要被检查的东西）。
* `CLAIM_EDGE_KINDS ⊆ GRAPH_RELATION_KINDS`、`CLAIM_ENTITY_CLASSES ⊆ GRAPH_NODE_KINDS`：检查器逐项比对，
  所以本层不可能凭空造出存储层会拒绝的词。
* 边的 `id` 由 `(kind, from, to)` **推导**（`<kind>:<from>-><to>`），不是调用方传的：同一断言重复出现时
  必须合并证据，而不是追加两行（这是 PEC-003 重复 ingest 幂等的契约侧前提）。
* 每条边必须带 `evidenceType`（`mechanical`/`model`/`proposed`）与**非空** `evidenceRefs`；ref 由 CONTRACT 的
  `validateEvidenceRef` 判定（本层不另立一套判据）。

## 3. 三个类型必须分开（`itemClass`）

```
model_open_item   →  residual_candidate   （自动：open item 进图，state 恒为 "candidate"）
residual_candidate →  task_proposal        （仅在给出 DecisionConfirmation 之后）
task_proposal     →  task_todo             （仅在真实任务被创建之后；PEC-012 执行）
```

`itemClass` 是**运行时**的判别字段，不是 TypeScript 注释：跨过 JSON 边界之后类型信息就没了，而
`proposalToTaskTodoRef()` 对 `itemClass !== "task_proposal"` 一律 `CLAIM_NOT_A_PROPOSAL` 拒绝 —— 也就是说，
「一个 model open item 变成了 todo」在本层**不可表示**。

### 3.1 residual 转任务：必须经过显式确认（由 PEC-012 执行）

本条是本层的硬约束，不只是文档约定：

1. `residualToTaskProposal(candidate, null)` ⇒ `CLAIM_NO_CONFIRMATION`；
2. 决策必须**点名**它覆盖的 residual：不点名 ⇒ `CLAIM_CONFIRMATION_INCOMPLETE`（「全部确认」正是本闸要挡的
   自动转换）；点的是别人 ⇒ `CLAIM_CONFIRMATION_WRONG_RESIDUAL`；
3. 决策自身要带证据引用（决策记录在哪），否则同样是 `CLAIM_CONFIRMATION_INCOMPLETE`；
4. 三条都满足才产出 `task_proposal`；**创建任务本身不在本层**，由 PEC-012 经任务 ABI 完成，并把
   `proposalId` 记进任务体以便回指。

检查器的 `pec-006:candidate-not-task` 臂对**真实报告的 11 条 open item** 做这件事：11 条候选、0 条无决策的
提案、1 条有决策的提案（正控制），并且存储里 `task:` 前缀节点数为 **0**。

## 4. 读数：0 关系是一个读数，不是一个缺字段

`readClaimLayer(store)` 恒返回：

```ts
{
  schema: "quay-pec-claim-residual/v1",
  graphId, workspaceScope,
  nodeCounts: { goal, claim, evidence, residual },   // 四类恒在，0 也是读数
  relationCount: number,                             // 恒在，0 表示「判过了，没有边」
  relations: { state: "evaluated"|"missing"|"unknown"|"out-of-coverage", relations: [], reason },
  coverage: { state, scope, includedSources, excludedSources, note },
  edgeCountsByKind: { supports: 0, opposes: 0, ... }, // 每个 kind 一个键，0 也列出
  edgesWithoutEvidence: number,                      // 计数不变式，健康值 0
  contractInvalidEdges: number,                      // 由 CONTRACT 校验器判，本层不另判
}
```

`relations.state` 的四值让两种「没有边」不再同形：
* **`evaluated` + `[]`** —— 这个 store 里**确实**有 claim-layer 源（watermark 存在），判定结果是零条边；
* **`unknown`** —— 这个 store 里没有任何 claim-layer 源，零条边是「没看过」，不是「判过了没有」。

### 4.1 真实切片读数（2026-12-28，`--check` 的 `pec-006:live-sample` 臂）

```
report=run-20261227T232252Z-a03121  goals=1 claims=12 evidence=22 residuals=11
openItems=11  relations=28  (undetermined=17 unresolved=11)
taskFile=tasks/PEC-006.md claims=4   taskNodes=0
```

* `goals=1` 来自真实任务文件 `tasks/PEC-006.md` 的 `goal_ac: AC-1091`；报告本身**没有 goal 层**，所以它贡献
  `goals=0` —— 并且这个 0 会出现在 `absentClasses` 里说明原因（不是悄悄省略）。
* `residuals=11` 就是报告真实的 11 条 `openItems`；它们全部停在 `candidate`，`taskNodes=0`。
* `undetermined=17` 全部是「报告引用了某段落作为其解读的依据，但没有说明立场」的边：**宁可记未判定，也不
  替来源下判断**。

### 4.2 0 关系项目（`pec-006:zero-relations` 臂）

真实任务文件 `tasks/PEC-006.md` 切片：`claimNodes=4 goalNodes=1 relationCount=0 state=evaluated coverage=full`。
任务文件**只声明**它的 AC 与 goal，**不声明**「这条 AC 支持那个 goal」——那是一个推断，所以
`linkClaimsToGoal()` 是另一次**显式**调用（默认 `evidenceType: "model"`），调用后同一个切片读出 4 条边
（正控制：计数能离开 0，否则「读到 0」可能只是适配器从不产生边的假象）。

## 5. 与下游的分工

| 层 | 负责 | 不负责 |
|---|---|---|
| PEC-002 `graph-contract.ts` | 节点/边/证据的**词汇与校验** | 四类之间哪条边合法 |
| PEC-003 `graph-store.ts` | 落盘、幂等 ingest、dirty 台账 | 任何立场判断 |
| **PEC-006 `claim-residual.ts`（本文件）** | 四类、边矩阵、候选≠任务、读数 | 主张是否为真；评估；创建任务 |
| PEC-007 `status-assessment.ts` | `done` / `accepted` / `open` / `blocked` / `unknown` 评估（只读） | 关闭 residual；改任务状态 |
| PEC-012 | 把 proposal 变成**真实任务**（经任务 ABI） | 绕过 §3.1 的确认 |
