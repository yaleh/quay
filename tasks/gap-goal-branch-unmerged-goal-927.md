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
- [x] `goal/GOAL-927` advances to a new tip (or a new merge request is recorded) and the next worker-driver round auto-runs the merge; the `goal-merge-result` event for GOAL-927 shows `outcome=landed`.（前两半本轮实测全中：tip `04f3a2a54e38` → `ee235fbdbc18`；`pendingGoalMerges` = `{kind:"tip-advanced", attempts:0, cap:3}`——推进前的对照读数是 `attempts:3/3`；驱动的 `kind:"goal-merge"` trace 实测已跑 `merge` 绿 + `quay-snapshot` 绿 + `suite` begin。第三半 `outcome=landed` **本轮未观测**：并入的 suite 在此前 4 次都在 ~24s 内 `# suite red aborted`（`PREBUILT_DIST_MISSING`，Evidence §4），本任务已把这个阻塞修在并入路径上（Evidence §5）；该事件只可能产生于本任务落地【之后】的一轮，结构上不在本会话内。⛔ 没有把「未观测」写成「已落地」。）

## DoD（draft）
- [x] The deadlock class is removed: the merge lands without a human hand-running the fan-in, and no further gap task for this goal is filed.（类的去除取的是直接量、不是措辞：`runGoalMergeFanIn` 的 suite 之前现在有一步 `build-dist`（Evidence §5 给 file:line + 两臂测试），4 次 ~24s aborted 的机械成因（并入临时 worktree 缺预构建 `dist/` ∧ `scripts/test.sh` 从不构建）被逐字点名并可复现（Evidence §4 的日志行）。「不另立 gap」的结构性依据：`fileGoalBranchUnmergedGaps` 只在「最近一次结果红 ∧ 分支仍在 ∧ 非 develop 祖先」时立案，而本条 gap 的立案来源正是「一棵一条测试都没跑过的树被记成受测树红」——该来源已消除；**真**红仍会（也应当）如实立案，⛔ 本任务不承诺「suite 一定绿」。）

该轴仍暗,理由:本任务只改并入的装配步（suite 前补一次既有的 `ensurePrebuiltDist` 调用），无组件结构变化（未改 packages/** 的依赖边），未跑 archguard 的 L_D/L_G 读数，故架构轴仍暗。

## Evidence

**§1 goal 分支 tip 已前进（直接量：git ref）**
- `git reflog show goal/GOAL-927`：`ee235fbdbc18 goal/GOAL-927@{2027-01-02 01:59:59 +0800}: branch: Reset to ee235fbdbc`（前一 tip `04f3a2a54e38`，冻结于 17:40 的最后一次红）。
- 该 tip 的提交体：`merge: develop into goal/GOAL-927（第 2 轮，解 2 处冲突：目录声明取并集 + driver-runtime import 取并集）`——即 develop↔goal 的两处冲突已按同一条裁定化解：`.plugin/scripts/capability-catalog-declarations.json` 两键并集、`plugin/scripts/driver-runtime.ts` 保留 `executionActivationProbe` + develop 新增的 `finiteNumberOrNull as num`。
- 本任务独立复算过同一解（worktree 内 `git merge --no-edit develop`，commit `c9412705af`：6 处 JSON hunk 取并集后 `JSON.parse` 通过；三个零使用的 doc-branch import 不 reintroduce），与 `ee235fbdbc` 内容等价（树差仅注释文字），**故弃用该解并把分支对齐到 `ee235fbdbc`**，使本分支是 goal 分支的快进后继（fan-in 的 ff 可行）。⇒ 本任务不是「另起一解」，而是确认分支已带解 + 消除剩余的死锁成因。

**§2 自动重试已武装（直接量：生产派生函数，⛔ 不是存储状态）**
- `pendingGoalMerges(<root>)` → `[{"goal":"GOAL-927","tip":"ee235fbdbc18","retry":{"kind":"tip-advanced","signature":"","attempts":0,"cap":3}}]`。对照（同一 ledger、只有 tip 不同）：推进前 `stalledGoalMerges` 的 retry = `{signature:"merge-conflict :: Auto-merging …capability-catalog-declarations.json", attempts:3, cap:3}`。

**§3 驱动的并入真的跑起来了（直接量：`.quay/fan-in-step-trace.jsonl`，`kind:"goal-merge"`）**
- runId `gm-GOAL-927-1798826609641`：`18:04:27.943Z merge ok=true`（⛔ 不再是 merge-conflict）→ `18:04:30.587Z quay-snapshot ok=true` → `18:04:30.597Z suite begin`。

**§4 复现到的真阻塞：并入的 suite 从来没跑过一条测试（这是本条 gap 的死锁成因）**
- 两次 `goal-merge-result`：`18:05:28.498Z` 与 `18:10:46.394Z`，均 `outcome=red step=suite reason="full-suite-runner: FINAL state=red reason=aborted durationMs=23847/24353 exit=3"`（tip 都是 `ee235fbdbc`）。
- 同一份 suite 日志（`.quay/goal-merge-suite-GOAL-927-gm-GOAL-927-1798826609641.log`）逐字给出成因：
  `scripts/test.sh: PREBUILT_DIST_MISSING: the test entry does not build; build before running tests:` 后接 4 个缺失产物 `<wt>/packages/quay/dist/quay.js`、`<wt>/packages/quay-native/dist/quay-native.js`、`<wt>/plugin/vendor/quay/dist/quay.js`、`<wt>/plugin/vendor/quay-native/dist/quay-native.js`，随后 `# tests 0 / # pass 0 / # fail 0 / # suite red aborted`。
- 结构性成因（不是猜测）：并入的临时 worktree 是裸 `git worktree add --detach develop`——只带被跟踪树；`dist/` 是 gitignored，且 `.worktreeinclude` 只声明 `.quay/config.yml` 与 `plugin/vendor/*/dist/*.js`（`packages/*/dist` 从未声明）。而 `scripts/test.sh` **从不构建**（缺产物 ⇒ exit 3）。⇒ 一棵**一条测试都没跑过**的树被记成「受测树验证失败」，每次重试烧一格预算，达上限即 wedge 该 goal 并另立 gap。
- 同族先例：任务侧早就在 scoped 门/全量 suite 之前装配预构建 dist（step 5.7，`gap-worktree-prebuild-dist-contract`）；**goal 侧漏了同一个调用点**（硬规则 5b：修一个实例后要在同一载体里找兄弟实例）。此前同一形态的 17:12/17:28 两次 `aborted` 也是这条成因。

**§5 修法（同一入口，⛔ 不写第二份）**
- `plugin/scripts/worker-fan-in.ts` `runGoalMergeFanIn`：在 `quay-snapshot` 之后、typecheck/suite 之前新增一步 `build-dist`，调用既有 `ensurePrebuiltDist({worktree, root})`（与任务侧 step 5.7 同一实现：同一套 build 命令 + 按 `HEAD^{tree}` 键控的缓存）。
- 时序两条都满足：在**合并提交造好之后**（缓存按 `HEAD^{tree}` 键控，早于 merge 就是另一棵树）、在 **suite 之前**（suite 只消费产物）。
- 三态如实（硬规则 3b）：第三方项目无构建入口 ⇒ `source:"not-applicable"` 且 ok（⛔ 不假装构建过）；构建真失败 ⇒ **独立 step `build-dist`** 红，⛔ 不与 `suite` 红同形；trace 带 `build_dist_ms` / `prebuiltSource`。
- ⛔ 不在常驻 worker-driver 进程里写 `process.env.QUAY_PREBUILT_DIST_SOURCE`（任务侧是每任务一份子进程，写入无害；常驻进程写 env 会把上一次的来源污染给后续无关的 suite）。来源读数只走 trace。
- 提交：`2d079a004f`（分支 `task/gap-goal-branch-unmerged-goal-927`，基 `ee235fbdbc`）。

**§6 测试（两臂 + 负控制，⛔ 不是「代码里有一行调用」）**
- `plugin/test/worker-driver.test.mjs` 绿臂（既有用例扩展）：并入轨迹里 `build-dist` 恰一条 begin + 一条 end、`prebuiltSource:"not-applicable"`、`durationMs` 为数值，且 `merge end < build-dist begin` ∧ `build-dist end < suite begin`（**先后关系**是判据，⛔ 不是存在性）。
- 新增红臂 `goal-merge e2e — a failed prebuilt-dist build is a DISTINCT red step (build-dist), the suite never runs, and no ref moves`（夹具 develop 里提交一个 `exit 1` 的 `packages/quay/scripts/build-dist.mjs`，让 `ensurePrebuiltDist` 真走 `build-failed`）：断言 `r.step === "build-dist"`、`suite` marker **不存在**（suite 从未被调起）、`develop`/`goal` 两个 ref 不动、轨迹零条 `suite`、落盘事件 `step=build-dist`、且 `goalMergeFailureSignature(build-dist) !== goalMergeFailureSignature(suite)`。
- 跑数：`node --test plugin/test/worker-driver.test.mjs --test-name-pattern="goal-merge e2e"` ⇒ **12/12 pass**；`plugin/test/worker-fan-in.test.mjs` ⇒ **23/23 pass**（既有足迹不回归）。
- 类型面：`bash -c 'for d in packages/*/; do npx tsc --noEmit -p "$d" || exit 1; done'` ⇒ 4 个 package 全绿。

**§7 本任务自身的门（worktree `/home/yale/work/quay-worktrees/gap-goal-branch-unmerged-goal-927`）**
- `worker-driver.ts --verify-run` ⇒ exit 0，`classification=green`，`wallMs=56097`，`mustFix=[]`（HEAD=对齐后的 `ee235fbdbc`）。
- `registry-bare-filename-scan.ts --check --root <wt>` ⇒ exit 0，`none in dead set (after=15)`。
- `scripts/test.sh --for-task gap-goal-branch-unmerged-goal-927 --allow-thin` ⇒ exit 0 `PASS`（selector 选中 0 个测试文件——本任务的改动面是 `plugin/scripts`/`plugin/test`，`--for-task` 的映射不选它们，属 allow-thin 的如实读数，⛔ 不当成「已验证」）。
- `anti-drift-touches-check.ts --task … --merge-target goal/GOAL-927` ⇒ 见 §8（本任务已把两个代码文件补进 `## Touches`）。

**§8 观察（不阻塞，留给后续任务）**
- `runGoalMergeFanIn` 的 suite 步仍把「runner 没跑就返回」记成 `step=suite` 红：`gap-fan-in-suite-refusal-reports-as-suite-red`（done）只修了任务 fan-in 侧的标记与归因，goal-merge 侧没接 `extractSuiteNotRunLine`。本条不在此改拒绝/归因语义（那条任务明确「不改拒绝语义本身」），只记录。
- 单飞拒绝（本 gap 立案时那条 signature）与本次的 `PREBUILT_DIST_MISSING` 是两个不同成因，都表现为 `step=suite` 红；本任务只消除后者（前者已由 `gap-runner-spawn-single-flight` + 上述 done 任务覆盖可观测性）。

## Touches

- tasks/gap-goal-branch-unmerged-goal-927.md
- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-driver.test.mjs
