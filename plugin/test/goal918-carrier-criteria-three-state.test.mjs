// @test-group engine
//
// gap-meta-verdictfromacceptance — GOAL-918's five production-carrier criteria must be THREE-STATE.
//
// THE DEFECT THIS FILE PINS. AC-968 / AC-970 / AC-973 / AC-974 / AC-975 all read
// `.quay/throughput-ab.json`, and when the candidate arm declared itself NOT EVALUATED
// (`candidate.evaluated:false`, `reason:"candidate-sample-too-small"` — 2 landings against a
// 10-sample floor) every one of them still exited 1. Through `verdictFromAcceptance` (exit 1 ⇒
// `fail`) that recorded four achieved ACs as a LIVE REGRESSION and made AC-973 report a "20.43pp
// guardrail drop" computed from two samples. The producer half was fixed in 853d52749; the criterion
// half had no mechanism, so the same recommendation repeated four rounds.
//
// THE CONTRACT (this repo's convention, stated verbatim in `goal-store.ts`): exit 3 = "I cannot
// evaluate this HERE" (`not-evaluated` / cause `declared`), exit 1 = "this is false". A carrier that
// declares the arm unmeasurable can never license a regression claim — so each criterion must:
//   · NOT-EVALUATED (exit 3) when the arm / the prerequisite reading is absent or declared unevaluated;
//   · FAIL (exit 1) when the carrier IS evaluated and a bound is violated;
//   · PASS (exit 0) when it is evaluated and inside every bound.
//
// FALSIFIABILITY (硬规则 3b/4c). The three carrier arms are fixtures on disk run through each goal
// record's REAL `criterion` text (read from `goals/`, not a copy), and the mutation control at the
// bottom reverts `process.exit(3)` → `process.exit(1)` — the pre-fix implementation — and requires
// the not-evaluated assertion to go RED. A criterion that always exits 3 (or a test that only
// asserted "not 1") would pass the first arm and fail the control.

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { parseFrontmatter } from "../../packages/quay/src/core/frontmatter-store-base.ts";
import { verdictFromAcceptance } from "../../packages/quay/src/gate/shared/acceptance-runner.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const GOALS_DIR = path.join(REPO_ROOT, "goals");

/** The five criteria this task repairs — the GOAL-918 criteria that read the throughput A/B carrier. */
const CRITERIA_IDS = ["AC-968", "AC-970", "AC-973", "AC-974", "AC-975"];

// ── the real criterion text, by position ────────────────────────────────────────────────────────
//
// ⛔ Read from the goal RECORD, not a copy: a fixture criterion would prove the test can run a
// command, not that the shipped corpus carries the three-state fix (硬规则 4 推论三).

/** @param {string} id */
function criterionOf(id) {
  const file = fs
    .readdirSync(GOALS_DIR)
    .find((f) => f.startsWith(`${id}-`) && f.endsWith(".md"));
  assert.ok(file, `no goal record for ${id} under ${GOALS_DIR}`);
  const { frontmatter } = parseFrontmatter(fs.readFileSync(path.join(GOALS_DIR, file), "utf8"));
  assert.equal(typeof frontmatter.criterion, "string", `${id} must carry a criterion command`);
  return /** @type {string} */ (frontmatter.criterion);
}

/** Run a criterion command in a cwd (a fixture workspace root). Returns the real exit code. */
function runCriterion(command, cwd) {
  const r = spawnSync(command, { cwd, shell: true, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

// ── carrier fixtures ────────────────────────────────────────────────────────────────────────────
//
// Three carriers over the SAME shape the producer (plugin/scripts/throughput-ab.ts) writes. The
// not-evaluated arm mirrors the live reading named in this task's Finding (candidate 2 landings,
// evaluated:false); the violation arm is fully evaluated and every bound is breached; the satisfied
// arm is fully evaluated and inside every bound (the positive control — a criterion that always
// exited 3, or always 1, reds here).

const BOUNDARIES = {
  changedLines: ["0-50", "51-200", ">200"],
  touches: ["1-3", "4-8", ">8"],
  testTier: ["none", "unit", "e2e"],
};
const AXES = ["changedLines", "touches", "testTier"];

/** `d.complexity.<arm>.buckets` — one row per declared bucket, in the carrier's own order. */
function bucketRows(ns) {
  const out = [];
  let i = 0;
  for (const axis of AXES) for (const bucket of BOUNDARIES[axis]) out.push({ axis, bucket, n: ns[i++] });
  return out;
}

/** `d.complexity.matched.coverage` — bucketed n sum per axis, per arm (must reconcile). */
function coverage(baselineBucketed, candidateBucketed) {
  const c = {};
  for (const axis of AXES) {
    c[axis] = {
      baseline: { bucketed: baselineBucketed, unbucketed: 0 },
      candidate: { bucketed: candidateBucketed, unbucketed: 0 },
    };
  }
  return c;
}

const NOT_EVALUATED = {
  evaluated: false,
  reason: "candidate-sample-too-small",
  baseline: {
    evaluated: true,
    acceptedLandedTasksPerHour: 0.5,
    windowStart: "2026-12-09T17:00:00.000Z",
    windowEnd: "2026-12-12T17:00:00.000Z",
    windowHours: 72,
    landedTasks: 36,
  },
  candidate: {
    evaluated: false,
    reason: "candidate-sample-too-small",
    acceptedLandedTasksPerHour: 2.533033,
    windowStart: "2026-12-12T17:00:00.000Z",
    windowEnd: "2026-12-12T17:47:22.442Z",
    windowHours: 0.7895672,
    landedTasks: 2,
  },
  bootstrap: { evaluated: false, reason: "bootstrap-not-evaluable", ciLow: null, ciHigh: null, pointEstimate: null },
  guardrails: {
    evaluated: true,
    satisfied: false,
    window: { start: "2026-12-12T17:00:00.000Z", end: "2026-12-12T17:47:22.442Z" },
    firstLandingRate: { baseline: 0.704348, candidate: 0.5 },
    workerRoundsPerTask: { baselineP50: 1, candidateP50: 1, baselineP95: 3, candidateP95: 2 },
    regressionPerLandedTask: { baseline: 0.086207, candidate: 0.5 },
    humanInterventionPerLandedTask: { baseline: 0.060345, candidate: 0 },
  },
  method: { complexity: { floor: 5, boundaries: BOUNDARIES } },
  complexity: {
    matched: { evaluated: true, coverage: coverage(36, 2), ratioByAxis: { changedLines: null, touches: null, testTier: null } },
    baseline: { buckets: bucketRows(Array(9).fill(12)) },
    candidate: { buckets: bucketRows([0, 0, 2, 1, 1, 0, 0, 2, 0]) },
  },
};

const VIOLATION = {
  evaluated: true,
  baseline: {
    evaluated: true,
    acceptedLandedTasksPerHour: 1,
    windowStart: "2026-01-01T00:00:00.000Z",
    windowEnd: "2026-01-02T00:00:00.000Z",
    windowHours: 24,
    landedTasks: 24,
  },
  candidate: {
    evaluated: true,
    acceptedLandedTasksPerHour: 0.5,
    // Overlaps the baseline window (AC-970), lands 18 tasks (>= 10 floor), and every stratum rate is
    // 0.75× the baseline's (AC-975) — a carrier that IS evaluated and violates every bound.
    windowStart: "2026-01-01T12:00:00.000Z",
    windowEnd: "2026-01-02T12:00:00.000Z",
    windowHours: 24,
    landedTasks: 18,
  },
  bootstrap: { evaluated: true, ciLow: -0.1, ciHigh: 0.1, pointEstimate: -0.5 },
  guardrails: {
    evaluated: true,
    satisfied: false,
    window: { start: "2026-01-01T12:00:00.000Z", end: "2026-01-02T12:00:00.000Z" },
    firstLandingRate: { baseline: 0.7, candidate: 0.5 },
    workerRoundsPerTask: { baselineP50: 1, candidateP50: 2, baselineP95: 2, candidateP95: 3 },
    regressionPerLandedTask: { baseline: 0.05, candidate: 0.2 },
    humanInterventionPerLandedTask: { baseline: 0.05, candidate: 0.2 },
  },
  method: { complexity: { floor: 5, boundaries: BOUNDARIES } },
  complexity: {
    matched: { evaluated: true, coverage: coverage(24, 18), ratioByAxis: { changedLines: null, touches: null, testTier: null } },
    baseline: { buckets: bucketRows(Array(9).fill(8)) },
    candidate: { buckets: bucketRows(Array(9).fill(6)) },
  },
};

const SATISFIED = {
  evaluated: true,
  baseline: {
    evaluated: true,
    acceptedLandedTasksPerHour: 1,
    windowStart: "2026-01-01T00:00:00.000Z",
    windowEnd: "2026-01-02T00:00:00.000Z",
    windowHours: 24,
    landedTasks: 24,
  },
  candidate: {
    evaluated: true,
    acceptedLandedTasksPerHour: 1.5,
    windowStart: "2026-01-02T00:00:00.000Z",
    windowEnd: "2026-01-03T00:00:00.000Z",
    windowHours: 24,
    landedTasks: 36,
  },
  bootstrap: { evaluated: true, ciLow: 0.2, ciHigh: 0.9, pointEstimate: 0.5 },
  guardrails: {
    evaluated: true,
    satisfied: true,
    window: { start: "2026-01-02T00:00:00.000Z", end: "2026-01-03T00:00:00.000Z" },
    firstLandingRate: { baseline: 0.6, candidate: 0.65 },
    workerRoundsPerTask: { baselineP50: 1, candidateP50: 1, baselineP95: 2, candidateP95: 2 },
    regressionPerLandedTask: { baseline: 0.05, candidate: 0.05 },
    humanInterventionPerLandedTask: { baseline: 0.05, candidate: 0.05 },
  },
  method: { complexity: { floor: 5, boundaries: BOUNDARIES } },
  complexity: {
    matched: { evaluated: true, coverage: coverage(24, 36), ratioByAxis: { changedLines: null, touches: null, testTier: null } },
    baseline: { buckets: bucketRows(Array(9).fill(8)) },
    candidate: { buckets: bucketRows(Array(9).fill(12)) },
  },
};

/** A private workspace root per carrier (test-isolation contract: never a fixed/shared path).
 *
 *  HERMETICITY (硬规则 4c). The four criteria that carry the producer binding compare
 *  `producerBinding.producerSha` against the blob hash of `<carrier.root>/plugin/scripts/throughput-ab.ts`
 *  (`git hash-object`). The fixture therefore supplies BOTH halves — the producer file AND the recorded
 *  sha — inside its own mkdtemp. ⛔ Never fall back to the ambient repo: a criterion that reaches the
 *  real checkout through `.` is not measurable from a fixture (2026-12-13: the `.` fallback made the
 *  shipped criteria non-hermetic, so every isolated-home suite run read them as NOT-EVALUATED). */
const FIXTURE_PRODUCER_REL = "plugin/scripts/throughput-ab.ts";

function makeCarrierRoot(tag, carrier, { producerSha: overrideSha, omitRoot = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), `quay-g918-three-state-${tag}-`));
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  const producerAbs = path.join(root, FIXTURE_PRODUCER_REL);
  fs.mkdirSync(path.dirname(producerAbs), { recursive: true });
  fs.writeFileSync(producerAbs, `// hermetic fixture producer (${tag})\nexport const producedBy = ${JSON.stringify(tag)};\n`);
  const producerSha = overrideSha ?? execFileSync("git", ["hash-object", producerAbs], { encoding: "utf8" }).trim();
  const binding = { producerPath: FIXTURE_PRODUCER_REL, producerSha };
  // `omitRoot` = the carrier names no tree handle, while a producer DOES sit at the process cwd —
  // the arm that distinguishes "reads the carrier's own root" from "falls back to `.`".
  const carrierOnDisk = omitRoot ? { ...carrier, producerBinding: binding } : { ...carrier, root, producerBinding: binding };
  fs.writeFileSync(path.join(root, ".quay", "throughput-ab.json"), JSON.stringify(carrierOnDisk, null, 2));
  return root;
}

const ROOTS = {
  notEvaluated: makeCarrierRoot("not-evaluated", NOT_EVALUATED),
  violation: makeCarrierRoot("violation", VIOLATION),
  satisfied: makeCarrierRoot("satisfied", SATISFIED),
  // A carrier whose recorded producer is not the one on disk (AC: stale carrier ⇒ never a verdict).
  staleProducer: makeCarrierRoot("stale-producer", SATISFIED, { producerSha: "0".repeat(40) }),
  // A carrying root that declares no tree handle, with a producer sitting at the process cwd.
  noRootHint: makeCarrierRoot("no-root-hint", SATISFIED, { omitRoot: true }),
};

/** The criteria that actually carry the producer guard (AC-970's criterion is pure — no binding). */
const BINDING_CRITERIA_IDS = CRITERIA_IDS.filter((id) => criterionOf(id).includes("producerBinding"));

after(() => {
  for (const root of Object.values(ROOTS)) fs.rmSync(root, { recursive: true, force: true });
});

// ── the three-state contract, one block per criterion ───────────────────────────────────────────

for (const id of CRITERIA_IDS) {
  test(`${id}: a carrier that declares the candidate arm not-evaluated exits 3 (declared), never 1 (fail)`, () => {
    const { code, stderr } = runCriterion(criterionOf(id), ROOTS.notEvaluated);
    assert.equal(code, 3, `${id} must report NOT-EVALUATED (exit 3) on an unevaluated arm; got ${code}: ${stderr.trim()}`);
    assert.ok(stderr.trim().length > 0, `${id} must write its not-evaluated cause to stderr (attributability)`);
    // The exit code is only half the contract — the ONE mapping must turn 3 into `not-evaluated` with
    // cause `declared`, so an achieved AC is never published as a live regression.
    const v = verdictFromAcceptance({ ok: false, code, signal: null, timedOut: false, reason: stderr.trim() });
    assert.equal(v.verdict, "not-evaluated", `${id}: exit 3 must map to not-evaluated`);
    assert.equal(v.cause, "declared", `${id}: exit 3 must map to cause "declared"`);
  });

  test(`${id}: the SAME criterion on an evaluated carrier that violates its bound still exits 1 (fail)`, () => {
    const { code, stderr } = runCriterion(criterionOf(id), ROOTS.violation);
    assert.equal(code, 1, `${id} must still FAIL (exit 1) on a genuine, measurable violation; got ${code}: ${stderr.trim()}`);
    const v = verdictFromAcceptance({ ok: false, code, signal: null, timedOut: false, reason: stderr.trim() });
    assert.equal(v.verdict, "fail", `${id}: exit 1 must map to fail (the three-state fix must not weaken the bound)`);
  });

  test(`${id}: positive control — an evaluated carrier inside every bound exits 0`, () => {
    const { code, stdout, stderr } = runCriterion(criterionOf(id), ROOTS.satisfied);
    assert.equal(code, 0, `${id} must PASS (exit 0) on a satisfied carrier; got ${code}: ${stderr.trim()}`);
    assert.ok(stdout.trim().length > 0, `${id} must print its reading on success`);
  });
}

// ── the producer binding: two arms that only the hermetic form can take ─────────────────────────
//
// Both arms below are RED for the pre-fix criterion (which fell back to `.`): the fixture's cwd DOES
// carry a producer file, so a criterion that reaches the ambient tree would accept it and return a
// verdict instead of 3. They are the falsifiability half of the hermeticity fix — without them a
// re-introduced `.` fallback would land green (硬规则 4c: the reading must survive every middle layer).

test("producer binding: a carrier whose recorded producer is not the one on disk exits 3 (never 0/1)", () => {
  assert.ok(BINDING_CRITERIA_IDS.length > 0, "no criterion carries the producer binding — the guard silently disappeared");
  for (const id of BINDING_CRITERIA_IDS) {
    const { code, stderr } = runCriterion(criterionOf(id), ROOTS.staleProducer);
    assert.equal(code, 3, `${id} must report NOT-EVALUATED when the producer changed; got ${code}: ${stderr.trim()}`);
  }
});

test("hermeticity: a carrier naming no tree handle is NOT-EVALUATED, never judged through the process cwd", () => {
  assert.ok(BINDING_CRITERIA_IDS.length > 0, "no criterion carries the producer binding — the guard silently disappeared");
  for (const id of BINDING_CRITERIA_IDS) {
    const { code, stderr } = runCriterion(criterionOf(id), ROOTS.noRootHint);
    assert.equal(
      code,
      3,
      `${id} must not read the ambient tree through '.' — a carrier without its own root has no producer to bind to; got ${code}: ${stderr.trim()}`,
    );
  }
});

// ── falsifiability (硬规则 3b): the three-state assertion itself must take false ────────────────
//
// The pre-fix implementation exited 1 on a declared not-evaluated carrier. Restore exactly that
// (`process.exit(3)` → `process.exit(1)`) and require the not-evaluated assertion above to go RED —
// otherwise the test would be a permanently-green echo of the corpus.

test("mutation control: reverting exit(3) → exit(1) reds the not-evaluated arm for all five criteria", () => {
  for (const id of CRITERIA_IDS) {
    const shipped = criterionOf(id);
    const mutated = shipped.replaceAll("process.exit(3)", "process.exit(1)");
    assert.notEqual(mutated, shipped, `${id}: the mutation did not apply — the criterion no longer exits 3 anywhere`);
    const { code } = runCriterion(mutated, ROOTS.notEvaluated);
    assert.equal(
      code,
      1,
      `${id}: the pre-fix implementation (exit 1 on a declared not-evaluated carrier) must be caught by the three-state assertion — if this stays 3 the criterion is not reading the carrier's evaluation state`,
    );
  }
});
