---
id: AC-1013
title: GOAL-923 的 role carrier 必须显式声明 semantic-extractor 与 report-synthesizer，且
  role coverage checker 对常量 role 也能取假
status: superseded
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const C='plugin/.quay/profiles.yml',I='packages/quay/src/init.ts';
  const c=fs.readFileSync(C,'utf8'),i=fs.readFileSync(I,'utf8');
  const missing=[];
  for(const r of ['semantic-extractor','report-synthesizer']){
   if(!c.includes(r))missing.push(C+':'+r);
   if(!i.includes(r))missing.push(I+':'+r);
  }
  if(missing.length){console.error('UNMET: role carrier/init generator missing '+missing.join(', '));process.exit(1)}
  const t='plugin/test/profiles-role-coverage-check.test.mjs';
  if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});
  if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}
  console.log(JSON.stringify({roles:['semantic-extractor','report-synthesizer'],test:t,ok:true}));
  "
expect: 退出 0 意味着：shipped `plugin/.quay/profiles.yml` 与
  `packages/quay/src/init.ts` 的 init 模板都显式包含 `semantic-extractor` 与
  `report-synthesizer`；随后 `profiles-role-coverage-check.test.mjs` 全绿，证明 A1/A2/A3
  与负臂在真实 init 输出上成立。缺任一 role ⇒ exit 1（UNMET，不是 pass）；测试文件缺失 ⇒ exit 3；测试红 ⇒ exit
  1。
origin: 用户 2026-12-20 授权创建 GOAL-923；对应 T1
  `gap-semantic-report-roles-carrier`。实测依据：`profiles-role-coverage-check.ts:152`
  只扫描 `launchArgv("…")` 字面量，`EXTRACTION_ROLE`/`REPORT_MODEL_ROLE` 是常量；现有 witness
  测试的 `REQUESTED_ROLES` 尚未包含两个新 role，直接运行会恒绿，故 criterion 增加显式 role 存在性检查。原
  criterion 文本与修正理由见 body。
activatedAt: 2026-12-20T04:50:10.507Z
statusLog:
  - at: 2026-12-20T08:23:36.685Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
  - at: 2026-12-22T15:58:47.214Z
    from: achieved
    to: superseded
    actor: goal-cli
    reason: ""
superseded-by:
  - AC-1024
timeoutMs: 60000
---
## 判据修正（2026-12-20，创建当轮）

原 criterion 只运行 `plugin/test/profiles-role-coverage-check.test.mjs`；该测试的 `REQUESTED_ROLES` 清单尚未包含 `semantic-extractor` / `report-synthesizer`，所以 T1 落地前它会恒绿——这是空转，不是测量（硬规则 4）。

新 criterion 先对 shipped carrier 与 init generator 做**显式角色存在性检查**：缺任一 role ⇒ exit 1（UNMET，不是 not-evaluated）；两者都在时再运行 witness 测试。预期 T1 `gap-semantic-report-roles-carrier` 落地前读 UNMET，落地后转绿。原 criterion 文本与本次修正理由保留在本节。