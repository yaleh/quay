---
id: gap-meta-buildguardrails
title: throughput-ab guardrails must report 'not measured' — not a violated
  bound — when the candidate arm is below the headline's sample floor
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
The same carrier answers two incompatible things about one arm: candidate.evaluated:false with reason candidate-sample-too-small (2 landings), yet guardrails.evaluated:true with violated bounds, which makes AC-973 assert a substantive 20.43pp / 41.38pp regression that a 2-landing sample cannot support — and it repeats (repeatCount 17, streak 19) at every refreeze window.

本轮读数（divergences.AC-973.reason）= `"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 20.43pp > 2pp | regressionPerLandedTask: +41.38pp > 1pp"`，采于 2026-12-12T18:29:33Z，由 meta-driver 机械采集。
⚠️ 机制词 `buildGuardrails` 命中【已完成】任务：gap-goal918-human-intervention-guardrail-causes.md[done]、gap-goal918-phase2-baseline-refreeze.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/throughput-ab.test.mjs` ⇒ The producer's guardrail arms pass, including a NEW arm in which a candidate sample below MIN_CANDIDATE_LANDED yields guardrails.evaluated:false plus a named reason and no pass/fail verdicts, while the existing at-floor measured-violation arm still yields evaluated:true, satisfied:false (a measured violation must stay a measured violation).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/throughput-ab.ts`
- `plugin/test/throughput-ab.test.mjs`
- `tasks/gap-meta-buildguardrails.md`