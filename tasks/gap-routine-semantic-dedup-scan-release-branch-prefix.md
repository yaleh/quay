---
id: gap-routine-semantic-dedup-scan-release-branch-prefix
title: "semantic-dedup-scan: the globs-to-prefix derivation is exported by the
  declared release-model authority yet release-cut.mjs hand-copies it although
  it already spawns that module fo"
status: ready
labels:
  - gap
  - routine-filed
  - semantic-dedup-scan
parent: null
children: []
extra: {}
depends_on:
  - gap-routine-semantic-dedup-scan-discovery-config-reader-template
---
## Finding
the globs-to-prefix derivation is exported by the declared release-model authority yet release-cut.mjs hand-copies it although it already spawns that module for --print-model

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1793943196283` · ts `2026-11-06T05:33:16.283Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`releaseBranchPrefix`
- 涉及文件：
- `plugin/scripts/release-cut.mjs:355`
- `plugin/scripts/release-model-check.ts:182`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-11-06T05:33:16.283Z

## Disposition
**修掉（fixed）** —— 按 Requested action `merge` 执行，落点 commit `83b3e9e74`（task 分支
`task/gap-routine-semantic-dedup-scan-release-branch-prefix`）。

**为什么这次不是「leave」**：同一 finding 在 2026-10-26 那轮的建议是
`leave - document the cross-reference`（`.quay/routine-findings.jsonl:3303`），本轮
（`semantic-dedup-scan-1793943196283`）它又原样复现 —— 「已注意到」在本仓库等于没处置。
本轮的新事实是：两个文件之间**已经存在**一条 spawnSync 通道（`release-cut.mjs` 正是为
`--print-model` 去调 `release-model-check.ts`），所以合并**不需要新机制**，只需把推导搬到那条
既有通道上。

**合并方式（走既有接缝，⛔ 不加 import）**：`release-cut.mjs` 是 plain ESM 且**必须**如此
（文件自己的 "WHY THIS IS A `.mjs`" 段：发布工具要在切版那一刻 PATH 上的 `node` 下跑，而类型擦除要
Node ≥22.6），因此它**不能** import 这个 `.ts`。于是：
1. `release-model-check.ts --print-model` 多输出一行 `branch_prefix=<派生值>`（**恒存在**，派生值为空串时
   也打印 —— 「空」与「缺」是两件事，硬规则 3b）；
2. `release-cut.mjs::readReleaseModel` 解析这一行，**缺行即拒**
   （`CAUSE=release-cut-release-model-unreadable`，报文里写明 `branch_prefix=ABSENT`），⛔ 不在本地再推一遍；
3. 两个调用点（`const branch = ...`、shipped-set preflight 的探针分支前缀）改读 `releaseModel.branch_prefix`；
4. 本地那份 `releaseBranchPrefix` 函数体**删除**。

**可核（本轮实跑，非断言）**：
- `grep -c 'function releaseBranchPrefix' plugin/scripts/release-cut.mjs` = **0**；
  `plugin/scripts/release-model-check.ts` = **1**；全 `plugin/scripts/*.{ts,mjs}` 中该定义只出现在 **1** 个文件里。
- `grep -c 'indexOf("*")' plugin/scripts/release-cut.mjs` = **0**（推导形态本身已从该文件消失）。
- `identity-replication-check.ts --root . --json`（探针自己的 FALLBACK 读数器，非我另造）：输出中提及
  `releaseBranchPrefix` 的条目 **0** —— 修复前该名字在两个文件各自独立声明（见本文 Finding 的 files 字段）。
- 行为不变是**证过**的：`plugin/test/release-model-check.test.mjs` **11/11 绿**；
  `plugin/test/release-cut.test.mjs` 的「the cut takes baseline / tag_prefix / branch globs from
  .quay/config.yml's release: section」实跑绿 —— 它断言 dry-run 打印 `create 'rel/9.9.9' at 'trunk'`，
  即前缀确实**穿过接缝**从声明模型到达渲染器，而不是在渲染器里重新算出来的。
- 新增负控（`release-cut.test.mjs`）：读侧喂一个**完整的旧模型**（其余键齐全、唯有 `branch_prefix=` 行缺席）
  ⇒ exit 2 且报文含 `branch_prefix=ABSENT`，证明「缺行」不会被本地重导悄悄补上。
- 新增接缝用例（`release-model-check.test.mjs`）：`globs: ["*"]` ⇒ 打印 `branch_prefix=`（**存在且为空**），
  把「空 ≠ 缺」钉在读数一侧。

**硬规则 5b（修的是共享源，不是一份拷贝）**：全 `plugin/scripts` 搜同一推导形态
（`indexOf("*")` + 前缀切片）命中 **1** 处 —— `release-model-check.ts:198`，即正本本身。另 1 处
`import-graph-check.ts:247` 是 exports-map 通配符匹配（前缀+后缀各取一段），**不是同一概念**，不并入。
`release-branch-finish.sh:381` 只按 globs 做匹配、不派生前缀，无需改动。

**ADR-007 暗轴读数**（本轮实跑）：
- L_D: releaseBranchPrefix definitions=1 (was 2); derivation-occurrences-in-release-cut.mjs=0; identity-replication-entries=0
- L_G archguard-runner six-scopes: entitySccCount=0, directoryCycleCount=0, verdict=PASS

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `release-branch-prefix`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1793943196283`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
- [x] AC3（2026-12-12 重发）：develop 已删除 `plugin/test/release-cut.test.mjs`（commit `8b1cb76f4 refactor(test): remove build verification from automated test paths`）⇒ ⛔ 不得复活该文件；把该文件上的断言迁进存活的 `plugin/test/release-model-check.test.mjs` 并跑绿；贴出两文件在 develop 的存在性（`git cat-file -e`）与测试结果。

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Test-Files
- `plugin/test/release-model-check.test.mjs`
  （`plugin/test/release-cut.test.mjs` 已随 develop `8b1cb76f4` 删除，⛔ 不复活；其断言已迁入上者 —— 见 `## Evidence`）

## Touches
- `plugin/scripts/release-cut.mjs`
- `plugin/scripts/release-model-check.ts`
- `plugin/test/release-model-check.test.mjs`
- `plugin/test/release-cut.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-release-branch-prefix.md`

## Blocker

**2026-11-06T09:15:28.354Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: incomplete suite (513/636 files) oomKill=1 — recovery baseline-equivalence not evaluable at concurrency 64 — needs a code fix
- run_id：wk-prod-anchor
- session_id：202af39f-536b-40cf-9696-025017ebadcc


2026-11-06 人工暂停（宿主降载期间）：本机 128 vCPU 被 quay 套件并发与 esbuild 子进程打满（loadavg 103→485，88 次 cgroup OOM）。本任务每次落地都要跑一整轮全量 suite（约 20 分钟、峰值 60+ 核），而它属于重复代码清理，**不是**当前的降载工作。恢复条件：gap-process-budget-in-use-undercounts-real-test-load 与 gap-anchor-polling-git-fork-storm 落地、宿主 loadavg 稳定低于核数后，把 status 改回 ready 重派。

## Re-dispatch（2026-12-12，人裁定：重派；按顺序排第三个）

- **人工暂停条件已满足**（本会话复验）：`gap-process-budget-in-use-undercounts-real-test-load` 与 `gap-anchor-polling-git-fork-storm` 均 `done`；宿主 `loadavg 23.46 / 128 核`（< 核数）；`process-budget.sh --json` 今天返回 `in_use:7` 且计数恒等式自洽。
- 试合冲突（`git merge-tree`）：`plugin/test/release-cut.test.mjs` 在 develop **已被删除**（2026-12-06 `8b1cb76f4 refactor(test): remove build verification from automated test paths`），而本分支给该文件加了 40 行断言 ⇒ **不得复活该文件**；把断言迁进存活的 `plugin/test/release-model-check.test.mjs`（本分支已在该文件加 27 行）后再跑两条测试。
- 两个源文件在 develop 侧只变动 5 / 15 行，修复本身可原样应用。
- **2026-12-12 依赖设置**：本任务声明 `depends_on: [gap-routine-semantic-dedup-scan-discovery-config-reader-template]`，挂到 `todo` 等待；该依赖在 develop 上 `done` 后由 promotion driver 提升到 `ready` 并派发。两者 Touches 交集为空（技术独立），此依赖是**排程约束**（一次只跑一个 dedup + 单 suite 槽），不是代码耦合。

## Evidence

### AC3（2026-12-12 重发）—— 断言迁入存活载体，⛔ 不复活已删除文件

**两文件的存在性（`git cat-file -e`，逐条实跑）**：

| 路径 | develop | 本分支 HEAD |
|---|---|---|
| `plugin/test/release-cut.test.mjs` | **ABSENT**（exit 1） | **ABSENT**（exit 1） |
| `plugin/test/release-model-check.test.mjs` | **PRESENT**（exit 0） | **PRESENT**（exit 0） |

**迁移的断言**：原 `release-cut.test.mjs` 尾部那条负控 —— 「喂一个**完整的旧模型**（其余键齐全、唯独 `branch_prefix=` 行缺席）⇒ exit 2 且报文含 `CAUSE=release-cut-release-model-unreadable` + `branch_prefix=ABSENT`」——原样迁入 `plugin/test/release-model-check.test.mjs`，用例名不变：`an ABSENT branch_prefix= on the model seam is REFUSED, ⛔ never re-derived locally`。该臂只 spawn 一份 renderer 拷贝 + 一个假 reader，⛔ 不需要克隆/打包产物，故迁入后仍便宜。

**测试结果（本轮实跑，非断言）**：
- `plugin/test/release-model-check.test.mjs`：`ℹ tests 12 / ℹ pass 12 / ℹ fail 0`（含迁移过来的那条负控）。
- scoped gate（与 driver fan-in 同一条命令 `scripts/test.sh --for-task … --allow-thin`）：`EXIT=0`，12/12 绿。
- anti-drift（`anti-drift-touches-check.ts --merge-target develop`）：`ANTI-DRIFT OK … 3 actual file(s), all within declared Touches`。

**ADR-007 暗轴读数（本轮实跑）**：
- L_D: releaseBranchPrefix definitions=1 (was 2); derivation-occurrences-in-release-cut.mjs=0; identity-replication-entries=0
- L_G archguard-runner six-scopes: entitySccCount=0, directoryCycleCount=0, verdict=PASS