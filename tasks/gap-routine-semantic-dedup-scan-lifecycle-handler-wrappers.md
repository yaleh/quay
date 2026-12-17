---
id: gap-routine-semantic-dedup-scan-lifecycle-handler-wrappers
title: "semantic-dedup-scan: Four CLI handlers repeat the same parseVerbless ->
  missing-id guard -> withProvider -> resolveGateLogPath -> withGuardedErrors
  skeleton; only the delegated run"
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
Four CLI handlers repeat the same parseVerbless -> missing-id guard -> withProvider -> resolveGateLogPath -> withGuardedErrors skeleton; only the delegated run* (and pinAcceptanceEnv for complete/promote) differ.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797523841905` · ts `2026-12-17T16:10:41.905Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|lifecycle-handler-wrappers`
- 观测符号：`handleComplete`、`handlePromote`、`handleAdjudicate`、`handleRetreat`
- 涉及文件：
- `packages/quay/src/cli/lifecycle.ts:36`
- `packages/quay/src/cli/lifecycle.ts:65`
- `packages/quay/src/cli/lifecycle.ts:52`
- `packages/quay/src/cli/lifecycle.ts:82`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract a shared withLifecycleHandler factory, keeping pinAcceptanceEnv as an opt-in flag

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|lifecycle-handler-wrappers` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-17T16:10:41.905Z

## 复核与处置（evidence）

复核结论：**已修掉**（既不是「已有机制在管」，也不是「已注意到」）。修复 commit `ce1ed8c18`，仅在
`packages/quay/src/cli/lifecycle.ts`：把四个 handler 共用的
parseVerbless → missing-id guard → withProvider → resolveGateLogPath →（可选）pinAcceptanceEnv →
withGuardedErrors 骨架收进一个 `withLifecycleHandler(verb, run, { pinEnv })` 工厂；每个动词只留自己的
`run*` 尾巴。`pinAcceptanceEnv` 保持 **opt-in**（只有 complete / promote 传 `pinEnv: true`；
adjudicate / retreat 从不 pin——给它们加 pin 会是行为变更，不是重构）。

处置可核读数（同一文件；修复前 = develop `a0f776f0e`，修复后 = 本分支）：

- 骨架各层的出现次数（`grep -F -c`）：`parseVerbless(` 4→1、`missing required <task-id>` 4→1、
  `withProvider(` 4→1、`resolveGateLogPath(` 4→1、`withGuardedErrors(` 4→1、`pinAcceptanceEnv(` 2→1。
- 四个 export 仍在（`export const handleComplete|handleAdjudicate|handlePromote|handleRetreat = withLifecycleHandler(...)`），
  `packages/quay/bin/quay.ts` 的四条 dispatch 调用点未改。
- 行为不变：四个动词缺 id 时仍各自打印 `quay <verb>: missing required <task-id> argument` 且 exit 1（逐条实跑，四条均 exit=1）。
- 回归：`node --test packages/quay/test/lifecycle*.test.mjs packages/quay/test/acceptance-env.test.mjs`
  → 66 pass / 0 fail；`npx tsc --noEmit -p packages/quay` → 0 error；scoped 门
  `scripts/test.sh --for-task gap-routine-semantic-dedup-scan-lifecycle-handler-wrappers --allow-thin` → exit 0
  （worker-driver `--verify-run` 读数：classification=green、exitCode=0）。

暗轴（ADR-007）：

- L_D import-graph-check: files=721 edges=2259 valueSccs=0 typeSccs=0 reverseEdges=0
- L_G archguard-runner: directoryCycles=0 entitySccs=0 scopes=6 verdict=PASS

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `lifecycle-handler-wrappers`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797523841905`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/cli/lifecycle.ts`
- `tasks/gap-routine-semantic-dedup-scan-lifecycle-handler-wrappers.md`