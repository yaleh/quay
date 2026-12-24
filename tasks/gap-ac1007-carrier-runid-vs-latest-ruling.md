---
id: gap-ac1007-carrier-runid-vs-latest-ruling
title: AC-1007 的「validate runId == 载体 runId」与 AC-1004 的 deterministic 非晋升 /
  AC-1006 的 carrier↔run 交叉读互斥——需一次裁定（needs-human）
status: ready
labels:
  - gap
  - defect
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-920
  actorKind: mcp
goal_ac: AC-1007
---
## Finding

**结论（2026-12-22 本轮实测，仓库根 `/data/home/yale/work/quay`）**

`goals/AC-1007-*.md` 的 criterion 现在**只剩一个失败臂**，其余每一臂都绿：

```
$ sed -n '8,58p' goals/AC-1007-goal-920-*.md | sed 's/^  //' > /tmp/ac1007-crit.sh && bash /tmp/ac1007-crit.sh
UNMET: validate runId != carrier.runId
exit 1
```

同一个 criterion 进程里**已经绿**的臂：载体 `report.namespace` 四字段齐全；它与被指 `report.json` 的 `namespace`、`report.contract` 三字段、以及每个被引 extraction 对象的四字段逐一相等；每个 `state='hit'` 的 item 都引用可读对象；`quay report validate --json` ⇒ exit 0 / `state:ok` / `present:true` / `intact:true` / `citations.invalid:[]`（33736/33736）/ `snapshot.matchesReport:true` / `freshness.state:"stale"` 且 diff 非空；witness `plugin/test/goal920-report-stale-namespace.test.mjs` 绿。

**两侧的实读数**

| 读数 | 值 |
|---|---|
| `.quay/report-goal-920.json` 的 `runId` | `rep-20261221T161101Z-dec332`（文件 mtime 2026-12-22T00:11） |
| `.quay/reports/latest.json` 的 `runId` | `rep-20261221T010535Z-6f1d38`（`updatedAt` 2026-12-21T01:05:40Z） |
| `quay report validate --json` 的 `runId` | `rep-20261221T010535Z-6f1d38`（validate 默认走 latest 指针） |

**为什么早先的修复没有站住**

`gap-goal920-carrier-namespace-and-stale-reading`（done，`goal_ac: AC-1007`）兑现的是「命名空间 + stale 保留」那一半，今天仍然绿；它没有、也没有声称改变载体的 **runId 绑定语义**——载体始终由「刚跑完的那一次 run」写出（`packages/quay/src/report/report-service.ts:771` 的 `writeGoalCarrier(root, carrier)`，carrier 由本次 run 的 report/snapshot 投影）。AC-1007 在 2026-12-21T01:12:15 判绿一次，是因为那一刻 latest 与载体**同为** `6f1d38`：该 run 的 `run.json` 里连 `latestPromotion` 字段都没有，即它是晋升闸上线**之前**写入 latest 的。

闸门上线后，这条恒等断言在稳态下必然为假：

1. 周期例程 `plugin/scripts/report-refresh-routine.ts:527-536` 调 `prepareReportRun` **不传 `synthesis`** ⇒ 每轮冻结为 `DETERMINISTIC_SYNTHESIS`；
2. 因此每轮 `progress.modelCalls=0`、`usage.unavailable=true`，`assessLatestEligibility`（`report-service.ts:735-741`）判 `moved:false`——dec332 的 `latestPromotion.reasons` 五条具名（`modelSynthesis.source="deterministic"` / `modelCalls=0` / `servedModel=null` / `usage.unavailable=true` / `usage.actual=null`）；
3. 但同一轮**仍然重写载体** ⇒ 载体 `runId` 每轮前进、latest 不动 ⇒ `validate runId == carrier runId` 每轮都假，下一轮继续假。

（附带读数：latest 自己也是一份 deterministic report，这是闸门上线前的遗留；它的「状态半边」归在飞任务 `gap-goal920-production-model-latest-carrier`。）

**为什么这不是再写一个修复任务能了结的（三条候选各自撞墙）**

1. **载体改成「正式 latest 的投影」**（runId/generatedAt 取 latest，report/maintenance/states 从 latest 的 `report.json` + `run.json` + 冻结 snapshot 重读重派生）：AC-1007 变真，AC-1006 的交叉读仍自洽（states 对 carrier.runId 的 manifest）。但它使 `delivery.latestPointer` 在 deterministic 轮上恒为 true，**直接违反在飞任务 `gap-goal920-production-model-latest-carrier` 的 AC5**（「该 deterministic refresh 轮仍产出 evaluated:true 载体，且 `delivery.latestPointer` 在该轮上为 false」），也推翻 `report-service.ts:1361-1376` 记录的解耦理由。
2. **`report validate` 默认校验载体所指 run**：runId 恒等变成定义式恒真 ⇒ 硬规则 4（结构上不可能取假的量不是测量），且抹掉判据当前的真实检出能力（载体滑离 latest）。**本任务不建议**，列出只为堵住这条路。
3. **让周期轮跑真实 Claude map/reduce（于是可晋升）**：与 AC-1004 闸门不冲突，但被 map 输出失败（`gap-report-map-call-output-reliability`）以及 AC-1004 任务 AC5 的「deterministic 臂必须存在且 `latestPointer:false`」堵住——只要存在 deterministic 轮，载体就会被它带走，判据继续 flap。

⇒ 三条中没有一条能在**不改另一条 active AC / 另一个在飞任务 AC** 的前提下让 AC-1007 稳态为真。这是**判据之间的冲突**（AC-1007 的 `validate runId == carrier runId` × AC-1004 的 deterministic 非晋升 × AC-1006 的 carrier↔run 交叉读 × AC-991 的「载体必须按周期刷新」），不是单个代码缺陷。

**需要人裁定的具体问题（二选一，或另给方向）**

- **R1｜改判据**：AC-1007 撤掉 `validate runId == carrier runId` 这一句退出验收，保留「单一完整 extraction 命名空间」与「冻结旧报告保留并读 stale」两半（可另立一条 goal AC 收住）。理由：稳态下该句与 AC-1004 的 deterministic 解耦互斥。
- **R2｜改产品语义**：接受「载体只描述正式 latest；周期轮只刷新其 `generatedAt` 与重派生读数」，同时授权修改 `gap-goal920-production-model-latest-carrier` 的 AC5（`latestPointer` 不再作为 deterministic 轮上的 false 读数，改由 run-scoped 的「本轮是否晋升」承载，或删该臂、以 AC4 的 `latest.json` 字节不变作负控制）。
- 执行者不选 R1/R2 中的任何一个：前者是退休一条验收，后者改另一条在飞任务的验收，都超出执行者可自决的范围。

**⛔ 本任务不改的东西**：`goals/AC-1007-*.md` 的 criterion/expect；`goals/AC-1004` / `AC-1006` / `AC-991` / `AC-989` 任何记录；不改 `report-service.ts` 的绑定语义来「顺手」让判据变绿。

**去重与粒度（先做，不留悬案）**

- 机制去重：`grep -rl '^goal_ac: AC-1007' tasks/*.md` ⇒ 五条，全部 `status: done`（`gap-goal920-carrier-namespace-and-stale-reading`、`gap-meta-validatedocument`、`gap-meta-doc-evaluated`、`gap-meta-buildreportrefreshroutine`、`gap-meta-extraction-prompt-schema`）。**无在飞去重命中**；`done` 不构成重复（硬规则：`done` 只代表合入，不代表判据在现源码上为真）。本任务与它们机制不同：它们做的是投影/状态词表，本任务处理 runId 绑定的判据互斥。
- 粒度：`task-granularity-advice.ts --touches packages/quay/src/report/report-service.ts --json` ⇒ `peers:[gap-routine-architecture-analysis-god-package-report-entity-dense-god-file]`（ready，god-file 结构分析），机制不同，**保持独立**；本任务是决策任务，不声明任何源码 Touches。

## AC

- [x] AC1｜裁定逐字在场：`## Evidence` 里出现人（yale）对 R1 / R2 / 其它方向的**原话**（不转述）与日期；执行者不得代写，也不得用「已有任务覆盖」代替裁定（待外部）。
- [x] AC2｜读数可原样复算：贴仓库根两条命令的输出原文——① 判据原文从 `goals/AC-1007-*.md` 用 `sed -n '8,58p' … | sed 's/^  //'` 取出后 `bash` 的 exit code 与 stderr 首行（⛔ 不手抄 criterion）；② `node -p` 读 `.quay/report-goal-920.json` 的 `runId` 与 `.quay/reports/latest.json` 的 `runId`。
- [x] AC3｜冲突的每一臂可按位置复核：贴 `file:line` —— `report-refresh-routine.ts` 的 `prepareReportRun(` 调用行、`report-service.ts` 的 `assessLatestEligibility(` 判定行与 `writeGoalCarrier(` 写入行、`goals/AC-1006-*.md` criterion 里按 `d.runId` 读 run manifest 的那一行、`goals/AC-991-*.md` 里读 `generatedAt` 与 `refreshIntervalMinutes` 的那一行（各一行原文）。
- [x] AC4｜裁定后的落点已存在并指名：R1 ⇒ 新一条 goal AC（收 namespace + stale 两半）的任务/记录标识 + AC-1007 以书面理由 supersede 的记录；R2 ⇒ 一条 `goal_ac: AC-1007` 的实现任务 id + 被修改的 AC-1004 任务 AC5 原文（待外部）。

## DoD

**真实落地 = 人的裁定被写进本任务 `## Evidence`，并且产生一个能被下一轮独立复算的落点**（R1 ⇒ 新 goal AC + AC-1007 supersede 记录；R2 ⇒ 实现任务 + 被修改的 AC-1004 任务 AC5 原文）。文件存在、witness 绿、贴了几行读数都不算。

1. 裁定是人的原话，不是执行者的建议、不是「历史上讨论过」；
2. 落点标识在场，且其 `goal_ac` 指向正确对象；本任务不改 `goals/AC-1007-*.md` 的 criterion；
3. 若走 R2，AC-1004 任务的 AC5 必须**在实现之前**改掉，否则实现任务会被同一个互斥再打红一次（两方向都可证伪：改前跑该臂必须红）；
4. 证据落成 `.quay/ac1007-carrier-runid-ruling/` 下的文件，可被下一轮复算。

## Needs-Human

- 阻碍原因：AC-1007 的 `validate runId == carrier.runId` 与 AC-1004 的 deterministic 非晋升 / AC-1006 的 carrier↔run 交叉读互斥；需人裁定 R1（撤掉该句，保留 namespace+stale）或 R2（改产品语义并改 AC-1004 AC5）。当前 9937f0 的绿是模型晋升造成的偶然重合，deterministic 轮会再次打红。

## Evidence

- 2026-12-22 人（yale）逐字：「按你的建议处理。」
- 所指建议 = 本轮建议第 5 项 R1：撤掉 AC-1007 criterion 的 `validate runId == carrier.runId`，保留 namespace/intact/stale 与 witness；R2 不采纳。落点 = `gap-ac1007-r1-retire-runid-identity-clause`（本批已立案）。
- 2026-12-22 当时读数：`.quay/report-goal-920.json` 与 `.quay/reports/latest.json` 的 runId 同为 `rep-20261221T150526Z-9937f0`（16:27Z，moved:true）；前一载体 `rep-20261221T161101Z-dec332` 是 deterministic，moved:false，refreshIntervalMinutes=720。

### 复算与落点读数（2026-12-24，worker gap-ac1007-carrier-runid-vs-latest-ruling）

**AC1** — 裁定原话与日期见上两行（人 yale 2026-12-22「按你的建议处理。」→ 所指建议 R1）；执行者未代写，未用「已有任务覆盖」代替裁定。

**AC2** — 仓库根 `/data/home/yale/work/quay` 两条命令输出原文（criterion 现跨 `8..57`：R1 的 `8c191ca87` 删去 1 行，Finding 的 `8,58p` 已溢出到 `expect:`；两臂都记）：
- ① `sed -n '8,57p' goals/AC-1007-goal-920-*.md | sed 's/^  //' > /tmp/ac1007-crit-8-57.sh && bash /tmp/ac1007-crit-8-57.sh` ⇒ `exit=0`；stderr 首行 = 空（stderr_bytes=0）；stdout = `{"namespace":{"servedModel":"unassigned","promptSchema":"quay-task-semantic-extract-prompt/v1","extractionContract":"quay-section-extraction/v1","canonicalizationVersion":"quay-section-canonicalization/v1"},"refObjects":39503,"validator":"stale"}`。对照漂移臂：`sed -n '8,58p' … | bash` ⇒ `exit=127`，stderr 首行 `/tmp/ac1007-crit-8-58.sh: line 51: .quay/report-goal-920.json: Permission denied`（提取脚本第 51 行 = `expect:` 行）。
- ② `node -p "JSON.parse(require('fs').readFileSync('.quay/report-goal-920.json','utf8')).runId"` ⇒ `rep-20261223T153101Z-0f8de8`；`node -p "JSON.parse(require('fs').readFileSync('.quay/reports/latest.json','utf8')).runId"` ⇒ `rep-20261223T134457Z-9f4de4`（latest `updatedAt: 2026-12-23T14:53:13.947Z`）。两值仍不相等——Finding 描述的稳态互斥仍在。

**AC3** — 冲突各臂（当前 develop，`file:line` + 原文一行；行号较 Finding 有漂移）：
- `plugin/scripts/report-refresh-routine.ts:678`: `    const prepared = service.prepareReportRun({`（routine 的 deterministic 调用，678-686 无 `synthesis`；`:958` 是 `prepareModelWindowRun` 的调用，带 `synthesis: args.synthesis`）
- `packages/quay/src/report/report-service.ts:636`: `    const promotion = assessLatestEligibility(report);`
- `packages/quay/src/report/report-service.ts:693`: `        writeGoalCarrier(root, carrier);`
- `goals/AC-1006-goal-920-的失败-取消-未评估-usage-deferred-四个运行状态必须有独立可读且可取假的读数-不得用空.md:26`: `  if(typeof d.runId==='string'&&d.runId!==''){try{run=JSON.parse(fs.readFileSync(path.join('.quay','reports','runs',d.runId,'run.json'),'utf8'))}catch(e){bad.push('run manifest unreadable for '+d.runId)}}`
- `goals/AC-991-goal-920-的报告载体必须由周期机制刷新-载体须声明-refreshintervalminutes-且-gener.md:12`: `  t=Date.parse(d.generatedAt);if(!Number.isFinite(t)){console.error('carrier not`
- `goals/AC-991-goal-920-的报告载体必须由周期机制刷新-载体须声明-refreshintervalminutes-且-gener.md:14`: `  iv=d.refreshIntervalMinutes;if(!Number.isFinite(iv)||iv<=0){console.error('re\`
（AC-991 的行 12/14 为 YAML 折行的前半，续行 13/15。）

**AC4** — 落点已存在并指名：落点任务 `gap-ac1007-r1-retire-runid-identity-clause`（`status: done`，`goal_ac: AC-1007`）；收住 namespace+intact+stale+witness 两半的 goal AC 记录标识 = `AC-1007`（`quay goal get AC-1007 --json` 读回 `status: achieved` / `kind: criterion` / `goal: GOAL-920`，`criterion_has_runId_identity=false`，`intact` / `freshness` / `refObjects` 均在）；AC-1007 书面 supersede 记录 = `goals/AC-1007-*.md` `expect` 第 62 行起「原「runId 一致」一条已按人 2026-12-22 裁定 R1 退休：稳态下该恒等式由设计为假，见 task `gap-ac1007-r1-retire-runid-identity-clause`」，同提交 `8c191ca87`（2026-12-22 01:18:15 +0800）从 criterion 删该句（`grep -c 'validate runId != carrier.runId' goals/AC-1007-*.md` = 0）。未另立新 goal AC：R1 的落法把两半留在 AC-1007 自身（criterion 与 expect 均在）。

- 该轴仍暗,理由:本任务为裁定记录任务，仅改任务体未改源码，未新增依赖边，L_D/L_G 无可测变化

**DoD 4 证据文件**（`.quay/ac1007-carrier-runid-ruling/`，本 worktree）：`README.md`、`ac2-criterion.txt`、`ac2-runids.txt`、`ac3-conflict-arms.txt`、`ac4-landing.txt`。

## Touches

- tasks/gap-ac1007-carrier-runid-vs-latest-ruling.md

（决策任务，不改任何源码。⛔ 不列 `packages/quay/src/report/report-service.ts`：本任务不得改它，落点由裁定后的后续任务承担。）