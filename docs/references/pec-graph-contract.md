# PEC 语义图契约（`quay-pec-graph/v1`）

> **正本**：`packages/quay/src/semantic/graph/contract/graph-contract.ts`（类型 + 运行时校验器）。本文件是它的人读版本。
> **本文件不是自证的**：`scripts/analysis/pec-002-graph-contract.mjs --check` 会机械比对两侧 ——
> 每个枚举成员必须在这里出现、错误码表必须与 `CONTRACT_ERROR_CODES` **双向**一致、下面每一个
> fenced sample 都会被**真实校验器**跑一遍（标注为合法的必须通过，标注为非法的必须报出指定错误码）、
> 第 8 节的消费方符号表必须逐个是模块的真实导出。因此本文件的任何漂移都会让 `--check` 变红。
> 这是 ADR-004 的要求：散文会被改写掉，可重读的断言不会。

## 0. 这份契约要防止的三件事

| 反面 | 现实来源 | 本契约的拒绝方式 |
|---|---|---|
| **把「字段不存在」读成「数量为零」** | plantuml-js 真实报告 `run-20261227T232252Z-a03121/report.json`：`themes`/`developments`/`openItems` 都在，**没有任何 `relations` 键**；驾驶舱原型却记为「0 条 relations」 | `relations` 是必填对象；整块缺失 ⇒ `RELATIONS_OMITTED`。零关系只能写成 `state: evaluated` + `relations: []` |
| **把「没判定」压成 `false`** | 布尔字段只能表达两态；`false` 会同时被读成「判定为无」与「无法判定」 | 所有状态位都是**闭合字符串枚举**；任何状态下传 `false` ⇒ `BOOLEAN_STATE_NOT_ALLOWED`（`verdictOf()` 是唯一判定入口） |
| **没有可重读证据的关系** | 抽取产物里一条「A 影响 B」若不能指回具体段落与哈希，事后无法证伪 | `evidenceRefs` 必须非空；每个引用必须带 `excerptHash` 与**由字段推导出的** `locator` |

## 1. 文档形状

```ts
GraphDocument {
  contractVersion: "quay-pec-graph/v1"   // 与 GRAPH_CONTRACT_VERSION 同一字面量
  graphId: string                        // 图标识；跨重启稳定（PEC-003 读回时用它比对）
  workspaceScope: string                 // 哪个工作区
  createdAt: string                      // 生成时刻，必为毫秒 ISO-8601 UTC（我们自己产生的量）
  sourceFingerprint: string               // "sha256:<64 hex>" 或 "unfingerprinted:<理由>"
  coverage: Coverage                     // 本次到底覆盖了什么
  unknown: UnknownRecord                 // 本次显式承认不知道什么
  nodes: GraphNode[]
  relations: RelationReading             // 必填；见第 3 节
}
```

**为什么 `createdAt` 不需要 `datePrecision`**：它是**生成**的时刻，精度由我们决定，恒为毫秒。
`datePrecision` 只用于**观测到**的时刻（任务状态事件、提交、会话记录）——那些量的精度不是我们能定的。

`sourceFingerprint` 的空串**不是**「没有指纹」的合法写法。合法写法是 `unfingerprinted:<理由>`；
空串 ⇒ `SOURCE_FINGERPRINT_INVALID`。理由与第 0 节同构：**缺失必须有名字**。

### 1.1 节点

```ts
GraphNode {
  id: string                 // 自然键 "<kind>:<稳定键>"，前缀必须等于 kind
  kind: NodeKind             // 第 2 节的闭合集
  label: string
  attrs: Record<string, …>   // 按 kind 的必填键，见 NODE_ATTR_REQUIREMENTS
  evidenceRefs: GraphEvidenceRef[]
  temporal: NodeTemporal
}
```

`id` 的 kind 前缀是**强制的**（不匹配 ⇒ `NODE_ID_KIND_MISMATCH`）：这样 PEC-003 只靠 `id` 就能去重，
不必再维护第二张「id → 类型」表。各 kind 的 `attrs` 必填键：

| kind | 必填 attrs | 说明 |
|---|---|---|
| `task` | `title` `status` | 任务的状态词取自 quay 生命周期（`done`/`ready`/…） |
| `commit` | `sha` | |
| `session` | `sessionId` | |
| `report-section` | `reportRunId` `section` | 报告内的一节 |
| `theme` | `key` `title` | `key` 是 PEC-004 主题身份的前身 |
| `goal` | `goalId` | |
| `claim` | `claimId` `text` | |
| `evidence` | `evidenceId` `summary` | 一条**证据节点**（不是 `GraphEvidenceRef`：ref 是指向可重读载体的指针，evidence 节点是主张图里可被引用的实体；PEC-006 起用，见 `docs/references/pec-claim-residual.md`） |
| `residual` | `description` | |

### 1.2 关系

```ts
GraphRelation {
  id: string                 // 自然键 "<kind>:<from>-><to>"（即去重键）
  kind: RelationKind
  from: string; to: string   // 端点必须出现在 nodes 中
  evidenceType: EvidenceType
  evidenceRefs: GraphEvidenceRef[]  // 必须非空
  assertedAt: string
  datePrecision: DatePrecision
  note: string | null
}
```

**同一 `(kind, from, to)` 只能有一行**：重复断言必须**合并**（并集 `evidenceRefs`，`assertedAt` 取最早），
不是追加第二行（重复 ⇒ `DUPLICATE_RELATION_ID`）。这是 PEC-003「重复 ingest 计数不翻倍」的契约侧前提。

`evidenceType` 是整个契约里最吃重的一个字段，它决定这条边**能不能被当事实渲染**：

| 取值 | 含义 | 消费方必须怎么用 |
|---|---|---|
| `mechanical` | 由机械读到的事实推出（如 `developments[].themeId` ⇒ `belongs_to`） | 可重算、可信任，`relationAssertionLevel()` 返回 `mechanical-fact` |
| `model` | 模型推断 | 必须与原抽取一起展示；`model-inference`，**不得**与 mechanical 并列计数 |
| `proposed` | 假设 / 提案 | 只能是 `proposal`；PEC-007 的正反证据、PEC-008 的投影都必须能把它筛掉 |

## 2. 枚举（全部闭合；未列出的取值一律拒绝）

**节点类别** `GRAPH_NODE_KINDS`：
`task` · `commit` · `session` · `report-section` · `theme` · `goal` · `claim` · `evidence` · `residual`

**关系类别** `GRAPH_RELATION_KINDS`：
`derived_from` · `evidenced_by` · `belongs_to` · `relates_to` · `supersedes` · `blocks` ·
`supports` · `opposes` · `qualifies` · `refutes` · `undetermined` · `unresolved` · `partially_resolved`

后七个是 PEC-006 的主张图词表，它们**为什么是 kind 而不是 `note` 里的散文**：PEC-007/PEC-008 必须能
按立场筛（「把反对这个 goal 的证据给我」），写在散文里的立场没有人能查询。其中 `undetermined` 最吃重：
「这条边存在、但立场没有被判定」是一个真实状态，它绝不能写成 `supports`（那是替别人下判断 —— 3b）。
**合法的 (from 类, to 类, kind) 三元组不在这里穷举，唯一的判定器是
`packages/quay/src/semantic/graph/claim-residual.ts` 的 `CLAIM_EDGE_MATRIX`**（检查器会比对矩阵与上面两个闭合集）。

> **新增闭合枚举成员不升版本号（PEC-006, 2026-12-28 细化）**：版本号防的是**静默误读**。往闭合枚举里
> 加成员造不成静默误读 —— 旧读者碰到新值会**大声拒绝**（`UNKNOWN_NODE_KIND` / `UNKNOWN_RELATION_KIND`；
> 存储层读回时逐行校验，所以那样的文件读成 `unreadable`，绝不读成「忽略了一条边」的图）。升版本反而
> **保证**了坏结果：所有 v1 落盘 store 变成 `contract-mismatch`。所以：**含义变更与删除才升版本，闭合枚举
> 的追加成员不升**。

**证据强度** `EVIDENCE_TYPES`：`mechanical` · `model` · `proposed`

**证据载体** `EVIDENCE_KINDS`：
`task-section` · `git-commit` · `session-message` · `report-section` · `file` · `gate-event`

**日期精度** `DATE_PRECISIONS`：`millisecond` · `second` · `minute` · `hour` · `day` · `unknown`

**时间来源** `TIME_SOURCES**：
`status-event` · `git-commit` · `session-transcript` · `file-mtime` · `declared` · `unknown`

**关系读数状态** `RELATION_STATES`：`evaluated` · `missing` · `unknown` · `out-of-coverage`

**覆盖状态** `COVERAGE_STATES`：`full` · `partial` · `none` · `unknown`

**未知台账状态** `UNKNOWN_STATES`：`none-recorded` · `recorded` · `not-evaluated`

**通用判定词** `VERDICTS`：`present` · `absent` · `unknown` · `not-evaluated`

> `absent` 是**判定为无**，`unknown` 是**未判定**。`false` 表达不了这个差别，所以本契约里没有任何
> 状态位接受布尔值。

## 3. 关系读数：四个取值，零关系必须显式

```ts
RelationReading { state: RelationState; relations: GraphRelation[]; reason: string | null }
```

| state | 含义 | 约束 |
|---|---|---|
| `evaluated` | 覆盖范围内**判过了**；`relations` 可以为空，**空数组即「判定为零」** | `reason` 必须为 `null` |
| `missing` | 来源**根本没有关系层**（字段不存在） | `relations` 必须为 `[]`，`reason` 必须非空 |
| `unknown` | 尝试过判定，判不出来 | 同上 |
| `out-of-coverage` | 声明的覆盖范围排除了这个问题 | 同上 |

四条生成器是**唯一**合法的「没有关系」写法：`evaluatedZeroRelations()` / `missingRelations(reason)` /
`unknownRelations(reason)` / `outOfCoverageRelations(reason)`。手写 `[]`（缺 `state`）与手写 `false`
分别撞 `RELATIONS_OMITTED` 与 `BOOLEAN_STATE_NOT_ALLOWED`。

**为什么 `missing` 必须与 `evaluated`+`[]` 分开**：见第 7 节的真实样本 —— 那份报告没有关系层，
把它记成 0 关系是**来源没做过的推断**；记成 `missing` 才是诚实的读数。

### 3.1 证据引用

`evidenceRefs` 的每一项都必须能被**重新读到**：

```ts
GraphEvidenceRef {
  kind: EvidenceKind
  locator: string          // 由该 kind 的必填字段推导，校验器会重推并比对
  excerptHash: string      // "sha256:<64 hex>"，必填
  …该 kind 的必填字段
}
```

⛔ 名字带 `Graph` 前缀是**所有权声明**，不是风格：`semantic/domain-history/contract.ts` 里另有一个字段集不相交的 `EvidenceRef`
（`{evidenceId, locator: EvidenceLocator, spans, observedAt}`）。两个 sibling 子包导出同名顶层类型时，编译器不会报错
（谁也不 import 对方的副本），而 `import type { EvidenceRef }` 会**按读者打开的是哪个包**绑定到不同契约。
两个子包之间「同名顶层导出 = 0」由 `plugin/scripts/semantic-cross-package-name-collision-check.ts` 判定。

各 kind 的 `locator` 推导式（`EVIDENCE_LOCATOR_SPECS`）：

| kind | 必填字段 | locator 形如 |
|---|---|---|
| `task-section` | `taskId` `section` `startLine` `endLine` | `task:<taskId>#<section>@L<startLine>-L<endLine>` |
| `git-commit` | `commit` | `git:<commit>` |
| `session-message` | `sessionId` `messageId` | `session:<sessionId>#<messageId>` |
| `report-section` | `reportRunId` `section` | `report:<reportRunId>#<section>` |
| `file` | `path` | `file:<path>` |
| `gate-event` | `taskId` `eventId` | `gate:<eventId>@<taskId>` |

`locator` 与自己的字段不一致 ⇒ `EVIDENCE_LOCATOR_MISMATCH`。理由：一个既能自由填写又与字段并存的
定位串，是同一个事实的第二份表述，第一次写错就永久分叉。

## 4. `datePrecision`：不许发明精度

观测到的时刻必须携带**它实际有的**精度：

| 字面量 | 精度 | 载体 |
|---|---|---|
| `2026-12-23T11:27:55.058Z` | `millisecond` | 任务状态事件、会话记录 |
| `2026-12-23T11:27:55Z` | `second` | git 提交时间 |
| `2026-12-23T11:27Z` | `minute` | |
| `2026-12-23T11Z` | `hour` | |
| `2026-12-23` | `day` | 只写日期的 frontmatter |

规则（`PRECISION_RANK`）：

- **声明精度高于字面量实际精度 ⇒ `PRECISION_MISMATCH`**（`2026-12-23` 标成 `millisecond` 就是发明精度）。
- 声明精度**低于**实际精度是允许的（少声称不是撒谎）。
- `datePrecision: unknown` 时 `at` 必须是 `null`，且 `reason` 必须非空
  （`TEMPORAL_UNKNOWN_REASON_REQUIRED`）。**`1970-01-01`、空串、`0` 都不是「未知」**。
- 只接受 `Z` 结尾的 UTC 与裸 `YYYY-MM-DD`。带偏移量的字面量会让同一时刻有两种写法、字符串比较却不等，
  PEC-003 会把它当两个事件。

## 5. `coverage` 与 `unknown`

```ts
Coverage { state: CoverageState; scope: string; includedSources: string[]; excludedSources: string[]; note: string | null }
```

- `full` 但 `excludedSources` 非空 ⇒ `COVERAGE_FULL_WITH_EXCLUSIONS`（典型的覆盖范围谎报）。
- `partial` 却不写排除项 ⇒ `COVERAGE_PARTIAL_WITHOUT_EXCLUSIONS`。
- `none` 不能有 `includedSources`；`unknown` 必须在 `note` 里写清没能确定什么。

```ts
UnknownRecord { state: UnknownState; items: UnknownItem[]; note: string | null }
UnknownItem   { aspect: string; reason: string; affectedNodeIds: string[] }
```

`none-recorded`（**查过，没有未知**）与 `not-evaluated`（**没查**）是两个取值，不是同一个东西。
`recorded` 必须至少有一条 item，且 item 指向的节点必须真实存在。

## 6. 合法样例

最小但完整的一张图：一个主题 + 一个任务，**关系判定为零并显式写出**。

```json contract-sample:valid
{
  "contractVersion": "quay-pec-graph/v1",
  "graphId": "graph:plantuml-zero",
  "workspaceScope": "workspace:plantuml-js",
  "createdAt": "2026-12-28T00:00:00.000Z",
  "sourceFingerprint": "sha256:7aecacd6fc96af4da76be3e490bd172a1e42adc1d08ae8b54f8a6efc5ac5a50f",
  "coverage": { "state": "full", "scope": "run-20261227T232252Z-a03121", "includedSources": ["report.json"], "excludedSources": [], "note": null },
  "unknown": { "state": "none-recorded", "items": [], "note": null },
  "nodes": [
    {
      "id": "theme:theme-ae0fffd19f8a",
      "kind": "theme",
      "label": "architecture-analysis-duplication-consolidation",
      "attrs": { "key": "architecture-analysis-duplication-consolidation", "title": "Routine-filed architecture-analysis duplication findings resolved by single-source extraction" },
      "evidenceRefs": [],
      "temporal": { "at": "2026-12-23T11:27:55.058Z", "datePrecision": "millisecond", "timeSource": "status-event", "reason": null }
    },
    {
      "id": "task:gap-routine-architecture-analysis-dup-chrome-helper-triplicated",
      "kind": "task",
      "label": "gap-routine-architecture-analysis-dup-chrome-helper-triplicated",
      "attrs": { "title": "architecture-analysis dup-finding: chrome helper triplicated", "status": "done" },
      "evidenceRefs": [],
      "temporal": { "at": "2026-12-23", "datePrecision": "day", "timeSource": "declared", "reason": null }
    }
  ],
  "relations": { "state": "evaluated", "relations": [], "reason": null }
}
```

## 7. 真实 plantuml-js 样本：为什么「0 关系」必须显式

真实来源（**只读**，本任务不改它）：

| 量 | 读数 |
|---|---|
| 路径 | `/home/yale/work/plantuml-js/.quay/task-history-reports/run-20261227T232252Z-a03121/report.json` |
| `snapshotHash` | `sha256:7aecacd6fc96af4da76be3e490bd172a1e42adc1d08ae8b54f8a6efc5ac5a50f` |
| `generatedAt` | `2026-12-27T23:22:52.841Z` |
| `themes` | 2 |
| `developments` | 8 |
| `taskSemantics` | 8 |
| `openItems` | 11 |
| `relations` 键 | **不存在** |
| `determinism` 自述 | mechanical 冻结、semantic 依赖模型、可字节级重放 |

驾驶舱原型把这份报告记成「0 条 relations」。但报告**没有关系层**，所以那是原型做的推断，
不是报告给的事实。契约把两者分成两个 fixture，并且**必须不同**：

- `plantuml-declared-relations-omitted` → `{ state: "missing", relations: [], reason: "report.json carries no relations key at all" }`
- `plantuml-zero-relations-explicit` → `{ state: "evaluated", relations: [], reason: null }`

第三类读数是报告**机械蕴含**的边：`developments[].themeId` ⇒ `task belongs_to theme`，
`evidenceType: mechanical`，证据就是那一条真实 `evidenceRef`
（`section-requested-action`，L34–35，`sha256:cf10cbd0…`）。这条边进 `plantuml-typed-relations` fixture。

另一条真实约束：Task History 报告的形态是**没有 per-item 时间戳**的（PEC-001 审计：
`report-ui.ts` 的 `timeSource: "report.frozenAt"` + `perItemTimestamps: false`）。因此
`report-section` 节点的 `temporal` 只能是 `datePrecision: unknown` 且 `reason` 写明这一点 ——
它的「未知」是**测出来的**，不是没实现。

`--check` 的 `live-sample` 臂会在本机重读上面这份文件，核对这 6 个读数与真实 `excerptHash`；
读不到（别的机器没有该工作区）⇒ **`not-evaluated`（exit 3）**，绝不降级成「报告没有关系」。

## 8. 消费方：PEC-003 及之后

PEC-003 的 `graph-store.ts` 只依赖本契约，**不重新定义图字段**。可依赖的运行时符号：

```text contract-consumer-symbols
GRAPH_CONTRACT_VERSION
GRAPH_NODE_KINDS
GRAPH_RELATION_KINDS
EVIDENCE_TYPES
EVIDENCE_KINDS
DATE_PRECISIONS
TIME_SOURCES
RELATION_STATES
COVERAGE_STATES
UNKNOWN_STATES
VERDICTS
CONTRACT_ERROR_CODES
NODE_ATTR_REQUIREMENTS
EVIDENCE_LOCATOR_SPECS
validateGraphDocument
parseGraphDocument
createGraphDocument
validateGraphNode
validateGraphRelation
validateEvidenceRef
validateNodeTemporal
evaluatedZeroRelations
missingRelations
unknownRelations
outOfCoverageRelations
relationAssertionLevel
locatorFor
precisionOfDateLiteral
verdictOf
describeContract
```

约定：

- **持久化**：整份 `GraphDocument` 序列化即存储单元；读回走 `parseGraphDocument`（不合法 ⇒ 带错误码拒绝，
  不得静默当成空图）。`graphId` + `contractVersion` 是跨重启同一性判据。
- **增量**：节点用 `validateGraphNode`、关系用 `validateGraphRelation` 逐条校验，不必整篇重验。
- **版本**：`contractVersion` 只由 `GRAPH_CONTRACT_VERSION` 产生；`createGraphDocument` 负责盖章。
- **无外部图数据库**：契约只描述内存/文件里的纯 JSON 形状，没有任何存储后端假设。

`--check` 的 `consumer-pec003` 臂现在（PEC-003 之前）就证明三件事：①上面 22 个符号全部是真实导出；
②序列化 → `parseGraphDocument` → 校验的往返不丢 `graphId`/`contractVersion`/节点/关系/证据；
③**仓库内除本契约外没有任何模块重新声明这些字段或枚举**（按位置判定，注释不算）。
第 ③ 条在 `graph-store.ts` 落地后仍然生效 —— 它一旦另立一套 `NodeKind`，这个臂立刻变红。

### 8.1 持久化落地：store 路径、写入与迁移规则（PEC-003）

契约只说形状，不说位置；位置与迁移规则在这里定，且只有一处定义
（`packages/quay/src/semantic/graph/graph-store.ts` 的 `GRAPH_STORE_LAYOUT` / `STORE_MIGRATIONS`，
本节的数字与路径由 `scripts/analysis/pec-003-005-graph-history.mjs` 的 `pec-003:surface` /
`pec-003:restart` / `pec-003:corruption` 三个臂**实际跑出来**，不是抄写）。

- **路径**：`<workspaceRoot>/.quay/semantic-graph/graph-store.json`（单文件；`storeFileFor(root)` 是唯一入口，
  调用方不得自行拼路径）。单文件是为了「一次 `git`/`scp` 搬走整张图」，且写入是**原子**的
  （先写 `*.tmp-<pid>-<rand>` 再 `rename`）：崩溃只会留下**上一份完整文件**，不会留下「看起来更小的图」。
- **文件形状**：`{ storeSchemaVersion, contractVersion, graphId, workspaceScope, createdAt, updatedAt,
  nodes, relations, watermarks, dirty, failures, ingests }`。`nodes`/`relations` 是**以自然键为 key 的 map**
  （`node.id` / `"<kind>:<from>-><to>"`），所以去重规则就是 key 本身，不存在第二张需要同步的表。
- **迁移规则**：`storeSchemaVersion` 用 `quay-pec-graph-store/vN`，当前是 `quay-pec-graph-store/v1`。
  读到一个不是当前版本的 store 时，按 `STORE_MIGRATIONS` 里 `from→to` 的链逐级升级；**链断了就 `unsupported-version`（不是 `absent`、不是空图）**，
  且拒绝原因里带上传入版本号。`contractVersion` 与 `GRAPH_CONTRACT_VERSION` 不符则 `contract-mismatch` ——
  两者是**不同的拒绝态**，因为「文件形状变了」与「图词汇变了」需要两种修法。
  ⚠️ **诚实状态**：v1 是首个形状，`STORE_MIGRATIONS` 当前**是空的**，即本仓库从未在生产上执行过一次迁移。
  机制由注入的迁移证明可执行（测试与 `pec-003:corruption` 臂各注入一次并断言 `migratedFrom`），
  那只证明「能跑」，不证明「跑过」。
- **读不懂 = 未评估**：`readGraphStore` 返回五态 `ok|absent|unreadable|unsupported-version|contract-mismatch`，
  只有 `ok` 带 store；`snapshotDocument` 对非 `ok` 的 reading 一律返回 `not-evaluated`。损坏的 store
  **不修、不丢坏行**：每个存量 node/relation 都用契约自己的 `validateGraphNode`/`validateGraphRelation`
  重判一遍，任何一条不合格 ⇒ 整份 `unreadable`（丢掉坏行后的「较小图」正是本任务要防的假空图）。
- **增量与脏**：`watermarks[sourceKey]` 记录该源的 `sourceFingerprint`、`sliceHash`、它**贡献**的
  `nodeIds`/`relationIds`、coverage 范围与未完成项。重复 ingest 幂等由两条独立机制保证：
  ①指纹相同且无脏 ⇒ `unchanged`（连派生都不做）；②指纹变了但内容相同 ⇒ 按自然键**合并**
  （证据取并集、`assertedAt` 取最早、`evidenceType` 只升不降）。失败/源缺席/内容不完整
  只写 `dirty` 与 `failures`，**不动 nodes/relations**，下次可重试。
- **无外部图数据库**：store 只用 `node:fs` 读写一个 JSON 文件；`pec-003:no-external-backend` 臂按位置
  扫描 import 与后端标识符（0 命中）。**import 边界按「解析后的落点」判，不按说明符字面量判**（硬规则
  4b：字面量 allowlist 编码的是写它那天的目录布局，模块一搬家就把仓内 kernel/semantic 邻居误判成外部后端
  ——`4fafa8377` 即如此）：`node:*` 是内建；裸说明符 = 包 = 仓外依赖；相对/绝对说明符必须解析到 repo 根
  之内、不含 `node_modules` 段、且盘上存在。等效判据对「移动导入文件」不敏感。

### 8.2 历史快照与时间查询（PEC-005）

`packages/quay/src/semantic/graph/history-query.ts`（schema `quay-pec-history-query/v1`）回答驾驶舱那个问题：
**在某个观察时刻，系统当时知道什么、不知道什么。** 它只读 PEC-003 的 store 文件，不引入第二个时钟源。

#### 8.2.1 三个必须分开的东西

| 概念 | 含义 | 载体 | 用在什么查询上 |
|---|---|---|---|
| **事件时间**（event time） | 这一行描述的事情**什么时候发生** | 行自己的 `temporal.at` / `assertedAt` + `datePrecision` | `from`/`to` 默认在这一时钟上（`clock: "event"`） |
| **观察时间**（observed time） | 系统**什么时候才知道**这一行 | ingest journal 里写下它的那条记录的 `at` | `asOf` 只在这个时钟上；`clock: "observed"` 时 `from`/`to` 也可用它 |
| **日期精度**（datePrecision） | 这个时间声称有多宽 | 见 §4 | 决定一行能否被放进某个窗口 |

两者**不是一回事**：上周做完的任务可能今天才被 ingest。混用会产生一个自信但错误的答案，所以
`from`/`to` 必须显式指定作用在哪个时钟上（`clock`），`asOf` 永远指观察时间。

#### 8.2.2 精度即宽度：`undecided-precision`

`day` 精度的行表示**一整天**，不是那一天零点。所以 `PRECISION_INTERVAL_MS` 给每个精度一个宽度
（`millisecond`=1ms … `day`=86400000ms），`unknown` 的宽度是 `null` —— 没有宽度就没有位置，也就无法被放进任何窗口。

放进窗口的判定因此是三值的：

- 区间**完全落在**窗口内 ⇒ 在结果里（`in-range`）；
- 区间与窗口**完全不相交** ⇒ 排除（`out-of-range`）；
- 区间**跨过窗口边界** ⇒ `undecided-precision`：按它自己的精度确实说不清在哪一侧，**不许替它选一边**。

#### 8.2.3 结果里「没回来的行」有六种，不是一个 `false`

`HISTORY_ROW_STATES`（闭合集）：

| 词 | 含义 |
|---|---|
| `in-range` | 在结果里（唯一的「在」） |
| `out-of-range` | 判过了：时间落在窗口外 |
| `undecided-precision` | 窗口边界落在它自己的精度区间内 —— 判不了，不是「不在」 |
| `unknown-time` | 从来没有记录到时刻（见 `unknown` 台账） |
| `unobserved` | 在 `asOf` 时刻还不存在，或在那之前已被撤回 |
| `body-not-retained` | 快照知道这个 id、它当时存在，但**正文已被后来的 ingest 剪掉** |
| `filtered-by-theme` | 不在所请求主题的作用域内 |
| `filtered-by-kind` | 不是所请求的节点/关系类别 |

查询结果本身的 `state` 也是三值：`ok`、`refused`（查询本身不合法/不可满足，带 `HISTORY_REFUSAL_CODES` 里的码）、
`not-evaluated`（store 读不出来）。**`refused` 与 `ok`+空结果不是同一件事。**

#### 8.2.4 `unknown` 台账：无时间的行不会被编一个日期

没有任何时刻的行**不会**被赋一个日期：不读文件 mtime、不读当前时钟、不借文档的 `createdAt`
（`pec-005:unknown-not-fabricated` 臂按位置扫描源文件，`Date.now` / `new Date()` / `mtime` / `birthtime` 零命中）。
它们进入 `unknown` 台账，每条带 `aspect` 与 `reason`：`event-time`（这行从来没有时刻）与
`observed-time`（没有任何保留的 ingest 记录写过这行）是**两种不同的缺席、两种不同的修法**。

`includeUnknown`（默认 `false`）只决定这些行**是否也列进 `rows`**，从不改变台账本身 ——
开或关，未知的行数都是同一个事实。

#### 8.2.5 快照引用，不复制整图（`bodyBasis`）

快照 = `{ graphVersion, cutoff, journal prefix }`，prefix 里每条只带那次 ingest 写下/剪掉的**行 id**，
没有任何 label / `attrs` / evidence ref。因此：一万行的图和十行的图，快照一样便宜；后来的 ingest
**改不动**更早的快照（prefix 只按时间取，`snapshotId` 只哈希 prefix）。

代价必须写在脸上，而不是藏起来：正文不复制 ⇒ 每次查询结果都带 `bodyBasis: "current-store"`，
即**集合是 as-of 的，文本是当前的**；被后来 ingest 剪掉正文的行报 `body-not-retained`，不会被复活，也不会悄悄消失。
每行还带 `observedAt` / `lastObservedAt`，读者能看出这行的正文可能晚于 `asOf`。

#### 8.2.6 结果必带的三样东西

每次查询（含空结果）都返回：

- **`coverage`**：`state` ∈ `full|partial|none|unknown` + `scope` + `includedSources`/`excludedSources` + `note`；
  有任何未知/未决/未标注的行，或 journal 已到上限，就**不是** `full`。
- **`excluded`**：每一行没回来的行 + 它被哪个 row state 挡住的理由（超过 `MAX_HISTORY_ROWS` 时另行报告截断，
  不静默截短）。
- **`datePrecision`**：按精度的行数直方图，节点与关系分开 —— 它的和必须等于返回的行数。

查询字段（`asOf` / `from` / `to` / `clock` / `themeId` / `relationKind` / `nodeKind` / `includeUnknown`）之外
的任何键都会被**拒绝**（`QUERY_UNKNOWN_FIELD`）：把拼错的过滤键当成「没有这个过滤」会返回调用方没要的行。

#### 8.2.7 读法与臂

```bash
node --experimental-strip-types scripts/analysis/pec-003-005-graph-history.mjs --check --segment pec-005
scripts/test.sh plugin/test/pec-history-query.test.mjs       # as-of / 范围 / unknown / 重放一致性
```

模块本身没有 CLI 入口（只是导出面）；读盘入口 `queryHistoryFromRoot(root, query)` 复用
`graph-store.ts` 的 `readGraphStore`，读不出来时返回 `not-evaluated` 而不是空结果。

`pec-005` 段 11 条臂：`surface` / `as-of-replay` / `unknown-not-fabricated` / `range-theme-kind` /
`precision-boundary` / `new-events` / `reference-not-copy` / `no-external-backend` / `self-bite` /
`doc-alignment` / `live-sample`。

## 9. 非法样例

四个样本，每个都会被真实校验器跑一遍并**必须**报出指定错误码。

**(a) 整块 `relations` 缺失** —— 最危险的一种：省略被读成「零关系」。

```json contract-sample:illegal:RELATIONS_OMITTED
{
  "contractVersion": "quay-pec-graph/v1",
  "graphId": "graph:defect-omitted",
  "workspaceScope": "workspace:plantuml-js",
  "createdAt": "2026-12-28T00:00:00.000Z",
  "sourceFingerprint": "sha256:7aecacd6fc96af4da76be3e490bd172a1e42adc1d08ae8b54f8a6efc5ac5a50f",
  "coverage": { "state": "full", "scope": "run-20261227T232252Z-a03121", "includedSources": ["report.json"], "excludedSources": [], "note": null },
  "unknown": { "state": "none-recorded", "items": [], "note": null },
  "nodes": []
}
```

**(b) 未注册的节点类别**

```json contract-sample:illegal:UNKNOWN_NODE_KIND
{
  "contractVersion": "quay-pec-graph/v1",
  "graphId": "graph:defect-node-kind",
  "workspaceScope": "workspace:plantuml-js",
  "createdAt": "2026-12-28T00:00:00.000Z",
  "sourceFingerprint": "sha256:7aecacd6fc96af4da76be3e490bd172a1e42adc1d08ae8b54f8a6efc5ac5a50f",
  "coverage": { "state": "full", "scope": "run-20261227T232252Z-a03121", "includedSources": ["report.json"], "excludedSources": [], "note": null },
  "unknown": { "state": "none-recorded", "items": [], "note": null },
  "nodes": [
    {
      "id": "concept:whatever",
      "kind": "concept",
      "label": "a category nobody declared",
      "attrs": {},
      "evidenceRefs": [],
      "temporal": { "at": null, "datePrecision": "unknown", "timeSource": "unknown", "reason": "no carrier" }
    }
  ],
  "relations": { "state": "evaluated", "relations": [], "reason": null }
}
```

**(c) 关系没有证据**

```json contract-sample:illegal:RELATION_EVIDENCE_REQUIRED
{
  "contractVersion": "quay-pec-graph/v1",
  "graphId": "graph:defect-no-evidence",
  "workspaceScope": "workspace:plantuml-js",
  "createdAt": "2026-12-28T00:00:00.000Z",
  "sourceFingerprint": "sha256:7aecacd6fc96af4da76be3e490bd172a1e42adc1d08ae8b54f8a6efc5ac5a50f",
  "coverage": { "state": "full", "scope": "run-20261227T232252Z-a03121", "includedSources": ["report.json"], "excludedSources": [], "note": null },
  "unknown": { "state": "none-recorded", "items": [], "note": null },
  "nodes": [
    { "id": "theme:theme-ae0fffd19f8a", "kind": "theme", "label": "t", "attrs": { "key": "k", "title": "t" }, "evidenceRefs": [], "temporal": { "at": "2026-12-23", "datePrecision": "day", "timeSource": "declared", "reason": null } },
    { "id": "task:t1", "kind": "task", "label": "t1", "attrs": { "title": "t1", "status": "done" }, "evidenceRefs": [], "temporal": { "at": "2026-12-23", "datePrecision": "day", "timeSource": "declared", "reason": null } }
  ],
  "relations": {
    "state": "evaluated",
    "relations": [
      { "id": "belongs_to:task:t1->theme:theme-ae0fffd19f8a", "kind": "belongs_to", "from": "task:t1", "to": "theme:theme-ae0fffd19f8a", "evidenceType": "model", "assertedAt": "2026-12-23", "datePrecision": "day", "note": null }
    ],
    "reason": null
  }
}
```

**(d) 用布尔值冒充状态词**

```json contract-sample:illegal:BOOLEAN_STATE_NOT_ALLOWED
{
  "contractVersion": "quay-pec-graph/v1",
  "graphId": "graph:defect-boolean-state",
  "workspaceScope": "workspace:plantuml-js",
  "createdAt": "2026-12-28T00:00:00.000Z",
  "sourceFingerprint": "sha256:7aecacd6fc96af4da76be3e490bd172a1e42adc1d08ae8b54f8a6efc5ac5a50f",
  "coverage": { "state": "full", "scope": "run-20261227T232252Z-a03121", "includedSources": ["report.json"], "excludedSources": [], "note": null },
  "unknown": { "state": false, "items": [], "note": null },
  "nodes": [],
  "relations": { "state": false, "relations": [], "reason": null }
}
```

## 错误码

校验器只会产出下表里的码（`CONTRACT_ERROR_CODES`），表里也不会出现校验器不产出的码 —— 检查器双向比对。

| 码 | 含义 |
|---|---|
| `DOCUMENT_NOT_JSON` | 输入不是可解析的 JSON |
| `DOCUMENT_NOT_OBJECT` | 顶层不是对象 |
| `CONTRACT_VERSION_UNSUPPORTED` | `contractVersion` 不是本模块认的版本 |
| `MISSING_FIELD` | 必填字段缺失 |
| `FIELD_WRONG_TYPE` | 类型不符（含「应为非空字符串」/「应为数组」） |
| `BOOLEAN_STATE_NOT_ALLOWED` | 状态位收到布尔值 —— `false` 既不是 «absent» 也不是 «unknown» |
| `UNKNOWN_NODE_KIND` | 未注册的节点类别 |
| `UNKNOWN_RELATION_KIND` | 未注册的关系类别 |
| `UNKNOWN_EVIDENCE_KIND` | 未注册的证据载体 |
| `UNKNOWN_EVIDENCE_TYPE` | 未注册的证据强度 |
| `UNKNOWN_DATE_PRECISION` | 未注册的日期精度 |
| `UNKNOWN_TIME_SOURCE` | 未注册的时间来源 |
| `UNKNOWN_RELATION_STATE` | 未注册的关系读数状态 |
| `UNKNOWN_COVERAGE_STATE` | 未注册的覆盖状态 |
| `UNKNOWN_UNKNOWN_STATE` | 未注册的未知台账状态 |
| `RELATIONS_OMITTED` | 整块 `relations` 缺失 —— 省略不等于零 |
| `RELATIONS_NOT_EVALUATED_NONEMPTY` | 非 `evaluated` 状态却带着关系行 |
| `RELATION_REASON_REQUIRED` | 非 `evaluated` 未写理由，或 `evaluated` 写了理由 |
| `RELATION_EVIDENCE_REQUIRED` | 关系缺 `evidenceRefs` 或为空数组 |
| `RELATION_ENDPOINT_DANGLING` | 关系端点（或未知项引用的节点）不在 `nodes` 里 |
| `RELATION_ID_MISMATCH` | 关系 id 不等于它的自然键 `<kind>:<from>-><to>` |
| `NODE_ID_KIND_MISMATCH` | 节点 id 的 kind 前缀与 `kind` 不一致 |
| `DUPLICATE_NODE_ID` | 同一节点自然键出现多次 |
| `DUPLICATE_RELATION_ID` | 同一关系自然键出现多次（应合并证据而非追加） |
| `NODE_ATTR_REQUIRED` | 该 kind 的必填 `attrs` 缺失或为空 |
| `PRECISION_MISMATCH` | 声明的 `datePrecision` 高于字面量实际精度，或 `unknown` 却给了非 `null` 的 `at` |
| `DATE_UNPARSEABLE` | 日期字面量不是受支持的 ISO-8601 UTC 形式 |
| `TEMPORAL_UNKNOWN_REASON_REQUIRED` | `datePrecision: unknown` 没写理由 |
| `EVIDENCE_EXCERPT_HASH_INVALID` | `excerptHash` 不是 `sha256:<64 hex>` |
| `EVIDENCE_LOCATOR_MISMATCH` | `locator` 与其自身字段推导出的值不一致，或无法推导 |
| `COVERAGE_FULL_WITH_EXCLUSIONS` | 声称 `full` 却有排除项（或 `includedSources` 为空） |
| `COVERAGE_PARTIAL_WITHOUT_EXCLUSIONS` | 声称 `partial` 却没写排除项 |
| `UNKNOWN_ITEMS_REQUIRED` | `recorded` 却没有 items |
| `UNKNOWN_NOTE_REQUIRED` | `not-evaluated`（或覆盖 `unknown`）没写清没查什么 |
| `UNKNOWN_ITEM_REASON_REQUIRED` | 未知项没写原因 |
| `SOURCE_FINGERPRINT_INVALID` | 既不是 `sha256:<64 hex>` 也不是 `unfingerprinted:<理由>` |

## 10. 怎么跑

```bash
node scripts/analysis/pec-002-graph-contract.mjs --check     # AC 臂：exit 0 通过 / 1 漂移 / 3 未评估
node scripts/analysis/pec-002-graph-contract.mjs --json      # 机器可读
node scripts/analysis/pec-002-graph-contract.mjs --negative-control   # 只跑 self-bite 变异
scripts/test.sh plugin/test/pec-graph-contract.test.mjs      # 单元测试（含负臂断言）
```

`--check` 的 8 条臂：`contract-surface`（AC1 命名字段逐个「删掉就必须被拒」）、`golden-valid`、
`negative-arms`（28 个非法 fixture 报出指定码）、`self-bite`（9 个变异必须咬合）、
`plantuml-zero-relations`（AC3）、`doc-consistency`（本文件与校验器双向一致）、
`consumer-pec003`（AC4：导出面 + 往返 + 全仓无重复声明）、`live-sample`（真实样本读数）。
