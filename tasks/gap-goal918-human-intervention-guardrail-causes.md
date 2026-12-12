---
id: gap-goal918-human-intervention-guardrail-causes
title: GOAL-918 的 humanIntervention 护栏 0/36→7/91 (+7.69pp>1pp)：7 次 landed 干预多为补齐
  AC 覆盖的提案/人工裁决，需裁定「新阶段基线」还是「按原因拆分护栏」
status: needs-human
labels:
  - gap
  - goal-sufficiency
parent: null
children: []
extra: {}
---
## Finding

**读数（2026-12-12，生产载体 `.quay/throughput-ab.json` 已由新生产者刷新后，实跑 `node packages/quay/bin/quay.js goal gate AC-973`）**：`guardrails not satisfied: humanInterventionPerLandedTask: +7.69pp > 1pp`。同一载体上其余四条护栏全部 pass（firstLandingRate 0.638889→0.714286；workerRounds P50/P95 1/3 不变；regressionPerLandedTask 0.083333→0.087912 = +0.4579pp ≤ 1pp）。

**窗口内 `→needs-human` 事件**（`.quay/task-status-events.jsonl`，窗口 `2026-12-10T23:00` → `2026-12-12T17:11`）共 9 条，护栏计入 landed 的 7 条：

| 事件(UTC) | 任务 | 归类 |
|---|---|---|
| 12-11T00:12 | gap-goal918-exit-conditions-combined-heading-unreadable | goal-sufficiency 提案（已 superseded） |
| 12-11T02:41 | gap-fleet-concurrency-resource-scan | 提案/人工裁决 |
| 12-11T06:31 | gap-resource-gate-host-psi-starves-idle-workspace | AC 不可满足 → 人工 |
| 12-11T19:56 | gap-goal918-guardrails-not-read-by-any-ac | goal-sufficiency 提案（已批准并落地） |
| 12-12T05:34 | gap-instrument-decay-fan-in-step-trace-adjudications-expired | 裁定过期 → 人工 |
| 12-12T08:48 | gap-goal918-point-estimate-threshold-not-read-by-any-ac | goal-sufficiency 提案（已批准并落地） |
| 12-12T09:16 | gap-meta-call-ac-972-gitignored-quay-config-yml | meta human call |
| 12-12T09:37 | gap-goal918-complexity-matched-main-metric | goal-sufficiency 提案（已批准并落地） |
| 12-12T11:15 | gap-goal918-maintain-disposition-not-read-by-any-ac | goal-sufficiency 提案（已批准并落地） |

**核心读数**：7 条 landed 干预中，**5 条是 goal-sufficiency 提案 / meta human call（补齐 goal 的 AC 覆盖所必需的人工裁决）**，不是 worker 失败。

**稀释算术**：护栏阈值 = 每 landed task 的人工干预增幅 ≤1pp。当前候选臂 landed=91、干预 7 ⇒ 7/91 = 7.69%。要让比率 ≤1%，需 landed ≥ ceil(7/0.01) = 700，而窗口起点固定在 `2026-12-10T23:00`（基线臂终点）⇒ **在本窗口内该判据结构上不可能转绿**，除非改窗口或改护栏口径。

**机械复跑（2026-12-12T17:1xZ，AC1 口径：`.quay/task-status-events.jsonl` × `tasks/<id>.md` 的 `labels`）**：窗口内 9 条 `to:needs-human` 事件归为 **goal-sufficiency 5 / meta-human-call 1 / worker-failure-or-other 3**。三类计数与逐条归类：
- goal-sufficiency：`gap-goal918-exit-conditions-combined-heading-unreadable`、`gap-goal918-guardrails-not-read-by-any-ac`、`gap-goal918-point-estimate-threshold-not-read-by-any-ac`、`gap-goal918-complexity-matched-main-metric`、`gap-goal918-maintain-disposition-not-read-by-any-ac`；
- meta-human-call：`gap-meta-call-ac-972-gitignored-quay-config-yml`；
- worker-failure-or-other：`gap-fleet-concurrency-resource-scan`（labels: optimization,throughput）、`gap-resource-gate-host-psi-starves-idle-workspace`（defect）、`gap-instrument-decay-fan-in-step-trace-adjudications-expired`（defect,meta）。
- **对选项 B 的影响（可核）**：若 B 只排除 goal-sufficiency + meta-human-call，窗口内仍有 3 条 other（landed 计入约 2–3 条）⇒ `2/91≈2.2%` 或 `3/91≈3.3%`，仍 > 1% ⇒ **B 单独不能关闭**，除非把「裁决型/不可满足型人工干预」也一并排除（更宽的收窄）。⇒ 选项 A（新阶段基线）是唯一不改护栏语义即可关闭的路径；上面的计数不替人做选择。

## AC

- [x] AC1（可复跑的分类）从 `.quay/task-status-events.jsonl` 枚举窗口内全部 `to:needs-human` 事件，按 `labels` 归类为 `goal-sufficiency` / `meta-human-call` / `worker-failure-or-other`，贴三类计数；判据可假：任一事件改类 ⇒ 计数变化。
- [x] AC2（稀释算术）贴出 `intervened / landed` 与使比率 ≤1% 所需的最小 landed 数（`ceil(intervened/0.01)`），并确认当前 landed=91、intervened=7 ⇒ 700 > 91。
- [x] AC3（不预设结论）执行者不得改 `## 人的裁定`、不得改护栏阈值/窗口、不得改 goal store；只提交分类读数与两条候选路径的代价。

## DoD

- 人在本任务上作出裁定并记录在 Resolution，二选一（或第三条）：
  A. **新阶段基线**：在 AC 覆盖补齐后重新冻结基线窗口（新 phase），让提案爆发期的干预落在窗口外；代价 = 新基线臂需重测，且必须保持 AC-970 的两臂不重叠。
  B. **护栏按原因拆分**：把 `humanInterventionPerLandedTask` 的定义收窄为「worker-failure 型干预」或显式排除 `goal-sufficiency`/`meta-human-call`；代价 = 修改 `buildGuardrails` 与 AC-973 的判据语义，属于「降低验收强度」，必须显式记录。
  C. 保持现状并等：在当前窗口内不可达（见 AC2），等价于 goal 长期停在 active。
- ⛔ 无论选哪条，都不许为换绿把 7/91 写小、补零或删事件。

## Touches

- tasks/gap-goal918-human-intervention-guardrail-causes.md

## Dark Axis

该轴仍暗,理由:本条只做分类读数并把两条路径的代价交人裁定，不改变生产代码、依赖边或并发行为，无 L_D / L_G 读数可采。

## 人的裁定

**2026-12-12 — 人（本会话）裁定：选项 A —— 重冻 72h 基线窗口（`2026-12-09T17:00:00Z → 2026-12-12T17:00:00Z`），保持护栏语义不变。**

- 窗口选择：phase-1 的提案爆发期（12-11/12-12 的 5 条 goal-sufficiency + 1 条 meta-call 干预）落入 phase-2 基线；phase-2 候选臂从 `2026-12-12T17:00:00Z` 起，与基线臂不重叠（AC-970）。
- 护栏语义（阈值 2pp/5%/1pp/1pp 与字段定义）逐字不变；⛔ 不采用选项 B（按原因拆分 = 降低验收强度）。
- 后续工作（AC2）：已立案 `gap-goal918-phase2-baseline-refreeze` 落地常量 + artifact + 重测。
- 落败立场（DoD 2）：选项 B/C 被否——B 改的是定义，C 在当前窗口不可达（`ceil(7/0.01)=700 > 91`）。