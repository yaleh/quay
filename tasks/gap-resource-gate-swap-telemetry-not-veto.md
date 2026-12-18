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
- [ ] `node --test plugin/test/resource-gate-s02.test.mjs plugin/test/resource-gate-s03.test.mjs` 退出码为 0，并包含一条仅改变 `RESOURCE_GATE_TEST_SWAP_KB` 的 GO 对照，两个 verdict/classification 完全相同而 telemetry swap 字段不同。
- [ ] 用相同的 CPU/memory/load seams，分别执行 `RESOURCE_GATE_TEST_SWAP_KB=0` 与 `RESOURCE_GATE_TEST_SWAP_KB=33554432 bash plugin/scripts/resource-gate.sh --for full-suite --json`；两次的 `verdict`、`classification`、`exit` 必须相同，不能因为 swap=full 单独转 WAIT。
- [ ] 负控命令在 `RESOURCE_GATE_TEST_MEM_AVAIL_MB=1000`、`RESOURCE_GATE_TEST_SWAP_KB=0` 下退出非零并报告 `memory-pressure`；在 load 超阈值或 own budget=0 下同样退出非零，证明真实门仍然有效。
- [ ] 源码审计命令 `rg -n "swap_kb|RG_SWAP_KB|RESOURCE_GATE_TEST_SWAP_KB" plugin/scripts/resource-gate.sh` 的命中只能位于读数、输出、JSON telemetry 或测试 seam 路径；不得存在以 swap 数值直接赋值 `VERDICT`/`CLASSIFICATION` 的新路径。
- [ ] `bash scripts/test.sh --for-task gap-resource-gate-swap-telemetry-not-veto --allow-thin` 退出码为 0，且 `anti-drift-touches-check.ts` 报告所有实际变更均在 Touches 内。

## Definition of Done
真实 Quay resource-gate 运行至少采集一次高 swap、MemAvailable、PSI、load 和最终 verdict；证据明确说明若发生 WAIT，其原因不是 swap 单独触发。测试同时保留 swap telemetry、真实内存不足负控和过载负控；不得通过删除资源门或把所有 WAIT 改成 GO 来完成。

## Touches
- plugin/scripts/resource-gate.sh
- plugin/test/resource-gate-s02.test.mjs
- plugin/test/resource-gate-s03.test.mjs
- tasks/gap-resource-gate-swap-telemetry-not-veto.md