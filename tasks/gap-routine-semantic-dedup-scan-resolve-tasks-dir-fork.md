---
id: gap-routine-semantic-dedup-scan-resolve-tasks-dir-fork
title: "semantic-dedup-scan: one regex-scrapes tasks_dir out of .quay/config.yml
  ignoring provider selection, the other loads the real config via
  loadConfig+activeProvider and resolves aga"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
---
## Finding
one regex-scrapes tasks_dir out of .quay/config.yml ignoring provider selection, the other loads the real config via loadConfig+activeProvider and resolves against loaded.workspaceRoot — same purpose, different answers on any multi-provider or relocated workspace root.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798803948836` · ts `2027-01-01T11:45:48.836Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|resolve-tasks-dir-fork`
- 观测符号：`resolveTasksDir`
- 涉及文件：
- `plugin/scripts/extension-point-criteria-check.ts:364`
- `plugin/scripts/malformed-task-check.ts:65`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|resolve-tasks-dir-fork` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T11:45:48.836Z

## Disposition
**结论：已修掉（merge → 单一 body 的 extract），⛔ 非「已注意到」。**

- **复核（可核）**：`.quay/routine-findings.jsonl` 中该 finding 逐字为 `dupKind: divergent-implementation` /
  `verdict: divergent-implementation` / `symbols: ["resolveTasksDir"]` /
  `files: ["plugin/scripts/extension-point-criteria-check.ts:364","plugin/scripts/malformed-task-check.ts:65"]` /
  `suggestedAction: merge`。两处 body **确非逐字相同**（故不是 `byte-identical-body`），差异正是判据：
  前者用正则 `/^\s*tasks_dir:\s*…/m` 抓 config 文本里**第一行** `tasks_dir:`（对 provider 归属完全盲：启用/停用/别的 provider 块/注释或围栏里的同名行都算），并把相对路径解到 `--root`；
  后者走 `loadConfig` → `activeProvider(loaded,"native")` → `path.resolve(loaded.workspaceRoot, tasks_dir)`。
- **处置（merge 成一处）**：唯一 body 落在 `plugin/scripts/tasks-dir-resolve.ts`；两个调用方改为 import。
  读取值**具名哪条臂生效**（`source: "config" | "fallback"`、`providerId`、`workspaceRoot`）——「config 指向这里」与
  「没找到 config 就按惯例猜 `<root>/tasks`」不再同形（硬规则 3b）。
  另修掉同一缺陷的第二层：**loader 是检查器自己的**（`repo-root.ts`），**config 是目标工作区的** —— 原 body 从 `<root>/packages/` 动态 import config 模块，目标工作区没有 `packages/` 时抛错并静默回落到 `<root>/tasks`，于是「目标声明的 tasks_dir 被忽略」。
- **可核读数**：
  - L_D 结构：`plugin/scripts` 中声明 `resolveTasksDir` 的**文件数**：提取前=2 提取后=1（消费者本地 body=0）
    —— 复现：`git grep -l "function resolveTasksDir" develop -- 'plugin/scripts/*.ts' | wc -l` = 2；
    改动后 `grep -l "function resolveTasksDir" plugin/scripts/*.ts | wc -l` = 1。
  - **负控制（修前两支在判别性输入上真的不同，故这条测试不是空转）**：同一 fixture 下
    provider 选择（github 的 `tasks_dir:` 写在 native 之前）：新= `<ws>/native-tasks`；旧正则= `<ws>/github-tasks`（**分叉**）；旧 config= `<ws>/tasks`（**分叉**，目标无 `packages/`）。
    子目录 `--root`：新= `<ws>/native-tasks`；旧正则= `<subdir>/tasks`（**分叉**）；旧 config= `<subdir>/tasks`（**分叉**）。
    本仓库自身两端**恰好一致**（config 里 native 在最前且 `tasks_dir: "./tasks"`）—— 所以这个 finding 是**潜伏**的：
    它不在本仓库当下发作，而在多 provider / 搬迁 workspace root 时发作。
- **回归守卫**：`plugin/test/tasks-dir-resolve.test.mjs`（6 条，含两条判别性 fixture、fallback 臂的诚实读数、
  以及「两个消费者都不得再持有本地 body ∧ 都必须 import 共享模块」—— 只删不引也红）。
- **注册**：新脚本按目录纪律登记进 `plugin/scripts/capability-catalog-declarations.json`
  （QUESTION / CADENCE / INVALIDATION / LAST_REAFFIRMED / MATCHING / CONSUMER）；`capability-catalog.sh --summary` = 509 scripts / 509 declared / 0 unclassified。
- **5b 同原则普查**（同一问句「工作区 → tasks 目录」的其它拼写）：`loop-complete-task.ts:100` 与
  `report-refresh-routine.ts:504` 也各自内联同一段 `loadConfig → activeProvider → workspaceRoot` 解析
  （**行为一致**，非分叉；它们是**同一实现的第三、第四份拷贝**，属另一条 concept_key 的重复，未在本任务立案面内）；
  `coldstart-warmup-carrier.ts:1141` 用 `activeProvider(cfg, undefined)`（取**启用的** provider，语义不同，另有自身的 root-inside 校验）。
  本轮不改它们：本任务的 Touches 只覆盖被立案的两处，扩面会把「同一 concept 的另一次立案」提前吞掉；已在此记录以备后续立案。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `resolve-tasks-dir-fork`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798803948836`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过 —— `scripts/test.sh --for-task gap-routine-semantic-dedup-scan-resolve-tasks-dir-fork --allow-thin` exit 0（346 tests pass / 0 fail，scoped 静态检查层全 PASS）；定向 20 条（tasks-dir-resolve 6 + malformed-task-check 5 + extension-point-criteria 9）全绿；`capability-catalog.sh --summary` = 509/509 declared/0 unclassified；`anti-drift-touches-check` = 5 actual files, all within 6 declared globs
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/extension-point-criteria-check.ts`
- `plugin/scripts/malformed-task-check.ts`
- `plugin/scripts/tasks-dir-resolve.ts`
- `plugin/scripts/capability-catalog-declarations.json`
- `plugin/test/tasks-dir-resolve.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-resolve-tasks-dir-fork.md`