---
id: gap-cross-project-dogfood-quay-self-usage-c2-up7h5g
title: "[cross-project dogfood] claim-task.ts:997 folds an ambiguous marker push
  into 'rejected', so admitMain prints 'already-claimed: another machine…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-18193-1798855927883-up7h5g` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: claim-task.ts:997 folds an ambiguous marker push into 'rejected', so admitMain prints 'already-claimed: another machine claimed the marker first' and a host with no network skips a task nobody claimed.

**Quay-side components**: `plugin/scripts/claim-task.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `/data/home/yale/work/quay/plugin/scripts/claim-task.ts:997` — return outcome === "definite-failure" ? "definite-failure" : "rejected";
- `/data/home/yale/work/quay/plugin/scripts/claim-task.ts:1307` — process.stdout.write(`already-claimed: task/${candidateId} marker push rejected on ${remote} (another machine claimed the marker first)\n`);
- `/data/home/yale/work/quay/tasks/gap-claim-task-check-touches-assert-unknown.md:38` — 生产上，一台建不了线程的机器会认为任务已被别人认领，从而跳过它。
- `/data/home/yale/work/quay/tasks/gap-claim-task-check-touches-assert-unknown.md:44` — develop 最近 20 条 conclusion=failure 的 CI run 中，6 条带 /plugin/test/claim-task.test.mjs passed=false

- round: `cpd-18193-1798855927883-up7h5g` (record `cross-project-dogfood@cpd-18193-1798855927883-up7h5g::c2`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [ ] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [ ] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Touches
- `plugin/scripts/claim-task.ts`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c2-up7h5g.md`
