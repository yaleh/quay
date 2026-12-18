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

- [ ] AC1 `node -e` 读 `.quay/ready-pool-apply-overhead-ab.json` 退出码 0：`after.promotions_applied===0`、`before.git_spawns>=1000`、`after.git_spawns<=50`、`after.wall_ms<before.wall_ms`、`after.wall_ms<=1000`、`parity.keys_compared>=6`、`parity.mismatches===0`。
- [ ] AC2 同一载体：`after.max_dup_git_show_per_path<=1`、`after.cat_file_batch_used===true`、`after.read_task_status_calls>0`，退出码 0。
- [ ] AC3 短路本身有直接读数且能取假：载体记录 `sync.short_circuited===true` 与 `sync.rev_list_count===0`；另在 `develop..author` 非空的对照分支记录 `sync.short_circuited===false`（负控制，证明它不是恒真）。
- [ ] AC4 逐键列出 C4 的 8 个判定键在改动前后的取值并全部相等；同时列出 `git_show_calls` 与 `git_spawns` 的前后差。
- [ ] AC5 `node --test` 跑本任务新增的机制单测并全绿：证明 memo 键包含 refOid，且同一 taskId 在两个不同 ref 上不会被串味（先读 develop 再读 author，第二次不得返回第一次的结果）。

## Definition of Done

- [ ] 改动落在 develop，`ready-pool-check.ts`、`task-schema.ts`（以及若确有改动的 `driver-filters.ts`）与新增测试同批提交。
- [ ] `.quay/ready-pool-apply-overhead-ab.json` 由真实执行产生，其 before/after 读数与提交说明一起写入任务的完成记录。
- [ ] 下一轮 goal 环 AC-995 与 AC-996 转 pass（以 `.quay/gate-events.jsonl` 或 goal 状态为准），而不是只由本任务自报。
- [ ] 全量 suite 绿；若出现与本改动无关的红，按既有 baseline-red 流程归因，⛔ 不静默改判据或放宽阈值。

## Touches

- `plugin/scripts/ready-pool-check.ts`
- `plugin/scripts/task-schema.ts`
- `plugin/scripts/driver-filters.ts`
- `plugin/test/ready-pool-apply-memo.test.mjs`
- `tasks/gap-ready-pool-apply-zero-promotion-fixed-overhead.md`
