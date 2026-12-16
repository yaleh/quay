---
id: gap-meta-report-refresh-routine
title: GOAL-920 的报告载体零常驻产出者：AC-989 读 .quay/report-goal-920.json，唯一写入者是按需 report
  run，16 轮 not-evaluated
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-989
---
## Finding
`.quay/report-goal-920.json` 只由按需报告运行写出（cli/report.ts / mcp-handlers.ts / serve/report-routes.ts），无 probe 规格、无质量驱动例程装配任何一次报告运行 ⇒ 该载体在无人刚跑过报告的轮次里不存在，GOAL-920 唯一在域 AC 恒 exit 3；其两条 linked 任务已 done，历史「等任务落地」的前提已被本轮 goalAcTasks 证伪。

本轮读数（divergences[4].repeatCount）= `16`，采于 2026-12-16T18:47:53Z，由 meta-driver 机械采集。
涉及机制关键词：`report-refresh-routine`（立案前已搜既有任务，无人认领）。

## Resolution
**结论：机制在，触发者不在。** 报告生成/写相（`packages/quay/src/report/report-service.ts` 的 `executeReportRun` write 阶段，即 `buildGoalCarrier`/`writeGoalCarrier`）是唯一生成器且一直可用；缺的是「谁按周期让它跑一次」。所以本任务**没有**新建第二套生成器，只补了一个触发者：

- `plugin/scripts/report-refresh-routine.ts`：质量驱动 Layer-1b 例程（与 `throughput-ab-refresh` 同族）。每 due 轮调 `prepareReportRun` + `executeReportRun`（deterministic 路径，零模型调用），载体由**该运行既有的写相**装；例程自身不组装任何文档，读数一律**回读盘上字节**（`readGoalCarrier`）。
- **DEFAULT-ON 的装配输入是一个 tracked 判据**（⛔ 不是 gitignored 的 `.quay/config.yml`）：`goals/*.md` 里某个 criterion 读 `.quay/report-goal-920.json` ⇒ 本工作区需要一个常驻产出者。今天命中 `goals/AC-989-…md`。第三方工作区的 goals/ 不读该路径 ⇒ 不装配，不会往别人的 workspace 写 GOAL-920 产物。
- `loop.report_refresh:` 只用于调节奏/关停（`enabled:false` 记 `not-evaluated:disabled`、零 run；写坏记 `failed`）。
- `plugin/probes/report-refresh.md`：tracked 见证面，指名 `plugin/scripts/report-refresh-routine.ts` 与载体路径。
- 持久窗口（`.quay/routine-last-run.json`）在**尝试前**落痕（与 `throughput-ab-refresh` 同策）：窗口是限速器不是成功账本——一次 ~7s 全量扫描若每轮重试就成了 duty cycle；「试过且失败」与「没试」由 Fact 的 state/action 区分。
- **同族兄弟 AC-991 的缺口一并补掉**（硬规则 5b：修一个实例要 grep 同族）：载体现在声明自己的节奏 `refreshIntervalMinutes`（`ExecuteRunOptions`→`buildGoalCarrier`，由例程把自己的 interval 交给写相）。⛔ 服务从不凭空造一个节奏：人工跑的那条路径仍写 `null`（AC-991 读作「没有可用节奏」），写者仍只有一个。**且「未声明本节奏的年轻载体」是状态变化而非间隔**：它绕过持久窗口一次（按观测签名，同 `@producer_identity@attempt` 纪律），否则一次性载体最多能冒充「机制在刷」整个 interval。

实测（worktree 代码，生产 store 实跑，2026-12-17）：
- `report-refresh: verified — refreshed … (3554 tasks, 12219 sections, snapshot snap:8d16db23…)`，墙钟 ~7s（全量扫描，零模型调用）。
- 生产工作区里 AC-989 判据从 exit 3（16 轮 not-evaluated）变 **exit 0**；同载体上 **AC-991 也 exit 0**（`{"ageMinutes":0.1,"intervalMinutes":720}`）。
- 例程表装配行（driver 启动日志）在段缺席时走 default-on 分支并点名 demand 文件；未装配分支与「声明过但关掉」不同形。

## Acceptance Criteria
- [x] `node --test plugin/test/report-refresh-routine.test.mjs && grep -q 'report-refresh-routine[.]ts' plugin/probes/report-refresh.md` ⇒ 在没有任何人跑过 `quay report run` 的 fixture 工作区里，质量驱动的例程表跑一轮即写出 `.quay/report-goal-920.json`（goals 状态的 projection，不是第二套生成器），且 tracked probe 规格指名该产出者；测试失败即声明未达成。

  证据：上述命令在任务 worktree 实跑 `test exit=0`（**9 臂全绿**）/ `grep exit=0`。臂 C 在 fixture 工作区（2 任务、从未跑过报告）经 `qualityGateRoutines(root, {reportRefreshRoutine}).find(name==="report-refresh").run()` 跑一轮后 `.quay/report-goal-920.json` 出现且 `readGoalCarrier(root).state=ok / evaluated=true`，并把 `goals/AC-989-…md` 里**读出**（非本文件重写）的判据在该 fixture 里执行得到 exit 0；同臂把 `goals/AC-991-…md` 的判据也读出并对同一载体执行得到 exit 0（载体声明 `refreshIntervalMinutes=720`）。负控制：臂 D 无 demand ⇒ 例程表无该条目且载体不存在；臂 E `enabled:false` ⇒ `disabled` 且零写入；臂 F 空 task store ⇒ 报告跑出 `evaluated:false` 载体而例程记 `failed`（「写过了」≠「满足了」，尝试记入窗口以免失败变 duty cycle）；臂 C2 人工跑一次报告 ⇒ 载体 `refreshIntervalMinutes=null`（服务不造节奏）；臂 G 载体已在 interval 内且是真实测量 ⇒ 零重跑、字节不变；臂 H 年轻但**未声明本节奏**的载体 ⇒ 本轮即重跑（状态变化绕过窗口），且同一观测只绕一次（下一轮 `current`）。臂 A 还核 probe 规格是 `git ls-files --error-unmatch` 认得的 tracked 文件。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

- L_G archguard: cycles=0, entitySccCount=0, directoryCycleCount=0, scopes=6

## Touches
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/probes/report-refresh.md`
- `plugin/test/report-refresh-routine.test.mjs`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/scripts/scan-scope-declarations.json`
- `packages/quay/src/report/report-service.ts`
- `tasks/gap-meta-report-refresh-routine.md`

## Blocker

**2026-12-16T19:32:50.194Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite never started (0/1118 files) — static-check red — failed checkers: kernel-sibling-resolution-check(exit=1) (0 tests executed) — static gate failed closed on kernel-sibling-resolution-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-meta-report-refresh-routine~wk-prod-anchor~1797449441287-c010dd.log
- run_id：wk-prod-anchor
- session_id：ba612011-257f-4072-b096-9c03964a5dd2
