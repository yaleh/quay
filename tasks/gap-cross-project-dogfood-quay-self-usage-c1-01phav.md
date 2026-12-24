---
id: gap-cross-project-dogfood-quay-self-usage-c1-01phav
title: "[cross-project dogfood] ProducerBinding carries no
  intervalMinutes/producerStaleSince and report-refresh-routine never writes
  them, so a…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-2306164-1798118060850-01phav` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: ProducerBinding carries no intervalMinutes/producerStaleSince and report-refresh-routine never writes them, so a producer-staleness gate reads UNMET after any producer change.

**Quay-side components**: `packages/quay/src/report/report-goal-carrier.ts`, `plugin/scripts/report-refresh-routine.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `tasks/gap-ac1049-report-carrier-producer-stale-deadline.md:22` — `ProducerBinding` only four keys `{producerPath, producerSha, reason, rule}` ... 全仓 `producerStaleSince` 只出现在判据记录 ... 没有任何写入方，也没有任何读取方
- `packages/quay/src/report/report-goal-carrier.ts:313` — export interface ProducerBinding { producerPath; producerSha; reason; rule } — four keys, no intervalMinutes/producerStaleSince
- `plugin/scripts/report-refresh-routine.ts:1724` — const producerForces = before.state === "ok" && (before.producerBindingState !== "bound" || before.producerSha !== onDiskProducerSha); — observes the mismatch but never persists a deadline into the carrier

- round: `cpd-2306164-1798118060850-01phav` (record `cross-project-dogfood@cpd-2306164-1798118060850-01phav::c1`)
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
- `packages/quay/src/report/report-goal-carrier.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-01phav.md`
