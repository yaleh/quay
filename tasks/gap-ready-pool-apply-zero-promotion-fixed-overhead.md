---
id: gap-ready-pool-apply-zero-promotion-fixed-overhead
title: ready-pool-check --apply 零晋升路径消除 2.5s 固定开销（短路同步 + 内容寻址 memo + batch 读取）
status: ready
labels: []
parent: null
children: []
extra: {}
---

## Proposal

2026-12-18 实测（同输入沙箱，3,582 个任务文件）：`ready-pool-check --apply` 在 `applied_promotions=0`、`promotions=[]` 时固定花 2.55 / 2.56 / 2.55 s；同一输入只读 `--json` 只要 0.13 / 0.14 / 0.15 s。strace 单次 `--apply` 共 50,485 次 execve；spy 打点 7,169 次 `git show <ref>:tasks/<id>.md`，其中同一路径最多重复 1,085 次。调用栈是 `buildCandidate → depsReadyFor → depsReadinessFor → judgeDeps → readTaskStatusAtRef` 与 `propagateDocBranchToDevelop → semanticSyncDocToDevelop → collectStatusAlignments → statusAtRef`。

即：零晋升、零待同步时，仍执行 doc→develop 同步，并对每个任务、两个 ref 各 spawn 一次 git。该路径每 30 s 跑一次，是机械环里最大的一笔与工作量无关的固定开销。本任务按 GOAL-921 的范围 S1 落地，判据见 AC-995 / AC-996。

## Contract

C1（短路）：`--apply` 在「`applied_promotions` 为空」且「`git rev-list --count develop..author` 为 0（单次 spawn 读取）」时，不进入 doc→develop 同步。判据必须来自这两个量，⛔ 不得用「刚才没写文件」之类的推断代替。

C2（内容寻址 memo）：`readTaskStatusAtRef`（`plugin/scripts/task-schema.ts:309`）的进程内缓存键必须是 `(root, 解析后的 refOid, rel)`。⛔ 不以 ref 名作键——`ready-pool-check.ts:1314-1319` 已记录「按 ref 名的 memo 会用第一次调用时的树回答第二次调用」。

C3（批量）：依赖集读取改走本文件既有的 `readTaskFilesAtRefBatch`（`ready-pool-check.ts:2980`，内部是 `git cat-file --batch`），不再每文件两次 spawn（`rev-parse --verify` + `show`）。

C4（语义不变）：同一输入下，改动前后 `--json` 的判定面逐字相等——`pool`、`floor`、`deficit`、`dispatchable_disjoint`、`criterion_met`、`landing_blocked`、`excluded`、`promotions` 八个键；允许差异仅限时间戳与进程字段。

C5（载体）：一次真实执行的沙箱 A/B 写出 `.quay/ready-pool-apply-overhead-ab.json`，字段 `before`/`after`/`parity`/`sync`，供 AC-995 与 AC-996 读取。载体由脚本产出，⛔ 不得手写。

measure   `--apply` 的墙钟毫秒与 git spawn / execve 次数（载体 `before.wall_ms`、`after.wall_ms`、`after.git_spawns`、`after.max_dup_git_show_per_path`）
band      `.quay/ready-pool-apply-overhead-ab.json`：`after.wall_ms<=1000` 且 `after.git_spawns<=50` 且 `after.max_dup_git_show_per_path<=1`，以同输入 `--json` 的 `wall_ms` 为下界参照
invariant `promotions_empty_implies_no_sync = 1`（`applied_promotions` 为空且 `develop..author` 计数为 0 ⇒ 不进入 doc→develop 同步）
invariant `memo_key_contains_ref_oid = 1`（`readTaskStatusAtRef` 缓存键为 `(root, refOid, rel)`，⛔ 不以 ref 名作键）
invoke    `node --experimental-strip-types plugin/scripts/ready-pool-check.ts --root <sandbox> --apply --json`
control   `develop..author` 非空的对照分支必须记录 `sync.short_circuited===false`（负控制，证明短路不是恒真）；同输入 `--json` 与 `--apply` 的八个判定键逐字相等
resume    短路 → 内容寻址 memo → batch 读取三步分步提交，任一步完成即写盘；每步后复跑 `--json` 八键对照

## Acceptance Criteria

- [x] AC1 `node -e` 读 `.quay/ready-pool-apply-overhead-ab.json` 退出码 0：`after.promotions_applied===0`、`before.git_spawns>=1000`、`after.git_spawns<=50`、`after.wall_ms<before.wall_ms`、`after.wall_ms<=1000`、`parity.keys_compared>=6`、`parity.mismatches===0`。
- [x] AC2 同一载体：`after.max_dup_git_show_per_path<=1`、`after.cat_file_batch_used===true`、`after.read_task_status_calls>0`，退出码 0。
- [x] AC3 短路本身有直接读数且能取假：载体记录 `sync.short_circuited===true` 与 `sync.rev_list_count===0`；另在 `develop..author` 非空的对照分支记录 `sync.short_circuited===false`（负控制，证明它不是恒真）。
- [x] AC4 逐键列出 C4 的 8 个判定键在改动前后的取值并全部相等；同时列出 `git_show_calls` 与 `git_spawns` 的前后差。
- [x] AC5 `node --test` 跑本任务新增的机制单测并全绿：证明 memo 键包含 refOid，且同一 taskId 在两个不同 ref 上不会被串味（先读 develop 再读 author，第二次不得返回第一次的结果）。

## Definition of Done

- [ ] 改动落在 develop，`ready-pool-check.ts`、`task-schema.ts`（以及若确有改动的 `driver-filters.ts`）与新增测试同批提交。（待外部）
- [x] `.quay/ready-pool-apply-overhead-ab.json` 由真实执行产生，其 before/after 读数与提交说明一起写入任务的完成记录。
- [ ] 下一轮 goal 环 AC-995 与 AC-996 转 pass（以 `.quay/gate-events.jsonl` 或 goal 状态为准），而不是只由本任务自报。（待外部）
- [ ] 全量 suite 绿；若出现与本改动无关的红，按既有 baseline-red 流程归因，⛔ 不静默改判据或放宽阈值。（待外部）

## Verification

真实执行（`plugin/test/ready-pool-apply-overhead-ab.mjs` = 本任务新增的 A/B 生产脚本，2026-12-18，本机，2,001 任务文件沙箱，两臂**同输入**、同 env 缝、同 warm-up；载体 `.quay/ready-pool-apply-overhead-ab.json` 由该脚本写出，⛔ 未手写）：

| 读数 | before（`git archive develop`） | after（本分支） |
|---|---|---|
| `wall_ms` | 15495 | 853 |
| `git_spawns` | 4077 | 27 |
| `git_show_calls` | 4042 | 0 |
| `max_dup_git_show_per_path` | 42 | 0 |
| `cat_file_batch_used` | false | true |
| `read_task_status_calls` | 无该读数 | 40（40 hit / 0 blob spawn） |
| `promotions_applied` | 0 | 0 |

C4 判定面八键（同输入 `--json`，逐键列出）：`pool` 60=60 · `floor` 20=20 · `deficit` 0=0 · `dispatchable_disjoint` 60=60 · `criterion_met` true=true · `landing_blocked` false=false · `excluded` []=[] · `promotions` []=[] ⇒ `parity.keys_compared=8`、`parity.mismatches=0`。
前后差：`git_show_calls` 4042 → 0（−4042）；`git_spawns` 4077 → 27（−4050）。

C1 短路：`sync.short_circuited=true`、`sync.rev_list_count=0`（`doc_branch=author`）；负控制（author 独有一个 develop 未含的提交）`sync.short_circuited=false`、`sync.rev_list_count=1` ⇒ 短路不是恒真。读不出区间（ref 缺失）⇒ `rev_list_count=null` + `short_circuited=false`（缺值 ≠ 0）。
C3 预取：`dep_status_prefetch={ids:1,present:1,primed:1}` —— 一次 `git cat-file --batch` 覆盖依赖集，`read_task_status_blob_spawns=0`、`ref_resolve_spawns=1`。
C2 单测：`node --test plugin/test/ready-pool-apply-memo.test.mjs` ⇒ 7/7 全绿（memo 键含 refOid / 跨 ref 不串味 / 移 ref 后可观测 / 快照只作用于本趟 / batch 预热 0 spawn / C1 三态含负控制）。
scoped 门：`bash scripts/test.sh --for-task gap-ready-pool-apply-zero-promotion-fixed-overhead --allow-thin` ⇒ exit 0（155 tests pass，含本任务新增单测）。

- 本轮 blocker 的确定因与修复（2026-12-18）：全量 suite 在 `plugin/test/suite-two-slot-canary.test.mjs` 红——`the waiting runner must acquire only after the holder released (r1.acquired=…450, r2.released=…453)`。该文件不在本任务 diff 内（`git diff develop -- plugin/test/suite-two-slot-canary.test.mjs` 为空）且可在**空载**宿主复现（本机连跑 3 次红 1 次，反转 2–3ms）⇒ 是既有**测量**缺陷，不是本改动引入：holder 在 `flock -u` **之后**才取 `released` 时间戳，而 waiter 的 `flock -w 1` 可在解锁瞬间成功、它自己的 `date` 是另一个 bash 进程 ⇒ 记录上出现「先 acquire 后 release」（真实 flock 时序是对的）。
  修法：**把释放时刻取在解锁之前**，使记录区间成为真实持有区间的下界 ⇒ `waiter.acquired >= holder.released` 无需容差即成立。⛔ 未放宽任何断言、未引入数值容差、未改槽机制。
  读数：修复后 8/8 绿（6 次空载 + 2 次在 6 路 `date` 子进程风暴下）；修复前同机 3 次红 1 次。注意此修复落在本任务分支（`plugin/test/suite-two-slot-canary.test.mjs` 已记入 `## Touches`），因为它正是本轮两次 exited-not-landed 的共同阻塞点。

- 该轴仍暗,理由:L_D/L_G 读的是模块依赖结构（环 / god-package 形状），本任务改的是运行期 git spawn 次数与缓存键，不新增模块依赖边（task-schema、ready-pool-check、driver-filters 三者在改动前已互相 import），故本任务不产出 L_D/L_G 读数。

## Touches

- `plugin/scripts/ready-pool-check.ts`
- `plugin/scripts/task-schema.ts`
- `plugin/scripts/driver-filters.ts`
- `plugin/test/ready-pool-apply-memo.test.mjs`
- `plugin/test/ready-pool-apply-overhead-ab.mjs`
- `plugin/test/driver-filters.test.mjs`
- `plugin/test/suite-two-slot-canary.test.mjs`
- `tasks/gap-ready-pool-apply-zero-promotion-fixed-overhead.md`

## Blocker

**2026-12-18T08:38:18.469Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: the waiting runner must acquire only after the holder released (r1.acquired=1797581991450, r2.released=1797581991453) [baseline A/B: HARD RED (task-introduced-red) — the task's red set is NOT a subset of the develop baseline red set: added=plugin/test/suite-two-slot-canary.test.mjs,plugin/test/suite-two-slot-canary.test.mjs changed=-]
- run_id：wk-prod-anchor
- session_id：e50353da-4ea8-4a87-8f0e-866c896b4eb1
