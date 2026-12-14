---
id: gap-meta-computegoalgaps-2
title: An achieved AC whose GOAL is still active has no gap owner when its
  criterion goes red
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
computeGoalGaps handles only {active} ∪ {long-term standing} ∪ {out-of-scope frozen}; an achieved, non-long-term AC in an ACTIVE goal that is in the reverify scope falls through `status !== "active"` (goal-driver.ts:2743), so its achieved-failing verdict is computed every round and silently discarded — AC-973 has been achieved-but-failing for 15 consecutive meta-driver rounds with no gap entry, no task and no retreat.

本轮读数（divergences）= `[{"id":"AC-968","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — improvement CI lower bound not > 0: {\"evaluated\":true,\"reason\":null,\"detail\":null,\"method\":\"seeded-poisson-count-bootstrap-difference-of-rates\",\"resample\":\"uniform-with-replacement-from-each-arms-landed-set\",\"assumption\":\"each arm's landing count is Poisson(n_observed); rate = count / that arm's window hours; the two windows are disjoint (candidate starts 2026-12-12T17:00:00.000Z at/after baseline end 2026-12-12T17:00:00.000 … [truncated, 607 chars of stderr omitted]","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":15,"lastRecommendation":"No dispatch and no re-measure: every task declaring AC-968 is done, so the worker pipeline has nothing to hand this to, and re-running a measured negative changes nothing — but GOAL-919 (draft, 1.43d) was filed on the premise that the window COULD NOT be evaluated, and a person answering it today should know the measurement now runs and returns a definite negative, so 'extend the window / lower the floor' would be answering a superseded question.","recurrenceEvaluated":true},{"id":"AC-973","status":"achieved","verdict":"fail","reason":"acceptance failed (exit 1) — guardrails not satisfied: firstLandingRate: dropped 13.62pp > 2pp","kind":"achieved-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":15,"lastRecommendation":"A person must choose one of: anchor AC-973 to the frozen window it was achieved on, re-scope it to a fixed snapshot, or retire it under GOAL-919 — a machine must not re-tick it or loosen the 2pp bound; separately the one unpark-passed entry, gap-ac255-worker-kind-explicit-stop-never-resumed (unpark check exits 0 and prints 'unparked' while the marker is still set), is a person's marker removal, and since its status is already done nothing starves behind it.","recurrenceEvaluated":true},{"id":"AC-974","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — point estimate below the exit condition: -24.87% < +10% (bootstrap ciLow>0 alone is not the exit condition)","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":15,"lastRecommendation":"Leave it active — do not dispatch a worker to manufacture a positive from a measured negative; the disposition is already queued as GOAL-919 (draft, 1.43d), while the unadjudicated queue itself (GOAL-916 10.37d, GOAL-915 37.57d) is the older, larger blockage than this AC.","recurrenceEvaluated":true},{"id":"AC-975","status":"active","verdict":"fail","reason":"acceptance failed (exit 1) — complexity matching not established: matched changedLines/51-200: candidate 0.2201 landed/h vs baseline 0.3194 landed/h => ratio 0.689 < 1 (the headline improvement does not hold inside this complexity stratum) | matched changedLines/>200: candidate 0.8253 landed/h vs baseline 0.9167 landed/h => ratio 0.900 < 1 (the headline improvement does not hold inside this complexity stratum) | matched changedLines: baseline-weighted  … [truncated, 1644 chars of stderr omitted]","kind":"active-but-failing","handler":{"kind":"none","state":"absent"},"repeatCount":15,"lastRecommendation":"No dispatch, no re-measure, and do not hold it as an independent open item: this belongs in the goal-level outcome the carrier already carries (the surface AC-981 tests), and its durable resolution is the person ruling GOAL-919, not a machine re-scoping the AC.","recurrenceEvaluated":true}]`，采于 2026-12-14T11:37:35Z，由 meta-driver 机械采集。
⚠️ 机制词 `computeGoalGaps` 命中【已完成】任务：gap-ac241-frozen-bare-failure-exits-have-no-owner.md[done]、gap-ac242-derived-criterion-double-judged-and-amendment-unguarded.md[done]、gap-ac259-resident-kernel-never-runs-landed-prefiling-recheck.md[done]、gap-ac903-retired-goal-active-ac-phantom-workable-spawn.md[done]、gap-ac972-throughput-routine-witness-anchor.md[done]、gap-meta-computegoalgaps.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-achieved-in-scope-no-owner.test.mjs` ⇒ A test that builds a record set with an ACTIVE GOAL, an achieved AC that is NOT 'long-term: true' and whose id is in standings.achievedButFailing, then asserts computeGoalGaps emits an entry for that AC with isFilingGapState(entry.state) === true; it must fail before the change (today that AC yields no entry at all) and pass after, and it must also assert a genuine standing-ok AC still yields no filing-eligible entry so the fix cannot blanket-file every achieved AC.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-driver-achieved-in-scope-no-owner.test.mjs`
- `tasks/gap-meta-computegoalgaps-2.md`