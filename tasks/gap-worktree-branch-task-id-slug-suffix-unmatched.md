---
id: gap-worktree-branch-task-id-slug-suffix-unmatched
title: worktree 自然命名 task/<ID>-<slug> 不被 matcher 绑定：fan-in 静默跳过、任务卡
  not-yet-flipped（MU-01/MU-02 两次实例）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: plan
---
## Proposal

`plugin/scripts/fast-mode-telemetry.ts` 的 worktree→task 绑定只有两个方向：`exact`（basename / 去掉 `task/` 的分支短名 === task id）与 `prefix`（presented name 是 task id 的**真前缀**，`resolveTaskName` 的候选条件是 `t.startsWith(name)`）。worker 的自然命名 `task/<ID>-<slug>` 是**反方向**：presented name 比 task id 长。`exact` 失败；`prefix` 的 `t.startsWith(name)` 也失败（`"MU-02".startsWith("MU-02-permission-…") === false`）。结果：
- `worktreePathsForTask` 找不到 worktree ⇒ worker 退出时不跑 `runMechanicalFanIn`，只读主检出 `status=ready`，记 `exited-not-landed`；
- `ready-pool-check` 的 `notYetFlipped` 因 `hasLeftoverWorktree === false` 把同一任务排除为 `not-yet-flipped`；
- 依赖它的所有任务 `depsReady=false`，`pool` 归零，driver 空转。

两次真实实例（本机 claudecodeui，2026-12-18）：
- **MU-01**：原分支 `task/mu-01-shared-instance-entry-audit`（大小写 + slug 后缀），driver 记 `exited-not-landed`；手工改成精确 `task/MU-01` 后 32G fan-in 落地 `fdba0b8f`。
- **MU-02**：原分支 `task/MU-02-permission-contract-default-deny-ratchet`，AC 7/7、status ready；`.quay/worker-outcome.jsonl` @ 03:22:44 记 `final_state=exited-not-landed`, `failure_reason=task status=ready (not done)`, `mechanical_fan_in=null`, `fanin_ended_at=null`；`ready-pool-check --json` 显示 `excluded MU-02 reasons ["not-yet-flipped"] ac_open 0`，MU-03… 全部 `blockingDeps=MU-02`；同样的精确改名 + fan-in 临时绕过正在执行。

相关但**不重复**的既有任务：`gap-worktree-task-id-mismatch-defeats-leftover-worktree-exemption`（done）修的是**截断/前缀**方向（presented name 比 task id 短，`resolveTaskName` 返回 `prefix`）；本任务补的是**后缀**方向（presented name 比 task id 长），当前代码完全没有这个方向。`gap-task-branch-prefix-assumption-scattered-read-sites-orphan-enumeration-blind` 统一的是 read site；本任务只补 matcher 的方向。

## Plan

1. `worktreeMatchesTask(worktree, taskId)`：保留 exact（basename / 去 `task/` 的短名），新增**带边界**的后缀匹配 `short.startsWith(taskId + "-")`（basename 同理）；`MU-020-…` 不得命中 `MU-02`。
2. `resolveTaskName(name, taskIdSet)`：在 `exact` / `prefix` / `unmatched` / `ungrounded` 四值之外新增 `suffix`（恰好一个 `t` 满足 `name.startsWith(t + "-")`）；多个候选（如 task ids `MU-02` 与 `MU-02-foo`，name `MU-02-foo-bar`）判 `unmatched`，不猜测；`exact` 优先。
3. `resolveWorktreeTaskId` 使用上述两函数；核对 `worker-driver.ts` 的 `worktreePathsForTask`/`worktreeExists`、`ready-pool-check.ts` 的 `notYetFlipped`、`enumerateTaskWorktree…`/`superseded-reclaim` 全部走这一个判断源，不新增第二份名字解析。
4. 测试：red-first 用 MU-02 真实形态；边界/歧义/detached-HEAD 负控；集成测 `ready-pool-check` 不再把 suffix-worktree 任务列为 `not-yet-flipped`，`worktreePathsForTask` 返回该 worktree；既有 truncation 方向测试保持绿。
5. 落地后按 AC6 做真实读数；若本轮没有真实 suffix 实例，明确记录“fixture 证明实现，生产读数未取到”，不冒充。

## Implementation notes（落地后补写）

- 单一判断源未新增第二份解析：`worktreeMatchesTask` 派生的内部谓词 `nameBindsTask(name, taskId, taskIdSet)` 同时服务 basename 槽与分支槽；`resolveTaskName` / `resolveWorktreeTaskId` 是唯一的名字→id 判定，`worker-driver`（`worktreePresentForTask` / `worktreePathsForTask` + async）、`ready-pool-check.notYetFlipped`、`enumerateTaskWorktreeRefs`（⇒ `enumerateTaskWorktreeTasks` / superseded reclaim）全部经由它们。
- `worktreeMatchesTask` 第三个参数 `taskIdSet` **接地** suffix 臂，三态分明：省略 = 纯形状问题（边界成立即真）；给非空集 = 名字必须能反解回 `taskId`（歧义名谁都不认领、精确绑到别人的名字不冒充）；给空集 = 库读到了但没有可接地的 id ⇒ suffix 臂贡献为零（与 truncation 臂同一条 fail-closed 规则）。**理由**：若 suffix 臂在歧义时也无条件成立，`cleanupOrphanWorktree` 会把**别人的** worktree 当成残留删掉（`worktreePathsForTask` 是它的唯一来源）。
- 优先级固定为 `exact` > `prefix` > `suffix`（`resolveWorktreeTaskId` 三遍扫描），避免任何调用方自行重导。

## AC

- [ ] AC1 red-first：fixture 使用 `task/MU-02-permission-contract-default-deny-ratchet` + `MU-02`；修复前 `worktreeMatchesTask` 为 false、`resolveWorktreeTaskId` 为 unmatched（测试必须红），修复后均绑定 `MU-02`。
- [ ] AC2 边界/负控：`task/MU-020-foo` 不绑定 `MU-02`；`task/MU-02` 精确；`task/MU-02-foo` 绑定；空名、无 branch 的 detached HEAD、无 `task/` 前缀等 fail-closed 形态不误匹配。
- [ ] AC3 歧义：task ids `MU-02` 与 `MU-02-foo`，name `MU-02-foo-bar` ⇒ suffix 方向两候选 ⇒ `unmatched`，不猜测；name `MU-02-foo` ⇒ `exact`；既有 `prefix` 方向测试不回归。
- [ ] AC4 消费者集成：带 `task/<ID>-<slug>` worktree 的任务在 `ready-pool-check --json` 中不再被列为 `not-yet-flipped`；`worktreePathsForTask` 返回该 worktree；`exited-not-landed` + `mechanical_fan_in=null` 不再由“找不到 worktree”触发。
- [ ] AC5 `bash scripts/test.sh --for-task gap-worktree-branch-task-id-slug-suffix-unmatched --allow-thin` 退出 0；`anti-drift-touches-check.ts` 报告所有实际变更在 Touches 内；类型检查通过；既有测试不删不跳。
- [ ] AC6 生产读数：在真实 worktree（带 `task/<ID>-<slug>` 分支）上运行 `ready-pool-check --json` / matcher，记录带 suffix 的 worktree 是否正确绑定；若执行窗口没有真实 suffix 实例，明确写“fixture 证明实现，生产读数未取到”，不冒充。

## Definition of Done

- matcher 的 suffix 方向真实落地在 `plugin/scripts/fast-mode-telemetry.ts`（必要时 `plugin/scripts/worker-driver.ts`），不是只加测试或注释。
- AC1–AC4 的 red-first 与正/负控在 scoped suite 绿；AC5 的 anti-drift/typecheck 通过。
- AC6 的真实读数写进任务体；没有真实实例时明确标未取到，不冒充。
- 不改变项目 profiles、worker 启动名或 CLI 契约；只修 matcher 的绑定方向。

## Touches

- plugin/scripts/fast-mode-telemetry.ts
- plugin/scripts/ready-pool-check.ts
- plugin/scripts/worker-driver.ts
- plugin/test/fast-mode-telemetry.test.mjs
- plugin/test/ready-pool-check-s02.test.mjs
- plugin/test/worker-driver.test.mjs
- tasks/gap-worktree-branch-task-id-slug-suffix-unmatched.md
