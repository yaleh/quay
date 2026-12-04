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
- [ ] `node --no-warnings --experimental-strip-types --test packages/quay/test/build-dist.test.mjs` exits 0, and its assertions verify that build slot count respects host available memory and the parent cgroup memory limit.
- [ ] `node --no-warnings --experimental-strip-types --test plugin/test/worker-driver.test.mjs` exits 0 for the complete file and reports file duration <=120000ms.
- [ ] `node --no-warnings --experimental-strip-types --test packages/quay/test/build-plugin-dist.test.mjs` exits 0 for the complete file and reports file duration <=120000ms, with both positive and negative packaged-closure controls passing.
- [ ] `node --no-warnings --experimental-strip-types --test packages/quay/test/build-dist.test.mjs` exits 0 for the complete file.
- [ ] A focused run with `QUAY_BUILD_TIMING=1` emits correlated `lock-acquired` records containing `waitMs`, `systemd-run` start/end records, bundle start/end records, and driver start/exit records; the same run retains `__PERFILE__` output.
- [ ] The landing commit is reachable from `develop`, and the task-scoped test commands above each complete within 120000ms when run against the landed tree.

Preliminary evidence only, all from this isolated worktree on 2026-12-05: worker-driver file 155/155 in 56.46s; build-plugin-dist file 47/47 in 18.1s; build-dist file 11/11 in 10.6s; targeted packaged-closure controls 2/2 in 9.2s. These readings are not landing evidence, so every AC remains unchecked. No full-suite <=600s result is claimed; the full suite was not rerun.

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