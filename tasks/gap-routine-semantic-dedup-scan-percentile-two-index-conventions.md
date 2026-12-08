---
id: gap-routine-semantic-dedup-scan-percentile-two-index-conventions
title: "semantic-dedup-scan: Two nearest-rank index conventions coexist:
  floor((n-1)*p) in defect-latency-pair/dist-stats versus ceil(p*n)-1 in
  crystallization-half-life/rework-predictors,"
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
Two nearest-rank index conventions coexist: floor((n-1)*p) in defect-latency-pair/dist-stats versus ceil(p*n)-1 in crystallization-half-life/rework-predictors, so p90 for n=5 picks index 3 vs 4, and empty inputs return null vs NOT_EVALUATED vs NaN; the 2026-12-06 percentile-quantile-copy task only merged the advice-to-rework pair.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796740856889` · ts `2026-12-08T14:40:56.889Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`percentile`、`quantile`
- 涉及文件：
- `plugin/scripts/defect-latency-pair.ts:292`
- `plugin/scripts/dist-stats.ts:47`
- `plugin/scripts/crystallization-half-life.ts:801`
- `plugin/scripts/rework-predictors.ts:282`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-08T14:40:56.889Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `percentile-two-index-conventions`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796740856889`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/defect-latency-pair.ts`
- `plugin/scripts/dist-stats.ts`
- `plugin/scripts/crystallization-half-life.ts`
- `plugin/scripts/rework-predictors.ts`
- `plugin/scripts/full-suite-runner.ts`
- `plugin/scripts/task-granularity-advice.ts`
- `plugin/scripts/median.ts`
- `plugin/test/dist-stats-ssot.test.mjs`
- `plugin/test/rework-predictors.test.mjs`
- `plugin/test/median-ssot.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-percentile-two-index-conventions.md`

## Evidence

**处置 = 修掉（merge），不是记录。** 四条声明的实现合并进唯一 leaf `plugin/scripts/dist-stats.ts`，
它现在同时拥有**一个索引约定**和一个**空取值策略**：

- 索引：`nearestRankIndex(n, p) = ceil(p·n) − 1`，clamp 到 `[0, n−1]`（教科书 nearest-rank）。
  `floor((n−1)·p)` 不是 nearest rank（n=5、p=0.9 时它取 5 个里的第 4 个，即事实上的 p80），
  所以它是**分歧本身**，不是要保留的第二种约定。
- 空取值：统计量答 `null`（`percentileOrNull` / `quantile`）；字符串簇的 `percentile` 是**同一个
  null 的唯一一处显示编码**（`percentileOrNull(...) ?? NOT-EVALUATED`），不是第二种策略。字段类型
  是 `number` 的调用点显式解码（`?? Number.NaN`）——与 `median.ts` 已确立的契约一致。`NaN` 这个
  第三哨兵已随 rework-predictors 的本地 `quantile` 一起消失。

消费者全部改为 re-export，无本地实现：
`defect-latency-pair.ts` / `crystallization-half-life.ts`（`percentileOrNull as percentile`）、
`rework-predictors.ts`（`quantile`，两处 number 字段显式 `?? Number.NaN`）、
`full-suite-runner.ts`（内联 `Math.ceil(...)−1` → `nearestRankIndex`）、
`task-granularity-advice.ts`（两个 Interval 边界显式解码）。

**可核读数（实跑，非「已注意到」）：**
- `node --no-warnings --experimental-strip-types --test plugin/test/dist-stats-ssot.test.mjs` → 12/12 pass，
  其中新增 ⑦（三个 null 策略消费者必须 re-export 而非声明）、⑧a（谓词对四条 pre-merge 体各自命中，
  对非索引算术不命中）、⑧b（`plugin/scripts/**` 位置扫描：ceil 索引只在 dist-stats.ts 出现 1 处，
  floor 约定 0 处）、⑨（空样本只有一个取值 `null`；量到的 0 仍是数字）。
- 受影响测试文件 7 个（dist-stats-ssot / defect-latency-pair / duration-report /
  fan-in-queueing-model / rework-predictors / crystallization-half-life / median-ssot）→ **108/108 pass**。
- `full-suite-runner-cgroup` + `task-granularity-advice` → 88 pass / 0 fail（1 个既有 skip）。
- 行为增量（预期、可复现）：`dist([1,2,3]).p90` 2 → 3；n=5 的 p90 取索引 4。**中位数与一切 p50 读数不变**
  （两种约定在 p=0.5 处重合），rework-predictors 自己 pin 的 `quantile` 值也不变。
- ADR-007 暗轴：`node --no-warnings --experimental-strip-types plugin/scripts/archguard-runner.ts --root .`
  → `PASS — no dependency cycles in any scope`（六个 scope 全 evaluated=true）。
- L_G archguard: entitySccCount=0 directoryCycleCount=0 scopes=6 evaluated=true；本次改动只重排一个
  leaf 的导出，未新增依赖环。
