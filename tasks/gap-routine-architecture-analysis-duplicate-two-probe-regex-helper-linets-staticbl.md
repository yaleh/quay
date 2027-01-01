---
id: gap-routine-architecture-analysis-duplicate-two-probe-regex-helper-linets-staticbl
title: "architecture-analysis: both bodies are `const m = /re/.exec(line); if
  (m) return m[1];` twice then `return null` — a Type-2 structural clone
  (identifiers and regex literals normali"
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
both bodies are `const m = /re/.exec(line); if (m) return m[1];` twice then `return null` — a Type-2 structural clone (identifiers and regex literals normalized) whose only per-site content is the two regexes

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798815247515` · ts `2027-01-01T14:54:07.515Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact`
- 观测符号：`lineTs`、`staticBlockNamedArtifact`
- 涉及文件：
- `plugin/scripts/oom-classify.ts:116`
- `plugin/scripts/worker-retry-exemption.ts:143`
- kind：`duplication`
- verdict：`confirmed by two independent instruments (archguard duplicate group hash ecc7ffbd7e, 56 tokens, 2 members, 7 savable lines; a normalized-body scan of 286 packages .ts + 404 plugin/scripts .ts found the identical shape `PROBE(src); PROBE(src); return null` and N=2 repo-wide)`

## Requested action
extract one helper (e.g. `firstCaptured(line, [re1, re2])`) next to the other line-probe helpers in plugin/scripts, keeping each call site's regex literals; a scoped duplicate re-run of scope 4747cc54 must report 0 groups

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2027-01-01T14:54:07.515Z

## Disposition（处置结论，可核）

**修掉了。** 新模块 `plugin/scripts/line-probe-lib.ts` 提供 `firstCaptured(line, patterns)`：按序试每个正则、返回
首个命中者的第 1 捕获组，全不中返回 `null`。两个载体各自改为**只保留自己的正则字面量**再调用它：

- `plugin/scripts/oom-classify.ts` — `lineTs`：ISO 戳 → `short` 戳，两条正则留在调用点
- `plugin/scripts/worker-retry-exemption.ts` — `staticBlockNamedArtifact`：`(dimension)` 破折号形态 → `VIOLATION:` 形态，两条正则留在调用点

重复的是**控制流**，不是领域规则（两处正则集确实不同），故归并为一条控制流、保留各自的模式表。

⛔ **刻意不并入**：同族的**单探针**形态 —— `oom-classify.ts` 的 `field()`（`if (!m) return null; return m[1] === "" ? "" : m[1];`，
区分 `""` 与 `null`）与 `codebuddy-plugin-channel.ts` 的 `head`。单探针没有「顺序」可言，折进去就是行为改变。
该边界由测试的负控制 B 钉住（谓词必须**不**命中 `field`）。

**防复发（产物，不是「已注意到」）**：`plugin/test/line-probe-lib.test.mjs` 的 positional 守卫按注释掩码后的
指纹枚举 `plugin/scripts` 顶层 + `packages/*/src`，断言「两连续探针 + `return null`」的载体集合**为空**；
并带 1 个正控制（必须在改前体上命中）+ 3 个负控制（注释提及 / 单探针兄弟 `field` / 中间被别的逻辑隔开的两个探针）。
⇒ 例程下一轮不可能再以同一 concept_key 报同一对，除非有人重新内联该体。

**读数（同工具同参数，before/after）**：

- before — archguard `detect_duplicates` scope `4747cc54`（主检出 `plugin/scripts`，405 files / 12470 functions，`minStatements=6 minTokens=50 includeTests=false`）：`totalGroups=1`，唯一一组即 `hash=ecc7ffbd7ed7df81`，成员 `oom-classify.ts:116-122 lineTs` + `worker-retry-exemption.ts:143-149 staticBlockNamedArtifact`。
- after — 同一 detector、同一套参数，作用在本任务工作树的同一 sources（scope `66e2fce5`，406 files / 12471 functions，+1 文件 +1 函数 = 新增的 `line-probe-lib.ts`/`firstCaptured`）：`totalGroups=0`，`groups: []`。

（scope key 由 sources **绝对路径**派生，工作树路径不同 ⇒ key 不同；两次的 sources 集合与检测参数逐项相同，
差别只有本 diff。故读数按「同 sources/同参数的两棵树」对照，不冒充「同一 key 重跑」。）

**验证**：`scripts/test.sh --for-task gap-...-drop-...` 绿（350 tests / 350 pass / 0 fail）；`worker-driver.ts --verify-run`
返回 `exitCode=0, classification=green, baselineAvailable=true, mustFix=[]`。

## Acceptance Criteria
- [x] `.quay/routine-findings.jsonl` 中 finding `duplicate-two-probe-regex-helper-lineTs-staticBlockNamedArtifact`（routine `architecture-analysis`，runId `architecture-analysis-1798815247515`）所描述的问题被复核并处置 — 复核=`## Disposition` 的 before/after archguard 读数；处置=提取 `firstCaptured` 并让两载体改为调用它（commit `b438ec65`）
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 — 修掉了：after 读数 `totalGroups=0`，且 positional 守卫的载体集合为空（带正/负控制）

## Definition of Done
- [x] 上面的判据实跑通过 — `test.sh --for-task` 350/350 pass exit 0；`--verify-run` classification=green
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 — 修复由派发链（per-task worker）执行；例程只产出 finding 与立案

## ADR-007 dark axis

本任务**新增了一个模块文件与两条 import 边**（`oom-classify.ts` → `line-probe-lib.ts`、
`worker-retry-exemption.ts` → `line-probe-lib.ts`），所以 L_D 不是「无增量」而是本 diff 的直接被测对象。
读数取自**本工作树自己的真实 archguard 产物**（`archguard_analyze` 经 MCP 真实执行，scope `66e2fce5`，
`generatedAt=2027-01-01T15:04:42.820Z`，晚于最后一次源码提交 `b438ec65`）：

- L_D archguard `detect_duplicates`: duplicateGroups=0, scannedFiles=406, scannedFunctions=12471 —— 同一 detector 同一套参数（minStatements=6, minTokens=50, includeTests=false）在 develop 侧的 scope `4747cc54` 读数是 duplicateGroups=1 (hash ecc7ffbd7ed7df81, tokenCount=56, members=lineTs + staticBlockNamedArtifact)
- L_D archguard `detect_cycles` (class 粒度, scope 66e2fce5): cycles=0 —— 本 diff 新造的两条边没有成环；scoped gate 的 `import-graph-check` 同轮 PASS（valueSccs 棘轮基线 = 0）

## Touches
- `plugin/scripts/oom-classify.ts`
- `plugin/scripts/worker-retry-exemption.ts`
- `plugin/scripts/line-probe-lib.ts`
- `plugin/test/line-probe-lib.test.mjs`
- `plugin/scripts/capability-catalog-declarations.json`
- `tasks/gap-routine-architecture-analysis-duplicate-two-probe-regex-helper-linets-staticbl.md`
