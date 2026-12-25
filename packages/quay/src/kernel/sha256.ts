// sha256.ts — the ONE `sha256Hex` implementation for `packages/**`, a kernel leaf.
//
// WHY THIS LEAF EXISTS (`.quay/routine-findings.jsonl` finding `sha256hex-triplication`, routine
// `semantic-dedup-scan`, runId `semantic-dedup-scan-1798198775097`, ts 2026-12-25T11:39:35.097Z,
// kind `byte-identical-body`, verdict `real-duplication`): the SAME one-liner —
//     createHash("sha256").update(text, "utf8").digest("hex")
// — was declared THREE times in this package, once exported and twice module-private, in three
// different layers of the report/semantic stack:
//   · `packages/quay/src/report/report-snapshot.ts`   `sha256Hex` (exported; 2 external importers)
//   · `packages/quay/src/semantic/semantic-fingerprint.ts` `sha256Hex` (private)
//   · `packages/quay/src/semantic/semantic-store.ts`   `sha256Hex` (private)
// There was no import edge between any two copies, so the three could — and did — agree only by
// hand. `report-snapshot.ts` still RE-EXPORTS the name (its public surface must not move for
// `report-run-store.ts` / `report-preview.ts`); the binding is now this one.
//
// WHY THE KERNEL, NOT ALONGSIDE ONE OF THE THREE (SPEC §2 P1: 共享原语落点 `packages/quay/src/kernel/`):
// the three copies sit in three DIFFERENT directories (`report/`, `semantic/`, and the report layer
// imports the semantic layer), so any one of them would become a hub the others import for a hash —
// a dependency edge invented to avoid a leaf. The kernel is where this repo already puts ONE shared
// primitive (`kernel/json-escape.ts`, `kernel/regex-escape.ts`, `kernel/path-ref.ts`).
//
// ── RELATION TO `plugin/scripts/sha256.ts` (a second leaf, deliberately kept) ────────────────────
// A plugin-side leaf already exists (`sha256OfString` / `sha256OfBuffer`, finding `B1`, runId
// `semantic-dedup-scan-1793491958069`). It is NOT merged into this file, and that is a layering
// fact rather than a preference: a `packages/**` → `plugin/**` import is a REVERSE EDGE that
// `plugin/scripts/import-graph-check.ts` ratchets at zero, so before this file existed no
// `packages/**` caller could reach it. The two leaves are separate on purpose — one per layer, each
// importing nothing but `node:crypto` — and this file must stay reachable FROM the plugin layer (a
// leaf that imports nothing can be; see `kernel/json-escape.ts`'s same note). Converging the plugin
// leaf onto this one is a legal change (plugin → kernel is the allowed direction) but it belongs to
// a finding about that pair, not to this one: this task's scope is the three copies INSIDE
// `packages/**`.
//
// KERNEL BOUNDARY (import-graph-check 第四规则): this file imports ONLY `node:crypto` — a bare
// specifier, which the rule explicitly permits. It reaches no repo module, so it can never
// participate in a value or type cycle.
//
// NOT A CHECKER, NOT AN INSTRUMENT: it answers no question of its own and is deliberately absent
// from the capability catalog's QUESTION table — it is a primitive consumed by instruments that do.

import { createHash } from "node:crypto";

/**
 * SHA-256 of `text` encoded as UTF-8, lowercase hex (64 chars).
 *
 * `"utf8"` is stated, not defaulted: the digest is what names on-disk objects
 * (`semantic-store.ts`), cache keys (`semantic-fingerprint.ts`) and report snapshot ids
 * (`report-snapshot.ts`), so the encoding is part of the contract and must survive a future
 * refactor that passes a Buffer around. For a string input UTF-8 is anyway what Node defaults to;
 * for the non-ASCII inputs those carriers hash, the two encodings produce DIFFERENT digests (the
 * test's negative control pins that), which is why the encoding is written down here.
 */
export function sha256Hex(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex");
}
