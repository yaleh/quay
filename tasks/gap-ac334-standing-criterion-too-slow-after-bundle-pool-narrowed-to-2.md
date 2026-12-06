---
id: gap-ac334-standing-criterion-too-slow-after-bundle-pool-narrowed-to-2
title: AC-334 的常驻判据再次超出 55s 预算约一个数量级：bundle 池在 2026-12-04 从宿主宽度收到
  buildConcurrency()=2（4GiB/2GiB），实测单次 publish ≈10 分钟；且两条 RED 控制装配同一份 full-tree
  产物两次
status: needs-human
labels:
  - gap
  - defect
  - priority:p1
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-334
---
## Proposal

GOAL-029 / AC-334 的常驻判据是 `timeout 55 node --experimental-strip-types --test plugin/test/shipped-set.test.mjs`。本轮直接实跑该判据：

```
$ timeout 55 node --experimental-strip-types --test plugin/test/shipped-set.test.mjs
rc=124   CAUSE=shipped-set-test-too-slow — exceeded 55s, a standing criterion must be cheap
```

gate ledger 里这不是抖动：复跑恢复后 **2026-12-04 2 次、2026-12-05 23 次，全部是同一条 `too-slow`**；上一次 `pass` 是 **2026-10-21T05:13:30Z**。本轮我另外用 400s 预算跑了同一条命令，**仍然没跑完**：`EXIT=124`、`cancelled 1`、`duration_ms 399972`，被杀的正是第一条 RED 控制里那次 publish（当时已写出 86/138 个 `scripts/dist/*.js`）——**超 55s 预算约一个数量级，不是零点几秒的余量问题**。

### 不是「产物里混进了开发期内容」

本轮实跑里干净产物**命中了 suite-shared 构建缓存**（`/tmp/quay-real-install-build-cache/shipped-dev-7eccd927…`），读数 `316 files / 79864595 bytes / 7796 .sh lines, 21 rule(s), 0 forbidden`，`.sh 75 ⊆ reachable 75`。断言面是绿的；红的是**这条判据自己的代价**。

### 根因一（主因，实测）：bundle 池宽度在 2026-12-04 从宿主宽度收到 2

`packages/quay/scripts/build-plugin-dist.mjs:755-757` 现在的表达式：

```js
const recycleEvery = opts.recycleService ? 1 : (opts.recycleEvery ?? (opts.concurrency === undefined ? 16 : 0));
const requested = opts.concurrency ?? (recycleEvery > 0 ? buildConcurrency() : entryBundleWidth(jobs.length));
```

而 `buildConcurrency()`（`packages/quay/scripts/build-memory-scope.mjs:116-123`）是 `min(availableParallelism, floor(4GiB / 2GiB))`。本机直接 import 实测：`{"buildConcurrency":2,"slots":5,"cpus":128}`。commit **`5466b8d5f`（2026-12-04，「enforce hard cgroup limits for esbuild builds」）之前**同一行走 `entryBundleWidth()` = `min(entries, availableParallelism)` ≈ 138。

本轮实测（2026-12-05 13:56–14:02，loadavg 62–150，同一棵 stub 树）：

- 干净产物：缓存命中，几乎不耗时；
- 第一条 RED 控制发起的一次真实 `publish-dist-branch.sh --no-build` 里，`build-plugin-dist` 在 **400 秒预算耗尽**时只写出 **86/138** 个 `scripts/dist/*.js`（≈4.6s/入口，按产物里 136 个 `scripts/dist` + 2 个 `gate-scripts/dist` 计）；线性外推**单次 publish ≈ 10 分钟**；
- 该 build 的 systemd scope 读数（`/sys/fs/cgroup/.../quay-build-*.service`）：`memory.current` 1.48 GiB / `memory.max` 4 GiB、`memory.events oom_kill 0`、`cpu.stat throttled_usec 0`、`usage_usec` ≈ 590s（≈3.7 核在跑）⇒ 它**在真干活**，不是被内存边界卡死、也不是被 flock 挡住；是宽度 2 × GOMAXPROCS=4 把 138 个入口压在 ~4 核上。

对照（上一轮任务的完成记录，同一台机、宽池）：整次 publish **3,952ms**，判据 **14.9s**。⇒ 宽度这一个改动把单次 publish 从 ~4s 拉到 ~10 分钟。

### 根因二（放大器）：同一份 full-tree 产物被装配了两次

`plugin/test/shipped-set.test.mjs` 每次运行的装配点：

1. `before()`（`:188-200`）：干净产物——通常命中 suite-shared 缓存（本轮命中）；
2. `:294`：AC2 控制去掉 rsync 排除表后 `runPublish(stub, "probe-dist")`；
3. `:413`：`extractArtifactUnfiltered()` 再 `runPublish(stub, "probe-unfiltered")`——**同一个 stub、同一处变异、同样 `--no-build`**，产出与第 2 点同一份 full-tree 产物。

上一轮任务的完成记录明写「未做 (A)：单 (B) 已把判据从 57.7s 压到 14.9s」——在宽度=2 的今天，(A) 已经是必需的一半。

### 为什么上一次的修复没有守住

<!-- dedup-ref -->
三个既有任务都挂 `goal_ac: AC-334` 且都是 `done`：`gap-shipped-plugin-tree-excludes-dev-only-content-and-has-a-shrink-only-size-ratchet`（造了本测试与棘轮）、`gap-shipped-set-per-run-criterion-gates-churn-prone-artifact-totals`（把产物自身总量移出 per-run 判定）、`gap-shipped-set-test-exceeds-55s-budget-sequential-bundling`（把 57.7s 压到 14.9s）。第三个的修法是把 `bundleEntries` 的串行 loop 换成**宿主宽度**的并发池，并把 14.9s 当作这条常驻判据的长期余量。7 周后，commit `5466b8d5f` 为修「esbuild 服务跨 152 个入口累积 >20GiB RSS」（代码注释原话，配套 done 任务 `gap-build-dist-missing-gomemlimit-unbounded-esbuild-service`）把宽度换成 `buildConcurrency()`=2 + 每 16 个入口回收服务；**没有任何测试钉住「这条常驻判据的代价」**，所以 14.9s 的前提被静默反转，判据从 2026-12-04 起每轮 124。

⛔ 不是要拆掉 4GiB 硬边界：`oom_kill 0` 必须保住。要修的是「**2GiB/入口**」这个没有被测量支撑的除数——上一轮实测每次 bundle 的峰值 RSS 在宽度 1..115 上基本不变（~113MB，宽池不比串行多占内存），而每 16 个入口回收已经把服务驻留内存封顶。

### 修法（两条都要；实现细节执行者自选）

1. **恢复 bundle 吞吐，同时保住硬内存边界**：保留 systemd scope / `MemoryMax=4G` / 每批回收，但让池宽由**实测的每 build 峰值 RSS** 与可用预算推导（而不是 2GiB/入口的猜测），并在 AC 里贴 A/B 读数（同树、同入口集、旧宽度 vs 新宽度）与 `memory.peak`、`oom_kill`。若改派生式，注意 CLAUDE.md 硬规则 4 推论二：不得写死并发字面量。
2. **去掉重复装配**：两条 RED 控制共用**一次** full-tree 装配，或把 full-tree 变体也纳入 suite-shared 构建缓存（键 = tree oid + 变体）。

⛔ 不许这样「修绿」：调高 55s（criterion 在 AC 记录里，不动）；把 RED 控制降级成 fixture 重实现；删弱 forbidden 棘轮或任何一条控制；去掉 `build-memory-scope` 的硬内存边界或回收（`oom_kill` 必须仍为 0）；reanchor `plugin/shipped-set-baseline.json`（产物内容不应变化）。

## AC

- [ ] AC0：判据实跑 rc=0 且 **不是 124**，贴 `timeout 55 node --experimental-strip-types --test plugin/test/shipped-set.test.mjs` 的退出码与尾部原始输出。
- [ ] AC1：余量读数：同一宿主 `time` 的 `real` 行 **≤ 30s**（≥1.8× 余量），并注明当时的 `loadavg`。
- [ ] AC2：**冷构建缓存**也成立：用 `QUAY_TEST_SHARED_BUILD_CACHE=$(mktemp -d) timeout 55 node --experimental-strip-types --test plugin/test/shipped-set.test.mjs` 强制空缓存重跑判据，仍 rc=0，贴读数。⭐ 核心：只靠热缓存变绿不算修好。
- [ ] AC3：A/B 实测（同树、同入口集）：旧宽度（`buildConcurrency()`=2）vs 修复后的宽度，各 `time` 一次 `build-plugin-dist`，贴墙钟；并贴该次 scope 的 `memory.peak` 与 `memory.events`（`oom_kill` 必须为 0）。
- [ ] AC4：重复装配已消除：贴 `grep -n 'runPublish(' plugin/test/shipped-set.test.mjs` 与装配次数读数，证明 full-tree 产物只装配一次（或其第二次是缓存命中）。
- [ ] AC5：两条 RED 控制未被削弱：`grep -c 'AC2 control' plugin/test/shipped-set.test.mjs` ≥ 2；把 `plugin/scripts/publish-dist-branch.sh` 的 rsync 排除表恢复为全量后判据转红（rc≠0，失败信息指名 `test` / `fixtures` / `scripts/checker-mutation-cases` 之一）。
- [ ] AC6：产物未变：修复前后各装配一次，产物 `files` 与 `shLines` 与 `plugin/shipped-set-baseline.json` 的 `shipped` 逐位相等（**不 reanchor**）；若 `files` 变化，贴逐项差异并解释原因。
- [ ] AC7：同路径其它消费者未改红：`node --experimental-strip-types --test packages/quay/test/build-plugin-dist.test.mjs packages/quay/test/build-dist.test.mjs plugin/test/shipped-shell-reachability.test.mjs plugin/test/verify-plugin-channel-assertions.test.mjs` rc=0。
- [ ] AC8：`bash scripts/test.sh --for-task gap-ac334-standing-criterion-too-slow-after-bundle-pool-narrowed-to-2` rc=0 且执行 ≥1 个测试文件。

## DoD

真实落地：AC-334 的判据在本机实跑绿（不是 124），且**冷构建缓存**下仍有 ≥1.8× 余量（AC2 + AC3 的读数支撑）；发布产物的 forbidden 三轴仍为 0、两条 RED 控制仍能把它打红、4GiB 硬内存边界仍在（`oom_kill 0`）、入库基线未被 reanchor。仅「热缓存下变快」「把控制搬出判据文件」「调高 55s」均不算完成。

## Touches

- `plugin/test/shipped-set.test.mjs`
- `plugin/test/helpers/real-install-shared-build.mjs`
- `packages/quay/scripts/build-plugin-dist.mjs`
- `packages/quay/scripts/build-memory-scope.mjs`
- `packages/quay/test/build-plugin-dist.test.mjs`
- `tasks/gap-ac334-standing-criterion-too-slow-after-bundle-pool-narrowed-to-2.md`

## Blocker

**2026-12-06T14:11:03.010Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 0/9，剩余未勾 9）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：58321bca-2610-4feb-b05d-d674f9a2cfc0
