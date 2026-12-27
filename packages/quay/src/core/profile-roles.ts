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

/**
 * The transport an Anthropic-format DIRECT HTTP call reports: no launcher process at all, the batch
 * prompt is POSTed to `<ANTHROPIC_BASE_URL>/v1/messages` (task gap-model-batch-direct-transport).
 *
 * ⛔ It is NOT a sub-kind of `claude-code`: over that carrier there IS a `claude -p` process whose
 * argv the carrier can read, and here there is not — collapsing the two would make 「what did this
 * carrier spend」 unanswerable from the record, which is the whole point of this field.
 */
export const SEMANTIC_TRANSPORT_HTTP_ANTHROPIC = "http-anthropic";

/** The closed set of transports a carrier may record today. */
export type SemanticTransport =
  | typeof SEMANTIC_TRANSPORT_CLAUDE_CODE
  | typeof SEMANTIC_TRANSPORT_REPLAY
  | typeof SEMANTIC_TRANSPORT_HTTP_ANTHROPIC;

/**
 * The MODEL the launcher actually reported SERVING a call, read off its stream (GOAL-923 S2 /
 * AC-1046).
 *
 * ⛔ This is NOT `declaredModel`: the `--model` alias is what was ASKED for, the served model is
 * what ANSWERED, and one may resolve to the other at the gateway — recording the alias as the
 * served value would make the two facts share a reading.
 *
 * The shape is deliberately three-valued, so three different facts cannot look alike:
 *   · a non-empty string    — every call that reported agreed on one model;
 *   · a non-empty, duplicate-free ARRAY — the deduplicated SET when calls disagreed (⛔ never
 *     collapsed to one value silently: the difference IS the reading);
 *   · `null` + a non-empty `servedModelReason` — nothing was recorded, and WHY differs: a carrier
 *     opened but not read yet ({@link SERVED_MODEL_NOT_READ}) vs. a launcher that reported none
 *     ({@link SERVED_MODEL_NOT_REPORTED}).
 *
 * Optional on the base provenance record so a pre-call carrier can be built from argv alone; the
 * round/report manifest writers NORMALISE it to a present key before writing (see
 * `task-semantic-manifest.ts` / `report-run-store.ts`), because 「the key is absent」 and
 * 「the launcher did not report」 must not share a shape.
 */
export interface ServedModelReading {
  servedModel?: string | string[] | null;
  /** Named reason for `servedModel: null` (see the interface doc). */
  servedModelReason?: string | null;
  /** Named rule used ONLY by a schema that records one value for |S|≥2 (AC-1046 accepts that
   *  alternative). The carriers here record the deduplicated SET and never set this. */
  servedModelRule?: string | null;
}

/** Reason recorded when a carrier exists but no launcher stream has been read through it yet. */
export const SERVED_MODEL_NOT_READ = "no launcher stream has been read through this carrier yet";

/** Reason recorded when at least one stream WAS read and none reported a served model. */
export const SERVED_MODEL_NOT_REPORTED = "the launcher reported no served model on any stream";

/**
 * Fold the per-call served-model readings into the ONE value a provenance block records.
 *
 * ⛔ The empty case takes its reason from the CALLER: 「nothing was read yet」 and 「a call was read
 * and reported nothing」 are different facts (硬规则 3b) — collapsing them would make a carrier
 * that never looked indistinguishable from one whose launcher stayed silent.
 */
export function servedModelReading(
  values: readonly (string | null | undefined)[],
  emptyReason: string = SERVED_MODEL_NOT_REPORTED,
): Required<Pick<ServedModelReading, "servedModel">> & ServedModelReading {
  const seen: string[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    const trimmed = value.trim();
    if (trimmed === "" || seen.includes(trimmed)) continue;
    seen.push(trimmed);
  }
  if (seen.length === 0) return { servedModel: null, servedModelReason: emptyReason };
  if (seen.length === 1) return { servedModel: seen[0] };
  return { servedModel: seen };
}

/**
 * The provenance record a carrier writes when it spends — or is about to spend — extraction calls.
 *
 * ⛔ `declaredModel: null` means **the launcher was given no `--model` flag** (the launcher's own
 * default applies). It does NOT mean "unknown": a caller that could not resolve the role at all must
 * fail closed *before* writing this record, never write a record with an empty/absent model.
 */
export interface SemanticJobProvenance extends ServedModelReading {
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
 * The TRANSPORT a report map/reduce run's calls travel over (GOAL-923 S4b / AC-1045).
 *
 * ⛔ The transport is NOT the model and NOT the role: the model says WHICH weights answered, the
 * role says WHO was launched, and the transport says HOW the calls were carried. Without it a
 * replayed/injected run and a real Claude Code CLI run write byte-identical provenance — which is
 * exactly the reading AC-1045 exists to make falsifiable.
 *
 * The two seam values are separate states, not one 「not claude-code」 bucket (硬规则 3b):
 *   · `injected` — the run's answers came from a caller-injected {@link ModelCall} seam; NO
 *     launcher process was even asked to carry anything.
 *   · `replay`   — the production adapter DID run its per-shard host protocol, but the answers came
 *     from an injected `spawn` (the launcher argv is real, the process behind it is a fixture).
 *   · `unknown`  — nothing could be carried at all (e.g. the host could not be resolved). It is
 *     only legal WITH a named `reason`; an unreasoned `unknown` reads like a reading (硬规则 3b).
 */
export type ReportTransport = "claude-code" | "injected" | "replay" | "unknown";

/** The closed set a carrier's `transport` must belong to. */
export const REPORT_TRANSPORTS: readonly ReportTransport[] = ["claude-code", "injected", "replay", "unknown"];

/**
 * The provenance record a report map/reduce RUN writes (GOAL-923 S2 + S4b, AC-1045).
 *
 * ⛔ Same contract as {@link SemanticJobProvenance}: `declaredModel: null` means **the launcher was
 * given no `--model` flag** (the launcher's own default applies), never 「unknown」. A caller that
 * could not resolve the role must fail closed BEFORE writing a record, not write an empty one.
 *
 * This is the TOP-LEVEL block of the run manifest: `job`/`role` say what the run is and who was
 * launched, `declaredModel` is projected from the attempts that really ran (⛔ never from what the
 * caller asked for), and `transport` says how the run's calls were carried.
 */
export interface ReportJobProvenance extends ServedModelReading {
  /** Always {@link REPORT_MAP_REDUCE_JOB} today — a field so the carrier is self-describing. */
  job: string;
  /** The role the launcher was invoked with ({@link REPORT_SYNTHESIZER_ROLE} in production). */
  role: string;
  /** The `--model` value in the argv the call really ran with (`null` ⇔ no call recorded one). */
  declaredModel: string | null;
  /** How the run's calls were carried ({@link ReportTransport}). */
  transport: ReportTransport;
  /** Why a field could not be read. REQUIRED (non-empty) when `transport === "unknown"`. */
  reason?: string | null;
}

/** The provenance record both the run manifest and its per-role readers agree on. */
export interface ReportJobProvenanceInput {
  declaredModel: string | null;
  role?: string;
  transport?: ReportTransport;
  reason?: string | null;
}

/**
 * Build the one provenance record a report run writes to its manifest.
 *
 * `transport` defaults to `claude-code` for the same reason as {@link semanticJobProvenance}: the
 * production caller IS the Claude Code CLI path, and a seam that answers otherwise must SAY so.
 * ⛔ An `unknown` transport without a named reason is refused here — a value that means 「could not
 * tell」 must never share a shape with a value that means 「told」 (硬规则 3b).
 */
export function reportJobProvenance(input: ReportJobProvenanceInput): ReportJobProvenance {
  const transport: ReportTransport = input.transport ?? SEMANTIC_TRANSPORT_CLAUDE_CODE;
  const reason = typeof input.reason === "string" && input.reason.trim() !== "" ? input.reason : null;
  if (transport === "unknown" && reason === null) {
    throw new Error(
      `TRANSPORT_UNKNOWN_WITHOUT_REASON: the report map/reduce job "${REPORT_MAP_REDUCE_JOB}" cannot record transport "unknown" without naming why no transport carried its calls`,
    );
  }
  return { job: REPORT_MAP_REDUCE_JOB, role: input.role ?? REPORT_SYNTHESIZER_ROLE, declaredModel: input.declaredModel, transport, reason };
}

/**
 * HOW a report run's calls are carried, derived from the ONE fact that distinguishes the seams.
 *
 * `hostArgv === null` wins over an injected `spawn`: a host that could not be resolved carried
 * NOTHING, so no seam can honestly claim the calls travelled over it. `options.call` wins over
 * everything: an injected {@link ModelCall} never reaches the adapter at all.
 */
export function reportTransportFor(input: {
  /** Was a whole model-call seam injected (`executeReportRun`'s `call`)? */
  injected: boolean;
  /** Was the adapter's process `spawn` injected (a replay)? */
  spawn: unknown | null | undefined;
  /** The resolved host argv (`null` ⇔ no host could be resolved). */
  hostArgv: readonly string[] | null | undefined;
}): { transport: ReportTransport; reason: string | null } {
  if (input.injected) {
    return { transport: "injected", reason: "the run's answers came from an injected model-call seam; no launcher process carried them" };
  }
  if (input.hostArgv === null) {
    return { transport: "unknown", reason: "the report model host could not be resolved, so no transport carried any call of this run" };
  }
  if (input.spawn !== null && input.spawn !== undefined) {
    return { transport: "replay", reason: "the run's answers came from an injected spawn seam (the launcher argv is real, the process behind it is not)" };
  }
  return { transport: SEMANTIC_TRANSPORT_CLAUDE_CODE, reason: null };
}

/**
 * Roles that belong to OTHER jobs. A provenance record naming one of them for a batch job is a
 * borrowed identity, not a reading: the report plane used to run under `task-worker`, which is why
 * a ledger reader could not tell a synthesis call from a dispatched worker (GOAL-923 S2).
 */
export const BORROWED_JOB_ROLES: readonly string[] = ["meta-driver", "task-worker", "fix-worker"];

/** The verdict `reportProvenanceVerdict` returns. `problems` NAMES every broken field. */
export interface ReportProvenanceVerdict {
  ok: boolean;
  problems: string[];
}

/**
 * THE ONE JUDGMENT over a report run's provenance block (AC-1045).
 *
 * It is exported rather than re-implemented per reader for the reason every shared judgment in this
 * repo is: `goals/AC-1045-*.md`'s criterion asks the same question every round, and a second copy
 * of the closed sets would let 「the carrier validates」 and 「the criterion passes」 drift apart
 * (硬规则 5b). A borrowed role, a job outside the two batch jobs, an out-of-set transport or a
 * reasonless `unknown` all make the verdict NOT ok — so a carrier that names the wrong role FAILS
 * CLOSED instead of reading as a plausible provenance.
 */
export function reportProvenanceVerdict(provenance: unknown): ReportProvenanceVerdict {
  const problems: string[] = [];
  if (!provenance || typeof provenance !== "object" || Array.isArray(provenance)) {
    return { ok: false, problems: ["no provenance block (the carrier records nothing about job/role/model/transport)"] };
  }
  const p = provenance as Partial<ReportJobProvenance> & { reason?: unknown };
  for (const key of ["job", "role", "declaredModel", "transport"] as const) {
    const value = p[key];
    if (typeof value !== "string" || value.trim() === "") problems.push(`provenance.${key} is missing/empty`);
  }
  if (typeof p.job === "string" && p.job.trim() !== "" && p.job !== REPORT_MAP_REDUCE_JOB) {
    problems.push(`job=${JSON.stringify(p.job)} is not the report job "${REPORT_MAP_REDUCE_JOB}"`);
  }
  if (typeof p.role === "string" && p.role.trim() !== "") {
    if (BORROWED_JOB_ROLES.includes(p.role)) problems.push(`role=${JSON.stringify(p.role)} is a borrowed identity, not this job's own role`);
    else if (p.role !== REPORT_SYNTHESIZER_ROLE) problems.push(`role=${JSON.stringify(p.role)} is not this job's own role "${REPORT_SYNTHESIZER_ROLE}"`);
  }
  if (typeof p.transport === "string" && p.transport.trim() !== "" && !REPORT_TRANSPORTS.includes(p.transport as ReportTransport)) {
    problems.push(`transport=${JSON.stringify(p.transport)} is outside ${REPORT_TRANSPORTS.join("|")}`);
  }
  if (p.transport === "unknown" && !(typeof p.reason === "string" && p.reason.trim() !== "")) {
    problems.push('transport=unknown carries no named reason');
  }
  return { ok: problems.length === 0, problems };
}

/**
 * The provenance block a ROUND manifest records: the job/role/declaredModel/transport quadruple
 * PLUS a PRESENT served-model key.
 *
 * ⛔ The key is required here (not optional as on {@link SemanticJobProvenance}) because this is
 * the reader-facing shape a criterion reads: 「the carrier never recorded the field」 must be a
 * distinguishable failure from 「the launcher reported no served model」, so the writer normalises
 * an absent reading to `null` + a named reason before persisting.
 */
export type RoundManifestProvenance = SemanticJobProvenance & { servedModel: string | string[] | null };

/** The provenance block a REPORT run manifest records — same contract as {@link RoundManifestProvenance}. */
export type ReportRunProvenance = ReportJobProvenance & { servedModel: string | string[] | null };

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
