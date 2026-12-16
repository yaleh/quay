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

**这是对上一轮边界的有意反转。** 任务 `gap-lanes-window-hours-max-720-for-long-range-gantt` 当时明确把 >24h 定为 **CLI 独有语义**，理由是「Web 卡片用 `hhmm` 轴标签、1h/3h/6h/12h 档位、SVG 渲染都是 24h 语义」。本任务承担这三件事，因此那条理由不再成立：`lanes-cli.test.mjs:434` 的 `WHY >24h IS A CLI-ONLY SEMANTICS` 注释与 `gap-webui-tests-page-missing-rounds-timeline-bar.test.mjs:6` 的档位描述**必须同改**（⛔ 留着说反话是本仓最禁的漂移）。

**上限收成一个名字。** 现有两个常量指向同一数量级：`WEB_MAX_TIMELINE_HOURS=24`（`serve-live-cell.ts`）与 `LANES_MAX_WINDOW_HOURS=720`（`cli/lanes.ts`）。Web 放到 720 后若保留两个名字，就是「同一个数两个定义点」——本仓明令禁止的漂移类。故删掉两者，只留定义在 `serve-live-cell.ts` 的 `MAX_TIMELINE_HOURS = 720`，`parseTimelineHours(raw, maxHours = MAX_TIMELINE_HOURS)`，`lanes.ts` 直接 import 它（该文件已经 import 这个模块，不新增依赖边）。

**语义变更（必须写进 AC，不许静默）**：`parseTimelineHours("25")` 从 `3` 变为 `25`。这是本任务的**目的**，不是回归；现有断言 `gap-dashboard-fanin-panel-and-timeline-bars.test.mjs:240` 必须随之改。

**不做像素密度合并**：本仓真实 carrier 30d 内约 519–521 个 interval，5 条 lane 均摊 ≈ 104 条/lane、592px 绘图区 ≈ 5.7px/条，逐条可读。Cloudpit 需要密度合并是因为它 4000 个 run，⛔ 不要照抄。AC7 要求把这个判断**测出来**而不是断言。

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

- [ ] AC1 档位链：`GET /dashboard` 与 `GET /tests` 的 HTML 各自**恰好**含 7 个档位链接，href 的 hours 集合恰为 `{1,3,6,12,24,168,720}`，文案为 `1h/3h/6h/12h/24h/7d/30d`；当前档位带 `font-weight:700`。
- [ ] AC2 回显：`/dashboard?hours=720` 回显 720、`?hours=168` 回显 168、`?hours=25` 回显 **25**（⛔ 不再是 3——这是本任务有意反转的语义，必须由断言钉住）。
- [ ] AC3 越界回落：`?hours=721`、`1000`、`0`、`abc`、`1.5`、空串逐个断言回显 3；`999` 一并断言回显 3（720 上限下依然越界）。
- [ ] AC4 日期轴：`timelineAxisLabel` 是纯函数且被两处渲染共用；固定 `nowMs` 与 `windowHours` 各取真实输出——`<=24` 匹配 `^\d{2}:\d{2}$`；`>24` 且同年匹配 `^\d{1,2}/\d{1,2}$`；跨年窗口匹配 `^\d{4}/\d{1,2}/\d{1,2}$`。
- [ ] AC5 一个上限：`MAX_TIMELINE_HOURS === 720` 是**唯一**定义点；`grep -rn "WEB_MAX_TIMELINE_HOURS\|LANES_MAX_WINDOW_HOURS" packages/` 命中 **0**；`parseTimelineHours` 的默认实参就是该常量。
- [ ] AC6 刷新不弹回：`/dashboard?hours=720` 的自动刷新脚本把 720 带进 `/dashboard/cards` 请求（断言 HTML 含 `hours=720` 的 cards URL，且不含 `hours=3`）。
- [ ] AC7 生产载体：真实 workspace 上 `curl /dashboard?hours=720` 返回 200，SVG 的 `<rect` 数等于窗口内 interval 数；把 `sum(lanes)+overflow` 与「每 lane 平均像素间距（592 / 每 lane 条数）」记进证据。若平均间距 < 2px，证据里必须**改为建议做合并**，⛔ 不许沉默地照写「不需要」。
- [ ] AC8 负控制：`MAX_TIMELINE_HOURS` 改回 24 ⇒ AC1/AC2/AC6 红；`timelineAxisLabel` 改回 `hhmm` ⇒ AC4 红；恢复 ⇒ 全绿。

## Definition of Done

- [ ] 源文件改动落地：`serve-live-cell.ts`（`MAX_TIMELINE_HOURS` + 解析器默认实参 + 两处渲染接日期轴）、`serve-live-format.ts`（新增 `timelineAxisLabel`）、`serve-dashboard.ts:905` 与 `serve-tests.ts:884`（`hourLinks` 扩到 7 档）、`cli/lanes.ts`（改用 `MAX_TIMELINE_HOURS`，删掉自己的常量）。
- [ ] 过期注释一起改：`packages/quay/test/lanes-cli.test.mjs:434` 的 `WHY >24h IS A CLI-ONLY SEMANTICS` 与 `packages/quay/test/gap-webui-tests-page-missing-rounds-timeline-bar.test.mjs:6` 的档位描述，必须与新语义一致。
- [ ] `bash scripts/test.sh --for-task gap-webui-long-range-timeline-window-24h-7d-30d` 绿；新增 AC 在被 `--test-name-pattern` 单独选中时也绿（证明不是被别的用例带绿）。
- [ ] 负控制已执行并留痕（两条突变 + 恢复）。
- [ ] 未新增客户端 JS、未改 `quay lanes` 的 720 语义、未加 MCP 工具 / verb / frontmatter 字段。
- [ ] 代码改动提交在任务分支上并给出提交 sha。

## Touches

- packages/quay/src/serve/view/serve-live-cell.ts
- packages/quay/src/serve/view/serve-live-format.ts
- packages/quay/src/serve/view/serve-dashboard.ts
- packages/quay/src/serve/feat/serve-tests.ts
- packages/quay/src/cli/lanes.ts
- packages/quay/test/gap-dashboard-fanin-panel-and-timeline-bars.test.mjs
- packages/quay/test/lanes-cli.test.mjs
- packages/quay/test/gap-webui-tests-page-missing-rounds-timeline-bar.test.mjs
- packages/quay/test/gap-webui-long-range-timeline-window.test.mjs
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