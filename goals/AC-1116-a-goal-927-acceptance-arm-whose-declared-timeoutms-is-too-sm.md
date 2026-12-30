---
id: AC-1116
title: A GOAL-927 acceptance arm whose declared timeoutMs is too small to run
  must be reported as uncalibrated, and a run SIGKILLed at its own bound must
  never count as a verdict
status: active
kind: criterion
goal: GOAL-927
criterion: "node -e 'const fs=require(\"fs\");const
  NL=String.fromCharCode(10);let raw=\"\";try{const
  fd=fs.openSync(\".quay/gate-events.jsonl\",\"r\");const
  st=fs.fstatSync(fd);const len=Math.min(st.size,4*1024*1024);const
  buf=Buffer.alloc(len);fs.readSync(fd,buf,0,len,st.size-len);fs.closeSync(fd);\
  raw=buf.toString(\"utf8\")}catch(e){console.error(\"NOT-EVALUATED: gate-event
  carrier unreadable: \"+e.message);process.exit(3)}const decl={};for(const f of
  fs.readdirSync(\"goals\")){if(!/^AC-.*[.]md$/.test(f))continue;const
  t=fs.readFileSync(\"goals/\"+f,\"utf8\");if(!/^goal:[
  \\\\t]*GOAL-927$/m.test(t))continue;const id=(t.match(/^id:[
  \\\\t]*(AC-[0-9]+)/m)||[])[1];const tm=(t.match(/^timeoutMs:[
  \\\\t]*([0-9]+)/m)||[])[1];if(id&&tm)decl[id]=Number(tm)}const
  ids=Object.keys(decl);if(ids.length===0){console.error(\"NOT-EVALUATED: no
  GOAL-927 AC declares a timeoutMs, so no GOAL-927 bound can be
  calibrated\");process.exit(3)}const maxBy={},kills=new Set();for(const l of
  raw.split(NL)){let
  r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!==\"goal\")continue;const
  id=r.item_id;if(typeof id!==\"string\"||decl[id]===undefined)continue;const
  p=r.payload||{};if(Number.isFinite(p.durationMs)&&p.durationMs>0&&!(maxBy[id]\
  >=p.durationMs))maxBy[id]=p.durationMs;if(p.cause===\"spawn\")kills.add(id)}c\
  onst bad=new Set();for(const id of
  Object.keys(maxBy)){if(maxBy[id]>decl[id]*0.6)bad.add(id+\" measured
  \"+maxBy[id]+\"ms = \"+Math.round(100*maxBy[id]/decl[id])+\"% of its declared
  \"+decl[id]+\"ms, so the declaration is a label, not a calibrated
  bound\")}for(const id of kills)bad.add(id+\" carries a run SIGKILLed at its
  own bound (cause spawn) - that run is not a
  verdict\")if(bad.size){console.error(\"UNMET: \"+bad.size+\" GOAL-927 arm(s)
  uncalibrated or killed at their own bound: \"+[...bad].join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({declared:ids.length,measured\
  :Object.keys(maxBy).length,killed:[...kills]}))'"
expect: Every GOAL-927 arm's longest measured run stays at or below 60% of its
  declared timeoutMs and no arm shows a run killed at its own bound; an
  unreadable carrier or zero declared bounds exits 3 instead of passing.
origin: "criteria: AC-1065 (spawn timeout after 45000ms), AC-1068 (30000ms),
  AC-1069 (45000ms) and AC-1097 (75000ms) are all not-evaluated with cause
  `spawn` this round, and timeSeries shows AC-1065/AC-1068/AC-1069 each held
  `pass` for 22 consecutive rounds before it; AC-1059 — the GOAL-927 arm that
  measured exactly bound-vs-measured-cost — is `superseded` by AC-1110, whose
  criterion judges gitignored-carrier decidability at the judging root, not
  calibration, so the calibration ground has no live owner for GOAL-927; AC-1064
  only requires a bound to be DECLARED and passes on the very records that were
  killed; AC-1050 proves the reading works but its criterion tests `goal:
  GOAL-918` only."
activatedAt: 2026-12-30T20:20:22.751Z
statusLog:
  - at: 2026-12-30T20:20:22.751Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-30T20:20:22.751Z
---
