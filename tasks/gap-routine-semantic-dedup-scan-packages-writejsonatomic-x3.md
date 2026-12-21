---
id: gap-routine-semantic-dedup-scan-packages-writejsonatomic-x3
title: "semantic-dedup-scan: The kernel file declares itself 'the ONE atomic
  write', yet both in-package siblings re-implement the tmp-in-same-dir +
  renameSync idiom with slightly differen"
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
The kernel file declares itself 'the ONE atomic write', yet both in-package siblings re-implement the tmp-in-same-dir + renameSync idiom with slightly different suffix/cleanup semantics, and both are in packages/quay so the kernel is already importable.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1797853071560` · ts `2026-12-21T11:37:51.560Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|packages-writejsonatomic-x3`
- 观测符号：`writeJsonAtomic`
- 涉及文件：
- `packages/quay/src/kernel/write-json-atomic.ts:57`
- `packages/quay/src/core/semantic-warmup-carriers.ts:194`
- `packages/quay/src/semantic/semantic-store.ts:216`
- kind：`divergent-implementation`
- verdict：`real-duplication`

## Requested action
merge both siblings onto kernel/write-json-atomic.ts

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|packages-writejsonatomic-x3` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-21T11:37:51.560Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `packages-writejsonatomic-x3`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1797853071560`）所描述的问题被复核并处置
  - 复核（按位置，不按关键词 —— 硬规则 2）：在 develop 上 `grep -rn 'renameSync' --include=*.ts packages/quay/src/` 命中的是**活的实现**，不是注释提及；两个兄弟各自序列化自己的 `JSON.stringify(value, null, 2) + "\n"` 再 `renameSync`，且 kernel 就在同包内（`../kernel/write-json-atomic.ts`，无层间越界）。
  - 处置：两个兄弟 + 同包第三个同形实现（`semantic/task-semantic-service.ts` 的 `writeBacklog`，硬规则 5b —— 被报出来的那个不是唯一适用点）全部改为**委托** kernel 的 `writeJsonAtomic`；`core/semantic-warmup-carriers.ts` 以 import + re-export 保留原导入面（`cli/semantic-warmup.ts` 的 `export *` 不变）。
  - 语义合并取**更严**的一侧：kernel 现在在写/rename 失败时 best-effort `unlinkSync` 临时文件后重新抛出（原 `semantic-store.ts` 私有副本独有），suffix 统一为 `randomBytes(4)`（原 carriers 用的 `Math.random()` 副本消失）。
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案
  - 静态 pin（不是口头结论）：`plugin/test/writestate-single-implementation.test.mjs` 的 `WRITERS` 表新增三个文件，断言 `delegates=true` 且 `renameSync` 计数 / 裸 `writeFileSync(JSON.stringify)` 计数都为 0。实跑 `node --test plugin/test/writestate-single-implementation.test.mjs` ⇒ 3/3 pass。
  - 负控制（硬规则 4：读数必须能取假）：同一谓词对 `git show develop:<同一路径>` 的三个 blob 读得 `inlineAtomic=1 / plainJsonWrite=1`（`task-semantic-service.ts` 另 `delegates=false`），修复后三者全为 `0` 且 `delegates=true` ⇒ 新增条目不是空转。
  - 余量（硬规则 5b 普查）：修复后 `packages/quay/src` 只剩两处非 kernel 的 `renameSync` —— `init/atomic-write.ts:22`（写**纯文本**，值序列化器表达不了）与 `init/provider-maintenance.ts:379`（rename 的是**目录**）；二者故意不在本原则内，理由写在 kernel 头注释与测试表里。

## DoD
- [x] 上面的判据实跑通过
  - typecheck：`npx tsc --noEmit -p packages/quay/tsconfig.json` ⇒ exit 0。
  - scoped gate：`bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-packages-writejsonatomic-x3 --allow-thin` ⇒ 75/75 pass，exit 0。
  - 相关测试：`quay-semantic-store-replay` / `semantic-warmup-lifecycle` / `task-semantic-routine-checkpoint` / `writestate-single-implementation` ⇒ 22/22 pass。
  - import-graph 读数（scoped gate 内实跑）：valueSccs=0 typeSccs=0 reverseEdges=0 kernelChecked=true kernelViolations=0。
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑
  - 本轮的实现、构建、typecheck 与 scoped gate 全部由 worker 派发链执行；例程只产出 finding，未代跑修复。
- L_G 该轴仍暗,理由:本任务是把三段重复实现并回 kernel 的 writeJsonAtomic（净删 2 个私有实现、不新增模块、不新增依赖边），L_D/L_G 结构面未变

## Touches
- `packages/quay/src/kernel/write-json-atomic.ts`
- `packages/quay/src/core/semantic-warmup-carriers.ts`
- `packages/quay/src/semantic/semantic-store.ts`
- `packages/quay/src/semantic/task-semantic-service.ts`
- `plugin/test/writestate-single-implementation.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-packages-writejsonatomic-x3.md`
