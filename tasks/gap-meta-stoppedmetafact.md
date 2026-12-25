---
id: gap-meta-stoppedmetafact
title: A stop that lands inside the meta round's criteria phase must yield a
  completed round, not a caller-abandoned one
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
runMetaRoundInner observes its stop signal only at phase boundaries, and gateCriterion → runAsync never receives that signal even though runAsync already SIGKILLs an in-flight child on abort (driver-runtime.ts:3121-3139); the sequential criteria loop over ~80 ACs is the round's longest phase, so a stop there cannot be seen within STOP_GRACE_MS_DEFAULT=5000 and the caller records an abandoned stub (record-level stopped_mid_round:true, fact named `meta-review`, observed:false) with the mechanical half's readings lost.

本轮读数（drivers.meta.lastRoundOutcome）= `"stopped-mid-round"`，采于 2026-12-25T13:16:52Z，由 meta-driver 机械采集。
涉及机制关键词：`stoppedMetaFact`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [x] `node -e "const cp=require('child_process'),fs=require('fs');const F='plugin/test/meta-round-stop-during-criteria.test.mjs';if(!fs.existsSync(F)){console.error('UNMET: witness absent: '+F);process.exit(1)}const r=cp.spawnSync(process.execPath,['--test','--test-reporter=tap',F],{encoding:'utf8',maxBuffer:67108864});const out=String(r.stdout||'')+String(r.stderr||'');if(r.status!==0){console.error('UNMET: witness red (exit '+r.status+'): '+out.slice(0,600));process.exit(1)}const N='a stop during the criteria phase yields a completed round within the caller grace';if(out.indexOf('# Subtest: '+N)<0){console.error('UNMET: witness carries no subtest named '+JSON.stringify(N)+' — the behaviour it must decide is not exercised');process.exit(1)}console.log(JSON.stringify({witness:F,ok:true}))"` ⇒ Aborting a meta round while a criterion child is running settles the round within a few seconds of the abort (the child is killed, not waited out), the round returns its own not-evaluated fact with value.stop naming the stopped phase, and computeRoundRecord over that fact reads stopped_mid_round:false — i.e. the paid-for readings survive instead of being discarded as an abandoned stub.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

- AC（witness）逐条实跑：`node -e "…（判据原文，见上）…"` 在 worktree 根执行 ⇒ `{"witness":"plugin/test/meta-round-stop-during-criteria.test.mjs","ok":true}`（exit 0，两个 subtest 均按预期命名/执行）。
- 判据能取假（DoD1）：把 `runMetaRoundInner` 里 `collectReadings(root, focus, { signal })` 的 `{ signal }` 去掉（= 修前形态）再跑同一份判据 ⇒ 正臂红：`完成的轮：记录级 stopped_mid_round 必须是 false` / `true !== false`；同时轮循环打出 late-settlement 日志（例程在宽限后才结算，其事实不进本轮）。恢复后 2/2 绿。
- 同族回归：`node --test plugin/test/meta-review-stop-cooperation.test.mjs plugin/test/meta-round-stop-during-criteria.test.mjs plugin/test/meta-driver.test.mjs` ⇒ 239 tests / 239 pass / 0 fail。
- 读数面（硬规则 3b）：`task_check` 走 native provider 的 execute->done 平标题 checkbox 闸，对 `## AC（draft）` / `## DoD（draft）` 报 `acTotal:0`；fan-in 翻 done 用的同源 shape-aware 判据 `countCompletionCheckboxes`（`ready-pool-check.ts`）对同一份 body 报 `total:3, checked:3, sectionFound:true` ⇒ 两者不是同一读数面，本条只陈述实测值。

## ADR-007 暗轴

- 该轴仍暗,理由:本次只把既有 signal 穿透进 criteria 相位的 gateCriterion 并加一条单测，未新增或搬移任何包依赖边，L_D/L_G 结构读数不因本改动变化（本任务不产生该读数）。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-round-stop-during-criteria.test.mjs`
- `tasks/gap-meta-stoppedmetafact.md`