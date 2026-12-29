---
id: gap-goal-outcome-disposition-tied-to-routine-cadence
title: goal-outcome-disposition 只在 refresh 例程被「调用」时才落盘：绕过例程的载体发布（拷入 canonical /
  直接跑 producer）让 AC-988 最多红 2 小时
status: ready
labels:
  - gap
  - defect
  - throughput
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-988
---
## Finding

**本轮读数（2026-12-29T02:26:49Z，主检出 `/data/home/yale/work/quay`，分支 `author`）**：AC-988 判据 exit 1，stderr 逐字：

```
no goal-outcome-disposition record carries verdict not-achieved for GOAL-918 at/after the carrier window end 2026-12-29T01:56:28.429Z: the carrier records a goal-level conclusion that no mechanism consumes
```

同一时刻的三条读数（各自可复算）：

1. **载体本身是合格的**：`.quay/throughput-ab.json` 的 `candidate.windowEnd=2026-12-29T01:56:28.429Z`、`generatedAt=2026-12-29T01:57:02.003Z`、`producerBinding.producerSha=0b9d0143580343b52aed358a8519b751f78bfc1d`，与主检出 `git hash-object plugin/scripts/throughput-ab.ts` **逐字相等** ⇒ 这一份载体带着已评估的 `goalOutcome.verdict=not-achieved`，身份臂不红。
2. **载体窗口终点之后的 32 个 quality 轮里，处置记录 0 条**：`.quay/quality-round.jsonl` 中 `ts >= 2026-12-29T01:56:28.429Z` 的记录共 32 条（`pid=2563257`，`01:56:40Z`→`02:26:49Z`，≈1 轮/分钟），其中带 `goal-outcome-disposition` Fact 的 **0** 条、带 `throughput-ab-refresh` Fact 的 **0** 条、带任何 Fact 的仅 5 条。
3. **下一次「有人会处置」的时刻在 2 小时后**：`.quay/routine-last-run.json` 的 `throughput-ab-refresh` 末次 attempt = `2026-12-29T00:50:20.178Z`，`DEFAULT_INTERVAL_MINUTES = 120`（`plugin/scripts/throughput-ab-refresh-routine.ts:264`）⇒ 例程下一次被调用 ≈ `02:50Z`，而观测时刻是 `02:26Z`。

**根因：处置记录的发射拴在 refresh 例程的【调用】上，而载体的【写入】不止例程一条路径。**

- 例程内部的时序是对的，且已被实测证明：最近一次 `action:"refreshed"` 的轮（记录 `ts=2026-12-29T00:51:29.777Z`）在其 promote 之后重读载体，产出的 disposition `carrierWindowEnd=2026-12-29T00:50:20.671Z` ⇒ `ts >= windowEnd` 成立。全历史 353 条 disposition，`记录 ts >= 自身 carrierWindowEnd` **353/353**（`plugin/scripts/quality-round.jsonl` 全量扫过）——所以缺陷**不是**「记录晚于它描述的窗口」，而是「**新的窗口落地后没有任何记录**」。
- 但发射点是 `buildThroughputAbRefreshRoutine` 的 `run()` 返回值：`[roundFact, buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root))]`（`plugin/scripts/throughput-ab-refresh-routine.ts:1790` 附近）。**例程不被调用 ⇒ 一条都不发**。steady state 下例程 120 分钟才被调用一次（实测：`12-28T18/20/22`、`12-29T00` 每个两小时段仅 2 条记录、中间小时 0 条；`12-29T01` 那段 56 条是被 `forceDue` 连续触发的调试窗，`forceDueRoutines:["throughput-ab-refresh"]` 28 轮）。
- 而在这 2 小时里载体**确实会被换掉**，且这两条路径都不是例程：
  - ① **把别处产出的载体拷进 canonical 路径**：本轮 `01:26:57Z` 的载体来自 in-flight 任务 `gap-goal-outcome-not-achieved-disposition-budget` 的 worktree（写入侧已由 `gap-goal918-canonical-carrier-install-guard`/AC-977 立案）；
  - ② **直接跑 producer**：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root <主检出> --out <主检出>/.quay/throughput-ab.json`——本轮 `generatedAt=01:57:02.003Z` 且 `producerSha` 与盘上 producer 相等，正是这样跑出来的；而这**逐字就是** in-flight 任务 `gap-goal918-producer-binding-root-divergence`（AC-982）§修法1 给出的恢复步骤。

⇒ AC-988 要的不是「例程跑到时会补记」，而是**载体一旦带着已评估 verdict 落地，就必须随即有一条处置记录**。处置能力因此必须挂在**载体已经比上一条处置记录更新**这个事实上，⛔ 不能挂在例程的 2 小时节拍上。机制现在把「读载体」当成例程的副产品，于是**别人写进来的载体没有任何人处置**——这正是 AC-988 自己的 expect 点名的那句「the verdict is written and re-used only as a re-measure clock, never acted on」，只是它现在发生在**例程节拍之外**。

**为什么前两次修法没守住**（`grep -l '^goal_ac: AC-988' tasks/*.md` ⇒ 2 条，状态均 `done`、在飞 0）：

- `gap-meta-goal-outcome-disposition`（done）做的是「例程每次 enabled 调用在既有轮读数之外再交出一条 disposition Fact」——它假设载体的唯一写者是例程，于是覆盖的面就是「例程被调用的那些轮」。
- `gap-goal-outcome-disposition-lags-carrier-promotion`（done）做的是「把这条 Fact 从轮末统一落盘改成 promote 后重读载体并即时落盘」——它消掉的是**同一次例程调用内** promote→落盘 的滞后，仍然以「例程被调用」为前提。
- 两次都修在例程内部；本轮的红发生在**例程根本没被调用的 32 个轮**里。这不是判据变严，是覆盖面少了一条发布路径。

<!-- dedup-ref -->
去重与粒度（`quay:quay-file-task` 步骤 2/2a/2b）：`^goal_ac: AC-988` 仅命中上面两条 `done` 任务、在飞 0 ⇒ 不构成重复，`done` 在此是「上次修法没守住」的证据，故立新条。`task-granularity-advice.ts --touches plugin/scripts/quality-gate-driver.ts --touches plugin/scripts/throughput-ab-refresh-routine.ts --json` 的 `peers[]` = `gap-goal-outcome-not-achieved-disposition-budget`（`ready`，AC-1100），**决定：分开立案**——它判的是载体里 `goalOutcome.dispositionBudget` 这个**字段**是否被发布/消费，本任务判的是处置记录的**发射时机**（轮 do-or-not 对账 vs 例程 120 分钟节拍），验收互不覆盖，且它已 `ready` 即将派发，⛔ 不把本机制塞进它的范围。`mentions[]` 的 `gap-goal918-canonical-carrier-install-guard`（`ready`，AC-977）只在正文里提到该文件，不是 Touches 重叠。

## Acceptance Criteria

- [x] 新增测试臂证明「载体在**例程未被调用**的轮之间被换掉之后，同一个 driver 进程的**下一轮**内**已经**存在处置记录」，两种形状都覆盖：①把别处产出的载体拷到 canonical 路径；②直接跑 `throughput-ab.ts --root <root> --out <root>/.quay/throughput-ab.json`。断言：`.quay/quality-round.jsonl`（或 `.quay/goal-round.jsonl`）里存在 `facts[].name==='goal-outcome-disposition'`、`value.goal` 与 `value.verdict` **逐字**取自该新载体、且该记录 `ts >= 新载体 candidate.windowEnd` 的行；对该 fixture 直接跑 AC-988 判据 ⇒ exit 0。负控制：把新增的逐轮对账关掉（恢复「只有例程发射」）⇒ 同一 fixture 上 AC-988 判据 exit 1。命令：`node --no-warnings --experimental-strip-types --test plugin/test/goal-outcome-disposition-consumer.test.mjs` ⇒ exit 0
- [x] 逐轮对账必须是**便宜且不新增写者**的，且这一点本身有产物：测试臂断言对账轮 spawn 的 `throughput-ab.ts` 子进程数 = 0、`.quay/throughput-ab.json` 的字节与 mtime 在对账前后**不变**；`git diff --stat` 不新增 `plugin/scripts/*.ts` 文件（例程仍是载体的唯一写者）；⛔ 不改写 AC-988 / AC-977 / AC-982 的判据文本。命令：`node --no-warnings --experimental-strip-types --test plugin/test/quality-gate-driver-force-due.test.mjs` ⇒ exit 0
- [x] 既有语义不被破坏：六种具名拒绝态（`no-carrier` / `carrier-unreadable` / `foreign-schema` / `no-goal-outcome` / `not-evaluated` / `unreadable-verdict`）各自仍产各自具名值（⛔ 不与 `recorded` 同形），`loop.throughput_ab_refresh.enabled:false` 仍**零** disposition；实现复用既有导出（`readThroughputAbCarrier` + `buildGoalOutcomeDispositionFact` / `GOAL_OUTCOME_DISPOSITION_FACT`），⛔ 不新增第二个处置词汇表或第二个 builder
- [ ] 生产读数：在 `author` 引起的机制落地之后，**在例程未运行的任一时刻**（例如距上次 `throughput-ab-refresh` attempt 不足 120 分钟）于主检出 `/data/home/yale/work/quay` 实跑 AC-988 判据 ⇒ exit 0，且命中记录的 `ts` 与该载体 `candidate.windowEnd` 之差 ≤ 一个轮周期（实测 ≈60s）。该读数只能在本任务合入之后取得，执行者结构上取不到 ⇒ 保留未勾并交 fan-in 判 `pass-external`（待外部）

## Definition of Done

- [ ] 上面四条判据实跑通过，且判据本身能取假：把逐轮对账改坏（恢复只有例程发射）⇒ 同一 fixture 上 AC-988 判据 exit 1、新臂红，证明新臂不是恒真 —— AC1–AC3 已实跑通过、取假臂已实测为红；其「四条全部」依赖 AC4 的生产读数，该读数只能在本任务合入后取得（待外部）
- [x] 结论若为「已有机制在管、只是覆盖不全」，则修那个机制，⛔ 不新建并行机制：处置记录仍由 `plugin/scripts/throughput-ab-refresh-routine.ts` 的 `buildGoalOutcomeDispositionFact` 唯一产出，新增的只是**轮装配处补一次「载体比末条 disposition 新 ⇒ 现在就处置」的对账**，零新增脚本、零新增例程、零新增载体写者
- [x] `## Touches` 里列出的每个文件都真的出现在 diff 里（含测试文件与任务自touch）；判据文本未被放宽（`git diff` 里 AC-988 的 harness 逐字不变）
- [x] 落痕：把「本轮红的两条发布路径（拷入 canonical / 直接跑 producer）各自在修复后被逐轮对账覆盖」的实测读数写进本任务 Evidence，并给出 `ts - windowEnd` 的实际差值

## Evidence

**AC1 — `node --no-warnings --experimental-strip-types --test plugin/test/goal-outcome-disposition-consumer.test.mjs` ⇒ 11/11 pass, exit 0。**
两条新臂都把刷新例程留在**例程表里但不在 due 上**（`.quay/routine-last-run.json` 里 60s 前刚写过 attempt ⇒ 间隔未到），并断言该轮**没有** `throughput-ab-refresh` Fact、生产者 spawn 0 次 ⇒ 新窗口的处置记录只可能来自逐轮对账。

- **形状①（把别处产出的载体拷进 canonical 路径）**：`routine="carrier-disposition-reconcile"` 的即时记录 `ts=2026-12-29T02:43:48.427Z`，新载体 `candidate.windowEnd=2026-12-29T02:43:18.413Z` ⇒ **`ts − windowEnd = 30.014s`**（≤ 一个轮周期；该差值主要来自 fixture 里载体窗口本身已结束 30s，对账在**同一轮**内完成），`disposition=recorded` / `goal=GOAL-918` / `verdict=continue` 逐字取自拷入的那份载体。
- **形状②（直接跑 producer）**：`ts=2026-12-29T02:43:49.716Z`，载体 `candidate.windowEnd=2026-12-29T02:43:49.634Z`（由 `plugin/scripts/throughput-ab.ts --root <fixture> --out <fixture>/.quay/throughput-ab.json` 写出，`evaluated:true` + `goalOutcome.evaluated:true`）⇒ **`ts − windowEnd = 82ms`**，`verdict=not-achieved` 逐字取自该载体。
- 两臂都对 fixture 直接跑 AC-988 判据（从 tracked `goals/AC-988-*.md` 解码，⛔ 不抄判据）⇒ **exit 0**；负控制（`reconcileCarrierDisposition:false`，≡ 恢复「只有例程发射」）⇒ 同一 fixture 上判据 **exit 1**，stderr `no goal-outcome-disposition record carries verdict continue`。
- 同一文件既有臂 (a)–(g) 全部保持绿。

**AC2 — `node --no-warnings --experimental-strip-types --test plugin/test/quality-gate-driver-force-due.test.mjs` ⇒ 6/6 pass, exit 0。**
新臂 `AC(2) 逐轮对账…`：对账轮的 `spawn.log` **0 行**（该轮例程也未因间隔未到被调用 ⇒ 任何 spawn 都只可能归因于对账）、载体**字节** `deepEqual` 不变、`mtimeNs` **不变**；对账产出的 Fact 与 `buildGoalOutcomeDispositionFact(root, readThroughputAbCarrier(root))` **deepEqual**（同一 builder、同一 reader）。`git diff --stat`（本任务两提交）= `plugin/scripts/quality-gate-driver.ts` (+72/−2) 与 `plugin/scripts/throughput-ab-refresh-routine.ts` (+173/−2)，**零新增** `plugin/scripts/*.ts`；`git diff --name-only -- goals/` 为空 ⇒ AC-988 / AC-977 / AC-982 的判据文本逐字未动。

**AC3** — `node --no-warnings --experimental-strip-types --test plugin/test/ac979-carrier-measurement-witness.test.mjs` ⇒ 12/12 pass：六种具名拒绝态各自具名（⛔ 不与 `recorded` 同形）、`enabled:false` 零 disposition、`AC-988's own criterion` 臂正反两向都可取假。实现对既有导出的复用见 `reconcileGoalOutcomeDisposition`（只 import `readThroughputAbCarrier` / `buildGoalOutcomeDispositionFact` / `GOAL_OUTCOME_DISPOSITION_FACT`，⛔ 无第二个 builder、无第二个词表）。

**AC4（待外部）** — 机制落点在 `plugin/scripts/quality-gate-driver.ts` 的轮装配处（`reconcileCarrierDisposition` 由 quality 的 main 以 `throughputAbRefresh.enabled` 打开），生产读数只能在本任务合入 `develop`、quality driver 重启之后取得；执行者结构上取不到，按 AC4 自己的要求保留未勾交 fan-in 判 `pass-external`。

## Dark axis (ADR-007)

该轴仍暗,理由：本修法只在既有 quality 轮装配里增加一次**纯 fs 对账**（读一次载体 + 扫 `.quay/quality-round.jsonl` 尾部最后一条 disposition），复用 `throughput-ab-refresh-routine.ts` 既有的 `readThroughputAbCarrier` / `buildGoalOutcomeDispositionFact` / `GOAL_OUTCOME_DISPOSITION_FACT`，不新增模块、不新增依赖边、不改变载体的唯一写者；L_D/L_G 的结构读数（依赖环、god-package、重复抽象）不因本 diff 改变，故无可归因的增量读数。若实现者最终选择把发射下沉到 producer 的写路径（新增依赖边），则必须改写本段并给出那条新边的读数。

## Touches

- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/throughput-ab-refresh-routine.ts`
- `plugin/test/goal-outcome-disposition-consumer.test.mjs`
- `plugin/test/quality-gate-driver-force-due.test.mjs`
- `tasks/gap-goal-outcome-disposition-tied-to-routine-cadence.md`
