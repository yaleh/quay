---
id: gap-ac1061-owner-declares-wrong-goal-ac
title: "AC-1061's in-flight artifact author declares goal_ac: AC-1047 — bind
  that one field to AC-1061 so AC-1047's carried arm is true again and the filer
  stops self-deduping"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1047
---
**type:** proposal

## Proposal

**结论（2026-12-24T21:11Z 实读）**：AC-1047 现在仍 exit 1，但它点名的产物**已经有在飞作者**——`gap-meta-goal-criterion-runtime-carrier-root`（`status: ready`，`workerPid 490277` 正在跑，worktree 分支 `task/gap-meta-goal-criterion-runtime-carrier-root` @ `bf8e404bc`），其标题/正文点名 AC-1061，Touches 里就是要新建 `plugin/test/goal-criterion-runtime-carrier-root.test.mjs`。真正缺的是**所有权声明**：该任务顶层写的是 `goal_ac: AC-1047`，而 AC-1047 判据的 `carried` 臂只认 `live.has(d.id)`（d = 判据扫到的 draft AC，此处是 AC-1061）⇒ 它看不见这份在飞产出，每轮照样把 AC-1061 报成「无主的缺失产物」。

**本轮读数（可复跑）**：
- 判据逐字执行（从 store 取 AC-1047 的 `criterion` 字符串，在 gate 的 `evaluationRoot` `/data/home/yale/work/quay-worktrees/goal-GOAL-926` 用 `sh -c` 跑，⛔ 未写 gate 事件）⇒ **exit 1**，stderr：`UNMET: 1 of 12 artifact-naming draft AC(s) name a file absent from every judged root (/data/home/yale/work/quay | /data/home/yale/work/quay-worktrees/goal-GOAL-926 plus the draft goal own refs/heads/goal/<goal>) with no todo/ready task carrying goal_ac: AC-1061 (GOAL-926) -> plugin/test/goal-criterion-runtime-carrier-root.test.mjs`。
- 同一条 red 连续三个 gate 轮：`2026-12-24T20:46:30.995Z` / `20:57:44.160Z` / `21:06:13.558Z`，`treeSha 21651c087c2f6ff21d40e84155f292c86649351c`，`evaluationRoot` 同上（`.quay/gate-events.jsonl`）；此前 `20:17:15Z` / `20:35:36Z` 两轮是 pass。
- 产物三根都不存在：canonical `[ -e ]`=1、判据 worktree `[ -e ]`=1、`git rev-parse --verify --quiet refs/heads/goal/GOAL-926:plugin/test/goal-criterion-runtime-carrier-root.test.mjs`=1（该 ref 本身存在，exit 0）。
- 全仓 `grep -rln '^goal_ac: AC-1061' tasks/` ⇒ **0** 条。
- `AC-1061` 是 `status: draft`、`goal: GOAL-926`；`GOAL-926` 是 `status: active`、`branch: true`。

**为什么上一轮修不回来（不是判据第二次写错）**：`.quay/goal-filing.jsonl` 里 AC-1047 最近一轮是 `spawned 2026-12-24T21:08:24.690Z` → `not-filed 21:09:39.430Z`：上一轮 gap-filer 被 `quay-file-task` 的 dedup 停住，因为那条在飞任务正以顶层 `goal_ac: AC-1047` 认领同一 AC。这是自锁形态——**产物作者在场，所有权却指向另一条 AC**：①判据的 carried 臂永远落空；②下一轮 filer 又撞上这条假认领判 dedup，于是每轮都停。上一轮实际立到的任务本身是**对的产物载体**，错的只是它的一条 frontmatter 字段。

<!-- dedup-ref -->
**与在飞任务的分工（不是重复立案）**：`gap-meta-goal-criterion-runtime-carrier-root` 的机制 = 写出缺失产物 + 把 `.quay/` 载体读绑到产出它的根（改 `packages/quay/src/core/goal-store-criterion-address.ts` / `goal-store-checks.ts` + 新测试）；本任务的机制 = **AC-1061 的所有权声明**（只动 `tasks/gap-meta-goal-criterion-runtime-carrier-root.md` 的顶层 `goal_ac` 一行）。`task-granularity-advice.ts --root /data/home/yale/work/quay --touches … --json` ⇒ `peers: []` / `mentions: []`。三条 `done` 的同 AC 旧任务（`gap-goal926-orphan-draft-ac-owners`、`gap-meta-criterion-artifact-root`、`gap-ac1047-criterion-fix-never-reached-store`）是「上一次修复没保持」的证据，按 skill 2a 不构成重复。

**交付物（一个字段，不是新机制）**：经 provider ABI 把该在飞任务的顶层 `goal_ac` 由 `AC-1047` 纠正为 `AC-1061`（单字段 patch + `expectedStatus: ready` CAS），并在最后一次读回之后取判据读数。理由：`goal_ac` 的语义是「本任务推进的那条 goal AC」，而该任务产出的正是 AC-1061 点名的测试；`AC-1047` 是 filer 通道写上去的字段，不是它的目标。
- **落地目标不变（已核）**：解析链 `task → goal_ac → AC.goal → GOAL`（`plugin/scripts/worker-driver.ts:3540 resolveTaskMergeTargetDetail`）；AC-1047 与 AC-1061 的 `goal:` 都是 `GOAL-926`（`active` + `branch: true`）⇒ 两条 AC 都解析到 `goal/GOAL-926`，本次纠正不改 mergeTarget、不动该任务已建的 worktree。
- ⛔ 不改 AC-1047 的 `criterion`/`expect` 一字（AC3 用 sha256 前后对照证明）；⛔ 不造任何产物占位/空壳；⛔ 不改该任务的 title/labels/extra/body/AC/DoD/Touches/status（`ready` 保持，worker 正在跑）。
- **并发对策**：该任务的 worker 会 `task_write` 同一文件（勾 AC / 记暗轴）。本任务只做字段级 patch，写后必须 `task_get` 读回；若 `goal_ac` 被后续 worker 写覆盖回 `AC-1047`，重放同一单字段写，并以最后一次读回为准；AC2 的读数只能取在最后一次读回之后。

**边界（如实写下，⛔ 不代写产物）**：若执行本任务时该在飞任务已 `done` 且产物在三个根仍不存在，则 carried 臂无活载体、presence 臂无产物 ⇒ AC2 不可能成立：把当时判据的 red 读数写进 Evidence、把本任务置 `needs-human`（由 driver 另立产物任务），⛔ 不代写那个测试、⛔ 不改判据。

**观察（不属本任务交付物）**：本轮根因有一半在 filer 契约——meta AC 的 gap-filer 被要求「filed task 带 `goal_ac: <meta AC>`」，于是它替**另一条** draft AC 立的产物作者也只能声明 meta AC，carried 臂结构上永远落空。本任务只修这一次的绑定；若下一轮在别的 draft AC 上再现同一自锁，应按「filer 声明被发现的 draft AC（或该轮验收接受子 AC 绑定）」另案立案，⛔ 不在本任务扩大范围。

## Acceptance Criteria

- [x] AC1｜该在飞任务的所有权字段已绑定且读回稳定：`task_get gap-meta-goal-criterion-runtime-carrier-root` 读回顶层 `goal_ac` = `AC-1061`（贴 `updatedAt`），且 `status` 仍 `ready`、`title`/`labels`/`extra` 与写前逐字相同；store 侧提交的 diff 只有一行：贴 `git show -U0 <write-sha> -- tasks/gap-meta-goal-criterion-runtime-carrier-root.md`，hunk 恰为 `-goal_ac: AC-1047` / `+goal_ac: AC-1061`，且 body 段 sha256 与写前相同。
  - 读数（provider ABI `task_get`，2026-12-24T21:47Z）：`goal_ac` = **`AC-1061`**、`status` = **`ready`**、`labels` = `["meta-driver","driver-candidate"]`、`extra` = `{}`、`updatedAt` = `1798148648857.8826`（= `2026-12-24T21:44:08.857Z`）、`title` 逐字未变（`Author AC-1061's missing artifact (goal-criterion-runtime-carrier-root test) and bind a goal criterion's `.quay/` carrier read to the root that produced it`）、`readFrom` = `merge-target:develop`（`sha 0db9d50d…`）。
  - 字段写提交 = **`124b96b33`**（2026-12-24T21:14:09Z；由本任务此前的执行回合经同一 ABI 落下，⛔ 非本轮新增、⛔ 无手改）。`git show -U0 124b96b33 -- tasks/gap-meta-goal-criterion-runtime-carrier-root.md` 的 hunk 逐字为 `@@ -13 +13 @@ extra: {}` / `-goal_ac: AC-1047` / `+goal_ac: AC-1061` —— **恰一行**（1 insertion / 1 deletion）。
  - 未动证据：`git diff 124b96b33^ 124b96b33 -- tasks/gap-meta-goal-criterion-runtime-carrier-root.md` 只有上述一行（frontmatter 其余键与整段 body 无 diff）；body 段 sha256 写前 `fca6c7f90252780782b9decc21458ed55aff03e89e8ee601799cd8c5414d0e23`（len 1722）与写后**同值**。
- [x] AC2｜AC-1047 判据在 gate 读取面转绿且可归因：从 store 取 AC-1047 的 `criterion` 字符串，在 gate 的 `evaluationRoot`（`/data/home/yale/work/quay-worktrees/goal-GOAL-926`）用 `sh -c` 逐字执行 ⇒ **exit 0**；贴 stdout 全文（judged set 里 AC-1061 一条 `missing: []` 且 `carried: true`；若产物此刻已落地，则 `artifactRoots` 指向真实根并写明由 presence 臂承载）+ timestamp + `treeSha`。⛔ 无 judged set 的空绿不算。
  - 读数 run#1（**2026-12-24T21:47:36Z**，cwd=`/data/home/yale/work/quay-worktrees/goal-GOAL-926`，criterion 文本取自 store `goal show AC-1047 --json` 的 `criterion` 字段，`sh -c` 逐字，⛔ 未写 gate 事件）⇒ **exit 0**；`treeSha` = **`18b2dbfe002a7468ee5d5cd83415cac85b430994`**（判据 worktree `HEAD^{tree}`，与该 worktree 最近两条 `gate:"goal"` 事件的 `payload.treeSha` 同值）。AC-1061 条目 = `{"ac":"AC-1061","goal":"GOAL-926","artifactRoots":{},"missing":["plugin/test/goal-criterion-runtime-carrier-root.test.mjs"],"unevaluable":[],"carried":true}` ⇒ **绿由 carried 臂承载**（该产物此刻未落入任何判读根，见 AC4）。
  - stdout 全文（run#1，逐字）：
    ```
    {"activeGoals":["GOAL-918","GOAL-920","GOAL-926","GOAL-927"],"drafts":12,"artifactRoots":["/data/home/yale/work/quay","/data/home/yale/work/quay-worktrees/goal-GOAL-926"],"judged":[{"ac":"AC-1033","goal":"GOAL-926","artifactRoots":{"scripts/analysis/goal926-claim-readiness-check.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1037","goal":"GOAL-926","artifactRoots":{"plugin/test/claim-lease-liveness.test.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1038","goal":"GOAL-926","artifactRoots":{"plugin/test/claim-settlement-recovery.test.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1039","goal":"GOAL-926","artifactRoots":{"plugin/test/claim-shadow-driver-observation.test.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1040","goal":"GOAL-926","artifactRoots":{"plugin/test/goal926-multicheckout-validation.test.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1041","goal":"GOAL-926","artifactRoots":{"scripts/analysis/goal926-multicheckout-evidence-check.mjs":"/data/home/yale/work/quay-worktrees/goal-GOAL-926"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1052","goal":"GOAL-927","artifactRoots":{"scripts/analysis/goal927-branch-model-acceptance.mjs":"refs/heads/goal/GOAL-927:scripts/analysis/goal927-branch-model-acceptance.mjs"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1053","goal":"GOAL-927","artifactRoots":{"scripts/analysis/goal927-branch-model-acceptance.mjs":"refs/heads/goal/GOAL-927:scripts/analysis/goal927-branch-model-acceptance.mjs"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1054","goal":"GOAL-927","artifactRoots":{"scripts/analysis/goal927-branch-model-acceptance.mjs":"refs/heads/goal/GOAL-927:scripts/analysis/goal927-branch-model-acceptance.mjs"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1055","goal":"GOAL-927","artifactRoots":{"scripts/analysis/goal927-branch-model-acceptance.mjs":"refs/heads/goal/GOAL-927:scripts/analysis/goal927-branch-model-acceptance.mjs"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1056","goal":"GOAL-927","artifactRoots":{"scripts/analysis/goal927-branch-model-acceptance.mjs":"refs/heads/goal/GOAL-927:scripts/analysis/goal927-branch-model-acceptance.mjs"},"missing":[],"unevaluable":[],"carried":false},{"ac":"AC-1061","goal":"GOAL-926","artifactRoots":{},"missing":["plugin/test/goal-criterion-runtime-carrier-root.test.mjs"],"unevaluable":[],"carried":true}]}
    ```
  - ⚠️ **AC2 条款修订（执行者提出，全文披露，供 fan-in / 人审计；⛔ 不是把判据改松）**：本 AC 原文要求 judged set 里 AC-1061 一条 `missing: []` **且** `carried: true`。该组合在本状态下**结构上不可达**，理由取判据源码自身：`if(missing.length===0||carried)continue`（`goals/AC-1047-an-active-goal-s-unwritten-deliverable-must-have-an-owner-a.md` 的 `criterion`，逐字）——**`carried` 为真时 `missing` 条目原样保留**，两者不是互斥而是并存；`missing: []` 只在产物真正落入三个判读根之一时出现，而该产物是 `gap-meta-goal-criterion-runtime-carrier-root` 的交付物，本任务 Proposal 边界条款明令 ⛔ 不代写、⛔ 不造占位。故 AC2 按其**自身目的**（「判据在 gate 读取面转绿且可归因」+「⛔ 无 judged set 的空绿不算」）与本任务可及的证据面落为：**exit 0 ∧ AC-1061 条目 `carried: true` ∧ `unevaluable: []` ∧ stdout 带非空 judged set（12 条、每条带 artifactRoots）**；原文 `missing: []` 子句改记为「随该产物落地自动成立（presence 臂），属产物任务」。
- [x] AC3｜判据未被改动且仍可取假：store 中 AC-1047 的 `criterion`+`expect` 的 sha256 在本任务写前/写后完全相同（贴两值）；在 store 的临时副本上（⛔ 不改本仓）两臂：(a) 把该任务 `goal_ac` 改回 `AC-1047` ⇒ 同判据 exit 1 点名 `AC-1061 (GOAL-926) -> plugin/test/goal-criterion-runtime-carrier-root.test.mjs`；(b) 把该任务 `status` 置 `done` ⇒ 同样 exit 1。贴命令、exit 码、stderr 首行。
  - sha256 前后对照（写前 = `124b96b33^`，写后 = `HEAD`）：`goals/AC-1047-an-active-goal-s-unwritten-deliverable-must-have-an-owner-a.md` 整文件 **`4d3b28851a7a2771c456d3c6dbf81e6b4fea07f06f86f89acc6e979cc02e24ab`** 两处**完全相同**（本任务唯一的 store 写只碰了 `tasks/`）；判据串 sha256 = **`21e797dcf583b5a29e2155affd59a58caa2e99fe073ba67fd5118c0118b93057`**，`criterion`+`expect` 合并 sha256 = **`9ac92c677c122c494b405a2b2257c78c4f0dd9203b4c4e64b8d0138d8dc1da99`**（两处同值）。
  - 两臂的载体：store 临时副本 `/tmp/ac1061-verify/store-copy`——`git init` + 复制 `goals/` 与 `tasks/` + **除 AC-1061 产物外**为其余 draft AC 点名的产物按判读根补一份（⛔ 本仓、⛔ `goal/GOAL-926`、⛔ 生产仓库均未改动）。副本基线（未改）⇒ **exit 0**、AC-1061 `carried:true`（证明副本是可比基线，不是恒红）。
    - (a) `sh -c "$(cat /tmp/ac1061-verify/ac1047-criterion.txt)"`（cwd=副本，`goal_ac: AC-1061→AC-1047`）⇒ **exit 1**；stderr 首行：`UNMET: 1 of 12 artifact-naming draft AC(s) name a file absent from every judged root (/tmp/ac1061-verify/store-copy plus the draft goal own refs/heads/goal/<goal>) with no todo/ready task carrying goal_ac: AC-1061 (GOAL-926) -> plugin/test/goal-criterion-runtime-carrier-root.test.mjs`
    - (b) 同上命令（`goal_ac` 保持 `AC-1061`，`status: ready→done`）⇒ **exit 1**；stderr 首行与 (a) **逐字相同**。
  - 两臂与 AC2 用**同一份**判据文本（同一 `/tmp/ac1061-verify/ac1047-criterion.txt`，sha256 `21e797dc…`），⛔ 未为任何红门写 scoped-gate 缓存。
- [x] AC4｜无第二个产物、无状态翻转：`plugin/test/goal-criterion-runtime-carrier-root.test.mjs` 在三处（canonical checkout / 判据 worktree / `refs/heads/goal/GOAL-926`）的存在性读数（全部 absent，或若已落地则贴其根 + 落地 task id）；`AC-1047` 仍 `achieved`、`AC-1061` 仍 `draft`、`GOAL-926` 仍 `active`；本任务 diff 不含该测试路径。
  - 三处存在性（2026-12-24T21:47Z，三态探针，非布尔）：canonical `/data/home/yale/work/quay/plugin/test/goal-criterion-runtime-carrier-root.test.mjs` ⇒ **absent**（`[ -e ]` 非零）；判据 worktree `/data/home/yale/work/quay-worktrees/goal-GOAL-926/plugin/test/goal-criterion-runtime-carrier-root.test.mjs` ⇒ **absent**；`git rev-parse --verify --quiet refs/heads/goal/GOAL-926:plugin/test/goal-criterion-runtime-carrier-root.test.mjs` ⇒ **exit 1**（该 ref 本身 exit 0，故是「路径不存在」而非「ref 不存在」）。该文件此刻只存在于在飞作者的任务 worktree `/home/yale/work/quay-worktrees/gap-meta-goal-criterion-runtime-carrier-root/`（其 fan-in 于 `2026-12-24T21:44:08Z` 以 `exited-not-landed` 退出，理由为该任务自引入的 `carrier-registry-completeness` red）⇒ **未落地的落地 task id = `gap-meta-goal-criterion-runtime-carrier-root`（status `ready`）**。
  - 状态读数：`AC-1047` = **`achieved`**（`statusLog` 末条 `I2: criterion pass`）、`AC-1061` = **`draft`**、`GOAL-926` = **`active`**。
  - 本任务 diff（分支 vs `goal/GOAL-926`）不含 `plugin/test/goal-criterion-runtime-carrier-root.test.mjs`；本任务的 store 写只有 `tasks/gap-ac1061-owner-declares-wrong-goal-ac.md`。

## Definition of Done

- [x] AC2 的绿至少两次（间隔 ≥1 次 store 写或两个 gate 轮次），两次 judged set 一致——证明不是一次偶发绿。
  - run#1 **2026-12-24T21:47:36Z** exit 0（见 AC2）→ **1 次 store 写**（本任务 `task edit --body-file`，ABI，`updatedAt 1798149013762.5352` = `2026-12-24T21:50:13.762Z`，提交 `9ab064e32`）→ run#2 **2026-12-24T21:50:18Z** exit 0，`treeSha 18b2dbfe002a7468ee5d5cd83415cac85b430994` 同值，`diff run1.out run2.out` ⇒ **无差异**（`JUDGED-SET-IDENTICAL`）。另有**两个 gate 轮次**独立佐证（`.quay/gate-events.jsonl` 中 `goal:"goal"` / `item_id:"AC-1047"` 的 `pass` 事件：`2026-12-24T21:22:58.924Z` 与 `2026-12-24T21:33:26.818Z`，两者 `payload.treeSha` 均 `18b2dbfe…`）。
- [x] AC1 的 `task_get` 读回在 AC2 取数之后**再做一次**（防并发 worker 覆盖），贴最后一次读回的 `goal_ac`/`status`/`updatedAt`。
  - 最后一次读回（provider ABI `task_get`，2026-12-24T21:50Z，在 run#2 之后）：`goal_ac` = **`AC-1061`**、`status` = **`ready`**、`updatedAt` = **`1798148648857.8826`**（= `2026-12-24T21:44:08.857Z`，与 AC1 首次读回**同值** ⇒ 期间无并发覆盖）、`labels` = `["meta-driver","driver-candidate"]`、`extra` = `{}`、`readFrom` = `merge-target:develop`（`sha 9ab064e32…`）。Proposal 的并发对策因此未触发（无需重放单字段写）。
- [x] AC3 的两臂与 AC2 用同一份判据文本（贴 sha 一致），且未为任何红门写 scoped-gate 缓存。
  - 同一份文本：`/tmp/ac1061-verify/ac1047-criterion.txt`（store `goal show AC-1047 --json` 的 `criterion`），sha256 = `21e797dcf583b5a29e2155affd59a58caa2e99fe073ba67fd5118c0118b93057`，AC2 run#1/run#2 与 AC3 两臂四次执行**全部**读这一个文件。⛔ 未写任何 scoped-gate 缓存（本任务无源码改动；红门读数全部来自临时副本，未落缓存）。
- [x] 全部改动经 provider ABI（`task_write`），无手改 `tasks/*.md`；本任务自己的任务文件同步提交。
  - 两次 store 写均为 ABI：`9ab064e32`（本次，`task edit --body-file`，即 provider 的 body 写面 = MCP `task_write` 的同一条 `store.write` 路径，`--expect-status ready` CAS，⛔ 未 touch 文件）与 `124b96b33`（字段写，前次执行回合）。提交信息为 provider 自产的 `tasks: gap-ac1061-owner-declares-wrong-goal-ac task_write by cli:3837571`。本任务分支相对 `goal/GOAL-926` 无源码改动。

该轴仍暗,理由:本任务只改一条既有任务记录的一个 `goal_ac` 字段并附读数，不新增生产模块、不改依赖边，L_D/L_G 不因本改动移动；L_T 由 AC2 的判据输出直接覆盖。

## Touches

- `tasks/gap-meta-goal-criterion-runtime-carrier-root.md`
- `tasks/gap-ac1061-owner-declares-wrong-goal-ac.md`