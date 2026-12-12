---
id: gap-routine-architecture-analysis-dup-seeded-rng-shell-exec-bench-fourth-copy-ungu
title: "architecture-analysis: archguard detect_duplicates group
  d9b8495ee7523471 (153 tokens / 7 statements) shows shell-exec-bench.ts:229
  mulberry32 byte-identical to the canonical seede"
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
archguard detect_duplicates group d9b8495ee7523471 (153 tokens / 7 statements) shows shell-exec-bench.ts:229 mulberry32 byte-identical to the canonical seededRng at gate-script-base.ts:841, including the 0x6D2B79F5 increment — a fourth copy that the done consolidation task gap-routine-semantic-dedup-scan-seeded-prng-three-copies-two-names-reproducibili never covered; shell-exec-bench.ts already imports gate-script-base at :72, so the copy sits beside its own canonical.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797055551496` · ts `2026-12-12T06:05:51.496Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded`
- 观测符号：`mulberry32`、`seededRng`
- 涉及文件：
- `plugin/scripts/shell-exec-bench.ts:229`
- `plugin/scripts/gate-script-base.ts:841`
- kind：`duplication`
- verdict：`real-duplication`

## Requested action
Re-export the canonical seededRng from ./gate-script-base.ts in shell-exec-bench.ts (keep the mulberry32 name as an alias so recorded seeds stay comparable) and extend the positioning guard to assert an empty grep for 0x6d2b79f5 outside gate-script-base.ts.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-12T06:05:51.496Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `dup-seeded-rng-shell-exec-bench-fourth-copy-unguarded`（routine `architecture-analysis`，runId `architecture-analysis-1797055551496`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/shell-exec-bench.ts`
- `plugin/scripts/gate-script-base.ts`
- `tasks/gap-routine-architecture-analysis-dup-seeded-rng-shell-exec-bench-fourth-copy-ungu.md`