# PEC 主题身份与谱系（`quay-pec-theme-identity/v1`）

> **正本**：`packages/quay/src/semantic/graph/theme-identity.ts`（类型 + 解析器 + 谱系重放）。
> 本文件是它的人读版本，**不是自证的**：`scripts/analysis/pec-003-005-graph-history.mjs --check
> --segment pec-004` 的 `pec-004:doc-alignment` 臂会机械比对两侧 —— 本节出现的路径、版本号、
> 三个身份状态、九种事件 kind、三种锚点 kind 全部取自模块自己的常量；写错一个词它立刻变红。
> ADR-004：散文会被改写掉，可重读的断言不会。

## 0. 这份契约要防止的三件事

| 反面 | 现实来源 | 本契约的拒绝方式 |
|---|---|---|
| **每次报告都换一个主题名字 ⇒ 同一主题被当成新主题** | 主题的 `key`/`title` 由模型每轮重写；同一课题在两次报告里可能叫两个名字 | id **只由锚点集合派生**（`themeIdentityIdFor` 只接受一个参数：锚点）。名字改写只产生一条 `renamed` 事件并把旧名留在 `aliases` 里 |
| **真实变化被伪装成「新主题」** | 两个课题合并、一个课题拆开，若各自拿到新 id，历史就被抹掉了 | 合并只能通过 `merged_into`、拆分只能通过 `split_from` 表达，两者都在 `from` 里点名前驱 |
| **判不出来时悄悄发一个新的「看起来一样」的身份** | 「差不多重合」是最容易被静默当成「同一个」的情形 | 无法确认身份 ⇒ `unresolved`，带 `reason`、候选身份与其锚点，**且不分配任何 id**（硬规则 3b：无法评估不得与合格同形） |

## 1. 身份键与锚点

**锚点 = 可核对、且不随措辞漂移的引用**。三种 kind（闭合集 `THEME_ANCHOR_KINDS`）：

| kind | 形态 | 说明 |
|---|---|---|
| `task` | `task:<taskId>` | 该主题声称包含的任务 |
| `commit` | `commit:<sha>` | 该主题指向的一次提交（V1 已支持解析，但当前没有载体产出它 —— 见 §6） |
| `section` | `section:<taskId>#<section>` | 该主题引用的任务段落。**只到「任务 + 段落名」，不含行号**：正文一改行号就动，行号是引用细节，不是身份锚点（行号仍保留在 `evidenceRefs` 里，作为可回查的引用） |

锚点的规范化（`canonicalAnchors`）是 **trim → 去重 → 排序**；格式不对（`"task-alpha"` 这种裸 id、
空串）一律抛 `THEME_ANCHOR_INVALID`，**不允许从一个说不清的输入里算出一个看起来稳定的 id**。

**id 派生**：`theme-id:` + `sha256(锚点集合按行拼接).slice(0,16)`。因此

- 同一锚点集合的任何顺序 → 同一 id；
- 任一锚点增删 → 不同 id（**这就是为什么「加了一个任务」必须靠 ledger 保号，见 §5 `anchors_extended`**）；
- 空锚点集合 → **拒绝**，不允许「无锚点但有 id」的 anchored 身份。

**临时 id**：没有任何锚点的主题只能用 `theme-key:` + `sha256(声明的 key)` 的临时 id，状态是
`proposed`。它与 `theme-id:` 前缀不同，就是为了让人一眼看出「这个 id 不是锚出来的」：`proposed`
身份在 key 被改写时会换成另一个临时 id —— 这是 V1 明确不承诺的部分（§6）。

## 2. 三个状态（闭合集 `THEME_IDENTITY_STATES`）

| 状态 | 含义 |
|---|---|
| `anchored` | 由非空锚点集合解析出来的身份。名字改写不影响它 |
| `proposed` | **没有任何锚点**的主题：临时 id（`theme-key:`），只代表本轮模型的声明，不得冒充机械结论 |
| `unresolved` | 一次**观测**的判定结果，不是身份的属性：它进 `ledger.unresolved[]`，携带原因与候选锚点，**没有 id** |

「没有证据的主题只能标 `proposed`」是 Plan 4 的机械形式：`pec-004:proposed` 臂断言
「存在锚点为空的 `anchored` 记录」或「`anchored` 记录没有 `evidenceRefs`」任何一种都变红。

## 3. 事件与谱系（闭合集 `THEME_EVENT_KINDS`）

只有**改变状态**的观测才写日志；「本轮什么都没变」不写事件（否则日志会被 no-op 淹没，`MAX_THEME_EVENTS`
截断就会先吃掉真正重要的事件）。

| kind | 何时写 | `from` 里放什么 |
|---|---|---|
| `created` | 出现一个新身份（锚点全不相交），或一个 `proposed` 身份首次出现 | 空 |
| `renamed` | 锚点不变、`key`/`title` 变了 | 空；旧名进 `aliases` |
| `anchors_extended` | 身份**保号**、锚点集合变大（加了一个任务） | 空 |
| `anchors_retired` | 身份**保号**、锚点集合变小（丢了任务，且没有别处认领） | 空 |
| `merged_into` | 一个观测吞掉 ≥2 个既有身份：两个课题变成一个 | 每个前驱各写一条，`from:[前驱]` |
| `split_from` | 一个既有身份被 ≥2 个**互不相交**的碎片取代：一个课题拆成两个 | 每个子身份一条，`from:[父]` |
| `retired` | 本轮没有任何主题携带这个身份的锚点（课题消失，或被拆分取代） | 拆分取代时放子身份 |
| `unresolved` | 一次观测判不出来（部分重合 / 被两个主题同时认领）。同一个锚点集合 + 同一个原因只写一次 | 候选身份 |
| `resolved` | 一次**显式决策**（§7）或一个已 `retired` 的身份重新出现 | 空 |

每条事件都带 `evidenceRefs`：合并/拆分事件里装的是**前驱身份与本次观测的原始引用并集**，
所以「为什么这两个课题被合成一个」可以回查到具体任务段落，而不是只有一句结论（AC4）。

## 4. ledger 文件与读写状态

- **路径**：`<workspaceRoot>/.quay/semantic-graph/theme-identities.json`（单文件、原子写：先写
  `*.tmp-<pid>-<rand>` 再 rename）。唯一入口是 `themeIdentityFileFor(root)`，调用方不得自行拼路径。
- **为什么是独立文件而不是 `graph-store.json` 里的一个字段**：graph store 的行是**内容派生**的
  （同一切片重复 ingest 会收敛），而身份分配器是**有状态的**（一个 id 要能在锚点增加时保号，
  纯内容哈希做不到）。把分配器放进内容派生的 store 里，会让「重放」变成「重算」，
  也让重复 ingest 变成有副作用的操作。两者相邻而不相嵌。
- **文件形状**：`{ schemaVersion, workspaceScope, createdAt, updatedAt, runCount, identities, unresolved,
  events, eventsTruncated, nextSeq }`，`identities` 是以 id 为 key 的 map（id 即去重键）。
- **版本**：`schemaVersion` 当前是 `quay-pec-theme-identity/v1`。读到别的版本 ⇒
  `unsupported-version`（**不是** `absent`：数据在，是读不了；两种情况要两种修法）。
- **四个读态**（`THEME_IDENTITY_READ_STATES`）：`ok` / `absent`（还没有 ledger，真实读数）/
  `unreadable`（文件在但读不成 ledger）/ `unsupported-version`。**只有 `ok` 带 ledger**：
  读不懂时返回空 ledger 会让下一次解析把每个 id 重新分配一遍。
- **日志上限**：`MAX_THEME_EVENTS` 行。触顶后丢最旧的并把 `eventsTruncated` 置真；
  `replayThemeLineage` 见到 `eventsTruncated` 直接 `not-evaluated` —— 半条历史不能冒充整条历史。

## 5. 匹配规则（无阈值的包含关系）

匹配**只用集合包含**，没有任何「重合度 ≥ 0.7」之类的旋钮：那种常数是本仓库从未测量过的量，
设它就是硬规则 4 推论禁止的「凭空设阈值」。包含关系要么成立要么不成立。

观测的锚点集合 `S`，既有身份集合 `P`：

| 关系 | 判定 |
|---|---|
| 存在 `P.anchors == S` | 同一身份（名字变了 → `renamed`） |
| 存在若干 `P.anchors ⊂ S` | 该身份吞掉了它们：1 个 → `anchors_extended`；≥2 个 → `merged_into` |
| 唯一 `P` 满足 `S ⊂ P`，且没有第二个碎片 | 身份丢锚点：保号 + `anchors_retired` |
| ≥2 个互不相交的 `S` 都是某个 `P` 的真子集 | **拆分**：每个碎片拿新 id + `split_from` |
| 部分重合（谁也不包含谁），或被两个观测同时认领，或碎片互相重叠 | `unresolved`（带候选与原因） |
| 完全不相交 | `created` |

**活身份优先于死身份**：先与未 `retired` 的身份匹配，只有当活身份与这次观测的锚点**毫无关系**时，
才回头看 `retired` 的（课题消失后又回来 ⇒ 认回原 id，写 `resolved`）。没有这条顺序，
「合并之后再拆开」会被读成「两个老 id 回来了」，`split_from` 就永远不会出现，谱系也解释不了变化。

**一条不确定就整体不确定**：一个身份被两个观测同时认领（例如两个主题都声称是它），两个观测都
变 `unresolved`，而不是让先处理的赢。被争议的身份**不会被 retire**——「没有主题携带它的锚点」
此时是假话。

## 6. V1 的承诺边界（这一段是 DoD 3 的机械对象）

- **已锚定（`anchored`）主题的 id 不漂移**：同一输入重跑、全部名字改写、报告重新生成，都不改变它。
  这是 V1 唯一的稳定承诺，`pec-004:rerun-stability` 与 `pec-004:live-sample` 两个臂分别用 fixture
  与 plantuml-js 真实切片验证。
- **V1 不承诺跨报告的全量稳定**：跨报告时，一个主题的任务集合会变（新增任务、任务完成）。集合变大时
  靠 ledger 保号（`anchors_extended`）；**但只有当 ledger 在场并且能匹配上时**才保号。丢掉 ledger
  或首次见到某个主题，同一主题可能得到一个新 id —— 本版本不假装能跨报告重建完整谱系。
- **`proposed` 的临时 id 的稳定性不在承诺之内**：它由声明的 key 派生，key 被改写就换 id。
  这是诚实的：没有锚点就没有可比对的东西，声称它稳定才是撒谎。
- **无法确认身份时输出 `unresolved`，不新建「看起来一样」的主题**：凡未锚定清楚、或部分重合、
  或被重复认领的观测，一律 `unresolved` 并列候选，**不得**被强行分配同一个 id，也不得被静默发一个新 id。
- **`commit` 锚点**：解析层支持，但 V1 没有载体把它接出来（报告的 `developments[]` 不带 commit）。
  这是「能力存在、尚未被真实数据喂过」的诚实状态，不是「已生效」。

## 7. 未决观测与显式决策

`unresolved` 观测默认在每次重跑时保持未决（机器不得自行猜测）。唯一的出口是 **`ThemeDecision`**，
且只有两种，二者都写进日志：

| 决策 | 效果 | 事件 |
|---|---|---|
| `{anchors, action:"create"}` | 声明这些锚点是**新课题** | `created`（note 说明是决策产生的） |
| `{anchors, action:"assign", id}` | 声明这些锚点属于既有 id `id` | `resolved` |

决策按**规范锚点集合**匹配；`assign` 指向不存在的 id ⇒ `THEME_DECISION_INVALID`（不是静默忽略）。

## 8. 消费者符号表（逐个是模块真实导出）

| 符号 | 用途 |
|---|---|
| `themeIdentityIdFor` / `provisionalIdentityIdFor` | 两种 id 的派生（锚点 / 声明 key） |
| `canonicalAnchors` / `taskAnchor` / `commitAnchor` / `sectionAnchor` | 锚点规范化与构造 |
| `themeAnchorProjections`（`graph-store.ts`） | 从 store 投影出「主题 → 任务 + 段落」，`belongs_to` 连接只在这里定义一次 |
| `observationsFromStore` / `observationsFromProjections` | 投影 → 解析器输入 |
| `resolveThemeIdentities` | 解析（活身份优先、包含关系、事件、未决） |
| `replayThemeLineage` | **只**从事件日志重建身份与谱系；与账本不一致 ⇒ `not-evaluated` |
| `themeIdentityReadings` | 读数（身份数、状态数、事件 kind 计数、截断标志） |
| `identityOfObservation` | 单个观测的答案：`anchored` / `proposed` / `unresolved`（后者 `id:null`） |
| `createThemeIdentityLedger` / `readThemeIdentityLedger` / `writeThemeIdentityLedger` / `serializeThemeIdentityLedger` | ledger 生命周期 |
| `THEME_IDENTITY_LAYOUT` / `THEME_IDENTITY_SCHEMA_VERSION` / `THEME_IDENTITY_READ_STATES` / `THEME_IDENTITY_STATES` / `THEME_EVENT_KINDS` / `THEME_ANCHOR_KINDS` / `MAX_THEME_EVENTS` | 常量（本文所有路径/版本/词表都取自这里） |

判定与证据入口：

- 测试：`plugin/test/pec-theme-identity.test.mjs`（重跑稳定、改名稳定、merge、split、unresolved、
  proposed、谱系重放与拒读）。
- 检查器：`node scripts/analysis/pec-003-005-graph-history.mjs --check --segment pec-004`。
