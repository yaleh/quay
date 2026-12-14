---
id: gap-routine-effect-metric-postmerge
title: Extend routine effect prediction to verify the original architecture
  metric after merge
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal
The existing routine lineage/effect report already supports `concept_recurs_after_merge` and explicit not-evaluated outcomes. The remaining scope is to compare the original numeric architecture criterion after merge (for example package files/entities, fan-in/out, or a duplication group) using the same logical source scope and a compatible instrument/version. Same-concept non-recurrence is not evidence that the original metric reached its target; recurrence remains an independent sub-reading. <!-- dedup-ref --> Related-but-distinct from completed `gap-routine-finding-task-effect-lineage` and `gap-architecture-analysis-effective-schedule-contract`: this extends the existing lineage/effect report and does not rebuild finding-to-task-to-merge plumbing.

## Plan
Extend the existing typed Effect Prediction contract in `plugin/scripts/routine-file-gate.ts` and its `plugin/scripts/discovery-closed-loop-report.ts` consumer while preserving the current schema compatibly. Represent the original metric, comparator/target, logical scope identity, provenance, and post-merge reading; do not require regenerated scope keys to be identical when they identify the same logical scope. Unknown metrics, missing post-merge scans, incompatible source scope, and incompatible instrument versions must remain distinct explicit not-evaluated outcomes. Cover the metric predicate and threshold, regenerated-key/same-scope identity, scope/version mismatch, and recurrence independently from metric result. Reuse existing readers and carriers; add no scanner and copy no consumer-repository ratchet into Quay.

## Result

实跑证据（2026-12-14，worktree `/home/yale/work/quay-worktrees/gap-routine-effect-metric-postmerge`，分支 `task/gap-routine-effect-metric-postmerge`）：

- 合同在**写侧**声明、读侧 import（一条定义两个消费者）：`plugin/scripts/routine-file-gate.ts` 的 `ARCHITECTURE_METRIC` + `ARCHITECTURE_METRIC_KINDS` + `ARCHITECTURE_METRIC_COMPARATORS` + `ARCHITECTURE_INSTRUMENT_VERSIONS` + `renderArchitectureMetricPredictionLines`（fail-closed，词表外即 throw）；`plugin/scripts/discovery-closed-loop-report.ts` 的 `readEffectPrediction` / `readArchitectureMetricAfterMerge` / `resolveInventoryReading` / `judgeArchitecturePrediction`。
- 数值读数来自**既有载体**：`.quay/routine-findings.jsonl` 的 `scan-round` 记录自带的 `inventory`（⛔ 未新增 scanner，⛔ 未新增载体）。
- AC1（独立性）：`post_merge_effect.recurrence` 与 `post_merge_effect.metric_effect` 同排出现、各自可读；测试「AC1 independence」断言两个方向——概念**复发**而指标**达标**（kind=prediction-confirmed），反例为概念未复发而指标**未达标**（kind=prediction-refuted）。
- AC2（三态）：测试「numeric metric AC2」正的（1180 ≤ 1200 ⇒ confirmed）、负的（1260 ⇒ refuted）、不可评估（merge 后无 scan ⇒ not-evaluated）；写侧与读侧在「AC2 write site」里成对钉住。
- AC3（负控制 + 键再生）：「AC3 negative control」（同 concept key 不复发但指标在目标之外 ⇒ ⛔ 非 confirmed，读 refuted、`chain.closed=false`）；「AC3 key drift」（`files:plugin/scripts` 预测、merge 后轮写裸 `plugin/scripts` ⇒ 同一逻辑范围仍取到读数，`key_resolution=regenerated-key-same-logical-scope`）。
- AC4（四种不评估各有自己的 reason，互不折叠）：「AC4」测试断言 `no-scan-of-<routine>-ran-after-the-merge` / `incompatible-source-scope:…` / `incompatible-instrument-version:predicted=typed-inventory,observed=legacy-bare` / `unknown-effect-prediction-metric:…` 四条互不相同且都非 confirmed；portfolio 链另有自己的 `incompatible-source-scope:the-portfolio-projection-chain-reads-no-routine-scan-carrier`。
- AC5（真读数保留）：`docs/analysis/evidence/gap-routine-effect-metric-postmerge-report.json`（617,940 字节）。132 个 routine concept：13 条 `prediction-confirmed`，**每一条**的 merge 之后确有 scan（`scans_after_merge` ≥ 1）；其余 119 条全部是显式 not-evaluated（115 条 `no-merge-commit-to-read-the-effect-after`、4 条 `no-scan-of-…-ran-after-the-merge`），⛔ 没有一条在没有 merge 后读数的情况下声称 confirmed。
- 回归：`node --test plugin/test/discovery-closed-loop-report.test.mjs`（54 pass）、`node --test plugin/test/routine-file-gate.test.mjs`（35 pass）；scoped gate `scripts/test.sh --for-task gap-routine-effect-metric-postmerge --allow-thin` exit 0。

ADR-007 暗轴（本轮 L_D 的**实读**，不是文字提及）：

- L_D archguard (2026-12-14, 本 worktree): entitySccCount=0, directoryCycleCount=0 (6 scopes evaluated=true; plugin/scripts entities=5701 relations=13697 maxInDegree=772)


## AC
- [x] The shipped report keeps `concept_recurs_after_merge` unchanged and independently visible beside the metric-effect result; a fixture or real report comparison asserts both fields independently.
- [x] A metric prediction containing a numeric value, comparator/target, logical scope identity, and provenance is compared with a post-merge reading. The report emits distinct confirmed, refuted, and not-evaluated states, demonstrated by positive, negative, and unevaluable cases in `plugin/test/discovery-closed-loop-report.test.mjs`.
- [x] A negative-control fixture where the same concept key is absent but the original metric remains outside its target does not produce prediction-confirmed; a second fixture changes the generated scope key while retaining the same logical scope and metric and proves the reading remains available.
- [x] Fixtures with a missing post-merge scan, incompatible scope/source set, incompatible instrument version, and unknown metric each emit an explicit not-evaluated reason and never emit confirmed or clean.
- [x] Run `node --experimental-strip-types plugin/scripts/discovery-closed-loop-report.ts --host=quay=/data/home/yale/work/quay --since=2026-12-08T15:35:00Z --routine=semantic-dedup-scan --routine=architecture-analysis --json` against the real Quay routine/task/carrier/lifecycle inputs and retain its output at `docs/analysis/evidence/gap-routine-effect-metric-postmerge-report.json` (new). Current rows without a post-merge scan may remain not-evaluated; this criterion does not require a future scan after this task's own merge.

## DoD
- [x] The typed prediction contract, report consumer, and regression tests land with backward-compatible existing recurrence output and independent metric-effect states.
- [x] The shipped report reads real task, routine-carrier, and lifecycle evidence with the richer metric-effect shape, and a retained real report does not claim confirmed effect for rows without a post-merge reading.

## Touches
- `plugin/scripts/routine-file-gate.ts`
- `plugin/scripts/discovery-closed-loop-report.ts`
- `plugin/test/routine-file-gate.test.mjs`
- `plugin/test/discovery-closed-loop-report.test.mjs`
- `docs/analysis/evidence/gap-routine-effect-metric-postmerge-report.json` (new)
- `tasks/gap-routine-effect-metric-postmerge.md`