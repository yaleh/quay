---
id: gap-lanes-window-hours-max-720-for-long-range-gantt
title: 放宽 quay lanes --window-hours 上限到 720（30d）；Web 卡片的 ?hours= 上限保持 24
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: v1
---
## Proposal

Cloudpit 的 Quay tab 与 session pulse popover 要提供 24h/7d/30d 滚动窗口，消费方式是对
`quay lanes` 的**子进程调用**（`['lanes','--json','--window-hours',N]`）。当前 `--window-hours`
上限硬编码为 24，`N>24` 静默回落 3h，前端无法表达长范围，只能判 `plugin-lacks-wide-window`
降级到 3h（消费者自称 `plugin-lacks-wide-window`，因为他仓无法区分"旧版 quay"与"quay 拒绝该值"）。
本任务把 **CLI 面**的上限放到 720（=30d），同时**保持 Web 卡片 `?hours=` 的上限 24 不变**——
两者共用同一个解析器，但不共用同一个上限。

方向性分叉已定（2026-12-16，消费者会话确认）：**不要求 quay 自己的 dashboard 支持 30d**。因此
>24h 是 quay 的**新增语义面、无 Web 渲染 parity**；替代 oracle 是 lanes 直连
`dashboard-kernel.mergeLiveAndHistoryIntervals`，用可判假的性质断言（AC2），而不是"同一个 kernel
再跑一遍"这种恒真的自证。

**为什么是 720 而不是更宽**：需求边界就是"最长 30 天"；定死 720 还能保住既有语义
`--window-hours 999 → 3`（已有测试钉着）。将来要 90d 是新的需求面（payload/渲染需重估），另案。

**去重核对**：仓库内相关任务 `gap-cli-lanes-json-verb-for-gantt-consumers`（建立 lanes 动词）、
`gap-dashboard-live-swimlane-fixed-lane-gantt-timeline`、`gap-dashboard-fanin-panel-and-timeline-bars`
（建立 `parseTimelineHours` 与 `[1,24]`）均已是 done；`grep window-hours tasks/*.md` 无任何未完成
任务认领本机制。本任务不重复实现任何东西，只改上限与其说明。

## Contract

measure  `quay lanes --window-hours <n>` 输出的两个读数：`document.windowHours`（回显）与
         合并后 in-window interval 数（须满足 `sum(lanes) + overflow === merged.length`）
band     windowHours ∈ [1,720] 的整数；n∈{1,24,168,720} 回显等于请求值；
         n∈{0,721,1000,1.5,"abc",""} 回显 3（默认）；上限常量恰为 720
invariant gate_can_take_false  请求 720 而实现未放宽 ⇒ 回显 3，⛔ 不是"回显 720 但仍按 24 过滤"
         （回显与过滤必须是同一个 windowHours）；把 `lanes.ts` 的第二实参删掉 ⇒ AC2 的长窗口包含断言必红
invoke   `node --experimental-strip-types packages/quay/bin/quay.ts lanes --json --window-hours 720 --root <ws>`
control  突变：`LANES_MAX_WINDOW_HOURS` 临时改回 24 ⇒ 720 请求回显 3 且 AC2 的 -100h/-200h 包含断言红；
         恢复 ⇒ 全绿。负控制：`--window-hours 999` 在两种实现下都回显 3（证明回落语义未被顺手改掉）
resume   重跑 `bash scripts/test.sh --for-task gap-lanes-window-hours-max-720-for-long-range-gantt`，
         读 lanes-cli / gap-dashboard-fanin-panel-and-timeline-bars 两份报告

## Acceptance Criteria

- [x] AC1 回显：fixture workspace 上分别跑 `--window-hours 168` 与 `720`，两次 exit 0，且
      `document.windowHours` 分别严格等于 168 / 720（⛔ 不是"请求 720 拿到 24"）。
- [x] AC2 长窗口是真 re-filter（可判假性质，**直接调 `readGanttLanes(root, { nowMs })` 固定时钟，不走 CLI**）：
      fixture 记录放在 -1h/-10h/-100h/-200h/-800h，且**不得造出重复的 `taskId|startMs` key**（否则会被
      跨源去重悄悄改掉断言）。断言 ①`set(24) ⊆ set(168) ⊆ set(720)`（按 taskId+startMs）；
      ②`lanes(720)` 包含 -200h、排除 -800h；③每个窗口都满足
      `sum(lanes) + overflow === mergeLiveAndHistoryIntervals(inFlight, records, nowMs-h*3600000, nowMs).length`
      （⛔ 对照物是 merged 数，不是 worker-outcome 原始文件条数）；④每个窗口回显 `windowHours === 请求值`。
- [x] AC3 越界/非法仍回落 3：`721`、`1000`、`0`、`abc`、`1.5`、空串逐个断言回显 3；`999` 一并断言回显 3
      （保留既有语义与其既有测试）。
- [x] AC4 Web 上限不变（同解析器、两个上限）：`parseTimelineHours("25") === 3`、
      `parseTimelineHours("25",720) === 25`、`parseTimelineHours("720",720) === 720`、
      `parseTimelineHours("721",720) === 3`。既有 `"999"→3`、`"24"→24` 等断言不改。
- [x] AC5 help 三处修正：①范围改为 `[1,720]` 并说明卡片的 `?hours=` 仍自带上限 24；
      ②删掉/改准 "in-flight runs older than the window … are excluded" —— 准确说法是
      "in-flight 只按 `startedAtMs <= nowMs` 过滤；起点早于窗口的 in-flight 仍保留，由渲染层裁剪"
      （`dashboard-kernel.ts:99-102` 确认无 `>= windowStartMs` 判断）；③定义点指针由
      `src/serve/serve-dashboard.ts` 改为 `src/serve/view/serve-live-cell.ts`（前者只是 re-export）。
      另加一致性测试：help 文本中的上限数值必须等于 `LANES_MAX_WINDOW_HOURS`（防"help 说 720、代码是 24"
      的静默漂移）。
- [x] AC6 形状不变：document 键集**恰为** `{windowHours,nowMs,lanes,overflow}`；每个 interval 键集**恰为**
      `{taskId,runId,startMs,endMs,phase,finalState,fanInOutcome}`；`lanes.length === 5` 恒成立。
      在 720 读数上断言（长窗口不引入新字段/新 lane 数）。
- [x] AC7 读生产载体（**只断言可判假的**）：在真实 quay workspace 上跑 `lanes --json --window-hours 720`，
      断言 exit 0 且回显 720；把 `sum(lanes)+overflow` 与 `document.nowMs` 作为证据记录。
      ⛔ 不与 worker-outcome 原始文件条数做等值断言（那会因 in-flight、去重、`startMs<=nowMs`、
      `endMs>=startMs` 三重条件而**假红**）；该值为 0 不判失败（空窗口是合法读数），回显不是 720 才判失败。

## Definition of Done

- [x] 三处源文件改动落地（`serve-live-cell.ts` 解析器加 `maxHours` 默认参 24、`lanes.ts` 定义并传入
      `LANES_MAX_WINDOW_HOURS = 720`、`help.ts` 三处修正），`readGanttLanes` 与输出文档签名/字段零改动。
- [x] `bash scripts/test.sh --for-task gap-lanes-window-hours-max-720-for-long-range-gantt` 绿，
      且 AC2–AC6 对应的新增测试在被单独 `--test-name-pattern` 选中时也绿（证明不是被别的用例带绿）。
- [x] 负控制已执行并留痕：删掉 `lanes.ts` 里的第二实参 ⇒ AC2 红；`LANES_MAX_WINDOW_HOURS` 改回 24 ⇒ AC1 红；恢复 ⇒ 绿。
- [x] 未新增 verb / MCP 工具 / frontmatter 字段 / 输出字段（AC6 为可判假检查，不是注释约定）。
- [x] 代码改动提交在任务分支上并给出提交 sha（合并到 develop 由 driver 的 fan-in 机械完成，不计入本任务 DoD——merge ≠ done）。

## Evidence

- 实现提交 sha：`87ff74d2e`（任务分支 `task/gap-lanes-window-hours-max-720-for-long-range-gantt`）。
- 单文件绿：`node --test packages/quay/test/lanes-cli.test.mjs` ⇒ tests 14 / pass 14 / fail 0；
  `node --test packages/quay/test/gap-dashboard-fanin-panel-and-timeline-bars.test.mjs` ⇒ tests 19 / pass 19 / fail 0。
- 单独选中（DoD 第 2 条）：`--test-name-pattern "window-hours max 720"` ⇒ lanes-cli 5/5 绿、dashboard 1/1 绿。
- 负控制①（删 `lanes.ts` 第二实参 `parseTimelineHours(rawWindow)`）⇒ AC1/AC2/AC3/AC6/AC7 全红（5 红）；
  恢复 ⇒ 5/5 绿。负控制②（`LANES_MAX_WINDOW_HOURS` 改回 24）⇒ AC1/AC2/AC6/AC7 红、AC3 仍绿
  （越界回落语义未被顺手改掉，正是它该绿）；恢复 ⇒ 5/5 绿。
- scoped gate：`bash scripts/test.sh --for-task gap-lanes-window-hours-max-720-for-long-range-gantt --allow-thin`
  ⇒ `tests 106 / pass 106 / fail 0`，exit 0。
- AC7 生产载体读数（任务 worktree，真实 `.workflow-events` + `.quay/worker-outcome.jsonl`）：
  `exit=0 windowHours=720 sum(lanes)=0 overflow=0 nowMs=1797423222648` —— 0 interval 是合法空窗口读数，
  失败条件只有回显 ≠ 720（未触发）。
- L_D archguard（import-graph）：files=701 edges=2148 value=1971 type=177 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G：该轴仍暗,理由:archguard CLI 不在本 worktree 的 PATH 上（`plugin/scripts/archguard-runner.ts` 对它 fail-closed），且本改动只放宽一个数值上限、不新增/删除任何模块或依赖边（上一条 L_D 的 valueSccs=0 即同一棵树的读数）。

## Touches

- packages/quay/src/serve/view/serve-live-cell.ts
- packages/quay/src/cli/lanes.ts
- packages/quay/src/cli/help.ts
- packages/quay/test/lanes-cli.test.mjs
- packages/quay/test/gap-dashboard-fanin-panel-and-timeline-bars.test.mjs
- tasks/gap-lanes-window-hours-max-720-for-long-range-gantt.md

## Non-goals（本期不做，非本任务 DoD）

- **Q5 紧凑输出 / 去掉 pretty-print**：500–700 interval ≈ 100KB，pretty-print ≈ 200KB；消费方只在
  打开/切换/手动刷新时读，不 30s 轮询。加 `--compact` 会多一个消费方必须适配的面。推迟。
- **Q6 lanes 读取成本**：解析成本与窗口大小无关（3h 与 720h 解析同一个 15–18MB
  `worker-outcome.jsonl`），放宽上限只增大输出、不拖慢读取。真实收益点是减少调用次数/建索引，
  需要动 carrier 布局。待评估、另案（可参考既有 `gap-live-read-cost-linear-in-round-carrier` 的结论）。
- **Web dashboard `?hours=` 放宽到 >24**：`hhmm` 轴标签、1h/3h/6h/12h 档位、SVG 渲染都要跟着改，
  且 >24h 需要日期轴——那是另一个产品面，本任务明确不做。
- **改 `dashboard-kernel` 的过滤/裁剪行为**：跨窗口的 interval 仍不裁剪起点，由渲染层 clip；
  改 kernel 会改变 Web 卡片的既有读数。
- **90d / 2160h 等更长范围**；per-run hover（将来若需要，改为横向滚动方案）。
- **exit code 分类合流**：Cloudpit 的 `createGanttCollector` 把 `failureKind === 'nonzero-exit'` 映射为
  `plugin-lacks-lanes-verb`；carrier 读失败与旧插件在本期不可区分，消费者已知并接受；本期不改 exit code。
  **操作者提示**：若 `--window-hours 720` 返回 3，先查 quay 版本，不要先怀疑 carrier。
- **Cloudpit 侧的 30d 渲染/选择器/密度合并/localStorage 偏好**：他仓另案，不写进本任务 AC/DoD。

## 给实现者的两条注释（请落进代码注释，防止后来人误判）

1. interval 的 `startMs` **可能早于** `windowStartMs`（`mergeLiveAndHistoryIntervals` 只按
   `endMs < windowStartMs` 排除，不裁剪起点），消费者必须自行 clip；⛔ 不要因此"修" kernel 去裁剪，
   那会改变 Web 卡片的既有读数。
2. `LANES_MAX_WINDOW_HOURS` 的**唯一**定义点是 `cli/lanes.ts`；help 是天然的第二个书写面
   （它必须在每次调用时被加载、不能 import web 渲染模块），所以**用一致性测试锁住**而不是 import。
