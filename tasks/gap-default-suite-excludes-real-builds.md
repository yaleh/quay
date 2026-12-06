---
id: gap-default-suite-excludes-real-builds
title: Exclude real build/publish/restart acceptance from the default suite
status: todo
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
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
- [ ] A `workflow_dispatch` run of `build-integration.yml` on `develop` concludes success (run in progress at filing: 47643317413; the first attempt 47643019531 failed only on the runner systemd-bus defect fixed in `f17560b3d`).
- [ ] A `workflow_dispatch` run of `driver-restart-integration.yml` on `develop` concludes success, covering `test/integration/driver-restart-busy-e2e.integration.mjs`.

## Evidence
- Merge: `fix/suite-build-cache-singleflight` rebased cleanly onto `develop` `153efaa1b`, landing `6c8c81eea`; `origin/develop` advanced to `f17560b3d` by fast-forward. Main checkout (author) is fast-forwarded to `f17560b3d`.
- Default-suite selection (worktree of the merged tree): 1090 files selected, 0 containing `.integration.`, 14 integration files on disk.
- Boundary stubs: 15 tests / 15 pass / 0 fail (`build-artifact-integration-boundaries.test.mjs`, `driver-restart-integration-boundary.test.mjs`).
- Gate coverage: the two workflows reference 14 distinct `.integration.mjs` paths; on-disk count 14; missing set empty.
- Default branch registration: master `40a50710b` added `build-integration.yml`, `003bdf6f5` added `driver-restart-integration.yml`, `46a52d9d1` synchronized the runner env fix.
- First dispatch `47643019531` failed inside `release-cut.integration.mjs` with CAUSE `release-cut-shipped-set-precheck-unavailable`; the canonical publisher exited 2 because `build-dist` logged `Failed to connect to bus: No such file or directory`. Runner container `gh-runner-quay` has `/run/user/0` and a working user manager; `XDG_RUNTIME_DIR=/run/user/0 systemd-run --user --scope --quiet true` exits 0. The workflow now exports that variable (`f17560b3d`), so this is an environment fix, not a test change.
- Pre-existing/out of scope: develop push CI (`47642774454`, `47643302728`) fails at the same `systemd-run --user` step because `ci.yml` does not export `XDG_RUNTIME_DIR`; that workflow was not modified by this task.
- Dispatch `47643317413` (post-fix) and the driver-restart dispatch result must be appended here when known.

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