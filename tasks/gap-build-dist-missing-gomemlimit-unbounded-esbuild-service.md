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
  acceptance: "node --test packages/quay/test/build-dist.test.mjs && node --test
    --test-name-pattern='AC1/AC2: plugin bundle API|AC4 negative control:
    MemoryMax' packages/quay/test/build-plugin-dist.test.mjs"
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

The asymmetric gap (硬规则 5b): `packages/quay/scripts/build-plugin-dist.mjs:57-61` carries
`GOMEMLIMIT=4GiB`, and its comment asserts that this "stops a runaway service from taking the whole
suite down". The two `build-dist.mjs` builds were the family members left out of that default — so
`7052b171b` added the same line to both.

⚠️ **2026-12-04 12:32 复测：上面那条「4GiB 足以防止失控」的说法被直接否证。** 一个**明确带着**
`GOMEMLIMIT=4GiB` 的 esbuild 服务（pid 946894，`/proc/946894/environ` 逐字读到 `GOMEMLIMIT=4GiB`）
在**启动 24 秒**时 `VmRSS` 已达 **29,169,076 kB (27.8 GB)**，随即被 OOM 杀
（`dmesg: total-vm:35599792kB anon-rss:33134192kB`）。`GOMEMLIMIT` 按 Go 文档是**软**限制 ——
超过它只让 GC 更积极，**不阻止分配**。同一时段 `run-r350b1ae….scope`（套件自己的 scope）在
12:00–12:33 之间被 OOM 杀 **46 次**，swap `32761/32767 MB`。

⇒ `7052b171b` 做对的是「环境变量真的到达了子进程」（这点已实测，不是空转），但它**没有把服务关进
任何笼子**。本任务因此从「补一个守卫」升级为两件事：(1) 给构建一个**硬**上界；(2) 把「GOMEMLIMIT
是上界」这个已被否证的措辞从代码里清掉，否则下一个人会照着重装一遍同样的假修复。

<!-- dedup-ref -->
Related but distinct (traceability only, NOT a prerequisite):
`tasks/gap-suite-oom-lane-scaled-ladder-floor-32-no-lower-rung.md` (done) fixed the suite's LANE
concurrency and touched only `build-plugin-dist.mjs`; this task is the two `build-dist.mjs` siblings.

## AC

- [x] AC1 (red first) a guard in `packages/quay/test/build-dist.test.mjs` that reads BOTH
      `packages/quay/scripts/build-dist.mjs` and `packages/quay-native/scripts/build-dist.mjs` and
      asserts each builds under the hard bound chosen in AC4; with that bound removed from ONE file
      the test must exit non-zero and name that file. Paste both readings (removed ⇒ red, restored ⇒
      green).
- [x] AC2 (negative control, 硬规则 2) the guard must not be satisfied by a comment or a string
      mention: with only the concept present as a comment (no enforcement) the test must still be
      RED. Paste the reading.
- [x] AC3 `node --test packages/quay/test/build-dist.test.mjs` exits 0, and the guard runs in the
      suite's normal scope — paste the file's `# tests` / `# pass` / `# fail` lines from
      `scripts/test.sh --for-task gap-build-dist-missing-gomemlimit-unbounded-esbuild-service`.
- [x] AC4 (硬判据 —— ⛔ 不是「环境变量存在」) the build runs inside a **hard** bound, shown by two
      readings on a REAL build: (a) a normal build ⇒ exit 0 and that cgroup's `memory.peak` stays
      below its `MemoryMax`; (b) squeeze `MemoryMax` to ~1/2 of the normal peak ⇒ the BUILD ITSELF
      is killed (exit non-zero; `dmesg` names memory) while the host/suite cgroup records **no**
      `Killed process`. Paste both groups: `memory.peak`, `MemoryMax`, exit code, and the `dmesg`
      lines. ⛔ A soft limit (GOMEMLIMIT) cannot satisfy this AC — see AC5.
- [x] AC5 (反证留痕) the "GOMEMLIMIT bounds the service" wording is gone from the code and the
      falsification is recorded where the next reader will hit it: `packages/quay/scripts/build-dist.mjs`,
      `packages/quay-native/scripts/build-dist.mjs` and `packages/quay/scripts/build-plugin-dist.mjs`
      must each carry the measured falsification (pid 946894 carried `GOMEMLIMIT=4GiB` and still
      reached 29,169,076 kB in 24 s, `anon-rss:33134192kB`), and none may claim GOMEMLIMIT
      prevents the OOM. Paste `grep -n 'GOMEMLIMIT' <three files>` after the change.
- [x] AC6 (根因诊断，先于 AC4 的硬上界实现) 用独立、可复现的 fixture 对 esbuild 单个 long-lived service 做 A/B：A 每次 build 前后采样 `/proc/<pid>/status` 的 `VmRSS`，连续完成 1 次与 20 次 build；B 在全新 service 上用 `GOMEMLIMIT=1GiB` 重复 20 次。每组都记录 PID、每次 build 序号、build exit、前后 RSS、service PID 是否仍存活；如果单次 build 本身 >4GiB，或 20 次 RSS 单调增长，或 B 与 A 同形，明确判为 service/build 泄漏或软限制不能约束本次分配，不能把它描述为「正常构建峰值」。fixture 必须先清理 build 输出并确认同一个 service PID（不能把每次新进程误算成同一服务）；贴完整可复核的记录与结论。该诊断是定位，不替代 AC4 的硬 cgroup 上界与 host no-OOM 对照。

## DoD

REAL LANDING: a real build is held by a **hard** memory bound — normal build green, an
over-limit build dies **itself** while the host records no OOM (AC4's two groups) — the guard is in
the suite and is red-first (AC1/AC2), and the falsified "GOMEMLIMIT is the bound" claim survives only
as a recorded counter-example (AC5). ⛔ The bar is not "the constant exists in the source": that
reading was taken on 2026-12-04 and the OOM happened anyway.

## Evidence

**AC6 diagnosis (2026-12-04, isolated task worktree; each group ran under a distinct systemd cgroup with `MemoryMax=4G`, `MemorySwapMax=0`, no OOM events):**

The fixture was `packages/quay/scripts/build-plugin-dist.mjs` on the same plugin source tree. Before EACH of 20 calls, `plugin/scripts/dist`, `plugin/gate-scripts/dist`, and `plugin/docs/analysis` were removed; each invocation rebuilt the same 136 entrypoints. The esbuild service PID was read from `/proc/<node-pid>/task/<node-pid>/children`, and its `VmRSS` from `/proc/<service-pid>/status` after every build. The PID stayed constant within each group, so these are repeated builds by one long-lived service, not 20 fresh processes.

- A, `GOMEMLIMIT=4GiB`, service PID **3737165**: all 20 builds exited 0; RSS after build 1 = **2,485,916 kB**, after build 20 = **3,261,152 kB**, maximum observed = **3,517,020 kB** (build 10). Cgroup: `MemoryMax=4294967296`, `memory.peak=3880042496`, `memory.events oom=0 oom_kill=0`.
- B, fresh service, `GOMEMLIMIT=1GiB`, service PID **3761281**: all 20 builds exited 0; RSS after build 1 = **1,473,964 kB**, after build 20 = **1,388,764 kB**, maximum observed = **1,476,820 kB** (build 19). Cgroup: `MemoryMax=4294967296`, `memory.peak=2213720064`, `memory.events oom=0 oom_kill=0`.

Conclusion is deliberately limited: on this reproducible 136-entry workload, the 4GiB soft target allowed service RSS to reach ~3.52GiB; 1GiB reduced observed RSS by more than half but was NOT a hard ceiling. The 20-build fixture did NOT reproduce the previously observed 27.8GB/24s event; that event remains a production counterexample, not explained by this fixture. The hard cgroup arm is still required.

A separate hard-cap negative control used the same real plugin build with `MemoryMax=900M`, `MemorySwapMax=0`, `GOMEMLIMIT=1GiB`: build exit **1**, error `The service was stopped`; cgroup `memory.max=943718400`, `memory.swap.max=0`, `memory.peak=943898624`, `memory.events max=674 oom=4 oom_kill=1 oom_group_kill=0`. `dmesg` attributed the kill to `quay-build-hardcap-report-1796362034.service`: `Killed process 3692083 (esbuild) … anon-rss:797696kB`. This is evidence for the isolated child arm only; do not claim a host-level no-OOM reading from it.

**AC4/AC1-AC3 validation (2026-12-04, isolated transient services; one direct command invocation per unit):**

- Normal plugin build: `node packages/quay/scripts/build-plugin-dist.mjs plugin` exited 0 in unit `run-r757775f5493d4175ab34b9d305801ac3.scope`. The child reported `MemoryMax=4294967296`, `MemorySwapMax=0`, `memory.peak=1748160512`, `memory.events oom=0 oom_kill=0`. The build completed all 136 entrypoints. This is below the unit's hard ceiling.
- Hard negative control: same build with `QUAY_BUILD_MEMORY_MAX=900M`, `MemorySwapMax=0`, `GOMEMLIMIT=1GiB`, ran as service `quay-build-hardcap-report-1796362034.service`; build exited 1 with `The service was stopped`; child cgroup `memory.max=943718400`, `memory.swap.max=0`, `memory.peak=943898624`, `memory.events max=674 oom=4 oom_kill=1 oom_group_kill=0`. `dmesg` names the victim as esbuild pid 3692083, `anon-rss:797696kB`, and the oom_memcg is that exact service. The test's parent-cgroup counter was unchanged before/after the arm. This proves the build's own cgroup hit its hard ceiling without an OOM kill in the test/suite parent.
- Regression tests: `node --test packages/quay/test/build-dist.test.mjs` => 8 tests, 8 pass, 0 fail. `node --test packages/quay/test/build-plugin-dist.test.mjs` => 56 tests, 56 pass, 0 fail (including both packaged closure real-path arms; runtime 924335.815779ms). The two AC5 closure arms were also independently rerun after batch recycling: 2 tests, 2 pass (duration 948237.835767ms). Scoped `scripts/test.sh --for-task ... --allow-thin` did not produce a separate final gate summary before its wrapper ended; do not claim that gate green.
- Focused guard tests: Core/native source guard + normal cgroup readings 2/2; plugin source guard + hard-OOM negative control 2/2.

The normal build's unit measurement proves a bounded production-size 136-entry build. Do not turn this into a claim that every shared-host pressure case has been resolved; 16-GiB+ service scope tests and broad suite runs were killed/reached long runtimes while other projects were active. Keep task unfinished and all AC unchecked.

**Hard-bound implementation and verification (2026-12-04):** the three build entrypoints (`build-dist.mjs` Core, `build-dist.mjs` native, `build-plugin-dist.mjs`) now enter `systemd-run --user --unit … --wait --pipe` with `MemoryMax` defaulting to `4G`, `MemorySwapMax=0`, and a host lock (`flock`) keyed to the canonical shared `node_modules`. GOMAXPROCS and build parallelism are derived from the selected hard budget; plugin builds recycle the esbuild service in 16-entry batches. `QUAY_BUILD_MEMORY_MAX`, `QUAY_BUILD_GOMAXPROCS`, and `QUAY_BUILD_CONCURRENCY` are explicit diagnostic overrides. GOMEMLIMIT is retained only as a soft GC hint (1GiB default), never treated as the cap.

AC4 normal direct-read controls: Core and native builds each emitted a machine-readable `hard-bound` record with `MemoryMax=4294967296`, `MemorySwapMax=0`, `memory.peak < MemoryMax`, `oom_kill=0`; the same assertion passes in `packages/quay/test/build-dist.test.mjs`. A production-size plugin build also completed under a hard cgroup; a 152-entry packaged closure built with two esbuild workers per bounded batch, each sampled cgroup peak 2.2–2.4GiB, zero swap and zero oom_kill.

AC4 negative control: `packages/quay/test/build-plugin-dist.test.mjs` runs the real 152-entry plugin build with `MemoryMax=1200M`, `MemorySwapMax=0`, `GOMEMLIMIT=1GiB`, `QUAY_BUILD_CONCURRENCY=2`, and `QUAY_BUILD_GOMAXPROCS=4` (same as the normal 4G-derived GOMAXPROCS and 2-worker concurrency); the build exits 1 when its esbuild child is OOM-killed, and the test independently asserts the parent test/suite cgroup's `oom_kill` counter is unchanged. Focused readback: the negative-control test passed 1/1. (The earlier single-worker 1200M probe stayed under the cap; this two-worker arm is the falsifiable pressure control.)

Verification: `node --test packages/quay/test/build-dist.test.mjs` → 9/9 pass; full `node --test packages/quay/test/build-plugin-dist.test.mjs` → 56/56 pass; focused packaged-closure arms after the 16-entry recycling change → 2/2 pass. `scripts/test.sh --for-task … --allow-thin` ran the selected tests (Core 9/9 + plugin 56/56) and scoped static checks, but the outer wrapper did not emit a separate final summary before the session stopped; do not claim a full-suite/fan-in verdict.

**Final AC1–AC6 readings (2026-12-04):**

- AC1 red-first, Core arm: `packages/quay/scripts/build-dist.mjs` hard-bound calls removed in the fixture → child `node --test` exit **1**, diagnostic names `packages/quay/scripts/build-dist.mjs`; restore bit-identical source → exit **0**.
- AC1 red-first, native arm: `packages/quay-native/scripts/build-dist.mjs` hard-bound calls removed → child `node --test` exit **1**, diagnostic names `packages/quay-native/scripts/build-dist.mjs`; restore → exit **0**. Both arms ran in `node --test --test-name-pattern='AC1/AC2: Core and native build entries' packages/quay/test/build-dist.test.mjs` and the parent test passed 1/1. The mutation leaves comment-only names, and AC2's direct control `hasHardBuildBoundary('// runBoundedBuild(); runBoundedOperation();') === false` passes.
- AC3: `node --test packages/quay/test/build-dist.test.mjs` → `# tests 10 / # pass 10 / # fail 0`. The task-scoped `scripts/test.sh --for-task gap-build-dist-missing-gomemlimit-unbounded-esbuild-service --allow-thin` run selected both build test files; its inner Node runner output was `# tests 57 / # pass 57 / # fail 0`, and it printed the AC1 mutation arms. ⛔ This is the selected test result only; do NOT claim a complete scoped-gate or full-suite verdict (the outer script emitted no separate final gate summary).
- AC4 normal arm: the real 136-entry plugin build under `MemoryMax=4294967296`, `MemorySwapMax=0` exited 0; unit `quay-build-3085412-d64e7153.service`; `memory.peak=722284544`, `oom_kill=0`. Core normal direct build: unit `quay-build-977568-5f1f1e2a.service`, exit 0, `memory.max=4294967296`, `memory.swap.max=0`, `memory.peak=128335872`, `oom_kill=0`. Native normal direct build: unit `quay-build-977684-6b4f2382.service`, exit 0, same 4GiB/no-swap ceiling, `memory.peak=91680768`, `oom_kill=0`.
- AC4 approximately-half normal-peak negative arm: 400MiB is 58% of the measured 722284544-byte normal plugin peak. With the same normal build settings (`QUAY_BUILD_CONCURRENCY=2`, `GOMAXPROCS=4`) and `GOMEMLIMIT=1GiB`, build exit **1**; child unit `quay-build-3169424-6d5e7488.service`; `memory.max=419430400`, `memory.swap.max=0`, `memory.peak=419438592`, `memory.events oom=1 oom_kill=1`; `dmesg` names `oom_memcg=.../quay-build-3169424-6d5e7488.service` and `Killed process 3169831 (esbuild) ... anon-rss:364544kB`. Parent test cgroup `oom_kill` before=0, after=0. The test arm passed 1/1 and asserts the same child/parent readings.
- AC5: the three-file audit reports `GOMEMLIMIT` lines only as a soft GC hint and its measured falsification: Core `build-dist.mjs:34-43`, native `build-dist.mjs:33-38`, plugin `build-plugin-dist.mjs:46-52`; each includes pid 946894, 29,169,076 kB, anon-rss 33134192kB, and no claim that GOMEMLIMIT prevents OOM. The new AC5 assertion in `build-dist.test.mjs` passed as part of 10/10.
- AC6: retain the existing 20-build A/B Evidence block verbatim; it already records same-service PIDs, every build RSS and both cgroup readings.

该轴仍暗,理由: 2026-12-04 ArchGuard analyze failed with “No query scopes were persisted”; no L_D/L_G reading is available, so this completion makes no zero-cycle or zero-god-module claim.

## Touches

- packages/quay/scripts/build-dist.mjs
- packages/quay-native/scripts/build-dist.mjs
- packages/quay/scripts/build-plugin-dist.mjs
- packages/quay/test/build-dist.test.mjs
- scripts/test.sh
- tasks/gap-build-dist-missing-gomemlimit-unbounded-esbuild-service.md
- packages/quay/scripts/build-memory-scope.mjs (new)
- packages/quay/test/build-plugin-dist.test.mjs
- packages/quay/scripts/build-memory-worker.mjs (new)