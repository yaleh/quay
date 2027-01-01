// @test-group engine
// plugin/test/domain-history-mechanical-claim-checks.test.mjs — THE TWO MECHANICALLY CHECKABLE
// CLAIMS A PUBLISHED REPORT GOT WRONG (task gap-domain-history-mechanical-claim-checks; GOAL-932).
//
// ── WHAT AN INDEPENDENT RE-REVIEW OF `rep-20261231T172824Z-8b1ed5` MEASURED ─────────────────────
// 34 sampled claims: 25 supported, 9 adverse. Two of the adverse classes are NOT judgement calls —
// a machine can decide them — and each had a cause in the shipping contract rather than in the
// model's reasoning:
//
//   A. 「the frozen attempt rows carry no failure reason」 — FALSE, and the PROJECTION caused it.
//      The cited row really carries `process.failureReason = "task status=ready (not done) and
//      leftover worktree … still present"` and `fanIn.reason = "AssertionError: NEW directory
//      cycle(s) …"`. But the printed attempt line stopped at the STATE (`process=` / `fanIn=`), and
//      the `raw` excerpt printed beside it is the frozen ROW, which states the state and ⛔ not the
//      reason. A reader who saw no reason reported that the ROWS carry none — an absence of the
//      projection read as an absence of the fact (硬规则 3/3b).
//        → the attempt summary now prints `processReason=` / `fanInReason=` (and the sibling scalars
//          the same `raw` drops: `exit`, `signal`, `timedOut`, `fanInStep`, `landed`), each ONLY
//          when the record states it.
//
//   B. `depends_on` DIRECTION — 3 of the report's 9 `depends_on` relations are INVERTED against the
//      frozen field (`evaluation → release` while
//      `gap-domain-history-release-standalone-verification.dependsOn` is
//      `['gap-domain-history-real-project-evaluation']`). Nothing read the direction, so all 9
//      passed a validator suite that was otherwise strict about citations.
//        → `answer-relation-direction-contradicts-frozen` in `task-codec.ts#relationList`.
//
// ── THE FOUR ARMS, each of which can be FALSE ───────────────────────────────────────────────────
//  1 ARM ATTEMPT-REASON-PRINTED    over a corpus built by the REAL collectors (a `worker-outcome`
//                                  carrier the worker-driver writes): the reason strings appear in
//                                  the printed fact line while the frozen `raw` beside it does NOT
//                                  carry them, AND an attempt whose record states no reason prints
//                                  NEITHER key (⛔ not `processReason=""`).
//  2 ARM DIRECTION-INVERTED-REFUSED a synthesis reply whose `depends_on` arrow contradicts the
//                                  frozen `dependsOn` is REFUSED by name, naming both tasks.
//  3 ARM CORRECT-DIRECTION-ACCEPTED the SAME edge written the frozen way is ACCEPTED — the negative
//                                  control: the new rule must not refuse legitimate edges.
//  4 ARM NON-DEPENDS-KIND-UNAFFECTED a `precedes` relation between the SAME two tasks, with the same
//                                  inverted direction, is NOT judged by this rule (the corpus states
//                                  no frozen direction for that kind).
//
// ⛔ No test spawns a model, invokes a build, or writes into the repository: the workspace is an
// isolated mkdtemp, and every prompt/verdict is the bytes the shipping builders produce.
//
// Run: bash scripts/test.sh plugin/test/domain-history-mechanical-claim-checks.test.mjs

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

const F = await import(mod("packages/quay/src/semantic/domain-history/facts.ts"));
const SNAP = await import(mod("packages/quay/src/semantic/domain-history/snapshot.ts"));
const TP = await import(mod("packages/quay/src/semantic/domain-history/task-prompts.ts"));
const TC = await import(mod("packages/quay/src/semantic/domain-history/task-codec.ts"));
const CA = await import(mod("packages/quay/src/semantic/domain-history/compact-answer.ts"));
// the report ASSEMBLY's own arithmetic (the capped collection's `omitted`), imported as the pure
// helper it is — arm 5 judges the number, ⛔ not a rendered report, so it cannot pass by accident.
const TA = await import(mod("packages/quay/src/semantic/domain-history/task-analyzer.ts"));
const { workspaceScopeFor } = await import(mod("packages/quay/src/semantic/semantic-fingerprint.ts"));

const CLOCK = () => new Date("2026-12-31T12:00:00.000Z");
const OBSERVED_THROUGH = "2026-12-31T11:59:00.000Z";
const SYNTH_SHARD = "task:synthesis";

/** The two reason strings the record states. Verbatim from the shape of the live store's rows (an
 *  assertion message and a fan-in refusal) so the arm is not testing a synthetic one-word reason. */
const PROCESS_REASON = "task status=ready (not done) and leftover worktree still present";
const FANIN_REASON = "AssertionError: NEW directory cycle(s) detected in the frozen package graph";

/** The attempt whose record states a process AND a fan-in reason, and the one that states NO reason
 *  at all (running: no exit, no fan-in, `failure_reason: null`) — the negative control of arm 1.
 *  Both are located by their PROCESS STATE in `attemptFactsOf`, ⛔ not by a hard-coded fact id. */

const ROWS = [
  {
    id: "mech-alpha",
    title: "the row whose attempts carry the reasons",
    status: "ready",
    labels: ["gap", "witness"],
    dependsOn: [],
    goalAc: "AC-1201",
    body: [
      "## Proposal",
      "mech-alpha is the row the frozen worker attempts hang off.",
      "",
      "## Acceptance Criteria",
      "- [ ] the attempt facts are collected with their reasons.",
      "",
      "## Definition of Done",
      "- [ ] the printed fact line states why the attempt ended that way.",
      "",
    ].join("\n"),
  },
  {
    id: "mech-beta",
    title: "the row that depends on mech-alpha",
    status: "todo",
    labels: ["gap", "witness"],
    // ── THE FROZEN DIRECTION ──────────────────────────────────────────────────────────────────
    // `mech-beta` depends on `mech-alpha`. A relation `mech-alpha → mech-beta` is therefore an
    // INVERTED claim (arm 2) and `mech-beta → mech-alpha` the frozen one (arm 3).
    dependsOn: ["mech-alpha"],
    goalAc: "AC-1201",
    body: [
      "## Proposal",
      "mech-beta carries the one directional field this witness judges.",
      "",
      "## Acceptance Criteria",
      "- [ ] the direction is read from this row's own depends_on.",
      "",
      "## Definition of Done",
      "- [ ] an inverted edge is refused by name.",
      "",
    ].join("\n"),
  },
];

// ── an isolated workspace with REAL carriers ────────────────────────────────────────────────

function taskFile({ id, title, labels, goalAc, status, dependsOn }) {
  return [
    "---",
    `id: ${id}`,
    `title: ${title}`,
    `status: ${status}`,
    "labels:",
    ...labels.map((label) => `  - ${label}`),
    `goal_ac: ${goalAc}`,
    ...(dependsOn.length > 0 ? ["depends_on:", ...dependsOn.map((dep) => `  - ${dep}`)] : []),
    "---",
    ROWS.find((row) => row.id === id).body,
    "",
  ].join("\n");
}

/** One workspace, every carrier written here (⛔ nothing copied from the live checkout): the task
 *  store, the goal store, gate events, the worker-outcome carrier and a REAL git repository. */
function makeWorkspace() {
  const root = makeTmpDir("mechanical-claim-checks");
  fs.mkdirSync(path.join(root, "tasks"), { recursive: true });
  fs.mkdirSync(path.join(root, "goals"), { recursive: true });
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
  for (const row of ROWS) fs.writeFileSync(path.join(root, "tasks", `${row.id}.md`), taskFile({ ...row, dependsOn: row.dependsOn }), "utf8");

  const goalFile = (front, body) => ["---", ...front, "---", body, ""].join("\n");
  fs.writeFileSync(path.join(root, "goals", "GOAL-1200.md"), goalFile([
    "id: GOAL-1200",
    "title: The mechanical-claim goal",
    "status: active",
    "kind: goal",
  ], "## Outcomes\n\nThe printed facts state what the rows state.\n"), "utf8");
  fs.writeFileSync(path.join(root, "goals", "AC-1201.md"), goalFile([
    "id: AC-1201",
    "title: mechanically checkable claims",
    "status: active",
    "kind: criterion",
    "goal: GOAL-1200",
    'criterion: "node -e \\"process.exit(0)\\""',
  ], "## Evidence\n\nPending.\n"), "utf8");

  fs.writeFileSync(
    path.join(root, ".quay", "gate-events.jsonl"),
    `${JSON.stringify({
      id: "55555555-5555-4555-8555-555555555555",
      item_id: "mech-alpha",
      pipeline_id: "mech-alpha",
      gate: "acceptance",
      actor: "test",
      verdict: "fail",
      timestamp: "2026-12-31T09:00:00.000Z",
      payload: { reason: "the AC is unchecked" },
    })}\n`,
    "utf8",
  );

  // ── the worker-outcome carrier (`worker-driver` appends these rows) ────────────────────────
  // Row 1: exited-not-landed WITH a process reason and a red fan-in WITH its own reason.
  // Row 2: still running — no exit, no fan-in, `failure_reason: null`, no `mechanical_fan_in`.
  const attempts = [
    {
      ts: "2026-12-31T08:40:00.000Z", task: "mech-alpha", selector_reason: "first", exit_code: 1, signal: null,
      wall_clock_ms: 30_000, final_state: "exited-not-landed", failure_reason: PROCESS_REASON,
      started_at: "2026-12-31T08:30:00.000Z", ended_at: "2026-12-31T08:40:00.000Z", worker_pid: 4828, run_id: "wk-prod-anchor",
      in_flight_count: 1, timed_out: false, session_id: "aaaaaaaa-1111-4111-8111-aaaaaaaaaaaa",
      mechanical_fan_in: { outcome: "red", step: "scoped-gate", reason: FANIN_REASON, landedSha: null },
      dispatched_at: "2026-12-31T08:29:00.000Z", worker_exited_at: "2026-12-31T08:39:00.000Z",
      fanin_ended_at: "2026-12-31T08:40:00.000Z", lock_acquired_at: null,
      suite_started_at: null, suite_ended_at: null,
    },
    {
      ts: null, task: "mech-alpha", selector_reason: "second", exit_code: null, signal: null,
      wall_clock_ms: null, final_state: null, failure_reason: null,
      started_at: "2026-12-31T10:30:00.000Z", ended_at: null, worker_pid: 4829, run_id: "wk-prod-anchor",
      in_flight_count: 1, timed_out: false, session_id: null,
      mechanical_fan_in: null,
      dispatched_at: "2026-12-31T10:30:00.000Z", worker_exited_at: null,
      fanin_ended_at: null, lock_acquired_at: null, suite_started_at: null, suite_ended_at: null,
    },
  ];
  fs.writeFileSync(path.join(root, ".quay", "worker-outcome.jsonl"), `${attempts.map((record) => JSON.stringify(record)).join("\n")}\n`, "utf8");

  const git = (...args) => {
    const run = spawnSync("git", ["-C", root, ...args], { encoding: "utf8" });
    assert.equal(run.status, 0, `git ${args.join(" ")} failed: ${run.stderr}`);
    return run.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  git("config", "user.email", "mech@example.invalid");
  git("config", "user.name", "mech-witness");
  git("config", "commit.gpgsign", "false");
  fs.writeFileSync(path.join(root, "a.txt"), "a\n", "utf8");
  git("add", "--", "a.txt");
  const env = { ...process.env, GIT_AUTHOR_DATE: "2026-12-31T07:00:00.000Z", GIT_COMMITTER_DATE: "2026-12-31T07:00:00.000Z" };
  const committed = spawnSync("git", ["-C", root, "commit", "-q", "-m", "feat: land mech-alpha\n\nTask: mech-alpha"], { encoding: "utf8", env });
  assert.equal(committed.status, 0, `git commit failed: ${committed.stderr}`);

  return { root, scope: workspaceScopeFor(root) };
}

/** Freeze the SNAPSHOT the prompt is built from — the same rows, with the same `depends_on`. */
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
    now: CLOCK,
  });
  assert.equal(frozen.ok, true, `the snapshot freeze refused: ${JSON.stringify(frozen).slice(0, 600)}`);
  const plan = SNAP.planFromFrozenSnapshot(frozen.snapshot, { root, now: CLOCK });
  const bound = SNAP.bindPlanToSnapshot(frozen.snapshot, plan);
  assert.equal(bound.ok, true, `the plan did not bind: ${JSON.stringify(bound).slice(0, 600)}`);
  return bound.snapshot;
}

/** The two attempt rows this witness compares. ⛔ Named by the ROW (its process state), never by the
 *  fact id: the id is a content fingerprint (`<task>#<position>-<hash12>`) and hard-coding one would
 *  make an arm that silently stops finding its subject the moment the fixture bytes move. */
function attemptFactsOf(bundle) {
  const family = bundle.families.find((candidate) => candidate.source === "attempt");
  assert.ok(family, "the bundle carries no attempt family — arm 1 would be vacuous");
  const withReasons = family.items.find((item) => item.process.finalState === "exited-not-landed");
  const withoutReason = family.items.find((item) => item.process.finalState === null);
  assert.ok(withReasons, `no attempt exited-not-landed in the collected family (${JSON.stringify(family.items.map((item) => item.process.finalState))})`);
  assert.ok(withoutReason, "no still-running attempt in the collected family");
  assert.equal(withReasons.process.failureReason, PROCESS_REASON, "the collected process reason is not the carrier's");
  assert.equal(withReasons.fanIn.reason, FANIN_REASON, "the collected fan-in reason is not the carrier's");
  assert.equal(withoutReason.process.failureReason, null, "the reasonless control row carries a reason — it is not a control");
  assert.equal(withoutReason.fanIn.reason, null, "the reasonless control row carries a fan-in reason — it is not a control");
  return { withReasons: withReasons.factId, withoutReason: withoutReason.factId };
}

/** ONE run of the shipping path up to the material this file judges. Memoized: the freeze and the
 *  collection are deterministic and every arm must read the SAME bytes. */
let WITNESS = null;
function witness() {
  if (WITNESS !== null) return WITNESS;
  const ws = makeWorkspace();
  const snapshot = freezeBound(ws.root);
  const observedAt = { basis: "observed", precision: "second", at: snapshot.frozenAt, interval: null };

  // ── the FACT half goes through the REAL collectors over the REAL carriers, then through the
  //    shipping projection the prompts read (`corpusFactsOf`) — ⛔ never a hand-shaped CorpusFacts.
  const bundle = F.collectDomainFacts({
    root: ws.root,
    scope: ws.scope,
    selectedTaskIds: ROWS.map((row) => row.id),
    taskGoalLinks: ROWS.map((row) => ({ taskId: row.id, acId: row.goalAc })),
    observedThrough: OBSERVED_THROUGH,
    now: CLOCK,
    pageSize: 10,
    goalDir: path.join(ws.root, "goals"),
    readers: {},
  });
  const attempts = bundle.families.find((family) => family.source === "attempt");
  assert.ok(attempts, "the bundle carries no attempt family — arm 1 would be vacuous");
  assert.equal(attempts.state, "evaluated-nonzero", `the attempt family read ${attempts.state}; the arm needs records`);
  const facts = TP.corpusFactsOf(bundle);
  assert.notEqual(facts, null, "the fact bundle did not project into a corpus");

  const corpus = { ...TP.buildTaskCorpus(snapshot, observedAt), facts };
  const units = TP.planTaskUnits(corpus.tasks.map((task) => task.taskId), 8);
  assert.equal(units.length, 1, `the witness needs ONE unit over both rows, the plan made ${units.length}`);
  const unit = units[0];
  const unitPrompt = CA.compactUnitPrompt({ unit, corpus, inputHash: "mechanical-claim-witness" });

  WITNESS = { ws, snapshot, corpus, unit, unitPrompt, bundle, attemptIds: attemptFactsOf(bundle) };
  return WITNESS;
}

/** The prompt's own header — the JSON the model is given (⛔ never a re-derivation). */
function headerOf(prompt) {
  const cut = prompt.indexOf("\n\nINSTRUCTIONS");
  assert.notEqual(cut, -1, "the shipped prompt does not carry its INSTRUCTIONS block");
  return JSON.parse(prompt.slice(0, cut));
}

/** The printed FACT entries of one family, read out of the prompt's own bytes. */
function printedFactsOf(prompt, source) {
  const header = headerOf(prompt);
  const family = (header.facts?.families ?? []).find((entry) => entry.source === source);
  assert.ok(family, `the printed block carries no ${source} family: ${JSON.stringify((header.facts?.families ?? []).map((entry) => entry.source))}`);
  return family.facts;
}

// ══ 1. ARM ATTEMPT-REASON-PRINTED ═════════════════════════════════════════════════════════════

test("1 ARM ATTEMPT-REASON-PRINTED: the printed attempt line states the reasons the frozen row does not carry, and a reasonless attempt prints neither key", () => {
  const w = witness();
  const printed = printedFactsOf(w.unitPrompt, "attempt");
  assert.ok(printed.length >= 2, `the prompt printed ${printed.length} attempt fact(s); the negative arm needs the reasonless one too`);

  const withReasons = printed.find((fact) => fact.factId === w.attemptIds.withReasons);
  assert.ok(withReasons, `the printed block does not carry ${w.attemptIds.withReasons} (printed: ${JSON.stringify(printed.map((fact) => fact.factId))})`);

  // ── (a) THE ROOT CAUSE, measured: the FROZEN RAW BYTES the prompt prints beside the summary do
  //    NOT carry either reason. This is the reading the adverse claim was built on — if it ever
  //    stops being true the arm is no longer testing the defect it names.
  assert.equal(withReasons.raw.includes(PROCESS_REASON), false, `the frozen raw now carries the process reason; the projection defect this arm measures is gone: ${withReasons.raw}`);
  assert.equal(withReasons.raw.includes(FANIN_REASON), false, `the frozen raw now carries the fan-in reason; the projection defect this arm measures is gone: ${withReasons.raw}`);

  // ── (b) …and the PROJECTION states them, under their OWN keys, so 「process」 and 「fanIn」 stay
  //    two readings (the separation the FACT instruction block demands).
  assert.equal(withReasons.summary.includes(PROCESS_REASON), true, `the printed attempt line does not state the process reason: ${withReasons.summary}`);
  assert.equal(withReasons.summary.includes(FANIN_REASON), true, `the printed attempt line does not state the fan-in reason: ${withReasons.summary}`);
  assert.match(withReasons.summary, /process=exited-not-landed/);
  assert.match(withReasons.summary, /\bprocessReason="/, "the process reason is not printed under its OWN key");
  assert.match(withReasons.summary, /\bfanIn=red\b/);
  assert.match(withReasons.summary, /\bfanInReason="/, "the fan-in reason is not printed under its OWN key");
  // the process reason comes BEFORE the fan-in one, so a reader cannot slide from one to the other
  assert.ok(withReasons.summary.indexOf("processReason=") < withReasons.summary.indexOf("fanInReason="), `the two reasons are printed out of order: ${withReasons.summary}`);
  // …and the prompt the model is ACTUALLY given carries them (⛔ not only the projected object)
  assert.equal(w.unitPrompt.includes(PROCESS_REASON), true, "the reason is absent from the prompt BYTES");
  assert.equal(w.unitPrompt.includes(FANIN_REASON), true, "the reason is absent from the prompt BYTES");

  // ── (c) THE NEGATIVE CONTROL: a record that states NO reason prints NEITHER key. ⛔ `=null`,
  //    `=""` and `=unknown` would each turn 「the record does not say」 into a value a reply can
  //    quote back as if it had read one.
  const withoutReason = printed.find((fact) => fact.factId === w.attemptIds.withoutReason);
  assert.ok(withoutReason, `the printed block does not carry the reasonless attempt ${w.attemptIds.withoutReason} (printed: ${JSON.stringify(printed.map((fact) => fact.factId))})`);
  assert.equal(/processReason=/.test(withoutReason.summary), false, `an attempt with no stated reason still prints processReason: ${withoutReason.summary}`);
  assert.equal(/fanInReason=/.test(withoutReason.summary), false, `an attempt with no stated reason still prints fanInReason: ${withoutReason.summary}`);
  assert.equal(/processReason=(?:""|null|unknown)/.test(withoutReason.summary), false, `an absent reason was printed as a value: ${withoutReason.summary}`);
  assert.equal(/fanInReason=(?:""|null|unknown)/.test(withoutReason.summary), false, `an absent reason was printed as a value: ${withoutReason.summary}`);
});

// ══ 2–4. THE `depends_on` DIRECTION ═══════════════════════════════════════════════════════════

/** A synthesis payload carrying ONE relation, bound to the corpus the way the shipping prompt binds
 *  it (`corpusDigest`), with `units: []` — so the cross-unit evidence floor is 1 and this file can
 *  judge the DIRECTION alone (the reduce's carry-forward rule is another witness's subject). */
function synthesisReply(relation) {
  const w = witness();
  const units = [];
  const digest = TP.corpusDigestOf(w.corpus.tasks.map(TP.promptTaskOf), false, units, TP.synthesisFactMaterial(w.corpus, units));
  return {
    schema: TP.TASK_SYNTHESIS_ANSWER_SCHEMA,
    shardId: SYNTH_SHARD,
    corpusDigest: digest,
    themes: [],
    relations: [{ labels: [], ...relation }],
  };
}

/** ONE evidence reference citing a REAL frozen section of `taskId` (its own heading + its own
 *  frozen `excerptHash`), so a refusal below can only be about the direction. */
function citationOf(taskId) {
  const w = witness();
  const task = w.corpus.byId.get(taskId);
  assert.ok(task, `the frozen corpus does not carry ${taskId}`);
  const section = task.sections.find((candidate) => candidate.excerptHash !== null);
  assert.ok(section, `${taskId} carries no frozen section to cite`);
  return { taskId, section: section.heading, excerptHash: section.excerptHash };
}

function judge(relation) {
  return TC.decodeSynthesisAnswer({
    shardId: SYNTH_SHARD,
    corpus: witness().corpus,
    units: [],
    text: JSON.stringify(synthesisReply(relation)),
  });
}

test("2 ARM DIRECTION-INVERTED-REFUSED: a depends_on arrow that contradicts the frozen dependsOn is refused by name, naming both tasks", () => {
  const w = witness();
  // The frozen direction: mech-beta dependsOn mech-alpha.
  assert.deepEqual(w.corpus.byId.get("mech-beta").dependsOn, ["mech-alpha"], "the frozen row's direction moved — this arm no longer tests an inverted edge");
  assert.deepEqual(w.corpus.byId.get("mech-alpha").dependsOn, []);

  const inverted = judge({
    kind: "depends_on",
    direction: "forward",
    // ⛔ THE INVERTED CLAIM: 「mech-alpha depends on mech-beta」 — the exact shape of the published
    // report's `evaluation → release` against a frozen `release.dependsOn = [evaluation]`.
    from: "mech-alpha",
    to: "mech-beta",
    note: "mech-alpha depends on mech-beta",
    evidence: [citationOf("mech-alpha")],
  });
  assert.equal(inverted.ok, false, `an inverted depends_on edge decoded as a reading: ${JSON.stringify(inverted).slice(0, 400)}`);
  assert.equal(inverted.code, "answer-relation-direction-contradicts-frozen", `the inverted edge was refused as ${inverted.code}, not by the named direction reading`);
  // the refusal NAMES both tasks (a reader must be able to repair it without re-deriving the corpus)
  assert.equal(inverted.subject, "synthesis.relations[0]", `the refusal points at ${inverted.subject}`);
  assert.equal(inverted.reason.includes("mech-alpha"), true, `the refusal does not name the from task: ${inverted.reason}`);
  assert.equal(inverted.reason.includes("mech-beta"), true, `the refusal does not name the to task: ${inverted.reason}`);
  assert.match(inverted.reason, /depends_on/, "the refusal does not say which kind it judged");

  // ── THE BOUNDARY, asserted rather than assumed: the rule is the GLOBAL pass's, and a UNIT answer
  //    carrying the SAME inverted edge is NOT refused for it. Two reasons, both load-bearing:
  //      ① nothing escapes — the reduce must carry every unit relation unchanged
  //         (`answer-omitted-relation` / `answer-relation-drift`), so this same edge reaches the
  //         check above one pass later;
  //      ② a shipped reading instrument replays RETAINED UNIT replies to judge CITATION COVERAGE
  //         (`plugin/scripts/domain-history-synthesis-coverage-check.ts`, exit 0 required). A
  //         semantic verdict it never asked for must not turn that reading into NOT-EVALUATED.
  const unitReply = TC.decodeUnitAnswer({
    shardId: w.unit.shardId,
    unit: w.unit,
    corpus: w.corpus,
    text: JSON.stringify({
      schema: TP.TASK_UNIT_ANSWER_SCHEMA,
      shardId: w.unit.shardId,
      unitId: w.unit.unitId,
      // the UNIT binding: excerpts ARE printed there (`withExcerpts = true`), ⛔ not the synthesis one
      corpusDigest: TP.corpusDigestOf(
        w.unit.taskIds.map((taskId) => TP.promptTaskOf(w.corpus.byId.get(taskId))),
        true,
        undefined,
        TP.unitFactMaterial(w.corpus, w.unit.taskIds),
      ),
      tasks: w.unit.taskIds.map((taskId) => ({ taskId, themeKeys: [], claimedStatus: null, development: null, openItems: null })),
      relations: [{
        kind: "depends_on",
        direction: "forward",
        from: "mech-alpha",
        to: "mech-beta",
        labels: [],
        note: "mech-alpha depends on mech-beta",
        evidence: [citationOf("mech-alpha")],
      }],
    }),
  });
  assert.equal(unitReply.ok, true, `a well-formed UNIT answer with an inverted depends_on edge was refused (${unitReply.code}) — the coverage instrument's input would stop decoding`);
  assert.equal(unitReply.value.relations.length, 1, "the unit pass dropped the relation instead of recording it");
});

test("3 ARM CORRECT-DIRECTION-ACCEPTED: the SAME edge written the frozen way is accepted (negative control)", () => {
  const accepted = judge({
    kind: "depends_on",
    direction: "forward",
    // mech-beta.dependsOn = ['mech-alpha'] ⇒ this is the frozen claim.
    from: "mech-beta",
    to: "mech-alpha",
    note: "mech-beta depends on mech-alpha",
    evidence: [citationOf("mech-beta")],
  });
  assert.equal(accepted.ok, true, `the frozen direction was refused: ${JSON.stringify(accepted).slice(0, 400)}`);
  assert.equal(accepted.value.relations.length, 1);
  assert.equal(accepted.value.relations[0].kind, "depends_on");
  assert.equal(accepted.value.relations[0].fromRef, "mech-beta");
  assert.equal(accepted.value.relations[0].toRef, "mech-alpha");
});

test("4 ARM NON-DEPENDS-KIND-UNAFFECTED: a precedes relation over the same inverted pair is not judged by this rule", () => {
  const accepted = judge({
    // ⛔ The SAME endpoints and the SAME arrow as arm 2 — only the KIND differs. The corpus states no
    // frozen direction for `precedes`, so the rule has NO INPUT here and must stay silent.
    kind: "precedes",
    direction: "forward",
    from: "mech-alpha",
    to: "mech-beta",
    note: "mech-alpha precedes mech-beta",
    evidence: [citationOf("mech-alpha")],
  });
  assert.equal(accepted.ok, true, `a non-depends_on kind was judged by the dependency-direction rule: ${JSON.stringify(accepted).slice(0, 400)}`);
  assert.equal(accepted.value.relations[0].kind, "precedes");
  assert.equal(accepted.value.relations[0].fromRef, "mech-alpha");
  assert.equal(accepted.value.relations[0].toRef, "mech-beta");
});

// ══ 5. THE OMITTED COUNT IS THE FACT-DERIVED LOSS, NOT THE LIST LENGTH ═══════════════════════
// MEASURED by the independent review of the published report `rep-20270101T160821Z-640c67`: the
// report claimed 「20 fact-derived item(s) … omitted」 where 30 had been dropped, and 「33」 where 49
// had. The declaration `truncated` was honest both times — the NUMBER was computed as
// `available − mergedList.length`, and the merged list also carries items that are NOT fact-derived
// (a `depends_on` edge read from the corpus, a status-derived development, a proposed open item), so
// every such item silently shrank the stated loss.
test("5 ARM OMITTED-IS-THE-FACT-DERIVED-LOSS: the count subtracts what was PUBLISHED FACT-DERIVED, not the whole merged list", () => {
  const cap = TA.MECHANICAL_FACT_CAP;
  const factDerived = (n) => Array.from({ length: n }, (_, i) => ({ id: `fact-${i}` }));
  const other = (n) => Array.from({ length: n }, (_, i) => ({ id: `other-${i}` }));

  // ── the measured shape: 90 in the fact-derived universe, 60 kept (the cap), PLUS 10 items the
  //    report carries from elsewhere. The old arithmetic said 90 − 70 = 20; the loss is 30.
  const merged = [...factDerived(cap), ...other(10)];
  const capped = TA.collectionOfCapped(merged, 90, cap);
  assert.equal(capped.state, "truncated", "a capped collection must not read as a complete one");
  assert.equal(capped.omitted, 30, `the stated loss is ${capped.omitted}, not 30 — the merged list's non-fact items were subtracted from a fact-only universe`);
  assert.equal(capped.items.length, merged.length, "the arm must be reading the list it was given, not a copy");
  assert.match(capped.reason, /30 fact-derived item\(s\)/, "the reason must state the same number the field does");
  assert.match(capped.reason, /60 of 90 kept/, "the reason must state both quantities, or a reader cannot re-derive the loss");
  assert.match(capped.reason, /NOT fact-derived/, "the reason must say the list also carries items outside this count");

  // ── the negative control: nothing was dropped ⇒ an ORDINARY collection, ⛔ not 「omitted: 0」.
  const whole = TA.collectionOfCapped([...factDerived(cap), ...other(4)], cap, cap);
  assert.equal(whole.state, "evaluated-nonzero", "a complete collection was labelled truncated");
  assert.equal(whole.omitted, null, "a complete collection carries an omitted COUNT — 「0 omitted」 and 「nothing to omit」 are different readings");
  assert.equal(whole.reason, null);

  // ── and the boundary: the loss is the same whichever way the merged list is composed.
  const noExtras = TA.collectionOfCapped(factDerived(cap), 90, cap);
  assert.equal(noExtras.omitted, 30, "with no extra items the two arithmetics agree — the arm would not distinguish them");
  const empty = TA.collectionOfCapped([], 0, 0);
  assert.equal(empty.state, "evaluated-zero", "an empty universe is evaluated-zero, not truncated");
  assert.equal(empty.omitted, null);
});

// ══ 6. THE OUTPUT CAP IS PER CALL, NOT A POOL DIVIDED BY SHARDS ══════════════════════════════
// MEASURED on `rep-20270101T161808Z-4a8448` (wesep, 16 shards): a unit answer was cut off mid-JSON
// and refused `answer-truncated` TWICE at the same size (40,366 tokens each). The cap had been
// `outputReserveTokens / shardCount` = 32,000 / 16 = 2,000, so a unit carrying several tasks, their
// relations and their open items could never fit — and because `answer-truncated` is a FORM defect it
// was re-asked byte-identically at the SAME cap, which cannot produce different bytes.
test("6 ARM OUTPUT-CAP-IS-PER-CALL: a shard's cap is the ACCEPTED per-call reserve (bounded by its own window), never a share of it", () => {
  const reserve = 32_000;
  const context = 500_000;
  const prompt = 40_000;

  // ── (a) THE MEASURED SHAPE: 16 shards, a 40k-token prompt, and the cap is still the reserve.
  assert.equal(TA.taskShardOutputReservation(reserve, prompt, context), reserve,
    "the per-shard cap is not the accepted per-call reserve — a corpus with many shards caps each answer at a fraction of it");
  // ⛔ THE NEGATIVE CONTROL, in arithmetic: if anyone reintroduces the division, this arm goes red.
  const divided = Math.max(1_024, Math.ceil(reserve / 16));
  assert.notEqual(TA.taskShardOutputReservation(reserve, prompt, context), divided,
    "the per-shard cap equals reserve/shardCount — the division that truncated wesep's unit is back");

  // ── (b) A LARGE PROMPT CANNOT BORROW MORE THAN ITS WINDOW LEAVES: input + output must fit the context.
  const tight = TA.taskShardOutputReservation(reserve, context - 5_000, context);
  assert.equal(tight, 5_000, `a shard whose prompt fills the window was still reserved ${tight} output tokens — its plan could never fit`);
  assert.ok(context - 5_000 + tight <= context, "the reservation does not fit inside the shard's own window");

  // ── (c) the floor still applies to a degenerate reserve, ⛔ never 0 (a 0 cap asks for no answer at all).
  assert.equal(TA.taskShardOutputReservation(0, prompt, context), 1_024, "a zero reserve did not fall back to the floor");
  assert.equal(TA.taskShardOutputReservation(Number.NaN, prompt, context), 1_024, "a non-numeric reserve did not fall back to the floor");
  assert.equal(TA.taskShardOutputReservation(4_096, 0, context), 4_096, "a small-but-legal reserve was not honoured");
});
