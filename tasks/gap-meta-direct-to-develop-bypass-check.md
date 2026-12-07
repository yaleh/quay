---
id: gap-meta-direct-to-develop-bypass-check
title: direct-to-develop-bypass-check must return a definitive verdict instead
  of exit 3 (NOT-EVALUATED) on the production scan
status: ready
labels:
  - meta-driver
  - driver-candidate
parent: null
children: []
extra: {}
---
## Finding
This round's inert-checker reading names direct-to-develop-bypass-check: it could not read its own input (exit 3) and judged nothing, so whether a code-surface commit reached develop bypassing fan-in is UNMEASURED this round — an inert guard is a failing instrument, not a green one. All task-store mentions of this checker are closed, so nobody open owns the repair.

本轮读数（inertCheckers.names）= `["direct-to-develop-bypass-check"]`，采于 2026-12-07T10:50:22Z，由 meta-driver 机械采集。
⚠️ 机制词 `direct-to-develop-bypass-check` 命中【已完成】任务：gap-ac140-llm-command-configurable.md[done]、gap-ac169-readme-version-not-in-version-consistency-set.md[done]、gap-ac188-three-long-term-guarantee-goal-acs.md[done]、gap-ac194-bracket-filter-drops-offspine-landing-tip.md[done]、gap-ac194-bypass-check-unclassifiable-window.md[done]——问题仍在而任务已 done ⇒ 先查那些任务为何没解决它，⛔ 不要在它们旁边新造一个并行机制。

## AC（draft）
- [ ] `node --test plugin/test/direct-to-develop-bypass-check.test.mjs >/dev/null 2>&1 && node --no-warnings --experimental-strip-types plugin/scripts/direct-to-develop-bypass-check.ts --root . --baseline develop~100 --json | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const j=JSON.parse(s);if(j.evaluated!==true){console.error('NOT-EVALUATED: '+j.reason+' / '+j.reasonSecondary);process.exit(1)}console.log('evaluated:true '+j.reason)})"` ⇒ The checker's own test file passes and its production invocation on develop~100 reports evaluated:true (a definitive pass or a named violation), never exit 3 / NOT-EVALUATED.

## DoD（draft）
- [ ] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [ ] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Touches
- `plugin/scripts/direct-to-develop-bypass-check.ts`
- `plugin/test/direct-to-develop-bypass-check.test.mjs`
- `plugin/scripts/checker-mutation-cases/direct-to-develop-bypass-check.sh`
- `tasks/gap-meta-direct-to-develop-bypass-check.md`