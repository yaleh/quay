# 执行吞吐 72h 分阶段画像（机器基线）

> 生成于 `2026-12-12T17:30:24.984Z` · 窗口 `2026-12-09T17:00:00.000Z` → `2026-12-12T17:00:00.000Z`（UTC，72h）
>
> 机器基线是 `docs/analysis/execution-throughput-profile-72h.json`；本文是它的可读视图。
> 复跑：见文末命令。同一 frozen input 的 canonical JSON sha256 = `a188ace3f5ef7e4e4008349223ad06b22c19041e27713f0e8daa7cfd962fc0f7`。

## 口径

- **accepted landed tasks/h** = 窗口内目标分支上 done-flip 提交去重后的任务数 ÷ 窗口小时数。done-flip 是 fan-in 在验收门通过后的产物，本工具不重新裁定验收。
- **阶段 P50/P95** 是各阶段**边缘分布**，每个阶段自带 n 与分母；不同阶段的任务集合不同，⛔ 不把不同阶段的 P95 相加冒充端到端恒等式。
- **critical path** 只用同一批「同时具备 queue + worker + fan-in 载体」的已落地任务做逐任务可加分解；share 的分母写在 `criticalPath.denominator`。
- **not-evaluated**：缺失载体、损坏载体、窗口内空样本一律 `n=null/p50=null` 并给出原因，**不补零**。
- **复杂度分桶**：changed-lines / Touches 数 / test tier；n < 5 标 `insufficient-sample`，不跨桶外推。

## 总表

| 项目 | 状态 | accepted landed | tasks/h | worker P95 | fan-in P95 | P95 关键路径 | 占比 |
|---|---|---|---|---|---|---|---|
| quay | evaluated | 116 | 1.611 | 1881.2s | 13694.6s | fan-in | 0.486 |

## quay

- root: `/data/home/yale/work/quay` · target branch: `develop` · head: `1e6bd645df5d3b0acfd0d5bd22a88d5dbe2214d1`

### 原始输入（指纹）

| source | path | sha256 | lineCount | windowRecords | malformed | evaluated |
|---|---|---|---|---|---|---|
| checker-cost | `/data/home/yale/work/quay/.quay/checker-cost.jsonl` | `31b8e1177f592d79ed801d31c267ab14e0a32a150f1fd8ec640e525d573da8e5` | 566180 | 23276 | 0 | yes |
| fan-in-step-trace | `/data/home/yale/work/quay/.quay/fan-in-step-trace.jsonl` | `164c99d072c924966407f486a6b35648f17cfc94e1dbb193fd894a7042e8d7be` | 33756 | 3895 | 0 | yes |
| per-task-suite-records | `/data/home/yale/work/quay/.quay/per-task-suite-records.jsonl` | `e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855` | 635 | 0 | 0 | yes |
| promotion-outcome | `/data/home/yale/work/quay/.quay/promotion-outcome.jsonl` | `8a413b1cbf59c919bc2a96f319b1336ee8d0086fd1a53210777dcf6ba123bad3` | 82376 | 3128 | 0 | yes |
| task-status-events | `/data/home/yale/work/quay/.quay/task-status-events.jsonl` | `d052484b2b6ef783a7ff2b0b563d464fdde775f9674c79eb927426fb837161c5` | 2592 | 387 | 0 | yes |
| verification-round | `/data/home/yale/work/quay/.quay/verification-round.jsonl` | `27a6cd2e36a52f7408a2facd87b54e14817d0e2862a55e07778c202543c34c48` | 60 | 59 | 0 | yes |
| worker-outcome | `/data/home/yale/work/quay/.quay/worker-outcome.jsonl` | `d78be9dbe3f88ec1cca39d406ad9c452d2869518fbd617f1fe678bf578b1903e` | 4043 | 162 | 0 | yes |
| worker-round | `/data/home/yale/work/quay/.quay/worker-round.jsonl` | `cf011e1eb569a4a2a11712163e83c9363f75639e6eefa3d43160083d51315102` | 1536 | 1529 | 0 | yes |

### 阶段 P50/P95

| stage | n | P50 | P95 | min | max | 载体 |
|---|---|---|---|---|---|---|
| queue | 159 | 930.9s | 19323.5s | 16.3s | 30136.9s | evaluated |
| selector | — | NOT-EVALUATED | NOT-EVALUATED | — | — | NOT-EVALUATED: no-carrier: no raw carrier records the selector call's duration (worker-round records the pick; worker-outcome records a free-text reason); the instrument will not synthesize one |
| worker-llm | 89 | 760.8s | 1881.2s | 121.5s | 5057.4s | evaluated |
| tool | 23263 | 52ms | 5.0s | 1ms | 162.0s | evaluated |
| shell | 1235 | 148ms | 27.9s | 1ms | 73.3s | evaluated |
| scoped-test | 118 | 46.1s | 125.2s | 25.0s | 267.7s | evaluated |
| suite | 59 | 415.4s | 759.0s | 26.5s | 829.6s | evaluated |
| fan-in | 117 | 595.5s | 13694.6s | 1.7s | 26496.9s | evaluated |
| land | 125 | 25.5s | 30.7s | 56ms | 35.4s | evaluated |
| merge-develop | 201 | 25.3s | 30.3s | 4ms | 66.9s | evaluated |
| typecheck | 165 | 134ms | 1.9s | 121ms | 3.6s | evaluated |
| suite-wait | 71 | 97.8s | 1038.9s | 2.2s | 1201.4s | evaluated |

#### fan-in 步记账（跳过/缓存 ≠ 0ms）

| step | records | executed | cache-hit | skipped | failed executions | reasons |
|---|---|---|---|---|---|---|
| ac-gate | 127 | 127 | 0 | 0 | 0 | — |
| ac-precheck | 146 | 146 | 0 | 0 | 0 | — |
| anti-drift | 165 | 165 | 0 | 0 | 0 | — |
| anti-drift-land | 127 | 127 | 0 | 0 | 0 | — |
| baseline-red | 62 | 62 | 0 | 0 | 27 | baseline-side signatures unevaluable: no-failure-signature-lines×11 |
| baseline-red-exempt | 35 | 35 | 0 | 0 | 0 | task red set is verbatim-equal to the develop baseline red set (1 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×16, task red set is verbatim-equal to the develop baseline red set (2 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×3, task red set is verbatim-equal to the develop baseline red set (4 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×2, task red set is verbatim-equal to the develop baseline red set (11 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×7, task red set is verbatim-equal to the develop baseline red set (15 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×1, task red set is verbatim-equal to the develop baseline red set (14 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×1, task red set is verbatim-equal to the develop baseline red set (5 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×4, task red set is verbatim-equal to the develop baseline red set (3 red point(s)) — landing as green (no gate relaxed: a new/changed red would have hard-failed)×1 |
| build-dist | 165 | 165 | 0 | 0 | 0 | — |
| dark-axis | 127 | 127 | 0 | 0 | 1 | — |
| delta-shadow | 165 | 165 | 0 | 0 | 0 | — |
| develop-red-set | 51 | 51 | 0 | 0 | 0 | — |
| doc-check | 138 | 138 | 0 | 0 | 0 | — |
| ff | 125 | 125 | 0 | 0 | 8 | — |
| merge-develop | 201 | 201 | 0 | 0 | 36 | — |
| rerun | 64 | 64 | 0 | 0 | 62 | — |
| scoped-gate | 165 | 118 | 47 | 0 | 1 | cache-hit(worker-premerge)×47 |
| slice-readings-post | 125 | 20 | 0 | 105 | 0 | no-baseline×105 |
| suite-end | 147 | 147 | 0 | 0 | 75 | suite red×66, static-check red — failed checkers: kernel-sibling-resolution-check(exit=1) (0 tests executed)×1, suite not run (refused): [full-suite-runner] SUITE-NOT-RUN branch=resource-gate-wait ts=2026-12-11T06:04:07.689Z reason="resource gate says WAIT — => WAIT: CPU 饥饿（some avg10 >= 60）。重型测试在此负载下会超时（实测 48.8s vs 隔离 2.0s）" — no test was executed by this round×1, suite not run (refused): [full-suite-runner] SUITE-NOT-RUN branch=resource-gate-wait ts=2026-12-11T06:15:17.317Z reason="resource gate says WAIT — => WAIT: CPU 饥饿（some avg10 >= 60）。重型测试在此负载下会超时（实测 48.8s vs 隔离 2.0s）" — no test was executed by this round×1, static-check red — failed checkers: it0-split-or-commit-check(exit=1) (0 tests executed)×5, static-check red — failed checkers: rhythm-consumer-check(exit=1) (0 tests executed)×1 |
| suite-incomplete | 9 | 9 | 0 | 0 | 9 | incomplete suite (682/682 files)×2, incomplete suite (683/683 files) — static-check red — failed checkers: kernel-sibling-resolution-check(exit=1) (0 tests executed)×1, incomplete suite (630/630 files) — static-check red — failed checkers: it0-split-or-commit-check(exit=1) (0 tests executed)×2, incomplete suite (1129/1129 files) — static-check red — failed checkers: it0-split-or-commit-check(exit=1) (0 tests executed)×2, incomplete suite (1128/1128 files) — static-check red — failed checkers: it0-split-or-commit-check(exit=1) (0 tests executed)×1, incomplete suite (707/707 files) — static-check red — failed checkers: rhythm-consumer-check(exit=1) (0 tests executed)×1 |
| suite-mirror | 109 | 109 | 0 | 0 | 0 | — |
| suite-recovery | 9 | 9 | 0 | 0 | 9 | incomplete×2, incomplete — static-check red — failed checkers: kernel-sibling-resolution-check(exit=1) (0 tests executed)×1, incomplete — static-check red — failed checkers: it0-split-or-commit-check(exit=1) (0 tests executed)×5, incomplete — static-check red — failed checkers: rhythm-consumer-check(exit=1) (0 tests executed)×1 |
| suite-recovery-blocked | 9 | 9 | 0 | 0 | 9 | recovery exhausted at floor concurrency 16 — no declared rung produced a complete verdict (16); needs a code/config fix, see plugin/scripts/full-suite-runner.ts×2, static gate failed closed on kernel-sibling-resolution-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-selector-fastpath-deterministic-replay~wk-prod-anchor~1796949505458-971e6c.log×1, static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-goal918-carrier-retreat-prod-shaped-gate~wk-prod-anchor~1796979785329-8924ab.log×1, static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-goal918-carrier-retreat-prod-shaped-gate~wk-prod-anchor~1796981480921-117bf6.log×1, static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-resource-gate-test-surface-env-hermeticity~wk-prod-anchor~1796981143860-43e138.log×1, static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-resource-gate-test-surface-env-hermeticity~wk-prod-anchor~1796981480866-9b1c86.log×1, static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-develop-baseline-fix-20261211t0851z~wk-prod-anchor~1796981996156-86bcb1.log×1, static gate failed closed on rhythm-consumer-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-ready-pool-starvation-readings~wk-prod-anchor~1797090996807-9b7ee0.log×1 |
| suite-rerun-green | 2 | 2 | 0 | 0 | 0 | in-round rerun green on 1 named file(s) — landing as green×2 |
| suite-skip | 18 | 18 | 0 | 0 | 0 | doc-only-delta×16, develop-advance-doc-only-reuse×2 |
| suite-start | 146 | 146 | 0 | 0 | 0 | — |
| typecheck | 165 | 165 | 0 | 0 | 0 | — |

**accepted landed**: 116 tasks / 72h = 1.611 tasks/h（分母：distinct done-flip task ids / 72h window (numerator=116, commits=125)）

**retry/task**: nTasks=116 · rounds/task P50=1.000 P95=3.000 · retries/task P50=0.000 P95=2.000
**slot**: rounds=1529 · busy(round)=0.238 · idle=0.762 · busy(time)=0.606 · mean in-flight=0.742

### 复杂度分桶

| axis | bucket | n | comparable | mean changed-lines | worker P50 | worker P95 | retries P50 |
|---|---|---|---|---|---|---|---|
| changedLines | 0-50 | 20 | yes | 12.05 | 456.4s | 5057.4s | 0.000 |
| changedLines | 51-200 | 23 | yes | 116.391 | 857.2s | 3939.0s | 0.000 |
| changedLines | >200 | 66 | yes | 1467.758 | 1026.8s | 1985.2s | 0.000 |
| touches | 1-3 | 38 | yes | 178.868 | 631.1s | 1985.2s | 0.000 |
| touches | 4-8 | 49 | yes | 1113.776 | 867.3s | 1741.3s | 0.000 |
| touches | >8 | 22 | yes | 1746.273 | 1217.5s | 3939.0s | 0.000 |
| testTier | none | 17 | yes | 20.176 | 456.4s | 5057.4s | 0.000 |
| testTier | unit | 91 | yes | 1084.341 | 909.7s | 2444.1s | 0.000 |
| testTier | e2e | 1 | NO（insufficient-sample） | — | NOT-EVALUATED | NOT-EVALUATED | NOT-EVALUATED |
> 复杂度分母：landed=116 · 有落地 merge=109 · 缺 merge=7 · 缺 Touches=0（缺失者不进入任何 bucket，不当作 0 行/0 Touches）

### 关键路径（P95）

- 最大 P95 阶段：**fan-in** = 15515.6s，占总延迟 **0.486**（分母：share = component P95 / Σ(queue,worker,fan-in P95); each component is a marginal P95 over the SAME per-task sample set, so shares are an indicative decomposition and are not summed as an identity）
  - queue: P50=209.9s · P95=13973.0s
  - worker: P50=847.7s · P95=2444.1s
  - fan-in: P50=573.8s · P95=15515.6s
- 逐任务路径总 P95 = 24968.8s（n=70）；独立 ready→done P95 = 19011.8s（n=122）

## 复跑

```bash
node --experimental-strip-types plugin/scripts/execution-throughput-profile.ts --project quay=/data/home/yale/work/quay --end 2026-12-12T17:00:00.000Z --window-hours 72 --snapshot-out <dir> --out-json <file> --out-md <file>
```

> 同一 frozen input 重放两次，除 `generatedAt` 外 canonical JSON 的 sha256 相同：`a188ace3f5ef7e4e4008349223ad06b22c19041e27713f0e8daa7cfd962fc0f7`。
