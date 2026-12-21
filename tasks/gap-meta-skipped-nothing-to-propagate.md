---
id: gap-meta-skipped-nothing-to-propagate
title: syncHealth.lastDocToDevelop cannot express the producer's third value
  `skipped-nothing-to-propagate`
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`driver-filters.syncDocDevelopBidirectional` writes `docToDevelop:"skipped-nothing-to-propagate"` when `skipDocToDevelop` is set (called from `ready-pool-check` when the sync reading short-circuits), but `collectSyncHealth` maps only `true`/`"true"`→ok and `false`/`"false"`→refused and everything else→"unknown" — so on every benign short-circuit round the summary field for the last doc→develop outcome goes dark (this round: `lastEvent`=doc-develop-sync-bidirectional with a `lastTs`, yet `lastDocToDevelop`="unknown"), and the digest flaps between ok and unknown. The safe tri-state is right; the vocabulary is stale.

本轮读数（syncHealth.lastDocToDevelop）= `"unknown"`，采于 2026-12-21T01:48:48Z，由 meta-driver 机械采集。
涉及机制关键词：`skipped-nothing-to-propagate`（立案前已搜既有任务，无人认领）。

## Acceptance Criteria
- [x] `node --experimental-strip-types --input-type=module -e "import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import {collectSyncHealth} from './plugin/scripts/meta-mechanism-eco-readings.ts';const run=(v)=>{const d=fs.mkdtempSync(path.join(os.tmpdir(),'sh-'));fs.mkdirSync(path.join(d,'.quay'));fs.writeFileSync(path.join(d,'.quay','doc-develop-sync.jsonl'),JSON.stringify({ts:'2026-01-01T00:00:00.000Z',event:'doc-develop-sync-bidirectional',docToDevelop:v})+'\\n');try{return collectSyncHealth(d).lastDocToDevelop}finally{fs.rmSync(d,{recursive:true,force:true})}};const bad=[];if(run('skipped-nothing-to-propagate')==='unknown')bad.push('skip value still reads unknown');if(run('true')!=='ok')bad.push('true no longer reads ok');if(run('false')!=='refused')bad.push('false no longer reads refused');if(run('garbage-value')!=='unknown')bad.push('an unrecognized value no longer reads unknown (the control arm was absorbed)');if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log(JSON.stringify({skip:run('skipped-nothing-to-propagate'),control:'unknown'}))"` ⇒ A bidirectional record carrying `skipped-nothing-to-propagate` yields something other than "unknown" (either a distinct skipped/not-attempted state or "ok" if the implementer documents that nothing-to-propagate IS success), while `true`→ok, `false`→refused and a genuinely unrecognized value→unknown still hold — so the fix cannot be 'stop returning unknown'.

## Definition of Done
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- plugin/scripts/meta-mechanism-eco-readings.ts
- plugin/scripts/meta-driver.ts
- plugin/probes/meta-driver.md
- plugin/test/goal-invariants-standing.test.mjs
- plugin/test/meta-driver.test.mjs
- tasks/gap-meta-skipped-nothing-to-propagate.md

## Evidence
实现落在**既有**读数函数上（⛔ 无新机制）：`collectSyncHealth` 多认写侧的第三值
`"skipped-nothing-to-propagate"` ⇒ 新读数态 `"skipped"`（与 `"ok"`/`"refused"`/`"unknown"` 并列，
⛔ 不并进 `"ok"`：硬规则 3 枚举——「跑过且成功」与「测出无需跑」是两种结局）。摘要那格把
`"skipped"` 与 `"ok"` 同投 healthy token（摘要问的是「最近是否在失败」，短路⛔ 非失败；否则每轮
「有没有东西可推」的交替都会唤醒语义半＝硬规则 4 推论一），读数本身仍区分两者。

2026-12-21 实测（worktree `gap-meta-skipped-nothing-to-propagate`，HEAD ea134d25f）：
- AC 判据原样真跑 ⇒ `{"skip":"skipped","control":"unknown"}`，exit 0。
- 判据能取假（DoD 1）：把实现里的字面量改坏成 `skipped-nothing-to-propagate-TYPO` ⇒ 判据 exit 1
  （`skip value still reads unknown`），常设不变式同时红；`git checkout --` 还原后 exit 0。
  ⇒ 正臂（skip≠unknown）与反臂（`true`/`false`/garbage 的对照）都真的在判，不是放宽 unknown 换来的。
- 反臂对照：`garbage-value` 仍 ⇒ `unknown`（AC 的 control arm），读侧没有变成「什么都收」。
- 套件：`node --experimental-strip-types --test plugin/test/meta-driver.test.mjs` ⇒ 229/229；
  `plugin/test/goal-invariants-standing.test.mjs` ⇒ 20/20（新增常设不变式：写侧词表 → 读侧状态，
  外加 bogus 反臂）。
- 生产载体读数：`.quay/doc-develop-sync.jsonl` 里 `"docToDevelop":"true"`=4910、
  `"false"`=1049、`"skipped-nothing-to-propagate"`=25 ⇒ 修前这 25 条逐轮结局全被读成「未评估」。
- 同载体字段的**另一个读者**按位置查过：`plugin/scripts/driver-filters.ts:1170` `isSyncClearedEvent`
  有意不改——短路不是一次成功的 propagate，⛔ 不能拿它清除仍在持续的 take-develop 拒绝（改坏会把
  阻塞在读数里抹掉）。两个读者，一个修、一个校验后保持。

## Dark axis (ADR-007)
- L_D import-graph-check: files=757 edges=2393 valueSccs=0 typeSccs=0 reverseEdges=0
- L_G 该轴仍暗,理由:本轮只扩既有读数的取值词表，未新增模块/依赖边，L_G 全仓扫描本轮未跑