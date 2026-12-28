---
id: AC-1096
title: "No GOAL-931 AC recorded `achieved` may be refuted by its own criterion:
  every achieved AC's criterion must exit 0 on the current store, or the record
  must be re-opened/re-scoped"
status: achieved
kind: criterion
goal: GOAL-931
criterion: "node -e 'const
  fs=require(\"fs\"),cp=require(\"child_process\");const bad=[],ne=[];let
  n=0;for(const f of
  fs.readdirSync(\"goals\")){if(!/^AC-.*\\.md$/.test(f))continue;const
  t=fs.readFileSync(\"goals/\"+f,\"utf8\");if(!/^goal:[
  \\t]*GOAL-931$/m.test(t))continue;if(!/^status:[
  \\t]*achieved$/m.test(t))continue;const id=(t.match(/^id:[
  \\t]*(AC-[0-9]+)/m)||[])[1];if(!id)continue;const
  s=cp.spawnSync(process.execPath,[\"--no-warnings\",\"--experimental-strip-typ\
  es\",\"packages/quay/bin/quay.ts\",\"goal\",\"show\",id,\"--json\",\"--root\"\
  ,process.cwd()],{encoding:\"utf8\",maxBuffer:67108864});let
  c=null;if(s.status===0){try{c=JSON.parse(s.stdout).criterion}catch(e){c=null}\
  }if(typeof c!==\"string\"||c.trim()===\"\"){ne.push(id);continue}n++;const
  r=cp.spawnSync(\"sh\",[\"-c\",c],{encoding:\"utf8\",maxBuffer:67108864,timeou\
  t:180000});if(r.status===0)continue;if(r.status===3||r.status===null){ne.push\
  (id);continue}bad.push(id+\":\"+String(r.status))}if(n===0){console.error(\"N\
  OT-EVALUATED: no achieved GOAL-931 AC criterion was readable from the
  store\");process.exit(3)}if(bad.length){console.error(\"UNMET:
  \"+bad.length+\" of \"+n+\" achieved GOAL-931 AC(s) are refuted by their own
  criterion right now: \"+bad.join(\",\")+(ne.length?\" (not evaluated:
  \"+ne.join(\",\")+\")\":\"\"));process.exit(1)}console.log(JSON.stringify({ju\
  dged:n,notEvaluated:ne.length}))'"
expect: Passing means every GOAL-931 AC currently recorded `achieved` has a
  criterion that exits 0 on the current store; it fails today, naming AC-1090,
  AC-1091 and AC-1092.
origin: "This round's `divergences[1..3]`: AC-1090, AC-1091 and AC-1092 are each
  status `achieved` with verdict `fail` (repeatCount 0, timeSeries count 1),
  i.e. three achieved verdicts refuted by their own meters in one round; the
  store has no AC expressing that invariant for GOAL-931, while GOAL-927 already
  carries exactly this clause for itself (AC-1072) — so this is the missing
  twin, not a duplicate of AC-1072 (different goal, different population) and
  not a duplicate of `gap-ac1092-criterion-reverify-after-pec-checker-repair`
  (that task reverifies one AC after the repair; this measures whether the goal
  can ever notice the next one)."
activatedAt: 2026-12-28T15:39:27.020Z
statusLog:
  - at: 2026-12-28T15:39:27.020Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-28T18:04:15.061Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-28T15:39:27.020Z
---
