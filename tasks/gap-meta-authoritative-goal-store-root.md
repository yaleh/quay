---
id: gap-meta-authoritative-goal-store-root
title: Make AC-1043's red/green fixture a resolvable goal store so its red arm
  can return 1 instead of not-evaluated
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1043
---
## Finding
AC-1043 runs AC-1042's criterion in a bare mkdtemp dir; that criterion now resolves the authoritative goal store via git (worktree list --porcelain), finds no main worktree from /tmp, exits 3, so the 'red arm must be 1' assertion is unsatisfiable and 8 rounds of 'land the goal-branch copy' recommendations changed nothing.

本轮读数（divergences.1.repeatCount）= `8`，采于 2026-12-21T22:25:25Z，由 meta-driver 机械采集。
涉及机制关键词：`authoritative goal store root`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node -e "const cp=require('child_process');let crit;try{crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-1043','--json','--root',process.cwd()],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).criterion}catch(e){console.error('NOT-EVALUATED: AC-1043 unreadable: '+e.message);process.exit(3)}if(typeof crit!=='string'||crit.trim()===''){console.error('NOT-EVALUATED: AC-1043 carries no criterion');process.exit(3)}const r=cp.spawnSync('bash',['-c',crit],{encoding:'utf8',maxBuffer:67108864});if(r.status!==0){console.error('AC-1043 criterion still does not pass (exit '+r.status+'): '+String(r.stderr||'').slice(0,400));process.exit(1)}console.log(JSON.stringify({gate:'AC-1043',pass:true}))"` ⇒ Exit 0 only when AC-1043's own gate passes end to end — each arm is a real git repo whose goals/ is the authoritative store, the shipped AC-1042 criterion text is still the thing measured, and the arms read red=1 / green=0; it fails while either arm still comes back not-evaluated.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
- 该轴仍暗,理由: 本任务只改一条 goal 记录（AC-1043）的 criterion/expect 文本，未新增/删除任何生产模块或 import 边，L_D/L_G 不因它移动，也无从由它测量。

## Evidence

病灶确认（本回合实测，逐字）：AC-1043 的 criterion 此前只存在于 `goal/GOAL-926`（提交 `3003458e9`，兄弟任务 `gap-ac1043-red-arm-fixture-not-canonical-store` 的产出），而**权威 goal store = 主检出**（`git rev-parse --git-common-dir` 的 dirname；meta-driver 的 `dataRoot`）。`goal show AC-1043 --root /data/home/yale/work/quay` 改前 `git init`=false，`--root /data/home/yale/work/quay-worktrees/goal-GOAL-926` =true ⇒ 生产读到的仍是坏记录，`.quay/meta-driver-readings.json` 的 `divergences` 因此连续 8 轮报 `red arm … exit 3 instead of 1`。所以「land the goal-branch copy」落空不是推荐写错，而是**记录从未进入权威 store**。

修的是既有机制（⛔ 无新机制）：把已 ship 的 AC-1043 criterion/expect 经 **goal ABI（`goal_write`，goal store 自己的 commit-after-write）** 写进权威 store。记录提交 `be0604103 goals: AC-1043 field:criterion,expect by cli:140577`；`origin`/`title`/`status` 未动（patch 语义）。三棵树（主检出 / `goal-GOAL-926` / 本任务 worktree）的 `criterion`（2507 字符）与 `expect`（783 字符）逐字节相同（`diff` 三对全空）。

- AC（本任务判据，cwd = 本任务 worktree）：exit **0**，stdout `{"gate":"AC-1043","pass":true}`。
- **生产路径实测**：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1043 --json --root /data/home/yale/work/quay --dry-run` ⇒ `verdict: "pass"`、`reason: "acceptance passed (exit 0)"`、`payload.evaluationRoot = /data/home/yale/work/quay-worktrees/goal-GOAL-926`、`payload.treeSha = 61f4081d7bcca78ae9a0a9899e7cb55463cfaa2e`（`dryRun:true`，⛔ 未追加 ledger 事件）。生产形状（criterion 取自权威 store、cwd = 真实评价根）独立重跑同一段文本 ⇒ exit **0**、`{"redArm":1,"greenArm":0}`。
- 过渡兼容（兄弟任务的 AC-1042 新文本若先落地也不失效）：把 `goals/AC-1042`（`worktree list --porcelain` 版）放进一个 `git init` 的模拟 store（`/tmp/ac1043probe2/evidence/canon-sim`，含 `.quay/config.yml`），以该 cwd 跑同一段 AC-1043 criterion ⇒ exit **0**、`{"redArm":1,"greenArm":0}`。
- 判据能取假（DoD 第 1 条）：在**同一个**模拟 store 上，把夹具的 `git init` 去掉（夹具不再是可解析的 store）⇒ exit **1**，并逐字报 `red arm … returned exit 3 instead of 1 … NOT-EVALUATED: authoritative goal store root unresolvable (git worktree list --porcelain named no main worktree from cwd /tmp/ac1043-arm-…)`。
- 前后对照（DoD 第 1 条的另一半）：改前的 AC-1043 criterion（`git show be0604103^:goals/AC-1043-…md` 的前置记录，仓内自有 frontmatter 解析器取出原文）在生产形状下 exit **1**，报错与任务 Finding 及 meta 读数逐字一致 ⇒ 变绿来自这次改动，不是环境巧合。
- 收尾门：`registry-bare-filename-scan.ts --check` ⇒ PASS（exit 0）；`bash scripts/test.sh --for-task gap-meta-authoritative-goal-store-root --allow-thin` ⇒ exit **0**（32 tests pass；worktree 内先 `build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist` 解除 `PREBUILT_DIST_MISSING`）；`anti-drift-touches-check.ts --merge-target goal/GOAL-926` ⇒ `ANTI-DRIFT OK … 0 actual file(s)`（本任务自身提交为零文件 diff —— 交付面是 goal ABI 与 task ABI 的写，已在 develop 上）；scoped-gate cache 已写（developSha `59faeacbfb0926f713d59736f953a118b8a95e90`）。`develop` 已合入本分支（39 提交；唯一冲突 `tasks/gap-goal926-attempt-identity-propagation.md` 的陈旧 Blocker 段按 develop 语义消解）。

## Touches
- `goals/AC-1043-ac-1042-s-active-goal-enforceability-rule-must-have-a-measur.md`
- `tasks/gap-meta-authoritative-goal-store-root.md`