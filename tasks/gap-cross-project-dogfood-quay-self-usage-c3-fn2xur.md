---
id: gap-cross-project-dogfood-quay-self-usage-c3-fn2xur
title: "[cross-project dogfood] On exit-0 'no valid pick' the selector
  dispatches candidates[0] of a shuffled list, charging an arbitrary task with
  a…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-3599515-1796652437065-fn2xur` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: On exit-0 'no valid pick' the selector dispatches candidates[0] of a shuffled list, charging an arbitrary task with a real worker round ('fallback to first shuffled candidate').

**Quay-side components**: `plugin/scripts/driver-runtime.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `.quay/worker-outcome.jsonl:?` — selector_reason ends "fallback to first shuffled candidate"; the same record carries task="gap-ac270-master-moved-to-untagged-workflow-commits" with exit_code:0, i.e. the arbitrary fallback was dispatched and ran.
- `.quay/worker-outcome.jsonl:1298` — "task":"gap-live-voice-run-digest-evaluation-signal" ... "selector_reason":"... fallback to first shuffled candidate","exit_code":0,"final_state":"exited-not-landed" — the task the model never chose paid a 1790s worker round.
- `/data/home/yale/work/quay/plugin/scripts/driver-runtime.ts:2985` — const fallback = candidates[0]; ... reason: `selector worker returned no valid pick (exit ${exitCode}...); fallback to first shuffled candidate`
- `/data/home/yale/work/quay/plugin/scripts/driver-runtime.ts:2941` — `Candidate task ids (ready pool, in-flight subtracted, order shuffled): ${candidateIds.join(", ")}.`

- round: `cpd-3599515-1796652437065-fn2xur` (record `cross-project-dogfood@cpd-3599515-1796652437065-fn2xur::c3`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Resolution — the claim holds for Quay's own code; the exit-0 fallback is removed

**Reproduction (Quay's own carrier, 2026-12-07, develop `1b0b9cf90`).** `.quay/worker-outcome.jsonl`
(3856 records, 0 parse failures) carries 342 records whose `selector_reason` says "no valid pick".
Grouping by the **selector's** exit code (parsed out of the reason text — the record's own `exit_code`
is the *worker's*, a different quantity):

| selector exit | records | is it the claimed shape? |
|---|---|---|
| `null` | 251 | historical spawn/timeout fallback — fixed by `gap-cross-project-dogfood-claudecodeui-c1-rk5czv` |
| `1` / `127` | 41 / 2 | non-zero launcher/auth failure — fixed by `gap-cross-project-dogfood-claudecodeui-c1-31wtmx` |
| **`0`** | **48** | **this task: the model RAN, emitted no line beginning with a candidate id, and candidates[0] was dispatched anyway** |

The 48 exit-0 fallbacks hit **44 distinct tasks**; every one is a real worker round
(`wall_clock_ms` min 244,907 / median 1,517,579 / max 8,094,908 ≈ 4 min / 25.3 min / 2.25 h), with
`final_state` = `exited-not-landed` 28, `completed` 18, `failed` 2. The most recent instance is the
very record the round cites: `2026-12-07T07:39:21Z` task
`gap-ac270-master-moved-to-untagged-workflow-commits`, `exit_code:0` (worker), 373,072 ms,
`exited-not-landed`, selector first line `"I'll read the dispatch preference file and the candidate
task, then decide."` — a sentence, not a task id. The pre-fix code at the cited positions is exactly
as claimed (`driver-runtime.ts:2985` `const fallback = candidates[0];`, `:2941` "order shuffled"):
`candidates[0]` of a **shuffled** list is semantically unrelated to the model's choice, so the task
charged for that round is arbitrary.

**Predecessor continuity.** `gap-cross-project-dogfood-claudecodeui-c1-31wtmx` deliberately kept
the exit-0 fallback ("the only remaining 'the model ran but produced no usable line' case"). This
round supplies the incidence + cost that decision lacked: the fallback converted 48 selector
contract violations into 48 real dispatches and never asked the model's opinion again.

**Fix.** `parseSelectorOutput` now returns a three-state result — `picked` / `no-valid-pick` /
`infra-failure` — and **has no fallback path at all**: exit 0 with no contract-matching line is
`no-valid-pick` (⛔ no dispatch). `runSelectorWorker` maps that to `null` + `SelectorFailClosedDetail.cause`,
and `worker-driver.ts` writes **distinct** `waitReason`s (`selector-no-valid-pick` vs
`selector-infra-failure` vs `pool-empty`), so "the selector ran and declined" is never shaped like a
dispatch, like an infra fault, or like an empty pool (硬规则 3b). The stdout first line / stderr /
exit code still land in the round record (no silent no-dispatch).

## Verification on Quay's own tree (not the source project)
- `node --test plugin/test/worker-driver-resident-s01.test.mjs` ⇒ **10/10 pass**. New arm
  `cross-project dogfood cpd-3599515-…-fn2xur c3` covers: pure parser (`no-valid-pick`, and the
  result carries **no** `task` field — structurally not an alias of `candidates[0]`); a real child
  process exiting 0 with prose (`runSelectorWorker` ⇒ `null`, `cause=no-valid-pick`, stdout first
  line in the detail); a negative control that a real contract-conforming pick still dispatches; and
  a **real resident driver** (ready pool 2 tasks, prose selector) ⇒ zero `worker-spawned` events,
  zero outcome records, a `selector-no-valid-pick …` round record, and **no** `pool-empty` wording.
- `node --test plugin/test/worker-driver-fan-in-s05.test.mjs` ⇒ **17/17 pass** (AC1② cross-task
  environment-fatal fixture no longer rides the removed fallback: it now asks for gap-env-a then
  gap-env-b explicitly).
- `node --test plugin/test/driver-runtime-s0*.test.mjs` ⇒ **40/40 pass**.
- **Mutation control (falsifiability):** restoring the old `candidates[0]` fallback in a temporary
  edit turns s01 **7/10 red** (including the new c3 arm and the AC3 Touches-overlap arm, which then
  dispatches the overlapping `gap-b` as a silent substitute); reverting it restores 10/10.
- Scoped gate `bash scripts/test.sh --for-task gap-cross-project-dogfood-quay-self-usage-c3-fn2xur --allow-thin`
  ⇒ **exit 0**, `tests 182 / pass 181 / fail 0 / skipped 1`, and the log contains all three updated
  arms (lines: `parseSelectorOutput 三态`, `cpd-3599515-…-fn2xur c3`, `Touches-overlapping pair`).
  Environmental note: the run's leading `refresh-worktree-quay.sh` reported `SNAPSHOT OVER BOUND`
  (770,707,279 B > 512 MiB cap) — a worktree-snapshot warning, unrelated to this diff; the suite ran
  clean on the built dist.

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Dark axes (ADR-007)
- L_D archguard: package-cycles=0, maxScc=1, evaluated=true (6471 entities, worktree HEAD 160d152dd; the change adds no import edges)
- L_G 该轴仍暗,理由:本改动只改 selector 解析的三态返回值与轮记录成因，未新增/移动模块或抽象，god-package 与重复抽象读数不随本改动变化

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/worker-driver.ts`
- `plugin/test/worker-driver-resident-s01.test.mjs`
- `plugin/test/worker-driver-fan-in-s05.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c3-fn2xur.md`
