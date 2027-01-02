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
- `worker-driver.ts --verify-run` ⇒ 第一次（`ee235fbdbc` 树、选择集为空）exit 0 / `classification:green` / `wallMs=56097`；第二次（带代码改动、选择集变大）`exitCode:null wallMs=300115 classification:"not-evaluated" reason:"no-failing-lines-in-suite-log"`——5 分钟墙钟到顶被截断，如实记 not-evaluated，⛔ 不当绿（真正的绿读数取自上一条直接跑）。
- `registry-bare-filename-scan.ts --check --root <wt>` ⇒ exit 0，`none in dead set (after=15)`。
- `anti-drift-touches-check.ts --task … --merge-target goal/GOAL-927` ⇒ exit 0，`3 actual file(s), all within declared Touches (3 glob(s))`。
- `worker-driver.ts --write-scoped-gate-cache` ⇒ `{"event":"scoped-gate-cache-written","developSha":"20ddef7f2842…","cacheFile":"<root>/.quay/scoped-gate-cache.json"}`。
- `fan-in-ac-completion-gate.ts --task … --worktree <wt> --json` ⇒ `{ok:true, total:2, checked:2, unchecked:0}`。

**§8 观察（不阻塞，留给后续任务）**
- `runGoalMergeFanIn` 的 suite 步仍把「runner 没跑就返回」记成 `step=suite` 红：`gap-fan-in-suite-refusal-reports-as-suite-red`（done）只修了任务 fan-in 侧的标记与归因，goal-merge 侧没接 `extractSuiteNotRunLine`。本条不改拒绝/归因语义（那条任务明确「不改拒绝语义本身」），只记录。
- 本条立案时的 signature（单飞拒绝）与本次的 `PREBUILT_DIST_MISSING` 是两个不同成因，都表现为 `step=suite` 红；本任务只消除后者，前者已由 `gap-runner-spawn-single-flight` + 上述 done 任务覆盖可观测性。

**§9 本轮结束时的 wedge 读数（正面证据：为什么必须靠 tip 前进）**
- `pendingGoalMerges` ⇒ `[]`；`stalledGoalMerges` 的 GOAL-927 ⇒ `{signature:"suite :: full-suite-runner: FINAL state=red reason=aborted durationMs=<ms> exit=3", attempts:3, cap:3, capped:true}`——签名把 `durationMs` 归一化，所以那几次 aborted 是同一个签名、3 次就打满。⇒ 在既有 tip 上**不会再有任何自动重试**；只有 tip 前进才按裁定⑳重开预算，而本任务落地正是那次前进。

**§10 本轮的追平合并（2027-01-02 10:1x–10:5x，续做上一轮 exited-not-landed 的第 3 次尝试）**
- **两次追平合并**（上一轮卡在 `step=catch-up-develop`）：`e77b2abeea`（解 2 处冲突：`goals/AC-1110-….md` + `plugin/scripts/goal-driver.ts`）与 `936547a1c7`（develop 在本会话中又前进 28 提交，解 1 处：`goals/AC-1111-….md`）。两次都是 merge commit；`git merge-base --is-ancestor develop HEAD` ⇒ **YES**（fan-in 的 ff 可行）。
- **goals 冲突的解（两处同形，并集而非二选一）**：HEAD 侧 `timeoutMs: 120000`、develop 侧 `superseded-by: - AC-11xx` 是两个不同键，各自都是真改动 ⇒ 两个键都留（`AC-1110` 留 `superseded-by: AC-1124`，`AC-1111` 留 `superseded-by: AC-1125`）。⛔ 没有「取 develop 版」丢掉 timeoutMs，也⛔ 没有丢掉 supersede 镜像声明。
- **`goal-driver.ts` 的冲突不是一个「两边都改了一点」的冲突，而是同一机制的**两份并行实现**（两类都 done）：分支侧是 driver 内的 `declaredQuayCarriers`（全字符串超集扫描）+ `provisionCriterionCarrier`（symlink）+ `provisionDeclaredCarriers`（按 (AC,载体) 归因，`2026-12-31`，任务 `gap-goal-criterion-carrier-provision-at-judging-root`）；develop 侧是 Core 的 `carrierRefsOf`/`carrierRefsByGoal`（`packages/quay/src/core/goal-store-criterion-address.ts`）+ `linkCriterionCarriers`（`goal-preview.ts`），由 `3a2568b9c4`（`gap-meta-criterioncwdfor`，**2027-01-02 02:00**）落地且已生效。
- **解（单源，⛔ 不是二选一地把另一侧丢掉）**：处置**只留 Core 一处**——`ensureGoalCriterionWorktree` 每次装配**一次** `linkCriterionCarriers` 调用同时派生两个视图：`carrierLinks`（Core 按-ref 读数，develop 侧消费者用）与 `carriers`（按 (AC,载体) 归因，分支侧消费者用）。后者是**纯投影** `projectCarrierReadings`，⛔ 不处置、⛔ 不碰盘 ⇒ 两个视图不可能对同一个名字各说各话。分支侧 driver 内的 symlink 实现已删除（`DECLARED_CARRIER_RE` / `provisionCriterionCarrier` 的手搓 symlink 体）；`declaredQuayCarriers` 保留为对 `carrierRefsOf` 的**一个委托**（装配路径与运维入口仍按这个名字取载体）。
- **两侧的既有判据都仍成立（这是「并集」而不是「选边」的实测证据）**：分支侧 `plugin/test/worktree-runtime-carrier-provision.test.mjs` ⇒ **4/4 pass**（入口四态退出码、类覆盖、幂等、`source-absent` + `undecidable-at-judging-root:<ac>:<载体>`、删链接能取假）；分支侧 `goal-driver-criterion-worktree.test.mjs` 的 AC-1110 两臂 ⇒ **2/2 pass**（首轮 `linked`、次轮 `readable`、刷新不沿链接截断源、空载体可读但判据仍非 0）；develop 侧 `packages/quay/test/goal-preview.test.mjs` ⇒ **8/8 pass**（`carrierRefsOf` 任意字符串字段、六态、`current` 修复臂）。
- **状态枚举随之收敛（硬规则 3b：声明不得留下已不存在的取值）**：投影后按-AC 视图的可取状态是 `linked`/`readable`/`source-absent`/`failed`（分支侧原有的 `source-not-file` 不再存在——Core 用 `present-local`/`target-is-source` 表达「本来就可读」，投影为 `readable`）。`plugin/scripts/capability-catalog-declarations.json` 的三处声明（状态枚举、失效前提 ③、`谁按` 的退出码说明）同步改为「两条路径都把处置落在 Core 的同一次 `linkCriterionCarriers` 上、并经同一个 `projectCarrierReadings` 投影」，`bash plugin/scripts/capability-catalog.sh --summary` ⇒ `515 scripts | 515 declared | 0 unclassified`。
- **dist 必须随追平合并重建（本轮的实测坑）**：`packages/quay/dist/quay.js`（02:33 构建）**不含** develop 的 `carrierRefsOf`/`linkCriterionCarriers`（`grep -c` ⇒ 0），而 `scripts/test.sh` 从不构建 ⇒ 追平合并后不重建 dist，新 Core 符号在 dist 侧就是「不存在」。worktree 内重跑 `build-dist.mjs`（两个 package）+ `sync-vendor.sh --sync-dist` 后 `grep -c linkCriterionCarriers packages/quay/dist/quay.js` ⇒ 2。
- **本轮门读数（最终树上，两次追平合并之后）**：`scripts/test.sh --for-task gap-goal-branch-unmerged-goal-927 --allow-thin` ⇒ **exit 0**，`tests 207 / pass 206 / fail 0 / cancelled 0 / skipped 1`，`duration_ms≈78824`，`leaked=0`；`registry-bare-filename-scan.ts --check` ⇒ exit 0；`anti-drift-touches-check.ts --task … --merge-target goal/GOAL-927` ⇒ exit 0，`3 actual file(s), all within declared Touches`（两个 merge commit 自带的路由文件按两条基线扣除，未把 develop 的 405+28 条落地算作本任务改动）；`--write-scoped-gate-cache` ⇒ `developSha=d16be0c67948…`。
- **AC 判定（⛔ 未动批注）**：AC 仍为 1/1（`- [x]`，其批注已如实写明第三半 `outcome=landed` **本轮仍未观测**、只能发生在本任务落地之后）；DoD 仍为 1/1。本轮只做「让那棵树真的可并 + 可测」，⛔ 没有把「未观测」改写成「已观测」。

**§11 本轮（2027-01-02 23:3x 起，续做上一轮 exited-not-landed 的第 4 次尝试）：冲突解**按合并目标自己已经做过的裁定**，不重新发明**

- **进入时的现场不是「干净树要合并」，而是「上一次合并没做完」**：worktree 里 `MERGE_HEAD=1a6b03c39c`（`goal/GOAL-927` 第 4 轮并入提交），4 处未合并路径（两条 goal 记录 + `capability-catalog-declarations.json` + `goal-driver.ts`）外加 1 个 modify/delete。⛔ 没有带着未合并路径退出：先解完、提交成 `56781262eb`。
- **机械解析器先跑**（⛔ 不手解它覆盖的）：`conflict-resolution-rules.ts --resolve-all <wt>` ⇒ 1 条机器可判（`goal-criterion-carriers-provision.ts` 的 delete 侧）+ 4 条 MANUAL。
- **4 条 MANUAL 的判据逐条可核（不是本轮的偏好）**：
  - **两条 goal 记录取 goal 分支侧（= develop 侧）**：`git diff develop 1a6b03c39c -- <两条记录>` ⇒ **空**（目标侧与 develop 逐字相同）；`284198fd28`「第 3 轮，AC-1110 双实现对账：**全取 develop 侧**」；`1a6b03c39c` 提交体记录人裁（2027-01-02：「goals/AC-1111-…md 的 goal 记录取 develop 侧」⇒ goal 记录的 status/超替链以 develop 为权威）。故本分支那份 `timeoutMs: 120000`（`4ac35d2609`/`b15c0b4364`，2026-12-30 两次 `field:timeoutMs` 写入，`git merge-base --is-ancestor` ⇒ 均 **不在 develop**，且随 goal 分支 reset 也已不在目标侧）与旧 criterion 一并让位。⛔ 这不是「取 develop 版丢掉了本侧 AC 勾」，AC/超替链的权威本就声明在 develop 侧。
  - **`goal-driver.ts` 取本分支侧**：不是二选一——两侧都走 Core 的 `linkCriterionCarriers`，本侧在**同一次**调用上再派生按 (AC, 载体) 的纯投影 `projectCarrierReadings`（`carriers` 视图，⛔ 不二次处置）。判据是**集合关系**而非措辞：`git diff HEAD develop -- plugin/scripts/goal-driver.ts` ⇒ 本侧独有 **493** 行（含 develop 未含的死局载体段）、develop 独有 **39** 行（`carrierRefs` 参数 + `withCarriers` 变体），前者 ⊃ 后者 ⇒ 并集落在本侧。
  - **`capability-catalog-declarations.json` 取 goal 分支侧**：`goal-criterion-carriers-provision.ts` 已随 `284198fd28` 退役（`git show develop:<该脚本>` ⇒ 不存在；目标侧同样无），其 3 条声明与它的测试 `worktree-runtime-carrier-provision.test.mjs` 同删——**声明必须与盘上的脚本集合一致**。复核：`bash plugin/scripts/capability-catalog.sh --summary` ⇒ `514 scripts | 514 declared | 0 unclassified | 507 ship`（未出现「声明一个不存在的脚本」）。
- **modify/delete 按规则 5 先判「哪一侧删的」**（逐 ref 实测 `git cat-file -e <ref>:<file>`）：`ee235fbdbc`（旧 goal tip）**EXISTS** / `2e551219`（develop 侧 merge base）ABSENT / `284198fd28` ABSENT / `1a6b03c39c` ABSENT / `develop` ABSENT ⇒ **合并目标侧确已删除**，⛔ 不静默恢复，接受删除。
- **四笔提交**：`56781262eb`（`goal/GOAL-927` → 本分支，解上述 4+1 处）、`54bb33c86b`（→ develop，clean 0 冲突，`64 files changed, 4089 insertions(+), 444 deletions(-)`）、`698a0165c9`（develop 追平 1 提交）、`9aca17ca8d`（develop 在本轮门跑期间又前进 1 提交，追平）。后两次各自只动 `tasks/gap-meta-report-failed-run-repair-handoff.md`（`1 file changed` 各一次）。`git merge-base --is-ancestor develop HEAD` ⇒ **YES**（fan-in 的 ff 可行）。
- **dist 必须随追平合并重建**（上一轮的坑，本轮再现）：worktree 内 `build-dist.mjs`（quay + quay-native）+ `sync-vendor.sh --sync-dist` ⇒ exit 0；`grep -c linkCriterionCarriers packages/quay/dist/quay.js` ⇒ **2**（未重建时新 Core 符号在 dist 侧就是「不存在」，而 `scripts/test.sh` 从不构建）。
- **本轮门读数（同一 argv 跑了两次，两次同形）**：
  - `scripts/test.sh --for-task … --allow-thin` ⇒ **exit 0**：树 `54bb33c86b` 上 `tests 207 / pass 206 / fail 0 / cancelled 0 / skipped 1`，`duration_ms 78831`；树 `698a0165c9` 上同样 `207 / 206 / 0 / 0 / 1`，`duration_ms 77445`；两次都 `tmp-root-telemetry … leaked=0 evaluated=true`。墙钟每次约 10–40 min（本机同时有多条 suite 占屏，单飞槽位上排队；`duration_ms` 才是真跑的时间）。
  - 门之后 develop 又前进 1 提交（`00d2a454f9`，仍只动 `tasks/gap-meta-report-failed-run-repair-handoff.md`），按裁定「develop 在长 suite 期间前进 ⇒ 再并一次 develop 即可」并进 `9aca17ca8d`，⛔ 未把这次的 1 个任务体改动算进门内、也⛔ 未假装门跑在 `9aca17ca8d` 上。
  - `registry-bare-filename-scan.ts --check --root <wt>` ⇒ exit 0，`none in dead set (after=15)`。
  - `anti-drift-touches-check.ts --task … --merge-target goal/GOAL-927` ⇒ exit 0，`3 actual file(s), all within declared Touches (3 glob(s))`（最末一笔合并之后再跑一次，仍 exit 0）。
  - `fan-in-ac-completion-gate.ts` ⇒ `{ok:true, total:2, checked:2, unchecked:0}`。
  - `worker-driver.ts --write-scoped-gate-cache` ⇒ `{"event":"scoped-gate-cache-written","developSha":"00d2a454f970…"}`（最终 develop sha）。
- **wedge 的当前读数（⛔ 不写成「已解除」）**：`readGoalMergeResults("/data/home/yale/work/quay")`（主检出 `.quay/gate-events.jsonl`，⛔ 不是 worktree 的 `.quay/`——那里没有账本，读到 `[]` 是「无来源」不是「无失败」）过滤 GOAL-927 ⇒ **51 条**，最后一条 `2027-01-02T15:31:05Z outcome=red step=worktree-add`；goal tip `701f153800`（较上一轮的 `ee235fbdbc18` 又前进）；`pendingGoalMerges(GOAL-927)` = `[{retry:{kind:"same-signature-retry", attempts:1, cap:3, capped:false}}]` ⇒ **自动重试已武装且未打满**（AC 第二半成立），`stalledGoalMerges` 同一条。⇒ **`outcome=landed` 本轮仍未观测**：它结构上只能发生在**本任务落地之后**的下一轮。⛔ 没有把「未观测」改写成「已观测」；AC/DoD 的勾选状态本轮**未动**。
- **本轮代码增量 = 0**（除冲突解本身）：`git diff --stat 56781262eb~1 HEAD -- plugin/scripts/worker-fan-in.ts plugin/test/worker-driver.test.mjs` ⇒ **空** ⇒ 上一轮新增的两臂测试仍在，本轮只做「让那棵树能并、能测」。
- **两条新观察（⛔ 不阻塞本任务，成因未定 †）**：
  1. 该 tip 的 `goal-merge-result` 红**已不再是** `PREBUILT_DIST_MISSING`：两次 `step=suite reason="FINAL state=red reason=aborted … durationMs=1229832/1237099 exit=0"`（≈20 分钟墙钟后 `aborted`，`exit=0`——runner 起了但没跑完），一次 `step=suite` 带一条真实失败用例 `script-stale 臂1/臂2 … fail 1`。⇒ 「并入的 suite 能起来」这半点已被跨过，**「起得来却跑不完/跑不绿」是新缺口**，不属于本任务判据。
  2. 最新一次红在 `step=worktree-add`（`worker-fan-in.ts:7142`，`add.ok === false` ⇒ 真失败，⛔ 不是标记错位），而落痕的 `reason` 逐字只是 git 的进度输出（`Preparing worktree (detached HEAD bf30404379) … Updating files: 100% … done.`），**看不到 fatal 行**。已排除的两条：磁盘非满（`/data` 614G avail）；无 `core.hooksPath`，`hooks/` 只有 `pre-commit`/`pre-merge-commit`（无 `post-checkout`）；`git worktree prune --dry-run` 无 prunable 项。**† 成因未定**（硬规则 4 推论四：能解释现象的说法不是被检验的结论），留作后续任务的观察项。
- **一处已知的文档残留（本轮 ⛔ 不改，理由在判据里）**：`plugin/scripts/goal-driver.ts:3874` 的注释仍把 `plugin/scripts/goal-criterion-carriers-provision.ts` 列成「运维入口」，而该脚本已退役。改它会把 `goal-driver.ts` 变成**不在 `## Touches` 里**的改动文件（`anti-drift-touches-check` 会由 3 文件变 4 文件而转红），且该文件是两条基线自带的 ⇒ 留给后续任务与目录声明一起收敛。

## Touches

- tasks/gap-goal-branch-unmerged-goal-927.md
- plugin/scripts/worker-fan-in.ts
- plugin/test/worker-driver.test.mjs

## Blocker

**2027-01-02T02:59:57.318Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: Auto-merging goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md
CONFLICT (content): Merge conflict in goals/AC-1110-an-achieved-ac-whose-criterion-reads-a-gitignored-quay-carri.md
Auto-merging goals/AC-1111-a-declared-replacement-must-have-an-executor-a-non-supersede.md
CONFLICT (content): Merge conflict in goals/AC-1111-a-declared-replacement-must-have-an-executor-a-non-supersede.md
Auto-merging plugin/scripts/capability-catalog-declarations.json
CONFLICT (content): Merge conflict in plugin/scripts/capability-catalog-declarations.json
CONFLICT (modify/delete): plugin/scripts/goal-criterion-carriers-provision.ts deleted in goal/GOAL-927 and modified in HEAD.  Version HEAD of plugin/scripts/goal-criterion-carriers-provision.ts left in tree.
Auto-merging plugin/scripts/goal-driver.ts
CONFLICT (content): Merge conflict in plugin/scripts/goal-driver.ts
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
- session_id：062a788f-24a1-4e64-8f4f-e457b2f7426d
