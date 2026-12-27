---
id: gap-meta-routinewatchdogms-2
title: meta-review 轮必须跑得完：扁平 30min caller 看门狗连续 4 轮把整轮 fact 丢掉
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
meta-review 例程的机械相位串行跑全部 active-goal AC 的 criterion（criterionCount 97），远超扁平的 ROUTINE_WATCHDOG_MS_DEFAULT=30min；drivers.meta.consecutiveFailedRounds=4 且 lastRoundOutcome=stopped-mid-round，被杀的轮不落 fact ⇒ 这一层每轮产出的 divergence/提案/决策全部丢失，轮的 watchdogs[] 里 source 仍是 default（即 routineWatchdogMs 从没为 meta kind 推导过）。同族的 goal 环已由 AC-950 用「实测轮成本 + AC 数」推导界修好，meta 环是同一条原则的兄弟实例（硬规则 5b）；同族 done 任务只补了停机协作与中止记录，没人把界按成本推导。

本轮读数（drivers.meta.consecutiveFailedRounds）= `4`，采于 2026-12-27T12:12:41Z，由 meta-driver 机械采集。
⚠️ 机制词 `routineWatchdogMs` 命中【已完成】任务：gap-goal-ring-round-never-completes-under-flat-watchdog.md[done]、gap-goal918-exclusive-arm-window.md[done]、gap-goal918-throughput-ab-production-carrier.md[done]、gap-meta-call-author-develop-tasks-goals-author-doc.md[done]、gap-meta-computeworkerroundaction.md[done]、gap-meta-routinewatchdogms.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## Acceptance Criteria
- [x] `node --test plugin/test/meta-review-round-budget.test.mjs` ⇒ 新测试通过真实的循环选项面证明：meta kind 拿到的是按实测轮成本推导出的 routineWatchdogMs（喂入一轮超 30min 的载体 ⇒ 界大于默认；喂入快载体 ⇒ 保持默认），且推导对红臂确实给出不同的界——今天生产传的是 undefined、恒用默认。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/meta-review-round-budget.test.mjs`
- `tasks/gap-meta-routinewatchdogms-2.md`

## Evidence（2026-12-27 执行轮；worktree `/home/yale/work/quay-worktrees/gap-meta-routinewatchdogms-2`，分支 `task/gap-meta-routinewatchdogms-2`）

### 先查同族 done 任务为何没解决它（Finding 的 ⚠️ 要求）
`grep -l routineWatchdogMs tasks/*.md` 现状 = 4 个文件：本任务、`gap-meta-routinewatchdogms`(done)、`gap-goal-ring-round-never-completes-under-flat-watchdog`(done)、`gap-meta-resolveroutinewatchdog`(todo)。另外 4 个被立案时列出的 done 任务正文里**已经不含该词**（只剩历史/label 引用）。
- `gap-meta-routinewatchdogms`(done, AC-951) 修的是**被放弃轮的记录形状**（`stopped_mid_round:true`，不再与完成轮同形）——它明确了「被放弃」，但没有把界按成本推导；
- `gap-goal-ring-…`(done, AC-950) 修的是 **goal kind** 的界派生（`goalLoopWatchdogOption`），meta kind 没有调用者；
⇒ 本任务 = 把那条已存在的机制接到 meta kind 上，⛔ 不新建并行机制。

### 判据实跑（AC 原文命令，cwd = worktree 根）
```
$ node --test plugin/test/meta-review-round-budget.test.mjs
✔ 快载体 ⇒ 界保持缺省；一轮超 30min 的载体 ⇒ 界大于缺省
✔ 声明预算随判据条数变化；生产形状（97 条）的界远大于 30min
✔ 载体不存在 = 没有实测（读得成、空读数）；载体读不懂 ⇒ null（⛔ 不编一个界）
✔ 被看门狗放弃的轮没有 durationMs ⇒ 不进实测集
✔ 同一 fixture：传派生函数 ⇒ source=derived；不传 ⇒ source=default（= 今天生产那一臂）
✔ 真实生产路径：meta-driver 常驻跑一轮 ⇒ 轮记录落 source=derived 且界取自载体实测
ℹ tests 6  pass 6  fail 0  duration_ms ≈ 3.2s
```
第 6 例是**子进程**跑 `meta-driver.ts --root <fixture> --max-rounds 1`：轮记录里
`watchdogs[0] = {"routine":"meta-review","watchdogMs":2100000,"bounded":true,"source":"derived"}`（载体里喂的是 35min 的实测轮成本），且该轮 `stopped_mid_round:false`、带自己的 `meta-driver` fact。

### 判据能取假（负控制，四处变异各自实跑，改完即恢复）
| 变异 | 结果 |
|---|---|
| `main()` 删掉 `routineWatchdogMs: metaLoopWatchdogOption(root)`（= 修复前的生产装配） | 只红「真实生产路径」那一臂（5 pass / 1 fail）——它钉的是**装配**，不是工厂函数 |
| 界只取缺省（`watchdogMs = defaultMs`） | 4 臂红 |
| 界里丢掉**声明预算**项 | 红「97 条」那一臂 |
| 界里丢掉**实测轮成本**项 | 红 3 臂（超 30min 载体 / 循环两臂 / 生产路径） |

### 生产载体读数（为什么②不能单独作界）
`.quay/meta-driver-round.jsonl`（本机 729 条记录）：带 `durationMs` 的轮 **249** 条，p50=1,126,929ms、p90=1,532,287ms、**max=1,784,993ms < 缺省 1,800,000ms**；另有 **19** 条 `stopped_mid_round:true`（整轮读数没落盘）。最近 3 条记录的 `watchdogs` 全是 `{routine:"meta-review", watchdogMs:1800000, source:"default"}`，其中 2 条 `stopped_mid_round:true`（12:43:09Z / 13:14:13Z）——缺陷仍在生产上活着（本任务只落代码，未重启 driver）。
⇒ 实测值被**当时的界截断**：只用它派生，只会得到一个把 30min 固定死的自证界（生产实测最大值恰好在缺省之下），缺陷原样保留。故界里必须有**未被截断**的那一项（判据的声明期限和）。

### 派生读数（本 worktree，读主检出载体，只读）
`measureMetaRoundCosts('/data/home/yale/work/quay')` = `{"state":"read","measuredCostsMs":[81137],"criterionCount":97}`；
`deriveMetaRoundBudget(…)` ⇒ `watchdogMs = 7,275,000ms`（= 97 × 75,000ms；`perCriterionMs = goalDriverChildTimeoutMs(undefined,"gate")` = 75,000ms，缺省下界 1,800,000ms）。

### 修法（改动 2 文件，+438/−2）
- `plugin/scripts/meta-driver.ts`
  - `measureMetaRoundCosts`：轮载体**尾部**读（复用 `readTailRecords` + `TAIL_WINDOW_BYTES/MAX` 的既有扩窗原语；⛔ 不整文件读，生产载体 10.9MB 且只增）。三态：载体不存在 = 还没有实测（`state:"read"`+空读数）/ 读得成 / **读不懂**（独立取值）。
  - `deriveMetaRoundBudget`（**纯函数**）：`界 = max(缺省, 判据数 × 单条判据派生期限, 已完成轮的实测墙钟最大值)`，并返回逐项读数（`declaredCriteriaBudgetMs` / `measuredRoundCostMs` / `perCriterionMs` / `criterionCount`）——「界被哪一项抬高」当场可查。
  - `metaRoundWatchdogMs` / `metaLoopWatchdogOption`：每轮现算的**函数**形态（与 `goalLoopWatchdogOption` 同形）；载体读不懂 ⇒ `null` ⇒ 通用循环回落缺省并在轮记录落 `source:"default"` 的痕（⛔ 不编一个界冒充派生值）。
  - `main()`：`routineWatchdogMs: metaLoopWatchdogOption(root)`（修复前这里**没有这一行**——即 Finding 里的 `source:"default"`）。
- `plugin/test/meta-review-round-budget.test.mjs`（新，258 行，`@test-group serial`）：6 用例，见上。

### 代价（明写，⛔ 不隐瞒）
判据多的 workspace 上界会很大（97 条 ⇒ ~2h，实测 7,275,000ms）：**真挂死**的轮的发现时延随之变长。这是「合法慢轮必须跑得完」的另一面；协作式停机不受影响（`RoutineRunContext.signal` 在阶段边界生效），人工停轮不必等这个界。

### 与 `gap-meta-resolveroutinewatchdog`(todo) 的关系（⛔ 不造第二套推导）
它 Touches 同一文件、要的是同一件事的两部分：①「为 meta kind 接上每轮派生的界」（本任务已完成）；②「被放弃的轮也要落下它自己的成本，使界能按实测成本校准」。②**本任务未做**（不在本任务 AC/DoD 内，也不在本任务的判据里）——留给那条任务按它自己的 AC 裁定，⛔ 不要在这里再写第二套派生式。
⚠️ 读数供它重锚参考：它的判据要求 `cost ≤ 0.6×bound` 且 `bound ≤ 4×cost`；本实现按当前生产载体给出 `bound/cost = 7,275,000 / 1,785,000 ≈ 4.08×`，**刚好越过它 4× 的上界**。那不是本实现「太宽」，而是那条判据的 4× 是个未由成本结构导出的数值阈值（硬规则 4 推论一）：声明预算 = Σ 每条判据自己的 deadline，构造上是机械相位的上界，与实测成本本来就不成固定比例。

### 其它闸（本 worktree 实跑）
- `bash scripts/test.sh --for-task gap-meta-routinewatchdogms-2 --allow-thin` ⇒ **exit 0**：scoped 静态检查全 PASS + 选中的测试 **364 pass / 0 fail**（首次跑因 `PREBUILT_DIST_MISSING` exit 3；按脚本给出的命令在本 worktree 内 build 出 `packages/*/dist`（gitignored）后转绿）。
- `registry-bare-filename-scan.ts --check` ⇒ exit 0（`none in dead set (after=15)`）。
- `anti-drift-touches-check.ts --task … --merge-target develop` ⇒ exit 0（`2 actual file(s), all within declared Touches (4 glob(s))`）。

## Signal readings（ADR-007 暗轴）

- 该轴仍暗,理由:本任务只改 `plugin/scripts/meta-driver.ts` 的看门狗派生并新增一个 `plugin/test` 判据，不新增/移动模块边界，也不新增任何跨层 import（新增的两个都指向本层既有模块 `driver-carrier-readings.ts` / `quality-gate-driver.ts`，后者本文件原本就 import）；archguard 的 package scope 只覆盖 `packages/`、本改动不在其依赖图内，L_D/L_G 的图结构不会因本改动变化。