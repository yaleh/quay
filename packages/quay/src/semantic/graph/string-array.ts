// string-array.ts — the ONE null-returning `asStringArray` narrowing for `semantic/graph/`, a leaf.
//
// WHY THIS LEAF EXISTS (`packages/quay/test/semantic-graph-string-array.test.mjs` is its guard):
// `agent-context.ts` and `cockpit-contract.ts` each carried a byte-identical 9-line / 66-token private
// copy of this helper (routine `architecture-analysis` finding
// `duplication-asstringarray-in-semantic-graph`, runId `architecture-analysis-1798555092851`, kind
// `duplication`, verdict `real-duplication`). Both copies sat inside ONE package, so no import
// boundary excused them: the same contract was written twice and could drift twice. The copies are
// gone; both modules import this file.
//
// ── WHY NOT REUSE `packages/quay/src/kernel/frontmatter.ts:91` ───────────────────────────────
// That namesake returns `[]` for a non-array; this one returns `null`. The difference is the whole
// judgment, not a stylistic one:
//   · `null` — "this value is not a list of strings" ⇒ the caller must REFUSE (`fail(...)` in the
//     receipt validator, "attribute not picked" in the context pack).
//   · `[]`   — "it is a list, and it is empty" ⇒ a LEGAL reading (a receipt that consumed nothing is
//     refused for a DIFFERENT reason, `RECEIPT_VIEWS_EMPTY`, not for being unreadable).
// Pointing these call sites at the kernel helper would turn every refusal into an empty acceptance —
// the 硬规则 3b shape 「读不懂伪装成合格」. So the null-returning flavour lives here, inside
// `semantic/graph/`, where both consumers already are, and it is the only copy of it.
//
// ⚠️ IF A CONSUMER EVER NEEDS THE `[]`-RETURNING FLAVOUR, import the kernel one explicitly; do not
// "unify" the two by changing this one's refusal value.
//
// LEAF BOUNDARY: this file imports NOTHING. It cannot participate in a value or type cycle and does
// not add an edge between the two modules that use it (`packages/quay/test/directory-cycle.test.mjs`).

/** The value as a string array, or `null` when it is not one — a non-array, or an array carrying any
 *  non-string item (an array of MIXED types is not "mostly strings"; it is unreadable). `[]` is a
 *  legal reading and is never conflated with the refusal `null`. */
export function asStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string") return null;
    out.push(item);
  }
  return out;
}
