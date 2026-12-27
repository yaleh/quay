---
id: gap-ac1070-five-arm-round-never-declared
title: AC-1070 的 --bind 在判据求值根上 38/38 次
  not-evaluated（evaluationRoot=goal-GOAL-927 的量具连 --bind 都没有、round/ 从未有过一轮真实报告）⇒
  在合并了 develop 的任务树里真跑五臂 + 声明轮次，随本任务落地把量具与报告送到求值根
status: needs-human
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
goal_ac: AC-1070
depends_on:
  - gap-goal927-cross-arm-product-identity
---
**type:** plan

## Proposal

GOAL-927 退出条件第二句要求「完整矩阵和结果绑定被测源码/产物身份及本轮场景/运行，缺失、陈旧、未执行、篡改证据不得通过；真实机制运行须发生在对应实现之后」。AC-1070 是它唯一在域的承接判据，criterion 逐字：

    node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round

以下诊断是 **2026-12-26 立案时的历史读数**；后续 Evidence/Needs-Human/Continuation/Blocker 原文全部保留，不视为新契约或新轮次已经通过的证据。未来执行以本次授权修订后的 Plan/AC/DoD 为准。

**判据今天在求值根上是「读不懂」，不是「不合格」（2026-12-26 本轮实测，⛔ 非引述）**

1. `.quay/gate-events.jsonl` 里 `item_id=AC-1070` 共 **38** 条，38 条全是 `verdict: not-evaluated`、**零条 pass**。最后一条 payload 逐字：`not-evaluated (declared): acceptance failed (exit 3) — unknown argument: --bind …`，并带 `evaluationRoot=/data/home/yale/work/quay-worktrees/goal-GOAL-927`、`treeSha=687829d51713db0c59dcccd7f41494d70fc44b87`。
2. **成因 A：量具不在求值根。** 该树是 `goal/GOAL-927` 的 detached criterion worktree；`grep -c bindCheck <该树>/scripts/analysis/goal927-branch-model-acceptance.mjs` = **0**，author/develop 同一文件 = **15**。`git merge-base --is-ancestor develop goal/GOAL-927` 为假，`git rev-list --count goal/GOAL-927..develop` = **82**。注意方向：该分支自己的 `packages/quay/src/core/branch-model.ts` 反而**比 develop 新**（`b21572783`，2026-12-24T17:52；develop 侧最后一次动它是 `1fe244283`，2026-12-09）——落后的量具与被并入的 develop 面，不是产品修复本身。
3. **成因 B：轮次从未声明。** `docs/evidence/goal927/round/` 在 author 上只有 `README.md`（6014 B），在 `goal/GOAL-927` 上整个目录不存在；全仓 `find . -name round.json` 零命中。本轮实跑贮存判据：`node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round` ⇒ `bind: not-evaluated` · `NOT-EVALUATED no-arm-reports — … holds no *.json arm report (only 1 entr(y/ies): ["README.md"]) — an empty round is not a passed round` · `NOT-EVALUATED round-window-undeclared — no round.json in … — the round window must be DECLARED (goal927-branch-model-round/v1), never inferred …` · `exit=3`。
4. **⛔ 现有五份 JSON 不能顶替。** goal 分支 `docs/evidence/goal927/{invariant,init,activation,admission,shipped-entry}.json` 的 `schema` 是 `goal927-*-evidence/v1`（例：`goal927-invariant-evidence/v1`，字段 `task`/`goalAc`），**不是**臂报告的 `goal927-branch-model-acceptance/v1`；改名或搬进 `round/` 会被 `--check` 以 `schema-mismatch` / 未知 arm 具名拒绝，而那正是本 AC 要禁的替代。

**为什么上一个任务的绿不算（硬规则 4 推论三）**：`gap-goal927-branch-model-acceptance-carrier`（done）把 `--bind` 实装进了量具，并在**夹具轮**（临时目录里五份报告 + `round.json`）上 exit 0——那证明「能产出」，不证明「已产出」。生产载体 `docs/evidence/goal927/round/` 至今一轮真实报告都没有，判据求值根至今连带 `--bind` 的量具都没有 ⇒ AC-1070 的 pass 从未被任何一次真实运行达到过。本任务交付的就是那一轮：**在同一棵树里真跑五臂、声明轮次、经 `--bind` exit 0，并随本任务落地把量具与报告一起送到求值根**。

**机制落点（本任务负责把新报告送到 criterion root；量具修复由独立依赖任务负责）**：顶层 `goal_ac: AC-1070` ⇒ AC 记录 `goal: GOAL-927`（`status: active` ∧ `branch: true`）⇒ `resolveTaskMergeTargetDetail` 返回 `goal/GOAL-927`（`plugin/scripts/worker-driver.ts:3557`），任务 worktree 以 `git worktree add -b task/<id> <wt> goal/GOAL-927` 起（同文件 `:3701`）；落地 = ff 到 `goal/GOAL-927`，随后 `ensureGoalCriterionWorktree` 把判据 worktree `checkout --detach --force` 到新 tip 再跑判据（`plugin/scripts/goal-driver.ts:3606-3640`）。GOAL-927 的隔离条款逐字也要求「产品实现和验收机件**先集成到 `goal/GOAL-927`**」——量具就是验收机件，所以它到不了求值根本身就是本 AC 的缺口。

<!-- dedup-ref --> 去重与粒度（按机制，⛔ 不按症状关键词）：顶层 `grep -rn '^goal_ac:.*AC-1070' tasks/*.md` **零命中**；`grep -rln -- '--bind' tasks/*.md` 的 9 个命中里在飞者（todo/ready/needs-human）= **0**，其余为 done / superseded / directive。相邻但不同机制、本任务不越权：`gap-goal927-branch-model-acceptance-carrier`（done；量具与 `--bind` 的实装本身）、`gap-goal927-activation-gate-criterion-root`（todo；AC-1066 的激活闸求值根）、`gap-ac1065-criterion-shell-unrunnable-same-semantics`（ready；AC-1065 判据的 sh 可执行形态）、`gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind`（needs-human；AC-1069）。`task-granularity-advice.ts --touches … --json` 对本任务 Touches 返回 `peers: []`、`mentions: []` ⇒ 无合并候选，独立立案。

<!-- dedup-ref --> 2026-12-27 授权分工：本任务是 evidence production，`gap-goal927-cross-arm-product-identity` 是 meter implementation；同绑 AC-1070 但不是重复工作，由本任务顶层 depends_on 串联。本任务仍不得改量具/AC expect；新修复任务明确获准修改量具与 AC-1070 expect 的身份分层语义，保留旧 expect 原文作历史，不受本任务 AC4 的执行者禁改条款自锁。不创建重复 same-round 刷新任务。

## Plan

1. **消费上游已落地的新量具，不回退身份修复**：顶层依赖 `gap-goal927-cross-arm-product-identity` 完成后，以 `goal/GOAL-927` 的权威修复版本更新任务树并按现行流程合并 develop；记录两侧 tip、合并结果与新量具 producer/fixtures 身份。旧 Plan 在 2026-12-26 为解决无 `--bind` 的 add/add 冲突而取 develop 侧，是历史处置，不得在新轮照搬覆盖 Goal 线上已修复的量具。验证 `bindCheck` 存在、develop 已为 HEAD 祖先、相关 branch-model 测试通过（按 canonical `scripts/test.sh` 入口）；若实现或量具仍不一致，贴具名差异停车，不整体换旧实现凑身份、不在本任务改源码/量具。
2. **记录本轮基线 SHA**：上游修复与合并完成之后、写任何新报告之前取新的 `POST_MERGE=$(git rev-parse HEAD)`，贴进本任务（AC4 用它证明本任务自己的提交只碰 Touches）。旧 `63bca78f7…` 仍保留在历史 Evidence，不充当本轮基线。
3. **准备 `shipped` 臂的可核预构建供给**：只消费已有且 source → build/install 身份可复核的产物，记录实际 artifact SHA、来源、对应共同 productIdentity 与供给方法；本任务不跑任何 build、不嵌套 build，不按历史 Dec-16/Dec-26 文件大小或路径猜身份。若缺失或不可完整判定，按新量具给 exit 3 NOT-EVALUATED，报告缺什么并 park，不把缺产物当已完成来源绑定；不重签旧 JSON 或换产物后沿用旧轮。
4. **在量具修复之后预先声明本轮窗口**：第一臂运行**之前**取 `STARTED_AT=$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)` 并记录 roundId/declaredAt/start；最后一臂结束**之后**取 `FINISHED_AT=$(date -u +%Y-%m-%dT%H:%M:%S.%3NZ)`。这两个实际时刻就是 `round.json` 的 window；⛔ 不从报告倒推、⛔ 不为了通过加宽。
5. **用修复后量具真跑完整五臂**（顺序固定，`--report` 写进 `docs/evidence/goal927/round/`）：
   ```
   for arm in invariant init activation admission shipped; do
     node scripts/analysis/goal927-branch-model-acceptance.mjs --arm "$arm" --report "docs/evidence/goal927/round/$arm.json"
     echo "$arm exit=$?"
   done
   ```
   某臂 `exit=1`（RED）是**产品判决**，不是中断理由——照实保留；⛔ 不改任何 `entries` / `verdict` / `wallMs`。完整新轮必须由修复后 producer 实际生成，不挪旧 JSON 重封印假新跑；旧 AC1/3/4 的历史勾选 credit 已清除，必须新轮重新验证。
6. **完成实际声明的 `round.json`**：`{"schema":"goal927-branch-model-round/v1","roundId":"<本轮稳定 id>","declaredAt":"<首臂之前实际声明的 ISO-8601>","window":{"startedAt":STARTED_AT,"finishedAt":FINISHED_AT},"note":"<一行：这是什么轮>"}`；其余字段按上游已落地 schema，不能编造时间或从报告反推。
7. **同树分层绑定**：原 criterion 命令 `node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round` 必须真实 exit=0；保存新量具真实格式的完整 stdout，含共同 productIdentity、每臂 executionIdentity、声明轮次跨度、只读 refs/status 不变，以及 `AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped` 映射。不再硬钉五臂 module/commit 必须相同；共同产品必须一致可复算、各臂执行身份必须与真实入口/Git 对齐。
   若给出**具名**拒绝（`stale-source` / `stale-producer` / `stale-fixtures` / `missing-scene` / `missing-wall` / `matrix-mismatch` / `result-state-inconsistent` / `identity-mismatch:<field>` / `ordering-violation:<arm>` / `round-mismatch` / `duplicate-arm:<id>` / `unknown-arm:<name>` / `missing-arm:<id>`）：**重跑第 3–6 步生成新一轮**（覆盖六份文件）——⛔ 不编辑报告、⛔ 不改量具/矩阵、⛔ 不改 `round.json` 去凑。若同一具名码在重跑后仍以同一字段重现、且不能由本树修好，把该码原文与两个取值贴进任务体并转 `status: needs-human`（⛔ 不放宽判据、⛔ 不造夹具轮冒充生产轮）。
8. **提交并核自己的 delta**：`git add docs/evidence/goal927/round/{invariant,init,activation,admission,shipped,round}.json && git commit`；然后 `git diff --name-only $POST_MERGE..HEAD` 只能是这六条（若本任务把自己的任务文件也一并提交，允许再多 `tasks/gap-ac1070-five-arm-round-never-declared.md` 一条）。上游量具/expect 修复必须已在 POST_MERGE，不算本任务自行改量具。
9. **任务内真实候选求值（AC5）与正式落点独立追踪**：在可读 Goal criterion 的同形隔离候选环境，以 `/bin/sh -c` 实跑贮存 criterion 原文，并由既有 goal gate 机件实际生成可核 `item_id=AC-1070`、treeSha 绑定候选提交的 pass 事件；不要求先 done 才能验证候选，不手写事件/achieved。六文件仍须真正落到 `goal/GOAL-927`，正式 criterion root 刷新后由 driver 再真实求值，parent/独立验收读取 canonical ledger 最新正式根事件；正式根滞后则报告/park，不以候选自验、pass-external、日志计划替代终局。

## AC

- [ ] AC1｜五份臂报告是修复之后本轮真跑出来的、每份单独可校验：`for arm in invariant init activation admission shipped; do node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report "docs/evidence/goal927/round/$arm.json"; echo "$arm exit=$?"; done` 五条都 `exit=0` 且各含 `check: OK`；`ls docs/evidence/goal927/round/*.json | wc -l` = 6（五臂 + `round.json`）；`git status --porcelain docs/evidence/goal927/round` 为空（六份都已提交）。记录修复版本 producer 与本轮真实执行命令/时间，不能挪旧 JSON 或重签旧轮冒充新跑。（贴六条命令的实际输出。旧 AC1 勾选只代表下方历史轮，已清除 credit 待新轮重验。）
- [ ] AC2｜同轮共同产品一致、逐臂执行身份真实：`node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?` ⇒ `exit=0`。保存新量具真实格式的完整 stdout，必须列出跨臂一致且可复算的 common productIdentity（源码 manifest/Git 对象与构建对应关系），以及每臂 executionIdentity 的实际 module/export/sha/commit；各臂执行身份可以合法不同，不再要求五臂同一 module/commit。对共同产品与每臂 execution 分别给身份、`git merge-base --is-ancestor <相关 commit> HEAD` exit=0 的证据与严格运行时间比较；保留 declared round 的 start/finish/span、read-only refs/status 不变，以及 `AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped` evidence 映射。不靠重签假身份、删除比较或旧字面字段回显换绿。
- [ ] AC3｜「运行晚于实现」与「窗口包含」是新轮并排读数：逐臂打印 executionIdentity 实际相关实现 commit、其 `git log -1 --format=%cI <commit>` 与 `run.startedAt`，五臂都满足 run.startedAt **严格晚于**各自相关实现 committer 时刻（不是 >=），并独立核对 common product 源码/构建身份绑定；不硬钉旧 `source.identity.implementationCommit` 字段名。`round.json` 的 window.startedAt ≤ 最小 run.startedAt、window.finishedAt ≥ 最大 run.finishedAt、start < finish；start 在首臂前声明、finish 在末臂后记录，不从报告倒推。任一不符保持未勾并贴差异。（贴五对时刻、产品绑定与窗口比较；旧 AC3 credit 已清除。）
- [ ] AC4｜本任务不改量具/判据、只消费上游修复且自身提交只碰 Touches：记录上游修复 commit 与本轮 POST_MERGE；`grep -c bindCheck scripts/analysis/goal927-branch-model-acceptance.mjs` > 0，`git merge-base --is-ancestor develop HEAD` exit=0；`git diff --name-only $POST_MERGE..HEAD` 只能是第 8 步允许的六条或含自身任务文件的七条。新量具 `--self-test` 真实 exit=0，保存完整输出与新增负控实际数量，不要求旧 self-test 字节或 95 条计数恒等。冻结矩阵 14/4/15/3/3、五个 --arm criterion 与 GOAL-927 退出条件仍不变；本任务不写 goals/、不改任何 AC criterion/expect/timeoutMs，上游独立任务经人授权修改 AC-1070 expect 不受此禁令自锁。旧 AC4 credit 已清除，需新轮 diff 与自检证据。
- [ ] AC5｜候选树真实 Goal 同形求值可核：六份新轮文件已提交，在可读取 Goal criterion 的同形隔离候选环境对 AC-1070 贮存 criterion 原文执行 `/bin/sh -c` ⇒ exit=0；随后用既有 goal gate 机件实际生成 `gate=goal, item_id=AC-1070, verdict=pass` 事件，读回 evaluationRoot、事件 id/timestamp/reason、40-hex payload.treeSha，treeSha 必须绑定实际受测候选提交。两次都是实际运行，不手写 ledger/achieved，不靠日志计划或 pass-external。此项不以前置 done/正式落地作为运行条件；候选通过不替代 DoD 的真正 Goal 分支落点与正式 root 最新事件，正式根滞后须报告/park，不假勾正式验收。

## DoD

**真实落地 = 修复后量具实际生成的一轮五臂报告，在同一候选树经 `--bind` exit 0，六文件真正集成到 `goal/GOAL-927`，正式 criterion root 刷新后由真实 goal gate 判为 pass** —— 不以候选树自验、夹具绿、任务体命令计划、六文件存在或 pass-external 替代终局。

1. 六份文件（五臂报告 + `round.json`）在修复后重新真实运行产出、已提交并逐份通过单报告校验（AC1）；不得移动旧 JSON、换身份重封印或手写结果冒充新轮，旧历史 Evidence 留存。
2. 同一棵将落地的树 `--bind` exit 0，共同 productIdentity 跨臂一致可复算，各臂 executionIdentity 独立对齐真实 module/export/bytes/commit/ancestry（允许不同）；打印声明轮次跨度、只读读数与五 AC<-五臂映射（AC2）。
3. 五臂运行严格晚于各自相关实现，产品源码/构建绑定真实；窗口首臂前声明 start、末臂后记录 finish 并包含实际运行，不从报告倒推（AC3）。
4. 本任务消费独立依赖任务已落地的新量具/授权 expect，不自己改仪器；允许上游 self-test 增加负控，冻结的是五臂矩阵 14/4/15/3/3 与五条 --arm criterion，不是阻止修复的 self-test 字节。自身 delta 仍只有六文件或含任务文件的七条，GOAL 退出条件不改（AC4）。
5. 任务内候选同形执行与既有 gate 的真实事件满足 AC5；正式落点仍独立追踪：`goal/GOAL-927` tip 含六文件，criterion root 刷新，driver 在正式 root 实跑原 criterion 后 canonical ledger 最新对应事件 verdict=pass。由 parent/独立验收读取事实，不让执行器先 done 才能跑候选，也不让候选 pass 代替正式 root 证据；正式根滞后则报告/park，证据不齐不自动 done，不手写 AC-1070 achieved。
6. 若某臂产品判决是 RED，照实保留、由 bind 绑定而不复判；不得改断言、删条目、换实现换绿，bind 不证明某臂产品结论。缺失/不可读 exit 3、已知拒绝 exit 1 均不是 bind PASS，不把无法评估当完成。

## Evidence

**POST_MERGE（AC4 的基线）= `63bca78f7f0c4a6a8ef499fa34f3faed04dcbb43`。** develop 在本任务执行期间从 `d91b979d7` 前进到 `0672a2b1b`（两个提交只动 `tasks/gap-meta-metaroundstop.md`），故本任务合并了两次 develop，第二次即上面这个提交；两次都无冲突，唯一冲突一直是 `scripts/analysis/goal927-branch-model-acceptance.mjs`，逐字取 develop 侧（合并后 `git diff develop -- scripts/analysis/` 只余目标分支自己的两个分析脚本，见 AC4）。
**证据快照提交 = `a52e364c9b849e56d6f0c025bd69639726b64bc6`**（六份文件坐在 `63bca78f7` 之上）。
**轮次**：磁盘上留下的是**第二轮**；第一轮窗口 `2026-12-26T14:49:18.809Z..2026-12-26T14:51:01.632Z`（bind 同样 3 条具名拒绝），用它证明「重跑后同一具名码以同一字段重现」。两轮窗口均由 `date -u +%Y-%m-%dT%H:%M:%S.%3NZ` 在首臂之前/末臂之后取，⛔ 未按报告反推。
**预构建产物**：`plugin/vendor/quay/dist/quay.js` 由 `dispatch-worktree-setup.sh` 的 worktree-include 机制拷入（主检出 Dec-16 3005308 B，sha256 `85b13524c906…d5231880e`），⛔ 跑臂期间未跑任何 build、⛔ 未嵌套 build（退出前为满足 scoped 门对 dist 的存在要求另行 provision，见末节，字节未变）。

### AC1 — 五份报告逐份可校验 ✓

```
$ for arm in invariant init activation admission shipped; do node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report "docs/evidence/goal927/round/$arm.json"; echo "$arm exit=$?"; done
invariant exit=0 | check: OK
init exit=0 | check: OK
activation exit=0 | check: OK
admission exit=0 | check: OK
shipped exit=0 | check: OK

$ ls docs/evidence/goal927/round/*.json | wc -l
6
$ git status --porcelain docs/evidence/goal927/round | wc -l
0
```

### AC2 — 不成立（3 条具名拒绝，两轮逐字重现）✗

```
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?
bind: red
reports: /data/home/yale/work/quay-worktrees/gap-ac1070-five-arm-round-never-declared/docs/evidence/goal927/round
round: goal927-round-20261226T145323.656Z 2026-12-26T14:53:23.656Z .. 2026-12-26T14:55:07.103Z (span 103447 ms, declared:round.json)
arm: invariant — verdict=pass commit=1f08bb7387da run=2026-12-26T14:53:23.685Z..2026-12-26T14:53:25.867Z build=source
arm: init — verdict=pass commit=b21572783e94 run=2026-12-26T14:53:25.900Z..2026-12-26T14:53:28.118Z build=source
arm: activation — verdict=pass commit=b21572783e94 run=2026-12-26T14:53:28.152Z..2026-12-26T14:55:00.568Z build=source
arm: admission — verdict=pass commit=b21572783e94 run=2026-12-26T14:55:00.609Z..2026-12-26T14:55:06.280Z build=source
arm: shipped — verdict=pass commit=b21572783e94 run=2026-12-26T14:55:06.315Z..2026-12-26T14:55:07.095Z build=prebuilt-in-tree
evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped
REJECT identity-mismatch:source.identity.implementationModule — source.identity.implementationModule disagrees across the five reports: invariant="packages/quay/src/core/execution-branch-model.ts" vs init,activation,admission,shipped="packages/quay/src/core/branch-model.ts" — one matrix, one implementation
REJECT identity-mismatch:source.identity.implementationSha256 — source.identity.implementationSha256 disagrees across the five reports: invariant="15d29a2b03a2a43d0a7243965c14c5dfc0ff4efb1d2ad8fcb99be8f852e97669" vs init,activation,admission,shipped="88a3e8cd088f7d9e25b7e668fc105508c9c49a489c95f269ce1934932cf6c186" — one matrix, one implementation
REJECT identity-mismatch:source.identity.implementationCommit — source.identity.implementationCommit disagrees across the five reports: invariant="1f08bb7387da5af1ae9b69ab59d8885d9ccebb10" vs init,activation,admission,shipped="b21572783e948d7d0ec865e69c6eb8b8aaf82494" — one matrix, one implementation
read-only: refs unchanged · status unchanged

bind: RED (3 rejection(s), 0 not-evaluated reason(s))
exit=1
```

`round:`/`read-only:`/`evidence:` 三行与「窗口已声明」都成立；**唯一**不成立的是五臂同身份。程 `1f08bb7387da…`（2026-12-24T17:09:39+08:00，`feat(branch-model): complete read-only execution branch model (GOAL-927 T1)`）与 `b21572783e94…`（2026-12-24T17:52:07+08:00）互为不同提交，两者都是 HEAD 的祖先（bind 未报 `ordering-violation`），五个臂的产品判决都是 `pass`。

### AC3 — 「运行晚于实现」与窗口包含 ✓

```
invariant  run.startedAt=2026-12-26T14:53:23.685Z  commit=1f08bb7387da committer=2026-12-24T17:09:39+08:00  LATER ✓
init       run.startedAt=2026-12-26T14:53:25.900Z  commit=b21572783e94 committer=2026-12-24T17:52:07+08:00  LATER ✓
activation run.startedAt=2026-12-26T14:53:28.152Z  commit=b21572783e94 committer=2026-12-24T17:52:07+08:00  LATER ✓
admission  run.startedAt=2026-12-26T14:55:00.609Z  commit=b21572783e94 committer=2026-12-24T17:52:07+08:00  LATER ✓
shipped    run.startedAt=2026-12-26T14:55:06.315Z  commit=b21572783e94 committer=2026-12-24T17:52:07+08:00  LATER ✓

window 2026-12-26T14:53:23.656Z .. 2026-12-26T14:55:07.103Z
min(run.startedAt)=2026-12-26T14:53:23.685Z >= window.startedAt: true
max(run.finishedAt)=2026-12-26T14:55:07.095Z <= window.finishedAt: true
window.startedAt < window.finishedAt: true
```

### AC4 — 冻结段未动、自身 delta 只碰 Touches ✓

```
POST_MERGE=63bca78f7f0c4a6a8ef499fa34f3faed04dcbb43
grep -c bindCheck scripts/analysis/goal927-branch-model-acceptance.mjs  ->  10      (>0 ✓)
git merge-base --is-ancestor develop HEAD  ->  exit=0                             (✓，develop=0672a2b1b)
git diff --name-only 63bca78f7..a52e364c9  ->
  docs/evidence/goal927/round/activation.json
  docs/evidence/goal927/round/admission.json
  docs/evidence/goal927/round/init.json
  docs/evidence/goal927/round/invariant.json
  docs/evidence/goal927/round/round.json
  docs/evidence/goal927/round/shipped.json                                        (恰为允许的六条 ✓)
git diff --name-only 63bca78f7..a52e364c9 -- goals/  ->  0 行                     (✓ 未碰 goals/)
node scripts/analysis/goal927-branch-model-acceptance.mjs --self-test  ->  self-test: PASS (95/95 checks, 1694 ms)，exit=0
```

`git diff --name-only develop..HEAD -- scripts/analysis/ packages/quay/src/core/{branch-model,execution-branch-model}.ts goals/` 有 4 条，全部是 **goal 分支自己的既有提交**（`branch-model.ts`、`execution-branch-model.ts`、`goal927-independent-audit-verify.mjs`、`goal927-shipped-flow.mjs`），不是本任务写的：本任务相对 `63bca78f7` 的 delta 只有上面六条。

### 诊断对照（⛔ 不是证据、未进 `round/`、未提交）

把本轮六份报告拷到 `/tmp/ac1070-control/`，**只**把 `invariant.json` 的 `source.identity.implementation{Module,Sha256,Commit,BlobSha1}` 替换成其余四臂的取值并重新 `contentSha256` 封印（其余字节一字不动），同一 `--bind` 得：

```
bind: PASS (0 rejection(s), 0 not-evaluated reason(s))
exit=0
```

⇒ 窗口、次序、执行场景、矩阵、producer、build 标记、证据映射**全部无问题**，唯一成因是身份锚（硬规则 4 推论四：若成因不在身份锚，这条对照不会转绿）。

### 退出前读数（registry scan / verify-run / scoped 门 / anti-drift）——⛔ 不改本任务的 AC 结论

```
registry-bare-filename-scan --check --root <wt>
  PASS: bare-filename scan found 11 referenced script(s) + 1086 extra-kind ref(s); … none in dead set (after=15)   exit=0

worker-driver --verify-run --task gap-ac1070-five-arm-round-never-declared --worktree <wt> --root <repo>
  {"event":"verify-run", …, "exitCode":3, "wallMs":54094, "classification":"not-evaluated",
   "mustFix":[], "baselineRed":[], "failures":[], "reason":"no-failing-lines-in-suite-log", "baselineAvailable":false}
  ⇒ must-fix 为空，--verify-rerun 无可重跑项。

scripts/test.sh --for-task gap-ac1070-five-arm-round-never-declared --allow-thin
  第 1 次：PREBUILT_DIST_MISSING（packages/quay/dist/quay.js 与 packages/quay-native/dist/quay-native.js 均缺）
  第 2 次：provision-verify-worktree.sh 跑过之后（它按设计只 build packages/quay/dist）仍缺 quay-native dist
  第 3 次：PREBUILT_DIST_STALE — plugin/vendor/{quay,quay-native}/dist/*.js 比 packages/quay/src/abi.ts 旧
  最终 exit=3（not-evaluated，⛔ 不是 red 也不是绿）
  warning: test-selection-thin: … resolved tests for 1/7 Touches entries (0.14) < 0.5

anti-drift-touches-check --task … --worktree <wt> --merge-target goal/GOAL-927
  ANTI-DRIFT OK: task gap-ac1070-five-arm-round-never-declared — 6 actual file(s), all within declared Touches (7 glob(s))   exit=0
```

**为什么 scoped 门停在 exit 3 而没有继续追绿，也⛔ 没有写 scoped-gate 缓存**：追绿只剩一条路——重建 `packages/*/dist` 并 `sync-vendor.sh --sync-dist` 重写 `plugin/vendor/quay/dist/quay.js`，而**那个文件正是 `shipped` 臂本轮消费并记入报告的那个产物**（sha256 `85b13524c906…d5231880e`）。Plan 第 3 步对 bundle 明文 `⛔ 不 build`，重写它等于换掉自己刚交付的证据所指向的产物；且 `--write-scoped-gate-cache` 的契约是「worker 退出前跑**绿**后调用」，本门是 exit 3 不是绿，写缓存会成为一条绿的伪证。本任务的 delta 是六份 JSON 证据文件、零代码，stale-dist 是任何新 goal 分支 worktree 的既有 provisioning 状态（vendor bundle 是主检出 Dec-16 构建，goal 分支源码是 Dec-24），不是本任务引入的。为让门能跑到这一步而做的 provisioning 只写 gitignored 的 `packages/quay/dist`（`provision-verify-worktree.sh`）与 `packages/quay-native/dist`（该脚本自身提示的 `node …/build-dist.mjs`），round 之后执行；`plugin/vendor/quay/dist/quay.js` 被 worktree-include 重拷过一次但**字节未变**（re-check：`85b13524c9069ed311ae76ad925c3f74a559dbf6e65b6a310676eb3d5231880e`）。

## Needs-Human

- 阻碍原因：AC2 不可达——`--bind` 对本轮（五臂全 PASS、窗口已声明、每份单独 `--check` OK、五臂 commit 均为 HEAD 祖先）给出 3 条具名拒绝 `identity-mismatch:source.identity.implementation{Module,Sha256,Commit}`，重跑一整轮后逐字重现同一字段同一取值；成因在量具自身的身份锚（`scripts/analysis/goal927-branch-model-acceptance.mjs:1846` 让 invariant 臂锚在产品面模块 `execution-branch-model.ts`，其余四臂锚 `branch-model.ts`，而同文件 `:1918-1925` 的 `IDENTITY_FIELDS` 要求五份报告 `implementationModule/Sha256/Commit` 完全一致，两处由同一提交 `4d442a65e` 引入）⇒ 本任务 Plan 第 7 步与 AC4 同时禁止改量具，破坏 T1 模块或改报告换绿灯亦被禁 ⇒ 本树无法自我修复。

**可核依据（读代码即得，非推测）**：

- `scripts/analysis/goal927-branch-model-acceptance.mjs:1846`：
  `const ident = implementationIdentity(arm === "invariant" && ctx.surface?.module ? ctx.surface.module : "packages/quay/src/core/branch-model.ts");`
  — invariant 臂的 `ctx.surface` 来自 `resolveProductSurface()`（`:305`），`COMPLETE_MODEL_CANDIDATES[0] = packages/quay/src/core/execution-branch-model.ts`（`:233`）在本树存在且导出 `measureExecutionBranchModel`，故 invariant 臂身份 = 该模块 @ `1f08bb7387da`。
- `:1918-1925` `IDENTITY_FIELDS` 把 `source.identity.implementationModule / implementationSha256 / implementationCommit` 列为五臂必须一致的字段；`bindCheck` 在 `:2161-2185` 对每对 `[field, reader]` 比较，不一致即 `identity-mismatch:<field>` 并打印两侧取值。
- `--self-test` 看不见这条：`bindSelfTestChecks()`（`:2219`）用的是 `makeSyntheticArmReport()` 造的五份同身份夹具报告 ⇒ `PASS bind:accepts-well-formed-round — state=pass codes=none` 仍然绿（硬规则 4 推论三的教科书形态：夹具绿 ≠ 生产绿）。这也是本任务存在的理由：**第一轮真实轮次就把这个矛盾暴露出来，而此前 38 次求值连 `--bind` 都没有**。

**为什么三条路都不能走（⛔ 都是「换取」）**：① 改 `:1846` 的身份锚 = 改量具，Plan 第 7 步禁止且 AC4 的 diff 集不允许；② 删/迁 `execution-branch-model.ts` 让 surface 回落到 `branch-model.ts` = 用破坏 T1 产品换绿灯（且 invariant 臂会转 RED）；③ 改报告里的身份字段 = 伪造（那正是 AC-1070 要禁的替代）。

**建议的后续立案（机械、可核、一行量具修正）**：让五臂锚**同一**实现模块——要么 `runArm` 对所有臂都用 `resolveProductSurface()` 的结果（本树即 `execution-branch-model.ts`），要么 invariant 臂也锚 `branch-model.ts`；两种取法都必须同时满足（a）`--self-test` 仍 `95/95` 且 `bind:accepts-well-formed-round` 仍 PASS，（b）本任务已交付的两轮真实轮次（`docs/evidence/goal927/round/` 六份文件，全 PASS、窗口已声明）在修正后 `--bind` 转 `pass` 且**不再出现**这三条具名码，（c）⛔ 不动冻结矩阵、五个 `--arm` 入口、AC-1052..AC-1056 与 AC-1070 的 `criterion`/`expect`。修正落地后，AC2 与 AC5 才可能被真实求值填上。

## Dark axis (ADR-007)

L_D / L_G 不动：改动面只有 `docs/evidence/goal927/round/` 六份证据文件 + 本任务文件（合并 develop 带来的内容不是本任务新写的模块或依赖边）。L_T 上本任务改变的是「AC-1070 的判据是否**可达到 pass**」这一可达性读数——它属于证据面，不是产品面；产品实现的红绿由各臂自己的 AC 判。

**本轮读到的更强结论（L_T）**：AC-1070 的判据在当前量具下**不可达 pass**，且原因不是证据缺失而是量具内部两处声明的互相矛盾（`runArm` 的 per-arm 身份锚 vs `IDENTITY_FIELDS` 的跨臂一致要求）。本任务把这条从「未测」变成「已测且具名」，并把成因收窄到单文件单行。

该轴仍暗,理由:本任务只写 docs/evidence/goal927/round/ 六份证据文件与任务体,未新增或改动任何模块、依赖边或判据;AC4 的 diff 集（恰好六条）就是这个理由的证据

## Touches

- `docs/evidence/goal927/round/invariant.json` (new)
- `docs/evidence/goal927/round/init.json` (new)
- `docs/evidence/goal927/round/activation.json` (new)
- `docs/evidence/goal927/round/admission.json` (new)
- `docs/evidence/goal927/round/shipped.json` (new)
- `docs/evidence/goal927/round/round.json` (new)
- `tasks/gap-ac1070-five-arm-round-never-declared.md`

**为什么不加测试文件**：本任务只消费上游修复量具，不改任何检测器或测试；灵敏度由上游已落地的 `--self-test` 与新增分层负控提供，本任务实际复跑。冻结矩阵 14/4/15/3/3 与五条 --arm criterion 不变；不再要求 self-test 字节/95 条计数恒等以阻止独立量具修复。本任务自身仍不得改量具或 AC expect。

## Continuation — 2026-12-26T15:26Z（worker 续轮：复核 + 停车）

- **复核读数（本会话两次，逐字相同）**：合并 develop 前（HEAD `a52e364c9`）与合并后（HEAD `1fdf5693d`）各跑一次 `node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round` ⇒ 均 `exit=1`，三条具名拒绝 `identity-mismatch:source.identity.implementation{Module,Sha256,Commit}` 的字段与两侧取值不变。连同已记录的两轮，同一矛盾已**连续四次观测** ⇒ 不是偶发，是量具的确定性行为。
- **成因（读源码核实，非引述）**：`scripts/analysis/goal927-branch-model-acceptance.mjs:1846` 让 invariant 臂锚 `ctx.surface.module`（`resolveProductSurface()` 按 `COMPLETE_MODEL_CANDIDATES` 顺序命中 `packages/quay/src/core/execution-branch-model.ts`），其余四臂锚 `packages/quay/src/core/branch-model.ts`；同文件 `:1918-1925` 的 `IDENTITY_FIELDS` 又要求五份报告的 `implementationModule/Sha256/Commit` 完全一致 ⇒ **任何同时含这两个模块的树上 `--bind` 恒 RED**。
- **为什么 `--self-test` 与 develop 侧都看不见它**：`develop` 上**根本没有** `packages/quay/src/core/execution-branch-model.ts`（只有 `branch-model.ts`，`git cat-file -e` 实测 exec=no / branch=yes），故 develop 上 `resolveProductSurface()` 落到第三候选、五臂同身份。该模块是 AC-1052 交付、只在 `goal/GOAL-927` 线上的 T1 产物（两 ref 实测 exec=yes）⇒ **矛盾只在 goal 线及子任务树上出现，而 `--self-test` 用的是合成同身份夹具**（硬规则 4 推论三：夹具绿 ≠ 生产绿）。
- **AC2 是本任务唯一的非待外部阻塞项（机械读数，非断言）**：`fan-in-ac-completion-gate.ts --task gap-ac1070-five-arm-round-never-declared --worktree <主检出> --json` ⇒ `status=fail, checked=3/5, unchecked=2`；对**同一份任务体**仅把 AC2 勾上、放临时副本再跑 ⇒ `status=pass-external, checked=4/5, unchecked=1`（剩下的 AC5 被 `ready-pool-check.ts` 的 `EXTERNAL_ANNOTATION_SENTENCE_END` 认定为 `（待外部）`）。⇒ **AC2 修好后本任务即可落地，AC5 不必先完成**。
- **读数更正**：上一条 Blocker 的「checked 0/5」读的是 worktree 里的陈旧任务副本（当时尚未合并 develop 的 Evidence 段）；store/develop 上的真实读数是 **3/5（AC1/AC3/AC4 ✓，AC2/AC5 未勾）**。`worker-driver.ts:6217-6226` 的 union 判定只看「是否全勾」，不会因此把未勾读成合格——但续做 prompt 里「剩余未勾 5」是错的，实际只剩 AC2 + AC5。
- **处置**：按 Plan 第 7 步把本任务停为 `needs-human`（⛔ 不是 done，⛔ 未放宽任何判据）。六份真实证据轮次保留在分支 `task/gap-ac1070-five-arm-round-never-declared`（证据提交 `a52e364c9`；本会话仅再合并 develop 到 `1fdf5693d`，无冲突）；`anti-drift-touches-check --merge-target goal/GOAL-927` ⇒ `6 actual file(s), all within declared Touches`。
- **scoped 门本轮复跑（如实记录，⛔ 未换绿）**：`scripts/test.sh --for-task gap-ac1070-five-arm-round-never-declared --allow-thin` ⇒ `PREBUILT_DIST_STALE`（`plugin/vendor/quay/dist/quay.js` 与 `plugin/vendor/quay-native/dist/quay-native.js` 旧于 `packages/quay/src/abi.ts`），即 exit 3 not-evaluated，**不是红也不是绿**。未按提示重建、⛔ 未写 scoped-gate 缓存：重建会改写 `shipped` 臂本轮消费并记入报告的 bundle（sha256 `85b13524…d5231880e`），等于换掉自己刚交付的证据所指向的产物；stale-dist 是任何 goal 分支 worktree 追上 develop 后的既有 provisioning 状态（本会话合并 develop 到 `1fdf5693d` 后才出现），不是本任务引入。
- **后续只需一条量具修正（不属本任务 Touches，建议另行立案）**：让五臂锚**同一**实现模块。最小改法二选一：① `runArm` 对 invariant 臂也锚 `packages/quay/src/core/branch-model.ts`（与其余四臂同）；② 把 `branch-model.ts` 提到 `COMPLETE_MODEL_CANDIDATES` 首位，并让 invariant 臂复用矩阵声明的那个模块。验收须同时满足：`--self-test` 仍 PASS；本任务已跑过的两轮真实轮次（磁盘保留第二轮六份文件）在修正后 `--bind` 转 PASS 且不再出现这三条码；⛔ 不动冻结矩阵、五个 `--arm` 入口、AC-1052..AC-1056 与 AC-1070 的 `criterion`/`expect`。

## Continuation — 2026-12-26T15:41Z（续轮：复核 + 修法已实测）

- **复核（本轮第 5、6 次观测，逐字相同）**：先把 develop（`b9bd4adf2`）合进任务分支（合并提交 `f6c0e6397`，无冲突；自动合并项只有本任务文件与 `tasks/gap-meta-call-ac-1060-parked-unpark-no-unpark-check-ac.md`）。合并前后各跑一次 `node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round` ⇒ 均 `bind: RED (3 rejection(s), 0 not-evaluated reason(s))` / `exit=1`，三条码仍是 `identity-mismatch:source.identity.implementation{Module,Sha256,Commit}`，两侧取值与上轮逐字相同（invariant=`packages/quay/src/core/execution-branch-model.ts` @ `1f08bb7387da…`；其余四臂=`packages/quay/src/core/branch-model.ts` @ `b21572783e94…`）。连同本体内已记录的两轮与 2026-12-26T15:26Z 那一轮的两处观测，同一具名矛盾已**连续六次观测**。
- **修法已实测（本轮新增读数；⛔ 不是交付证据）**：在本 worktree 里**临时**把 `:1846` 改成一行 `implementationIdentity("packages/quay/src/core/branch-model.ts")`（即上节「建议的后续立案」的①），把五臂重跑到 `/tmp/ac1070-fix-diag/round/`（⛔ 未写 `docs/evidence/goal927/round/`）：

  ```
  STARTED_AT=2026-12-26T15:35:42.833Z        FINISHED_AT=2026-12-26T15:37:27.745Z
  invariant exit=0 · init exit=0 · activation exit=0 · admission exit=0 · shipped exit=0
  --check 逐份：五份都 exit=0
  --bind --reports /tmp/ac1070-fix-diag/round
    round: diag-20261226T153727.747Z 2026-12-26T15:35:42.833Z .. 2026-12-26T15:37:27.745Z (span 104912 ms, declared:round.json)
    arm: invariant/init/activation/admission/shipped — 五条 verdict=pass、commit 全为 b21572783e94（同一 40-hex）
    bind: PASS (0 rejection(s), 0 not-evaluated reason(s))                      exit=0
  --self-test（同一改动下）   self-test: PASS (95/95 checks, 1797 ms)            exit=0
  ```

  ⇒ 那条修法从**建议**升为**已实测可行**：单行改动、五臂同身份、真实轮次可 PASS，且 `--self-test` 覆盖的 95 条判据一条未动。该改法不隐藏 invariant 臂测了什么——修正后的 invariant 报告仍记 `source.identity.productSurface.module = packages/quay/src/core/execution-branch-model.ts`，而 `implementationModule = packages/quay/src/core/branch-model.ts`（五臂共享的实现锚）；两份读数并排，⛔ 不是把 surface 也报成 `branch-model.ts`。
- **那条诊断轮为什么不是交付证据（已还原、已核）**：它由**被改过的量具**产出（`producer.scriptSha256` 属于那份改本），提交它等于用改过的仪器产出冒充生产轮——正是 AC-1070 要禁的形态。临时改动已 `git checkout --` 还原，`sha256sum scripts/analysis/goal927-branch-model-acceptance.mjs` = `568b9479a76fc4fd864c1d8f4da070104b66fc5dbd01a10d59e802a91fc61ebf`（= HEAD 版）；六份交付证据 sha256 一字未变（`invariant b342210b…` · `init 279ee44e…` · `activation 02bc6671…` · `admission e9be4ebb…` · `shipped 4ce1752c…` · `round 5591fa35…`）；`git status --porcelain` 只剩既有 untracked `.quay/verify-state-gap-ac1070-five-arm-round-never-declared.json`；还原后对**交付轮**再跑 `--bind` ⇒ 仍 `bind: RED (3 rejection(s))`。诊断产物只留在 `/tmp/ac1070-fix-diag/round/`（六份）：⛔ 不提交、⛔ 不进 `round/`。
- **为什么仍然不在本任务里落这条修正（结构上不可达，不是没做）**：AC4 要求 `git diff --name-only $POST_MERGE..HEAD` 的集合恰为六条（七条含任务文件）；修正一旦进本任务提交，该集合就多出 `scripts/analysis/goal927-branch-model-acceptance.mjs` ⇒ AC4 红，而 AC4 与 Plan 第 7 步同时禁止执行者自查时改量具。⇒ 修正必须作为**独立任务**落地，或由人**显式授权**改本任务的 AC4/Touches——只有人能放宽，执行者不得自行放宽。
- **派发环（本轮机械现象，供 manager 裁定；不属本任务可修面）**：`git log -p` 逐字——`c8f5a90d0`（23:27）把本任务 `ready→needs-human`，`03736e7a7`（23:29）「记录未落地原因（worker exited-not-landed）」把它写回 `status: todo`，`b9bd4adf2`（23:30）promotion-driver `todo→ready` ⇒ 同一个结构上不可能完成的任务被再次派回（本轮即其一）。本轮仍按 Plan 第 7 步停车、保留分支与 worktree；若继续机械重派，成因在「not-landed 簿记把 needs-human 写回 todo」那一层，不在本任务的 AC 本身。
- **退出前读数（本轮复跑，与上轮一致）**：

  ```
  registry-bare-filename-scan --check --root <wt>
    PASS: bare-filename scan found 11 referenced script(s) + 1086 extra-kind ref(s); … none in dead set (after=15)   exit=0
  worker-driver --verify-run --task … --worktree <wt> --root <repo>
    {"event":"verify-run",…,"exitCode":3,"wallMs":49088,"classification":"not-evaluated",
     "mustFix":[],"baselineRed":[],"failures":[],"reason":"no-failing-lines-in-suite-log","baselineAvailable":false}
    ⇒ must-fix 为空，--verify-rerun 无可重跑项。
  scripts/test.sh --for-task gap-ac1070-five-arm-round-never-declared --allow-thin
    PREBUILT_DIST_STALE（plugin/vendor/{quay,quay-native}/dist/*.js 旧于 packages/quay/src/abi.ts）⇒ exit=3（not-evaluated）
    ⛔ 未重建、⛔ 未写 scoped-gate 缓存：重建会改写 shipped 臂消费并记入报告的 bundle（85b13524…d5231880e），
       等于换掉自己刚交付的证据所指的产物；且写缓存的契约是「跑绿后调用」，exit 3 不是绿。
  anti-drift-touches-check --task … --worktree <wt> --merge-target goal/GOAL-927
    ANTI-DRIFT OK: … 6 actual file(s), all within declared Touches (7 glob(s))   exit=0
  ```

- **请求（需人一行裁定，二选一）**：① 立案量具修正任务（spec 与已实测读数见本节与上面的 Needs-Human 段；验收三条里 (a)「`--self-test` 仍 PASS」本轮已有实测）；② 显式授权把 `scripts/analysis/goal927-branch-model-acceptance.mjs` 加进本任务 Touches 并放宽 AC4 的 diff 集合。任一条落地后，本任务只需重跑五臂 + 声明轮次 + `--bind` 即可勾 AC2，随后落地、由下一轮真实求值填 AC5。

## Blocker

**2026-12-26T15:29:11.317Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 3/5，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：86ece578-3180-4aba-9d53-6b2ecaaebc32

## Human-authorized revision — 2026-12-27

用户本会话明确授权修订收尾契约并另立量具修复任务。旧停车的人类决策已解决：由独立 meter implementation 任务负责共同 productIdentity 与逐臂 executionIdentity 分层、获准经 Goal ABI 修改 AC-1070 expect；本 evidence production 任务仍不得改量具/expect，顶层 depends_on=`gap-goal927-cross-arm-product-identity`，待其修复后才真实重新生成完整五臂与 round.json。相同 goal_ac=AC-1070 是独立实现/证据分工，不是重复立案；未创建 same-round-evidence-refresh 任务。

历史 Needs-Human/Continuation 中把所有臂硬锚同一模块的一行改法、固定五臂 commit 一致、self-test 逐字冻结、旧轮可重用及 pass-external 即可收尾的说法，仅保留为历史，不是本次授权方案。新方案要求共同产品一致可复算、各臂执行入口/bytes/commit/祖先/严格次序分别真实校验；冻结矩阵与五条 --arm criterion 不改，self-test 可由独立修复任务增加负控。AC1/AC3/AC4 的旧勾选已依授权清除，AC2/AC5 继续未勾，全部待新轮实测，不把历史证据当新轮通过。

候选树可在任务内实际执行原 criterion 并由既有 gate 生成绑定候选 treeSha 的事件，不再设「先 done 才能执行」循环；六文件真正落 Goal 分支、正式 criterion root 刷新后的 canonical 最新 pass 仍是独立终局证据，由 parent/独立验收读取，滞后或缺失须报告/park，不能用候选日志、计划或 pass-external 代替。本次保持 needs-human，不 statusflip、不手写 achieved；后续恢复由独立 CAS 状态动作处理。
