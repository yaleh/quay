---
id: gap-worktree-prebuild-dist-contract
title: Fan-in and worktree suites consume a fresh prebuilt dist (never silently
  fall back to .ts)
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

`8b1cb76f4` removed the in-suite build: `scripts/test.sh` now only checks that dist files exist, and `cli-entry.mjs` falls back to `bin/quay.ts` when the bundle is missing or stale. A fan-in/worktree suite not preceded by a real build therefore runs on the source entry; `packages/quay/test/server-status-web-control-same-pid.test.mjs:496` (`QUAY_CLI.endsWith(".js")`) fails, and the fan-ins for `gap-ac911-loaded-version-third-src-root-shim`, `gap-ac359-criterion-carrier-stale-workerpool-delegation`, and `gap-ac356-single-mutator-carrier-stale-and-no-root-latch` are blocked. The build-stage contract must cover fan-in/worktree, not only CI: a real build (or tree-keyed prebuild) before the scoped gate and full suite, and a named precondition failure instead of a silent `.ts` fallback.

## Plan

- `scripts/test.sh`: source `plugin/scripts/prebuilt-dist-preflight.sh` (the freshness check, extracted so it is unit-testable without spawning the runner — test-isolation R3) instead of the existence-only inline function; distinguish `PREBUILT_DIST_MISSING` from `PREBUILT_DIST_STALE` (both exit 3), so a stale bundle cannot pass the preflight.
- `packages/quay/test/helpers/cli-entry.mjs`: in suite mode (`QUAY_TEST_SUITE=1`, exported by `scripts/test.sh`'s `mark_nested`), throw a named `PREBUILT_DIST_*` error when the prebuilt bundle is missing/stale instead of falling back to `bin/quay.ts`; keep the explicit dev fallback (with its warning) outside the suite.
- Mechanical fan-in (`plugin/scripts/worker-fan-in.ts` — the step chain lives there, not in `worker-driver.ts`): run the real build (Core + Native + `sync-vendor --sync-dist`) in the task worktree before the scoped gate and full suite, or reuse a tree-keyed (`HEAD^{tree}`) prebuild; record `build_dist_ms` and `prebuiltSource` in the fan-in trace.
- CI (`ci.yml` test job) already builds before tests; pass `QUAY_PREBUILT_DIST_SOURCE=ci-build-step` so CI and fan-in share one provenance vocabulary that `scripts/test.sh` echoes.
- Tests: a worktree suite with no dist exits 3 `PREBUILT_DIST_MISSING`; a stale dist exits 3 `PREBUILT_DIST_STALE`; with a fresh prebuild, `server-status...` AC4 passes and `QUAY_CLI` is `.js`; no build runs inside `scripts/test.sh`.

## AC

- [ ] A worktree suite with no dist exits 3 `PREBUILT_DIST_MISSING` before any test; a stale dist exits 3 `PREBUILT_DIST_STALE`.
- [ ] Mechanical fan-in builds (or reuses a tree-keyed prebuild) before the scoped gate and full suite, and records `build_dist_ms` + `prebuiltSource`.
- [ ] `packages/quay/test/server-status-web-control-same-pid.test.mjs` AC4 passes in a fan-in worktree; `QUAY_CLI` is the prebuilt `.js` bundle, not `bin/quay.ts`.
- [ ] `gap-ac911-loaded-version-third-src-root-shim`, `gap-ac359-criterion-carrier-stale-workerpool-delegation`, and `gap-ac356-single-mutator-carrier-stale-and-no-root-latch` can be un-parked and their fan-ins run the full suite green.
- [ ] Full suite ≤600s and the change is merged into develop; no build invocation remains inside `scripts/test.sh`.

## Evidence

- `packages/quay/test/server-status-web-control-same-pid.test.mjs:496`: `assert.ok(QUAY_CLI.endsWith(".js"), ...)`; its comment states `cli-entry.mjs` falls back to `bin/quay.ts` with a loud warning when dist is stale/missing.
- `scripts/test.sh` `require_prebuilt_dist()` currently checks only `[ -f ... ]` for four bundles; it does not check freshness.
- Peer fan-in runs for `gap-ac911-loaded-version-third-src-root-shim` reported AC4 expected the prebuilt bundle but got `packages/quay/bin/quay.ts`; the same suite passes when a real build precedes it (the fix-worktree suite built before running).
- `8b1cb76f4` removed `build_dist_once`; the CI test job now has a separate build step, but the mechanical fan-in has none.

## Touches

- `scripts/test.sh`
- `plugin/scripts/prebuilt-dist-preflight.sh`
- `plugin/scripts/capability-catalog-declarations.json`
- `packages/quay/test/helpers/cli-entry.mjs`
- `packages/quay/test/cli-entry.test.mjs`
- `plugin/test/prebuilt-dist-preflight.test.mjs`
- `plugin/scripts/worker-fan-in.ts`
- `.github/workflows/ci.yml`
- `tasks/gap-worktree-prebuild-dist-contract.md`

## DoD

Fan-in/worktree suites run on a fresh prebuilt dist (or fail with a named precondition), never silently on `bin/quay.ts`; the mechanical fan-in records the real build timing/source; the parked fan-ins can resume green; the full suite ≤600s; merged into develop.