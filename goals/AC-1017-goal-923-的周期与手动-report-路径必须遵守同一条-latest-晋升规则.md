---
id: AC-1017
title: GOAL-923 的周期与手动 report 路径必须遵守同一条 latest 晋升规则
status: achieved
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const t='plugin/test/report-promotion-single-rule.test.mjs';
  if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the deliverable does not exist yet');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});
  if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}
  console.log(JSON.stringify({test:t,ok:true}));
  "
expect: 退出 0 意味着：周期 `report-refresh` 与手动 `report run` 遵守同一条 latest
  晋升规则——deterministic、partial、failed、cancelled、empty/未校验的 report 都不得移动
  `latest`；只有冻结 snapshot 完整覆盖、实际 Claude map/reduce、citations 逐条校验通过的 report
  才能移动它。依赖 AC-1004 的实现任务 `gap-goal920-latest-promotion-model-citation-gate`；本 AC
  不重复 AC-1004 的生产指针判据本身，只证明两条路径规则一致。测试文件缺失 ⇒ exit 3；测试红 ⇒ exit 1。
origin: 用户 2026-12-20 授权创建 GOAL-923；对应 T5
  `gap-report-promotion-single-rule`。实测依据：`report-refresh-routine.ts` 的
  `runReportPipeline` 调 `executeReportRun` 不传 model seam，周期刷新是 deterministic
  且会移动 latest；手动 `report run --model` 才走模型。
activatedAt: 2026-12-20T04:50:29.409Z
statusLog:
  - at: 2026-12-21T13:21:30.314Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
