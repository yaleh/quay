---
id: gap-meta-readgoalnextcarrier
title: goal next 的 NOT-EVALUATED 必须带出同一轮的 goal-ring 底层失败原因，而不只回传成因码
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
goal 轮的 goal-next fact 只写「未评估（cause=goal-list-unreadable）」，而同一条 round 记录的 goal-ring fact 已记着真实失败原因（如 goal-store list 超时/退出码被丢弃为 exit null）；`goal next` 因此只能报成因码，goal 停摆无法归因到具体子步骤，读者被迫手工去翻 .quay/goal-round.jsonl。

本轮读数（criteria.AC-935.reason）= `"not-evaluated (declared): acceptance failed (exit 3) — goal next NOT-EVALUATED: round 30 carries goal-next as not-evaluated: 未评估（cause=goal-list-unreadable）——⛔ 不是「没有下一步」"`，采于 2026-12-06T22:27:27Z，由 meta-driver 机械采集。
⚠️ 机制词 `readGoalNextCarrier` 命中【已完成】任务：gap-goal-next-unchanged-rounds-escalation.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [x] `node -e "const fs=require('fs'),os=require('os'),p=require('path'),cp=require('child_process');const d=fs.mkdtempSync(p.join(os.tmpdir(),'gn-'));const f=p.join(d,'r.jsonl');fs.writeFileSync(f,JSON.stringify({round:1,ts:new Date().toISOString(),facts:[{name:'goal-ring',value:{phase:'list'},state:'failed',reason:'SENTINEL-goal-store-list-failed'},{name:'goal-next',value:{rows:[],evaluated:false,cause:'goal-list-unreadable'},state:'not-evaluated',reason:'未评估（cause=goal-list-unreadable）'}]}));const r=cp.spawnSync('node',['--experimental-strip-types','packages/quay/bin/quay.ts','goal','next','--root',d,'--round-log',f],{encoding:'utf8'});const out=String(r.stderr||'')+String(r.stdout||'');if(r.status!==3){console.error('expected exit 3 NOT-EVALUATED, got '+r.status+': '+out.slice(0,300));process.exit(1)}if(out.indexOf('SENTINEL-goal-store-list-failed')<0){console.error('underlying goal-ring failure reason not carried to the goal next surface: '+out.slice(0,300));process.exit(1)}console.log('OK')"` ⇒ 喂入一条 goal-ring=failed + goal-next=not-evaluated 的轮记录时，`goal next` 仍以 exit 3 报 NOT-EVALUATED，但 stderr 同时带出 goal-ring 的底层 reason；只回传 cause 码即判失败（旧轮记录上的 carrier 也一并受益）。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）——实测：改前同一条命令 exit 1 并打印 `underlying goal-ring failure reason not carried to the goal next surface: goal next NOT-EVALUATED: round 1 carries goal-next as not-evaluated: 未评估（cause=goal-list-unreadable）`；改后 OK。
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制——修的是既有 `readGoalNextCarrier`（补上它漏读的同一轮 `goal-ring` fact），未新增并行读器/并行命令；goal-driver 写 fact 的一侧未改动。
- [x] L_G：该轴仍暗,理由:本改动只在既有 readGoalNextCarrier 里把同一轮 goal-ring fact 已有的 reason 文本带出，不新增模块、不新增依赖边，本轮没有可测的 L_D/L_G 增量读数，故未重跑 archguard。

## Touches
- `packages/quay/src/cli/goal.ts`
- `packages/quay/test/goal-round-carrier.test.mjs`
- `tasks/gap-meta-readgoalnextcarrier.md`