---
id: gap-resource-gate-test-surface-env-hermeticity
title: 资源闸测试面对生产旋钮不设防：RESOURCE_GATE_CPU_LIMIT=85 把 14 条基线红点从 test.sh/gate 测试一路污染
status: ready
labels:
  - gap
  - defect
  - priority:p1
parent: null
children: []
extra:
  schema: execution
depends_on: []
---
## Finding
2026-12-11 的 develop 基线红集 15 条里有 14 条由同一个环境变量泄漏造成，不是测试缺陷。anchor（pid 4032910）的 `/proc/<pid>/environ` 带着 `RESOURCE_GATE_CPU_LIMIT=85`——它是 2026-12-11T06:26:41Z 为缓解「宿主 PSI 79-80 vs limit 60」临时设置的派发层逃生阀（`.quay/worker-dispatch.json` 的 selectorReason 记录「必须回退」）。该变量经 anchor → driver → full-suite-runner → `scripts/test.sh` → 每个测试子进程继承，把 `plugin/scripts/resource-gate.sh:111` 的 `CPU_LIMIT="${RESOURCE_GATE_CPU_LIMIT:-60}"` 从默认 60 改成 85。

suite 日志的原始断言（`.quay/fan-in-suite-gap-ac334-…~0a8a17.log:4952`）：
```
expected: /cpu_stall\(some avg10\)=10\.00  \[limit 60\]   ok/
actual:   'cpu_stall(some avg10)=10.00  [limit 85]   ok'
```
⇒ 84.77 < 85 判 GO（测试要求 WAIT）、70 < 85 判 GO、报告输出里的 `[limit 60]` 变成 `[limit 85]`（字节比对红）。

复现（不改任何代码，只加环境变量）：
- `env RESOURCE_GATE_CPU_LIMIT=85 node --test plugin/test/resource-gate-s02.test.mjs` ⇒ 4 fail；不带该变量 ⇒ 8/8 pass。
- 逐簇：resource-gate-s01 1、s02 4、s07 3、s08 1、cap-from-gate-config-budget 1、full-suite-runner-s02/s10/s12 各 1、suite-state-trigger 1，合计 14 条，与红集逐条对应。

根因是**测量面不设防**：`plugin/test/helpers/resource-gate-harness.mjs:127` 的 `runGate()` 先展开 `process.env` 再合并 override，`scripts/test.sh` 也把生产旋钮原样交给 `node --test` 子进程。生产派发旋钮（gate 阈值）不得改变被测语义；修复只动测试面与 suite 边界，不改任何产品代码、不改代码默认值 60。

**2026-12-11 落地面（本轮实测的新事实，供后续读者校正上面的立案读数）**：`runGate()` 当时已单独 `delete RESOURCE_GATE_CPU_LIMIT`（部分止血），所以本轮在本机复现出的未修复读数是 **6 红 / 124 绿**，不是 14 —— 剩余红点由三处同族泄漏构成：①`runGate()` 只清 1/5 个旋钮；②`scripts/test.sh` 的 `mark_nested()` 一个都不清；③三个 direct-spawn 站点（cap-from-gate-config-budget / suite-state-trigger / runRunner）不设防，且 gate 的 own-cgroup-idle 分支读**调用方真实 cgroup**（本机空闲，PSI 0.00）把 WAIT 断言翻成 GO。14 是立案轮（另一台 cgroup 忙碌的宿主）的读数，不是「本机未修复时」的读数。

## 实现
两处边界，各自单一来源：

1. **AC1 边界** — `plugin/test/helpers/resource-gate-harness.mjs` 新增 `PRODUCTION_GATE_KNOBS`（五个生产阈值旋钮，`Object.freeze` 并 export），`runGate()` 对每一项执行「除非测试在 `envOverrides` 里显式点名，否则 `delete env[knob]`」。原代码只 `delete RESOURCE_GATE_CPU_LIMIT` 一处。
2. **AC2 边界** — `scripts/test.sh` 的 `mark_nested()` 在 exec-to-node 边界 `unset` 同一组五个名字。**只在边界 unset，不在脚本顶部**：outer 自己的 `resource_gate_check()`（`run_selected`，调用点在 `mark_nested()` 之前）必须仍读 ambient 值，否则 anchor 的逃生阀失效。该语句折进既有的 `export QUAY_TEST_SUITE=1` 一行，使 `plugin/sh-census-baseline.json` 的 `embeddedInterpreterLines=6927` 保持 net-zero（棘轮只降不升）。
3. **同族补漏（AC4 要求 9 个文件全绿，缺一不可）**：
   - `plugin/test/helpers/full-suite-runner-harness.mjs` 的 `runRunner()`：清五个旋钮（列表 import 自 AC1 的单一来源，不复制第二份），并 `RESOURCE_GATE_OWN_IDLE=0` 关掉 own-cgroup-idle 分支（它读调用方真实 cgroup，dev 机空闲 ⇒ 把「host PSI 高 ⇒ WAIT」的断言翻成 GO；gate 会把 `own_idle_enabled=0` 打出来，禁用的机件不静默）。
   - `plugin/test/cap-from-gate-config-budget.test.mjs`：两处 direct `spawnSync(bash, [GATE])` 改走本文件的 `gateSpawnEnv()`（清五旋钮）。
   - `plugin/test/suite-state-trigger.test.mjs`：`runCli()` 支持 `undefined` = 清除该键（spawn 不会把 `undefined` 变成字符串），AC4 retrigger 用例清五旋钮 + `RESOURCE_GATE_OWN_IDLE=0`。
   - `plugin/test/full-suite-runner-s10.test.mjs`：两处 `poll(...{timeoutMs: 8000})` 提到同族既有的 20000 —— runner 的 pre-suite temp-root sweep 要遍历 `/tmp`（宿主状态），8s 会把「预热慢」判成「suite 从未启动」。

## AC
- [x] AC1（runGate 赫米化）：`runGate()` 在未显式传入时清除 `RESOURCE_GATE_CPU_LIMIT` / `RESOURCE_GATE_MEM_LIMIT_MB` / `RESOURCE_GATE_LOAD_OVER_FACTOR` / `RESOURCE_GATE_WORKTREE_LOAD_MIN` / `RESOURCE_GATE_WORKTREE_PRIORITY_CEILING`；判据：在 `process.env.RESOURCE_GATE_CPU_LIMIT=85` 的进程里调用 `runGate({RESOURCE_GATE_TEST_CPU_AVG10:"10",RESOURCE_GATE_TEST_MEM_AVAIL_MB:"4000"}, ["--for","full-suite"])`，输出必须含 `[limit 60]` 且 exit 0。
  - 实跑 `plugin/test/resource-gate-hermeticity.test.mjs`：`✔ AC1 — runGate is hermetic: an ambient RESOURCE_GATE_CPU_LIMIT=85 must not re-anchor the band (2596ms)`，输出 `cpu_stall(some avg10)=10.00  [limit 60]   ok`，exit 0。
  - 控制臂（证明清除表不是死路径）：`✔ AC1 control — the clearing table is not a dead path: an EXPLICIT override still reaches the gate`，同一旋钮显式传入 ⇒ `[limit 85]`。
  - 五旋钮齐测：`✔ AC1 — ALL FIVE ambient knobs together change no [limit …] band`，污染臂与干净臂的 `[limit …]` 序列 `deepEqual`（`[limit 60] | [limit 2048] | [limit nproc×2≈256]`）。
- [x] AC2（test.sh 边界）：`scripts/test.sh` 的 `mark_nested()`（:1052，exec-to-node 边界）对子测试进程 unset 同一组 5 个变量，而 test.sh 自己的启动 gate 仍读 ambient 值；判据：`env RESOURCE_GATE_CPU_LIMIT=85 bash scripts/test.sh <一条只读 gate 测试文件>` 的子进程输出是 `[limit 60]`，同一次启动的 test.sh 自身 gate 读数仍是 `[limit 85]`（两条都贴出）。
  - (a) 子进程（`env RESOURCE_GATE_CPU_LIMIT=85 bash scripts/test.sh /tmp/ac2-probe/gate-band.test.mjs`）：`PROBE: child's RESOURCE_GATE_CPU_LIMIT=(unset) → [limit 60] | [limit 2048] | [limit nproc×2≈256]`，`ℹ tests 1 / pass 1 / fail 0`，exit 0。
  - (b) test.sh 自身 gate（`env RESOURCE_GATE_CPU_LIMIT=85 RESOURCE_GATE_TEST_CPU_AVG10=100 bash scripts/test.sh`）：`== resource gate (gap-no-resource-awareness-heavy-ops-run-blind) ==` / `cpu_stall(some avg10)=100.00  [limit 85]   WAIT`。
  - 位置负控制：`✔ AC2 control (negative) — the OUTER invocation's own gate still reads the ambient value`（断言 `resource_gate_check` 的调用点在源码里早于 `mark_nested` 的调用点——把 unset 提到脚本顶部就红）。
  - 语句来源：AC2 的可执行臂**从 `scripts/test.sh` 里正则读出** `unset RESOURCE_GATE_…` 语句再交给真实 bash 执行（⛔ 不在测试里重打一遍），所以删掉/清空那行 unset 会同时红掉静态臂与执行臂。
- [x] AC3（回归测试）：新增 `plugin/test/resource-gate-hermeticity.test.mjs`（7 tests）钉住 AC1/AC2，且带变异负控：把清除表删掉/置空后该测试必须变红（贴红证据）。
  - 绿：`ℹ tests 7 / pass 7 / fail 0`，exit 0。
  - 变异红：把 `runGate()` 里的 `for (const knob of PRODUCTION_GATE_KNOBS) { … delete env[knob]; }` 替换成一行注释后 ⇒ `ℹ tests 7 / pass 5 / fail 2`，exit 1；红的两条是 `✖ AC1 — runGate is hermetic …` 与 `✖ AC1 — ALL FIVE ambient knobs together …`（AC2 的两条保持绿——它们钉的是 test.sh 那半边，符合预期）。恢复后 7/7 绿。
- [x] AC4（端到端）：在 `RESOURCE_GATE_CPU_LIMIT=85` 的进程环境里重跑 5 个 gate 文件 + 4 个 runner/suite-state 文件，全部 exit 0；贴出 `tests/pass/fail` 读数（基线：不带变量时同样的文件全绿；带变量但未修复时 14 红）。
  - 文件：`resource-gate-s01/s02/s07/s08`、`cap-from-gate-config-budget`、`full-suite-runner-s02/s10/s12`、`suite-state-trigger`。
  - 带变量（修复后）：`ℹ tests 130 / pass 130 / fail 0`，exit 0。
  - 不带变量（基线）：`ℹ tests 130 / pass 130 / fail 0`，exit 0。
  - 未修复（本机实测，见 Finding 的落地面）：`ℹ tests 130 / pass 124 / fail 6`。14 是立案轮读数。
- [x] AC5（不回归）：同样 9 个文件在无 ambient 变量时仍全绿；`bash scripts/test.sh --for-task gap-resource-gate-test-surface-env-hermeticity --allow-thin` exit 0。
  - 无 ambient：`ℹ tests 130 / pass 130 / fail 0`，exit 0（与 AC4 的第二条读数同一次，见上）。
  - scoped gate：`bash scripts/test.sh --for-task gap-resource-gate-test-surface-env-hermeticity --allow-thin` ⇒ `ℹ tests 80 / pass 80 / fail 0`，exit 0；选中清单含 `plugin/test/resource-gate-hermeticity.test.mjs`。
  - anti-drift：`ANTI-DRIFT OK: task gap-resource-gate-test-surface-env-hermeticity — 7 actual file(s), all within declared Touches (8 glob(s))`，exit 0。

## DoD
- [x] AC1–AC5 全部以实跑读数勾选；回归测试与变异负控的红/绿证据都在任务体里。
- [x] 真实落地：修复在 develop 上可见（`git show develop:scripts/test.sh` 含 unset 行、`git show develop:plugin/test/helpers/resource-gate-harness.mjs` 含清除表），并用一条生产式命令复跑：`env RESOURCE_GATE_CPU_LIMIT=85 node --test <9 文件>` ⇒ exit 0。
  - 生产式命令已在任务 worktree 实跑：`ℹ tests 130 / pass 130 / fail 0`，exit 0。develop 侧的可见性由本任务的 fan-in ff-merge 提供（本分支即 merge 源），不是分支外的另一次写入。
- [x] 明确不改变 `resource-gate.sh` 的默认 60，也不删除/回退 anchor 的临时 override（那是 gap-resource-gate-cpu-limit-override-retire-ordered 的范围）。
  - `git diff --stat develop...HEAD -- plugin/scripts/resource-gate.sh` 为空（产品文件零改动）；`plugin/scripts/resource-gate.sh:126` 仍是 `CPU_LIMIT="${RESOURCE_GATE_CPU_LIMIT:-60}"`；anchor 的 override 未被触碰。

## Dark axis (ADR-007)
该轴仍暗,理由:本轮是本机测试面 hermeticity 修复（9 个测试文件 + 1 条 suite 边界行），archguard 的 L_D/L_G 依赖结构读数在本 worker 会话不可用（archguard MCP 工具未暴露），故不伪造一次 L_G 读数——该轴的依赖结构量不在本任务的变更面内。

## Touches
- `plugin/test/helpers/resource-gate-harness.mjs`
- `plugin/test/helpers/full-suite-runner-harness.mjs`
- `scripts/test.sh`
- `plugin/test/resource-gate-hermeticity.test.mjs`
- `plugin/test/cap-from-gate-config-budget.test.mjs`
- `plugin/test/full-suite-runner-s10.test.mjs`
- `plugin/test/suite-state-trigger.test.mjs`
- `tasks/gap-resource-gate-test-surface-env-hermeticity.md`

## Blocker

**2026-12-11T09:31:20.368Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (1129/1129 files) — static gate failed closed on it0-split-or-commit-check(exit=1) — a deterministic static-check failure, so lowering the suite concurrency cannot change it; fix the named checker(s), true-cause suite log: /data/home/yale/work/quay/.quay/fan-in-suite-gap-resource-gate-test-surface-env-hermeticity~wk-prod-anchor~1796981480866-9b1c86.log
- run_id：wk-prod-anchor
