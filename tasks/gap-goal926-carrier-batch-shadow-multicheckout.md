---
id: gap-goal926-carrier-batch-shadow-multicheckout
title: GOAL-926 的三条上层载体（shadow / multicheckout / evidence）：AC-1039 / AC-1040 / AC-1041
status: ready
labels:
  - gap
  - test
parent: null
children: []
extra:
  schema: execution
  goal: GOAL-926
depends_on:
  - gap-goal926-carrier-batch-readiness-lease-settlement
---
**type:** proposal

## Proposal

G1（readiness/lease/settlement）落地后，剩余三条：AC-1039 shadow observation、AC-1040 multicheckout validation harness、AC-1041 real multi-checkout evidence。本任务 depends_on G1；AC-1041 的七族报告按 AC-1041 expect 逐族给读数。

## AC

- [ ] AC1｜三条载体：`plugin/test/claim-shadow-driver-observation.test.mjs`、`plugin/test/goal926-multicheckout-validation.test.mjs`、`scripts/analysis/goal926-multicheckout-evidence-check.mjs`；criterion 逐条 exit 0，各带具名负臂 exit 1。
- [ ] AC2｜激活 AC-1039/1040/1041；AC-1067 重跑 exit 0（0 draft，九条全 in-domain），stdout 含九条 per-AC 表；贴两臂。
- [ ] AC3｜AC-1041 的七族报告逐族有读数（并发 admission / 重叠 Touches 拒绝 / disjoint control / 续租回收 / 旧 generation 负控 / fan-in 成功 / shadow-vs-decision 无第二次 Claim）；⛔ 只写「全部通过」。
- [ ] AC4｜未改 GOAL-926 正文；`git diff --name-only develop...HEAD` 只含 Touches。

## DoD

真实落地 = 三条载体可执行、三条 AC active、AC-1067 exit 0 且九条表可复核、AC-1041 七族报告在场。

## Touches

- plugin/test/claim-shadow-driver-observation.test.mjs (new)
- plugin/test/goal926-multicheckout-validation.test.mjs (new)
- scripts/analysis/goal926-multicheckout-evidence-check.mjs (new)
- goals/AC-1039-observe-production-shaped-claim-shadow-decisions.md
- goals/AC-1040-build-isolated-multi-checkout-validation-harness.md
- goals/AC-1041-complete-real-project-multi-checkout-pre-merge-validation.md
- tasks/gap-goal926-carrier-batch-shadow-multicheckout.md
