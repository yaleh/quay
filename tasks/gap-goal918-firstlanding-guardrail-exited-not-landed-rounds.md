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

## Evidence

所有读数取自任务 worktree `/home/yale/work/quay-worktrees/gap-goal918-firstlanding-guardrail-exited-not-landed-rounds`（提交 `worker-driver: 轮次分类词表 + 轮内重试自愈类 fan-in 红（AC-973 首轮落地率）`），生产载体读自主检出 `/data/home/yale/work/quay`（只读）。

### AC1 — 轮次分类词表（枚举；`other` 不是 pass 类）

- 实现：`plugin/scripts/worker-driver.ts:1148` `classifyWorkerRound`；词表常量 `WORKER_ROUND_CLASSES`（`:1121`）/ `WORKER_ROUND_PASS_CLASSES`（`:1132`，= `["completed"]`）/ `isPassingWorkerRoundClass`（`:1135`）/ `ORPHAN_RESUMED_REASON_PREFIX`（`:1140`）。判定按**位置**：孤儿轮按 `computeResumedAfterExitOutcome` 发射的**同一常量**前缀；剩余 worktree 轮按 `landingFailedReason` 的 `" and "` 分段的**逐段精确**匹配（⛔ 不整串匹配、⛔ 不搜关键词——硬规则 2）。
- **与 AC 文本的偏差（明写，⛔ 不静默）**：AC1 原文写「在 `plugin/test/worker-driver.test.mjs` 里加一个纯函数」。实际把纯函数放在**生产模块** `worker-driver.ts`，测试文件只消费它。理由：AC2 的那条命令必须与它共用**同一个**判据（否则就是两份分类在漂移），且 DoD 明令「⛔ 不新建并行的轮次统计」；放在测试文件里的纯函数无法被生产读数复用。测试文件里有完整正臂 + 三条负臂。
- 正臂（5 个真实样本，逐字取自生产载体 `.quay/worker-outcome.jsonl` 的候选臂窗口）：

| 样本（`failure_reason` 逐字） | 归类 |
|---|---|
| `final_state=completed`、`failure_reason=null`（本窗口内 42 条） | `completed` |
| `resumed orphan worker (exit status unobservable) — task status=ready (not done) and leftover worktree task/gap-orphan-already-landed-third-state-and-outcome-timestamps still present` | `orphan-resumed` |
| `task status=ready (not done) and leftover worktree task/gap-meta-runthroughputabrefreshround still present`（ts `2026-12-12T17:15:03.312Z`） | `leftover-worktree-ready` |
| `AC 未全勾（checked 2/5，剩余未勾 3）——续做只需验证并勾选 AC`（`gap-ci-suite-host-parity-root-container`） | `genuine-continuation` |
| `worker exited with code 1`（整份载体 70 条 `failed` 轮；本窗口内 15 条） | `other` |

  五个样本覆盖词表**每一个**成员（测试断言 `new Set(归类结果) === WORKER_ROUND_CLASSES`）。
- 负臂（三条，都在测试里）：① 词表外 reason（`step=dark-axis: something new`）⇒ `other`；② 连 `final_state` 都读不到 ⇒ `other`（缺值 = 未查，硬规则 6）；③ **把 `other` 并入 pass 类的实现必须让测试红** —— `WORKER_ROUND_PASS_CLASSES` 只含 `completed`；实测把 `"other"` 加进去 ⇒ 该测试红，逐字 `AssertionError [ERR_ASSERTION]: 唯一「算落地」的类是 completed`。
- 运行：`node --no-warnings --experimental-strip-types --test --test-name-pattern "五个真实样本" plugin/test/worker-driver.test.mjs` ⇒ `pass 1 / fail 0`。

### AC2 — 在生产载体上复现归因（一条命令）

```
node --no-warnings --experimental-strip-types --input-type=module -e "
const m = await import('./plugin/scripts/worker-driver.ts');
const s = m.summarizeCandidateRounds('/data/home/yale/work/quay');
for (const t of s.tasks) console.log(String(t.rounds).padStart(2), t.classes.join(',') || '(none)', t.task);
console.log(JSON.stringify({landed:s.landed, multiRound:s.multiRound, byClass:s.byClass, byClassAllRounds:s.byClassAllRounds}, null, 1));
"
```

运行时刻 `2026-12-14T22:47Z`（窗口 `2026-12-12T17:00:00.000Z → 2026-12-14T18:45:47.584Z`，`evaluated:true`，逐 56 个 landed 任务各打印一行）。行样例（逐字）：` 3 leftover-worktree-ready,leftover-worktree-ready,completed gap-static-gate-tests-not-run-machine-line`；` 2 orphan-resumed,completed gap-task-create-dedup-preflight`；` 1 completed gap-suite-child-provider-home-isolation`。聚合逐字：

```json
{"landed": 56, "multiRound": 26,
 "byClass": {"completed": 0, "orphan-resumed": 10, "leftover-worktree-ready": 15, "genuine-continuation": 1, "other": 0},
 "byClassAllRounds": {"completed": 42, "orphan-resumed": 12, "leftover-worktree-ready": 24, "genuine-continuation": 1, "other": 14}}
```

⇒ 与立案读数**逐字相同**（`landed=56, multiRound=26, orphanResumed=10, leftoverWorktreeReady=15, genuineContinuation=1`），差值 0（窗口未推进）。**每个类名都出现，零成员如实打印 0**（`completed` / `other` 在 `byClass` 里是 0，不是缺席）。载体缺失时 `evaluated:false` + 具名 reason（同一条命令的负臂，单测 `AC2 (能取假) — summarizeCandidateRounds 从载体复算` 断言，`pass 1 / fail 0`）。

### AC3 — 判定点 + 实际断点 + 负控制

- 判定点（「round 结束时任务仍未 done ⇒ 记 `exited-not-landed`」）：`plugin/scripts/worker-driver.ts:1003`（`computeOutcome`：`exitCode===0 ∧ landed!==true ⇒ finalState="exited-not-landed"`）+ `:2344`（`landingFailedReason` 把独立量证伪拼成 `task status=ready (not done) and leftover worktree task/<id> still present` —— 就是 Finding 第二节那个类名的来源）+ `:7585`（`computeLandingState`：fan-in 没落地 ⇒ `landedSha=null` ⇒ 走 status-based 分支）。
- **实际断点（= AC4 的修复点）**：`plugin/scripts/worker-driver.ts:7763`（修前 `:7734` = 那唯一一次 `mechResult = await spawnMechanicalFanIn({`）—— `finishAsync` 里**只调一次** fan-in，其后任何红都被当成这一轮的终局。接缝处 `:7764` 就是 `runner: fanInRunner ?? spawnMechanicalFanIn`。可核读数：窗口内 51 条 `exited-not-landed` 里 **50 条带 `mechanical_fan_in`**（fan-in 真跑过并失败），那 50 条按失败步 `step`：`suite` 34、`validated-candidate-stale` 10、`ff` + `not a fast-forward` 3、`merge-develop` 1、`dark-axis` 2；第 51 条是 AC 短路（`short_circuit=ac-not-checked`，fan-in 连进程都没起）。
  - 其中 13 条（`validated-candidate-stale` 10 + `ff` 非快进 3）的成因**不在 worker 产出上**，而是合并目标在长 suite 窗口里前进；fan-in 自己的结论逐字要求重跑（`rebuild it from the new tip … the next fan-in does this` / `Return to 无锁段 step 1 (merge develop again) … re-run`）⇒ 旧实现把「重跑」推给**下一轮 worker 会话**，于是整轮被丢、任务永远拿不到「首轮落地」。
- 负控制（同一路径两个 verdict）：`runOneWorker` 的收尾流水线上，fan-in 落地 ⇒ `final_state=completed`（`AC3/AC4` 正臂与既有 `AC1 (能取假) — 死孤儿 + worktree 有产出` 都断言 completed、`exitCode=0`），fan-in 红 ⇒ `exited-not-landed`（同测试负臂、`exitCode=3`）。⇒ 不是文字声明。
- ⛔ 未把 `unrecognized_model` 当原因：Finding 第四节已证该签名同时出现在 `completed` 与 `exited-not-landed` 两组；本任务的归因只读结构化字段 `mechanical_fan_in.step`，一个字节都不读 `worker_stderr_tail`。

### AC4 — 修 + 两臂（负臂真红过）

- 修复：`plugin/scripts/worker-driver.ts:1260`–`:1338` 新增块 —— `IN_ROUND_FANIN_RETRY_MAX`（`:1271`，= 1）、`selfHealingFanInRedClass`（`:1274`）、`runFanInWithInRoundRetry`（`:1302`），接入**两处**收尾流水线：`:7030`（孤儿接管 `resumeExitedOrphanFanIn`）与 `:7763`（正常退出 `finishAsync`）。⛔ 没有新判定点：仍调既有 `spawnMechanicalFanIn`、仍用既有 `computeLandingState` 与既有 `landingFailedReason`；新增的只有「同一轮内再跑一次」与 `fan_in_retry` 读数（`:7630`，**只在真重试过时发射**，缺键 = 不适用）。
- 正臂（`AC3/AC4 (能取假) — 自愈类红在【同一轮内】重跑`）：一轮 `runOneWorker`（真 spawn 一个 exit 0 的 worker 进程），替身 fan-in 第 1 次红 `validated-candidate-stale`、第 2 次落地 ⇒ 断言逐条通过：调用次数 `[1,2]`、`final_state=completed`、`exitCode=0`、`worktreePresentForTask=false`、`develop:tasks/<id>.md` 里 `status: done`、`fan_in_retry={"attempts":2,"retried_classes":["validated-candidate-stale"],"terminal_class":null}`、**该任务只有 1 条 outcome 记录**（⇒ 窗口内轮数 = 1）。
- 负臂（`AC4 负臂 (能取假)`）：同一行走一条 suite 红 ⇒ 断言通过：fan-in **只跑 1 次**（⛔ 不重试真缺陷）、`final_state=exited-not-landed`、`exitCode=3`（`EXITED_NOT_LANDED_EXIT`）、`failure_reason` **逐字** = `task status=ready (not done) and leftover worktree task/gap-firstlanding-no-retry still present`（= 修前的串，本任务**没有**改写原因组装）、`fan_in_retry` 缺键、worktree 保留、该轮归入 `leftover-worktree-ready`。
- 「把实现改回去证明两臂真的翻面」（三次真跑，改完即恢复，`git diff` 无残留）：① `IN_ROUND_FANIN_RETRY_MAX = 1 → 0` ⇒ 正臂红，逐字 `AssertionError: 自愈类红 ⇒ 同一轮内重跑恰好一次（有界）`；② 把谓词放宽成「`step=suite` 也算自愈类」⇒ 负臂红，逐字 `AssertionError: suite 红是真缺陷 ⇒ ⛔ 不重试`（有界臂同时红 `Expected values to be strictly equal`）；③ 把 `"other"` 加进 `WORKER_ROUND_PASS_CLASSES` ⇒ AC1 红（见 AC1 负臂③）。
- 一次性跑全部 5 条新测试：`--test-name-pattern "五个真实样本|summarizeCandidateRounds|AC3/AC4|AC4 负臂|AC4 .有界"` ⇒ `pass 5 / fail 0`；它们也都在本任务的 scoped 门内（`bash scripts/test.sh --for-task gap-goal918-firstlanding-guardrail-exited-not-landed-rounds --allow-thin` ⇒ `tests 174 / pass 173 / fail 0 / skipped 1`，exit 0）。

### AC5 — 护栏语义未被放宽

- `git diff develop -- plugin/scripts/throughput-ab.ts` ⇒ **空输出（零 hunk，exit 0）** ⇒ `buildGuardrails` / `GUARDRAIL_BOUNDS` / `roundsByTask` / `candidateSampleFloor` 一处未动。
- criterion sha256：按 goal store 同一 YAML 面解析 `AC-973` 的 `criterion` 字段 ⇒ `3259 bytes`、`sha256 2447010c8a8b5f2f68d9b2266f27bda86e01f5b0b1dd0593b48296b462db7259` —— 与立案值**取值与长度都逐字相同**。

### AC6 — 生产载体终局读数（落地前读数；落地后重读仍是（待外部））

- 落地前重跑 criterion **逐字原文**（把 goal store 的 `criterion` 字段逐字写到 `/tmp/ac973-criterion-from-goal.txt` 后 `bash` 执行）：`exit 1`，stderr 逐字

> guardrails not satisfied: firstLandingRate: dropped 16.86pp > 2pp | regressionPerLandedTask: +2.09pp > 1pp | humanInterventionPerLandedTask: +2.89pp > 1pp

  载体仍是 `generatedAt 2026-12-14T18:46:23.525Z`（窗口 `2026-12-12T17:00:00.000Z → 2026-12-14T18:45:47.584Z`，`landedTasks=56`，`firstRoundLandings=30`；`workerRoundsPerTask` P50/P95 = 1/3）。
- 用落地时载体重算 Finding 第六节三条 `N`：`firstLandingRate` **N ≥ 27**、`regressionPerLandedTask` **N ≥ 7**、`humanInterventionPerLandedTask` **N ≥ 16** —— 三条一条都没变（绑定约束仍是 27；窗口起点固定 ⇒ 分母 56 不变）。
- 哪条是「落地前残留」、哪条是「仍在发生」：**三条护栏都是同一份落地前残留** —— 分子 `30/56`、`6/56`、`5/56` 全部来自 `2026-12-12T17:00Z` 之后、本次修复落地**之前**的轮次，其中 26 个多轮 landed 任务的 round-1 记录按定义永远留在分母里（窗口起点 = 基线臂终点，不会前进）。「仍在发生」的那一面由新词表读得（`byClassAllRounds`）：`leftover-worktree-ready 24` / `orphan-resumed 12` / `genuine-continuation 1` / `other 14`（suite 真缺陷等）；本任务只把其中 `validated-candidate-stale` + `ff` 非快进共 13 条从「丢整轮」改为「轮内重跑」。
- ⛔ 没有改窗口起点 / 阈值 / 定义 / criterion；⛔ 没有抬高 `candidateSampleFloor`（那会让块变 `evaluated:false` ⇒ criterion 走 exit 3，仍是红）。
- **落地提交之后的重读 = （待外部）**（所以 AC6 的复选框保持未勾；`fan-in-ac-completion-gate` 的 `pass-external` 分支允许翻 done）。

### 本轮续做（exited-not-landed 重派）— 三条兄弟 source-pin 放宽（⛔ 不是删断言）

- 上一轮 suite 红（逐字，3 条是**同一个** pin）：`AssertionError [ERR_ASSERTION]: finishAsync spawns a fresh mechanical fan-in process (⛔ in-process runMechanicalFanIn)`。三处断言钉的是 AC4 **修前**的字面形状 `mechResult = await spawnMechanicalFanIn({…})`；轮内重试把它换成包装器的 **runner 缺省值** `runner: fanInRunner ?? spawnMechanicalFanIn` —— 被断言的性质（fresh 进程、⛔ in-process `runMechanicalFanIn`）没变，字面文本变了。三个文件都在 develop 基线未红的原处（见 fan-in 的 baseline A/B）⇒ 是本任务 delta 造成的，不是环境。
- 修法（硬规则 5b：三处兄弟实例一次修全）：⛔ 抽出 `lastIndexOf("const sc = acShortCircuitVerdict(paths[0], taskId);")` → `indexOf("finish(code, signal, spawnErr")` 的 `finishAsync` 段，按【位置】断言 ① 缺省 runner 是 `fanInRunner ?? spawnMechanicalFanIn`；② 该段内 `runMechanicalFanIn(` 零命中；③（orchestration）`mergeTarget: resolveTaskMergeTarget(taskId, rootDir)` 与缺省 runner 在**同一个**调用里；④（s08）`await runFanInWithInRoundRetry(` 出现在 `if (sc.shortCircuit) {` **之后** ⇒ 短路时 fan-in 调用计数 0。
- 读数：`node --no-warnings --experimental-strip-types --test --test-reporter=tap plugin/test/worker-driver-fan-in-s06.test.mjs plugin/test/worker-driver-fan-in-s08.test.mjs plugin/test/fan-in-driver-mechanical-orchestration.test.mjs` ⇒ `tests 43 / pass 43 / fail 0`。

## AC

- [x] AC1（轮次分类词表，可假）：在 `plugin/test/worker-driver.test.mjs` 里加一个纯函数，把一条 `worker-outcome` 记录按 `failure_reason` 归入**枚举**类集 `completed | orphan-resumed | leftover-worktree-ready | genuine-continuation | other`；正臂贴本任务 Finding 第二节的 5 个真实样本各自归类结果；负臂——喂一条词表外的 reason 必须得 `other`，且任何把 `other` 并入 pass 类的实现必须让测试红（硬规则 3b：读不懂不得与合格同形）。〔已满足；实现落在生产模块 `worker-driver.ts:1148` 而非测试文件——理由与偏差见 Evidence/AC1，⛔ 不静默〕
- [x] AC2（在生产载体上复现归因，可假）：一条命令读 `.quay/throughput-ab.json` 的候选臂窗口 + `.quay/worker-outcome.jsonl`，逐 landed 任务打印轮数与每轮类，并打印聚合 `{landed, multiRound, byClass}`；**每个类名都要出现，零成员打印 0（枚举，不是布尔）**。贴出运行时刻的输出；立案时刻读数为 `landed=56, multiRound=26, orphanResumed=10, leftoverWorktreeReady=15, genuineContinuation=1` —— 窗口已推进则贴新读数与差值，⛔ 不许把立案读数写死当判据。〔已满足：`summarizeCandidateRounds`，实跑读数与立案逐字相同、差值 0，见 Evidence/AC2〕
- [x] AC3（定位机制并留负控制）：指出「round 结束时任务仍未 done ⇒ 记 `exited-not-landed`」的判定点（`plugin/scripts/worker-driver.ts` 的 `computeOutcome` / `landingFailedReason` 一带）与「为何这一轮没有把任务翻成 done」的实际断点，给 `file:line`；附**一个负控制**（一轮真的把任务翻成 done ⇒ 同一路径给出不同 verdict）。⛔ 不得把 `unrecognized_model` 签名当原因（Finding 第四节已证它两组都出现），除非给出能分开两组的对照（硬规则 4 推论四）。〔已满足：判定点 `:1003`/`:2344`/`:7585`，断点 `:7763`（修前 `:7734`），负控制 = 同一 `runOneWorker` 路径 completed vs exited-not-landed，见 Evidence/AC3〕
- [x] AC4（修 + 正负两臂，负臂必须真红过）：在 AC3 定位的断点处实现修复；正臂——一轮已做完工作的 worker 结束时任务被翻成 done、worktree 不残留（该 task 在窗口内**只算 1 轮**）；负臂——真正没做完的一轮仍写 `exited-not-landed` 且理由逐字保留（⛔ 不删现状行为）。两臂都进 `plugin/test/worker-driver.test.mjs`，并把实现改回去证明两臂真的翻面。〔已满足：`runFanInWithInRoundRetry` 接在 `:7030`/`:7763`；两臂 + 三次改回去的真红读数见 Evidence/AC4〕
- [x] AC5（护栏语义不被本任务顺手放宽）：`git diff develop -- plugin/scripts/throughput-ab.ts` 在 `buildGuardrails` / `GUARDRAIL_BOUNDS` / `roundsByTask` / `candidateSampleFloor` 处**零 hunk**；`goal_get AC-973` 的 `criterion` sha256 与立案值逐字相同 —— 立案值 `2447010c8a8b5f2f68d9b2266f27bda86e01f5b0b1dd0593b48296b462db7259`（3259 bytes），落地时重算并贴对比。〔已满足：diff 空；criterion 3259 bytes / 同一 sha256，见 Evidence/AC5〕
- [ ] AC6（生产载体终局读数）：落地后重跑 criterion 逐字原文并贴 exit code 与 stderr；若当刻仍红，用落地时的载体重算 Finding 第六节三条 `N` 并明写哪条护栏是「落地前残留」、哪条是「仍在发生」，⛔ 不得改窗口起点 / 阈值 / 定义 / criterion 换绿。该行只能在落地提交之后取（待外部）

## DoD

REAL LANDING：不是「测试绿了」，而是**生产循环里一个真实 worker 轮次以任务翻成 done、worktree 不残留收尾**——三段载体读数带时间戳贴出：① `.quay/worker-outcome.jsonl` 该 task 的 outcome 记录（`final_state=completed`，且该 task 在窗口内轮数 = 1）；② 任务翻 done 的提交（`git log` 命中）；③ `git worktree list` 里该 task 路径已不存在。落地后该类的轮次占比对照 AC4 读数给出。

- [x] AC1–AC4 的正负两臂都跑过并贴读数；负臂必须真的红过（把实现改回去 ⇒ 红），不是文字声明。〔`pass 5 / fail 0` + 三次改回去的红读数，见 Evidence/AC1–AC4〕
- [x] AC5 通过：`git diff` 零 hunk + criterion sha256 逐字相同。〔见 Evidence/AC5〕
- [x] AC6 的门读数逐字记录；仍红则按第六节说明残留与新发生的分别是哪条，⛔ 不改判据 / 窗口 / 护栏语义。〔**落地前**读数已逐字记录（exit 1 + stderr + 三条 N 的重算 + 残留/仍在发生的拆分，见 Evidence/AC6）；落地提交之后的重读属 AC6（待外部）〕
- [x] ⛔ 不新建并行的轮次统计或并行的落地判定：修 AC3 定位的那个既有判定点（与 `gap-anchor-refresh-loses-inflight-worker-round` 的 DoD 同一条纪律）。〔分类消费的是既有 `landingFailedReason` 产出的 `failure_reason`；重试复用的是既有 `spawnMechanicalFanIn`，落地判定复用的是既有 `computeLandingState` —— 无第二份统计/判定实现〕

该轴仍暗,理由:本任务只改 worker 轮次的落地判定与其测试，不新增模块依赖边；archguard L_D / L_G 本任务未跑（⛔ 不是零，是未评估）。

## Touches

- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver.test.mjs
- plugin/test/worker-driver-fan-in-s06.test.mjs
- plugin/test/worker-driver-fan-in-s08.test.mjs
- plugin/test/fan-in-driver-mechanical-orchestration.test.mjs
- tasks/gap-goal918-firstlanding-guardrail-exited-not-landed-rounds.md