---
id: gap-build-stage-memory-scope-contract
title: "Build-stage memory contract: enforce per-build MemoryMax without a user D-Bus"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
depends_on:
  - gap-worktree-prebuild-dist-contract
---
## Proposal
Build-stage environment contract: every build must run under a verifiable hard memory ceiling. The current primary path uses `systemd-run --user --unit`, which needs the user D-Bus; the self-hosted runner container has a user manager but no `/run/user/0/bus`, so `--unit` fails with `Failed to connect to bus`, and the inherited-cgroup fallback refuses because `memory.max=max`. A 2026-12-06 probe proved the transient **scope** path works without a user bus: `systemd-run --user --scope -p MemoryMax=64M ...` set `memory.max=67108864`, killed a touched-page 320MB allocation (exit 137, `memory.peak=67108864`, `oom_kill=1`); a no-limit control allocated 320MB; `OOMPolicy=continue` is accepted on systemd 255; `--working-directory` is effective. Adopt `--scope` as the primary build path and record the selected mode/readings. Keep the inherited-cgroup fallback as the accepted CI degradation contract: a job-level 32GiB ceiling plus per-build software concurrency limits, with the measured ceiling recorded.

## Plan
- Rewrite the two bounded-build entry points (`runBoundedOperation`, `runBoundedBuild`) in `packages/quay/scripts/build-memory-scope.mjs` to use `systemd-run --user --scope --quiet --working-directory=<cwd> -p MemoryMax=<limit> -p MemorySwapMax=0 -p MemoryAccounting=yes [-p OOMPolicy=continue] -- <node> <worker> ...`; the scope inherits the caller env, so set `QUAY_BUILD_SCOPE_CHILD=1` and `QUAY_BUILD_RUN_ID` in the spawn env and drop `--unit`/`--wait`/`--pipe`/`--collect`/`--setenv`.
- Probe `OOMPolicy=continue` once (systemd 245 rejects it on scopes); omit it on rejection. Keep `runInCurrentCgroup()` as the second path and record `scopeMode`.
- Record in timing/log: `scopeMode` (`systemd-scope` | `inherited` | `refused`), requested limit, measured `memory.max`, `memory.peak`, `oom_kill`; for inherited mode also record the job-level ceiling and `QUAY_BUILD_CONCURRENCY` / `GOMAXPROCS`.
- CI: the real build steps in `ci.yml` (test job) and `driver-restart-integration.yml` must succeed on the runner without `--unit`; if no user manager is available, the accepted fallback is a job-level 32GiB system scope plus software concurrency, and it must be logged.
- Add tests: unit tests for the scope argv / probe / fallback decision with an injected probe; a real probe (64M scope kills a touched-page 320MB allocation) with a no-limit control; a negative control where no scope and no hard cgroup yields exit 2 with a named reason.

## AC
- [ ] Primary build path uses `systemd-run --user --scope` with `MemoryMax` and no longer requires a user D-Bus; a build invoked on the self-hosted runner completes and logs `scopeMode=systemd-scope`.
- [ ] Real probe: under `MemoryMax=64M`, a touched-page 320MB allocation is killed (exit 137), `memory.peak=67108864`, `oom_kill>=1`; the same allocation without the limit succeeds.
- [ ] Build timing/logs record `scopeMode`, requested limit, measured `memory.max`, `memory.peak`, `oom_kill`; inherited mode records the job-level ceiling and the software concurrency values.
- [ ] With no scope and no inherited hard cgroup, the build exits 2 with a named `not-evaluated` reason; it never runs unbounded.
- [ ] CI build steps (`ci.yml` test job; `driver-restart-integration.yml`) succeed on the runner without `--unit`, or use the accepted 32GiB job-level inherited fallback and record it.
- [ ] Unit tests cover the scope argv / probe / fallback decisions, and the real probe plus negative control pass; the full suite is ≤600s and the change is merged into develop.

## Evidence
- Probe 2026-12-06 in `gh-runner-quay` with `XDG_RUNTIME_DIR=/run/user/0`: scope `memory.max=67108864`; a touched-page 320MB node process was `Killed` (exit 137); `memory.peak=67108864`; `memory.events: max 19; oom 1; oom_kill 1`; the no-limit control allocated 320MB; `OOMPolicy=continue` was accepted; `cwd=/tmp` under `--working-directory=/tmp`.
- The first `Buffer.alloc`-only probe printed "allocated" with peak 16MB because zero pages were not charged; the touched-page probe is the correct instrument.
- Current failure evidence: develop CI and the manual build gate fail at `build-dist` with `Failed to connect to bus` and `NOT-EVALUATED: no hard cgroup ceiling (memory.max=max)`.
- Accepted CI degradation contract: job-level 32GiB inherited ceiling plus per-build software concurrency limits (`QUAY_BUILD_CONCURRENCY` / `GOMAXPROCS`), with the measured ceiling recorded.
- Coordination (2026-12-06): base = `8b1cb76f4`; this task does not reintroduce build verification (no build-integration.yml / dist-verify-node-floor / build inside scripts/test.sh). `.github/workflows/ci.yml` and `driver-restart-integration.yml` build-command ownership is `gap-worktree-prebuild-dist-contract`; this task only adds `scopeMode`/readings logging. `depends_on: gap-worktree-prebuild-dist-contract` serializes the shared-file edits.

## Touches
- `packages/quay/scripts/build-memory-scope.mjs`
- `packages/quay/scripts/build-memory-worker.mjs`
- `packages/quay/scripts/build-dist.mjs`
- `.github/workflows/ci.yml`
- `.github/workflows/driver-restart-integration.yml`
- `plugin/test/build-memory-scope-contract.test.mjs`
- `tasks/gap-build-stage-memory-scope-contract.md`

## DoD
Builds run under a verifiable hard ceiling without a user D-Bus (scope path) or under the recorded job-level inherited ceiling; every build records scopeMode / requested limit / measured max / peak / oom_kill; unbounded builds are refused with a named reason; the CI build steps succeed on the runner; tests and the full suite pass within 600s; the change is merged into develop.