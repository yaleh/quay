---
id: gap-cross-project-dogfood-claudecodeui-c1-31wtmx
title: "[cross-project dogfood] Selector output parsing fail-closes only on a
  null exit; a non-zero exit (127 launcher-not-found) still falls back to a…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-2651095-1796421270119-31wtmx` read the real usage artifacts of source project `claudecodeui` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: Selector output parsing fail-closes only on a null exit; a non-zero exit (127 launcher-not-found) still falls back to a shuffled candidate and charges the task.

**Quay-side components**: `plugin/scripts/driver-runtime.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `.quay/worker-outcome.jsonl:2459` — selector_reason: "selector worker returned no valid pick (exit 127, stderr=\"/home/yale/.local/bin/claude-fjdac: line 44: exec: claude: not found\"); fallback to first shuffled candidate", exit_code:127, final_state:"failed" — the fallback task worker was then spawned and also exited 127
- `plugin/scripts/driver-runtime.ts:3014` — if (exitCode === null) return null;  // only a NULL exit is fail-closed; a numeric 127 falls through to `const fallback = candidates[0]` at :3027-3035

- round: `cpd-2651095-1796421270119-31wtmx` (record `cross-project-dogfood@cpd-2651095-1796421270119-31wtmx::c1`)
- source project: `claudecodeui`
- verifier verdict: `supported`; refuter verdict: `supported`

### Reproduction on Quay's own carrier (2026-12-07)
The same shape is not host-local: Quay's own `.quay/worker-outcome.jsonl` (3760 records) carries it first-hand.
- `:2707` (2026-10-03) and `:3343` (2026-10-21) — `exit_code:127`, `selector_reason` ends `…; fallback to first shuffled candidate`, and the record's own worker then `final_state:"failed"` / `failure_reason:"worker exited with code 127"`. Both fallback dispatches were real task dispatches, i.e. the failure was charged to a task.
- Incidence (hard rule 12): records whose `selector_reason` matches `selector worker returned no valid pick (exit [1-9]…)` = **43 records / 13 distinct tasks**, exit codes `{1: 41, 127: 2}`, `final_state` = `failed` for **43/43**. The fallback never produced a viable dispatch; it only converted a selector infrastructure fault into an arbitrary task dispatch.
- Pre-fix mechanism: `parseSelectorOutput` returned `null` only for `exitCode === null`; any numeric non-zero value fell through to `const fallback = candidates[0]`.

## Resolution
`parseSelectorOutput` now treats **any non-zero exit like a null exit**: the child ended abnormally, so its stdout is untrusted and no task is dispatched (`if (exitCode === null || exitCode !== 0) return null;`). The `exit 0` fallback is kept unchanged — that is the only remaining "the model ran but produced no usable line" case.

So the fail-closed state stays distinguishable from the still-valid fallback (hard rule 3b): exit 0 + no valid pick ⇒ fallback with a reason; null/non-zero exit ⇒ `null` (no dispatch).

Diagnosis is not lost: `runSelectorWorker` gained an optional `SelectorFailClosedDetail` out-param carrying `exit <code>, stderr="…"`, and `worker-driver.ts` writes it into the round record's `waitReason` (`selector-infra-failure (selector worker spawn/timeout/non-zero exit: exit 127, stderr="…: exec: claude: not found") — no dispatch this round`). The launcher/limit text that used to be charged to a task via `selector_reason` now lands on the round record instead (noted at the corresponding comment in `worker-pool.ts`).

Verification on Quay's own tree:
- `node --test plugin/test/worker-driver-resident-s01.test.mjs` ⇒ 9/9 pass, including the new `cross-project dogfood cpd-2651095-…-31wtmx c1` test (parse-level exit 127 ⇒ null; real `bash` child exiting 127 ⇒ `null` + diagnostic carries `exit 127` / `exec: claude: not found`; negative control: exit 0 + no pick still falls back).
- Mutation control (falsifiability): restoring the old predicate `if (exitCode === null) return null;` turns the same file red — 3 failing tests, all asserting the non-zero-exit fail-closed contract.
- Scoped gate `scripts/test.sh --for-task gap-cross-project-dogfood-claudecodeui-c1-31wtmx` run in this task's worktree.

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
  Reproduced 2026-12-07: `driver-runtime.ts` fail-closed only on `exitCode === null`; Quay's own `.quay/worker-outcome.jsonl` has 43 such non-zero-exit fallback records (2 × exit 127, 41 × exit 1), each charged to a task that then failed — 43/43 `final_state=failed`.
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it
  `plugin/test/worker-driver-resident-s01.test.mjs` 9/9 green (new 31wtmx test exercises parse-level and real-child exit 127; exit-0 fallback negative control kept); mutation control with the old predicate ⇒ 3 red. Scoped gate green in this task's worktree.

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.
  Fixed and answered above: non-zero selector exits now fail closed (no dispatch, no task charged); the fix is verified on Quay's own carrier and test tree, with a mutation control proving the new assertions can fail.

## Touches
- `plugin/scripts/driver-runtime.ts`
- `plugin/scripts/worker-driver.ts`
- `plugin/scripts/worker-pool.ts`
- `plugin/test/worker-driver-resident-s01.test.mjs`
- `tasks/gap-cross-project-dogfood-claudecodeui-c1-31wtmx.md`

## ADR-007 dark axis
- L_G：该轴仍暗,理由:本任务只收紧 selector 输出解析契约并补对应测试，未新增或移除模块依赖边，L_D/L_G 读数面不变。
