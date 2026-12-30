---
id: gap-develop-baseline-fix-20261229t2303z
title: develop 基线连续 2 次非 clean（63 分钟，not-evaluated）—— 修基线，别让 baseline-red-exempt
  继续照常落地
status: ready
labels:
  - gap
  - priority:p1
parent: null
children: []
extra:
  kind: develop-red-priority
  develop: d50178740be25151f530f5fb3a69ebb27fc36a0a
  nonCleanSince: 2026-12-29T23:03:44.000Z
  consecutiveNonClean: 2
  ageMinutes: 63
  state: not-evaluated
---
## Finding
develop 基线已经连续 **2** 次求值非 clean（起点 `2026-12-29T23:03:44.000Z`，年龄 63 分钟；state=not-evaluated (no-observation-on-green-round: no-observation-on-green-round)）。
阈值 `consecutiveNonClean >= 3` 或 `ageMinutes >= 60` 已越线（命中：ageMinutes）。
这份记录由 `worker-driver.ts --mechanical-fan-in` 在写入 `.quay/develop-red-set.json` 时机械产生 —— 同一个机制此前会在 develop 自己红着的时候**照常**以 baseline-red-exempt 落地其它任务，而没有任何优先修信号（`gap-develop-red-set-no-priority-signal` 的 4 小时窗口）。

当前记录的 develop 红文件（develop=d50178740be25151f530f5fb3a69ebb27fc36a0a，evaluatedAt=2026-12-30T00:07:38.000Z）：
- `packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs::RATCHET 2 — every extracted sub-surface module is < 400 lines` (files: packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs; firstSeen 2026-12-29T23:43:51.201Z)

## Requested action
修掉 develop 基线：要么让上面列出的红测试在 develop 上变绿（改代码 / 改成正确断言），要么修好基线评估本身（`not-evaluated` 的成因见上方）。修好之后的下一次真实求值会把 `.quay/develop-red-set.json` 写成`state: "clean"` 且 `consecutiveNonClean: 0`，本优先信号随之消失。
⛔ 不要为同一连续段再立第二条任务：载体在 `prioritySignal.taskId` 里记住这一条，重复的轮次只会写 `already-filed`。

## Touches
- tasks/gap-develop-baseline-fix-20261229t2303z.md
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/test/develop-red-set.test.mjs

## AC（draft）
- [x] `node --test <上面列出的红文件>` 在 develop 上全绿（待本任务）
- [ ] `.quay/develop-red-set.json` 的下一次真实求值写出 `state: "clean"` 且 `consecutiveNonClean: 0`（待外部）

## DoD（draft）
- [ ] 真实落地：上面那次真实求值发生在修复提交之后，且本任务的优先信号不再越线（待外部）

## Evidence

### 1. 被点名的红测试在 develop 上全绿（AC1 已勾）
`node --test packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs`
⇒ tests 6 / pass 6 / fail 0（含 `RATCHET 2 — every extracted sub-surface module is < 400 lines` ✔）。
测的确实是 **develop 的代码**而不是本任务树：`git diff --stat develop -- packages/` 为空（本任务只改 plugin/）。
模块行数（develop 与红记录时刻的 d50178740 相同）：types 255 / ledger 188 / criterion-address 137 / reads 252 / checks 296 / rotation 309 / sweep 366 —— 全部 < 400。

### 2. 那条红来自**另一条线**（负控制：同一个测试文件、它在 goal 分支的树上）
`git archive aff833bbf4ac` 的 `packages/quay/src/core` + 该测试文件 → 跑同一个测试文件 ⇒ `fail 2`，
`AssertionError: modules over the 400-line target: [{"m":"goal-store-types.ts","n":455},{"m":"goal-store-sweep.ts","n":408}]`。
`git merge-base --is-ancestor aff833bbf4ac develop` ⇒ **NO**；`git branch --contains aff833bbf4ac` ⇒ 只有 `goal/GOAL-927`（其 tip 的提交信息就是 `翻 gap-ac1064-… done（driver 机械 fan-in）`，即写入这条红的那个任务）。

### 3. 机制缺陷（为什么它成了「develop 红」且永远删不掉）
- A/B 的基线树 = `git worktree add --detach <dir> mergeTarget`；goal 任务的 `mergeTarget` = `goal/<GOAL-ID>`（`resolveTaskMergeTarget`）。旧写侧把那一轮的 `HEAD`/`rev-parse mergeTarget` **无条件**记成「develop」⇒ `.quay/fan-in-step-trace.jsonl` 里 2026-12-29T22:54:51Z 与 23:43:51Z 两轮 `develop-red-set` 事件都写 `develop: aff833bbf4ac`（绿轮同理：`developSha = rev-parse mergeTarget`）。
- `aff833bbf4ac` 不在 develop 的祖先链上 ⇒ 移除判据里的 `developAdvanced` **结构上永远为假** ⇒ 「红消失」在这条 key 上不可达 ⇒ 年龄无限增长 ⇒ 60 分钟阈值越线（载体 `triggeredBy:["ageMinutes"]`）⇒ 立了本任务。

### 4. 修法（三处，均有直接单测）
- `DevelopRedObservation.baseRef` / `DevelopRedSet.baseRef`：载体记下基线树**起自哪个 ref**；旧载体缺字段 ⇒ `null` = 出处未知（⛔ 不猜成 develop）；present-but-unusable ⇒ 整份载体不可读（`bad-baseRef`）。
- 写侧门 `developRedCarrierApplicability`（worker-driver）：基线树不是 develop ⇒ 这一轮**不写**载体并留具名 reason（既不把外线 SHA 记成 develop，也不再让绿轮给外线快照加年龄）。
- 移除判据加 `foreignBase`：旧快照出处不是 develop 且本轮不是后代关系 ⇒ 外线的红在「本轮真的在 develop 树上重跑过且通过」时可删；**回卷 / 基线陈旧（出处是 develop）仍不删**。
读数：`node --test plugin/test/develop-red-set.test.mjs` ⇒ tests 49 / pass 49 / fail 0（新增 5 条：baseRef 落盘与前向沿用 · 坏 baseRef 不可读 · 外线红可删 · 两条负控制（develop 未前进保留 / 外线红未重跑保留）· 写侧门）。

### 5. AC2 仍未勾（待外部，机制上不可由本任务自证）
写侧**唯一**入口是 `--mechanical-fan-in`，而 develop 红集只在**红轮**进 A/B（绿轮结构上没有观测源 —— 这是刻意的三态语义，本轮不改）。修复后下一次「基线树是 develop 的红轮」会：把载体点名的文件并入重跑清单 → 在 develop 树上通过 → `foreignBase` 成立 → `reds` 清空 ⇒ `state:"clean"` ∧ `consecutiveNonClean:0`。
复核命令（只读）：`node --experimental-strip-types plugin/scripts/worker-driver.ts --develop-red-reading --root .`
落地期间的绿轮会把载体写成 `not-evaluated`（reds 沿用、年龄照实增长）——这是**已知且正确**的三态，不是回归；`prioritySignal.taskId` 已记住本任务 ⇒ 同一连续段不会重复立案。

### 6. ADR-007 暗轴记录
该轴仍暗,理由:改动只落在既有 worker-driver→worker-fan-in 单向边上（数据形状 + 一处写入门），未新增或删除任何跨包依赖边，本次未跑 archguard，故不给 L_D/L_G 数字。

### 7. 上一轮 suite 红的真实成因（⛔ 不是本任务的代码；本轮重跑前已逐条核过）

- 正本读数：`.quay/fan-in-gap-develop-baseline-fix-20261229t2303z-wk-prod-anchor.log` 的 `step-end suite-end` 是
  `exit:null / ok:false / reason:"silence watchdog killed the suite (no output ≥ silence timeout)" / wall_ms=1377371`
  （≈23 min）。⇒ 驱动回报的 `✖ DoD … (312ms)` 只是日志里**最后一条 ✖ 行**，不是红因（⛔ 别把它当根因去改那个测试）。
- 缺口形状（可数，不是推断）：计划 `files=818`（`suite-planned-manifest-…json`），实际 `__PERFILE__` 只有 **811** 条。
  缺的 7 个 = `driver-anchor-stop.test.mjs`（body 面）+ 6 个 heavy 尾段文件；日志自报
  `scheduler: heavy=6≤1 (declared bucket; runs in the tail, alone)`，而 heavy 尾段的启动闸是「body 全部 drain」
  ⇒ **一个 body 文件不退出，那 6 个 heavy 文件就一个也不会启动** ⇒ 这正是 15 分钟静默的形状。
- 那条 ✖ 本机不可复现（8 次绿）：`node --test plugin/test/driver-anchor-stop.test.mjs` 单跑 13/13 绿；6 路并发 6×13/13 绿；
  与另外 6 个文件同波次 311/311 绿。**注入同位置失败**复现出同形短失败（316ms，对齐现场的 312ms）且文件
  **正常退出**（exit 1，24.8s）⇒「一个测试红」本身不产生静默（负控制成立）。
- 机制缺口（**本任务 Touches 外，未改**，留给 manager 立案）：`plugin/scripts/suite-scheduler.ts` 的 `driveFile`
  只等 `run()` 的 `end` 事件、**没有 per-file 超时**；而测试进程只要还持有一个未退出的子进程（`spawn(..., stdio:"pipe")`）
  就不退出 ⇒ 整个 suite 只能等外层 silence watchdog 收尸。本轮 15 分钟静默 = 该缺口的一次现场。

## Blocker

**2026-12-30T00:55:57.677Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: ✖ DoD — 下一个 anchor 启动时把上一个 anchor 的 unrecorded-exit 报出来（⛔ 不是只给夹具看） (312.831086ms)
- run_id：wk-prod-anchor
- session_id：952d9772-ab40-4967-86b3-628f724dea4e
