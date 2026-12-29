// evidence-types.ts — the ONE declaration of the `mechanical | model | proposed` vocabulary.
//
// ── WHY THIS LEAF EXISTS ──────────────────────────────────────────────────────────────────────
// The same three words answer the same question in two unrelated semantic contracts:
//   · PEC-002's graph contract (`semantic/graph/contract/graph-contract.ts`) — "how did this EDGE
//     come to be asserted?" (a mechanical edge may be re-derived, a model edge is an inference,
//     a proposed edge is a hypothesis and must never render as a fact);
//   · the domain-history contract (`semantic/domain-history/contract.ts`) — "how was this ITEM's
//     semantic payload produced?" (the per-item authority that makes a report replayable).
// Neither contract may own the other: the domain-history side is forbidden from reaching a PEC
// product/integration module (its criterion re-checks that direction positionally on every run),
// and a PEC-side import of domain-history would invert the same edge. If each declared its own
// copy, the two copies could only agree by hand — and the moment one gains a fourth word the
// other silently disagrees about what "the vocabulary" is. That is the drift PEC-002's AC4
// scanner refuses, so the shared vocabulary gets one home here and BOTH sides import it.
//
// ── WHAT THIS FILE IS, AND WHAT IT IS NOT ────────────────────────────────────────────────────
// It is a VOCABULARY, not a framework: three literals, one union type, zero behaviour. Adding a
// word here widens BOTH contracts at once (`UNKNOWN_EVIDENCE_TYPE` stops refusing that word in
// both), so a new word is a semantic change to each consumer, not a local convenience.
// It imports NOTHING — a true leaf, so it can never take part in a value or type cycle and the
// `semantic/` → `kernel/` direction is unaffected.
//
// Ownership is checked, not assumed: `scripts/analysis/pec-002-graph-contract.mjs`
// (`findVocabularyDeclarations` + `findFieldRedefinitions`) asserts that `EVIDENCE_TYPES` is
// declared in exactly ONE file in the production tree, and that the file is this one. A second
// `const EVIDENCE_TYPES = [...]` anywhere else is reported by name and position.

/** How a semantic item's payload was produced. Closed vocabulary — a fourth word is refused by
 *  the contract that reads it, never accepted by default. */
export const EVIDENCE_TYPES = ["mechanical", "model", "proposed"] as const;

export type EvidenceType = (typeof EVIDENCE_TYPES)[number];
