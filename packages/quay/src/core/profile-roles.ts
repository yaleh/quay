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
 * The TRANSPORT a batch job's calls travel over (GOAL-923 S4b).
 *
 * ⛔ The transport is NOT the model and NOT the role: the model says WHICH weights answered, the
 * role says WHO was launched, and the transport says HOW the call was carried — the Claude Code CLI,
 * prompt on stdin, stream-json answers (`claude-code`). Naming it explicitly is what makes 「this
 * carrier was produced by a real launcher」 distinguishable from 「a fixture answered」 after the
 * fact; without it a replay seam and a production call write byte-identical provenance.
 *
 * ⛔ There is no `unknown`: a caller that cannot say how its calls travel must FAIL CLOSED (or write
 * a `null` provenance, the honest 「nothing recorded」) rather than invent a fourth value that reads
 * like a reading (硬规则 3b — 「could not tell」 must not share a shape with 「told」).
 */
export const SEMANTIC_TRANSPORT_CLAUDE_CODE = "claude-code";

/** The transport a REPLAY seam reports: the launcher argv is real, the answer came from a fixture. */
export const SEMANTIC_TRANSPORT_REPLAY = "replay";

/** The closed set of transports a carrier may record today. */
export type SemanticTransport = typeof SEMANTIC_TRANSPORT_CLAUDE_CODE | typeof SEMANTIC_TRANSPORT_REPLAY;

/**
 * The provenance record a carrier writes when it spends — or is about to spend — extraction calls.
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
  /** How the call was carried ({@link SemanticTransport}). */
  transport: SemanticTransport;
}

/** Build the one provenance record both the round manifest and the warmup run/journal write.
 *
 *  `transport` is a parameter rather than a constant so a REPLAY seam reports `replay` instead of
 *  claiming a Claude Code invocation that never happened; the production callers omit it. */
export function semanticJobProvenance(
  declaredModel: string | null,
  transport: SemanticTransport = SEMANTIC_TRANSPORT_CLAUDE_CODE,
): SemanticJobProvenance {
  return { job: SEMANTIC_EXTRACTION_JOB, role: SEMANTIC_EXTRACTOR_ROLE, declaredModel, transport };
}

/** The role a report map/reduce synthesis LLM call runs as. */
export const REPORT_SYNTHESIZER_ROLE = "report-synthesizer";

/**
 * The JOB name every report map/reduce attempt records (GOAL-923 S2).
 *
 * ⛔ The same distinction the extraction job draws: the JOB says WHAT is being done
 * ("report-map-reduce"), the role says WHO is launched to do it ("report-synthesizer" → a profile →
 * a launcher + a model). The report used to borrow the task-execution role (`task-worker`), so a
 * ledger reader could not tell a report synthesis call from a dispatched worker — that is exactly
 * the provenance this job name restores.
 */
export const REPORT_MAP_REDUCE_JOB = "report-map-reduce";

/**
 * The provenance record a report map/reduce ATTEMPT writes (GOAL-923 S2).
 *
 * ⛔ Same contract as {@link SemanticJobProvenance}: `declaredModel: null` means **the launcher was
 * given no `--model` flag** (the launcher's own default applies), never 「unknown」. A caller that
 * could not resolve the role must fail closed BEFORE writing a record, not write an empty one.
 */
export interface ReportJobProvenance {
  /** Always {@link REPORT_MAP_REDUCE_JOB} today — a field so the carrier is self-describing. */
  job: string;
  /** The role the launcher was invoked with ({@link REPORT_SYNTHESIZER_ROLE}). */
  role: string;
  /** The `--model` value in the argv the call really ran with (`null` ⇔ the flag was not emitted). */
  declaredModel: string | null;
}

/** Build the one provenance record a report map/reduce attempt writes to the run manifest. */
export function reportJobProvenance(declaredModel: string | null, role: string = REPORT_SYNTHESIZER_ROLE): ReportJobProvenance {
  return { job: REPORT_MAP_REDUCE_JOB, role, declaredModel };
}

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
