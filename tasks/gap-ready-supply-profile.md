---
id: gap-ready-supply-profile
title: P0 READY-SUPPLY-PROFILE：idle slot-hours 分解与 ready 供给/并发匹配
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
goal_ac: AC-958
---
## Proposal

AC-958 只给出了 slot 释放→派发的分解；缺少把 idle slot-hours 按「依赖未就绪 / no-ready / Touches 冲突 / Selector / poll」重新分解、并与 ready queue 深度、依赖图宽度、项目/任务分层和并发资源匹配的复核。AC-958 旧窗口 quay 187.56 idle slot-hours（148.15 deps、20.42 no ready、18.26 Touches、poll 0.13h）是待复核读数，不是定论。

<!-- dedup-ref --> 已有 `gap-dispatch-gap-slot-to-dispatch`（AC-958）、`gap-ac69-suite-slot-full-should-queue-not-wait`、`gap-closure-detection-reads-symbols-not-checkboxes` 与 GOAL-921 的 ready-pool 任务/AC-995/996/1000；本任务不重复实现 ready-pool，只补供给画像与旧读数复核。

## Plan

1. 以 T1 manifest 为窗口锚；从 `ready-pool-check` 输出、worker-round/outcome、goal-round、task store frontmatter、`Touches` 解析读取 idle slot-hours。
2. 分解：依赖未就绪、no-ready、Touches 冲突、Selector 无有效选择、poll 等待；统计 slot-hours、占比、n、P50/P95；按项目/任务类型/复杂度分层。
3. 复核 AC-958 旧窗口 quay 187.56 / 148.15 / 20.42 / 18.26 / 0.13h；口径不一致时并列新旧读数并说明差异。
4. 产出 `docs/analysis/goal918-ready-supply.json`；`scripts/analysis/goal918-ready-supply.mjs --check` 校验分解项、单位、覆盖、时区、unknown。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-ready-supply.mjs --check` exit 0；JSON 含按原因分解的 slot-hours、n、P50/P95、分母/单位、项目/任务分层、UTC+8/UTC、缺失覆盖。
- [ ] AC-958 旧窗口读数被逐项复核；无法复现的项标 `unknown`，不改写旧记录。

## DoD

- [ ] 能回答「idle slot-hours 主要卡在哪一层、供给速度与并发资源是否匹配」；给出分母与单位。
- [ ] 不改生产配置、不改阈值、不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-ready-supply.mjs (new)
- docs/analysis/goal918-ready-supply.json (new)
- tasks/gap-ready-supply-profile.md