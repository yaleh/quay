---
id: gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv
title: "[cross-project dogfood] runAcceptance shells a criterion through
  /bin/sh, and verdictFromAcceptance maps a shell syntax error (exit 2) to…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-1110294-1798316385122-sdpzwv` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: runAcceptance shells a criterion through /bin/sh, and verdictFromAcceptance maps a shell syntax error (exit 2) to `fail`, recording an unparsed criterion as a violated requirement, not not-evaluated.

**Quay-side components**: `packages/quay/src/core/acceptance-runner.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `packages/quay/src/core/acceptance-runner.ts:121` — verdictFromAcceptance: cause is derived only from timedOut / code===null / 126|127 / exit 3
- `packages/quay/src/core/acceptance-runner.ts:132` — if (cause === null) return { verdict: "fail", cause: null, reason: r.reason };
- `packages/quay/src/core/acceptance-runner.ts:320` — spawnSync(shellCmd, { cwd, shell: true, timeout: timeoutMs, killSignal: "SIGKILL" })
- `tasks/gap-goal927-ac1069-closure-criterion-unrunnable-and-root-blind.md:22` — AC-1069 criterion is bare JS; gate-events 6/6 verdict:"fail", reason "acceptance failed (exit 2) — /bin/sh: 1: Syntax error: '(' unexpected"

- round: `cpd-1110294-1798316385122-sdpzwv` (record `cross-project-dogfood@cpd-1110294-1798316385122-sdpzwv::c1`)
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
- `packages/quay/src/core/acceptance-runner.ts`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-sdpzwv.md`
