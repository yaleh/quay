---
id: gap-routine-effect-metric-postmerge
title: Extend routine effect prediction to verify the original architecture
  metric after merge
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal
The existing routine lineage/effect report already supports `concept_recurs_after_merge` and explicit not-evaluated outcomes. The remaining scope is to compare the original numeric architecture criterion after merge (for example package files/entities, fan-in/out, or a duplication group) using the same logical source scope and a compatible instrument/version. Same-concept non-recurrence is not evidence that the original metric reached its target; recurrence remains an independent sub-reading. <!-- dedup-ref --> Related-but-distinct from completed `gap-routine-finding-task-effect-lineage` and `gap-architecture-analysis-effective-schedule-contract`: this extends the existing lineage/effect report and does not rebuild finding-to-task-to-merge plumbing.

## Plan
Extend the existing typed Effect Prediction contract in `plugin/scripts/routine-file-gate.ts` and its `plugin/scripts/discovery-closed-loop-report.ts` consumer while preserving the current schema compatibly. Represent the original metric, comparator/target, logical scope identity, provenance, and post-merge reading; do not require regenerated scope keys to be identical when they identify the same logical scope. Unknown metrics, missing post-merge scans, incompatible source scope, and incompatible instrument versions must remain distinct explicit not-evaluated outcomes. Cover the metric predicate and threshold, regenerated-key/same-scope identity, scope/version mismatch, and recurrence independently from metric result. Reuse existing readers and carriers; add no scanner and copy no consumer-repository ratchet into Quay.

## AC
- [ ] The shipped report keeps `concept_recurs_after_merge` unchanged and independently visible beside the metric-effect result; a fixture or real report comparison asserts both fields independently.
- [ ] A metric prediction containing a numeric value, comparator/target, logical scope identity, and provenance is compared with a post-merge reading. The report emits distinct confirmed, refuted, and not-evaluated states, demonstrated by positive, negative, and unevaluable cases in `plugin/test/discovery-closed-loop-report.test.mjs`.
- [ ] A negative-control fixture where the same concept key is absent but the original metric remains outside its target does not produce prediction-confirmed; a second fixture changes the generated scope key while retaining the same logical scope and metric and proves the reading remains available.
- [ ] Fixtures with a missing post-merge scan, incompatible scope/source set, incompatible instrument version, and unknown metric each emit an explicit not-evaluated reason and never emit confirmed or clean.
- [ ] Run `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json` against the real Quay routine/task/carrier/lifecycle inputs and retain its output at `docs/analysis/evidence/gap-routine-effect-metric-postmerge-report.json` (new). Current rows without a post-merge scan may remain not-evaluated; this criterion does not require a future scan after this task's own merge.

## DoD
- [ ] The typed prediction contract, report consumer, and regression tests land with backward-compatible existing recurrence output and independent metric-effect states.
- [ ] The shipped report reads real task, routine-carrier, and lifecycle evidence with the richer metric-effect shape, and a retained real report does not claim confirmed effect for rows without a post-merge reading.

## Touches
- `plugin/scripts/routine-file-gate.ts`
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/test/routine-file-gate.test.mjs`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `docs/analysis/evidence/gap-routine-effect-metric-postmerge-report.json` (new)
- `tasks/gap-routine-effect-metric-postmerge.md`