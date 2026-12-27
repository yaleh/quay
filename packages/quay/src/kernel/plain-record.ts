// plain-record.ts — the ONE definition of the "plain object, recognised without coercion" narrowing,
// a kernel leaf.
//
// WHY THIS LEAF EXISTS (`.quay/routine-findings.jsonl` finding `asrecord-pair`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1798371646316`, ts 2026-12-27T11:40:46.316Z, kind
// `byte-identical-body`, verdict `real-duplication`): the SAME byte-identical guard —
//     v !== null && typeof v === "object" && !Array.isArray(v)
// — was re-declared as a module-level helper in two sibling files of the same directory
// (`plugin/scripts/ci-red-attribute.ts:197` and `plugin/scripts/suite-evidence-report.ts:296`), each
// sitting inside an identical copy-pasted `asArray`/`asNum`/`asStr` coercer block. The finding's own
// diagnosis is why this is a mechanism defect and not untidiness: 「no asRecord exists in any shared
// home」. With no home, the copies can only agree by hand — and a 硬规则 5b sweep of the same body at
// this commit finds SEVEN private declarations under five names (`asRecord` ×2, `isRecord` ×2,
// `isPlainObject`, `isPlainMapping`, `isObj`), in `plugin/scripts/` AND `packages/quay/src/init/`.
//
// WHY THE KERNEL (SPEC §2 P1: 共享原语落点 `packages/quay/src/kernel/`): the copies live on BOTH sides
// of the plugin/Core boundary, so neither side may own the definition — a plugin-side home would need a
// `packages/**` → `plugin/**` reverse edge, the edge `plugin/scripts/import-graph-check.ts` ratchets at
// 0. A kernel leaf with ZERO imports is reachable from either layer in the legal direction (plugin →
// packages, packages → kernel) and can never participate in a value or type cycle. Same placement and
// same reasoning as the sibling dedup findings `number-narrower-fifteen-sites`
// (`kernel/finite-number.ts`), `json-escape-pair` (`kernel/json-escape.ts`) and `start-end-like`
// (`kernel/start-end-like.ts`).
//
// ── WHAT THIS IS, AND WHAT IT IS NOT ─────────────────────────────────────────────────────────────
// It NARROWS, in three halves that are each load-bearing:
//   · `v !== null` — `typeof null === "object"`, so without this half `null` (the value a carrier writes
//     for "not recorded") would come back as a READABLE record. That is the 硬规则 3b shape
//     「读不懂伪装成读到了」 at the very first byte: a missing reading would be indistinguishable from
//     an empty one.
//   · `typeof v === "object"` — rejects the numeric/boolean/string carriers, and (unlike `v &&`) does
//     NOT silently accept `0`, `""` or `false` on the way in. It is also what makes `isPlainRecord` a
//     real type guard rather than a truthiness test with a `as` cast bolted on.
//   · `!Array.isArray(v)` — an array is `typeof "object"` too. Dropping this half is the tempting
//     "simplification"; it is a BEHAVIOUR change: `rec.field` on an array yields `undefined` for every
//     field, so a malformed carrier would read as "present but every field missing" instead of
//     "not a record" — a silent wrong answer rather than a refused one.
//
// ⛔ IT NEVER COERCES, NEVER DEFAULTS, NEVER VALIDATES A DOMAIN. `recordOrNull(...)` is never `{}`:
// a `{}` fallback fabricates a record out of an unreadable carrier (the `throughput-ab.ts#objOf` shape
// this leaf deliberately does NOT replace). Required-field checks stay at the call sites — this leaf
// answers exactly one question: 「is this a plain key→value record?」
//
// KERNEL BOUNDARY (import-graph-check 第四规则): this file imports NOTHING. It is a leaf, so it can
// never participate in a value or type cycle, and the boundary rule that kernel files may not import
// outside the kernel is satisfied vacuously. Keep it that way.
//
// ⚠️ NAMING — `isPlainRecord` / `recordOrNull` are the CANONICAL names; consumers import them under a
// local alias (`import { recordOrNull as asRecord } from …`) where their call sites already read that
// name. The alias is a local reading label, NOT a second implementation:
// `packages/quay/test/kernel-record-narrow.test.mjs` scans the production tree with a PARAM-NAME- AND
// NAME-AGNOSTIC predicate and requires the DECLARATION to exist in exactly this file, so a
// re-introduced copy fails regardless of what it is called.

/** Type guard: `true` iff `v` is a plain object (not `null`, not an array). */
export function isPlainRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

/** `v` when it is a plain record, otherwise `null` (never `{}` — an empty record would fabricate a
 *  reading out of a carrier that could not be read). */
export function recordOrNull(v: unknown): Record<string, unknown> | null {
  return isPlainRecord(v) ? v : null;
}
