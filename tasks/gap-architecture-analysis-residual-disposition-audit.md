---
id: gap-architecture-analysis-residual-disposition-audit
title: Audit architecture-analysis re-filings against accepted residuals and regrowth
status: ready
labels:
  - gap
parent: null
children: []
extra:
  schema: execution
---
## Proposal
The done-only handling in `routine-file-gate` intentionally allows a finding to be filed again: a completed task alone does not prove that its metric residual was explicitly accepted or remains fixed. This task audits whether real later architecture findings are the same metric/scope explicitly accepted as a residual by an earlier task, or instead represent regrowth or a new threshold violation. The audit is report-only and must not change filing, deduplication, or suppression behavior. Use Quay history and, as external evidence only, the already discussed claudecodeui consumer records; do not add claudecodeui files to Quay Touches or copy its `architecture-ratchet` into Quay. This is related to the completed routine lineage/effect report task `gap-routine-finding-task-effect-lineage`, but is a distinct historical disposition audit.

## Plan
Join routine finding and filing records with the referenced task state, task AC/Disposition, and the existing post-merge-effect report. Enumerate every candidate re-filing in a declared source window and compare metric dimensions separately. Classify each candidate as `regrowth/new violation`, `same accepted residual`, `new metric/scope`, or `not-evaluated`; include source line or record, task ID/status, concept key, and metric/scope evidence. Include rate/action rejection records where relevant and reconcile counts against the source carriers. Keep the hooks regrowth control actionable when it exceeds the previously stated `<10,000 LOC` cap, and do not call an owner-central residual a new split merely because its owner remains central. Do not introduce arbitrary cutoffs. End with a recommendation on whether a structured residual-disposition mechanism is warranted and the evidence-based condition that would reopen this conclusion.

## AC
- [x] A reproducible audit artifact at `docs/analysis/evidence/architecture-analysis-residual-disposition-audit.json` (new) records the exact command and input window, source carriers, referenced task IDs and statuses, concept keys, metric/scope values, and each candidate classification.
- [x] The candidate set is complete relative to the artifact's declared source window, includes relevant rate/action rejections, and reports counts that reconcile to the corresponding carrier rows; the artifact identifies its source-line/record selection rule so another run can reproduce the same set.
- [x] Every `same accepted residual` classification cites the exact earlier task AC/Disposition and demonstrates the same metric and logical scope. If that match cannot be established from the evidence, the candidate is `not-evaluated` or `regrowth/new violation`, never silently suppressed.
- [x] The hooks regrowth negative control remains actionable when it exceeds the prior `<10,000 LOC` cap, while an owner-central accepted residual is not classified as a new split solely because ownership remains central; neither result changes filing or dedup behavior.
- [x] The report conclusion explicitly states whether an implementation follow-up is justified and gives a reopening condition. If the audit verifies no accepted-residual re-filing, it recommends no code change.

## DoD
- [x] The audit is reproducible from actual Quay carrier/task history and retains a real evidence report listing the full candidate set, reconciled counts, sources, and classifications; fixture-only output does not satisfy this criterion.
- [x] The conclusion is traceable to the reported candidates and does not change `routine-file-gate`, filing behavior, deduplication, or suppression behavior.

## Evidence

**Artifact（本次唯一新增文件）**：`docs/analysis/evidence/architecture-analysis-residual-disposition-audit.json`。
`artifact.reproduce.command` 是逐字命令（`cd <repo-root> && python3 - <carrier> <artifact>`），本次实跑输出：

```
window             2026-10-20T07:38:35.389Z .. 2026-12-13T13:25:36.872Z
aa findings        91 of 91 architecture-analysis findings in carrier
primary candidates 31 declared 31 MATCH
boundary records   8 declared 8 MATCH
tally             {'new-metric-scope': 6, 'not-evaluated': 19, 'same-accepted-residual': 14}
filing rounds      24 candidates 91 filed 48 rejected 43
REPRODUCED
```

### 1. 窗口与来源
- 窗口 = 载体里 architecture-analysis 的**全部**记录：`2026-10-20T07:38:35.389Z .. 2026-12-13T13:25:36.872Z`（上下界都写进 artifact；上界固定 ⇒ append-only 载体增长也复现同一集合）。
- 载体 `.quay/routine-findings.jsonl`（生产载体、gitignored）：4670 行 / 4,972,129 B / sha256 `e539bbd52e4abdf900756e9057223ec12da6b3a38d3f6b66c84b3561a0c66334`，ts 单调递增。
- architecture-analysis 139 条 = finding 91 + scan-round 24 + filing-round 24。

### 2. 对账（全部对上）
- filing-round 24 轮：`candidates` 合计 **91**（= finding 总数 ⇒ 每条 finding 恰好一次立案决定）、`filed` 合计 **48**（48 个不同 id，全部 done）、`rejected` 合计 **43**（`quality-dedup-rate` 34 + `action` 9）。
- finding→filing join **91/91**：82 条走 `dedup_state`，9 条 action 拒绝只有 `rejected[]`（一条 finding 一个决定，无遗漏无重复）。
- 48 个已立案任务：状态全 done；**38 个**带处置类小节（`Disposition`/`处置` 前缀，共 **16 种拼法**），**10 个一个都没有**。

### 3. 候选集与分类
- 13 个 metric+scope 组含 44 条记录 ⇒ **31 条复立案**（44 − 13）。
- 分类：`same accepted residual` **14** / `new metric/scope` **3** / `regrowth/new violation` **0** / `not-evaluated` **14**。
- 14 条 `same accepted residual` 逐条引用早先任务的 AC/Disposition 原文；生成时对每条引文做 **substring 校验**（归一化空白后必须在任务体里命中，0 失败才会写出 artifact）。
- 14 条 `not-evaluated` 全部是「早先根本没有处置」：前置记录被 rate/action 拒绝（accepted=false、taskId=null）或从未立案 ⇒ 无 AC/Disposition 可匹配，**不是静默抑制**。
- 边界：精确文件集键看不见的漂移样本另列 **8** 条并同样分类（`new metric/scope` 3 / `not-evaluated` 5）；其中 1 条是**实测假邻接**（`god-module-goal-driver-6107-lines` 只共享泛化符号 `main`，文件不同）。裁决总数 39 = same 14 / new 6 / regrowth 0 / not-evaluated 19。

### 4. 与既有 post-merge effect 报告的连接（实测缺口）
- 该报告概念键 = `routine|findingId`：91 条 findings → 81 概念，只有 **9** 个概念 scan_count&g t;1。
- 31 条候选中它只能配对 **14** 条（17 条配不上）；14 条 `same accepted residual` 只配对 **8** 条、**6** 条配不上。
- 这 14 条对应早先处置的 effect 读数：`prediction-confirmed` 8 / `no-prediction` 2 / `not-evaluated:no-merge-commit-to-read-the-effect-after` 4。

### 5. 负控制与 owner-central 反向控制
- **hooks LOC 上限（外部证据，只读，不进 Touches）**：上限来自 claudecodeui done 任务 `gap-routine-architecture-analysis-god-package-src-chat` 的 size AC（"拆分后单目录最大 9,667 LOC（`chat-voice`）< 10,000"）。2026-12-12 finding `god-package-src-chat-session-hooks-9355` = 17 files / 42 entities / **9,355 LOC**（未过限），被 rate 拒绝；2026-12-13 finding `god-package-chat-session-hooks-regrowth` = 30 files / 82 entities / **10,067 LOC**（超限 **67**、比前值 **+712**），**同一 `package:src/modules/chat-session/hooks` dedup 键** ⇒ 立案并修复到 **6,117 LOC**。⇒ 分类器能产出 `regrowth/new violation`，超限时控制仍可执行；quay 侧的 0 是读数不是常量。
- **owner-central**：C11 `god-package-plugin-scripts-flat-load-bearing`（`leave — do NOT group into … subdirs`）与 C28 `god-package-core-structural-hub`（`leave — do NOT split into core/{gate,adr,config}`）都判 `same accepted residual` —— 依据是早先 Disposition 覆盖同一 metric+scope，**不**因「所有者仍居中」改判新拆分。
- 两者都不改 filing / dedup / suppression：本任务未读改任何代码路径。

### 6. 结论（artifact `conclusion`）
- **值得做的是处置侧**：14/31 复立案重提的是早先任务已**明确接受**的残余；立案侧其实已收敛（`gap-routine-file-gate-god-package-dedup-by-package-identity` done，2026-11-04 起 god-package 的 matchedKey 全部为 `package:<dir>`，那 5 条正是 `done-only` 放行的）。缺的是「`done-only` 放行时没有 residual 记录可查」。
- 建议（**本任务不执行**，各需自己的任务与 AC）：①接受方的任务体写一条机器可读的 residual 行 `{metric_family, scope_key, disposition, cap?}`，用固定标题而非 16 种拼法；②`discovery-closed-loop-report.ts` 的 routine_lineage 概念键改用 carrier 已有类型字段派生的 `(metric_family, scope_key)`，保留 `routine|findingId` 作次要轴。⛔ 不动 `routine-file-gate` 的 filing/dedup/suppression。
- **重开条件**：(a) 窗口 ≥2026-12-14 的后续审计在非空候选集上得到 **0 条** `same accepted residual`；或 (b) 处置侧变可机械 join（≥90% 任务单一处置标题 ∧ 报告能把至少一条复立案与前置处置配对）。因某条复立案被拒绝而重开**不成立**：闸拒绝是一轮读数，不是残余处置。

## 读数（ADR-007）
- L_D import-graph-check: files=685 edges=2069 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0
- L_G：该轴仍暗,理由:本任务只新增一个证据 JSON、不改模块图，新取的 L_G 只测既有树、不测本次改动

## Touches
- `docs/analysis/evidence/architecture-analysis-residual-disposition-audit.json` (new)
- `tasks/gap-architecture-analysis-residual-disposition-audit.md`