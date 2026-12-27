---
id: AC-1069
title: GOAL-927 退出条件点名的 AC 集合必须进入在域并各自由一次真实判据运行达成，子任务 done 与分支合并不能替代
status: achieved
kind: criterion
goal: GOAL-927
criterion: node scripts/analysis/goal927-exit-closure.mjs
expect: >
  Exit 0 only when EVERY AC id named in GOAL-927's own `## 退出条件` section is

  (a) in scope under the driver's own predicate (status in {active, achieved,

  needs-human} — the same predicate `inScopeAcsOf` uses; a draft id is named

  `not-in-scope`, never silently ignored), (b) `achieved`, (c) carries an

  `activatedAt` timestamp, and (d) has a `gate=goal` pass event in

  `.quay/gate-events.jsonl` whose timestamp is strictly later than that AC's

  `activatedAt` and whose `payload.treeSha` is a 40-hex source-tree identity.

  Every violation is named together with its observed value: `missing:` /

  `wrong-goal:` / `not-in-scope:<id>:<status>` / `missing-activation-timestamp:`

  / `not-achieved:<id>:<status>` / `no-criterion-pass:` / `unbound-identity:` /

  `pass-predates-activation:`. A DONE carrier task or a merged branch never
  makes

  this pass: the criterion reads only the goal store and the gate ledger, and an

  `achieved` status with no post-activation pass event is rejected by name (the

  direct-store-write substitution). NOT-EVALUATED is its own state (exit 3,

  distinct from both pass and fail) when the goal store is absent, GOAL-927 has

  no exit-conditions section, the section names no AC id, the ledger is

  unreadable, or the ledger holds no pass event for any named id. READ-ONLY:

  `git for-each-ref` and `git status --porcelain` are byte-identical before and

  after; no record, ref, ledger line or file is written or deleted. It does not

  re-judge any arm's product verdict, does not add a sixth arm, and does not

  activate any AC.
origin: GOAL-927 退出条件第一句（本任务 §二 逐字引用）在在域面上无任何承接：在域集合 只有 AC-1057(achieved) 与
  AC-1059(active) 两条 record timeoutMs 计量 AC，而该 句点名的五条全部
  draft、被判官的在域口径（goal-driver.ts:620-626 inScopeAcsOf） 排除。goal-driver.ts:5470
  的关闭路径只要求「全部在域 AC achieved ∧ sufficiency covered」，五个闸（goalCloseBlockFromRecords
  的三个 + 判据那一条）没有一个看 「点名的 AC 是否达成」⇒ 一旦 AC-1059 的载体做完且 goal 分支并回，关闭就只依赖 一次 LLM
  语义采样。2026-12-25 由 goal-sufficiency follow-up 立案（本任务）提出； AC 先 draft，⛔ 不造恒红/恒绿
  stub。该句句面的逐字引用与各取值定义见本任务 §二 / §三。
activatedAt: 2026-12-26T07:07:44.444Z
statusLog:
  - at: 2026-12-26T07:07:44.444Z
    from: draft
    to: active
    actor: goal-driver
    reason: "triage: activate"
  - at: 2026-12-27T12:55:00.830Z
    from: active
    to: achieved
    actor: goal-driver
    reason: "I2: criterion pass"
fidelity:
  verdict: faithful
  reason: "fidelity judge: faithful"
  at: 2026-12-26T07:07:44.443Z
timeoutMs: 30000
---
