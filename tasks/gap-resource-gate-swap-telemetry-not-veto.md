---
id: gap-resource-gate-swap-telemetry-not-veto
title: 资源门将宿主 SWAP 保留为 telemetry 而不作为 Quay GO/WAIT veto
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
<!-- dedup-ref --> 相关已完成任务 `gap-claudecodeui-reuses-quay-resource-gate-for-fleet-admission` 与 `gap-suite-memory-telemetry-anon-file-shmem-swap-psi-concurrency-process-tree-unknown-not-zero` 已建立共享 resource-gate 入口和 swap/PSI 遥测；本任务只补当前运行策略缺少的可执行不变量：宿主 SWAP 使用量可以被记录、诊断和归因，但在 MemAvailable、memory PSI、load/own-budget 等判据具备 headroom 时，不得单独把 Quay suite 判为 WAIT。历史上曾出现“等待 swap 降到 8 GiB”的操作条件，当前应由代码负控明确禁止该回归。

## Plan
1. 梳理 `plugin/scripts/resource-gate.sh` 的 verdict 分支，确保 `swap_kb` 只进入 telemetry/诊断输出，不参与 `GO`/`WAIT` 的布尔选择；内存不足仍必须由 MemAvailable 或真实 cgroup headroom 触发 WAIT，不能被本任务放宽。
2. 在 resource-gate 测试中加入高 swap/低 swap 对照：CPU PSI、load、MemAvailable、own cgroup budget 完全相同，仅改变 swap reading，verdict 与 classification 必须相同，telemetry 中 swap 字段可以不同。
3. 加入负控：MemAvailable 低、load 超阈值或 own budget 耗尽时，即使 swap=0 仍然 WAIT，证明“不用 swap veto”没有把真实资源门改成无条件 GO。
4. 在真实 host resource-gate 读数中记录 swap=full 与 MemAvailable/PSI/verdict 的对应关系；若 WAIT，必须能指出非 swap 的实际分类原因。

## AC
- [x] `node --test plugin/test/resource-gate-s02.test.mjs plugin/test/resource-gate-s03.test.mjs` 退出码为 0，并包含一条仅改变 `RESOURCE_GATE_TEST_SWAP_KB` 的 GO 对照，两个 verdict/classification 完全相同而 telemetry swap 字段不同。 **Evidence:** exit 0；`ℹ tests 34 / pass 34 / fail 0`；配对臂 `swap is telemetry, not a veto — ONLY RESOURCE_GATE_TEST_SWAP_KB differs ⇒ identical verdict/classification/exit, telemetry field differs`（s02）与 `swap telemetry carries USAGE beside capacity`（s02）均 ✔，源码审计臂 `AC4 — every swap site is a reading/output/JSON-telemetry/test-seam position`（s03）✔，变异负控臂 `AC4 negative control — the audit TOOK FALSE on mutated copies`（s03）✔。
- [x] 用相同的 CPU/memory/load seams，分别执行 `RESOURCE_GATE_TEST_SWAP_KB=0` 与 `RESOURCE_GATE_TEST_SWAP_KB=33554432 bash plugin/scripts/resource-gate.sh --for full-suite --json`；两次的 `verdict`、`classification`、`exit` 必须相同，不能因为 swap=full 单独转 WAIT。 **Evidence:** 两臂共用 `RESOURCE_GATE_TEST_CPU_AVG10=10 RESOURCE_GATE_TEST_MEM_AVAIL_MB=4000 RESOURCE_GATE_TEST_LOAD_OVERRIDE=1 RESOURCE_GATE_TEST_NPROC=8`：`SWAP_KB=0` ⇒ `exit 0 / verdict=GO / classification=capacity-available / swap_kb=0`；`SWAP_KB=33554432` ⇒ `exit 0 / verdict=GO / classification=capacity-available / swap_kb=33554432`；两臂 `mem_avail_mb=4000 / load=1 / cpu_stall_avg10=10` 逐字相同，`swap_used_kb` 同为宿主真实读数（≈31.5 GkB，仅随采样时刻浮动）—— 32 GiB swap 没有把 GO 变成 WAIT。
- [x] 负控命令在 `RESOURCE_GATE_TEST_MEM_AVAIL_MB=1000`、`RESOURCE_GATE_TEST_SWAP_KB=0` 下退出非零并报告 `memory-pressure`；在 load 超阈值或 own budget=0 下同样退出非零，证明真实门仍然有效。 **Evidence:** `MEM_AVAIL_MB=1000 SWAP_KB=0` ⇒ `exit 1 / WAIT / classification=memory-pressure / mem_wait=1`；`LOAD_OVERRIDE=300 SWAP_KB=0` ⇒ `exit 1 / WAIT / classification=overload-window / load_wait=1`；envelope 臂 `RESOURCE_GATE_TEST_ENVELOPE=1 RESOURCE_GATE_TEST_BUDGET_AVAILABLE=0 RESOURCE_GATE_TEST_SWAP_KB=0` ⇒ `exit 1 / WAIT / classification=overload-window`；s02 内亦有同型 own-budget 臂。swap=0 没有把任何真实停止条件变绿。
- [x] 源码审计命令 `rg -n "swap_kb|RG_SWAP_KB|RESOURCE_GATE_TEST_SWAP_KB" plugin/scripts/resource-gate.sh` 的命中只能位于读数、输出、JSON telemetry 或测试 seam 路径；不得存在以 swap 数值直接赋值 `VERDICT`/`CLASSIFICATION` 的新路径。 **Evidence:** 7 条命中，按行号归位——99（seam 文档注释）、242（`read_swap_kb` 读数函数）、439（`swap_kb=` 读数/seam）、571（`swap_label` 输出标签）、641（verdict 区内只写 `REASON=` 的诊断文案，同一行无 `VERDICT=`/`CLASSIFICATION=`）、687（JSON telemetry 导出）、728（JSON 字段 `"swap_kb"`）；用更宽的 `rg -in swap` 复核，全部非注释命中落在 读数 242/245/439/440、输出 570/571/804、reason 641、telemetry 687/728/729/731。执行式审计（s03）对真实源判 0 violation，且 3 个变异臂各自转红：注入 `swap_kb` ⇒ `VERDICT="WAIT"; CLASSIFICATION="swap-pressure"`、注入 `swap_kb` ⇒ `mem_wait=1`、删除 `swap_used_kb` telemetry 字段。
- [x] `bash scripts/test.sh --for-task gap-resource-gate-swap-telemetry-not-veto --allow-thin` 退出码为 0，且 `anti-drift-touches-check.ts` 报告所有实际变更均在 Touches 内。 **Evidence:** **2026-12-18 续做轮（stated 读数，均为本轮实跑）**：`bash scripts/test.sh --for-task gap-resource-gate-swap-telemetry-not-veto --allow-thin` ⇒ `SCOPED_EXIT=0`（`ℹ tests 34 / pass 34 / fail 0`；静态层 `PASS — embeddedInterpreterLines=6957 ≤ 6957, duplicateCopies=0 ≤ 0 (headBaseline {"embeddedInterpreterLines":6957,"duplicateCopies":0})` —— 基线已随重锚与 live reading 相等）；`anti-drift-touches-check.ts --task gap-resource-gate-swap-telemetry-not-veto --worktree <wt> --merge-target develop` ⇒ `ANTI-DRIFT OK: … 4 actual file(s), all within declared Touches (5 glob(s))`，exit 0。附：首次跑此门以 `SCOPED_EXIT=3 / PREBUILT_DIST_STALE` 退出（worktree 的 vendor dist 早于两次 develop merge），按脚本提示在 worktree 内重建（`build-dist.mjs` ×2 + `sync-vendor.sh --sync-dist`）后复跑得上述绿读数；重建未产生 tracked 变更。

## Definition of Done
真实 Quay resource-gate 运行至少采集一次高 swap、MemAvailable、PSI、load 和最终 verdict；证据明确说明若发生 WAIT，其原因不是 swap 单独触发。测试同时保留 swap telemetry、真实内存不足负控和过载负控；不得通过删除资源门或把所有 WAIT 改成 GO 来完成。

## Evidence
- L_G archguard: cycles=0, maxScc=1, bridges=0
  - provenance: `archguard_detect_cycles(outputScope=package, queryFormat=edge-list, projectRoot=/data/home/yale/work/quay)` ⇒ `evaluated=true`、`cycles=[]`、`maxScc=1`、`bridges=[]`；scope `b4f87b21` 快照 generatedAt=2026-12-07T01:55:03Z（工具自报 stale vs HEAD）。本任务只改一个 `.sh`、两个测试文件与一份 shrink-only 基线（纯 JSON 读数，无导入边），不新增模块或导入边，读数不因本改动变化；L_D 侧同型（无依赖边增删）。
- 真实宿主 resource-gate 运行（**无任何 seam**，2026-12-18T04:00:49Z，在任务 worktree 内 `bash plugin/scripts/resource-gate.sh --for full-suite --json`）：
  - `swap_kb=33554428`（SwapTotal 32 GiB）、`swap_used_kb=31523040`（≈30.06 GiB = 94% 已用）
  - `mem_avail_mb=145978`、`cpu_stall_avg10=4.3`、`loadavg=20.64`（阈值 `load_threshold=256`）、`own_cpu_stall_avg10=0`、`runq=20`
  - `verdict=GO`、`classification=capacity-available`、exit 0 ⇒ **swap 已用 94% 也没有单独触发 WAIT**。若本机发生 WAIT，分类只会是 `memory-pressure`（`mem_avail < mem_limit_mb=2048`）或 `overload-window`（`loadavg ≥ 256`）——两者都由非 swap 读数决定，AC3 的两个负控正是这两个分类，故「WAIT 的原因是 swap」在该门里不可达。
- 结论：swap 现在是**容量 + 用量**两路 telemetry（文本行 `swap=32768MB(used=30784MB)`、JSON `swap_kb`/`swap_used_kb`），内存分支的 REASON 用它做归因；GO/WAIT 的选择仍只由 MemAvailable / load /（envelope 臂的 own budget）决定，门没有被放宽。
- **sh-census 向下重锚（2026-12-18，续做轮）**：`plugin/sh-census-baseline.json` 6958 → 6957（`embeddedInterpreterLines`，`duplicateCopies` 不变 0），提交 `4964b1852`。
  - 归因：`plugin/scripts/resource-gate.sh` 425 → 424 code lines（`git diff --name-status develop...HEAD -- '*.sh'` 只点名这一个 `.sh`，residual=0）；本任务为新增行付出代价的方式是把 3 处既有 shell **折叠**成单语句（`read_swap_kb` 3→1 行、`swap_used_label` 的 `case`、`swap_label` 的 `if`），整块净比 develop **少 1 行**。
  - 为什么必须重锚：`sh-census-check.ts` 自身仍 exit 0（shrink-only 判据合法），但 `plugin/test/sh-census-check.test.mjs` 的 **AC6 要求 committed baseline 与 live reading 相等**，向下漂移只会让这条等式红——这正是上一轮 `exited-not-landed` 的 suite 红（`baseline A/B: HARD RED added=plugin/test/sh-census-check.test.mjs`，`actual 6957 / expected 6958`），**是本任务自身造成，不是环境**。
  - 验证：重锚后 `node --test plugin/test/sh-census-check.test.mjs` ⇒ `ℹ tests 26 / pass 26 / fail 0`，AC6 ✔；`--json` 的 `totals.embeddedInterpreterLines=6957` 与基线逐字相等；scoped 门静态层同读 `6957 ≤ 6957`。

## Touches
- plugin/scripts/resource-gate.sh
- plugin/test/resource-gate-s02.test.mjs
- plugin/test/resource-gate-s03.test.mjs
- plugin/sh-census-baseline.json
- tasks/gap-resource-gate-swap-telemetry-not-veto.md

## Blocker

**2026-12-18T04:18:34.360Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=parse-mechanical-fan-in: unparseable fresh mechanical fan-in output: (node:3907934) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay/plugin/scripts/worker-driver.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /data/home/yale/work/quay/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)
file:///data/home/yale/work/quay/plugin/scripts/full-suite-runner.ts:181
  sharedHostCeilingProvenance,
  ^^^^^^^^^^^^^^^^^^^^^^^^^^^
SyntaxError: The requested module './driver-runtime.ts' does not provide an export named 'sharedHostCeilingProvenance'
    at #asyncInstantiate (node:internal/modules/esm/module_job:455:21)
    at process.processTicksAndRejections (node:internal/process/task_queues:104:5)
    at async ModuleJob.run (node:internal/modules/esm/module_job:553:5)
    at async node:internal/modules/esm/loader:647:26
    at async asyncRunEntryPointWithESMLoader (node:internal/modules/run_main:101:5)

Node.js v24.21.0
- run_id：wk-prod-anchor
- session_id：58632627-11ba-41b0-a67d-7f2ac11d2e70
