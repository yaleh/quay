---
id: AC-1126
title: "No AC may be recorded as killed by the acceptance bound while declaring
  no timeoutMs of its own: the population must be read from observed kills in
  the gate-event carrier, not from a scan of criterion text"
status: active
kind: criterion
goal: GOAL-927
criterion: "node -e 'const fs=require(\"fs\");const
  NL=String.fromCharCode(10);const P=\".quay/gate-events.jsonl\";let
  raw=\"\";try{const fd=fs.openSync(P,\"r\");const st=fs.fstatSync(fd);const
  len=Math.min(st.size,8*1024*1024);const
  b=Buffer.alloc(len);fs.readSync(fd,b,0,len,st.size-len);fs.closeSync(fd);raw=\
  b.toString(\"utf8\")}catch(e){console.error(\"NOT-EVALUATED: gate-event
  carrier unreadable: \"+e.message);process.exit(3)}const rows=[];for(const l of
  raw.split(NL)){if(l.indexOf(\"AC-\")<0)continue;let
  r;try{r=JSON.parse(l)}catch(e){continue}if(r.gate!==\"goal\")continue;if(!r.p\
  ayload||r.payload.cause!==\"timeout\")continue;if(typeof
  r.item_id!==\"string\"||!/^AC-[0-9]+$/.test(r.item_id))continue;rows.push(r)}\
  if(rows.length===0){console.error(\"NOT-EVALUATED: no goal-gate event in the
  carrier tail was killed by the acceptance bound\");process.exit(3)}const
  fmOf=(t)=>{if(t.slice(0,3)!==\"---\")return null;const
  e=t.indexOf(NL+\"---\",3);return e<0?null:t.slice(3,e)};const
  seen={},bad=[];for(const r of rows){const
  id=r.item_id;if(seen[id])continue;seen[id]=1;const
  f=(fs.readdirSync(\"goals\").filter(n=>n.indexOf(id+\"-\")===0)||[])[0];if(!f\
  ){bad.push(id+\": no record under goals/\");continue}const
  fm=fmOf(fs.readFileSync(\"goals/\"+f,\"utf8\"));if(fm===null){bad.push(id+\":
  record frontmatter unreadable\");continue}const st=(fm.match(/^status:[
  \\t]*(\\S+)/m)||[])[1]||\"\";if(st===\"superseded\"||st===\"draft\"||st===\"r\
  etired\")continue;if(!/^timeoutMs:[
  \\t]*[1-9][0-9]*$/m.test(fm))bad.push(id+\" (status=\"+st+\") was killed at
  the resolved acceptance bound yet declares no
  timeoutMs\")}if(bad.length){console.error(\"UNMET: \"+bad.join(\" | \")+\" — a
  criterion killed by the bound keeps being re-run, so its verdict is about the
  clock, not the
  work\");process.exit(1)}console.log(JSON.stringify({killed:Object.keys(seen).\
  length}))'"
expect: Passing means every AC the goal gate has actually killed at the
  acceptance bound carries its own declared bound (or is retired), so no live
  AC's verdict is decided by the 60000ms default.
origin: "This round's readings contradict each other on the same question:
  AC-1064's landed criterion reports the undeclared-timeout population as
  exactly {AC-1110,AC-1111}, while AC-1124 — status `active`, goal GOAL-927, a
  criterion that shells out and declares no timeoutMs — ran to `not-evaluated
  (timeout): acceptance timed out after 60000ms` (cause `timeout`, durationMs
  60060/60055, twice within one round). The existing detector keys on criterion
  text and misses the live case; this criterion keys on the kills the gate
  actually produced, so it cannot be satisfied by reformatting a record.
  Additive to AC-1064, not a replacement of it — retiring AC-1064 remains a
  human decision."
activatedAt: 2027-01-02T11:27:26.316Z
statusLog:
  - at: 2027-01-02T11:27:26.316Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2027-01-02T11:27:26.316Z
---
