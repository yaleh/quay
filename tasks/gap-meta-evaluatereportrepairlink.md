---
id: gap-meta-evaluatereportrepairlink
title: The repair handoff's repair-not-ready predicate compares a FROZEN repair
  codec with a LIVE shipped codec, so a landed repair can never clear it
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
evaluateReportRepairLink returns repair-not-ready whenever shippedCodecVersion !== the repair's declared codec; shipped is read live from the tree's COMPACT_CODEC_VERSION, which has advanced past the repair (repair declares compact/v5, compact-answer.ts now declares compact/v6) while the repair revision is already an ancestor of HEAD — so nextAction=land-repair-revision can never be satisfied, the meta driver has recommended action on it 4 consecutive rounds with no possible effect, and the state cannot distinguish 'the repair is absent from this tree' from 'the repair is here and the codec moved on' (hard rule 3b).

本轮读数（reportRepair.state）= `"repair-not-ready"`，采于 2027-01-02T04:34:10Z，由 meta-driver 机械采集。
涉及机制关键词：`evaluateReportRepairLink`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node -e 'const cp=require("child_process");const r=cp.spawnSync(process.execPath,["scripts/analysis/report-failed-run-repair-handoff.mjs","--check","--json"],{encoding:"utf8",maxBuffer:67108864});let d=null;try{d=JSON.parse(String(r.stdout||""))}catch(e){}if(!d||typeof d.state!=="string"){console.error("NOT-EVALUATED: handoff --json produced no parseable state (exit "+r.status+"): "+String(r.stderr||"").slice(0,300));process.exit(3)}const rd=d.reading||{};const rev=rd.ownerRevision||(rd.segments&&rd.segments.owner&&rd.segments.owner.revision)||null;if(typeof rev!=="string"||!rev){console.error("NOT-EVALUATED: the reading names no repair revision, so repair-presence cannot be judged");process.exit(3)}const a=cp.spawnSync("git",["merge-base","--is-ancestor",rev,"HEAD"],{encoding:"utf8"});if(a.status!==0&&a.status!==1){console.error("NOT-EVALUATED: ancestry of the repair revision is undecidable");process.exit(3)}const inTree=a.status===0;if(d.state==="repair-not-ready"&&inTree){console.error("UNMET: the declared repair revision "+rev.slice(0,12)+" is already an ancestor of HEAD, yet the handoff still reports repair-not-ready with nextAction="+String(d.nextAction)+" — the state cannot distinguish a repair ABSENT from this tree from a repair PRESENT whose shipped codec has since advanced past it");process.exit(1)}console.log(JSON.stringify({state:d.state,nextAction:d.nextAction,repairInTree:inTree,revision:rev.slice(0,12)}))'` ⇒ Exit 0 only when a repair revision that is already in this tree is never reported repair-not-ready; it exits 1 today (c23ca3a9 is an ancestor of HEAD while the state still says repair-not-ready), and a correct fix makes the two situations distinguishable rather than loosening the codec equality.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/report/run-store/run-repair-links.ts`
- `packages/quay/src/report/run-store/types.ts`
- `scripts/analysis/report-failed-run-repair-handoff.mjs`
- `plugin/scripts/driver-runtime.ts`
- `plugin/probes/meta-driver.md`
- `plugin/test/report-failed-run-repair-handoff.test.mjs`
- `tasks/gap-meta-evaluatereportrepairlink.md`

## ADR-007 暗轴读数
- L_D archguard: cycles=0 maxScc=1 evaluated=true scope=packages/quay/src scopeKey=125bab17 tree=f3b18d2730 (analyze 2027-01-02 on this task's worktree; 本 diff 不新增跨目录依赖边——新状态只是同一目录内 types.ts / run-repair-links.ts 的既有词表与判定分支)
