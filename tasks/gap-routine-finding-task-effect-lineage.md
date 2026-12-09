---
id: gap-routine-finding-task-effect-lineage
title: Report direct lineage from routine findings to post-merge effect
status: todo
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-discovery-report-typed-outcome-classification
---
## Proposal
Extend the closed-loop report with reportable direct lineage from each routine finding and filing record to the corresponding task, task lifecycle, worker/fan-in/gate, merge, and post-merge effect. Choose and document one source path: read routine carriers directly or consume the Portfolio projection; do not silently duplicate sources. Define a stable, non-empty `concept_key` across scans. If identity cannot be derived, emit explicit `not-evaluated` and never use `<none>` as an identity. At authoring time, the four named recent findings are two done (`store-listwithmalformed-four-copies`, `local-recursive-walkers`) and two ready (`git-wrapper-eight-contracts`, `god-package-kernel-domain-vs-primitives-mix`); report that live state honestly rather than calling the chain closed.

## Plan
Implement the chain as independently readable links and add a fixture for every missing link: finding, filing/task join, lifecycle, worker/fan-in/gate, merge, and post-merge effect. Include positive controls with each link present. For each of the four real findings, show its own task ID and current lifecycle state; a missing record or join must remain explicitly unevaluated. Keep both report negative controls: deleting `kind` in one mutated fixture and, separately, breaking the finding-to-task join must each return explicit `not-evaluated` or failure, never closed/pass.

## AC
- [ ] The report declares whether it reads routine carriers directly or consumes a Portfolio projection, documents that choice at the read boundary, and exposes each lifecycle/link state separately for finding, filing/task, task lifecycle, worker/fan-in/gate, merge, and post-merge effect. Fixtures cover each link missing and present; missing evidence never becomes closed/pass.
- [ ] Across two scans of the same concept, the report emits the same non-empty `concept_key`; where a fixture cannot derive identity it emits explicit `not-evaluated`, and no output treats `<none>` as an identity. Deleting `kind` from a report fixture yields explicit `not-evaluated` or failure; in a separate mutation, breaking the finding-to-task join yields explicit `not-evaluated` or failure. Neither mutation may return closed/pass.
- [ ] Run the exact report command from the task worktree and save before/after JSON plus exit statuses at `docs/analysis/evidence/gap-routine-finding-task-effect-lineage-closed-loop-before.json` and `docs/analysis/evidence/gap-routine-finding-task-effect-lineage-closed-loop-after.json`: `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json`. The after report must identify each of the four named findings individually and match current task status: two done and two ready at authoring, with no claim that ready tasks are closed.

## DoD
- [ ] The report reads real routine/filing carriers and real task lifecycle, worker/fan-in/gate, merge, and post-merge effect evidence; commit the implementation and tests and retain tracked before/after JSON from the specified task-worktree command.
- [ ] Run the report against real production carriers after landing and verify each of the four named findings individually, including the actual current lifecycle and effect state. Fixture coverage alone is insufficient; both negative controls must still fail closed through the shipped report code.

## Touches
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/scripts/probe-routine.ts`
- `plugin/scripts/routine-file-gate.ts`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `docs/analysis/evidence/gap-routine-finding-task-effect-lineage-closed-loop-before.json` (new)
- `docs/analysis/evidence/gap-routine-finding-task-effect-lineage-closed-loop-after.json` (new)
- `tasks/gap-routine-finding-task-effect-lineage.md`