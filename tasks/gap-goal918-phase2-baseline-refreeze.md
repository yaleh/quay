---
id: gap-goal918-phase2-baseline-refreeze
title: GOAL-918 phase-2：重冻 72h 基线到
  2026-12-09T17:00Z→2026-12-12T17:00Z，保持护栏语义不变并按 AC-970 重测不重叠两臂
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal

**裁定（人 2026-12-12，选项 A）**：humanIntervention 护栏在当前窗口结构上不可关闭（`7/91=7.69%`，≤1% 需 700 landed；见 `gap-goal918-human-intervention-guardrail-causes`）。按 goal 的分阶段设计，**重冻一个 72h 基线窗口**，保持护栏语义逐字不变，让 phase-1 的提案爆发期落入新基线。

新基线窗口（72h，滑动到当前阶段边界）：
- startIso = `2026-12-09T17:00:00.000Z`
- endIso = `2026-12-12T17:00:00.000Z`
- hours = 72

phase-2 候选臂从 `2026-12-12T17:00:00Z` 起（producer 取 `max(changeAnchor, baselineEnd)`），与基线臂**不重叠**（AC-970）。必须同时更新的两处正本：`plugin/scripts/throughput-ab.ts` 的 `BASELINE_WINDOW` 常量，以及冻结 artifact `docs/analysis/execution-throughput-profile-72h.json/.md`（用 `execution-throughput-profile.ts --end 2026-12-12T17:00:00Z --window-hours 72` 重新生成；artifact 的 window 必须与常量逐字相等，否则 producer 的 control 会 `artifact-window-mismatch`）。

## Contract

measure phase2-window = `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/phase2.json --json` 输出里的字段 baseline.windowStart, baseline.windowEnd, candidate.windowStart
band phase2-window = `baseline.windowStart === "2026-12-09T17:00:00.000Z"` 且 `baseline.windowEnd === "2026-12-12T17:00:00.000Z"` 且 `candidate.windowStart >= baseline.windowEnd`
invariant arms-disjoint = AC-970 的两臂不重叠在重测后仍成立；护栏判据的阈值/字段语义逐字未变
invoke `node --test plugin/test/throughput-ab.test.mjs`
control 把 `BASELINE_WINDOW.endIso` 改回旧值而 artifact 不动 ⇒ producer 的输出 `evaluated:false` 且 `reasons` 含 `baseline-artifact-window-mismatch`（⛔ 不是 exit 1：producer 的 exit 0 只表示「写出了载体」，评估失败以 evaluated/reasons 表达；实测 2026-12-12T17:18Z 已得到该读数），证明两处必须一起改
resume n/a: 本任务不改 driver 生命周期或轮次续跑状态

## AC

- [ ] AC1 常量更新：`BASELINE_WINDOW = { startIso: "2026-12-09T17:00:00.000Z", endIso: "2026-12-12T17:00:00.000Z", hours: 72 }`；贴 `git diff`。
- [ ] AC2 artifact 重生成：`node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts --project quay=<root> --end 2026-12-12T17:00:00Z --window-hours 72 --out-json docs/analysis/execution-throughput-profile-72h.json --out-md docs/analysis/execution-throughput-profile-72h.md`；artifact 的 window 与常量逐字相等，贴读数。
- [ ] AC3 真实重测（任务 worktree 内，真实 git 历史）：跑 producer `--out <worktree>/.quay/throughput-ab.json`，贴 `baseline.windowStart/End`、`candidate.windowStart/End`、`candidate.landedTasks`；断言 `candidate.windowStart >= baseline.windowEnd`（AC-970）。⛔ 不要求 worker 写主检出载体。
- [ ] AC4 四条 gate 重跑：`goal gate AC-973/975/976/977`，贴 verdict；如实报告新候选臂样本不足导致的 not-evaluable/fail（⛔ 不得为换绿改阈值或补样本）。
- [ ] AC5 回归：`node --test plugin/test/throughput-ab.test.mjs` exit 0（fixture 若钉住旧窗口，按符号/新窗口更新）；scoped 门 + 机械 fan-in 绿。
- [ ] AC6 护栏语义未变：`git diff` 证明只改 `BASELINE_WINDOW` 常量、artifact 与测试 fixture，不改 `buildGuardrails` 的阈值/字段。

## DoD

- AC1–AC6 全绿；AC-970 两臂不重叠。
- 落地后由 manager 会话在主检出重测一次并把读数贴进本任务（生产载体只能由主检出/例程写；worker 不越界）。
- **新 phase 的候选臂从 0 开始**：AC-968/973 在样本成熟前会 fail/not-evaluable；这是分阶段设计的预期态，⛔ 不宣称 goal achieved，也不放宽任何判据。

## Touches

- plugin/scripts/throughput-ab.ts
- docs/analysis/execution-throughput-profile-72h.json
- docs/analysis/execution-throughput-profile-72h.md
- plugin/test/throughput-ab.test.mjs
- tasks/gap-goal918-phase2-baseline-refreeze.md

## Dark Axis

该轴仍暗,理由:本次只改冻结基线窗口常量与其 artifact，不改护栏/指标的判定语义，不新增依赖边或并发行为，无独立 L_D / L_G 读数可采。