// carrier-types.ts — the ONE declaration of the AUTHORITY CARRIER reading, a leaf of the semantic
// layer (task gap-domain-history-shared-report-runtime; found by
// `packages/quay/test/directory-cycle.test.mjs`: the `report ⇄ semantic/domain-history` SCC).
//
// ── WHY THIS LEAF EXISTS ──────────────────────────────────────────────────────────────────────
// TWO modules read the SAME carrier reading and must agree about its shape, but they sit in
// different layers:
//   · `report/report-snapshot.ts`     PRODUCES it (`readAuthorityCarrier`, `parseCarrierTaskText`)
//   · `semantic/domain-history/snapshot.ts` FREEZES it per task (the authority-aware corpus)
//
// The producer used to declare the interfaces, and the domain snapshot imported them from
// `../../report/report-snapshot.ts`. That type-only edge was latent until the domain slice gained a
// RUNTIME consumer: `report/report-service.ts` → `semantic/domain-history/analyzer.ts` is the
// sanctioned direction (report → semantic), and together with the reverse type edge it closed a
// directory cycle (`["report", "semantic/domain-history"]`) that the AC-916 guard refuses. The fix
// is NOT to whitelist the SCC and NOT to retype the interfaces on the domain side (two copies can
// only agree by hand); it is to give the shape a home neither layer owns — exactly the placement
// argument of `semantic/evidence-types.ts`.
//
// ── WHAT THIS FILE IS, AND WHAT IT IS NOT ────────────────────────────────────────────────────
// It is a VOCABULARY ONLY: two interfaces, zero behaviour, ZERO IMPORTS — a true leaf, so it can
// never take part in a value or type cycle and every layer may import it in the legal direction
// (`report → semantic`, `semantic/domain-history → semantic`). The READER stays where it was
// (`report/report-snapshot.ts`); moving the reading here would put filesystem/git code in the
// semantic vocabulary leaf and duplicate the frontmatter parser (硬规则 5b).

/** One carrier's parse of one task file. `null` on every ABSENT field is load-bearing: a missing
 *  `depends_on` is NOT `[]`, and a missing `labels` is NOT `[]` (硬规则 6 / 缺值 ≠ 空). */
export interface CarrierTaskFields {
  status: string | null;
  title: string | null;
  labels: string[] | null;
  dependsOn: string[] | null;
  goalAc: string | null;
  body: string | null;
  bodyHash: string | null;
  /** Named parse failure for THIS file (`null` ⇔ parsed). Never silently emptied. */
  parseError: string | null;
}

/** A read of the declared authority carrier (the merge-target ref) plus the working tree for the
 *  SAME ids. The FOUR states are declared by the reader; this interface only carries them. */
export interface AuthorityCarrier {
  /** `inactive` (no declared merge target) / `ok` / `not-evaluated` — see `report-snapshot.ts`. */
  state: "inactive" | "ok" | "not-evaluated";
  reason: string | null;
  /** The declared merge-target ref name (null ⇔ inactive / not-a-git-root). */
  ref: string | null;
  /** The ref's resolved commit. ⛔ A REF SHA IS NOT A CLOCK and NOT a content identity for the
   *  whole row — it names only the commit the REF carrier was read at. */
  refSha: string | null;
  /** The ref carrier: only ids PRESENT on the ref appear; `null` ⇔ not-evaluated. */
  refFiles: Record<string, CarrierTaskFields> | null;
  /** The working-tree carrier for the SAME ids, read from `tasks/<id>.md`. Always present. */
  worktreeFiles: Record<string, CarrierTaskFields>;
  diagnostics: string[];
}
