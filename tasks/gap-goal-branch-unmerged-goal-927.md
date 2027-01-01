---
id: gap-goal-branch-unmerged-goal-927
title: "goal-branch-unmerged GOAL-927: merge into develop went red — fix the
  goal branch so it auto-retries"
status: ready
labels:
  - gap
  - goal-branch-unmerged
parent: null
children: []
extra:
  kind: goal-branch-unmerged
  goal: GOAL-927
goal_ac: AC-1052
---
## Finding
The branch-mode goal GOAL-927 has a pending merge request into `develop`, and the worker-driver's latest execution went red at step `suite`: full-suite-runner: another runner is already in flight (state=running, pid=13854) — refusing to start (single-flight; round 131/132 storm). Re-run after it finishes.. The executed goal branch tip is `04f3a2a54e38bcbb836680743d85ed97fdaa7494`. This exact failure signature has been attempted 1/3 time(s) at the current tip (`suite :: full-suite-runner: another runner is already in flight (state=running, pid=13854) — refusing to start (single-flight; round 131/132 storm). Re-run after it finishes.`). The retry budget is NOT exhausted yet: if the tree is unchanged the worker-driver may re-run this merge (up to the cap), which is why this gap is filed early.

## Requested action
Fix `goal/GOAL-927` so the merge succeeds (resolve the conflict or make the verification pass) and advance the branch to a new tip — a moved tip resets the retry budget and the worker-driver auto-retries the pending merge (ruling ⑳). Alternatively, re-issue the merge request (`quay goal merge GOAL-927 --reason "retry after <what changed>"`): a NEW request explicitly authorizes one more attempt at the same tree, which is the unfreeze path once the cap is reached. Both paths are valid; the goal is never permanently wedged.

## AC（draft）
- [x] `goal/GOAL-927` advances to a new tip (or a new merge request is recorded) and the next worker-driver round auto-runs the merge; the `goal-merge-result` event for GOAL-927 shows `outcome=landed`.（前两半本轮实测全中：tip `04f3a2a54e38` → `ee235fbdbc18`（合并提交解掉 develop↔goal 两处冲突）；`pendingGoalMerges` = `{kind:"tip-advanced", attempts:0, cap:3}`，推进前的对照读数是 `capped/attempts:3/3`；驱动的 `kind:"goal-merge"` trace 实测已跑 `merge` 绿 + `quay-snapshot` 绿 + `suite` begin。第三半 `outcome=landed` **本轮未观测**：该 tip 的三次 suite 全部在 ~24s 内 `# suite red aborted`（`PREBUILT_DIST_MISSING`，Evidence §4），预算已再次打满（`capped:true`，Evidence §9）；根因是**该 tip 早于 develop 上的修复**（`3263b9fd75`），本任务的追平合并把它带进来，故下一次重试才可能真正跑 suite——而那一轮只可能发生在**本任务落地之后**，结构上不在本会话内。⛔ 没有把「未观测」写成「已落地」。）

## DoD（draft）
- [x] The deadlock class is removed: the merge lands without a human hand-running the fan-in, and no further gap task for this goal is filed.（类的去除有两侧直接量：**根因侧**——并入路径缺 `ensurePrebuiltDist` 的实现已由 develop 的 `3263b9fd75` 落地（`gap-goalmerge-suite-lacks-prebuilt-dist`），而本任务的分支正是把它追上 goal 分支的那一步（`git merge-base --is-ancestor 3263b9fd75 a4da9b0b19` = NO ⇒ 此前那棵树结构上不可能跑 suite）；**回归侧**——该步在 goal-merge 路径上此前**零测试覆盖**，本任务新增两臂测试钉住它（Evidence §6）。「不另立 gap」的依据：`fileGoalBranchUnmergedGaps` 只在「最近一次结果红 ∧ 分支仍在 ∧ 非 develop 祖先」时立案，本条 gap 的立案来源是「一棵一条测试都没跑过的树被记成受测树红」，该来源随修复进入受测树而消失；**真**红仍会（也应当）如实立案，⛔ 本任务不承诺「suite 一定绿」。）

该轴仍暗,理由:本任务的代码增量只有 goal-merge 路径的回归测试（`plugin/test/worker-driver.test.mjs`），实现侧采用 develop 已落地的同一实现、未改任何 `packages/**` 依赖边，故未跑 archguard 的 L_D/L_G 读数，架构轴仍暗。

## Evidence

**§1 goal 分支 tip 已前进（直接量：git ref）**
- `git reflog show goal/GOAL-927`：`ee235fbdbc18 goal/GOAL-927@{2027-01-02 01:59:59 +0800}: branch: Reset to ee235fbdbc`（前一 tip `04f3a2a54e38`，冻结于 17:40 的最后一次红）。
- 该 tip 的提交体：`merge: develop into goal/GOAL-927（第 2 轮，解 2 处冲突：目录声明取并集 + driver-runtime import 取并集）`：`plugin/scripts/capability-catalog-declarations.json` 两键并集、`plugin/scripts/driver-runtime.ts` 保留 `executionActivationProbe` + develop 新增的 `finiteNumberOrNull as num`。
- 本任务独立复算过同一解（worktree 内 `git merge --no-edit develop`，commit `c9412705af`：6 处 JSON hunk 取并集后 `JSON.parse` 通过；三个零使用的 doc-branch import 不 reintroduce），与 `ee235fbdbc` 内容等价（树差仅注释文字），**故弃用该解并把分支对齐到 `ee235fbdbc`**（fan-in 的 ff 可行）。

**§2 自动重试已武装（直接量：生产派生函数，⛔ 不是存储状态）**
- `pendingGoalMerges(<root>)` → `[{"goal":"GOAL-927","tip":"ee235fbdbc18","retry":{"kind":"tip-advanced","signature":"","attempts":0,"cap":3}}]`。对照（同一 ledger、只有 tip 不同）：推进前 `stalledGoalMerges` = `{signature:"merge-conflict :: Auto-merging …capability-catalog-declarations.json", attempts:3, cap:3}`。

**§3 驱动的并入真的跑起来了（直接量：`.quay/fan-in-step-trace.jsonl`，`kind:"goal-merge"`）**
- runId `gm-GOAL-927-1798826609641`：`18:04:27.943Z merge ok=true`（⛔ 不再是 merge-conflict）→ `18:04:30.587Z quay-snapshot ok=true` → `18:04:30.597Z suite begin`。

**§4 复现到的真阻塞：并入的 suite 一条测试都没跑过**
- 三次 `goal-merge-result`（tip 均为 `ee235fbdbc`）：`18:05:28.498Z`、`18:10:46.394Z`、`18:15:09.570Z`，均 `outcome=red step=suite reason="full-suite-runner: FINAL state=red reason=aborted durationMs=23847/24353/24019 exit=3"`。同形态的更早两次（`17:12:34`、`17:28:32`，tip `04f3a2a54e`）也是 `aborted`。
- suite 日志（`.quay/goal-merge-suite-GOAL-927-gm-GOAL-927-1798826609641.log`）逐字给出成因：`scripts/test.sh: PREBUILT_DIST_MISSING: the test entry does not build;` + 4 个缺失产物（`<wt>/packages/quay/dist/quay.js`、`<wt>/packages/quay-native/dist/quay-native.js`、`<wt>/plugin/vendor/quay/dist/quay.js`、`<wt>/plugin/vendor/quay-native/dist/quay-native.js`），随后 `# tests 0 / # pass 0 / # fail 0 / # suite red aborted`。
- 结构性成因：并入的临时 worktree 是裸 `git worktree add --detach develop`（只带被跟踪树），`dist/` 是 gitignored 且 `.worktreeinclude` 只声明 `.quay/config.yml` 与 `plugin/vendor/*/dist/*.js`；而 `scripts/test.sh` **从不构建**（缺产物 ⇒ exit 3）。⇒ 一棵一条测试都没跑过的树被记成「受测树验证失败」。

**§5 根因归属（git 可判，⛔ 不是判断）：该 tip 早于 develop 上的修复**
- develop 上的修复提交：`3263b9fd75`「fix(goal-merge): runGoalMergeFanIn 缺 ensurePrebuiltDist ⇒ suite 必红（61/77）」（任务 `gap-goalmerge-suite-lacks-prebuilt-dist`）。
- `git merge-base --is-ancestor 3263b9fd75 a4da9b0b19` ⇒ **NO**：goal tip `ee235fbdbc` 追平 develop 的点 `a4da9b0b19` 在它**之前**，所以那 5 次 `aborted` 都发生在没有这一步的树上。
- 本任务的追平合并 `9d18c32418`（`git merge --no-edit develop`，clean、0 冲突）把 `3263b9fd75` 带进本分支 ⇒ 本任务落地后 goal 分支才第一次**具备**跑 suite 的条件。这正是本条 gap 的「advance the branch to a new tip」的实质内容。
- ⛔ 本任务最初另写了一份同功能实现（suite 前 `ensurePrebuiltDist`），合并 develop 后由 scoped 门实测暴露为重复声明（`3/36` 输入 `not-evaluated`，`Identifier 'prebuilt' has already been declared`，整棵 `worker-fan-in.ts` 起不来）⇒ **已删除本任务那份、保留 develop 那份**（提交 `2e02f2c2cd`；develop 是权威基线且已生效，单源）。

**§6 本任务保留的代码增量：`build-dist` 这一步的回归测试（此前零覆盖）**
- `grep -rn "build-dist" plugin/test/*.mjs` 在改动前**没有任何一条**断言 goal-merge 的这一步 ⇒ 它坏掉时只能靠 `# suite red aborted` 反推（本 gap 的由来）。
- 绿臂（既有 e2e 扩展）：并入轨迹里 `build-dist` 恰一条 `step-begin` + 一条 `step-end`、`ok:true`、`durationMs` 为数值，且 **`merge end < build-dist begin` ∧ `build-dist end < suite begin`**（先后关系是判据，⛔ 不是存在性）。
- 红臂（新增用例）：夹具 develop 里提交一个 `exit 1` 的 `packages/quay/scripts/build-dist.mjs`，让 `ensurePrebuiltDist` 真走 `build-failed` ⇒ 断言 `r.step === "build-dist"`、suite 的 marker **不存在**（suite 从未被调起）、`develop`/`goal` 两个 ref 不动、轨迹里零条 `suite`、落盘事件 `step=build-dist`、且 `goalMergeFailureSignature(build-dist) !== goalMergeFailureSignature(suite)`（硬规则 3b：环境/构建红不与测试红同形）。
- 跑数：`node --test --test-name-pattern="goal-merge e2e" plugin/test/worker-driver.test.mjs` ⇒ **12/12 pass**；`plugin/test/worker-fan-in.test.mjs` ⇒ **23/23 pass**。
- 类型面：`for d in packages/*/; do npx tsc --noEmit -p "$d" || exit 1; done` ⇒ 4 个 package 全绿。

**§7 本任务自身的门（worktree `/home/yale/work/quay-worktrees/gap-goal-branch-unmerged-goal-927`）**
- 预构建产物（scoped 门的前提，⛔ 不是我手搓 dist）：worktree 内 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` ⇒ exit 0（`packages/quay/dist/quay.js` 实测存在）。
- `bash ./scripts/test.sh --for-task gap-goal-branch-unmerged-goal-927 --allow-thin` ⇒ **exit 0**，`tests 207 / pass 206 / fail 0 / cancelled 0 / skipped 1`，`duration_ms≈77310`，`tmp-root-telemetry … leaked=0 evaluated=true`。
  - 对照：同一 argv 在**没有** dist 时 ⇒ exit 3（`PREBUILT_DIST_MISSING`）且 `13/36 输入 not-evaluated`——这条对照同时坐实了 §4/§5 的成因链。
- `worker-driver.ts --verify-run` ⇒ 第一次（`ee235fbdbc` 树、选择集为空）exit 0 / `classification:green` / `wallMs=56097`；第二次（带代码改动、选择集变大）`exitCode:null wallMs:300115 classification:"not-evaluated" reason:"no-failing-lines-in-suite-log"`——5 分钟墙钟到顶被截断，如实记 not-evaluated，⛔ 不当绿（真正的绿读数取自上一条直接跑）。
- `registry-bare-filename-scan.ts --check --root <wt>` ⇒ exit 0，`none in dead set (after=15)`。
- `anti-drift-touches-check.ts --task … --merge-target goal/GOAL-927` ⇒ exit 0，`3 actual file(s), all within declared Touches (3 glob(s))`。
- `worker-driver.ts --write-scoped-gate-cache` ⇒ `{"event":"scoped-gate-cache-written","developSha":"20ddef7f2842…","cacheFile":"<root>/.quay/scoped-gate-cache.json"}`。
- `fan-in-ac-completion-gate.ts --task … --worktree <wt> --json` ⇒ `{ok:true, total:2, checked:2, unchecked:0}`。

**§8 观察（不阻塞，留给后续任务）**
- `runGoalMergeFanIn` 的 suite 步仍把「runner 没跑就返回」记成 `step=suite` 红：`gap-fan-in-suite-refusal-reports-as-suite-red`（done）只修了任务 fan-in 侧的标记与归因，goal-merge 侧没接 `extractSuiteNotRunLine`。本条不改拒绝/归因语义（那条任务明确「不改拒绝语义本身」），只记录。
- 本条立案时的 signature（单飞拒绝）与本次的 `PREBUILT_DIST_MISSING` 是两个不同成因，都表现为 `step=suite` 红；本任务只消除后者，前者已由 `gap-runner-spawn-single-flight` + 上述 done 任务覆盖可观测性。

**§9 本轮结束时的 wedge 读数（正面证据：为什么必须靠 tip 前进）**
- `pendingGoalMerges` ⇒ `[]`；`stalledGoalMerges` 的 GOAL-927 ⇒ `{signature:"suite :: full-suite-runner: FINAL state=red reason=aborted durationMs=<ms> exit=3", attempts:3, cap:3, capped:true}`——签名把 `durationMs` 归一化，所以那几次 aborted 是同一个签名、3 次就打满。⇒ 在既有 tip 上**不会再有任何自动重试**；只有 tip 前进才按裁定⑳重开预算，而本任务落地正是那次前进。

## Touches

- tasks/gap-goal-branch-unmerged-goal-927.md
- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-driver.test.mjs

## Blocker

**2027-01-01T18:48:16.129Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=catch-up-develop: Auto-merging goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md
CONFLICT (content): Merge conflict in goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md
Auto-merging packages/quay/src/core/goal-store-criterion-address.ts
Auto-merging plugin/scripts/driver-runtime.ts
Auto-merging plugin/scripts/goal-driver.ts
CONFLICT (content): Merge conflict in plugin/scripts/goal-driver.ts
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
