---
id: gap-meta-earlystageverdict
title: early-gate AC5 把「成本行缺失」计成 Infinityms 预算超支，使合法落地被判 task-introduced-red
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
plugin/test/early-gate-boundary.test.mjs 的 AC5 用 `row?.ms ?? Number.POSITIVE_INFINITY` 把「早期门没记录成本行」（nested/skip 路径下 run_early_gate 合法地不写行）替换成一个无限墙钟读数，于是断言 `P95 ≤ 2000ms` 必红，fan-in 的 baseline A/B 再把它判成 task-introduced-red 并拒绝落地——2026-12-11T02:26:44Z gap-prompt-compact-driver-retry-packet（AC-961 载体）与 gap-event-dispatch-wakeup-fallback（AC-962 载体）的 exited-not-landed 记录里就是这条消息。

本轮读数（divergences）= `[{"id":"AC-936","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — no goal-requests ledger","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":97,"lastRecommendation":"不重复投递（repeatCount=96，dedup 闸会拒）。人须裁定 GOAL-915：激活以授权环外提交者，或撤/重定范围 AC-936。机器侧无可动项。","recurrenceEvaluated":true},{"id":"AC-961","status":"achieved","verdict":"not-evaluated","reason":"criterion-status-dependent-gate: criterion refused BEFORE execution — it is not a reading. status-dependent-task-check: gap-prompt-compact-driver-retry-packet (/data/home/yale/work/quay/tasks/gap-prompt-compact-driver-retry-packet.md declares status=ready, and `quay task check` selects its gate from that status: a non-done task is judged by the author->ready SHAPE gate, which exits 0 without any delivery evidence). Fix: make it a zero-side-effect reading (assert on a file/log/state); if a real o","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":8,"lastRecommendation":"不立案、不改判据（改写成可评估形状会移动 GOAL-918 的切线上限并与 AC-967 矛盾）；载体落地即自清。","recurrenceEvaluated":true},{"id":"AC-962","status":"achieved","verdict":"not-evaluated","reason":"criterion-status-dependent-gate: criterion refused BEFORE execution — it is not a reading. status-dependent-task-check: gap-event-dispatch-wakeup-fallback (/data/home/yale/work/quay/tasks/gap-event-dispatch-wakeup-fallback.md declares status=ready, and `quay task check` selects its gate from that status: a non-done task is judged by the author->ready SHAPE gate, which exits 0 without any delivery evidence). Fix: make it a zero-side-effect reading (assert on a file/log/state); if a real one-shot ","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":8,"lastRecommendation":"不立案；载体落地即自清。","recurrenceEvaluated":true},{"id":"AC-964","status":"achieved","verdict":"not-evaluated","reason":"criterion-status-dependent-gate: criterion refused BEFORE execution — it is not a reading. status-dependent-task-check: gap-suite-parallel-shard-binding (/data/home/yale/work/quay/tasks/gap-suite-parallel-shard-binding.md declares status=ready, and `quay task check` selects its gate from that status: a non-done task is judged by the author->ready SHAPE gate, which exits 0 without any delivery evidence). Fix: make it a zero-side-effect reading (assert on a file/log/state); if a real one-shot proo","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":8,"lastRecommendation":"不立案；载体落地即自清。","recurrenceEvaluated":true},{"id":"AC-965","status":"achieved","verdict":"not-evaluated","reason":"criterion-status-dependent-gate: criterion refused BEFORE execution — it is not a reading. status-dependent-task-check: gap-fleet-concurrency-resource-scan (/data/home/yale/work/quay/tasks/gap-fleet-concurrency-resource-scan.md declares status=needs-human, and `quay task check` selects its gate from that status: a non-done task is judged by the author->ready SHAPE gate, which exits 0 without any delivery evidence). Fix: make it a zero-side-effect reading (assert on a file/log/state); if a real o","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":9,"lastRecommendation":"人须放行或重定范围该 needs-human 载体；⛔ 机器侧不得清 PARKED 标记、不得自派。","recurrenceEvaluated":true},{"id":"AC-966","status":"achieved","verdict":"not-evaluated","reason":"criterion-status-dependent-gate: criterion refused BEFORE execution — it is not a reading. status-dependent-task-check: gap-meta-incremental-finding-fingerprint (/data/home/yale/work/quay/tasks/gap-meta-incremental-finding-fingerprint.md declares status=todo, and `quay task check` selects its gate from that status: a non-done task is judged by the author->ready SHAPE gate, which exits 0 without any delivery evidence). Fix: make it a zero-side-effect reading (assert on a file/log/state); if a rea","kind":"not-evaluated","handler":{"kind":"none","state":"absent"},"repeatCount":9,"lastRecommendation":"不立案；等 promotion 推 ready 后随载体落地自清。","recurrenceEvaluated":true},{"id":"AC-967","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-961->gap-prompt-compact-driver-retry-packet:ready | AC-962->gap-event-dispatch-wakeup-fallback:ready | AC-964->gap-suite-parallel-shard-binding:ready | AC-965->gap-fleet-concurrency-resource-scan:needs-human | AC-966->gap-meta-incremental-finding-fingerprint:todo","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":4,"lastRecommendation":"见 autoDrive：清退写入被 goal-store 的 P6 激活闸硬拒，是本轮唯一机制级缺陷。修复落地后 961/962/964 随载体自清，965 的 needs-human 载体仍需人放行。","recurrenceEvaluated":true}]`，采于 2026-12-11T04:19:38Z，由 meta-driver 机械采集。
涉及机制关键词：`earlyStageVerdict`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node --test plugin/test/early-gate-boundary.test.mjs && ! grep -q 'Number.POSITIVE_INFINITY' plugin/test/early-gate-boundary.test.mjs` ⇒ 该测试保持全绿，且「读不到成本行」不再被替换成无限墙钟值（应与 run_early_gate 的 QUAY_TEST_NESTED / QUAY_TEST_SKIP_STATIC_CHECKS 跳过态一致地按 not-evaluated 处理），因而不再把一次合法跳过伪装成 2000ms 预算超支。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 前置复现（修复前，同一 worktree，`QUAY_TEST_NESTED=1` + `QUAY_TEST_NESTED_ROOT=<worktree>`）：`✖ AC5 … AssertionError: added wall time P95 Infinityms must stay ≤2000ms`。机制确认：`run_early_gate` 的 nested guard 命中 ⇒ 写 no cost row ⇒ 旧代码 `row?.ms ?? Number.POSITIVE_INFINITY`。
- 判据实跑（修复后，逐字命令 `node --test plugin/test/early-gate-boundary.test.mjs && ! grep -q 'Number.POSITIVE_INFINITY' …`）：`pass 13 / fail 0` + `AC_COMMAND_PASS`。nested 环境下同样全绿，并给出 `AC5: 5/5 ambient invocations declared a legal early-gate skip; the budget was measured on the skip-cleared re-run instead of fabricating a value`。
- 修法（三态，硬规则 3b）：`earlyStageVerdict` 现返回 `evaluated`（有成本行）/ `skipped`（run_early_gate 自己声明的合法跳过，无行）/ 两者皆无（仪器故障，调用方必须红）；成本文件改为每次调用新建（旧实现用 `<repo>/../early-gate-cost-<basename>.jsonl`，上一轮的行会让「跳过」看起来像「已测」）。AC5 识别跳过态后，以清空 ambient skip seams（`QUAY_TEST_NESTED`/`QUAY_TEST_NESTED_ROOT`/`QUAY_TEST_SKIP_STATIC_CHECKS` 置空）重跑，**实测**墙钟，而不是给缺失行编造数值。
- 判据能取假（两个方向，均在 worktree 内改动后实跑并还原）：
  - M1 把 `runs.push(r.row.ms)` 改回 `runs.push(r.row?.ms ?? Number.POSITIVE_INFINITY)` ⇒ 判据的 grep 半边 `rc=1`（该命令整体红）。
  - M2 删掉「清空 skip seams 重跑」那句 ⇒ nested 环境下 `✖ AC5 … the early gate must not skip the measurement run — a skip is not a latency reading`（pass 12 / fail 1）。
- 该轴仍暗,理由:本任务只改一个 plugin/test 测试文件内的三态判定，import 列表与模块边界逐字未变，archguard 的 L_D/L_G 对本 diff 无增量读数（任何数值都会与改动前完全相同，因而零信息）。

## Touches
- `plugin/test/early-gate-boundary.test.mjs`
- `tasks/gap-meta-earlystageverdict.md`

## Blocker

**2026-12-11T04:51:24.291Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=ff: fan-in-ff-merge: suite 证书 — suite_head..tip 恰为本任务的单个 flip-done 提交（身份判定：仅 M tasks/gap-meta-earlystageverdict.md）⇒ 判惰性，⛔ 未调分类器
fan-in-ff-merge: FF FAILED — ! [rejected]            task/gap-meta-earlystageverdict -> develop (non-fast-forward); not a fast-forward. Retry record written (attempt 1). Return to 无锁段 step 1 (merge develop again — 必须 merge 不得 rebase, AC75), re-judge the delta (step 2) and re-run.
fan-in-ff-merge: measure ff_only_locked=false
- run_id：wk-prod-anchor
- session_id：2d831360-3fcb-4566-a40d-5048ac9586ec
