---
id: gap-scoped-gate-misses-directory-scan-ratchets
title: scoped gate 按 basename/import 选测试，漏掉「目录扫描型 family-wide ratchet」⇒ 新增脚本的任务在
  fan-in 才红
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
`plugin/scripts/select-tests-for-touches.ts` 把 Touch 映射到测试只走四条路：直接路径、basename 对、mirror fold、import 边。它没有「新增文件落在某测试 readdir 的目录里」这条关系，因此**目录扫描型 ratchet 不会进入任务的 scoped gate**。

实测（2026-12-11T05:50Z，`gap-oom-fixture-unit-naming-and-classifier` 的 worktree）：`--task gap-oom-fixture-unit-naming-and-classifier --root ./` 选中 5 个测试（`driver-anchor-memory-envelope` / `full-suite-runner-cgroup` / `full-suite-runner-oom-policy` / `host-resource-adapter` / `oom-classify`），**不含**会红的 `gate-script-base-adoption.test.mjs`。同一模式在 6 小时窗口内出现 2 次：round 74（`shell-exec-bench.ts` 触发 `no module-level parseArgs` 家族红）与 round 91（`oom-classify.ts` 触发 `unknown-arg mode` 家族红）。每次代价 = 一个 worker 会话 + 一轮全量 suite；且 worker 的 pre-merge scoped gate 报绿，给人「已验」的错觉。

受影响测试不止一个：`gate-script-base-adoption` / `capability-catalog` / `archive-exclusion-wiring` / `entry-guard-adoption` / `list-script-basenames-single-source` / `path-scope-single-source` / `repo-root-unification` / `help-contract-incompatible-behaviors` 都读目录而非 import 具体模块。

## AC
- [ ] AC1（正臂，真实任务）：一个真实任务的 Touches 新增 `plugin/scripts/<new>.ts` 时，`select-tests-for-touches.ts --task <id>` 的输出包含该目录声明的 scan-scope ratchet 测试（逐条列出 + 打印总文件数）；判据取真实任务读数，不只 fixture。
- [ ] AC2（负臂，能取假）：Touch 落在声明 scope 之外（如 `packages/quay/src/x.ts`）时该测试不被选中；把某测试的声明删掉后，同一任务的选择结果里它消失。两个方向都要实测。
- [ ] AC3（族内完备，硬规则 5b）：仓库内所有对源码目录做 `readdirSync` 的 ratchet 测试，要么声明 scan scope，要么进入一份带计数与理由的冻结豁免表；不允许「既没声明也没登记」的第三种状态。判据 = 计数（声明数 + 豁免数 = 扫描型测试总数），并打印前 3 条。
- [ ] AC4（不回归）：不新增文件的既有任务，其 `--for-task` 选择结果与改动前逐字相同；用改动前保存的选择清单做逐项 diff（新增 0 条）。

## DoD
- [ ] 声明机制被**真实选择器**读取（不是只在单测里被读）：一次真实 `scripts/test.sh --for-task <new-script-task>` 的 pre-merge scoped gate 打印并运行了会红的那条 ratchet。
- [ ] 反例判据（一条命令可查）：把声明 seam 关掉后同一次运行丢掉该测试 ⇒ 证明 AC 测的是机制而不是 fixture。

## Touches
- plugin/scripts/select-tests-for-touches.ts
- plugin/test/select-tests-for-touches.test.mjs
- plugin/test/gate-script-base-adoption.test.mjs
- tasks/gap-scoped-gate-misses-directory-scan-ratchets.md