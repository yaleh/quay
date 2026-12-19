---
id: AC-996
title: Duplicate task-file reads collapse via content-addressed memo and batch reader
status: achieved
kind: criterion
goal: GOAL-921
criterion: "node -e \"const fs=require('fs');const
  p='.quay/ready-pool-apply-overhead-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('A/B
  carrier unavailable: '+e.message);process.exit(3)}const a=d.after||{};const
  bad=[];if(!(a.max_dup_git_show_per_path<=1))bad.push('dup_show');if(a.cat_fil\
  e_batch_used!==true)bad.push('no_batch');if(!(a.read_task_status_calls>0))bad\
  .push('reader_not_exercised');if(bad.length){console.error('memo/batch not
  proven:
  '+bad.join(','));process.exit(1)}console.log(JSON.stringify({max_dup:a.max_du\
  p_git_show_per_path,batch:a.cat_file_batch_used,calls:a.read_task_status_call\
  s}))\""
expect: 同一载体必须同时证明机制而非只证明变快：改动后任意单个 `tasks/<id>.md` 路径被 `git show` 重复读取的次数
  ≤1（记忆化生效），依赖集读取走 `git cat-file --batch`（布尔位为 true），且 `readTaskStatusAtRef`
  仍被调用 >0 次（不是把读者删掉换来的快）。
origin: 2026-12-18 spy 读数：单次 --apply 中同一路径
  `develop:tasks/gap-routine-semantic-…` 被重复 `git show` 1,085 次；现有 batch 读者在
  ready-pool-check.ts:2984（`read-tasks-batch`，`git cat-file --batch`）已存在但依赖集未走它。
activatedAt: 2026-12-18T04:54:10.838Z
statusLog:
  - at: 2026-12-19T18:55:47.917Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
