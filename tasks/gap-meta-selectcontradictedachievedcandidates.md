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
- [x] `node --test plugin/test/goal-outcome-contradicted-achieved.test.mjs && node --experimental-strip-types -e "import('./plugin/scripts/throughput-ab.ts').then(m=>{const f=m.readGoalAcFactsSync(process.cwd());if(f===null){console.error('goal store unreadable');process.exit(3)}const s=m.selectContradictedAchievedCandidates(f).map(x=>x.id);if(s.indexOf('AC-987')>=0){console.error('AC-987 is still its own candidate: '+JSON.stringify(s));process.exit(1)}if(s.length===0){console.error('selector selects nothing: a measured empty set with no evidence behind it');process.exit(1)}console.log('candidates='+s.join(','))})"` ⇒ On the live store the selector no longer returns AC-987 while still selecting a real guardrail-decided AC, the shipped contradicted-achieved test is green, and a producer build can publish goalOutcome.contradictedAchieved as a measured value instead of null.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Fix
`selectContradictedAchievedCandidates` 增加一条**结构性**排除：判据里点名了本次读数**产出**的字段（`contradictedAchieved`，新常量 `CONTRADICTED_ACHIEVED_FIELD`）的 AC，是该读数的消费者，不能同时是它的输入。业界面（`guardrails` ∧ carrier 路径）这一对 token 无法把消费者与证据分开——AC-987 的判据正是靠检查这两个 token 来工作的，所以它必然自选。⛔ 不是 AC-987 的 id 特例。既有选择器收窄，未新建并行机制。

## Readings
判据实跑（worktree `gap-meta-selectcontradictedachievedcandidates` @ b8d443d7b）：`node --test plugin/test/goal-outcome-contradicted-achieved.test.mjs` ⇒ tests 8 pass 8 fail 0；同命令里的 selector 段 ⇒ `candidates=AC-973,AC-986`（AC-987 已不在候选集），exit 0。

负控制（把新增那一条 filter 删掉、其余不动）：selector ⇒ `AC-987 is still its own candidate: ["AC-973","AC-986","AC-987"]`，exit 1；同一棵树上的 `node --test` ⇒ exit 1。⇒ 判据能取假。

生产载体（同一 substrate，`--no-write --json`，root=/data/home/yale/work/quay，guardrails.evaluated=true）：
- 改前（现网 carrier，2026-12-15T21:28Z）：`goalOutcome.contradictedAchieved=null`，detail 明说 `AC-987: not-evaluated (declared) … contradictedAchieved is not an array`。
- 改后：`goalOutcome.contradictedAchieved=["AC-973"]`，`detail=null`，`notMet=["AC-968","AC-974","AC-975"]`（⛔ 未被 AC-973 污染），`guardrailViolations=["firstLandingRate","humanInterventionPerLandedTask","regressionPerLandedTask","workerRoundsPerTaskP95"]`。

- L_D phase-declare: docLines=0 codeLines=31 ratio=0 verdict=PASS flagged=false（`plugin/scripts/phase-declare.ts --ld-reading --numstat-file`，本 diff 2 文件）
- L_G: 该轴仍暗,理由:本次只在既有选择器上收窄候选范围（一个新常量 + 一条 filter）并加一条测试臂，无新增模块或依赖方向变化，未重建 archguard 图快照，故无可采的结构轴数值读数。

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/goal-outcome-contradicted-achieved.test.mjs`
- `tasks/gap-meta-selectcontradictedachievedcandidates.md`