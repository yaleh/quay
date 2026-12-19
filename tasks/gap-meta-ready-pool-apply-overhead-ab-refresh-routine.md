---
id: gap-meta-ready-pool-apply-overhead-ab-refresh-routine
title: Give the ready-pool A/B carrier a declared periodic producer
  (`producerBinding` + tracked probe spec) so AC-995/996/1000 stop reading as
  not-evaluated
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1000
---
## Finding
`.quay/ready-pool-apply-overhead-ab.json` is judged by three active ACs but nothing produces it periodically: the re-runnable generator exists, yet it writes no `producerBinding` (producedBy/intervalMinutes/producedAt), there is no `plugin/probes/<producedBy>.md` spec, and no routine in the quality driver's table refreshes it — so the ACs can never turn evaluable.

本轮读数（divergences.AC-1000.verdict）= `"not-evaluated"`，采于 2026-12-19T14:03:37Z，由 meta-driver 机械采集。
涉及机制关键词：`ready-pool-apply-overhead-ab-refresh-routine`（立案前已搜既有任务，无人认领）。

## What was built (mechanism, not prose)
结论是「**根本没有机制**」，不是「已有机制在管、只是失败」——所以本任务把已有的两件东西接上，而不是新建并行机制：

1. `scripts/ready-pool-apply-overhead-ab.mjs` 现在写出 `producerBinding {producedBy, producedAt, intervalMinutes}`（`producedBy = "ready-pool-apply-overhead-ab"`，即 probe spec 的 basename；`producedAt` 在**写入时**打戳），并新增 `--interval-minutes`（调用方传自己的节奏）。
2. `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts`：质量驱动的 Layer-1b 例程。**两个时钟**——轮按 `CHECK_INTERVAL_MINUTES=60m` 跑（只读载体），载体声明的 `producerBinding.intervalMinutes=720m` 才是 AC-1000 用来判新鲜的节奏（实测一次生成器 113.7s，720m 的节奏下 AC-1000 的 2× 窗口=24h 有充足余量）；只有载体不是「当前」时才 spawn 生成器一次，写 staging → 校验 schema/binding/两臂/parity → 原子 rename → **回读盘上字节**。
3. `plugin/scripts/quality-gate-driver.ts`：装配 + 注入例程表；DEFAULT-ON 判据是 tracked demand（`goals/*.md` 的 criterion 读该载体路径 ⇒ 装配）。
4. `plugin/probes/ready-pool-apply-overhead-ab.md`：tracked 见证面（AC-1000 解析 `plugin/probes/<producedBy>.md`）。
5. `.gitignore`：载体与 staging 属于运行时状态（同 throughput-ab.json / report-goal-920.json 一族），逐名登记 —— 本仓库没有 `.quay/` catch-all，未忽略的载体每次 `git status` 都脏，且会让 fan-in 的 clean-tree ff 拒单。

## Acceptance Criteria
- [ ] `node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1000 --json --root /data/home/yale/work/quay` ⇒ exit 0 — AC-1000's own criterion passes: the carrier exists, declares `producerBinding` {producedBy, intervalMinutes, producedAt} within 2x its declared interval, and `plugin/probes/<producedBy>.md` is a tracked spec (no near-duplicate check is written; the AC remains the single judge). 该判据的 cwd=主检出：本 worker 不得写主检出，且 probe spec 与载体只有在合入后由主检出的常驻例程产出首轮才存在；判据本身已在 worktree 上逐字跑通（正反臂见 ## Evidence），主检出那一次是落地后的外部事件（待外部）

## Definition of Done
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）——取假已证（去掉 binding ⇒ not-evaluated/exc 3；producedAt 改到 3 天前 ⇒ fail/exc 1；恢复 ⇒ pass/exc 0）；「在主检出的字面命令上通过」是落地后的外部事件，unpark 命令见 ## Evidence（待外部）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制 —— 结论不是这种情况（此前零调用者）；即便如此也未新建并行机制：身份/节奏写进**既有**生成器的产物，刷新由**既有** quality driver 例程表的一条新行承担，probe spec 走既有 `plugin/probes/<name>.md` 约定。

## Evidence
全部读数在 worktree `/data/home/yale/work/quay-worktrees/gap-meta-ready-pool-apply-overhead-ab-refresh-routine`（task 分支）上取得，不写主检出：

- **单元面**：`node --test plugin/test/ready-pool-apply-overhead-ab-refresh-routine.test.mjs` ⇒ 15/15 pass；`plugin/test/loop-section-config.test.mjs` ⇒ 17/17 pass（新读取点已登记进 FAMILY 守卫）。既有 `scripts/ready-pool-apply-overhead-ab.test.mjs` ⇒ 17/17 pass。
- **生产轮（真生成器，非 fixture）**：`node --experimental-strip-types plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts --root <worktree> --json` ⇒ `state=verified, action=refreshed`，`producerExitCode=0`，`producerElapsedMs=113684`，载体 `producerBinding={producedBy:ready-pool-apply-overhead-ab, intervalMinutes:720, producedAt:2026-12-19T15:33:04.585Z}`。
- **判据正臂（逐字跑 AC-1000 的 criterion，只把 root 指向 worktree）**：`quay goal gate AC-1000 --json --root <worktree>` ⇒ `verdict: pass`（exit 0），`evaluationRoot` = worktree。
- **判据取假（同一 criterion，改坏载体）**：删掉 `producerBinding` ⇒ `verdict: not-evaluated, cause: declared`（内部 exit 3）；`producedAt` 改到 3 天前（> 2×720m）⇒ `verdict: fail`（exit 1）；恢复后 ⇒ `pass`。三次的载体 sha256 前/后一致（`d8dde119…`）。
- **第二轮的 cheaper 半边**：同一条命令再跑一次 ⇒ `state=verified, action=current`，`carrierAgeMinutes=1`，`0.30s`，**零 spawn**（新鲜度门是真读数，不是装饰）。
- **scoped 门**：`bash scripts/test.sh --for-task gap-meta-ready-pool-apply-overhead-ab-refresh-routine --allow-thin` ⇒ exit 0（456 tests pass，含变更相关的静态检查）。
- **未评估 / 不计入通过的部分**：主检出 `/data/home/yale/work/quay` 上的那一次（AC 的字面命令）——本 worker 不写主检出，且 probe spec 与首轮载体随合入才出现。unpark（只读复核，落地后由主检出的 quality driver 自动满足）：`node --experimental-strip-types packages/quay/bin/quay.ts goal gate AC-1000 --json --root /data/home/yale/work/quay`；若仍 exit 3 ⇒ `node --experimental-strip-types plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts --root /data/home/yale/work/quay --json` 指名它是 disabled / halted / not-due / failed 中的哪一个。

## Dark-axis (ADR-007)
- L_G archguard (package scope quay/b4f87b21): cycles=0, maxScc=1, edgeDeletions=79
  读数取自 2026-12-19 当日 15 时 UTC 的 `archguard_detect_cycles`（其快照 self-report `stale` —— 生成于 2026-12-19T11:57Z，早于本提交）；本次改动只在 `plugin/scripts` 内新增一个叶子模块（无新的跨包 import 边，唯一新 import 都指向既有 kernel 模块），环数不可能因此移动。
- L_D：本任务不移动依赖结构量（新增 1 个叶子模块 + 1 个 probe spec + 1 个测试文件；无既有模块被移动/删除），故未单独取 L_D 读数。

## Touches
- `scripts/ready-pool-apply-overhead-ab.mjs`
- `plugin/probes/ready-pool-apply-overhead-ab.md`
- `plugin/scripts/ready-pool-apply-overhead-ab-refresh-routine.ts`
- `plugin/scripts/quality-gate-driver.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/ready-pool-apply-overhead-ab-refresh-routine.test.mjs`
- `plugin/test/loop-section-config.test.mjs`
- `.gitignore`
- `tasks/gap-meta-ready-pool-apply-overhead-ab-refresh-routine.md`

## Blocker

**2026-12-19T16:37:47.993Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: inert base advance RECOVERED — d13b8d5b513d733cd4ae80327f17c672bdc198cd advanced over 8257ccfa83a4e72376311bf68d1441613f32ca95 with 3 inert path(s); merged into the verified candidate 2ac0f549dd35de0e72161ea36d557fd16cc88355 inside the lock ⇒ landing 92e10424a0594c307c93bf2800e55fcaef3c3bb4 (code tree unchanged, advance preserved)
fan-in-ff-merge: FF FAILED — ! [rejected]            92e10424a0594c307c93bf2800e55fcaef3c3bb4 -> develop (stale info); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
