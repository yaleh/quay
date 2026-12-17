---
id: AC-993
title: GOAL-920 的报告载体必须证明「可复用的 section-level 语义抽取」真实发生：hit>0 且分节口径闭合、命中绑定唯一
  snapshot 与唯一 contract/canonicalization/prompt 命名空间
status: achieved
kind: criterion
goal: GOAL-920
criterion: "node -e \"const fs=require('fs');const
  p='.quay/report-goal-920.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable report carrier: '+e.message);process.exit(3)}const
  m=d.maintenance,c=d.report||{},ct=c.contract||{};if(!m||typeof
  m!=='object'){console.error('carrier not evaluated — no maintenance
  block');process.exit(3)}const isInt=v=>typeof
  v==='number'&&Number.isFinite(v)&&Number.isInteger(v);const
  ne=[],bad=[];for(const k of
  ['sections','hit','miss','deferred','tombstoned','dangling'])if(!isInt(m[k]))\
  ne.push('maintenance.'+k+'='+JSON.stringify(m[k])+' is not an integer (a
  not-evaluated counter must not read as reuse)');if(typeof
  m.semanticCoverage!=='number'||!Number.isFinite(m.semanticCoverage))ne.push('\
  maintenance.semanticCoverage='+JSON.stringify(m.semanticCoverage));for(const k
  of ['canonicalizationVersion','extractionContract','promptSchema'])if(typeof
  ct[k]!=='string'||ct[k].trim()==='')ne.push('report.contract.'+k+' missing =>
  a hit cannot be attributed to one extraction namespace');if(typeof
  c.snapshotHash!=='string'||c.snapshotHash.trim()==='')ne.push('report.snapsho\
  tHash missing => a hit cannot be attributed to one frozen
  snapshot');if(ne.length){console.error('carrier not evaluated — '+ne.join(' |
  '));process.exit(3)}if(m.hit+m.miss+m.deferred+m.tombstoned+m.dangling!==m.se\
  ctions)bad.push('section accounting does not close:
  hit+miss+deferred+tombstoned+dangling='+(m.hit+m.miss+m.deferred+m.tombstoned\
  +m.dangling)+' != sections='+m.sections);const
  cov=m.sections===0?1:m.hit/m.sections;if(Math.abs(m.semanticCoverage-cov)>1e-\
  9)bad.push('maintenance.semanticCoverage='+m.semanticCoverage+' disagrees with
  hit/sections='+cov.toFixed(6));if(!(m.hit>0))bad.push('no section was served
  from the extraction cache: hit='+m.hit+' of '+m.sections+' (miss='+m.miss+',
  deferred='+m.deferred+') => the report was rebuilt from raw section text, so
  GOAL-920 exit condition 2 (regenerate only semantic misses, from reusable
  extraction) is not established');if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({sections:m.sections,hit:m.hit\
  ,miss:m.miss,semanticCoverage:m.semanticCoverage}))\""
expect: The carrier proves at least one section was served from the extraction
  cache, that every section is accounted for
  (hit+miss+deferred+tombstoned+dangling == sections), and that the hit is bound
  to one frozen snapshotHash under one canonicalization/extraction/prompt
  namespace — i.e. GOAL-920's reusable-extraction proposition is measured, not
  assumed.
origin: The carrier AC-989's own criterion reads, .quay/report-goal-920.json,
  reports maintenance.hit=0, miss=12204, deferred=15, sections=12219,
  semanticCoverage=0, and the two most recent runs (rep-20261216T190857Z-f83498
  and rep-20261216T192944Z-40b112, 20 min apart) are identical — so no
  extraction is ever reused; semanticCoverage is defined as hit/sections at
  packages/quay/src/report/report-map-reduce.ts:225. All four GOAL-920 ACs still
  pass in this round's criteria because AC-989 asserts only the maintenance
  booleans (allTasks/incrementalDirtySections/fullHistory/citationsValidated),
  and no GOAL-920 AC covers exit condition 2. Corroborated by the goal driver's
  own sufficiency fact for GOAL-920 reading `insufficient`
  (.quay/goal-round.jsonl, 2026-12-17T00:14:59Z round).
activatedAt: 2026-12-17T00:53:38.599Z
statusLog:
  - at: 2026-12-17T00:53:38.599Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-17T07:36:53.505Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-17T00:53:38.599Z
---
