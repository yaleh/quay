---
id: gap-routine-architecture-analysis-archguard-default-scope-returns-30d-stale-snapsh
title: "architecture-analysis: Unscoped, the tool falls back to
  manifest.globalScopeKey=b4f87b21 (parsed 2026-11-04T08:26:07Z, 30 days stale)
  and emits packages/quay/src fanIn=486/fanOut=4"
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
Unscoped, the tool falls back to manifest.globalScopeKey=b4f87b21 (parsed 2026-11-04T08:26:07Z, 30 days stale) and emits packages/quay/src fanIn=486/fanOut=424/entityCount=298 — byte-for-byte the metrics-history row at 2026-11-04T08:26:16.221Z and absent from the fresh scope 26b300e9 (2026-12-04T04:16Z), which instead emits `(root)` fanIn=0/fanOut=0; the response carries no scopeKey/generatedAt so staleness is invisible. Distinct from the filed root-bucket-0/0 task: that is the fan-metric computation, this is default-scope selection/freshness.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1796357739647` · ts `2026-12-04T04:15:39.647Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`resolveScopeWithManifest`、`resolveScope`、`buildTypeScriptGodPackageMetrics`
- 涉及文件：
- `.archguard/query/manifest.json:1`
- `.archguard/query/b4f87b21/arch.json:1`
- `.archguard/query/26b300e9/arch.json:1`
- `.archguard/metrics-history.jsonl:420`
- `/data/home/yale/work/archguard/src/cli/query/engine-loader.ts:288`
- `/data/home/yale/work/archguard/src/cli/mcp/tools/atlas-analytics-tools.ts:341`
- kind：`instrument-defect`
- verdict：`CONFIRMED — archguard_detect_god_packages called without `scope` returns a 2026-11-04 snapshot with no freshness marker`

## Requested action
In archguard resolveScopeWithManifest (engine-loader.ts:288-303) require an explicit scope or refuse the global fallback when globalScopeKey.generatedAt is older than the newest child scope; add {scopeKey, generatedAt, stale:boolean} to the god-packages response (atlas-analytics-tools.ts:341). AC: on this repo an unscoped call must not return fanIn=486 for packages/quay/src — it must return staleScope:true/evaluated:false (or the fresh `(root)` bucket), and a fixture with one stale global scope plus one fresh child scope must be reported stale.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-04T04:15:39.647Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `archguard-default-scope-returns-30d-stale-snapshot`（routine `architecture-analysis`，runId `architecture-analysis-1796357739647`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `.archguard/query/manifest.json`
- `.archguard/query/b4f87b21/arch.json`
- `.archguard/query/26b300e9/arch.json`
- `.archguard/metrics-history.jsonl`
- `/data/home/yale/work/archguard/src/cli/query/engine-loader.ts`
- `/data/home/yale/work/archguard/src/cli/mcp/tools/atlas-analytics-tools.ts`
- `tasks/gap-routine-architecture-analysis-archguard-default-scope-returns-30d-stale-snapsh.md`