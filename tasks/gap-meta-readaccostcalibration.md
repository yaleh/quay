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

## Acceptance Criteria
- [x] `node -e "const cp=require('child_process');const r=cp.spawnSync(process.execPath,['--no-warnings','--experimental-strip-types','plugin/scripts/goal-ac-cost-calibration-check.ts','--root','.','--json'],{encoding:'utf8'});const err=String(r.stderr||'');if(r.status===0||r.status===1){console.log(JSON.stringify({carrierRead:true,exit:r.status}));process.exit(0)}if(r.status!==3){console.error('not a reading: exit '+r.status+' '+err.trim());process.exit(1)}const m=/^CAUSE=(\\S+)/m.exec(err);if(!m){console.error('exit 3 without a CAUSE');process.exit(1)}const cause=m[1];if(!/(carrier-absent|carrier-unreadable|carrier-foreign-schema|carrier-torn)/.test(cause)){console.error('CAUSE '+cause+' still collapses absent/unparseable/foreign-schema into one state');process.exit(1)}if(/absent/.test(cause)&&!/^PRODUCER=/m.test(err)){console.error('carrier-absent carries no producer-recorded failure: '+err.trim());process.exit(1)}console.log(JSON.stringify({cause}))"` ⇒ Either the calibration carrier becomes readable (checker exits 0/1), or the not-evaluated cause names WHICH carrier state it is and, when absent, carries the producer's recorded failure — a dark instrument must report why, not one lumped cause.
  - 实跑（2026-12-28，本任务 worktree）：判据脚本 exit 0，输出 `{"cause":"carrier-absent"}`；stderr 三行为 `NOT-EVALUATED: … does not exist (ENOENT)` / `CAUSE=carrier-absent` / `PRODUCER=none-recorded (…)` —— 状态被点名，且 producer 那行明说「没有任何生产尝试记录过失败」。
  - 生产路径实证（同 worktree 代码 + 本仓 310MB 真 ledger 的只读副本根，⛔ 未写主检出）：`goal check --stale-pass --sweep --budget 0` 在 `QUAY_GOAL_ACCEPTANCE_ACTIVE=1`（本环境实测的泄漏值，正是 6 轮全暗的成因）下 `sweep.refused:true`，但载体仍被写出 `ledgerBytesScanned=310206141`；随后 checker 在 407 条 AC 记录 / 157 条被判 AC 上 **exit 0**（`measured=143 undeclaredKill=0 over60=0`）。
  - 取假证据：把 `acCostCalibrationCause` 改回单一 `carrier-missing-or-unreadable` ⇒ 5 条状态臂红；把载体 catch-up 放回重入闸之下 ⇒ guard 臂红（`the pure-read carrier catch-up must run ABOVE the criterion re-entrancy guard`）；旧实现（主检出实测）给 `CAUSE=carrier-missing-or-unreadable`，判据红。

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
  - 实跑与两组负控制见上一条的证据行；`plugin/test/goal-ac-cost-calibration-check.test.mjs` 17 条全绿，其中 7 条是本任务新增（absent+recorded failure / absent+none-recorded / torn / foreign-schema / unreadable / producer-record 生命周期 / 重入闸下仍折叠）。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制
  - 修的是既有机制的两处，⚠️ 没有新载体、没有第二个生产者：①`goal-ac-cost-calibration.ts` —— 读侧从 `null` 折叠改为 `readAcCostCalibrationState` 的四态枚举（absent/unreadable/torn/foreign-schema，各带证据），并让生产失败记录在生产载体旁的 `.quay/goal-ac-cost-calibration.producer.json`（同模块写读，成功写入即清除，⛔ 陈旧原因不得冒充当前原因）；②`goal-store-sweep.ts` —— 把**纯读**的载体 catch-up 提到判据重入闸之上（原位置：guard 命中即整段跳过），生产失败改记 stage/error/code，不再 `catch {}` 吞掉。
  - 附带读数（**不在本任务范围，未修**）：当 `QUAY_GOAL_ACCEPTANCE_ACTIVE=1` 从宿主环境泄漏进 goal driver 的进程树时，轮转本身每轮被拒 —— 实测 `sweep.refused:true` ∧ `rotation.sweptEver=0`（973k 事件台账里从未轮转过一次）。这是 AC-242 轮转的独立缺陷；本任务只保证 NO-AC-1087 载体折叠不再被它牵连，未改动闸本身（改闸语义属于另一条任务）。

## Touches
- `packages/quay/src/core/goal-ac-cost-calibration.ts`
- `packages/quay/src/core/goal-store-sweep.ts`
- `packages/quay/src/core/goal-store-types.ts`
- `plugin/scripts/goal-ac-cost-calibration-check.ts`
- `plugin/test/goal-ac-cost-calibration-check.test.mjs`
- `tasks/gap-meta-readaccostcalibration.md`

## 暗轴（ADR-007）
- L_D import-graph-check: files=813 edges=2672 valueSccs=0 typeSccs=0 reverseEdges=0 kernelViolations=0 gateLayerViolations=0 retiredShimHits=0（`node --no-warnings --experimental-strip-types plugin/scripts/import-graph-check.ts --root .` 本任务 worktree 实跑 exit 0，2026-12-28）
- L_G 该轴仍暗,理由:本任务只在既有 carrier 模块内新增读状态与失败记录、并把纯读折叠上移，未新增或移动模块、依赖边与载体路径（唯一新文件是同一模块写读的失败旁注），L_G 图对本 diff 无增量。
