// canonical-json-lib.ts — THE single home of the deterministic-JSON serializers.
//
// WHY THIS FILE (routine `architecture-analysis`, runId `architecture-analysis-1797168336872`,
// finding `dup-canonical-json-five-implementations-three-semantics`): five bodies under
// plugin/scripts were called "canonical JSON", but they implement THREE DIFFERENT contracts:
//
//   A. deep key-sort + `JSON.stringify`  (dispatch-gap-profile.ts, execution-throughput-profile.ts —
//      two byte-identical pairs). `undefined`-valued object keys are DROPPED, because that is what
//      `JSON.stringify` does.
//   B. deep key-sort, hand-rolled builder ending `JSON.stringify(v ?? null)`
//      (develop-deliver-python-steps.ts, experiment-manifest.ts — the python
//      `json.dumps(..., sort_keys=True)` port). `undefined` leaves are emitted as `null`.
//   C. TOP-LEVEL key-sort only (build-evidence-manifest.ts's `manifestRefForReceipt`) — nested
//      objects keep their insertion order. It was documented as "canonical JSON bytes", which it
//      is not, and that is not a wording nit: A and B already hash the SAME record to DIFFERENT
//      digests, so a third contract wearing the same name makes the name carry no meaning at all.
//
// ⛔ A AND B ARE NOT FOLDED INTO ONE ANOTHER. They are byte-identical on every value that has no
// `undefined` in it, but on a record that DOES carry one they produce different bytes — folding
// them would silently change every digest B has already written (python-parity AC3 in
// develop-deliver-python-steps.ts). Two semantics, two names, one home each.
//
// ⛔ C IS NOT "DEEPENED" HERE. Sorting nested keys would change every existing
// `manifestRefForReceipt` digest (DIR-124-B receipt bindings in the wild), and that needs a
// versioned migration, not a drive-by fix. So C keeps its contract and loses only the false
// claim: it is `shallowSortedJson`, named for what it does.
//
// ⛔ NOT TO BE CONFUSED WITH `serializeSortedJson` (gate-script-base.ts): that one sorts two
// levels only (top level + one nested level, arrays untouched) and is pinned by its own
// family-wide ratchet. It is a fourth, deliberately separate contract — do not merge it here.
//
// This module is PURE (no fs, no crypto, no process): every caller keeps its OWN hashing and its
// OWN reading of the digest, which is why the extraction moves only the bytes.

/** Deep key-sorted clone (arrays keep their order — every producer sorts its own arrays).
 *  The shared primitive half of the `canonicalJson` (family A) contract. */
export function canonicalValue(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(canonicalValue);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      out[k] = canonicalValue((v as Record<string, unknown>)[k]);
    }
    return out;
  }
  return v;
}

/** Family A: canonical JSON with `JSON.stringify` semantics — an `undefined`-valued object key is
 *  DROPPED (not rendered as `null`). This is the artifact-determinism surface of
 *  dispatch-gap-profile.ts and execution-throughput-profile.ts. */
export function canonicalJson(v: unknown): string {
  return JSON.stringify(canonicalValue(v));
}

/** Family B: python `json.dumps(v, sort_keys=True)` — deep key sort, but `undefined` leaves (and
 *  `undefined` array elements) serialize as `null` instead of being dropped. Injective, so two
 *  records are the same record iff their signatures are equal — the dedup contract of
 *  `evidence-append`. */
export function canonicalJsonNullLeaves(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(canonicalJsonNullLeaves).join(",")}]`;
  if (v !== null && typeof v === "object") {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${canonicalJsonNullLeaves(o[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v) ?? "null";
}

/** Family C: keys sorted at the TOP LEVEL ONLY; nested objects keep insertion order, so this is
 *  NOT canonical JSON and must not be named as if it were. It is the exact digest input of
 *  `manifestRefForReceipt` — deepening it to a full sort would re-hash every receipt bound under
 *  the current contract, so the contract stays and only the misleading name is gone. */
export function shallowSortedJson(value: object): string {
  const source = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(source).sort()) sorted[key] = source[key];
  return JSON.stringify(sorted);
}
