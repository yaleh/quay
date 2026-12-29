#!/usr/bin/env node
// throughput-ab.ts — task gap-goal918-throughput-ab-production-carrier (GOAL-918 / AC-968).
//
// QUESTION
// --------
// GOAL-918's headline metric is "tasks/h that passed full acceptance and landed on the target
// branch". AC-968's criterion reads `.quay/throughput-ab.json` and demands FOUR readings in one
// artifact: a frozen `baseline.acceptedLandedTasksPerHour`, a `candidate.acceptedLandedTasksPerHour`,
// an integer `candidate.landedTasks >= 10`, and `bootstrap.ciLow > 0`. Before this script nothing in
// the repo wrote that file (2026-12-11T02:25Z: the criterion printed
// `no throughput A/B carrier`, exit 1). This module is that ONE producer: the two-arm reading, its
// baseline control, and the seeded bootstrap.
//
// ── 口径 (definitions, fixed BEFORE any number is read) ───────────────────────────────────────────
// * accepted landed = a distinct task id with a done-flip commit (`tasks: 翻 <id> done…`) on the
//   project's target branch inside the arm's half-open window. The done-flip subject is the fan-in's
//   own product, i.e. the landing only exists after the acceptance gate passed. The parse and the
//   git window are NOT re-derived here: `readGitExtract()` from execution-throughput-profile.ts
//   (AC-957, the ONE definition) supplies `LandedCommit{sha,iso,subject,taskId}`.
//   `acceptedLandedTasksPerHour = distinctIds / windowHours`; both numerator and denominator are
//   written into the artifact.
// * baseline arm = FROZEN. `docs/analysis/execution-throughput-profile-72h.json` (quay entry, over the
//   window recorded in BASELINE_WINDOW). It is never
//   re-derived into the arm: it is read verbatim, and a CONTROL re-computes the same window from git
//   and demands byte-for-byte agreement (same id count, same tasks/h). A mismatch is
//   `evaluated:false` + `reason:"baseline-not-reproduced"` — the baseline is never silently swapped.
// * candidate arm = [max(change anchor, baseline window end), read time). The anchor is MECHANICALLY
//   derived, never hand-picked: the committer time of the first done-flip commit on the target
//   branch whose own `tasks/<id>.md` frontmatter carries `goal_ac: AC-9[5-6][0-9]` (the goal's own
//   AC family). Clamping the start to the baseline's END makes the two half-open windows EXCLUSIVE
//   (AC-970): a comparison is never drawn from a period the frozen baseline already covers. The
//   clamp is a fixed rule, applied before any number is read. The read time is the run's `now`; both
//   window endpoints, the raw anchor, and `changeAnchorPrecedesBaseline` are recorded verbatim — the
//   clamp makes the arms disjoint, it does NOT make the window "post-change" evidence when the
//   anchor precedes the baseline. `landedTasks >= 10` is ONLY a sample-size floor — a short window
//   is reported as such, never extended until it "has enough" (that would let the window be chosen
//   by its result).
// * bootstrap = deterministic seeded bootstrap of the hourly rate DIFFERENCE (see
//   `bootstrapRateDifference`): two arms, each replicate draws `n* ~ Poisson(n_observed)` landings
//   uniformly with replacement from that arm's landed set, statistic = rate*_cand − rate*_base.
//   The seed is recorded; the same input + seed reproduces the same ciLow. `Math.random` is
//   never used (gate-script-base's `seededRng` is the ONE PRNG).
// * complexity = changed-lines / Touches-count / test-tier buckets, read from the landing merge's
//   develop-side numstat and the landed task file's `## Touches`, with the SAME bucket boundaries
//   and `MIN_BUCKET_N` floor as the profile. The baseline buckets are taken verbatim from the frozen
//   artifact; a bucket with n < 5 is `insufficientSample:true` and carries no statistics, and nothing
//   is extrapolated across buckets. This instrument does NOT read the worker carriers, so the
//   worker-ms / retry statistics of a candidate bucket are `null` (NOT 0) — see `statsNotRead`.
// * complexity.matched = the COVERAGE DECLARATION AC-975 reads before it can recompute anything:
//   per axis, per arm, `bucketed` (the sum of that axis' bucket `n`) + `unbucketed` (landings that
//   axis could not place in a bucket) must equal the arm's `landedTasks`. The per-stratum rates and
//   the baseline-n-weighted ratio are NOT duplicated here (they are derived quantities that could
//   drift silently); AC-975 recomputes them from `complexity.<arm>.buckets` + each arm's
//   `windowHours`. `ratioByAxis` IS emitted, but only as a value the criterion reconciles against its
//   own recomputation — a drifted claim reds the criterion instead of passing quietly.
// * producerBinding = AC-977's source identity, READ at every build from `<root>/plugin/scripts/
//   throughput-ab.ts` by `git hash-object` (never a constant). `producerSha` is a 40-hex blob id when
//   bound; when the identity cannot be read the block STILL EXISTS with `producerSha:null` +
//   `reason:"producer-identity-unavailable"`. ⛔ No omitted block and no fabricated sha: omission is
//   indistinguishable from a carrier written by an older producer, which is the state AC-977 rejects.
//   Orthogonal to `evaluated` — an unknown author does not invalidate the two arms' readings.
// * effectiveCapacity = AC-983's capacity half: per arm `slotHours` / `poolWidthP50` / `cpuPsiAvg10`
//   plus `slotHoursRatio`, the two axis judgements and an explicit `comparable|not-comparable` verdict.
//   A RATE is only comparable when the two windows ran with comparable capacity, and nothing else in
//   this carrier said so. Its 口径 (round carrier, config-sourced pool width, derived live-gap
//   threshold, PSI sampling frame, and the two verdict axes) is stated once at the `AC-983` constants
//   block below and republished in `effectiveCapacity.method`. Like `producerBinding`, it is
//   ORTHOGONAL to `evaluated` — a capacity reading that cannot be taken has its own named reason and
//   must not flip the headline metric's state.
//
// ── 读不懂的输入 (硬规则 3b) ──────────────────────────────────────────────────────────────────────
// A missing artifact, a corrupt artifact, an artifact whose declared window is not the frozen one,
// a baseline that does not reproduce, a git extract that is not evaluated, an absent change anchor,
// and an empty/too-small candidate sample ALL answer `evaluated:false` with a NAMED reason token and
// never render a 0 or a missing field as a "healthy success" shape. In particular an empty candidate
// sample carries `acceptedLandedTasksPerHour:null` (not 0) and a too-small one carries the REAL
// `landedTasks` count with `reason:"candidate-sample-too-small"`.
//
// ENTRY POINT (run from the MAIN CHECKOUT — ⛔ `--out` is explicit, a default cwd would write the
// worktree's copy and the goal-driver would read a stale file)
//   node --experimental-strip-types plugin/scripts/throughput-ab.ts \
//     --root /data/home/yale/work/quay --out /data/home/yale/work/quay/.quay/throughput-ab.json
// Flags: --out <file> (REQUIRED) · --root <dir> (default cwd) · --carriers-root <dir> (default:
//        --root — the workspace whose .quay/ capacity carriers are read; set it when building from a
//        task worktree) · --baseline-artifact <file> (default
//        <root>/docs/analysis/execution-throughput-profile-72h.json) · --now <ISO> (default: the
//        read time) · --seed <number> · --iterations <number> (default 10000) · --json ·
//        --no-write · --force · --help
// ⛔ WRITE GUARD (task gap-meta-throughput-ab-refresh): write mode NEVER replaces an EXISTING
// carrier that is `evaluated:true` with a document that is not, and never overwrites bytes it could
// not parse — the refusal is named and the carrier's bytes stay byte-identical. `--force` is the
// explicit human override. This is the SAME judgement the refresh routine applies before its atomic
// rename (`throughput-ab-refresh-routine.ts:637`), so the documented entry point can no longer do
// what the routine refuses. `--no-write` and fully-evaluated writes are unchanged.
// Exit: 0 when an artifact is produced (not-evaluated faces live IN the artifact — the same contract
// as the profile), 1 when the artifact cannot be written OR the write guard refuses, 2 on a usage
// error.

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
// ONE 口径 for the landed set + ONE hash + ONE point-percentile convention. ⛔ nothing re-derived.
import {
  readGitExtract,
  sha256Hex,
  isoOf,
  parseTimeMs,
  SOURCE_SPECS,
  CHANGED_LINE_BUCKETS,
  TOUCHES_BUCKETS,
  TEST_TIERS,
  MIN_BUCKET_N,
  countsTowardChangedLines,
  testTierOf,
  type GitExtract,
  type SourceSpec,
} from "./execution-throughput-profile.ts";
import { quantile } from "./dist-stats.ts";
import { extractTouchesSection, parseTouchEntries } from "./touches-parser.ts";
// The ONE "is this a finite number?" pair (kernel leaf, finding `number-narrower-fifteen-sites`): the
// null-form (`numOf`, the field reader) and the boolean predicate (`num`, this file's verdict arm).
// ⛔ The bodies exist once, in the leaf — the local names are reading labels only.
import { finiteNumberOrNull as numOf, isFiniteNumber as num } from "../../packages/quay/src/kernel/finite-number.ts";
// The ONE "plain record, else null" narrowing (kernel leaf, finding `asrecord-pair`, routine
// `semantic-dedup-scan`).
import { recordOrNull } from "../../packages/quay/src/kernel/plain-record.ts";
import { isDirectEntry, seededRng, parseArgs, readFrontmatter, type CliSpec } from "./gate-script-base.ts";
// AC-1100: the draft GOAL record's OWN back-link field spelling is imported, not re-typed — the same
// field `derivePendingAdjudication` ② reads, so "which draft GOAL is deciding this goal" has ONE
// spelling in the tree and the two readers cannot drift apart.
import { GOAL_RECORD_SUBJECT_GOAL_FIELD } from "./meta-goal-outcome-disposition.ts";
// AC-983: the ONE PSI window aggregation (`samplesInWindow` / `windowMeanStall` — psi-window-join.ts is
// its single declaration, imported by psi-failure-correlation-check.ts for the same reason). ⛔ This
// module must not carry a second window-join implementation.
import { samplesInWindow, windowMeanStall, type PsiSample } from "./psi-window-join.ts";
// AC-983: the pool width comes from the driver-config SINGLE SOURCE (`drivers.yml` → driverCap), and the
// CPU-pressure bands come from the production capacity decision itself (cap-from-gate.ts). ⛔ Neither is
// re-declared here: a local copy would be a second home free to drift from what dispatch actually uses.
import { driverCap, loadDriverConfig } from "./driver-config.ts";
import { computeDesiredBand, type BandName } from "./cap-from-gate.ts";
// AC-983: the round carrier's retained history is read through carrier-retention's OWN reader
// (`readAllRecords`: segment order + `segments.json` + gunzip). ⛔ A second segment-iteration /
// gunzip implementation here would be a second home free to disagree with what retention writes.
import { readAllRecords } from "./carrier-retention.ts";
import { readGitObjectsAt } from "./git-object-batch.ts";
// AC-983: carriers are gitignored runtime state — a task worktree does not have them. The SAME
// resolution convention every carrier reader in the tree uses (`--root` → QUAY_MAIN_CHECKOUT → repoRoot).
import { resolveCarrierRoot } from "./perfile-failure-rate.ts";
// AC-987: whether an ACHIEVED goal AC is refuted by this carrier's guardrail block is a MEASUREMENT —
// the producer RUNS that AC's own criterion. ⛔ Not a second runner and ⛔ not a second verdict
// mapping: the goal store's I5 sweep (`checkAchievedFailing`), `quay goal gate` and this path all
// execute through `runAcceptance` and read the same three-valued `verdictFromAcceptance`. The
// capability refusal + the re-entrancy guard are the same pair the goal store's unattended sweep
// applies (`criterion-capability.ts` / `GOAL_ACCEPTANCE_ACTIVE_ENV`), imported rather than re-spelled.
import { runAcceptance, verdictFromAcceptance } from "../../packages/quay/src/core/acceptance-runner.ts";
import {
  capabilityRefusalAt,
  capabilityRefusalReason,
} from "../../packages/quay/src/core/criterion-capability.ts";
import { resolveAcceptanceTimeout, timeoutKnobHint } from "../../packages/quay/src/domain/gate-run-options.ts";
import { GOAL_ACCEPTANCE_ACTIVE_ENV } from "../../packages/quay/src/core/goal-store-checks.ts";
// The ONE YAML frontmatter parser (⛔ hand-rolled): a goal AC's `criterion` is a folded multi-line
// scalar, which the line-oriented `readFrontmatter` above cannot represent (it truncates at the first
// colon) — the SCALAR facts keep using that reader, the criterion uses the shared parser.
import { parseFrontmatter as parseYamlFrontmatter } from "../../packages/quay/src/core/frontmatter-store-base.ts";

// ── constants ─────────────────────────────────────────────────────────────────────────────────────

export const SCHEMA = "quay.goal918-throughput-ab";
export const SCHEMA_VERSION = 1;
/** The FROZEN baseline window — a property of the artifact, recorded here so a reader can check the
 *  control without opening git. ⛔ Never widened to make the candidate look better. */
export const BASELINE_WINDOW = {
  startIso: "2026-12-09T17:00:00.000Z",
  endIso: "2026-12-12T17:00:00.000Z",
  hours: 72,
} as const;
export const BASELINE_ARTIFACT_REL = "docs/analysis/execution-throughput-profile-72h.json";
export const BASELINE_PROJECT_ID = "quay";
/** AC-977: the ONE source path whose blob identity a carrier binds. It is BOTH the path this script
 *  is launched from (`producer` above, `producerCommand` below) and the path AC-977's criterion runs
 *  `git hash-object` against in the carrier's own `root`, so the binding and its check name one file. */
export const PRODUCER_REL = "plugin/scripts/throughput-ab.ts";
/** AC-968's sample floor: below this the arm is reported, not filled. */
export const MIN_CANDIDATE_LANDED = 10;
/** The ONE declaration of the complexity boundaries: `method.complexity.boundaries` (what AC-975
 *  reads) and the matched-coverage builder both take it from here, so the two cannot drift apart. */
export const COMPLEXITY_BOUNDARIES: Record<string, string[]> = {
  changedLines: CHANGED_LINE_BUCKETS.map((b) => b.id),
  touches: TOUCHES_BUCKETS.map((b) => b.id),
  testTier: [...TEST_TIERS],
};
/** Deterministic by construction; the value is recorded in the artifact and re-used by replays. */
export const DEFAULT_SEED = 91820261211;
export const DEFAULT_ITERATIONS = 10000;
/** GOAL-918's exit condition is a >= +10% improvement (AC-968's hard gate is only ciLow > 0). */
export const GOAL918_EXIT_THRESHOLD = 0.1;
/** The goal this carrier concludes on (AC-981). ONE spelling: the carrier's `goal` field, the
 *  `goalOutcome` block and its `method` rule all read it from here. */
export const GOAL_ID = "GOAL-918";
/** The anchor predicate: the goal's own AC family, read from the landed task file's FRONTMATTER. */
export const GOAL_AC_RE = /^goal_ac:\s*AC-9[5-6][0-9]\b/m;
/** Numeric agreement tolerance for the frozen-baseline control (integers are compared exactly). */
export const BASELINE_RATE_TOLERANCE = 1e-9;
/** The ARTIFACT's published numeric precision: `ratio()` in execution-throughput-profile.ts rounds a
 *  rate to 1e-6 before writing it. The control therefore compares LIKE WITH LIKE — the rate it
 *  recomputes from git is quantized to the artifact's own precision before the tolerance is applied.
 *  ⛔ Without this the control is a structurally-always-false check for every window whose rate is
 *  not exactly representable at 6 dp (the previous 36/72 = 0.5 was, which is the only reason the
 *  comparison ever passed), i.e. a control that can only ever say "not reproduced" — the mirror of a
 *  check that always passes (hard rule 4c). The count itself is still compared EXACTLY. */
export const BASELINE_RATE_DECIMALS = 6;

// ── AC-983 · effective capacity (per-arm slot-hours / pool width / CPU PSI) ─────────────────────
//
// WHY: the headline metric is a rate, but the RATE is only comparable when the two arms ran with
// comparable capacity. Nothing in this carrier said how many worker slots each window ran with, so a
// landed-tasks/h difference could not be separated from a capacity difference (AC-983's origin).
//
// 口径 (fixed BEFORE any number is read — hard rule 4c):
// * capacity round carrier = `.quay/outer-round.jsonl`, the resident driver's UNCONDITIONAL per-round
//   record (`outer-driver.ts` writes one per round, ~52 s here). Its timestamp series is the ONLY
//   per-round witness that reaches the frozen baseline window (`.quay/worker-round.jsonl` starts
//   2026-12-11T19:41Z, i.e. inside it), so availability is read from this one carrier and the choice
//   is recorded in `method`.
// * pool width = `driverCap(carriersRoot, "worker")` — `plugin/scripts/drivers.yml` via driver-config, the
//   SINGLE source the dispatcher itself reads. ⛔ The `occupancy.cap` fact inside outer-round is NOT
//   used: `occupancyRoutine` computes it by invoking slot-refill with a HARDCODED `--cap 5`, so that
//   field is a constant wearing a reading's shape (hard rule 4) — it could never take the value 3.
// * live segment = a gap between consecutive rounds ≤ `median gap × MAX_MISSED_ROUNDS`. The threshold is
//   DERIVED from the carrier's own cadence (median is robust to an outage) — ⛔ not a host-dependent
//   literal (hard rule 4 推论二). Both arms share the ONE threshold so they stay comparable.
// * slotHours = Σ poolWidth × liveSegmentHours — the available slot-hours, integrated only over time the
//   driver was in fact ticking. A gap longer than the threshold contributes NOTHING (the loop was down
//   ⇒ 0 available slots), and is reported as `downtimeHours`.
// * coveredHours = window hours the carrier can WITNESS (window minus the head/tail it does not reach);
//   `uncoveredHours` is reported separately and is NEVER turned into lost capacity — a carrier that
//   starts late is a measurement gap, not a driver outage (hard rule 3b). `capacityPerHour` is
//   slotHours / coveredHours, so a late-starting carrier cannot masquerade as a starved arm.
// * cpuPsiAvg10 = mean of the suite-load sampler's `cpu_stall` (= `/proc/pressure/cpu` `some avg10` %)
//   over the arm's window. The sampling frame is DECLARED: the sampler only runs while a full suite is
//   active, so this is a mean over the loaded periods, ⛔ not a whole-window mean; `psiSampledHours` and
//   `psiWindowCoverage` are published so the bias is visible.
// * verdict = comparable | not-comparable, on TWO axes, each judged by an EXISTING authority rather
//   than a new threshold:
//     - slot parity: |capacityPerHourRatio − 1| ≤ GOAL918_EXIT_THRESHOLD (the goal's own significance
//       bar: a capacity difference smaller than the effect the goal calls real cannot manufacture it);
//     - psi parity: both arms land in the SAME production capacity band (`computeDesiredBand` from
//       cap-from-gate.ts — the function the resource gate itself uses to shrink capacity). A band
//       difference means the dispatcher's own policy would have treated the two windows differently.
//   `not-comparable` is a real answer, not a failure: AC-983 then forbids attributing a throughput
//   difference to the change, which is exactly what "confounded" means.
export const CAPACITY_CARRIER_REL = ".quay/outer-round.jsonl";
/** The suite-load sampler's file prefix (`<state-dir>/suite-load-<runId>.jsonl`, 1 Hz while a suite runs). */
export const PSI_CARRIER_PREFIX = "suite-load-";
export const PSI_CARRIER_SUFFIX = ".jsonl";
/** A gap of more than this many MEDIAN round gaps is not a live round: the driver was down. */
export const MAX_MISSED_ROUNDS = 10;
/** Below this share of the arm window, the carrier cannot characterize the arm ⇒ not-evaluated. */
export const MIN_CAPACITY_COVERAGE_RATIO = 0.5;
/** Below this many 1 Hz PSI readings in an arm, its mean is a point, not a reading ⇒ not-evaluated. */
export const MIN_PSI_SAMPLES = 60;
/** The three values `verdict` can take. `null` (not evaluated) is deliberately NOT one of them. */
export const CAPACITY_VERDICTS = ["comparable", "not-comparable"] as const;
export type CapacityVerdict = (typeof CAPACITY_VERDICTS)[number];

/** AC-983's own named reasons — kept OUT of `REASON` because they are orthogonal to the carrier's
 *  top-level `evaluated` (like `producerBinding.reason`): a capacity reading that could not be taken
 *  must not flip the headline metric's evaluated state. */
export const CAPACITY_REASON = {
  roundCarrierMissing: "capacity-carrier-missing",
  roundCarrierUnreadable: "capacity-carrier-unreadable",
  roundCarrierNotCovering: "capacity-carrier-not-covering-window",
  noRoundSamples: "capacity-no-round-samples",
  poolWidthUnreadable: "capacity-pool-width-unreadable",
  psiSeriesMissing: "capacity-psi-series-missing",
  psiSamplesInsufficient: "capacity-psi-samples-insufficient",
  slotHoursNotPositive: "capacity-slot-hours-not-positive",
} as const;
export type CapacityReasonToken = (typeof CAPACITY_REASON)[keyof typeof CAPACITY_REASON];

/** AC-983's attribution-gate tokens — the names `effectiveCapacity.attribution.reason` must START with,
 *  so "the effect was withheld because the arms are confounded" is a different string from "the effect
 *  was published because there was no capacity reading to judge" (硬规则 3b: the two `withheld:false`
 *  states share a boolean, so the reason token is what keeps them distinguishable). */
export const CAPACITY_ATTRIBUTION_REASON = {
  /** the arms are comparable ⇒ the effect keys are published as the change's effect. */
  comparable: "capacity-comparable",
  /** the arms are NOT comparable ⇒ the effect keys are ABSENT from this carrier, the raw reading kept. */
  confounded: "capacity-not-comparable",
  /** no comparability verdict exists ⇒ the effect keys are published, and the criterion refuses upstream. */
  notEvaluated: "capacity-not-evaluated",
} as const;

/** Quantize a rate to the artifact's published precision. */
export function quantizeArtifactRate(value: number): number {
  const f = 10 ** BASELINE_RATE_DECIMALS;
  return Math.round(value * f) / f;
}

const HOUR_MS = 60 * 60 * 1000;

/** Named reason tokens — one enum so "could not read" never shares a shape with "read fine". */
export const REASON = {
  artifactMissing: "baseline-artifact-missing",
  artifactCorrupt: "baseline-artifact-corrupt",
  artifactProjectMissing: "baseline-artifact-project-missing",
  artifactWindowMismatch: "baseline-artifact-window-mismatch",
  artifactInvalid: "baseline-artifact-invalid",
  baselineNotReproduced: "baseline-not-reproduced",
  gitExtractNotEvaluated: "git-extract-not-evaluated",
  anchorNotFound: "change-anchor-not-found",
  candidateWindowEmpty: "candidate-window-empty",
  candidateSampleEmpty: "candidate-sample-empty",
  candidateSampleTooSmall: "candidate-sample-too-small",
  bootstrapNotEvaluable: "bootstrap-not-evaluable",
  // ── guardrails (AC-973): "could not measure" never shares a shape with "measured" ──
  guardrailCarrierMissing: "guardrail-carrier-missing",
  guardrailCarrierUnreadable: "guardrail-carrier-unreadable",
  guardrailCarrierNotCoveringWindow: "guardrail-carrier-not-covering-window",
  guardrailWindowUnbound: "guardrail-window-unbound",
  guardrailNoLandedTasks: "guardrail-no-landed-tasks",
  guardrailNoWorkerRounds: "guardrail-no-worker-rounds",
  guardrailBaselineControlUnavailable: "guardrail-baseline-control-unavailable",
  guardrailBaselineNotReproduced: "guardrail-baseline-not-reproduced",
  guardrailCandidateSampleTooSmall: "guardrail-candidate-sample-too-small",
  // ── experiment dispositions (AC-976): "no evidence" never shares a shape with "evaluated" ──
  experimentsTaskStoreUnreadable: "experiment-task-store-unreadable",
  experimentsSpecSetMismatch: "experiment-spec-set-mismatch",
  experimentsNotEvaluated: "experiment-dispositions-not-evaluated",
  // ── experiment arm-sign reconciliation (AC-984): an adopted entry that outlived a sign flip in the
  //    carrier's own two arms is its OWN named not-evaluated state, never a silent maintain ──
  adoptedSignFlipVsTwoArms: "adopted-sign-flip-vs-two-arms",
  adoptedNonNumericEvidence: "accepted-with-non-numeric-evidence",
  // ── producer identity (AC-977): "this carrier's producer is unknown" is its OWN named state ──
  producerIdentityUnavailable: "producer-identity-unavailable",
  // ── goal-level outcome (AC-981): "the AC set could not be read" and "the main metric is not
  //    readable" are each their OWN named state — never a verdict derived from a missing input ──
  goalAcSetUnreadable: "goal-ac-set-unreadable",
  goalOutcomeMainMetricNotEvaluated: "goal-outcome-main-metric-not-evaluated",
} as const;
export type ReasonToken = (typeof REASON)[keyof typeof REASON];

const USAGE =
  "usage: throughput-ab.ts --out <file> [--root <dir>] [--carriers-root <dir>] [--baseline-artifact <file>] [--now <ISO>] " +
  "[--seed <number>] [--iterations <number>] [--json] [--no-write] [--force] [--help]";

// ── arm readings ─────────────────────────────────────────────────────────────────────────────────

/** One arm's accepted-landed reading. `acceptedLandedTasksPerHour` is `null` (never 0) when the
 *  sample is EMPTY: 0/h is a measurement, "nothing in the window" is not one. */
export interface ArmReading {
  windowStart: string;
  windowEnd: string;
  windowHours: number;
  landedTasks: number;
  landedCommits: number;
  acceptedLandedTasksPerHour: number | null;
  taskIds: string[];
  /** First done-flip time per distinct id — the landed set the bootstrap resamples. */
  timesMs: number[];
}

/** One arm's reading from the profile's landed set: filter a half-open [start, end) window, collapse
 *  to DISTINCT task ids (first flip wins), and derive the hourly rate. An EMPTY sample answers
 *  `acceptedLandedTasksPerHour: null` — never 0 (a 0/h rate is a measurement, an empty window is
 *  not one). Exported as the unit seam for that rule. */
export function readArmWindow(landed: GitExtract["landed"], startMs: number, endMs: number): ArmReading {
  const firstTime = new Map<string, number>();
  let commits = 0;
  for (const l of landed) {
    const t = Date.parse(l.iso);
    if (!Number.isFinite(t) || t < startMs || t >= endMs) continue;
    commits += 1;
    if (!firstTime.has(l.taskId) || t < firstTime.get(l.taskId)!) firstTime.set(l.taskId, t);
  }
  const taskIds = [...firstTime.keys()].sort();
  const timesMs = taskIds.map((id) => firstTime.get(id)!);
  const windowHours = (endMs - startMs) / HOUR_MS;
  const landedTasks = taskIds.length;
  const rate = landedTasks > 0 && windowHours > 0 ? landedTasks / windowHours : null;
  return {
    windowStart: isoOf(startMs),
    windowEnd: isoOf(endMs),
    windowHours,
    landedTasks,
    landedCommits: commits,
    acceptedLandedTasksPerHour: rate,
    taskIds,
    timesMs,
  };
}

// ── the baseline artifact (frozen arm) + its control ─────────────────────────────────────────────

export interface BaselineReading {
  arm: "frozen";
  evaluated: boolean;
  reason: ReasonToken | null;
  detail: string | null;
  artifactPath: string;
  artifactSha256: string | null;
  artifactGeneratedAt: string | null;
  artifactWindow: { start: string; end: string; hours: number } | null;
  artifactAcceptedLandedTasks: number | null;
  artifactTasksPerHour: number | null;
  /** The control: a fresh git reading of the SAME frozen window, demanded to equal the artifact. */
  control: {
    evaluated: boolean;
    reproduced: boolean | null;
    tolerance: number;
    /** The precision the artifact publishes (`BASELINE_RATE_DECIMALS`); the recomputed rate is
     *  quantized to it before `tolerance` is applied, so the two sides are like-for-like. */
    quantizedDecimals: number;
    recomputedAcceptedLandedTasks: number | null;
    recomputedTasksPerHour: number | null;
    recomputedTasksPerHourQuantized: number | null;
    reason: ReasonToken | null;
    detail: string | null;
  } | null;
  // AC-968 reads these two at the ARM level:
  acceptedLandedTasksPerHour: number | null;
  windowStart: string;
  windowEnd: string;
  windowHours: number;
  landedTasks: number | null;
}

function deadBaseline(
  artifactPath: string,
  reason: ReasonToken,
  detail: string,
  extra: Partial<BaselineReading> = {},
): BaselineReading {
  return {
    arm: "frozen",
    evaluated: false,
    reason,
    detail,
    artifactPath,
    artifactSha256: null,
    artifactGeneratedAt: null,
    artifactWindow: null,
    artifactAcceptedLandedTasks: null,
    artifactTasksPerHour: null,
    control: null,
    acceptedLandedTasksPerHour: null,
    windowStart: BASELINE_WINDOW.startIso,
    windowEnd: BASELINE_WINDOW.endIso,
    windowHours: BASELINE_WINDOW.hours,
    landedTasks: null,
    ...extra,
  };
}

/** Read the frozen artifact and run the reproduction control against the same window in git.
 *  Every unreadable input is a NAMED refusal, never a 0/absent "success" shape. */
export function readBaselineArm(
  artifactPath: string,
  fullHistory: GitExtract,
  controlWindow: { startMs: number; endMs: number } = {
    startMs: Date.parse(BASELINE_WINDOW.startIso),
    endMs: Date.parse(BASELINE_WINDOW.endIso),
  },
): BaselineReading {
  let raw: string;
  try {
    raw = fs.readFileSync(artifactPath, "utf8");
  } catch (e) {
    return deadBaseline(artifactPath, REASON.artifactMissing, `cannot read ${artifactPath}: ${(e as Error).message}`);
  }
  const artifactSha256 = sha256Hex(raw);
  let doc: any;
  try {
    doc = JSON.parse(raw);
  } catch (e) {
    return deadBaseline(
      artifactPath,
      REASON.artifactCorrupt,
      `not JSON: ${(e as Error).message}`,
      { artifactSha256 },
    );
  }
  const projects = Array.isArray(doc?.projects) ? doc.projects : [];
  const project = projects.find((p: any) => p && p.id === BASELINE_PROJECT_ID);
  if (!project) {
    return deadBaseline(
      artifactPath,
      REASON.artifactProjectMissing,
      `no project id="${BASELINE_PROJECT_ID}" (ids: ${JSON.stringify(projects.map((p: any) => p?.id))})`,
      { artifactSha256, artifactGeneratedAt: typeof doc?.generatedAt === "string" ? doc.generatedAt : null },
    );
  }
  const win = doc?.window;
  const artifactWindow =
    win && typeof win.start === "string" && typeof win.end === "string"
      ? { start: win.start, end: win.end, hours: Number(win.hours) }
      : null;
  const landed = project.landed;
  const accepted = landed?.acceptedTasks;
  const rate = landed?.tasksPerHour;
  const windowOk =
    artifactWindow !== null &&
    Date.parse(artifactWindow.start) === Date.parse(BASELINE_WINDOW.startIso) &&
    Date.parse(artifactWindow.end) === Date.parse(BASELINE_WINDOW.endIso) &&
    artifactWindow.hours === BASELINE_WINDOW.hours;
  if (!windowOk) {
    return deadBaseline(
      artifactPath,
      REASON.artifactWindowMismatch,
      `artifact window ${JSON.stringify(artifactWindow)} != frozen ${JSON.stringify(BASELINE_WINDOW)}`,
      { artifactSha256, artifactGeneratedAt: typeof doc?.generatedAt === "string" ? doc.generatedAt : null },
    );
  }
  if (!Number.isInteger(accepted) || accepted < 0 || typeof rate !== "number" || !Number.isFinite(rate)) {
    return deadBaseline(
      artifactPath,
      REASON.artifactInvalid,
      `quay.landed must carry an integer acceptedTasks and a finite tasksPerHour, got ${JSON.stringify(landed)}`,
      {
        artifactSha256,
        artifactGeneratedAt: typeof doc?.generatedAt === "string" ? doc.generatedAt : null,
        artifactWindow,
      },
    );
  }

  // ── the control: recompute the SAME window from git through the ONE landed-set口径 ──
  const recomputed = readArmWindow(fullHistory.landed, controlWindow.startMs, controlWindow.endMs);
  const controlEvaluated = fullHistory.evaluated;
  const countEqual = controlEvaluated && recomputed.landedTasks === accepted;
  // Like with like: the artifact's rate is quantized to BASELINE_RATE_DECIMALS by its producer, so the
  // recomputed rate is quantized to the same precision before the (exact-integer) tolerance applies.
  const recomputedRateQuantized =
    recomputed.acceptedLandedTasksPerHour === null
      ? null
      : quantizeArtifactRate(recomputed.acceptedLandedTasksPerHour);
  const rateEqual =
    controlEvaluated &&
    recomputedRateQuantized !== null &&
    Math.abs(recomputedRateQuantized - rate) <= BASELINE_RATE_TOLERANCE;
  const reproduced = controlEvaluated ? countEqual && rateEqual : null;
  const controlReason: ReasonToken | null = !controlEvaluated
    ? REASON.gitExtractNotEvaluated
    : reproduced
      ? null
      : REASON.baselineNotReproduced;
  const controlDetail = controlEvaluated
    ? `recomputed ${recomputed.landedTasks} distinct / ${recomputed.windowHours}h = ` +
      `${recomputed.acceptedLandedTasksPerHour} tasks/h (${recomputedRateQuantized} at the artifact's ` +
      `${BASELINE_RATE_DECIMALS}dp precision); artifact ${accepted} / ${artifactWindow!.hours}h = ${rate}`
    : `git extract not evaluated: ${fullHistory.reason}`;

  const ok = reproduced === true;
  return {
    arm: "frozen",
    evaluated: ok,
    reason: ok ? null : controlReason,
    detail: ok ? null : controlDetail,
    artifactPath,
    artifactSha256,
    artifactGeneratedAt: typeof doc?.generatedAt === "string" ? doc.generatedAt : null,
    artifactWindow,
    artifactAcceptedLandedTasks: accepted,
    artifactTasksPerHour: rate,
    control: {
      evaluated: controlEvaluated,
      reproduced,
      tolerance: BASELINE_RATE_TOLERANCE,
      quantizedDecimals: BASELINE_RATE_DECIMALS,
      recomputedAcceptedLandedTasks: controlEvaluated ? recomputed.landedTasks : null,
      recomputedTasksPerHour: controlEvaluated ? recomputed.acceptedLandedTasksPerHour : null,
      recomputedTasksPerHourQuantized: controlEvaluated ? recomputedRateQuantized : null,
      reason: controlReason,
      detail: controlDetail,
    },
    // The arm IS the artifact's reading — verbatim, never the recomputation.
    acceptedLandedTasksPerHour: rate,
    windowStart: artifactWindow!.start,
    windowEnd: artifactWindow!.end,
    windowHours: artifactWindow!.hours,
    landedTasks: accepted,
  };
}

// ── the change anchor (mechanically derived, never hand-picked) ──────────────────────────────────

export interface ChangeAnchorReading {
  evaluated: boolean;
  reason: ReasonToken | null;
  detail: string | null;
  derivedBy: string;
  iso: string | null;
  sha: string | null;
  taskId: string | null;
  scannedDoneFlips: number;
  scannedTaskFiles: number;
}

/** The frontmatter block of a task file (between the first two `---` lines); `null` when absent.
 *  POSITION, not keyword (硬规则 2): a `goal_ac:` line quoted inside the proposal body is NOT a
 *  frontmatter declaration. */
export function frontmatterOf(content: string): string | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(content);
  return m ? m[1]! : null;
}

/** `git cat-file --batch` for N `<rev>:<path>` specs in ONE subprocess. A missing object answers
 *  `null` (a distinguishable "unreadable"), never an empty string ("read fine, empty file"). */
export function readObjectsAt(root: string, specs: string[]): (string | null)[] {
  return readGitObjectsAt(root, specs);
}

/** First done-flip commit (chronologically, on the target branch) whose OWN `tasks/<id>.md`
 *  frontmatter carries the goal's AC family. The done-flip PARSE is the profile's (`landed[]`);
 *  this function only orders it and reads the task file AT the flip commit. */
export function findChangeAnchor(root: string, fullHistory: GitExtract): ChangeAnchorReading {
  const derivedBy =
    "first done-flip commit on the target branch whose tasks/<id>.md frontmatter carries goal_ac: AC-9[5-6][0-9]";
  if (!fullHistory.evaluated) {
    return {
      evaluated: false,
      reason: REASON.gitExtractNotEvaluated,
      detail: `git extract not evaluated: ${fullHistory.reason}`,
      derivedBy,
      iso: null,
      sha: null,
      taskId: null,
      scannedDoneFlips: 0,
      scannedTaskFiles: 0,
    };
  }
  // landed[] is sorted ascending by committer time; first appearance of an id = its first flip.
  const firstFlip: { sha: string; iso: string; taskId: string }[] = [];
  const seen = new Set<string>();
  for (const l of fullHistory.landed) {
    if (seen.has(l.taskId)) continue;
    seen.add(l.taskId);
    firstFlip.push({ sha: l.sha, iso: l.iso, taskId: l.taskId });
  }
  const specs = firstFlip.map((f) => `${f.sha}:tasks/${f.taskId}.md`);
  const contents = readObjectsAt(root, specs);
  for (let i = 0; i < firstFlip.length; i++) {
    const body = contents[i];
    if (typeof body !== "string") continue;
    const fm = frontmatterOf(body);
    if (fm === null || !GOAL_AC_RE.test(fm)) continue;
    return {
      evaluated: true,
      reason: null,
      detail: null,
      derivedBy,
      iso: firstFlip[i]!.iso,
      sha: firstFlip[i]!.sha,
      taskId: firstFlip[i]!.taskId,
      scannedDoneFlips: fullHistory.landed.length,
      scannedTaskFiles: i + 1,
    };
  }
  return {
    evaluated: false,
    reason: REASON.anchorNotFound,
    detail: `scanned ${firstFlip.length} first-flip task files; none carries goal_ac: AC-9[5-6][0-9]`,
    derivedBy,
    iso: null,
    sha: null,
    taskId: null,
    scannedDoneFlips: fullHistory.landed.length,
    scannedTaskFiles: firstFlip.length,
  };
}

// ── bootstrap (deterministic; seeded; never Math.random) ─────────────────────────────────────────

export interface BootstrapResult {
  evaluated: boolean;
  reason: ReasonToken | null;
  detail: string | null;
  method: string;
  resample: string;
  assumption: string;
  iterations: number;
  seed: number;
  ciLow: number | null;
  ciHigh: number | null;
  pointEstimate: number | null;
}

/** Poisson draw from a seeded uniform stream (Knuth for modest λ; a normal approximation well above
 *  any rate this window can reach). Deterministic given the stream. */
export function poissonSample(rng: () => number, lambda: number): number {
  if (!(lambda > 0)) return 0;
  if (lambda > 500) {
    const u1 = Math.max(rng(), Number.EPSILON);
    const u2 = rng();
    const z = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    return Math.max(0, Math.floor(lambda + z * Math.sqrt(lambda) + 0.5));
  }
  const L = Math.exp(-lambda);
  let k = 0;
  let p = 1;
  do {
    k += 1;
    p *= rng();
  } while (p > L);
  return k - 1;
}

/** Are the two half-open windows disjoint? `true`/`false` is a READING of the two edges the
 *  artifact carries (`candidate.windowStart >= baseline.windowEnd`); an unparseable edge answers
 *  `null` ("could not compare"), never a boolean that would masquerade as an exclusivity claim
 *  (硬规则 3b). */
export function armsDisjoint(
  baseline: { windowEnd: string },
  candidate: { windowStart: string },
): boolean | null {
  const bEnd = Date.parse(baseline.windowEnd);
  const cStart = Date.parse(candidate.windowStart);
  if (!Number.isFinite(bEnd) || !Number.isFinite(cStart)) return null;
  return cStart >= bEnd;
}

/** The bootstrap's exclusivity claim, DERIVED from the two window edges (⛔ not a memory of the
 *  pre-clamp design — 硬规则 4: a sentence that is structurally always true is not a reading). */
export function bootstrapAssumption(
  baseline: { windowEnd: string },
  candidate: { windowStart: string },
): string {
  const head = "each arm's landing count is Poisson(n_observed); rate = count / that arm's window hours; ";
  const disjoint = armsDisjoint(baseline, candidate);
  if (disjoint === null) {
    return (
      head +
      `the window edges could not be compared (baseline.windowEnd=${JSON.stringify(baseline.windowEnd)}, ` +
      `candidate.windowStart=${JSON.stringify(candidate.windowStart)}), so no exclusivity claim is made`
    );
  }
  return (
    head +
    (disjoint
      ? `the two windows are disjoint (candidate starts ${candidate.windowStart} at/after baseline end ` +
        `${baseline.windowEnd}), so the interval is exclusive-arm evidence`
      : `the candidate window starts ${candidate.windowStart} before the baseline window ends ` +
        `${baseline.windowEnd}, so the interval is a comparison against a fixed historical baseline ` +
        `rather than exclusive-arm evidence`)
  );
}

/** A refused bootstrap: the interval is only meaningful when BOTH arms are evaluated (a candidate
 *  below the sample floor and a baseline that failed its control are unreadable comparisons, not
 *  weak ones). Everything that would carry a number is `null`, never 0. `assumption` is the
 *  boundary-derived reading when the caller has one; the default names the missing comparison. */
export function bootstrapRefusal(
  detail: string,
  opts: { iterations: number; seed: number },
  assumption?: string,
): BootstrapResult {
  return {
    evaluated: false,
    reason: REASON.bootstrapNotEvaluable,
    detail,
    method: "seeded-poisson-count-bootstrap-difference-of-rates",
    resample: "uniform-with-replacement-from-each-arms-landed-set",
    assumption:
      assumption ??
      "each arm's landing count is Poisson(n_observed); rate = count / that arm's window hours; " +
        "the interval is not computed, so no exclusivity claim is made",
    iterations: opts.iterations,
    seed: opts.seed,
    ciLow: null,
    ciHigh: null,
    pointEstimate: null,
  };
}

/** Seeded bootstrap of `rate_candidate − rate_baseline`. Each replicate:
 *    n*_arm ~ Poisson(n_observed)   (the count is the estimator's unit)
 *    then n*_arm landings are drawn uniformly WITH REPLACEMENT from that arm's landed set
 *    rate*_arm = n*_arm / windowHours_arm;  statistic = rate*_cand − rate*_base.
 *  ciLow/ciHigh are the 2.5% / 97.5% quantiles of the replicate differences. The resampling unit is
 *  the LANDED SET (as AC/Plan require); the item identities are drawn for that resample but the
 *  rate they produce is the count/hours — this is stated in `resample`/`assumption` rather than
 *  implied. Same input + seed ⇒ same ciLow (deterministic stream, fixed iteration order). */
export function bootstrapRateDifference(
  baseline: ArmReading,
  candidate: ArmReading,
  opts: { iterations: number; seed: number },
): BootstrapResult {
  const method = "seeded-poisson-count-bootstrap-difference-of-rates";
  const resample = "uniform-with-replacement-from-each-arms-landed-set";
  const assumption = bootstrapAssumption(baseline, candidate);
  const baseRate = baseline.acceptedLandedTasksPerHour;
  const candRate = candidate.acceptedLandedTasksPerHour;
  const pointEstimate = baseRate !== null && candRate !== null ? candRate - baseRate : null;
  if (baseRate === null || candRate === null || baseline.landedTasks <= 0 || candidate.landedTasks <= 0) {
    return {
      evaluated: false,
      reason: REASON.bootstrapNotEvaluable,
      detail: `baseline.landedTasks=${baseline.landedTasks} candidate.landedTasks=${candidate.landedTasks} ` +
        `baselineRate=${JSON.stringify(baseRate)} candidateRate=${JSON.stringify(candRate)}`,
      method,
      resample,
      assumption,
      iterations: opts.iterations,
      seed: opts.seed,
      ciLow: null,
      ciHigh: null,
      pointEstimate,
    };
  }
  const rng = seededRng(opts.seed);
  const diffs: number[] = [];
  for (let b = 0; b < opts.iterations; b++) {
    const nBase = poissonSample(rng, baseline.landedTasks);
    for (let i = 0; i < nBase; i++) rng(); // draw each landing from the landed set (identity unused)
    const nCand = poissonSample(rng, candidate.landedTasks);
    for (let i = 0; i < nCand; i++) rng();
    const baseStar = baseline.windowHours > 0 ? nBase / baseline.windowHours : null;
    const candStar = candidate.windowHours > 0 ? nCand / candidate.windowHours : null;
    if (baseStar === null || candStar === null) continue;
    diffs.push(candStar - baseStar);
  }
  if (diffs.length === 0) {
    return {
      evaluated: false,
      reason: REASON.bootstrapNotEvaluable,
      detail: "no replicate produced a rate difference",
      method,
      resample,
      assumption,
      iterations: opts.iterations,
      seed: opts.seed,
      ciLow: null,
      ciHigh: null,
      pointEstimate,
    };
  }
  return {
    evaluated: true,
    reason: null,
    detail: null,
    method,
    resample,
    assumption,
    iterations: opts.iterations,
    seed: opts.seed,
    ciLow: quantile(diffs, 0.025),
    ciHigh: quantile(diffs, 0.975),
    pointEstimate,
  };
}

// ── complexity (three axes, same boundaries as the profile) ──────────────────────────────────────

export interface CandidateComplexityRow {
  taskId: string;
  changedLines: number;
  touchesCount: number | null;
  testTier: "none" | "unit" | "e2e";
  workerMs: null;
  retries: null;
}
export interface ComplexityBucketRow {
  axis: "changedLines" | "touches" | "testTier";
  bucket: string;
  n: number;
  insufficientSample: boolean;
  reason: string | null;
  stats: { meanChangedLines: number | null } | null;
  denominator: string;
}
export interface CandidateComplexity {
  evaluated: boolean;
  reason: string | null;
  rows: CandidateComplexityRow[];
  buckets: ComplexityBucketRow[];
  nLanded: number;
  nWithMerge: number;
  nMissingMerge: number;
  nMissingTouches: number;
  /** This instrument reads the landing merge + the landed task file only; it does NOT read the
   *  worker carriers, so these statistics are `null` (NOT 0) — see the reason string. */
  statsNotRead: string[];
  reasonStatsNotRead: string;
}

function bucketizeCandidate(
  axis: ComplexityBucketRow["axis"],
  rows: { bucket: string; items: CandidateComplexityRow[] }[],
  denominator: string,
): ComplexityBucketRow[] {
  const out: ComplexityBucketRow[] = [];
  for (const { bucket, items } of rows) {
    const n = items.length;
    const comparable = n >= MIN_BUCKET_N;
    const changed = items.map((i) => i.changedLines);
    out.push({
      axis,
      bucket,
      n,
      insufficientSample: !comparable,
      reason: comparable
        ? null
        : `insufficient-sample: n=${n} < ${MIN_BUCKET_N}; no statistics are rendered and nothing is extrapolated from another bucket`,
      stats: comparable
        ? {
            meanChangedLines: changed.length
              ? Math.round((changed.reduce((a, b) => a + b, 0) / changed.length) * 1000) / 1000
              : null,
          }
        : null,
      denominator: comparable ? denominator : `n=${n} (below the ${MIN_BUCKET_N}-sample floor)`,
    });
  }
  return out;
}

/** Candidate-arm complexity from the SAME git extract the arm used (landing merge numstat + the
 *  landed task file's Touches) and the SAME bucket boundaries / sample floor as the profile. */
export function buildCandidateComplexity(git: GitExtract, taskIds: string[]): CandidateComplexity {
  const rows: CandidateComplexityRow[] = [];
  let mergesMissing = 0;
  let touchesMissing = 0;
  for (const id of taskIds) {
    const merge = git.merges[id];
    if (!merge) {
      mergesMissing += 1;
      continue;
    }
    let changedLines = 0;
    for (const [p, ins, del] of merge.numstat) {
      if (countsTowardChangedLines(p)) changedLines += ins + del;
    }
    const file = git.taskFiles[id];
    let touchesCount: number | null = null;
    if (typeof file === "string") {
      const sec = extractTouchesSection(file);
      if (sec.hasSection) touchesCount = parseTouchEntries(sec.section).length;
    }
    if (touchesCount === null) touchesMissing += 1;
    rows.push({
      taskId: id,
      changedLines,
      touchesCount,
      testTier: testTierOf(merge.numstat.map(([p]) => p)),
      workerMs: null,
      retries: null,
    });
  }
  const statsNotRead = ["workerMsP50", "workerMsP95", "retriesPerTaskP50", "retriesPerTaskP95"];
  const reasonStatsNotRead = "this instrument reads the landing merge + landed task file only; it does not read the worker carriers, so these statistics are null (never 0)";
  if (rows.length === 0) {
    return {
      evaluated: false,
      reason: git.evaluated
        ? `no landed task has a landing-merge diff (landed=${taskIds.length}, mergesMissing=${mergesMissing})`
        : `git-extract-not-evaluated: ${git.reason}`,
      rows,
      buckets: [],
      nLanded: taskIds.length,
      nWithMerge: 0,
      nMissingMerge: mergesMissing,
      nMissingTouches: touchesMissing,
      statsNotRead,
      reasonStatsNotRead,
    };
  }
  const byChanged = CHANGED_LINE_BUCKETS.map((b) => ({
    bucket: b.id,
    items: rows.filter((r) => r.changedLines >= b.lo && r.changedLines <= b.hi),
  }));
  const byTouches = TOUCHES_BUCKETS.map((b) => ({
    bucket: b.id,
    items: rows.filter((r) => r.touchesCount !== null && r.touchesCount >= b.lo && r.touchesCount <= b.hi),
  }));
  const byTier = TEST_TIERS.map((t) => ({ bucket: t, items: rows.filter((r) => r.testTier === t) }));
  return {
    evaluated: true,
    reason: null,
    rows,
    buckets: [
      ...bucketizeCandidate("changedLines", byChanged, "landed tasks in this changed-lines bucket (n)"),
      ...bucketizeCandidate("touches", byTouches, "landed tasks whose task file declares Touches in this bucket (n)"),
      ...bucketizeCandidate("testTier", byTier, "landed tasks whose landing diff has this test tier (n)"),
    ],
    nLanded: taskIds.length,
    nWithMerge: rows.length,
    nMissingMerge: mergesMissing,
    nMissingTouches: touchesMissing,
    statsNotRead,
    reasonStatsNotRead,
  };
}

// ── complexity matching coverage (AC-975) ───────────────────────────────────────────────────────
//
// AC-975's criterion refuses an UNMATCHED aggregate: the headline accepted-landed-tasks/h only counts
// as GOAL-918's main metric if the improvement also holds inside each complexity stratum. Before this
// block the carrier published the two arms' buckets but never declared how much of each arm's landed
// set the buckets actually cover — so a landing that no axis could bucket was silently dropped, and
// the criterion had nothing to reconcile against.
//
// WHAT IS DECLARED HERE (and what is deliberately NOT):
// * `coverage[axis][arm].bucketed` = the sum of that arm's bucket `n` on that axis — the SAME sum the
//   criterion recomputes from `complexity.<arm>.buckets`.
// * `coverage[axis][arm].unbucketed` = `landedTasks - bucketed`, always explicit (0 is a real 0: every
//   landing was placed).
// * `ratioByAxis[axis]` = the baseline-n-weighted stratum ratio, emitted ONLY so the criterion can
//   reconcile it against its own recomputation; ⛔ the per-stratum rates / per-stratum ratios are not
//   copied here, because a derived statistic that nothing recomputes is exactly the driftable copy
//   this carrier must not carry (single source = the buckets + windowHours).
//
// 硬规则 3b: every input that cannot be read (missing declared boundaries, an arm whose landed count
// or window is not a number, a bucket `n` that is not an integer, a bucket set that does not match the
// declared boundaries, a bucket sum that exceeds the arm's landed count) answers `evaluated:false`
// with a NAMED reason — never a `0`-shaped coverage declaration.

export const COMPLEXITY_AXES = ["changedLines", "touches", "testTier"] as const;
export type ComplexityAxis = (typeof COMPLEXITY_AXES)[number];

export interface ComplexityMatchedCoverageArm {
  /** Sum of this axis' bucket `n` in this arm — the value AC-975 recomputes. `null` when unreadable. */
  bucketed: number | null;
  /** `landedTasks - bucketed`: landings this axis could not place. `null` when unreadable. */
  unbucketed: number | null;
}
export interface ComplexityMatchedArmInput {
  /** The arm's own bucket rows (`complexity.<arm>.buckets`), verbatim — the SAME rows the criterion reads. */
  buckets: unknown[];
  landedTasks: number | null;
  windowHours: number | null;
  /** Only known for the candidate arm: did the instrument manage to bucket its landed set at all? */
  evaluated?: boolean;
  evaluatedReason?: string | null;
}
export interface ComplexityMatched {
  /** The coverage DECLARATION is complete and reconciled — NOT the matching verdict (AC-975 owns it). */
  evaluated: boolean;
  reason: string | null;
  reasons: string[];
  coverage: Record<ComplexityAxis, { baseline: ComplexityMatchedCoverageArm; candidate: ComplexityMatchedCoverageArm }>;
  /** Reconciliation target for AC-975 (declared order, evaluable strata only); `null` = not computable. */
  ratioByAxis: Record<ComplexityAxis, number | null>;
  note: string;
}

const MATCHED_NOTE =
  "evaluated=true means the coverage declaration is complete and reconciles against both arms' bucket n sums and landedTasks; " +
  "it is NOT the matching verdict. AC-975 recomputes the per-stratum rates (bucket n / that arm's windowHours) and the " +
  "baseline-n-weighted stratum ratio from complexity.<arm>.buckets, gated by method.complexity.floor; ratioByAxis is emitted " +
  "only so that recomputation can be reconciled (a drifted claim reds the criterion). The per-stratum rates are NOT copied here.";

export function buildComplexityMatched(input: {
  boundaries: Record<string, string[] | undefined>;
  floor: number;
  baseline: ComplexityMatchedArmInput;
  candidate: ComplexityMatchedArmInput;
}): ComplexityMatched {
  const reasons: string[] = [];
  const floor = input.floor;

  const declared = {} as Record<ComplexityAxis, string[]>;
  for (const axis of COMPLEXITY_AXES) {
    const b = input.boundaries?.[axis];
    if (!Array.isArray(b) || b.length === 0) {
      reasons.push(`method.complexity.boundaries.${axis} is missing or empty => the matched strata have no declared buckets`);
      declared[axis] = [];
    } else {
      declared[axis] = b.filter((x): x is string => typeof x === "string");
    }
  }

  const arms = ["baseline", "candidate"] as const;
  const counts = {
    baseline: {} as Record<ComplexityAxis, Map<string, number> | null>,
    candidate: {} as Record<ComplexityAxis, Map<string, number> | null>,
  };
  for (const armName of arms) {
    const arm = input[armName];
    if (arm.evaluated === false) {
      reasons.push(
        `${armName} complexity is not evaluated (${arm.evaluatedReason ?? "no reason recorded"}) => there is no ${armName} bucket set to match the other arm against`,
      );
    }
    if (!Number.isInteger(arm.landedTasks)) {
      reasons.push(
        `${armName}.landedTasks=${JSON.stringify(arm.landedTasks)} is not an integer => coverage cannot be reconciled (a missing value is not 0)`,
      );
    }
    if (!(typeof arm.windowHours === "number" && Number.isFinite(arm.windowHours) && arm.windowHours > 0)) {
      reasons.push(
        `${armName}.windowHours=${JSON.stringify(arm.windowHours)} is not a positive number => per-stratum rates would not be recomputable from this arm`,
      );
    }
    for (const axis of COMPLEXITY_AXES) {
      const rows = (Array.isArray(arm.buckets) ? arm.buckets : []).filter(
        (r): r is { axis: string; bucket: string; n: unknown } =>
          !!r && typeof r === "object" && (r as any).axis === axis && typeof (r as any).bucket === "string",
      );
      if (rows.length === 0) {
        counts[armName][axis] = new Map();
        reasons.push(`${armName} ${axis}: the carrier carries no bucket row on this axis => nothing to match on`);
        continue;
      }
      const m = new Map<string, number>();
      let blocked = false;
      for (const r of rows) {
        if (!Number.isInteger((r as any).n)) {
          reasons.push(`${armName} ${axis}/${r.bucket}: n=${JSON.stringify((r as any).n)} is not an integer => the bucket cannot be summed`);
          blocked = true;
          continue;
        }
        m.set(r.bucket, (r as any).n as number); // last row wins, the same 口径 as the criterion's counts()
      }
      counts[armName][axis] = blocked ? null : m;
      const got = [...new Set(rows.map((r) => r.bucket))];
      for (const x of declared[axis]) if (!got.includes(x)) reasons.push(`${armName} ${axis} omits declared bucket ${x}`);
      for (const g of got) if (!declared[axis].includes(g)) reasons.push(`${armName} ${axis} carries undeclared bucket ${g} (post-hoc buckets could be tuned to pass)`);
    }
  }

  const coverage = {} as ComplexityMatched["coverage"];
  for (const axis of COMPLEXITY_AXES) {
    const perAxis = {} as ComplexityMatched["coverage"][ComplexityAxis];
    for (const armName of arms) {
      const arm = input[armName];
      const m = counts[armName][axis];
      if (m === null || !Number.isInteger(arm.landedTasks)) {
        perAxis[armName] = { bucketed: null, unbucketed: null };
        continue;
      }
      const bucketed = [...m.values()].reduce((a, b) => a + b, 0);
      const unbucketed = (arm.landedTasks as number) - bucketed;
      if (unbucketed < 0) {
        reasons.push(
          `${armName} ${axis}: bucket n sums to ${bucketed} > landedTasks ${arm.landedTasks} => the buckets and the landed set disagree; coverage cannot be reconciled`,
        );
      }
      perAxis[armName] = { bucketed, unbucketed };
    }
    coverage[axis] = perAxis;
  }

  const bH = input.baseline.windowHours;
  const cH = input.candidate.windowHours;
  const ratesComputable = typeof bH === "number" && Number.isFinite(bH) && bH > 0 && typeof cH === "number" && Number.isFinite(cH) && cH > 0;
  const ratioByAxis = {} as ComplexityMatched["ratioByAxis"];
  for (const axis of COMPLEXITY_AXES) {
    ratioByAxis[axis] = null;
    const bM = counts.baseline[axis];
    const cM = counts.candidate[axis];
    if (!bM || !cM || !ratesComputable || !Number.isInteger(floor)) continue;
    const evaluable: { xb: number; xc: number }[] = [];
    for (const bk of declared[axis]) {
      const xb = bM.get(bk);
      const xc = cM.get(bk);
      const ok = Number.isInteger(xb) && Number.isInteger(xc);
      if (ok && (xb as number) >= floor && (xc as number) >= floor) evaluable.push({ xb: xb as number, xc: xc as number });
    }
    if (evaluable.length === 0) continue;
    const w = evaluable.reduce((a, s) => a + s.xb, 0);
    // The EXACT expression AC-975 recomputes with ((baselineN/w) * ratio), so the reconciliation is
    // not fought by a different association order.
    ratioByAxis[axis] = evaluable.reduce(
      (a, s) => a + (s.xb / w) * ((s.xc / (cH as number)) / (s.xb / (bH as number))),
      0,
    );
  }

  return {
    evaluated: reasons.length === 0,
    reason: reasons[0] ?? null,
    reasons,
    coverage,
    ratioByAxis,
    note: MATCHED_NOTE,
  };
}

// ── guardrails (AC-973 / GOAL-918's exit-condition guards) ───────────────────────────────────────
//
// AC-973's criterion reads a `guardrails` block on THIS carrier, on the SAME candidate-arm window as
// the headline metric. Before this block the carrier carried only the benefit side of the exit
// condition: a window that doubled throughput while first-landing collapsed and human interventions
// doubled would have passed every goal criterion silently. The four guards and their 口径 are fixed
// here, BEFORE any number is read, and every unreadable input answers `evaluated:false` with a NAMED
// reason instead of a 0 (硬规则 3b: a missing value must not read as a healthy measurement).
//
// 口径 (all four are read from the SAME production carriers the profile's `retry` block reads; ⛔ no
// fixture, ⛔ no synthesized value):
// * worker rounds per task = non-reconstructed `worker-outcome` records per task inside the arm's
//   window (the profile's `retry.roundsPerTask*` 口径, reused verbatim through SOURCE_SPECS). P50/P95
//   are the point percentiles of that per-task count over every task with ≥1 round in the window.
//   The BASELINE arm is re-derived from the carriers and then CONTROLLED against the frozen
//   artifact's own `retry.roundsPerTaskP50/P95` — a re-derivation that no longer reproduces the
//   frozen reading is `guardrail-baseline-not-reproduced`, never a silent new baseline.
// * firstLandingRate = of the arm's accepted landed tasks that have ≥1 worker round in the window,
//   the share whose landing took exactly ONE round. Denominator = landed∩dispatched (a landed task
//   with no carrier record is EXCLUDED and counted, never counted as a failed first landing).
// * regressionPerLandedTask = of the arm's landed tasks, the share that was ROLLED BACK after
//   landing (a `done → non-done` task-status event in the window). A post-landing rollback is the
//   carrier-measurable form of "the landing regressed": the fan-in's sharper `task-introduced-red`
//   classification exists only for the candidate arm (every baseline-window record is
//   `verdict:not-evaluated`), so it is DISCLOSED as a non-comparable signal rather than used as an
//   arm-comparable guardrail.
// * humanInterventionPerLandedTask = of the arm's landed tasks, the share with a `→ needs-human`
//   event in the window.
// * sample floor = the CANDIDATE arm's own `MIN_CANDIDATE_LANDED` floor, the same one
//   `candidate.evaluated` uses. A proportion over fewer accepted landings than that floor is
//   arithmetic, not a measurement: with 2 landings a single rollback is a "41pp regression". Below
//   the floor the block answers `evaluated:false` + `guardrail-candidate-sample-too-small`, every
//   CANDIDATE reading is `null` and every verdict is `not-evaluated` (⛔ never `fail` — a violated
//   bound is what a 2-landing sample must NOT be able to claim), while the well-sampled baseline
//   and the raw counts stay disclosed. At or above the floor the guards are judged as before.
// ⛔ The three proportions are compared in PERCENTAGE POINTS and the rounds reading in PERCENT, both
// bounds taken verbatim from GOAL-918's body. `evaluated` answers "was the guardrail MEASURED";
// `satisfied` answers "did it stay inside its bound". A measured violation is `evaluated:true,
// satisfied:false` — it must never be conflated with "could not measure" (AC-973 reads the pair
// separately, and only `evaluated:false` is a missing block).
//
// ENTRY POINT is unchanged (the producer is run from the MAIN CHECKOUT); the guardrail carriers are
// read from `<root>/.quay/`, so a worktree run without those carriers answers `evaluated:false`
// (`guardrail-carrier-missing`) rather than comparing two empty windows.

/** GOAL-918's exit-condition bounds, verbatim from the goal body's `统一指标与退出条件` paragraph. */
export const GUARDRAIL_BOUNDS = {
  /** 首次落地率下降不超过 2 个百分点 */
  firstLandingRateDropPp: 2,
  /** worker rounds/task P50/P95 不增加超过 5% */
  workerRoundsIncreasePct: 5,
  /** 回归 ... 每 landed task 均不增加超过 1 个百分点 */
  regressionIncreasePp: 1,
  /** 人工干预 ... 每 landed task 均不增加超过 1 个百分点 */
  humanInterventionIncreasePp: 1,
} as const;

/** The carriers the guards read. Names resolve through the profile's SOURCE_SPECS (ONE path/ts-field
 *  table — ⛔ never a second copy of `.quay/...` paths here). */
export const GUARDRAIL_CARRIER_TYPES = {
  workerOutcome: "worker-outcome",
  taskStatusEvents: "task-status-events",
  fanInStepTrace: "fan-in-step-trace",
} as const;

export type GuardrailVerdict = "pass" | "fail" | "not-evaluated";

export interface CarrierWindowRead {
  type: string;
  path: string;
  evaluated: boolean;
  reason: string | null;
  lineCount: number;
  /** Records whose OWN timestamp is inside [startMs, endMs). */
  inRangeCount: number;
  malformedLines: number;
  undatedLines: number;
  /** Earliest / latest own-timestamp anywhere in the FILE — the coverage witness. A carrier whose
   *  earliest record is AFTER the window start cannot witness that window (a rotated/truncated
   *  carrier), which is exactly how `verification-round.jsonl` lost the frozen window. */
  fileFirstTs: string | null;
  fileLastTs: string | null;
  records: unknown[];
}

/** Read one JSONL carrier, keeping only records whose own timestamp is in `[startMs, endMs)`.
 *  Mirrors the profile's windowing rules (out-of-window lines are never decoded; malformed and
 *  undated lines are COUNTED, not silently dropped) but stays synchronous — `buildCarrier` is a
 *  pure sync function and the four guards must not turn it async. */
export function readCarrierWindowSync(
  root: string,
  type: string,
  startMs: number,
  endMs: number,
): CarrierWindowRead {
  const base: CarrierWindowRead = {
    type,
    path: "",
    evaluated: false,
    reason: null,
    lineCount: 0,
    inRangeCount: 0,
    malformedLines: 0,
    undatedLines: 0,
    fileFirstTs: null,
    fileLastTs: null,
    records: [],
  };
  const spec = SOURCE_SPECS.find((s) => s.type === type);
  if (!spec) return { ...base, reason: `${REASON.guardrailCarrierUnreadable}: no source spec for "${type}"` };
  const file = path.join(root, spec.relPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(file);
  } catch (e) {
    return { ...base, path: file, reason: `${REASON.guardrailCarrierMissing}: ${file}: ${(e as Error).message}` };
  }
  if (!stat.isFile()) return { ...base, path: file, reason: `${REASON.guardrailCarrierUnreadable}: ${file} is not a file` };
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    return { ...base, path: file, reason: `${REASON.guardrailCarrierUnreadable}: ${file}: ${(e as Error).message}` };
  }
  const records: unknown[] = [];
  let lineCount = 0;
  let malformedLines = 0;
  let undatedLines = 0;
  let firstMs = Number.POSITIVE_INFINITY;
  let lastMs = Number.NEGATIVE_INFINITY;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    lineCount += 1;
    let rec: unknown = null;
    let decoded = false;
    let t = rawTsOfLine(line, spec.tsFields);
    if (t === null) {
      try {
        rec = JSON.parse(line);
        decoded = true;
      } catch {
        malformedLines += 1;
        continue;
      }
      t = ownTimeOf(rec, spec.tsFields);
      if (t === null) {
        undatedLines += 1;
        continue;
      }
    }
    if (t < firstMs) firstMs = t;
    if (t > lastMs) lastMs = t;
    if (t < startMs || t >= endMs) continue;
    if (!decoded) {
      try {
        rec = JSON.parse(line);
      } catch {
        malformedLines += 1;
        continue;
      }
    }
    records.push(rec);
  }
  const readable = lineCount > 0;
  // A file whose every in-range line is malformed is UNPARSEABLE, not "0 records" (3b mirror half).
  const unparseable = records.length === 0 && malformedLines > 0;
  return {
    type,
    path: file,
    evaluated: readable && !unparseable,
    reason: unparseable
      ? `${REASON.guardrailCarrierUnreadable}: ${file}: every in-range line failed JSON.parse`
      : readable
        ? null
        : `${REASON.guardrailCarrierUnreadable}: ${file}: carrier-empty`,
    lineCount,
    inRangeCount: records.length,
    malformedLines,
    undatedLines,
    fileFirstTs: Number.isFinite(firstMs) ? isoOf(firstMs) : null,
    fileLastTs: Number.isFinite(lastMs) ? isoOf(lastMs) : null,
    records,
  };
}

/** Cheap pre-decode timestamp lookup (the big carriers are hundreds of MB; a regex avoids decoding
 *  out-of-window history). Position is not claimed here — the record's OWN field is re-read after
 *  decode for the coverage witness. */
function rawTsOfLine(line: string, fields: string[]): number | null {
  for (const f of fields) {
    const m = new RegExp(`"${f}"\\s*:\\s*"([^"]+)"`).exec(line);
    if (m) {
      const t = parseTimeMs(m[1]);
      if (t !== null) return t;
    }
  }
  return null;
}

function ownTimeOf(rec: unknown, fields: string[]): number | null {
  if (!rec || typeof rec !== "object") return null;
  for (const f of fields) {
    const t = parseTimeMs((rec as Record<string, unknown>)[f]);
    if (t !== null) return t;
  }
  return null;
}

/** One arm's guardrail readings. Every field that would carry a number is `null` when its input is
 *  unreadable or its denominator is empty — never 0. */
export interface GuardrailArm {
  windowStart: string;
  windowEnd: string;
  windowHours: number;
  landedTasks: number;
  /** Counts are `null` (not 0) when their carrier is unreadable or does not cover the window: a
   *  count read off an absent/truncated carrier is a false reading, not an empty one. */
  tasksWithWorkerRounds: number | null;
  roundsPerTaskP50: number | null;
  roundsPerTaskP95: number | null;
  /** landed ∩ dispatched, and how many of those landed in exactly one round. */
  landedWithWorkerRounds: number | null;
  firstRoundLandings: number | null;
  firstLandingRate: number | null;
  regressedLandedTasks: number | null;
  regressionPerLandedTask: number | null;
  humanInterventionLandedTasks: number | null;
  humanInterventionPerLandedTask: number | null;
  /** The fan-in's sharper regression classification. DISCLOSURE ONLY: it is not arm-comparable
   *  (every frozen-window record is `verdict:not-evaluated`), so it never feeds the guardrail. */
  taskIntroducedRed: {
    evaluated: boolean;
    classified: number;
    hardRed: number;
    exempt: number;
    notEvaluated: number;
    reason: string | null;
  };
  reasons: string[];
}

export interface GuardrailArmInputs {
  windowStartMs: number;
  windowEndMs: number;
  landedIds: string[];
  workerOutcome: CarrierWindowRead;
  taskStatusEvents: CarrierWindowRead;
  fanInStepTrace: CarrierWindowRead;
}

function shareOf(n: number, d: number): number | null {
  return d > 0 ? Math.round((n / d) * 1e6) / 1e6 : null;
}

/** Can this carrier WITNESS a window starting at `startMs`? A carrier whose earliest record is
 *  after the window start was rotated/created later — its silence about that window is not a 0. */
export function coversWindow(read: CarrierWindowRead, startMs: number): boolean {
  if (read.fileFirstTs === null) return false;
  const first = Date.parse(read.fileFirstTs);
  return Number.isFinite(first) && first <= startMs;
}

export function readGuardrailArm(input: GuardrailArmInputs): GuardrailArm {
  const { windowStartMs, windowEndMs, landedIds } = input;
  const reasons: string[] = [];
  const inWin = (rec: unknown, tsFields: string[]): boolean => {
    const t = ownTimeOf(rec, tsFields);
    return t !== null && t >= windowStartMs && t < windowEndMs;
  };
  const woUsable = input.workerOutcome.evaluated && coversWindow(input.workerOutcome, windowStartMs);
  const tsUsable = input.taskStatusEvents.evaluated && coversWindow(input.taskStatusEvents, windowStartMs);
  if (!woUsable) {
    reasons.push(
      input.workerOutcome.reason ??
        `${REASON.guardrailCarrierNotCoveringWindow}: worker-outcome ${input.workerOutcome.path} ` +
          `first record ${input.workerOutcome.fileFirstTs} is after this arm's window start ${isoOf(windowStartMs)}`,
    );
  }
  if (!tsUsable) {
    reasons.push(
      input.taskStatusEvents.reason ??
        `${REASON.guardrailCarrierNotCoveringWindow}: task-status-events ${input.taskStatusEvents.path} ` +
          `first record ${input.taskStatusEvents.fileFirstTs} is after this arm's window start ${isoOf(windowStartMs)}`,
    );
  }

  // ── worker rounds (the profile's retry 口径: non-reconstructed records per task) ──
  const roundsByTask = new Map<string, number>();
  for (const rec of input.workerOutcome.records) {
    if (!inWin(rec, ["ts"])) continue;
    const r = rec as Record<string, unknown>;
    if (r.reconstructed === true) continue;
    if (typeof r.task !== "string") continue;
    roundsByTask.set(r.task, (roundsByTask.get(r.task) ?? 0) + 1);
  }
  const rounds = [...roundsByTask.values()];
  const landedWithRounds = landedIds.filter((id) => roundsByTask.has(id));
  const firstRoundLandings = landedWithRounds.filter((id) => roundsByTask.get(id) === 1).length;

  // ── post-landing rollbacks / human interventions ──
  const regressed = new Set<string>();
  const human = new Set<string>();
  for (const rec of input.taskStatusEvents.records) {
    if (!inWin(rec, ["ts", "at"])) continue;
    const r = rec as Record<string, unknown>;
    if (typeof r.taskId !== "string") continue;
    if (r.to === "needs-human") human.add(r.taskId);
    if (r.from === "done" && r.to !== "done") regressed.add(r.taskId);
  }
  const regressedLanded = landedIds.filter((id) => regressed.has(id)).length;
  const humanLanded = landedIds.filter((id) => human.has(id)).length;

  // ── the disclosure signal (not arm-comparable, never a guardrail input) ──
  let classified = 0;
  let hardRed = 0;
  let exempt = 0;
  let notEvaluated = 0;
  for (const rec of input.fanInStepTrace.records) {
    if (!inWin(rec, ["ts"])) continue;
    const r = rec as Record<string, unknown>;
    if (r.step !== "baseline-red" || r.event !== "step-end") continue;
    classified += 1;
    if (r.hardReason === "task-introduced-red" || r.verdict === "hard-red") hardRed += 1;
    else if (r.verdict === "exempt") exempt += 1;
    else notEvaluated += 1;
  }

  if (landedIds.length === 0) reasons.push(REASON.guardrailNoLandedTasks);
  if (woUsable && rounds.length === 0) reasons.push(REASON.guardrailNoWorkerRounds);

  return {
    windowStart: isoOf(windowStartMs),
    windowEnd: isoOf(windowEndMs),
    windowHours: (windowEndMs - windowStartMs) / HOUR_MS,
    landedTasks: landedIds.length,
    tasksWithWorkerRounds: woUsable ? rounds.length : null,
    roundsPerTaskP50: woUsable && rounds.length > 0 ? quantile(rounds, 0.5) : null,
    roundsPerTaskP95: woUsable && rounds.length > 0 ? quantile(rounds, 0.95) : null,
    landedWithWorkerRounds: woUsable ? landedWithRounds.length : null,
    firstRoundLandings: woUsable ? firstRoundLandings : null,
    firstLandingRate: woUsable ? shareOf(firstRoundLandings, landedWithRounds.length) : null,
    regressedLandedTasks: tsUsable ? regressedLanded : null,
    regressionPerLandedTask: tsUsable ? shareOf(regressedLanded, landedIds.length) : null,
    humanInterventionLandedTasks: tsUsable ? humanLanded : null,
    humanInterventionPerLandedTask: tsUsable ? shareOf(humanLanded, landedIds.length) : null,
    taskIntroducedRed: {
      evaluated: input.fanInStepTrace.evaluated,
      classified,
      hardRed,
      exempt,
      notEvaluated,
      reason: input.fanInStepTrace.evaluated ? null : input.fanInStepTrace.reason,
    },
    reasons,
  };
}

/** The frozen artifact's own retry reading — the CONTROL the re-derived baseline guardrail must
 *  reproduce (⛔ the frozen baseline is never silently swapped for a fresh re-derivation). */
export interface ArtifactRetryReading {
  evaluated: boolean;
  roundsPerTaskP50: number | null;
  roundsPerTaskP95: number | null;
  nTasks: number | null;
  nRounds: number | null;
  reason: string | null;
}

export function readArtifactRetry(artifactPath: string): ArtifactRetryReading {
  const dead = (reason: string): ArtifactRetryReading => ({
    evaluated: false,
    roundsPerTaskP50: null,
    roundsPerTaskP95: null,
    nTasks: null,
    nRounds: null,
    reason,
  });
  let doc: any;
  try {
    doc = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
  } catch (e) {
    return dead(`${REASON.guardrailBaselineControlUnavailable}: cannot read ${artifactPath}: ${(e as Error).message}`);
  }
  const project = (Array.isArray(doc?.projects) ? doc.projects : []).find((p: any) => p && p.id === BASELINE_PROJECT_ID);
  if (!project) return dead(`${REASON.guardrailBaselineControlUnavailable}: no project id="${BASELINE_PROJECT_ID}"`);
  const retry = project.retry;
  const p50 = typeof retry?.roundsPerTaskP50 === "number" && Number.isFinite(retry.roundsPerTaskP50) ? retry.roundsPerTaskP50 : null;
  const p95 = typeof retry?.roundsPerTaskP95 === "number" && Number.isFinite(retry.roundsPerTaskP95) ? retry.roundsPerTaskP95 : null;
  if (p50 === null || p95 === null) {
    return {
      ...dead(`${REASON.guardrailBaselineControlUnavailable}: quay.retry has no numeric roundsPerTaskP50/P95`),
      nTasks: typeof retry?.nTasks === "number" ? retry.nTasks : null,
      nRounds: typeof retry?.nRounds === "number" ? retry.nRounds : null,
    };
  }
  return {
    evaluated: true,
    roundsPerTaskP50: p50,
    roundsPerTaskP95: p95,
    nTasks: typeof retry?.nTasks === "number" ? retry.nTasks : null,
    nRounds: typeof retry?.nRounds === "number" ? retry.nRounds : null,
    reason: null,
  };
}

/** A carrier read with its records stripped — what the artifact records about its own inputs. */
export type CarrierWindowSummary = Omit<CarrierWindowRead, "records">;

export function carrierSummary(read: CarrierWindowRead): CarrierWindowSummary {
  const { records: _records, ...rest } = read;
  return rest;
}

export interface GuardrailsBlock {  /** Was every guardrail MEASURED? (A violated bound is still `evaluated:true`.) */
  evaluated: boolean;
  reason: ReasonToken | null;
  detail: string | null;
  /** The candidate arm's window, VERBATIM — the guards are read on the same pair of arms as the
   *  headline metric (the arms' disjointness is AC-970's judge, not this block's). */
  window: { start: string; end: string };
  windowSource: string;
  bounds: typeof GUARDRAIL_BOUNDS;
  satisfied: boolean | null;
  verdicts: {
    firstLandingRate: GuardrailVerdict;
    workerRoundsPerTaskP50: GuardrailVerdict;
    workerRoundsPerTaskP95: GuardrailVerdict;
    regressionPerLandedTask: GuardrailVerdict;
    humanInterventionPerLandedTask: GuardrailVerdict;
  };
  firstLandingRate: {
    baseline: number | null;
    candidate: number | null;
    dropPp: number | null;
    baselineLandedWithWorkerRounds: number | null;
    candidateLandedWithWorkerRounds: number | null;
  };
  workerRoundsPerTask: {
    baselineP50: number | null;
    candidateP50: number | null;
    baselineP95: number | null;
    candidateP95: number | null;
    increasePctP50: number | null;
    increasePctP95: number | null;
  };
  regressionPerLandedTask: {
    baseline: number | null;
    candidate: number | null;
    increasePp: number | null;
    baselineRegressedLanded: number | null;
    candidateRegressedLanded: number | null;
  };
  humanInterventionPerLandedTask: {
    baseline: number | null;
    candidate: number | null;
    increasePp: number | null;
    baselineIntervenedLanded: number | null;
    candidateIntervenedLanded: number | null;
  };
  control: {
    baselineWorkerRoundsReproduced: boolean | null;
    artifact: ArtifactRetryReading;
    recomputedFromCarriers: { roundsPerTaskP50: number | null; roundsPerTaskP95: number | null };
    reason: ReasonToken | null;
    detail: string | null;
  };
  /** What was READ from each carrier — the counts and the coverage witness, ⛔ never the records
   *  themselves (embedding them would inflate this artifact by two orders of magnitude). */
  carriers: Record<string, CarrierWindowSummary>;
  arms: { baseline: GuardrailArm; candidate: GuardrailArm };
  definitions: Record<string, string>;
  notEvaluated: { id: string; reason: string }[];
}

export interface GuardrailsOptions {
  root: string;
  baselineArtifactPath: string;
  baselineLandedIds: string[];
  candidateLandedIds: string[];
  windowStartIso: string;
  windowEndIso: string;
}

/** Read the four guards on the SAME two-arm window pair the headline metric uses. */
export function buildGuardrails(opts: GuardrailsOptions): GuardrailsBlock {
  const root = path.resolve(opts.root);
  const candStartMs = Date.parse(opts.windowStartIso);
  const candEndMs = Date.parse(opts.windowEndIso);
  const baseStartMs = Date.parse(BASELINE_WINDOW.startIso);
  const baseEndMs = Date.parse(BASELINE_WINDOW.endIso);
  const window = { start: opts.windowStartIso, end: opts.windowEndIso };
  const definitions = {
    workerRoundsPerTask:
      "non-reconstructed worker-outcome records per task inside the arm's window (the profile's retry.roundsPerTask* 口径); P50/P95 are point percentiles over every task with ≥1 round in the window",
    firstLandingRate:
      "of the arm's accepted landed tasks that carry ≥1 worker round in the window, the share whose landing took exactly ONE round; a landed task with no carrier record is excluded and counted, never treated as a failed first landing",
    regressionPerLandedTask:
      "of the arm's accepted landed tasks, the share rolled back after landing (a done→non-done task-status event inside the window); the fan-in's task-introduced-red classification is disclosed in arms[*].taskIntroducedRed but is NOT arm-comparable, so it is never the guardrail input",
    humanInterventionPerLandedTask:
      "of the arm's accepted landed tasks, the share with a → needs-human task-status event inside the window",
    candidateSampleFloor:
      `a guardrail is MEASURED only when the candidate arm holds >= ${MIN_CANDIDATE_LANDED} accepted landed ` +
      "tasks (the headline metric's own floor); below it the block is evaluated:false + " +
      "guardrail-candidate-sample-too-small and every candidate reading is null — a below-floor " +
      "proportion is never a violated bound",
    comparison:
      "firstLandingRate / regressionPerLandedTask / humanInterventionPerLandedTask are proportions compared in PERCENTAGE POINTS; workerRoundsPerTask is compared in PERCENT. evaluated = measured; satisfied = inside every bound (a measured violation is evaluated:true, satisfied:false)",
  } satisfies Record<string, string>;

  // Read each carrier ONCE across the union of the two arm windows (one pass, then split per arm).
  const unionStart = Math.min(baseStartMs, candStartMs);
  const unionEnd = Math.max(baseEndMs, candEndMs);
  const carriers: Record<string, CarrierWindowRead> = {
    workerOutcome: readCarrierWindowSync(root, GUARDRAIL_CARRIER_TYPES.workerOutcome, unionStart, unionEnd),
    taskStatusEvents: readCarrierWindowSync(root, GUARDRAIL_CARRIER_TYPES.taskStatusEvents, unionStart, unionEnd),
    fanInStepTrace: readCarrierWindowSync(root, GUARDRAIL_CARRIER_TYPES.fanInStepTrace, unionStart, unionEnd),
  };
  const baselineArm = readGuardrailArm({
    windowStartMs: baseStartMs,
    windowEndMs: baseEndMs,
    landedIds: opts.baselineLandedIds,
    workerOutcome: carriers.workerOutcome!,
    taskStatusEvents: carriers.taskStatusEvents!,
    fanInStepTrace: carriers.fanInStepTrace!,
  });
  const candidateArm = readGuardrailArm({
    windowStartMs: candStartMs,
    windowEndMs: candEndMs,
    landedIds: opts.candidateLandedIds,
    workerOutcome: carriers.workerOutcome!,
    taskStatusEvents: carriers.taskStatusEvents!,
    fanInStepTrace: carriers.fanInStepTrace!,
  });

  const notEvaluated: { id: string; reason: string }[] = [];
  const fail = (id: string, reason: string): void => {
    notEvaluated.push({ id, reason });
  };

  // ── window binding: the guards are read on the candidate arm's OWN edges ──
  const windowUsable = Number.isFinite(candStartMs) && Number.isFinite(candEndMs) && candEndMs > candStartMs;
  const reasonsSeen: ReasonToken[] = [];
  if (!windowUsable) {
    reasonsSeen.push(REASON.guardrailWindowUnbound);
    fail("window", `candidate window ${opts.windowStartIso} → ${opts.windowEndIso} is not a positive interval`);
  }

  // ── carrier readability + coverage of BOTH arms ──
  for (const [key, read] of Object.entries(carriers)) {
    if (key === "fanInStepTrace") continue; // disclosure only — its absence never voids the guards
    if (!read.evaluated) {
      const token = (read.reason ?? "").startsWith(REASON.guardrailCarrierMissing)
        ? REASON.guardrailCarrierMissing
        : REASON.guardrailCarrierUnreadable;
      if (!reasonsSeen.includes(token)) reasonsSeen.push(token);
      fail(key, read.reason ?? `${REASON.guardrailCarrierUnreadable}: unknown`);
      continue;
    }
    // Coverage: a carrier whose earliest record is AFTER an arm's window start cannot witness that
    // arm (a rotated/truncated carrier reads as "0 events", which is exactly the 3b trap).
    if (!coversWindow(read, baseStartMs)) {
      reasonsSeen.push(REASON.guardrailCarrierNotCoveringWindow);
      fail(
        key,
        `${REASON.guardrailCarrierNotCoveringWindow}: ${read.path} first record ${read.fileFirstTs} ` +
          `is after the baseline window start ${BASELINE_WINDOW.startIso}`,
      );
    }
  }
  for (const arm of [baselineArm, candidateArm]) {
    for (const r of arm.reasons) {
      const token = (Object.values(REASON) as string[]).find((t) => r.startsWith(t));
      if (!token) continue;
      if (!reasonsSeen.includes(token as ReasonToken)) reasonsSeen.push(token as ReasonToken);
      fail(arm === baselineArm ? "baseline-arm" : "candidate-arm", r);
    }
  }

  // ── the headline sample floor: the SAME floor that makes `candidate.evaluated:false` ──
  // Below it a proportion is arithmetic, not a measurement (a 1-of-2 rollback would otherwise be
  // reported as a 41pp "regression"). The block must say NOT MEASURED — ⛔ not a violated bound.
  const candidateSampleTooSmall = opts.candidateLandedIds.length < MIN_CANDIDATE_LANDED;
  if (candidateSampleTooSmall) {
    reasonsSeen.push(REASON.guardrailCandidateSampleTooSmall);
    fail(
      "candidate-sample",
      `${REASON.guardrailCandidateSampleTooSmall}: candidate arm landed ${opts.candidateLandedIds.length} ` +
        `accepted tasks < floor ${MIN_CANDIDATE_LANDED}; the candidate readings are null and every verdict ` +
        `is not-evaluated (a below-floor proportion is NOT a violated bound)`,
    );
  }

  // ── the baseline control: the re-derived baseline rounds must reproduce the frozen artifact ──
  const artifact = readArtifactRetry(opts.baselineArtifactPath);
  const recomputed = {
    roundsPerTaskP50: baselineArm.roundsPerTaskP50,
    roundsPerTaskP95: baselineArm.roundsPerTaskP95,
  };
  let reproduced: boolean | null = null;
  let controlReason: ReasonToken | null = null;
  let controlDetail: string | null = null;
  if (!artifact.evaluated) {
    controlReason = REASON.guardrailBaselineControlUnavailable;
    controlDetail = artifact.reason;
  } else if (recomputed.roundsPerTaskP50 === null || recomputed.roundsPerTaskP95 === null) {
    controlReason = REASON.guardrailCarrierUnreadable;
    controlDetail = "the baseline arm produced no rounds/task reading to compare with the frozen artifact";
  } else {
    reproduced =
      recomputed.roundsPerTaskP50 === artifact.roundsPerTaskP50 &&
      recomputed.roundsPerTaskP95 === artifact.roundsPerTaskP95;
    if (!reproduced) {
      controlReason = REASON.guardrailBaselineNotReproduced;
      controlDetail =
        `recomputed rounds/task P50=${recomputed.roundsPerTaskP50} P95=${recomputed.roundsPerTaskP95}; ` +
        `frozen artifact ${artifact.roundsPerTaskP50}/${artifact.roundsPerTaskP95}`;
    }
  }
  if (controlReason) {
    if (!reasonsSeen.includes(controlReason)) reasonsSeen.push(controlReason);
    fail("baseline-control", `${controlReason}: ${controlDetail ?? ""}`);
  }

  // ── readings + verdicts ──
  // `num` is the kernel leaf's `isFiniteNumber` (imported above) — the body is NOT re-declared here.
  // A below-floor candidate arm carries NO candidate reading: null (not a number, not 0), so every
  // comparison and verdict derived from it is "not measured" instead of a pass/fail over 1–9
  // landings. The well-sampled BASELINE arm and the raw COUNTS stay visible — the floor refuses to
  // judge proportions, it does not hide what was seen.
  const cand = (v: number | null): number | null => (candidateSampleTooSmall ? null : v);
  const candFl = cand(candidateArm.firstLandingRate);
  const candP50 = cand(candidateArm.roundsPerTaskP50);
  const candP95 = cand(candidateArm.roundsPerTaskP95);
  const candRg = cand(candidateArm.regressionPerLandedTask);
  const candHi = cand(candidateArm.humanInterventionPerLandedTask);
  const fl = {
    baseline: baselineArm.firstLandingRate,
    candidate: candFl,
    dropPp:
      num(baselineArm.firstLandingRate) && num(candFl)
        ? Math.round(((baselineArm.firstLandingRate! - candFl!) * 100) * 1e4) / 1e4
        : null,
    baselineLandedWithWorkerRounds: baselineArm.landedWithWorkerRounds,
    candidateLandedWithWorkerRounds: candidateArm.landedWithWorkerRounds,
  };
  const increasePct = (b: number | null, c: number | null): number | null =>
    num(b) && num(c) && b! > 0 ? Math.round((((c! - b!) / b!) * 100) * 1e4) / 1e4 : null;
  const increasePp = (b: number | null, c: number | null): number | null =>
    num(b) && num(c) ? Math.round(((c! - b!) * 100) * 1e4) / 1e4 : null;
  const wr = {
    baselineP50: baselineArm.roundsPerTaskP50,
    candidateP50: candP50,
    baselineP95: baselineArm.roundsPerTaskP95,
    candidateP95: candP95,
    increasePctP50: increasePct(baselineArm.roundsPerTaskP50, candP50),
    increasePctP95: increasePct(baselineArm.roundsPerTaskP95, candP95),
  };
  const rg = {
    baseline: baselineArm.regressionPerLandedTask,
    candidate: candRg,
    increasePp: increasePp(baselineArm.regressionPerLandedTask, candRg),
    baselineRegressedLanded: baselineArm.regressedLandedTasks,
    candidateRegressedLanded: candidateArm.regressedLandedTasks,
  };
  const hi = {
    baseline: baselineArm.humanInterventionPerLandedTask,
    candidate: candHi,
    increasePp: increasePp(baselineArm.humanInterventionPerLandedTask, candHi),
    baselineIntervenedLanded: baselineArm.humanInterventionLandedTasks,
    candidateIntervenedLanded: candidateArm.humanInterventionLandedTasks,
  };
  // A reading that could not be measured is "not-evaluated" — ⛔ never "fail" (that would claim a
  // violation) and ⛔ never "pass".
  const verdictPct = (v: number | null, boundPct: number): GuardrailVerdict =>
    v === null ? "not-evaluated" : v > boundPct ? "fail" : "pass";
  const verdictPp = (v: number | null, boundPp: number): GuardrailVerdict =>
    v === null ? "not-evaluated" : v > boundPp ? "fail" : "pass";
  const verdicts = {
    firstLandingRate: verdictPp(fl.dropPp, GUARDRAIL_BOUNDS.firstLandingRateDropPp),
    workerRoundsPerTaskP50: verdictPct(wr.increasePctP50, GUARDRAIL_BOUNDS.workerRoundsIncreasePct),
    workerRoundsPerTaskP95: verdictPct(wr.increasePctP95, GUARDRAIL_BOUNDS.workerRoundsIncreasePct),
    regressionPerLandedTask: verdictPp(rg.increasePp, GUARDRAIL_BOUNDS.regressionIncreasePp),
    humanInterventionPerLandedTask: verdictPp(hi.increasePp, GUARDRAIL_BOUNDS.humanInterventionIncreasePp),
  };
  const measurementsReadable =
    num(fl.baseline) && num(fl.candidate) &&
    num(wr.baselineP50) && num(wr.candidateP50) && num(wr.baselineP95) && num(wr.candidateP95) &&
    num(rg.baseline) && num(rg.candidate) &&
    num(hi.baseline) && num(hi.candidate);
  const evaluated = windowUsable && notEvaluated.length === 0 && measurementsReadable && reproduced === true;
  const verdictList = Object.values(verdicts);
  const satisfied = !evaluated
    ? null
    : verdictList.some((v) => v === "fail")
      ? false
      : verdictList.every((v) => v === "pass")
        ? true
        : null;

  const firstReason = reasonsSeen[0] ?? null;
  return {
    evaluated,
    reason: evaluated ? null : (firstReason ?? REASON.guardrailCarrierUnreadable),
    detail: evaluated
      ? null
      : notEvaluated.map((n) => `${n.id}: ${n.reason}`).join(" | ") ||
        "the four guardrail readings are not both-arm numeric",
    window,
    windowSource: "candidate.windowStart/End (the same arm pair the headline metric reads)",
    bounds: GUARDRAIL_BOUNDS,
    satisfied,
    verdicts,
    firstLandingRate: fl,
    workerRoundsPerTask: wr,
    regressionPerLandedTask: rg,
    humanInterventionPerLandedTask: hi,
    control: {
      baselineWorkerRoundsReproduced: reproduced,
      artifact,
      recomputedFromCarriers: recomputed,
      reason: controlReason,
      detail: controlDetail,
    },
    carriers: Object.fromEntries(Object.entries(carriers).map(([k, r]) => [k, carrierSummary(r)])),
    arms: { baseline: baselineArm, candidate: candidateArm },
    definitions,
    notEvaluated,
  };
}

// ── experiment dispositions (AC-976 / GOAL-918's exit condition) ────────────────────────────────
//
// GOAL-918's exit condition ends with 「AC-957..AC-966 全部由各自 runnable criterion 达成；没有证据支持的
// 实验以 maintain 结束，不通过降低验收换绿。」AC-976 reads a PER-EXPERIMENT disposition record off THIS
// carrier. This section is that record, and it is a READING rather than a declaration:
//
//   · 每个实验的结论来自它【自己的 artifact】（`docs/analysis/<experiment>.json`），逐字读；
//   · 每个处置锚定到任务 store 里声明 `goal_ac: <AC>` 的载体任务（存在且 `done`）；
//   · 采纳门槛就是 goal 正文那一组数（点估计 ≥ +10%、bootstrap 95% CI 下界 >0）。
//
// ⛔ 不在这里写死「这十个实验都 maintain」：producer 只读 artifact 记录的结论与读数，再拿门槛判。任何
// 「artifact 说 adopted 但读数不达标」「读数达标但 artifact 说 maintain」都是**具名失败**，⛔ 不静默折成
// maintain（硬规则 3b：读不懂的输入不得与合格同形）。
//
// 未评估与合格不同形：缺 artifact / 缺载体任务 / 任务 store 读不到 ⇒ `evaluated:false` + 具名 reason，且
// 该条 entry 仍列出（`artifactRead:false` / `carrierStatus:null`），于是「没读到」不可能被读成「读到且维持」。

/** GOAL-918 的实验集合：AC-957..AC-966。处置块从**这一个**清单枚举（AC-976 的判据用同一区间），
 *  于是「少了一个实验」不可能被静默吸收成 maintain（硬规则 3 / 6）。 */
export const EXPERIMENT_ACS: readonly string[] = Array.from({ length: 10 }, (_, i) => `AC-${957 + i}`);

/** GOAL-918 对**单个实验**的采纳门槛：A/B 点估计 ≥ +10% 且 bootstrap 95% CI 下界 > 0。
 *  ⛔ 与 goal 正文同一组数；任何放宽都是「通过降低验收换绿」。 */
export const EXPERIMENT_ADOPTION_BAR = { pointEstimate: 0.1, ciLow: 0 } as const;

/** 一个实验自己记录的 A/B 效应读数（相对提升 + CI 下界）。 */
export interface ExperimentEffect {
  pointEstimate: number;
  ciLow: number;
}

/** 一个实验 artifact **自己记录** 的内容（逐字读；⛔ 不在此发明读数）。 */
export interface ExperimentEvidence {
  /** artifact 自己给出的、针对 goal 采纳门槛的结论；`null` = 它没有记录这样一个结论。 */
  conclusion: "adopted" | "maintain" | null;
  /** artifact 自己记录的理由 / 分解，逐字引用进 maintain 的 reason。 */
  reason: string | null;
  /** artifact 记录的 A/B 效应读数；`null` = 它没有记录这样的读数。 */
  effect: ExperimentEffect | null;
}

/** 一个实验的 artifact 契约：读哪里、以及如何把文档投影成它记录的结论。 */
export interface ExperimentSpec {
  ac: string;
  name: string;
  /** 该实验自己的 artifact，相对 root —— 处置所依据的那份证据。 */
  artifact: string;
  /** 把 artifact 文档投影成它记录的内容（⛔ 不补造字段；读不懂就返回 null）。 */
  read(doc: unknown): ExperimentEvidence;
}

/** 一条处置记录。派生输入（artifact / 载体任务 / 状态）一并记下，使处置**可核**而不是自证。 */
export interface ExperimentDispositionEntry {
  ac: string;
  name: string;
  disposition: "adopted" | "maintain";
  /** maintain 的实质理由（≥8 个非空白字符；AC-976 ④）。 */
  reason?: string;
  /** adopted 的证据（AC-976 ③）：读数 + 它锚定的 done 任务。 */
  evidence?: { taskId: string; pointEstimate: number; ciLow: number };
  artifact: string;
  artifactRead: boolean;
  artifactGeneratedAt: string | null;
  carrierTaskId: string | null;
  carrierStatus: string | null;
}

export interface ExperimentsBlock {
  /** 十条实验全部派生成功？缺 artifact / 缺载体任务 / store 读不到 / 符号对账拒绝 ⇒ false（⛔ 与「读到且维持」不同形）。 */
  evaluated: boolean;
  reason: ReasonToken | null;
  detail: string | null;
  adoptionBar: typeof EXPERIMENT_ADOPTION_BAR;
  entries: ExperimentDispositionEntry[];
  /** 未能评估的条目 + 具名原因（硬规则 3b：与「读到且维持」必须不同形）。 */
  notEvaluated: { ac: string; reason: string }[];
  summary: { experiments: number; adopted: number; maintain: number };
  /**
   * AC-984：每条 adopted 的证据符号与时下两臂的符号对账的**独立**取值（硬规则 3 — 三态，不是布尔）。
   *
   * `"reconciled"` = 两臂速率可读、`rel` 已从两臂重算、每条 adopted 都已对账（⛔ 不表示「无命中」：
   *   命中会进 `notEvaluated` 并让 `evaluated:false`）；`"not-computable"` = 有输入缺失 ⇒ **没有**做对账，
   *   由 `armReconciliationReason` 点名（⛔ 不得与 `"reconciled"` 同形）。
   */
  armReconciliation: "reconciled" | "not-computable";
  /** 非空。`"reconciled"` 时引用 `adopted-sign-flip-vs-two-arms` 这条规则；不可计算时点名缺失的输入。 */
  armReconciliationReason: string;
  /** 可计算时为 `(candidate - baseline) / baseline`（⛔ 不复用 bootstrap 派生量）；不可计算时 `null`（⛔ 不是 0）。 */
  armRelativeImprovement: number | null;
}

/** AC-984 的对账输入：一条臂的最小读数 —— 它**自己**的 `evaluated` 与它**自己**的速率。 */
export interface ExperimentsArmInput {
  evaluated: boolean;
  acceptedLandedTasksPerHour: number | null;
}

/** AC-984 的对账三段：可计算的 `rel` + 三态取值 + 具名理由（纯函数，导出为单测 seam）。 */
export interface ArmReconciliation {
  rel: number | null;
  state: "reconciled" | "not-computable";
  reason: string;
}

/**
 * AC-984：从**已发布的两臂**重算 `rel = (candidate - baseline) / baseline`，并给出对账的三态取值。
 * ⛔ 不复用 `bootstrap.pointEstimate / baseRate`（今天数值相同只是巧合；硬规则 4b：判据要读的量是两臂本身）。
 * `rel` 不可计算时返回 `rel:null` + `"not-computable"` + 点名缺失输入的理由（⛔ 不写 0，⛔ 不声称已对账）。
 */
export function reconcileArmsAgainstBaseline(
  baseline: ExperimentsArmInput | null | undefined,
  candidate: ExperimentsArmInput | null | undefined,
): ArmReconciliation {
  const missing: string[] = [];
  if (!baseline) missing.push("baseline arm was not supplied");
  else {
    if (baseline.evaluated !== true) missing.push(`baseline.evaluated=${JSON.stringify(baseline.evaluated)}`);
    const b = baseline.acceptedLandedTasksPerHour;
    if (!Number.isFinite(b) || !(b! > 0)) {
      missing.push(`baseline.acceptedLandedTasksPerHour=${JSON.stringify(b ?? null)} (must be a finite rate > 0)`);
    }
  }
  if (!candidate) missing.push("candidate arm was not supplied");
  else {
    if (candidate.evaluated !== true) missing.push(`candidate.evaluated=${JSON.stringify(candidate.evaluated)}`);
    const c = candidate.acceptedLandedTasksPerHour;
    if (!Number.isFinite(c)) {
      missing.push(`candidate.acceptedLandedTasksPerHour=${JSON.stringify(c ?? null)} (null is not 0)`);
    }
  }
  if (missing.length) {
    return {
      rel: null,
      state: "not-computable",
      reason:
        `arm reconciliation not computable — the baseline→candidate ratio needs both arms' own readings and ` +
        `both arms evaluated: ${missing.join("; ")}`,
    };
  }
  const b = baseline!.acceptedLandedTasksPerHour as number;
  const c = candidate!.acceptedLandedTasksPerHour as number;
  return {
    rel: (c - b) / b,
    state: "reconciled",
    reason:
      `rel = (candidate.acceptedLandedTasksPerHour - baseline.acceptedLandedTasksPerHour) / ` +
      `baseline.acceptedLandedTasksPerHour = (${c} - ${b}) / ${b} = ${(c - b) / b}; every adopted entry's ` +
      `evidence sign is reconciled against it (mismatch ⇒ named not-evaluated reason ` +
      `"adopted-sign-flip-vs-two-arms")`,
  };
}

/** tasks/ 的最小读数（id / status / goal_ac）。`null` = 读不到任务 store（⛔ 不当「没有任务」用）。 */
export interface TaskFactLite {
  id: string;
  status: string | null;
  goalAc: string | null;
}

/** 读 tasks/*.md 的三个字段。解析走 `gate-script-base.readFrontmatter`（共享解析器，⛔ 不写第二份
 *  YAML 解析）；目录读不到返回 `null`（硬规则 3b：读不懂 ≠ 空集合）。 */
export function readTaskFactsSync(root: string): TaskFactLite[] | null {
  const dir = path.join(root, "tasks");
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.endsWith(".md") && !f.startsWith("."));
  } catch {
    return null;
  }
  const out: TaskFactLite[] = [];
  for (const f of files) {
    const fm = readFrontmatter(path.join(dir, f));
    if (!fm) continue;
    out.push({
      id: f.slice(0, -".md".length),
      status: typeof fm.status === "string" ? fm.status.trim() : null,
      goalAc: typeof fm.goal_ac === "string" ? fm.goal_ac.trim() : null,
    });
  }
  return out;
}

/** 0.005 → "0.50%"；读不懂 ⇒ "NOT-EVALUATED"（⛔ 不渲染成 0%）。 */
function pctOf(v: number | null | undefined): string {
  return typeof v === "number" && Number.isFinite(v) ? `${(v * 100).toFixed(2)}%` : "NOT-EVALUATED";
}

/** 截断一段逐字理由，避免把一份 artifact 的整段散文抄进 carrier。 */
function quote(text: unknown, max = 220): string | null {
  if (typeof text !== "string") return null;
  const t = text.replace(/\s+/g, " ").trim();
  if (!t) return null;
  return t.length <= max ? t : `${t.slice(0, max - 1)}…`;
}

function joinReasons(v: unknown): string | null {
  if (!Array.isArray(v)) return null;
  const parts = v.map((x) => quote(x, 160)).filter((x): x is string => x !== null);
  return parts.length ? parts.join("; ") : null;
}

/** 一项数值字段，读不懂就是 null（⛔ 不补 0）。实现 = kernel leaf `finite-number.ts`（finding
 *  `number-narrower-fifteen-sites`），本地名 `numOf` 只是读数标签。 */

/** artifact 的结论字段（adopted / maintain / 其它 ⇒ null）。 */
function conclusionOf(v: unknown): "adopted" | "maintain" | null {
  return v === "adopted" || v === "maintain" ? v : null;
}

/** The `{}` default is this projection's own contract (its call sites chain `.field` on the result);
 *  the GUARD is not — it comes from the kernel leaf (`finding asrecord-pair`). */
function objOf(v: unknown): Record<string, any> {
  return (recordOrNull(v) ?? {}) as Record<string, any>;
}

/**
 * 十个实验的 artifact 契约 —— 每条只做「把 artifact 自己记录的结论/读数投影出来」。
 * ⛔ 每条 `read` 都不得把「artifact 没记录」补成 maintain：那会让一份被删空的 artifact 仍然读成
 * 「读到且维持」。没有结论 ⇒ `conclusion:null`，由 `buildExperiments` 记进 notEvaluated。
 */
export const EXPERIMENT_SPECS: readonly ExperimentSpec[] = [
  {
    ac: "AC-957",
    name: "EXEC-PROFILE",
    artifact: "docs/analysis/execution-throughput-profile-72h.json",
    read: (raw) => {
      const d = objOf(raw);
      const window = objOf(d.window);
      const projects = Array.isArray(d.projects) ? d.projects.length : null;
      if (projects === null || numOf(window.hours) === null) {
        return { conclusion: null, reason: null, effect: null };
      }
      return {
        conclusion: "maintain",
        effect: null,
        reason:
          `baseline profile only: ${projects} projects over ${window.hours}h of staged latency; it measures the ` +
          `baseline and changes no production behaviour, so it records no A/B effect reading to adopt`,
      };
    },
  },
  {
    ac: "AC-958",
    name: "DISPATCH-GAP",
    artifact: "docs/analysis/dispatch-gap-72h.json",
    read: (raw) => {
      const d = objOf(raw);
      const t = objOf(d.threshold);
      const pe = numOf(t.upliftPoint);
      const cl = numOf(t.ci95LowAcrossProjects);
      if (typeof t.proceedToEventDispatch !== "boolean") return { conclusion: null, reason: null, effect: null };
      return {
        conclusion: t.proceedToEventDispatch ? "adopted" : "maintain",
        effect: pe !== null && cl !== null ? { pointEstimate: pe, ciLow: cl } : null,
        reason:
          `poll-zero counterfactual: dispatch-rate uplift ${pctOf(pe)} with bootstrap 95% CI low ${pctOf(cl)} ` +
          `over ${objOf(d.counterfactual).pollZero?.evaluatedProjects ?? "?"} projects — below the goal's ` +
          `+10% / CI>0 bar, so production defaults are not changed`,
      };
    },
  },
  {
    ac: "AC-959",
    name: "SELECTOR-FASTPATH",
    artifact: "docs/analysis/selector-fastpath-replay.json",
    read: (raw) => {
      const d = objOf(raw);
      const th = objOf(d.throughput);
      const c = conclusionOf(th.decision);
      if (c === null) return { conclusion: null, reason: null, effect: null };
      return {
        conclusion: c,
        effect: null,
        reason:
          `fast path is implemented and replayed but NOT enabled (production_default_switched=` +
          `${th.production_default_switched === true}); no tasks/h reading exists, so no effect is claimed — ` +
          `${quote(th.reason) ?? "no reason recorded"}`,
      };
    },
  },
  {
    ac: "AC-960",
    name: "EARLY-GATE",
    artifact: "docs/analysis/early-gate-replay.json",
    read: (raw) => {
      const d = objOf(raw);
      const added = objOf(objOf(d.verdictEquivalence).addedWallTimeMs);
      const perRed = objOf(objOf(d.avoidedWork).perRedRound);
      if (numOf(added.p95) === null) return { conclusion: null, reason: null, effect: null };
      return {
        conclusion: "maintain",
        effect: null,
        reason:
          `replay only: it avoids ${perRed.shellInvocations?.value ?? "?"} shell invocations and ` +
          `${perRed.testExecutions?.value ?? "?"} test executions per red round, and adds wall P95 ` +
          `${added.p95}ms against a ${added.budgetP95 ?? "?"}ms budget; it records no tasks/h A/B effect reading`,
      };
    },
  },
  {
    ac: "AC-961",
    name: "PROMPT-COMPACT",
    artifact: "docs/analysis/prompt-compact-replay.json",
    read: (raw) => {
      const d = objOf(raw);
      const s = objOf(d.summary);
      const c = conclusionOf(s.decision);
      if (c === null) return { conclusion: null, reason: null, effect: null };
      return {
        conclusion: c,
        effect: null,
        reason:
          `token reduction P50 ${numOf(objOf(s.tokens).p50ReductionPct) ?? "?"}% / P95 ` +
          `${numOf(objOf(s.tokens).p95ReductionPct) ?? "?"}% over ${numOf(objOf(s.samples).total) ?? "?"} prompts; ` +
          `tokens are not the goal's tasks/h metric — ${joinReasons(s.reasons) ?? "no reason recorded"}`,
      };
    },
  },
  {
    ac: "AC-962",
    name: "EVENT-DISPATCH",
    artifact: "docs/analysis/event-dispatch-replay.json",
    read: (raw) => {
      const d = objOf(raw);
      const sw = objOf(d.production_switch);
      const t = objOf(objOf(d.ab_tasks_h).threshold);
      const pe = numOf(t.upliftPoint);
      const cl = numOf(t.ci95LowAcrossProjects);
      const c = conclusionOf(sw.verdict);
      if (c === null) return { conclusion: null, reason: null, effect: null };
      return {
        conclusion: c,
        effect: pe !== null && cl !== null ? { pointEstimate: pe, ciLow: cl } : null,
        reason:
          `event wake mode was measured but not switched (production_switch.default=${sw.default ?? "?"}): ` +
          `tasks/h uplift ${pctOf(pe)} with bootstrap 95% CI low ${pctOf(cl)} does not clear +10% / CI>0 — ` +
          `${quote(sw.reason) ?? "no reason recorded"}`,
      };
    },
  },
  {
    ac: "AC-963",
    name: "SHELL-BENCH",
    artifact: "docs/analysis/shell-exec-bench.json",
    read: (raw) => {
      const d = objOf(raw);
      const s = objOf(d.summary);
      if (numOf(s.measured) === null || numOf(s.maintain) === null) {
        return { conclusion: null, reason: null, effect: null };
      }
      return {
        // 该 artifact 记录的是**逐调用点**的决策，不是单个实验级的 adoption 结论 ⇒ conclusion:null。
        conclusion: null,
        effect: null,
        reason:
          `${s.measured} call sites measured: ${s.candidates ?? "?"} candidate, ${s.maintain} maintain, ` +
          `${s.notEvaluated ?? "?"} not-evaluated, ${Array.isArray(d.implementedCallSiteChanges) ? d.implementedCallSiteChanges.length : "?"} ` +
          `implemented call-site change(s) — no global replacement, so no experiment-level effect is claimed`,
      };
    },
  },
  {
    ac: "AC-964",
    name: "SUITE-PARALLEL",
    artifact: "docs/analysis/suite-parallel-ab.json",
    read: (raw) => {
      const d = objOf(raw);
      const dec = objOf(d.ac5_decision);
      const c = conclusionOf(dec.conclusion);
      if (c === null) return { conclusion: null, reason: null, effect: null };
      const gate = objOf(dec.wall_p95_gate);
      return {
        conclusion: c,
        effect: null,
        reason:
          `wall P95 improvement ${numOf(gate.improvement_pct) ?? "?"}% against the ${quote(gate.required, 60) ?? "?"} ` +
          `gate and PSI worsened=${dec.psi_worsened === true}; the tasks/h gate is not evaluated ` +
          `(${quote(objOf(d.tasks_h).reason, 120) ?? "no reason recorded"}), so no effect is claimed`,
      };
    },
  },
  {
    ac: "AC-965",
    name: "FLEET-CONCURRENCY",
    artifact: "docs/analysis/fleet-concurrency-scan.json",
    read: (raw) => {
      const d = objOf(raw);
      const rec = objOf(d.recommendation);
      const c = conclusionOf(rec.action);
      if (c === null) return { conclusion: null, reason: null, effect: null };
      return {
        conclusion: c,
        effect: null,
        reason:
          `recommendation=${rec.action}: ${joinReasons(rec.reasons) ?? "no reason recorded"}; ` +
          `${Array.isArray(d.notEvaluated) ? d.notEvaluated.length : "?"} layer(s) not evaluated ` +
          `(⛔ a not-evaluated layer is not read as a pass)`,
      };
    },
  },
  {
    ac: "AC-966",
    name: "META-INCREMENTAL",
    artifact: "docs/analysis/meta-incremental-replay.json",
    read: (raw) => {
      const d = objOf(raw);
      const c = conclusionOf(d.verdict);
      if (c === null) return { conclusion: null, reason: null, effect: null };
      return {
        conclusion: c,
        effect: null,
        reason: `verdict=${d.verdict}: ${joinReasons(d.maintainReasons) ?? "no reason recorded"}`,
      };
    },
  },
];

export interface ExperimentsOptions {
  root: string;
  /** 任务 store 的读数；缺省 = 从 `root/tasks` 现读。`null` = 读不到（⛔ 不当「没有任务」用）。 */
  taskFacts?: TaskFactLite[] | null;
  /** AC-984 的两臂读数（baseline / candidate 各自的 `evaluated` + 速率）。缺省 ⇒ 对账 `"not-computable"`
   *  （⛔ 不当作已对账，也⛔ 不因此把整个 experiments 块降级 —— 那会撞坏「experiments 独立于主指标样本地板」）。 */
  baselineArm?: ExperimentsArmInput | null;
  candidateArm?: ExperimentsArmInput | null;
}

/**
 * 逐个实验派生处置。纯读（tasks/ + docs/analysis/*.json），不写任何文件。
 *
 * 判据顺序（写进 carrier 的 `definitions`，⛔ 与实现不得分叉）：
 *   ① artifact 读不到 ⇒ 该实验**没有证据** ⇒ maintain + 具名 reason；块 `evaluated:false`（缺证据必须可区分）。
 *   ② artifact 记录 A/B 读数且达标（点估计 ≥ +10% 且 CI 下界 >0）⇒ 只能 adopted，且载体任务必须 `done`。
 *   ③ artifact 记录 maintain 但读数达标 / 记录 adopted 但读数不达标 ⇒ **自相矛盾** ⇒ `evaluated:false` + 具名 reason。
 *   ④ 其余（读数不达标或无读数）⇒ maintain，reason 逐字引用 artifact 自己记录的理由。
 *   ⑤ AC-984：每条 adopted 的 `evidence.pointEstimate` 必须与时下两臂重算的 `rel` 符号一致；非有限数 ⇒
 *      `accepted-with-non-numeric-evidence`，`>0` 而 `rel<=0` ⇒ `adopted-sign-flip-vs-two-arms`，两者都是
 *      **具名 not-evaluated**（⛔ 不静默改写成 maintain）。`rel` 不可计算 ⇒ `armReconciliation:"not-computable"`
 *      （未评估态，⛔ 不是已对账，也⛔ 不把块降级）。
 */
export function buildExperiments(opts: ExperimentsOptions): ExperimentsBlock {
  const root = path.resolve(opts.root);
  const taskFacts = opts.taskFacts === undefined ? readTaskFactsSync(root) : opts.taskFacts;
  const entries: ExperimentDispositionEntry[] = [];
  const notEvaluated: { ac: string; reason: string }[] = [];
  const reconciled = reconcileArmsAgainstBaseline(opts.baselineArm, opts.candidateArm);
  const armFields = {
    armReconciliation: reconciled.state,
    armReconciliationReason: reconciled.reason,
    armRelativeImprovement: reconciled.rel,
  } as const;

  const blockReason = (reason: ReasonToken, detail: string): ExperimentsBlock => ({
    evaluated: false,
    reason,
    detail,
    adoptionBar: EXPERIMENT_ADOPTION_BAR,
    entries,
    notEvaluated,
    summary: {
      experiments: entries.length,
      adopted: entries.filter((e) => e.disposition === "adopted").length,
      maintain: entries.filter((e) => e.disposition === "maintain").length,
    },
    ...armFields,
  });

  // 任务 store 读不到 ⇒ 载体任务无法解析 ⇒ 十条实验的处置都不可派生。⛔ 不把它们写成 maintain：
  // 那正是「读不到」与「读到且维持」同形（硬规则 3b）。
  if (taskFacts === null) {
    for (const spec of EXPERIMENT_SPECS) notEvaluated.push({ ac: spec.ac, reason: "experiment-task-store-unreadable" });
    return blockReason(
      REASON.experimentsTaskStoreUnreadable,
      "tasks/ cannot be read, so no experiment's carrier task (goal_ac) can be resolved; the disposition set is NOT evaluated",
    );
  }

  // 声明的实验集合必须与 EXPERIMENT_ACS 逐字一致（两处都写死会漂移；这里让漂移当场红）。
  const specAcs = EXPERIMENT_SPECS.map((s) => s.ac);
  if (specAcs.length !== EXPERIMENT_ACS.length || specAcs.some((ac) => !EXPERIMENT_ACS.includes(ac))) {
    for (const ac of EXPERIMENT_ACS) notEvaluated.push({ ac, reason: "experiment-spec-set-mismatch" });
    return blockReason(
      REASON.experimentsSpecSetMismatch,
      `EXPERIMENT_SPECS (${specAcs.join(",")}) is not the declared experiment set (${EXPERIMENT_ACS.join(",")})`,
    );
  }

  for (const spec of EXPERIMENT_SPECS) {
    // 载体选择：一个实验 AC 可以有**多条**合法载体任务（后续「真实生产 exposure」任务同样声明
    // `goal_ac: AC-9xx`）。AC-967 的既定判据是「**至少有一条** goal_ac 关联任务到达 done」
    // （`plugin/scripts/goal-driver.ts` 的 acCarrierGate 就是这么判的），所以 done 的那一条才是给
    // 处置背书、且 #② 的「读数必须锚定 done 载体」能用的那一条。
    // ⛔ 只按 id 字典序取第一条会把一条**尚未落地**的后续任务报成该实验的载体（实测 triple：
    // AC-959 `gap-prompt-selector-realworld`(todo) < `gap-selector-fastpath-deterministic-replay`(done)、
    // AC-960 `gap-early-gate-net-benefit`(todo) < `…-ratchet-import-boundary`(done)、
    // AC-966 `gap-meta-cost-decomposition`(todo) < `…-finding-fingerprint`(done)）——于是
    // `carrierStatus` 读成 `todo` 而实验其实早已由 done 载体交付。
    // ⇒ 先取 done（仍按 id 排序 ⇒ 确定性），没有 done 载体时退回字典序第一条 —— 那条仍然是它自己的
    //   真实 status（⛔ e8 负控的 `ready` 不被读成 done，⛔ 不伪造「有 done 载体」）。
    const declaredCarriers = taskFacts.filter((t) => t.goalAc === spec.ac).sort((a, b) => a.id.localeCompare(b.id));
    const carrier = declaredCarriers.find((t) => t.status === "done") ?? declaredCarriers[0] ?? null;
    const anchor = carrier
      ? `carrier task ${carrier.id} (status ${JSON.stringify(carrier.status)})`
      : `no task declares goal_ac: ${spec.ac}`;
    const base = {
      ac: spec.ac,
      name: spec.name,
      artifact: spec.artifact,
      artifactGeneratedAt: null as string | null,
      carrierTaskId: carrier?.id ?? null,
      carrierStatus: carrier?.status ?? null,
    };

    // ① 证据读不到 ⇒ 该实验没有证据可采纳。记 maintain + 具名 reason，但块 evaluated:false。
    let raw: string;
    try {
      raw = fs.readFileSync(path.join(root, spec.artifact), "utf8");
    } catch (e) {
      const reason = `experiment-artifact-missing: ${spec.artifact} (${(e as Error).message})`;
      notEvaluated.push({ ac: spec.ac, reason });
      entries.push({
        ...base,
        disposition: "maintain",
        reason: `no A/B evidence: ${spec.artifact} cannot be read — an experiment with no evidence ends as maintain (GOAL-918)`,
        artifactRead: false,
      });
      continue;
    }
    let doc: unknown;
    try {
      doc = JSON.parse(raw);
    } catch (e) {
      const reason = `experiment-artifact-corrupt: ${spec.artifact} (${(e as Error).message})`;
      notEvaluated.push({ ac: spec.ac, reason });
      entries.push({
        ...base,
        disposition: "maintain",
        reason: `no A/B evidence: ${spec.artifact} is not valid JSON — an experiment with no evidence ends as maintain (GOAL-918)`,
        artifactRead: false,
      });
      continue;
    }
    const generatedAt = typeof objOf(doc).generatedAt === "string" ? (objOf(doc).generatedAt as string) : null;

    const evidence = spec.read(doc);
    const effect = evidence.effect;
    const clears =
      effect !== null &&
      Number.isFinite(effect.pointEstimate) &&
      effect.pointEstimate >= EXPERIMENT_ADOPTION_BAR.pointEstimate &&
      Number.isFinite(effect.ciLow) &&
      effect.ciLow > EXPERIMENT_ADOPTION_BAR.ciLow;
    const reading = effect ? `pointEstimate=${effect.pointEstimate}, ciLow=${effect.ciLow}` : "no A/B effect reading";
    // AC-967: `carrier` above is the done claimant when one exists, so this is "ANY claimant done".
    const carrierDone = carrier !== null && carrier.status === "done";

    // ② 读数达标 ⇒ 只能 adopted，且读数必须锚定一个 done 的载体任务（AC-976 ③）。
    if (clears) {
      if (evidence.conclusion === "maintain") {
        const reason = `${spec.ac}: artifact records maintain while its own reading (${reading}) clears the +10% / CI>0 bar — the disposition contradicts its evidence and is NOT evaluated`;
        notEvaluated.push({ ac: spec.ac, reason });
        entries.push({
          ...base,
          artifactGeneratedAt: generatedAt,
          artifactRead: true,
          disposition: "maintain",
          reason,
        });
        continue;
      }
      if (!carrierDone) {
        const reason = `${spec.ac}: reading (${reading}) clears the bar but ${anchor} is not done, so the reading is not anchored to a landed task`;
        notEvaluated.push({ ac: spec.ac, reason });
        entries.push({
          ...base,
          artifactGeneratedAt: generatedAt,
          artifactRead: true,
          disposition: "maintain",
          reason: `reading clears the bar but ${anchor} is not done — an unanchored reading cannot be adopted`,
        });
        continue;
      }
      entries.push({
        ...base,
        artifactGeneratedAt: generatedAt,
        artifactRead: true,
        disposition: "adopted",
        evidence: { taskId: carrier!.id, pointEstimate: effect!.pointEstimate, ciLow: effect!.ciLow },
      });
      continue;
    }

    // ③ artifact 声称 adopted 却没有达标的读数 ⇒ 自相矛盾（与 ② 的镜像）。
    if (evidence.conclusion === "adopted") {
      const reason = `${spec.ac}: artifact records adopted but its reading (${reading}) does not clear the +10% / CI>0 bar — adoption is not licensed`;
      notEvaluated.push({ ac: spec.ac, reason });
      entries.push({
        ...base,
        artifactGeneratedAt: generatedAt,
        artifactRead: true,
        disposition: "maintain",
        reason,
      });
      continue;
    }

    // ④ 其余 ⇒ maintain，理由逐字引用 artifact 自己记录的那一条。
    if (evidence.reason === null) {
      const reason = `${spec.ac}: artifact records neither a conclusion nor a substantive reason — maintain is not a trash bin`;
      notEvaluated.push({ ac: spec.ac, reason });
      entries.push({
        ...base,
        artifactGeneratedAt: generatedAt,
        artifactRead: true,
        disposition: "maintain",
        reason,
      });
      continue;
    }
    entries.push({
      ...base,
      artifactGeneratedAt: generatedAt,
      artifactRead: true,
      disposition: "maintain",
      reason: `${spec.name} ${anchor}: ${evidence.reason}`,
    });
  }

  // ── AC-984: the write-face arm-sign reconciliation ──
  // An adopted disposition claims the experiment cleared its bar; that claim must not survive a sign flip
  // in the carrier's OWN two arms (the aggregate went negative while the entry still says adopted). `rel`
  // is recomputed from the PUBLISHED arms, never from the bootstrap's derived pointEstimate. ⛔ Never
  // rewrite adopted→maintain: that would disguise a self-contradiction as a reasoned maintain.
  if (reconciled.state === "reconciled") {
    const rel = reconciled.rel as number;
    const baselineRate = opts.baselineArm?.acceptedLandedTasksPerHour as number;
    const candidateRate = opts.candidateArm?.acceptedLandedTasksPerHour as number;
    for (const entry of entries) {
      if (entry.disposition !== "adopted") continue;
      const pe = entry.evidence?.pointEstimate;
      if (typeof pe !== "number" || !Number.isFinite(pe)) {
        notEvaluated.push({
          ac: entry.ac,
          reason:
            `${entry.ac}: ${REASON.adoptedNonNumericEvidence} — the adopted disposition carries ` +
            `evidence.pointEstimate=${JSON.stringify(pe ?? null)}, which is not a finite number, so its sign ` +
            `cannot be reconciled against the carrier's own two arms`,
        });
        continue;
      }
      if (pe > 0 && !(rel > 0)) {
        notEvaluated.push({
          ac: entry.ac,
          reason:
            `${entry.ac}: ${REASON.adoptedSignFlipVsTwoArms} — adopted on evidence.pointEstimate=${pe} while ` +
            `the carrier's own two arms give ${(rel * 100).toFixed(2)}% ` +
            `(baseline ${baselineRate} → candidate ${candidateRate} tasks/h), so the adopted disposition ` +
            `outlived a sign flip in the arms`,
        });
      }
    }
  }

  const complete = notEvaluated.length === 0 && entries.length === EXPERIMENT_ACS.length;
  if (complete) {
    return {
      evaluated: true,
      reason: null,
      detail: null,
      adoptionBar: EXPERIMENT_ADOPTION_BAR,
      entries,
      notEvaluated,
      summary: {
        experiments: entries.length,
        adopted: entries.filter((e) => e.disposition === "adopted").length,
        maintain: entries.filter((e) => e.disposition === "maintain").length,
      },
      ...armFields,
    };
  }
  return blockReason(
    REASON.experimentsNotEvaluated,
    `${notEvaluated.length} experiment(s) not evaluated: ${notEvaluated.map((n) => `${n.ac} (${n.reason})`).join(" | ")}`,
  );
}

// ── goal-level outcome (AC-981 / GOAL-918's own conclusion) ─────────────────────────────────────
//
// AC-976 records ONE disposition per experiment; the goal itself had no record, so a fully evaluated
// main metric plus failing ACs could sit in the carrier with nothing saying what the goal concluded.
// `goalOutcome` is that record, and it is a READING on three axes:
//
//   · `notMet`    — the AC ids still `status: active` under the goal, read from `goals/*.md` at EVERY
//                   build (⛔ never a frozen list, ⛔ not carried over from the last carrier);
//   · `verdict`   — `achieved` only when the exit condition holds AND nothing is left active;
//                   `not-achieved` only when the bootstrap interval lies ENTIRELY below +10%;
//                   `continue` for everything else (incl. "exit condition met but ACs remain");
//   · `evaluated` — three-state (硬规则 3b): `goals/` unreadable or the main metric not fully
//                   evaluated ⇒ `false` + a named reason, NEVER `true` with a null verdict;
//   · `guardrailViolations` — the SAME block's MEASURED `fail` arms, named at the goal level
//                   (AC-986). `inputs.guardrailBreaches` already carried them, but a reader of the
//                   conclusion alone could not see that quality collapsed while the reason quoted
//                   only the CI — the goal record now reconciles with its own carrier.
//
// The derivation rule is published verbatim in `method.goalOutcome.rule` (same discipline as
// `method.experiments`): a judge/implementation drift must be visible as a diff between the two.

export const GOAL_OUTCOME_VERDICTS = ["achieved", "continue", "not-achieved"] as const;
export type GoalOutcomeVerdict = (typeof GOAL_OUTCOME_VERDICTS)[number];

/** One `goals/AC-*.md` frontmatter reading. A field the file does not declare is `null` (⛔ not ""). */
export interface GoalAcFact {
  id: string;
  goal: string | null;
  status: string | null;
  /** The AC's own criterion command, or `null` when the record declares none (or declares an empty
   *  one). Read with the SHARED YAML parser because `criterion` is a folded multi-line scalar —
   *  `readFrontmatter`'s line reader stops at its first colon and would hand back a 37-character
   *  fragment that still looks like a criterion (硬规则 3b: a truncated read must not share a shape
   *  with a real one). */
  criterion: string | null;
}

/** Read `goals/AC-*.md` → `{id, goal, status, criterion}`. The scalar facts (id/goal/status) keep
 *  the line reader the ⑤d staleness gate already consumes, so that gate's population cannot shift;
 *  only `criterion` needs the YAML parse. An unreadable `goals/` directory answers `null` — 硬规则 3b:
 *  "cannot read the AC set" must not share a shape with "no AC is active". */
export function readGoalAcFactsSync(root: string): GoalAcFact[] | null {
  const dir = path.join(root, "goals");
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.startsWith("AC-") && f.endsWith(".md"));
  } catch {
    return null;
  }
  const out: GoalAcFact[] = [];
  for (const f of files) {
    const fm = readFrontmatter(path.join(dir, f));
    if (!fm) continue;
    const declaredId = typeof fm.id === "string" ? fm.id.trim() : "";
    out.push({
      id: declaredId || f.slice(0, -".md".length),
      goal: typeof fm.goal === "string" ? fm.goal.trim() : null,
      status: typeof fm.status === "string" ? fm.status.trim() : null,
      criterion: readGoalAcCriterion(path.join(dir, f)),
    });
  }
  return out;
}

/** The `criterion` scalar of ONE goal record, or `null` when it declares none / cannot be parsed
 *  (⛔ never the empty string: "no criterion" and "a criterion that is blank" are the same fact
 *  here, and neither may read as a runnable command). */
function readGoalAcCriterion(file: string): string | null {
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch {
    return null;
  }
  try {
    const { frontmatter } = parseYamlFrontmatter(raw) as { frontmatter: Record<string, unknown> };
    const c = frontmatter?.criterion;
    return typeof c === "string" && c.trim() !== "" ? c : null;
  } catch {
    return null;
  }
}

// ── AC-987 · achieved ACs the SAME carrier's guardrail block refutes ────────────────────────────
//
// WHY the field exists. AC-981's `notMet` is the set of ACs still `status: active`: the goal-level
// conclusion could therefore only ever say "these promises are outstanding". An AC recorded
// `achieved` whose own criterion FAILS against this carrier is the opposite defect — the goal claims
// it is met while the carrier it was met against now contradicts it (measured 2026-12-15T11:28Z:
// AC-973 `achieved`, its criterion exit 1 on four breached guardrail arms, `notMet` naming none).
// Folding it INTO `notMet` is not a fix: that field is compared set-for-set against the live
// `status: active` set by the refresh routine's ⑤d gate, so a refuted-achieved id there would read
// as staleness and force a re-measure every round. Hence a SEPARATE field, `contradictedAchieved`,
// with `notMet` unchanged.
//
// WHAT "refuted" is measured as. An achieved GOAL-918 AC whose criterion is DECIDED BY this carrier
// — the criterion must name the guardrail block and read the carrier document — is RUN against the
// document being produced; a real `fail` verdict names it. ⛔ Never inferred from "the guardrails are
// unsatisfied": that would also name a reconciliation criterion (AC-986) which PASSES exactly while
// the guards are red, i.e. it would name an AC the carrier does not refute.
//
// The scope predicate is deliberately the same pair the shipped AC-987 criterion applies (word
// `guardrails` ∧ the carrier path): a criterion that is not decided by this carrier's guards is not
// evidence about it, and running every achieved AC's criterion would be the goal store's I5 sweep
// (~38s/round) transplanted into every producer build.
//
// ⛔ AND THE SCOPE PAIR ALONE IS NOT ENOUGH — the reading's own CONSUMER carries both tokens. AC-987
// (achieved) checks that `goalOutcome.contradictedAchieved` reconciles with the achieved ACs; to do
// that its criterion both names `guardrails` and reads the carrier document, so a token-pair scope
// selects it. It then cannot run: the draft it would be judged on is the one THIS build is
// computing, whose `contradictedAchieved` is still `null` ⇒ its own `exit 3` ⇒ the whole reading
// goes `evaluated:false` ⇒ the published field is `null` ⇒ the consumer exits 3 again, forever
// (measured 2026-12-15: candidates `[AC-973,AC-986,AC-987]`, field null for three rounds). A
// criterion that READS the field this reading produces is downstream of it and can never be an
// input to it — that is the structural exclusion below, not an id special-case.

/** The carrier document, relative to the workspace root — what a guardrail-decided criterion reads. */
export const CARRIER_DOC_REL = path.posix.join(".quay", "throughput-ab.json");

/** The token a criterion must carry to be decided by the carrier's GUARDRAIL block. */
export const GUARDRAIL_BLOCK_TOKEN = "guardrails";

/** The goal-level field THIS reading produces. A criterion that names it is a CONSUMER of the
 *  reading, so it is excluded from the candidate set: judging it here would run it against a draft
 *  whose field is still the `null` this build is computing (see the header note). */
export const CONTRADICTED_ACHIEVED_FIELD = "contradictedAchieved";

/** The achieved GOAL-918 ACs this build must MEASURE: their own criterion is decided by the
 *  carrier's guardrail block AND is not a consumer of the field being produced. Sorted by id so the
 *  published array is order-stable. */
export function selectContradictedAchievedCandidates(facts: GoalAcFact[] | null): GoalAcFact[] {
  if (facts === null) return [];
  return facts
    .filter((f) => f.goal === GOAL_ID && f.status === "achieved")
    .filter((f) => typeof f.criterion === "string" && f.criterion.trim() !== "")
    .filter((f) => (f.criterion as string).indexOf(CONTRADICTED_ACHIEVED_FIELD) < 0)
    .filter(
      (f) =>
        (f.criterion as string).indexOf(GUARDRAIL_BLOCK_TOKEN) >= 0 &&
        (f.criterion as string).indexOf(CARRIER_DOC_REL) >= 0,
    )
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

/** The carried reading: WHICH achieved ACs the guardrail block refutes, or a NAMED refusal. */
export interface ContradictedAchievedReading {
  /** `true` iff EVERY candidate criterion was run and answered a real pass/fail. */
  evaluated: boolean;
  /** The ids whose criterion was measured `fail`. `null` iff `evaluated` is false (硬规则 3b: an
   *  unmeasured set must not share the empty array's shape — `[]` says "measured, none refuted"). */
  ids: string[] | null;
  /** Why the reading could not be made (`null` when evaluated). */
  detail: string | null;
}

/** The reading for a build that did not (and cannot) measure it — never `[]`. */
export function contradictedAchievedNotMeasured(detail: string): ContradictedAchievedReading {
  return { evaluated: false, ids: null, detail };
}

/** A workspace the candidate criteria run in: the REAL root, overlaid with the carrier document
 *  being produced. The producer never writes the live carrier (the refresh routine spawns it with
 *  `--no-write` and promotes the stdout itself), so running a criterion with cwd=`root` would judge
 *  the PREVIOUS carrier — a stale reading published as if it were this build's. Symlinking every
 *  other entry keeps non-carrier-relative inputs (the repo's own files) resolvable, so a criterion
 *  is judged on its real substrate and not on a bare temp directory. Returns `null` + a named reason
 *  when the overlay cannot be built. */
function buildCarrierOverlayWorkspace(
  root: string,
  doc: unknown,
): { dir: string; cleanup: () => void } | { error: string } {
  let dir: string;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-contradicted-achieved-"));
  } catch (e) {
    return { error: `cannot create the criterion workspace: ${(e as Error).message}` };
  }
  const cleanup = () => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {
      /* a leaked temp dir must not turn a measured reading into a failure */
    }
  };
  try {
    for (const name of fs.readdirSync(root)) {
      if (name === ".quay") continue;
      fs.symlinkSync(path.join(root, name), path.join(dir, name));
    }
    fs.mkdirSync(path.join(dir, ".quay"), { recursive: true });
    const quayDir = path.join(root, ".quay");
    if (fs.existsSync(quayDir)) {
      for (const name of fs.readdirSync(quayDir)) {
        // ⛔ the document under judgement is the OVERLAY's own copy — never the live carrier.
        if (name === path.basename(CARRIER_DOC_REL)) continue;
        fs.symlinkSync(path.join(quayDir, name), path.join(dir, ".quay", name));
      }
    }
    fs.writeFileSync(path.join(dir, CARRIER_DOC_REL), `${JSON.stringify(doc, null, 2)}\n`);
  } catch (e) {
    cleanup();
    return { error: `cannot build the criterion workspace overlay: ${(e as Error).message}` };
  }
  return { dir, cleanup };
}

/** Run every candidate's criterion against `doc` and publish the ids that answer `fail`.
 *
 *  Three-state on purpose (硬规则 3b): a candidate whose criterion times out / cannot be spawned /
 *  is not runnable / declares `exit 3` / is refused by the capability judge makes the WHOLE reading
 *  `evaluated:false` with a named id — folding it into "not refuted" would assert something about a
 *  criterion nobody evaluated. */
export function evaluateContradictedAchieved(opts: {
  root: string;
  facts: GoalAcFact[] | null;
  doc: unknown;
}): ContradictedAchievedReading {
  const root = path.resolve(opts.root);
  if (opts.facts === null) {
    return contradictedAchievedNotMeasured(
      `${path.join(root, "goals")} cannot be enumerated, so the achieved ACs under ${GOAL_ID} are unknown`,
    );
  }
  const candidates = selectContradictedAchievedCandidates(opts.facts);
  // A MEASURED empty set: no achieved AC under the goal is decided by this carrier's guardrail
  // block, so nothing can be (or is) refuted. ⛔ Not the same shape as "we could not look".
  if (candidates.length === 0) return { evaluated: true, ids: [], detail: null };

  const workspace = buildCarrierOverlayWorkspace(root, opts.doc);
  if ("error" in workspace) return contradictedAchievedNotMeasured(workspace.error);
  const timeout = resolveAcceptanceTimeout(undefined);
  const refuted: string[] = [];
  const prevGuard = process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
  process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = "1";
  try {
    for (const candidate of candidates) {
      const criterion = candidate.criterion as string;
      const refusal = capabilityRefusalAt(criterion, workspace.dir, root);
      if (refusal !== null) {
        return contradictedAchievedNotMeasured(
          `${candidate.id}: criterion refused as ${String(refusal.capability)} (${capabilityRefusalReason(refusal)})`,
        );
      }
      const result = runAcceptance({
        command: criterion,
        cwd: workspace.dir,
        timeoutMs: timeout.timeoutMs,
        timeoutKnob: timeoutKnobHint(timeout),
      });
      const verdict = verdictFromAcceptance(result);
      if (verdict.verdict === "fail") refuted.push(candidate.id);
      else if (verdict.verdict === "not-evaluated") {
        return contradictedAchievedNotMeasured(`${candidate.id}: ${verdict.reason}`);
      }
    }
  } finally {
    if (prevGuard === undefined) delete process.env[GOAL_ACCEPTANCE_ACTIVE_ENV];
    else process.env[GOAL_ACCEPTANCE_ACTIVE_ENV] = prevGuard;
    workspace.cleanup();
  }
  return { evaluated: true, ids: refuted.sort(), detail: null };
}


// ── AC-992 · the `continue` budget (a hold carries its own expiry) ───────────────────────────────
//
// `continue` is the verdict for every reading that does not (yet) decide the goal: the CI crosses the
// threshold, the ratio is not computable, the arms are not capacity-comparable, or the exit condition
// holds while ACs remain active. Those are legitimate HOLDING readings — and an unbounded hold has
// exactly the same shape on the carrier as an ongoing measurement. AC-992's origin measured the
// consequence: one recommendation was emitted 26 consecutive rounds while nothing adjudicated it.
//
// The budget is carried FORWARD through the carrier itself: this build reads the incumbent carrier
// document's own `continueBudget.consecutiveRounds`, and when that incumbent also read `continue` it
// publishes `prior + 1`. The live carrier document is the ONLY retained chain of published rounds
// (each refresh overwrites it), so ⛔ a counter stored anywhere else would be a second, silently
// diverging history. A chain that restarts (a non-`continue` incumbent, no incumbent, an unreadable
// one) is NAMED in `continueBudget.detail` — a reset must be visible as a reset.
//
// `CONTINUE_BUDGET_MAX_ROUNDS` is a SAFETY NET, not a tuned value (硬规则 4 推论一): it counts CARRIER
// PUBLICATIONS, not wall-clock. The refresh routine publishes at most once per
// DEFAULT_INTERVAL_MINUTES=120m and at least once per DEFAULT_MAX_AGE_HOURS=6h
// (throughput-ab-refresh-routine.ts), so 8 publications is >=16h of unadjudicated hold at the fastest
// cadence and ~48h at the slowest — longer than one working day of "still running", and far shorter
// than the 26-round hold this criterion came from.
//
// ⛔ THE EXPIRY IS A VERDICT, NOT A SENTENCE IN `reason` (gap-ac992-continue-budget-expiry-disposition).
// The first implementation of this budget kept publishing `verdict:"continue"` past the ceiling and
// only wrote "a disposition is required now" into the prose. That is unobservable on the artifact —
// "kept" and "not kept" shared one shape, so nothing could act on it (硬规则 9), and the actual
// observed consequence was the same `continue` re-published round after round while AC-992's
// criterion reddened on the carrier. The ladder below therefore READS the budget: inside the ceiling
// `continue`; past it `not-achieved` (a value of AC-981's closed set) whose reason separates "the hold
// expired" from "a negative effect was measured".
export const CONTINUE_BUDGET_MAX_ROUNDS = 8;

/** The incumbent carrier document's goal-level reading — the chain the continue budget rides on.
 *  `evaluated:false` is a NAMED state (absent / unreadable / no block), never folded into either
 *  "the prior round was continue" or "it was not": 硬规则 3b. */
export interface PriorGoalOutcomeReading {
  /** `true` iff an incumbent carrier document was read AND carried a readable `goalOutcome` object. */
  evaluated: boolean;
  /** The incumbent's own `goalOutcome.verdict` (`null` when unreadable / not a string). */
  verdict: string | null;
  /** The incumbent's own `continueBudget.consecutiveRounds`; `null` when it carried none (a carrier
   *  written before AC-992) or when the field is not a non-negative integer. */
  consecutiveRounds: number | null;
  /** AC-1100: the incumbent's own `goalOutcome.dispositionBudget` — the SAME incumbent document, the
   *  SAME read, so the two budgets cannot ride two different histories. `null` ⇔ the incumbent
   *  published no `dispositionBudget` object at all (a non-`not-achieved` carrier, or one written
   *  before AC-1100); `unreadable` ⇔ it published one whose two integers are not usable. 硬规则 3b:
   *  "published none" and "published something unusable" are different facts and both are named. */
  disposition: PriorDispositionReading | null;
  /** WHY the chain could not be read / could not be carried (`null` when it was). */
  detail: string | null;
}

/** AC-1100's half of the incumbent reading — the `not-achieved` re-measurement chain. */
export type PriorDispositionReading =
  | {
      state: "readable";
      /** The draft GOAL the incumbent's own budget named (`null` when it named none). */
      draftGoalId: string | null;
      consecutiveRounds: number;
    }
  | { state: "unreadable"; detail: string };

/** The reading for a caller that did not read an incumbent — a NAMED state, so a build that never
 *  looked cannot be confused with one that looked and found a non-`continue` round. */
export const PRIOR_GOAL_OUTCOME_NOT_READ: PriorGoalOutcomeReading = {
  evaluated: false,
  verdict: null,
  consecutiveRounds: null,
  disposition: null,
  detail: "this build did not read an incumbent carrier document (no prior round was available)",
};

/** Read the INCUMBENT published carrier's `goalOutcome` (`<root>/.quay/throughput-ab.json`). Pure fs
 *  READ — never writes, and the path is the module's own `CARRIER_DOC_REL`, so the reader and the
 *  producer's documented write target cannot drift apart. */
export function readPriorGoalOutcomeSync(root: string): PriorGoalOutcomeReading {
  const file = path.join(path.resolve(root), CARRIER_DOC_REL);
  let raw: string;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (e) {
    const code = (e as NodeJS.ErrnoException).code ?? (e as Error).message;
    return {
      evaluated: false,
      verdict: null,
      consecutiveRounds: null,
      disposition: null,
      detail: `no readable incumbent carrier at ${file} (${code})`,
    };
  }
  let doc: unknown;
  try {
    doc = JSON.parse(raw);
  } catch (e) {
    return {
      evaluated: false,
      verdict: null,
      consecutiveRounds: null,
      disposition: null,
      detail: `the incumbent carrier at ${file} is not parseable JSON (${(e as Error).message})`,
    };
  }
  const block = doc && typeof doc === "object" ? (doc as { goalOutcome?: unknown }).goalOutcome : undefined;
  if (!block || typeof block !== "object") {
    return {
      evaluated: false,
      verdict: null,
      consecutiveRounds: null,
      disposition: null,
      detail: `the incumbent carrier at ${file} carries no goalOutcome block (written before AC-981, or foreign)`,
    };
  }
  const b = block as { verdict?: unknown; continueBudget?: unknown; dispositionBudget?: unknown };
  const verdict = typeof b.verdict === "string" ? b.verdict : null;
  const budget =
    b.continueBudget && typeof b.continueBudget === "object"
      ? (b.continueBudget as { consecutiveRounds?: unknown })
      : null;
  const rawRounds = budget ? budget.consecutiveRounds : undefined;
  const consecutiveRounds =
    typeof rawRounds === "number" && Number.isInteger(rawRounds) && rawRounds >= 0 ? rawRounds : null;
  return {
    evaluated: true,
    verdict,
    consecutiveRounds,
    disposition: readPriorDispositionBudget(b.dispositionBudget),
    detail:
      verdict === "continue" && consecutiveRounds === null
        ? "the incumbent carrier read continue but carried no readable continueBudget (written before AC-992); its own round is counted once"
        : null,
  };
}

/** AC-1100: the incumbent's `goalOutcome.dispositionBudget`, read from the SAME block the continue
 *  chain is read from (one document, one read — ⛔ two reads could see two histories). `null` ⇔ no
 *  object was published at all; `unreadable` ⇔ one was published but its round count is not a usable
 *  non-negative integer. The two states must not collapse into "the chain restarts here" silently:
 *  the derivation names each (see `deriveDispositionBudget`). Pure. */
function readPriorDispositionBudget(raw: unknown): PriorDispositionReading | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw !== "object" || Array.isArray(raw)) {
    return { state: "unreadable", detail: `goalOutcome.dispositionBudget is ${Array.isArray(raw) ? "an array" : typeof raw}, not an object` };
  }
  const d = raw as { draftGoalId?: unknown; consecutiveRounds?: unknown };
  const rounds = d.consecutiveRounds;
  if (typeof rounds !== "number" || !Number.isInteger(rounds) || rounds < 0) {
    return {
      state: "unreadable",
      detail: `goalOutcome.dispositionBudget carries consecutiveRounds=${JSON.stringify(rounds ?? null)}, which is not a non-negative integer`,
    };
  }
  return {
    state: "readable",
    draftGoalId: typeof d.draftGoalId === "string" ? d.draftGoalId : null,
    consecutiveRounds: rounds,
  };
}

/** AC-992: the expiry reading a `continue` verdict carries. */
export interface ContinueBudget {
  /** Consecutive published rounds whose `goalOutcome.verdict` is `continue`, INCLUDING this one. */
  consecutiveRounds: number;
  /** The ceiling this round is judged against (`CONTINUE_BUDGET_MAX_ROUNDS`). */
  maxConsecutiveRounds: number;
  /** `carried-forward` — the incumbent also read `continue` and its own budget advanced this round;
   *  `fresh` — the chain starts at this round. */
  source: "carried-forward" | "fresh";
  /** NAMED reason for a restart / an uncounted incumbent (`null` when the chain advanced cleanly). */
  detail: string | null;
}

/** Derive this round's budget from the incumbent reading. Pure. */
export function deriveContinueBudget(prior: PriorGoalOutcomeReading): ContinueBudget {
  if (!(prior.evaluated && prior.verdict === "continue")) {
    return {
      consecutiveRounds: 1,
      maxConsecutiveRounds: CONTINUE_BUDGET_MAX_ROUNDS,
      source: "fresh",
      detail: prior.evaluated
        ? `the incumbent carrier's goalOutcome.verdict is ${JSON.stringify(prior.verdict)} — the hold starts at this round`
        : (prior.detail ?? PRIOR_GOAL_OUTCOME_NOT_READ.detail),
    };
  }
  // An incumbent that read continue but carried no budget contributes ONE round (its own): the
  // rounds before AC-992 were not counted, so claiming more would invent history.
  const priorRounds = prior.consecutiveRounds === null ? 1 : prior.consecutiveRounds;
  return {
    consecutiveRounds: priorRounds + 1,
    maxConsecutiveRounds: CONTINUE_BUDGET_MAX_ROUNDS,
    source: "carried-forward",
    detail: prior.detail === null ? null : `${prior.detail}; the incumbent's own round is counted once`,
  };
}

/** AC-992's expiry predicate — ONE spelling, read by both the carrier's prose (`continueBudgetClause`)
 *  and the verdict ladder (`buildGoalOutcome`), so "the carrier says the hold expired" and "the verdict
 *  acts on an expired hold" cannot drift into two comparisons. The disposition consumer mirrors this
 *  comparison (`isContinueBudgetExhausted` in throughput-ab-refresh-routine.ts); ⛔ it cannot be
 *  imported here — that module imports THIS one. */
function isContinueBudgetExpired(b: ContinueBudget): boolean {
  return b.consecutiveRounds > b.maxConsecutiveRounds;
}

/** The hold's expiry, said on the carrier's own prose (AC-992). Inside the ceiling it is a READING
 *  ("3/8 consecutive continue rounds"); past it the expiry IS the conclusion the carrier records, so
 *  the same clause names the disposition now required AND says that the hold expiring is ⛔ not a
 *  measured negative effect (the effect readings in `inputs` are unchanged by it). */
export function continueBudgetClause(b: ContinueBudget): string {
  if (isContinueBudgetExpired(b)) {
    return (
      `; continueBudget ${b.consecutiveRounds} > ${b.maxConsecutiveRounds} — the hold has EXPIRED: ` +
      `${b.consecutiveRounds} consecutive published carriers read continue against a ceiling of ` +
      `${b.maxConsecutiveRounds} and no recorded adjudication extends it. ⛔ The hold EXPIRING is not a ` +
      `measured negative effect (the effect readings are unchanged); what expired is the measurement ` +
      `hold, so a disposition is required now: record not-achieved, retire the outstanding AC set, or ` +
      `raise the ceiling with a recorded adjudication`
    );
  }
  return `; continueBudget ${b.consecutiveRounds}/${b.maxConsecutiveRounds} consecutive continue rounds`;
}

// ── AC-1100 · the `not-achieved` DISPOSITION budget (a settled negative names its adjudicator) ──
//
// AC-992 bounded the `continue` HOLD. It said nothing about what happens AFTER the hold expires: the
// verdict becomes `not-achieved` and `continueBudget` goes `null` on that very round, so the one
// reading that could bound the repetition is removed exactly when repetition starts. The measured
// shape (2026-12-29T00:50Z carrier): `goalOutcome.verdict="not-achieved"` with a reason quoting a
// −28.72% relative effect and four active ACs, and NOTHING on the artifact saying who was deciding
// it or how many times it had already been concluded. A settled negative re-measured round after
// round is then indistinguishable from a measurement still in progress (硬规则 3b / 9).
//
// So a `not-achieved` verdict carries `dispositionBudget` = {draftGoalId, consecutiveRounds,
// maxConsecutiveRounds, source, detail}:
//
//   · `draftGoalId` NAMES the adjudication — read ONLY from a `goals/GOAL-*.md` record that is
//     `status: draft` and whose own frontmatter `subjectGoal` names this goal. That is the RECORD'S
//     OWN persistent back-link (`GOAL_RECORD_SUBJECT_GOAL_FIELD`, the field
//     `derivePendingAdjudication` ② already reads): ⛔ never an id scraped out of a title or a
//     sentence — a re-worded restatement of the same adjudication would then read as a new case
//     (exactly the duplication gap-meta-derivependingadjudication removed). ⛔ No new adjudication
//     carrier is introduced: `.quay/meta-driver-round.jsonl` AND the goal records already are it.
//   · `consecutiveRounds` rides the SAME chain as `continueBudget` — the incumbent carrier document
//     is the ONLY retained chain of published rounds (each refresh overwrites it), so a counter kept
//     anywhere else would be a second, silently diverging history. The chain continues only while
//     `draftGoalId` is unchanged; a different/absent/unreadable incumbent chain restarts at 1 and
//     NAMES its cause (`source:"fresh"` + `detail`), ⛔ never a silent round 1.
//   · the ceiling is a SAFETY NET, not a tuned value (硬规则 4 推论一): it counts CARRIER PUBLICATIONS
//     on the same cadence AC-992's derivation already used (the refresh routine publishes at most
//     once per DEFAULT_INTERVAL_MINUTES=120m and at least once per DEFAULT_MAX_AGE_HOURS=6h), so the
//     two budgets need the SAME number of publications to mean "longer than a working day of
//     repetition". Hence it IS `CONTINUE_BUDGET_MAX_ROUNDS` (⛔ no freshly invented constant).
//   · ⛔ A published carrier NEVER carries `consecutiveRounds > maxConsecutiveRounds`. At the ceiling
//     the round is not a new counted round: the publication is REFUSED (by
//     `throughput-ab-refresh-routine.ts`, which computes with `--no-write` and only then decides to
//     write) and reported as a named `awaiting-adjudication` state. The carrier therefore stops at M
//     with `source:"ceiling-reached"` + a `detail` that SAYS SO — ⛔ not a quietly truncated counter
//     (that would hide the repetition inside a number) and ⛔ not an M+1 publication that only the
//     criterion catches.
export const DISPOSITION_BUDGET_MAX_ROUNDS = CONTINUE_BUDGET_MAX_ROUNDS;

/** The draft GOAL records `goals/` says are adjudicating THIS goal — read from the RECORD'S OWN
 *  `subjectGoal` back-link field (the same spelling `meta-goal-outcome-disposition.ts` uses, imported
 *  so the two readers cannot drift). Reader-side three-state: `evaluated:false` + `detail` when
 *  `goals/` cannot be enumerated (硬规则 3b — "no adjudicator" and "cannot read the goal store" must
 *  not share a shape). */
export interface DraftAdjudicationReading {
  evaluated: boolean;
  /** The draft GOAL ids whose frontmatter `subjectGoal` names this goal, ASCENDING. `[]` is the
   *  MEASURED "nobody is adjudicating it"; `null` is "could not read" (`evaluated:false`). */
  draftGoalIds: string[] | null;
  detail: string | null;
}

/** The reading for a caller that did not read `goals/` — a NAMED state, never a silent `[]`. */
export const DRAFT_ADJUDICATION_NOT_READ: DraftAdjudicationReading = {
  evaluated: false,
  draftGoalIds: null,
  detail: "this build did not read the draft GOAL records (no goals/ reading was taken)",
};

const DRAFT_GOAL_RECORD_RE = /^GOAL-[0-9]+$/;

/** Read `goals/GOAL-*.md` and keep the ones that are `status: draft` AND whose frontmatter
 *  `subjectGoal` is this goal. Pure fs READ; ⛔ never parses titles/prose. */
export function readDraftAdjudicationSync(root: string): DraftAdjudicationReading {
  const dir = path.join(path.resolve(root), "goals");
  let files: string[];
  try {
    files = fs.readdirSync(dir).filter((f) => f.startsWith("GOAL-") && f.endsWith(".md"));
  } catch (e) {
    return {
      evaluated: false,
      draftGoalIds: null,
      detail: `${dir} cannot be enumerated (${(e as Error).message}), so no draft GOAL can be named`,
    };
  }
  const ids: string[] = [];
  for (const f of files) {
    const fm = readFrontmatter(path.join(dir, f));
    if (!fm) continue;
    const id = typeof fm.id === "string" ? fm.id.trim() : "";
    if (id === "" || !DRAFT_GOAL_RECORD_RE.test(id)) continue;
    if (typeof fm.status !== "string" || fm.status.trim() !== "draft") continue;
    const link = fm[GOAL_RECORD_SUBJECT_GOAL_FIELD];
    if (typeof link !== "string" || link.trim() !== GOAL_ID) continue;
    ids.push(id);
  }
  ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return { evaluated: true, draftGoalIds: ids, detail: null };
}

/** AC-1100: the disposition reading a `not-achieved` verdict carries. */
export interface DispositionBudget {
  /** The draft GOAL adjudicating this negative — `null` ⇔ `goals/` names no draft record for this
   *  goal (a MEASURED absence: a settled negative nobody is deciding, which AC-1100's criterion
   *  reds on BY DESIGN — ⛔ never a synthesised id). */
  draftGoalId: string | null;
  /** Published rounds concluding `not-achieved` on the SAME draft GOAL, INCLUDING this one. Never
   *  exceeds `maxConsecutiveRounds` (the ceiling round says `source:"ceiling-reached"`). */
  consecutiveRounds: number;
  maxConsecutiveRounds: number;
  /** `carried-forward` — the incumbent concluded on the SAME draft GOAL and its own budget advanced
   *  this round; `fresh` — the chain starts here (named cause); `ceiling-reached` — the budget is
   *  spent, this is NOT a new counted round and the publication of another one is refused. */
  source: "carried-forward" | "fresh" | "ceiling-reached";
  /** NAMED reason for a restart / an unusable incumbent / the ceiling (`null` when it advanced cleanly). */
  detail: string | null;
}

/** The adjudicator this round names: the HIGHEST draft GOAL id whose record links to this goal.
 *  Deterministic, and the same "latest wins, ties by id" reading `derivePendingAdjudication` uses —
 *  two open drafts both naming the goal is a real state (GOAL-919 and GOAL-922 both did), and the
 *  carrier must name ONE of them reproducibly rather than the first directory entry. */
function pickDraftAdjudicator(draft: DraftAdjudicationReading): string | null {
  if (!draft.evaluated || draft.draftGoalIds === null || draft.draftGoalIds.length === 0) return null;
  return draft.draftGoalIds[draft.draftGoalIds.length - 1];
}

/** Derive this round's disposition budget from the incumbent reading + the draft adjudication.
 *  Pure. */
export function deriveDispositionBudget(
  prior: PriorGoalOutcomeReading,
  draft: DraftAdjudicationReading,
): DispositionBudget {
  const max = DISPOSITION_BUDGET_MAX_ROUNDS;
  const draftGoalId = pickDraftAdjudicator(draft);
  const fresh = (detail: string): DispositionBudget => ({
    draftGoalId,
    consecutiveRounds: 1,
    maxConsecutiveRounds: max,
    source: "fresh",
    detail,
  });
  if (draftGoalId === null) {
    return fresh(
      draft.evaluated
        ? `goals/ names no status:draft GOAL record whose frontmatter ` +
          `${GOAL_RECORD_SUBJECT_GOAL_FIELD} is ${GOAL_ID} — the negative verdict has NO named adjudicator` +
          ` (the chain starts at this round)`
        : (draft.detail ?? DRAFT_ADJUDICATION_NOT_READ.detail),
    );
  }
  const p = prior.disposition;
  if (p === null) {
    return fresh(
      prior.evaluated
        ? `the incumbent carrier's goalOutcome.verdict is ${JSON.stringify(prior.verdict)} and it published no ` +
          `dispositionBudget (written before AC-1100, or concluded something other than not-achieved) — the ` +
          `chain starts at this round on ${draftGoalId}`
        : (prior.detail ?? PRIOR_GOAL_OUTCOME_NOT_READ.detail),
    );
  }
  if (p.state === "unreadable") {
    return fresh(`${p.detail} — the chain cannot be carried, so it restarts at this round on ${draftGoalId}`);
  }
  if (p.draftGoalId !== draftGoalId) {
    return fresh(
      `the incumbent carrier's dispositionBudget names draft GOAL ${JSON.stringify(p.draftGoalId)} while ` +
        `goals/ now names ${draftGoalId} — a different adjudication took the negative, so its chain starts at ` +
        `this round (the incumbent's ${p.consecutiveRounds} round(s) belong to the other adjudication)`,
    );
  }
  const next = p.consecutiveRounds + 1;
  if (next > max) {
    return {
      draftGoalId,
      // ⛔ NOT `next`: a published carrier may never carry a count past its own ceiling (that is the
      // shape AC-1100's criterion reds on). The refusal is NAMED instead of hidden in the number.
      consecutiveRounds: max,
      maxConsecutiveRounds: max,
      source: "ceiling-reached",
      detail:
        `${draftGoalId} has concluded this negative for ${p.consecutiveRounds} consecutive published rounds, ` +
        `which is the ceiling of ${max}: this round is NOT a new counted round, its publication is refused ` +
        `(the refresh routine stops re-measuring and reports awaiting-adjudication), and only a recorded ` +
        `adjudication on ${draftGoalId} can start a new chain`,
    };
  }
  return { draftGoalId, consecutiveRounds: next, maxConsecutiveRounds: max, source: "carried-forward", detail: null };
}

/** The disposition budget, said on the carrier's own prose (AC-1100) — so a reader of the reason alone
 *  sees who is deciding the negative and how much of the budget is left. */
export function dispositionBudgetClause(b: DispositionBudget): string {
  if (b.source === "ceiling-reached") {
    return (
      `; dispositionBudget ${b.consecutiveRounds}/${b.maxConsecutiveRounds} EXHAUSTED on ` +
      `${b.draftGoalId ?? "NO named draft GOAL"} — the re-measurement budget for this settled negative is ` +
      `spent, so no further round is published; the carrier reports awaiting-adjudication until ` +
      `${b.draftGoalId ?? "a draft GOAL"} records a decision`
    );
  }
  const restart = b.detail === null ? "" : ` (${b.detail})`;
  return (
    `; dispositionBudget ${b.consecutiveRounds}/${b.maxConsecutiveRounds} consecutive not-achieved rounds ` +
    `adjudicated by ${b.draftGoalId ?? "NO named draft GOAL"}${restart}`
  );
}

/** The readings the verdict was derived from — every number the carrier published, so a verdict can
 *  be re-checked without re-reading the arms. */
export interface GoalOutcomeInputs {
  goal: string;
  /** The ids still active under the goal (`null` = the AC set could not be read). */
  activeAcs: string[] | null;
  baselineRate: number | null;
  ciLow: number | null;
  ciHigh: number | null;
  pointEstimate: number | null;
  relativeImprovement: number | null;
  relativeCiLow: number | null;
  relativeCiHigh: number | null;
  exitThreshold: number;
  /** `null` when the exit condition could not be judged (main metric not fully evaluated). */
  exitConditionMet: boolean | null;
  guardrailsEvaluated: boolean;
  /** The guardrail names whose MEASURED verdict is `fail` (sorted). */
  guardrailBreaches: string[];
  /** AC-983's attribution gate, restated on the goal-level reading: `true` ⇔ the effect this verdict
   *  is derived from was withheld from the carrier because the two arms are not capacity-comparable.
   *  ⛔ derived from the SAME `verdict` the publishing sites read, never re-judged here. */
  capacityConfounded: boolean;
  /** WHY `contradictedAchieved` is `null` (`null` when the reading was made) — the named half of the
   *  three-state reading, so "unmeasured" always carries its cause (硬规则 3b). */
  contradictedAchievedDetail: string | null;
}

export interface GoalOutcomeBlock {
  /** Three-state: `false` carries a NAMED `reason` and never a verdict (硬规则 3b). */
  evaluated: boolean;
  goal: string;
  /** One of `GOAL_OUTCOME_VERDICTS`; `null` iff `evaluated:false`. */
  verdict: GoalOutcomeVerdict | null;
  /** Every AC still active under the goal. `null` = the AC set could not be read (`[]` would read as
   *  "nothing is outstanding" — a different state). */
  notMet: string[] | null;
  /** The guardrail arms whose MEASURED verdict is `fail`, sorted — the carrier's own quality side,
   *  named on the goal-level conclusion (AC-986). `null` = the guardrails could not be measured
   *  (`[]` would read as "no violation" — 硬规则 3b; a different state that AC-986's criterion
   *  already refuses upstream when `guardrails.evaluated` is false). */
  guardrailViolations: string[] | null;
  /** The ACHIEVED GOAL-918 ACs whose own guardrail criterion this build measured `fail` (AC-987),
   *  sorted. A SEPARATE field from `notMet` on purpose: `notMet` stays exactly the `status: active`
   *  set, which is what the refresh routine's ⑤d gate compares set-for-set — a refuted-achieved id
   *  there would read as staleness and force a re-measure every round, and the goal-level conclusion
   *  would still not be able to SAY that an achieved AC is contradicted. `null` = the reading could
   *  not be made (硬规则 3b; `[]` is the MEASURED "no achieved AC is refuted"). */
  contradictedAchieved: string[] | null;
  /** AC-983's attribution gate, published on the goal-level conclusion too: `true` ⇔ the effect keys
   *  this verdict would be read from are ABSENT from this carrier (the arms are not comparable), so the
   *  conclusion may state GOAL-918's standing but ⛔ never that the change produced the difference. */
  capacityConfounded: boolean;
  /** AC-992: the hold's expiry reading — an OBJECT iff `verdict === "continue"`, `null` on
   *  `achieved` / `not-achieved` / a refusal (no hold exists to budget). An unbounded `continue` and
   *  an ongoing measurement must not share one shape on the carrier. */
  continueBudget: ContinueBudget | null;
  /** AC-1100: the settled negative's adjudication reading — an OBJECT iff `verdict ===
   *  "not-achieved"`, `null` on `continue` / `achieved` / a refusal (there is no settled negative to
   *  dispose of). It names the draft GOAL deciding the negative and carries the bounded
   *  `(consecutiveRounds, maxConsecutiveRounds)` pair, so "a settled negative being re-measured" and
   *  "a measurement still in progress" cannot share one shape. BOTH not-achieved origins — the
   *  measured-negative branch and AC-992's expired-hold branch — publish THIS one derived value
   *  (⛔ never a second derivation: two judges of one budget would drift silently). */
  dispositionBudget: DispositionBudget | null;
  /** Reading-derived prose when evaluated; the NAMED refusal token when not evaluated. */
  reason: string | null;
  /** The refusal's specifics (`null` when evaluated). */
  detail: string | null;
  inputs: GoalOutcomeInputs;
}

export interface GoalOutcomeOptions {
  root: string;
  goalFacts: GoalAcFact[] | null;
  /** The carrier's own `evaluated` (baseline ∧ anchor ∧ candidate ∧ bootstrap) — ONE predicate, so
   *  the goal-level record cannot call the main metric readable when the carrier does not. */
  mainMetricEvaluated: boolean;
  /** The frozen baseline's published rate; `relative*` readings divide by it (the AC-974 口径). */
  baselineRate: number | null;
  bootstrap: BootstrapResult;
  guardrails: GuardrailsBlock;
  /** AC-987 — the reading `evaluateContradictedAchieved` made for THIS build. OMITTED ⇒ the field is
   *  published as `null` with a named detail: "this caller did not measure it" is a real state and
   *  must not borrow the empty array's shape. */
  contradictedAchieved?: ContradictedAchievedReading;
  /** AC-983's attribution gate for THIS build. OMITTED ⇒ `false` (a caller that does not know about the
   *  gate is a carrier written before it existed, and the goal-level block says so by publishing the
   *  field as `false` rather than by omitting it — omission would make the two indistinguishable). */
  capacityConfounded?: boolean;
  /** AC-992: the incumbent carrier's own reading, taken by the caller (the derivation stays pure).
   *  OMITTED ⇒ `PRIOR_GOAL_OUTCOME_NOT_READ`, and a `continue` verdict starts the chain at 1 with
   *  that absence NAMED in `continueBudget.detail` — never a silent "round 1". */
  priorGoalOutcome?: PriorGoalOutcomeReading;
  /** AC-1100: WHICH draft GOAL record is adjudicating this goal, taken by the caller from
   *  `goals/GOAL-*.md` frontmatter (the derivation stays pure). OMITTED ⇒
   *  `DRAFT_ADJUDICATION_NOT_READ`, and a `not-achieved` verdict then names NO adjudicator with the
   *  absence NAMED in `dispositionBudget.detail` — never a silent null. */
  draftAdjudication?: DraftAdjudicationReading;
}

/** Derive the goal-level conclusion from readings only. Pure (no fs/git): the AC set is passed in by
 *  `buildGoalOutcome`'s caller, which reads it at build time. */
export function buildGoalOutcome(opts: GoalOutcomeOptions): GoalOutcomeBlock {
  const goal = GOAL_ID;
  const baseRate = numOf(opts.baselineRate);
  const ciLow = numOf(opts.bootstrap.ciLow);
  const ciHigh = numOf(opts.bootstrap.ciHigh);
  const pointEstimate = numOf(opts.bootstrap.pointEstimate);
  const asRatioOfBaseline = (v: number | null): number | null =>
    v !== null && baseRate !== null && baseRate > 0 ? v / baseRate : null;
  const relativeImprovement = asRatioOfBaseline(pointEstimate);
  const relativeCiLow = asRatioOfBaseline(ciLow);
  const relativeCiHigh = asRatioOfBaseline(ciHigh);
  const guardrailBreaches = (Object.entries(opts.guardrails.verdicts) as [string, GuardrailVerdict][])
    .filter(([, v]) => v === "fail")
    .map(([k]) => k)
    .sort();
  // AC-986: the goal-level conclusion publishes the SAME reading at the top level. `null` when the
  // guards were not measured — `[]` is a measurement ("every arm stayed inside its bound"), and the
  // two must not share a shape (硬规则 3b). Derived from `verdicts` ONLY, never from a second count.
  const guardrailViolations = opts.guardrails.evaluated ? guardrailBreaches : null;
  // AC-987: the achieved-AC reading is INDEPENDENT of the verdict — it is published on every path
  // (including both refusals) exactly like `guardrailViolations`, so a refused conclusion cannot
  // hide that an AC the goal already claims as met is refuted by this carrier. An absent option is
  // `null` + a NAMED detail, ⛔ never `[]`.
  const contradictedAchievedReading: ContradictedAchievedReading =
    opts.contradictedAchieved ??
    contradictedAchievedNotMeasured("this caller did not measure the achieved-AC refutation reading");
  const contradictedAchieved = contradictedAchievedReading.evaluated
    ? (contradictedAchievedReading.ids ?? []).map(String).sort()
    : null;
  const contradictedAchievedDetail = contradictedAchievedReading.evaluated
    ? null
    : (contradictedAchievedReading.detail ??
      "the achieved-AC refutation reading was not evaluated and carries no reason");
  // AC-983's attribution gate, restated here from the carrier's OWN declaration: a verdict derived from
  // a withheld effect would let the goal-level conclusion announce an achievement the carrier just said
  // it could not attribute (the same defect one layer up).
  const capacityConfounded = opts.capacityConfounded === true;
  // AC-992: the hold's expiry, carried on the incumbent carrier's own budget. Derived for every
  // evaluated path and PUBLISHED only on `continue` (see the Interface note); a refusal has no hold.
  const continueBudget = deriveContinueBudget(opts.priorGoalOutcome ?? PRIOR_GOAL_OUTCOME_NOT_READ);
  // AC-1100: the settled negative's adjudication + its bounded re-measurement budget. ONE derived
  // value, read by BOTH not-achieved origins below (the measured-negative branch and the
  // expired-hold branch) through the single publication point at the return — a second derivation
  // at either site would be a second judge of one budget and the two would drift silently.
  const dispositionBudget = deriveDispositionBudget(
    opts.priorGoalOutcome ?? PRIOR_GOAL_OUTCOME_NOT_READ,
    opts.draftAdjudication ?? DRAFT_ADJUDICATION_NOT_READ,
  );
  // AC-992: `continue` is publishable ONLY inside its ceiling. Past the ceiling the expiry is itself
  // the conclusion the carrier must record, so every holding branch below publishes THIS value instead
  // of a hard-coded `continue` — the expiry is read in the same place the reason is written, so the
  // verdict can never lag the prose (the defect this task exists for). The disposition value is
  // `not-achieved`, a member of AC-981's closed set: ⛔ not a claim that a negative effect was measured
  // — the reason says the HOLD expired and that the effect readings are unchanged.
  const holdVerdict: GoalOutcomeVerdict = isContinueBudgetExpired(continueBudget) ? "not-achieved" : "continue";
  const active =
    opts.goalFacts === null
      ? null
      : opts.goalFacts
          .filter((f) => f.goal === goal && f.status === "active")
          .map((f) => f.id)
          .sort();
  // The exit condition, verbatim from `method.goalOutcome.rule`. A `null` reading anywhere makes it
  // UNJUDGEABLE (null) only when the carrier's own `evaluated` says so; inside an evaluated carrier
  // the readings are numbers and `false` is a real negative.
  // AC-983: a confounded effect cannot satisfy an exit condition it is not allowed to attribute to the
  // change, so the gate is one more conjunct — ⛔ NOT a rewritten verdict after the fact.
  const exitConditionMet = !opts.mainMetricEvaluated
    ? null
    : opts.bootstrap.evaluated &&
      ciLow !== null &&
      ciLow > 0 &&
      relativeImprovement !== null &&
      relativeImprovement >= GOAL918_EXIT_THRESHOLD &&
      opts.guardrails.evaluated &&
      guardrailBreaches.length === 0 &&
      !capacityConfounded;

  const inputs: GoalOutcomeInputs = {
    goal,
    activeAcs: active,
    baselineRate: baseRate,
    ciLow,
    ciHigh,
    pointEstimate,
    relativeImprovement,
    relativeCiLow,
    relativeCiHigh,
    exitThreshold: GOAL918_EXIT_THRESHOLD,
    exitConditionMet,
    guardrailsEvaluated: opts.guardrails.evaluated,
    guardrailBreaches,
    capacityConfounded,
    contradictedAchievedDetail,
  };
  const refusal = (reason: ReasonToken, detail: string, notMet: string[] | null): GoalOutcomeBlock => ({
    evaluated: false,
    goal,
    verdict: null,
    notMet,
    // The guardrail reading is INDEPENDENT of the refusal: it is still published (null when the
    // guards were not measured), so a refused conclusion cannot hide a measured quality collapse.
    guardrailViolations,
    // …and so is the achieved-AC refutation reading (AC-987): a refused verdict is not a reason to
    // stop saying that an AC the goal already claims as met no longer holds.
    contradictedAchieved,
    // …and so is the attribution gate (AC-983): a refused conclusion is not a reason to stop saying
    // that the effect readings it would have used were withheld.
    capacityConfounded,
    // AC-992: a refusal carries no verdict, so there is no hold to budget — `null`, not a fabricated
    // round-1 reading (the refusal's own `reason` is the named state).
    continueBudget: null,
    // AC-1100: a refusal carries no verdict, so there is no settled negative to dispose of — `null`,
    // ⛔ not a fabricated adjudication pointer (the refusal's own `reason` is the named state).
    dispositionBudget: null,
    reason,
    detail,
    inputs,
  });

  // ① The AC set itself could not be read: `notMet` is `null`, not `[]` — a fabricated empty list
  //    would make "nothing outstanding" indistinguishable from "unreadable".
  if (active === null) {
    return refusal(
      REASON.goalAcSetUnreadable,
      `${path.join(path.resolve(opts.root), "goals")} cannot be enumerated, so the AC set still active under ` +
        `${goal} is unknown; no verdict is derived from an unreadable AC set`,
      null,
    );
  }
  // ② The main metric is not fully evaluated: no verdict (硬规则 3b — a not-evaluated carrier must
  //    not read as a recorded conclusion). The AC reading we DID get stays published.
  if (!opts.mainMetricEvaluated) {
    return refusal(
      REASON.goalOutcomeMainMetricNotEvaluated,
      `the main metric is not fully evaluated (carrier.evaluated=false), so ${goal}'s exit condition ` +
        `cannot be judged; ${active.length} ACs remain active: ${active.length ? active.join(", ") : "none"}`,
      active,
    );
  }

  const activeList = active.length ? active.join(", ") : "none";
  let verdict: GoalOutcomeVerdict;
  let reason: string;
  if (exitConditionMet === true && active.length === 0) {
    verdict = "achieved";
    reason =
      `relative improvement ${pctOf(relativeImprovement)} with bootstrap 95% CI [${pctOf(relativeCiLow)}, ` +
      `${pctOf(relativeCiHigh)}] clears the ${exitThresholdLabel()} exit condition ` +
      `(ciLow=${formatNum(ciLow)} > 0), every guardrail is inside its bound, and no ${goal} AC remains active`;
  } else if (capacityConfounded) {
    // AC-983's gate, one layer up. The carrier has WITHHELD the effect keys because the two arms are not
    // capacity-comparable; a conclusion that then read the verdict off that effect (in either direction)
    // would announce an attribution the carrier itself just declined to make. "continue" is the honest
    // reading: the A/B is inconclusive BECAUSE the arms are confounded — named, not implied. AC-992: like
    // every holding branch, this one reads `holdVerdict` — an expired hold publishes `not-achieved` here
    // too, and the clause says the expiry (not the withheld effect) is what concluded the round.
    verdict = holdVerdict;
    reason =
      `the two arms are not capacity-comparable, so this carrier withholds the throughput effect ` +
      `(effectiveCapacity.attribution.withheld=true) and ${goal}'s exit condition is ⛔ judged against an ` +
      `effect that is not attributable to the change — the A/B is confounded, not measured ` +
      `(capacityConfounded=true, ciLow=${formatNum(ciLow)}, relative CI [${pctOf(relativeCiLow)}, ` +
      `${pctOf(relativeCiHigh)}], withheld reading kept in attribution.raw); ` +
      `${active.length} ACs remain active: ${activeList}` +
      continueBudgetClause(continueBudget);
  } else if (exitConditionMet === false && relativeCiHigh !== null && relativeCiHigh < GOAL918_EXIT_THRESHOLD) {
    verdict = "not-achieved";
    reason =
      `relative improvement ${pctOf(relativeImprovement)}, bootstrap 95% CI [${pctOf(relativeCiLow)}, ` +
      `${pctOf(relativeCiHigh)}] lies entirely below the ${exitThresholdLabel()} exit condition` +
      (guardrailViolations !== null && guardrailViolations.length > 0
        ? `; ${guardrailViolations.length} guardrail(s) breach their bound (${guardrailViolations.join(", ")})`
        : "") +
      `; ${active.length} ACs remain active: ${activeList}`;
  } else {
    // AC-992: the holding branch. Inside the ceiling this is `continue`; past it `holdVerdict` is
    // `not-achieved` and the clause appended below names the expiry — the verdict and the prose are
    // derived from ONE reading, so no round can say "the hold is exhausted" while still publishing
    // `continue` (the pre-fix shape, which AC-992's criterion reddened round after round).
    verdict = holdVerdict;
    if (exitConditionMet === true) {
      reason =
        `exit condition met (ciLow=${formatNum(ciLow)} > 0, relative improvement ${pctOf(relativeImprovement)} ` +
        `with 95% CI [${pctOf(relativeCiLow)}, ${pctOf(relativeCiHigh)}], guardrails satisfied) but ` +
        `${active.length} ACs remain active: ${activeList} — the goal is not achieved while its own ACs are outstanding`;
    } else if (relativeCiHigh === null) {
      reason =
        `the bootstrap 95% CI upper bound cannot be expressed relative to the baseline rate ` +
        `(baseline.acceptedLandedTasksPerHour=${formatNum(baseRate)}), so the interval's position against ` +
        `${exitThresholdLabel()} is not computable; ${active.length} ACs remain active: ${activeList}`;
    } else if (guardrailBreaches.length > 0) {
      reason =
        `the main metric's ratio reading is ${pctOf(relativeImprovement)} with 95% CI [${pctOf(relativeCiLow)}, ` +
        `${pctOf(relativeCiHigh)}], but ${guardrailBreaches.length} guardrail(s) breach their bound ` +
        `(${guardrailBreaches.join(", ")}) and ${active.length} ACs remain active: ${activeList}`;
    } else {
      reason =
        `bootstrap 95% CI [${pctOf(relativeCiLow)}, ${pctOf(relativeCiHigh)}] does not lie entirely below the ` +
        `${exitThresholdLabel()} exit condition (relative CI high ${pctOf(relativeCiHigh)} >= ` +
        `${pctOf(GOAL918_EXIT_THRESHOLD)}), ` +
        `so the A/B is inconclusive; ${active.length} ACs remain active: ${activeList}`;
    }
    // AC-992: every holding reading carries its expiry. Inside the ceiling that clause is the round
    // count; past it the clause names the disposition the expired hold now requires — and `holdVerdict`
    // above already published `not-achieved` for it, so the prose cannot outrun the verdict.
    reason += continueBudgetClause(continueBudget);
  }
  // AC-1100: a settled negative names WHO is deciding it and how many rounds it has been re-measured.
  // Appended at ONE point so every not-achieved origin (measured negative, confounded A/B on an
  // expired hold, expired holding branch) speaks through the same derived value — the verdict, the
  // published object and this prose cannot disagree. A refusal / continue / achieved carries none.
  if (verdict === "not-achieved") reason += dispositionBudgetClause(dispositionBudget);
  return {
    evaluated: true,
    goal,
    verdict,
    notMet: active,
    guardrailViolations,
    contradictedAchieved,
    capacityConfounded,
    continueBudget: verdict === "continue" ? continueBudget : null,
    dispositionBudget: verdict === "not-achieved" ? dispositionBudget : null,
    reason,
    detail: null,
    inputs,
  };
}

/** `-1.538` → "-1.5389533741815222" — a reading quoted verbatim, never rounded into a claim. */
function formatNum(v: number | null): string {
  return v === null ? "NOT-EVALUATED" : String(v);
}

/** The exit threshold rendered for prose (`0.1` → "+10%") — derived from the SAME constant the
 *  predicate compares against, so the sentence cannot drift from the rule. */
function exitThresholdLabel(): string {
  return `+${Number((GOAL918_EXIT_THRESHOLD * 100).toFixed(2))}%`;
}

// ── AC-983 · the capacity reading (readers + arm/verdict derivation) ────────────────────────────

/** One round sample of the capacity carrier: WHEN the driver ticked (and, for disclosure, the pool
 *  width that was in effect). */
export interface CapacityRoundSample {
  tsMs: number;
  cap: number;
}

/** One carrier read, with the coverage witness kept separate from the in-window sample set (a carrier
 *  that starts late cannot witness an earlier window — that is a measurement gap, not a 0). */
export interface CapacityCarrierRead {
  path: string;
  evaluated: boolean;
  reason: CapacityReasonToken | null;
  detail: string | null;
  lineCount: number;
  malformedLines: number;
  undatedLines: number;
  /** Earliest / latest round timestamp anywhere in the read history (live ∪ archive). */
  fileFirstMs: number | null;
  fileLastMs: number | null;
  /** Retained archive segments the carrier's manifest/disk scan enumerated. The rounds above are read
   *  from live ∪ archive; this is the witness that the archive arm was consulted (0 = nothing
   *  rotated), so "no archive" and "archive read" cannot look the same from outside. */
  archiveSegments: number;
  archiveSource: "manifest" | "disk" | "none";
  /** Rounds whose own timestamp is inside [startMs, endMs). */
  samples: CapacityRoundSample[];
}

/** Read `.quay/outer-round.jsonl` into round samples. `cap` is supplied by the caller (the config
 *  single source) — ⛔ the carrier's own `occupancy.cap` is a hardcoded literal, see the 口径 note.
 *
 *  The LIVE carrier is read TOGETHER WITH its retained archive. `carrier-retention.ts` rotates a
 *  whole-line prefix into `.quay/archive/outer-round.jsonl/*.jsonl[.gz]` as a MOVE, so (segments in
 *  order, then live) is the pre-archive file byte-for-byte: reading both is ONE history, ⛔ not two.
 *  The segment order / `segments.json` / gunzip logic is NOT re-implemented here — it lives once in
 *  `readAllRecords` (the same discipline instrument-decay-check.ts follows for its carrier).
 *  Without this, a window whose rounds were rotated away reads as UNCOVERED: measured 2026-12-15, the
 *  baseline arm's coverage fell to 31.8% ⇒ `capacity-carrier-not-covering-window`, AC-983 stuck at
 *  not-evaluated for 16 consecutive rounds — a retention artifact reported as a measurement gap. */
export function readCapacityRounds(root: string, startMs: number, endMs: number, cap: number): CapacityCarrierRead {
  const file = path.join(root, CAPACITY_CARRIER_REL);
  const base: CapacityCarrierRead = {
    path: file,
    evaluated: false,
    reason: null,
    detail: null,
    lineCount: 0,
    malformedLines: 0,
    undatedLines: 0,
    fileFirstMs: null,
    fileLastMs: null,
    archiveSegments: 0,
    archiveSource: "none",
    samples: [],
  };
  const history = readAllRecords(file);
  // "Missing" is decided on the FULL history, not on the live path alone: a rotated carrier can have
  // an absent live tail with its entire history in archive segments (that must read as covered), and
  // an empty live file with no segments is `carrier-unreadable`, ⛔ not `missing` (3b: three states).
  if (history.segments.length === 0 && !fs.existsSync(file)) {
    return { ...base, reason: CAPACITY_REASON.roundCarrierMissing, detail: `${file}: no live carrier and no archive segment` };
  }
  const raw = history.text;
  const samples: CapacityRoundSample[] = [];
  let lineCount = 0;
  let malformedLines = 0;
  let undatedLines = 0;
  let firstMs = Number.POSITIVE_INFINITY;
  let lastMs = Number.NEGATIVE_INFINITY;
  for (const line of raw.split("\n")) {
    if (!line.trim()) continue;
    lineCount += 1;
    let rec: unknown;
    try {
      rec = JSON.parse(line);
    } catch {
      malformedLines += 1;
      continue;
    }
    const tsMs = parseTimeMs((rec as { ts?: unknown } | null)?.ts);
    if (tsMs === null) {
      undatedLines += 1;
      continue;
    }
    if (tsMs < firstMs) firstMs = tsMs;
    if (tsMs > lastMs) lastMs = tsMs;
    if (tsMs < startMs || tsMs >= endMs) continue;
    samples.push({ tsMs, cap });
  }
  samples.sort((a, b) => a.tsMs - b.tsMs);
  const readable = lineCount > 0;
  // Every line torn ⇒ the carrier is UNPARSEABLE, ⛔ not "0 rounds" (硬规则 3b mirror half).
  const unparseable = samples.length === 0 && malformedLines > 0;
  return {
    ...base,
    evaluated: readable && !unparseable,
    reason: unparseable
      ? CAPACITY_REASON.roundCarrierUnreadable
      : readable
        ? null
        : CAPACITY_REASON.roundCarrierUnreadable,
    detail: unparseable
      ? `${file}: every line failed JSON.parse`
      : readable
        ? null
        : `${file}: carrier-empty`,
    lineCount,
    malformedLines,
    undatedLines,
    fileFirstMs: Number.isFinite(firstMs) ? firstMs : null,
    fileLastMs: Number.isFinite(lastMs) ? lastMs : null,
    archiveSegments: history.segments.length,
    archiveSource: history.source,
    samples,
  };
}

/** The PSI series: every `<state-dir>/suite-load-*.jsonl` sample in the window, concatenated. The
 *  aggregation is the ONE shared `windowMeanStall`/`samplesInWindow` from psi-window-join.ts. */
export interface PsiSeriesRead {
  evaluated: boolean;
  reason: CapacityReasonToken | null;
  detail: string | null;
  files: number;
  malformedLines: number;
  samples: PsiSample[];
}

export function readPsiSeries(root: string, startMs: number, endMs: number): PsiSeriesRead {
  const dir = path.join(root, ".quay");
  let names: string[] = [];
  try {
    names = fs
      .readdirSync(dir)
      .filter((n) => n.startsWith(PSI_CARRIER_PREFIX) && n.endsWith(PSI_CARRIER_SUFFIX))
      .sort();
  } catch (e) {
    return {
      evaluated: false,
      reason: CAPACITY_REASON.psiSeriesMissing,
      detail: `${dir}: ${(e as Error).message}`,
      files: 0,
      malformedLines: 0,
      samples: [],
    };
  }
  if (names.length === 0) {
    return {
      evaluated: false,
      reason: CAPACITY_REASON.psiSeriesMissing,
      detail: `${dir}: no ${PSI_CARRIER_PREFIX}*${PSI_CARRIER_SUFFIX} carrier`,
      files: 0,
      malformedLines: 0,
      samples: [],
    };
  }
  const samples: PsiSample[] = [];
  let malformedLines = 0;
  for (const name of names) {
    const file = path.join(dir, name);
    let text: string;
    try {
      text = fs.readFileSync(file, "utf8");
    } catch {
      malformedLines += 1;
      continue;
    }
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      let rec: Record<string, unknown>;
      try {
        const v = JSON.parse(line);
        if (typeof v !== "object" || v === null || Array.isArray(v)) {
          malformedLines += 1;
          continue;
        }
        rec = v as Record<string, unknown>;
      } catch {
        malformedLines += 1;
        continue;
      }
      const t = rec.t;
      const cs = rec.cpu_stall;
      // 硬规则 3b: the sampler writes `null` for an unreadable /proc/pressure/cpu — that is NOT a 0 %
      // reading and must never enter the mean as one.
      if (typeof t !== "number" || !Number.isFinite(t)) continue;
      if (typeof cs !== "number" || !Number.isFinite(cs)) continue;
      samples.push({ t, cpu_stall: cs });
    }
  }
  samples.sort((a, b) => a.t - b.t);
  return {
    evaluated: samples.length > 0,
    reason: samples.length > 0 ? null : CAPACITY_REASON.psiSeriesMissing,
    detail: samples.length > 0 ? null : `${dir}: ${PSI_CARRIER_PREFIX}* carriers held no numeric cpu_stall sample`,
    files: names.length,
    malformedLines,
    samples,
  };
}

/** One arm's effective-capacity reading. Every numeric field is `null` (⛔ never 0) when its input is
 *  unreadable: "no capacity measured" and "capacity was zero" must not share a shape. */
export interface EffectiveCapacityArm {
  windowStart: string;
  windowEnd: string;
  windowHours: number | null;
  /** Rounds inside the window (the sample behind `poolWidthP50`). */
  capSamples: number | null;
  poolWidthP50: number | null;
  /** Window time the carrier can witness (window minus the head/tail it does not reach). */
  coveredHours: number | null;
  /** Covered time during which the driver's rounds were NOT live (a gap > the threshold). */
  downtimeHours: number | null;
  /** Covered time during which the driver WAS live — the integration domain of `slotHours`. */
  liveHours: number | null;
  /** Window time the carrier cannot witness at all (⚠️ NOT zero capacity — a measurement gap). */
  uncoveredHours: number | null;
  coverageRatio: number | null;
  slotHours: number | null;
  /** slotHours / coveredHours — comparable across arms of different length. */
  capacityPerHour: number | null;
  cpuPsiAvg10: number | null;
  psiSamples: number | null;
  /** Wall-clock hours the PSI sampler actually covered (the declared sampling frame). */
  psiSampledHours: number | null;
  /** The production capacity band this arm's mean PSI falls in (`computeDesiredBand`). */
  cpuPsiBand: BandName | null;
  firstRound: string | null;
  lastRound: string | null;
}

/** AC-983's attribution gate — the declarative half that `buildEffectiveCapacity` cannot produce itself
 *  (it needs the bootstrap/complexity readings, which are built from the arms ABOVE it). Published
 *  UNCONDITIONALLY on the block: an absent `attribution` is indistinguishable from a carrier written
 *  before this gate existed, which is exactly the state AC-983's confound clause rejects. */
export interface CapacityAttribution {
  /** `true` ⇔ `bootstrap.pointEstimate` / `complexity.pointEstimate` / `complexity.relativeImprovement`
   *  are ABSENT from this carrier because the two arms are not capacity-comparable. */
  withheld: boolean;
  /** Starts with one of `CAPACITY_ATTRIBUTION_REASON`; `null` only in the `comparable` state (there is
   *  nothing to explain when the effect IS published). */
  reason: string | null;
  /** The SUPPRESSED readings, kept verbatim when `withheld` — the measurement is not lost, it is only
   *  no longer published as the change's effect. `null` when nothing was suppressed. */
  raw: { pointEstimate: number | null; relativeImprovement: number | null } | null;
}

/** The capacity block BEFORE the attribution gate — `buildEffectiveCapacity`'s own output. */
export interface EffectiveCapacityBase {
  evaluated: boolean;
  reason: CapacityReasonToken | null;
  detail: string | null;
  /** `null` ⇔ not evaluated — ⛔ the two verdicts never absorb the third state. */
  verdict: CapacityVerdict | null;
  /** AC-983's own arithmetic: `arms.candidate.slotHours / arms.baseline.slotHours`, recomputable. */
  slotHoursRatio: number | null;
  capacityPerHourRatio: number | null;
  cpuPsiRatio: number | null;
  /** The two axis judgements behind `verdict` (published so a reader can audit the conclusion). */
  axes: { slotParity: boolean | null; psiBandParity: boolean | null; threshold: number };
  arms: { baseline: EffectiveCapacityArm; candidate: EffectiveCapacityArm };
  method: Record<string, unknown>;
}

/** What the carrier publishes: the reading plus the gate's verdict on publishing the effect keys. */
export interface EffectiveCapacityBlock extends EffectiveCapacityBase {
  attribution: CapacityAttribution;
}

export interface EffectiveCapacityOptions {
  root: string;
  baselineWindowStartMs: number;
  baselineWindowEndMs: number;
  candidateWindowStartMs: number;
  candidateWindowEndMs: number;
}

/** Median of an ASCENDING numeric series (even n ⇒ mean of the two middles). */
function medianOf(sorted: readonly number[]): number | null {
  if (sorted.length === 0) return null;
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const emptyCapacityArm = (startMs: number, endMs: number): EffectiveCapacityArm => ({
  windowStart: isoOf(startMs),
  windowEnd: isoOf(endMs),
  windowHours: null,
  capSamples: null,
  poolWidthP50: null,
  coveredHours: null,
  downtimeHours: null,
  liveHours: null,
  uncoveredHours: null,
  coverageRatio: null,
  slotHours: null,
  capacityPerHour: null,
  cpuPsiAvg10: null,
  psiSamples: null,
  psiSampledHours: null,
  cpuPsiBand: null,
  firstRound: null,
  lastRound: null,
});

/**
 * One arm. `samples` are already window-filtered and ascending; `extent` is the FILE's own first/last
 * round (the coverage witness); `liveGapMs` is the SHARED round-gap threshold (one value for both
 * arms — computing it per arm would let a starved arm widen its own threshold).
 */
export function readEffectiveCapacityArm(input: {
  startMs: number;
  endMs: number;
  samples: readonly CapacityRoundSample[];
  extent: { firstMs: number | null; lastMs: number | null };
  liveGapMs: number;
  psiSamples: readonly PsiSample[];
}): EffectiveCapacityArm {
  const { startMs, endMs, samples, extent, liveGapMs, psiSamples } = input;
  if (!(endMs > startMs)) return emptyCapacityArm(startMs, endMs);
  const windowHours = (endMs - startMs) / HOUR_MS;
  const arm = emptyCapacityArm(startMs, endMs);
  arm.windowHours = windowHours;

  // ── pool width ──
  const caps = samples.map((s) => s.cap);
  arm.capSamples = samples.length;
  arm.poolWidthP50 = quantile(caps, 0.5);
  arm.firstRound = samples.length > 0 ? isoOf(samples[0]!.tsMs) : null;
  arm.lastRound = samples.length > 0 ? isoOf(samples[samples.length - 1]!.tsMs) : null;

  // ── coverage: what the carrier can WITNESS (a late start is not an outage) ──
  const first = extent.firstMs;
  const last = extent.lastMs;
  if (first !== null && first > startMs) {
    arm.uncoveredHours = (Math.min(endMs, first) - startMs) / HOUR_MS;
  }
  if (last !== null && last < endMs) {
    arm.uncoveredHours = (arm.uncoveredHours ?? 0) + (endMs - Math.max(startMs, last)) / HOUR_MS;
  }
  if (arm.uncoveredHours === null) arm.uncoveredHours = 0;
  arm.coveredHours = Math.max(0, windowHours - arm.uncoveredHours);
  arm.coverageRatio = windowHours > 0 ? arm.coveredHours / windowHours : null;

  // ── the live/downtime split: integrate only over time the driver was ticking ──
  // Segment ends: the covered window edges PLUS every in-window round. A gap ≤ liveGapMs is live; the
  // excess of a longer gap is downtime (the first liveGapMs of it still counts — the driver could have
  // been up until then, and crediting it is the CONSERVATIVE direction for a starvation claim).
  const coveredStartMs = Math.max(startMs, first ?? startMs);
  const coveredEndMs = Math.min(endMs, last ?? endMs);
  let liveMs = 0;
  let downtimeMs = 0;
  if (arm.coveredHours > 0 && coveredEndMs > coveredStartMs) {
    const edges = [coveredStartMs, ...samples.map((s) => s.tsMs), coveredEndMs].sort((a, b) => a - b);
    for (let i = 1; i < edges.length; i++) {
      const gap = edges[i]! - edges[i - 1]!;
      if (gap <= liveGapMs) liveMs += gap;
      else {
        liveMs += liveGapMs;
        downtimeMs += gap - liveGapMs;
      }
    }
  }
  arm.liveHours = liveMs / HOUR_MS;
  arm.downtimeHours = downtimeMs / HOUR_MS;
  const pool = arm.poolWidthP50;
  arm.slotHours = pool === null ? null : pool * arm.liveHours;
  arm.capacityPerHour = pool === null || !arm.coveredHours ? null : (pool * arm.liveHours) / arm.coveredHours;

  // ── CPU PSI (the ONE shared window aggregation) ──
  // ⚠️ The arm windows in THIS carrier are HALF-OPEN ([start, end)) — the same edges `readArmWindow`
  // uses, which is what keeps the two arms exclusive. `samplesInWindow`'s own window is closed at the
  // end (psi-window-join's single-file contract), so the sample set is pre-filtered to the half-open
  // arm HERE and then aggregated by the shared function: one convention per layer, no sample counted
  // in both arms.
  const armPsi = psiSamples.filter((s) => s.t >= startMs && s.t < endMs);
  const inWindow = samplesInWindow([...armPsi], startMs, endMs);
  arm.psiSamples = inWindow.length;
  arm.cpuPsiAvg10 = inWindow.length >= MIN_PSI_SAMPLES ? windowMeanStall([...armPsi], startMs, endMs) : null;
  // Sampled wall time: the distinct seconds carrying a reading (the sampler ticks at ~1 Hz, so the
  // count of distinct seconds IS the sampled time — ⛔ not the sample count / 3600, which assumes 1 Hz).
  arm.psiSampledHours =
    inWindow.length === 0
      ? null
      : new Set(inWindow.map((s) => Math.floor(s.t / 1000))).size / 3600;
  arm.cpuPsiBand = arm.cpuPsiAvg10 === null ? null : computeDesiredBand(arm.cpuPsiAvg10);
  return arm;
}

/** Build AC-983's block. Pure except for fs/`drivers.yml` READS — it never writes. */
export function buildEffectiveCapacity(opts: EffectiveCapacityOptions): EffectiveCapacityBase {
  const root = path.resolve(opts.root);
  const unionStart = Math.min(opts.baselineWindowStartMs, opts.candidateWindowStartMs);
  const unionEnd = Math.max(opts.baselineWindowEndMs, opts.candidateWindowEndMs);

  // Pool width: the config SINGLE SOURCE, read live. An unreadable drivers.yml falls back to
  // driver-config's own default (the same conservative fallback dispatch uses), so this can never be
  // null on a readable install — but it is still a READING of a config file, not a code constant.
  let pool = 0;
  let poolDetail: string | null = null;
  try {
    pool = driverCap(root, "worker");
  } catch (e) {
    poolDetail = `driverCap(${root},"worker") threw: ${(e as Error).message}`;
  }
  const poolOk = Number.isInteger(pool) && pool >= 1;

  const rounds = readCapacityRounds(root, unionStart, unionEnd, poolOk ? pool : 0);
  const psi = readPsiSeries(root, unionStart, unionEnd);

  // ONE round-gap threshold for BOTH arms, derived from the carrier's own cadence (median is robust:
  // an outage contributes a few large gaps, the median does not move).
  const gaps: number[] = [];
  for (let i = 1; i < rounds.samples.length; i++) gaps.push(rounds.samples[i]!.tsMs - rounds.samples[i - 1]!.tsMs);
  const medianGapMs = medianOf(gaps.sort((a, b) => a - b));
  const liveGapMs = medianGapMs === null ? null : medianGapMs * MAX_MISSED_ROUNDS;
  const extent = { firstMs: rounds.fileFirstMs, lastMs: rounds.fileLastMs };

  const mkArm = (startMs: number, endMs: number): EffectiveCapacityArm => {
    if (liveGapMs === null || !poolOk) return emptyCapacityArm(startMs, endMs);
    const inArm = rounds.samples.filter((s) => s.tsMs >= startMs && s.tsMs < endMs);
    return readEffectiveCapacityArm({
      startMs,
      endMs,
      samples: inArm,
      extent,
      liveGapMs,
      psiSamples: psi.samples,
    });
  };
  const baseline = mkArm(opts.baselineWindowStartMs, opts.baselineWindowEndMs);
  const candidate = mkArm(opts.candidateWindowStartMs, opts.candidateWindowEndMs);

  // ── 3b: name the FIRST thing that made the reading impossible; never report a healthy-shape 0 ──
  const fail = (token: CapacityReasonToken, detail: string) => ({
    evaluated: false,
    reason: token,
    detail,
    verdict: null,
    slotHoursRatio: null,
    capacityPerHourRatio: null,
    cpuPsiRatio: null,
    axes: { slotParity: null, psiBandParity: null, threshold: GOAL918_EXIT_THRESHOLD },
    arms: { baseline, candidate },
    method: capacityMethod(rounds, psi, liveGapMs, medianGapMs, pool, root),
  });
  if (!poolOk) {
    return fail(CAPACITY_REASON.poolWidthUnreadable, poolDetail ?? `driverCap(${root},"worker") = ${JSON.stringify(pool)}`);
  }
  if (!rounds.evaluated) {
    return fail(rounds.reason ?? CAPACITY_REASON.roundCarrierUnreadable, rounds.detail ?? rounds.path);
  }
  if (rounds.samples.length === 0) {
    return fail(
      CAPACITY_REASON.noRoundSamples,
      `${rounds.path} holds 0 round inside ${isoOf(unionStart)} → ${isoOf(unionEnd)} — the driver's cadence cannot be read`,
    );
  }
  if (!psi.evaluated) {
    return fail(psi.reason ?? CAPACITY_REASON.psiSeriesMissing, psi.detail ?? "no PSI sample");
  }
  for (const [name, arm] of [["baseline", baseline], ["candidate", candidate]] as const) {
    if (arm.windowHours === null || !(arm.windowHours > 0)) {
      return fail(
        CAPACITY_REASON.roundCarrierNotCovering,
        `${name} arm: ${arm.windowStart} → ${arm.windowEnd} is not a positive interval — capacity cannot be ` +
          `integrated over an empty window`,
      );
    }
    if (arm.coverageRatio === null || arm.coverageRatio < MIN_CAPACITY_COVERAGE_RATIO) {
      return fail(
        CAPACITY_REASON.roundCarrierNotCovering,
        `${name} arm: the round carrier covers ${fmtHours(arm.coveredHours)} of ${fmtHours(arm.windowHours)} ` +
          `(${fmtPct(arm.coverageRatio)}) < floor ${fmtPct(MIN_CAPACITY_COVERAGE_RATIO)} — a carrier that starts late ` +
          `cannot witness this arm, and its silence is not zero capacity`,
      );
    }
    if (arm.cpuPsiAvg10 === null) {
      return fail(
        CAPACITY_REASON.psiSamplesInsufficient,
        `${name} arm: ${arm.psiSamples ?? 0} PSI reading(s) < floor ${MIN_PSI_SAMPLES} — a mean over fewer points is a point, not a reading`,
      );
    }
    // AC-983's own arithmetic divides the two arms' slot-hours, so a zero/absent slot reading on
    // either side leaves no ratio to reconcile: the block says NOT-EVALUATED rather than emitting a
    // ratio the criterion would have to reject as non-numeric (硬规则 3b).
    if (arm.slotHours === null || !(arm.slotHours > 0)) {
      return fail(
        CAPACITY_REASON.slotHoursNotPositive,
        `${name} arm: slotHours=${JSON.stringify(arm.slotHours)} is not a positive number (poolWidth=` +
          `${JSON.stringify(arm.poolWidthP50)}, liveHours=${JSON.stringify(arm.liveHours)}) — the arm carried no ` +
          `available slot-hour to compare`,
      );
    }
  }

  // ── the two axes, each judged by an EXISTING authority ──
  const slotRatio = ratioOf(candidate.capacityPerHour, baseline.capacityPerHour);
  const psiRatio = ratioOf(candidate.cpuPsiAvg10, baseline.cpuPsiAvg10);
  const slotParity = slotRatio === null ? null : Math.abs(slotRatio - 1) <= GOAL918_EXIT_THRESHOLD;
  const psiBandParity =
    baseline.cpuPsiBand === null || candidate.cpuPsiBand === null
      ? null
      : baseline.cpuPsiBand === candidate.cpuPsiBand;
  const verdict: CapacityVerdict | null =
    slotParity === null || psiBandParity === null
      ? null
      : slotParity && psiBandParity
        ? "comparable"
        : "not-comparable";
  if (verdict === null) {
    return fail(CAPACITY_REASON.noRoundSamples, "one of the two capacity axes could not be judged");
  }

  return {
    evaluated: true,
    reason: null,
    detail: null,
    verdict,
    slotHoursRatio: ratioOf(candidate.slotHours, baseline.slotHours),
    capacityPerHourRatio: slotRatio,
    cpuPsiRatio: psiRatio,
    axes: { slotParity, psiBandParity, threshold: GOAL918_EXIT_THRESHOLD },
    arms: { baseline, candidate },
    method: capacityMethod(rounds, psi, liveGapMs, medianGapMs, pool, root),
  };
}

const ratioOf = (num: number | null, den: number | null): number | null =>
  num === null || den === null || den === 0 ? null : num / den;
const fmtHours = (v: number | null): string => (v === null ? "NOT-EVALUATED" : `${v.toFixed(2)}h`);
const fmtPct = (v: number | null): string => (v === null ? "NOT-EVALUATED" : `${(v * 100).toFixed(1)}%`);

/** AC-983's ATTRIBUTION gate — the half the block builder structurally cannot do, because the effect
 *  readings it judges are produced ABOVE it (the two arms → bootstrap → complexity).
 *
 *  The rule has been written in this file's capacity header since the block landed: "`not-comparable`
 *  is a real answer, not a failure: AC-983 then forbids attributing a throughput difference to the
 *  change, which is exactly what 'confounded' means." Until this function existed nothing READ the
 *  verdict at a publishing site, so a carrier could declare the arms incomparable and publish the
 *  difference as the change's effect in the same breath (measured 2026-12-16: verdict not-comparable,
 *  slotHours ratio 1.077, −27.5 % published as `complexity.relativeImprovement`).
 *
 *  Three states, never two (硬规则 3b):
 *   · `not-comparable`      ⇒ `withheld:true`, effect keys OMITTED, raw reading retained;
 *   · `comparable`          ⇒ `withheld:false`, effect keys published;
 *   · `evaluated !== true`  ⇒ `withheld:false`, effect keys published, reason names
 *                             `capacity-not-evaluated` — a capacity reading that could not be taken is
 *                             ⛔ NOT a licence to suppress an effect (that would forge a pass for
 *                             AC-983 by deletion, and AC-983's criterion refuses in an earlier branch).
 *
 *  Pure: it reads the two blocks handed to it and returns the declaration. */
export function buildCapacityAttribution(
  effectiveCapacity: EffectiveCapacityBase,
  readings: { pointEstimate: number | null; relativeImprovement: number | null },
): CapacityAttribution {
  if (effectiveCapacity.evaluated === true && effectiveCapacity.verdict === "not-comparable") {
    const axes = effectiveCapacity.axes;
    return {
      withheld: true,
      reason:
        `${CAPACITY_ATTRIBUTION_REASON.confounded}: the two arms are not capacity-comparable ` +
        `(capacityPerHour candidate/baseline = ${formatNum(effectiveCapacity.capacityPerHourRatio)} vs 1, ` +
        `|ratio−1| > ${GOAL918_EXIT_THRESHOLD}; slotHours ratio = ${formatNum(effectiveCapacity.slotHoursRatio)}, ` +
        `slotParity=${String(axes.slotParity)}, psiBandParity=${String(axes.psiBandParity)}), so the throughput ` +
        `difference between them is confounded with the capacity difference and is ⛔ NOT attributable to the ` +
        `change; the raw readings are retained in attribution.raw and the effect keys are omitted from this carrier`,
      raw: { pointEstimate: readings.pointEstimate, relativeImprovement: readings.relativeImprovement },
    };
  }
  if (effectiveCapacity.evaluated !== true) {
    return {
      withheld: false,
      reason:
        `${CAPACITY_ATTRIBUTION_REASON.notEvaluated}: the capacity reading is not evaluated ` +
        `(${String(effectiveCapacity.reason ?? "unnamed")}), so no comparability verdict exists and the effect ` +
        `readings are published unchanged — the criterion refuses this carrier upstream, and withholding here ` +
        `would turn an unreadable capacity into the appearance of a handled confound`,
      raw: null,
    };
  }
  return { withheld: false, reason: null, raw: null };
}

/** The declared 口径, published INSIDE the carrier so a reader audits the rule without this source.
 *  ⛔ no disposition sentence here: every field is a rule, and every number in it was read at build. */
function capacityMethod(
  rounds: CapacityCarrierRead,
  psi: PsiSeriesRead,
  liveGapMs: number | null,
  medianGapMs: number | null,
  pool: number,
  root: string,
): Record<string, unknown> {
  let outerIntervalMs: number | null = null;
  try {
    outerIntervalMs = loadDriverConfig(root).outer.intervalMs;
  } catch {
    outerIntervalMs = null;
  }
  return {
    roundCarrier: rounds.path,
    roundCarrierType: "the resident driver's unconditional per-round record (outer-driver.ts)",
    roundCarrierRecords: { total: rounds.lineCount, inUnionWindow: rounds.samples.length, malformed: rounds.malformedLines, undated: rounds.undatedLines, archiveSegments: rounds.archiveSegments },
    roundCarrierHistoryRule:
      `the round carrier is read as live ∪ retained archive (${rounds.archiveSource}): carrier-retention.ts rotates a ` +
      "whole-line prefix as a MOVE, so segments-then-live is the pre-archive file exactly — one history, ⛔ not two. " +
      "archiveSegments=0 says nothing was rotated; >0 says the archive arm was consulted (a bounded carrier must not " +
      "read as an uncovered arm)",
    poolWidthSource: `driverCap(${root},"worker") = ${pool} — plugin/scripts/drivers.yml via driver-config (the dispatcher's own single source)`,
    poolWidthRule:
      "⛔ NOT occupancy.cap from the round carrier: outer-driver.occupancyRoutine invokes slot-refill with a hardcoded " +
      "`--cap 5`, so that field is a constant shaped like a reading (硬规则 4)",
    liveGapRule:
      `a gap between two consecutive rounds > median gap × ${MAX_MISSED_ROUNDS} is not a live round; the threshold is ` +
      "DERIVED from the carrier's own cadence (median), ⛔ not a host-dependent literal, and ONE value is shared by both arms",
    liveGapThresholdMs: liveGapMs,
    medianRoundGapMs: medianGapMs,
    configuredOuterIntervalMs: outerIntervalMs,
    slotHoursRule:
      "Σ poolWidth × liveSegmentHours over the arm's window; a non-live segment contributes 0 available slots and is " +
      "reported as downtimeHours. capacityPerHour = slotHours / coveredHours, so a LATE-STARTING carrier is a " +
      "measurement gap (uncoveredHours), never a capacity loss",
    psiSource:
      "the suite-load sampler's cpu_stall (= /proc/pressure/cpu `some avg10` %), every suite-load-*.jsonl sample whose " +
      "own t falls in the arm window; aggregated by the ONE shared windowMeanStall (psi-window-join.ts)",
    psiSamplingFrame:
      "samples exist only while a full suite runs ⇒ the arm mean is over the LOADED periods, NOT a whole-window mean; " +
      "psiSampledHours and psiWindowCoverage are published so the presence bias is visible",
    psiCarriers: psi.files,
    psiMalformedLines: psi.malformedLines,
    psiSampleFloor: MIN_PSI_SAMPLES,
    capacityCoverageFloor: MIN_CAPACITY_COVERAGE_RATIO,
    verdictRule: {
      slotAxis: `|capacityPerHour(candidate)/capacityPerHour(baseline) − 1| ≤ ${GOAL918_EXIT_THRESHOLD} (the goal's own significance bar)`,
      psiAxis: "both arms fall in the SAME production capacity band (computeDesiredBand, cap-from-gate.ts — the function the resource gate itself uses)",
      combine: "comparable iff BOTH axes hold; not-comparable otherwise (a null verdict is only used when an axis could not be judged, and then the block is evaluated:false)",
    },
  };
}

// ── the carrier document ─────────────────────────────────────────────────────────────────────────

export interface CarrierOptions {
  root: string;
  baselineArtifact?: string;
  nowMs?: number;
  seed?: number;
  iterations?: number;
  /** AC-983: WHERE the per-arm capacity carriers live. `.quay/*.jsonl` runtime state is gitignored, so a
   *  task worktree has none of it — the reading must be taken from the workspace that owns the loop.
   *  Defaults to `root` (production: one and the same workspace). Resolution is the tree's ONE
   *  convention (`resolveCarrierRoot`: `--carriers-root` → `QUAY_MAIN_CHECKOUT` → `root`). */
  carriersRoot?: string;
}

/**
 * AC-977: WHICH source blob wrote this carrier. `producerSha` is READ at every build
 * (`git -C <root> hash-object <PRODUCER_REL>`) — ⛔ never a constant, never a placeholder.
 * Two distinguishable states, and only two:
 *   bound      ⇒ `producerSha` is a 40-hex blob id equal to the on-disk producer in `root`
 *   unbound    ⇒ `producerSha: null` + `reason: "producer-identity-unavailable"`
 * ⛔ There is no third state: the block is NEVER omitted (omission is indistinguishable from a
 * carrier written by an older producer — exactly the unreadable state AC-977 exists to name), and
 * `null` never becomes 40 zeros or any fabricated sha. The binding is ORTHOGONAL to `evaluated`:
 * an unreadable identity does not invalidate the two arms' readings, it only makes "who wrote this"
 * unanswerable — which is what AC-977's 40-hex gate then rejects, correctly.
 */
export interface ProducerBinding {
  producerPath: string;
  producerSha: string | null;
  /** AC-982: the ABSOLUTE root `producerSha` was read at (`git -C <producerRoot> hash-object`).
   *  The carrier also publishes the (possibly different) `root` the measurement was scoped to — a
   *  carrier built in one tree can be installed where another tree's consumers read it, so "which
   *  tree does the producer identity belong to" must be DECLARED, never inferred from where the
   *  carrier happens to lie. Consumers resolve the on-disk producer at
   *  `producerBinding.producerRoot ?? root` (an older carrier without this key keeps the old
   *  behaviour). ⛔ Written even when the identity is unreadable: it names the root that was read,
   *  which is a fact independent of whether that read succeeded. */
  producerRoot: string;
  /** `null` when bound; the named token when the identity could not be read. */
  reason: ReasonToken | null;
  rule: string;
}

/** Read this run's producer identity from the carrier's own `root`. Never throws: an absent file, an
 *  unusable git, or a non-blob answer all become `null` + the named reason, with the block intact. */
function buildProducerBinding(root: string): ProducerBinding {
  // ⛔ The recorded root and the root the sha is read AT are one value, resolved once: recording
  // `root` verbatim while hashing a resolved path (or reading a different tree than the one
  // published) would make the binding name a tree it never measured — the exact divergence AC-982
  // is about, one layer down.
  const producerRoot = path.resolve(root);
  let producerSha: string | null = null;
  let reason: ReasonToken | null = null;
  try {
    const out = execFileSync("git", ["-C", producerRoot, "hash-object", PRODUCER_REL], {
      encoding: "utf8",
      // git's fatal message for a missing path is noise here: the unreadable state is carried by
      // `producerSha:null + reason`, not by a stderr line a caller may not be reading.
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (/^[0-9a-f]{40}$/.test(out)) producerSha = out;
    else reason = REASON.producerIdentityUnavailable;
  } catch {
    reason = REASON.producerIdentityUnavailable;
  }
  return {
    producerPath: PRODUCER_REL,
    producerSha,
    producerRoot,
    reason,
    rule:
      "producerSha is read from <producerRoot>/" + PRODUCER_REL + " by `git hash-object` at each " +
      "build; it is the blob identity of the source that wrote this carrier, not a constant — a " +
      "carrier whose producer changed since it was written must not read as current, and a consumer " +
      "must resolve that producer at producerRoot (the declared read root), not at whichever tree " +
      "the carrier lies in",
  };
}

/** The bootstrap block AS PUBLISHED. `pointEstimate` is the one field AC-983's gate can withhold, and it
 *  is withheld by OMITTING the key — a `null` would be a *published* claim of the wrong type, which
 *  AC-974 reads as not-evaluated (exit 3) instead of as "no claim was made" (it skips `undefined`). */
export type PublishedBootstrap = Omit<BootstrapResult, "pointEstimate"> & { pointEstimate?: number | null };

export interface CarrierDoc {
  schema: string;
  version: number;
  generatedAt: string;
  readAt: string;
  evaluated: boolean;
  reason: ReasonToken | null;
  detail: string | null;
  reasons: { stage: string; reason: ReasonToken }[];
  goal: string;
  goalAc: string;
  producer: string;
  producerCommand: string;
  /** AC-977: the source identity that wrote THIS carrier (read per build — see `ProducerBinding`). */
  producerBinding: ProducerBinding;
  root: string;
  method: Record<string, unknown>;
  inputs: Record<string, unknown>;
  baseline: BaselineReading;
  candidate: ArmReading & { evaluated: boolean; reason: ReasonToken | null; detail: string | null };
  changeAnchor: ChangeAnchorReading;
  /** AC-983's attribution gate: when the arms are not capacity-comparable the `pointEstimate` KEY IS
   *  ABSENT from this block (⛔ not `null` — see `PublishedBootstrap`). */
  bootstrap: PublishedBootstrap;
  /** AC-983's capacity half: the same two arms, each window's available slot-hours / pool width / CPU
   *  PSI, and an explicit comparable|not-comparable verdict. ORTHOGONAL to `evaluated` (like
   *  `producerBinding`): a capacity reading that cannot be taken must not silently flip the headline
   *  metric's state — AC-983's own criterion is that reading's consumer. */
  effectiveCapacity: EffectiveCapacityBlock;
  /** AC-973's guardrail half: the same carrier, the same candidate-arm window, four guards. */
  guardrails: GuardrailsBlock;
  /** AC-976's disposition half: one evidence-derived disposition per GOAL-918 experiment. */
  experiments: ExperimentsBlock;
  /** AC-981's goal-level conclusion: the verdict + every AC still active under the goal. */
  goalOutcome: GoalOutcomeBlock;
  complexity: {
    evaluated: boolean;
    reason: string | null;
    baseline: { source: string; buckets: unknown[]; nLanded: number | null };
    candidate: CandidateComplexity;
    /** AC-975's coverage declaration (read BEFORE any stratum rate can be recomputed). */
    matched: ComplexityMatched;
    /** AC-983's gate: BOTH keys are ABSENT when the arms are not capacity-comparable (⛔ not `null`,
     *  which AC-974 reads as a not-evaluated claim rather than as no claim). */
    pointEstimate?: number | null;
    relativeImprovement?: number | null;
    goal918ExitThreshold: number;
    meetsGoal918ExitThreshold: boolean | null;
    note: string;
  };
}

/** Build the whole two-arm reading. Pure except for git/fs READS — it never writes. */
export function buildCarrier(opts: CarrierOptions): CarrierDoc {
  const root = path.resolve(opts.root);
  // AC-983: the per-arm capacity carriers are runtime state under `.quay/` (gitignored), so they are read
  // from `carriersRoot` — `root` in production (the workspace that owns the loop), an explicit workspace
  // when this build runs from a task worktree. One resolution convention for the whole tree.
  const carriersRoot = path.resolve(resolveCarrierRoot(opts.carriersRoot ?? root));
  const artifactPath = path.resolve(opts.baselineArtifact ?? path.join(root, BASELINE_ARTIFACT_REL));
  const nowMs = opts.nowMs ?? Date.now();
  const seed = opts.seed ?? DEFAULT_SEED;
  const iterations = opts.iterations ?? DEFAULT_ITERATIONS;
  const reasons: { stage: string; reason: ReasonToken }[] = [];
  const noteReason = (stage: string, reason: ReasonToken) => reasons.push({ stage, reason });

  // ONE full-history git extract serves the anchor scan AND the candidate window; the profile's
  // readGitExtract is the only done-flip parser (nothing re-derived here).
  // The scan end is the LATER of the read time and the frozen baseline's end: the baseline CONTROL
  // is a check of the artifact's fixed past window (it must reproduce the frozen reading even under
  // a time-traveled `--now`, otherwise a negative-control run reports `baseline-not-reproduced` and
  // masks the candidate face it is meant to exercise). The candidate arm is unaffected — its own
  // window still ENDS at `nowMs` (`readArmWindow` filters on that edge), so no post-read-time
  // commit enters a rate.
  const historyScanEndMs = Math.max(nowMs, Date.parse(BASELINE_WINDOW.endIso));
  const fullHistory = readGitExtract(root, 0, historyScanEndMs);
  if (!fullHistory.evaluated) noteReason("git-extract", REASON.gitExtractNotEvaluated);

  const baseline = readBaselineArm(artifactPath, fullHistory);
  if (!baseline.evaluated && baseline.reason) noteReason("baseline", baseline.reason);

  const changeAnchor = findChangeAnchor(root, fullHistory);
  if (!changeAnchor.evaluated && changeAnchor.reason) noteReason("change-anchor", changeAnchor.reason);

  let candidate: CarrierDoc["candidate"];
  let candidateReason: ReasonToken | null = null;
  let candidateDetail: string | null = null;
  // Clamp readings — `null` means "not evaluated" (no anchor), ⛔ not `false`.
  let effectiveStartIso: string | null = null;
  let clampedByBaseline: boolean | null = null;
  let changeAnchorPrecedesBaseline: boolean | null = null;
  if (!changeAnchor.evaluated || changeAnchor.iso === null) {
    // No anchor ⇒ no window. Report the arm as unreadable rather than inventing a start.
    candidate = {
      ...readArmWindow([], nowMs, nowMs),
      evaluated: false,
      reason: REASON.anchorNotFound,
      detail: "candidate window cannot be fixed without a change anchor",
    };
  } else {
    const anchorMs = Date.parse(changeAnchor.iso);
    // The candidate arm starts AFTER the frozen baseline ends: the window is fixed by a rule that
    // never looks at the result, so it cannot be widened to make the comparison look good. The
    // clamp target is the baseline END the carrier itself publishes (artifact verbatim when
    // readable, the frozen constant otherwise) — never earlier than the frozen constant, so the two
    // edges AC-970 reads stay self-consistent.
    const baselineEndMs = Math.max(
      Date.parse(baseline.windowEnd),
      Date.parse(BASELINE_WINDOW.endIso),
    );
    const effectiveStartMs = Math.max(anchorMs, baselineEndMs);
    effectiveStartIso = isoOf(effectiveStartMs);
    clampedByBaseline = anchorMs < baselineEndMs;
    changeAnchorPrecedesBaseline = anchorMs < Date.parse(BASELINE_WINDOW.startIso);
    const arm = readArmWindow(fullHistory.landed, effectiveStartMs, nowMs);
    if (arm.windowHours <= 0) candidateReason = REASON.candidateWindowEmpty;
    else if (arm.landedTasks === 0) candidateReason = REASON.candidateSampleEmpty;
    else if (arm.landedTasks < MIN_CANDIDATE_LANDED) candidateReason = REASON.candidateSampleTooSmall;
    if (candidateReason === REASON.candidateSampleTooSmall) {
      candidateDetail = `candidate window ${arm.windowStart} → ${arm.windowEnd} (${arm.windowHours}h) held ` +
        `${arm.landedTasks} accepted landed tasks < floor ${MIN_CANDIDATE_LANDED}; the carrier is written ` +
        `evaluated:false and the window is NOT extended to reach the floor`;
    } else if (candidateReason === REASON.candidateSampleEmpty) {
      candidateDetail = `candidate window ${arm.windowStart} → ${arm.windowEnd} held 0 accepted landed tasks ` +
        `(rate is null, NOT 0 — an empty sample is unreadable, not a 0/h measurement)`;
    } else if (candidateReason === REASON.candidateWindowEmpty) {
      candidateDetail =
        `window hours ${arm.windowHours} <= 0 (candidate start ${arm.windowStart} is not before the ` +
        `read time ${arm.windowEnd}); the start is never rolled back to the change anchor`;
    }
    candidate = { ...arm, evaluated: candidateReason === null, reason: candidateReason, detail: candidateDetail };
    if (candidateReason) noteReason("candidate", candidateReason);
  }

  // The frozen window's OWN landed set (first flip per distinct id) — the bootstrap's resampling
  // frame AND the guardrail baseline's denominator. ⛔ never the artifact's aggregate alone.
  const baselineLanded = readArmWindow(
    fullHistory.landed,
    Date.parse(BASELINE_WINDOW.startIso),
    Date.parse(BASELINE_WINDOW.endIso),
  );
  const bootstrap =
    baseline.evaluated && candidate.evaluated
      ? bootstrapRateDifference(
          {
            ...baseline,
            ...baselineLanded,
            acceptedLandedTasksPerHour: baseline.acceptedLandedTasksPerHour,
            landedTasks: baseline.landedTasks ?? 0,
          } satisfies ArmReading,
          candidate,
          { iterations, seed },
        )
      : bootstrapRefusal(
          `prerequisites: baseline.evaluated=${baseline.evaluated} (${baseline.reason ?? "ok"}), ` +
            `candidate.evaluated=${candidate.evaluated} (${candidate.reason ?? "ok"})`,
          { iterations, seed },
          bootstrapAssumption(baseline, candidate),
        );
  if (!bootstrap.evaluated && bootstrap.reason) noteReason("bootstrap", bootstrap.reason);

  // ── AC-983's capacity half ──
  // The SAME baseline window the frozen artifact publishes and the SAME candidate window the arm above
  // uses (so the capacity and the rate speak about identical intervals). Read AFTER the arms because
  // the candidate's edges are the clamp's product, and ⛔ NOT folded into `evaluated`: capacity is a
  // separate judgement with its own consumer (AC-983), carried by its own `evaluated`/`verdict`.
  const effectiveCapacity = buildEffectiveCapacity({
    root: carriersRoot,
    baselineWindowStartMs: Date.parse(baseline.windowStart),
    baselineWindowEndMs: Date.parse(baseline.windowEnd),
    candidateWindowStartMs: Date.parse(candidate.windowStart),
    candidateWindowEndMs: Date.parse(candidate.windowEnd),
  });

  // ── AC-973's guardrail half ──
  // Read on the SAME two arms (the candidate arm's own window edges) and the same production
  // carriers. ⛔ Independent of the headline metric's sample floor: a short candidate window whose
  // throughput sample is `candidate-sample-too-small` still has guardrail readings, and a guardrail
  // that cannot be measured answers `evaluated:false` — neither face is folded into the other.
  const guardrails = buildGuardrails({
    root,
    baselineArtifactPath: artifactPath,
    baselineLandedIds: baselineLanded.taskIds,
    candidateLandedIds: candidate.taskIds,
    windowStartIso: candidate.windowStart,
    windowEndIso: candidate.windowEnd,
  });
  if (!guardrails.evaluated && guardrails.reason) noteReason("guardrails", guardrails.reason);

  // ── AC-976's disposition half ──
  // Read from the task store (carrier task + its status) and each experiment's OWN artifact. ⛔ 独立于
  // 主指标的样本地板：一个窗口太短的候选臂仍然有十个实验的处置记录，两者互不折叠。
  // AC-984: the two arms' OWN published readings (evaluated + rate) go IN, so every adopted entry's evidence
  // sign is reconciled against them at write time — the carrier cannot be produced with an adopted entry
  // that outlived a sign flip. Unsupplied/unreadable arms ⇒ `armReconciliation:"not-computable"` (named),
  // ⛔ never a reconciled pass and ⛔ never an experiments-level downgrade.
  const experiments = buildExperiments({
    root,
    baselineArm: { evaluated: baseline.evaluated, acceptedLandedTasksPerHour: baseline.acceptedLandedTasksPerHour },
    candidateArm: { evaluated: candidate.evaluated, acceptedLandedTasksPerHour: candidate.acceptedLandedTasksPerHour },
  });
  if (!experiments.evaluated && experiments.reason) noteReason("experiments", experiments.reason);

  const candidateComplexity = buildCandidateComplexity(fullHistory, candidate.taskIds);
  // The baseline axis is the frozen artifact's OWN buckets, verbatim. An unreadable artifact yields
  // [] here, but the baseline arm has already recorded the NAMED refusal — never a silent empty pass.
  const baselineComplexityBuckets = readArtifactComplexityBuckets(artifactPath);
  // AC-975's coverage declaration — built from the SAME two bucket arrays the carrier publishes, so
  // `coverage.*.bucketed` is literally the sum the criterion recomputes (never a separate count).
  const complexityMatched = buildComplexityMatched({
    boundaries: COMPLEXITY_BOUNDARIES,
    floor: MIN_BUCKET_N,
    baseline: {
      buckets: baselineComplexityBuckets,
      landedTasks: baseline.landedTasks,
      windowHours: baseline.windowHours,
      evaluated: baseline.evaluated,
      evaluatedReason: baseline.reason,
    },
    candidate: {
      buckets: candidateComplexity.buckets,
      landedTasks: candidate.landedTasks,
      windowHours: candidate.windowHours,
      evaluated: candidateComplexity.evaluated,
      evaluatedReason: candidateComplexity.reason,
    },
  });
  const pointEstimate = bootstrap.pointEstimate;
  const baseRate = baseline.acceptedLandedTasksPerHour;
  const relativeImprovement =
    pointEstimate !== null && baseRate !== null && baseRate > 0 ? pointEstimate / baseRate : null;

  // ── AC-983's ATTRIBUTION gate ──
  // ONE decision, read by every publishing site below. `capacityConfounded` is true iff this build's
  // capacity block says the arms are NOT comparable — the effect keys are then OMITTED from the carrier
  // (⛔ never `null`: AC-974 skips an absent claim and reads a `null` one as not-evaluated, which would
  // red AC-982's "no exit 3 on a matching producer binding"), the raw readings stay in
  // `attribution.raw`, and the goal-level conclusion stops short of "achieved".
  const attribution = buildCapacityAttribution(effectiveCapacity, { pointEstimate, relativeImprovement });
  const capacityConfounded = attribution.withheld;
  // Absence, not null — see `PublishedBootstrap`.
  const publishedBootstrap: PublishedBootstrap = { ...bootstrap };
  if (capacityConfounded) delete publishedBootstrap.pointEstimate;

  const evaluated =
    baseline.evaluated && changeAnchor.evaluated && candidate.evaluated && bootstrap.evaluated;
  const firstReason = reasons[0]?.reason ?? null;

  // ── AC-981's goal-level conclusion ──
  // Read `goals/` at THIS build (⛔ never a frozen list) and derive the verdict from the SAME numbers
  // published above, so the goal-level record and the per-experiment dispositions cannot diverge
  // silently. `mainMetricEvaluated` is the carrier's own `evaluated` — ONE predicate.
  //
  // AC-987 makes the achieved-AC refutation a MEASUREMENT of the document below (the criteria read
  // `.quay/throughput-ab.json`), so the block is derived TWICE: a draft carrying the not-measured
  // state gives the candidate criteria a carrier-shaped substrate, then the reading is fed into the
  // real derivation. The derivation is pure, so the second pass is the same computation with the
  // measured input — ⛔ not a patch of a published field (a mutation would let the draft's
  // placeholder survive a refusal path).
  const goalFacts = readGoalAcFactsSync(root);
  // AC-992: the INCUMBENT carrier's own goal-level reading, read from the carriers root (the same
  // workspace the runtime carriers come from — `root` in production). It is the chain the continue
  // budget is carried on; ⛔ not a fresh counter, see the constant block above.
  const priorGoalOutcome = readPriorGoalOutcomeSync(carriersRoot);
  // AC-1100: WHICH draft GOAL record is adjudicating this goal, read from `goals/` frontmatter (the
  // record's OWN `subjectGoal` back-link). Read HERE, passed in, so the derivation stays pure and
  // the same reading feeds both passes below — ⛔ never scraped from a title or a reason sentence.
  const draftAdjudication = readDraftAdjudicationSync(root);
  const goalOutcomeBase = {
    root,
    goalFacts,
    mainMetricEvaluated: evaluated,
    baselineRate: baseRate,
    bootstrap,
    guardrails,
    capacityConfounded,
    priorGoalOutcome,
    draftAdjudication,
  } as const;
  const draftGoalOutcome = buildGoalOutcome({
    ...goalOutcomeBase,
    contradictedAchieved: contradictedAchievedNotMeasured("draft pass: the carrier under construction"),
  });

  const draft = {
    schema: SCHEMA,
    version: SCHEMA_VERSION,
    generatedAt: new Date().toISOString(),
    readAt: isoOf(nowMs),
    evaluated,
    reason: evaluated ? null : firstReason,
    detail: evaluated
      ? null
      : (baseline.detail ?? changeAnchor.detail ?? candidate.detail ?? bootstrap.detail ?? null),
    reasons,
    goal: GOAL_ID,
    goalAc: "AC-968",
    producer: PRODUCER_REL,
    producerCommand:
      `node --experimental-strip-types ${PRODUCER_REL} --root ${root} ` +
      `--out ${path.join(root, ".quay", "throughput-ab.json")}`,
    // AC-977: read in THIS run, from the same `root` the command above names — the criterion's
    // `git hash-object` in that root hits the same blob. ⛔ not pushed into `reasons`: the binding is
    // orthogonal to `evaluated`, an unreadable identity does not make the two arms unreadable.
    producerBinding: buildProducerBinding(root),
    root,
    method: {
      acceptedLanded:
        "a distinct task id with a done-flip commit (tasks: 翻 <id> done…) on the target branch inside the arm's half-open window; acceptedLandedTasksPerHour = distinctIds / windowHours",
      reusedFrom: "plugin/scripts/execution-throughput-profile.ts#readGitExtract (the ONE landed-set 口径)",
      targetBranch: fullHistory.targetBranch,
      head: fullHistory.head,
      historyScanEnd: isoOf(historyScanEndMs),
      baselineArm: {
        kind: "frozen-artifact",
        artifact: BASELINE_ARTIFACT_REL,
        window: BASELINE_WINDOW,
        control:
          "recompute the same FROZEN window from git (history scanned through max(read time, baseline end)) " +
          "and demand agreement (integer exactly, rate within tolerance)",
      },
      candidateArm: {
        kind: "rolling-window-since-change-anchor",
        startRule: "max(changeAnchor, baselineWindowEnd)",
        anchorRule: changeAnchor.derivedBy,
        anchor: changeAnchor.iso,
        effectiveStart: effectiveStartIso,
        clampedByBaseline,
        changeAnchorPrecedesBaseline,
        anchorTaskId: changeAnchor.taskId,
        anchorSha: changeAnchor.sha,
        end: isoOf(nowMs),
        sampleFloor: MIN_CANDIDATE_LANDED,
        floorSemantics: "sample-size floor only; the window is fixed BEFORE the reading and is never extended to reach the floor",
      },
      // DERIVED from the two window edges the artifact publishes (硬规则 4: a hardcoded overlap
      // sentence is not a reading — it would keep saying "overlap" after the clamp, and could not
      // say "disjoint" even when it is).
      windowOverlap: {
        rule: "candidate.windowStart >= baseline.windowEnd (half-open windows; a shared edge instant is not an overlap)",
        baselineEnd: baseline.windowEnd,
        candidateStart: candidate.windowStart,
        armsDisjoint: armsDisjoint(baseline, candidate),
      },
      bootstrap: {
        method: bootstrap.method,
        resample: bootstrap.resample,
        assumption: bootstrap.assumption,
        iterations: bootstrap.iterations,
        seed: bootstrap.seed,
      },
      complexity: {
        axes: [...COMPLEXITY_AXES],
        boundaries: COMPLEXITY_BOUNDARIES,
        floor: MIN_BUCKET_N,
        baselineSource: "frozen artifact buckets (verbatim)",
        noExtrapolation: "a bucket with n < floor renders no statistics and nothing is taken from another bucket",
      },
      experiments: {
        set: [...EXPERIMENT_ACS],
        source: "each experiment's OWN artifact under docs/analysis/, projected verbatim (⛔ no disposition is declared here)",
        carrierTaskRule:
          "the task whose frontmatter declares goal_ac: <AC>; adoption additionally requires status=done (AC-976 ③)",
        adoptionBar: EXPERIMENT_ADOPTION_BAR,
        failureRule:
          "a missing/corrupt artifact, a missing carrier task, or a disposition that contradicts its own reading is a NAMED not-evaluated — never silently folded into maintain (硬规则 3b)",
        armReconciliationRule:
          `every adopted entry's evidence.pointEstimate is reconciled in sign against ` +
          `rel = (candidate.acceptedLandedTasksPerHour - baseline.acceptedLandedTasksPerHour) / ` +
          `baseline.acceptedLandedTasksPerHour, recomputed from the two PUBLISHED arms (⛔ not from the ` +
          `bootstrap's pointEstimate); a non-finite pointEstimate is "${REASON.adoptedNonNumericEvidence}" and ` +
          `pointEstimate>0 while rel<=0 is "${REASON.adoptedSignFlipVsTwoArms}" — each a named not-evaluated ` +
          `entry carrying the AC id and the recomputed rel, which sets the block evaluated:false (⛔ never a ` +
          `silent adopted→maintain rewrite). When either arm is not evaluated or a rate is unreadable, ` +
          `armReconciliation="not-computable" + a reason naming the missing input + armRelativeImprovement=null ` +
          `(⛔ not 0, ⛔ not a reconciled pass) and the experiments block is NOT downgraded for that alone.`,
      },
      goalOutcome: {
        goal: GOAL_ID,
        source:
          "goals/AC-*.md frontmatter, read at EVERY build: `goal` selects the goal, `status: active` selects " +
          "the notMet set; the id/goal/status scalars are parsed with gate-script-base.readFrontmatter and " +
          "`criterion` (a folded multi-line scalar that reader cannot represent) with the shared YAML " +
          "frontmatter parser (⛔ no new parser written, ⛔ never a frozen list)",
        exitThreshold: GOAL918_EXIT_THRESHOLD,
        relativeReading:
          "relativeImprovement = bootstrap.pointEstimate / baseline.acceptedLandedTasksPerHour and " +
          "relativeCiHigh = bootstrap.ciHigh / baseline.acceptedLandedTasksPerHour — the SAME ratio 口径 as AC-974",
        rule:
          "evaluated is three-state: an unreadable goals/ ⇒ evaluated:false + reason \"goal-ac-set-unreadable\" + " +
          "notMet:null; a main metric that is not fully evaluated ⇒ evaluated:false + reason " +
          "\"goal-outcome-main-metric-not-evaluated\" + verdict:null; evaluated:true with verdict:null is never " +
          "emitted. verdict = achieved iff bootstrap.evaluated && ciLow>0 && relativeImprovement>=0.10 && " +
          "guardrails.evaluated && guardrailBreaches is empty AND notMet is empty; not-achieved iff that exit " +
          "condition fails AND relativeCiHigh < 0.10; continue otherwise (the CI crosses the threshold, the " +
          "ratio is not computable, or the exit condition holds while ACs remain active). Every verdict carries " +
          "a reading-derived reason (>=8 non-whitespace characters, never a constant sentence). " +
          "guardrailViolations = the sorted names of the guardrails.verdicts arms reading exactly \"fail\" " +
          "when guardrails.evaluated is true, and null when the guards could not be measured " +
          "(an empty array is the MEASURED 'every arm inside its bound', never the unmeasured state); " +
          "a non-empty guardrailViolations forbids verdict \"achieved\" by the exit condition above. " +
          "contradictedAchieved = the sorted ids of ACHIEVED GOAL-918 ACs whose own criterion is decided by " +
          "this carrier's guardrail block (its text names the guardrails block AND reads .quay/throughput-ab.json) " +
          "and which that criterion, RUN against THIS build's document, measures fail; null when the achieved-AC " +
          "set cannot be read or one such criterion could not be evaluated (硬规则 3b), and [] only when every " +
          "such criterion was run and none is refuted. It is a SEPARATE field from notMet on purpose: notMet stays " +
          "exactly the status:active set the refresh routine's ⑤d staleness gate compares set-for-set, so a " +
          "refuted ACHIEVED AC belongs here and ⛔ must never be folded into notMet. " +
          "capacityConfounded = effectiveCapacity.evaluated=true AND effectiveCapacity.verdict='not-comparable' " +
          "(the SAME declaration that makes the carrier omit bootstrap.pointEstimate / complexity.pointEstimate / " +
          "complexity.relativeImprovement); it is one more conjunct of the exit condition, so a confounded A/B " +
          "can never be recorded as 'achieved', and the verdict is 'continue' with a reason naming the confound — " +
          "an effect the carrier withheld is not attributable to the change in either direction. " +
          "continueBudget (AC-992) is an OBJECT iff verdict='continue' and null on achieved / not-achieved / a " +
          "refusal: {consecutiveRounds, maxConsecutiveRounds, source, detail}. consecutiveRounds counts the " +
          "consecutive published carriers (THIS one included) whose goalOutcome.verdict was 'continue', carried " +
          "forward from the incumbent carrier document's own continueBudget (the only retained chain of published " +
          "rounds); a chain restart — a non-continue incumbent, no incumbent, or an unreadable one — starts at 1 " +
          "with its cause NAMED in detail. maxConsecutiveRounds is CONTINUE_BUDGET_MAX_ROUNDS (a safety net, not a " +
          "tuned value). consecutiveRounds > maxConsecutiveRounds is the hold's EXPIRY and it is a DISPOSITION, " +
          "not prose: the verdict is 'not-achieved' (⛔ never another 'continue'), and its reason names the expiry " +
          "reading while stating that the HOLD expiring is ⛔ not a measured negative effect (the effect readings " +
          "are unchanged). Extending an expired hold requires a RECORDED adjudication and ⛔ no adjudication " +
          "carrier is introduced here: the existing records (the goal record's own status, the task store, the " +
          "outstanding AC set) are where a renewal is written down, so this producer never renews a ceiling on " +
          "its own — an unadjudicated expiry keeps concluding until a human rules it. " +
          "dispositionBudget (AC-1100) is an OBJECT iff verdict='not-achieved' and null on continue / achieved / " +
          "a refusal: {draftGoalId, consecutiveRounds, maxConsecutiveRounds, source, detail}. A SETTLED NEGATIVE " +
          "must say who is adjudicating it and how many rounds it has been re-measured — otherwise a negative " +
          "that keeps being re-measured is indistinguishable on the artifact from a measurement still in progress " +
          "(the shape that removed continueBudget at the exact round the hold expired). draftGoalId is the id of " +
          "the goals/GOAL-*.md record that is status:draft and whose own frontmatter subjectGoal names this goal " +
          "(the record's OWN persistent back-link — ⛔ never an id scraped from a title or a reason sentence, and " +
          "⛔ no new adjudication carrier); when several draft records link to it, the HIGHEST id is named " +
          "(deterministic, the same 'latest wins, ties by id' reading derivePendingAdjudication uses); when NONE " +
          "does, draftGoalId is null and detail names that absence — a settled negative nobody is adjudicating, " +
          "which AC-1100's criterion reds on by design rather than a synthesised id. consecutiveRounds counts the " +
          "consecutive published carriers (THIS one included) whose verdict was 'not-achieved' on the SAME " +
          "draftGoalId, carried forward from the incumbent carrier document's own dispositionBudget (the only " +
          "retained chain of published rounds); a chain restart — a different draftGoalId, no incumbent budget, " +
          "or an unreadable one — starts at 1 with its cause NAMED in detail. maxConsecutiveRounds is " +
          "DISPOSITION_BUDGET_MAX_ROUNDS = CONTINUE_BUDGET_MAX_ROUNDS (a SAFETY NET, not a tuned value: it counts " +
          "the same carrier publications on the same cadence — at most one per 120m, at least one per 6h — so the " +
          "two budgets need the same number of rounds to mean 'longer than a working day of repetition'). A " +
          "published carrier NEVER carries consecutiveRounds > maxConsecutiveRounds: at the ceiling the round is " +
          "not a new counted round, it publishes source='ceiling-reached' with consecutiveRounds=" +
          "maxConsecutiveRounds and a detail saying so, and the PUBLISHER (throughput-ab-refresh-routine.ts) " +
          "refuses to re-measure it and reports awaiting-adjudication — ⛔ not a quietly truncated counter, " +
          "⛔ not an M+1 publication.",
      },
    },
    inputs: {
      baselineArtifactPath: artifactPath,
      baselineArtifactSha256: baseline.artifactSha256,
    },
    baseline,
    candidate,
    changeAnchor,
    // AC-983's gate: `pointEstimate` is ABSENT here when the arms are not capacity-comparable. The
    // measurement itself is not lost — it is kept in `effectiveCapacity.attribution.raw`, which is the
    // only place a reader may take it from. `ciLow`/`ciHigh` stay numeric (AC-968/AC-981 read them).
    bootstrap: publishedBootstrap,
    // AC-983 — emitted UNCONDITIONALLY, with its own `evaluated`/`reason`/`attribution`. ⛔ never an
    // omitted block: omission is indistinguishable from a carrier written before this reading existed,
    // which is the state AC-983 rejects.
    effectiveCapacity: { ...effectiveCapacity, attribution },
    guardrails,
    experiments,
    goalOutcome: draftGoalOutcome,
    complexity: {
      evaluated: candidateComplexity.evaluated,
      reason: candidateComplexity.reason,
      baseline: {
        source: `${BASELINE_ARTIFACT_REL}#projects[${BASELINE_PROJECT_ID}].complexity.buckets`,
        buckets: baselineComplexityBuckets,
        nLanded: baseline.landedTasks,
      },
      candidate: candidateComplexity,
      matched: complexityMatched,
      // …and the SAME gate on the complexity block's two effect keys (absent, ⛔ never null).
      ...(capacityConfounded ? {} : { pointEstimate, relativeImprovement }),
      goal918ExitThreshold: GOAL918_EXIT_THRESHOLD,
      meetsGoal918ExitThreshold:
        relativeImprovement === null ? null : relativeImprovement >= GOAL918_EXIT_THRESHOLD,
      note:
        "GOAL-918's exit condition is a >= +10% relative improvement; AC-968's hard gate is only bootstrap.ciLow > 0. " +
        "A bucket below the sample floor is reported, never filled.",
    },
  };

  // AC-987 — the draft above IS the carrier the candidate criteria see (the overlay workspace copies
  // it to `.quay/throughput-ab.json`), so the refutation is judged against THIS build's numbers,
  // not the live carrier's previous ones. The block is then re-derived with the measured reading.
  const contradictedAchieved = evaluateContradictedAchieved({ root, facts: goalFacts, doc: draft });
  const goalOutcome = buildGoalOutcome({ ...goalOutcomeBase, contradictedAchieved });
  return { ...draft, goalOutcome };
}

/** The frozen artifact's own complexity buckets, verbatim (the baseline axis of the complexity
 *  block). An unreadable artifact yields `[]` — the caller's `baseline` arm already carries the
 *  named refusal, so this is never a silent 0-bucket success. */
function readArtifactComplexityBuckets(artifactPath: string): unknown[] {
  try {
    const doc = JSON.parse(fs.readFileSync(artifactPath, "utf8"));
    const project = (doc?.projects ?? []).find((p: any) => p && p.id === BASELINE_PROJECT_ID);
    const buckets = project?.complexity?.buckets;
    return Array.isArray(buckets) ? buckets : [];
  } catch {
    return [];
  }
}

// ── write guard ─────────────────────────────────────────────────────────────────────────────────
//
// The refresh routine (throughput-ab-refresh-routine.ts) NEVER lets a not-fully-evaluated document
// reach the carrier: it runs this script read-only, validates `evaluated === true`, and only then
// renames the staging artifact over the carrier. The script's OWN documented entry point writes the
// carrier unconditionally, so the same downgrade the routine refuses was one hand-run (or one agent
// following ENTRY POINT) away — and a below-floor measurement could replace an evaluated carrier,
// which is exactly the state AC-968/970/973/974/975 read as `not-evaluated`.
//
// This guard closes that gap with the SAME predicate the routine uses (`evaluated === true`), so the
// two cannot disagree about what "fully evaluated" means — one 口径, not a parallel mechanism.
// Invariants:
//   * no incumbent (nothing to lose)            ⇒ write
//   * incumbent `evaluated !== true`            ⇒ write (nothing evaluatable is destroyed)
//   * incumbent `evaluated:true` + fresh `evaluated:true` ⇒ write (superseded, not downgraded)
//   * incumbent `evaluated:true` + fresh NOT    ⇒ REFUSE, bytes untouched, reason named
//   * incumbent unreadable                      ⇒ REFUSE (硬规则 3b: destroying bytes we did not read
//                                                 must not share a shape with "safe to replace")
//   * `--force`                                 ⇒ the operator's explicit override; the write happens
//                                                 and says so on stderr.
//
// ── DESTINATION OWNERSHIP (AC-977, gap-goal918-canonical-carrier-install-guard) ─────────────────
// The invariants above judge WHETHER the fresh document may replace the incumbent's bytes. None of
// them judge WHERE it is being installed, and that is a separate axis with a separate failure: a
// measurement run inside a task worktree is INTERNALLY self-consistent (its `producerBinding` sha
// really is that worktree's blob, `doc.root` really is that worktree), so it passed every check
// here and was still wrong the moment it landed on the CANONICAL `<root>/.quay/throughput-ab.json`
// — the canonical workspace then advertises a reading produced by a producer that exists on no
// production branch, and AC-977's criterion goes red for a reason no writer was responsible for.
// So when — and only when — `--out` has the canonical carrier's shape `<X>/.quay/throughput-ab.json`,
// the document's own `root` must BE the workspace `X`:
//   * `root` matches `X` (both `realpath`'d)      ⇒ this axis has no objection, fall through
//   * `root` names a DIFFERENT workspace          ⇒ REFUSE `carrier-root-does-not-own-destination`
//   * `root` missing / not a string / not absolute ⇒ REFUSE `carrier-root-unreadable`
// ⛔ Three values, not two: "read a root and it does not own this destination" must never share a
// shape with "there was no readable root to compare" (硬规则 3b) — and neither may be spelled as
// "compare nothing, therefore allow". `--force` overrides all three, exactly like the arms above.
// `--out /tmp/scratch.json` has no workspace claim to check, so this axis stays silent there.

export const WRITE_REFUSAL = {
  wouldDowngradeEvaluated: "write-refused-would-downgrade-evaluated-carrier",
  incumbentUnreadable: "write-refused-incumbent-carrier-unreadable",
  rootDoesNotOwnDestination: "carrier-root-does-not-own-destination",
  rootUnreadable: "carrier-root-unreadable",
} as const;
export type WriteRefusalToken = (typeof WRITE_REFUSAL)[keyof typeof WRITE_REFUSAL];

export interface WriteGuardVerdict {
  allowed: boolean;
  reason: WriteRefusalToken | null;
  detail: string;
  /** The incumbent's own `evaluated` reading; `null` when there was no readable incumbent. */
  incumbentEvaluated: boolean | null;
  /** `--force` was passed. */
  forced: boolean;
  /** `--force` actually OVERRODE a refusal this run — the only state worth announcing on stderr. */
  overrode: boolean;
}

/** The workspace that owns a canonical carrier destination — `<X>/.quay/throughput-ab.json` ⇒ `X`.
 *  Returns `null` for any other `--out` shape: a scratch artifact makes no workspace claim, so the
 *  ownership axis has no opinion about it. */
function canonicalDestinationRoot(outPath: string): string | null {
  const out = path.resolve(outPath);
  if (path.basename(out) !== "throughput-ab.json") return null;
  const quayDir = path.dirname(out);
  if (path.basename(quayDir) !== ".quay") return null;
  return path.dirname(quayDir);
}

/** A directory's canonical (symlink-free) absolute form, WITHOUT requiring it to exist: the longest
 *  existing ancestor is `realpath`'d and the not-yet-created tail is appended verbatim. Both sides of
 *  the ownership comparison go through this, so (a) a symlinked destination path cannot smuggle a
 *  foreign root past the check, and (b) two spellings of the SAME directory (`/home/x` vs a
 *  `realpath`'d `/data/home/x`, say) compare equal instead of being refused as strangers. */
function canonicalDirForm(p: string): string {
  const abs = path.resolve(p);
  const tail: string[] = [];
  let head = abs;
  for (;;) {
    let real: string;
    try {
      real = fs.realpathSync(head);
    } catch {
      const parent = path.dirname(head);
      if (parent === head) return abs; // no existing ancestor at all — the lexical form is all we have
      tail.push(path.basename(head));
      head = parent;
      continue;
    }
    return tail.length ? path.join(real, ...tail.reverse()) : real;
  }
}

/** Judge ONE write of `doc` onto `outPath`. Pure except for reading the incumbent's bytes — never
 *  writes, so a refusal leaves the carrier byte-identical by construction (the criterion asserts
 *  this byte-for-byte). */
export function judgeCarrierWrite(
  outPath: string,
  doc: { evaluated?: unknown; reason?: unknown; root?: unknown },
  opts: { force?: boolean } = {},
): WriteGuardVerdict {
  const forced = opts.force === true;
  // Destination ownership runs FIRST: it is a property of the document vs. the path, independent of
  // whether an incumbent happens to exist (the observed defect installed a foreign-root carrier onto
  // a path with no incumbent at all).
  const destinationRoot = canonicalDestinationRoot(outPath);
  if (destinationRoot !== null) {
    const destination = canonicalDirForm(destinationRoot);
    const rawRoot = doc?.root;
    if (typeof rawRoot !== "string" || rawRoot.trim() === "" || !path.isAbsolute(rawRoot)) {
      const detail =
        `the carrier's root is unreadable (${JSON.stringify(rawRoot ?? null)} — expected an absolute path) ` +
        `so it cannot be proved to own the destination ${destination}`;
      return forced
        ? {
            allowed: true,
            reason: null,
            detail: `--force: installing a carrier whose root is UNREADABLE onto ${destination} — ${detail}`,
            incumbentEvaluated: null,
            forced,
            overrode: true,
          }
        : {
            allowed: false,
            reason: WRITE_REFUSAL.rootUnreadable,
            detail: `${detail}; refusing to install a carrier of unknown provenance — rerun with --force to override`,
            incumbentEvaluated: null,
            forced,
            overrode: false,
          };
    }
    const carrierRoot = canonicalDirForm(rawRoot);
    if (carrierRoot !== destination) {
      const detail =
        `the carrier was measured at root ${carrierRoot} but the destination ${destination} belongs to another ` +
        `workspace; a reading produced elsewhere (e.g. inside a task worktree) must not become a workspace's own carrier`;
      return forced
        ? {
            allowed: true,
            reason: null,
            detail: `--force: installing a carrier measured at ${carrierRoot} onto ${destination} — ${detail}`,
            incumbentEvaluated: null,
            forced,
            overrode: true,
          }
        : {
            allowed: false,
            reason: WRITE_REFUSAL.rootDoesNotOwnDestination,
            detail: `${detail} — refusing; the carrier's bytes are unchanged. Re-measure with --root ${destination}, or rerun with --force to override`,
            incumbentEvaluated: null,
            forced,
            overrode: false,
          };
    }
  }
  if (!fs.existsSync(outPath)) {
    return {
      allowed: true,
      reason: null,
      detail: `no incumbent carrier at ${outPath} — nothing is replaced`,
      incumbentEvaluated: null,
      forced,
      overrode: false,
    };
  }
  let incumbent: unknown;
  try {
    incumbent = JSON.parse(fs.readFileSync(outPath, "utf8"));
  } catch (e) {
    const msg = `the incumbent carrier at ${outPath} could not be parsed (${(e as Error).message})`;
    return forced
      ? {
          allowed: true,
          reason: null,
          detail: `--force: replacing an UNREAD incumbent — ${msg}`,
          incumbentEvaluated: null,
          forced,
          overrode: true,
        }
      : {
          allowed: false,
          reason: WRITE_REFUSAL.incumbentUnreadable,
          detail: `${msg}; refusing to overwrite bytes this run did not read (an evaluated carrier may be in there) — rerun with --force to override`,
          incumbentEvaluated: null,
          forced,
          overrode: false,
        };
  }
  const rawEvaluated =
    incumbent && typeof incumbent === "object" ? (incumbent as { evaluated?: unknown }).evaluated : undefined;
  const incumbentEvaluated = typeof rawEvaluated === "boolean" ? rawEvaluated : null;
  if (rawEvaluated !== true) {
    return {
      allowed: true,
      reason: null,
      detail: `the incumbent carrier is evaluated:${JSON.stringify(rawEvaluated ?? null)} — no evaluated measurement is lost`,
      incumbentEvaluated,
      forced,
      overrode: false,
    };
  }
  const freshReason =
    typeof doc?.reason === "string" && doc.reason.trim() !== "" ? doc.reason.trim() : "producer-not-evaluated";
  if (doc?.evaluated === true) {
    return {
      allowed: true,
      reason: null,
      detail: "the fresh measurement is evaluated:true — the incumbent is superseded, not downgraded",
      incumbentEvaluated: true,
      forced,
      overrode: false,
    };
  }
  if (forced) {
    return {
      allowed: true,
      reason: null,
      detail: `--force: an evaluated:true incumbent is REPLACED by a not-fully-evaluated measurement (${freshReason})`,
      incumbentEvaluated: true,
      forced,
      overrode: true,
    };
  }
  return {
    allowed: false,
    reason: WRITE_REFUSAL.wouldDowngradeEvaluated,
    detail:
      `the incumbent carrier at ${outPath} is evaluated:true and the fresh measurement is not (${freshReason}); ` +
      `refusing to replace an evaluated measurement with a not-evaluated one — the carrier's bytes are unchanged; ` +
      `rerun with --force to override`,
    incumbentEvaluated: true,
    forced,
    overrode: false,
  };
}

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────

const CLI_SPEC: CliSpec = {
  usage: "--out <file> [--root <dir>] [--carriers-root <dir>] [--baseline-artifact <file>] [--now <ISO>] [--seed <number>] [--iterations <number>] [--json] [--no-write] [--force]",
  minArgs: 0,
  flags: {
    out: { type: "string", description: "artifact path (REQUIRED; use the MAIN checkout's .quay/)" },
    root: { type: "string", description: "repo root the git readings come from (default: cwd)" },
    "carriers-root": {
      type: "string",
      description:
        "workspace whose .quay/ runtime carriers the capacity reading comes from " +
        "(default: --root; use it when building from a task worktree, which has no .quay/ carriers)",
    },
    "baseline-artifact": { type: "string", description: "frozen 72h profile artifact" },
    now: { type: "string", description: "freeze the candidate window end (ISO)" },
    seed: { type: "string", description: "bootstrap seed (default: DEFAULT_SEED)" },
    iterations: { type: "string", description: "bootstrap iterations (default: 10000)" },
    json: { type: "boolean", description: "print the carrier to stdout" },
    "no-write": { type: "boolean", description: "build + print only, write nothing" },
    force: {
      type: "boolean",
      description: "override the write guard (replace an evaluated carrier with a not-evaluated measurement)",
    },
  },
  unknown: "reject",
  errors: "return",
  help: "return",
};

export function main(argv = process.argv.slice(2)): number {
  const parsed = parseArgs([process.argv[0]!, process.argv[1]!, ...argv], CLI_SPEC);
  if (parsed.help) {
    console.log(USAGE);
    return 0;
  }
  if (parsed.error) {
    console.error(`throughput-ab: ${parsed.error}\n${USAGE}`);
    return 2;
  }
  const outRaw = parsed.flags.out;
  if (typeof outRaw !== "string" || !outRaw) {
    console.error(`throughput-ab: --out <file> is REQUIRED (a default cwd would write the worktree's copy)\n${USAGE}`);
    return 2;
  }
  const rootRaw = typeof parsed.flags.root === "string" ? parsed.flags.root : undefined;
  const root = path.resolve(rootRaw ?? process.cwd());
  const carriersRootRaw =
    typeof parsed.flags["carriers-root"] === "string" ? parsed.flags["carriers-root"] : undefined;
  const artifactRaw =
    typeof parsed.flags["baseline-artifact"] === "string" ? parsed.flags["baseline-artifact"] : undefined;
  let nowMs: number | undefined;
  if (typeof parsed.flags.now === "string") {
    const t = Date.parse(parsed.flags.now);
    if (!Number.isFinite(t)) {
      console.error(`throughput-ab: --now is not an ISO timestamp: ${parsed.flags.now}`);
      return 2;
    }
    nowMs = t;
  }
  let seed: number | undefined;
  if (typeof parsed.flags.seed === "string") {
    const n = Number(parsed.flags.seed);
    if (!Number.isInteger(n)) {
      console.error(`throughput-ab: --seed must be an integer, got ${parsed.flags.seed}`);
      return 2;
    }
    seed = n;
  }
  let iterations: number | undefined;
  if (typeof parsed.flags.iterations === "string") {
    const n = Number(parsed.flags.iterations);
    if (!Number.isInteger(n) || n <= 0) {
      console.error(`throughput-ab: --iterations must be a positive integer, got ${parsed.flags.iterations}`);
      return 2;
    }
    iterations = n;
  }

  const doc = buildCarrier({ root, carriersRoot: carriersRootRaw, baselineArtifact: artifactRaw, nowMs, seed, iterations });
  const out = path.resolve(outRaw);
  if (parsed.flags.json) console.log(JSON.stringify(doc, null, 2));
  if (parsed.flags["no-write"]) {
    console.error(`--no-write: would have written ${out}`);
  } else {
    // The write guard runs BEFORE any handle is opened on `out`: a refusal cannot leave the carrier
    // half-written, and `--no-write` never even reads it.
    const guard = judgeCarrierWrite(out, doc, { force: parsed.flags.force === true });
    if (!guard.allowed) {
      console.error(`throughput-ab: ${guard.reason} — ${guard.detail}`);
      return 1;
    }
    if (guard.overrode) console.error(`throughput-ab: ${guard.detail}`);
    try {
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.writeFileSync(out, `${JSON.stringify(doc, null, 2)}\n`);
    } catch (e) {
      console.error(`throughput-ab: cannot write ${out}: ${(e as Error).message}`);
      return 1;
    }
  }
  if (!parsed.flags.json) {
    console.log(
      `throughput-ab: ${doc.evaluated ? "evaluated" : `NOT-EVALUATED (${doc.reason})`} ` +
        `baseline=${doc.baseline.acceptedLandedTasksPerHour ?? "—"} ` +
        `candidateLanded=${doc.candidate.landedTasks} ` +
        `candidate=${doc.candidate.acceptedLandedTasksPerHour ?? "—"} ` +
        `ciLow=${doc.bootstrap.ciLow ?? "—"} ` +
        `guardrails=${
          doc.guardrails.evaluated ? (doc.guardrails.satisfied ? "ok" : "violated") : `NOT-EVALUATED (${doc.guardrails.reason})`
        } ` +
        `capacity=${
          doc.effectiveCapacity.evaluated
            ? `${doc.effectiveCapacity.verdict} (slotHoursRatio=${formatNum(doc.effectiveCapacity.slotHoursRatio)})`
            : `NOT-EVALUATED (${doc.effectiveCapacity.reason})`
        } ` +
        // AC-983's gate, said out loud: when the effect keys are withheld the summary must NOT go on to
        // print a bare effect percentage as if it were the change's — the old line reported the two arm
        // rates and left the reader to infer an effect the carrier had just declined to attribute.
        `attribution=${
          doc.effectiveCapacity.attribution.withheld
            ? `WITHHELD (${doc.effectiveCapacity.attribution.reason})`
            : doc.effectiveCapacity.attribution.reason
              ? `published — ${doc.effectiveCapacity.attribution.reason}`
              : `published (${CAPACITY_ATTRIBUTION_REASON.comparable})`
        } ` +
        `experiments=${
          doc.experiments.evaluated
            ? `${doc.experiments.summary.adopted} adopted / ${doc.experiments.summary.maintain} maintain`
            : `NOT-EVALUATED (${doc.experiments.reason})`
        } ` +
        `contradictedAchieved=${
          doc.goalOutcome.contradictedAchieved === null
            ? `NOT-EVALUATED (${doc.goalOutcome.inputs.contradictedAchievedDetail})`
            : doc.goalOutcome.contradictedAchieved.length
              ? doc.goalOutcome.contradictedAchieved.join(",")
              : "none"
        } -> ${out}`,
    );
  }
  return 0;
}

if (isDirectEntry(import.meta, process.argv[1], "throughput-ab")) {
  // ⛔ `process.exit(main())` truncates the `--json` document at the pipe buffer (~8 KB): stdout to
  // a PIPE is asynchronous, and an immediate exit discards whatever has not been flushed yet — the
  // carrier is 40+ KB, so every `| node -e` consumer parsed a HALF document (SyntaxError, not a
  // verdict). Setting `exitCode` keeps the same exit status and lets Node drain stdout before exit.
  process.exitCode = main();
}
