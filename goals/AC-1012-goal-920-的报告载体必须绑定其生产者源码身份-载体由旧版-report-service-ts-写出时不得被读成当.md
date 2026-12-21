---
id: AC-1012
title: GOAL-920 的报告载体必须绑定其生产者源码身份：载体由旧版 report-service.ts 写出时不得被读成当前读数
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs'),cp=require('child_process');const
  C='.quay/report-goal-920.json';let
  d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVA\
  LUATED: report carrier unreadable: '+e.message);process.exit(3)}const
  b=d.producerBinding;if(!b||typeof b!=='object'){console.error('UNMET: report
  carrier declares no producerBinding — a carrier written before
  packages/quay/src/report/report-goal-carrier.ts changed is indistinguishable
  from a
  current one');process.exit(1)}let
  disk=null;try{disk=cp.execFileSync('git',['hash-object','packages/quay/src/re\
  port/report-goal-carrier.ts'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).\
  trim()}catch(e){}if(typeof
  b.producerSha!=='string'||!/^[0-9a-f]{40}$/.test(b.producerSha)||disk===null)\
  {console.error('NOT-EVALUATED: producer identity unreadable:
  producerSha='+JSON.stringify(b.producerSha)+',
  on-disk='+JSON.stringify(disk));process.exit(3)}if(b.producerSha!==disk){cons\
  ole.error('UNMET: carrier was written by
  report-goal-carrier.ts@'+b.producerSha.slice(0,12)+' but the producer on disk is
  '+disk.slice(0,12)+' — re-run the refresh routine before judging any AC
  against
  it');process.exit(1)}console.log(JSON.stringify({producerSha:disk.slice(0,12)\
  ,bound:true}))\""
expect: The GOAL-920 carrier carries a producerBinding whose producerSha equals
  the on-disk hash of report-service.ts, so a carrier older than a producer
  change exits 1 instead of being read as current.
origin: "Measured this round: .quay/report-goal-920.json was generated
  2026-12-20T00:01:51Z with keys
  (schema,goal,generatedAt,runId,reportId,evaluated,reason,refreshIntervalMinut\
  es,maintenance,report,delivery) — no producerBinding — while the producer that
  writes the states block AC-1006 reads landed at 2026-12-20T03:52:28+0800
  (commit 1c45623c8, packages/quay/src/report/report-service.ts). AC-1006
  (divergences) therefore reports 'states block absent' against a carrier 3.8h
  older than the fix, and no mechanism can tell that apart from a real absence.
  The same invariant already exists on sibling carriers — AC-977/AC-982 bind
  .quay/throughput-ab.json to plugin/scripts/throughput-ab.ts, AC-1002/AC-994
  bind the cold-start carrier to plugin/scripts/coldstart-warmup-carrier.ts — so
  this closes GOAL-920's own carrier against the same test."
activatedAt: 2026-12-20T05:09:02.432Z
statusLog:
  - at: 2026-12-20T05:09:02.432Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-20T19:52:23.194Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-20T05:09:02.432Z
---
