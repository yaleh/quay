---
id: AC-1042
title: "An ACTIVE goal must carry at least one ENFORCEABLE AC: every active GOAL
  needs an AC at status active/achieved, so activation cannot leave a goal
  measured only by draft criteria"
status: superseded
kind: criterion
goal: GOAL-926
criterion: "node -e \"const fs=require('fs');const
  NL=String.fromCharCode(10);const f=(t,k)=>{for(const l of
  t.split(NL)){if(l.indexOf(k+': ')===0)return l.slice(k.length+2).trim()}return
  null};const files=fs.readdirSync('goals');const
  read=n=>fs.readFileSync('goals/'+n,'utf8');const
  isMd=n=>n.slice(-3)==='.md';const
  activeGoals=files.filter(n=>n.indexOf('GOAL-')===0&&isMd(n)).map(read).filter\
  (t=>f(t,'status')==='active').map(t=>f(t,'id')).filter(Boolean);const
  acs=files.filter(n=>n.indexOf('AC-')===0&&isMd(n)).map(read);const
  bad=[];for(const g of activeGoals){const
  mine=acs.filter(t=>f(t,'goal')===g);const enf=mine.filter(t=>{const
  s=f(t,'status');return
  s==='active'||s==='achieved'});if(mine.length===0)bad.push(g+': no AC record
  at all');else if(enf.length===0)bad.push(g+': 0 of '+mine.length+' AC(s) are
  active/achieved, so the goal has no enforceable exit condition this
  round')}if(activeGoals.length===0){console.error('not evaluated: goals/
  yielded no active goal
  records');process.exit(3)}if(bad.length){console.error(bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({activeGoals:activeGoals.lengt\
  h,unenforceable:0}))\""
expect: "Exit 0 only when no active goal is carried solely by draft ACs; today
  it exits 1 naming GOAL-926, and it goes green when at least one of its ACs is
  activated (verified: run this round, 3 of 4 active goals satisfy the
  sub-predicate, so the check discriminates rather than passing vacuously)"
origin: "`criteria` shows GOAL-926 (activatedAt 2026-12-21T04:26, `status:
  active`) carried only by AC-1033..AC-1041, all `status: draft` with verdict
  `not-evaluated` cause `capability` (their criteria name scripts/analysis/*.mjs
  and plugin/test/*.mjs files the gate refuses before execution); `timeSeries`
  has goal:AC-1033/1034/1035/1036 `not-evaluated` crossed at count 11. The only
  invariant that exists is the RECORD count — the aggregate signature 'cannot
  write GOAL-N as active: 0 AC records name it' in `actionRecordFailures` —
  which 9 draft ACs satisfy while the goal has no measurable exit condition,
  making 'being measured' and 'has nothing measurable' the same reading."
activatedAt: 2026-12-21T15:53:23.205Z
statusLog:
  - at: 2026-12-21T15:53:23.205Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-21T17:36:55.042Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-26T06:25:21.119Z
    from: achieved
    to: superseded
    actor: goal-cli
    reason: R1/retire：AC-1044（achieved）的 criterion 已书面声明 supersedes AC-1042；本条由
      achieved 转 superseded，superseded-by AC-1044。2026-12-26 人授权按建议处理；机制镜像缺口由
      gap-goal-supersede-mirror-and-gate-population 承接。
superseded-by:
  - AC-1044
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-21T15:53:23.204Z
---
