---
id: gap-meta-goaldriverroutines
title: goal 环的 gap-filer spawn 仍是 spawnSync：一轮即可按住共享 anchor
  事件循环（spawn_cap×gap_worker_timeout_ms），连带停掉全部 kind 的心跳
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
goalDriverRoutines 装配的 goal-ring 经 spawnGapWorker 用同步 spawnSync 等待 gap-filing LLM agent，阻塞共享 anchor 的整个事件循环，并使 runRoutineWithWatchdog 的 setTimeout 看门狗无法 fire（与 gap-meta-runroutinewithwatchdog 修复的 quality 同类缺陷，goal 路径未修）。

本轮读数（drivers.goal.staleSecs）= `2895`，采于 2026-12-04T15:50:26Z，由 meta-driver 机械采集。
涉及机制关键词：`goalDriverRoutines`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --experimental-strip-types --test plugin/test/goal-driver-nonblocking-spawn.test.mjs` ⇒ 用 `--gap-worker-cmd` 注入一个 sleep 的假 gap-filer，断言它运行期间 goal-ring 不等待其退出即完成本轮并写出新 round 记录、且同进程 setTimeout 正常触发（事件循环未被阻塞；对修复前的 spawnSync 实现该断言必红）。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-driver-nonblocking-spawn.test.mjs (new)`
- `plugin/test/goal-driver-s02.test.mjs`
- `plugin/test/goal-driver-s14.test.mjs`
- `plugin/test/goal-sufficiency-followup.test.mjs`
- `tasks/gap-meta-goaldriverroutines.md`

## Implementation

修的是**既有机制**（单一入口 `spawnGapWorker`，两个调用点 `runGapSpawnPass` 与 `runSufficiencyFollowupPass` 共用），⛔ 没有新增并行的 spawn 路径：

- `spawnGapWorker`：`spawnSync`（等它退出）→ **detached + 文件 stdio + unref** 的「只起不等」。父进程拿到 pid 即返回；子进程 stdout/stderr 直写 `<root>/.quay/goal-gap-spawn-logs/<ISO>-<pid>-<seq>-<label>.log`（`*.log` 已由 `.gitignore` 的 `*.log` 规则覆盖），退出 footer（code/signal/timedOut）与超时 SIGKILL（`kill(-pid)` 按进程组，detached 才杀得干净）由一条 **unref 的后台监督链**负责。
- `spawn` 失败同步可判：uv_spawn 失败时 Node 不填 `child.pid` ⇒ `launched` / `spawn-failed` 是枚举而非布尔（硬规则 3b），错误详情由 `error` 事件补进日志。
- 读数面随之调整：`gap_spawns[]` 与 `sufficiency_stall.outcomes[]` 记**发起**读数（`state`/`pid`/`error`/`logPath`），⛔ 不再带 `exitCode`/`stdout`/`timedOut` —— 写轮记录时子进程还在跑，恒 null 的字段与「没跑起来」同形（硬规则 3b/4）。
- 充分性信号的 `filedAt`：由「exitCode===0 才记」改为「**发起即消耗** + 后台 `onExit` 读到超时/非零退出时退回 null（重读-改-写，且仅当该 goal 的裁决实例仍是同一个）」。结论与旧实现一致（失败的信号不消耗唯一一次机会），只是结论晚一拍到达；退回方向是保守的（漏退 = 不重试，⛔ 不会变成重复派发）。

## 判据与负控制（实测，均可复跑）

- 正：`node --experimental-strip-types --test plugin/test/goal-driver-nonblocking-spawn.test.mjs` ⇒ `1 pass / 0 fail`，单测 1530ms，`real 0m2.208s`（假 gap-filer 要睡 30s）。三个直接量：①本轮墙钟 < 15s；②轮记录写出的**那一刻**，记录里的 pid 仍存活（`kill -0` 成功）；③同进程 `setTimeout(…, 200)` 在窗口内触发。
- 负（判据能取假）：把 `spawnGapWorker` 临时改回 spawnSync（其余不动）后跑同一条命令 ⇒ 红在**第一**条断言：`AssertionError: 本轮 31527ms 必须 < 15000ms（假 gap-filer 要睡 30s）`，`real 0m32.2s`；用 `git checkout -- plugin/scripts/goal-driver.ts` 还原后转绿。
- 回归：`goal-driver*.test.mjs` + `goal-sufficiency*.test.mjs` + `meta-driver*.test.mjs` 共 410 项全绿；`npx tsc --noEmit` 无输出；scoped gate（`scripts/test.sh --for-task gap-meta-goaldriverroutines --allow-thin`）exit 0。

## Architecture axis (ADR-007)

该轴仍暗,理由:本次改动是进程 spawn 语义（同步等待→detached 只起不等）与轮记录读数形状，不改变包依赖结构/架构形状，archguard 在此无增量读数可采。
