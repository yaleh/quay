---
id: gap-suite-default-oversubscription-assumes-dedicated-host
title: suite 默认 max_oversubscription=1 假设独占宿主：每个新项目默认按 nproc 开满车道
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Finding

**实测（2026-11-06，128 vCPU / 246 GB 共享机，全机读数来自 bpftrace 与 /proc）**：

派生式是 `max(1, floor((nproc − in_use) × oversub / S))`，其中 `oversub`（`max_oversubscription`）默认 **1**、`S`（`max_concurrent_suites`）默认 **1** ⇒ 单套件在这台机器上**被授权约 128 条车道**。

同一台机器上：**25 个 anchor 分布在 21 个项目根、8 个用户**。没有 `suite:` 段的 workspace（claudecodeui、cantus、archguard、meta-cc、plantuml-js、quay-fleet）**全部跑在默认值**上，于是同时出现 `--test-concurrency=92 / 111 / 125 / 127 / 128` 的套件；`loadavg` 103 → 171 → 158；单个套件域的峰值 **65.7 核 / 1,093 个进程**；14:02–16:53 之间 **88 次 cgroup OOM kill**（受害者：node workers、python3、esbuild、chrome）。

关键一点：每个 repo 的 suite 锁（`suite-lock-slots.ts`）明确是 **PER-REPO** 的 —— 所以**没有任何宿主级预约**。默认值的语义是「这台机器全是我的」，而真实语义是「我与另外 20 个项目根共享这台机器」。

> 判读：这不是某个 workspace 配置错了，而是**默认值本身假设了独占**。修某个项目的 `.quay/config.yml` 只能治一个项目，且该文件未受版本控制、换机即回退 —— 判据必须落在**默认值**上。

### Proposed fix（需要人裁定形状）

三个候选，⛔ 不要由执行者自行挑一个实现：

1. 让**默认值**反映「宿主的一份」而非「整台宿主」——例如读一个宿主级声明的项目数/份额（**读宿主，不写字面量**），或
2. 在 init 模板里就带上 `suite:` 段，使**新 workspace 一出生就被限流**；或
3. 在封闭 schema 里加一个显式的 `test_concurrency` 上限键（今天这个上限只能借 `oversub` 乘数**间接**表达，语义错位）。

第 3 条与 `gap-concurrency-literal-only-at-definition-points`（done）确立的「并发值只在唯一定义点出现、其余派生」纪律相符，但会新增一个键，须人确认。

### Dedup / merge 决定

<!-- dedup-ref -->与 `gap-suite-budget-oversubscribe`（done）机制相邻但不同：那条修的是**公式形状**（`Σ lane ≤ nproc × oversub` 不变式、三条推导都读旋钮②），前提是同一 workspace 内的并发套件数 `S`；本条问的是**默认值本身**（`oversub=1`、`S=1`）在**多 workspace / 多用户共享宿主**上的语义，per-repo 锁管不到这个维度。按机制去重（`oversubscription` / `max_oversubscription` / `defaultLaneCount` / 宿主份额）在 todo/ready 池内命中仅为 **0**（`defaultLaneCount` / `oversubscription` 的命中全为 done） ⇒ 无 open peer；merge-candidate 无 open 任务声明 `suite-params.ts` / `runner-concurrency.ts` ⇒ **独立立案**。

## AC

- [ ] 人先裁定修法形状（上面三条中的一条，或第四条），并把裁定逐字记入本任务体；⛔ 执行者不得自行选择实现方向（待外部）。
- [ ] 新初始化的 workspace 得到**有界**默认：`quay init` 之后（或按裁定等价路径）派生的 `--test-concurrency` **严格小于** `os.availableParallelism()`（两个数都贴出来）。
- [ ] 默认值是**宿主派生**的：该值的产生处 grep 不到机器规格字面量（128 / 64 / 16 …），且改动宿主读数（seam）会改变派生值。
- [ ] 老 workspace 同受约束（负控）：**没有** `suite:` 段的 workspace 跑同一默认，⛔ 不是只对 init 新项目生效。
- [ ] 显式上限端到端可见：按裁定设置上限 V ⇒ 被 spawn 的测试进程命令行逐字含 `--test-concurrency=V`，且**不随 nproc 变化**（seam 里改 nproc 读数 ⇒ V 不变）。
- [ ] 不误伤单套件：单 workspace 单套件时仍能用满有界默认允许的车道（⛔ 修复不得把一切压到 1 车道）。
- [ ] `bash scripts/test.sh --for-task gap-suite-default-oversubscription-assumes-dedicated-host --allow-thin` exit 0。
- [ ] 全量 `bash scripts/test.sh` 绿（由 driver 机械 fan-in 验证）（待外部）。

## DoD

在**多项目共享**的真实宿主上（≥5 个项目根、≥2 个套件可能同时起）跑一轮默认配置的套件，贴出：① 被 spawn 的 `--test-concurrency=` 逐字值；② 该轮 `loadavg` 与本套件域的核/进程读数。判据是**默认**不再等于「按 nproc 开满」，⛔ 不是「某个项目被手工写了个小值」；只改 init 模板而老 workspace 仍走 nproc 也不算（负控 AC 会红）。fixture 与单测必要不充分（DIR-026 Reading A）。

## Touches

- plugin/scripts/suite-params.ts
- plugin/scripts/runner-concurrency.ts
- plugin/scripts/full-suite-runner.ts
- plugin/scripts/quay-init.sh
- plugin/scripts/host-share.ts (new)
- plugin/scripts/capability-catalog-declarations.json
- plugin/test/suite-params.test.mjs
- plugin/test/suite-default-host-share.test.mjs (new)
- plugin/test/fixtures/host-share-single.yml (new)
- plugin/test/runner-concurrency.test.mjs
- plugin/test/helpers/resource-gate-harness.mjs
- plugin/test/resource-gate-s03.test.mjs
- plugin/test/full-suite-runner-cgroup.test.mjs
- tasks/gap-suite-default-oversubscription-assumes-dedicated-host.md

> Touches 里 `quay-init.sh` 是 init 侧的落点；若裁定走「init 模板带 `suite:` 段」而模板实际在别处（skill 模板 / provider 维护代码），执行器按实情把真实路径补进本节并留痕。
>
> 2026-12-12 执行者留痕（按裁定候选 1 落实）：**init 侧无需改动** —— 派生不读任何 workspace 路径（既无 `--root` 也无 `.quay/config.yml`），所以 `quay init` 新 workspace 与老 workspace 自动读同一份宿主声明；`quay-init.sh` 与 `suite-params.ts` 因此保持未改（仍在 Touches 内，仅表示允许面）。新增的真实落点是 `plugin/scripts/host-share.ts` + `plugin/test/fixtures/host-share-single.yml` + `plugin/scripts/capability-catalog-declarations.json`（新脚本的 5 项 catalog 声明），以及三个 pinned-formula 测试文件：把「分享前公式形状」固定到 `sharers: 1` fixture 上。

2026-11-06 人工暂停（等待人的裁定）：本任务的修复形状未定 —— 宿主级「份额」默认值 / quay init 模板里带 suite: 段 / 新增显式 test_concurrency 键，三者取舍需要人决定（本任务 AC 已带（待外部）标注）。裁定后改回 ready 即可重派。

## Human Ruling（2026-12-12）

**裁定：采用候选 1 —— 宿主份额声明文件（host-level share declaration）。**

- 形态：所有 workspace 从**同一份宿主级声明**读取份额/项目数（声明缺失或不可读时按 fail-closed 方向的保守份额），派生值 = f(hostParallelism, 份额, S, P)；⛔ 不把机器规格字面量写进源码；改动声明读数必须改变派生值。
- 老 workspace 与 `quay init` 新 workspace 读同一份声明 ⇒ 同时满足 AC2/AC3/AC4。
- 2026-11-06 立案时的急性根因（`process-budget.sh in_use` 假阴性）已由 `gap-process-budget-in-use-undercounts-real-test-load`（done）修掉；今天读数为 `{"total_budget":128,"in_use":7,"available":121,"verdict":"GO"}` 且计数恒等式自洽。本条仍要解决的是**默认语义**（空闲宿主上默认仍等于 nproc；suite 锁 per-repo、无宿主级预约）。
- Touches 追加：宿主级声明的读取模块与其新测试的真实路径（执行者按实情补并把真实路径写进 Touches）。

## Implementation（2026-12-12）

- 单一正本 `plugin/scripts/host-share.ts`：封闭 schema 的宿主级声明（`sharers` + 可选 `max_test_concurrency`），解析顺序 `$QUAY_HOST_SHARE_FILE`（独占 seam）→ `/etc/quay/host-share.yml` → `$XDG_CONFIG_HOME/quay/host-share.yml` → `~/.config/quay/host-share.yml`。缺失/不可读/畸形/未知键/非法值一律**保守份额**（`declared:false` + `fallback_reason`，绝不再退回「整台宿主」），且 `source:null` 使其与「读到了声明」不同形（硬规则 3b）。
- 两条派生同时接入：`runner-concurrency.ts`（直连路径 `defaultTestConcurrency` / `defaultPhaseConcurrencyDirect`）与 `full-suite-runner.ts`（runner 路径 `defaultLaneCount` / `defaultPhaseConcurrency`）。
- **不双重折算**：workspace 显式声明了自己的宿主份额时（`QUAY_MAX_OVERSUBSCRIPTION` / `RESOURCE_GATE_OVERSUBSCRIPTION` 非空 —— 人 2026-11-06 的 `0.1875 = 24/128` 正是这种声明），宿主级缺省让位（`hostShareForDefault()` 返回 null），否则 24 车道会被再除一次成 2 车道。
