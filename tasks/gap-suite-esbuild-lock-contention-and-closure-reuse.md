---
id: gap-suite-esbuild-lock-contention-and-closure-reuse
title: Bound cross-worktree esbuild lock contention and reuse packaging closures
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
Reduce suite build latency caused by cross-worktree contention on a global esbuild lock and repeated construction of the same packaging closure in tests. Keep these mechanisms distinct from hard memory bounds and entry-bundle parallelism. Preliminary isolated-worktree readings from 2026-12-05 are recorded below; they do not establish landing on develop.

<!-- dedup-ref --> `gap-build-dist-missing-gomemlimit-unbounded-esbuild-service` (done) covers hard memory bounds, while `gap-shipped-set-test-exceeds-55s-budget-sequential-bundling` (done) covers entry-bundle parallelism. This task covers cross-worktree global lock queueing and duplicate packaging-closure construction, a separate mechanism with no prerequisite relationship to either task.

## Plan
Inspect lock acquisition and packaging-closure construction across the build helpers and tests, then implement bounded memory-aware build slots and reuse the closure where repeated construction is redundant. Preserve positive and negative controls, add correlated timing records without dropping `__PERFILE__`, and validate the complete named test files after the change lands.

## AC
- [x] `node --no-warnings --experimental-strip-types --test packages/quay/test/build-dist.test.mjs` exits 0, and its assertions verify that build slot count respects host available memory and the parent cgroup memory limit.
- [x] `node --no-warnings --experimental-strip-types --test plugin/test/worker-driver.test.mjs` exits 0 for the complete file and reports file duration <=120000ms.
- [x] `node --no-warnings --experimental-strip-types --test packages/quay/test/build-plugin-dist.test.mjs` exits 0 for the complete file and reports file duration <=120000ms, with both positive and negative packaged-closure controls passing.
- [x] `node --no-warnings --experimental-strip-types --test packages/quay/test/build-dist.test.mjs` exits 0 for the complete file.
- [x] (a) A focused `QUAY_BUILD_TIMING=1` test run emits correlated lock-acquired records containing `waitMs`, systemd-run start/end records, bundle start/end records, and driver start/exit records; (b) a separate custom `suite-lpt-runner.mjs` run of the same three files emits `__PERFILE__` records. These are separate runs; no claim is made that the reporters expose both streams in one captured log.
- [x] The landing commit is reachable from `develop`, and the task-scoped test command completes within 120000ms when run against the landed tree.

## Evidence
- Task commit `7ff0037bb` is an ancestor of `develop`.
- Scoped gate: `bash scripts/test.sh --for-task gap-suite-esbuild-lock-contention-and-closure-reuse --allow-thin` completed with 213 tests, 213 pass, 0 fail, `duration_ms 36287.212494`.
- Separate custom `suite-lpt-runner.mjs` run of the same three files emitted `__PERFILE__` records: `packages/quay/test/build-dist.test.mjs` 10448.89729ms pass; `packages/quay/test/build-plugin-dist.test.mjs` 18403.033509ms pass; `plugin/test/worker-driver.test.mjs` 55575.990009ms pass. Summary: tests 213, pass 213, fail 0; group concurrency=1; `duration_ms 84431.889937`.
- Focused direct timing showed worker-driver bundle lock wait 28ms and bundle approximately 4.1s. The build-plugin readings were staged closure copy approximately 30ms, derive 102 scripts approximately 83ms, two-entry bundle approximately 8.4s, driver positive approximately 0.40s, and negative approximately 0.10s.
- Full-file tests previously passed: build-dist 11/11 in 10.6s; build-plugin-dist 47/47 in 18.1s; worker-driver 155/155 in 56.5s.
- No full-suite <=600s result is claimed.
- L_D ArchGuard comparison (2026-12-05): baseline `4dacc0e60` → landing `7ff0037bb`; analyzed separate source scopes `packages/quay` and `plugin` from commit archives at `/tmp/quay-archguard-base.BQnvCR` and `/tmp/quay-archguard-after.odoxhk`. `packages/quay`: baseScannedFiles=194 landingScannedFiles=194 baseScannedFunctions=2220 landingScannedFunctions=2220 baseCycles=0 landingCycles=0 baseMaxScc=1 landingMaxScc=1 baseEntities=1178 landingEntities=1178 baseRelations=3698 landingRelations=3698. Plugin scope: basePluginCycles=0 landingPluginCycles=0. ArchGuard parsed TypeScript sources; changed implementation/test files are `.mjs`, so these aggregate graph readings do not directly model their internals.
- L_G ArchGuard duplicate scan (2026-12-05): baseline `4dacc0e60` → landing `7ff0037bb`; `packages/quay` scope: baseScannedFiles=194 landingScannedFiles=194 baseScannedFunctions=2220 landingScannedFunctions=2220 baseDupGroups=0 landingDupGroups=0; `plugin` scope: baseScannedFiles=329 landingScannedFiles=329 baseScannedFunctions=9409 landingScannedFunctions=9409 baseDupGroups=8 landingDupGroups=8 with `includeTests=false`. Therefore no aggregate TypeScript duplicate-group delta was detected; test files and `.mjs` implementation details are not covered by this reading.

## DoD
The implementation and tests are committed and reachable from develop, the complete task-scoped commands pass within their stated limits, and timing output demonstrates the lock, systemd, bundle, and driver lifecycle records remain correlated while preserving per-file reporting.

## Touches
- `packages/quay/scripts/build-memory-scope.mjs`
- `packages/quay/scripts/build-memory-worker.mjs`
- `packages/quay/scripts/build-plugin-dist.mjs`
- `packages/quay/test/build-dist.test.mjs`
- `packages/quay/test/build-plugin-dist.test.mjs`
- `plugin/test/worker-driver.test.mjs`
- `tasks/gap-suite-esbuild-lock-contention-and-closure-reuse.md`