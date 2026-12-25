---
id: gap-routine-semantic-dedup-scan-dist-empty-sentinel-drift
title: "semantic-dedup-scan: defect-latency-pair imports percentileOrNull from
  dist-stats.ts yet re-declares its own dist() whose empty-input branch returns
  null instead of the module's NO"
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
defect-latency-pair imports percentileOrNull from dist-stats.ts yet re-declares its own dist() whose empty-input branch returns null instead of the module's NOT-EVALUATED sentinel, reintroducing exactly the absent-data-looks-like-zero shape the sentinel exists to prevent.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798198775097` · ts `2026-12-25T11:39:35.097Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|dist-empty-sentinel-drift`
- 观测符号：`dist`
- 涉及文件：
- `plugin/scripts/defect-latency-pair.ts:307`
- `plugin/scripts/dist-stats.ts:94`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge - use dist-stats.ts dist

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|dist-empty-sentinel-drift` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:39:35.097Z

## Disposition

**处置：修掉 —— 按 requested action 把该 summary 并进 `plugin/scripts/dist-stats.ts` 的 `dist`。⛔ 不是「已注意到」结案。**

- **复核结论：finding 的核心事实成立。** `defect-latency-pair.ts` 一边从叶子 import `percentileOrNull as percentile`，一边仍自持 `dist()` + `Distribution` 类型；其空输入分支答 `null`，而叶的 `dist()` 答 `NOT_EVALUATED` ⇒ 同一概念两份 summary、两套「未测到」编码。叶存在的理由正是消灭第二份声明。
- **对 finding 理由的一处更正（如实记录，⛔ 不因此缩小处置）**：`null` 并不等于「absent-data-looks-like-zero」—— `null` 与 `0` 在 JS 里可区分。真正的缺陷是**第二份声明 + 第二套空策略**，以及聚合读数在两个生产者之间不可比（同一字段一处 `null`、一处 `"NOT-EVALUATED"`）。结论不变：仍应并进叶子。
- **改动**（分支提交 `da182873a`）：删除 `defect-latency-pair.ts` 的 `dist()` / `Distribution` / 本地 `NOT_EVALUATED`，改为从叶 import 并 re-export（`dist` / `percentile` / `NOT_EVALUATED`）；`Report` 与 `GroupReport.distribution` 改用叶的 `Dist`；`fmtH` 按 `MaybeNum | null` 解码（`typeof v === "number"` 才 `toFixed(1)`）。**保留** `PairRecord.latencyHours: number | null` —— 那是单条读数的显式 null 字段，仍是可区分的缺值。
- **回归钉（产物，⛔ 不是提醒）**：`plugin/test/dist-stats-ssot.test.mjs` 新增 ③b —— 按【位置】断言该消费者不 declare `dist`/`Dist`/`MaybeNum`/`NOT_EVALUATED`，并要求运行时 `mod.dist === leaf.dist` 且空样本答 `NOT-EVALUATED`（行为那一行可替假）；`plugin/test/defect-latency-pair.test.mjs` 的空策略断言同步改为叶的取值 + 引用恒等。
- **实跑证据**：两个断言文件 31/31 绿；生产脚本在真仓库上仍出报告（`--only gap-routine-semantic-dedup-scan-dist`：n=1 那组 min=median=p90=max=78.2，四个空分组渲染 `NOT-EVALUATED`，⛔ 不是 `0.0`）。

## Dark axis (ADR-007)
- L_D plugin/scripts dist declaration sites: dist_decl_files=1 (before=2) — `git grep -nE '^(export )?function dist\(' develop -- 'plugin/scripts/*.ts'` 报 `defect-latency-pair.ts:307` + `dist-stats.ts:94`，改后同一命令只命中 `dist-stats.ts`

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dist-empty-sentinel-drift`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798198775097`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/defect-latency-pair.ts`
- `plugin/scripts/dist-stats.ts`
- `plugin/test/defect-latency-pair.test.mjs`
- `plugin/test/dist-stats-ssot.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-dist-empty-sentinel-drift.md`

## Blocker

**2026-12-25T12:55:28.726Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=merge-develop: error: Your local changes to the following files would be overwritten by merge:
  packages/quay/src/kernel/sha256.ts packages/quay/src/report/report-snapshot.ts packages/quay/src/semantic/semantic-fingerprint.ts packages/quay/src/semantic/semantic-store.ts packages/quay/test/kernel-sha256.test.mjs plugin/probes/architecture-analysis.md plugin/probes/meta-driver.md plugin/scripts/dispatch-preference-check.ts plugin/scripts/dispatch-record-fingerprint-reason-check.ts plugin/scripts/gate-script-base.ts plugin/scripts/meta-driver.ts plugin/scripts/meta-goal-outcome-disposition.ts plugin/test/loop-section-config.test.mjs plugin/test/meta-divergence-pending-adjudication-handler.test.mjs plugin/test/text-checker-cli-template.test.mjs tasks/gap-meta-handlerkindfor-2.md tasks/gap-routine-architecture-analysis-archguard-root-bucket-fan-now-nonzero-unreproduc.md tasks/gap-routine-architecture-analysis-loop-section-family-guard-omits-coldstart-caller.md tasks/gap-routine-semantic-dedup-scan-dispatch-check-cli-shell.md tasks/gap-routine-semantic-dedup-scan-sha256hex-triplication.md
Merge with strategy ort failed.
- run_id：wk-prod-anchor
