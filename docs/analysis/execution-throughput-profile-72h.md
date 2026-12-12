# 执行吞吐 72h 分阶段画像（机器基线）

> 生成于 `2026-12-11T00:08:13.371Z` · 窗口 `2026-12-07T23:00:00.000Z` → `2026-12-10T23:00:00.000Z`（UTC，72h）
>
> 机器基线是 `docs/analysis/execution-throughput-profile-72h.json`；本文是它的可读视图。
> 复跑：见文末命令。同一 frozen input 的 canonical JSON sha256 = `70f5d11e8e4593ab1719f28a676ad09ba3c1a728f618643eba7285031b299252`。

## 口径

- **accepted landed tasks/h** = 窗口内目标分支上 done-flip 提交去重后的任务数 ÷ 窗口小时数。done-flip 是 fan-in 在验收门通过后的产物，本工具不重新裁定验收。
- **阶段 P50/P95** 是各阶段**边缘分布**，每个阶段自带 n 与分母；不同阶段的任务集合不同，⛔ 不把不同阶段的 P95 相加冒充端到端恒等式。
- **critical path** 只用同一批「同时具备 queue + worker + fan-in 载体」的已落地任务做逐任务可加分解；share 的分母写在 `criticalPath.denominator`。
- **not-evaluated**：缺失载体、损坏载体、窗口内空样本一律 `n=null/p50=null` 并给出原因，**不补零**。
- **复杂度分桶**：changed-lines / Touches 数 / test tier；n < 5 标 `insufficient-sample`，不跨桶外推。

## 总表

| 项目 | 状态 | accepted landed | tasks/h | worker P95 | fan-in P95 | P95 关键路径 | 占比 |
|---|---|---|---|---|---|---|---|
| claudecodeui | evaluated | 92 | 1.278 | 2125.3s | 2767.0s | queue | 0.554 |
| meta-cc | evaluated | 5 | 0.069 | 1061.2s | 141.0s | worker-llm | 0.763 |
| quay | evaluated | 36 | 0.500 | 2011.1s | 7217.2s | queue | 0.460 |

## claudecodeui

- root: `/data/home/yale/work/claudecodeui` · target branch: `develop` · head: `8ae31391bc320d3f245f61913ad282ffe83f4bd8`

### 原始输入（指纹）

| source | path | sha256 | lineCount | windowRecords | malformed | evaluated |
|---|---|---|---|---|---|---|
| checker-cost | `/data/home/yale/work/claudecodeui/.quay/checker-cost.jsonl` | `c612a513ca8f3eaf949b024f7fb35d9f921875c2f2382568c36acecd88133660` | 747034 | 27057 | 0 | yes |
| fan-in-step-trace | `/data/home/yale/work/claudecodeui/.quay/fan-in-step-trace.jsonl` | `e6559c82ec55ff609e29a851a775bde13789a88457029b96c928391c7de133d6` | 38974 | 2483 | 0 | yes |
| per-task-suite-records | `/data/home/yale/work/claudecodeui/.quay/per-task-suite-records.jsonl` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | 3 | 0 | 0 | yes |
| promotion-outcome | `/data/home/yale/work/claudecodeui/.quay/promotion-outcome.jsonl` | `cd32b7ea171ba7d242f00dbb1986a151819cf5487e68b92d3470c50496da5fd3` | 137384 | 3648 | 0 | yes |
| task-status-events | `/data/home/yale/work/claudecodeui/.quay/task-status-events.jsonl` | `d7fca65d694b64bf94e0960c63891425a041efc1250c547bf4374fd42598a475` | 3566 | 613 | 0 | yes |
| verification-round | `/data/home/yale/work/claudecodeui/.quay/verification-round.jsonl` | `6f6ba2a3aaa94bb3d1d190fab333344ec3e7559fb3c5b21e9ae87a1fb9f88c6c` | 2280 | 126 | 0 | yes |
| worker-outcome | `/data/home/yale/work/claudecodeui/.quay/worker-outcome.jsonl` | `f0bf0a87422b54ffebffaea8de6cd50ae74945da5e3a2a0b58d0eb1c720eb284` | 2712 | 134 | 0 | yes |
| worker-round | `/data/home/yale/work/claudecodeui/.quay/worker-round.jsonl` | `7f4ea4c9fef8fb3fd5cbff8ba738dfa19fd6c8e789fb8f38fe859af4881a9513` | 123041 | 3716 | 0 | yes |

### 阶段 P50/P95

| stage | n | P50 | P95 | min | max | 载体 |
|---|---|---|---|---|---|---|
| queue | 133 | 271.7s | 8807.6s | 10.4s | 15112.8s | evaluated |
| selector | — | NOT-EVALUATED | NOT-EVALUATED | — | — | NOT-EVALUATED: no-carrier: no raw carrier records the selector call's duration (worker-round records the pick; worker-outcome records a free-text reason); the instrument will not synthesize one |
| worker-llm | 134 | 692.7s | 2125.3s | 118.5s | 3543.3s | evaluated |
| tool | 27057 | 2.0s | 3.6s | 23ms | 27.2s | evaluated |
| shell | 724 | 97ms | 17.1s | 2ms | 20.9s | evaluated |
| scoped-test | — | NOT-EVALUATED | NOT-EVALUATED | — | — | NOT-EVALUATED: no-executed-samples: 131 scoped-gate step-end records, 0 executed (cacheHit=0, skipped=131; reasons={"no-scoped-command-declared":131}) |
| suite | 126 | 241.9s | 445.6s | 220.4s | 532.4s | evaluated |
| fan-in | 94 | 280.7s | 2767.0s | 413ms | 14911.1s | evaluated |
| land | 99 | 100ms | 364ms | 44ms | 511ms | evaluated |
| merge-develop | 133 | 6ms | 49ms | 4ms | 99ms | evaluated |
| typecheck | 131 | 16.7s | 18.7s | 44ms | 20.9s | evaluated |
| suite-wait | 125 | 17.6s | 636.8s | 517ms | 1919.7s | evaluated |

#### fan-in 步记账（跳过/缓存 ≠ 0ms）

| step | records | executed | cache-hit | skipped | failed executions | reasons |
|---|---|---|---|---|---|---|
| ac-gate | 99 | 99 | 0 | 0 | 0 | — |
| ac-precheck | 126 | 126 | 0 | 0 | 0 | — |
| anti-drift | 131 | 131 | 0 | 0 | 0 | — |
| anti-drift-land | 99 | 99 | 0 | 0 | 0 | — |
| baseline-red | 36 | 36 | 0 | 0 | 31 | watchdog-killed: baseline rerun aborted (spawn timeout after 300000ms (SIGKILL process group): bash)×3 |
| baseline-red-exempt | 5 | 5 | 0 | 0 | 0 | task red set is verbatim-equal to the develop baseline red set (2 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×5 |
| build-dist | 57 | 57 | 0 | 0 | 0 | no quay build entry in this worktree×57 |
| delta-shadow | 131 | 131 | 0 | 0 | 0 | — |
| develop-red-set | 33 | 33 | 0 | 0 | 0 | — |
| doc-check | 131 | 0 | 0 | 131 | 0 | no-doc-check-command-declared×131 |
| ff | 99 | 99 | 0 | 0 | 7 | — |
| merge-develop | 133 | 133 | 0 | 0 | 2 | — |
| rerun | 45 | 45 | 0 | 0 | 36 | rerun-aborted×3 |
| scoped-gate | 131 | 0 | 0 | 131 | 0 | no-scoped-command-declared×131 |
| slice-readings-post | 99 | 0 | 0 | 99 | 0 | no-baseline×99 |
| suite-end | 125 | 125 | 0 | 0 | 45 | suite red×45 |
| suite-mirror | 40 | 40 | 0 | 0 | 0 | — |
| suite-rerun-green | 9 | 9 | 0 | 0 | 0 | in-round rerun green on 1 named file(s) — landing as green×9 |
| suite-skip | 5 | 5 | 0 | 0 | 0 | develop-advance-doc-only-reuse×1, doc-only-delta×4 |
| suite-start | 126 | 126 | 0 | 0 | 0 | — |
| typecheck | 131 | 131 | 0 | 0 | 0 | — |

**accepted landed**: 92 tasks / 72h = 1.278 tasks/h（分母：distinct done-flip task ids / 72h window (numerator=92, commits=97)）

**retry/task**: nTasks=94 · rounds/task P50=1.000 P95=3.000 · retries/task P50=0.000 P95=2.000
**slot**: rounds=3716 · busy(round)=0.108 · idle=0.892 · busy(time)=0.413 · mean in-flight=0.185

### 复杂度分桶

| axis | bucket | n | comparable | mean changed-lines | worker P50 | worker P95 | retries P50 |
|---|---|---|---|---|---|---|---|
| changedLines | 0-50 | 3 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| changedLines | 51-200 | 12 | yes | 133.917 | 602.9s | 1502.9s | 0.000 |
| changedLines | >200 | 72 | yes | 1136.458 | 1229.1s | 2893.6s | 0.000 |
| touches | 1-3 | 5 | yes | 199.8 | 484.1s | 1034.8s | 0.000 |
| touches | 4-8 | 33 | yes | 621.636 | 863.5s | 1944.6s | 0.000 |
| touches | >8 | 49 | yes | 1264.163 | 1356.0s | 2893.6s | 0.000 |
| testTier | none | 4 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| testTier | unit | 75 | yes | 1001.52 | 1160.4s | 2893.6s | 0.000 |
| testTier | e2e | 8 | yes | 981.125 | 1315.0s | 2158.6s | 0.000 |
> 复杂度分母：landed=92 · 有落地 merge=87 · 缺 merge=5 · 缺 Touches=0（缺失者不进入任何 bucket，不当作 0 行/0 Touches）

### 关键路径（P95）

- 最大 P95 阶段：**queue** = 6585.3s，占总延迟 **0.554**（分母：share = component P95 / Σ(queue,worker,fan-in P95); each component is a marginal P95 over the SAME per-task sample set, so shares are an indicative decomposition and are not summed as an identity）
  - queue: P50=98.4s · P95=6585.3s
  - worker: P50=1163.3s · P95=2543.4s
  - fan-in: P50=280.7s · P95=2767.0s
- 逐任务路径总 P95 = 10114.6s（n=91）；独立 ready→done P95 = 8302.2s（n=96）

## meta-cc

- root: `/data/home/yale/work/meta-cc` · target branch: `develop` · head: `a1c03161dbf3d9a79e17f4a8908b554f1b990040`

### 原始输入（指纹）

| source | path | sha256 | lineCount | windowRecords | malformed | evaluated |
|---|---|---|---|---|---|---|
| checker-cost | `/data/home/yale/work/meta-cc/.quay/checker-cost.jsonl` | `57cb447e90f841a949169ee756e5264085c49098599cd187dfec8aa75eea8e2f` | 171996 | 36534 | 0 | yes |
| fan-in-step-trace | `/data/home/yale/work/meta-cc/.quay/fan-in-step-trace.jsonl` | `f8cc39b2de060bb4a09b6ef9e2ecfb1ea3e3414c21f7218e797a9ca83b0737cd` | 2035 | 115 | 0 | yes |
| per-task-suite-records | `/data/home/yale/work/meta-cc/.quay/per-task-suite-records.jsonl` | `—` | — | — | — | no (snapshot-carrier-not-evaluated: absent at freeze time) |
| promotion-outcome | `/data/home/yale/work/meta-cc/.quay/promotion-outcome.jsonl` | `e15c45264fed58753f8bc07ff0702c89a7528d6e80f4d8c944323e25410e1fa7` | 670 | 140 | 0 | yes |
| task-status-events | `/data/home/yale/work/meta-cc/.quay/task-status-events.jsonl` | `60b59ce2c796bbfc40112cbd976faf6837110eb4eb4e1ab4485eb4470c6cff2f` | 257 | 17 | 0 | yes |
| verification-round | `/data/home/yale/work/meta-cc/.quay/verification-round.jsonl` | `397dd05ab6f9c844672a1a3f251bc407a21b5e31579b321135f89cc68ad56576` | 101 | 6 | 0 | yes |
| worker-outcome | `/data/home/yale/work/meta-cc/.quay/worker-outcome.jsonl` | `7e957e8c2c0a8bedaa71a5fb322aab0dd659903ae87ff7297c356bdb19769e4d` | 115 | 6 | 0 | yes |
| worker-round | `/data/home/yale/work/meta-cc/.quay/worker-round.jsonl` | `842d62b1099bc53a2922b4c27fd35994ac340dc15b0d9d3c8dfced36d934c2ea` | 34427 | 7080 | 0 | yes |

### 阶段 P50/P95

| stage | n | P50 | P95 | min | max | 载体 |
|---|---|---|---|---|---|---|
| queue | 6 | 26.1s | 1123.3s | 10.9s | 1123.3s | evaluated |
| selector | — | NOT-EVALUATED | NOT-EVALUATED | — | — | NOT-EVALUATED: no-carrier: no raw carrier records the selector call's duration (worker-round records the pick; worker-outcome records a free-text reason); the instrument will not synthesize one |
| worker-llm | 6 | 626.2s | 1061.2s | 108.6s | 1061.2s | evaluated |
| tool | 36534 | 667ms | 1.8s | 506ms | 14.7s | evaluated |
| shell | 34 | 55ms | 104ms | 4ms | 108ms | evaluated |
| scoped-test | — | NOT-EVALUATED | NOT-EVALUATED | — | — | NOT-EVALUATED: no-executed-samples: 6 scoped-gate step-end records, 0 executed (cacheHit=0, skipped=6; reasons={"no-scoped-command-declared":6}) |
| suite | 6 | 5.5s | 6.3s | 4.9s | 6.3s | evaluated |
| fan-in | 5 | 10.0s | 141.0s | 7.0s | 141.0s | evaluated |
| land | 5 | 76ms | 83ms | 66ms | 83ms | evaluated |
| merge-develop | 6 | 5ms | 6ms | 4ms | 6ms | evaluated |
| typecheck | 6 | 41ms | 45ms | 38ms | 45ms | evaluated |
| suite-wait | 6 | 525ms | 544ms | 510ms | 544ms | evaluated |

#### fan-in 步记账（跳过/缓存 ≠ 0ms）

| step | records | executed | cache-hit | skipped | failed executions | reasons |
|---|---|---|---|---|---|---|
| ac-gate | 5 | 5 | 0 | 0 | 0 | — |
| ac-precheck | 6 | 6 | 0 | 0 | 0 | — |
| anti-drift | 6 | 6 | 0 | 0 | 0 | — |
| anti-drift-land | 5 | 5 | 0 | 0 | 0 | — |
| baseline-red | 1 | 1 | 0 | 0 | 1 | no runnable failing-file set: no-failing-lines-in-suite-log×1 |
| delta-shadow | 6 | 6 | 0 | 0 | 0 | — |
| doc-check | 6 | 0 | 0 | 6 | 0 | no-doc-check-command-declared×6 |
| ff | 5 | 5 | 0 | 0 | 0 | — |
| merge-develop | 6 | 6 | 0 | 0 | 0 | — |
| rerun | 1 | 1 | 0 | 0 | 1 | rerun-not-evaluated: no-failing-lines-in-suite-log×1 |
| scoped-gate | 6 | 0 | 0 | 6 | 0 | no-scoped-command-declared×6 |
| slice-readings-post | 5 | 0 | 0 | 5 | 0 | no-baseline×5 |
| suite-end | 6 | 6 | 0 | 0 | 1 | suite red×1 |
| suite-start | 6 | 6 | 0 | 0 | 0 | — |
| typecheck | 6 | 6 | 0 | 0 | 0 | — |
| verification-round-record | 6 | 6 | 0 | 0 | 0 | test_output declared → pass=1426 fail=0 cancelled=4 tests=1430×1, test_output declared → pass=1450 fail=0 cancelled=4 tests=1454×1, test_output declared → pass=1450 fail=1 cancelled=4 tests=1455×1, test_output declared → pass=1451 fail=0 cancelled=4 tests=1455×1, test_output declared → pass=1465 fail=0 cancelled=4 tests=1469×1, test_output declared → pass=1467 fail=0 cancelled=4 tests=1471×1 |

**accepted landed**: 5 tasks / 72h = 0.069 tasks/h（分母：distinct done-flip task ids / 72h window (numerator=5, commits=5)）

**retry/task**: nTasks=5 · rounds/task P50=1.000 P95=2.000 · retries/task P50=0.000 P95=1.000
**slot**: rounds=7080 · busy(round)=0.002 · idle=0.998 · busy(time)=0.012 · mean in-flight=0.003

### 复杂度分桶

| axis | bucket | n | comparable | mean changed-lines | worker P50 | worker P95 | retries P50 |
|---|---|---|---|---|---|---|---|
| changedLines | 0-50 | 0 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| changedLines | 51-200 | 0 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| changedLines | >200 | 5 | yes | 1418.2 | 729.2s | 1169.8s | 0.000 |
| touches | 1-3 | 0 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| touches | 4-8 | 3 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| touches | >8 | 2 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| testTier | none | 1 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| testTier | unit | 3 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| testTier | e2e | 1 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
> 复杂度分母：landed=5 · 有落地 merge=5 · 缺 merge=0 · 缺 Touches=0（缺失者不进入任何 bucket，不当作 0 行/0 Touches）

### 关键路径（P95）

- 最大 P95 阶段：**worker-llm** = 1169.8s，占总延迟 **0.763**（分母：share = component P95 / Σ(queue,worker,fan-in P95); each component is a marginal P95 over the SAME per-task sample set, so shares are an indicative decomposition and are not summed as an identity）
  - queue: P50=26.1s · P95=222.0s
  - worker: P50=729.2s · P95=1169.8s
  - fan-in: P50=10.0s · P95=141.0s
- 逐任务路径总 P95 = 1347.2s（n=5）；独立 ready→done P95 = 1238.1s（n=5）

## quay

- root: `/data/home/yale/work/quay` · target branch: `develop` · head: `ebcffe83661900430a511e57f2e834f548db475a`

### 原始输入（指纹）

| source | path | sha256 | lineCount | windowRecords | malformed | evaluated |
|---|---|---|---|---|---|---|
| checker-cost | `/data/home/yale/work/quay/.quay/checker-cost.jsonl` | `d3c12024401ede75abd85df8419ce31fea3780c97154bf990849ff19c12f3a5b` | 553324 | 25314 | 0 | yes |
| fan-in-step-trace | `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl` | `6c9b3413b96ea7af048f3833052fdf943dad8d142ccf447f0f9a3a579b484650` | 30646 | 1226 | 0 | yes |
| per-task-suite-records | `/data/home/yale/work/quay/.quay/per-task-suite-records.jsonl` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | 635 | 0 | 0 | yes |
| promotion-outcome | `/data/home/yale/work/quay/.quay/promotion-outcome.jsonl` | `fe59a15b1703a458f952d0f26eeb94c4ee138a7773df9def15220a5570d975c9` | 79742 | 407 | 0 | yes |
| task-status-events | `/data/home/yale/work/quay/.quay/task-status-events.jsonl` | `dee8cfc1078abb31f0f66df5f414aa4d6354cfe30c47428c8b253eab5bac308c` | 2284 | 118 | 0 | yes |
| verification-round | `/data/home/yale/work/quay/.quay/verification-round.jsonl` | `caf8e32944223ba378ed6205e01ac68d6ca7be5b7e31b5a1e8d815e17bcf2831` | 64 | 57 | 0 | yes |
| worker-outcome | `/data/home/yale/work/quay/.quay/worker-outcome.jsonl` | `9a16ca8e105f8a358eba700ccd14d3c29d5bd8c69882aa9520e8d5a80a8bcbf6` | 3916 | 55 | 0 | yes |
| worker-round | `/data/home/yale/work/quay/.quay/worker-round.jsonl` | `e4ae60f023675748f955eacf2fff40532c7587dc6f3e76f46b5c567798f9542b` | 2210 | 2154 | 0 | yes |

### 阶段 P50/P95

| stage | n | P50 | P95 | min | max | 载体 |
|---|---|---|---|---|---|---|
| queue | 55 | 323.6s | 14225.3s | 2.0s | 16511.4s | evaluated |
| selector | — | NOT-EVALUATED | NOT-EVALUATED | — | — | NOT-EVALUATED: no-carrier: no raw carrier records the selector call's duration (worker-round records the pick; worker-outcome records a free-text reason); the instrument will not synthesize one |
| worker-llm | 43 | 843.7s | 2011.1s | 234.2s | 2246.7s | evaluated |
| tool | 25312 | 48ms | 4.3s | 1ms | 54.8s | evaluated |
| shell | 397 | 148ms | 27.0s | 2ms | 73.3s | evaluated |
| scoped-test | 29 | 60.1s | 154.2s | 28.0s | 210.2s | evaluated |
| suite | 57 | 304.7s | 415.6s | 36.6s | 474.0s | evaluated |
| fan-in | 36 | 446.3s | 7217.2s | 29.0s | 14703.6s | evaluated |
| land | 39 | 138ms | 29.6s | 77ms | 31.0s | evaluated |
| merge-develop | 57 | 36ms | 30.3s | 4ms | 66.9s | evaluated |
| typecheck | 56 | 131ms | 1.9s | 116ms | 2.2s | evaluated |
| suite-wait | 41 | 32.3s | 826.3s | 2.2s | 981.0s | evaluated |

#### fan-in 步记账（跳过/缓存 ≠ 0ms）

| step | records | executed | cache-hit | skipped | failed executions | reasons |
|---|---|---|---|---|---|---|
| ac-gate | 39 | 39 | 0 | 0 | 0 | — |
| ac-precheck | 54 | 54 | 0 | 0 | 0 | — |
| anti-drift | 56 | 56 | 0 | 0 | 0 | — |
| anti-drift-land | 39 | 39 | 0 | 0 | 0 | — |
| baseline-red | 14 | 14 | 0 | 0 | 14 | baseline-side signatures unevaluable: no-failure-signature-lines×14 |
| build-dist | 56 | 56 | 0 | 0 | 0 | — |
| dark-axis | 39 | 39 | 0 | 0 | 0 | — |
| delta-shadow | 56 | 56 | 0 | 0 | 0 | — |
| doc-check | 50 | 50 | 0 | 0 | 0 | — |
| ff | 39 | 39 | 0 | 0 | 3 | — |
| merge-develop | 57 | 57 | 0 | 0 | 1 | — |
| rerun | 15 | 15 | 0 | 0 | 14 | — |
| scoped-gate | 56 | 29 | 27 | 0 | 0 | cache-hit(worker-premerge)×27 |
| slice-readings-post | 39 | 5 | 0 | 34 | 0 | no-baseline×34 |
| suite-end | 54 | 54 | 0 | 0 | 18 | suite red×18 |
| suite-incomplete | 3 | 3 | 0 | 0 | 3 | incomplete suite (677/677 files)×1, incomplete suite (682/682 files)×2 |
| suite-mirror | 37 | 37 | 0 | 0 | 0 | — |
| suite-recovery | 3 | 3 | 0 | 0 | 3 | incomplete×3 |
| suite-recovery-blocked | 3 | 3 | 0 | 0 | 3 | recovery exhausted at floor concurrency 16 — no declared rung produced a complete verdict (16); needs a code/config fix, see plugin/scripts/full-suite-runner.ts×3 |
| suite-rerun-green | 1 | 1 | 0 | 0 | 0 | in-round rerun green on 1 named file(s) — landing as green×1 |
| suite-skip | 2 | 2 | 0 | 0 | 0 | doc-only-delta×2 |
| suite-start | 54 | 54 | 0 | 0 | 0 | — |
| typecheck | 56 | 56 | 0 | 0 | 0 | — |

**accepted landed**: 36 tasks / 72h = 0.500 tasks/h（分母：distinct done-flip task ids / 72h window (numerator=36, commits=39)）

**retry/task**: nTasks=36 · rounds/task P50=1.000 P95=3.000 · retries/task P50=0.000 P95=2.000
**slot**: rounds=2154 · busy(round)=0.075 · idle=0.925 · busy(time)=0.294 · mean in-flight=0.148

### 复杂度分桶

| axis | bucket | n | comparable | mean changed-lines | worker P50 | worker P95 | retries P50 |
|---|---|---|---|---|---|---|---|
| changedLines | 0-50 | 2 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
| changedLines | 51-200 | 7 | yes | 101 | 1881.2s | 3939.0s | 0.000 |
| changedLines | >200 | 26 | yes | 1873.692 | 1060.5s | 2814.8s | 0.000 |
| touches | 1-3 | 7 | yes | 126.714 | 462.3s | 2246.7s | 0.000 |
| touches | 4-8 | 12 | yes | 1124.333 | 783.1s | 1741.3s | 0.000 |
| touches | >8 | 16 | yes | 2192.313 | 1881.2s | 3939.0s | 1.000 |
| testTier | none | 6 | yes | 56.333 | 536.2s | 2246.7s | 0.000 |
| testTier | unit | 29 | yes | 1693.724 | 1060.5s | 3139.1s | 0.000 |
| testTier | e2e | 0 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
> 复杂度分母：landed=36 · 有落地 merge=35 · 缺 merge=1 · 缺 Touches=0（缺失者不进入任何 bucket，不当作 0 行/0 Touches）

### 关键路径（P95）

- 最大 P95 阶段：**queue** = 8829.0s，占总延迟 **0.460**（分母：share = component P95 / Σ(queue,worker,fan-in P95); each component is a marginal P95 over the SAME per-task sample set, so shares are an indicative decomposition and are not summed as an identity）
  - queue: P50=128.0s · P95=8829.0s
  - worker: P50=1059.2s · P95=3139.1s
  - fan-in: P50=415.4s · P95=7217.2s
- 逐任务路径总 P95 = 18763.6s（n=30）；独立 ready→done P95 = 17877.8s（n=39）

## 复跑

```bash
node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts --snapshot-in .quay/execution-profile-snapshot-2026-12-10T23Z --json
```

> 同一 frozen input 重放两次，除 `generatedAt` 外 canonical JSON 的 sha256 相同：`70f5d11e8e4593ab1719f28a676ad09ba3c1a728f618643eba7285031b299252`。
