---
id: gap-routine-semantic-dedup-scan-dirnames-pair
title: "semantic-dedup-scan: Byte-identical readdirSync-withFileTypes / filter
  isDirectory-or-isSymbolicLink / map name / sort / catch-[] body differing only
  in the parameter name; both fi"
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
Byte-identical readdirSync-withFileTypes / filter isDirectory-or-symbolicLink / map name / sort / catch-[] body differing only in the parameter name; both files already import fs-walk.ts, which has no directory-name lister.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798025933549` · ts `2026-12-23T11:38:53.549Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|dirnames-pair`
- 观测符号：`dirNames`
- 涉及文件：
- `plugin/scripts/host-doctor.ts:145`
- `plugin/scripts/host-parity-check.ts:79`
- kind：`byte-identical-body`
- verdict：`real-duplication`

## Requested action
extract dirNames into fs-walk.ts and import it in both

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|dirnames-pair` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-23T11:38:53.549Z

## 复核与处置（执行轮，2026-12-23）

**finding 前提复核**（⛔ 不照抄）：`grep -n "fs-walk" host-doctor.ts host-parity-check.ts` = **0 命中** ——
「both files already import fs-walk.ts」**不成立**；两个私有 `dirNames` 体本身逐字相同（仅形参名 `dir` / `p`）
这一 half 成立。⇒ 动作是「提取 + 新增两处 import」，不是「把已有 import 用起来」。

**处置：修掉**（不是「已有机制在管」）。

- `plugin/scripts/fs-walk.ts` 新增 `listDirNames`。保留三条 load-bearing 属性：①`isDirectory() || isSymbolicLink()`
  （符号链接的 skill 目录算数，且 symlink-to-file 也一样 —— 原体如此）；②非递归（只列直属子项）；③排序 +
  读不到目录返回 `[]`（host-doctor 用 `length === 0` 判 not-evaluated，所以这个空值是**通道**不是吞错）。
  同时记录了它为什么**不是** `walkFiles` 的薄调用（`walkFiles` 没有任何选项能表达「链接也算目录」）。
- 两个调用方改为 `import { listDirNames } from './fs-walk.ts'`，私有副本删除。
- `plugin/test/fs-walk.test.mjs` 钉住三条属性 + 硬规则 4 推論三 的 definer 计数（只有 fs-walk.ts 定义；
  两个调用方必须 import 且不得再长出副本 —— 旧体的 `e.isDirectory() || e.isSymbolicLink()` 指纹为判据）。

**硬规则 5b 同载体清扫**：`grep -rn` 该 filter 形状在 `plugin/scripts` 命中 **4 处** —— 本任务迁移的 2 处，
加 `codebuddy-plugin-package.ts:235`（读失败返回 `null`，排序）与 `:479`（读失败返回 `[]`，**不排序**）。
后两处**有意留在此轮之外**，理由写进了 `listDirNames` 的 docblock：并进来需要该函数携带「失败值」与「顺序」
两个开关（当前迁移的两个调用方都不需要），而它们的 `null`-vs-`[]` 差异本身就是 硬规则 3b 的 not-evaluated 通道，
不能靠共享默认值抹掉。

**读数（Hard-check，非自证）**

- 差分控制（硬规则 4 推論四）：`host-doctor.ts --json --workspace <本仓>` 旧体 vs 新体 **输出逐字相同**，
  exit 1 相同；`host-parity-check.ts --json --root <本仓>` 输出相同（仅 Node warning 里的脚本路径不同），
  exit 0 相同。
- `node --test plugin/test/fs-walk.test.mjs` → 27 pass / 0 fail（含 3 条新增 `listDirNames` 判据）。
- `node --test plugin/test/host-doctor.test.mjs plugin/test/host-parity-check.test.mjs` → 51 pass / 0 fail。
- scoped 门（`--verify-run`，逐字同 fan-in 的那条）：exitCode=0，classification=green，mustFix=[]。
- `registry-bare-filename-scan.ts --check` → exit 0 PASS（dead-set 无新增）。

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 retiredShimHits=0 gateLayerViolations=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .`，exit 0 PASS）
- L_G 该轴仍暗,理由:本任务只把两个 checker 的私有 lister 收进既有 fs-walk.ts 模块并新增一个测试载体，未改 packages/ 依赖边、并发或资源行为，本轮未跑 archguard 的 L_G 仪器（L_D 轴读数见上一行）。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `dirnames-pair`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798025933549`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/host-doctor.ts`
- `plugin/scripts/host-parity-check.ts`
- `plugin/scripts/fs-walk.ts`
- `plugin/test/fs-walk.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-dirnames-pair.md`