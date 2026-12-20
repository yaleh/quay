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

- [x] `node scripts/analysis/goal918-synthesis.mjs --check` exit 0；报告含九个分面（OPT-EXPOSURE-AUDIT / FANIN-LONGITUDINAL / READY-SUPPLY-PROFILE / SUITE-RESOURCE-PROFILE / EARLY-GATE-NET-BENEFIT / META-COST-DECOMPOSITION / RESOURCE-GATE-IMPACT / PROMPT-SELECTOR-REALWORLD / SYNTHESIS），每个分面有建议、证据、n/置信度/混杂、优先级；保留 -37.62% / not-achieved；明确实施需用户批准。
- [x] 负臂：删一个分面、把负结果改写成成功、或删掉「实施需批准」⇒ 同一脚本 exit 1。

## DoD

- [x] 报告交付且 AC-1022 criterion 通过；建议可被人直接采纳/驳回；不把总体负结果归因给整个 GOAL-918。
- [x] 不创建实施任务、不改生产配置、不改阈值、不停其他 goals/drivers；只在报告中列出候选实施项与前置条件。

## Touches

- scripts/analysis/goal918-synthesis.mjs (new)
- docs/analysis/goal918-facet-investigation.md (new)
- tasks/gap-opt-synthesis-recommendations.md

## Evidence

**产物（2 个新文件，可独立重跑）：**

- `scripts/analysis/goal918-synthesis.mjs`：`--check`（结构 + 逐条 reading 的 JSON 指针重推）/ `--report <path>`（同一判据指向副本 ⇒ 负臂不改动正本）。只 import node 内建；无写入。
- `docs/analysis/goal918-facet-investigation.md`：九个分面（T1–T8 + SYNTHESIS），每面含 `recommendation / evidence / reading / n / confidence / confounding / priority`（另加 verification），共 **34** 条 `reading:` 指针，每条指向该分面**自己的** artifact。

**AC1**：`node scripts/analysis/goal918-synthesis.mjs --check` → exit 0，输出 `{"facets":9,"negativePreserved":true,"implementationRequiresApproval":true}`（worktree 内实跑，2026-12-20）。负结果逐字保留：`-37.62%`（AC-974 记录的点估计）与 `not-achieved`（AC-968 结局）；报告同时列出 T1 manifest 于 2026-12-20T05:57Z 引用的同一载体 -34.14%（`relativeCiHigh` -13.41% < 0）与 live 载体 2026-12-20T11:54Z 的约 -31.92%（CI 约 [-53.35%, -11.82%]）——三个数字来自滚动窗口终点移动，全部不改写、不平均、不选边。实施需用户批准同时写在 `## 实施授权` 节与 SYNTHESIS 的 `- approval:` 行。

**AC2（负臂，逐臂对副本跑，正本逐字节不变）**：

- 删一个分面（`### 6. META-COST-DECOMPOSITION`）⇒ **exit 1**（`missing facet section(s): META-COST-DECOMPOSITION`）。
- 把负结果改写成成功（`-37.62%`→`achieved (+12%)`、`not-achieved`→`achieved`）⇒ **exit 1**（`report no longer preserves ...`，且两处 reading 与 artifact 不符）。
- 删掉「实施需批准」⇒ **exit 1**（`'## 实施授权' does not state that implementation requires user approval`）。
- 改一个读数（`idleSlotHours` 807.152→807.153）⇒ **exit 1**（`... but the report says 807.153`）。
- 报告缺失 ⇒ **exit 3**（NOT-EVALUATED，不当 pass）。正本 `--check` ⇒ exit 0（负控）。

**DoD1**：AC-1022 的裸判据（从 `goals/AC-1022-*.md` 逐字提取后 `bash` 执行）在 worktree 内 → **exit 0**，输出 `{"report":"docs/analysis/goal918-facet-investigation.md","facets":9,"negativePreserved":true}`。建议形态 = 每个分面一行 recommendation + §3.4 候选表（前置条件/成本收益/副作用/验证方式/优先级），人可直接采纳或驳回；总体负结果在 §3.1 拆成「无生产证据 / 不可识别 / 可测到但方向不同的阶段变化」，并明写不归因给整个 GOAL-918。

**DoD2**：未创建实施任务（本任务提交只有上述两个新文件）；未改生产配置/阈值（无 `plugin/scripts/resource-gate.sh`、无 `.quay/config.yml`、无任何阈值行）；未停任何 goal/driver（未调用任何 driver 控制命令）。候选实施项只在报告 §3.4 列出，逐项标注「实施需用户批准」。

**复现**：`node scripts/analysis/goal918-synthesis.mjs --check`；负臂四条与各分面重推命令见报告 §4。

## ADR-007 dark axis

该轴仍暗,理由:本任务只新增一个只读叶子检查器（scripts/analysis/goal918-synthesis.mjs，只 import node 内建）与一份 md 报告，无生产模块 import 它、它不进 plugin/scripts 的 L_D 闭包，不改生产路径/阈值，故本轮不取 archguard 的 L_D/L_G 数值读数。