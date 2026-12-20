---
id: gap-fanin-longitudinal
title: P0 FANIN-LONGITUDINAL：fan-in 变更的 pre/post 24h/72h/7d 纵向对照
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P0
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-968
---
## Proposal

fan-in 相关变更（suite 移出全局锁、bookkeeping churn、admission bounded by suite slots、2-slot canary、infra-abort retry）被分散在多个任务里，缺少同一口径的 pre/post 纵向对照。前次只读快照的近似锚（12/14 16:50 北京，前后 24h 成功完整记录 n=19/29，锁 P50 630→2s、P95 1376→34s）只能作为**待复核**线索，不能当因果。本任务量化变更前后的 lock wait/hold、slot permit wait、suite duration/attempts、base-advanced/CAS、重复验证 CPU/time、retry/失败、landed/h；所有 attempts 纳入。

<!-- dedup-ref --> 已有 `gap-develop-bookkeeping-churn-inflates-fan-in-base-advances`、`gap-fan-in-admission-bounded-by-suite-slots`、`gap-ac69-suite-slot-full-should-queue-not-wait`、`gap-ac62-fan-in-ff-merge-lock-protocol`、`gap-mech-fan-in-acquire-lock-timeout-queue-semantics`、`gap-fan-in-workflow-lock-and-S1`、`gap-fan-in-suite-data-not-accounted`、`gap-fan-in-realsuite-bypasses-verification-round-ledger` 等实现/修复任务；本任务不重复修机制，只做纵向证据与口径复核。

## Plan

1. 以 T1 的 `docs/analysis/goal918-exposure-manifest.json` 为变更 exposure 锚；窗口取 pre/post 24h、72h、可用 7d/rolling，未覆盖标 `unknown`。
2. 从 `worker-outcome.jsonl`、`worker-round.jsonl`、`promotion-*`、`verification-round.jsonl`、`quality-round.jsonl`、git log（base-advanced/CAS）读取全量 attempts；分别统计 lock wait/hold、slot permit wait、suite duration/attempts、重复验证 CPU/time、retry/失败、landed/h。
3. 按项目、任务类型、复杂度代理、负载、ready 供给分层；重叠变更不可识别时只报关联，不宣称因果。
4. 产出 `docs/analysis/goal918-fanin-longitudinal.json`；`scripts/analysis/goal918-fanin-longitudinal.mjs --check` 校验窗口/n/P50/P95/单位/覆盖/时区/混杂项。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-fanin-longitudinal.mjs --check` exit 0；JSON 含 windows（24h/72h/7d/rolling）、n、P50/P95、单位、缺失覆盖、UTC+8/UTC、混杂项；所有 attempts 纳入。
- [ ] 前次快照锚（12/14 16:50 北京、n=19/29、锁 P50 630→2s/P95 1376→34s）被逐项复核；复核不一致或样本不足时明确标 `unknown`，不作因果结论。

## DoD

- [ ] 每个 fan-in 变更都有 pre/post 读数与 n；重叠变更不可识别处写出「不可识别」而不是因果。
- [ ] 不改生产配置、不改阈值、不改写历史记录；不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-fanin-longitudinal.mjs (new)
- docs/analysis/goal918-fanin-longitudinal.json (new)
- tasks/gap-fanin-longitudinal.md