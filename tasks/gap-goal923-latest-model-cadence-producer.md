---
id: gap-goal923-latest-model-cadence-producer
title: GOAL-923 AC-1048｜正式 latest 必须由周期生产推进：report-refresh 增加 model
  合成窗口（succeeded ∧ synthesis.source=model ∧ provenance.transport），冻结的 latest
  不得与「新鲜」同形
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-923
  actorKind: mcp
goal_ac: AC-1048
---
**type:** proposal

## Proposal

**对象**：AC-1048（GOAL-923，`status: active`，goal driver 于 2026-12-23T12:08Z 由 triage 激活，fidelity `faithful`）。今天在权威 root（主检出）逐字取到的红读数：

```
$ node packages/quay/bin/quay.js goal gate AC-1048 --json
verdict: fail
reason: acceptance failed (exit 1) — UNMET: latest run carries no provenance block, so its serving identity is invisible | the promoted latest has not advanced for 2679min, beyond 2x the declared 720min interval — a summary carrier can stay fresh while the formally promoted report stays frozen
treeSha: 7243fef6d44894b8bd84a0afae627f6ef7141faa   (2026-12-23T13:05:49Z)
```

载体读数（同一棵树）：

```
.quay/reports/latest.json → {"schema":"quay-report-latest/v1","runId":"rep-20261221T150526Z-9937f0","updatedAt":"2026-12-21T16:27:05.000Z"}
.quay/reports/runs/rep-20261221T150526Z-9937f0/run.json  mtime 2026-12-21T16:27:05.779Z
  phase=succeeded  synthesis.source=model  synthesis.role=report-synthesizer  modelCalls=51  provenance=<absent>
.quay/report-goal-920.json → refreshIntervalMinutes=720, generatedAt=2026-12-23T04:43:53Z, runId=rep-20261223T044346Z-b9a548
```

即：AC-991 读的那份摘要载体今晨刚刷新，而正式 `latest` 自 2026-12-21T16:27Z 起冻结；此后 19 个 run（`rep-20261221T154747Z-2aa015` … `rep-20261223T044346Z-b9a548`）**全部**是 `synthesis.source:"deterministic"` / `modelCalls:0` / `provenance:null` / `latestPromotion.moved:false`，5 条 reasons 逐轮相同。这正是 AC-1048 点名的「冻结的 latest 与『新鲜』同形」。

**结构性成因（所以改闸门无效——闸门是对的）**：常驻产出者按政策就是确定性的 —— `plugin/scripts/report-refresh-routine.ts:151` `REFRESH_SYNTHESIS_POLICY = "deterministic-provisional"`；它的 `runReport` 在 `:487` 调 `service.prepareReportRun({…})` **不传 `synthesis`**（`packages/quay/src/report/report-service.ts:76` ⇒ `DETERMINISTIC_SYNTHESIS`），随后 `:500` spawn `report run --execute-run <runId>`，而 `--execute-run` 路径（`packages/quay/src/cli/report.ts:238 executeDetachedRun`）只读盘上 manifest、**忽略** synthesis 旗标。⇒ 周期平面在结构上不可能移动 `latest`；唯一能移动它的 `quay report run --model <ns>` 没有任何周期调用者。AC-1004 的闸门（`packages/quay/src/report/report-run-store.ts:1101 assessLatestEligibility`）因此在正确地拒绝确定性 run —— 缺的不是判据，是**一个会跑模型的周期轮**。

**要交付的机制：一个产出者、两个窗口（⛔ 不是第二个产出者）**

- 确定性窗口照旧：按声明间隔准备/执行确定性 run，落 AC-989/991 载体（这条不得因 model 窗口的成败而中断）。
- model 窗口（新增）：按声明间隔（或 `loop.report_refresh:` 里 ≤ 声明间隔的显式子节奏）用 `synthesis: {source:"model", role:"report-synthesizer", limits: DEFAULT_MODEL_LIMITS}` 准备 run，让**冻结在 manifest 上的**合成计划把执行带进模型分支（`report-service.ts:369-370` 的 `wantModel`）。
- 晋升仍走**同一条**写入期单闸：routine ⛔ 不新增晋升规则、⛔ 不自己写 `latest.json`；它只**回读盘上**的 `latest.json` + 该 run 的 `run.json`，把 `latestPromotion`、manifest age（分钟）与 `2×refreshIntervalMinutes` 阈值写进本轮 Fact。

**实测约束（取自 12-21 那次真实 model run，⛔ 不是估计）**

1. `rep-20261221T150526Z-9937f0`：45 次 launcher 调用（15 failed / 30 ok / 6 reused）、`usage.actual=10,600,805` tokens、wall 15:05:26Z→16:27:05Z ≈ **82 分钟**。⇒ model 的 map/reduce **不得内联跑在 driver 轮内**：今天 `:526` 是在 routine 进程内 `await service.resumeReportRun(...)`，确定性路径秒级，模型路径会把质量 driver 堵一小时以上；且 `:507` 的 `spawnSync(… timeout: 600_000)` + checkpoint 在 `map` 是给确定性路径定的量级。⇒ 模型轮必须**分离执行 + 跨轮可续**（本轮记 `running`，后续轮 resume 终结；`executorAlive` / `executionAttempts` 载体已在）。执行者单次 Bash 同样 ≤600s，所以这条不只管 driver。
2. 晋升闸要求 `modelCalls>0` ∧ `servedModel` 非空。⇒ 一次「全部 cache reuse」的模型轮**不晋升是对的**；窗口必须把它写成具名 reason（与「模型没跑」可区分），⛔ 不得把 `moved:false` 读成新鲜。
3. namespace：`run.namespace.servedModel` 由 `.quay/config.yml` 的 `loop.semantic_warmup.served_model` 解析（今日缺席 ⇒ `"unassigned"`），而 12-21 那次记的是 `v4.1flash`。模型窗口若在 `unassigned` 下跑，载体身份与实际服务的模型就分叉（GOAL-923 S2）。⇒ 声明真实 served model 并贴回读，或按名拒绝，⛔ 不填默认值。

**裁定冲突（显式记录，⛔ 不静默推翻）**：GOAL-923 正文的 `## 决策（2026-12-22 人裁定）` 明确接受「`latest` 可以 stale」，并写「⛔ 不为 stale latest 立 AC/任务」；AC-1048（2026-12-23T12:08Z 由 goal driver 激活，fidelity `faithful`）要求其反面。本任务按**现役** AC 实现；若人在执行轮重申 2026-12-22 裁定，正确的出路是撤回本任务 + 退役 AC-1048（一条出路，不是本任务的阻塞项）。⛔ 任何情况下都不许去 touch `run.json` 的 mtime、或手写 `latest.json`，让判据变绿 —— 那是「结构上不可能取假的量」（硬规则 4）。

<!-- dedup-ref --> 去重（按机制不按症状）：`grep -rl 'goal_ac:.*AC-1048' tasks/` = **0**（无任何状态的任务承接此 AC）；`task-granularity-advice.ts --touches plugin/scripts/report-refresh-routine.ts --touches plugin/test/report-refresh-routine.test.mjs --touches plugin/probes/report-refresh.md` ⇒ `peers: []`、`mentions: []`（决定：**separate**）。关联但不同（traceability only，不构成任何工作顺序要求）：`gap-report-promotion-single-rule`（AC-1017，done）已把「两条路径共用一条晋升规则」落地；`gap-meta-report-refresh-routine`（AC-989，done）已把确定性常驻产出者落地；`gap-goal920-latest-promotion-model-citation-gate`（AC-1004，done）已把晋升闸落地。三者都没有给周期平面一个 model 窗口 —— 那正是本任务新增的机制。

## AC

- [ ] AC1｜**model 窗口真的用模型计划准备（断言实参，不以「spawn 过」代证）**：`node --test plugin/test/report-refresh-routine.test.mjs` exit 0（`fail 0`、`tests>0`），新增具名用例至少覆盖：①model 窗口 due ⇒ 传给准备路径的 `synthesis` 满足 `source==="model"` ∧ `role==="report-synthesizer"` ∧ `limits` 非空（用注入 seam 断言实参，贴用例名）；②盘上 model run 仍是 `running` 且执行者存活 ⇒ 该轮**再准备一条新 run 的次数为 0**，并记具名 `not-evaluated:running`（贴用例名与该轮读数）；③同一轮里确定性窗口不受影响：AC-989 载体照旧落盘且 `evaluated:true`（贴该轮 Fact 的 `state`/`value.action`）。
- [ ] AC2｜**负臂可打红（≥2 条独立注入，各自 exit 1、首句可归因、默认路径 exit 0）**：①model 轮结果被写成「晋升了」而盘上 `latest.json` 未变 ⇒ exit 1，首句点名读数来自 `latest.json` 回读；②model 窗口的合成计划被改回 deterministic ⇒ exit 1，首句点名「model window prepared a deterministic plan」；③（可选第三臂）`run.json` 的 `provenance.transport` 缺失/为空 ⇒ 该 run 不被计为新鲜 latest，具名 reason 进 Fact。贴三条注入的环境变量名、exit code 与 stderr 首句。
- [ ] AC3｜**生产读数：正式 latest 由周期产出者自己推进（不是手写指针），AC-1048 criterion 逐字 exit 0**：从任务 worktree 用 routine 自己的 CLI 入口对权威 root 驱动一轮 model 窗口（`node --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root <主检出> --json`，同一条代码路径，⛔ 不是另写一个脚本），贴：①`latest.json` 的 `runId`（须 ≠ `rep-20261221T150526Z-9937f0`）与 `updatedAt`；②该 run `run.json` 的 `phase`、`synthesis.source`、`modelCalls`（>0）、`provenance.transport`（非空原文）、`provenance.servedModel`；③`stat -c %y` 的 mtime；④`node packages/quay/bin/quay.js goal gate AC-1048 --json` ⇒ `verdict:"pass"`，且其 stdout/读数显示 `ageMinutes <= 2×intervalMinutes`。⛔ 测试里的假 run、手写 `latest.json` 都不算（硬规则 4 推论三：AC 必须读生产载体）。
- [ ] AC4｜**冻结与新鲜取值可区分 + 仍是单产出者**：①失败/无调用的轮与成功轮的读数**不同形**：贴两条 Fact 原文片段（一条 `moved:true` + age，一条 `moved:false` + 具名 reasons + age/阈值），并指出判「冻结」用的是哪个字段；②装配点数量与改动前一致（`grep -c 'reportRefreshRoutineFromConfig' …` 贴改动前后两个数）⇒ 未新增 routine / driver kind；③`bash scripts/test.sh --for-task gap-goal923-latest-model-cadence-producer --allow-thin` exit 0。

## DoD

- **真实落地** = 由周期产出者（routine 自己的入口/轮）驱动的一次**真实 Claude map/reduce** report run 跑到 `succeeded`，`latest.json` 推进到它，`run.json` 带非空 `provenance.transport`，且在权威 root 上 AC-1048 的 criterion exit 0。⛔「测试里有一个假 run 走过这条路径」「`latest.json` 被手写指向新 run」都不算。
- **冻结态可判**：一次失败或 `modelCalls:0` 的模型轮之后 `latest.json` 不动，Fact 写明具名 reason 与 age，读的人不会把它当成新鲜（硬规则 3b：读不懂/未评估不得与合格同形）。
- **单产出者**：确定性载体（AC-989/991）的节奏与落盘不被 model 窗口的成败牵连；不新增 routine、不新增 driver kind、不新增第二条晋升规则、不改 `assessLatestEligibility`。
- 若人在执行轮重申 2026-12-22 裁定：撤回本任务 + 退役 AC-1048 是合法收尾，须记录裁定出处；⛔ 不是靠改 mtime / 手写指针让 criterion 变绿。
- 该轴仍暗,理由:本改动只在一个既有 routine 内新增一个窗口与一条分离执行路径，不新增包间依赖边、不改模块边界，L_D/L_G 无位移可测。

## Touches

- tasks/gap-goal923-latest-model-cadence-producer.md
- plugin/scripts/report-refresh-routine.ts
- plugin/test/report-refresh-routine.test.mjs
- plugin/probes/report-refresh.md