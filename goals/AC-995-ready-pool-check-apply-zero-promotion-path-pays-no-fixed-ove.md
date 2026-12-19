---
id: AC-995
title: ready-pool-check --apply zero-promotion path pays no fixed overhead
status: achieved
kind: criterion
goal: GOAL-921
criterion: "node -e \"const fs=require('fs');const
  p='.quay/ready-pool-apply-overhead-ab.json';let
  d;try{d=JSON.parse(fs.readFileSync(p,'utf8'))}catch(e){console.error('A/B
  carrier unavailable: '+e.message);process.exit(3)}const
  a=d.after||{},b=d.before||{},q=d.parity||{};const
  bad=[];if(a.promotions_applied!==0)bad.push('promotions_applied');if(!(b.git_\
  spawns>=1000))bad.push('before.git_spawns');if(!(a.git_spawns<=50))bad.push('\
  after.git_spawns');if(!(a.wall_ms<b.wall_ms))bad.push('wall_not_reduced');if(\
  !(a.wall_ms<=1000))bad.push('after.wall_ms');if(q.mismatches!==0||!(q.keys_co\
  mpared>=6))bad.push('parity');if(bad.length){console.error('A/B carrier does
  not prove zero-promotion overhead removal:
  '+bad.join(','));process.exit(1)}console.log(JSON.stringify({before:b,after:a\
  ,parity:q}))\""
expect: 同一份 3582 任务输入、promotions
  为空的前提下，`.quay/ready-pool-apply-overhead-ab.json` 必须记录：改动前 git spawn ≥1000、改动后
  ≤50；改动后 wall 严格小于改动前且 ≤1000ms；判定面 parity.keys_compared ≥6 且
  mismatches=0（说明省掉的只是等待，不是判定）。读不到载体 ⇒ 未评估（exit 3），不得与通过同形。
origin: 2026-12-18 实测：`--apply` 在同输入、applied_promotions=0 时
  2.55/2.56/2.55s，只读同输入 0.13/0.14/0.15s；strace 单次 --apply 50,485 次 execve，spy 打点
  7,169 次 git show，栈为
  buildCandidate→depsReadyFor→depsReadinessFor→judgeDeps→readTaskStatusAtRef 与
  propagateDocBranchToDevelop→semanticSyncDocToDevelop→collectStatusAlignments→statusAtRef。
activatedAt: 2026-12-18T04:54:03.390Z
statusLog:
  - at: 2026-12-19T18:55:44.660Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
