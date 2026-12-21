// @test-group product
// goal-analysis.test.mjs — the next-step projection (tasks/gap-goal-next-projection, AC-935).
//
// WHAT IS UNDER TEST:
//   · `goalNextProjection(records, gaps, taskFacts)` — the PURE Core function the goal-driver writes
//     into the round fact `goal-next` and the CLI `quay goal next` reads back. One row per ACTIVE
//     GOAL, ranked needs-human → stalled → workable → gap → world-gated → not-evaluated (ties by AC
//     id), with `owner` / `action.kind` drawn from enumerated vocabularies.
//   · the CLI read surface — exit 0 with the rows array when the fact covers every active goal,
//     exit 3 when NO round carries the fact, exit 1 when the fact exists but an active goal has no
//     row. The three outcomes must never collapse into "empty array + exit 0" (hard rule 3b).
//
// ⛔ NEGATIVE CONTROLS ARE THE POINT OF HALF THIS FILE: "no fact" and "one goal missing" both used to
// be expressible as an empty array. Each has its own assertion below, on the REAL CLI (subprocess),
// not just on the pure function.
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { QUAY_CLI, QUAY_NATIVE_CLI } from "./helpers/cli-entry.mjs";
import {
  goalNextProjection,
  GAP_STATES,
  GOAL_NEXT_OWNERS,
  GOAL_NEXT_ACTION_KINDS,
  GOAL_NEXT_PRIORITY,
  GOAL_DISPATCH_STATES,
  dispatchReadingOf,
  withDispatchReading,
} from "../src/core/goal-analysis.ts";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const NATIVE_PROVIDER_DIR = path.resolve(__dirname, "../../quay-native");

const _created = [];
function tmpDir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `goal-next-${tag}-`));
  _created.push(dir);
  return dir;
}
test.after(() => {
  for (const dir of _created) fs.rmSync(dir, { recursive: true, force: true });
});

// ── fixture helpers ───────────────────────────────────────────────────────────────────────────────

const goalRec = (id, status = "active") => ({ id, status });
const acRec = (id, goal, status = "active") => ({ id, goal, status });
const gap = (goal, ac, state, taskCount = 0) => ({ goal, ac, state, taskCount });
const task = (id, status, goalAc) => ({ id, status, goalAc });

/** The rank sequence, so an ordering assertion reads as the priority list it is checking. */
const ranks = (rows) => rows.map((r) => r.rank);

// ── AC2 — one row per active GOAL, and the declared order ─────────────────────────────────────────

test("AC2: every ACTIVE goal gets EXACTLY one row; inactive goals get none", () => {
  const records = [
    goalRec("GOAL-001"),
    goalRec("GOAL-002"),
    goalRec("GOAL-003"),
    goalRec("GOAL-004", "achieved"), // not active ⇒ ⛔ must not project a next step
    goalRec("GOAL-005", "draft"),
    acRec("AC-001", "GOAL-001"),
    acRec("AC-002", "GOAL-002"),
    acRec("AC-003", "GOAL-003"),
    acRec("AC-004", "GOAL-004"),
  ];
  const gaps = [
    gap("GOAL-001", "AC-001", "gap", 0),
    gap("GOAL-002", "AC-002", "world-gated", 3),
    gap("GOAL-003", "AC-003", "in-progress", 1),
    gap("GOAL-004", "AC-004", "gap", 0), // achieved goal's reading is NOT projected
  ];
  const rows = goalNextProjection(records, gaps, []);

  assert.deepEqual(rows.map((r) => r.goal), ["GOAL-001", "GOAL-002", "GOAL-003"], "one row per active goal, in priority order");
  assert.equal(new Set(rows.map((r) => r.goal)).size, rows.length, "no goal appears twice");
  assert.ok(!rows.some((r) => r.goal === "GOAL-004" || r.goal === "GOAL-005"), "inactive goals are absent");
});

test("AC2: ordering is needs-human → stalled → workable → gap → world-gated → not-evaluated, ties by AC id", () => {
  const records = [goalRec("GOAL-001")];
  const gaps = [
    gap("GOAL-001", "AC-006", "not-evaluated", null),
    gap("GOAL-001", "AC-005", "world-gated", 2),
    gap("GOAL-001", "AC-004", "gap", 0),
    gap("GOAL-001", "AC-003", "workable", 1),
    gap("GOAL-001", "AC-002", "stalled", 1),
    gap("GOAL-001", "AC-001", "stalled", 1),
  ];
  // AC-001 has a task parked needs-human ⇒ it outranks the plain stalled AC-002 even though its AC id
  // sorts FIRST anyway; the assertion below also pins the AC-id tie-break for the two not-humans.
  const taskFacts = [task("gap-a", "needs-human", "AC-001"), task("gap-b", "todo", "AC-002")];
  const rows = goalNextProjection(records, gaps, taskFacts);

  assert.equal(rows.length, 1, "one goal ⇒ one row");
  const chosen = rows[0];
  assert.equal(chosen.goal, "GOAL-001");
  assert.equal(chosen.ac, "AC-001", "the needs-human AC wins the goal's single row");
  assert.equal(chosen.rank, "needs-human", "the rank is escalated above `stalled`");
  assert.equal(chosen.gapState, "stalled", "the underlying reading is NOT rewritten (⛔ the projection is not a second gap reading)");
  assert.equal(chosen.owner, "human");
  assert.equal(chosen.action.kind, "ask-human");

  // Same-state tie-break, on a goal whose gaps share one state: the LOWEST AC id wins.
  const tie = goalNextProjection(
    [goalRec("GOAL-001")],
    [gap("GOAL-001", "AC-010", "gap", 0), gap("GOAL-001", "AC-009", "gap", 0)],
    [],
  );
  assert.equal(tie[0].ac, "AC-009", "ties are broken by AC id (numeric-aware: AC-9 < AC-10)");

  // Global ordering: a fresh fixture with one goal per state, inserted in REVERSE priority order
  // (so a comparator that returned input order would fail this).
  const order = ["not-evaluated", "world-gated", "gap", "workable", "stalled"];
  const records2 = order.map((_, i) => goalRec(`GOAL-10${i}`));
  const gaps2 = order.map((state, i) => gap(`GOAL-10${i}`, `AC-10${i}`, state, state === "not-evaluated" ? null : 1));
  const rows2 = goalNextProjection(records2, gaps2, []);
  assert.deepEqual(ranks(rows2), ["stalled", "workable", "gap", "world-gated", "not-evaluated"], "declared priority order");
  // …and that order is the EXPORTED one, filtered to the ranks this fixture actually has (the
  // `needs-human` rank needs a task snapshot, and the blocked-* ranks need a blocker, so all four are
  // absent here by construction — ⛔ the fixture is not extended to cover every rank, which would
  // turn this into a test of the fixture).
  assert.deepEqual(ranks(rows2), GOAL_NEXT_PRIORITY.filter((r) => order.includes(r)), "the five ranks are the exported priority verbatim");
});

// ── AC3 — the vocabularies are enumerations, and a missing reading is its own value ──────────────

test("AC3: owner / action.kind / gapState are always values from the exported enums", () => {
  const records = [goalRec("GOAL-001")];
  const gaps = [
    gap("GOAL-001", "AC-001", "gap", 0),
    gap("GOAL-001", "AC-002", "workable", 1),
    gap("GOAL-001", "AC-003", "world-gated", 1),
    gap("GOAL-001", "AC-004", "stalled", 1),
    gap("GOAL-001", "AC-005", "not-evaluated", null),
    gap("GOAL-001", "AC-006", "in-progress", 1),
    gap("GOAL-001", "AC-007", "standing-ok", 0),
  ];
  // One projection per state ⇒ every mapping is exercised, not just the winner.
  for (const g of gaps) {
    const [row] = goalNextProjection(records, [g], []);
    assert.ok(GAP_STATES.includes(row.gapState), `gapState ${row.gapState} is a declared GapState`);
    assert.ok(GOAL_NEXT_OWNERS.includes(row.owner), `owner ${row.owner} is a declared owner`);
    assert.ok(GOAL_NEXT_ACTION_KINDS.includes(row.action.kind), `action.kind ${row.action.kind} is a declared kind`);
    assert.equal(typeof row.action.reason, "string");
    assert.ok(row.action.reason.length > 0, "an action always says WHY");
    assert.ok(row.ac.length > 0, "ac is never empty");
    assert.deepEqual(row.evidenceRefs, [`gap:${g.ac}`], "evidenceRefs point at the gap reading when no task is linked");
  }
  // The mapping itself (spot checks on the states whose owner is NOT the driver).
  const byAc = (ac) => goalNextProjection(records, gaps.filter((g) => g.ac === ac), [])[0];
  assert.equal(byAc("AC-003").owner, "world", "world-gated ⇒ world");
  assert.equal(byAc("AC-003").action.kind, "wait", "world-gated ⇒ wait");
  assert.equal(byAc("AC-004").owner, "worker", "stalled ⇒ worker");
  assert.equal(byAc("AC-004").action.kind, "fix-artifacts", "stalled ⇒ fix-artifacts");
  assert.equal(byAc("AC-001").action.kind, "file-task", "gap ⇒ file-task");
});

// ── AC4 (gap-goal-driver-blocked-taxonomy) — the three blocked causes map to three DIFFERENT
//    owners/actions, and the blocker travels through the projection verbatim ───────────────────────

test("AC4: blocked-needs-human / -promotion / -dispatch project to human-ask-human / worker-fix-artifacts / worker-fix-dispatch", () => {
  const records = [goalRec("GOAL-001"), goalRec("GOAL-002"), goalRec("GOAL-003")];
  const blocker = (cause, id) => ({ cause, tasks: [{ id, cause }] });
  const gaps = [
    { ...gap("GOAL-001", "AC-001", "blocked-needs-human", 1), blocker: blocker("blocked-needs-human", "t-nh") },
    { ...gap("GOAL-002", "AC-002", "blocked-promotion", 1), blocker: blocker("blocked-promotion", "t-todo") },
    { ...gap("GOAL-003", "AC-003", "blocked-dispatch", 1), blocker: blocker("blocked-dispatch", "t-ready") },
  ];
  const rows = goalNextProjection(records, gaps, []);
  const byAc = new Map(rows.map((r) => [r.ac, r]));

  assert.equal(byAc.get("AC-001").owner, "human", "needs-human ⇒ a HUMAN moves it");
  assert.equal(byAc.get("AC-001").action.kind, "ask-human");
  assert.equal(byAc.get("AC-002").owner, "worker", "promotion ⇒ a worker fixes the artifacts");
  assert.equal(byAc.get("AC-002").action.kind, "fix-artifacts");
  assert.equal(byAc.get("AC-003").owner, "worker", "dispatch ⇒ a worker fixes the dispatch blocker");
  assert.equal(byAc.get("AC-003").action.kind, "fix-dispatch", "⛔ its own action, not the promotion one");
  assert.deepEqual(
    new Set(rows.map((r) => `${r.owner}/${r.action.kind}`)),
    new Set(["human/ask-human", "worker/fix-artifacts", "worker/fix-dispatch"]),
    "three causes ⇒ three distinct owner/action pairs (⛔ none collapses into another)",
  );
  for (const row of rows) {
    assert.equal(row.blocker.cause, row.gapState, "the blocker travels verbatim from the reading");
    assert.equal(row.rank, row.gapState, "each blocked state is its own rank (no flattening back to stalled)");
  }
  // ⛔ the legacy `stalled` literal is still ACCEPTED as input (older carriers / fixtures) — it just is
  // never produced any more; dropping it would make old rows unprojectable.
  const [legacy] = goalNextProjection([goalRec("GOAL-001")], [gap("GOAL-001", "AC-001", "stalled", 1)], []);
  assert.equal(legacy.rank, "stalled");
  assert.equal(legacy.blocker, null, "a legacy row has no blocker (⛔ not an empty one)");
});

test("AC3 negative control: a goal with NO gap reading is `not-evaluated`, ⛔ never 'nothing to do'", () => {
  const records = [goalRec("GOAL-001"), acRec("AC-001", "GOAL-001")];
  const rows = goalNextProjection(records, [], null);
  assert.equal(rows.length, 1, "the active goal still gets its row");
  assert.equal(rows[0].gapState, "not-evaluated", "no reading ⇒ NOT-EVALUATED (its own value)");
  assert.equal(rows[0].rank, "not-evaluated");
  assert.equal(rows[0].ac, "AC-001", "the row names a real criterion of that goal, so `ac` is never empty");
  assert.deepEqual(rows[0].evidenceRefs, ["gap:GOAL-001:absent"], "the evidence says WHAT was absent");

  // Control on the other side: the SAME goal with a real reading is NOT not-evaluated.
  const withReading = goalNextProjection(records, [gap("GOAL-001", "AC-001", "gap", 0)], null);
  assert.equal(withReading[0].gapState, "gap", "control: a real reading projects its real state");
});

// ── gap-meta-fallbackrow: the two causes of "no gap entry" must NOT wear one row ──────────────────
//
// THE DEFECT: an ACTIVE goal whose ACs are ALL draft (GOAL-926: AC-1033..AC-1041) and a goal whose
// COMMITTED AC the gap reading lost both projected to `not-evaluated` /
// "restore the reading" — so the driver was told to repair an instrument that was fine, and a real
// instrument loss could not be told apart from a legitimately empty population (hard rule 3b).
test("gap-meta-fallbackrow: a goal whose ACs are ALL draft is `uncommitted-acs`, ⛔ not an instrument failure", () => {
  const records = [
    goalRec("GOAL-001"),
    acRec("AC-002", "GOAL-001", "draft"),
    acRec("AC-001", "GOAL-001", "draft"), // deliberately out of id order: the row sorts
  ];
  const [row] = goalNextProjection(records, [], null);

  assert.equal(row.gapState, "uncommitted-acs", "an all-draft AC population is its OWN state");
  assert.equal(row.rank, "uncommitted-acs", "the state is its own rank (⛔ flattened into not-evaluated)");
  assert.ok(GAP_STATES.includes(row.gapState), "the new value is part of the declared vocabulary");
  assert.equal(row.owner, "driver", "the driver's draft-AC triage is who moves it");
  assert.equal(row.action.kind, "fix-artifacts", "what is missing is the ACs, not an instrument");
  assert.doesNotMatch(row.action.reason, /restore the reading/, "⛔ must NOT tell the driver to restore a healthy instrument");
  assert.equal(row.ac, "AC-001", "`ac` is the first criterion in NUMERIC id order");
  assert.deepEqual(
    row.evidenceRefs,
    ["ac:AC-001:draft", "ac:AC-002:draft"],
    "the evidence NAMES each uncommitted AC (with its status), sorted — not a bare absence token",
  );
  assert.equal(row.blocker, null, "not a blocked reading — `null`, ⛔ not an empty blocker");

  // NEGATIVE CONTROL (the other cause): the SAME goal with a COMMITTED AC and no reading entry is a
  // genuine instrument gap — `not-evaluated` / restore the reading.
  const lost = goalNextProjection([goalRec("GOAL-001"), acRec("AC-001", "GOAL-001", "active")], [], null);
  assert.equal(lost[0].gapState, "not-evaluated", "a committed AC the reading lost IS the instrument case");
  assert.match(lost[0].action.reason, /restore the reading/, "and THAT row keeps the restore-the-reading action");
  assert.notEqual(lost[0].gapState, row.gapState, "the two causes never share a gapState");
});

test("gap-meta-fallbackrow: the abandoned statuses are enumerated too, and an UNKNOWN status is not claimed", () => {
  // `superseded` / `retired` are equally outside the reading's population — same cause, same row.
  for (const status of ["superseded", "retired"]) {
    const [row] = goalNextProjection([goalRec("GOAL-001"), acRec("AC-001", "GOAL-001", status)], [], null);
    assert.equal(row.gapState, "uncommitted-acs", `${status} is out of the reading's population`);
    assert.deepEqual(row.evidenceRefs, [`ac:AC-001:${status}`], `the evidence carries the ACTUAL ${status} status`);
  }
  // Hard rule 6: an UNREADABLE status is "not checked", ⛔ never "not committed" — so it must NOT be
  // claimed as `uncommitted-acs`; it falls through to the instrument row instead.
  const [unknown] = goalNextProjection([goalRec("GOAL-001"), { id: "AC-001", goal: "GOAL-001" }], [], null);
  assert.equal(unknown.gapState, "not-evaluated", "a missing status is not evidence of an uncommitted AC");
});

test("AC3: an unreadable task snapshot never INVENTS a needs-human escalation", () => {
  const records = [goalRec("GOAL-001")];
  const gaps = [gap("GOAL-001", "AC-001", "stalled", 1)];
  const rows = goalNextProjection(records, gaps, null);
  assert.equal(rows[0].rank, "stalled", "taskFacts === null ⇒ no escalation (missing = not checked, ⛔ not 'no')");
  assert.equal(rows[0].owner, "worker");
  // Control: with the snapshot readable the escalation DOES happen.
  const escalated = goalNextProjection(records, gaps, [task("t1", "needs-human", "AC-001")]);
  assert.equal(escalated[0].rank, "needs-human", "control: the same gap escalates when the snapshot says so");
  assert.equal(escalated[0].owner, "human");
});

// ── purity / no side effects ─────────────────────────────────────────────────────────────────────

test("the projection is PURE: same inputs ⇒ same output, and it mutates neither input array", () => {
  const records = [goalRec("GOAL-001"), goalRec("GOAL-002")];
  const gaps = [
    gap("GOAL-002", "AC-002", "gap", 0),
    gap("GOAL-001", "AC-001", "world-gated", 1),
  ];
  const taskFacts = [task("t1", "todo", "AC-001")];
  const recordsBefore = JSON.stringify(records);
  const gapsBefore = JSON.stringify(gaps);
  const factsBefore = JSON.stringify(taskFacts);

  const a = goalNextProjection(records, gaps, taskFacts);
  const b = goalNextProjection(records, gaps, taskFacts);
  assert.deepEqual(a, b, "deterministic");
  assert.deepEqual(a.map((r) => r.goal), ["GOAL-002", "GOAL-001"], "goal order follows the rank, not the input order");
  assert.equal(JSON.stringify(records), recordsBefore, "records untouched");
  assert.equal(JSON.stringify(gaps), gapsBefore, "gaps untouched");
  assert.equal(JSON.stringify(taskFacts), factsBefore, "taskFacts untouched");

  // Reversing the input order must NOT change the answer — the comparator, not the array order,
  // decides. (Without this, a round's row set would depend on file-read order.)
  assert.deepEqual(goalNextProjection(records, [...gaps].reverse(), taskFacts), a, "input order is irrelevant");
});

test("no active goals ⇒ an empty array (a real measurement, not an error)", () => {
  assert.deepEqual(goalNextProjection([], [], null), []);
  assert.deepEqual(goalNextProjection([goalRec("GOAL-001", "achieved")], [gap("GOAL-001", "AC-001", "gap", 0)], null), []);
});

// ── AC4 — the CLI read surface (real subprocess) ─────────────────────────────────────────────────

/** A REAL workspace: `.quay/config.yml` naming the native Provider, `tasks/`, `goals/`. */
function seedWorkspace(tag, { goals = [] } = {}) {
  const root = tmpDir(tag);
  const tasksDir = path.join(root, "tasks");
  const goalsDir = path.join(root, "goals");
  fs.mkdirSync(tasksDir, { recursive: true });
  fs.mkdirSync(goalsDir, { recursive: true });
  fs.mkdirSync(path.join(root, ".quay"), { recursive: true });
  fs.writeFileSync(
    path.join(root, ".quay", "config.yml"),
    [
      "providers:",
      "  native:",
      "    enabled: true",
      `    path: ${JSON.stringify(NATIVE_PROVIDER_DIR)}`,
      `    tasks_dir: ${JSON.stringify(tasksDir)}`,
      `    mcp_entry: ["node", ${JSON.stringify(QUAY_NATIVE_CLI)}, "mcp"]`,
      "    env:",
      `      QUAY_NATIVE_TASKS_DIR: ${JSON.stringify(tasksDir)}`,
      "",
    ].join("\n"),
    "utf8",
  );
  for (const g of goals) {
    fs.writeFileSync(
      path.join(goalsDir, `${g.id}-fixture.md`),
      ["---", `id: ${g.id}`, `title: ${JSON.stringify(g.id)}`, `status: ${g.status}`, `kind: ${g.kind}`,
        ...(g.goal ? [`goal: ${g.goal}`] : []), "---", "", `${g.id} fixture body`, ""].join("\n"),
      "utf8",
    );
  }
  return { root };
}

/** One round record, exactly the envelope `computeRoundRecord` writes (facts[] + round/ts/run_id). */
function writeRoundFact(root, { round = 7, rows, evaluated = true, extraFacts = [] }) {
  const rec = {
    round,
    run_id: "test-run",
    pid: 1,
    ts: "2026-11-07T00:00:00.000Z",
    halted: false,
    facts: [
      { name: "goal-ring", value: { goalCount: rows.length }, state: "verified", reason: "fixture" },
      { name: "goal-next", value: { rows, evaluated, cause: evaluated ? null : "fixture-cause" }, state: evaluated ? "verified" : "not-evaluated", reason: evaluated ? "fixture" : "fixture-cause" },
      ...extraFacts,
    ],
    stopped_mid_round: false,
    skipped_routines: [],
  };
  fs.appendFileSync(path.join(root, ".quay", "goal-round.jsonl"), `${JSON.stringify(rec)}\n`, "utf8");
}

function runGoalNext(root, args = []) {
  const r = spawnSync("node", ["--experimental-strip-types", QUAY_CLI, "goal", "next", "--root", root, ...args], {
    cwd: root,
    encoding: "utf8",
  });
  return { status: r.status, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

/** AC-948's contract on the read surface: the PROJECTION fields are the fact's row byte for byte (the
 *  CLI still must not re-compute the projection), while `dispatch` is the read-time control-plane
 *  reading ⛔ NOT part of the carrier round-trip. Splitting the two is the point: a stale `running`
 *  written into the carrier must never satisfy this helper's dispatch assertions. */
function assertProjectionFields(parsed, rows) {
  assert.ok(Array.isArray(parsed), "stdout is a JSON ARRAY (AC-935's criterion parses it as one)");
  assert.equal(parsed.length, rows.length, "one row per projected goal");
  for (let i = 0; i < rows.length; i++) {
    const { dispatch, ...projection } = parsed[i];
    assert.deepEqual(projection, rows[i], "the projection fields are the fact's row, byte for byte (no re-computation)");
    assert.ok(dispatch && typeof dispatch === "object", "every row carries a dispatch reading (AC-948)");
    assert.ok(GOAL_DISPATCH_STATES.includes(dispatch.state), `dispatch.state ${JSON.stringify(dispatch.state)} is one of the three states`);
    assert.equal(typeof dispatch.reason, "string", "the dispatch reading names its source");
  }
}

/** Write the worker control plane the way the drivers do (only the keys `goal next` reads matter). */
function writeWorkerControl(root, state) {
  fs.writeFileSync(path.join(root, ".quay", "worker-control.json"), JSON.stringify(state), "utf8");
}

const ACTIVE_GOALS = [
  { id: "GOAL-001", status: "active", kind: "goal" },
  { id: "AC-001", status: "active", kind: "criterion", goal: "GOAL-001" },
];

test("AC4: a complete fact exits 0 and prints exactly its rows array", () => {
  const { root } = seedWorkspace("ok", { goals: ACTIVE_GOALS });
  const rows = goalNextProjection(
    [goalRec("GOAL-001"), acRec("AC-001", "GOAL-001")],
    [gap("GOAL-001", "AC-001", "gap", 0)],
    [],
  );
  writeRoundFact(root, { rows });

  const r = runGoalNext(root, ["--json"]);
  assert.equal(r.status, 0, `exit 0 (stderr: ${r.stderr.slice(0, 400)})`);
  const parsed = JSON.parse(r.stdout);
  // NEW CONTRACT (AC-948, not a regression): the projection fields are still the fact's rows byte for
  // byte, but every row now ALSO carries `dispatch` — the control-plane reading taken at READ time.
  // This workspace has no `.quay/worker-control.json`, so the documented default applies ⇒ running.
  assertProjectionFields(parsed, rows);
  for (const row of parsed) assert.equal(row.dispatch.state, "running", "absent control file ⇒ documented halted=false ⇒ running");
  assert.match(r.stderr, /projection from round 7/, "provenance goes to stderr, never into the array");
});

test("AC4 negative control: NO fact in any round ⇒ exit 3 NOT-EVALUATED, ⛔ never an empty array with exit 0", () => {
  const { root } = seedWorkspace("no-fact", { goals: ACTIVE_GOALS });
  // A round that ran but produced NO goal-next fact (e.g. an older driver build).
  fs.writeFileSync(
    path.join(root, ".quay", "goal-round.jsonl"),
    `${JSON.stringify({ round: 3, run_id: "r", ts: "2026-11-07T00:00:00.000Z", facts: [{ name: "goal-ring", value: {}, state: "verified", reason: "" }] })}\n`,
    "utf8",
  );
  const r = runGoalNext(root, ["--json"]);
  assert.equal(r.status, 3, `exit 3 (stderr: ${r.stderr.slice(0, 400)})`);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.evaluated, false, "the JSON says NOT-EVALUATED");
  assert.ok(!Array.isArray(parsed), "⛔ the not-evaluated shape is NOT an array — the two must be distinguishable");
  assert.match(parsed.reason, /no goal-next fact/);

  // Control: NO round carrier at all is the SAME reading (exit 3), not a different, emptier one.
  const empty = seedWorkspace("no-carrier", { goals: ACTIVE_GOALS });
  const r2 = runGoalNext(empty.root, ["--json"]);
  assert.equal(r2.status, 3, "missing carrier ⇒ exit 3");
  assert.equal(JSON.parse(r2.stdout).evaluated, false);
});

test("AC4 negative control: a fact that misses an ACTIVE goal ⇒ exit 1, naming the goal", () => {
  const { root } = seedWorkspace("missing-row", {
    goals: [...ACTIVE_GOALS, { id: "GOAL-002", status: "active", kind: "goal" }, { id: "AC-002", status: "active", kind: "criterion", goal: "GOAL-002" }],
  });
  // A projection from BEFORE GOAL-002 was activated: covers only GOAL-001.
  writeRoundFact(root, { rows: goalNextProjection([goalRec("GOAL-001"), acRec("AC-001", "GOAL-001")], [gap("GOAL-001", "AC-001", "gap", 0)], []) });

  const r = runGoalNext(root, ["--json"]);
  assert.equal(r.status, 1, `exit 1 (stderr: ${r.stderr.slice(0, 400)})`);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.ok, false);
  assert.equal(parsed.cause, "missing-row");
  assert.deepEqual(parsed.missing, ["GOAL-002"], "the missing goal is NAMED, not just counted");
});

test("AC4: zero active goals + a complete (empty) fact ⇒ exit 0 and an empty array", () => {
  const { root } = seedWorkspace("zero", {
    goals: [{ id: "GOAL-001", status: "achieved", kind: "goal" }, { id: "AC-001", status: "achieved", kind: "criterion", goal: "GOAL-001" }],
  });
  writeRoundFact(root, { rows: [] });
  const r = runGoalNext(root, ["--json"]);
  assert.equal(r.status, 0, `exit 0 (stderr: ${r.stderr.slice(0, 400)})`);
  assert.deepEqual(JSON.parse(r.stdout), [], "an empty array here means 'read it, no active goals'");
});

test("AC4: a malformed row makes the CARRIER unreadable (exit 3), ⛔ never a silently dropped row", () => {
  const { root } = seedWorkspace("malformed", { goals: ACTIVE_GOALS });
  writeRoundFact(root, {
    rows: [{ goal: "GOAL-001", ac: "AC-001", gapState: "not-a-state", rank: "gap", owner: "driver", action: { kind: "file-task", reason: "x" }, evidenceRefs: ["gap:AC-001"] }],
  });
  const r = runGoalNext(root, ["--json"]);
  assert.equal(r.status, 3, `exit 3 (stderr: ${r.stderr.slice(0, 400)})`);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.evaluated, false);
  assert.match(parsed.reason, /malformed goal-next row/);
});

test("AC4: --round-log overrides the carrier path (and a stopped-mid-round record is skipped, not fatal)", () => {
  const { root } = seedWorkspace("override", { goals: ACTIVE_GOALS });
  const alt = path.join(root, "alt-round.jsonl");
  const rows = goalNextProjection([goalRec("GOAL-001"), acRec("AC-001", "GOAL-001")], [gap("GOAL-001", "AC-001", "gap", 0)], []);
  fs.writeFileSync(alt, "", "utf8");
  fs.appendFileSync(alt, `${JSON.stringify({ round: 1, run_id: "r", ts: "t", facts: [] })}\n`);
  fs.appendFileSync(alt, `${JSON.stringify({ round: 2, run_id: "r", ts: "t", facts: [{ name: "goal-next", value: { rows, evaluated: true, cause: null }, state: "verified", reason: "" }] })}\n`);
  // A TRUNCATED round (stop request) is the newest line and legitimately carries no fact.
  fs.appendFileSync(alt, `${JSON.stringify({ round: 3, run_id: "r", ts: "t", facts: [{ name: "goal-ring", value: { stopped_mid_round: true }, state: "not-evaluated", reason: "stopped-mid-round" }], stopped_mid_round: true })}\n`);

  const r = runGoalNext(root, ["--json", "--round-log", alt]);
  assert.equal(r.status, 0, `exit 0 (stderr: ${r.stderr.slice(0, 400)})`);
  assertProjectionFields(JSON.parse(r.stdout), rows);
  assert.match(r.stderr, /projection from round 2/, "the provenance names the round that DID produce it");
});

// ── DISPATCH — the three-state worker-control reading (tasks/gap-goal-next-dispatch-three-state-reading, AC-948)
//
// THE DEFECT. A drained worker driver (`worker-control.json` halted:true) coexisted with a `goal next`
// projection that presented the loop as self-driving. The projection is a ROUND SNAPSHOT; the control
// plane is the direct quantity, so the reading must be taken at READ time — the freshness test below
// is the negative control that makes "pass the carrier value through" fail.
//
// ⛔ THREE STATES, NEVER A BOOLEAN: "could not read the control plane" (not-evaluated) must not wear
// the shape of "read it, open" (running) NOR of "deliberately stopped" (halted).

test("AC-948: dispatchReadingOf maps the control-plane read onto the three enumerated states", () => {
  assert.equal(dispatchReadingOf({ halted: true }).state, "halted", "halted:true ⇒ halted");
  assert.equal(dispatchReadingOf({ halted: false }).state, "running", "halted:false ⇒ running");
  assert.equal(dispatchReadingOf({ halted: false, present: false }).state, "running", "absent file ⇒ documented default (running)");
  assert.match(dispatchReadingOf({ halted: false, present: false }).reason, /no worker-control\.json/, "…and the reason names the absence");
  assert.equal(dispatchReadingOf(null).state, "not-evaluated", "no reading ⇒ not-evaluated, ⛔ never running");
  assert.equal(dispatchReadingOf(null, "unparseable control state").state, "not-evaluated", "a read problem ⇒ not-evaluated");
  assert.equal(dispatchReadingOf({ halted: true }, "EACCES").state, "not-evaluated", "a problem WINS over a fail-closed halted:true — the instrument failure stays visible");
  // The three values are pairwise distinguishable (hard rule 3b).
  assert.equal(new Set([dispatchReadingOf({ halted: true }).state, dispatchReadingOf({ halted: false }).state, dispatchReadingOf(null).state]).size, 3);
  assert.ok(GOAL_DISPATCH_STATES.length === 3 && GOAL_DISPATCH_STATES.includes("not-evaluated"));
});

test("AC-948: withDispatchReading attaches the SAME reading to every row, and a MISSING reading defaults to not-evaluated", () => {
  const rows = [{ goal: "GOAL-001", ac: "AC-001" }, { goal: "GOAL-002", ac: "AC-002" }];
  const halted = withDispatchReading(rows, { state: "halted", reason: "fixture" });
  assert.deepEqual(halted.map((r) => r.dispatch.state), ["halted", "halted"]);
  assert.equal(halted[0].dispatch.reason, "fixture");
  assert.equal(rows[0].dispatch, undefined, "the input rows are untouched");

  // ⛔ THE DEFAULT IS not-evaluated, NOT running: an unattached reading is not evidence dispatch is open.
  for (const missing of [null, undefined, { state: "bogus", reason: "x" }]) {
    const got = withDispatchReading(rows, missing);
    assert.deepEqual(got.map((r) => r.dispatch.state), ["not-evaluated", "not-evaluated"], `missing reading ${JSON.stringify(missing)} ⇒ not-evaluated`);
  }
  // A stale `dispatch` smuggled onto a row is OVERWRITTEN by the reading of record.
  const stale = withDispatchReading([{ goal: "GOAL-001", dispatch: { state: "running", reason: "stale carrier" } }], { state: "halted", reason: "live" });
  assert.equal(stale[0].dispatch.state, "halted", "the read-time reading wins over a carrier value");
});

test("AC-948: the control plane is read at READ time — halted / running / absent / unparseable are four separable readings", () => {
  const projection = () => goalNextProjection([goalRec("GOAL-001"), acRec("AC-001", "GOAL-001")], [gap("GOAL-001", "AC-001", "gap", 0)], []);

  const read = (tag, controlFile) => {
    const { root } = seedWorkspace(tag, { goals: ACTIVE_GOALS });
    writeRoundFact(root, { rows: projection() });
    if (controlFile !== undefined) fs.writeFileSync(path.join(root, ".quay", "worker-control.json"), controlFile, "utf8");
    const r = runGoalNext(root, ["--json"]);
    assert.equal(r.status, 0, `${tag}: exit 0 (stderr: ${r.stderr.slice(0, 400)})`);
    const parsed = JSON.parse(r.stdout);
    assertProjectionFields(parsed, projection());
    return parsed[0].dispatch;
  };

  const halted = read("dispatch-halted", JSON.stringify({ halted: true, halted_by: "fixture-drain" }));
  const running = read("dispatch-running", JSON.stringify({ halted: false }));
  const absent = read("dispatch-absent", undefined);
  const unparseable = read("dispatch-unparseable", "{not json at all");

  assert.equal(halted.state, "halted");
  assert.equal(running.state, "running");
  assert.equal(absent.state, "running");
  assert.match(absent.reason, /no worker-control\.json/, "absent file names itself — 'never written' is distinguishable from 'written halted=false'");
  assert.equal(unparseable.state, "not-evaluated", "an unreadable control plane ⇒ not-evaluated, ⛔ never running and ⛔ never halted");
  // All four readings are pairwise distinguishable where it matters: not-evaluated ≠ halted ≠ running.
  assert.equal(new Set([halted.state, running.state, absent.state, unparseable.state]).size, 3);
  assert.notEqual(unparseable.reason, halted.reason, "absent/failed readings never share the halted reason");
});

test("AC-948 negative control (freshness): a carrier row that says dispatch running is OVERRIDDEN by a post-hoc drain", () => {
  const { root } = seedWorkspace("dispatch-fresh", { goals: ACTIVE_GOALS });
  // The round was written while the dispatch plane was OPEN — the exact defect shape: a stale `running`
  // riding in the carrier. If the CLI ever passes the carrier sub-object through, this test goes red.
  const rows = goalNextProjection([goalRec("GOAL-001"), acRec("AC-001", "GOAL-001")], [gap("GOAL-001", "AC-001", "gap", 0)], [])
    .map((row) => ({ ...row, dispatch: { state: "running", reason: "stale carrier value (pre-drain round)" } }));
  writeRoundFact(root, { rows });
  // …and THEN the plane is drained.
  writeWorkerControl(root, { halted: true, halted_by: "quay-driver-drain", halted_at: "2026-12-04T19:04:02.138Z" });

  const r = runGoalNext(root, ["--json"]);
  assert.equal(r.status, 0, `exit 0 (stderr: ${r.stderr.slice(0, 400)})`);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.length, rows.length);
  for (const row of parsed) {
    assert.equal(row.dispatch.state, "halted", "the READ-TIME control plane decides, not the round fact");
    assert.notEqual(row.dispatch.reason, "stale carrier value (pre-drain round)");
  }
});

test("AC-948 AC5: text mode prints dispatch=<state> per row and agrees with --json (NOT-EVALUATED spelled out)", () => {
  const rows = goalNextProjection([goalRec("GOAL-001"), acRec("AC-001", "GOAL-001")], [gap("GOAL-001", "AC-001", "gap", 0)], []);

  const haltedWs = seedWorkspace("dispatch-text-halted", { goals: ACTIVE_GOALS });
  writeRoundFact(haltedWs.root, { rows });
  writeWorkerControl(haltedWs.root, { halted: true });
  const j = runGoalNext(haltedWs.root, ["--json"]);
  const t = runGoalNext(haltedWs.root);
  assert.equal(j.status, 0, `json exit 0 (stderr: ${j.stderr.slice(0, 400)})`);
  assert.equal(t.status, 0, `text exit 0 (stderr: ${t.stderr.slice(0, 400)})`);
  const jsonStates = JSON.parse(j.stdout).map((r) => r.dispatch.state);
  const textStates = t.stdout.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("(")).map((l) => {
    const m = l.match(/(?:^|\t)dispatch=([^\t]+)/);
    assert.ok(m, `text row carries dispatch=<state>: ${l}`);
    return m[1];
  });
  assert.deepEqual(textStates, jsonStates, "text and --json report the same per-row state");
  assert.deepEqual(jsonStates, ["halted"]);

  const badWs = seedWorkspace("dispatch-text-bad", { goals: ACTIVE_GOALS });
  writeRoundFact(badWs.root, { rows });
  fs.writeFileSync(path.join(badWs.root, ".quay", "worker-control.json"), "{not json", "utf8");
  const t2 = runGoalNext(badWs.root);
  assert.equal(t2.status, 0, `text exit 0 (stderr: ${t2.stderr.slice(0, 400)})`);
  assert.match(t2.stdout, /dispatch=NOT-EVALUATED/, "an unreadable control plane prints the spelled-out NOT-EVALUATED, ⛔ never running");
  assert.doesNotMatch(t2.stdout, /dispatch=running/);
});

// ── PERSISTENCE — how long has this row looked the same? ────────────────────────────────────────
// (tasks/gap-goal-next-unchanged-rounds-escalation, AC-943)
//
// WHY THIS BLOCK EXISTS. Every other test here projects ONE round. A single round is a snapshot: the
// `world-gated` row is byte-identical whether the wait just started or has been stuck for 53 rounds,
// and production measured exactly that (2026-11-06: the same GOAL-914/AC-936 wait row across 6
// consecutive rounds). The persistence dimension is the fix, and the two ways it goes WRONG are both
// negative controls below:
//   · counting the PRESENTED row ⇒ the escalation resets its own streak (escalate at 8, back to 1 at
//     9, escalate again at 16) while every single-round reading still "looks right";
//   · treating "history unreadable" as "first round" ⇒ an instrument failure wears the shape of a
//     good reading (hard rule 3b).

/** One earlier round's rows, as the round carrier stores them. */
const histRound = (rows, round = 1) => ({ round, rows });

/** A `world-gated` row exactly as the driver writes it — the fixture is the REAL row shape, so a
 *  test that passes here is a statement about what production emits. */
const waitRow = (over = {}) => ({
  goal: "GOAL-001",
  ac: "AC-001",
  gapState: "world-gated",
  rank: "world-gated",
  owner: "world",
  action: { kind: "wait", reason: "criterion reads a production carrier; the truth is a future production event" },
  evidenceRefs: ["gap:AC-001"],
  blocker: null,
  streakKey: "AC-001|world-gated|world-gated|world|wait",
  unchangedRounds: 1,
  unchangedRoundsEvaluated: true,
  escalated: false,
  ...over,
});

/** `n` previous rounds that all carry the SAME waiting row (oldest → newest). */
const waitHistory = (n, over = {}) => Array.from({ length: n }, (_, i) => histRound([waitRow(over)], i + 1));

const WORLD_GATED = () => ({
  records: [goalRec("GOAL-001")],
  gaps: [gap("GOAL-001", "AC-001", "world-gated", 3)],
});

test("AC2 persistence: history=[] ⇒ every row is the FIRST round of its run (1 / evaluated)", () => {
  const { records, gaps } = WORLD_GATED();
  const rows = goalNextProjection(records, gaps, [], []);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].unchangedRounds, 1, "no history ⇒ this round is the first of the run");
  assert.equal(rows[0].unchangedRoundsEvaluated, true, "the history WAS read (it was empty) — ⛔ not 'not evaluated'");
  assert.equal(rows[0].escalated, false);
  assert.equal(rows[0].streakKey, "AC-001|world-gated|world-gated|world|wait", "the signature is the PRE-escalation one");
  // Omitting the argument entirely is the same reading as passing `[]` (both = "read it, nothing back").
  assert.deepEqual(goalNextProjection(records, gaps, []), rows, "the default is [] and it agrees");
});

test("AC2 persistence: 7 identical prior rounds + this one (= 8) is STILL a wait", () => {
  const { records, gaps } = WORLD_GATED();
  const rows = goalNextProjection(records, gaps, [], waitHistory(7));
  assert.equal(rows[0].unchangedRounds, 8, "7 prior + this round");
  assert.equal(rows[0].unchangedRoundsEvaluated, true);
  assert.equal(rows[0].escalated, false, "⛔ the boundary: 8 is not yet over the threshold");
  assert.equal(rows[0].owner, "world");
  assert.equal(rows[0].action.kind, "wait");
  assert.equal(rows[0].rank, "world-gated");
});

test("AC2 persistence: 8 identical prior rounds + this one (= 9) ESCALATES to ask-human/stuck-wait", () => {
  const { records, gaps } = WORLD_GATED();
  const rows = goalNextProjection(records, gaps, [], waitHistory(8));
  const row = rows[0];
  assert.equal(row.unchangedRounds, 9, "8 prior + this round");
  assert.equal(row.escalated, true);
  assert.equal(row.owner, "human");
  assert.equal(row.action.kind, "ask-human");
  assert.equal(row.rank, "stuck-wait");
  assert.equal(row.gapState, "world-gated", "⛔ the honest reading is NOT rewritten — only who must act escalates");
  assert.equal(row.streakKey, "AC-001|world-gated|world-gated|world|wait", "streakKey is the PRE-escalation signature, verbatim");
  assert.match(row.action.reason, /9 consecutive rounds/, "the reason says HOW LONG, so the reader can judge it");
  assert.match(row.action.reason, /waiting for the world/, "…and WHICH wait it is (⛔ not one generic 'still waiting')");
  // The reason names the wait cause for EACH of the three wait states (no exemption for standing-ok).
  const causes = [
    ["derived-routed", /waiting for another AC/],
    ["standing-ok", /standing invariant/],
  ];
  for (const [state, re] of causes) {
    const r = goalNextProjection([goalRec("GOAL-001")], [gap("GOAL-001", "AC-001", state, 0)], [], waitHistory(8, {
      gapState: state, rank: state, owner: "driver", streakKey: `AC-001|${state}|${state}|driver|wait`,
    }))[0];
    assert.equal(r.rank, "stuck-wait", `${state} waits are escalated too (the rule is "wait for ≥N rounds", not a state list)`);
    assert.equal(r.action.kind, "ask-human");
    assert.equal(r.gapState, state, `${state} keeps its honest reading`);
    assert.match(r.action.reason, re, `the reason says which wait ${state} is`);
  }
});

test("AC3 negative control 1: the ESCALATED row must NOT reset its own streak when it becomes history", () => {
  const { records, gaps } = WORLD_GATED();
  const escalated = goalNextProjection(records, gaps, [], waitHistory(8))[0];
  assert.equal(escalated.escalated, true, "fixture precondition: round N was escalated");
  // Round N+1 reads round N back from the carrier — INCLUDING its escalated presentation.
  const history = [...waitHistory(8), histRound([escalated], 9)];
  const nextRow = goalNextProjection(records, gaps, [], history)[0];
  assert.equal(nextRow.unchangedRounds, 10, "the streak CONTINUES (⛔ never falls back to 1 — that is the 8-round oscillation)");
  assert.equal(nextRow.escalated, true, "and the escalation stays on");
  assert.equal(nextRow.rank, "stuck-wait");
  // Control on the other side: if that round's signature really DID change, the streak resets — so the
  // assertion above is a statement about the signature, not about "we never reset".
  const changed = [...waitHistory(8), histRound([{ ...escalated, streakKey: "AC-001|world-gated|world-gated|world|waitX" }], 9)];
  assert.equal(goalNextProjection(records, gaps, [], changed)[0].unchangedRounds, 1, "a one-character signature change resets to 1");
});

test("AC4 negative control 2: history===null ⇒ 0 + evaluated:false, and NOTHING escalates", () => {
  const { records, gaps } = WORLD_GATED();
  const rows = goalNextProjection(records, gaps, [], null);
  for (const row of rows) {
    assert.equal(row.unchangedRounds, 0, "⛔ 0, not 1: 'not measured' must not read like 'first round'");
    assert.equal(row.unchangedRoundsEvaluated, false, "the flag is what carries 'this was NOT measured'");
    assert.equal(row.escalated, false, "an unreadable history never manufactures a stuck-wait");
    assert.equal(row.owner, "world", "and never manufactures a human action either");
  }
  // A round in the history whose own history was unreadable is UNMEASURED too ⇒ it breaks the count
  // (⛔ it is not "unchanged" — that would launder one instrument failure into a longer streak).
  const broken = [...waitHistory(4), histRound([waitRow({ unchangedRounds: 0, unchangedRoundsEvaluated: false })], 5)];
  assert.equal(goalNextProjection(records, gaps, [], broken)[0].unchangedRounds, 1, "an unevaluated round interrupts the run");
});

test("AC7 CLI: a round from the PREVIOUS driver (no persistence fields) ⇒ exit 3, ⛔ never a 0-filled row", () => {
  const { root } = seedWorkspace("legacy-round", { goals: ACTIVE_GOALS });
  // Exactly what the pre-change projection emitted: the four persistence fields are ABSENT. The row
  // is otherwise perfectly valid, which is the point — the CLI must refuse on the MISSING dimension,
  // not because the row is malformed.
  const legacyRow = {
    goal: "GOAL-001", ac: "AC-001", gapState: "gap", rank: "gap", owner: "driver",
    action: { kind: "file-task", reason: "no task is linked to this criterion; file one" },
    evidenceRefs: ["gap:AC-001"], blocker: null,
  };
  writeRoundFact(root, { rows: [legacyRow] });

  const r = runGoalNext(root, ["--json"]);
  assert.equal(r.status, 3, `exit 3 (stderr: ${r.stderr.slice(0, 400)})`);
  const parsed = JSON.parse(r.stdout);
  assert.equal(parsed.evaluated, false, "the reading is NOT-EVALUATED, ⛔ not an array of rows");
  assert.match(parsed.reason, /streakKey/, "the reason NAMES the missing field (a reader must know what to do)");
  assert.match(parsed.reason, /run the current goal-driver/, "…and what fixes it");
});

test("AC7 CLI: a compliant round ⇒ exit 0 and every row carries a NUMERIC unchangedRounds", () => {
  const { root } = seedWorkspace("persist-ok", { goals: ACTIVE_GOALS });
  const rows = goalNextProjection(
    [goalRec("GOAL-001"), acRec("AC-001", "GOAL-001")],
    [gap("GOAL-001", "AC-001", "world-gated", 3)],
    [],
    waitHistory(8),
  );
  writeRoundFact(root, { rows });
  const r = runGoalNext(root, ["--json"]);
  assert.equal(r.status, 0, `exit 0 (stderr: ${r.stderr.slice(0, 400)})`);
  const parsed = JSON.parse(r.stdout);
  assert.ok(Array.isArray(parsed));
  for (const row of parsed) {
    assert.equal(typeof row.unchangedRounds, "number", "the AC's own criterion reads a NUMBER off this surface");
    assert.equal(typeof row.unchangedRoundsEvaluated, "boolean");
    assert.equal(typeof row.escalated, "boolean");
    assert.ok(typeof row.streakKey === "string" && row.streakKey.length > 0);
  }
  assert.equal(parsed[0].unchangedRounds, 9, "the value survived the carrier round-trip (⛔ not recomputed by the CLI)");
  assert.equal(parsed[0].rank, "stuck-wait");
  // Text mode carries the same dimension (and says NOT-EVALUATED rather than a fake 0 when unreadable).
  const text = spawnSync("node", ["--experimental-strip-types", QUAY_CLI, "goal", "next", "--root", root], { cwd: root, encoding: "utf8" });
  assert.equal(text.status, 0);
  assert.match(text.stdout, /rounds=9/, `text mode prints the round count (got: ${text.stdout})`);
  assert.match(text.stdout, /escalated/, "…and marks the escalated row");
});
