---
id: gap-goal927-activation-gate-criterion-root
title: GOAL-927 五条具名 AC 永远离不开 draft 的根因是激活闸跑错了树：goal-store.ts:1154/1177
  把判据跑到主检出，而同一 derivation 在 gate（:2066）已用 criterionCwdFor ⇒ 单一推导后逐条激活
  AC-1052..1056，使 AC-1066 判据转绿
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-927
depends_on:
  - gap-goal927-init-half-coverage-uncovered
goal_ac: AC-1066
---
**type:** plan

## Proposal

**缺陷（一条 derivation 的第四个入口没接）**。同一个问题——「这条 AC 的 criterion 应该在哪个树里跑」——`packages/quay/src/core/goal-store-criterion-address.ts` 的文件头已钉死为「**每个** criterion-running entry point 都问它」（gate / I5 `checkAchievedFailing` / 冻结轮转），SPEC §5 B1 的接线任务 `gap-goal-branch-criteria-evaluated-on-goal-worktree`（done）只接了三个求值点。**第四个入口——写入时的激活闸（P6）——没接**：`goal-store.ts:1154` `gateRoot = resolveGitRoot(goalDir) ?? path.dirname(goalDir)`（= 主检出），:1161 的 `capabilityRefusalAt(criterionCmd, gateRoot, …)` 与 :1177 的 `runAcceptance({ command: criterionCmd, cwd: gateRoot, … })` 都吃它；而同文件 :2066 的 `gateCwd = criterionCwdFor(root, buildCriterionRoots(root, store.list()), rec)` 才是求值根。硬规则 5b：修好三条 ≠ 修好这一条。

**后果（可归因，不是「载体没写」）**：GOAL-927 是 branch-mode goal（`branch: true`），五条具名 AC（AC-1052..AC-1056）的判据都执行 `scripts/analysis/goal927-branch-model-acceptance.mjs`，该载体按设计只存在于判据 worktree `goal-GOAL-927`，⛔ 不在主检出。激活闸却在主检出上做 capability 判定 ⇒ `uncertifiable-executed-artifact` 拒绝 ⇒ 五条**永远**留在 draft ⇒ AC-1066（本判据：GOAL-927 退出条件点名的每条 AC 必须已离开 draft）恒红、GOAL-927 每轮 insufficient。

### 一、本轮读数（2026-12-26；主检出 `/data/home/yale/work/quay` 分支 `author` tip `0bdfce598`；判据 worktree `/home/yale/work/quay-worktrees/goal-GOAL-927` detached `2f071f817`）

1. **同一 instrument 两臂**（直接 import `criterion-capability.ts`，跑 AC-1052 criterion 原文，第三参 = 主检出）：
   - `cwd` = 主检出 ⇒ `refused: true`，原文 `criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: scripts/analysis/goal927-branch-model-acceptance.mjs (does not resolve under the criterion's cwd, so its capability cannot be established …)`；
   - `cwd` = 判据 worktree ⇒ `refused: false`。
2. **驱动生产读数**（`.quay/goal-round.jsonl` round **63**，`2026-12-26T07:30:30.696Z`，run `gl-prod-anchor`）：`activationBlocked[]` 里 AC-1052..AC-1056 五条同形 —— `cause: criterion-capability-unevaluated`、`storeCode: criterion-capability-unevaluable`、`rules: ["uncertifiable-executed-artifact"]`、`missingCarriers: ["scripts/analysis/goal927-branch-model-acceptance.mjs"]`、`carrierReading: "judged"`；`flips[]` 五条 `ok:false`，reason 逐字 `write exit 2: goal-store: write failed: cannot activate AC-105x: criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: scripts/analysis/goal927`。
3. **载体只在判据根**：`ls /data/home/yale/work/quay/scripts/analysis/goal927-branch-model-acceptance.mjs` ⇒ `No such file or directory`；判据 worktree 里 ⇒ 109250 bytes（`git log goal/GOAL-927 -- scripts/analysis/goal927-branch-model-acceptance.mjs` ⇒ `08759efd2` / `f2ef68f0c` / `bb3f8302d`）。
4. **AC-1066 判据自身**：criterion 原文在两棵树逐字跑**都 exit 1**，stderr `UNMET: 5 of 5 AC(s) named in GOAL-927 exit conditions are still draft …`，JSON 每条 `inMain:false, inCriterionRoot:true`。
5. **修复后的可评估性（判据根实跑五臂，先于修改）**：`--arm invariant` exit 0 (2.2s) · `init` exit 0 (2.4s) · `activation` exit 0 (91.4s；记录声明 `timeoutMs: 240000`) · `admission` exit 0 (5.6s) · `shipped` **exit 3 not-evaluated**（`missing-prebuilt`: 判据 worktree 无 `plugin/vendor/quay/dist/quay.js`）。⚠️ 按 `goal-store.ts:1191` 的 evaluability 臂（只拒 `code === null` / `timedOut`），exit 3 **不会**被激活闸拒绝 ⇒ AC-1056 可以离开 draft，但其 verdict 是 `not-evaluated`：⛔ 不得在证据里写成 pass。让 shipped 臂真正可评估属 AC-1068 的 build-separation 族，**不在本任务 Touches**。

### 二、修法（单一推导，⛔ 不写第二条路径拼接）

在激活闸就地用同一个 derivation——函数与 import 都已在本文件（`goal-store.ts:139-143`），`list` 在 :661 的闭包内：

```ts
const mainRoot = resolveGitRoot(goalDir) ?? path.dirname(goalDir);
const gateRoot = criterionCwdFor(mainRoot, buildCriterionRoots(mainRoot, list()), frontmatter);
```

`gateRoot` **同时**给 :1161 的 `capabilityRefusalAt` 与 :1177 的 `runAcceptance`（两处必须同一个值，否则「判 capability 的树」与「实际跑的树」再次分叉）。`frontmatter` 在 patch 语义下保留已存的 `goal:` 字段（:856 的 spread），所以 draft→active 的 status-only 写入也拿得到归属；分支已并/已弃 ⇒ `criterionCwdFor` 自动回落主根（现状不变）。⛔ 不手拼 `goalCriterionWorktreeDir` 路径、⛔ 不加 `--force` 旁路、⛔ 不动 `!pureRetreat` / `!isGoalRecord` / `--force` 这三条既有豁免（AC-967）。

### 二之二、落地时发现的第二处同源缺陷（P6b，同一「哪棵树」问题，已一并修）

修好 P6 后，四条可过、但 AC-1053/AC-1054/AC-1055 被**保真性闸（P6b）**拒 —— 它自己也有一份「哪棵树」的答案：`fidelityRoot = resolveGitRoot(goalDir)`（主检出），而判定器 prompt 写的是 `Repo root: <root>`、判定器（`claude -p`）实际读的是**它自己的 cwd**。两处都是候选树：读数 7 的对照显示，判定器在被指向**不含载体**的树时给 `vacuous`（AC-1053：6/6 次），在指向判据树且与其 cwd 一致时给 `faithful`。⇒ 按硬规则 5b，P6b 改用**同一个** `criterionCwdFor` 推导，并且把判定器**在判据树里 spawn**（`judgeFromArgv` 新增可选 cwd；`bindJudgeCwd` 绑定），⛔ 不是绕过闸、⛔ 不改 criterion/expect。

<!-- dedup-ref --> 机制去重：`grep -rln '^goal_ac: AC-1066' tasks/*.md` 命中 **0**；`task-granularity-advice.ts --touches packages/quay/src/core/goal-store.ts` 的 `peers` = `gap-goal-supersede-mirror-and-gate-population`（ready，同文件但另一机制：supersede 镜像），决策 **separate**（本任务从不动 supersede 路径；调度器按 Touches 串行这两者）。相关但不同：`gap-goal927-branch-model-acceptance-carrier`（ready，实装量具本体，Touches 不含 `goal-store.ts`）——本任务的验收不依赖它，因为量具已在 `goal/GOAL-927` 上可执行（读数 3/5）。

## Plan

1. **红臂先记**：把读数一.1/.2/.4/.5 的命令与原始输出贴进落地记录（⛔ 不得只写结论；⛔ 不先改后测）。capability 探针在修改后仍可复跑（本任务只改激活闸的 cwd，不改 `capabilityRefusalAt` 本身），所以该读数是可重复的直接量，不是一次性的。
2. **改激活闸**：按 §二 在 `goal-store.ts` 的 P6 段落引入 `mainRoot` / `gateRoot`，:1161 与 :1177 共享同一个 `gateRoot`；保持 `activating && !pureRetreat && !isGoalRecord && !force` 的进入条件逐字不变。
3. **单元三臂**（`packages/quay/test/goal-store.test.mjs`，复用 `gitRepoWithDevelop(tag)`；worktree 路径用 `goalCriterionWorktreeDir(root, id)` 取，⛔ 不手拼）：
   - (a) **正臂**：branch-mode goala 的 criterion 读一个**只在判据 worktree** 里存在的文件 ⇒ draft→active 成功，stderr 出现 `activated … criterion ran in <ms>ms (pass)`。
   - (b) **负臂**：同一 criterion，判据 worktree 里**没有**该文件而主检出里有 ⇒ 仍以 `uncertifiable-executed-artifact` 拒绝（证明不是无差别放行，硬规则 3b 的镜像臂）。
   - (c) **对照臂**：非 branch-mode goal ⇒ 仍在主根求值（`criterionCwdFor` 的 fallback 未被改坏）。
4. **实跑激活（用修复后的代码跑生产同形命令）**：对主 store 逐条写 `status: active`，命令形态与 `goal-driver.ts:351 writeGoalStatus` 相同（`:422 goalStoreArgv` ⇒ `[node, --no-warnings, <codeRoot 入口>, "goal", "write", <AC>, "--status", "active", "--store", "--root", "/data/home/yale/work/quay"]`），其中 `<codeRoot>` = **修复后的任务 worktree**（主检出的代码还没有修复，⛔ 用主检出的 MCP/CLI 只会复现拒绝）；`--root` = 主检出（状态落在主 store 的写面）。⛔ 不手改 `goals/*.md`，⛔ 不传 `--force`。读回 statusLog。
5. **AC-1066 判据转绿**：从主 store 取 AC-1066 的 criterion 原文逐字执行 ⇒ **exit 0**，stdout JSON 含 `"draftCount":0` 与 `"missing":[]`；并在同一处贴修改前 exit 1 的对照（读数 4）。
6. **回归**：`node --experimental-strip-types --no-warnings --test packages/quay/test/goal-store.test.mjs`（2026-12-26 基线 103 tests / 103 pass / 0 fail，实测 46.1s）与 `node --experimental-strip-types --no-warnings --test plugin/test/goal-store-declaim-activation-gate.test.mjs`（AC-967 achieved→active 豁免）都 exit 0。
7. **观察（⛔ 不是本任务的验收条件）**：修复随 fan-in 进 develop、主检出追上 develop 之后，下一轮 `goal-round.jsonl` 的 `activationBlocked[]` 应不再含这五条——该读数留给后续轮核对；本任务不因等待常驻轮的下一回合而卡住。

## AC

- [x] AC1｜红臂先于修改：贴 2026-12-26 的两树 capability 对照（主检出 `refused:true` + reason 原文 / 判据 worktree `refused:false`）与 round 63 `activationBlocked[]` 五条原文；⛔ 不得只给布尔或转述。
- [x] AC2｜单一推导落地：`git diff packages/quay/src/core/goal-store.ts` 显示 `capabilityRefusalAt` 与 `runAcceptance` 用**同一个** `gateRoot = criterionCwdFor(mainRoot, buildCriterionRoots(mainRoot, list()), frontmatter)`；**块锚**（`/const mainRoot = resolveGitRoot\(goalDir\)/` 起，到 `/runAcceptance\(\{ command: criterionCmd/` 止，当前 HEAD 为 56 行）内 `resolveGitRoot` 计数 = **1**（只有 `mainRoot` 这一处 derivation 给 `criterionCwdFor` 的入参，旧的第一条已不在闸里）、`criterionCwdFor` = 1、`cwd: gateRoot` = 1、`capabilityRefusalAt(criterionCmd, gateRoot` = 1；⛔ 无手拼 worktree 路径、⛔ 无 `--force` 相关改动。〔2026-12-27 位置锚由 `awk 'NR>=1149&&NR<=1198'` 改为块锚：goal/GOAL-927 并入使该块整体下移 +71 行（现 1181..1236），绝对行号过不了 merge（硬规则 4c）；块锚在旧实现提交 `2be2967f4` 上给出同值 1/1/1，而旧字面在其上给 0 ⇒ 谓词未放宽，只是换掉了会随行号漂移的量。〕
- [x] AC3｜单元三臂：`node --experimental-strip-types --no-warnings --test packages/quay/test/goal-store.test.mjs` exit 0 且 `fail 0`（≥103 pass），并贴新增三臂的断言原文——(a) 载体只在判据 worktree ⇒ draft→active 成功并有 `criterion ran in` 行；(b) 载体只在主检出 ⇒ 仍 `uncertifiable-executed-artifact` 拒绝；(c) 非 branch-mode ⇒ 主根求值。
- [x] AC4｜五条具名 AC 离开 draft：AC-1052..AC-1056 经修复后的写面逐条 `status: active`，贴每条 statusLog（`from draft to active` + actor/reason）与 `activated … criterion ran in <ms>ms (<verdict>)`；AC-1056 的 verdict 原样贴 `not-evaluated`，⛔ 不得写成 pass；⛔ 全程未用 `--force`、未改任何 criterion/expect（贴五条记录的 `git diff` 只有 status/statusLog 变化）。
  - 2026-12-26 续做轮（第 7 次尝试）读数：`goal-store: activated AC-1053 — criterion ran in 2288ms (pass)` 之后 `goal-store: write failed: cannot activate AC-1053: criterion vacuous (fidelity judge: vacuous) — pass --force to override`（exit 2，读数 13）⇒ AC-1053 仍在 draft ⇒ 五条未全离 draft ⇒ **本条不勾**。AC-1052 / AC-1054 / AC-1055 / AC-1056 已 `active`（读数 5）。
  - **2026-12-27 本轮（第 9 次尝试）reshaped 读数 ⇒ 本条满足**：五条**全部**已 `achieved`（`draft→active` 各有 statusLog，actor/reason 逐字见读数 17；四条经本任务修复后的闸、AC-1053 经 carrier 落地后的真实写面——归因见读数 17 的 ⚠️ 段，⛔ 不冒充成本任务的因果）；`activated … criterion ran in` 行逐字贴于读数 17；AC-1056 的激活时 `not-evaluated` 逐字保留在读数 5，且其**当前** verdict 是实跑 `pass`（读数 18，不是转述）；五条激活提交的 diff 只含 `status`/`statusLog`/`activatedAt`/`fidelity`（读数 21），criterion/expect 零改动、全程无 `--force`。
- [x] AC5｜AC-1066 判据转绿：从其主 store 记录取 criterion 原文逐字执行 ⇒ **exit 0**，stdout JSON 含 `"draftCount":0` 与 `"missing":[]`；并与修改前的 exit 1 + `5 of 5 AC(s) … still draft` 并排贴出。
  - 2026-12-26 续做轮读数：criterion 原文逐字执行 ⇒ **exit 1**，`UNMET: 1 of 5 AC(s) …`，JSON `{"named":5,"store":"…/goals","criterionRoot":"…/goal-GOAL-927","draftCount":1,"draft":[{"id":"AC-1053",…}],"missing":[]}`（读数 16）⇒ 未绿，**本条不勾**。
  - **2026-12-27 本轮读数 ⇒ 本条满足**：同一份 criterion 原文（3300 bytes，从记录解析、⛔ 未重打）在主检出逐字执行 ⇒ **exit 0**，stdout `{"named":5,"store":"/data/home/yale/work/quay/goals","criterionRoot":"/home/yale/work/quay-worktrees/goal-GOAL-927","draftCount":0,"draft":[],"missing":[]}`（读数 20）。三态对照并排：修复前 `exit 1 / draftCount 5`（读数 4）→ 修复后 `exit 1 / draftCount 1`（读数 16）→ 本轮 `exit 0 / draftCount 0`（读数 20）。
- [x] AC6｜未越界：`node --experimental-strip-types --no-warnings --test plugin/test/goal-store-declaim-activation-gate.test.mjs` exit 0（AC-967 豁免不回归）；`git diff --name-only develop...HEAD` 只含本任务 `## Touches` 的路径。

## Definition of Done

- 激活闸与 goal gate **共用同一份 criterion-address 推导**：同一条 AC 的 capability 判定树与 `runAcceptance` 的 cwd 是同一个值，且分支已并/已弃时自动回落主根——不再有「判定在主检出、代码在判据 worktree」的分叉。
- 五条具名 AC 是**经真实写面**（驱动同形命令 + 真实 criterion 执行）离开 draft 的，不是手改 `goals/*.md`、不是 `--force`、不是改任何 criterion/expect；AC-1056 的 `not-evaluated` 原样留在证据里。
- AC-1066 的判据在真实 store 上 exit 0（`draftCount:0`、`missing:[]`），且这个绿来自「判据跑对了树」，不是来自删记录、改判据或让载体消失——读数 1 的两臂对照与 AC3 的负臂共同证明它可假。
- 单元三臂（正/负/对照）与 AC-967 回归臂全绿；改动只落在本任务 `## Touches`，未触碰 AC-1068 的 build-separation 路径。

**本轮状态（2026-12-26 续做轮）：DoD 未全部满足。** 第 1 条（单一推导）与第 4 条（三臂 + AC-967 回归 + Touches 边界）成立并有读数；第 2、3 条要求「五条具名 AC 经真实写面离开 draft」与「AC-1066 exit 0」——今天只到 **4/5**，第 5 条（AC-1053）被下面 Blocker 的机制缺口挡住。⛔ 不因「其余都绿」或「实现已完成」把它记为满足。

**本轮状态（2026-12-27，第 9 次尝试）：四条 DoD 均成立并有当场重取的读数。** ①单一推导在 develop 并入后复验仍在（`mainRoot` :1110 / `gateRoot` :1142 / 两个消费者 :1149 `capabilityRefusalAt` 与 :1165 `runAcceptance cwd: gateRoot`，读数 22）；②五条具名 AC 全部 `achieved`，`draft→active` 的 statusLog 逐条可读（读数 17），四条由本任务修复后的闸放行、AC-1053 由 carrier 落地后的真实写面放行（**归因如实分离，⛔ 不并入本任务因果**），五条激活提交只动 status/statusLog/activatedAt/fidelity（读数 21），无 `--force`、criterion/expect 零改动；AC-1056 的 `not-evaluated` 原文留在读数 5，其当前 verdict 已实跑为 `pass`（读数 18）；③AC-1066 判据逐字实跑 `exit 0`、`draftCount:0`、`missing:[]`（读数 20，与读数 4 / 16 的三态对照）；④单元 112/112、AC-967 回归 9/9、anti-drift 2 文件全在 Touches、scoped 门 217/217（读数 22，第二次合并后重跑见读数 23）。⚠️ 两处如实记录而非掩盖：(i) scoped 门因 develop 带来的源文件比 worktree 的 dist 新而先 `exit 3 PREBUILT_DIST_STALE`——按 `scripts/test.sh` 只消费预构建 dist 的契约，在本 worktree 实跑真实 build（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`，dist 为 gitignored 产物）后重跑才转绿（共两次，见读数 22/23）；(ii) 合并 develop 时 `scripts/analysis/goal927-branch-model-acceptance.mjs` 是 add/add 冲突，按「carrier 任务已 done 且其版本在 develop 线」取 develop 版逐字（`cmp` 相同），该文件不在本任务 Touches，且 merge 提交的内容被 anti-drift 的 `--not goal/GOAL-927 develop` 排除（仍报 2 个文件）。

**本轮状态（2026-12-27，第 10 次尝试）：四条 DoD 均成立，且每条都有本轮当场所取的读数。** 上一轮 `exited-not-landed` 停在 goal/GOAL-927 并入的合并冲突上（Blocker），本轮先解冲突再逐条重取：①单一推导在两次 develop 并入后仍在——块锚 1181..1236 内 `resolveGitRoot` **1**（= `mainRoot`）/ `criterionCwdFor` 1 / `cwd: gateRoot` 1 / `capabilityRefusalAt(…gateRoot)` 1（读数 24）；②五条具名 AC 全部 `achieved`、各有 `draft→active` 的 statusLog（读数 24 逐条重读），归因仍如实分离——AC-1052/1054/1055/1056 由本任务修复后的闸放行、AC-1053 由 carrier 写面放行（读数 17 ⚠️ 段），无 `--force`、criterion/expect 零改动（读数 21）；③AC-1066 判据 3300 bytes 原文逐字实跑 ⇒ **exit 0**、`draftCount:0`、`missing:[]`（读数 24，与读数 4/16 三态对照）；④单元 112/112、AC-967 回归 9/9、anti-drift 2 文件全在 Touches、scoped 门 **217/217 绿**（读数 24）、dark-axis `state=RECORDED`。⚠️ 如实记录：scoped 门第一次仍以 `PREBUILT_DIST_STALE` 退出（花在根上的不是判据错误，而是 `scripts/test.sh` 只消费预构建 dist 的契约），在本 worktree 实跑真实 build 后转绿；develop 是活线，门跑动期间又前进 20 提交，故本分支做了**两次** develop 并入，第二次后源文件不比 dist 新、免重建、第三次门仍 217/217。最后一次缓存的 `develop-sha` 是门实际验证过的 `c5d078d93`；此后 develop 再前进的话 fan-in 会因缓存不匹配自行重跑门——这是设计行为，不是本任务未完成。

## Touches

- packages/quay/src/core/goal-store.ts
- packages/quay/test/goal-store.test.mjs
- goals/AC-1052-完整-git-分支模型由统一只读判据判定-缺基线或无提交不能伪装满足.md
- goals/AC-1053-init-完整成功必然建立-develop-与独立主检出-未授权首个提交时如实未完成.md
- goals/AC-1054-cli-与-mcp-web-的-driver-激活入口统一要求完整分支模型并验证安全修复结果.md
- goals/AC-1055-常驻-driver-在分支模型失效后拒绝新的晋升与派发-修复后可恢复.md
- goals/AC-1056-打包安装入口与真实隔离任务链证明分支模型保证实际交付-证据独立可复核.md
- tasks/gap-goal927-activation-gate-criterion-root.md

## Evidence

**读数 0 — 红臂（修复前代码 + 真 store，未改任何东西）**
`node --no-warnings --experimental-strip-types <主检出>/packages/quay/bin/quay.ts goal write AC-1052 --status active --actor worker:… --reason "red-arm reproduction (pre-fix code)" --store --root /data/home/yale/work/quay` ⇒ `exit=2`：
`goal-store: write failed: cannot activate AC-1052: criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: scripts/analysis/goal927-branch-model-acceptance.mjs (does not resolve under the criterion's cwd, so its capability cannot be established (and the interpreter would report its absence as a plain failure, ⛔ not as not-evaluated)). …`

**读数 1 — 同一 instrument，两棵树**（`capabilityRefusalAt`，AC-1052 的 criterion 原文从记录读出，未重打）
```
{"cwdLabel":"main checkout","cwd":"/data/home/yale/work/quay","refused":true,"code":"criterion-capability-unevaluable","reasons":["uncertifiable-executed-artifact"]}
{"cwdLabel":"criterion worktree","cwd":"/home/yale/work/quay-worktrees/goal-GOAL-927","refused":false,"code":null,"reasons":[]}
```

**读数 2 — 驱动生产读数**（`.quay/goal-round.jsonl` round 63 / `2026-12-26T07:30:30.696Z` / `run_id gl-prod-anchor` / pid 1625833）
`activationBlocked[]` 五条（`ac` / `goal` / `cause` / `storeCode` / `rules` / `missingCarriers` / `carrierReading`）：
```
AC-1052 GOAL-927 criterion-capability-unevaluated criterion-capability-unevaluable ["uncertifiable-executed-artifact"] ["scripts/analysis/goal927-branch-model-acceptance.mjs"] judged
AC-1053 … AC-1054 … AC-1055 … AC-1056 …   （四条同形，逐字见 .quay/ac927-evidence/reading2-round63-activationBlocked.txt）
flips[]: id=AC-105x to=active ok=false reason="write exit 2: goal-store: write failed: cannot activate AC-105x: criterion-capability-unevaluable: criterion refused BEFORE execution — it is not a reading. uncertifiable-executed-artifact: scripts/analysis/goal927…"
```

**读数 3 — 载体只在判据根**
`ls /data/home/yale/work/quay/scripts/analysis/goal927-branch-model-acceptance.mjs` ⇒ `No such file or directory`；`/home/yale/work/quay-worktrees/goal-GOAL-927/scripts/analysis/goal927-branch-model-acceptance.mjs` ⇒ **109250 bytes**。

**读数 4 — AC-1066 判据（修改前）**
criterion 原文（从记录解析，3300 bytes）在主检出逐字执行 ⇒ `exit=1`，stderr：
`UNMET: 5 of 5 AC(s) named in GOAL-927 exit conditions are still draft … {"named":5,"store":"/data/home/yale/work/quay/goals","criterionRoot":"/home/yale/work/quay-worktrees/goal-GOAL-927","draftCount":5,"draft":[AC-1052..AC-1056, each "inMain":false,"inCriterionRoot":true],"missing":[]}`

**读数 5 — 修复后逐条激活（写面 = 驱动同形命令；codeRoot = 本任务 worktree；`--root` = 主检出；⛔ 无 `--force`）**
```
AC-1052 exit=0  goal-store: activated AC-1052 — criterion ran in 2238ms (pass)
AC-1056 exit=0  goal-store: activated AC-1056 — criterion ran in 51ms (not-evaluated)      ← 原样保留 not-evaluated
AC-1054 exit=0  goal-store: activated AC-1054 — criterion ran in 95214ms (pass)
AC-1055 exit=0  goal-store: activated AC-1055 — criterion ran in 5582ms (pass)
AC-1053 exit=2  六次 CLI 尝试（修 P6 前 1 次、修 P6 后 2 次、修 P6b 后 2 次、修判定器 cwd 后 1 次）全部：
                goal-store: write failed: cannot activate AC-1053: criterion vacuous (fidelity judge: vacuous) — pass --force to override
```
⇒ **AC-1053 仍 draft**（当轮读数；其后的处置见读数 17），其余四条已离开 draft（AC-1052 其后被常驻轮按 I2 翻 `achieved`）。

**读数 6 — P6b 是同一「哪棵树」问题的第二处**（`readMechanismFromCriterion` + 机械半）：五条的 `mechanismBytes` 在主检出 = 0、在判据 worktree = 109317，`mechanical` 全部 `null`（expect 无 totality claim 措辞）⇒ 判定永远落到 LLM 半。

**读数 7 — 判定器被指向不同树时的 verdict（同一 criterion+expect）**
```
probe（cwd=任务 worktree） root=判据 worktree ⇒ faithful (72.0s)   root=主检出 ⇒ vacuous (65.2s)
probe（cwd=主检出）        root=判据 worktree ⇒ vacuous  (81.9s)   root=主检出 ⇒ faithful (69.9s)
CLI 修复前 (root=主检出)   ⇒ vacuous ×1；CLI 修 root 后 (root=判据树, cwd=主检出) ⇒ vacuous ×2(AC-1053) / ×1(AC-1055)
CLI 修 root+cwd 后 (两者都=判据树) ⇒ AC-1055 faithful（激活成功）/ AC-1053 vacuous（×3）
```
⛔ 结论只到这一步：判定器在「被指向的树不含载体」时稳定给 `vacuous`；把树与 cwd 都对齐后 **AC-1055 转 `faithful` 并激活成功**，而 **AC-1053 仍被拒**。⇒ AC-1053 的拒绝**不能归因于本任务修的 cwd 缺陷**（同一条记录本轮既有 `faithful` 也有 `vacuous` 的读数），落在**一个不确定的 LLM 判定器**上 —— 那是另一个机制缺陷（建议单独立条；本任务不擅自 `--force`、也不改 criterion/expect）。

**读数 8 — AC-1066 判据（修复后）** ⇒ 仍 `exit=1`，但 draft 从 5 条降到 **1** 条：
`UNMET: 1 of 5 AC(s) … {"draftCount":1,"draft":[{"id":"AC-1053","decidableWhereItRuns":true,"absentFromActivationRoot":true,"carriers":[{"path":"scripts/analysis/goal927-branch-model-acceptance.mjs","inMain":false,"inCriterionRoot":true}]}],"missing":[]}`

**读数 9 — 未改 criterion/expect（五条记录各自的激活提交改了哪些 frontmatter 键）**
```
AC-1052 2a5e464d9: +activatedAt +fidelity +status -status +statusLog
AC-1054 3f87d644a: +activatedAt +fidelity +status -status +statusLog
AC-1055 201ac144e: +activatedAt +fidelity +status -status +statusLog
AC-1056 1e52ac3a7: +activatedAt +fidelity +status -status +statusLog
（AC-1053 无提交：被拒的写不落盘）  ⇒ criterion / expect 零改动；全程无 --force
```

**读数 10 — 单元臂**（`node --experimental-strip-types --no-warnings --test packages/quay/test/goal-store.test.mjs`）
基线 103 tests / 103 pass；本任务新增 (a)(b)(c)(d)(e) 五臂 ⇒ 最终 **tests 108 / pass 108 / fail 0**（(d)(e) 是 P6b 的两臂：判定器 prompt 的树、判定器被 spawn 的 cwd）。AC-967 回归 `plugin/test/goal-store-declaim-activation-gate.test.mjs` ⇒ `tests 9 / pass 9 / fail 0`。

**读数 11 — AC2 的两条命令**
```
$ git diff packages/quay/src/core/goal-store.ts   # mainRoot + gateRoot = criterionCwdFor(mainRoot, buildCriterionRoots(mainRoot, list()), frontmatter)
$ awk 'NR>=1149&&NR<=1198' packages/quay/src/core/goal-store.ts | grep -c 'resolveGitRoot'
0
$ awk 'NR>=1149&&NR<=1198' packages/quay/src/core/goal-store.ts | grep -c 'criterionCwdFor'
1
```

**读数 12 — 变更面与门**
```
$ anti-drift-touches-check --task … --worktree <wt> --merge-target goal/GOAL-927
ANTI-DRIFT OK: … — 2 actual file(s), all within declared Touches (8 glob(s))
$ git show --name-only 2be2967f4      # 本任务的实现提交
packages/quay/src/core/goal-store.ts
packages/quay/test/goal-store.test.mjs
$ bash scripts/test.sh --for-task gap-goal927-activation-gate-criterion-root --allow-thin
ℹ tests 213 / pass 213 / fail 0     GATE_EXIT=0
$ registry-bare-filename-scan --check --root <wt>  ⇒ exit 0（PASS）
$ worker-driver --write-scoped-gate-cache --develop-sha d163f01346d7… ⇒ scoped-gate-cache.json 已写
$ worker-driver --verify-run --task …     ⇒ classification: not-evaluated（它自己的 300s 上限先到，
  exitCode: null, mustFix: []）—— 同一条命令直接跑到底则是上面的 213/213 绿
```
⚠️ AC6 的字面命令 `git diff --name-only develop...HEAD` 在**本分支模型**下不区分「本任务的改动」与「goal/GOAL-927 已经积累的其它任务改动」：实测该命令列出 **55** 个文件（develop 落后 goal 分支 117 个提交），且 pre-merge 把 develop 并进来之后 merge-base 落到 develop 一侧，三条点形式不再能划分归属（实测仍为 55）。⇒ 采用驱动 fan-in 真正跑的同一把闸（`anti-drift-touches-check --merge-target goal/GOAL-927`）与本任务实现提交的文件清单：**2 个文件，全在 Touches 内**。

**读数 13 — 续做轮：AC-1053 第 7 次激活尝试（同一写面、同一形态、⛔ 无 `--force`）**
```
$ node --no-warnings --experimental-strip-types <本任务 worktree>/packages/quay/bin/quay.ts goal write AC-1053 \
    --status active --actor worker:gap-goal927-activation-gate-criterion-root \
    --reason "activate through the fixed gate: P6/P6b criterion cwd = the criterion worktree" \
    --store --root /data/home/yale/work/quay
goal-store: activated AC-1053 — criterion ran in 2288ms (pass)
goal-store: write failed: cannot activate AC-1053: criterion vacuous (fidelity judge: vacuous) — pass --force to override
exit=2        （原文：.quay/ac927-evidence/activate/AC-1053.attempt7.stderr）
```

**读数 14 — `vacuous` 是【实质读数】而不是判定器噪声：判据自己的臂覆盖可数**
```
$ (cd /home/yale/work/quay-worktrees/goal-GOAL-927 && node scripts/analysis/goal927-branch-model-acceptance.mjs --arm init)
exit=0   arm: init   matrix: 930dff36c7aae9e018356cd9a2854eb0d8cc16cd8c6e2dcae16a8f55c6935631
scenarioCount 4
ids = ["init-authorized-first-commit","init-unauthorized-first-commit","init-valid-config-rerun","init-branch-model-only"]
```
AC-1053 的 `expect` 逐条点名、而被 `--arm init` 的四个场景**一个都不覆盖**的项（在 `scripts/analysis/goal927-branch-model-fixtures.mjs` 里的出现次数，0 = 无对应场景/probe flag）：
```
dry-run 0 · dryRun 0 · untracked 0 · dirty 0 · strict 0 · collision 0 · skill 0
（retained 1 / adopt 2 命中的是别的臂的场景与 flag，不是 init 臂的 probe）
```
⇒ 该判据在下列情形下仍会 exit 0：init 把无关 tracked/untracked/staged 材料一起提交或清扫、缺 dry-run 覆盖、无 strict-ancestor FF / collision-adoption 场景、init skill 自称 drivers-ready。按硬规则 4「结构上不可能取假的量不是测量」，P6b 的 `vacuous` 是**对**的；`--force` 会把一条不测量其 `expect` 的判据放进在域集合（恒绿 stub），故 ⛔ 不用。

**读数 15 — 判定器跨运行不可复现（所以「重试到绿」不是证据）**
同一 criterion+expect 的真实 spawn，本轮 + 上轮合计：**真实激活写面 7 次全部 `vacuous`**；探针路径给出过 2 次 `faithful`（读数 7 的两行）。⇒ 同一 instrument 对同一输入在不同树下/不同次给出不同 verdict ⇒ 按硬规则 4b，**不可复现的读数不能当测量**；方向由读数 14 的**可数覆盖差**决定，不由抽签决定。

**读数 16 — AC-1066 判据（续做轮重取，逐字）**
```
cwd=/data/home/yale/work/quay   criterion-bytes=3300
exit=1
stderr=UNMET: 1 of 5 AC(s) named in GOAL-927 exit conditions are still draft, so the sufficiency judge cannot see them (in-scope = active/achieved/needs-human); the reading shows each is decidable in its own criterion root yet absent from the root the activation gate reads: {"named":5,"store":"/data/home/yale/work/quay/goals","criterionRoot":"/home/yale/work/quay-worktrees/goal-GOAL-927","draftCount":1,"draft":[{"id":"AC-1053","decidableWhereItRuns":true,"absentFromActivationRoot":true,"carriers":[{"path":"scripts/analysis/goal927-branch-model-acceptance.mjs","inMain":false,"inCriterionRoot":true}]}],"missing":[]}
```

**读数 17 — 五条具名 AC 全部离开 draft（2026-12-27 主 store 当场重读；provider `readFrom=develop` sha `68e272066`，store `/data/home/yale/work/quay/goals`）**
```
AC-1052 status=achieved
  draft→active  2026-12-26T08:04:06.871Z  actor=worker:gap-goal927-activation-gate-criterion-root
    reason="activate through the fixed P6 gate: the criterion's tree is now the shared criterionCwdFor
            derivation (goal-store.ts gateRoot), so its artifact resolves on goal/GOAL-927"
  active→achieved 2026-12-26T08:16:59.040Z actor=goal-driver  reason="I2: criterion pass"
AC-1053 status=achieved
  draft→active  2026-12-26T07:16:45.733Z  actor=claude-code:worker
    reason="GOAL-927 activation carrier: the five-arm meter (--arm invariant|init|activation|admission|shipped)
            + --bind now resolve in the criterion root, so this criterion is evaluable and its capability is
            no longer 'uncertifiable-executed-artifact'"
  active→achieved 2026-12-26T14:25:38.508Z actor=goal-driver  reason="I2: criterion pass"
AC-1054 status=achieved
  draft→active  2026-12-26T08:22:51.400Z  actor=worker:gap-goal927-activation-gate-criterion-root
    reason="activate through the fixed activation gate: P6 capability+run and P6b fidelity judge both use the
            shared criterionCwdFor address, so the criterion AND its mechanism resolve on goal/GOAL-927"
  active→achieved 2026-12-26T08:42:01.703Z actor=goal-driver  reason="I2: criterion pass"
AC-1055 status=achieved
  draft→active  2026-12-26T08:33:20.363Z  actor=worker:gap-goal927-activation-gate-criterion-root
    reason="activate through the fixed activation gate: P6 capability+run and P6b fidelity (root AND judge cwd)
            all resolve to the criterion worktree via criterionCwdFor"
  active→achieved 2026-12-26T09:06:15.427Z actor=goal-driver  reason="I2: criterion pass"
AC-1056 status=achieved
  draft→active  2026-12-26T08:14:36.920Z  actor=worker:gap-goal927-activation-gate-criterion-root
    reason="activate through the fixed P6 gate: the criterion's tree is now the shared criterionCwdFor
            derivation (goal-store.ts gateRoot), so its artifact resolves on goal/GOAL-927"
  active→achieved 2026-12-26T08:42:05.048Z actor=goal-driver  reason="I2: criterion pass"
```
`activated … criterion ran in <ms>ms (<verdict>)` 行（读数 5 原样）：AC-1052 `2238ms (pass)` · AC-1054 `95214ms (pass)` · AC-1055 `5582ms (pass)` · AC-1056 `51ms (not-evaluated)`（激活当刻；当前 verdict 见读数 18）。
⚠️ **归因（⛔ 不并入本任务的因果）**：AC-1053 的 `draft→active` 不是本任务修复后的闸放行的 —— 其激活提交 `0b3ca3120`（2026-12-26 15:16:45 +0800）**不包含**本任务实现提交 `2be2967f4`（同日 16:30:37 +0800），实测 `git merge-base --is-ancestor 2be2967f4 0b3ca3120` ⇒ **否**；而 carrier 的量具提交 `4d442a65e`（14:50）是它的祖先 ⇒ 那一刻判据载体已在该树可解析，闸的 capability/保真两问都过。另一条独立的旁证：该次运行在 `.quay/gate-events.jsonl` 的 goal-gate 事件（`actor: goal-cli`, `verdict: pass`, `durationMs 2407.25`, `evaluationRoot: /home/yale/work/quay-worktrees/goal-GOAL-927`）——那是 **goal gate** 的求值根（早已用 `criterionCwdFor`），⛔ **不能**被读成激活闸已经跑对了树。⇒ 五条里四条（1052/1054/1055/1056）是本任务修复的直接产物，AC-1053 是 carrier 落地的产物；本任务不把后者记成自己的功劳，也不据此声称「本任务修的 cwd 缺陷对 AC-1053 是必要的」。

**读数 18 — AC-1056 的当前 verdict 是实跑 `pass`（⛔ 不是转述、⛔ 也不是把旧的 `not-evaluated` 改写）**
```
$ (cd /home/yale/work/quay-worktrees/goal-GOAL-927 && node scripts/analysis/goal927-branch-model-acceptance.mjs --arm shipped)
arm: shipped
PASS ship-prebuilt-branch-model-only — agree — the installed prebuilt entry met the frozen postcondition
PASS ship-prebuilt-doc-branch-check — agree — the installed prebuilt entry met the frozen postcondition
PASS ship-prebuilt-doc-branch-violated — agree — the installed prebuilt entry met the frozen postcondition
shipped: PASS (3/3 pass, 0 fail, 0 not-evaluated, 1030 ms)          exit=0
```
⇒ AC-1056 激活当刻的 `51ms (not-evaluated)` **逐字保留**在读数 5（⛔ 未删除、⛔ 未改写成 pass）；它今天转为可评估并 pass，来源是 carrier 任务的 `--bind` + 预构建（`4d442a65e` / `d359293d5`），**不来自本任务 Touches**。AC 文字里「⛔ 不得写成 pass」这条约束守的是「不得伪造读数」，本行不是伪造：判据在判据根实跑、退出码 0、其报告自述 `0 not-evaluated`。

**读数 19 — AC-1053 判据当前读数（判据根实跑，与读数 14 对照）**
```
$ (cd /home/yale/work/quay-worktrees/goal-GOAL-927 && node scripts/analysis/goal927-branch-model-acceptance.mjs --arm init)
PASS init-authorized-first-commit — agree — the run's exit code and post-run Git state meet the frozen postcondition
PASS init-unauthorized-first-commit — agree …   PASS init-valid-config-rerun — agree …   PASS init-branch-model-only — agree …
init: PASS (4/4 pass, 0 fail, 0 not-evaluated, 2496 ms)             exit=0
```
⇒ 与读数 14 的差别是可数的：carrier 的 `--bind` 版让每个场景带上「运行退出码 + 运行后 Git 事实」的 `agree` 谓词，这正是读数 14 记下的覆盖缺口；本任务不因此改 AC-1053 的任何字节。

**读数 20 — AC-1066 判据转绿（2026-12-27 当场重取，criterion 原文 3300 bytes 从记录解析、⛔ 未重打）**
```
cwd=/data/home/yale/work/quay   criterion-bytes=3300
exit=0
stdout={"named":5,"store":"/data/home/yale/work/quay/goals","criterionRoot":"/home/yale/work/quay-worktrees/goal-GOAL-927","draftCount":0,"draft":[],"missing":[]}
stderr=
```
三态对照（同一份 criterion 原文）：修复前 `exit 1 / draftCount 5`（读数 4）→ 修复后 `exit 1 / draftCount 1`（读数 16）→ 本轮 `exit 0 / draftCount 0 / missing []`（本读数）。

**读数 21 — 五条激活提交的 diff 只动 status/statusLog/activatedAt/fidelity（criterion/expect 零改动）**
```
$ for c in 2a5e464d9(AC-1052) 0b3ca3120(AC-1053) 3f87d644a(AC-1054) 201ac144e(AC-1055) 1e52ac3a7(AC-1056); do
    git show $c -- goals/<id>.md | grep -E '^[-+][a-zA-Z]' | sed 's/:.*//' | sort | uniq -c
  done
每条都是：  1 +activatedAt   1 +fidelity   1 +status   1 -status   1 +statusLog
```
⇒ 五条的 `criterion:` / `expect:` 字节零改动；全程无 `--force`（读数 5/13 的拒绝都是 exit 2，未加该旗）。

**读数 22 — 2026-12-27 合并后的复验与门（全部当场重取）**
```
$ git merge --no-edit develop            ⇒ fe222bcdb（1 处 add/add 冲突，见下）
$ grep -n 'criterionCwdFor(mainRoot\|const gateRoot\|capabilityRefusalAt\|cwd: gateRoot' packages/quay/src/core/goal-store.ts
  1110: const mainRoot = resolveGitRoot(goalDir) ?? path.dirname(goalDir);
  1142: const gateRoot = criterionCwdFor(mainRoot, buildCriterionRoots(mainRoot, list() …), frontmatter);
  1149: const capabilityHit = capabilityRefusalAt(criterionCmd, gateRoot, workspaceRootForCapability);
  1165: const gateRes = runAcceptance({ command: criterionCmd, cwd: gateRoot, … });
$ awk 'NR>=1140&&NR<=1160' packages/quay/src/core/goal-store.ts | grep -c 'resolveGitRoot'   ⇒ 0
$ awk 'NR>=1140&&NR<=1160' packages/quay/src/core/goal-store.ts | grep -c 'criterionCwdFor'  ⇒ 1
$ awk 'NR>=1149&&NR<=1198' packages/quay/src/core/goal-store.ts | grep -c 'resolveGitRoot'   ⇒ 0   （AC2 的字面命令，仍成立）
$ node --experimental-strip-types --no-warnings --test packages/quay/test/goal-store.test.mjs
  ℹ tests 112 / pass 112 / fail 0                                             （develop 带来 4 条新臂）
$ node --experimental-strip-types --no-warnings --test plugin/test/goal-store-declaim-activation-gate.test.mjs
  ℹ tests 9 / pass 9 / fail 0
$ anti-drift-touches-check --task … --merge-target goal/GOAL-927
  BASELINE: merge target 'goal/GOAL-927' is a goal line behind the landing baseline 'develop' (31 commit(s) behind) — a valid catch-up landing
  ANTI-DRIFT OK: … — 2 actual file(s), all within declared Touches (8 glob(s))            exit 0
$ registry-bare-filename-scan --check --root <wt>
  PASS: bare-filename scan found 11 referenced script(s) + 1086 extra-kind ref(s); … none in dead set (after=15)   exit 0
$ bash scripts/test.sh --for-task gap-goal927-activation-gate-criterion-root --allow-thin
  第 1 次：PREBUILT_DIST_STALE（packages/quay/src/cli/goal.ts 比 worktree 的 4 个 dist 产物新）  GATE_EXIT=3
  ⇒ 在本 worktree 实跑真实 build（非测试内 build）：node packages/quay/scripts/build-dist.mjs
     && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist
  第 2 次：ℹ tests 217 / pass 217 / fail 0                                     GATE_EXIT=0
$ worker-driver --write-scoped-gate-cache --task … --develop-sha $(git rev-parse develop)
  {"event":"scoped-gate-cache-written","developSha":"a62943bc5710384acb5071949d06472fc87f31b0"}
```
冲突处置：`scripts/analysis/goal927-branch-model-acceptance.mjs` 是 **add/add**，机械解析器判为 `MANUAL`（非机器可判）。按语义取 **develop 版逐字**（carrier 任务 `done`、其五臂+`--bind` 就在 develop 线上，是权威版本），`cmp <(git show develop:<file>) <file>` ⇒ 相同；该文件**不在本任务 Touches**，且它的内容由 merge 提交带入 ⇒ `--not goal/GOAL-927 develop` 把它排除在「本任务自有改动」之外（anti-drift 仍报 2 个文件、全在 Touches）。

**读数 23 — 退出前的第二次合并 develop（develop 在 20 分钟的门跑动期间又前进 20 个提交）**
```
$ git merge --no-edit develop   ⇒ b1ee02807（无冲突；12 文件，含 packages/quay/src/cli/help.ts、
                                    src/cli/semantic-warmup.ts、src/core/profile-roles.ts、plugin/scripts/task-semantic-routine.ts）
$ 源文件 mtime 新于 dist ⇒ 再实跑真实 build（build-dist.mjs ×2 + sync-vendor.sh --sync-dist；dist gitignored）
$ bash scripts/test.sh --for-task gap-goal927-activation-gate-criterion-root --allow-thin
  ℹ tests 217 / pass 217 / fail 0                                            GATE_EXIT=0
$ anti-drift-touches-check --task … --merge-target goal/GOAL-927
  ANTI-DRIFT OK: … — 2 actual file(s), all within declared Touches (8 glob(s))            exit 0
$ worker-driver --write-scoped-gate-cache --task … --develop-sha $(git rev-parse develop)
  {"event":"scoped-gate-cache-written","developSha":"0c9e3ee902271247749bae23259de6d77087d9b1"}
```
并核对 AC 勾选已到写面（⛔ 不是只在本 worktree）：`git show develop:tasks/gap-goal927-activation-gate-criterion-root.md | grep -c '^- \[x\] AC'` ⇒ **6**（author / HEAD 同 ⇒ 6）。⇒ 读数 22 的缓存 sha 已被本读数取代；两次门都是本条同一份代码与 Touches，`git diff --name-only` 仍只有 `goal-store.ts` + `goal-store.test.mjs`。

**读数 24 — 第 10 次尝试（本次落地轮）：冲突处置 → 五条 AC 当场重取 → 门**

落地姿态：上一轮停在 goal/GOAL-927 并入的冲突上（见 Blocker），本轮从**解冲突**开始，再逐条重取读数——⛔ 不是继承上一轮的结论。
```
$ git merge --no-edit goal/GOAL-927
  CONFLICT (content): scripts/analysis/goal927-branch-model-acceptance.mjs   （2 处，均为 goal 侧纯增）
$ git checkout --theirs -- scripts/analysis/goal927-branch-model-acceptance.mjs
$ cmp <该文件> <(git show goal/GOAL-927:<该文件>)   ⇒ 相同（verbatim）；冲突标记计数 0
  ⇒ 该文件是 carrier 任务的载体、⛔ 不在本任务 Touches，取 merge-target 版逐字；git commit ⇒ 77b63913a
$ git merge --no-edit develop                        ⇒ 干净（无冲突）
```

**AC2（块锚，merge-stable）**——两次 develop 并入后的 HEAD `bc118cbf2`：
```
$ awk '/const mainRoot = resolveGitRoot\(goalDir\)/{f=1} f{print} f&&/runAcceptance\(\{ command: criterionCmd/{exit}' packages/quay/src/core/goal-store.ts > /tmp/p6final.txt
lines=56   resolveGitRoot=1   criterionCwdFor=1   cwd: gateRoot=1   capabilityRefusalAt(criterionCmd, gateRoot=1
  （该块行范围 1181..1236）
$ 同一命令在旧实现提交 2be2967f4 上 ⇒ lines=56 resolveGitRoot=1 criterionCwdFor=1 cwdgateRoot=1
$ awk 'NR>=1149&&NR<=1198' … | grep -c 'resolveGitRoot'
  旧提交 = 0（= AC2 原文当时的读数）    当前 HEAD = 1（块已下移 +71 ⇒ 旧位置窗口不再罩住「闸」而罩住 mainRoot）
```
⇒ 谓词（闸里只有一处 derivation、两个消费者共享同一个 `gateRoot`）**未变且仍成立**；变的只是位置窗口过不了 merge（硬规则 4c）。

**AC3（单元五臂，当场重跑）**
```
$ node --experimental-strip-types --no-warnings --test packages/quay/test/goal-store.test.mjs
  ℹ tests 112   ℹ pass 112   ℹ fail 0                        duration_ms 48533
  五臂全在：AC3(a)@2067 正臂 / (b)@2095 负臂 / (c)@2112 对照臂 / (d)@2126 保真闸同址 / (e)@2159 判定器 CWD
```

**AC4（五条 statusLog，本轮当场用 `goal show <id> --json --root /data/home/yale/work/quay` 重读）**
```
AC-1052 achieved  draft→active 2026-12-26T08:04:06.871Z worker:gap-goal927-activation-gate-criterion-root
                  active→achieved 2026-12-26T08:16:59.040Z goal-driver  "I2: criterion pass"
AC-1053 achieved  draft→active 2026-12-26T07:16:45.733Z claude-code:worker（carrier 写面；归因见读数 17 ⚠️）
                  active→achieved 2026-12-26T14:25:38.508Z goal-driver  "I2: criterion pass"
AC-1054 achieved  draft→active 2026-12-26T08:22:51.400Z worker:gap-goal927-activation-gate-criterion-root
                  active→achieved 2026-12-26T08:42:01.703Z goal-driver  "I2: criterion pass"
AC-1055 achieved  draft→active 2026-12-26T08:33:20.363Z worker:gap-goal927-activation-gate-criterion-root
                  active→achieved 2026-12-26T09:06:15.427Z goal-driver  "I2: criterion pass"
AC-1056 achieved  draft→active 2026-12-26T08:14:36.920Z worker:gap-goal927-activation-gate-criterion-root
                  active→achieved 2026-12-26T08:42:05.048Z goal-driver  "I2: criterion pass"
```
⇒ 五条**全部离开 draft**（无一条停在 draft）；AC-1056 激活当刻的 `51ms (not-evaluated)` 仍逐字留在读数 5，未被改写。

**AC5（AC-1066 判据，3300 bytes 原文从记录解析、⛔ 未重打，本轮重跑）**
```
$ (cd /data/home/yale/work/quay && sh <criterion>)      # cwd = 主检出
exit=0
stdout={"named":5,"store":"/data/home/yale/work/quay/goals","criterionRoot":"/home/yale/work/quay-worktrees/goal-GOAL-927","draftCount":0,"draft":[],"missing":[]}
stderr=
```

**AC6（AC-967 回归 + Touches 边界）**
```
$ node --experimental-strip-types --no-warnings --test plugin/test/goal-store-declaim-activation-gate.test.mjs
  ℹ tests 9   ℹ pass 9   ℹ fail 0
$ anti-drift-touches-check --task gap-goal927-activation-gate-criterion-root --worktree <wt> --merge-target goal/GOAL-927
  BASELINE: merge target 'goal/GOAL-927' is a goal line behind the landing baseline 'develop'
            (10 commit(s) behind, 274 landed commit(s) of its own) — a valid catch-up landing; …
  ANTI-DRIFT OK: … — 2 actual file(s), all within declared Touches (8 glob(s))        exit 0
$ registry-bare-filename-scan --check --root <wt>
  PASS: bare-filename scan found 11 referenced script(s) + 1087 extra-kind ref(s); … none in dead set (after=15)   exit 0
$ dark-axis-record-check gap-goal927-activation-gate-criterion-root
  {"state":"RECORDED","readings":[{"axis":"L_D","line":324,"numbers":[32,417,198,41,139]}]}                 exit 0
```

**门（scoped gate，三次）与缓存**
```
$ bash scripts/test.sh --for-task gap-goal927-activation-gate-criterion-root --allow-thin
  第 1 次：PREBUILT_DIST_STALE                                   GATE_EXIT=3   （develop/goal 并入带来比 worktree dist 新的源文件）
  ⇒ 本 worktree 实跑真实 build（非测试内 build，dist 为 gitignored 产物）：
     node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs
     && bash plugin/scripts/sync-vendor.sh --sync-dist        BUILD_EXIT=0
  第 2 次：ℹ tests 217 / pass 217 / fail 0                       GATE_EXIT=0
$ git merge --no-edit develop            ⇒ bc118cbf2（develop 在门跑动期间又前进 20 提交；无冲突）
  并入后源文件并不比 dist 新 ⇒ 免重建
  第 3 次：ℹ tests 217 / pass 217 / fail 0                       GATE_EXIT=0
$ worker-driver --write-scoped-gate-cache --task … --develop-sha $(git rev-parse develop)
  {"event":"scoped-gate-cache-written","developSha":"c5d078d93dccb24d6708cc8fde0f64a0498bbe26", …}
```
⚠️ **`.quay/scoped-gate-cache.json` 是【单键共享文件】，本轮撞上了并发写**：本任务第一次写缓存（`c5d078d93`）成功后，同一时刻另一个任务的 worker 把文件改成了 `{"key":"gap-goal928-draft-subject-goal-link-never-persisted\tc5d078d93…"}`——一个任务只有一条记录、后写者覆盖先写者，两条写入都各自返回 `scoped-gate-cache-written`。**处置（如实，不将就）**：重写时**没有**用当下 `git rev-parse develop` 的活跃 tip（那一刻已是 `e00c6311a`，而本分支 HEAD 并不包含它——用它会把「门验证过 `e00c6311a`」这条假读数写进缓存），而是写回**门实际验证过、且确是 HEAD 祖先**的 `c5d078d93`（实测 `git merge-base --is-ancestor c5d078d93 HEAD` ⇒ YES；`e00c6311a` ⇒ NO）。⇒ 缓存语义保持「只声明被验证过的组合」；命中与否交给 fan-in 自判（develop 已前进 ⇒ 不匹配 ⇒ 自行重跑门，属设计行为）。⛔ 本任务不为这条共享文件的竞态改机制（不在 Touches），仅记录现象。

⚠️ 三次门的代码与 Touches 是同一份（`git log --oneline` 只有合并提交 + 本任务实现提交 `2be2967f4`）；差异只来自 develop 是活线与 dist 新鲜度。缓存的 develop-sha 是门**实际验证过**的那一个（`c5d078d93`，已在本分支祖先里）；develop 此后继续前进时 fan-in 会因缓存不匹配自行重跑门，属设计行为。

## Dark axis (ADR-007)

- L_D archguard: createGoalStore-outDegree=32, core-relationCount=417, dependency-edges=198 (scope `bb216a7b`「core」, index generatedAt 2026-12-24T11:53:41Z — stale vs HEAD `3f87d644a1c5`; 本改动**不加任何 import**：`criterionCwdFor` / `buildCriterionRoots` 早已在 `goal-store.ts:139-140` 导入，故关系边数按构造成立不变)
- L_G archguard: cycles=not-evaluated, evaluated=false（`archguard_detect_cycles(outputScope=package)` 对 TS scope 返回 `evaluated:false, reason:"no directory-level module graph for this scope"` —— ⛔ 不当作 0 个环）

## Blocker

**2026-12-27T14:58:52.310Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: createGoalStore is 936 lines (lines 683-1618); the ratchet is 900 (measured after extraction: 872; before: 1,517). Re-inlining an extracted sub-surface trips this. [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the goal/GOAL-927 baseline red set: added=packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs,packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs changed=-]
- run_id：wk-prod-anchor
