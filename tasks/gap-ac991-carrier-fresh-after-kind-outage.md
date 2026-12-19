---
id: gap-ac991-carrier-fresh-after-kind-outage
title: AC-991 因 kind 环 26h 停摆而红：恢复后必须由周期机制（例程戳+Fact+载体同一 runId）把载体刷进 2× 窗口，手跑不算
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-991
---
## Finding

**AC-991 本轮是红的，红因不是产出者没了，而是它的宿主 kind 环停了 26h（读数采于 2026-12-19T11:32Z）**

- 判据读数：`.quay/report-goal-920.json` 的 `generatedAt=2026-12-18T07:36:55.853Z`、`refreshIntervalMinutes=720`、`runId=rep-20261218T073652Z-e9b1ce`、`evaluated=true` ⇒ 在 `2026-12-19T11:32:12Z` 实测 `ageMin=1675.3 > 1440`（=2×720）⇒ AC-991 判据 exit 1。载体本身没坏（`evaluated:true`、`snapshotRead:ok`、`citationsInvalid:0`），只是**过期**。
- 周期戳与载体同源：`.quay/routine-last-run.json` 的 `report-refresh=1797579407534`（`2026-12-18T07:36:47.534Z`），与载体的 `generatedAt` 属同一次运行，不是两条互不相干的读数。
- 为什么 26h 没刷新：`.quay/anchor.log` 里 `loop THREW ... The requested module './task-schema.ts' does not provide an export named 'beginTaskStatusRefSnapshot'` 实测 **20580** 条（`grep -c`），首条 line 117345 @ `2026-12-18T09:12:27Z`（worker kind），末条 line 192799 @ `2026-12-19T11:00:18Z`；抛错点是 `plugin/scripts/ready-pool-check.ts:194`，六种 kind 各自每 60s respawn 一次。这段时间 quality kind 一条完整轮记录都没有：最后一条完成轮是 pid 1172007 round 65 @ `2026-12-18T09:07:39.691Z`；下一次出现是 `2026-12-19T11:11:44.536Z` 的 `{"kind":"immediate-fact","routine":"throughput-ab-refresh"}`，**不是**完整轮记录（该行无 `halted` 键）。
- 恢复方式：只有整进程 anchor 重启清得掉 —— `2026-12-19T11:00:54Z restarting anchor` → `11:01:19Z takeover` → 五种 kind 全部 `loop started`；此后（line ≥ 192833）同一错误签名 **0** 条。当前 anchor pid 337351 的启动行即 `.quay/anchor.log:192858` 的 `quality-gate-driver: report-refresh 例程已装配（enabled, interval=720m，…）` ⇒ **产出者已在生产面装配**。
- 恢复后到本任务立案时仍未刷新：`2026-12-19T11:32Z` 时 quality kind 尚未跑完自重启后的第一轮（最后一条完整轮记录仍是 12-18 的 round 65），而 `report-refresh` 是 `qualityGateRoutines` 表里第 19 条、**表尾**（`plugin/scripts/quality-gate-driver.ts:3723`），它要等本轮前面的重例程走完才会被求值。
- 因此本任务要判的不是「产出者在不在」：`gap-ac991-report-refresh-producer-not-on-production-surface`[done, goal_ac=AC-991] 修的是**装配面**，而该修复今天是对的（产出者确实装配了）。它没兜住的是**uptime**：宿主环整体停摆 26h，装配正确也一发不跑。⇒ 本任务判的是「它是否真的在把载体刷进 2× 窗口内」，即 AC-991 要求的那种**活机制读数**，⛔ 不是又一次「谁手跑了一发 `quay report run` 写了载体」。

<!-- dedup-ref -->
同族已立案（仅追溯，不是本任务的门）：`gap-meta-kindrespawn`[todo，无 `goal_ac`] 处理的是 anchor 侧「同一错误签名无限 respawn、既不 cache-bust 也不升级」；本任务交付面是 AC-991 读的载体与 `report-refresh` 例程自己的闸，文件互不重叠（`driver-anchor.ts` vs `report-refresh-routine.ts`），故分案。`task-granularity-advice.ts --touches plugin/scripts/report-refresh-routine.ts` 实测 `peers:[]`。

**尾位挨饿的发生率读数（硬规则 12：只作观察项，不作阻塞）**：`.quay/quality-round.jsonl` 共 102013 条轮记录，其中 `skipped_routines` 非空 30 条；`report-refresh` 在 skip 计数里 **0** 次，同一尾段兄弟被跳过多次（`adr-enforcement-report` 19、`throughput-ab-refresh` 12、`task-semantic` 5）。⇒ 停机轮确实会跳过 due 的尾位例程，但对 `report-refresh` 至今未发生；本任务不据此要求改例程表顺序，只在「刷新没落地」时按 ⑥ 闸归因。

## AC

- [x] 在仓库根跑 `goals/AC-991-*.md` 里的判据原文（读 `.quay/report-goal-920.json`）⇒ exit 0，且载体 `generatedAt` 严格晚于基线 `2026-12-18T07:36:55.853Z`、`refreshIntervalMinutes` 仍为 `720`（必须是停摆之后新跑的一次，⛔ 不是旧残留）。证据见 `## Evidence`「AC1」：`2026-12-19T12:49:43Z` 实测 exit 0、`{"ageMinutes":48.5,"intervalMinutes":720}`；载体 `generatedAt=2026-12-19T12:01:14.819Z` 严格晚于基线、`refreshIntervalMinutes=720`、`runId=rep-20261219T120111Z-3c7216`。
- [x] 刷新能自证来自**周期机制**而非手跑：同一次刷新把 `.quay/routine-last-run.json` 的 `report-refresh` 从 `1797579407534` 推进，且 `.quay/quality-round.jsonl` 里出现 `"name":"report-refresh"` 且 `value.action:"refreshed"` 的 Fact（轮记录或 `immediate-fact` 皆可），其三处 `runId`（载体 / 戳所属运行 / Fact）一致 —— 只有载体被推进而戳与 Fact 不动 ⇒ 判为手跑，本项不满足。证据见 `## Evidence`「AC2」：戳 `1797579407534`→`1797681665713`；Fact `round=1 pid=337351 ts=2026-12-19T12:01:14.820Z` 带 `action:"refreshed"` 与 `runId=rep-20261219T120111Z-3c7216`（与载体逐字相同）；戳 `12:01:05.713Z` < runId 内嵌时刻 `12:01:11Z` < 载体 `generatedAt` `12:01:14.819Z` ≤ Fact `ts` `12:01:14.820Z`，同一 `runReportRefresh` 调用内 9 秒窗口。
- [x] 判据可假（负控制，证明本轮绿不是空转）：临时目录里放 `.quay/report-goal-920.json` 的副本，(a) 删掉 `refreshIntervalMinutes` ⇒ 判据 exit 1；(b) `generatedAt` 改到 `now-2000min` ⇒ exit 1；(c) 原样复制 ⇒ exit 0。三条臂的 exit code 原文贴进 Evidence。证据见 `## Evidence`「AC3」：A=1、B=1、C=0，三条臂的 stderr/stdout 原文均贴在案。
- [x] 若执行时载体仍未被周期刷新：从 `.quay/quality-round.jsonl` 的 `report-refresh` Fact 原文指出它停在哪一道闸（①配置坏 ②disabled ③halted ④current ⑤durable window ⑥run-failed）并修那道闸（⛔ 不用手跑 `quay report run` 写载体充数，⛔ 不改 AC-991 判据文本，⛔ 不新建第二套产出者/探针/例程）。前提不成立：本轮载体**已**被周期机制刷新 —— AC2 的 Fact `state:"verified"` + `action:"refreshed"` + `carrierAgeMinutes:1704`（>720 ⇒ ④`current` 未命中、⑤due ⇒ 落 ⑥ 且 run 成功），六道闸没有一道挡住它，故无闸可修；见 `## Evidence`「AC4」。

## DoD

- [x] 生产载体在**没有人工执行** `quay report run` / `quay-native report` 的前提下被 `report-refresh` 例程刷新（载体 + `.quay/routine-last-run.json` 戳 + quality-round Fact 同一次运行），且刷新后至少再求值一次判据仍 exit 0（与上一次求值之间至少有一条完整 quality 轮记录）。证据见 `## Evidence`「DoD」：刷新由 quality kind `pid=337351 round=1` 内联跑出；`.quay/gate-events.jsonl` 的 AC-991 序列 `11:57:35.258Z fail` → 刷新轮 `12:01:14.820Z` → 完整轮 `12:01:59.238Z` → `12:04:26.408Z pass` → `12:17:22.017Z pass`；刷新后完整 quality 轮记录 **11** 条。
- [x] 零代码改动是允许的终局，但它必须由上面「载体 / 戳 / Fact 同 runId」三条读数支撑；判据变绿而读数不齐 ⇒ 视为未完成，⛔ 不得只贴一个 exit 0。走的是零代码终局，三条读数齐（载体 `runId` / 戳推进 / Fact `runId` 逐字一致），见 `## Evidence`「AC2」「DoD」；本任务分支对 `packages/`、`plugin/` 的 diff 为空。
- [x] 若确实改了代码，改动落在 `## Touches` 列出的文件内，并带一条能取假的 test 臂（把实现改坏该臂会红）；⛔ 不调宽 2× 窗口、⛔ 不把 `refreshIntervalMinutes` 改大来换绿。前提不成立：零代码改动（终局经 AC2/DoD 三条读数支撑），故无 test 臂可加；⛔ 未改 2× 窗口、⛔ 未改 `refreshIntervalMinutes`（载体仍为 720）、⛔ 未改 AC-991 判据文本。

## Evidence

采集时刻 `2026-12-19T12:49:43Z`（UTC），生产面 `/data/home/yale/work/quay`。

### AC1 — 判据原文 exit 0，载体是停摆之后新跑的一次

```
$ node -e "<goals/AC-991-…md 的 criterion 字段原文>"
{"ageMinutes":48.5,"intervalMinutes":720}
exit 0
```

- 载体 `.quay/report-goal-920.json` 实测：`generatedAt=2026-12-19T12:01:14.819Z`（严格晚于基线 `2026-12-18T07:36:55.853Z`）、`refreshIntervalMinutes=720`、`runId=rep-20261219T120111Z-3c7216`、`reportId=report:d5ceb75e10962d7161bbce93d5d7e454b5606e89828e8eb9f9049d0012df01e4`、`evaluated=true`、`snapshotRead=ok`、`citationsInvalid=0`、`tasksScanned=3609`、`sections=12404`。
- `ageMinutes=48.5 ≤ 2×720=1440` ⇒ exit 0。

### AC2 — 载体 / 戳 / Fact 属于同一次运行

| 读数 | 值 |
|---|---|
| 载体 `runId` | `rep-20261219T120111Z-3c7216`（`.quay/report-goal-920.json`） |
| 戳 | `report-refresh` `1797579407534`=`2026-12-18T07:36:47.534Z` → `1797681665713`=`2026-12-19T12:01:05.713Z` |
| Fact | `.quay/quality-round.jsonl` `round=1 run_id=qg-prod-anchor pid=337351 ts=2026-12-19T12:01:14.820Z halted=false stopped_mid_round=false`，`{"name":"report-refresh","value":{"enabled":true,"intervalMinutes":720,"carrier":".quay/report-goal-920.json","carrierState":"ok","carrierAgeMinutes":1704,"runId":"rep-20261219T120111Z-3c7216","reportId":"report:d5ceb75e…","evaluated":true,"snapshotHash":"snap:156b853efb121fc1ce0d787344583b18f3c0a30fedf5db384433d08d27ab4f2d","tasksScanned":3609,"sections":12404,"refreshIntervalMinutes":720,"action":"refreshed","outcome":"ran-with-clusters"},"state":"verified"}` |

- **同一次调用的三条同步证据**：`writeLastRun(lastRunPath, ROUTINE_NAME, started)` 在 `plugin/scripts/report-refresh-routine.ts:495`、`runReport(root, now, …)` 在 `:497`，属同一个 `runReportRefresh` 调用 ⇒ 戳就是该轮的 `started`。时间序 `12:01:05.713Z`（戳）< `12:01:11Z`（`runId` 内嵌时刻）< `12:01:14.819Z`（载体 `generatedAt`）≤ `12:01:14.820Z`（Fact `ts`），全部落在同一轮（`round=1`、`pid=337351`）的 9 秒窗口内。
- **绑定关系的基线对照**：上一次刷新的旧戳 `1797579407534`=`2026-12-18T07:36:47.534Z` 与旧载体 `generatedAt=2026-12-18T07:36:55.853Z`（`runId=rep-20261218T073652Z-e9b1ce`）是同一 7~9 秒偏移模式 ⇒ 戳确实是该次报表运行的 `started`，不是另一条互不相干的读数。
- **手跑的反证判别量**：`refreshIntervalMinutes` 只在调用方显式传入时才非 `null`（`packages/quay/src/report/report-service.ts:914-916`，否则写 `null`）；`executeReportRun` 的非测试调用点中只有 `plugin/scripts/report-refresh-routine.ts:323` 传了它（`packages/quay/src/cli/report.ts:232,342`、`mcp-handlers.ts:1466`、`serve/report-routes.ts:276` 均未传）⇒ 载体声明 720 本身就是「由例程写」的判别量；且手跑既不写该戳，也不在该轮产生 `report-refresh` Fact。
- `report-refresh@cadence@attempt="null"` / `report-refresh@cadence=1797449380310` 是 `2026-12-16` 留下的旧签名键（载体当时未声明间隔），非本轮写入，不作为本轮证据。

### AC3 — 负控制三臂（临时目录 `/tmp/ac991-negctl`，判据原文逐字执行）

```
ARM A  delete refreshIntervalMinutes      → exit 1
  report carrier declares no usable refreshIntervalMinutes (undefined): a one-shot carrier is indistinguishable from a live one
ARM B  generatedAt = now-2000min          → exit 1
  report carrier is 2000min old, beyond 2x its declared 720min interval — re-run the routine before judging AC-989
ARM C  verbatim copy                      → exit 0
  {"ageMinutes":47.4,"intervalMinutes":720}
```

⇒ 本轮绿不是空转：两条改坏的臂都 exit 1，只有原样副本 exit 0。

### AC4 — 前提不成立（载体已被周期机制刷新），没有闸可修

- AC2 的 Fact 是 `state:"verified"` / `action:"refreshed"` / `carrierAgeMinutes:1704`：1704 > 720 ⇒ ④`current` 未命中；`isDue(interval 720m, lastRun=2026-12-18T07:36:47Z)` 为真 ⇒ ⑤ 放行；⑥ 的 `runReport` 成功且回读载体 `evaluated:true` ⇒ 落到 `refreshed`，**不是** `failed` / `not-due` / `current` / `disabled` / `halted`。
- ⇒ ①②③④⑤⑥ 六道闸没有一道把它挡住，无闸可修。⛔ 未手跑 `quay report run`、⛔ 未建第二套产出者/探针/例程、⛔ 未改 AC-991 判据文本。

### DoD — 无人工执行，且刷新后判据再求值为绿

- **无人工执行**：本轮刷新由 quality kind 在 `pid=337351 round=1` 内联跑出（同一条 Fact）；全程未在生产面执行 `quay report run` / `quay-native report`。
- **刷新后判据再求值仍 exit 0**（`.quay/gate-events.jsonl` 的 AC-991 序列）：
  - `2026-12-19T11:57:35.258Z` **fail** — `carrier is 1701min old, beyond 2x its declared 720min interval`
  - ——— 刷新轮 `round=1` @ `2026-12-19T12:01:14.820Z`（完整轮记录，`stopped_mid_round=false`） ———
  - ——— 完整轮 `round=2` @ `2026-12-19T12:01:59.238Z`（`halted=false`，`stopped_mid_round=false`） ———
  - `2026-12-19T12:04:26.408Z` **pass** — `acceptance passed (exit 0)`
  - `2026-12-19T12:17:22.017Z` **pass** — `acceptance passed (exit 0)`
  ⇒ 上一次失败求值与第一次成功求值之间存在 2 条完整 quality 轮记录（`round=1`、`round=2`），满足「至少一条」。
- **刷新后完整 quality 轮记录数**：`ts > 2026-12-19T12:01:14.820Z` 的完整轮记录 **11** 条（`round=2 … round=12`，均 `stopped_mid_round=false`）；同期 `ts > 2026-12-18T07:36:55.853Z` 的完整轮记录 **78** 条。
- **零代码改动**：本任务分支对 `packages/`、`plugin/` 的 diff 为空；改动只有本任务体（经 Provider ABI 写入）。

## Dark axis (ADR-007)

该轴仍暗,理由:本任务走零代码终局（由载体/戳/Fact 三条读数支撑），未新增或改变 packages/ 与 plugin/ 的模块依赖结构，故不产出 L_D/L_G 读数。

## Touches

- plugin/scripts/report-refresh-routine.ts
- plugin/test/report-refresh-routine.test.mjs
- tasks/gap-ac991-carrier-fresh-after-kind-outage.md
