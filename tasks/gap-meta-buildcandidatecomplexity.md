---
id: gap-meta-buildcandidatecomplexity
title: throughput-ab 生产者必须产出 AC-975 读的 complexity.matched 块（coverage 对账 +
  ratioByAxis），否则主指标的复杂度匹配永久无载体
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-975
---
## Finding
AC-975 的判据读 `.quay/throughput-ab.json` 的 `complexity.matched`；生产者 `plugin/scripts/throughput-ab.ts` 全文没有该块（`buildCandidateComplexity` 只产出 buckets/pointEstimate/relativeImprovement），其唯一载体任务 `gap-goal918-complexity-matched-main-metric` 已是 done ⇒ 这条判据无法被任何工作变绿，而 GOAL-918 body 的退出条件首句正是「按 changed-lines/Touches/test-tier 匹配复杂度」。

本轮读数（criteria.AC-975.verdict）= `"fail"`，采于 2026-12-12T11:57:04Z，由 meta-driver 机械采集。
涉及机制关键词：`buildCandidateComplexity`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/ac975-matched-probe.json --json --no-write 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{let d;try{d=JSON.parse(s)}catch(e){console.error('producer printed no JSON');process.exit(1)}const m=d.complexity&&d.complexity.matched;if(!m||m.evaluated!==true){console.error('no evaluated complexity.matched block');process.exit(1)}const bad=[];for(const ax of ['changedLines','touches','testTier']){const c=(m.coverage||{})[ax];if(!c||typeof c!=='object'){bad.push(ax+': no coverage');continue}for(const arm of ['baseline','candidate']){const e=c[arm]||{};const land=(d[arm]||{}).landedTasks;if(!Number.isInteger(e.bucketed)||!Number.isInteger(e.unbucketed))bad.push(ax+'/'+arm+': bucketed/unbucketed must be integers');else if(e.bucketed+e.unbucketed!==land)bad.push(ax+'/'+arm+': '+e.bucketed+'+'+e.unbucketed+' != landedTasks '+land)}}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log('complexity.matched ok')})"` ⇒ 生产者输出的文档携带 `complexity.matched`（evaluated:true；三轴各自 baseline/candidate 的 bucketed+unbucketed 与 landedTasks 对账；ratioByAxis 与按 baseline 分层 n 加权的重算一致），下一次 refresh 重写生产载体后 AC-975 的判据可执行并给出真实判决（⛔ 不得靠改 AC-975 的口径换绿）。

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-buildcandidatecomplexity.md`