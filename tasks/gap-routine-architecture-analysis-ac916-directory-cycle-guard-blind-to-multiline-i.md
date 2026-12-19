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
- [ ] `.quay/routine-findings.jsonl` 中 finding `ac916-directory-cycle-guard-blind-to-multiline-imports`（routine `architecture-analysis`，runId `architecture-analysis-1797679467587`）所描述的问题被复核并处置
- [ ] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [ ] 上面的判据实跑通过
- [ ] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/test/directory-cycle.test.mjs`
- `goals/AC-916-packages-quay-src-下目录级依赖环为-0-当前-1-个-observation-serve.md`
- `tasks/gap-routine-architecture-analysis-ac916-directory-cycle-guard-blind-to-multiline-i.md`