// plugin/scripts/not-evaluated-report.ts — the ONE constructor for a report-level NOT-EVALUATED
// envelope: `{ evaluated:false, reason, countsPolicy, …the report's own emptied skeleton }`.
// (tasks/gap-routine-semantic-dedup-scan-not-evaluated-envelope-nine;
//  .quay/routine-findings.jsonl finding `not-evaluated-envelope-nine`, routine `semantic-dedup-scan`,
//  runId `semantic-dedup-scan-1798803948836`, concept `semantic-dedup-scan|not-evaluated-envelope-nine`.)
//
// WHY THIS EXISTS. Seven scripts each hand-built that envelope over their OWN report skeleton:
//   ready-pool-starvation.ts · sh-census-check.ts · shipped-set-rules.ts ·
//   shipped-shell-reachability.ts · touches-relax-tighten.ts · routine-file-gate.ts ·
//   role-carrier-criterion-address-check.ts
// It is NOT that an existing helper was being bypassed — none could express a report skeleton:
// driver-result.ts#notEvaluated is a tagged-union constructor (`{state:"not-evaluated", reason}`) whose
// whole job is to be a VERDICT, and a verdict cannot carry a body. So the envelope was re-invented
// nine times, and it drifted on the two bones that matter:
//
//   ① BONE KEY NAME — six files call the cause `reason`; role-carrier-criterion-address-check.ts
//      called it `cause` (and prefixed the text with "NOT-EVALUATED:" on top of the `evaluated:false`
//      that already says it). A reader keyed on `reason` reads `undefined` on that report — i.e. the
//      NOT-EVALUATED state silently degrades into "no reason given", which is 硬规则 3b's failure
//      shape exactly: the un-readable input becomes indistinguishable from a normal reading.
//   ② NULL-vs-ZERO COUNT POLICY — ready-pool-starvation.ts empties every count to `null` (the count
//      could not be read ⇒ it is not zero); sh-census-check.ts / shipped-set-rules.ts /
//      shipped-shell-reachability.ts empty theirs to 0 with an EMPTY_TOTALS skeleton. BOTH policies
//      are defensible, and NEITHER was declared anywhere — so a reader of one report could not tell
//      which convention its numbers followed, and the drift was invisible in review.
//
// What this module therefore enforces:
//   · ONE key name, exported as NOT_EVALUATED_REASON_KEY ("reason"), never `cause`.
//   · The bone is spread LAST, so a body can never overwrite `evaluated`/`reason` — the envelope
//     cannot be half-rebuilt by a caller that happens to carry its own `evaluated` key.
//   · `evaluated`/`reason`/`cause`/`countsPolicy` are TYPE-LEVEL forbidden in the body
//     (`?: never`), so passing a hand-built bone is a compile error, not a convention.
//   · `countsPolicy` is a REQUIRED, NAMED field: each report says "null" or "zero" out loud, which is
//     what turns the second drift from an implicit convention into a reading —
//     `grep -n countsPolicy plugin/scripts/*.ts` enumerates every report's policy in one screen.
//
// ⛔ What this module does NOT do: it does not decide the policy for a caller and it does not
//    silently convert nulls to zeros. The emptied skeleton is the caller's own report shape; only the
//    BONES (evaluated / reason / countsPolicy) are owned here.

/** The canonical bone key for the cause of a NOT-EVALUATED reading. `cause` is drift (see header ①). */
export const NOT_EVALUATED_REASON_KEY = "reason" as const;

/** Keys this module owns. A report body may not carry any of them (type-level `never` below). */
export const NOT_EVALUATED_BONE_KEYS = ["evaluated", "reason", "countsPolicy"] as const;

/** The key name one of the nine hand-built envelopes used before this module existed. Kept exported
 *  so the drift check can name it instead of re-typing the string in prose. */
export const DRIFTED_CAUSE_KEYS = ["cause"] as const;

/**
 * How a report empties its counts when it cannot be evaluated. Declared, never inferred:
 *   "null" — the count is UNKNOWN (`null`); "nothing here" and "we could not look" stay different
 *            objects. Strongest form of 硬规则 3b; use whenever the producer had a real chance to
 *            read a nonzero number and failed.
 *   "zero" — the count is DEFINITIONALLY 0 for this run (nothing was scanned / nothing was admitted),
 *            and the report says so through `evaluated:false` + `reason`.
 * Both are legal. Leaving it undeclared is not, which is why the field is required.
 */
export type EmptiedCountsPolicy = "null" | "zero";

/** The bone every report-level NOT-EVALUATED envelope carries. */
export interface NotEvaluatedBone {
  evaluated: false;
  reason: string;
  countsPolicy: EmptiedCountsPolicy;
}

/** The two-bone envelope for a THIN verdict (no counts to empty, so no `countsPolicy`). */
export interface NotEvaluatedEnvelope {
  evaluated: false;
  reason: string;
}

/**
 * A body that has NOT pre-built the bone. `?: never` makes passing `evaluated` / `reason` /
 * `cause` / `countsPolicy` a COMPILE ERROR — the drift that produced this task cannot be
 * re-introduced at a converted call site without the type checker objecting.
 */
type NotEvaluatedBody<T> = T & {
  evaluated?: never;
  reason?: never;
  cause?: never;
  countsPolicy?: never;
};

/**
 * Build the report-level NOT-EVALUATED envelope. The bone is applied LAST: even a body that somehow
 * smuggles an `evaluated` key at runtime (a cast, a spread of an untyped object) cannot win.
 *
 * `reason` must be non-empty — an empty cause is the same defect as a missing one (硬规则 3b),
 * so this is a throwing constructor rather than a silent pass.
 */
export function notEvaluatedReport<T extends object>(
  reason: string,
  countsPolicy: EmptiedCountsPolicy,
  body: NotEvaluatedBody<T>,
): T & NotEvaluatedBone {
  if (typeof reason !== "string" || reason.trim() === "") {
    throw new Error("notEvaluatedReport: an empty `reason` would make NOT-EVALUATED indistinguishable from a reading (硬规则 3b)");
  }
  if (countsPolicy !== "null" && countsPolicy !== "zero") {
    throw new Error(`notEvaluatedReport: countsPolicy must be "null" or "zero", got ${JSON.stringify(countsPolicy)} — the policy must be declared, never inferred`);
  }
  return { ...(body as T), evaluated: false, reason, countsPolicy };
}

/**
 * Build the two-bone envelope for a THIN verdict that has no counts to empty.
 * Same key name, same spread-last rule; `countsPolicy` is deliberately absent, so a caller cannot
 * pretend a verdict carried a counts policy.
 */
export function notEvaluatedEnvelope(reason: string): NotEvaluatedEnvelope {
  if (typeof reason !== "string" || reason.trim() === "") {
    throw new Error("notEvaluatedEnvelope: an empty `reason` would make NOT-EVALUATED indistinguishable from a reading (硬规则 3b)");
  }
  return { evaluated: false, reason };
}

/** Every numeric leaf reachable in `value`, as `path` strings, in insertion order. Arrays are walked
 *  (their indices are part of the path) so a skeleton that hides a count inside an array of pairs is
 *  still seen. `null` leaves are NOT numeric (they are the "null" policy's emptied form). */
function numericLeaves(value: unknown, prefix = ""): { path: string; n: number }[] {
  if (typeof value === "number") return [{ path: prefix, n: value }];
  if (Array.isArray(value)) {
    return value.flatMap((v, i) => numericLeaves(v, `${prefix}[${i}]`));
  }
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).flatMap(([k, v]) =>
      numericLeaves(v, prefix ? `${prefix}.${k}` : k),
    );
  }
  return [];
}

/**
 * The checkable half of the null-vs-zero policy: for a report built with `countsPolicy:"zero"` every
 * numeric leaf must be 0; for `"null"` no numeric leaf may survive at all (they are all `null`).
 *
 * `exempt` names paths that are genuine READINGS rather than counts (`top`, `rulesInForce`,
 * `truncated`, `develop`, …) — they legitimately survive a NOT-EVALUATED report because they are
 * inputs, not results. The exemption list is per-report and the caller passes it; this function
 * never guesses which field is which.
 *
 * Returns the offending paths (empty ⇒ the report conforms), so a test can print the exact field
 * that drifted instead of a bare `false` (硬规则 3: enumerate, don't booleanize).
 */
export function emptiedCountsViolations(
  report: Record<string, unknown>,
  countsPolicy: EmptiedCountsPolicy,
  exempt: readonly string[] = [],
): string[] {
  const allowed = new Set(["evaluated", "reason", "countsPolicy", ...exempt]);
  return numericLeaves(report)
    .filter(({ path }) => {
      // An exempt path exempts itself and everything under it (`totals` exempts `totals.files`).
      const segments = path.split(/[.[]/).filter(Boolean);
      for (const a of allowed) {
        if (path === a) return false;
        if (path.startsWith(`${a}.`) || path.startsWith(`${a}[`)) return false;
        if (segments[0] === a) return false;
      }
      return true;
    })
    .filter(({ n }) => (countsPolicy === "zero" ? n !== 0 : true))
    .map(({ path }) => path);
}
