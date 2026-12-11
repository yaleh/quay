---
id: gap-resource-gate-host-psi-starves-idle-workspace
title: 共享宿主 PSI 让空闲 workspace 被 resource-gate 挡死：宿主 some avg10 82 而本 cgroup
  PSI=0.00、CPU 91% idle
status: needs-human
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
---
## Finding
2026-12-11 14:15–14:26（本地）本 workspace **in_flight=0 持续 >10 分钟**：worker 与 promotion driver 都停在 `resource-gate-wait`，且唯一的 WAIT 分项是 CPU。

阻塞时刻的 gate 读数（`bash plugin/scripts/resource-gate.sh --for full-suite --json`）：`cpu_stall_avg10` 79–84 vs `cpu_limit 60`，`cpu_stall_avg300` 80.8；而 `mem_wait=0`、`load_wait=0`（loadavg 15/128）、`procs_blocked=0`、没有 suite 在跑（`worktree_node_tests=0`、`budget_in_use=0`）。

同一时刻本 workspace 的**直接**读数：
- 自己的 cgroup `/sys/fs/cgroup/user.slice/.../quay-anchor-quay-*.scope/cpu.pressure` = **0.00**（avg10/avg60/avg300 全 0）；
- `cpu.max = max`、`nr_throttled = 0`、`throttled_usec = 0`；
- `vmstat` CPU idle 83–91%，runnable 12–15（128 CPU）。

而宿主级 `/proc/pressure/cpu` `some avg10` ≈ 82–84，来源是同机其他租户/会话（一个 299% 的 `openviking-server`、若干 100–152% 的 claude `MainThread`、一个 `--cpuset-cpus=0-31` 的 docker runner 等），**没有一个在本 workspace 的 cgroup 里**。

⇒ `resource-gate.sh` 读的是**宿主级代理量**，无法区分「机器被邻居占着」与「本 workspace 会跑慢」，因此会把一个自身完全空闲的 workspace **无限期**挡住。这是硬规则 4b（代理量 vs 直接量）；也是 3b 的同族：单一读数无法把两种状态分开。发生率：本窗口 1 次（≥11 分钟）；机制在共享宿主上是结构性的，预期会复发。同族先例 `gap-resource-gate-psi-does-not-capture-load-flake-driver`（done）测的是反方向（PSI 太低而 load flake），本条是 PSI 被邻居抬高。

**已执行的临时缓解（必须回退，⛔ 不得固化为默认）**：2026-12-11T06:26:41Z 以 `RESOURCE_GATE_CPU_LIMIT=85` 重启了 anchor（新 pid 见 `.quay/anchor.pid`；旧 anchor 3934813 已 graceful-stop，`driver-anchor.ts __anchor --root <root> --takeover <旧 pid>` + SIGTERM 的内部配方）。重启后 gate 读数 `cpu_stall_avg10 81.09 vs 85` ⇒ GO。这只是环境变量覆盖，没有改任何代码或默认阈值。

## AC
- [ ] AC1（正臂，own-idle）：受控运行中输入「宿主 `some avg10` ≥ CPU_LIMIT」+「本 cgroup `cpu.pressure` = 0.00」+「runq < nproc」⇒ gate 返回 GO，并同时打印两个读数与一个**独立**的 reason（如 `own-cgroup-idle`），不得与「资源充足」同形。用既有 `RESOURCE_GATE_TEST_CPU_AVG10` 等 seam + 一个 cgroup 路径 seam 即可复现，不依赖真实宿主负载。
- [ ] AC2（负臂，能取假）：同样的宿主读数下，本 cgroup pressure 高（或本 cgroup 被 throttle / runq ≥ nproc）⇒ WAIT；并且把「读本 cgroup」这一步关掉后，AC1 的输入必须回到 WAIT（mutation 实测，两个方向都要打印）。
- [ ] AC3（生产面，硬规则 4 推论三）：实现落地后的真实运行中，一次「宿主 PSI ≥ limit 而本 cgroup PSI = 0」的轮次在**生产载体**里记录 GO（含 own-idle reason）并实际派发；一次「本 cgroup 真受压」的轮次仍 WAIT。只计实现落地之后的时间窗。
- [ ] AC4（不回归 / 不固化临时值）：`RESOURCE_GATE_CPU_LIMIT` 仍是覆盖项而非新默认；`CPU_LIMIT` 与 `cap-from-gate.ts` 的 WAIT_THRESHOLD 漂移不变量仍绿；mem/load/`instrument_failure` 字段语义不变；现有 8 个 `resource-gate-s0*.test.mjs` 全绿。若改 `resource-gate.sh` 触发 sh-census 基线，按既有规则**提交**基线变更（⛔ 静默下调）。

## DoD
- [ ] 真实落地：`resource-gate.sh` 从 `/proc/self/cgroup` 派生并读取**本 workspace 自己的 cgroup PSI**，与宿主 PSI 并列输出；AC1 场景在**不设置** `RESOURCE_GATE_CPU_LIMIT` 的情况下实际 GO 并派发。
- [ ] 回退完成并留痕：宿主 PSI 持续 < 60 后，anchor 以不带 `RESOURCE_GATE_CPU_LIMIT` 的方式重启；任务体记录重启时刻与回退后的 gate 读数（证明临时值没有变成默认）。
- [ ] 硬规则 4c：在 Evidence 里写出「`/sys/fs/cgroup/.../cpu.pressure` → 读取层 → verdict 字段」的完整链路，逐层说明该量不会被改写/抹掉。

## Touches
- plugin/scripts/resource-gate.sh
- plugin/scripts/cap-from-gate.ts
- plugin/test/resource-gate-s01.test.mjs
- plugin/test/resource-gate-s02.test.mjs
- plugin/test/resource-gate-s03.test.mjs
- plugin/test/resource-gate-s04.test.mjs
- plugin/test/resource-gate-s05.test.mjs
- plugin/test/resource-gate-s06.test.mjs
- plugin/test/resource-gate-s07.test.mjs
- plugin/test/resource-gate-s08.test.mjs
- tasks/gap-resource-gate-host-psi-starves-idle-workspace.md

## Needs-Human

**执行 2026-12-11T06:31:08.017Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC3（生产面，硬规则 4 推论三）：实现落地后的真实运行中，一次「宿主 PSI ≥ limit 而本 cgroup PSI = 0」的轮次在**生产载体**里记录 GO（含 own-idle reason）并实际派发；一次「本 cgroup 真受压」的轮次仍 WAIT。只计实现落地之后的时间窗。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）
