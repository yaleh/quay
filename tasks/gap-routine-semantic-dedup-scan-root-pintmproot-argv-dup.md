---
id: gap-routine-semantic-dedup-scan-root-pintmproot-argv-dup
title: "semantic-dedup-scan: Two byte-identical argv IIFEs parsing
  `--root`/`--pin-tmp` by index in one routine pair — the exact shape that
  drifts when a `--flag=value` form is added to on"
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
Two byte-identical argv IIFEs parsing `--root`/`--pin-tmp` by index in one routine pair — the exact shape that drifts when a `--flag=value` form is added to one and not the other; note `flagValue` in gate-script-base is not a drop-in (rejects values starting with `--`, no path.resolve, no cwd fallback)

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798544557602` · ts `2026-12-29T11:42:37.602Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|root-pintmproot-argv-dup`
- 观测符号：`root`、`pinTmpRoot`
- 涉及文件：
- `plugin/scripts/discovery-method-routine.ts:2168`
- `plugin/scripts/open-semantic-discovery-routine.ts:5597`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract — one shared argv path-flag reader

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|root-pintmproot-argv-dup` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-29T11:42:37.602Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `root-pintmproot-argv-dup`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798544557602`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/discovery-method-routine.ts`
- `plugin/scripts/open-semantic-discovery-routine.ts`
- `tasks/gap-routine-semantic-dedup-scan-root-pintmproot-argv-dup.md`