---
id: gap-goal920-carrier-namespace-and-stale-reading
title: 生产载体 `.quay/report-goal-920.json` 的 `report.namespace` 缺位：报告无法自证单一完整
  extraction 命名空间，冻结旧报告读 stale 也无 witness（AC-1007）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
goal_ac: AC-1007
---
## Proposal

**去重与粒度（先做，不留悬案）**

- 机制词去重：`grep -rl 'AC-1007' tasks/` ⇒ 0，无任务声明同一 `goal_ac: AC-1007`。同一文件的 open 命中是 `gap-goal920-latest-promotion-model-citation-gate`（`goal_ac: AC-1004`）、`gap-report-carrier-four-states-block-and-surface-witness`（`goal_ac: AC-1006`）、`gap-ac1005-coldstart-carrier-scheduling-projection`（`goal_ac: AC-1005`）——latest 晋升闸 / 四态块 / scheduling 投影，机制不同，不是本任务的重复。
- 粒度：`node --experimental-strip-types plugin/scripts/task-granularity-advice.ts --touches packages/quay/src/report/report-service.ts --touches plugin/test/goal920-report-stale-namespace.test.mjs --json` ⇒ `peers: [AC-1004 任务, AC-1006 任务]`，共享 `packages/quay/src/report/report-service.ts`（调度器按 Touches 串行，同文件不会并行冲突）。**保持独立**：AC-1004/1006/1007 是 GOAL-920 的三条退出条件，driver 各自按 `goal_ac` 独立判定；合并后 top-level `goal_ac` 只能绑定其中一条。同文件不同块（AC-1006 加 `states`，本任务加 `report.namespace`）。

**实测缺口（2026-12-20，仓库根）**

- 生产载体 `.quay/report-goal-920.json` 的 `report` 块只有 `contract` 三字段（`canonicalizationVersion` / `extractionContract` / `promptSchema`），**没有 `namespace`** ⇒ `goals/AC-1007-*.md` 的 criterion 读到载体即 `NOT-EVALUATED: carrier report.namespace absent`，exit 3。
- 它指向的 `rep-20261220T000147Z-2e6d1c/report.json` **已有** `namespace = {servedModel:'unassigned', promptSchema:'quay-task-semantic-extract-prompt/v1', extractionContract:'quay-section-extraction/v1', canonicalizationVersion:'quay-section-canonicalization/v1'}`，且与 `contract` 三字段一致。
- 该 report 的 14,921 个被引 extraction 对象（`.quay/semantic-cache/objects/<sha256>.json`）逐个打开：**unreadable=0、四字段 mismatch=0、去重后命名空间集合大小=1**。「一份报告不混 namespace」的**事实**成立，但**载体不记录它**，判据无法从载体自证。
- ⇒ 缺口不是「再跑一份报告」，而是**投影 + 见证**：`buildGoalCarrier` 的 `report` 块必须从被指 `report.json` 自己的 `namespace` 投影四字段（含 `servedModel`），并用一个 witness 把「单一命名空间 + 冻结旧报告读 stale」变成可失败读数。

**修复形状**

- `packages/quay/src/report/report-service.ts`：`GoalCarrierReport` 增 `namespace: { servedModel; promptSchema; extractionContract; canonicalizationVersion }`；`buildGoalCarrier` 从 `report.namespace` **逐字段拷贝**（⛔ 不是从 `current` 常量、不是默认值），并把与 `report.contract` 三字段的一致性作为同一来源读出。
- 新 witness `plugin/test/goal920-report-stale-namespace.test.mjs`：hermetic fixture（`makeTmpDir` + 合法 `.quay/config.yml`）生成真实 run，断言 (a) 载体 namespace = report.json namespace = 每个被引对象四字段；(b) `validateReport` 在 store 变更后读 `stale` 且 diff ≥1、未变更读 `current` 且 diff 空、无 store 读 `unknown`，且旧 `report.json` 字节不变、`intact=true`；(c) 负臂：篡改一个被引对象 `servedModel` ⇒ 断言红；删掉载体 `report.namespace` ⇒ AC-1007 判据 exit 3。
- ⛔ 不改 `goals/AC-1007-*.md` 的 criterion/expect，不退休 AC-989/991/993，不新增载体/产出者：`.quay/report-goal-920.json` 的写入点仍只有 `writeGoalCarrier`。
- ⛔ 不为「让载体带 namespace」手跑 `quay report run` 充数——生产载体由 `report-refresh` 例程下一轮到点刷新自然写出。

## AC

- [ ] AC1｜Witness 在场且裸调用绿：仓库根 `node --test --test-reporter=tap plugin/test/goal920-report-stale-namespace.test.mjs` ⇒ exit 0；贴 TAP 末尾 `# pass N` / `# fail 0` 与 exit code（⛔ 不贴 `scripts/test.sh` 的输出代替）。
- [ ] AC2｜载体 namespace 是投影而非常量：fixture 内用两个不同 `servedModel`（`unassigned` 与 `v4.1flash`，其余三字段相同）的 namespace 各跑一次真实 run ⇒ 两次 `.quay/report-goal-920.json` 的 `report.namespace` 分别等于各自 `report.json` 的 `namespace` 四字段，且与 `report.contract` 三字段一致；负臂：把 report 文档 `namespace.servedModel` 改成 `v4.1flash` 后再 `buildGoalCarrier`，载体必须跟着变（证明不是硬编码 `unassigned`）。贴两次载体 `report.namespace` 原文。
- [ ] AC3｜单一命名空间自证且可失败：witness 里逐个打开该 run 引用的**全部** extraction 对象（⛔ 不抽样），断言四字段逐一等于载体 `report.namespace` 且去重集合大小 = 1；负臂：把一个被引对象文件的 `servedModel` 改为其它值 ⇒ witness 转红并点名该 `objectId`（贴红原文与还原后绿原文）。
- [ ] AC4｜冻结旧报告保留并读 stale：同一 workspace 生成 run R 后写入一个改变 task 集合的变更，再调 `validateReport(root, {runId:R.runId, currentTasks:<新快照>})` ⇒ `freshness.state='stale'` 且 `diff.changed+added+removed ≥ 1`，同时 (a) R 的 `report.json` 字节/content hash 与变更前**完全相同**（冻结不重写）、(b) `intact=true`、`state='ok'`、`present=true`、`runId===R.runId`。自洽臂：store 未变更 ⇒ `'current'` 且 diff 三个数组均为空；不传 `currentTasks` ⇒ `'unknown'` 且 `evaluated=false`。三种读数与红/绿断言逐条贴。
- [ ] AC5｜AC-1007 判据原文在**生产形状** fixture 上三臂 dry-run：从 `goals/AC-1007-*.md` `grep` 出 criterion 原文（⛔ 不手抄），在临时根内软链 `packages/` + `plugin/`，并用**新** `buildGoalCarrier` 重建 `.quay/report-goal-920.json` + `.quay/reports/runs/<runId>/report.json` ⇒ 判据 exit 0 且 stdout 含 `"refObjects"`；删除载体 `report.namespace` ⇒ exit 3 且 stderr 含 `report.namespace absent`；把载体 `servedModel` 改成与 report 不同 ⇒ exit 1 且 stderr 含 `namespace.servedModel`。三臂 exit code 与 stderr 逐字贴。
- [ ] AC6｜无漂移：`git diff develop...HEAD -- goals/` 为空；`grep -rn "writeGoalCarrier(" packages/quay/src plugin/scripts --include=*.ts` 按位置（不是关键词提及）命中的**调用点**仍只有 `report-service.ts` 写入相位一处（贴命中行）。

## DoD

- [ ] DoD｜真落地面 = 生产载体自己带上 `report.namespace`：`report-refresh` 例程下一轮到点刷新后，`.quay/report-goal-920.json` 的 `report.namespace` 四字段齐全且与 `.quay/reports/runs/<runId>/report.json` 的 `namespace` 相等，从仓库根原样执行 `goals/AC-1007-*.md` 的 criterion ⇒ exit 0；同时贴载体 `runId`、`.quay/routine-last-run.json` 的 `report-refresh` 戳、`.quay/quality-round.jsonl` 里 `report-refresh` Fact 三者指向同一次运行（⛔ 不手跑 `quay report run` 充数）（待外部）。
- [ ] DoD｜Witness 在两条泳道都绿且来自同一 HEAD：`node --test --test-reporter=tap plugin/test/goal920-report-stale-namespace.test.mjs`（裸调用）与 `bash scripts/test.sh` 全量各自 exit 0，并贴 `git rev-parse HEAD`。
- [ ] DoD｜AC5 的三臂读数与 AC1 的 TAP 在同一 HEAD 上复现一次（贴命令、exit code 与关键 stdout/stderr 行），证明 witness 与判据同源、不是两套形状。

## Touches

- packages/quay/src/report/report-service.ts
- plugin/test/goal920-report-stale-namespace.test.mjs
- tasks/gap-goal920-carrier-namespace-and-stale-reading.md
