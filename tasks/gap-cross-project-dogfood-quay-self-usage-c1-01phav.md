---
id: gap-cross-project-dogfood-quay-self-usage-c1-01phav
title: "[cross-project dogfood] ProducerBinding carries no
  intervalMinutes/producerStaleSince and report-refresh-routine never writes
  them, so a…"
status: ready
labels:
  - gap
  - cross-project-dogfood
parent: null
children: []
extra: {}
---
## Proposal
Cross-project Quay dogfooding round `cpd-2306164-1798118060850-01phav` read the real usage artifacts of source project `quay-self-usage` and formed this hypothesis; an independent verifier and an independent refuter both returned `supported`.

**Claim**: ProducerBinding carries no intervalMinutes/producerStaleSince and report-refresh-routine never writes them, so a producer-staleness gate reads UNMET after any producer change.

**Quay-side components**: `packages/quay/src/report/report-goal-carrier.ts`, `plugin/scripts/report-refresh-routine.ts`

**Why this is Quay-generic, not host-local**: the claim names Quay's own mechanism, not the source project's product; the source project is only where the failure became visible.

## Evidence
- `tasks/gap-ac1049-report-carrier-producer-stale-deadline.md:22` — `ProducerBinding` only four keys `{producerPath, producerSha, reason, rule}` ... 全仓 `producerStaleSince` 只出现在判据记录 ... 没有任何写入方，也没有任何读取方
- `packages/quay/src/report/report-goal-carrier.ts:313` — export interface ProducerBinding { producerPath; producerSha; reason; rule } — four keys, no intervalMinutes/producerStaleSince
- `plugin/scripts/report-refresh-routine.ts:1724` — const producerForces = before.state === "ok" && (before.producerBindingState !== "bound" || before.producerSha !== onDiskProducerSha); — observes the mismatch but never persists a deadline into the carrier

- round: `cpd-2306164-1798118060850-01phav` (record `cross-project-dogfood@cpd-2306164-1798118060850-01phav::c1`)
- source project: `quay-self-usage`
- verifier verdict: `supported`; refuter verdict: `supported`

## Plan
1. Reproduce the claim from the cited positions above (the artifact that exposed it), then read the named Quay-side surface.
2. Either fix the mechanism, or record why the claim does not hold for Quay's own code — the round's refuter was satisfied, so "it is only that host" needs its own evidence.
3. Correct `## Touches` to the files the fix actually changes before editing them.

## Acceptance Criteria
- [x] the Quay-side mechanism named in the claim behaves as the claim says (reproduce it from the cited positions)
- [x] the fix is verified on Quay's own tree, not only on the source project that exposed it

## Definition of Done
- the defect is fixed or shown not to exist, and the round's claim is answered in the task body.

## Outcome

**Claim reproduced on Quay's own tree (2026-12-24).** At `packages/quay/src/report/report-goal-carrier.ts` `ProducerBinding` was exactly four keys `{producerPath, producerSha, reason, rule}` (and `buildGoalCarrierProducerBinding` returned the same four); a repo-wide search for `producerStaleSince` under `packages/` and `plugin/` found no writer and no reader. `plugin/scripts/report-refresh-routine.ts`'s `producerForces` observed a producer mismatch and re-ran the pipeline, but only in that round's ephemeral Fact — the carrier AC-1049 reads carried no `intervalMinutes`/`producerStaleSince`, so a producer edit parked the criterion in `UNMET` with no due date. The claim holds for Quay's own code, not only for the source project that exposed it.

**Fixed (not shown-not-to-exist).**
- `ProducerBinding` now carries `intervalMinutes` / `producerStaleSince`. `buildGoalCarrier` feeds the SAME normalized declaration to the top-level `refreshIntervalMinutes` and to the binding, and writes `producerStaleSince: null` for the bytes it just built from this root.
- `stampGoalCarrierProducerStale(root, {now, intervalMinutes})` is the ONE writer of the deadline: it refuses an absent/legacy or unbound carrier, preserves a usable first-observation anchor, fills only a missing cadence, and patches only those two keys through `writeJsonAtomic` (never `generatedAt`/`runId`).
- `report-refresh-routine.ts` anchors the deadline on the EXISTING carrier before its `current` and `not-due` early returns, on exactly the bound-but-mismatched arm; the round also reports `producerStaleStamp` as a Fact field so a refused write is visible beside the verdict.

**Evidence (Quay's own tree — command, exit, key readings).**
- `node --no-warnings --experimental-strip-types --test plugin/test/goal920-report-carrier.test.mjs` ⇒ exit 0, 11/11 pass. New arms: the binding mirrors the declared cadence (`intervalMinutes = 720`, one-shot ⇒ `null != fabricated default`), a fresh carrier is `producerStaleSince: null`, the stamp anchors the first injected ISO on disk, a second observation preserves that anchor and does not overwrite the cadence, absent/unbound carriers are refused and left unpatched.
- `node --no-warnings --experimental-strip-types --test plugin/test/report-refresh-routine.test.mjs` ⇒ exit 0, 32/32 pass. New arm: a bound-but-stale carrier gets `producerBinding.producerStaleSince = 2026-12-24T01:00:00.000Z` and `intervalMinutes = 720` written into `.quay/report-goal-920.json` by a failing round; a later round preserves the first anchor; a successful re-measure rewrites a bound carrier with `producerStaleSince: null`.
- Negative control (mutation): forcing the stamp guard to `false` reds that arm at the carrier read (`actual null / expected 2026-12-24T01:00:00.000Z`); restored ⇒ green. The arm is therefore not vacuous.
- `node_modules/.bin/tsc --noEmit -p packages/quay/tsconfig.json` ⇒ exit 0.

**Duplicate disposition.** The same defect is already filed as `tasks/gap-ac1049-report-carrier-producer-stale-deadline.md` (status needs-human, blocked on its own "real landing" AC). This round implements and verifies the mechanism on Quay's tree; that task should be re-judged against this landed fix rather than re-implemented.

该轴仍暗,理由:本修复只在既有 report 层新增一个导出并复用既有的 routine→carrier 依赖边,未新增包或模块依赖边,故 L_D 无可报变化。

## Touches
- `packages/quay/src/report/report-goal-carrier.ts`
- `plugin/scripts/report-refresh-routine.ts`
- `plugin/test/goal920-report-carrier.test.mjs`
- `plugin/test/report-refresh-routine.test.mjs`
- `tasks/gap-cross-project-dogfood-quay-self-usage-c1-01phav.md`