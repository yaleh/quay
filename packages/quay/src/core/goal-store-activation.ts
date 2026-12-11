// quay Core: the goal store's ACTIVATION predicate — "does this write admit a criterion into the
// active hot loop?" — the ONE input both admission gates in `core/goal-store.ts` read:
//   · P6  (evaluability + the non-overridable capability arm)
//   · P6b (the fidelity judge)
//
// WHY THIS IS ITS OWN MODULE. `createGoalStore` is under a 900-line ratchet
// (packages/quay/test/gap-routine-architecture-analysis-god-function-creategoalstore.test.mjs: measured
// 1,517 before the extraction, 872 after). The retreat rationale below is the kind of prose that
// grows; inlining it, together with the predicate, put the factory at 926 — i.e. re-inlining an
// extracted sub-surface, which is exactly what the ratchet exists to catch. So the predicate AND its
// measured basis live here, and the factory reads one call.

/** The five stored/next values the predicate reads. Deliberately `unknown` for the payload fields:
 * the store's frontmatter is untyped YAML, and a missing field must stay distinguishable from an
 * empty string (hard rule 3b — the comparison below is by identity, ⛔ not by rendered text). */
export interface StatusRetreatInput {
  /** The record's status BEFORE this write (`undefined` for a create). */
  prevStatus: string | undefined;
  /** `criterion` AS STORED, captured before this write's parameter overwrote it. */
  priorCriterion: unknown;
  /** `expect` AS STORED, captured for the same reason. */
  priorExpect: unknown;
  /** `criterion` the write will leave behind. */
  nextCriterion: unknown;
  /** `expect` the write will leave behind. */
  nextExpect: unknown;
}

/**
 * True ⟺ this write is a PURE STATUS RETREAT: `achieved → active` with BOTH inputs of the admission
 * gates (criterion AND expect) unchanged, and a stored criterion that is not blank.
 *
 * ⛔ PURE STATUS RETREAT IS NOT AN ACTIVATION (gap-meta-capabilityrefusalreason, 2026-12-11).
 * `achieved → active` with BOTH inputs of the admission gates unchanged admits NOTHING new: the
 * identical criterion was already judged and admitted when it first became active, and an `achieved`
 * AC is re-run every round anyway (`check --achieved-failing`, the frozen sweep), so the retreat does
 * not widen the execution surface by one command. What it DID do was deadlock the deterministic
 * de-claim: goal-driver's AC-967 carrier retreat (achieved with no `done` `goal_ac` carrier ⇒ write
 * `active`) routes through that predicate, and the non-overridable capability arm refused every
 * de-claim whose criterion embeds `quay task check <non-done task>` — measured 2026-12-11 on GOAL-918:
 * AC-961/962/964/965/966 all refused with `criterion-status-dependent-gate`, so they stayed
 * `achieved` over `ready`/`todo` carriers forever and AC-967 (the invariant forbidding exactly that
 * state) could never pass. ⛔ The capability judgment itself is NOT relaxed — it is the question "is
 * something NEW being admitted?" whose answer here is no. The negative arms are deliberately kept: a
 * `draft → active` (or any retreat) that CHANGES the criterion still runs every gate, and so does one
 * that rewrites `expect` (the fidelity gate's own input, P6b).
 *
 * ⛔ AND A RECORD WITH NO CRITERION IS NOT A PURE RETREAT EITHER. `priorCriterion` non-empty is part
 * of the conjunction on purpose: on a legacy `achieved` record that carries NO criterion field (or
 * only whitespace), nothing was ever admitted, so P6's `not-evaluated (no criterion defined)` refusal
 * is the ONLY thing keeping such a record from being re-armed into the hot loop — the pre-existing
 * contract `AC1 (P6 reopen)` in packages/quay/test/goal-store.test.mjs asserts exactly that refusal,
 * and it survives this narrowing unchanged.
 *
 * @returns `false` for every other transition, INCLUDING the codes that already refuse (P6/P6b turn
 *   `false` into a refusal); this function only answers "is the judged input unchanged?", it never
 *   decides that a write is admissible on its own.
 */
export function isPureStatusRetreat(x: StatusRetreatInput): boolean {
  const priorCriterionText = typeof x.priorCriterion === "string" ? x.priorCriterion : "";
  return (
    x.prevStatus === "achieved" &&
    priorCriterionText.trim() !== "" &&
    x.nextCriterion === x.priorCriterion &&
    x.nextExpect === x.priorExpect
  );
}
