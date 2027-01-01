---
id: gap-routine-semantic-dedup-scan-plugin-runner-argv-triplet
title: "semantic-dedup-scan: three byte-identical argv builders across two
  modules differing only in the module constant interpolated into an identical
  reason string, and all three already"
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
three byte-identical argv builders across two modules differing only in the module constant interpolated into an identical reason string, and all three already call the same sibling resolvePluginScriptExec.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798803948836` · ts `2027-01-01T11:45:48.836Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|plugin-runner-argv-triplet`
- 观测符号：`resolveWarmupRunnerArgv`、`resolveProjectsRunnerArgv`、`resolveReportModelHostArgv`
- 涉及文件：
- `packages/quay/src/cli/semantic-warmup.ts:1544`
- `packages/quay/src/cli/semantic-warmup.ts:2556`
- `packages/quay/src/report/report-model-call.ts:141`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|plugin-runner-argv-triplet` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T11:45:48.836Z

## Finding 复核（处置依据）

复核结论：**finding 成立，不是 coincidental**。把三个模块常量归一化后，三个函数体算出**同一个**
归一化摘要（3 个 body，1 个 distinct digest）—— 即「只在被插入 reason 字符串里的那个常量上不同」是
逐字成立的，不是修辞。

被重复的不只是 argv 数组，是三件事同时被抄了三份：
1. `resolvePluginScriptExec(rel)` 的那次解析调用；
2. 失败分支 `{ argv: null, path: null, reason: "the plugin's <rel> was not found (…)" }`；
3. 成功分支的 argv 数组 `[process.execPath, "--no-warnings", ...(stripTypes ? ["--experimental-strip-types"] : []), path]`。

代价是可证伪的：发行形态（`--experimental-strip-types` 的有无）是 `resolvePluginScriptExec` 的返回值
决定的，所以任何人改动启动形态（加一个 flag、去掉 `--no-warnings`）都必须**在两个模块的三处同时改**，
漏一处就是静默分叉 —— 而静默分叉的表现是「某个集成路径起的 Node 子进程行为和另外两个不一样」，
不是一条红。

## 处置（已修，非「已注意到」）

`packages/quay/src/core/plugin-root.ts` 现在持有解析契约的**另一半**（`stripTypes` 本来就是它的输出）：

- `pluginScriptArgv(resolved)` —— argv 数组，一处定义；
- `resolvePluginScriptRunArgv(rel)` —— 解析 + argv + **具名**失败原因。

三个 builder 保留为具名的一行委托（名字本身是读数：「warmup 的 runner」「协调器」「报告的 model host」），
⛔ 不再各自复写实现。行为逐字未变（argv 数组、path、reason 字符串都与改动前一致），失败仍是**具名读数**
（`argv: null` 且 reason 点名是哪个脚本没找到），不是静默缺席。

5b 兄弟扫描（同一载体里 grep 该原则的其它适用点）：**逐字相同的三元组只存在于这三处**。
其余 `--experimental-strip-types` 站点（`mcp-server.ts`、`observation.ts`、`serve-send.ts`、
`driver-control.ts`、`ff-merge.ts`、`delivery-surface.ts`）构造的是**实质不同**的 argv
（无 `--no-warnings`、顺序不同、flag 无条件、或无 `node` 前缀）—— 合并它们会改变其启动行为，故不在本任务范围。

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `plugin-runner-argv-triplet`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798803948836`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/core/plugin-root.ts`
- `packages/quay/src/cli/semantic-warmup.ts`
- `packages/quay/src/report/report-model-call.ts`
- `packages/quay/test/plugin-root.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-plugin-runner-argv-triplet.md`
