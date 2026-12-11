---
id: gap-cross-project-dogfood-quay-self-usage-c1-5ibcgo
title: "[cross-project dogfood] Quay's ready-pool-check flags AC text containing
  '落地后' as executor-unsatisfiable even when it is only a deadline bound…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-1219726-1796982294586-5ibcgo` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: Quay's ready-pool-check flags AC text containing '落地后' as executor-unsatisfiable even when it is only a deadline bound ('不晚于落地后 30 天'), parking a satisfiable task needs-human.

**Quay-side components**: `plugin/scripts/ready-pool-check.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired.md:69` — AC4（机制落点）只改 MANIFEST `adjudicated[]`：把 7 条 `reviewAfter` 续期到新日期（晚于落地时刻、不晚于落地后 30 天）；… 贴 `git diff`。
- `tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired.md:97` — 阻碍原因：unsatisfiableUnannotatedAc=[AC4（机制落点）…]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写）
- `plugin/scripts/ready-pool-check.ts:1108` — UNSATISFIABLE_AC_AFTER_LANDING_PHRASES = Object.freeze([ "合入 develop", "落地后" ]); declaresUnsatisfiableByExecutor (1156) matches unless an evidence-demand verb / conditional marker precedes it in the same 。；/newline clause (1135-1164).
- `.quay/needs-human-parking-recheck.json:48` — "judge": "unsatisfiableUnannotatedAc" … "note": "judge unsatisfiableUnannotatedAc still fires"

- round: `cpd-1219726-1796982294586-5ibcgo` (record `cross-project-dogfood@cpd-1219726-1796982294586-5ibcgo::c1`)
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
- `plugin/scripts/ready-pool-check.ts`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-5ibcgo.md`
