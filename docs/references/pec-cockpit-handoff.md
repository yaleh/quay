# Quay → ClaudeCodeUI 驾驶舱交接契约与回执（`quay-pec-cockpit-handoff/v1`）

> **正本**：`packages/quay/src/semantic/graph/cockpit-contract.ts`（版本、端点、字段语义、兼容策略、回执
> 校验器、Quay 侧最小客户端）。本文件是它的人读版本。
> **本文件不是自证的**：`node scripts/analysis/pec-010-handoff.mjs --check` 会机械比对两侧——
> 下文的 `cockpit-handoff-facts` 块逐键等于 `HANDOFF_DOC_FACTS`；每个端点 id/target、每个投影字段键、
> 每个拒绝码、每种接线证据、每个回执必需键、每条兼容策略、每个错误码都必须同时存在于模块里；
> 反向地，本文件里出现的 `HANDOFF_*` / `RECEIPT_*` 词元若不是模块的错误码、也不是模块的真实导出，
> 检查器就转红。这是 ADR-004 的要求：散文会被改写掉，可重读的断言不会。

## 0. 这份契约要防止的三件事

| 反面 | 现实来源（2026-12-28 peer 复核） | 本契约的拒绝方式 |
|---|---|---|
| **把「全绿」读成「已接线」** | ClaudeCodeUI 侧 GOAL-078 / CPV1-01..10 全部 achieved/done、六条 gate 绿，但 `evolutionRoute()` 在 App/Cockpit 没有任何调用方；CPV1-10 是真实 MCP Chromium + 隔离 esbuild harness + fixture HTTP/mock submit，不是部署后的应用 | `deployedEntrypoint.wired` / `submitPort.wired` **只能**来自可重读的接线证据（`call-site` / `runtime-probe`）；任务状态、gate 绿、fixture/mock、以及「没查」这四种证据被**强制**成 `state: not-evaluated` + `wired: false` |
| **用一个布尔吞掉「没查」** | `passed: false` 同时能表示「查过、没接线」与「从没查过」 | 回执状态是闭合三值 `pass` / `not-evaluated` / `failed`，且 **由回执自己的读数推导**；声明 `pass` 而读数不支持的收据被拒（`RECEIPT_STATUS_MISDECLARED`） |
| **版本漂移后静默误读** | 投影/契约各自演进，旧消费者把新取值当已知值处理 | 回执必须同时写明 `contractVersion` 与 `projectionSchema`；本模块只对当前版本对判 `pass`，其它对一律 `RECEIPT_*_VERSION_UNSUPPORTED`；未知 `state`/`code` 一律大声拒绝（`unknown-value-loud-refusal`） |

## 1. 机器可读事实块

```text cockpit-handoff-facts
contractVersion=quay-pec-cockpit-handoff/v1
receiptSchema=quay-pec-cockpit-receipt/v1
projectionSchema=quay-pec-graph-projection/v1
incrementalSchema=quay-pec-graph-projection-incremental/v1
consumerRepo=claudecodeui
blockingEdge=none
endpointCount=6
fieldCount=19
refusalCount=13
receiptStatuses=pass|not-evaluated|failed
wiringStates=wired|unwired|not-evaluated
admissibleEvidenceKinds=call-site|runtime-probe
nonEvidenceKinds=fast-track-task-status|gate-green|fixture-mock|none
```

`projectionSchema` / `incrementalSchema` 不是抄写的字面量：它们从 `graph-projection.ts` 的真实导出读回
（PEC-002 §2 的同一条规则——枚举/版本只有一个真源，表层派生）。

## 2. 移交面：端点与命令

消费方只能通过下面六个入口读投影。每个 `target` 都被检查器按**代码位置**核验：`api-function` 必须是
真实导出的函数，`http-route` 的路由字面量必须出现在 `report-routes.ts` 的代码里（注释不算），
`cli-command` 的 `--root` / `--view` 必须是真实解析的开关。

| id | kind | target | 版本 |
|---|---|---|---|
| `api.projectView` | `api-function` | `projectView` | `quay-pec-graph-projection/v1` |
| `api.projectAll` | `api-function` | `projectAll` | `quay-pec-graph-projection/v1` |
| `api.projectIncremental` | `api-function` | `projectIncremental` | `quay-pec-graph-projection-incremental/v1` |
| `http.projection-json` | `http-route` | `GET /reports/api/projection` | `quay-pec-graph-projection/v1` |
| `http.projection-page` | `http-route` | `GET /reports/graph-projection` | `quay-pec-graph-projection/v1` |
| `cli.projection` | `cli-command` | `node --experimental-strip-types packages/quay/src/semantic/graph/graph-projection.ts --root <workspaceRoot> --view <view> [--json]` | `quay-pec-graph-projection/v1` |

HTTP 入口只在**本工作区**跑着 `quay serve` 时存在——它不是托管服务。CLI 出口 `0 = ok` /
`2 = refused` / `3 = not-evaluated`：**3 不是通过**。

## 3. 字段语义

投影的 19 个响应键**全部**在每次回答里出现，包括拒绝与未求值。`role = envelope` 的键描述这次回答本身
（永远是一次真实读数）；`role = reading` 的键是对图的读数，所以在非 `ok` 回答里它们只是 scaffold 值，
回执必须把它们记成 `not-evaluated` 而不是「读到了空」。

| key | role | 含义 | 消费方必须怎么做 |
|---|---|---|---|
| `schema` | envelope | 投影 schema 版本 | 不是自己构建的版本就拒绝渲染 |
| `contractVersion` | envelope | 行所依据的 PEC-002 图契约版本 | 记下来；它标识上游词汇，不是交接版本 |
| `state` | envelope | `ok` / `refused` / `not-evaluated` | 绝不把 refused / not-evaluated 压成空结果 |
| `code` | envelope | 拒绝/未求值码；`ok` 时为 `null` | 显示它；未列出的码是大声拒绝 |
| `reason` | envelope | 与 `code` 配对的人类可读原因 | 原样显示；不要拿它做控制流 |
| `view` | envelope | 哪个视图回答的 | 一次回答 = 一个视图 |
| `query` | envelope | 被归一化后回答的查询（查询本身非法时为 `null`） | 与你发出的查询比对，并回执 |
| `store` | envelope | 读了哪个 store、其状态/条数/指纹 | store 非 ok 才是读数缺席的原因，不是零 |
| `timeBasis` | envelope | 行按哪个时钟排序、是否有 per-item 时间戳 | 不得用 GOAL-920 报告展示窗口替代（契约里 `reportDisplayWindow: false`） |
| `page` | envelope | 本次 `limit`/`returned`/`total`/`hasMore`/`nextCursor` | 跟随 `nextCursor`；过期 cursor 是拒绝，不是续页 |
| `authority` | envelope | 投影能读什么、写什么（写为空） | 不把投影当事件源 |
| `coverage` | reading | 覆盖了什么、排除了什么 | 部分覆盖必须展示，它不是完整回答 |
| `unknown` | reading | 未知台账：查过但判不出来的项 | 显示未知项；绝不折成零 |
| `relationCount` | reading | 关系条数（含 0） | 只有 `relations` 为 `evaluated` 时 0 才是计数 |
| `relationScope` | reading | 条数的作用域（store） | 不要跨作用域比较条数 |
| `relations` | reading | 四值关系读数（`evaluated`/`missing`/`unknown`/`out-of-coverage`） | `evaluated`+`[]` 是「判定为零」；`missing` 是「来源没有关系层」——两者不同 |
| `datePrecision` | reading | 按精度的直方图 + 无日期行数 | 直方图之和必须等于返回行数；无日期行不得被静默排除 |
| `rows` | reading | 本视图的行，按 `(sortMs, id)` 排序 | `row.id` 是 store 自然键；同一记录在各视图里 id 相同 |
| `readings` | reading | 四个基字段之外的视图专属读数 | 读你认识的键；未知键是追加的，不得因此渲染失败 |

## 4. 错误与未知（闭合集）

投影的 `state` 是 `ok` / `refused` / `not-evaluated`。`refused` 表示**这个问题按问法不可回答**；
`not-evaluated` 表示**载体读不出来**（没有 store / store 不可读 / ledger 不可读）。二者永不共用取值。

拒绝/未求值码（13 个，闭合；未列出的一律拒绝）：

| 码 | 含义 |
|---|---|
| `PROJECTION_QUERY_INVALID` | 查询形状不合法 |
| `PROJECTION_UNKNOWN_FIELD` | 查询里出现未声明字段（拼错的过滤键会返回调用方没要的行） |
| `PROJECTION_VIEW_UNKNOWN` | 未注册的视图 |
| `PROJECTION_BOUND_INVALID` | 时间界不合法 |
| `PROJECTION_RANGE_INVERTED` | `from` 晚于 `to` |
| `PROJECTION_SCOPE_MISMATCH` | 指定的工作区与 store 的作用域不同（跨项目泄漏） |
| `PROJECTION_LIMIT_INVALID` | limit 越界 |
| `PROJECTION_CURSOR_INVALID` | cursor 无法解析 / 跨视图 |
| `PROJECTION_CURSOR_STALE` | cursor 是对别的图指纹铸造的——拒绝，绝不静默续页 |
| `PROJECTION_HISTORY_REFUSED` | 底层历史查询拒绝 |
| `PROJECTION_STORE_ABSENT` | 该工作区还没有图 store |
| `PROJECTION_STORE_NOT_READABLE` | store 不可读（损坏/版本不符） |
| `PROJECTION_LEDGER_NOT_READABLE` | 主题身份台账不可读 |

## 5. 兼容策略（5 条，闭合）

| id | 规则 |
|---|---|
| `additive-no-bump` | 追加响应字段 / 端点 / 拒绝码 / 接线证据种类**不**升 `contractVersion`；消费方必须忽略未知对象键，但**不得**把闭合数组/状态里未列出的成员当成缺席 |
| `meaning-change-bump` | 改变既有字段或状态的含义、或删除它们，升 `contractVersion`；旧回执按它自己写明的版本判，绝不当作当前版本重读 |
| `unknown-value-loud-refusal` | 消费方收到未知的投影 `state`/`code`，或自己不是为其构建的 `contractVersion`，必须拒绝渲染并记 `failed`/`not-evaluated`；把未知值强转成已知值正是本契约要防的缺陷 |
| `receipt-carries-consumed-version` | 每份回执同时写明它消费的 `contractVersion` 与 `projectionSchema`；任何其它版本对本模块都判不出 `pass` |
| `wiring-evidence-additive` | 新增的接线证据种类**默认不可采信**：把它加进 `admissibleEvidenceKinds` 是一次「这种证据确实读了部署」的声明，不是「green」的另一种拼写 |

## 6. 回执（receipt）schema 与接线规则

### 6.1 必需键（12 个）

```text receipt-required-keys
receiptSchema
contractVersion
projectionSchema
consumer
emittedAt
consumedViews
fieldCoverage
deployedEntrypoint
submitPort
failures
notEvaluated
status
```

- `emittedAt` 必须是毫秒 ISO-8601 UTC 字面量；本模块**从不读时钟**（同样的输入两次跑出字节相同的回执）。
- `fieldCoverage[]` 每项是 `{ field, state }`，`field` 必须是 §3 的 19 个键之一，`state` ∈
  `covered` / `missing` / `not-evaluated`。
- `consumedViews` 必须是 §2 的四个视图名之一，且不得为空。

### 6.2 状态推导（`status` 是推导值，不是声明值）

```
failures 非空                                    ⇒ failed
任一条 notEvaluated 非空                          ⇒ not-evaluated
contractVersion / projectionSchema 不是当前对      ⇒ not-evaluated
consumedViews 为空 / fieldCoverage 为空            ⇒ not-evaluated
fieldCoverage 任一项不是 covered                   ⇒ not-evaluated
deployedEntrypoint 或 submitPort 的 state ≠ wired  ⇒ not-evaluated
其余                                               ⇒ pass
```

**`pass` 的充要条件里包含两个接线面都 `wired`**——所以「Fast Track 全绿」永远推不出 `pass`。
消费方自己声明 `status: "pass"` 而读数推不出 `pass` ⇒ `RECEIPT_STATUS_MISDECLARED`（拒绝整份回执）。

### 6.3 两个接线面（`deployedEntrypoint` / `submitPort`）

它们**独立判定**：入口点接了线，不代表提交端口接了线（现实里正是入口没调用方 + 提交端口抛
`draft submit port is not wired in this deployment`）。每个面是一条 `WiringReading`：

```ts
WiringReading {
  wired: boolean              // 只有 state === "wired" 且证据可采信且 locator 非空时才为 true
  state: "wired" | "unwired" | "not-evaluated"
  evidenceKind: "call-site" | "runtime-probe" | "fast-track-task-status" | "gate-green" | "fixture-mock" | "none"
  evidenceLocator: string|null // 可重读的定位（路径#符号:行 / 探针 argv / 部署 URL）
  reason: string               // 为什么读到这个值（必填）
}
```

| 证据种类 | 可采信 | 强制结果 |
|---|---|---|
| `call-site` | 是 | 有 locator + 有布尔读数 ⇒ `wired`/`unwired`；缺 locator 或读数 ⇒ `not-evaluated` + `wired:false` |
| `runtime-probe` | 是 | 同上 |
| `fast-track-task-status` | **否** | 强制 `not-evaluated` + `wired:false`（即使调用方声称 `observedWired: true`） |
| `gate-green` | **否** | 同上 |
| `fixture-mock` | **否** | 同上 |
| `none` | **否** | 同上（什么都没查） |

`wired: true` 配上不可采信的证据 ⇒ `RECEIPT_WIRING_EVIDENCE_NOT_ADMISSIBLE`；`wired: true` 但
`state ≠ wired` ⇒ `RECEIPT_WIRING_CONTRADICTION`；`wired: true` 但 locator 为空 ⇒
`RECEIPT_WIRING_EVIDENCE_NOT_ADMISSIBLE`。

## 7. 外部归属：ClaudeCodeUI 侧的任务不是 Quay 的任务

本模块交付的是**契约**，不是驾驶舱。ClaudeCodeUI 在自己的仓库里创建它自己的接入任务，自己决定何时
触发，自己负责验收。Quay 这边只验证自己交付的东西（契约形状、回执 schema、一个最小客户端）。

- 任务创建：ClaudeCodeUI creates its own integration task(s) in its own repository from this contract version; Quay never creates, edits, projects or blocks them
- 触发条件：ClaudeCodeUI's own choice, any time after this contract version is available from Quay; no Quay task status gates it and no ClaudeCodeUI status gates Quay
- 验收责任：ClaudeCodeUI owns acceptance of its cockpit integration (its own AC/DoD, its own gates, its own deployed-app evidence); Quay verifies only the contract, the receipt SCHEMA and its own minimal client

这三句话是**契约数据**（`HANDOFF_EXTERNAL_OWNERSHIP`），上面三行与模块逐字相等；改动其一而不改模块
⇒ `HANDOFF_CONSUMER_OWNERSHIP_DRIFT`。

### 7.1 回执能说明什么、不能说明什么

回执是消费方交回的结构化读数。Quay 能机械验证：schema、版本对、时间字面量、字段覆盖、两个接线面的
证据种类与 locator、以及**状态是否与读数自洽**。Quay **不能**、也不声称能验证：ClaudeCodeUI 的
部署真的存在、它的 UI 真的渲染了、它的验收已经通过。所以「回执 schema 合法」≠「外部 UI 已验收」；
未接线时回执只能是 `not-evaluated`，绝不是 `pass`。

## 8. Fast Track 独立性与 PEC 依赖图

- 本契约不制造任何跨项目阻塞边：`blockingEdge: none`，`crossProjectDependencyEdges: []`。
  ClaudeCodeUI 的 Fast Track 可以继续、停滞或改期，都不改变任何 Quay 任务的 ready 状态；反之亦然。
- PEC 依赖图只含 Quay 内任务：每个 PEC 任务的 `depends_on` 都必须解析到本 store 里的任务文件。
  检查器逐边打印清单（`dependency-graph` 臂），并核对 PEC-010 → PEC-008 这条已知为真的边存在，
  否则「零外部边」这个读数就是空转。
- `extra.handoffTo` / `extra.externalTaskOwnership` 是**元数据**，不是边；把它们写成 `depends_on`
  会被 `dependency-graph` 臂报出。

## 9. 与 THSR / GOAL-061 路径的关系

并行、可复用，不替代、不重写（PEC-001 的复用/缺口矩阵）：

| 既有对象 | 归属 | 本契约怎么对待它 |
|---|---|---|
| ClaudeCodeUI 的 THSR-001..011 任务历史路径（含 theme-development SVG） | ClaudeCodeUI | 不重建、不改写；本契约不引用它的实现，只在语义层提供 Quay 侧的投影 |
| GOAL-061 及 GOAL-920 报告展示窗口（`report.frozenAt`，无 per-item 时间戳） | Quay 报告面 | **不复用**为投影时间基准（`reportDisplayWindow: false`）；两者是两个读数 |
| PEC-008 / PEC-009 的投影与增量查询 | Quay | 本契约是它们的消费契约，不复制它的字段表（`HANDOFF_FIELD_SEMANTICS` 的键集由投影的导出反查比对） |

即：驾驶舱可以同时用 THSR 的历史视图与 PEC 的语义投影，两者不需要合并成一套；本契约只规定 PEC 这一侧
怎么被消费、回执怎么写。

## 10. Quay 侧最小客户端（AC4）

`runMinimalCockpitClient({ root, emittedAt, view?, wiring? })`：通过契约写明的入口读一次投影，产出
一份回执，并用本模块的校验器自检。它**不**启动外部服务、**不**写外部仓库、**不**联系消费方；在没有
外部部署可探测时，两个接线面都是 `evidenceKind: "none"` ⇒ `not-evaluated`，所以它的回执**不可能**
是 `pass`。

检查器实际跑两次：一个没有 store 的根（投影 `not-evaluated`，回执 `not-evaluated`）与一个真实写盘的
store（投影 `ok`，回执仍是 `not-evaluated`——读到投影不等于接了部署），并断言两次相同输入产出字节
相同的回执。

## 11. 怎么跑

```bash
node scripts/analysis/pec-010-handoff.mjs --check    # AC 臂：exit 0 通过 / 1 漂移 / 2 用法错误
node scripts/analysis/pec-010-handoff.mjs --json     # 机器可读
scripts/test.sh plugin/test/pec-cockpit-handoff.test.mjs
```

`--check` 的 9 条臂：

| 臂 | 判什么 |
|---|---|
| `contract-surface` | 五个必需段落（版本/端点/字段/兼容/回执）齐全；每个端点符号是真实导出、路由字面量在代码位置 |
| `contract-refusals` | 15 个契约变异逐个报出指定码 + JSON/非对象输入各自被拒 + 往返不丢版本 |
| `receipt-refusals` | 17 个回执变异逐个报出指定码 + 正控（真的接线了 ⇒ `pass`）+ 诚实的未接线回执**合法** |
| `wiring-not-derivable` | **负臂（DoD 4）**：四种非证据种类强制 `not-evaluated`/`wired:false`；全绿但未接线 ⇒ `not-evaluated`，声明 `pass` 被拒 |
| `minimal-client` | 空根与真实 store 两次运行；回执永不为 `pass`；同输入字节相同 |
| `dependency-graph` | 每个 PEC 依赖边解析到本 store 内的任务；外部 id = 0；打印完整边清单 |
| `fast-track-independence` | 全 store 无指向不存在 id 的边；契约声明 `blockingEdge: none`；已知为真的边被找到 |
| `doc-consistency` | facts 块双向相等；端点/字段/拒绝码/证据种类/回执键/兼容策略/错误码都在文中；文中不出现模块没有的码 |
| `no-consumer-product-code` | 剥掉注释与字符串后，ClaudeCodeUI 产品标识符 0 次；没有 `claudecodeui` 的 import 说明符；没有 cockpit 组件文件 |

## 12. 错误码（33 个，闭合）

校验器只产出下表里的码；本文件也必须只出现下表里的码（外加模块的真实导出名）。

| 码 | 含义 |
|---|---|
| `HANDOFF_NOT_JSON` | 输入不是可解析的 JSON |
| `HANDOFF_NOT_OBJECT` | 契约不是对象 |
| `HANDOFF_VERSION_UNSUPPORTED` | `contractVersion` 不是本模块认的版本 |
| `HANDOFF_MISSING_SECTION` | 必需段落缺失 |
| `HANDOFF_SECTION_WRONG_TYPE` | 段落类型不符 |
| `HANDOFF_PRODUCER_INVALID` | `producer.repo` 不是 `quay` |
| `HANDOFF_CONSUMER_OWNERSHIP_DRIFT` | 外部归属声明与 `HANDOFF_EXTERNAL_OWNERSHIP` 不一致 |
| `HANDOFF_ENDPOINT_UNKNOWN_KIND` | 未注册的端点种类 |
| `HANDOFF_ENDPOINT_INCOMPLETE` | 端点缺 id/target/module/version/returns/note |
| `HANDOFF_ENDPOINT_DUPLICATE_ID` | 端点 id 重复 |
| `HANDOFF_FIELD_SEMANTICS_DRIFT` | 投影的某个响应键没有被本文档化，或某条字段缺 meaning/consumerRule |
| `HANDOFF_FIELD_UNKNOWN` | 文档化了投影不产出的字段 |
| `HANDOFF_STATE_VOCABULARY_DRIFT` | `states` 与闭合状态集不一致 |
| `HANDOFF_REFUSAL_VOCABULARY_DRIFT` | `refusals` 与投影拒绝码集合不是双向相等 |
| `HANDOFF_COMPATIBILITY_INCOMPLETE` | 兼容策略不是恰好那 5 条，或某条没有 rule |
| `HANDOFF_RECEIPT_SCHEMA_UNKNOWN` | 回执 schema 段缺失或版本/必需键不符 |
| `HANDOFF_WIRING_RULES_INCOMPLETE` | 接线面或可采信证据种类与模块不一致 |
| `RECEIPT_NOT_OBJECT` | 回执不是对象，或缺必需键/数组类型不符 |
| `RECEIPT_SCHEMA_UNSUPPORTED` | `receiptSchema` 不是 `quay-pec-cockpit-receipt/v1` |
| `RECEIPT_CONTRACT_VERSION_UNSUPPORTED` | 回执消费的不是当前交接版本 |
| `RECEIPT_PROJECTION_VERSION_UNSUPPORTED` | 回执消费的不是当前投影版本 |
| `RECEIPT_TIMESTAMP_INVALID` | `emittedAt` 不是毫秒 ISO-8601 UTC |
| `RECEIPT_CONSUMER_INVALID` | `consumer.repo` 缺失或为空 |
| `RECEIPT_VIEW_UNKNOWN` | `consumedViews` 含未注册视图 |
| `RECEIPT_VIEWS_EMPTY` | `consumedViews` 为空（什么都没消费的回执判不了） |
| `RECEIPT_FIELD_UNKNOWN` | `fieldCoverage` 含未注册字段 |
| `RECEIPT_FIELD_STATE_UNKNOWN` | 字段覆盖状态不在 `covered`/`missing`/`not-evaluated` |
| `RECEIPT_WIRING_STATE_UNKNOWN` | 接线状态不在闭合集，或缺 reason |
| `RECEIPT_WIRING_EVIDENCE_UNKNOWN` | 接线证据种类不在闭合集 |
| `RECEIPT_WIRING_EVIDENCE_NOT_ADMISSIBLE` | `wired:true` 引用了不可采信的证据种类，或缺 locator |
| `RECEIPT_WIRING_CONTRADICTION` | `wired` 与 `state` 自相矛盾，或 `wired` 不是布尔 |
| `RECEIPT_STATUS_UNKNOWN` | 回执状态不在闭合集 |
| `RECEIPT_STATUS_MISDECLARED` | 声明的状态与回执自己的读数推导出的状态不一致（`pass` 只能靠推导得到） |
