---
id: gap-meta-refusetakedevelop
title: Every semantic doc→develop round must record a terminal even when its
  refusal is debounced
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
refuseTakeDevelop returns without writing any event when the same reason+offendingPaths recur, so a refused round has a `doc-develop-sync-semantic` begin and no terminal (17 conflict rounds, only 4 resolved and 2 refusal events recorded this window), making it indistinguishable from a round still in flight.

本轮读数（syncHealth.semanticConflict）= `17`，采于 2026-12-30T15:59:53Z，由 meta-driver 机械采集。
⚠️ 机制词 `refuseTakeDevelop` 命中【已完成】任务：gap-cross-project-dogfood-quay-self-usage-c2-rk5czv.md[done]、gap-meta-call-author-develop-take-develop-30.md[done]、gap-meta-collectsynchealth-2.md[done]、gap-meta-doc-develop-sync-semantic-take-develop-failed.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test --test-reporter=tap plugin/test/driver-filters.test.mjs > /tmp/df-round-terminal.tap; s=$?; test $s -eq 0 && grep -qE "^ok [0-9]+ - every semantic round records a terminal" /tmp/df-round-terminal.tap` ⇒ The driver-filters suite is green and contains a passing case that drives two consecutive same-cause take-develop refusals and asserts each `doc-develop-sync-semantic` begin is followed by a terminal event before the next begin (the debounce suppresses only the repeated blocker record, never the round's terminal).

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/driver-filters.ts`
- `plugin/test/driver-filters.test.mjs`
- `tasks/gap-meta-refusetakedevelop.md`