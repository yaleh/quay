---
id: gap-meta-resolveevidence
title: meta-driver 证据闸必须接受它自己允许的数组寻址：数字下标不得让正确的 autoDrive 静默消失
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-973
---
## Finding
resolveEvidence 只按 `<数组名>.<业务键>.<字段>` 寻址；语义半自然会写的 `divergences.0.repeatCount` 与 `divergences[0].repeatCount` 都解析成 undefined，闸随即以「证据解析不出」拒掉正确且可执行的工作（AC-973 的 guardrails 臂充足性修法就是这样丢掉的），而拒绝理由只落在下一轮全新上下文读不到的轮载体里 ⇒ 同一语法错误会无限重复；reproduce with: grep -c '在本轮读数里解析不出' .quay/meta-driver-round.jsonl

本轮读数（divergences.AC-973.repeatCount）= `16`，采于 2026-12-12T18:03:21Z，由 meta-driver 机械采集。
⚠️ 机制词 `resolveEvidence` 命中【已完成】任务：gap-meta-driver-admission-gates-pass-when-they-cannot-know.md[done]、gap-meta-goaldriverchildtimeoutms.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [x] `node --experimental-strip-types --input-type=module -e "import { resolveEvidence } from './plugin/scripts/meta-driver.ts'; const r={divergences:[{id:'AC-973',kind:'active-but-failing',repeatCount:16}],drivers:[{kind:'goal',running:true}]}; const want=[['divergences.AC-973.repeatCount',16],['divergences.0.repeatCount',16],['divergences[0].repeatCount',16],['drivers.0.running',true]]; const bad=want.filter(([k,v])=>resolveEvidence(r,k)!==v).map(([k])=>k); const neg=['divergences.99.repeatCount','divergences[9].repeatCount','divergences.AC-999.repeatCount'].filter((k)=>resolveEvidence(r,k)!==undefined); if(bad.length||neg.length){console.error('unresolved='+bad.join(',')+' | resolved-but-must-not='+neg.join(','));process.exit(1)} console.log('all array addressing forms resolve; out-of-range stays undefined')"` ⇒ 业务键、点号数字下标、方括号下标三种寻址在同一份读数对象上解析出同一个值；越界或不存在的下标仍返回 undefined（不把「读不懂」伪装成「有证据」），业务键寻址与现有单测行为不变

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

- AC 实跑通过（worktree 内，2026-12-13）：`all array addressing forms resolve; out-of-range stays undefined`。
- 负控制（判据能取假）：把 `resolveEvidence` 还原为 HEAD 版本后重跑同一条命令 ⇒ `unresolved=divergences.0.repeatCount,divergences[0].repeatCount,drivers.0.running`；单测随之 `not ok 57`（214→213 pass）。
- 单测：`node --experimental-strip-types --test --test-reporter=tap plugin/test/meta-driver.test.mjs` ⇒ 214 pass / 0 fail；同源 `goalAcFromEvidenceKey` 与 `resolveEvidence` 共用同一分词器（硬规则 5b）。
- 既有机制核对：`gap-meta-driver-admission-gates-pass-when-they-cannot-know`（null vs undefined 三态）与 `gap-meta-goaldriverchildtimeoutms`（AC-911 渲染）都不涉及数组下标寻址 ⇒ 本任务修的是同一函数的另一处缺陷，⛔ 未新建并行机制。
- 该轴仍暗,理由:本任务只补 resolveEvidence 的寻址形态（单函数 leaf，无 import 边/包依赖变化），未采集 L_D/L_G 数值读数。

## Touches
- `plugin/scripts/meta-driver.ts`
- `plugin/test/meta-driver.test.mjs`
- `tasks/gap-meta-resolveevidence.md`