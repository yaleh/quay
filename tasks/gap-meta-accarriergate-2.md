---
id: gap-meta-accarriergate-2
title: The goal-driver's carrier gate grandfathers zero-link ACs of any age, so
  a newly filed AC is auto-achieved and instantly reddens AC-967
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-967
---
## Finding
`acCarrierGate` returns `unlinked` for zero `goal_ac` links and the I2 flip branch allows `backed || unlinked`, while AC-967's criterion treats zero links as a violation — so the legacy escape hatch ('历史 achieved 记录原样不动') silently applies to ACs born after the rule, as AC-971 was (0 links, activated 08:12:07, achieved 08:16:59).

本轮读数（divergences.AC-967.reason）= `"acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-971->no-linked-task"`，采于 2026-12-12T08:16:41Z，由 meta-driver 机械采集。
⚠️ 机制词 `acCarrierGate` 命中【已完成】任务：gap-goal-driver-accarriergate-done-literal-canonicalization.md[done]、gap-goal918-achieved-requires-done-carrier.md[done]、gap-goal918-carrier-retreat-prod-shaped-gate.md[done]、gap-meta-accarriergate.md[done]、gap-meta-computeworkerroundaction.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/goal-ac-carrier-gate-postrule.test.mjs` ⇒ Exit 0 only once a real goal round proves both arms — an AC born after AC-967's activation with zero `goal_ac` links is NOT flipped to `achieved` (and an already-achieved one is retreated to `active`), while a pre-rule zero-link AC still flips. Red today: that file does not exist.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-ac-carrier-gate.test.mjs`
- `plugin/test/goal-ac-carrier-gate-postrule.test.mjs`
- `tasks/gap-meta-accarriergate-2.md`