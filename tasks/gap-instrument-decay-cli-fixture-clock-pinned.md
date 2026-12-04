---
id: gap-instrument-decay-cli-fixture-clock-pinned
title: Pin instrument-decay CLI fixture time without disabling wall-clock expiry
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

The `instrument-decay-check.test.mjs` CLI fixture is time-dependent: its fixture `RECENT` is `2026-09-04T12:00:00.000Z`, while manifest adjudications use `reviewAfter=2026-11-22T00:00:00.000Z`. `runChecker(dir, extra)` passes `--root` but not `--now`, so the CLI uses wall-clock time and now expires the fixture adjudications; the named `--json` test exits 1 (actual 1, expected 0 at line 1128). Pin fixture CLI invocations to `RECENT` or an explicit injected `--now`, while preserving a separate wall-clock expiration control.

<!-- dedup-ref --> Related but distinct: `gap-instrument-decay-fan-in-step-trace-adjudications-expired` covers refreshing production MANIFEST adjudications and their evidence. This task only fixes test-fixture clock dependence and ensures production wall-clock expiry remains active; it must not edit that existing task or production detector code.

## AC

- [ ] Update the test helper so fixture CLI invocations pass a deterministic `--now` matching `RECENT` (or an equivalent explicit injected time). Then `bash scripts/test.sh --group engine plugin/test/instrument-decay-check.test.mjs` exits 0 under the current host clock, including the case `CLI --json — 裁定在机器面上：decayedCount 不含它们，adjudicated[] 独立可见`.
- [ ] Add a positive/negative control that invokes the CLI **without** `--now` on a fixture whose adjudication has a permanently past `reviewAfter` (for example `2020-01-01T00:00:00.000Z`) and asserts wall-clock expiry remains active: `decayedCount > 0` and process exit code 1. The pinned fixture helper must not make production expiry inert.

## DoD

Both AC arms pass: deterministic fixture CLI runs stay green under the current host clock, and an unpinned CLI invocation still detects a genuinely past adjudication with nonzero `decayedCount` and exit 1. No production code in `plugin/scripts/instrument-decay-check.ts` is changed, and the reported full-suite fixture failure no longer blocks the suite.

## Touches

- plugin/test/instrument-decay-check.test.mjs
- tasks/gap-instrument-decay-cli-fixture-clock-pinned.md