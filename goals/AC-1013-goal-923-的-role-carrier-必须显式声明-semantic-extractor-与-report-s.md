---
id: AC-1013
title: GOAL-923 的 role carrier 必须显式声明 semantic-extractor 与 report-synthesizer，且
  role coverage checker 对常量 role 也能取假
status: active
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const t='plugin/test/profiles-role-coverage-check.test.mjs';
  if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the deliverable does not exist yet');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});
  if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}
  console.log(JSON.stringify({test:t,ok:true}));
  "
expect: 退出 0 意味着：`quay init` 的实际输出与 shipped `plugin/.quay/profiles.yml` 都声明
  `semantic-extractor` 与 `report-synthesizer` 两个 role，且
  `profiles-role-coverage-check` 的 A1/A2/A3 对它们成立；criterion 不依赖
  `launchArgv("…")` 字面量扫描——常量 role 也在 `requestedRoles` 集合里；负臂删除任一 role 的模板声明会使
  checker 与 witness 测试同时红。测试文件缺失 ⇒ exit 3（未评估，不是 pass）；测试红 ⇒ exit 1。本 AC 只收
  GOAL-923 S1 的 role carrier 与 coverage 可假性。
origin: 用户 2026-12-20 授权创建 GOAL-923；对应 T1
  `gap-semantic-report-roles-carrier`。实测依据：`profiles-role-coverage-check.ts:152`
  只扫描 `launchArgv("…")` 字面量，`EXTRACTION_ROLE`/`REPORT_MODEL_ROLE` 是常量，新 role
  会落在扫描之外；shipped 与 init 输出当前只有
  manager/outer/task-worker/selector/fix-worker/pool-judge/meta-driver。
activatedAt: 2026-12-20T04:50:10.507Z
---
