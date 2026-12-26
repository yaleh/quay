// dist-stats.ts — the ONE definition of the nearest-rank PERCENTILE (its index convention AND its
// empty policy) and of the NOT-EVALUATED-string summary `dist` built on it.
//
// WHY THIS FILE EXISTS — three findings, one leaf:
//   · `dist-stats` (runId `semantic-dedup-scan-1793780123988`): `duration-report.ts` and
//     `fan-in-queueing-model.ts` each declared a BYTE-IDENTICAL `dist(xs:number[]):Dist` summary
//     (n/min/median/p90/max/mean) — plus the `percentile` index helper, the `Dist` shape, and the
//     `NOT_EVALUATED`/`MaybeNum` vocabulary — with no shared import between the two.
//   · `percentile-duplicate` / `percentile-conventions-diverged` (rate-gated twice): the same
//     statistic, in four files, under two names, with TWO index conventions and THREE empty
//     sentinels.
//   · `percentile-two-index-conventions` (runId `semantic-dedup-scan-1796740856889`): the residue —
//     `floor((n-1)*p)` in `defect-latency-pair.ts`/`dist-stats.ts` vs `ceil(p*n)-1` in
//     `crystallization-half-life.ts`/`rework-predictors.ts` ⇒ p90 of n=5 picked index 3 vs 4, and
//     empty inputs answered `null` / `NOT-EVALUATED` / `NaN`. Folded in HERE.
//
// ── THE INDEX CONVENTION, stated once, here ─────────────────────────────────────────────────────
//   index = ceil(p·n) − 1, clamped to [0, n−1]            (`nearestRankIndex`)
// That is the textbook NEAREST-RANK method: the smallest sample value such that at least p·n of the
// readings are ≤ it. ⛔ The `floor((n−1)·p)` variant two files carried is NOT the nearest rank — for
// n=5, p=0.9 it answers the 4th of 5 (i.e. p80) — so it was the DIVERGENCE, not a convention worth
// preserving. ⛔ A caller must never re-derive the index: import `nearestRankIndex`.
//
// ── THE EMPTY POLICY, stated once, here ────────────────────────────────────────────────────────
// An EMPTY sample has no percentile, so the statistic answers `null` (`percentileOrNull` /
// `quantile`).
//   * It is not `0` — that is a MEASURED zero, indistinguishable from an absent reading once they
//     share a representation (硬规则 6).
//   * It is not `NaN` — that is an ARITHMETIC result leaking out of a statistic as if it were an
//     answer (median.ts states the same for the median).
//   * 硬规则 3b: a judge whose output vocabulary has no "not measured" value cannot report that it
//     could not measure; it can only masquerade as a pass.
//   The STRING-SENTINEL cluster (`duration-report.ts` / `fan-in-queueing-model.ts` /
//   `relaxed-dispatch-ledger.ts` and their `.test.mjs` files) needs `NOT-EVALUATED` on its public
//   surface, so `percentile` is that cluster's DISPLAY ENCODING of the SAME absent reading —
//   `percentileOrNull(...) ?? NOT_EVALUATED`, applied in exactly one place. It is not a second
//   policy. A caller that genuinely needs a `number` decodes EXPLICITLY at its own call site
//   (`?? Number.NaN`, or a `number | null` field), so the choice is visible where it is made — the
//   same contract `median.ts` states for the median.
//
// `percentile` / `percentileOrNull` take an ALREADY-SORTED sample (the contract the original copies
// had); `quantile(xs, q)` sorts internally for callers whose input arrives in scan order. The sort
// is INTERNAL to `dist` too, and it never mutates the caller's array.
//
// Consumers: duration-report.ts (re-export) / fan-in-queueing-model.ts (re-export) /
// defect-latency-pair.ts (re-export of `percentile` AND `dist`; its per-reading `latencyHours` field
// keeps the `null` decoding, its AGGREGATE `Dist` carries this file's `NOT_EVALUATED` — finding
// `dist-empty-sentinel-drift`, runId `semantic-dedup-scan-1798198775097`, closed by deleting that
// file's private `dist`/`Distribution`) / crystallization-half-life.ts (re-export, `null` policy) /
// rework-predictors.ts (re-export of `quantile`) / full-suite-runner.ts (index only).
// `plugin/test/dist-stats-ssot.test.mjs` pins that this is the ONLY declaration for the cluster AND
// the ONLY place the nearest-rank index math appears.

export const NOT_EVALUATED = "NOT-EVALUATED" as const;
export type MaybeNum = number | typeof NOT_EVALUATED;

export interface Dist {
  n: number;
  min: MaybeNum;
  median: MaybeNum;
  p90: MaybeNum;
  max: MaybeNum;
  mean: MaybeNum;
}

/** THE nearest-rank index: `ceil(p·n) − 1`, clamped to `[0, n−1]`. Precondition `n >= 1` (every
 *  caller guards the empty sample first — an empty sample has no percentile to index).
 *  ⛔ Do not re-derive this arithmetic at a call site; import it. */
export function nearestRankIndex(n: number, p: number): number {
  return Math.min(n - 1, Math.max(0, Math.ceil(p * n) - 1));
}

/** The percentile statistic, with THE empty policy: nearest-rank value of an ALREADY-SORTED sample,
 *  or `null` when there is nothing to measure. This is the primitive the string-sentinel cluster
 *  encodes below — it is not a parallel implementation. */
export function percentileOrNull(sorted: readonly number[], p: number): number | null {
  if (sorted.length === 0) return null;
  return sorted[nearestRankIndex(sorted.length, p)];
}

/** The STRING-SENTINEL cluster's display encoding of `percentileOrNull` (`null ⇒ NOT-EVALUATED`).
 *  This `?? NOT-EVALUATED` is the ONE place the encoding is applied — the empty POLICY lives in
 *  `percentileOrNull`. */
export function percentile(sorted: number[], p: number): MaybeNum {
  return percentileOrNull(sorted, p) ?? NOT_EVALUATED;
}

/** Percentile of an UNSORTED sample: sorts internally, never mutates, same statistic and same empty
 *  policy (`null`) as `percentileOrNull`. Kept under its historical name because
 *  `rework-predictors.test.mjs` and `task-granularity-advice.ts` import THAT name. */
export function quantile(xs: readonly number[], q: number): number | null {
  return percentileOrNull([...xs].sort((a, b) => a - b), q);
}

/** The one-arg distribution summary (n/min/median/p90/max/mean). Sorts internally and does NOT
 *  mutate its argument. Empty ⇒ `n = 0` and every statistic `NOT_EVALUATED`. */
export function dist(xs: number[]): Dist {
  if (xs.length === 0) {
    return { n: 0, min: NOT_EVALUATED, median: NOT_EVALUATED, p90: NOT_EVALUATED, max: NOT_EVALUATED, mean: NOT_EVALUATED };
  }
  const s = [...xs].sort((a, b) => a - b);
  return {
    n: s.length,
    min: s[0],
    median: percentile(s, 0.5),
    p90: percentile(s, 0.9),
    max: s[s.length - 1],
    mean: s.reduce((a, b) => a + b, 0) / s.length,
  };
}
