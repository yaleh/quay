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

- [x] `node scripts/analysis/goal925-window-reconciliation.mjs --check` exits 0 only when it reproduces an accepted ready-to-done cohort from real records in one named continuous natural window, reports its intersection cohort and every exclusion, and publishes n, coverage, P50/P90/P95, right-censoring, and quality readings.
- [x] The check recomputes stage marginals and the same-task joined path separately, joins only stages with valid identities, and records missing or ambiguous joins as `NOT-EVALUATED`; it never sums marginal percentiles to reconstruct the delivery P50.
- [x] Positive and negative controls detect missing and repeated identities and artifact drift; a missing/invalid join cannot be presented as a joined reading, and the checker does not introduce a numeric target threshold, task freeze/injection, same-task A/B, production change, or causal claim.

## Definition of Done

The report and checker rederive one real accepted cohort and its stage readings from named authoritative carriers and the prerequisite audits, with reproducible window boundaries, complete exclusions, and explicit coverage and censoring. Marginal and joined readings remain distinct, invalid joins remain `NOT-EVALUATED`, and no target threshold is invented. Only read-only report/checker artifacts are added; production configuration, behavior, task supply, and carrier writers are untouched.

## Verification (2026-12-21)

- `node scripts/analysis/goal925-window-reconciliation.mjs --check` → **exit 0** (re-derives the whole committed report from the frozen rows, re-reads 6 source anchors, runs 15 control arms); `--selfcheck` → exit 0 with **15/15** controls OK. Artifact: `docs/analysis/goal925-window-reconciliation.json` (15 committed controls, all `ok:true`).
- **Window** (selected before any reading, by declared rule): `utc-day:2026-12-20` = UTC `[2026-12-20T00:00:00.000Z, 2026-12-21T00:00:00.000Z)`, 24 h, half-open. Rule re-checked on every `--check`: the latest complete UTC day fully covered by every composing carrier — events `2026-10-08T23:30:43.072Z .. 2026-12-21T04:41:16.488Z`, worker `2026-08-23T07:54:29.704Z .. 2026-12-21T04:40:17.999Z`, fan-in trace `2026-09-16T11:43:40.972Z .. 2026-12-21T04:42:15.513Z`. Non-composing `landing` is declared `tail-truncated` (`missingTailMs=5782875`) and is never counted as full coverage.
- **Accepted ready-to-done cohort** (done flip `actor.kind=fan-in` + `evidence.commit`, ready entry = first `to=ready` of the episode): **n=47** deliveries on 47 tasks, **coverage 47/53 = 0.886792**, **P50 5,784,421 ms** · P90 22,739,123 · P95 29,115,736 (min 1,580,298 / max 43,039,152). Exclusions named and counted: 6 `unjoinable-start`, 0 `non-positive-duration`, 0 `done-not-accepted`, 0 `accepted-without-commit`, 1 `accepted-after-window`, 0 `accepted-before-window`, 0 deliveries whose episode started before the window.
- **Right-censoring**: 0 in-window episodes were still in `ready` at the window end (the 3 in-window episodes that never reached an accepted done were withdrawn to `needs-human`, reported under exclusions); 3 episodes that started **before** the window are reported apart (`predatingWindow`), never folded into this cohort. A censored row carries `ageMs` and `deliveryMs:null` — the control injects one and proves it cannot read as 0 ms.
- **Stage marginals** (each on its OWN carrier and population, never added): `queue-wait` n=47/47 P50 310,517 · `worker-session` n=34/66 P50 942,285 (32 NOT-EVALUATED: 28 `adopted_after_exit` + 4 no field) · `fan-in` n=19/47 P50 1,315,172 · `suite-admission-wait` n=73/73 P50 591,648 · `suite` n=58/58 P50 888,906 · `post-acceptance-fan-in-tail` n=19/19 P50 37,847 · `landing` **NOT-EVALUATED** (20 branch-level rows, 0 task identities).
- **Same-task joined path** (valid identity = task + exactly one attempt dispatched in `[ready, done]` + ready ≤ dispatch ≤ exit ≤ done): **n=19/47, coverage 0.404255**; stage P50s queue-wait 347,300 · worker-session 1,231,983 · fan-in 1,315,172. NOT-EVALUATED by cause: 13 `ambiguous-attempt-identity` (sequential retries — no per-attempt identity may be fabricated), 15 `missing-worker-exit` (28 `adopted_after_exit` / 4 no-field across the carrier). Trace corroboration 17/19 measured (2 excluded for `repeated-fan-in-run-identity`); boundary ordering 19/19 on all three pairs.
- **Marginal ≠ joined**: the forbidden marginal-P50 sum is **2,567,974 ms** vs delivery P50 **5,784,421 ms** (difference −3,216,447), published as `forbiddenReconstruction` with `usedForDelivery:false`; a control reds the check if the delivery P50 ever equals it.
- **Intersection cohort**: 19 tasks hold both a delivery and a valid joined path; 28 are delivery-only; 0 joined-only; the all-carriers intersection (delivery + unique attempt + trace + suite + admission) is **15 tasks** and is measured (`state: measured`).
- **Cross-carrier drift**: fan-in trace suite span vs the verification round's own `durationMs` — 24 paired tasks, delta P50 **20,552 ms** (P90 21,196 / P95 21,363), **24/24 non-negative**, range 19,588–21,795 ms; fan-in trace pre-flip span vs the attempt interval — 17 pairs, delta P50 567,604 ms.
- **Identity quality**: 66 frozen attempts (66 dispatched in window), 1 distinct `run_id` (`wk-prod-anchor`), **`usedRunIdAsJoinKey:false`** — a control equalises two ambiguous attempts' `run_id` and the join count does not move; 0 duplicate `(task, dispatch_at)` identities; 0 malformed carrier lines.
- **Negative arms** (each on a `/tmp` copy, never the committed artifact): absent artifact → exit 3; tampered delivery P50 → exit 1; joined n tampered on an unjoinable row → exit 1; injected numeric `threshold` → exit 1; `forbiddenEvidence.sameTaskAb=true` → exit 1; tampered frozen `worker_exited_at` → exit 1 with `RE-DERIVATION-DRIFT` at every dependent path. No task was frozen or injected, no A/B was run, no production writer/config was touched, and no causal claim is made.

## ADR-007

- L_G import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 (files=809 edges=2501 value=2278/type=223 kernelChecked=true violations=0 retiredShimHits=0 gateLayerViolations=0; `node --experimental-strip-types plugin/scripts/import-graph-check.ts --root <worktree>`). The deliverable adds one read-only analysis script plus its frozen JSON artifact: the script imports only `node:` builtins and the existing `goal925-stage-coverage.mjs` helpers, is imported by nothing, and touches no product module, so it adds no package dependency edge and no cycle — the L_G/L_D baseline is unchanged (`headBaseline {valueSccs:0,typeSccs:0,reverseEdges:0}`).

## Touches

- scripts/analysis/goal925-window-reconciliation.mjs (new)
- docs/analysis/goal925-window-reconciliation.json (new)
- tasks/gap-goal925-same-window-delivery-stage-reconciliation.md
