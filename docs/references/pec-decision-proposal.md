# residual → 决策提案（`quay-pec-decision-proposal/v1`）

> **正本**：`packages/quay/src/semantic/graph/decision-proposal.ts`（草稿生成、确认状态机、执行请求、
> 反馈回写、提案存储校验器）。本文件是它的人读版本。
> **本文件不是自证的**：`node scripts/analysis/pec-011-012-agent-decision.mjs --check --segment pec-012`
> 会机械比对两侧——下文的 `decision-proposal-facts` 块逐键等于 `DECISION_PROPOSAL_DOC_FACTS`；每个错误码
> 都必须同时存在于模块里；反向地，本文件里出现的 `PROPOSAL_*` 词元若不是模块的错误码或真实导出，检查器就转红。
> 日志与散文会被改写掉，可重读的断言不会（ADR-004）。

## 0. 这个提案层要防止的三件事

| 反面 | 具体形态 | 本模块的拒绝方式 |
|---|---|---|
| **把「agent 觉得该做」渲染成「排队的任务」** | residual 只说"这里还有未闭合差异"；自动把它变成 task，等于把模型意见写进 ready pool | 提案是**第三种对象**（`itemClass: "decision_proposal"`），不是任务也不是 residual。`draftProposals()` 一个字节都不写；`confirmProposal()` 只改提案 store 里的状态；`executionRequestOf()` 只**描述** ABI 请求，模块自己没有任何 ABI client |
| **把「确认」退化成一个日志字段** | 一个 `confirmed: true` 既可以是"有人负责"，也可以是"循环跑过一次" | 确认必须含 operator / decidedAt / reason / action **四件**，缺一即拒，且**每件有自己的拒绝码**（`PROPOSAL_CONFIRMATION_MISSING_OPERATOR` 等）；reason 要求 ≥ 8 个非空白字符 |
| **把「任务做完了」说成「residual 关闭了」** | 任务完成 ≠ 缺口消失（可能只覆盖了一部分，也可能只是换了个地方没解决） | `recordExecutionFeedback()` 的回写类型里 `closureAfter` 只能是 `"open"`；`task-completed` 只把 residual 标成**闭包候选**（`closureCandidate: true`）；显式传 `closeResidual: true` 被 `PROPOSAL_RESIDUAL_AUTO_CLOSE_REFUSED` 拒绝 |

## 1. 机器可读事实块

```text decision-proposal-facts
proposal=quay-pec-decision-proposal/v1
context=quay-pec-agent-context/v1
claimLayer=quay-pec-claim-residual/v1
contract=quay-pec-graph/v1
store=quay-pec-graph-store/v1
states=draft|confirmed|rejected
actions=create-task|activate-task
confirmationFields=operator|decidedAt|reason|action
events=task-created|task-activated|task-completed|task-failed
priorities=P1|P2|P3
residualStates=candidate|confirmed|task-proposed|closed
errorCodes=28
minReasonChars=8
maxProposals=200
storeFile=.quay/decision-proposals/proposals.json
createsTasks=false
createsGoals=false
closesResiduals=false
```

`context` / `claimLayer` / `contract` / `store` 不是抄写的字面量：它们从 `AGENT_CONTEXT_SCHEMA_VERSION`、
`CLAIM_LAYER_VERSION`、`GRAPH_CONTRACT_VERSION`、`GRAPH_STORE_SCHEMA_VERSION` 读回。`residualStates` 同理取自
PEC-006 的 `RESIDUAL_STATES`——本模块不新增 residual 状态。

## 2. 入口

| 函数 | 作用 | 失败形态 |
|---|---|---|
| `draftProposals({root, evidenceRoot?, generatedAt, residualIds?, priorities?, suggestKinds?, maxProposals?})` | 读 store（经 PEC-011 的上下文包），把 **open** residual 变成草稿，**不写任何文件** | `generatedAt` 缺失/非法时 `throw`（本模块不读时钟） |
| `confirmProposal(store, proposalId, confirmation)` | `draft → confirmed`，写入四件确认记录 | 返回 `{state:"refused", code, detail}`，不改调用方对象 |
| `rejectProposal(store, proposalId, rejection)` | `draft → rejected`，记录 who/when/why（**没有** action 字段：拒绝不授权任何事） | 同上 |
| `executionRequestOf(store, proposalId, {taskId?})` | 产出交给**现有 ABI** 的请求（`task_write` / `lifecycle_promote`） | 未确认 ⇒ `PROPOSAL_EXECUTION_REQUIRES_CONFIRMATION` |
| `recordExecutionFeedback(store, {proposalId, event, at?, taskId?, note?, closeResidual?})` | 记录执行结果并把 residual 回写成 `task-proposed`，闭包保持 `open` | 未确认 / 想关闭 residual 都被拒 |
| `validateProposalStore(value)` / `parseProposalStore(text)` | 结构校验（含三条 store 级不变式） | 返回 `{ok, issues[]}`，不 throw |
| `readProposalStore(root)` | 四值读取：`ok / absent / unreadable / invalid` | `absent`（还没草稿过）与 `invalid`（文档坏了）是两个取值，不共用 |
| `writeProposalStore(root, store, at?)` | 本模块**唯一的写入**，路径由 `proposalStoreFileFor()` 派生 | 非法 store ⇒ `PROPOSAL_STORE_INVALID`；路径不在布局内 ⇒ 抛 `PROPOSAL_STORE_WRITE_OUTSIDE_LAYOUT` |
| `describeDecisionProposal()` | 词表即数据（供检查器比对） | — |

所有"不能做"的返回都是 `{state:"refused", code, detail}`：一个能被读的拒绝，而不是 `null` 或 `false`
（硬规则 3b——"读不懂/不允许"不得与"合格"同形）。

## 3. 提案对象

| 字段 | 内容 | 为什么不省略 |
|---|---|---|
| `residual` | 来源 residual 的 `id` / `description` / `state` / `closure` | 提案必须能指回它要闭合的那个缺口 |
| `evidence` | residual 自己携带的引用 + **PEC-011 重读过的** `reachable/unreachable/notEvaluated` 列表 + 一行 `summary` | 本模块不重新实现引用重读（一个判定只有一个真源）；证据不可读时，提案仍存在但读数写明 |
| `priority` | `value ∈ P1/P2/P3` **加上 `basis`** | 优先级没有 `basis` 就是意见。规则：调用方声明 ⇒ `caller-declared`；否则按 `category:<类别>` 映射；都没有 ⇒ `P3` + "未声明" basis |
| `risks` | 具名风险行（`no-evidence` / `unreachable-evidence` / `partial-evidence` / `closure-unknown` / `derived-priority` / `queue-cost`） | 每个风险都能追到一条判定 |
| `unknowns` | 该 residual 自己的 unknown 项（`evidence:*` 命中本 residual 引用的、`residual:state-unknown`） | 未知项如果被省略，"没有未知"与"没查"就无法区分 |
| `suggestion` | `kind ∈ goal|task`、`title`、`rationale` | 默认 `task`；`kind` 由调用方按 residual 声明，不猜 |
| `state` / `confirmation` / `rejection` / `feedback` | 状态机与三段记录 | 见 §4、§6 |
| `authority` | `createsGoals/createsTasks/activatesTasks/closesResiduals` 全为 `false` | 类型是 `false` 字面量，`validateProposalStore()` 再在运行时复核 |

**一条 open residual 至多一个提案**：`proposalId = "proposal:" + residualId`（确定性、可幂等重草稿）。
重新草稿会替换**草稿态**提案；`confirmed` / `rejected` 是终态，要再来一次就开新 residual 的提案。

## 4. 状态机与确认

```
draft ──confirmProposal(四件齐全)──▶ confirmed ──recordExecutionFeedback──▶ (仍是 confirmed，累积 feedback)
  │
  └──rejectProposal(who/when/why)──▶ rejected
```

| 拒绝码 | 触发 |
|---|---|
| `PROPOSAL_UNKNOWN` | 提案 id 不在 store 里 |
| `PROPOSAL_STATE_TRANSITION_INVALID` | 从 `confirmed`/`rejected` 再确认或再拒绝（终态不重开） |
| `PROPOSAL_RESIDUAL_NOT_OPEN` | 提案指向的 residual 不是 `open`（已闭合的缺口不能被"确认"成工作） |
| `PROPOSAL_CONFIRMATION_MISSING` | 确认对象本身缺失/不是对象 |
| `PROPOSAL_CONFIRMATION_MISSING_OPERATOR` | `operator` 空 |
| `PROPOSAL_CONFIRMATION_MISSING_TIME` | `decidedAt` 不是毫秒 ISO-8601 UTC 字面量 |
| `PROPOSAL_CONFIRMATION_MISSING_REASON` | `reason` < 8 个非空白字符（`""`、`ok`、`-` 都算缺） |
| `PROPOSAL_CONFIRMATION_MISSING_ACTION` | `action` 空 |
| `PROPOSAL_CONFIRMATION_ACTION_UNKNOWN` | `action` 不在 `create-task|activate-task` 里 |

校验按 `CONFIRMATION_FIELDS` 的声明顺序进行：一次只报**第一个**缺项，调用方一次修一件。

## 5. 与 Quay lifecycle 的边界（本任务的核心边界）

1. **提案不是任务，也不是 Goal。** `itemClass` 是 `decision_proposal`；它不在 `tasks/` 里、不进 ready pool、
   不被任何 driver 看到。PEC-006 的 `OPEN_ITEM_CLASSES` 已经在类型层把 `model_open_item` /
   `residual_candidate` / `task_proposal` / `task_todo` 分开；本模块把 `task_proposal` 之前的那一步做成**可确认的对象**。
2. **草稿阶段零写入。** `draftProposals()` 不写 store、不写 `tasks/*.md`、不写 `goals/*.md`，也不落盘提案
   store。想留下草稿，必须由调用方**显式**调用 `writeProposalStore()`，而那也只写
   `.quay/decision-proposals/proposals.json` 一个文件。
3. **确认之后走现有 ABI，不走本模块。** `executionRequestOf()` 产出
   `{abi: {verb: "task_write" | "lifecycle_promote", payload}}`，由操作者（或代表操作者的 agent）交给现有
   ABI 执行。本模块**没有** ABI client，因此"提案层自己创建任务"在结构上不成立——这正是它
   与"带确认字段的自动晋升器"的区别。
4. **没有自动创建/激活 Goal 的路径。** `authority.createsGoals` 恒为 `false`；`validateProposalStore()`
   拒绝任何声明写能力的提案文档（`PROPOSAL_AUTHORITY_OVERCLAIM`）。

边界三句话（逐字，检查器比对 `DECISION_PROPOSAL_BOUNDARY`）：

> A decision proposal is not a task: it lives in the proposal store, never in tasks/, and no driver selects it.
>
> A task or Goal is created only by the existing task ABI, after an explicit confirmation naming operator, time, reason and action.
>
> Execution feedback writes the residual back to task-proposed and never closes it; closure is a separate explicit act.

## 6. 执行反馈回写（不自动关闭）

| 事件 | residual `state` 回写 | `closure` 回写 | 备注 |
|---|---|---|---|
| `task-created` | `task-proposed` | `open` | 任务已建，缺口还在 |
| `task-activated` | `task-proposed` | `open` | 同上 |
| `task-failed` | `task-proposed` | `open` | 失败不改变缺口的开放状态 |
| `task-completed` | `task-proposed` | `open`（`closureCandidate: true`） | **完成 = 该决定是否闭合了**，不是"已闭合" |

- 未确认的提案不能记录反馈（`PROPOSAL_FEEDBACK_NOT_CONFIRMED`）：没有决定的执行，正是本层要消除的状态。
- `closeResidual: true` ⇒ `PROPOSAL_RESIDUAL_AUTO_CLOSE_REFUSED`。
- store 校验里还有一道：任何 feedback 的 `residual.stateAfter/closureAfter` 是 `closed` ⇒
  `PROPOSAL_RESIDUAL_AUTO_CLOSED`。关闭 residual 是另一件显式的事，本模块**没有任何代码路径**产出 `closed`。

## 7. 提案存储与校验器的三条不变式

`validateProposalStore()` 除了逐字段结构校验，还检查三条只有"提案≠任务"才成立的性质：

| 不变式 | 违反时的码 |
|---|---|
| 声明写能力（`createsGoals/createsTasks/activatesTasks/closesResiduals` 非 `false`，或 `authority.writes` 非空） | `PROPOSAL_AUTHORITY_OVERCLAIM` |
| `state` 不是 `confirmed` 却带 `feedback`（= 没有决定的执行） | `PROPOSAL_EXECUTION_WITHOUT_CONFIRMATION` |
| `state === "confirmed"` 却没有完整确认（或非 confirmed 却带了 confirmation） | `PROPOSAL_STATE_CONFIRMATION_MISMATCH` |

状态位一律枚举：`state: false` 之类的布尔占位被 `PROPOSAL_BOOLEAN_STATE_NOT_ALLOWED` 拒绝
（PEC-002/PEC-011 的同一条纪律）。

## 8. 版本策略

- 增加错误码、增加风险名、增加 unknown 轴：**不升版**（闭集对外大声拒绝未知值）。
- 改变已有字段的含义、改变状态机允许的转移、改变回写语义（例如让 `task-completed` 自动关闭）：**升版**。
- 消费者应同时记录 `proposal` / `context` / `claimLayer` / `store` 四个版本指针，以便把一次变化归因到正确的那一层。

## 9. 错误码（28 条，闭集）

| 码 | 含义 |
|---|---|
| `PROPOSAL_GENERATED_AT_REQUIRED` | 缺少 `generatedAt`（本模块不读时钟） |
| `PROPOSAL_GENERATED_AT_INVALID` | `generatedAt` 不是毫秒 ISO-8601 UTC |
| `PROPOSAL_UNKNOWN` | 提案 id 不存在 |
| `PROPOSAL_STATE_TRANSITION_INVALID` | 终态不可重开 / 非法转移 |
| `PROPOSAL_CONFIRMATION_MISSING` | 确认/拒绝对象缺失 |
| `PROPOSAL_CONFIRMATION_MISSING_OPERATOR` | 缺 operator |
| `PROPOSAL_CONFIRMATION_MISSING_TIME` | 缺/坏 decidedAt |
| `PROPOSAL_CONFIRMATION_MISSING_REASON` | 缺/过短 reason |
| `PROPOSAL_CONFIRMATION_MISSING_ACTION` | 缺 action |
| `PROPOSAL_CONFIRMATION_ACTION_UNKNOWN` | action 不在闭集 |
| `PROPOSAL_RESIDUAL_NOT_OPEN` | residual 不是 open |
| `PROPOSAL_EXECUTION_REQUIRES_CONFIRMATION` | 未确认就要执行请求 |
| `PROPOSAL_EXECUTION_TARGET_REQUIRED` | `activate-task` 缺 taskId |
| `PROPOSAL_FEEDBACK_NOT_CONFIRMED` | 未确认的提案记录了执行反馈 |
| `PROPOSAL_FEEDBACK_EVENT_UNKNOWN` | 事件不在闭集 |
| `PROPOSAL_RESIDUAL_AUTO_CLOSE_REFUSED` | 调用方要求顺手关闭 residual |
| `PROPOSAL_STORE_WRITE_OUTSIDE_LAYOUT` | 写入路径越界 |
| `PROPOSAL_STORE_NOT_OBJECT` | 文档不是对象 |
| `PROPOSAL_STORE_SCHEMA_UNSUPPORTED` | 异版本文档 |
| `PROPOSAL_STORE_INVALID` | 校验不过的文档被要求落盘 |
| `PROPOSAL_MISSING_FIELD` | 缺必填字段 |
| `PROPOSAL_STATE_UNKNOWN` | 状态不在闭集 |
| `PROPOSAL_STATE_CONFIRMATION_MISMATCH` | 状态与确认记录不一致 |
| `PROPOSAL_BOOLEAN_STATE_NOT_ALLOWED` | 状态位是布尔 |
| `PROPOSAL_DUPLICATE_ID` | 重复 proposalId |
| `PROPOSAL_EXECUTION_WITHOUT_CONFIRMATION` | 文档里有"没有决定的执行" |
| `PROPOSAL_RESIDUAL_AUTO_CLOSED` | 文档里的反馈闭合了 residual |
| `PROPOSAL_AUTHORITY_OVERCLAIM` | 文档声明了写能力 |

## 10. 本任务**没有**做的事

- 不实现 `tasks/` / `goals/` 的任何写入，也不调用 `task_write` / `goal_write` / `lifecycle_promote`：
  它只产出**请求**。
- 不重新实现 residual 读取、证据重读、coverage/unknown 账本：这些是 PEC-011 上下文包的判定，本模块复用
  （一个判定只有一个真源）。
- 不自动关闭 residual，也不提供批量确认（一次确认覆盖一条提案；"全选确认"不是本模块的接口）。
- 不做 UI，不做跨项目聚合：提案是单个工作区 store 的读数。

## 11. 怎么被机械验证

`node scripts/analysis/pec-011-012-agent-decision.mjs --check --segment pec-012` 的九条臂：

| 臂 | 验的是什么 |
|---|---|
| `surface` | 导出齐、词表与 PEC-006/PEC-011 的闭集逐项相等、`describe` 与常量一致 |
| `draft` | open/closed/unknown-closure 三种 residual 各自的落点；草稿携带来源/证据/优先级+basis/风险/未知项；两次草稿逐字节相同 |
| `confirmation` | 四件缺项**各自**被自己的码拒绝；短 reason 被拒；完整确认可用；非法 action 被拒 |
| `state-machine` | `draft → confirmed/rejected` 合法；终态不可重开；未确认不可执行；`activate-task` 缺 taskId 被拒 |
| `no-auto-write` | 草稿前后 `tasks/`、`goals/`、store 逐字节不变；模块源码按位置扫描无 `task_write`/`goal_write` 调用、写入面只有提案 store；`authority` 三键为 `false` |
| `feedback-no-close` | 四个事件的回写读数；`task-completed` 只产生闭包候选；`closeResidual: true` 被拒；手工关闭的脏文档被拒 |
| `live-sample` | 真实 residual（本机存在 plantuml-js 报告时）→ draft 读数，并复核前后任务/Goal 数不变；报告缺席时是 `not-evaluated`（**不是**通过） |
| `doc-consistency` | 事实块双向相等；每个错误码在本文件里被点名；本文件不出现模块没有的 `PROPOSAL_*` 词元；边界三句话逐字存在 |
| `segment-honesty` | 有臂的段必须在盘上有模块；无臂段必须报 `not-evaluated`；运行器把 pass/not-evaluated/fail 映射成 `0/3/1` |

单测 `plugin/test/pec-decision-proposal.test.mjs` 覆盖草稿、确认、拒绝、四项缺字段拒绝、终态转移、
执行请求、反馈回写与"未确认零写入"的负臂。
