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
// * baseline arm = FROZEN. `docs/analysis/execution-throughput-profile-72h.json` (quay entry,
//   36 accepted / 72h = 0.5 tasks/h over 2026-12-07T23:00:00Z → 2026-12-10T23:00:00Z). It is never
//   re-derived into the arm: it is read verbatim, and a CONTROL re-computes the same window from git
//   and demands byte-for-byte agreement (36 ids, 0.5 tasks/h). A mismatch is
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
// Flags: --out <file> (REQUIRED) · --root <dir> (default cwd) · --baseline-artifact <file> (default
//        <root>/docs/analysis/execution-throughput-profile-72h.json) · --now <ISO> (default: the
//        read time) · --seed <number> · --iterations <number> (default 10000) · --json ·
//        --no-write · --help
// Exit: 0 when an artifact is produced (not-evaluated faces live IN the artifact — the same contract
// as the profile), 1 when the artifact cannot be written, 2 on a usage error.

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
// ONE 口径 for the landed set + ONE hash + ONE point-percentile convention. ⛔ nothing re-derived.
import {
  readGitExtract,
  sha256Hex,
  isoOf,
  CHANGED_LINE_BUCKETS,
  TOUCHES_BUCKETS,
  TEST_TIERS,
  MIN_BUCKET_N,
  countsTowardChangedLines,
  testTierOf,
  type GitExtract,
} from "./execution-throughput-profile.ts";
import { quantile } from "./dist-stats.ts";
import { extractTouchesSection, parseTouchEntries } from "./touches-parser.ts";
import { isDirectEntry, seededRng, parseArgs, type CliSpec } from "./gate-script-base.ts";

// ── constants ─────────────────────────────────────────────────────────────────────────────────────

export const SCHEMA = "quay.goal918-throughput-ab";
export const SCHEMA_VERSION = 1;
/** The FROZEN baseline window — a property of the artifact, recorded here so a reader can check the
 *  control without opening git. ⛔ Never widened to make the candidate look better. */
export const BASELINE_WINDOW = {
  startIso: "2026-12-07T23:00:00.000Z",
  endIso: "2026-12-10T23:00:00.000Z",
  hours: 72,
} as const;
export const BASELINE_ARTIFACT_REL = "docs/analysis/execution-throughput-profile-72h.json";
export const BASELINE_PROJECT_ID = "quay";
/** AC-968's sample floor: below this the arm is reported, not filled. */
export const MIN_CANDIDATE_LANDED = 10;
/** Deterministic by construction; the value is recorded in the artifact and re-used by replays. */
export const DEFAULT_SEED = 91820261211;
export const DEFAULT_ITERATIONS = 10000;
/** GOAL-918's exit condition is a >= +10% improvement (AC-968's hard gate is only ciLow > 0). */
export const GOAL918_EXIT_THRESHOLD = 0.1;
/** The anchor predicate: the goal's own AC family, read from the landed task file's FRONTMATTER. */
export const GOAL_AC_RE = /^goal_ac:\s*AC-9[5-6][0-9]\b/m;
/** Numeric agreement tolerance for the frozen-baseline control (integers are compared exactly). */
export const BASELINE_RATE_TOLERANCE = 1e-9;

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
} as const;
export type ReasonToken = (typeof REASON)[keyof typeof REASON];

const USAGE =
  "usage: throughput-ab.ts --out <file> [--root <dir>] [--baseline-artifact <file>] [--now <ISO>] " +
  "[--seed <number>] [--iterations <number>] [--json] [--no-write] [--help]";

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
    recomputedAcceptedLandedTasks: number | null;
    recomputedTasksPerHour: number | null;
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
  const rateEqual =
    controlEvaluated &&
    recomputed.acceptedLandedTasksPerHour !== null &&
    Math.abs(recomputed.acceptedLandedTasksPerHour - rate) <= BASELINE_RATE_TOLERANCE;
  const reproduced = controlEvaluated ? countEqual && rateEqual : null;
  const controlReason: ReasonToken | null = !controlEvaluated
    ? REASON.gitExtractNotEvaluated
    : reproduced
      ? null
      : REASON.baselineNotReproduced;
  const controlDetail = controlEvaluated
    ? `recomputed ${recomputed.landedTasks} distinct / ${recomputed.windowHours}h = ` +
      `${recomputed.acceptedLandedTasksPerHour} tasks/h; artifact ${accepted} / ${artifactWindow!.hours}h = ${rate}`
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
      recomputedAcceptedLandedTasks: controlEvaluated ? recomputed.landedTasks : null,
      recomputedTasksPerHour: controlEvaluated ? recomputed.acceptedLandedTasksPerHour : null,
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
  if (specs.length === 0) return [];
  let out: Buffer;
  try {
    out = execFileSync("git", ["-C", root, "cat-file", "--batch"], {
      input: specs.map((s) => `${s}\n`).join(""),
      maxBuffer: 1 << 30,
      stdio: ["pipe", "pipe", "ignore"],
    });
  } catch {
    return specs.map(() => null);
  }
  const results: (string | null)[] = [];
  let pos = 0;
  const NL = 0x0a;
  for (let i = 0; i < specs.length; i++) {
    const nl = out.indexOf(NL, pos);
    if (nl < 0) {
      // The stream ended early: every remaining spec is UNREADABLE, not empty.
      while (results.length < specs.length) results.push(null);
      break;
    }
    const header = out.toString("utf8", pos, nl);
    const parts = header.split(" ");
    if (parts.length === 3 && /^(blob|tree|commit|tag)$/.test(parts[1]!) && Number.isFinite(Number(parts[2]))) {
      const size = Number(parts[2]);
      const start = nl + 1;
      results.push(out.toString("utf8", start, start + size));
      pos = start + size + 1; // the batch stream appends one LF after each object body
    } else {
      results.push(null); // "<spec> missing" / "ambiguous" — unreadable, never ""
      pos = nl + 1;
    }
  }
  return results;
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

// ── the carrier document ─────────────────────────────────────────────────────────────────────────

export interface CarrierOptions {
  root: string;
  baselineArtifact?: string;
  nowMs?: number;
  seed?: number;
  iterations?: number;
}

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
  root: string;
  method: Record<string, unknown>;
  inputs: Record<string, unknown>;
  baseline: BaselineReading;
  candidate: ArmReading & { evaluated: boolean; reason: ReasonToken | null; detail: string | null };
  changeAnchor: ChangeAnchorReading;
  bootstrap: BootstrapResult;
  complexity: {
    evaluated: boolean;
    reason: string | null;
    baseline: { source: string; buckets: unknown[]; nLanded: number | null };
    candidate: CandidateComplexity;
    pointEstimate: number | null;
    relativeImprovement: number | null;
    goal918ExitThreshold: number;
    meetsGoal918ExitThreshold: boolean | null;
    note: string;
  };
}

/** Build the whole two-arm reading. Pure except for git/fs READS — it never writes. */
export function buildCarrier(opts: CarrierOptions): CarrierDoc {
  const root = path.resolve(opts.root);
  const artifactPath = path.resolve(opts.baselineArtifact ?? path.join(root, BASELINE_ARTIFACT_REL));
  const nowMs = opts.nowMs ?? Date.now();
  const seed = opts.seed ?? DEFAULT_SEED;
  const iterations = opts.iterations ?? DEFAULT_ITERATIONS;
  const reasons: { stage: string; reason: ReasonToken }[] = [];
  const noteReason = (stage: string, reason: ReasonToken) => reasons.push({ stage, reason });

  // ONE full-history git extract serves the anchor scan AND the candidate window; the profile's
  // readGitExtract is the only done-flip parser (nothing re-derived here).
  // The scan end is the LATER of the read time and the frozen baseline's end: the baseline CONTROL
  // is a check of the artifact's fixed past window (it must reproduce 36 / 72h even under a
  // time-traveled `--now`, otherwise a negative-control run reports `baseline-not-reproduced` and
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

  const bootstrap =
    baseline.evaluated && candidate.evaluated
      ? bootstrapRateDifference(
          {
            ...baseline,
            // The resampling frame is the baseline window's OWN landed set (first flip per distinct
            // id), read through the same ONE口径 — never the artifact's aggregate alone.
            ...readArmWindow(
              fullHistory.landed,
              Date.parse(BASELINE_WINDOW.startIso),
              Date.parse(BASELINE_WINDOW.endIso),
            ),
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

  const candidateComplexity = buildCandidateComplexity(fullHistory, candidate.taskIds);
  // The baseline axis is the frozen artifact's OWN buckets, verbatim. An unreadable artifact yields
  // [] here, but the baseline arm has already recorded the NAMED refusal — never a silent empty pass.
  const baselineComplexityBuckets = readArtifactComplexityBuckets(artifactPath);
  const pointEstimate = bootstrap.pointEstimate;
  const baseRate = baseline.acceptedLandedTasksPerHour;
  const relativeImprovement =
    pointEstimate !== null && baseRate !== null && baseRate > 0 ? pointEstimate / baseRate : null;

  const evaluated =
    baseline.evaluated && changeAnchor.evaluated && candidate.evaluated && bootstrap.evaluated;
  const firstReason = reasons[0]?.reason ?? null;

  return {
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
    goal: "GOAL-918",
    goalAc: "AC-968",
    producer: "plugin/scripts/throughput-ab.ts",
    producerCommand:
      `node --experimental-strip-types plugin/scripts/throughput-ab.ts --root ${root} ` +
      `--out ${path.join(root, ".quay", "throughput-ab.json")}`,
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
        axes: ["changedLines", "touches", "testTier"],
        boundaries: {
          changedLines: CHANGED_LINE_BUCKETS.map((b) => b.id),
          touches: TOUCHES_BUCKETS.map((b) => b.id),
          testTier: [...TEST_TIERS],
        },
        floor: MIN_BUCKET_N,
        baselineSource: "frozen artifact buckets (verbatim)",
        noExtrapolation: "a bucket with n < floor renders no statistics and nothing is taken from another bucket",
      },
    },
    inputs: {
      baselineArtifactPath: artifactPath,
      baselineArtifactSha256: baseline.artifactSha256,
    },
    baseline,
    candidate,
    changeAnchor,
    bootstrap,
    complexity: {
      evaluated: candidateComplexity.evaluated,
      reason: candidateComplexity.reason,
      baseline: {
        source: `${BASELINE_ARTIFACT_REL}#projects[${BASELINE_PROJECT_ID}].complexity.buckets`,
        buckets: baselineComplexityBuckets,
        nLanded: baseline.landedTasks,
      },
      candidate: candidateComplexity,
      pointEstimate,
      relativeImprovement,
      goal918ExitThreshold: GOAL918_EXIT_THRESHOLD,
      meetsGoal918ExitThreshold:
        relativeImprovement === null ? null : relativeImprovement >= GOAL918_EXIT_THRESHOLD,
      note:
        "GOAL-918's exit condition is a >= +10% relative improvement; AC-968's hard gate is only bootstrap.ciLow > 0. " +
        "A bucket below the sample floor is reported, never filled.",
    },
  };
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

// ── CLI ─────────────────────────────────────────────────────────────────────────────────────────

const CLI_SPEC: CliSpec = {
  usage: "--out <file> [--root <dir>] [--baseline-artifact <file>] [--now <ISO>] [--seed <number>] [--iterations <number>] [--json] [--no-write]",
  minArgs: 0,
  flags: {
    out: { type: "string", description: "artifact path (REQUIRED; use the MAIN checkout's .quay/)" },
    root: { type: "string", description: "repo root the git readings come from (default: cwd)" },
    "baseline-artifact": { type: "string", description: "frozen 72h profile artifact" },
    now: { type: "string", description: "freeze the candidate window end (ISO)" },
    seed: { type: "string", description: "bootstrap seed (default: DEFAULT_SEED)" },
    iterations: { type: "string", description: "bootstrap iterations (default: 10000)" },
    json: { type: "boolean", description: "print the carrier to stdout" },
    "no-write": { type: "boolean", description: "build + print only, write nothing" },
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

  const doc = buildCarrier({ root, baselineArtifact: artifactRaw, nowMs, seed, iterations });
  const out = path.resolve(outRaw);
  if (parsed.flags.json) console.log(JSON.stringify(doc, null, 2));
  if (parsed.flags["no-write"]) {
    console.error(`--no-write: would have written ${out}`);
  } else {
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
        `ciLow=${doc.bootstrap.ciLow ?? "—"} -> ${out}`,
    );
  }
  return 0;
}

if (isDirectEntry(import.meta, process.argv[1], "throughput-ab")) {
  process.exit(main());
}
