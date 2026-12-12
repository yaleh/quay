---
id: AC-948
title: goal next 的每行必须携带派发面的三态读数：worker driver 停摆不得与「自驱」投影共存
status: achieved
kind: criterion
goal: GOAL-914
criterion: "node -e \"const{execSync}=require('child_process');const
  fs=require('fs');const rows=JSON.parse(execSync('node
  --experimental-strip-types packages/quay/bin/quay.ts goal next --root .
  --json',{encoding:'utf8',stdio:['ignore','pipe','ignore']}));if(!Array.isArra\
  y(rows)||rows.length<1){console.error('goal next returned no
  rows');process.exit(1)}const ok=['running','halted','not-evaluated'];const
  missing=rows.filter(r=>!r.dispatch||!ok.includes(r.dispatch.state));if(missin\
  g.length>0){console.error('rows without a three-state dispatch reading:
  '+missing.map(r=>r.goal+'/'+r.ac).join(','));process.exit(1)}let
  halted=null;try{halted=JSON.parse(fs.readFileSync('.quay/worker-control.json'\
  ,'utf8')).halted===true}catch(e){halted=null}const
  wrong=halted===true?rows.filter(r=>r.dispatch.state==='running'):[];if(wrong.\
  length>0){console.error('projection claims dispatch running while
  worker-control says
  halted');process.exit(1)}console.log(JSON.stringify({rows:rows.length,halted,\
  states:[...new Set(rows.map(r=>r.dispatch.state))]}))\""
expect: Every `goal next` row carries a three-state dispatch reading taken from
  the worker control plane (running / halted / not-evaluated), so a drained
  worker driver cannot coexist with a projection that presents the loop as
  self-driving.
origin: "readings.drivers.worker.running=false with staleSecs=35819
  (carrierLastTs 2026-12-04T19:04:48Z) while promotion/outer/quality/meta/goal
  all read running; .quay/worker-control.json carries halted:true,
  halted_by:\"quay-driver-drain\", halted_at 2026-12-04T19:04:02Z. In the same
  readings every GOAL-914 criterion except AC-936 reads achieved — including
  AC-937 ('a driver-filed task lands') and AC-947 (goal-round cadence) — so the
  projection can present a healthy loop while the leg that turns filed tasks
  into landed ones is stopped. This is a WIRING proposal, not a new mechanism:
  the control plane (driver-shared.ts isHalted / .quay/worker-control.json) and
  `goal next`'s own action vocabulary (blocked-dispatch / fix-dispatch in
  packages/quay/src/core/goal-analysis.ts) both already exist, but
  goal-driver.ts reads only its own goal-control.json, so no projection row ever
  carries the worker's state and AC-935's owner/action row cannot say its action
  is currently unexecutable."
activatedAt: 2026-12-05T05:29:04.744Z
statusLog:
  - at: 2026-12-05T05:29:04.744Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-07T04:34:27.014Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-05T05:29:04.744Z
---
