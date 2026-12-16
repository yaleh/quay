---
id: gap-meta-report-layout
title: AC-989 reads a production carrier (.quay/report-goal-920.json) that no
  mechanism in the repo writes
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
AC-989's criterion requires .quay/report-goal-920.json, but grep over the whole repo finds that path only in its own goal record and one task body; the report service writes .quay/reports/{latest.json,snapshots/,runs/} instead, so the AC exits 3 (not-evaluated) every round no matter what lands.

本轮读数（criteria[30].verdict）= `"not-evaluated"`，采于 2026-12-16T16:04:45Z，由 meta-driver 机械采集。
涉及机制关键词：`REPORT_LAYOUT`（立案前已搜既有任务，无人认领）。

## Resolution（本任务落地了什么，⛔ 不是新建并行机制）

结论是第一种：**已有机制（`report run` 的 write 相位）拥有全部读数，只是它从不写 AC-989 读的那个路径**。⇒ 在该相位里把读数投影成载体，而不是新造一个生成器、更不是手写一张声明表。

- `REPORT_LAYOUT.goalCarrierFile`（`packages/quay/src/report/report-snapshot.ts`）——载体路径的唯一真源，与既有 `snapshotsDir/runsDir/latestFile` 同一常量，不另立第二份。
- `buildGoalCarrier` / `writeGoalCarrier` / `readGoalCarrier`（`report-service.ts`）——在写完不可变报告与 `latest` 指针之后投影：全部回读磁盘（冻结快照、报告、latest 指针），不复制内存值。
- 每个布尔都有**能取假的推导**（硬规则 4）：
  - `maintenance.allTasks` = 冻结快照完整 ∧ 快照 task id 集合 ≡ 报告 task id 集合 ∧ 快照**回读**后仍 hash 到自己的 id；
  - `maintenance.incrementalDirtySections` = coverage 的 `miss` 等于**对报告自身 task 行独立重数**出的 miss，且每个 canonical section 都带 cache 状态（hit/miss/deferred/tombstoned/dangling 之和 = section 数）；
  - `report.fullHistory` = 报告声明**这一份** snapshotId/frozenAt、覆盖全部冻结 task、且冻结 store 非空；
  - `report.snapshotHash` = 冻结快照 id，且已经过回读校验（不是拷贝一个字符串）；
  - `report.citationsValidated` = verify 相位 evaluated、检查数**恰好等于**交给它的 item 数、invalid = 0；
  - `delivery.{cli,mcp,webUi}` = 声明面（`REPORT_DELIVERY_SURFACES` 指名三个 surface 模块与它们共享的 reader）+ 本相位实测的一半（报告可读、latest 指针指向本报告）。
- 空 store 的 run 会写出一份 `fullHistory=false / citationsValidated=false` 的载体 ⇒ 判据 exit 1（失败），绝不当成 pass（硬规则 3b）。失败的 run 不写、也不覆盖上一次成功的载体；载体写失败**记进 run 的 write 相位 note**，不静默吞掉。

## Acceptance Criteria
- [x] `node --test plugin/test/goal920-report-carrier.test.mjs` ⇒ The report service (or a routine probe) writes .quay/report-goal-920.json from its own frozen-snapshot/run readings with snapshotHash equal to the frozen snapshot id, so AC-989's criterion evaluates; and an empty workspace still reads not-evaluated (exit 3) rather than pass.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

**判据实跑（6/6 绿，`node --no-warnings --experimental-strip-types --test plugin/test/goal920-report-carrier.test.mjs`，本 worktree）**，每一臂都是一条独立的声明：

- **A 生产写入 + 判据通过**：两 task 的 workspace 跑一次真实报告 run ⇒ `.quay/report-goal-920.json` 落盘；`report.snapshotHash` **等于**冻结快照 id（并用 `readFrozenSnapshot` 回读确认该文件仍 hash 到自己）；九项读数全 true；**判据本身从 goal 记录里读出来**（不在此文件里重打一遍）以 shell 命令在该 workspace 跑 ⇒ exit 0，stdout 的 `report.snapshotHash` 与快照 id 一致。
- **B 空 workspace ⇒ not-evaluated**：没有 report run ⇒ 无载体，同一判据 exit 3，stderr `report carrier unavailable`。⛔ 不是 0。
- **C 布尔是派生的**：对**空 store** 跑一次报告 ⇒ 载体照写（缺席被陈述，不是被藏起来），但 `fullHistory=false`、`citationsValidated=false`、`incrementalDirtySections=false`，`reason` 逐条点名，判据 exit 1。⇒ A 臂的 true 是量出来的，不是写死的。
- **D 判据能取假**：把已落盘载体的 `incrementalDirtySections` / `citationsValidated` / `delivery.webUi` 分别改成 false ⇒ 判据分别 exit 1；恢复原文件 ⇒ 回到 exit 0。
- **E 只有成功的 run 写载体**：`failAt:"verify"` 的 run ⇒ 相位 failed 且无载体；先成功一次、再让一次 `failAt:"map"` 失败 ⇒ 载体字节不变（不被覆盖）。
- **F delivery 铆在真实模块上**：三个 surface 模块（`cli/report.ts`、`mcp-handlers.ts`、`serve/report-routes.ts`）在**去注释后**的源码里确实调用声明的 reader（按位置判定，注释提到不算）；负控制：不含该调用的模块与不存在的模块都判 false（谓词非空转）；同一 workspace 下 `showReport` / `latestReport` / `validateReport` 解析到**同一个 reportId**；载体的 `delivery.carrier` = `.quay/reports/runs/<runId>/report.json`。

**真实全量读数（本 worktree 实跑 `quay report run --root . --json`，exit 0）**：

```
runId=rep-20261216T163256Z-ad35a0  reportId=report:21c34c0649707b…dfc160
maintenance { allTasks:true, tasksScanned:3552, tasksMalformed:0, tasksWithoutShape:63,
              incrementalDirtySections:true, sections:12213, miss:12198, hit:0,
              deferred:15, tombstoned:0, dangling:0 }
report      { fullHistory:true, snapshotHash:"snap:55b5a48a34ed9c291be1da3df41ee2856ab3b4e39735820e603728cce3ff896a",
              snapshotRead:"ok", citationsChecked:12213, citationsInvalid:0, citationsValidated:true }
delivery    { cli:true, mcp:true, webUi:true, carrier:".quay/reports/runs/rep-20261216T163256Z-ad35a0/report.json",
              reportReadable:true, latestPointer:true }
evaluated:true  reason:null
```

同一 worktree 里把 AC-989 的 criterion 原文跑一遍 ⇒ **exit 0**，stdout 即上面的 JSON（`{"goal":"GOAL-920",…}`）。

**回归/静态面**：`tsc --noEmit -p packages/quay` exit 0；既有报告测试全绿（`quay-report-snapshot` 7/7 + `quay-report-incremental` + `quay-report-map-reduce-replay` 合计 21/21；`quay-report-webui-contract|window|citations` 3/3）；`carrier-registry-completeness` 7/7（`report-goal-920.json` 不匹配登记谓词，故**不需要**新增 registry 条目——这是跑出来的结论，不是推断）。`.gitignore` 增补 `**/.quay/report-goal-920.json`：该载体在 `.quay/reports/` 之外，而本仓库没有 `.quay/` 兜底规则。

## Residual（⛔ 逐字，不粉饰）

- **载体由 report run 写入；生产主检出目前没有跑过 report run**，因此 AC-989 在 GOAL-920 的判据 cwd 里**仍是 exit 3**，直到该 workspace 真的跑一次 `quay report run`。「谁周期触发报告生成」属于 GOAL-920 S2 的例程驱动面（`gap-quay-task-semantic-maintenance-routine`），本任务不新造第二个写者，也不把定期触发塞进本任务。
- **delivery 是声明 + 半个实测**：三个 surface 跨进程，write 相位观察不到它们；声明由本任务的测试铆住（模块调用点 + 三 reader 同 reportId），载体里另存 `reportReadable` / `latestPointer` 两个**实测**值。⛔ 不声称它是 per-surface 的运行时观测。
- 载体描述的是**最近一次成功报告**（带 `generatedAt` / `runId` / `snapshotHash`），不是当前 store 的实时视图；要判新鲜度仍走 `report latest` 的 current/stale。

## Dark axes（ADR-007）

- L_D import-graph-check: files=713 edges=2216 valueSccs=0 typeSccs=0 reverseEdges=0 kernelChecked=true kernelViolations=0 gateLayerViolations=0 retiredShimHits=0 verdict=ok（本 worktree 实跑 `plugin/scripts/import-graph-check.ts`，PASS）
- L_G archguard: cycles=0 maxScc=1 evaluated=true（scope b4f87b21，package 粒度目录级环；snapshot 2026-12-16T16:15:59Z **早于本提交**，故该读数不含本改动 —— 本改动只新增 `node:fs`/`node:path` 与既有的 `kernel/write-json-atomic` import，`report-service.ts` 已传递依赖该 kernel 叶，未新增跨包边；未刷新 archguard snapshot 是因为它是对主检出的全量分析，而本任务只在 worktree 内改动）

## Touches
- `packages/quay/src/report/report-service.ts`
- `packages/quay/src/report/report-snapshot.ts`
- `goals/AC-989-quay-task-extraction-and-full-history-report-production-carr.md`
- `plugin/test/goal920-report-carrier.test.mjs`
- `.gitignore`
- `tasks/gap-meta-report-layout.md`