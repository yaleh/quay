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

- [ ] `node scripts/analysis/goal925-measurement-contract.mjs --check` exits 0 only when the report is reproducible from named real production carriers, contains a positive real-carrier reading, and the missing-input and forbidden frozen-task/same-task-A-B negative arms are detected; unsupported readings are explicitly `NOT-EVALUATED`.
- [ ] The same check reports primary P50 and diagnostic P90/P95 with the declared cohort and strata semantics, and does not invent a numeric improvement threshold or treat supply, arrival, or pool covariates as delivered-task latency.
- [ ] The checker verifies that its contract is read-only and does not require task freezing, task injection, same-task A/B, or production behavior/configuration changes.

## Definition of Done

The report and checker can be rerun against named real carriers, and every emitted measurement traces to source records and documented event-selection rules. Missing, unjoinable, abandoned, and not-landed cases remain explicit rather than being imputed as zero or silently dropped. No production dispatch/configuration behavior changes and no unsupported target threshold or causal claim is introduced.

## Touches

- scripts/analysis/goal925-measurement-contract.mjs (new)
- docs/analysis/goal925-measurement-contract.json (new)
- tasks/gap-goal925-typical-delivery-measurement-contract.md