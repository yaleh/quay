---
id: gap-meta-readaccostcalibration
title: AC-1087 成本校准载体的缺席必须可归因：生产者记录失败原因，check 不得把
  absent/unreadable/foreign-schema 折成一个 cause
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1087
---
## Finding
AC-1087's carrier `.quay/goal-ac-cost-calibration.json` has been dark for 6 consecutive rounds while the goal driver runs `check --stale-pass --sweep` every round; the producer swallows the open failure (`catch { acCostCal = null }`, goal-store-sweep.ts:162-166) and the checker reports one lumped CAUSE, so no layer can say why the carrier is not there.

本轮读数（drivers.goal.running）= `true`，采于 2026-12-27T21:18:59Z，由 meta-driver 机械采集。
涉及机制关键词：`readAcCostCalibration`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e "const cp=require('child_process');const r=cp.spawnSync(process.execPath,['--no-warnings','--experimental-strip-types','plugin/scripts/goal-ac-cost-calibration-check.ts','--root','.','--json'],{encoding:'utf8'});const err=String(r.stderr||'');if(r.status===0||r.status===1){console.log(JSON.stringify({carrierRead:true,exit:r.status}));process.exit(0)}if(r.status!==3){console.error('not a reading: exit '+r.status+' '+err.trim());process.exit(1)}const m=/^CAUSE=(\\S+)/m.exec(err);if(!m){console.error('exit 3 without a CAUSE');process.exit(1)}const cause=m[1];if(!/(carrier-absent|carrier-unreadable|carrier-foreign-schema|carrier-torn)/.test(cause)){console.error('CAUSE '+cause+' still collapses absent/unparseable/foreign-schema into one state');process.exit(1)}if(/absent/.test(cause)&&!/^PRODUCER=/m.test(err)){console.error('carrier-absent carries no producer-recorded failure: '+err.trim());process.exit(1)}console.log(JSON.stringify({cause}))"` ⇒ Either the calibration carrier becomes readable (checker exits 0/1), or the not-evaluated cause names WHICH carrier state it is and, when absent, carries the producer's recorded failure — a dark instrument must report why, not one lumped cause.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/goal-ac-cost-calibration.ts`
- `packages/quay/src/core/goal-store-sweep.ts`
- `packages/quay/src/core/goal-store-types.ts`
- `plugin/scripts/goal-ac-cost-calibration-check.ts`
- `plugin/test/goal-ac-cost-calibration-check.test.mjs`
- `tasks/gap-meta-readaccostcalibration.md`