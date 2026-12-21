---
id: AC-1014
title: GOAL-923 的 semantic extraction 必须使用 semantic-extractor role 并记录
  job/role/model provenance
status: achieved
kind: criterion
goal: GOAL-923
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const t='plugin/test/semantic-extractor-role.test.mjs';
  if(!fs.existsSync(t)){console.error('NOT-EVALUATED: '+t+' absent — the deliverable does not exist yet');process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',t],{encoding:'utf8',maxBuffer:134217728});
  if(r.status!==0){console.error('UNMET: '+t+' red (exit '+r.status+')');process.exit(1)}
  console.log(JSON.stringify({test:t,ok:true}));
  "
expect: 退出 0 意味着：extraction 的启动 argv 解析到 `semantic-extractor` role（`-n
  <project>-semantic-extractor`，`--model` 来自 `llm-default`），round/warmup 载体记录
  `job='semantic-extraction'`、`role`、`declaredModel`；role 缺失时 fail-closed
  并给出具名错误；extraction 不再使用 `meta-driver`。测试文件缺失 ⇒ exit 3；测试红 ⇒ exit 1。本 AC 只收
  GOAL-923 S2 的 extraction role/provenance，不改变抽取语义与模型。
origin: 用户 2026-12-20 授权创建 GOAL-923；对应 T2
  `gap-semantic-extractor-role`。实测依据：`task-semantic-routine.ts:152`
  `EXTRACTION_ROLE='meta-driver'`，抽取值借用 meta 复核/探针的 role；run journal 目前不记录
  job/role。
activatedAt: 2026-12-20T04:50:21.211Z
statusLog:
  - at: 2026-12-20T14:25:18.523Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
