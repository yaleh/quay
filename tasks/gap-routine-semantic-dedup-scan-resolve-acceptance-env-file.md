---
id: gap-routine-semantic-dedup-scan-resolve-acceptance-env-file
title: "semantic-dedup-scan: Identical non-empty-string guard plus resolve
  against workspaceRoot in both Core surfaces differing only in how the provider
  is obtained, and the MCP comment a"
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
Identical non-empty-string guard plus resolve against workspaceRoot in both Core surfaces differing only in how the provider is obtained, and the MCP comment already admits the helper is duplicated from the CLI.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797167444623` · ts `2026-12-13T13:10:44.623Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|resolve-acceptance-env-file`
- 观测符号：`resolveAcceptanceEnvFile`
- 涉及文件：
- `packages/quay/src/cli/shared.ts:110`
- `packages/quay/src/mcp-handlers.ts:630`
- kind：`same-symbol-multi-file`
- verdict：`real-duplication`

## Requested action
extract one helper into a shared Core module and have both surfaces delegate, preserving the undefined-when-unset return.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|resolve-acceptance-env-file` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-13T13:10:44.623Z

## Disposition
复核（2026-12-13，worktree `quay-worktrees/gap-routine-semantic-dedup-scan-resolve-acceptance-env-file`）：
finding 属实。`cli/shared.ts` 的导出版与 `mcp-handlers.ts` 内的闭包版函数体逐字相同，唯一差别是
provider 的取得方式（CLI 由 `withProvider` 传入 vs MCP 内用 `activeProvider(cfg, providerId)`），
且 MCP 侧注释自认 "duplicated from the CLI"。

处置：**已修掉（extract）**。
- 抽出唯一实现 `resolveAcceptanceEnvFile(cfg, provider)` 到 `packages/quay/src/provider-env.ts`
  —— 与 `resolveProviderEnv` 同属「provider 声明配置 → 按 `cfg.workspaceRoot` 解析」这一关切。
- CLI 4 个调用点（gate/complete/promote/run）经 `cli/shared.ts` 的 re-export 继续以原 import 路径使用。
- MCP `gate_run` 直接 import 共享实现；本地闭包副本已删除。
- 「未配置 ⇒ 返回 `undefined`」契约逐字保留（绝不发明 `QUAY_ACCEPTANCE_ENV`），并由直接单测钉住。

可核读数（全部在本 worktree 实跑）：
- `grep -rn "function resolveAcceptanceEnvFile" packages/*/src` ⇒ 1 条：`packages/quay/src/provider-env.ts:48`
- `node --test packages/quay/test/live-b-provider-env.test.mjs` ⇒ 11 pass / 0 fail（含 4 条新契约测试）
- `node --test packages/quay/test/acceptance-env.test.mjs` ⇒ 7 pass / 0 fail（含 T4 MCP `gate_run` acceptance_env 面）
- `tsc --noEmit -p packages/quay/tsconfig.json` ⇒ exit 0
- `node --experimental-strip-types plugin/scripts/identity-replication-check.ts --root . --json`
  ⇒ 该仪器不覆盖此函数符号（修复前后均不提及），故不作为判据；判据用上面的按位置计数。

复发史（回答「之前为何没修」）：同一 concept 的 finding 在 2026-09-20 / 09-28 / 10-21 / 10-29 /
11-07 / 11-09 反复出现，但最近两轮 `filing-round.rejected[]` 明确记的是 **rate 闸**
（"rate: 3 routine-filed tasks this window ≥ cap 3"），即被速率上限挡在立案之外，
⛔ 不是「已注意到」而放着不修；本轮是该 finding 首次过闸立案。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `resolve-acceptance-env-file`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797167444623`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/provider-env.ts`
- `packages/quay/src/cli/shared.ts`
- `packages/quay/src/mcp-handlers.ts`
- `packages/quay/test/live-b-provider-env.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-resolve-acceptance-env-file.md`

## ADR-007 dark-axis
L_G archguard-runner --root .（2026-12-13，本 worktree）：src directoryCycleCount=0 entitySccCount=0 evaluated=true；六 scope 全部 "no dependency cycles"
L_D archguard-runner 同一次读数：src entities=1216 relations=3796 maxInDegree=349 maxOutDegree=175
