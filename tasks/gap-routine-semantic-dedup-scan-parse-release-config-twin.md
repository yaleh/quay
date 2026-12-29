---
id: gap-routine-semantic-dedup-scan-parse-release-config-twin
title: "semantic-dedup-scan: Two copies of the `release:` shape judge — the
  plugin copy's own doc calls itself 'The single shape judge (twin of
  parseReleaseConfig)' — with the same eight r"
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
Two copies of the `release:` shape judge — the plugin copy's own doc calls itself 'The single shape judge (twin of parseReleaseConfig)' — with the same eight reason strings but non-identical bodies (2562 vs 2441 normalized chars), so a checker and Core can disagree about what a valid `release:` block is

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798544557602` · ts `2026-12-29T11:42:37.602Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|parse-release-config-twin`
- 观测符号：`parseReleaseConfig`
- 涉及文件：
- `plugin/scripts/release-model-check.ts:92`
- `packages/quay/src/core/config.ts:169`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
unify — make the plugin copy delegate, or pin parity with a mechanical test

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|parse-release-config-twin` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T11:42:37.602Z

## Disposition（处置，可核）

**复核读数（修复前，实测而非推断）**：两侧 `parseReleaseConfig` 当前**行为一致** —— 1766 条生成式输入
（每个键 × 值域 + 成对叉积）逐条比对，分歧 0 处；触达的判定集两侧完全相同（8 个 reason arm + unknown-key 家族 + OK）。
所以 finding 描述的「so a checker and Core **can** disagree」不是当下已发生的分歧，而是一个**漂移面**：
两份议论文本确实不同（`r[key]` vs `r["key"]`、三处 brace 布局、`allowed` 临时变量有无、for-of 体内花括号有无，
归一化后 121 字符差），任何「只改一侧的一个 arm」都会立刻把风险变成事实，而这一点在任何注释里都看不出来。
⇒ **finding 属实（divergent-implementation），处置 = 修掉，并把它钉成不生锈的判据。**

为什么不是「删掉一侧 / 让插件侧 delegate」：shipped meter 必须能脱离 `packages/` 独立运行
（插件交付面 / 消费者工作区没有产品源码树），所以两个 home 都是承重的；能消除的只有**漂移**。

### 改了什么
1. **漂移清零**（`plugin/scripts/release-model-check.ts`）：shipped body 改为与产品 body **逐字相同**
   （注释/缩进前导除外）。八个 reason、它们的**顺序**、unknown-key 扫描、`globs`/`tag_prefix`/`advance` 三条
   arm 的表达式现在都只有一种写法。
2. **机械钉住**（`plugin/test/release-model-check.test.mjs`，三条 test + 负控制）：
   - `BODY IDENTITY`：掩掉注释、折叠空白后两段 body 文本必须**相等**（不是「等价」）。
     负控制证明判据能取假：改写一个 reason ⇒ 红；删掉 `baseline` arm ⇒ 红；而**只加一条提到同一句 reason 的注释 ⇒ 不变**
     （位置判定、注释掩码，硬规则 2）。
   - `PARITY`：生成式 ~1.7k 输入语料过两侧**导出的真实面**，逐条答案必须相同；
     并**枚举**触达的判定集（13 个 outcome 的完整清单，硬规则 3 —— 语料少触达一个 arm 就红，⛔ 不是更窄的绿）。
   - `DEFAULTS PARITY`：缺键时的回答是**模块常量**，任何输入表都看不见 ⇒ 显式 `deepEqual`
     `RELEASE_CONFIG_DEFAULTS` / `RELEASE_ADVANCE_VALUES`。
   - 变异控制（在本 worktree 实跑）：把 shipped 侧 `globs.length === 0` 改成 `< 2`（只动谓词、不动文案）
     ⇒ `BODY IDENTITY` 与 `PARITY` 同时红，共 8 条 test 失败；还原后 14/14 绿。
3. **文档改真**（`packages/quay/src/core/config.ts`）：原文断言三方「ask THIS question，所以一个接受一个拒绝
   **impossible by construction**」——这句话本身是错的（正是这条 finding 的证据）。改成：一份语义定义 +
   一份文本孪生 + 由上面那组 pin 保住一致；两处（产品侧、插件侧）都加了 reciprocal ⛔ MIRROR 注，
   写明「改一侧必须同时改另一侧，否则那条 test 会红」。

### 失败在哪一步（若将来复发）
pin 落在 `plugin/test/release-model-check.test.mjs` 的 `BODY IDENTITY` / `PARITY` / `DEFAULTS PARITY`。
那条红**本身就是诊断**：「有人只改了一侧」或「语料不再触达某个 arm」。⛔ 不是「已注意到」。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `parse-release-config-twin`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798544557602`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## ADR-007 暗轴记录

- L_G archguard: cycles=0
  （`plugin/scripts/archguard-runner.ts --root .`，本 worktree 实跑：六 scope 全 PASS ——
  src entitySccCount=0 directoryCycleCount=0（2099 entities / 6787 relations）、scripts SCC=0
  （6317 entities / 15767 relations）、quay-native / quay-github / quay-backlog / experiments-scripts 同。
  L_D 未取新读数：本次改动是「一处文本对齐 + 一处 test 加固」，没有新增/删除模块间依赖边。）

## Touches
- `plugin/scripts/release-model-check.ts`
- `packages/quay/src/core/config.ts`
- `plugin/test/release-model-check.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-parse-release-config-twin.md`

## Blocker

**2026-12-29T14:45:00.476Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: error: Your local changes to the following files would be overwritten by merge:
  tasks/gap-claim-task-check-touches-assert-unknown.md tasks/gap-codebuddy-package-assemble-fails-verify-divergent-mcp.md tasks/gap-routine-semantic-dedup-scan-judge-facade-pair.md
Merge with strategy ort failed.
- run_id：wk-prod-anchor
