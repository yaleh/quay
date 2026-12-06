---
id: gap-default-suite-excludes-real-builds
title: Exclude real build/publish/restart acceptance from the default suite
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
**PARKED** — external infra blocker: the runner container has no user D-Bus bus for transient (--unit) units, so build-integration.yml cannot conclude success. The blocker and the re-dispatch step are in the ## Unpark section at the end of this task. Do not dispatch this task and do not complete it until that check exits 0 and a green dispatch lands.

## Proposal
The default suite (`scripts/test.sh`) selects every `*.test.mjs` in the product/engine globs (1090 files on 2026-12-06). Fourteen of those files performed real builds, packaging, publishing, or driver restarts, which blew the 600s suite budget and nested real builds inside the developer environment. Move those acceptance cases to manual, isolated integration gates while keeping fast boundary assertions in the default suite, and do not delete the real verification.

## Plan
- Rebase `fix/suite-build-cache-singleflight` (10 commits) onto `develop` and fast-forward merge it. The rebase was conflict-free: develop's 38 intervening commits touched 10 files, none overlapping the branch's 47.
- The branch renames 14 real-operation tests to `*.integration.mjs`, adds `plugin/test/helpers/integration-boundary.mjs` (the default suite keeps the fast stub and must not select the real file; the manual workflow must invoke it), and adds `.github/workflows/build-integration.yml`.
- Register the manual gates on the default branch `master`: GitHub only dispatches `workflow_dispatch` workflows that exist there.
- Fix the self-hosted runner environment for real builds: the runner container has a root user manager at `/run/user/0` but no `XDG_RUNTIME_DIR`, so `systemd-run --user` failed with `Failed to connect to bus`. Export `/run/user/$(id -u)` fail-closed in both manual gates.
- Dispatch the gates against `develop` and record the runs.

## AC
- [x] `git merge-base --is-ancestor 6c8c81eea develop` exits 0; `origin/develop` is `f17560b3d` (merge + runner env fix pushed).
- [x] `canonicalTestFiles(repoRoot)` selects 0 files whose path contains `.integration.`, while exactly 14 `.integration.mjs` files exist on disk and all 14 are referenced by the two manual workflows (0 missing).
- [x] `node --experimental-strip-types --test plugin/test/build-artifact-integration-boundaries.test.mjs plugin/test/driver-restart-integration-boundary.test.mjs` exits 0 with 15/15 tests passing.
- [x] `.github/workflows/build-integration.yml` and `.github/workflows/driver-restart-integration.yml` exist on `origin/master` (master commit `46a52d9d1`), so both are dispatchable.
- [ ] A `workflow_dispatch` run of `build-integration.yml` on `develop` concludes success — still blocked: runner container has no user D-Bus bus for transient units (see Evidence). The `XDG_RUNTIME_DIR` export landed in `f17560b3d` but is not sufficient for `--unit` builds; dispatch `47643317413` on that commit still failed every real build.
- [x] A `workflow_dispatch` run of `driver-restart-integration.yml` on `develop` concludes success, covering `test/integration/driver-restart-busy-e2e.integration.mjs` (run `47643469098` on `f17560b3d`, SUCCESS, 8/8).

## Evidence
- Merge: `fix/suite-build-cache-singleflight` rebased cleanly onto `develop` `153efaa1b`, landing `6c8c81eea`; `origin/develop` advanced to `f17560b3d` by fast-forward. Main checkout (author) is fast-forwarded to `f17560b3d`.
- Default-suite selection (worktree of the merged tree): 1090 files selected, 0 containing `.integration.`, 14 integration files on disk.
- Boundary stubs: 15 tests / 15 pass / 0 fail (`build-artifact-integration-boundaries.test.mjs`, `driver-restart-integration-boundary.test.mjs`).
- Gate coverage: the two workflows reference 14 distinct `.integration.mjs` paths; on-disk count 14; missing set empty.
- Default branch registration: master `40a50710b` added `build-integration.yml`, `003bdf6f5` added `driver-restart-integration.yml`, `46a52d9d1` synchronized the runner env fix.
- First dispatch `47643019531` (pre-fix) failed: `release-cut.integration.mjs` reported CAUSE `release-cut-shipped-set-precheck-unavailable`; the canonical publisher exited 2 because `build-dist` logged `Failed to connect to bus: No such file or directory`.
- Probe on the runner container: `systemd-run --user --scope ...` succeeds, but `systemd-run --user --unit=... --wait --pipe ...` fails with `Failed to connect to bus`. Root cause: `/run/user/0` has no user D-Bus bus (`bus` socket absent), and the running user manager (`systemd --user`, PID 68) is not attached to one. Starting a fresh `dbus-daemon --session` makes unit creation fail differently (`org.freedesktop.systemd1 exited with status 1`), i.e. the manager is not on that bus. This is an infrastructure gap in the runner container, not a test defect.
- The workflow now exports `XDG_RUNTIME_DIR=/run/user/$(id -u)` fail-closed (`f17560b3d`); the step passes, but it is NOT sufficient for `--unit` builds.
- Second dispatch `47643317413` on `f17560b3d`: the gate invoked all 13 build/publish integration files (153 tests, 78 pass, 63 fail), and every real build still died on the user-bus error.
- Driver-restart gate `47643469098` on `f17560b3d`: SUCCESS, 8/8 tests, covering `test/integration/driver-restart-busy-e2e.integration.mjs`.
- Unpark check for the blocker (run on the runner host): `docker exec gh-runner-quay sh -c 'XDG_RUNTIME_DIR=/run/user/0 systemd-run --user --unit=quay-probe --wait --pipe --collect --expand-environment=no -p OOMPolicy=continue -p MemoryAccounting=yes true'` must exit 0; then re-dispatch `build-integration.yml` on `develop`.
- Pre-existing/out of scope: develop push CI (`47642774454`, `47643302728`) fails at the same `systemd-run --user` step because `ci.yml` does not export `XDG_RUNTIME_DIR`; that workflow was not modified by this task.

## Touches
- `.github/workflows/build-integration.yml`
- `.github/workflows/driver-restart-integration.yml`
- `plugin/test/helpers/integration-boundary.mjs`
- `plugin/test/build-artifact-integration-boundaries.test.mjs`
- `plugin/test/driver-restart-integration-boundary.test.mjs`
- `packages/quay/test/build-dist.integration.mjs`
- `packages/quay/test/build-dist-smoke.integration.mjs`
- `packages/quay/test/build-plugin-dist.integration.mjs`
- `packages/quay/test/dashboard-kernel.integration.mjs`
- `packages/quay/test/delivery-standalone-smoke-gate.integration.mjs`
- `packages/quay/test/entry-guard-symlink.integration.mjs`
- `packages/quay/test/npm-pack-e2e.integration.mjs`
- `plugin/test/codex-plugin-surface.integration.mjs`
- `plugin/test/installed-layout-sibling-resolvability.integration.mjs`
- `plugin/test/publish-dist-branch-closure-gate.integration.mjs`
- `plugin/test/release-cut.integration.mjs`
- `plugin/test/shipped-set.integration.mjs`
- `plugin/test/shipped-shell-reachability.integration.mjs`
- `test/integration/driver-restart-busy-e2e.integration.mjs`
- `tasks/gap-default-suite-excludes-real-builds.md`

## DoD
The default suite selects no real-operation integration file, all 14 real tests remain runnable through the two manual gates, both dispatched runs on `develop` succeed, and the merge, registration, runner-fix, and run evidence is recorded above. Until both run boxes are checked, this task is not done.

## Unpark
The blocker is external infrastructure, not a code or test defect: the runner container has no user D-Bus bus for transient (`--unit`) units.

Unpark check (run on the runner host; must exit 0):
`docker exec gh-runner-quay sh -c 'XDG_RUNTIME_DIR=/run/user/0 systemd-run --user --unit=quay-probe --wait --pipe --collect --expand-environment=no -p OOMPolicy=continue -p MemoryAccounting=yes true'`

Then re-dispatch `build-integration.yml` with `--ref develop` (`gh workflow run build-integration.yml --ref develop`), and require a green run before completing this task. ⛔ Do not complete this task on the strength of the `XDG_RUNTIME_DIR` export alone — that export already landed in `f17560b3d` and dispatch `47643317413` on it still failed every real build on the user-bus error. Remove the line-start PARKED marker only after that check exits 0.