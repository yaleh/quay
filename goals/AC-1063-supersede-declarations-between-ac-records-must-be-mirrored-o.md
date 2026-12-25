---
id: AC-1063
title: Supersede declarations between AC records must be mirrored on the
  canonical `superseded-by` key, and that reading must be able to turn green
status: achieved
kind: criterion
goal: GOAL-926
criterion: "node -e 'const fs=require(\"fs\");const
  NL=String.fromCharCode(10);const d=\"goals\";const fm=t=>{const
  e=t.indexOf(NL+\"---\",3);return e<0?\"\":t.slice(0,e)};const
  list=(t,k)=>{const L=t.split(NL);const out=[];for(let
  i=0;i<L.length;i++){if(L[i]===k+\":\"){for(let j=i+1;j<L.length;j++){const
  m=L[j].match(/^  - (.+)$/);if(!m)break;out.push(m[1].trim())}}}return
  out};const rec={};for(const f of
  fs.readdirSync(d)){if(!/^AC-.*[.]md$/.test(f))continue;const
  t=fs.readFileSync(d+\"/\"+f,\"utf8\");const id=(fm(t).match(/^id:
  (AC-[0-9]+)$/m)||[])[1];if(!id)continue;rec[id]={s:list(fm(t),\"supersedes\")\
  ,b:list(fm(t),\"superseded-by\")}}const bad=[];for(const id of
  Object.keys(rec))for(const old of rec[id].s){const
  tgt=rec[old];if(!tgt){bad.push(old+\" has no AC
  record\");continue}if(!tgt.b.includes(id))bad.push(id+\" supersedes \"+old+\"
  but \"+old+\".superseded-by omits
  it\")}if(bad.length){console.error(\"ONE-WAY(\"+bad.length+\"): \"+bad.join(\"
  |
  \"));process.exit(1)}console.log(JSON.stringify({records:Object.keys(rec).len\
  gth,oneWay:0}))'"
expect: Exit 0 means every AC record whose `supersedes` names another AC is
  mirrored on the target's canonical `superseded-by` key; because it exits 1
  today (10 truly one-way pairs) it is a measurement, not a self-report.
origin: "AC-1058 is active-but-failing on 13 consecutive rounds (timeSeries
  goal:AC-1058:verdict, count=13, crossed=true, value=fail) with
  handler.state=absent, and its criterion reads a key no writer produces:
  goals/AC-1058-…md has 9 occurrences of `supersededBy` and 0 of
  `superseded-by`, while goals/AC-1013-…md carries `superseded-by: [AC-1024]`
  and is still reported as omitting it (hard rule 4c 恒假). Its diagnosing carrier
  gap-ac1058-criterion-key-mismatch-and-ac-supersede-mirror-unwritten is already
  `done` (goalAcTasks link) — the fix never reached the record, and no mechanism
  owns 'done carrier + still-failing criterion'. Measured with this exact
  command against the current store: 10 one-way pairs (the old criterion
  reported 14, four of which were key-name false positives)."
activatedAt: 2026-12-24T23:53:55.329Z
statusLog:
  - at: 2026-12-24T23:53:55.329Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-25T07:17:37.219Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
supersedes:
  - AC-1058
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-24T23:53:55.329Z
---
