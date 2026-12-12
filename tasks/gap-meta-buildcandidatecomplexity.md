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
- [x] `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root . --out /tmp/ac975-matched-probe.json --json --no-write 2>/dev/null | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{let d;try{d=JSON.parse(s)}catch(e){console.error('producer printed no JSON');process.exit(1)}const m=d.complexity&&d.complexity.matched;if(!m||m.evaluated!==true){console.error('no evaluated complexity.matched block');process.exit(1)}const bad=[];for(const ax of ['changedLines','touches','testTier']){const c=(m.coverage||{})[ax];if(!c||typeof c!=='object'){bad.push(ax+': no coverage');continue}for(const arm of ['baseline','candidate']){const e=c[arm]||{};const land=(d[arm]||{}).landedTasks;if(!Number.isInteger(e.bucketed)||!Number.isInteger(e.unbucketed))bad.push(ax+'/'+arm+': bucketed/unbucketed must be integers');else if(e.bucketed+e.unbucketed!==land)bad.push(ax+'/'+arm+': '+e.bucketed+'+'+e.unbucketed+' != landedTasks '+land)}}if(bad.length){console.error(bad.join(' | '));process.exit(1)}console.log('complexity.matched ok')})"` ⇒ 生产者输出的文档携带 `complexity.matched`（evaluated:true；三轴各自 baseline/candidate 的 bucketed+unbucketed 与 landedTasks 对账；ratioByAxis 与按 baseline 分层 n 加权的重算一致），下一次 refresh 重写生产载体后 AC-975 的判据可执行并给出真实判决（⛔ 不得靠改 AC-975 的口径换绿）。

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence
- 生产者实跑（task worktree 内 `--no-write`，2026-12-12）：`complexity.matched.evaluated=true`、`reasons=[]`；coverage 三轴一律 baseline `bucketed=35 / unbucketed=1`（`landedTasks=36`）、candidate `bucketed=71 / unbucketed=5`（`landedTasks=76`）；`ratioByAxis` = changedLines 3.218857、touches 3.917809、testTier 3.917809。块之前同一命令输出里 `complexity.matched` 不存在（改前存档读数）。
- 本任务的 AC 判据原样实跑：`exit 0`，stdout 唯一一行 `complexity.matched ok`。
- AC-975 判据首次可执行并给出真实判决（生产形状载体的副本）：`exit 1`，`complexity matching not established: matched touches/>8: candidate 0.2146 landed/h vs baseline 0.2222 landed/h => ratio 0.966 < 1 (the headline improvement does not hold inside this complexity stratum)` —— `ratioByAxis` 与 `coverage` 两处对账均无异议；这正是立案时预告的实质发现（touches >8 层比 <1），不是判据写错，也**未**靠改 AC-975 口径换绿。
- 判据能取假（正/负控，同一份 AC-975 判据文本实跑）：合成已知为真载体 ⇒ `{"matched":true,...}`、`exit 0`；`ratioByAxis.changedLines += 0.01` ⇒ `disagrees with the recomputed baseline-weighted stratum ratio`、`exit 1`；`coverage.touches.candidate.bucketed=70` ⇒ `disagrees with the carrier buckets own n sum 71`、`exit 1`。同一组规则以 `plugin/test/throughput-ab.test.mjs` 的 (n1)–(n7) 固化（n2 证明加权比 1.8 会掩盖 touches/>8 的 0.750，故逐层判是必要的）。
- 未新建并行机制：唯一改动是既有生产者 `plugin/scripts/throughput-ab.ts`（新增 `buildComplexityMatched` 纯函数 + `COMPLEXITY_BOUNDARIES` 单一常量，`method.complexity.boundaries` 与匹配块共用它）及其测试文件；无新文件、无新调用者；分层速率/加权判决**不**复制进载体（由 AC-975 从两臂 buckets + windowHours 重算，`ratioByAxis` 仅作对账目标）。
该轴仍暗,理由:本轮只改既有 producer 内部的纯函数与一个常量（无新模块/包/import 边），L_D/L_G 的结构面不变；且未在 task worktree 取 archguard 读数（其 query 缓存不在该树内，analyze 未运行），故不报一个自己没取过的数。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-buildcandidatecomplexity.md`