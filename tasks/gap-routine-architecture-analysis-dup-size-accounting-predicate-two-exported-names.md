---
id: gap-routine-architecture-analysis-dup-size-accounting-predicate-two-exported-names
title: "architecture-analysis: archguard detect_duplicates group
  0c7c6ff704df3bba (82 tokens / 6 statements) shows the same exclusion rule
  (tasks/, goals/, .quay/, lockfiles) byte-identica"
status: ready
labels:
  - gap
  - routine-filed
  - architecture-analysis
parent: null
children: []
extra: {}
---
## Finding
archguard detect_duplicates group 0c7c6ff704df3bba (82 tokens / 6 statements) shows the same exclusion rule (tasks/, goals/, .quay/, lockfiles) byte-identical under two exported names in its two consumers, so a one-sided edit silently splits the throughput profile's changed-lines 口径 from the granularity advice's size 口径.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797055551496` · ts `2026-12-12T06:05:51.496Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-size-accounting-predicate-two-exported-names`
- 观测符号：`countsTowardSize`、`countsTowardChangedLines`
- 涉及文件：
- `plugin/scripts/execution-throughput-profile.ts:721`
- `plugin/scripts/task-granularity-advice.ts:102`
- kind：`duplication`
- verdict：`real-duplication`

## Requested action
Keep one exported predicate and re-export the other name as an alias over it, with a shared table-driven test of the excluded prefixes/lockfile names.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-size-accounting-predicate-two-exported-names` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T06:05:51.496Z

## Disposition
**已修掉（不是「已有机制在管」）。** 判据不是「规则还写在两处但看起来一样」，而是**位置计数**：同一排除规则在 `plugin/scripts/*.ts` 的实现副本数从 2 降到 1（grep 前缀谓词 `p.startsWith("tasks/") || p.startsWith("goals/") || p.startsWith(".quay/")` 命中 1 个文件：`plugin/scripts/execution-throughput-profile.ts:727`）。`task-granularity-advice.ts` 的 `countsTowardSize` 不再携带规则，而是**别名**：

- `export const countsTowardSize: (p: string) => boolean = countsTowardChangedLines;`

于是任何单侧编辑都不可能再把两边口径分开（同一条函数引用）。

**共享表驱动测试**（`plugin/test/execution-throughput-profile.test.mjs`，AC6 用例）：同一张表分别驱动**两个导出名**，覆盖被排除的前缀（`tasks/`、`goals/`、`.quay/`）与 lockfile 名单（`package-lock.json`、`npm-shrinkwrap.json`、`yarn.lock`、`pnpm-lock.yaml`、`bun.lock`、`bun.lockb`），另加近似前缀（`tasksy/x.ts`、`goalsy/AC-1.md`、`.quayx/state.json`、`lockfile.yaml`）证明是位置匹配而非关键词匹配；最后 `assert.equal(countsTowardSize, countsTowardChangedLines)` —— 断言两者是**同一个函数引用**，重新抄一份副本会立刻变红。

可复跑证据（本工作树实跑）：

- `node --no-warnings --experimental-strip-types --test plugin/test/execution-throughput-profile.test.mjs` → `tests 16 / pass 16 / fail 0`（含 AC6 用例）。
- `node --no-warnings --experimental-strip-types --test plugin/test/task-granularity-advice.test.mjs` → `tests 17 / pass 17 / fail 0`（`countsTowardSize` 别名行为与旧实现逐项一致）。
- `bash scripts/test.sh --for-task gap-routine-architecture-analysis-dup-size-accounting-predicate-two-exported-names --allow-thin` → `tests 33 / pass 33 / fail 0`，exit 0。

## Dark axis (ADR-007)
- L_D import-graph: valueSccs=0 typeSccs=0 reverseEdges=0 valueEdges=1828 edges=1997 files=675 verdict=ok
- L_G：该轴仍暗,理由:本任务收敛的是插件脚本内部的单一谓词（新增一条 task-granularity-advice → execution-throughput-profile 的 import 边、删除一份重复规则），不产出 goal-closure 读数；L_G 由 goal_driver 的 goal-sufficiency 读数承载，本任务未触达该面

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-size-accounting-predicate-two-exported-names`（routine `architecture-analysis`，runId `architecture-analysis-1797055551496`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/execution-throughput-profile.ts`
- `plugin/scripts/task-granularity-advice.ts`
- `plugin/test/execution-throughput-profile.test.mjs`
- `tasks/gap-routine-architecture-analysis-dup-size-accounting-predicate-two-exported-names.md`

## Blocker

**2026-12-12T06:41:23.272Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=spawn-mechanical-fan-in: fresh mechanical fan-in process failed: (node:485990) [MODULE_TYPELESS_PACKAGE_JSON] Warning: Module type of file:///data/home/yale/work/quay-worktrees/gap-meta-computeworkerroundaction/plugin/scripts/worker-driver.ts is not specified and it doesn't parse as CommonJS.
Reparsing as ES module because module syntax was detected. This incurs a performance overhead.
To eliminate this warning, add "type": "module" to /data/home/yale/work/quay-worktrees/gap-meta-computeworkerroundaction/package.json.
(Use `node --trace-warnings ...` to show where the warning was created)

- run_id：wk-prod-anchor
