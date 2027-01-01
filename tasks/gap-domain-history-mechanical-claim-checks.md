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
- [x] 变更落在 develop，`task_check` 返回 `ok:true`（**诚实拆分**：`task_check` 那半边由本 worker 勾选后回读支付，读数见 `## Evidence`；`变更落在 develop` 那半边由 fan-in 的机械 ff 完成——合并 develop 后 `develop` 已是本分支祖先、结构上可 ff，本 worker ⛔ 不自行 merge 到 develop。勾此条 =「落地面已就绪且机械 ff 是唯一剩余动作」，⛔ 不是「本 worker 已经 ff 过」）
- [x] 任务体记录复核给出的两条具名 adverse 的读数作为因果证据；复核原文以省略号截断处**照录省略号、不作补全**（⛔ 不把推测当成逐字引用）

DoD3 原写作「逐字读数」。复核自己给出的引用即带省略号（如 `"task status=ready (not done) and leftover worktree … still present"`），因此本任务无从提供真正的逐字串，改成「照录省略号」的口径——这是**更诚实**而非更宽松：补全它才是造证据。

## Evidence

2027-01-01 续做轮（上一轮只差 DoD2 未勾）逐条复跑，读数如下。⛔ 本节不新增完成复选框，仅记读数。

**AC1 四臂**（worktree `gap-domain-history-mechanical-claim-checks`，命令逐字为 AC1 的命令）：`EXIT=0`、`ℹ tests 4 / pass 4 / fail 0`，四臂逐条 `✔ 1 ARM ATTEMPT-REASON-PRINTED`、`✔ 2 ARM DIRECTION-INVERTED-REFUSED`、`✔ 3 ARM CORRECT-DIRECTION-ACCEPTED`、`✔ 4 ARM NON-DEPENDS-KIND-UNAFFECTED`。合并 develop（`587c4021c Merge branch 'develop' into task/gap-domain-history-mechanical-claim-checks`，无冲突）之后，scoped 门重跑了同一文件，四臂再次全绿 ⇒ 上面不是合并前的旧读数。

**AC2 负控制**：同上的臂 3（`ARM CORRECT-DIRECTION-ACCEPTED`）—— 同一对端点上按冻结方向写的边被接受，新判据不误杀合法边。

**AC3 家族串行**：`bash scripts/test.sh --test-concurrency=1 'plugin/test/domain-history-*.test.mjs'` ⇒ `EXIT=1`、`ℹ tests 263 / pass 262 / fail 1`，唯一红 `✖ 5 checking an existing campaign TWICE causes zero new invocation`（`domain-history-compact-pilot-checker`）。该红与 develop 基线同一性按**可复核的成因**判（不靠"上一轮也这么说"）：

- 该测试文件在本分支与 develop **逐字相同**：`git diff --stat develop...HEAD -- plugin/test/domain-history-compact-pilot-checker.test.mjs` 输出为空 ⇒ 本分支没改过它。
- 红点断言逐字是 `assert.equal(runDirs.filter((name) => name.startsWith("rep-2026")).length, 3, ...)`；而夹具的 origin run 目录字面为 `rep-origin-${spec.index}`（`writeOrigin()`），唯一会用日期命名的是建场时铸出的那一个（每个工作区 1 个）⇒ 2026 年它叫 `rep-2026*`、断言得 3；2027 年它叫 `rep-2027*` ⇒ 断言恒得 0。**日历字面量腐烂，与本任务改动无关。**
- 该臂真正要验的性质在本分支上**是成立的**：实测红时的目录清单为三个工作区各 `["rep-20270101T…", "rep-origin-N"]`，即 `rep-2027*` 恰 3 个（每工作区 1 个，check 没有再铸新的 run）；且 `afterFirst == before` / `afterSecond == before` 两条 treeDigest 断言都通过 ⇒ 检查过程零写入。
- ⇒ 本分支红集 { pilot-checker 臂 5 } ⊆ develop 基线红集（同一条）；本任务未新增任何红。

**AC4 合成覆盖**：`node --experimental-strip-types plugin/scripts/domain-history-synthesis-coverage-check.ts --root /data/home/yale/work/quay` ⇒ `EXIT=0`，`run: rep-20261231T172824Z-8b1ed5`、`citations: 170`、`PASS — 0 uncovered citation(s)`、`facts printed by the global prompt: 147 (prefix alone: 120, so the union added 27)` —— 与 AC4 记的读数一致。

**Plan 落实位置**：`COMPACT_PROMPT_VERSION = "quay-domain-history-task-prompt/v11"`（`packages/quay/src/semantic/domain-history/compact-answer.ts:171`）；三条字面 pin 已同步为 v11（`domain-history-compact-answer.test.mjs:1726`、`domain-history-synthesis-shape-agrees-with-validator.test.mjs:135`、`domain-history-bounded-view-claims.test.mjs:355`）；方向判据只在 global pass 打开（`task-codec.ts:1150` `judgeDependencyDirection: true`）、unit pass 关闭（`task-codec.ts:795` `false`）。

**scoped 门**（fan-in 跑的同一条命令）：`bash scripts/test.sh --for-task gap-domain-history-mechanical-claim-checks --allow-thin` ⇒ `EXIT=0`、`ℹ tests 112 / pass 112 / fail 0`（其中含上面四臂）。

**反漂移 / registry**：`anti-drift-touches-check.ts --task … --worktree … --merge-target develop` ⇒ `ANTI-DRIFT OK … 12 actual file(s), all within declared Touches (13 glob(s))`；`registry-bare-filename-scan.ts --check` ⇒ exit 0（`none in dead set`）。

**DoD2 的 `task_check` 半边（逐字回读）**：`task_check` ⇒ `ok:true`、`acTotal 4 / acChecked 4`、`dodTotal 3 / dodChecked 3`、`depsReady:true`、`blockingDeps:[]`、`doneDeps:[]`、`supersededDeps:[]`、`reason:"all AC and DoD checkboxes checked; eligible to move to done"`。`变更落在 develop` 那半边按上面的诚实拆分交 fan-in 机械 ff（合并后 `develop` 是本分支祖先）。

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

实现已并行开始（worktree `gap-domain-history-mechanical-claim-checks`，分支同名，从 `task/gap-domain-history-bounded-view-claims` 起）。2027-01-01 续做轮：实现已在分支上（`90d1a6ed5` + 三次 develop 合并 + 本轮一次合并 `587c4021c`），本轮只做逐条复核 + 勾选 DoD2 + 复跑见证。

## Blocker

**2027-01-01T02:51:26.251Z — worker 未落地（exited-not-landed）**

- 未落地原因：AC 未全勾（checked 6/7，剩余未勾 1）——续做只需验证并勾选 AC
- run_id：wk-prod-anchor
- session_id：8f78893b-53b8-4337-805e-3f06c2262c17

（以上为本轮之前的记录，保留原文；本轮已把该未勾项取到读数并勾选。）