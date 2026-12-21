---
id: gap-goal925-same-window-delivery-stage-reconciliation
title: GOAL-925 同一自然窗口的交付 cohort 与阶段读数复算对账
status: ready
labels:
  - gap
  - investigation
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-goal925-worker-and-fanin-attempt-join-audit
  - gap-goal925-suite-main-tail-accounting
goal_ac: AC-1032
---
## Proposal

<!-- dedup-ref --> Related but distinct from the completed GOAL-925 delivery measurement contract (`gap-goal925-typical-delivery-measurement-contract`) and stage-carrier coverage audit (`gap-goal925-stage-carrier-coverage`): this task recomputes accepted delivery and stage readings on one shared natural window and reports their intersection, rather than reusing broad-window marginals. After the worker/fan-in attempt audit and suite-tail audit, rederive accepted ready-to-done P50 and stage readings for one continuous natural production window. Name the intersection cohort and every exclusion. Keep stage marginals separate from the same-task joined path; never sum marginal percentiles to reconstruct delivery P50. Join only stages with valid identities. Publish coverage, n, P50/P90/P95, right-censoring, and quality readings; any missing join remains `NOT-EVALUATED`. Do not freeze or inject tasks, run same-task A/B, change production configuration or behavior, or make causal claims.

## Plan

1. Consume the authoritative records/readers and reports from the AC-1030 and AC-1031 audits; verify source definitions and identities rather than trusting copied summaries.
2. Select a fully evidenced continuous natural window from carrier intersections and define the accepted ready-to-done cohort, the same-task joined path, and every exclusion and censoring rule.
3. Recompute per-stage marginals separately from the joined path; report coverage, n, P50/P90/P95, right-censoring, quality readings, and all `NOT-EVALUATED` causes without combining marginal percentiles.
4. Add negative arms for missing and repeated identities and artifact drift; ensure all source and report operations are read-only and no target threshold is introduced.

## Acceptance Criteria

- [ ] `node scripts/analysis/goal925-window-reconciliation.mjs --check` exits 0 only when it reproduces an accepted ready-to-done cohort from real records in one named continuous natural window, reports its intersection cohort and every exclusion, and publishes n, coverage, P50/P90/P95, right-censoring, and quality readings.
- [ ] The check recomputes stage marginals and the same-task joined path separately, joins only stages with valid identities, and records missing or ambiguous joins as `NOT-EVALUATED`; it never sums marginal percentiles to reconstruct the delivery P50.
- [ ] Positive and negative controls detect missing and repeated identities and artifact drift; a missing/invalid join cannot be presented as a joined reading, and the checker does not introduce a numeric target threshold, task freeze/injection, same-task A/B, production change, or causal claim.

## Definition of Done

The report and checker rederive one real accepted cohort and its stage readings from named authoritative carriers and the prerequisite audits, with reproducible window boundaries, complete exclusions, and explicit coverage and censoring. Marginal and joined readings remain distinct, invalid joins remain `NOT-EVALUATED`, and no target threshold is invented. Only read-only report/checker artifacts are added; production configuration, behavior, task supply, and carrier writers are untouched.

## Touches

- scripts/analysis/goal925-window-reconciliation.mjs (new)
- docs/analysis/goal925-window-reconciliation.json (new)
- tasks/gap-goal925-same-window-delivery-stage-reconciliation.md