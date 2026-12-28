# PEC-001 — Quay ↔ ClaudeCodeUI 边界审计（只读）

> 机器可读正本：`docs/analysis/pec-001-boundary-audit.json`
> 可执行校验：`node scripts/analysis/pec-001-boundary-audit.mjs --check`
> 本文是那份 JSON 的**人读摘要**，不是第二份事实来源。两者冲突时以 checker 重读生产载体的读数为准。

## 0. 这份审计在测什么

PEC 后续每一项能力都必须站在**已经存在的**能力上。此前跨会话讨论暴露了三个最容易重复建设的对象：

1. GOAL-920 的全历史报告，以及它那个 **display-only 的 `frozenAt` 展示窗口**；
2. GOAL-923 / GOAL-929 的语义抽取与 direct-HTTP transport；
3. ClaudeCodeUI 自己的 **THSR 任务历史路径**（含 theme-development SVG）。

本审计只做**只读**：不写产品代码、不启动并行系统、不改任何别的 Goal。

**判据本身是可取假的**：checker 把 JSON 当**声明**，逐条回到两个仓库的**生产载体**上重读——
文件缺失、frontmatter 字段漂移、符号只出现在注释里、载体根本不存在，都会让 `--check` 变红。
`--check` 还内置 **negative control**：7 个内存变异（翻一个 THSR 状态、删一个 THSR 源、
把 `frozenAt.displayOnly` 取反、把 Fast Track UI 归属改成 quay、把某个能力指向不存在的载体、
把 mustNotRebuild 缩到 1 条、抹掉某个源的 `doesNotCover`）**必须每一发都打红**；
哪一发没打红，就说明那条判据只是装饰，整轮直接失败。

## 1. 复现（本机实测读数）

```
$ node --no-warnings scripts/analysis/pec-001-boundary-audit.mjs --check
  repo quay: /data/home/yale/work/quay-worktrees/PEC-001
  repo claudecodeui: /home/yale/work/claudecodeui
  [pass] schema                        (sources=32)
  [pass] coverage-declared
  [pass] sources-frontmatter           (frontmatterCompared=20)
  [pass] sources-source-symbol         (symbolProbes=33)
  [pass] thsr-completeness             (thsrOnDisk=11 thsrClaimed=11)
  [pass] ownership                     (claims=13)
  [pass] capabilities                  (capabilities=18)
  [pass] time-coordinates              (derivedBasis=true derivedPerItemTimestampsFalse=true)
  [pass] must-not-rebuild              (entries=6)
  [pass] matrices                      (gaps=6 costRows=5 risks=5 reuseRows=12)
  [pass] pec-boundaries                (covered=12)
  [pass] self-bite                     (mutations=7)
verdict: pass (exit 0)

$ node --no-warnings scripts/analysis/pec-001-boundary-audit.mjs --negative-control
negative-control: PASS — all 7 mutation(s) bit   (exit 0)
```

**不在本机装 ClaudeCodeUI 的宿主上**，同一条命令返回 `not-evaluated` / **exit 3**，不是 pass：

```
$ node --no-warnings scripts/analysis/pec-001-boundary-audit.mjs --check --ccui-root /tmp/no-such-ccui
  … sources-frontmatter / thsr-completeness / ownership / capabilities / must-not-rebuild / self-bite 均 [not-evaluated]
verdict: not-evaluated (exit 3)
```

这条四态纪律（pass / fail / not-evaluated / usage-error）是**硬规则 3b** 的要求：
「读不懂输入」不得返回与「合格」同形的值。**搜不到 ≠ 不存在**（硬规则 5）——每个来源都必须
同时声明 `covers`（为什么读它）和 `doesNotCover`（**没有**读它来回答什么）。

## 2. 时间坐标：`frozenAt` 是 display-only 展示窗口，不是逐项时间线（AC3）

**从代码重读出来的事实**（不是本审计的说法）：

- `packages/quay/src/serve/report-ui.ts` 的代码里声明 `timeBasis: "report.frozenAt"`（:96）与
  `perItemTimestamps: false`（:226）。
- 不可变 `ReportDocument` 只有**一个**时间坐标：`frozenAt`（外加 `generatedAt`）。
- `ReportTaskRow` / `ReportSectionRow` / `ReportItem` **没有任何时间类型字段**——checker 会解析这三个
  interface 的字段体并在发现 `at|date|time|timestamp|createdAt|updatedAt|occurredAt|observedAt|ts`
  时判红。

**语义后果**：展示窗口是在**已经生成的不可变报告**之上做视图过滤——含 `frozenAt` 的窗口显示全量，
不含则整片隐藏；它**从不改动**报告文件、冻结快照、抽取缓存或生成计划。
所以它**不可能**被拉宽成「某个观察时刻系统知道什么」的时间回退查询（PEC-005 需要自己的
observed-time 载体，而不是重解释这个窗口）。

**Fast Track 的 UI 所有权在 ClaudeCodeUI**——Quay 只交付投影/契约与它自己的 Web UI 报告页，
不建第二个 Cockpit。

## 3. 归属矩阵（谁拥有哪个事实）

| 对象 | 归属 | 载体（重读证据） |
|---|---|---|
| section 级语义抽取（契约 / 指纹 / 内容寻址缓存） | **quay** | `packages/quay/src/semantic/section-contract.ts` |
| 全历史报告生成（冻结→map/reduce→不可变报告+引用校验） | **quay** | `packages/quay/src/report/report-service.ts` |
| 报告控制面 + latest 晋升（plan/run/status/cancel/show/latest/validate/preview） | **quay** | `cli/report.ts` + `mcp-handlers.ts`（8 个 MCP 工具，CLI/MCP 全对等） |
| 展示窗口及其时间基准 | **quay** | `serve/report-ui.ts` |
| 语义 warmup 连续 drain / 冷启动 / 可恢复 | **quay** | `cli/semantic-warmup.ts` |
| direct-HTTP batch transport | **各仓各自**（**已有两份，互不共享 ABI**） | quay: `createHttpAnthropicWarmupCallFn`；ccui: `completeLlm` |
| THSR 报告存储路径 `.quay/task-history-reports/<runId>/` | **claudecodeui** | `task-history-report.service.ts`（`REPORT_RUNS_DIRNAME`）；Quay 对该路径**零引用** |
| THSR 快照/冻结/机械基线（AC-500, THSR-001） | **claudecodeui** | `tasks/THSR-001.md` |
| THSR 结构化语义生成：themes / developments / open items（AC-501, THSR-002） | **claudecodeui** | `task-history-generation.service.ts` |
| THSR 主张校验 + 人工裁决队列（AC-502, THSR-003） | **claudecodeui** | `tasks/THSR-003.md` |
| Cockpit 任务历史呈现 + theme-development SVG（AC-503, THSR-004 + SVG gap） | **claudecodeui** | `src/modules/quay/task-history/themeDevelopmentGraph.tsx` |
| inference profile 设置 + write-only token + Settings UI（THSR-010/011） | **claudecodeui** | `tasks/THSR-010.md` / `THSR-011.md` |
| 语义图平面（契约/存储/主题身份/观察时间/residual/投影） | **quay（PEC 新建）** | `tasks/PEC-002.md`..`PEC-009.md` |

**两份报告结构上不同**（这是最容易踩空的地方）：Quay 的 `ReportDocument` 是
`tasks → sections → items(kind ∈ summary|claim|entity|open-question|section)` + 引用；
ClaudeCodeUI 的 THSR 报告是 `themes + relations(precedes|complements|same-theme) + developments`。
**各自都缺对方的核心概念**——把任何一份当成「图已经有了」都是重复建设的起点。

## 4. 复用矩阵（PEC 该站在什么上面）

| 行 | 复用 | ⛔ 禁止重建 |
|---|---|---|
| **PEC-002** 图契约 | section 契约 + `buildTaskSemanticKeys` 指纹作为节点锚点；`CitationRef`（含 `sourceHash`）作为证据引用类型 | 第二个 task body 解析器；第二种证据引用类型 |
| **PEC-003** 图存储 | 报告 run 载体与 warmup 的「原子写 + journal」惯用法；在 `.quay/` 下另选**不会与 `task-history-reports/` 碰撞**的子目录 | 外部图数据库；ClaudeCodeUI 的 THSR 存储 |
| **PEC-004** 主题身份 | 内容寻址 + `sourceHash` 的稳定身份纪律 | 第二套内容寻址 |
| **PEC-005** 时间回退 | 冻结快照重放惯用法；**明确不复用展示窗口** | 给 `ReportItem`/`ReportTaskRow` 补时间字段（那会让一份诚实的 schema 宣称它有它没有的时间线） |
| **PEC-006** claim/residual | 报告里 `open-question` 这一 item kind（只读消费） | ClaudeCodeUI 的人工裁决队列（那是**另一仓的记录存储**，不是 Quay 任务） |
| **PEC-007** 状态评估 | 通过 Provider ABI 读 Quay 任务状态/生命周期事实 | 第二套任务状态模型；从报告散文反推状态 |
| **PEC-008** 投影 API | `serve/report-ui.ts` 作为 Quay 自己 UI 的渲染位置（新增**读取器**） | `serve/` 下的第二个报告生成器；Cockpit 克隆 |
| **PEC-009** 规模验证 | 真实任务 store 作为被测对象；`scripts/analysis` 既有计时惯用法 | 新的 benchmark 框架；拍脑袋的数值门槛 |
| **PEC-010** 交接面 | **契约**（版本化投影 + 回执格式 + Quay 侧可执行校验） | 在 Quay 写 ClaudeCodeUI 产品代码；伪造跨项目 `depends_on` |
| **PEC-011** 上下文包 | PEC-008 的投影；报告引用/证据引用形态 | ClaudeCodeUI 的会话 UI；自动注入外部会话 |
| **PEC-012** 决策提案 | 显式确认后用 task ABI 建真任务；提案本身**不是**任务、不进 ready pool | 第二套任务存储；自动晋升 |
| **PEC-013** 多项目验收 | ClaudeCodeUI 真实报告 store + SVG 作为被观察的视觉面；plantuml-js / ClaudeCodeUI / Quay 三份真实 store 作为对象 | 重建 SVG、卡片列表、Cockpit 路由；把「文件存在」当视觉验收 |

## 5. 缺口矩阵

| # | 缺口 | 为何是要害 | 影响 |
|---|---|---|---|
| **G1** | Quay 报告只有**一个**时间坐标（`frozenAt`），**没有**逐项时间戳 | 「某时刻系统知道什么」今天**无法回答**；把窗口当时间线就会造出假证据 | PEC-005 / PEC-008 |
| **G2** | 已有**两份**独立 direct-HTTP transport（quay 的 opt-in warmup carrier / ccui 的 `completeLlm`），无共享 ABI、无共享质量证据 | PEC 再造一份就是三重重复；而 GOAL-929 的非目标明确禁止改默认 transport | PEC-010 / PEC-011 |
| **G3** | Quay **没有** `task-history-reports` 载体；该路径属 ClaudeCodeUI，且就落在项目 `.quay/` 里、紧邻 Quay 自己的运行时载体 | 碰撞面：PEC-003 若共用该目录就会写出两份同一 store 的真相 | PEC-003 / PEC-008 / PEC-010 |
| **G4** | 两份报告 schema **结构不同**（items+citations vs themes+relations+developments） | 把任一份读成"图已经有了"⇒ 契约建立在不存在字段上 | PEC-002 / PEC-006 / PEC-008 |
| **G5** | GOAL-920 仍是 `active`（GOAL-923/929 已 `achieved`） | 契约别把还在动的平面当final；要钉版本 | PEC-002 / PEC-008 |
| **G6** | 主题关系词汇（`precedes`/`complements`/`same-theme`）**只**存在于 ClaudeCodeUI 的 schema 与校验器 | PEC 可以**采纳**这套有证据、已校验的词汇，但不能声称它来自 Quay 报告 | PEC-002 / PEC-010 |

## 6. 成本矩阵（**结构性**，不含工时估算）

> 硬规则 4：不为从未被测量过的量设数值。本审计**不主张**任何工时/墙钟数字；
> 它只主张**结构性**事实——哪个载体已经存在，哪条 PEC 行否则就得自己造它。

| # | 复用而非重建 | 重建的代价（结构） | 影响 |
|---|---|---|---|
| C1 | 直接读 `timeBasis: "report.frozenAt"` + `perItemTimestamps: false` | 第二套展示窗口实现，其时间基准必然与报告的唯一坐标分叉 | PEC-005 / PEC-008 |
| C2 | ClaudeCodeUI `themeDevelopmentGraph.tsx` + `TaskHistoryReportSections.tsx` 作为渲染面 | 第二个 cockpit SVG + 第二套无障碍/文本替代契约 | PEC-010 / PEC-013 |
| C3 | THSR-001..011 五段流水线原地保留，PEC 只消费或交接 | 重做 snapshot/freeze/generate/validate/judge-queue + 其设置与 token 面 | PEC-010 |
| C4 | 各仓保留自己的 transport | 第三份 transport + 第三份 provenance/token 读数要维持一致 | PEC-011 |
| C5 | `section-contract.ts` + `semantic-fingerprint.ts` 作为节点锚点 | 第二个 body parser，其指纹会与抽取缓存**静默**不一致 | PEC-002 / PEC-003 |

## 7. 风险矩阵

| # | 风险 | 可能性 | 影响 | 缓解 |
|---|---|---|---|---|
| R1 | PEC 在 Quay 侧造一个与 Fast Track 竞争的视觉驾驶舱 | plausible | 高 | PEC-008/010 只交付投影与交接契约；渲染留在 ClaudeCodeUI；PEC-010 明令禁止从 Quay 写 ClaudeCodeUI 产品代码 |
| R2 | 把 `frozenAt` 展示窗口误读成逐项时间线 | 已记录的既有风险 | 高 | G1 记录该位移；PEC-005 自建 observed-time 载体；PEC-008 必须显式声明时间基准 |
| R3 | 在 Quay 里新增报告生成器 / 第二个 `task-history-reports` 写者 | plausible | 高 | mustNotRebuild 第 1–3 条；reuse C1/C3；PEC-003 另选 `.quay` 子目录 |
| R4 | 图节点被建模成"Quay 报告已有 themes"，或反过来把 ccui 的 themes 当 Quay 事实 | plausible | 中 | G4 + G6；PEC-002 自定显式节点/边词汇，且每条边带 `source`/`evidenceType` |
| R5 | 契约冻结在仍 `active` 的 GOAL-920 上，日后被静默作废 | plausible | 中 | G5；版本化契约并钉住所依据的 report schema/namespace |

## 8. PEC 不得重建的对象（AC4）

1. **GOAL-920 报告窗口语义**——display-only `frozenAt` 窗口。
   为什么：它是对**一个不可变时刻**的展示过滤，本身不携带逐项时间；重建它要么复制过滤，
   要么更糟，暗示一份报告并不拥有的时间线。
   既有载体：`packages/quay/src/serve/report-ui.ts`。
   PEC 的替代：读现有 `timeBasis`/`perItemTimestamps` 读数；观察时间建在 PEC-005 自己的载体里。
2. **ClaudeCodeUI THSR 任务历史路径**——`.quay/task-history-reports/<runId>/` 及其五段流水线。
   为什么：五段（snapshot/freeze/generate/validate/judge-queue）加 store 与投影已端到端属于另一仓；
   Quay 对该路径零引用，并行写者会造出同一 store 的两份真相。
   既有载体：`server/modules/quay-history/task-history-report.service.ts`。
   PEC 的替代：走 PEC-010 的版本化投影契约；**永不写那个目录**。
3. **现有 SVG 能力**——theme-development 的真实时间轴 / 每主题泳道 / 前置·互补·同主题关系边。
   为什么：它已实现时间轴（来自 `developments[].at`）、每主题一条泳道、关系边与中文标签、
   显式的「no relations recorded」态、`role="img"` 无障碍名与隐藏文本替代表。
   既有载体：`src/modules/quay/task-history/themeDevelopmentGraph.tsx`。
   PEC 的替代：PEC 交付投影，由 ClaudeCodeUI 用既有组件渲染。
4. **Quay 报告控制面与 latest 晋升规则**（plan/run/status/cancel/show/latest/validate/preview）。
   为什么：8 个 MCP 工具与 7 个 CLI 动词已经是**同一份文档**的两个面；新面 = 同一问题的第二个答案。
   既有载体：`packages/quay/src/cli/report.ts`。
   PEC 的替代：为图平面新增**独立**动词族，不动 report 族。
5. **既有 direct-HTTP transport**（两份，各属其仓）。
   为什么：两侧都已实现 direct HTTP 并各自带 provenance 读数；第三份只会继承同样的分叉，
   而两个 Goal 都没要求合并。
   既有载体：`packages/quay/src/cli/semantic-warmup.ts`。
   PEC 的替代：消费既有 transport；若 PEC 需要调用，走既有 warmup transport。
6. **canonical section 契约与语义指纹**（`SHAPE_SECTIONS` + `buildTaskSemanticKeys`）。
   为什么：这是「什么算一个语义单元」的唯一真源；第二个解析器产出的指纹会与抽取缓存静默不一致。
   既有载体：`packages/quay/src/semantic/section-contract.ts`。
   PEC 的替代：用既有 key 作为节点锚点。

## 9. 覆盖范围声明（本审计**没有**读什么）

- **没有读** GOAL-920 之下每一条 AC 的逐条状态；本审计只重读 GOAL-920/923/929 的 **goal 级**
  status/kind。#G5 记录的正是「goal 仍 active」这一事实本身，不是对它的完整性判断。
- **没有读** ClaudeCodeUI 的 e2e 截图与浏览器证据；SVG 的结论来自组件源码与其任务的 AC 文本，
  不是运行期渲染读数。
- **没有读** plantuml-js / meta-cc 等其它工作区的任务 store；PEC-013 的多项目验收对象不在本审计范围。
- **没有读** 任何模型的真实调用产物（usage/token 账本）；transport 的结论是**结构性**的
  （两份实现存在、各属其仓），不是性能/质量等价结论。
- **没有跑** 任何 suite；本任务是只读审计，产物是三份文档 + 一个 checker，没有产品代码。

## 10. 产物

| 路径 | 作用 |
|---|---|
| `docs/analysis/pec-001-boundary-audit.json` | 机器可读正本（auditVersion / sources / ownership / capabilities / reuse / gaps / costs / risks / mustNotRebuild / pecBoundaries） |
| `scripts/analysis/pec-001-boundary-audit.mjs` | 重读生产载体的 checker（`--check` / `--json` / `--negative-control`），四态出口 0/1/3 |
| `docs/analysis/pec-001-boundary-audit.md` | 本摘要 |
