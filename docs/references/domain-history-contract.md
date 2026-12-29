# Domain-history contract (GOAL-932 / AC-1101)

> **正本**：`packages/quay/src/semantic/domain-history/contract.ts`（types + runtime validator）、
> `capabilities.ts`（零模型能力探测）、`registry.ts`（事实源 / 分析器注册接缝）。
> 本文是**人读参考**；本页两个 JSON 例子由 `--check` 用**发货代码**校验，例子里的
> capabilities 文档必须与发货文档**逐字段相等**，因此本页不会悄悄过期。

## 1. 这是什么

Quay 自己拥有 task / goal / commit / event / attempt 的领域历史分析。**领域历史报告**是那次分析的
产物：一份**带版本、无损**的文档，描述一个工作区在一段时间内的领域。它由 Quay 生成、由 Quay 校验，
一个消费者（例如 Cloudpit）可以用报告里**不透明的、按 scope 限定的**引用与自己的会话做本地 join。

**单向依赖（硬约束）**：Quay ⛔ 不依赖任何消费者的服务、profile、UI、回调或会话内容。本契约里没有
一个字段是回调、是别人 API 的 URL、也不是外来的 DTO。整份不可变报告是权威；它的图投影（PEC graph）
是**可选派生**，永远不是发布的前置。

## 2. 三个版本串，各自回答不同问题

| 常量 | 值 | 何时 bump |
|---|---|---|
| `DOMAIN_HISTORY_SCHEMA` | `quay-domain-history-report/v1` | 文档**形状**有任何破坏性变化 |
| `DOMAIN_HISTORY_CONTRACT_VERSION` | `quay-domain-history-contract/v1` | **语义**变化（哪个状态是什么意思、哪条不变量成立） |
| `DOMAIN_HISTORY_PRODUCER_VERSION` | `quay-domain-history-producer/v1` | **生产者**变化（可复现性） |

读取方拒绝自己不认识的三元组（具名错误，⛔ 不是「尽力而为」）。

## 3. 报告的形状

```
DomainHistoryReport
├─ schema / contractVersion / producerVersion
├─ analysis    { kind, synthesis, modelCalls }          synthesis="none" ⇔ modelCalls=0
├─ identity    workspaceScope · analysisId · runId? · reportId · sourceHash · reportHash
│              · observedThrough? · clocks { event, observed, generated }
├─ selection   mode(all-tasks|roots|closure) · roots · closure? · resolvedIds · exclusions
│              · displayWindow?   ← 显示偏好，**不是**语料过滤器
├─ coverage[]  { source, state, authority, authorityByField[], recordCount?, observedThrough?, diagnostics[] }
├─ taskSemantics  DomainCollection<任务语义>      每字段带 authority
├─ themes         DomainCollection<主题>          多标签 + 成员
├─ relations      DomainCollection<关系>          原始 kind / 方向 / 多证据
├─ developments   DomainCollection<发展>
├─ openItems      DomainCollection<未决项>
└─ comparison?    { subject, basis, fields[], state }   三值，不是布尔
```

**字段集是封闭的**：一个契约不认识的键是具名错误 `unknown-field`，而不是一个被规范化往返
（canonical round-trip）悄悄丢掉的字段。这就是「无损」在代码里的含义。

### 3.1 identity：内容寻址

* `reportHash` = sha256(文档的**规范 JSON**，把两个**派生**字段 `reportHash` / `reportId` 置空)。
* `reportId` = `domain-report:<reportHash 前16位>`。
* 读取方重算：不一致 ⇒ `report-hash-mismatch`（一份被篡改的拷贝永远不能冒充它自称的报告）。
* `sourceHash` = 冻结输入（选择 + 权威 + 读数）的 sha256；`analysisId` 是**分析身份**，与 `runId`
  （底层运行，可为 `null`）和 `reportId`（文档身份）是**三个不同的东西**。

## 4. 六个来源状态 —— 它们不能塌缩（硬规则 3/3b）

| 状态 | 含义 | 强制不变量 |
|---|---|---|
| `absent` | 这个工作区里**没有**这一族 | `recordCount: null` + 具名诊断 |
| `unsupported` | Quay **永不**采集这一族 | `recordCount: null` + 具名诊断 |
| `unimported` | 这一族**存在**，但**采集器尚未接入** | `recordCount: null` + 具名诊断 |
| `truncated` | 采了，但**被截断** | `recordCount: null` + `omitted > 0` |
| `evaluated-zero` | **采了，零条** | `recordCount === 0`，无 reason、无 omitted |
| `evaluated-nonzero` | **采了，有条** | `recordCount > 0` |

判定要点：

* **`absent` ≠ `evaluated-zero`。** 这是本契约最核心的一条：`[]` 既可能是「没有」也可能是「没采」，
  而这两种事实对环境的要求完全不同（前者不改代码，后者要接入采集器）。因此它们**是不同的文档**，
  规范字节不同，且把一个改写成另一个会被 `collection-state-mismatch` 拒绝。
  仓库样例见 `plugin/test/fixtures/domain-history-contract.json` 的
  `relations-omitted-legacy-plantuml`（旧的 plantuml 关系：从未采集）与
  `relations-explicit-empty`（采集了，确实零条）。
* **未被测量的来源不得携带计数值**，尤其不得是 `0`（`coverage-state-mismatch`）。
* **`truncated` 必须说出漏了多少**（`omitted > 0`），否则它不是截断。
* `evaluated` 的集合**不带 reason**（有 reason 说明没采）；没采的集合**必须带 reason**。
* 任何采集过东西的报告必须给出 `identity.observedThrough`（观测截止时刻）——没有截止时刻的读数
  日后无法复读。

## 5. 三个时钟 × 精度（Plan 3）

一个时间读数有两个**正交**的轴：

* `basis`（哪个时钟）：`event`（世界何时发生）/ `observed`（采集器何时读到）/ `generated`（报告何时写出）。
  `identity.clocks` 的三个键**必须**各自声明对应的 basis（写错 ⇒ `clock-basis-mismatch`）：时钟不能被改标签。
* `precision`（知道得多细）：`instant` / `second` / `minute` / `hour` / `day` / `month` / `year` /
  `interval` / `unknown`。粗粒度必须留在粗粒度：`day` 读数的 `at` 必须是 `YYYY-MM-DD`
  （`clock-precision-mismatch`），⛔ 不得补一个午夜时刻来假装知道秒。

**开区间是一种读数，不是一个缺值**：`precision:"interval"` 时 `at: null`，并给
`{start, end, openStart, openEnded}`；`start===null` 与 `openStart===true` 必须同时成立（`end` 同理），
`openEnded:true` 就是「截至 `observedThrough` 仍未结束」。

## 6. 关系是一等公民，不是 claims 字符串（Plan 2）

```json
{
  "relationId": "rel-plantuml-001",
  "kind": "plantuml.arrow|left-to-right",
  "direction": "reverse",
  "from": { "localId": "subj/quay-001", "state": "resolved", "subjectId": "task:quay-001", "label": "task quay-001" },
  "to":   { "localId": "subj/quay-002", "state": "resolved", "subjectId": "task:quay-002", "label": "task quay-002" },
  "labels": ["realizes", "api"],
  "evidence": [ { "evidenceId": "ev-task-001", "…": "…" } ]
}
```

* `kind` 保留**原始**写法（`plantuml.arrow|left-to-right` 不被规范化成 `related_to`）；
  `direction` 显式（`forward|reverse|bidirectional|undirected`），原始方向不被抹平。
* `evidence` 至少一条，可多条 —— 多证据不丢。
* **主体身份分两类**：`localId` 永远在（报告内身份）；`state:"resolved"` 必须有稳定 `subjectId`；
  `state:"unresolved"` 必须 `subjectId:null` 且**仍保留 `localId`**（否则两个未解析主体就分不清了）。
  这两种读法互不冒充：`subject-resolved-without-id` / `subject-unresolved-with-id`。
* 把领域结构塞进 claims 字符串（`claims: ["a --uses--> b"]`）是**具名拒绝**：
  `domain-structure-encoded-in-claims` —— 不可查询、不可校验的结构不算结构。

## 7. 主题（themes）：多标签、无损

一个主题带 `labels[]`（至少一个，同一主题内不得重复：`theme-duplicate-label`）和 `members[]`；
每个成员带自己的 `labels[]`（原样保留，含多标签成员）。主题往返（parse → canonical → parse）后
标签与成员**逐个相等**，成员身份用 `localId` 去重（`theme-duplicate-member`）。
样例文档含 **16 个多标签主题**（其中一个成员自身带 3 个标签）。

## 8. 发展 / 未决项

* `developments[]`：`change` 是**推导**出来的，不是断言的 ——
  `from===null` ⇒ `added`；`to===null` ⇒ `removed`；相等 ⇒ `unchanged`；否则 `changed`。
  自相矛盾 ⇒ `development-change-mismatch`。
* `openItems[]`：`closedAt:null` ⇔ **截至 `observedThrough` 仍未关闭**（开区间读数，`observedThrough`
  必填）；已关闭的项若 `closedAt` 晚于 `observedThrough` ⇒ `closed-after-observation-cutoff`
  （报告不得描述它不可能观测到的关闭）。

## 9. 机械比对：三值

`comparison.fields[].state ∈ {agree, disagree, not-evaluated}`，由两侧读数**推导**：

* 任一侧 `value:null` ⇒ `not-evaluated`（**缺值 ≠ 不一致**，硬规则 6）；
* 否则两侧规范 JSON 相等 ⇒ `agree`，不等 ⇒ `disagree`；
* 整体：只要有一项 `disagree` ⇒ `disagree`；否则只要有一项 `not-evaluated` ⇒ `not-evaluated`；否则 `agree`。
  断言的 `state` 与推导不一致 ⇒ `comparison-state-mismatch`。
* `value:null` 必须配 `authority:"unknown"`（`missing-value-with-authority`）。

## 10. 证据定位器与哈希（Plan 3）

```
EvidenceLocator { workspaceScope, source, ref, selector? }
EvidenceSpan    { start, end, rawHash, excerpt? , excerptHash? }
```

* `workspaceScope` **必须**等于报告的 scope ⇒ 否则 `evidence-scope-mismatch`
  （报告不能引用别的 workspace 的字节）。
* `ref` 是**工作区相对**句柄：不得是绝对路径（`locator-absolute`）、不得带 scheme（`locator-scheme`）、
  不得含 `..`（`locator-traversal`）、不得含 `~`（`locator-home`）、不得含 NUL（`locator-nul`）。
* `rawHash` = 该 span 原始字节的 sha256；`excerpt` 与 `excerptHash` **同进同出**
  （`excerpt-hash-pairing`），且 `sha256(excerpt) === excerptHash`（`excerpt-hash-mismatch`）——
  引用了一段文字就必须能被字节校验。`excerpt:""`（在但为空）与 `excerpt:null`（不携带）是两件事。
* 证据只能引用**被评估过**的来源：`coverage` 缺这一族 ⇒ `coverage-missing-for-source`；
  `absent` 的族 ⇒ `evidence-cites-absent-source`（那里没有字节可引）。

## 11. 分页游标（cursor）

```
DomainCursor { schema, workspaceScope, analysisId, reportHash, querySnapshot, position }
```

游标绑定四件东西：**scope**、**analysis**、**报告字节**、**查询快照**。验证结果是**枚举**，不是布尔：

`ok` · `cross-scope` · `foreign-analysis` · `foreign-report` · `foreign-query` · `malformed`

⇒ 一份报告被重新生成后，旧游标是 `foreign-report`，⛔ 绝不会悄悄翻到新报告的第 2 页。

## 12. 零模型能力探测

```
quay report capabilities [--kind <report-claims|domain-history>] [--json]
```

* 文档**从注册表派生**（`kinds` 来自分析器注册表、每个来源行来自事实源注册表、`contract` 块来自
  `describeDomainContract()`）—— 本文件与 CLI 都没有第二份「我们支持什么」的清单。
* 合同阶段：发货的事实源注册表**没有任何采集器**，所以每一族都是 `unimported`；
  `domain-history` 这个 kind 把 `contract-validate` / `capabilities` 声明为 `implemented`，
  把 `run` / `publish` 声明为 **`unsupported`** —— 「合同可用」 不能被读成 「生成器可用」。
* `--kind` 是**寻址**不是过滤（文档仍列出全部 kind）；未知 kind ⇒ `unknown-kind`，
  契约内但未注册 ⇒ `unregistered-kind`，两者都是**非零具名拒绝**，⛔ 不是空 `kinds` 的成功文档。
* 零副作用：不解析 provider、不读 store、不初始化 run、不写 `latest.json`、不 spawn launcher。
  声明在 `sideEffects` 里，但**证据**是它自己的子进程臂（空 PATH + 哨兵二进制不触发 + 工作区树无变化）。

## 13. 具名拒绝一览（fail-closed）

| code | 触发 |
|---|---|
| `schema-mismatch` / `contract-version-mismatch` / `producer-version-mismatch` | 版本三元组不符 |
| `unknown-field` | 封闭字段集之外的键（无损前提） |
| `source-state-unknown` / `field-authority-unknown` / `clock-basis-unknown` / `clock-precision-unknown` | 词表外 |
| `collection-state-mismatch` / `coverage-state-mismatch` | 状态与计数/条目/原因不一致 |
| `collection-state-missing-reason` / `coverage-state-missing-diagnostic` | 没采却不说为什么 |
| `truncated-without-omission` | 截断却没有 `omitted > 0` |
| `observed-through-missing` / `observed-through-mismatch` | 有读数却没有（或与 observed 时钟不符的）截止时刻 |
| `report-hash-mismatch` / `report-id-mismatch` | 内容地址不复原 |
| `evidence-scope-mismatch` / `locator-*` / `excerpt-hash-*` | 定位器与哈希安全 |
| `domain-structure-encoded-in-claims` | 领域结构被塞进 claims |
| `display-window-affects-corpus` | 显示窗口声称过滤语料 |
| `comparison-state-mismatch` / `development-change-mismatch` | 推导值被断言覆盖 |
| `subject-resolved-without-id` / `subject-unresolved-with-id` | 主体身份两类互扰 |
| `cursor-*` / `cross-scope` / `foreign-*` | 游标绑定不符 |
| `unknown-kind` / `unregistered-kind` | 能力探测寻址失败 |

## 14. 已校验的例子

下面两个代码块由 `node scripts/analysis/domain-history-contract.mjs --check` **用发货代码**校验：
报告例子必须被 `validateDomainReport` 接受；capabilities 例子必须与 `buildCapabilitiesDocument()`
的当前输出**逐字段相等**（所以它一过期，判据就红）。

```json domain-history-report
{
  "schema": "quay-domain-history-report/v1",
  "contractVersion": "quay-domain-history-contract/v1",
  "producerVersion": "quay-domain-history-producer/v1",
  "analysis": {
    "kind": "domain-history",
    "synthesis": "none",
    "modelCalls": 0
  },
  "selection": {
    "mode": "all-tasks",
    "roots": [],
    "closure": null,
    "resolvedIds": [
      "quay-001"
    ],
    "exclusions": [],
    "displayWindow": null
  },
  "coverage": [
    {
      "source": "task",
      "state": "unimported",
      "authority": "unknown",
      "authorityByField": [],
      "recordCount": null,
      "observedThrough": null,
      "diagnostics": [
        "the task collector ships in a later cohort task; this document only fixes the shape"
      ]
    }
  ],
  "taskSemantics": {
    "state": "unimported",
    "reason": "no collector ships at the contract stage",
    "items": [],
    "omitted": null
  },
  "themes": {
    "state": "unimported",
    "reason": "no collector ships at the contract stage",
    "items": [],
    "omitted": null
  },
  "relations": {
    "state": "unimported",
    "reason": "no collector ships at the contract stage",
    "items": [],
    "omitted": null
  },
  "developments": {
    "state": "unimported",
    "reason": "no collector ships at the contract stage",
    "items": [],
    "omitted": null
  },
  "openItems": {
    "state": "unimported",
    "reason": "no collector ships at the contract stage",
    "items": [],
    "omitted": null
  },
  "comparison": null,
  "identity": {
    "workspaceScope": "ws:0f1e2d3c4b5a6978",
    "analysisId": "analysis/domain-history-example/v1",
    "runId": null,
    "reportId": "domain-report:ef9e9c4a4b53f76a",
    "sourceHash": "0000000000000000000000000000000000000000000000000000000000000000",
    "reportHash": "ef9e9c4a4b53f76ad3669012f79ad354164ea820a710502e11ceb88a77fd2e17",
    "observedThrough": null,
    "clocks": {
      "event": {
        "basis": "event",
        "precision": "unknown",
        "at": null,
        "interval": null
      },
      "observed": {
        "basis": "observed",
        "precision": "unknown",
        "at": null,
        "interval": null
      },
      "generated": {
        "basis": "generated",
        "precision": "second",
        "at": "2026-12-30T00:00:00Z",
        "interval": null
      }
    }
  }
}
```

```json domain-history-capabilities
{
  "schema": "quay-report-capabilities/v1",
  "command": "report capabilities",
  "contractVersion": "quay-domain-history-contract/v1",
  "producerVersion": "quay-domain-history-producer/v1",
  "evaluated": true,
  "defaultKind": "report-claims",
  "requestedKind": null,
  "kinds": [
    {
      "kind": "report-claims",
      "schema": "quay-report/v1",
      "isDefault": true,
      "state": "implemented",
      "registrationId": "analyzer/claims-grounded-report/v1",
      "operations": [
        {
          "operation": "run",
          "state": "implemented",
          "note": "GOAL-920's report run (deterministic claims path and the optional Claude map/reduce path) is the shipped default."
        },
        {
          "operation": "validate",
          "state": "implemented",
          "note": "validateReport re-derives citations, versions, snapshot and freshness for a written claims report."
        },
        {
          "operation": "publish",
          "state": "implemented",
          "note": "The write phase installs the immutable report and may move latest.json when eligibility holds."
        },
        {
          "operation": "capabilities",
          "state": "implemented",
          "note": "This probe."
        }
      ],
      "sources": [
        {
          "source": "task",
          "state": "unimported",
          "registrationId": null,
          "note": "task: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "goal",
          "state": "unimported",
          "registrationId": null,
          "note": "goal: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "commit",
          "state": "unimported",
          "registrationId": null,
          "note": "commit: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "event",
          "state": "unimported",
          "registrationId": null,
          "note": "event: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "attempt",
          "state": "unimported",
          "registrationId": null,
          "note": "attempt: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "session-ref",
          "state": "unimported",
          "registrationId": null,
          "note": "session-ref: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        }
      ]
    },
    {
      "kind": "domain-history",
      "schema": "quay-domain-history-report/v1",
      "isDefault": false,
      "state": "planned",
      "registrationId": "analyzer/domain-history-contract/v1",
      "operations": [
        {
          "operation": "contract-validate",
          "state": "implemented",
          "note": "validateDomainReport / validateCapabilitiesDocument / validateContractFixture ship with this contract."
        },
        {
          "operation": "capabilities",
          "state": "implemented",
          "note": "This probe advertises the domain kind honestly (contract yes, generator no)."
        },
        {
          "operation": "run",
          "state": "unsupported",
          "note": "No domain-history generator ships at the contract stage — the shared report runtime and the task-theme synthesis cohort tasks register it; until then a run request is refused by name, never answered with an empty report."
        },
        {
          "operation": "publish",
          "state": "unsupported",
          "note": "A domain report cannot be published before it can be generated."
        }
      ],
      "sources": [
        {
          "source": "task",
          "state": "unimported",
          "registrationId": null,
          "note": "task: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "goal",
          "state": "unimported",
          "registrationId": null,
          "note": "goal: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "commit",
          "state": "unimported",
          "registrationId": null,
          "note": "commit: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "event",
          "state": "unimported",
          "registrationId": null,
          "note": "event: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "attempt",
          "state": "unimported",
          "registrationId": null,
          "note": "attempt: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        },
        {
          "source": "session-ref",
          "state": "unimported",
          "registrationId": null,
          "note": "session-ref: the contract defines this family, but NO collector ships in the contract stage — the reading is `unimported` (「存在但未接入」), which is not `evaluated-zero` (「采集了，零条」) and not `unsupported` (「永不采集」)."
        }
      ]
    }
  ],
  "contract": {
    "reportSchema": "quay-domain-history-report/v1",
    "contractVersion": "quay-domain-history-contract/v1",
    "sourceKinds": [
      "task",
      "goal",
      "commit",
      "event",
      "attempt",
      "session-ref"
    ],
    "sourceStates": [
      "absent",
      "unsupported",
      "unimported",
      "truncated",
      "evaluated-zero",
      "evaluated-nonzero"
    ],
    "fieldAuthorities": [
      "ref",
      "worktree",
      "collector",
      "mixed",
      "unknown"
    ],
    "clockBases": [
      "event",
      "observed",
      "generated"
    ],
    "clockPrecisions": [
      "instant",
      "second",
      "minute",
      "hour",
      "day",
      "month",
      "year",
      "interval",
      "unknown"
    ],
    "relationDirections": [
      "forward",
      "reverse",
      "bidirectional",
      "undirected"
    ],
    "selectionModes": [
      "all-tasks",
      "roots",
      "closure"
    ],
    "collections": [
      "taskSemantics",
      "themes",
      "relations",
      "developments",
      "openItems"
    ],
    "comparisonStates": [
      "agree",
      "disagree",
      "not-evaluated"
    ],
    "cursorStates": [
      "ok",
      "cross-scope",
      "foreign-analysis",
      "foreign-report",
      "foreign-query",
      "malformed"
    ]
  },
  "sideEffects": {
    "modelCalls": "none",
    "runWrites": "none",
    "latestWrites": "none"
  }
}
```

## 15. 本契约**不**声称什么

* ⛔ 不声称任何采集器已接入（`unimported` 就是 `unimported`）。
* ⛔ 不声称领域历史**生成器**已实现（`run` / `publish` = `unsupported`）。
* ⛔ 不声称模型质量、发布完成或安装可用 —— 这些是后续任务各自的可运行判据。
* 只声称：**形状与语义可校验、状态不塌缩、拒绝具名**，且判据与本文共享同一份发货代码。
