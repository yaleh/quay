---
id: gap-model-batch-quality-judge
title: "GOAL-929 quality judge: three-arm claim/entity correctness comparison on
  a fixed section set"
status: ready
labels:
  - gap
  - model-batch
parent: null
children: []
extra:
  schema: execution
  priority: P0
depends_on:
  - gap-model-batch-direct-transport
  - gap-model-batch-prompt-granularity
goal_ac: AC-1084
---
## Proposal

Counts of claims/entities/openQuestions are not correctness. Before any direct rollout, compare Claude Code, direct base and direct conservative-prefix extraction on the same fixed section set and judge claim/entity/open-question correctness, not just counts.

## Plan

1. Build `scripts/analysis/goal929-quality-judge.mjs` that reads existing benchmark/extraction carriers and a report.
2. Compare three arms on a fixed section set: Claude Code, direct base, direct + conservative prefix; record sample size, per-section differences, rubric, missing/not-evaluated rows and a pass/fail decision.
3. `--check` must fail on missing arm evidence, non-evaluated rows or a failing correctness gate; it must not use counts alone as correctness.
4. Write the report artifact; do not switch production transport.

## Acceptance Criteria

- [ ] `node scripts/analysis/goal929-quality-judge.mjs --check` exits 0 only with all three arms, a named fixed section set, a judge rubric and a pass decision; missing/not-evaluated rows make it exit 3 or 1, not pass.
- [ ] The report records per-section correctness/differences and does not assert quality from claims-count alone.
- [ ] A negative control (missing arm or failing arm) is rejected.

## DoD

- [ ] Quality report and checker are reproducible; no production transport switch.
- [ ] The result is an explicit pass/fail gate for T6 rollout.

## Touches

- scripts/analysis/goal929-quality-judge.mjs (new)
- docs/analysis/goal929-quality-judge.json (new)
- tasks/gap-model-batch-quality-judge.md

## ADR-007 暗轴记录

该轴仍暗,理由:本任务只新增只读 judge 脚本/报告，不改变生产 import 边或执行路径，L_D/L_G 不适用也未被测量。
