# Isolated integration gates

These tests exercise real built layouts, long-lived processes, package publication, or service control. They are deliberately outside the `scripts/test.sh` canonical glob. Run them only through their named manual workflow (or an explicitly isolated local integration environment); do not add them to the default unit suite.

## Build and publish acceptance

Workflow: `.github/workflows/build-integration.yml` (`workflow_dispatch` only). This gate owns real package builds, `npm pack`/install checks, shipped-layout bundle builds, and publish-fixture tests. Its files use `.integration.mjs` where the whole test file is integration-only; targeted bundle ACs retained in large fast test files are registered only when `QUAY_RUN_BUILD_INTEGRATIONS=1` and run by the same manual workflow. The suffix is deliberate: checked-in-write's changed-input selector imports `.test.mjs`/`.test.ts` files in child Node processes, so an integration file must not carry those suffixes.

`dashboard-kernel.integration.mjs` preserves both the pure kernel/vector assertions and its real external `npm pack` + install acceptance; its default-suite stub checks only the boundary and does not claim to run those behavior assertions. `delivery-standalone-smoke-gate.integration.mjs` preserves the real fixed-gate/CLI/record checks and smoke script. These files are run together only through the manual integration workflow.

## Driver restart / busy-worker acceptance

Workflow: `.github/workflows/driver-restart-integration.yml` (`workflow_dispatch` only). It runs the complete acceptance file serially on the self-hosted runner with disk-backed `TMPDIR`; it does not invoke `scripts/test.sh` or a nested suite.

`driver-restart-busy-e2e.integration.mjs` remains intact as the shipped-layout, real-process acceptance gate. Its `.integration.mjs` suffix deliberately keeps it out of both the default `*.test.mjs` glob and the checked-in-write-check's `*.test.mjs`/`*.test.ts` changed-input selector (the latter imports changed inputs in child Node processes and would otherwise execute test callbacks during static preflight). Its AC-to-fast-test coverage map is:

| Integration AC | Real behavior retained here | Related fast/fixture-level coverage in the default suite |
|---|---|---|
| AC1 | Shipped-layout quality restart interrupts an in-flight round, records `stopped-mid-round`, and does not reserve again after the stop | `plugin/test/quality-gate-driver.test.mjs` covers AbortSignal handling, partial/not-evaluated round records, and zero post-stop reservations; `plugin/test/driver-anchor-takeover.test.mjs` covers stop delivery to an independently bundled kind |
| AC4 | Three consecutive quality restarts preserve the other kinds and the anchor PID | `plugin/test/driver-runtime-s10.test.mjs` covers anchor-hosted stop/restart generation changes, unchanged anchor PID, and restart outcome vocabulary |
| AC5 | A stop-ignoring loop makes restart abort, restores desired state, and does not double-start | `plugin/test/driver-runtime-s10.test.mjs` AC5 covers the abort/no-generation-change negative control; this integration arm retains the real shipped-layout loop |
| AC2a | In-flight child survives worker restart and only one new worker loop starts | `plugin/test/driver-anchor-stop.test.mjs` AC6 covers preserving in-flight children and unaffected kinds; `plugin/test/driver-anchor.test.mjs` covers anchor hosting |
| AC2a-real | Pre-detach negative control aborts; shipped post-detach kernel restarts, retains/adopts the same worker, and runs its post-exit/fan-in outcome once | `plugin/test/worker-driver.test.mjs` covers detach/adopt, dispatch records, orphan finalization, fan-in, and exactly-once outcome in focused fixture arms; this integration arm uniquely combines the shipped independent-bundle topology with both restart arms |
| AC2b / AC3 | Real worker orphan adoption/fan-in and committed-vs-empty-worktree behavior | `plugin/test/worker-driver.test.mjs` has dedicated AC1–AC4 dead/live orphan, commit/no-commit, AC-short-circuit and fan-in cases |
| leak gate | The test's own anchor scopes are reclaimed, and a planted same-prefix scope makes the gate fail | `plugin/test/helpers/anchor-scope-reaper.mjs` owns the registry/reaper; the integration test retains the end-of-file positive and negative control |

Moving this file out of the default glob does not delete these ACs or replace the shipped-layout acceptance with unit tests. The fast tests cover the component contracts; the manual integration workflow remains the product-topology verdict.
