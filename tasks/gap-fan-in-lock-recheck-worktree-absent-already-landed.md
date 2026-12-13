---
id: gap-fan-in-lock-recheck-worktree-absent-already-landed
title: fan-in 持锁后复核 worktree：缺失且 merge target 上任务已 done ⇒ landed-already；未 done
  ⇒ worktree-absent（消除 ENOENT 红步与重复 suite）
status: ready
labels:
  - gap
  - defect
  - fan-in
  - driver
parent: null
children: []
extra: {}
depends_on:
  - gap-orphan-already-landed-third-state-and-outcome-timestamps
---
## Finding

**双 fan-in 的 ENOENT 红步**：2026-12-13 的 `gap-routine-semantic-dedup-scan-parseargv-six-contracts`，一次 fan-in 在 13:51:15Z 起等锁 13 分钟、13:51:40Z merge-develop 成功后于 14:07:26Z 完成 flip/ff/cleanup；另一次同名 fan-in 在 14:07:52Z 拿到锁时 worktree 已被 cleanup 删除，`merge-develop` exit 128：`fatal: cannot change to '/data/home/yale/work/quay-worktrees/gap-routine-semantic-dedup-scan-parseargv-six-contracts': No such file or directory`；14:10:56Z 又重复一次。

`plugin/scripts/worker-fan-in.ts:3965`（`acquire-fan-in-lock`）与 `:4345`（`merge-develop`）之间没有 worktree/已落地复核；锁等待实测可达 10–25 分钟，足以让赢家把 worktree 清掉。后果是红色 step、重复 suite 尝试与台账噪声（不是任务失败，但会误导 triage）。

**成本**：约 1 小时。

### 改法

在 `acquire-fan-in-lock` 成功之后、`merge-develop` 之前加复核：

- `fs.existsSync(worktree) === false` 时，读 `fetchTaskStatusAtRef(root, mergeTarget, task)`（`plugin/scripts/task-schema.ts` 已有单一实现）：
  - status === `done` ⇒ 返回独立 verdict `landed-already`，带 `landedSha = git rev-parse <mergeTarget>`，不跑 suite、不写红色 step；
  - 其它/读不出 ⇒ `fail("worktree-absent", {reason})`，reason 点名 worktree 与 status（读不出写 not-evaluated）。
- 正常路径（worktree 存在）逐字不变；cleanup 与 release-lock 不动。

### 负控制（若判据为假则结果不同）

- worktree 存在 ⇒ 走原 `merge-develop` 路径，suite 照跑。
- worktree 缺失 + task 非 done/读不出 ⇒ `worktree-absent`，不得判 `landed-already`，也不得判 suite-red。
- merge target 为 goal 分支时同样用 `resolveTaskMergeTarget`，不得硬编码 develop。

### 验证读数

- 夹具：锁被占 + 等锁期间 worktree 被删除 + task done ⇒ step trace 中无 `merge-develop`、verdict=`landed-already`；不出现 `exit 128`。
- 负控制夹具：worktree 缺失 + task ready ⇒ `worktree-absent`（贴 reason）。
- `node --test plugin/test/worker-driver-fan-in-s06.test.mjs` 贴 tests/pass/fail。

## AC

- [ ] AC1 持锁后复核 worktree，产出 `landed-already` / `worktree-absent` 两个独立 verdict。
- [ ] AC2 负控制：worktree 缺失 + 非 done 不得 `landed-already`；worktree 存在路径逐字不变。
- [ ] AC3 事故回放：双 fan-in 夹具的第二次不再产生 `merge-develop exit 128`（贴 step trace）。
- [ ] AC4 `scripts/test.sh --for-task gap-fan-in-lock-recheck-worktree-absent-already-landed` exit 0。

## DoD

REAL LANDING：在同一夹具上实际跑两次 fan-in（第二次等锁期间删 worktree），第二次以 `landed-already` 或 `worktree-absent` 收敛，且 step trace 无 ENOENT。

- [ ] AC1–AC4 通过并贴读数。
- [ ] 新增 verdict 不并入既有词表（不得把 `landed-already` 写成 `landed`，硬规则 3b）。

## Touches

- tasks/gap-fan-in-lock-recheck-worktree-absent-already-landed.md
- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-driver-fan-in-s06.test.mjs
