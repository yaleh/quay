// @test-group engine
//
// gap-meta-buildgoaloutcome — AC-987's producer half: GOAL-918's goal-level conclusion must NAME the
// ACHIEVED ACs this carrier's own guardrail block refutes, WITHOUT folding them into `notMet`.
//
// THE DEFECT THIS FILE PINS. `buildGoalOutcome` defined `notMet` as exactly the still-`active` set,
// so the goal-level conclusion could never record an AC it already claims as met while that AC's own
// criterion FAILS against the same carrier. Measured 2026-12-15T11:28Z on the production carrier:
// AC-973 `achieved`, its criterion exit 1 on the four breached guardrail arms, and
// `goalOutcome.notMet=[AC-968,AC-974,AC-975,AC-987]` naming none. Putting AC-973 INTO `notMet` is not
// a fix either: the refresh routine's ⑤d gate compares that field set-for-set against the live
// `status: active` set, so a refuted-ACHIEVED id there reads as staleness and forces a re-measure on
// every round. Hence a SEPARATE field, `contradictedAchieved`, measured by RUNNING the criteria.
//
// THE CONTRACT, exercised on BOTH arms (the task's AC):
//   (a) a measured reading is published at the goal level and AC-973 (achieved) is NOT in `notMet`;
//   (b) three-state (硬规则 3b): unmeasured ⇒ `null` + a named detail, measured-none ⇒ `[]`;
//   (c) the SCOPE is structural, not guessed: achieved ∧ GOAL-918 ∧ criterion decided by the carrier's
//       guardrail block (names `guardrails` AND reads `.quay/throughput-ab.json`) — an active AC, a
//       sibling goal's AC, an absent criterion and a grossly-carrier-shaped criterion all stay out;
//   (d) the reading is MEASURED through the SHIPPED criteria: the real AC-973 criterion (exit 1) and
//       the real AC-986 criterion (exit 0) run against a fixture carrier, and only the refuted one is
//       named — the positive control is that AC-986 passing with the guards red does NOT enter the
//       set (a "guardrails are red ⇒ name every guardrail-ish AC" rule would red here);
//   (e) the SHIPPED re-anchored AC-987 criterion (read from `goals/`, ⛔ never copied) exits 0 on that
//       reading, exits 1 on the SAME document with the field emptied (naming AC-973), and exits 3
//       when the field was never measured — so the criterion is load-bearing rather than vacuous;
//   (f) ⑤d is UNTOUCHED: the promoted block's `notMet` is the live active set ⇒ `match`, ZERO force,
//       even while `contradictedAchieved` is non-empty.
//
// Run: node --test plugin/test/goal-outcome-contradicted-achieved.test.mjs

import { test, after } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import {
  GOAL_ID,
  buildGoalOutcome,
  evaluateContradictedAchieved,
  readGoalAcFactsSync,
  selectContradictedAchievedCandidates,
} from "../scripts/throughput-ab.ts";
import {
  classifyGoalOutcomeAcSet,
  goalOutcomeAcSetForcesRemeasure,
  readActiveGoalAcIds,
  readCarrierGoalOutcomeAcSet,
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

const VERDICT_KEYS = [
  "firstLandingRate",
  "workerRoundsPerTaskP50",
  "workerRoundsPerTaskP95",
  "regressionPerLandedTask",
  "humanInterventionPerLandedTask",
];
const ALL_PASS = Object.fromEntries(VERDICT_KEYS.map((k) => [k, "pass"]));
const BREACHES = {
  firstLandingRate: "fail",
  workerRoundsPerTaskP50: "pass",
  workerRoundsPerTaskP95: "fail",
  regressionPerLandedTask: "fail",
  humanInterventionPerLandedTask: "fail",
};
const WINDOW = { start: "2026-12-12T17:00:00.000Z", end: "2026-12-14T17:00:00.000Z" };

/** A carrier-shaped guardrail block: the arm vocabulary AND the per-arm bound pairs the SHIPPED
 *  AC-973 criterion reads. `breach:true` puts one arm of every family over its bound; `breach:false`
 *  puts every pair inside it, so the real criterion is the thing that decides, not this fixture. */
function guardrailsBlock({ breach, evaluated = true }) {
  const verdicts = breach ? BREACHES : ALL_PASS;
  return {
    evaluated,
    reason: evaluated ? null : "fixture: guardrail carriers unavailable",
    detail: null,
    window: WINDOW,
    windowSource: "fixture",
    bounds: {},
    satisfied: evaluated ? !breach : null,
    verdicts,
    firstLandingRate: breach ? { baseline: 10, candidate: 8.5 } : { baseline: 10, candidate: 10 },
    workerRoundsPerTask: breach
      ? { baselineP50: 2, candidateP50: 2, baselineP95: 4, candidateP95: 5.33 }
      : { baselineP50: 2, candidateP50: 2, baselineP95: 4, candidateP95: 4.1 },
    regressionPerLandedTask: breach ? { baseline: 0.1, candidate: 0.2 } : { baseline: 0.1, candidate: 0.1 },
    humanInterventionPerLandedTask: breach
      ? { baseline: 0.2, candidate: 0.25 }
      : { baseline: 0.2, candidate: 0.2 },
  };
}

const BOOTSTRAP = { evaluated: true, ciLow: -0.76, ciHigh: 0.03, pointEstimate: -0.36 };
const BASELINE_RATE = 1.611111;

/** The WORKSPACE this checkout belongs to — the tree that owns the shared `.git`. In the main
 *  checkout that is `REPO_ROOT` itself; in a task/branch worktree it is the tree the worktree links
 *  back to. A carrier's declared `root` must name a workspace, never a linked worktree: a reading
 *  scoped to a branch worktree is not a workspace measurement, and the four shipped measurement
 *  criteria refuse such a carrier BY NAME (`branch-scoped carrier root`, AC-982). Declaring
 *  `REPO_ROOT` here made this fixture green only where the suite happened to run in the main
 *  checkout, and red in every task worktree — the fixture must not depend on where it runs. */
const WORKSPACE_ROOT = path.dirname(
  execFileSync("git", ["-C", REPO_ROOT, "rev-parse", "--path-format=absolute", "--git-common-dir"], {
    encoding: "utf8",
  }).trim(),
);

/** The real blob id of the producer, so the SHIPPED AC-973 criterion's producer-binding clause is
 *  satisfied by THIS checkout (⛔ not stubbed: a stubbed binding makes AC-973 exit 3, and a criterion
 *  that never reaches its verdict reds this whole file for the wrong reason). */
function producerSha() {
  return execFileSync("git", ["-C", REPO_ROOT, "hash-object", "plugin/scripts/throughput-ab.ts"], {
    encoding: "utf8",
  }).trim();
}

/** A carrier document with what the two guardrail-decided criteria read: the bound pairs + verdicts,
 *  the candidate window, the producer binding, and a goal-level conclusion whose
 *  `guardrailViolations` reconciles with the verdicts (AC-986's own reading). */
function carrierDoc({ breach, guardrailsEvaluated = true, contradictedAchieved = ["AC-973"], goalFacts = [] }) {
  const guardrails = guardrailsBlock({ breach, evaluated: guardrailsEvaluated });
  const goalOutcome = buildGoalOutcome({
    root: REPO_ROOT,
    goalFacts,
    mainMetricEvaluated: true,
    baselineRate: BASELINE_RATE,
    bootstrap: BOOTSTRAP,
    guardrails,
    contradictedAchieved: { evaluated: true, ids: contradictedAchieved, detail: null },
  });
  return {
    schema: "quay.goal918-throughput-ab",
    evaluated: true,
    // Scoped to the WORKSPACE (AC-982): a carrier that declares a linked worktree as its root is a
    // branch-scoped reading, and the criteria refuse it instead of judging it. The producer identity
    // is then read where it was actually measured — this checkout — which is exactly what the
    // declared `producerRoot` exists for (without it the criteria would hash the workspace's copy,
    // a different blob on any branch worktree).
    root: WORKSPACE_ROOT,
    producerBinding: {
      producerPath: "plugin/scripts/throughput-ab.ts",
      producerSha: producerSha(),
      producerRoot: REPO_ROOT,
    },
    candidate: { evaluated: true, windowStart: WINDOW.start, windowEnd: WINDOW.end },
    guardrails,
    goalOutcome,
  };
}

/** A goal-AC fact carrying a criterion, shaped like `readGoalAcFactsSync`'s own rows. */
const fact = (id, { status = "achieved", goal = GOAL_ID, criterion = null } = {}) => ({
  id,
  goal,
  status,
  criterion,
});

const GUARDRAIL_CRITERION = `node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));if(!d.guardrails.evaluated)process.exit(3)"`;
const CARRIER_CRITERION = `node -e "JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'))"`;
/** The CONSUMER shape (AC-987's shipped criterion): carries BOTH scope tokens — `guardrails` and the
 *  carrier path — and additionally reads the field the producer is computing. It must stay out of
 *  the candidate set, otherwise the reading it checks can never become measured. */
const CONSUMER_CRITERION = `node -e "const d=JSON.parse(require('fs').readFileSync('.quay/throughput-ab.json','utf8'));if(!d.guardrails.evaluated)process.exit(3);if(!Array.isArray(d.goalOutcome.contradictedAchieved))process.exit(3)"`;

// ── (a) the field is published at the goal level and notMet is NOT polluted ──────────────────────

test("(a) a measured reading is published as goalOutcome.contradictedAchieved and the achieved AC stays OUT of notMet", () => {
  const o = buildGoalOutcome({
    root: REPO_ROOT,
    goalFacts: [fact("AC-973"), fact("AC-986"), fact("AC-968", { status: "active" })],
    mainMetricEvaluated: true,
    baselineRate: BASELINE_RATE,
    bootstrap: BOOTSTRAP,
    guardrails: guardrailsBlock({ breach: true }),
    contradictedAchieved: { evaluated: true, ids: ["AC-973"], detail: null },
  });

  assert.equal(o.evaluated, true, `premise: the conclusion is evaluated (${o.reason})`);
  assert.deepEqual(o.contradictedAchieved, ["AC-973"], "the goal-level conclusion must NAME the refuted achieved AC");
  assert.deepEqual(o.notMet, ["AC-968"], "notMet stays exactly the status:active set");
  assert.equal(o.notMet.includes("AC-973"), false, "⛔ a refuted ACHIEVED AC must never be folded into notMet (⑤d would read it as staleness)");
  assert.equal(o.inputs.contradictedAchievedDetail, null, "a measured reading carries no refusal detail");
  // The two goal-level readings are independent: the guardrail arms are still named.
  assert.deepEqual(o.guardrailViolations, Object.keys(BREACHES).filter((k) => BREACHES[k] === "fail").sort());
});

test("(a2) the reading survives BOTH refusal paths — a refused verdict cannot hide a refuted achieved AC", () => {
  const unreadable = buildGoalOutcome({
    root: REPO_ROOT,
    goalFacts: null,
    mainMetricEvaluated: true,
    baselineRate: BASELINE_RATE,
    bootstrap: BOOTSTRAP,
    guardrails: guardrailsBlock({ breach: true }),
    contradictedAchieved: { evaluated: true, ids: ["AC-973"], detail: null },
  });
  assert.equal(unreadable.evaluated, false, "premise: the AC set was unreadable");
  assert.deepEqual(unreadable.contradictedAchieved, ["AC-973"], "the independent reading stays published");

  const coarse = buildGoalOutcome({
    root: REPO_ROOT,
    goalFacts: [fact("AC-968", { status: "active" })],
    mainMetricEvaluated: false,
    baselineRate: null,
    bootstrap: { evaluated: false },
    guardrails: guardrailsBlock({ breach: true }),
    contradictedAchieved: { evaluated: true, ids: ["AC-973"], detail: null },
  });
  assert.equal(coarse.evaluated, false, "premise: the main metric was not evaluated");
  assert.deepEqual(coarse.contradictedAchieved, ["AC-973"], "a not-evaluated verdict must not erase the quality-side reading");
});

// ── (b) three-state: null ≠ [] ────────────────────────────────────────────────────────────────────

test("(b) unmeasured ⇒ null + a named detail; measured-none ⇒ []; an omitted reading is null, never []", () => {
  const measuredNone = buildGoalOutcome({
    root: REPO_ROOT,
    goalFacts: [fact("AC-968", { status: "active" })],
    mainMetricEvaluated: true,
    baselineRate: BASELINE_RATE,
    bootstrap: BOOTSTRAP,
    guardrails: guardrailsBlock({ breach: false }),
    contradictedAchieved: { evaluated: true, ids: [], detail: null },
  });
  assert.deepEqual(measuredNone.contradictedAchieved, [], "a measured set with no refuted AC is the EMPTY array");

  const unmeasured = buildGoalOutcome({
    root: REPO_ROOT,
    goalFacts: [fact("AC-973")],
    mainMetricEvaluated: true,
    baselineRate: BASELINE_RATE,
    bootstrap: BOOTSTRAP,
    guardrails: guardrailsBlock({ breach: true }),
    contradictedAchieved: { evaluated: false, ids: null, detail: "AC-973: criterion timed out" },
  });
  assert.equal(unmeasured.contradictedAchieved, null, "an unmeasured set must not borrow the empty array's shape");
  assert.match(String(unmeasured.inputs.contradictedAchievedDetail), /AC-973/);

  const omitted = buildGoalOutcome({
    root: REPO_ROOT,
    goalFacts: [fact("AC-973")],
    mainMetricEvaluated: true,
    baselineRate: BASELINE_RATE,
    bootstrap: BOOTSTRAP,
    guardrails: guardrailsBlock({ breach: true }),
  });
  assert.equal(omitted.contradictedAchieved, null, "a caller that did not measure the reading publishes null");
  assert.ok(
    String(omitted.inputs.contradictedAchievedDetail).length >= 8,
    "the unmeasured state carries a substantive named reason",
  );
});

// ── (c) the scope is structural ──────────────────────────────────────────────────────────────────

test("(c) candidates = achieved ∧ GOAL-918 ∧ criterion decided by THIS carrier's guardrail block", () => {
  const candidates = selectContradictedAchievedCandidates([
    fact("AC-973", { criterion: GUARDRAIL_CRITERION }),
    fact("AC-986", { criterion: CARRIER_CRITERION }),
    // An ACTIVE AC is not a claim of achievement — the refutation question does not apply to it.
    fact("AC-990", { status: "active", criterion: GUARDRAIL_CRITERION }),
    // A sibling goal's AC is not this goal-level conclusion's business.
    fact("AC-900", { goal: "GOAL-919", criterion: GUARDRAIL_CRITERION }),
    // No criterion ⇒ nothing to run (the goal store reports that as its own `no-criterion` kind).
    fact("AC-901", { criterion: null }),
    // Names the guards but does NOT read this carrier ⇒ not evidence about this document.
    fact("AC-902", { criterion: `node -e "console.log('guardrails')"` }),
    // THE READING'S OWN CONSUMER — AC-987's shipped shape: achieved, names the guards, reads the
    // carrier, AND reads the field this build produces. The token pair alone would select it, but
    // running it here judges a draft whose `contradictedAchieved` is still the null being computed
    // (its exit 3 ⇒ evaluated:false ⇒ the field stays null ⇒ exit 3 forever). Self-reference, not
    // an id special-case: any criterion naming the produced field is downstream of the reading.
    fact("AC-987", { criterion: CONSUMER_CRITERION }),
  ]);
  assert.deepEqual(
    candidates.map((c) => c.id),
    ["AC-973"],
    "only the achieved GOAL-918 AC whose criterion names the guardrail block AND reads the carrier is judged",
  );

  assert.deepEqual(selectContradictedAchievedCandidates(null), [], "an unreadable AC set selects nothing to run");
});

// ── (d) the reading is MEASURED through the shipped criteria ─────────────────────────────────────

/** The real criterion text of a goal record — read through the producer's OWN reader (the shipped
 *  YAML parse), ⛔ never a copy of the command and ⛔ not a second directory scan in this test. */
function criterionOf(id) {
  const facts = readGoalAcFactsSync(REPO_ROOT);
  assert.ok(facts !== null, "premise: the checkout's goals/ is readable");
  const fact = facts.find((f) => f.id === id);
  assert.ok(fact, `no goal record for ${id} under ${GOALS_DIR}`);
  assert.equal(typeof fact.criterion, "string", `${id} must carry a criterion command`);
  return fact.criterion;
}

/** The REAL goal records this reading is about, as the producer reads them, narrowed to the two the
 *  guardrail scope selects (the other 23 achieved GOAL-918 ACs are not decided by this carrier). */
function shippedGuardrailCandidates() {
  const facts = readGoalAcFactsSync(REPO_ROOT);
  assert.ok(facts !== null, "premise: the checkout's goals/ is readable");
  const selected = selectContradictedAchievedCandidates(facts).map((f) => f.id);
  assert.deepEqual(selected, ["AC-973", "AC-986"], `the shipped scope must be exactly the two guardrail-decided ACs, got ${selected.join(",")}`);
  return facts;
}

test("(d) the shipped criteria DECIDE the reading: the refuted achieved AC is named, the passing one is not", () => {
  const facts = shippedGuardrailCandidates();
  const breached = evaluateContradictedAchieved({ root: REPO_ROOT, facts, doc: carrierDoc({ breach: true }) });
  assert.equal(breached.evaluated, true, `premise: the reading was measured (${breached.detail})`);
  assert.deepEqual(
    breached.ids,
    ["AC-973"],
    "AC-973's own criterion exits 1 against the breached carrier; AC-986's exits 0 (the conclusion names the arms) — so it is ⛔ NOT refuted",
  );

  // NEGATIVE CONTROL — the same achieved ACs against a carrier whose bounds hold: nothing is refuted.
  const inside = evaluateContradictedAchieved({ root: REPO_ROOT, facts, doc: carrierDoc({ breach: false }) });
  assert.equal(inside.evaluated, true, `premise: the reading was measured (${inside.detail})`);
  assert.deepEqual(inside.ids, [], "an unbreached carrier refutes no achieved AC — the set must be empty, not the last reading");

  // NEGATIVE CONTROL — an unmeasurable carrier is NOT "no refutation" (硬规则 3b).
  const unmeasurable = evaluateContradictedAchieved({
    root: REPO_ROOT,
    facts,
    doc: carrierDoc({ breach: true, guardrailsEvaluated: false }),
  });
  assert.equal(unmeasurable.evaluated, false, "a criterion that could not judge the carrier must not answer evaluated:true");
  assert.equal(unmeasurable.ids, null, "⛔ never [] — 'we could not measure' is not 'we measured and found none'");
  assert.match(String(unmeasurable.detail), /AC-973|AC-986/);
});

test("(d2) the measured reading composes into the goal-level conclusion AC-987 reads", () => {
  const facts = shippedGuardrailCandidates();
  const guardrails = guardrailsBlock({ breach: true });
  const reading = evaluateContradictedAchieved({
    root: REPO_ROOT,
    facts,
    doc: carrierDoc({ breach: true }),
  });
  const o = buildGoalOutcome({
    root: REPO_ROOT,
    goalFacts: [fact("AC-973"), fact("AC-986"), fact("AC-968", { status: "active" }), fact("AC-987", { status: "active" })],
    mainMetricEvaluated: true,
    baselineRate: BASELINE_RATE,
    bootstrap: BOOTSTRAP,
    guardrails,
    contradictedAchieved: reading,
  });
  assert.deepEqual(o.contradictedAchieved, ["AC-973"]);
  assert.deepEqual(o.notMet, ["AC-968", "AC-987"]);
});

// ── (e) the SHIPPED AC-987 criterion: green on the reading, red when the field is emptied ─────────

/** Write `goals/<id>.md` for a fixture store. The criterion text is the SHIPPED one (quoted as a
 *  YAML double-quoted scalar) so `quay goal show` — which the criterion itself calls — answers with
 *  the real command, not a restatement of it. */
function writeGoalRecord(dir, { id, status, goal, criterion }) {
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    path.join(dir, `${id}.md`),
    `---\nid: ${id}\ntitle: fixture ${id}\nstatus: ${status}\nkind: criterion\ngoal: ${goal}\ncriterion: ${JSON.stringify(criterion)}\n---\nfixture body\n`,
  );
}

/** A root the SHIPPED AC-987 criterion can run in: the carrier fixture, a goal store holding the
 *  achieved ACs it must re-measure, and the repo's own CLI/provider modules (`quay goal show`) plus
 *  the workspace config — symlinked, never copied. */
function criterionWorkspace(doc) {
  const root = tmp("goal-outcome-contradicted-achieved-");
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(path.join(root, ".quay", "throughput-ab.json"), JSON.stringify(doc));
  for (const name of ["packages", "node_modules", "plugin"]) {
    fs.symlinkSync(path.join(REPO_ROOT, name), path.join(root, name));
  }
  fs.symlinkSync(path.join(REPO_ROOT, ".quay", "config.yml"), path.join(root, ".quay", "config.yml"));
  writeGoalRecord(path.join(root, "goals"), {
    id: "AC-973",
    status: "achieved",
    goal: GOAL_ID,
    criterion: criterionOf("AC-973"),
  });
  writeGoalRecord(path.join(root, "goals"), {
    id: "AC-986",
    status: "achieved",
    goal: GOAL_ID,
    criterion: criterionOf("AC-986"),
  });
  writeGoalRecord(path.join(root, "goals"), {
    id: "AC-987",
    status: "active",
    goal: GOAL_ID,
    criterion: criterionOf("AC-987"),
  });
  return root;
}

function runCriterion(criterion, root) {
  const r = spawnSync(criterion, { cwd: root, shell: true, encoding: "utf8" });
  return { code: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

test("(e) AC-987's shipped criterion: exit 0 on the named reading, exit 1 when it omits AC-973, exit 3 when unmeasured", () => {
  const criterion = criterionOf("AC-987");

  // GREEN — the producer's own output for this carrier.
  const greenRoot = criterionWorkspace(carrierDoc({ breach: true, contradictedAchieved: ["AC-973"] }));
  const green = runCriterion(criterion, greenRoot);
  assert.equal(green.code, 0, `the re-anchored criterion must reconcile the producer output: ${green.stderr}`);
  const reading = JSON.parse(green.stdout);
  assert.equal(reading.achievedJudged, 2, "both guardrail-decided achieved ACs were re-measured");
  assert.deepEqual(reading.contradictedAchieved, ["AC-973"]);

  // RED (negative control) — the field present but omitting the refuted AC. This is the pre-fix
  // shape's successor: the conclusion no longer names what the carrier refutes.
  const omitRoot = criterionWorkspace(carrierDoc({ breach: true, contradictedAchieved: [] }));
  const omit = runCriterion(criterion, omitRoot);
  assert.equal(omit.code, 1, "a field that omits the refuted achieved AC MUST fail AC-987");
  assert.match(omit.stderr, /AC-973/);
  assert.match(omit.stderr, /contradictedAchieved/);

  // RED (negative control) — the wrong fix: the refuted ACHIEVED AC folded into notMet instead.
  const misrouted = carrierDoc({ breach: true, contradictedAchieved: [] });
  misrouted.goalOutcome.notMet = ["AC-973"];
  const misroutedRoot = criterionWorkspace(misrouted);
  const folded = runCriterion(criterion, misroutedRoot);
  assert.notEqual(folded.code, 0, "folding a refuted ACHIEVED AC into contravening notMet must not turn the criterion green");

  // NOT-EVALUATED (硬规则 3b) — the field was never measured: the criterion refuses to judge rather
  // than reading the absence as "nothing is refuted".
  const unmeasured = carrierDoc({ breach: true });
  unmeasured.goalOutcome.contradictedAchieved = null;
  const unmeasuredRoot = criterionWorkspace(unmeasured);
  const notMeasured = runCriterion(criterion, unmeasuredRoot);
  assert.equal(notMeasured.code, 3, "an unmeasured field is NOT-EVALUATED, never a pass");
  assert.match(notMeasured.stderr, /contradictedAchieved/);
});

// ── (f) ⑤d is untouched: notMet is still the live active set ─────────────────────────────────────

test("(f) ⑤d reads `match` (zero force) on the promoted block even while contradictedAchieved is non-empty", () => {
  const root = tmp("goal-outcome-contradicted-achieved-fived-");
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
  const ACTIVE = ["AC-968", "AC-987"];
  for (const id of ACTIVE) writeGoalRecord(path.join(root, "goals"), { id, status: "active", goal: GOAL_ID, criterion: CARRIER_CRITERION });
  writeGoalRecord(path.join(root, "goals"), { id: "AC-973", status: "achieved", goal: GOAL_ID, criterion: GUARDRAIL_CRITERION });

  const doc = carrierDoc({
    breach: true,
    contradictedAchieved: ["AC-973"],
    goalFacts: [...ACTIVE.map((id) => fact(id, { status: "active" })), fact("AC-973")],
  });
  const carrierSet = readCarrierGoalOutcomeAcSet(doc);
  const activeNow = readActiveGoalAcIds(root, GOAL_ID);
  assert.deepEqual(activeNow, ACTIVE, "the live active set is read from the same facts the producer publishes");
  assert.equal(
    classifyGoalOutcomeAcSet(carrierSet, activeNow),
    "match",
    "the block's notMet is the live active set ⇒ ⑤d is current (a refuted ACHIEVED AC is NOT a set change)",
  );
  assert.equal(goalOutcomeAcSetForcesRemeasure("match"), false, "⛔ no re-measure is forced by the new field");
  // The positive control: the SAME field, folded into notMet, would have forced a re-measure.
  const folded = { ...doc, goalOutcome: { ...doc.goalOutcome, notMet: [...ACTIVE, "AC-973"] } };
  assert.equal(classifyGoalOutcomeAcSet(readCarrierGoalOutcomeAcSet(folded), activeNow), "mismatch");
  assert.equal(goalOutcomeAcSetForcesRemeasure("mismatch"), true);
});
