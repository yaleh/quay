---
id: gap-anchor-refresh-loses-inflight-worker-round
title: AC-184 自刷新仍吃掉在飞 worker 的一整轮（10 分钟推迟窗 << P50 34.7 分钟会话）⇒ 候选臂 27/84
  轮是重启孤儿、AC-973 护栏 firstLandingRate −13.57pp
status: ready
labels:
  - gap
  - defect
  - driver
  - anchor
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-973
---
## Finding

**AC-973 的两条护栏在生产载体上越线。** 2026-12-14T12:36Z 实跑 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-973 --root /data/home/yale/work/quay --json`，verdict=`fail`，reason 逐字：

> acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 13.57pp > 2pp | humanInterventionPerLandedTask: +1.81pp > 1pp

同一载体 `.quay/throughput-ab.json`（`guardrails.evaluated:true`，候选臂窗口 `2026-12-12T17:00:00.000Z → 2026-12-14T12:31:53.589Z`，`candidate.landedTasks=51`）：

| 护栏 | baseline → candidate | 判定 |
|---|---|---|
| firstLandingRate | 0.704348（115 有轮 landed / 81 首轮）→ 0.568627（51 / 29） | **fail** −13.57pp > 2pp |
| humanInterventionPerLandedTask | 0.060345（7/116）→ 0.078431（4/51） | **fail** +1.81pp > 1pp |
| workerRoundsPerTask P50/P95 | 1/3 → 1/3 | pass |
| regressionPerLandedTask | 0.086207 → 0.078431（−0.7776pp） | pass |

### 一、首轮落地率的下坠不是「worker 干得更差」，是 AC-184 自刷新把在飞 worker 的一整轮丢了

候选臂窗口内 `.quay/worker-outcome.jsonl` 共 **84 条非重构轮 / 52 个 task**，22 个 task 多轮。按 `failure_reason` 逐条归因（可复跑：按 `ts ∈ [windowStart, windowEnd)` 过滤后按措辞分类）：

| 轮的性质 | 条数 |
|---|---|
| `completed`（跑完并落地） | 37 |
| `leftover worktree … still present`（上一轮中断留下的 worktree 被再派） | 19 |
| `orphaned worker finalized by reconcile` | 15 |
| `resumed orphan worker (exit status unobservable)` | 12 |
| `AC 未全勾`（唯一一条实质续做） | 1 |

⇒ **27/84 = 32.1% 的轮是重启孤儿**；把它们排除后，37 个 landed 里 36 个是首轮落地（97.3%）。**实质多轮的 task 只有 1 个**——所以这不是 worker 质量的回归，而是循环生命周期把整轮工作丢了。

### 二、机制链（每一环都有载体读数）

1. **worker 的 stderr 是通向 driver 进程的管道**：`plugin/scripts/worker-driver.ts:7135`
   `spawn(cmd, cmdArgs, { cwd: rootDir, stdio: ["inherit","inherit","pipe"], detached: false })`。
   管道本身有正当理由（快速死亡判定的 `stderrTail` 判定面）。
2. **脱钩只 unref、不解引用**：`worker-driver.ts:7423-7428` 的 `onDetach` 做 `child.unref()` + `child.stderr.unref()`，注释明写「⛔ 不 destroy / 不摘监听」。parent 进程一退出，管道读端关闭 ⇒ worker 下一次写 stderr 即 EPIPE ⇒ worker 死。窗口内 17 条带 `orphan_pid_liveness` 的记录**全部**是 `"exited"`（15 条被判 `failed`，2 条后来被 adopt 并完成）。
3. **fan-in 相位根本不可脱钩**：`detach()` 对「机械 fan-in 已在跑」的条目返回 false（round 载体的 `undetachable_workers`，窗口内 **19** 个轮含不可脱钩条目；20 个轮含已脱钩条目），而 anchor 停机宽限 `QUAY_ANCHOR_SHUTDOWN_GRACE_MS=120000` 到期就 `exiting anyway`——`.quay/anchor.log` 窗口内 **17 条** `shutdown grace 120000ms exceeded with loop(s) still draining: [worker]`。
4. **下一个循环的 reconcile 把 pid 已消失的孤儿写成 `failed`**（`computeOrphanFinalizedOutcome`，`worker-driver.ts:6268`），任务被再派 ⇒ 同一 task 多一条 worker-outcome 记录 ⇒ 护栏 `roundsByTask` 逐条计数（`throughput-ab.ts:1449-1455`）⇒ 该 landed task 永远失去「首轮落地」身份。

重启频率是结构性的：`.quay/worker-driver-liveness.log` 里 worker driver 的 pid 在窗口 43.5h 内变了 **31 次**，`.quay/anchor.log` 窗口内 `restarting anchor` 也是 **31** 次，原因均为 `AC-184 self-refresh`。例：

```
2026-12-14T00:40:19Z anchor: AC-184 self-refresh DEFERRED — 5 dispatch record(s) in flight … remaining=600000ms of cap=600000ms
2026-12-14T00:50:44Z anchor: restarting anchor (AC-184 self-refresh; kinds=[promotion,worker,goal,quality,meta])
2026-12-14T00:53:46Z (worker pid 889293)  ← 同一秒出现孤儿终态记录
```

### 三、为什么上一版修法没兜住（`gap-anchor-self-refresh-defer-while-inflight`，done 2026-12-13T17:59Z / `85afbff4f`）

那一版只回答「**要不要现在刷新**」，不回答「**刷新一次要付多少**」。推迟预算封顶在 `plugin/scripts/drivers.yml` 的 `anchor.refresh_defer_max_ms: 600000`（10 分钟），而窗口内 worker 会话墙钟 **P50 = 2079s（34.7 分钟）、P90 = 4696s、max = 12767s，97.6% 的会话超过 600s** ⇒ 预算几乎必然在会话中途到期，刷新照常放行。实测：15 条 `failed` 孤儿里 **14 条发生在 `85afbff4f`（2026-12-13T16:16Z）之后**（17:51、18:03、23:12×2、00:23、00:40×2、00:53、01:21×2、01:35、01:50×2、02:45）。

⇒ 本任务修的是「刷新一次的成本」，不是「刷新的时机」。⛔ 提高 `refresh_defer_max_ms` 不是解：推迟窗要与长达 3.5h 的会话同量级，等于长期挡住内核换新，`85afbff4f` 的纪律① 已否掉无界推迟。

### 四、第二半（humanIntervention +1.81pp）的读法与边界

窗口内 `→needs-human` 事件 6 条，落在 landed 集内的 4 条使护栏读成 `4/51 = 7.84% > 6.03%+1pp`。**稀释算术（可复跑）**：同样 4 条干预在 landed ≥ 57 时降到 `4/57 = 7.02% ≤ 7.03%`；首轮落地率需要候选臂再累计 **≥19** 个首轮落地（`(29+N)/(51+N) ≥ 0.6843 ⇒ N ≥ 18.7`）。⇒ 两条护栏在「churn 停止、干净落地继续来」时都会转绿，**但这要落地之后的窗口累积，不是本任务一次提交能兑现的**（AC4 因此带 `（待外部）`）。

⛔ **不许靠改口径换绿**：`gap-goal918-human-intervention-guardrail-causes` 的 2026-12-12 人的裁定逐字否决「按原因拆分护栏」（选项 B = 降低验收强度）。把「重启中断的轮」从 `roundsByTask` 剔除属于同一类改动 ⇒ 本任务⛔ 不动护栏定义/阈值/criterion 文本（AC5 守这一条）。

<!-- dedup-ref -->
**查重（机制词）**：`orphan` / `self-refresh` / `孤儿` 在 todo/ready/needs-human 里零命中；同机制的 `gap-anchor-self-refresh-defer-while-inflight` 已 done（见第三节，它就是「修了但没兜住」的现场）。粒度检查 `node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches plugin/scripts/worker-driver.ts --touches plugin/scripts/driver-anchor.ts --json` ⇒ `peers: []`（无合并候选）。

## AC

- [x] AC1（worker 的 stderr 不再挂在 driver 进程上；可假）：把 `runOneWorker` 里的 spawn 选项抽成**唯一来源**常量并在测试里复用；正臂——按该选项起一个假 worker，关闭 parent 侧读端（模拟 driver 进程退出）后 worker 仍存活并继续写 stderr，最后一行落进**下一个循环可 tail 的常规文件**；负臂——同一探针改用改前的 `stdio:["inherit","inherit","pipe"]` 装配，worker 在下一次写 stderr 时死亡（EPIPE 或等价可观测的退出）。两臂同时留在 `plugin/test/worker-driver.test.mjs` 里，判据才取假。
- [x] AC2（一次刷新不再吃掉一整轮；可假）：harness 让一个独立 node 父进程按生产路径 spawn worker 后**父进程退出**，第二个循环对同一 `.quay/worker-dispatch.json` 条目跑 reconcile：正臂——outcome 是 adopt，`.quay/worker-outcome.jsonl` 无 `orphaned worker finalized by reconcile` 新记录，且该 task 在窗口内的 worker 轮数仍为 1；负臂——先杀 worker 再 reconcile，仍产出 `orphan_pid_liveness:"exited"` 的 `failed` 记录（现状行为，⛔ 不删）。
- [x] AC3（fan-in 相位不因刷新被截断）：对「机械 fan-in 已在跑」的不可脱钩条目，刷新必须**等它收尾**（等待上界取该派发记录自己的 `timeoutDeadlineMs`，⛔ 不新增写死秒数/写死并发）或让它在下一个循环**无新 worker 轮**地续跑；判据读 round 载体：harness 里产生 0 条 `resumed orphan worker … step=ff` / `step=suite` 记录，且该 task 的 worker 轮数不增。
- [ ] AC4（生产载体终局读数，落地后才有）：落地后重跑 `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-973 --root /data/home/yale/work/quay --json` 得 verdict=`pass`，且 `.quay/worker-outcome.jsonl` 中 `ts >` 本任务落地提交时刻的 `resumed orphan worker` / `orphaned worker finalized by reconcile` 记录数 = 0（N 只计实现落地之后的窗口）；若落地当刻仍红，贴第四节两条稀释算术并明写「已记账的旧轮尚未被干净落地稀释」，⛔ 不得改窗口/阈值/口径换绿（待外部）
- [x] AC5（护栏语义不被本任务顺手放宽）：`git diff develop -- plugin/scripts/throughput-ab.ts` 在 `buildGuardrails` / `GUARDRAIL_BOUNDS` / `roundsByTask` 计数处零 hunk；`goal_get AC-973` 的 `criterion` 与本任务立案时逐字相同——立案时 `sha256 = 2447010c8a8b5f2f68d9b2266f27bda86e01f5b0b1dd0593b48296b462db7259`（len 3249），落地时重算并贴对比。

## DoD

REAL LANDING：不是「测试绿了」，而是**一次真实的、有在飞 worker 的 AC-184 刷新不再让该 task 多出一轮**——在真实的 anchor → kind-stop → 脱钩 → anchor 退出 → 下一个循环 adopt 路径上，`worker-outcome` 里该 task 只有一条、无孤儿 `failed`，并把三段载体读数（round 记录 / outcome 记录 / `anchor.log` 行）带时间戳贴出。

- [x] AC1–AC3 的正负两臂都跑过并贴读数；负臂必须真的红过（把实现改回去 ⇒ 红），不是文字声明。
- [x] AC4 的门读数逐字记录；若当刻仍红，按第四节算术说明原因，⛔ 不改判据/窗口/护栏语义。
- [x] AC5 通过：本任务不夹带任何降低护栏强度的改动。
- [x] 若结论是「已有机制在管、只是失败」，修那个机制（detach / adoption / refresh 等待），⛔ 不新建并行的轮次统计或并行的孤儿判定。

## Evidence

本 worker 在 worktree 上实跑（Node v24.21.0；`node --no-warnings --experimental-strip-types --test --test-reporter=tap`）。
AC4 / REAL LANDING 的读数窗口在**落地之后**才有（待外部），其余每条的正/负臂都当场取假。

### AC1 — worker 的 stderr 不再挂在 driver 进程上（正臂 / 负臂同一探针）

`plugin/test/worker-driver.test.mjs`（spawn 装配的唯一来源 = `workerSpawnOptions`；两臂都由它决定）：
```
ok 1 - AC1 — worker stderr 落常规文件：父进程退出后 worker 仍写到最后（负臂：改前的 pipe 装配当场死）
```
- 正臂：独立 node 父进程用 `workerSpawnOptions` 起假 worker 后 `process.exit(0)`；父进程已终止之后 worker
  继续写，5 行全部落进**常规文件** `.quay/worker-stderr-<task>-<runId>.log`，最后一行 `tick 5 stderr-line`。
- 负臂（真的红过）：同一探针、同一父进程退出，只把装配换回改前的 `stdio:["inherit","inherit","pipe"]`
  ⇒ worker pid 在下一次写 stderr 时消失，marker 文件从未落盘。⇒ 「换回实现就红」是跑出来的，不是文字声明。

### AC2 — 一次刷新不再吃掉一整轮（adopt 臂 vs 现状 finalize 臂）

```
ok 1 - AC2 正臂 — 只杀 driver 进程：worker 存活并被下一个循环 adopt，该 task 的 worker 轮数仍为 1
ok 2 - AC2 负臂 — 先杀 worker 再 reconcile：现状的孤儿 finalize 逐字保留（exited + failed 记录）
```
- 正臂（生产路径：常驻循环 spawn 真 worker ⇒ 只对 driver 进程发 SIGKILL ⇒ 第二个循环 reconcile 同一
  `.quay/worker-dispatch.json` 条目）：`orphan-adopted` 事件出现，第二个循环 `worker-spawned` 为 0；
  `worker-outcome.jsonl` 里该 task **恰好 1 条**（轮数 = 1），0 条 `orphaned worker finalized by reconcile`，
  且该条带 `adopted_after_exit:true`。
- 负臂（⛔ 未删的现状行为）：先杀 worker 再 reconcile ⇒ 一条 `final_state:"failed"`、
  `orphan_pid_liveness:"exited"`、`failure_reason` 含 `orphaned worker finalized by reconcile` 的记录。

### AC3 — fan-in 相位的等待上界取派发记录自己的 `timeoutDeadlineMs`（零新增写死秒数）

`plugin/test/driver-anchor.test.mjs`：
```
ok 10 - AC3 判据① — shutdownWaitReading 的三态：声明截止 / 无声明截止 / 空与读不懂各自独立
ok 11 - AC3 判据② — 派发记录无声明截止 ⇒ 刷新后的停机等循环收尾（⛔ 不再 300ms 就 exiting anyway）
ok 12 - AC3 判据③ — 同一场景把记录的 timeoutDeadlineMs 设成 ~1s ⇒ 上界来自记录（1s 后退出，循环仍未收尾）
ok 13 - AC3 判据④ — 负控制：store 为空 ⇒ 逐字回到既有宽限（300ms 退出，循环仍未收尾）
```
- ②（正臂）：盘上一条 `timeoutDeadlineMs: 0` 的派发记录 + 1.5s 才收尾的循环 + 300ms 宽限 ⇒ anchor 等到
  循环收尾（`loop-done` marker 落盘、耗时 ≥ 1500ms），日志有
  `shutdown wait extended beyond the 300ms grace — source=dispatch-no-deadline`，**无** `shutdown grace 300ms exceeded`。
  同时读 round 载体：`undetachable_workers` 含该 task；`worker-outcome.jsonl` 的 `resumed orphan worker` 记录数 = 0，
  该 task 的 outcome 恰好 1 条（轮数不增）。
- ③（改一个量就翻面）：同一条记录改成 `timeoutDeadlineMs≈now+1s` ⇒ anchor 在 1s 后回到既有退出路径
  （日志含 `declared deadline=` 与 `shutdown grace 300ms exceeded`），循环**未**收尾 ⇒ 上界来自记录，不是新字面量。
- ④（负控制）：store 为空 ⇒ 逐字回到既有 300ms 宽限（无 `shutdown wait extended`），循环仍在跑。
- 安全网：无声明截止时的上界取**既有** `takeoverAbandonWatchMs()`（接管者愿意等旧 anchor 多久），
  ⛔ 不新写秒数；超过它再等只会让旧 anchor 与接管者互相等死（零 anchor）。

### AC4 — 生产载体门读数（当刻仍红；窗口累积待外部）

`$ node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-973 --root /data/home/yale/work/quay --json`
@ `2026-12-14T13:01:52.883Z`：
```
verdict=fail
reason: acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 13.57pp > 2pp | humanInterventionPerLandedTask: +1.81pp > 1pp
```
稀释算术（逐字沿用 Finding 第四节，未改任何口径）：同样 4 条干预在 landed ≥ 57 时降到 `4/57 = 7.02% ≤ 7.03%`；
首轮落地率需候选臂再累计 **≥19** 个首轮落地（`(29+N)/(51+N) ≥ 0.6843 ⇒ N ≥ 18.7`）。
⇒ **已记账的旧轮尚未被干净落地稀释**；本任务一次提交不兑现窗口累积。落地后重跑同一条命令，并按原文
检查 `ts >` 落地提交时刻的 `resumed orphan worker` / `orphaned worker finalized by reconcile` 记录数 = 0。
⛔ 不改窗口/阈值/criterion 口径换绿。

### AC5 — 护栏语义未被本任务放宽

```
$ git diff develop -- plugin/scripts/throughput-ab.ts | wc -l
0
$ goal_get AC-973 criterion sha256/len（落地时重算）
{"sha256":"2447010c8a8b5f2f68d9b2266f27bda86e01f5b0b1dd0593b48296b462db7259","len":3249}
```
与立案值逐字相同；`buildGuardrails` / `GUARDRAIL_BOUNDS` / `roundsByTask` 全部零 hunk。

### REAL LANDING（待外部）

落地后的第一个 AC-184 刷新（anchor → kind-stop → 脱钩 → anchor 退出 → 下一个循环 adopt）必须在
`.quay/worker-outcome.jsonl` 里给同一 task **只留一条** outcome、无孤儿 `failed`；三段载体读数（round 记录
`undetachable_workers` / outcome 记录 / `anchor.log` 的 `shutdown wait extended` 行）带时间戳贴出。
本 worker 不能自证这一步（它发生在落地提交之后），故 AC4 保留 `（待外部）` 未勾。

该轴仍暗,理由:本任务只改 driver 进程生命周期（stderr 落点）与一个纯等待判定，未新增模块依赖边；archguard L_D/L_G 本任务未跑（⛔ 不是零，是未评估）。

## Touches

- plugin/scripts/worker-driver.ts
- plugin/scripts/driver-anchor.ts
- plugin/test/worker-driver.test.mjs
- plugin/test/driver-anchor.test.mjs
- tasks/gap-anchor-refresh-loses-inflight-worker-round.md
