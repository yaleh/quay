# AC-1012 生产者收敛 —— 证据包

任务：`tasks/gap-ac1012-unresumable-interrupted-run-wedges-report-refresh.md`
主题：**`runReportPipeline` 第 ① 步的恢复必须有界**——一个不可 resume 的孤儿 run 不得永久
挡住常驻生产者的写相（在那之前，AC-989/AC-1012 载体自该 run 出现起再未被重写）。

本目录可在下一轮**独立复算**：`commands.txt` 是逐条命令，`interrupted-runs.txt` /
`sha-readings.txt` / `criterion-existing.txt` / `carrier.json` 是它们的输出。

## 缺口（修复前）

```
$ grep '"name":"report-refresh"' .quay/quality-round.jsonl | tail -3
2026-12-21T13:16:35.489Z  failed          report run failed — interrupted run rep-20261221T124557Z-2ba80b could not be resumed (resumed): cancelled …
2026-12-21T13:26:48.203Z  not-evaluated   stopped-mid-round: the routine did not observe the stop within 5000ms — abandoned by the caller-side stop grace
2026-12-21T13:41:14.255Z  failed          report run failed — interrupted run rep-20261221T132505Z-02e95f could not be resumed (resumed): report model call map:3 failed … CITATION_UNKNOWN
```

三轮全部止于写相之前；载体 `generatedAt` 停在 `2026-12-21T01:05:41.196Z`。
`findInterruptedRuns(root)` 每轮返回的孤儿 ⇒ ① 每轮必抛 ⇒ **生产者的活性被自己的垃圾当人质**。
（完整逐行事实：`quality-round-report-refresh-facts.jsonl`；修复前 AC-1012 判据红读数：
`criterion-existing.txt` 末段，`verdict=fail`。）

## 修法

| 层 | 变更 |
|---|---|
| `packages/quay/src/report/report-run-store.ts` | 新增 **quarantine（write-once FACT）**：`runs/<runId>/quarantine.json` 承载 `reason` / `quarantinedAt` / `side` / `resumedFromPhase` / `phaseAtQuarantine` / `terminalPhase`；`quarantineInterruptedRun` 先写记录再终态化 manifest（`phase:"failed"`, `error:"quarantined: <reason>"`, `executorPid:null`）；`findInterruptedRuns` 不再返回已 quarantine 的 run。三态读取：**记录不可解析 ≠ 未 quarantine**（硬规则 3b）。 |
| `plugin/scripts/report-refresh-routine.ts` | 第 ① 步**有界**：resume 未达 `succeeded`（resumed-but-failed / cancelled / 抛错）⇒ 按名 quarantine 并**继续**准备新 run；`executor-alive` 是唯一不放弃的处置（会造出第二个写者），跳过并具名。其后**任何**失败都带 `[abandoned …]` 后缀，并以 `ReportPipelineFailure.interruptedRuns` 字段上到 Fact ⇒「新 run 也失败」时两个失败同时被点名。 |

## 读数索引

| 文件 | 对应 |
|---|---|
| `interrupted-runs.txt` | **AC2**（连跑 3 轮，每轮一个不可 resume 的孤儿：`findInterruptedRuns` 前后列表 + 每条的具名 quarantine 记录）与 **AC3**（caller-side stop grace 放弃后，下一轮把该 run resume 到 `succeeded`，计数归 0） |
| `mutation-red-reading.txt` / `mutation-green-reading.txt` | **DoD 1** —— 把 quarantine 改回 `throw`（pre-fix 形状）时 AC1/AC1-negative/AC2/AC2-throwing/AC3 **5/5 红**；恢复后 **5/5 绿** |
| `sha-readings.txt` | **AC4** —— 两棵树（工作树 vs `HEAD` blob；主检出作对照）上 `report-service.ts` 的 `git hash-object` 读数，断言相等 |
| `carrier.json` | **AC4** —— 修复后 pipeline 产出的 `.quay/report-goal-920.json` 全文 |
| `criterion-existing.txt` | **AC4** —— `goals/AC-1012-*.md` 的 `criterion` 字段**原文** + 以 workspace root 为 cwd 的 `stdout` / `exit`（修复前 exit 1，修复后 exit 0 + `{"producerSha":"…","bound":true}`） |
| `quality-round-report-refresh-facts.jsonl` | 修复前生产轮记录（`name=report-refresh` 的全部行） |
| `ac5-regression.txt` | **AC5** —— 两个测试文件的手工 `node --test` |
| `ac5-scoped-gate.txt` | **AC5** —— `scripts/test.sh --for-task … --allow-thin` |
| `commands.txt` | 以上全部命令的原文 |

## 不新引入未测量阈值（DoD 4）

本次没有新增任何超时 / 重试 / 宽度字面量。复用的 `STOP_GRACE_MS_DEFAULT = 5000`
（`plugin/scripts/quality-gate-driver.ts:3966`）测的是**调用方在停机请求后愿意等待例程收尾的
墙钟时间**——它是 AC3 的**复现条件**（例程被它放弃），不是本任务引入的阈值；本任务只保证
「被它放弃之后，下一轮仍能前进」。
