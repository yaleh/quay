---
id: gap-meta-declaresrecordtimeoutms
title: Bring the spawning-criterion deadline guard into the tree that judges
  AC-1114, and declare that record's timeoutMs
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1114
---
## Finding
AC-1064 (achieved, GOAL-927) has failed for 20 consecutive rounds on one clause — GOAL-927 ACs whose criterion spawns a child but declare no record timeoutMs: AC-1114 — because the guard that would refuse such a record (assertSpawningCriterionDeclaresDeadline with declaresRecordTimeoutMs/spawningTokensOf in packages/quay/src/core/goal-store-types.ts, plus its witness packages/quay/test/goal-store-timeout-budget-guard.test.mjs) exists ONLY on branch goal/GOAL-927 and is absent from develop and from this checkout, while three tasks that built it are done and AC-1114's record was never amended. Six done tasks own pieces of this problem; the missing move is landing the guard where the criteria are judged plus declaring the record's deadline. AC-1087 is red on the same family via AC-1036 in GOAL-926, so fix the predicate once, in the shared store, not per record.

本轮读数（divergences.AC-1114.handler）= `{"kind":"none","state":"absent"}`，采于 2026-12-31T06:03:57Z，由 meta-driver 机械采集。
涉及机制关键词：`declaresRecordTimeoutMs`（立案前已搜既有任务，无人认领）。

## 执行轮读数（2026-12-31，worker 轮）

**已实现**（本分支提交 `abfa535a4 goals: AC-1114 field:timeoutMs by cli:1611471`）：经 store 写面给该记录补期限 —— `node --experimental-strip-types packages/quay/bin/quay.ts goal write AC-1114 --timeout-ms 120000 --root <worktree>`，读回 `goal get AC-1114 --json --store` ⇒ `{"status":"achieved","timeoutMs":120000}`。取值依据：AC-1114 判据在本机实测 `durationMs=295.79`（`goal gate AC-1114`），120000 留两个数量级余量；该值与守卫拒绝语里给出的补救值同源，⛔ 不取 60000 默认值。写面自身即守卫面——这条写之所以能过，是因为它同时声明了期限。

**臂一（witness）绿**：`node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs` ⇒ `pass 15 / fail 0`（develop 合并后复跑仍 15/15）；同一文件在判据树 `/home/yale/work/quay-worktrees/goal-GOAL-927` 也是 15/15。覆盖拒绝臂（spawning 且无声明 ⇒ 拒、盘上字节不变）、放行臂（同写带 `--timeout-ms` ⇒ 写入）、既有违规记录 status-only 写仍可、env 档、GOAL 记录不受管。

**臂二在本树结构性不可达 —— 这是本轮的结论，不是「没跑成」**（证据逐条）：
1. 判据 cwd 由 `resolveCriterionRoot`（`packages/quay/src/core/goal-store-criterion-address.ts`）对 `branch: true` 的 GOAL-927 派生为**固定**路径；`--root` 只决定 `mainRoot`，不改变判据 cwd。实测 `goal gate AC-1064 --root "$PWD"` 的 payload：`evaluationRoot=/data/home/yale/work/quay-worktrees/goal-GOAL-927`、`treeSha=4a03d9ed9c16b7e2e38c1a5eb1de92ff5c491d55`（实测 = `git rev-parse goal/GOAL-927^{tree}`），`verdict=fail`，reason 逐字点名 `AC-1114`。
2. 该 cwd 的 `goals/` 是 `goal/GOAL-927` **分支 tip** 的内容。对照实验：先在本 worktree 给记录加 `timeoutMs`，再跑同一命令 ⇒ 仍逐字点名 `AC-1114`（我的改动对判据不可见）。
3. 记录只能经落地进入该分支：`plugin/scripts/dispatch-worktree-setup.sh` 显式拒绝对非 `task/<id>` 分支 provisioning —— 逐字「worktree branch 'goal/GOAL-927' is not task/<id> — refusing to provision (a non-task branch would land commits on goal/GOAL-927 bypassing fan-in)」，本轮实测被拒（临时 worktree 已删除）。
4. 机械 fan-in 的 `ac-gate`（`plugin/scripts/worker-fan-in.ts:6338`）在 `ff`（同文件 `:6417`）**之前**；而判据 worktree 由 goal-driver 每轮 `syncGoalCriterionWorktrees`（`goal-driver.ts:5727`）刷新 ⇒ 落地到刷新之间判据只读到 stale（exit 3）。

⇒ 臂二测的是「落地之后的事实」，而落地要求它先通过：先后顺序闭环。⛔ 不是实现缺陷，也⛔ 不是再跑一次能解决的。

**可达性干跑（硬规则 2 的另一半）**：把本分支 `goals/` 拷到临时目录，逐字取出 store 里 AC-1064 的 criterion 跑 ⇒ `{"checked":13,"missing":0}` exit 0；对未改的 `goals/` 跑同一条谓词 ⇒ exit 1 且逐字点名 `AC-1114`。⇒ 谓词与目标态都对得上，只差「落地这一跳」。

### 建议（over-anchor 需 adjudicator/人做，执行轮⛔不自行放宽判据）

把臂二重挂为「落地分支上的记录副本 + 对该副本跑 store 里同一条谓词」两条并列，落地后原字面命令自然转绿（可留作落地后续跑的观察项）：
- `git show <本分支>:goals/AC-1114-a-gap-…md | grep -q '^timeoutMs: [1-9][0-9]*$'`；
- 把该副本的 `goals/` 拷出、逐字跑 AC-1064 的 criterion，要求 `{"missing":0}` 且 exit 0。

### 暗轴

该轴仍暗,理由：本任务只经 goal store 写面为一条 goal 记录补 `timeoutMs` 声明，不触碰 `packages/` 的依赖结构、模块边界或重复抽象，L_D/L_G 轴对此类记录声明没有信号。

## AC（draft）
- [ ] `bash -c 'set -u; node --test packages/quay/test/goal-store-timeout-budget-guard.test.mjs || { echo UNMET: the deadline witness is absent from this tree or red, so the write face does not refuse a spawning criterion that declares no timeoutMs; exit 1; }; node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1064 --root "$PWD"; rc=$?; if [ "$rc" -ne 0 ]; then echo UNMET: the AC-1064 detector still exits $rc, so the record it names still declares no timeoutMs; fi; exit "$rc"'` ⇒ The ported witness is green in this tree (the write face really refuses a spawning criterion with no declared timeoutMs, and its below-deadline arm still writes), and the store's own AC-1064 criterion exits 0 with missing:0 — i.e. AC-1114's record now declares a positive integer timeoutMs.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/goal-store-types.ts`
- `packages/quay/src/core/goal-store.ts`
- `packages/quay/test/goal-store-timeout-budget-guard.test.mjs`
- `goals/AC-1114-a-gap-the-goal-driver-reads-as-spawn-eligible-must-either-ge.md`
- `tasks/gap-meta-declaresrecordtimeoutms.md`

## Blocker

**2026-12-31T07:08:16.742Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/3，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：38bf7a61-fa9b-42f5-8029-ad62cb24c528
