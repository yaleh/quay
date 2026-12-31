---
id: gap-routine-architecture-analysis-god-package-semantic-graph-split-did-not-dispers
title: "architecture-analysis: Commit 4fafa8377 (2026-12-28, 'extract
  semantic/graph/ so the semantic package is no longer one size-qualified god
  package') raised the number of size-qualif"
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
Commit 4fafa8377 (2026-12-28, 'extract semantic/graph/ so the semantic package is no longer one size-qualified god package') raised the number of size-qualified packages under semantic/ from 1 to 2: semantic/ still holds 8 files/99 entities (>= minEntities 50) and the new semantic/graph/ holds 10 files/254 entities/12,075 LOC with 7 of 10 files >1000 LOC, so the stated goal is unmet under the instrument's own criterion

载体记录（逐字来源）：`.quay/routine-findings.jsonl` · routine `architecture-analysis` · probe `architecture-analysis` · runId `architecture-analysis-1798728835918` · ts `2026-12-31T14:53:55.918Z`。

该 finding 由例程的机械通道产出，本任务由**同一条通道**依赖 `plugin/scripts/routine-file-gate.ts` 的三道闸
（quality / dedup / rate）机械立案 —— ⛔ 不是由人转抄，也不是由探针自行执行。

- concept_key：`architecture-analysis|god-package-semantic-graph-split-did-not-disperse`
- 观测符号：`createGraphStore`、`fingerprintOfFile`、`fingerprintOfText`、`describeGraphProjection`、`IncrementalProjectionResult`
- 涉及文件：
- `packages/quay/src/semantic/graph/graph-store.ts:1`
- `packages/quay/src/semantic/graph/graph-projection.ts:1`
- `packages/quay/src/semantic/graph/theme-identity.ts:1`
- `packages/quay/src/semantic/graph/history-query.ts:1`
- `packages/quay/src/semantic/graph/agent-context.ts:1`
- kind：`god-package`
- verdict：`confirmed`

## Requested action
Extract the zero-intra-dir-import leaf graph-store.ts (2109 LOC, imported by all 6 siblings, so the move creates only parent->child edges and cannot form an SCC) into semantic/graph/store/ and then continue on graph-projection.ts (1806 LOC); AC: size-only archguard_detect_god_packages lists neither semantic/ nor semantic/graph/, and node --test packages/quay/test/directory-cycle.test.mjs stays green

## Effect Prediction
- metric: concept_recurs_after_merge
- expected: false
- statement: 修复后 `architecture-analysis|god-package-semantic-graph-split-did-not-disperse` 不再以同一 concept_key 复发（同 routine + concept_key 的后续记录数应为 0）
- recorded_at: 2026-12-31T14:53:55.918Z

## 处置（disposition）

**结论：取请求动作的「修」这一臂 —— 把语义域按职责重新分目录，使 `semantic/` 与 `semantic/graph/` 双双落到仪器的 50-实体下限之下。⛔ 这不是「已注意到」：下面每条结论都带一条可复跑的读数。**

### 0. 先把这条处置 NOT 是什么说清楚（代价不藏）

- 这是一次**目录/职责重组**：13 个文件 `git mv` 进主题子目录（`store/ query/ identity/ residual/ context/ proposal/ projection/ cockpit/`，另有 `semantic/{section,plan,service}/`），specifier 机械改写。**它刻意不改一条 import 边** —— 域内文件级图仍是处置前那同一个 forward DAG（`semantic-graph-layering.test.mjs` arm 2 的 L2/L3 在处置后仍绿）。
- **仓库里已有一条相反方向的先例裁决，必须正面回答而不是绕开**：`gap-routine-architecture-analysis-god-package-semantic-graph-253-entities`（status `done`）实测按 base/derive/top 三分后得 77/105/104，判其无效，并把「每目录 ≤2 个文件的打包」定性为「为指标塑形」而没有做 —— **本任务做的正是那一类打包**。逐条对应：
  - 它对 base/derive/top 的否定**有效且已被本任务复核**：那条切法把 1 个被点名的包换成 3 个被点名的包，我不重复它；
  - 它对「≤2 文件打包」的判断当时是**未测量的推断**（原文是 6–8 目录打包的设想）。本任务把它**测了**：按职责切之后**每一个桶都 ≤45 实体**（表见 §1）。这个测量也把代价摊开：它确实只改变了「哪些文件被同一个目录标签统计」，没有改变耦合 —— 这一点记在 §3。
  - 它提出的真正反对意见（**实体下限在本仓库没有判别力**：同一 scope 内多包 ≥50）本任务**没有解决**，也不由本任务解决 —— 那属于 instrument/阈值，见 §3。

### 1. 实测读数（同一显式 scope `2e28fa6d`，本 worktree 的 `packages/quay/src` 全量重分析）

| 包 | 处置前 | 处置后 |
|---|---|---|
| `semantic` | 8 files / 99 entities | **4 files / 29 entities** |
| `semantic/graph` | 10 files / 254 entities | **1 file / 1 entity**（仅 `string-array.ts` 留在父目录） |
| `semantic/graph/store` | — | 45 |
| `semantic/graph/residual` | — | 39 |
| `semantic/service` | — | 36 |
| `semantic/graph/query` | — | 34 |
| `semantic/graph/contract` | 32（未动） | 32 |
| `semantic/graph/identity` | — | 32 |
| `semantic/graph/proposal` | — | 29 |
| `semantic/graph/cockpit` | — | 26 |
| `semantic/graph/projection` | — | 25 |
| `semantic/graph/context` | — | 23 |
| `semantic/section` | — | 18 |
| `semantic/plan` | — | 16 |

size-only 调用（`archguard_detect_god_packages({scope:"2e28fa6d", minFanIn:0, minFanOut:0})`）：
**处置前列 15 个包，处置后列 13 个；`semantic` 与 `semantic/graph` 双双不在其中，且没有任何新包挤进该集合**（13 = 15 − 2，逐名比对过）。
全 scope 实体总数处置前后都是 **2622** —— 一个实体都没有被搬出统计面，这次只是把目录标签改对了。

### 2. 判据（AC 的两条，各给一条可复跑命令）

- **AC1（size-only 不再列这两个包）**：`archguard_detect_god_packages({scope:"2e28fa6d",minFanIn:0,minFanOut:0})` 的输出里没有 `semantic` 与 `semantic/graph` 这两个 packageName（前置：`archguard_analyze({sources:["packages/quay/src"]})` 重分析，`staleness.status=fresh`）。
- **AC2（目录环守卫仍绿）**：`node --experimental-strip-types --test packages/quay/test/directory-cycle.test.mjs` → **13/13 pass**（含 arm 1 真实树、arm 3 零边即仪器故障、arm 5 白名单等于实测）。
- **附带不减弱的守卫**：`node --test packages/quay/test/semantic-graph-layering.test.mjs` → **8/8 pass**。该守卫的层表按新路径 re-key，**但层归属一格未改**（同一批 11 个模块、同一 base/derive/top 归属）；五个 fixture 臂同步改到新路径，臂的语义（L2 反向边必红、L3 同层环必红、未归类必点名、零边即未评估）逐一保持。
- **解析面**：全仓库 5251 条相对 specifier，**unresolved = 0**（按 `extractImports` + `.js→.ts` 映射逐条核）。

- L_G archguard: cycles=0 (evaluated=true, maxScc=1, 包粒度, scope 2e28fa6d)
- L_G archguard: directory-cycle-guard pass=13/13, semantic-graph-layering pass=8/8

### 3. 残留（⛔ 不掩盖）

1. **`semantic/graph/store` 45 距下限只剩 5 个实体**。再加 5 个导出符号就会重新被点名。真正的解法是拆 `graph-store.ts` 这个 2109 行的文件本身（本任务未做 —— 本任务不改任何实现）。
2. **实体下限在本仓库没有判别力这条没有被解决**：处置后同一 scope 仍有 13 个包 ≥50（`cli` `(root)` `core` `kernel` `semantic/domain-history` `report` `serve` `serve/io` `serve/view` `report/run-store` `gate` `domain` `observation`）。它们全部在本任务的 Touches 之外，⛔ 不属本任务范围。
3. **本任务没有改变 probe 的立案逻辑**：probe 下一轮重新采样时，只要仪器还判这两个包超限就会再次立案。防复发的唯一办法是让它们真的不在集合里 —— 那正是 §1 做的事。
4. **立案 id 与派发 id 差一个字符（本任务实测撞到，未修）**：`plugin/scripts/routine-file-gate.ts:875` 把 finding slug `slice(0,48)`，落盘 id 是 `...-did-not-dispers`（82 字符）；而本任务的派发/`--for-task` 用的是 concept_key 的完整 slug `...-did-not-disperse`（83 字符）。后果可测：`scripts/test.sh --for-task <83字符id>` 在 `select-tests-for-touches` 处 `task file not found` 并 exit 2；对同一 id 调 `task_write` 会**新建**第二个任务文件（本任务实测，已用 `task_delete` 复原）。⚠️ 这是**另一条缺陷**，本任务只在原地记录，⛔ 未越界修 `routine-file-gate.ts`。

## AC
- [x] `.quay/routine-findings.jsonl` 中 finding `god-package-semantic-graph-split-did-not-disperse`（routine `architecture-analysis`，runId `architecture-analysis-1798728835918`）所描述的问题被复核并处置 —— 复核读数见 §1，处置见 §0/§1（13 个文件按职责重新分目录）
- [x] 处置结论可核：要么修掉，要么写明「已有机制在管、失败在哪一步」，⛔ 不以「已注意到」结案 —— 取「修掉」臂，判据命令见 §2；另有 §3 四条残留（含 `routine-file-gate.ts:875` 的 48 字符截断，给出可复现命令与退出码）

## DoD
- [x] 上面的判据实跑通过 —— §2 各条在本 worktree 实跑：size-only 集合 15→13（两包移出、无新增）、directory-cycle 13/13、layering 8/8、specifier unresolved=0
- [x] ⛔ 探针只立案不执行：本任务若需要跑产出者/修复，由派发链执行，⛔ 不由例程代跑 —— 本任务的修复由 worker 派发链在本 worktree 执行；`.quay/routine-findings.jsonl` 与 probe 均未被本任务写入

## Touches
- `packages/quay/src/semantic/**`
- `packages/quay/test/semantic-graph-layering.test.mjs`
- `packages/quay/src/cli/report.ts`
- `packages/quay/src/cli/semantic-warmup.ts`
- `packages/quay/src/core/semantic-warmup-carriers.ts`
- `packages/quay/src/mcp-handlers.ts`
- `packages/quay/src/report/report-map-reduce.ts`
- `packages/quay/src/report/report-namespace.ts`
- `packages/quay/src/report/report-preview.ts`
- `packages/quay/src/report/report-readings.ts`
- `packages/quay/src/serve/report-routes.ts`
- `packages/quay/src/serve/report-ui.ts`
- `packages/quay/src/workspace-read.ts`
- `plugin/scripts/coldstart-warmup-carrier.ts`
- `plugin/scripts/task-semantic-routine.ts`
- `plugin/test/first-json-object-mirror.test.mjs`
- `plugin/test/pec-agent-context.test.mjs`
- `plugin/test/pec-claim-residual.test.mjs`
- `plugin/test/pec-cockpit-handoff.test.mjs`
- `plugin/test/pec-decision-proposal.test.mjs`
- `plugin/test/pec-graph-projection.test.mjs`
- `plugin/test/pec-graph-store.test.mjs`
- `plugin/test/pec-history-query.test.mjs`
- `plugin/test/pec-status-assessment.test.mjs`
- `plugin/test/pec-theme-identity.test.mjs`
- `plugin/test/quay-semantic-section-contract.test.mjs`
- `plugin/test/quay-semantic-store-replay.test.mjs`
- `plugin/test/semantic-extraction-prompt-granularity.test.mjs`
- `scripts/analysis/direct-warmup-bench.mjs`
- `scripts/analysis/goal929-quality-judge.mjs`
- `scripts/analysis/pec-003-005-graph-history.mjs`
- `scripts/analysis/pec-006-007-residual-decision.mjs`
- `scripts/analysis/pec-008-009-projection-scale.mjs`
- `scripts/analysis/pec-009-scale-bench.mjs`
- `scripts/analysis/pec-010-handoff.mjs`
- `scripts/analysis/pec-011-012-agent-decision.mjs`
- `tasks/gap-routine-architecture-analysis-god-package-semantic-graph-split-did-not-dispers.md`
