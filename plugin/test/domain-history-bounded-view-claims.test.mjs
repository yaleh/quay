// @test-group engine
// plugin/test/domain-history-bounded-view-claims.test.mjs — A BOUNDED VIEW IS NOT THE CORPUS
// (task gap-domain-history-bounded-view-claims; GOAL-932).
//
// ── WHAT THIS FILE SETTLES ──────────────────────────────────────────────────────────────────────
// An independent semantic review of two PUBLISHED reports — quay-cohort
// `rep-20261231T155436Z-901771` and wesep-js `rep-20261231T161814Z-6139cd` — found 7 adverse items
// while every validator was green and every citation resolved byte-exactly. Both root causes are the
// same mistake, and neither is a false citation:
//
//   · TRUNCATED SECTION EXCERPTS. `task-prompts.ts#TASK_SECTION_EXCERPT_CHARS` (600) prints each
//     section as a PREFIX and marks it `excerptTruncated: true` — but nothing told the reply what a
//     prefix IS. The wesep report asserts a frozen Verification section 「is cut at 1855 chars … so
//     the record never states the AC4 exit code, the parity deltas … or whether browser-parity.json
//     was written」. That section is a COMPLETE 1854 chars and states all three: the report mistook
//     its own window for the corpus.
//   · BOUNDED FACT PRINT. `FACT_PRINT_LIMIT` (24) prints at most 24 rows per family while the
//     family's `recordCount` is printed beside them (quay-cohort: goal 512 / commit 200 / event 114 /
//     attempt 42 / session-ref 31). Replies then state EXACT counts read off the sample as if they
//     were the corpus total: 「five attempts, three of them non-landed or failed」 for a frozen
//     four-of-five, 「Four landed attempts … two failed」 for a frozen three-of-four.
//
// The repair is TWO RULES in the SHARED rule set (`COMPACT_RULES`, printed by the UNIT and the
// GLOBAL prompt alike) plus the identity move that makes a v9-cached shard unservable as a v10
// reading (硬规则 3b). ⛔ No validator was weakened and no window was widened: what moved is what the
// reply is TOLD about the material, not the material's size. See
// `plugin/test/domain-history-compact-answer.test.mjs` arm 17 for the identity move itself.
//
// Three arms, each of which can be FALSE:
//
//  1 ARM TRUNCATED-IS-MARKED   a REAL unit prompt over a corpus whose section EXCEEDS the window
//                              prints that section with `excerptTruncated: true`, prints a genuine
//                              PREFIX of it (a marker the frozen record DOES state is not visible in
//                              the window), AND states the rule that forbids reading the window as
//                              the whole record.
//  2 ARM COUNT-RULE-PRESENT    over a corpus whose fact family EXCEEDS `FACT_PRINT_LIMIT`: the
//                              printed block carries the family's `recordCount`, prints FEWER rows
//                              than that count (so counting the rows gives the WRONG number), and
//                              the prompt states the count-from-`recordCount` rule.
//  3 ARM RULE-CANNOT-BE-ABSENT THE NEGATIVE CONTROL — the SAME predicate (arm 1's and arm 2's
//                              assertion function) run over the SAME prompt with the two rule lines
//                              STRIPPED must FAIL. ⛔ This is not decoration: the prompt's own HEADER
//                              still carries `"excerptTruncated": true` and `"recordCount"`, so a
//                              predicate demoted to a whole-prompt substring search would still pass
//                              on the stripped prompt — arm 3 is the reading that catches that.
//
// ⛔ No test spawns a model, invokes a build, or writes to the repository: the corpus is frozen into
// an isolated mkdtemp workspace, and every prompt is the bytes the shipping builder produces.
//
// Run: bash scripts/test.sh plugin/test/domain-history-bounded-view-claims.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const S = await import(mod("packages/quay/src/report/report-service.ts"));

const NOW = () => new Date("2026-12-31T00:00:00.000Z");
/** ONE unit over BOTH rows: the truncated section must be INSIDE the unit whose prompt is judged. */
const BATCH = 8;

/** THE MARKER the frozen record DOES state, placed deliberately PAST the section window. It is the
 *  shape of the wesep defect — 「the record never states the AC4 exit code」 about a record that
 *  states it — reduced to a string a machine can check. */
const LATE_MARKER = "AC4 exit code 0; browser-parity.json WAS written; parity deltas 0.00 on both viewports";

/** A `## Plan` LONGER than `TASK_SECTION_EXCERPT_CHARS`, with `LATE_MARKER` on its last line. The
 *  filler is ordinary recorded prose (⛔ not a marker repetition): the window must cut MID-RECORD,
 *  which is where the published report read 「cut at 1855 chars」. */
const FILLER_STEPS = 14;
const LONG_PLAN = [
  "The verification transcript, in the order the commands ran.",
  ...Array.from(
    { length: FILLER_STEPS },
    (_, index) => `step ${index + 1}: a recorded line of the verification transcript, long enough that the printed window cannot reach the end of the section.`,
  ),
  LATE_MARKER,
].join("\n");

const ROWS = [
  {
    id: "bounded-alpha",
    title: "the row whose facts overflow the print limit",
    status: "done",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1108",
    body: [
      "## Proposal",
      "bounded-alpha is the row the fact family hangs off, so the printed fact rows are a slice.",
      "",
      "## Plan",
      "The plan names no second mechanism; the frozen body is the only material.",
      "",
      "## Acceptance Criteria",
      "- [x] the row is frozen with citable sections.",
      "",
    ].join("\n"),
  },
  {
    id: "bounded-beta",
    title: "the row carrying a section past the window",
    status: "todo",
    labels: ["gap", "witness"],
    dependsOn: ["bounded-alpha"],
    goalAc: "AC-1108",
    body: [
      "## Proposal",
      "bounded-beta carries a Plan section longer than the window the prompt prints.",
      "",
      "## Plan",
      LONG_PLAN,
      "",
      "## Acceptance Criteria",
      "- [x] the Plan section is longer than the printed window.",
      "",
    ].join("\n"),
  },
];

function makeWorkspace() {
  const root = makeTmpDir("bounded-view-claims");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    ["providers:", "  native:", "    enabled: true", `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`, `    tasks_dir: "${path.join(root, "tasks")}"`, ""].join("\n"),
    "utf8",
  );
  return root;
}

function freezeBound(root) {
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root,
    provider: "native",
    tasks: ROWS.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      labels: [...row.labels],
      depends_on: [...row.dependsOn],
      goal_ac: row.goalAc,
      body: row.body,
    })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: NOW,
  });
  assert.equal(frozen.ok, true, `the snapshot freeze refused: ${JSON.stringify(frozen).slice(0, 600)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root, now: NOW });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the plan did not bind: ${JSON.stringify(bound).slice(0, 600)}`);
  return bound.snapshot;
}

/** The prompt's own header — everything above the INSTRUCTIONS block, parsed as the JSON the model
 *  is given. ⛔ Never a re-derivation: the arms read the bytes the prompt ACTUALLY prints. */
function headerOf(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  assert.notEqual(cut, -1, "the shipped prompt does not carry its INSTRUCTIONS block");
  return JSON.parse(prompt.slice(0, cut));
}

/** The token this prompt bound for one frozen task id, read OUT OF ITS OWN `catalog.refs` block. */
function taskTokenOf(header, taskId) {
  const hit = (header.catalog?.refs ?? []).find((entry) => entry.kind === "task" && entry.taskId === taskId);
  assert.ok(hit, `the printed catalog carries no task token for ${JSON.stringify(taskId)}`);
  return hit.ref;
}

// ── the frozen FACT bundle ──────────────────────────────────────────────────────────────────────
//
// ONE family with MORE facts than `FACT_PRINT_LIMIT`, EVERY one of them naming the unit's own task —
// so the unit prompt selects all of them and can only PRINT the cap. That is the exact shape of the
// quay-cohort report's error (event 114 printed as 24 rows, `recordCount` 114 printed beside it).
// The size is DERIVED from the shipping constant, so the arm can never silently stop testing the
// bound it names.
const LIMIT = TP.FACT_PRINT_LIMIT;
const FAMILY_SIZE = LIMIT + 5;

/** A fact in the SHIPPING `GoalFact` shape the projection reads: `taskLinks` is what makes a fact
 *  belong to a task (and therefore what a unit prompt selects and prints). */
function factOf(factId, taskIds) {
  const raw = JSON.stringify({ fact: factId, source: "goal" });
  return {
    factId,
    source: "goal",
    raw,
    rawHash: crypto.createHash("sha256").update(raw).digest("hex"),
    recordKind: "criterion",
    title: factId,
    status: "active",
    parentGoal: "GOAL-932",
    criterionHash: null,
    taskLinks: taskIds.map((taskId) => ({ taskId, basis: "task-goal-ac-field" })),
    statusLog: [],
  };
}

const FACTS_BUNDLE = {
  schema: "quay-domain-facts/v1",
  producer: "quay-domain-facts/v1",
  workspaceScope: "local",
  selectedTaskIds: ROWS.map((row) => row.id),
  observedThrough: null,
  generatedAt: "2026-12-31T00:00:00.000Z",
  factsHash: "c".repeat(64),
  families: [{
    source: "goal",
    state: "evaluated-nonzero",
    recordCount: FAMILY_SIZE,
    omitted: null,
    familyDigest: "d".repeat(64),
    observedThrough: null,
    diagnostics: [],
    items: Array.from({ length: FAMILY_SIZE }, (_, index) => factOf(`g${String(index).padStart(2, "0")}`, ["bounded-alpha"])),
  }],
};

/** ONE real run of the shipping path up to the prompts this file judges. Memoized: the freeze is
 *  deterministic and every arm must read the SAME bytes. */
let WITNESS = null;
function witness() {
  if (WITNESS !== null) return WITNESS;
  const root = makeWorkspace();
  const snapshot = freezeBound(root);
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null };
  // The TASK half is a real freeze; the FACT half goes through the shipping projection
  // (`corpusFactsOf`) of a bundle in the shipping shape, so the corpus the prompts read is the
  // corpus the codec verifies — ⛔ not a hand-shaped `CorpusFacts`.
  const facts = TP.corpusFactsOf(FACTS_BUNDLE);
  assert.notEqual(facts, null, "the fact bundle did not project into a corpus");
  const corpus = { ...TP.buildTaskCorpus(snapshot, observedAt), facts };
  assert.notEqual(corpus.facts, null, "the corpus carries no facts — the count arm would be vacuous");

  const built = TA.createTaskDomainAnalyzer({ snapshot, answerProtocol: "compact" });
  assert.equal(built.ok, true, `the compact analyzer refused to construct: ${JSON.stringify(built).slice(0, 600)}`);
  const frozenInput = built.value.buildFrozenInput(S.domainSnapshotFrozenSource(snapshot));
  assert.equal(frozenInput.ok, true, `the frozen input did not build: ${JSON.stringify(frozenInput).slice(0, 600)}`);
  const inputHash = frozenInput.value.inputHash;

  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), BATCH);
  assert.equal(units.length, 1, `the witness needs ONE unit over both rows, the plan made ${units.length}`);
  const unit = units[0];

  const unitPrompt = CA.compactUnitPrompt({ unit, corpus, inputHash });
  const unitHeader = headerOf(unitPrompt);
  // The GLOBAL prompt, built the way a plan-time estimate builds it (`answer: null` — ⛔ not a model
  // call). It prints the SAME shared rule set, which is the claim the version move rests on.
  const synthPrompt = CA.compactSynthesisPrompt({ corpus, inputHash, units: [{ unitId: unit.unitId, taskIds: [...unit.taskIds], answer: null }] });

  WITNESS = { root, snapshot, corpus, inputHash, unit, unitPrompt, unitHeader, synthPrompt };
  return WITNESS;
}

// ══ THE PREDICATE ══════════════════════════════════════════════════════════════════════════════

/** Returns the problems a prompt's RULES have with the two bounded-view statements; `[]` ⇔ both are
 *  stated as RULES. Arm 1 and arm 2 each require `[]` for the rule they own; arm 3 requires a
 *  NON-EMPTY result on a stripped prompt — ONE function, three readings, so no arm can drift into a
 *  predicate of its own.
 *
 *  Read BY POSITION (硬规则 2): only lines of the INSTRUCTIONS block that BEGIN with `- ` count as a
 *  rule. ⛔ A phrase occurring anywhere else does not, and it DOES occur elsewhere — this prompt's
 *  header prints `"excerptTruncated": true` on the truncated section and `"recordCount"` on the fact
 *  family. Arm 3 is the measurement that keeps this distinction real. */
function boundedViewRuleProblems(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  if (cut === -1) return ["the prompt carries no INSTRUCTIONS block"];
  const rules = prompt.slice(cut).split("\n").filter((line) => line.startsWith("- "));
  assert.ok(rules.length > 0, "the INSTRUCTIONS block carries no rule line at all — the predicate would be vacuous");

  const problems = [];
  const requireRule = (label, predicate) => {
    if (!rules.some(predicate)) problems.push(label);
  };
  // ── the TRUNCATED-SECTION rule: names the marker, says PREFIX, forbids the negative existential,
  // and names the honest reading.
  const truncated = (rule) => rule.includes("excerptTruncated");
  requireRule("no rule names the `excerptTruncated` marker", truncated);
  requireRule("no rule says a truncated section is a PREFIX", (rule) => truncated(rule) && /prefix/i.test(rule));
  requireRule(
    "no rule forbids the negative existential (「the record does not say X」) about a truncated section",
    (rule) => truncated(rule) && /does not say|never states|omits|does not contain/i.test(rule),
  );
  requireRule("no rule names the honest reading of not-visible (`null`)", (rule) => truncated(rule) && /\bnull\b/.test(rule));

  // ── the FACT-COUNT rule: names `recordCount`, forbids counting the printed rows, and says a
  // family may print FEWER rows than its count.
  const counted = (rule) => rule.includes("recordCount");
  requireRule("no rule names the family's `recordCount`", counted);
  requireRule("no rule forbids counting the printed fact rows", (rule) => counted(rule) && /never count the rows/i.test(rule));
  requireRule("no rule says a family may print FEWER rows than its count", (rule) => counted(rule) && /fewer/i.test(rule));
  return problems;
}

/** The same prompt with EVERY bounded-view RULE LINE removed — the shape of the v9 prompt this repair
 *  replaces. ⛔ Enumerated, not best-effort (硬规则 3): it ASSERTS the exact number of lines removed, so
 *  a rule reworded into two lines cannot silently make the control empty.
 *
 *  ⚠️ THREE lines as of v12 (task gap-domain-history-truncated-citation-must-declare-prefix), and each
 *  selector names its rule by the rule's OWN sentence rather than by a marker it merely mentions: the
 *  v12 DECLARATION rule also names `excerptTruncated` and `prefix`, and it must be stripped HERE too —
 *  this control's claim is 「the predicate fails on a prompt that states NOTHING about the boundary」,
 *  and leaving one boundary rule in place would quietly weaken it to 「fails on a prompt that states
 *  SOME of it」. */
function promptWithoutBoundedViewRules(prompt) {
  const lines = prompt.split("\n");
  const isTruncatedRule = (line) => line.startsWith("- ") && line.includes("excerptTruncated") && /never report that the record does not say/i.test(line);
  const isCountRule = (line) => line.startsWith("- ") && line.includes("recordCount") && /never count the rows/i.test(line);
  const isDeclarationRule = (line) => line.startsWith("- ") && line.includes("excerptTruncated") && line.includes("readPrefix");
  const removed = lines.filter((line) => isTruncatedRule(line) || isCountRule(line) || isDeclarationRule(line));
  assert.equal(removed.length, 3, `expected exactly the 3 bounded-view rule lines, found ${removed.length}: ${JSON.stringify(removed)}`);
  return lines.filter((line) => !(isTruncatedRule(line) || isCountRule(line) || isDeclarationRule(line))).join("\n");
}

// ══ 1. A SECTION PAST THE WINDOW IS PRINTED AS A PREFIX ═══════════════════════════════════════

test("1 ARM TRUNCATED-IS-MARKED: a section past the window is printed as a marked PREFIX, and the prompt forbids reading it as the record", () => {
  const w = witness();
  const window = TP.TASK_SECTION_EXCERPT_CHARS;

  const row = w.unitHeader.tasks.find((task) => task.ref === taskTokenOf(w.unitHeader, "bounded-beta"));
  assert.ok(row, "the unit prompt prints no row for bounded-beta");
  const truncated = row.sections.filter((section) => section.excerptTruncated === true);
  assert.equal(truncated.length, 1, `bounded-beta prints ${truncated.length} truncated section(s), not 1: ${JSON.stringify(row.sections.map((s) => [s.heading, s.excerptTruncated]))}`);
  const section = truncated[0];
  assert.equal(section.heading, "Plan", `the truncated section is ${JSON.stringify(section.heading)}, not the long Plan section`);

  // ── (a) the printed excerpt is a REAL PREFIX of a longer frozen section ────────────────────────
  assert.ok(section.chars > window, `the section is ${section.chars} chars — it does not exceed the ${window}-char window, so this arm proves nothing`);
  assert.equal(section.excerpt.length, window, `the printed excerpt is ${section.excerpt.length} chars, not the ${window}-char window`);
  assert.ok(section.excerpt.length < section.chars, "the excerpt is not shorter than the section it was cut from");

  // ── (b) THE DECISIVE READING: what the record DOES state, the window does NOT show ─────────────
  // This is the wesep defect in one pair: 「the record never states the AC4 exit code」 about a
  // record whose own bytes carry it, one window past where the reply stopped reading.
  const frozenBody = w.corpus.byId.get("bounded-beta").body;
  assert.ok(frozenBody.includes(LATE_MARKER), "the fixture lost its own defect shape — the frozen body no longer states the late marker");
  assert.ok(frozenBody.indexOf(LATE_MARKER) > window, `the late marker sits at char ${frozenBody.indexOf(LATE_MARKER)}, inside the ${window}-char window — the arm would not test a truncation`);
  assert.equal(section.excerpt.includes(LATE_MARKER), false, "the printed window already shows the late marker — the truncation this arm measures did not happen");

  // ── (c) …and the prompt says what a window IS ──────────────────────────────────────────────────
  assert.deepEqual(boundedViewRuleProblems(w.unitPrompt), [], `the shipped UNIT prompt does not state the bounded-view rules:\n${boundedViewRuleProblems(w.unitPrompt).join("\n")}`);
  // the rule reaches BOTH passes — the whole reason the version label had to move for both
  assert.deepEqual(boundedViewRuleProblems(w.synthPrompt), [], `the shipped GLOBAL prompt does not carry the SAME rule set:\n${boundedViewRuleProblems(w.synthPrompt).join("\n")}`);
  assert.equal(CA.COMPACT_PROMPT_VERSION, "quay-domain-history-task-prompt/v12",
    "the rule set moved, so the prompt identity must have moved with it (硬规则 3b)");
});

// ══ 2. A FACT FAMILY PRINTS FEWER ROWS THAN ITS COUNT ═════════════════════════════════════════

test("2 ARM COUNT-RULE-PRESENT: a family larger than the print limit prints its recordCount beside FEWER rows, and the prompt forbids counting the rows", () => {
  const w = witness();
  const family = (w.unitHeader.facts?.families ?? []).find((entry) => entry.source === "goal");
  assert.ok(family, `the unit prompt prints no fact family for "goal": ${JSON.stringify((w.unitHeader.facts?.families ?? []).map((entry) => entry.source))}`);

  // ── (a) the family is BIGGER than what the prompt may print, and it says so ───────────────────
  assert.equal(family.recordCount, FAMILY_SIZE, `the printed recordCount is ${family.recordCount}, not the frozen ${FAMILY_SIZE}`);
  assert.ok(FAMILY_SIZE > LIMIT, `the family is ${FAMILY_SIZE} facts, not more than the ${LIMIT}-fact print limit — this arm proves nothing`);
  assert.equal(family.printed, LIMIT, `the prompt printed ${family.printed} rows, not the ${LIMIT}-row cap`);
  assert.equal(family.facts.length, family.printed, `the printed block carries ${family.facts.length} rows but claims printed=${family.printed}`);
  assert.equal(family.total, FAMILY_SIZE, `the family's own size is ${family.total}, not the frozen ${FAMILY_SIZE}`);

  // ── (b) THE DECISIVE READING: counting the printed rows gives the WRONG number ────────────────
  // This is the quay-cohort defect in one pair: a count stated off the sample (「five attempts」 /
  // 「four landed」) where the frozen family says otherwise.
  assert.notEqual(family.facts.length, family.recordCount, `the printed rows happen to equal recordCount (${family.recordCount}) — a reply could count them and be right, so this arm would not test the trap`);
  const shortfall = family.recordCount - family.facts.length;
  assert.equal(shortfall, FAMILY_SIZE - LIMIT, `the shortfall is ${shortfall}, not ${FAMILY_SIZE - LIMIT} — the selection is not the prefix this arm assumes`);

  // ── (c) …and the prompt says where a count comes from ─────────────────────────────────────────
  assert.deepEqual(boundedViewRuleProblems(w.unitPrompt), [], `the shipped UNIT prompt does not state the bounded-view rules:\n${boundedViewRuleProblems(w.unitPrompt).join("\n")}`);
  assert.deepEqual(boundedViewRuleProblems(w.synthPrompt), [], `the shipped GLOBAL prompt does not carry the SAME rule set:\n${boundedViewRuleProblems(w.synthPrompt).join("\n")}`);
});

// ══ 3. THE PREDICATE IS NOT VACUOUS ═══════════════════════════════════════════════════════════

test("3 ARM RULE-CANNOT-BE-ABSENT: the SAME predicate FAILS on the same prompt with the two rule lines stripped", () => {
  const w = witness();
  const stripped = promptWithoutBoundedViewRules(w.unitPrompt);

  // ── (a) the material did NOT change — only the rules were removed ──────────────────────────────
  // ⛔ This is why the control is not decoration: the header still carries `"excerptTruncated": true`
  // and `"recordCount"`, so a predicate demoted to a whole-prompt substring search would PASS here.
  assert.ok(stripped.includes('"excerptTruncated": true'), "the stripped prompt lost the section marker — the control would fail for the wrong reason");
  assert.ok(stripped.includes('"recordCount"'), "the stripped prompt lost the family count — the control would fail for the wrong reason");
  assert.equal(stripped.length < w.unitPrompt.length, true, "the stripped prompt is not shorter than the shipped one");

  // ── (b) THE SAME FUNCTION now reports, and reports the RIGHT things ────────────────────────────
  const problems = boundedViewRuleProblems(stripped);
  assert.ok(problems.length > 0, "the predicate PASSED on a prompt with no bounded-view rule — it is vacuous (it would be green on the v9 prompt this task repairs)");
  assert.ok(problems.some((problem) => problem.includes("excerptTruncated")), `the predicate did not notice the missing truncated-section rule: ${JSON.stringify(problems)}`);
  assert.ok(problems.some((problem) => problem.includes("recordCount")), `the predicate did not notice the missing fact-count rule: ${JSON.stringify(problems)}`);
  assert.ok(problems.some((problem) => problem.includes("PREFIX") || problem.includes("prefix")), `the predicate did not notice the missing PREFIX statement: ${JSON.stringify(problems)}`);
  assert.ok(problems.some((problem) => problem.toLowerCase().includes("fewer")), `the predicate did not notice the missing FEWER-rows statement: ${JSON.stringify(problems)}`);

  // ── (c) …and the shipped prompt is the POSITIVE control for the same call ──────────────────────
  assert.deepEqual(boundedViewRuleProblems(w.unitPrompt), [], "the shipped prompt does not pass the predicate the stripped one fails — the two readings are not comparable");
  console.log(`# RULE-CANNOT-BE-ABSENT stripped → ${problems.length} problem(s); shipped → 0`);
});
