# PEC-013 — 三项目真实浏览器验收（plantuml-js / ClaudeCodeUI / Quay）

> 结论先行：三个项目都在**真实数据**上通过浏览器被驱动过，读数与真实文件对账一致；
> deployed 入口 = **已观察**，submit port = **未评估**（缺口写在 §6，不冒充通过）；
> ClaudeCodeUI 的 done 与用户接受被明确分开——**不满足**“done = accepted”。

验收命令（本文件的判据，不是叙述）：

```
node scripts/analysis/pec-013-multiproject-acceptance.mjs --check     # exit 0 = 本文件所有朗读数成立
```

本轮读数：`summary: arms=10 pass=10 fail=0 not-evaluated=0`，`verdict: pass (exit 0)`；
落盘副本 `docs/analysis/pec-013-evidence/check-output.txt`。

## 1. 这次验收到底验的是什么

前十二个 PEC 任务给的是组件级证据（契约、图、上下文包、提案）。PEC-013 问的是另一个问题：
**一个读者能不能在浏览器里，用三个真实项目的真实数据，完成项目选择、三视图共享选择、时间回退、
证据跳转、需确认的 draft**，并且**屏幕上每个数字都能对账回真实文件**。

因此本任务的证据不是“SVG 存在”，而是：

| 证据 | 位置 | 由谁判 |
|---|---|---|
| 真实数据快照（每个 ref 带 sha256） | `docs/analysis/pec-013-evidence/cockpit-real-data.json` | `--check` 臂 `data-surface` / `real-readings` / `evidence-reachable` |
| 12 张浏览器截图（非空白，像素级判定） | `docs/analysis/pec-013-evidence/*.png` | 臂 `screenshot-nonblank` |
| 21 步交互轨迹（每步是页面内 DOM 断言） | `docs/analysis/pec-013-evidence/interaction-trace.json` | 臂 `interaction-trace` |
| 判据自身的读数 | `docs/analysis/pec-013-evidence/check-output.txt` | 臂 `doc-consistency` |

数据来自 4 个真实载体：plantuml-js 的报告 JSON（文件）、ClaudeCodeUI 任务库（**钉在 commit
`bae42eac` 的 git blob**）、Quay 任务库（**钉在 commit `8a7834fd` 的 git blob**）、部署中的 HTTP 面。
> 两个任务库的 git 读取都走各自的**常驻检出**（`/home/yale/work/quay`、`/home/yale/work/claudecodeui`），不是本任务的临时 worktree——worktree 被 fan-in 清掉后证据仍然可核。

> **为什么钉 commit 而不是读工作树**：这两个任务库是生产输入，driver 每几分钟翻转一次状态。
> 读工作树的读数会在自己的证据下漂移，判据就变成“永远差最后一步”。钉定后读数不可变，
> 工作树的变化只作为 `liveDrift` 记在臂输出里，不当作失败。

## 2. plantuml-js — 基线对账：8 / 2 / 11 / 0

| 读数 | 值 | 来源（可点开核对） |
|---|---|---|
| report tasks | **8** | `report.json#/taskSemantics`（8 项，全部 `done`） |
| themes | **2** | `report.json#/themes` |
| model open items | **11** | `report.json#/openItems` |
| relations | **0（显式读数）** | `mechanicalBaseline.explicitDependencies = []`、`dependencyEdges = []` |

**0 关系是读数，不是空白**：基线报告**没有** `relations` 集合，`themes[].relationship` 只是每个
主题的标签而非边；`explicitDependencies` 与 `dependencyEdges` 都为空 ⇒ 已记录边 = 0。界面上这一格
渲染成“已记录 0 条关系”并挂上该指针的证据跳转，而不是留白（留白会把“没有关系”和“关系读不出来”
混成同一种显示）。

同一项目**更新**的一份报告（`run-20261228T113322Z-d8ddc5`）读数是 11 tasks / 16 themes / 18
relations / 23 open items。它是更新的快照，**不是**基线漂移，也不用来替换 AC2 的 8/2/11/0；两者在
数据里各自带标签（`readings.newerRun`），判据同时核对两边。

浏览器侧读数：项目事实条显示 `8 report tasks · 2 themes · 11 model open items · 0 relations`，
时间轴 5 个日期桶（12/23–12/27，真实 `lastEventAt`）共 8 个节点，回退到最早一天剩 1 个节点。

## 3. ClaudeCodeUI — 原始需求 → AC 遗漏 → 修复 done → 用户仍未接受

四段链条全部由**真实任务体**承载，每段都能点开证据：

| 段 | 任务 | 真实状态 | 读数 |
|---|---|---|---|
| 原始需求 | `THSR-004` | done | AC 只要求 present developments/open items/judgments，**没有**时间轴/泳道/关系 |
| AC 遗漏 | `gap-task-history-theme-development-svg` | done | 逐字保留 2026-12-12/13 的用户要求，并指出该视觉要求在 GOAL-061/THSR-001..004 撰写时丢失 |
| 修复 done | 同上 + `gap-cockpit-board-report-clipping-scroll-container` | done | 两项都已 done |
| 用户接受 | `gap-ac622-user-experience-confirmation-gate` | **needs-human** | 用户确认闸 fail-closed；`CPV1-13` ready、`CPV1-15` todo |

界面把 done 与接受画成不同泳道、不同状态色：前三段是 `已落地`，第四段是 `待验证 / 未闭合`。
**done 不进入接受泳道**——臂 `three-project-coverage` 明确要求同一项目里同时存在 `done` 与 `open`
两种事件，否则判据红。

计数（真实任务库，钉 `bae42eac`）：2209 个任务，done 2148，needs-human 6，ready 4。
这是**机械任务计数**，与上面的语义链条分开标注，二者不可互相替代。

## 4. Quay — 大项目：项目选择 / 三视图共享选择 / 时间回退 / 证据跳转 / draft 需确认

Quay 视图用真实任务库（3904 个任务文件）与 PEC-001..013 的**真实提交时刻**（小时粒度，6 个日期桶），
13 个事件跨 5 条泳道，23 条真实 `depends_on` 边。

浏览器轨迹逐项（`interaction-trace.json`，每一步都是页面内断言，不是“我点过了”）：

| 动作 | 断言读数 |
|---|---|
| 项目选择 | 下拉 3 个真实项目；切换后标题/事实条随项目变化 |
| 三视图 | timeline / relations / residual 三视图都有内容（节点数 13 / 69 / 5） |
| 共享选择 | 选中 `quay:PEC-001` 后切三个视图，`selected` 与 Inspector 标题三次一致 |
| 时间回退 | 13 → 最早桶 2 → 复原 13（三个项目各测一次：8→1→8、6→1→6、13→2→13） |
| 证据跳转 | 服务端**重读真实载体**（git blob）算出的 sha256 与记录值一致（`liveMatch:"1"`） |
| draft 需确认 | 点“提交…”只出现确认块；确认后状态是 `未提交`（`data-submitted="false"`），无写入 |

截图非空白是按像素判定的：12 张全部 ≥800×500、抽样色数 ≥24、亮度标准差 ≥3（例如
`01-plantuml-timeline.png` 1440×941、2472 色、sd 37.8）；臂里同时跑了**纯色负控制**——同一仪器把
一张单色位图判为空白，证明“非空白”这个读数能取假。

## 5. 不拿 Fast Track 状态当证据

- `GOAL-078` / `CPV1-01..10` 的 achieved/done、六条 gate 绿、`CPV1-10` 的 fixture/mock submit，
  **一律不进入**本任务的数据或证据种类（`data.prohibited` 五项全 false；证据种类只有
  `report-json` / `task-file` / `git-blob-task`）。
- 反面锚点：`CPV1-13`（built-app 闭环，ready）与 `CPV1-15`（独立产品体验验收，todo）在数据中作为
  **未完成**记录出现——它们恰恰说明 Fast 的 done 没有兑现成真实应用验收。
- 负臂 `fast-track-negative-arm`（DoD4）：构造“Fast 全绿 + `evolutionRoute()` 无调用方 + submit
  port 抛 `not wired`”的合成树，观察器给出 `entry=absent`、`submit=absent`（**不是 pass**）；
  同一观察器在“真接线”的合成树上给出 `entry=observed`、`submit=observed`（正控制，证明它**能**
  返回通过，否则失败判据只是恒真的装饰）。

## 6. deployed 入口与 submit port：观察结果（含缺口）

观察由本脚本的 `observeWiring()` 完成，读的是源码**位置**（剥注释/字符串后按结构匹配）与 HTTP 面：

| 面 | 状态 | 读数 |
|---|---|---|
| deployed entrypoint | **已观察** | `App.tsx` 有 `path="/cockpit/evolution"` 路由；`EvolutionAppRoute` 内 `<EvolutionRoute …>`；`GET /cockpit/evolution` → 200 |
| submit port | **未评估（not-evaluated）** | 生产默认是 `createEvolutionSubmitPort()`（非抛错）；服务端 `app.use('/api/cockpit/evolution', authenticateToken, …)` 且 `/task`、`/discussion`、`/drafts/:draftId` 三条路由齐全；部署产物 chunk 含该路径且被 200 服务；**但真实 POST 观察不到** |

缺口（`wiring.gaps`，逐条写在数据里）：

1. `submit-live-unauthenticated`：对 `/api/cockpit/evolution/task`、一个不存在的 evolution 路径、
   一个不存在的 API 路径分别 POST，三者**返回完全相同的** `403 / SHARED_INSTANCE_ROUTE_UNCLASSIFIED`
   ⇒ 该响应无法区分“路由存在但没权限”与“路由不存在”。没有凭据就不做真实提交，因此这一项只能是
   `not-evaluated`，不能写成通过。

另外一条实测读数（与 peer 2026-12-28 的复核一致，且本轮自己复核过）：**`evolutionRoute()` 工厂在
生产代码里 0 个调用方**（只有测试调用；`App.tsx` 直接挂 `EvolutionAppRoute` 组件）。这不影响入口
存在，但它说明“工厂 + 其 `PRODUCTION_SUBMIT` 默认值”这条路径并不是生产实际走的路径——所以本任务
不把工厂存在当作接线证据，而是把两种事实分开记录（`factoryProductionCallSites=0`）。

## 7. 三个项目的结论分级（已观察 / 未评估 / 不满足）

| 项目（数据 id） | 已观察 | 未评估 | 不满足 |
|---|---|---|---|
| plantuml-js (`plantuml-js`) | 8/2/11/0 全部对账；三视图、回退、证据跳转 | — | 把 0 关系画成空白（本任务已修） |
| ClaudeCodeUI (`claudecodeui`) | 四段链条 + 每段真实证据可跳转 | deployed 入口的真实交互（不属于本仓库，见 §6） | **done 当作 accepted**（AC-622 needs-human） |
| Quay (`quay`) | 项目选择、三视图共享选择、时间回退、证据跳转、draft 需确认 | submit port 的真实提交（§6 缺口） | 用下游状态替代验收读数 |
| Fast Track | — | 真实应用闭环（CPV1-13 ready） | 用 achieved/done/六 gate 绿/fixture 提交当证据 |

## 8. 复现方式（脚本、版本、命令）

```bash
# 1) 从真实载体导出快照（每次导出都会重算所有 sha256 并把 commit 钉进 snapshot）
node scripts/analysis/pec-013-multiproject-acceptance.mjs --export

# 2) 起只读服务（/api/evidence 现场重读真实文件/git blob，不回放页面缓存）
node scripts/analysis/pec-013-multiproject-acceptance.mjs --serve --port 43061

# 3) 生成页面侧驱动（install.js + 每步一个 phase 文件），用 chrome-devtools CLI 逐步执行
node scripts/analysis/pec-013-multiproject-acceptance.mjs --emit-driver /tmp/pec013-driver
chrome-devtools new_page "http://127.0.0.1:43061/docs/prototypes/interactive-project-evolution-cockpit-20261228.html?data=/docs/analysis/pec-013-evidence/cockpit-real-data.json"
chrome-devtools evaluate_script --pageId 3 --sourcePath /tmp/pec013-driver/install.js --format script
# 每个 phase 之后 take_screenshot（顺序见 trace）

# 4) 判据
node scripts/analysis/pec-013-multiproject-acceptance.mjs --check
```

版本：Node v25 环境（脚本仅用内置模块）；浏览器 `HeadlessChrome/153.0.0.0`；驱动
`chrome-devtools CLI (chrome-devtools-mcp 1.11.0)`；视口 1440×900、DPR 1。
浏览器控制台唯一一条错误是 `favicon.ico 404`（本原型不带图标），不涉及数据读取；
截图与轨迹都产生在 `?data=` 真实模式（`bannerReal="1"`，静态样本模式会被判据拒绝）。

## 9. 未知与边界（不隐藏）

1. **Quay 的时间线是 git 最后提交时刻，不是状态翻转时刻**；任务体没有自带时间戳。小时粒度是为了让
   “时间回退”成为可观察的动作（单日单桶会让回退变成空转）。
2. **“用户仍不满”不是可机械读取的字段**。本视图用真实状态承载它：AC-622 needs-human、CPV1-13
   ready、CPV1-15 todo——它们表示“接受尚未发生”，不等于用户已明确否决。
3. **deployed 提交面未评估**（§6）：没有凭据、且未鉴权响应不可区分；没有做任何真实提交，也没有
   为了让判据变绿而降低证据要求。
4. **ClaudeCodeUI 的 `evolutionRoute()` 0 调用方**是源码位置读数；组件入口确实被 `App.tsx` 挂载，
   两者同时成立，文档分开陈述，不合并成一个布尔。
5. 原型的静态样本仍保留在 HTML 里（无 `?data=` 时可看），但**带“静态样本 / 非证据”横幅**，且判据
   要求数据 `mode:"real"`；样本模式永远无法通过验收。
