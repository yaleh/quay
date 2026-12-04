---
id: gap-cross-project-dogfood-claudecodeui-c1-31wtmx
title: "[cross-project dogfood] Selector output parsing fail-closes only on a
  null exit; a non-zero exit (127 launcher-not-found) still falls back to a…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-2651095-1796421270119-31wtmx` read the real usage artifacts of source project `claudecodeui` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: Selector output parsing fail-closes only on a null exit; a non-zero exit (127 launcher-not-found) still falls back to a shuffled candidate and charges the task.

**Quay-side components**: `plugin/scripts/driver-runtime.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `.quay/worker-outcome.jsonl:2459` — selector_reason: "selector worker returned no valid pick (exit 127, stderr=\"/home/yale/.local/bin/claude-fjdac: line 44: exec: claude: not found\"); fallback to first shuffled candidate", exit_code:127, final_state:"failed" — the fallback task worker was then spawned and also exited 127
- `plugin/scripts/driver-runtime.ts:3014` — if (exitCode === null) return null;  // only a NULL exit is fail-closed; a numeric 127 falls through to `const fallback = candidates[0]` at :3027-3035

- round: `cpd-2651095-1796421270119-31wtmx` (record `cross-project-dogfood@cpd-2651095-1796421270119-31wtmx::c1`)
- source project: `claudecodeui`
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
- `tasks/gap-cross-project-dogfood-claudecodeui-c1-31wtmx.md`
