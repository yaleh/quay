---
id: gap-goal-merge-lock-shape-parity
title: goal-merge 的 develop 锁改为落地段获取（验证在锁外），与任务 fan-in 同形
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**缺陷（机制层）**：`runGoalMergeFanIn` 在段首取 develop 锁（`plugin/scripts/worker-fan-in.ts:6834`），`:7019` 才释放 —— 中间夹着 merge → quay-snapshot → build-dist → anti-drift → typecheck → **全量 suite（约 21 分钟）**。同一文件里的任务 fan-in 恰好相反：`acquireLandingLock()` 只在**落地段**获取（`:4487` 注释逐字写「develop 目标在 landing 段取、goal 目标在段首取」），suite 跑在取锁之前。⇒ 同一套代码里存在两种锁形状，goal-merge 用的正是会把整条基线钉死 21 分钟的那种。

**实测基线（2027-01-02）**：goal-merge 三次 suite 分别 1,243,343 / 1,254,569 / 1,277,983 ms；7 次 GOAL-927 并入（00:56–03:10）每次独占唯一 suite 槽 ≈21 分钟，合计 ≈2.4 小时；同期任务 fan-in 的 `suite-admission` 等待 3.5 / 6.5 / 8.7 / 12.4 / 21.1 分钟。

**拟改法**：goal-merge 改为「锁外验证 + 锁内 CAS + ff」，与任务路径同形，复用已有件而非新造：
- `packages/quay/src/fan-in/ff-merge.ts` 的 `suiteCapture`（证书）与 `validatedCandidate`（`baseSha`/`candidateSha` CAS）；
- 该文件已实现「`suite_head` 之后 tip 又前进」的处置（证书闸去问 delta classifier，`ff-merge.ts:486-505`）；
- develop 锁只覆盖 `ff` 那一段（目标 < 5s）。⛔ 不改验证强度：suite 仍全量跑，只是不再持锁。

<!-- dedup-ref -->
相关但不同机制：`gap-goal-branch-unmerged-goal-927`（ready）也声明 `plugin/scripts/worker-fan-in.ts`，它是特定分支的载体任务，不是这套机制改动；判定 **separate**，两者按 Touches 由调度器串行，可接受。

## Acceptance Criteria

- [ ] `runGoalMergeFanIn` 的步骤序里 `acquire-develop-lock` 出现在 `build-dist` 与 `suite` **之后**、`ff` **之前**；读数 = `fan-in-step-trace.jsonl` 中 `kind:"goal-merge"` 各 step-begin 的 ts 顺序，且 develop 锁持有区间 < 5s
- [ ] 一次真实 goal-merge 期间，同期任务 fan-in 的 `suite-admission` `waited_ms` p95 < 30_000（今天基线 3.5–21 分钟；读数来自 `.quay/fan-in-gap-*.log` 的 `"step":"suite-admission"` 行）
- [ ] 负控制：验证期间人为让 develop 前进一个提交 ⇒ ff 被拒并把该前进判为 delta，只对新增提交复验，**不重跑全量 suite**（读数：trace 中不出现第二次 `step-begin suite`，且出现一次 delta 判定行）
- [ ] `validatedCandidate` 仍是唯一落地授权面（读数：`grep -c "validatedCandidate" packages/quay/src/fan-in/ff-merge.ts` 的调用点仍为 1，未复制第二份 CAS）

## Definition of Done

一次真实 goal-merge 落到 develop，且**同一轮**里 ≥2 个任务 fan-in 在 30 秒内拿到 suite 槽（读数：各自 `suite-admission.waited_ms` + goal-merge 的 trace）；`ff-merge.ts` 未被复制出第二份 CAS 实现。

## Touches

- plugin/scripts/worker-fan-in.ts
- packages/quay/src/fan-in/ff-merge.ts
- plugin/test/worker-fan-in.test.mjs
- tasks/gap-goal-merge-lock-shape-parity.md
