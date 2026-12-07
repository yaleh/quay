---
id: gap-cross-project-dogfood-quay-self-usage-c3-fn2xur
title: "[cross-project dogfood] On exit-0 'no valid pick' the selector
  dispatches candidates[0] of a shuffled list, charging an arbitrary task with
  a…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-3599515-1796652437065-fn2xur` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: On exit-0 'no valid pick' the selector dispatches candidates[0] of a shuffled list, charging an arbitrary task with a real worker round ('fallback to first shuffled candidate').

**Quay-side components**: `plugin/scripts/driver-runtime.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `.quay/worker-outcome.jsonl:?` — selector_reason ends "fallback to first shuffled candidate"; the same record carries task="gap-ac270-master-moved-to-untagged-workflow-commits" with exit_code:0, i.e. the arbitrary fallback was dispatched and ran.
- `.quay/worker-outcome.jsonl:1298` — "task":"gap-live-voice-run-digest-evaluation-signal" ... "selector_reason":"... fallback to first shuffled candidate","exit_code":0,"final_state":"exited-not-landed" — the task the model never chose paid a 1790s worker round.
- `/data/home/yale/work/quay/plugin/scripts/driver-runtime.ts:2985` — const fallback = candidates[0]; ... reason: `selector worker returned no valid pick (exit ${exitCode}...); fallback to first shuffled candidate`
- `/data/home/yale/work/quay/plugin/scripts/driver-runtime.ts:2941` — `Candidate task ids (ready pool, in-flight subtracted, order shuffled): ${candidateIds.join(", ")}.`

- round: `cpd-3599515-1796652437065-fn2xur` (record `cross-project-dogfood@cpd-3599515-1796652437065-fn2xur::c3`)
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
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/worker-driver.ts`
- `plugin/test/worker-driver-resident-s01.test.mjs`
- `plugin/test/worker-driver-fan-in-s05.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c3-fn2xur.md`
