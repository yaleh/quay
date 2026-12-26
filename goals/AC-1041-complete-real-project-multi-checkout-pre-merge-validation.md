---
id: AC-1041
title: Complete real-project multi-checkout pre-merge validation
status: draft
kind: criterion
goal: GOAL-926
criterion: node scripts/analysis/goal926-multicheckout-evidence-check.mjs
expect: PASS only after a user-run, reproducible report proves the candidate
  Goal-branch code completed the real development flow in at least two
  disposable checkouts of the same selected project, with a shared temporary
  remote, all required positive/negative cases, no writes to the original
  project directories or production remote, and actual shadow-vs-decision
  readings without a second Claim. 其中「all required positive/negative
  cases」的机械定义（2026-12-21 补）：该短语 = 下列七族，逐族各需报告里的独立读数，
  同一段读数不得顶替两族：① 并发 admission；② 重叠 Touches 拒绝；
  ③ disjoint control（同仓不相交 Touches 可同时获准）；④ 续租与过期回收（含 owner 活性判定）；
  ⑤ 旧 generation 的 release / result / landing 三条负控；⑥ fan-in 成功路径；
  ⑦ shadow 决定与实际决定逐项对照，且证明没有第二次 Claim。
  报告只写「全部通过」而不逐族给读数 ⇒ 不满足本句。
origin: User explicitly reserved the high-risk pre-merge multi-instance
  validation for a same-project real workflow; it cannot be inferred from
  fixtures or protocol unit tests.
---
