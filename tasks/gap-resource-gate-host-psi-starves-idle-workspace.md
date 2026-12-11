---
id: gap-resource-gate-host-psi-starves-idle-workspace
title: 共享宿主 PSI 让空闲 workspace 被 resource-gate 挡死：宿主 some avg10 82 而本 cgroup
  PSI=0.00、CPU 91% idle
status: ready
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
- [x] AC1（正臂，own-idle）：受控运行中输入「宿主 `some avg10` ≥ CPU_LIMIT」+「本 cgroup `cpu.pressure` = 0.00」+「runq < nproc」⇒ gate 返回 GO，并同时打印两个读数与一个**独立**的 reason（如 `own-cgroup-idle`），不得与「资源充足」同形。用既有 `RESOURCE_GATE_TEST_CPU_AVG10` 等 seam + 一个 cgroup 路径 seam 即可复现，不依赖真实宿主负载。
- [x] AC2（负臂，能取假）：同样的宿主读数下，本 cgroup pressure 高（或本 cgroup 被 throttle / runq ≥ nproc）⇒ WAIT；并且把「读本 cgroup」这一步关掉后，AC1 的输入必须回到 WAIT（mutation 实测，两个方向都要打印）。
- [ ] AC3（生产面，硬规则 4 推论三）：实现落地后的真实运行中，一次「宿主 PSI ≥ limit 而本 cgroup PSI = 0」的轮次在**生产载体**里记录 GO（含 own-idle reason）并实际派发；一次「本 cgroup 真受压」的轮次仍 WAIT。只计实现落地之后的时间窗（待外部）。
- [x] AC4（不回归 / 不固化临时值）：`RESOURCE_GATE_CPU_LIMIT` 仍是覆盖项而非新默认；`CPU_LIMIT` 与 `cap-from-gate.ts` 的 WAIT_THRESHOLD 漂移不变量仍绿；mem/load/`instrument_failure` 字段语义不变；现有 8 个 `resource-gate-s0*.test.mjs` 全绿。若改 `resource-gate.sh` 触发 sh-census 基线，按既有规则**提交**基线变更（⛔ 静默下调）。

## DoD
- [ ] 真实落地：`resource-gate.sh` 从 `/proc/self/cgroup` 派生并读取**本 workspace 自己的 cgroup PSI**，与宿主 PSI 并列输出；AC1 场景在**不设置** `RESOURCE_GATE_CPU_LIMIT` 的情况下实际 GO 并派发（实现已在分支落地并在真实载体上 GO，见 Evidence；「落地后生产轮次的实际派发」只计落地之后的时间窗）（待外部）
- [ ] 回退完成并留痕：宿主 PSI 持续 < 60 后，anchor 以不带 `RESOURCE_GATE_CPU_LIMIT` 的方式重启；任务体记录重启时刻与回退后的 gate 读数（证明临时值没有变成默认）——操作者动作 + 前置未满足，见 Evidence 的 **PARKED** 行（待外部）
- [x] 硬规则 4c：在 Evidence 里写出「`/sys/fs/cgroup/.../cpu.pressure` → 读取层 → verdict 字段」的完整链路，逐层说明该量不会被改写/抹掉。

## Touches
- plugin/scripts/resource-gate.sh
- plugin/scripts/cap-from-gate.ts
- plugin/sh-census-baseline.json
- plugin/test/helpers/resource-gate-harness.mjs
- plugin/test/resource-gate-s01.test.mjs
- plugin/test/resource-gate-s02.test.mjs
- plugin/test/resource-gate-s03.test.mjs
- plugin/test/resource-gate-s04.test.mjs
- plugin/test/resource-gate-s05.test.mjs
- plugin/test/resource-gate-s06.test.mjs
- plugin/test/resource-gate-s07.test.mjs
- plugin/test/resource-gate-s08.test.mjs
- tasks/gap-resource-gate-host-psi-starves-idle-workspace.md

## Evidence

**实现（分支 `task/gap-resource-gate-host-psi-starves-idle-workspace`，commit 9dbc45309）**
- `plugin/scripts/resource-gate.sh`：从 `/proc/self/cgroup` 派生 `0::<path>` 并以 `/sys/fs/cgroup` 为挂载根；`read_own_cpu_psi` 读 `<own>/cpu.pressure` 的 `some avg10`；`read_own_throttle` 读 `<own>/cpu.max`（`max` ⇒ `not-limited`，结构上不可能被 throttle）与 `<own>/cpu.stat` 的 `nr_throttled` 在 100ms 窗口内的**增量**（cumulative>0 会永久否决，故取增量）。新增 verdict 分支 `own-cgroup-idle`；文本新增 `own_cpu_psi(some avg10)=…` 与 `own_cgroup=… own_throttled=… own_idle_enabled=…` 两行；JSON 新增 `own_cgroup/own_cpu_stall_avg10/own_psi_limit/own_throttled/own_idle/own_idle_enabled`。
- `plugin/scripts/cap-from-gate.ts`：`GateReport` 解析 `own_cpu_psi(...)`（⛔ 与 host `cpu_stall(...)` 不同字段）与 own-idle 标记；`computeEffectiveCap` 结果多两个字段，CLI 并列打印。**band 仍按 host 定义**（observation 轴与 gate 的 `cpu_wait` 同义；own-idle 的 GO 是 gate 的 verdict，由 `resourceGateCheck` 读 JSON 的 `verdict`）。
- `plugin/test/helpers/resource-gate-harness.mjs`：`runGate` 默认把 own-cgroup 钉到一个 **busy** fixture（own PSI 50）⇒ 既有测试的 host-only 语义与宿主无关；`ownCgroupFixture()` 造 per-test fixture；`RESOURCE_GATE_TEST_CGROUP_DIR: null` = 不设 seam（读真实 `/proc/self/cgroup`）。另 pin `RESOURCE_GATE_CPU_LIMIT`（上轮 commit e15b9f2a1）——否则生产临时覆盖 85 会改写受控 shard 的阈值。
- `plugin/sh-census-baseline.json`：6878 → 6927（+49 code lines，唯一 `.sh` = `resource-gate.sh` 348→397；`_reanchorLog` 内逐条归因，已随同一个提交落盘）。`sh-census-check.ts --json` exit 0。

**AC1（受控正臂）** — `node --test plugin/test/resource-gate-s02.test.mjs`：`AC1 (own-idle positive arm) …` PASS。
输入（seams，不依赖真实负载）：`RESOURCE_GATE_TEST_CPU_AVG10=80.00`、`MEM_AVAIL=4000`、`LOAD=1`、`NPROC=128`、`PROCS_RUNNING=5`/`BLOCKED=1`、`RESOURCE_GATE_TEST_CGROUP_DIR=<fixture: cpu.pressure avg10=0.00, cpu.max=max>` ⇒ exit 0。输出同时含：
- `cpu_stall(some avg10)=80.00  [limit 60]   WAIT`（host 读数原样，且确实超限）
- `own_cpu_psi(some avg10)=0.00  [own-idle band < 1] own-idle`、`own_cgroup=… own_throttled=not-limited`
- `=> GO: own-cgroup-idle（本 cgroup 空闲，非「资源充足」）— 宿主 some avg10=80 >= 60 来自其他 cgroup；本 cgroup cpu.pressure some avg10=0.00 < 1、runq=6 < nproc=128、own_throttled=not-limited ⇒ 本 workspace 不会跑慢`
- JSON：`verdict=GO, cpu_wait=1, own_idle=1, own_cpu_stall_avg10=0`
结构 pin：`AC1 (structural + real carrier) …` PASS（源码从 `/proc/self/cgroup` 派生并读 `cpu.pressure`；无 cgroup seam 时 `own_cgroup=/sys/fs/cgroup…`、`own_cpu_psi` 为数值或 `unreadable`、`own_idle_enabled=1`）。
**真实载体（⛔ 未设 `RESOURCE_GATE_CPU_LIMIT`）** 2026-12-11 15:2x：`env -u RESOURCE_GATE_CPU_LIMIT bash <wt>/plugin/scripts/resource-gate.sh --for full-suite` ⇒ `cpu_stall(some avg10)=79.56 [limit 60] WAIT` + `own_cpu_psi(some avg10)=0.00 own-idle`（`own_cgroup=/sys/fs/cgroup/user.slice/…/quay-anchor-quay-1796970389115.scope, own_throttled=not-limited, runq=27 < nproc=128`）⇒ `=> GO: own-cgroup-idle` exit 0。

**AC2（负臂 + mutation 双向）** — 同一 shard 全 PASS：
- own PSI 50 ⇒ `own_cpu_psi(some avg10)=50.00 … not-idle` ⇒ WAIT（`=> WAIT: CPU 饥饿`）
- runq ≥ nproc（`PROCS_RUNNING=128`, `NPROC=128`，own PSI 0.00）⇒ WAIT
- **真实 throttle 读**：fixture `cpu.max="50000 100000"` + 后台每 20ms 递增 `nr_throttled` 3s（gate 的 100ms 窗口必跨过一次）⇒ `own_throttled=throttling` ⇒ WAIT
- mutation 方向 1：AC1 输入 + `RESOURCE_GATE_OWN_IDLE=0` ⇒ `own_idle_enabled=0` ⇒ WAIT（GO 确由 own-cgroup 判定产生）
- mutation 方向 2（3b）：AC1 输入 + own cgroup 不可读 ⇒ `own_cpu_psi(some avg10)=unreadable` ⇒ WAIT（不可读不得伪装成空闲）

**AC4（不回归 / 不固化临时值）**
- `node --test plugin/test/resource-gate-s0{1..8}.test.mjs` 8 个 shard **71 tests 全绿**（s01 9 / s02 16 / s03 8 / s04 8 / s05 9 / s06 8 / s07 8 / s08 8）。续做轮（merge develop b5249f1b 后）复跑 ⇒ **74 tests 全绿**（见下方「续做轮」）。
- `node --test plugin/test/cap-from-gate-*.test.mjs` **26 tests 全绿**（须 `env -u RESOURCE_GATE_CPU_LIMIT`，见「续做轮」）。
- 默认值：源码仍为 `CPU_LIMIT="${RESOURCE_GATE_CPU_LIMIT:-60}"`；漂移不变量测试 `AC2 — … CPU_LIMIT default is UNIFIED with cap-from-gate's WAIT_THRESHOLD` PASS。`RESOURCE_GATE_CPU_LIMIT` 只是覆盖项（生产里 85 是临时缓解，不是默认）。
- `mem_wait` / `load_wait` / `instrument_failure` 语义未动：own-idle 分支**要求** `mem_wait=0 ∧ load_wait=0`；优先级 override 排在它之前、行为不变；`cpu_wait` 保持 host band 原义（JSON 里 `cpu_wait=1` 同时 `verdict=GO`，由 `own_idle` 区分）。
- sh-census：基线变更**已提交**（+49，逐条归因），⛔ 无静默下调；checker exit 0。

**AC3（生产面，待外部）** — 只计实现落地之后的时间窗，本任务落地前不存在满足该窗口的轮次。落地后由生产载体的轮次记录判定（`resource-gate-wait` 不再出现且 `.quay/worker-round.jsonl` / `promotion-round.jsonl` 出现实际派发；本 cgroup 真受压的轮次仍 WAIT）。

**硬规则 4c — 「`/sys/fs/cgroup/.../cpu.pressure` → 读取层 → verdict 字段」逐层**
1. 读取面：`<own cgroup>/cpu.pressure` → `read_own_cpu_psi` 用 `awk` 取第一行 `avg10=` 的**原始 token**（无算术、无四舍五入）；`$(...)` 只剥尾随换行。文件缺失/无 `avg10` ⇒ `unreadable`（**不是 0**）。
2. 路径面：`own_cgroup_path` 每次调用**现读** `/proc/self/cgroup` 的 `0::<path>`，挂载根 `/sys/fs/cgroup`；⛔ 无缓存、⛔ 无宿主字面量。派生失败（cgroup v1 / 无该行）⇒ 落到挂载根，其 PSI 即 host 聚合 ⇒ own-idle 不会成立（保守方向）。
3. 变量面：`own_psi="$(read_own_cpu_psi ...)"` 之后**不再被任何一步改写**；判定只做 `v ~ ^数字$ && v < OWN_PSI_LIMIT` 的比较，无归一化。
4. 判定面：`own_idle=1` 需同时满足 host `cpu_wait=1`、`mem_wait=0`、`load_wait=0`、`own_psi` 入 band、`runq < nproc`、非 `throttling`；`own_idle` 只置一次 0/1；`VERDICT/REASON` 与 exit code 都由同一批变量生成（不存在第二条读取）。
5. 输出面：文本 `%.2f` 保留 `0.00` 两位；JSON 经环境变量 `RG_OWN_PSI` 交 python `num()` ⇒ `0.0`（浮点归一，**值不丢**；不可读 ⇒ `null`，⛔ 不是 0）。`cpu_wait` 仍报 host band，`own_idle` 是独立判定位。
6. 消费面：driver `resourceGateCheck` 读 `--json` 的 `verdict` 字段（`GO`）与 `reason`；`cap-from-gate.readGateReport` 读 `own_cpu_psi(...)`（锚定独立字段名，不会误配 host 的 `cpu_stall(...)` 行——该误配已在测试中发现并修正：`own-idle` 不能用作裸词匹配，因为字段标签 `[own-idle band < 1]` 也含该词）。
⚠️ 已知边界（定义域，不是被抹掉）：gate 是 suite **起跑前的一次性快照**（文件头 SCOPE 段）；suite 随后在 `systemd-run --scope` 里跑，该新 scope 的 PSI 不在本读数内。进程若在两次调用间被换 cgroup，读到的是「调用者当时所在 cgroup」——这正是「本 workspace 自己」的定义。

**续做轮验证（2026-12-11T08:13Z，worktree 已 merge develop b5249f1b）**
- `node --test plugin/test/resource-gate-s0{1..8}.test.mjs` ⇒ **74 tests / 0 fail**。环境里**带着**生产临时覆盖 `RESOURCE_GATE_CPU_LIMIT=85` ⇒ 上轮 commit e15b9f2a1 的 harness pin 生效：ambient override 不再改写受控 shard 的阈值（不 pin 时同一批 shard 会有 8 条红，见 `.quay/develop-red-set.json` 的 resource-gate-s01/s02/s07/s08 条目）。
- `node --test plugin/test/cap-from-gate-*.test.mjs` ⇒ 26 / 0 fail **（`env -u RESOURCE_GATE_CPU_LIMIT`）**。带 ambient 85 时 `cap-from-gate-config-budget.test.mjs::AC4 …the suite gate and the dispatch cap AGREE…` 一例红（它直接 spawn gate 且 `{...process.env}` 继承覆盖 ⇒ gate 打印 `[limit 85]`，断言 `[limit 60]`）。该红在 develop 上**已存在**（`.quay/develop-red-set.json` 同 signature，firstSeen 2026-12-11T07:28:03Z），本分支未新增；它属 harness-pin 的兄弟实例（硬规则 5b），但该文件不在本 Task 的 `## Touches` 内，本轮只记录、不代修。
- `plugin/scripts/sh-census-check.ts --json` ⇒ exit 0（embeddedInterpreterLines=6927 = 本分支提交的基线，duplicateCopies=0）。
- **真实载体（worktree 分支代码，⛔ 未设 `RESOURCE_GATE_CPU_LIMIT`）**：`cpu_stall(some avg10)=74.12 [limit 60] WAIT` / `own_cpu_psi(some avg10)=0.00 [own-idle band < 1] own-idle` / `own_cgroup=/sys/fs/cgroup/user.slice/user-1004.slice/user@1004.service/app.slice/quay-anchor-quay-1796974163359.scope` / `own_throttled=not-limited` / `runq(R+D)=37 < nproc=128` ⇒ `=> GO: own-cgroup-idle` **EXIT=0**。⇒ AC1 在真实生产载体（非 seam）上复现；这是 DoD1 第一条「实现面」的证据，唯一剩下的部分是落地**之后**的生产轮次派发。
- 分支顺带转绿的 develop 红（同一 ambient override 下实测本分支全绿）：`resource-gate-s01 invariant psi_still_waits`、`s02 AC3×3 + AC4`、`s07 AC2 negative ×3`、`s08 AC99` —— 它们的成因正是 ambient `RESOURCE_GATE_CPU_LIMIT=85` 抬高了 develop 旧版 gate 的阈值。

**DoD 2（回退，待外部 — 操作者动作）**
- **PARKED**（不重派：worker 不得重启 anchor，且前置未满足）。当前生产仍带 `RESOURCE_GATE_CPU_LIMIT=85`（env 实测），宿主 `some avg10` ≈ 74–80 ⇒ 尚未满足 DoD 的「持续 < 60」前置；且回退必须发生在本修复**落地后**（否则主检出旧代码在 limit 60 下重新拒派）。
- unpark 检查（一条命令，可判真假）：`env -u RESOURCE_GATE_CPU_LIMIT bash plugin/scripts/resource-gate.sh --for full-suite; echo EXIT=$?` ⇒ 回退后应为 `cpu_stall(some avg10)=<host> [limit 60] WAIT` + `own_cpu_psi(some avg10)=<own> own-idle` + `=> GO: own-cgroup-idle` + `EXIT=0`（若 own 读数 ≥ 1 或排空后仍未出现 own-idle，则前置/修复均未成立）。
- 重启配方（按 Finding 记录的既有内部配方，操作者执行）：`driver-anchor.ts __anchor --root /data/home/yale/work/quay --takeover <旧 pid>` + SIGTERM 旧 anchor，环境**不带** `RESOURCE_GATE_CPU_LIMIT`；随后记录重启时刻与上述 gate 读数。

**ADR-007 dark axis**
- L_G archguard: cycles=0 maxScc=1 (package scope b4f87b21, snapshot 2026-12-07T01:55Z stale vs HEAD; 本任务未新增 import 边——`resource-gate.sh` 是 bash、`cap-from-gate.ts` 未新增 import ⇒ L_G delta=0 by construction)

## Needs-Human

**执行 2026-12-11T06:31:08.017Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：unsatisfiableUnannotatedAc=[AC3（生产面，硬规则 4 推论三）：实现落地后的真实运行中，一次「宿主 PSI ≥ limit 而本 cgroup PSI = 0」的轮次在**生产载体**里记录 GO（含 own-idle reason）并实际派发；一次「本 cgroup 真受压」的轮次仍 WAIT。只计实现落地之后的时间窗。]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写；⛔ 不派 fix worker）

## Blocker

**2026-12-11T07:27:12.700Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 4/7，剩余未勾 3）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
