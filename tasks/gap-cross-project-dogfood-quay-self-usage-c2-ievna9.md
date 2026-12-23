---
id: gap-cross-project-dogfood-quay-self-usage-c2-ievna9
title: "[cross-project dogfood] coldstart-warmup-carrier labels workspace rows
  operator-supplied purely from options.workspaces.length >= 2, never…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-899764-1797985132659-ievna9` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: coldstart-warmup-carrier labels workspace rows operator-supplied purely from options.workspaces.length >= 2, never verifying the root, so two empty directories satisfy the real-root reading.

**Quay-side components**: `plugin/scripts/coldstart-warmup-carrier.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `plugin/scripts/coldstart-warmup-carrier.ts:1583` — kind: options.workspaces && options.workspaces.length >= 2 ? "operator-supplied" : "generated-fixture"
- `tasks/gap-ac1020-coldstart-real-project-roots.md:40` — `kind: options.workspaces && options.workspaces.length >= 2 ? "operator-supplied" : "generated-fixture"` —— 只要收到 2 个 --workspace 就自称 operator-supplied，从不看 root 是什么
- `tasks/gap-ac1020-coldstart-real-project-roots.md:44` — 一个只有 ... 两个空 tasks/ 的根 ... 把两行写成 kind:"operator-supplied"，AC-1020 的 criterion ... exit 0

- round: `cpd-899764-1797985132659-ievna9` (record `cross-project-dogfood@cpd-899764-1797985132659-ievna9::c2`)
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
- `plugin/scripts/coldstart-warmup-carrier.ts`
- `plugin/test/coldstart-warmup-carrier.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c2-ievna9.md`
