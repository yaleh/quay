---
id: gap-orphan-already-landed-third-state-and-outcome-timestamps
title: orphan reconcile：已落地（已 ff 进 merge target）单列 already-landed 第三态；resumed
  fan-in 的 ended_at/wall_clock_ms 取真实终点
status: ready
labels:
  - gap
  - defect
  - driver
  - worker
parent: null
children: []
extra: {}
---
## Finding

**问题一（假 failed）**：2026-12-13T13:51:14Z `gap-routine-semantic-dedup-scan-derivebasecommit-pair` 已 ff 进 develop 并翻 done；13:51:37Z anchor 的 AC-184 源码自刷新在 fan-in 收尾前打断 driver，dispatch 记录未清。13:54:13Z 新 driver 的 `shouldResumeExitedOrphan()`（`plugin/scripts/worker-driver.ts:6322`）只认 `taskBranchHasCommits === true`，而 `git log develop..task/<id>` 在 ff 后为空 ⇒ `finalizeOrphanDispatch()` 写 `failed: orphaned`，并 `cleanupOrphanWorktree()` 删掉已落地的 worktree/branch。载体读数：`.quay/worker-outcome.jsonl` 的 `ts=2026-12-13T13:54:13.338Z`、`failure_reason="orphaned worker finalized by reconcile…"`；同一任务在 `develop` 上 status=done，代码 `f85317822` 已在 develop 上。

**问题二（时间戳错位）**：`resumeExitedOrphanFanIn()`（同文件 `:6417`）在入口就取 `const endedAtMs = Date.now()`，但 fan-in 在之后才跑。`gap-routine-semantic-dedup-scan-parseargv-six-contracts` 的记录 `ts=13:54:13.452Z`，而其 `mechanical_fan_in.lockAcquireEpoch` 对应 `14:10:56Z` ⇒ `ts`/`ended_at`/`wall_clock_ms` 都不含 fan-in，与注释「ended_at 含整段 fan-in」相反。

**成本**：约 1–2 小时。

### 改法（具体到函数与判据）

1. 把 `shouldResumeExitedOrphan()` 改成三态 `classifyExitedOrphan(): "resume-fan-in" | "already-landed" | "finalize"`：
   - `/proc` liveness 不是 `exited` ⇒ `finalize`（存活闸不动）；
   - `readTaskStatusAtRef(root, mergeTarget, taskId) === "done"` 且（`task/<id>` 分支缺失，或分支 tip 存在且 `isShaAncestorOfBranch(root, tip, mergeTarget) === true`）⇒ `already-landed`；
   - worktree 存在且 `taskBranchHasCommits(root, taskId) === true` ⇒ `resume-fan-in`；
   - 其余 ⇒ `finalize`。`mergeTarget` 用 `resolveTaskMergeTarget(taskId, root)`。
2. `reconcileOrphanDispatches` 的 `already-landed` 分支：append 终态 `final_state:"completed"`、`landed_reason:"already-merged"`，保留 `orphan_pid_liveness`；`cleanupOrphanWorktree(..., {finalState:"completed", exitCode:0})`；`removeDispatchRecord()`；不进重试计数。
3. `resumeExitedOrphanFanIn()`：fan-in 返回后再取 `endedAtMs`，并给 `fanin_ended_at` 赋值；`dispatched_at` 仍取 `record.startedAtMs`。

### 负控制（若判据为假则结果不同）

- 任务 ready + 分支有提交 ⇒ 必须走 `resume-fan-in`，不得 `already-landed`。
- 任务 ready + 分支零提交 + worktree 存在 ⇒ 仍是 `finalize`/`failed`（原行为逐字不变）。
- `/proc` 读不到（`unknown`）⇒ 仍走 `finalize` 的 `unknown` 措辞，不得 `already-landed`。
- `task/<id>` tip 不可读（git 失败）⇒ 不得 `already-landed`（读不懂 ≠ 已落地）。

### 验证读数

- 事故回放夹具（dispatch 记录 + `task/<id>` 是 develop 祖先 + merge target 上任务 done + 无 worktree）：outcome 为 `completed`/`landed_reason=already-merged`，并带 `worktree_cleaned` 读数。
- 慢 fan-in 夹具：`ts >= fan-in 结束时刻`，`wall_clock_ms >= fan-in 时长`（用 `fan_in_lock_wait_ms` + suite 时长对照）。
- `node --test plugin/test/worker-driver.test.mjs`：贴 `# tests / # pass / # fail`。

## AC

- [ ] AC1 `classifyExitedOrphan` 三态：`already-landed` 的分支祖先条件与「无 worktree + done」条件各一条夹具。
- [ ] AC2 负控制：ready+零提交 → failed；`/proc` unknown → unknown；分支读不出 → 不得 already-landed。
- [ ] AC3 事故回放：与 `2026-12-13T13:54:13Z` 同形的夹具产出 `completed` / `already-merged`（贴 outcome JSON）。
- [ ] AC4 时间戳：慢 fan-in 夹具下 `ts`/`ended_at`/`wall_clock_ms` 覆盖 fan-in（贴改前/改后读数）。
- [ ] AC5 `scripts/test.sh --for-task gap-orphan-already-landed-third-state-and-outcome-timestamps` exit 0，贴 `# tests / # pass / # fail`。

## DoD

REAL LANDING：用一份事故同形夹具实际跑一次 reconcile，产出 `completed`/`already-merged`，并且同一夹具在改前代码上产出 `failed`（负控制）。

- [ ] AC1–AC5 全部通过并贴读数。
- [ ] 已落地孤儿不再写 `failed`，未合并的 worktree 仍按原行为保留（负控制）。
- [ ] 不改 live-orphan adoption 与 `/proc` 存活闸。

## Touches

- tasks/gap-orphan-already-landed-third-state-and-outcome-timestamps.md
- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver.test.mjs
- plugin/test/worker-driver-fan-in-s05.test.mjs
