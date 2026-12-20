---
id: gap-goal925-typical-delivery-measurement-contract
title: GOAL-925 典型交付时长测量契约（真实任务，不冻结、不做同任务 A/B）
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1028
---
## Proposal

Define a reproducible, read-only measurement contract for typical delivered-task latency using real Quay production carriers. The primary duration starts at the first qualifying `ready` event and ends at the accepted done-flip on the target branch. The contract must explicitly define how ready re-entry, retries, missing or unjoinable events, abandoned work, and work that never lands are represented; none may silently become a zero-duration accepted delivery.

Use P50 as the primary summary and P90/P95 as diagnostics. Report strata for changed-line count, declared Touches, and test tier. Supply, arrival, and pool conditions are covariates only, not substitutes for delivered-task latency. Do not freeze tasks, inject tasks, require same-task A/B, or change production behavior. Do not propose a numeric improvement threshold until the baseline and cohort weighting are established and a human approves it.

## Plan

1. Inspect the existing production-profile readers and the authoritative event carriers, confirming their field and timestamp semantics from the current repository rather than relying on copied readings.
2. Define the cohort, start/end event selection, retry and re-entry treatment, exclusion rules, strata, quantile convention, and explicit `NOT-EVALUATED` states for absent or unjoinable evidence.
3. Implement the report producer and `--check` mode in the declared files. Include a positive reading from real carriers and negative controls for missing inputs and any contract requiring frozen tasks or same-task A/B.
4. Verify parser behavior and negative controls; record which production readings are supported and which remain `NOT-EVALUATED` because current carrier coverage is inadequate.

## Acceptance Criteria

- [x] `node scripts/analysis/goal925-measurement-contract.mjs --check` exits 0 only when the report is reproducible from named real production carriers, contains a positive real-carrier reading, and the missing-input and forbidden frozen-task/same-task-A-B negative arms are detected; unsupported readings are explicitly `NOT-EVALUATED`.
- [x] The same check reports primary P50 and diagnostic P90/P95 with the declared cohort and strata semantics, and does not invent a numeric improvement threshold or treat supply, arrival, or pool covariates as delivered-task latency.
- [x] The checker verifies that its contract is read-only and does not require task freezing, task injection, same-task A/B, or production behavior/configuration changes.

## Definition of Done

The report and checker can be rerun against named real carriers, and every emitted measurement traces to source records and documented event-selection rules. Missing, unjoinable, abandoned, and not-landed cases remain explicit rather than being imputed as zero or silently dropped. No production dispatch/configuration behavior changes and no unsupported target threshold or causal claim is introduced.

## Verification

All commands run from the task worktree (commit `analysis: GOAL-925 typical delivery measurement contract + real-carrier reading`).

- `node scripts/analysis/goal925-measurement-contract.mjs --check` → exit 0. Prints n=906, p50=3137985 ms, p90=24980944 ms, p95=114514031 ms, cohortDeliveries=906, unjoinable=17, censoring `{open-at-carrier-end:179, withdrawn-todo:0, withdrawn-needs-human:6, withdrawn-superseded:6, done-not-accepted:0, unclassified:0}`, 12 negative arms, live `not-evaluated` (the live arm requires `--live-root`; see the next bullet).
- `node scripts/analysis/goal925-measurement-contract.mjs --check --live-root /data/home/yale/work/quay` → exit 0, `live.state=reproduced`, `rawSha256Match=true`, `missing=0`, `added=0`: the live `.quay/task-status-events.jsonl` re-derives the committed reading exactly from 2536 frozen transitions (3462 rows read, 926 creation rows excluded by the declared selection).
- Negative controls (same checker, `--root /tmp/g925neg` so nothing in the repo is touched): GREEN baseline exit 0; tampered artifact (`primary.value=1`, `targetThreshold=0.1`) exit 1 naming both the threshold and the non-re-derivable reading; absent artifact exit 3 `NOT-EVALUATED`.
- `node scripts/analysis/goal925-measurement-contract.mjs --selfcheck --json` → `ok:true`, 12/12 arms fire: missing-input, unjoinable-not-zero, done-not-accepted, frozen-cohort, same-task-ab, injected-tasks, threshold-injected, covariate-as-latency, reading-tamper, censoring-unclassified, read-only-mutation, bucket-boundary.
- Reading (real carriers, window `2026-10-08T23:30:43.072Z .. 2026-12-20T17:15:20.042Z`, 72.74 d): P50 = 52.3 min, P90 = 6.94 h, P95 = 31.8 h, max = 873.7 h; 906 accepted deliveries out of 923 fan-in done-flips (17 unjoinable, cause `no-ready-event-in-episode`, never a 0-duration delivery), plus 191 never-landed episodes (179 open-at-carrier-end, 6 withdrawn-needs-human, 6 withdrawn-superseded).
- Strata: `touches` 906/906 covered — 1-3 P50 0.71 h (n=294), 4-8 P50 0.83 h (n=450), >8 P50 1.50 h (n=161); `changedLines` 200/906 (retention-truncated, the fan-in carrier only reaches 2026-12-14) — 1-50 P50 0.70 h, 51-200 0.62 h, 201-800 0.93 h, >800 1.48 h; `testTier` 39/906 (retention-truncated, verification-round carrier covers 1.5 d) — P/M/P+M/full all evaluated (n=5/13/10/11). The two partial strata are recorded in `notEvaluated` with their counts and causes, not imputed.
- Covariates: `readyArrivalsPerDay` over 51 UTC days and `poolDepthPerDay` over 4 UTC days, both `role:covariate`, `usedInPrimary:false`; the pool carrier's 4-day retention is recorded as a `NOT-EVALUATED` cause rather than zero-filled days.
- No numeric improvement threshold exists: `contract.targetThreshold: null`, `thresholdRequiresHumanApproval: true`, and `thresholdViolations` rejects any numeric value or `improvement*/target*` key.

## ADR-007

- 该轴仍暗,理由:本任务只新增一个只读分析脚本和一份证据工件,不新增/改变 packages/ 的包依赖或导入边,L_D/L_G 结构轴既不适用也未被测量。

## Touches

- scripts/analysis/goal925-measurement-contract.mjs (new)
- docs/analysis/goal925-measurement-contract.json (new)
- tasks/gap-goal925-typical-delivery-measurement-contract.md