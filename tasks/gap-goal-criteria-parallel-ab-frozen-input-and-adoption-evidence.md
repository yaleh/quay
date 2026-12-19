---
id: gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence
title: goal criteria parallel A/B frozen inputs and adoption evidence
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-goal-criteria-parallel-admission-stop-safety
  - gap-ac998-criteria-parallel-ab-rerunnable-carrier
---

## Proposal

The existing AC-998 A/B carrier provides a rerunnable timing comparison, but a valid adoption decision also needs a frozen, attributable experiment contract: only supported widths may run, each arm must bind to the actual criterion text and timeout inputs, per-criterion outcomes must be comparable, and the result must identify the implementation/config/store snapshot it measured. Experiment ledger writes must not contaminate production records, and adoption must be followed by a real production goal-round reading. This follow-up is deliberately separate from the current carrier task and the admission/stop-safety task; it consumes their settled mechanisms rather than editing either in flight.

## Contract

measure   Emit `.quay/goal-criteria-parallel-ab-contract-evidence.json` with both arm inputs, per-criterion outcomes, implementation/config/store identity, ledger destination, and the first post-adoption production goal-round reading.
band      Only widths 1 and 4 are accepted; each arm has a stable fingerprint over actual criterion text and timeout inputs; parity is checked per AC for verdict and cause; production reading is explicitly evaluated or has a distinct not-evaluated reason.
invariant `supported_widths_only = 1` (widths other than 1 and 4 are rejected before any gates or ledger writes).
invariant `arm_inputs_and_outcomes_bound = 1` (criterion text, timeout, per-AC verdict/cause, implementation, config, and store snapshot are fingerprinted and compared).
invoke    Run the dedicated contract test against the A/B runner using frozen fixture inputs and an isolated experiment ledger destination.
control   Negative controls reject width 2, mutate criterion text or timeout after snapshot, alter one AC verdict/cause, mismatch implementation/config/store identity, and direct a write to the production ledger.
resume    Freeze inputs and identities first, validate arm parity second, isolate ledger output, then record the post-adoption production round; each stage writes its named evidence before proceeding.

## AC

- [ ] AC1 `node --test scripts/goal-criteria-parallel-ab-contract.test.mjs` exits 0 and proves widths 1 and 4 are accepted while widths 2 and 3 are rejected before evaluation or ledger mutation.
- [ ] AC2 The test snapshots and fingerprints the actual criterion text and timeout input for each arm; changing either after snapshot makes the check fail, and `.quay/goal-criteria-parallel-ab-contract-evidence.json` records the actual inputs or their lossless hashes.
- [ ] AC3 The test compares every AC's verdict and cause across arms; a negative control that changes one AC verdict or cause must fail parity.
- [ ] AC4 The carrier binds both arms to implementation revision, effective configuration identity, and goal-store snapshot identity; a negative control changing any one identity invalidates adoption.
- [ ] AC5 Experiment ledger writes are isolated to a named experiment ledger or explicitly tagged experiment namespace; a test proves production ledger records are unchanged and the evidence names the isolated destination.
- [ ] AC6 Following an adoption result, record a subsequent production goal-round reading in the named evidence file, with evaluated state, timestamp/run identity, and result; absent production observation must remain not-evaluated rather than pass.

## DoD

- [ ] Unsupported widths, changed inputs, per-AC verdict/cause drift, identity mismatch, or production-ledger contamination all prevent adoption with a specific recorded reason.
- [ ] A successful adoption has a complete machine-readable evidence file and a post-adoption production goal-round observation generated from the production carrier.
- [ ] Focused contract tests pass, including all negative controls; the test/evidence paths are distinct from the AC-998 task's primary timing carrier.

## Touches

- `scripts/goal-criteria-parallel-ab.mjs`
- `scripts/goal-criteria-parallel-ab-contract.test.mjs`
- `.quay/goal-criteria-parallel-ab-contract-evidence.json`
- `tasks/gap-goal-criteria-parallel-ab-frozen-input-and-adoption-evidence.md`