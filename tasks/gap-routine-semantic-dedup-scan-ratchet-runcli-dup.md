---
id: gap-routine-semantic-dedup-scan-ratchet-runcli-dup
title: "semantic-dedup-scan: Identical ratchet growth predicate,
  baseline/resolved formulas, write-ratchet precondition and JSON/text rows in
  two checkers, with a third drifted copy in thr"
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
Identical ratchet growth predicate, baseline/resolved formulas, write-ratchet precondition and JSON/text rows in two checkers, with a third drifted copy in threshold-scope-check.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `semantic-dedup-scan` · probe `semantic-dedup-scan` · runId `semantic-dedup-scan-1798285183206` · ts `2026-12-26T11:39:43.206Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`semantic-dedup-scan|ratchet-runcli-dup`
- 观测符号：`runCli`
- 涉及文件：
- `plugin/scripts/task-ac-carryover-check.ts:326`
- `plugin/scripts/task-contract-check.ts:553`
- `plugin/scripts/threshold-scope-check.ts:485`
- kind：`divergent-implementation`
- verdict：`real-duplication`

## Requested action
extract

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `semantic-dedup-scan|ratchet-runcli-dup` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-26T11:39:43.206Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `ratchet-runcli-dup`（routine `semantic-dedup-scan`，runId `semantic-dedup-scan-1798285183206`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `plugin/scripts/task-ac-carryover-check.ts`
- `plugin/scripts/task-contract-check.ts`
- `plugin/scripts/threshold-scope-check.ts`
- `plugin/scripts/ratchet-baseline.ts`
- `plugin/test/ratchet-baseline.test.mjs`
- `tasks/gap-routine-semantic-dedup-scan-ratchet-runcli-dup.md`

## Evidence

**复核（develop `c501faf2a` 的树，逐字核对 finding 点名的三处 `runCli`）**：重复成立，且是**另一簇**
（同 key 上一轮的 `task-check-flag-loops-duplicate` 只处置了 flag 解析）——

- `plugin/scripts/task-ac-carryover-check.ts:382-387`、`plugin/scripts/task-contract-check.ts:637-643`
  各自重算同一组 `firstBaseline` / `newOnes` / `resolved` / `growth` 四个公式；
- `plugin/scripts/threshold-scope-check.ts:486-489` 是**第三份且已漂移**：同一个表达式少了
  `!noBlock` 与 `!subset` 两个合取项（它没有这两个 flag），所以「三处看起来一样」正是漂移藏身处；
- 每处再各自重复 `--write-ratchet` 前置条件、`--json` 的 `ratchet:{baselineCount,currentCount,
  newViolations,resolved,growth}` 行、以及文本 `ratchet ceiling: … (a, b)` 渲染与两套标签。

**处置（修掉，非「已注意到」）**：机制收进 `plugin/scripts/ratchet-baseline.ts` —— 该模块已经同时是
ratchet reader / writer / shrink-only verdict 的唯一家（`readRatchetBaseline`、`writeRatchetBaseline`、
`judgeRatchet`、`checkBaselineShrinkOnly`），delta 属于同一机制。新增
`diffRatchetBaseline` / `ratchetWriteRequested` / `ratchetReportRow` / `formatRatchetTerm` /
`ratchetNewEntriesLabel` / `RATCHET_RESOLVED_LABEL`；三处调用点改为**调用**，各自只保留自己真正拥有的
东西（条目名词、自己有哪些抑制轴、报告行里自己的额外字段）。漂移的第三份以「options 默认 false」
原样保住旧谓词 —— 抽取不得顺手加宽它。

**观测等价（A/B：改动前 = 主检出 `c501faf2a` 的脚本副本，改动后 = 本任务 worktree 的脚本；两边跑同一 root）**：

- 真实仓库：三个 checker × {text, `--json`} 共 6 组输出 `cmp -s` 逐字节相同。
- 临时 fixture（threshold-scope-check，三个 arm）：
  - growth 臂 —— exit=1、`ratchet growth` 行相同；
  - resolved 臂 —— `resolved: 1 (CLAUDE.md: bogus-key: never-current)` 相同；
  - writer 拒绝臂 —— `current violations (148) exceed the ratchet ceiling (0) — …` 与 `growth:true`
    的失败 JSON 行相同。
- 临时 task store（两个 task-file checker）：`--no-block`、`--no-block --json`、subset 模式
  （单个 `<task-file>` 位置参数）三组输出相同；JSON 仅差 `at` 时间戳与临时根路径，归一化后 `cmp` 通过。

**测试（实跑）**：

- `node --experimental-strip-types plugin/test/ratchet-baseline.test.mjs` → **25/25 pass**；新增 5 条：
  四轴各自的抑制 arm、write 前置条件的四个合取项、五行 row 的键序、`label: N (a, b)` 渲染与两套标签、
  以及 positional 单定义臂（三处消费者 0 命中 **且** 共享家正控 ≥1，零计数因此不是「扫了个空」）。
- 三个 checker 自己的测试文件未改而全绿：`task-ac-carryover-check` 21（20 pass / 1 skip）、
  `task-contract-check` 69（68 / 1 skip）、`threshold-scope-check` 13/13 —— skip 为改动前既有。

**ADR-007 暗轴（L_D / L_G）**：本改动**不新增任何模块边**（三处调用点本就 import
`ratchet-baseline.ts`；该模块仍只 import `node:fs` / `node:path`），所以 L_D 读数应当不变，实跑确认不变：

- L_D import-graph-check: valueSccs=0 typeSccs=0 reverseEdges=0 edges=2592 files=801 (verdict.ok=true)

**本任务范围外（只记录，不改）**：`plugin/scripts/task-contract-check.ts` 里三条 grandfather 基线各自的
`baselineCount !== null && baseline.size > baselineCount` 天花板 staleness 探针，是**另一簇**近似重复
（`baselineCount`/`size` 比较，不是 `runCli` 的 ratchet delta / rows），concept_key 不同，未在本次收编。
