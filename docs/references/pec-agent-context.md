# 编码 agent 的语义上下文包（`quay-pec-agent-context/v1`）

> **正本**：`packages/quay/src/semantic/graph/agent-context.ts`（包结构、证据重读、claim 依据推导、
> coverage/unknown 账本、校验器、只读 CLI）。本文件是它的人读版本。
> **本文件不是自证的**：`node scripts/analysis/pec-011-012-agent-decision.mjs --check --segment pec-011`
> 会机械比对两侧——下文的 `agent-context-facts` 块逐键等于 `AGENT_CONTEXT_DOC_FACTS`；每个错误码、
> 每个 unknown 轴、每种 claim 依据、每个 scope、每个 subject 状态、每种引用状态都必须同时存在于模块里；
> 反向地，本文件里出现的 `AGENT_CONTEXT_*` / `CONTEXT_*` 词元若不是模块的错误码、不是 unknown 轴、
> 也不是模块的真实导出，检查器就转红。日志与散文会被改写掉，可重读的断言不会（ADR-004）。

## 0. 这个包要防止的三件事

| 反面 | 具体形态 | 本模块的拒绝方式 |
|---|---|---|
| **把「模型说了」渲染成「事实就是」** | 交接简报里一句话既可能是机械可复核的，也可能是模型推断，读起来一模一样 | 每条 claim 带 `basis`：`evidenced`（至少一条引用被**真的重读**成功）/ `unverified`（有引用但本工作区读不回来）/ `proposed`（**没有任何引用**）。`validateAgentContext()` 从包内自己的证据检查行**重新推导** `basis`，声明比证据更强即拒（`CONTEXT_CLAIM_BASIS_MISDECLARED`） |
| **把「没查」写成一个假值** | 缺 store、主题不在库里、会话 transcript 不在工作区——都容易被写成「0 条」或 `false` | coverage 四值 `full/partial/none/unknown`；关系读数四值 `evaluated/missing/unknown/out-of-coverage`；引用三值 `reachable/unreachable/not-evaluated`。**没有任何状态位接受布尔**（`CONTEXT_BOOLEAN_STATE_NOT_ALLOWED`） |
| **把「没有关系」读成「省略了关系」** | PEC-002 记录的 plantuml-js 真实报告根本没有 `relations` 键，"省略" 被读成 "0 条" | 关系读数恒在，且 `evaluated` 时才带 `count`（可以为显式 `0`）；其余三个状态必须 `count: null` + 具名 `reason`，且不得携带任何 edge（`CONTEXT_RELATION_READING_INVALID`） |

## 1. 机器可读事实块

```text agent-context-facts
context=quay-pec-agent-context/v1
contract=quay-pec-graph/v1
store=quay-pec-graph-store/v1
claimLayer=quay-pec-claim-residual/v1
scopes=project|theme|task
subjectStates=resolved|unresolved|not-evaluated
claimBases=evidenced|unverified|proposed
refStates=reachable|unreachable|not-evaluated
relationStates=evaluated|missing|unknown|out-of-coverage
coverageStates=full|partial|none|unknown
evidenceKinds=task-section|git-commit|session-message|report-section|file|gate-event
unknownAspects=store|scope|source:excluded|source:pending|node:event-time|evidence:missing|evidence:unreachable|claim:proposed|residual:state-unknown|theme:anchors
unknownAspectCount=10
errorCodes=21
consumerRepo=claudecodeui
blockingEdge=none
maxUnknownItems=200
```

`contract` / `store` / `claimLayer` 不是抄写的字面量：它们从 `GRAPH_CONTRACT_VERSION`、
`GRAPH_STORE_SCHEMA_VERSION`、`CLAIM_LAYER_VERSION` 读回（枚举/版本只有一个真源）。
`evidenceKinds` 同理取自 PEC-002 契约——本模块不新增证据种类。

## 2. 入口

| 入口 | 形态 |
|---|---|
| 函数 API | `buildAgentContext({ root, evidenceRoot?, scope?, generatedAt })` · `validateAgentContext(value)` · `parseAgentContext(json)` · `verifyEvidenceRef(ref, { root })` · `describeAgentContext()` |
| CLI（只读） | `node --experimental-strip-types packages/quay/src/semantic/graph/agent-context.ts --root <workspaceRoot> [--scope project\|theme\|task] [--theme <id>] [--task <id>] --generated-at <ms ISO-8601 Z> [--json]` |
| 检查器 | `node scripts/analysis/pec-011-012-agent-decision.mjs --check --segment pec-011` |
| 测试 | `scripts/test.sh plugin/test/pec-agent-context.test.mjs` |

CLI 退出码：`0` = 包已构建且覆盖为 `full`/`partial`；`3` = 包已构建但覆盖为 `none`/`unknown`
（**看不了，不是通过**）；`1` = 包自身校验失败；`2` = 用法错误。`--generated-at` 必填：本模块
**从不读时钟**，两次同输入构建逐字节相同。

`scope` 三值：`project`（整库）、`theme`（按 PEC-004 的 `themeScope` 邻域）、`task`（该任务节点 +
该任务文件断言出的 `claim:<taskId>#acN` + 一跳关系端点）。主题/task 不在库里 ⇒ `subject.state:
unresolved`、coverage `none`、关系 `out-of-coverage`，并在账本里留 `scope` 条目——**不伪造一个看起来
像空的主题**。

## 3. 包结构（顶层键）

| 键 | 含义 |
|---|---|
| `schema` / `generatedAt` / `generator` | 包版本、调用方给出的时刻、生成者与四个被指向的版本 |
| `scope` / `subject` | 被问的是谁（`scopes` 之一 + 查询），以及它是否 `subjectStates` 里的哪一个 |
| `themes` | 主题（`themeId`、`taskIds`、`sectionKeys`、`state`，取自 store 自己的 membership 权威） |
| `nodes` / `edges` | 范围内的节点与关系；节点只带**白名单** attrs（不是把 `attrs` 整块镜像出来） |
| `claims` | 可追溯单元：`text`、`evidenceType`（声明）、`basis`（判断）、`evidenceRefs`、`supportingEdgeIds`、`note` |
| `residuals` | residual 的 closure 读数（`open`/`closed`/`unknown`）与其证据 |
| `evidence` | 每条引用**去重后**的一次重读结果（`kind`、`locator`、`excerptHash`、`state`、`detail`） |
| `relations` | 四值关系读数 + `count`（仅 `evaluated`） |
| `coverage` | 四值覆盖 + 纳入/排除的来源 + 计数 + 说明 |
| `unknown` | 未知账本（`unknownAspects` 的闭集），`unknownTruncated` 记录是否触顶 |
| `referenceSummary` | 引用总数与三态计数（与 `evidence` 一致，不一致即拒） |
| `authority` | 恒为只读：`writes: []`，四个布尔全 `false` |

## 4. claim 依据（本任务的核心判据）

| `basis` | 判定（由包内证据检查行推导，不由调用方声明） |
|---|---|
| `evidenced` | 至少一条 `evidenceRefs` 的重读状态是 `reachable` |
| `unverified` | 有引用，但没有一条 `reachable`（引用存在、这次读不回来） |
| `proposed` | **零引用**：模型陈述，按假说渲染 |

三条互补的拒绝：声明 `evidenced` 而引用不可读 ⇒ `CONTEXT_CLAIM_BASIS_MISDECLARED`；声明
`proposed` 而实际带着可读引用 ⇒ 同样是 `CONTEXT_CLAIM_BASIS_MISDECLARED`（镜像方向）；claim 引用的
locator 在 `evidence` 里没有检查行 ⇒ `CONTEXT_EVIDENCE_CHECK_MISSING`（没有检查行的引用不可追溯）。

> **为什么需要 `unverified` 这第三个值**：把「引用不可读」渲染成 `proposed` 会凭空造出一个"没有证据"，
> 渲染成 `evidenced` 会把未核对的引用洗成事实。硬规则 3b 要求这两种情况共用输出之前先分开。

## 5. 证据重读（每种证据种类各自为政）

| kind | `reachable` 的判据 | 读不回来时 |
|---|---|---|
| `task-section` | 重读 `tasks/<taskId>.md`，把**本仓库实际写出的三种摘录形态**都重算一遍并比对 `excerptHash`（`cited-line-span` = 引用声明的行区间、`cited-body` = 区间去掉首行、`section-body` = 整段正文；命中的形态写进 `detail`）。不先要求"必须存在 markdown 标题"——plantuml-js 报告引用的是它自己的 section-key 区间，按标题找会把它误报成漂移 | 文件不在本工作区 ⇒ `not-evaluated`；无行区间且无该标题、或三种形态哈希都不符 ⇒ `unreachable` |
| `git-commit` | `git -C <root> cat-file -e <sha>^{commit}` 退出 0 | 无 `.git` ⇒ `not-evaluated`；解析不到 ⇒ `unreachable` |
| `file` | 重读工作区相对路径的全文，哈希与 `excerptHash` 相等 | 不存在/已变 ⇒ `unreachable` |
| `report-section` | `<root>/.quay/task-history-reports/<runId>/report.json` 里存在该 `section` 键 | 报告不在本工作区 ⇒ `not-evaluated`；键没了 ⇒ `unreachable` |
| `gate-event` | `.quay/gate-events.jsonl` 里存在该 `id` 的事件 | 文件不在 ⇒ `not-evaluated`；事件不在 ⇒ `unreachable` |
| `session-message` | 工作区根不可寻址（transcript 在 `~/.claude/projects/<hash>/…`） | 恒为 `not-evaluated`，理由要求走 meta-cc |

`locator` 为空 / `excerptHash` 为空 / 种类不在闭集 ⇒ `unreachable`（指向某处的指针才是引用；
一句关于证据的断言不是证据）。

## 6. coverage 与 unknown 账本

`coverage.state` 的判定全在模块里，检查器只读不看心情：store 不存在 ⇒ `none`；store 读不出来 ⇒
`unknown`；主题/task 不在库 ⇒ `none`；否则若有（范围内的行被排除 / 有引用非 `reachable` / 有来源
pending）⇒ `partial`；都没有 ⇒ `full`。

**`coverage` 不是"零未知"的同义词**：它衡量来源/范围覆盖，`unknown` 账本逐项列出未知。校验器要求：
`coverage.state` 不是 `full` 时账本**必须非空**（`CONTEXT_UNKNOWN_LEDGER_MISSING`），每条条目必须
`aspect` 在闭集内且 `item`/`reason` 非空（`CONTEXT_UNKNOWN_ITEM_INCOMPLETE`）。

| axis | 什么时候记 |
|---|---|
| `store` | store 不存在/读不出来/版本或契约不匹配 |
| `scope` | 请求的 theme/task 不在库里 |
| `source:excluded` | 某来源的行在范围外（包是切片，不是整库） |
| `source:pending` | 某来源 dirty 或上次 ingest 失败（范围内的读数可能过期） |
| `node:event-time` | 节点没有可读的事件时刻 |
| `evidence:missing` | claim/evidence/goal 节点或关系**没有**证据引用 |
| `evidence:unreachable` | 引用非 `reachable`（理由里带它是 `unreachable` 还是 `not-evaluated`） |
| `claim:proposed` | 某 claim 的 basis 是 `proposed` |
| `residual:state-unknown` | residual 的 `attrs.status` 不在 residual 状态闭集内 |
| `theme:anchors` | 主题没有任何锚点（任务 id / 被引段落） |

## 7. 只读权限

`authority` 恒为：`writes: []`、`mutatesTasks: false`、`mutatesResiduals: false`、
`injectsIntoExternalSessions: false`、`runsExternalServices: false`。检查器按**代码位置**核验：模块
不调用任何写文件 API、不出现 `task_write` / `goal_write` / `lifecycle_complete` / `task_check` 这类
变更动词、且**唯一**的子进程是那条只读 `git cat-file -e` 探针。构建前后 store 文件逐字节相同。

本任务**不**把包注入到任何外部会话：包是一个被读取的值，不是一次推送。

## 8. 外部消费方（归属在 ClaudeCodeUI，本仓库不实现其产品）

ClaudeCodeUI creates its own context-pack integration task(s) in its own repository; Quay never creates, edits, projects or blocks them

ClaudeCodeUI's own choice, any time this pack version plus the PEC-010 cockpit contract version are available from Quay; no Quay task status gates it and no ClaudeCodeUI status gates Quay

ClaudeCodeUI owns acceptance of how a pack is rendered into a coding session; Quay verifies only the pack's structure, its evidence re-reads and its unknown ledger

- **触发条件**逐字如上：包版本 + PEC-010 驾驶舱契约版本可用即满足；**没有** Quay 任务状态可以门住它，
  也**没有** ClaudeCodeUI 的状态可以门住 Quay（`blockingEdge=none`）。
- Quay 侧只验证包**结构**（外加引用重读与未知账本），不声称任何外部会话已经接入；Quay 仓库内不含
  ClaudeCodeUI 产品代码（检查器按位置扫 `evolutionRoute` / `draftSubmitPort` / `CockpitPanel` / `THSR`
  这些标识符与 `claudecodeui` import 说明符，命中即红）。

## 9. 版本策略

- `context` 是**包自己**的版本；它同时记录 `contract` / `store` / `claimLayer` 三个被指向的版本，
  这样一次变化可以归因到正确的那一层，而不是一个数字背锅。
- **加成员不升版，改语义升版**：往闭集里加一个 unknown 轴、错误码或证据种类不会升版（旧读者遇到
  未知成员会**大声拒绝**，不会静默误读）；改变或删除既有字段的**含义**才升版。
- 消费方收到不认识的 `schema` 必须拒绝渲染（`CONTEXT_SCHEMA_UNSUPPORTED`），不得把未知值折成已知值。

## 10. 错误码（21 条，闭集）

| 码 | 何时出现 |
|---|---|
| `CONTEXT_GENERATED_AT_REQUIRED` | 调用 `buildAgentContext` 没给 `generatedAt` |
| `CONTEXT_GENERATED_AT_INVALID` | `generatedAt` 不是毫秒 ISO-8601 UTC 字面量 |
| `CONTEXT_SCOPE_UNKNOWN` | `scope.kind` 不在 `scopes` 闭集内 |
| `CONTEXT_SCOPE_SUBJECT_MISSING` | `scope: theme/task` 没给 id |
| `CONTEXT_NOT_OBJECT` | 校验/解析的输入不是对象或不是 JSON |
| `CONTEXT_SCHEMA_UNSUPPORTED` | `schema` 不是当前包版本 |
| `CONTEXT_MISSING_FIELD` | 必需顶层键缺席（缺席不是值） |
| `CONTEXT_FIELD_WRONG_TYPE` | 某键类型不对（如 `evidence` 不是数组） |
| `CONTEXT_STATE_UNKNOWN` | 状态位/轴/依据不在闭集内 |
| `CONTEXT_BOOLEAN_STATE_NOT_ALLOWED` | 状态位出现布尔（`false` 不能代替"未求值"） |
| `CONTEXT_CLAIM_BASIS_MISDECLARED` | 声明的 `basis` 与包内证据推导出的不一致（两个方向） |
| `CONTEXT_CLAIM_INCOMPLETE` | claim 缺 `id`/`text`/`note` |
| `CONTEXT_EVIDENCE_CHECK_MISSING` | claim 引用的 locator 没有对应检查行 |
| `CONTEXT_EVIDENCE_STATE_UNKNOWN` | 检查行的 `state` 不在闭集内，或缺 `detail` |
| `CONTEXT_REF_LOCATOR_MISSING` | 引用没有 locator |
| `CONTEXT_RELATION_READING_INVALID` | 关系读数与自己的状态/计数/边不自洽 |
| `CONTEXT_COVERAGE_INCOMPLETE` | `coverage` 块缺失或自相矛盾 |
| `CONTEXT_UNKNOWN_LEDGER_MISSING` | 非 `full` 覆盖却给了空账本，或账本整块缺席 |
| `CONTEXT_UNKNOWN_ITEM_INCOMPLETE` | 账本条目缺 `item`/`reason` |
| `CONTEXT_REFERENCE_SUMMARY_INCONSISTENT` | `referenceSummary` 与 `evidence` 的实际计数不符 |
| `CONTEXT_AUTHORITY_NOT_READ_ONLY` | `authority` 声明了写能力 |

## 11. 本任务**没有**做的事

- 不实现 ClaudeCodeUI 的会话 UI，也不把包推送到外部会话。
- 不写 `task_write` / `goal_write` / lifecycle：包不创建、不激活、不关闭任何任务。
- 不做 residual → 决策提案。那是同一检查器里的另一个段（`pec-012`，
  `packages/quay/src/semantic/graph/decision-proposal.ts`，见 `pec-decision-proposal.md`）：它未落地时，
  整脚本 `--check` 返回 `3`（not-evaluated）而不是 `0`，因为"没落地"与"通过"不能共用一个输出。

## 12. 怎么被机械验证

`node scripts/analysis/pec-011-012-agent-decision.mjs --check --segment pec-011` 的九条臂：

| 臂 | 验的是什么 |
|---|---|
| `surface` | 顶层键齐、闭集与契约逐项相等、JSON 往返、异版本被拒 |
| `claim-basis` | 三态都有真实样本；声明更强的依据被拒；缺检查行被拒 |
| `references-reachable` | 检查器**自己**重读每个可重读的引用并与模块判定交叉核对；改写被引行后必须翻成 `unreachable`/`unverified`，还原后恢复 `reachable` |
| `unknown-not-omitted` | 缺 store / 坏 store / 主题不存在 各自不同的 coverage+relations+账本；清空账本被拒；布尔状态被拒；task scope 带上该任务自己的 AC claims |
| `relation-zero` | 无关系主题返回 `evaluated` + 显式 `0`；计数与边不符、非 `evaluated` 带边、整块缺失都被拒 |
| `read-only` | store 与任务文件逐字节不变、两次构建逐字节相同、唯一子进程是只读 git 探针、无写 API |
| `doc-consistency` | 事实块双向相等、每个错误码/轴/依据/scope 都被本文件点名、本文件不出现模块没有的词元 |
| `no-consumer-product-code` | 按位置扫描无 ClaudeCodeUI 产品代码；归属声明逐字在本文件里 |
| `live-sample` | 真实 Quay 任务切片（外加本机存在时的真实 plantuml-js 报告）构建上下文包并打印读数 |

> `segment-honesty`（`pec-012` 未注册臂 ⇒ `not-evaluated`；运行器把 pass/not-evaluated/fail 映射成
> `0/3/1`）在 PEC-012 落地时**移交给了 `pec-012` 段**：那个断言的前提（兄弟段无臂）已被它自己的实现
> 推翻，留在本段会变成一条永假臂。诚实性本身没有被删，只是搬到了它现在能成立的那一侧。


单测 `plugin/test/pec-agent-context.test.mjs` 覆盖引用可达与漂移、unknown（缺库/坏库/主题不存在/
无事件时刻）、proposed 与 unverified、数据不完整下的 coverage、只读与确定性、以及本文件事实块与模块相等。
