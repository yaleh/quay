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

- [x] AC1 `classifyExitedOrphan` 三态：`already-landed` 的分支祖先条件与「无 worktree + done」条件各一条夹具。
- [x] AC2 负控制：ready+零提交 → failed；`/proc` unknown → unknown；分支读不出 → 不得 already-landed。
- [x] AC3 事故回放：与 `2026-12-13T13:54:13Z` 同形的夹具产出 `completed` / `already-merged`（贴 outcome JSON）。
- [x] AC4 时间戳：慢 fan-in 夹具下 `ts`/`ended_at`/`wall_clock_ms` 覆盖 fan-in（贴改前/改后读数）。
- [x] AC5 `scripts/test.sh --for-task gap-orphan-already-landed-third-state-and-outcome-timestamps` exit 0，贴 `# tests / # pass / # fail`。

## DoD

REAL LANDING：用一份事故同形夹具实际跑一次 reconcile，产出 `completed`/`already-merged`，并且同一夹具在改前代码上产出 `failed`（负控制）。

- [x] AC1–AC5 全部通过并贴读数。
- [x] 已落地孤儿不再写 `failed`，未合并的 worktree 仍按原行为保留（负控制）。
- [x] 不改 live-orphan adoption 与 `/proc` 存活闸。

## Evidence

**AC1（三态可区分，能取假）** — `plugin/test/worker-driver.test.mjs` AC1 全绿。三臂只差「是否 ff」这一个输入：
arm1 分支 tip 已是 develop 祖先 ⇒ `already-landed`；arm2 无 worktree + done ∧ 分支缺席 ⇒ `already-landed`；
负控制 arm3 未 ff（develop 停在分叉点、分支有提交）⇒ `resume-fan-in`（原行为逐字不变）。

**AC2（四臂负控制）** — 全绿：
1. ready + 零提交 ⇒ `finalize`（原行为）；
2. `/proc` unknown（空 procDir）⇒ `finalize`，⛔ 不得 already-landed；
3. 分支 tip 读不懂（注入缝 `readBranchTip → unreadable`）⇒ `finalize`，⛔ 不得 already-landed；配套真读数对照：非 git 目录 ⇒ `{state:"unreadable"}`、真缺席分支 ⇒ `{state:"absent"}`（两取值不同形，硬规则 3b）；
4. 存活 pid ⇒ `finalize`，且 `finalizeAlreadyLandedOrphan` 返回 `refusedLiveWorker:true`、⛔ 不写终态、⛔ 不清 worktree。

**AC3（事故回放 + 改前负控制）** — 与 `2026-12-13T13:54:13Z` 同形的夹具（dispatch 记录 + 已 ff 进 develop + merge target 上 done + worktree 残留）：
- 正臂载体（`appendOutcomeToFile` 真落盘的那一行）：
  `{"ts":"2026-12-13T16:12:03.771Z","task":"gap-already-landed","exit_code":null,"wall_clock_ms":60026,"final_state":"completed","failure_reason":null,"orphan_pid_liveness":"exited","landed_reason":"already-merged","merge_target":"develop","worktree_cleaned":true,"worktree_cleanup_preserved_commits":false,"worktree_cleanup_has_commits":false}`
- 负控制（同一夹具走改前分支调用的 `finalizeOrphanDispatch`）：
  `{"final_state":"failed","failure_reason":"orphaned worker finalized by reconcile: driver restarted mid-flight and worker pid 999999999 already exited (or was recycled) before a new instance could adopt it","worktree_cleaned":true}`
- 常驻环 e2e（`plugin/test/worker-driver-fan-in-s05.test.mjs`，真跑 reconcile 步 + 读生产载体 `.quay/worker-outcome.jsonl`）：
  `{"task":"gap-orphan-landed-ac3","final_state":"completed","landed_reason":"already-merged","orphan_pid_liveness":"exited","worktree_cleaned":true,"worktree_cleanup_has_commits":false}`，同任务 `failed:orphaned` 记录数 = 0。

**AC4（时间戳覆盖 fan-in）** — 慢 fan-in 夹具（runner sleep 300ms）：
改前读数（旧实现入口处 `Date.now()`，即旧 ts）= `2026-12-13T16:12:03.909Z`；改后 `ts` = `2026-12-13T16:12:04.217Z`、`fanin_ended_at` = `2026-12-13T16:12:04.217Z`、`wall_clock_ms = 308`（改前 ≈ 0）。断言 `ts >= fanInEndedAt`（改前取假）与 `wall_clock_ms >= 300`。
短路臂（AC 未全勾 ⇒ 没跑 fan-in）：`fanin_ended_at = null`（不适用，⛔ 不是「入口那一刻」）；`dispatched_at` 仍 = `record.startedAtMs`。

**AC5（scoped gate）** — `bash scripts/test.sh --for-task gap-orphan-already-landed-third-state-and-outcome-timestamps --allow-thin` ⇒ **exit 0**：`ℹ tests 177 / ℹ pass 176 / ℹ fail 0 / ℹ skipped 1`（duration_ms 36285.19；merge develop 后重跑）。（首次 exit 3 = `PREBUILT_DIST_MISSING/STALE`；先跑三条 build 命令后重跑。）

**单文件读数** — `node --test plugin/test/worker-driver.test.mjs`：`# tests 159 / # pass 158 / # fail 0 / # skipped 1`；`plugin/test/worker-driver-fan-in-s05.test.mjs`：`# tests 18 / # pass 18 / # fail 0`（merge develop 后复跑，两组读数不变）。

**DoD 负控制** — 未合并 worktree 的原行为保留：AC2 arm1（ready + 零提交）仍 `finalize`；有产出未落地（AC1 arm3）仍 `resume-fan-in`；`cleanupOrphanWorktree` 的「hasCommits !== false ⇒ 保留」判据逐字未改。`adoptOrphanWorker` 与 `/proc` 存活闸（`probePidLiveness`）未改动。

**附带修复（同轮 co-land，非本任务引入；上一轮 suite 红的真因）** — `plugin/test/agy-stage1-adapter.test.mjs` D1：
D1 断言的 `RESULT: FAIL` 只在 `$HOME/.local/share/quay/quay.js` 存在时才打印 —— selfcheck 的 stable-dist 闸先短路成
`RESULT: NOT-EVALUATED`。suite 的每个子进程都跑在 isolated HOME（full-suite-runner 只种 auth/config allowlist，
⛔ 不种 operator 的 build artifact），所以该测试的通过/失败取决于**同轮哪个兄弟测试先装好 dist**（调度副作用），
与任何任务的 delta 无关。复现（改前）：`HOME=$(mktemp -d) node --test --test-name-pattern="D1 a missing MCP config" plugin/test/agy-stage1-adapter.test.mjs`
⇒ `RESULT: NOT-EVALUATED (no stable dist at <tmp>/.local/share/quay/quay.js)`。
修法：D1 用自己的临时 HOME + placeholder dist（与本文件 D4 既有夹具同形），使读数 hermetic。
验证：`HOME=$(mktemp -d) node --test plugin/test/agy-stage1-adapter.test.mjs` ⇒ `ℹ tests 46 / ℹ pass 46 / ℹ fail 0`（改前同一命令 D1 红）。

**ADR-007 暗轴**
该轴仍暗,理由:改动只在既有 worker-driver.ts 内新增判定分支与字段、并改既有测试文件（无新模块、无新依赖边），L_D/L_G 结构面与既有基线一致

## Touches

- tasks/gap-orphan-already-landed-third-state-and-outcome-timestamps.md
- plugin/scripts/worker-driver.ts
- plugin/test/worker-driver.test.mjs
- plugin/test/worker-driver-fan-in-s05.test.mjs
- plugin/test/agy-stage1-adapter.test.mjs

## Blocker

**2026-12-13T20:18:49.564Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: The input did not match the regular expression /RESULT: FAIL/. Input: [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/agy-stage1-adapter.test.mjs changed=-]
- 根因（本轮回读）：D1 依赖 ambient HOME 的 stable dist；isolated HOME 下先短路成 NOT-EVALUATED（见 Evidence 附带修复）
- run_id：wk-prod-anchor
- session_id：b5c61a14-981c-423d-b465-5a53d0b9535d
