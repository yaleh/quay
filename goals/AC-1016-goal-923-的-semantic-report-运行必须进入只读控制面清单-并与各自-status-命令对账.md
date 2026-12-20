---
id: AC-1016
title: GOAL-923 的 semantic/report 运行必须进入只读控制面清单，并与各自 status 命令对账
status: achieved
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const t='plugin/test/model-batch-inventory.test.mjs';
  if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the deliverable does not exist yet');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});
  if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}
  console.log(JSON.stringify({test:t,ok:true}));
  "
expect: 退出 0 意味着：`quay driver status --all` 的只读投影包含 semantic 与 report
  两组运行读数（runId/latestRunId、state/phase、job、role、completed/total、pid/alive），并与
  `quay semantic status` / `quay report status` 对同一 run 的读数一致；absent /
  not-evaluated / active / completed / failed 五态可区分，空值与「未评估」不同形。测试文件缺失 ⇒ exit
  3；测试红 ⇒ exit 1。本 AC 不新增 driver kind。
origin: 用户 2026-12-20 授权创建 GOAL-923；对应 T4 `gap-model-batch-inventory`。实测依据：`quay
  driver status --all` 目前只列六个 resident kind；`semantic warmup status` 与 report
  run manifest 是另外两套控制面，没有统一清单。
activatedAt: 2026-12-20T04:50:26.743Z
statusLog:
  - at: 2026-12-20T19:33:29.407Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
