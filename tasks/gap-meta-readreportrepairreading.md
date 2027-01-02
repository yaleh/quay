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

## AC（draft）
- [ ] `node --experimental-strip-types -e "import('./plugin/scripts/driver-runtime.ts').then(m=>{const r=m.readReportRepairReading(process.cwd());if(!r||r.evaluated!==true){console.error('not-evaluated: '+JSON.stringify(r&&r.cause));process.exit(3)}if(r.nextAction==='land-repair-revision'||r.state==='repair-not-ready'){console.error('still repair-not-ready: '+JSON.stringify({state:r.state,nextAction:r.nextAction,ownerRevision:r.ownerRevision}));process.exit(1)}console.log(JSON.stringify({state:r.state,nextAction:r.nextAction,unitTaskCount:r.unitTaskCount,corpusTaskCount:r.corpusTaskCount}))}).catch(e=>{console.error('not-evaluated: '+e.message);process.exit(3)})"` ⇒ The repair handoff no longer says land-repair-revision / repair-not-ready for that run — the revision is in this tree and the shard can be re-judged at corpus scope (corpusTaskCount 10, not the 4-task unit); a broken invocation exits 3 so an unevaluable reading is never read as a pass.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-runtime.ts`
- `tasks/gap-meta-readreportrepairreading.md`