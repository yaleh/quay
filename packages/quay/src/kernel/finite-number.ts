// finite-number.ts — the ONE definition of the "finite number, else null" narrowing, a kernel leaf.
//
// WHY THIS LEAF EXISTS (`.quay/routine-findings.jsonl` finding `number-narrower-fifteen-sites`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1798371646316`, ts 2026-12-27T11:40:46.316Z, kind
// `byte-identical-body`, verdict `real-duplication`): the SAME byte-identical body —
//     typeof v === "number" && Number.isFinite(v) ? v : null
// — was independently re-declared at 15 sites under five different names (`num`, `numeric`, `numOf`,
// `asNum`/`jsonNum`, `numOrNull`), with ONE file declaring it TWICE in two adjacent projections
// (`packages/quay/src/observation/liveness.ts:687` and `:732`). The finding's own words are the reason
// this is a mechanism defect and not untidiness: 「neither `gate-script-base.ts` nor any kernel leaf
// exports a number-narrower, so no canonical home exists」. With no home, every copy could agree only by
// hand — which is exactly how two copies ended up inside one file.
//
// WHY THE KERNEL (SPEC §2 P1: 共享原语落点 `packages/quay/src/kernel/`): the copies live on BOTH sides
// of the plugin/Core boundary (`plugin/scripts/*.ts` and `packages/quay/src/**`), so neither side may
// own the definition — a plugin-side home would need a `packages/**` → `plugin/**` reverse edge, the
// edge `plugin/scripts/import-graph-check.ts` ratchets at 0. A kernel leaf with ZERO imports is
// reachable from either layer in the legal direction (plugin → packages, packages → kernel) and can
// never participate in a value or type cycle. Same placement and same reasoning as the sibling
// dedup findings `json-escape-pair` (`kernel/json-escape.ts`) and `start-end-like`
// (`kernel/start-end-like.ts`).
//
// ── WHAT THIS IS, AND WHAT IT IS NOT ─────────────────────────────────────────────────────────────
// It NARROWS, in two halves that are both load-bearing:
//   · `typeof v === "number"` — rejects the numeric STRING (a carrier that wrote `"5"`), the `Number`
//     object, booleans, null/undefined. `Number.isFinite` alone would already reject those (it does not
//     coerce), but it does NOT narrow the TYPE — a caller reading `unknown` would still hold `unknown`.
//     The `typeof` half is what makes `isFiniteNumber` a type guard at all.
//   · `Number.isFinite` — rejects `NaN`, `Infinity` and `-Infinity`, which are all `typeof "number"`.
//     Dropping this half is the tempting "simplification" (the typeof check looks sufficient); it is a
//     behaviour change: `NaN` would then flow out as a measurement, and `NaN` compares false against
//     every threshold, so a staleness/limit arm would read it as "within budget". The pinning test
//     `packages/quay/test/kernel-finite-number.test.mjs` keeps that negative arm explicit.
//
// ⛔ IT NEVER COERCES. `finiteNumberOrNull("5")` is `null`, NOT `5`: these values come out of runtime
// carriers (`.quay/*.jsonl` records, `--json` documents, monitor samples), and `Number(...)` would turn
// a malformed field into a FABRICATED reading — the 硬规则 3b form 「读不懂伪装成读到了」. For the same
// reason the null result is DISTINCT from a measured `0`, so callers must not treat `null` as zero.
//
// ⛔ IT IS NOT A DOMAIN VALIDATOR. Ranges and integrality stay at the call sites (`> 0`, `>= 0`,
// `Number.isInteger(...)`): `plugin/scripts/driver-config.ts`'s `isCooldown`/`isPerDay`,
// `plugin/scripts/goal-driver.ts`'s positive-int readers, `plugin/scripts/suite-params.ts`'s specs.
// Those are DIFFERENT predicates — folding a bound in here would silently widen or narrow what an
// existing call site accepts. This leaf answers exactly one question: 「is this a finite number?」
//
// KERNEL BOUNDARY (import-graph-check 第四规则): this file imports NOTHING. It is a leaf, so it can
// never participate in a value or type cycle, and the boundary rule that kernel files may not import
// outside the kernel is satisfied vacuously. Keep it that way.
//
// ⚠️ NAMING — `finiteNumberOrNull` is the CANONICAL name; consumers import it under a local alias
// (`import { finiteNumberOrNull as num } from …`) where their call sites already read that name. The
// alias is a local reading label, NOT a second implementation: `kernel-finite-number.test.mjs` scans the
// production tree with a PARAM-NAME-AGNOSTIC predicate and requires the body to appear in exactly this
// file, so a re-introduced copy fails regardless of what it is called.

/** Narrowing predicate: `true` iff `v` is a `number` that is neither `NaN` nor ±`Infinity`. */
export function isFiniteNumber(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

/** `v` when it is a finite number, otherwise `null` (never `0`, never a coerced value). */
export function finiteNumberOrNull(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
