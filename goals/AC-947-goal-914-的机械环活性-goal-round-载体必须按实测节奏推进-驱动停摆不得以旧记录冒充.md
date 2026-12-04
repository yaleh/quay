---
id: AC-947
title: GOAL-914 的机械环活性：goal-round 载体必须按实测节奏推进，驱动停摆不得以旧记录冒充
status: achieved
kind: criterion
goal: GOAL-914
criterion: "node -e \"const fs=require('fs');const
  p='.quay/goal-round.jsonl';if(!fs.existsSync(p)){console.error('no goal-round
  carrier');process.exit(1)}const
  L=fs.readFileSync(p,'utf8').split('\\n').filter(Boolean);const ts=[];for(const
  l of L){let j;try{j=JSON.parse(l)}catch(e){continue}const
  t=Date.parse(j.ts||j.at||'');if(Number.isFinite(t))ts.push(t)}if(ts.length<3)\
  {console.error('too few goal-round records to measure a cadence:
  '+ts.length);process.exit(1)}ts.sort((a,b)=>a-b);const gaps=[];for(let
  i=1;i<ts.length;i++)gaps.push(ts[i]-ts[i-1]);gaps.sort((a,b)=>a-b);const
  p50=gaps[Math.floor(gaps.length/2)];const limit=Math.max(2*p50,600000);const
  age=Date.now()-ts[ts.length-1];if(age>limit){console.error(JSON.stringify({ag\
  eSecs:Math.round(age/1000),p50Secs:Math.round(p50/1000),limitSecs:Math.round(\
  limit/1000),lastTs:new
  Date(ts[ts.length-1]).toISOString()}));process.exit(1)}console.log(JSON.strin\
  gify({ageSecs:Math.round(age/1000),limitSecs:Math.round(limit/1000)}))\""
expect: goal-driver 在自有实测节奏（最近记录间隔中位数的 2 倍，且有 600s 下限）之内至少产出一轮
  goal-round；超窗即判红，把「三例程驱动停摆 23 天而全绿」变成 GOAL-914 闭幕的否证条件。
origin: "`drivers.goal.staleSecs` = 7616 / `drivers.goal.carrierLastTs` =
  2026-12-04T02:02:41.206Z while `drivers.promotion.staleSecs` = 22 and
  `drivers.outer.staleSecs` = 30 — the anchor is alive and ticking other kinds
  while the goal ring wrote nothing; same snapshot `drivers.quality.staleSecs` =
  2012691 (23 d) with `running:true`. Yet `criteria` AC-945 ('请求消费半边的每轮活性')
  verdict = pass and `timeSeries` `goal:AC-945:verdict` = unchanged/pass, count
  568, crossed=true, because AC-945's criterion reads the newest usable
  goal-round record and never bounds its age (goals/AC-945-*.md).
  `goals/GOAL-916-*.md` (status draft) records the same blind spot verbatim —
  AC-945 stayed pass across the 23-day stall. No existing GOAL-914 AC measures
  whether rounds happen at all, so a dead driver and a healthy one are
  indistinguishable on the green set."
activatedAt: 2026-12-04T04:50:30.583Z
statusLog:
  - at: 2026-12-04T04:50:30.583Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-04T15:08:17.859Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-04T04:50:30.582Z
---
