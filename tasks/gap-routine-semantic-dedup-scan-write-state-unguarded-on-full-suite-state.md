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

## Needs-Human

**执行 2026-12-14T15:01:07.399Z — 连续修满重试上限仍不合格（标 needs-human）**

- 阻碍原因：worker-driver 连续 3 次 exited-not-landed 未落地（重试上限）
- 失败步/判词：step=validated-candidate-stale: fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded c317ec7823a041b5e5e63d2cca2424ea1c2e6bb4 observed 49dbc48c7336612297bdeedde0fad038939dbd5d. The pre-landing checks verified c63f436f5310c058d970cff6d932e67465976c3f on base c317ec7823a041b5e5e63d2cca2424ea1c2e6bb4; develop is now 49dbc48c7336612297bdeedde0fad038939dbd5d. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate c63f436f5310c058d970cff6d932e67465976c3f was verified on base c317ec7823a041b5e5e63d2cca2424ea1c2e6bb4; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：0593a83e-338f-49b8-ba1c-e8b1c4b4ac40
- fan-in 日志：/data/home/yale/work/quay/.quay/fan-in-gap-routine-semantic-dedup-scan-write-state-unguarded-on-full-suite-state-wk-prod-anchor.log

## Blocker

**2026-12-14T17:10:17.448Z — worker 未落地（exited-not-landed）**

- 未落地原因：step=validated-candidate-stale: fan-in-ff-merge: inert-base-advance recovery NOT taken — the advance since the verified base touches code the checkers read (plugin/scripts/checker-cost-lib.sh plugin/scripts/direct-to-develop-bypass-check.ts plugin/scripts/runner-static-gate.ts plugin/scripts/static-gate-ci-scope.txt plugin/test/direct-to-develop-bypass-check.test.mjs plugin/test/static-gate-ci-scope.test.mjs)
fan-in-ff-merge: VALIDATED CANDIDATE REFUSED (stale) — base-advanced: recorded 596377dea61a47cb87eea50f7dfbbbc51e17c288 observed ea67449834c854c1957ab3ce59e3ea6d6a2a0195. The pre-landing checks verified 29086c8d03347b49e05f381e3e65fce0bfd65b20 on base 596377dea61a47cb87eea50f7dfbbbc51e17c288; develop is now ea67449834c854c1957ab3ce59e3ea6d6a2a0195. NOT fast-forwarding: the old verification belongs to another tree and must NOT be reused. REBUILD the candidate from the new tip and re-run the pre-landing gates + suite (a fresh fan-in does exactly this).
candidate 29086c8d03347b49e05f381e3e65fce0bfd65b20 was verified on base 596377dea61a47cb87eea50f7dfbbbc51e17c288; develop advanced before the CAS. The candidate is invalidated: rebuild it from the new tip and re-run the pre-landing gates + suite (the next fan-in does this); the previous verification is NOT reusable.
- run_id：wk-prod-anchor
- session_id：d32d10d5-2cb2-4b68-b015-67e0de78e169
