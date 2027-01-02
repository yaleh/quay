---
id: gap-meta-readreportrepairreading
title: Land the domain-history repair revision c23ca3a9 so the failed report run
  can be re-judged instead of parked forever
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
reportRepair reads repair-not-ready / nextAction land-repair-revision for run rep-20270101T135653Z-cab602: the repair revision c23ca3a9 (ownerId task/gap-domain-history-counts-drop-refs, a `done` task) is not in the judging tree, so GOAL-932's obligation task gap-domain-history-real-project-evaluation stays parked on a human while AC-1108 and AC-1113 wait on it.

本轮读数（reportRepair.state）= `"repair-not-ready"`，采于 2027-01-02T11:11:31Z，由 meta-driver 机械采集。
⚠️ 机制词 `readReportRepairReading` 命中【已完成】任务：gap-report-failed-run-obligation-repair-handoff.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

### 归因（本轮的机械读数，不再是猜测）

`c23ca3a9` **早就在树里**：`git merge-base --is-ancestor c23ca3a9d6 develop` = 0。读数之所以还说「不在树里」，是因为**投影载体是一个冻结的结论**：`.quay/reports/report-repair-reading.json` 的 `readingAt` = `2027-01-01T16:02:43Z`，`implementationRevision` = `bf4a2ccd`（发射时 HEAD）。发射当时 `c23ca3a9` 确实还不是 HEAD 的祖先，所以 `repair-not-ready` **当时是对的**；此后修复落地、代码前进了 19 小时，而**循环里没有任何机件再跑一次 `--emit`** ⇒ 每轮都把这句已经无法执行的指令原样端出去。

同一条链上的既有生产者（`scripts/analysis/report-failed-run-repair-handoff.mjs`，`--check`，只读）今天重新判一次给出的答案是 **`repair-superseded` / `redeclare-link`**，且同一份字节在现行 codec `compact/v7` 下 **`accepted`**（unit 4 / corpus 10）——即「修复早已落地、是**声明**过期了」，而不是「修复没落地」。

⇒ 结论：**已有机制在管、只是坏在「消费者把投影当成当前读数」这一半**。修消费者，不新建并行机制。

## AC（draft）
- [x] `node --experimental-strip-types -e "import('./plugin/scripts/driver-runtime.ts').then(m=>{const r=m.readReportRepairReading(process.cwd());if(!r||r.evaluated!==true){console.error('not-evaluated: '+JSON.stringify(r&&r.cause));process.exit(3)}if(r.nextAction==='land-repair-revision'||r.state==='repair-not-ready'){console.error('still repair-not-ready: '+JSON.stringify({state:r.state,nextAction:r.nextAction,ownerRevision:r.ownerRevision}));process.exit(1)}console.log(JSON.stringify({state:r.state,nextAction:r.nextAction,unitTaskCount:r.unitTaskCount,corpusTaskCount:r.corpusTaskCount}))}).catch(e=>{console.error('not-evaluated: '+e.message);process.exit(3)})"` ⇒ The repair handoff no longer says land-repair-revision / repair-not-ready for that run — the revision is in this tree and the shard can be re-judged at corpus scope (corpusTaskCount 10, not the 4-task unit); a broken invocation exits 3 so an unevaluable reading is never read as a pass.
  - 实测（cwd = 工作树，载体是**生产载体逐字节副本** sha256 `47e8dca9cc47c52d…`，与 `/data/home/yale/work/quay/.quay/reports/report-repair-reading.json` 同哈希）：exit 0，`{"state":"repair-superseded","nextAction":"redeclare-link","unitTaskCount":4,"corpusTaskCount":10}`。
  - 取假（同一条命令、同一份载体，只把实现换回改前）：exit 1，`still repair-not-ready: {"state":"repair-not-ready","nextAction":"land-repair-revision","ownerRevision":"c23ca3a9d6…"}`。
  - 不可评估臂：载体缺失时 exit 3（`not-evaluated: "carrier-absent"`），⛔ 不会被读成 pass。
  - 收敛臂：第二次运行 0.22s（不再重算，投影已重materialise），结果不变。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
  - 见 AC 下「取假」一行：同一命令 + 同一载体，改前实现 exit 1、改后 exit 0。
  - 见证者同步扩了两臂（`plugin/test/report-failed-run-repair-handoff.test.mjs`）：① tmp 根（无法重算）⇒ `evaluated:false` + `cause` 前缀 `projection-stale-and-unrefreshable: ` 且 `state`/`nextAction` 均被清空；② 真载体夹具 ⇒ 重新判出的 state/nextAction 与生产者一致、unit 4 / corpus 10，且磁盘投影已收敛。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
  - 改的是**既有消费者的读取契约**（`plugin/scripts/driver-runtime.ts#readReportRepairReading`），判定权仍在唯一生产者（`scripts/analysis/report-failed-run-repair-handoff.mjs --emit`）：消费者只做一件事——投影指令的**前提**（`ownerRevision` 是否已是 HEAD 祖先）被树满足时，请生产者重算一次，⛔ 不在本层推导任何 state（`REPORT_REPAIR_STATES` 闭集一字未动，两处列表漂移检查照旧）。
  - 纯读面保留为 `readReportRepairProjection`，给「文件说了什么」这类场合用。

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/test/report-failed-run-repair-handoff.test.mjs`
- `tasks/gap-meta-readreportrepairreading.md`

## ADR-007 暗轴记录

- 该轴仍暗,理由:本改动只在既有 driver 读取面上收紧一条读取契约并同步其见证者，未新增 import 边、未增删模块、不改并发/资源/生产默认，本轮未跑 archguard 仪器，故无 L_D/L_G 数值读数。