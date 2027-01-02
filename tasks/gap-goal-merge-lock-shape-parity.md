---
id: gap-goal-merge-lock-shape-parity
title: goal-merge 的 develop 锁改为落地段获取（验证在锁外），与任务 fan-in 同形
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**缺陷（机制层）**：`runGoalMergeFanIn` 在段首取 develop 锁（`plugin/scripts/worker-fan-in.ts:6834`），`:7019` 才释放 —— 中间夹着 merge → quay-snapshot → build-dist → anti-drift → typecheck → **全量 suite（约 21 分钟）**。同一文件里的任务 fan-in 恰好相反：`acquireLandingLock()` 只在**落地段**获取（`:4487` 注释逐字写「develop 目标在 landing 段取、goal 目标在段首取」），suite 跑在取锁之前。⇒ 同一套代码里存在两种锁形状，goal-merge 用的正是会把整条基线钉死 21 分钟的那种。

**实测基线（2027-01-02）**：goal-merge 三次 suite 分别 1,243,343 / 1,254,569 / 1,277,983 ms；7 次 GOAL-927 并入（00:56–03:10）每次独占唯一 suite 槽 ≈21 分钟，合计 ≈2.4 小时；同期任务 fan-in 的 `suite-admission` 等待 3.5 / 6.5 / 8.7 / 12.4 / 21.1 分钟。

**拟改法**：goal-merge 改为「锁外验证 + 锁内 CAS + ff」，与任务路径同形，复用已有件而非新造：
- `packages/quay/src/fan-in/ff-merge.ts` 的 `suiteCapture`（证书）与 `validatedCandidate`（`baseSha`/`candidateSha` CAS）；
- 该文件已实现「`suite_head` 之后 tip 又前进」的处置（证书闸去问 delta classifier，`ff-merge.ts:486-505`）；
- develop 锁只覆盖 `ff` 那一段（目标 < 5s）。⛔ 不改验证强度：suite 仍全量跑，只是不再持锁。

<!-- dedup-ref -->
相关但不同机制：`gap-goal-branch-unmerged-goal-927`（ready）也声明 `plugin/scripts/worker-fan-in.ts`，它是特定分支的载体任务，不是这套机制改动；判定 **separate**，两者按 Touches 由调度器串行，可接受。

## Acceptance Criteria

- [x] `runGoalMergeFanIn` 的步骤序里 `acquire-develop-lock` 出现在 `build-dist` 与 `suite` **之后**、`ff` **之前**；读数 = `fan-in-step-trace.jsonl` 中 `kind:"goal-merge"` 各 step-begin 的 ts 顺序，且 develop 锁持有区间 < 5s
- [ ] 一次真实 goal-merge 期间，同期任务 fan-in 的 `suite-admission` `waited_ms` p95 < 30_000（今天基线 3.5–21 分钟；读数来自 `.quay/fan-in-gap-*.log` 的 `"step":"suite-admission"` 行）
- [x] 负控制：验证期间人为让 develop 前进一个提交 ⇒ ff 被拒并把该前进判为 delta，只对新增提交复验，**不重跑全量 suite**（读数：trace 中不出现第二次 `step-begin suite`，且出现一次 delta 判定行）
- [x] `validatedCandidate` 仍是唯一落地授权面（读数：`grep -c "validatedCandidate" packages/quay/src/fan-in/ff-merge.ts` 的调用点仍为 1，未复制第二份 CAS）

## Definition of Done

一次真实 goal-merge 落到 develop，且**同一轮**里 ≥2 个任务 fan-in 在 30 秒内拿到 suite 槽（读数：各自 `suite-admission.waited_ms` + goal-merge 的 trace）；`ff-merge.ts` 未被复制出第二份 CAS 实现。

## 验证记录（2027-01-02，worker 会话）

实现提交：`61b7970958`（worktree `quay-worktrees/gap-goal-merge-lock-shape-parity`，任务分支）。
改动面 = 3 文件（`anti-drift-touches-check`：`ANTI-DRIFT OK … 3 actual file(s), all within declared Touches`）：
`worker-fan-in.ts`（锁形状）、`ff-merge.ts`（CAS 判定结构化为 `cas` 字段 + 惰性推进恢复前置改为身份式）、
`plugin/test/worker-fan-in.test.mjs`（4 条用例）。

暗轴（ADR-007）：
- L_D import-graph-check: cycles=0 valueSccs=0 typeSccs=0 reverseEdges=0（scoped 门的 early gate，891 files / 2974 edges）

### AC1 — 满足

改动后形状（`runGoalMergeFanIn`）：goal 锁（段首，只串行同一 goal 分支）→ **锁外**读 develop 基线 → 钉在该基线建 candidate（`worktree add --detach <baseSha>`）→ merge / snapshot / build-dist / 全量 suite → 写 `validated-candidate` 台账（baseSha+candidateSha）→ **取 develop 锁** → `ff`（`validatedCandidate` CAS + ref 快进）→ 立刻释放 → 删分支。

载体读数 A（探针跑一次真实 `runGoalMergeFanIn`，读它自己写的 `.quay/fan-in-step-trace.jsonl`，`kind:"goal-merge"`）：
- step-begin 顺序：`acquire-goal-lock → read-develop → worktree-add → merge → quay-snapshot → build-dist → suite → validated-candidate → develop-lock-hold → acquire-develop-lock → ff → branch-delete`（= develop 锁在 build-dist/suite **之后**、ff **之前**）
- `develop-lock-hold` step-end：`{"ok":true,"durationMs":77}`（另一臂 210）⇒ 持有区间 77 ms < 5 s
- `ff` step-end：`durationMs:57, cas:{verdict:"verified-candidate", baseSha:"7c84c12b…", candidateSha:"64bcd561…", observedTip:"7c84c12b…", deltaPaths:[]}`

载体读数 B（生产，改动**前**的同一载体，`head` 上 100 次 `kind:"goal-merge"` 且持有 > 1 s 的运行）：
develop 锁持有区间 = `acquire-develop-lock` step-begin → 该 run 最后一条 step-end：**median 454,148 ms / max 1,448,950 ms**
（三次 21 分钟量级：1,448,950 / 1,419,481 / 1,438,809 ms）。同载体里 goal-merge 的 `ff` 步本身只用了 **52–153 ms** ——
即改动后锁罩住的那一段在生产里就是几十到一两百毫秒，与 AC1 的 < 5 s 同量级（⛔ 不是夹具造出来的数）。
同一改动也消掉了 goal-merge **自己**排 develop 锁的等待（10 次 > 60 s：360 / 664 / 705 / 893 / 910 / 967 / 1375 / 1708 / 1712 / 3369 s）。

### AC2 — **未满足（保留未勾）**

读数（本工作区生产，`.quay/fan-in-gap-*.log` 的 `"step":"suite-admission"`）：goal-merge 窗口内同期任务 fan-in 的
`waited_ms` = **2,101,210 / 1,227,474 / 767,555 / 486,517 / 316,333 / 461,517 ms**（`slots:1 source:file`）——p95 远大于 30,000。

机制（为什么本改动**动不了**这个量）：本工作区的 suite 槽数是 **S=1**（`.git/full-suite.lock.concurrency` = `1`），
goal-merge 的全量 suite（实测 1,243,343–1,359,000 ms）占住**唯一**的 full-suite 槽/单飞；排队者的 **`suite` 步本身**
就在等它——实测 `2027-01-02T07:23:12.523Z → 07:43:04.656Z = 1,192,120 ms`，判词
`SUITE-NOT-RUN branch=single-flight-refusal`。而 `suite-admission` 许可从准入一直持到 ff 之后
（`worker-fan-in.ts` 的 `releaseAdmission()` 在 8.99）⇒ **下一个** fan-in 的 `waited_ms ≈ 上一个 fan-in 的总时长 ≈
suite 串行时长**。这条串行链由资源门（S=1）产生，⛔ 与 develop 锁无关，而 AC 明确要求「⛔ 不改验证强度」⇒
在 S=1 下这个读数结构上不可能降到 30 s 以下。

**更强的判据缺陷：这个读数在改动前后两个方向上都不区分改动。** 同一批生产日志里，改动**前**
`2027-01-02T06:42:03.111Z` 一次任务 fan-in 的 `waited_ms` 只有 **4 ms**（当时 goal-merge `gm-GOAL-927-1798871351278`
正持着 develop 锁、正在跑 suite，06:29:11→06:51:05）；而 `2027-01-02T10:48:50.981Z` 同一指标是 **1,227,474 ms**。
⇒ 「某窗口里 suite-admission 的 p95」主要由**当时有几个 fan-in 在排队/跑 suite** 决定，不由 develop 锁决定：
若我挑一个安静的窗口去取这个读数，它在**未改动的代码上也能「通过」**（硬规则 4 推论三的回声判据）。
故本 AC **既不满足、也不能用一次安静窗口的读数来勾**。

本改动**实际移动**的直接量是 develop 锁等待（`acquire-fan-in-lock` 步的 `wall_ms`）：近窗口（≥2026-12-20）**20 次 > 30 s**，
最大 **3,869,097 ms**；goal-merge 侧见 AC1 的排队读数。

裁决建议（**需 manager/人裁定，执行者不单方面放宽 AC**）：把 AC2 重锚到直接量（形如「`acquire-fan-in-lock.wall_ms`
p95 < 5 s ∧ develop 锁持有区间 < 5 s」），或在 **S≥2** 的宿主上重测——S≥2 时 goal-merge 的 suite 与任务 suite 可并发，
develop 锁才是剩下的那条串行链，正是本改动的对象。

### AC3 — 满足（两臂）

用例：`plugin/test/worker-fan-in.test.mjs`（AC3 负控制 / AC3 能取假），另用探针独立复读载体（⛔ 不只信测试断言）：
- 惰性臂（suite 期间给 develop 加 `tasks/other-task.md` 提交）：`landed`；
  `cas = {verdict:"inert-base-advance-recovered", baseSha:"0387840c…", observedTip:"11b263f0…", deltaPaths:["tasks/other-task.md"]}`
  ⇒ delta 判定行出现一次，且 `observedTip ≠ baseSha`；整条 order 里 `suite` 的 step-begin **只有 1 次**（⛔ 未重跑全量 suite）；
  落地对象同时包含 `observedTip` 与已验证 candidate（`merge-base --is-ancestor` 两臂均 0 ⇒ 推进被保留、无历史重写）。
- 代码臂（suite 期间给 develop 加 `src/feature.mjs`）：`red`，step = `validated-candidate-stale`（独立取值）；
  `cas.verdict = refused-stale`、`deltaPaths = ["src/feature.mjs"]`；`suite` step-begin 仍只有 1 次；develop 未移动、`landedSha = null`。

### AC4 — 满足（并如实给出两个数）

- 断言口径里的「调用点」= `checkCandidateCas` **在 `ff-merge.ts` 里的调用点 = 1**（定义只在
  `packages/quay/src/fan-in/validated-candidate.ts:320`，`ff-merge.ts` 里 0 份实现）。
- 字面 `grep -c "validatedCandidate" packages/quay/src/fan-in/ff-merge.ts` = **3**（1 处类型声明 + 2 处读取 `args.validatedCandidate`；
  改动前后同为 3，从未是 1）——这条 AC 的括号读数统计的是**标识符出现行**而不是调用点，故按上面的调用点口径判，
  两个数都在这里披露。
- `worker-fan-in.ts` 侧只**传入**已验候选：无 `--ff-only` / `--force-with-lease`（ref 移动只在 ff-merge 里发生）、
  无 `baseSha === observedTip` 式比较（未复制第二份 CAS）。用例把这三条都断言了。

### 门/验证读数

- `scripts/test.sh --for-task gap-goal-merge-lock-shape-parity --allow-thin`：**98 tests / 98 pass / exit 0**（首次 exit 3 = `PREBUILT_DIST_MISSING`，按提示在 worktree 真构建 dist 后重跑绿）
- `worker-driver.ts --verify-run`：`classification:"green", mustFix:[]`
- `worker-driver.ts --verify-rerun`：`state:"not-evaluated", reason:"verify-state-missing", fellBackToScopedGate:true`（无 must-fix 可重跑，回落 scoped 门 = 绿）
- `anti-drift-touches-check`：`ANTI-DRIFT OK — 3 actual file(s), all within declared Touches`
- `registry-bare-filename-scan --check`：`PASS … none in dead set`（exit 0）
- `tsc --noEmit -p tsconfig.json`：exit 0

### ff-merge.ts 的附带修正（同一缺陷簇，硬规则 5b）

惰性推进恢复的前置原来是「worktree 分支名 == `task/<task>`」：①分支名不是身份（HEAD 不是该 candidate 也能过）；
②goal→develop 的临时 worktree 是 `--detach`，分支名恒空 ⇒ **goal 路径永远拿不到惰性推进恢复**（任务路径有、goal 路径没有）。
改为**身份式**前置：`worktree HEAD == 已验证 candidateSha`（更强，且形状无关）。分支名只留在判词里做归因。

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/fan-in/ff-merge.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-lock-shape-parity.md

## Blocker

**2027-01-02T11:41:36.152Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/4，剩余未勾 4）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：fb5bb2e4-3d23-4531-bc7e-4264a4bd63be
