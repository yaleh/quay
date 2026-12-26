---
id: gap-ac1070-five-arm-round-never-declared
title: AC-1070 的 --bind 在判据求值根上 38/38 次
  not-evaluated（evaluationRoot=goal-GOAL-927 的量具连 --bind 都没有、round/ 从未有过一轮真实报告）⇒
  在合并了 develop 的任务树里真跑五臂 + 声明轮次，随本任务落地把量具与报告送到求值根
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1070
---
**type:** plan

## Proposal

GOAL-927 退出条件第二句要求「完整矩阵和结果绑定被测源码/产物身份及本轮场景/运行，缺失、陈旧、未执行、篡改证据不得通过；真实机制运行须发生在对应实现之后」。AC-1070 是它唯一在域的承接判据，criterion 逐字：

    node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round

**判据今天在求值根上是「读不懂」，不是「不合格」（2026-12-26 本轮实测，⛔ 非引述）**

1. `.quay/gate-events.jsonl` 里 `item_id=AC-1070` 共 **38** 条，38 条全是 `verdict: not-evaluated`、**零条 pass**。最后一条 payload 逐字：`not-evaluated (declared): acceptance failed (exit 3) — unknown argument: --bind …`，并带 `evaluationRoot=/data/home/yale/work/quay-worktrees/goal-GOAL-927`、`treeSha=687829d51713db0c59dcccd7f41494d70fc44b87`。
2. **成因 A：量具不在求值根。** 该树是 `goal/GOAL-927` 的 detached criterion worktree；`grep -c bindCheck <该树>/scripts/analysis/goal927-branch-model-acceptance.mjs` = **0**，author/develop 同一文件 = **15**。`git merge-base --is-ancestor develop goal/GOAL-927` 为假，`git rev-list --count goal/GOAL-927..develop` = **82**。注意方向：该分支自己的 `packages/quay/src/core/branch-model.ts` 反而**比 develop 新**（`b21572783`，2026-12-24T17:52；develop 侧最后一次动它是 `1fe244283`，2026-12-09）——落后的量具与被并入的 develop 面，不是产品修复本身。
3. **成因 B：轮次从未声明。** `docs/evidence/goal927/round/` 在 author 上只有 `README.md`（6014 B），在 `goal/GOAL-927` 上整个目录不存在；全仓 `find . -name round.json` 零命中。本轮实跑贮存判据：`node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round` ⇒ `bind: not-evaluated` · `NOT-EVALUATED no-arm-reports — … holds no *.json arm report (only 1 entr(y/ies): ["README.md"]) — an empty round is not a passed round` · `NOT-EVALUATED round-window-undeclared — no round.json in … — the round window must be DECLARED (goal927-branch-model-round/v1), never inferred …` · `exit=3`。
4. **⛔ 现有五份 JSON 不能顶替。** goal 分支 `docs/evidence/goal927/{invariant,init,activation,admission,shipped-entry}.json` 的 `schema` 是 `goal927-*-evidence/v1`（例：`goal927-invariant-evidence/v1`，字段 `task`/`goalAc`），**不是**臂报告的 `goal927-branch-model-acceptance/v1`；改名或搬进 `round/` 会被 `--check` 以 `schema-mismatch` / 未知 arm 具名拒绝，而那正是本 AC 要禁的替代。

**为什么上一个任务的绿不算（硬规则 4 推论三）**：`gap-goal927-branch-model-acceptance-carrier`（done）把 `--bind` 实装进了量具，并在**夹具轮**（临时目录里五份报告 + `round.json`）上 exit 0——那证明「能产出」，不证明「已产出」。生产载体 `docs/evidence/goal927/round/` 至今一轮真实报告都没有，判据求值根至今连带 `--bind` 的量具都没有 ⇒ AC-1070 的 pass 从未被任何一次真实运行达到过。本任务交付的就是那一轮：**在同一棵树里真跑五臂、声明轮次、经 `--bind` exit 0，并随本任务落地把量具与报告一起送到求值根**。

**机制落点（本任务自己就能把报告送到 criterion root，不需要第二个任务）**：顶层 `goal_ac: AC-1070` ⇒ AC 记录 `goal: GOAL-927`（`status: active` ∧ `branch: true`）⇒ `resolveTaskMergeTargetDetail` 返回 `goal/GOAL-927`（`plugin/scripts/worker-driver.ts:3557`），任务 worktree 以 `git worktree add -b task/<id> <wt> goal/GOAL-927` 起（同文件 `:3701`）；落地 = ff 到 `goal/GOAL-927`，随后 `ensureGoalCriterionWorktree` 把判据 worktree `checkout --detach --force` 到新 tip 再跑判据（`plugin/scripts/goal-driver.ts:3606-3640`）。GOAL-927 的隔离条款逐字也要求「产品实现和验收机件**先集成到 `goal/GOAL-927`**」——量具就是验收机件，所以它到不了求值根本身就是本 AC 的缺口。

<!-- dedup-ref --> 去重与粒度（按机制，⛔ 不按症状关键词）：顶层 `grep -rn '^goal_ac:.*AC-1070' tasks/*.md` **零命中**；`grep -rln -- '--bind' tasks/*.md` 的 9 个命中里在飞者（todo/ready/needs-human）= **0**，其余为 done / superseded / directive。相邻但不同机制、本任务不越权：`gap-goal927-branch-model-acceptance-carrier`（done；量具与 `--bind` 的实装本身）、`gap-goal927-activation-gate-criterion-root`（todo；AC-1066 的激活闸求值根）、`gap-ac1065-criterion-shell-unrunnable-same-semantics`（ready；AC-1065 判据的 sh 可执行形态）、`gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind`（needs-human；AC-1069）。`task-granularity-advice.ts --touches … --json` 对本任务 Touches 返回 `peers: []`、`mentions: []` ⇒ 无合并候选，独立立案。

## Plan

1. **合并 develop（本任务最大的不确定点，已实测）**：`git merge develop`。`git merge-tree --write-tree --name-only goal/GOAL-927 develop` 本轮实测只有**一处**冲突：`CONFLICT (add/add): scripts/analysis/goal927-branch-model-acceptance.mjs` ⇒ **逐字取 develop 侧**（`git checkout --theirs -- scripts/analysis/goal927-branch-model-acceptance.mjs`，或 `git show develop:scripts/analysis/goal927-branch-model-acceptance.mjs > <该路径>`）。理由：develop 侧是带 `--bind` 的新版（`d359293d5` 2026-12-26T15:11），目标分支侧是没有 `--bind` 的旧版（`08759efd2` 2026-12-25T06:30）。`packages/quay/src/core/branch-model.ts` 与 fixtures 本轮实测**自动合并、无冲突**（develop 侧自 merge-base 起对 `branch-model.ts` 零改动），合并后 `branch-model.ts` = 目标分支自己的版本（含 `b21572783` 的完整模型实现）。
   合完立刻验三条：`grep -c bindCheck scripts/analysis/goal927-branch-model-acceptance.mjs` > 0；`git merge-base --is-ancestor develop HEAD` ⇒ exit 0；`node --experimental-strip-types --test packages/quay/test/branch-model.test.mjs`（按该测试文件头注释的正确调用方式）绿。自动合并出的 `branch-model.ts` 必须是**可工作的**实现而不是混合体；若不绿，改成整体取 develop 侧（`git checkout develop -- packages/quay/src/core/branch-model.ts`）并重跑该测试，把这次取值与理由贴进任务体 Evidence。⛔ 不手改实现字节去凑身份（那会把报告绑到一个不存在于任何提交的实现）。
2. **记录基线 SHA**：合并提交之后、写任何报告之前取 `POST_MERGE=$(git rev-parse HEAD)`，把它贴进任务体（AC4 用它证明本任务自己的提交只碰 Touches）。
3. **准备 `shipped` 臂要消费的预构建产物（⛔ 不 build）**：`plugin/vendor/quay/dist/quay.js` 是**未跟踪**的真实产物（本机现有两份：主检出 Dec-16 3005308 B、`goal-GOAL-927` worktree Dec-26 3503630 B）。新建的 worktree 不会自动带它；把**已有**的那份字节原样拷进去（⛔ 不跑任何 build、⛔ 不嵌套 build）。若选择不拷，`shipped` 臂会如实给 `not-evaluated`，`--bind` 仍必须能绑（它不复判任何臂的判决）——两条路都允许，但报告里必须真的是那样，⛔ 不得为了好看改报告。
4. **声明本轮窗口**：跑第一臂**之前**取 `STARTED_AT=$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)`；跑完最后一臂取 `FINISHED_AT=$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)`。这两个时刻就是 `round.json` 的 `window`；⛔ 不按报告反推，⛔ 不为了通过而加宽。
5. **真跑五臂**（顺序固定，`--report` 写进 `docs/evidence/goal927/round/`）：
   ```
   for arm in invariant init activation admission shipped; do
     node scripts/analysis/goal927-branch-model-acceptance.mjs --arm "$arm" --report "docs/evidence/goal927/round/$arm.json"
     echo "$arm exit=$?"
   done
   ```
   某臂 `exit=1`（RED）是**产品判决**，不是中断理由——照实保留；⛔ 不改任何 `entries` / `verdict` / `wallMs`。
6. **写 `round.json`**：`{"schema":"goal927-branch-model-round/v1","roundId":"<本轮稳定 id>","declaredAt":"<ISO-8601>","window":{"startedAt":STARTED_AT,"finishedAt":FINISHED_AT},"note":"<一行：这是什么轮>"}`。
7. **同树绑定（本任务的核心读数）**：`node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round` ⇒ 必须 `exit=0` 且 stdout 含 `bind: PASS (0 rejection(s), 0 not-evaluated reason(s))`、`round: … (span … ms, declared:round.json)`、`read-only: refs unchanged · status unchanged`、`evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped`。
   若给出**具名**拒绝（`stale-source` / `stale-producer` / `stale-fixtures` / `missing-scene` / `missing-wall` / `matrix-mismatch` / `result-state-inconsistent` / `identity-mismatch:<field>` / `ordering-violation:<arm>` / `round-mismatch` / `duplicate-arm:<id>` / `unknown-arm:<name>` / `missing-arm:<id>`）：**重跑第 3–6 步生成新一轮**（覆盖六份文件）——⛔ 不编辑报告、⛔ 不改量具/矩阵、⛔ 不改 `round.json` 去凑。若同一具名码在重跑后仍以同一字段重现、且不能由本树修好，把该码原文与两个取值贴进任务体并转 `status: needs-human`（⛔ 不放宽判据、⛔ 不造夹具轮冒充生产轮）。
8. **提交并核自己的 delta**：`git add docs/evidence/goal927/round/{invariant,init,activation,admission,shipped,round}.json && git commit`；然后 `git diff --name-only $POST_MERGE..HEAD` 只能是这六条（若本任务把自己的任务文件也一并提交，允许再多 `tasks/gap-ac1070-five-arm-round-never-declared.md` 一条）。
9. **落地后的终局读数（AC5）**：fan-in ff 到 `goal/GOAL-927` → goal-driver 刷新判据 worktree → 下一轮 goal gate 在该 cwd 用同一 `/bin/sh -c` 跑贮存 criterion。⛔ 本任务不宣布 AC-1070 achieved（那是 goal-driver 的裁决），只把「判据可以达到 pass」的那一轮真实证据交付掉。

## AC

- [ ] AC1｜五份臂报告是本轮真跑出来的、每份单独可校验：`for arm in invariant init activation admission shipped; do node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report "docs/evidence/goal927/round/$arm.json"; echo "$arm exit=$?"; done` 五条都 `exit=0` 且各含 `check: OK`；`ls docs/evidence/goal927/round/*.json | wc -l` = 6（五臂 + `round.json`）；`git status --porcelain docs/evidence/goal927/round` 为空（六份都已提交）。（贴六条命令的实际输出。）
- [ ] AC2｜同轮同身份绑定成立：`node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?` ⇒ `exit=0`，stdout 含 `bind: PASS (0 rejection(s), 0 not-evaluated reason(s))`、`round: … (span … ms, declared:round.json)`、`read-only: refs unchanged · status unchanged`、`evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped`；五条 `arm:` 行的 `commit=` 是同一个 40-hex，且 `git merge-base --is-ancestor <该 commit> HEAD` ⇒ exit 0。（贴 stdout 全文。）
- [ ] AC3｜「运行晚于实现」与「窗口包含」是并排读数，不是断言：逐臂把报告里的 `run.startedAt` 与 `git log -1 --format=%cI <该报告 source.identity.implementationCommit>` 并排打印，五臂都满足 `run.startedAt` 严格晚于该 committer 时刻；并且 `round.json` 的 `window.startedAt` ≤ 五臂中最小的 `run.startedAt`、`window.finishedAt` ≥ 最大者、`window.startedAt < window.finishedAt`。任一不符 ⇒ 本 AC 不勾，并贴差异。（贴五对时刻与两处极值比较。）
- [ ] AC4｜量具/矩阵/判据未被改动，且本任务自己的提交只碰 Touches：`grep -c bindCheck scripts/analysis/goal927-branch-model-acceptance.mjs` > 0；`git merge-base --is-ancestor develop HEAD` ⇒ exit 0；`git diff --name-only $POST_MERGE..HEAD` 的集合只能是第 8 步允许的六条（或七条，含自身任务文件）；`node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test; echo exit=$?` ⇒ `exit=0` 且含 `self-test: PASS`；本任务未改 `goals/` 下任何文件、未改 GOAL-927 的 `## 退出条件`、未改任何 AC 的 `criterion` / `expect` / `timeoutMs`。（贴五条输出与 `POST_MERGE` 的值。）
- [ ] AC5｜判据在求值根上转绿：落地后 `goal/GOAL-927` 的 tip 含本轮六份文件，criterion worktree `/home/yale/work/quay-worktrees/goal-GOAL-927` 被刷新到它；在该 cwd 以 goal gate 同一 `/bin/sh -c` 形式跑 AC-1070 贮存 criterion 原文 ⇒ `exit=0`（不再出现 `unknown argument: --bind`），随后 `.quay/gate-events.jsonl` 里 `item_id=AC-1070` 的最新事件 `verdict: pass`。本行只能由落地后的下一轮真实求值写入：执行者不得代写、不得 `--force` 或改 store 换取（待外部）。

## DoD

**真实落地 = 一轮由五臂真实运行产出、在同一棵树里经 `--bind` exit 0、并随本任务落地到 `goal/GOAL-927` 的证据轮次，被判据求值根上的 goal gate 判为 pass** —— ⛔ 不是「夹具轮绿了」「任务体里贴了一串命令」「六份文件存在」任一条算完。

1. 六份文件（五臂报告 + `round.json`）在盘上、已提交，且逐份通过单报告校验（AC1）。
2. `--bind` 在**同一棵将落地的树**里 exit 0，并打印轮次跨度、五臂 commit 与 `AC-1052..AC-1056 <- 五臂` 的证据映射（AC2）——不接受把 `round.json` 手写成能通过的值。
3. 「实现先于运行」与「同轮」是读数：五对时刻并排、窗口包含它们（AC3）。
4. 冻结段逐字未动：量具的五个 `--arm`、矩阵、`--self-test`、五条 AC 的 `criterion`/`expect`、GOAL-927 退出条件（AC4 的 diff 与 self-test 读数）。
5. 落地后求值根上判据 exit 0、gate 事件 `verdict: pass`（AC5）——这是真正的终局；⛔ 本任务不自己宣布 AC-1070 achieved。
6. ⛔ 若某臂产品判决是 RED（`invariant`/`init`/`activation`/`admission` 里可能存在），照实留在报告里并由 `--bind` 照常绑定（它不复判产品判决），⛔ 不得为了转绿改断言、删条目或换实现；`--bind` 也不得被用来「证明」某臂的产品结论。

## Dark axis (ADR-007)

L_D / L_G 不动：改动面只有 `docs/evidence/goal927/round/` 六份证据文件 + 本任务文件（合并 develop 带来的内容不是本任务新写的模块或依赖边）。L_T 上本任务改变的是「AC-1070 的判据是否**可达到 pass**」这一可达性读数——它属于证据面，不是产品面；产品实现的红绿由各臂自己的 AC 判。

## Touches

- `docs/evidence/goal927/round/invariant.json` (new)
- `docs/evidence/goal927/round/init.json` (new)
- `docs/evidence/goal927/round/activation.json` (new)
- `docs/evidence/goal927/round/admission.json` (new)
- `docs/evidence/goal927/round/shipped.json` (new)
- `docs/evidence/goal927/round/round.json` (new)
- `tasks/gap-ac1070-five-arm-round-never-declared.md`

**为什么不加测试文件**：本任务消费既有量具，不加、不改任何检测器或测试——量具的灵敏度控制就是 `--self-test`（必须逐字不变，AC4）。给它加测试等于改仪器，与 AC-1070 的 READ-ONLY 条款（frozen matrix / 五条 `--arm` / `--self-test` 原样）冲突。
