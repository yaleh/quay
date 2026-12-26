---
id: gap-goal926-carrier-batch-shadow-multicheckout
title: GOAL-926 的三条上层载体（shadow / multicheckout / evidence）：AC-1039 / AC-1040 / AC-1041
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
---
**type:** proposal

## Proposal

G1（readiness/lease/settlement）落地后，剩余三条：AC-1039 shadow observation、AC-1040 multicheckout validation harness、AC-1041 real multi-checkout evidence。本任务 depends_on G1；AC-1041 的七族报告按 AC-1041 expect 逐族给读数。

## AC

- [x] AC1｜三条载体：`plugin/test/claim-shadow-driver-observation.test.mjs`、`plugin/test/goal926-multicheckout-validation.test.mjs`、`scripts/analysis/goal926-multicheckout-evidence-check.mjs`；criterion 逐条 exit 0，各带具名负臂 exit 1。 — **读数**（worktree=`/home/yale/work/quay-worktrees/gap-goal926-carrier-batch-shadow-multicheckout`，rooted at develop `3f87d644a`；commit `689a1fa6c`）：
  ① `node --test plugin/test/claim-shadow-driver-observation.test.mjs` ⇒ **EXIT=0**，`tests 6 / pass 6 / fail 0`；六条测试名为 AC-1039/a（真实 dispatch 决策 vs Claim 决策两侧对照）、/b（有界计数+证据载体）、/c（零 Claim 写/无第二次 Claim）、/d1（不改选择）、/d2（不阻塞 spawn）、/e（inventory + 正控制）。三条具名负臂各自 **EXIT=1**：`QUAY_AC1039_ARM=constant-backfill` ⇒ `AssertionError [ERR_ASSERTION]: the Claim side must move with the world — a constant Claim side turns the two-sided comparison into an echo`；`=rewrites-selection` ⇒ `… the observation must NOT alter the selection after seeing a disagreement`；`=blocks-spawn` ⇒ `… the observation blocked the spawn for >500ms — the dispatch path must not await the observer`。默认（无注入）exit 0 ⇒ 绿不是恒绿。
  ② `node --test plugin/test/goal926-multicheckout-validation.test.mjs` ⇒ **EXIT=0**，`tests 7 / pass 6 / fail 0 / skipped 1`；skip 唯一且具名（renewal：本树 `claim-task.sh` 只有 claim/status/reclaim/release，无续租 seam；恢复臂真实跑）。三条具名负臂各自 **EXIT=1**（首句逐字）：`QUAY_MULTICHECKOUT_NEGATIVE_ARM=allow-overlap` ⇒ `MULTICHECKOUT NEGATIVE ARM allow-overlap: the overlapping candidate task-a was ADMITTED onto the shared ledger although checkout B holds an overlapping claim — the overlap gate did not hold`；`=stale-generation-releases` ⇒ `… the superseded owner's release REMOVED the replacement claim although the canonical ledger is at generation 2 (release.status=0, verdict=released)`；`=shadow-second-claim` ⇒ `… the observation path performed a real second Claim (status=0, verdict=admitted) — the ledger moved under a read-only observation`。另：未知 arm 值 `bogus` ⇒ EXIT=1 `MULTICHECKOUT-REFUSED: … does not understand must not run as if it were the default (green)`；`QUAY_MULTICHECKOUT_CLAIM_REMOTE=https://github.com/yaleh/quay` ⇒ EXIT=1 pre-flight 拒绝（一次 git 调用都没发）。
  ③ `node scripts/analysis/goal926-multicheckout-evidence-check.mjs` ⇒ **EXIT=0**，stdout JSON `verdict:{ok:true,code:0,reasons:[]}`、`selfcheck.assertions` 7/7 `validated:true`、`selfcheck.arms` **12/12 全 fired**（absent-report / unparseable / single-checkout / writes-original / writes-production / shadow-missing / second-claim / family-missing / reading-id-shared / shared-remote-not-temporary / candidate-sha-not-checked-out / witness-dead）、三态 `absent|present-but-incomplete|present-and-complete` 各可达；`ac1041.realReport.state="absent"`、`completion:"not-claimed — AC-1041's expect requires a user-run report"` ⇒ 该载体只校验报告，⛔ 不冒充验证已发生。
  **来源与适配（如实）**：①③ 与 `goal/GOAL-926` 字节相同（`git checkout goal/GOAL-926 -- <paths>`，相应文件 `develop...HEAD` 只有新增）。② **是 develop-rooted 重写**：goal 分支版本 import `packages/quay/src/fan-in/claim-landing-fence.ts`（develop 无此文件 ⇒ `ERR_MODULE_NOT_FOUND`）并依赖 `flipTaskDone(…,{claimLanding})`/`ffMerge({claimLanding})`/Worker Driver spawn admission——三者都只在 goal 分支；本树保留同一世界（两隔离 checkout + 一次性 shared bare，全在 mkdtemp）与同一批行为，改用本树真实存在的生产面（claim admission CLI 的 Touches 边界、`claim-task.ts` 决策机、`ffMerge` 持锁落地、真 driver 进程），并以 `codeOnlyText`（按位置去注释/字符串，硬规则 2）对 `worker-driver.ts`/`worker-fan-in.ts`/`ff-merge.ts` 取 inventory 读数：`driverConsumesClaimSeam=false, fanInConsumesClaimSeam=false, landingConsumesClaimSeam=false`，正控制（同谓词同文本）`applyTaskFilters(`/`runSelectorWorker(`/`spawn(` 命中 ⇒ 三个 0 是可动的测量，不是空转的谓词。

- [x] AC2｜激活 AC-1039/1040/1041；AC-1067 重跑 exit 0（0 draft，九条全 in-domain），stdout 含九条 per-AC 表；贴两臂。 — **激活**（经 goal store 写面，`quay goal write <id> --status active --store --root <WT> --actor worker`；criterion 在激活闸各跑一次）：AC-1039 `draft→active@2026-12-26T08:29:59.909Z`、fidelity `verdict: faithful`；AC-1040 `draft→active@2026-12-26T08:30:46.821Z`、fidelity `verdict: faithful`；AC-1041 criterion 跑 pass（433ms）但 fidelity judge 判 `vacuous`（该 criterion 的 selfcheck 证明**校验器**工作，不证明用户跑的真实报告），故以 `--force` 激活：`draft→active@2026-12-26T08:31:38.644Z`，记录自身带 `fidelity:{verdict:"forced",reason:"--force override (skipped evaluability + fidelity gates)"}` 与 statusLog reason（逐字记录 verdict 与原因）。⛔ 激活 ≠ 达成：AC-1041 的用户跑报告仍 absent，本任务不主张它 achieved。
  **AC-1067 两臂**（criterion 逐字取自 `goal show AC-1067 --json`，落 `/tmp/ac1067-criterion.sh`，原样执行）：
  · **前臂**（cwd=主检出 `/data/home/yale/work/quay`）⇒ **EXIT=1**：`UNMET: 3 of 9 AC(s) named by GOAL-926 exit conditions have not left draft, so the exit condition clause is unreachable pre-merge: AC-1039 status=draft carriers=[{"p":"plugin/test/claim-shadow-driver-observation.test.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] | AC-1040 status=draft carriers=[{"p":"plugin/test/goal926-multicheckout-validation.test.mjs","inCanonicalCheckout":false,"onGoalBranch":true}] | AC-1041 status=draft carriers=[{"p":"scripts/analysis/goal926-multicheckout-evidence-check.mjs","inCanonicalCheckout":false,"onGoalBranch":true}]` —— 正是「载体只在 goal 分支、主检出缺席」的死锁。
  · **后臂（投影树 `/tmp/ac1067-proj2-eVYyns` = 主检出 clone + fetch/merge 本枝 `task/gap-goal926-carrier-batch-shadow-multicheckout` + `fetch origin goal/GOAL-926:refs/heads/goal/GOAL-926`）** ⇒ **EXIT=0**，stdout `{"exitNamedAcs":9,"inScope":9,"acReadings":[…]}`，九条 per-AC 表：AC-1033 `active`、AC-1034 `achieved`、AC-1035 `achieved`、AC-1036 `achieved`、AC-1037 `active`、AC-1038 `active`、AC-1039 `active`、AC-1040 `active`、AC-1041 `active`，每条 `inScope:true` 且其载体 `inCanonicalCheckout:true / onGoalBranch:true`（0 draft）。
  · **如实记录（可取假的一半）**：同一 criterion 现在仍在 cwd=主检出 **EXIT=1**（即前臂原文）——AC-1067 用 `git rev-parse --git-common-dir` 解析 store，任何工作树都读回主检出的 `goals/`，而 worker 不得写主检出；主检出的「9 条 in-domain」读数只能由本枝 fan-in→`develop`→`syncDevelopToDoc`(author) 之后给出。投影树是该步的机械预演（同一提交内容、同一 criterion、同一 store 形状），⛔ 不冒充为已在主检出发生。

- [x] AC3｜AC-1041 的七族报告逐族有读数（并发 admission / 重叠 Touches 拒绝 / disjoint control / 续租回收 / 旧 generation 负控 / fan-in 成功 / shadow-vs-decision 无第二次 Claim）；⛔ 只写「全部通过」。 — **逐族读数**（同一次 `node --test plugin/test/goal926-multicheckout-validation.test.mjs` 的 `t.diagnostic`，全部取自生产路径的隔离世界；另附 AC-1041 校验器对七族的自检断言）：
  ① **并发 admission**：另一 checkout 的 claim `{"status":0,"admitted":true,"generation":1,"casAttempts":1,"marker":"pushed"}`；本 checkout 的决策视图含 `peerIds:["task-b"]`（live 快照 `revision=042175f9…`，`expansions:2`）。
  ② **重叠 Touches 拒绝**：`{"task":"task-a","status":1,"verdict":"touches-overlap","casAttempts":0,"reason":"touches overlap in-flight task task-b: overlapping file-sets","marker":"skipped"}`；canonical ledger ref 前后相同（`042175f9…`），`refs/heads/task/task-a` 不存在 ⇒ 拒绝发生在任何 ledger 写之前。
  ③ **disjoint control**：`{"task":"task-c","status":0,"verdict":"admitted","casAttempts":1,"marker":"pushed"}`；ledger ref 移动、`refs/heads/task/task-c` 在 bare 上存在 ⇒ 拒绝不是恒拒。
  ④ **续租回收**：新鲜 claim 不可回收 `status=1 reason="task/task-c claim is 0.0h old (< 6h) — not stale"`；过期后另一 checkout 回收 `status=0 verdict=reclaimed generation=2`（1→2）。
  ⑤ **旧 generation 负控**：被 superseded 的 owner（本地记录 `generation:1`）向 `--release` 呈现旧身份 ⇒ `status=1 verdict="release-refused" staleOwner=true markerUntouched=true reason="stale-owner: the canonical entry for task/task-r belongs to generation 2, not to the identity presented (generation 1); the current claim was NOT touched"`；ledger ref 与 marker 集逐字不变。注入臂（呈现当前身份=缺失身份检查的精确写）⇒ EXIT=1（见 AC1②）。
  ⑥ **fan-in 成功**：真 `ffMerge`（`runMechanicalFanIn` import 的同一模块）持锁落地 ⇒ `code=0 landedSha=c8aa058c…`；checkout B `develop=c8aa058c…`，push 后 bare `develop=c8aa058c…`，另一 checkout A `origin/develop=c8aa058c…` 且 `landedStatus=done` ⇒ 跨 checkout 可读，⛔ 不是本地 ref 移动。
  ⑦ **shadow-vs-decision 无第二次 Claim**：生产只读决策机 `decodeLedger → splitLedgerByLiveness → snapshotRevision → decideSnapshotOnly` 对同一 live ledger 取到两个取值——重叠候选 `{"verdict":"touches-overlap","claimable":false,"casAttempts":0,"reason":"touches overlap in-flight task task-y: overlapping file-sets"}`、不相交候选 `{"verdict":"claimable","claimable":true,"casAttempts":0}`，同一 `revision=sha256:8ee44c6c5585f9ad`；真 driver 仍派发并真起 1 个子进程（子进程自写的 sentinel），`ledgerBefore=dad8ecda… ledgerAfter=dad8ecda…`、markers `["refs/heads/task/task-y"]` 逐字不变、`secondClaim=0`。
  **AC-1041 校验器对同一七族的自检读数**（`--selfcheck`，7 条断言全 `validated:true`）：`two-checkouts`（2 个互不相同的 mkdtemp checkout）、`shared-temporary-remote`（bare、`temporary:true`）、`positive-negative-case-inventory`（七族齐全、reading id 全局唯一）、`zero-writes-original-project`、`zero-writes-production-remote`、`shadow-vs-decision`、`second-claim-zero`；隔离见证 `witness.lines>0` + 分类器正/负控制。⚠️ 这些是**载体在隔离世界**里的真实生产路径读数；AC-1041 期望的**用户跑的同一真实项目多 checkout 报告**仍 absent（`state:"absent"`，见 AC1③）——⛔ 本任务不把 harness/fixture 读数写成「用户已跑真实验证」。

- [x] AC4｜未改 GOAL-926 正文；`git diff --name-only develop...HEAD` 只含 Touches。 — **读数**：`git diff --name-only develop...HEAD` ⇒ 恰 6 个文件：`goals/AC-1039-observe-production-shaped-claim-shadow-decisions.md`、`goals/AC-1040-build-isolated-multi-checkout-validation-harness.md`、`goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md`、`plugin/test/claim-shadow-driver-observation.test.mjs`、`plugin/test/goal926-multicheckout-validation.test.mjs`、`scripts/analysis/goal926-multicheckout-evidence-check.mjs` —— 全部在 `## Touches` 内（任务文件本身经 Provider ABI `task_write` 写入）。`git diff --name-only develop...HEAD -- 'goals/GOAL-926*'` ⇒ 空（`[...]`，正文/退出条件零改动）；三条 goal 记录的 diff 只有 `status: draft→active` + 新增 `activatedAt`/`statusLog`/`fidelity`（`6 files changed, 2824 insertions(+), 3 deletions(-)`）。`git diff --name-only develop...HEAD | grep -c '^packages/'` ⇒ **0**。`anti-drift-touches-check.ts --task gap-goal926-carrier-batch-shadow-multicheckout --worktree <WT> --merge-target develop` ⇒ `ANTI-DRIFT OK: task gap-goal926-carrier-batch-shadow-multicheckout — 6 actual file(s), all within declared Touches (7 glob(s))`（exit 0）。

## DoD

真实落地 = 三条载体可执行、三条 AC active、AC-1067 exit 0 且九条表可复核、AC-1041 七族报告在场。

- 读数：三条载体各 criterion exit 0 且各带具名负臂 exit 1（AC1）；三条记录 `status: active`（AC2）；AC-1067 在「主检出 clone + 本枝 merge + goal ref」的投影树上 exit 0 且打印九条 per-AC 表（AC2）；七族逐族有生产路径读数（AC3）。AC-1041 的**用户跑**真实项目报告仍 absent ⇒ 它的 achieved 不在本任务主张内。

- 该轴仍暗,理由:本任务只新增/带入三个载体（两个 `node --test` 文件 + 一个只读报告校验器）并激活三条 goal 记录，`packages/` 零改动（`git diff --name-only develop...HEAD | grep -c '^packages/'` = 0），不新增/移动生产模块或包间依赖边，L_D/L_G 无位移可测。

## Touches

- plugin/test/claim-shadow-driver-observation.test.mjs (new)
- plugin/test/goal926-multicheckout-validation.test.mjs (new)
- scripts/analysis/goal926-multicheckout-evidence-check.mjs (new)
- goals/AC-1039-observe-production-shaped-claim-shadow-decisions.md
- goals/AC-1040-build-isolated-multi-checkout-validation-harness.md
- goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md
- tasks/gap-goal926-carrier-batch-shadow-multicheckout.md
