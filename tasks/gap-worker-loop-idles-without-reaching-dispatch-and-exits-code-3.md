---
id: gap-worker-loop-idles-without-reaching-dispatch-and-exits-code-3
title: worker 常驻环每 ~45 分钟以 exit 3 死一次重启，且它的轮次从未走到派发步（pool=null），池里有 6 个可派任务却一条都不在飞
status: ready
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

- [ ] `grep -n "kindStopRequested\|workerStopProbe" plugin/scripts/worker-driver.ts` 定位后，给出一次实测：在 worker 环运行的某一轮里，`workerStopRequested()` 的真值与其**来源**（进程内登记 / 盘上记录 / 都不），写进 `## Evidence`；⛔ 只给推断不给读数不算
- [ ] 一次**受控单实例**捕获：以不产生第二个常驻环的方式（例如先经 kind-stop 载体停掉 anchor 的 worker 线，再前台跑该 kind 并只取一轮，随后停）拿到 loop 的 `resident-stop reason` 与 exit code 3 的**产生点**（文件:行），写进 `## Evidence`
- [ ] 修好后：池里有 ≥1 个 dispatchable 任务、闸 GO、未 halt 时，连续 3 轮 worker round 的 `pool` **非 null**，且其中至少一轮 `action: dispatch`（读数取自 `.quay/worker-round.jsonl`）
- [ ] 一条见证臂：把「每轮必须跑 ready-pool 步（或明确写出未跑的原因）」写成可失败的判据 —— 现状 `idle + pool=null` 必须能让它变红
- [ ] worker 环连续存活 ≥60 分钟不再以 exit 3 收尾（读数：`anchor.log` 里该 kind 的 started/returned 行）
- [ ] `bash scripts/test.sh --test-concurrency=1 plugin/test/*worker-driver* plugin/test/*round-action*` 退出码 0（按实际文件名调整；⛔ 不许新增 build）

## DoD

- [ ] 上面每条 AC 的读数从 develop 重取（落地后重取，⛔ 不引用分支读数）（待外部）
- [ ] 本任务体记录：池 10/6、闸 GO、两轮 `idle+pool=null`、两次 exit 3 的毫秒数、以及「陈旧在飞持有 7 小时」的 pid 归属（`worker_pid 3271` = 派发会话，非 worker）（已在 Finding 中）
- [ ] 修复不得以「让 worker 环更频繁退出」或「跳过 ready-pool 步」达成 —— 那是把症状写成机制

## Touches

- plugin/scripts/worker-driver.ts
- plugin/scripts/driver-anchor.ts
- plugin/scripts/driver-runtime.ts
- plugin/test/worker-driver-round-action.test.mjs
- tasks/gap-worker-loop-idles-without-reaching-dispatch-and-exits-code-3.md