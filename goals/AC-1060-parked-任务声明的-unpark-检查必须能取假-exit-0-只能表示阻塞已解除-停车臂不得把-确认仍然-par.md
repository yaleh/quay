---
id: AC-1060
title: PARKED 任务声明的 unpark 检查必须能取假：exit 0 只能表示阻塞已解除，停车臂不得把「确认仍然 PARKED」的命令报成
  unpark-passed
status: achieved
kind: criterion
goal: GOAL-926
criterion: "node -e \"const
  fs=require('fs'),os=require('os'),path=require('path'),cp=require('child_proc\
  ess');const C='.quay/needs-human-parking-recheck.json';let
  d;try{d=JSON.parse(fs.readFileSync(C,'utf8'))}catch(e){console.error('NOT-EVA\
  LUATED: parking carrier unreadable: '+e.message);process.exit(3)}const
  p=d&&d.parked;if(!p||p.evaluated!==true||!p.counts){console.error('NOT-EVALUA\
  TED: parking arm not evaluated
  ('+JSON.stringify(p&&p.evaluated)+')');process.exit(3)}const
  judged=(p.counts['unpark-passed']||0)+(p.counts['unpark-still-blocked']||0);i\
  f(judged<1){console.error('NOT-EVALUATED: the arm judged no declared unpark
  check in this carrier, so nothing can be falsified');process.exit(3)}const
  passed=Array.isArray(p.entries)?p.entries.filter(e=>e&&e.state==='unpark-pass\
  ed'):[];const bad=[];for(const e of passed){const id=String(e.id);let
  raw;try{raw=fs.readFileSync(path.join('tasks',id+'.md'),'utf8')}catch(err){ba\
  d.push(id+': task file unreadable, so the reported unpark-passed has no
  subject');continue}const
  stripped=raw.split(String.fromCharCode(10)).filter(l=>!l.trim().startsWith('*\
  *PARKED**')).join(String.fromCharCode(10));const
  dir=fs.mkdtempSync(path.join(os.tmpdir(),'unpark-clear-'));fs.mkdirSync(path.\
  join(dir,'tasks'));fs.writeFileSync(path.join(dir,'tasks',id+'.md'),stripped)\
  ;const
  r=cp.spawnSync('bash',['-c',String(e.command||'')],{cwd:dir,encoding:'utf8',s\
  tdio:['ignore','pipe','pipe']});fs.rmSync(dir,{recursive:true,force:true});if\
  (r.status!==0){bad.push(id+': declared unpark check exits '+r.status+' on a
  copy with the PARKED marker removed, yet the arm reports unpark-passed
  (command:
  '+String(e.command).slice(0,90)+')')}}if(bad.length){console.error('UNMET:
  '+bad.length+' unpark-passed report(s) whose own command cannot tell blocked
  from unblocked: '+bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({unparkPassed:passed.length,ju\
  dged:judged,clearedArmGreen:true}))\""
expect: 停车臂的 unpark-passed 只可能来自「标记移除后仍然 exit 0」的检查，因此每一条 unpark-passed
  都真的意味着可以解停；本轮那个假阳性（确认仍 PARKED 的命令被读成已解停）不可能再出现。
origin: "本轮 readings 的 parking.parked.entries[0] = {id:
  gap-meta-rundraftcommitmentreadingpass, state: unpark-passed, exitCode: 0,
  output: 'still-parked'}，其 command 是 grep -q '^**PARKED**' tasks/... && echo
  still-parked —— 成功条件就是「仍然停着」；而该任务正是 AC-1051（GOAL-926，active）的阻塞载体（divergences
  里 handler.carrier）。AC-942 只判「案子停在一条 unpark
  已通过的任务后面」这个后果，从未判这条命令本身能否取假；parking.parked.counts 里 unpark-still-blocked=1
  说明同一臂确实在判另一条命令，故判据不是真空。"
activatedAt: 2026-12-24T20:11:14.185Z
statusLog:
  - at: 2026-12-24T20:11:14.185Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-24T23:05:44.006Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-24T20:11:14.184Z
---
