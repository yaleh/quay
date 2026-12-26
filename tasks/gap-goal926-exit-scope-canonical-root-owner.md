---
id: gap-goal926-exit-scope-canonical-root-owner
title: GOAL-926 AC-1067｜canonical 根（激活闸读的那棵树）是它唯一的求值根：把六条只在 goal/GOAL-926 上的载体经
  develop 变成 canonical 可解析、把六条 draft 写出在域集合，并产出可归因的九行绿臂（含 exit 3 / null 三值负控）
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
depends_on:
  - gap-goal926-carrier-batch-readiness-lease-settlement
  - gap-goal926-carrier-batch-shadow-multicheckout
goal_ac: AC-1067
---
**type:** proposal

## Proposal

**对象**：AC-1067（GOAL-926，`status: active`，criterion 已实装在记录里）今天在 canonical 根上 **exit 1**，点名六条仍 draft 的 exit-named AC。本任务给这条 AC 一个**执行者 + 一个可重跑的同源读数载体**：把「六条载体能否在 canonical 树（激活闸读的那棵树）解析 → 六条是否离开 draft → 判据是否 exit 0 且打印九行表」变成一条可归因的读数，并在六条载体经 develop 到达后取到绿臂。

**为什么这是结构缺口，而不是又一条载体任务**：AC-1067 的 criterion 用 `git rev-parse --path-format=absolute --git-common-dir` 解析 store 根 ⇒ **任何工作树都读回主检出的 `goals/`**（实测见下）。因此这条 AC 的绿**只能由 canonical checkout 产出**，而 `tasks/` 里顶层 `goal_ac: AC-1067` 的载体今日 **0 条**（`grep -l '^goal_ac: AC-1067' tasks/*.md | wc -l` = 0）——它在驱动器的 `goal_ac` 关联面上没有执行者，绿臂也从未被任何人以可复跑的形式产出。

**今日三根读数（逐字，2026-12-26 实测）**：
- canonical `/data/home/yale/work/quay`（`branch=author`，`git rev-list --count develop..author`=0、反向=0，主检出与 develop 同点）：判据 **EXIT=1**，stderr 逐字 `UNMET: 6 of 9 AC(s) named by GOAL-926 exit conditions have not left draft, so the exit condition clause is unreachable pre-merge: AC-1033 status=draft carriers=[{"p":"scripts/analysis/goal926-claim-readiness-check.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] | AC-1037 … | AC-1038 … | AC-1039 … | AC-1040 … | AC-1041 …`（六条同形）。
- 六条载体路径的三处存在性：canonical `N` / develop `N` / `refs/heads/goal/GOAL-926` `Y`（六条全同形）；**对照**：三条 achieved 的载体（`plugin/test/worker-claim-identity.test.mjs`、`plugin/test/worker-claim-admission.test.mjs`、`plugin/test/claim-fenced-landing.test.mjs`）三处皆 `Y` —— 「已落地」与「只在 goal 线」在这条读数上形态可分，⛔ 不是同一个值。
- 绿臂**不是恒红**：把九条记录的 `status` 都置成非 draft 的 9/9 树上（`mkdtemp` 内 `git init` + 逐字执行同一条判据）⇒ **EXIT=0**，stdout `{"exitNamedAcs":9,"inScope":9,"acReadings":[9 行]}`，且每行 `onGoalBranch:null`（该树无 `refs/heads/goal/GOAL-926`）——三值半边读成 **null 而不是 false**，绿确实可达。

<!-- dedup-ref -->
关联（非重复）：`gap-goal926-carrier-batch-readiness-lease-settlement`（G1，ready，落 AC-1033/1037/1038 三条载体）与 `gap-goal926-carrier-batch-shadow-multicheckout`（G2，todo，落 AC-1039/1040/1041 三条载体）都在自己的 worktree 内造载体并激活各自三条。本任务与它们的区别是**可核**的：它是唯一以顶层 `goal_ac: AC-1067` 承接、且唯一在 **canonical 根**上取读数的载体；G2 的 AC2 在自己的 worktree 里要求「AC-1067 重跑 exit 0」，而这条 AC 的判据解析出的根恒为主检出 ⇒ 那条 AC 的 worktree 半边结构性不可达，它的 canonical 半边正是本任务要产出的读数与要落地的六个 `goals/` 翻转。`task-granularity-advice.ts --touches …` 对本任务 Touches 报 `peers: []`（`goals/*.md` 不参与文件重叠判定），故 none found；即便以后有重叠，`depends_on` 已把三者串成严格顺序，合并省不下并行度。

**做法**：① 造 `scripts/analysis/goal926-exit-scope-reading.mjs`——**从 store 逐字取判据**再执行（单一实现，⛔ 不复制那段 3.5KB 判据文本），输出 `{root, exitCode, exitNamedAcs, inScope, acReadings[]}`，并让 `0 / 1 / 3` 与 `onGoalBranch:null` 四态在输出里互不同形；② 用它在 canonical 根贴今日红臂；③ 在本任务 worktree 内经 goal store 写面把六条 exit-named AC 翻出 draft（`goal write <id> --status active --store --root <WT>`，⛔ 不写主检出的 store、⛔ 不 `--force`），并与 `develop` 逐字相同的克隆上取九行绿臂；④ 落地后由 driver 的既有 `syncDevelopToDoc` 把 canonical 检出追上 develop，canonical 根读数随之变绿（若仍未追上，如实贴 `git rev-list --count develop..author` 与那一步的具名归属，⛔ 不冒充绿）。

**边界**：⛔ 不改 GOAL-926 正文与任何 AC 的 `criterion:` / `expect:`（不放宽、不重锚——判据是人的裁定）；⛔ 不碰 GOAL-918/920/925/927 的记录或文件；⛔ 不符点其它 AC 的载体文件名；⛔ 不对真实共享/生产 remote 做 Claim / release / reclaim / push。

## AC

- [ ] AC1｜读数载体真实存在且同源：`scripts/analysis/goal926-exit-scope-reading.mjs` 从 `<root>/goals/AC-1067-*.md` 的 `criterion:` 逐字取出判据后在给定 root 上执行（⛔ 判据文本零复制——正控制：改 store 里的判据一行，输出的红臂首句随之改变），打印 `{root, exitCode, exitNamedAcs, inScope, acReadings[]}`；`0 / 1 / 3` 与 `onGoalBranch:null` 四态互不同形。`node --test plugin/test/goal926-exit-scope-reading.test.mjs` ⇒ exit 0 且 `tests>0 / fail=0`；至少一条具名负臂 exit 1（注入：把 `onGoalBranch:null` 折叠成 `false`），贴注入名、exit code 与 stderr 首句。
- [ ] AC2｜canonical 根红臂（现状，可核）：`node scripts/analysis/goal926-exit-scope-reading.mjs --root /data/home/yale/work/quay` ⇒ `exitCode=1`、`inScope=3`，九行表里六条 draft 各带 `{inCanonicalCheckout:false, onGoalBranch:true}`（点名到具体路径与 AC id）；六条载体逐条贴 `test -f`（canonical）=`N`、`git cat-file -e develop:<p>`=`N`、`git cat-file -e refs/heads/goal/GOAL-926:<p>`=`Y`。⛔ 此臂只陈述现状，不得被写成绿。
- [ ] AC3｜六条离开 draft + 绿臂：`goals/AC-1033|1037|1038|1039|1040|1041-*.md` 的 `status:` 逐条 ∈ {active, achieved, needs-human}（9/9 in-domain，逐条贴 id→status），且在与 `develop` 逐字相同的克隆上执行同一判据 ⇒ `exitCode=0`、`acReadings.length===9`、每行 `inScope:true`、每条 `carriers[].inCanonicalCheckout===true`；同轮贴 canonical 根读数（已追上 develop ⇒ exit 0 九行表；未追上 ⇒ `git rev-list --count develop..author` 的确切数与那一步的具名归属）。若某条仍 draft，如实点名该 AC 与它两个根的载体读数，⛔ 不放宽/重锚判据、⛔ 不 `--force`、⛔ 不手写主检出 goal store。
- [ ] AC4｜边界：`git diff develop...HEAD -- goals/ | grep -c 'criterion:'` = 0（判据零改动）且 `git diff develop...HEAD -- 'goals/GOAL-926-*'` 为空；`git diff --name-only develop...HEAD` 只含本任务 Touches（贴 `anti-drift-touches-check.ts` 的 `ANTI-DRIFT OK` 行）；`git diff --name-only develop...HEAD -- goals/` 对六条记录只有 `status:` 翻转与 `activatedAt`/`statusLog`/`fidelity` 的新增行。

## DoD

- **真实落地** = 这条 AC 有了同源的**可重跑**读数载体（改一行判据就换读数，⛔ 不是硬编码副本），且六条 exit-named AC 已离开 draft、判据在与 `develop` 同字节的树上 **exit 0** 并打印九行表；canonical 根读数（或它落后 develop 的确切 commit 数与具名剩余步）同轮贴出。
- ⛔ **「脚本存在」「测试绿」不单独算**；⛔ 在 `mkdtemp` 里造出来的 9/9 不算绿臂——9/9 必须来自 `goals/` 记录本身被写出 draft，且绿臂的 `root` 是 develop 同字节树或 canonical 检出。
- 可打红：AC1 的具名负臂 exit 1；AC2 的红臂今日 exit 1（实况，⛔ 不得以「设计如此」代替读数）。
- 无越界：GOAL-926 正文、九条 AC 的 `criterion:`/`expect:`、GOAL-918/920/925/927 的记录全部零改动。

## Touches

- scripts/analysis/goal926-exit-scope-reading.mjs (new)
- plugin/test/goal926-exit-scope-reading.test.mjs (new)
- goals/AC-1033-audit-shared-claim-remote-readiness.md
- goals/AC-1037-renew-leases-and-judge-owner-liveness.md
- goals/AC-1038-settle-claims-and-recover-crashed-attempts.md
- goals/AC-1039-observe-production-shaped-claim-shadow-decisions.md
- goals/AC-1040-build-isolated-multi-checkout-validation-harness.md
- goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md
- tasks/gap-goal926-exit-scope-canonical-root-owner.md
