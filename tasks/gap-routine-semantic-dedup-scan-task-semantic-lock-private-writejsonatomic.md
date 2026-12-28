---
id: gap-routine-semantic-dedup-scan-task-semantic-lock-private-writejsonatomic
title: "semantic-dedup-scan: the historical six-way writeState has converged to
  five callers of the kernel writer, but this one is still a private tmp+rename
  copy using Math.random instead"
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
the historical six-way writeState has converged to five callers of the kernel writer, but this one is still a private tmp+rename copy using Math.random instead of randomBytes, returns {ok,reason}, and is absent from the writestate pin test WRITERS table

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798458080879` · ts `2026-12-28T11:41:20.879Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|task-semantic-lock-private-writejsonatomic`
- 观测符号：`writeJsonAtomic`、`writeState`
- 涉及文件：
- `plugin/scripts/task-semantic-lock.ts:170`
- `packages/quay/src/kernel/write-json-atomic.ts:79`
- `plugin/scripts/runner-state-write.ts:61`
- `plugin/scripts/ci-runs-collect.ts:1264`
- `plugin/scripts/meta-driver.ts:2450`
- `plugin/scripts/driver-anchor.ts:1317`
- kind：`divergent-implementation`
- verdict：`divergent-implementation`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|task-semantic-lock-private-writejsonatomic` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T11:41:20.879Z

## 处置结论（已修掉，不是「已注意到」）
**复核**（逐条对改动前的代码，不转抄 finding）：① `task-semantic-lock.ts:171` 的 tmp suffix 确为
`Math.random().toString(36).slice(2, 10)`（kernel 是 `randomBytes(4).toString("hex")`）；② 该私有函数确以
`{ok, reason}` 返回而不抛（kernel 抛）；③ `plugin/test/writestate-single-implementation.test.mjs` 的
`WRITERS` 表里确无此文件。⇒ finding 描述属实（`divergent-implementation`），已修。

**改动**（提交 `b69cb1161`，分支 `task/gap-routine-semantic-dedup-scan-task-semantic-lock-private-writejsonatomic`）：
- `plugin/scripts/task-semantic-lock.ts` — 私有 `writeJsonAtomic` 删除，改 import kernel 的 `writeJsonAtomic`；
  `heartbeatSectionLock` 需要的 `{ok, reason}` 读数由 `tryWriteJsonAtomic` 保留，公开契约不变。
  ⛔ 两处 `openSync(file, "wx")` 创建**故意**不委托：O_EXCL 本身就是单飞原语，tmp+rename 会覆盖竞争者刚建好的锁。
- `plugin/scripts/task-semantic-manifest.ts` — **同一 family 的逐字节兄弟副本**（硬规则 5b：修的人只盯着被报出来的
  那一个，而缺陷是成簇的）：同 body、同 `Math.random` suffix，且写失败时把 tmp 文件留在盘上（kernel 会 unlink）。
  一并委托。只修 lock 会留下「表绿而概念仍分叉」的状态。
- `plugin/test/writestate-single-implementation.test.mjs` — 两个文件进 `WRITERS` 表；lock 需要
  `renameAllowance:1`（它的 reclaim 是 rename-based CAS，不是 tmp+rename 原子写）与**新增维度**
  `plainJsonAllowance:2`（创建用的是 `open(…, "wx")` 独占写，不是该读数要抓的 O_TRUNC 形态）；其余条目两项默认 0。

**读数**（同一谓词；引用计数前先打印命中内容）：

- 改动前 lock `{delegates:true, inlineAtomic:2, plainJsonWrite:3}`、manifest `{delegates:false, inlineAtomic:1, plainJsonWrite:1}` ⇒ 对新表**皆红**；
- 改动后 lock `{delegates:true, inlineAtomic:1, plainJsonWrite:2}`、manifest `{delegates:true, inlineAtomic:0, plainJsonWrite:0}` ⇒ **皆绿**。
- ⚠️ 改动前 lock 的 `delegates:true` 只是私有函数**自己就叫** `writeJsonAtomic` 的关键词命中——真正抓住它的是两个
  计数读数（这一点已写进 pin 测试注释，防止后人把 `delegates` 当成足够的判据）。

**实跑**：`plugin/test/writestate-single-implementation.test.mjs` 3/3 绿（含正向/负向对照），
`plugin/test/task-semantic-routine-locks.test.mjs` 9/9 绿（L1–L8 + 进程身份读数），
`plugin/test/task-semantic-routine-checkpoint.test.mjs` 4/4 绿，`plugin/test/import-graph-check.test.mjs` 35/35 绿。

## ADR-007 暗轴
- L_D import-graph-check --json: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0, gateLayerViolations=0 (evaluated=true, files=823, edges=2710)
  - 对照读数（改动前 tree，主检出 HEAD）：files=823, edges=2708 ⇒ 本改动只新增 2 条 plugin→kernel 前向边，零新环、零新反向边。
- L_G 该轴仍暗,理由:本轮未跑 archguard 的 god-package 读数；本改动不新增包、不改包级依赖面（新增两条边都在既有单包 plugin/scripts 内部且指向 kernel 叶），该轴不可能因本次改动变化

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `task-semantic-lock-private-writejsonatomic`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798458080879`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/task-semantic-lock.ts`
- `plugin/scripts/task-semantic-manifest.ts`
- `plugin/test/writestate-single-implementation.test.mjs`
- `packages/quay/src/kernel/write-json-atomic.ts`
- `plugin/scripts/runner-state-write.ts`
- `plugin/scripts/ci-runs-collect.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/scripts/driver-anchor.ts`
- `tasks/gap-routine-semantic-dedup-scan-task-semantic-lock-private-writejsonatomic.md`