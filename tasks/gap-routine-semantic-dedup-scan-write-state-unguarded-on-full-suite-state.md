---
id: gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state
title: "semantic-dedup-scan: Both write `.quay/full-suite-state.json`
  atomically, but runner-state-write applies a generation guard and
  red-window-triage does not, so a --partition/--recor"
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
Both write `.quay/full-suite-state.json` atomically, but runner-state-write applies a generation guard and red-window-triage does not, so a --partition/--record-verdict run during a live round can clobber a newer runner's state.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797254740574` · ts `2026-12-14T13:25:40.574Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|write-state-unguarded-on-full-suite-state`
- 观测符号：`writeState`、`writeStateGuarded`
- 涉及文件：
- `plugin/scripts/red-window-triage.ts:157`
- `plugin/scripts/runner-state-write.ts:55`
- `plugin/scripts/runner-state-write.ts:51`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge — route red-window-triage through the guarded writer

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|write-state-unguarded-on-full-suite-state` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-14T13:25:40.574Z

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `write-state-unguarded-on-full-suite-state`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797254740574`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/red-window-triage.ts`
- `plugin/scripts/runner-state-write.ts`
- `tasks/gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state.md`

## Blocker

**2026-12-14T14:36:41.726Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded e08ce0f558a9564ad886e1e6ab300ac41d4373c8 observed ede1d29fc249f5c0210df3a147bacb080804fc41. The pre-landing checks verified 23bd9d9b94a446e1fef01c6ffc30bfa3f09bab14 on base e08ce0f558a9564ad886e1e6ab300ac41d4373c8; develop is now ede1d29fc249f5c0210df3a147bacb080804fc41. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate 23bd9d9b94a446e1fef01c6ffc30bfa3f09bab14 was verified on base e08ce0f558a9564ad886e1e6ab300ac41d4373c8; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：a188841f-09dc-4d42-9dcd-8f33a6ccd1b2
