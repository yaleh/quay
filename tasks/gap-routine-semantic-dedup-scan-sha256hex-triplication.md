---
id: gap-routine-semantic-dedup-scan-sha256hex-triplication
title: "semantic-dedup-scan: Three token-identical
  createHash('sha256').update(text,'utf8').digest('hex') one-liners (one
  exported, two private) in a package that has no kernel hash leaf, "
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
Three token-identical createHash('sha256').update(text,'utf8').digest('hex') one-liners (one exported, two private) in a package that has no kernel hash leaf, while rough grep still shows about 16 raw createHash('sha256') sites.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798198775097` · ts `2026-12-25T11:39:35.097Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|sha256hex-triplication`
- 观测符号：`sha256Hex`
- 涉及文件：
- `packages/quay/src/report/report-snapshot.ts:91`
- `packages/quay/src/semantic/semantic-fingerprint.ts:55`
- `packages/quay/src/semantic/semantic-store.ts:53`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract packages/quay/src/kernel/sha256.ts

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|sha256hex-triplication` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-25T11:39:35.097Z

## Disposition
**已修掉**（extract → `packages/quay/src/kernel/sha256.ts`；由派发链执行，⛔ 非例程代跑）。

- 单一实现点：`packages/quay/src/kernel/sha256.ts` —— kernel leaf，**只 import `node:crypto`**（import-graph-check 第四规则：kernel 文件不得 import 仓内模块 ⇒ 永不参与 value/type cycle，且两层都能到达它）。
- 三份副本已删除并改为 import：
  - `packages/quay/src/report/report-snapshot.ts`（原**导出** `sha256Hex`）—— 仍 `export { sha256Hex }` 再导出，`report-run-store.ts` / `report-preview.ts` 的绑定不动（搬一个公开名不是 dedup 修复的一部分）；
  - `packages/quay/src/semantic/semantic-fingerprint.ts`（原 private）；
  - `packages/quay/src/semantic/semantic-store.ts`（原 private）。
  - 三处随之删掉的还有各自已无用途的 `import { createHash } from "node:crypto"`。
- 结构护栏（退化即红）：`packages/quay/test/kernel-sha256.test.mjs`
  - ① 该 one-liner body 在 `packages/*/src` 生产面**恰好只出现在 1 个文件**（kernel leaf —— 它提到该串两次：注释 + 实现，按【文件】计数）；三个 former copy 不再命中；
  - ② 三个 former copy 不得再声明 `sha256Hex`（`function` / `const` 两种写法都查）、不得 import `node:crypto`，且都必须 import leaf（不让「删掉调用点」冒充收敛）；`report-snapshot.ts` 仍须 `export { sha256Hex }`；
  - ③ 行为用 **FIPS 180-4 外部向量**（`""` / `"abc"`）+ 一条只有按 UTF-8 才成立的向量（非自证：不是用同一个原语重算一遍）；
  - ④ 负控制：needle 在 leaf 中真实存在（否则 ① 在搜一个不存在的串）；同一非 ASCII 文本按 latin1 摘要**不同**（故 UTF-8 那条可假）；遍历到真实树 `>100` 文件（否则「0 重复」是仪器故障，非「查过且干净」）。
  - **本轮实测变异（可假性）**：把一份本地副本加回 `semantic-store.ts` ⇒ ① 与 ② 变红；恢复后 5/5 绿。
- 硬规则 5b 全仓重扫（同一谓词，修后实测）：
  - A) `packages/*/src` 下该 body：**3 文件 → 1**（kernel leaf）；
  - B) `packages/*/src` 仍余 `createHash("sha256")` **11 文件 / 15 处**，例如 `core/goal-request.ts:114`（带 `.slice(0,16)`）、`domain/task-status-events.ts:263`（多行）、`report/report-planner.ts:471`（无 `"utf8"` 实参）——**形状不同，不属本 concept 的簇**；leaf 现在是它们的可用落点，收敛它们属另一条 finding，不在本任务 Touches 内（⛔ 不在此处顺手扩面）；
  - C) **plugin 层**同 body 存在于 `plugin/scripts/suite-scheduler.ts:623`（`crypto.` 前缀）与 2 个 `plugin/test/**` fixture helper —— **本任务有意不收敛**：plugin 已有自己的 leaf（`plugin/scripts/sha256.ts` 的 `sha256OfString` / `sha256OfBuffer`），且 `packages/** → plugin/**` 是 import-graph-check 棘轮为 0 的反向边；该 pair 的收敛属那条 finding 的簇。
- 验证实测：`tsc --noEmit -p packages/quay` 通过；`quay-semantic-fingerprint` / `quay-semantic-store-replay` / `snapshot-store` 33/33 绿；`import-graph-check .` valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0；**scoped 门 `scripts/test.sh --for-task … --allow-thin` 在合并 develop 后的最终树上 exit 0，83/83 绿且其中逐条含本任务护栏的 5 条**；`--verify-run` 读数 `classification:"green", exitCode:0`。

## ADR-007 dark-axis reading
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `sha256hex-triplication`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798198775097`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/kernel/sha256.ts`
- `packages/quay/src/report/report-snapshot.ts`
- `packages/quay/src/semantic/semantic-fingerprint.ts`
- `packages/quay/src/semantic/semantic-store.ts`
- `packages/quay/test/kernel-sha256.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-sha256hex-triplication.md`
