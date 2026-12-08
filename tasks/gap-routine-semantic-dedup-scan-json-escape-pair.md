---
id: gap-routine-semantic-dedup-scan-json-escape-pair
title: "semantic-dedup-scan: Both private helpers are the identical
  backslash-then-quote escape for hand-built JSONL trace lines, with no
  shipping-surface reason and no prior task covering"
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
Both private helpers are the identical backslash-then-quote escape for hand-built JSONL trace lines, with no shipping-surface reason and no prior task covering the pair.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1796740856889` · ts `2026-12-08T14:40:56.889Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- 观测符号：`jsonEscape`
- 涉及文件：
- `plugin/scripts/release-branch-janitor.ts:612`
- `plugin/scripts/release-reading-sandbox.ts:108`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `<none>` 不再以同一 subject 复发（同 concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-08T14:40:56.889Z

## Disposition
**已修掉**（extract；由派发链执行，⛔ 非例程代跑）。

- 单一实现点：`packages/quay/src/kernel/json-escape.ts` —— kernel leaf，**imports NOTHING**（import-graph-check 第四规则 vacuously 满足）。
- 两处私有副本已删除并改为 import：
  - `plugin/scripts/release-branch-janitor.ts`（原 `:612`）
  - `plugin/scripts/release-reading-sandbox.ts`（原 `:108`）
- 结构护栏（退化即红）：`packages/quay/test/kernel-json-escape.test.mjs`
  - ① 该 escape **body 在生产面恰好只出现在 1 个文件**（kernel leaf），两个 former copy 不再命中；
  - ② 两个 former copy 不再声明本地 `function jsonEscape`，且都必须 import 该 leaf（不让「删掉调用点」冒充收敛）；
  - ③ 行为：`\` 与 `"` 各自转义、顺序（先 `\` 后 `"`）、纯文本 no-op、含两者的一条手拼行 `JSON.parse` 往返成功；
  - ④ 负控制：不转义的同一条行**确实解析失败**，且 needle 在 kernel leaf 中真实存在（防幽灵字符串）。
- 硬规则 5b：按同一谓词全仓重扫（`plugin/**` + `packages/*/src/**`，排除 test/fixtures/dist/archive/node_modules），逐字节命中恰为上述两个文件 —— 修的就是全部，无漏掉的兄弟副本。
- 边界（诚实记录）：本 primitive 只转义 `\` 与 `"`，**不**转义控制字符（`\n`/`\t`/U+0000..U+001F）。两个调用点传入的都是 branch name / sha / 固定 token / ISO 时间戳（git 禁止 ref 名含控制字符），当前足够；未来需要通用编码的调用点应改用 `JSON.stringify`，⛔ 不加宽本 primitive（加宽会改变既有两行 trace 的字节）。

## ADR-007 dark-axis reading
- L_D import-graph-check: valueSccs=0, typeSccs=0, reverseEdges=0, kernelViolations=0

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `json-escape-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1796740856889`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/release-branch-janitor.ts`
- `plugin/scripts/release-reading-sandbox.ts`
- `packages/quay/src/kernel/json-escape.ts`
- `packages/quay/test/kernel-json-escape.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-json-escape-pair.md`