---
id: AC-969
title: timeSeries 的暗信号必须自述成因：evaluated:false 不得与「无历史」同形（硬规则 3b）
status: draft
kind: criterion
goal: GOAL-914
criterion: node --test plugin/test/meta-driver-timeseries-cause.test.mjs
expect: A root whose `.quay/goal-round.jsonl` exists but cannot be read must
  derive signals that carry a distinct cause and are NOT the same shape as the
  empty-carrier (no-history) case; red today — the signal type has no cause
  field and the caller at meta-driver.ts:1937 passes `[]`, discarding the code
  `readRoundCarrier` already computed.
origin: "readings.timeSeries: `goal:AC-964:verdict` through
  `goal:AC-968:verdict` are all `evaluated:false, count:0, value:null` with no
  accompanying cause, while the other signals in the same array are
  `evaluated:true`; and `goal:AC-936:verdict` is only 2 rounds deep against
  `divergences[AC-936].repeatCount`=101, so the derived layer is the only
  witness to a long streak and it can go dark silently (code:
  `deriveGoalCarrierSignals` output has no cause; its caller drops
  `RoundCarrierRead.code`)."
---
