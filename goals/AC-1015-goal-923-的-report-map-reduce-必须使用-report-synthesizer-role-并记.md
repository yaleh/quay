---
id: AC-1015
title: GOAL-923 的 report map/reduce 必须使用 report-synthesizer role 并记录
  job/role/model provenance
status: achieved
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const t='plugin/test/report-synthesizer-role.test.mjs';
  if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the deliverable does not exist yet');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});
  if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}
  console.log(JSON.stringify({test:t,ok:true}));
  "
expect: 退出 0 意味着：report map/reduce 的启动 argv 解析到 `report-synthesizer` role（`-n
  <project>-report-synthesizer`，`--model` 来自 `llm-default`），report run manifest
  记录 `job='report-map-reduce'`、`role`、`declaredModel`；role 缺失时 fail-closed
  并给出具名错误；report 不再使用 `task-worker`。测试文件缺失 ⇒ exit 3；测试红 ⇒ exit 1。本 AC 只收
  GOAL-923 S2 的 report role/provenance，不改变 map/reduce 语义与模型。
origin: 用户 2026-12-20 授权创建 GOAL-923；对应 T3
  `gap-report-synthesizer-role`。实测依据：`report-model-call.ts:52`
  `REPORT_MODEL_ROLE='task-worker'`，report 借用任务执行 role；run manifest 目前只记录
  role，不记录 job。
activatedAt: 2026-12-20T04:50:23.986Z
statusLog:
  - at: 2026-12-20T18:02:29.728Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
