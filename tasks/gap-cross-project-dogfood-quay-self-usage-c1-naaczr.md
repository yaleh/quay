---
id: gap-cross-project-dogfood-quay-self-usage-c1-naaczr
title: "[cross-project dogfood] instrument-decay-check.ts hardcodes a
  catch-up-develop reason claiming 'goal-merge 执行 0 次' although the carrier it…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-3271830-1796676086612-naaczr` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: instrument-decay-check.ts hardcodes a catch-up-develop reason claiming 'goal-merge 执行 0 次' although the carrier it reads has 845 goal-merge records — the instrument emits false evidence.

**Quay-side components**: `plugin/scripts/instrument-decay-check.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `plugin/scripts/instrument-decay-check.ts:507` — "最后一次 goal 落地 2026-10-10T19:27:53Z 之后 goal-merge 执行 0 次、当前不存在 goal/* 分支 ⇒ 输入不存在。"
- `tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired.md:42` — 载体里 `kind:"goal-merge"` 有 **845** 条、末条 `2026-10-30T00:22:04.943Z`（GOAL-912）——goal-merge 确实执行过

- round: `cpd-3271830-1796676086612-naaczr` (record `cross-project-dogfood@cpd-3271830-1796676086612-naaczr::c1`)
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
- `plugin/scripts/instrument-decay-check.ts`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-naaczr.md`
