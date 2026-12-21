# GOAL-918 分面调查汇总与调整建议（T1–T8 → SYNTHESIS）

> **这份文件是调查汇总，不是实施计划。** 它只做三件事：把 T1–T8 的分面证据并排放在一起、逐项给出
> 「保留 / 针对性回退 / 调整 / 继续观察」的建议、把总体吞吐率读数分解成可归因 / 不可识别 / 无生产证据。
> 它**不创建实施任务、不改生产配置、不改任何阈值、不停任何 goal/driver**；下一阶段的任何实施都
> **需用户批准**（见 §实施授权）。
>
> **负结果逐字保留**：GOAL-918 的总体主指标已经是 **not-achieved**，AC-974 记录的点估计是 **-37.62%**。
> 本报告不改写这两个读数，也不把总体负结果归因给整个 GOAL-918。

## 0. 一页结论

1. **总体**：完整验收后 landed tasks/h 相对冻结 72h 基线为 **-37.62%**（AC-974 记录的点估计），
   总体判据 **not-achieved**（AC-968：bootstrap CI 下界未 > 0；AC-975：每个复杂度分层内都没有改进；
   AC-973：护栏 `firstLandingRate` 越界）。该读数与阈值**原样保留**，本报告不重测、不重设阈值。
2. **没有一个分面能证明 GOAL-918 的生产改动是总体负结果的原因**：10/10 次 GOAL-918 落地都发生在
   冻结基线窗口内（T1），四个特性在生产里的暴露是 **0**（T8），增量 finding 扫描在生产里是 **关**（T6），
   early gate 在窗口内的真实拦截是 **0**（T5）。**没有生产暴露的改动无法解释生产吞吐的变化。**
3. **能测到的真实变化都发生在阶段延迟，不发生在 landed/h**：fan-in 全局锁的持有时间 P50 从 630s 掉到
   2s（T2）；resource gate 在 2026-12-11T12:55:42Z 之后 212.93h 覆盖内 **0 次 veto**（T7）；suite 墙钟在
   一个混杂的 A/B 里 P50 快 23.27%（T4）。**stage 变快不等于 landed/h 变快**（T4 自己把
   `claims.landedThroughput.evaluated=false` 写死）。
4. **最像约束的东西在供给侧，不在速度侧**：807.152 slot-hours 的空闲里 53.3% 是
   `no-ready-candidate`、35.9% 是 `depends-on`，而 `poll-wait` 只有 0.536 slot-hours（0.07%）；quay 的
   平均占用只有 1.32/5（T3）。这是一个**假说**（带可证伪条件，见 §9），不是结论。
5. **建议取向**：保留已落地且没有回归证据的机制（T2/T4/T7/T8 的代码）；对 early gate 的误判成本做一次
   针对性调整（T5，需批准）；供给侧（T3）是唯一有量级的候选方向（需批准）；T6 的生产开关维持关闭直到
   AC-966 的前置条件满足。

## 1. 方法与边界（读数怎么来的、什么读不到）

- **九份产物，逐份可重跑**：`docs/analysis/goal918-exposure-manifest.json`（T1）、
  `goal918-fanin-longitudinal.json`（T2）、`goal918-ready-supply.json`（T3）、
  `goal918-suite-resource.json`（T4）、`goal918-early-gate.json`（T5）、`goal918-meta-cost.json`（T6）、
  `goal918-resource-gate.json`（T7）、`goal918-prompt-selector.json`（T8）；本文件是第九份汇总（T9）。
- **每个分面的每个数字都是一个 JSON 指针**：报告里写成 `` - reading: `artifact.json#/a/b` = 值 ``，
  由 `scripts/analysis/goal918-synthesis.mjs --check` 对着 artifact 重新解析比对。读数与 artifact 不一致
  ⇒ exit 1；artifact 读不到 ⇒ exit 3（未评估，不是通过）。
- **本报告不重测任何东西**：窗口、n、置信度全部沿用各分面 artifact 自己记录的窗口与覆盖。
  唯一的时间点差异是「artifact 生成时刻」与「live 载体继续增长」——两者都写明，不选边。
- **已知测量边界（继承自各分面，不在这里抹平）**：`.quay/*.jsonl` 不记 root 也不记进程树 ⇒ 任务
  worktree 自己 scoped 门里的执行与生产执行**同形**；`git reflog` 是 ~90 天缓存 ⇒ deploy 读数有可复现期；
  `worker-round.jsonl` / `prompt` 载体被轮转过 ⇒ 锚窗口与旧窗口对 quay 不可重建；task worktree 的
  `.quay` 是**部分快照**（2026-12-20 实测 `checker-cost.jsonl` 被截断）⇒ 不把它当生产载体读。
- **本轮控制**：本任务只读盘上载体与已提交 artifact；未开任何 flag、未改 `.quay/config.yml`、未改阈值、
  未停任何 goal/driver、未创建实施任务、未发起负载实验。`## Touches` 只有本报告、本检查器与任务文件。

## 2. 九个分面

### 1. OPT-EXPOSURE-AUDIT — 生产暴露审计（T1，AC-957..AC-1000 的 16 行）

- recommendation: **调整测量口径，保留读数**。把主指标候选臂的 change anchor 从「第一个
  `goal_ac: AC-9[5-6][0-9]` 的 done-flip」改成「第一条属于 AC-957..AC-966 的实验落地」，否则 anchor
  只锚到一个在实验集合之外的任务，无法回答「自这些改动起」；门槛与读数不变。实施需用户批准。
- evidence: `docs/analysis/goal918-exposure-manifest.json` + 生成器 `scripts/analysis/goal918-exposure-audit.mjs`；
  anchor = `2026-12-07T02:06:01Z` / `e61f18fe9` / 任务 `gap-meta-routinewatchdogms`（`goal_ac: AC-951`），
  比第一个实验落地早 **94.216h**，且被冻结基线夹住（`clampedByBaseline=true`，重叠 72h）；10 次 GOAL-918
  落地 **10/10** 全在冻结基线窗口内；merge→deploy 0.6m..30.8m（AC-1000 110.2m）；deploy→首次生产执行
  AC-960 7.9h、AC-998 29.0h、AC-995 2.8h、AC-996 0.0h、AC-1000 0.4h；暴露结论：
  `no-production-evidence` = AC-959 / AC-966，`unknown` = AC-961 / AC-962 / AC-964，
  `not-applicable` = AC-957/958/965（只读仪器）、AC-963（`implementedCallSiteChanges=0`）、AC-997（一次性退役）。
- reading: `goal918-exposure-manifest.json#/headlineReading/verdict` = "not-achieved"
- reading: `goal918-exposure-manifest.json#/headlineReading/recordedValues/relativeImprovement` = -0.3413943813181021
- reading: `goal918-exposure-manifest.json#/windows/baselineFrozen/hours` = 72
- n: 16 行 exposure 记录（其中 10 次 GOAL-918 落地、6 个对照/一次性项）；锚窗口 72h
- confidence: high（对 git/载体的机械读数）；low（对 90 天 reflog 以外的 deploy 追溯）
- confounding: reflog ~90 天缓存；载体无 root/进程树；worktree `.quay` 部分快照；anchor 谓词与实验集合不对应
- verification: `node scripts/analysis/goal918-exposure-audit.mjs --check` 重推 16 行；本报告的三条 reading 由
  `goal918-synthesis.mjs --check` 逐条比对 artifact
- priority: P0

### 2. FANIN-LONGITUDINAL — fan-in 改动的纵向读数（T2，5 个改动）

- recommendation: **保留改动、继续观察，并调整测量**：给 `fan-in-step-trace` 的每条 trace 加一个
  「本步属于哪个改动」的暴露标记，否则下一个 fan-in 改动仍然落在同一批重叠窗口里、归因继续不可识别。
  不因为归因不可识别就回退改动，也不把关联写成因果。实施需用户批准。
- evidence: `docs/analysis/goal918-fanin-longitudinal.json` + `scripts/analysis/goal918-fanin-longitudinal.mjs`；
  144 个 arm（98 measured / 46 unknown）；全局锁持有时间 P50 **630s → 2s**（all-attempts），P95 前 1376s、
  后 697s（声称的 34s 只有在丢掉 2026-12-14T08:50:06.314Z 那条 1148s 记录时才成立，敏感度 arm 已记录）；
  5 个改动中 4 个的 24h pre/post 窗口互相重叠 ⇒ `attribution = not-identifiable`、`causalClaim=false`；
  结构见证：lock hold < suite duration 首次出现 `2026-12-14T10:34:29Z`，第一个 `suite-admission` 步
  `2026-12-15T08:11:15Z`；锚复核 `partially-reproduced`。
- reading: `goal918-fanin-longitudinal.json#/anchorRecheck/verdict` = "partially-reproduced"
- reading: `goal918-fanin-longitudinal.json#/anchorRecheck/sensitivity/pre/allLanded/p50` = 630
- reading: `goal918-fanin-longitudinal.json#/anchorRecheck/sensitivity/post/allLanded/p50` = 2
- n: 144 个 pre/post arm（98 measured / 46 unknown）；锁持有 P50 的 all-attempts n = 19 pre / 30 post
- confidence: high（对分布本身）；low（对归因，`not-identifiable` 是测量结论）
- confounding: 5 个改动在 24h 内互相重叠；`slotPermitWaitMs` 前臂为 `unknown`（载体 2026-12-15T08:11Z 才有）
- verification: `node scripts/analysis/goal918-fanin-longitudinal.mjs --check`；live 臂加
  `--carriers <workspace>/.quay` 重算全部 144 arm 并逐项 diff
- priority: P1

### 3. READY-SUPPLY-PROFILE — 空闲 slot 的来源（T3，AC-958）

- recommendation: **保留轮询节奏（它已被证明不是瓶颈），调整供给侧**：空闲 slot-hours 的 89% 落在
  `no-ready-candidate` + `depends-on`，而 `poll-wait` 只占 0.07% ⇒ 继续缩短 poll 或提高 cap 都不会
  改变这个量级；候选方向是供给与依赖资格（见 §9 C2）。这是建议，不是本任务实施的改动；实施需用户批准。
- evidence: `docs/analysis/goal918-ready-supply.json` + `scripts/analysis/goal918-ready-supply.mjs`
  （import `plugin/scripts/dispatch-gap-profile.ts` 的 `buildProjectProfile`，与 AC-958 同一函数）；
  3 个项目 807.152 idle slot-hours：`no-ready-candidate` 429.953、`depends-on` 290.136、`touches` 55.717、
  `unknown` 30.453、`poll-wait` 0.536、`selector` 0.356；quay 的 measured 窗口 72h、covered 57.047h、
  cap 5、idle 209.737 slot-hours（占 cap 73.5%）、dispatch 0.875/h、平均占用 **1.323**。
- reading: `goal918-ready-supply.json#/supply/totals/idleSlotHours` = 807.152
- reading: `goal918-ready-supply.json#/supply/totals/topClass` = "no-ready-candidate"
- reading: `goal918-ready-supply.json#/supply/totals/topClassShare` = 0.533
- reading: `goal918-ready-supply.json#/supply/totals/byClassSlotHours/poll-wait` = 0.536
- reading: `goal918-ready-supply.json#/supply/totals/byClassSlotHours/depends-on` = 290.136
- n: 3 个项目、measured 窗口 72h（quay covered 57.047h，排除 14.953h driver 静默）；dispatch 样本 63（quay）
- confidence: medium（measured 窗口载体覆盖完整，但 worker-round 被轮转、桶按当前 task store 重判、30.453 slot-hours `unknown`）
- confounding: `unknown` 残余必须在把余下部分归因前解决；`poolDepth` 读的是 driver 每轮的 `pool`（已过资格谓词），
  不是「ready 状态任务数」（状态事件载体对 143 个 done 任务无 done 事件）
- verification: `node scripts/analysis/goal918-ready-supply.mjs --check`；最强臂
  `--check --project id=root …` 重跑测量并逐项 diff
- priority: P0

### 4. SUITE-RESOURCE-PROFILE — suite 资源与 AC-964/AC-965 复核（T4）

- recommendation: **保留 suite 侧已落地优化（没有回归证据），但不得把 suite 变快算成吞吐收益**；
  若还要做 suite A/B，前置条件是：两臂跨 suite 并发匹配、两臂都是绿门臂（不是全 exit 1 的墙钟臂）、
  给出 bootstrap CI、每臂 n 足以让 P95 有意义。满足之前不再做同类 A/B。实施需用户批准。
- evidence: `docs/analysis/goal918-suite-resource.json` + `scripts/analysis/goal918-suite-resource.mjs`；
  AC-964 由 `docs/analysis/suite-parallel-ab.json` 逐轮重算：P50 421873→323684 ms（**-23.27%**）、
  P95 774887→689327 ms（-11.04%），n=5/臂 ⇒ P95 就是最大值、**无 CI**；10 轮全部 exit 1（4–5 个红文件）
  ⇒ 是墙钟 A/B 不是绿门 A/B；两臂跨 suite 并发不匹配（A 3/5 轮 `concurrentSuitesRunning=3`，B 2/5 轮 =2），
  匹配格里方向相反（runner=1：A 345844ms n=2 慢于 B 318156ms n=3；高并发格：B 687991ms n=2 慢于 A 651364ms n=3）；
  AC-965 由 `fleet-concurrency-scan.json` 重算：窗口 3955.993s、3 档、accepted {1,0,1}、每档 `unsafe`、
  `throughput.inferable=false`；三层指标 14+8+3 个，host 与项目 cgroup 分开记录。
- reading: `goal918-suite-resource.json#/ac964/recomputed/p50ImprovementPct` = 23.27
- reading: `goal918-suite-resource.json#/ac964/smallSample/nPerArm` = 5
- reading: `goal918-suite-resource.json#/claims/landedThroughput/evaluated` = false
- n: 每臂 5 轮（10 轮全 exit 1）；跨 suite 重叠样本 60 轮；fleet 扫描 3 档 × ~1200s
- confidence: low（n=5、无 CI、并发构成混杂；这正是 artifact 把 `landedThroughput` 记成未评估的理由）
- confounding: 两臂跨 suite 并发不匹配、无 host 并发控制、高并发轮恰是最慢的两轮；`full-suite.log` 停在 2026-12-06；
  host OOM / LLM 并发 / `mem_peak_mb` 不可用已在 `notEvaluated` 逐条写明
- verification: `node scripts/analysis/goal918-suite-resource.mjs --check`；live 臂 `--check --carriers /data/home/yale/work`
  在实时载体上重算并逐标量 diff（8 个变异臂全红）
- priority: P2

### 5. EARLY-GATE-NET-BENEFIT — early gate 的净收益（T5，AC-960）

- recommendation: **针对性调整（保留仪器，改判定语义）**：窗口内 early gate 的净收益是**负的**
  （-64690ms），唯一一次红是一次误判（42ms，真实运行地板 701ms），它中断了一轮 54046ms 的 fan-in；
  建议把「无法读树」从 `fail` 改成 `NOT-EVALUATED`（硬规则 3b：读不懂 ≠ 不合格），并评估让 early 集合
  不与 scoped tier 在同一绿树上重复跑同一个 checker。是否回退整条 early 路径应由一次真实拦截样本决定，
  本窗口没有这个样本。实施需用户批准。
- evidence: `docs/analysis/goal918-early-gate.json` + `scripts/analysis/goal918-early-gate.mjs`；
  15 次调用（主载体 5 + worktree 快照 10），切换成本中位数 748ms（p75 785 / min 42 / max 816），合计 10644ms；
  红：`gap-fan-in-ff-failure-touches-starvation` @ `2026-12-14T02:45:28Z`（42ms，verdict=fail），
  该轮被中断 54046ms；用 `select-static-checks-for-touches.ts --touches <该任务当时的 Touches> --names`
  重算 scoped 选择为 7 个 checker，`import-graph-check` **不在其中** ⇒ 没有 early gate 时该 scoped gate
  本会通过；误判原因 **unknown**（载体只记 verdict+ms，无 exit code/stderr）；无 `.git` 控制实验 = exit 2 / 90ms；
  绿树上 early 与 scoped tier 在同一秒重复跑同一 checker（785ms + 731ms）⇒ 是**新增一次**而不是替代。
- reading: `goal918-early-gate.json#/earlyDetections/totalObserved/value` = 15
- reading: `goal918-early-gate.json#/netBenefit/observedNetMs/value` = -64690
- reading: `goal918-early-gate.json#/netBenefit/observedNetMs/ledger/overhead` = 10644
- reading: `goal918-early-gate.json#/netBenefit/observedNetMs/ledger/abortedRound` = 54046
- reading: `goal918-early-gate.json#/misjudgmentRetries/redsBelowGenuineFloor/value` = 1
- n: 15 次调用；1 次红（0 次真实拦截）；1 轮被中断
- confidence: medium（n 小、只有一次红、原因 `unknown`；净收益的符号由 54046ms 那一轮决定）
- confounding: worktree `.quay` 随 worktree 消失、会被 suite launcher 从主载体刷新（按 `(name,at,ms)` 剔除拷贝）；
  `checker-cost.jsonl` 无 run id / 无 exit code
- verification: `node scripts/analysis/goal918-early-gate.mjs --rebuild|--check --carriers <workspace>/.quay`
- priority: P1

### 6. META-COST-DECOMPOSITION — meta 环的成本分解（T6，AC-966）

- recommendation: **保留当前生产姿态（增量 finding 扫描保持关闭），只在满足前置条件后把它当作候选**：
  该层省的是「执行过的 finding 实例」（replay 360→82，-77.2%），**不是墙钟**（wall P95 -0.54%）；且生产
  从未开启（0 enabled / 210 disabled），所以生产收益是**实测 0**。前置条件 = AC-966 自己的启用路径：
  一个 tasks/h 窗口 + 四条护栏（首次落地率 / 返工 / 回归 / 人工干预）在匹配复杂度上都不恶化。
  实施需用户批准。
- evidence: `docs/analysis/goal918-meta-cost.json` + `scripts/analysis/goal918-meta-cost.mjs`；
  L0 机械读数半：跳过 LLM 的轮中位数 **411057ms**（n=111），判读轮中位数 587142ms（n=210），差 176085ms
  （**非同轮配对**，只是两个不同轮组的中位数差）；L1 digest 闸对 111/321（34.6%）的闸决策跳过 LLM，
  判读轮的 wake cause 未记录 ⇒ change-vs-floor 的切分只是下界；L3 的 360→82 来自 replay 语料
  （语义轮 -67.97%、wall P95 -0.54%），生产 0 enabled；
  meta 执行恒等式每轮校验：executions = judged + skippedByDigest + mechanicalOnly + failedBeforeLlm + failedAfterSpawn。
- reading: `goal918-meta-cost.json#/answer/layers/0/reading/p50` = 411057
- reading: `goal918-meta-cost.json#/duplicates/replay/reduction` = 0.7722
- reading: `goal918-meta-cost.json#/duplicates/production/incrementalEnabledRounds` = 0
- reading: `goal918-meta-cost.json#/duplicates/production/incrementalDisabledRounds` = 210
- n: meta 环 321 次闸决策（111 skipped / 210 judged）；L3 replay 360 次执行；生产 210 轮
- confidence: high（对载体与恒等式读数）；medium（对「机械半主导」的分层归因，因为两组不是同轮配对）
- confounding: 载体多次重启（run_id 恒 `mt-prod-anchor`、pid 变化）；goal 环载体起点晚于闭窗起点 ⇒ 按覆盖小时计；
  token 只在一个例程上被记录，其余三组 `not-evaluated`；按任务禁令未做 `--no-llm` 对照
- verification: `node scripts/analysis/goal918-meta-cost.mjs --check`；强臂 `--check --carriers <dir>` 对同一闭窗
  重推 4 个 round 载体与 2 个点载体
- priority: P2

### 7. RESOURCE-GATE-IMPACT — 资源门的前后影响（T7，AC-968 邻域）

- recommendation: **保留（不需要回退），继续观察**：before 窗口的 52 次 veto **全部**由 CPU-PSI 单带归因，
  且 2026-12-11T12:55:42Z 之后在 212.93h 覆盖内 **0 次 veto** —— 门已经不是约束；12/18 的 swap 改动是
  纯 telemetry，不能解释前后对比。**同时明确：这不是「门变好所以吞吐变好」的证据**，它只说明门不再挡路。
- evidence: `docs/analysis/goal918-resource-gate.json` + `scripts/analysis/goal918-resource-gate.mjs`；
  before（T1 冻结窗口 72h）：52 veto rounds（promotion 34 / worker 18）、1.0604 blocked slot-hours、
  135 dispatches；归因 `cpuPsiOnly = 52/52`（cpu_stall_avg10 P50 80.73/80.99 ≥ cpu_limit 60；
  mem_avail_mb ≥ 135148 ≫ 2048；loadavg ≤ 77.55 < 256）；gap 130.33h：0 veto / 343 dispatch；
  after 54.53h：0 veto / 186 dispatch；两个 driver 在整个区间持续轮询（promotion 10668 轮 / worker 5993 轮），
  不是「没人跑所以没 veto」；判据翻转 `032e9611c`（部署 2026-12-11T12:55:42Z）比 12/18 swap 改动早一周。
- reading: `goal918-resource-gate.json#/readings/before/vetoes/total/vetoRounds/value` = 52
- reading: `goal918-resource-gate.json#/readings/before/vetoes/promotion/vetoRounds/value` = 34
- reading: `goal918-resource-gate.json#/readings/gap/vetoes/total/vetoRounds/value` = 0
- reading: `goal918-resource-gate.json#/readings/after/vetoes/total/vetoRounds/value` = 0
- n: before 52 veto rounds / 135 dispatches；gap 343 dispatches；after 186 dispatches
- confidence: high（跟踪器数与归因都是载体直接读 + 源码谓词重derive）
- confounding: driver 载体把 gate report 截断在 200 字符（`stdout.slice(0,200)`）⇒ veto 自身的
  classification/verdict 为 `unknown`；suite 载体结构上不存在 WAIT 行；swap 无生产边界穿越读数
- verification: `node scripts/analysis/goal918-resource-gate.mjs --check --carriers <workspace>/.quay`
  （`carrier-reread-diff` 为空）；负臂 5 组突变各 exit 1
- priority: P1

### 8. PROMPT-SELECTOR-REALWORLD — selector / prompt / event / shell 的真实暴露（T8）

- recommendation: **保留代码但继续默认关闭，且不得声称收益**：四个特性在生产里的暴露都是 **0**，
  结论是 `no-production-evidence`（不是「无效」，也不是「有效」）。任何启用都是生产行为变化，
  需要用户批准并配一个 tasks/h 窗口；在此之前它们应被当作**未验证**而不是「已落地但没效果」。
- evidence: `docs/analysis/goal918-prompt-selector.json` + `scripts/analysis/goal918-prompt-selector.mjs`；
  AC-959 SELECTOR-FASTPATH：0 / 449 次 dispatch 决策；AC-961 PROMPT-COMPACT：0 / 4 次 prompt 渲染
  （`workerPacketEnabled()` 在门未设时对所有 task 返回 false ⇒ **结构性 0**，不是抽样）；
  AC-962 EVENT-DISPATCH：0 / 2830 次 dispatch 轮；AC-963 SHELL-BENCH：0 / 10 个调用点
  （`implementedCallSiteChanges=0`、`globalReplacementCount=0`）；13 个 metric、7 条显式 `unknown`。
- reading: `goal918-prompt-selector.json#/summary/features` = 4
- reading: `goal918-prompt-selector.json#/summary/byConclusion/no-production-evidence` = 4
- reading: `goal918-prompt-selector.json#/summary/exposure/AC-959/value` = 0
- reading: `goal918-prompt-selector.json#/summary/exposure/AC-962/value` = 0
- n: 449 / 4 / 2830 / 10 次生产观测（四个特性各自的 exposure 分母）
- confidence: high（结构性 0：门语义决定没有设置时不可能发生）；medium（对更早驱动代的覆盖，见混杂）
- confounding: worker-round 载体被轮转 ⇒ AC-962 覆盖起点晚于落地；prompt 形状无载体 ⇒ AC-961 的 0 只覆盖
  当前驱动代；活进程 env/argv 是点读数
- verification: `node scripts/analysis/goal918-prompt-selector.mjs --check`；13 个负臂逐臂 exit 1
  （删行 / 删 metric / exposure 0→5 / 改 measured 值 / unknown 改猜测 / 无证据算收益 / 伪造 unknown /
  删 unknown[] / 注入密钥形状 / 矛盾读数 / 改 n / offline-replay 标因果 / unknown 写数值）
- priority: P3

### 9. SYNTHESIS — 总体吞吐率变化的分解

- recommendation: **保留 GOAL-918 为 active、保留主指标与所有阈值与历史读数，不整体回退、不改写负结果**；
  按 §9.2 的候选清单逐项等用户批准（本任务不实施）。优先级：供给侧（C2）→ 测量锚（C1）→ early gate 语义（C3）
  → incremental findings（C4）→ selector 系列保持关闭（C5）。
- evidence: 九个分面的 artifact 与上表读数；总体读数来自 `.quay/throughput-ab.json`（AC-968/AC-970..AC-975 的同一载体）
  与 T1 manifest 的逐字引用。**总体负结果不归因给整个 GOAL-918**（见 §9.1）。
- reading: `goal918-exposure-manifest.json#/headlineReading/verdict` = "not-achieved"
- reading: `goal918-exposure-manifest.json#/headlineReading/recordedValues/relativeCiHigh` = -0.13413711423916636
- reading: `goal918-exposure-manifest.json#/headlineReading/recordedValues/relativeImprovement` = -0.3413943813181021
- n: 九个分面（T1–T8 + 本汇总）；总体两臂 = 冻结 72h（116 个 landed 任务）vs 候选 186.89h（205 个）
- confidence: medium（总体读数本身由机械载体产出、置信区间完全在 0 以下；但**原因**分解为「不可识别 / 无生产证据」，
  这不是低置信度，而是测量在结构上给不出归因）
- confounding: 候选臂是滚动窗口（186.89h vs 72h）、复杂度分层由当前 task store 重判；主指标载体自身的 change anchor 在实验集合之外（C1）
- verification: `node scripts/analysis/goal918-synthesis.mjs --check`（九分面 + 逐条 reading + 负结果 + 实施授权）；
  AC-1022 的裸命令另有一条只读本文件的结构判据
- negative: -37.62% / not-achieved（AC-974 记录的点估计 / AC-968 的结局；原样保留，未改写、未重设阈值）
- approval: 下一阶段实施需用户批准（implementation requires user approval）——本报告只列候选，不创建实施任务
- priority: P0

## 3. SYNTHESIS 展开

### 3.1 总体负结果的三种归属（不把负结果归因给整个 GOAL-918）

| 归属 | 内容 | 依据 |
|---|---|---|
| **无生产证据** | AC-959 / AC-961 / AC-962 / AC-963 四个特性暴露 = 0；AC-966 的增量 finding 扫描生产 flag 关闭（0/210）；early gate 的真实拦截 = 0 | T8、T6、T5 |
| **不可识别** | fan-in 的 5 个改动中 4 个 24h 窗口互相重叠；AC-964 的 suite A/B 被跨 suite 并发构成混杂且无 CI；meta 的机械半/LLM 半不是同轮配对 | T2、T4、T6 |
| **可测到但方向不同的真实变化** | fan-in 全局锁持有 P50 630s→2s；resource gate 在 212.93h 覆盖内 0 veto；suite 墙钟 P50 -23.27%（混杂） | T2、T7、T4 |

**结论**：能在生产里被看到的 GOAL-918 改动，改变的是**阶段延迟**（锁、门、suite 墙钟），而主指标是
**完整验收后 landed tasks/h**；两者不是同一个量。因此「总体 -37.62% / not-achieved」既不能被这些分面
证实为 GOAL-918 造成的，也不能被它们证伪为与 GOAL-918 无关。**这是一个测量边界，不是一个结论。**

### 3.2 当前载体与记录值（都给，不改写）

- **AC-974 记录的点估计**：**-37.62%**（GOAL-922 立案时引用的读数）——本报告**逐字保留**，不重测、不改阈值。
- **T1 manifest 引用的同一载体**（该载体自身的 `generatedAt` = `2026-12-20T05:57:13Z`）：`relativeImprovement = -0.3413943813181021`
  （-34.14%），`relativeCiHigh = -0.13413711423916636`（CI 上界 < 0），verdict 仍是 **not-achieved**。
- **live 载体在 `2026-12-20T11:54:03Z` 的读数**（滚动候选窗口随落地继续变化）：相对提升约 -31.92%，
  CI 约 [-53.35%, -11.82%]，`goalOutcome.verdict = not-achieved`，`capacityConfounded=false`。
- 三个数字的差异来自**滚动窗口的终点在动**，不是三份互相矛盾的记录；共同点是：**区间整体在 +10% 退出条件之下**。
  本报告不选一个「更好看的」数字，也不把它们平均。

### 3.3 假说（带可证伪条件，不是结论）

- **H1（供给侧）**：总体负结果与「候选池供给 / 依赖资格」一致——空闲 slot-hours 的 89% 是
  `no-ready-candidate` + `depends-on`，`poll-wait` 只有 0.07%，平均占用 1.32/5；若约束在速度侧，空闲应更平均地
  分布在各阶段而不集中在「没有可派任务」。
  **可证伪**：一个 `poolDepth ≥ cap`（候选充足）而 landed/h 仍显著低于基线的窗口；或一次把 anchor 改到
  第一个实验落地后重算，CI 仍整体 < 0 且供给不再为空。
- **H2（early gate 误判）**：early gate 的负净收益主要来自「读不懂树时 fail」这一条语义，而不是 early 集合本身。
  **可证伪**：在同一窗口里找到一次 ≥ 701ms 的真实 early 拦截（那时 early 是正收益），或把无法读树的判定改成
  `NOT-EVALUATED` 后仍出现同样的误判。
- 两条都只是假说：给不出「若它为假则结果会不同」的对照之前，不得当作结论投递（硬规则 4 推论四）。

### 3.4 候选实施项与前置条件（本任务不创建实施任务）

| # | 候选 | 前置条件 | 预计成本 / 收益 | 副作用 / 风险 | 验证方式 | 优先级 |
|---|---|---|---|---|---|---|
| C1 | 主指标候选臂的 change anchor 改为「第一个 AC-957..966 实验落地」 | 用户批准；AC-970/AC-974 的窗口规则不变 | 一个脚本参数 + 一次重算；收益是**可归因性**，不是吞吐 | 历史读数口径变化必须在载体里写明，不能静默换锚 | 重算两臂并对比旧锚读数 | P1 |
| C2 | 供给侧：`no-ready-candidate` / `depends-on` | 用户批准；先解决 T3 的 30.453 slot-hours `unknown` 残余 | 研究成本；潜在收益是**最大的一笔空闲**（807.152 中的 89%） | 放宽依赖/资格会降低落地质量，需要护栏同步 | 先做只读重测，再论 A/B | P0 |
| C3 | early gate：无法读树 ⇒ `NOT-EVALUATED`；避免与 scoped tier 在绿树重复 | 用户批准；保留一个真实拦截样本作为正控 | 小改动；消除一次 54046ms 级别的误判 | 可能让真正的 ratchet 违规漏过一次（需要正控样本） | 负控（无 `.git` 树）+ 历史重放 | P1 |
| C4 | 生产启用 `--incremental-findings` | AC-966 自己的启用路径：tasks/h 窗口 + 四条护栏 | replay 上 278/360 实例不再执行**；墙钟几乎不变（-0.54%） | 跳过是基于 fingerprint+revision，改动不在指纹里会漏 | 先开窗读 tasks/h 与护栏 | P2 |
| C5 | selector 系列（fastpath / prompt compact / event dispatch / shell） | 用户批准；一个 tasks/h 窗口 | 未知（生产暴露 0） | 未验证的开关一旦启用就是生产行为变化 | 启用后先量 exposure，再谈 effect | P3 |

**这五项都不是本任务的实施项。** 本任务没有创建实施任务、没有改生产配置、没有改阈值、没有停任何 goal/driver。

## 4. 复现与负臂

```bash
# 本汇总的结构 + 读数校验（九分面、逐条 JSON 指针、负结果、实施授权）
node scripts/analysis/goal918-synthesis.mjs --check

# 逐分面重推（各自的只读仪器）
node scripts/analysis/goal918-exposure-audit.mjs --check
node scripts/analysis/goal918-fanin-longitudinal.mjs --check --carriers <workspace>/.quay
node scripts/analysis/goal918-ready-supply.mjs --check --project quay=<repo root>
node scripts/analysis/goal918-suite-resource.mjs --check --carriers /data/home/yale/work
node scripts/analysis/goal918-early-gate.mjs --check --carriers <workspace>/.quay
node scripts/analysis/goal918-meta-cost.mjs --check --carriers <workspace>/.quay
node scripts/analysis/goal918-resource-gate.mjs --check --carriers <workspace>/.quay
node scripts/analysis/goal918-prompt-selector.mjs --check
```

**负臂（对副本跑，不改本文件）**：

```bash
cp docs/analysis/goal918-facet-investigation.md /tmp/report-mut.md
# 1) 删一个分面
sed -i '/^### 6\. META-COST-DECOMPOSITION/,/^### 7\./d' /tmp/report-mut.md
node scripts/analysis/goal918-synthesis.mjs --check --report /tmp/report-mut.md   # exit 1
# 2) 把负结果改写成成功
sed -i 's/-37\.62%/achieved (+12%)/; s/not-achieved/achieved/' /tmp/report-mut.md
node scripts/analysis/goal918-synthesis.mjs --check --report /tmp/report-mut.md   # exit 1
# 3) 删掉「实施需批准」
sed -i 's/实施需用户批准/user approval not required/; s/implementation requires user approval/approval not required/' /tmp/report-mut.md
node scripts/analysis/goal918-synthesis.mjs --check --report /tmp/report-mut.md   # exit 1
# 4) 改一个读数（让报告与 artifact 不一致）
sed -i 's/idleSlotHours` = 807\.152/idleSlotHours` = 807.153/' /tmp/report-mut.md
node scripts/analysis/goal918-synthesis.mjs --check --report /tmp/report-mut.md   # exit 1
```

## 实施授权

本报告是调查汇总。**报告里的任何建议——包括「保留」以外的 C1–C5 候选实施项——在实施前都需用户批准**
（implementation requires user approval）。本任务不创建实施任务、不改生产配置、不改任何阈值、不停任何
goal/driver；批准与否由用户决定。
