// @test-group engine
// plugin/test/domain-history-structured-claims.test.mjs — A NUMBER IS A CLAIM, AND A CLAIM CAN BE
// COUNTED (task gap-domain-history-structured-quantitative-claims; AC-1108).
//
// ── WHAT THE 2027-01-01 RE-REVIEW MEASURED (`rep-20270101T061738Z-852dd9`, prompt v11) ───────────
// 32 independently re-checked claims: 27 supported, 5 adverse. FOUR of the adverse ones were 「a
// number or a range written in prose」, and NONE of them was a misreading the model could be argued
// out of — each was an assertion no validator read at all:
//
//   1 `dev:contract-capabilities`        「**两次** attempt 在 step=suite 以 HARD RED 结束」
//                                        the record holds ONE; the other stopped at
//                                        `step=ac-precheck` and never reached the suite.
//   2 `dev:identity-legacy-report-compat` 「**五个**文件记为 shipped」 then listed SIX, and
//                                        `analyzer.ts` appears only in `## Touches`, never in the
//                                        shipped list.
//   3 `rel:c79eff9b93b26135`             「两个任务在**本 unit 之外**」 — both were inside it;
//                                        the out-of-unit count was 0.
//   4 `open:goal-commit-attempt-facts#2` 「该任务**不在本 unit** 的冻结材料里」 — it was one of the
//                                        ten frozen tasks and read `done`.
//
// In the SAME run the STRUCTURED claims checked to zero errors (311/311 citations, 9/9 `depends_on`
// directions, 60/60 mechanical open items, 10/10 statuses, 5/5 themes). The difference was not the
// model's ability — it was whether a judge read the assertion. So the number and the membership move
// into fields the codec compares against frozen material, and the report's sentence is RENDERED from
// those fields rather than copied out of the prose.
//
// ── THE ARMS, each of which can be FALSE ────────────────────────────────────────────────────────
//  1 ARM COUNT-MISMATCH-REFUSED  a count that disagrees with the frozen family is REFUSED by name,
//                                naming the family and BOTH numbers (the 「五个 … 六个」 shape).
//  2 ARM COUNT-MATCH-ACCEPTED    the SAME count, written as the frozen number, is ACCEPTED — the
//                                negative control: the judge must not refuse a true number.
//  3 ARM SCOPE-MISMATCH-REFUSED  an `inUnit` that disagrees with the frozen unit is REFUSED by name,
//                                naming the subject (the 「两个任务在本 unit 之外」 shape).
//  4 ARM SCOPE-MATCH-ACCEPTED    the frozen membership — BOTH directions, inside and outside — is
//                                ACCEPTED. The outside direction is the load-bearing half: a judge
//                                that simply refused every `inUnit: false` would pass arm 3 and be
//                                useless, and it is exactly the claim whose real answer was 0.
//  5 ARM RENDER-FROM-FIELDS      the report's sentence is generated from `counts`/`scope`: moving a
//                                NUMBER inside `counts` moves the rendered text, and moving the SAME
//                                number inside the prose (`summary`/`note`) moves NOTHING. This is
//                                what makes 「不从散文复制」 a measurement rather than a promise.
//  6 ARM UNVERIFIABLE-IS-NOT-PASS  a family this run never collected, and a subject the corpus never
//                                froze, are refused as UNVERIFIABLE — ⛔ never as agreement and ⛔
//                                never as a mismatch (硬规则 3b: three states, not two).
//  7 ARM COMPACT-CARRIES-THE-CLAIM  the SHIPPED compact path carries the two families to the judge.
//                                The translator rebuilds the payload from an explicit key list, so an
//                                unlisted field is SILENTLY DROPPED — a reply could make any claim at
//                                all and the judge would never see it. Asserted end to end through
//                                `decodeCompactUnitAnswer`, ⛔ not by reading the translator's object.
//  8 ARM REFS-IS-NAMED           a count that still carries `refs` is refused BY NAME on BOTH paths,
//                                and the reason says a count is a FAMILY TOTAL. This is the arm the
//                                removed field is replaced by: the field may be GONE, but writing it
//                                must never be silently ignored (task gap-domain-history-counts-drop-refs).
//  9 ARM SHAPE-PRINTS-A-NUMBER   BOTH shipped shapes print a BARE number for a count and ⛔ never a
//                                quoted placeholder, and neither prints `refs` — the example and the
//                                judge must say the same thing, or obeying the example is refused.
//
// ⛔ TWO ARMS WERE DELETED BY THIS CHANGE (task gap-domain-history-counts-drop-refs), and they are
// removed because the field they witnessed no longer exists — ⛔ NOT because they were wrong:
//   • `ARM EMPTY-REFS-NAMED` (and the `answer-count-empty-refs` code with it): `refs: []` was a trap
//     only while `refs` was legal; with the field gone, an empty list and a full one are the same
//     defect and arm 8 names both.
//   • the SUBSET half of arm 2 and the UNFROZEN-REF half of arm 6(b): both judged a count OF NAMED
//     RECORDS, a reading the contract no longer has. Their surviving siblings — a family count
//     accepted, a family count refused, an uncollected family unverifiable — are kept unchanged.
//
// ⛔ No test spawns a model, invokes a build, or writes into the repository: the workspace is an
// isolated mkdtemp, and every payload is the bytes the shipping builders produce.
//
// Run: bash scripts/test.sh plugin/test/domain-history-structured-claims.test.mjs

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

import { makeTmpDir } from "./helpers/tmp-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, "..", "..");
const mod = (rel) => pathToFileURL(path.join(REPO_ROOT, rel)).href;

const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const CLOCK = () => new Date("2027-01-01T12:00:00.000Z");
const INPUT_HASH = "structured-claims-witness";

/** THREE rows, so `planTaskUnits(…, 1)` makes THREE units and 「outside this unit」 is a real
 *  reading rather than an empty set. The middle row is the one that must come back `false`. */
const ROWS = [
  {
    id: "quant-alpha",
    title: "the row the counted family is about",
    status: "done",
    labels: ["gap", "witness"],
    goalAc: "AC-1108",
    body: [
      "## Proposal",
      "quant-alpha is the row a count and a membership are asserted about.",
      "",
      "## Acceptance Criteria",
      "- [ ] the count is read from the frozen material.",
      "",
      "## Definition of Done",
      "- [ ] a wrong number is refused by name.",
      "",
    ].join("\n"),
  },
  {
    id: "quant-beta",
    title: "the row that sits in ANOTHER unit",
    status: "ready",
    labels: ["gap", "witness"],
    goalAc: "AC-1108",
    body: [
      "## Proposal",
      "quant-beta exists so that 「outside this unit」 has a subject that is really outside it.",
      "",
      "## Acceptance Criteria",
      "- [ ] its membership is read from the plan's own unit list.",
      "",
      "## Definition of Done",
      "- [ ] a wrong membership is refused by name.",
      "",
    ].join("\n"),
  },
  {
    id: "quant-gamma",
    title: "a third row, because a count of one is not a count",
    status: "todo",
    labels: ["gap", "witness"],
    goalAc: "AC-1108",
    body: [
      "## Proposal",
      "quant-gamma makes the frozen task count larger than any unit's member count.",
      "",
      "## Acceptance Criteria",
      "- [ ] the family count and the unit size are different numbers.",
      "",
      "## Definition of Done",
      "- [ ] the two readings cannot be confused for one another.",
      "",
    ].join("\n"),
  },
];

// ── an isolated workspace ──────────────────────────────────────────────────────────────────

function taskFile(row) {
  return [
    "---",
    `id: ${row.id}`,
    `title: ${row.title}`,
    `status: ${row.status}`,
    "labels:",
    ...row.labels.map((label) => `  - ${label}`),
    `goal_ac: ${row.goalAc}`,
    "---",
    row.body,
    "",
  ].join("\n");
}

function makeWorkspace() {
  const root = makeTmpDir("structured-claims");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: "${path.join(REPO_ROOT, "packages", "quay-native")}"`,
      `    tasks_dir: "${path.join(root, "tasks")}"`,
      "loop:",
      "  merge_target: develop",
      "",
    ].join("\n"),
    "utf8",
  );
  for (const row of ROWS) fs.writeFileSync(path.join(root, "tasks", `${row.id}.md`), taskFile(row), "utf8");

  const git = (...args) => {
    const run = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(run.status, 0, `git ${args.join(" ")} failed: ${run.stderr}`);
    return run.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "quant@example.invalid");
  git("config", "user.name", "quant-witness");
  git("config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(root, "a.txt"), "a\n", "utf8");
  git("add", "--", "a.txt");
  const env = { ...process.env, GIT_AUTHOR_DATE: "2027-01-01T07:00:00.000Z", GIT_COMMITTER_DATE: "2027-01-01T07:00:00.000Z" };
  const committed = spawnSync("git", ["-C", root, "commit", "-q", "-m", "feat: land quant-alpha\n\nTask: quant-alpha"], { encoding: "utf8", env });
  assert.equal(committed.status, 0, `git commit failed: ${committed.stderr}`);
  return { root, scope: workspaceScopeFor(root) };
}

/** ONE run of the shipping builders up to the corpus the decoders judge. Memoized: the freeze and
 *  the corpus are deterministic and every arm must read the SAME bytes. */
let WITNESS = null;
function witness() {
  if (WITNESS !== null) return WITNESS;
  const ws = makeWorkspace();
  const frozen = SNAP.freezeDomainHistorySnapshot({
    root: ws.root,
    provider: "native",
    tasks: ROWS.map((row) => ({
      id: row.id,
      title: row.title,
      status: row.status,
      labels: [...row.labels],
      depends_on: [],
      goal_ac: row.goalAc,
      body: row.body,
    })),
    malformed: [],
    carrier: null,
    request: { ...SNAP.DEFAULT_SNAPSHOT_REQUEST },
    tasksDir: null,
    now: CLOCK,
  });
  assert.equal(frozen.ok, true, `the snapshot freeze refused: ${JSON.stringify(frozen).slice(0, 600)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root: ws.root, now: CLOCK });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the plan did not bind: ${JSON.stringify(bound).slice(0, 600)}`);

  const observedAt = { basis: "observed", precision: "second", at: bound.snapshot.frozenAt, interval: null };
  const corpus = TP.buildTaskCorpus(bound.snapshot, observedAt);
  assert.equal(corpus.tasks.length, ROWS.length, `the corpus holds ${corpus.tasks.length} task(s), not ${ROWS.length}`);
  // ⛔ NO FACTS COLLECTED. That is deliberate and load-bearing: it is what makes 「a family this run
  // never collected」 reachable, so arm 6 can prove an unverifiable count is not read as agreement.
  assert.equal(corpus.facts, null, "this witness must collect NO fact family — arm 6 needs an uncollected one");

  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), 1);
  assert.equal(units.length, ROWS.length, `batchSize 1 over ${ROWS.length} rows planned ${units.length} unit(s)`);
  const [unit, otherUnit] = units;
  assert.equal(unit.taskIds.length, 1, `unit 0 holds ${unit.taskIds.length} task(s), not 1`);

  // The two subjects the arms need: one INSIDE this unit, one that is a frozen task but OUTSIDE it.
  const inside = unit.taskIds[0];
  const outside = units.slice(1).flatMap((entry) => [...entry.taskIds]).find((taskId) => !unit.taskIds.includes(taskId));
  assert.ok(outside, "no frozen task sits outside unit 0 — the outside reading would be vacuous");

  const unitPrompt = TP.taskUnitPrompt({ unit, corpus, inputHash: INPUT_HASH });
  const compactPrompt = CA.compactUnitPrompt({ unit, corpus, inputHash: INPUT_HASH });

  WITNESS = { ws, snapshot: bound.snapshot, corpus, units, unit, otherUnit, inside, outside, unitPrompt, compactPrompt };
  return WITNESS;
}

/** The prompt's own header — the JSON the model is given (⛔ never a re-derivation). */
function headerOf(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  assert.notEqual(cut, -1, "the shipped prompt does not carry its INSTRUCTIONS block");
  return JSON.parse(prompt.slice(0, cut));
}

/** A well-formed v4 UNIT answer for unit 0, plus whatever the arm under test adds. Everything the
 *  codec checks besides `counts`/`scope` is satisfied, so a refusal can only be about the arm. */
function unitAnswer(extra = {}) {
  const w = witness();
  const header = headerOf(w.unitPrompt);
  return JSON.stringify({
    schema: TP.TASK_UNIT_ANSWER_SCHEMA,
    shardId: w.unit.shardId,
    unitId: w.unit.unitId,
    corpusDigest: header.corpusDigest,
    tasks: w.unit.taskIds.map((taskId) => ({ taskId, themeKeys: [], claimedStatus: null, development: null, openItems: [] })),
    relations: [],
    ...extra,
  });
}

function decodeUnit(extra) {
  const w = witness();
  return TC.decodeUnitAnswer({ shardId: w.unit.shardId, unit: w.unit, corpus: w.corpus, text: unitAnswer(extra) });
}

// ══ 0. THE ASK ═══════════════════════════════════════════════════════════════════════════════

test("0 ARM THE-ASK-STATES-THE-FIELDS: both shipped prompts print `counts` and `scope`, and say a number belongs there and not in a sentence", () => {
  const w = witness();
  for (const [name, prompt] of [["v4", w.unitPrompt], ["compact", w.compactPrompt]]) {
    // A model cannot answer a field it was never shown — the shape block must carry both families.
    assert.match(prompt, /"counts"/, `the ${name} prompt's answer shape does not print \`counts\``);
    assert.match(prompt, /"scope"/, `the ${name} prompt's answer shape does not print \`scope\``);
    assert.match(prompt, /"inUnit"/, `the ${name} prompt does not state the membership field`);
  }
  // The RULE, not only the shape: the shape alone teaches a field exists; the rule is what moves the
  // assertion OUT of prose, which is the entire claim this task makes.
  assert.match(w.compactPrompt, /NUMBERS AND UNIT MEMBERSHIP GO IN `counts` AND `scope`/, "the compact prompt states no rule moving numbers out of prose");
  assert.match(w.compactPrompt, /Omit both arrays entirely if you assert neither/, "the compact prompt does not say how to assert nothing");
});

// ══ 1–2. THE COUNT ═══════════════════════════════════════════════════════════════════════════

test("1 ARM COUNT-MISMATCH-REFUSED: a count that disagrees with the frozen family is refused by name, naming the family and both numbers", () => {
  const w = witness();
  const frozenCount = w.unit.taskIds.length; // a UNIT answer counts ITS OWN tasks (arm 11)
  // THE 「五个 … 六个」 SHAPE: the reply asserts a number the material does not hold.
  const wrong = frozenCount + 3;
  const refused = decodeUnit({ counts: [{ family: "task", value: wrong }] });
  assert.equal(refused.ok, false, `a count of ${wrong} over a frozen family of ${frozenCount} decoded as a reading: ${JSON.stringify(refused).slice(0, 400)}`);
  assert.equal(refused.code, "answer-count-contradicts-frozen", `the wrong count was refused as ${refused.code}`);
  assert.equal(refused.subject, "counts[0]", `the refusal points at ${refused.subject}`);
  // A reader must be able to repair it without re-deriving the corpus: BOTH numbers and the family.
  assert.equal(refused.reason.includes(String(wrong)), true, `the refusal does not name the asserted number: ${refused.reason}`);
  assert.equal(refused.reason.includes(String(frozenCount)), true, `the refusal does not name the frozen number: ${refused.reason}`);
  assert.match(refused.reason, /task/, "the refusal does not name the family it judged");
});

test("2 ARM COUNT-MATCH-ACCEPTED: the same claim written as the frozen number is accepted (negative control)", () => {
  const w = witness();
  const frozenCount = w.unit.taskIds.length;
  const accepted = decodeUnit({ counts: [{ family: "task", value: frozenCount }] });
  assert.equal(accepted.ok, true, `the frozen count ${frozenCount} was refused: ${JSON.stringify(accepted).slice(0, 400)}`);
  // The claim is RETAINED, ⛔ not merely tolerated: a judge that accepted and dropped it would leave
  // the report with nothing to render (arm 5).
  assert.equal(Array.isArray(accepted.value.counts), true, "the accepted count was dropped instead of retained");
  assert.deepEqual(accepted.value.counts[0], { family: "task", value: frozenCount });
});

// ══ 3–4. THE MEMBERSHIP ══════════════════════════════════════════════════════════════════════

test("3 ARM SCOPE-MISMATCH-REFUSED: an inUnit that disagrees with the frozen unit is refused by name, naming the subject", () => {
  const w = witness();
  assert.equal(w.unit.taskIds.includes(w.outside), false, "the witness picked an `outside` subject that is inside the unit");

  // THE `rel:c79eff9b93b26135` SHAPE, direction 1: a task that IS in the unit, claimed to be outside.
  const claimedOutside = decodeUnit({ scope: [{ subject: w.inside, inUnit: false }] });
  assert.equal(claimedOutside.ok, false, `「${w.inside} is outside this unit」 decoded as a reading`);
  assert.equal(claimedOutside.code, "answer-scope-contradicts-frozen", `the wrong membership was refused as ${claimedOutside.code}`);
  assert.equal(claimedOutside.subject, "scope[0]", `the refusal points at ${claimedOutside.subject}`);
  assert.equal(claimedOutside.reason.includes(w.inside), true, `the refusal does not name the subject: ${claimedOutside.reason}`);

  // Direction 2 — the SAME defect mirrored. The rule must be symmetric or it only catches half the
  // adverse class (the published report's claim was of this second form: a real outside task was
  // reported as being inside, and the true out-of-unit count was 0).
  const claimedInside = decodeUnit({ scope: [{ subject: w.outside, inUnit: true }] });
  assert.equal(claimedInside.ok, false, `「${w.outside} is inside this unit」 decoded as a reading`);
  assert.equal(claimedInside.code, "answer-scope-contradicts-frozen", `the mirrored wrong membership was refused as ${claimedInside.code}`);
  assert.equal(claimedInside.reason.includes(w.outside), true, `the refusal does not name the subject: ${claimedInside.reason}`);
});

test("4 ARM SCOPE-MATCH-ACCEPTED: the frozen membership is accepted in BOTH directions (negative control)", () => {
  const w = witness();
  // ⛔ BOTH directions, because the interesting half is the NEGATIVE one: a judge that refused every
  // `inUnit: false` would pass arm 3 and yet be exactly wrong about the claim whose true answer was 0.
  const accepted = decodeUnit({
    scope: [
      { subject: w.inside, inUnit: true },
      { subject: w.outside, inUnit: false },
    ],
  });
  assert.equal(accepted.ok, true, `the frozen memberships were refused: ${JSON.stringify(accepted).slice(0, 400)}`);
  assert.equal(Array.isArray(accepted.value.scope), true, "the accepted memberships were dropped instead of retained");
  assert.deepEqual(accepted.value.scope, [
    { subject: w.inside, inUnit: true },
    { subject: w.outside, inUnit: false },
  ]);
});

// ══ 5. THE RENDERER ══════════════════════════════════════════════════════════════════════════

test("5 ARM RENDER-FROM-FIELDS: the count sentence follows `counts[].value` and is UNMOVED by the same number written in prose", () => {
  const rendered = (counts, prose) => CA.renderQuantitativeClaims({ counts, scope: [], ...prose });
  const base = [{ family: "task", value: 3 }];

  const before = rendered(base, {});
  assert.equal(before.length, 1, `a single count rendered ${before.length} sentence(s): ${JSON.stringify(before)}`);
  assert.equal(before[0].includes("3"), true, `the rendered sentence does not state the count: ${before[0]}`);
  assert.match(before[0], /task/, "the rendered sentence does not name the family");

  // (a) MOVING THE FIELD MOVES THE SENTENCE — this is the reading that makes it a generation.
  const moved = rendered([{ family: "task", value: 5 }], {});
  assert.notDeepEqual(moved, before, `moving counts[].value from 3 to 5 left the output unchanged: ${JSON.stringify(moved)}`);
  assert.equal(moved[0].includes("5"), true, `the rendered sentence does not follow the field: ${moved[0]}`);

  // (b) THE SAME NUMBER IN PROSE MOVES NOTHING. The prose here is the exact material the published
  // report got wrong (`summary` said five and listed six) — if the renderer read any of it, this
  // assertion fails, which is the whole distinction between 「生成」 and 「复制」.
  const withProse = rendered(base, {
    summary: "the frozen material holds 5 task(s) and 3 of them are shipped",
    note: "五个文件记为 shipped, 3 attempts ended at step=suite",
    title: "3 tasks outside this unit",
  });
  assert.deepEqual(withProse, before, `prose numbers changed the rendered output — it is copied from prose, not generated from the field: ${JSON.stringify(withProse)}`);

  // (c) MEMBERSHIP IS RENDERED FROM `scope`, and its two sides are DISTINGUISHABLE. A renderer that
  // wrote the same sentence for both would make the report unable to show the one reading that
  // matters when the true answer is 「none are outside」.
  const scopeText = CA.renderQuantitativeClaims({ counts: [], scope: [
    { subject: "quant-alpha", inUnit: true },
    { subject: "quant-beta", inUnit: false },
  ] });
  assert.equal(scopeText.length, 2, `two memberships rendered ${scopeText.length} sentence(s)`);
  const insideSentence = scopeText.find((sentence) => sentence.includes("quant-alpha"));
  const outsideSentence = scopeText.find((sentence) => sentence.includes("quant-beta"));
  assert.ok(insideSentence && outsideSentence, `the subjects are not both named: ${JSON.stringify(scopeText)}`);
  assert.notEqual(insideSentence, outsideSentence, "the two membership readings render identically");

  // (d) NOTHING CLAIMED RENDERS NOTHING — ⛔ never a zero (硬规则 6). `renderQuantitativeClaims`
  // must not manufacture 「0 record(s)」 out of an absent array.
  assert.deepEqual(CA.renderQuantitativeClaims({}), [], "an answer asserting nothing rendered a sentence");
  assert.deepEqual(CA.renderQuantitativeClaims(null), [], "a missing answer rendered a sentence");
});

// ══ 6. UNVERIFIABLE IS NOT PASS ══════════════════════════════════════════════════════════════

test("6 ARM UNVERIFIABLE-IS-NOT-PASS: an uncollected family and an unfrozen subject are refused as UNVERIFIABLE, never as agreement", () => {
  const w = witness();

  // (a) A FAMILY THIS RUN NEVER COLLECTED has no count at all. ⛔ `answer-count-unverifiable`, NOT a
  // pass and NOT `answer-count-contradicts-frozen`: 「I could not check」 and 「I checked and it is
  // wrong」 are two different readings, and collapsing them would make an uncollected family read as
  // a verified zero (硬规则 3b) — exactly the 「未采集 / 采集了零条」 confusion this contract refuses.
  const uncollected = decodeUnit({ counts: [{ family: "attempt", value: 0 }] });
  assert.equal(w.corpus.facts, null, "the witness collected facts — the uncollected-family arm is vacuous");
  assert.equal(uncollected.ok, false, `a count of the uncollected ` + `attempt` + ` family decoded as a reading`);
  assert.equal(uncollected.code, "answer-count-unverifiable", `an uncollected family was refused as ${uncollected.code}, not as unverifiable`);
  assert.equal(uncollected.reason.includes("attempt"), true, `the refusal does not name the family: ${uncollected.reason}`);

  // (b) A SUBJECT THE CORPUS NEVER FROZE has no membership to agree with.
  const unknownSubject = decodeUnit({ scope: [{ subject: "no-such-task", inUnit: true }] });
  assert.equal(unknownSubject.ok, false, "a membership claim about an unfrozen subject decoded as a reading");
  assert.equal(unknownSubject.code, "answer-scope-subject-unfrozen", `an unfrozen subject was refused as ${unknownSubject.code}`);

  // (c) AND THE THIRD STATE IS NOT A LOOPHOLE FOR SILENCE: omitting both arrays is legal and means
  // 「nothing asserted」, with NEITHER field appearing on the decoded answer (⛔ not `counts: []`).
  const silent = decodeUnit({});
  assert.equal(silent.ok, true, `an answer asserting no number was refused: ${JSON.stringify(silent).slice(0, 300)}`);
  assert.equal("counts" in silent.value, false, "an answer that asserted no count decoded WITH a counts field");
  assert.equal("scope" in silent.value, false, "an answer that asserted no membership decoded WITH a scope field");
});

// ══ 7. THE SHIPPED COMPACT PATH ══════════════════════════════════════════════════════════════

test("7 ARM COMPACT-CARRIES-THE-CLAIM: the compact (v11/v12) path hands both families to the judge instead of dropping them", () => {
  const w = witness();
  const header = headerOf(w.compactPrompt);
  const catalog = CA.unitCatalogOf(w.corpus, w.unit, INPUT_HASH);
  const taskRefOf = (taskId) => {
    const entry = (header.catalog?.refs ?? []).find((ref) => ref.kind === "task" && ref.taskId === taskId);
    assert.ok(entry, `the compact catalog prints no task ref for ${taskId}`);
    return entry.ref;
  };

  const compactAnswer = (extra) => JSON.stringify({
    schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: w.unit.shardId,
    unitId: w.unit.unitId,
    corpusDigest: header.corpusDigest,
    catalogDigest: header.catalogDigest,
    tasks: w.unit.taskIds.map((taskId) => ({
      taskRef: taskRefOf(taskId),
      themeKeys: [],
      claimedStatus: null,
      development: null,
      openItems: [],
    })),
    relations: [],
    ...extra,
  });
  const decodeCompact = (extra) => CA.decodeCompactUnitAnswer({
    shardId: w.unit.shardId,
    unit: w.unit,
    corpus: w.corpus,
    catalog,
    text: compactAnswer(extra),
  });

  // A TRUE claim written in the COMPACT contract is accepted AND retained. If the translator dropped
  // `counts` (it rebuilds the payload from an explicit key list, so an unlisted key vanishes), this
  // would decode ok:true with the field silently GONE — the reply's claim would never be judged and
  // the report would have nothing to render. Retention is the assertion that catches that.
  const frozenCount = w.unit.taskIds.length;
  const accepted = decodeCompact({ counts: [{ family: "task", value: frozenCount }], scope: [{ subject: taskRefOf(w.inside), inUnit: true }] });
  assert.equal(accepted.ok, true, `the compact path refused a true claim: ${JSON.stringify(accepted).slice(0, 400)}`);
  assert.deepEqual(accepted.value.counts, [{ family: "task", value: frozenCount }], "the compact path DROPPED the count — the judge never saw the claim");
  assert.equal(Array.isArray(accepted.value.scope), true, "the compact path DROPPED the membership claim");

  // And a FALSE one is refused BY THE SHARED JUDGE, through the compact contract too — the fields are
  // not a place a compact reply may say anything it likes.
  const refused = decodeCompact({ counts: [{ family: "task", value: frozenCount + 1 }] });
  assert.equal(refused.ok, false, "a wrong count on the compact path decoded as a reading");
  assert.equal(refused.code, "answer-count-contradicts-frozen", `the compact path refused a wrong count as ${refused.code}`);
});

test("8 ARM REFS-IS-NAMED: a count that still carries `refs` is refused BY NAME on BOTH paths, and the reason says a count is a FAMILY TOTAL", () => {
  const w = witness();
  // ── THE FIELD THIS ARM GUARDS IS GONE, SO THE ARM GUARDS ITS ABSENCE ─────────────────────────
  // `refs` was removed from `counts` (task gap-domain-history-counts-drop-refs) because one field with
  // two readings cost a paid run per facet: `refs: []` counted zero (rep-20270101T121437Z-d2948b), and
  // a `refs` token was judged BEFORE it was resolved to a frozen id, so every refs-bearing count was
  // unverifiable. ⛔ The ONE outcome this arm forbids is the SILENT one: a payload that still writes
  // `refs` must be REFUSED, never read as 「no refs given」 — an ignored field is a claim no validator
  // reads, which is the defect class the whole `counts` family exists to kill. And the reason must
  // state the one legal spelling, or the reply cannot repair it.
  const frozenCount = w.unit.taskIds.length;
  for (const refs of [[], w.corpus.tasks.slice(0, 2).map((task) => task.taskId)]) {
    const refused = decodeUnit({ counts: [{ family: "task", value: frozenCount, refs }] });
    assert.equal(refused.ok, false, `a count carrying refs=${JSON.stringify(refs)} decoded as a reading: ${JSON.stringify(refused).slice(0, 400)}`);
    assert.equal(refused.code, "answer-count-refs-not-in-contract", `a ${refs.length}-ref count was refused as ${refused.code}`);
    assert.equal(refused.subject, "counts[0].refs", `the refusal points at ${refused.subject}`);
    // ⛔ not just "it went red": the reason has to say what a count IS, and that the field is not in
    // the contract — 「counts are family totals」 is the sentence the reply must be able to act on.
    assert.match(refused.reason, /FAMILY TOTAL/, `the reason does not say a count is a FAMILY TOTAL: ${refused.reason}`);
    assert.match(refused.reason, /NOT part of this contract/, `the reason does not say refs is not part of the contract: ${refused.reason}`);
  }

  // THE COMPACT PATH IS THE ONE THAT USED TO EAT THE FIELD: its translator resolved `refs` tokens and
  // rebuilt the entry, so a refs-bearing count could be silently re-spelled before any judge saw it.
  // It now passes the entry through VERBATIM, and the SAME code refuses it — one spelling, one judge,
  // one refusal, ⛔ not a compact-path variant of the rule.
  const header = headerOf(w.compactPrompt);
  const catalog = CA.unitCatalogOf(w.corpus, w.unit, INPUT_HASH);
  const taskRefOf = (taskId) => {
    const entry = (header.catalog?.refs ?? []).find((ref) => ref.kind === "task" && ref.taskId === taskId);
    assert.ok(entry, `the compact catalog prints no task ref for ${taskId}`);
    return entry.ref;
  };
  const compactRefused = CA.decodeCompactUnitAnswer({
    shardId: w.unit.shardId,
    unit: w.unit,
    corpus: w.corpus,
    catalog,
    text: JSON.stringify({
      schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
      shardId: w.unit.shardId,
      unitId: w.unit.unitId,
      corpusDigest: header.corpusDigest,
      catalogDigest: header.catalogDigest,
      tasks: w.unit.taskIds.map((taskId) => ({
        taskRef: taskRefOf(taskId),
        themeKeys: [],
        claimedStatus: null,
        development: null,
        openItems: [],
      })),
      relations: [],
      counts: [{ family: "task", value: frozenCount, refs: [taskRefOf(w.inside)] }],
    }),
  });
  assert.equal(compactRefused.ok, false, `a compact count carrying refs decoded as a reading: ${JSON.stringify(compactRefused).slice(0, 400)}`);
  assert.equal(compactRefused.code, "answer-count-refs-not-in-contract", `the compact path refused a refs-bearing count as ${compactRefused.code}`);
  assert.match(compactRefused.reason, /FAMILY TOTAL/, `the compact reason does not say a count is a FAMILY TOTAL: ${compactRefused.reason}`);

  // And the ONE legal spelling still works on both paths (so the new refusal did not swallow it).
  const familyTotal = decodeUnit({ counts: [{ family: "task", value: frozenCount }] });
  assert.equal(familyTotal.ok, true, `the family total is no longer accepted: ${JSON.stringify(familyTotal).slice(0, 300)}`);
});

test("9 ARM SHAPE-PRINTS-A-NUMBER: BOTH printed shapes show a BARE number for a count, never a quoted placeholder, and neither prints `refs`", () => {
  // THE MEASURED DEFECT (rep-20270101T123252Z-f6f62e, 105,298 tokens / 2 calls): the answer shape used
  // to print `value: "<the integer you counted>"` — a QUOTED placeholder — so a reply copying the
  // example wrote "42" and the judge refused it (`must be a non-negative INTEGER (got "42")`). The
  // example and the judge must say the same thing, or obeying the example is what gets refused.
  // ⛔ BOTH shipped shapes, because BOTH printed the trap: v14 repaired the compact one and left the v4
  // one printing the quoted placeholder AND a `refs` list the judge now refuses by name (task
  // gap-domain-history-counts-drop-refs). A shape that teaches a spelling its own validator rejects is
  // the same defect whether or not the run that measured it used that contract.
  const w = witness();
  for (const [name, prompt] of [["v4", w.unitPrompt], ["compact", w.compactPrompt]]) {
    // ⛔ The SHAPE block only: the compact prompt's `catalog` legitimately carries a `refs` key (its
    // printed token list), so a whole-prompt grep would be a false positive about the wrong object.
    const shapeAt = prompt.indexOf("ANSWER SHAPE");
    assert.notEqual(shapeAt, -1, `the ${name} prompt does not print its ANSWER SHAPE block`);
    const shape = prompt.slice(shapeAt);
    assert.equal(/"?value"?\s*:\s*"/.test(shape), false, `the ${name} shape still prints a QUOTED count placeholder: ${shape.match(/counts: \[\{[^\n]*/)?.[0]}`);
    assert.match(shape, /"?value"?\s*:\s*42/, `the ${name} shape does not print a bare number for a count`);
    assert.equal(/"refs"\s*:/.test(shape), false, `the ${name} shape still prints a \`refs\` key, which the codec refuses by name: ${shape.match(/counts: \[\{[^\n]*/)?.[0]}`);
  }
});

test("11 ARM TASK-COUNT-IS-UNIT-SCOPED: a unit answer counts ITS OWN tasks; the corpus total is refused there", () => {
  const w = witness();
  // MEASURED (rep-20270101T135653Z-cab602, 43,272 tokens): a unit of 4 tasks honestly counted 4 and the
  // judge compared it with the corpus's 10. The prompt prints only the unit's tasks, so the unit's own
  // size is the only number that reply could have read — the corpus total is not a reading it can make.
  const unitSize = w.unit.taskIds.length;
  const accepted = decodeUnit({ counts: [{ family: "task", value: unitSize }] });
  assert.equal(accepted.ok, true, `a unit answer counting its own ${unitSize} task(s) was refused: ${JSON.stringify(accepted).slice(0, 300)}`);

  const corpusSize = w.corpus.tasks.length;
  if (corpusSize !== unitSize) {
    const refused = decodeUnit({ counts: [{ family: "task", value: corpusSize }] });
    assert.equal(refused.ok, false, "a unit answer stating the CORPUS task total decoded as a reading");
    assert.equal(refused.code, "answer-count-contradicts-frozen", `the corpus-sized unit count was refused as ${refused.code}`);
  }
});

// ══ 12. THE SPELLING OF A TASK SLOT ═══════════════════════════════════════════════════════════
// MEASURED, TWICE, ON PAID RUNS: `rep-20270101T143424Z-2fe2d7` (synthesis `scope[0].subject:
// "gap-domain-history-authority-aware-snapshot"`) and `rep-20270101T145213Z-356203` (unit
// `scope[4].subject: "gap-domain-history-task-theme-synthesis"`) — ~40k tokens each. Both replies wrote
// the raw `taskId` the header prints BESIDE each token (`{ref: "t…", taskId: "gap-…"}`), and both were
// refused with 「an invented id is not a reading」 — a statement about material that had printed it.
// THE ANTI-INVENTION RULE IS 「must name something this prompt printed」, ⛔ not 「must use one spelling」.
test("12 ARM RAW-TASK-ID-BINDS: a task slot accepts the `taskId` printed beside the token, and still refuses an id that names nothing printed", () => {
  const w = witness();
  const header = headerOf(w.compactPrompt);
  const catalog = CA.unitCatalogOf(w.corpus, w.unit, INPUT_HASH);
  const tokenOf = (taskId) => {
    const entry = (header.catalog?.refs ?? []).find((ref) => ref.kind === "task" && ref.taskId === taskId);
    assert.ok(entry, `the compact catalog prints no task ref for ${taskId}`);
    return entry.ref;
  };
  const compactAnswer = (extra) => JSON.stringify({
    schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: w.unit.shardId,
    unitId: w.unit.unitId,
    corpusDigest: header.corpusDigest,
    catalogDigest: header.catalogDigest,
    tasks: w.unit.taskIds.map((taskId) => ({
      taskRef: tokenOf(taskId),
      themeKeys: [],
      claimedStatus: null,
      development: null,
      openItems: [],
    })),
    relations: [],
    ...extra,
  });
  const decodeCompact = (extra) => CA.decodeCompactUnitAnswer({
    shardId: w.unit.shardId,
    unit: w.unit,
    corpus: w.corpus,
    catalog,
    text: compactAnswer(extra),
  });

  // ── (a) THE RAW ID IS A READING: the same claim as the token, in the other printed spelling.
  const raw = decodeCompact({ scope: [{ subject: w.inside, inUnit: true }] });
  assert.equal(raw.ok, true, `a task slot holding the printed \`taskId\` was refused: ${JSON.stringify(raw).slice(0, 400)}`);
  assert.deepEqual(raw.value.scope, [{ subject: w.inside, inUnit: true }], "the raw-id spelling did not bind to the same task the token names");
  // The control: the TOKEN spelling still reads as the same claim, so (a) is about spelling only.
  const token = decodeCompact({ scope: [{ subject: tokenOf(w.inside), inUnit: true }] });
  assert.equal(token.ok, true, `the token spelling of the same claim was refused: ${JSON.stringify(token).slice(0, 300)}`);
  assert.deepEqual(token.value.scope, raw.value.scope, "the two printed spellings of ONE task decoded to different claims");

  // ── (b) AN ID THIS PROMPT NEVER PRINTED IS STILL REFUSED — the leniency is 「printed」, not 「string」.
  const invented = decodeCompact({ scope: [{ subject: "gap-not-in-this-material", inUnit: true }] });
  assert.equal(invented.ok, false, "an id naming nothing in the frozen material decoded as a reading");
  assert.equal(invented.code, "answer-unknown-ref", `an unprinted id was refused as ${invented.code}`);

  // ── (c) …AND A TOKEN OF ANOTHER SHARD IS STILL ITS OWN, DIFFERENT REFUSAL (硬规则 3: two states).
  const foreign = decodeCompact({ scope: [{ subject: "tffffff-01", inUnit: true }] });
  assert.equal(foreign.ok, false, "a foreign-shard token decoded as a reading");
  assert.notEqual(foreign.code, "answer-unknown-ref", "a foreign token collapsed into the unknown-ref reading");
});

// ══ 13. A WRAPPED TOKEN IS THE TOKEN ════════════════════════════════════════════════════════════
// MEASURED: rep-20270101T145213Z-356203 spent 50,061 tokens on
// `unit.tasks[0].development.evidence[2]` — an `evidence` entry written as `{ref: "s…"}` with no
// `readPrefix`. It names the same section and declares nothing, so its reading is the one a bare
// `"s…"` already has; the truncation judge still runs on the section it resolves to, so a wrapper
// around an over-window section is refused exactly as the bare token is. ⛔ What must NOT be
// tolerated is any OTHER key set: a misspelled or extra field is a shape error, never silently dropped.
test("13 ARM WRAPPED-TOKEN-IS-THE-TOKEN: `{ref}` alone reads as the bare token, any other key set stays a shape error", () => {
  const w = witness();
  const header = headerOf(w.compactPrompt);
  const catalog = CA.unitCatalogOf(w.corpus, w.unit, INPUT_HASH);
  const tokenOfTask = (taskId) => {
    const entry = (header.catalog?.refs ?? []).find((ref) => ref.kind === "task" && ref.taskId === taskId);
    assert.ok(entry, `the compact catalog prints no task ref for ${taskId}`);
    return entry.ref;
  };
  const sectionRef = (catalog.sections ?? [])[0]?.ref;
  assert.ok(sectionRef, "this witness's compact catalog prints no section token — the arm would assert nothing");

  const answerWith = (evidence) => JSON.stringify({
    schema: CA.COMPACT_UNIT_ANSWER_SCHEMA,
    shardId: w.unit.shardId,
    unitId: w.unit.unitId,
    corpusDigest: header.corpusDigest,
    catalogDigest: header.catalogDigest,
    tasks: w.unit.taskIds.map((taskId) => ({
      taskRef: tokenOfTask(taskId),
      themeKeys: [],
      claimedStatus: null,
      development: taskId === w.inside
        ? { expectation: "the frozen plan is the record", interpretation: "the plan is recorded", currentBoundary: "where the record stops", evidence }
        : null,
      openItems: [],
    })),
    relations: [],
  });
  const decode = (evidence) => CA.decodeCompactUnitAnswer({ shardId: w.unit.shardId, unit: w.unit, corpus: w.corpus, catalog, text: answerWith(evidence) });
  const citationOf = (decoded) => {
    assert.equal(decoded.ok, true, `the answer was refused: ${JSON.stringify(decoded).slice(0, 400)}`);
    const task = decoded.value.tasks.find((entry) => entry.development !== null);
    assert.ok(task, "the decoded answer carries no development — the arm would assert nothing");
    return task.development.evidence[0];
  };

  const bare = citationOf(decode([sectionRef]));
  const wrapped = citationOf(decode([{ ref: sectionRef }]));
  assert.deepEqual(wrapped, bare, "`{ref}` alone did not read as the bare token — one citation, two readings");
  assert.equal("readPrefix" in wrapped, false, "a wrapper with no declaration recorded a boundary it never declared");

  const extra = decode([{ ref: sectionRef, why: "because" }]);
  assert.equal(extra.ok, false, "an evidence object with an EXTRA key decoded as a reading — unknown fields would be silently dropped");
  assert.equal(extra.code, "answer-shape-invalid", `an extra key was refused as ${extra.code}`);

  const bareString = decode([{ ref: "   " }]);
  assert.equal(bareString.ok, false, "an empty `ref` decoded as a reading");
  assert.equal(bareString.code, "answer-shape-invalid", `an empty \`ref\` was refused as ${bareString.code}`);
});
