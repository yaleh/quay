---
id: gap-develop-bookkeeping-churn-inflates-fan-in-base-advances
title: develop 的簿记提交是 fan-in base 推进的燃料——合批 + 晋升按可用 suite 槽节流
status: ready
labels:
  - gap
  - mechanism
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Proposal

**直接量（2026-12-14 21:00–24:00，3h 窗口）**：`git log develop` 共 **51** 个提交，按类型：`记录未落地原因（worker exited-not-landed）` 11 条、`task_write by cli:*` 15 条、`todo→ready`（promotion-driver）7 条、`ready→needs-human` 与 `todo→needs-human` 4 条、merge/done-flip/清因/reset 6 条、routine findings 3 条、**代码提交 2 条**。即约 **96% 的 develop 提交是簿记**，平均 1 条 / 3.5 分钟；同一窗口的 suite 是 894–968s/轮。

**为什么这是 fan-in 的缺陷而不只是噪声**：同一窗口有 6 次 `candidate-invalidated / base-advanced`，逐条分类**全部只含 `tasks/*.md`**（`select-static-checks-for-touches.ts --classify-delta` 判惰性）。2026-12-14 已落地的 P1 修复（commit `d33f77cb2`，`packages/quay/src/fan-in/ff-merge.ts` 的 inert-base-advance recovery）已把这 6 次从「作废重跑」改成「锁内重合并落地」，所以本条**不是阻塞项**。它处理的是**燃料**：每次失败写一条 `记录未落地原因`，而这条提交又让其它在飞 candidate 的 base 前进，形成「失败越多 → base 越动」的正反馈。P1 让它不再致命，但没有减少它。

<!-- dedup-ref -->
**去重核对**：`tasks/gap-fanin-validated-candidate-outside-global-lock.md`（done）建的是 CAS 协议，`commit d33f77cb2` 建的是惰性推进恢复；两者都在**消费**簿记提交，没有一个在**减少**它。`tasks/gap-doc-develop-sync-semantic-conflict-resolution.md` 管的是 doc→develop 同步的正确性，不是提交频率。

## Plan

1. 先分类（⛔ 不预设）：把 3h 的 51 条按「必须立即到 develop（状态跳变、落地事实）」与「可以合批（派生注记、批量 task_write）」分开，每一类写出理由。
2. 合批落点在 **writer**：`plugin/scripts/driver-filters.ts` 的状态翻转提交与 `plugin/scripts/worker-driver.ts` 的失败注记；⛔ 不新增「稍后再同步」的第二真相源，状态语义仍以 develop 为终点。
3. 晋升节流：`plugin/scripts/ready-pool-check.ts` 的批量晋升按**可用 suite 槽 / 在飞 fan-in 数**决定本轮晋升几个，而不是一次 7 个（与 `gap-fan-in-admission-bounded-by-suite-slots` 共用读数）。
4. 反作弊：合批不得减少可读证据——`记录未落地原因` 的全部内容仍必须能在 `.quay/worker-outcome.jsonl` 与任务体的 `## Blocker` 读到。

## AC

- [ ] AC1（现状读数）：用一条可重复命令给出 3h 窗口 develop 提交的按类型计数；贴命令与输出，并写明分类口径。
- [ ] AC2（能取假）：改后同一口径、同一时长的窗口里，簿记提交数 ≤ 改前的 1/2；两次窗口的起止 sha 都写出。
- [ ] AC3（证据不丢）：改后随机抽 1 条 `exited-not-landed`，`记录未落地原因` 的全文仍能在 `.quay/worker-outcome.jsonl` 与该任务体读到；贴两次 `grep` 输出。
- [ ] AC4（节流负控制）：当可用 suite 槽为 0 时，promotion round 记录本轮 `deferred` 与具名任务清单，而不是把它们一起翻 ready；贴一条 round 记录。

## DoD

簿记提交率有改前/改后同口径对照且减半；可读证据没有因合批而丢失；晋升节流由读数驱动而不是固定批次；AC1–AC4 全勾且各附读数。

## Touches

- tasks/gap-develop-bookkeeping-churn-inflates-fan-in-base-advances.md
- plugin/scripts/driver-filters.ts
- plugin/scripts/worker-driver.ts
- plugin/scripts/ready-pool-check.ts
- plugin/scripts/task-ops.ts
- plugin/scripts/promotion-driver.ts
- plugin/test/driver-filters-retry-cap.test.mjs