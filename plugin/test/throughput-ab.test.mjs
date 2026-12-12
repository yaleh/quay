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
import { execFileSync } from "node:child_process";
import {
  buildCarrier,
  bootstrapRateDifference,
  buildCandidateComplexity,
  frontmatterOf,
  readObjectsAt,
  readArmWindow,
  GOAL_AC_RE,
  BASELINE_WINDOW,
  BASELINE_ARTIFACT_REL,
  MIN_CANDIDATE_LANDED,
  REASON,
} from "../scripts/throughput-ab.ts";
import { readGitExtract } from "../scripts/execution-throughput-profile.ts";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const NOW_MS = Date.parse("2026-12-11T00:30:00Z");
const ANCHOR_ISO = "2026-12-07T02:06:01Z";
const BASELINE_START_MS = Date.parse(BASELINE_WINDOW.startIso);
const BASELINE_END_MS = Date.parse(BASELINE_WINDOW.endIso);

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

/** Build the healthy fixture: an anchor BEFORE the frozen window, exactly 36 distinct done-flips
 *  INSIDE the frozen window (so the control reproduces 36 / 72h = 0.5), then `extras` more after it
 *  (so the candidate arm clears the 10-sample floor with a rate above the baseline). */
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
  // 36 distinct landings inside the frozen window, spread 2h apart from 2026-12-08T00:00Z.
  for (let i = 0; i < baselineCount; i++) {
    const iso = new Date(Date.parse("2026-12-08T00:00:00Z") + i * 2 * 60 * 60 * 1000).toISOString();
    commitFile(repo, `tasks/fixture-base-${i}.md`, taskFile(`fixture-base-${i}`), {
      date: iso,
      subject: DONE_SUBJECT(`fixture-base-${i}`),
    });
  }
  for (let i = 0; i < extras; i++) {
    const iso = new Date(Date.parse("2026-12-10T23:05:00Z") + i * 60 * 1000).toISOString();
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
  tasksPerHour = 0.5,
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
  firstTs = "2026-12-07T00:00:00.000Z",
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
  statusEvent("2026-12-09T00:00:00.000Z", "fixture-base-1", "ready", "done"),
  statusEvent("2026-12-09T01:00:00.000Z", "fixture-base-2", "done", "ready", "retreat"),
  statusEvent("2026-12-09T02:00:00.000Z", "fixture-base-3", "done", "ready", "retreat"),
  statusEvent("2026-12-09T03:00:00.000Z", "fixture-base-4", "ready", "needs-human", "escalate"),
];
const DEFAULT_CANDIDATE_STATUS = [
  statusEvent("2026-12-11T00:10:00.000Z", "fixture-extra-1", "ready", "done"),
  statusEvent("2026-12-11T00:11:00.000Z", "fixture-extra-2", "done", "ready", "retreat"),
  statusEvent("2026-12-11T00:12:00.000Z", "fixture-extra-3", "ready", "needs-human", "escalate"),
];

function buildGuardrailFixture(t, opts = {}) {
  const repo = buildHealthyFixture(t);
  const workerOutcome = opts.workerOutcome ?? [
    ...workerOutcomeRecords(baselineLandedIds(), BASELINE_ROUND_COUNTS, "2026-12-08T00:00:00.000Z"),
    // 1s apart: all 40 candidate rounds must sit inside [baseline end, NOW_MS) = a 90-minute window.
    ...workerOutcomeRecords(candidateLandedIds(), CANDIDATE_ROUND_COUNTS(), "2026-12-11T00:00:00.000Z", 1_000),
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

// ── (d) candidate sample below the floor ────────────────────────────────────────────────────────

test("(d) candidate n<10 ⇒ evaluated:false + candidate-sample-too-small with the REAL count", (t) => {
  const repo = buildHealthyFixture(t, { baselineCount: 6, extras: 2 }); // candidate = 2 (post-baseline)
  const artifact = writeArtifact(t, { acceptedTasks: 6, tasksPerHour: 6 / 72 });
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
  const repo = buildHealthyFixture(t); // anchor 2026-12-07T02:06Z < baseline end 2026-12-10T23:00Z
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
  const doc = buildCarrier(buildOpts(repo, artifact, { nowMs: Date.parse("2026-12-10T00:00:00Z") }));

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
  const doc = buildCarrier(buildOpts(repo, writeArtifact(t, { acceptedTasks: 10, tasksPerHour: 10 / 72 })));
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

// ── AC-973 guardrails: measured vs unmeasurable are DIFFERENT shapes ───────────────────────────
//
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
    .map((id, i) => statusEvent(`2026-12-11T00:2${i}:00.000Z`, id, "ready", "needs-human", "escalate"));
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
  const { repo, artifact } = buildGuardrailFixture(t, {
    firstTs: "2026-12-11T00:00:00.000Z",
    workerOutcome: workerOutcomeRecords(candidateLandedIds(), CANDIDATE_ROUND_COUNTS(), "2026-12-11T00:00:00.000Z", 1_000),
    baselineStatus: [],
  });
  const g = buildCarrier(buildOpts(repo, artifact)).guardrails;

  assert.equal(g.evaluated, false);
  assert.equal(g.reason, REASON.guardrailCarrierNotCoveringWindow, `got ${g.reason}: ${g.detail}`);
  assert.equal(g.carriers.workerOutcome.fileFirstTs, "2026-12-11T00:00:00.000Z");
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


// ── the frozen contract the real artifact must keep ────────────────────────────────────────────

test("the real frozen artifact still declares the 36 / 72h = 0.5 quay baseline", () => {
  const p = path.join(REPO_ROOT, BASELINE_ARTIFACT_REL);
  const doc = JSON.parse(fs.readFileSync(p, "utf8"));
  assert.equal(Date.parse(doc.window.start), BASELINE_START_MS);
  assert.equal(Date.parse(doc.window.end), BASELINE_END_MS);
  assert.equal(Date.parse(BASELINE_WINDOW.startIso), BASELINE_START_MS);
  assert.equal(Date.parse(BASELINE_WINDOW.endIso), BASELINE_END_MS);
  assert.equal(BASELINE_WINDOW.hours, 72);
  const quay = doc.projects.find((x) => x.id === "quay");
  assert.equal(quay.landed.acceptedTasks, 36);
  assert.equal(quay.landed.tasksPerHour, 0.5);
});
