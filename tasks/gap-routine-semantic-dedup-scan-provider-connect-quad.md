---
id: gap-routine-semantic-dedup-scan-provider-connect-quad
title: "semantic-dedup-scan: Resolve-config→connect-provider block copied four
  times (CLI, MCP, withProvider, serve); bodies differ only in return shape."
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
Resolve-config→connect-provider block copied four times (CLI, MCP, withProvider, serve); bodies differ only in return shape.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796485979137` · ts `2026-12-05T15:52:59.137Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`connectNamedProvider`、`connectToProvider`、`withProvider`
- 涉及文件：
- `packages/quay/src/cli/shared.ts:216`
- `packages/quay/src/mcp-server.ts:72`
- `packages/quay/src/cli/shared.ts:169`
- `packages/quay/src/serve/serve.ts:622`
- kind：`other`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-05T15:52:59.137Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `provider-connect-quad`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796485979137`）所描述的问题被复核并处置 —— 复核结论：**属实，且是复算出来的而非采信**。在 develop `9d81c8f4e` 上按【代码位置】枚举 `packages/quay/src/**/*.ts`（194 个文件，掩码用 `plugin/scripts/checker-lib.ts#buildNonCodeMask`，注释/字符串/正则/模板一律不计，硬规则 2）：`const [command, ...args] = providerMcpEntry(provider);` **4 处**（`cli/shared.ts:197`、`cli/shared.ts:219`、`mcp-server.ts:75`、`serve/serve.ts:620`），`env: resolveProviderEnv(cfg, provider),` **4 处**（`:202`、`:224`、`:80`、`:633`）。四份序列逐行相同，差异只在连接**之后**怎么用（回调+close / 活连接 / `{id, client}` / server+client）⇒ `real-duplication` 成立。**处置 = 修掉（extract）**：序列落 `packages/quay/src/provider-connect.ts` 的 `connectResolvedProvider(cfg, providerId)`，四个调用点各自保留自己的返回形状。⚠️ 关键背景（说明为何它会复发）：**同一 findingId 在 2026-11-07（runId `semantic-dedup-scan-1794036444725`，dupKind `divergent-implementation`）已被报过一次**，被 rate 闸拒（`rate: 3 routine-filed tasks this window ≥ cap 3 (subject recurrence: 5 round(s))`）而从未立案 —— 修掉之前它对每一轮扫描都是「同一个真缺陷、再一次被报出来」。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 结论 = **修掉**，可复跑读数：①**处置量是一个可读的数**（同一掩码、同一谓词，base↔本分支）：argv 步 **4 → 1**、env 步 **4 → 1**，且 after 的 1 条都在 `provider-connect.ts:43` / `:48`；扫描面 194 → 195 文件（新增的正是共享 home）。②**行为保持**：`node --experimental-strip-types --test packages/quay/test/provider-connect.test.mjs` **5/5**（含一条活连接 arm：真实 spawn quay-native、`taskList()` 取回 `PC-1`、`close()` 收尾）；`npx tsc --noEmit -p packages/quay/tsconfig.json` **EXIT=0**；受影响面直跑 `cli.test.mjs` + `cli-migrate.test.mjs` + `provider-env-symmetry.test.mjs` + `core-three-way-symmetry.test.mjs` + `architecture-boundaries.test.mjs` + `directory-cycle.test.mjs` 全绿；scoped 门 `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-provider-connect-quad --allow-thin` **EXIT=0（86/86）**，选中 10 个测试文件且**包含本任务的 provider-connect.test.mjs**（其断言在门里实际执行）。③**防复发（positional guard）**：`packages/quay/test/provider-connect.test.mjs` 要求两步在 `packages/quay/src/**` 的代码位置**恰好各 1 条**且都在 `provider-connect.ts`；四臂 —— ①真实树 ②合成第二份副本（takeable-false：1 份=2 命中，2 份=4 命中）③同文只出现在注释/字符串里（0 命中，位置判定）④扫描面读不到（`evaluated:false`，⛔ 不是「0 重复」，硬规则 3b）；**0 命中判红并提示 re-anchor**（锚点漂移不会被伪装成通过）。④**残留已声明**：`cli/shared.ts` 没有同名测试（selector 报 unresolved），它的调用面由 `cli.test.mjs` / `cli-migrate.test.mjs` 覆盖（本次均绿）；"effect prediction" 的可核形态 = 上述 positional guard 使同一 concept 在 `packages/quay/src/**` 上只能存在一份，故后续扫描即使再报也只能是**新**副本而非本块。⑤**抽取后 re-anchor**：`packages/quay/test/config-validate.test.mjs` 的 AC3 结构判据原先要求三条启动路径**各自**出现 `providerMcpEntry(provider)`——抽取后该步只存在于 `provider-connect.ts`，故按位置改判「三条路径均经 `connectResolvedProvider(` 到达、且均不直接解构 `provider.mcp_entry`」，计数判据仍归 `provider-connect.test.mjs`（config-validate 65/65 + provider-connect 5/5 实跑绿，提交 38fe292bf）。

## DoD
- [x] 上面的判据实跑通过 —— 上述读数均已实跑：base↔after 代码位置计数（argv 4→1 / env 4→1）、task-file 与 app 的 5/5 单测、tsc EXIT=0、6 个受影响测试文件全绿、scoped 门 EXIT=0（86/86）、archguard-runner 六范畴全 evaluated 且 0 环。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 修复由 worker 派发链执行（worktree `quay-worktrees/gap-routine-semantic-dedup-scan-provider-connect-quad`，分支 `task/gap-routine-semantic-dedup-scan-provider-connect-quad`，提交 `f3dcbafc4` + `72b8b3046`）；例程探针只往 `.quay/routine-findings.jsonl` 写 finding 记录并机械立案，未执行任何修复。
- L_G archguard-runner: scopes=6 directoryCycleCount=0 entitySccCount=0（`--root .` PASS — no dependency cycles in any scope；src entities=1192 relations=3723 maxInDegree=349）

## Touches
- `packages/quay/src/cli/shared.ts`
- `packages/quay/src/mcp-server.ts`
- `packages/quay/src/serve/serve.ts`
- `packages/quay/src/provider-connect.ts`
- `packages/quay/test/provider-connect.test.mjs`
- `packages/quay/test/config-validate.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-provider-connect-quad.md`

## Blocker

**2026-12-06T18:13:21.481Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=suite: AssertionError [ERR_ASSERTION]: mcp-server.ts must resolve argv via providerMcpEntry(provider)
- run_id：wk-prod-anchor
- session_id：811120f0-ae6d-4dea-a911-63004ed01ec0
