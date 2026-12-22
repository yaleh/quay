---
id: gap-routine-architecture-analysis-dup-key-set-signature-kernel-vs-ready-pool
title: "architecture-analysis: The same live root-scope scan returns group
  532399141ffa0258 — 106 tokens / 6 statements / 6 lines — over these two
  members: both bodies sort the key set, fo"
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
The same live root-scope scan returns group 532399141ffa0258 — 106 tokens / 6 statements / 6 lines — over these two members: both bodies sort the key set, fold `h = (h * 31 + k.charCodeAt(i)) | 0` and return `${sorted.length}:${h}`, matching line-for-line apart from the `readonly string[]` annotation, i.e. one cache-key signature helper implemented twice across the product and plugin surfaces; `grep -rl keySetSignature tasks/` returns 0 files, so no task has ever named this subject.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797940243705` · ts `2026-12-22T11:50:43.705Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|dup-key-set-signature-kernel-vs-ready-pool`
- 观测符号：`keySetSignature`
- 涉及文件：
- `packages/quay/src/kernel/git-blob-parse-cache.ts:417`
- `plugin/scripts/ready-pool-check.ts:3675`
- kind：`duplication`
- verdict：`confirmed`

## Requested action
extract — keep one keySetSignature in packages/quay/src/kernel (git-blob-parse-cache.ts is where the blob-parse cache key already lives) and import it from plugin/scripts/ready-pool-check.ts; AC: a re-scan no longer lists 532399141ffa0258 and ready-pool-check's cache-key behaviour is unchanged (same signature strings for the same key sets).

## Plan
1. `packages/quay/src/kernel/git-blob-parse-cache.ts`: `export` the one `keySetSignature` (unchanged body; it already lives beside the blob-parse cache key that uses it) and record in its doc comment that the plugin consumer imports it.
2. `plugin/scripts/ready-pool-check.ts`: add `keySetSignature` to the existing `../../packages/quay/src/kernel/git-blob-parse-cache.ts` import block and DELETE the local copy (`function keySetSignature(keys) {…}`, the second member of the finding) — one implementation, imported, never re-copied.
3. Verify with the instrument that produced the finding (archguard `detectDuplicates`, same root-scope scan) and with a pre/post signature-equivalence reading.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|dup-key-set-signature-kernel-vs-ready-pool` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-22T11:50:43.705Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dup-key-set-signature-kernel-vs-ready-pool`（routine `architecture-analysis`，runId `architecture-analysis-1797940243705`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence
处置 = **修掉**（extract 到 kernel，第二份删除、改为 import）。以下读数均由本轮 worker 在本任务 worktree 上实跑：

- 产出者复核（archguard `detectDuplicates`，root-scope `sources=["."]`，minStatements=6 / minTokens=50，与 finding 同一仪器）：
  - 修复前树（develop tip，主检出只读扫描）：`groupCount=26`，目标组存在 —— hash `532399141ffa0258`，tokenCount=106 / statementCount=6 / lineCount=6，members = `packages/quay/src/kernel/git-blob-parse-cache.ts:417-422` + `plugin/scripts/ready-pool-check.ts:3675-3680`（与 finding 逐字一致）。
  - 修复后树（本 worktree）：`groupCount=25`，`targetGroupPresent=false`。
  - hash 集合差分：`pre \ post = ["532399141ffa0258"]`，`post \ pre = []` —— 唯一的组变化就是这个被修的组，修复没有引入新的重复组。
- 行为不变（`keySetSignature` 逐串等价）：kernel 导出的函数 vs 被删除的本地副本，在空集 / 单元素 / 乱序 / 重复键 / Unicode 键 5 类 key set 上输出完全相同（`ALL-MATCH`，例：`["a"]→1:97`、`["b","a"]→2:3105`、`["λ","é"]→2:8178`）。
- 组消失的同一性：`pre∖post` 恰为 finding 点名的那个 hash（两棵树同源：task 分支 = develop + 本实现提交，扫描参数相同），不是扫描范围漂移造成的「碰巧少了」。
- 轴读数（ADR-007）：
- L_D archguard: duplicateGroups=25 targetGroup=absent membersTotal=55

## Touches
- `packages/quay/src/kernel/git-blob-parse-cache.ts`
- `plugin/scripts/ready-pool-check.ts`
- `tasks/gap-routine-architecture-analysis-dup-key-set-signature-kernel-vs-ready-pool.md`
