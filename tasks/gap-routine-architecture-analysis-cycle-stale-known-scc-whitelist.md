---
id: gap-routine-architecture-analysis-cycle-stale-known-scc-whitelist
title: "architecture-analysis: The guard's statement-based reader now returns
  live sccs=[] (edges=471, dirs=23, multiLineEdges=58) on packages/quay/src —
  the 11-dir SCC {.,cli,fan-in,repor"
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
The guard's statement-based reader now returns live sccs=[] (edges=471, dirs=23, multiLineEdges=58) on packages/quay/src — the 11-dir SCC {.,cli,fan-in,report,serve,serve/*} was genuinely broken by the done task gap-routine-architecture-analysis-directory-cycle-src-root-report-cli-11-dirs (report-service.ts:38 now forbids ../cli/semantic-warmup and imports core/semantic-warmup-carriers.ts, so sccs=[]). But KNOWN_DIRECTORY_SCCS (last edited in d2db06cdc, never shrunk) STILL whitelists that absent 11-dir set, and arm-1 only fails on sccs NOT in it, so a re-introduced 11-dir SCC would pass silently — the shrink-only ratchet is un-paid.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797853681626` · ts `2026-12-21T11:48:01.626Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|cycle-stale-known-scc-whitelist`
- 观测符号：`KNOWN_DIRECTORY_SCCS`、`analyzeDirectoryCycles`、`sameSet`
- 涉及文件：
- `packages/quay/test/directory-cycle.test.mjs:227`
- `packages/quay/src/report/report-service.ts:38`
- kind：`cycle`
- verdict：`stale-ratchet`

## Requested action
extract/shrink — set KNOWN_DIRECTORY_SCCS to [] and add an arm asserting it deep-equals analyzeDirectoryCycles(REPO_ROOT).sccs; AC: guard stays green on the live tree AND a re-injected 11-dir SCC turns arm 1 red.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|cycle-stale-known-scc-whitelist` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T11:48:01.626Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `cycle-stale-known-scc-whitelist`（routine `architecture-analysis`，runId `architecture-analysis-1797853681626`）所描述的问题被复核并处置 —— 复核：live `analyzeDirectoryCycles(REPO_ROOT)` = `{evaluated:true, instrumentFailure:false, edges:471, dirs:23, multiLineEdges:58, sccs:[]}`，11-dir SCC 确已不在树上；处置：`KNOWN_DIRECTORY_SCCS` 由该 11-dir 集合改为 `[]`，实现 commit 184542e33。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 修掉：arm 1 改为经具名谓词 `unknownCycles()` 判定；新增 arm 5（`KNOWN_DIRECTORY_SCCS` deep-equals `analyzeDirectoryCycles(REPO_ROOT).sccs`）与 arm 5b（把旧 11-dir SCC 以 fixture 环经真实 analyzer 重注入，要求 arm 1 的同一谓词报出）。

## DoD
- [x] 上面的判据实跑通过 —— ①`node --test packages/quay/test/directory-cycle.test.mjs`（worktree `/home/yale/work/quay-worktrees/gap-routine-architecture-analysis-cycle-stale-known-scc-whitelist`）：tests 13 / pass 13 / fail 0；②负控制两个方向实测：还原旧白名单 ⇒ arm 5 + 5b 红（复现 finding 的静默通过），向 `packages/quay/src` 注入真实 2-dir 环 ⇒ arm 1 + 5 红，清理后恢复 13/13；③scoped 门 `bash scripts/test.sh --for-task gap-routine-architecture-analysis-cycle-stale-known-scc-whitelist --allow-thin`（该 worktree 已 merge develop 0a6d0d7e、并在 worktree 内先跑了 `node packages/quay/scripts/build-dist.mjs && node packages/quay-native/scripts/build-dist.mjs && bash plugin/scripts/sync-vendor.sh --sync-dist` 以消除 `PREBUILT_DIST_MISSING`(exit 3)）：tests 86 / pass 86 / fail 0。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 修复由本 worker 会话执行；`.quay/routine-findings.jsonl` 中该 runId 只有 finding / filing-round 记录，无例程代跑的修复产物。

## Touches
- `packages/quay/test/directory-cycle.test.mjs`
- `packages/quay/src/report/report-service.ts`
- `tasks/gap-routine-architecture-analysis-cycle-stale-known-scc-whitelist.md`

## Dark axis (ADR-007)
- L_G guard: cycles=0
- L_D 该轴仍暗,理由:本次只收紧测试守卫的已知集合并新增两条断言臂，未改动任何模块依赖边，模块结构读数不因本次变更移动