---
id: gap-driver-status-all
title: "quay driver status --all: one read-only aggregate for every driver kind
  and serve"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Proposal
quay driver status accepts one --kind per call. In the measured halt/resume round on 2026-12-06, a session made seven status calls across six kinds in about three minutes and then ran start-drivers twice. Add a read-only --all aggregate so one process returns every kind's alive/pid/carrier/last_record/halt state plus the serve carrier.

## Plan
- In packages/quay/src/cli/driver.ts, support --all on the status branch (mutually exclusive with --kind; --all needs no kind). Loop over KINDS and reuse the existing kernel status call; output { kinds: [...] } with the existing status fields.
- Add worker-control/promotion-control halted/halted_by and the .quay/server.json serve carrier to each relevant item.
- Keep help text generated from KINDS/VERBS; never hand-copy the enum. enum-surface-parity-check.ts must stay green.
- Tests: extend the existing driver CLI test (plugin/test/driver-cli.test.mjs, or the package test if that is the canonical one) to cover six-kind completeness, --all + --kind mutual exclusion, and unknown kind/argument fail-closed. Tests must not require a live driver.
- Real reading: run --all --json once in the live workspace and put the six-kind + serve output in Evidence; a missing kind is alive:false / NOT-EVALUATED, never omitted.
- scripts/test.sh --for-task gap-driver-status-all must be green.

## AC
- [ ] node packages/quay/bin/quay.js driver status --all --json returns one entry for each of promotion/worker/outer/quality/meta/goal in one process, each with alive, pid, carrier, last_record_ts, control.halted/halted_by, plus the serve carrier; missing items appear as alive:false or NOT-EVALUATED, never omitted.
- [ ] --all with --kind exits 2 with usage; unknown arguments/kinds remain fail-closed.
- [ ] Help text is interpolated from KINDS/VERBS; node --experimental-strip-types plugin/scripts/enum-surface-parity-check.ts is green.
- [ ] CLI tests pass; scripts/test.sh --for-task gap-driver-status-all passes; one live-workspace --all --json output is in Evidence.
- [ ] The change is reachable from develop via fan-in.

## DoD
One read-only call returns every driver kind and serve state with complete, three-state fields; tests run without a live driver; scoped gate and landing completed.

## Touches
- packages/quay/src/cli/driver.ts
- plugin/scripts/driver-runtime.ts
- plugin/test/driver-cli.test.mjs
- tasks/gap-driver-status-all.md
