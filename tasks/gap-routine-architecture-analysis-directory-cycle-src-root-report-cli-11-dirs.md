---
id: gap-routine-architecture-analysis-directory-cycle-src-root-report-cli-11-dirs
title: "architecture-analysis: Live archguard-runner over the working tree
  (--root . --work-dir /tmp, exit message 'structural violation: directory-level
  dependency cycles detected') repor"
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
Live archguard-runner over the working tree (--root . --work-dir /tmp, exit message 'structural violation: directory-level dependency cycles detected') reports directoryCycleCount=1 over an 11-node SCC {"", cli, fan-in, report, serve, serve/docs, serve/feat, serve/io, serve/pages, serve/store, serve/view}; my independent Tarjan over the same 218 files reproduces it, and deleting the single edge report→cli (introduced 2026-12-18 by 757814969 — `git show 757814969^:.../report-service.ts | grep -c cli/semantic-warmup` = 0) collapses the SCC to zero. #17 sub 结论：the SCC is closed by report-service.ts:38-45 importing the warmup readers OWNED by ../cli/semantic-warmup.ts, against CLI's own ../action.ts edge back to the src root. The archguard MCP scope 26b300e9 (generatedAt 2026-12-18T03:43:39Z, scopeInfo.staleness.status=stale vs HEAD 9eed97bf7) still reports cycles:[] because it predates the edge, so both the snapshot instrument and the repo's own guard are green while the live tree is red.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797679467587` · ts `2026-12-19T11:24:27.587Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|directory-cycle-src-root-report-cli-11-dirs`
- 观测符号：`readWarmupSnapshot`、`foldWarmupJournal`、`listWarmupRunIds`、`reportService`、`mcpHandlers`
- 涉及文件：
- `packages/quay/src/report/report-service.ts:45`
- `packages/quay/src/mcp-handlers.ts:44`
- `packages/quay/src/cli/action.ts:6`
- kind：`dependency-cycle`
- verdict：`confirmed`

## Requested action
Break the cycle by extracting the warmup carrier readers (readWarmupSnapshot/listWarmupRunIds/readWarmupRun/foldWarmupJournal) out of cli/semantic-warmup.ts into a shared leaf (core/ or report/), the standing pattern of gap-gate-directory-cycle-break-by-extracting-shared-leaves — then report/ and cli/ both import the leaf and report no longer imports cli.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|directory-cycle-src-root-report-cli-11-dirs` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-19T11:24:27.587Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `directory-cycle-src-root-report-cli-11-dirs`（routine `architecture-analysis`，runId `architecture-analysis-1797679467587`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence
复核与处置（worktree 内实跑，archguard 0.1.45；命令 `ARCHGUARD_RUNNER_CLI=/data/home/yale/work/archguard/dist/cli/index.js node --experimental-strip-types plugin/scripts/archguard-runner.ts --root <wt> --work-dir /tmp/ac-dircycle-{baseline,after}`）：

- 修前（分支点 develop f14835c67）：`src — evaluated=true entitySccCount=0 directoryCycleCount=1`，SCC = `["serve/feat","serve/io","serve/pages","serve/docs","serve","serve/store","serve/view","fan-in","cli","report",""]` —— 与 finding 逐字一致（11 节点）。
- 修后：`src — evaluated=true entitySccCount=0 directoryCycleCount=0 directoryCyclesEvaluated=true entities=1656 relations=5295 sourceFiles=219`，runner 终判 `PASS — no dependency cycles in any scope`。
- 处置内容：warmup carrier 层（snapshot/run/journal 的路径 + 三态 reader + 原子写 + fold，以及多工作区 projects-run 的类型与读写）从 `packages/quay/src/cli/semantic-warmup.ts` 移到共享叶子 `packages/quay/src/core/semantic-warmup-carriers.ts`；`packages/quay/src/report/report-service.ts` 改为 import 该叶子（`grep -c 'cli/semantic-warmup' report-service.ts` = 1，且只出现在说明注释里，⛔ 无 import 语句）。`cli/semantic-warmup.ts` 保留全部原导出（`export * from` + 显式 import），因此 `plugin/scripts/task-semantic-routine.ts` / `semantic-warmup-coordinator.ts` 与既有测试的 import 面不变（硬规则 5b：一份定义，不是两份拷贝）。
- 佐证：`npx tsc --noEmit` exit 0；`plugin/test/semantic-warmup-{batching,lifecycle,priority-resume,multi-workspace,global-concurrency,coordinator-resume}.test.mjs` 全绿；`plugin/test/quay-report-{preview,preview-snapshot-revisions,latest-complete-only}.test.mjs` 全绿；`plugin/test/carrier-registry-completeness.test.mjs` 全绿（`docs/carrier-registry.json` 的 journal.jsonl owner 已改写为新叶子并枚举 report reader）。
- 机制侧说明：archguard MCP 的 scope 快照仍是 stale，这正是本 finding 指出的「快照仪器绿而活树红」——本任务修的是活树的边，而不是刷新快照；快照刷新不在本任务范围。

## Dark axis
- L_G archguard: directoryCycleCount=0, entitySccCount=0（六 scope 全 evaluated，修前 src 为 1）

## Touches
- `packages/quay/src/report/report-service.ts`
- `packages/quay/src/cli/semantic-warmup.ts`
- `packages/quay/src/core/semantic-warmup-carriers.ts`
- `docs/carrier-registry.json`
- `packages/quay/src/mcp-handlers.ts`
- `packages/quay/src/cli/action.ts`
- `tasks/gap-routine-architecture-analysis-directory-cycle-src-root-report-cli-11-dirs.md`
