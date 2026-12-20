---
id: gap-prompt-selector-realworld
title: P2 PROMPT-SELECTOR-REALWORLD：AC-959/961/962/963 的真实生产 exposure 与效果
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  goal: GOAL-918
  priority: P2
  schema: execution
depends_on:
  - gap-opt-exposure-audit
goal_ac: AC-959
---
## Proposal

AC-959/961/962 的 selector/prompt/event-dispatch 改造需要真实生产 exposure：是否实际 opt-in、selector eligibility/decision latency/LLM 调用、prompt 真实 token/worker time/retry/quality、event→dispatch 的变化。若未启用，必须明确「无生产证据」，不能拿单元测试或代码存在当效果；不要擅自开 flag。AC-963 的 shell 排除性结论只附证据，不重复性能测试。

<!-- dedup-ref --> 已有 `gap-selector-fastpath-deterministic-replay`（AC-959）、`gap-prompt-compact-driver-retry-packet`/`gap-prompt-compact-pilot`/`gap-prompt-compact-real-retry-observation`（AC-961）、`gap-event-dispatch-wakeup-fallback`（AC-962）、`gap-shell-bench-bash-dash-direct-exec`（AC-963）、跨项目 selector dogfood 任务；本任务不重复改造，只做真实 exposure 与效果读数。

## Plan

1. 读取 `.quay/config.yml`、profiles、worker-round/outcome、selector/prompt/event 相关载体与日志，判断每个特性是否实际 opt-in。
2. 统计 selector eligibility、决策延迟、LLM 调用次数；prompt 真实 token、worker time、retry、质量（首轮落地/返工）；event→dispatch 延迟。
3. 若某特性 exposure=0，明确写 `no-production-evidence`，不得用代码/测试通过代替；不开启任何 flag。
4. AC-963 的 shell 排除性结论只复核证据与适用边界，不重复性能测试。
5. 产出 `docs/analysis/goal918-prompt-selector.json`；`scripts/analysis/goal918-prompt-selector.mjs --check` 校验 per-feature exposure、指标、n、覆盖、unknown。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-prompt-selector.mjs --check` exit 0；JSON 对 AC-959/961/962/963 每个特性给出 exposure（0 或实际值）、指标、n、单位、覆盖、unknown；exposure=0 时 `conclusion='no-production-evidence'`。
- [ ] 不开启任何 flag；不重复 AC-963 的性能测试；无证据处不写成正向结论。

## DoD

- [ ] 每个特性都有「是否在生产实际启用」的明确读数；未启用的特性不被算作收益。
- [ ] 不改生产配置、不改阈值、不发起高负载实验；初步发现仅作待核对假设。

## Touches

- scripts/analysis/goal918-prompt-selector.mjs (new)
- docs/analysis/goal918-prompt-selector.json (new)
- tasks/gap-prompt-selector-realworld.md
