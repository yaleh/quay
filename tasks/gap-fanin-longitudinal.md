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

- [x] `node scripts/analysis/goal918-fanin-longitudinal.mjs --check` exit 0；JSON 含 windows（24h/72h/7d/rolling）、n、P50/P95、单位、缺失覆盖、UTC+8/UTC、混杂项；所有 attempts 纳入。
- [x] 前次快照锚（12/14 16:50 北京、n=19/29、锁 P50 630→2s/P95 1376→34s）被逐项复核；复核不一致或样本不足时明确标 `unknown`，不作因果结论。

## DoD

- [x] 每个 fan-in 变更都有 pre/post 读数与 n；重叠变更不可识别处写出「不可识别」而不是因果。
- [x] 不改生产配置、不改阈值、不改写历史记录；不发起高负载实验；初步发现仅作待核对假设。

## Evidence

- `node scripts/analysis/goal918-fanin-longitudinal.mjs --check` → exit 0（worktree，无 `--carriers`）；加 `--carriers /home/yale/work/quay/.quay` 后重算全部 144 个 arm（98 measured / 46 unknown），逐项一致，exit 0。
- 5 个变更分别有 24h/72h/7d pre/post arm；每个 distribution arm 的 `n + absent === entities` 由 `--check` 强制（所有 attempts 纳入，未测量不记 0）。`slotPermitWaitMs` 的前臂为 `unknown`（carrier 自 2026-12-15T08:11Z 才有），未当 0。
- 锚复核：`anchor-instant` confirmed；`n-pre`=19 confirmed；`n-post`=30 ≠ 29 ⇒ unknown；`lockHold-p50` 630→2 confirmed；`lockHold-p95` pre=1376 confirmed、post=697 ≠ 34 ⇒ unknown（34 只有在丢掉 2026-12-14T08:50:06.314Z 这条 1148s 记录时才出现，违反 all-attempts；敏感度已记录）。`causalClaim:false`。
- 5 个变更中 4 个的 24h pre/post 窗口与其他 fan-in 变更重叠 ⇒ `identifiability.level = unidentifiable`，仅报关联；`attribution` 全为 `not-identifiable`。
- 结构见证：lock hold < suite duration 首次出现于 2026-12-14T10:34:29Z；首个 `suite-admission` step 于 2026-12-15T08:11:15Z。exposure manifest 交叉引用（AC-957..966，10 条）以 sha256 固定。
- 只读：新增 1 个分析脚本 + 1 个 JSON，未改 `.quay/` carrier、阈值或生产配置；`git show --stat` 只有这两个新文件（任务文件经 ABI 写入）。

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增只读分析脚本与 JSON 产物（无新生产模块、无 import 边、无阈值/配置改动），依赖形状未变，故 L_D/L_G 不因本任务进入评估。

## Touches

- scripts/analysis/goal918-fanin-longitudinal.mjs (new)
- docs/analysis/goal918-fanin-longitudinal.json (new)
- tasks/gap-fanin-longitudinal.md