---
id: gap-meta-probe-write-guard
title: probe-write-guard must not void a whole meta-driver round when another
  driver writes a tracked task file during the probe
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
The FILE-ONLY guard treats any newly-dirty tracked file between its before/after snapshots as the probe's own write, so a legitimate task-file write by a concurrent driver voids the entire meta round (drivers.meta.lastRoundOutcome=failed, consecutiveFailedRounds=2; the recorded violation was tasks/gap-ac1024-role-carrier-criterion-address-binding.md, a task another mechanism owns) and every proposal/decision/task from that round is silently dropped.

本轮读数（drivers.meta.consecutiveFailedRounds）= `2`，采于 2026-12-20T19:49:13Z，由 meta-driver 机械采集。
⚠️ 机制词 `probe-write-guard` 命中【已完成】任务：gap-ac214-upgrade-face-refresh-and-mechanical-freshness-trigger.md[done]、gap-c-quote-sibling-path-emitters-unswept.md[done]、gap-meta-driver-snapshot-tracked-changes-reference-error.md[done]、gap-productize-deep-semantic-dedup-scan-routine.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node -e "const fs=require('fs'),cp=require('child_process');const t='plugin/test/probe-write-guard-concurrent-writer.test.mjs';if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the attribution witness has not been produced');process.exit(3)}const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:67108864});const o=String(r.stdout||'');if(r.status!==0){console.error('witness red exit '+r.status+'\n'+o.slice(-1500));process.exit(1)}if(!/# Subtest: .*concurrent/i.test(o)){console.error('no concurrent-writer arm: the round-voiding clause is asserted, not measured');process.exit(1)}const subs=(o.match(/# Subtest: /g)||[]).length;if(subs<2){console.error('only '+subs+' subtest(s) — the witness must carry both the concurrent-writer arm and a probe-write negative arm');process.exit(1)}if(!/(probe'?s own write|negative control|negative arm)/i.test(o)){console.error('no negative arm: a write actually made by the probe is not shown to still be rejected');process.exit(1)}console.log(JSON.stringify({witness:t,subtests:subs,ok:true}))"` ⇒ A concurrent driver's task-file write during the probe spawn leaves the round's proposals/decisions/tasks intact, while a write actually made by the probe still voids the round; both behaviours are witnessed by a green test run.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/probe-write-guard.ts`
- `plugin/scripts/meta-driver.ts`
- `plugin/test/probe-write-guard-concurrent-writer.test.mjs`
- `tasks/gap-meta-probe-write-guard.md`