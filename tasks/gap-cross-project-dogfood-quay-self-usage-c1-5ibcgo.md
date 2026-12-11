---
id: gap-cross-project-dogfood-quay-self-usage-c1-5ibcgo
title: "[cross-project dogfood] Quay's ready-pool-check flags AC text containing
  '落地后' as executor-unsatisfiable even when it is only a deadline bound…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-1219726-1796982294586-5ibcgo` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: Quay's ready-pool-check flags AC text containing '落地后' as executor-unsatisfiable even when it is only a deadline bound ('不晚于落地后 30 天'), parking a satisfiable task needs-human.

**Quay-side components**: `plugin/scripts/ready-pool-check.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired.md:69` — AC4（机制落点）只改 MANIFEST `adjudicated[]`：把 7 条 `reviewAfter` 续期到新日期（晚于落地时刻、不晚于落地后 30 天）；… 贴 `git diff`。
- `tasks/gap-instrument-decay-fan-in-step-trace-adjudications-expired.md:97` — 阻碍原因：unsatisfiableUnannotatedAc=[AC4（机制落点）…]（连续 3 轮被结构上不可派的拦截挡住 ⇒ 作者/人改写）
- `plugin/scripts/ready-pool-check.ts:1108` — UNSATISFIABLE_AC_AFTER_LANDING_PHRASES = Object.freeze([ "合入 develop", "落地后" ]); declaresUnsatisfiableByExecutor (1156) matches unless an evidence-demand verb / conditional marker precedes it in the same 。；/newline clause (1135-1164).
- `.quay/needs-human-parking-recheck.json:48` — "judge": "unsatisfiableUnannotatedAc" … "note": "judge unsatisfiableUnannotatedAc still fires"

- round: `cpd-1219726-1796982294586-5ibcgo` (record `cross-project-dogfood@cpd-1219726-1796982294586-5ibcgo::c1`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Answer
The claim HOLDS, and the defect is fixed on Quay's own tree.

**Reproduction (before the fix)**: importing `declaresUnsatisfiableByExecutor` / `judgeUnsatisfiableUnannotatedAc` from the task worktree and feeding the verbatim AC4 item printed `declaresUnsatisfiableByExecutor(AC4) = true`, `judge status = hit`. The phrase `落地后` sits in `不晚于落地后 30 天`, whose clause prefix (`…续期到新日期（晚于落地时刻、不晚于`) carries neither an evidence-demand verb nor a conditional marker, so the existing position judgment treated the deadline as a declaration.

**Corpus reading (hard rule 5b — fix the family, not just the named instance)**: running the SAME judge over all 3376 `tasks/*.md` found **19** unchecked AC/DoD hits; exactly **1** of them is the deadline-bound shape (the cited AC4) and the other **18** are genuine post-landing / production-carrier declarations (`落地后时间窗内…`, `实现落地后，….quay/…jsonl 中…条数 ≥ 3`, …) that MUST stay HIT. So this is a one-instance family, not a mass mis-classification.

**Fix** (`plugin/scripts/ready-pool-check.ts`): add the closed enum `TEMPORAL_BOUND_OPERATORS` (`不晚于` / `不早于` / `不迟于` / `晚于` / `早于` / `迟于` / `截止`) and make `inDeclarativePosition` return false when the phrase is the **OPERAND** of one of them — the operator must GOVERN the phrase (immediately before it, spaces/brackets allowed). ADJACENCY is the judgment: an unrelated `晚于` earlier in the same clause does NOT clear a real declaration (`…commit 晚于基线，落地后实测复查…` stays HIT), so the fix is not a blanket "clean".

**After the fix**: the same reproduction prints `declaresUnsatisfiableByExecutor(AC4) = false`, `judge status = clean`; the corpus run still reports **18** hits — the 18 real declarations, all preserved verbatim.

**Not changed (deliberately)**: the `（待外部）` annotation is still the author's to write; this check still only reads the author's own words. The human-gate family and the evidence-instruction/hypothetical exclusions are untouched.

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Touches
- `plugin/scripts/ready-pool-check.ts`
- `plugin/test/ready-pool-check-s22.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-5ibcgo.md`

## Dark Axis
- 该轴仍暗，理由：本任务只改 `ready-pool-check.ts` 里一个判定函数的闭集枚举与位置判断（外加一条回归用例），不新增模块、依赖边或包，无可采的 L_D/L_G 读数。