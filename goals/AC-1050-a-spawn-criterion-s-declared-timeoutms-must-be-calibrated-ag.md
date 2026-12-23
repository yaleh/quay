---
id: AC-1050
title: "A spawn criterion's declared timeoutMs must be calibrated against
  measured cost, not merely declared: no GOAL-918 AC may run at more than 60% of
  its own bound"
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e 'const fs=require(\"fs\");const
  NL=String.fromCharCode(10);const p=\".quay/gate-events.jsonl\";let
  evs=[];try{const fd=fs.openSync(p,\"r\");const st=fs.fstatSync(fd);const
  len=Math.min(st.size,4*1024*1024);const
  buf=Buffer.alloc(len);fs.readSync(fd,buf,0,len,st.size-len);fs.closeSync(fd);\
  evs=buf.toString(\"utf8\").split(NL).slice(1)}catch(e){console.error(\"NOT-EV\
  ALUATED: gate-event carrier unreadable: \"+e.message);process.exit(3)}const
  rows=[];for(const l of evs){if(l.indexOf(\"goal\")<0)continue;let
  r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!==\"goal\")continue;if(type\
  of
  r.item_id!==\"string\"||!/^AC-\\d+/.test(r.item_id))continue;rows.push(r)}con\
  st tail=rows.slice(-400);if(tail.length===0){console.error(\"NOT-EVALUATED: no
  goal-gate events in the carrier tail\");process.exit(3)}const
  noDur=tail.filter(r=>!(r.payload&&Number.isFinite(r.payload.durationMs)&&r.pa\
  yload.durationMs>0));if(noDur.length){console.error(\"UNMET:
  \"+noDur.length+\" of \"+tail.length+\" goal-gate events carry no
  payload.durationMs, so a declared timeoutMs cannot be calibrated against the
  cost it is supposed to bound\");process.exit(1)}const maxBy={};for(const r of
  tail){const
  d=r.payload.durationMs;if(!(maxBy[r.item_id]>=d))maxBy[r.item_id]=d}const
  bad=[];let declared=0;for(const f of
  fs.readdirSync(\"goals\")){if(!/^AC-.*\\.md$/.test(f))continue;const
  t=fs.readFileSync(\"goals/\"+f,\"utf8\");if(!/^goal:[
  \\t]*GOAL-918$/m.test(t))continue;const id=(t.match(/^id:[
  \\t]*(AC-\\d+)/m)||[])[1];const tm=(t.match(/^timeoutMs:[
  \\t]*(\\d+)/m)||[])[1];if(!id||!tm)continue;declared++;const
  d=maxBy[id];if(d===undefined)continue;if(d>Number(tm)*0.6)bad.push(id+\"
  measured \"+d+\"ms against a declared timeoutMs of \"+tm+\"ms (under 40%
  headroom)\")}if(declared===0){console.error(\"NOT-EVALUATED: no GOAL-918 AC
  declares a timeoutMs\");process.exit(3)}if(bad.length){console.error(\"UNMET:
  \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({events:tail.length,declared:\
  declared}))'"
expect: Every goal-gate event records how long the criterion actually took, and
  no GOAL-918 AC that declares a timeoutMs runs at more than 60% of that
  declared bound — so a criterion cannot go dark merely because its deadline
  sits at its usual cost.
origin: "readings.divergences AC-988: verdict `not-evaluated`, `cause: spawn`,
  reason 'gate spawn error: spawn timeout after 75000ms (SIGKILL)', while
  readings.timeSeries goal:AC-988:verdict shows it held `pass` for 10
  consecutive rounds (crossed, threshold 8). readings.criteria AC-985 — the AC
  that mandates a declared timeoutMs — reads `pass` while the declared 75000ms
  is precisely what killed this round's measurement: existence is enforced,
  adequacy is measured by nothing. GOAL-918 is active; AC-985 holds this same
  ground more weakly and is the AC this one replaces (retiring it remains a
  human decision)."
activatedAt: 2026-12-23T16:59:30.654Z
statusLog:
  - at: 2026-12-23T16:59:30.654Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-23T18:45:58.407Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-985
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-23T16:59:30.654Z
---
