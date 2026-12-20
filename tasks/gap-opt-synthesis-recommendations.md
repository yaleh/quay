---
id: gap-opt-synthesis-recommendations
title: P0 SYNTHESIS-RECOMMENDATIONS：GOAL-918 分面调查的逐项建议与证据汇总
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
  - gap-fanin-longitudinal
  - gap-ready-supply-profile
  - gap-suite-resource-profile
  - gap-early-gate-net-benefit
  - gap-meta-cost-decomposition
  - gap-resource-gate-impact
  - gap-prompt-selector-realworld
goal_ac: AC-1022
---
## Proposal

T1–T8 各自只回答一个分面；本任务把它们合成为一份可执行的调整建议报告，但**只交付报告与建议**：不创建实施任务、不改生产配置、不整体回退、不停其他 goals/drivers。报告必须逐项保留/针对性回退/调整/继续观察，并给出证据、置信度/混杂/样本数、预计成本收益/副作用、验证方式和优先级；要解释总体吞吐率变化，但不能把总体负结果归因给整个 GOAL-918。下一阶段具体实施需用户批准。

<!-- dedup-ref --> 已有 AC-968/973/974/975（主指标与护栏）和 AC-976..AC-988 的处置/证据任务、GOAL-922（draft，用户拒绝整体回退并选择分面调查）、GOAL-921（ready-pool/成本）以及 T1–T8；本任务只做汇总，不重复各分面分析，也不把负结果改写成成功。

## Plan

1. 读取 T1–T8 的 JSON 报告与 manifest；缺少分面时明确写 `unknown`/`missing`，不补猜测。
2. 对每个分面给出：现状、证据（文件/查询/窗口/代码 SHA）、n/P50/P95、置信度/混杂、建议（保留/针对性回退/调整/继续观察）、预计成本收益/副作用、验证方式、优先级。
3. 解释总体吞吐率变化：把 -37.62% 的总体读数与各分面证据对齐，区分「可归因」「不可识别」「无生产证据」；不改写 AC-968/973/974/975 的记录/阈值。
4. 写 `docs/analysis/goal918-facet-investigation.md`；`scripts/analysis/goal918-synthesis.mjs --check` 校验九个分面、逐项建议、负结果保留、实施需批准。
5. 不创建实施任务；若需后续实施，只在报告中列出候选与前置条件，等待用户授权。

## Acceptance Criteria

- [ ] `node scripts/analysis/goal918-synthesis.mjs --check` exit 0；报告含九个分面（OPT-EXPOSURE-AUDIT / FANIN-LONGITUDINAL / READY-SUPPLY-PROFILE / SUITE-RESOURCE-PROFILE / EARLY-GATE-NET-BENEFIT / META-COST-DECOMPOSITION / RESOURCE-GATE-IMPACT / PROMPT-SELECTOR-REALWORLD / SYNTHESIS），每个分面有建议、证据、n/置信度/混杂、优先级；保留 -37.62% / not-achieved；明确实施需用户批准。
- [ ] 负臂：删一个分面、把负结果改写成成功、或删掉「实施需批准」⇒ 同一脚本 exit 1。

## DoD

- [ ] 报告交付且 AC-1022 criterion 通过；建议可被人直接采纳/驳回；不把总体负结果归因给整个 GOAL-918。
- [ ] 不创建实施任务、不改生产配置、不改阈值、不停其他 goals/drivers；只在报告中列出候选实施项与前置条件。

## Touches

- scripts/analysis/goal918-synthesis.mjs (new)
- docs/analysis/goal918-facet-investigation.md (new)
- tasks/gap-opt-synthesis-recommendations.md