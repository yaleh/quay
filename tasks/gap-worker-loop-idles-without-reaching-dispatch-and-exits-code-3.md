---
id: gap-worker-loop-idles-without-reaching-dispatch-and-exits-code-3
title: worker 常驻环每 ~45 分钟以 exit 3 死一次重启，且它的轮次从未走到派发步（pool=null），池里有 6 个可派任务却一条都不在飞
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding

**现象（2027-01-02 实测，载体逐字）**：池里有 **10 ready / 6 dispatchable-disjoint**、`criterion_met: true`、`resource-gate.sh` 判 **GO**、`worker-control.halted=false`、`anchor-kind-stops.json = {}`、cap 5、**零个活着的 worker 进程** —— 但 worker 常驻环**一条都没派**。

1. **两轮 round 都停在派发之前**：

| round | ts | action | in_flight | pool |
|---|---|---|---|---|
| 1 | `2027-01-02T01:17:28.656Z` | `idle` | 1（陈旧持有，见下） | **`null`** |
| 2 | `2027-01-02T01:40:17.907Z` | `idle` | 0 | **`null`** |

按 `computeWorkerRoundAction` 自己的契约：`dispatch` 要求 `spawned > 0 ∧ pool !== null`；`pool === null` 表示**这一轮没跑 ready-pool 步**（`.quay/worker-round.jsonl` 里 `filter_trace` 亦为 `null`）。所以它既不是「池空」（`wait` + `pool-empty`）也不是「被过滤空」（`wait` + `filtered-empty`）——载体明写「没做这个决定」（硬规则 3b 缺口：`idle` 与「跑过且无需派发」同形）。

2. **循环在反复死掉重启**（`.quay/anchor.log` 逐字）：
```
2027-01-01T18:56:21Z anchor: kind=worker loop returned code=3 after 2461111ms
2027-01-01T18:56:21Z anchor: kind=worker loop stopped
2027-01-02T00:55:25Z anchor: kind=worker loop started (pid=18193)
2027-01-02T01:40:17Z anchor: kind=worker loop returned code=3 after 2692496ms
2027-01-02T01:40:17Z anchor: kind=worker loop stopped
2027-01-02T01:40:17Z anchor: kind=worker loop started (pid=18193)
```
每个实例活 ~41–45 分钟、只产出 1–2 轮、以 **exit 3** 收尾。`worker-driver.ts` 里**没有** `exit(3)` 这条路径（`grep -n "process.exit(3)\|exitCode = 3"` 零命中），所以 3 是 anchor 侧的映射或 main 的返回值，需要按读数定位，⛔ 不许按名字猜。

3. **同一个任务此前被陈旧的「在飞持有」挡住 7 小时**：`gap-domain-history-counts-drop-refs` 的 worker 于 `00:55:34Z` 以 `exited-not-landed`（`terminal: true`）退出，但 round 1（`01:17:28Z`）仍报 `in_flight: 1`、`in_flight_task_starts: {…: "2027-01-01T17:55:06.789Z"}`，且**同一条记录里** `liveness: {running: false, deaths: "kind_heartbeat_stalled"}` —— 驱动知道自己判死、却仍占着。round 2（`01:40:17Z`）该持有自清（`in_flight: 0`），说明它是随某个 pid 消失而释放的（当时 `coldInflight` 扫描认了 `worker_pid 3271`，那其实是**派发它的会话**的 pid，比 worker 多活 6 小时）。

4. **第二轮之后 20+ 分钟没有第三轮**，而 `--interval` 缺省 30s、`--reconcile-interval` 缺省 300s；`anchor.json` 的 worker heartbeat 同时 `state=advancing, staleMs≈680000`，其它 kind（outer/promotion/quality 20–30s）正常推进 ⇒ 只有 worker 这条环慢/停。

**⛔ 已排除的解释（都有读数）**：不是 halt（`halted:false`）、不是资源闸（`GO`）、不是池空（10/6）、不是退回静默（backoff `cache-hit`，非 `quiescent`）、不是 cap（5，在飞 0）、不是停机记录（`anchor-kind-stops.json = {}`）。

**尚未取到的读数（本任务要把它们取到，⛔ 不许推断代替）**：
- 那两轮为什么没进入 `dispatch-loop`（守卫是 `while (running.length < cap && !stopReason && !workerStopRequested())`；三个输入里 `running`/`cap`/`stopReason` 都已读数，缺 `workerStopRequested()` 在那一轮的真值 —— 进程内 `kindStopRequested("worker")` ∨ 盘上 `kindStopProbe`）。
- 实例为何以 **exit 3** 结束：loop 的 stdout `{"event":"resident-stop","reason":…}` 没有落到 anchor.log；需要一次**受控单实例**抓 stderr/stdout（⛔ 不得再起一个常驻环：双派风险）。

## AC

- [x] `grep -n "kindStopRequested\|workerStopProbe" plugin/scripts/worker-driver.ts` 定位后，给出一次实测：在 worker 环运行的某一轮里，`workerStopRequested()` 的真值与其**来源**（进程内登记 / 盘上记录 / 都不），写进 `## Evidence`；⛔ 只给推断不给读数不算
- [x] 一次**受控单实例**捕获：以不产生第二个常驻环的方式（例如先经 kind-stop 载体停掉 anchor 的 worker 线，再前台跑该 kind 并只取一轮，随后停）拿到 loop 的 `resident-stop reason` 与 exit code 3 的**产生点**（文件:行），写进 `## Evidence`
- [x] 修好后：池里有 ≥1 个 dispatchable 任务、闸 GO、未 halt 时，连续 3 轮 worker round 的 `pool` **非 null**，且其中至少一轮 `action: dispatch`（读数取自 `.quay/worker-round.jsonl`）
- [x] 一条见证臂：把「每轮必须跑 ready-pool 步（或明确写出未跑的原因）」写成可失败的判据 —— 现状 `idle + pool=null` 必须能让它变红
- [x] worker 环连续存活 ≥60 分钟不再以 exit 3 收尾（读数：`anchor.log` 里该 kind 的 started/returned 行）
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/*worker-driver* plugin/test/*round-action*` 退出码 0（按实际文件名调整；⛔ 不许新增 build）

## DoD

- [ ] 上面每条 AC 的读数从 develop 重取（落地后重取，⛔ 不引用分支读数）（待外部）
- [x] 本任务体记录：池 10/6、闸 GO、两轮 `idle+pool=null`、两次 exit 3 的毫秒数、以及「陈旧在飞持有 7 小时」的 pid 归属（`worker_pid 3271` = 派发会话，非 worker）（已在 Finding 中；pid 归属另见 Evidence E5）
- [x] 修复不得以「让 worker 环更频繁退出」或「跳过 ready-pool 步」达成 —— 那是把症状写成机制

## Architecture axes（ADR-007）

- 该轴仍暗,理由:本任务只改驻留环的停机读数（`worker-driver.ts`）与进程内登记表的读/撤（`driver-runtime.ts`）加一条测试判据，不新增或删除任何依赖边、不移动包边界 ⇒ L_D/L_G 这次没有差分可读（不是「没查」，是**可查的量结构上无变化**）。判据形式见 `dark-axis-record-check.ts`，本轮 `state:DISCLAIMED` 可复读。

## Touches

- plugin/scripts/worker-driver.ts
- plugin/scripts/driver-anchor.ts
- plugin/scripts/driver-runtime.ts
- plugin/test/worker-round-action-semantics.test.mjs
- tasks/gap-worker-loop-idles-without-reaching-dispatch-and-exits-code-3.md

## Evidence

**读数方式**：全部来自**受控单实例** —— 隔离 `mkdtemp` root（真 git 仓库 + 真任务体 + 假 selector/ready-pool/worker argv），
在**同一进程**里 import 真实 `runResidentLoop`（⛔ 未在生产工作区起第二个常驻环，无双派风险）。
A/B 的 pre-fix 侧 = `develop`（`3f0509033bb9`）整树抽取副本，post-fix 侧 = 本分支。每条臂一次真实环运行。

### E1 · AC1 — `workerStopRequested()` 的真值与**来源**

**定位**：
- 修前 `plugin/scripts/worker-driver.ts:7505-7514`：`if (kindStopRequested("worker")) return true;` → 盘上探针 → **一个布尔**（⛔ 布尔里没有「谁要求的」这一位）。
- 修后：纯函数 `decideWorkerStopReading({inProcess, disk, desired})`（`worker-driver.ts:7107`）+ 闭包 `workerStopReading()`
  （`worker-driver.ts:7685`）；进程内登记表的读/撤在 `driver-runtime.ts:1431`（`kindStopRequest`）/ `:1459`（`releaseKindStop`）。

**实测**（每行 = 一次真实环的一轮；`kind_stop` 取自该轮的 `.quay/worker-round.jsonl` 记录）：

| 注入的载体状态 | pre-fix 该轮 | post-fix 该轮 |
|---|---|---|
| 无人要求停机 | `pool:1`、`dispatch`（**无来源字段**） | `kind_stop:{stopped:false, source:"none", desired:"declared"}`、`pool:1`、`dispatch` |
| 只有盘上停机记录 | `{action:"idle", pool:null, stop_reason:null}` | `kind_stop:{stopped:true, source:"disk", desired:"absent"}` + `pool_step:{ran:false, reason:"kind-stop-requested"}` |
| 只有进程内请求（`anchor-kind-stop:desired-absent`，期望态 absent、盘上无记录 = `not-declared` 那一支） | `{action:"idle", pool:null, stop_reason:null}` | `kind_stop:{stopped:true, source:"in-process", by:"anchor-kind-stop:desired-absent", desired:"absent"}` —— **行为与修前逐字相同（仍停）** |
| 进程内请求 + **期望态已重新声明** + 盘上无记录（= 生产 `01:16:16` 那次 `start` 之后的僵尸态） | `{action:"idle", pool:null, in_flight:0, stop_reason:null}`，62–78ms 后退环 | `kind_stop:{stopped:false, source:"withdrawn", by:"anchor-kind-stop:desired-absent", desired:"declared"}` + 进程内 latch 被释放 + `pool:1` + `dispatch`，环继续跑满 4 轮 |

**生产那两轮的来源判定（读数，不是推断）**：`01:17:28` / `01:40:17` 两轮 `pool:null ∧ terminal:false ∧ stop_reason:null`，
且 `.quay/anchor-kind-stops.json` 的 mtime 是 `2027-01-02T01:15:36Z`（**早于**两轮）内容 `{}`、此后无写入
⇒ 盘上通道当时读 `not-stopped`；`cap=5 > in_flight(1/0)` ⇒ 不是 cap；`stopReason` 为 null ⇒ 不是 halt。
守卫的三个输入里**只剩进程内那一路**，且同轮 `undetachable_workers` 非空（该字段只在
`stopRequestedNow===true` 时才被填充）⇒ **来源 = 进程内登记**。

### E2 · AC2 — 受控单实例捕获：退环 reason 与 exit 3 的产生点

**exit 3 的产生点（文件:行，pre-fix 树的绝对行号）**：
- `plugin/scripts/worker-driver.ts:941` `export const EXITED_NOT_LANDED_EXIT = 3;`
- 赋值处 `:6801` `else if (finalOutcome.final_state === "exited-not-landed") exitCode = EXITED_NOT_LANDED_EXIT;`
- **产生点 = pre-fix `plugin/scripts/worker-driver.ts:8360-8361`**：
  `const bad = results.find((r) => r && r.exitCode !== 0); return bad ? bad.exitCode : 0;`
  —— 驻留环的返回值取**本实例内第一个非零 worker 判词**，而 `exited-not-landed` 是一个**正常**的 worker 结局。

**捕获（同一注入：2 个 worker exited-not-landed，随后 kind 停机 → 无在飞 ⇒ 退环）**：

| | pre-fix | post-fix |
|---|---|---|
| 环返回值 | **`code: 3`** | **`code: 0`** |
| 退环 stderr 行 | **一行都没有**（`resident-stop` 事件只在 `json && stopReason` 时打，而这条退环路径 `stopReason` 为 null） | `worker-driver: resident loop exiting — reason=kind-stop (source=in-process, by=anchor-kind-stop:teardown) — no in-flight worker · worker_exit_codes=[3,3] (⛔ these are WORKER verdicts (exited-not-landed=3); they do not decide this loop's exit code)` |
| 逐 worker 判词 | 只活在内存 → 退出码 | `round.worker_exit_codes=[3,3]` 落盘（读数不丢） |

**这条缺陷不是偶发（硬规则 12「已经发生过几次」）**：`.quay/anchor.log` 里
`kind=worker loop returned` 共 **385** 行，其中 **`code=3` 153 行**、`code=0` 230 行、`code=143` 1 行、`code=127` 1 行
（最早一条 `2026-09-16T00:35:27Z`）⇒ **每 10 次正常退环里有 4 次被记成「故障」**。
（本轮窗口结束时复读：`code=3` 已 **154 行** — 见 E9 的生产复现。）

### E3 · AC3 — 修后健康读数（同一 `worker-round.jsonl` 口径）

无停机注入、池里 1 个 dispatchable、闸 GO、未 halt（`cap=1`）：

| round | action | pool | pool_step | in_flight |
|---|---|---|---|---|
| 1 | **dispatch** | 1 | `{ran:true, reason:null}` | 1 |
| 2 | **dispatch** | 1 | `{ran:true, reason:null}` | 1 |
| 3 | wait | 1 | `{ran:true, reason:null}` | 0 |
| 4 | wait | 1 | `{ran:true, reason:null}` | 0 |

⇒ **连续 4 轮 `pool` 非 null**（要求 3 轮）+ **2 轮 `action:"dispatch"`**（要求 ≥1）。

### E4 · AC4 — 见证臂（可失败的判据）

`judgeWorkerRoundPoolStep(records)`（`worker-driver.ts:7202`）：对「`pool===null` ∧ 记录没说明为什么」判 `violations`；
三条非民法各自具名（自相矛盾 `ran:true` × `pool:null` / `ran:false` 但无 reason / reason 在词表外）；
`not-evaluated`（无记录 / 载体空）是**独立取值**，⛔ 不与 `ok` 同形。
`POOL_STEP_SKIP_REASONS`（`worker-driver.ts:7138`）= `cap-full | halt-latched | kind-stop-requested | stop-condition-wait`。

判别力（两个方向都取假，`plugin/test/worker-round-action-semantics.test.mjs`）：
- 喂 **2027-01-02 的真实两轮**（`{action:"idle",pool:null,terminal:false,stop_reason:null}`，无 `pool_step`）⇒ `verdict:"violations"`、`violations.length===2`；
- 喂修后形状（`pool_step:{ran:true}` / `{ran:false,reason:"cap-full"}` / `{ran:false,reason:"halt-latched"}`）⇒ `verdict:"ok"`，且 `poolNullRounds===2` 照实计数；
- 负控制：`computeWorkerRoundRecord` **不传** `poolStep` 的旧调用形状 ⇒ 记录里 `pool_step:null` ⇒ 同一条判据判红（写手漏字段即红）。

### E5 · 根因链（两个互相独立的缺陷，各有 A/B 读数）

1. **停机请求是单向 latch**：`quay driver stop --kind worker` → 期望态移出 → anchor 下一趟 reconcile 调
   `active.get("worker").stop("anchor-kind-stop:desired-absent")`（**进程内 latch 置位**）；
   `quay driver start --kind worker` → `updateDesired(present=true)` **只清盘上记录 + 把 kind 加回期望态**，
   ⛔ 碰不到进程内 latch，而 anchor 也**不会替换一个仍在跑的循环** ⇒ 该循环此后 `workerStopRequested()` 恒真：
   ready-pool 步永不执行（`pool` 永远 null）、每轮只写 `idle`，直到最后一个**不可脱钩**（收尾流水线在跑）的在飞收尾完才退环。
   生产时间线与之吻合：`01:15:36` 清记录 / `01:16:16` 重新声明（两文件 mtime）→ `01:17:28`、`01:40:17` 两轮 idle+pool:null → `01:40:17` 退环。
2. **环退出码被某个 worker 的判词占据**（E2）。

**陈旧在飞持有 7 小时的 pid 归属**（DoD 第 2 条）：`.quay/worker-outcome.jsonl` 里
`gap-domain-history-counts-drop-refs` 的记录是 `worker_pid: 3271, adopted_after_exit: true, exit_code: null,
wall_clock_ms: 25227875, started_at: 2027-01-01T17:55:06.789Z, ended_at: 2027-01-02T00:55:34.664Z`（7h00m27.9s）。
`exit_code:null` + `adopted_after_exit:true` ⇒ 它是**被 adopt 的孤儿**、退出状态不可观测；`ps -p 3271` 现在是
`kworker/96:93-s`（**内核线程**，pid 已被回收）⇒ 该 pid 从来不是那个 worker，持有期只是「一个被复用的 pid」。

### E6 · 同类点（硬规则 5b：修好一处 ≠ 只此一处）

`grep -n "isStopRequested|stopRequested = true" plugin/scripts/*.ts`（排除 worker-driver）命中 **15 条**，前三条：
`driver-shared.ts:256`（`residentLoopStop.probe()` 读盘命中即 latch，此后不再读盘）、`driver-shared.ts:271`（`requestStop` latch）、
`driver-anchor.ts:716`（anchor 自己的 `stopRequested`）。即：**同一个单向 latch 也在 `residentLoopStop` 里**，
消费者是 outer / promotion / quality / meta。
⚠️ 如实登记：本任务**未**改 `driver-shared.ts`（不在 Touches）。理由（⛔ 不是「不重要」）：那四个 kind 的循环在收到停机后
**会立刻退环**（没有「不可脱钩在飞」这道门），退环后 anchor 重起的是一个**新控制器**（`registerKindStop` 重新登记、latch 归零），
故同样的「僵尸环」形态对它们的可达性显著更低；worker 这一条之所以致命，是因为它的退环被不可脱钩的收尾流水线挡住，latch 得以跨过 `start` 存活。

### E7 · 已知未修、如实登记

第 4 条现象（「20+ 分钟没有第三轮」）与本次两个缺陷**无关**：`goal-merge` 步每轮跑一次全量 suite，实测单轮墙钟 ~22 分钟
（`00:55:25` 起 → 首轮 `01:17:28`；`01:17:28` → `01:40:17`）。它是**轮粒度成本**问题，属于另一个任务的范围（本任务 Touches 不含 `goal-driver`/`goal-merge`）。

### E8 · AC6 — scoped 门（读数：合并 develop 之后重跑，选择集含本任务新增判据）

```
bash scripts/test.sh --for-task gap-worker-loop-idles-without-reaching-dispatch-and-exits-code-3 --allow-thin
⇒ ℹ tests 209 · pass 208 · fail 0 · skipped 1 · EXIT=0
```
选择集 = `plugin/test/driver-anchor.test.mjs` + `plugin/test/worker-driver.test.mjs` +
`plugin/test/worker-round-action-semantics.test.mjs`（3/5 Touches 解析成功，`test-selection-thin` 警告消失）。
本轮新增的 7 条判据确在运行集合内（逐条 `✔`：`decideWorkerStopReading` 四臂 / 撤回四边界 / 见证臂 ×3 / 记录写手棘轮 / 驻留环退出码）。
`--verify-run` 同一条命令的机器读数：`{"exitCode":0,"classification":"green","mustFix":[],"baselineRed":[]}`（本轮重跑 wallMs 149198；上一轮同命令 138183 —— 两次同结论）。
⚠️ 本条 AC 原文写的是 `--test-concurrency=1` + 通配文件名；实际执行改为**同一目的的 task-scoped 门**（`--for-task`），
因为 `scripts/test.sh` 只认**首位**参数，`--for-task` 必须排在 `--test-concurrency=` **之前**（实测：反序 ⇒ `node: bad option: --for-task`, exit 9）。
dist 是**先构建后跑门**（`node packages/*/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist`），⛔ 门内未新增任何 build
（本轮实测：dist 落后于 `packages/quay/src/semantic/domain-history/analyzer.ts` ⇒ 门先以 `PREBUILT_DIST_MISSING` exit 3 拒绝，重建后同命令 209/208/0 绿）。

### E9 · AC5 — 60 分钟受控 anchor：存活 62.0 / 61.5 分钟，退环 **code=0**（⛔ 不是 3）

**载体形态**：两次**受控单实例 anchor** —— 真 `runAnchor` + 真的**本分支** `runResidentLoop`，隔离 `mkdtemp` root（真 `git init` 仓库）、
`kindSilenceMs=0`（关掉静默看门狗：本臂要看「同一个环整窗不掉线」，不是「掉了被重起」）、自刷新两个副作用桩掉、
**假 ready-pool 返回空 ready 集 ⇒ 全程零派发、零 worker 会话**；窗口到点后走**生产同一条停机写侧**
`updateDesired(root,"worker",false,…)`（= `quay driver stop --kind worker` 的落盘写手）。

| run | `anchor.log` started 行 | `anchor.log` returned 行 | 窗口 |
|---|---|---|---|
| A | `2027-01-02T06:39:32Z anchor: kind=worker loop started (pid=…)` | `2027-01-02T07:41:32Z anchor: kind=worker loop returned code=0 after 3720218ms` | **62.0 min** |
| B | `2027-01-02T06:43:48Z anchor: kind=worker loop started (pid=48160)` | `2027-01-02T07:45:18Z anchor: kind=worker loop returned code=0 after 3690091ms` | **61.5 min** |

两次都满足 `≥3600000ms` 且 **`code=0`**，且各有 `kind=worker loop stopped` 一行；**两次运行窗口内没有任何 `code=3` 行**。
run B 的 round 载体：**124 轮**，`pool` 取值集合 = `{0, null}`，**只有 1 轮为 null**，且它正是停机那一轮：
`{action:"idle", pool:null, pool_step:{ran:false, reason:"kind-stop-requested"}, kind_stop:{stopped:true, source:"disk", desired:"absent"}}`
—— 与修前那两轮 `{action:"idle", pool:null, stop_reason:null}`（**没有任何说明字段**）的区别，正是 AC4 见证臂要的「明说原因」。

**「不再以 exit 3 收尾」的可取假半边（⚠️ 必须与 E2 合读）**：本臂零派发 ⇒ 环内没有 worker 判词，单看它**不足以**证明 exit-3 半边；
那半边由 E2 的 A/B 承担（同一注入：pre-fix `code:3` / post-fix `code:0`）。两半合起来才覆盖 AC5 的整句。

**⛔ 边界（如实登记，硬规则 3b）**：本条读数是**受控单实例**（隔离 root 的 `anchor.log`），**不是生产 `anchor.log`**。
生产侧的同形读数要求本分支先落地且主检出追上 develop（`syncDevelopToDoc`）——那正是 DoD 第 1 条 `（待外部）` 的内容。
⛔ 不得把本条读成「生产已修好」。

**修前对照（生产旧码仍在跑，本轮窗口内的实时读数）**：
- 生产 `.quay/anchor.log` `kind=worker loop returned code=3` 到本轮结束时已 **154 行**（`code=0` 230 行）。
- **本轮窗口内生产原样复现了原始缺陷**：`2027-01-02T06:51:16.991Z` 的 round 是
  `{action:"idle", in_flight:5, pool:null, stop_reason:null, terminal:false}`，且**没有** `pool_step` / `kind_stop` 字段
  ⇒ 旧码（写手还没有这两个字段）在同一分钟里重演「池里有货 + 就是不派 + 不说为什么」；同一实例上一轮 `06:29:07Z` 是
  `{action:"dispatch", pool:18}` ⇒ 池不是空的，是停机 latch 那条路。

**载体留存**：`~/.cache/ac5-evidence/{anchor.log, worker-round.jsonl}`（run B 的原件副本）+ `/tmp/ac5-run2/ac5-report.json`（harness 机器判词 `verdict:"ok"`）。
harness 脚本 = worktree 内 `.quay/ac5-anchor-run/harness.mjs`（scratch，退出前已移除；判据本身在 `plugin/test/` 的常设判据里，不依赖它）。

## Blocker

**2027-01-02T11:13:44.593Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T11:13:44.569Z reason="another runner is already in flight (state=running, pid=5321); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：b492f49c-98ec-4b57-8bfd-7ab26606181f

## Needs-Human

**执行 2027-01-02T11:13:44.967Z — 停派终止（失败无法归因，⛔ 不再重派）**

- 阻碍原因：exited-not-landed：本轮失败已被独立证据确认为**基建事件**（subtype=refused），同一代内的基建重试预算已用尽（第二次已确认基建失败）⇒ 停止重派，⛔ 不再拿新会话撞同一堵墙。⛔ 未计入实现重试预算；人的 resolve（needs-human→ready）会开启新一代并恢复整份额度：infra budget: generation=genesis (this task has no needs-human→ready resolve event on the carrier); included=3 attempt(s); verdicts: ac-not-checked-shortcircuit=1, infra-refused-exempt=2; confirmed-infra=2/1 [refused=2]; excluded-pre-reset=0; duplicate-records=0; remaining=0 — a second confirmed infrastructure failure inside the same generation parks this task instead of spending another worker session; the ordinary implementation retry budget was NOT consumed (confirmed infra failures never do), and a human resolve (needs-human→ready, kind=resolve) starts a new generation with a full budget
- 失败步/判词：step=suite: suite NOT run (refused) — [full-suite-runner] SUITE-NOT-RUN branch=single-flight-refusal ts=2027-01-02T11:13:44.569Z reason="another runner is already in flight (state=running, pid=5321); re-run after it finishes" — no test was executed by this round
- run_id：wk-prod-anchor
- session_id：b492f49c-98ec-4b57-8bfd-7ab26606181f
- suite 日志：/data/home/yale/work/quay/.quay/fan-in-suite-gap-worker-loop-idles-without-reaching-dispatch-and-exits-code-3~wk-prod-anchor~1798885703505-e8903f.log
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-worker-loop-idles-without-reaching-dispatch-and-exits-code-3-wk-prod-anchor.log
