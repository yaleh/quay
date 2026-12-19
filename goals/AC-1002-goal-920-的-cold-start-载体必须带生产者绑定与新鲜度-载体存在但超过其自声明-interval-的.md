---
id: AC-1002
title: GOAL-920 的 cold-start 载体必须带生产者绑定与新鲜度：载体存在但超过其自声明 interval 的 2×
  未刷新时，不得被读成当前证据（否则一次 --run 可让 AC-994 永久为绿）
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs'),cp=require('child_process');const
  p='.quay/report-goal-920-coldstart.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable cold-start carrier:
  '+e.message);process.exit(3)}const b=d&&d.producerBinding;if(!b||typeof
  b!=='object'){console.error('carrier not evaluated — no producerBinding: a
  one-shot run cannot be told apart from a live routine');process.exit(3)}let
  disk=null;try{disk=cp.execFileSync('git',['hash-object','plugin/scripts/colds\
  tart-warmup-carrier.ts'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).\
  trim()}catch(e){}if(typeof
  b.producerSha!=='string'||!/^[0-9a-f]{40}$/.test(b.producerSha)||disk===null)\
  {console.error('carrier not evaluated — producer identity unreadable:
  producerSha='+JSON.stringify(b.producerSha)+',
  on-disk='+JSON.stringify(disk));process.exit(3)}if(b.producerSha!==disk){cons\
  ole.error('carrier not evaluated — written by
  coldstart-warmup-carrier@'+b.producerSha.slice(0,12)+' but the producer on
  disk is '+disk.slice(0,12)+' -> re-measure before
  judging');process.exit(3)}const bad=[];if(typeof
  b.producedBy!=='string'||b.producedBy.trim()==='')bad.push('producerBinding.p\
  roducedBy
  missing');if(!Number.isFinite(b.intervalMinutes)||!(b.intervalMinutes>0))bad.\
  push('producerBinding.intervalMinutes='+JSON.stringify(b.intervalMinutes)+'
  declares no refresh cadence');const
  t=Date.parse(b.producedAt);if(!Number.isFinite(t))bad.push('producerBinding.p\
  roducedAt is not parseable');if(bad.length){console.error('carrier not
  evaluated — '+bad.join(' | '));process.exit(3)}const
  ageMin=(Date.now()-t)/60000;if(!(ageMin<=b.intervalMinutes*2)){console.error(\
  'cold-start carrier is '+ageMin.toFixed(0)+'min old, beyond 2x its declared
  '+b.intervalMinutes+'min interval: the routine stopped refreshing it, so
  AC-994 is reading a stale
  snapshot');process.exit(1)}console.log(JSON.stringify({producer:b.producedBy,\
  ageMinutes:+ageMin.toFixed(1),intervalMinutes:b.intervalMinutes}))\""
expect: AC-994's carrier is only counted as current evidence when it names the
  coldstart producer's own source sha (matching the on-disk producer), a
  producer name, and a producedAt inside 2× the interval the carrier itself
  declares; a carrier refreshed once and then abandoned, or one written by an
  older producer, reads as failing/not-evaluated instead of silently passing.
origin: "AC-994 is the only AC naming `.quay/report-goal-920-coldstart.json`
  (grep of `goals/*.md`), and its criterion checks content only — no producer
  binding and no age bound — while the sibling carriers of the same family all
  got that guard: AC-991 (`report-goal-920.json`: `refreshIntervalMinutes` +
  `generatedAt` age ≤ 2×), AC-1000 (`ready-pool-apply-overhead-ab.json`:
  `producerBinding.producedBy/intervalMinutes/producedAt` + probe spec),
  AC-978/AC-977 (`throughput-ab.json`: interval + `producerSha`). The reading
  this round shows the hazard is live, not hypothetical: AC-994 `status: active`
  / `verdict: not-evaluated` for 24 consecutive rounds on absent bytes, and the
  mechanism (`plugin/scripts/coldstart-carrier-routine.ts`) demonstrably exists
  with a 1440-minute default interval, so a single write would satisfy the
  current criterion indefinitely with no freshness consumer left to notice a
  stopped routine. Purely additive: it does not replace AC-994's content checks,
  which this criterion does not measure."
activatedAt: 2026-12-19T18:32:59.494Z
statusLog:
  - at: 2026-12-19T18:32:59.494Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-19T19:38:37.778Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-19T18:32:59.494Z
---
