// profile-roles.ts — the role names of the batch job plane (GOAL-923 S1).
//
// WHY THESE NAMES LIVE IN A MODULE rather than inline at their call sites: two parties must agree
// on them — (a) the code that launches a batch LLM call, and (b) `profiles-role-coverage-check.ts`,
// which decides whether every REQUESTED role is DECLARED in the carrier a real `quay init` lays
// down. A role spelled only as a string literal is invisible to that checker twice over: the
// checker's literal scan covers `plugin/scripts/` only, and a name spelled at two call sites is two
// chances to drift apart. So the name is exported once, here, and every consumer imports it.
//
// ⛔ The CARRIER (`.quay/profiles.yml`) is a separate medium and cannot import these names. The pair
// is bound by an executable invariant instead of by discipline:
// `plugin/test/profiles-role-coverage-check.test.mjs` asserts both roles are declared in
// `plugin/.quay/profiles.yml` AND in a real init's output, and that dropping either declaration
// turns the checker RED. Edit the carrier and this module together.
//
// Phase 1 (GOAL-923) is an IDENTITY change: the `llm-default` profile mirrors the
// launcher/model/auth of `worker-default`, so moving a job onto these roles changes provenance
// only, never behaviour, prompt or result.

/** The role a semantic-extraction LLM call runs as (one section per invocation). */
export const SEMANTIC_EXTRACTOR_ROLE = "semantic-extractor";

/**
 * The JOB name every carrier of an extraction round records (GOAL-923 S2).
 *
 * ⛔ The JOB is not the ROLE and neither stands in for the other: the job says WHAT is being done
 * ("semantic-extraction"), the role says WHO is launched to do it ("semantic-extractor" → a profile →
 * a launcher + a model). Recording only the role would make the two jobs that used to share one role
 * (`meta-driver` served BOTH meta review and extraction) unreadable after the fact — which is exactly
 * the provenance this task restores. Recording only the model would lose the role→profile link.
 */
export const SEMANTIC_EXTRACTION_JOB = "semantic-extraction";

/**
 * The provenance triple a carrier writes when it spends — or is about to spend — extraction calls.
 *
 * ⛔ `declaredModel: null` means **the launcher was given no `--model` flag** (the launcher's own
 * default applies). It does NOT mean "unknown": a caller that could not resolve the role at all must
 * fail closed *before* writing this record, never write a record with an empty/absent model.
 */
export interface SemanticJobProvenance {
  /** Always {@link SEMANTIC_EXTRACTION_JOB} today — a field (not an implied constant) so a carrier
   *  is self-describing to a reader that does not know which code path wrote it. */
  job: string;
  /** The role the launcher was invoked with ({@link SEMANTIC_EXTRACTOR_ROLE}). */
  role: string;
  /** The model the profile plane declared for that role (`null` ⇔ no `--model` flag was emitted). */
  declaredModel: string | null;
}

/** Build the one provenance record both the round manifest and the warmup run/journal write. */
export function semanticJobProvenance(declaredModel: string | null): SemanticJobProvenance {
  return { job: SEMANTIC_EXTRACTION_JOB, role: SEMANTIC_EXTRACTOR_ROLE, declaredModel };
}

/** The role a report map/reduce synthesis LLM call runs as. */
export const REPORT_SYNTHESIZER_ROLE = "report-synthesizer";

/**
 * Roles that must be DECLARED in every profile carrier even though their call sites name them by
 * constant rather than by a `launchArgv("…")` literal. `profiles-role-coverage-check.ts` unions this
 * list with its literal scan — without it the two roles above would be requested-but-invisible.
 */
export const REQUESTED_PROFILE_ROLES: readonly string[] = [
  SEMANTIC_EXTRACTOR_ROLE,
  REPORT_SYNTHESIZER_ROLE,
];

/**
 * The PROFILE the batch job roles above resolve to (GOAL-923 Phase 1: an identity clone of
 * `worker-default` — launcher/model/auth unchanged, only provenance differs).
 *
 * ⛔ Exported rather than spelled at each consumer for the same reason as the role names: the
 * carrier UPGRADE (`init.ts#upgradeProfilesContent`, what an already-initialized workspace runs to
 * gain the new roles) must add the profile these roles actually reference. A third spelling is how
 * "the upgrade added a profile no role points at" (or a role pointing at a profile the upgrade never
 * writes) becomes possible — a carrier that parses but cannot resolve.
 */
export const BATCH_JOB_PROFILE = "llm-default";
