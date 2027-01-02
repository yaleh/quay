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
- [x] develop 落地锁不覆盖 build、suite 或资源排队：在隔离真实 Git 仓中运行生产 `runGoalMergeFanIn`，用可控屏障分别停在 build/suite/等待资源阶段；独立并发写入者必须在屏障尚未放行时取得同一 develop 落地锁并合法推进 develop。放行后，原候选必须由既有 `validatedCandidate`/CAS 路径拒绝陈旧代码基线，或仅按既有惰性增量规则安全恢复；不得覆盖并发提交。读数须逐臂给出 goal/task/runId、锁路径、acquire/release、屏障事件、baseSha/observedTip/candidateSha/landedSha 与祖先检查；锁等待和 suite-admission 等待分列，未知值单列 not-evaluated，不以固定 suite 等待阈值判移锁通过。
- [x] 负控制：验证期间人为让 develop 前进一个提交 ⇒ ff 被拒并把该前进判为 delta，只对新增提交复验，**不重跑全量 suite**（读数：trace 中不出现第二次 `step-begin suite`，且出现一次 delta 判定行）
- [x] `validatedCandidate` 仍是唯一落地授权面（读数：`grep -c "validatedCandidate" packages/quay/src/fan-in/ff-merge.ts` 的调用点仍为 1，未复制第二份 CAS）

## Definition of Done

生产调用链的真实隔离 Git 集成正负臂均已执行并可复核：验证/资源排队在 develop 落地锁外；另一写入者能在验证屏障内取得同一锁并推进基线；非惰性推进使旧候选安全拒绝，既有合法惰性恢复保留双方提交；最终 ref 更新仍复用唯一 `ff-merge.ts` CAS。源码/测试按既有 fan-in 流程验证、集成，完成由独立落地结果判定，不能以本任务必须先落 develop 才能得到的观察作为自身落地前置。suite 仍全量，资源并发配置不变，suite-admission 等待仅记录、不作为移锁效果。不得以夹具通过冒充本仓生产已运行；本仓后续 goal-merge 的锁区间与 CAS 读数另记跟踪观察，不得无证宣称完成。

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

### AC2 — **未满足（保留未勾）** —— ⚠️ 此小节是【旧 AC2】的读数，已被 2027-01-03 人的裁定重锚，不再是现行验收项（新 AC2 的读数见文末「AC2 验证记录（2027-01-03）」）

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

## 人的裁定（2027-01-03：AC2/DoD 修正与恢复授权）

用户逐字授权：「同意首选：先批准第 1 条 AC/DoD 修正，再恢复锁形状任务。」

本次只重锚 AC2 与 DoD：旧要求把 develop 锁的写入串行化与 S=1 的 suite 资源队列混为一谈；移走 develop 锁不消除全量 suite 自身的排队。suite 等待保留为独立观察，不能靠挑安静窗口或增加并发来声称移锁通过。

旧 AC2 原文（归档，不再是现行验收项）：

> 一次真实 goal-merge 期间，同期任务 fan-in 的 `suite-admission` `waited_ms` p95 < 30_000（今天基线 3.5–21 分钟；读数来自 `.quay/fan-in-gap-*.log` 的 `"step":"suite-admission"` 行）

旧 DoD 原文（归档，不再是现行验收项）：

> 一次真实 goal-merge 落到 develop，且**同一轮**里 ≥2 个任务 fan-in 在 30 秒内拿到 suite 槽（读数：各自 `suite-admission.waited_ms` + goal-merge 的 trace）；`ff-merge.ts` 未被复制出第二份 CAS 实现。

既有验证记录与末尾 Blocker 原样保留为历史：旧读数不证明新 AC2 已通过，旧「checked 0/4」也不是当前复选框状态。AC1/AC3/AC4 原文及勾选状态均未改；新 AC2 保持未勾，不新增勾选，不授权写 done。

续做要求：先重新读取当前 canonical 任务，按既有流程同步到该任务既有 worktree，复用任务分支实现 `61b7970958`；重新验证新 AC2 及 DoD，不照抄历史勾选，不启动第二套 worker。本次只修订任务体并授权恢复，产品验证、实现及落地交给既有 driver/worker；本仓后续生产观察单独记录，缺读数不得宣称已完成。

## AC2 验证记录（2027-01-03，worker 续做）

**本轮不改进生产代码**：被测形状就是 `61b7970958`（锁仍在落地段）。本轮补的是 AC2 的验证载体
（`plugin/test/worker-fan-in.test.mjs`，commit `84dc372b7c`，三臂 + 一条能取假注入）与下面这份读数。
suite 仍全量、资源并发配置未动（本轮零生产改动即为此）。

### 三臂的形状（三臂都跑**生产** `runGoalMergeFanIn`，跑在真实隔离 Git 仓里）

| 臂 | 停在哪一步 | 屏障是什么（都是生产机件在路径上） |
|---|---|---|
| build | `build-dist` | 生产 `ensurePrebuiltDist` 真的 spawn 夹具里的 `packages/quay/scripts/build-dist.mjs`（屏障就长在被 spawn 的那个文件里） |
| suite | `suite` | 注入的 suite 命令就是屏障；生产 `mechSh(suiteResolution.argv)` 照常把它当全量 suite 跑 |
| resource | `suite` 子进程里的资源排队 | **生产** `acquireSuiteAdmissionPermit`（任务 fan-in `:5034` 的同一个原语、同一 S 解析、同一 `<base>.admission.N` 槽族）；用例先用 `flock` 从外部持住唯一槽 ⇒ 这次并入真的在排队 |

「独立并发写入者」= **另一个 Node 进程**（不是被测进程的线程/连接）：生产 `acquireFanInLock`（同一把
`<git-common-dir>/fan-in.lock`）+ 生产 `ffMerge` 的 `validatedCandidate` CAS 落地 develop。

### 逐臂读数（取自 scoped 门 `scripts/test.sh --for-task … --allow-thin` 的那次运行）

主判据是**载体里的文件序**，⛔ 不是时长阈值：`.quay/fan-in-lock-events.jsonl` 是追加文件，写入者与原并入的
acquire/release 同处一个载体 ⇒ `writerAcquire < writerRelease < runAcquire` 是精确先后（三臂均为 1 < 2 < 3）。

**build 臂（代码推进 ⇒ 拒绝）**
- goal=`GOAL-901` runId=`gm-ac2-build`；writer task=`TT-WRITER-build` runId=`writer-build-1798911835849`
- 锁路径 `<fixture>/.git/fan-in.lock`；acquire/release 文件序 `writer 1 → writer 2 → run 3`
- 屏障事件：blocked `17:43:55.643Z` → unblocked `17:43:57.150Z`（held 1,507 ms，写入者整段落地在期内）
- baseSha=`571c4de2…` candidateSha=`2a7f2cd6…` observedTip=`7ffe7e95…` landedSha=`null`
- `verdict=refused-stale`，`deltaPaths=["src/writer-advance.mjs"]`；develop 仍停在写入者的 `7ffe7e95…`（⛔ 未被覆盖）
- 锁等待：并入侧 develop 锁 `13 ms`、写入者取同一把锁 `9 ms`；持有区间 `112 ms`
- suite-admission 等待：**not-evaluated**（本臂由可控屏障按住，不经槽准入 —— ⛔ 不填 0 冒充已测）

**suite 臂（bookkeeping 推进 ⇒ 既有惰性恢复）**
- runId=`gm-ac2-suite`；writer `TT-WRITER-suite` / `writer-suite-1798911837645`；文件序 1 → 2 → 3
- 屏障：blocked `17:43:57Z` → unblocked `17:43:58Z`（held 1,469 ms）
- baseSha=`f3ec81c3…` candidateSha=`1b9fad5f…` observedTip=`7da7bb18…` landedSha=`14ecc6a2…`
- `verdict=inert-base-advance-recovered`，`deltaPaths=["tasks/WRITER.md"]`
- 祖先检查：写入者落地 `7da7bb18…` 与已验证候选 `1b9fad5f…` 均为 `14ecc6a2…` 的祖先（`merge-base --is-ancestor` 两臂 exit 0）
  ⇒ 双方提交都在，且 `landedSha ≠ observedTip`（⛔ 不是把写入者的提交吞掉）
- 锁等待 12 ms / 写入者 10 ms；持有区间 143 ms；suite-admission：not-evaluated（同上）

**resource 臂（真排队 + 代码推进 ⇒ 拒绝）**
- runId=`gm-ac2-resource`；writer `TT-WRITER-resource` / `writer-resource-1798911839676`；文件序 1 → 2 → 3
- 屏障 = 槽：wait-begin `17:43:59.467Z` → admitted `17:44:00.965Z`；
  **suite-admission waited_ms = 1,497**（`slots=1 source=seam slot=full-suite.lock.admission.0`）——这一臂是真排队，⛔ 不是文件屏障
- baseSha=`e601401b…` candidateSha=`7592ca1f…` observedTip=`daccaa1b…` landedSha=`null`；`verdict=refused-stale`；
  develop 停在写入者的 `daccaa1b…`
- 锁等待：并入侧 10 ms、写入者 12 ms；持有区间 114 ms

### 停放时刻的两条独立读数（⛔ 不靠「时长很短」推断）
- 该步在 trace 里**只有 `step-begin`、没有 `step-end`**（`.quay/fan-in-step-trace.jsonl`，`kind:"goal-merge"`）
- 载体里**没有任何** `lock:"fan-in.lock"` 的 acquire；并且 `flock -n <lock>` 当场可取到它
  （非阻塞复读，**放在写入者之前**：旧锁形状下这一条会立刻红，而不是让写入者被无界锁挂住）
- resource 臂额外：此刻 `admitted` 事件尚不存在 ⇒ 并入确实还在排队中

### 能取假（硬规则 4 推论三）
把 develop 锁临时搬回【段首】（旧形状：备份 `worker-fan-in.ts` → 注入 → 跑 → 还原，`git diff` 归零后继续），
build 臂当场红，判词逐字为：

    ⛔ develop 落地锁不得覆盖 build 阶段：此刻载体里已有 acquire [{"event":"acquire",…,"taskId":"GOAL-901","lock":"fan-in.lock"}]

⇒ 这三臂在**旧锁形状下必然失败**，不是夹具自证（⛔ 也不是「挑一个安静窗口就能通过」）。

### 门/其它读数（本轮）
- `scripts/test.sh --for-task gap-goal-merge-lock-shape-parity --allow-thin`：**101 tests / 101 pass / exit 0**（含上面三臂）
- 第二次合并 develop（`5ae8163657`，即本次 task_write 的提交）后**重跑** scoped 门：**101 tests / 101 pass / exit 0**，
  三臂的判词与上表逐条同形（夹具每次是新的临时仓，SHA 因此不同；`resource` 臂 waited_ms 1,440、`build`/`suite` 臂持有区间 1.5 s 量级）
- `worker-driver.ts --verify-run`：`{"exitCode":0,"wallMs":89132,"classification":"green","mustFix":[],"baselineRed":[],"baselineAvailable":true,"failures":[]}`
- `registry-bare-filename-scan --check`：`PASS … none in dead set`（exit 0）
- `anti-drift-touches-check`：`ANTI-DRIFT OK — 3 actual file(s), all within declared Touches (4 glob(s))`
- `worker-driver.ts --write-scoped-gate-cache`：`scoped-gate-cache-written`（developSha=`5ae8163657…`）

暗轴（ADR-007）：
- L_D import-graph-check: cycles=0 valueSccs=0 typeSccs=0 reverseEdges=0（891 files / 2974 edges，kernelChecked violations=0）

### 边界（⛔ 本任务不宣称的）
上面全部读数来自**隔离真实 Git 仓里跑生产函数**（AC2 逐字要求的形态），⛔ **不是**本仓 develop 上的生产
goal-merge 运行。本仓后续 goal-merge 的锁区间与 CAS 读数仍是 DoD 末句说的**另记跟踪观察**——本任务不以它
作为落地前置，也不在此宣称它已完成。

## Blocker

**2027-01-02T18:45:05.822Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T18:44:28.187Z reason="another runner is already in flight (state=running, pid=46088); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：55ca826b-c196-4f1b-af9f-51cb1de50702

## Needs-Human

**执行 2027-01-02T18:45:06.146Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：本轮失败已被独立证据确认为**基建事件**（subtype=refused），同一代内的基建重试预算已用尽（第二次已确认基建失败）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙。⛔ 未计入实现重试预算；人的 resolve（needs-human→ready）会开启新一代并恢复整份额度：infra budget: generation=eventId:d324856d470cf8fdf5135089ad1c5c4b (needs-human→ready resolve at 2027-01-02T16:58:53.847Z, carrierEpoch=f0abc6d11b8c4c6aefdd687eb6b308dc, seq=4749); included=2 attempt(s); verdicts: infra-refused-exempt=2; confirmed-infra=2/1 [refused=2]; excluded-pre-reset=1; duplicate-records=0; remaining=0 — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget
- 失败步/判词：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T18:44:28.187Z reason="another runner is already in flight (state=running, pid=46088); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：55ca826b-c196-4f1b-af9f-51cb1de50702
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-goal-merge-lock-shape-parity~wk-prod-anchor~1798915140731-d86376.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-goal-merge-lock-shape-parity-wk-prod-anchor.log
