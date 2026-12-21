---
id: AC-1030
title: GOAL-920 的生产载体必须自带 goal 级结论：evaluated goalOutcome（verdict + notMet + 有界
  continue 预算），使 goal driver 的目标级处置对不止 GOAL-918 生效
status: draft
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs');const
  C='.quay/report-goal-920.json';let
  d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable GOAL-920 carrier:
  '+e.message);process.exit(3)}const field=(t,k)=>{for(const l of
  t.split(String.fromCharCode(10))){if(l.startsWith(k+': '))return
  l.slice(k.length+2).trim()}return null};let
  acs;try{acs=fs.readdirSync('goals').filter(f=>f.startsWith('AC-')&&f.endsWith\
  ('.md')).map(f=>fs.readFileSync('goals/'+f,'utf8')).filter(t=>field(t,'goal')\
  ==='GOAL-920')}catch(e){console.error('carrier not evaluated — goal store
  unreadable:
  '+e.message);process.exit(3)}if(acs.length===0){console.error('carrier not
  evaluated — no GOAL-920 AC records found');process.exit(3)}const
  active=acs.filter(t=>field(t,'status')==='active').map(t=>field(t,'id')).filt\
  er(Boolean);const o=d.goalOutcome;const bad=[];if(!o||typeof
  o!=='object'){bad.push('carrier has no goalOutcome block while
  '+active.length+' AC(s) are active ('+active.join(',')+'): the goal has no
  goal-level conclusion to adjudicate
  on')}else{if(o.evaluated!==true)bad.push('goalOutcome.evaluated='+JSON.string\
  ify(o.evaluated));if(o.goal!=='GOAL-920')bad.push('goalOutcome.goal='+JSON.st\
  ringify(o.goal));if(['achieved','continue','not-achieved'].indexOf(o.verdict)\
  <0)bad.push('goalOutcome.verdict='+JSON.stringify(o.verdict));const
  nm=Array.isArray(o.notMet)?o.notMet.map(String):null;if(nm===null)bad.push('g\
  oalOutcome.notMet is not an array');else for(const a of
  active)if(nm.indexOf(a)<0)bad.push('goalOutcome.notMet omits active
  '+a);if(o.verdict==='achieved'&&active.length>0)bad.push('goalOutcome.verdict\
  =achieved while '+active.length+' AC(s) are
  active');if(o.verdict==='continue'){const
  b=o.continueBudget;if(!b||!Number.isInteger(b.consecutiveRounds)||!Number.isI\
  nteger(b.maxConsecutiveRounds)||!(b.maxConsecutiveRounds>=1))bad.push('goalOu\
  tcome.verdict=continue without a bounded continueBudget');else
  if(b.consecutiveRounds>b.maxConsecutiveRounds)bad.push('continue budget
  exhausted '+b.consecutiveRounds+'/'+b.maxConsecutiveRounds+' — the carrier
  must record an adjudication instead of repeating
  continue')}if(o.verdict==='not-achieved'&&(typeof
  o.reason!=='string'||o.reason.replace(/\\\\s/g,'').length<8))bad.push('not-ac\
  hieved without a substantive reason')}if(bad.length){console.error(bad.join('
  |
  '));process.exit(1)}console.log(JSON.stringify({goal:'GOAL-920',verdict:o.ver\
  dict,activeAcs:active.length}))\""
expect: GOAL-920's production carrier answers the goal-level question in one
  place (evaluated verdict, every still-active AC named in notMet, a bounded
  continue budget that cannot silently repeat), so goalOutcomeDisposition —
  today GOAL-918-only — resolves for this goal too, instead of achievement being
  inferable only by enumerating per-AC verdicts.
origin: "readings: `goals` lists 3 active goals (GOAL-918, GOAL-920, GOAL-923)
  while `goalOutcomeDisposition.goal` resolves to GOAL-918 only; every goal-ring
  disposition record in `.quay/goal-round.jsonl` names GOAL-918, and
  `.quay/report-goal-920.json` plus `.quay/report-goal-920-coldstart.json` carry
  no `goalOutcome` key at all (keys:
  schema/goal/generatedAt/runId/reportId/evaluated/reason/refreshIntervalMinute\
  s/producerBinding/maintenance/report/delivery/states). CLAUDE.md's quay
  semantics require goal achievement to be adjudicated independently of
  child-task status, and for 2 of 3 active goals the goal level has no carrier
  to adjudicate. This extends AC-981's shape (which pinned it for GOAL-918)
  without superseding it — AC-981 governs a different goal's carrier and stays
  as is."
---
