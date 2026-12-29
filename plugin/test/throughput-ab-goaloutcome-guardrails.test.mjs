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
  DISPOSITION_BUDGET_MAX_ROUNDS,
  GOAL_ID,
  buildGoalOutcome,
  deriveContinueBudget,
  deriveDispositionBudget,
  readDraftAdjudicationSync,
  readPriorGoalOutcomeSync,
} from "../scripts/throughput-ab.ts";
import {
  CARRIER_SCHEMA,
  dispositionBudgetBlocksRemeasure,
  readCarrierDispositionBudget,
  runThroughputAbRefreshRound,
} from "../scripts/throughput-ab-refresh-routine.ts";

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

/** A bootstrap whose interval lies ENTIRELY below the +10% exit condition:
 *  relativeImprovement = 0.02/0.5 = 4%, relativeCiHigh = 0.03/0.5 = 6% < 10%. This is the
 *  MEASURED-NEGATIVE branch — the verdict that AC-1100 is about. */
const BOOTSTRAP_NEGATIVE = { evaluated: true, ciLow: 0.01, ciHigh: 0.03, pointEstimate: 0.02 };

function derive({
  verdicts = ALL_PASS,
  evaluated = true,
  mainMetricEvaluated = true,
  goalFacts = [],
  priorGoalOutcome,
  draftAdjudication,
  bootstrap = BOOTSTRAP_CLEARS,
} = {}) {
  return buildGoalOutcome({
    root: path.join(REPO_ROOT, "plugin"),
    goalFacts,
    mainMetricEvaluated,
    baselineRate: BASELINE_RATE,
    bootstrap,
    guardrails: guardrailsBlock(verdicts, { evaluated }),
    // OMITTED (not undefined) when the arm means "this build did not read an incumbent": the
    // producer's NAMED absence must be exercised, not papered over by a fixture default.
    ...(priorGoalOutcome === undefined ? {} : { priorGoalOutcome }),
    ...(draftAdjudication === undefined ? {} : { draftAdjudication }),
  });
}

/** The continue-shaped verdict table: one guardrail fails, so the exit condition is unmet while the
 *  relative CI (2.8/0.5) is far ABOVE the threshold — the `else` continue branch, not not-achieved. */
const ONE_GUARDRAIL_FAIL = { ...ALL_PASS, workerRoundsPerTaskP50: "fail" };

/** A readable incumbent reading built by hand (the shape `readPriorGoalOutcomeSync` returns). */
function incumbent(over = {}) {
  return { evaluated: true, verdict: "continue", consecutiveRounds: 3, disposition: null, detail: null, ...over };
}

/** The REAL `goals/` reading — the draft GOAL records that link themselves to GOAL-918. */
const realDraftAdjudication = () => readDraftAdjudicationSync(REPO_ROOT);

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
  // `disposition: null` is the AC-1100 half of the same reading: a `continue` carrier publishes no
  // dispositionBudget BY CONTRACT, so the incumbent's re-measurement chain is absent (⛔ not "0").
  assert.deepEqual(read, { evaluated: true, verdict: "continue", consecutiveRounds: 6, disposition: null, detail: null });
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

// ── AC-1100 · the `not-achieved` disposition budget ────────────────────────────────────────────
//
// gap-goal-outcome-not-achieved-disposition-budget. AC-992 bounded the `continue` HOLD and then
// removed `continueBudget` on the very round the hold expired — so from that round on the carrier
// published a settled `not-achieved` with nothing saying WHO was adjudicating it or HOW MANY times
// it had already been re-measured (production reading 2026-12-29T00:50:54Z: verdict `not-achieved`,
// relative −28.72%, four active ACs, no such field anywhere in `goalOutcome`).
//
//   (k)  the measured-negative path publishes `dispositionBudget` naming a REAL draft GOAL, with
//        integer round counts inside the ceiling, and AC-1100's SHIPPED criterion exits 0 on it;
//   (k2) AC-992's expired-hold path publishes the SAME derived value (⛔ never a second derivation
//        or a copied literal — the two are compared field-by-field against one call to the demo);
//   (l)  `continue` / `achieved` / refusal publish `dispositionBudget === null`;
//   (m)  the criterion is LOAD-BEARING: the same round with the field removed exits 1 naming
//        `carries no dispositionBudget`, and a budget past its ceiling exits 1 naming
//        `re-measured for`;
//   (n)  the chain is CARRIED FORWARD from the incumbent's own budget and every restart is NAMED;
//   (o)  `draftGoalId` comes ONLY from the record's frontmatter `subjectGoal` — a title that names
//        another GOAL does not move it, and a record that only *mentions* GOAL-918 in its title is
//        not an adjudicator;
//   (p)  the PUBLISHER refuses the M+1-th round: at the ceiling it spawns nothing, leaves the
//        carrier byte-identical and reports `awaiting-adjudication`.
//
// Run: node --test plugin/test/throughput-ab-goaloutcome-guardrails.test.mjs

/** The real draft adjudication, and the invariant AC-1100 depends on: the id it names is a REAL
 *  `status: draft` record whose OWN frontmatter links it to the goal. */
function assertRealDraftAdjudicator(draftGoalId) {
  assert.match(String(draftGoalId), /^GOAL-[0-9]+$/, `draftGoalId=${JSON.stringify(draftGoalId)} is not a GOAL id`);
  const file = fs.readdirSync(GOALS_DIR).find((f) => f.startsWith(`${draftGoalId}-`) && f.endsWith(".md"));
  assert.ok(file, `no goal record for ${draftGoalId} under ${GOALS_DIR}`);
  const { frontmatter } = parseFrontmatter(fs.readFileSync(path.join(GOALS_DIR, file), "utf8"));
  assert.equal(frontmatter.status, "draft", `${draftGoalId} must be a DRAFT record`);
  assert.equal(frontmatter.subjectGoal, GOAL_ID, `${draftGoalId} must carry subjectGoal: ${GOAL_ID}`);
}

/** A measured-negative round: the bootstrap interval lies entirely below the exit threshold. */
function measuredNegative(opts = {}) {
  return derive({ bootstrap: BOOTSTRAP_NEGATIVE, draftAdjudication: realDraftAdjudication(), ...opts });
}

test("(k) the measured-negative verdict carries dispositionBudget naming the REAL draft GOAL, and AC-1100 exits 0", () => {
  const o = measuredNegative();
  assert.equal(o.evaluated, true, `premise: the reading is evaluated (${o.reason})`);
  assert.equal(o.verdict, "not-achieved", `premise: measured negative (${o.reason})`);

  const b = o.dispositionBudget;
  assert.equal(b !== null && typeof b, "object", "a settled negative MUST carry the disposition object");
  assertRealDraftAdjudicator(b.draftGoalId);
  assert.equal(Number.isInteger(b.consecutiveRounds), true, `consecutiveRounds=${JSON.stringify(b.consecutiveRounds)}`);
  assert.equal(Number.isInteger(b.maxConsecutiveRounds), true, `maxConsecutiveRounds=${JSON.stringify(b.maxConsecutiveRounds)}`);
  assert.equal(b.maxConsecutiveRounds, DISPOSITION_BUDGET_MAX_ROUNDS, "the ceiling is the producer's ONE constant");
  assert.equal(b.maxConsecutiveRounds, CONTINUE_BUDGET_MAX_ROUNDS, "the safety net is the SAME one AC-992 derived from the cadence");
  assert.ok(b.consecutiveRounds >= 1 && b.consecutiveRounds <= b.maxConsecutiveRounds, "this round is INSIDE the budget");
  // Omitted prior ⇒ the chain starts at this round AND says why (⛔ never a silent "1").
  assert.equal(b.consecutiveRounds, 1);
  assert.equal(b.source, "fresh");
  assert.match(b.detail, /did not read an incumbent carrier document/, "the restart names its cause");
  // The carrier's OWN prose carries it too, so a reader of the reason alone sees who is deciding.
  assert.match(o.reason, /dispositionBudget 1\/8 consecutive not-achieved rounds/);
  assert.match(o.reason, new RegExp(`adjudicated by ${b.draftGoalId}`));

  // GREEN — the SHIPPED AC-1100 criterion (read from `goals/`, ⛔ never copied) reconciles the output.
  const green = runCriterionOnCarrier(criterionOf("AC-1100"), { goalOutcome: o });
  assert.equal(green.code, 0, `AC-1100 must accept the producer's own disposition budget: ${green.stderr}`);
  assert.deepEqual(JSON.parse(green.stdout), { verdict: "not-achieved", dispositionBudget: b });
});

test("(k2) AC-992's expired-hold path publishes the SAME derivation — one value, two publication paths", () => {
  const draft = realDraftAdjudication();
  const prior = incumbent({ consecutiveRounds: CONTINUE_BUDGET_MAX_ROUNDS, disposition: null });
  const o = derive({ verdicts: ONE_GUARDRAIL_FAIL, priorGoalOutcome: prior, draftAdjudication: draft });
  // The hold's expiry is the OTHER producer of `not-achieved` (AC-992's ladder).
  assert.equal(o.verdict, "not-achieved", `premise: the expired hold concludes (${o.reason})`);
  assert.equal(o.continueBudget, null, "premise: the expired hold publishes no continue budget");

  const expected = deriveDispositionBudget(prior, draft);
  assert.deepEqual(o.dispositionBudget, expected, "⛔ a second derivation at this site would drift from the first");
  assertRealDraftAdjudicator(o.dispositionBudget.draftGoalId);
  assert.match(o.reason, /dispositionBudget 1\/8 consecutive not-achieved rounds/);
  const green = runCriterionOnCarrier(criterionOf("AC-1100"), { goalOutcome: o });
  assert.equal(green.code, 0, `AC-1100 must accept the expired-hold conclusion too: ${green.stderr}`);
});

test("(l) continue / achieved / refusal publish dispositionBudget === null — no settled negative, no budget", () => {
  assert.equal(derive({ verdicts: ONE_GUARDRAIL_FAIL, draftAdjudication: realDraftAdjudication() }).dispositionBudget, null, "a `continue` hold has no settled negative");
  assert.equal(derive({ verdicts: ALL_PASS, draftAdjudication: realDraftAdjudication() }).dispositionBudget, null, "an `achieved` verdict has no negative to dispose of");
  assert.equal(derive({ goalFacts: null, draftAdjudication: realDraftAdjudication() }).dispositionBudget, null, "a refusal has no verdict — null, ⛔ not a fabricated adjudication pointer");
  assert.equal(derive({ mainMetricEvaluated: false, draftAdjudication: realDraftAdjudication() }).dispositionBudget, null, "the not-evaluated refusal carries none either");
});

test("(m) the criterion is LOAD-BEARING — the pre-fix shape and an over-ceiling count both red it", () => {
  const criterion = criterionOf("AC-1100");
  const o = measuredNegative();

  // NEGATIVE CONTROL #1 — the exact document the producer wrote BEFORE this task: the field absent.
  const { dispositionBudget: _dropped, ...withoutField } = o;
  const red = runCriterionOnCarrier(criterion, { goalOutcome: withoutField });
  assert.equal(red.code, 1, "the pre-fix carrier MUST fail AC-1100");
  assert.match(red.stderr, /carries no dispositionBudget/);

  // NEGATIVE CONTROL #2 — the M+1 shape the ceiling exists to prevent.
  const overCeiling = runCriterionOnCarrier(criterion, {
    goalOutcome: { ...o, dispositionBudget: { ...o.dispositionBudget, consecutiveRounds: o.dispositionBudget.maxConsecutiveRounds + 1 } },
  });
  assert.equal(overCeiling.code, 1, "a count past its own ceiling MUST fail AC-1100");
  assert.match(overCeiling.stderr, /re-measured for/);

  // NEGATIVE CONTROL #3 — a `draftGoalId` that is prose rather than a GOAL id.
  const prose = runCriterionOnCarrier(criterion, { goalOutcome: { ...o, dispositionBudget: { ...o.dispositionBudget, draftGoalId: "the one about the negative" } } });
  assert.equal(prose.code, 1, "a prose adjudicator MUST fail AC-1100");
  assert.match(prose.stderr, /does not name the adjudication/);

  // …and the criterion is not red-by-default: another verdict is `not-required`.
  const other = runCriterionOnCarrier(criterion, { goalOutcome: derive({ verdicts: ONE_GUARDRAIL_FAIL }) });
  assert.equal(other.code, 0);
  assert.deepEqual(JSON.parse(other.stdout), { verdict: "continue", dispositionBudget: "not-required" });
});

test("(n) the chain is carried forward from the incumbent's own budget, and every restart is NAMED", () => {
  const draft = realDraftAdjudication();
  const [draftGoalId] = [deriveDispositionBudget(incumbent(), draft).draftGoalId];
  assertRealDraftAdjudicator(draftGoalId);

  // n → n+1 on the SAME adjudication.
  const carried = deriveDispositionBudget(
    incumbent({ verdict: "not-achieved", consecutiveRounds: null, disposition: { state: "readable", draftGoalId, consecutiveRounds: 3 } }),
    draft,
  );
  assert.equal(carried.consecutiveRounds, 4, "a counter restarted every round would be a constant 1");
  assert.equal(carried.source, "carried-forward");
  assert.equal(carried.detail, null);
  // …a real chain, not one increment: 3 → 4 → 5 → 6.
  let prior = carried;
  for (const expected of [5, 6]) {
    prior = deriveDispositionBudget(
      incumbent({ verdict: "not-achieved", consecutiveRounds: null, disposition: { state: "readable", draftGoalId, consecutiveRounds: prior.consecutiveRounds } }),
      draft,
    );
    assert.equal(prior.consecutiveRounds, expected);
    assert.equal(prior.source, "carried-forward");
  }

  // A DIFFERENT draft GOAL is a restart, and the incumbent's id is NAMED (⛔ a silent round 1).
  const other = deriveDispositionBudget(
    incumbent({ verdict: "not-achieved", consecutiveRounds: null, disposition: { state: "readable", draftGoalId: "GOAL-919", consecutiveRounds: 3 } }),
    draft,
  );
  assert.equal(other.consecutiveRounds, 1);
  assert.equal(other.source, "fresh");
  assert.equal(other.draftGoalId, draftGoalId);
  assert.match(other.detail, /GOAL-919/, "the restart must name the adjudication the incumbent's rounds belonged to");
  assert.match(other.detail, /different adjudication/);

  // NO incumbent budget (a carrier written before AC-1100, or one that concluded something else).
  const noBudget = deriveDispositionBudget(incumbent({ verdict: "continue" }), draft);
  assert.equal(noBudget.consecutiveRounds, 1);
  assert.equal(noBudget.source, "fresh");
  assert.match(noBudget.detail, /published no dispositionBudget/);

  // An UNREADABLE incumbent budget is a named restart, never folded into "absent".
  const unreadable = deriveDispositionBudget(incumbent({ disposition: { state: "unreadable", detail: "consecutiveRounds=\"three\"" } }), draft);
  assert.equal(unreadable.consecutiveRounds, 1);
  assert.equal(unreadable.source, "fresh");
  assert.match(unreadable.detail, /consecutiveRounds="three"/);

  // NO draft GOAL at all: a MEASURED absence — the id stays null and the cause is named.
  const noAdjudicator = deriveDispositionBudget(incumbent(), { evaluated: true, draftGoalIds: [], detail: null });
  assert.equal(noAdjudicator.draftGoalId, null, "⛔ never a synthesised id");
  assert.match(noAdjudicator.detail, /names no status:draft GOAL record/);

  // …and an UNREADABLE goals/ is its own named state (硬规则 3b).
  const unreadableGoals = deriveDispositionBudget(incumbent(), { evaluated: false, draftGoalIds: null, detail: "goals/ cannot be enumerated (EACCES)" });
  assert.equal(unreadableGoals.draftGoalId, null);
  assert.match(unreadableGoals.detail, /EACCES/);

  // At the ceiling the publication does NOT become M+1: the round is not a new counted round.
  const atCeiling = deriveDispositionBudget(
    incumbent({ verdict: "not-achieved", consecutiveRounds: null, disposition: { state: "readable", draftGoalId, consecutiveRounds: DISPOSITION_BUDGET_MAX_ROUNDS } }),
    draft,
  );
  assert.equal(atCeiling.consecutiveRounds, DISPOSITION_BUDGET_MAX_ROUNDS, "a published carrier never carries a count past its ceiling");
  assert.equal(atCeiling.source, "ceiling-reached");
  assert.match(atCeiling.detail, /ceiling of 8/);
});

/** Write a GOAL record fixture with the two fields the reading may look at — and, for the negative
 *  control, prose in the title that names a DIFFERENT goal. */
function goalRecord(dir, { id, status = "draft", title = "", subjectGoal = null }) {
  fs.mkdirSync(dir, { recursive: true });
  const fm = [
    "---",
    `id: ${id}`,
    `title: ${JSON.stringify(title)}`,
    `status: ${status}`,
    ...(subjectGoal === null ? [] : [`subjectGoal: ${subjectGoal}`]),
    "---",
    "",
    "fixture goal record",
    "",
  ].join("\n");
  fs.writeFileSync(path.join(dir, `${id}-fixture.md`), fm, "utf8");
}

test("(o) draftGoalId comes ONLY from the record's frontmatter subjectGoal — never from a title or prose", () => {
  const root = tmp("throughput-ab-adjudication-");
  const goals = path.join(root, "goals");
  goalRecord(goals, { id: "GOAL-922", title: `${GOAL_ID} 的主指标已被完整评估且读数为负`, subjectGoal: GOAL_ID });
  goalRecord(goals, { id: "GOAL-919", title: "另一个更早的 draft", subjectGoal: GOAL_ID });
  // Not an adjudicator: ACTIVE (adjudication already taken) …
  goalRecord(goals, { id: "GOAL-930", status: "active", title: `the ${GOAL_ID} question, decided`, subjectGoal: GOAL_ID });
  // … and a draft whose TITLE names the goal but which carries NO subjectGoal back-link.
  goalRecord(goals, { id: "GOAL-9299", title: `should ${GOAL_ID} be retired? (no back-link)`, subjectGoal: null });

  const before = readDraftAdjudicationSync(root);
  assert.deepEqual(before.draftGoalIds, ["GOAL-919", "GOAL-922"], "only draft records carrying the back-link are candidates");
  const budget = deriveDispositionBudget(incumbent(), before);
  assert.equal(budget.draftGoalId, "GOAL-922", "the HIGHEST linked draft id is named, deterministically");

  // NEGATIVE CONTROL: rewrite GOAL-922's title so it names ANOTHER goal in prose. Nothing may move —
  // an id scraped from a title would read a re-worded restatement as a different adjudication.
  goalRecord(goals, { id: "GOAL-922", title: "GOAL-999 says the negative stands", subjectGoal: GOAL_ID });
  const after = readDraftAdjudicationSync(root);
  assert.deepEqual(after.draftGoalIds, before.draftGoalIds, "a title naming another GOAL must not change the reading");
  assert.equal(deriveDispositionBudget(incumbent(), after).draftGoalId, "GOAL-922");

  // …and the title alone is never enough: drop the back-link and the record stops being an adjudicator.
  goalRecord(goals, { id: "GOAL-922", title: `GOAL-999 ${GOAL_ID}`, subjectGoal: null });
  assert.deepEqual(readDraftAdjudicationSync(root).draftGoalIds, ["GOAL-919"], "a title that names the goal is NOT a back-link");

  // An unreadable goals/ is its own state, ⛔ never [] ("nobody adjudicates it").
  const missing = readDraftAdjudicationSync(path.join(root, "no-such-dir"));
  assert.equal(missing.evaluated, false);
  assert.equal(missing.draftGoalIds, null);
  assert.match(missing.detail, /cannot be enumerated/);
});

// ── (p) the PUBLISHER refuses the M+1-th round at the ceiling ───────────────────────────────────

/** A carrier as the refresh routine reads it. Only the fields it actually inspects need to be real. */
function refreshCarrier(windowEnd, goalOutcome) {
  return {
    schema: CARRIER_SCHEMA,
    version: 1,
    evaluated: true,
    reason: null,
    candidate: { windowEnd, landedTasks: 64, acceptedLandedTasksPerHour: 1.879, windowStart: "2026-12-10T23:00:00.000Z" },
    baseline: { acceptedLandedTasksPerHour: 0.5, windowEnd: "2026-12-10T23:00:00.000Z" },
    bootstrap: { ciLow: 0.906 },
    ...(goalOutcome === undefined ? {} : { goalOutcome }),
  };
}

/** A producer fixture: writes a marker file when it RUNS (so "zero spawn" is measurable), then
 *  prints `doc`. */
function fakeProducer(dir, doc) {
  // The marker is PER INSTANCE: two rounds in one temp root must not share one spawn record, or the
  // second round's "zero spawn" assertion would read the first round's spawn.
  const tag = Math.random().toString(36).slice(2);
  const marker = path.join(dir, `spawned-${tag}.marker`);
  const file = path.join(dir, `fake-producer-${tag}.cjs`);
  fs.writeFileSync(
    file,
    `require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran");\n` +
      `process.stdout.write(${JSON.stringify(JSON.stringify(doc))}, () => process.exit(0));\n`,
    "utf8",
  );
  return { script: file, marker };
}

const hoursAgo = (h) => new Date(Date.now() - h * 3_600_000).toISOString();

test("(p) the publisher refuses the M+1-th round: nothing spawned, carrier byte-identical, `awaiting-adjudication`", async () => {
  const root = tmp("throughput-ab-disposition-ceiling-");
  const draftGoalId = deriveDispositionBudget(incumbent(), realDraftAdjudication()).draftGoalId;
  assertRealDraftAdjudicator(draftGoalId);

  const atCeiling = {
    evaluated: true,
    goal: GOAL_ID,
    verdict: "not-achieved",
    dispositionBudget: {
      draftGoalId,
      consecutiveRounds: DISPOSITION_BUDGET_MAX_ROUNDS,
      maxConsecutiveRounds: DISPOSITION_BUDGET_MAX_ROUNDS,
      source: "carried-forward",
      detail: null,
    },
    reason: "measured negative",
  };
  const carrierFile = path.join(root, ".quay", "throughput-ab.json");
  fs.mkdirSync(path.dirname(carrierFile), { recursive: true });
  // STALE on purpose: the age gate is due, so ONLY the disposition ceiling can stop the round.
  fs.writeFileSync(carrierFile, `${JSON.stringify(refreshCarrier(hoursAgo(10), atCeiling), null, 2)}\n`, "utf8");
  const before = fs.readFileSync(carrierFile, "utf8");
  const after = refreshCarrier(hoursAgo(0), { ...atCeiling, dispositionBudget: { ...atCeiling.dispositionBudget, consecutiveRounds: DISPOSITION_BUDGET_MAX_ROUNDS + 1 } });

  const producer = fakeProducer(root, after);
  const round = await runThroughputAbRefreshRound({ root, producerArgv: [process.execPath, producer.script], timeoutMs: 30_000 });

  assert.equal(round.value.action, "awaiting-adjudication", `the round must REFUSE, not re-measure: ${round.reason}`);
  assert.equal(round.state, "not-evaluated");
  assert.equal(round.value.carrierDispositionBudget, "at-ceiling");
  assert.match(round.reason, /budget is spent/);
  assert.match(round.reason, new RegExp(draftGoalId), "the refusal names the adjudication it is waiting on");
  assert.equal(fs.existsSync(producer.marker), false, "⛔ zero spawn: the producer must not be asked for M+1");
  assert.equal(fs.readFileSync(carrierFile, "utf8"), before, "the carrier is byte-identical after a refused round");
  // …and the carrier STILL satisfies AC-1100 (the ceiling state is publishable; M+1 is not).
  const green = runCriterionOnCarrier(criterionOf("AC-1100"), JSON.parse(fs.readFileSync(carrierFile, "utf8")));
  assert.equal(green.code, 0, `AC-1100 still exits 0 at the ceiling: ${green.stderr}`);

  // The reader's own four states, so a pre-AC-1100 carrier never reads as "the budget has room".
  assert.equal(readCarrierDispositionBudget({ verdict: "not-achieved" }).state, "absent");
  assert.equal(readCarrierDispositionBudget({ verdict: "continue" }).state, "absent");
  assert.equal(readCarrierDispositionBudget({ dispositionBudget: { consecutiveRounds: "3", maxConsecutiveRounds: 8 } }).state, "unreadable");
  assert.equal(dispositionBudgetBlocksRemeasure(readCarrierDispositionBudget({ verdict: "not-achieved" })), false, "absent must stay rebuildable");
  assert.equal(dispositionBudgetBlocksRemeasure(readCarrierDispositionBudget({ dispositionBudget: atCeiling.dispositionBudget })), true);
  assert.equal(
    dispositionBudgetBlocksRemeasure(readCarrierDispositionBudget({ dispositionBudget: { ...atCeiling.dispositionBudget, consecutiveRounds: 3 } })),
    false,
    "a budget with room does not block",
  );
});

test("(p2) one round BELOW the ceiling is still published (M-1 → M), and the next round then refuses", async () => {
  const root = tmp("throughput-ab-disposition-ceiling-step-");
  const draftGoalId = deriveDispositionBudget(incumbent(), realDraftAdjudication()).draftGoalId;
  const budgetAt = (rounds) => ({
    evaluated: true,
    goal: GOAL_ID,
    verdict: "not-achieved",
    dispositionBudget: { draftGoalId, consecutiveRounds: rounds, maxConsecutiveRounds: DISPOSITION_BUDGET_MAX_ROUNDS, source: "carried-forward", detail: null },
    reason: "measured negative",
  });
  const carrierFile = path.join(root, ".quay", "throughput-ab.json");
  fs.mkdirSync(path.dirname(carrierFile), { recursive: true });
  fs.writeFileSync(carrierFile, `${JSON.stringify(refreshCarrier(hoursAgo(10), budgetAt(DISPOSITION_BUDGET_MAX_ROUNDS - 1)))}\n`, "utf8");

  // Round 1: the ceiling is NOT yet reached, so the round really re-measures and promotes M.
  const publisher = fakeProducer(root, refreshCarrier(hoursAgo(0), budgetAt(DISPOSITION_BUDGET_MAX_ROUNDS)));
  const first = await runThroughputAbRefreshRound({ root, producerArgv: [process.execPath, publisher.script], timeoutMs: 30_000 });
  assert.equal(first.value.action, "refreshed", `the last counted round must still publish: ${first.reason}`);
  const promoted = JSON.parse(fs.readFileSync(carrierFile, "utf8"));
  assert.equal(promoted.goalOutcome.dispositionBudget.consecutiveRounds, DISPOSITION_BUDGET_MAX_ROUNDS, "M is published, M+1 is not");
  assert.equal(runCriterionOnCarrier(criterionOf("AC-1100"), promoted).code, 0);

  // Round 2: the carrier now sits AT the ceiling ⇒ refuse, spawn nothing.
  const before2 = fs.readFileSync(carrierFile, "utf8");
  const second = fakeProducer(root, refreshCarrier(hoursAgo(0), budgetAt(DISPOSITION_BUDGET_MAX_ROUNDS + 1)));
  const secondRound = await runThroughputAbRefreshRound({ root, producerArgv: [process.execPath, second.script], timeoutMs: 30_000 });
  assert.equal(secondRound.value.action, "awaiting-adjudication", `round 2 must refuse: ${secondRound.reason}`);
  assert.equal(fs.existsSync(second.marker), false, "zero spawn at the ceiling");
  assert.equal(fs.readFileSync(carrierFile, "utf8"), before2, "the M carrier survives the refused round byte-identically");
});
