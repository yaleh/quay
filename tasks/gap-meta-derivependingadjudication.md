---
id: gap-meta-derivependingadjudication
title: "A draft adjudication older than the meta round carrier is re-escalated
  forever: persist its subject goal on the GOAL record"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
`pendingAdjudication` is derived only from accepted-decision facts in the non-durable `.quay/meta-driver-round.jsonl`, whose retained window begins 2026-12-19T12:09Z — after GOAL-919 (filed 2026-12-13) and GOAL-922 (routed from a 2026-12-19T11:31:43Z reading) were filed, and no accepted decision for GOAL-918 exists anywhere in the carrier. The draft GOAL records themselves carry no subject-goal field, so the two drafts encoding this exact ruling are permanently unlinkable and every round re-derives `escalate-needs-human` for GOAL-918 with `pendingAdjudication: null` — the same AC-968 recommendation has now been produced 107 consecutive rounds while repeatCount-0 divergences sit beside it unseen.

本轮读数（goalOutcomeDisposition.carrierAction）= `"escalate-needs-human"`，采于 2026-12-23T18:42:42Z，由 meta-driver 机械采集。
⚠️ 机制词 `derivePendingAdjudication` 命中【已完成】任务：gap-meta-extractrouteddispositiondecisions-2.md[done]、gap-meta-extractrouteddispositiondecisions.md[done]、gap-meta-pendingadjudication.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/meta-driver-pending-adjudication-durable-link.test.mjs` ⇒ Positive arm: a draft GOAL whose record carries the subject-goal link makes `pendingAdjudication` name that draft even when the carrier holds no routing round for it (rotation-proof, git-visible). Negative arm: no link and no routing record still yields null — no title/prose guessing — so the fix cannot manufacture a pending adjudication out of nothing.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/meta-goal-outcome-disposition.ts`
- `plugin/scripts/meta-driver.ts`
- `packages/quay/src/core/goal-store-types.ts`
- `packages/quay/src/core/goal-store.ts`
- `plugin/test/meta-driver-pending-adjudication-durable-link.test.mjs`
- `tasks/gap-meta-derivependingadjudication.md`