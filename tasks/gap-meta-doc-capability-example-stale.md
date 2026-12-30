---
id: gap-meta-doc-capability-example-stale
title: "Restore GOAL-932 AC-1101: make the doc's `domain-history-capabilities`
  example equal the shipping capability document again"
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
goal_ac: AC-1101
---
## Finding
AC-1101 (GOAL-932 Q1) is `achieved` while its own criterion is red: `node scripts/analysis/domain-history-contract.mjs --check` exits 1 with 7 pass · 1 fail, the failing arm being DOCS/DOC-CAPABILITY-EXAMPLE-STALE — the fenced `domain-history-capabilities` example in docs/references/domain-history-contract.md no longer canonicalises equal to `buildCapabilitiesDocument()`. The AC's original carrier task is `done`, so no live task declares goal_ac: AC-1101 (handler absent).

本轮读数（criteria[53].verdict）= `"fail"`，采于 2026-12-30T05:15:46Z，由 meta-driver 机械采集。
涉及机制关键词：`DOC-CAPABILITY-EXAMPLE-STALE`（立案前已搜既有任务，无人认领）。

## AC（draft）
- [ ] `node scripts/analysis/domain-history-contract.mjs --check` ⇒ Exit 0: all eight arms pass, with the DOCS arm reading the doc's capability example field-by-field equal to the shipping document (the checker is read-only by construction, so this runs as a pure reading).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `docs/references/domain-history-contract.md`
- `packages/quay/src/semantic/domain-history/capabilities.ts`
- `tasks/gap-meta-doc-capability-example-stale.md`