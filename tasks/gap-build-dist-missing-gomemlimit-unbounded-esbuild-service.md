---
id: gap-build-dist-missing-gomemlimit-unbounded-esbuild-service
title: 两个 build-dist.mjs 缺 GOMEMLIMIT：esbuild 服务无上限（2026-12-04 两次 OOM
  死亡的共同根因；代码已修，缺守卫）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
**type:** execution

## Proposal

`scripts/test.sh:1071,1080` runs `packages/quay/scripts/build-dist.mjs` and
`packages/quay-native/scripts/build-dist.mjs` on EVERY invocation. Both drive esbuild's JS API, which
keeps ONE long-lived service child; Go's GC has no default ceiling, so that service grows to whatever
the build peak needs and never returns it.

MEASURED 2026-12-04 (`dmesg`):

- The `quay-anchor-quay-1796347919272.scope` cgroup took **17 OOM kills between 10:13:54 and
  10:28:07**, each a SINGLE `esbuild` service at 15–26 GB anon-rss
  (`total-vm:26378908kB anon-rss:24564368kB` … `total-vm:28904724kB anon-rss:26879552kB`).
- One of those kills took a worker `claude` process down with it (pid 3609880, gap-codex), and the
  starved suite produced `SUITE-INCOMPLETE reason=incomplete planned=651 terminal=0 missing=651` —
  which blocked that task's fan-in.
- A second cgroup (`claudecodeui-session-3533418-0df42d17.scope`) was killed the same way at
  11:03:31 (`Failed with result 'oom-kill'`; esbuild `anon-rss:4623016kB`).
- The anchor scope itself stopped at 10:43:47 and left all five in-flight tasks frozen at
  `status: ready`.

The asymmetric gap (硬规则 5b): `packages/quay/scripts/build-plugin-dist.mjs:61` has carried
`GOMEMLIMIT=4GiB` since 2026-10-24, with the 16.2 GB service recorded in its comment — the two
`build-dist.mjs` builds were the family members left out. `GOMEMLIMIT` is a SOFT limit (past it the
Go GC collects harder; the build never aborts), and 4GiB is ~35x a healthy build's measured peak RSS
(~113 MB), so it does not bind a normal build.

The CODE fix has already landed (`7052b171b`, both files, on `author` = `develop`). What this task
exists for is the **guard**: nothing in the suite fails today if either line is deleted again, so the
same OOM storm can be reintroduced by a one-line edit with every gate green.

<!-- dedup-ref -->
Related but distinct (traceability only, NOT a prerequisite):
`tasks/gap-suite-oom-lane-scaled-ladder-floor-32-no-lower-rung.md` (done) fixed the suite's LANE
concurrency and touched only `build-plugin-dist.mjs`; this task is the two `build-dist.mjs` siblings.

## AC

- [ ] AC1 (red first) a guard in `packages/quay/test/build-dist.test.mjs` that reads BOTH
      `packages/quay/scripts/build-dist.mjs` and `packages/quay-native/scripts/build-dist.mjs` and
      asserts each sets `process.env.GOMEMLIMIT`; with the assignment removed from ONE file the test
      must exit non-zero and name that file. Paste both readings (removed ⇒ red, restored ⇒ green).
- [ ] AC2 (negative control, 硬规则 2) the guard must not be satisfied by a comment or a string
      mention: with only `// GOMEMLIMIT=4GiB` present as a comment (no assignment) the test must
      still be RED. Paste the reading.
- [ ] AC3 `node --test packages/quay/test/build-dist.test.mjs` exits 0, and the guard runs in the
      suite's normal scope — paste the file's `# tests` / `# pass` / `# fail` lines from
      `scripts/test.sh --for-task gap-build-dist-missing-gomemlimit-unbounded-esbuild-service`.
- [ ] AC4 a real build under the cap: `node packages/quay/scripts/build-dist.mjs` exits 0, and the
      esbuild service child's `/proc/<pid>/environ` carries `GOMEMLIMIT=4GiB` — paste the pid and
      the line. (Mechanism already verified 2026-12-04 at pid 867918; re-take the reading.)

## DoD

REAL LANDING: the guard is in the suite and is demonstrably red-first (AC1/AC2 readings pasted), and
a real `build-dist.mjs` run is observed with the capped service (AC4) — not "the constant exists in
the source". A future one-line deletion of either assignment must fail a gate instead of silently
re-arming the OOM storm.

## Touches

- packages/quay/scripts/build-dist.mjs
- packages/quay-native/scripts/build-dist.mjs
- packages/quay/test/build-dist.test.mjs
- tasks/gap-build-dist-missing-gomemlimit-unbounded-esbuild-service.md