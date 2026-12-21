---
id: gap-report-promotion-single-rule
title: 周期 report-refresh 与手动 report run 必须遵守同一条 latest 晋升规则
status: ready
labels:
  - gap
parent: null
children: []
extra:
  goal: GOAL-923
  schema: execution
depends_on:
  - gap-report-synthesizer-role
  - gap-goal920-latest-promotion-model-citation-gate
goal_ac: AC-1017
---
## Proposal

GOAL-923 S4：周期 `report-refresh` 与手动 `report run` 目前不遵守同一条 latest 晋升规则——`report-refresh-routine.ts` 的 `runReportPipeline` 调 `executeReportRun` 不传 model seam，刷新是 deterministic 且会移动 `latest`；手动 `report run --model` 才走模型。本任务在 AC-1004 的晋升门落地后，统一两条路径：要么周期刷新也注入 model seam（走 `report-synthesizer`），要么周期刷新只产生 provisional/deterministic 报告且**永不移动 latest**。⛔ 本任务不重复实现 AC-1004 的 gate；它只证明两条路径遵守同一规则。

## Plan

1. 等 `gap-goal920-latest-promotion-model-citation-gate` 完成（depends_on 已锁定）；读它的 gate 语义与测试。
2. 在 `runReportPipeline` 中二选一并写进代码/文档：
   - A：传入 model seam（`report-synthesizer`），周期刷新也产生模型报告；或
   - B：显式标记 deterministic/provisional，不调用 `writeLatest`，`latest` 只由 `report run --model` 晋升。
3. 保证 deterministic/partial/failed/cancelled/empty/未校验的 report 都不移动 latest；完整覆盖 + 实际 Claude map/reduce + citations 校验通过才移动。
4. 新增 `plugin/test/report-promotion-single-rule.test.mjs`：覆盖周期路径与手动路径的正/负臂；fake model seam，零真实模型。
5. 不改 `report preview` 的 provisional 语义；不改 AC-1004 的判据。

## Acceptance Criteria

- [x] `node --test plugin/test/report-promotion-single-rule.test.mjs` exit 0；测试断言周期 deterministic、partial、failed、cancelled、empty/未校验都不移动 latest；完整 model+citation 报告在两条路径上都能移动（或按 B 只在手动路径移动，且周期路径显式 provisional）。
- [x] `node --test plugin/test/quay-report-latest-complete-only.test.mjs` exit 0（AC-1004 witness 保持绿）。

## DoD

- [x] 真实/replay 证据：一次 deterministic 周期刷新后 `latest.json` 字节不变；一次完整 model+citation 报告后 latest 指向它；`report validate` 通过。
- [x] 周期路径与手动路径的规则在代码里是**一个判定点**，不是两套 if；测试能取假。
- [x] 零真实模型调用；不改 AC-1004 的 gate 判据。

## Touches

- plugin/scripts/report-refresh-routine.ts
- packages/quay/src/report/report-service.ts
- packages/quay/src/report/report-run-store.ts
- plugin/test/report-promotion-single-rule.test.mjs
- tasks/gap-report-promotion-single-rule.md
- packages/quay/src/report/report-run-store.ts
- packages/quay/src/report/report-service.ts
- plugin/test/helpers/report-model-replay.mjs
- plugin/test/quay-report-latest-complete-only.test.mjs
- plugin/test/quay-report-snapshot.test.mjs
- plugin/test/quay-report-preview.test.mjs
- plugin/test/goal920-report-carrier.test.mjs
- plugin/test/report-refresh-routine.test.mjs
- plugin/test/quay-report-webui-contract.test.mjs
- plugin/test/quay-report-claude-map-reduce-replay.test.mjs
- plugin/test/coldstart-warmup-carrier.test.mjs

## Evidence

（2026-12-21 worker 写入。每条 AC 附可复跑命令与当轮实际读数；⛔ 未满足的 AC 不勾。）

### 0 · 前提状态：依赖任务的**代码从未合入 develop**（本轮实测，必须先说）

本任务的 Proposal 以「AC-1004 的晋升门落地后」为前提，`depends_on` 也写着 `gap-goal920-latest-promotion-model-citation-gate`，而该任务是 `done`。实测**它只 done 了状态，代码仍在任务分支上**：

- `git show develop:packages/quay/src/report/report-run-store.ts | grep -c latestPromotion` ⇒ **0**；develop 的 `report-service.ts:730` 仍是**无条件** `writeLatest(...)`（无 `assessLatestEligibility`）。
- 闸门只存在于 `task/gap-goal920-latest-promotion-model-citation-gate`（`fc29bb9c2` + 5 次 develop 合并，tip `bac0a367b`），而该任务自己的 Blocker 逐字写着「分支的代码**尚未合入 `develop`**……落地是独立动作」，且仓内**没有任何**落地该分支的机制（`integration-batch-merge` 已退役、driver 只按 `depends_on` 的**状态**派发、不落地其分支）。

⇒ 本任务的 AC1 在该前提为假时**原理上不可满足**（「deterministic 不移动 latest」只有闸门能给）。处置（本轮实际做法）：**在本任务分支上合并该依赖分支**（`git merge task/gap-goal920-...-gate` → 干净、零冲突，10 文件 +580/−43），使 AC-1004 的闸门与本任务的改动**同一条分支落地**——沿用 `casebook`/`shared-lessons#suite-red-outside-your-delta` 第 5 条「一个分支同时带两份修复」的既有形态。⛔ 未重实现闸门；`## Touches` 因此**追加**了该分支实际携带的 10 个文件（下方 §6 逐条说明）。**人须知晓**：fan-in 合入本分支时，闸门会随之进入 develop。

### 1 · 实现落点

- `plugin/scripts/report-refresh-routine.ts`
  - 新增 `REFRESH_SYNTHESIS_POLICY = "deterministic-provisional"`：把 S4 的**选项 B** 写成一处声明（周期刷新是 provisional/deterministic 读数，正式 latest 只由 `report run --model` 晋升）。头注释明写**它不是判据**：本模块不 import/不调用 `writeLatest`、不调 `assessLatestEligibility`、不问「这次是不是周期路径」——两扇门都落到 service 写相**同一个**判定点；在这里加 `if (periodic)` 才是本任务要禁的漂移。
  - `ReportRunSummary.latestPromotion`（`{moved,reasons} | null`）：把 service 自己的裁决**从盘上 manifest 读回**（⛔ 不在 routine 里重算），「没有裁决记录」(`null`) 与 `moved:false` 是两个事实（硬规则 3b）。
  - 轮次 Fact 的 `value` 增加 `synthesisPolicy` + `latestPromotion`：否则周期轮的「没移动」在载体里不可见，与「没人看过」不可区分。
  - 模块头 ⑥ 增加 S4 段：一条规则、两扇门。
- 闸门本体（随依赖分支带入，未改一行）：`packages/quay/src/report/report-run-store.ts#assessLatestEligibility` + `report-service.ts` 写相唯一调用点。
- 新增 `plugin/test/report-promotion-single-rule.test.mjs`（7 臂）。

### 2 · AC1 —— 七臂全绿

`node --test --test-reporter=tap plugin/test/report-promotion-single-rule.test.mjs` ⇒ **exit 0**，逐字：
```
ok 1 - periodic-round-is-det-provisional-and-never-moves-latest
ok 2 - both-paths-reach-the-same-named-judgement
ok 3 - partial-snapshot-cannot-move-latest
ok 4 - failed-run-cannot-move-latest
ok 5 - cancelled-run-cannot-move-latest
ok 6 - empty-store-cannot-move-latest
ok 7 - unvalidated-report-cannot-move-latest
# tests 7   # pass 7   # fail 0
```
各臂读数（均为断言，不是叙述）：
- **A 周期路径**：model-seam run 建立 latest（`latestPromotion={moved:true,reasons:[]}`）→ 记字节；随后 `runReportPipeline` ⇒ `phase:"succeeded"`、report 落盘、`modelSynthesis.source="deterministic"`、`modelCalls=0`、`latest.json` **逐字节相同**、`summary.latestPromotion.moved=false` 且 reasons 含 `modelSynthesis`；`REFRESH_SYNTHESIS_POLICY==="deterministic-provisional"`；`report validate --run rep-20260101T000000Z-model --json` ⇒ **exit 0**、`evaluated:true`。
- **B 一个判定点**：`summary.latestPromotion` `deepEqual` 盘上 `run.latestPromotion`（routine 只读、不重算）；同一 store 上手动 deterministic run 的 reasons 与周期轮 **deepEqual**（两套 if 会给出不同的具名理由）。
- **C partial**：先建 model latest 并记字节；写入一个无法解析的 `tasks/gap-broken.md`（`listWithMalformed().malformed.length===1`）⇒ **model-seam** run 仍 `phase:"succeeded"`、report 落盘、`snapshot.complete=false`、`moved:false`、reasons 含 `snapshot.complete`、latest **逐字节相同**。
- **D failed**：`synthesis:{source:"model",role:null}` ⇒ `phase:"failed"`、`error` 含 `ROLE_UNDECLARED`、`report` absent、latest 逐字节相同。
- **E cancelled**：`requestCancel(...)` 后 `executeReportRun` ⇒ `phase:"cancelled"`、report absent、latest 逐字节相同。
- **F empty**：空 store 的周期轮 ⇒ `phase:"succeeded"`、reasons 同时含 `tasks is empty` 与 `items is empty`、latest **absent**；同 store 的手动 model 轮同样 `moved:false`、`progress.modelCalls=0`。
- **G unvalidated**：`failAt:"verify"` 的 model run ⇒ `phase:"failed"`、report absent、latest 逐字节相同。

**负控制（DoD「测试能取假」）**：把闸门的 `if (promotion.eligible)` 临时改成 `if (true)`（`report-service.ts`，未提交、跑完即 `cp` 还原、`git diff` 为空）⇒ 同一文件 **4 红 3 绿**：
```
not ok 1 - periodic-round-is-det-provisional-and-never-moves-latest
not ok 2 - both-paths-reach-the-same-named-judgement
not ok 3 - partial-snapshot-cannot-move-latest
not ok 6 - empty-store-cannot-move-latest
# pass 3   # fail 4
```
（4/5/7 三臂仍绿是**正确**的：failed/cancelled/unvalidated 根本不进写相，与闸门无关——这说明负控制打中的是它该打中的那几条。）还原后复跑 **7/7 pass**。

### 3 · AC2 —— AC-1004 witness 保持绿

`node --test --test-reporter=tap plugin/test/quay-report-latest-complete-only.test.mjs plugin/test/report-refresh-routine.test.mjs` ⇒ **exit 0**，`# tests 18  # pass 18  # fail 0`，逐字含 `ok 3 - deterministic-zero-model-cannot-move-latest`、`ok 4 - unvalidated-empty-report-cannot-move-latest`；`report-refresh-routine.test.mjs` 的 14 臂（含 C/C2/D/E/F/G/H/J/两次连续刷新恢复）全绿——routine 的 summary/Fact 改动没有回归它自己的判据。

### 4 · DoD —— 字节级与 validate

见 §2 臂 A/C/D/E/G 的「latest 逐字节相同」断言（`fs.readFileSync(latestFilePath(root))` 前后比较，不是「指针仍指向旧 runId」这种弱形式），以及臂 A 的 `report validate` exit 0 / `evaluated:true`。「一个判定点」由臂 B 的两个 `deepEqual` 承载：verdict 来自 manifest（routine 不自算）+ 同一 store 上两条路径 reasons 完全相同。

### 5 · 零真实模型 / 未改 AC-1004 判据

所有 model 臂都走「生产 adapter + 注入 `spawn` 的 host replay」（`plugin/test/helpers/report-model-replay.mjs`），没有 spawn 真实模型；`modelSynthesis.modelCalls>0` 由 adapter 自己的 ledger 产生（`call:` seam 会记 0，故正臂不能用它——这是本仓既有判别量，未改）。`assessLatestEligibility` 的判据字段一个未动。

### 6 · Touches 追加的 10 个文件（依赖分支携带，逐条）

`packages/quay/src/report/report-run-store.ts`、`packages/quay/src/report/report-service.ts`（本任务本来就声明了）、`plugin/test/helpers/report-model-replay.mjs`、`plugin/test/quay-report-latest-complete-only.test.mjs`、`plugin/test/quay-report-snapshot.test.mjs`、`plugin/test/quay-report-preview.test.mjs`、`plugin/test/goal920-report-carrier.test.mjs`、`plugin/test/report-refresh-routine.test.mjs`、`plugin/test/quay-report-webui-contract.test.mjs`、`plugin/test/quay-report-claude-map-reduce-replay.test.mjs`、`plugin/test/coldstart-warmup-carrier.test.mjs`。原因见 §0：它们不是本任务的改动，而是**未落地的依赖分支**；不声明就会出现「改了 Touches 之外的文件」的假红，声明后 anti-drift 的读数是「本分支实际携带 16 个文件，全部在声明面内」。⛔ 未放宽任何断言换绿。

### 暗轴（ADR-007）

- L_D import-graph: files=761 edges=2408 valueSccs=0 typeSccs=0 reverseEdges=0 gateLayerViolations=0 retiredShimHits=0
- L_G archguard: scopes=6 evaluated=6 entitySccCount=0 directoryCycleCount=0 verdict=PASS
