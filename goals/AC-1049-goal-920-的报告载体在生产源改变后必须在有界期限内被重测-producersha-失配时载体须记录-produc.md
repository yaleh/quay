---
id: AC-1049
title: GOAL-920 的报告载体在生产源改变后必须在有界期限内被重测：producerSha 失配时载体须记录 producerStaleSince
  且不得超过 2× 声明间隔
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs'),cp=require('child_process');const
  C='.quay/report-goal-920.json';let
  d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVA\
  LUATED: report carrier unreadable: '+e.message);process.exit(3)}const
  b=d&&d.producerBinding;if(!b||typeof
  b!=='object'){console.error('NOT-EVALUATED: no producerBinding — a one-shot
  carrier cannot be told apart from a live one');process.exit(3)}let
  disk=null;try{disk=cp.execFileSync('git',['hash-object','packages/quay/src/re\
  port/report-goal-carrier.ts'],{encoding:'utf8',stdio:['ignore','pipe','ignore\
  ']}).trim()}catch(e){}if(typeof
  b.producerSha!=='string'||!/^[0-9a-f]{40}$/.test(b.producerSha)||disk===null)\
  {console.error('NOT-EVALUATED: producer identity unreadable:
  producerSha='+JSON.stringify(b.producerSha)+',
  on-disk='+JSON.stringify(disk));process.exit(3)}if(b.producerSha===disk){cons\
  ole.log(JSON.stringify({bound:true,producerSha:disk.slice(0,12)}));process.ex\
  it(0)}const
  iv=b.intervalMinutes;if(!Number.isFinite(iv)||iv<=0){console.error('UNMET:
  carrier is producer-stale (carrier '+b.producerSha.slice(0,12)+' vs disk
  '+disk.slice(0,12)+') and declares no usable intervalMinutes, so the
  re-measure deadline is unbounded');process.exit(1)}const
  since=Date.parse(b.producerStaleSince);if(!Number.isFinite(since)){console.er\
  ror('UNMET: carrier is producer-stale (carrier '+b.producerSha.slice(0,12)+'
  vs disk '+disk.slice(0,12)+') and records no producerStaleSince, so a producer
  edit parks this AC in producer-stale with no due date');process.exit(1)}const
  ageMin=(Date.now()-since)/60000;if(!(ageMin<=iv*2)){console.error('UNMET:
  carrier has been producer-stale for '+ageMin.toFixed(0)+'min, beyond 2x the
  declared '+iv+'min interval — the refresh routine is not re-measuring; re-run
  it before judging any AC against this
  carrier');process.exit(1)}console.error('NOT-EVALUATED: producer-stale
  '+ageMin.toFixed(0)+'min of a '+iv+'min re-measure budget — re-measure due but
  not overdue');process.exit(3)\""
expect: Pass when the production carrier's producerSha equals the on-disk
  producer; not-evaluated only while a recorded producerStaleSince is inside 2×
  intervalMinutes (re-measure in flight); fail when the mismatch has no recorded
  deadline or has outlived 2× the declared interval.
origin: "criteria AC-1002 verdict=not-evaluated (\"carrier not evaluated —
  written by coldstart-warmup-carrier@4121fdaeda01 but the producer on disk is
  4d6f6fef6aa6\") and AC-1012 verdict=fail (\"carrier was written by
  report-goal-carrier.ts@5ef6ced8fb28 but the producer on disk is
  3366e148e0e1\"), with timeSeries goal:AC-1012:verdict count=1 value=fail
  showing both flipped this round on a producer edit. Neither AC bounds how long
  a producer-stale carrier may persist, and the wall-clock freshness reading
  (AC-991 pass, count 9 unchanged) goes on passing while producer identity is
  stale — so 'fresh' and 'produced by current code' are not the same reading,
  and no AC in GOAL-920 measures the difference with a deadline. Purely
  additive: it does not retire AC-1002/AC-1012 (retiring those remains a human
  decision)."
activatedAt: 2026-12-23T15:47:53.275Z
statusLog:
  - at: 2026-12-23T15:47:53.275Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-26T07:13:37.235Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-23T15:47:53.275Z
---
