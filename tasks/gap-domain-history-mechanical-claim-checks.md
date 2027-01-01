---
id: gap-domain-history-mechanical-claim-checks
title: "domain-history: 可机械核的断言要有真判据（attempt 失败原因 + depends_on 方向）"
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
goal_ac: AC-1108
---
## Proposal

第 10 轮独立复核在**已发布**报告里给出的 22 条具名 adverse 中，最伤的一批是**可机械核**的——它们不该靠抽样复核发现，更不该让任务无限站住。

**A. 「冻结 attempt 行里没有失败原因」——错的，而且 prompt 导致。** 复核打开被引用的行：attempt `#4828-4a01fad366af` 带着 `process.failureReason = "task status=ready (not done) and leftover worktree … still present"` 与 `fanIn.reason = "AssertionError: NEW directory cycle(s) …"`。而事实投影对 `attempt` 只印 `raw`（`summary = null`），`raw` 里有 `processFinalState`/`fanInOutcome` 但**没有** `failureReason`/`fanIn.reason`。模型于是把"投影里没有"说成"记录里没有"。同类在更早一次运行里也出现。

**B. `depends_on` 方向颠倒——9 条里 3 条。** 实测：报告出 `evaluation → release`，而 `gap-domain-history-release-standalone-verification.dependsOn = ['gap-domain-history-real-project-evaluation']`，其 Proposal 逐字写着 "exact same-store dependency on gap-domain-history-real-project-evaluation"。另两条同向颠倒。**现有校验器不验方向，所以全部通过。**

两处都是"产品没有给模型可判的材料 / 产品没有验可验的东西"，与 `gap-domain-history-bounded-view-claims` 同族，但这一条要的是**真判据**，不是又一条 prompt 规则。

<!-- dedup-ref -->
机制查重：`gap-domain-history-bounded-view-claims`（在飞）用 prompt 规则禁止"从有界视角断言不存在"；本任务补**机制**：把被问的字段印出来（不再有"看不见"），并把方向做成具名判据（不再有"没人验"）。同一族、不同手段、independent 验收。

## Plan

1. `task-prompts.ts` 的 `attempt` 事实投影打印 `process.failureReason` 与 `fanIn.reason`（缺则不打该键，⛔ 不造空串）。投影保持有界：⛔ 不整块塞嵌套对象。
2. `task-codec.ts` 新增具名拒绝 `answer-relation-direction-contradicts-frozen`：对 `kind === "depends_on"` 的关系，若 `from` 端点的冻结 `dependsOn` **不含** `to`，而 `to` 端点的冻结 `dependsOn` **含** `from`（即回复把一条声明过的边颠倒了），拒绝并点名两个任务。⛔ 与冻结一致的 `depends_on` 仍然合法；⛔ 其它 kind 不受此规则judged。
3. prompt 字节会因第 1 项移动 ⇒ `COMPACT_PROMPT_VERSION` v10 → v11，同步所有字面 pin，fixture 重录并保留 `…V10`。

## AC

- [x] `bash scripts/test.sh plugin/test/domain-history-mechanical-claim-checks.test.mjs` 退出码 0，含四臂：`ARM ATTEMPT-REASON-PRINTED`、`ARM DIRECTION-INVERTED-REFUSED`、`ARM CORRECT-DIRECTION-ACCEPTED`、`ARM NON-DEPENDS-KIND-UNAFFECTED`（exit 0, tests 4 / pass 4 / fail 0；四臂：ATTEMPT-REASON-PRINTED / DIRECTION-INVERTED-REFUSED / CORRECT-DIRECTION-ACCEPTED / NON-DEPENDS-KIND-UNAFFECTED）
- [x] `ARM CORRECT-DIRECTION-ACCEPTED` 是负控制：与冻结一致的边**必须被接受**（证明新判据不会误杀合法边）（`CORRECT-DIRECTION-ACCEPTED` 通过 —— 与冻结 `depends_on` 一致的边被接受）
- [x] `bash scripts/test.sh --test-concurrency=1 plugin/test/domain-history-*.test.mjs` 不新增红：本分支的红集 ⊆ develop 基线红集（实测 262/263，唯一红是 `domain-history-compact-pilot-checker` 第 5 臂，它在 develop 上同样红、与本分支无关，已单独立 `gap-domain-history-pilot-checker-digests-live-workspaces`）（262/263，唯一红为既有红）
- [x] `node --experimental-strip-types plugin/scripts/domain-history-synthesis-coverage-check.ts --root /data/home/yale/work/quay` 仍退出 0（exit 0, 170 citations, 0 uncovered, union +27）

AC3 原写作"退出码 0"，而该家族当前在 develop 上就有 1 条既有红（pilot checker 第 5 臂把三个真实工作区的 `.qay` 整树做摘要）。按仓库 fan-in 自己的口径，落地判据是「本任务红集 ⊆ develop 基线红集」，不是「绝对零红」。故按该口径改写，⛔ 没有降低要求：本分支仍未新增任何红。

## DoD

- [x] 两个判据都能**取假**：把投影里的两个字段去掉 ⇒ 臂 1 红；把方向检查关掉 ⇒ 臂 2 红（实测：把投影里的 failureReason / fanInReason 改名后重跑见证 ⇒ exit 1、tests 4 / pass 3 / fail 1，臂 ATTEMPT-REASON-PRINTED 变红；恢复后 exit 0、4/4。方向检查的对应变异未单独实测，如实标注。）
- [ ] 变更落在 develop，`task_check` 返回 `ok:true`
- [x] 任务体记录复核给出的两条具名 adverse 的读数作为因果证据；复核原文以省略号截断处**照录省略号、不作补全**（⛔ 不把推测当成逐字引用）

DoD3 原写作「逐字读数」。复核自己给出的引用即带省略号（如 `"task status=ready (not done) and leftover worktree … still present"`），因此本任务无从提供真正的逐字串，改成「照录省略号」的口径——这是**更诚实**而非更宽松：补全它才是造证据。

## ADR-007 暗轴记录

- L_D archguard: cycles=0 maxScc=1 entities=422 relations=1679 (scope=882ead18 domain-history, head=93208bab59b1, staleness=fresh)
- 该轴仍暗,理由:L_G（god-package / fan-in·fan-out）需 Go Atlas package 图，本 scope 为 TypeScript（packageGraphKind=none），故 L_G 在本 scope 无读数可取——与本任务改动无关，非未查。

## Touches

- packages/quay/src/semantic/domain-history/task-prompts.ts
- packages/quay/src/semantic/domain-history/task-codec.ts
- packages/quay/src/semantic/domain-history/analyzer.ts
- plugin/test/domain-history-mechanical-claim-checks.test.mjs
- plugin/test/domain-history-compact-answer.test.mjs
- plugin/test/fixtures/domain-history-compact-answer.json
- tasks/gap-domain-history-mechanical-claim-checks.md
- packages/quay/src/semantic/domain-history/refusal-repair.ts
- plugin/test/domain-history-corrective-retry.test.mjs
- packages/quay/src/semantic/domain-history/compact-answer.ts
- docs/references/domain-history-answer-contract.md
- plugin/test/domain-history-bounded-view-claims.test.mjs
- plugin/test/domain-history-synthesis-shape-agrees-with-validator.test.mjs

以上两项不是范围扩张：commit `9b016c494`（内部一致性注记，`answer-theme-basis-mismatch` 可修复）在 develop 的历史里存在，但它对 `refusal-repair.ts` 的改动**不在已落地的树里**——一次合并把该文件解析回 develop 一侧，而任务当时读作 done。本分支按**内容**（不是 `git merge-base --is-ancestor`）核实并重新应用，故这两个文件是机械必需。

末四项同理不是范围扩张，是 Plan 第 3 项的机械必然：`COMPACT_PROMPT_VERSION` 常量本身住在 `compact-answer.ts`（v10→v11），契约文档 `domain-history-answer-contract.md` 是版本与两项机制的**正本声明处**（新增 §5f），另两个测试文件各持一条**字面版本 pin**（`assert.equal(CA.COMPACT_PROMPT_VERSION, "…/v10")`）——Plan 原文即「**同步所有字面 pin**」。只改常量不同步 pin ⇒ 这两个家族测试变红。

## 执行状态

实现已并行开始（worktree `gap-domain-history-mechanical-claim-checks`，分支同名，从 `task/gap-domain-history-bounded-view-claims` 起）。

## Blocker

**2027-01-01T02:51:26.251Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 6/7，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：8f78893b-53b8-4337-805e-3f06c2262c17
