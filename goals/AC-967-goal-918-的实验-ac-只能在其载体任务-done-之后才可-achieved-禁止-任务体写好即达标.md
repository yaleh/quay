---
id: AC-967
title: GOAL-918 的实验 AC 只能在其载体任务 done 之后才可 achieved（禁止「任务体写好即达标」）
status: achieved
kind: criterion
goal: GOAL-918
criterion: "node -e \"const fs=require('fs');const
  lines=t=>t.split(String.fromCharCode(10)).map(s=>s.trim());const
  field=(t,k)=>{for(const l of lines(t)){if(l.startsWith(k+': '))return
  l.slice(k.length+2)}return null};const
  acFiles=fs.readdirSync('goals').filter(f=>f.startsWith('AC-')&&f.endsWith('.m\
  d'));const
  acs=acFiles.map(f=>fs.readFileSync('goals/'+f,'utf8')).filter(t=>field(t,'goa\
  l')==='GOAL-918');if(acs.length<10){console.error('GOAL-918 AC set incomplete:
  '+acs.length);process.exit(1)}const
  achieved=acs.filter(t=>field(t,'status')==='achieved').map(t=>field(t,'id')).\
  filter(Boolean);const
  tasks=fs.readdirSync('tasks').filter(f=>f.endsWith('.md')).map(f=>fs.readFile\
  Sync('tasks/'+f,'utf8'));const bad=[];for(const ac of achieved){const
  linked=tasks.filter(t=>field(t,'goal_ac')===ac);if(linked.length===0){bad.pus\
  h(ac+'->no-linked-task');continue}if(!linked.some(t=>field(t,'status')==='don\
  e'))bad.push(ac+'->'+linked.map(t=>field(t,'id')+':'+field(t,'status')).join(\
  ','))}if(bad.length>0){console.error('achieved ACs not backed by a done
  experiment task: '+bad.join(' |
  '));process.exit(1)}console.log(JSON.stringify({acs:acs.length,achieved:achie\
  ved.length,bad:0}))\""
expect: Exits 0 only when every `achieved` AC of GOAL-918 is backed by at least
  one task declaring `goal_ac:` for it that actually reached `done`; it exits 1
  today naming AC-959, AC-961, AC-962, AC-964, AC-965 and AC-966.
origin: "criteria reading: AC-959/961/962/964/965/966 are `achieved`;
  goalAcTasks.links shows gap-selector-fastpath-deterministic-replay and
  gap-suite-parallel-shard-binding at `ready`, and
  gap-prompt-compact-driver-retry-packet, gap-event-dispatch-wakeup-fallback,
  gap-fleet-concurrency-resource-scan, gap-meta-incremental-finding-fingerprint
  at `todo`; timeSeries shows AC-964 at verdict `pass` for 5 rounds until this
  round's `fail`. Six ACs of the throughput goal are already `achieved` with no
  experiment executed, and GOAL-918's exit condition is exactly 'AC-957..AC-966
  全部由各自 runnable criterion 达成' — without this invariant the goal can close on
  task-file shape alone."
activatedAt: 2026-12-11T01:35:38.439Z
statusLog:
  - at: 2026-12-11T01:35:38.439Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-11T10:22:26.341Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-11T01:35:38.439Z
---
