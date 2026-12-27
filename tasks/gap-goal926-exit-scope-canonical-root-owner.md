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

- [x] AC1｜读数载体真实存在且同源：`scripts/analysis/goal926-exit-scope-reading.mjs` 从 `<root>/goals/AC-1067-*.md` 的 `criterion:` 逐字取出判据后在给定 root 上执行（⛔ 判据文本零复制——正控制：改 store 里的判据一行，输出的红臂首句随之改变），打印 `{root, exitCode, exitNamedAcs, inScope, acReadings[]}`；`0 / 1 / 3` 与 `onGoalBranch:null` 四态互不同形。`node --test plugin/test/goal926-exit-scope-reading.test.mjs` ⇒ exit 0 且 `tests>0 / fail=0`；至少一条具名负臂 exit 1（注入：把 `onGoalBranch:null` 折叠成 `false`），贴注入名、exit code 与 stderr 首句。
  - Evidence (measured): 实装 `scripts/analysis/goal926-exit-scope-reading.mjs`（只读载体：定位 `<root>/goals/AC-1067-*.md` → 抽出 `criterion:` block scalar **逐字** → 以 cwd=root 执行 → 把判据自己的 stdout/stderr 解析成 `{root, resolvedRoot, exitCode, exitNamedAcs, inScope, acReadings[], reason}`；额外 `resolvedRoot` 让「请求的根 ≠ 判据实际求值的根」可见，链接工作树一律 exit 3 而不是冒充绿）。`node --test plugin/test/goal926-exit-scope-reading.test.mjs` ⇒ **exit 0、`tests 7 / pass 7 / fail 0`**（第一轮与第二轮各跑一次，读数相同）。正控制：fixture 的 store 判据里把 `have not left draft` 改成 `have not left draft [POSITIVE-CONTROL-LINE-CHANGED]` ⇒ 红臂首行逐字变成 `UNMET: 1 of 9 AC(s) … [POSITIVE-CONTROL-LINE-CHANGED]`（改一行判据，首句随之改变），并断言脚本源码不含该句。三态：goal store 缺失 ⇒ exit 3、`exitNamedAcs:null`、`inScope:null`、`acReadings:[]`（与 exit 0 / exit 1 互不同形）。三值半边：goal 分支可列 ⇒ `onGoalBranch` true 与 false 各出现；不可列 ⇒ 每条 `null`。具名负臂（注入 `onGoalBranch-null-folded-to-false`：把归一化那行改成 `c.onGoalBranch === true`）⇒ **exit 1**，stderr 首句逐字 `SELF-CHECK VIOLATION onGoalBranch-null-folded-to-false: AC-1033 scripts/analysis/goal926-claim-readiness-check.mjs: onGoalBranch null printed by the criterion left as false`。
- [x] AC2｜历史树红臂（2026-12-27 人裁：重锚到 `b9a8f4385`）：在 store 状态 `b9a8f4385`（2026-12-26T14:24，G1/G2 落地前）的克隆上执行 `node scripts/analysis/goal926-exit-scope-reading.mjs --root <历史树>` ⇒ `exitCode=1`、`inScope=3`，九行表里六条 draft 各带 `{inCanonicalCheckout:false, onGoalBranch:true}`（点名到具体路径与 AC id）；该树 `git cat-file -t b9a8f4385`=`commit`，`git show b9a8f4385:goals/AC-1033-…md` 的 `status:`=`draft`。⛔ 此臂陈述的是历史树红臂，不是今天 canonical 的绿臂；AC3 的绿臂另测。
  - Evidence (measured, historical replay): `git cat-file -t b9a8f4385` = `commit`；`git show b9a8f4385:goals/AC-1033-…md` 的 `status:` = `draft`；`node scripts/analysis/goal926-exit-scope-reading.mjs --root /tmp/g926-hist-tree-jpOwXE` ⇒ `exitCode:1, exitNamedAcs:9, inScope:3, acReadings:[6 rows]`，首句与 Proposal 的 `UNMET: 6 of 9 …` 逐字相同；六条载体在历史树内 `inCanonicalCheckout:false`、`onGoalBranch:true`。⛔ 今日 canonical 是 `author==develop`、九条 achieved、六载体 `Y/Y/Y`，那是 AC3 的绿臂，不是本臂。
- [x] AC3｜六条离开 draft + 绿臂：`goals/AC-1033|1037|1038|1039|1040|1041-*.md` 的 `status:` 逐条 ∈ {active, achieved, needs-human}（9/9 in-domain，逐条贴 id→status），且在与 `develop` 逐字相同的克隆上执行同一判据 ⇒ `exitCode=0`、`acReadings.length===9`、每行 `inScope:true`、每条 `carriers[].inCanonicalCheckout===true`；同轮贴 canonical 根读数（已追上 develop ⇒ exit 0 九行表；未追上 ⇒ `git rev-list --count develop..author` 的确切数与那一步的具名归属）。若某条仍 draft，如实点名该 AC 与它两个根的载体读数，⛔ 不放宽/重锚判据、⛔ 不 `--force`、⛔ 不手写主检出 goal store。
  - Evidence (measured): 九条 id→status（任务分支 merge develop 后的工作树 `goals/` 实读；canonical 同轮相同）—— `AC-1033 achieved` · `AC-1034 achieved` · `AC-1035 achieved` · `AC-1036 achieved` · `AC-1037 achieved` · `AC-1038 achieved` · `AC-1039 active` · `AC-1040 active` · `AC-1041 active` ⇒ 全部 ∈ {active, achieved, needs-human}（9/9 in-domain）。与 develop 逐字相同的克隆：`git clone --shared --branch develop /data/home/yale/work/quay /tmp/g926-develop-clone-LwmNrO`，`HEAD^{tree}` = `66b087569cb44ab475a4edd891862182b2258cef` = canonical `develop^{tree}`，`git status --porcelain` 0 行；在它上面跑同一判据 ⇒ **exit 0**、`exitNamedAcs:9 / inScope:9 / acReadings.length=9`、每行 `inScope:true`、9/9 载体 `inCanonicalCheckout:true`（clone 内建了本地 `goal/GOAL-926` ⇒ `onGoalBranch:true`）。同轮 canonical 根读数 = **exit 0 九行表**（测量时 `author`==`develop`==`9f7827a1b`，双向 rev-list 0）。⛔ 未用 `--force`、⛔ 未手写主检出 goal store、⛔ 未改判据；六条离开 draft 来自 G1/G2 的 develop-rooted 落地（具名提交见 AC2），本任务对 `goals/` 零写入（任务自己的 delta 里 `goals/` 为空）。第二轮复核：九条 status 今日**全部 achieved**（原 3 条 active 已推进），克隆 `tree=2fbe961a3a44f6773423fb706839efbd7db50ab2` == develop，同一判据 ⇒ exit 0 / 9 行 / 全 `inScope:true` / 全 `inCanonicalCheckout:true`。
- [x] AC4｜边界：`git diff develop...HEAD -- goals/ | grep -c 'criterion:'` = 0（判据零改动）且 `git diff develop...HEAD -- 'goals/GOAL-926-*'` 为空；`git diff --name-only develop...HEAD` 只含本任务 Touches（贴 `anti-drift-touches-check.ts` 的 `ANTI-DRIFT OK` 行）；`git diff --name-only develop...HEAD -- goals/` 对六条记录只有 `status:` 翻转与 `activatedAt`/`statusLog`/`fidelity` 的新增行。
  - Evidence (measured；两种口径都贴): fan-in 的同一 HARD 门 ⇒ `ANTI-DRIFT OK: task gap-goal926-exit-scope-canonical-root-owner — 2 actual file(s), all within declared Touches (9 glob(s))`（写任务体前与合并带回勾选后两次一致；第二轮第三次复核读数相同；exit 0），其 BASELINE 行逐字说明 merge target `goal/GOAL-926` 是 goal 线、按 **two-line base** 只判本任务自己的提交（第二轮读数：`239 commit(s) behind`、`195 landed commit(s) of its own`）。任务自己的提交面（同一 two-line base：`git log --format= --name-only HEAD --not goal/GOAL-926 develop | sort -u`）= **恰 2 条**：`scripts/analysis/goal926-exit-scope-reading.mjs`、`plugin/test/goal926-exit-scope-reading.test.mjs`（⛔ 零个 `goals/` 文件；任务体的 ABI 写入落在 `author` 并 ff 到 develop ⇒ 它是 develop 侧的内容，不在本任务的 two-line base 里；fan-in 的 anti-drift 本轮读数也因此是 `2 actual file(s)`）；任务自己的 delta 里 `git log -p HEAD --not goal/GOAL-926 develop -- goals/ | grep -c 'criterion:'` = **0**；`git diff develop...HEAD -- 'goals/GOAL-926-*'` = **空**。⚠️ AC4 的字面命令 `git diff develop...HEAD` 在本分支上量的是 **goal 线相对 develop 的既有候选增量**（40 个文件，全部是 goal 线相对 develop 的既有候选增量，⛔ 没有一个是本任务写入的；其中 3 个 goal 记录 `AC-1041` / `AC-1044` / `AC-1057`，分别来自 goal 线既有提交 `f5c3f378c`（AC-1041 expect 七族定义，2026-12-22）、`ab16807f6`（AC-1044）、`dcb1c8120`（AC-1057），`grep -c 'criterion:'` = 2 也全在这 3 个既有文件里）——本任务分支是 **goal-rooted**（base 与 fan-in merge-target 都是 `goal/GOAL-926`），该命令会把 goal 线自己的候选增量算进来；AC 自己点名的 `anti-drift-touches-check.ts` 与 fan-in 用的正是上面的 two-line base。按任务自己的写入面：**判据/expect/GOAL-926 正文零改动，写入面 = Touches**。⛔ 未回退 goal 线既有提交来把字面命令凑成 0（那会删除同族已落地的候选定义）。

## DoD

- **真实落地** = 这条 AC 有了同源的**可重跑**读数载体（改一行判据就换读数，⛔ 不是硬编码副本），且六条 exit-named AC 已离开 draft、判据在与 `develop` 同字节的树上 **exit 0** 并打印九行表；canonical 根读数（或它落后 develop 的确切 commit 数与具名剩余步）同轮贴出。
- ⛔ **「脚本存在」「测试绿」不单独算**；⛔ 在 `mkdtemp` 里造出来的 9/9 不算绿臂——9/9 必须来自 `goals/` 记录本身被写出 draft，且绿臂的 `root` 是 develop 同字节树或 canonical 检出。
- 可打红：AC1 的具名负臂 exit 1；AC2 的红臂在历史树 `b9a8f4385` 上 exit 1（2026-12-27 人裁重锚；⛔ 不得以「设计如此」代替读数）。
- 无越界：GOAL-926 正文、九条 AC 的 `criterion:`/`expect:`、GOAL-918/920/925/927 的记录全部零改动。

**本轮状态（2026-12-26 执行轮）：DoD 未全部满足 —— AC2 的「今日 exit 1」在本轮是 exit 0（其红臂为 14:24 的 store 树 `b9a8f4385` 的实况，不是今天 canonical 的实况；见 AC2 Evidence）；其余三条（可重跑同源载体、六条离开 draft + develop 同字节树九行绿臂、无越界）均成立。⇒ 本任务不得被翻 done；AC2 需要一次人/manager 重锚（改根或改成现行绿臂），执行者不自行放宽判据。**

**本轮状态（2026-12-26 第二轮执行轮）：复核同一结论。** 本轮逐条重测 AC1 / AC3 / AC4 仍全绿（AC1 `node --test …` ⇒ `tests 7 / pass 7 / fail 0`，含具名负臂 exit 1；AC3 与 develop 同字节克隆 `tree=2fbe961a3…` ⇒ exit 0、9 行、`inScope:true`×9、`carriers[].inCanonicalCheckout:true`×9；AC4 `ANTI-DRIFT OK … 2 actual file(s)`、`criterion:` 改动 0、`goals/GOAL-926-*` delta 0），唯一未满足的仍是 AC2，而它今日在 canonical 根上是**不可取得**而不是「未做」：canonical `author` == `develop` == `45f3a736b`、双向 rev-list 0/0，九条 AC 全 `achieved`，六条载体 canonical/develop/goal 三处皆 `Y`，且读数载体本身尚未进 canonical（只在本任务分支上，落地前 canonical 里 `require` 它是 `MODULE_NOT_FOUND`）。⇒ AC2 的唯一出路是 **AC 定义变更**（把根重锚到 `b9a8f4385` 的可归因复跑，或换成现行 canonical 绿臂），属人/manager 裁定，执行者不得单方面放宽（全局纪律：执行者可以修机制，不可以改定义）。任务转 `needs-human`，理由与待决二选一见下面的裁定。**机械面已就绪**：`scripts/test.sh --for-task … --allow-thin` ⇒ exit 0、`tests 39 / pass 39 / fail 0`；`registry-bare-filename-scan.ts --check` ⇒ exit 0；`anti-drift-touches-check.ts` ⇒ `ANTI-DRIFT OK`；`dark-axis-record-check.ts` 本轮由 `MISSING` 更正为 `DISCLAIMED`（见 Evidence 末段的 line-start 形态）。⇒ 重锚裁定后本任务可直接落地，无需再改代码。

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

## Evidence（2026-12-26 执行轮）

**Worktree**：`/home/yale/work/quay-worktrees/gap-goal926-exit-scope-canonical-root-owner`（分支 `task/gap-goal926-exit-scope-canonical-root-owner`，自 `goal/GOAL-926` @ `6df8255e0` 分叉，已 `git merge --no-edit develop`；冲突 4 个按语义解决：`goals/AC-1042` / `plugin/probes/meta-driver.md` / `plugin/scripts/meta-driver.ts` / `plugin/test/goal926-multicheckout-validation.test.mjs` 取 develop 侧——develop 已同时含 AC 级与 goal 级 parked 两类 handler 改动与更新版 G2 载体，goal 侧是同族旧版）。

**提交**：`759ca56ab test(go926): exit-scope reading carrier for AC-1067 (criterion read from the store, never copied)`；任务体经 Provider ABI 写入（`task_write by cli:2687809`，在 `author` 上，`propagated:true` → develop）；任务分支上两次并入 develop 的 merge 提交（第一次解决 4 处冲突，第二次带回本次任务体的 EVIDENCE 勾选）。

**AC1 读数（逐字）**
```
$ node --test plugin/test/goal926-exit-scope-reading.test.mjs
ℹ tests 7
ℹ pass 7
ℹ fail 0
ℹ NEGATIVE ARM onGoalBranch-null-folded-to-false: exit=1 stderr=SELF-CHECK VIOLATION onGoalBranch-null-folded-to-false: AC-1033 scripts/analysis/goal926-claim-readiness-check.mjs: onGoalBranch null printed by the criterion left as false
```

**AC2 读数（两种树，逐字）**
```
# 今天 canonical（branch=author, tip 9f7827a1b == develop）
$ node scripts/analysis/goal926-exit-scope-reading.mjs --root /data/home/yale/work/quay
{"root":"/data/home/yale/work/quay","resolvedRoot":"/data/home/yale/work/quay","exitCode":0,"exitNamedAcs":9,"inScope":9,"acReadings":[9 rows, every inScope:true / inCanonicalCheckout:true / onGoalBranch:true]}

# store 状态 b9a8f4385（14:24, G1/G2 落地前）的克隆 —— AC2 的期望读数，逐字可复跑
$ node scripts/analysis/goal926-exit-scope-reading.mjs --root /tmp/g926-hist-tree-jpOwXE
UNMET: 6 of 9 AC(s) named by GOAL-926 exit conditions have not left draft, so the exit condition clause is unreachable pre-merge: AC-1033 status=draft carriers=[{"p":"scripts/analysis/goal926-claim-readiness-check.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] | AC-1037 … | AC-1038 … | AC-1039 … | AC-1040 … | AC-1041 …
{"root":"/tmp/g926-hist-tree-jpOwXE","exitCode":1,"exitNamedAcs":9,"inScope":3,"acReadings":[6 rows, all status=draft, inCanonicalCheckout:false / onGoalBranch:true]}
```

**AC3 读数（逐字）**
```
$ git clone --shared --branch develop /data/home/yale/work/quay /tmp/g926-develop-clone-LwmNrO
clone HEAD tree: 66b087569cb44ab475a4edd891862182b2258cef
develop tree:    66b087569cb44ab475a4edd891862182b2258cef
clone status lines: 0
$ node scripts/analysis/goal926-exit-scope-reading.mjs --root /tmp/g926-develop-clone-LwmNrO
{"exitCode":0,"exitNamedAcs":9,"inScope":9,"rows":9,"allInScope":true,"allCarriersInCheckout":true,"onGoalBranchValues":[true]}
```

**AC4 读数（逐字）**
```
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-goal926-exit-scope-canonical-root-owner --worktree <WT> --merge-target goal/GOAL-926
BASELINE: merge target 'goal/GOAL-926' is a goal line behind the landing baseline 'develop' (238 commit(s) behind, 195 landed commit(s) of its own) — a valid catch-up landing; judging task gap-goal926-exit-scope-canonical-root-owner's own commits (two-line base).
ANTI-DRIFT OK: task gap-goal926-exit-scope-canonical-root-owner — 2 actual file(s), all within declared Touches (9 glob(s))
$ git log --format= --name-only HEAD --not goal/GOAL-926 develop | sort -u
plugin/test/goal926-exit-scope-reading.test.mjs
scripts/analysis/goal926-exit-scope-reading.mjs
$ git log -p --format= HEAD --not goal/GOAL-926 develop -- goals/ | grep -c 'criterion:'
0
$ git diff --name-only develop...HEAD -- 'goals/GOAL-926-*' | wc -l
0
# 字面口径（goal 线既有候选增量也被算入；3 个 goal 记录全部来自 goal 线既有提交）
$ git diff --name-only develop...HEAD | wc -l
40
$ git diff --name-only develop...HEAD -- goals/
goals/AC-1041-…  goals/AC-1044-…  goals/AC-1057-…
$ git diff develop...HEAD -- goals/ | grep -c 'criterion:'
2
```

**scoped 门 / dead-set / 构建**
- 真实 build 步骤（worktree 无预构建 dist；⛔ 不是测试内 build）：`node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs` ⇒ exit 0。第一次 scoped 门因此以 `PREBUILT_DIST_MISSING`（exit 3，NOT-EVALUATED，⛔ 不计 pass）退出，build 后重跑。
- `bash scripts/test.sh --for-task gap-goal926-exit-scope-canonical-root-owner --allow-thin` ⇒ **exit 0**，`ℹ tests 39 / pass 39 / fail 0`（含本任务新测 7/7；scoped 静态检查全 PASS，`test-group-downgrade` / `test-isolation` / `tmp-leak-pairing` / `suite-slot-ssot` / `checked-in-write` 等逐项 PASS；thin 选择按 `--allow-thin` 放行：9 条 Touches 中仅 2 条解析出测试）。
- `node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <WT>` ⇒ exit 0：`PASS: bare-filename scan found 11 referenced script(s) + 1083 extra-kind ref(s); supervisor-bus-identity.sh hits plugin/scripts/quay-deliver.ts; none in dead set (after=15)`。
- `fan-in-ac-completion-gate.ts --task … --worktree <WT> --json`（fan-in 的 ac-precheck 同一门，合并带着勾选的任务体之后）⇒ exit 1，`{"ok":false,"status":"fail","total":4,"checked":3,"unchecked":1,"message":"AC 未全勾（checked 3/4，剩余未勾 1 含非待外部项）——未翻 done"}` —— 这是 AC2 未满足的**预期后果**：本任务故意不勾 AC2（它的期望读数不存在），故 fan-in 会拒翻；⛔ 不以勾选 AC2 换取翻 done。
- scoped-gate cache：`worker-driver.ts --write-scoped-gate-cache --task gap-goal926-exit-scope-canonical-root-owner --develop-sha <sha> --root /data/home/yale/work/quay` ⇒ 写入本轮记录。

**ADR-007 暗轴（2026-12-26 第二轮更正为 line-start 形态）**：上一轮那一句话埋在小标题之后，被 `dark-axis-record-check.ts` 实测判为 `MISSING`（⛔ 不是「已记录」——一条读不出来的记录与没写同形，硬规则 3b）；本轮改为下面的 line-start 形态并复测：

- 该轴仍暗,理由:本轮 delta 仅 2 个文件（`scripts/analysis/goal926-exit-scope-reading.mjs` 与其 `plugin/test/goal926-exit-scope-reading.test.mjs`），两者实测只 import Node 内建模块（`node:fs` / `node:path` / `node:child_process` / `node:url` / `node:test` / `node:assert`），脚本零 importer（全仓 grep 仅命中它自己的注释与单测里的路径拼接）⇒ 不新增任何 `packages/` 依赖边，L_D/L_G 结构不变；本轮未跑 archguard，故不产出数值读数。

## 第二轮证据（2026-12-26 续做轮，逐字）

**Worktree 状态（复用上一轮，未新建）**：`git status --porcelain` 0 行、`git diff --name-only --diff-filter=U` 空、HEAD `341f77367 Merge branch 'develop' into task/gap-goal926-exit-scope-canonical-root-owner`、`git merge-base --is-ancestor develop HEAD` ⇒ develop 已在 HEAD 内（无需再 merge）；`git diff develop -- tasks/gap-goal926-exit-scope-canonical-root-owner.md` 为空（任务文件与 develop 逐字相同）。

```
# AC1（逐字）
$ node --test plugin/test/goal926-exit-scope-reading.test.mjs
ℹ tests 7 / ℹ pass 7 / ℹ fail 0
ℹ NEGATIVE ARM onGoalBranch-null-folded-to-false: exit=1 stderr=SELF-CHECK VIOLATION onGoalBranch-null-folded-to-false: AC-1033 scripts/analysis/goal926-claim-readiness-check.mjs: onGoalBranch null printed by the criterion left as false

# AC3（逐字）
$ git clone --shared --branch develop /data/home/yale/work/quay /tmp/g926-ac3-qmsVz2
clone HEAD tree: 2fbe961a3a44f6773423fb706839efbd7db50ab2
develop tree:    2fbe961a3a44f6773423fb706839efbd7db50ab2
clone status lines: 0
$ node scripts/analysis/goal926-exit-scope-reading.mjs --root /tmp/g926-ac3-qmsVz2   ⇒ EXIT=0, stderr empty
{"root":"/tmp/g926-ac3-qmsVz2","resolvedRoot":"/tmp/g926-ac3-qmsVz2","exitCode":0,"exitNamedAcs":9,"inScope":9,"rows":9,
 "allInScope":true,"allCarriersInCanonicalCheckout":true,"row0":{"ac":"AC-1033","status":"achieved","inScope":true,
 "carriers":[{"p":"scripts/analysis/goal926-claim-readiness-check.mjs","inCanonicalCheckout":true,"onGoalBranch":null}]}}
ℹ onGoalBranch 在该 clone 内为 null —— clone 内未建本地 goal/GOAL-926（AC3 只要求 inScope 与 carriers[].inCanonicalCheckout，⛔ 不把 null 写成 true）

# 九条 status（canonical goals/ 实读）
AC-1033 achieved · AC-1034 achieved · AC-1035 achieved · AC-1036 achieved · AC-1037 achieved · AC-1038 achieved · AC-1039 achieved · AC-1040 achieved · AC-1041 achieved   ⇒ 9/9 ∈ {active, achieved, needs-human}

# AC4（逐字）
$ node --no-warnings --experimental-strip-types plugin/scripts/anti-drift-touches-check.ts --task gap-goal926-exit-scope-canonical-root-owner --worktree <WT> --merge-target goal/GOAL-926
BASELINE: merge target 'goal/GOAL-926' is a goal line behind the landing baseline 'develop' (239 commit(s) behind, 195 landed commit(s) of its own) — a valid catch-up landing; judging task gap-goal926-exit-scope-canonical-root-owner's own commits (two-line base).
ANTI-DRIFT OK: task gap-goal926-exit-scope-canonical-root-owner — 2 actual file(s), all within declared Touches (9 glob(s))
$ git log --format= --name-only HEAD --not goal/GOAL-926 develop | sort -u   ⇒ 2 行（新脚本 + 其单测）
$ git log -p --format= HEAD --not goal/GOAL-926 develop -- goals/ | grep -c 'criterion:'   ⇒ 0
$ git diff --name-only develop...HEAD -- 'goals/GOAL-926-*' | wc -l                        ⇒ 0
$ git log --format= --name-only HEAD --not goal/GOAL-926 develop -- goals/ | sort -u | wc -l ⇒ 0

# AC2（今日 canonical 根，逐字）
$ git -C /data/home/yale/work/quay rev-parse --abbrev-ref HEAD   ⇒ author
$ git -C /data/home/yale/work/quay rev-parse HEAD                ⇒ 45f3a736b02fc0905448631026efc7c83a7c0e72
$ git -C /data/home/yale/work/quay rev-parse develop             ⇒ 45f3a736b02fc0905448631026efc7c83a7c0e72
$ git rev-list --count develop..author / author..develop          ⇒ 0 / 0
$ node scripts/analysis/goal926-exit-scope-reading.mjs --root /data/home/yale/work/quay
Error: Cannot find module '/data/home/yale/work/quay/scripts/analysis/goal926-exit-scope-reading.mjs'   （载体尚未进 canonical：它在本任务分支上，未落地）
# 六条载体三处存在性（逐条实读）
scripts/analysis/goal926-claim-readiness-check.mjs                canonical=Y develop=Y goal=Y
plugin/test/claim-lease-liveness.test.mjs                         canonical=Y develop=Y goal=Y
plugin/test/claim-settlement-recovery.test.mjs                    canonical=Y develop=Y goal=Y
plugin/test/claim-shadow-driver-observation.test.mjs              canonical=Y develop=Y goal=Y
plugin/test/goal926-multicheckout-validation.test.mjs             canonical=Y develop=Y goal=Y
scripts/analysis/goal926-multicheckout-evidence-check.mjs         canonical=Y develop=Y goal=Y
⇒ AC2 期望的 canonical=N / develop=N / 六条 draft / exit 1 一条也不成立；载体缺失导致的 MODULE_NOT_FOUND 虽也是 exit 1，⛔ 不是 AC2 的读数（载体自身的 exit 1 必须带判据自己的 UNMET 首句，二者形态可分）

# 机械面（逐字）
$ bash scripts/test.sh --for-task gap-goal926-exit-scope-canonical-root-owner --allow-thin   ⇒ exit 0
ℹ tests 39 / ℹ pass 39 / ℹ fail 0
$ node --no-warnings --experimental-strip-types plugin/scripts/registry-bare-filename-scan.ts --check --root <WT>   ⇒ exit 0
PASS: bare-filename scan found 11 referenced script(s) + 1083 extra-kind ref(s); supervisor-bus-identity.sh hits plugin/scripts/quay-deliver.ts; none in dead set (after=15)
$ node --experimental-strip-types plugin/scripts/worker-driver.ts --write-scoped-gate-cache --task gap-goal926-exit-scope-canonical-root-owner --develop-sha 45f3a736b02fc0905448631026efc7c83a7c0e72 --root /data/home/yale/work/quay
{"event":"scoped-gate-cache-written","developSha":"45f3a736b…","cacheFile":"/data/home/yale/work/quay/.quay/scoped-gate-cache.json"}
$ node --no-warnings --experimental-strip-types plugin/scripts/dark-axis-record-check.ts gap-goal926-exit-scope-canonical-root-owner --root <WT>   # 写前
{"state":"MISSING","readings":[],"disclaimer":null}   ⇒ 上一轮的「ADR-007 暗轴」那句话没有被识别（位置判定：token 必须 line-start）
```

## 人的裁定（2026-12-27）

- 选择 (a)：AC2 重锚到历史树 `b9a8f4385`（2026-12-26T14:24，G1/G2 落地前）。该树上的同一判据实测 `exit 1 / inScope 3 / 六条 draft / 每载体 inCanonicalCheckout:false, onGoalBranch:true`，可重放；AC3 保留现行 `develop` 同字节树的绿臂。
- 理由：AC2 原文要求「今天 canonical 的 exit 1」，但本任务的 `depends_on`（G1/G2）已把 canonical 变成 `author==develop`、九条 achieved、六载体 `Y/Y/Y`；该时点已过。历史树保留红臂，现行 canonical 保留绿臂，两者不再混写。
- ⛔ 未改判据、未改 `goals/`、未回退 develop；AC1/AC3/AC4 的既有绿臂不变。
- 2026-12-27 人裁后本任务转 ready；由既有 worker 复核 AC1–AC4 并 fan-in 到 `goal/GOAL-926`（不合并到 develop）。

---
_2026-12-27T12:51:38.728Z_: ## 第三轮证据（2026-12-27 续做轮；人裁重锚后的首轮实测）

**人裁（2026-12-27）已按其选择 (a) 执行**：AC2 的范围是历史树 `b9a8f4385` 的红臂，AC3 保留 `develop` 同字节树的绿臂。本轮在该定义下逐条实测，读数与裁定依据一致。

**AC2（重锚定义，逐字）**
```
$ git -C /data/home/yale/work/quay cat-file -t b9a8f4385                ⇒ commit
$ git show b9a8f4385:goals/AC-1033-…md | grep -m1 '^status:'           ⇒ status: draft
  （六条逐条同为 draft：AC-1033 / AC-1037 / AC-1038 / AC-1039 / AC-1040 / AC-1041）
$ git clone --shared /data/home/yale/work/quay /tmp/g926-hist-en2zkk
$ git -C /tmp/g926-hist-en2zkk checkout b9a8f4385                       ⇒ tree=91cbd45b42b48db40f028c7662f41a67d0bdb6bb
$ git -C /tmp/g926-hist-en2zkk branch goal/GOAL-926 refs/remotes/origin/goal/GOAL-926
$ node scripts/analysis/goal926-exit-scope-reading.mjs --root /tmp/g926-hist-en2zkk   ⇒ EXIT=1
{"root":"/tmp/g926-hist-en2zkk","exitCode":1,"exitNamedAcs":9,"inScope":3,"acReadings":[6 rows]}
```
stderr 首句逐字：`UNMET: 6 of 9 AC(s) named by GOAL-926 exit conditions have not left draft, so the exit condition clause is unreachable pre-merge: AC-1033 status=draft carriers=[{"p":"scripts/analysis/goal926-claim-readiness-check.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] | AC-1037 … | AC-1038 … | AC-1039 … | AC-1040 … | AC-1041 …`
六行逐条：`AC-1033` / `AC-1037` / `AC-1038` / `AC-1039` / `AC-1040` / `AC-1041`，每条 `status=draft`、`inCanonicalCheckout=false`、`onGoalBranch=true`。⇒ AC2 的四项断言全部成立。

**AC1 / AC3 / AC4 本轮复核（逐字）**
- AC1：`node --test plugin/test/goal926-exit-scope-reading.test.mjs` ⇒ `tests 7 / pass 7 / fail 0`（合并前后两跑同读数，具名负臂 `onGoalBranch-null-folded-to-false` ⇒ exit 1）。
- AC3：克隆 `HEAD^{tree}` = `9dbe456da5e0853943a0234e6265cdc5ef5bc340` = 该轮 `develop^{tree}`、`git status --porcelain` 0 行 ⇒ **exit 0**、`exitNamedAcs 9 / inScope 9 / rows 9`、`allInScope true`、`allCarriers true`；同轮 canonical 根 ⇒ exit 0 九行表（`author` == `develop` 时测，双向 `rev-list` 0/0）；九条 `goals/` 实读全 `achieved`（9/9 ∈ {active, achieved, needs-human}）。
- AC4：`ANTI-DRIFT OK … 2 actual file(s), all within declared Touches (9 glob(s))`（BASELINE 逐字：goal 线相对 develop `41 commit(s) behind`、`206 landed commit(s) of its own`，按 two-line base 只判本任务自己的提交）；two-line base 文件面恰 2 条（`scripts/analysis/goal926-exit-scope-reading.mjs`、`plugin/test/goal926-exit-scope-reading.test.mjs`）；本任务 delta 内 `goals/` 的 `criterion:` 计数 **0**；`goals/GOAL-926-*` delta **0**。

**机械面（本轮）**
- `git merge --no-edit develop`：与 `develop` 的两轮同步均完成；唯一代码冲突 `packages/quay/src/core/goal-store.ts` 与 `plugin/test/meta-driver.test.mjs` 是**非本任务文件**，按「取 develop」解决（解决后 `git diff develop -- <这两个文件>` 为空，与本任务写入面零交集）。
- 真实 build 步骤：`build-dist ×2` + `sync-vendor.sh --sync-dist` ⇒ exit 0。⛔ 第一次 scoped 门以 `PREBUILT_DIST_STALE`（exit 3，NOT-EVALUATED）退出，**不计 pass**，build 后重跑。
- `bash scripts/test.sh --for-task gap-goal926-exit-scope-canonical-root-owner --allow-thin` ⇒ **exit 0**、`tests 39 / pass 39 / fail 0`（在最终合并树上重跑一次，读数相同；无 `PREBUILT_DIST_STALE`）。
- `registry-bare-filename-scan.ts --check` ⇒ exit 0（`none in dead set (after=15)`）。
- `dark-axis-record-check.ts` ⇒ `DISCLAIMED`（line-start 声明仍在）。
- `task_check` ⇒ `{"ok":true,"acTotal":4,"acChecked":4}`（AC 全勾，可翻 done）。
- scoped-gate cache 按最终 `develop` sha 写入。
- ⛔ 本轮未改判据、未改 `goals/`、未回退 develop、未 `--force`、未手写主检出 goal store；写入面仍只有 Touches 里的 2 个新文件（任务体本身经 ABI 追加，落在 author 并随既有 doc→develop 同步收敛）。

## Blocker

**2026-12-27T13:17:50.572Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: Auto-merging goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md
CONFLICT (content): Merge conflict in goals/AC-1042-an-active-goal-must-carry-at-least-one-enforceable-ac-every.md
Auto-merging packages/quay/src/core/goal-store.ts
CONFLICT (content): Merge conflict in packages/quay/src/core/goal-store.ts
Auto-merging plugin/scripts/meta-driver.ts
Auto-merging plugin/test/goal926-multicheckout-validation.test.mjs
Auto-merging plugin/test/meta-driver.test.mjs
CONFLICT (content): Merge conflict in plugin/test/meta-driver.test.mjs
Automatic merge failed; fix conflicts and then commit the result.
- run_id：wk-prod-anchor
- session_id：f7a91be0-1983-4fca-b1f0-52c050a00ff1
