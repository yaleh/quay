---
id: AC-1059
title: Every GOAL-927 acceptance arm's declared record timeoutMs must be
  calibrated to its measured cost (at most 60% of the bound), so an arm killed
  at its own bound cannot be recorded as a verdict
status: superseded
kind: criterion
goal: GOAL-927
criterion: "node -e 'const fs=require(\"fs\");const
  NL=String.fromCharCode(10);const p=\".quay/gate-events.jsonl\";let
  evs=[];try{const fd=fs.openSync(p,\"r\");const st=fs.fstatSync(fd);const
  len=Math.min(st.size,4*1024*1024);const
  buf=Buffer.alloc(len);fs.readSync(fd,buf,0,len,st.size-len);fs.closeSync(fd);\
  evs=buf.toString(\"utf8\").split(NL).slice(1)}catch(e){console.error(\"NOT-EV\
  ALUATED: gate-event carrier unreadable: \"+e.message);process.exit(3)}const
  decl={};for(const f of
  fs.readdirSync(\"goals\")){if(!/^AC-.*\\.md$/.test(f))continue;const
  t=fs.readFileSync(\"goals/\"+f,\"utf8\");if(!/^goal:[
  \\t]*GOAL-927$/m.test(t))continue;const id=(t.match(/^id:[
  \\t]*(AC-\\d+)/m)||[])[1];const tm=(t.match(/^timeoutMs:[
  \\t]*(\\d+)/m)||[])[1];if(id&&tm)decl[id]=Number(tm)}const
  ids=Object.keys(decl);if(ids.length===0){console.error(\"NOT-EVALUATED: no
  GOAL-927 AC declares a record timeoutMs, so no bound can be
  calibrated\");process.exit(3)}const rows=[];for(const l of evs){let
  r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!==\"goal\")continue;if(type\
  of
  r.item_id!==\"string\"||decl[r.item_id]===undefined)continue;rows.push(r)}con\
  st tail=rows.slice(-400);if(tail.length===0){console.error(\"NOT-EVALUATED: no
  goal-gate event for any GOAL-927 AC that declares a
  timeoutMs\");process.exit(3)}const
  noDur=tail.filter(r=>!(r.payload&&Number.isFinite(r.payload.durationMs)&&r.pa\
  yload.durationMs>0));if(noDur.length){console.error(\"UNMET:
  \"+noDur.length+\" of \"+tail.length+\" GOAL-927 goal-gate event(s) carry no
  payload.durationMs, so a declared bound cannot be calibrated against the cost
  it bounds\");process.exit(1)}const maxBy={};for(const r of tail){const
  d=r.payload.durationMs;if(!(maxBy[r.item_id]>=d))maxBy[r.item_id]=d}const
  bad=[];for(const id of Object.keys(maxBy)){const tm=decl[id];const
  d=maxBy[id];if(d>tm*0.6)bad.push(id+\" measured \"+d+\"ms against a declared
  timeoutMs of \"+tm+\"ms (\"+Math.round(100*d/tm)+\"% of its own
  bound\"+(d>=tm?\", i.e. KILLED at the bound\":\", under 40%
  headroom\")+\")\")}if(bad.length){console.error(\"UNMET: \"+bad.length+\"
  GOAL-927 arm(s) run at more than 60% of their declared bound, so the
  declaration is a label, not a calibrated bound: \"+bad.join(\" |
  \"));process.exit(1)}console.log(JSON.stringify({judged:Object.keys(maxBy).le\
  ngth,declared:ids.length}))'"
expect: Recomputed from the gate's own goal events, every GOAL-927 arm's max
  measured duration is at most 60% of its declared record timeoutMs — AC-1054's
  75000ms bound against an ~87-112s arm turns this red today, and it turns green
  only when the bound is set to a measured-cost multiple with headroom.
origin: "criteria: AC-1054 verdict=not-evaluated with cause=spawn and reason
  'gate spawn error: spawn timeout after 75000ms (SIGKILL)'; timeSeries
  goal:AC-1054:verdict mode=unchanged count=13 crossed=true — while AC-1057 (the
  declaration-only rule) verdict=pass, i.e. the declaration landed and the arm
  is still killed at its own bound, so that pass is not evidence the arm is
  measurable. AC-1050 already enforces exactly this 60% calibration for GOAL-918
  (sibling instance, hard rule 5b); the ready carrier
  tasks/gap-goal927-ac-record-timeoutms.md raises AC-1054's value but adds no
  criterion that stops the next too-small declaration."
activatedAt: 2026-12-24T19:52:35.930Z
statusLog:
  - at: 2026-12-24T19:52:35.930Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-24T22:33:34.744Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-29T18:54:03.155Z
    from: achieved
    to: superseded
    actor: goal-driver
    reason: "supersede mirror: AC-1110 is in force (active) and declares supersedes:
      [AC-1059]"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-24T19:52:35.929Z
superseded-by:
  - AC-1110
---
