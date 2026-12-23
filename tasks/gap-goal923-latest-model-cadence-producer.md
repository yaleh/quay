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

- [x] AC1｜**model 窗口真的用模型计划准备（断言实参，不以「spawn 过」代证）**：`node --test plugin/test/report-refresh-routine.test.mjs` exit 0（`fail 0`、`tests>0`），新增具名用例至少覆盖：①model 窗口 due ⇒ 传给准备路径的 `synthesis` 满足 `source==="model"` ∧ `role==="report-synthesizer"` ∧ `limits` 非空（用注入 seam 断言实参，贴用例名）；②盘上 model run 仍是 `running` 且执行者存活 ⇒ 该轮**再准备一条新 run 的次数为 0**，并记具名 `not-evaluated:running`（贴用例名与该轮读数）；③同一轮里确定性窗口不受影响：AC-989 载体照旧落盘且 `evaluated:true`（贴该轮 Fact 的 `state`/`value.action`）。
- [x] AC2｜**负臂可打红（≥2 条独立注入，各自 exit 1、首句可归因、默认路径 exit 0）**：①model 轮结果被写成「晋升了」而盘上 `latest.json` 未变 ⇒ exit 1，首句点名读数来自 `latest.json` 回读；②model 窗口的合成计划被改回 deterministic ⇒ exit 1，首句点名「model window prepared a deterministic plan」；③（可选第三臂）`run.json` 的 `provenance.transport` 缺失/为空 ⇒ 该 run 不被计为新鲜 latest，具名 reason 进 Fact。贴三条注入的环境变量名、exit code 与 stderr 首句。
- [x] AC3｜**生产读数：正式 latest 由周期产出者自己推进（不是手写指针），AC-1048 criterion 逐字 exit 0**：从任务 worktree 用 routine 自己的 CLI 入口对权威 root 驱动一轮 model 窗口（`node --experimental-strip-types plugin/scripts/report-refresh-routine.ts --root <主检出> --json`，同一条代码路径，⛔ 不是另写一个脚本），贴：①`latest.json` 的 `runId`（须 ≠ `rep-20261221T150526Z-9937f0`）与 `updatedAt`；②该 run `run.json` 的 `phase`、`synthesis.source`、`modelCalls`（>0）、`provenance.transport`（非空原文）、`provenance.servedModel`；③`stat -c %y` 的 mtime；④`node packages/quay/bin/quay.js goal gate AC-1048 --json` ⇒ `verdict:"pass"`，且其 stdout/读数显示 `ageMinutes <= 2×intervalMinutes`。⛔ 测试里的假 run、手写 `latest.json` 都不算（硬规则 4 推论三：AC 必须读生产载体）。
- [x] AC4｜**冻结与新鲜取值可区分 + 仍是单产出者**：①失败/无调用的轮与成功轮的读数**不同形**：贴两条 Fact 原文片段（一条 `moved:true` + age，一条 `moved:false` + 具名 reasons + age/阈值），并指出判「冻结」用的是哪个字段；②装配点数量与改动前一致（`grep -c 'reportRefreshRoutineFromConfig' …` 贴改动前后两个数）⇒ 未新增 routine / driver kind；③`bash scripts/test.sh --for-task gap-goal923-latest-model-cadence-producer --allow-thin` exit 0。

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

## Evidence（2026-12-23；任务分支 + 权威 root `/data/home/yale/work/quay`）

**AC1** — `node --test plugin/test/report-refresh-routine.test.mjs` ⇒ `tests 31 / pass 31 / fail 0`。具名用例与读数（测试日志原文）：
- `AC1-① — the model window prepares a MODEL plan: source=model, role=report-synthesizer, limits non-empty` ⇒ `synthesis={"source":"model","role":"report-synthesizer","limits":{"timeoutMs":300000,"maxTurns":2,"concurrency":4,"retries":1,"maxWallMs":1800000,"retryBackoffMs":1500}}`，`servedModel="v4.1flash"`，`action="started"`（断言的是 prepare seam 的**实参**，⛔ 不是「spawn 过」）。
- `AC1-② — an in-flight model run with a live executor prepares ZERO new runs and records not-evaluated:running` ⇒ `{"prepares":0,"action":"running","reason":"not-evaluated:running — rep-20261223T134224Z-7ff98b is running and its executor is ALIVE (pid 894481: pid 894481 is executing run rep-20261223T134224Z-7ff98b); zero new runs prepared this round"}`（执行者存活是真实 `/proc/<pid>/cmdline` 读数，子进程 argv 内含 runId）。
- `AC1-③ — in the same round the deterministic window still lands the AC-989 carrier (evaluated:true)` ⇒ `fact.state="verified"`、`fact.value.action="refreshed"`、`fact.value.evaluated=true`、同一轮 `value.modelWindow.action="started"`；`.quay/report-goal-920.json` `evaluated:true`。

**AC2** — 三条独立注入（drill-only env；生产从不设置；默认路径 exit 0）。证据：`AC2-①/②/③` 三用例 + 日志原文：
- `QUAY_REPORT_REFRESH_DRILL_CLAIM_MOVED=1` ⇒ exit **1**，stderr 首句：`latest.json readback names "rep-other-run", not rep-20261223T134225Z-8caa76 — a promotion claim the pointer does not carry is not fresh (⛔ the pointer is the authority, never this round's claim)`；同一健康 fixture 无该 env ⇒ exit **0**。
- `QUAY_REPORT_REFRESH_DRILL_DETERMINISTIC_PLAN=1` ⇒ exit **1**，stderr 首句：`model window prepared a deterministic plan (synthesis.source="deterministic") — refusing to prepare a run that the promotion gate can never accept as the formal latest`。
- `QUAY_REPORT_REFRESH_DRILL_NO_TRANSPORT=1` ⇒ exit **3**（not-evaluated，⛔ 不是新鲜），Fact reason：`frozen: the formally promoted latest is NOT this run — provenance.transport is missing/empty (declared "replay") — the serving identity is invisible`。

**AC3** — 生产读数（任务 worktree 的 routine 自己的 CLI 入口，`--root /data/home/yale/work/quay`）：
- 轮 1 启动：`rep-20261223T134457Z-9f4de4`，`synthesis.source=model role=report-synthesizer limits=6 key(s)`，detached executor pid `1595955`（`execute.log`），本轮立即返回（⛔ map/reduce 未跑在轮内）。
- `latest.json` ⇒ `runId="rep-20261223T134457Z-9f4de4"`（≠ `rep-20261221T150526Z-9937f0`），`updatedAt="2026-12-23T14:53:13.947Z"`，`reportId="report:389aa07e3ee5cfff4fbb193a4e912acdaa6855a84e4c1ce186643b0401dd9bbc"`。
- 该 run `run.json` ⇒ `phase="succeeded"`、`synthesis.source="model"`、`progress.modelCalls=52`（>0）、`provenance.transport="claude-code"`（非空原文）、`provenance.servedModel="v4.1flash"`、`provenance.declaredModel="v4.1flash"`、`latestPromotion={"moved":true,"reasons":[]}`、`usage={"actual":11176077,"unavailable":false,...}`；wall 21:44:57→22:55:55（≈71 分钟，37 ok / 15 failed，失败由 repair 重试收敛）。
- `stat -c %y .quay/reports/runs/rep-20261223T134457Z-9f4de4/run.json` ⇒ `2026-12-23 22:53:13.948744805 +0800`。
- `node packages/quay/bin/quay.js goal gate AC-1048 --json` ⇒ `verdict:"pass"`、`reason:"acceptance passed (exit 0)"`、`evaluationRoot="/data/home/yale/work/quay"`；criterion 原文 stdout：`{"runId":"rep-20261223T134457Z-9f4de4","transport":"claude-code","ageMinutes":3,"intervalMinutes":720}`（3 ≤ 2×720）。**基线**（同一 root，跑之前）：`verdict:"fail"`，`…2720min, beyond 2x the declared 720min interval…`。
- 该 run 是**真实 Claude map/reduce**（`transport:"claude-code"`、`usage.actual=11,176,077` tokens、52 条 launcher 记录），由 routine 自己的入口驱动；`latest.json` 由 report service 的**同一条写入期单闸**推进，routine 从未写指针。

**AC4** — 冻结与新鲜不同形 + 仍是单产出者：
- **fresh**（生产 Fact，run 完成后的下一轮）：`value.modelWindow = {"state":"verified","action":"fresh","runId":"rep-20261223T134457Z-9f4de4","phase":"succeeded","synthesisSource":"model","modelCalls":52,"servedModel":"v4.1flash","transport":"claude-code","latestRunId":"rep-20261223T134457Z-9f4de4","latestUpdatedAt":"2026-12-23T14:53:13.947Z","moved":true,"reasons":[],"ageMinutes":3.068204252115885,"thresholdMinutes":1440,"thresholdMet":true,"fresh":true,"superseded":false,"intervalMinutes":720}`，reason `fresh: latest.json names rep-…-9f4de4; transport="claude-code"; manifest age 3m <= 1440m (2×720m); modelCalls=52`。
- **frozen**（fixture run，指针由 report service 自己的晋升闸按名拒绝）：`{"action":"stale","moved":false,"reasons":["modelSynthesis.servedModel=null — the launcher reported no served model"],"ageMinutes":…,"thresholdMinutes":1440,"thresholdMet":true,"fresh":false,...}`，reason 以 `frozen:` 开头。
- **判「冻结」用的是 `value.modelWindow.fresh`**（true ⇔ `latest.json` 点名该 run ∧ `provenance.transport` 非空 ∧ age ≤ `thresholdMinutes`）；`moved`/`reasons`/`ageMinutes`/`thresholdMinutes` 是它背后的读数，⛔ 不是判词本身；`stale`/`frozen` 与 `fresh` 从不共用形状。
- 装配点：`grep -c 'reportRefreshRoutineFromConfig' plugin/scripts/quality-gate-driver.ts` ⇒ 改动前 **2** / 改动后 **2**（import + 调用）；`buildReportRefreshRoutine` 定义数 = **1**；未新增 routine、未新增 driver kind、未新增晋升规则、未改 `assessLatestEligibility`。
- `bash scripts/test.sh --for-task gap-goal923-latest-model-cadence-producer --allow-thin` ⇒ exit **0**（31/31，`--verify-run` 亦 `classification:"green"`、`mustFix:[]`）。

**DoD** — 真实落地：一次真实 Claude map/reduce run 跑到 `succeeded`，`latest.json` 推进到它，`provenance.transport` 非空，权威 root 上 AC-1048 criterion exit 0（见 AC3）。冻结态可判：`fresh` 字段 + 具名 reasons + age/阈值（见 AC4）。单产出者：确定性窗未改（`REFRESH_SYNTHESIS_POLICY`），model 窗只回读指针、不写指针。

**声明与偏离（诚实记录）**：
1. 模型窗口按 Proposal 使用 `DEFAULT_MODEL_LIMITS` 作为**基线**，但本 workspace 的模型轮墙钟实测（12-21 run：p50=253s、p90=414s、max=766s，均高于默认 `timeoutMs=300000`）证明基线不足以跑完；因此 `.quay/config.yml`（gitignored 工作区状态，操作者声明，不是代码里的数字）声明了 `model_timeout_ms: 900000 / model_max_turns: 4 / model_retries: 2 / model_concurrency: 4 / model_max_wall_ms: 7200000`，与 12-21 成功的真实 run 逐项一致。代码里 ⛔ 未硬编码任何数值。
2. 同一份 config 声明了 `loop.semantic_warmup.served_model: v4.1flash`（模型窗口对未声明的 namespace 按名拒绝，⛔ 不填默认值）。
3. 运行环境提示：live quality driver 读的是主检出**合并前**的代码；本分支落地 + 主检出同步 develop 后，driver 才会自动按周期跑 model 窗口（本任务的 AC3 是由 routine 自己的 CLI 入口驱动的真实轮，不是 driver 轮）。

## Blocker

**2026-12-23T15:06:48.294Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=scoped-gate: scoped check: run_checker "checked-in-write-check" node --no-warnings --experimental-strip-types "/data/home/yale/work/quay-worktrees/gap-goal923-latest-model-cadence-producer/plugin/scripts/checked-in-write-check.ts" --changed --root "/data/home/yale/work/quay-worktrees/gap-goal923-latest-model-cadence-producer"
test-impl-census: checked 1257 test files · clean 1257 · impl-deleted 0
TOUCHES-DIR-GLOB-HINT: 1 directory-level tasks/*.md glob(s) — enumerate concrete files or add（已知全局锁）(hint only, not a violation)
  [排除-temporal] tasks/gap-unchecked-item-multiline-annotation.md:60 target=develop forward=develop - 多行 item，首行有 after-landing 短语（“落地后/合入 develop 后”），**全条无注解** ⇒ 仍 `hit`（fail-closed 不放松）。
test-isolation-check — 1257 glob file(s), 16 current violation(s) [fixed-path-write=7 shared-build-artifact-write=0 spawns-test-sh=4 process-exit-1=5 mkdtemp-no-cleanup=0 live-data-dir-write=0 shared-root-mkdtemp=0]
PASS: all 16 violation(s) are baselined in plugin/test-isolation-violations.txt; the list can only get SHORTER (no additions, no growth, no stale entries).
PASS: no checked-in-tree writes: 2226 write-verb call(s) across 1 executed input(s), 0 inside the tree — delta against develop (1 of 3 delta path(s) judged; unchanged test files are NOT judged by --changed)
declaration readings: {"ok":{"modelWindow":"enabled","modelIntervalMinutes":360,"modelLimits":{"timeoutMs":900000,"retries":2,"maxTurns":4}},"auto":{"interval":720,"limits":null},"tooSlow":"FAIL-CLOSED: .quay/config.yml: 'loop.report_refresh.model_interval' is 1440m, LARGER than the section's own interval (720m) — the formal latest could then fall beyond 2× the declared interval; refuse by name instead of clamping","belowFloor":"FAIL-CLOSED: .quay/config.yml: 'loop.report_refresh.model_interval' is 10m, below the 60m floor — a model round spends real launcher calls and is refused, not rounded","badLimit":"FAIL-CLOSED: .quay/config.yml: 'loop.report_refresh.model_retries' requires an integer >= 0 (got -1)"}
✖ AC1-② — an in-flight model run with a live executor prepares ZERO new runs and records not-evaluated:running (4.138103ms)
✖ AC2-① — a model round that claims the promotion while latest.json names another run exits 1 (158.714679ms)
✖ AC2-③ — a model run whose provenance.transport is missing is not counted as a fresh latest (178.80699ms)
✖ AC4-① — fresh (moved:true+age) and frozen (moved:false+reasons+age/threshold) are distinguishable (239.390083ms)
ℹ fail 4
✖ failing tests:
✖ AC1-② — an in-flight model run with a live executor prepares ZERO new runs and records not-evaluated:running (4.138103ms)
✖ AC2-① — a model round that claims the promotion while latest.json names another run exits 1 (158.714679ms)
  AssertionError [ERR_ASSERTION]: default path must exit 0 on a healthy promotion; got 1: file:///data/home/yale/work/quay-worktrees/gap-goal923-latest-model-cadence-producer/plugin/scripts/report-refresh-routine.ts:1108
    actual: 1,
    expected: 0,
✖ AC2-③ — a model run whose provenance.transport is missing is not counted as a fresh latest (178.80699ms)
✖ AC4-① — fresh (moved:true+age) and frozen (moved:false+reasons+age/threshold) are distinguishable (239.390083ms)
- run_id：wk-prod-anchor
