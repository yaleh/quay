---
id: gap-routine-semantic-dedup-scan-as-string-array
title: "semantic-dedup-scan: Both bodies are identical (Array.isArray guard then
  map(String).filter(Boolean)), and task-schema.ts already imports sibling
  helpers from frontmatter.ts, so th"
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
Both bodies are identical (Array.isArray guard then map(String).filter(Boolean)), and task-schema.ts already imports sibling helpers from frontmatter.ts, so the private copy re-declares an existing export.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798112340226` · ts `2026-12-24T11:39:00.226Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|as-string-array`
- 观测符号：`asStringArray`
- 涉及文件：
- `plugin/scripts/task-schema.ts:123`
- `packages/quay/src/kernel/frontmatter.ts:84`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
merge

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|as-string-array` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-24T11:39:00.226Z

## Resolution
（下面是实际处置，不是计划）

- **修掉**（不是「已注意到」）：两份字节同体合并成一份 —— 唯一定义为 `packages/quay/src/kernel/frontmatter.ts` 的 `export function asStringArray`；`plugin/scripts/task-schema.ts` 从**同一 kernel 叶子** `import` 并 `export`（与 `parseFrontmatterCompletely` / `frontmatterDependsOn` / `escapeRegExp` 同款归并），私有副本已删。代码 commit `4c3036fcd`，分支 `task/gap-routine-semantic-dedup-scan-as-string-array`。
- **行为不变有读数**：8 个输入（`undefined` / `null` / 标量 / `[]` / `[1,2]` / `["a","",null,0,false,"b"]` / `[0]` / `["  ","id"]`）两侧归一化结果逐条一致，且 `taskSchema.asStringArray === frontmatter.asStringArray`（同一个函数对象，不只是同体）。
- **复发预测的取证边界**：`concept_recurs_after_merge` 只能在落地后的下一次 `semantic-dedup-scan` 轮读取；截至处置时 `.quay/routine-findings.jsonl` 中该 `concept_key` 只有 1 条 finding 记录（ts `2026-12-24T11:39:00.226Z`）。本轮**不宣称**已复发 / 未复发。
- **5b 同族复核**：全仓 grep `map((x) => String(x))` 仅剩本定义 + 三个**契约不同**的近邻（`plugin/scripts/meta-goal-outcome-disposition.ts` 的 null 三态 `strList`、`plugin/scripts/workflow-runner-self-hosted-check.ts` 的 `runnerLabels`、`packages/quay/src/goal-merge.ts` 的内联 `unmetAcs`），均非「guard + map(String) + filter(Boolean)」同体，不属同一 concept，不并入。

## Verification

- finding 复现：处置前 `plugin/scripts/task-schema.ts:123` 与 `packages/quay/src/kernel/frontmatter.ts:84` 的函数体逐字节相同（`if (!Array.isArray(v)) return []; return v.map((x) => String(x)).filter(Boolean);`）。
- `registry-bare-filename-scan.ts --check --root <worktree>` → exit 0（PASS）。
- `anti-drift-touches-check.ts --task … --merge-target develop` → exit 0（2 actual file(s)，全在 `## Touches` 内）。
- scoped gate `bash scripts/test.sh --for-task gap-routine-semantic-dedup-scan-as-string-array --allow-thin` → exit 0（`pass 105` / `fail 0`；thin warning 已按 `--allow-thin` 接受）。
- 该轴仍暗,理由:本任务只把一份已存在的 kernel 导出变成唯一家并删掉字节同体副本，task-schema.ts 早已 import 同一 kernel 叶子、本次未新增任何模块或包依赖边，L_D/L_G 无新读数可测。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `as-string-array`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798112340226`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/task-schema.ts`
- `packages/quay/src/kernel/frontmatter.ts`
- `tasks/gap-routine-semantic-dedup-scan-as-string-array.md`