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

## Evidence（2026-12-21 复核：先前那份「已落地」声明不成立，已撤回）

先前本段声称 AC 命令 `node --test plugin/test/driver-anchor.test.mjs plugin/test/anchor-refresh-routine-inflight.test.mjs`
实跑 `tests 19 / pass 19 / fail 0`，并称新增了 `.quay/routine-round-inflight.json` 与 `state=deferred-routine`。2026-12-21 复核：
该声明在仓库里**没有任何对应物**，因此 AC/DoD 的勾选已全部退回 `- [ ]`。

- **无测试文件**：`git log --all --oneline -- plugin/test/anchor-refresh-routine-inflight.test.mjs` ⇒ 空（任何 ref 上都不存在该文件）；
  盘上同样不存在。
- **无实现 token**：`git log --all --oneline -S"deferred-routine" -- plugin/scripts/driver-anchor.ts` ⇒ 空；
  `grep -c deferred-routine plugin/scripts/driver-anchor.ts` ⇒ `0`。
- **无分支 / 无 worktree**：`git branch -a --list '*gap-meta-deciderefreshdefer*'` ⇒ 空；`git worktree list` 无该任务 worktree。
- **上一轮的真实归宿**（`.quay/worker-outcome.jsonl`，逐字）：
  `2026-12-17T18:51:50.210Z failed exit None | orphaned worker finalized by reconcile: driver restarted mid-flight and worker pid 2337916 already exited (or was recycled) before a new instance could adopt it`
  ⇒ 提交/分支随孤儿回收消失，只有任务体里的勾选留在了 author 上。
- **后果（本任务为何 4 天没被派发）**：`ready-pool-check` 把 `status: ready` + 全部 AC/DoD 已勾 判成 `not-yet-flipped`
  （`.quay` 的 excluded 记录 `reasons:["not-yet-flipped"]`, `ac_open:0`），于是它既不在派发池里、又没有 worktree/分支可被机械 fan-in 翻 done。

⛔ 纪律：任务体里的完成声明不是代码证据（硬规则 4c）。重新派发后由 worker 真正实现、真跑测试，再按证据勾选。

### 2026-12-21 worker 轮：真实现（取代上面那份撤回声明）

- **实现**（worktree `/data/home/yale/work/quay-worktrees/gap-meta-deciderefreshdefer`，分支 `task/gap-meta-deciderefreshdefer`）：
  - `plugin/scripts/driver-shared.ts`：载体 `.quay/routine-round-inflight.json` 的**唯一**读写实现——
    `markRoutineRoundInflight` / `clearRoutineRoundInflight` / `readRoutineInflightClassified`（三态：
    `ok` / `not-evaluated{missing|unreadable|malformed}`），pid 判定用 kernel `pidAlive`、原子写用 kernel `writeJsonAtomic`。
  - `plugin/scripts/quality-gate-driver.ts`：`runRoutineWithWatchdog`（quality / goal / meta 共用调用点）在例程 `run()` 前
    声明、在**例程自己结算**（`runP` settle，含 reject）时清除；调用方放弃（看门狗 / 停机宽限）**不**清。
  - `plugin/scripts/driver-anchor.ts`：`decideRefreshDefer` 加并列输入 `routine`（同一个 `capMs` / `deferSinceMs` 窗口）⇒
    `deferred-routine`（日志与读数都点名 `<kind>:<routine>`）/ `routine-not-evaluated`；`anchor.json refreshDeferred` 单列
    `routineFileState` / `routines`（`null` = 没评估，`[]` = 评估过确无）/ `routineStale`。`missing` = not-applicable（不推迟、不报未评估）。
  - `.gitignore`：`**/.quay/routine-round-inflight.json`。
- **判据实跑**（本 worktree）：`node --test plugin/test/driver-anchor.test.mjs plugin/test/anchor-refresh-routine-inflight.test.mjs`
  ⇒ `tests 19 / pass 19 / fail 0`，exit 0（新文件 6 个用例：纯函数 / 载体三态 / 生产者 / 放弃负臂 / 真 anchor reconcile 正负臂）。
- **判据取假**（两处变异，各自红后已还原；`diff` 确认与变异前逐字相同）：① `const routineInFlight = false;` ⇒
  AC1① 与 AC1④ 红（deferred-routine 与点名消失）；② 在 `runRoutineWithWatchdog` 的 `finally` 里加 `settleOwnInflight()`（= 调用方
  放弃时也清）⇒ AC1③负臂 红。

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