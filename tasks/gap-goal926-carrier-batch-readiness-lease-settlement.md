---
id: gap-goal926-carrier-batch-readiness-lease-settlement
title: GOAL-926 的三条基础载体（readiness / lease-liveness /
  settlement-recovery）：AC-1033 / AC-1037 / AC-1038
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
---
**type:** proposal

## Proposal

AC-1067 红臂今天 exit 1：六条 exit-named AC 仍 draft，carrier 在 canonical 缺席、在 goal/GOAL-926 存在。先落三条基础载体：AC-1033（readiness check）、AC-1037（lease/liveness）、AC-1038（settlement/recovery）；G2 承接 AC-1039/1040/1041。

## AC

- [x] AC1｜三条载体存在：`scripts/analysis/goal926-claim-readiness-check.mjs`、`plugin/test/claim-lease-liveness.test.mjs`、`plugin/test/claim-settlement-recovery.test.mjs`；各自 AC criterion 从 goal store 读出后 exit 0，且各带一条具名负臂 exit 1（贴 exit code 与首句）。 — **读数**（2026-12-26，worktree=`/data/home/yale/work/quay-worktrees/gap-goal926-carrier-batch-readiness-lease-settlement`，fork 点=develop `ead1f5f73`，终树 `6740e5aa8`=本枝+develop `02ecd020a`）：三条载体在本枝存在，内容逐字取自 `git -C <WT> checkout goal/GOAL-926 -- <3 paths>`（本枝提交 `a77c1d629`；`git diff --stat develop goal/GOAL-926 -- <这 3 条路径>` 只有 1942 行新增 ⇒ 与 goal 分支字节相同）。criterion 逐字取自 store 的 `criterion:` 行、在本 worktree 内原样执行：① `node scripts/analysis/goal926-claim-readiness-check.mjs` ⇒ **EXIT=0**（stderr 0 字节；stdout `schema:"quay.goal926-claim-readiness"`，三段可区分：`protocol{ok:true,complete:true,checked:7,passed:7,missing:[]}` ／ `environment{remoteConfigured:false,remoteReachable:false,admissionReady:false,probe.contacted:false}` ／ `sideEffects{counts:{claim:0,release:0,reclaim:0,push:0},total:0,window.durationMs:8,observer:{kind:"GIT_TRACE",lines:1,writeShapedLines:0}}`，`controls{traceInstrumentAlive:true,classifierPositiveControl:true,classifierNegativeControl:true}`）。② `node --test plugin/test/claim-lease-liveness.test.mjs` ⇒ **EXIT=0**（tests 6 / pass 6 / fail 0）。③ `node --test plugin/test/claim-settlement-recovery.test.mjs` ⇒ **EXIT=0**（tests 7 / pass 7 / fail 0）。**具名负臂（各 EXIT=1，首句逐字）**：① `GOAL926_CLAIM_READINESS_ARM=push-observed node scripts/analysis/goal926-claim-readiness-check.mjs` ⇒ EXIT=1，stderr `UNMET: shared-remote write observed — sideEffects push=2 during the measured window (33 ms; observer GIT_TRACE, 2 write-shaped line(s))`；② `QUAY_LEASE_RENEWAL_NEGATIVE_ARM=1 node --test plugin/test/claim-lease-liveness.test.mjs` ⇒ EXIT=1，`AssertionError [ERR_ASSERTION]: QUAY_LEASE_RENEWAL_NEGATIVE_ARM (wrong generation): a renewal carrying the previous generation must be REFUSED`（该轮 tests 6 / pass 4 / fail 2）；③ `QUAY_AC1038_ARMS=replay-double node --test plugin/test/claim-settlement-recovery.test.mjs` ⇒ EXIT=1，`AssertionError [ERR_ASSERTION]: AC-1038/b crash replay applied the terminal effect twice: the second replay must leave the claim settled (no marker resurrected)`（tests 7 / pass 6 / fail 1）。附加臂同向：`QUAY_LEASE_RECLAIM_NEGATIVE_ARM=1` ⇒ EXIT=1 `… (expiry only): an expired lease whose owner is NOT verifiable must NOT be reclaimed`；`QUAY_LEASE_LIVENESS_NEGATIVE_ARM=1` ⇒ EXIT=1 `… (missing telemetry): an entry with NO marker and NO admittedAt must NOT be classified live`；`QUAY_AC1038_ARMS=settle-wrong-identity` / `=late-unqualified` ⇒ 各 EXIT=1（`AC-1038/c the replacement claim must survive a stale recovery…`）。**默认（无注入）三次均 EXIT=0** ⇒ 红/绿可分辨，不是恒绿。⚠️ 如实记载体自报的 inventory 与 goal 分支侧差别：AC-1037 的 e 臂打印 `a Claim RENEWAL path is still absent`、AC-1033 的 `consumer.driverConsumesAdmissionMachine=false`（同一脚本在 `goal/GOAL-926` 树上读 true）——这些绿证明的是**协议/判据语义**被真实测住，⛔ 不是 Worker Driver 已消费 Claim（那属 AC-1035/1039/1040 的范围）。**终树复取**（merge develop 后）：三条 criterion 仍各 EXIT=0（0 字节 stderr；tests 6/6、7/7）。

- [x] AC2｜逐条激活 AC-1033/1037/1038；`goal show` 读回 active，`goal check --staleness` 不再报 `uncertifiable-executed-artifact`。 — **读数**：三条经 goal store 写面在本 worktree 激活（`node --no-warnings --experimental-strip-types packages/quay/bin/quay.ts goal write <id> --status active --store --root <WT> --actor worker --reason "carriers landed in develop-rooted batch; criterion executable in the gate tree"`），激活闸各跑一次 criterion：`goal-store: activated AC-1033 — criterion ran in 42ms (pass)`、`AC-1037 … 987ms (pass)`、`AC-1038 … 4761ms (pass)`；本枝提交 `ccd30275d` / `08db3b254` / `dd3e871b3`。`goal show <id> --root <WT> --json` 读回 `status=active`，statusLog 各一条：AC-1033 `draft→active@2026-12-26T06:44:37.196Z`、AC-1037 `draft→active@2026-12-26T06:45:13.728Z`、AC-1038 `draft→active@2026-12-26T06:45:55.903Z`（各 `fidelity.verdict=faithful`）。能力判据（同一个 `judgeCriterionCapability`，criterion 逐字取自三条记录，root=本 worktree）：三条均 `capability=read-only, code=null, rules=[]` ⇒ 不再命中 `uncertifiable-executed-artifact`；**负控制**（同一读法能取到另一态）：AC-1039/AC-1040/AC-1041 仍 `capability=not-evaluated, code=criterion-capability-unevaluable, rules=["uncertifiable-executed-artifact"]`。`goal check --staleness --root <WT>` ⇒ EXIT=0，`{"fresh":[],"stale":[],"notEvaluated":["GOAL-918","GOAL-920","GOAL-926","GOAL-927"],"divergent":[],"scopeSize":4,"evaluated":true}`——GOAL-926 仍在 `notEvaluated` 的成因是**另三条**（AC-1039/1040/1041 载体仍缺席），⛔ 不是本任务这三条；本任务不改那三条。终树复取：`goals/AC-1033|1037|1038` 的 `status:` 仍各 `active`。

- [x] AC3｜AC-1067 重跑：`goal show AC-1067 --json` 的 criterion **改前**在 cwd=主检出 exit 1 并点名六条；**改后**同一 criterion 在「主检出的独立克隆 + 本任务分支合并」的投影树上 exit 1 且只再点名剩余三条 draft（AC-1039/1040/1041），AC-1033/1037/1038 在该树 `status: active` 且其载体 `inCanonicalCheckout=true`；并如实记 cwd=主检出的字面「改后」读数本轮仍为 6 条（该字面读数只能由本枝落地后给出，见下）。 — **读数**：criterion 逐字取自 `goal show AC-1067 --json`（落 `/tmp/ac1067-criterion.txt`）。**改前**（cwd=`/data/home/yale/work/quay`）⇒ **EXIT=1**，stderr：`UNMET: 6 of 9 AC(s) named by GOAL-926 exit conditions have not left draft, so the exit condition clause is unreachable pre-merge: AC-1033 status=draft carriers=[{"p":"scripts/analysis/goal926-claim-readiness-check.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] | AC-1037 … | AC-1038 … | AC-1039 … | AC-1040 … | AC-1041 …`。**改后（投影树，终树 `6740e5aa8`）**：`git clone /data/home/yale/work/quay /tmp/ac1067-projection2` + `git -C … fetch origin task/gap-goal926-carrier-batch-readiness-lease-settlement:refs/heads/proj-task` + `git merge --no-edit proj-task` + `git update-ref refs/heads/goal/GOAL-926 origin/goal/GOAL-926`（补齐主检出里本就存在的该本地 ref），在该树 cwd 原样执行同一 criterion ⇒ **EXIT=1**，stderr 只剩三条：`UNMET: 3 of 9 AC(s) … : AC-1039 status=draft carriers=[{"p":"plugin/test/claim-shadow-driver-observation.test.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] | AC-1040 … | AC-1041 …`——**1033/1037/1038 不再出现**。该树 `git show "HEAD:goals/$(ls goals | grep ^AC-1033)" | grep -m1 '^status:'` ⇒ `status: active`（1037/1038 同）。**⛔ 字面未成立的一半，如实记**：同一 criterion 现在仍在 cwd=主检出 **EXIT=1 且仍点名 6 条**（终树复取，原文见上「改前」）；成因是 AC-1067 用 `git rev-parse --git-common-dir` 解析 store，任何工作树都读回主检出的 `goals/`，而 worker 不得写主检出 ⇒ 主检出的「3 条」读数只能由本枝 fan-in→`develop`→`syncDevelopToDoc`（author 与 develop ff）之后给出。本任务交付的恰是那一步所需的字节（三条载体 + 三条记录 active，全部随本枝合并到达），投影树是该步的机械预演（同一提交内容、同一 criterion、同一 store 形状）。

- [x] AC4｜未改 GOAL-926 正文/退出条件；`git diff --name-only develop...HEAD` 只含 Touches。 — **读数**：`git -C <WT> diff --name-only develop...HEAD` ⇒ 恰 6 个文件：`goals/AC-1033-audit-shared-claim-remote-readiness.md`、`goals/AC-1037-renew-leases-and-judge-owner-liveness.md`、`goals/AC-1038-settle-claims-and-recover-crashed-attempts.md`、`plugin/test/claim-lease-liveness.test.mjs`、`plugin/test/claim-settlement-recovery.test.mjs`、`scripts/analysis/goal926-claim-readiness-check.mjs` —— 全部在 `## Touches` 内；`anti-drift-touches-check.ts --task … --worktree <WT> --merge-target develop` ⇒ `ANTI-DRIFT OK: … 6 actual file(s), all within declared Touches (7 glob(s))`。`git diff --name-only develop...HEAD -- 'goals/GOAL-926-*'` ⇒ 空（⛔ 未改 GOAL-926 正文/退出条件）；`git diff --name-only develop...HEAD | grep -c '^packages/'` ⇒ 0；`git diff develop...HEAD -- goals/` 对三条记录只有 `status: draft→active` 加 `activatedAt`/`statusLog`/`fidelity` 的新增行（`3 files changed, 39 insertions(+), 3 deletions(-)`）。任务文件本身经 Provider ABI（`task_write`）写入（ABI 提交 `6302a756e` 已由 store 的 must-propagate ff 推到 develop；其逐字 blob 再经 `git checkout 6302a756e -- tasks/<id>.md` 搬到本枝 `993ef6c06` 供 fan-in 的 ac-precheck 读 worktree 副本——⛔ 未手改任何勾选框），合并后与 develop 同纹 ⇒ 不在 `develop...HEAD` diff 内。

## DoD

真实落地 = 三个载体可执行、三条 AC active、AC-1067 的红臂从 6 条缩到 3 条。测试文件存在或绿了不算。

- 该轴仍暗,理由:本任务只把三条既有载体（一个只读审计脚本 + 两个 `node --test` 文件，只 import 既有 `plugin/scripts/claim-task.ts` / `worker-driver.ts` 等）带入 develop-rooted 分支并激活三条 goal 记录，`packages/` 零改动（`git diff --name-only develop...HEAD | grep -c '^packages/'` = 0），不新增/移动生产模块或包间依赖边，L_D/L_G 无位移可测。

## Touches

- scripts/analysis/goal926-claim-readiness-check.mjs (new)
- plugin/test/claim-lease-liveness.test.mjs (new)
- plugin/test/claim-settlement-recovery.test.mjs (new)
- goals/AC-1033-audit-shared-claim-remote-readiness.md
- goals/AC-1037-renew-leases-and-judge-owner-liveness.md
- goals/AC-1038-settle-claims-and-recover-crashed-attempts.md
- tasks/gap-goal926-carrier-batch-readiness-lease-settlement.md

## Blocker

**2026-12-26T07:15:24.916Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: audit must be clean: [baseline A/B: HARD RED (changed-assertion) — the task's red set is NOT a subset of the develop baseline red set: added=- changed=plugin/test/select-tests-for-touches.test.mjs]
- run_id：wk-prod-anchor
- session_id：bb021429-3c18-47db-b0eb-9a84c5522221
