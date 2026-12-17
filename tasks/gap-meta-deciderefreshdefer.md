---
id: gap-meta-deciderefreshdefer
title: AC-184 自刷新必须看见【在飞例程轮】：推迟判据只读 worker dispatch store，goal/meta 轮被中途停掉后整轮归零
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
AC-184 self-refresh 的推迟判据（decideRefreshDefer）只读 .quay/worker-dispatch.json 的 dispatch 记录，structurally 看不见正在执行的 goal/meta routine 轮；于是一次刷新会 stop 掉全部六个 kind loop，把在飞例程轮记录成 abandon（drivers.goal.consecutiveFailedRounds=4 且 lastRoundOutcome=not-evaluated，drivers.meta.lastRoundOutcome=stopped-mid-round）——同类的 worker-round 半边早已被这条推迟修好，例程轮这一群仍在它之外（硬规则 5b）。

本轮读数（drivers.goal.consecutiveFailedRounds）= `4`，采于 2026-12-17T18:10:05Z，由 meta-driver 机械采集。
涉及机制关键词：`decideRefreshDefer`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/driver-anchor.test.mjs plugin/test/anchor-refresh-routine-inflight.test.mjs` ⇒ 新用例证明「存在一条在飞例程轮时，自刷新判定返回 defer（不重启 anchor）且读数点名该例程」，同时既有 dispatch-store 推迟用例保持绿——两条一起 exit 0 才算修好；缺失该用例时命令非零。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Plan（落地形状）
1. **新增一份在飞影子**（不是第二套推迟）：`.quay/routine-round-inflight.json`，`driver-shared.ts` 里唯一一份读写实现
   （`markRoutineRoundInflight` / `clearRoutineRoundInflight` / `readRoutineInflightClassified`，pid 判定复用 kernel 的
   `pidAlive`，写入复用 kernel 的 `writeJsonAtomic`）。
2. **生产者**：`quality-gate-driver.ts` 的 `runRoutineWithWatchdog` —— quality / goal / meta **三个例程型 kind 共用**的
   那一处，例程 `run()` 期间声明、**例程自己结算**时清除（⛔ 不在「调用方放弃等待」时清：被看门狗放弃的例程可能还在跑，
   它正是自刷新会孤儿化的东西）。
3. **判据仍是同一个**：`driver-anchor.ts` 的 `decideRefreshDefer` 加一份并列输入 `routine`，与 dispatch store **共用同一个
   预算窗口**（`drivers.yml anchor.refresh_defer_max_ms`，⛔ 没有新字面量）。在飞例程轮 ⇒ `state=deferred-routine` 并
   **点名** `<kind>:<routine>`；`.quay/anchor.json refreshDeferred` 单列 `routineFileState` / `routines` / `routineStale`。
4. 三态纪律（硬规则 3b）：载体 `unreadable`/`malformed` ⇒ 独立取值 `routine-not-evaluated`（继续刷新 + 留痕，与
   `store-not-evaluated` 同口径）；`missing` = 本工作区没有这个生产者（not-applicable，⛔ 不当作「查过且确无」）；
   残留（pid 已死）⇒ **不**推迟（那份声明的承载者就是这个进程，pid 已死是可证明的「它不在了」），但计数照发。

## Evidence（worktree `gap-meta-deciderefreshdefer`，2026-12-18）

**AC 命令逐字实跑（exit 0）**：`node --test plugin/test/driver-anchor.test.mjs plugin/test/anchor-refresh-routine-inflight.test.mjs`
⇒ `tests 19 / pass 19 / fail 0`（既有 dispatch-store 推迟的 7 臂 + 停机等待 4 臂 + 本任务新增 6 臂，同一进程一起绿）。

**判据能取假（改坏实现 ⇒ 红）**：把 `decideRefreshDefer` 的 `routineLive` 强制成 `[]`（= 修前：只看 dispatch store）⇒
新文件 `pass 4 / fail 2`：AC②（`state` 应为 `deferred-routine` 却读到 `no-inflight`）与 AC③（夹具里 anchor **真的**刷新了，
日志无 DEFERRED、`anchor.json` 无 `routines`）同时红；两条负控制仍绿（说明红的是「在飞例程轮」这一支，不是别的东西）。

**写者→载体→读者同一条链**（AC① 臂）：例程在**自己的 `run()` 里**读载体，读到 `label=goal:goal-ring`、`kind=goal`、
`pid=<宿主 pid>`、`pidState=live`；例程结算后同一份载体仍是 `status=ok` 的空表（⛔ 不是「文件被删」冒充「跑完了」）。

**推迟读数（AC③ 臂，夹具 cap=60000ms）**：派发 store 空 + 在飞例程轮 ⇒ 无 `restarting anchor`、无 `replacement-called`；
日志一行 `AC-184 self-refresh DEFERRED — in-flight routine round(s) [goal:goal-ring] (routine carrier=ok, in-flight
routine round(s)=[goal:goal-ring]; dispatch entries=0; remaining=...ms of cap=60000ms) ... (state=deferred-routine)`；
`anchor.json.refreshDeferred = {state:"deferred-routine", fileState:"ok", entries:0, routineFileState:"ok",
routines:["goal:goal-ring"], routineStale:0, capMs:60000, remainingMs>0}`。
负控制①（同一夹具、载体改空表）⇒ `restarting anchor` 照常、读数 `no-inflight` + `routineFileState:"ok"` + `routines:null`。
负控制②（残留声明、pid 已死）⇒ 刷新照常、读数 `no-inflight` 且 `routineStale:1`。

**静态读数**：`npx tsc --noEmit -p .` exit 0；`import-graph-check.ts --check --root .` ⇒ `valueSccs=0 typeSccs=0 reverseEdges=0`
（本刀新增 `quality-gate-driver → driver-shared` 与 `driver-shared → kernel/{pid-alive,write-json-atomic}` 三条值边，未成环）；
`gitignore-runtime-coverage-check.ts` PASS（新载体落在 `.quay/` 的 per-file 块，⛔ 不进 `quay-runtime-artifacts.txt`）；
`carrier-registry-completeness` 7/7 pass（该载体的文件名不在 registry 谓词的名字集合里，⛔ 不制造一条无人读的登记）。

## ADR-007 暗轴
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0（`plugin/scripts/import-graph-check.ts --check --root .`，本 worktree 实跑 exit 0）
- L_G archguard: 该轴仍暗,理由:本刀只加一份运行时在飞影子与其读写，未改包/实体依赖结构，archguard 的 L_G 读数对本刀无增量信息

## Touches
- `plugin/scripts/driver-anchor.ts`
- `plugin/scripts/driver-shared.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/test/anchor-refresh-routine-inflight.test.mjs`
- `.gitignore`
- `tasks/gap-meta-deciderefreshdefer.md`