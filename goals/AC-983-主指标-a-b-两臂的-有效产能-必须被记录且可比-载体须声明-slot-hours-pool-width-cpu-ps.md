---
id: AC-983
title: 主指标 A/B 两臂的【有效产能】必须被记录且可比：载体须声明 slot-hours / pool width / CPU
  PSI，并在声明不可比时不得把吞吐差异归因于改动
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  p='.quay/throughput-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('carrier
  not evaluated — unreadable throughput carrier:
  '+e.message);process.exit(3)}const cp=require('child_process');const
  pb=d&&d.producerBinding,decl=pb&&pb.producerSha;let disk=null;for(const q of
  [(d&&typeof d.root==='string'&&d.root)||null,'.'].filter(Boolean)){try{const
  h=cp.execFileSync('git',['-C',q,'hash-object','plugin/scripts/throughput-ab.t\
  s'],{encoding:'utf8',stdio:['ignore','pipe','ignore']}).trim();if(/^[0-9a-f]{\
  40}$/.test(h)){disk=h;break}}catch(e){}}if(typeof
  decl!=='string'||!/^[0-9a-f]{40}$/.test(decl)||disk===null){console.error('ca\
  rrier not evaluated — producer binding
  unreadable');process.exit(3)}if(decl!==disk){console.error('carrier not
  evaluated — carrier written by throughput-ab@'+decl.slice(0,12)+' but on-disk
  producer is '+disk.slice(0,12)+' -> re-measure before
  judging');process.exit(3)}const num=v=>typeof
  v==='number'&&Number.isFinite(v);const cap=d.effectiveCapacity;const
  ne=[],bad=[];if(!cap||typeof cap!=='object')ne.push('carrier has no
  effectiveCapacity block => the two arms load/slot capacity is not recorded, so
  a landed tasks/h difference cannot be separated from a capacity
  difference');const e=(cap&&typeof
  cap==='object')?cap:{};if(e.evaluated!==true)ne.push('effectiveCapacity.evalu\
  ated='+JSON.stringify(e.evaluated)+' (a not-evaluated capacity must not read
  as a comparable arm)');const arms=e.arms||{};for(const n of
  ['baseline','candidate']){const a=arms[n];if(!a||typeof
  a!=='object'){ne.push('effectiveCapacity.arms.'+n+'
  missing');continue}for(const k of
  ['slotHours','poolWidthP50','cpuPsiAvg10'])if(!num(a[k]))ne.push('effectiveCa\
  pacity.arms.'+n+'.'+k+'='+JSON.stringify(a[k])+' is not numeric (null is not
  0)');if(num(a.slotHours)&&!(a.slotHours>0))ne.push('effectiveCapacity.arms.'+\
  n+'.slotHours must be > 0')}if(ne.length){console.error('carrier not evaluated
  — '+ne.join(' | '));process.exit(3)}const
  ratio=arms.candidate.slotHours/arms.baseline.slotHours;if(!num(e.slotHoursRat\
  io))ne.push('effectiveCapacity.slotHoursRatio not numeric');else
  if(Math.abs(e.slotHoursRatio-ratio)>1e-6*Math.max(1,Math.abs(ratio)))bad.push\
  ('effectiveCapacity.slotHoursRatio='+e.slotHoursRatio+' disagrees with the two
  arms recomputed
  '+ratio);if(['comparable','not-comparable'].indexOf(e.verdict)<0)bad.push('ef\
  fectiveCapacity.verdict='+JSON.stringify(e.verdict)+' (must be
  comparable|not-comparable)');const
  claimsCapacityEffect=num((d.bootstrap||{}).pointEstimate)||num(((d.complexity\
  ||{}).relativeImprovement));if(e.verdict==='not-comparable'&&claimsCapacityEf\
  fect)bad.push('carrier attributes a throughput effect to the change while
  declaring the arms not capacity-comparable (slotHours ratio
  '+ratio.toFixed(3)+') => the effect is confounded, not
  measured');if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({verdict:e.verdict,slotHoursRa\
  tio:+ratio.toFixed(3),arms:arms}))\""
expect: The carrier declares each arm's effective capacity (slot-hours, pool
  width P50, CPU PSI avg10) with a slot-hours ratio the criterion recomputes
  from the arms, plus an explicit comparable|not-comparable verdict; a carrier
  that claims a throughput effect (bootstrap.pointEstimate /
  complexity.relativeImprovement) while declaring the arms not
  capacity-comparable FAILS, and a missing capacity block is not-evaluated (exit
  3) rather than a pass.
origin: "AC-975's own failure reason this round: candidate 0.4636 landed/h vs
  baseline 0.9167 landed/h at changedLines/>200 (ratio 0.506), same direction on
  touches/1-3, while AC-968 fails with 'improvement CI lower bound not > 0'.
  Nothing in the carrier says how much effective capacity each window ran with,
  and none of the 24 criteria (AC-957..AC-982) reads a per-arm capacity parity:
  AC-965 (FLEET-CONCURRENCY, achieved) is a static profile scan, AC-975 matches
  on code-complexity axes only, AC-970 constrains window disjointness, AC-971
  freshness, AC-977 producer identity. GOAL-919's pending branch (extend window
  / refreeze baseline / declare not-achieved) turns exactly on whether the
  candidate arm was capacity-starved, so this is the reading that decision
  lacks. No threshold is invented: the carrier declares comparability and the
  criterion enforces consistency with its own claims. Purely additive — no
  existing AC is retired by this proposal."
activatedAt: 2026-12-13T22:03:05.862Z
statusLog:
  - at: 2026-12-13T22:03:05.862Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-14T03:03:36.581Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-13T22:03:05.862Z
timeoutMs: 90000
---
