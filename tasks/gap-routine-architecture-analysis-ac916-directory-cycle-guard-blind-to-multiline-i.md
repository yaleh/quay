---
id: gap-routine-architecture-analysis-ac916-directory-cycle-guard-blind-to-multiline-i
title: 'architecture-analysis: Both the standing guard and its AC-916 criterion
  apply the same `^`-anchored regex one line at a time (test:103-104 `for (const
  line of fs.readFileSync(f,"ut'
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
Both the standing guard and its AC-916 criterion apply the same `^`-anchored regex one line at a time (test:103-104 `for (const line of fs.readFileSync(f,"utf8").split("\n")) { const m = line.match(IMPORT_RE)`; goal:15-16 identical), so a multi-line `import {\n ... \n} from "x"` is invisible. Measured on the live tree: 361 cross-directory import statements are seen and 30 are not (7.7%), and BOTH cycle-closing edges are in the blind 30 — mcp-handlers.ts:44 `} from "./report/report-service.ts"` and report-service.ts:45 `} from "../cli/semantic-warmup.ts"`. Result: `node --test packages/quay/test/directory-cycle.test.mjs` passes 7/7 including 'arm 1 — the real packages/quay/src has ZERO directory cycles (AC-916)' while the live graph carries an 11-node SCC — a false green of the exact shape 硬规则 3b forbids (the 0-edge instrument arm cannot fire, because 361 edges are still parsed).

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1797679467587` · ts `2026-12-19T11:24:27.587Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|ac916-directory-cycle-guard-blind-to-multiline-imports`
- 观测符号：`IMPORT_RE`
- 涉及文件：
- `packages/quay/test/directory-cycle.test.mjs:103`
- `packages/quay/test/directory-cycle.test.mjs:62`
- `goals/AC-916-packages-quay-src-下目录级依赖环为-0-当前-1-个-observation-serve.md:15`
- kind：`instrument-blind-spot`
- verdict：`confirmed`

## Requested action
Parse import statements over the whole file body (or join a line starting with `}` / ending without a specifier onto its opener) in both directory-cycle.test.mjs and the AC-916 criterion, and add an adversarial arm: a synthetic multi-line import that closes a two-directory cycle MUST be reported (the current arms 2/2b/2c only pin single-line imports and .mjs).

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|ac916-directory-cycle-guard-blind-to-multiline-imports` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-19T11:24:27.587Z

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `ac916-directory-cycle-guard-blind-to-multiline-imports`（routine `architecture-analysis`，runId `architecture-analysis-1797679467587`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Evidence

### 复核（同一口径，改动前 / 后）
- live tree，**旧逐行正则**（`directory-cycle.test.mjs:62` 的 `IMPORT_RE`，原 criterion 逐字同一式）：`edges=401, sccs=[]` —— 这就是 false green。
- live tree，**新按语句解析**（`extractImports` + 判据同形式集）：`edges=454, sccs=[[".","cli","fan-in","report","serve","serve/docs","serve/feat","serve/io","serve/pages","serve/store","serve/view"]]`。
- 盲区正是两条闭环边：`mcp-handlers.ts:33` 的 `import { … } from "./report/report-service.ts"`（specifier 在第 44 行）与 `report-service.ts:38` 的 `import { … } from "../cli/semantic-warmup.ts"`（specifier 在第 45 行）。statement 起点行没有引号 ⇒ 逐行正则看不见。
- 口径一致性：新判据与 guard 在 live tree 上的目录对集合**逐条相等**（209 = 209，only-crit=0，only-test=0）。

### 负控制（新臂能取假）
- arm 2d fixture（alpha/beta 互相跨行 brace import）：新解析 `edges=2, sccs=[["alpha","beta"]]`；旧逐行正则 `edges=0, sccs=[]`（连边都读不到 ⇒ 仪器故障，而不是 0 环）。
- 判据三态（同一条 criterion 跑三种 fixture）：clean `exit 0`（`OK: 0 directory cycles … edges=1`）；跨行闭环 `exit 1`（`CAUSE=directory cycle(s) … [["alpha","beta"]]`）；空树 `exit 2`（`CAUSE=instrument-failure: 0 cross-directory import edges parsed …`）。
- guard 全绿：`node --experimental-strip-types --test packages/quay/test/directory-cycle.test.mjs` → `tests 11 / pass 11 / fail 0`（arm 1, 1b, 1c, 2, 2b, 2c, 2d, 2e, 3, comment, 4）。

### 处置结论（可核）
- **两个载体都修了**：`packages/quay/test/directory-cycle.test.mjs` 的解析改为 `extractImports`（按语句位置、含跨行 brace 形式、副作用与动态 import），保留判据的「行首 / 相对路径」口径；`goals/AC-916-…md` 的 criterion 就地内联同一形式集，并补齐 `.mts/.mjs` 的 walk（mjs finding 此前只修了 test 侧，判据仍是 `/\.ts$/`）。
- **新增对抗臂**：arm 2d（跨行 import 闭环必须报）、arm 2e（跨行非 import 块不算边）、arm 1c（在**真实树**上枚举跨行语句边，不是 fixture）、arm 4（guard 与判据判同一棵树：`exit 0 ⇔ sccs 为空`，经产品自己的 frontmatter parser 读判据）。
- ⛔ 本任务**未**修那个真实目录环：它由同一 probe round 立案的 `gap-routine-architecture-analysis-directory-cycle-src-root-report-cli-11-dirs`（ready）处置。因此 arm 1 是 **shrink-only 棘轮**：已知 11 目录 SCC 作为显式已知集被 pin 住，任何**新的**环仍红；判据本身仍断言 0 个环，现在读 1 并 exit 1（正确读数，⛔ 不改写成通过）。

- L_G directory-cycle (AC-916 guard↔criterion parity): cycles=1, sccDirs=11, crossDirEdges=454, distinctDirPairs=209, testArms=11

## Touches
- `packages/quay/test/directory-cycle.test.mjs`
- `goals/AC-916-packages-quay-src-下目录级依赖环为-0-当前-1-个-observation-serve.md`
- `tasks/gap-routine-architecture-analysis-ac916-directory-cycle-guard-blind-to-multiline-i.md`