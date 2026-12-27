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
3. **成因 B：轮次从未声明。** `docs/evidence/goal927/round/` 在 author 上只有 `README.md`（6014 B），在 `goal/GOAL-927` 上整个目录不存在；全仓 `find . -name round.json` 零命中。本轮实跑贮存判据：`node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round` ⇒ `bind: not-evaluated` · `NOT-EVALUATED no-arm-reports — … holds no *.json arm report (only 1 entr(y/ies): [\"README.md\"]) — an empty round is not a passed round` · `NOT-EVALUATED round-window-undeclared — no round.json in … — the round window must be DECLARED (goal927-branch-model-round/v1), never inferred …` · `exit=3`。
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
6. **完成实际声明的 `round.json`**：`{\"schema\":\"goal927-branch-model-round/v1\",\"roundId\":\"<本轮稳定 id>\",\"declaredAt\":\"<首臂之前实际声明的 ISO-8601>\",\"window\":{\"startedAt\":STARTED_AT,\"finishedAt\":FINISHED_AT},\"note\":\"<一行：这是什么轮>\"}`；其余字段按上游已落地 schema，不能编造时间或从报告反推。
7. **同树分层绑定**：原 criterion 命令 `node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round` 必须真实 exit=0；保存新量具真实格式的完整 stdout，含共同 productIdentity、每臂 executionIdentity、声明轮次跨度、只读 refs/status 不变，以及 `AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped` 映射。不再硬钉五臂 module/commit 必须相同；共同产品必须一致可复算、各臂执行身份必须与真实入口/Git 对齐。
   若给出**具名**拒绝（`stale-source` / `stale-producer` / `stale-fixtures` / `missing-scene` / `missing-wall` / `matrix-mismatch` / `result-state-inconsistent` / `identity-mismatch:<field>` / `ordering-violation:<arm>` / `round-mismatch` / `duplicate-arm:<id>` / `unknown-arm:<name>` / `missing-arm:<id>`）：**重跑第 3–6 步生成新一轮**（覆盖六份文件）——⛔ 不编辑报告、⛔ 不改量具/矩阵、⛔ 不改 `round.json` 去凑。若同一具名码在重跑后仍以同一字段重现、且不能由本树修好，把该码原文与两个取值贴进任务体并转 `status: needs-human`（⛔ 不放宽判据、⛔ 不造夹具轮冒充生产轮）。
8. **提交并核自己的 delta**：`git add docs/evidence/goal927/round/{invariant,init,activation,admission,shipped,round}.json && git commit`；然后 `git diff --name-only $POST_MERGE..HEAD` 只能是这六条（若本任务把自己的任务文件也一并提交，允许再多 `tasks/gap-ac1070-five-arm-round-never-declared.md` 一条）。上游量具/expect 修复必须已在 POST_MERGE，不算本任务自行改量具。
9. **任务内真实候选求值（AC5）与正式落点独立追踪**：在可读 Goal criterion 的同形隔离候选环境，以 `/bin/sh -c` 实跑贮存 criterion 原文，并由既有 goal gate 机件实际生成可核 `item_id=AC-1070`、treeSha 绑定候选提交的 pass 事件；不要求先 done 才能验证候选，不手写事件/achieved。六文件仍须真正落到 `goal/GOAL-927`，正式 criterion root 刷新后由 driver 再真实求值，parent/独立验收读取 canonical ledger 最新正式根事件；正式根滞后则报告/park，不以候选自验、pass-external、日志计划替代终局。

## AC

- [x] AC1｜五份臂报告是修复之后本轮真跑出来的、每份单独可校验：`for arm in invariant init activation admission shipped; do node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report "docs/evidence/goal927/round/$arm.json"; echo "$arm exit=$?"; done` 五条都 `exit=0` 且各含 `check: OK`；`ls docs/evidence/goal927/round/*.json | wc -l` = 6（五臂 + `round.json`）；`git status --porcelain docs/evidence/goal927/round` 为空（六份都已提交）。记录修复版本 producer 与本轮真实执行命令/时间，不能挪旧 JSON 或重签旧轮冒充新跑。（贴六条命令的实际输出。旧 AC1 勾选只代表下方历史轮，已清除 credit 待新轮重验。）
- [x] AC2｜同轮共同产品一致、逐臂执行身份真实：`node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?` ⇒ `exit=0`。保存新量具真实格式的完整 stdout，必须列出跨臂一致且可复算的 common productIdentity（源码 manifest/Git 对象与构建对应关系），以及每臂 executionIdentity 的实际 module/export/sha/commit；各臂执行身份可以合法不同，不再要求五臂同一 module/commit。对共同产品与每臂 execution 分别给身份、`git merge-base --is-ancestor <相关 commit> HEAD` exit=0 的证据与严格运行时间比较；保留 declared round 的 start/finish/span、read-only refs/status 不变，以及 `AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped` evidence 映射。不靠重签假身份、删除比较或旧字面字段回显换绿。
- [x] AC3｜「运行晚于实现」与「窗口包含」是新轮并排读数：逐臂打印 executionIdentity 实际相关实现 commit、其 `git log -1 --format=%cI <commit>` 与 `run.startedAt`，五臂都满足 run.startedAt **严格晚于**各自相关实现 committer 时刻（不是 >=），并独立核对 common product 源码/构建身份绑定；不硬钉旧 `source.identity.implementationCommit` 字段名。`round.json` 的 window.startedAt ≤ 最小 run.startedAt、window.finishedAt ≥ 最大 run.finishedAt、start < finish；start 在首臂前声明、finish 在末臂后记录，不从报告倒推。任一不符保持未勾并贴差异。（贴五对时刻、产品绑定与窗口比较；旧 AC3 credit 已清除。）
- [x] AC4｜本任务不改量具/判据、只消费上游修复且自身提交只碰 Touches：记录上游修复 commit 与本轮 POST_MERGE；`grep -c bindCheck scripts/analysis/goal927-branch-model-acceptance.mjs` > 0，`git merge-base --is-ancestor develop HEAD` exit=0；`git diff --name-only $POST_MERGE..HEAD` 只能是第 8 步允许的六条或含自身任务文件的七条。新量具 `--self-test` 真实 exit=0，保存完整输出与新增负控实际数量，不要求旧 self-test 字节或 95 条计数恒等。冻结矩阵 14/4/15/3/3、五个 --arm criterion 与 GOAL-927 退出条件仍不变；本任务不写 goals/、不改任何 AC criterion/expect/timeoutMs，上游独立任务经人授权修改 AC-1070 expect 不受此禁令自锁。旧 AC4 credit 已清除，需新轮 diff 与自检证据。
- [x] AC5｜候选树真实 Goal 同形求值可核：六份新轮文件已提交，在可读取 Goal criterion 的同形隔离候选环境对 AC-1070 贮存 criterion 原文执行 `/bin/sh -c` ⇒ exit=0；随后用既有 goal gate 机件实际生成 `gate=goal, item_id=AC-1070, verdict=pass` 事件，读回 evaluationRoot、事件 id/timestamp/reason、40-hex payload.treeSha，treeSha 必须绑定实际受测候选提交。两次都是实际运行，不手写 ledger/achieved，不靠日志计划或 pass-external。此项不以前置 done/正式落地作为运行条件；候选通过不替代 DoD 的真正 Goal 分支落点与正式 root 最新事件，正式根滞后须报告/park，不假勾正式验收。

## DoD

**真实落地 = 修复后量具实际生成的一轮五臂报告，在同一候选树经 `--bind` exit 0，六文件真正集成到 `goal/GOAL-927`，正式 criterion root 刷新后由真实 goal gate 判为 pass** —— 不以候选树自验、夹具绿、任务体命令计划、六文件存在或 pass-external 替代终局。

1. 六份文件（五臂报告 + `round.json`）在修复后重新真实运行产出、已提交并逐份通过单报告校验（AC1）；不得移动旧 JSON、换身份重封印或手写结果冒充新轮，旧历史 Evidence 留存。
2. 同一棵将落地的树 `--bind` exit 0，共同 productIdentity 跨臂一致可复算，各臂 executionIdentity 独立对齐真实 module/export/bytes/commit/ancestry（允许不同）；打印声明轮次跨度、只读读数与五 AC<-五臂映射（AC2）。
3. 五臂运行严格晚于各自相关实现，产品源码/构建绑定真实；窗口首臂前声明 start、末臂后记录 finish 并包含实际运行，不从报告倒推（AC3）。
4. 本任务消费独立依赖任务已落地的新量具/授权 expect，不自己改仪器；允许上游 self-test 增加负控，冻结的是五臂矩阵 14/4/15/3/3 与五条 --arm criterion，不是阻止修复的 self-test 字节。自身 delta 仍只有六文件或含任务文件的七条，GOAL 退出条件不改（AC4）。
5. 任务内候选同形执行与既有 gate 的真实事件满足 AC5；正式落点仍独立追踪：`goal/GOAL-927` tip 含六文件，criterion root 刷新，driver 在正式 root 实跑原 criterion 后 canonical ledger 最新对应事件 verdict=pass。由 parent/独立验收读取事实，不让执行器先 done 才能跑候选，也不让候选 pass 代替正式 root 证据；正式根滞后则报告/park，证据不齐不自动 done，不手写 AC-1070 achieved。
6. 若某臂产品判决是 RED，照实保留、由 bind 绑定而不复判；不得改断言、删条目、换实现换绿，bind 不证明某臂产品结论。缺失/不可读 exit 3、已知拒绝 exit 1 均不是 bind PASS，不把无法评估当完成。

## Evidence — 2026-12-27 round #4（修复后量具；本任务据此勾选的唯一轮次）

**上游修复与合并。** 量具修复提交 = `0458cc03e`（`goal927 identity: split shared PRODUCT identity from per-arm EXECUTION identity`，改 `scripts/analysis/goal927-branch-model-acceptance.mjs` + 新增 `scripts/analysis/goal927-product-identity.mjs`），由 `gap-goal927-cross-arm-product-identity`（done）落地，`goal/GOAL-927` 合并时 tip = `647ad5180`。
- `git merge goal/GOAL-927` ⇒ `bdc9edd8d`，唯一冲突 `scripts/analysis/goal927-branch-model-acceptance.mjs`。本分支那一侧是 2026-12-26 的历史处置（"取 develop 侧"）且**没有任何独有内容**——解析后与 `goal/GOAL-927:scripts/analysis/goal927-branch-model-acceptance.mjs` 逐字节相同（`git show goal/GOAL-927:… | diff - …` ⇒ IDENTICAL）⇒ 取 Goal 线修复版，未回退。
- `git merge develop`（`8ba050f21`）⇒ `0b16ac5af`，无冲突。
- **POST_MERGE = `0b16ac5af83800a543a5520384b4eddddf37613a`**（本轮基线；上游修复与 develop 均为其后代/祖先关系中的既有内容）。

**⛔ 被本轮自己作废的 round #3（如实记录）。** 先跑的一轮（提交 `9525bf822`，window `2026-12-27T07:45:45.614Z..07:47:27.660Z`）是一次**真实**运行且 `--bind` 已 exit 0，但它把 `shipped` 臂绑到**主检出的陈旧 Dec-16 bundle** `85b13524…`（3005308 B），而 build record `docs/evidence/goal927/shipped-entry.json` 记的 `artifact` / `vendorCore.sha256` 是 `9d3a72c33480…`（3508809 B，`build->artifact: diverged` 那条读数就是它），`/data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js` 也正是后者。用陈旧产物绑定的轮次在正式 criterion root 上会以 `execution-identity-mismatch`（shipped）被拒 ⇒ 该轮**不作为交付证据**，以 round #4 覆盖；round #3 的读数保留在 git 历史 `9525bf822`。

**预构建供给（Plan 第 3 步；⛔ 本轮未跑 build、⛔ 未嵌套 build）。** 只做一次 `cp -p`：`/data/home/yale/work/quay-worktrees/goal-GOAL-927/plugin/vendor/quay/dist/quay.js` → 本 worktree 同名路径，供给后 `sha256sum` = `9d3a72c3348045bf099184fab6c9ae79dbf7af220dda0686e8e1ffe7d37a13c5`，3508809 B，mtime Dec 27 00:03（= `gap-goal927-cross-arm-product-identity` 真实 build 的产物），与 build record 的 `vendorCore.sha256` 一致。该路径 gitignored，不进树、不改 treeSha。

### AC1 — 五份报告逐份可校验 ✓

```
$ for arm in invariant init activation admission shipped; do node scripts/analysis/goal927-branch-model-acceptance.mjs --check --report "docs/evidence/goal927/round/$arm.json"; echo "$arm exit=$?"; done
invariant  exit=0   check: OK
init       exit=0   check: OK
activation exit=0   check: OK
admission  exit=0   check: OK
shipped    exit=0   check: OK

$ ls docs/evidence/goal927/round/*.json | wc -l
6
$ git status --porcelain docs/evidence/goal927/round | wc -l
0
```

**producer（本轮真实执行的身份）**：`scriptSha256=ef93b7a231a1a69ac7f70fba3cf40517944b6e4b7835872a8885e86ad65f7301`（= `goal/GOAL-927` 修复版，本任务未改）、`fixturesSha256=92e6ffab2c9f19772ceb8e9c6c22093a137d1524b8259dde7c349ae8029e24d9`、`node=v24.21.0`、`cwd=/data/home/yale/work/quay-worktrees/gap-ac1070-five-arm-round-never-declared`、`matrixSha256=930dff36c7aae9e018356cd9a2854eb0d8cc16cd8c6e2dcae16a8f55c6935631`。
**真实执行命令/时刻（每臂单跑，窗口外取时刻）**：`STARTED_AT=2026-12-27T07:52:12.494Z` / `DECLARED_AT=2026-12-27T07:52:12.495Z` / `FINISHED_AT=2026-12-27T07:53:54.814Z`，五臂 `exit=0` 并且各臂自报 `PASS (14/14 / 4/4 / 15/15 / 3/3 / 3/3)`。

### AC2 — `--bind` exit 0，共同产品一致、逐臂执行身份真实 ✓

```
$ node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round; echo exit=$?
bind: pass
reports: /data/home/yale/work/quay-worktrees/gap-ac1070-five-arm-round-never-declared/docs/evidence/goal927/round
round: goal927-round-20261227T075212.494Z 2026-12-27T07:52:12.494Z .. 2026-12-27T07:53:54.814Z (span 102320 ms, declared:round.json)
product: manifest=4f2cdde76e36dd31d0149b8e3d61e54dca002103eaa5f8948c8eb35cdf1f62ee modules=12 arms=invariant,init,activation,admission,shipped
  product-source: packages/quay/bin/quay.ts sha256=eece7d36f034 commit=10207b814f7a blob=71b3e3629142
  product-source: packages/quay/src/core/branch-model.ts sha256=88a3e8cd088f commit=b21572783e94 blob=1aea32ff8d4b
  product-source: packages/quay/src/core/execution-activation-probe.ts sha256=1eb4b0504591 commit=bb3f8302d1b8 blob=9da137e970c8
  product-source: packages/quay/src/core/execution-branch-model.ts sha256=15d29a2b03a2 commit=1f08bb7387da blob=bbb329d05b2c
  product-source: packages/quay/src/domain/control-plane-http.ts sha256=66881dc31209 commit=988edfc90510 blob=be745b38d161
  product-source: packages/quay/src/domain/execution-branch-policy.ts sha256=a966fdb1c091 commit=b91e87186c35 blob=882fcbdf2bc9
  product-source: packages/quay/src/driver-control.ts sha256=588c38bcc721 commit=74a1261e9d24 blob=41f46d3f68e2
  product-source: packages/quay/src/init.ts sha256=f3131850fb65 commit=46832d14f305 blob=28591e60852c
  product-source: packages/quay/src/serve/serve.ts sha256=040015157355 commit=bb3f8302d1b8 blob=8d6a0e330ab9
  product-source: plugin/scripts/driver-runtime.ts sha256=6e964a4757c6 commit=0b65c8c64f3c blob=71e0b5fde205
  product-source: plugin/scripts/promotion-driver.ts sha256=9c846d8def41 commit=b91e87186c35 blob=e550e0d34800
  product-source: plugin/scripts/ready-pool-check.ts sha256=8134534a7737 commit=3d0133f44027 blob=5d1127f12342
  build-chain: partial artifact=plugin/vendor/quay/dist/quay.js sha256=9d3a72c33480 bytes=3508809
    source->build: partial — 9/12 module(s) agree with the build record, 3 not covered, 0 differ
    build->artifact: agreed — record.artifact.sha256=9d3a72c33480 vs live artifact.sha256=9d3a72c33480
    artifact->install: agreed — the in-tree prebuilt entry the shipped arm installs (3508809 bytes)
arm: invariant — verdict=pass build=source wall=2392 ms
  execution: entry=packages/quay/src/core/execution-branch-model.ts (source :: measureExecutionBranchModel) entrySha256=15d29a2b03a2 anchor=packages/quay/src/core/execution-branch-model.ts@1f08bb7387da run=2026-12-27T07:52:12.522Z..2026-12-27T07:52:14.914Z
arm: init — verdict=pass build=source wall=2457 ms
  execution: entry=packages/quay/bin/quay.ts (source) entrySha256=eece7d36f034 anchor=packages/quay/src/core/branch-model.ts@b21572783e94 run=2026-12-27T07:52:14.955Z..2026-12-27T07:52:17.412Z
arm: activation — verdict=pass build=source wall=90713 ms
  execution: entry=packages/quay/bin/quay.ts (source) entrySha256=eece7d36f034 anchor=packages/quay/src/core/branch-model.ts@b21572783e94 run=2026-12-27T07:52:17.449Z..2026-12-27T07:53:48.162Z
arm: admission — verdict=pass build=source wall=5526 ms
  execution: entry=plugin/scripts/promotion-driver.ts (source) entrySha256=9c846d8def41 anchor=packages/quay/src/core/branch-model.ts@b21572783e94 run=2026-12-27T07:53:48.210Z..2026-12-27T07:53:53.736Z
arm: shipped — verdict=pass build=prebuilt-in-tree wall=1033 ms
  execution: entry=plugin/vendor/quay/dist/quay.js (prebuilt) entrySha256=9d3a72c33480 anchor=packages/quay/src/core/branch-model.ts@b21572783e94 run=2026-12-27T07:53:53.771Z..2026-12-27T07:53:54.804Z
evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped
read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical

bind: PASS (0 rejection(s), 0 not-evaluated reason(s))
exit=0
```

**读法**：`source.product.manifestSha256` 五臂**同值**（`4f2cdde76e36…`，12 个枚举模块，每模块带 sha256 + commit + blob，可逐条重算）；`source.execution` **允许不同**并**实际不同**——四个不同入口（`execution-branch-model.ts` / `quay.ts` / `promotion-driver.ts` / 预构建 `quay.js`），invariant 臂正是那个在旧规则下被误拒的 `execution-branch-model.ts`。两臂共用 `quay.ts` 但各自 `anchor`/`run` 独立核验。只读读数逐项不变（`status`/`HEAD`/own refs/shared ref set）。
**ancestry（每臂 anchor commit 均为 HEAD 祖先）**：`git merge-base --is-ancestor 1f08bb7387da… HEAD` ⇒ exit 0；`… b21572783e94… HEAD` ⇒ exit 0。

### AC3 — 运行严格晚于实现 + 窗口包含 ✓

```
invariant  run.startedAt=2026-12-27T07:52:12.522Z  impl.commit=1f08bb7387da  committer=2026-12-24T17:09:39+08:00  STRICTLY_LATER=true ANCESTOR=true
init       run.startedAt=2026-12-27T07:52:14.955Z  impl.commit=b21572783e94  committer=2026-12-24T17:52:07+08:00  STRICTLY_LATER=true ANCESTOR=true
activation run.startedAt=2026-12-27T07:52:17.449Z  impl.commit=b21572783e94  committer=2026-12-24T17:52:07+08:00  STRICTLY_LATER=true ANCESTOR=true
admission  run.startedAt=2026-12-27T07:53:48.210Z  impl.commit=b21572783e94  committer=2026-12-24T17:52:07+08:00  STRICTLY_LATER=true ANCESTOR=true
shipped    run.startedAt=2026-12-27T07:53:53.771Z  impl.commit=b21572783e94  committer=2026-12-24T17:52:07+08:00  STRICTLY_LATER=true ANCESTOR=true

window 2026-12-27T07:52:12.494Z .. 2026-12-27T07:53:54.814Z  span=102320 ms
min(run.startedAt)=2026-12-27T07:52:12.522Z >= window.startedAt: true
max(run.finishedAt)=2026-12-27T07:53:54.804Z <= window.finishedAt: true
window.startedAt < window.finishedAt: true
```

窗口的 start 在首臂**之前**、finish 在末臂**之后**由 `date -u +%Y-%m-%dT%H:%M:%S.%3NZ` 取，⛔ 未从报告倒推。产品绑定独立核过：manifest 跨臂同值且 `build->artifact` / `artifact->install` 两条链都 `agreed`（见 AC2 stdout）。

### AC4 — 未改量具/判据，自身 delta 只碰 Touches ✓

```
POST_MERGE = 0b16ac5af83800a543a5520384b4eddddf37613a
grep -c bindCheck scripts/analysis/goal927-branch-model-acceptance.mjs     ->  11   (>0 ✓)
git merge-base --is-ancestor develop HEAD                                  ->  exit 0
git merge-base --is-ancestor goal/GOAL-927 HEAD                            ->  exit 0
git diff --name-only $POST_MERGE..HEAD                                     ->
  docs/evidence/goal927/round/activation.json
  docs/evidence/goal927/round/admission.json
  docs/evidence/goal927/round/init.json
  docs/evidence/goal927/round/invariant.json
  docs/evidence/goal927/round/round.json
  docs/evidence/goal927/round/shipped.json                                  (六条 ✓)
git diff --name-only $POST_MERGE..HEAD -- goals/     ->  0 行
git diff --name-only $POST_MERGE..HEAD -- scripts/   ->  0 行              (未改量具)
```

（提交任务体后本条集合变为七条，第七项是 `tasks/gap-ac1070-five-arm-round-never-declared.md`，AC4 允许。）
`--self-test` 实测 **exit=0**，`self-test: PASS (132/132 checks, 33663 ms)`，其中 `bind:controls-enumerated — 35 control(s), 0 without a named reason`（含 `accepts-same-product-different-execution:exit=0`、`rejects-different-product:exit=1:init:product:stale-product`、`rejects-execution-bytes/entry/commit`、`rejects-out-of-order-run` / `rejects-equal-timestamp-run` / `rejects-non-ancestor-commit`、`rejects-stale-producer/fixtures`、`rejects-hand-written-product`、`rejects-pre-repair-round:exit=1:invariant:missing-product-identity`、`missing-artifact-is-not-evaluated:exit=3` 等），未要求旧 95 条字节恒等。
冻结矩阵不变：五臂条目数 **14 / 4 / 15 / 3 / 3**（与 reports 的 `entries.length` 逐臂一致），`matrixSha256=930dff36…` 五臂同值；五个 `--arm` 入口与 GOAL-927 退出条件未动；本任务未写 `goals/`、未改任何 AC 的 criterion/expect/timeoutMs。

### AC5 — 候选树真实 Goal 同形求值（criterion 原文 + 既有 gate 事件）✓

候选环境（与 Goal criterion root 同形、可读 Goal 记录、无 `goal/GOAL-927` 本地 ref ⇒ 判据 cwd 落在候选根）：

```
git clone -q --shared --single-branch --branch task/gap-ac1070-five-arm-round-never-declared /data/home/yale/work/quay /tmp/ac1070-candidate-721ec37f6
git -C … checkout -q --detach 721ec37f6a90ab7001990711cd8ba4a9a8823be0
ln -sfn /data/home/yale/work/quay/node_modules …/node_modules          # 同 dispatch-worktree-setup 的做法
cp -p <goal-GOAL-927>/plugin/vendor/quay/dist/quay.js …/plugin/vendor/quay/dist/quay.js   # 同一 9d3a72c3 产物
git -C … rev-parse HEAD HEAD^{tree}   ->  721ec37f6a90ab7001990711cd8ba4a9a8823be0 / 6948cf0b2bb7ef8d9d893383f4ae388f1794d4dc
git -C … rev-parse --verify goal/GOAL-927^{commit}  ->  ABSENT
git -C … status --porcelain  ->  empty（两份供给都 gitignored）
```

**(1) 贮存 criterion 原文经 `/bin/sh -c` 实跑**（criterion 从 Goal ABI `goal get AC-1070 --store` 读出，未手抄）：

```
$ /bin/sh -c 'node scripts/analysis/goal927-branch-model-acceptance.mjs --bind --reports docs/evidence/goal927/round'
bind: pass
round: goal927-round-20261227T075212.494Z 2026-12-27T07:52:12.494Z .. 2026-12-27T07:53:54.814Z (span 102320 ms, declared:round.json)
evidence: AC-1052<-invariant · AC-1053<-init · AC-1054<-activation · AC-1055<-admission · AC-1056<-shipped
read-only: status unchanged · HEAD unchanged · own ref(s) unchanged · shared ref set byte-identical
bind: PASS (0 rejection(s), 0 not-evaluated reason(s))
exit=0
```

**(2) 既有 goal gate 机件实际生成事件**（候选树自己的 CLI：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1070 --root <候选根> --json`，exit 0）：

```
id=AC-1070  verdict=pass  cause=null  reason="acceptance passed (exit 0)"
event.id        = 180560ef-9718-4c46-b420-b5fba19fa69d
event.timestamp = 2026-12-27T07:55:23.622Z
event.gate      = goal        actor = goal-cli
payload.evaluationRoot = /tmp/ac1070-candidate-721ec37f6
payload.treeSha        = 6948cf0b2bb7ef8d9d893383f4ae388f1794d4dc   (len=40, /^[0-9a-f]{40}$/ = true)
payload.durationMs     = 1015.27
criterionTree.freshness= not-applicable（候选根无 goal 分支 ⇒ 判据 cwd 就是候选根）
```

**落盘读回**（候选 `.quay/gate-events.jsonl` 末行，逐字）：

```
{"id":"180560ef-9718-4c46-b420-b5fba19fa69d","item_id":"AC-1070","pipeline_id":"AC-1070","gate":"goal","actor":"goal-cli","verdict":"pass","timestamp":"2026-12-27T07:55:23.622Z","payload":{"reason":"acceptance passed (exit 0)","durationMs":1015.2710509999999,"evaluationRoot":"/tmp/ac1070-candidate-721ec37f6","treeSha":"6948cf0b2bb7ef8d9d893383f4ae388f1794d4dc","criterionTree":{"freshness":"not-applicable","treeSha":null,"tipTreeSha":null}}}
```

**treeSha 绑定受测候选提交**：`payload.treeSha = 6948cf0b…` **同时等于** 候选 checkout 的 `HEAD^{tree}` 与任务分支上 `git rev-parse 721ec37f6^{tree}` ⇒ 事件所指的树就是本任务交付的那棵树，不是另一个 checkout 的树。⛔ 未手写 ledger / 未手写 achieved / 未用 pass-external。
**诚实边界**：候选环境在 `/tmp`（易失）；可核性由上面的复现recipe + 两个 40-hex 值与候选提交的同一性提供，不依赖该目录存活。候选 pass **不替代** DoD 第 5 项的正式落点：`goal/GOAL-927` 收到六文件、criterion root 刷新后由 driver 在正式 root 实跑原 criterion 的最新事件，仍须由 parent/独立验收读取。

### 退出前读数（如实记录，⛔ 不改本任务的 AC 结论）

```
registry-bare-filename-scan --check --root <wt>
  PASS: … found 11 referenced script(s) + 1086 extra-kind ref(s); none in dead set (after=15)   exit=0

anti-drift-touches-check --task gap-ac1070-five-arm-round-never-declared --worktree <wt> --merge-target goal/GOAL-927
  BASELINE: merge target goal/GOAL-927 is a goal line behind the landing baseline develop (4 behind, 209 of its own) — valid catch-up
  ANTI-DRIFT OK: 6 actual file(s), all within declared Touches (7 glob(s))                      exit=0

scripts/test.sh --for-task gap-ac1070-five-arm-round-never-declared --allow-thin
  PREBUILT_DIST_STALE: packages/{quay,quay-native}/dist/*.js 与 plugin/vendor/{quay,quay-native}/dist/*.js
  旧于其 .ts 源（checkout 把源文件 mtime 置为取用时刻）⇒ exit=3（not-evaluated，⛔ 不是红也不是绿）
  ⛔ 未重建、⛔ 未写 scoped-gate 缓存：重建会改写 shipped 臂消费并记入报告的 artifact
     （9d3a72c3…，与 build record 一致），等于换掉自己刚交付的证据所指的产物；且 Plan 第 3 步与
     CLAUDE.md 均禁止本任务跑 build/嵌套 build；缓存契约是「跑绿后调用」，exit 3 不是绿。
  内容侧反证（不是 mtime 代理）：`--bind` 报 `source->build: 9/12 agree, 3 not covered, 0 differ`
     ⇒ 树里的源与该 build 的源内容上无差异，stale 判据命中的是 mtime 代理。
```

## Evidence — historical（2026-12-26 round #2，pre-repair 量具；已被上面那轮取代，原文留存）

**POST_MERGE（当时 AC4 的基线）= `63bca78f7f0c4a6a8ef499fa34f3faed04dcbb43`。** develop 在本任务执行期间从 `d91b979d7` 前进到 `0672a2b1b`（两个提交只动 `tasks/gap-meta-metaroundstop.md`），故当时合并了两次 develop，第二次即上面这个提交；两次都无冲突，唯一冲突一直是 `scripts/analysis/goal927-branch-model-acceptance.mjs`，逐字取 develop 侧。
**证据快照提交（当时）= `a52e364c9b849e56d6f0c025bd69639726b64bc6`**（六份文件坐在 `63bca78f7` 之上）。
**轮次**：磁盘上留下的是**第二轮**；第一轮窗口 `2026-12-26T14:49:18.809Z..2026-12-26T14:51:01.632Z`（bind 同样 3 条具名拒绝），用它证明「重跑后同一具名码以同一字段重现」。
**预构建产物（当时）**：`plugin/vendor/quay/dist/quay.js` 由 `dispatch-worktree-setup.sh` 的 worktree-include 机制拷入（主检出 Dec-16 3005308 B，sha256 `85b13524c906…d5231880e`）。

当时 AC1 五份 `--check` 均 exit 0；AC2 `--bind` **RED**：三条具名拒绝 `identity-mismatch:source.identity.implementation{Module,Sha256,Commit}`（invariant=`execution-branch-model.ts`@`1f08bb7387da` vs 其余四臂=`branch-model.ts`@`b21572783e94`），成因在量具 `:1846`（per-arm 身份锚）与 `:1918-1925`（`IDENTITY_FIELDS` 要求跨臂三字段相等）自相矛盾 ⇒ 当时按 Plan 第 7 步停车为 `needs-human`。该矛盾已由 `gap-goal927-cross-arm-product-identity`（分层身份修复）解决，本轮即修复后的第一个真实轮次。

## Needs-Human

（2026-12-26 的停车理由已由 `gap-goal927-cross-arm-product-identity` 的分层身份修复解决并落地 `goal/GOAL-927`；原文留作历史。）

- 阻碍原因（历史）：AC2 不可达——`--bind` 对本轮给出 3 条具名拒绝 `identity-mismatch:source.identity.implementation{Module,Sha256,Commit}`，重跑一整轮后逐字重现同一字段同一取值；成因在量具自身的身份锚（`scripts/analysis/goal927-branch-model-acceptance.mjs:1846` 与同文件 `:1918-1925` 的 `IDENTITY_FIELDS`，两处由同一提交 `4d442a65e` 引入）⇒ 本任务 Plan 第 7 步与 AC4 同时禁止改量具，破坏 T1 模块或改报告换绿灯亦被禁 ⇒ 当时本树无法自我修复。
- 当时的证据与本轮的关系：那条矛盾在第一轮真实轮次里被暴露出来（此前 38 次求值连 `--bind` 都没有），并推动了独立量具修复任务立案；**修复落地后**本轮 `--bind` 首次真实 exit 0（AC2）。

## Continuation — 2026-12-26T15:26Z / 15:41Z（worker 续轮，历史）

- 合并 develop 前（HEAD `a52e364c9`）与合并后（HEAD `1fdf5693d`）各跑一次 `--bind` ⇒ 均 `exit=1`，三条具名拒绝字段与两侧取值不变；连同两轮共六次观测，确认是量具的确定性行为。
- 成因（读源码核实）：`runArm` 让 invariant 臂锚 `resolveProductSurface()` 命中的 `execution-branch-model.ts`，其余四臂锚 `branch-model.ts`，而 `IDENTITY_FIELDS` 要求五份报告三字段完全一致 ⇒ 任何同时含这两模块的树上 `--bind` 恒 RED；`--self-test` 用合成同身份夹具因此看不见它（硬规则 4 推论三）。
- 诊断（非交付证据）：临时把 `:1846` 改成单行 `implementationIdentity("packages/quay/src/core/branch-model.ts")` 后五臂重跑 ⇒ `--bind` PASS、`--self-test` 95/95；该临时改动已 `git checkout --` 还原，产物只留 `/tmp/ac1070-fix-diag/`，⛔ 未提交。该一行改法**不是**本次授权方案（授权方案是分层身份，见下节）。
- 当时为何不落那条修正：AC4 的 diff 集恰为六条（七条含任务文件），修正一旦进本任务提交即多出量具文件 ⇒ AC4 红，且执行者不得自行放宽判据。

## Blocker

**2026-12-26T15:29:11.317Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 3/5，剩余未勾 2）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：86ece578-3180-4aba-9d53-6b2ecaaebc32

## Human-authorized revision — 2026-12-27

用户本会话明确授权修订收尾契约并另立量具修复任务。旧停车的人类决策已解决：由独立 meter implementation 任务负责共同 productIdentity 与逐臂 executionIdentity 分层、获准经 Goal ABI 修改 AC-1070 expect；本 evidence production 任务仍不得改量具/expect，顶层 depends_on=`gap-goal927-cross-arm-product-identity`，待其修复后才真实重新生成完整五臂与 round.json。相同 goal_ac=AC-1070 是独立实现/证据分工，不是重复立案；未创建 same-round-evidence-refresh 任务。

历史 Needs-Human/Continuation 中把所有臂硬锚同一模块的一行改法、固定五臂 commit 一致、self-test 逐字冻结、旧轮可重用及 pass-external 即可收尾的说法，仅保留为历史，不是本次授权方案。新方案要求共同产品一致可复算、各臂执行入口/bytes/commit/祖先/严格次序分别真实校验；冻结矩阵与五条 --arm criterion 不改，self-test 可由独立修复任务增加负控。AC1/AC3/AC4 的旧勾选已依授权清除，AC2/AC5 继续未勾，全部待新轮实测，不把历史证据当新轮通过。

候选树可在任务内实际执行原 criterion 并由既有 gate 生成绑定候选 treeSha 的事件，不再设「先 done 才能执行」循环；六文件真正落 Goal 分支、正式 criterion root 刷新后的 canonical 最新 pass 仍是独立终局证据，由 parent/独立验收读取，滞后或缺失须报告/park，不能用候选日志、计划或 pass-external 代替。本次保持 needs-human，不 statusflip、不手写 achieved；后续恢复由独立 CAS 状态动作处理。

## Dark axis (ADR-007)

L_D / L_G 不动：改动面只有 `docs/evidence/goal927/round/` 六份证据文件 + 本任务文件（合并 develop / goal 分支带来的内容不是本任务新写的模块或依赖边；`git diff --name-only $POST_MERGE..HEAD -- scripts/ packages/ goals/` 为 0）。
**本轮读到的更强结论（L_T）**：AC-1070 的可达性从「量具内部两处声明互相矛盾 ⇒ 恒不可达 pass」变为「修复后真实一轮可 exit 0」，并且**产物身份也要与 build record 及正式 criterion root 对齐**——round #3 的 `build->artifact: diverged` 正是把这一层暴露出来的读数，round #4 换成 record 记的 artifact 后两条链均 `agreed`。本任务把这条从「未测」变成「已测且具名」。

该轴仍暗,理由:本任务只写 docs/evidence/goal927/round/ 六份证据文件与任务体（另加一次 gitignored 产物拷贝），未新增或改动任何模块、依赖边或判据；POST_MERGE..HEAD 的 diff 集恰好是这六条（含任务文件时七条）就是这条理由的证据

## Touches

- `docs/evidence/goal927/round/invariant.json` (new)
- `docs/evidence/goal927/round/init.json` (new)
- `docs/evidence/goal927/round/activation.json` (new)
- `docs/evidence/goal927/round/admission.json` (new)
- `docs/evidence/goal927/round/shipped.json` (new)
- `docs/evidence/goal927/round/round.json` (new)
- `tasks/gap-ac1070-five-arm-round-never-declared.md`

**为什么不加测试文件**：本任务只消费上游修复量具，不改任何检测器或测试；灵敏度由上游已落地的 `--self-test`（132 项，35 条 bind 控制）与新增分层负控提供，本任务实际复跑。冻结矩阵 14/4/15/3/3 与五条 --arm criterion 不变；本任务自身仍不得改量具或 AC expect。
