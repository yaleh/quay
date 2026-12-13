---
id: gap-architecture-analysis-residual-disposition-audit
title: Audit architecture-analysis re-filings against accepted residuals and regrowth
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal
The done-only handling in `routine-file-gate` intentionally allows a finding to be filed again: a completed task alone does not prove that its metric residual was explicitly accepted or remains fixed. This task audits whether real later architecture findings are the same metric/scope explicitly accepted as a residual by an earlier task, or instead represent regrowth or a new threshold violation. The audit is report-only and must not change filing, deduplication, or suppression behavior. Use Quay history and, as external evidence only, the already discussed claudecodeui consumer records; do not add claudecodeui files to Quay Touches or copy its `architecture-ratchet` into Quay. This is related to the completed routine lineage/effect report task `gap-routine-finding-task-effect-lineage`, but is a distinct historical disposition audit.

## Plan
Join routine finding and filing records with the referenced task state, task AC/Disposition, and the existing post-merge-effect report. Enumerate every candidate re-filing in a declared source window and compare metric dimensions separately. Classify each candidate as `regrowth/new violation`, `same accepted residual`, `new metric/scope`, or `not-evaluated`; include source line or record, task ID/status, concept key, and metric/scope evidence. Include rate/action rejection records where relevant and reconcile counts against the source carriers. Keep the hooks regrowth control actionable when it exceeds the previously stated `<10,000 LOC` cap, and do not call an owner-central residual a new split merely because its owner remains central. Do not introduce arbitrary cutoffs. End with a recommendation on whether a structured residual-disposition mechanism is warranted and the evidence-based condition that would reopen this conclusion.

## AC
- [ ] A reproducible audit artifact at `docs/analysis/evidence/architecture-analysis-residual-disposition-audit.json` (new) records the exact command and input window, source carriers, referenced task IDs and statuses, concept keys, metric/scope values, and each candidate classification.
- [ ] The candidate set is complete relative to the artifact's declared source window, includes relevant rate/action rejections, and reports counts that reconcile to the corresponding carrier rows; the artifact identifies its source-line/record selection rule so another run can reproduce the same set.
- [ ] Every `same accepted residual` classification cites the exact earlier task AC/Disposition and demonstrates the same metric and logical scope. If that match cannot be established from the evidence, the candidate is `not-evaluated` or `regrowth/new violation`, never silently suppressed.
- [ ] The hooks regrowth negative control remains actionable when it exceeds the prior `<10,000 LOC` cap, while an owner-central accepted residual is not classified as a new split solely because ownership remains central; neither result changes filing or dedup behavior.
- [ ] The report conclusion explicitly states whether an implementation follow-up is justified and gives a reopening condition. If the audit verifies no accepted-residual re-filing, it recommends no code change.

## DoD
- [ ] The audit is reproducible from actual Quay carrier/task history and retains a real evidence report listing the full candidate set, reconciled counts, sources, and classifications; fixture-only output does not satisfy this criterion.
- [ ] The conclusion is traceable to the reported candidates and does not change `routine-file-gate`, filing behavior, deduplication, or suppression behavior.

## Touches
- `docs/analysis/evidence/architecture-analysis-residual-disposition-audit.json` (new)
- `tasks/gap-architecture-analysis-residual-disposition-audit.md`