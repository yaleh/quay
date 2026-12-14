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
- [x] `node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-achieved-in-scope-no-owner.test.mjs` ⇒ A test that builds a record set with an ACTIVE GOAL, an achieved AC that is NOT 'long-term: true' and whose id is in standings.achievedButFailing, then asserts computeGoalGaps emits an entry for that AC with isFilingGapState(entry.state) === true; it must fail before the change (today that AC yields no entry at all) and pass after, and it must also assert a genuine standing-ok AC still yields no filing-eligible entry so the fix cannot blanket-file every achieved AC.

## DoD（draft）
- [x] 上面的判据实跑通过，且判据本身能取假（改坏实现时会红）
- [x] 若结论是「已有机制在管、只是失败」，则修那个机制，⛔ 不新建并行机制

## Evidence

缺陷与修法（**修已有机制**，⛔ 不新建并行机制）：`computeGoalGaps` 的三条 population 分支只覆盖 ① active AC、② AC-216 复验域的 long-term 臂（`standingReverifyAcs` **显式排除** active GOAL）、③ 域外冻结population。而域的谓词（Core `inAchievedReverifyScope`）是 `GOAL active ∨ long-term: true` ⇒ 「achieved ∧ GOAL 仍 active」这一臂四条分支都不收，判据每轮都算了、读数被丢弃。生产实测（`.quay/goal-round.jsonl` 2026-12-14T11:36:12.500Z）：`criteria` 里 AC-973 `status=achieved verdict=fail`，`gaps` 无该条（65 条 criteria / 46 条 gaps）。

修法 = 在同一个 `computeGoalGaps` 里补**第四条 population 分支**（同文件、同返回数组、同 `isFilingGapState` 选取面）：

- 读数 = **本轮 gate 直接量**：pass 1 遍历 active GOAL 名下**全部** AC（含 achieved）并把 verdict 落 `criteria` → `verdicts` 入参，无时差（硬规则 4b）。本轮没有该 AC 的 verdict（轮被停机截断）时才回落 I5 `achievedButFailing` 的三态。
- 两次直接量都在且**互相矛盾**（本轮 fail、I5 这一轮读成了却未把它列进任一红桶）⇒ 独立取值 `not-evaluated`（⛔ 掷硬币立案，也 ⛔ 读成绿）；I5 `evaluated=false`（重入闸拒绝 / 停机）**不构成**矛盾样本（缺值 = 未查 ≠ 为假）。
- 违反且无在飞任务 ⇒ 新 `GapState` **`active-goal-violated`**，已进 `isFilingGapState` 的 spawn 选取面 + `STATE_PLAN`（owner=driver / kind=file-task）+ `GOAL_NEXT_PRIORITY` + `GAP_STATES`。⛔ 不并入 `standing-violated`：两者成员由**不同声明**取得（GOAL 尚 active vs `long-term: true`），合并会让立案 prompt 把一条从未声明常设的判据说成「常设保证回归了」（硬规则 3b）。
- 立案 prompt（`buildGapWorkerPrompt`）增一臂：终态 = 判据重新为真 / `superseded`（带书面理由）；⛔ 声明 `long-term: true` 在本臂**不改变任何东西**（它已在域内），且⛔ 不得放宽/重锚判据来「弄绿」。

判据实跑（生产命令，worktree `/home/yale/work/quay-worktrees/gap-meta-computegoalgaps-2`）：

- `node --no-warnings --experimental-strip-types --test plugin/test/goal-driver-achieved-in-scope-no-owner.test.mjs` ⇒ **pass 6 / fail 0**。
- **取假（negative control，实测）**：把本次改动的两个实现文件 `git checkout --` 回 HEAD 后重跑同一条命令 ⇒ 首条用例红（`entryOf` 得 `null`，「achieved ∧ GOAL active 必须产生一条缺口读数」失败），恢复后绿 ⇒ 判据不是恒真。
- **负控制②**（同文件）：同一 GOAL 下此刻成立的 achieved AC ⇒ `gaps` 为**空**（⛔ 不是「所有 achieved AC 都立案」）；long-term 臂此刻成立仍出 `standing-ok` 且 `isFilingGapState===false`（两臂互不吞并）。
- 回归面：`plugin/test/goal-driver-s0*.test.mjs` + `s1*.test.mjs` ⇒ **148/148 pass**；`packages/quay/test/goal-analysis.test.mjs` + goal-next ⇒ **26/26 pass**。⚠️ `plugin/test/goal-driver-achieved-failing-scope-fact.test.mjs` 的 2 条在**基线**（`git stash` 回 HEAD）上同样是红 ⇒ ⛔ 非本次引入。
- 作用域门：`scripts/test.sh --for-task gap-meta-computegoalgaps-2 --allow-thin` ⇒ exit 0（含本次改动后的静态检查层）。
- **生产形态回放（直接量，只读）**：取 `quay goal list --json` 的 363 条真实记录 + `.quay/goal-round.jsonl` 最后一轮（2026-12-14T11:48:36Z）的 `criteria` / `achievedFailing` / `frozenFailing` / `frozenRecheck`，喂给**本次改动后**的 `computeGoalGaps` ⇒ `gaps` 46 → **47**，唯一新增条目 = `{goal: GOAL-918, ac: AC-973, state: active-goal-violated, filing: true}`，其余 46 条逐条不变（⛔ 不扩大其它 population）。
- `tsc --noEmit` ⇒ exit 0。

ADR-007 暗轴读数：
- L_G archguard: directory cycles=0 maxScc=1 (plugin/scripts key=4747cc54 evaluated=true; packages/quay/src key=26b300e9 evaluated=true); snapshot generatedAt=2026-12-14T09:04:22Z
- 本次改动零新增 import 边（`git diff` 无 `+import` 行）⇒ 依赖结构面不变；`plugin/scripts/goal-driver.ts` 仍只经 `driver-runtime.ts` 这唯一 Core-import 面。

## Touches
- `plugin/scripts/goal-driver.ts`
- `packages/quay/src/core/goal-analysis.ts`
- `plugin/test/goal-driver-achieved-in-scope-no-owner.test.mjs`
- `plugin/test/helpers/goal-driver-harness.mjs`
- `plugin/test/goal-driver-s03.test.mjs`
- `tasks/gap-meta-computegoalgaps-2.md`
