---
id: AC-1019
title: GOAL-923 的冷启动必须记录 job/role/model/transport provenance 并由 semantic status 读取
status: achieved
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const t='plugin/test/semantic-coldstart-plane.test.mjs';
  if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the deliverable does not exist yet');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});
  if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}
  console.log(JSON.stringify({test:t,ok:true}));
  "
expect: 退出 0 意味着：`quay semantic warmup start` 的 run manifest/journal 记录
  `job='semantic-extraction'`、`role='semantic-extractor'`、`declaredModel`、`transport='claude-code'`；`quay
  semantic status <runId>` 从同一载体读出这些字段，pause/resume/cancel 语义不变；冷启动仍是 operator
  batch（detached run），不新增 anchor/driver kind。测试文件缺失 ⇒ exit 3；测试红 ⇒ exit 1。
origin: 用户 2026-12-20 授权创建 GOAL-923；对应 T7
  `gap-semantic-coldstart-plane-provenance`。实测依据：`semantic-warmup.ts:941` spawn
  detached runner；warmup run manifest 目前没有 job/role/transport 字段，控制面依赖 `semantic
  status`。
activatedAt: 2026-12-20T04:50:34.817Z
statusLog:
  - at: 2026-12-20T15:44:50.606Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
