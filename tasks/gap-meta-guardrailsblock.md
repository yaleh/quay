---
id: gap-meta-guardrailsblock
title: throughput-ab 生产载体不产出 guardrails 块：AC-973 的护栏半（首次落地率 / worker rounds
  P50,P95 / 回归与人工干预每 landed task）无产出者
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
plugin/scripts/throughput-ab.ts writes .quay/throughput-ab.json with baseline/candidate/bootstrap/complexity but never emits the guardrails block AC-973's criterion reads, so an active goal criterion can never turn green and no task declares goal_ac: AC-973.

本轮读数（divergences.AC-973.reason）= `"acceptance failed (exit 1) — carrier has no guardrails block: only the benefit side of the exit condition is carried"`，采于 2026-12-12T10:27:11Z，由 meta-driver 机械采集。
涉及机制关键词：`guardrailsBlock`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/throughput-ab.test.mjs && node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));const g=d.guardrails;if(!g||g.evaluated!==true){console.error('carrier has no evaluated guardrails block');process.exit(1)}const n=v=>typeof v==='number'&&Number.isFinite(v);for(const k of ['firstLandingRate','regressionPerLandedTask','humanInterventionPerLandedTask']){const o=g[k];if(!o||!n(o.baseline)||!n(o.candidate)){console.error('missing numeric baseline/candidate for '+k+' (null is not 0)');process.exit(1)}}const w=g.workerRoundsPerTask||{};for(const k of ['baselineP50','candidateP50','baselineP95','candidateP95']){if(!n(w[k])){console.error('missing numeric workerRoundsPerTask.'+k);process.exit(1)}}const cw=(d.candidate||{}).windowStart,ce=(d.candidate||{}).windowEnd,gw=g.window||{};if(gw.start!==cw||gw.end!==ce){console.error('guardrails.window is not the candidate arm window');process.exit(1)}console.log('guardrails block present and window-bound')"` ⇒ The A/B carrier carries an evaluated guardrails block bound to the candidate arm window, with numeric baseline/candidate for first-landing rate, worker rounds P50/P95, regression and human intervention per landed task — AC-973's own criterion then exits 0 instead of failing closed on a missing block.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-guardrailsblock.md`