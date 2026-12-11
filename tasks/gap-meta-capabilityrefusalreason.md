---
id: gap-meta-capabilityrefusalreason
title: "Make AC-967's carrier retreat executable: P6's capability arm currently
  blocks achieved→active de-claims"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
goal-driver's deterministic `achieved→active` retreat (AC-967) is routed through goal-store's P6, whose `activating` predicate (`nextStatus === "active" && prevStatus !== "active"`) includes achieved→active, so the non-overridable capability arm refuses every de-claim whose criterion embeds `quay task check <non-done task>`; five GOAL-918 ACs therefore stay `achieved` over non-done carriers and AC-967 can never pass.

本轮读数（divergences.AC-967.reason）= `"acceptance failed (exit 1) — achieved ACs not backed by a done experiment task: AC-961->gap-prompt-compact-driver-retry-packet:ready | AC-962->gap-event-dispatch-wakeup-fallback:ready | AC-964->gap-suite-parallel-shard-binding:ready | AC-965->gap-fleet-concurrency-resource-scan:needs-human | AC-966->gap-meta-incremental-finding-fingerprint:todo"`，采于 2026-12-11T03:37:14Z，由 meta-driver 机械采集。
涉及机制关键词：`capabilityRefusalReason`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node --test plugin/test/goal-ac-carrier-gate.test.mjs plugin/test/goal-store-declaim-activation-gate.test.mjs` ⇒ Exit 0: a temp-workspace arm writes an `achieved` AC to `active` while its criterion embeds `quay task check` on a non-done task and asserts the write is ACCEPTED, with negative arms keeping draft→active and any reopen that CHANGES the criterion text refused; production reading after the anchor restarts: AC-961/962/964/965/966 read `active` and `goal gate AC-967` passes.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `packages/quay/src/core/goal-store.ts`
- `plugin/scripts/goal-driver.ts`
- `plugin/test/goal-store-declaim-activation-gate.test.mjs`
- `tasks/gap-meta-capabilityrefusalreason.md`