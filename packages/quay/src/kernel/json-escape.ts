// json-escape.ts — the ONE implementation of the hand-built-JSONL string escape, a kernel leaf.
//
// WHY THIS LEAF EXISTS (`.quay/routine-findings.jsonl` finding `json-escape-pair`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1796740856889`, 2026-12-08): the SAME
// byte-identical body —
//     s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')
// — was independently re-declared as a PRIVATE helper named `jsonEscape` in two
// `plugin/scripts/*.ts` instruments, each hand-building its own JSONL trace line:
//   · `plugin/scripts/release-branch-janitor.ts`  — the `.quay/release-branch-finish.jsonl`
//     pass/branch record;
//   · `plugin/scripts/release-reading-sandbox.ts` — the isolated release-shaped version reading
//     record.
// Neither copy had a shipping-surface reason: both were plain module-private helpers with no
// versioning, bundling or laydown difference between them. There was no import edge, so the two
// could — and did — agree only by hand.
//
// WHY THE KERNEL (SPEC §2 P1: 共享原语落点 `packages/quay/src/kernel/`) — a placement choice, not
// the reverse-edge argument `kernel/sync-sleep.ts` needed: BOTH copies live plugin-side, so a
// plugin-side library would also have worked. The kernel is where this repo puts ONE shared
// primitive (see `kernel/regex-escape.ts`, `kernel/pid-alive.ts`), and a leaf that imports nothing
// stays reachable from either layer if a product-side consumer ever needs it, without creating the
// `packages/**` → `plugin/**` reverse edge `plugin/scripts/import-graph-check.ts` ratchets at 0.
//
// ── WHAT THIS IS, AND WHAT IT IS NOT ─────────────────────────────────────────────────────────────
// It escapes the TWO characters that would otherwise break the hand-built `{"k":"<value>",…}` line:
// the backslash (so an escape already present in the value is not re-read) and the double quote (so
// the value cannot close its own string). It is NOT a general JSON string encoder: control
// characters (newline / tab / U+0000..U+001F) and lone surrogates are NOT escaped, so a value
// carrying one of those would produce an invalid JSONL line. Every field the two call sites pass
// through it is a branch name / sha / fixed token / ISO timestamp — git forbids control characters
// in ref names — so the limitation is stated here rather than silently relied on.
//
// If a future call site needs a general encoder, use `JSON.stringify(value)` for that field (as
// `packages/quay/src/domain/task-status-events.ts` does when it appends its records) instead of
// widening this primitive: widening it would change the bytes of the two existing trace lines.
//
// KERNEL BOUNDARY (import-graph-check 第四规则): this file imports NOTHING. It is a leaf, so it can
// never participate in a value or type cycle, and the boundary rule that kernel files may not
// import outside the kernel is satisfied vacuously.
//
// NOT A CHECKER, NOT AN INSTRUMENT: it answers no question of its own and is deliberately absent
// from the capability catalog's QUESTION table — it is a primitive consumed by instruments that do.

/**
 * Escape `\` and `"` in `s` so it can be interpolated into a hand-built JSONL line.
 *
 * Order is load-bearing: the backslash pass runs FIRST, so the backslashes introduced by the quote
 * pass are not themselves doubled. The result is valid inside a JSON string for the two characters
 * it handles; see the header for what it deliberately does not handle.
 */
export function jsonEscape(s: string): string {
  return s.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}
