---
id: AC-976
title: GOAL-918 的每个实验必须带一个证据派生的处置：没有 A/B 证据支持的实验以 maintain 结束，adopted 必须指向满足
  +10% / CI 下界 >0 的读数与一条真实 done 的任务
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs'); const
  p='.quay/throughput-ab.json'; let d;
  try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('unreadable
  throughput carrier: '+e.message);process.exit(1)} const num=v=>typeof
  v==='number'&&Number.isFinite(v); const expected=[];for(let
  n=957;n<=966;n++)expected.push('AC-'+n); const ex=d.experiments;
  if(!ex||typeof ex!=='object'||Array.isArray(ex)){console.error('experiment
  dispositions not established: carrier has no experiments block, so an
  experiment that produced no supporting evidence has no recorded maintain
  outcome, while GOAL-918 requires it to end as maintain');process.exit(1)}
  const bad=[];
  if(ex.evaluated!==true)bad.push('experiments.evaluated='+JSON.stringify(ex.ev\
  aluated)+' (a not-evaluated disposition block must not read as a pass)');
  const entries=Array.isArray(ex.entries)?ex.entries.filter(r=>r&&typeof
  r==='object'):null; if(!entries){console.error('experiments.entries is not an
  array, so dispositions cannot be enumerated');process.exit(1)} const seen={};
  for(const r of entries){const ac=typeof
  r.ac==='string'?r.ac:null;if(!ac){bad.push('an entry carries no ac
  id');continue}if(seen[ac])bad.push('duplicate disposition entry for
  '+ac);seen[ac]=r} for(const ac of expected)if(!seen[ac])bad.push('no
  disposition recorded for experiment '+ac+' (a missing experiment must not be
  silently absorbed into maintain)'); for(const ac of
  Object.keys(seen))if(!expected.includes(ac))bad.push('entry '+ac+' is not one
  of the experiment ACs AC-957..AC-966'); for(const ac of expected){const
  r=seen[ac];if(!r)continue; const dp=r.disposition;
  if(dp!=='adopted'&&dp!=='maintain'){bad.push(ac+':
  disposition='+JSON.stringify(dp)+' (must be adopted or maintain)');continue}
  const ev=r.evidence; const evOk=ev&&typeof ev==='object'&&!Array.isArray(ev);
  const pe=evOk?ev.pointEstimate:null; const cl=evOk?ev.ciLow:null; const
  supporting=evOk&&num(pe)&&pe>=0.10&&num(cl)&&cl>0; if(dp==='adopted'){
  if(!evOk){bad.push(ac+': adopted with no evidence (evidence is what licenses
  adoption; without it the experiment must end as maintain)');continue}
  if(!num(pe)||!(pe>=0.10))bad.push(ac+': adopted but
  evidence.pointEstimate='+JSON.stringify(pe)+' is not a numeric >= +10%');
  if(!num(cl)||!(cl>0))bad.push(ac+': adopted but
  evidence.ciLow='+JSON.stringify(cl)+' is not numeric > 0'); const tid=typeof
  ev.taskId==='string'?ev.taskId.trim():''; if(!tid){bad.push(ac+': adopted
  evidence carries no taskId, so the reading is not anchored to a landed task')}
  else{const f='tasks/'+tid+'.md';let
  s=null;try{s=fs.readFileSync(f,'utf8')}catch(e){} if(s===null)bad.push(ac+':
  adopted evidence.taskId='+tid+' has no task file at '+f); else{let
  st=null;for(const l of s.split(String.fromCharCode(10))){const
  t=l.trim();if(t.startsWith('status:')){st=t.slice(7).trim();break}}if(st!=='d\
  one')bad.push(ac+': evidence.taskId='+tid+' is at status
  '+JSON.stringify(st)+', not done')}} } else { const reason=typeof
  r.reason==='string'?r.reason.trim():''; const
  nws=reason.split('').filter(c=>c.trim()!=='').length; if(nws<8)bad.push(ac+':
  maintain without a substantive reason (needs >=8 non-whitespace chars)');
  if(supporting)bad.push(ac+': maintain contradicts its own evidence
  (pointEstimate='+pe+' >= 0.10 and ciLow='+cl+' > 0): record it as adopted or
  correct the evidence'); } } if(bad.length){console.error('experiment
  dispositions not satisfied: '+bad.join(' | '));process.exit(1)} const
  adopted=expected.filter(a=>seen[a].disposition==='adopted').length;
  console.log(JSON.stringify({experiments:expected.length,adopted:adopted,maint\
  ain:expected.length-adopted}));\""
expect: 生产载体 .quay/throughput-ab.json 必须为 GOAL-918 的实验 AC-957..AC-966 逐个记录一个处置：①
  处置集合与实验集合双向相等——缺一个实验、多一个非实验 AC、或同一 AC 重复记录，都必须点名失败（⛔ 缺席不得被静默折成 maintain，硬规则
  3）；② 处置只能取 adopted / maintain，其它值失败；③ adopted 必须带 evidence，且
  evidence.pointEstimate ≥ +10%、evidence.ciLow > 0、evidence.taskId 指向一个真实存在且
  status=done 的任务文件；④ maintain 必须带 ≥8 个非空白字符的理由，且不得同时带着一份满足 adopted 门槛的读数；⑤
  experiments.evaluated:false、缺 experiments 块、entries 不可枚举
  各有独立失败原因，与「处置不合规」不同形（硬规则 3b）。⛔ 缺值不得读成 0；⛔ 不得用 fixture 满足（判据读生产载体）。
origin: "用户 2026-12-12 在本会话批准提案（父任务
  gap-goal918-maintain-disposition-not-read-by-any-ac），并同时裁定语义：maintain
  读作「该实验的结论是维持原状（不声称该实验自己的收益）」，不是代码回滚。读数：GOAL-918 的 16 条在域 AC 中
  title/criterion/expect 对处置关键词零命中；生产载体 .quay/throughput-ab.json 顶层键无
  experiments 块；criterion 首次实跑 exit 1，逐字 'experiment dispositions not
  established: carrier has no experiments block, ...'（2026-12-12T12:1xZ）。本
  criterion 只判处置记录，不回滚任何代码。"
activatedAt: 2026-12-12T12:27:35.316Z
statusLog:
  - at: 2026-12-12T12:27:35.316Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-12T17:13:27.580Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-12T12:27:35.315Z
---
