---
id: gap-meta-authoritative-goal-store-root
title: Make AC-1043's red/green fixture a resolvable goal store so its red arm
  can return 1 instead of not-evaluated
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1043
---
## Finding
AC-1043 runs AC-1042's criterion in a bare mkdtemp dir; that criterion now resolves the authoritative goal store via git (worktree list --porcelain), finds no main worktree from /tmp, exits 3, so the 'red arm must be 1' assertion is unsatisfiable and 8 rounds of 'land the goal-branch copy' recommendations changed nothing.

本轮读数（divergences.1.repeatCount）= `8`，采于 2026-12-21T22:25:25Z，由 meta-driver 机械采集。
涉及机制关键词：`authoritative goal store root`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node -e "const cp=require('child_process');let crit;try{crit=JSON.parse(cp.execFileSync(process.execPath,['--experimental-strip-types','packages/quay/bin/quay.ts','goal','show','AC-1043','--json','--root',process.cwd()],{encoding:'utf8',stdio:['ignore','pipe','ignore']})).criterion}catch(e){console.error('NOT-EVALUATED: AC-1043 unreadable: '+e.message);process.exit(3)}if(typeof crit!=='string'||crit.trim()===''){console.error('NOT-EVALUATED: AC-1043 carries no criterion');process.exit(3)}const r=cp.spawnSync('bash',['-c',crit],{encoding:'utf8',maxBuffer:67108864});if(r.status!==0){console.error('AC-1043 criterion still does not pass (exit '+r.status+'): '+String(r.stderr||'').slice(0,400));process.exit(1)}console.log(JSON.stringify({gate:'AC-1043',pass:true}))"` ⇒ Exit 0 only when AC-1043's own gate passes end to end — each arm is a real git repo whose goals/ is the authoritative store, the shipped AC-1042 criterion text is still the thing measured, and the arms read red=1 / green=0; it fails while either arm still comes back not-evaluated.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `goals/AC-1043-ac-1042-s-active-goal-enforceability-rule-must-have-a-measur.md`
- `tasks/gap-meta-authoritative-goal-store-root.md`