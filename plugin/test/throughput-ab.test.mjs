// @test-group engine
// throughput-ab.test.mjs — task gap-goal918-throughput-ab-production-carrier (GOAL-918 / AC-968).
//
// The five arms the task's Plan step 8 requires, plus the two POSITIVE CONTROLS 硬规则 2 demands
// (a predicate must be dry-run against a KNOWN-TRUE sample before its zero is trusted):
//   (a) both arms readable        ⇒ evaluated:true AND same seed reproduces the same ciLow
//   (b) baseline artifact missing ⇒ evaluated:false, reason "baseline-artifact-missing"
//   (c) baseline recompute ≠ artifact ⇒ evaluated:false, reason "baseline-not-reproduced"
//   (d) candidate n < 10          ⇒ evaluated:false, reason "candidate-sample-too-small", and the
//                                   REAL landedTasks count is recorded (⛔ not 0, not an absent field)
//   (e) carrier/artifact corrupt  ⇒ evaluated:false, reason "baseline-artifact-corrupt"
//   (f) anchor BEFORE baseline end ⇒ the candidate start is CLAMPED to baseline.windowEnd; landings
//                                   inside the baseline window are NOT counted in the candidate arm
//                                   and later ones are (a real clamp control: unclamped it is 77)
//   (g) read time < baseline end  ⇒ evaluated:false + "candidate-window-empty"; the rate is null and
//                                   the landed count is a REAL 0 — never a 0/h "success" (硬规则 3b)
//   (+) predicate controls: the goal_ac FRONTMATTER predicate and the `git cat-file --batch`
//       reader are each asserted to match a known-true sample and reject a known-false one.
//
// WHY A FIXTURE REPO (and not the live one): the frozen baseline window is in the past, and its
// 36-distinct / 0.5-tasks-per-hour reading is a FIXED contract. The fixture reproduces EXACTLY that
// reading inside the frozen window, so the control is exercised with the real numbers while staying
// hermetic (no live-history dependency, no writes outside os.tmpdir()).
//
// 硬规则 3b: every unreadable input is asserted to produce `evaluated:false` + a NAMED reason AND
// explicitly NOT a success-shaped 0 (`acceptedLandedTasksPerHour !== 0`, no fabricated fields).
//
// Run: node --test plugin/test/throughput-ab.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { execFileSync } from "node:child_process";
// The SAME YAML parser the goal store serializes with: the criteria's own text is folded to 80
// columns, so reading it out of the file any other way would judge a paraphrase (AC-982's guard).
import YAML from "yaml";
import {
  buildCarrier,
  buildExperiments,
  bootstrapRateDifference,
  buildCandidateComplexity,
  buildComplexityMatched,
  COMPLEXITY_BOUNDARIES,
  EXPERIMENT_ACS,
  frontmatterOf,
  judgeCarrierWrite,
  main,
  readObjectsAt,
  readArmWindow,
  GOAL_AC_RE,
  BASELINE_WINDOW,
  BASELINE_ARTIFACT_REL,
  BASELINE_RATE_DECIMALS,
  MIN_CANDIDATE_LANDED,
  REASON,
  WRITE_REFUSAL,
  quantizeArtifactRate,
  // AC-983 — the capacity block's own vocabulary (imported, ⛔ never re-spelled in this file: a local
  // copy of a reason token would let a renamed production token keep passing here).
  CAPACITY_REASON,
  CAPACITY_ATTRIBUTION_REASON,
  CAPACITY_VERDICTS,
  MIN_CAPACITY_COVERAGE_RATIO,
  MIN_PSI_SAMPLES,
  GOAL918_EXIT_THRESHOLD,
} from "../scripts/throughput-ab.ts";
import { readGitExtract } from "../scripts/execution-throughput-profile.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const BASELINE_START_MS = Date.parse(BASELINE_WINDOW.startIso);
const BASELINE_END_MS = Date.parse(BASELINE_WINDOW.endIso);
// ⛔ Every fixture time below is DERIVED from BASELINE_WINDOW, never a literal: a refrozen window
// (GOAL-918 phase 2 moved it to 2026-12-09T17:00Z → 2026-12-12T17:00Z) must move the fixtures with
// it, otherwise the control reads "not reproduced" for a reason that is the fixture's, not the
// producer's.
const NOW_MS = BASELINE_END_MS + 90 * 60 * 1000; // 90 min after the frozen window ends
const ANCHOR_ISO = "2026-12-07T02:06:01Z"; // the change anchor stays BEFORE the frozen window
const isoAt = (ms) => new Date(ms).toISOString();

// ── fixture helpers ──────────────────────────────────────────────────────────────────────────────

function git(dir, args, extraEnv = {}) {
  return execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    env: { ...process.env, ...extraEnv },
  });
}

/** A clean temp repo on `develop` (the target branch readGitExtract resolves first). */
function mkRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-throughput-ab-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  git(dir, ["init", "-q"]);
  git(dir, ["config", "user.email", "fixture@example.test"]);
  git(dir, ["config", "user.name", "fixture"]);
  git(dir, ["config", "commit.gpgsign", "false"]);
  git(dir, ["checkout", "-q", "-b", "develop"]);
  return dir;
}

function commitFile(repo, rel, content, { date, subject }) {
  const abs = path.join(repo, rel);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  fs.writeFileSync(abs, content);
  git(repo, ["add", "-A"]);
  git(repo, ["commit", "-q", "-m", subject], {
    GIT_AUTHOR_DATE: date,
    GIT_COMMITTER_DATE: date,
  });
}

const taskFile = (id, extraFrontmatter = "") =>
  `---\nid: ${id}\n${extraFrontmatter}---\n## Proposal\nfixture landing\n`;

const DONE_SUBJECT = (id) => `tasks: 翻 ${id} done（fixture fan-in）`;

/** Build the healthy fixture: an anchor BEFORE the frozen window, exactly `baselineCount` distinct
 *  done-flips INSIDE the frozen window (so the control reproduces `baselineCount / 72h`), then
 *  `extras` more after it (so the candidate arm clears the 10-sample floor with a rate above the
 *  baseline). */
function buildHealthyFixture(t, { baselineCount = 36, extras = 40 } = {}) {
  const repo = mkRepo(t);
  commitFile(repo, "README.md", "fixture\n", {
    date: "2026-12-06T00:00:00Z",
    subject: "init fixture",
  });
  // The change anchor: the first done-flip whose OWN task file frontmatter carries the goal's AC.
  commitFile(repo, "tasks/anchor-task.md", taskFile("anchor-task", "goal_ac: AC-951\n"), {
    date: ANCHOR_ISO,
    subject: DONE_SUBJECT("anchor-task"),
  });
  // `baselineCount` distinct landings spread EVENLY inside the frozen window (one slot of margin at
  // each edge), so the count holds for any fixture size — a fixed 2h step would push a larger
  // `baselineCount` past the window end and silently shrink the reproduced count.
  const baseStepMs = Math.floor((BASELINE_END_MS - BASELINE_START_MS) / (baselineCount + 1));
  for (let i = 0; i < baselineCount; i++) {
    const iso = isoAt(BASELINE_START_MS + (i + 1) * baseStepMs);
    commitFile(repo, `tasks/fixture-base-${i}.md`, taskFile(`fixture-base-${i}`), {
      date: iso,
      subject: DONE_SUBJECT(`fixture-base-${i}`),
    });
  }
  for (let i = 0; i < extras; i++) {
    const iso = isoAt(BASELINE_END_MS + (i + 5) * 60 * 1000);
    commitFile(repo, `tasks/fixture-extra-${i}.md`, taskFile(`fixture-extra-${i}`), {
      date: iso,
      subject: DONE_SUBJECT(`fixture-extra-${i}`),
    });
  }
  return repo;
}

/** The frozen artifact the healthy fixture reproduces: window/hours verbatim, quay landed 36/0.5.
 *  `retry` is the CONTROL the guardrail block re-derives the baseline worker-rounds reading from;
 *  a minimal artifact that omits it must make the guards answer `not-evaluated`, never pass. */
function writeArtifact(t, {
  acceptedTasks = 36,
  // The REAL producer quantizes every ratio to 1e-6 (`ratio()` in execution-throughput-profile.ts),
  // so the fixture artifact does too — an unquantized `n/72` here would make the control compare a
  // 6dp artifact reading against a full-precision recomputation.
  tasksPerHour = quantizeArtifactRate(acceptedTasks / BASELINE_WINDOW.hours),
  raw = null,
  retry = { nTasks: 36, nRounds: 55, roundsPerTaskP50: 1, roundsPerTaskP95: 3 },
} = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-throughput-ab-artifact-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const p = path.join(dir, "profile.json");
  if (raw !== null) {
    fs.writeFileSync(p, raw);
  } else {
    const doc = {
      schema: "quay.execution-throughput-profile",
      version: 1,
      generatedAt: "2026-12-11T00:08:13.371Z",
      window: {
        start: BASELINE_WINDOW.startIso,
        end: BASELINE_WINDOW.endIso,
        hours: BASELINE_WINDOW.hours,
        timezone: "UTC",
      },
      projects: [
        {
          id: "quay",
          evaluated: true,
          reason: null,
          landed: {
            acceptedTasks,
            landedCommits: acceptedTasks,
            windowHours: BASELINE_WINDOW.hours,
            tasksPerHour,
            denominator: "distinct done-flip task ids / 72h window",
          },
          ...(retry === null ? {} : { retry }),
          complexity: {
            evaluated: true,
            reason: null,
            buckets: [
              { axis: "changedLines", bucket: "0-50", n: 2, insufficientSample: true, reason: "insufficient", stats: null, denominator: "n=2" },
            ],
          },
        },
      ],
    };
    fs.writeFileSync(p, JSON.stringify(doc, null, 2));
  }
  return p;
}

const buildOpts = (repo, artifact, extra = {}) => ({
  root: repo,
  baselineArtifact: artifact,
  nowMs: NOW_MS,
  seed: 424242,
  iterations: 400,
  ...extra,
});

// ── guardrail fixture helpers (AC-973) ─────────────────────────────────────────────────────────

/** The healthy fixture's landed ids per arm, matching buildHealthyFixture's commit times. */
const baselineLandedIds = (n = 36) => Array.from({ length: n }, (_, i) => `fixture-base-${i}`);
const candidateLandedIds = (n = 40) => Array.from({ length: n }, (_, i) => `fixture-extra-${i}`);

/** The PRODUCTION rounds distribution measured on the frozen window (23 tasks with 1 round, 8 with
 *  2, 4 with 3, 1 with 4 ⇒ the frozen artifact's own roundsPerTaskP50=1 / P95=3). Pinning the fixture
 *  to the real distribution keeps the control exercised with the numbers it must reproduce. */
const BASELINE_ROUND_COUNTS = [...Array(23).fill(1), ...Array(8).fill(2), ...Array(4).fill(3), 4];
/** A candidate arm that landed every task on its FIRST round. */
const CANDIDATE_ROUND_COUNTS = (n = 40) => Array(n).fill(1);

/** Expand per-task round counts into `worker-outcome` records inside one arm's window. */
function workerOutcomeRecords(ids, counts, tsBaseIso, stepMs = 60_000) {
  const base = Date.parse(tsBaseIso);
  const out = [];
  let k = 0;
  ids.forEach((id, i) => {
    for (let r = 0; r < (counts[i] ?? 1); r++) {
      out.push({
        ts: new Date(base + k++ * stepMs).toISOString(),
        task: id,
        final_state: "completed",
        exit_code: 0,
        reconstructed: false,
      });
    }
  });
  return out;
}

function statusEvent(tsIso, taskId, from, to, kind = "promote") {
  return { ts: tsIso, taskId, from, to, kind };
}

/** Write the guardrail carriers into the fixture repo's (gitignored) `.quay/`. Each carrier starts
 *  with one record BEFORE the frozen window so the coverage witness holds — the truncated-carrier
 *  case is exercised explicitly by `firstTs`. */
function writeGuardrailCarriers(repo, {
  workerOutcome = [],
  statusEvents = [],
  firstTs = isoAt(BASELINE_START_MS - 24 * 60 * 60 * 1000),
} = {}) {
  const dir = path.join(repo, ".quay");
  fs.mkdirSync(dir, { recursive: true });
  const rows = (recs) => recs.map((r) => JSON.stringify(r)).join("\n") + "\n";
  fs.writeFileSync(
    path.join(dir, "worker-outcome.jsonl"),
    rows([{ ts: firstTs, task: "carrier-witness", final_state: "completed" }, ...workerOutcome]),
  );
  fs.writeFileSync(
    path.join(dir, "task-status-events.jsonl"),
    rows([statusEvent(firstTs, "carrier-witness", "todo", "ready"), ...statusEvents]),
  );
}

/** The healthy guardrail fixture: the same git fixture the headline tests use, plus production-shaped
 *  carriers and a frozen artifact whose `retry` block the baseline arm reproduces. Every piece can be
 *  overridden so a negative arm changes exactly ONE input. */
const DEFAULT_BASELINE_STATUS = [
  statusEvent(isoAt(BASELINE_START_MS + 1 * 60 * 60 * 1000), "fixture-base-1", "ready", "done"),
  statusEvent(isoAt(BASELINE_START_MS + 2 * 60 * 60 * 1000), "fixture-base-2", "done", "ready", "retreat"),
  statusEvent(isoAt(BASELINE_START_MS + 3 * 60 * 60 * 1000), "fixture-base-3", "done", "ready", "retreat"),
  statusEvent(isoAt(BASELINE_START_MS + 4 * 60 * 60 * 1000), "fixture-base-4", "ready", "needs-human", "escalate"),
];
const DEFAULT_CANDIDATE_STATUS = [
  statusEvent(isoAt(BASELINE_END_MS + 10 * 60 * 1000), "fixture-extra-1", "ready", "done"),
  statusEvent(isoAt(BASELINE_END_MS + 11 * 60 * 1000), "fixture-extra-2", "done", "ready", "retreat"),
  statusEvent(isoAt(BASELINE_END_MS + 12 * 60 * 1000), "fixture-extra-3", "ready", "needs-human", "escalate"),
];

function buildGuardrailFixture(t, opts = {}) {
  const extras = opts.extras ?? 40;
  const repo = buildHealthyFixture(t, { extras });
  const workerOutcome = opts.workerOutcome ?? [
    ...workerOutcomeRecords(baselineLandedIds(), BASELINE_ROUND_COUNTS, isoAt(BASELINE_START_MS + 60 * 60 * 1000)),
    // 1s apart: every candidate round must sit inside [baseline end, NOW_MS) = a 90-minute window.
    ...workerOutcomeRecords(candidateLandedIds(extras), CANDIDATE_ROUND_COUNTS(extras), isoAt(BASELINE_END_MS + 60 * 60 * 1000), 1_000),
  ];
  writeGuardrailCarriers(repo, {
    workerOutcome,
    statusEvents: [...(opts.baselineStatus ?? DEFAULT_BASELINE_STATUS), ...(opts.candidateStatus ?? DEFAULT_CANDIDATE_STATUS)],
    firstTs: opts.firstTs,
  });
  return { repo, artifact: writeArtifact(t, opts.artifact ?? {}) };
}

// ── (a) both arms readable + same-seed reproducibility ──────────────────────────────────────────

test("(a) healthy fixture: evaluated:true, control reproduces 36/0.5, same seed reproduces ciLow", (t) => {
  const repo = buildHealthyFixture(t);
  const artifact = writeArtifact(t);
  const doc = buildCarrier(buildOpts(repo, artifact));

  assert.equal(doc.evaluated, true, `expected evaluated:true, got reason=${doc.reason} detail=${doc.detail}`);
  assert.equal(doc.reason, null);
  // The frozen baseline is read verbatim AND reproduced from git in the same window.
  assert.equal(doc.baseline.acceptedLandedTasksPerHour, 0.5);
  assert.equal(doc.baseline.landedTasks, 36);
  assert.equal(doc.baseline.control.reproduced, true);
  assert.equal(doc.baseline.control.recomputedAcceptedLandedTasks, 36);
  assert.equal(doc.baseline.control.recomputedTasksPerHour, 0.5);
  // The candidate window STARTS at the frozen baseline's end (AC-970's exclusive-arm rule): the
  // raw anchor precedes the baseline, so the clamp is what makes the two arms disjoint.
  assert.equal(doc.changeAnchor.taskId, "anchor-task");
  assert.equal(doc.changeAnchor.evaluated, true);
  assert.equal(doc.candidate.windowStart, new Date(BASELINE_END_MS).toISOString());
  assert.equal(doc.candidate.windowEnd, new Date(NOW_MS).toISOString());
  assert.equal(doc.candidate.landedTasks, 40, "only the 40 post-baseline landings count");
  assert.ok(doc.candidate.acceptedLandedTasksPerHour > 0.5);
  assert.ok(Number.isFinite(doc.bootstrap.ciLow));
  assert.ok(doc.bootstrap.ciLow > 0, `ciLow must clear AC-968's hard gate, got ${doc.bootstrap.ciLow}`);
  assert.equal(doc.bootstrap.seed, 424242);
  assert.equal(doc.bootstrap.iterations, 400);

  // Same input + same seed ⇒ the same ciLow (the reproducibility primitive the artifact records).
  const again = buildCarrier(buildOpts(repo, artifact));
  assert.equal(again.bootstrap.ciLow, doc.bootstrap.ciLow);
  assert.equal(again.bootstrap.ciHigh, doc.bootstrap.ciHigh);
  // A different seed must move the interval (the seed is load-bearing, not decorative).
  const other = buildCarrier(buildOpts(repo, artifact, { seed: 424243 }));
  assert.notEqual(other.bootstrap.ciLow, doc.bootstrap.ciLow);

  // AC-968's own predicate, applied to the produced document.
  assert.equal(Number.isInteger(doc.candidate.landedTasks), true);
  assert.ok(doc.candidate.landedTasks >= MIN_CANDIDATE_LANDED);
  assert.ok(Number.isFinite(doc.bootstrap.ciLow) && doc.bootstrap.ciLow > 0);
  // AC5: complexity buckets carry the insufficient-sample marker, and the rate readings are recorded.
  assert.equal(doc.complexity.evaluated, false, "fixture has no landing-merge diffs ⇒ not evaluable");
  assert.match(String(doc.complexity.reason), /landing-merge diff/);
  assert.equal(doc.complexity.pointEstimate, doc.bootstrap.pointEstimate);
  assert.ok(typeof doc.complexity.relativeImprovement === "number");
  // AC-975: the coverage declaration is present in the REAL carrier document even when the candidate
  // arm could not be bucketed — a NAMED refusal, never an absent (or 0-shaped) block (硬规则 3b).
  assert.equal(typeof doc.complexity.matched, "object");
  assert.equal(doc.complexity.matched.evaluated, false);
  assert.match(String(doc.complexity.matched.reason), /omits declared bucket|candidate complexity is not evaluated/);
  assert.deepEqual(doc.complexity.matched.coverage.changedLines.baseline, { bucketed: 2, unbucketed: 34 });
});

// ── (b) baseline artifact missing ───────────────────────────────────────────────────────────────

test("(b) missing baseline artifact ⇒ evaluated:false + baseline-artifact-missing (never 0)", (t) => {
  const repo = buildHealthyFixture(t, { baselineCount: 36, extras: 5 });
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-throughput-ab-none-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const artifact = path.join(dir, "nope.json");
  const doc = buildCarrier(buildOpts(repo, artifact));
  assert.equal(doc.evaluated, false);
  assert.equal(doc.reason, REASON.artifactMissing);
  assert.equal(doc.baseline.evaluated, false);
  assert.equal(doc.baseline.acceptedLandedTasksPerHour, null, "unreadable baseline must NOT read as 0");
  assert.equal(doc.baseline.landedTasks, null);
  assert.ok(doc.reasons.some((r) => r.reason === REASON.artifactMissing));
});

// ── (c) baseline recompute ≠ artifact ───────────────────────────────────────────────────────────

test("(c) baseline not reproduced ⇒ evaluated:false + baseline-not-reproduced (no silent swap)", (t) => {
  const repo = buildHealthyFixture(t); // git really holds 36 landings in the frozen window
  const artifact = writeArtifact(t, { acceptedTasks: 35, tasksPerHour: 35 / 72 }); // artifact claims 35
  const doc = buildCarrier(buildOpts(repo, artifact));
  assert.equal(doc.evaluated, false);
  assert.equal(doc.reason, REASON.baselineNotReproduced);
  assert.equal(doc.baseline.control.reproduced, false);
  assert.equal(doc.baseline.control.recomputedAcceptedLandedTasks, 36);
  assert.equal(doc.baseline.control.recomputedTasksPerHour, 0.5);
  // The arm still shows the ARTIFACT's number (verbatim) — the control is the thing that failed.
  assert.equal(doc.baseline.acceptedLandedTasksPerHour, 35 / 72);

  // The rate-only mismatch face (same count, wrong rate) is caught by the same control.
  const rateOnly = writeArtifact(t, { acceptedTasks: 36, tasksPerHour: 0.4 });
  const doc2 = buildCarrier(buildOpts(repo, rateOnly));
  assert.equal(doc2.reason, REASON.baselineNotReproduced);
});

// ── (c2) the control compares LIKE WITH LIKE at the artifact's published precision ─────────────
// The producer quantizes every ratio to `BASELINE_RATE_DECIMALS` (1e-6). A window whose rate is not
// exactly representable at that precision (37/72 = 0.513888…) must still reproduce — otherwise the
// control is a structurally-always-false check, i.e. it can only ever report `not-reproduced`.
// The 36/72 = 0.5 window was exact, which is the only reason the bug never surfaced before the
// phase-2 refreeze (116/72 = 1.611111…).

test("(c2) a quantized artifact rate reproduces at its own precision (and still discriminates)", (t) => {
  const repo = buildHealthyFixture(t, { baselineCount: 37, extras: 12 });
  const artifact = writeArtifact(t, { acceptedTasks: 37 }); // tasksPerHour = quantize(37/72)
  const doc = buildCarrier(buildOpts(repo, artifact));

  assert.equal(doc.baseline.control.reproduced, true, `detail: ${doc.baseline.control.detail}`);
  assert.equal(doc.baseline.control.recomputedAcceptedLandedTasks, 37);
  assert.equal(doc.baseline.control.quantizedDecimals, BASELINE_RATE_DECIMALS);
  // The full-precision recomputation is still recorded — the quantization is visible, not hidden.
  assert.equal(doc.baseline.control.recomputedTasksPerHour, 37 / 72);
  assert.equal(doc.baseline.control.recomputedTasksPerHourQuantized, quantizeArtifactRate(37 / 72));
  assert.notEqual(
    doc.baseline.control.recomputedTasksPerHour,
    doc.baseline.control.recomputedTasksPerHourQuantized,
    "this window must actually exercise the rounding, or the test proves nothing",
  );

  // FALSIFIABILITY: an artifact whose rate disagrees with the recomputation at ITS OWN precision
  // still fails the control — the tolerance was not widened into a rubber stamp.
  const wrong = writeArtifact(t, { acceptedTasks: 37, tasksPerHour: 37 / 72 }); // unquantized 0.5138888888888888
  const doc2 = buildCarrier(buildOpts(repo, wrong));
  assert.equal(doc2.baseline.control.reproduced, false);
  assert.equal(doc2.baseline.reason, REASON.baselineNotReproduced);
});

// ── (d) candidate sample below the floor ────────────────────────────────────────────────────────


test("(d) candidate n<10 ⇒ evaluated:false + candidate-sample-too-small with the REAL count", (t) => {
  const repo = buildHealthyFixture(t, { baselineCount: 6, extras: 2 }); // candidate = 2 (post-baseline)
  const artifact = writeArtifact(t, { acceptedTasks: 6 });
  const doc = buildCarrier(buildOpts(repo, artifact));
  assert.equal(doc.evaluated, false);
  assert.equal(doc.reason, REASON.candidateSampleTooSmall);
  assert.equal(doc.candidate.evaluated, false);
  assert.equal(doc.candidate.landedTasks, 2, "the REAL count must be recorded — never rounded to 0 or 10");
  assert.notEqual(doc.candidate.landedTasks, 0);
  assert.equal(doc.bootstrap.evaluated, false);
  assert.ok(doc.reasons.some((r) => r.reason === REASON.candidateSampleTooSmall));
  // AC-968's own predicate would refuse this carrier — the sample floor is what it is.
  assert.ok(doc.candidate.landedTasks < MIN_CANDIDATE_LANDED);
  // The rate itself is a real reading (9 / windowHours) — the refusal is the SAMPLE FLOOR, not a 0.
  assert.ok(doc.candidate.acceptedLandedTasksPerHour > 0);
});

// ── (e) corrupt artifact ───────────────────────────────────────────────────────────────────────

test("(e) corrupt baseline artifact ⇒ evaluated:false + baseline-artifact-corrupt", (t) => {
  const repo = buildHealthyFixture(t, { baselineCount: 36, extras: 5 });
  const artifact = writeArtifact(t, { raw: "{ this is not json" });
  const doc = buildCarrier(buildOpts(repo, artifact));
  assert.equal(doc.evaluated, false);
  assert.equal(doc.reason, REASON.artifactCorrupt);
  assert.equal(doc.baseline.acceptedLandedTasksPerHour, null);
  assert.equal(doc.baseline.artifactSha256 === null, false, "a corrupt-but-readable artifact is still fingerprinted");
});

// ── (f) the exclusive-arm clamp (AC-970) ──────────────────────────────────────────────────────

test("(f) anchor precedes baseline end ⇒ candidate start clamped to baseline end, in-window landings excluded", (t) => {
  const repo = buildHealthyFixture(t); // anchor 2026-12-07T02:06Z < baseline end (the derived end)
  const artifact = writeArtifact(t);
  const doc = buildCarrier(buildOpts(repo, artifact));

  // The clamp: candidate start === baseline end, and the carrier says WHY in machine-readable keys.
  assert.equal(Date.parse(doc.changeAnchor.iso), Date.parse(ANCHOR_ISO));
  assert.equal(doc.candidate.windowStart, doc.baseline.windowEnd);
  assert.equal(doc.method.candidateArm.startRule, "max(changeAnchor, baselineWindowEnd)");
  assert.equal(doc.method.candidateArm.anchor, doc.changeAnchor.iso);
  assert.equal(doc.method.candidateArm.effectiveStart, doc.baseline.windowEnd);
  assert.equal(doc.method.candidateArm.clampedByBaseline, true, "the anchor precedes the baseline end");
  assert.equal(
    doc.method.candidateArm.changeAnchorPrecedesBaseline,
    true,
    "the clamp does NOT make this post-change evidence — the anchor still precedes the baseline start",
  );

  // 37 landings live inside the baseline window (the anchor + 36 baseline flips); exactly the 40
  // post-baseline extras are in the candidate arm.
  assert.deepEqual(
    doc.candidate.taskIds,
    Array.from({ length: 40 }, (_, i) => `fixture-extra-${i}`).sort(),
    "no baseline-window task id may appear in the candidate arm",
  );
  assert.equal(doc.candidate.landedTasks, 40);

  // FALSIFIABILITY (硬规则 4 推论四): the same landed set read from the RAW anchor counts 77. The
  // clamp is what removes 37, so the assertion above is a real reading of the clamp, not a tautology.
  const extract = readGitExtract(repo, 0, NOW_MS);
  assert.equal(extract.evaluated, true);
  const unclamped = readArmWindow(extract.landed, Date.parse(ANCHOR_ISO), NOW_MS);
  assert.equal(unclamped.landedTasks, 77);
  assert.equal(unclamped.landedTasks - doc.candidate.landedTasks, 1 + 36);

  // The overlap claim is DERIVED from the two edges, never hardcoded prose (硬规则 4).
  assert.equal(doc.method.windowOverlap.armsDisjoint, true);
  assert.equal(doc.method.windowOverlap.baselineEnd, doc.baseline.windowEnd);
  assert.equal(doc.method.windowOverlap.candidateStart, doc.candidate.windowStart);
  assert.match(doc.bootstrap.assumption, /disjoint/);
  assert.ok(
    !doc.bootstrap.assumption.includes("NOT disjoint"),
    "the derived assumption must not still assert the pre-clamp overlap",
  );
});

test("(g) read time before baseline end ⇒ evaluated:false + candidate-window-empty (real 0, null rate)", (t) => {
  const repo = buildHealthyFixture(t);
  const artifact = writeArtifact(t);
  const doc = buildCarrier(buildOpts(repo, artifact, { nowMs: BASELINE_END_MS - 60 * 60 * 1000 }));

  assert.equal(doc.evaluated, false);
  assert.equal(doc.reason, REASON.candidateWindowEmpty);
  assert.equal(doc.candidate.evaluated, false);
  assert.equal(doc.candidate.reason, REASON.candidateWindowEmpty);
  assert.equal(doc.candidate.landedTasks, 0, "a real count of 0 — not a missing field");
  assert.equal(
    doc.candidate.acceptedLandedTasksPerHour,
    null,
    "an empty window is unreadable, never a 0/h measurement (硬规则 3b)",
  );
  assert.equal(doc.bootstrap.evaluated, false);
  assert.equal(doc.bootstrap.ciLow, null);
  assert.ok(doc.reasons.some((r) => r.reason === REASON.candidateWindowEmpty));
});

// ── an empty window is unreadable, NOT a 0/h measurement ──────────────────────────────────────

test("readArmWindow: an empty window answers null (never 0), a populated one a real rate", () => {
  const empty = readArmWindow([], Date.parse("2026-12-07T00:00:00Z"), Date.parse("2026-12-08T00:00:00Z"));
  assert.equal(empty.landedTasks, 0);
  assert.equal(empty.acceptedLandedTasksPerHour, null, "an EMPTY sample is unreadable, not a 0/h measurement");
  const landed = [
    { sha: "a", iso: "2026-12-07T01:00:00Z", subject: "tasks: 翻 a done", taskId: "a" },
    { sha: "b", iso: "2026-12-07T02:00:00Z", subject: "tasks: 翻 a done", taskId: "a" }, // a re-flip
    { sha: "c", iso: "2026-12-07T03:00:00Z", subject: "tasks: 翻 b done", taskId: "b" },
  ];
  const arm = readArmWindow(landed, Date.parse("2026-12-07T00:00:00Z"), Date.parse("2026-12-07T04:00:00Z"));
  assert.equal(arm.landedCommits, 3);
  assert.equal(arm.landedTasks, 2, "distinct ids, first flip wins");
  assert.equal(arm.windowHours, 4);
  assert.equal(arm.acceptedLandedTasksPerHour, 0.5);
});

// ── (+) predicate positive controls (硬规则 2) ─────────────────────────────────────────────────

test("(+) goal_ac predicate: matches the FRONTMATTER, rejects a body-only mention", () => {
  const withFrontmatter = frontmatterOf(`---\nid: x\ngoal_ac: AC-951\n---\n## Proposal\n`);
  assert.equal(typeof withFrontmatter, "string");
  assert.equal(GOAL_AC_RE.test(withFrontmatter), true, "known-true sample must match");
  assert.equal(GOAL_AC_RE.test(frontmatterOf(`---\nid: x\ngoal_ac: AC-1234\n---\n`) ?? ""), false);
  // A mention in the BODY is not a frontmatter declaration (position, not keyword).
  assert.equal(frontmatterOf(`## Proposal\nsee goal_ac: AC-951\n`), null);
  // Every id in the goal's AC family matches; the neighbours do not.
  for (const n of [950, 951, 957, 960, 969]) assert.equal(GOAL_AC_RE.test(`goal_ac: AC-${n}`), true, `AC-${n}`);
  for (const n of [949, 970, 918]) assert.equal(GOAL_AC_RE.test(`goal_ac: AC-${n}`), false, `AC-${n}`);
});

test("(+) readObjectsAt: a known-true blob is READ, a missing path is null (never \"\")", (t) => {
  const repo = mkRepo(t);
  commitFile(repo, "tasks/x.md", taskFile("x"), { date: ANCHOR_ISO, subject: DONE_SUBJECT("x") });
  const sha = git(repo, ["rev-parse", "develop"]).trim();
  const [hit, miss, at] = readObjectsAt(repo, [
    `${sha}:tasks/x.md`,
    `${sha}:tasks/missing.md`,
    `${sha}:README.md`,
  ]);
  assert.equal(typeof hit, "string");
  assert.match(hit, /## Proposal/);
  assert.equal(miss, null, "a missing object must be a distinguishable null, not an empty string");
  assert.equal(at, null, "a path absent at that commit is null too");
});

test("(+) bootstrapRateDifference: seeded, deterministic, and above zero on a real gap", () => {
  const arm = (n, hours) => ({
    windowStart: "2026-12-07T00:00:00.000Z",
    windowEnd: "2026-12-10T00:00:00.000Z",
    windowHours: hours,
    landedTasks: n,
    landedCommits: n,
    acceptedLandedTasksPerHour: n / hours,
    taskIds: Array.from({ length: n }, (_, i) => `t-${i}`),
    timesMs: Array.from({ length: n }, (_, i) => i * 1000),
  });
  const baseline = arm(36, 72);
  const candidate = arm(80, 96);
  const r1 = bootstrapRateDifference(baseline, candidate, { iterations: 500, seed: 7 });
  const r2 = bootstrapRateDifference(baseline, candidate, { iterations: 500, seed: 7 });
  assert.equal(r1.evaluated, true);
  assert.equal(r1.ciLow, r2.ciLow);
  assert.equal(r1.ciHigh, r2.ciHigh);
  assert.ok(r1.ciLow > 0);
  const empty = bootstrapRateDifference(arm(0, 96), candidate, { iterations: 10, seed: 7 });
  assert.equal(empty.evaluated, false);
  assert.equal(empty.ciLow, null, "no sample ⇒ no interval, never 0");
});

// ── the CHANGE ANCHOR is derived from the flip commit's own task file ─────────────────────────

test("change anchor: the first done-flip carrying goal_ac, read AT the flip commit", (t) => {
  const repo = buildHealthyFixture(t, { baselineCount: 10, extras: 3 });
  const doc = buildCarrier(buildOpts(repo, writeArtifact(t, { acceptedTasks: 10 })));
  assert.equal(doc.changeAnchor.taskId, "anchor-task");
  assert.equal(Date.parse(doc.changeAnchor.iso), Date.parse(ANCHOR_ISO));
});

// ── complexity buckets: floor + no stats on a short bucket ────────────────────────────────────

test("complexity: n>=5 gets stats, n<5 is insufficientSample with null stats (no extrapolation)", () => {
  const ids = [];
  const merges = {};
  const taskFiles = {};
  // 6 tasks in changed-lines 0-50 (bucket n=6), 2 tasks at 1000 lines (bucket n=2).
  const rows = [
    ...Array.from({ length: 6 }, (_, i) => ({ id: `small-${i}`, lines: 10, touches: 1 })),
    ...Array.from({ length: 2 }, (_, i) => ({ id: `big-${i}`, lines: 1000, touches: 12 })),
  ];
  for (const r of rows) {
    ids.push(r.id);
    merges[r.id] = { mergeSha: `sha-${r.id}`, numstat: [["src/a.ts", r.lines, 0]] };
    taskFiles[r.id] =
      `---\nid: ${r.id}\n---\n## Touches\n- src/a.ts\n` +
      Array.from({ length: r.touches - 1 }, (_, i) => `- src/extra-${i}.ts`).join("\n") +
      "\n";
  }
  const git = { evaluated: true, reason: null, targetBranch: "develop", head: "x", landed: [], merges, taskFiles };
  const c = buildCandidateComplexity(git, ids);
  assert.equal(c.evaluated, true);
  assert.equal(c.nLanded, 8);
  const byAxis = (axis, bucket) => c.buckets.find((b) => b.axis === axis && b.bucket === bucket);
  const small = byAxis("changedLines", "0-50");
  assert.equal(small.n, 6);
  assert.equal(small.insufficientSample, false);
  assert.equal(small.stats.meanChangedLines, 10);
  const big = byAxis("changedLines", ">200");
  assert.equal(big.n, 2);
  assert.equal(big.insufficientSample, true);
  assert.equal(big.stats, null, "a short bucket renders NO statistics (never 0)");
  assert.match(big.reason, /insufficient-sample/);
  assert.equal(byAxis("touches", "1-3").n, 6);
  assert.equal(byAxis("touches", ">8").n, 2);
  assert.equal(byAxis("testTier", "none").n, 8, "src/a.ts is not a test file");
  // Every row is counted exactly once per axis it can be placed on (no cross-bucket double count).
  assert.equal(c.buckets.filter((b) => b.axis === "changedLines").reduce((a, b) => a + b.n, 0), 8);
});

// ── complexity.matched: the AC-975 coverage declaration ────────────────────────────────────────
//
// AC-975's criterion is a CARRIER-level predicate: it reads `complexity.matched` for the coverage
// declaration, then RECOMPUTES every per-stratum rate and the baseline-n-weighted ratio from the two
// arms' `complexity.<arm>.buckets` + `windowHours`. `ac975Judge` below is a faithful port of that
// predicate (goals/AC-975), so these arms exercise the rules the real goal gate applies — the AC's
// own runnable probe reads the PRODUCTION carrier and is verified by the AC run itself.
//
//   (n1) well-formed block            ⇒ predicate passes (positive control, 硬规则 2)
//   (n2) one stratum's ratio < 1      ⇒ predicate reds on THAT stratum; the weighted ratio alone
//                                       would have hidden it (a measurement, not an echo)
//   (n3) drifted ratioByAxis claim    ⇒ predicate reds (reconciliation, not a self-report)
//   (n4) silently dropped landing     ⇒ predicate reds (bucketed must equal the buckets' n sum)
//   (n5) no matched block             ⇒ predicate reds with the "UNMATCHED aggregate" message
//   (n6) not-evaluated arm            ⇒ evaluated:false + a NAMED reason (never 0-shaped coverage)
//   (n7) boundary/bucket drift        ⇒ a NAMED refusal, never a silent pass

const MATCHED_AXES = ["changedLines", "touches", "testTier"];

/** Faithful port of goals/AC-975's per-carrier predicate. Returns the list of failures ([] = pass). */
function ac975Judge(d) {
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  const bad = [];
  const cx = d.complexity || {};
  const method = ((d.method || {}).complexity) || {};
  const bnd = method.boundaries || {};
  const floor = num(method.floor) ? method.floor : null;
  if (floor === null) bad.push("method.complexity.floor missing => nothing declares which strata are evaluable");
  const b = d.baseline || {};
  const c = d.candidate || {};
  if (b.evaluated !== true) bad.push(`baseline.evaluated=${JSON.stringify(b.evaluated)} (a not-evaluated arm must not read as a complexity-matched pass)`);
  if (c.evaluated !== true) bad.push(`candidate.evaluated=${JSON.stringify(c.evaluated)} (a not-evaluated arm must not read as a complexity-matched pass)`);
  const bH = b.windowHours;
  const cH = c.windowHours;
  if (!num(bH) || !(bH > 0)) bad.push("baseline.windowHours is not positive");
  if (!num(cH) || !(cH > 0)) bad.push("candidate.windowHours is not positive");
  if (!Number.isInteger(b.landedTasks)) bad.push("baseline.landedTasks is not an integer");
  if (!Number.isInteger(c.landedTasks)) bad.push("candidate.landedTasks is not an integer");
  const m = cx.matched;
  if (!m || typeof m !== "object") {
    bad.push(
      "carrier has no complexity.matched block — the headline accepted-landed-tasks/h is an UNMATCHED aggregate",
    );
    return bad;
  }
  if (m.evaluated !== true) bad.push(`complexity.matched.evaluated=${JSON.stringify(m.evaluated)} (not-evaluated must not read as a pass)`);
  const cov = m.coverage || {};
  const rowsOf = (arm) => {
    const s = (cx[arm] || {}).buckets;
    return Array.isArray(s) ? s.filter((r) => r && typeof r.axis === "string" && typeof r.bucket === "string") : [];
  };
  const arms = {
    baseline: { rows: rowsOf("baseline"), landed: b.landedTasks, hours: bH },
    candidate: { rows: rowsOf("candidate"), landed: c.landedTasks, hours: cH },
  };
  for (const axis of MATCHED_AXES) {
    const declared = bnd[axis];
    if (!Array.isArray(declared) || declared.length === 0) {
      bad.push(`method.complexity.boundaries.${axis} missing => matched strata have no declared buckets`);
      continue;
    }
    for (const name of ["baseline", "candidate"]) {
      const arm = arms[name];
      if (!arm.rows.length) continue;
      const got = arm.rows.filter((r) => r.axis === axis).map((r) => r.bucket);
      for (const x of declared) if (!got.includes(x)) bad.push(`${name} ${axis} omits declared bucket ${x}`);
      for (const g of got) if (!declared.includes(g)) bad.push(`${name} ${axis} carries undeclared bucket ${g} (post-hoc buckets could be tuned to pass)`);
    }
    const counts = (name) => {
      const rows = arms[name].rows.filter((r) => r.axis === axis);
      const n = {};
      for (const r of rows) n[r.bucket] = Number.isInteger(r.n) ? r.n : null;
      return n;
    };
    const bN = counts("baseline");
    const cN = counts("candidate");
    const sum = (n) => Object.values(n).reduce((a, v) => a + (Number.isInteger(v) ? v : 0), 0);
    const sB = sum(bN);
    const sC = sum(cN);
    const cvg = cov[axis] || {};
    for (const side of [["baseline", sB, arms.baseline.landed], ["candidate", sC, arms.candidate.landed]]) {
      const e = cvg[side[0]] || {};
      if (!Number.isInteger(e.bucketed) || !Number.isInteger(e.unbucketed)) {
        bad.push(`complexity.matched.coverage.${axis}.${side[0]} must declare integer bucketed/unbucketed`);
        continue;
      }
      if (e.bucketed !== side[1]) bad.push(`complexity.matched.coverage.${axis}.${side[0]}.bucketed=${e.bucketed} disagrees with the carrier buckets own n sum ${side[1]}`);
      if (side[1] + e.unbucketed !== side[2]) bad.push(`complexity.matched.coverage.${axis}.${side[0]} does not reconcile with landedTasks`);
    }
    if (floor === null || !num(bH) || !(bH > 0) || !num(cH) || !(cH > 0)) continue;
    const strata = declared.map((bk) => {
      const xb = bN[bk];
      const xc = cN[bk];
      const ok = Number.isInteger(xb) && Number.isInteger(xc);
      const ev = ok && xb >= floor && xc >= floor;
      return { bucket: bk, baselineN: ok ? xb : null, candidateN: ok ? xc : null, evaluated: ev, ratio: ev ? xc / cH / (xb / bH) : null };
    });
    const ev = strata.filter((s) => s.evaluated);
    if (ev.length === 0) {
      bad.push(`matched ${axis}: no stratum has n>=${floor} in BOTH arms`);
      continue;
    }
    for (const s of ev) if (!(s.ratio >= 1)) bad.push(`matched ${axis}/${s.bucket}: ratio ${s.ratio.toFixed(3)} < 1 (the headline improvement does not hold inside this complexity stratum)`);
    const w = ev.reduce((a, s) => a + s.baselineN, 0);
    const mRatio = ev.reduce((a, s) => a + (s.baselineN / w) * s.ratio, 0);
    if (!(mRatio > 1)) bad.push(`matched ${axis}: baseline-weighted stratum ratio ${mRatio.toFixed(3)} is not > 1`);
    const claim = (m.ratioByAxis || {})[axis];
    if (claim !== undefined && claim !== null) {
      if (!num(claim) || Math.abs(claim - mRatio) > 1e-6 * Math.max(1, Math.abs(mRatio))) {
        bad.push(`complexity.matched.ratioByAxis.${axis}=${JSON.stringify(claim)} disagrees with the recomputed baseline-weighted stratum ratio ${mRatio.toFixed(6)}`);
      }
    }
  }
  return bad;
}

/** Every axis must cover the SAME landed count (one `landedTasks` is shared by all three axes). */
const perAxisSum = (buckets) =>
  Object.fromEntries(MATCHED_AXES.map((ax) => [ax, buckets.filter((r) => r.axis === ax).reduce((a, r) => a + r.n, 0)]));

/** Build the TWO-ARM carrier shape AC-975 reads, with `complexity.matched` from the real builder. */
function matchedCarrier({
  base,
  cand,
  baseHours = 72,
  candHours = 36,
  floor = 5,
  baseUnbucketed = 0,
  candUnbucketed = 0,
  candidateEvaluated = true,
  candidateBucketsOverride = null,
  boundaries = COMPLEXITY_BOUNDARIES,
} = {}) {
  const rowsOf = (m) =>
    Object.entries(m).flatMap(([axis, perBucket]) => Object.entries(perBucket).map(([bucket, n]) => ({ axis, bucket, n })));
  const baseBuckets = rowsOf(base);
  const candBuckets = candidateBucketsOverride ?? rowsOf(cand);
  const sums = perAxisSum(baseBuckets);
  assert.equal(new Set(Object.values(sums)).size, 1, "fixture: every baseline axis must cover the same landed count");
  const baseLanded = Object.values(sums)[0] + baseUnbucketed;
  const candLanded = Object.values(perAxisSum(candBuckets))[0] + candUnbucketed;
  const matched = buildComplexityMatched({
    boundaries,
    floor,
    baseline: { buckets: baseBuckets, landedTasks: baseLanded, windowHours: baseHours },
    candidate: {
      buckets: candBuckets,
      landedTasks: candLanded,
      windowHours: candHours,
      evaluated: candidateEvaluated,
      evaluatedReason: candidateEvaluated ? null : "no landed task has a landing-merge diff",
    },
  });
  return {
    method: { complexity: { axes: MATCHED_AXES, boundaries, floor } },
    baseline: { evaluated: true, windowHours: baseHours, landedTasks: baseLanded },
    candidate: { evaluated: true, windowHours: candHours, landedTasks: candLanded },
    complexity: { baseline: { buckets: baseBuckets }, candidate: { buckets: candBuckets }, matched },
  };
}

// Each axis sums to 20 (baseline) / 40 (candidate); the candidate rate is 2x per stratum over half
// the window ⇒ every stratum ratio is exactly 4.
const BASE_BUCKETS = {
  changedLines: { "0-50": 5, "51-200": 8, ">200": 7 },
  touches: { "1-3": 6, "4-8": 6, ">8": 8 },
  testTier: { none: 6, unit: 8, e2e: 6 },
};
const CAND_BUCKETS = {
  changedLines: { "0-50": 10, "51-200": 16, ">200": 14 },
  touches: { "1-3": 12, "4-8": 12, ">8": 16 },
  testTier: { none: 12, unit: 16, e2e: 12 },
};

test("(n1) matched: coverage reconciles, unbucketed is explicit, ratioByAxis equals the recomputation", () => {
  const doc = matchedCarrier({ base: BASE_BUCKETS, cand: CAND_BUCKETS, baseUnbucketed: 1, candUnbucketed: 2 });
  const m = doc.complexity.matched;
  assert.equal(m.evaluated, true, `expected evaluated:true, reasons=${JSON.stringify(m.reasons)}`);
  assert.deepEqual(m.reasons, []);
  // Coverage: bucketed is literally the sum of the buckets' own n (the value the criterion recomputes),
  // and the landing that could not be bucketed is DISCLOSED, not dropped (硬规则 3b).
  for (const axis of MATCHED_AXES) {
    assert.deepEqual(m.coverage[axis].baseline, { bucketed: 20, unbucketed: 1 });
    assert.deepEqual(m.coverage[axis].candidate, { bucketed: 40, unbucketed: 2 });
    assert.equal(
      m.coverage[axis].baseline.bucketed + m.coverage[axis].baseline.unbucketed,
      doc.baseline.landedTasks,
      "coverage must reconcile with landedTasks",
    );
    assert.ok(Math.abs(m.ratioByAxis[axis] - 4) < 1e-9, `ratioByAxis.${axis}=${m.ratioByAxis[axis]} should be 4`);
  }
  // Positive control: the AC-975 predicate passes on a well-formed block (硬规则 2 — dry-run the
  // predicate against a known-true sample before trusting its red).
  assert.deepEqual(ac975Judge(doc), []);
});

test("(n2) matched: a stratum with ratio<1 reds THAT stratum (the weighted ratio would hide it)", () => {
  const doc = matchedCarrier({
    base: BASE_BUCKETS,
    // Same window length as the baseline ⇒ each ratio is the raw count ratio. touches/>8 goes DOWN
    // (6 vs 8 ⇒ 0.75 < 1) while every other stratum doubles.
    cand: {
      changedLines: { "0-50": 6, "51-200": 18, ">200": 12 },
      touches: { "1-3": 12, "4-8": 18, ">8": 6 },
      testTier: { none: 6, unit: 24, e2e: 6 },
    },
    candHours: 72,
  });
  const bad = ac975Judge(doc);
  assert.equal(bad.length, 1, `exactly the failing stratum must be named, got ${JSON.stringify(bad)}`);
  assert.match(bad[0], /matched touches\/>8: .*ratio 0\.750 < 1/);
  // The failure is INSIDE one stratum: the block itself is complete and evaluated — a per-stratum
  // failure is not the same shape as "not evaluated" (硬规则 3b).
  assert.equal(doc.complexity.matched.evaluated, true);
  // …and the baseline-n-weighted ratio (1.8) would NOT have caught it, which is why AC-975 checks
  // every evaluable stratum and not just the aggregate.
  assert.ok(doc.complexity.matched.ratioByAxis.touches > 1);
});

test("(n3) matched: a drifted ratioByAxis claim is caught by reconciliation, not trusted", () => {
  const doc = matchedCarrier({ base: BASE_BUCKETS, cand: CAND_BUCKETS });
  doc.complexity.matched.ratioByAxis.changedLines = 4.5; // a stale/hardcoded claim
  const bad = ac975Judge(doc);
  assert.equal(bad.length, 1, JSON.stringify(bad));
  assert.match(bad[0], /ratioByAxis\.changedLines=4\.5 disagrees with the recomputed/);
});

test("(n4) matched: silently dropping a landing from coverage is caught", () => {
  const doc = matchedCarrier({ base: BASE_BUCKETS, cand: CAND_BUCKETS, candUnbucketed: 2 });
  doc.complexity.matched.coverage.touches.candidate.bucketed = 38; // one landing vanished
  const bad = ac975Judge(doc);
  assert.ok(bad.some((m) => /coverage\.touches\.candidate\.bucketed=38 disagrees with the carrier buckets own n sum 40/.test(m)), JSON.stringify(bad));
});

test("(n5) matched: an absent block reads as an UNMATCHED aggregate, never as a pass", () => {
  const doc = matchedCarrier({ base: BASE_BUCKETS, cand: CAND_BUCKETS });
  delete doc.complexity.matched;
  const bad = ac975Judge(doc);
  assert.equal(bad.length, 1, JSON.stringify(bad));
  assert.match(bad[0], /no complexity\.matched block — the headline accepted-landed-tasks\/h is an UNMATCHED aggregate/);
});

test("(n6) matched: a not-evaluated candidate arm is a NAMED refusal, not 0-shaped coverage", () => {
  const doc = matchedCarrier({
    base: BASE_BUCKETS,
    cand: CAND_BUCKETS,
    candidateEvaluated: false,
    candidateBucketsOverride: [], // the instrument could not bucket anything
  });
  const m = doc.complexity.matched;
  assert.equal(m.evaluated, false);
  assert.match(String(m.reason), /candidate complexity is not evaluated .*no landed task has a landing-merge diff/);
  assert.ok(m.reasons.length >= 1);
  // The refusal is distinguishable from "covered nothing": evaluated:false, and no ratio claim.
  for (const axis of MATCHED_AXES) assert.equal(m.ratioByAxis[axis], null);
  // …and the AC-975 predicate reds on the not-evaluated flag, not on a false "0 matched" reading.
  assert.ok(ac975Judge(doc).some((x) => /complexity\.matched\.evaluated=false/.test(x)));
});

test("(n7) matched: boundary/bucket drift is a named refusal, never a silent pass", () => {
  const noTouches = { changedLines: COMPLEXITY_BOUNDARIES.changedLines, testTier: COMPLEXITY_BOUNDARIES.testTier };
  const missing = matchedCarrier({ base: BASE_BUCKETS, cand: CAND_BUCKETS, boundaries: noTouches }).complexity.matched;
  assert.equal(missing.evaluated, false);
  assert.match(String(missing.reason), /method\.complexity\.boundaries\.touches is missing or empty/);

  // An undeclared bucket row (the "post-hoc buckets tuned to pass" shape) is refused by name.
  const candRows = Object.entries(CAND_BUCKETS).flatMap(([axis, per]) =>
    Object.entries(per).map(([bucket, n]) => ({ axis, bucket, n })),
  );
  candRows.push({ axis: "touches", bucket: "9-12", n: 4 });
  const undeclared = matchedCarrier({
    base: BASE_BUCKETS,
    cand: CAND_BUCKETS,
    candidateBucketsOverride: candRows,
    candUnbucketed: 2,
  }).complexity.matched;
  assert.equal(undeclared.evaluated, false);
  assert.ok(
    undeclared.reasons.some((r) => /candidate touches carries undeclared bucket 9-12/.test(r)),
    JSON.stringify(undeclared.reasons),
  );

  // A bucket whose n is not an integer cannot be summed: coverage is null, never 0.
  const broken = matchedCarrier({
    base: BASE_BUCKETS,
    cand: CAND_BUCKETS,
    candidateBucketsOverride: Object.entries(CAND_BUCKETS).flatMap(([axis, per]) =>
      Object.entries(per).map(([bucket, n]) => ({ axis, bucket, n: axis === "testTier" && bucket === "none" ? null : n })),
    ),
  }).complexity.matched;
  assert.equal(broken.evaluated, false);
  assert.deepEqual(broken.coverage.testTier.candidate, { bucketed: null, unbucketed: null });
  assert.ok(broken.reasons.some((r) => /testTier\/none: n=null is not an integer/.test(r)), JSON.stringify(broken.reasons));
});

// ── AC-973 guardrails: measured vs unmeasurable are DIFFERENT shapes ───────────────────────────
// (h) no guardrail carriers      ⇒ evaluated:false + a named reason, every reading NULL (not 0)
// (i) healthy carriers           ⇒ evaluated:true on the candidate arm's window, both arms numeric,
//                                  the baseline rounds CONTROL reproduces the frozen artifact, and
//                                  the bounds are judged (satisfied:true here)
// (j) one guard crosses its bound ⇒ evaluated:true + satisfied:false (a measured violation is NOT
//                                  "not evaluated")
// (k) the baseline control breaks ⇒ evaluated:false + guardrail-baseline-not-reproduced (the frozen
//                                  baseline is never silently swapped for a fresh re-derivation)
// (l) a carrier truncated before the frozen window ⇒ guardrail-carrier-not-covering-window (a
//                                  rotated carrier is not a measured 0)
// (m) 3b positive control: a window with ZERO interventions is a MEASURED 0.0, whereas a missing
//     carrier is null — the two must be distinguishable on the produced block.
// (o) candidate BELOW the headline's sample floor ⇒ evaluated:false + guardrail-candidate-sample-
//     too-small, every candidate reading null and every verdict not-evaluated — a 2-landing sample
//     can never be reported as a violated bound; AT the floor the same violation shape stays a
//     MEASURED violation (the boundary control for the floor itself).

const GUARDRAIL_READING_KEYS = ["firstLandingRate", "regressionPerLandedTask", "humanInterventionPerLandedTask"];

test("(h) no guardrail carriers ⇒ evaluated:false + named reason, every reading null (never 0)", (t) => {
  const repo = buildHealthyFixture(t);
  const artifact = writeArtifact(t);
  const doc = buildCarrier(buildOpts(repo, artifact));
  const g = doc.guardrails;

  assert.equal(g.evaluated, false);
  assert.equal(g.reason, REASON.guardrailCarrierMissing, `got ${g.reason}: ${g.detail}`);
  assert.equal(g.satisfied, null, "unmeasurable ⇒ satisfied is null, never false-as-if-violated");
  for (const k of GUARDRAIL_READING_KEYS) {
    assert.equal(g[k].baseline, null, `${k}.baseline must be null, not 0 (硬规则 3b)`);
    assert.equal(g[k].candidate, null, `${k}.candidate must be null, not 0`);
  }
  for (const k of ["baselineP50", "candidateP50", "baselineP95", "candidateP95"]) {
    assert.equal(g.workerRoundsPerTask[k], null, `workerRoundsPerTask.${k} must be null`);
  }
  assert.deepEqual(
    Object.values(g.verdicts).filter((v) => v === "pass"),
    [],
    "an unreadable guardrail must not read as a pass",
  );
  assert.ok(g.notEvaluated.length > 0);
  // The block is still WINDOW-BOUND even when it cannot measure — the reader can see which arms it
  // would have described.
  assert.equal(g.window.start, doc.candidate.windowStart);
  assert.equal(g.window.end, doc.candidate.windowEnd);
  assert.ok(doc.reasons.some((r) => r.stage === "guardrails" && r.reason === REASON.guardrailCarrierMissing));
});

test("(i) healthy carriers ⇒ evaluated:true on the candidate arm window, both arms numeric, bounds judged", (t) => {
  const { repo, artifact } = buildGuardrailFixture(t);
  const doc = buildCarrier(buildOpts(repo, artifact));
  const g = doc.guardrails;

  assert.equal(g.evaluated, true, `expected evaluated:true, got ${g.reason}: ${g.detail}`);
  assert.equal(g.reason, null);
  // AC-973's window clause: the guards are read on the SAME pair of arms as the headline metric.
  assert.equal(g.window.start, doc.candidate.windowStart);
  assert.equal(g.window.end, doc.candidate.windowEnd);
  assert.equal(doc.candidate.windowStart, new Date(BASELINE_END_MS).toISOString());

  // The baseline arm is re-derived from the carriers AND controlled against the frozen artifact's
  // own retry block (P50=1 / P95=3 — the real profile's reading).
  assert.equal(g.control.baselineWorkerRoundsReproduced, true, `control: ${JSON.stringify(g.control)}`);
  assert.equal(g.workerRoundsPerTask.baselineP50, 1);
  assert.equal(g.workerRoundsPerTask.baselineP95, 3);
  assert.equal(g.workerRoundsPerTask.candidateP50, 1);
  assert.equal(g.workerRoundsPerTask.candidateP95, 1);

  // firstLandingRate: 23 of the 36 baseline landings took one round; every candidate landing did.
  assert.equal(g.firstLandingRate.baseline, Math.round((23 / 36) * 1e6) / 1e6);
  assert.equal(g.firstLandingRate.candidate, 1);
  assert.equal(g.firstLandingRate.baselineLandedWithWorkerRounds, 36);
  assert.equal(g.firstLandingRate.candidateLandedWithWorkerRounds, 40);

  // 2 of 36 baseline landings were rolled back; 1 of 40 candidate landings was.
  assert.equal(g.regressionPerLandedTask.baseline, Math.round((2 / 36) * 1e6) / 1e6);
  assert.equal(g.regressionPerLandedTask.candidate, Math.round((1 / 40) * 1e6) / 1e6);
  // 1 of 36 baseline landings needed a human; 1 of 40 candidate landings did.
  assert.equal(g.humanInterventionPerLandedTask.baseline, Math.round((1 / 36) * 1e6) / 1e6);
  assert.equal(g.humanInterventionPerLandedTask.candidate, Math.round((1 / 40) * 1e6) / 1e6);

  // Every guard inside its bound ⇒ satisfied:true, and no verdict is "not-evaluated".
  assert.deepEqual(g.verdicts, {
    firstLandingRate: "pass",
    workerRoundsPerTaskP50: "pass",
    workerRoundsPerTaskP95: "pass",
    regressionPerLandedTask: "pass",
    humanInterventionPerLandedTask: "pass",
  });
  assert.equal(g.satisfied, true);

  // AC-973's own shape predicate, applied to the produced block.
  const num = (v) => typeof v === "number" && Number.isFinite(v);
  for (const k of GUARDRAIL_READING_KEYS) assert.ok(num(g[k].baseline) && num(g[k].candidate), k);
  for (const k of ["baselineP50", "candidateP50", "baselineP95", "candidateP95"]) {
    assert.ok(num(g.workerRoundsPerTask[k]), k);
  }
  assert.equal(g.evaluated, true);
});

test("(j) a guard that crosses its bound is MEASURED and unsatisfied — not 'not evaluated'", (t) => {
  // 8 of the 40 candidate landings escalate to a human → 20% vs the baseline's 2.78% (+17.2pp > 1pp).
  const extra = candidateLandedIds()
    .slice(4, 11)
    .map((id, i) => statusEvent(isoAt(BASELINE_END_MS + (20 + i) * 60 * 1000), id, "ready", "needs-human", "escalate"));
  const { repo, artifact } = buildGuardrailFixture(t, { candidateStatus: [...DEFAULT_CANDIDATE_STATUS, ...extra] });
  const g = buildCarrier(buildOpts(repo, artifact)).guardrails;

  assert.equal(g.evaluated, true, `a violation is still a MEASUREMENT: ${g.reason}: ${g.detail}`);
  assert.equal(g.satisfied, false, "a bound must be able to fail");
  assert.equal(g.verdicts.humanInterventionPerLandedTask, "fail");
  assert.equal(g.verdicts.firstLandingRate, "pass");
  assert.ok(
    g.humanInterventionPerLandedTask.increasePp > 1,
    `increasePp=${g.humanInterventionPerLandedTask.increasePp}`,
  );
  assert.equal(g.humanInterventionPerLandedTask.candidate, Math.round((8 / 40) * 1e6) / 1e6);
});

test("(k) baseline control broken ⇒ evaluated:false + guardrail-baseline-not-reproduced (no silent swap)", (t) => {
  const { repo, artifact } = buildGuardrailFixture(t, {
    artifact: { retry: { nTasks: 36, nRounds: 55, roundsPerTaskP50: 2, roundsPerTaskP95: 3 } },
  });
  const g = buildCarrier(buildOpts(repo, artifact)).guardrails;

  assert.equal(g.evaluated, false);
  assert.equal(g.reason, REASON.guardrailBaselineNotReproduced, `got ${g.reason}: ${g.detail}`);
  assert.equal(g.control.baselineWorkerRoundsReproduced, false);
  assert.equal(g.control.recomputedFromCarriers.roundsPerTaskP50, 1);
  assert.equal(g.control.artifact.roundsPerTaskP50, 2);
  // The re-derived reading is still VISIBLE (the mismatch is disclosed, not hidden).
  assert.equal(g.workerRoundsPerTask.baselineP50, 1);
  assert.equal(g.satisfied, null);
});

test("(l) a carrier truncated before the frozen window ⇒ guardrail-carrier-not-covering-window", (t) => {
  // The worker-outcome carrier starts INSIDE the candidate window: it cannot witness the frozen
  // baseline at all (exactly how verification-round.jsonl lost the frozen window).
  const truncatedTs = isoAt(BASELINE_END_MS + 30 * 60 * 1000);
  const { repo, artifact } = buildGuardrailFixture(t, {
    firstTs: truncatedTs,
    workerOutcome: workerOutcomeRecords(candidateLandedIds(), CANDIDATE_ROUND_COUNTS(), truncatedTs, 1_000),
    baselineStatus: [],
  });
  const g = buildCarrier(buildOpts(repo, artifact)).guardrails;

  assert.equal(g.evaluated, false);
  assert.equal(g.reason, REASON.guardrailCarrierNotCoveringWindow, `got ${g.reason}: ${g.detail}`);
  assert.equal(g.carriers.workerOutcome.fileFirstTs, truncatedTs);
  assert.equal(g.workerRoundsPerTask.baselineP50, null, "an uncovered window is not a measured 1 round/task");
  assert.equal(g.firstLandingRate.baseline, null);
  assert.ok(g.notEvaluated.some((n) => n.reason.includes(REASON.guardrailCarrierNotCoveringWindow)));
});

test("(m) 3b control: zero interventions is a MEASURED 0.0; a missing carrier is null", (t) => {
  const zero = buildGuardrailFixture(t, { baselineStatus: [], candidateStatus: [] });
  const gz = buildCarrier(buildOpts(zero.repo, zero.artifact)).guardrails;
  assert.equal(gz.evaluated, true, `zero events is readable: ${gz.reason}: ${gz.detail}`);
  assert.equal(gz.humanInterventionPerLandedTask.baseline, 0, "a measured zero is a reading");
  assert.equal(gz.humanInterventionPerLandedTask.candidate, 0);
  assert.equal(gz.regressionPerLandedTask.baseline, 0);
  assert.equal(gz.verdicts.humanInterventionPerLandedTask, "pass");

  // Same predicate, unreadable input: NULL — never the same shape as the measured 0 above.
  const none = buildCarrier(buildOpts(buildHealthyFixture(t), writeArtifact(t))).guardrails;
  assert.equal(none.humanInterventionPerLandedTask.baseline, null);
  assert.notEqual(none.evaluated, gz.evaluated);
});

test("(o) candidate below the headline sample floor ⇒ not measured, never a violated bound", (t) => {
  // The production reading that opened gap-meta-buildguardrails: 2 candidate landings, one of them
  // rolled back and one escalated. That block used to answer evaluated:true with
  // "firstLandingRate: dropped 20.43pp > 2pp | regressionPerLandedTask: +41.38pp > 1pp" — a
  // substantive regression claimed from a two-landing sample.
  const extras = 2;
  const { repo, artifact } = buildGuardrailFixture(t, {
    extras,
    candidateStatus: [
      statusEvent(isoAt(BASELINE_END_MS + 10 * 60 * 1000), "fixture-extra-1", "ready", "done"),
      statusEvent(isoAt(BASELINE_END_MS + 11 * 60 * 1000), "fixture-extra-1", "done", "ready", "retreat"),
      statusEvent(isoAt(BASELINE_END_MS + 12 * 60 * 1000), "fixture-extra-0", "ready", "needs-human", "escalate"),
    ],
  });
  const doc = buildCarrier(buildOpts(repo, artifact));
  const g = doc.guardrails;

  // ONE floor, one judgement: the headline arm and the guardrail block agree on the same sample.
  assert.equal(doc.candidate.evaluated, false);
  assert.equal(doc.candidate.reason, REASON.candidateSampleTooSmall);
  assert.equal(doc.candidate.landedTasks, extras);
  assert.ok(doc.candidate.landedTasks < MIN_CANDIDATE_LANDED);

  assert.equal(g.evaluated, false, `a below-floor sample must not read as a measured verdict: ${JSON.stringify(g.verdicts)}`);
  assert.equal(g.reason, REASON.guardrailCandidateSampleTooSmall, `got ${g.reason}: ${g.detail}`);
  assert.equal(g.satisfied, null, "not measured ⇒ satisfied is null, never false-as-if-violated");
  assert.deepEqual(g.verdicts, {
    firstLandingRate: "not-evaluated",
    workerRoundsPerTaskP50: "not-evaluated",
    workerRoundsPerTaskP95: "not-evaluated",
    regressionPerLandedTask: "not-evaluated",
    humanInterventionPerLandedTask: "not-evaluated",
  });
  // The numbers that used to be asserted (20.43pp drop / 41.38pp regression) are NULL — not 0 and
  // not a verdict.
  for (const k of GUARDRAIL_READING_KEYS) {
    assert.equal(g[k].candidate, null, `${k}.candidate must be null below the floor`);
  }
  assert.equal(g.firstLandingRate.dropPp, null);
  assert.equal(g.regressionPerLandedTask.increasePp, null);
  assert.equal(g.humanInterventionPerLandedTask.increasePp, null);
  assert.equal(g.workerRoundsPerTask.candidateP50, null);
  assert.equal(g.workerRoundsPerTask.candidateP95, null);
  // The well-sampled BASELINE and the raw COUNTS stay disclosed: the floor refuses to judge the
  // proportions, it does not hide what the carrier saw.
  assert.equal(g.firstLandingRate.baseline, Math.round((23 / 36) * 1e6) / 1e6);
  assert.equal(g.firstLandingRate.candidateLandedWithWorkerRounds, extras);
  assert.equal(g.regressionPerLandedTask.candidateRegressedLanded, 1);
  assert.ok(g.notEvaluated.some((n) => n.reason.startsWith(REASON.guardrailCandidateSampleTooSmall)));
  assert.ok(
    doc.reasons.some((r) => r.stage === "guardrails" && r.reason === REASON.guardrailCandidateSampleTooSmall),
  );
});

test("(o2) boundary control: floor-1 is refused, the floor itself stays a MEASURED violation", (t) => {
  // Just below the floor ⇒ refused by the SAME named reason (no pass/fail over 9 landings).
  const below = buildGuardrailFixture(t, { extras: MIN_CANDIDATE_LANDED - 1 });
  const gb = buildCarrier(buildOpts(below.repo, below.artifact)).guardrails;
  assert.equal(gb.evaluated, false);
  assert.equal(gb.reason, REASON.guardrailCandidateSampleTooSmall, `${gb.reason}: ${gb.detail}`);
  assert.equal(gb.satisfied, null);
  assert.deepEqual(
    Object.values(gb.verdicts).filter((v) => v !== "not-evaluated"),
    [],
    "below the floor no verdict may read pass OR fail",
  );

  // EXACTLY at the floor, with a violation that is real at any sample size (7 of 10 escalations):
  // evaluated:true + satisfied:false must survive — a measured violation is not "not measured".
  const escalations = candidateLandedIds(MIN_CANDIDATE_LANDED)
    .slice(4)
    .map((id, i) => statusEvent(isoAt(BASELINE_END_MS + (30 + i) * 60 * 1000), id, "ready", "needs-human", "escalate"));
  const at = buildGuardrailFixture(t, {
    extras: MIN_CANDIDATE_LANDED,
    candidateStatus: [...DEFAULT_CANDIDATE_STATUS, ...escalations],
  });
  const doc = buildCarrier(buildOpts(at.repo, at.artifact));
  const ga = doc.guardrails;
  assert.equal(doc.candidate.evaluated, true, `reasons: ${JSON.stringify(doc.reasons)}`);
  assert.equal(ga.evaluated, true, `at-floor must stay MEASURED: ${ga.reason}: ${ga.detail}`);
  assert.equal(ga.satisfied, false, "a bound must still be able to fail at the floor");
  assert.equal(ga.verdicts.humanInterventionPerLandedTask, "fail");
  assert.equal(ga.verdicts.firstLandingRate, "pass");
  assert.ok(ga.humanInterventionPerLandedTask.increasePp > 1, `increasePp=${ga.humanInterventionPerLandedTask.increasePp}`);
});


// ── experiment dispositions (AC-976) ────────────────────────────────────────────────────────────
//
// AC-976 reads ONE evidence-derived disposition per GOAL-918 experiment (AC-957..AC-966) off this
// carrier. The block is a READING of each experiment's own artifact + its `goal_ac` carrier task, so
// every arm below is a real three-state control, not a fixture-only shape:
//   positive (all ten artifacts record maintain)      ⇒ evaluated:true, 10 × maintain, reasons ≥8 non-ws
//   positive (a clearing A/B reading + done carrier)  ⇒ adopted WITH evidence (the adoption arm is reachable)
//   missing artifact / corrupt artifact               ⇒ evaluated:false + NAMED reason; entry artifactRead:false
//   unreadable task store                             ⇒ evaluated:false + "experiment-task-store-unreadable"
//   maintain contradicts a clearing reading           ⇒ evaluated:false (⛔ never silently folded to maintain)
//   adopted without a clearing reading                ⇒ evaluated:false (⛔ adoption is not licensed by a claim)
//   clearing reading without a done carrier task      ⇒ evaluated:false (the reading is not anchored)
//
// 硬规则 4 推论三: the last test runs the SAME predicate over the TEN REAL artifacts in this repo —
// a fixture that only ever sees synthetic docs would prove the predicate CAN produce a disposition,
// not that it DOES on the production evidence.

const EXPERIMENT_ARTIFACTS = {
  "AC-957": "docs/analysis/execution-throughput-profile-72h.json",
  "AC-958": "docs/analysis/dispatch-gap-72h.json",
  "AC-959": "docs/analysis/selector-fastpath-replay.json",
  "AC-960": "docs/analysis/early-gate-replay.json",
  "AC-961": "docs/analysis/prompt-compact-replay.json",
  "AC-962": "docs/analysis/event-dispatch-replay.json",
  "AC-963": "docs/analysis/shell-exec-bench.json",
  "AC-964": "docs/analysis/suite-parallel-ab.json",
  "AC-965": "docs/analysis/fleet-concurrency-scan.json",
  "AC-966": "docs/analysis/meta-incremental-replay.json",
};

/** A throwaway workspace: `tasks/` with one carrier task per experiment + `docs/analysis/` artifacts. */
function mkExperimentRoot(t, { artifacts = EXPERIMENT_ARTIFACTS, carrierStatus = {}, omitArtifacts = [], rawArtifacts = {} } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-throughput-ab-exp-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, "tasks"), { recursive: true });
  for (const ac of EXPERIMENT_ACS) {
    const id = `carrier-${ac.toLowerCase()}`;
    fs.writeFileSync(
      path.join(dir, "tasks", `${id}.md`),
      `---\nid: ${id}\nstatus: ${carrierStatus[ac] ?? "done"}\ngoal_ac: ${ac}\n---\n## Proposal\nfixture carrier\n`,
    );
  }
  for (const [ac, rel] of Object.entries(artifacts)) {
    if (omitArtifacts.includes(ac)) continue;
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    if (Object.hasOwn(rawArtifacts, ac)) {
      fs.writeFileSync(path.join(dir, rel), rawArtifacts[ac]);
      continue;
    }
    fs.writeFileSync(
      path.join(dir, rel),
      JSON.stringify({ generatedAt: "2026-12-11T00:00:00.000Z", ...artifactDocFor(ac) }),
    );
  }
  return dir;
}

/** The minimal document each experiment's reader projects. Every value below is a REAL field of the
 *  real artifact (see docs/analysis/*.json) — the fixture mirrors the production shape, it does not
 *  invent a second one. */
function artifactDocFor(ac) {
  switch (ac) {
    case "AC-957":
      return { window: { hours: 72 }, projects: [{}, {}, {}] };
    case "AC-958":
      return { threshold: { upliftPoint: 0.005, ci95LowAcrossProjects: 0.001, proceedToEventDispatch: false }, counterfactual: { pollZero: { evaluatedProjects: 3 } } };
    case "AC-959":
      return { throughput: { decision: "maintain", production_default_switched: false, reason: "no tasks/h reading exists" } };
    case "AC-960":
      return { verdictEquivalence: { addedWallTimeMs: { p95: 815, budgetP95: 2000 } }, avoidedWork: { perRedRound: { shellInvocations: { value: 6 }, testExecutions: { value: 11 } } } };
    case "AC-961":
      return { summary: { decision: "maintain", tokens: { p50ReductionPct: 26.13, p95ReductionPct: 27.25 }, samples: { total: 80 }, reasons: ["tokens are not tasks/h"] } };
    case "AC-962":
      return { production_switch: { default: "polling", verdict: "maintain", reason: "CI low 0.1%" }, ab_tasks_h: { threshold: { upliftPoint: 0.005, ci95LowAcrossProjects: 0.001 } } };
    case "AC-963":
      return { summary: { measured: 10, candidates: 0, maintain: 10, notEvaluated: 0 }, implementedCallSiteChanges: [] };
    case "AC-964":
      return { ac5_decision: { conclusion: "maintain", wall_p95_gate: { improvement_pct: 11, required: "≥ 20% improvement" }, psi_worsened: true }, tasks_h: { reason: "a bounded suite A/B produces no landed tasks" } };
    case "AC-965":
      return { recommendation: { action: "maintain", reasons: ["no level has a complete, safe steady window"] }, notEvaluated: ["layer project"] };
    case "AC-966":
      return { verdict: "maintain", maintainReasons: ["每轮工具面 wall P95 降幅 -0.5% < 30%"] };
    default:
      throw new Error(`no fixture for ${ac}`);
  }
}

const nonWhitespace = (s) => (typeof s === "string" ? s.split("").filter((c) => c.trim() !== "").length : 0);

test("(e1) experiments: the ten real artifacts ⇒ evaluated:true, one disposition each, substantive maintain reasons", (t) => {
  const root = mkExperimentRoot(t);
  const block = buildExperiments({ root });
  assert.equal(block.evaluated, true, `evaluated must be true, got reason=${block.reason} detail=${block.detail}`);
  assert.equal(block.reason, null);
  assert.deepEqual(block.entries.map((e) => e.ac), [...EXPERIMENT_ACS]);
  assert.equal(block.summary.experiments, 10);
  assert.equal(block.summary.adopted, 0);
  assert.equal(block.summary.maintain, 10);
  for (const e of block.entries) {
    assert.equal(e.disposition, "maintain", `${e.ac} must end as maintain: no artifact records a clearing A/B reading`);
    assert.ok(nonWhitespace(e.reason) >= 8, `${e.ac} maintain needs a substantive reason (AC-976 ④)`);
    assert.equal(e.artifactRead, true);
    assert.equal(e.carrierStatus, "done");
    assert.equal(e.evidence, undefined, "a maintain entry must NOT carry adoption evidence (AC-976 ④)");
  }
});

test("(e2) experiments: a clearing A/B reading + a done carrier task ⇒ adopted WITH evidence (the arm is reachable)", (t) => {
  const root = mkExperimentRoot(t, {
    artifacts: EXPERIMENT_ARTIFACTS,
    rawArtifacts: {
      "AC-958": JSON.stringify({
        generatedAt: "2026-12-11T00:00:00.000Z",
        threshold: { upliftPoint: 0.42, ci95LowAcrossProjects: 0.03, proceedToEventDispatch: true },
        counterfactual: { pollZero: { evaluatedProjects: 3 } },
      }),
    },
  });
  const block = buildExperiments({ root });
  assert.equal(block.evaluated, true);
  const adopted = block.entries.find((e) => e.ac === "AC-958");
  assert.equal(adopted.disposition, "adopted");
  assert.deepEqual(adopted.evidence, { taskId: "carrier-ac-958", pointEstimate: 0.42, ciLow: 0.03 });
  assert.equal(block.summary.adopted, 1);
});

test("(e3) experiments: a missing artifact ⇒ evaluated:false + NAMED reason, and the entry says artifactRead:false (⛔ not maintain-shaped)", (t) => {
  const root = mkExperimentRoot(t, { omitArtifacts: ["AC-963"] });
  const block = buildExperiments({ root });
  assert.equal(block.evaluated, false);
  assert.equal(block.reason, REASON.experimentsNotEvaluated);
  assert.match(block.detail, /AC-963/);
  assert.equal(block.notEvaluated.length, 1);
  assert.match(block.notEvaluated[0].reason, /experiment-artifact-missing/);
  const entry = block.entries.find((e) => e.ac === "AC-963");
  assert.equal(entry.artifactRead, false, "unreadable evidence must be distinguishable from read-and-maintained");
  assert.match(entry.reason, /cannot be read/);
});

test("(e4) experiments: a corrupt artifact ⇒ evaluated:false + experiment-artifact-corrupt", (t) => {
  const root = mkExperimentRoot(t, { rawArtifacts: { "AC-964": "{ not json" } });
  const block = buildExperiments({ root });
  assert.equal(block.evaluated, false);
  assert.match(block.detail, /experiment-artifact-corrupt/);
});

test("(e5) experiments: an unreadable task store ⇒ evaluated:false + experiment-task-store-unreadable, NO entries (⛔ zero is not 'no task')", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-throughput-ab-notasks-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const block = buildExperiments({ root: dir });
  assert.equal(block.evaluated, false);
  assert.equal(block.reason, REASON.experimentsTaskStoreUnreadable);
  assert.deepEqual(block.entries, []);
  assert.equal(block.notEvaluated.length, 10);
});

test("(e6) experiments: an artifact recording maintain while its own reading clears the bar ⇒ evaluated:false (self-contradiction)", (t) => {
  const root = mkExperimentRoot(t, {
    rawArtifacts: {
      "AC-962": JSON.stringify({
        production_switch: { default: "polling", verdict: "maintain", reason: "fixture" },
        ab_tasks_h: { threshold: { upliftPoint: 0.5, ci95LowAcrossProjects: 0.1 } },
      }),
    },
  });
  const block = buildExperiments({ root });
  assert.equal(block.evaluated, false);
  assert.match(block.detail, /AC-962.*records maintain while its own reading/);
});

test("(e7) experiments: an artifact recording adopted WITHOUT a clearing reading ⇒ evaluated:false (adoption is not licensed by a claim)", (t) => {
  const root = mkExperimentRoot(t, { rawArtifacts: { "AC-958": JSON.stringify({ threshold: { upliftPoint: 0.06, ci95LowAcrossProjects: 0.004, proceedToEventDispatch: true } }) } });
  const block = buildExperiments({ root });
  assert.equal(block.evaluated, false);
  assert.match(block.detail, /AC-958.*records adopted but its reading/);
  assert.equal(block.entries.find((e) => e.ac === "AC-958").disposition, "maintain");
});

test("(e8) experiments: a clearing reading on a carrier task that is NOT done ⇒ evaluated:false (the reading is not anchored)", (t) => {
  const root = mkExperimentRoot(t, {
    carrierStatus: { "AC-958": "ready" },
    rawArtifacts: {
      "AC-958": JSON.stringify({ threshold: { upliftPoint: 0.42, ci95LowAcrossProjects: 0.03, proceedToEventDispatch: true } }),
    },
  });
  const block = buildExperiments({ root });
  assert.equal(block.evaluated, false);
  assert.match(block.detail, /AC-958.*is not done/);
  assert.equal(block.entries.find((e) => e.ac === "AC-958").carrierStatus, "ready");
});

test("(e9) experiments: the TEN REAL artifacts in this repo all project to a disposition (硬规则 4 推论三 — not a fixture-only predicate)", () => {
  const block = buildExperiments({ root: REPO_ROOT });
  assert.equal(block.evaluated, true, `real artifacts must all be readable: ${block.detail}`);
  assert.deepEqual(block.entries.map((e) => e.ac), [...EXPERIMENT_ACS]);
  for (const e of block.entries) {
    assert.equal(e.artifactRead, true, `${e.ac}: ${e.artifact} must exist in the repo`);
    assert.ok(nonWhitespace(e.reason) >= 8, `${e.ac} maintain needs a substantive reason`);
    assert.equal(e.carrierStatus, "done", `${e.ac}: its goal_ac carrier task must be done for AC-967`);
  }
});

// AC-967's criterion is `linked.some(status === "done")` — AT LEAST ONE claimant reached `done`.
// The producer used to take the alphabetically-first claimant, which made the block's evaluated
// state depend on a sibling task's id ordering: AC-959 sorts a `todo` claimant
// (`gap-prompt-selector-realworld`) ahead of its `done` carrier
// (`gap-selector-fastpath-deterministic-replay`), so the real repo read not-evaluated while the AC
// WAS anchored. This fixture pins the ordering so the regression cannot come back silently.
test("(e9b) experiments: a goal_ac with two claimants is anchored when ANY of them is done (AC-967 some(done), ⛔ not the first-sorted claimant)", (t) => {
  const root = mkExperimentRoot(t);
  // Sorts BEFORE `carrier-ac-959` ⇒ the old `carriers[0]` would have picked it.
  fs.writeFileSync(
    path.join(root, "tasks", "aaa-second-claimant.md"),
    `---\nid: aaa-second-claimant\nstatus: todo\ngoal_ac: AC-959\n---\n## Proposal\nfixture second claimant\n`,
  );
  const block = buildExperiments({ root });
  assert.equal(block.evaluated, true, `an AC with a done claimant is anchored: ${block.detail}`);
  const e959 = block.entries.find((e) => e.ac === "AC-959");
  assert.equal(e959.carrierStatus, "done", "AC-967: anchored by the done claimant, not the first-sorted one");
  assert.equal(e959.carrierTaskId, "carrier-ac-959", "the reported carrier must be the task the reading is anchored to");
  assert.deepEqual(block.notEvaluated, [], "no experiment may be downgraded for a sibling claimant's status");
});


// ── AC-984: adopted evidence × the two arms' sign (WRITE-face reconciliation) ───────────────────
//
// (e2) above proves an adopted disposition is REACHABLE from one experiment's OWN artifact with no arm
// input at all — so an adopted entry carrying a positive reading could be written into the carrier while
// the aggregate went backwards. AC-984 closes that at the write face, where the carrier is assembled:
//   (ac984-a)  adopted (0.42 / 0.03) + arms 1.0 → 0.7 ⇒ evaluated:false + NAMED adopted-sign-flip-vs-two-arms,
//              armRelativeImprovement = -0.3, and the entry's disposition STAYS "adopted" (⛔ not rewritten);
//   (ac984-b)  the same adopted entry + arms 1.0 → 1.5 ⇒ evaluated:true, adopted kept (⛔ not over-tightened);
//   (ac984-b2) the ten maintain artifacts + arms 1.0 → 0.7 ⇒ evaluated:true (maintain is never touched);
//   (ac984-c)  adopted + candidate.evaluated:false ⇒ armReconciliation:"not-computable" (⛔ never a reconciled
//              pass), armRelativeImprovement:null (⛔ not 0), and the block is NOT downgraded for it.
//
// The arms are handed in as the carrier's OWN published readings (evaluated + rate), never derived from
// the bootstrap — the criterion recomputes the same ratio from those two fields.

const ADOPTED_AC958 = {
  artifacts: EXPERIMENT_ARTIFACTS,
  rawArtifacts: {
    "AC-958": JSON.stringify({
      generatedAt: "2026-12-11T00:00:00.000Z",
      threshold: { upliftPoint: 0.42, ci95LowAcrossProjects: 0.03, proceedToEventDispatch: true },
      counterfactual: { pollZero: { evaluatedProjects: 3 } },
    }),
  },
};
const armInput = (evaluated, acceptedLandedTasksPerHour) => ({ evaluated, acceptedLandedTasksPerHour });

test("(ac984-a) experiments: an adopted entry whose evidence sign disagrees with the two arms ⇒ evaluated:false + NAMED adopted-sign-flip-vs-two-arms (⛔ not rewritten to maintain)", (t) => {
  const root = mkExperimentRoot(t, ADOPTED_AC958);
  const block = buildExperiments({
    root,
    baselineArm: armInput(true, 1.0),
    candidateArm: armInput(true, 0.7),
  });
  assert.equal(block.armReconciliation, "reconciled");
  assert.ok(
    typeof block.armRelativeImprovement === "number" && Math.abs(block.armRelativeImprovement - -0.3) < 1e-9,
    `armRelativeImprovement must be the two-arm ratio -0.3, got ${block.armRelativeImprovement}`,
  );
  assert.equal(block.evaluated, false, "an adopted entry must not survive a sign flip in the carrier's own arms");
  assert.ok(nonWhitespace(block.armReconciliationReason) >= 8);
  const hit = block.notEvaluated.find((n) => n.ac === "AC-958");
  assert.ok(hit, `notEvaluated must name AC-958, got ${JSON.stringify(block.notEvaluated)}`);
  assert.match(hit.reason, /adopted-sign-flip-vs-two-arms/);
  const entry = block.entries.find((e) => e.ac === "AC-958");
  assert.equal(entry.disposition, "adopted", "the disposition is NOT silently rewritten to maintain");
  assert.deepEqual(entry.evidence, { taskId: "carrier-ac-958", pointEstimate: 0.42, ciLow: 0.03 });
});

test("(ac984-b) experiments: the same adopted entry with arms 1.0 → 1.5 stays evaluated:true and adopted (⛔ not over-tightened)", (t) => {
  const root = mkExperimentRoot(t, ADOPTED_AC958);
  const block = buildExperiments({
    root,
    baselineArm: armInput(true, 1.0),
    candidateArm: armInput(true, 1.5),
  });
  assert.equal(block.evaluated, true, `detail=${block.detail}`);
  assert.equal(block.armReconciliation, "reconciled");
  assert.ok(
    typeof block.armRelativeImprovement === "number" && Math.abs(block.armRelativeImprovement - 0.5) < 1e-9,
    `armRelativeImprovement=${block.armRelativeImprovement}`,
  );
  assert.equal(block.summary.adopted, 1);
  assert.equal(block.entries.find((e) => e.ac === "AC-958").disposition, "adopted");
  assert.deepEqual(block.notEvaluated, []);
});

test("(ac984-b2) experiments: the ten maintain artifacts with arms 1.0 → 0.7 stay evaluated:true — the reconciliation only judges adopted entries", (t) => {
  const root = mkExperimentRoot(t);
  const block = buildExperiments({
    root,
    baselineArm: armInput(true, 1.0),
    candidateArm: armInput(true, 0.7),
  });
  assert.equal(block.evaluated, true, `detail=${block.detail}`);
  assert.equal(block.armReconciliation, "reconciled");
  assert.equal(block.summary.adopted, 0);
  assert.equal(block.summary.maintain, 10);
  assert.deepEqual(block.notEvaluated, []);
});

test("(ac984-c) experiments: an unreadable candidate arm ⇒ armReconciliation:'not-computable' (⛔ not a reconciled pass), armRelativeImprovement:null (⛔ not 0)", (t) => {
  const root = mkExperimentRoot(t, ADOPTED_AC958);
  const block = buildExperiments({
    root,
    baselineArm: armInput(true, 1.0),
    candidateArm: armInput(false, null),
  });
  assert.equal(block.evaluated, true, `an absent arm reading must not downgrade the disposition set: ${block.detail}`);
  assert.equal(block.armReconciliation, "not-computable");
  assert.notEqual(block.armReconciliation, "reconciled");
  assert.equal(block.armRelativeImprovement, null, "缺值 = 未查，⛔ 不是 0");
  assert.ok(nonWhitespace(block.armReconciliationReason) >= 8, "the not-computable state must carry a named reason");
  assert.match(block.armReconciliationReason, /candidate\.evaluated/);
  assert.equal(block.summary.adopted, 1, "without a computable rel no adopted entry is rejected");
});


// ── goal-level outcome (AC-981) ──────────────────────────────────────────────────────────────────
//
// The block must be a READING on both axes, so each arm is reachable and each can red independently:
//   notMet  — re-read from goals/*.md at EVERY build; (g7) activates a new AC between two builds, so
//             a frozen list reds;
//   verdict — derived from the carrier's own numbers; (g2) and (g4) are the two verdicts a constant
//             can never satisfy (see AC4's mutation arm in the task's Verification).
// The active set is enumerated INDEPENDENTLY below (the line-prefix parse AC-981's own criterion
// uses) so the test never grades the implementation with its own reader.

const GOAL_ID = "GOAL-918";

const goalAcFile = (id, { goal = GOAL_ID, status = "active" } = {}) =>
  `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ${status}\nkind: criterion\ngoal: ${goal}\n---\nfixture criterion\n`;

/** Write `goals/AC-*.md` into a fixture repo — the AC set `buildCarrier` must re-read per build. */
function writeGoalAcs(repo, acs) {
  const dir = path.join(repo, "goals");
  fs.mkdirSync(dir, { recursive: true });
  for (const [id, opts] of acs) fs.writeFileSync(path.join(dir, `${id}.md`), goalAcFile(id, opts));
  return dir;
}

/** The INDEPENDENT enumeration of the active AC set — ⛔ not the producer's reader. */
function enumerateActiveGoalAcs(repo, goalId = GOAL_ID) {
  const dir = path.join(repo, "goals");
  const field = (text, key) => {
    for (const line of text.split(String.fromCharCode(10))) {
      if (line.startsWith(`${key}: `)) return line.slice(key.length + 2).trim();
    }
    return null;
  };
  return fs
    .readdirSync(dir)
    .filter((n) => n.startsWith("AC-") && n.endsWith(".md"))
    .map((n) => fs.readFileSync(path.join(dir, n), "utf8"))
    .filter((t) => field(t, "goal") === goalId && field(t, "status") === "active")
    .map((t) => field(t, "id"))
    .filter(Boolean)
    .sort();
}

test("(g1) goalOutcome reads a real root: evaluated:true, notMet equals the independently enumerated active set", (t) => {
  const { repo, artifact } = buildGuardrailFixture(t);
  writeGoalAcs(repo, [
    ["AC-981", {}],
    ["AC-968", {}],
    ["AC-975", {}],
    // A sibling goal's AC and an achieved AC are NOT in `notMet` — the subset is a real filter, not
    // "every AC file in the directory".
    ["AC-957", { status: "achieved" }],
    ["AC-999", { goal: "GOAL-919" }],
  ]);
  const doc = buildCarrier(buildOpts(repo, artifact));
  assert.equal(doc.evaluated, true, `premise: the main metric must evaluate; reason=${doc.reason}`);
  const o = doc.goalOutcome;
  assert.equal(o.evaluated, true, `goalOutcome must be evaluated: ${o.reason}: ${o.detail}`);
  assert.equal(o.goal, GOAL_ID);
  assert.deepEqual(o.notMet, enumerateActiveGoalAcs(repo), "notMet must equal the independent enumeration");
  assert.deepEqual(o.notMet, ["AC-968", "AC-975", "AC-981"]);
  assert.ok(["achieved", "continue", "not-achieved"].includes(o.verdict), `verdict=${o.verdict}`);
  assert.ok(nonWhitespace(o.reason) >= 8, "every verdict carries a substantive reason");
  assert.equal(typeof o.inputs.ciLow, "number", "the published reading must carry the numeric ciLow");
  // The derivation rule is published ON the carrier (the same discipline as method.experiments).
  assert.equal(typeof doc.method.goalOutcome.rule, "string");
  assert.ok(doc.method.goalOutcome.rule.trim().length >= 40);
});

test("(g2) no active AC + exit condition met + guardrails satisfied ⇒ achieved", (t) => {
  const { repo, artifact } = buildGuardrailFixture(t);
  writeGoalAcs(repo, [["AC-968", { status: "achieved" }], ["AC-981", { status: "achieved" }]]);
  const doc = buildCarrier(buildOpts(repo, artifact));
  const o = doc.goalOutcome;
  assert.equal(doc.guardrails.evaluated, true, `premise: guards measured (${doc.guardrails.reason})`);
  assert.equal(o.inputs.exitConditionMet, true, `premise: exit condition met (${JSON.stringify(o.inputs)})`);
  assert.deepEqual(o.notMet, []);
  assert.equal(o.verdict, "achieved", `reason=${o.reason}`);
  assert.match(o.reason, /no GOAL-918 AC remains active/);
});

test("(g3) exit condition met but ACs remain active ⇒ continue (⛔ never achieved)", (t) => {
  const { repo, artifact } = buildGuardrailFixture(t);
  writeGoalAcs(repo, [["AC-981", {}], ["AC-974", {}]]);
  const o = buildCarrier(buildOpts(repo, artifact)).goalOutcome;
  assert.equal(o.inputs.exitConditionMet, true, `premise: exit condition met (${JSON.stringify(o.inputs)})`);
  assert.deepEqual(o.notMet, ["AC-974", "AC-981"]);
  assert.equal(o.verdict, "continue", `reason=${o.reason}`);
  assert.match(o.reason, /AC-974, AC-981/, "the reason names the outstanding ACs verbatim");
});

test("(g4) the bootstrap interval lies entirely below +10% ⇒ not-achieved with a reading-derived reason", (t) => {
  // The candidate arm is 10 landings over 100h (0.1 tasks/h) against the frozen 1.611 tasks/h
  // baseline: the WHOLE interval sits below the threshold, so the verdict is decidable as negative.
  const repo = buildHealthyFixture(t, { extras: 10 });
  const artifact = writeArtifact(t);
  writeGoalAcs(repo, [["AC-968", {}]]);
  const doc = buildCarrier(buildOpts(repo, artifact, { nowMs: BASELINE_END_MS + 100 * 60 * 60 * 1000 }));
  const o = doc.goalOutcome;
  assert.equal(doc.evaluated, true, `premise: main metric evaluated (${doc.reason})`);
  assert.ok(o.inputs.relativeCiHigh < 0.1, `premise: relativeCiHigh=${o.inputs.relativeCiHigh} must be < 0.1`);
  assert.equal(o.inputs.exitConditionMet, false);
  assert.equal(o.verdict, "not-achieved", `reason=${o.reason}`);
  assert.ok(nonWhitespace(o.reason) >= 8);
  assert.match(o.reason, /AC-968/);
  assert.match(o.reason, /bootstrap 95% CI \[/, "the reason quotes the interval, not a constant sentence");
});

test("(g5) an unreadable goals/ ⇒ evaluated:false + named reason + notMet:null (⛔ never [])", (t) => {
  const repo = buildHealthyFixture(t); // no goals/ directory at all
  const artifact = writeArtifact(t);
  const o = buildCarrier(buildOpts(repo, artifact)).goalOutcome;
  assert.equal(fs.existsSync(path.join(repo, "goals")), false, "premise: goals/ is absent");
  assert.equal(o.evaluated, false);
  assert.equal(o.reason, "goal-ac-set-unreadable");
  assert.equal(o.verdict, null);
  assert.equal(o.notMet, null, "an unreadable AC set must not read as 'nothing outstanding' ([] is a different state)");
});

test("(g6) a not-fully-evaluated main metric ⇒ evaluated:false + verdict:null (⛔ never evaluated:true)", (t) => {
  const repo = buildHealthyFixture(t);
  writeGoalAcs(repo, [["AC-981", {}], ["AC-968", {}]]);
  // No baseline artifact ⇒ the carrier is not evaluated, so the goal's exit condition is unjudgeable.
  const missing = path.join(mkRepo(t), "absent.json");
  const doc = buildCarrier(buildOpts(repo, missing));
  assert.equal(doc.evaluated, false, "premise: the carrier itself is not evaluated");
  const o = doc.goalOutcome;
  assert.equal(o.evaluated, false);
  assert.equal(o.verdict, null, "a not-evaluated outcome must NOT carry a verdict");
  assert.equal(o.reason, "goal-outcome-main-metric-not-evaluated");
  assert.deepEqual(o.notMet, ["AC-968", "AC-981"], "the AC set that WAS read stays published");
});

test("(g7) a newly activated GOAL-918 AC enters notMet on the NEXT build (⛔ a constant list reds)", (t) => {
  const repo = buildHealthyFixture(t);
  const artifact = writeArtifact(t);
  writeGoalAcs(repo, [["AC-968", {}]]);
  const before = buildCarrier(buildOpts(repo, artifact)).goalOutcome;
  assert.deepEqual(before.notMet, ["AC-968"]);

  writeGoalAcs(repo, [["AC-990", {}]]); // a NEW active AC lands between the two builds
  const after = buildCarrier(buildOpts(repo, artifact)).goalOutcome;
  assert.deepEqual(after.notMet, ["AC-968", "AC-990"], `notMet must be re-read, got ${JSON.stringify(after.notMet)}`);
  assert.match(after.reason, /AC-990/, "the reason follows the reading too");
});


// ── the frozen contract the real artifact must keep ────────────────────────────────────────────

test("the real frozen artifact still declares the 116 / 72h = 1.611111 quay baseline", () => {
  const p = path.join(REPO_ROOT, BASELINE_ARTIFACT_REL);
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  assert.equal(Date.parse(doc.window.start), BASELINE_START_MS);
  assert.equal(Date.parse(doc.window.end), BASELINE_END_MS);
  assert.equal(Date.parse(BASELINE_WINDOW.startIso), BASELINE_START_MS);
  assert.equal(Date.parse(BASELINE_WINDOW.endIso), BASELINE_END_MS);
  assert.equal(BASELINE_WINDOW.hours, 72);
  const quay = doc.projects.find((x) => x.id === "quay");
  assert.equal(quay.landed.acceptedTasks, 116);
  assert.equal(quay.landed.tasksPerHour, quantizeArtifactRate(116 / 72));
});


// ── producer identity binding (AC-977) ────────────────────────────────────────────────────────
//
// The carrier must bind the SOURCE that wrote it, per build. The two arms below are the two states
// the block is allowed to have and they must not share a shape (硬规则 3b):
//   positive (a producer copy inside <root>) ⇒ producerSha == that copy's `git hash-object`
//   negative (no producer inside <root>)     ⇒ producerSha null + the NAMED reason, block still present
// The literal path is spelled here (not imported) so the test does not borrow the implementation's
// own constant to decide what the binding is supposed to name.

const PRODUCER_PATH = "plugin/scripts/throughput-ab.ts";

test("binding follows the producer source file it was built from", (t) => {
  const repo = mkRepo(t);
  commitFile(repo, "README.md", "fixture\n", {
    date: "2026-12-06T00:00:00Z",
    subject: "init fixture",
  });
  // A producer copy whose CONTENT differs from the real file. Any hardcoded sha, or a read of the
  // real checkout instead of `root`, fails the two assertions below.
  const copyAbs = path.join(repo, PRODUCER_PATH);
  fs.mkdirSync(path.dirname(copyAbs), { recursive: true });
  fs.writeFileSync(copyAbs, "// fixture copy of the producer — deliberately not the real source\n");
  const copySha = git(repo, ["hash-object", PRODUCER_PATH]).trim();
  const realSha = git(REPO_ROOT, ["hash-object", PRODUCER_PATH]).trim();
  assert.notEqual(copySha, realSha, "the fixture copy must be a DIFFERENT blob than the real producer");

  const b = buildCarrier({ root: repo }).producerBinding;
  assert.equal(b.producerPath, PRODUCER_PATH);
  assert.equal(b.producerSha, copySha, `binding must follow <root>'s source file; got ${b.producerSha}`);
  assert.notEqual(b.producerSha, realSha, "the real checkout's sha here would be a constant, not a reading");
  assert.equal(b.reason, null, "a bound identity carries no reason token");
});

test("unreadable producer identity is null with a named reason", (t) => {
  const repo = mkRepo(t);
  commitFile(repo, "README.md", "fixture\n", {
    date: "2026-12-06T00:00:00Z",
    subject: "init fixture",
  });
  assert.equal(
    fs.existsSync(path.join(repo, PRODUCER_PATH)),
    false,
    "the fixture root must NOT hold a producer copy",
  );

  const b = buildCarrier({ root: repo }).producerBinding;
  // ⛔ An OMITTED block is indistinguishable from a carrier written by an older producer — the very
  // state AC-977 rejects — so the block's presence is asserted before its value.
  assert.ok(b && typeof b === "object", "producerBinding must exist even when the identity is unreadable");
  assert.equal(b.producerPath, PRODUCER_PATH);
  assert.equal(b.producerSha, null);
  assert.equal(b.reason, "producer-identity-unavailable");
  assert.equal(/^[0-9a-f]{40}$/.test(b.producerSha), false, "null must not pass AC-977's 40-hex gate");
  assert.ok(typeof b.rule === "string" && b.rule.trim().length > 0);
  // AC-982: the READ ROOT is a fact independent of whether the read succeeded — an unreadable
  // identity must still declare which tree was read, otherwise a consumer cannot tell "the producer
  // is gone" from "I read the wrong tree".
  assert.equal(path.isAbsolute(b.producerRoot), true, "producerRoot must be declared even when unreadable");
  assert.equal(b.producerRoot, path.resolve(repo));
});

// ── the DECLARED read root (AC-982) ────────────────────────────────────────────────────────────
//
// AC-977 bound the producer identity but left "which tree was that sha read at?" to be inferred from
// `root` — a carrier built in one tree and installed where another tree's consumers read it then made
// the consumers hash a DIFFERENT file than the one the binding came from (2026-12-29: the four
// measurement criteria read `.quay/throughput-ab.json` whose `root` was a task worktree while AC-982
// judged it against the main checkout, so the matched arm went not-evaluated). `producerRoot` is the
// declaration that makes the two roots independent instead of accidentally equal.
test("producerRoot records the ABSOLUTE root producerSha was read at", (t) => {
  const repo = mkRepo(t);
  commitFile(repo, "README.md", "fixture\n", {
    date: "2026-12-06T00:00:00Z",
    subject: "init fixture",
  });
  const copyAbs = path.join(repo, PRODUCER_PATH);
  fs.mkdirSync(path.dirname(copyAbs), { recursive: true });
  fs.writeFileSync(copyAbs, "// fixture copy of the producer — read at a RELATIVE root below\n");
  const copySha = git(repo, ["hash-object", PRODUCER_PATH]).trim();

  // ⛔ The root is passed RELATIVE on purpose: recording the token the caller typed (`../tmp/x`)
  // instead of the tree that was hashed reproduces the very defect this field exists to close —
  // a relative `producerRoot` is only meaningful against the reader's own cwd, which is exactly the
  // ambiguity that made the matched arm diverge.
  const rel = path.relative(process.cwd(), repo);
  assert.ok(rel !== "" && !path.isAbsolute(rel), `the control needs a relative root, got ${JSON.stringify(rel)}`);
  const b = buildCarrier({ root: rel }).producerBinding;

  assert.equal(path.isAbsolute(b.producerRoot), true, "producerRoot must be absolute");
  assert.equal(b.producerRoot, path.resolve(repo), "producerRoot must name the tree the sha was read at");
  assert.equal(b.producerSha, copySha, "the sha must come from the same root producerRoot declares");
});

// ── the four consumers agree, in their own text (AC-982 / DoD "改动同源内联") ───────────────────
//
// AC-968/973/974/975 each carry the producer guard INLINE (an `node -e` string, not an import), so
// "the guard is everywhere it must be" is only true if all four texts carry it. AC-982 reads those
// four dynamically and judges two arms; it does not read the linked-worktree arm, so this test pins
// the SHARED BLOCK: any edit that updates three of four (or drops either arm) fails here by name.
const GUARD_START = "const cp=require('child_process'),pa=require('path');";
const GUARD_END = "-> re-measure before judging this carrier');process.exit(3)}";

function criterionOfGoalFile(idPrefix) {
  const dir = path.join(REPO_ROOT, "goals");
  const file = fs.readdirSync(dir).find((f) => f.startsWith(`${idPrefix}-`) && f.endsWith(".md"));
  assert.ok(file, `goals/${idPrefix}-*.md must exist`);
  const raw = fs.readFileSync(path.join(dir, file), "utf8");
  const fm = frontmatterOf(raw);
  assert.ok(fm, `${file} must carry frontmatter`);
  // The store serializes with `yaml`; parse with it so this test reads the criterion the GATE reads
  // (a raw-text substring would be defeated by the serializer's 80-column folding).
  return YAML.parse(fm).criterion;
}

test("the four measurement criteria carry the identical declared-producerRoot guard", () => {
  const ids = ["AC-968", "AC-973", "AC-974", "AC-975"];
  const blocks = ids.map((id) => {
    const criterion = criterionOfGoalFile(id);
    assert.equal(typeof criterion, "string", `${id} must carry a criterion`);
    const at = criterion.indexOf(GUARD_START);
    const end = criterion.indexOf(GUARD_END, at);
    assert.ok(at >= 0 && end > at, `${id}: the producer guard must be inline (start=${at}, end=${end})`);
    const block = criterion.slice(at, end + GUARD_END.length);
    // The three vocabulary arms the block must keep: the declared read root, the linked-worktree
    // rejection (its OWN token), and the stale-producer rejection (unchanged text).
    assert.ok(block.includes("pb.producerRoot"), `${id}: the guard must resolve at producerBinding.producerRoot`);
    assert.ok(block.includes("branch-scoped carrier root"), `${id}: the linked-worktree arm must be present`);
    assert.ok(block.includes("LINKED WORKTREE"), `${id}: the linked-worktree arm must name what it found`);
    assert.ok(
      block.includes("produced by plugin/scripts/throughput-ab.ts@"),
      `${id}: the stale-producer arm must be preserved`,
    );
    return block;
  });
  // ⛔ One source, four copies: an edit that lands in fewer than four files is the drift this pins.
  for (let i = 1; i < blocks.length; i++) {
    assert.equal(blocks[i], blocks[0], `${ids[i]}'s guard differs from ${ids[0]}'s — the four consumers must agree`);
  }
});

// ── write guard (task gap-meta-throughput-ab-refresh) ────────────────────────────────────────────
//
// The refresh routine refuses to promote an `evaluated:false` measurement onto the carrier, but the
// producer's own write mode used to replace it unconditionally. The arm below drives the REAL entry
// point (`main`) against a real fixture repo, so it asserts the behaviour of the documented command
// rather than a helper's contract. The states must not share a shape:
//   negative  evaluated:true incumbent + below-floor measurement ⇒ exit 1, BYTE-IDENTICAL carrier, reason named
//   positive  fully-evaluated measurement                        ⇒ exit 0, carrier really replaced
//   control   --no-write never writes; --force performs the downgrade AND announces it
// ⛔ The negative arm's OWN premise is asserted first (`evaluated === false` + the producer's reason
// token), otherwise a fixture that accidentally became evaluated would make the refusal pass for the
// wrong reason (硬规则 2: dry-run the predicate against a known-true sample).

function mkOutDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quay-throughput-ab-out-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

/** Drive the real CLI entry point in-process, capturing both streams (main() prints, it does not
 *  return the document it built). */
function runMain(argv) {
  const stdout = [];
  const stderr = [];
  const log = console.log;
  const error = console.error;
  console.log = (...a) => stdout.push(a.map(String).join(" "));
  console.error = (...a) => stderr.push(a.map(String).join(" "));
  try {
    return { code: main(argv), stdout: stdout.join("\n"), stderr: stderr.join("\n") };
  } finally {
    console.log = log;
    console.error = error;
  }
}

const mainArgs = (out, repo, artifact, extra = []) => [
  "--out",
  out,
  "--root",
  repo,
  "--baseline-artifact",
  artifact,
  "--now",
  isoAt(NOW_MS),
  "--seed",
  "424242",
  "--iterations",
  "400",
  ...extra,
];

test("write mode must not replace an evaluated carrier with a not-evaluated measurement", (t) => {
  // The evaluated producer state: the healthy fixture reproduces the frozen control and clears the floor.
  const healthyRepo = buildHealthyFixture(t);
  const artifact = writeArtifact(t);
  const out = path.join(mkOutDir(t), "throughput-ab.json");

  const first = runMain(mainArgs(out, healthyRepo, artifact));
  assert.equal(first.code, 0, `a fresh (no incumbent) evaluated write must succeed; stderr=${first.stderr}`);
  const evaluatedBytes = fs.readFileSync(out);
  assert.equal(
    JSON.parse(evaluatedBytes.toString("utf8")).evaluated,
    true,
    "premise: the first write must be an evaluated carrier",
  );

  // The below-floor measurement: 3 candidate landings < MIN_CANDIDATE_LANDED.
  const belowRepo = buildHealthyFixture(t, { extras: 3 });
  const belowDoc = buildCarrier({
    root: belowRepo,
    baselineArtifact: artifact,
    nowMs: NOW_MS,
    seed: 424242,
    iterations: 400,
  });
  assert.equal(belowDoc.evaluated, false, "premise: the below-floor measurement must be evaluated:false");
  assert.equal(belowDoc.reason, REASON.candidateSampleTooSmall);

  // ── negative arm: the refusal ──
  const refused = runMain(mainArgs(out, belowRepo, artifact));
  assert.equal(refused.code, 1, `a downgrade must exit 1 (cannot write); stderr=${refused.stderr}`);
  assert.match(refused.stderr, new RegExp(WRITE_REFUSAL.wouldDowngradeEvaluated), "the refusal names its reason");
  assert.match(
    refused.stderr,
    new RegExp(REASON.candidateSampleTooSmall),
    "the refusal names WHICH face was not evaluated",
  );
  assert.deepEqual(
    fs.readFileSync(out),
    evaluatedBytes,
    "the evaluated carrier's bytes must be BYTE-IDENTICAL after a refusal",
  );

  // ── control: --no-write keeps its old behaviour even where the guard would refuse ──
  const readOnly = runMain(mainArgs(out, belowRepo, artifact, ["--no-write"]));
  assert.equal(readOnly.code, 0, "no-write is not a write failure");
  assert.deepEqual(fs.readFileSync(out), evaluatedBytes, "--no-write must never touch the carrier");

  // ── positive arm: a fully-evaluated measurement still writes ──
  const written = runMain(mainArgs(out, healthyRepo, artifact));
  assert.equal(written.code, 0, `an evaluated write must still succeed; stderr=${written.stderr}`);
  const afterBytes = fs.readFileSync(out);
  assert.notDeepEqual(afterBytes, evaluatedBytes, "the evaluated measurement must actually replace the carrier");
  assert.equal(JSON.parse(afterBytes.toString("utf8")).evaluated, true);

  // ── the explicit override: --force performs the downgrade and says so ──
  const forced = runMain(mainArgs(out, belowRepo, artifact, ["--force"]));
  assert.equal(forced.code, 0, `--force must write; stderr=${forced.stderr}`);
  assert.match(forced.stderr, /--force/, "the override is announced, not silent");
  assert.equal(JSON.parse(fs.readFileSync(out, "utf8")).evaluated, false, "--force really replaced the carrier");
});

test("write mode refuses to overwrite an incumbent it could not parse (never a silent destroy)", (t) => {
  const repo = buildHealthyFixture(t);
  const artifact = writeArtifact(t);
  const out = path.join(mkOutDir(t), "throughput-ab.json");
  const garbage = Buffer.from("{ not json — an incumbent this run cannot read\n");
  fs.writeFileSync(out, garbage);

  const refused = runMain(mainArgs(out, repo, artifact));
  assert.equal(refused.code, 1, "an unreadable incumbent is a refusal, not a write");
  assert.match(refused.stderr, new RegExp(WRITE_REFUSAL.incumbentUnreadable));
  assert.deepEqual(fs.readFileSync(out), garbage, "bytes that were not read are not destroyed");

  assert.equal(
    judgeCarrierWrite(out, { evaluated: true }, { force: true }).allowed,
    true,
    "--force is the explicit override for the unreadable arm too",
  );
});

// ── destination ownership (AC-977, gap-goal918-canonical-carrier-install-guard) ─────────────────
//
// The arms above judge WHETHER a fresh document may replace an incumbent. These judge WHERE it is
// being installed. The defect they pin: a measurement taken INSIDE a task worktree is internally
// self-consistent — `doc.root` really is that worktree, `producerBinding.producerSha` really is that
// worktree's blob — so it passed every arm above and still poisoned the canonical
// `<X>/.quay/throughput-ab.json`, which then advertised a producer that exists on no production
// branch. THREE states, never two (硬规则 3b):
//   (d1) root names another workspace   ⇒ carrier-root-does-not-own-destination
//   (d2) root IS the destination's own  ⇒ allowed, reason null
//   (d3) root missing/unusable          ⇒ carrier-root-unreadable (⛔ NOT "no comparison ⇒ allow")
// (d1) also carries the AC4 control: the SAME call with `{force:true}` is allowed + `overrode:true`,
// which is how the refusal is attributed to THIS criterion rather than to a neighbouring arm.

/** `<workspace>/.quay/throughput-ab.json` — the canonical carrier shape the ownership axis applies
 *  to. (`--out /tmp/scratch.json` deliberately makes no workspace claim and is left alone.) */
function mkDestination(t, prefix = "quay-carrier-dest-") {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const out = path.join(workspace, ".quay", "throughput-ab.json");
  fs.mkdirSync(path.dirname(out), { recursive: true });
  return { workspace, out };
}

test("judgeCarrierWrite refuses a carrier whose root does not own the destination", (t) => {
  const { workspace, out } = mkDestination(t);
  const foreignWorkspace = fs.mkdtempSync(path.join(os.tmpdir(), "quay-carrier-foreign-"));
  t.after(() => fs.rmSync(foreignWorkspace, { recursive: true, force: true }));

  // AC3 pins this literal: it is what the CLI prints on stderr, so it must be the exported token
  // and not merely a discordant local string (the import is the single 口径).
  assert.equal(WRITE_REFUSAL.rootDoesNotOwnDestination, "carrier-root-does-not-own-destination");

  const verdict = judgeCarrierWrite(out, { evaluated: true, root: foreignWorkspace });
  assert.equal(verdict.allowed, false, "a carrier measured at another root must not land on this one");
  assert.equal(verdict.reason, WRITE_REFUSAL.rootDoesNotOwnDestination);
  assert.equal(verdict.forced, false);
  assert.equal(verdict.overrode, false);
  assert.ok(
    verdict.detail.includes(foreignWorkspace),
    `the refusal names the root the carrier WAS measured at; detail=${verdict.detail}`,
  );
  assert.ok(
    verdict.detail.includes(path.basename(workspace)),
    `the refusal names the destination workspace; detail=${verdict.detail}`,
  );
  assert.equal(fs.existsSync(out), false, "judging never writes — there is nothing to roll back");

  // AC4: the SAME mismatched document is ALLOWED under --force and says it overrode something ⇒ the
  // refusal above came from this criterion, not from a parse failure or a neighbour arm.
  const forced = judgeCarrierWrite(out, { evaluated: true, root: foreignWorkspace }, { force: true });
  assert.equal(forced.allowed, true, "--force is the operator's override for the destination arm too");
  assert.equal(forced.overrode, true, "an override that actually overrode is announced, not silent");
  assert.equal(forced.reason, null);
  assert.equal(fs.existsSync(out), false, "still nothing written — the override belongs to main's write path");
});

test("judgeCarrierWrite allows a carrier whose root owns the destination", (t) => {
  const { workspace, out } = mkDestination(t);

  const verdict = judgeCarrierWrite(out, { evaluated: true, root: workspace });
  assert.equal(verdict.allowed, true, "the workspace's own measurement must still be writable");
  assert.equal(verdict.reason, null);
  assert.equal(verdict.forced, false);
  assert.equal(verdict.overrode, false);

  // The same answer for the SAME document once a readable incumbent exists: the ownership axis does
  // not turn into a refusal just because the path is occupied.
  fs.writeFileSync(out, JSON.stringify({ evaluated: true }));
  const withIncumbent = judgeCarrierWrite(out, { evaluated: true, root: workspace });
  assert.equal(withIncumbent.allowed, true);
  assert.equal(withIncumbent.reason, null);
  assert.equal(withIncumbent.incumbentEvaluated, true, "the incumbent arm ran — this is not a short-circuit");
});

test("judgeCarrierWrite reports an unreadable carrier root as its own named state", (t) => {
  const { out } = mkDestination(t);

  assert.equal(WRITE_REFUSAL.rootUnreadable, "carrier-root-unreadable");
  // 硬规则 3b: "could not read a root" is its OWN value — distinct from "read a root, it is foreign"
  // and from the incumbent-downgrade refusal. Sharing any of those shapes would let an unreadable
  // root pass as a verdict it is not.
  const tokens = new Set([
    WRITE_REFUSAL.rootUnreadable,
    WRITE_REFUSAL.rootDoesNotOwnDestination,
    WRITE_REFUSAL.wouldDowngradeEvaluated,
  ]);
  assert.equal(tokens.size, 3, "the three states must not collapse onto one another");

  const unreadableDocs = [
    ["missing", { evaluated: true }],
    ["a non-string", { evaluated: true, root: 42 }],
    ["an empty string", { evaluated: true, root: "  " }],
    ["a relative path", { evaluated: true, root: "relative/workspace" }],
  ];
  for (const [label, doc] of unreadableDocs) {
    const verdict = judgeCarrierWrite(out, doc);
    assert.equal(verdict.allowed, false, `a root that is ${label} must not be treated as owning anything`);
    assert.equal(verdict.reason, WRITE_REFUSAL.rootUnreadable, `root that is ${label} gets its own named state`);
    assert.notEqual(verdict.reason, WRITE_REFUSAL.rootDoesNotOwnDestination, "unreadable is not 'mismatched'");
  }
  assert.equal(fs.existsSync(out), false, "no unreadable-root state reaches a write");

  const forced = judgeCarrierWrite(out, { evaluated: true }, { force: true });
  assert.equal(forced.allowed, true, "--force overrides every refusal arm of this guard uniformly");
  assert.equal(forced.overrode, true);
});

// ── effective capacity (AC-983) ────────────────────────────────────────────────────────────────
//
// The headline metric is a RATE; a rate is only comparable when the two windows ran with comparable
// capacity. AC-983's criterion reads `effectiveCapacity` and demands, per arm, numeric `slotHours` /
// `poolWidthP50` / `cpuPsiAvg10`, a `slotHoursRatio` that reconciles with the arms, and an explicit
// `comparable|not-comparable` verdict. The arms below drive the REAL block builder against fixture
// carriers, and every arm changes exactly ONE input so a green cannot come from a fixture coincidence:
//   (c1) healthy                  ⇒ evaluated, numerics reconcile, verdict comparable
//   (c2) no round carrier         ⇒ evaluated:false + NAMED reason, every numeric null (⛔ never 0)
//   (c3) torn round carrier       ⇒ capacity-carrier-unreadable (⛔ not "0 rounds")
//   (c4) a real outage in one arm ⇒ downtimeHours > 0, capacityPerHour falls, verdict not-comparable
//   (c5) the other arm in WAIT    ⇒ psi axis alone flips the verdict (slot parity still holds)
//   (c6) no PSI series            ⇒ named reason, cpuPsiAvg10 null (⛔ a 0 % mean is a lie)
//   (c7) too few PSI readings     ⇒ capacity-psi-samples-insufficient
//   (c8) carrier starts too late  ⇒ capacity-carrier-not-covering-window
//   (c9) a late start INSIDE the  ⇒ evaluated:true with uncoveredHours declared ⇒ ⛔ never a capacity loss
//        coverage floor
//   (c10) the REAL workspace     ⇒ the production carrier path is exercised, not only fixtures
//   (c13) retention rotated a    ⇒ the ARCHIVE segments are read together with the live tail, so a
//         whole-line prefix          bounded carrier is not reported as an uncovered arm

const ROUND_STEP_MS = 60_000;
const PSI_STEP_MS = 30_000;

/** One `outer-round` record — the resident driver's unconditional per-round shape (only `ts` is read;
 *  the `occupancy` fact is written so the fixture is the REAL record shape, ⛔ not a stripped one). */
const roundRecord = (tsMs) => ({
  ts: isoAt(tsMs),
  round: 1,
  run_id: "fixture",
  pid: 1,
  facts: [{ name: "occupancy", value: { in_flight: 0, occupied_slots: 0, cap: 5 }, state: "verified", reason: null }],
});

/** Write `.quay/outer-round.jsonl` covering [fromMs, toMs) at `stepMs`, MINUS any outage interval. */
function writeRoundCarrier(repo, { fromMs, toMs, stepMs = ROUND_STEP_MS, outage = null }) {
  const dir = path.join(repo, ".quay");
  fs.mkdirSync(dir, { recursive: true });
  const rows = [];
  for (let t = fromMs; t < toMs; t += stepMs) {
    if (outage && t >= outage.startMs && t < outage.endMs) continue;
    rows.push(JSON.stringify(roundRecord(t)));
  }
  fs.writeFileSync(path.join(dir, "outer-round.jsonl"), rows.join("\n") + "\n");
  return rows.length;
}

/** Rotate the carrier's `[fromMs, splitAtMs)` prefix into ONE gzip archive segment and leave
 *  `[splitAtMs, toMs)` as the live tail — the exact shape `carrier-retention.ts` writes (a MOVE, so
 *  segment text + live text is the pre-archive file byte-for-byte; nothing is duplicated). */
function rotateRoundCarrier(repo, { fromMs, splitAtMs, toMs, stepMs = ROUND_STEP_MS }) {
  const dir = path.join(repo, ".quay", "archive", "outer-round.jsonl");
  fs.mkdirSync(dir, { recursive: true });
  const archived = [];
  for (let t = fromMs; t < splitAtMs; t += stepMs) archived.push(JSON.stringify(roundRecord(t)));
  const live = [];
  for (let t = splitAtMs; t < toMs; t += stepMs) live.push(JSON.stringify(roundRecord(t)));
  const gz = gzipSync(Buffer.from(archived.join("\n") + "\n", "utf8"));
  const file = `outer-round.${isoAt(splitAtMs).slice(0, 10)}.jsonl.gz`;
  fs.writeFileSync(path.join(dir, file), gz);
  fs.writeFileSync(
    path.join(dir, "segments.json"),
    JSON.stringify({
      version: 1,
      carrier: "outer-round.jsonl",
      segments: [{ file, bytes: gz.length, lines: archived.length, archivedAt: isoAt(splitAtMs) }],
    }),
  );
  fs.writeFileSync(path.join(repo, ".quay", "outer-round.jsonl"), live.join("\n") + "\n");
  return { archived: archived.length, live: live.length };
}

/** Write ONE `suite-load-<runId>.jsonl` PSI series at `cpu_stall` over [fromMs, toMs). */
function writePsiCarrier(repo, { fromMs, toMs, cpuStall, stepMs = PSI_STEP_MS, name = "run-1" }) {
  const dir = path.join(repo, ".quay");
  fs.mkdirSync(dir, { recursive: true });
  const rows = [];
  for (let t = fromMs; t < toMs; t += stepMs) {
    rows.push(JSON.stringify({ t, loadavg: 10, cpu_stall: cpuStall, mem_avail: 4096, procs_running: 1 }));
  }
  fs.writeFileSync(path.join(dir, `suite-load-${name}.jsonl`), rows.join("\n") + "\n");
  return rows.length;
}

/** The healthy capacity fixture: a round carrier over BOTH arm windows at the production cadence, and
 *  a PSI series whose candidate mean sits in the SAME production band (GO) as the baseline. */
function buildCapacityFixture(t, {
  baselinePsi = 30,
  candidatePsi = 35,
  roundStartMs = BASELINE_START_MS,
  outage = null,
  writeRounds = true,
  writePsi = true,
  psiStepMs = PSI_STEP_MS,
} = {}) {
  const repo = buildHealthyFixture(t);
  if (writeRounds) {
    writeRoundCarrier(repo, { fromMs: roundStartMs, toMs: NOW_MS, outage });
  }
  if (writePsi) {
    // Two runs so the "every suite-load file is read" path is exercised (⛔ not just the first file).
    writePsiCarrier(repo, { fromMs: BASELINE_START_MS, toMs: BASELINE_END_MS, cpuStall: baselinePsi, stepMs: psiStepMs, name: "base" });
    writePsiCarrier(repo, { fromMs: BASELINE_END_MS, toMs: NOW_MS, cpuStall: candidatePsi, stepMs: psiStepMs, name: "cand" });
  }
  return { repo, artifact: writeArtifact(t) };
}

const capacityOf = (repo, artifact) => buildCarrier(buildOpts(repo, artifact)).effectiveCapacity;

test("(c1) healthy capacity carriers: evaluated, numerics reconcile, verdict comparable", (t) => {
  const { repo, artifact } = buildCapacityFixture(t);
  const cap = capacityOf(repo, artifact);

  assert.equal(cap.evaluated, true, `expected evaluated:true, got ${cap.reason}: ${cap.detail}`);
  assert.equal(cap.reason, null);
  // AC-983's criterion reads EXACTLY these three per arm, and every one must be a finite number.
  for (const armName of ["baseline", "candidate"]) {
    const arm = cap.arms[armName];
    for (const key of ["slotHours", "poolWidthP50", "cpuPsiAvg10"]) {
      assert.equal(typeof arm[key], "number", `arms.${armName}.${key} must be numeric, got ${JSON.stringify(arm[key])}`);
      assert.ok(Number.isFinite(arm[key]), `arms.${armName}.${key} must be finite`);
    }
    assert.ok(arm.slotHours > 0, `arms.${armName}.slotHours must be > 0; got ${arm.slotHours}`);
    assert.ok(arm.cpuPsiAvg10 > 0, `arms.${armName}.cpuPsiAvg10 must be > 0; got ${arm.cpuPsiAvg10}`);
  }
  // The pool width is the CONFIG reading, not a literal copied into this file.
  assert.equal(cap.arms.baseline.poolWidthP50, 5);
  assert.equal(cap.arms.candidate.poolWidthP50, 5);
  // slotHours = poolWidth × live hours: the baseline arm is fully covered (fixture starts at the edge),
  // the candidate arm is the 90-minute window, so the RAW ratio is a window-length ratio (~0.02) — the
  // criterion recomputes it, so it must reconcile with the two arms to the criterion's own tolerance.
  assert.ok(Math.abs(cap.arms.baseline.slotHours - 5 * BASELINE_WINDOW.hours) < 1e-6, "baseline slotHours = 5 slots × 72h");
  const recomputed = cap.arms.candidate.slotHours / cap.arms.baseline.slotHours;
  assert.ok(
    Math.abs(cap.slotHoursRatio - recomputed) <= 1e-6 * Math.max(1, Math.abs(recomputed)),
    `slotHoursRatio ${cap.slotHoursRatio} must reconcile with the arms (${recomputed})`,
  );
  assert.equal(cap.arms.baseline.downtimeHours, 0, "a continuous round carrier has no downtime");
  assert.equal(cap.arms.candidate.downtimeHours, 0);
  // capacityPerHour NORMALIZES the window length away — the arms ran with the same slots per covered
  // hour, which is what makes the rates comparable.
  assert.ok(Math.abs(cap.arms.baseline.capacityPerHour - 5) < 1e-9);
  assert.ok(Math.abs(cap.arms.candidate.capacityPerHour - 5) < 1e-9);
  // PSI: the two declared means, each in the GO band, and the verdict derived from them.
  assert.ok(Math.abs(cap.arms.baseline.cpuPsiAvg10 - 30) < 1e-9, `baseline PSI mean; got ${cap.arms.baseline.cpuPsiAvg10}`);
  assert.ok(Math.abs(cap.arms.candidate.cpuPsiAvg10 - 35) < 1e-9, `candidate PSI mean; got ${cap.arms.candidate.cpuPsiAvg10}`);
  assert.equal(cap.arms.baseline.cpuPsiBand, "GO");
  assert.equal(cap.arms.candidate.cpuPsiBand, "GO");
  assert.deepEqual(cap.axes, { slotParity: true, psiBandParity: true, threshold: 0.1 });
  assert.ok(CAPACITY_VERDICTS.includes(cap.verdict), `verdict must be one of ${CAPACITY_VERDICTS.join("|")}`);
  assert.equal(cap.verdict, "comparable");
  // The 口径 is published IN the carrier (a reader audits the rule without opening this source).
  assert.ok(cap.method && typeof cap.method === "object");
  assert.equal(cap.method.psiSampleFloor, MIN_PSI_SAMPLES);
  assert.equal(cap.method.capacityCoverageFloor, MIN_CAPACITY_COVERAGE_RATIO);
  assert.ok(typeof cap.method.liveGapThresholdMs === "number" && cap.method.liveGapThresholdMs > 0);
  assert.ok(typeof cap.method.verdictRule?.psiAxis === "string" && cap.method.verdictRule.psiAxis.length > 0);
  // AC-983's attribution gate, hardened on the healthy arm: a comparable carrier PUBLISHES, so this arm
  // is the anti-short-circuit control for the outage arm below (a gate that deleted the effect keys
  // everywhere would pass that one and fail this one).
  const comparableDoc = buildCarrier(buildOpts(repo, artifact));
  assert.equal(comparableDoc.effectiveCapacity.attribution.withheld, false);
  assert.equal(comparableDoc.effectiveCapacity.attribution.reason, null);
  assert.equal(typeof comparableDoc.bootstrap.pointEstimate, "number", "a comparable arm publishes its effect");
  assert.equal(typeof comparableDoc.complexity.relativeImprovement, "number");
});

test("(c2) no round carrier: evaluated:false with a NAMED reason, every numeric null (⛔ never 0)", (t) => {
  const { repo, artifact } = buildCapacityFixture(t, { writeRounds: false });
  const cap = capacityOf(repo, artifact);
  assert.equal(cap.evaluated, false);
  assert.equal(cap.reason, CAPACITY_REASON.roundCarrierMissing);
  assert.equal(cap.verdict, null, "a not-evaluated block has no verdict — the three states stay distinct");
  assert.equal(cap.slotHoursRatio, null);
  for (const armName of ["baseline", "candidate"]) {
    for (const key of ["slotHours", "poolWidthP50", "capacityPerHour"]) {
      assert.equal(cap.arms[armName][key], null, `arms.${armName}.${key} must be null, never 0`);
    }
  }
});

test("(c3) a torn round carrier is UNREADABLE, not '0 rounds' (3b mirror half)", (t) => {
  const { repo, artifact } = buildCapacityFixture(t, { writeRounds: false });
  fs.mkdirSync(path.join(repo, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(repo, ".quay", "outer-round.jsonl"), "{not json\n{also not json\n");
  const cap = capacityOf(repo, artifact);
  assert.equal(cap.evaluated, false);
  assert.equal(cap.reason, CAPACITY_REASON.roundCarrierUnreadable);
});

test("(c4) a real outage in the candidate arm: downtime > 0 ⇒ capacity falls ⇒ not-comparable", (t) => {
  // 60 minutes without a round in the candidate window (the 90-minute arm ⇒ a third of it down).
  const outage = { startMs: BASELINE_END_MS, endMs: BASELINE_END_MS + 60 * 60 * 1000 };
  const { repo, artifact } = buildCapacityFixture(t, { outage });
  const cap = capacityOf(repo, artifact);

  assert.equal(cap.evaluated, true, `the outage is a READING, not an unreadable carrier: ${cap.reason}`);
  const cand = cap.arms.candidate;
  // The gap contributes liveGapMs of credit and the REST is downtime (the conservative direction).
  // The gap's first `liveGapMs` still counts as live (the driver could have been up until then — the
  // CONSERVATIVE direction for a starvation claim), so a 60-minute hole reads as 60min − 10min = 50min.
  assert.ok(cand.downtimeHours > 0.75, `candidate downtimeHours must reflect the outage; got ${cand.downtimeHours}`);
  assert.equal(cap.arms.baseline.downtimeHours, 0, "the baseline arm had no outage — the arms must differ");
  assert.ok(cand.capacityPerHour < 5, `capacityPerHour must fall below the pool width; got ${cand.capacityPerHour}`);
  assert.ok(cap.capacityPerHourRatio < 1 - GOAL918_EXIT_THRESHOLD, `ratio ${cap.capacityPerHourRatio} must leave the band`);
  assert.equal(cap.axes.slotParity, false);
  assert.equal(cap.axes.psiBandParity, true, "the PSI axis is unchanged in this arm's fixture");
  assert.equal(cap.verdict, "not-comparable");
  // AC-983's attribution gate, hardened on the outage arm: a not-comparable carrier must WITHHOLD the
  // effect (keys absent, ⛔ not null) and keep the suppressed reading in `attribution.raw`.
  const confoundedDoc = buildCarrier(buildOpts(repo, artifact));
  assert.equal(confoundedDoc.effectiveCapacity.attribution.withheld, true);
  assert.ok(confoundedDoc.effectiveCapacity.attribution.reason.startsWith(CAPACITY_ATTRIBUTION_REASON.confounded));
  assert.equal("pointEstimate" in confoundedDoc.bootstrap, false, "the withheld effect must be OMITTED");
  assert.equal(typeof confoundedDoc.effectiveCapacity.attribution.raw.pointEstimate, "number",
    "…and the measurement it replaced must survive in attribution.raw");
});

test("(c5) the other arm in the production WAIT band flips the verdict on the PSI axis alone", (t) => {
  // 70 % is above cap-from-gate's WAIT_THRESHOLD (60) and below EXTREME (85) ⇒ band WAIT.
  const { repo, artifact } = buildCapacityFixture(t, { candidatePsi: 70 });
  const cap = capacityOf(repo, artifact);
  assert.equal(cap.evaluated, true, `got ${cap.reason}: ${cap.detail}`);
  assert.equal(cap.arms.baseline.cpuPsiBand, "GO");
  assert.equal(cap.arms.candidate.cpuPsiBand, "WAIT");
  assert.equal(cap.axes.psiBandParity, false);
  assert.equal(cap.axes.slotParity, true, "slot supply is identical in this fixture — only PSI differs");
  assert.equal(cap.verdict, "not-comparable", "a band difference means dispatch policy treated the arms differently");
});

test("(c6) no PSI series: named reason, cpuPsiAvg10 null (⛔ a 0 % mean is a lie)", (t) => {
  const { repo, artifact } = buildCapacityFixture(t, { writePsi: false });
  const cap = capacityOf(repo, artifact);
  assert.equal(cap.evaluated, false);
  assert.equal(cap.reason, CAPACITY_REASON.psiSeriesMissing);
  assert.equal(cap.arms.baseline.cpuPsiAvg10, null);
  assert.equal(cap.arms.candidate.cpuPsiAvg10, null);
  assert.equal(cap.arms.baseline.slotHours, 5 * BASELINE_WINDOW.hours, "the slot reading still stands on its own carrier");
});

test("(c7) too few PSI readings ⇒ capacity-psi-samples-insufficient (a point is not a mean)", (t) => {
  // 10 minutes at 30 s ⇒ 20 readings, below the 60-reading floor, in BOTH arms.
  const { repo, artifact } = buildCapacityFixture(t, { psiStepMs: 30_000 });
  // Overwrite with a short series so the arm means would be computed from < MIN_PSI_SAMPLES points.
  writePsiCarrier(repo, { fromMs: BASELINE_START_MS, toMs: BASELINE_START_MS + 10 * 60 * 1000, cpuStall: 30, name: "base" });
  writePsiCarrier(repo, { fromMs: BASELINE_END_MS, toMs: BASELINE_END_MS + 10 * 60 * 1000, cpuStall: 35, name: "cand" });
  const cap = capacityOf(repo, artifact);
  assert.equal(cap.evaluated, false);
  assert.equal(cap.reason, CAPACITY_REASON.psiSamplesInsufficient);
  assert.ok(cap.arms.baseline.psiSamples < MIN_PSI_SAMPLES, `psiSamples=${cap.arms.baseline.psiSamples}`);
});

test("(c8) a carrier that starts too late cannot witness the arm ⇒ named reason (⛔ not zero capacity)", (t) => {
  // 60 of the frozen window's 72 hours are missing ⇒ coverage ~17 % < the 50 % floor.
  const { repo, artifact } = buildCapacityFixture(t, { roundStartMs: BASELINE_END_MS - 12 * 60 * 60 * 1000 });
  const cap = capacityOf(repo, artifact);
  assert.equal(cap.evaluated, false);
  assert.equal(cap.reason, CAPACITY_REASON.roundCarrierNotCovering);
  assert.ok(cap.arms.baseline.coverageRatio < MIN_CAPACITY_COVERAGE_RATIO);
});

test("(c9) a late start INSIDE the floor is a measurement gap, ⛔ never a capacity loss", (t) => {
  // 6 h of the 72 h window the carrier does not reach: coverage ~92 % ⇒ still evaluated...
  const lateStart = BASELINE_START_MS + 6 * 60 * 60 * 1000;
  const { repo, artifact } = buildCapacityFixture(t, { roundStartMs: lateStart });
  const cap = capacityOf(repo, artifact);
  assert.equal(cap.evaluated, true, `got ${cap.reason}: ${cap.detail}`);
  const base = cap.arms.baseline;
  assert.ok(Math.abs(base.uncoveredHours - 6) < 1e-6, `uncoveredHours must be declared; got ${base.uncoveredHours}`);
  assert.equal(base.downtimeHours, 0, "time the carrier never reached is NOT driver downtime");
  // ...and because capacityPerHour divides by the COVERED hours, the late start does not read as a
  // starved arm: the ratio stays at parity and the verdict stays comparable.
  assert.ok(Math.abs(base.capacityPerHour - 5) < 1e-9, `capacityPerHour must stay at the pool width; got ${base.capacityPerHour}`);
  assert.equal(cap.axes.slotParity, true);
  assert.equal(cap.verdict, "comparable");
});

test("(c10) the real workspace emits the block from its own carriers (not a fixture-only reading)", (t) => {
  // 硬规则 4 推论三: a criterion satisfied only by injected data proves "can produce", not "produced".
  // This reads THIS workspace's live `.quay/` carriers. They are gitignored runtime state, so a clean
  // task worktree has none — the arm is then NOT-EVALUATED, which is the correct 3b answer and is
  // asserted as such rather than skipped (a skip would hide a production-shaped regression).
  const cap = buildCarrier({ root: REPO_ROOT, carriersRoot: REPO_ROOT, nowMs: Date.now() }).effectiveCapacity;
  const carrierPresent = fs.existsSync(path.join(REPO_ROOT, ".quay", "outer-round.jsonl"));
  if (!carrierPresent) {
    assert.equal(cap.evaluated, false);
    assert.equal(cap.reason, CAPACITY_REASON.roundCarrierMissing);
    return;
  }
  // Carrier present: the block must be a real reading (the union window is the frozen baseline plus the
  // candidate window, which any live workspace covers at least partly).
  assert.equal(typeof cap.evaluated, "boolean");
  if (cap.evaluated) {
    for (const armName of ["baseline", "candidate"]) {
      assert.ok(Number.isFinite(cap.arms[armName].slotHours), `arms.${armName}.slotHours must be finite`);
      assert.ok(Number.isFinite(cap.arms[armName].cpuPsiAvg10), `arms.${armName}.cpuPsiAvg10 must be finite`);
    }
    assert.ok(CAPACITY_VERDICTS.includes(cap.verdict), `verdict must be one of the two, got ${JSON.stringify(cap.verdict)}`);
  } else {
    assert.ok(Object.values(CAPACITY_REASON).includes(cap.reason), `a refusal must carry a NAMED token; got ${cap.reason}`);
  }
});

test("(c11) carriersRoot: the capacity reading follows an EXPLICIT workspace, not the build root", (t) => {
  // A task worktree has no `.quay/*.jsonl`, so a build from it must be able to name the workspace that
  // DOES own the loop — otherwise the capacity block is structurally unreadable in every worktree.
  const live = buildCapacityFixture(t);
  const empty = buildHealthyFixture(t); // the same git fixture WITHOUT any capacity carrier
  const artifact = writeArtifact(t);
  const opts = { ...buildOpts(empty, artifact), carriersRoot: live.repo };
  const cap = buildCarrier(opts).effectiveCapacity;
  assert.equal(cap.evaluated, true, `carriersRoot must be honoured; got ${cap.reason}: ${cap.detail}`);
  assert.equal(buildCarrier(buildOpts(empty, artifact)).effectiveCapacity.reason, CAPACITY_REASON.roundCarrierMissing,
    "without carriersRoot the same fixture has no capacity carrier — the arm is a real control");
});

test("(c12) the CLI summary reports the verdict when capacity IS evaluated (the other half of the ternary)", (t) => {
  // The write-guard arms run `main` on fixtures with NO capacity carrier, so the summary's
  // `capacity=...` TRUE branch was never evaluated there — a defect in that branch survives every one
  // of them. This arm runs the documented command against a fixture that HAS the carriers.
  const { repo, artifact } = buildCapacityFixture(t);
  const out = path.join(mkOutDir(t), "throughput-ab.json");
  const res = runMain(mainArgs(out, repo, artifact));
  assert.equal(res.code, 0, `the CLI must succeed on a capacity-evaluated fixture; stderr=${res.stderr}`);
  assert.match(res.stdout, /capacity=comparable \(slotHoursRatio=/, `summary must report the verdict; got ${res.stdout}`);
  const written = JSON.parse(fs.readFileSync(out, "utf8"));
  assert.equal(written.effectiveCapacity.evaluated, true);
  assert.equal(written.effectiveCapacity.verdict, "comparable");
});

test("(c13) a rotated archive segment is read WITH the live tail (retention ⛔ never reads as uncovered)", (t) => {
  // Retention bounds the carrier by moving a whole-line prefix into
  // `.quay/archive/outer-round.jsonl/*.jsonl.gz`. A reader that opens only the LIVE path then sees no
  // round before the split, so the older arm is refused as "carrier does not cover the window"
  // (measured 2026-12-15: baseline coverage 31.8% ⇒ AC-983 stuck at not-evaluated for 16 rounds) —
  // a ROTATION ARTIFACT reported as a measurement gap. The segment is the same rounds as a MOVE, so
  // reading live ∪ archive is one history: no round may be counted twice.
  const { repo, artifact } = buildCapacityFixture(t, { writeRounds: false });
  const split = rotateRoundCarrier(repo, { fromMs: BASELINE_START_MS, splitAtMs: BASELINE_END_MS, toMs: NOW_MS });

  // ── negative control (硬规则 2: the predicate must reject a known-FALSE sample) ──
  // The SAME live tail with the archive absent cannot witness the baseline window, so the green below
  // can only come from the archive being read — never from a fixture that was already covered.
  const liveOnly = buildCapacityFixture(t, { writeRounds: false });
  writeRoundCarrier(liveOnly.repo, { fromMs: BASELINE_END_MS, toMs: NOW_MS });
  const refused = capacityOf(liveOnly.repo, liveOnly.artifact);
  assert.equal(refused.evaluated, false, "premise: the live tail alone must NOT be evaluated");
  assert.equal(refused.reason, CAPACITY_REASON.roundCarrierNotCovering);
  assert.equal(refused.arms.baseline.coverageRatio, 0, "the live tail reaches none of the baseline window");

  // ── the archive is read ──
  const cap = capacityOf(repo, artifact);
  assert.equal(cap.evaluated, true, `the archive segment must be read: ${cap.reason}: ${cap.detail}`);
  assert.equal(cap.arms.baseline.coverageRatio, 1, "the baseline arm is fully witnessed by live ∪ archive");
  assert.ok(cap.arms.candidate.coverageRatio >= MIN_CAPACITY_COVERAGE_RATIO,
    `the live tail still covers the candidate arm; got ${cap.arms.candidate.coverageRatio}`);
  // The archive arm is DISCLOSED, not silently used (a reader of the carrier can tell 0 segments read
  // from 1 — the "was retention consulted?" question is answerable from the artifact alone).
  assert.equal(cap.method.roundCarrierRecords.archiveSegments, 1);
  // One history, ⛔ not two: every round in the segment and the tail lands in the union window once.
  assert.equal(cap.method.roundCarrierRecords.total, split.archived + split.live);
  assert.equal(cap.method.roundCarrierRecords.inUnionWindow, split.archived + split.live,
    "no round may be double-counted or dropped when the archive is joined to the live tail");
  assert.ok(Math.abs(cap.arms.baseline.capacityPerHour - 5) < 1e-9,
    `a fully covered arm reads the pool width; got ${cap.arms.baseline.capacityPerHour}`);

  // ── a FULLY rotated carrier: the live path is GONE, the whole history is in one archive segment ──
  // Retention can leave an absent live path. That is still a readable carrier — the third state stays
  // `carrier-missing` only when there is neither a live path NOR a segment, so "rotated away" never
  // collapses back into "missing" (the 3b trap in its other direction).
  const fullyRotated = buildCapacityFixture(t, { writeRounds: false });
  const all = rotateRoundCarrier(fullyRotated.repo, { fromMs: BASELINE_START_MS, splitAtMs: NOW_MS, toMs: NOW_MS });
  fs.rmSync(path.join(fullyRotated.repo, ".quay", "outer-round.jsonl"));
  const archiveOnly = capacityOf(fullyRotated.repo, fullyRotated.artifact);
  assert.equal(archiveOnly.evaluated, true,
    `an archive-only carrier must be readable, ⛔ not carrier-missing: ${archiveOnly.reason}: ${archiveOnly.detail}`);
  assert.equal(archiveOnly.method.roundCarrierRecords.archiveSegments, 1);
  assert.equal(archiveOnly.method.roundCarrierRecords.total, all.archived);
  assert.equal(archiveOnly.method.roundCarrierRecords.inUnionWindow, all.archived);
  assert.equal(archiveOnly.arms.baseline.coverageRatio, 1, "the archive alone witnesses the baseline window");
  assert.ok(archiveOnly.arms.candidate.coverageRatio >= MIN_CAPACITY_COVERAGE_RATIO,
    `…and the candidate window; got ${archiveOnly.arms.candidate.coverageRatio}`);
});

// ── AC-983's ATTRIBUTION gate (gap-meta-capacityconfoundedattribution) ──────────────────────────
//
// `effectiveCapacity.verdict` was published but never READ at a publishing site, so a carrier could
// declare the two arms not capacity-comparable and, in the same breath, publish the difference between
// them as the change's throughput effect (measured 2026-12-16: verdict not-comparable, slotHours ratio
// 1.077, −27.5 % published as complexity.relativeImprovement, AC-983 exit 1). The gate has three
// states and this section pins ONE arm per state, because the two `withheld:false` states share a
// boolean and only the reason token tells them apart (硬规则 3b):
//   comparable            ⇒ effect keys PUBLISHED, withheld:false, reason null
//   not-comparable        ⇒ effect keys ABSENT (⛔ not null), withheld:true, named reason, raw retained
//   evaluated:false       ⇒ effect keys PUBLISHED, withheld:false, reason names capacity-not-evaluated
// Each arm asserts the JSON-ROUND-TRIPPED carrier: a key that survives only as `null` would pass an
// in-memory `typeof` check and still be a published claim, which is exactly AC-974's exit-3 trigger.

/** The carrier as a reader of `.quay/throughput-ab.json` sees it — after a real serialization round. */
const roundTrip = (doc) => JSON.parse(JSON.stringify(doc));

test("capacity attribution withheld when the arms are not comparable", (t) => {
  // The SAME outage fixture (c4) drives this arm: 60 minutes without a round starves the candidate
  // arm's capacity while its throughput sample stays readable — the real shape of the 2026-12-16 red.
  const outage = { startMs: BASELINE_END_MS, endMs: BASELINE_END_MS + 60 * 60 * 1000 };
  const { repo, artifact } = buildCapacityFixture(t, { outage });
  // A readable AC set, so the goal-level conclusion is DERIVED (an unreadable `goals/` refuses earlier
  // and would make the assertions about `verdict`/`reason` below vacuous).
  writeGoalAcs(repo, [["AC-981", {}], ["AC-968", {}]]);
  const doc = roundTrip(buildCarrier(buildOpts(repo, artifact)));

  // ── the PREMISE: this carrier really is confounded (a gate asserted on a comparable arm would be
  //    vacuous, so the arm refuses to continue if the fixture drifted out of the not-comparable state).
  assert.equal(doc.effectiveCapacity.evaluated, true, `premise: ${doc.effectiveCapacity.reason}`);
  assert.equal(doc.effectiveCapacity.verdict, "not-comparable");
  assert.equal(doc.effectiveCapacity.axes.slotParity, false, "premise: the slot axis left its band");

  // ── the gate's declaration is PUBLISHED (an absent `attribution` is indistinguishable from a
  //    carrier written before this gate existed — the state that must not read as "handled").
  const attribution = doc.effectiveCapacity.attribution;
  assert.ok(attribution && typeof attribution === "object", "effectiveCapacity.attribution must be published");
  assert.equal(attribution.withheld, true);
  assert.ok(
    typeof attribution.reason === "string" && attribution.reason.startsWith(CAPACITY_ATTRIBUTION_REASON.confounded),
    `the reason must NAME the confound; got ${JSON.stringify(attribution.reason)}`,
  );
  // The measurement is NOT lost — it moves out of the claim surface into the raw record.
  assert.equal(typeof attribution.raw.pointEstimate, "number");
  assert.equal(attribution.raw.pointEstimate, doc.goalOutcome.inputs.pointEstimate,
    "attribution.raw must carry the SAME reading the goal-level inputs recorded");
  assert.equal(typeof attribution.raw.relativeImprovement, "number");

  // ── the three effect keys are ABSENT after a real JSON round-trip (⛔ not null: AC-974 skips an
  //    absent claim and reads a null one as not-evaluated, which would red AC-982's no-exit-3 rule).
  assert.equal("pointEstimate" in doc.bootstrap, false,
    "bootstrap.pointEstimate must be OMITTED, not null: " + JSON.stringify(doc.bootstrap.pointEstimate));
  assert.equal("pointEstimate" in doc.complexity, false, "complexity.pointEstimate must be OMITTED");
  assert.equal("relativeImprovement" in doc.complexity, false, "complexity.relativeImprovement must be OMITTED");
  // …while the readings the OTHER criteria depend on keep their published form.
  assert.equal(typeof doc.bootstrap.ciLow, "number", "AC-968/AC-981 read bootstrap.ciLow — it must stay numeric");
  assert.equal(typeof doc.bootstrap.ciHigh, "number");

  // ── the goal-level conclusion does not attribute the withheld effect either: it cannot be
  //    "achieved" (the exit condition is one conjunct short) and its reason names the confound.
  assert.equal(doc.goalOutcome.evaluated, true, `premise: ${doc.goalOutcome.reason}`);
  assert.equal(doc.goalOutcome.capacityConfounded, true);
  assert.notEqual(doc.goalOutcome.verdict, "achieved",
    "a carrier that withheld the effect must never record the goal as achieved");
  assert.equal(doc.goalOutcome.verdict, "continue",
    "a confounded A/B is inconclusive — the conclusion says so instead of reading the withheld effect");
  assert.equal(doc.goalOutcome.inputs.capacityConfounded, true,
    "the gate is published on the goal-level INPUTS too, so the derivation can be re-checked");
  assert.match(doc.goalOutcome.reason, /not capacity-comparable/);
});

test("capacity attribution published when the arms are comparable", (t) => {
  // The (c1) fixture: a continuous round carrier over both arms, both PSI means in the GO band.
  const { repo, artifact } = buildCapacityFixture(t);
  const doc = roundTrip(buildCarrier(buildOpts(repo, artifact)));

  assert.equal(doc.effectiveCapacity.evaluated, true, `premise: ${doc.effectiveCapacity.reason}`);
  assert.equal(doc.effectiveCapacity.verdict, "comparable", "premise: the fixture's arms are comparable");

  const attribution = doc.effectiveCapacity.attribution;
  assert.ok(attribution && typeof attribution === "object");
  assert.equal(attribution.withheld, false, "a comparable arm publishes its effect — the gate must not over-fire");
  assert.equal(attribution.reason, null, "there is nothing to explain when the effect IS published");
  assert.equal(attribution.raw, null, "nothing was suppressed, so there is no raw record to carry");

  // Both effect readings are finite numbers — the anti-short-circuit half of the pair (a gate that
  // simply deleted the keys everywhere would pass the arm above and fail here).
  assert.equal(typeof doc.bootstrap.pointEstimate, "number");
  assert.ok(Number.isFinite(doc.bootstrap.pointEstimate));
  assert.equal(typeof doc.complexity.pointEstimate, "number");
  assert.ok(Number.isFinite(doc.complexity.pointEstimate));
  assert.equal(typeof doc.complexity.relativeImprovement, "number");
  assert.ok(Number.isFinite(doc.complexity.relativeImprovement));
  assert.equal(doc.complexity.pointEstimate, doc.bootstrap.pointEstimate,
    "the two effect keys are the same reading — publishing one and withholding the other is incoherent");
  assert.equal(doc.goalOutcome.capacityConfounded, false);
});

test("capacity attribution published when the capacity was never evaluated (⛔ not forged as withheld)", (t) => {
  // No round carrier ⇒ effectiveCapacity.evaluated:false. The gate must PUBLISH the effect and name the
  // missing capacity: suppressing it here would turn "the capacity could not be read" into the
  // appearance of a handled confound — the 3b mirror half, and a way to fake AC-983 by deletion.
  const { repo, artifact } = buildCapacityFixture(t, { writeRounds: false });
  const doc = roundTrip(buildCarrier(buildOpts(repo, artifact)));

  assert.equal(doc.effectiveCapacity.evaluated, false, "premise: the capacity reading is refused");
  assert.equal(doc.effectiveCapacity.reason, CAPACITY_REASON.roundCarrierMissing);

  const attribution = doc.effectiveCapacity.attribution;
  assert.ok(attribution && typeof attribution === "object");
  assert.equal(attribution.withheld, false, "an unreadable capacity is NOT a licence to withhold the effect");
  assert.ok(
    typeof attribution.reason === "string" && attribution.reason.startsWith(CAPACITY_ATTRIBUTION_REASON.notEvaluated),
    `the reason must name capacity-not-evaluated; got ${JSON.stringify(attribution.reason)}`,
  );
  assert.equal(attribution.raw, null);
  assert.equal(typeof doc.bootstrap.pointEstimate, "number");
  assert.equal(typeof doc.complexity.relativeImprovement, "number");
  assert.equal(doc.goalOutcome.capacityConfounded, false);
});
