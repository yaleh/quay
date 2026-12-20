---
id: AC-1011
title: GOAL-920 的退出条件④必须由既有 replay 测试的具名机械校验覆盖
  citation/sourceHash/snapshot/tombstone/锁回收/增量命中，而不是只读生产方自报布尔
status: achieved
kind: criterion
goal: GOAL-920
criterion: |-
  node -e "
  const fs=require('fs'),cp=require('child_process');
  const FILES=['plugin/test/quay-report-incremental.test.mjs','plugin/test/quay-semantic-store-replay.test.mjs','plugin/test/quay-report-claude-map-reduce-replay.test.mjs','plugin/test/task-semantic-routine-locks.test.mjs'];
  const NEED=['A a warm cache answers every section','B one changed AC character','D a deletion is a TOMBSTONE','E a different served-model namespace','C1 a deleted section is tombstoned','C2 the tombstone SURVIVES','D1 an index entry whose object vanished','A a multi-batch','B one failing shard','C no real model is called','L3','L5','L7'];
  const ne=[],bad=[];
  for(const f of FILES)if(!fs.existsSync(f))ne.push('replay test absent: '+f);
  if(ne.length){console.error('NOT-EVALUATED: '+ne.join(' | '));process.exit(3)}
  const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap'].concat(FILES),{encoding:'utf8',maxBuffer:134217728});
  const out=String(r.stdout||'');
  if(r.status!==0)bad.push('replay tests red (exit '+r.status+')');
  for(const n of NEED)if(out.indexOf('# Subtest: '+n)<0)bad.push('missing mechanical subtest: '+n);
  if(bad.length){console.error('UNMET: '+bad.join(' | '));process.exit(1)}
  console.log(JSON.stringify({files:FILES.length,checks:NEED.length}));
  "
expect: 退出 0 意味着：退出条件④的六类机械校验由四个既有合成/脱敏 replay 测试的具名 subtest
  覆盖并且全部通过——citation/sourceHash/snapshot
  一致性（`quay-report-claude-map-reduce-replay` A/B/C）、删除 tombstone 与历史 citation
  保留（`quay-report-incremental` D、`quay-semantic-store-replay`
  C1/C2）、增量命中与单字符变更精确落点（`quay-report-incremental`
  A/B/E）、锁回收（`task-semantic-routine-locks`
  L3/L5/L7）、命名空间不混用（`quay-report-incremental` E）、零真实模型调用（replay C）。文件缺席 ⇒ exit
  3；测试红或某个具名 subtest 缺失 ⇒ exit 1（缺失与通过不同形）。本 AC 是 proposal
  `gap-goal920-exit-condition4-…` 的轻量重提：原提案要求新造 7-clause checker，被用户 2026-12-20
  驳回，改为编排既有测试。
origin: "用户 2026-12-20 明确授权「按你的建议处理」；按建议 #4 驳回 proposal task
  `gap-goal920-exit-condition4-replay-mechanical-checks-uncovered` 的「新造
  report-replay-check.ts 7-clause checker」形态，改为编排四个既有 replay/lock 测试并断言具名
  subtest。原提案候选 id AC-990 已被 GOAL-920 占用，按建议改 ID 为 AC-1011。实测依据：六条款大部分已由
  quay-report-incremental（A/B/D/E）、quay-semantic-store-replay（C1/C2/D1）、quay-re\
  port-claude-map-reduce-replay（A/B/C）、task-semantic-routine-locks（L3/L5/L7）覆盖。新
  AC 只补 goal 级读数，不重造仪器。"
activatedAt: 2026-12-20T03:15:50.955Z
statusLog:
  - at: 2026-12-20T04:58:08.829Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
---
