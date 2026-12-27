---
id: gap-meta-rundraft-pass-cherry-pick-to-develop
title: draft-commitment reading pass 只在 goal/GOAL-926：在 develop 上 cherry-pick
  b5db521e1 并让生产轮真的写出读数（AC-1051 交付半）
status: ready
labels:
  - gap
  - delivery
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
goal_ac: AC-1051
---
**PARKED**（2026-12-27 worker 轮｜⛔ 不是任何人的裁定，只是机械停放信号）本任务在当前派发路径上结构上不可落地：`goal_ac: AC-1051` 把落点解析到 goal 分支，而机制 `b5db521e1` 早已在该分支上 ⇒ 0/3 AC 可满足（读数见 `## Evidence`）。解锁需一次人裁，两条已实测可用的路见 `## Evidence` §3；解除停放 = 删掉本行再 `task_write`。
**type:** proposal

## Proposal

GOAL-926 的 draft-commitment reading pass 已实现并测试绿，但只存在于 `goal/GOAL-926` / `task/gap-meta-rundraftcommitmentreadingpass`：提交 `b5db521e1`（单 commit，`plugin/scripts/goal-driver.ts` +211 行）未进 develop/主检出，生产 goal-driver 因此从不写 `.quay/goal-draft-commitment-reading.json`，AC-1051 连续 12 轮 exit 1。本任务在 develop 上 cherry-pick 该单 commit 并正常落地；⛔ 不 merge 整条 goal 分支，⛔ 不改任何 AC/阈值，⛔ 不手写读数。2026-12-27：AC1 原措辞“落地后”误触 `unsatisfiableUnannotatedAc` 闸，已改为“完成后”，验收语义不变。

## AC

- [ ] AC1｜在从 develop 分出的任务分支上 `git cherry-pick -x b5db521e1`；冲突按上下文解；完成后 `git show develop:plugin/scripts/goal-driver.ts | grep -c runDraftCommitmentReadingPass` ≥1，且 `git diff b5db521e1` 的内容等价（贴新 commit sha、diff stat 与 grep 计数）。原 sha 不会成为 develop 的祖先，判据按内容而非祖先。
- [ ] AC2｜落地提交只含 `plugin/scripts/goal-driver.ts`（或该 commit 自带的测试文件，如存在）；`git show --stat` 贴出；未改 goals/、未改 AC/阈值、未 merge goal 分支。
- [ ] AC3｜主检出同步 develop 后，下一条跑满的 goal 轮落 `.quay/goal-draft-commitment-reading.json`（`generatedAt` 可解析、`evaluated:true`）；若该轮被截断，贴截断读数并等下一轮；⛔ 不手写。

## DoD

真实落地 = develop 与主检出的 goal-driver 都含 `runDraftCommitmentReadingPass`，且生产轮真的写出 evaluated:true 的读数；cherry-pick 只带这一处机制，未把整条 goal 分支带入。

## Touches

- plugin/scripts/goal-driver.ts
- tasks/gap-meta-rundraft-pass-cherry-pick-to-develop.md

## Evidence（2026-12-27 worker 轮｜⛔ 0/3 AC 勾选：本任务在当前派发路径上结构上不可落地）

worktree `/home/yale/work/quay-worktrees/gap-meta-rundraft-pass-cherry-pick-to-develop`，分支 `task/gap-meta-rundraft-pass-cherry-pick-to-develop`，分叉自 `goal/GOAL-926`，已两次 `merge develop`（HEAD 含 `develop` = `e461cd575`）。

### 0. 结论：缺的不是实现，是「到 develop 的那一步」

本任务带 `goal_ac: AC-1051` ⇒ 落点被解析成 goal 分支，而机制 `b5db521e1` **本来就在 `goal/GOAL-926` 上**：

```
resolveTaskMergeTargetDetail("gap-meta-rundraft-pass-cherry-pick-to-develop", "/data/home/yale/work/quay")
⇒ {"mergeTarget":"goal/GOAL-926","goalId":"GOAL-926","reason":"goal-branch"}
```

⇒ ①本分支上的 cherry-pick 零内容差（§2）；②driver 的 fan-in 只把本分支并回 goal 分支；③AC1 的判据（develop 含 `runDraftCommitmentReadingPass`）在该落点之外。三条合起来：本路径下 AC1/AC2/AC3 都结构上不可能变真。⇒ 一条 AC 都未勾（⛔ 不留假读数）。

### 1. 红基线（本轮实读）

```
develop tip = 主检出 HEAD = e461cd575     （git rev-list --count develop..author=0、author..develop=0）
git show develop:plugin/scripts/goal-driver.ts | grep -c runDraftCommitmentReadingPass   0
主检出工作树 plugin/scripts/goal-driver.ts 同谓词                                         0
git branch -a --contains b5db521e1     goal/GOAL-926、task/gap-goal926-exit-scope-canonical-root-owner、task/gap-meta-rundraftcommitmentreadingpass
主检出 .quay/goal-draft-commitment-reading.json                                          ABSENT
生产代码根                               goal-driver pid 1995371，readlink /proc/1995371/cwd = /data/home/yale/work/quay
生产轮读数                               .quay/goal-round.jsonl 共 53 轮，grep -c draftCommitment = 0
```

⇒ 生产 goal-driver 加载主检出代码，该代码 grep=0 ⇒ AC3 的读数在这条交付面上结构上不可能被产出（与 `tasks/gap-meta-rundraftcommitmentreadingpass.md` 的诊断同源）。

### 2. 本分支 cherry-pick = 零内容差（这就是「无落地提交」的原因）

```
git cherry-pick -x b5db521e1 --no-commit
  ⇒ CONFLICT (content) plugin/scripts/goal-driver.ts    # 只 2 行：字符串 "done" vs 常量 TASK_STATUS.DONE
按上下文取 develop 侧词表（TASK_STATUS.DONE === 'done'，plugin/scripts/task-status.ts:18）后
  ⇒ git status --short 为空、git commit ⇒ "nothing to commit"
```

pass 本体 185 行逐行 diff（`b5db521e1` vs 本分支 HEAD）：

```
138c138  < t.status === "done"    > t.status === TASK_STATUS.DONE
141c141  同上（tasks.rows 那行）
除这 2 行外 0 行差
```

⇒ AC1 的「内容等价」半为真，「develop 含该符号」半为假。

机制自身的可执行性（本轮真跑；证明差别只在「代码在哪条分支」）：

```
node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-draft-commitment-reading.test.mjs
⇒ tests 8 / pass 8 / fail 0
```

### 3. 单一解锁动作：两条路本轮都已实测可用，**任选其一，均需人/manager 裁**

**(a) goal → develop 合并**（GOAL-926 正文把该合并留给用户：「所有实现和 checker 先落到 `goal/GOAL-926`，不得自动合并回 `develop`」「Goal branch merge 由用户在独立验证完成后决定」）：

```
git merge-tree --write-tree --name-only develop goal/GOAL-926
  ⇒ EXIT 0、0 个冲突路径、结果树 bf696745e94eedba2538b23a31a961dac60a03f0
git show bf696745e…:plugin/scripts/goal-driver.ts | grep -c runDraftCommitmentReadingPass   ⇒ 2
```

⇒ 合并机械上干净；合并后 AC1 判据即为真，再 `syncDevelopToDoc` 把主检出 ff 到 develop ⇒ 生产轮才会写读数（AC3）。

**(b) 把本任务落点改为 develop**（去掉 frontmatter `goal_ac`、保留 `extra.goal: GOAL-926`；`plugin/scripts/worker-driver.ts:3545` 对「无 goal_ac」返回 develop）：在 `develop` 的 detached worktree 上实跑：

```
git cherry-pick -x b5db521e1  ⇒ EXIT 0、无冲突、提交 4d61a6d1a
git show --stat 4d61a6d1a     ⇒ plugin/scripts/goal-driver.ts | 211 +
```

（该 scratch worktree 本轮已清理；重跑同一命令会因 committer date 不同得到不同 sha，tree/stat 不变。）

⛔ 这是**重定落点裁定**（先例 `tasks/gap-ac1073-parse-before-execute-fix-never-reached-develop.md` §3 原话：「这属于重定落点的裁定，⛔ 执行者不单方面改」）⇒ 执行者本轮不选。

**两条路的共同注意点（AC2 的措辞看不见它）**：`b5db521e1` **只含实现**；它的测试在另一个提交 `3468594c4`（`plugin/test/goal-driver-draft-commitment-reading.test.mjs`），而 `git branch -a --contains 3468594c4` 同样只在 goal 线 ⇒ 只搬 `b5db521e1`，机制会**不带测试**落到 develop。

### 4. AC 逐条（全部未勾，给读数不给说法）

- **AC1 未满足**：§1 的 `grep -c` = 0（develop 与主检出皆是）；§2 的 cherry-pick 在本落地基上零内容差。
- **AC2 未满足**：本分支没有落地提交（§2），`git show --stat` 无对象可贴。
- **AC3 未满足**：主检出不产出该读数（代码不在、文件 ABSENT、53 轮生产轮 grep=0）。⛔ 不拿 goal 线 worktree 里那份读数冒充生产读数——那是 `gap-meta-rundraftcommitmentreadingpass` 开发轮跑的。

### 5. 交付形态（本轮实跑）

```
anti-drift-touches-check.ts --task … --worktree … --merge-target goal/GOAL-926
  ⇒ ANTI-DRIFT OK — 0 actual file(s), all within declared Touches (2 glob(s))        EXIT 0
registry-bare-filename-scan.ts --check --root <worktree>
  ⇒ PASS: … none in dead set (after=15)                                             EXIT 0
bash scripts/test.sh --for-task gap-meta-rundraft-pass-cherry-pick-to-develop --allow-thin
  ⇒ selector selected 0 test files (thin allowed)；SCOPED_GATE_EXIT=0（树含 develop=e461cd575）
--write-scoped-gate-cache --develop-sha e461cd575… ⇒ {"event":"scoped-gate-cache-written"}
```

代码面零改动（`git diff --name-only` 出 Touches 为空）：本任务的产出是**落地路径的实测判定**，不是新实现——机制 2026-12-24 就已写好。

## ADR-007 dark-axis

- 该轴仍暗,理由：本分支零代码改动（机制已在 goal/GOAL-926），没有可测的依赖/图结构增量。

## Blocker

**2026-12-27T06:07:20.001Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/3，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：5650debb-07ba-4770-8629-7aeb9a6fe0fd
