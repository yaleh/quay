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
- [ ] `.quay/routine-findings.jsonl` 中 finding `cycle-stale-known-scc-whitelist`（routine `architecture-analysis`，runId `architecture-analysis-1797853681626`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/test/directory-cycle.test.mjs`
- `packages/quay/src/report/report-service.ts`
- `tasks/gap-routine-architecture-analysis-cycle-stale-known-scc-whitelist.md`