---
id: gap-goal918-firstlanding-guardrail-exited-not-landed-rounds
title: AC-973 三条护栏越线：首轮落地率 −16.86pp 里 26/56 个 landed 任务各多出一轮，25 轮的 round-1 是
  exited-not-landed（任务仍 ready + 遗留 worktree）——修掉该轮次来源后靠干净落地累积转绿
status: ready
labels:
  - gap
  - defect
  - driver
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-973
---
## Finding

**读数（2026-12-14T18:50Z，本会话实跑 AC-973 的 criterion 逐字原文）**：exit 1，stderr 逐字

> guardrails not satisfied: firstLandingRate: dropped 16.86pp > 2pp | regressionPerLandedTask: +2.09pp > 1pp | humanInterventionPerLandedTask: +2.89pp > 1pp

载体 `.quay/throughput-ab.json`（generatedAt `2026-12-14T18:46:23.525Z`；`producerBinding.producerSha` = 磁盘 `git hash-object plugin/scripts/throughput-ab.ts` = `7c42b2d3683da15e60c8d8c5413577118e4be185` ⇒ 这是**被判读**的载体，不是 exit 3 的「未评估」）。`guardrails.evaluated:true`、`satisfied:false`，窗口 `2026-12-12T17:00:00.000Z → 2026-12-14T18:45:47.584Z`（49.76h，`landedTasks=56`），且 `guardrails.window` 与 `candidate.windowStart/End` 逐字相同：

| 护栏 | baseline → candidate | 判定 |
|---|---|---|
| firstLandingRate | 0.704348（81/115）→ 0.535714（30/56） | **fail** −16.8634pp > 2pp |
| regressionPerLandedTask | 0.086207（10/116）→ 0.107143（6/56） | **fail** +2.0936pp > 1pp |
| humanInterventionPerLandedTask | 0.060345（7/116）→ 0.089286（5/56） | **fail** +2.8941pp > 1pp |
| workerRoundsPerTask P50/P95 | 1/3 → 1/3 | pass（0% / 0%） |

### 一、AC-973 的「可测量」半已经成立——今天红的是**实质**，不是原缺口

AC 立案时的原缺口是「载体没有 guardrails 块」。`gap-meta-guardrailsblock` 与 `gap-meta-buildguardrails`（均 done，`goal_ac: AC-973`）已经把它补上：块存在、`evaluated:true`、窗口等于候选臂窗口、五条读数无 null。⇒ **本任务⛔ 不重复补块**，它要处理的是块里读出来的三条越线。

### 二、首轮落地率的缺口主体是「轮次没落地就被再派」，不是 worker 质量

窗口内 56 个 landed 任务里 **26 个有 >1 轮**（`firstRoundLandings=30`）。逐条读这 26 个的 **round-1** 记录（`.quay/worker-outcome.jsonl`，按 `ts ∈ [windowStart, windowEnd)` 且 `reconstructed!==true` 过滤）：

| round-1 `failure_reason` 类 | 条数 |
|---|---|
| `resumed orphan worker (exit status unobservable) — …` | 10 |
| `task status=ready (not done) and leftover worktree task/<id> still present` | 15 |
| `AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC` | 1 |

26 条的 round-1 `final_state` **全部**是 `exited-not-landed`。⇒ **25/26 是循环生命周期把整轮丢了 / 再派**，只有 1 条是实质续做。首轮落地率的分子分母因此被结构性压低：这些任务第二轮才落地，于是永远失去「首轮落地」身份。

### 三、为什么上一版修法没兜住（`gap-anchor-refresh-loses-inflight-worker-round`，done，`goal_ac: AC-973`）

该任务落地于 `2026-12-14T13:22:18Z`（`7bcf86f48caa…`），修的是**孤儿采纳**（worker stderr 不再挂 driver、driver 死后 worker 被 adopt 而非 finalize）。按落地时刻切分窗口内的孤儿类记录（`resumed orphan worker` / `orphaned worker finalized by reconcile`）：

- 落地**之前** 27 条；落地**之后** 1 条（`2026-12-14T17:21:10.084Z`，`gap-fan-in-failure-signature-empty-marker-absorbs-tap`，`step=validated-candidate-stale`）。⇒ 孤儿采纳这一半**基本兜住了**。

它没兜住的原因有两条，都可核：

1. **候选臂窗口起点固定**在 `2026-12-12T17:00:00Z`（基线臂终点），永远不会前进 ⇒ 那 27 条落地前的孤儿轮**一直留在分母里**，只能靠干净落地把它稀释掉。
2. **落地之后的主导轮次类不是孤儿类**：`13:22:18Z → 18:50Z` 共 25 条非重构轮，`completed` 6、`exited-not-landed` 19；19 条里 **18 条是 `task status=ready (not done) and leftover worktree … still present`**，1 条 `validated-candidate-stale`。**这一类该任务从未针对**——它是「worker 退出（`exit_code=0`、`timed_out=false`、墙钟 20–76 分钟）但没把任务翻成 done、worktree 留着」。

### 四、不要把 `unrecognized_model` 当成原因（已做负控制）

19 条非落地轮的 `worker_stderr_tail` 有 18 条是 `[claude-code:unrecognized_model] {"model":"v4.1flash","query_source":"sdk"}`。**但同一签名也出现在 4 条 `completed` 轮里**（`unrecognized_model` 组：completed 4 / exited-not-landed 18 / failed 0）⇒ 它**不是**判别量。⛔ 执行者不得以它为由结案，除非给出一个能把两组分开的对照（硬规则 4 推论四）。

### 五、两条比例护栏的分辨率小于其阈值（记录，⛔ 不得据此改口径）

`landedTasks=56` ⇒ **1 个事件 = 1.7857pp**，大于 `regressionPerLandedTask` / `humanInterventionPerLandedTask` 的 **1pp** 阈值。即：在该样本量下，这两个比例的量子比允许的偏差还大。**这必须记录，但不能成为改阈值的理由**——2026-12-12 人的裁定已逐字否决「按原因拆分护栏」（`gap-goal918-human-intervention-guardrail-causes`，选项 B = 降低验收强度）；且把 `candidateSampleFloor` 抬高会让块变 `evaluated:false` ⇒ criterion 走 exit 3，**仍是红**，根本不是转绿路径。

### 六、转绿需要多少（稀释算术；窗口起点固定、终点随读取滚动的口径下）

- `firstLandingRate`：`(30+N)/(56+N) ≥ 0.6843` ⇒ **N ≥ 27** 个连续的首轮落地；
- `regressionPerLandedTask`：`6/(56+N) ≤ 0.0962` ⇒ **N ≥ 7**；
- `humanInterventionPerLandedTask`：`5/(56+N) ≤ 0.0703` ⇒ **N ≥ 16**。

⇒ **绑定约束是 27 个干净首轮落地，且窗口内不得再新增 rollback / needs-human**。所以「修掉第三节那一类轮次」不是可选润色，它是让 N 真能攒起来的唯一途径。

<!-- dedup-ref -->
**查重（机制词）**：`grep -rl "goal_ac: AC-973" tasks/` 只命中 4 个，**全部 status=done**（`gap-meta-resolveevidence` / `gap-meta-guardrailsblock` / `gap-meta-buildguardrails` / `gap-anchor-refresh-loses-inflight-worker-round`）⇒ 这是「上一版修法没兜住」的新立案，不是重复。`firstLandingRate` / `exited-not-landed` / `leftover worktree` / `首轮落地` 在 todo/ready/needs-human 里对**本机制**零命中。粒度：`task-granularity-advice.ts --touches plugin/scripts/worker-driver.ts --touches plugin/test/worker-driver.test.mjs --json` ⇒ `peers[]` = `gap-develop-bookkeeping-churn-inflates-fan-in-base-advances` / `gap-develop-red-priority-filer-cli-unresolvable-in-consumer-host` / `gap-develop-red-set-carrier-stale-on-green-round` / `gap-develop-red-set-honest-not-evaluated-on-green-round`（均 ready）。**决定：separate**——它们改的是 develop red-set 记账载体，与本任务的「worker 轮次落地判定」是两个机制；同文件由调度器按 Touches 串行，不需要为省固定成本把两个机制焊在一起。

## AC

- [ ] AC1（轮次分类词表，可假）：在 `plugin/test/worker-driver.test.mjs` 里加一个纯函数，把一条 `worker-outcome` 记录按 `failure_reason` 归入**枚举**类集 `completed | orphan-resumed | leftover-worktree-ready | genuine-continuation | other`；正臂贴本任务 Finding 第二节的 5 个真实样本各自归类结果；负臂——喂一条词表外的 reason 必须得 `other`，且任何把 `other` 并入 pass 类的实现必须让测试红（硬规则 3b：读不懂不得与合格同形）。
- [ ] AC2（在生产载体上复现归因，可假）：一条命令读 `.quay/throughput-ab.json` 的候选臂窗口 + `.quay/worker-outcome.jsonl`，逐 landed 任务打印轮数与每轮类，并打印聚合 `{landed, multiRound, byClass}`；**每个类名都要出现，零成员打印 0（枚举，不是布尔）**。贴出运行时刻的输出；立案时刻读数为 `landed=56, multiRound=26, orphanResumed=10, leftoverWorktreeReady=15, genuineContinuation=1` —— 窗口已推进则贴新读数与差值，⛔ 不许把立案读数写死当判据。
- [ ] AC3（定位机制并留负控制）：指出「round 结束时任务仍未 done ⇒ 记 `exited-not-landed`」的判定点（`plugin/scripts/worker-driver.ts` 的 `computeOutcome` / `landingFailedReason` 一带）与「为何这一轮没有把任务翻成 done」的实际断点，给 `file:line`；附**一个负控制**（一轮真的把任务翻成 done ⇒ 同一路径给出不同 verdict）。⛔ 不得把 `unrecognized_model` 签名当原因（Finding 第四节已证它两组都出现），除非给出能分开两组的对照（硬规则 4 推论四）。
- [ ] AC4（修 + 正负两臂，负臂必须真红过）：在 AC3 定位的断点处实现修复；正臂——一轮已做完工作的 worker 结束时任务被翻成 done、worktree 不残留（该 task 在窗口内**只算 1 轮**）；负臂——真正没做完的一轮仍写 `exited-not-landed` 且理由逐字保留（⛔ 不删现状行为）。两臂都进 `plugin/test/worker-driver.test.mjs`，并把实现改回去证明两臂真的翻面。
- [ ] AC5（护栏语义不被本任务顺手放宽）：`git diff develop -- plugin/scripts/throughput-ab.ts` 在 `buildGuardrails` / `GUARDRAIL_BOUNDS` / `roundsByTask` / `candidateSampleFloor` 处**零 hunk**；`goal_get AC-973` 的 `criterion` sha256 与立案值逐字相同 —— 立案值 `2447010c8a8b5f2f68d9b2266f27bda86e01f5b0b1dd0593b48296b462db7259`（3259 bytes），落地时重算并贴对比。
- [ ] AC6（生产载体终局读数）：落地后重跑 criterion 逐字原文并贴 exit code 与 stderr；若当刻仍红，用落地时的载体重算 Finding 第六节三条 `N` 并明写哪条护栏是「落地前残留」、哪条是「仍在发生」，⛔ 不得改窗口起点 / 阈值 / 定义 / criterion 换绿。该行只能在落地提交之后取（待外部）

## DoD

REAL LANDING：不是「测试绿了」，而是**生产循环里一个真实 worker 轮次以任务翻成 done、worktree 不残留收尾**——三段载体读数带时间戳贴出：① `.quay/worker-outcome.jsonl` 该 task 的 outcome 记录（`final_state=completed`，且该 task 在窗口内轮数 = 1）；② 任务翻 done 的提交（`git log` 命中）；③ `git worktree list` 里该 task 路径已不存在。落地后该类的轮次占比对照 AC4 读数给出。

- [ ] AC1–AC4 的正负两臂都跑过并贴读数；负臂必须真的红过（把实现改回去 ⇒ 红），不是文字声明。
- [ ] AC5 通过：`git diff` 零 hunk + criterion sha256 逐字相同。
- [ ] AC6 的门读数逐字记录；仍红则按第六节说明残留与新发生的分别是哪条，⛔ 不改判据 / 窗口 / 护栏语义。
- [ ] ⛔ 不新建并行的轮次统计或并行的落地判定：修 AC3 定位的那个既有判定点（与 `gap-anchor-refresh-loses-inflight-worker-round` 的 DoD 同一条纪律）。

该轴仍暗,理由:本任务只改 worker 轮次的落地判定与其测试，不新增模块依赖边；archguard L_D / L_G 本任务未跑（⛔ 不是零，是未评估）。

## Touches

- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver.test.mjs
- tasks/gap-goal918-firstlanding-guardrail-exited-not-landed-rounds.md