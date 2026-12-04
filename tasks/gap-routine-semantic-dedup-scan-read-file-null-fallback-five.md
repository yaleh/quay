---
id: gap-routine-semantic-dedup-scan-read-file-null-fallback-five
title: "semantic-dedup-scan: Five byte-identical
  `try{readFileSync(p,'utf8')}catch{null}` bodies; three of those files already
  import gate-script-base.ts whose readFileSafe:394 returns '' "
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
Five byte-identical `try{readFileSync(p,'utf8')}catch{null}` bodies; three of those files already import gate-script-base.ts whose readFileSafe:394 returns '' instead of null, so the null contract has no shared home — and three other same-named readText defs (task-granularity-advice.ts:110, enum-surface-parity-check.ts:475, tick-core-static-check.ts:415) are genuinely different failure contracts.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796348300198` · ts `2026-12-04T01:38:20.198Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`readText`、`readProc`、`defaultReader`
- 涉及文件：
- `plugin/scripts/checker-mutation-check.ts:194`
- `plugin/scripts/server-restart-inflight-verify.ts:151`
- `plugin/scripts/verify-plugin-channel-assertions.ts:118`
- `plugin/scripts/send-to-session.ts:152`
- `packages/quay/src/kernel/proc-identity.ts:51`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-04T01:38:20.198Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `read-file-null-fallback-five`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796348300198`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/checker-mutation-check.ts`
- `plugin/scripts/server-restart-inflight-verify.ts`
- `plugin/scripts/verify-plugin-channel-assertions.ts`
- `plugin/scripts/send-to-session.ts`
- `packages/quay/src/kernel/proc-identity.ts`
- `tasks/gap-routine-semantic-dedup-scan-read-file-null-fallback-five.md`