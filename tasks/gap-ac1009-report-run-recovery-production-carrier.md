---
id: gap-ac1009-report-run-recovery-production-carrier
title: GOAL-920 的可恢复运行：report run 管道须在中断后真实续跑（manifest 带 recovery 记录 + 至少一个
  phase attempt≥2），且生产载体所指 run 就是续跑 run（AC-1009）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1009
---
## Proposal

**缺口读数（2026-12-20 本轮实测，逐字）**

```
$ cd /data/home/yale/work/quay && node -e '<goals/AC-1009-*.md 的 criterion 原文>'
UNMET: run rep-20261220T000147Z-2e6d1c has no recovery record
exit=1
```

- `.quay/report-goal-920.json` → `runId:"rep-20261220T000147Z-2e6d1c"`（`generatedAt:"2026-12-20T00:01:51.418Z"`）。
- 该 run 的 `run.json` 顶层键逐字：`schema,runId,snapshotId,provider,namespace,createdAt,updatedAt,phase,execution,cancelRequestedAt,reportId,phases,progress,usage,error,durationMs,synthesis,modelCalls` —— **无 `recovery`**，也**无执行者 pid**。
- `phases` 七条 `attempt` 全为 1（freeze/scan/plan/map/reduce/verify/write，00:01:47.954Z–00:01:51.418Z，整轮 ≈4s）；`execution:"inline"`。
- 代码侧：`executeReportRun` 只对**终态** run 早退（`packages/quay/src/report/report-service.ts:314`）；`record()` 的 `attempt` 由「该相位已有记录数 + 1」现算（`:334`），且只在相位**完成后**落盘 ⇒ 进程死在相位中途时，manifest 里没有任何「这个相位开始了但没完成」的事实；`plugin/scripts/report-refresh-routine.ts:307`（`runReportPipeline`）在同一进程里 `prepareReportRun`(:314) + `executeReportRun`(:323) 跑完，从不查找被中断的 run。`packages/quay/src/report/*.ts` 中 `recovery`/`recover` 命中 0。

**为什么这不是「加个字段」**：AC 要求生产载体所指 run 是续跑 run。载体由每次 `succeeded` run 的 write 相位重写，而常驻刷新链每 720 min（载体自述 `refreshIntervalMinutes:720`）产出**下一个** run。若续跑只是一次性演练，下一轮普通 run 一写载体，AC-1009 立刻回到 exit 1（生产载体判据是时间敏感的）。⇒ 本任务要求**每轮生产刷新都是「中断→续跑」两段执行**：恢复成为常态路径，而不是代码里一条没人走的死分支；同时保留一次真实 SIGKILL 的崩溃演练作为独立证据。

**不在范围内**（避免把判据做宽）：`failed` run 的重试（模型 TIMEOUT 那一族由 shard cache 的 resume 语义承担）、latest 晋升判据（AC-1004，在飞任务）、载体四态块（AC-1006）。本任务不写 goal store、不翻任何 GOAL/AC 状态。

<!-- dedup-ref --> **去重与粒度**：`grep -rl 'AC-1009' tasks/` ⇒ 0（含 needs-human）⇒ 无同 AC 任务。`task-granularity-advice.ts` 对下列 Touches 返回 `peers` 两个：`gap-goal920-latest-promotion-model-citation-gate`（ready，共享 `report-run-store.ts` / `report-service.ts`）与 `gap-report-carrier-four-states-block-and-surface-witness`（ready，共享 `report-service.ts`）。**保留独立**：前者判「谁能移动正式 latest」，后者加载体四态块；两者都不产出 run、不重启 run、不写 `recovery`/`executorPid`，且都已 `ready` 即将派发——合并会丢它们的 Plan 与独立验收。

## Plan

**P1 store（`packages/quay/src/report/report-run-store.ts`）**
- `RunPhaseRecord` 增 `status?: "started" | "completed"`（legacy 记录无此键 = completed，读时归一化，⛔ 不改写旧文件）。
- `RunManifest` 增：`executionAttempts: number`（run 级执行次数，创建时 1）、`executorPid: number | null`（当前执行者进程 pid，终态清空）、`recovery: RunRecovery | null`；`RunRecovery = { state:"recovered"; attempts:number; resumedFromPhase:RunStep; recoveredAt:string; interruptedAt:string|null }`。
- `readRun` 归一化上述三键（缺 ⇒ `executionAttempts:1`、`executorPid:null`、`recovery:null`），保持三态（ok/absent/unreadable）。
- 新增 `executorAlive(pid, runId)` 与 `findInterruptedRuns(root)`：`phase:"running"` 且 `executorPid` 为 null / `/proc/<pid>` 不存在 / 该 pid 的 cmdline 不含本 runId ⇒ 中断；返回具名 reason。活性只有这一个定义（⛔ 不用 `updatedAt` 够旧当代理量）。

**P2 service（`packages/quay/src/report/report-service.ts`）**
- 执行开始：`run.executionAttempts += 1` 并写盘；`run.executorPid = process.pid`；若进入时 `phase:"running"`（上次执行未终态）⇒ 写 `run.recovery = { state:"recovered", attempts: run.executionAttempts, resumedFromPhase: <悬空 started 记录的相位，无则下一相位>, recoveredAt, interruptedAt }`。
- 每相位**开始**先落一条 `status:"started"` 记录（attempt = 该相位已有 attempt 计数 + 1），完成时补 `status:"completed"` 记录（同一 attempt）；`record()` 不再用「已有记录数 +1」现算（`:334` 的旧算法会把 started/completed 双计）。
- 续跑从 `resumedFromPhase` 起：已 completed 的相位不重做（freeze 的快照读、scan/plan 的重建只作内存前置，⛔ 不再落相位记录；若执行者选择重做，必须落 attempt+1 记录并写明理由）。
- 终态 `finalise`：`executorPid = null`；`recovery` 保留（不因成功而抹掉）。终态早退（`:314`）保持：终态 run 永不被「续跑」；`phase:"running"` 且 `executorAlive` ⇒ 不执行、返回具名 error（第三态读数，⛔ 不回一个看似正常的 succeeded）。
- 节奏保留：把请求的 `refreshIntervalMinutes` 持久化到 manifest（或续跑入口显式传入），保证续跑 run 的 write 相位仍写出非 null 节奏（AC-991）。

**P3 CLI（`packages/quay/src/cli/report.ts`）**
- 恢复入口优先做成 `report run --resume <runId>`（现有 run 动词的旗标，避免新增子命令）；选定后 usage/help 同步；若最终选了新子命令，`plugin/test/quay-semantic-store-replay.test.mjs:487` 的 usage 正则按新集合更新。
- `report status --json` 把 `started` 未完成相位与 `completed` 分开呈现（⛔ 不能把 started 相位印成已完成），并显示 `executionAttempts`/`recovery`/`executorPid`。
- 入口拒绝条件：run 不存在/不可读 ⇒ exit 3；`executorAlive` ⇒ 非 0 + 具名原因；终态 ⇒ 非 0（恢复入口的成功语义是「本次确实续跑并终态化」，⛔ 不把「已经是 succeeded」报成 0 的假绿）。

**P4 生产生产者（`plugin/scripts/report-refresh-routine.ts`）**
- `runReportPipeline` 改为两段、两进程：段 1 以子进程执行 `report run`（同一 launcher/cwd）并停在指定相位**开始**处（落 started 记录 + pid 后退出）；父进程等其退出 ⇒ 段 2 走恢复入口续跑到 `succeeded`，write 相位照常重写 `.quay/report-goal-920.json`，并带入本轮 `refreshIntervalMinutes`。
- 检查点相位必须是固定、可复现的常量具名（建议 `map` 开始处，确定性路径与模型路径都成立），供测试与探针引用。
- 例程 Fact 三态语义不变：段 2 失败 ⇒ `failed:<具名原因>`；续跑被活执行者拒绝 ⇒ `failed:executor-alive:<runId>`，⛔ 不折叠成 `not-evaluated`。
- 若 `findInterruptedRuns` 非空，先续跑它再准备新一轮（避免孤儿 run 永久堆积）。

**P5 见证（测试）**
- 新增 `plugin/test/quay-report-run-recovery.test.mjs`，五个具名顶层 test（TAP 打印 `# Subtest: <name>`）：`plain-run-has-no-recovery-record`、`interrupted-run-resumes-with-recovery`、`live-executor-is-not-resumed`、`terminal-run-is-never-resumed`、`recovery-survives-finalise`。
- `plugin/test/report-refresh-routine.test.mjs` 增 `two-consecutive-refreshes-both-recovered`：两轮真实 `runReportPipeline`（⛔ 不用 `runReport` seam），两轮 carrier 的 runId 各自带 `recovery.state==="recovered"`，且 `refreshIntervalMinutes` 等于节奏。
- 既有 `phases`/`attempt` 断言文件（`quay-report-claude-map-reduce.test.mjs`、`quay-report-claude-map-reduce-replay.test.mjs`、`quay-report-webui-contract.test.mjs`）按 started/completed 成对的新语义更新，⛔ 不放宽到不验。

**P6 真实生产证据（DIR-026：真实对象被真实操作）**
- 在主检出根 `/data/home/yale/work/quay` 上，用本分支代码（`QUAY_PLUGIN_ROOT=<worktree>/plugin`、`--root /data/home/yale/work/quay`）起一次 detached 生产 run；轮询 `run.json` 直到出现**悬空 started 相位**，`kill -9` 该 pid，记录 `/proc/<pid>` 消失。
- 走 P3 恢复入口续跑到 `succeeded`；把中断前 run.json、kill 读数、resume stdout/exit、终态 run.json、`.quay/report-goal-920.json` 全文写进 `.quay/ac1009-recovery/`。
- 再用 P4 生产者路径跑一次刷新（真实 store、确定性路径），证明 carrier 的 runId 是**生产者产出**的续跑 run（不是手工续跑那个），并从 `goals/AC-1009-*.md` 的 `criterion` 字段取值重跑判据（⛔ 不手抄）。
- 收尾前再取一次载体与判据读数（避免被并发刷新覆盖后报告一个过期绿）。

## AC

- [ ] AC1 恢复记录可读且与普通 run 可区分：`plugin/test/quay-report-run-recovery.test.mjs` 的 `plain-run-has-no-recovery-record` 断言一次无中断 succeeded run 的 manifest `recovery` 为 null（或缺席读作 null，⛔ 不读成 recovered）且所有 phase `attempt` 为 1；`interrupted-run-resumes-with-recovery` 让一个 `phase:"running"`、执行者已不在的 manifest 经恢复路径跑到 `succeeded`，并逐条断言 `recovery.state==="recovered"`、`Number.isInteger(recovery.attempts) && recovery.attempts>=2`、`typeof recovery.resumedFromPhase==="string"` 且非空、`Number.isFinite(Date.parse(recovery.recoveredAt))`、`run.phases.some(p => Number.isInteger(p.attempt) && p.attempt>=2)`。
- [ ] AC2 活性是直接量而不是落盘字段：恢复入口对一个 `phase:"running"` 且执行者 pid 仍活的 run 拒绝恢复并给具名 reason（`live-executor-is-not-resumed` 臂，退出非 0）；终态 run 永不被续跑（`terminal-run-is-never-resumed` 臂）；执行者在终态把 `executorPid` 清为 null。pid 活性读 `/proc/<pid>` + cmdline 指向该 runId，⛔ 不用「manifest 时间戳够旧」代替。
- [ ] AC3 生产生产者每轮都产出续跑 run：`plugin/test/report-refresh-routine.test.mjs` 的 `two-consecutive-refreshes-both-recovered` 臂连续两轮调用生产管道（`runReportPipeline` 真实路径，⛔ 不用 seam），两轮各自写出的 carrier 所指 runId 的 manifest 都带 `recovery.state==="recovered"`，且两次 carrier 的 `refreshIntervalMinutes` 仍等于生产者节奏（AC-991 不回归）。
- [ ] AC4 真实崩溃演练：在主检出 workspace 根对真实 store 起一次 detached 生产 run，在悬空 started 相位存在时 `kill -9` 其 pid，再用恢复入口续跑到 `succeeded`；`.quay/ac1009-recovery/` 留下中断前 run.json、被 kill 的 pid 与 `/proc` 消失读数、resume stdout 与 exit、终态 run.json、当时 `.quay/report-goal-920.json` 全文，且终态 run.json 满足 AC1 的全部字段断言。
- [ ] AC5 生产载体由生产者产出的续跑 run 持有：随后用本分支代码跑一次 `report-refresh` 生产者路径（真实 store），`.quay/report-goal-920.json` 的 runId 指向**生产者自己产出**的续跑 run（⛔ 不是 AC4 手工续跑那个），其 run.json 的 `recovery`/`phases` 与 carrier 全文贴进 `.quay/ac1009-recovery/`。
- [ ] AC6 AC-1009 判据本身 exit 0：在本仓根用 `goals/AC-1009-*.md` 的 `criterion` 字段原文运行 `node -e`（⛔ 不手抄改写），退出 0；命令与输出逐字贴进 `.quay/ac1009-recovery/criterion.txt`，并在收尾时重取一次。

## DoD

- [ ] `RunManifest` 的 `recovery` / `executorPid` / `executionAttempts` / phase `status` 由真实执行路径写出，`report status --json` 可读；`plugin/test/quay-report-run-recovery.test.mjs` 全绿并贴出它在 `scripts/test.sh` 泳道里真实执行的运行行（⛔ 只贴本地 `node --test` 单跑）。
- [ ] 主检出 workspace 上存在一个**由生产者产出**的续跑 run 作为 `.quay/report-goal-920.json` 的 runId，且 AC-1009 判据在该载体上 exit 0（贴命令与输出原文）。
- [ ] 负控制：同一 workspace 上取一个普通（无中断）succeeded run 的 manifest，`recovery` 为 null、全 phase `attempt` 为 1 —— 证明「普通 succeeded run 不得算 recovered」这一半是读数不是声明。
- [ ] 同载体兄弟判据不回归：在 AC5 的 carrier 上，AC-989 与 AC-991 的 `criterion` 仍 exit 0（贴两条命令输出），证明续跑段没有把 `refreshIntervalMinutes` 或载体投影打掉。
- [ ] 终态早退仍有效：对一个已 `succeeded` 的 run 调恢复入口不被重写（`terminal-run-is-never-resumed` 臂 + 贴一次真实读数），证明「续跑」只在非终态、无活执行者时发生。

## Touches

- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/cli/report.ts
- plugin/scripts/report-refresh-routine.ts
- plugin/test/quay-report-run-recovery.test.mjs
- plugin/test/report-refresh-routine.test.mjs
- plugin/test/quay-semantic-store-replay.test.mjs
- plugin/test/quay-report-webui-contract.test.mjs
- plugin/test/quay-report-claude-map-reduce.test.mjs
- plugin/test/quay-report-claude-map-reduce-replay.test.mjs
- tasks/gap-ac1009-report-run-recovery-production-carrier.md
