---
id: AC-1018
title: GOAL-923 的已有 workspace 必须能 comment-preserving 地升级 profiles 并 fail-closed
status: achieved
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const t='plugin/test/profiles-upgrade-roles.test.mjs';
  if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the deliverable does not exist yet');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});
  if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}
  console.log(JSON.stringify({test:t,ok:true}));
  "
expect: 退出 0 意味着：对已有 `.quay/profiles.yml` 的 workspace，upgrade 能
  comment-preserving 地补齐 `semantic-extractor` / `report-synthesizer` 两个
  role，保留用户已有的 launcher/model/env 值，重复执行幂等；缺失 role 时 `launchArgv` fail-closed
  且错误信息点名 upgrade 命令，不静默回退到 `worker-default`。测试文件缺失 ⇒ exit 3；测试红 ⇒ exit 1。
origin: 用户 2026-12-20 授权创建 GOAL-923；对应 T6
  `gap-profiles-upgrade-roles`。实测依据：`quay init` 对 `.quay/profiles.yml` 是
  create-if-absent（`init.ts:1977`），已有 workspace 不会自动获得新 role；`launchArgv` 缺 role
  会抛错。
activatedAt: 2026-12-20T04:50:32.115Z
statusLog:
  - at: 2026-12-20T11:01:38.779Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
