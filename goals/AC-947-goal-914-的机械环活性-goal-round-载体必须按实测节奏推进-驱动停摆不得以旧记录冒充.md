---
id: AC-947
title: GOAL-914 的机械环活性：goal-round 载体必须按实测节奏推进，驱动停摆不得以旧记录冒充
status: superseded
kind: criterion
goal: GOAL-914
criterion: "node -e \"const fs=require('fs');const
  p='.quay/goal-round.jsonl';let
  st;try{st=fs.statSync(p)}catch(e){console.error('no goal-round
  carrier');process.exit(1)}const MAXBYTES=8*1024*1024;const
  start=Math.max(0,st.size-MAXBYTES);const len=st.size-start;const
  fd=fs.openSync(p,'r');const
  buf=Buffer.alloc(len);try{fs.readSync(fd,buf,0,len,start)}finally{fs.closeSyn\
  c(fd)}const
  lines=buf.toString('utf8').split('\\n');if(start>0)lines.shift();const
  ts=[];for(let i=lines.length-1;i>=0&&ts.length<20;i--){const
  l=lines[i];if(!l.trim())continue;let
  j;try{j=JSON.parse(l)}catch(e){continue}const
  t=Date.parse(j&&(j.ts||j.at)||'');if(Number.isFinite(t))ts.push(t)}if(ts.leng\
  th<3){console.error('too few goal-round records in the bounded tail window to
  measure a cadence: '+ts.length);process.exit(1)}ts.reverse();const
  gaps=[];for(let
  i=1;i<ts.length;i++)gaps.push(ts[i]-ts[i-1]);gaps.sort((a,b)=>a-b);const
  p50=gaps[Math.floor(gaps.length/2)];const limit=2*p50;const
  age=Date.now()-ts[ts.length-1];if(age>limit){console.error(JSON.stringify({ag\
  eSecs:Math.round(age/1000),tailP50Secs:Math.round(p50/1000),limitSecs:Math.ro\
  und(limit/1000),tailRecords:ts.length,lastTs:new
  Date(ts[ts.length-1]).toISOString()}));process.exit(1)}console.log(JSON.strin\
  gify({ageSecs:Math.round(age/1000),tailP50Secs:Math.round(p50/1000),limitSecs\
  :Math.round(limit/1000),tailRecords:ts.length}))\""
expect: goal-driver 必须在【有界尾窗】（最近 20 条 goal-round 记录、最多读 8MiB）实测节奏的 2 倍之内至少产出一轮
  goal-round；限界随尾窗中位间隔缩放、⛔ 无 600s 常量下限——长而活的轮不会因全历史中位数被误判停摆，而节奏为 60s 却停了 3000s
  的环判红；超窗即判红，把「三例程驱动停摆 23 天而全绿」变成 GOAL-914 闭幕的否证条件。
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
  - at: 2026-12-25T03:03:04.777Z
    from: achieved
    to: superseded
    actor: goal-cli
    reason: ""
superseded-by:
  - AC-949
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-04T04:50:30.582Z
---
