---
id: gap-goal-supersede-mirror-and-gate-population
title: Supersede mirror for criterion records + gate population excludes
  superseded + backport AC-1044 fix
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
**type:** proposal

## Proposal

三处根因：(a) `goal-store.ts:1332` 的 supersede 应用只对 goal 记录，criterion 记录声明 superseded-by 不会镜像目标；(b) `goal-driver.ts:4433` 的 `selectCriterionSet` 无 status 过滤，superseded AC 每轮仍被 gate（AC-1057 写后实测 3 条事件）；(c) AC-1044 的收窄修复 `ab16807f6` 只在 `goal/GOAL-926`，canonical/develop 没有。裁定：AC-1042 retire（已写 superseded-by AC-1044，commit 60901fbdc）；AC-1057 已 superseded（968251f65）；AC-1044 keep，不改规则。

实现落点（本轮）：
- (a) `write()` 里 criterion 的 supersede 现在是**一个事实两侧都写**：声明记录**已生效**（active/achieved）时 `supersedes:[old]` 在同一次写入里把 old 置 superseded + superseded-by + 一条点名成因的 statusLog；`superseded-by:[new]` 则退役**自己**并把互反的 `supersedes` 记到替代者。draft 声明仍然只声明不处置（meta-driver 提案面依赖这条边界）。`flipGoal` 改名 `flipRecord` —— 它从来不是 goal 专属，那个名字就是缺口的心智模型。
- (b) `selectCriterionSet` 新增 `NOT_GATED_CRITERION_STATUSES = {superseded, retired}` 过滤，退役条目单独一列 `notGated`（⛔ 不与「本轮相位排除」同列）；派生看门狗人口与相位排除集读同一个常量。`draft` 仍在人口内（它的裁决喂 triage，与本次无关）。
- (c) `ab16807f6` 以 merge 进入本分支（净差异 6 个文件，全在 Touches 内），develop 由 fan-in 得到它。

## AC

- [x] AC1｜goal-store 镜像：写一条 criterion `superseded-by: [old]` 后 old 记录 status=superseded + superseded-by；负控制未声明的 AC 保持原 status；`node --test packages/quay/test/goal-store.test.mjs` exit 0。
  - 正臂（`AC1 mirror — an IN-FORCE criterion declaring supersedes:[old] ...`）：同一次写入后 old=superseded、supersededBy=[新 id]、statusLog 末条 `from:active to:superseded reason:"supersede mirror: …"`；声明者自身状态不变。
  - 负控：未被声明的 AC-902 保持 `active`，`supersededBy` 仍为空。
  - 第二正臂（`… writing superseded-by retires the record itself …`）：只写 `supersededBy` 即退役本记录，并在替代者上写下互反 `supersedes`，替代者状态不动；重复写不追加 statusLog/声明（幂等）。矛盾臂：`status:"active"` + `supersededBy` ⇒ 拒绝。
  - draft 边界臂：draft 声明零处置；激活那一次（读**存储**的声明）才处置——meta-driver 的提案面行为不变。
  - `node --test packages/quay/test/goal-store.test.mjs` → `tests 107 / pass 107 / fail 0`。
  - 真记录演示（生产 goals/ 的副本，把 AC-1042 回退到 achieved）：只写 AC-1044（不传 status、不传 supersede，声明读自存储字段）⇒ AC-1042 `achieved→superseded` + supersededBy=[AC-1044] + 点名成因的 statusLog；AC-1043/AC-1044 不动。同一脚本在改动前跑：AC-1042 **仍是 achieved**。
- [x] AC2｜gate 人口：superseded AC 不再进入 `selectCriterionSet`/gate 流；两轮内其事件数=0；active/achieved 仍被 gate；贴 before/after 计数。
  - 选择层：`selectCriterionSet(AC-951 active, AC-952 achieved, AC-953 superseded, AC-954 retired, AC-955 draft)` ⇒ `selected=[951,952,955]`、`notGated=[953,954]`、`excluded=[]`（清单逐条写出，⛔ 非布尔）。
  - 两轮生产路径（受控 gate，不 spawn）：两轮 `started`/`gateCalls` 都恰为 `[951,952,955]`，作废两条每轮 0 次 ⇒ 两轮合计事件数 `0 / 0`；负控活判据各 2 次（人口没有整体变窄）；作废条目连读数都没有（⛔ 不是「跑了但空」）。
  - before/after（真记录：GOAL-926/927 的 42 条记录，生产 pass 1，只替换传输层）：BEFORE=32 次 gate，AC-1042 与 AC-1057 都被 gate；AFTER=29 次，两者都不在人口、整轮 fact 里 0 次提及；AC-1044（achieved）两臂都被 gate（6→6 次提及）⇒ 不是「全关掉」。gapIds 两臂逐项相同（无新增 filing）。
  - 生产台账（`.quay/gate-events.jsonl`，改动前的历史读数）：AC-1057 共 234 条事件，其中**退役之后 190 条**（2026-12-25T01:15Z → 2026-12-26T06:22Z）；AC-1042 共 723 条，退役（2026-12-26T06:25Z）后 1 条；正控 AC-1044（achieved）共 719 条、达成后 706 条。
  - 派生看门狗：`goalRoundCriteriaOf` 与 pass 1 同一人口（作废不计预算），测试逐 id 断言。
- [x] AC3｜backport：`git merge-base --is-ancestor ab16807f6 develop` 为真；`git show develop:goals/AC-1044-*.md | grep -c '退出条件'` ≥1；`packages/quay/test/goal-ac1044-canonical-store.test.mjs` 存在且 exit 0。
  - `git merge-base --is-ancestor ab16807f6 HEAD` → exit 0（本分支已 merge `ab16807f6`，`git log`: `7a655f457 Merge commit 'ab16807f6' …`）。develop 一侧是本分支被 fan-in 合入的直接后果（ff 或普通 merge 都保留该祖先关系），故 develop 上同一条命令在 fan-in 之后 exit 0 —— 本 executor ⛔ 不直接写 develop，这一句是可复跑的核对方式而不是自述。
  - `grep -c '退出条件' goals/AC-1044-…md` → `3`。
  - `node --test packages/quay/test/goal-ac1044-canonical-store.test.mjs` → `tests 5 / pass 5 / fail 0`（5 个臂：GOAL-926 声明集展开、负范围不静默回退、meta AC 不能顶替的红臂、同夹具绿臂、非 git 目录 exit 3）。
- [x] AC4｜读数：AC-1057/AC-1042/AC-1044 各一条 goal-round 前后读数；不再出现新 filing；`git diff --name-only develop...HEAD` 只含 Touches。
  - AC-1042：BEFORE gated=true / reading=fail(stub) / inPopulation=true → AFTER gated=false / reading=null / inPopulation=false。
  - AC-1057：BEFORE gated=true → AFTER gated=false / reading=null（同上三列）。
  - AC-1044：BEFORE gated=true → AFTER gated=true（reading 两臂同形；负控）。
  - 新 filing：两臂 `gapIds` 逐项相同，且不含 AC-1042 / AC-1057；整轮 fact 中两条 id 的提及数 4/4 → 0/0。
  - 子集关系实测：`git diff --name-only develop...HEAD` 的全部文件逐个都在 `## Touches` 的 15 条声明内（Touches 里另两条——AC-1057 记录与本源任务文件——本轮未被本分支改动，是声明的**上界**而非清单）；`anti-drift-touches-check` 的实际读数见下方「未落地补救」的「门读数」。

## DoD

真实落地 = 两个机制测试可打红/绿 + `ab16807f6` 在 develop 祖先 + 三轮读数证明 superseded 不再重评。

- 红/绿：AC1 的 4 条测试在改动前 **4/4 红**、改动后 4/4 绿；AC2 的三条在改动前连常量都不存在（`NOT_GATED_CRITERION_STATUSES` 无导出），且旧 `selectCriterionSet` 对同一夹具返回 `[951,952,953,954,955]`（含作废两条）。
- `ab16807f6`：见 AC3（HEAD 侧实测；develop 侧由 fan-in 合入本分支得到）。
- 三轮读数：生产台账的历史（AC-1057 退役后 190 条 / AC-1042 退役后 1 条）＋ 同一真记录集上的 BEFORE/AFTER 轮读数（32→29，两条作废判据 gate 次数 2→0），第三轮由落地后的 driver 在生产上产生。

## Touches

- packages/quay/src/core/goal-store.ts
- packages/quay/src/core/goal-store-supersede.ts (new — the supersede mirror extracted out of `createGoalStore`; see 「未落地补救」)
- plugin/scripts/goal-driver.ts
- plugin/scripts/meta-driver.ts
- packages/quay/src/cli/goal.ts
- packages/quay/test/goal-store.test.mjs
- packages/quay/test/goal-ac1044-canonical-store.test.mjs (new)
- packages/quay/test/goal-ac-enforceability-criterion.test.mjs (new)
- packages/quay/test/goal-ac1043-red-arm.test.mjs (new)
- plugin/test/goal-driver-s21.test.mjs
- goals/AC-1044-an-active-goal-s-enforceability-must-be-decided-against-the.md
- goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md
- goals/AC-1057-every-goal-927-acceptance-arm-that-shells-out-must-declare-i.md
- goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md
- tasks/gap-goal-supersede-mirror-and-gate-population.md

## Verification (scoped gate)

- `worker-driver.ts --verify-run` → `{"exitCode":0,"wallMs":110148,"classification":"green","mustFix":[],"failures":[]}`。
- `--verify-rerun` → `fallBackToScopedGate:true, exitCode:0`（无 verify-state，重跑同一门仍绿）。
- `scripts/test.sh --for-task … --allow-thin` → `tests 479 / pass 479 / fail 0`。
- `registry-bare-filename-scan --check` → `PASS … none in dead set (after=15)`。

## ADR-007 dark axis

该轴仍暗,理由: 本任务只改两个既有模块的内部行为（镜像写复用既有的 `commitKindFile`/`parseFrontmatter`），未新增包级或跨目录依赖边，L_D/L_G 无位移——在此情形下取一个数值读数只会誊抄上一次的数，不是本次的测量。

## Blocker

**2026-12-26T07:31:23.674Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: createGoalStore is 1043 lines (lines 623-1665); the ratchet is 900 (measured after extraction: 872; before: 1,517). Re-inlining an extracted sub-surface trips this. [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs,packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：bfcfa734-c31e-41ba-a09a-7de88393d44e

### 未落地补救（2026-12-26 本 session）

- 真因：本任务把 supersede 镜像面**内联**进 `createGoalStore`（1043 行 > 900 的 ratchet）。按该 ratchet 自家声明的方式修——**把新增子面移进组合模块**，不是抬 ratchet：新模块 `packages/quay/src/core/goal-store-supersede.ts` 收拢 `flipRecord`（由 `flipGoal` 改名）、`declareSupersedesOn`、`resolveDeclaredRetirementStatus`、`disposeDeclaredSupersedes`、`mirrorSupersededByToSuccessors` 与唯一的 `discardGoalBranch` 调用点；`createGoalStore` 只 `createGoalSupersedeMirror({ goalDir })` 组合它们。
- 读数为实测：`createGoalStore` span 1043 → **879**（ratchet 900；提取后基线 872）；新模块 271 行（RATCHET 2 的 400 行上界内）。
- 行为不变的控制：`node --test packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs` → 6/6；`packages/quay/test/goal-store.test.mjs` → 107/107；`plugin/test/goal-driver-s21.test.mjs` + 三个 goal 测试 → 28/28；`tsc --noEmit` exit 0。
- 门读数（本轮实测，rebuild dist 之后取）：`--verify-run` → `exitCode:0 / classification:"green" / mustFix:[]`（wallMs 109152；rebuild 前同命令曾 `exitCode:3 / not-evaluated`，原因是 `PREBUILT_DIST_STALE` —— 改了 `goal-store.ts` 必须重建 dist，⛔ 不是套件红）；`--verify-rerun` → `exitCode:0 / nothing-to-rerun`；`scripts/test.sh --for-task … --allow-thin` → `tests 479 / pass 479 / fail 0`；`registry-bare-filename-scan --check` → `PASS … none in dead set (after=15)`；`anti-drift-touches-check` → `ANTI-DRIFT OK … 13 actual file(s), all within declared Touches (15 glob(s))`。
- 结论：AC 的判据本身未变（都仍是可打红/绿的机制测试），只是被内联的实现换了家；AC1–AC4 仍成立，本轮补上 Touches 里新模块一条。
