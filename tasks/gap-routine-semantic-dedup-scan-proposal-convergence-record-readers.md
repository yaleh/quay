---
id: gap-routine-semantic-dedup-scan-proposal-convergence-record-readers
title: "semantic-dedup-scan: 102-token bodies are byte-identical (ENOENT ->
  exists:false, JSON.parse success/corrupt handling) apart from which path
  accessor they call."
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
102-token bodies are byte-identical (ENOENT -> exists:false, JSON.parse success/corrupt handling) apart from which path accessor they call.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797853071560` · ts `2026-12-21T11:37:51.560Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|proposal-convergence-record-readers`
- 观测符号：`_readCheckpointRecord`、`_readEpochRecord`
- 涉及文件：
- `plugin/scripts/proposal-convergence.ts:1593`
- `plugin/scripts/proposal-convergence.ts:2060`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract one _readJsonRecord(workspace, path)

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|proposal-convergence-record-readers` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T11:37:51.560Z

## 处置（复核 + 修复；2026-12-21，由派发链 worker 执行，⛔ 非探针代跑）

**复核结论**：`real-duplication` 成立。在任务分支 `task/gap-routine-semantic-dedup-scan-proposal-convergence-record-readers`
上复现——`_readCheckpointRecord`(原 :1593) 与 `_readEpochRecord`(原 :2060) 的函数体除路径访问器
（`checkpointPath` vs `epochPath`）外逐字相同，都返回同一个 `{exists, record, corrupt}` 三态。

**处置 = 修掉**（不是「已有机制在管」）：抽出单一 `_readJsonRecord(filePath)`（现 `plugin/scripts/proposal-convergence.ts:1598`），
两个命名 wrapper 变成一行委托（`_readCheckpointRecord`:1613 → `_readJsonRecord(checkpointPath(...))`；
`_readEpochRecord`:2068 → `_readJsonRecord(epochPath(...))`）。保留 wrapper 名，使 8 处调用点与
`packages/quay/src/kernel/write-json-atomic.ts:27` 命名这两者的注释继续为真（⛔ 不留悬空引用）。
commit：`02c5aac3f`（本任务分支）。

**可核读数（同一谓词，判前 vs 判后）**：
- `grep -c 'if (err.code === "ENOENT") return { exists: false, record: null, corrupt: false };'`
  — `git show develop:plugin/scripts/proposal-convergence.ts` = **2**；修复后工作树同名文件 = **1** ⇒ 字节同一的两份状态机只剩一份。
- `grep -n '^function _readJsonRecord\|^function _readCheckpointRecord\|^function _readEpochRecord'` = 3 个定义，
  其中 `_readJsonRecord` 为唯一实现（另两个是单行委托）；`grep -c '_readCheckpointRecord(\|_readEpochRecord('` = 8 处调用点未变。

**负控制（三态不塌缩，硬规则 3b）**：`_readJsonRecord` 保留三条独立出口——ENOENT ⇒ `exists:false`；
`JSON.parse` 抛 ⇒ `exists:true, corrupt:true`；非 ENOENT 的读错误仍然 `throw`（⛔ 不伪装成「暂无记录」）。
`experiments/quay-perpetual-stream/test/proposal-convergence.test.mjs` 覆盖两条「读不懂」分支
（`corrupt checkpoint file on disk -> --resolve-checkpoint fails closed to checkpoint-corrupt`、`no-epoch-record`），
实跑 **tests 218 / pass 218 / fail 0**。

**scoped gate 实跑**：`bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-proposal-convergence-record-readers --allow-thin`
⇒ exit 0（日志尾部 `ℹ tests 218 … fail 0`）。

**复发读数（本 finding 的历史）**：`.quay/routine-findings.jsonl` 中同一 `findingId: proposal-convergence-record-readers` 共
**2 条**——`2026-10-19T10:24:03.214Z`（runId `semantic-dedup-scan-1792405443214`）与 `2026-12-21T11:37:51.560Z`（本条）。
两轮之间未修 ⇒ 本轮修复正是 Effect Prediction 里 `concept_recurs_after_merge` 所指的那处字节同一性；
修复后两份 body 不再逐字相同，后续扫描无同一 concept 可复现。

## AC
- [x] 复核并处置了 finding `proposal-convergence-record-readers`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797853071560`）：抽出单一 `_readJsonRecord(filePath)`（`plugin/scripts/proposal-convergence.ts`，commit `02c5aac3f`；ENOENT 状态机行计数 2→1），详见 `## 处置`。
- [x] 处置结论可核（不是「已注意到」）：`## 处置` 给出同一谓词的判前/判后计数（2→1）、8 处调用点不变、三态负控制与两条「读不懂」测试，以及 218/218 实跑与 scoped gate exit 0。

## DoD
- [x] 上面的判据实跑通过：`proposal-convergence.test.mjs` tests 218 / pass 218 / fail 0；`scripts/test.sh --for-task … --allow-thin` exit 0（读数见 `## 处置`）。
- [x] ⛔ 探针只立案不执行：本修复由派发链 worker 在任务 worktree 内执行；例程 `semantic-dedup-scan` 的产出仍只有 `.quay/routine-findings.jsonl` 的那条 finding，探针未改动树。

## ADR-007 dark-axis record
- L_G archguard: cycles=0（`archguard-runner.ts --root <worktree>`：六个 scope 全 `evaluated=true`，`entitySccCount=0` / `directoryCycleCount=0`，末行 PASS）
- 本修复只在本模块内抽出一个私有 reader，未移动模块边界，故省略不改写 `L_D` 的既有读数。

## Touches
- `plugin/scripts/proposal-convergence.ts`
- `tasks/gap-routine-semantic-dedup-scan-proposal-convergence-record-readers.md`
