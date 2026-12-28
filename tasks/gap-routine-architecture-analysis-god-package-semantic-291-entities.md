---
id: gap-routine-architecture-analysis-god-package-semantic-291-entities
title: "architecture-analysis: packages/quay/src/semantic is the only
  size-qualified package with no prior god-package task: 291 entities across 13
  files (5.8x the 50-entity floor), 12,283"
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
packages/quay/src/semantic is the only size-qualified package with no prior god-package task: 291 entities across 13 files (5.8x the 50-entity floor), 12,283 lines, fanOut 559, seven files over 1,000 lines (graph-store 2109, graph-projection 1497, theme-identity 1433, history-query 1338, claim-residual 1246, graph-contract 1217, task-semantic-service 1108), and 21 commits touching it in the last 7 days (PEC-002..008); measured on explicit scope 26b300e9, generatedAt 2026-12-28T12:16:13Z, scopeInfo.staleness=fresh, staleScope=false.

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798460151901` · ts `2026-12-28T12:15:51.901Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-291-entities`
- 观测符号：`createGraphStore`、`describeGraphProjection`、`createThemeIdentityLedger`、`buildSnapshotIndex`、`buildClaimEdge`、`assessStatus`
- 涉及文件：
- `packages/quay/src/semantic/graph-store.ts:1`
- `packages/quay/src/semantic/graph-projection.ts:1`
- `packages/quay/src/semantic/theme-identity.ts:1`
- `packages/quay/src/semantic/history-query.ts:1`
- `packages/quay/src/semantic/claim-residual.ts:1`
- `packages/quay/src/semantic/graph-contract.ts:1`
- `packages/quay/src/semantic/task-semantic-service.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Extract a self-contained semantic/graph/ subdirectory holding graph-contract, graph-store, graph-projection, history-query, claim-residual, status-assessment, theme-identity (198 entities / 9,482 lines), leaving semantic-fingerprint (287 lines) plus semantic-store, canonical-namespace, report-plan, task-semantic-service, section-contract (93 entities / 2,801 lines) at the semantic root; do NOT further split theme/residual out of graph/ because graph-projection imports theme-identity and theme-identity/claim-residual/status-assessment import graph-store, so a second cut would close a graph<->theme directory SCC; AC: `grep -rn "semantic/graph/" packages/quay/src/semantic/*.ts` returns 0 hits (no root->child edge back), `node --test packages/quay/test/directory-cycle.test.mjs` passes, and archguard on the re-analysis of the scope reports 0 cycles with the semantic root at <=100 entities and semantic/graph at <=200.

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-291-entities` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-28T12:15:51.901Z

## 处置（disposition）

**结论：修掉（按 Requested action 的切法落地），不是「已有机制在管」。**

布局（工作树 `task/gap-routine-architecture-analysis-god-package-semantic-291-entities`，提交 `4fafa8377`）：
- `packages/quay/src/semantic/graph/`：graph-store、graph-projection、history-query、claim-residual、status-assessment、theme-identity
- `packages/quay/src/semantic/graph/contract/`：graph-contract
- `packages/quay/src/semantic/`（根，未动）：semantic-fingerprint、semantic-store、canonical-namespace、report-plan、task-semantic-service、section-contract

落地时对裁决切法的两处**实测修正**（读数推翻预估，不是改判据）：
1. 裁决里的「graph/ = 198 entities」是立案时快照（scope 26b300e9）的数；本次切完实测 **207**（树在立案后长大：graph-projection 1497 → 1774 行）。207 越过本任务的 `semantic/graph <=200`，于是把**唯一零 import 的 graph 成员** `graph-contract.ts`（32 entities）下沉一层到 `graph/contract/`：graph/ 降到 **175**，且不新增 parent↔child 边（contract 不 import 任何东西）。
2. 同一读数同时封住另一条路：graph-contract 若上提到根，`semantic` 根会是 93+32=125 > 100 ⇒ 只能下沉，不能上提。
   ⛔ 没有动 theme/residual/status-assessment/history-query：它们各自 import graph-store，挪出去正是 finding 点名要避免的 graph↔theme 目录 SCC。

判据读数（archguard 显式 scope `85839061`，generatedAt `2026-12-28T14:07:55.107Z`，scopeInfo.staleness=fresh，staleScope=false；该 key 由**任务 worktree** 的 realpath 派生，与立案 scope 26b300e9 不同源，故按本 worktree 重分析后取数）：
- L_G archguard: cycles=0（`archguard_detect_cycles` package 粒度：evaluated=true，cycles=[]，maxScc=1）
- L_D phase-declare: docLines=12 codeLines=166 ratio=0.072 verdict=PASS（`--ld-reading` over `git diff --numstat develop..HEAD`）
- 包体量：`semantic` = 93 entities / 6 files（AC <=100 ✓）；`semantic/graph` = 175 entities / 6 files（AC <=200 ✓）；`semantic/graph/contract` = 32 entities / 1 file
- 根→子边：`grep -rn "semantic/graph/" packages/quay/src/semantic/*.ts` = **0 hits**（exit 1，无输出）
- `node --test packages/quay/test/directory-cycle.test.mjs` = **13 pass / 0 fail**
- `plugin/test/pec-*.test.mjs`（7 个模块测试）= **97 pass / 0 fail**
- `node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts . --json` = valueSccs 0 / typeSccs 0 / reverseEdges 0 / `dangling: []` / `verdict.ok: true`（全仓库相对 import 均可解析——搬动没有留下悬空边）

**残余读数（诚实登记，⛔ 不粉饰）**：`semantic/graph` 175 与 `semantic` 93 仍高于 archguard 自己的 50-entity 体量下限，因此下一次 architecture-analysis 例程仍会把它们列进 size-only god-package 集合；本任务满足的是 finding 明文写下的 `<=200` / `<=100` 两条界，**不是**「从此不出现在集合里」。再往下搬任何一个 graph 成员都会闭合 finding 点名的 SCC ⇒ 剩余收敛要靠**在 graph/ 内部按职责拆文件**（不是再搬目录），是另一个切口。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-291-entities`（routine `architecture-analysis`，runId `architecture-analysis-1798460151901`）所描述的问题被复核并处置
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案

## DoD
- [x] 上面的判据实跑通过
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑

## Touches
- `packages/quay/src/semantic/graph/graph-store.ts`
- `packages/quay/src/semantic/graph/graph-projection.ts`
- `packages/quay/src/semantic/graph/theme-identity.ts`
- `packages/quay/src/semantic/graph/history-query.ts`
- `packages/quay/src/semantic/graph/claim-residual.ts`
- `packages/quay/src/semantic/graph/status-assessment.ts`
- `packages/quay/src/semantic/graph/contract/graph-contract.ts`
- `packages/quay/src/semantic/task-semantic-service.ts`
- `packages/quay/src/serve/report-ui.ts`
- `plugin/test/pec-graph-contract.test.mjs`
- `plugin/test/pec-graph-store.test.mjs`
- `plugin/test/pec-graph-projection.test.mjs`
- `plugin/test/pec-history-query.test.mjs`
- `plugin/test/pec-theme-identity.test.mjs`
- `plugin/test/pec-claim-residual.test.mjs`
- `plugin/test/pec-status-assessment.test.mjs`
- `scripts/analysis/pec-002-graph-contract.mjs`
- `scripts/analysis/pec-003-005-graph-history.mjs`
- `scripts/analysis/pec-006-007-residual-decision.mjs`
- `scripts/analysis/pec-008-009-projection-scale.mjs`
- `scripts/analysis/pec-009-scale-bench.mjs`
- `docs/references/pec-graph-contract.md`
- `docs/references/pec-claim-residual.md`
- `docs/references/pec-theme-identity.md`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-291-entities.md`
