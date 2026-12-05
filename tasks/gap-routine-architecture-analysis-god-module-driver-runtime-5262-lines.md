---
id: gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines
title: "architecture-analysis: plugin/scripts/driver-runtime.ts is 5262 lines /
  213 exports / 39 self-labelled concern banners with fanIn=517 (2nd highest in
  the flat plugin/scripts scope "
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
plugin/scripts/driver-runtime.ts is 5262 lines / 213 exports / 39 self-labelled concern banners with fanIn=517 (2nd highest in the flat plugin/scripts scope after the 400-line gate-script-base lib), fanOut=221, cycleCount=0; three self-contained readings clusters are separable (:683-895 carrier stats/streaming, :3388-3638 loaded-vs-installed/pointer version, :4120-5103 anchor lifecycle start/stop/drain/restart), while the memory-envelope block (:1689-2226) is deliberately pinned in this file to avoid closing the probe→runner-concurrency→driver-runtime SCC (comment :1929, import-graph valueSccs ratchet 0); never individually filed — the 2026-11-08 cluster finding named it but was rejected at quality-dedup-rate.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1796486556226` · ts `2026-12-05T16:02:36.226Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`carrierStats`、`statePaths`、`readAnchorEnvelope`、`spawnAnchor`、`launchArgv`、`runAsync`、`loadedVersionReading`、`readAnchorLoopLifecycle`、`startKind`、`stopKind`
- 涉及文件：
- `plugin/scripts/driver-runtime.ts:1`
- `plugin/scripts/driver-runtime.ts:683`
- `plugin/scripts/driver-runtime.ts:1689`
- `plugin/scripts/driver-runtime.ts:1929`
- `plugin/scripts/driver-runtime.ts:3388`
- `plugin/scripts/driver-runtime.ts:4120`
- `plugin/scripts/driver-runtime.ts:5262`
- kind：`god-module`
- verdict：`CONFIRMED — god module, partially cycle-pinned`

## Requested action
Extract the three readings clusters into NEW top-level sibling modules (static imports only; flat layout preserved) re-exported by driver-runtime, importing only leaf libs so import-graph valueSccs stays 0; KEEP the memory-envelope block in place; AC: the three clusters no longer live in driver-runtime.ts, its public export list is unchanged, capability-catalog-declarations.json declares each new plugin/scripts file, and import-graph-check + plugin suite + dist bundle are green.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-05T16:02:36.226Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `god-module-driver-runtime-5262-lines`（routine `architecture-analysis`，runId `architecture-analysis-1796486556226`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/driver-runtime.ts`
- `tasks/gap-routine-architecture-analysis-god-module-driver-runtime-5262-lines.md`