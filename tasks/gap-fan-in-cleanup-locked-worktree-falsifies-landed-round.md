---
id: gap-fan-in-cleanup-locked-worktree-falsifies-landed-round
title: fan-in cleanup 对 harness 锁定的 worktree 单 --force 必然 exit 128：已 ff 落地且已
  flip done 的轮次被记成 exited-not-landed（2027-01-01 实测 5/5，worktree 位置 × cleanup 结果
  2×2 零例外）
status: ready
labels:
  - gap
  - defect
  - driver
  - worker
  - fan-in
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**一句话**：worker 若用 Claude Code 自己的 worktree 隔离（`EnterWorktree`，落在 `<root>/.claude/worktrees/<task>`），该 worktree **带 session 锁**；quay 的 disposal 只有单个 `--force`，git 对 locked worktree 一律拒绝（exit 128）⇒ cleanup 必失败；而 landing 判定把「残留 worktree」当**落地证伪项** ⇒ 一个 ff 已落地、flip-done 已成功的轮次，被写进唯一的落地载体 `worker-outcome.jsonl` 为 `exited-not-landed`。

### 读数 1（求值根 `/data/home/yale/work/wesep-js`，2027-01-01，run_id `wk-prod-anchor`）

当天 38 份 `.quay/fan-in-*.log` 按「worktree 位置 × cleanup exit」分组，**零例外**：

```
plain-wt | cleanup=0: 33    (worktree 在 /data/home/yale/work/wesep-js-worktrees/<task>)
claude-wt | cleanup=1:  5   (worktree 在 /data/home/yale/work/wesep-js/.claude/worktrees/<task>)
```

5 个失败样本，逐个核过 `worker-outcome.jsonl`：

| task | fan-in cleanup | mechanical_fan_in.outcome | landedSha 是 develop 祖先 | 磁盘 status | worker-outcome.final_state |
|---|---|---|---|---|---|
| gap-cascade-v2-e2e | exit 1（wall_ms 6） | landed | 是 | done | exited-not-landed |
| gap-decision-checker-report-only-default | exit 1 | landed | 是 | done | exited-not-landed |
| gap-decision-stage-scoring | exit 1 | landed | 是 | done | exited-not-landed |
| gap-decision-stage-states | exit 1 | landed | 是 | done | exited-not-landed |
| gap-pit-separation-selection-probe | exit 1 | landed | 是 | done | exited-not-landed |

五条的 `failure_reason` 逐字都是 `leftover worktree task/<id> still present`；而同一条记录的 `mechanical_fan_in.outcome` 是 `landed` 且带 `landedSha`。两个字段互相矛盾，且在同一个 JSON 对象里。

### 读数 2（git 行为，临时仓库实测）

```
$ git worktree lock --reason "claude session x (pid 1)" ../wt
$ git worktree remove --force ../wt
fatal: cannot remove a locked working tree, lock reason: claude session x (pid 1)
use 'remove -f -f' to override or unlock first
exit=128

$ git worktree unlock ../wt && git worktree remove --force ../wt   ⇒ exit=0
$ git worktree remove --force --force ../wt                        ⇒ exit=0
```

`cleanup` 步的 `wall_ms: 6` 与 exit 128 一致：git 立刻拒绝，不是超时、不是竞争。

### 机制链（文件:行）

1. worker 用 harness 的 worktree 隔离建出 `.claude/worktrees/<task>`，该 worktree 被 **lock**，lock reason 里带 `claude session <task> (pid …)`。
2. `plugin/scripts/worker-fan-in.ts:6210`：`git -C <root> worktree remove --force <wt>` —— 单 `--force` ⇒ 128。同一步的 `git branch -D task/<id>` 也失败（分支仍被这个 worktree 占用）⇒ 分支一起残留。
3. `plugin/scripts/worker-driver.ts:2512` 的 `computeLandingState`：即使已经拿到 ff 结果的 `landedSha`，分支里仍然 `if (worktreePresent === true) failedParts.push("leftover worktree …")`（:2528）⇒ `failed`。
4. `computeOutcome`（`plugin/scripts/worker-driver.ts:1103`）把 `landed !== true` 映射成 `final_state = "exited-not-landed"`。

### 为什么这是缺陷，而不是「诚实的 fail-closed」

`landedSha` 是 **ff 之后**读到的合并目标提交，它的祖先关系就是「落地」这件事本身；「残留 worktree」是**清理**这件事的读数。把清理读数当落地证伪项，等于让一个下游动作的成败去改写一个已经发生的事实。:2527 的 `verifiedBy` 字符串自己写着判据是「landedSha is <branch> tip/ancestor ∧ no leftover worktree」——两个本来不同的量在这里被合成了一个。

### 影响面

- 唯一落地载体说谎：`exited-not-landed` 被 `plugin/scripts/rework-predictors.ts:94`/`:105` 的 `NON_LANDED_STATES` 计入 non-landed ⇒ 返工/未落地率被这 5 条抬高，且会进 dashboard / observation 的同一族读数。
- 工作树卫生：worktree 目录 + `task/<id>` 分支双双残留（核过：`gap-cascade-v2-e2e`、`gap-decision-stage-scoring` 的分支当时仍在，后者 worktree 目录也还在）。
- **不**触发重复派发：blocker 投影 `statusSource:"merge-target"`、`statusPreserved:true` 保住了 status=done。所以这是**读数缺陷**，不是派发缺陷。
- 覆盖面是 9 个调用点（见 Plan），不是一处。

### 已有相关任务与差别

`gap-fan-in-lock-recheck-worktree-absent-already-landed`、`gap-orphan-already-landed-third-state-and-outcome-timestamps`、`gap-goal918-blockernote-replays-stale-status-unlands-landed-task`、`gap-fan-in-flip-done-already-done-not-landed` 都处理过「已落地被记成未落地」的**别的成因**（持锁复核缺失、主检出旧快照回写 status、flip 早于 ff）。本条是**disposal 本身在 locked worktree 上必失败**这一新成因，且本仓没有任何一处写过 `worktree unlock`（grep 零命中）。

## Plan

1. **disposal 收口，一处实现**：新增共享叶子 `plugin/scripts/worktree-disposal.ts`，导出 `disposeWorktree({root, path, branch?, timeoutMs?})`：先 `git worktree unlock <path>`（best-effort：非 locked 时 exit≠0 可忽略，但 stderr 必须留进结果），再 `git worktree remove --force --force <path>`，再可选 `git branch -D <branch>`。返回三态可区分：`removed:true` / `removed:false`+具名 stderr / 读不懂（git 不可用）。⛔ 读不懂不得与 `true` 同形（硬规则 3b）。
2. **改 9 个调用点**（⛔ 不是改一处）：`worker-fan-in.ts:6210`、`worker-fan-in.ts:6966`、`worker-fan-in.ts:6982`、`worker-driver.ts:1982`、`worker-driver.ts:2204`、`integration-batch-merge.ts:1053`、`slice-readings.ts:498`、`goal-driver.ts:3512`、`goal-driver.ts:3608`。每处贴「改前 / 改后」同一命令的读数。
3. **落地判定去耦**：`computeLandingState` 的 `landedSha != null` 分支**不再**用 `worktreePresent` 证伪；把 cleanup 变成并列的**独立读数**（新增字段，如 `cleanup:{worktreePresent, removed}`）随结果带出，`computeOutcome` 据此仍写 `completed`，cleanup 失败只写进该记录自己的字段。⛔ 不新增 `final_state` 词表取值，`assertFinalState` 不动。
   **⛔ 不得顺手放宽的另一半**：`landedSha == null` 的 status-based 分支判据逐字不变（status=done ∧ 无残留），并用负臂测试证明它没被放宽。
4. **测试用真实 git，不用 seam 回显**：tmp 里 `git init` + `worktree add` + **真** `git worktree lock`，跑产物 helper：
   - 正臂：`removed:true`；
   - 负臂：把 unlock 步骤关掉 ⇒ 回到 128（证明正臂测的是 unlock 这一步）；
   - 判定臂：`computeLandingState(…, landedSha=祖先)` 且 worktree 在 ⇒ 不再 `failed`；`computeLandingState(root, task, null)` 且 status=ready ⇒ 仍 `failed`。
5. **5b 清扫**：把本仓**全部** `worktree remove` 调用点（grep 计数，不止上面 9 处）逐个判「该不该走 helper」，不该的写明理由；贴命中数与前 3 条实际内容。
6. **发布边界（本任务不改实现，但必须写进任务体）**：别的项目跑的是安装版（wesep-js 是 `quay 0.39.0` 的 `plugin/scripts/dist/*`），本修复要经过 release 才会影响它们；wesep-js 那 5 条历史 `exited-not-landed` 记录**不回写**（记录是历史的，改读取侧即可）。

## AC

- [ ] **正臂**（真实 git，非 fixture）：临时仓库里 `git worktree lock` 后，`disposeWorktree` 返回 `removed:true`；贴命令与 exit code。
- [ ] **负臂**：同一输入下关掉 unlock（或 `unlock:false`）⇒ `remove` exit 128，返回 `removed:false` + 逐字 stderr。证明 1 号臂测的是 unlock 这一步。
- [ ] **判定正臂**：`computeLandingState(root, task, <develop 祖先 sha>)` 在 worktree 仍存在时**不返回 failed**，且结果里带独立的 cleanup 读数；`computeOutcome` 写成 `completed`（贴 JSON 片段）。
- [ ] **判定负臂（防放宽）**：`computeLandingState(root, task, null)` + status=ready + worktree 在 ⇒ 仍 `failed`。
- [ ] **9 个调用点全部走 helper**：贴改后 `grep -rn '"worktree", "remove"' plugin/` 的计数（应为 1，只在 helper 内）与改前计数 9，并给每处一行说明。
- [ ] **5b 读数**：同一原则（删 worktree 前先 unlock / 用 `-f -f`）在本仓其它适用点的命中数 + 前 3 条实际内容。
- [ ] `node scripts/test.sh --for-task <本任务 id>` 通过，贴末 20 行。

## DoD

- 代码经 fan-in ff 落到 develop（不是只推分支）。
- 上面 7 条 AC 的读数都在任务体里（文件路径 + 命令 + 输出），不是「已实现」。
- 任务体明确写着：**安装版（0.39.0 等）要等下一次 release 才带上本修复**；wesep-js 侧 5 条历史 `exited-not-landed` 记录保持原样、不回写。
- 不改 `assertFinalState` 词表；不新增 `final_state` 取值。
- 新建的测试文件若不在 Touches 内，经 `task_write` 补进 Touches（⛔ 不靠手改任务文件）。

## Touches

- plugin/scripts/worktree-disposal.ts
- plugin/scripts/worker-fan-in.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/integration-batch-merge.ts
- plugin/scripts/slice-readings.ts
- plugin/scripts/goal-driver.ts
- plugin/test/worker-driver.test.mjs
- plugin/test/fan-in-driver-mechanical-orchestration.test.mjs
- tasks/gap-fan-in-cleanup-locked-worktree-falsifies-landed-round.md