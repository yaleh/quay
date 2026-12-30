---
id: gap-routine-semantic-dedup-scan-merge-record-probe-divergent
title: "semantic-dedup-scan: two probes answer 'was this task's work merged'
  with different git incantations (fixed integration ref + --grep taskId vs
  --all + --grep task/branch), so they "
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
two probes answer 'was this task's work merged' with different git incantations (fixed integration ref + --grep taskId vs --all + --grep task/branch), so they can disagree about the same task

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798631079045` · ts `2026-12-30T11:44:39.045Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|merge-record-probe-divergent`
- 观测符号：`hasFanInMerge`、`hasMergeRecord`
- 涉及文件：
- `plugin/scripts/slot-refill.ts:509`
- `plugin/scripts/over90-task-gate.ts:68`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|merge-record-probe-divergent` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-30T11:44:39.045Z

## Plan
ONE probe, TWO readers (finding's suggestedAction = `merge`), landed in the shared git leaf
`plugin/scripts/git-runner.ts` — the module this repo already converges git probes onto
(`ancestry` / `showFile` / `headExists` came from earlier `semantic-dedup-scan` filings):

1. `git-runner.ts` gains `INTEGRATION_REF_DEFAULT` (the literal moves here, so neither reader keeps its
   own copy) and `hasMergeIntoIntegrationLine(root, taskId, ref = INTEGRATION_REF_DEFAULT)` — the ONE
   incantation `log <ref> --merges --grep <bare-id>`, returning THREE states (true / false / null for
   "git could not be asked"), per this module's standing rule.
2. `slot-refill.ts`'s `hasFanInMerge` becomes a thin fail-safe wrapper (`=== true`) over it and keeps
   its public name; `INTEGRATION_REF_DEFAULT` is re-exported from its old path.
3. `over90-task-gate.ts` DELETES its private `hasMergeRecord` (the `--all --grep task/<id>` twin) and
   `makeOver90ExecutorGone` asks the same shared probe, on the same integration line (`integrationRef`
   is an option, defaulted to the shared constant).
4. `plugin/test/git-runner.test.mjs` pins: the three states; the bare-id / adhoc-message direction; a
   PARITY test where both real readers are exercised on the same repo (never-landed shape, and landed
   with the branch already deleted); and a static guard that neither reader re-declares the argv —
   with a zero-count control, because the finding is `divergent-implementation`, i.e. it recurs the
   moment a second incantation reappears.

Why the reachability read is the one kept: `--all` counts the merge every worker makes on its OWN
task branch before fan-in (`Merge branch 'develop' into task/<id>`), so the over90 arm called a task
landed whose work never reached the integration line — the same false-positive class already fixed on
the slot-refill side (gap-hasfaninmerge-all-refs-strands-exited-not-landed-tasks).

## AC
- [ ] `.quay/routine-findings.jsonl` 中 finding `merge-record-probe-divergent`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798631079045`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/slot-refill.ts`
- `plugin/scripts/over90-task-gate.ts`
- `plugin/scripts/git-runner.ts`
- `plugin/test/git-runner.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-merge-record-probe-divergent.md`