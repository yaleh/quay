---
id: gap-meta-guardrailviolations
title: GOAL-918 的 goal 级处置必须由载体自身派生 guardrailViolations（AC-986 目前无人产出该字段）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-986
---
## Finding
AC-986 读 .quay/throughput-ab.json 的 goalOutcome.guardrailViolations，但生产者 plugin/scripts/throughput-ab.ts 从不写该字段；四条护栏臂已读 fail 而 goal 级结论块不点名它们，且没有任何任务认领 AC-986。

本轮读数（divergences[6].reason）= `"acceptance failed (exit 1) — goal-level outcome not reconciled with the carrier guardrails: goalOutcome.guardrailViolations is not an array — the carrier reports [\"firstLandingRate\",\"humanInterventionPerLandedTask\",\"regressionPerLandedTask\",\"workerRoundsPerTaskP95\"] as failing and the goal-level conclusion names none of them"`，采于 2026-12-15T07:55:17Z，由 meta-driver 机械采集。
涉及机制关键词：`guardrailViolations`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` ⇒ 两臂都测：guardrails.verdicts 含 fail 臂 ⇒ producer 的 goalOutcome 输出 guardrailViolations 等于该违例臂集合且 verdict 不为 achieved；无违例臂 ⇒ 该数组为空且不约束 verdict。下一次刷新轮次后 AC-986 的生产判据随之转绿。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 判据实跑（worktree）：`node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs` ⇒ tests 6 / pass 6 / fail 0。六臂：fail 臂点名并禁 achieved、无违例臂为 `[]` 且仍 achieved、未测臂为 `null`、翻转两向、AC-986 真实 criterion 正臂、achieved 不受空数组约束。
- 变异负控（判据能取假）：把 `const guardrailViolations = opts.guardrails.evaluated ? guardrailBreaches : null;` 改回修复前形态（恒 `null`）⇒ 同一文件 5/6 red；恢复后 sha256 与备份一致且 6/6 绿。
- 生产口径实跑：`node --experimental-strip-types plugin/scripts/throughput-ab.ts --root /data/home/yale/work/quay --out /tmp/... --no-write --json` ⇒ `goalOutcome.guardrailViolations = ["firstLandingRate","humanInterventionPerLandedTask","regressionPerLandedTask","workerRoundsPerTaskP95"]`（与 `inputs.guardrailBreaches` 同源一致），`verdict=not-achieved`，reason 点名四条违例臂。
- 真实 criterion：把该 carrier 放进临时 `.quay/throughput-ab.json`，执行 goals/AC-986 的 criterion ⇒ exit 0，输出 `{"violations":[...4],"verdict":"not-achieved","reconciled":true}`；同一 doc 去掉字段 ⇒ exit 1（`guardrailViolations is not an array`），即修复前形态被该判据真实拒绝。
- 无并行机制：只改既有生产者 `buildGoalOutcome`（`input.guardrailBreaches` 的同一段派生提升为顶层字段），未新增第二个计数或第二条判定路径。
该轴仍暗,理由:本次只改 plugin/scripts 的 goalOutcome 派生与一个测试文件，未改包依赖结构（无新增跨包 import、无新环、无 god-package 变化）

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs`
- `tasks/gap-meta-guardrailviolations.md`