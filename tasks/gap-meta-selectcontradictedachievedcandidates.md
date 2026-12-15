---
id: gap-meta-selectcontradictedachievedcandidates
title: selectContradictedAchievedCandidates 把 AC-987 选进自己的候选集 ⇒
  contradictedAchieved 永远为 null（自指死锁）
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-987
---
## Finding
The candidate selector selects every achieved GOAL-918 AC whose criterion names 'guardrails' and reads '.quay/throughput-ab.json'; AC-987's own criterion carries both tokens and its record is achieved, so the producer runs AC-987 against a draft whose goalOutcome.contradictedAchieved is still null → exit 3 → the whole reading becomes evaluated:false → the published field is null → AC-987 exits 3 forever; the same activation reds the test's pinned expectation of exactly [AC-973, AC-986].

本轮读数（divergences[4].repeatCount）= `3`，采于 2026-12-15T14:22:36Z，由 meta-driver 机械采集。
涉及机制关键词：`selectContradictedAchievedCandidates`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/goal-outcome-contradicted-achieved.test.mjs && node --experimental-strip-types -e "import('./plugin/scripts/throughput-ab.ts').then(m=>{const f=m.readGoalAcFactsSync(process.cwd());if(f===null){console.error('goal store unreadable');process.exit(3)}const s=m.selectContradictedAchievedCandidates(f).map(x=>x.id);if(s.indexOf('AC-987')>=0){console.error('AC-987 is still its own candidate: '+JSON.stringify(s));process.exit(1)}if(s.length===0){console.error('selector selects nothing: a measured empty set with no evidence behind it');process.exit(1)}console.log('candidates='+s.join(','))})"` ⇒ On the live store the selector no longer returns AC-987 while still selecting a real guardrail-decided AC, the shipped contradicted-achieved test is green, and a producer build can publish goalOutcome.contradictedAchieved as a measured value instead of null.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/goal-outcome-contradicted-achieved.test.mjs`
- `tasks/gap-meta-selectcontradictedachievedcandidates.md`