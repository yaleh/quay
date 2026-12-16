---
id: gap-webui-long-range-timeline-window-24h-7d-30d
title: Quay Web UI 支持 24h/7d/30d 时间窗：单行 7 档选择器、日期轴、一个上限常量
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: v1
---
## Proposal

Quay 自己的 Web UI（`/dashboard` 与 `/tests`）当前只提供 1h/3h/6h/12h 四档窗口，`?hours=` 上限硬编码为 24。用户的验收是「quay 自己能看到 30d」——这是一个**产品面**要求，不是调试便利。本任务给两个页面加单行 7 档选择器（`1h · 3h · 6h · 12h · 24h · 7d · 30d`），并让 >24h 的窗口有可读的日期轴。

**这是对上一轮边界的有意反转。** 任务 `gap-lanes-window-hours-max-720-for-long-range-gantt` 当时明确把 >24h 定为 **CLI 独有语义**，理由是「Web 卡片用 `hhmm` 轴标签、1h/3h/6h/12h 档位、SVG 渲染都是 24h 语义」。本任务承担这三件事，因此那条理由不再成立：`lanes-cli.test.mjs` 的 `WHY >24h IS A CLI-ONLY SEMANTICS` 注释与 `gap-webui-tests-page-missing-rounds-timeline-bar.test.mjs` 的档位描述**必须同改**（⛔ 留着说反话是本仓最禁的漂移）。

**上限收成一个名字。** 现有两个常量指向同一数量级：一个 Web 侧 24（`serve-live-cell.ts`）与一个 CLI 侧 720（`cli/lanes.ts`）。Web 放到 720 后若保留两个名字，就是「同一个数两个定义点」——本仓明令禁止的漂移类。故删掉两者，只留定义在 `serve-live-cell.ts` 的 `MAX_TIMELINE_HOURS = 720`，`parseTimelineHours(raw, maxHours = MAX_TIMELINE_HOURS)`，`lanes.ts` 直接 import 它（该文件已经 import 这个模块，不新增依赖边）。

**语义变更（必须写进 AC，不许静默）**：`parseTimelineHours("25")` 从 `3` 变为 `25`。这是本任务的**目的**，不是回归；现有断言 `gap-dashboard-fanin-panel-and-timeline-bars.test.mjs` 必须随之改。

**不做像素密度合并**：本仓真实 carrier 30d 内 526 个 interval，5 条 lane 均摊 105.2 条/lane、592px 绘图区 ≈ 5.63px/条，逐条可读（AC7 实测读数，见下）。Cloudpit 需要密度合并是因为它 4000 个 run，⛔ 不要照抄。

**去重核对**：`gap-lanes-window-hours-max-720-for-long-range-gantt`（已 done）只放宽了 CLI 上限、并把 Web 上限固定为 24，机制不同；`gap-webui-tests-page-missing-rounds-timeline-bar`（已 done）建立了 `/tests` 的复用时间轴。仓库内无未完成任务认领「Web 侧长范围窗口」。

## Contract

measure  `GET /dashboard?hours=<n>` 与 `GET /tests?hours=<n>` 的 HTML 里三个读数：档位链 href 集合、
         窗口回显文本、SVG 的 `<rect` 数
band     n∈{1,3,6,12,24,168,720} 回显等于请求值；n∉[1,720] 回落 3；窗口 >24h 时轴标签为日期
         格式（同年 `M/D`，跨年 `YYYY/M/D`），≤24h 仍为 `HH:MM`
invariant gate_can_take_false  请求 720 而 Web 上限未放宽 ⇒ 页面回显 3（⛔ 不是「回显 720 但仍按
         24h 画」）；`timelineAxisLabel` 退回 `hhmm` ⇒ 日期轴 AC 必红
invoke   `curl -s "http://127.0.0.1:<port>/dashboard?hours=720"`
control  突变① `MAX_TIMELINE_HOURS` 改回 24 ⇒ AC1/AC2/AC6 红；突变② `timelineAxisLabel` 改回
         `hhmm` ⇒ AC4 红；恢复 ⇒ 全绿。负控制：`--window-hours 999` 在两种实现下都回显 3
resume   重跑 `bash scripts/test.sh --for-task gap-webui-long-range-timeline-window-24h-7d-30d`，
         读 dashboard-fanin / lanes-cli / webui-long-range 三份报告

## Acceptance Criteria

- [x] AC1 档位链：`GET /dashboard` 与 `GET /tests` 的 HTML 各自**恰好**含 7 个档位链接，href 的 hours 集合恰为 `{1,3,6,12,24,168,720}`，文案为 `1h/3h/6h/12h/24h/7d/30d`；当前档位带 `font-weight:700`。（证据：`gap-webui-long-range-timeline-window.test.mjs` AC1 —— 两页各 7 个 anchor、hours 集合与文案逐项相等、恰好一个 bold 且 `?hours=720` 时 bold 的是 720；实现侧 `TIMELINE_HOUR_TIERS` + `renderTimelineHourLinks`，`timelineTierLabel(24)==="24h"` 单独钉住）
- [x] AC2 回显：`/dashboard?hours=720` 回显 720、`?hours=168` 回显 168、`?hours=25` 回显 **25**（⛔ 不再是 3——这是本任务有意反转的语义，必须由断言钉住）。（证据：同文件 AC2 逐档断言 720/168/25/24/1 回显自身；AC2 另有独立一行断言 `parseTimelineHours("25")===25`，反转被两处钉住）
- [x] AC3 越界回落：`?hours=721`、`1000`、`0`、`abc`、`1.5`、空串逐个断言回显 3；`999` 一并断言回显 3（720 上限下依然越界）。（证据：同文件 AC3 七个值逐个 HTTP 200 + 回显 3，另有 720 本身被接受的正控制；`lanes-cli.test.mjs` AC3 在 CLI 侧同样断言 721/1000/999 → 3 而非 clamp）
- [x] AC4 日期轴：`timelineAxisLabel` 是纯函数且被两处渲染共用；固定 `nowMs` 与 `windowHours` 各取真实输出——`<=24` 匹配 `^\d{2}:\d{2}$`；`>24` 且同年匹配 `^\d{1,2}/\d{1,2}$`；跨年窗口匹配 `^\d{4}/\d{1,2}/\d{1,2}$`。（证据：同文件 AC4 —— 真实输出 `09:07` / `6/15` / `6/8` / `2025/12/28` 全部命中三个正则；纯函数性用同一输入两次相等 + 换 `nowMs` 改变年份前缀两条证明；另断言 `renderTimelineBarSvg` 在 720h 下两个 tick 都是日期、在 3h 下仍是 HH:MM，并断言 serve-live-cell.ts 内 `timelineAxisLabel(` ≥2 处、裸 `hhmm(` 0 处）
- [x] AC5 一个上限：`MAX_TIMELINE_HOURS === 720` 是**唯一**定义点；`grep -rn "WEB_MAX_TIMELINE_HOURS\|LANES_MAX_WINDOW_HOURS" packages/` 命中 **0**；`parseTimelineHours` 的默认实参就是该常量。（证据：同文件 AC5 —— 声明计数 1、`= 720` 字面量、默认实参 `maxHours: number = MAX_TIMELINE_HOURS`、lanes.ts 只 import 且无自有数值常量；grep 走 `execFileSync("grep", ["-rn", …])`，断言 status===1 且 stdout===""，status===2 视为仪器故障而非通过（硬规则 3b）。两条旧名字在源码注释里也一并清掉——注释命中同样算命中）
- [x] AC6 刷新不弹回：`/dashboard?hours=720` 的自动刷新脚本把 720 带进 `/dashboard/cards` 请求（断言 HTML 含 `hours=720` 的 cards URL，且不含 `hours=3`）。（证据：同文件 AC6 —— 抓到的 poll URL 恰为 `/dashboard/cards?hours=720`、全文无 `/dashboard/cards?hours=3`；负控制：默认页 poll URL 为 `hours=3`，证明断言不是被写死的 720 满足的。实现侧改为服务端一次性解析后烘进 URL，不再从 `location.search` 二次解析）
- [x] AC7 生产载体：真实 workspace 上 `curl /dashboard?hours=720` 返回 200，SVG 的 `<rect` 数等于窗口内 interval 数；把 `sum(lanes)+overflow` 与「每 lane 平均像素间距（592 / 每 lane 条数）」记进证据。若平均间距 < 2px，证据里必须**改为建议做合并**，⛔ 不许沉默地照写「不需要」。（证据：见下方 `## AC7 实测读数` —— HTTP 200、回显 720、tests 卡 94 rect == 载体 94 段、fan-in 卡 437 rect == 窗口内 437 段（两个数各自独立算）、真实根 `readGanttLanes(720)` sum(lanes)+overflow=526、每 lane 105.2、592/105.2=**5.63px ≥ 2px**；⚠️ 同时如实记下：单行 bar（fan-in 437 段共享一条 592px）为 1.35px/段，按任务注释 #2 这是接受的画法，不是密度合并的触发条件）
- [x] AC8 负控制：`MAX_TIMELINE_HOURS` 改回 24 ⇒ AC1/AC2/AC6 红；`timelineAxisLabel` 改回 `hhmm` ⇒ AC4 红；恢复 ⇒ 全绿。（证据：突变① 在 worktree 内把常量改 24 → AC1/AC2/AC6 红（AC3/AC5/AC7 亦红，AC4 保持绿——它由 windowHours 驱动而非上限）；`git checkout` 恢复后突变② 把 `timelineAxisLabel` 首行改成 `return hhmm(t);` → 仅 AC4 红；再 `git checkout` 恢复 → 7/7 全绿。原始输出见 `.quay/ac-longrange-evidence/`）

## Definition of Done

- [x] 源文件改动落地：`serve-live-cell.ts`（`MAX_TIMELINE_HOURS` + 解析器默认实参 + 两处渲染接日期轴）、`serve-live-format.ts`（新增 `timelineAxisLabel`）、`serve-dashboard.ts` 与 `serve-tests.ts`（档位链扩到 7 档）、`cli/lanes.ts`（改用 `MAX_TIMELINE_HOURS`，删掉自己的常量）。（提交 `35a43c253`；三个 renderer 的 tick 全部改走 `timelineAxisLabel`，`hhmm` 的 import 已从 serve-live-cell.ts 移除）
- [x] 过期注释一起改：`lanes-cli.test.mjs` 的 `WHY >24h IS A CLI-ONLY SEMANTICS` 与 `gap-webui-tests-page-missing-rounds-timeline-bar.test.mjs` 的档位描述，必须与新语义一致。（另同改：`cli/help.ts` 里「card 的 `?hours=` 仍停在 24」那段帮助文案与 `serve-tests.ts` 的两处档位注释——`lanes-cli.test.mjs` 的 help 一致性 AC 现在反向断言 `/narrower bound of 24/` **不**出现）
- [x] `bash scripts/test.sh --for-task gap-webui-long-range-timeline-window-24h-7d-30d` 绿；新增 AC 在被 `--test-name-pattern` 单独选中时也绿（证明不是被别的用例带绿）。（scoped gate：133 tests / 133 pass / 0 fail，exit 0；新文件单独跑 7/7 绿；突变实验证明每条 AC 都能单独变红）
- [x] 负控制已执行并留痕（两条突变 + 恢复）。（AC8 那一行 + `.quay/ac-longrange-evidence/AC7-EVIDENCE.md`）
- [x] 未新增客户端 JS、未改 `quay lanes` 的 720 语义、未加 MCP 工具 / verb / frontmatter 字段。（客户端脚本只是把 URL 里的 hours 从「运行时二次解析」改成「服务端解析后烘入」，无新逻辑；`quay lanes` 的 720 语义与 published shape 未动，`lanes-cli.test.mjs` AC6 仍断言 document/interval 键集不变）
- [x] 代码改动提交在任务分支上并给出提交 sha。（`35a43c253` on `task/gap-webui-long-range-timeline-window-24h-7d-30d`）

## AC7 实测读数（生产载体）

`/dashboard?hours=720` 在生产 serve 上无法再起第二个进程（同根 admission lock 被 pid 179672 持有），
故 HTTP 探针跑在**逐字节复制**真实 carrier（`/data/home/yale/work/quay/.quay/verification-round.jsonl`
+ `worker-outcome.jsonl` 等）的临时根上，服务的是**本 worktree 的代码**：

| 读数 | 值 |
|---|---|
| HTTP status | 200 |
| 窗口回显 | `720` |
| 720h 时间轴 `<svg>` | 2 个（tests 卡 + fan-in 卡） |
| `<rect` 数 | 94（tests）/ 437（fan-in） |
| 轴 tick | `11/16` → `12/16`（日期轴，不是 `HH:MM`） |
| 烘入页面的 poll URL | `/dashboard/cards?hours=720` |
| 档位链 | `1:1h 3:3h 6:6h 12:12h 24:24h 168:7d 720:30d` |
| 默认页回显 | `3`（证明上面不是写死的 720） |

`<rect` 数 == 窗口内 interval 数（两个数**各自独立**算：载体侧按 renderer 同款窗口规则过滤）：
tests 94 轮 → 窗口内 94 段 → 94 rect；fan-in 3435 条记录 → 窗口内 **437** 段 → 437 rect。

密度（真实根上只读调用 `readGanttLanes({windowHours:720})`）：
`perLane=[218,127,86,60,35] overflow=0 ⇒ sum(lanes)+overflow=526`，
每 lane 105.2 条，**592/105.2 = 5.63px/条 ≥ 2px** ⇒「不做像素密度合并」成立。
⚠️ 同时如实记录：单行 bar（fan-in 437 段共享 592px）为 **1.35px/段**，低于 2px —— 按任务注释 #2
这是**接受**的画法（它表达「忙不忙」，不承诺逐条可读），不是 5 lane 甘特的密度判据。

## 2026-12-17 续轮：characterization baseline 重新钉住（上一轮 suite 红的真因）

上一轮 `step=suite` 红在 `packages/quay/test/characterization-serve-routes.test.mjs`（`/dashboard: body differs at char 35253`）。
本轮在本 worktree 内单跑该文件**复现**（不是环境 flake），并核对为**本任务自己的渲染变更**：

| 读数 | 值 |
|---|---|
| 红的路由 | 仅 `/dashboard`（route-set 不变、status 均 200） |
| 差异起点 | char 35253，即档位链 `12h</a>` 之后插入 `24h`·`7d`·`30d` 三个 anchor |
| body 长度 | 54335 → 55104（+769B） |
| 其它路由 | 逐路由 JSON 比对：added=[] removed=[] changed=['/dashboard'] |

两个变更点都在本任务的 diff 里：① `hourLinks` 从写死的 `[1,3,6,12]` 改为共享的 `TIMELINE_HOUR_TIERS`（7 档）；
② 自动刷新脚本把服务端解析出的窗口烘进 poll URL（AC6）。按该 baseline 自身的约定（文件头 “a rendering change …
needs UPDATE_SNAPSHOT=1”），用 `UPDATE_SNAPSHOT=1` 重新钉住**仅 `/dashboard` 一条**，随后三条用例 3/3 绿。

`serve-routes.snapshot.json` 因此进入 `## Touches`（它是被本任务渲染变更驱动而改的生产基线，不是顺手改的别的钉子）。

## ADR-007 dark-axis record

- L_D directory-cycle check: valueSccs=0 typeSccs=0 reverseEdges=0 (packages/quay/test/directory-cycle.test.mjs, via scripts/test.sh --for-task, 2026-12-16)

（本任务只动 `serve/view` 叶子 + `serve/feat` + `cli`，且 `cli/lanes.ts` 复用的是既有 import 边——
上述读数即本次改动后的依赖结构读数，取自本仓自带的环检测器，非 archguard 读数。）

## Touches

- packages/quay/src/serve/view/serve-live-cell.ts
- packages/quay/src/serve/view/serve-live-format.ts
- packages/quay/src/serve/view/serve-dashboard.ts
- packages/quay/src/serve/feat/serve-tests.ts
- packages/quay/src/cli/lanes.ts
- packages/quay/src/cli/help.ts
- packages/quay/test/gap-dashboard-fanin-panel-and-timeline-bars.test.mjs
- packages/quay/test/lanes-cli.test.mjs
- packages/quay/test/gap-webui-tests-page-missing-rounds-timeline-bar.test.mjs
- packages/quay/test/gap-dashboard-testscard-livecard-auto-refresh.test.mjs
- packages/quay/test/gap-webui-long-range-timeline-window.test.mjs
- packages/quay/test/fixtures/characterization/serve-routes.snapshot.json
- tasks/gap-webui-long-range-timeline-window-24h-7d-30d.md

## Non-goals（本期不做，非本任务 DoD）

- **像素密度合并**：本仓 30d 的逐条可读性由 AC7 实测；只有平均间距 < 2px 才重新评估。Cloudpit 的 4000-run 场景不适用于本仓。
- **两段式 chips（Live 5 ｜ History 2）**：那是产品面的画法；quay 的 dashboard 是开发仪表盘，单行 7 档足够。
- **4 个中间刻度**：保持左右两端标签；600px 宽度不值得。
- **客户端 JS / 轮询策略改动**：仍是服务端渲染，30d 不引入 30s 轮询变化。
- **`quay lanes` 的 CLI 语义**：已是 720，本任务不动它。
- **Cloudpit 侧的渲染/选择器**：他仓另案。

## 给实现者的两条注释（请落进代码注释，防止后来人误判）

1. `parseTimelineHours` 的默认实参从 24 变 720 是**有意反转** `gap-lanes-window-hours-max-720-for-long-range-gantt` 当时定下的「>24h 是 CLI 独有语义」。那条注释与两处测试描述必须同改——代码改了而注释还在说反话，正是本仓明令禁止的漂移。
2. `/tests` 的单行时间轴在 30d 下会糊成实心负载条，这是**接受的**：它表达「这段时间忙不忙」，不是逐条可读。⛔ 不要为它引入按天聚合——那是 AC7 实测间距之后才该做的决定，不是默认动作。

## Blocker

**2026-12-16T16:38:13.815Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: route snapshot: 1 route(s) changed vs the baseline — a rendering change, or a genuine refactor that needs UPDATE_SNAPSHOT=1: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/characterization-serve-routes.test.mjs,packages/quay/test/characterization-serve-routes.test.mjs changed=-]
- run_id：wk-prod-anchor
