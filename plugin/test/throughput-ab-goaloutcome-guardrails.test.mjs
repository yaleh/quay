// @test-group engine
//
// gap-meta-guardrailviolations — AC-986's producer half: the goal-level conclusion must carry the
// carrier's OWN guardrail verdicts.
//
// THE DEFECT THIS FILE PINS. AC-986 reads `goalOutcome.guardrailViolations` and requires it to equal
// the sorted `guardrails.verdicts` arms reading `fail`. The producer
// (plugin/scripts/throughput-ab.ts) never wrote the field: the four breaches lived only in
// `goalOutcome.inputs.guardrailBreaches`, so a reader of the goal-level conclusion saw a reason that
// quoted only the bootstrap CI and could not tell that quality had collapsed. Measured on the
// production carrier 2026-12-15T07:55Z: `firstLandingRate`, `workerRoundsPerTaskP95`,
// `regressionPerLandedTask`, `humanInterventionPerLandedTask` all `fail`, `goalOutcome` naming none.
//
// THE CONTRACT, exercised on BOTH arms (the task's AC):
//   (a) at least one `fail` arm  ⇒ `goalOutcome.guardrailViolations` equals that sorted set AND the
//       verdict is NOT `achieved` (the exit condition already refuses it — this file proves the
//       refusal is VISIBLE on the conclusion, not only in `inputs`);
//   (b) no `fail` arm            ⇒ the array is `[]` and does NOT constrain the verdict: the same
//       readings that produce `achieved` still do;
//   (c) guards not measured      ⇒ `null`, never `[]` (硬规则 3b: "no violation" and "could not
//       measure" must not share a shape);
//   (d) the derivation FOLLOWS `verdicts` — flipping one arm moves the set in both directions (a
//       constant or hand-listed array reds here);
//   (e) the SHIPPED AC-986 criterion (read from `goals/`, ⛔ never copied) exits 0 on the producer's
//       output and exits 1 on the SAME document with the field removed or mismatched — the negative
//       control is the pre-fix implementation, so the criterion is load-bearing rather than vacuous.
//
// AC-992 (gap-meta-derivegoaloutcome) — the `continue` verdict must carry its EXPIRY:
//   (f) a `continue` verdict carries `continueBudget` with integer `consecutiveRounds` /
//       `maxConsecutiveRounds` inside the ceiling, and AC-992's SHIPPED criterion exits 0 on it;
//       `continueBudget` is `null` on achieved / not-achieved / a refusal (no hold to budget);
//   (g) the PRE-FIX shape — a bare `continue` with no budget, i.e. the producer REVERTED — reds
//       AC-992 (exit 1), and so does a ceiling of 0 (the integers are actually checked);
//   (h) `consecutiveRounds > maxConsecutiveRounds` is a DISPOSITION, not prose
//       (gap-ac992-continue-budget-expiry-disposition): the round publishes `verdict:"not-achieved"`
//       (⛔ never another `continue`), its reason names the expiry reading `continueBudget 9 > 8` AND
//       separates "the hold expired" from "a negative effect was measured", the shipped AC-992
//       criterion exits 0 on it — and the PRE-FIX shape (the same round with `continue` put back)
//       still reds that criterion. A within-ceiling hold (4/8) keeps publishing `continue` + its
//       budget, so the change did not become "every hold concludes";
//   (i) the chain is CARRIED FORWARD from the incumbent carrier (n → n+1), and every restart is
//       NAMED (non-continue incumbent / no incumbent / unreadable incumbent / pre-AC-992 incumbent);
//   (j) `readPriorGoalOutcomeSync` reads the incumbent document itself — absent, malformed, blockless
//       and readable-budget states do not share a shape (硬规则 3b), and its reading feeds (i).
//
// Run: node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { parseFrontmatter } from "../../packages/quay/src/core/frontmatter-store-base.ts";
import {
  CONTINUE_BUDGET_MAX_ROUNDS,
  GOAL_ID,
  buildGoalOutcome,
  deriveContinueBudget,
  readPriorGoalOutcomeSync,
} from "../scripts/throughput-ab.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const GOALS_DIR = path.join(REPO_ROOT, "goals");

// Every temp root is recorded here and removed once, after the last test — the carrier-array +
// after() pairing plugin/scripts/tmp-leak-pairing-check.ts requires.
const CREATED_TEMP_DIRS = [];
function tmp(prefix) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  CREATED_TEMP_DIRS.push(dir);
  return dir;
}
after(() => {
  for (const dir of CREATED_TEMP_DIRS) fs.rmSync(dir, { recursive: true, force: true });
});

// ── fixtures ─────────────────────────────────────────────────────────────────────────────────────
//
// The five arms of the producer's `guardrails.verdicts` table, in ITS order (the set this task pins
// is the verdict table's own vocabulary — ⛔ a locally invented list would let a renamed production
// arm keep passing here).
const VERDICT_KEYS = [
  "firstLandingRate",
  "workerRoundsPerTaskP50",
  "workerRoundsPerTaskP95",
  "regressionPerLandedTask",
  "humanInterventionPerLandedTask",
];

const ALL_PASS = Object.fromEntries(VERDICT_KEYS.map((k) => [k, "pass"]));

/** A GuardrailsBlock carrying only what the goal-level derivation reads (`evaluated` + `verdicts`);
 *  the remaining fields exist to keep the fixture the same SHAPE the producer emits. */
function guardrailsBlock(verdicts, { evaluated = true } = {}) {
  const values = Object.values(verdicts);
  return {
    evaluated,
    reason: null,
    detail: null,
    window: { start: "2026-12-12T17:00:00.000Z", end: "2026-12-12T18:30:00.000Z" },
    windowSource: "fixture",
    bounds: {},
    satisfied: evaluated ? values.every((v) => v === "pass") : null,
    verdicts,
  };
}

/** A bootstrap whose EXIT condition holds on its own: ciLow > 0, relativeImprovement = 1.2/0.5 = 2.4
 *  ≥ 0.10 and relativeCiHigh = 2.8 ≥ 0.10. So `achieved` is reachable whenever the guards pass and
 *  no AC is active — which is exactly the arm where an EMPTY `guardrailViolations` must not constrain
 *  the verdict. */
const BOOTSTRAP_CLEARS = { evaluated: true, ciLow: 0.9, ciHigh: 1.4, pointEstimate: 1.2 };
const BASELINE_RATE = 0.5;

function derive({
  verdicts = ALL_PASS,
  evaluated = true,
  mainMetricEvaluated = true,
  goalFacts = [],
  priorGoalOutcome,
} = {}) {
  return buildGoalOutcome({
    root: path.join(REPO_ROOT, "plugin"),
    goalFacts,
    mainMetricEvaluated,
    baselineRate: BASELINE_RATE,
    bootstrap: BOOTSTRAP_CLEARS,
    guardrails: guardrailsBlock(verdicts, { evaluated }),
    // OMITTED (not undefined) when the arm means "this build did not read an incumbent": the
    // producer's NAMED absence must be exercised, not papered over by a fixture default.
    ...(priorGoalOutcome === undefined ? {} : { priorGoalOutcome }),
  });
}

/** The continue-shaped verdict table: one guardrail fails, so the exit condition is unmet while the
 *  relative CI (2.8/0.5) is far ABOVE the threshold — the `else` continue branch, not not-achieved. */
const ONE_GUARDRAIL_FAIL = { ...ALL_PASS, workerRoundsPerTaskP50: "fail" };

/** A readable incumbent reading built by hand (the shape `readPriorGoalOutcomeSync` returns). */
function incumbent(over = {}) {
  return { evaluated: true, verdict: "continue", consecutiveRounds: 3, detail: null, ...over };
}

// ── (a) a measured fail arm is NAMED on the conclusion and forbids `achieved` ────────────────────

test("(a) fail arms ⇒ goalOutcome.guardrailViolations equals the sorted fail set and the verdict is not achieved", () => {
  const verdicts = {
    firstLandingRate: "fail",
    workerRoundsPerTaskP50: "pass",
    workerRoundsPerTaskP95: "fail",
    regressionPerLandedTask: "pass",
    humanInterventionPerLandedTask: "pass",
  };
  const o = derive({ verdicts });
  const failing = VERDICT_KEYS.filter((k) => verdicts[k] === "fail").sort();

  assert.equal(o.evaluated, true, `premise: the conclusion is evaluated (${o.reason})`);
  assert.equal(Array.isArray(o.guardrailViolations), true, "the goal-level conclusion must carry an ARRAY");
  assert.deepEqual(o.guardrailViolations, failing, "the array must be exactly the carrier's failing arms, sorted");
  assert.deepEqual(o.guardrailViolations, ["firstLandingRate", "workerRoundsPerTaskP95"]);
  assert.notEqual(o.verdict, "achieved", `verdict=${o.verdict} while ${failing.join(", ")} read fail`);
  // The exit condition is refused by the guards even though the ratio reading clears the threshold —
  // the positive control for "the array is not decorative": everything else here is `achieved`-shaped.
  assert.equal(o.inputs.exitConditionMet, false, "a failing guardrail must keep the exit condition unmet");
  assert.match(o.reason, /firstLandingRate/, "the prose names the breached arms too");
  // ONE derivation: the top-level reading and `inputs.guardrailBreaches` cannot disagree.
  assert.deepEqual(o.guardrailViolations, o.inputs.guardrailBreaches, "⛔ a second count would let the two faces drift");
});

// ── (b) no failing arm ⇒ [] and the verdict is NOT constrained ───────────────────────────────────

test("(b) every arm passes ⇒ [] and the verdict is unconstrained (the same readings still achieve)", () => {
  const o = derive({ verdicts: ALL_PASS });
  assert.equal(o.evaluated, true, `premise: ${o.reason}`);
  assert.deepEqual(o.guardrailViolations, [], "a measured, satisfied guardrail set is the EMPTY array");
  assert.equal(o.inputs.exitConditionMet, true, `premise: the exit condition holds (${JSON.stringify(o.inputs)})`);
  assert.equal(o.verdict, "achieved", `an EMPTY guardrailViolations must not constrain the verdict: ${o.reason}`);
});

// ── (c) unmeasured guards ⇒ null (硬规则 3b) ─────────────────────────────────────────────────────

test("(c) guards that could not be measured ⇒ null, never []", () => {
  const notEvaluated = Object.fromEntries(VERDICT_KEYS.map((k) => [k, "not-evaluated"]));
  const o = derive({ verdicts: notEvaluated, evaluated: false });
  assert.equal(o.inputs.guardrailsEvaluated, false, "premise: the guards were not measured");
  assert.equal(o.guardrailViolations, null, "`null` (unmeasured) and `[]` (measured, no violation) must not share a shape");
  assert.notEqual(o.verdict, "achieved");
});

// ── (d) the derivation follows `verdicts` in BOTH directions ─────────────────────────────────────

test("(d) the set is derived from verdicts: flipping one arm changes it, flipping it back restores []", () => {
  const flipped = { ...ALL_PASS, workerRoundsPerTaskP50: "fail" };
  const withOne = derive({ verdicts: flipped });
  assert.deepEqual(withOne.guardrailViolations, ["workerRoundsPerTaskP50"], "a newly failing arm must enter the set");
  assert.equal(withOne.verdict, "continue", `reason=${withOne.reason}`);

  // Every arm fails at once: the set is the whole vocabulary, not a hand-picked subset.
  const allFail = Object.fromEntries(VERDICT_KEYS.map((k) => [k, "fail"]));
  assert.deepEqual(derive({ verdicts: allFail }).guardrailViolations, [...VERDICT_KEYS].sort());

  // …and back: the restore direction is the arm a hard-coded fail list reds.
  assert.deepEqual(derive({ verdicts: ALL_PASS }).guardrailViolations, []);
});

// ── (e) the SHIPPED AC-986 criterion: green on our output, red on the pre-fix shape ──────────────

/** The real criterion text, read from the goal record (⛔ never a copy of the command). */
function criterionOf(id) {
  const file = fs.readdirSync(GOALS_DIR).find((f) => f.startsWith(`${id}-`) && f.endsWith(".md"));
  assert.ok(file, `no goal record for ${id} under ${GOALS_DIR}`);
  const { frontmatter } = parseFrontmatter(fs.readFileSync(path.join(GOALS_DIR, file), "utf8"));
  assert.equal(typeof frontmatter.criterion, "string", `${id} must carry a criterion command`);
  return frontmatter.criterion;
}

/** Run the criterion in a throwaway workspace holding a carrier fixture. Returns the real exit code. */
function runCriterionOnCarrier(criterion, doc) {
  const root = tmp("throughput-ab-goaloutcome-guardrails-");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "throughput-ab.json"), JSON.stringify(doc));
  const r = spawnSync(criterion, { cwd: root, shell: true, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

test("(e) AC-986's shipped criterion: exit 0 on the producer's output, exit 1 without the field", () => {
  const criterion = criterionOf("AC-986");
  const verdicts = { ...ALL_PASS, firstLandingRate: "fail", regressionPerLandedTask: "fail" };
  const guardrails = guardrailsBlock(verdicts);
  const goalOutcome = derive({ verdicts });
  const failing = ["firstLandingRate", "regressionPerLandedTask"];

  // GREEN — the producer's own conclusion.
  const green = runCriterionOnCarrier(criterion, { guardrails, goalOutcome });
  assert.equal(green.code, 0, `criterion must reconcile the producer output: ${green.stderr}`);
  const reading = JSON.parse(green.stdout);
  assert.equal(reading.reconciled, true);
  assert.deepEqual(reading.violations, failing);
  assert.notEqual(reading.verdict, "achieved");

  // RED (negative control) — the PRE-FIX shape: the field absent. This is the exact document the
  // producer wrote before this task, so the assertion is a measurement, not an echo.
  const { guardrailViolations: _dropped, ...withoutField } = goalOutcome;
  const red = runCriterionOnCarrier(criterion, { guardrails, goalOutcome: withoutField });
  assert.equal(red.code, 1, "the pre-fix carrier MUST fail AC-986");
  assert.match(red.stderr, /guardrailViolations is not an array/);

  // RED (negative control) — an array that disagrees with the carrier's own verdicts.
  const mismatched = runCriterionOnCarrier(criterion, { guardrails, goalOutcome: { ...goalOutcome, guardrailViolations: [] } });
  assert.equal(mismatched.code, 1, "an empty array while two arms read fail MUST fail AC-986");
  assert.match(mismatched.stderr, /disagrees with the carrier guardrails\.verdicts reading/);

  // RED (negative control) — a verdict of `achieved` alongside failing arms.
  const achieved = runCriterionOnCarrier(criterion, {
    guardrails,
    goalOutcome: { ...goalOutcome, verdict: "achieved" },
  });
  assert.equal(achieved.code, 1, "`achieved` alongside a failing guardrail MUST fail AC-986");
  assert.match(achieved.stderr, /verdict=achieved while/);

  // UNCONSTRAINED — no arm fails: the criterion exits 0 BEFORE reading goalOutcome, which is the
  // behaviour arm (b) relies on (an empty array must not constrain the goal-level verdict).
  const noFails = runCriterionOnCarrier(criterion, {
    guardrails: guardrailsBlock(ALL_PASS),
    goalOutcome: derive({ verdicts: ALL_PASS }),
  });
  assert.equal(noFails.code, 0, `no failing arm ⇒ unconstrained: ${noFails.stderr}`);
  assert.deepEqual(JSON.parse(noFails.stdout).violations, []);
  assert.equal(JSON.parse(noFails.stdout).verdict, undefined, "the unconstrained arm does not read a verdict");
});

test("(e2) the unnamed-arms arm: a carrier without fails leaves the goalOutcome verdict free", () => {
  // The producer's conclusion at `achieved` is admissible ONLY because no arm failed — the same
  // document with one arm flipped must stop being achievable (the second direction of arm (b)).
  const achieved = derive({ verdicts: ALL_PASS });
  assert.equal(achieved.verdict, "achieved");
  const flipped = derive({ verdicts: { ...ALL_PASS, humanInterventionPerLandedTask: "fail" } });
  assert.deepEqual(flipped.guardrailViolations, ["humanInterventionPerLandedTask"]);
  assert.notEqual(flipped.verdict, "achieved");
  assert.equal(GOAL_ID, achieved.goal, "the conclusion is GOAL-918's own record");
});

// ── AC-992 · the `continue` budget ──────────────────────────────────────────────────────────────

test("(f) a continue verdict carries continueBudget inside its ceiling, and AC-992's shipped criterion exits 0", () => {
  const o = derive({ verdicts: ONE_GUARDRAIL_FAIL });
  assert.equal(o.evaluated, true, `premise: ${o.reason}`);
  assert.equal(o.verdict, "continue", `premise: the readings hold the verdict (${o.reason})`);

  const b = o.continueBudget;
  assert.equal(b && typeof b, "object", "a `continue` verdict must carry the budget OBJECT — an unbounded hold must not look like an ongoing measurement");
  assert.equal(Number.isInteger(b.consecutiveRounds), true, `consecutiveRounds=${JSON.stringify(b.consecutiveRounds)}`);
  assert.equal(Number.isInteger(b.maxConsecutiveRounds), true, `maxConsecutiveRounds=${JSON.stringify(b.maxConsecutiveRounds)}`);
  assert.equal(b.maxConsecutiveRounds, CONTINUE_BUDGET_MAX_ROUNDS, "the ceiling is the producer's ONE constant, not a fixture-local number");
  assert.ok(b.maxConsecutiveRounds >= 1);
  assert.ok(b.consecutiveRounds >= 0);
  assert.ok(b.consecutiveRounds <= b.maxConsecutiveRounds, "this round is INSIDE the budget");
  // Omitted prior ⇒ the chain starts at 1 AND says why; a silent "1" would hide a never-advanced chain.
  assert.equal(b.consecutiveRounds, 1);
  assert.equal(b.source, "fresh");
  assert.match(b.detail, /did not read an incumbent carrier/);
  // The carrier's OWN prose carries the expiry too.
  assert.match(o.reason, /continueBudget 1\/8 consecutive continue rounds/);

  // GREEN — the SHIPPED AC-992 criterion (read from `goals/`, ⛔ never copied) reconciles the output.
  const criterion = criterionOf("AC-992");
  const green = runCriterionOnCarrier(criterion, { goalOutcome: o });
  assert.equal(green.code, 0, `AC-992 must accept the producer's own budgeted continue: ${green.stderr}`);
  assert.deepEqual(JSON.parse(green.stdout), { verdict: "continue", continueBudget: b });

  // …and no OTHER verdict carries a budget: there is no hold to expire.
  assert.equal(derive({ verdicts: ALL_PASS }).continueBudget, null, "an achieved verdict has no hold");
  assert.equal(
    derive({ goalFacts: null }).continueBudget,
    null,
    "a refusal has no verdict, so no hold and no budget — null, not a fabricated round 1",
  );
  assert.equal(derive({ mainMetricEvaluated: false }).continueBudget, null, "the not-evaluated refusal carries no budget");
});

test("(g) the PRE-FIX shape — a bare continue with no budget (the producer reverted) — reds AC-992", () => {
  const criterion = criterionOf("AC-992");
  const o = derive({ verdicts: ONE_GUARDRAIL_FAIL });
  assert.equal(o.verdict, "continue", "premise: a holding reading");

  // NEGATIVE CONTROL: the exact document the producer wrote BEFORE this task — verdict=continue and
  // no `continueBudget`. This is the mutation "revert the producer to emitting bare continue".
  const { continueBudget: _dropped, ...bareContinue } = o;
  const red = runCriterionOnCarrier(criterion, { goalOutcome: bareContinue });
  assert.equal(red.code, 1, "a bare continue MUST fail AC-992");
  assert.match(red.stderr, /carries no continueBudget/);

  // …and the criterion reads the INTEGERS: a ceiling of 0 is not "a budget".
  const zeroCeiling = runCriterionOnCarrier(criterion, {
    goalOutcome: { ...o, continueBudget: { ...o.continueBudget, maxConsecutiveRounds: 0 } },
  });
  assert.equal(zeroCeiling.code, 1, "maxConsecutiveRounds=0 MUST fail AC-992");
  assert.match(zeroCeiling.stderr, /maxConsecutiveRounds=0/);

  // …and a negative round count is not a reading either.
  const negativeRounds = runCriterionOnCarrier(criterion, {
    goalOutcome: { ...o, continueBudget: { ...o.continueBudget, consecutiveRounds: -1 } },
  });
  assert.equal(negativeRounds.code, 1, "consecutiveRounds=-1 MUST fail AC-992");
  assert.match(negativeRounds.stderr, /consecutiveRounds=-1/);
});

test("(h) an EXPIRED hold publishes not-achieved (⛔ not another continue) and AC-992's shipped criterion exits 0", () => {
  const criterion = criterionOf("AC-992");
  // The incumbent is AT the ceiling: this round's carry makes max+1.
  const prior = incumbent({ consecutiveRounds: CONTINUE_BUDGET_MAX_ROUNDS });
  // The chain itself is unchanged — the expired round still carries n → n+1 and names the carry.
  const carried = deriveContinueBudget(prior);
  assert.equal(carried.consecutiveRounds, CONTINUE_BUDGET_MAX_ROUNDS + 1);
  assert.equal(carried.source, "carried-forward");

  const o = derive({ verdicts: ONE_GUARDRAIL_FAIL, priorGoalOutcome: prior });
  assert.equal(o.evaluated, true, `premise: the reading is evaluated (${o.reason})`);
  // THE EXPIRY IS A VERDICT. The pre-fix implementation published `continue` here and said the
  // disposition only in prose — "an action is due" was indistinguishable from "keep measuring" on the
  // artifact, and the next round (and the next) published the same thing.
  assert.equal(o.verdict, "not-achieved", "an expired hold MUST NOT keep publishing continue — that is the defect this arm pins");
  // The carrier's SHAPE does not change: `continueBudget` is an OBJECT iff verdict='continue'.
  assert.equal(o.continueBudget, null, "a non-continue verdict carries no budget — the expiry fact rides on the verdict + reason");
  // The carrier's OWN reason names the expiry READING (not only the criterion's stderr) …
  assert.match(o.reason, /continueBudget 9 > 8/);
  // … and separates the HOLD expiring from a MEASURED negative effect (the semantics of the value).
  assert.match(o.reason, /hold has EXPIRED/);
  assert.match(o.reason, /not a measured negative effect/);
  assert.match(o.reason, /no recorded adjudication extends it/);
  // The AC set is still the reading — the disposition invents no negative conclusion from the arms.
  assert.equal(o.inputs.exitConditionMet, false, "premise: this round's exit condition is unmet (a failing guardrail)");

  // GREEN — the SHIPPED AC-992 criterion (read from `goals/`, ⛔ never copied) accepts the disposition:
  // a carrier that RECORDED the required adjudication is no longer "repeating continue".
  const green = runCriterionOnCarrier(criterion, { goalOutcome: o });
  assert.equal(green.code, 0, `AC-992 must accept the recorded disposition: ${green.stderr}`);
  assert.equal(JSON.parse(green.stdout).verdict, "not-achieved");
  assert.equal(JSON.parse(green.stdout).continueBudget, "not-required");

  // RED (negative control) — THE PRE-FIX SHAPE: this same round with the holding branch reverted to
  // `verdict:"continue"` (publishing the expired budget, exactly as the old producer did). This is the
  // mutation "put `continue` back into the expiry branch"; if the fix were cosmetic this document
  // would still pass. It must not.
  const reverted = {
    ...o,
    verdict: "continue",
    continueBudget: {
      consecutiveRounds: CONTINUE_BUDGET_MAX_ROUNDS + 1,
      maxConsecutiveRounds: CONTINUE_BUDGET_MAX_ROUNDS,
      source: "carried-forward",
      detail: null,
    },
  };
  const red = runCriterionOnCarrier(criterion, { goalOutcome: reverted });
  assert.equal(red.code, 1, "the reverted (still-continue) expired carrier MUST fail AC-992 — the criterion is not an echo");
  assert.match(
    red.stderr,
    new RegExp(`continue budget exhausted: ${CONTINUE_BUDGET_MAX_ROUNDS + 1} > ${CONTINUE_BUDGET_MAX_ROUNDS}`),
  );
  assert.match(red.stderr, /the carrier must record the required adjudication instead of repeating continue/);
});

test("(h2) a hold INSIDE its ceiling (4/8) still publishes continue + its budget — the expiry did not become 'every hold concludes'", () => {
  const criterion = criterionOf("AC-992");
  const o = derive({ verdicts: ONE_GUARDRAIL_FAIL, priorGoalOutcome: incumbent({ consecutiveRounds: 3 }) });
  assert.equal(o.verdict, "continue", "a within-ceiling hold IS the ongoing measurement — flipping every continue reds here");
  assert.equal(o.continueBudget.consecutiveRounds, 4);
  assert.equal(o.continueBudget.maxConsecutiveRounds, CONTINUE_BUDGET_MAX_ROUNDS);
  assert.equal(o.continueBudget.source, "carried-forward");
  assert.match(o.reason, /continueBudget 4\/8 consecutive continue rounds/);
  assert.doesNotMatch(o.reason, /EXPIRED|not a measured negative effect/);

  const green = runCriterionOnCarrier(criterion, { goalOutcome: o });
  assert.equal(green.code, 0, `a within-ceiling continue must pass AC-992: ${green.stderr}`);
  assert.deepEqual(JSON.parse(green.stdout), { verdict: "continue", continueBudget: o.continueBudget });
});

test("(i) the budget is CARRIED FORWARD from the incumbent, and every restart is NAMED", () => {
  // continue after continue: the incumbent's own count advances by this round.
  const carried = derive({ verdicts: ONE_GUARDRAIL_FAIL, priorGoalOutcome: incumbent({ consecutiveRounds: 3 }) });
  assert.equal(carried.continueBudget.consecutiveRounds, 4, "n → n+1 — a counter restarted every round would be a constant 1");
  assert.equal(carried.continueBudget.source, "carried-forward");
  assert.equal(carried.continueBudget.detail, null);
  assert.match(carried.reason, /continueBudget 4\/8/);

  // …three consecutive builds move it 3 → 4 → 5 → 6 (a chain, not one increment).
  let prior = incumbent({ consecutiveRounds: 3 });
  for (const expected of [4, 5, 6]) {
    const step = derive({ verdicts: ONE_GUARDRAIL_FAIL, priorGoalOutcome: prior });
    assert.equal(step.continueBudget.consecutiveRounds, expected);
    prior = { evaluated: true, verdict: "continue", consecutiveRounds: step.continueBudget.consecutiveRounds, detail: null };
  }

  // A NON-continue incumbent restarts the chain at 1 and NAMES the reason.
  const afterNotAchieved = derive({
    verdicts: ONE_GUARDRAIL_FAIL,
    priorGoalOutcome: incumbent({ verdict: "not-achieved", consecutiveRounds: null }),
  });
  assert.equal(afterNotAchieved.continueBudget.consecutiveRounds, 1);
  assert.equal(afterNotAchieved.continueBudget.source, "fresh");
  assert.match(afterNotAchieved.continueBudget.detail, /"not-achieved"/);

  // An UNREADABLE incumbent is a named reset — never a silent "round 1".
  const unreadable = derive({
    verdicts: ONE_GUARDRAIL_FAIL,
    priorGoalOutcome: { evaluated: false, verdict: null, consecutiveRounds: null, detail: "no readable incumbent carrier at /x (ENOENT)" },
  });
  assert.equal(unreadable.continueBudget.consecutiveRounds, 1);
  assert.equal(unreadable.continueBudget.source, "fresh");
  assert.match(unreadable.continueBudget.detail, /ENOENT/);

  // A PRE-AC-992 incumbent (continue, no budget) contributes ONE round — its own; claiming the
  // unknown earlier rounds would invent history.
  const legacy = derive({
    verdicts: ONE_GUARDRAIL_FAIL,
    priorGoalOutcome: incumbent({
      consecutiveRounds: null,
      detail: "the incumbent carrier read continue but carried no readable continueBudget (written before AC-992); its own round is counted once",
    }),
  });
  assert.equal(legacy.continueBudget.consecutiveRounds, 2);
  assert.equal(legacy.continueBudget.source, "carried-forward");
  assert.match(legacy.continueBudget.detail, /written before AC-992/);

  // A fresh chain that is inside the ceiling never trips the expiry clause.
  assert.doesNotMatch(carried.reason, /EXHAUSTED/);
});

test("(j) readPriorGoalOutcomeSync reads the incumbent carrier document — absent / malformed / blockless are named states", () => {
  const root = tmp("throughput-ab-prior-goal-outcome-");
  const carrierPath = path.join(root, ".quay", "throughput-ab.json");

  // ABSENT — no incumbent at all.
  const absent = readPriorGoalOutcomeSync(root);
  assert.equal(absent.evaluated, false);
  assert.equal(absent.consecutiveRounds, null);
  assert.match(absent.detail, /no readable incumbent carrier/);

  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });

  // MALFORMED — bytes exist but are not JSON: the chain cannot be carried, and it says so.
  fs.writeFileSync(carrierPath, "{ not json");
  const malformed = readPriorGoalOutcomeSync(root);
  assert.equal(malformed.evaluated, false);
  assert.match(malformed.detail, /not parseable JSON/);

  // BLOCKLESS — a carrier written before the goalOutcome block existed.
  fs.writeFileSync(carrierPath, JSON.stringify({ schema: "quay.goal918-throughput-ab", evaluated: true }));
  const blockless = readPriorGoalOutcomeSync(root);
  assert.equal(blockless.evaluated, false);
  assert.match(blockless.detail, /carries no goalOutcome block/);

  // READABLE — the incumbent's own budget is read verbatim, and it FEEDS the derivation.
  const produced = derive({ verdicts: ONE_GUARDRAIL_FAIL, priorGoalOutcome: incumbent({ consecutiveRounds: 5 }) });
  fs.writeFileSync(
    carrierPath,
    JSON.stringify({ schema: "quay.goal918-throughput-ab", evaluated: true, goalOutcome: produced }),
  );
  const read = readPriorGoalOutcomeSync(root);
  assert.deepEqual(read, { evaluated: true, verdict: "continue", consecutiveRounds: 6, detail: null });
  const next = derive({ verdicts: ONE_GUARDRAIL_FAIL, priorGoalOutcome: read });
  assert.equal(next.continueBudget.consecutiveRounds, 7, "the producer's next round is the incumbent's count + 1");

  // A readable carrier whose budget is absent is still a readable CONTINUE — the chain restarts at
  // this round with the reason NAMED (not folded into "unreadable").
  fs.writeFileSync(carrierPath, JSON.stringify({ goalOutcome: { evaluated: true, verdict: "continue" } }));
  const noBudget = readPriorGoalOutcomeSync(root);
  assert.equal(noBudget.evaluated, true);
  assert.equal(noBudget.verdict, "continue");
  assert.equal(noBudget.consecutiveRounds, null);
  assert.match(noBudget.detail, /written before AC-992/);
  assert.equal(derive({ verdicts: ONE_GUARDRAIL_FAIL, priorGoalOutcome: noBudget }).continueBudget.consecutiveRounds, 2);
});
