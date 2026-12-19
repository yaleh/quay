---
id: gap-goal-ready-pool-parity-requires-all-eight-keys
title: AC-995 parity must compare all eight decision keys
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-ready-pool-apply-zero-promotion-fixed-overhead
---

## Proposal

The AC-995 parity check currently accepts `keys_compared>=6`, which can pass while omitting decision fields. The required semantic surface is the exact eight-key set already named by the ready-pool contract: `pool`, `floor`, `deficit`, `dispatchable_disjoint`, `criterion_met`, `landing_blocked`, `excluded`, and `promotions`. Tighten the checker without editing the live ready-pool task or its acceptance criteria; this follow-up waits for that implementation task to finish.

## Contract

measure   Read the parity result's `keys_compared`, compared-key set, and mismatch count from the generated A/B evidence carrier.
band      The compared-key set equals the exact eight named decision keys and `keys_compared===8`; any absent, extra, or mismatched key fails parity.
invariant `all_eight_decision_keys_compared = 1` (six or seven compared keys can never pass).
invoke    Run the ready-pool A/B parity checker and its focused test against the generated evidence carrier.
control   Remove each key in a negative-control fixture, especially one key while the other seven remain; every omission makes the checker exit nonzero.
resume    Update checker and focused tests after the live ready-pool task is complete; run the eight-key positive case and one-key omission negative case before recording evidence.

## AC

- [ ] AC1 The parity checker compares exactly `{pool,floor,deficit,dispatchable_disjoint,criterion_met,landing_blocked,excluded,promotions}` and requires `keys_compared===8`; a positive fixture with all eight equal values exits 0.
- [ ] AC2 `node --test plugin/test/ready-pool-apply-overhead-ab.test.mjs` exits 0 and includes a negative control removing one named decision key while retaining the other seven; the checker must reject it.
- [ ] AC3 A machine-readable checker result records the exact compared-key set, `keys_compared: 8`, and zero mismatches for the positive fixture; a Node assertion rejects any result with a non-exact key set or count.
- [ ] AC4 The seven-key negative control returns failure/nonzero and identifies the omitted key; weakening the expected count to `>=6` must make this test fail.

## DoD

- [ ] AC-995 parity cannot pass unless all eight specified decision keys are present and compared exactly once.
- [ ] Positive and omission negative-control cases pass their expected verdicts in the focused test command, with named machine-readable evidence.
- [ ] The active ready-pool task's body and ACs remain unchanged; this follow-up's dependency ensures it is not dispatched before that task completes.

## Touches

- `plugin/scripts/ready-pool-check.ts`
- `plugin/test/ready-pool-apply-overhead-ab.mjs`
- `tasks/gap-goal-ready-pool-parity-requires-all-eight-keys.md`